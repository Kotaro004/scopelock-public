# Caso de estudio: SCOPELOCK

SCOPELOCK registra los cambios de alcance entre una agencia y su cliente. Cada cambio tiene un coste, un plazo y una decisión que queda guardada. Es un MVP desplegado en [Cloudflare Workers](https://scopelock.scopelock-665.workers.dev) con Supabase alojado. El acceso requiere una cuenta creada por administración, así que la forma de explorarlo es la [demo local](../README.md#inicio-rápido).

![Proyecto con 2.000 € originales, 2.350 € vigentes y el historial de cada decisión](images/agencia-proyecto.png)

Las capturas proceden de la demo local. Las empresas, los proyectos y los importes son ficticios.

## Problema

En un proyecto cerrado, el cliente pide un extra y la agencia lo acepta en una llamada o un correo. Semanas después nadie sabe con certeza cuánto se sumó al presupuesto, si se movió la entrega ni quién lo aprobó.

El producto tenía que responder tres preguntas en todo momento:

- ¿Qué se acordó al principio y qué está vigente hoy?
- ¿Qué cambios explican la diferencia?
- ¿Quién decidió cada uno y cuándo?

## Solución

La agencia redacta el cambio con su coste y sus días adicionales, y lo envía. El cliente ve el efecto exacto sobre el total antes de decidir. Solo su aprobación modifica el presupuesto y la entrega. Un rechazo exige un motivo y no altera los totales.

Por ejemplo, un proyecto de 2.000 € con entrega el 10 de mayo pasa a 2.350 € y 13 de mayo al aprobar un cambio de 350 € y tres días.

![Pantalla del cliente con el presupuesto y la entrega que resultarían de aprobar el cambio](images/cliente-decision.png)

El detalle del proyecto se lee como una cuenta: valores originales, cada cambio con su estado y el resultado vigente. Lo pendiente aparece aparte, porque todavía no suma.

## Arquitectura

```mermaid
flowchart LR
  B[Navegador] -->|Inicio de sesión| A[Supabase Auth]
  B -->|JWT| W[Interfaz y API en Cloudflare Workers]
  W -->|Valida el JWT| A
  W -->|RPC con el JWT del usuario| P[PostgREST]
  P --> D[(PostgreSQL con RLS)]
```

Next.js sirve la interfaz y una API REST descrita en [OpenAPI](openapi.yaml), con diez operaciones. La API valida la identidad y los datos de entrada, y consulta PostgreSQL con el token de la persona. La base de datos decide qué filas puede ver y qué puede hacer. El detalle está en [ARCHITECTURE.md](ARCHITECTURE.md).

## Decisiones técnicas

| Decisión | Motivo | Contrapartida |
| --- | --- | --- |
| Permisos en PostgreSQL con RLS forzada | El aislamiento entre agencias y clientes se mantiene aunque alguien llame directamente a la API de datos | Las reglas viven en SQL y necesitan pruebas contra una base real |
| Escrituras solo mediante una función transaccional | El cambio, los totales y el evento de auditoría se guardan juntos o no se guarda nada | Parte de la validación se repite en la API y en la base |
| Bloqueo del proyecto al decidir | Dos decisiones simultáneas dejan un único resultado y la segunda recibe un conflicto | Las escrituras de un mismo proyecto se hacen de una en una |
| Importes en céntimos enteros y entregas como fecha sin hora | Evita errores de redondeo y de zona horaria | El MVP solo admite euros |
| Contrato OpenAPI antes que el código | Interfaz y backend avanzaron en paralelo, la interfaz con una simulación del contrato | Los permisos reales solo se pudieron comprobar al integrar |
| Next.js compilado para Workers con vinext | Una sola aplicación para Node.js y Workers | vinext es reciente, por lo que cada cambio se prueba en ambos entornos |

### Lo que descubrió la integración

La interfaz funcionaba con datos simulados y la API tenía sus propias pruebas. Al unirlas sobre un Supabase local estándar, todas las escrituras fallaron: el rol que ejecuta la función no tenía acceso al esquema de autenticación.

La primera corrección hacía que ese rol heredara los permisos de los usuarios autenticados. Funcionaba, pero la revisión detectó que concedía más de lo necesario. La solución final es una [función privada](../supabase/migrations/20261229000400_scope_writer_auth.sql) que solo devuelve la identidad de quien llama. Una prueba comprueba ahora que el rol no hereda permisos de ningún otro.

## Resultados

- El recorrido completo funciona desde la interfaz con dos sesiones separadas, agencia y cliente, y el historial persiste al recargar.
- La CI del repositorio original completó [70 ejecuciones correctas](../README.md#verificación-reproducible) contra Supabase local. En cada entorno, Next.js y Workers, pasaron 23 pruebas de Vitest y 12 de navegador.
- Esas pruebas cubren el aislamiento entre organizaciones y clientes, la revocación de acceso con la sesión abierta, las decisiones simultáneas y la reversión completa si falla la auditoría.
- La interfaz se adapta al móvil, y el flujo de decisión se puede completar solo con teclado.

Son resultados técnicos. El MVP no tiene todavía datos de uso con agencias reales, por lo que no se puede afirmar cuánto tiempo o cuántas disputas ahorra.

<img src="images/movil-pendientes.png" width="280" alt="Lista de cambios pendientes de decisión en un móvil">

## Límites del MVP

- Las organizaciones, los usuarios y sus accesos se crean de forma administrativa. No hay registro, invitaciones ni recuperación de contraseña desde la aplicación.
- No incluye facturación, firma electrónica, archivos, notificaciones ni otras monedas. La aprobación queda registrada, pero no equivale a una firma.
- Una propuesta enviada no se edita. Para renegociar se abre otra.
- La sesión se guarda en el navegador, como hace el SDK de Supabase por defecto. Antes de abrir el acceso conviene añadir una política de seguridad de contenido (CSP), límites de solicitudes y copias de seguridad probadas.
- La CI usa Supabase local. El entorno alojado se comprueba aparte.
