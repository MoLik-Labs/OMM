import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { readFile } from "node:fs/promises";
import { timingSafeEqual } from "node:crypto";
import { catalog } from "./catalog.js";
import { DomainError, DraftStore, limits, validId } from "./store.js";
import type { Bootstrap } from "./contracts.js";

export const MAX_BODY_BYTES = 96 * 1024;
export const MAX_BACKUP_BYTES = 4 * 1024 * 1024;
export interface ServerOptions {
  token: string | null;
  readOnly: boolean;
  store: DraftStore;
}
const CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
const assets: Record<string, [string, string]> = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/style.css": ["style.css", "text/css; charset=utf-8"],
  "/mark.svg": ["mark.svg", "image/svg+xml"],
};
function matches(a: string, b: string): boolean {
  const left = Buffer.from(a),
    right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
function authorized(request: IncomingMessage, token: string): boolean {
  const value = request.headers.authorization ?? "";
  const bearer = /^Bearer (\S+)$/i.exec(value)?.[1];
  if (bearer) return matches(bearer, token);
  const basic = /^Basic ([A-Za-z0-9+/]+={0,2})$/i.exec(value)?.[1];
  if (!basic) return false;
  return matches(Buffer.from(basic, "base64").toString("utf8"), `omm:${token}`);
}
function json(response: ServerResponse, status: number, value: unknown): void {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
  });
  response.end(JSON.stringify(value));
}
function readJson(
  request: IncomingMessage,
  maximum = MAX_BODY_BYTES,
): Promise<unknown> {
  if (
    request.headers["content-type"]?.split(";")[0]?.trim().toLowerCase() !==
    "application/json"
  )
    throw new DomainError(415, "Use application/json.");
  return new Promise((resolve, reject) => {
    let size = 0,
      failed = false;
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => {
      if (failed) return;
      size += chunk.length;
      if (size > maximum) {
        failed = true;
        chunks.length = 0;
        reject(new DomainError(413, "Request body too large."));
        return;
      }
      chunks.push(chunk);
    });
    request.once("aborted", () =>
      reject(new DomainError(400, "Request interrupted.")),
    );
    request.on("error", () =>
      reject(new DomainError(400, "Request interrupted.")),
    );
    request.on("end", () => {
      if (failed) return;
      try {
        resolve(
          JSON.parse(
            new TextDecoder("utf-8", { fatal: true }).decode(
              Buffer.concat(chunks),
            ),
          ) as unknown,
        );
      } catch {
        reject(new DomainError(400, "Invalid JSON."));
      }
    });
  });
}
function sameOrigin(request: IncomingMessage): boolean {
  const origin = request.headers.origin;
  if (!origin) return /^Bearer /i.test(request.headers.authorization ?? "");
  const host = request.headers.host;
  return origin === `https://${host}` || origin === `http://${host}`;
}
export function validateCredential(token: string | null): void {
  if (!token || !/^[A-Za-z0-9_-]{32,256}$/.test(token))
    throw new Error(
      "Set a private OMM_ADMIN_TOKEN with 32-256 URL-safe characters.",
    );
}
export async function buildServer(options: ServerOptions) {
  if (!options.readOnly) validateCredential(options.token);
  if (
    options.readOnly &&
    (options.store.file !== null || options.store.list().length > 0)
  )
    throw new Error("Public preview must not use persistent storage.");
  const files = new Map<string, { body: Buffer; type: string }>();
  for (const [route, [name, type]] of Object.entries(assets)) {
    files.set(route, {
      body: await readFile(new URL(`./public/${name}`, import.meta.url)),
      type,
    });
  }
  let inFlight = 0;
  let restoring = false;
  const onRequest = (request: IncomingMessage, response: ServerResponse) => {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Content-Security-Policy", CSP);
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("X-Frame-Options", "DENY");
    response.setHeader("Referrer-Policy", "no-referrer");
    if (inFlight >= 32) {
      response.setHeader("Connection", "close");
      request.resume();
      json(response, 503, { error: "Server busy. Retry manually." });
      return;
    }
    ++inFlight;
    response.once("close", () => {
      --inFlight;
    });
    const handle = async () => {
      const url = new URL(request.url ?? "/", "http://omm.invalid");
      const method = request.method ?? "";
      if (
        url.pathname === "/health" &&
        (method === "GET" || method === "HEAD")
      ) {
        json(response, 200, { status: "ok" });
        return;
      }
      if (!options.readOnly && !authorized(request, options.token!)) {
        response.setHeader(
          "WWW-Authenticate",
          'Basic realm="OMM TypeScript preview", charset="UTF-8"',
        );
        json(response, 401, { error: "Authentication required." });
        return;
      }
      if (method !== "GET" && method !== "HEAD") {
        if (options.readOnly)
          throw new DomainError(403, "Public design preview is read-only.");
        if (!sameOrigin(request))
          throw new DomainError(
            403,
            "Same-origin request required. CLI clients must use Bearer authentication.",
          );
      }
      if ((method === "GET" || method === "HEAD") && files.has(url.pathname)) {
        const asset = files.get(url.pathname)!;
        response.writeHead(200, {
          "Content-Type": asset.type,
          "Content-Length": asset.body.length,
        });
        response.end(method === "HEAD" ? undefined : asset.body);
        return;
      }
      if (method === "GET" && url.pathname === "/api/bootstrap") {
        const bootstrap: Bootstrap = {
          schema_version: 1,
          edition: "TypeScript preview",
          read_only: options.readOnly,
          persistent: options.store.file !== null,
          execution_enabled: false,
          constraints: limits,
          catalog,
        };
        json(response, 200, bootstrap);
        return;
      }
      if (method === "GET" && url.pathname === "/api/drafts") {
        json(response, 200, { drafts: options.store.list() });
        return;
      }
      if (method === "GET" && url.pathname === "/api/drafts/backup") {
        response.setHeader(
          "Content-Disposition",
          'attachment; filename="omm-drafts-backup.json"',
        );
        json(response, 200, options.store.backup());
        return;
      }
      if (method === "POST" && url.pathname === "/api/drafts/restore") {
        if (restoring)
          throw new DomainError(
            503,
            "Another restore is in progress. Retry manually.",
          );
        restoring = true;
        try {
          const data = await readJson(request, MAX_BACKUP_BYTES);
          const drafts = await options.store.restore(data);
          json(response, 200, { drafts, imported: drafts.length });
        } finally {
          restoring = false;
        }
        return;
      }
      const id = /^\/api\/drafts\/([^/]+)$/.exec(url.pathname)?.[1];
      if (id && validId(id)) {
        if (method === "GET") {
          json(response, 200, options.store.get(id));
          return;
        }
        if (method === "PUT") {
          const body = await readJson(request);
          if (!body || typeof body !== "object" || Array.isArray(body))
            throw new DomainError(400, "Invalid draft request.");
          const input = body as Record<string, unknown>;
          if (
            Object.keys(input).some(
              (k) =>
                !["title", "task", "workflow", "expected_revision"].includes(k),
            )
          )
            throw new DomainError(400, "Unknown draft fields.");
          json(
            response,
            200,
            await options.store.save(
              id,
              input.expected_revision as number,
              input,
            ),
          );
          return;
        }
        if (method === "DELETE") {
          const revision = url.searchParams.get("revision");
          if (!revision || !/^[1-9][0-9]*$/.test(revision))
            throw new DomainError(400, "Expected revision required.");
          await options.store.remove(id, Number(revision));
          json(response, 200, { removed: true });
          return;
        }
      }
      if (
        method !== "GET" &&
        method !== "HEAD" &&
        method !== "PUT" &&
        method !== "DELETE"
      ) {
        response.setHeader("Allow", "GET, HEAD, PUT, DELETE");
        throw new DomainError(405, "Method not supported.");
      }
      throw new DomainError(404, "Not found.");
    };
    void handle().catch((error) => {
      if (response.headersSent || response.destroyed) {
        response.destroy();
        return;
      }
      response.setHeader("Connection", "close");
      json(response, error instanceof DomainError ? error.status : 500, {
        error:
          error instanceof DomainError
            ? error.message
            : "Storage or server error. Your editor text has not been cleared.",
      });
    });
  };
  const server = createServer({ connectionsCheckingInterval: 1000 }, onRequest);
  server.requestTimeout = 10000;
  server.headersTimeout = 10000;
  server.keepAliveTimeout = 5000;
  server.maxConnections = 64;
  server.maxRequestsPerSocket = 100;
  return server;
}
