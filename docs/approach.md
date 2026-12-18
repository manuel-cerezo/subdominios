# Approach técnico

Cómo está hecha la primera versión.

**Decidido (18/12/2026)**: diseño de la [maqueta](../maqueta/index.html)
aprobado, dominio **subdominios.manuelcerezo.com**, plan **gratuito** de Workers,
repo público (desde el 18/12/2026) y nombres típicos activados por defecto.

**Simplificado (18/12/2026, SUB-15)**: sin Certspotter, que nunca se activó.
El servidor solo guarda en KV la lista de cada dominio; las comprobaciones las
guarda el navegador.

## En una frase

Una página estática (Vite + TypeScript, sin framework) servida por **un único
Cloudflare Worker con assets estáticos**. El Worker hace de API: consulta los
registros de Certificate Transparency, comprueba cada nombre por DNS-over-HTTPS
y con una petición HTTP. Sin Next.js y sin base de datos propia: el servidor
guarda en KV la lista de cada dominio y el navegador guarda el resto.

## Stack

| Pieza | Elección | Por qué |
| --- | --- | --- |
| Interfaz | Vite + TypeScript sin framework, CSS propio | Es una sola página con un formulario y una lista; React o Astro no aportan nada aquí y engordan el bundle. Si más adelante queremos páginas indexables por dominio, se renderizan desde el mismo Worker. |
| Servidor | Cloudflare Worker con `assets` (un `wrangler.jsonc`) | Un solo despliegue para estáticos y API, como manuelcerezo.com. Workers Builds despliega en cada push a `main`. |
| Caché | KV en el servidor + `localStorage` en el navegador | KV guarda la lista de cada dominio 12 h y es compartida: la siguiente persona que busque el mismo dominio no espera 20-50 s ni vuelve a cargar a crt.sh. El navegador guarda sus búsquedas (12 h) y sus comprobaciones (1 h) en `src/cache.ts`, una caché de consultas mínima sin librería. |
| Límite de uso | Binding de Rate Limiting de Workers | Por IP, sin estado propio que mantener. |
| Tests | Vitest | Los parsers (crt.sh, títulos, detección de alojamiento, CSV) son funciones puras y se prueban con respuestas reales guardadas en `test/fixtures/`. |
| Dominio | Normalización con `tldts` (Public Suffix List) | Para rechazar sufijos públicos (`co.uk`, `github.io`) y convertir IDN a punycode. |

D1 solo si más adelante queremos historial (cuándo apareció cada subdominio) o
estadísticas; no hace falta para la v1.

## Flujo

```
navegador                         Worker                              fuera
─────────                         ──────                              ─────
GET /                    ──▶  assets estáticos
GET /api/discover?d=X    ──▶  ¿KV v2:disc:X fresco (< 12 h)?  ── sí ─▶ devuelve
   (respuesta NDJSON,          no ▼
    una línea por evento)      crt.sh web (3 intentos, 20-25 s)     ──▶ crt.sh
                               crt.sh base de datos (3 intentos)   ──▶ crt.sh:5432
                               dominio + 36 nombres típicos         ──▶ cloudflare-dns.com
                               une, quita comodines y duplicados,
                               fecha del último certificado
                               guarda en KV, emite {"done":…}
POST /api/check {names≤8}  ──▶ por nombre, en paralelo:
   (el navegador lo llama        DoH tipo A (trae la cadena CNAME)  ──▶ cloudflare-dns.com
    por lotes hasta acabar)      GET https://nombre/ (5 s, sin seguir
                                 redirecciones, lee ≤ 64 KB)        ──▶ el subdominio
                               estado, código, <title>, alojamiento
   el navegador lo guarda 1 h (localStorage)
```

- **Carga progresiva**: `/api/discover` responde en streaming (NDJSON), así la
  interfaz enseña «crt.sh: 502, reintentando» o «490 nombres»
  según llegan. Luego el navegador pide las comprobaciones por lotes y va
  rellenando la lista.
- **Estados**: *activo* (responde 2xx/3xx), *protegido* (401, 403 o pantalla de
  acceso como Cloudflare Access; cuenta como activo en los filtros), *caído*
  (resuelve pero no responde, o 5xx) y *sin DNS* (NXDOMAIN o sin registros).
- **Alojamiento**: por la cadena CNAME (`*.vercel-dns.com`, `*.github.io`,
  `*.netlify.app`, `*.pages.dev`, `*.workers.dev`, `*.cloudfront.net`,
  `ghs.googlehosted.com`…) y por cabeceras (`x-vercel-id`,
  `x-github-request-id`, `x-nf-request-id`, `x-amz-cf-id`, `server:
  cloudflare`…). Si va detrás del proxy de Cloudflare, el origen no se ve y
  decimos «Cloudflare».
- **Exportar**: CSV y JSON se generan en el navegador con lo que hay en
  pantalla (respetando el filtro), sin otra petición.

## Límites de Cloudflare que condicionan el diseño

| Límite (plan gratuito) | Valor | Cómo lo respetamos |
| --- | --- | --- |
| Subpeticiones por invocación | 50 | Descubrimiento: 3 intentos de crt.sh web + 3 conexiones a su base de datos + 38 DoH (comodín, dominio y 36 nombres) = 44. Comprobación: lotes de 8 nombres × hasta 4 (DoH A, DoH AAAA, HTTPS, HTTP) = 32. |
| CPU por invocación | 10 ms | Es CPU, no tiempo de espera: esperar a crt.sh no cuenta. Lo caro sería parsear JSON enorme de crt.sh: la web se lee hasta 4 MB y la base de datos devuelve los nombres ya agregados (uno por fila, máx. 5.000). |
| Peticiones al Worker | 100.000/día | Una búsqueda ≈ 1 discover + N/10 checks; ~10.000 búsquedas al día. Los estáticos no cuentan. |
| KV | 100.000 lecturas y 1.000 escrituras al día | 1 escritura por dominio nuevo cada 12 h; las comprobaciones no se guardan en el servidor. |

**Coste**: 0 € en el plan gratuito para un uso normal. Si se hace popular o los
dominios grandes chocan con los 10 ms de CPU, el plan Workers Paid (5 $/mes)
sube la CPU a 30 s por petición y las subpeticiones a 1.000, y cubre de sobra
este volumen. El dominio, si es un subdominio de manuelcerezo.com, no cuesta
nada.

## Fuentes y sus riesgos

- **crt.sh** es la más completa pero inestable. Se consulta de dos formas a la
  vez y basta con que responda una:
  - Su web (`?output=json`) da 502 o 404 al momento muy a menudo, sobre todo con
    dominios grandes. 3 intentos con backoff.
  - Su base de datos pública (`crt.sh:5432`, usuario `guest`, base `certwatch`)
    por TCP desde el Worker con `pg` y `nodejs_compat`. Es mucho más completa
    (x.com: ~490 nombres frente a 28 por la web) y tarda 10-40 s, pero rechaza
    conexiones cuando está llena (`max_client_conn`): 3 intentos. La consulta
    agrega en el servidor (nombre + fecha del último certificado, máx. 5.000
    filas) para que el Worker gaste poca CPU. No admite `statement_timeout` al
    conectar; el límite de tiempo lo pone el cliente (50 s).
- **Certspotter** (SSLMate) se probó y se quitó: solo tiene certificados
  vigentes, sin clave solo permite uso personal y con la clave gratuita da 10
  consultas por hora. crt.sh por sus dos vías basta.
- **Comodines**: un subdominio cubierto solo por `*.dominio` no aparece en CT.
  Los nombres típicos por DNS lo compensan un poco; además, si un dominio
  responde a cualquier nombre (DNS comodín), lo detectamos resolviendo un nombre
  aleatorio y desactivamos esa prueba para no llenar la lista de falsos
  positivos.

## Abuso y uso responsable

- **Solo pasivo + HTTP básico**: una petición GET a la raíz de cada subdominio,
  sin seguir redirecciones, sin escaneo de puertos, sin rutas ni parámetros que
  elija el usuario. Eso deja poco margen para usar la web como proxy o para
  atacar a terceros. El navegador guarda cada comprobación 1 h y no la repite.
- **Límites por IP** (Rate Limiting binding): p. ej. 6 búsquedas nuevas por
  minuto y 60 lotes de comprobación por minuto. Las búsquedas que salen de KV
  no cuentan.
- **Topes por búsqueda**: se comprueban como mucho 150 nombres; el resto se
  lista «sin comprobar» con un botón para seguir.
- **Validación**: solo nombres de dominio registrables (nada de IPs,
  `localhost`, sufijos públicos ni TLD sueltos).
- **User-Agent identificable** con la URL de la sección «Cómo funciona» de la
  portada (`/#como`), y una
  vía de exclusión: el dueño de un dominio puede pedir que no se compruebe (lista
  en KV).
- **Turnstile** solo si aparece abuso: no lo ponemos de entrada para no
  estropear la sencillez.
- Lo que mostramos ya es público (registros CT y DNS), pero no guardamos IPs de
  quien busca ni un histórico de búsquedas.

## Riesgos abiertos

1. Dominios enormes (`google.com`, `amazon.com`): miles de nombres y respuestas
   de crt.sh de decenas de MB. Tope de tamaño y aviso de «lista parcial».
2. Bloqueos de IP: crt.sh o algún host puede bloquear las IPs de Workers. Se
   verá en producción; tener dos vías a crt.sh (web y base de datos) lo mitiga.
   En una medición del 18/12/2026, con un solo intento, la base de datos falló en
   4 de 8 dominios (llena o lenta) y la web en 2 de 4 (502 con dominios grandes):
   fallan en casos distintos, por eso se mantienen las dos.
3. Falsos «caídos»: hosts que bloquean bots o tardan más de 5 s. Lo mostramos
   con su motivo («sin respuesta en 5 s», «502») para que se entienda.

## Detalles de la implementación

- `wrangler.jsonc` activa `global_fetch_strictly_public`: sin esa opción, un
  `fetch()` del Worker a otro nombre de manuelcerezo.com se saltaría su Worker y
  la comprobación de esos sitios saldría mal.
- La respuesta de crt.sh se lee como mucho hasta 4 MB. Si se corta, se leen los
  registros completos que hayan llegado y la lista se marca como parcial.
- Los nombres se ordenan con el dominio primero y luego por el certificado más
  reciente. La página comprueba sola los 150 primeros, en lotes de 8 con 3 lotes
  a la vez; el resto se comprueba a petición, de 50 en 50.
- Todo vive en una página. «Cómo funciona» es una sección de la portada con
  dos frases y un enlace al código; la API no se documenta en la web (los
  endpoints siguen, porque los usa la página). `/como-funciona/` redirige a
  `/#como` con `public/_redirects`.
- La portada y los resultados son la misma página: buscar, los ejemplos, el
  logo y «01 Buscar» cambian la vista con la History API, sin recargar. El
  cambio va dentro de `document.startViewTransition` (la caja de búsqueda se
  desliza en lugar de saltar) y entre páginas (del 404 a la portada) lo hace el
  navegador con `@view-transition`, con la barra lateral quieta. Mientras llegan
  los primeros nombres se ven filas esqueleto. Firefox, sin View Transitions,
  cambia igual pero sin animación.
- Si no responde ninguna de las dos vías de crt.sh, el descubrimiento se guarda
  solo 15 minutos en lugar de 12 horas, y la página lo explica.
- `gob.es`, `co.uk` o `github.io` están en la Public Suffix List y se rechazan
  como terminaciones públicas: hay que buscar un dominio concreto bajo ellas.
- Para excluir un dominio (y sus subdominios):
  `npx wrangler kv key put --remote --binding CACHE "v1:excl:ejemplo.com" "motivo y fecha"`.
