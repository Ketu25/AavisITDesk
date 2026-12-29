#!/usr/bin/env node
/**
 * Refuses a Worker that was built for the other environment.
 *
 *   node scripts/check-target.mjs production|staging
 *
 * Both builds land in .open-next, and a deploy sends whatever is there. Without
 * this, a staging build deployed to production would point everyone at the
 * staging database. Wrangler runs it before every deploy, upload and local
 * start: see "build" in wrangler.jsonc.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/** Supabase project refs. */
const PROJECTS = {
  production: "alslqimadvhrriwdkgrm",
  staging: "nhvkqweekowspbldiycu",
};

const target = process.argv[2];
if (!Object.hasOwn(PROJECTS, target)) {
  console.error("Say which environment to check: production or staging.");
  process.exit(1);
}

function refuse(reason) {
  const command = target === "staging" ? "npm run build:staging" : "npm run build";
  console.error(`Stopped: this is not a ${target} build. ${reason}\nRun \`${command}\` first.`);
  process.exit(1);
}

if (!existsSync(".open-next/worker.js")) refuse("There is no built Worker.");

const found = new Map();
for (const entry of readdirSync(".open-next", { recursive: true, withFileTypes: true })) {
  if (!entry.isFile() || !/\.(m?js|html|json)$/.test(entry.name)) continue;
  const file = join(entry.parentPath, entry.name);
  const text = readFileSync(file, "utf8");
  for (const [name, ref] of Object.entries(PROJECTS)) {
    if (!found.has(name) && text.includes(ref)) found.set(name, file);
  }
}

const other = target === "staging" ? "production" : "staging";
if (found.has(other)) refuse(`${found.get(other)} points at ${other}.`);

// Production is not held to these: the pull request checks build it with
// placeholder addresses.
if (target === "staging") {
  if (!found.has("staging")) refuse("Nothing in it points at staging.");
  const env = await import(pathToFileURL(".open-next/cloudflare/next-env.mjs").href);
  const names = Object.values(env).flatMap((values) => Object.keys(values));
  const secret = names.find((name) => !name.startsWith("NEXT_PUBLIC_"));
  if (secret) refuse(`It would carry this computer's ${secret}.`);
}

console.log(`This Worker was not built for ${other}.`);
