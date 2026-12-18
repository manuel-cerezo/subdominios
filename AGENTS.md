# Subdominios — instrucciones del proyecto

Estas instrucciones se aplican a todo el repositorio. Lee `README.md` y
[`docs/approach.md`](docs/approach.md) antes de modificar código.

## Estado

El proyecto está en fase de diseño. Hasta que Manuel apruebe el diseño de la
[maqueta](maqueta/index.html), el nombre y el dominio:

- No subas nada a `origin` ni despliegues. Los commits locales en una rama o worktree sí están permitidos.
- No crees recursos en Cloudflare (Workers, KV, rutas, DNS).

Cuando Manuel lo apruebe, este apartado se sustituye por las instrucciones de
sincronización habituales y la regla de publicar de «Tareas» pasa a aplicarse.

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
  - La subida incluye el despliegue automático del repo (Workers Builds en Cloudflare, en cada push a `main`, una vez configurado). Un despliegue manual o una operación destructiva fuera del alcance de la tarea requiere autorización específica.
- Commits centrados en la tarea, con formato Conventional Commits y su id de Kanvas (p. ej. `(SUB-12)`). Incluye solo sus cambios; conserva el trabajo local ajeno y nunca hagas force-push.
- Tras validar y confirmar la subida, `finish ID -m "..."` con un resumen, las comprobaciones realizadas y el commit publicado. Si hay un bloqueo, documéntalo con `note` o `pause` y no la des por terminada.
- Sube el tablero una sola vez por tarea: al hacer `finish`, `pause` o `ask`, un único commit y push del repo kanvas (`git -C <ruta de kanvas> add tareas/kanvas.json`, commit y push). No hagas push tras un `start`, `note` o `propose` sueltos: esos cambios se suben con el siguiente cierre, o al final de la sesión si quedan pendientes.
- Si la sesión no corre en una máquina de Manuel, clona manuel-cerezo/kanvas y usa su `kanvas.py` sobre `tareas/kanvas.json`, con el mismo único commit y push por tarea.

### Propio de este proyecto

- Mientras siga vigente el apartado «Estado» de arriba, la regla de subir a `origin/main` queda en suspenso: termina las tareas con commits locales y dilo en el `finish`.
- La herramienta es pasiva: solo fuentes públicas (registros de Certificate Transparency y DNS) y una petición HTTP GET a la raíz de cada subdominio. No añadas escaneo de puertos, fuerza bruta de nombres más allá de la lista corta de nombres típicos, ni peticiones a rutas o parámetros que elija el usuario, sin que Manuel lo apruebe.
- Cualquier cambio que suba el número de peticiones a terceros (más fuentes, más nombres, menos caché) debe respetar los límites de [`docs/approach.md`](docs/approach.md) y explicarse en el `finish`.
- El resumen del `finish` se escribe para quien usa la web: qué ha cambiado para esa persona. Añade también qué debe mirar Manuel.

## Convenciones

- Interfaz y textos en español, con el tono de la maqueta: frases cortas, concretas, sin adjetivos de marketing.
- Arquitectura prevista: Vite + TypeScript sin framework para la interfaz y un único Cloudflare Worker con assets estáticos para la API (ver `docs/approach.md`). No uses Next.js.
- La maqueta (`maqueta/index.html`) es la referencia de diseño: colores, tipografías, estados y comportamiento en móvil.
