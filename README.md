<div align="center">

<img src="public/favicon.svg" width="64" height="64" alt="">

# subdominios

**Escribe un dominio y mira todos sus subdominios.**<br>
Si siguen vivos, qué página sirven y dónde están alojados.

[![Abrir la web](https://img.shields.io/badge/abrir-subdominios.manuelcerezo.com-c0141f?style=flat-square)](https://subdominios.manuelcerezo.com)
[![Comprobaciones](https://img.shields.io/github/actions/workflow/status/manuel-cerezo/subdominios/ci.yml?branch=main&style=flat-square&label=comprobaciones)](https://github.com/manuel-cerezo/subdominios/actions/workflows/ci.yml)
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare_Workers-F38020?style=flat-square&logo=cloudflare&logoColor=white)](https://workers.cloudflare.com)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org)

</div>

<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/resultados-oscuro.png">
  <img alt="Los subdominios de manuelcerezo.com con su estado, título, alojamiento y fecha" src="docs/img/resultados-claro.png">
</picture>

## Cómo se usa

1. **Escribe un dominio**, por ejemplo `wikipedia.org`.
2. **Mira la lista**: aparecen todos los subdominios conocidos y se van comprobando solos.
3. **Filtra o descarga** la lista en CSV o JSON.

Gratis, sin cuenta y sin guardar nada sobre ti.

## Qué significa cada estado

|     | Estado        | Qué quiere decir                                   |
| --- | ------------- | -------------------------------------------------- |
| 🟢  | **Activo**    | La web responde                                    |
| 🟡  | **Protegido** | Responde, pero pide iniciar sesión                 |
| 🔴  | **Caído**     | El nombre existe, pero la web no responde          |
| ⚪  | **Sin DNS**   | El nombre ya no existe                             |

## De dónde salen los nombres

Cada vez que una web activa HTTPS, su certificado queda apuntado en un
registro público con los nombres que protege. La web lee esos registros,
prueba unos cuantos nombres típicos (`www`, `api`, `mail`…) y visita una vez
la portada de cada subdominio para ver si responde.

```mermaid
flowchart LR
    T(["Tú"]) --> W["subdominios"]
    W --> C["Registros públicos<br/>de certificados"]
    W --> D["DNS"]
    W --> S["Cada subdominio"]
    classDef accent fill:#c0141f,stroke:#c0141f,color:#fff
    class W accent
```

Solo usa información pública: no escanea puertos ni prueba rutas. No verás los
subdominios que nunca han tenido certificado propio.

¿Es tu dominio y no quieres que aparezca? Pídelo en
[manuelcerezo.com](https://manuelcerezo.com).

<details>
<summary><strong>Para desarrolladores</strong></summary>

<br>

Una página hecha con Vite y TypeScript, sin framework, servida por un único
Cloudflare Worker que también hace de API. Las fuentes son
[crt.sh](https://crt.sh) (su web y su base de datos pública) y el DNS de
Cloudflare. El servidor guarda 12 horas la lista de cada dominio y el
navegador guarda tus búsquedas. Cabe en el plan gratuito.

```bash
npm install
npm run dev:api   # página + Worker en http://localhost:8790
npm run check     # tipos, formato, tests y build
npm run deploy    # publicar
```

Los detalles (arquitectura, límites y fuentes) están en
[docs/approach.md](docs/approach.md).

</details>

<br>

<div align="center">
<sub>Hecho por <a href="https://manuelcerezo.com">Manuel Cerezo</a></sub>
</div>
