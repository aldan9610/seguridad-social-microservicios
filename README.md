# seguridad-social-microservicios

Port de TypeScript (estricto) del monolito [seguridad-social-go](https://github.com/aldan9610/seguridad-social-go): sistema de Seguridad Social del municipio Puerto Padre (SAF, prestaciones, módulo alimentario, agenda, inventario, mapa, tutoriales).

## Estructura del monorepo (workspaces de Bun)

```
packages/nucleo/     ← biblioteca compartida (no se despliega):
                       23 modelos, validación, reglas de negocio (hooks),
                       matriz de permisos, auditoría LogEntry, auth
                       (bcrypt + JWT + sesiones HMAC), semillas, DDL/migraciones
services/api/        ← REST para la app Android (Hono): CRUD, Excel, OpenAPI
services/mcp/        ← servidor MCP para agentes de IA (JSON-RPC streamable)
services/web/        ← web pública (SvelteKit + Tailwind)
services/panel/      ← panel de administración estilo Django (SvelteKit)
```

## Stack

- **Bun** (runtime + gestor de paquetes + pruebas), **TypeScript** en modo `strict`
- **Hono** en api y mcp; **SvelteKit 2 + Tailwind** en web y panel
- **SQLite** local (`bun:sqlite`) ↔ **Turso** (libSQL) en producción, misma interfaz
- Capa SQL propia generada desde los metadatos (igual que el `repo/` de Go)
- Migraciones idempotentes por CLI (nunca al arranque de cada función)

## Comandos

```bash
bun install          # instala todo el monorepo
bun test             # pruebas de todos los paquetes
```

## Variables de entorno

| Variable | Dónde | Uso |
|---|---|---|
| `DATABASE_URL` | api, mcp, web, panel | `data/seguridad-social.db` (local) o `libsql://…` (Turso) |
| `DATABASE_AUTH_TOKEN` | api, mcp, web, panel | token de Turso |
| `JWT_SECRET` / `SESSION_SECRET` | todos | firmas de tokens y cookies (32+ bytes) |
| `ADMIN_USUARIO` / `ADMIN_CLAVE` | scripts de siembra | primer administrador |

## Estado

- [x] F0 — `nucleo` completo + 22 pruebas verdes
- [ ] F1 — `services/api`
- [ ] F2 — `services/mcp`
- [ ] F3 — `services/web`
- [ ] F4 — `services/panel`
- [ ] F5 — vercel.json por servicio + README de deploy + prueba humo
