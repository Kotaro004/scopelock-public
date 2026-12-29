# SCOPELOCK · MVP

Una agencia y su cliente necesitan acordar qué trabajo cambia, cuánto cuesta y cuándo se entregará. El MVP conserva la decisión junto a la propuesta que la motivó.

El [MVP desplegado](https://scopelock.scopelock-665.workers.dev) usa Supabase Auth y PostgreSQL alojado. El panel permite consultar proyectos, ver importes y fechas, gestionar solicitudes según el rol y revisar la actividad. El alta de organizaciones, clientes, usuarios y membresías requiere intervención administrativa.

| Acción | Agencia | Cliente |
| --- | --- | --- |
| Consultar proyectos e historial | Toda su organización | Solo su cuenta |
| Consultar el directorio y crear proyectos | Sí | No |
| Registrar, ver y enviar borradores | Sí | No |
| Revisar propuestas enviadas | Sí | Solo de sus proyectos |
| Aprobar o rechazar | No | Solo propuestas enviadas de sus proyectos |

## Casos de uso y aceptación

### Acceso y elección de cliente

- Tras iniciar sesión con Supabase Auth, el usuario ve solo sus organizaciones activas y el rol que tiene en cada una. Si hay varias, elige una antes de consultar proyectos. Si hay una, se selecciona automáticamente.
- Una sesión válida sin membresías activas muestra un estado sin acceso a proyectos y permite cerrar sesión. Una sesión inválida produce 401.
- La agencia puede elegir entre los clientes de la organización seleccionada. Si no existen clientes, la lista está vacía y no se puede crear el proyecto. El rol cliente recibe 403 al consultar el directorio. Una organización ajena o una membresía revocada produce 404.

### Proyectos y cambios

1. **Acordar la base.** La agencia crea un proyecto con nombre, cliente, presupuesto en EUR y fecha de entrega. El detalle muestra la base y los valores vigentes, inicialmente iguales. Un cliente ajeno a la organización produce 404 y ningún alta.
2. **Proponer.** La agencia registra título, alcance, coste adicional en céntimos y días naturales adicionales. Se admite cero en ambos campos para dejar constancia de cambios sin impacto. Un importe negativo, una fracción de día o un texto vacío producen 422. Solo la agencia ve el borrador.
3. **Enviar.** La agencia envía el borrador una vez. El cliente asignado puede consultar la propuesta completa y su historial. El presupuesto y la entrega siguen intactos. Nadie puede modificar la propuesta enviada.
4. **Decidir.** El cliente asignado aprueba o rechaza una propuesta enviada. Rechazar exige un motivo y conserva los totales. Aprobar suma ambos incrementos exactamente una vez. Dos decisiones concurrentes dejan un único resultado y la segunda obtiene 409. Para renegociar se abre otra solicitud.
5. **Verificar.** Cada alta, envío y decisión registra actor, hora del servidor y datos del hecho. El historial es cronológico e inmutable. Un fallo de auditoría revierte toda la operación.
6. **Aislar.** Con dos organizaciones y dos clientes de la primera, comprobar listas, detalle, solicitudes, decisiones e historial. Un cliente solo encuentra sus proyectos. Un identificador ajeno o un borrador oculto da 404, incluso cambiando la ruta manualmente. Un cliente no puede crear ni enviar. La agencia no puede decidir.

## Ejemplo de aceptación

Para 2.000 € y entrega el 10 de mayo, aprobar 350 € y tres días deja 2.350 € y entrega el 13 de mayo. Rechazar otra solicitud de 100 € y un día mantiene esos valores.

## Cobertura y límites

La CI del repositorio original completó 70 ejecuciones entre Next.js y Workers. Incluye pruebas de navegador con ambos roles y comprobaciones directas de la base de datos. El [README](../README.md#verificación-reproducible) explica cómo reproducirlas con datos ficticios.

Los importes se expresan en EUR y los incrementos de plazo en días naturales. El MVP conserva la base original y las decisiones definitivas. No ofrece reasignación de proyectos ni edición de propuestas enviadas.

Fuera del MVP quedan facturación, firma electrónica, archivos, invitaciones, notificaciones y conversiones de moneda.
