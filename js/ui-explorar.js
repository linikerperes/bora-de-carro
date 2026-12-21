// Aba Explorar: atrações perto da rota, de uma cidade ou de onde você está, com o custo do desvio.
import { $, el, reais, km, numBR, duracao, hora, cidade, metros, maisPerto, ler, gravar, emParalelo, lerNumero, esperar } from './util.js';
import * as M from './modelo.js';
import * as P from './plano.js';
import { TIPOS, atracoesPerto, fotosWikipedia, rotear } from './servicos.js';
import { linkLugar, linkWaze, novoMapa, pino, popup, status } from './ui-comum.js';

const CHAVE = 'bora-de-carro:explorar';
const RAIOS = [2, 5, 10, 20];
const VISITAS = [30, 45, 60, 90, 120, 180, 240];
const prefs = Object.assign({ tipos: Object.keys(TIPOS), raio: 10 }, ler(CHAVE, {}));
let onde = 'rota';
let busca = null;   // { ctrl, viagem, itens: Map, modo, centro, legs, raio, feitos, total, fim }
let mapa = null;
let ctxAtual = null;
let autoBuscar = false; // vindo do botão "Atrações perto de…" da aba Dias

export function preparar(valor) { onde = valor; busca = null; autoBuscar = true; }

export function desenhar(raiz, ctx) {
  ctxAtual = ctx;
  const v = ctx.v;
  if (busca && busca.viagem !== v.id) { cancelar(); busca = null; }
  raiz.replaceChildren(cartaoFiltros(ctx), el('div', { id: 'exp-mapa', class: 'mapa', hidden: true }), el('div', { id: 'exp-lista', class: 'pilha' }));
  if (mapa) { mapa.remove(); mapa = null; }
  if (busca) desenharLista();
  else if (autoBuscar) { autoBuscar = false; buscar(); }
}
export function atualizar(ctx) { ctxAtual = ctx; }

// ---------- Filtros ----------
function opcoesOnde(ctx) {
  const v = ctx.v, ops = [];
  if (ctx.emDia) {
    const { pontos } = P.pontosDaRota(v);
    ops.push(['rota', 'Ao longo de toda a rota']);
    v.calculo.legs.forEach((l, i) => {
      const dia = ctx.dias && ctx.dias.find((d) => d.legs.includes(i));
      ops.push(['leg:' + i, (dia ? 'Dia ' + dia.n + ': ' : '') + cidade(pontos[i].nome) + ' → ' + cidade(pontos[i + 1].nome)]);
    });
  }
  v.paradas.forEach((p, k) => {
    if (p.lat != null && p.tipo !== 'atracao' && (k === 0 || p.noites > 0 || k === v.paradas.length - 1)) ops.push(['lugar:' + p.id, 'Perto de ' + cidade(p.nome)]);
  });
  ops.push(['gps', 'Perto de mim (usa sua localização)']);
  return ops;
}

function cartaoFiltros(ctx) {
  const ops = opcoesOnde(ctx);
  if (!ops.some((o) => o[0] === onde)) onde = ops[0][0];
  const sel = el('select', { 'aria-label': 'Onde procurar', onchange: (e) => { onde = e.target.value; } },
    ops.map(([val, txt]) => el('option', { value: val, text: txt, selected: val === onde })));
  const chips = el('div', { class: 'chips', role: 'group', 'aria-label': 'Tipos de lugar' },
    Object.entries(TIPOS).map(([k, t]) => el('button', {
      type: 'button', class: 'chip-btn', 'aria-pressed': String(prefs.tipos.includes(k)), text: t.icone + ' ' + t.rotulo,
      onclick: (e) => {
        prefs.tipos = prefs.tipos.includes(k) ? prefs.tipos.filter((x) => x !== k) : prefs.tipos.concat(k);
        e.currentTarget.setAttribute('aria-pressed', String(prefs.tipos.includes(k)));
        gravar(CHAVE, prefs);
      },
    })));
  const raios = el('div', { class: 'chips', role: 'group', 'aria-label': 'Distância máxima' },
    RAIOS.map((r) => el('button', {
      type: 'button', class: 'chip-btn', 'aria-pressed': String(prefs.raio === r), text: 'até ' + r + ' km',
      onclick: (e) => {
        prefs.raio = r;
        raios.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget)));
        gravar(CHAVE, prefs);
      },
    })));
  return el('section', { class: 'cartao' },
    el('h2', { text: 'Explorar' }),
    el('label', { class: 'campo' }, el('span', { text: 'Onde procurar' }), sel),
    el('div', { class: 'campo' }, el('span', { text: 'O que você quer ver' }), chips),
    el('div', { class: 'campo' }, el('span', { text: 'Longe da estrada no máximo' }), raios),
    el('button', { type: 'button', class: 'btn btn-principal', id: 'exp-buscar', text: 'Procurar', onclick: () => buscar() }),
    el('p', { class: 'dica', text: 'Lugares do OpenStreetMap; foto e resumo da Wikipédia quando o lugar tem página lá. Preço de entrada não aparece: confirme no site do lugar.' }));
}

// ---------- Busca ----------
function cancelar() { if (busca && busca.ctrl) busca.ctrl.abort(); }

function localizacao() {
  return new Promise((ok, falha) => {
    if (!navigator.geolocation) { falha(new Error('este navegador não informa a localização')); return; }
    navigator.geolocation.getCurrentPosition((p) => ok({ lat: p.coords.latitude, lng: p.coords.longitude }),
      (e) => falha(new Error(e.code === 1 ? 'a localização foi bloqueada. Libere em Ajustes › Safari › Localização' : 'não deu para saber onde você está')),
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 120000 });
  });
}

// Pontos espaçados ao longo dos trechos escolhidos, para procurar em volta de cada um.
function centrosNaRota(v, legs, raioQ) {
  const passo = raioQ * 1500;
  const out = [];
  for (const i of legs) {
    const pts = v.calculo.legs[i].pts;
    let prox = 0;
    for (const p of pts) if (p[3] >= prox) { out.push({ lat: p[0], lng: p[1] }); prox = p[3] + passo; }
    const u = pts[pts.length - 1];
    if (u) out.push({ lat: u[0], lng: u[1] });
  }
  // Ida e volta pela mesma estrada: não procura duas vezes no mesmo lugar.
  const unicos = [];
  for (const c of out) if (!unicos.some((u) => metros(u.lat, u.lng, c.lat, c.lng) < passo / 2)) unicos.push(c);
  out.length = 0; out.push(...unicos);
  if (out.length <= 40) return out;
  const passoI = (out.length - 1) / 39;
  return Array.from({ length: 40 }, (_, k) => out[Math.round(k * passoI)]);
}

async function buscar() {
  const v = M.viagem();
  const ctx = ctxAtual;
  if (!prefs.tipos.length) { status('Escolha pelo menos um tipo de lugar.', true); return; }
  cancelar();
  const ctrl = new AbortController();
  busca = { ctrl, viagem: v.id, chave: v.calculo ? v.calculo.chave : null, itens: new Map(), raio: prefs.raio, modo: 'rota', centro: null, legs: [], feitos: 0, total: 0, fim: false, erros: 0 };
  const b = busca;
  let centros;
  try {
    if (onde === 'gps') {
      status('Pegando sua localização…');
      b.centro = await localizacao();
      b.modo = 'lugar';
      b.nomeCentro = 'você';
      centros = [b.centro];
    } else if (onde.startsWith('lugar:')) {
      const p = v.paradas.find((x) => x.id === onde.slice(6));
      if (!p || p.lat == null) throw new Error('essa cidade não está mais na rota');
      b.centro = { lat: p.lat, lng: p.lng };
      b.modo = 'lugar';
      b.nomeCentro = cidade(p.nome);
      centros = [b.centro];
    } else {
      if (!ctx.emDia) throw new Error('calcule a rota primeiro');
      b.legs = onde === 'rota' ? v.calculo.legs.map((_, i) => i) : [Number(onde.slice(4))];
      centros = centrosNaRota(v, b.legs, Math.max(b.raio, 8));
    }
  } catch (e) {
    status('Não deu para procurar: ' + e.message + '.', true);
    busca = null;
    return;
  }
  b.total = centros.length;
  const raioQ = b.modo === 'lugar' ? b.raio : Math.max(b.raio, 8);
  status('Procurando lugares…');
  desenharLista();
  let agendado = false;
  const redesenhar = () => { if (agendado) return; agendado = true; setTimeout(() => { agendado = false; if (busca === b) desenharLista(); }, 400); };
  await emParalelo(centros, 3, async (c) => {
    if (ctrl.signal.aborted) return;
    try {
      const achados = await atracoesPerto(c.lat, c.lng, raioQ, prefs.tipos, ctrl.signal);
      for (const a of achados) guardar(v, b, a);
    } catch (e) {
      if (e.name !== 'AbortError') b.erros++;
      // O serviço pediu calma: para o lote e mostra o que já achou.
      if (/HTTP (429|503)/.test(e.message)) { b.limitado = true; ctrl.abort(); }
    }
    await esperar(250);
    b.feitos++;
    if (busca === b) status('Procurando lugares… ' + Math.round((b.feitos / b.total) * 100) + '%');
    redesenhar();
  });
  if (busca !== b || (ctrl.signal.aborted && !b.limitado)) return;
  b.fim = true;
  if (b.limitado) status('O serviço de lugares pediu uma pausa. Mostrando o que deu para achar; tente de novo daqui a alguns minutos.', !b.itens.size);
  else status(b.erros && b.erros === b.total ? 'O serviço de lugares não respondeu. Tente de novo em instantes.' : '', b.erros === b.total);
  desenharLista();
  // Fotos e resumos da Wikipédia (só para quem tem página com o mesmo nome e no mesmo lugar).
  const lista = [...b.itens.values()];
  for (let k = 0; k < Math.min(lista.length, 150); k += 50) {
    try {
      const fotos = await fotosWikipedia(lista.slice(k, k + 50));
      for (const a of lista.slice(k, k + 50)) { const f = fotos.get(a.nome); if (f) Object.assign(a, f, { wiki: true }); }
    } catch (e) { /* sem fotos: segue */ }
    if (busca !== b) return;
  }
  desenharLista();
}

function guardar(v, b, a) {
  if (b.itens.has(a.id) || v.recusados.includes(a.id) || v.paradas.some((p) => p.ref === a.id)) return;
  for (const x of b.itens.values()) if (x.nome === a.nome && metros(x.lat, x.lng, a.lat, a.lng) < 300) return;
  if (b.modo === 'lugar') {
    a.dist = metros(b.centro.lat, b.centro.lng, a.lat, a.lng);
    if (a.dist > b.raio * 1000) return;
  } else {
    let melhor = null;
    for (const i of b.legs) {
      const mp = maisPerto(v.calculo.legs[i].pts, a.lat, a.lng);
      if (!melhor || mp.d < melhor.d) melhor = { d: mp.d, leg: i };
    }
    if (!melhor || melhor.d > b.raio * 1000) return;
    a.dist = melhor.d;
  }
  b.itens.set(a.id, a);
}

// Trechos onde a busca vale: os escolhidos, se a rota não mudou desde a busca; senão, todos.
function trechosValidos(v) {
  const todos = v.calculo.legs.map((_, i) => i);
  if (!busca || busca.modo !== 'rota' || busca.chave !== v.calculo.chave) return todos;
  return busca.legs;
}

// Trecho mais perto e posição ao longo dele, com a rota de agora.
// Na ida e volta pela mesma estrada, fica com o primeiro trecho (a ida).
function posicionar(v, a) {
  const cand = trechosValidos(v).map((i) => {
    const l = v.calculo.legs[i];
    const mp = maisPerto(l.pts, a.lat, a.lng);
    const p = l.pts[mp.i] || [0, 0, 0, 0], q = l.pts[mp.i + 1] || p;
    return { d: mp.d, leg: i, pos: p[3] + mp.f * (q[3] - p[3]) };
  });
  const min = Math.min(...cand.map((c) => c.d));
  return cand.find((c) => c.d <= min + 500) || cand[0];
}

// ---------- Lista ----------
function desenharLista() {
  const box = $('exp-lista');
  if (!box || !busca) return;
  const v = M.viagem();
  const b = busca;
  const emDia = P.calculoEmDia(v);
  const itens = [...b.itens.values()];
  if (emDia) for (const a of itens) Object.assign(a, { pos: posicionar(v, a) });
  if (!itens.length) {
    box.replaceChildren(el('p', { class: 'vazio', text: b.fim ? 'Nada encontrado com esses filtros. Tente outros tipos ou uma distância maior.' : 'Procurando…' }));
    desenharMapa(v, []);
    return;
  }
  const blocos = [];
  if (b.modo === 'lugar') {
    itens.sort((x, y) => (y.wiki ? 1 : 0) - (x.wiki ? 1 : 0) || x.dist - y.dist);
    blocos.push(grupo('Perto de ' + b.nomeCentro, itens));
  } else {
    const { pontos } = P.pontosDaRota(v);
    const porLeg = new Map();
    for (const a of itens) { const k = a.pos ? a.pos.leg : 0; if (!porLeg.has(k)) porLeg.set(k, []); porLeg.get(k).push(a); }
    for (const k of [...porLeg.keys()].sort((x, y) => x - y)) {
      const lista = porLeg.get(k).sort((x, y) => (y.wiki ? 1 : 0) - (x.wiki ? 1 : 0) || (x.pos ? x.pos.pos : 0) - (y.pos ? y.pos.pos : 0));
      blocos.push(grupo(pontos[k] && pontos[k + 1] ? cidade(pontos[k].nome) + ' → ' + cidade(pontos[k + 1].nome) : 'Na rota', lista));
    }
  }
  box.replaceChildren(el('p', { class: 'contagem', text: itens.length + (itens.length === 1 ? ' lugar' : ' lugares') + (b.fim ? '' : ' até agora…') }), ...blocos);
  desenharMapa(v, itens);
}

function grupo(titulo, lista) {
  const MAX = 6;
  const sec = el('section', { class: 'grupo-atr' }, el('h3', { text: titulo + ' (' + lista.length + ')' }));
  lista.forEach((a, i) => sec.append(cartaoAtracao(a, i >= MAX)));
  if (lista.length > MAX) {
    sec.append(el('button', {
      type: 'button', class: 'btn btn-leve', text: 'Mostrar mais ' + (lista.length - MAX),
      onclick: (e) => { sec.querySelectorAll('.atr[hidden]').forEach((x) => { x.hidden = false; }); e.currentTarget.remove(); },
    }));
  }
  return sec;
}

function textoDistancia(a) {
  if (busca.modo === 'lugar') return 'a ' + km(a.dist) + ' de ' + busca.nomeCentro + ' (em linha reta)';
  return a.dist < 300 ? 'na beira da estrada' : 'a ' + km(a.dist) + ' da estrada (em linha reta)';
}

function cartaoAtracao(a, escondido) {
  const t = TIPOS[a.tipo];
  const v = M.viagem();
  const painel = el('div', { class: 'desvio', hidden: true });
  const card = el('article', { class: 'atr', hidden: escondido, id: 'atr-' + a.id });
  if (a.foto) card.append(el('img', { class: 'atr-foto', src: a.foto, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer' }));
  const podeDesviar = P.calculoEmDia(v);
  card.append(el('div', { class: 'atr-corpo' },
    el('div', { class: 'atr-tipo', text: t.icone + ' ' + t.rotulo }),
    el('h4', { text: a.nome }),
    a.resumo ? el('p', { class: 'atr-resumo', text: a.resumo }) : null,
    el('small', { text: textoDistancia(a) + (a.lugar ? ' · ' + a.lugar : '') }),
    el('div', { class: 'linha-acoes' },
      podeDesviar ? el('button', { type: 'button', class: 'btn btn-leve', text: busca.modo === 'lugar' ? 'Pôr no roteiro?' : 'Ver o desvio', onclick: () => verDesvio(a, painel) }) : null,
      el('a', { class: 'btn btn-leve', href: busca.modo === 'lugar' ? linkWaze(a) : linkLugar(a), target: '_blank', rel: 'noopener', text: busca.modo === 'lugar' ? 'Ir agora (Waze)' : 'Ver no mapa' }),
      a.url ? el('a', { class: 'btn btn-leve', href: a.url, target: '_blank', rel: 'noopener', text: 'Wikipédia' }) : null,
      el('button', { type: 'button', class: 'btn btn-leve', text: 'Agora não', onclick: () => recusar(a) })),
    painel));
  return card;
}

function recusar(a) {
  const v = M.viagem();
  if (!v.recusados.includes(a.id)) v.recusados.push(a.id);
  M.salvar();
  if (busca) busca.itens.delete(a.id);
  desenharLista();
}

// ---------- Desvio ----------
async function verDesvio(a, painel) {
  const v = M.viagem();
  if (!P.calculoEmDia(v)) return;
  painel.hidden = false;
  painel.replaceChildren(el('p', { class: 'dica', text: 'Calculando o desvio…' }));
  const pos = posicionar(v, a);
  const { pontos } = P.pontosDaRota(v);
  try {
    const rt = await rotear([pontos[pos.leg], a, pontos[pos.leg + 1]], { passos: false });
    a.desvio = { leg: pos.leg, chave: v.calculo.chave, legs: rt.legs.map((l) => ({ metros: l.distance, segundos: l.duration })) };
    if (a.visitaMin == null) a.visitaMin = t(a).visita;
    mostrarDesvio(a, painel);
  } catch (e) {
    painel.replaceChildren(el('p', { class: 'erro', text: 'Não deu para calcular o desvio: ' + e.message }));
  }
}
const t = (a) => TIPOS[a.tipo];

function novaParadaDe(a) {
  return M.novaParada({ nome: a.nome, lat: a.lat, lng: a.lng, tipo: 'atracao', categoria: a.tipo, ref: a.id, visitaMin: a.visitaMin, custo: a.custo == null ? null : a.custo });
}

// Viagem de mentira com a atração dentro, para comparar antes de aceitar.
function simular(v, a) {
  const c = JSON.parse(JSON.stringify(v));
  const i = a.desvio.leg;
  c.paradas.splice(P.posicaoNoTrecho(c, i), 0, novaParadaDe(a));
  const legs = v.calculo.legs.slice();
  const velho = legs[i];
  legs.splice(i, 1,
    { metros: a.desvio.legs[0].metros, segundos: a.desvio.legs[0].segundos, pts: [], pracas: velho.pracas },
    { metros: a.desvio.legs[1].metros, segundos: a.desvio.legs[1].segundos, pts: [], pracas: [] });
  c.calculo = { ...v.calculo, legs, chave: P.chaveDaRota(c) };
  const dias = P.montarDias(c);
  return { c, dias, gastos: P.montarGastos(c, dias) };
}

function mostrarDesvio(a, painel) {
  const v = M.viagem();
  if (!P.calculoEmDia(v) || a.desvio.chave !== v.calculo.chave) { verDesvio(a, painel); return; }
  const velho = v.calculo.legs[a.desvio.leg];
  const extraM = a.desvio.legs[0].metros + a.desvio.legs[1].metros - velho.metros;
  const extraMin = (a.desvio.legs[0].segundos + a.desvio.legs[1].segundos - velho.segundos) / 60;
  const antes = { dias: P.montarDias(v) };
  antes.gastos = P.montarGastos(v, antes.dias);
  const depois = simular(v, a);
  const diaA = antes.dias.find((d) => d.legs.includes(a.desvio.leg));
  const diaD = depois.dias.find((d) => d.legs.includes(a.desvio.leg));
  const combExtra = window.Calc.combustivelCentavos(Math.max(0, extraM) / 1000, v.consumo, v.preco);
  const linhas = [];
  linhas.push(el('p', { class: 'desvio-principal' }, el('b', { text: '+' + km(Math.max(0, extraM)) + ' e +' + duracao(Math.max(0, extraMin)) }), ' de direção, contando ir e voltar para a estrada.'));
  const visita = el('select', { 'aria-label': 'Tempo de visita' }, VISITAS.map((m) => el('option', { value: m, text: duracao(m), selected: m === a.visitaMin })));
  visita.addEventListener('change', () => { a.visitaMin = Number(visita.value); mostrarDesvio(a, painel); });
  const custo = el('input', { type: 'text', inputMode: 'decimal', placeholder: 'se souber', value: a.custo == null ? '' : String(a.custo).replace('.', ','), 'aria-label': 'Custo do passeio' });
  custo.addEventListener('change', () => { a.custo = lerNumero(custo.value, true); mostrarDesvio(a, painel); });
  linhas.push(el('div', { class: 'duas' },
    el('label', { class: 'campo' }, el('span', { text: 'Tempo de visita (sugestão)' }), visita),
    el('label', { class: 'campo' }, el('span', { text: 'Custo do passeio (R$)' }), custo)));
  const fatos = el('ul', { class: 'impactos' });
  fatos.append(el('li', { text: combExtra == null ? 'Combustível a mais: informe consumo e preço na aba Rota.' : 'Combustível a mais: ' + reais(combExtra) + ' (estimativa).' }));
  if (diaA && diaD && diaA.chegadaMin != null && diaD.chegadaMin != null) {
    const ultimo = diaD.itens.filter((x) => x.tipo === 'chegada').pop();
    fatos.append(el('li', { text: 'Chegada em ' + cidade(ultimo ? ultimo.parada.nome : '') + ': ' + hora(diaA.chegadaMin) + ' → ' + hora(diaD.chegadaMin) + ' (dia ' + diaD.n + ').' }));
  }
  if (diaD) {
    const passa = v.limiteHoras > 0 && diaD.dirigindoMin > v.limiteHoras * 60 + 5;
    fatos.append(el('li', { class: passa ? 'alerta-txt' : '', text: 'Dia ' + diaD.n + ' fica com ' + duracao(diaD.dirigindoMin) + ' ao volante' + (v.limiteHoras > 0 ? ' (seu limite: ' + numBR(v.limiteHoras) + ' h)' : '') + '.' }));
    if (diaD.chegadaMin > 22 * 60) fatos.append(el('li', { class: 'alerta-txt', text: 'Chegada depois das 22h.' }));
  }
  if (v.orcamento != null) {
    fatos.append(el('li', { class: depois.gastos.saldo < 0 ? 'alerta-txt' : '', text: 'Sobra do orçamento: ' + reais(antes.gastos.saldo) + ' → ' + reais(depois.gastos.saldo) + (a.custo == null ? ' (sem o preço da entrada)' : '') + '.' }));
  }
  const fimAntes = antes.dias[antes.dias.length - 1], fimDepois = depois.dias[depois.dias.length - 1];
  if (fimAntes && fimDepois && depois.dias.length !== antes.dias.length) fatos.append(el('li', { class: 'alerta-txt', text: 'A viagem passa a ter ' + depois.dias.length + ' dias.' }));
  if (extraMin > a.visitaMin) fatos.append(el('li', { class: 'alerta-txt', text: 'O desvio leva mais tempo que a visita: talvez não compense.' }));
  linhas.push(fatos);
  linhas.push(el('div', { class: 'linha-acoes' },
    el('button', { type: 'button', class: 'btn btn-principal btn-medio', text: 'Pôr no roteiro', onclick: () => aceitar(a) }),
    el('button', { type: 'button', class: 'btn btn-leve', text: 'Agora não', onclick: () => recusar(a) })));
  painel.replaceChildren(...linhas);
}

function aceitar(a) {
  const v = M.viagem();
  if (!P.calculoEmDia(v)) return;
  if (v.paradas.length >= M.MAX_PARADAS) { status('Já são ' + M.MAX_PARADAS + ' paradas, o máximo. Tire uma antes de pôr outra.', true); return; }
  const pos = posicionar(v, a);
  v.paradas.splice(P.posicaoNoTrecho(v, pos.leg), 0, novaParadaDe(a));
  if (busca) busca.itens.delete(a.id);
  status(a.nome + ' entrou no roteiro. Recalculando…');
  M.mudou({ rota: true });
}

// ---------- Mapa ----------
function desenharMapa(v, itens) {
  const div = $('exp-mapa');
  if (!div || !window.L) return;
  if (!itens.length) { div.hidden = true; return; }
  div.hidden = false;
  if (!mapa) mapa = novoMapa(div);
  else mapa.eachLayer((l) => { if (!(l instanceof L.TileLayer)) mapa.removeLayer(l); });
  const grupoL = L.featureGroup().addTo(mapa);
  if (P.calculoEmDia(v)) for (const l of v.calculo.legs) L.polyline(l.pts.map((q) => [q[0], q[1]]), { color: '#0f7a57', weight: 4, opacity: 0.6 }).addTo(mapa);
  if (busca && busca.centro) L.circleMarker([busca.centro.lat, busca.centro.lng], { radius: 8, color: '#fff', weight: 3, fillColor: '#2b6cb0', fillOpacity: 1 }).addTo(grupoL);
  for (const a of itens) {
    L.marker([a.lat, a.lng], { icon: pino(TIPOS[a.tipo].icone, '#ffffff', 26) })
      .bindPopup(popup(a.nome, TIPOS[a.tipo].rotulo))
      .on('click', () => { const c = $('atr-' + a.id); if (c) { c.hidden = false; c.scrollIntoView({ behavior: 'smooth', block: 'center' }); } })
      .addTo(grupoL);
  }
  setTimeout(() => { if (!mapa) return; mapa.invalidateSize(); const lim = grupoL.getBounds(); if (lim.isValid()) mapa.fitBounds(lim, { padding: [20, 20], maxZoom: 13 }); }, 60);
}
