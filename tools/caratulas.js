/* GhostHome · caratulas.js — corre en la tele (node 0.12, ES5) desde init.d/85_caratulas.
 * Recorre MULTIMEDIA de tu Drive (rclone, solo lectura) y busca en TMDB la carátula de cada
 * película, serie, saga o filmografía. Guarda un índice pequeño (ruta → id, título, año, carátula):
 * las imágenes NO se descargan, la tele las pide a image.tmdb.org al mostrarlas.
 * Solo consulta lo nuevo: lo ya encontrado no se repite; lo no encontrado se reintenta a los 30 días.
 * El token de TMDB vive solo en la tele (/home/root/.config/ghosthome/tmdb.token, permisos 600).
 * Un Fantasma en el Sistema · https://unfantasmaenelsistema.com
 */
'use strict';
var fs = require('fs'), https = require('https'), cp = require('child_process');

var DIR = '/home/root/.config/ghosthome';
var RCLONE = '/media/ghost/rclone', CONF = '/home/root/.config/rclone/rclone.conf';
var RAIZ = process.argv[2] || 'MULTIMEDIA';
var INDICE = DIR + '/caratulas.json', FIJAS = DIR + '/caratulas_fijas.json';
var REINTENTO_MS = 30 * 24 * 3600 * 1000;
var VERSION = 3;                                                   // si mejora la búsqueda, se sube y se repasa todo lo no corregido a mano
var VIDEO = /\.(mp4|m4v|mkv|avi|mov|mpe?g|wmv|flv|webm|ts|m2ts|rmvb|rm|3gp|vob|divx|xvid|ogv)$/i;

function log(m) { console.log(new Date().toISOString().slice(0, 19) + ' ' + m); }
function lee(f, def) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return def; } }
function guarda(f, o) { fs.writeFileSync(f + '.tmp', JSON.stringify(o)); fs.renameSync(f + '.tmp', f); }

var TOKEN = fs.readFileSync(DIR + '/tmdb.token', 'utf8').replace(/\s+/g, '');

// ---------- qué hay que buscar y cómo ----------
// Devuelve [{ruta, tipo, nombre}] con tipo m (película), t (serie), c (colección/saga), p (persona), q (película o serie)
function tareas(lista) {
  var out = [];
  lista.forEach(function (e) {
    var partes = e.Path.split('/'), cat = (partes[0] || '').toUpperCase(), prof = partes.length;
    var ruta = RAIZ + '/' + e.Path;
    if (/CONCIERTO/.test(cat)) { return; }
    if (e.IsDir) {
      if (prof !== 2) { return; }                                     // solo la carpeta hija de la categoría
      if (/SERIE/.test(cat)) { out.push({ ruta: ruta, tipo: 't', nombre: e.Name }); }
      else if (/SAGA/.test(cat)) { out.push({ ruta: ruta, tipo: 'c', nombre: e.Name }); }
      else if (/FILMOGRAF/.test(cat)) { out.push({ ruta: ruta, tipo: 'p', nombre: e.Name }); }
      else { out.push({ ruta: ruta, tipo: 'q', nombre: e.Name }); }
      return;
    }
    if (!VIDEO.test(e.Name)) { return; }
    if (/SERIE/.test(cat)) { return; }                                // capítulos: usan la carátula de su serie
    if (prof > 3) { return; }
    if (/\b\d{1,2}x\d{2}\b|\bS\d{1,2}E\d{1,3}\b/i.test(e.Name)) { return; }  // capítulo suelto: vale la carátula de su carpeta
    out.push({ ruta: ruta, tipo: 'm', nombre: e.Name, carpeta: prof === 3 ? partes[1] : '' });
  });
  return out;
}

// ---------- limpiar el nombre del fichero ----------
var BASURA = /\b(720p|1080p|2160p|4k|hd|sd|x264|x265|h264|hevc|aac|ac3|dvdrip|brrip|bdrip|webrip|web-dl|hdtv|xvid|divx|dual|vose?|v\s?ext|castellano|espa[ñn]ol|latino|subtitulad[oa]s?|subs?|sin censura|completa?|remastered|extended|version extendida|ed\s+coleccionista|nueva edicion)\b/gi;
function pule(s) {
  return s.replace(/([a-záéíóúñ])([A-Z])/g, '$1 $2').replace(/([a-zA-Z]{3,})(\d)/g, '$1 $2').replace(/(\d)-(\d)/g, '$1 $2')
    .replace(/[\[(][^\])]*[\])]?/g, ' ')                        // (Dual-Esp-Ing) [SiRaDuDe] (1984) …
    .replace(/[._]+/g, ' ')
    .replace(/\b(?:19[2-9]|20[0-4])\d\b/g, ' ')
    .replace(/\b(parte|part|cd|disco|dvd)\s*\d+\b/gi, ' ')
    .replace(BASURA, ' ')
    .replace(/\bde el\b/gi, 'del').replace(/\ba el\b/gi, 'al')
    .replace(/\s+/g, ' ').replace(/^[\s,.;:-]+|[\s,.;:-]+$/g, '').replace(/\s+,/g, ',');
}
// Devuelve el título entero y los trozos que pueden ser el título de verdad
// («Los Hermanos Marx - Una noche en la ópera», «LA POSADA DE JAMAICA. Alfred Hitchcock», «39 Escalones (1935).Hitchcock»)
function limpia(nombre) {
  var s = nombre.replace(VIDEO, '').replace(/^\s*\d{1,3}\s*[-.)]\s*(?=\D)/, '');   // «10. La mujer perfecta»
  var anyo = null, m = s.match(/(?:^|[\s.(\[_,-])((?:19[2-9]|20[0-4])\d)(?=$|[\s.)\]_,-])/);
  if (m) { anyo = m[1]; }
  var titulo = pule(s), trozos = [];
  s.split(/\s+-\s+|\.\s+|,\s+|\)\s*\.|\(\s*(?:19|20)\d\d\s*\)|\s(?:19[2-9]|20[0-4])\d(?:\s|$)/).forEach(function (p) {
    p = pule(p || '');
    if (p && p !== titulo && significativas(p).length && trozos.indexOf(p) < 0) { trozos.push(p); }
  });
  trozos.sort(function (a, b) { return b.length - a.length; });
  return { titulo: titulo, trozos: trozos, anyo: anyo };
}

// ---------- parecido entre lo buscado y lo encontrado ----------
var VACIAS = ' el la los las lo de del y e a al en un una unos unas the of and o u por con para que se su sus le les des du der die das and a an ';
var SIN_TILDE = { 'á': 'a', 'à': 'a', 'ä': 'a', 'â': 'a', 'é': 'e', 'è': 'e', 'ë': 'e', 'ê': 'e', 'í': 'i', 'ì': 'i', 'ï': 'i', 'î': 'i', 'ó': 'o', 'ò': 'o', 'ö': 'o', 'ô': 'o', 'ú': 'u', 'ù': 'u', 'ü': 'u', 'û': 'u', 'ñ': 'n', 'ç': 'c' };
var ROMANOS = { ii: '2', iii: '3', iv: '4', v: '5', vi: '6', vii: '7', viii: '8', ix: '9', x: '10' };
function significativas(s) {
  return (s || '').toLowerCase().replace(/[áàäâéèëêíìïîóòöôúùüûñç]/g, function (c) { return SIN_TILDE[c]; })
    .replace(/([a-z0-9])['’-]([a-z0-9])/g, '$1$2')                       // Spider-Man = Spiderman, D'Artacan = Dartacan
    .replace(/[^a-z0-9]+/g, ' ').trim().split(' ')
    .map(function (w) { return ROMANOS[w] || w; })
    .filter(function (w) { return w && VACIAS.indexOf(' ' + w + ' ') < 0; });
}
function parecido(buscado, x) {
  var a = significativas(buscado);
  if (!a.length) { return false; }
  var nombres = [x.title, x.original_title, x.name, x.original_name], i;
  for (i = 0; i < nombres.length; i++) {
    if (!nombres[i]) { continue; }
    var b = significativas(nombres[i]), enB = 0, enA = 0;
    if (!b.length) { continue; }
    a.forEach(function (w) { if (b.indexOf(w) >= 0) { enB++; } });
    b.forEach(function (w) { if (a.indexOf(w) >= 0) { enA++; } });
    if (enB / a.length >= 0.75 || (enA / b.length >= 0.75 && enB / a.length >= 0.5)) { return true; }
  }
  return false;
}

// ---------- TMDB ----------
function pide(ruta, cb) {
  var req = https.request({
    host: 'api.themoviedb.org', path: '/3' + ruta, method: 'GET',
    headers: { Authorization: 'Bearer ' + TOKEN, accept: 'application/json' }
  }, function (res) {
    var d = '';
    res.setEncoding('utf8');
    res.on('data', function (c) { d += c; });
    res.on('end', function () {
      if (res.statusCode === 429) { return setTimeout(function () { pide(ruta, cb); }, 3000); }
      if (res.statusCode !== 200) { return cb(new Error('HTTP ' + res.statusCode)); }
      try { cb(null, JSON.parse(d)); } catch (e) { cb(e); }
    });
  });
  req.on('error', cb);
  req.setTimeout(20000, function () { req.abort(); });
  req.end();
}
function q(o) { return Object.keys(o).filter(function (k) { return o[k]; }).map(function (k) { return k + '=' + encodeURIComponent(o[k]); }).join('&'); }

var BUSCA = {
  m: function (t, a) { return '/search/movie?' + q({ query: t, year: a, language: 'es-ES', include_adult: 'false' }); },
  t: function (t, a) { return '/search/tv?' + q({ query: t, first_air_date_year: a, language: 'es-ES' }); },
  c: function (t) { return '/search/collection?' + q({ query: t, language: 'es-ES' }); },
  p: function (t) { return '/search/person?' + q({ query: t, language: 'es-ES' }); },
  q: function (t) { return '/search/multi?' + q({ query: t, language: 'es-ES', include_adult: 'false' }); }
};

// Primer resultado con imagen cuyo título se parezca a lo buscado (y del año, si lo sabemos)
function resultado(tipo, r, buscado, anyo) {
  var lista = (r && r.results) || [], i, x, k, img, f;
  for (i = 0; i < Math.min(8, lista.length); i++) {
    x = lista[i];
    k = tipo === 'q' ? ({ movie: 'm', tv: 't', person: 'p', collection: 'c' }[x.media_type] || 'm') : tipo;
    img = k === 'p' ? x.profile_path : x.poster_path;
    f = x.release_date || x.first_air_date || '';
    if (!img || !parecido(buscado, x)) { continue; }
    if (anyo && f && Math.abs(parseInt(f.slice(0, 4), 10) - parseInt(anyo, 10)) > 1) { continue; }
    return { k: k, i: x.id, t: x.title || x.name || '', a: f.slice(0, 4), p: img, v: VERSION };
  }
  return null;
}

// Prueba: título entero con año, sin año, y cada trozo (el más largo antes). Sagas y personas: también como película o búsqueda general.
function busca(tarea, cb) {
  var c = limpia(tarea.nombre), intentos = [], vistos = {};
  var mete = function (tipo, txt, anyo) { var k = tipo + '|' + txt + '|' + anyo; if (txt && !vistos[k]) { vistos[k] = 1; intentos.push([tipo, txt, anyo]); } };
  var conAnyo = c.anyo && (tarea.tipo === 'm' || tarea.tipo === 't');
  var extra = [];
  if (tarea.carpeta) {                                                // «X-Men 10 Logan» en SAGAS/X-Men → «Logan»
    var fuera = significativas(tarea.carpeta), resto = c.titulo.split(' ').filter(function (w) {
      var n = significativas(w); return n.length && fuera.indexOf(n[0]) < 0;
    }).join(' ').replace(/^[\s\d,.;:-]+/, '').trim();
    if (resto && resto !== c.titulo && significativas(resto).some(function (w) { return !/^\d+$/.test(w); })) { extra.push(resto); }
  }
  var sinNum = c.titulo.replace(/\s+\d{1,2}$/, '');                 // «Spiderman 1» → «Spiderman»
  if (sinNum !== c.titulo) { extra.push(sinNum); }
  [c.titulo].concat(c.trozos, extra).forEach(function (txt) {
    if (conAnyo) { mete(tarea.tipo, txt, c.anyo); }
    mete(tarea.tipo, txt, null);
  });
  if (tarea.tipo === 'c') { mete('m', c.titulo, null); }
  if (tarea.tipo === 'p' || tarea.tipo === 'c') { mete('q', c.titulo, null); }
  (function sig(n) {
    if (n >= intentos.length) { return cb(null, null); }
    var it = intentos[n];
    setTimeout(function () {
      pide(BUSCA[it[0]](it[1], it[2]), function (err, r) {
        if (err) { return cb(err); }
        var res = resultado(it[0], r, it[1], it[2] || (tarea.tipo === 'm' ? c.anyo : null));
        if (res) { return cb(null, res); }
        sig(n + 1);
      });
    }, 260);
  })(0);
}

// Correcciones manuales: { "MULTIMEDIA/CINE/x.avi": {"k":"m","i":1234} } o null (sin carátula)
function aplicaFija(f, cb) {
  if (f === null) { return cb(null, { x: 1, fija: 1 }); }
  var ruta = { m: '/movie/', t: '/tv/', c: '/collection/', p: '/person/' }[f.k] + f.i + '?language=es-ES';
  pide(ruta, function (err, x) {
    if (err) { return cb(err); }
    var img = f.k === 'p' ? x.profile_path : x.poster_path, fe = x.release_date || x.first_air_date || '';
    cb(null, { k: f.k, i: x.id, t: x.title || x.name || '', a: fe.slice(0, 4), p: img || null, fija: 1, v: VERSION });
  });
}

// ---------- programa ----------
function main() {
  var t0 = Date.now();
  cp.execFile(RCLONE, ['lsjson', '-R', '--config', CONF, 'nube:' + RAIZ], { maxBuffer: 64 * 1024 * 1024 }, function (err, out) {
    if (err) { log('rclone falló: ' + err.message); process.exit(1); }
    var lista = JSON.parse(out), tt = tareas(lista), idx = lee(INDICE, {}), fijas = lee(FIJAS, {});
    var vivas = {}, nuevos = 0, sin = 0, errores = 0, ahora = Date.now();
    tt.forEach(function (x) { vivas[x.ruta] = 1; });
    Object.keys(idx).forEach(function (r) { if (!vivas[r]) { delete idx[r]; } });   // lo borrado de Drive sale del índice
    var pend = tt.filter(function (x) {
      var e = idx[x.ruta], f = fijas.hasOwnProperty(x.ruta);
      if (f) { return !e || !e.fija || (fijas[x.ruta] && e.i !== fijas[x.ruta].i); }
      if (e && e.fija) { return true; }                                // se quitó la corrección: volver a buscar
      return !e || (e.v || 1) < VERSION || (e.x && ahora - (e.f || 0) > REINTENTO_MS);
    });
    log(lista.length + ' entradas en Drive · ' + tt.length + ' con carátula posible · ' + pend.length + ' por buscar');
    (function sig(n) {
      if (n >= pend.length) {
        guarda(INDICE, idx);
        log('hecho en ' + Math.round((Date.now() - t0) / 1000) + ' s · nuevas ' + nuevos + ' · sin resultado ' + sin + ' · errores ' + errores);
        return;
      }
      var x = pend[n];
      var fin = function (err, r) {
        if (err) { errores++; log('error ' + x.ruta + ': ' + err.message); }
        else if (r && r.p) { idx[x.ruta] = r; nuevos++; }
        else { idx[x.ruta] = { x: 1, f: Date.now(), v: VERSION, i: r && r.i, fija: r && r.fija ? 1 : undefined }; sin++; }
        if (n % 25 === 24) { guarda(INDICE, idx); }                    // guardado parcial: si se corta, no se pierde
        sig(n + 1);
      };
      if (fijas.hasOwnProperty(x.ruta)) { aplicaFija(fijas[x.ruta], fin); } else { busca(x, fin); }
    })(0);
  });
}
main();
