// Aba Dias: saída, limite ao volante, noites em cada cidade e o plano de cada dia.
import { $, el, km, numBR, duracao, hora, dataCurta, cidade } from './util.js';
import * as M from './modelo.js';
import * as P from './plano.js';
import { cidadePerto } from './servicos.js';
import { campo, entradaNumero, passo, cartaoAvisos, linkGoogleMaps, linkWaze } from './ui-comum.js';

const sugestoes = new Map(); // ponto do limite → cidade sugerida para dormir

export function desenhar(raiz, ctx) {
  const v = ctx.v;
  raiz.replaceChildren(cartaoSaida(v), cartaoNoites(v), el('div', { id: 'dias-avisos' }), el('div', { id: 'dias-lista', class: 'pilha' }));
  atualizar(ctx);
}

export function atualizar(ctx) {
  const av = $('dias-avisos');
  if (av) av.replaceChildren(cartaoAvisos(ctx.avisos.filter((a) => a.aba === 'dias')) || '');
  desenharLista(ctx);
}

function cartaoSaida(v) {
  const data = (k, rotulo) => campo(rotulo, el('input', {
    type: 'date', value: v[k] || '', 'aria-label': rotulo,
    onchange: (e) => { v[k] = e.target.value || ''; M.mudou({ leve: true }); },
  }));
  return el('section', { class: 'cartao' },
    el('h2', { text: 'Quando' }),
    el('div', { class: 'duas' },
      data('saidaData', 'Data de saída'),
      campo('Hora de sair', el('input', {
        type: 'time', value: v.saidaHora || '08:00', 'aria-label': 'Hora de sair',
        onchange: (e) => { v.saidaHora = e.target.value || '08:00'; M.mudou({ leve: true }); },
      })),
      data('voltarAte', 'Voltar até (opcional)'),
      campo('Máximo ao volante por dia (h)', entradaNumero(v.limiteHoras, 'ex.: 8', (n) => { v.limiteHoras = n > 0 ? n : null; M.mudou({ leve: true }); }, 'Máximo de horas ao volante por dia'))),
    el('label', { class: 'check' },
      el('input', { type: 'checkbox', checked: v.pausas, onchange: (e) => { v.pausas = e.target.checked; M.mudou({ leve: true }); } }),
      el('span', { text: 'Contar uma pausa de 15 min a cada 2 h dirigindo' })));
}

function cartaoNoites(v) {
  const lista = el('div', { class: 'noites' });
  v.paradas.forEach((p, k) => {
    if (k === 0 || p.tipo === 'atracao') return;
    const ultimo = k === v.paradas.length - 1;
    lista.append(el('div', { class: 'linha-noites' },
      el('div', {}, el('b', { text: cidade(p.nome) || (ultimo ? 'Destino' : 'Parada ' + k) }),
        el('small', { text: p.noites ? p.noites + (p.noites === 1 ? ' noite' : ' noites') : ultimo && !v.volta ? 'fim da viagem' : 'só passa' })),
      passo(p.noites || 0, 0, 30, (n) => { p.noites = n; M.mudou({}); }, 'noites em ' + (cidade(p.nome) || 'parada'))));
  });
  return el('section', { class: 'cartao' }, el('h2', { text: 'Noites em cada cidade' }), lista,
    el('p', { class: 'dica', text: 'Para dormir no meio do caminho, ponha a cidade como parada na aba Rota e dê 1 noite a ela.' }));
}

const periodo = (t) => (t < 12 * 60 ? 'Manhã' : t < 18 * 60 ? 'Tarde' : 'Noite');

function desenharLista(ctx) {
  const box = $('dias-lista');
  if (!box) return;
  const v = ctx.v;
  if (!ctx.dias) {
    box.replaceChildren(el('div', { class: 'cartao vazio-grande' },
      el('p', { text: 'Escolha a rota e calcule para ver o plano de cada dia.' }),
      el('button', { type: 'button', class: 'btn btn-leve', text: 'Ir para a Rota', onclick: () => M.acoes.irPara('rota') })));
    return;
  }
  const { pontos } = P.pontosDaRota(v);
  box.replaceChildren(...ctx.dias.map((d) => cartaoDia(v, d, pontos)),
    el('button', { type: 'button', class: 'btn btn-leve', text: 'Compartilhar o plano com a família', onclick: () => M.acoes.compartilhar() }));
}

function cartaoDia(v, d, pontos) {
  const titulo = 'Dia ' + d.n + (d.data ? ' · ' + dataCurta(d.data) : '');
  const card = el('section', { class: 'cartao dia', id: 'dia-' + d.n });
  if (d.livre) {
    card.append(el('div', { class: 'dia-topo' }, el('h2', { text: titulo }), el('span', { text: 'livre em ' + cidade(d.pernoite.nome) })),
      el('p', { class: 'dica', text: 'Sem estrada hoje. Use as notas para os passeios do dia.' }),
      el('div', { class: 'linha-acoes' }, el('button', {
        type: 'button', class: 'btn btn-leve', text: 'Atrações perto de ' + cidade(d.pernoite.nome),
        onclick: () => M.acoes.explorar('lugar:' + d.pernoite.id),
      })));
  } else {
    const de = d.itens.find((x) => x.tipo === 'dirigir').de;
    const para = d.itens.filter((x) => x.tipo === 'dirigir').pop().para;
    const excede = v.limiteHoras > 0 && d.dirigindoMin > v.limiteHoras * 60 + 5;
    card.append(el('div', { class: 'dia-topo' }, el('h2', { text: titulo }),
      el('span', { class: excede ? 'alerta-txt' : '', text: cidade(de.nome) + ' → ' + cidade(para.nome) + ' · ' + duracao(d.dirigindoMin) + ' ao volante · ' + km(d.metros) })));
    if (excede) card.append(sugestaoPernoite(v, d));
    card.append(linhaDoTempo(d));
    const pontosDia = [de, ...d.itens.filter((x) => x.tipo === 'dirigir').map((x) => x.para)];
    card.append(el('div', { class: 'linha-acoes' },
      el('a', { class: 'btn btn-leve', href: linkGoogleMaps(pontosDia), target: '_blank', rel: 'noopener', text: 'Rota do dia no Google Maps' }),
      el('a', { class: 'btn btn-leve', href: linkWaze(pontosDia[1]), target: '_blank', rel: 'noopener', text: 'Waze até ' + cidade(pontosDia[1].nome) })));
  }
  const notas = el('textarea', {
    class: 'notas', rows: 2, value: v.notas[d.n] || '', placeholder: 'Notas do dia: passeios, restaurantes, reservas…',
    'aria-label': 'Notas do dia ' + d.n,
  });
  notas.addEventListener('input', () => { v.notas[d.n] = notas.value; M.salvar(); });
  card.append(notas);
  return card;
}

function linhaDoTempo(d) {
  const ol = el('ol', { class: 'tempo' });
  let atual = null;
  const add = (t, texto, extra, classe) => {
    const per = t == null ? 'Noite' : periodo(t);
    if (per !== atual) { atual = per; ol.append(el('li', { class: 'periodo', text: per })); }
    ol.append(el('li', { class: 'momento ' + (classe || '') },
      el('time', { text: t == null ? '' : hora(t) }),
      el('div', {}, el('span', { text: texto }), extra ? el('small', { text: extra }) : null)));
  };
  for (const it of d.itens) {
    if (it.tipo === 'saida') add(it.t, 'Saída de ' + cidade(it.parada.nome));
    else if (it.tipo === 'dirigir') add(it.t, 'Dirigir até ' + cidade(it.para.nome), duracao(it.min) + ' · ' + km(it.metros) + (it.pausas ? ' · ' + it.pausas + (it.pausas === 1 ? ' pausa' : ' pausas') + ' de 15 min' : ''), 'estrada');
    else if (it.tipo === 'visita') add(it.t, it.parada.nome, 'visita de ' + duracao(it.min), 'visita');
    else if (it.tipo === 'passagem') add(it.t, 'Passa por ' + cidade(it.parada.nome));
    else if (it.tipo === 'chegada') add(it.t, (it.fim && !d.pernoite ? 'Chegada em ' : 'Chegada em ') + cidade(it.parada.nome), it.fim && !d.pernoite ? 'fim da viagem' : null, 'chegada');
  }
  if (d.pernoite) add(null, 'Dormir em ' + cidade(d.pernoite.nome), null, 'pernoite');
  return ol;
}

function sugestaoPernoite(v, d) {
  const box = el('div', { class: 'sugestao' }, el('p', { text: 'Passa do seu limite de ' + numBR(v.limiteHoras) + ' h. Procurando uma cidade no caminho para dormir…' }));
  const ponto = P.pontoDoLimite(v, d);
  if (!ponto) { box.firstChild.textContent = 'Passa do seu limite de ' + numBR(v.limiteHoras) + ' h. Ponha uma parada com 1 noite no meio do caminho.'; return box; }
  const chave = ponto.lat.toFixed(3) + ',' + ponto.lng.toFixed(3);
  const mostrar = (c) => {
    if (!c) { box.firstChild.textContent = 'Passa do seu limite. Não achei uma cidade perto do ponto certo; ponha uma parada com 1 noite na aba Rota.'; return; }
    box.replaceChildren(
      el('p', {}, 'Para não passar de ' + numBR(v.limiteHoras) + ' h, durma perto de ', el('b', { text: c.nome }), '.'),
      el('button', {
        type: 'button', class: 'btn btn-principal btn-medio', text: 'Dormir em ' + cidade(c.nome),
        onclick: () => {
          if (v.paradas.length >= M.MAX_PARADAS) { box.firstChild.textContent = 'Já são ' + M.MAX_PARADAS + ' paradas, o máximo. Tire uma na aba Rota.'; return; }
          const pos = P.posicaoNoTrecho(v, ponto.leg);
          v.paradas.splice(pos, 0, M.novaParada({ nome: c.nome, lat: c.lat, lng: c.lng, noites: 1 }));
          M.mudou({ rota: true });
        },
      }));
  };
  if (sugestoes.has(chave)) mostrar(sugestoes.get(chave));
  else cidadePerto(ponto.lat, ponto.lng).then((c) => { sugestoes.set(chave, c); mostrar(c); }).catch(() => mostrar(null));
  return box;
}
