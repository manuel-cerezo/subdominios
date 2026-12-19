# Subdominios — instrucciones del proyecto

Estas instrucciones se aplican a todo el repositorio. Lee `README.md` y
[`docs/approach.md`](docs/approach.md) antes de modificar código.

## Decisiones tomadas

- Manuel aprobó el diseño de la [maqueta](maqueta/index.html) el 18/12/2026. Ese mismo día pidió que colores, tipografía y modo oscuro sigan los de manuelcerezo.com (SUB-16).
- La web vivirá en **subdominios.manuelcerezo.com**, en el plan gratuito de Cloudflare Workers.
- El repo es **público** desde el 18/12/2026 (antes era privado). No subas secretos, claves ni datos personales: todo lo que se sube es visible.

## Sincronización antes de empezar

- Antes de empezar cualquier tarea, ejecuta `git fetch origin main` y comprueba la divergencia con `origin/main`.
- Si `origin/main` tiene commits nuevos, intégralos antes de modificar archivos. Usa `git merge --ff-only origin/main` cuando sea posible.
- Conserva el trabajo local ajeno. Si hay divergencia o conflictos, integra y valida los cambios antes de seguir, sin sobrescribir trabajo ni hacer force-push.
- Vuelve a hacer `git fetch origin main` justo antes de subir.

## Tareas

### Dónde viven

- Las tareas de este proyecto viven **solo en Kanvas**, en el tablero único de Manuel: `tareas/kanvas.json` del repo privado [manuel-cerezo/kanvas](https://github.com/manuel-cerezo/kanvas).
  - En el Mac: `~/projects/kanvas/tareas/kanvas.json`.
  - En Woody: `C:\Users\manue\Documents\projects\kanvas\tareas\kanvas.json`. El tablero se ve en http://127.0.0.1:8765/tareas/.
  - El grupo de este proyecto es **Subdominios**, con prefijo `SUB`.
- No gestiones tareas en ningún otro sitio: ni GitHub Issues ni Linear, ni un backlog paralelo en Markdown.
- Los identificadores son los de Kanvas (p. ej. `SUB-12`).

### Cómo se usa el tablero

- Usa siempre la CLI; nunca edites el JSON a mano: `python3 ~/projects/kanvas/kanvas.py --board ~/projects/kanvas/tareas/kanvas.json <comando> --as claude-code` (o `--as codex`, etc.). En Woody, `python` y las rutas de Windows equivalentes. También puedes definir `KANVAS_BOARD` con la ruta del tablero.
- Comandos: `status`, `ready`, `show ID`, `start ID -m "Plan: ..."`, `note ID "..."`, `finish ID -m "resumen"`, `pause ID`, `ask ID "pregunta"`, `propose SUB "título" "descripción" --deps ID -p 2`, `priority ID 1` (1 urgente … 4 baja). El flujo completo está en `skill/SKILL.md` del repo kanvas.

### Flujo de una tarea

- El flujo es proposed → todo → doing → review → done. Tú propones, empiezas tareas en todo que no estén bloqueadas y las terminas con un resumen (pasan a review). Solo Manuel aprueba las propuestas y marca las tareas como hechas. Las tareas con `"backlog": true` son propuestas antiguas que esperan su aprobación.
- Solo apruebas tú una propuesta, con `approve ID --human-approved`, si Manuel te lo pide expresamente para esa tarea.
- Antes de implementar, lee con `show ID` su descripción, notas, dependencias y enlaces, y usa sus criterios de aceptación para delimitar y validar el trabajo. Al empezar, `start ID`.

### Publicar los cambios

- Trabajar en una tarea del tablero autoriza a completar sus cambios, validarlos, hacer commit y subirlos directamente a `origin/main`, sin pedir otra confirmación a Manuel. Esto vale también en sesiones iterativas. Solo retén los cambios si Manuel lo pide expresamente.
  - La subida incluye el despliegue del repo: hoy manual con `npm run deploy` (ver «Convenciones»); cuando se conecte Workers Builds, automático en cada push a `main`. Un despliegue manual o una operación destructiva fuera del alcance de la tarea requiere autorización específica.
- Commits centrados en la tarea, con formato Conventional Commits y su id de Kanvas (p. ej. `(SUB-12)`). Incluye solo sus cambios; conserva el trabajo local ajeno y nunca hagas force-push.
- Tras validar y confirmar la subida, `finish ID -m "..."` con un resumen, las comprobaciones realizadas y el commit publicado. Si hay un bloqueo, documéntalo con `note` o `pause` y no la des por terminada.
- Sube el tablero una sola vez por tarea: al hacer `finish`, `pause` o `ask`, un único commit y push del repo kanvas (`git -C <ruta de kanvas> add tareas/kanvas.json`, commit y push). No hagas push tras un `start`, `note` o `propose` sueltos: esos cambios se suben con el siguiente cierre, o al final de la sesión si quedan pendientes.
- Si la sesión no corre en una máquina de Manuel, clona manuel-cerezo/kanvas y usa su `kanvas.py` sobre `tareas/kanvas.json`, con el mismo único commit y push por tarea.

### Propio de este proyecto

- No crees recursos de Cloudflare (Worker, KV, rutas, DNS, secretos) fuera de las tareas que lo piden (SUB-02 y SUB-11).
- Todo debe caber en el plan gratuito de Workers (límites en [`docs/approach.md`](docs/approach.md)). Pasar al plan de pago necesita la aprobación de Manuel.
- La herramienta es pasiva: solo fuentes públicas (registros de Certificate Transparency y DNS) y una petición HTTP GET a la raíz de cada subdominio. No añadas escaneo de puertos, fuerza bruta de nombres más allá de la lista corta de nombres típicos, ni peticiones a rutas o parámetros que elija el usuario, sin que Manuel lo apruebe.
- Cualquier cambio que suba el número de peticiones a terceros (más fuentes, más nombres, menos caché) debe respetar los límites de [`docs/approach.md`](docs/approach.md) y explicarse en el `finish`.
- El resumen del `finish` se escribe para quien usa la web: qué ha cambiado para esa persona. Añade también qué debe mirar Manuel.

## Convenciones

- Interfaz y textos en español, con el tono de la maqueta: frases cortas, concretas, sin adjetivos de marketing.
- Arquitectura: Vite + TypeScript sin framework para la interfaz y un único Cloudflare Worker con assets estáticos para la API (ver `docs/approach.md`). No uses Next.js.
- Antes de subir, `npm run check` (typecheck, tests y build) debe pasar. Si tocas el Worker, prueba también con `npm run dev:api` contra un dominio real.
- El despliegue es manual con `npm run deploy` mientras no esté conectado Workers Builds.
- Servidores locales: si arrancas uno (`npm run dev`, `npm run dev:api`, `vite preview`, `wrangler dev`), ciérralo antes de dar la tarea por terminada, junto con sus procesos hijos (`workerd`, `esbuild`). Al acabar no puede quedar nada escuchando en localhost lanzado por ti. Si Manuel pide verlo funcionando, dale la URL y ciérralo cuando termine, o dile qué queda encendido y en qué puerto.
- Diseño: la identidad visual es la de manuelcerezo.com (Geist, fondo `#f1f0eb`/`#0e0e0d`, texto `#141413`/`#edece6`, acento `#c0141f`/`#ff5148`, barra lateral con línea, encabezados de sección con línea fuerte, botón de tema como el de la web principal). Los tokens están al principio de `src/style.css`. La maqueta (`maqueta/index.html`) sigue siendo la referencia de estructura, estados y comportamiento en móvil.
- Probar en local: para ver, revisar o hacer capturas de un cambio, usa `npm run dev` / `npm run dev:api` y prueba ahí. No visites subdominios.manuelcerezo.com (navegador, Playwright, Lighthouse, capturas o curl repetidos) salvo para comprobar que un despliegue ha salido bien o algo que solo existe en producción; en ese caso, haz las peticiones mínimas y dilo en el `finish`. Consultar las fuentes externas (crt.sh, DNS) con un dominio real sí está permitido.
