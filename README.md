# subdominios

Para agentes: las instrucciones de trabajo están en [`AGENTS.md`](AGENTS.md).

Buscador de subdominios: escribes un dominio y te lista todos sus subdominios
conocidos, si siguen vivos y dónde están alojados.

## Cómo funciona

1. **Descubre** los nombres en los registros públicos de Certificate
   Transparency: [crt.sh](https://crt.sh) y
   [Certspotter](https://sslmate.com/certspotter/). Cada certificado HTTPS que
   se emite queda anotado con los nombres que cubre. Se unen las dos fuentes, se
   quitan duplicados y comodines y se guarda la fecha del último certificado.
2. Opcionalmente, **prueba una lista corta de nombres típicos** (`api`, `mail`,
   `blog`…) por DNS-over-HTTPS.
3. **Comprueba cada nombre**: si resuelve en DNS, qué código HTTP devuelve, el
   título de la página y, cuando se nota, quién lo aloja (Vercel, GitHub Pages,
   Cloudflare…).

Limitaciones: los subdominios que solo cubre un certificado comodín no
aparecen, crt.sh falla a menudo y hay que reintentar, y la herramienta es solo
pasiva (sin escaneo de puertos) con límite de búsquedas por persona.

## Estado

Diseño aprobado; falta construirlo. Se publicará en
**subdominios.manuelcerezo.com**. Hay una [maqueta estática](maqueta/index.html)
(ábrela en el navegador; la barra de arriba cambia de vista, de datos, de tema y
de ancho) y un [approach técnico](docs/approach.md) con la arquitectura prevista:
Vite + TypeScript y un Cloudflare Worker con assets estáticos y caché en KV, en
el plan gratuito.

## Tareas

Las tareas pendientes y sus criterios de aceptación se gestionan solo en
Kanvas, el tablero de Manuel (repo privado `manuel-cerezo/kanvas`, grupo
`SUB`), con su CLI `kanvas.py`. Cómo trabajan con él los agentes está en
[AGENTS.md](AGENTS.md#tareas).
