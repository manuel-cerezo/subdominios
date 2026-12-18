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

En producción en **https://subdominios.manuelcerezo.com**. La arquitectura,
los límites y los riesgos están en el [approach técnico](docs/approach.md). La
[maqueta](maqueta/index.html) aprobada sigue siendo la referencia de diseño.

## Desarrollo

Vite + TypeScript sin framework para la página (`index.html`, `src/`,
`como-funciona/`) y un único Cloudflare Worker (`worker/`) que sirve los
estáticos de `dist/` y la API en `/api/*`. El código común está en `shared/`.

```bash
npm install
npm run dev:api   # construye la página y arranca el Worker en http://localhost:8790
npm run dev       # opcional: la página con recarga en caliente; /api va al Worker
npm run check     # typecheck + tests + build
npm run deploy    # check + wrangler deploy (despliegue manual)
```

Bindings en `wrangler.jsonc`: KV `CACHE`, límites `RL_SEARCH` y `RL_CHECK`.
Secreto opcional `CERTSPOTTER_API_KEY` (clave gratuita de SSLMate) con
`npx wrangler secret put CERTSPOTTER_API_KEY`; sin él no se usa Certspotter.

## Tareas

Las tareas pendientes y sus criterios de aceptación se gestionan solo en
Kanvas, el tablero de Manuel (repo privado `manuel-cerezo/kanvas`, grupo
`SUB`), con su CLI `kanvas.py`. Cómo trabajan con él los agentes está en
[AGENTS.md](AGENTS.md#tareas).
