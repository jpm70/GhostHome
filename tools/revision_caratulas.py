"""GhostHome · página de revisión de carátulas.

Lee el índice que crea caratulas.js en la tele (caratulas.json) y genera un HTML con cada
película/serie, la carátula que se le ha asignado y su nombre de fichero, para detectar errores.
Las que falten o estén mal se corrigen en caratulas_fijas.json (en la tele).

Uso:  python revision_caratulas.py caratulas.json salida.html
"""
import html
import json
import sys
from collections import defaultdict

IMG = 'https://image.tmdb.org/t/p/w185'
TIPO = {'m': 'película', 't': 'serie', 'c': 'saga', 'p': 'persona'}
WEB = {'m': 'movie', 't': 'tv', 'c': 'collection', 'p': 'person'}


def main(entrada, salida):
    idx = json.load(open(entrada, encoding='utf-8'))
    grupos = defaultdict(list)
    for ruta, e in idx.items():
        partes = ruta.split('/')
        grupos[partes[1] if len(partes) > 2 else '(raíz)'].append((ruta, e))
    total = len(idx)
    con = sum(1 for e in idx.values() if e.get('p'))
    h = [f'''<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Revisión de carátulas</title>
<style>
body{{margin:0;background:#0b0a1a;color:#eee;font-family:"Segoe UI",Roboto,Arial,sans-serif}}
header{{padding:28px 40px;background:#16122c;position:sticky;top:0;z-index:2;border-bottom:1px solid #2b2550}}
h1{{margin:0;font-size:28px}} header p{{margin:6px 0 0;color:#b9b2d6}}
h2{{margin:34px 40px 12px;color:#f8c537;font-size:22px}}
.g{{display:flex;flex-wrap:wrap;gap:18px;padding:0 40px}}
.c{{width:150px;font-size:13px}} .c img,.c .no{{width:150px;height:225px;border-radius:8px;background:#221c3d;display:block;object-fit:cover}}
.c .no{{display:flex;align-items:center;justify-content:center;color:#fca5a5;text-align:center;font-size:13px;padding:8px;box-sizing:border-box}}
.t{{font-weight:700;margin-top:6px}} .f{{color:#9a94b8;word-break:break-word}} .c a{{color:#8ecbff}}
.fija{{color:#86efac}}
</style></head><body><header><h1>Revisión de carátulas</h1>
<p>{con} de {total} con carátula · Compara el título de TMDB (negrita) con tu fichero (gris). Las que estén mal o falten, dímelas y las corrijo.</p></header>''']
    for g in sorted(grupos):
        h.append(f'<h2>{html.escape(g)} · {len(grupos[g])}</h2><div class="g">')
        for ruta, e in sorted(grupos[g], key=lambda x: x[0].lower()):
            fich = ruta.split('/')[-1]
            if e.get('p'):
                enlace = f'https://www.themoviedb.org/{WEB.get(e["k"], "movie")}/{e["i"]}'
                h.append(f'<div class="c"><img loading="lazy" src="{IMG}{e["p"]}" alt="">'
                         f'<div class="t">{html.escape(e.get("t", ""))} {html.escape(e.get("a", ""))}</div>'
                         f'<div class="f">{html.escape(fich)}</div>'
                         f'<div><a href="{enlace}" target="_blank">{TIPO.get(e["k"], "")} · TMDB {e["i"]}</a>'
                         f'{" <span class=fija>· corregida</span>" if e.get("fija") else ""}</div></div>')
            else:
                h.append(f'<div class="c"><div class="no">sin carátula</div><div class="f">{html.escape(fich)}</div></div>')
        h.append('</div>')
    h.append('<p style="padding:40px;color:#6f6a88">GhostHome · Un Fantasma en el Sistema</p></body></html>')
    open(salida, 'w', encoding='utf-8').write('\n'.join(h))
    print(f'{salida}: {con}/{total} con carátula')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
