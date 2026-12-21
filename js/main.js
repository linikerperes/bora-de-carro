// Bora de Carro: roda inteiro no navegador. Sem servidor, sem conta, sem chave.
import { $, el, reais, km, duracao, dataCurta, cidade } from './util.js';
import * as M from './modelo.js';
import * as P from './plano.js';
import { obterBase, rotear } from './servicos.js';
import { status } from './ui-comum.js';
import * as Rota from './ui-rota.js';
import * as Dias from './ui-dias.js';
import * as Explorar from './ui-explorar.js';
import * as Gastos from './ui-gastos.js';

const ABAS = { rota: Rota, dias: Dias, explorar: Explorar, gastos: Gastos };
let aba = 'rota';

function contexto() {
  const v = M.viagem();
  const emDia = P.calculoEmDia(v);
  const dias = emDia ? P.montarDias(v) : null;
  const gastos = P.montarGastos(v, dias);
  const avisos = emDia ? P.montarAvisos(v, dias, gastos) : [];
  return { v, emDia, dias, gastos, avisos };
}

function topo(ctx) {
  $('viagem-nome').textContent = ctx.v.nome;
  const conta = { rota: 0, dias: 0, gastos: 0 };
  for (const a of ctx.avisos) if (a.nivel === 'alto' && conta[a.aba] != null) conta[a.aba]++;
  document.querySelectorAll('.abas [data-aba]').forEach((b) => {
    const n = conta[b.dataset.aba] || 0;
    b.classList.toggle('com-aviso', n > 0);
    b.setAttribute('aria-selected', String(b.dataset.aba === aba));
  });
}

function desenhar(oque = {}) {
  const ctx = contexto();
  topo(ctx);
  for (const nome of Object.keys(ABAS)) $('aba-' + nome).hidden = nome !== aba;
  ABAS[aba].desenhar($('aba-' + aba), ctx, oque);
}

function atualizarLeve(oque) {
  const ctx = contexto();
  topo(ctx);
  if (ABAS[aba].atualizar) ABAS[aba].atualizar(ctx);
  if (oque.trechos && aba === 'rota') Rota.atualizarTrechos(ctx);
}

function irPara(nome, alvo) {
  aba = nome;
  desenhar();
  window.scrollTo(0, 0);
  if (alvo && alvo.dia) { const c = $('dia-' + alvo.dia); if (c) c.scrollIntoView({ block: 'start' }); }
  if (alvo && alvo.alvo) { const c = $('rota-' + alvo.alvo); if (c) c.scrollIntoView({ block: 'start' }); }
}

// ---------- Cálculo automático ----------
let timer = null, rodando = false, deNovo = false;
function agendarCalculo() { clearTimeout(timer); timer = setTimeout(calcularSePreciso, 400); }
function calcularSePreciso() {
  const v = M.viagem();
  const prontas = v.paradas.filter((p) => p.lat != null).length >= 2;
  const digitando = v.paradas.some((p) => p.lat == null && p.nome.trim());
  if (prontas && !digitando && !P.calculoEmDia(v)) calcularAgora();
}
async function calcularAgora() {
  if (rodando) { deNovo = true; return; }
  const v = M.viagem();
  if (v.paradas.filter((p) => p.lat != null).length < 2) { status('Escolha a saída e o destino na lista que aparece ao digitar.', true); return; }
  const solta = v.paradas.find((p) => p.lat == null && p.nome.trim());
  if (solta) { status('Escolha "' + solta.nome.trim() + '" na lista que aparece ao digitar (ou apague o campo).', true); return; }
  rodando = true;
  status('Calculando a rota…');
  try {
    const base = await obterBase();
    const chave = P.chaveDaRota(v);
    const c = await P.calcular(v, base, rotear);
    if (P.chaveDaRota(v) === chave) { v.calculo = c; M.nomeAutomatico(v); }
    status('');
    M.mudou({ calculo: true });
  } catch (e) {
    status('Não deu para calcular: ' + e.message, true);
  } finally {
    rodando = false;
    if (deNovo) { deNovo = false; calcularSePreciso(); }
  }
}

// ---------- Compartilhar ----------
async function compartilhar() {
  const ctx = contexto();
  const v = ctx.v;
  const url = M.linkDaViagem(v);
  const linhas = [v.nome];
  if (ctx.dias && ctx.dias.length) {
    const d0 = ctx.dias[0], dn = ctx.dias[ctx.dias.length - 1];
    linhas.push((d0.data ? dataCurta(d0.data) + ' a ' + dataCurta(dn.data) + ' · ' : '') + ctx.dias.length + (ctx.dias.length === 1 ? ' dia' : ' dias') + ' · ' + km(P.distanciaTotal(v)));
    for (const d of ctx.dias) {
      if (d.livre) { linhas.push('Dia ' + d.n + ': livre em ' + cidade(d.pernoite.nome)); continue; }
      const dirigir = d.itens.filter((x) => x.tipo === 'dirigir');
      const visitas = d.itens.filter((x) => x.tipo === 'visita').map((x) => x.parada.nome);
      linhas.push('Dia ' + d.n + ': ' + cidade(dirigir[0].de.nome) + ' → ' + cidade(dirigir[dirigir.length - 1].para.nome) +
        ' (' + duracao(d.dirigindoMin) + ' ao volante)' + (visitas.length ? ', passando por ' + visitas.join(', ') : ''));
    }
  }
  if (ctx.gastos.total) linhas.push('Custo previsto: ' + reais(ctx.gastos.total) + (ctx.gastos.pessoas > 1 ? ' (' + reais(ctx.gastos.porPessoa) + ' por pessoa)' : ''));
  const texto = linhas.join('\n');
  try {
    if (navigator.share) { await navigator.share({ title: v.nome, text: texto, url }); return; }
    await navigator.clipboard.writeText(texto + '\n\n' + url);
    status('Resumo e link copiados. É só colar no WhatsApp.');
  } catch (e) {
    if (e && e.name !== 'AbortError') status('Não deu para compartilhar: ' + e.message, true);
  }
}

// ---------- Suas viagens ----------
function resumoViagem(v) {
  const partes = [];
  if (v.saidaData) partes.push('sai ' + dataCurta(v.saidaData));
  const n = v.paradas.filter((p) => p.lat != null).length;
  partes.push(n + (n === 1 ? ' lugar' : ' lugares'));
  if (v.calculo) partes.push(km(v.calculo.legs.reduce((s, l) => s + l.metros, 0)));
  return partes.join(' · ');
}

function abrirViagens() {
  const d = $('folha-viagens');
  const atual = M.viagem();
  const lista = el('ul', { class: 'lista-viagens' }, M.viagens().map((v) => el('li', {}, el('button', {
    type: 'button', class: 'item-viagem' + (v === atual ? ' atual' : ''), 'aria-current': v === atual ? 'true' : null,
    onclick: () => { d.close(); if (v !== atual) { M.escolher(v.id); agendarCalculo(); } },
  }, el('b', { text: v.nome }), el('small', { text: resumoViagem(v) })))));
  d.replaceChildren(
    el('div', { class: 'folha-topo' }, el('h2', { text: 'Suas viagens' }), el('button', { type: 'button', class: 'link', text: 'Fechar', onclick: () => d.close() })),
    lista,
    el('div', { class: 'linha-acoes' },
      el('button', { type: 'button', class: 'btn btn-leve', text: '+ Nova viagem', onclick: () => { d.close(); M.criar(); irPara('rota'); } }),
      el('button', {
        type: 'button', class: 'btn btn-leve', text: 'Renomear',
        onclick: () => { const n = prompt('Nome da viagem', atual.nome); if (n && n.trim()) { atual.nome = n.trim().slice(0, 80); atual.nomeManual = true; d.close(); M.mudou({}); } },
      }),
      el('button', { type: 'button', class: 'btn btn-leve', text: 'Salvar uma cópia', onclick: () => { d.close(); M.duplicar(); } }),
      el('button', {
        type: 'button', class: 'btn btn-perigo', text: 'Apagar esta viagem',
        onclick: () => { if (confirm('Apagar "' + atual.nome + '" deste aparelho? Não dá para desfazer.')) { d.close(); M.apagar(atual.id); agendarCalculo(); } },
      })),
    el('p', { class: 'dica', text: 'As viagens ficam guardadas só neste aparelho. Para passar para outro celular, use "Compartilhar com a família".' }));
  if (d.showModal) d.showModal(); else d.setAttribute('open', '');
}

// ---------- Início ----------
function receberDoEndereco() {
  const v = M.viagemDoEndereco();
  if (!v) return false;
  M.receber(v);
  history.replaceState(null, '', location.pathname);
  return true;
}

function iniciar() {
  M.carregar();
  M.acoes.calcular = calcularAgora;
  M.acoes.irPara = irPara;
  M.acoes.compartilhar = compartilhar;
  M.acoes.explorar = (onde) => { Explorar.preparar(onde); irPara('explorar'); };
  M.aoMudar((oque) => {
    if (oque.leve) atualizarLeve(oque); else desenhar(oque);
    if (oque.rota || oque.viagem) { if (!rodando && document.getElementById('status').classList.contains('erro')) status(''); agendarCalculo(); }
  });
  document.querySelectorAll('.abas [data-aba]').forEach((b) => b.addEventListener('click', () => irPara(b.dataset.aba)));
  $('viagem-atual').addEventListener('click', abrirViagens);
  window.addEventListener('hashchange', () => { if (receberDoEndereco()) { irPara('rota'); agendarCalculo(); } });
  receberDoEndereco();
  desenhar();
  agendarCalculo();
  obterBase().catch(() => { /* tenta de novo ao calcular */ });
}
iniciar();
