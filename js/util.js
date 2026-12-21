// Ferramentas pequenas usadas em todo lugar.

export const $ = (id) => document.getElementById(id);

// Cria um elemento: el('button', { class: 'btn', onclick: fn }, 'Texto', outroEl)
export function el(tag, props, ...filhos) {
  const e = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k === 'style') e.style.cssText = v;
      else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
      else if (k in e && !k.includes('-') && k !== 'list') e[k] = v;
      else e.setAttribute(k, v === true ? '' : String(v));
    }
  }
  for (const f of filhos.flat(Infinity)) {
    if (f == null || f === false) continue;
    e.append(f instanceof Node ? f : String(f));
  }
  return e;
}

// ---------- Números, dinheiro, tempo ----------
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export const reais = (c) => (c == null || !isFinite(c) ? '—' : BRL.format(c / 100));
export const numBR = (n, casas = 1) => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: casas }).format(n);
export const km = (m) => numBR(m / 1000) + ' km';

export function duracao(min) {
  min = Math.round(min);
  if (!(min > 0)) return '0 min';
  const h = Math.floor(min / 60), m = min % 60;
  return (h ? h + ' h' : '') + (h && m ? ' ' : '') + (m ? m + ' min' : '');
}

// Minutos desde a meia-noite do dia → "14:05"
export function hora(min) {
  const m = Math.round(min);
  const r = ((m % 1440) + 1440) % 1440;
  const extra = Math.floor(m / 1440);
  return String(Math.floor(r / 60)).padStart(2, '0') + ':' + String(r % 60).padStart(2, '0') +
    (extra > 0 ? ' do dia seguinte' : '');
}
export function horaEmMin(txt) {
  const m = /^(\d{1,2}):(\d{2})/.exec(txt || '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

// Aceita "6,50", "6.50", "1.234,56" e "R$ 10".
// Com milhar = true (valores em reais), "1.500" é mil e quinhentos; sem, "6.499" é seis e pouco.
export function lerNumero(v, milhar = false) {
  if (v === '' || v == null) return null;
  let t = String(v).trim().replace(/^R\$\s*/i, '').replace(/\s/g, '');
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if (milhar && /^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  if (t === '') return null;
  const n = Number(t);
  return isFinite(n) && n >= 0 ? n : null;
}
export const mostrarNumero = (n) => (n == null ? '' : String(n).replace('.', ','));

// ---------- Datas (texto AAAA-MM-DD, sem fuso) ----------
export function somarDias(iso, n) {
  if (!iso) return null;
  const [a, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10);
}
const SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
export function dataCurta(iso) {
  if (!iso) return '';
  const [a, m, d] = iso.split('-').map(Number);
  const dia = new Date(Date.UTC(a, m - 1, d)).getUTCDay();
  return SEMANA[dia] + ' ' + String(d).padStart(2, '0') + '/' + String(m).padStart(2, '0');
}

// ---------- Geografia ----------
const RAD = Math.PI / 180;
const M_POR_GRAU = 111195;
export function metros(aLat, aLng, bLat, bLng) {
  const dLat = (bLat - aLat) * RAD, dLng = (bLng - aLng) * RAD;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * RAD) * Math.cos(bLat * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(s)));
}
// Ponto mais perto numa linha de pontos [[lat, lng, ...], ...]: { d (metros), i (segmento), f (fração) }
export function maisPerto(pts, lat, lng) {
  if (!pts.length) return { d: Infinity, i: 0, f: 0 };
  if (pts.length === 1) return { d: metros(lat, lng, pts[0][0], pts[0][1]), i: 0, f: 0 };
  const cosL = Math.cos(lat * RAD);
  let melhor = { d: Infinity, i: 0, f: 0 };
  for (let i = 0; i < pts.length - 1; i++) {
    const ax = (pts[i][1] - lng) * cosL, ay = pts[i][0] - lat;
    const bx = (pts[i + 1][1] - lng) * cosL, by = pts[i + 1][0] - lat;
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    const f = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
    const px = ax + f * dx, py = ay + f * dy;
    const d = Math.sqrt(px * px + py * py) * M_POR_GRAU;
    if (d < melhor.d) melhor = { d, i, f };
  }
  return melhor;
}
export function decimar(pts, max) {
  if (pts.length <= max) return pts;
  const passo = (pts.length - 1) / (max - 1), out = [];
  for (let k = 0; k < max; k++) out.push(pts[Math.round(k * passo)]);
  return out;
}

// ---------- Outros ----------
export const uid = () => Math.random().toString(36).slice(2, 10);
export const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
export const cidade = (nome) => String(nome || '').split(',')[0].trim();

export function ler(chave, padrao) {
  try { const v = localStorage.getItem(chave); return v == null ? padrao : JSON.parse(v); } catch (e) { return padrao; }
}
export function gravar(chave, valor) {
  try { localStorage.setItem(chave, JSON.stringify(valor)); return true; } catch (e) { return false; }
}

// Texto ⇄ pedaço de link (base64 sem + / =)
export function paraLink(obj) {
  const b = new TextEncoder().encode(JSON.stringify(obj));
  let s = '';
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function doLink(txt) {
  let s = txt.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  const b = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
  return JSON.parse(new TextDecoder().decode(b));
}

// Roda tarefas com no máximo N ao mesmo tempo.
export async function emParalelo(itens, n, fn) {
  let prox = 0;
  const trabalhador = async () => { while (prox < itens.length) { const i = prox++; await fn(itens[i], i); } };
  await Promise.all(Array.from({ length: Math.min(n, itens.length) }, trabalhador));
}
