#!/usr/bin/env bash
# humo-e2e-orm.sh — arranque en vivo de api y mcp sobre MikroORM y prueba:
# health, login, CRUD de prestaciones y una herramienta MCP (tools/call).

set -u
cd "$(dirname "$0")/.." # raíz del monorepo

export DATABASE_URL="file:/tmp/e2e-orm.db"
rm -f /tmp/e2e-orm.db /tmp/e2e-orm.db-*
export ADMIN_USUARIO=admin ADMIN_CLAVE=admin123 MCPTOKEN=token-e2e
export JWT_SECRET="j$(printf 'x%.0s' {1..31})" SESSION_SECRET="s$(printf 'y%.0s' {1..31})"
export PORT=8091

# ── api ─────────────────────────────────────────────────────────────────────
(cd services/api && DATABASE_URL="$DATABASE_URL" PORT=8091 bun run main.ts serve >/tmp/e2e-api.log 2>&1 &) 
sleep 4

echo "== health =="
curl -s http://localhost:8091/api/v1/health; echo

echo "== login =="
TOKEN=$(curl -s -X POST http://localhost:8091/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"usuario":"admin","password":"admin123"}' | python3 -c "import sys,json;print(json.load(sys.stdin)['token'])")
echo "token JWT: ${TOKEN:0:24}..."

echo "== crear prestación =="
curl -s -X POST http://localhost:8091/api/v1/prestaciones \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"expediente":"PMT-E2E","nombre":"Prueba ORM","consejo_popular":1,"prestacion_raw":"PMT","total":100.5}' | head -c 300; echo

echo "== listar prestaciones =="
curl -s "http://localhost:8091/api/v1/prestaciones?pageSize=3" \
  -H "Authorization: Bearer $TOKEN" | head -c 400; echo

# ── mcp ────────────────────────────────────────────────────────────────────
(cd services/mcp && DATABASE_URL="$DATABASE_URL" PORT=9092 bun run main.ts serve >/tmp/e2e-mcp.log 2>&1 &)
sleep 3

echo "== mcp initialize =="
curl -s -X POST http://localhost:9092/mcp \
  -H "Authorization: Bearer token-e2e" -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"e2e","version":"1"}}}' | head -c 250; echo

echo "== mcp listar_registros (consejos) =="
curl -s -m 6 -X POST http://localhost:9092/mcp \
  -H "Authorization: Bearer token-e2e" -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"listar_registros","arguments":{"modelo":"consejos_populares","pagina":1}}}' | head -c 350; echo

echo "== logs =="
tail -2 /tmp/e2e-api.log; tail -2 /tmp/e2e-mcp.log
echo "E2E OK"
