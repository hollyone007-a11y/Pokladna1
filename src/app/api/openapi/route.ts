import { NextResponse } from "next/server";

/** Machine-readable OpenAPI 3.1 description of the public API. */
const spec = {
  openapi: "3.1.0",
  info: {
    title: "Workforce API",
    version: "1.0.0",
    description: "Учёт рабочего времени с авторизацией через Telegram.",
  },
  servers: [{ url: "/" }],
  paths: {
    "/api/auth/telegram": {
      post: { summary: "Login via Telegram Login Widget", responses: { "200": { description: "OK" } } },
    },
    "/api/auth/dev-login": {
      post: { summary: "Demo login (when enabled)", responses: { "200": { description: "OK" } } },
    },
    "/api/auth/logout": { post: { summary: "Logout", responses: { "200": { description: "OK" } } } },
    "/api/auth/me": { get: { summary: "Current user", responses: { "200": { description: "OK" } } } },
    "/api/shifts/start": { post: { summary: "Start a shift (GPS required)", responses: { "200": { description: "OK" } } } },
    "/api/shifts/stop": { post: { summary: "Stop the open shift", responses: { "200": { description: "OK" } } } },
    "/api/shifts/active": { get: { summary: "Current open shift", responses: { "200": { description: "OK" } } } },
    "/api/shifts": { get: { summary: "Shift history", responses: { "200": { description: "OK" } } } },
    "/api/sites": {
      get: { summary: "List sites", responses: { "200": { description: "OK" } } },
      post: { summary: "Create site (MANAGER+)", responses: { "201": { description: "Created" } } },
    },
    "/api/workers": {
      get: { summary: "List workers (MANAGER+)", responses: { "200": { description: "OK" } } },
      post: { summary: "Create worker (ADMIN)", responses: { "201": { description: "Created" } } },
    },
    "/api/workers/{id}": { get: { summary: "Worker card (MANAGER+)", responses: { "200": { description: "OK" } } } },
    "/api/admin/stats": { get: { summary: "Dashboard metrics (MANAGER+)", responses: { "200": { description: "OK" } } } },
    "/api/payments": { post: { summary: "Create payment (MANAGER+)", responses: { "201": { description: "Created" } } } },
    "/api/tasks": {
      get: { summary: "List tasks", responses: { "200": { description: "OK" } } },
      post: { summary: "Create task (MANAGER+)", responses: { "201": { description: "Created" } } },
    },
    "/api/export/hours": { get: { summary: "Export hours to XLSX (MANAGER+)", responses: { "200": { description: "OK" } } } },
  },
} as const;

export function GET() {
  return NextResponse.json(spec);
}
