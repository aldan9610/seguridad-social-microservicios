// openapi.ts — documentación generada desde el registro de modelos: contrato
// OpenAPI 3.0 en /openapi.json y página de referencia en /docs (sin CDN ni
// dependencias externas).

import type { Model } from "@seguridad-social/nucleo";
import type { Depos } from "./app.js";

type SpecOp = Record<string, unknown>;

function op(
  resumen: string,
  tag: string,
  extra: SpecOp = {},
): SpecOp {
  return {
    tags: [tag],
    summary: resumen,
    responses: {
      "200": { description: "OK", content: { "application/json": { schema: { type: "object" } } } },
      "401": { description: "No autenticado" },
      "403": { description: "Permiso denegado" },
    },
    ...extra,
  };
}

const PARAM_ID = {
  name: "id",
  in: "path",
  required: true,
  schema: { type: "integer" },
};

const PARAMS_LISTA = [
  { name: "q", in: "query", schema: { type: "string" }, description: "Búsqueda textual en los campos buscables" },
  { name: "page", in: "query", schema: { type: "integer", default: 1 } },
  { name: "page_size", in: "query", schema: { type: "integer", default: 50, maximum: 500 } },
  { name: "order", in: "query", schema: { type: "string" }, description: "Columnas con prefijo - para descendente" },
  {
    name: "actualizado_desde",
    in: "query",
    schema: { type: "string", format: "date-time" },
    description: "Sincronización incremental: filas con actualizado_en >= valor",
  },
];

function opLista(m: Model): SpecOp {
  return op(`Listar ${m.namePlural}`, m.app, {
    parameters: PARAMS_LISTA,
  });
}

function opCrear(m: Model): SpecOp {
  return op(`Crear ${m.name}`, m.app, {
    requestBody: {
      required: true,
      content: {
        "application/json": {
          schema: { type: "object", additionalProperties: true },
        },
      },
    },
    responses: {
      "201": { description: "Creado (incluye cabecera ETag)" },
      "422": { description: "Errores de validación" },
    },
  });
}

/** Contrato OpenAPI 3.0 generado desde el registro. */
export function openapiJSON(d: Depos): Record<string, unknown> {
  const paths: Record<string, unknown> = {};

  paths["/api/v1/health"] = {
    get: { tags: ["sistema"], summary: "Estado del servicio", responses: { "200": { description: "OK" } } },
  };
  paths["/api/v1/auth/login"] = {
    post: {
      tags: ["auth"],
      summary: "Login (usuario + password) → par de tokens",
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              required: ["usuario", "password"],
              properties: { usuario: { type: "string" }, password: { type: "string" } },
            },
          },
        },
      },
      responses: { "200": { description: "token + refresh_token + usuario" }, "401": { description: "Credenciales inválidas" } },
    },
  };
  paths["/api/v1/auth/refresh"] = {
    post: {
      tags: ["auth"],
      summary: "Rotación de token de refresco",
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              required: ["refresh_token"],
              properties: { refresh_token: { type: "string" } },
            },
          },
        },
      },
      responses: { "200": { description: "token + refresh_token nuevos" }, "401": { description: "Refresco inválido" } },
    },
  };
  paths["/api/v1/auth/me"] = {
    get: { tags: ["auth"], summary: "Usuario autenticado + matriz de permisos", responses: { "200": { description: "OK" } } },
  };
  paths["/api/v1/auth/permisos"] = {
    get: { tags: ["auth"], summary: "Matriz de permisos efectivos por modelo", responses: { "200": { description: "OK" } } },
  };
  paths["/api/v1/modelos"] = {
    get: { tags: ["meta"], summary: "Metadatos de los 23 modelos", responses: { "200": { description: "OK" } } },
  };

  for (const m of d.svc.registry().all()) {
    const base = `/api/v1/${m.key}`;
    paths[base] = {
      get: opLista(m),
      ...(m.soloLectura ? {} : { post: opCrear(m) }),
    };
    paths[`${base}/{id}`] = {
      get: op(`Obtener ${m.name}`, m.app, { parameters: [PARAM_ID], responses: {
        "200": { description: "OK", headers: { ETag: { schema: { type: "string" } } } },
        "304": { description: "Sin cambios (If-None-Match)" },
        "404": { description: "No encontrado" },
      } }),
      ...(m.soloLectura
        ? {}
        : {
            put: op(`Reemplazar (parcial) ${m.name}`, m.app, {
              parameters: [{ ...PARAM_ID }, {
                name: "If-Match",
                in: "header",
                schema: { type: "string" },
                description: "ETag previo; desigual → 412 (concurrencia optimista)",
              }],
              requestBody: { required: true, content: { "application/json": { schema: { type: "object", additionalProperties: true } } } },
            }),
            patch: { $ref: `#/paths/~1api~1v1~1${m.key}~1{id}~put` } as never,
            delete: op(`Eliminar ${m.name}`, m.app, {
              parameters: [{ ...PARAM_ID }, {
                name: "If-Match",
                in: "header",
                schema: { type: "string" },
              }],
            }),
          }),
    };
    paths[`${base}/exportar.xlsx`] = {
      get: op(`Exportar ${m.namePlural} a Excel`, m.app, {
        responses: {
          "200": {
            description: "Libro .xlsx",
            content: {
              "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": {
                schema: { type: "string", format: "binary" },
              },
            },
          },
        },
      }),
    };
    if (!m.soloLectura) {
      paths[`${base}/importar.xlsx`] = {
        post: op(`Importar ${m.namePlural} desde Excel (upsert por id)`, m.app, {
          requestBody: {
            required: true,
            content: {
              "multipart/form-data": {
                schema: {
                  type: "object",
                  properties: { archivo: { type: "string", format: "binary" } },
                },
              },
            },
          },
        }),
      };
    }
  }

  return {
    openapi: "3.0.3",
    info: {
      title: "Seguridad Social API",
      version: "1.0.0",
      description:
        "API REST del sistema de Seguridad Social del municipio Puerto Padre. " +
        "CRUD de los modelos con permisos por rol, concurrencia optimista (If-Match), " +
        "sincronización incremental (?actualizado_desde=) y Excel de export/import.",
    },
    components: {
      securitySchemes: {
        bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
      },
    },
    security: [{ bearerAuth: [] }],
    paths,
  };
}

function esc(s: string): string {
  return s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

/** Página /docs: referencia legible de los modelos y enlaces al contrato. */
export function docsHTML(d: Depos): string {
  const grupos = new Map<string, Model[]>();
  for (const m of d.svc.registry().all()) {
    const g = grupos.get(m.app);
    if (g) g.push(m);
    else grupos.set(m.app, [m]);
  }
  const apps = [...grupos.entries()]
    .map(([app, modelos]) => {
      const tarjetas = modelos
        .map((m) => {
          const filas = m.fields
            .map(
              (f) =>
                `<tr><td><code>${esc(f.name)}</code></td><td>${esc(f.label)}</td><td>${esc(f.type)}</td><td>${f.required ? "✔" : ""}</td></tr>`,
            )
            .join("");
          const ro = m.soloLectura ? '<span class="ro">solo lectura</span>' : "";
          return `<details><summary><strong>${esc(m.icono)} ${esc(m.namePlural)}</strong> <code>/${esc(m.key)}</code> ${ro} — ${m.fields.length} campos</summary>
<table><thead><tr><th>Campo</th><th>Etiqueta</th><th>Tipo</th><th>Req.</th></tr></thead><tbody>${filas}</tbody></table></details>`;
        })
        .join("\n");
      return `<h2>${esc(app)}</h2>${tarjetas}`;
    })
    .join("\n");

  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Seguridad Social API — documentación</title>
<style>
  body { font-family: system-ui, sans-serif; max-width: 60rem; margin: 0 auto; padding: 1rem 1.25rem 4rem; color: #1f2937; }
  h1 { font-size: 1.6rem; } h2 { margin-top: 2rem; font-size: 1.25rem; color: #2f6f4f; }
  code { background: #f3f4f6; padding: .1rem .3rem; border-radius: .25rem; font-size: .9em; }
  table { border-collapse: collapse; width: 100%; margin: .5rem 0 1rem; }
  th, td { border: 1px solid #e5e7eb; padding: .35rem .5rem; text-align: left; font-size: .9rem; }
  th { background: #f9fafb; }
  summary { cursor: pointer; padding: .4rem 0; }
  .ro { background: #fef3c7; padding: .1rem .4rem; border-radius: .25rem; font-size: .8em; }
  .endpoint { background: #ecfdf5; border: 1px solid #a7f3d0; border-radius: .5rem; padding: .75rem 1rem; margin: .5rem 0; font-size: .95rem; }
</style></head><body>
<h1>🧾 Seguridad Social API</h1>
<p>API REST del sistema (CRUD de los 23 modelos, JWT, permisos por rol, concurrencia
optimista con <code>If-Match</code>, sincronización incremental con
<code>?actualizado_desde=</code> y Excel de export/import).</p>
<div class="endpoint"><strong>Contrato:</strong> <a href="/openapi.json"><code>/openapi.json</code></a> (OpenAPI 3.0)</div>
<div class="endpoint"><strong>Salud:</strong> <code>GET /api/v1/health</code> · <strong>Login:</strong> <code>POST /api/v1/auth/login</code> · <strong>Permiso denegado:</strong> 403 · <strong>Conflicto de versión:</strong> 412</div>
<div class="endpoint"><strong>CRUD:</strong> <code>GET/POST /api/v1/{recurso}</code>, <code>GET/PUT/PATCH/DELETE /api/v1/{recurso}/{id}</code>,
<code>GET /api/v1/{recurso}/exportar.xlsx</code>, <code>POST /api/v1/{recurso}/importar.xlsx</code></div>
${apps}
</body></html>`;
}
