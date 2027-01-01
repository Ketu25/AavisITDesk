#!/usr/bin/env node
/**
 * Waits for a deployed site to run a commit, then checks that it works.
 *
 *   node scripts/check-site.mjs staging|production <commit>
 *
 * Signed out and read-only, so it is safe on production.
 */
import { setTimeout as sleep } from "node:timers/promises";
import { checkSite, pageFiles } from "./site-checks.mjs";
import { TARGETS } from "./targets.mjs";

const WAIT_MS = Number(process.env.SITE_WAIT_MS ?? 12 * 60_000);

const [target, commit] = process.argv.slice(2);
if (!Object.hasOwn(TARGETS, target) || !/^[0-9a-f]{40}$/.test(commit ?? "")) {
  console.error("Usage: node scripts/check-site.mjs staging|production <full commit>");
  process.exit(1);
}
const { url, project } = TARGETS[target];

/** The commit the site says it was built from: see the root layout. */
async function running() {
  try {
    const page = await (await fetch(`${url}/login`, { signal: AbortSignal.timeout(20_000) })).text();
    return page.match(/name="x-build-commit" content="([^"]*)"/)?.[1] ?? "no commit";
  } catch (error) {
    return `no answer (${error.message})`;
  }
}

console.log(`Waiting for ${url} to run ${commit}`);
const deadline = Date.now() + WAIT_MS;
let seen = await running();
while (seen !== commit && Date.now() < deadline) {
  await sleep(10_000);
  seen = await running();
}
if (seen !== commit) {
  console.error(
    `It still runs ${seen}. Either its build failed (see "Workers Builds" on the commit), ` +
      "or a newer merge has already replaced this one.",
  );
  process.exit(1);
}

const failures = await checkSite(url, { attempts: 6 });

// The address is fixed when Next builds, so only the built files can prove it.
const scripts = (await pageFiles(url)).filter((file) => file.endsWith(".js"));
const code = (await Promise.all(scripts.map(async (file) => (await fetch(url + file)).text()))).join("\n");
const others = Object.values(TARGETS).filter((other) => other.project !== project);
if (code.includes(project) && !others.some((other) => code.includes(other.project))) {
  console.log(`  ok    it uses the ${target} database`);
} else {
  failures.push("database");
  console.log(`  FAIL  it does not use the ${target} database, or names another one`);
}

if (failures.length > 0) {
  console.error(`\n${failures.length} check(s) failed on ${target}.`);
  process.exit(1);
}
console.log(`\n${target} runs ${commit} and answers as it should.`);
