/* GhostHome · miniaturas.js — corre en la tele (node 0.12, ES5); lo llama la sección Fotos y vídeos
 * por el Homebrew Channel:  node /media/ghost/miniaturas.js "Carpeta/Subcarpeta"
 * Devuelve por stdout {"nombre del fichero": "enlace de la miniatura", ...} de esa carpeta del Drive.
 * Las miniaturas las genera Google Drive (fotos y vídeos); aquí solo se pide la lista de enlaces
 * con el mismo permiso de SOLO LECTURA que ya usa rclone (su cliente y su token, en rclone.conf).
 * Los enlaces de Google caducan en unas horas: se guardan en /tmp 45 minutos.
 * Un Fantasma en el Sistema · https://unfantasmaenelsistema.com
 */
'use strict';
var fs = require('fs'), https = require('https'), crypto = require('crypto');

var CONF = '/home/root/.config/rclone/rclone.conf', REMOTO = 'nube';
var CACHE = '/tmp/miniaturas', TOKEN_TMP = CACHE + '/.token', DURA_MS = 45 * 60 * 1000;
var ruta = (process.argv[2] || '').replace(/^\/+|\/+$/g, '');

function sal(o) { process.stdout.write(JSON.stringify(o)); process.exit(0); }
function falla(m) { process.stdout.write(JSON.stringify({ _error: m })); process.exit(0); }
try { fs.mkdirSync(CACHE); fs.chmodSync(CACHE, 448); } catch (e) {}

var fichCache = CACHE + '/' + crypto.createHash('sha1').update(ruta).digest('hex') + '.json';
try { var st = fs.statSync(fichCache); if (Date.now() - st.mtime.getTime() < DURA_MS) { sal(JSON.parse(fs.readFileSync(fichCache, 'utf8'))); } } catch (e) {}

function seccion() {
  var txt = fs.readFileSync(CONF, 'utf8'), dentro = false, o = {};
  txt.split('\n').forEach(function (l) {
    var m = /^\[(.+)\]\s*$/.exec(l);
    if (m) { dentro = m[1] === REMOTO; return; }
    m = /^\s*([a-z_]+)\s*=\s*(.*)$/.exec(l);
    if (dentro && m) { o[m[1]] = m[2]; }
  });
  return o;
}

function peticion(opc, cuerpo, cb) {
  var req = https.request(opc, function (res) {
    var d = ''; res.setEncoding('utf8');
    res.on('data', function (c) { d += c; });
    res.on('end', function () { var j; try { j = JSON.parse(d); } catch (e) { j = null; } cb(res.statusCode, j); });
  });
  req.on('error', function (e) { falla('red: ' + e.message); });
  req.setTimeout(15000, function () { req.abort(); });
  if (cuerpo) { req.write(cuerpo); }
  req.end();
}

// Token de acceso: el de rclone si sigue vigente; si no, uno renovado (guardado en /tmp, nunca en rclone.conf)
function token(cb) {
  try { var t = JSON.parse(fs.readFileSync(TOKEN_TMP, 'utf8')); if (t.hasta > Date.now() + 60000) { return cb(t.access_token); } } catch (e) {}
  var c = seccion(), tk = JSON.parse(c.token || '{}');
  if (tk.access_token && Date.parse(tk.expiry) > Date.now() + 60000) { return cb(tk.access_token); }
  var cuerpo = 'client_id=' + encodeURIComponent(c.client_id) + '&client_secret=' + encodeURIComponent(c.client_secret) +
    '&refresh_token=' + encodeURIComponent(tk.refresh_token) + '&grant_type=refresh_token';
  peticion({ host: 'oauth2.googleapis.com', path: '/token', method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(cuerpo) } }, cuerpo,
    function (st, j) {
      if (st !== 200 || !j || !j.access_token) { return falla('no se pudo renovar el acceso (' + st + ')'); }
      fs.writeFileSync(TOKEN_TMP, JSON.stringify({ access_token: j.access_token, hasta: Date.now() + (j.expires_in || 3000) * 1000 }), { mode: 384 });
      cb(j.access_token);
    });
}

function api(tok, q, campos, pagina, cb) {
  var p = '/drive/v3/files?pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true&q=' + encodeURIComponent(q) +
    '&fields=' + encodeURIComponent('nextPageToken,files(' + campos + ')') + (pagina ? '&pageToken=' + encodeURIComponent(pagina) : '');
  peticion({ host: 'www.googleapis.com', path: p, method: 'GET', headers: { Authorization: 'Bearer ' + tok } }, null, function (st, j) {
    if (st !== 200 || !j) { return falla('Drive respondió ' + st); }
    cb(j);
  });
}
function esc(s) { return s.replace(/\\/g, '\\\\').replace(/'/g, "\\'"); }

// Ruta → id de carpeta, bajando nivel a nivel (cada id se guarda en /tmp)
function carpeta(tok, cb) {
  var partes = ruta ? ruta.split('/') : [], id = 'root', hecho = '', idsF = CACHE + '/ids.json', ids = {};
  try { ids = JSON.parse(fs.readFileSync(idsF, 'utf8')); } catch (e) {}
  (function sig(n) {
    if (n >= partes.length) { fs.writeFileSync(idsF, JSON.stringify(ids)); return cb(id); }
    hecho += (n ? '/' : '') + partes[n];
    if (ids[hecho]) { id = ids[hecho]; return sig(n + 1); }
    api(tok, "'" + id + "' in parents and name = '" + esc(partes[n]) + "' and mimeType = 'application/vnd.google-apps.folder' and trashed = false", 'id', null, function (j) {
      if (!j.files || !j.files.length) { return falla('carpeta no encontrada'); }
      id = ids[hecho] = j.files[0].id;
      sig(n + 1);
    });
  })(0);
}

token(function (tok) {
  carpeta(tok, function (id) {
    var out = {};
    (function pagina(pt) {
      api(tok, "'" + id + "' in parents and trashed = false and (mimeType contains 'image/' or mimeType contains 'video/')", 'name,thumbnailLink', pt, function (j) {
        (j.files || []).forEach(function (f) { if (f.thumbnailLink) { out[f.name] = f.thumbnailLink.replace(/=s\d+$/, '=s320'); } });
        if (j.nextPageToken) { return pagina(j.nextPageToken); }
        fs.writeFileSync(fichCache, JSON.stringify(out), { mode: 384 });
        sal(out);
      });
    })(null);
  });
});
