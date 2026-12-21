// Aba Rota: paradas, carro, pedágio, combustível, mapa e trechos.
import { $, el, reais, km, numBR, duracao, cidade, dataCurta } from './util.js';
import * as M from './modelo.js';
import * as P from './plano.js';
import { buscarLugares, TIPOS } from './servicos.js';
import { campo, entradaNumero, cartaoAvisos, linkGoogleMaps, linkWaze, novoMapa, pino, popup, status } from './ui-comum.js';

let mapa = null;

// Letra de cada cidade (A, B, C…); atrações ganham o ícone do tipo.
export function rotulos(v) {
  const r = new Map();
  let n = 0;
  for (const p of v.paradas) r.set(p.id, p.tipo === 'atracao' ? (TIPOS[p.categoria] ? TIPOS[p.categoria].icone : '★') : String.fromCharCode(65 + n++));
  return r;
}

export function desenhar(raiz, ctx, oque = {}) {
  const v = ctx.v;
  raiz.replaceChildren(
    cartaoParadas(v),
    cartaoCarro(v),
    el('button', {
      type: 'button', class: 'btn btn-principal', id: 'calcular', hidden: ctx.emDia,
      text: v.calculo ? 'Atualizar o cálculo' : 'Calcular', onclick: () => M.acoes.calcular(),
    }),
    el('div', { id: 'rota-resultado', class: 'pilha' }),
  );
  desenharResultado(ctx);
  if (oque.foco != null) {
    const ins = raiz.querySelectorAll('.parada input');
    if (ins[oque.foco]) ins[oque.foco].focus();
  }
}

export function atualizar(ctx) {
  numeros(ctx);
  const av = $('rota-avisos');
  if (av) av.replaceChildren(cartaoAvisos(ctx.avisos) || '');
}

// ---------- Paradas ----------
function cartaoParadas(v) {
  const ol = el('ol', { class: 'paradas' });
  const r = rotulos(v);
  v.paradas.forEach((p, i) => ol.append(linhaParada(v, p, i, r)));
  return el('section', { class: 'cartao' },
    el('h2', { text: 'Rota' }),
    ol,
    el('div', { class: 'linha-acoes' },
      el('button', {
        type: 'button', class: 'btn btn-leve', text: '+ Parada no caminho',
        onclick: () => {
          if (v.paradas.length >= M.MAX_PARADAS) { status('Já são ' + M.MAX_PARADAS + ' paradas, o máximo.', true); return; }
          v.paradas.splice(v.paradas.length - 1, 0, M.novaParada()); M.mudou({ foco: v.paradas.length - 2 });
        },
      }),
      el('button', {
        type: 'button', class: 'btn btn-leve', text: '⇅ Inverter', title: 'Trocar saída e destino',
        onclick: () => {
          v.paradas.reverse();
          const ult = v.paradas[v.paradas.length - 1], pri = v.paradas[0];
          ult.noites = Math.max(ult.noites, pri.noites, 1);
          pri.noites = 0;
          M.nomeAutomatico(v);
          M.mudou({ rota: true });
        },
      })),
    el('label', { class: 'check' },
      el('input', { type: 'checkbox', checked: v.volta, onchange: (e) => { v.volta = e.target.checked; M.nomeAutomatico(v); M.mudou({ rota: true }); } }),
      el('span', { text: 'Ida e volta' })));
}

function linhaParada(v, p, i, r) {
  const n = v.paradas.length;
  const atr = p.tipo === 'atracao';
  const li = el('li', { class: 'parada' + (i > 0 && i < n - 1 ? ' meio' : '') + (p.lat != null ? ' ok' : '') + (atr ? ' atracao' : '') });
  li.append(el('span', { class: 'marca', text: r.get(p.id) }));
  if (atr) {
    li.append(el('div', { class: 'parada-atracao' }, el('b', { text: p.nome }), el('small', { text: 'visita de ' + duracao(p.visitaMin) })));
  } else {
    const input = el('input', {
      type: 'search', autocomplete: 'off', enterKeyHint: 'search', value: p.nome || '',
      placeholder: i === 0 ? 'Saindo de… (cidade ou endereço)' : i === n - 1 ? 'Indo para…' : 'Parada no caminho',
      'aria-label': i === 0 ? 'Saída' : i === n - 1 ? 'Destino' : 'Parada ' + i,
    });
    li.append(input);
    ligarBusca(v, p, li, input);
  }
  if (atr || (n > 2 && i > 0 && i < n - 1)) {
    li.append(el('button', {
      type: 'button', class: 'tirar', text: '×', 'aria-label': 'Tirar ' + (p.nome || 'parada'),
      onclick: () => { v.paradas.splice(v.paradas.indexOf(p), 1); M.mudou({ rota: true }); },
    }));
  }
  return li;
}

function ligarBusca(v, p, li, input) {
  let timer = null, ctrl = null, lista = null;
  const fechar = () => { if (lista) { lista.remove(); lista = null; } };
  input.addEventListener('input', () => {
    p.nome = input.value; p.lat = null; p.lng = null;
    li.classList.remove('ok');
    M.salvar();
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 3) { fechar(); return; }
    timer = setTimeout(() => buscar(q), 350);
  });
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && lista) { const b = lista.querySelector('button'); if (b) { ev.preventDefault(); b.click(); } }
    if (ev.key === 'Escape') fechar();
  });
  li.addEventListener('focusout', () => setTimeout(() => { if (!li.contains(document.activeElement)) fechar(); }, 200));
  async function buscar(q) {
    if (ctrl) ctrl.abort();
    ctrl = new AbortController();
    try {
      mostrar(await buscarLugares(q, ctrl.signal));
    } catch (e) {
      if (e.name !== 'AbortError') status('A busca de lugares não respondeu. Tente de novo.', true);
    }
  }
  function mostrar(itens) {
    fechar();
    if (!itens.length) return;
    lista = el('ul', { class: 'sugestoes' });
    for (const it of itens) {
      lista.append(el('li', {}, el('button', {
        type: 'button',
        onmousedown: (ev) => ev.preventDefault(),
        onclick: () => {
          p.nome = it.nome + (it.detalhe ? ', ' + it.detalhe.split(' – ').pop() : '');
          p.lat = it.lat; p.lng = it.lng;
          fechar();
          M.nomeAutomatico(v);
          const vazia = v.paradas.findIndex((x) => x.tipo !== 'atracao' && !x.nome.trim());
          M.mudou({ rota: true, foco: vazia >= 0 ? vazia : null });
        },
      }, el('span', { text: it.nome }), el('small', { text: it.detalhe }))));
    }
    li.append(lista);
  }
}

// ---------- Carro ----------
function cartaoCarro(v) {
  const muda = (k) => (n) => { v[k] = n > 0 ? n : null; M.mudou({ leve: true }); };
  return el('section', { class: 'cartao' },
    el('h2', { text: 'Carro' }),
    el('div', { class: 'duas' },
      campo('Consumo (km/l)', entradaNumero(v.consumo, 'km por litro do seu carro', muda('consumo'), 'Consumo em km por litro')),
      campo('Preço do litro (R$)', entradaNumero(v.preco, 'R$ por litro', muda('preco'), 'Preço do litro em reais'))));
}

// ---------- Resultado ----------
function desenharResultado(ctx) {
  const v = ctx.v;
  const box = $('rota-resultado');
  if (mapa) { mapa.remove(); mapa = null; }
  if (!ctx.emDia) {
    box.replaceChildren(v.calculo ? el('p', { class: 'vazio', text: 'A rota mudou. O cálculo é refeito sozinho assim que todas as paradas estiverem escolhidas.' }) : '');
    return;
  }
  const { pontos } = P.pontosDaRota(v);
  box.replaceChildren(
    el('div', { class: 'numeros', id: 'rota-numeros' }),
    el('div', { id: 'rota-avisos' }),
    el('div', { class: 'mapa', id: 'rota-mapa', role: 'img', 'aria-label': 'Mapa da rota' }),
    el('div', { class: 'linha-acoes' },
      el('button', { type: 'button', class: 'btn btn-leve', text: 'Compartilhar com a família', onclick: () => M.acoes.compartilhar() }),
      el('a', { class: 'btn btn-leve', href: linkGoogleMaps(pontos), target: '_blank', rel: 'noopener', text: 'Google Maps' }),
      el('a', { class: 'btn btn-leve', href: linkWaze(pontos[1]), target: '_blank', rel: 'noopener', text: 'Waze até ' + cidade(pontos[1].nome) }),
      el('a', { class: 'btn btn-leve', href: 'https://qualp.com.br/', target: '_blank', rel: 'noopener', text: 'Conferir no QualP' })),
    el('div', { id: 'rota-trechos', class: 'pilha' }),
    el('p', { class: 'rodape', id: 'base-info', text: textoBase(v) }));
  atualizar(ctx);
  desenharTrechos(ctx);
  desenharMapa(v);
}

function numeros(ctx) {
  const box = $('rota-numeros');
  if (!box) return;
  const v = ctx.v;
  const ped = P.pedagio(v), comb = P.combustivel(v);
  const dirigindo = v.calculo.legs.reduce((s, l) => s + l.segundos, 0) / 60;
  const estrada = (ped ? ped.total : 0) + (comb.centavos || 0);
  const outros = ctx.gastos.total - estrada;
  box.replaceChildren(
    el('div', { class: 'num' }, el('small', { text: 'Pedágio' }), el('b', { text: reais(ped.total) }),
      el('small', { text: ped.n + (ped.n === 1 ? ' praça' : ' praças') + (ped.conferir ? ' · +' + reais(ped.conferir) + ' a conferir' : '') })),
    el('div', { class: 'num' }, el('small', { text: 'Combustível' }), el('b', { text: reais(comb.centavos) }),
      el('small', { text: comb.centavos == null ? 'informe consumo e preço' : numBR(comb.litros) + ' litros' })),
    el('div', { class: 'num total' }, el('small', { text: 'Total da estrada' }), el('b', { text: reais(estrada) }),
      el('small', { text: km(P.distanciaTotal(v)) + ' · ' + duracao(dirigindo) + ' dirigindo' + (ctx.dias ? ' · ' + ctx.dias.length + (ctx.dias.length === 1 ? ' dia' : ' dias') : '') })),
    outros > 0 ? el('button', {
      type: 'button', class: 'num mais', onclick: () => M.acoes.irPara('gastos'),
    }, el('small', { text: 'Viagem toda, com hospedagem, comida e passeios' }), el('b', { text: reais(ctx.gastos.total) }), el('small', { text: 'ver gastos →' })) : '');
}

function textoBase(v) {
  const b = v.calculo.base || {};
  return 'Pedágios de carro pela base aberta RotaFrete' + (b.fonte && b.fonte !== 'online' ? ' (' + b.fonte + ')' : '') +
    (b.conferidoAte ? ', preços conferidos até ' + b.conferidoAte.split('-').reverse().join('/') : '') +
    (b.ufs ? '. Cobre ' + b.ufs.join(', ') : '') + '. Estrada sem praça listada pode ter pedágio mesmo assim.';
}

function desenharTrechos(ctx) {
  const v = ctx.v;
  const box = $('rota-trechos');
  if (!box) return;
  const { pontos } = P.pontosDaRota(v);
  const ped = P.pedagio(v);
  box.replaceChildren(...v.calculo.legs.map((leg, i) => {
    const dia = ctx.dias && ctx.dias.find((d) => d.legs.includes(i));
    const div = el('div', { class: 'trecho' },
      el('div', { class: 'trecho-topo' },
        el('b', { text: cidade(pontos[i].nome) + ' → ' + cidade(pontos[i + 1].nome) }),
        el('span', { text: (dia ? 'Dia ' + dia.n + (dia.data ? ' (' + dataCurta(dia.data) + ')' : '') + ' · ' : '') + km(leg.metros) + ' · ' + duracao(leg.segundos / 60) + ' · pedágio ' + reais(ped.porTrecho[i]) })));
    if (!leg.pracas.length) div.append(el('p', { class: 'vazio', text: 'Nenhuma praça conhecida neste trecho.' }));
    for (const p of leg.pracas) div.append(linhaPraca(v, p));
    return div;
  }));
}

function linhaPraca(v, p) {
  const chips = [];
  if (p.freeFlow) chips.push('free flow');
  if (p.tarifaEspecial) chips.push('tarifa muda em alguns dias');
  if (p.revisar) chips.push('preço em revisão');
  const info = el('div', { class: 'info' },
    el('span', { text: p.nome + ' · ' + p.rodovia + (p.km ? ' km ' + String(p.km).replace('.', ',') : '') }),
    el('small', { text: [p.concessionaria, p.uf].filter(Boolean).join(' · ') }),
    chips.length ? el('div', {}, chips.map((c) => el('span', { class: 'chip', text: c }))) : null,
    p.duvida ? el('small', { class: 'motivo', text: 'A conferir: ' + p.motivo }) : null);
  const valor = el('span', { class: 'valor', text: reais(p.centavos) });
  let direita = valor;
  if (p.duvida && p.centavos) {
    direita = el('label', { class: 'check' },
      el('input', {
        type: 'checkbox', checked: P.entraNaSoma(v, p), title: 'Passo por aqui: somar',
        'aria-label': 'Somar a praça ' + p.nome,
        onchange: (e) => {
          v.incluir = v.incluir.filter((id) => id !== p.id);
          if (e.target.checked) v.incluir.push(p.id);
          M.mudou({ leve: true, trechos: true });
        },
      }), valor);
  }
  return el('div', { class: 'praca' + (p.duvida ? ' duvida' : '') }, info, direita);
}

export function atualizarTrechos(ctx) { desenharTrechos(ctx); }

function desenharMapa(v) {
  if (!window.L) return;
  mapa = novoMapa('rota-mapa');
  const r = rotulos(v);
  const linhas = v.calculo.legs.map((l) => L.polyline(l.pts.map((q) => [q[0], q[1]]), { color: '#0f7a57', weight: 5, opacity: 0.85 }).addTo(mapa));
  const { paradas } = P.pontosDaRota(v);
  for (const p of paradas) {
    const atr = p.tipo === 'atracao';
    L.marker([p.lat, p.lng], { icon: pino(r.get(p.id), atr ? '#b7791f' : '#0f7a57', atr ? 26 : 28) })
      .bindPopup(popup(p.nome, atr ? 'visita de ' + duracao(p.visitaMin) : p.noites ? p.noites + (p.noites === 1 ? ' noite' : ' noites') : null)).addTo(mapa);
  }
  for (const l of v.calculo.legs) {
    for (const p of l.pracas) {
      L.circleMarker([p.lat, p.lng], { radius: 7, color: '#fff', weight: 2, fillColor: p.duvida ? '#d69e2e' : '#1a202c', fillOpacity: 1 })
        .bindPopup(popup(p.nome + ' · ' + p.rodovia, reais(p.centavos), p.duvida ? 'a conferir' : null)).addTo(mapa);
    }
  }
  const limites = L.featureGroup(linhas).getBounds();
  setTimeout(() => { if (!mapa) return; mapa.invalidateSize(); if (limites.isValid()) mapa.fitBounds(limites, { padding: [24, 24] }); }, 60);
}
