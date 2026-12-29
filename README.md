# SCOPELOCK

[Aplicación en Cloudflare Workers](https://scopelock.scopelock-665.workers.dev) · [Caso de estudio](docs/CASE-STUDY.md) · [Producto](docs/PRODUCT.md) · [Arquitectura](docs/ARCHITECTURE.md) · [OpenAPI 0.2.0](docs/openapi.yaml)

Una agencia registra el presupuesto y la entrega acordados con un cliente. Cada cambio de alcance tiene un coste, un plazo y una decisión trazable. Solo la aprobación del cliente asignado modifica los valores vigentes.

El MVP está desplegado y verificado con **Cloudflare Workers y Supabase alojado**. El acceso requiere una cuenta provisionada y una membresía activa. Para explorar ambos roles sin acceder al entorno alojado, usa la demo local.

## Vista general

![Detalle de un proyecto con presupuesto original de 2.000 €, vigente de 2.350 € e historial](docs/images/agencia-proyecto.png)

La cuenta del alcance parte del acuerdo original, añade cada cambio con su estado y muestra lo vigente. El historial registra quién hizo cada paso y cuándo.

| Agencia: proyectos | Cliente: decisión |
| --- | --- |
| ![Lista de proyectos con presupuesto y entrega vigentes](docs/images/agencia-proyectos.png) | ![Propuesta con su efecto en el presupuesto y la entrega](docs/images/cliente-decision.png) |

<img src="docs/images/movil-pendientes.png" width="280" alt="Cambios pendientes de decisión en un móvil">

Capturas de la demo local con datos ficticios. Puedes ver la [aplicación desplegada](https://scopelock.scopelock-665.workers.dev), que pide una cuenta, o leer el [caso de estudio](docs/CASE-STUDY.md).

## Inicio rápido

Con Node.js 24 y npm, abre la raíz de la copia descargada o clonada y ejecuta estos comandos.

```bash
npm ci
npm run dev
```

Abre [localhost:3000](http://localhost:3000). Sin las dos variables de Supabase, el servidor de desarrollo ofrece cuentas ficticias en la pantalla de acceso. Crea y envía una propuesta como agencia y cambia al cliente correspondiente para decidir. Esta simulación permite recorrer la interfaz sin Docker. Para comprobar permisos y persistencia usa PostgreSQL real.

## Desarrollo con Supabase local

1. Detén el servidor de desarrollo. Inicia Docker y deja libres los puertos de [Supabase](supabase/config.toml).
2. En la raíz del proyecto, ejecuta el siguiente bloque en Bash. En el primer arranque la CLI aplica las [migraciones](supabase/migrations) y carga [datos ficticios](supabase/seed.sql) para dos organizaciones. El bloque solo exporta la configuración pública a la sesión actual.

```bash
npx supabase@3.8.0 start >/dev/null
export NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$(npx supabase@3.8.0 status -o env \
  --override-name auth.publishable_key=LOCAL_KEY | sed -n 's/^LOCAL_KEY="\([^"]*\)"$/\1/p')
export NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
test -n "$NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY" && npm run dev
```

3. Entra con los perfiles locales definidos en la semilla. Prueba el [recorrido de aceptación](docs/PRODUCT.md#ejemplo-de-aceptación). Al terminar, detén Next.js y ejecuta `npx supabase@3.8.0 stop`. Cierra esa sesión de terminal antes de cambiar de entorno.

Para persistir la configuración local puedes copiar [.env.example](.env.example) a `.env.local` y completar ambas variables. Se incorporan al JavaScript público durante la compilación. Usa exclusivamente la URL de API y la clave **publicable**. Una configuración incompleta bloquea el acceso. En producción la demo está desactivada.

## Verificación reproducible

Para comprobaciones rápidas usa `npm run typecheck`, `npm run compat` y `npm test`. Las ocho pruebas de integración de Vitest se omiten sin el entorno de backend. Para reproducir la [CI de integración](.github/workflows/backend-ci.yml) usa un entorno Ubuntu 24.04 desechable con Bash, Node 24, Docker activo, puertos libres y una copia limpia sin configuración alojada.

```bash
npm ci
npx --no-install playwright install --with-deps chromium
bash tests/backend/ci.sh
```

[ci.sh](tests/backend/ci.sh) inicia Supabase CLI 3.8.0 con Kong y datos locales, y elimina la instancia temporal al salir. [verify.sh](tests/backend/verify.sh) comprueba tipos y compatibilidad, compila y prueba Next.js, detiene el servidor y luego compila y prueba Workers con workerd.

Los resultados de la tabla corresponden a una ejecución de GitHub Actions en el repositorio privado original. Esta copia conserva el workflow y las pruebas. No se ha ejecutado una nueva CI sobre esta exportación.

| Entorno | Vitest | Playwright con Chromium | Total |
| --- | ---: | ---: | ---: |
| Next.js en producción local | 23 | 12 | 35 |
| Cloudflare Workers local | 23 | 12 | 35 |
| **Ejecuciones correctas** | **46** | **24** | **70** |

Las mismas 35 pruebas pasaron en ambos runtimes con Supabase local. La verificación del despliegue alojado es independiente.

## Despliegue manual en un entorno propio

Usa una copia limpia, una sesión sin configuración local y proyectos de destino bajo tu control. Comprueba los planes y las cuotas antes de continuar. Los comandos de escritura modifican los destinos seleccionados.

### 1. Preparar Supabase alojado

Define `PROJECT_REF` con la referencia del proyecto de destino. Para una instalación nueva usa un proyecto vacío compatible con PostgreSQL 17. En una instalación existente revisa antes las migraciones aplicadas y conserva una copia recuperable.

```bash
npm ci
npx supabase@3.8.0 login
npx supabase@3.8.0 link --project-ref "${PROJECT_REF:?Falta el proyecto de destino}"
npx supabase@3.8.0 db push --remote --dry-run
```

Revisa la simulación y confirma el proyecto vinculado. Aplica las migraciones pendientes sin incluir la semilla local y consulta el historial remoto.

```bash
npx supabase@3.8.0 db push --remote
npx supabase@3.8.0 migration list --remote
```

Comprueba que las cuatro versiones coincidan en las columnas local y remota. La configuración de Auth alojada se gestiona por separado.

Desactiva el registro público, habilita el acceso por correo y configura la URL del sitio y las redirecciones permitidas para el dominio final. Crea los usuarios desde Auth. Desde una sesión administrativa crea la organización, las cuentas cliente y las membresías activas según el [modelo de datos](docs/ARCHITECTURE.md#modelo-de-datos). Vincula cada usuario por su UUID de Auth. Revisa las asignaciones antes de conceder acceso.

### 2. Compilar y publicar el Worker

Exporta en la terminal `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` del proyecto alojado **antes de compilar**. Si cambian, vuelve a compilar. Revisa el nombre del Worker en `wrangler.jsonc` antes de compilar. Para una instalación nueva, elige un nombre disponible en tu cuenta.

```bash
npx wrangler login
npx wrangler whoami
npm run compat
npm run build
npm run build:worker
npm run preview:worker
```

Comprueba la página de acceso en [127.0.0.1:8787](http://127.0.0.1:8787) y detén la vista previa. Esta compilación apunta al proyecto alojado. Desde la raíz del repositorio, Wrangler lee `.wrangler/deploy/config.json` y sigue la referencia a `dist/server/wrangler.json` generada por `npm run build:worker`. Confirma la cuenta y el nombre del Worker antes de publicar.

```bash
npx --no-install wrangler deploy
```

Verifica la URL HTTPS resultante y los ajustes de Auth. Con cuentas de prueba autorizadas comprueba el acceso de ambos roles, el aislamiento entre clientes y que una aprobación genere un solo evento de decisión. No publiques registros de sesión ni cargues datos locales en producción.

## Límites del plan gratuito

| Servicio | Límites de referencia e impacto |
| --- | --- |
| [Cloudflare Workers Free](https://developers.cloudflare.com/workers/platform/limits/) | 100 000 solicitudes diarias al Worker y 10 ms de CPU por petición HTTP. Vigila el coste de renderizado y de las rutas dinámicas. |
| [Supabase Free](https://supabase.com/pricing) | Hasta dos proyectos activos, 500 MB de base de datos por proyecto, 50 000 usuarios activos mensuales y 5 GB de transferencia saliente sin caché. Los proyectos pueden pausarse tras una semana de inactividad. |
| [GitHub Actions](https://docs.github.com/en/billing/reference/product-usage-included) | Comprueba las condiciones del plan y la visibilidad del repositorio antes de activar la CI. El workflow usa Ubuntu estándar, cancela ejecuciones sustituidas y limita cada trabajo a 20 minutos. |

Consulta el [alcance de las cuotas de Supabase](https://supabase.com/docs/guides/platform/billing-on-supabase) y el consumo actual de cada cuenta. El historial crece con cada cambio. Planifica copias de seguridad y revisa los [riesgos operativos](docs/ARCHITECTURE.md#seguridad-operativa) antes de incorporar datos reales.
