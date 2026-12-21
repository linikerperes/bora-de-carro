// Peças de tela usadas por várias abas.
import { $, el, lerNumero, mostrarNumero } from './util.js';
import { STATUS, acoes } from './modelo.js';

export function status(txt, erro) {
  const s = $('status');
  if (!s) return;
  s.textContent = txt || '';
  s.className = 'status' + (erro ? ' erro' : '');
}

export function campo(rotulo, entrada, dica) {
  return el('label', { class: 'campo' }, el('span', { text: rotulo }), entrada, dica ? el('small', { class: 'dica', text: dica }) : null);
}

export function entradaNumero(valor, placeholder, aoMudar, rotulo, milhar = false) {
  const i = el('input', {
    type: 'text', inputMode: 'decimal', autocomplete: 'off', placeholder: placeholder || '',
    value: mostrarNumero(valor), 'aria-label': rotulo || placeholder || '',
  });
  i.addEventListener('input', () => aoMudar(lerNumero(i.value, milhar)));
  return i;
}

export function passo(valor, min, max, aoMudar, rotulo) {
  return el('div', { class: 'passo', role: 'group', 'aria-label': rotulo },
    el('button', { type: 'button', class: 'passo-btn', 'aria-label': 'Diminuir ' + rotulo, text: '−', disabled: valor <= min, onclick: () => aoMudar(valor - 1) }),
    el('output', { text: String(valor) }),
    el('button', { type: 'button', class: 'passo-btn', 'aria-label': 'Aumentar ' + rotulo, text: '+', disabled: valor >= max, onclick: () => aoMudar(valor + 1) }));
}

export function seletorStatus(valor, aoMudar) {
  const s = el('select', { class: 'status-sel s-' + valor, 'aria-label': 'Situação do gasto' },
    Object.entries(STATUS).map(([k, r]) => el('option', { value: k, text: r, selected: k === valor })));
  s.addEventListener('change', () => { s.className = 'status-sel s-' + s.value; aoMudar(s.value); });
  return s;
}

export function cartaoAvisos(avisos, max = 3) {
  if (!avisos || !avisos.length) return null;
  const lista = el('ul', { class: 'avisos-lista' });
  avisos.forEach((a, i) => lista.append(el('li', { class: 'aviso ' + a.nivel, hidden: i >= max },
    el('span', { text: a.texto }),
    a.aba ? el('button', { type: 'button', class: 'link', text: 'Ver', onclick: () => acoes.irPara(a.aba, a) }) : null)));
  const card = el('section', { class: 'cartao avisos', 'aria-label': 'Avisos' }, el('h2', { text: 'Avisos' }), lista);
  if (avisos.length > max) {
    card.append(el('button', {
      type: 'button', class: 'link', text: 'Ver todos (' + avisos.length + ')',
      onclick: (e) => { lista.querySelectorAll('li').forEach((li) => { li.hidden = false; }); e.currentTarget.remove(); },
    }));
  }
  return card;
}

// ---------- Mapas e navegação ----------
export function linkGoogleMaps(pontos) {
  const o = pontos[0], d = pontos[pontos.length - 1];
  const meio = pontos.slice(1, -1).map((p) => p.lat + ',' + p.lng).join('|');
  return 'https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=' + o.lat + ',' + o.lng +
    '&destination=' + d.lat + ',' + d.lng + (meio ? '&waypoints=' + encodeURIComponent(meio) : '');
}
export const linkWaze = (p) => 'https://waze.com/ul?ll=' + p.lat + ',' + p.lng + '&navigate=yes';
export const linkLugar = (p) => 'https://www.google.com/maps/search/?api=1&query=' + p.lat + ',' + p.lng;

export function novoMapa(div) {
  const m = L.map(div, { zoomControl: true, attributionControl: true });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 18, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(m);
  return m;
}
// Pino redondo com uma letra ou um emoji (texto sempre nosso, nunca vindo de fora).
export function pino(txt, cor, tamanho = 28) {
  return L.divIcon({
    className: 'pino', iconSize: [tamanho, tamanho], iconAnchor: [tamanho / 2, tamanho / 2],
    html: '<span style="background:' + cor + ';width:' + tamanho + 'px;height:' + tamanho + 'px">' + txt + '</span>',
  });
}
export const popup = (...linhas) => el('div', { class: 'popup' }, linhas.filter(Boolean).map((t, i) => (i ? el('div', { text: t }) : el('b', { text: t }))));
