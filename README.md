# GhostHome

Lanzador propio para una TV LG con webOS 4.5 (rooteada con Homebrew Channel): hora, fecha y tiempo arriba, y filas con las apps de la tele, las webs de la casa y los juegos. **Se actualiza desde este repositorio**: lo que se cambie aquí aparece en la tele la próxima vez que se abra.

**▶ Vista previa web:** https://jpm70.github.io/GhostHome/ (en el navegador del PC las apps nativas no se abren; eso solo funciona en la tele).

Parte del proyecto [Un Fantasma en el Sistema](https://www.unfantasmaenelsistema.com).

## Cómo funciona
- En la tele se instala **una sola vez** un IPK pequeño (`ipk/`), el *cargador*.
- Cada vez que se abre, el cargador descarga de GitHub Pages (`docs/`) la interfaz (`app.js`, `app.css`) y la lista (`apps.json`), y guarda una copia.
- Sin conexión usa la última copia guardada y, si no hay ninguna, la que lleva el propio IPK.
- Las apps nativas se abren con el servicio `applicationManager` de webOS; las webs de la casa y los juegos se abren en el [Chromium de Homebrew](https://github.com/sarahahzub/WebOS-Chromium) a pantalla completa (`{"target": url, "fullscreen": true}`).
- La lista de apps instaladas y sus iconos se leen a través del servicio de Homebrew Channel, porque webOS no los da a una app normal. Los iconos son los de la propia tele: aquí no se aloja ningún logo de terceros.

## Cambiar lo que sale
Edita [`docs/apps.json`](docs/apps.json). Tipos de ficha:

| Tipo | Campos | Qué hace |
|---|---|---|
| `app` | `id`, `nombre` | Abre una app instalada en la tele (id de webOS) |
| `web` | `url`, `nombre`, `icono`, `color` | Abre la web en Chromium a pantalla completa |
| `proximamente` | `nombre`, `icono`, `color` | Ficha sin acción |

`nombre` puede ser un texto o `{"es": "…", "en": "…"}`.

## Mando
Flechas para moverse, OK para abrir. Atrás no cierra el inicio. El botón **rojo** muestra un panel de diagnóstico.

## Compilar el IPK
```bash
python tools/build_ipk.py      # -> dist/io.github.jpm70.ghosthome_<versión>_all.ipk
```
No necesita las herramientas de LG. Se instala con Homebrew Channel o, por SSH como root:
```sh
luna-send -i luna://com.webos.appInstallService/dev/install '{"id":"com.ares.defaultName","ipkUrl":"/tmp/ghosthome.ipk","subscribe":true}'
```

Parámetros de lanzamiento del cargador: `{"base": "https://otra.url/"}` para probar otra copia (`"default"` vuelve a GitHub) y `{"debug": true}` para el panel de diagnóstico.

## App Reloj (salvapantallas)
[`reloj-ipk/`](reloj-ipk) es una app mínima (`io.github.jpm70.reloj`) que abre [RelojTablet](https://github.com/jpm70/RelojTablet) en el motor web de la tele, sin Chromium. GhostHome la abre cuando lleva un rato en pantalla sin que nadie toque el mando (5 min por defecto; se cambia en el botón «Reloj» del pie: 5, 10, 30 min o nunca). En el reloj: ◀ ▶ cambian de panel, OK abre el pomodoro y Atrás vuelve a GhostHome.
```bash
python tools/build_ipk.py reloj-ipk
```

## Fotos y vídeos (tu Google Drive)
La ficha **Fotos y vídeos** abre [`docs/nube.js`](docs/nube.js): navegas por las carpetas de tu Drive con el mando; las fotos se ven una a una o en **pase de diapositivas** y los vídeos pasan solos al **siguiente** de la carpeta (y recuerdan por dónde ibas). Está protegida con un **PIN** que se crea en la propia tele y se guarda cifrado (SHA-256 con sal) solo allí.

El Drive lo sirve [rclone](https://rclone.org) dentro de la tele, en **solo lectura** (`drive.readonly`), solo en `127.0.0.1` y bajo un secreto aleatorio ([`tools/80_nube`](tools/80_nube)). La autorización de Google es un cliente OAuth propio del dueño de la tele ([privacidad](https://jpm70.github.io/GhostHome/privacidad.html)).

Probado en la tele: AVI, MKV, MP4 y MPG se reproducen y permiten avanzar; FLV arranca pero saltar puede atascarse.

### GIF y WebP animados, y vídeos cortos en bucle
- **GIF y WebP animados** (de 300 KB a 60 MB): el motor web de la tele (Chrome 53) se satura con un `<img>` animado grande. Los reproduce la propia aplicación: separa el fichero en fotogramas, descomprime cada uno una sola vez (`createImageBitmap`) y los pinta en un `canvas`. Medido en una UM7100: 1080×608 a 20 fotogramas por segundo va a su velocidad; 1280×720 con 40 MB o 4K siguen siendo demasiado y van más lentos.
- **Vídeos de hasta un minuto**: se repiten en bucle; ◀ ▶ pasan al anterior o al siguiente. En «Ver todos los vídeos» se ven una vez. Es la mejor opción para animaciones nuevas: un MP4 (H.264) lo descomprime el chip de la tele.

### Miniaturas de fotos y vídeos
En el resto del Drive, cada foto y vídeo lleva su **miniatura** en vez del icono. Las genera el propio Google Drive: [`tools/miniaturas.js`](tools/miniaturas.js) corre en la tele cuando abres una carpeta y pide a la API de Drive la lista de enlaces con el **mismo permiso de solo lectura** de rclone (su cliente y su token; si caduca, lo renueva en `/tmp`, sin tocar `rclone.conf`). Los enlaces caducan en unas horas, así que se guardan 45 minutos en `/tmp/miniaturas`. Para no agotar la memoria de la tele solo se cargan las filas que están a la vista.

### Carátulas de películas y series
En la carpeta `MULTIMEDIA` del Drive, las películas, series, sagas y filmografías salen con su **carátula** de [TMDB](https://www.themoviedb.org) en vez del icono:
- [`tools/caratulas.js`](tools/caratulas.js) corre **en la tele** (node) al encender y cada 6 horas ([`tools/85_caratulas`](tools/85_caratulas)). Lista `MULTIMEDIA` con rclone, limpia el nombre de cada fichero o carpeta (quita año, «Parte 2», «Dual», calidad…) y lo busca en TMDB en español. **Solo busca lo nuevo**: lo añadido al Drive aparece solo, sin tocar nada.
- Guarda un índice pequeño (`caratulas.json`: ruta → título, año y carátula). Las imágenes **no se descargan**: la tele las pide a `image.tmdb.org` al abrir la carpeta.
- Criterio: en las carpetas de **series** la carátula va en la carpeta de la serie (no en cada capítulo); en **sagas**, la colección; en **filmografías**, la foto de la persona. `CONCIERTOS` se queda con iconos.
- El token de lectura de TMDB vive **solo en la tele** (`/home/root/.config/ghosthome/tmdb.token`, permisos 600). Nunca en este repo ni en el Drive.
- **Correcciones:** si TMDB se equivoca, se fija a mano en `/home/root/.config/ghosthome/caratulas_fijas.json` (`{"MULTIMEDIA/CINE/x.avi": {"k":"m","i":1234}}`, o `null` para dejarla sin carátula). [`tools/revision_caratulas.py`](tools/revision_caratulas.py) genera una página para revisarlas todas de un vistazo.

Este producto usa la API de TMDB, pero no está avalado ni certificado por TMDB.

## Scripts de la tele (root)
Van en `/var/lib/webosbrew/init.d/` (Homebrew Channel los ejecuta al arrancar); se quitan borrando el fichero.
- [`tools/60_ghosthome_al_encender`](tools/60_ghosthome_al_encender): abre GhostHome al encender la tele.
- [`tools/80_nube`](tools/80_nube): sirve el Drive (rclone, solo lectura) a la propia tele para la sección Fotos y vídeos.
- [`tools/85_caratulas`](tools/85_caratulas): busca en TMDB las carátulas de lo nuevo de `MULTIMEDIA` (al encender y cada 6 horas); el script va en `/media/ghost/caratulas.js`.
- [`tools/70_boton_movies`](tools/70_boton_movies): el botón **MOVIES** del mando abre GhostHome. Solo lee el mando IR (`/dev/input/event1`), sin inyectar nada en los procesos de la tele.

## Compatibilidad
Escrito en JavaScript ES5 porque el motor web del sistema en webOS 4.5 es Chrome 53. Probado en una LG UM7100PLB (webOS 4.10.2).
