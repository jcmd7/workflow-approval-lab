import { createServer } from "node:http";
import { parseArgs } from "node:util";
import { resolve } from "node:path";

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export function fields(value, allowed, required = allowed) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !allowed.includes(key)) ||
    required.some((key) => !(key in value))
  )
    throw new HttpError(400, "Unexpected or missing request fields.");
  return value;
}
export async function json(request) {
  if (request.headers["content-type"]?.split(";")[0] !== "application/json")
    throw new HttpError(415, "Use application/json.");
  let size = 0,
    chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 16_384)
      throw new HttpError(413, "Request exceeds the 16 KiB lab limit.");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "Invalid JSON.");
  }
}
export function send(response, status, data) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(JSON.stringify(data));
}
export function options(defaultPort) {
  const { values } = parseArgs({
    options: {
      port: { type: "string", default: String(defaultPort) },
      db: { type: "string" },
      provider: { type: "string" },
    },
  });
  const port = Number(values.port);
  if (!Number.isInteger(port) || port < 0 || port > 65535 || !values.db)
    throw new Error("Pass --db PATH and a valid --port.");
  return { ...values, port, db: resolve(values.db) };
}
export async function serve(handler, port, close) {
  const server = createServer(async (request, response) => {
    try {
      const expected = `127.0.0.1:${server.address().port}`;
      if (
        request.headers.host !== expected ||
        (request.headers.origin &&
          request.headers.origin !== `http://${expected}`)
      )
        throw new HttpError(
          403,
          "This local lab accepts only its loopback host and same-origin requests.",
        );
      await handler(
        request,
        response,
        new URL(request.url, `http://${expected}`),
      );
    } catch (error) {
      if (!response.headersSent)
        send(response, error.status || 400, {
          error: error.message || "Lab request failed.",
        });
      else response.destroy();
    }
  });
  server.requestTimeout = 5000;
  server.headersTimeout = 5000;
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  const url = `http://127.0.0.1:${server.address().port}`;
  console.log(JSON.stringify({ ready: true, url }));
  const shutdown = () =>
    server.close(() => {
      close();
      process.exit(0);
    });
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
  return server;
}
export function providerUrl(raw) {
  const url = new URL(raw);
  if (
    url.protocol !== "http:" ||
    url.hostname !== "127.0.0.1" ||
    !url.port ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    throw new Error(
      "The provider must be a loopback HTTP origin with an explicit port.",
    );
  return url.origin;
}
