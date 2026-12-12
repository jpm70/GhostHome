#!/usr/bin/env python3
"""Empaqueta el cargador de GhostHome como IPK de webOS (sin herramientas de LG).

Uso: python tools/build_ipk.py            ->  dist/io.github.jpm70.ghosthome_<versión>_all.ipk
     python tools/build_ipk.py reloj-ipk  ->  dist/io.github.jpm70.reloj_<versión>_all.ipk
El de GhostHome incluye ipk/ y una copia de docs/ en local/ (para arrancar sin red la primera vez).
"""
import io, json, os, sys, tarfile, time, hashlib

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CARPETA = sys.argv[1] if len(sys.argv) > 1 else 'ipk'
info = json.load(open(os.path.join(RAIZ, CARPETA, 'appinfo.json'), encoding='utf-8'))
APP, VER = info['id'], info['version']
PREF = './usr/palm/applications/%s/' % APP
AHORA = int(time.time())


def tinfo(nombre, datos=None, carpeta=False):
    ti = tarfile.TarInfo(nombre)
    ti.mtime, ti.uid, ti.gid, ti.uname, ti.gname = AHORA, 0, 0, 'root', 'root'
    if carpeta:
        ti.type, ti.mode = tarfile.DIRTYPE, 0o755
    else:
        ti.size, ti.mode = len(datos), 0o644
    return ti


def targz(entradas):
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode='w:gz', format=tarfile.GNU_FORMAT) as t:
        for nombre, datos in entradas:
            if datos is None:
                t.addfile(tinfo(nombre, carpeta=True))
            else:
                t.addfile(tinfo(nombre, datos), io.BytesIO(datos))
    return buf.getvalue()


def ficheros(origen, destino):
    out = []
    for base, dirs, files in os.walk(origen):
        dirs.sort()
        rel = os.path.relpath(base, origen).replace('\\', '/')
        d = destino if rel == '.' else destino + rel + '/'
        out.append((d, None))
        for f in sorted(files):
            out.append((d + f, open(os.path.join(base, f), 'rb').read()))
    return out


data = [('./', None), ('./usr/', None), ('./usr/palm/', None), ('./usr/palm/applications/', None)]
data += ficheros(os.path.join(RAIZ, CARPETA), PREF)
if CARPETA == 'ipk':
    data += ficheros(os.path.join(RAIZ, 'docs'), PREF + 'local/')
pkginfo = json.dumps({'app': APP, 'id': APP, 'loc_name': info['title'], 'package_format_version': 2,
                      'vendor': info.get('vendor', ''), 'version': VER}, indent=2).encode()
data += [('./usr/palm/packages/', None), ('./usr/palm/packages/%s/' % APP, None),
         ('./usr/palm/packages/%s/packageinfo.json' % APP, pkginfo)]
tam = sum(len(d) for _, d in data if d)

control = ('Package: %s\nVersion: %s\nSection: misc\nPriority: optional\nArchitecture: all\n'
           'Installed-Size: %d\nMaintainer: Un Fantasma en el Sistema\nDescription: %s\n'
           'webOS-Package-Format-Version: 2\nwebOS-Packager-Version: 1.0.0\n') % (APP, VER, tam, info['title'])
partes = [('debian-binary', b'2.0\n'),
          ('control.tar.gz', targz([('./', None), ('./control', control.encode())])),
          ('data.tar.gz', targz(data))]

ar = b'!<arch>\n'
for nombre, datos in partes:
    cab = '%-16s%-12d%-6d%-6d%-8s%-10d`\n' % (nombre, AHORA, 0, 0, '100644', len(datos))
    ar += cab.encode() + datos + (b'\n' if len(datos) % 2 else b'')

os.makedirs(os.path.join(RAIZ, 'dist'), exist_ok=True)
salida = os.path.join(RAIZ, 'dist', '%s_%s_all.ipk' % (APP, VER))
open(salida, 'wb').write(ar)
print(salida, len(ar), 'bytes', hashlib.sha256(ar).hexdigest())
