import type { IncomingMessage, ServerResponse } from "node:http";
import { ZodError } from "zod";

import { ApiError, payloadTooLarge } from "./errors.js";
import type { RequestContext } from "./context.js";
import type { ApiEnv } from "../env.js";
import type { Logger } from "../logger.js";
import type { db } from "@scalyns/db";
import { assertDemoRoute } from "../../modules/demo/demo.policy.js";

type Handler = (context: RequestContext) => Promise<unknown> | unknown;

interface Route {
  handler: Handler;
  method: string;
  pattern: RegExp;
  paramNames: string[];
}

export class Router {
  private readonly routes: Route[] = [];

  add(method: string, path: string, handler: Handler): void {
    const paramNames: string[] = [];
    const pattern = new RegExp(
      `^${path
        .split("/")
        .map((part) => {
          if (part.startsWith(":")) {
            paramNames.push(part.slice(1));
            return "([^/]+)";
          }

          return part;
        })
        .join("/")}$`,
    );

    this.routes.push({ handler, method, pattern, paramNames });
  }

  async handle(request: IncomingMessage, response: ServerResponse, options: { db: typeof db; env: ApiEnv; logger: Logger }) {
    const url = new URL(request.url ?? "/", "http://localhost");
    const route = this.match(request.method ?? "GET", url.pathname);

    if (!route) {
      sendJson(response, 404, { error: "not_found" });
      return;
    }

    try {
      if (options.env.demoMode) assertDemoRoute(request.method ?? "GET", url.pathname, options.env.demoApp);
      const result = await route.handler({
        db: options.db,
        env: options.env,
        logger: options.logger,
        params: route.params,
        request,
        response,
        url,
      });

      if (!response.writableEnded) {
        sendJson(response, 200, result ?? { ok: true });
      }
    } catch (error) {
      handleError(response, error, options.logger);
    }
  }

  private match(method: string, pathname: string): { handler: Handler; params: Record<string, string> } | undefined {
    for (const route of this.routes) {
      if (route.method !== method) {
        continue;
      }

      const match = route.pattern.exec(pathname);

      if (!match) {
        continue;
      }

      const params = Object.fromEntries(route.paramNames.map((name, index) => [name, decodeURIComponent(match[index + 1] ?? "")]));

      return { handler: route.handler, params };
    }

    return undefined;
  }
}

export async function readJson(request: IncomingMessage, maxBytes = 1_000_000): Promise<unknown> {
  const raw = await readRawBody(request, maxBytes);

  if (!raw) {
    return {};
  }

  return JSON.parse(raw);
}

export async function readRawBody(request: IncomingMessage, maxBytes = 1_000_000): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;

  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.byteLength;
    if (size > maxBytes) throw payloadTooLarge();
    chunks.push(buffer);
  }

  if (chunks.length === 0) {
    return "";
  }

  return Buffer.concat(chunks).toString("utf8");
}

export function sendJson(response: ServerResponse, status: number, payload: unknown, headers: Record<string, string | string[]> = {}) {
  response.writeHead(status, { "content-type": "application/json", ...headers });
  response.end(JSON.stringify(payload));
}

function handleError(response: ServerResponse, error: unknown, logger: Logger) {
  if (error instanceof ApiError) {
    sendJson(response, error.status, { error: error.code, message: error.message, ...(error.details ? { details: error.details } : {}) });
    return;
  }

  if (error instanceof ZodError) {
    sendJson(response, 400, { error: "validation_error", issues: error.issues });
    return;
  }

  if (isMissingDatabaseColumnError(error)) {
    logger.error("Database schema is out of date", error);
    sendJson(response, 503, { error: "database_schema_out_of_date", message: "database_schema_out_of_date" });
    return;
  }

  logger.error("Unhandled API error", error);
  sendJson(response, 500, { error: "internal_server_error" });
}

function isMissingDatabaseColumnError(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && "code" in error && (error as { code?: unknown }).code === "42703");
}
