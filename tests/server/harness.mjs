import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../../", import.meta.url));
export async function start(kind, db, provider) {
  const child = spawn(
    process.execPath,
    [
      `server/${kind}.mjs`,
      "--port",
      "0",
      "--db",
      db,
      ...(provider ? ["--provider", provider] : []),
    ],
    { cwd: root, stdio: ["ignore", "pipe", "pipe"] },
  );
  let output = "",
    errors = "";
  child.stderr.on("data", (chunk) => (errors += chunk));
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("Server readiness timed out: " + errors));
    }, 10000);
    child.stdout.on("data", (chunk) => {
      output += chunk;
      for (const line of output.split("\n")) {
        try {
          const value = JSON.parse(line);
          if (value.ready) {
            clearTimeout(timer);
            resolve(value.url);
            return;
          }
        } catch {}
      }
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`Server exited before readiness (${code}): ${errors}`));
    });
  });
  const url = await ready;
  return {
    child,
    url,
    async stop() {
      if (child.exitCode !== null || child.signalCode) return;
      const exited = once(child, "exit");
      child.kill("SIGTERM");
      await exited;
    },
  };
}
export async function request(base, path, body, method = "POST", extra = {}) {
  const response = await fetch(base + path, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...extra,
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(5000),
  });
  return { status: response.status, body: await response.json() };
}
export const intent = {
  title: "Review synthetic onboarding",
  description: "Fictional local service desk follow-up.",
  priority: "normal",
};
export async function propose(api, workspace = "northstar") {
  const proposal = await request(api.url, "/proposals", { workspace, intent });
  if (proposal.status !== 201) throw new Error(JSON.stringify(proposal));
  const approval = await request(
    api.url,
    `/proposals/${proposal.body.id}/approve`,
    { workspace },
  );
  if (approval.status !== 201) throw new Error(JSON.stringify(approval));
  return {
    proposal: proposal.body,
    approval: approval.body,
    path: `/approvals/${approval.body.id}`,
  };
}
export async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), "workflow-http-")),
    processes = [];
  const provider = await start("provider", join(dir, "provider.sqlite"));
  processes.push(provider);
  const actionDb = join(dir, "actions.sqlite");
  const api = await start("api", actionDb, provider.url);
  processes.push(api);
  return {
    dir,
    api,
    provider,
    actionDb,
    async apiWorker() {
      const worker = await start("api", actionDb, provider.url);
      processes.push(worker);
      return worker;
    },
    async close() {
      await Promise.all(processes.map((p) => p.stop()));
      await rm(dir, { recursive: true, force: true });
    },
  };
}
