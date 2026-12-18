# subdominios

Escribe un dominio y mira **todos sus subdominios**: si siguen vivos, qué
página sirven y dónde están alojados. Gratis, sin cuenta y sin guardar nada
tuyo.

**[subdominios.manuelcerezo.com](https://subdominios.manuelcerezo.com)** ·
[Cómo funciona](https://subdominios.manuelcerezo.com/como-funciona/) ·
[API](https://subdominios.manuelcerezo.com/como-funciona/#api)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/resultados-oscuro.png">
  <img alt="Resultados de manuelcerezo.com: ocho subdominios con su estado, título, alojamiento y fecha del último certificado" src="docs/img/resultados-claro.png">
</picture>

Para agentes: las instrucciones de trabajo están en [`AGENTS.md`](AGENTS.md).

## En 30 segundos

Cada vez que alguien pone HTTPS en una web, el certificado queda apuntado en
un registro público (Certificate Transparency) con los nombres que cubre:
`api.ejemplo.com`, `blog.ejemplo.com`… La web lee esos registros, prueba 36
nombres típicos por DNS y después visita una vez la portada de cada nombre.

| Estado | Qué significa |
| --- | --- |
| 🟢 **Activo** | Responde: 200, una redirección, incluso un 404 |
| 🟡 **Protegido** | Responde pero pide acceso: 401, 403 o Cloudflare Access |
| 🔴 **Caído** | Existe en DNS pero no responde o da un 5xx |
| ⚪ **Sin DNS** | Ya no existe |

El alojamiento (Vercel, GitHub Pages, Cloudflare…) se deduce del CNAME y de
las cabeceras.

## Cómo funciona por dentro

Tu navegador solo habla con el Worker. El Worker es quien llama a todo lo
demás.

```mermaid
flowchart LR
    N(["Tu navegador<br/>guarda tus búsquedas 12 h<br/>y tus comprobaciones 1 h"])
    W["Worker<br/>Cloudflare"]
    KV[("KV<br/>lista por dominio, 12 h")]
    CW["crt.sh web"]
    DB[("crt.sh<br/>base de datos")]
    DNS["DNS de Cloudflare"]
    S["cada subdominio"]

    N -- "buscar" --> W
    N -- "comprobar" --> W
    W <--> KV
    W -- "JSON" --> CW
    W -- "SQL, usuario guest" --> DB
    W -- "DNS-over-HTTPS" --> DNS
    W -- "un GET a /" --> S

    classDef accent fill:#c0141f,stroke:#c0141f,color:#fff
    classDef store fill:#f1f0eb,stroke:#141413,color:#141413
    class W accent
    class KV,N store
```

| Servicio | Para qué | ¿Cuenta? |
| --- | --- | --- |
| [crt.sh](https://crt.sh), página web | Certificados de un dominio, en JSON | No |
| crt.sh, base de datos | Lo mismo, más completo. PostgreSQL público de solo lectura que crt.sh (Sectigo) abre con el usuario `guest` | No |
| DNS de Cloudflare | Si cada nombre existe y adónde apunta | No |
| Cada subdominio | Un GET a su portada: código HTTP y título | — |

Se consulta crt.sh por las dos vías a la vez porque fallan en casos
distintos: la web da 502 con dominios grandes y la base de datos a veces
está llena. Basta con que responda una.

**Qué se guarda.** No hay base de datos propia.

| Dónde | Qué | Cuánto |
| --- | --- | --- |
| KV, en Cloudflare | La lista de nombres de cada dominio, compartida por todos | 12 h |
| Tu navegador (`localStorage`) | Tus búsquedas y tus comprobaciones | 12 h y 1 h |

Así la segunda persona que busca un dominio no espera 20-50 s ni vuelve a
cargar a crt.sh, y volver a una búsqueda tuya no llama al servidor. Todo cabe
en el plan gratuito de Workers: **0 €**.

<details>
<summary>Paso a paso, en diagramas de secuencia</summary>

Una búsqueda:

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

La comprobación de cada nombre:

```mermaid
sequenceDiagram
    autonumber
    actor U as Navegador
    participant W as Worker
    participant DNS as DNS
    participant S as Subdominio
    Note over U: lo comprobado hace menos de 1 h<br/>sale de localStorage
    loop 3 lotes a la vez, primeros 150
        U->>W: POST {d, names}
        Note over W: máx. 60 por min e IP
        W->>DNS: A y AAAA
        DNS-->>W: IPs y CNAME
        W->>S: GET / (máx. 64 KB)
        S-->>W: código, cabeceras, título
        W-->>U: estado, código, título, alojamiento
    end
    Note over U: guarda 1 h; filtros y CSV/JSON aquí
```

</details>

## Lo que no hace

- No ve los subdominios que solo cubre un certificado comodín
  (`*.ejemplo.com`), salvo los 36 nombres típicos.
- No escanea puertos ni prueba rutas: solo DNS y un GET a `/`.
- No admite terminaciones públicas como `gob.es` o `github.io`: cada sitio
  dentro de ellas es de un dueño distinto.
- Limita las búsquedas por persona para no cargar a crt.sh.

Si eres responsable de un dominio y no quieres que aparezca, pídelo a través
de [manuelcerezo.com](https://manuelcerezo.com).

## El código

Vite + TypeScript sin framework para la página y un único Cloudflare Worker
que sirve los estáticos y la API. El diseño sigue el de
[manuelcerezo.com](https://manuelcerezo.com): fuente Geist, papel cálido, un
rojo de acento y modo claro y oscuro.

```text
index.html, como-funciona/, 404.html   páginas
src/
  main.ts       la búsqueda: estado, tabla, filtros y exportación
  api.ts        las dos llamadas al Worker
  cache.ts      caché de consultas en el navegador
  theme.ts      tema auto / claro / oscuro
  style.css     colores y maquetación
worker/
  index.ts      rutas: /api/discover, /api/check y el resto a los estáticos
  routes/       una ruta por archivo
  sources/      una fuente por archivo: crt, crtdb, common-names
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

Bindings en `wrangler.jsonc`: KV `CACHE` y límites `RL_SEARCH` y `RL_CHECK`.
Sin secretos. La arquitectura y los límites técnicos están en el
[approach técnico](docs/approach.md).

## Tareas

Las tareas pendientes y sus criterios de aceptación se gestionan solo en
Kanvas, el tablero de Manuel (repo privado `manuel-cerezo/kanvas`, grupo
`SUB`), con su CLI `kanvas.py`. Cómo trabajan con él los agentes está en
[AGENTS.md](AGENTS.md#tareas).
