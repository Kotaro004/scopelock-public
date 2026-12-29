# Verificación del backend

## CI local con el gateway estándar

En un runner Linux desechable con Node 24, npm 11, Bash, curl y Docker, dejar libres los puertos 3000, 8787, 54321 y 54322. Usar almacenamiento suficiente para las imágenes y sus capas. El controlador Docker vfs puede agotar un disco de 8 GB. Desde la raíz de un checkout limpio, ejecutar

```bash
npm ci
npx playwright install chromium
bash tests/backend/ci.sh
```

El script fija Supabase CLI 3.8.0, genera un identificador de proyecto temporal y copia solo la configuración, las migraciones y la semilla. Arranca PostgreSQL 17, Auth, PostgREST y Kong locales. Exige que el contenedor de Kong esté activo y que Auth responda por el gateway. Extrae la clave publicable local y ejecuta `verify.sh` contra esa instancia. Al salir, incluso si una prueba falla, solicita el cierre sin copia de seguridad solo para el proyecto temporal. El runner descarta el directorio temporal.

El primer arranque descarga paquetes e imágenes. No requiere cuenta, secretos de CI ni proyecto alojado. No publicar los artefactos generados con estas variables. Los fallos de arranque o de verificación del gateway hacen fallar el trabajo, sin sustituir el gateway por un proxy.

## Datos y cobertura

La semilla crea cuentas ficticias con contraseña local `Local-only-demo-2026`. Los correos son `demo1@example.test` a `demo6@example.test`, respectivamente agencia Norte, dos clientes de Norte, agencia Sur, cliente de Sur y usuario sin membresías. No aplicar la semilla fuera del entorno local.

`npm test` sin BACKEND_RUNTIME ejecuta contrato y pruebas unitarias. El script activa las pruebas de integración con `BACKEND_RUNTIME=next` y luego `BACKEND_RUNTIME=worker`. Se ejecutan en serie porque modifican la misma base. Para repetir una suite con su servidor ya iniciado, exportar la clave local y ejecutar, por ejemplo, `BACKEND_RUNTIME=worker npm test`.

Los casos de integración inician sesión en Auth y llaman a los diez endpoints y a PostgREST con JWT reales. Usan la conexión administrativa PostgreSQL local solo en las pruebas para comprobar permisos y estado, revocar y restaurar la membresía de demo2 e introducir y retirar un índice único parcial que fuerza un fallo al insertar un evento. Los proyectos de prueba se conservan hasta descartar la instancia. Si se interrumpe el proceso durante estas operaciones, usar otra instancia desechable.

La API usa fetch por petición para validar el token en Auth y ejecutar una RPC con la misma identidad. Las lecturas son SECURITY INVOKER. La escritura usa un rol sin login ni BYPASSRLS. Las transiciones bloquean la membresía, el proyecto y el cambio en ese orden. El evento y los totales se confirman juntos. Las respuestas HTTP traducen únicamente errores conocidos y ocultan detalles internos.

La prueba directa envía 70 cargas inválidas a `/rest/v1/rpc/scope_write` con JWT de agencia y cliente. Comprueba el estado HTTP y el código PT400 o PT422, y compara tras cada intento todas las filas de proyectos, solicitudes y eventos de todas las organizaciones. También prueba valores límite válidos y verifica que authenticated no puede ejecutar la función interna. La RPC pública exige `payload: null` para el envío sin cuerpo.

## Privilegios de scope_writer

`scope_writer` no pertenece a ningún rol y no tiene acceso al esquema `auth`. Identifica a la persona con `scope_private.actor_uid()`, cuyo cuerpo queda enlazado a `auth.uid()` al crearla. Solo necesita EXECUTE sobre `auth.uid()`, que Supabase ya concede a PUBLIC.

La prueba comprueba el catálogo y también intentos reales. Un permiso concedido solo a authenticated no llega al escritor. Con la conexión `authenticator`, la misma que usa PostgREST, authenticated no puede asumir `scope_writer`, ejecutar `actor_uid`, `valid_text`, `checked_integer` ni la escritura interna, ni modificar tablas. Kong y PostgREST no exponen el esquema privado. `project_json` y `change_json` sí son ejecutables por authenticated, porque `scope_read` se ejecuta con los permisos de quien llama. Solo dan formato a la fila que reciben.

## Navegador contra el sistema real

`verify.sh` ejecuta también `e2e/integration/` contra cada servidor de producción, después de las pruebas HTTP. No usa mocks. Cada persona tiene un contexto de Playwright separado. Cubre el alta de un proyecto de 2.000 €, un cambio de 350 € y tres días aprobado por el cliente, el historial tras recargar, el rechazo, dos decisiones simultáneas, los accesos cruzados entre cuentas y agencias, la revocación con la sesión abierta, y la renovación, anulación y cierre de sesión. Un único caso corta la red hacia Auth para comprobar el reintento.

La conexión administrativa solo se usa para revocar y restaurar la membresía de demo2 y para borrar sus sesiones de Auth. `CAPTURE_DIR=<carpeta existente>` guarda capturas del recorrido.

`verify.sh` falla si encuentra restos de los mocks en `.next` o `dist`.
