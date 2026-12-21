// Cálculo puro de pedágio e combustível (mesmo código do complemento do TREK).
(function (root) {
'use strict';
// Cálculo puro (sem rede, sem TREK): rota decodificada × praças de pedágio.

// Distância máxima entre a praça e a rota para contar a passagem.
const RAIO_M = 200;
// Praça de outra rodovia tão perto da rota fica para conferir em vez de ser descartada.
const PERTO_M = 40;
const SENTIDO_CARDEAL = { norte: 1, sul: 1, leste: 1, oeste: 1 };

// Polyline com 6 casas (formato do OSRM com geometries=polyline6).
function decodePolyline(str, precision = 6) {
  const factor = Math.pow(10, precision);
  const pts = [];
  let i = 0, lat = 0, lng = 0;
  while (i < str.length) {
    for (const which of [0, 1]) {
      let shift = 0, result = 0, b;
      do { b = str.charCodeAt(i++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
      const d = (result & 1) ? ~(result >> 1) : (result >> 1);
      if (which === 0) lat += d; else lng += d;
    }
    pts.push([lat / factor, lng / factor]);
  }
  return pts;
}

// Registro RotaFrete → praça normalizada. Carro = 1 tarifa básica (o valor "por eixo").
function normalizarPracas(payload) {
  const out = [];
  for (const r of payload) {
    const [id, nome, rodovia, km, sentido, lat, lng, porEixo, conc, url, uf, minEixos, meta] = r;
    if (typeof lat !== 'number' || typeof lng !== 'number') continue;
    if (minEixos && minEixos > 2) continue; // só cobra veículos maiores
    let centavos = porEixo;
    let derivado = false;
    if (!centavos && meta && Array.isArray(meta.rates) && meta.rates[0] && meta.rates[0]['2']) {
      centavos = Math.round(meta.rates[0]['2'] / 2);
      derivado = true;
    }
    out.push({
      id, nome, rodovia, km, sentido: String(sentido || 'ambos').toLowerCase(), lat, lng,
      centavos: centavos || null, derivado, concessionaria: conc, url, uf,
      conferido: meta && meta.checked || null,
      freeFlow: !!(meta && meta.flow),
      revisar: !!(meta && meta.review),
      tarifaEspecial: !!(meta && meta.period),
      periodo: meta && meta.period || null,
    });
  }
  return out;
}

// Projeção local em metros (boa para distâncias curtas).
function proj(lat0) {
  const kx = 111320 * Math.cos(lat0 * Math.PI / 180), ky = 110540;
  return (lat, lng) => [lng * kx, lat * ky];
}

function distPontoSegmento(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  const qx = ax + t * dx, qy = ay + t * dy;
  return Math.hypot(px - qx, py - qy);
}

// Rodovia "BR 101", "BR-101;SC-401" → ["BR-101", "SC-401"].
function normalizarRefs(s) {
  const out = [];
  const re = /([A-Z]{2})\s*-?\s*(\d{3})/g;
  let m;
  const up = String(s || '').toUpperCase();
  while ((m = re.exec(up))) out.push(m[1] + '-' + m[2]);
  return out;
}

// Rota do OSRM (com steps) → pontos e a rodovia de cada trecho.
function rotaDeOsrm(route) {
  const pontos = [], refs = [];
  for (const leg of route.legs || []) {
    for (const st of leg.steps || []) {
      const pts = decodePolyline(st.geometry || '');
      const r = normalizarRefs(st.ref);
      for (let k = 0; k < pts.length; k++) {
        const last = pontos[pontos.length - 1];
        if (k === 0 && last && last[0] === pts[0][0] && last[1] === pts[0][1]) continue;
        if (pontos.length) refs.push(r);
        pontos.push(pts[k]);
      }
    }
  }
  return { pontos, refs };
}

const NOME_ACESSO = /bloqueio|acesso|sa[ií]da|al[çc]a/i;

// Devolve as passagens por praça na ordem da rota.
// Cada passagem: { praca, indice, distM, rodoviaOk: true|false|null, sentidoOk: true|false|null }
function pracasNaRota(pontos, pracas, raio = RAIO_M, refs = null) {
  if (!pontos || pontos.length < 2) return [];
  let minLat = 90, maxLat = -90, minLng = 180, maxLng = -180;
  for (const [la, ln] of pontos) {
    if (la < minLat) minLat = la; if (la > maxLat) maxLat = la;
    if (ln < minLng) minLng = ln; if (ln > maxLng) maxLng = ln;
  }
  const m = 0.01;
  const P = proj((minLat + maxLat) / 2);
  const xy = pontos.map(([la, ln]) => P(la, ln));
  const passagens = [];
  for (const pr of pracas) {
    if (pr.lat < minLat - m || pr.lat > maxLat + m || pr.lng < minLng - m || pr.lng > maxLng + m) continue;
    const [px, py] = P(pr.lat, pr.lng);
    // Trechos seguidos dentro do raio formam uma passagem.
    let atual = null;
    const fechar = () => { if (atual) { passagens.push(atual); atual = null; } };
    for (let i = 0; i < xy.length - 1; i++) {
      const d = distPontoSegmento(px, py, xy[i][0], xy[i][1], xy[i + 1][0], xy[i + 1][1]);
      if (d <= raio) {
        if (!atual) atual = { praca: pr, indice: i, distM: d, refsPerto: new Set() };
        else if (d < atual.distM) { atual.indice = i; atual.distM = d; }
        if (refs && refs[i]) for (const r of refs[i]) atual.refsPerto.add(r);
      } else if (atual && d > raio * 3) {
        fechar();
      }
    }
    fechar();
  }
  for (const p of passagens) {
    const rod = normalizarRefs(p.praca.rodovia)[0];
    p.rodoviaOk = !refs ? true : p.refsPerto.size === 0 ? null : (rod ? p.refsPerto.has(rod) : null);
    p.sentidoOk = conferirSentido(p, pontos);
    p.refsPerto = [...p.refsPerto];
  }
  passagens.sort((a, b) => a.indice - b.indice);
  return passagens;
}

// true = cobra nesse sentido, false = não cobra, null = não dá para saber.
function conferirSentido(p, pontos) {
  const s = p.praca.sentido;
  if (s === 'ambos' || !s) return true;
  if (!SENTIDO_CARDEAL[s]) return null;
  const a = pontos[Math.max(0, p.indice - 3)], b = pontos[Math.min(pontos.length - 1, p.indice + 4)];
  const dLat = b[0] - a[0], dLng = b[1] - a[1];
  if (s === 'sul') return dLat < 0;
  if (s === 'norte') return dLat > 0;
  if (s === 'leste') return dLng > 0;
  if (s === 'oeste') return dLng < 0;
  return null;
}

// Separa em: cobradas (somam), a conferir (com motivo) e ignoradas (outra rodovia ou outro sentido).
function resumirPassagens(passagens) {
  const cobradas = [], conferir = [];
  let centavos = 0, centavosConferir = 0;
  for (const p of passagens) {
    if (p.sentidoOk === false) continue;
    // Outra rodovia longe da praça = cruzamento. Perto demais pode ser trecho com dois números.
    if (p.rodoviaOk === false && p.distM > PERTO_M) continue;
    let motivo = null;
    if (!p.praca.centavos) motivo = 'sem preço na base';
    else if (p.rodoviaOk === false) motivo = 'a rota passa a ' + Math.round(p.distM) + ' m desta praça da ' + p.praca.rodovia + '; confira se usa essa rodovia';
    else if (NOME_ACESSO.test(p.praca.nome)) motivo = 'cobra só de quem entra ou sai por esse acesso';
    else if (p.sentidoOk === null) motivo = 'cobra só no sentido ' + p.praca.sentido + '; confira se é o seu';
    else if (p.rodoviaOk === null) motivo = 'não deu para confirmar que a rota passa pela ' + p.praca.rodovia;
    if (motivo) { conferir.push(Object.assign(p, { motivo })); centavosConferir += p.praca.centavos || 0; continue; }
    cobradas.push(p);
    centavos += p.praca.centavos;
  }
  return { cobradas, conferir, centavos, centavosConferir };
}

function combustivelCentavos(km, consumoKmL, precoLitroReais) {
  if (!(km > 0) || !(consumoKmL > 0) || !(precoLitroReais > 0)) return null;
  return Math.round((km / consumoKmL) * precoLitroReais * 100);
}

const api = { RAIO_M, decodePolyline, normalizarRefs, rotaDeOsrm, normalizarPracas, pracasNaRota, resumirPassagens, combustivelCentavos };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Calc = api;
})(typeof self !== 'undefined' ? self : this);
