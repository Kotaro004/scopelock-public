# Arquitectura de SCOPELOCK

## Una aplicación y dos runtimes

El [despliegue](https://scopelock.scopelock-665.workers.dev) sirve la interfaz y la API desde el mismo origen en Cloudflare Workers. Supabase alojado proporciona Auth y PostgreSQL a través de PostgREST. Storage queda fuera del MVP.

| Capa | Responsabilidad |
| --- | --- |
| `app/`, `src/components/` | Next.js App Router, React y Tailwind CSS. Páginas, formularios, selección de organización y detalle de proyectos. |
| `src/client/` | Sesión de Supabase Auth y cliente REST. La simulación se limita a desarrollo y pruebas sin configuración. |
| `app/api/v1/`, `src/server/` | Diez operaciones en ocho rutas del [contrato OpenAPI 0.2.0](openapi.yaml), validación con Zod y traducción de errores. |
| [Migraciones SQL](../supabase/migrations) | Integridad entre organizaciones, RLS, permisos, lecturas y escrituras transaccionales. |

Next.js genera la compilación nativa para Node.js. Siguiendo la [guía de Cloudflare](https://developers.cloudflare.com/workers/framework-guides/web-apps/nextjs/), [Vite](../vite.config.ts) combina vinext con el plugin de Cloudflare para compilar los componentes de servidor y el renderizado SSR desde las mismas rutas. [Wrangler](../wrangler.jsonc) usa el manejador Fetch de vinext, `nodejs_compat` y el enlace `ASSETS` para los recursos estáticos. El artefacto desplegable se genera en `dist/server` y referencia `dist/client`.

Esta elección mantiene una sola implementación de la API. La compatibilidad con Next.js depende de las funciones utilizadas y de las versiones fijadas en el lockfile. Al actualizar, ejecuta `npm run compat` y prueba ambos runtimes en secuencia. La CI del repositorio original ejecutó 23 pruebas Vitest y 12 de Chromium por runtime, 70 ejecuciones en total contra Supabase local con Kong.

## Inicio de sesión y selección de organización

El usuario inicia sesión directamente con el SDK de Supabase Auth. El navegador envía las credenciales directamente a Auth. La API de SCOPELOCK solo recibe el JWT de acceso. El SDK obtiene el JWT de acceso y la aplicación llama a `GET /api/v1/me` con `Authorization: Bearer <JWT>` por HTTPS. Un token ausente, inválido o caducado produce 401. Si el SDK no puede renovar la sesión, se descarta la selección y se vuelve al inicio de sesión.

Con un JWT válido, RLS limita la consulta a las membresías activas de `auth.uid()` y a sus organizaciones. La respuesta identifica al usuario mediante `userId`. Cada membresía incluye `organization.id`, `organization.name` y `role`. Solo el rol `client` incluye `clientId`, obligatorio en su organización.

- Sin membresías, devolver 200 con `memberships: []`. Mostrar que no hay acceso, permitir cerrar sesión y omitir las consultas de organización.
- Con una membresía, seleccionar su organización. Con varias, pedir al usuario que elija una. Usar su ID como `orgId` y descartar datos de la selección anterior al cambiar.
- Solo una agencia puede consultar `GET /api/v1/organizations/{orgId}/clients` para elegir el cliente de un proyecto. Devolver únicamente id y nombre de las cuentas de esa organización. Un miembro `client` recibe 403 incluso si conoce su propio ID.

La selección es contexto de navegación. Si se revoca la membresía, la siguiente petición a esa organización devuelve 404 aunque el JWT siga vigente. Al perder acceso, limpiar el contexto y volver a consultar `/me`. Las políticas RLS y la autorización por petición siguen siendo obligatorias.

## Recorrido de una petición

1. Supabase Auth autentica al usuario. El cliente envía el access token como Bearer por HTTPS. El SDK de Auth gestiona renovación y cierre de sesión. Nunca registrar tokens ni enviarlos por URL.
2. Los Route Handlers en `app/api/v1/` validan el token con Auth, incluida su vigencia, y validan ruta y cuerpo contra OpenAPI. Una identidad inválida produce 401. El servidor crea un cliente Supabase por petición con clave publicable y el JWT del usuario para conservar `auth.uid()`.
3. La capa de dominio en `src/server/` solicita a PostgreSQL las filas visibles o invoca una función transaccional. La organización de la ruta acota la consulta. La autorización se resuelve en la base de datos a partir de membresías activas en cada operación. Ignorar roles en metadatos editables.
4. Si el recurso o cualquiera de sus padres no es visible, responder 404 sin revelar su existencia. Si es visible y el rol carece del permiso, devolver 403. Listas filtradas desde SQL. Respuestas privadas con `Cache-Control: private, no-store`, sin caché compartida de Next.js o Workers.

## Modelo de datos

Claves UUID y marcas de tiempo de servidor en UTC. Cada tabla dependiente lleva `organization_id` obligatorio. Las claves foráneas incluyen la organización y referencian claves únicas compuestas.

| Tabla | Campos y restricciones principales |
| --- | --- |
| organizations | id, nombre de la agencia |
| clients | (organization_id, id), nombre de la cuenta cliente |
| memberships | (organization_id, user_id), user_id referencia auth.users, active, role, client_id obligatorio solo para client y FK a clients |
| projects | (organization_id, id), client_id con FK a clients, nombre, presupuesto base y vigente bigint en céntimos EUR, fechas base y vigente date |
| changes | (organization_id, project_id, id), FK a projects, título, alcance, extra_cents, extra_days, estado, motivo solo al rechazar |
| audit_events | (organization_id, project_id, sequence), FK a projects y FK compuesta a changes si hay change_id, actor, instante, tipo e instantánea JSONB del contrato |

Un usuario puede tener roles distintos en distintas organizaciones. En una organización tiene una membresía y, si es cliente, una cuenta. El MVP mantiene fija la asignación del proyecto. Índices para membresía por usuario activo, proyectos por organización y cuenta, cambios por organización, proyecto y estado. SQL valida también los límites del contrato y rechaza totales fuera de rango.

## Autorización y auditoría

| Actor | Lectura | Escritura |
| --- | --- | --- |
| agency | Todos los proyectos, cambios y eventos de su organización | Crear proyectos, registrar borradores y enviarlos |
| client | Solo proyectos de su cuenta y cambios enviados o resueltos, con su historial | Decidir una vez sobre un cambio enviado de su cuenta |
| Sin membresía activa | Ninguna | Ninguna |

Las seis tablas tienen RLS habilitada y forzada. La política de membresías solo muestra las propias activas. La de organizaciones exige una de esas membresías. El directorio de clientes exige además el rol de agencia. En proyectos, el rol cliente requiere coincidencia de cuenta. Cambios e historial heredan la visibilidad del proyecto. Mientras una solicitud siga en borrador, también queda oculto su evento de creación al cliente.

### Permisos de las funciones

- `anon` carece de acceso a los datos del MVP. Los usuarios autenticados pueden leer bajo RLS y ejecutar las RPC públicas. No tienen permisos directos para insertar, modificar ni borrar filas.
- `scope_read` ejecuta la lectura con los permisos del invocador. Las políticas se aplican también a las consultas directas a PostgREST.
- `public.scope_write` valida operaciones, campos permitidos, tipos, rangos, fechas y decisiones incluso si se omite la API HTTP. Delega en `scope_private.scope_write`. Estas funciones usan `SECURITY DEFINER`, nombres cualificados y `search_path` vacío. Su propietario, `scope_writer`, carece de inicio de sesión y de `BYPASSRLS`. No es propietario de las tablas. El flujo de aplicación nunca utiliza `service_role`.
- La [migración 004](../supabase/migrations/20261229000400_scope_writer_auth.sql) resuelve la referencia a `auth.uid()` al definir `scope_private.actor_uid()`. Así se obtiene el actor sin conceder al escritor acceso general al esquema Auth ni herencia de `authenticated`. Los usuarios autenticados tampoco pueden asumir el rol escritor.

### Concurrencia y auditoría

1. Cada mutación bloquea la membresía activa con `FOR SHARE`. Para proyectos existentes toma después `FOR UPDATE` sobre el proyecto y, cuando corresponde, sobre el cambio. Este orden serializa las actualizaciones del mismo proyecto, incluso para solicitudes diferentes.
2. Bajo bloqueo se validan rol, pertenencia y transición. Un borrador pasa a `submitted` y solo desde ahí a `approved` o `rejected`. Si dos decisiones compiten, la segunda encuentra la solicitud resuelta y recibe 409.
3. Aprobar suma una sola vez los céntimos y días naturales al total vigente. Se rechazan desbordamientos del importe seguro o de la fecha máxima. Rechazar exige motivo y mantiene los totales.
4. La misma transacción incrementa `last_sequence` e inserta el evento con actor, instante e instantánea. Si falla la inserción se revierten también la transición, la secuencia y los totales. Ningún rol de aplicación actualiza o elimina eventos. La inmutabilidad depende además de controlar el acceso administrativo a la base.

## Seguridad operativa

- El SDK persiste la sesión en `localStorage`, la renueva y sincroniza los cambios entre pestañas. Mitiga el riesgo de XSS, revisa las dependencias y evita registrar cabeceras de autorización o datos de sesión. Las variables públicas quedan incluidas en el cliente.
- Verifica en cada entorno el registro cerrado, los permisos de las RPC, las políticas RLS y la revocación de membresías. Las pruebas locales no detectan cambios manuales en la configuración alojada.
- Antes de abrir el acceso, revisa límites de solicitudes, copias de seguridad y restauración, retención de auditoría y acceso administrativo. Mantén las semillas y las cuentas ficticias exclusivamente en local.
- Antes de publicar el repositorio, revisa también metadatos de Git, capturas, conversaciones, registros y artefactos de CI. Si se detecta una credencial real expuesta, revócala y rótala antes de limpiar el historial.
