#!/usr/bin/env node
/**
 * Is the live desk up? Run every few minutes by .github/workflows/monitor.yml.
 *
 *   node scripts/check-health.mjs [production|staging]
 *
 * Signed out, and changes nothing. A problem has to last about a minute to
 * count, so a deploy or a dropped connection does not raise an alert.
 */
import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { parseEnv } from "node:util";
import { checkSite } from "./site-checks.mjs";
import { TARGETS } from "./targets.mjs";

const target = process.argv[2] ?? "production";
if (!Object.hasOwn(TARGETS, target)) {
  console.error("Usage: node scripts/check-health.mjs [production|staging]");
  process.exit(1);
}
const ATTEMPTS = 6;
// For trying out the alert: an address nobody answers at.
const site = process.env.HEALTH_SITE_URL || TARGETS[target].url;

/** The database, asked as a stranger: it must answer, and show nothing. */
async function askDatabase() {
  const env = parseEnv(readFileSync(`.env.${target}`, "utf8"));
  const response = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/app_settings?select=id&limit=1`, {
    headers: { apikey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY },
    signal: AbortSignal.timeout(20_000),
  });
  if (response.status !== 200) return `answered ${response.status}`;
  // Never print what it did show.
  if ((await response.text()).trim() !== "[]") return "showed a stranger something";
}

async function checkDatabase() {
  for (let attempt = 1; ; attempt++) {
    const problem = await askDatabase().catch((error) => error.message);
    if (!problem) {
      console.log("  ok    the database answers");
      return [];
    }
    if (attempt >= ATTEMPTS) {
      console.log(`  FAIL  the database answers: ${problem}`);
      return ["the database answers"];
    }
    await sleep(10_000);
  }
}

/** One page first: if that is down, trying all the others only takes longer. */
async function checkPages() {
  for (let attempt = 1; ; attempt++) {
    const status = await fetch(`${site}/login`, { signal: AbortSignal.timeout(20_000) }).then(
      (response) => response.status,
      (error) => error.message,
    );
    if (status === 200) return checkSite(site, { attempts: 3 });
    if (attempt >= ATTEMPTS) {
      console.log(`  FAIL  the sign-in page opens: ${status}`);
      return ["the sign-in page opens"];
    }
    await sleep(10_000);
  }
}

const failures = (await Promise.all([checkPages(), checkDatabase()])).flat();
if (failures.length > 0) {
  console.error(`\n${failures.length} check(s) failed on ${target}.`);
  process.exit(1);
}
console.log(`\n${target} is up.`);
