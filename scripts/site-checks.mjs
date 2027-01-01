/**
 * What a healthy copy of the app answers to someone who is not signed in.
 *
 * Used on a freshly built Worker (smoke-worker.mjs) and on a deployed site
 * (check-site.mjs), so needs no account and changes nothing.
 */
import { setTimeout as sleep } from "node:timers/promises";

/**
 * Runs every check against `base` and returns the names of those that failed.
 * `attempts` is for a deployed site: right after a deploy, a file can answer
 * 404 for a few seconds.
 */
export async function checkSite(base, { attempts = 1 } = {}) {
  const failures = [];

  const get = (path, init) =>
    fetch(base + path, { redirect: "manual", signal: AbortSignal.timeout(20_000), ...init });

  async function check(name, run) {
    for (let attempt = 1; ; attempt++) {
      let problem;
      try {
        problem = await run();
      } catch (error) {
        problem = error.message;
      }
      if (!problem) {
        console.log(`  ok    ${name}`);
        return;
      }
      if (attempt >= attempts) {
        failures.push(name);
        console.log(`  FAIL  ${name}: ${problem}`);
        return;
      }
      await sleep(5_000);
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
      const to = new URL(response.headers.get("location"), base);
      if (to.pathname !== "/login") return `went to ${to.pathname}`;
      if (to.searchParams.get("next") !== path) return `would return to ${to.searchParams.get("next")}`;
    });

  /** An API route that must refuse a signed-out caller. */
  const refuses = (method, path) =>
    check(`${method} ${path} is refused`, async () => {
      const response = await get(path, { method, body: method === "GET" ? undefined : "{}" });
      if (response.status !== 401) return `answered ${response.status}`;
    });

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
    const files = await pageFiles(base);
    if (files.length === 0) return "the page names no files at all";
    if (!files.some((file) => file.endsWith(".woff2"))) return "the page names no fonts";
    for (const file of files) {
      const { status } = await get(file);
      if (status !== 200) return `${file} answered ${status}`;
    }
  });

  return failures;
}

/** Every built file the sign-in page names. */
export async function pageFiles(base) {
  const response = await fetch(`${base}/login`, { signal: AbortSignal.timeout(20_000) });
  const page = `${response.headers.get("link") ?? ""} ${await response.text()}`;
  return [...new Set(page.match(/\/_next\/static\/[^"'\\ <>)]+/g) ?? [])];
}
