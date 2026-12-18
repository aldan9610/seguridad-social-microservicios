# seguridad-social-microservicios

Port de TypeScript (estricto) del monolito [seguridad-social-go](https://github.com/aldan9610/seguridad-social-go): sistema de Seguridad Social del municipio Puerto Padre (SAF, prestaciones, módulo alimentario, agenda, inventario, mapa, tutoriales).

## Estructura del monorepo (workspaces de Bun)

```
packages/nucleo/     ← biblioteca compartida (no se despliega)
                     23 modelos + validación + reglas de negocio (hooks)
                     + matriz de permisos + auditoría LogEntry + auth
                     (bcrypt + JWT + sesiones HMAC) + semillas
                     + persistencia MikroORM (entidades dinámicas,
                       EntityManager/QueryBuilder, SchemaGenerator)
services/api/        ← REST para la app Android (Hono): CRUD, Excel, OpenAPI
services/mcp/        ← servidor MCP para agentes de IA (JSON-RPC streamable)
services/web/        ← web pública (SvelteKit + Tailwind): dashboard,
                       listados, mapa Leaflet, tutoriales
services/panel/      ← panel de administración estilo Django (SvelteKit):
                       changelist, formularios, historial, permisos
```

**Reglas de arquitectura:** web/panel/mcp **no llaman a la api por HTTP** — importan `nucleo` y trabajan directo contra la BD (1 invocación por acción). La api es la única puerta REST para el móvil. El dominio tiene una única fuente de verdad.

## Stack

| Capa | Tecnología |
|---|---|
| Lenguaje | TypeScript `strict` |
| Runtime | Bun (runtime + paquetes + pruebas); web/panel se construyen con Vite y corren en Node 22 en Vercel |
| Servidores | Hono (api, mcp) · SvelteKit 2 (web, panel) |
| ORM | **MikroORM 7** (driver `@mikro-orm/libsql`): entidades generadas dinámicamente con `EntitySchema` desde los metadatos de los 23 modelos; migraciones con su SchemaGenerator |
| BD | SQLite local ↔ Turso (libSQL) en producción, mismo driver |
| Estilos | Tailwind CSS 4 · Mapa: Leaflet · Excel: ExcelJS |

## Comandos

```bash
bun install                                  # instala todo el monorepo
bun test                                     # 38 pruebas (nucleo 22, api 8, mcp 8)
bun run --filter '@seguridad-social/api' dev     # api en :8081 (migra y siembra)
bun run --filter '@seguridad-social/mcp' dev     # mcp en :9092
bun --cwd services/web run dev                   # web en :5173
bun --cwd services/panel run dev                 # panel en :5174

# contra la BD de producción (Turso):
DATABASE_URL=libsql://… DATABASE_AUTH_TOKEN=… \
  bun run services/api/main.ts migrar        # aplica el DDL (idempotente)
DATABASE_URL=libsql://… DATABASE_AUTH_TOKEN=… \
  bun run services/api/main.ts sembrar       # semillas (consejos, roles, admin)
```

## Despliegue en Vercel (plan Hobby, 4 proyectos)

Cada carpeta de `services/` es **un proyecto Vercel independiente** desde este mismo repositorio:

| Proyecto | Root Directory | Build | Runtime |
|---|---|---|---|
| `seguridad-social-api` | `services/api` | auto (preset Bun) | Bun (`vercel.json` → `bunVersion: 1.x`, entrada `server.ts` con `Bun.serve()`) |
| `seguridad-social-mcp` | `services/mcp` | auto (preset Bun) | Bun (idem) |
| `seguridad-social-web` | `services/web` | auto (SvelteKit) | Node 22 (`@sveltejs/adapter-vercel`) |
| `seguridad-social-panel` | `services/panel` | auto (SvelteKit) | Node 22 (idem) |

Pasos:

1. `bunx vercel login`.
2. En cada servicio: `bunx vercel link --project <nombre>` (o crea los 4 proyectos desde el dashboard con **Root Directory** = carpeta del servicio; Vercel detecta el monorepo por el `bun.lock`).
3. Configura las variables de entorno de cada proyecto (ver `.env.example`): `DATABASE_URL` (Turso), `DATABASE_AUTH_TOKEN`, `JWT_SECRET`, `SESSION_SECRET`; en api además `ADMIN_USUARIO`/`ADMIN_CLAVE` si vas a sembrar desde allí; en mcp `MCPTOKEN`.
4. Aplica migraciones y semillas contra Turso una sola vez con el CLI del api (comandos de arriba) — **nunca al arranque de las funciones**. La migración usa el SchemaGenerator de MikroORM (idempotente: BD vacía → `create`, con tablas → `update` seguro sin borrar nada).
5. `bunx vercel deploy --prod` en cada servicio (o simplemente `git push`: conecta los proyectos al repo de GitHub).

Free tier: 4 proyectos caben sin problema (bundles ~1–4 MB, invocaciones bajas). Turso free: 5 GB, 500 M lecturas/mes.

## Cliente MCP (Claude Desktop / Cursor / agente)

```
URL:      https://<seguridad-social-mcp>.vercel.app/mcp
Headers:  Authorization: Bearer <MCPTOKEN>
```

Herramientas: `listar_modelos`, `esquema_modelo`, `listar_registros`, `obtener_registro`, `crear_registro`, `actualizar_registro`, `eliminar_registro`, `historial_reciente`, `historial_objeto`, `estado_sistema`. El agente actúa con el rol `AGENTE_IA` (CRUD de los modelos de dominio; usuarios/roles/permisos vetados) y toda operación queda en el historial con el actor `agente-ia`.

## API REST (app Android)

```
POST   /api/v1/auth/login            → {token, refresh_token, usuario}
POST   /api/v1/auth/refresh          → rotación de refresco
GET    /api/v1/auth/me · /permisos   → matriz de permisos efectivos
GET    /api/v1/modelos               → metadatos de los 23 modelos
GET    /api/v1/{recurso}             → listado (?q= &page= &page_size= &order= &filtros &actualizado_desde=)
POST   /api/v1/{recurso}             → crear (422 con errores de validación)
GET/PUT/PATCH/DELETE /api/v1/{recurso}/{id}   → detalle/parcial/baja
GET    /api/v1/{recurso}/exportar.xlsx · POST …/importar.xlsx
GET    /api/v1/health · /docs · /openapi.json
```

Concurrencia optimista: `ETag` derivado de `actualizado_en`; `If-Match` desigual → `412` con el ETag vigente.

## Estado

- [x] F0 — nucleo + 22 pruebas
- [x] F1 — api + 8 pruebas
- [x] F2 — mcp + 8 pruebas
- [x] F3 — web (humo e2e verde)
- [x] F4 — panel (humo e2e verde)
- [x] F5 — README de deploy + `.env.example`
- [x] F6 — **MikroORM 7 como ORM real** (`@mikro-orm/libsql`): entidades dinámicas desde los metadatos, Repo sobre `EntityManager`/QueryBuilder, migraciones con SchemaGenerator, fachada `BD` para SQL puntual; 38/38 pruebas, builds web/panel y binarios AOT api/mcp verificados
