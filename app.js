// Bora de Carro: roda inteiro no navegador. Sem servidor, sem conta, sem chave.
(function () {
  'use strict';
  var Calc = window.Calc;
  var BASE_URL = 'https://raw.githubusercontent.com/Fiscotrans/RotaFrete-Pedagios/main/v1.json';
  var OSRM = [
    'https://router.project-osrm.org/route/v1/driving/',
    'https://routing.openstreetmap.de/routed-car/route/v1/driving/',
  ];
  var PHOTON = 'https://photon.komoot.io/api/';
  var BRASIL_BBOX = '-74.1,-33.9,-34.7,5.4';
  var CHAVE = 'bora-de-carro:v1';
  var CHAVE_BASE = 'bora-de-carro:base';
  var BASE_VALIDADE_MS = 12 * 3600 * 1000;

  var BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
  var NUM = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
  var $ = function (id) { return document.getElementById(id); };

  // ---------- Estado (guardado no aparelho) ----------
  var estado = carregar();
  var ultimo = null;   // último cálculo
  var mapa = null, camadas = null;

  function carregar() {
    var e = null;
    try { e = JSON.parse(localStorage.getItem(CHAVE) || 'null'); } catch (x) { e = null; }
    e = e || {};
    if (!Array.isArray(e.paradas) || e.paradas.length < 2) e.paradas = [vazia(), vazia()];
    e.incluir = Array.isArray(e.incluir) ? e.incluir : [];
    return e;
  }
  function vazia() { return { nome: '', lat: null, lng: null }; }
  function salvar() { try { localStorage.setItem(CHAVE, JSON.stringify(estado)); } catch (x) { /* sem espaço: segue */ } }
  function num(v) { if (v === '' || v == null) return null; var n = Number(String(v).replace(',', '.')); return isFinite(n) && n > 0 ? n : null; }
  function reais(c) { return c == null ? '—' : BRL.format(c / 100); }
  function horas(min) { if (!min) return '0 min'; var h = Math.floor(min / 60), m = min % 60; return (h ? h + ' h ' : '') + (m ? m + ' min' : ''); }
  function letra(i) { return String.fromCharCode(65 + i); }
  function status(txt, erro) { var s = $('status'); s.textContent = txt || ''; s.className = 'status' + (erro ? ' erro' : ''); }

  // Rota recebida por link: #p=[[nome,lat,lng],...]&v=1
  function lerLink() {
    if (!location.hash || location.hash.length < 4) return false;
    try {
      var q = new URLSearchParams(location.hash.slice(1));
      var p = JSON.parse(q.get('p') || '[]');
      if (!Array.isArray(p) || p.length < 2) return false;
      estado.paradas = p.slice(0, 12).map(function (x) {
        return { nome: String(x[0] || '').slice(0, 120), lat: Number(x[1]), lng: Number(x[2]) };
      }).filter(function (x) { return isFinite(x.lat) && isFinite(x.lng); });
      if (estado.paradas.length < 2) return false;
      estado.volta = q.get('v') === '1';
      history.replaceState(null, '', location.pathname);
      salvar();
      return true;
    } catch (x) { return false; }
  }
  function linkDaRota() {
    var p = estado.paradas.filter(temCoord).map(function (x) { return [x.nome, +x.lat.toFixed(5), +x.lng.toFixed(5)]; });
    return location.origin + location.pathname + '#p=' + encodeURIComponent(JSON.stringify(p)) + (estado.volta ? '&v=1' : '');
  }
  function temCoord(p) { return p && p.lat != null && p.lng != null && isFinite(p.lat) && isFinite(p.lng); }

  // ---------- Paradas e busca de lugares ----------
  function desenharParadas() {
    var ol = $('paradas');
    ol.innerHTML = '';
    var n = estado.paradas.length;
    estado.paradas.forEach(function (p, i) {
      var li = document.createElement('li');
      li.className = 'parada' + (i > 0 && i < n - 1 ? ' meio' : '') + (temCoord(p) ? ' ok' : '');
      var marca = document.createElement('span');
      marca.className = 'marca'; marca.textContent = letra(i);
      var input = document.createElement('input');
      input.type = 'search'; input.autocomplete = 'off'; input.enterKeyHint = 'search';
      input.placeholder = i === 0 ? 'Saindo de… (cidade ou endereço)' : i === n - 1 ? 'Indo para…' : 'Parada no caminho';
      input.value = p.nome || '';
      input.setAttribute('aria-label', i === 0 ? 'Origem' : i === n - 1 ? 'Destino' : 'Parada ' + i);
      li.appendChild(marca); li.appendChild(input);
      if (n > 2 && i > 0 && i < n - 1) {
        var tirar = document.createElement('button');
        tirar.type = 'button'; tirar.className = 'tirar'; tirar.textContent = '×'; tirar.title = 'Tirar parada';
        tirar.addEventListener('click', function () { estado.paradas.splice(i, 1); salvar(); desenharParadas(); });
        li.appendChild(tirar);
      }
      ligarBusca(li, input, i);
      ol.appendChild(li);
    });
  }

  function ligarBusca(li, input, i) {
    var timer = null, ctrl = null, lista = null;
    function fechar() { if (lista) { lista.remove(); lista = null; } }
    input.addEventListener('input', function () {
      estado.paradas[i] = { nome: input.value, lat: null, lng: null };
      li.classList.remove('ok');
      salvar();
      clearTimeout(timer);
      var q = input.value.trim();
      if (q.length < 3) { fechar(); return; }
      timer = setTimeout(function () { buscar(q); }, 350);
    });
    input.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' && lista) { var b = lista.querySelector('button'); if (b) { ev.preventDefault(); b.click(); } }
      if (ev.key === 'Escape') fechar();
    });
    input.addEventListener('blur', function () { setTimeout(fechar, 200); });
    async function buscar(q) {
      if (ctrl) ctrl.abort();
      ctrl = new AbortController();
      try {
        var url = PHOTON + '?q=' + encodeURIComponent(q) + '&limit=6&bbox=' + BRASIL_BBOX;
        var j = await (await fetch(url, { signal: ctrl.signal })).json();
        var vistos = {};
        mostrar((j.features || []).filter(function (f) {
          return (f.properties || {}).countrycode === 'BR';
        }).map(function (f) {
          var pr = f.properties || {};
          var nome = pr.name || [pr.street, pr.housenumber].filter(Boolean).join(', ') || pr.city || '';
          var lugar = [pr.city && pr.city !== nome ? pr.city : null, pr.state].filter(Boolean).join(' – ');
          return { nome: nome, detalhe: lugar, lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0] };
        }).filter(function (x) {
          var k = x.nome + '|' + x.detalhe;
          if (!x.nome || vistos[k]) return false;
          vistos[k] = 1; return true;
        }));
      } catch (x) { if (x.name !== 'AbortError') status('A busca de lugares não respondeu. Tente de novo.', true); }
    }
    function mostrar(itens) {
      fechar();
      if (!itens.length) return;
      lista = document.createElement('ul');
      lista.className = 'sugestoes';
      itens.forEach(function (it) {
        var bli = document.createElement('li');
        var b = document.createElement('button');
        b.type = 'button';
        b.innerHTML = '<span></span><small></small>';
        b.firstChild.textContent = it.nome;
        b.lastChild.textContent = it.detalhe;
        b.addEventListener('mousedown', function (ev) { ev.preventDefault(); });
        b.addEventListener('click', function () {
          var nome = it.nome + (it.detalhe ? ', ' + it.detalhe.split(' – ').pop() : '');
          estado.paradas[i] = { nome: nome, lat: it.lat, lng: it.lng };
          salvar(); fechar(); desenharParadas();
          var prox = document.querySelectorAll('.parada input')[i + 1];
          if (prox && !prox.value) prox.focus();
        });
        bli.appendChild(b); lista.appendChild(bli);
      });
      li.appendChild(lista);
    }
  }

  // ---------- Base de pedágios ----------
  var base = null;
  async function sha256(txt) {
    if (!window.crypto || !crypto.subtle) return null;
    var buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(txt));
    return Array.from(new Uint8Array(buf)).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
  }
  async function lerBase(arq, fonte) {
    if (!arq || typeof arq.payload !== 'string') throw new Error('formato inesperado');
    var h = await sha256(arq.payload);
    if (h && arq.sha256 && h !== arq.sha256) throw new Error('arquivo corrompido');
    var pracas = Calc.normalizarPracas(JSON.parse(arq.payload));
    var datas = pracas.map(function (p) { return p.conferido; }).filter(Boolean).sort();
    var ufs = Array.from(new Set(pracas.map(function (p) { return p.uf; }).filter(Boolean))).sort();
    return { pracas: pracas, ufs: ufs, fonte: fonte, conferidoAte: datas[datas.length - 1] || null };
  }
  async function obterBase() {
    if (base) return base;
    try {
      var c = JSON.parse(localStorage.getItem(CHAVE_BASE) || 'null');
      if (c && Date.now() - c.quando < BASE_VALIDADE_MS) { base = await lerBase(c.arq, 'online'); return base; }
    } catch (x) { /* cache ruim: baixa de novo */ }
    try {
      var r = await fetch(BASE_URL, { cache: 'no-cache' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      var arq = await r.json();
      base = await lerBase(arq, 'online');
      try { localStorage.setItem(CHAVE_BASE, JSON.stringify({ quando: Date.now(), arq: arq })); } catch (x) { /* sem espaço */ }
    } catch (e) {
      var reserva = await (await fetch('pedagios-reserva.json')).json();
      base = await lerBase(reserva, 'cópia guardada no site');
    }
    return base;
  }

  // ---------- Rota ----------
  var ultimaChamada = 0;
  async function rotear(pontos) {
    var coords = pontos.map(function (p) { return p.lng.toFixed(5) + ',' + p.lat.toFixed(5); }).join(';');
    var erro = null;
    for (var k = 0; k < OSRM.length; k++) {
      try {
        var espera = 1100 - (Date.now() - ultimaChamada);
        if (espera > 0) await new Promise(function (r) { setTimeout(r, espera); });
        ultimaChamada = Date.now();
        var ctrl = new AbortController();
        var t = setTimeout(function () { ctrl.abort(); }, 20000);
        var r = await fetch(OSRM[k] + coords + '?overview=false&steps=true&geometries=polyline6', { signal: ctrl.signal });
        clearTimeout(t);
        var j = await r.json();
        if (j.code !== 'Ok' || !j.routes || !j.routes[0]) throw new Error(j.message || j.code || 'sem rota');
        return j.routes[0];
      } catch (e) { erro = e; }
    }
    throw new Error('o servidor de rotas não respondeu (' + (erro && erro.message) + '). Tente de novo em instantes.');
  }

  // ---------- Cálculo ----------
  async function calcular() {
    var paradas = estado.paradas.filter(temCoord);
    if (paradas.length < 2) {
      status('Escolha a origem e o destino na lista que aparece ao digitar.', true);
      return;
    }
    var pontos = paradas.slice();
    if (estado.volta) pontos.push(paradas[0]);
    var nomes = pontos.map(function (p) { return p.nome.split(',')[0]; });

    var btn = $('calcular');
    btn.disabled = true;
    status('Calculando a rota…');
    try {
      var b = await obterBase();
      var rt = await rotear(pontos);
      var incluir = new Set(estado.incluir);
      var trechos = [], todos = [];
      var tot = { metros: 0, segundos: 0, pedagio: 0, conferir: 0, pracas: 0 };
      rt.legs.forEach(function (leg, i) {
        var g = Calc.rotaDeOsrm({ legs: [leg] });
        var res = Calc.resumirPassagens(Calc.pracasNaRota(g.pontos, b.pracas, Calc.RAIO_M, g.refs));
        var duvidas = new Set(res.conferir);
        var lista = res.cobradas.concat(res.conferir).sort(function (x, y) { return x.indice - y.indice; });
        var tr = { de: nomes[i], para: nomes[i + 1], metros: leg.distance, segundos: leg.duration, pedagio: 0, pracas: [], pontos: g.pontos };
        lista.forEach(function (p) {
          var duvida = duvidas.has(p);
          var entra = !duvida || (incluir.has(p.praca.id) && p.praca.centavos);
          tr.pracas.push({ p: p.praca, duvida: duvida, motivo: p.motivo, entra: !!entra, lat: p.praca.lat, lng: p.praca.lng });
          if (entra) { tr.pedagio += p.praca.centavos; tot.pracas++; } else tot.conferir += p.praca.centavos || 0;
        });
        tot.metros += leg.distance; tot.segundos += leg.duration; tot.pedagio += tr.pedagio;
        trechos.push(tr);
        todos = todos.concat(g.pontos);
      });
      ultimo = { trechos: trechos, tot: tot, base: b, paradas: paradas, todos: todos };
      desenharResultado();
      status('');
      $('resultado').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) {
      status('Não deu para calcular: ' + e.message, true);
    } finally {
      btn.disabled = false;
    }
  }

  function atualizarNumeros() {
    if (!ultimo) return;
    var t = ultimo.tot, km = t.metros / 1000;
    var consumo = num($('consumo').value), preco = num($('preco').value);
    var comb = Calc.combustivelCentavos(km, consumo, preco);
    $('r-pedagio').textContent = reais(t.pedagio);
    $('r-pracas').textContent = t.pracas + (t.pracas === 1 ? ' praça' : ' praças') + (t.conferir ? ' · +' + reais(t.conferir) + ' a conferir' : '');
    $('r-comb').textContent = reais(comb);
    $('r-litros').textContent = comb == null ? 'informe consumo e preço' : NUM.format(km / consumo) + ' litros';
    $('r-total').textContent = reais(t.pedagio + (comb || 0));
    $('r-km').textContent = NUM.format(km) + ' km · ' + horas(Math.round(t.segundos / 60)) + ' dirigindo';
  }

  function desenharResultado() {
    $('resultado').hidden = false;
    atualizarNumeros();
    desenharTrechos();
    desenharMapa();
    var b = ultimo.base;
    $('base-info').textContent = 'Base de pedágios: ' + (b.fonte === 'online' ? 'atualizada' : b.fonte) +
      (b.conferidoAte ? ', preços conferidos até ' + b.conferidoAte.split('-').reverse().join('/') : '') +
      '. Cobre ' + b.ufs.join(', ') + '.';
    var p = ultimo.paradas, o = p[0], d = estado.volta ? p[0] : p[p.length - 1];
    var meio = (estado.volta ? p.slice(1) : p.slice(1, -1)).map(function (x) { return x.lat + ',' + x.lng; }).join('|');
    $('gmaps').href = 'https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=' + o.lat + ',' + o.lng +
      '&destination=' + d.lat + ',' + d.lng + (meio ? '&waypoints=' + encodeURIComponent(meio) : '');
  }

  function desenharTrechos() {
    var caixa = $('trechos');
    caixa.innerHTML = '';
    ultimo.trechos.forEach(function (tr) {
      var div = document.createElement('div');
      div.className = 'trecho';
      var topo = document.createElement('div');
      topo.className = 'trecho-topo';
      var t1 = document.createElement('b'); t1.textContent = tr.de + ' → ' + tr.para;
      var t2 = document.createElement('span');
      t2.textContent = NUM.format(tr.metros / 1000) + ' km · ' + horas(Math.round(tr.segundos / 60)) + ' · pedágio ' + reais(tr.pedagio);
      topo.appendChild(t1); topo.appendChild(t2); div.appendChild(topo);
      if (!tr.pracas.length) {
        var v = document.createElement('p'); v.className = 'vazio'; v.textContent = 'Nenhuma praça conhecida neste trecho.'; div.appendChild(v);
      }
      tr.pracas.forEach(function (x) { div.appendChild(linhaPraca(x)); });
      caixa.appendChild(div);
    });
  }

  function linhaPraca(x) {
    var p = x.p;
    var row = document.createElement('div');
    row.className = 'praca' + (x.duvida ? ' duvida' : '');
    var info = document.createElement('div');
    info.className = 'info';
    var a = document.createElement('span');
    a.textContent = p.nome + ' · ' + p.rodovia + (p.km ? ' km ' + String(p.km).replace('.', ',') : '');
    var s = document.createElement('small');
    s.textContent = [p.concessionaria, p.uf].filter(Boolean).join(' · ');
    info.appendChild(a); info.appendChild(s);
    var chips = [];
    if (p.freeFlow) chips.push('free flow');
    if (p.tarifaEspecial) chips.push('tarifa muda em alguns dias');
    if (p.revisar) chips.push('preço em revisão');
    if (chips.length) {
      var c = document.createElement('div');
      chips.forEach(function (t) { var e = document.createElement('span'); e.className = 'chip'; e.textContent = t; c.appendChild(e); });
      info.appendChild(c);
    }
    if (x.duvida) { var m = document.createElement('small'); m.className = 'motivo'; m.textContent = 'A conferir: ' + x.motivo; info.appendChild(m); }
    row.appendChild(info);
    if (x.duvida && p.centavos) {
      var lab = document.createElement('label'); lab.className = 'check';
      var cx = document.createElement('input'); cx.type = 'checkbox'; cx.checked = x.entra; cx.title = 'Passo por aqui: somar';
      cx.addEventListener('change', function () {
        var l = estado.incluir.filter(function (id) { return id !== p.id; });
        if (cx.checked) l.push(p.id);
        estado.incluir = l; salvar();
        // Ajusta os totais sem refazer a rota.
        x.entra = cx.checked;
        recontar();
      });
      var val = document.createElement('span'); val.className = 'valor'; val.textContent = reais(p.centavos);
      lab.appendChild(cx); lab.appendChild(val); row.appendChild(lab);
    } else {
      var v = document.createElement('span'); v.className = 'valor'; v.textContent = reais(p.centavos); row.appendChild(v);
    }
    return row;
  }

  function recontar() {
    var t = ultimo.tot;
    t.pedagio = 0; t.conferir = 0; t.pracas = 0;
    ultimo.trechos.forEach(function (tr) {
      tr.pedagio = 0;
      tr.pracas.forEach(function (x) {
        if (x.entra) { tr.pedagio += x.p.centavos; t.pracas++; } else t.conferir += x.p.centavos || 0;
      });
      t.pedagio += tr.pedagio;
    });
    atualizarNumeros();
    desenharTrechos();
  }

  function desenharMapa() {
    if (!window.L) return;
    if (!mapa) {
      mapa = L.map('mapa', { zoomControl: true, attributionControl: true });
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 18, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(mapa);
      camadas = L.layerGroup().addTo(mapa);
    }
    camadas.clearLayers();
    var linha = L.polyline(ultimo.todos, { color: '#0f7a57', weight: 5, opacity: .85 }).addTo(camadas);
    ultimo.paradas.forEach(function (p, i) {
      L.marker([p.lat, p.lng], {
        icon: L.divIcon({ className: '', html: '<div style="width:26px;height:26px;border-radius:50%;background:#0f7a57;color:#fff;display:grid;place-items:center;font:700 13px -apple-system,sans-serif;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4)">' + letra(i) + '</div>', iconSize: [26, 26], iconAnchor: [13, 13] }),
      }).bindPopup(p.nome).addTo(camadas);
    });
    ultimo.trechos.forEach(function (tr) {
      tr.pracas.forEach(function (x) {
        L.circleMarker([x.lat, x.lng], { radius: 7, color: '#fff', weight: 2, fillColor: x.duvida ? '#d69e2e' : '#1a202c', fillOpacity: 1 })
          .bindPopup(x.p.nome + ' · ' + x.p.rodovia + '<br>' + reais(x.p.centavos) + (x.duvida ? '<br>a conferir' : '')).addTo(camadas);
      });
    });
    setTimeout(function () { mapa.invalidateSize(); mapa.fitBounds(linha.getBounds(), { padding: [24, 24] }); }, 50);
  }

  // ---------- Ligações ----------
  function iniciar() {
    var veioPorLink = lerLink();
    desenharParadas();
    $('volta').checked = !!estado.volta;
    $('consumo').value = estado.consumo ? String(estado.consumo).replace('.', ',') : '';
    $('preco').value = estado.preco ? String(estado.preco).replace('.', ',') : '';

    $('add-parada').addEventListener('click', function () {
      estado.paradas.splice(estado.paradas.length - 1, 0, vazia());
      salvar(); desenharParadas();
      var ins = document.querySelectorAll('.parada input'); ins[ins.length - 2].focus();
    });
    $('inverter').addEventListener('click', function () { estado.paradas.reverse(); salvar(); desenharParadas(); });
    $('volta').addEventListener('change', function () { estado.volta = $('volta').checked; salvar(); if (ultimo) calcular(); });
    ['consumo', 'preco'].forEach(function (id) {
      $(id).addEventListener('input', function () { estado[id] = num($(id).value); salvar(); atualizarNumeros(); });
    });
    $('calcular').addEventListener('click', calcular);
    $('compartilhar').addEventListener('click', async function () {
      var url = linkDaRota();
      try {
        if (navigator.share) { await navigator.share({ title: 'Rota no Bora de Carro', url: url }); return; }
        await navigator.clipboard.writeText(url);
        status('Link copiado. Quem abrir vê a mesma rota.');
      } catch (e) { if (e && e.name !== 'AbortError') status('Não deu para compartilhar: ' + e.message, true); }
    });
    // Link aberto com a página já aberta (mesma aba).
    window.addEventListener('hashchange', function () {
      if (!lerLink()) return;
      desenharParadas();
      $('volta').checked = !!estado.volta;
      calcular();
    });
    obterBase().catch(function () { /* tenta de novo ao calcular */ });
    if (veioPorLink) calcular();
  }
  iniciar();
})();
