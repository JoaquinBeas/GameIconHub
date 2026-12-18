# Game Icon Hub

Aplicación de escritorio para **Windows** que guarda el icono de tus juegos como
"medallas" en el escritorio. ¿Te has pasado NieR:Automata y quieres borrarlo para
liberar espacio? Crea su medalla y el icono oficial se queda en tu escritorio
aunque desinstales el juego.

## Qué hace

- **Buscar en Steam**: busca cualquier juego y muestra su icono oficial.
- **Instalados**: lista los juegos de tus bibliotecas de Steam (se pueden ordenar
  por tamaño), para crear la medalla justo antes de desinstalarlos.
- **Personalizado**: convierte cualquier imagen (PNG, JPG, ICO, BMP) en una medalla,
  para juegos que no son de Steam.
- **Mis medallas**: renombrar, cambiar el icono, quitar o volver a poner en el
  escritorio y eliminar.
- Cada medalla es un acceso directo `.lnk`. Al hacer doble clic puede:
  - abrir Steam para jugar o reinstalar el juego (`steam://rungameid/<appid>`),
  - abrir su página de la tienda,
  - abrir un programa o archivo que elijas,
  - o nada, y entonces solo es una medalla.
- Interfaz en español e inglés.

## De dónde salen los iconos

Steam guarda para cada juego un `clienticon`: el `.ico` multirresolución que usa el
propio cliente para sus accesos directos. La app lo obtiene así:

1. Pide los metadatos del juego a Steam (PICS) con una **sesión anónima** de
   [`steam-user`](https://github.com/DoctorMcKay/node-steam-user). No hace falta
   cuenta, clave de API ni scraping.
2. Si el juego sigue instalado, coge el `.ico` de la caché local de Steam
   (`Steam/steam/games`). Si no, lo descarga del CDN de Steam.
3. Si el juego no tiene `clienticon`, usa el icono pequeño y avisa de que es de
   baja resolución, para que puedas cambiarlo por una imagen tuya.

No hay backend, base de datos ni credenciales. Todo se guarda en
`%APPDATA%/Game Icon Hub`: `data.json`, `steam-cache.json` y la carpeta `icons/`.

## Desarrollo

Requisitos: Node.js 22+ y Windows para crear accesos directos. La interfaz también
arranca en otros sistemas, pero los `.lnk` solo existen en Windows.

```bash
npm install
npm start          # arranca la app
npm test           # tests unitarios (node:test)
npm run dist       # instalador NSIS + portable en dist/
```

### Estructura

```
src/
  main/                 proceso principal (Node)
    main.js             ventana, IPC y protocolo gih:// para los iconos
    preload.js          API mínima expuesta al renderer (contextIsolation)
    shortcuts.js        creación y borrado de los .lnk del escritorio
    store.js            persistencia en JSON
    ico.js / image.js   formato .ico y conversión de imágenes
    vdf.js              parser de KeyValues de Valve
    names.js            validaciones y nombres de archivo seguros
    steam/
      search.js         búsqueda en la tienda (endpoint JSON público)
      icons.js          clienticon vía PICS + caché local + CDN
      library.js        bibliotecas y juegos instalados
  renderer/             interfaz (HTML/CSS/JS sin frameworks)
test/                   tests
```

### Seguridad

- El renderer va en sandbox, con `contextIsolation` y una CSP estricta, y sin
  acceso a Node.
- El proceso principal solo acepta rutas de archivo elegidas por el usuario en
  diálogos nativos, y solo borra `.lnk` del escritorio creados por la propia app.
- Los iconos solo se descargan de los CDN oficiales de Steam.

## Licencia

Dominio público ([Unlicense](LICENSE)).
