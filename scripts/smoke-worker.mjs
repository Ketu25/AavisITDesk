#!/usr/bin/env node
/**
 * Starts the built Worker and checks that it really serves pages.
 *
 *   npm run build && npm run test:smoke
 *
 * A build can succeed and still produce a Worker that answers every page with
 * a 500 — an adapter that does not match the Next version does exactly that —
 * and nothing before this step would notice.
 *
 * Signed out only, so it needs no account and no database.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { checkSite } from "./site-checks.mjs";

const PORT = process.env.SMOKE_PORT ?? "8787";
const BASE = `http://127.0.0.1:${PORT}`;
const START_TIMEOUT_MS = 60_000;

if (!existsSync(".open-next/worker.js")) {
  console.error("There is no built Worker. Run `npm run build` first.");
  process.exit(1);
}

let log = "";
const worker = spawn(
  process.execPath,
  ["node_modules/wrangler/bin/wrangler.js", "dev", "--ip", "127.0.0.1", "--port", PORT],
  { env: { ...process.env, CI: "true", WRANGLER_SEND_METRICS: "false" }, detached: true },
);
worker.stdout.on("data", (chunk) => (log += chunk));
worker.stderr.on("data", (chunk) => (log += chunk));
let exited = false;
worker.on("exit", () => (exited = true));

/** wrangler runs the Worker in a child of its own, so the whole group goes. */
function stop() {
  try {
    process.kill(-worker.pid, "SIGTERM");
  } catch {
    // Already gone.
  }
}

async function waitUntilUp() {
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (exited) throw new Error("The Worker stopped before it answered.");
    try {
      await fetch(`${BASE}/login`, { signal: AbortSignal.timeout(20_000) });
      return;
    } catch {
      await sleep(500);
    }
  }
  throw new Error(`The Worker did not answer within ${START_TIMEOUT_MS / 1000} seconds.`);
}

let failures = [];
try {
  await waitUntilUp();
  failures = await checkSite(BASE);
} catch (error) {
  failures.push("start");
  console.error(error.message);
} finally {
  stop();
}

if (failures.length > 0) {
  console.error(`\n${failures.length} check(s) failed. The Worker's own output:\n`);
  console.error(log.split("\n").slice(-60).join("\n"));
  process.exit(1);
}
console.log("\nThe Worker serves pages.");
process.exit(0);
