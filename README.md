# subdominios

**https://subdominios.manuelcerezo.com**

Escribes un dominio y te lista sus subdominios conocidos: si siguen vivos, qué
página sirven y dónde están alojados. Gratis, sin cuenta y sin guardar nada
tuyo.

Para agentes: las instrucciones de trabajo están en [`AGENTS.md`](AGENTS.md).

## Cómo funciona, en sencillo

Cada vez que alguien pone HTTPS en una web, la autoridad que emite el
certificado lo apunta en un registro público (Certificate Transparency). Ese
registro dice qué nombres cubre cada certificado: `api.ejemplo.com`,
`blog.ejemplo.com`… La web lee esos registros y luego mira si cada nombre sigue
respondiendo.

Hay tres piezas:

- **Tu navegador** muestra la página. Solo habla con el Worker.
- **El Worker** (un programa pequeño en Cloudflare) hace todo el trabajo:
  pregunta a las fuentes, une los resultados y comprueba cada nombre.
- **Las fuentes públicas**, a las que llama el Worker, nunca tu navegador:

| Servicio | Para qué | Cuenta |
| --- | --- | --- |
| [crt.sh](https://crt.sh) (página web) | Lista de certificados en JSON | No |
| Base de datos de crt.sh | La misma información, más completa. Es una base PostgreSQL pública de solo lectura que crt.sh (Sectigo) ofrece con el usuario `guest` | No |
| [Certspotter](https://sslmate.com/certspotter/) | Tercera fuente, solo si se configura su clave gratuita. Hoy no está activa | Clave gratuita |
| DNS de Cloudflare (`cloudflare-dns.com`) | Saber si cada nombre existe y adónde apunta; probar 36 nombres típicos (`api`, `mail`, `blog`…) | No |
| Cada subdominio | Una sola petición GET a su raíz para leer el código HTTP y el título | — |

No hay base de datos propia. Lo único que se guarda es una caché para no
repetir trabajo: la lista de nombres de cada dominio durante 12 horas (en KV) y
la comprobación de cada nombre durante 1 hora (en la Cache API). Todo cabe en
el plan gratuito de Cloudflare Workers: cuesta 0 €.

### Una búsqueda

```mermaid
sequenceDiagram
    autonumber
    actor U as Navegador
    participant W as Worker
    participant KV as KV 12 h
    participant CRT as crt.sh web
    participant DB as crt.sh BD
    participant DNS as DNS
    U->>W: GET /api/discover?d=x.com
    W->>KV: ¿guardado?
    alt buscado hace menos de 12 h
        KV-->>W: resultado
        W-->>U: done (cached)
    else búsqueda nueva
        Note over W: máx. 6 por min e IP
        par a la vez
            W->>CRT: JSON, 3 intentos
            CRT-->>W: certificados o 502
        and
            W->>DB: SQL, 3 intentos
            DB-->>W: nombres y fechas
        and
            W->>DNS: dominio + 36 típicos
            DNS-->>W: los que existen
        end
        W-->>U: source / names según llegan
        W->>KV: guarda
        W-->>U: done: nombres, fechas, fuentes
    end
```

La respuesta llega por partes (una línea JSON por evento), así la página
enseña cada fuente en cuanto termina. Basta con que responda una de las dos
vías de crt.sh: la web falla a menudo con un 502 y la base de datos a veces
está llena.

### La comprobación de cada nombre

```mermaid
sequenceDiagram
    autonumber
    actor U as Navegador
    participant W as Worker
    participant CA as Cache API 1 h
    participant DNS as DNS
    participant S as Subdominio
    loop 3 lotes a la vez, primeros 150
        U->>W: POST {d, names}
        W->>CA: ¿comprobado?
        alt hace menos de 1 h
            CA-->>W: resultado
        else nueva
            Note over W: máx. 60 por min e IP
            W->>DNS: A y AAAA
            DNS-->>W: IPs y CNAME
            W->>S: GET / (máx. 64 KB)
            S-->>W: código, cabeceras, título
            W->>CA: guarda
        end
        W-->>U: estado, código, título, alojamiento
    end
    Note over U: filtros y CSV/JSON aquí
```

Con eso cada nombre queda en uno de cuatro estados: **activo** (responde),
**protegido** (pide acceso: 401, 403 o Cloudflare Access), **caído** (existe
en DNS pero no responde bien) o **sin DNS** (ya no existe). El alojamiento
(Vercel, GitHub Pages, Cloudflare…) se deduce del CNAME y de las cabeceras.

### Lo que no hace

- No ve los subdominios que solo cubre un certificado comodín
  (`*.ejemplo.com`), salvo los 36 nombres típicos.
- No escanea puertos ni prueba rutas: solo DNS y un GET a `/`.
- No admite terminaciones públicas como `gob.es` o `github.io`: cada sitio
  dentro de ellas es de un dueño distinto.
- Limita las búsquedas por persona para no cargar a crt.sh.

Más detalle, para quien usa la web, en
[Cómo funciona](https://subdominios.manuelcerezo.com/como-funciona/). La
arquitectura y los límites técnicos están en el
[approach técnico](docs/approach.md).

## El código

Vite + TypeScript sin framework para la página y un único Cloudflare Worker
que sirve los estáticos y la API.

```text
index.html, como-funciona/, 404.html   páginas
src/
  main.ts       la búsqueda: estado, tabla, filtros y exportación
  api.ts        las dos llamadas al Worker
  theme.ts      tema claro / oscuro
worker/
  index.ts      rutas: /api/discover, /api/check y el resto a los estáticos
  routes/       una ruta por archivo
  sources/      una fuente por archivo: crt, crtdb, certspotter, common-names
  probe.ts      comprobar un nombre: DNS, GET y título
  hosting.ts    adivinar el alojamiento
  domain.ts     limpiar y validar el dominio que escribe la persona
shared/         tipos, nombres y exportación, comunes a página y Worker
test/           tests con Vitest
```

```bash
npm install
npm run dev:api   # construye la página y arranca el Worker en http://localhost:8790
npm run dev       # opcional: la página con recarga en caliente; /api va al Worker
npm run format    # Prettier
npm run check     # typecheck + formato + tests + build
npm run deploy    # check + wrangler deploy (despliegue manual)
```

Bindings en `wrangler.jsonc`: KV `CACHE`, límites `RL_SEARCH` y `RL_CHECK`.
Secreto opcional `CERTSPOTTER_API_KEY` (clave gratuita de SSLMate) con
`npx wrangler secret put CERTSPOTTER_API_KEY`; sin él no se usa Certspotter.

Si eres responsable de un dominio y no quieres que aparezca, escribe a través
de [manuelcerezo.com](https://manuelcerezo.com).

## Tareas

Las tareas pendientes y sus criterios de aceptación se gestionan solo en
Kanvas, el tablero de Manuel (repo privado `manuel-cerezo/kanvas`, grupo
`SUB`), con su CLI `kanvas.py`. Cómo trabajan con él los agentes está en
[AGENTS.md](AGENTS.md#tareas).
