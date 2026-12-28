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

const get = (path, init) =>
  fetch(BASE + path, { redirect: "manual", signal: AbortSignal.timeout(20_000), ...init });

async function waitUntilUp() {
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (exited) throw new Error("The Worker stopped before it answered.");
    try {
      await get("/login");
      return;
    } catch {
      await sleep(500);
    }
  }
  throw new Error(`The Worker did not answer within ${START_TIMEOUT_MS / 1000} seconds.`);
}

const failures = [];
async function check(name, run) {
  try {
    const problem = await run();
    if (problem) throw new Error(problem);
    console.log(`  ok    ${name}`);
  } catch (error) {
    failures.push(name);
    console.log(`  FAIL  ${name}: ${error.message}`);
  }
}

/** A page that must open without signing in, and show its own content. */
const opens = (path, text) =>
  check(`${path} opens`, async () => {
    const response = await get(path);
    if (response.status !== 200) return `answered ${response.status}`;
    if (!(await response.text()).includes(text)) return `did not contain "${text}"`;
  });

/** A page that must send a signed-out visitor to sign in, and remember where they were going. */
const locked = (path) =>
  check(`${path} asks to sign in`, async () => {
    const response = await get(path);
    if (response.status !== 307) return `answered ${response.status}`;
    const to = new URL(response.headers.get("location"), BASE);
    if (to.pathname !== "/login") return `went to ${to.pathname}`;
    if (to.searchParams.get("next") !== path) return `would return to ${to.searchParams.get("next")}`;
  });

/** An API route that must refuse a signed-out caller. */
const refuses = (method, path) =>
  check(`${method} ${path} is refused`, async () => {
    const response = await get(path, { method, body: method === "GET" ? undefined : "{}" });
    if (response.status !== 401) return `answered ${response.status}`;
  });

try {
  await waitUntilUp();

  await opens("/login", "Sign in");
  await opens("/activate", "Set up your account");
  await opens("/forgot-password", "password");
  await opens("/invite", "account");
  await opens("/reset-password", "password");

  for (const path of ["/dashboard", "/tickets", "/queue", "/reports", "/admin/users", "/admin/settings"]) {
    await locked(path);
  }

  await refuses("GET", "/api/tickets");
  await refuses("POST", "/api/tickets");
  await refuses("POST", "/api/admin/users");
  await refuses("PUT", "/api/admin/departments/order");

  await check("every script, style and font on /login loads", async () => {
    const response = await get("/login");
    const page = `${response.headers.get("link") ?? ""} ${await response.text()}`;
    const files = [...new Set(page.match(/\/_next\/static\/[^"'\\ <>)]+/g) ?? [])];
    if (files.length === 0) return "the page names no files at all";
    if (!files.some((file) => file.endsWith(".woff2"))) return "the page names no fonts";
    for (const file of files) {
      const { status } = await get(file);
      if (status !== 200) return `${file} answered ${status}`;
    }
  });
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
