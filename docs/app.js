/*
 * GhostHome — lanzador de la casa para la TV LG (webOS 4.5).
 * JavaScript ES5 a propósito: el motor web del sistema es Chrome 53.
 * Lo arranca el cargador (IPK) o index.html con:  GhostHome.start({ apps: <apps.json>, base: <url base> })
 * Un Fantasma en el Sistema — https://www.unfantasmaenelsistema.com
 */
(function () {
  'use strict';

  var VERSION = '1.0.0';
  var LAT = 38.3452, LON = -0.4810, LUGAR = 'Alicante';
  var CHROMIUM = 'io.github.sarahahzub.chromium';
  var WEB = 'https://www.unfantasmaenelsistema.com';

  var T = {
    es: {
      sub: 'Inicio de la casa', idioma: 'English', tema_o: 'Tema claro', tema_c: 'Tema oscuro',
      recargar: 'Recargar', reloj: 'Reloj', nunca: 'nunca', abriendo: 'Abriendo', fallo: 'No se pudo abrir', soloTV: 'Esto solo funciona en la tele',
      prox: 'Próximamente', sens: 'Sensación', lluvia: 'lluvia', sinTiempo: 'Tiempo no disponible',
      dias: ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'],
      meses: ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'],
      cielo: { despejado: 'Despejado', poco: 'Poco nuboso', nublado: 'Nublado', niebla: 'Niebla', llovizna: 'Llovizna',
               lluvia: 'Lluvia', nieve: 'Nieve', tormenta: 'Tormenta', nada: '—' }
    },
    en: {
      sub: 'Home of the house', idioma: 'Español', tema_o: 'Light theme', tema_c: 'Dark theme',
      recargar: 'Reload', reloj: 'Clock', nunca: 'never', abriendo: 'Opening', fallo: 'Could not open', soloTV: 'This only works on the TV',
      prox: 'Coming soon', sens: 'Feels like', lluvia: 'rain', sinTiempo: 'Weather unavailable',
      dias: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
      meses: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
      cielo: { despejado: 'Clear', poco: 'Partly cloudy', nublado: 'Cloudy', niebla: 'Fog', llovizna: 'Drizzle',
               lluvia: 'Rain', nieve: 'Snow', tormenta: 'Storm', nada: '—' }
    }
  };

  var st = {
    base: './', apps: null, lang: 'es', tema: 'oscuro', tv: false,
    filas: [],          // [{el, fichas:[el...], col}]
    fila: 0,            // fila con el foco (la última = ajustes)
    iconos: {},         // id app -> {icon, color} desde la tele
    tiempo: null, log: []
  };
  var root, avisoTimer;

  /* ---------- utilidades ---------- */
  function $(sel, ctx) { return (ctx || document).querySelector(sel); }
  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) { e.className = cls; }
    if (html !== undefined) { e.innerHTML = html; }
    return e;
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function t(k) { return T[st.lang][k]; }
  function nombre(n) { return typeof n === 'string' ? n : (n && (n[st.lang] || n.es)) || ''; }
  function guarda(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function lee(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function log(m) {
    st.log.push(new Date().toTimeString().substring(0, 8) + ' ' + m);
    if (st.log.length > 40) { st.log.shift(); }
    var d = $('.gh-debug'); if (d) { d.textContent = st.log.join('\n'); }
    guarda('gh_log', st.log.join('\n'));
  }
  function aviso(txt) {
    var a = $('.gh-aviso'); if (!a) { return; }
    a.textContent = txt; a.className = 'gh-aviso ver';
    clearTimeout(avisoTimer);
    avisoTimer = setTimeout(function () { a.className = 'gh-aviso'; }, 2600);
  }
  function xhr(url, ok, ko) {
    var r = new XMLHttpRequest();
    r.open('GET', url, true); r.timeout = 8000;
    r.onload = function () { if (r.status >= 200 && r.status < 300) { ok(r.responseText); } else if (ko) { ko(r.status); } };
    r.onerror = r.ontimeout = function () { if (ko) { ko('red'); } };
    r.send();
  }

  /* ---------- servicios de webOS (luna) ---------- */
  var puentes = [];
  function luna(uri, params, cb) {
    if (!window.PalmServiceBridge) { if (cb) { cb({ returnValue: false, errorText: 'sin PalmServiceBridge' }); } return; }
    var b = new window.PalmServiceBridge();
    puentes.push(b);
    b.onservicecallback = function (msg) {
      var j; try { j = JSON.parse(msg); } catch (e) { j = { returnValue: false, errorText: 'json' }; }
      var i = puentes.indexOf(b); if (i >= 0) { puentes.splice(i, 1); }
      if (cb) { cb(j); }
    };
    b.call(uri, JSON.stringify(params || {}));
  }

  function lanzaApp(id, params, titulo) {
    if (!st.tv) { aviso(t('soloTV') + ' (' + id + ')'); return; }
    if (titulo) { aviso(t('abriendo') + ' ' + titulo + '…'); }
    log('launch ' + id + ' ' + JSON.stringify(params || {}));
    luna('luna://com.webos.applicationManager/launch', { id: id, params: params || {} }, function (r) {
      log('launch -> ' + JSON.stringify(r));
      if (!r.returnValue) { aviso(t('fallo') + ': ' + titulo + (r.errorText ? ' (' + r.errorText + ')' : '')); }
    });
  }

  function abreWeb(url, titulo) {
    if (!st.tv) { window.open(url, '_blank'); return; }
    lanzaApp(CHROMIUM, { target: url, fullscreen: true }, titulo);
  }

  /* Iconos y colores reales de las apps instaladas */
  function cargaIconos() {
    if (!st.tv) { return; }
    luna('luna://com.webos.applicationManager/listLaunchPoints', {}, function (r) {
      if (r.returnValue && r.launchPoints) { aplicaIconos(r.launchPoints, 'directo'); return; }
      log('listLaunchPoints directo falló: ' + (r.errorText || '?') + ' — pruebo vía Homebrew');
      luna('luna://org.webosbrew.hbchannel.service/exec',
        { command: "luna-send -n 1 -w 5000 luna://com.webos.applicationManager/listLaunchPoints '{}'" },
        function (r2) {
          var j = null;
          try { j = JSON.parse(r2.stdoutString); } catch (e) { log('exec falló: ' + (r2.errorText || r2.stderrString || '?')); }
          if (j && j.launchPoints) { aplicaIconos(j.launchPoints, 'homebrew'); }
        });
    });
  }
  /* La tele no deja a una app abrir imágenes de otra app por su ruta (file://), así que el icono
     se lee como datos a través de Homebrew (stdoutBytes en base64) y se guarda en caché por ruta. */
  function aplicaIconos(lps, via) {
    var i, p, ruta, usados = {}, secs = st.apps.secciones || [], s, j;
    for (s = 0; s < secs.length; s++) {
      for (j = 0; j < (secs[s].items || []).length; j++) { if (secs[s].items[j].tipo === 'app') { usados[secs[s].items[j].id] = 1; } }
    }
    for (i = 0; i < lps.length; i++) {
      p = lps[i];
      if (!usados[p.id]) { continue; }
      ruta = p.largeIcon || p.icon || '';
      st.iconos[p.id] = { icon: '', color: p.bgColor || '' };
      if (ruta) { leeIcono(p.id, ruta); }
    }
    log('iconos (' + via + '): ' + lps.length + ' apps en la tele');
    pintaFilas();
  }
  function leeIcono(id, ruta) {
    var clave = 'gh_ico_' + id, c = null;
    try { c = JSON.parse(lee(clave) || 'null'); } catch (e) {}
    if (c && c.ruta === ruta && c.datos) { st.iconos[id].icon = c.datos; return; }
    luna('luna://org.webosbrew.hbchannel.service/exec', { command: "cat '" + ruta.replace(/'/g, '') + "'" }, function (r) {
      if (!r.stdoutBytes) { log('icono ' + id + ' sin datos: ' + (r.errorText || r.stderrString || '?')); return; }
      var tipo = /\.jpe?g$/i.test(ruta) ? 'image/jpeg' : 'image/png';
      var datos = 'data:' + tipo + ';base64,' + r.stdoutBytes;
      st.iconos[id].icon = datos;
      guarda(clave, JSON.stringify({ ruta: ruta, datos: datos }));
      log('icono ' + id + ' ok (' + Math.round(r.stdoutBytes.length * 0.75 / 1024) + ' KB)');
      clearTimeout(leeIcono.t);
      leeIcono.t = setTimeout(pintaFilas, 150);
    });
  }

  /* ---------- tiempo (Open-Meteo, como RelojTablet) ---------- */
  function cielo(c) {
    if (c === 0) { return 'despejado'; }
    if (c === 1 || c === 2) { return 'poco'; }
    if (c === 3) { return 'nublado'; }
    if (c === 45 || c === 48) { return 'niebla'; }
    if (c >= 51 && c <= 57) { return 'llovizna'; }
    if ((c >= 61 && c <= 67) || (c >= 80 && c <= 82)) { return 'lluvia'; }
    if ((c >= 71 && c <= 77) || c === 85 || c === 86) { return 'nieve'; }
    if (c >= 95) { return 'tormenta'; }
    return 'nada';
  }
  function svgCielo(k) {
    var sol = '<circle cx="40" cy="40" r="16" fill="#f8c537"/><g stroke="#f8c537" stroke-width="5" stroke-linecap="round">' +
      '<line x1="40" y1="8" x2="40" y2="16"/><line x1="40" y1="64" x2="40" y2="72"/><line x1="8" y1="40" x2="16" y2="40"/>' +
      '<line x1="64" y1="40" x2="72" y2="40"/><line x1="17" y1="17" x2="23" y2="23"/><line x1="57" y1="57" x2="63" y2="63"/>' +
      '<line x1="17" y1="63" x2="23" y2="57"/><line x1="57" y1="23" x2="63" y2="17"/></g>';
    var nube = '<path d="M28 74h44a16 16 0 0 0 0-32 22 22 0 0 0-42-6 14 14 0 0 0-2 38z" fill="#cfd8e6"/>';
    var gotas = '<g stroke="#5aa9ff" stroke-width="5" stroke-linecap="round"><line x1="38" y1="80" x2="34" y2="90"/>' +
      '<line x1="52" y1="80" x2="48" y2="90"/><line x1="66" y1="80" x2="62" y2="90"/></g>';
    var c = '';
    if (k === 'despejado') { c = sol; }
    else if (k === 'poco') { c = '<g transform="translate(-6,-8) scale(.8)">' + sol + '</g>' + nube; }
    else if (k === 'nublado' || k === 'nada') { c = nube; }
    else if (k === 'niebla') { c = nube + '<g stroke="#9aa6c4" stroke-width="5" stroke-linecap="round"><line x1="20" y1="84" x2="80" y2="84"/><line x1="28" y1="94" x2="72" y2="94"/></g>'; }
    else if (k === 'llovizna' || k === 'lluvia') { c = nube + gotas; }
    else if (k === 'nieve') { c = nube + '<g fill="#fff"><circle cx="38" cy="86" r="4"/><circle cx="52" cy="90" r="4"/><circle cx="66" cy="86" r="4"/></g>'; }
    else if (k === 'tormenta') { c = nube + '<path d="M50 76 L40 92 H52 L44 104 L64 84 H52 L58 76z" fill="#f8c537"/>'; }
    return '<svg viewBox="0 0 100 106">' + c + '</svg>';
  }
  function cargaTiempo() {
    var url = 'https://api.open-meteo.com/v1/forecast?latitude=' + LAT + '&longitude=' + LON +
      '&current=temperature_2m,apparent_temperature,weather_code' +
      '&hourly=temperature_2m,weather_code,precipitation_probability' +
      '&daily=temperature_2m_max,temperature_2m_min&timezone=Europe%2FMadrid&forecast_days=2';
    xhr(url, function (txt) {
      try {
        var j = JSON.parse(txt), cur = j.current, hr = j.hourly, k, i0 = 0, horas = [];
        var clave = cur.time.substring(0, 13) + ':00';
        for (k = 0; k < hr.time.length; k++) { if (hr.time[k] === clave) { i0 = k; break; } }
        for (k = 3; k <= 9; k += 3) {
          if (i0 + k < hr.time.length) {
            horas.push({ h: hr.time[i0 + k].substring(11, 16), temp: hr.temperature_2m[i0 + k],
              lluvia: hr.precipitation_probability[i0 + k] || 0 });
          }
        }
        st.tiempo = { temp: cur.temperature_2m, sens: cur.apparent_temperature, cielo: cielo(cur.weather_code),
          max: j.daily.temperature_2m_max[0], min: j.daily.temperature_2m_min[0], horas: horas };
        guarda('gh_tiempo', JSON.stringify(st.tiempo));
        log('tiempo ok ' + st.tiempo.temp + 'º');
      } catch (e) { log('tiempo: error al leer ' + e.message); }
      pintaTiempo();
    }, function (e) { log('tiempo: sin datos (' + e + ')'); pintaTiempo(); });
  }
  function pintaTiempo() {
    var c = $('.gh-tiempo'); if (!c) { return; }
    var w = st.tiempo;
    if (!w) { c.innerHTML = '<div class="d">' + esc(t('sinTiempo')) + '</div>'; return; }
    var prox = '', i;
    for (i = 0; i < w.horas.length; i++) {
      prox += '<span>' + w.horas[i].h + ' · ' + Math.round(w.horas[i].temp) + 'º' +
        (w.horas[i].lluvia >= 20 ? ' · ' + w.horas[i].lluvia + '% ' + t('lluvia') : '') + '</span>';
    }
    c.innerHTML = '<div class="ahora">' + svgCielo(w.cielo) + '<span class="t">' + Math.round(w.temp) + 'º</span></div>' +
      '<div class="d">' + esc(LUGAR) + ' · ' + esc(T[st.lang].cielo[w.cielo]) + ' · ' +
      Math.round(w.max) + 'º / ' + Math.round(w.min) + 'º · ' + t('sens') + ' ' + Math.round(w.sens) + 'º</div>' +
      '<div class="prox">' + prox + '</div>';
  }

  /* ---------- reloj ---------- */
  function dos(n) { return (n < 10 ? '0' : '') + n; }
  function pintaHora() {
    var d = new Date(), h = $('.gh-hora');
    if (!h) { return; }
    var fecha = st.lang === 'es'
      ? t('dias')[d.getDay()] + ', ' + d.getDate() + ' de ' + t('meses')[d.getMonth()]
      : t('dias')[d.getDay()] + ', ' + t('meses')[d.getMonth()] + ' ' + d.getDate();
    fecha = fecha.charAt(0).toUpperCase() + fecha.substring(1);
    h.innerHTML = '<div class="h">' + dos(d.getHours()) + ':' + dos(d.getMinutes()) + '</div><div class="f">' + esc(fecha) + '</div>';
  }

  /* ---------- pintado ---------- */
  function montaEsqueleto() {
    root.innerHTML = '';
    root.className = st.tema === 'claro' ? 'claro' : '';
    var cab = el('div', 'gh-cab');
    cab.appendChild(el('div', 'gh-marca',
      '<img src="' + esc(st.base) + 'img/logo.png" alt="" onerror="this.style.display=\'none\'">' +
      '<div class="nom"><b>GhostHome</b><span>' + esc(t('sub')) + '</span></div>'));
    cab.appendChild(el('div', 'gh-hora'));
    cab.appendChild(el('div', 'gh-tiempo'));
    root.appendChild(cab);
    root.appendChild(el('div', 'gh-filas'));
    var pie = el('div', 'gh-pie');
    pie.appendChild(el('div', 'web', 'unfantasmaenelsistema.com · GhostHome ' + VERSION));
    pie.appendChild(el('div', 'ajustes'));
    root.appendChild(pie);
    root.appendChild(el('div', 'gh-aviso'));
    var dbg = el('div', 'gh-debug'); if (/[?&]debug=1/.test(location.search) || lee('gh_debug') === '1') { dbg.className += ' ver'; }
    root.appendChild(dbg);
    pintaHora(); pintaTiempo(); pintaFilas();
  }

  function fichaHTML(it) {
    var n = nombre(it.nombre), ico = '', color = it.color || '';
    if (it.tipo === 'app') {
      var real = st.iconos[it.id];
      if (real && real.icon) { ico = '<img src="' + esc(real.icon) + '" alt="">'; }
      if (real && real.color && !color) { color = real.color; }
    }
    if (!ico && it.icono) {
      ico = '<img src="' + esc(/^https?:/.test(it.icono) ? it.icono : st.base + it.icono) + '" alt="">';
    }
    if (!ico) { ico = '<span class="letra">' + esc(n.charAt(0).toUpperCase()) + '</span>'; }
    return { html: '<div class="ico">' + ico + '</div><div class="txt">' + esc(n) + '</div>', color: color };
  }

  function pintaFilas() {
    var cont = $('.gh-filas'), aj = $('.gh-ajustes') || $('.gh-pie .ajustes');
    if (!cont || !st.apps) { return; }
    var prev = st.filas.map(function (f) { return f.col; });
    cont.innerHTML = ''; st.filas = [];
    var secs = st.apps.secciones || [], s, i, fila, pista, it, f, fh, fichas;
    for (s = 0; s < secs.length; s++) {
      if (!secs[s].items || !secs[s].items.length) { continue; }
      fila = el('div', 'gh-fila');
      fila.appendChild(el('h2', '', esc(nombre(secs[s].titulo))));
      pista = el('div', 'gh-pista'); fichas = [];
      for (i = 0; i < secs[s].items.length; i++) {
        it = secs[s].items[i];
        fh = fichaHTML(it);
        f = el('div', 'gh-ficha' + (it.tipo === 'proximamente' ? ' apagada' : '') + (fh.color ? ' con-color' : ''), fh.html);
        if (fh.color) { f.style.background = fh.color; }
        f.ghItem = it;
        var im = f.querySelector('img');
        if (im) {
          im.onerror = (function (ff, letra) {
            return function () { ff.querySelector('.ico').innerHTML = '<span class="letra">' + esc(letra) + '</span>'; };
          })(f, nombre(it.nombre).charAt(0).toUpperCase());
        }
        pista.appendChild(f); fichas.push(f);
      }
      fila.appendChild(pista); cont.appendChild(fila);
      st.filas.push({ el: fila, fichas: fichas, col: 0 });
    }
    /* fila de ajustes (en el pie) */
    aj.innerHTML = '';
    var botones = [
      { txt: t('idioma'), accion: 'idioma' },
      { txt: st.tema === 'claro' ? t('tema_c') : t('tema_o'), accion: 'tema' },
      { txt: t('reloj') + ': ' + (st.reposo ? st.reposo + ' min' : t('nunca')), accion: 'reposo' },
      { txt: t('recargar'), accion: 'recargar' }
    ];
    fichas = [];
    for (i = 0; i < botones.length; i++) {
      f = el('div', 'gh-boton', esc(botones[i].txt)); f.ghItem = { tipo: 'accion', accion: botones[i].accion };
      aj.appendChild(f); fichas.push(f);
    }
    st.filas.push({ el: aj, fichas: fichas, col: 0, ajustes: true });
    for (i = 0; i < st.filas.length && i < prev.length; i++) { st.filas[i].col = Math.min(prev[i] || 0, st.filas[i].fichas.length - 1); }
    if (st.fila >= st.filas.length) { st.fila = 0; }
    marcaFoco();
  }

  function marcaFoco() {
    var i, j, f;
    for (i = 0; i < st.filas.length; i++) {
      for (j = 0; j < st.filas[i].fichas.length; j++) {
        f = st.filas[i].fichas[j];
        var activo = (i === st.fila && j === st.filas[i].col);
        var base = f.className.replace(/\s*foco/g, '');
        f.className = activo ? base + ' foco' : base;
      }
    }
    /* si hay más filas de las que caben, desplazar para que la del foco se vea */
    var cont = $('.gh-filas'), fl = st.filas[st.fila];
    if (cont && fl && !fl.ajustes) {
      var alto = fl.el.offsetHeight || 1, caben = Math.max(1, Math.floor(cont.clientHeight / alto));
      var arriba = fl.el.offsetTop, primera = Math.round(cont.scrollTop / alto), r = Math.round(arriba / alto);
      if (r < primera) { primera = r; } else if (r >= primera + caben) { primera = r - caben + 1; }
      cont.scrollTop = primera * alto;
    }
    guarda('gh_foco', st.fila + ',' + (st.filas[st.fila] ? st.filas[st.fila].col : 0));
  }

  /* ---------- acciones ---------- */
  function activa(it) {
    if (!it) { return; }
    var n = nombre(it.nombre);
    if (it.tipo === 'app') { lanzaApp(it.id, it.params, n); }
    else if (it.tipo === 'web') { abreWeb(it.url, n); }
    else if (it.tipo === 'nube') { abreNube(); }
    else if (it.tipo === 'proximamente') { aviso(t('prox')); }
    else if (it.tipo === 'accion') {
      if (it.accion === 'idioma') { st.lang = st.lang === 'es' ? 'en' : 'es'; guarda('gh_lang', st.lang); montaEsqueleto(); st.fila = st.filas.length - 1; st.filas[st.fila].col = 0; marcaFoco(); }
      else if (it.accion === 'tema') { st.tema = st.tema === 'claro' ? 'oscuro' : 'claro'; guarda('gh_tema', st.tema); montaEsqueleto(); st.fila = st.filas.length - 1; st.filas[st.fila].col = 1; marcaFoco(); }
      else if (it.accion === 'reposo') {
        var ops = [5, 10, 30, 0], k = ops.indexOf(st.reposo);
        st.reposo = ops[(k + 1) % ops.length]; guarda('gh_reposo', String(st.reposo));
        montaEsqueleto(); st.fila = st.filas.length - 1; st.filas[st.fila].col = 2; marcaFoco();
      }
      else if (it.accion === 'recargar') { location.reload(); }
    }
  }

  /* ---------- Fotos y vídeos (nube.js, se carga al abrirla) ---------- */
  function nubeActiva() { return !!(window.GhostNube && window.GhostNube.activo()); }
  function abreNube() {
    var opciones = {
      root: root, luna: luna, log: log, lee: lee, guarda: guarda, lang: st.lang,
      alCerrar: function () { actividad(); marcaFoco(); }
    };
    if (window.GhostNube) { window.GhostNube.abre(opciones); return; }
    function inyecta(js) {
      var sc = document.createElement('script'); sc.text = js; document.body.appendChild(sc);
      if (window.GhostNube) { window.GhostNube.abre(opciones); } else { aviso(t('fallo') + ': nube.js'); }
    }
    function pide(url, ok, ko) {
      var x = new XMLHttpRequest();
      x.open('GET', url, true); x.timeout = 8000;
      x.onload = function () { if ((x.status >= 200 && x.status < 300) || (x.status === 0 && x.responseText)) { ok(x.responseText); } else { ko(); } };
      x.onerror = x.ontimeout = ko;
      x.send();
    }
    pide(st.base + 'nube.js?t=' + new Date().getTime(), function (js) { guarda('gh_nube_js', js); inyecta(js); }, function () {
      var c = lee('gh_nube_js');
      if (c) { inyecta(c); return; }
      pide('local/nube.js', inyecta, function () { aviso(t('fallo') + ': nube.js'); });
    });
  }

  /* ---------- reloj de reposo (salvapantallas) ----------
     Si GhostHome está en pantalla y nadie toca el mando en st.reposo minutos, abre la app Reloj (RelojTablet).
     Atrás en el reloj lo cierra y se vuelve aquí. Viendo otra app (Movistar, YouTube…) no hace nada. */
  var RELOJ = 'io.github.jpm70.reloj';
  function actividad() { st.ultimaAct = new Date().getTime(); }
  function vigilaReposo() {
    if (!st.tv || !st.reposo || document.webkitHidden || document.hidden || nubeActiva()) { return; }
    if (new Date().getTime() - st.ultimaAct > st.reposo * 60000) {
      log('reposo ' + st.reposo + ' min: abro el reloj');
      actividad();
      lanzaApp(RELOJ, {});
    }
  }

  /* ---------- mando ---------- */
  function tecla(e) {
    actividad();
    if (nubeActiva()) { return; }
    var k = e.keyCode, f = st.filas[st.fila];
    if (!f) { return; }
    if (k === 37) { if (f.col > 0) { f.col--; } }                                   // izquierda
    else if (k === 39) { if (f.col < f.fichas.length - 1) { f.col++; } }            // derecha
    else if (k === 38) { if (st.fila > 0) { st.fila--; } }                          // arriba
    else if (k === 40) { if (st.fila < st.filas.length - 1) { st.fila++; } }        // abajo
    else if (k === 13) { activa(f.fichas[f.col].ghItem); e.preventDefault(); return; } // OK
    else if (k === 461 || k === 8 || k === 27) { e.preventDefault(); return; }     // Atrás: el inicio no se cierra
    else if (k === 403) { var d = $('.gh-debug'); if (d) { d.className = /ver/.test(d.className) ? 'gh-debug' : 'gh-debug ver'; } return; } // rojo: diagnóstico
    else { return; }
    e.preventDefault();
    marcaFoco();
  }
  function raton(e) {
    var n = e.target;
    while (n && n !== root && !n.ghItem) { n = n.parentNode; }
    if (!n || !n.ghItem) { return; }
    var i, j;
    for (i = 0; i < st.filas.length; i++) {
      j = st.filas[i].fichas.indexOf(n);
      if (j >= 0) { st.fila = i; st.filas[i].col = j; marcaFoco(); if (e.type === 'click') { activa(n.ghItem); } return; }
    }
  }

  function escala() {
    var s = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
    root.style.transform = root.style.webkitTransform = 'scale(' + s + ')';
  }

  /* ---------- arranque ---------- */
  function start(opts) {
    st.base = opts.base || './';
    st.apps = opts.apps;
    st.tv = !!window.PalmServiceBridge;
    st.lang = lee('gh_lang') || 'es';
    st.tema = lee('gh_tema') || 'oscuro';
    st.reposo = lee('gh_reposo') === null ? 5 : parseInt(lee('gh_reposo'), 10) || 0;
    actividad();
    try { st.tiempo = JSON.parse(lee('gh_tiempo') || 'null'); } catch (e) {}
    var foco = (lee('gh_foco') || '0,0').split(',');
    st.fila = parseInt(foco[0], 10) || 0;

    root = document.getElementById('gh');
    if (!root) { root = el('div'); root.id = 'gh'; document.body.appendChild(root); }
    montaEsqueleto();
    if (st.filas[st.fila]) { st.filas[st.fila].col = Math.min(parseInt(foco[1], 10) || 0, st.filas[st.fila].fichas.length - 1); marcaFoco(); }
    log('GhostHome ' + VERSION + ' · base ' + st.base + ' · tv=' + st.tv + (opts.origen ? ' · ' + opts.origen : ''));

    document.addEventListener('keydown', tecla, true);
    root.addEventListener('mouseover', raton);
    root.addEventListener('click', raton);
    document.addEventListener('mousemove', actividad, true);
    setInterval(vigilaReposo, 20000);
    window.addEventListener('resize', escala);
    escala();

    cargaIconos();
    cargaTiempo();
    setInterval(pintaHora, 10000);
    setInterval(cargaTiempo, 15 * 60 * 1000);
    /* al volver al lanzador desde otra app, refrescar hora y tiempo */
    document.addEventListener('webkitvisibilitychange', function () { if (!document.webkitHidden) { pintaHora(); actividad(); } else if (window.GhostNube) { window.GhostNube.oculta(); } });
  }

  window.GhostHome = { start: start, version: VERSION, log: log };
})();
