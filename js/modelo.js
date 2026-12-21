// Viagens salvas no aparelho, troca entre elas e link para compartilhar.
import { uid, ler, gravar, paraLink, doLink, cidade } from './util.js';

const CHAVE = 'bora-de-carro:v2';
const ANTIGA = 'bora-de-carro:v1';
export const STATUS = { estimado: 'Estimado', confirmado: 'Confirmado', pago: 'Pago' };

export function novaParada(o = {}) {
  return {
    id: uid(), nome: '', lat: null, lng: null, noites: 0,
    tipo: 'cidade', categoria: '', ref: '', visitaMin: 0, custo: null, custoStatus: 'estimado',
    diaria: null, diariaStatus: 'estimado', ...o,
  };
}
export function novaViagem(o = {}) {
  return {
    id: uid(), nome: 'Nova viagem', nomeManual: false, criada: Date.now(),
    paradas: [novaParada(), novaParada({ noites: 1 })], volta: false,
    saidaData: '', saidaHora: '08:00', voltarAte: '', limiteHoras: 8, pausas: true,
    consumo: null, preco: null, adultos: 1, criancas: 0, orcamento: null,
    comidaDia: null, comidaStatus: 'estimado', reservaPct: null,
    outros: [], incluir: [], notas: {}, recusados: [], calculo: null, ...o,
  };
}

// ---------- Limpeza (dados vindos de link ou de versões antigas) ----------
const txt = (v, max) => (v == null ? '' : String(v).slice(0, max));
const numOuNulo = (v, max = 1e9) => { const n = Number(v); return v == null || v === '' || !isFinite(n) || n < 0 ? null : Math.min(n, max); };
const inteiro = (v, min, max, padrao) => { const n = Math.round(Number(v)); return isFinite(n) ? Math.max(min, Math.min(max, n)) : padrao; };
const status = (v) => (STATUS[v] ? v : 'estimado');
const ident = (v) => (/^[\w-]{1,20}$/.test(String(v || '')) ? String(v) : uid());
export const MAX_PARADAS = 25, MAX_OUTROS = 50;
// Cálculo guardado só vale se tiver o formato que o plano.js espera.
const calculoValido = (c) => !!c && typeof c.chave === 'string' && Array.isArray(c.legs) && c.legs.every((l) =>
  l && Array.isArray(l.pts) && Array.isArray(l.pracas) && isFinite(l.metros) && isFinite(l.segundos));
const coord = (v, lim) => { const n = Number(v); return v == null || v === '' || !isFinite(n) || Math.abs(n) > lim ? null : n; };

function limparParada(p) {
  const q = novaParada({ id: ident(p.id) });
  q.nome = txt(p.nome, 120);
  q.lat = coord(p.lat, 90); q.lng = coord(p.lng, 180);
  if (q.lat == null || q.lng == null) { q.lat = null; q.lng = null; }
  q.noites = inteiro(p.noites, 0, 60, 0);
  q.tipo = p.tipo === 'atracao' ? 'atracao' : 'cidade';
  q.categoria = txt(p.categoria, 20);
  q.ref = txt(p.ref, 40);
  q.visitaMin = inteiro(p.visitaMin, 0, 1440, 0);
  q.custo = numOuNulo(p.custo); q.custoStatus = status(p.custoStatus);
  q.diaria = numOuNulo(p.diaria); q.diariaStatus = status(p.diariaStatus);
  return q;
}
export function limparViagem(o) {
  const v = novaViagem({ id: ident(o.id) });
  v.nome = txt(o.nome, 80) || 'Viagem';
  v.nomeManual = !!o.nomeManual;
  v.criada = Number(o.criada) || Date.now();
  v.paradas = (Array.isArray(o.paradas) ? o.paradas : []).slice(0, MAX_PARADAS + 5).map(limparParada);
  while (v.paradas.length < 2) v.paradas.push(novaParada());
  v.volta = !!o.volta;
  v.saidaData = /^\d{4}-\d{2}-\d{2}$/.test(o.saidaData || '') ? o.saidaData : '';
  v.saidaHora = /^\d{2}:\d{2}$/.test(o.saidaHora || '') ? o.saidaHora : '08:00';
  v.voltarAte = /^\d{4}-\d{2}-\d{2}$/.test(o.voltarAte || '') ? o.voltarAte : '';
  v.limiteHoras = o.limiteHoras === undefined ? 8 : numOuNulo(o.limiteHoras, 24);
  v.pausas = o.pausas !== false;
  v.consumo = numOuNulo(o.consumo, 100); v.preco = numOuNulo(o.preco, 100);
  v.adultos = inteiro(o.adultos, 0, 99, 1); v.criancas = inteiro(o.criancas, 0, 99, 0);
  v.orcamento = numOuNulo(o.orcamento);
  v.comidaDia = numOuNulo(o.comidaDia); v.comidaStatus = status(o.comidaStatus);
  v.reservaPct = numOuNulo(o.reservaPct, 100);
  v.outros = (Array.isArray(o.outros) ? o.outros : []).slice(0, MAX_OUTROS + 10).map((x) => ({
    id: ident(x && x.id), nome: txt(x && x.nome, 60), valor: numOuNulo(x && x.valor), status: status(x && x.status),
  }));
  v.incluir = (Array.isArray(o.incluir) ? o.incluir : []).slice(0, 300).map((x) => txt(x, 40));
  v.recusados = (Array.isArray(o.recusados) ? o.recusados : []).slice(0, 500).map((x) => txt(x, 40));
  v.notas = {};
  if (o.notas && typeof o.notas === 'object') for (const [k, n] of Object.entries(o.notas).slice(0, 200)) v.notas[txt(k, 10)] = txt(n, 2000);
  v.calculo = calculoValido(o.calculo) ? o.calculo : null;
  return v;
}

// ---------- Estado ----------
let dados = null;
const ouvintes = new Set();
export const acoes = {}; // preenchido pelo main.js (calcular, irPara, compartilhar…)

export function aoMudar(fn) { ouvintes.add(fn); }
export function mudou(oque = {}) { salvar(); for (const f of ouvintes) f(oque); }

export function carregar() {
  const d = ler(CHAVE, null);
  if (d && Array.isArray(d.viagens) && d.viagens.length) {
    dados = { atual: d.atual, viagens: d.viagens.map(limparViagem) };
  } else {
    const v = novaViagem();
    const antiga = ler(ANTIGA, null);
    if (antiga && Array.isArray(antiga.paradas)) {
      const ps = antiga.paradas.filter((p) => p && p.nome && p.lat != null).map((p) => novaParada({ nome: p.nome, lat: p.lat, lng: p.lng }));
      if (ps.length >= 2) {
        ps[ps.length - 1].noites = 1;
        v.paradas = ps;
        v.nome = cidade(ps[0].nome) + ' → ' + cidade(ps[ps.length - 1].nome);
      }
      v.volta = !!antiga.volta;
      v.consumo = antiga.consumo || null;
      v.preco = antiga.preco || null;
      v.incluir = (antiga.incluir || []).map(String);
    }
    dados = { atual: v.id, viagens: [limparViagem(v)] };
  }
  if (!dados.viagens.some((v) => v.id === dados.atual)) dados.atual = dados.viagens[0].id;
  salvar();
}

export function salvar() {
  if (gravar(CHAVE, dados)) return true;
  // Sem espaço: descarta os cálculos guardados das outras viagens (refaz quando abrir).
  for (const v of dados.viagens) if (v.id !== dados.atual) v.calculo = null;
  if (gravar(CHAVE, dados)) return true;
  const s = document.getElementById('status');
  if (s) { s.textContent = 'Não consegui guardar neste aparelho (sem espaço). Apague uma viagem antiga ou use "Compartilhar" para não perder esta.'; s.className = 'status erro'; }
  return false;
}

export const viagem = () => dados.viagens.find((v) => v.id === dados.atual);
export const viagens = () => dados.viagens;

export function escolher(id) { dados.atual = id; mudou({ viagem: true }); }
export function criar() {
  const v = novaViagem();
  dados.viagens.unshift(v);
  dados.atual = v.id;
  mudou({ viagem: true });
}
export function duplicar() {
  const c = JSON.parse(JSON.stringify(viagem()));
  c.id = uid();
  c.nome = c.nome + ' (cópia)';
  c.nomeManual = true;
  c.criada = Date.now();
  dados.viagens.unshift(c);
  dados.atual = c.id;
  mudou({ viagem: true });
}
export function apagar(id) {
  dados.viagens = dados.viagens.filter((v) => v.id !== id);
  if (!dados.viagens.length) dados.viagens.push(novaViagem());
  if (!dados.viagens.some((v) => v.id === dados.atual)) dados.atual = dados.viagens[0].id;
  mudou({ viagem: true });
}

// Nome automático "Curitiba → Florianópolis" enquanto a pessoa não der um nome.
export function nomeAutomatico(v) {
  if (v.nomeManual) return;
  const ps = v.paradas.filter((p) => p.lat != null && p.tipo !== 'atracao');
  if (ps.length >= 2) v.nome = cidade(ps[0].nome) + ' → ' + cidade(ps[ps.length - 1].nome) + (v.volta ? ' (ida e volta)' : '');
}

// ---------- Link ----------
const CAMPOS_LINK = ['id', 'nome', 'nomeManual', 'paradas', 'volta', 'saidaData', 'saidaHora', 'voltarAte', 'limiteHoras', 'pausas',
  'consumo', 'preco', 'adultos', 'criancas', 'orcamento', 'comidaDia', 'comidaStatus', 'reservaPct', 'outros', 'incluir', 'notas'];

function essencia(v) {
  const o = {};
  for (const k of CAMPOS_LINK) o[k] = v[k];
  o.paradas = v.paradas.filter((p) => p.lat != null).map((p) => ({ ...p, lat: +(+p.lat).toFixed(5), lng: +(+p.lng).toFixed(5) }));
  return o;
}
export function linkDaViagem(v = viagem()) {
  return location.origin + location.pathname + '#t=' + paraLink(essencia(v));
}

// Lê uma viagem do endereço (#t= novo ou #p= antigo). Devolve null se não houver.
export function viagemDoEndereco() {
  const h = location.hash;
  if (!h || h.length < 4) return null;
  try {
    const q = new URLSearchParams(h.slice(1));
    if (q.get('t')) { const v = limparViagem(doLink(q.get('t'))); v.calculo = null; return v; }
    if (q.get('p')) {
      const p = JSON.parse(q.get('p'));
      if (!Array.isArray(p) || p.length < 2) return null;
      const ps = p.slice(0, 12).map((x) => ({ nome: x[0], lat: x[1], lng: x[2] }));
      ps[ps.length - 1].noites = 1;
      const v = limparViagem({ paradas: ps, volta: q.get('v') === '1' });
      nomeAutomatico(v);
      return v.paradas.filter((x) => x.lat != null).length >= 2 ? v : null;
    }
  } catch (e) { return null; }
  return null;
}

// Guarda a viagem recebida por link. Se já existir com o mesmo id e for diferente, pergunta.
export function receber(v) {
  const existente = dados.viagens.find((x) => x.id === v.id);
  // Só sai da lista a viagem que está totalmente em branco (a que o app cria ao abrir pela primeira vez).
  const emBranco = (x) => !x.nomeManual && x.paradas.every((p) => !p.nome.trim()) && !x.saidaData && !x.voltarAte &&
    x.orcamento == null && x.comidaDia == null && x.consumo == null && x.preco == null && !x.outros.length && !Object.keys(x.notas).length;
  dados.viagens = dados.viagens.filter((x) => x === existente || !emBranco(x));
  if (!existente) {
    dados.viagens.unshift(v);
    dados.atual = v.id;
  } else if (JSON.stringify(essencia(existente)) === JSON.stringify(essencia(v))) {
    dados.atual = existente.id;
  } else if (confirm('Você já tem a viagem "' + existente.nome + '" neste aparelho.\n\nOK: trocar pela versão do link.\nCancelar: guardar a do link como cópia.')) {
    const i = dados.viagens.indexOf(existente);
    v.calculo = null;
    dados.viagens[i] = v;
    dados.atual = v.id;
  } else {
    v.id = uid();
    v.nome = v.nome + ' (do link)';
    v.nomeManual = true;
    dados.viagens.unshift(v);
    dados.atual = v.id;
  }
  salvar();
}
