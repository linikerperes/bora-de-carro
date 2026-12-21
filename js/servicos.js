// Serviços públicos e grátis chamados direto do navegador (todos liberam CORS).
import { esperar, metros } from './util.js';

const Calc = window.Calc;

// ---------- Rotas (OSRM) ----------
const OSRM = [
  'https://router.project-osrm.org/route/v1/driving/',
  'https://routing.openstreetmap.de/routed-car/route/v1/driving/',
];
let fila = Promise.resolve();
let ultima = 0;
// O servidor público pede no máximo 1 pedido por segundo.
function suaVez() {
  const vez = fila.then(async () => {
    const espera = 1100 - (Date.now() - ultima);
    if (espera > 0) await esperar(espera);
    ultima = Date.now();
  });
  fila = vez.catch(() => {});
  return vez;
}

export async function rotear(pontos, { passos = true } = {}) {
  const coords = pontos.map((p) => (+p.lng).toFixed(5) + ',' + (+p.lat).toFixed(5)).join(';');
  const q = passos ? '?overview=false&steps=true&geometries=polyline6' : '?overview=false';
  let erro = null;
  for (const host of OSRM) {
    await suaVez();
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 20000);
    try {
      const r = await fetch(host + coords + q, { signal: ctrl.signal });
      const j = await r.json();
      if (j.code === 'NoRoute') throw new Error('não existe caminho de carro entre esses pontos');
      if (j.code !== 'Ok' || !j.routes || !j.routes[0]) throw new Error(j.message || j.code || 'sem rota');
      return j.routes[0];
    } catch (e) {
      if (/não existe caminho/.test(e.message)) throw e;
      erro = e;
    } finally {
      clearTimeout(t);
    }
  }
  throw new Error('o servidor de rotas não respondeu (' + ((erro && erro.message) || erro) + '). Tente de novo em instantes.');
}

// ---------- Lugares (Photon, dados do OpenStreetMap) ----------
const PHOTON = 'https://photon.komoot.io';
const BBOX_BR = '-74.1,-33.9,-34.7,5.4';

export async function buscarLugares(q, signal) {
  const r = await fetch(PHOTON + '/api/?q=' + encodeURIComponent(q) + '&limit=10&bbox=' + BBOX_BR, { signal });
  const j = await r.json();
  const vistos = new Set(), out = [];
  for (const f of j.features || []) {
    const p = f.properties || {};
    if (p.countrycode !== 'BR') continue;
    const nome = p.name || [p.street, p.housenumber].filter(Boolean).join(', ') || p.city || '';
    if (!nome) continue;
    const detalhe = [p.city && p.city !== nome ? p.city : null, p.state].filter(Boolean).join(' – ');
    const k = nome + '|' + detalhe;
    if (vistos.has(k)) continue;
    vistos.add(k);
    out.push({ nome, detalhe, uf: p.state || '', lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0] });
  }
  return out.slice(0, 6);
}

// Tipos de atração (etiquetas do OpenStreetMap) e tempo de visita sugerido, em minutos.
export const TIPOS = {
  cachoeira: { rotulo: 'Cachoeiras', icone: '💧', visita: 90, tags: ['waterway:waterfall'] },
  mirante: { rotulo: 'Mirantes e picos', icone: '⛰️', visita: 45, tags: ['tourism:viewpoint', 'natural:peak'] },
  praia: { rotulo: 'Praias', icone: '🏖️', visita: 120, tags: ['natural:beach'] },
  natureza: { rotulo: 'Natureza', icone: '🌳', visita: 120, tags: ['leisure:nature_reserve', 'boundary:national_park', 'natural:cave_entrance'] },
  historia: { rotulo: 'Museus e história', icone: '🏛️', visita: 75, tags: ['tourism:museum', 'historic:fort', 'historic:castle', 'historic:monument'] },
  criancas: { rotulo: 'Para crianças', icone: '🎡', visita: 180, tags: ['tourism:zoo', 'tourism:theme_park', 'tourism:aquarium', 'leisure:water_park'] },
  atracao: { rotulo: 'Atrações', icone: '⭐', visita: 60, tags: ['tourism:attraction'] },
};
const TIPO_DA_TAG = {};
for (const [k, t] of Object.entries(TIPOS)) for (const tag of t.tags) TIPO_DA_TAG[tag] = k;

// Atrações a até raioKm de um ponto (as 50 mais perto).
export async function atracoesPerto(lat, lng, raioKm, tipos, signal) {
  const tags = tipos.flatMap((t) => (TIPOS[t] ? TIPOS[t].tags : []));
  if (!tags.length) return [];
  const url = PHOTON + '/reverse?lat=' + lat.toFixed(5) + '&lon=' + lng.toFixed(5) + '&radius=' + raioKm +
    '&limit=50&' + tags.map((t) => 'osm_tag=' + encodeURIComponent(t)).join('&');
  const r = await fetch(url, { signal });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = await r.json();
  const out = [];
  for (const f of j.features || []) {
    const p = f.properties || {};
    if (!p.name || p.countrycode && p.countrycode !== 'BR') continue;
    const tipo = TIPO_DA_TAG[p.osm_key + ':' + p.osm_value];
    if (!tipo) continue;
    out.push({
      id: (p.osm_type || '') + (p.osm_id || ''), nome: String(p.name).slice(0, 100), tipo,
      lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0],
      lugar: [p.city, p.state].filter(Boolean).join(' – '),
    });
  }
  return out;
}

// Cidade ou vila mais perto de um ponto (para sugerir onde dormir).
export async function cidadePerto(lat, lng) {
  const base = PHOTON + '/reverse?lat=' + lat.toFixed(5) + '&lon=' + lng.toFixed(5);
  for (const extra of ['&radius=40&limit=1&osm_tag=place:city&osm_tag=place:town', '&limit=1']) {
    try {
      const j = await (await fetch(base + extra)).json();
      const f = j.features && j.features[0];
      if (!f) continue;
      const p = f.properties || {};
      const nome = extra.includes('place:') ? p.name : p.city || p.name;
      if (!nome) continue;
      return { nome: nome + (p.state ? ', ' + p.state : ''), lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0] };
    } catch (e) { /* tenta a próxima */ }
  }
  return null;
}

// Foto e resumo da Wikipédia para lugares com página de mesmo nome (até 50 por chamada).
// Só aceita a página se ela fica a menos de 5 km do lugar, para não confundir homônimos.
export async function fotosWikipedia(itens) {
  const porNome = new Map();
  for (const it of itens) if (!it.nome.includes('|') && !porNome.has(it.nome)) porNome.set(it.nome, it);
  const nomes = [...porNome.keys()].slice(0, 50);
  const out = new Map();
  if (!nomes.length) return out;
  const url = 'https://pt.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&origin=*&redirects=1' +
    '&prop=pageimages%7Ccoordinates%7Cdescription&piprop=thumbnail&pithumbsize=480&pilimit=50&colimit=50&titles=' +
    encodeURIComponent(nomes.join('|'));
  const j = await (await fetch(url)).json();
  const q = j.query || {};
  const origem = new Map(nomes.map((n) => [n, n]));
  for (const n of q.normalized || []) origem.set(n.to, origem.get(n.from) || n.from);
  for (const r of q.redirects || []) origem.set(r.to, origem.get(r.from) || r.from);
  for (const p of q.pages || []) {
    if (p.missing || !p.coordinates || !p.coordinates[0]) continue;
    const nome = origem.get(p.title) || p.title;
    const it = porNome.get(nome);
    if (!it || metros(it.lat, it.lng, p.coordinates[0].lat, p.coordinates[0].lon) > 5000) continue;
    out.set(nome, {
      foto: p.thumbnail && p.thumbnail.source,
      resumo: p.description || '',
      url: 'https://pt.wikipedia.org/wiki/' + encodeURIComponent(p.title.replace(/ /g, '_')),
    });
  }
  return out;
}

// ---------- Base de pedágios (RotaFrete) ----------
const BASE_URL = 'https://raw.githubusercontent.com/Fiscotrans/RotaFrete-Pedagios/main/v1.json';
const CHAVE_BASE = 'bora-de-carro:base';
const VALIDADE = 12 * 3600 * 1000;
let base = null;

async function sha256(txt) {
  if (!window.crypto || !crypto.subtle) return null;
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(txt));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function lerBase(arq, fonte) {
  if (!arq || typeof arq.payload !== 'string') throw new Error('formato inesperado');
  const h = await sha256(arq.payload);
  if (h && arq.sha256 && h !== arq.sha256) throw new Error('arquivo corrompido');
  const pracas = Calc.normalizarPracas(JSON.parse(arq.payload));
  const datas = pracas.map((p) => p.conferido).filter(Boolean).sort();
  const ufs = Array.from(new Set(pracas.map((p) => p.uf).filter(Boolean))).sort();
  return { pracas, ufs, fonte, conferidoAte: datas[datas.length - 1] || null };
}
export async function obterBase() {
  if (base) return base;
  try {
    const c = JSON.parse(localStorage.getItem(CHAVE_BASE) || 'null');
    if (c && Date.now() - c.quando < VALIDADE) { base = await lerBase(c.arq, 'online'); return base; }
  } catch (e) { /* cópia ruim: baixa de novo */ }
  try {
    const r = await fetch(BASE_URL, { cache: 'no-cache' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const arq = await r.json();
    base = await lerBase(arq, 'online');
    try { localStorage.setItem(CHAVE_BASE, JSON.stringify({ quando: Date.now(), arq })); } catch (e) { /* sem espaço */ }
  } catch (e) {
    const reserva = await (await fetch('pedagios-reserva.json')).json();
    base = await lerBase(reserva, 'cópia guardada no site');
  }
  return base;
}
