/*
 * GhostHome · Fotos y vídeos — navega por tu Google Drive desde la tele.
 * El Drive lo sirve rclone (solo lectura) dentro de la propia tele en 127.0.0.1:8181, bajo un secreto
 * aleatorio que se lee vía Homebrew (ver tools/80_nube). Protegido con un PIN que solo existe en la tele.
 * JavaScript ES5 (motor web de webOS 4.5 = Chrome 53). Un Fantasma en el Sistema.
 */
(function () {
  'use strict';

  var PUERTO = 8181;
  var FICH_SECRETO = '/home/root/.config/ghosthome/nube.secreto';
  var FICH_CARATULAS = '/home/root/.config/ghosthome/caratulas.json';   // índice que crea tools/caratulas.js (TMDB)
  var IMG_TMDB = 'https://image.tmdb.org/t/p/w185';
  var SEG_PASE = 6;                  // segundos por foto en el pase de diapositivas
  var MIN_ANIMADO = 300e3, MAX_ANIMADO = 60e6;   // GIF y WebP entre estos tamaños los reproduce la app (los pequeños van bien en <img>)
  var MAX_PRECARGA = 12e6;
  var SEG_BUCLE = 60;                // los vídeos de hasta un minuto se repiten en bucle
  var MIN_BLOQUEO = 15;              // minutos sin tocar nada en el explorador -> vuelve a pedir el PIN
  var EXT_VIDEO = /\.(avi|mkv|mp4|m4v|mov|wmv|flv|mpe?g|ts|m2ts|mts|vob|webm|3gp|divx|xvid|ogm|rm|rmvb|asf)$/i;
  var EXT_FOTO = /\.(jpe?g|png|gif|webp|bmp)$/i;

  var T = {
    es: {
      titulo: 'Fotos y vídeos', crea: 'Crea un PIN para tus fotos y vídeos', crea2: 'De 4 a 6 cifras',
      repite: 'Repite el PIN', entra: 'Introduce el PIN', noCoinciden: 'No coinciden. Vuelve a empezar.',
      mal: 'PIN incorrecto', espera: 'Demasiados intentos. Espera ', seg: ' s', corto: 'Mínimo 4 cifras',
      cargando: 'Cargando…', vacia: 'Esta carpeta no tiene fotos, vídeos ni carpetas.', otros: ' archivos que no son fotos ni vídeos',
      pase: 'Pase de diapositivas', fotos: 'fotos', todo: 'Ver todos los vídeos', videos: 'vídeos', cambiaPin: 'Cambiar PIN', parte: 'Parte', tmdb: 'Carátulas: TMDB (sin aval de TMDB)',
      sinServicio: 'No encuentro el servicio de Drive en la tele (rclone). ', reintenta: 'OK para reintentar · Atrás para salir',
      errorLista: 'No se pudo leer la carpeta', soloTV: 'Esta sección solo funciona en la tele',
      siguiente: 'Siguiente', enS: ' en ', ahora: 'OK: ahora · Atrás: volver', noVideo: 'La tele no puede reproducir este vídeo',
      noFoto: 'No se pudo abrir esta foto', okSig: 'OK: siguiente · Atrás: volver', continuar: 'Continuar desde ',
      principio: 'Desde el principio', paseOn: 'Pase de diapositivas', paseOff: 'Pase en pausa',
      ayudaVideo: 'OK pausa · ◀ −10 s · ▶ +30 s · ▲ +5 min · ▼ −5 min · Atrás salir',
      ayudaBucle: 'OK pausa · ◀ ▶ vídeo anterior o siguiente · Atrás salir',
      ayudaFoto: '◀ ▶ fotos · OK pase de diapositivas · Atrás volver', bloqueado: 'Fotos y vídeos bloqueado'
    },
    en: {
      titulo: 'Photos & videos', crea: 'Create a PIN for your photos and videos', crea2: '4 to 6 digits',
      repite: 'Repeat the PIN', entra: 'Enter the PIN', noCoinciden: 'They do not match. Start again.',
      mal: 'Wrong PIN', espera: 'Too many attempts. Wait ', seg: ' s', corto: 'At least 4 digits',
      cargando: 'Loading…', vacia: 'This folder has no photos, videos or folders.', otros: ' files that are not photos or videos',
      pase: 'Slideshow', fotos: 'photos', todo: 'Play all videos', videos: 'videos', cambiaPin: 'Change PIN', parte: 'Part', tmdb: 'Posters: TMDB (not endorsed by TMDB)',
      sinServicio: 'Drive service not found on the TV (rclone). ', reintenta: 'OK to retry · Back to leave',
      errorLista: 'Could not read the folder', soloTV: 'This section only works on the TV',
      siguiente: 'Next', enS: ' in ', ahora: 'OK: now · Back: return', noVideo: 'The TV cannot play this video',
      noFoto: 'Could not open this photo', okSig: 'OK: next · Back: return', continuar: 'Resume from ',
      principio: 'From the beginning', paseOn: 'Slideshow', paseOff: 'Slideshow paused',
      ayudaVideo: 'OK pause · ◀ −10 s · ▶ +30 s · ▲ +5 min · ▼ −5 min · Back exit',
      ayudaBucle: 'OK pause · ◀ ▶ previous or next video · Back exit',
      ayudaFoto: '◀ ▶ photos · OK slideshow · Back return', bloqueado: 'Photos & videos locked'
    }
  };

  var api = null, caja = null, activo = false, lang = 'es';
  var base = null;                 // http://127.0.0.1:8181/<secreto>/
  var desbloqueado = false, ultimoToque = 0;
  var pantalla = null;             // 'pin' | 'lista' | 'foto' | 'video' | 'error'
  var cacheListas = {};
  var ex = { ruta: [], items: [], foco: 0, otros: 0 };
  var pin = { modo: 'entra', txt: '', primero: '', foco: 4, fallos: 0, hasta: 0 };
  var foto = { lista: [], i: 0, pase: false, timer: null, info: null, anim: null };
  var vid = { lista: [], i: 0, todo: false, el: null, guarda: null, barra: null, sig: null, pregunta: null };

  function t(k) { return (T[lang] || T.es)[k]; }
  function $(sel, el) { return (el || caja).querySelector(sel); }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function lee(k) { return api.lee(k); }
  function guarda(k, v) { api.guarda(k, v); }
  function log(m) { api.log('nube: ' + m); }
  function ahoraMs() { return new Date().getTime(); }
  function reproduce(v) {
    try { var p = v.play(); if (p && p.then) { p.then(null, function (err) { log('play() rechazado: ' + (err && err.name)); }); } }
    catch (e) { log('play() excepción: ' + e); }
  }

  /* ---------- SHA-256 (para guardar el PIN sin que se pueda leer) ---------- */
  function sha256(msg) {
    function rr(v, n) { return (v >>> n) | (v << (32 - n)); }
    var K = [], H = [], p = 2, n = 0, i, j, primo;
    function frac(x) { return ((x - Math.floor(x)) * 4294967296) | 0; }
    while (n < 64) {
      primo = true;
      for (i = 2; i * i <= p; i++) { if (p % i === 0) { primo = false; break; } }
      if (primo) { if (n < 8) { H[n] = frac(Math.pow(p, 1 / 2)); } K[n] = frac(Math.pow(p, 1 / 3)); n++; }
      p++;
    }
    var s = unescape(encodeURIComponent(msg)), L = s.length, nw = (((L + 8) >> 6) + 1) * 16, w = [];
    for (i = 0; i < nw; i++) { w[i] = 0; }
    for (i = 0; i < L; i++) { w[i >> 2] |= (s.charCodeAt(i) & 255) << (24 - (i % 4) * 8); }
    w[L >> 2] |= 0x80 << (24 - (L % 4) * 8);
    w[nw - 1] = L * 8;
    for (j = 0; j < nw; j += 16) {
      var W = w.slice(j, j + 16), a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7], t1, t2, x, y;
      for (i = 0; i < 64; i++) {
        if (i >= 16) {
          x = W[i - 15]; y = W[i - 2];
          W[i] = (W[i - 16] + (rr(x, 7) ^ rr(x, 18) ^ (x >>> 3)) + W[i - 7] + (rr(y, 17) ^ rr(y, 19) ^ (y >>> 10))) | 0;
        }
        t1 = (h + (rr(e, 6) ^ rr(e, 11) ^ rr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + W[i]) | 0;
        t2 = ((rr(a, 2) ^ rr(a, 13) ^ rr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
      H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
    }
    var out = '';
    for (i = 0; i < 8; i++) { out += ('00000000' + (H[i] >>> 0).toString(16)).slice(-8); }
    return out;
  }

  /* ---------- iconos ---------- */
  var ICO = {
    carpeta: '<svg viewBox="0 0 96 96"><path d="M10 26a6 6 0 0 1 6-6h22l8 9h34a6 6 0 0 1 6 6v39a6 6 0 0 1-6 6H16a6 6 0 0 1-6-6z" fill="#f2b84b"/><path d="M10 38h76v36a6 6 0 0 1-6 6H16a6 6 0 0 1-6-6z" fill="#f7cd6b"/></svg>',
    video: '<svg viewBox="0 0 96 96"><rect x="12" y="20" width="72" height="56" rx="8" fill="#6d28d9"/><path d="M40 34v28l24-14z" fill="#fff"/><g fill="#a78bfa"><rect x="16" y="24" width="6" height="6" rx="1"/><rect x="16" y="66" width="6" height="6" rx="1"/><rect x="74" y="24" width="6" height="6" rx="1"/><rect x="74" y="66" width="6" height="6" rx="1"/></g></svg>',
    foto: '<svg viewBox="0 0 96 96"><rect x="12" y="20" width="72" height="56" rx="8" fill="#0e7490"/><circle cx="34" cy="38" r="7" fill="#fde68a"/><path d="M16 72l22-22 14 14 10-10 18 18z" fill="#a5f3fc"/></svg>',
    pase: '<svg viewBox="0 0 96 96"><rect x="20" y="14" width="60" height="44" rx="6" fill="#155e75"/><rect x="12" y="24" width="64" height="48" rx="7" fill="#0e7490"/><path d="M36 36v24l20-12z" fill="#fff"/></svg>',
    todo: '<svg viewBox="0 0 96 96"><rect x="20" y="14" width="60" height="44" rx="6" fill="#4c1d95"/><rect x="12" y="24" width="64" height="48" rx="7" fill="#6d28d9"/><path d="M36 36v24l20-12z" fill="#fff"/></svg>',
    candado: '<svg viewBox="0 0 96 96"><rect x="22" y="42" width="52" height="38" rx="7" fill="#475467"/><path d="M32 42V32a16 16 0 0 1 32 0v10" fill="none" stroke="#98a2b3" stroke-width="7"/><circle cx="48" cy="60" r="5" fill="#fff"/></svg>'
  };

  /* ---------- estilos (van aquí para que la sección sea un solo fichero) ---------- */
  var CSS = [
    '#nube{position:absolute;left:0;top:0;width:1920px;height:1080px;z-index:50;background:linear-gradient(135deg,#0b0718 0%,#1a1033 55%,#0e2a3a 100%);color:#eef2ff;font-family:"LG Smart UI",Arial,sans-serif;overflow:hidden}',
    '#nube .nb-cab{position:absolute;left:80px;right:80px;top:40px;height:90px}',
    '#nube .nb-tit{font-size:44px;font-weight:600}',
    '#nube .nb-ruta{font-size:26px;color:#a8a3bf;margin-top:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '#nube .nb-grid{position:absolute;left:64px;right:64px;top:160px;bottom:60px;overflow:hidden}',
    '#nube .nb-pista{position:relative}',
    '#nube .nb-item{position:absolute;width:270px;height:226px;border-radius:18px;background:rgba(255,255,255,.06);text-align:center;box-sizing:border-box;padding:18px 14px 0;transition:transform .12s}',
    '#nube .nb-item svg{width:104px;height:104px;display:block;margin:0 auto 8px}',
    '#nube .nb-nom{font-size:23px;line-height:28px;height:56px;overflow:hidden;word-wrap:break-word}',
    '#nube .nb-meta{font-size:18px;color:#8e89a6;margin-top:4px}',
    '#nube .nb-item.foco{transform:scale(1.08);background:rgba(255,255,255,.16);box-shadow:0 0 0 5px #f8c537}',
    /* modo carátulas (películas y series) */
    '#nube .nb-item.cartel{padding:0;background:rgba(255,255,255,.04);overflow:visible}',
    '#nube .nb-item.cartel img{display:block;width:200px;height:300px;border-radius:12px;background:#1d1735}',
    '#nube .nb-item.cartel svg{width:96px;height:96px;margin:96px auto 0}',
    '#nube .nb-item.cartel .nb-sinimg{height:300px;border-radius:12px;background:rgba(255,255,255,.07)}',
    '#nube .nb-item.cartel .nb-nom{font-size:19px;line-height:23px;height:46px;margin-top:8px;padding:0 4px}',
    '#nube .nb-item.cartel .nb-meta{font-size:16px;margin-top:0}',
    '#nube .nb-item.cartel.foco{transform:scale(1.07);background:transparent;box-shadow:none}',
    '#nube .nb-item.cartel.foco img,#nube .nb-item.cartel.foco .nb-sinimg{box-shadow:0 0 0 5px #f8c537}',
    /* miniaturas de Drive (fotos y vídeos) */
    '#nube .nb-item .nb-min{display:block;width:242px;height:122px;object-fit:cover;border-radius:10px;margin:-8px auto 8px;background:#000}',
    '#nube .nb-item .nb-sinimg .nb-min{width:200px;height:300px;margin:0;border-radius:12px}',
    '#nube .nb-msg{position:absolute;left:0;right:0;top:460px;text-align:center;font-size:32px;color:#c9c4de;padding:0 160px}',
    '#nube .nb-pie{position:absolute;left:80px;bottom:18px;font-size:20px;color:#6f6a88}',
    /* PIN */
    '#nube .nb-pin{position:absolute;left:0;right:0;top:150px;text-align:center}',
    '#nube .nb-pin h2{font-size:44px;font-weight:500;margin:0 0 8px}',
    '#nube .nb-pin p{font-size:26px;color:#a8a3bf;margin:0 0 30px;min-height:32px}',
    '#nube .nb-pin p.err{color:#fca5a5}',
    '#nube .nb-pts{font-size:56px;letter-spacing:22px;height:76px;color:#f8c537}',
    '#nube .nb-tec{width:420px;margin:30px auto 0}',
    '#nube .nb-tec div{display:inline-block;width:116px;height:92px;line-height:92px;margin:8px;border-radius:16px;background:rgba(255,255,255,.08);font-size:40px}',
    '#nube .nb-tec div.foco{background:#f8c537;color:#1a1033}',
    /* visor de fotos */
    '#nube .nb-visor{position:absolute;left:0;top:0;width:1920px;height:1080px;background:#000}',
    /* la foto siempre ocupa toda la pantalla que puede sin deformarse (object-fit: contain), aunque sea pequeña */
    '#nube .nb-visor img{position:absolute;left:0;top:0;width:1920px;height:1080px;object-fit:contain;transition:opacity .5s}',
    '#nube .nb-visor canvas{position:absolute;left:0;top:0;width:1920px;height:1080px;object-fit:contain}',
    '#nube .nb-visor img.r90,#nube .nb-visor img.r270{left:420px;top:-420px;width:1080px;height:1920px}',
    '#nube .nb-visor img.r90{transform:rotate(90deg);-webkit-transform:rotate(90deg)}',
    '#nube .nb-visor img.r180{transform:rotate(180deg);-webkit-transform:rotate(180deg)}',
    '#nube .nb-visor img.r270{transform:rotate(270deg);-webkit-transform:rotate(270deg)}',
    '#nube .nb-info{position:absolute;left:0;right:0;bottom:0;padding:26px 60px;background:linear-gradient(transparent,rgba(0,0,0,.85));font-size:26px;transition:opacity .4s}',
    '#nube .nb-info b{font-weight:600}',
    '#nube .nb-info .ay{color:#a8a3bf;font-size:21px;margin-top:6px}',
    '#nube .oculto{opacity:0}',
    /* vídeo */
    '#nube video{position:absolute;left:0;top:0;width:1920px;height:1080px;background:#000}',
    '#nube .nb-barra{height:8px;background:rgba(255,255,255,.25);border-radius:4px;margin:14px 0 8px}',
    '#nube .nb-barra i{display:block;height:8px;background:#f8c537;border-radius:4px;width:0}',
    '#nube .nb-centro{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);-webkit-transform:translate(-50%,-50%);background:rgba(10,8,24,.88);border-radius:22px;padding:36px 54px;font-size:30px;text-align:center;min-width:640px}',
    '#nube .nb-centro .op{display:inline-block;margin:24px 12px 0;padding:14px 28px;border-radius:14px;background:rgba(255,255,255,.1)}',
    '#nube .nb-centro .op.foco{background:#f8c537;color:#1a1033}',
    '#nube .nb-centro small{display:block;color:#a8a3bf;font-size:22px;margin-top:14px}'
  ].join('\n');

  /* ---------- utilidades de Drive (listado en texto desde rclone) ---------- */
  function desEntidades(s) {
    return s.replace(/&#43;/g, '+').replace(/&#39;/g, "'").replace(/&#34;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  }
  function rutaUrl(ruta) {
    var s = '', i;
    for (i = 0; i < ruta.length; i++) { s += ruta[i].url; }
    return base + s;
  }
  function natural(a, b) {
    var ax = a.toLowerCase().match(/(\d+|\D+)/g) || [], bx = b.toLowerCase().match(/(\d+|\D+)/g) || [], i, x, y;
    for (i = 0; i < Math.min(ax.length, bx.length); i++) {
      x = ax[i]; y = bx[i];
      if (x === y) { continue; }
      if (/^\d/.test(x) && /^\d/.test(y)) { return parseInt(x, 10) - parseInt(y, 10) || x.length - y.length; }
      return x < y ? -1 : 1;
    }
    return ax.length - bx.length;
  }
  function tamano(n) {
    if (n >= 1e9) { return (n / 1e9).toFixed(1).replace('.', ',') + ' GB'; }
    if (n >= 1e6) { return Math.round(n / 1e6) + ' MB'; }
    return Math.max(1, Math.round(n / 1e3)) + ' KB';
  }
  function parseLista(txt) {
    var lineas = txt.split('\n'), out = [], otros = 0, i, c, url, nom, tipo, mime;
    for (i = 0; i < lineas.length; i++) {
      c = lineas[i].split('\t');
      if (c.length < 5) { continue; }
      url = desEntidades(c[1]).replace(/^\.\//, '');
      nom = url.replace(/\/$/, '');
      try { nom = decodeURIComponent(nom); } catch (e) {}
      mime = c[4];
      if (c[0] === 'D') { tipo = 'carpeta'; }
      else if (/^video\//.test(mime) || EXT_VIDEO.test(nom)) { tipo = 'video'; }
      else if (/^image\//.test(mime) && EXT_FOTO.test(nom)) { tipo = 'foto'; }
      else { otros++; continue; }
      out.push({ tipo: tipo, url: url, nombre: nom, tam: parseInt(c[2], 10) || 0, fecha: parseInt(c[3], 10) || 0 });
    }
    var orden = { carpeta: 0, video: 1, foto: 2 };
    out.sort(function (a, b) { return (orden[a.tipo] - orden[b.tipo]) || natural(a.nombre, b.nombre); });
    return { items: out, otros: otros };
  }
  function pideLista(url, ok, ko) {
    if (cacheListas[url]) { ok(cacheListas[url]); return; }
    var x = new XMLHttpRequest();
    x.open('GET', url, true); x.timeout = 30000;
    x.onload = function () {
      if (x.status >= 200 && x.status < 300) { cacheListas[url] = parseLista(x.responseText); ok(cacheListas[url]); }
      else { ko('HTTP ' + x.status); }
    };
    x.onerror = x.ontimeout = function () { ko('red'); };
    x.send();
  }

  /* ---------- orientación EXIF de las fotos del móvil (Chrome 53 no la aplica) ---------- */
  function exifOrientacion(v) {
    if (v.byteLength < 4 || v.getUint16(0) !== 0xFFD8) { return 1; }
    var o = 2, L = v.byteLength, m, tiff, le, ifd, n, i, e;
    while (o + 4 < L) {
      m = v.getUint16(o); o += 2;
      if (m === 0xFFE1) {
        if (v.getUint32(o + 2) !== 0x45786966) { return 1; }
        tiff = o + 8; le = v.getUint16(tiff) === 0x4949;
        ifd = tiff + v.getUint32(tiff + 4, le); n = v.getUint16(ifd, le);
        for (i = 0; i < n; i++) { e = ifd + 2 + i * 12; if (v.getUint16(e, le) === 0x0112) { return v.getUint16(e + 8, le); } }
        return 1;
      }
      if ((m & 0xFF00) !== 0xFF00) { return 1; }
      o += v.getUint16(o);
    }
    return 1;
  }
  // Los navegadores modernos ya enderezan las fotos solos; el de la tele (Chrome 53) no: solo entonces giramos nosotros.
  var AUTOGIRO = !!(window.CSS && window.CSS.supports && window.CSS.supports('image-orientation', 'from-image'));
  function orientacion(url, cb) {
    if (AUTOGIRO || !/\.jpe?g$/i.test(url)) { cb(1); return; }
    var x = new XMLHttpRequest();
    x.open('GET', url, true); x.responseType = 'arraybuffer'; x.timeout = 15000;
    x.setRequestHeader('Range', 'bytes=0-131071');
    x.onload = function () { var r = 1; try { r = exifOrientacion(new DataView(x.response)); } catch (e) {} cb(r); };
    x.onerror = x.ontimeout = function () { cb(1); };
    x.send();
  }

  /* ---------- GIF y WebP animados: los reproduce la app, no el <img> ----------
   * El motor de la tele (Chrome 53) descarta los fotogramas de un animado grande y los vuelve a descomprimir
   * una y otra vez. Aquí se separa el fichero en fotogramas sueltos, cada uno se descomprime una sola vez
   * (createImageBitmap, fuera del hilo principal) con unos cuantos por adelantado, y se pintan en un canvas. */
  var Animado = (function () {
    var ADELANTO = 6, MEMORIA = 40e6;         // fotogramas por adelantado: como mucho 6 o unos 40 MB
    var pre = null;                            // siguiente animado, ya descargado o en camino
    function cuatro(b, o) { return String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]); }
    function u16(b, o) { return b[o] | (b[o + 1] << 8); }
    function u24(b, o) { return b[o] | (b[o + 1] << 8) | (b[o + 2] << 16); }
    function u32(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }
    function pon32(b, o, v) { b[o] = v & 255; b[o + 1] = (v >>> 8) & 255; b[o + 2] = (v >>> 16) & 255; b[o + 3] = (v >>> 24) & 255; }
    function texto(b, o, s) { for (var i = 0; i < s.length; i++) { b[o + i] = s.charCodeAt(i); } }
    function dura(ms) { return ms <= 10 ? 100 : ms; }               // misma norma que los navegadores

    function leeWebp(b) {
      if (cuatro(b, 12) !== 'VP8X' || !(b[20] & 2)) { return null; }
      var r = { w: u24(b, 24) + 1, h: u24(b, 27) + 1, f: [] }, o = 12, id, n, p, q, fin, alfa;
      while (o + 8 <= b.length) {
        id = cuatro(b, o); n = u32(b, o + 4); p = o + 8;
        if (p + n > b.length) { break; }                              // fichero cortado: se queda con lo que hay
        if (id === 'ANMF' && n > 24) {
          fin = p + n; q = p + 16; alfa = false;
          while (q + 8 <= fin) { if (cuatro(b, q) === 'ALPH') { alfa = true; } q += 8 + u32(b, q + 4) + (u32(b, q + 4) & 1); }
          r.f.push({ x: u24(b, p) * 2, y: u24(b, p + 3) * 2, w: u24(b, p + 6) + 1, h: u24(b, p + 9) + 1, ms: dura(u24(b, p + 12)),
            mezcla: !(b[p + 15] & 2), quita: b[p + 15] & 1 ? 2 : 0, a: p + 16, z: fin, alfa: alfa });
        }
        o = p + n + (n & 1);
      }
      r.trozo = function (f) {
        var c = new Uint8Array(f.alfa ? 30 : 12), t = f.z - f.a;
        texto(c, 0, 'RIFF'); pon32(c, 4, c.length - 8 + t); texto(c, 8, 'WEBP');
        if (f.alfa) {
          texto(c, 12, 'VP8X'); pon32(c, 16, 10); c[20] = 16;
          pon32(c, 24, f.w - 1); c[27] = (f.h - 1) & 255; c[28] = ((f.h - 1) >> 8) & 255; c[29] = ((f.h - 1) >> 16) & 255;
        }
        return new Blob([c, b.subarray(f.a, f.z)], { type: 'image/webp' });
      };
      return r;
    }
    function leeGif(b) {
      var r = { w: u16(b, 6), h: u16(b, 8), f: [] }, o = 13, tg = b[10] & 128 ? 3 << ((b[10] & 7) + 1) : 0;
      var global = b.subarray(13, 13 + tg), gce = null, ini, tl;
      function bloques(q) { while (q < b.length && b[q]) { q += b[q] + 1; } return q + 1; }
      o += tg;
      while (o < b.length) {
        if (b[o] === 0x21) { if (b[o + 1] === 0xF9) { gce = o; } o = bloques(o + 2); }
        else if (b[o] === 0x2C) {
          ini = o; tl = b[o + 9] & 128 ? 3 << ((b[o + 9] & 7) + 1) : 0;
          o = bloques(o + 10 + tl + 1);
          if (o > b.length) { break; }
          r.f.push({ x: u16(b, ini + 1), y: u16(b, ini + 3), w: u16(b, ini + 5), h: u16(b, ini + 7), ms: dura(gce === null ? 0 : u16(b, gce + 4) * 10),
            mezcla: true, quita: gce === null ? 0 : (b[gce + 3] >> 2) & 7, g: gce, a: ini, z: o });
          gce = null;
        } else { break; }
      }
      r.trozo = function (f) {
        var c = new Uint8Array(b.subarray(0, 13)), d = new Uint8Array(b.subarray(f.a, f.a + 10)), partes;
        texto(c, 0, 'GIF89a'); c[6] = f.w & 255; c[7] = f.w >> 8; c[8] = f.h & 255; c[9] = f.h >> 8;
        d[1] = d[2] = d[3] = d[4] = 0;
        partes = [c, global];
        if (f.g !== null) { partes.push(b.subarray(f.g, f.g + 8)); }
        partes.push(d, b.subarray(f.a + 10, f.z), new Uint8Array([0x3B]));
        return new Blob(partes, { type: 'image/gif' });
      };
      return r;
    }
    function lee(buf) {
      var b = new Uint8Array(buf), r = null;
      if (b.length > 40 && cuatro(b, 0) === 'RIFF' && cuatro(b, 8) === 'WEBP') { r = leeWebp(b); }
      else if (b.length > 20 && cuatro(b, 0) === 'GIF8') { r = leeGif(b); }
      return r && r.f.length > 1 && r.w && r.h ? r : null;
    }

    function baja(url, cb) {
      var d = { url: url, buf: null, fin: false, cb: cb || null, x: new XMLHttpRequest() };
      function acaba(buf) { if (d.fin) { return; } d.fin = true; d.buf = buf; if (d.cb) { d.cb(buf); } }
      d.x.open('GET', url, true); d.x.responseType = 'arraybuffer';
      d.x.onload = function () { acaba(d.x.status >= 200 && d.x.status < 300 ? d.x.response : null); };
      d.x.onerror = d.x.onabort = function () { acaba(null); };
      d.x.send();
      return d;
    }
    function tira(d) { if (d) { d.cb = null; if (!d.fin) { d.x.abort(); } d.buf = null; } }
    function precarga(url) { if (pre && pre.url === url) { return; } tira(pre); pre = url ? baja(url) : null; }

    /* listo(canvas): ya está pintado el primer fotograma
     * falla(buf): no es animado o no se puede; usar <img> (buf = fichero ya descargado, o null) */
    function abre(url, listo, falla) {
      var vivo = true, bajada = null, bruto = null, adelanto = ADELANTO, an = null, lienzo, ctx, cola = [], pide = 0, toca = 0, cuando = 0, previo = null, copia = null, raf = 0;
      var yo = { pintados: 0, tarde: 0, para: para };
      function para() {
        if (!vivo) { return; }
        vivo = false; if (raf) { cancelAnimationFrame(raf); }
        tira(bajada); bruto = null;
        for (var i = 0; i < cola.length; i++) { if (cola[i].bmp && cola[i].bmp.close) { cola[i].bmp.close(); } }
        cola = []; an = null; copia = null;
        if (lienzo) { lienzo.width = lienzo.height = 1; }
      }
      function rinde() { if (vivo) { var b = bruto; para(); falla(b); } }
      function llena() {
        while (vivo && cola.length < Math.min(adelanto, an.f.length)) { pideUno(); }
      }
      function pideUno() {
        var c = { f: an.f[pide], bmp: null, mal: false };
        pide = (pide + 1) % an.f.length; cola.push(c);
        window.createImageBitmap(an.trozo(c.f)).then(function (bmp) { if (vivo) { c.bmp = bmp; } else if (bmp.close) { bmp.close(); } },
          function () { c.mal = true; if (!yo.pintados) { rinde(); } });
      }
      function pinta(c) {
        var f = c.f, k;
        if (toca === 0) { ctx.clearRect(0, 0, an.w, an.h); previo = null; }
        if (previo) {
          if (previo.quita === 2) { ctx.clearRect(previo.x, previo.y, previo.w, previo.h); }
          else if (previo.quita === 3 && copia) { ctx.clearRect(0, 0, an.w, an.h); ctx.drawImage(copia, 0, 0); }
        }
        if (f.quita === 3) {
          if (!copia) { copia = document.createElement('canvas'); copia.width = an.w; copia.height = an.h; }
          k = copia.getContext('2d'); k.clearRect(0, 0, an.w, an.h); k.drawImage(lienzo, 0, 0);
        }
        if (c.bmp) {
          if (!f.mezcla) { ctx.clearRect(f.x, f.y, f.w, f.h); }
          ctx.drawImage(c.bmp, f.x, f.y);
          if (c.bmp.close) { c.bmp.close(); }
        }
        previo = f; toca = (toca + 1) % an.f.length; yo.pintados++;
      }
      function paso(t) {
        if (!vivo) { return; }
        raf = requestAnimationFrame(paso);
        if (t + 4 < cuando) { return; }
        var c = cola[0];
        if (!c.bmp && !c.mal) { yo.tarde++; return; }                 // aún no está: espera, no salta fotogramas
        cola.shift(); pinta(c);
        cuando = t - cuando > 60 ? t + c.f.ms : cuando + c.f.ms;
        if (yo.pintados === 1) { listo(lienzo); if (!vivo) { return; } }
        llena();
      }
      function llega(buf) {
        if (!vivo) { return; }
        bruto = buf;
        try { an = buf && window.createImageBitmap && window.Promise ? lee(buf) : null; } catch (e) { an = null; }
        if (!an) { rinde(); return; }
        yo.n = an.f.length;
        adelanto = Math.max(2, Math.min(ADELANTO, Math.floor(MEMORIA / (an.w * an.h * 4))));
        lienzo = document.createElement('canvas'); lienzo.width = an.w; lienzo.height = an.h; ctx = lienzo.getContext('2d');
        llena(); raf = requestAnimationFrame(paso);
      }
      if (pre && pre.url === url && !(pre.fin && !pre.buf)) { bajada = pre; pre = null; } else { precarga(null); }
      if (!bajada) { bajada = baja(url, llega); }
      else if (bajada.fin) { setTimeout(function () { llega(bajada.buf); }, 0); }
      else { bajada.cb = llega; }
      return yo;
    }
    return { abre: abre, precarga: precarga };
  })();

  /* ---------- montaje ---------- */
  function monta() {
    if (!document.getElementById('nube-css')) {
      var s = document.createElement('style'); s.id = 'nube-css'; s.textContent = CSS; document.head.appendChild(s);
    }
    caja = document.createElement('div'); caja.id = 'nube';
    api.root.appendChild(caja);
  }
  function paraAnimado() {
    if (!foto.anim) { return; }
    foto.anim.para(); foto.anim = null;
    var c = caja && $('.nb-visor canvas'); if (c) { c.parentNode.removeChild(c); }
  }
  function limpiaTimers() {
    paraAnimado(); Animado.precarga(null);
    if (foto.timer) { clearTimeout(foto.timer); foto.timer = null; }
    if (foto.info) { clearTimeout(foto.info); foto.info = null; }
    if (vid.guarda) { clearInterval(vid.guarda); vid.guarda = null; }
    if (vid.barra) { clearTimeout(vid.barra); vid.barra = null; }
    if (vid.sig) { clearInterval(vid.sig.t); vid.sig = null; }
  }
  function cierra() {
    paraVideo();
    limpiaTimers();
    activo = false; pantalla = null;
    document.removeEventListener('keydown', tecla, true);
    if (caja && caja.parentNode) { caja.parentNode.removeChild(caja); }
    caja = null;
    if (api && api.alCerrar) { api.alCerrar(); }
  }
  function bloquea() { desbloqueado = false; }

  /* ---------- PIN ---------- */
  var TECLAS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', '✓'];
  function pantallaPin(modo, msg, err) {
    pantalla = 'pin'; pin.modo = modo; pin.txt = ''; pin.foco = 4;
    var h = '<div class="nb-pin"><h2>' + esc(modo === 'crea' ? t('crea') : modo === 'repite' ? t('repite') : t('entra')) + '</h2>' +
      '<p class="' + (err ? 'err' : '') + '">' + esc(msg || (modo === 'crea' ? t('crea2') : '')) + '</p>' +
      '<div class="nb-pts"></div><div class="nb-tec">';
    for (var i = 0; i < TECLAS.length; i++) { h += '<div data-i="' + i + '">' + TECLAS[i] + '</div>'; }
    caja.innerHTML = h + '</div></div><div class="nb-pie">' + esc(t('titulo')) + ' · unfantasmaenelsistema.com</div>';
    pintaPin();
  }
  function pintaPin() {
    var pts = '', i, ds = caja.querySelectorAll('.nb-tec div');
    for (i = 0; i < pin.txt.length; i++) { pts += '●'; }
    $('.nb-pts').innerHTML = pts || '&nbsp;';
    for (i = 0; i < ds.length; i++) { ds[i].className = i === pin.foco ? 'foco' : ''; }
  }
  function pinMsg(m, err) { var p = $('.nb-pin p'); p.innerHTML = esc(m); p.className = err ? 'err' : ''; }
  function pinPulsa(k) {
    if (pin.hasta > ahoraMs()) { pinMsg(t('espera') + Math.ceil((pin.hasta - ahoraMs()) / 1000) + t('seg'), true); return; }
    if (k === '⌫') { pin.txt = pin.txt.slice(0, -1); pintaPin(); return; }
    if (k === '✓') { pinListo(); return; }
    if (pin.txt.length < 6) { pin.txt += k; pintaPin(); }
    if (pin.txt.length === 6) { pinListo(); }
  }
  function pinListo() {
    if (pin.txt.length < 4) { pinMsg(t('corto'), true); return; }
    if (pin.modo === 'crea') { pin.primero = pin.txt; pantallaPin('repite'); return; }
    if (pin.modo === 'repite') {
      if (pin.txt !== pin.primero) { pin.primero = ''; pantallaPin('crea', t('noCoinciden'), true); return; }
      var sal = lee('gh_nube_sal');
      if (!sal) { sal = String(Math.random()).slice(2) + ahoraMs(); guarda('gh_nube_sal', sal); }
      guarda('gh_nube_pin', sha256(sal + ':' + pin.txt));
      pin.primero = ''; log('PIN creado');
      desbloqueado = true; abreCarpeta(ex.ruta.length ? ex.ruta : []);
      return;
    }
    if (sha256(lee('gh_nube_sal') + ':' + pin.txt) === lee('gh_nube_pin')) {
      pin.fallos = 0; desbloqueado = true; ultimoToque = ahoraMs();
      if (pin.cambio) { pin.cambio = false; pantallaPin('crea'); desbloqueado = false; return; }
      abreCarpeta(ex.ruta);
    } else {
      pin.fallos++; pin.txt = ''; pintaPin();
      if (pin.fallos >= 5) { pin.fallos = 0; pin.hasta = ahoraMs() + 30000; pinMsg(t('espera') + '30' + t('seg'), true); }
      else { pinMsg(t('mal'), true); }
    }
  }
  function teclaPin(k) {
    var f = pin.foco;
    if ((k >= 48 && k <= 57) || (k >= 96 && k <= 105)) {      // cifras del mando: el foco salta a ✓ para que OK confirme
      pin.foco = 11; pinPulsa(String(k >= 96 ? k - 96 : k - 48)); if (pantalla === 'pin') { pintaPin(); } return true;
    }
    if (k === 37) { if (f % 3 > 0) { pin.foco--; } }
    else if (k === 39) { if (f % 3 < 2) { pin.foco++; } }
    else if (k === 38) { if (f >= 3) { pin.foco -= 3; } }
    else if (k === 40) { if (f < 9) { pin.foco += 3; } }
    else if (k === 13) { pinPulsa(TECLAS[f]); return true; }
    else if (k === 8 && pin.txt) { pinPulsa('⌫'); return true; }
    else if (k === 461 || k === 27 || k === 8) { cierra(); return true; }
    else { return false; }
    pintaPin(); return true;
  }

  /* ---------- explorador ---------- */
  var COLS = 6, ANCHO = 270, ALTO = 226, HUECO = 28;
  var REJILLA = { normal: [6, 270, 226, 28], cartel: [8, 200, 372, 24] };
  function ponRejilla(modo) { var r = REJILLA[modo]; COLS = r[0]; ANCHO = r[1]; ALTO = r[2]; HUECO = r[3]; }

  /* ---------- carátulas ---------- */
  var carat = null, caratHora = 0, caratPidiendo = false;
  function clave(ruta, it) {
    var p = [], i;
    for (i = 0; i < ruta.length; i++) { p.push(ruta[i].nombre); }
    p.push(it.nombre);
    return p.join('/');
  }
  function caratulaDe(ruta, it) {
    if (!carat || (it.tipo !== 'video' && it.tipo !== 'carpeta')) { return null; }
    var c = carat[clave(ruta, it)];
    return c && c.p ? c : null;
  }
  // Carga (o refresca cada 10 min) el índice. Al llegar, repinta la carpeta abierta.
  function cargaCaratulas() {
    if (caratPidiendo || (carat && ahoraMs() - caratHora < 600000)) { return; }
    var fin = function (txt) {
      caratPidiendo = false;
      try { carat = JSON.parse(txt); caratHora = ahoraMs(); } catch (e) { return; }
      if (pantalla === 'lista' && !ex.error) { abreCarpeta(ex.ruta); }
    };
    var prueba = /[?&]caratulas=([^&]+)/.exec(location.search);
    caratPidiendo = true;
    if (prueba) {
      var x = new XMLHttpRequest(); x.open('GET', decodeURIComponent(prueba[1]), true);
      x.onload = function () { fin(x.responseText); }; x.onerror = function () { caratPidiendo = false; }; x.send();
    } else if (window.PalmServiceBridge) {
      api.luna('luna://org.webosbrew.hbchannel.service/exec', { command: 'cat ' + FICH_CARATULAS }, function (r) {
        if (r && r.stdoutString) { fin(r.stdoutString); } else { caratPidiendo = false; }
      });
    } else { caratPidiendo = false; }
  }
  /* ---------- miniaturas de Drive ---------- */
  // tools/miniaturas.js (en la tele) da {nombre: enlace} de la carpeta; solo se cargan las filas a la vista
  var minis = null;
  function pideMinis(ruta) {
    minis = null;
    var p = [], i;
    for (i = 0; i < ruta.length; i++) { p.push(ruta[i].nombre); }
    var fin = function (txt) {
      if (pantalla !== 'lista' || ex.ruta !== ruta) { return; }
      try { minis = JSON.parse(txt); } catch (e) { return; }
      if (minis._error) { log('miniaturas: ' + minis._error); minis = null; return; }
      ponMinis();
    };
    var prueba = /[?&]miniaturas=([^&]+)/.exec(location.search);
    if (prueba) {
      var x = new XMLHttpRequest(); x.open('GET', decodeURIComponent(prueba[1]), true);
      x.onload = function () { fin(x.responseText); }; x.send();
    } else if (window.PalmServiceBridge) {
      api.luna('luna://org.webosbrew.hbchannel.service/exec',
        { command: "node /media/ghost/miniaturas.js '" + p.join('/').replace(/'/g, "'\\''") + "'" },
        function (r) { if (r && r.stdoutString) { fin(r.stdoutString); } });
    }
  }
  function ponMinis() {
    var els = caja.querySelectorAll('.nb-item'), i, it, url, hueco, svg;
    for (i = 0; i < els.length; i++) {
      it = ex.items[i];
      if (!it || (it.tipo !== 'foto' && it.tipo !== 'video') || !(url = minis[it.nombre])) { continue; }
      hueco = ex.cartel ? els[i].querySelector('.nb-sinimg') : els[i];
      if (!hueco) { continue; }                                         // ya tiene carátula de TMDB
      svg = hueco.querySelector('svg');
      var img = document.createElement('img');
      img.className = 'nb-min'; img.alt = '';
      img.onerror = (function (im, sv) { return function () { if (im.parentNode) { im.parentNode.removeChild(im); } if (sv) { sv.style.display = ''; } }; })(img, svg);
      if (svg) { svg.style.display = 'none'; hueco.insertBefore(img, svg); } else { hueco.insertBefore(img, hueco.firstChild); }
      els[i].__min = url; els[i].__img = img;
    }
    minisVisibles();
  }
  function minisVisibles() {
    if (!minis) { return; }
    var grid = $('.nb-grid'); if (!grid) { return; }
    var alto = ALTO + HUECO, primera = Math.floor(grid.scrollTop / alto), caben = Math.ceil(grid.clientHeight / alto);
    var els = caja.querySelectorAll('.nb-item'), i, fila, e;
    for (i = 0; i < els.length; i++) {
      e = els[i]; if (!e.__img) { continue; }
      fila = Math.floor(i / COLS);
      if (fila >= primera - 1 && fila <= primera + caben) { if (!e.__img.getAttribute('src')) { e.__img.src = e.__min; } }
      else if ((fila < primera - 4 || fila > primera + caben + 4) && e.__img.getAttribute('src')) { e.__img.removeAttribute('src'); }
    }
  }
  function parteDe(nombre) { var m = /\b(?:parte|part|cd|disco)[\s._-]*(\d+)/i.exec(nombre); return m ? m[1] : ''; }
  function abreCarpeta(ruta) {
    pantalla = 'lista'; ex.ruta = ruta; ultimoToque = ahoraMs();
    cargaCaratulas();
    var nombres = [t('titulo')], i;
    for (i = 0; i < ruta.length; i++) { nombres.push(ruta[i].nombre); }
    caja.innerHTML = '<div class="nb-cab"><div class="nb-tit">' + esc(ruta.length ? ruta[ruta.length - 1].nombre : t('titulo')) + '</div>' +
      '<div class="nb-ruta">' + esc(nombres.join('  ›  ')) + '</div></div><div class="nb-grid"><div class="nb-pista"></div></div>' +
      '<div class="nb-msg">' + esc(t('cargando')) + '</div><div class="nb-pie"></div>';
    var url = rutaUrl(ruta);
    pideLista(url, function (r) {
      if (pantalla !== 'lista' || ex.ruta !== ruta) { return; }
      pintaLista(r, ruta);
    }, function (e) {
      if (pantalla !== 'lista') { return; }
      $('.nb-msg').innerHTML = esc(t('errorLista') + ' (' + e + ')') + '<br><small>' + esc(t('reintenta')) + '</small>';
      ex.items = []; ex.error = true;
    });
  }
  function pintaLista(r, ruta) {
    ex.error = false;
    var items = r.items.slice(0), nf = 0, nv = 0, i;
    for (i = 0; i < items.length; i++) { if (items[i].tipo === 'foto') { nf++; } else if (items[i].tipo === 'video') { nv++; } }
    var extra = [];
    if (nf >= 2) { extra.push({ tipo: 'pase', nombre: t('pase'), meta: nf + ' ' + t('fotos') }); }
    if (nv >= 2) { extra.push({ tipo: 'todo', nombre: t('todo'), meta: nv + ' ' + t('videos') }); }
    items = extra.concat(items);
    if (!ruta.length) { items.push({ tipo: 'candado', nombre: t('cambiaPin'), meta: '' }); }
    ex.items = items; ex.otros = r.otros;
    var foco = lee('gh_nube_foco_' + rutaUrl(ruta).slice(base.length));
    ex.foco = Math.min(parseInt(foco, 10) || 0, Math.max(0, items.length - 1));
    var h = '', it, x, y, meta, cs = [], conCartel = 0, candidatos = 0;
    for (i = 0; i < items.length; i++) {
      cs.push(caratulaDe(ruta, items[i]));
      if (items[i].tipo === 'video' || items[i].tipo === 'carpeta') { candidatos++; if (cs[i]) { conCartel++; } }
    }
    ex.cartel = conCartel > 0 && conCartel >= candidatos * 0.4;      // carpeta de películas/series: rejilla de carátulas
    ponRejilla(ex.cartel ? 'cartel' : 'normal');
    for (i = 0; i < items.length; i++) {
      it = items[i]; x = (i % COLS) * (ANCHO + HUECO) + 14; y = Math.floor(i / COLS) * (ALTO + HUECO) + 14;
      if (ex.cartel) {
        var c = cs[i], parte = it.tipo === 'video' ? parteDe(it.nombre) : '';
        var nomC = c ? c.t : (it.tipo === 'carpeta' || it.meta !== undefined ? it.nombre : it.nombre.replace(/\.[^.]+$/, ''));
        var metaC = it.meta !== undefined ? it.meta : (c ? [c.a, parte ? t('parte') + ' ' + parte : ''].filter(Boolean).join(' · ') : (it.tipo === 'carpeta' ? '' : tamano(it.tam)));
        h += '<div class="nb-item cartel" data-i="' + i + '" style="left:' + x + 'px;top:' + y + 'px">' +
          (c ? '<img alt="" src="' + IMG_TMDB + c.p + '">' : '<div class="nb-sinimg">' + ICO[it.tipo] + '</div>') +
          '<div class="nb-nom">' + esc(nomC) + '</div><div class="nb-meta">' + esc(metaC) + '</div></div>';
        continue;
      }
      meta = it.meta !== undefined ? it.meta : (it.tipo === 'carpeta' ? '' : (it.nombre.split('.').pop().toUpperCase() + ' · ' + tamano(it.tam)));
      h += '<div class="nb-item" data-i="' + i + '" style="left:' + x + 'px;top:' + y + 'px">' + ICO[it.tipo] +
        '<div class="nb-nom">' + esc(it.tipo === 'carpeta' || it.meta !== undefined ? it.nombre : it.nombre.replace(/\.[^.]+$/, '')) + '</div>' +
        '<div class="nb-meta">' + esc(meta) + '</div></div>';
    }
    $('.nb-pista').innerHTML = h;
    var imgs = caja.querySelectorAll('.nb-item.cartel img');            // si una carátula no carga, icono en su lugar
    for (i = 0; i < imgs.length; i++) {
      imgs[i].onerror = function () { var d = document.createElement('div'); d.className = 'nb-sinimg'; d.innerHTML = ICO.video; this.parentNode.replaceChild(d, this); };
    }
    $('.nb-pista').style.height = (Math.ceil(items.length / COLS) * (ALTO + HUECO) + 40) + 'px';
    if (nf + nv) { pideMinis(ruta); } else { minis = null; }
    $('.nb-msg').innerHTML = items.length ? '' : esc(t('vacia'));
    $('.nb-pie').innerHTML = esc((r.otros ? r.otros + t('otros') + ' · ' : '') + 'OK abrir · Atrás volver' + (ex.cartel ? ' · ' + t('tmdb') : ''));
    marcaFoco();
  }
  function marcaFoco() {
    var els = caja.querySelectorAll('.nb-item'), i;
    for (i = 0; i < els.length; i++) { els[i].className = 'nb-item' + (ex.cartel ? ' cartel' : '') + (i === ex.foco ? ' foco' : ''); }
    var grid = $('.nb-grid'), fila = Math.floor(ex.foco / COLS), alto = ALTO + HUECO, caben = Math.floor(grid.clientHeight / alto);
    var primera = Math.round(grid.scrollTop / alto);
    if (fila < primera) { primera = fila; } else if (fila >= primera + caben) { primera = fila - caben + 1; }
    grid.scrollTop = primera * alto;
    minisVisibles();
    guarda('gh_nube_foco_' + rutaUrl(ex.ruta).slice(base.length), String(ex.foco));
  }
  function abreItem(it) {
    if (!it) { return; }
    var i, lista = [];
    if (it.tipo === 'carpeta') { abreCarpeta(ex.ruta.concat([{ url: it.url, nombre: it.nombre }])); return; }
    if (it.tipo === 'candado') { pin.cambio = true; desbloqueado = false; pantallaPin('entra'); return; }
    if (it.tipo === 'foto' || it.tipo === 'pase') {
      for (i = 0; i < ex.items.length; i++) { if (ex.items[i].tipo === 'foto') { lista.push(ex.items[i]); } }
      abreFoto(lista, it.tipo === 'pase' ? 0 : lista.indexOf(it), it.tipo === 'pase');
      return;
    }
    if (it.tipo === 'video' || it.tipo === 'todo') {
      for (i = 0; i < ex.items.length; i++) { if (ex.items[i].tipo === 'video') { lista.push(ex.items[i]); } }
      abreVideo(lista, it.tipo === 'todo' ? 0 : lista.indexOf(it), it.tipo === 'todo');
    }
  }
  function teclaLista(k) {
    var n = ex.items.length, f = ex.foco;
    if (ex.error && k === 13) { cacheListas = {}; abreCarpeta(ex.ruta); return true; }
    if (k === 37) { if (f % COLS > 0) { ex.foco--; } }
    else if (k === 39) { if (f % COLS < COLS - 1 && f < n - 1) { ex.foco++; } }
    else if (k === 38) { if (f >= COLS) { ex.foco -= COLS; } }
    else if (k === 40) { if (f + COLS < n) { ex.foco += COLS; } else if (Math.floor(f / COLS) < Math.floor((n - 1) / COLS)) { ex.foco = n - 1; } }
    else if (k === 33) { ex.foco = Math.max(0, f - COLS * 3); }
    else if (k === 34) { ex.foco = Math.min(n - 1, f + COLS * 3); }
    else if (k === 13) { abreItem(ex.items[f]); return true; }
    else if (k === 461 || k === 27 || k === 8) {
      if (ex.ruta.length) { abreCarpeta(ex.ruta.slice(0, -1)); } else { cierra(); }
      return true;
    } else { return false; }
    if (n) { marcaFoco(); }
    return true;
  }

  /* ---------- visor de fotos ---------- */
  function abreFoto(lista, i, pase) {
    pantalla = 'foto'; foto.lista = lista; foto.i = Math.max(0, i); foto.pase = !!pase;
    caja.innerHTML = '<div class="nb-visor"><img alt=""><div class="nb-info oculto"></div></div>';
    muestraFoto(!foto.pase);
  }
  /* conInfo: mostrar nombre y controles (al moverse con el mando). En el pase automático, solo la imagen. */
  function muestraFoto(conInfo) {
    var it = foto.lista[foto.i], img = $('.nb-visor img'), url = rutaUrl(ex.ruta) + it.url, mi = foto.i;
    if (foto.timer) { clearTimeout(foto.timer); foto.timer = null; }
    img.className = 'oculto';
    paraAnimado();
    if (esAnimable(it)) {
      foto.anim = Animado.abre(url, function (lienzo) {
        $('.nb-visor').insertBefore(lienzo, $('.nb-info')); img.removeAttribute('src');
        fotoVista();
      }, function (buf) {                        // no es animado (o no se puede): como cualquier foto, sin bajarla otra vez
        foto.anim = null;
        ponFoto(buf ? URL.createObjectURL(new Blob([buf], { type: /\.gif$/i.test(it.nombre) ? 'image/gif' : 'image/webp' })) : url, !!buf);
      });
    } else { ponFoto(url); }
    if (conInfo) { infoFoto(); } else { $('.nb-info').className = 'nb-info oculto'; }

    function fotoVista() {
      precarga();
      if (foto.pase) { foto.timer = setTimeout(function () { pasaFoto(1, true); }, SEG_PASE * 1000); }
    }
    function ponFoto(url, propia) {
      orientacion(url, function (o) {
        if (pantalla !== 'foto' || mi !== foto.i) { return; }
        var nueva = new Image();
        nueva.onload = function () {
          if (pantalla !== 'foto' || mi !== foto.i) { return; }
          img.src = url;
          img.className = o === 6 ? 'r90' : o === 3 ? 'r180' : o === 8 ? 'r270' : '';
          if (propia) { img.onload = function () { img.onload = null; URL.revokeObjectURL(url); }; }
          fotoVista();
        };
        nueva.onerror = function () {
          if (pantalla !== 'foto' || mi !== foto.i) { return; }
          if (!foto.pase) { infoFoto(t('noFoto')); }
          if (foto.pase) { foto.timer = setTimeout(function () { pasaFoto(1, true); }, 2000); }
        };
        nueva.src = url;
      });
    }
  }
  function esAnimable(it) { return /\.(gif|webp)$/i.test(it.nombre) && it.tam >= MIN_ANIMADO && it.tam <= MAX_ANIMADO; }
  function precarga() {
    var sig = foto.lista[(foto.i + 1) % foto.lista.length];
    if (sig && foto.lista.length > 1 && /\.(gif|webp)$/i.test(sig.nombre) && sig.tam >= MIN_ANIMADO) {
      if (sig.tam <= MAX_PRECARGA) { Animado.precarga(rutaUrl(ex.ruta) + sig.url); }
      return;
    }
    if (sig && foto.lista.length > 1) { var p = new Image(); p.src = rutaUrl(ex.ruta) + sig.url; }
  }
  function infoFoto(aviso) {
    var it = foto.lista[foto.i], info = $('.nb-info');
    info.innerHTML = '<b>' + esc(it.nombre) + '</b> · ' + (foto.i + 1) + ' / ' + foto.lista.length +
      (foto.pase ? ' · ▶ ' + esc(t('paseOn')) : '') + (aviso ? ' · ' + esc(aviso) : '') + '<div class="ay">' + esc(t('ayudaFoto')) + '</div>';
    info.className = 'nb-info';
    if (foto.info) { clearTimeout(foto.info); }
    foto.info = setTimeout(function () { if (pantalla === 'foto') { info.className = 'nb-info oculto'; } }, 3500);
  }
  function pasaFoto(d, auto) {
    var n = foto.lista.length;
    foto.i = (foto.i + d + n) % n;
    if (!auto) { ultimoToque = ahoraMs(); }
    muestraFoto(!auto);
  }
  function teclaFoto(k) {
    if (k === 37) { pasaFoto(-1); }
    else if (k === 39) { pasaFoto(1); }
    else if (k === 13 || k === 415 || k === 19) {
      foto.pase = !foto.pase;
      if (foto.timer) { clearTimeout(foto.timer); foto.timer = null; }
      if (foto.pase) { foto.timer = setTimeout(function () { pasaFoto(1, true); }, SEG_PASE * 1000); }
      infoFoto(foto.pase ? '' : t('paseOff'));
    }
    else if (k === 38 || k === 40) { infoFoto(); }
    else if (k === 461 || k === 27 || k === 8 || k === 413) {
      var it = foto.lista[foto.i];
      limpiaTimers();
      var idx = ex.items.indexOf(it);
      if (idx >= 0) { guarda('gh_nube_foco_' + rutaUrl(ex.ruta).slice(base.length), String(idx)); }
      abreCarpeta(ex.ruta);
    } else { return false; }
    return true;
  }

  /* ---------- reproductor de vídeo ---------- */
  function fmt(s) {
    s = Math.max(0, Math.floor(s || 0));
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    return (h ? h + ':' + (m < 10 ? '0' : '') : '') + m + ':' + (x < 10 ? '0' : '') + x;
  }
  function posiciones() { try { return JSON.parse(lee('gh_nube_pos') || '{}') || {}; } catch (e) { return {}; } }
  function guardaPos(clave, seg) {
    var p = posiciones(), k, claves = [];
    if (seg === null) { delete p[clave]; } else { p[clave] = { s: Math.floor(seg), t: ahoraMs() }; }
    for (k in p) { if (p.hasOwnProperty(k)) { claves.push(k); } }
    if (claves.length > 60) {
      claves.sort(function (a, b) { return p[a].t - p[b].t; });
      for (k = 0; k < claves.length - 60; k++) { delete p[claves[k]]; }
    }
    guarda('gh_nube_pos', JSON.stringify(p));
  }
  function claveVideo(it) { return rutaUrl(ex.ruta).slice(base.length) + it.url; }
  function abreVideo(lista, i, todo) {
    pantalla = 'video'; vid.todo = !!todo; vid.lista = lista; vid.i = Math.max(0, i);
    caja.innerHTML = '<div class="nb-visor"><video></video><div class="nb-info oculto"></div></div>';
    vid.el = $('video');
    var v = vid.el;
    v.addEventListener('timeupdate', pintaBarra);
    /* nombre, barra y controles solo cuando se pulsa el mando (como en el pase de fotos) */
    v.addEventListener('ended', finVideo);
    /* los cortos se repiten hasta pulsar una flecha o Atrás; en «Ver todos los vídeos» se pasa al siguiente */
    v.addEventListener('loadedmetadata', function () { v.loop = !vid.todo && v.duration > 0 && v.duration <= SEG_BUCLE; });
    v.addEventListener('error', function () {
      if (pantalla !== 'video') { return; }
      log('vídeo error ' + (v.error ? v.error.code : '?') + ' ' + vid.lista[vid.i].nombre);
      centro('<div>' + esc(t('noVideo')) + '</div><small>' + esc(vid.lista[vid.i].nombre) + '</small><small>' + esc(t('okSig')) + '</small>');
      vid.pregunta = { tipo: 'error' };
    });
    cargaVideo(true);
  }
  function cargaVideo(preguntar) {
    var it = vid.lista[vid.i], v = vid.el, guardada = posiciones()[claveVideo(it)];
    quitaCentro(); vid.pregunta = null;
    v.loop = false;
    v.src = rutaUrl(ex.ruta) + it.url;
    if (vid.guarda) { clearInterval(vid.guarda); }
    vid.guarda = setInterval(function () {
      if (v.currentTime > 30 && v.duration && v.currentTime < v.duration - 120) { guardaPos(claveVideo(it), v.currentTime); }
    }, 15000);
    log('vídeo ' + it.nombre);
    if (preguntar && guardada && guardada.s > 60) {
      vid.pregunta = { tipo: 'continuar', seg: guardada.s, foco: 0 };
      pintaPregunta();
    } else {
      reproduce(v);
    }
    var info = $('.nb-info'); if (info) { info.className = 'nb-info oculto'; }
  }
  function pintaPregunta() {
    var q = vid.pregunta;
    centro('<div>' + esc(vid.lista[vid.i].nombre) + '</div>' +
      '<span class="op' + (q.foco === 0 ? ' foco' : '') + '">' + esc(t('continuar') + fmt(q.seg)) + '</span>' +
      '<span class="op' + (q.foco === 1 ? ' foco' : '') + '">' + esc(t('principio')) + '</span>');
  }
  function centro(html) {
    var c = $('.nb-centro');
    if (!c) { c = document.createElement('div'); c.className = 'nb-centro'; $('.nb-visor').appendChild(c); }
    c.innerHTML = html;
  }
  function quitaCentro() { var c = $('.nb-centro'); if (c) { c.parentNode.removeChild(c); } }
  function infoVideo(aviso) {
    if (pantalla !== 'video') { return; }
    var it = vid.lista[vid.i], v = vid.el, info = $('.nb-info');
    info.innerHTML = '<b>' + esc(it.nombre.replace(/\.[^.]+$/, '')) + '</b>' + (vid.lista.length > 1 ? ' · ' + (vid.i + 1) + ' / ' + vid.lista.length : '') +
      (v.paused && !aviso ? ' · ❚❚' : '') + (aviso ? ' · ' + esc(aviso) : '') +
      '<div class="nb-barra"><i></i></div><span class="tp"></span><div class="ay">' + esc(t(v.loop ? 'ayudaBucle' : 'ayudaVideo')) + '</div>';
    info.className = 'nb-info';
    pintaBarra();
    if (vid.barra) { clearTimeout(vid.barra); }
    vid.barra = setTimeout(function () { if (pantalla === 'video' && !vid.el.paused) { info.className = 'nb-info oculto'; } }, 4000);
  }
  function pintaBarra() {
    if (pantalla !== 'video') { return; }
    var v = vid.el, i = $('.nb-barra i'), tp = $('.nb-info .tp');
    if (!i) { return; }
    i.style.width = (v.duration ? Math.min(100, 100 * v.currentTime / v.duration) : 0) + '%';
    if (tp) { tp.innerHTML = fmt(v.currentTime) + ' / ' + (v.duration ? fmt(v.duration) : '--:--'); }
  }
  function salta(seg) {
    var v = vid.el;
    if (!v.duration) { return; }
    v.currentTime = Math.max(0, Math.min(v.duration - 1, v.currentTime + seg));
    infoVideo();
  }
  function finVideo() {
    if (pantalla !== 'video') { return; }
    guardaPos(claveVideo(vid.lista[vid.i]), null);
    siguienteVideo(); // sin aviso: pasa directamente al siguiente (o vuelve a la carpeta si era el último)
  }
  function otroVideo(d) { var n = vid.lista.length; if (n > 1) { vid.i = (vid.i + d + n) % n; cargaVideo(true); } else { infoVideo(); } }
  function siguienteVideo() {
    if (vid.sig) { clearInterval(vid.sig.t); vid.sig = null; }
    if (vid.i + 1 >= vid.lista.length) { volverDeVideo(); return; }
    vid.i++; cargaVideo(true);
  }
  function paraVideo() {
    if (vid.el) {
      var v = vid.el, it = vid.lista[vid.i];
      if (it && v.currentTime > 30 && v.duration && v.currentTime < v.duration - 120) { guardaPos(claveVideo(it), v.currentTime); }
      try { v.pause(); v.removeAttribute('src'); v.load(); } catch (e) {}
      vid.el = null;
    }
  }
  function volverDeVideo() {
    var it = vid.lista[vid.i];
    paraVideo(); limpiaTimers();
    var idx = ex.items.indexOf(it);
    if (idx >= 0) { guarda('gh_nube_foco_' + rutaUrl(ex.ruta).slice(base.length), String(idx)); }
    abreCarpeta(ex.ruta);
  }
  function teclaVideo(k) {
    var v = vid.el, q = vid.pregunta;
    if (vid.sig) {
      if (k === 13) { siguienteVideo(); return true; }
      if (k === 461 || k === 27 || k === 8 || k === 413) { volverDeVideo(); return true; }
      return true;
    }
    if (q && q.tipo === 'continuar') {
      if (k === 37 || k === 39) { q.foco = 1 - q.foco; pintaPregunta(); return true; }
      if (k === 13) {
        var desde = q.foco === 0 ? q.seg : 0;
        quitaCentro(); vid.pregunta = null;
        if (desde) {
          var fija = function () { v.removeEventListener('loadedmetadata', fija); v.currentTime = desde; };
          if (v.readyState >= 1) { v.currentTime = desde; } else { v.addEventListener('loadedmetadata', fija); }
        }
        reproduce(v); infoVideo();
        return true;
      }
      if (k === 461 || k === 27 || k === 8 || k === 413) { volverDeVideo(); return true; }
      return true;
    }
    if (q && q.tipo === 'error') {
      if (k === 13) { siguienteVideo(); return true; }
      if (k === 461 || k === 27 || k === 8 || k === 413) { volverDeVideo(); return true; }
      return true;
    }
    if (k === 13 || k === 415 || k === 19 || k === 32) {
      if (k === 415) { reproduce(v); } else if (k === 19) { v.pause(); } else if (v.paused) { reproduce(v); } else { v.pause(); }
      infoVideo();
    }
    else if (v.loop && (k === 37 || k === 412)) { otroVideo(-1); }
    else if (v.loop && (k === 39 || k === 417)) { otroVideo(1); }
    else if (v.loop && (k === 38 || k === 40)) { infoVideo(); }
    else if (k === 37 || k === 412) { salta(-10); }
    else if (k === 39 || k === 417) { salta(30); }
    else if (k === 38) { salta(300); }
    else if (k === 40) { salta(-300); }
    else if (k === 461 || k === 27 || k === 8 || k === 413) { volverDeVideo(); }
    else { infoVideo(); return false; }
    return true;
  }

  /* ---------- teclado ---------- */
  function tecla(e) {
    if (!activo) { return; }
    var k = e.keyCode, usada = false;
    if ((pantalla === 'lista' || pantalla === 'foto') && !desbloqueado) { pantallaPin('entra'); usada = true; }
    else if (pantalla === 'lista' && ahoraMs() - ultimoToque > MIN_BLOQUEO * 60000) { bloquea(); pantallaPin('entra'); usada = true; }
    else {
      ultimoToque = ahoraMs();
      if (pantalla === 'pin') { usada = teclaPin(k); }
      else if (pantalla === 'lista') { usada = teclaLista(k); }
      else if (pantalla === 'foto') { usada = teclaFoto(k); }
      else if (pantalla === 'video') { usada = teclaVideo(k); }
      else if (pantalla === 'error') {
        if (k === 13) { arranque(); usada = true; }
        else if (k === 461 || k === 27 || k === 8) { cierra(); usada = true; }
      }
    }
    if (usada || k === 461 || k === 8) { e.preventDefault(); e.stopPropagation(); }
  }
  function raton(e) {
    if (!activo) { return; }
    var n = e.target;
    while (n && n !== caja && !(n.getAttribute && n.getAttribute('data-i') !== null)) { n = n.parentNode; }
    if (!n || n === caja) { return; }
    var i = parseInt(n.getAttribute('data-i'), 10);
    ultimoToque = ahoraMs();
    if (pantalla === 'lista') { ex.foco = i; marcaFoco(); abreItem(ex.items[i]); }
    else if (pantalla === 'pin') { pin.foco = i; pintaPin(); pinPulsa(TECLAS[i]); }
  }

  /* ---------- arranque ---------- */
  function errorServicio(detalle) {
    pantalla = 'error';
    caja.innerHTML = '<div class="nb-cab"><div class="nb-tit">' + esc(t('titulo')) + '</div></div><div class="nb-msg">' +
      esc(t('sinServicio') + (detalle || '')) + '<br><small>' + esc(t('reintenta')) + '</small></div>';
  }
  function trasBase() {
    if (!lee('gh_nube_pin')) { pantallaPin('crea'); }
    else if (!desbloqueado) { pantallaPin('entra'); }
    else { abreCarpeta(ex.ruta); }
  }
  function arranque() {
    caja.innerHTML = '<div class="nb-msg">' + esc(t('cargando')) + '</div>';
    if (base) { trasBase(); return; }
    var prueba = /[?&]nube=([^&]+)/.exec(location.search);
    if (prueba) { base = decodeURIComponent(prueba[1]); trasBase(); return; }
    if (!window.PalmServiceBridge) { errorServicio(t('soloTV')); return; }
    api.luna('luna://org.webosbrew.hbchannel.service/exec', { command: 'cat ' + FICH_SECRETO }, function (r) {
      var s = (r && r.stdoutString || '').replace(/\s+/g, '');
      if (!/^[0-9a-f]{32,}$/.test(s)) { errorServicio(r && (r.errorText || r.stderrString) || ''); return; }
      base = 'http://127.0.0.1:' + PUERTO + '/' + s + '/';
      trasBase();
    });
  }

  window.GhostNube = {
    abre: function (opciones) {
      api = opciones; lang = opciones.lang || 'es';
      if (activo) { return; }
      activo = true;
      monta();
      document.addEventListener('keydown', tecla, true);
      caja.addEventListener('click', raton);
      arranque();
    },
    activo: function () { return activo; },
    oculta: function () {             // la app pasa a segundo plano (Home, otra app): para y bloquea
      if (!activo) { return; }
      paraVideo(); limpiaTimers(); foto.pase = false;
      bloquea();
      if (base && lee('gh_nube_pin') && pantalla !== 'error') { pantallaPin('entra'); }
    },
    sha256: sha256
  };
})();
