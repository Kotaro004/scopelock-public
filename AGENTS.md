# SCOPELOCK · Codex y Claude Code

Leer README, producto, arquitectura y contrato antes de cambiar comportamiento. Cada fase se rige por los objetivos, entregables, exclusiones y comprobaciones del encargo vigente. Identificar esos límites antes de editar. La fase de base técnica cubre el arranque local. Una fase de contrato cubre especificaciones, documentación y sus pruebas. Implementar funcionalidad, conectar servicios o desplegar solo cuando el alcance de la fase lo autorice.

## Responsabilidad de archivos

| Área | Responsable funcional | Archivos |
| --- | --- | --- |
| Producto | Producto | docs/PRODUCT.md y criterios de aceptación |
| Backend | Lead backend | docs/ARCHITECTURE.md, docs/openapi.yaml y, cuando existan, app/api/, src/server/ y supabase/migrations/ |
| Interfaz | Frontend | app/ salvo api/, estilos y accesibilidad |
| Plataforma | Lead técnico | Configuraciones raíz, dependencias, README, .env.example y estas reglas |
| Calidad | Autor del cambio con revisión del área | tests/ y e2e/ |

Ambos agentes siguen el mismo reparto. Delimitar archivos antes de editar, revisar git status y conservar cambios ajenos. Coordinar cambios de contrato entre áreas. CLAUDE.md importa este archivo para evitar reglas divergentes.

## Convenciones y verificación

- TypeScript estricto, nombres de código en inglés y textos en español. Componentes de servidor por defecto. No introducir módulos de Node sin validar compatibilidad con Workers.
- Mantener OpenAPI y casos de aceptación sincronizados. Validar entradas en servidor. Dinero en enteros, fechas de entrega sin hora y eventos en UTC.
- No confiar en identificadores de ruta, roles del navegador ni filtros de interfaz. Exigir RLS, claves compuestas y transacciones auditadas. No guardar secretos, tokens ni datos personales en logs o fixtures.
- Usar npm ci y versionar package-lock.json. No editar salidas generadas. Ejecutar las comprobaciones del README aplicables a la fase (typecheck y Vitest para contrato) antes de entregar e indicar fallos o pruebas omitidas.
- Vitest para contrato y lógica, Playwright para flujos de usuario. Al añadir persistencia, probar RLS con organizaciones y cuentas distintas, concurrencia y reversión. Un mock de permisos no verifica RLS.
- Trabajar en ramas temáticas con commits descriptivos. Informar de cambios, supuestos, riesgos y pendientes.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
