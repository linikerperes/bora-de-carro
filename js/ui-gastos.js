// Aba Gastos: orçamento, valores que você digita e o total por pessoa.
import { $, el, reais, uid } from './util.js';
import * as M from './modelo.js';
import { campo, entradaNumero, passo, seletorStatus, cartaoAvisos } from './ui-comum.js';

export function desenhar(raiz, ctx) {
  const v = ctx.v;
  raiz.replaceChildren(
    el('div', { id: 'gastos-resumo' }),
    cartaoPessoas(v),
    cartaoLinhas(v, ctx.gastos),
    cartaoReserva(v),
    el('p', { class: 'dica', text: 'Pedágio e combustível são estimativas calculadas pela rota. Os outros valores são os que você digita: nada aqui é preço inventado.' }));
  atualizar(ctx);
}

export function atualizar(ctx) {
  const g = ctx.gastos, v = ctx.v;
  const box = $('gastos-resumo');
  if (!box) return;
  const saldo = g.saldo;
  box.replaceChildren(el('section', { class: 'cartao resumo-gastos' },
    el('div', { class: 'numeros' },
      el('div', { class: 'num total' }, el('small', { text: 'Total da viagem' }), el('b', { text: reais(g.total) }),
        el('small', { text: g.pessoas > 1 ? reais(g.porPessoa) + ' por pessoa (' + g.pessoas + ' pessoas)' : '1 pessoa' })),
      v.orcamento != null ? el('div', { class: 'num ' + (saldo < 0 ? 'negativo' : 'positivo') },
        el('small', { text: saldo < 0 ? 'Passou do orçamento' : 'Sobra do orçamento' }), el('b', { text: reais(Math.abs(saldo)) }),
        el('small', { text: 'orçamento de ' + reais(Math.round(v.orcamento * 100)) })) : null),
    el('div', { class: 'por-status' },
      el('span', { class: 'chip s-estimado', text: 'Estimado ' + reais(g.porStatus.estimado) }),
      el('span', { class: 'chip s-confirmado', text: 'Confirmado ' + reais(g.porStatus.confirmado) }),
      el('span', { class: 'chip s-pago', text: 'Pago ' + reais(g.porStatus.pago) }))),
  cartaoAvisos(ctx.avisos.filter((a) => a.aba === 'gastos')) || '');
  for (const l of g.linhas) {
    const s = document.querySelector('[data-total="' + l.id + '"]');
    if (s) s.textContent = reais(l.centavos);
    const n = document.querySelector('[data-nota="' + l.id + '"]');
    if (n) n.textContent = l.nota || '';
  }
  const r = $('reserva-valor');
  if (r) r.textContent = g.reserva ? '= ' + reais(g.reserva) : '';
}

function cartaoPessoas(v) {
  return el('section', { class: 'cartao' },
    el('h2', { text: 'Quem vai e quanto pode gastar' }),
    el('div', { class: 'linha-noites' }, el('b', { text: 'Adultos' }), passo(v.adultos, 0, 30, (n) => { v.adultos = n; M.mudou({}); }, 'adultos')),
    el('div', { class: 'linha-noites' }, el('b', { text: 'Crianças' }), passo(v.criancas, 0, 30, (n) => { v.criancas = n; M.mudou({}); }, 'crianças')),
    campo('Orçamento total (R$)', entradaNumero(v.orcamento, 'opcional', (n) => { v.orcamento = n; M.mudou({ leve: true }); }, 'Orçamento total em reais', true)));
}

const total = (id) => el('b', { class: 'linha-total', 'data-total': id });

function cartaoLinhas(v, g) {
  const card = el('section', { class: 'cartao' }, el('h2', { text: 'Gastos' }));
  let grupo = null;
  const muda = () => M.mudou({ leve: true });
  for (const l of g.linhas) {
    if (l.grupo !== grupo) { grupo = l.grupo; card.append(el('h3', { class: 'grupo', text: grupo })); }
    let meio;
    if (l.auto) {
      meio = el('small', { 'data-nota': l.id, text: l.nota });
    } else if (l.grupo === 'Hospedagem') {
      meio = el('div', { class: 'linha-entrada' }, el('small', { text: l.noites + (l.noites === 1 ? ' noite ×' : ' noites ×') }),
        entradaNumero(l.parada.diaria, 'R$ por noite', (n) => { l.parada.diaria = n; muda(); }, 'Diária em ' + l.nome, true));
    } else if (l.grupo === 'Comida') {
      meio = el('div', { class: 'linha-entrada' },
        entradaNumero(v.comidaDia, 'R$ por dia', (n) => { v.comidaDia = n; muda(); }, 'Comida por dia, para o grupo todo', true),
        el('small', { text: l.dias ? 'por dia, grupo todo × ' + l.dias + (l.dias === 1 ? ' dia' : ' dias') : 'por dia (calcule a rota para saber os dias)' }));
    } else if (l.grupo === 'Passeios') {
      meio = el('div', { class: 'linha-entrada' }, entradaNumero(l.parada.custo, 'R$ do passeio (todos)', (n) => { l.parada.custo = n; muda(); }, 'Custo de ' + l.nome, true));
    } else {
      const nome = el('input', { type: 'text', value: l.outro.nome, placeholder: 'Ex.: estacionamento', 'aria-label': 'Nome do gasto', maxLength: 60 });
      nome.addEventListener('input', () => { l.outro.nome = nome.value; M.salvar(); });
      meio = el('div', { class: 'linha-entrada' }, nome,
        entradaNumero(l.outro.valor, 'R$', (n) => { l.outro.valor = n; muda(); }, 'Valor do gasto', true),
        el('button', { type: 'button', class: 'tirar', text: '×', 'aria-label': 'Tirar este gasto', onclick: () => { v.outros = v.outros.filter((o) => o !== l.outro); M.mudou({}); } }));
    }
    const sel = l.auto ? el('span', { class: 'chip s-estimado', text: 'Estimado' }) : seletorStatus(l.status, (s) => {
      if (l.grupo === 'Hospedagem') l.parada.diariaStatus = s;
      else if (l.grupo === 'Comida') v.comidaStatus = s;
      else if (l.grupo === 'Passeios') l.parada.custoStatus = s;
      else l.outro.status = s;
      muda();
    });
    card.append(el('div', { class: 'linha-gasto' },
      el('div', { class: 'linha-gasto-topo' }, el('span', { text: l.grupo === 'Outros' ? 'Outro gasto' : l.nome }), total(l.id)),
      meio, sel));
  }
  if (!g.linhas.some((l) => l.grupo === 'Passeios')) {
    card.append(el('h3', { class: 'grupo', text: 'Passeios' }), el('p', { class: 'dica' }, 'Os passeios que você puser no roteiro pela aba ',
      el('button', { type: 'button', class: 'link', text: 'Explorar', onclick: () => M.acoes.irPara('explorar') }), ' aparecem aqui.'));
  }
  card.append(el('button', {
    type: 'button', class: 'btn btn-leve', text: '+ Outro gasto (estacionamento, presentes…)',
    disabled: v.outros.length >= M.MAX_OUTROS,
    onclick: () => { v.outros.push({ id: uid(), nome: '', valor: null, status: 'estimado' }); M.mudou({}); },
  }));
  return card;
}

function cartaoReserva(v) {
  return el('section', { class: 'cartao' },
    el('h2', { text: 'Reserva para imprevistos' }),
    el('div', { class: 'linha-entrada' },
      entradaNumero(v.reservaPct, 'ex.: 10', (n) => { v.reservaPct = n; M.mudou({ leve: true }); }, 'Reserva em porcentagem'),
      el('small', { text: '% do total' }), el('b', { id: 'reserva-valor' })));
}

