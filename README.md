# Game Icon Hub

Guarda el icono de tus juegos como **medallas** en el escritorio de Windows.

¿Te has pasado NieR:Automata y quieres borrarlo para liberar espacio? Crea su medalla
y el icono oficial se queda en tu escritorio aunque desinstales el juego. Si algún día
le haces doble clic, Steam te ofrece volver a instalarlo.

## Descargar

**[⬇ Descargar la última versión](https://github.com/JoaquinBeas/GameIconHub/releases/latest)**

1. En la página de la release, en *Assets*, descarga `Game.Icon.Hub.Setup.X.Y.Z.exe`
   (el instalador). Si prefieres no instalar nada, `Game.Icon.Hub.X.Y.Z.exe` es la
   versión portable: se ejecuta directamente.
2. Ejecútalo y sigue el instalador. Se instala solo para tu usuario y no pide permisos
   de administrador.
3. Windows puede mostrar el aviso **"Windows protegió su PC"** porque el instalador no
   está firmado. Pulsa **Más información → Ejecutar de todas formas**.

Requisitos: Windows 10 u 11 y conexión a internet para buscar en Steam. No hace falta
tener cuenta de Steam ni el juego comprado.

Para actualizar, instala la versión nueva encima: tus medallas se conservan.
Para desinstalar, ve a **Configuración → Aplicaciones**.

## Cómo se usa

- **Buscar en Steam:** escribe el nombre de cualquier juego y elige el que quieras.
  ¿El juego ya no se vende en Steam (algunos Need for Speed antiguos, por ejemplo)?
  Pega su enlace de Steam o de [SteamDB](https://steamdb.info) (`steamdb.info/app/…`),
  o directamente su número de app.
- **Instalados:** lista los juegos de tus bibliotecas de Steam, ordenados por lo que
  ocupan. Crea la medalla justo antes de desinstalar.
- **Personalizado:** convierte cualquier imagen (PNG, JPG, ICO o BMP) en una medalla,
  para juegos que no son de Steam.
- **Mis medallas:** puedes renombrarlas, cambiarles el icono, quitarlas del escritorio,
  volver a ponerlas o eliminarlas.

Al hacer doble clic, una medalla puede:

- abrir Steam para jugar o reinstalar el juego,
- abrir su página de la tienda,
- abrir un programa o archivo que elijas,
- o no hacer nada: solo es una medalla.

## De dónde salen los iconos

Steam guarda para cada juego un `clienticon`: el `.ico` multirresolución que usa el
propio cliente para sus accesos directos. La app lo obtiene así:

1. Pide los metadatos del juego a Steam (PICS) con una **sesión anónima** de
   [`steam-user`](https://github.com/DoctorMcKay/node-steam-user). No hace falta
   cuenta, clave de API ni scraping.
2. Si el juego sigue instalado, coge el `.ico` de la caché local de Steam. Si no, lo
   descarga del CDN oficial de Steam.
3. Si el juego no tiene `clienticon`, usa el icono pequeño y te avisa de que es de baja
   resolución, para que puedas cambiarlo por una imagen tuya.

No hay servidor, base de datos ni credenciales. Todo se guarda en
`%APPDATA%\Game Icon Hub`: `data.json`, `steam-cache.json` y la carpeta `icons\`.

## Desarrollo

Requisitos: Node.js 22 o superior. Los accesos directos solo funcionan en Windows.

```bash
npm install
npm start          # arranca la app
npm test           # tests (node:test)
npm run dist       # instalador NSIS y versión portable en dist/
```

### Publicar una versión

1. Sube la versión en `package.json`, haz commit y push.
2. Crea una release en GitHub con una etiqueta nueva `vX.Y.Z`
   (o haz `git tag vX.Y.Z && git push origin vX.Y.Z`).
3. La Action `build` pasa los tests, compila en Windows el instalador y la versión
   portable, y los adjunta a la release ella sola.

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
      search.js         búsqueda en la tienda y por enlace o appid
      icons.js          clienticon vía PICS, caché local y CDN
      library.js        bibliotecas y juegos instalados
  renderer/             interfaz (HTML, CSS y JS sin frameworks)
test/                   tests
```

### Seguridad

- El renderer va en sandbox, con `contextIsolation` y una CSP estricta, y no tiene
  acceso a Node.
- El proceso principal solo acepta rutas de archivo elegidas por el usuario en
  diálogos nativos, y solo borra `.lnk` del escritorio creados por la propia app.
- Los iconos solo se descargan de los CDN oficiales de Steam.

## Licencia

Dominio público ([Unlicense](LICENSE)).
