// Contas da viagem: rota com pedágios, dias, gastos e avisos. Nada aqui inventa preço.
import { decimar, metros, somarDias, horaEmMin, duracao, hora, dataCurta, reais, numBR, cidade } from './util.js';
import { STATUS } from './modelo.js';

const Calc = window.Calc;
const temCoord = (p) => p && p.lat != null && p.lng != null;

// Pontos na ordem em que o carro passa (com a volta, termina na saída).
export function pontosDaRota(v) {
  const paradas = v.paradas.filter(temCoord);
  const pontos = paradas.slice();
  if (v.volta && paradas.length >= 2) pontos.push(paradas[0]);
  return { paradas, pontos };
}
export function chaveDaRota(v) {
  return pontosDaRota(v).pontos.map((p) => (+p.lat).toFixed(5) + ',' + (+p.lng).toFixed(5)).join(';') + (v.volta ? '|v' : '');
}
export const calculoEmDia = (v) => !!(v.calculo && v.calculo.chave === chaveDaRota(v));

// Posição no tempo e na distância de cada ponto do trecho: [lat, lng, segundos, metros].
function pontosComTempo(leg) {
  const out = [];
  let t = 0, d = 0;
  for (const s of leg.steps || []) {
    const g = s.geometry ? Calc.decodePolyline(s.geometry, 6) : [];
    if (g.length < 2) { t += s.duration; d += s.distance; continue; }
    const segs = [];
    let tot = 0;
    for (let i = 1; i < g.length; i++) { const m = metros(g[i - 1][0], g[i - 1][1], g[i][0], g[i][1]); segs.push(m); tot += m; }
    if (!out.length) out.push([g[0][0], g[0][1], t, d]);
    for (let i = 1; i < g.length; i++) {
      const f = tot ? segs[i - 1] / tot : 1 / (g.length - 1);
      t += s.duration * f; d += s.distance * f;
      out.push([g[i][0], g[i][1], t, d]);
    }
  }
  return out;
}

// Rota completa no servidor + pedágios de cada trecho.
export async function calcular(v, base, rotear) {
  const { paradas, pontos } = pontosDaRota(v);
  if (paradas.length < 2) throw new Error('escolha a saída e o destino na lista que aparece ao digitar.');
  const rt = await rotear(pontos);
  const legs = rt.legs.map((leg, i) => {
    const g = Calc.rotaDeOsrm({ legs: [leg] });
    const res = Calc.resumirPassagens(Calc.pracasNaRota(g.pontos, base.pracas, Calc.RAIO_M, g.refs));
    const duvidas = new Set(res.conferir);
    const lista = res.cobradas.concat(res.conferir).sort((a, b) => a.indice - b.indice);
    const pts = decimar(pontosComTempo(leg), 300).map((p) => [+p[0].toFixed(5), +p[1].toFixed(5), Math.round(p[2]), Math.round(p[3])]);
    return {
      de: pontos[i].id, para: pontos[i + 1].id, metros: leg.distance, segundos: leg.duration, pts,
      pracas: lista.map((p) => ({
        id: String(p.praca.id), nome: p.praca.nome, rodovia: p.praca.rodovia, km: p.praca.km,
        concessionaria: p.praca.concessionaria, uf: p.praca.uf, centavos: p.praca.centavos,
        lat: p.praca.lat, lng: p.praca.lng, freeFlow: p.praca.freeFlow, tarifaEspecial: p.praca.tarifaEspecial,
        revisar: p.praca.revisar, duvida: duvidas.has(p), motivo: p.motivo || '',
      })),
    };
  });
  return {
    chave: chaveDaRota(v), quando: Date.now(), legs,
    base: { fonte: base.fonte, conferidoAte: base.conferidoAte, ufs: base.ufs },
  };
}

// ---------- Pedágio e combustível ----------
export function pedagio(v) {
  if (!v.calculo) return null;
  const inc = new Set(v.incluir.map(String));
  let total = 0, conferir = 0, n = 0;
  const porTrecho = v.calculo.legs.map((l) => {
    let t = 0;
    for (const p of l.pracas) {
      const entra = !p.duvida || (inc.has(p.id) && p.centavos);
      if (entra) { t += p.centavos || 0; n++; } else conferir += p.centavos || 0;
    }
    total += t;
    return t;
  });
  return { total, conferir, n, porTrecho };
}
export const entraNaSoma = (v, p) => !p.duvida || (v.incluir.map(String).includes(p.id) && !!p.centavos);

export function distanciaTotal(v) {
  return v.calculo ? v.calculo.legs.reduce((s, l) => s + l.metros, 0) : null;
}
export function combustivel(v) {
  const m = distanciaTotal(v);
  if (m == null) return { centavos: null, litros: null, km: null };
  const km = m / 1000;
  const c = Calc.combustivelCentavos(km, v.consumo, v.preco);
  return { centavos: c, litros: v.consumo > 0 ? km / v.consumo : null, km };
}

// ---------- Dias ----------
// Noites em cada ponto: a saída não tem; o fim de uma viagem com volta também não.
function noitesEm(v, pontos, k) {
  if (k === 0) return 0;
  if (v.volta && k === pontos.length - 1) return 0;
  const p = pontos[k];
  return p.tipo === 'atracao' ? 0 : p.noites || 0;
}

export function montarDias(v, calc = v.calculo) {
  if (!calc) return null;
  const { pontos } = pontosDaRota(v);
  if (pontos.length !== calc.legs.length + 1) return null;
  const inicio = horaEmMin(v.saidaHora) ?? 480;
  const dias = [];
  let dia = null, t = inicio;
  const abrir = (onde) => {
    dia = {
      n: dias.length + 1, data: v.saidaData ? somarDias(v.saidaData, dias.length) : null,
      itens: [], dirigindoMin: 0, metros: 0, legs: [], pernoite: null, livre: false, onde, fechado: false, chegadaMin: null,
    };
    dias.push(dia);
    t = inicio;
  };
  calc.legs.forEach((leg, i) => {
    if (!dia || dia.fechado) { abrir(pontos[i]); dia.itens.push({ tipo: 'saida', t, parada: pontos[i] }); }
    const min = leg.segundos / 60;
    const antes = dia.dirigindoMin;
    const pausas = v.pausas ? Math.floor((antes + min) / 120) - Math.floor(antes / 120) : 0;
    dia.itens.push({ tipo: 'dirigir', t, min, pausas, leg: i, metros: leg.metros, de: pontos[i], para: pontos[i + 1] });
    t += min + pausas * 15;
    dia.dirigindoMin += min;
    dia.metros += leg.metros;
    dia.legs.push(i);
    const dest = pontos[i + 1];
    const ultimo = i === calc.legs.length - 1;
    if (dest.tipo === 'atracao' && !ultimo) {
      const visita = dest.visitaMin || 60;
      dia.itens.push({ tipo: 'visita', t, min: visita, parada: dest });
      t += visita;
      return;
    }
    const noites = noitesEm(v, pontos, i + 1);
    if (noites > 0 || ultimo) {
      dia.itens.push({ tipo: 'chegada', t, parada: dest, fim: ultimo });
      dia.chegadaMin = t;
      dia.fechado = true;
      if (noites > 0) dia.pernoite = dest;
      for (let k = 1; k < noites; k++) {
        abrir(dest);
        dia.livre = true;
        dia.pernoite = dest;
        dia.fechado = true;
        dia.itens.push({ tipo: 'livre', parada: dest });
      }
    } else {
      dia.itens.push({ tipo: 'passagem', t, parada: dest });
    }
  });
  return dias;
}

// Ponto da estrada em que o dia bate o limite de horas (para sugerir onde dormir).
export function pontoDoLimite(v, dia) {
  if (!(v.limiteHoras > 0) || !v.calculo) return null;
  const alvo = Math.max(30, v.limiteHoras * 60 - 10) * 60;
  let acum = 0;
  for (const i of dia.legs) {
    const leg = v.calculo.legs[i];
    if (acum + leg.segundos >= alvo && leg.pts.length) {
      const resto = alvo - acum;
      const p = leg.pts.find((q) => q[2] >= resto) || leg.pts[leg.pts.length - 1];
      return { lat: p[0], lng: p[1], leg: i };
    }
    acum += leg.segundos;
  }
  return null;
}

// Em que posição da lista de paradas entra um ponto novo no trecho `leg`.
export function posicaoNoTrecho(v, leg) {
  const { pontos } = pontosDaRota(v);
  if (v.volta && leg === pontos.length - 2) return v.paradas.length; // trecho da volta: entra no fim
  return v.paradas.indexOf(pontos[leg + 1]);
}

// ---------- Gastos ----------
const centavos = (reaisValor) => (reaisValor == null ? null : Math.round(reaisValor * 100));

export function montarGastos(v, dias) {
  const linhas = [];
  const ped = pedagio(v);
  const comb = combustivel(v);
  const semRota = !calculoEmDia(v);
  linhas.push({
    id: 'pedagio', grupo: 'Estrada', nome: 'Pedágios', centavos: semRota || !ped ? null : ped.total, status: 'estimado', auto: true,
    nota: semRota ? 'calcule a rota' : ped.n + (ped.n === 1 ? ' praça' : ' praças') + (ped.conferir ? ' · +' + reais(ped.conferir) + ' a conferir' : ''),
  });
  linhas.push({
    id: 'combustivel', grupo: 'Estrada', nome: 'Combustível', centavos: semRota ? null : comb.centavos, status: 'estimado', auto: true,
    nota: semRota ? 'calcule a rota' : comb.centavos == null ? 'informe consumo e preço do litro na aba Rota' : numBR(comb.litros) + ' litros',
  });
  v.paradas.forEach((p, k) => {
    if (k === 0 || p.tipo === 'atracao' || !(p.noites > 0) || p.lat == null) return;
    linhas.push({
      id: 'hosp-' + p.id, grupo: 'Hospedagem', nome: cidade(p.nome), parada: p, campo: 'diaria',
      noites: p.noites, centavos: p.diaria == null ? null : centavos(p.diaria) * p.noites, status: p.diariaStatus,
    });
  });
  const nDias = dias ? dias.length : null;
  linhas.push({
    id: 'comida', grupo: 'Comida', nome: 'Comida', campo: 'comidaDia', dias: nDias,
    centavos: v.comidaDia == null || nDias == null ? null : centavos(v.comidaDia) * nDias, status: v.comidaStatus,
  });
  for (const p of v.paradas) {
    if (p.tipo !== 'atracao' || p.lat == null) continue;
    linhas.push({ id: 'passeio-' + p.id, grupo: 'Passeios', nome: p.nome, parada: p, campo: 'custo', centavos: centavos(p.custo), status: p.custoStatus });
  }
  for (const o of v.outros) {
    linhas.push({ id: 'outro-' + o.id, grupo: 'Outros', nome: o.nome || 'Outro gasto', outro: o, centavos: centavos(o.valor), status: o.status });
  }
  const conhecido = linhas.reduce((s, l) => s + (l.centavos || 0), 0);
  const reserva = v.reservaPct > 0 ? Math.round(conhecido * v.reservaPct / 100) : 0;
  const total = conhecido + reserva;
  const porStatus = { estimado: reserva, confirmado: 0, pago: 0 };
  for (const l of linhas) if (l.centavos) porStatus[STATUS[l.status] ? l.status : 'estimado'] += l.centavos;
  const pessoas = Math.max(1, (v.adultos || 0) + (v.criancas || 0));
  const faltando = linhas.filter((l) => l.centavos == null && !l.auto && !(l.id === 'comida' && nDias == null)).map((l) =>
    l.grupo === 'Hospedagem' ? 'hospedagem em ' + l.nome : l.grupo === 'Passeios' ? l.nome : l.grupo === 'Comida' ? 'comida' : l.nome);
  return {
    linhas, reserva, total, porStatus, pessoas, porPessoa: Math.round(total / pessoas),
    saldo: v.orcamento != null ? centavos(v.orcamento) - total : null, faltando,
  };
}

// ---------- Avisos ----------
export function montarAvisos(v, dias, gastos) {
  const a = [];
  if (dias) {
    for (const d of dias) {
      if (v.limiteHoras > 0 && d.dirigindoMin > v.limiteHoras * 60 + 5) {
        a.push({ nivel: 'alto', texto: 'Dia ' + d.n + ' tem ' + duracao(d.dirigindoMin) + ' dirigindo, mais que o seu limite de ' + numBR(v.limiteHoras) + ' h.', aba: 'dias', dia: d.n });
      }
      if (d.chegadaMin != null && d.chegadaMin > 22 * 60) {
        a.push({ nivel: 'medio', texto: 'Dia ' + d.n + ': chegada por volta das ' + hora(d.chegadaMin) + '.', aba: 'dias', dia: d.n });
      }
    }
    const ult = dias[dias.length - 1];
    // Chegada depois da meia-noite termina no dia seguinte.
    const fim = ult && ult.data ? somarDias(ult.data, Math.floor((ult.chegadaMin || 0) / 1440)) : null;
    if (fim && v.voltarAte && fim > v.voltarAte) {
      a.push({ nivel: 'alto', texto: 'A viagem termina ' + dataCurta(fim) + ', depois da data limite (' + dataCurta(v.voltarAte) + ').', aba: 'dias' });
    }
  }
  if (gastos.saldo != null && gastos.saldo < 0) {
    a.push({ nivel: 'alto', texto: 'Passou do orçamento em ' + reais(-gastos.saldo) + '.', aba: 'gastos' });
  }
  const ped = pedagio(v);
  if (ped && ped.conferir) a.push({ nivel: 'medio', texto: reais(ped.conferir) + ' em pedágios a conferir.', aba: 'rota', alvo: 'trechos' });
  if (gastos.faltando.length) {
    a.push({ nivel: 'info', texto: 'Falta valor de ' + gastos.faltando.slice(0, 3).join(', ') + (gastos.faltando.length > 3 ? ' e mais ' + (gastos.faltando.length - 3) : '') + '.', aba: 'gastos' });
  }
  return a;
}
