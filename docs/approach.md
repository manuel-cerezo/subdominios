# Approach técnico

Cómo está hecha la primera versión.

**Decidido (18/12/2026)**: diseño de la [maqueta](../maqueta/index.html)
aprobado, dominio **subdominios.manuelcerezo.com**, plan **gratuito** de Workers,
repo público (desde el 18/12/2026) y nombres típicos activados por defecto.

**Pendiente**: la clave gratuita de Certspotter (ver «Fuentes»). Sin ella la web
funciona solo con crt.sh y los nombres típicos.

## En una frase

Una página estática (Vite + TypeScript, sin framework) servida por **un único
Cloudflare Worker con assets estáticos**. El Worker hace de API: consulta los
registros de Certificate Transparency, comprueba cada nombre por DNS-over-HTTPS
y con una petición HTTP, y guarda los resultados en caché. Sin Next.js, sin base
de datos al principio.

## Stack

| Pieza | Elección | Por qué |
| --- | --- | --- |
| Interfaz | Vite + TypeScript sin framework, CSS propio | Es una sola página con un formulario y una lista; React o Astro no aportan nada aquí y engordan el bundle. Si más adelante queremos páginas indexables por dominio, se renderizan desde el mismo Worker. |
| Servidor | Cloudflare Worker con `assets` (un `wrangler.jsonc`) | Un solo despliegue para estáticos y API, como manuelcerezo.com. Workers Builds despliega en cada push a `main`. |
| Caché | Cache API (por PoP) + KV (global) | Cache API es gratis y sin límite de escrituras; KV guarda el descubrimiento de cada dominio para que la siguiente búsqueda desde cualquier sitio sea instantánea. |
| Límite de uso | Binding de Rate Limiting de Workers | Por IP, sin estado propio que mantener. |
| Tests | Vitest | Los parsers (crt.sh, Certspotter, títulos, detección de alojamiento, CSV) son funciones puras y se prueban con respuestas reales guardadas en `test/fixtures/`. |
| Dominio | Normalización con `tldts` (Public Suffix List) | Para rechazar sufijos públicos (`co.uk`, `github.io`) y convertir IDN a punycode. |

D1 solo si más adelante queremos historial (cuándo apareció cada subdominio) o
estadísticas; no hace falta para la v1.

## Flujo

```
navegador                         Worker                              fuera
─────────                         ──────                              ─────
GET /                    ──▶  assets estáticos
GET /api/discover?d=X    ──▶  ¿KV v1:disc:X fresco (< 12 h)?  ── sí ─▶ devuelve
   (respuesta NDJSON,          no ▼
    una línea por evento)      crt.sh web (3 intentos, 20-25 s)     ──▶ crt.sh
                               crt.sh base de datos (3 intentos)   ──▶ crt.sh:5432
                               Certspotter (solo con clave)         ──▶ api.certspotter.com
                               dominio + 36 nombres típicos         ──▶ cloudflare-dns.com
                               une, quita comodines y duplicados,
                               fecha del último certificado
                               guarda en KV, emite {"done":…}
POST /api/check {names≤8}  ──▶ por nombre, en paralelo:
   (el navegador lo llama        DoH tipo A (trae la cadena CNAME)  ──▶ cloudflare-dns.com
    por lotes hasta acabar)      GET https://nombre/ (5 s, sin seguir
                                 redirecciones, lee ≤ 64 KB)        ──▶ el subdominio
                               estado, código, <title>, alojamiento
                               Cache API 1 h por nombre
```

- **Carga progresiva**: `/api/discover` responde en streaming (NDJSON), así la
  interfaz enseña «crt.sh: 502, reintentando» o «Certspotter: 35 certificados»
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
| Subpeticiones por invocación | 50 | Descubrimiento: 3 intentos de crt.sh web + 3 conexiones a su base de datos + 1 Certspotter + 38 DoH (comodín, dominio y 36 nombres) = 45. Comprobación: lotes de 8 nombres × hasta 4 (DoH A, DoH AAAA, HTTPS, HTTP) = 32. |
| CPU por invocación | 10 ms | Es CPU, no tiempo de espera: esperar a crt.sh no cuenta. Lo caro sería parsear JSON enorme de crt.sh: la web se lee hasta 4 MB y la base de datos devuelve los nombres ya agregados (uno por fila, máx. 5.000). |
| Peticiones al Worker | 100.000/día | Una búsqueda ≈ 1 discover + N/10 checks; ~10.000 búsquedas al día. Los estáticos no cuentan. |
| KV | 100.000 lecturas y 1.000 escrituras al día | 1 escritura por dominio nuevo al día; las comprobaciones van a Cache API, que no tiene límite. |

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
- **Certspotter** (de SSLMate) es la segunda fuente. Solo devuelve
  certificados **no caducados**, así que no sirve sola: lo antiguo sale de
  crt.sh. En la prueba encontró dos subdominios recientes que crt.sh aún no
  tenía, así que vale la pena usar las dos.
  - Sin clave, SSLMate solo lo permite «para uso personal o de evaluación», con
    un límite sin cifra publicada. No vale para una web pública.
  - Con la **clave gratuita** (plan Small, 0 $): 10 consultas por hora de
    dominio completo (`include_subdomains=true`), 100 de un solo nombre.
    Planes de pago desde 50 $/mes (100 por hora): no hacen falta.
  - Con 10 por hora, Certspotter se usa solo para dominios que no están en la
    caché de KV (12 h). Si responde 429, seguimos solo con crt.sh y lo
    decimos en la lista de fuentes.
  - La clave se guarda como secreto del Worker (`CERTSPOTTER_API_KEY`) y se
    manda como `Authorization: Bearer …`. Nunca llega al navegador.
  - Si Manuel no quiere crear la cuenta, la web funciona solo con crt.sh: se
    pierden los certificados de los últimos días que crt.sh aún no ha
    indexado.
- **Comodines**: un subdominio cubierto solo por `*.dominio` no aparece en CT.
  Los nombres típicos por DNS lo compensan un poco; además, si un dominio
  responde a cualquier nombre (DNS comodín), lo detectamos resolviendo un nombre
  aleatorio y desactivamos esa prueba para no llenar la lista de falsos
  positivos.

## Abuso y uso responsable

- **Solo pasivo + HTTP básico**: una petición GET a la raíz de cada subdominio,
  sin seguir redirecciones, sin escaneo de puertos, sin rutas ni parámetros que
  elija el usuario. Eso deja poco margen para usar la web como proxy o para
  atacar a terceros, y la caché de 1 h evita repetir golpes al mismo host.
- **Límites por IP** (Rate Limiting binding): p. ej. 6 búsquedas nuevas por
  minuto y 60 lotes de comprobación por minuto. Lo que sale de caché no cuenta.
- **Topes por búsqueda**: se comprueban como mucho 150 nombres; el resto se
  lista «sin comprobar» con un botón para seguir.
- **Validación**: solo nombres de dominio registrables (nada de IPs,
  `localhost`, sufijos públicos ni TLD sueltos).
- **User-Agent identificable** con la URL de la página «Cómo funciona», y una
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
   verá en producción; la base de datos de crt.sh (SUB-13) y la clave de Certspotter mitigan.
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
- Si no responde ninguna de las dos vías de crt.sh, el descubrimiento se guarda
  solo 15 minutos en lugar de 12 horas, y la página lo explica.
- `gob.es`, `co.uk` o `github.io` están en la Public Suffix List y se rechazan
  como terminaciones públicas: hay que buscar un dominio concreto bajo ellas.
- Para excluir un dominio (y sus subdominios):
  `npx wrangler kv key put --remote --binding CACHE "v1:excl:ejemplo.com" "motivo y fecha"`.
