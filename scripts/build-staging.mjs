#!/usr/bin/env node
/**
 * Builds the Worker for staging, into the same .open-next folder.
 *
 *   npm run build:staging
 *
 * NEXT_PUBLIC_* values are fixed when Next builds, so staging cannot reuse
 * production's build.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { parseEnv } from "node:util";

const values = parseEnv(readFileSync(".env.staging", "utf8"));

/** The commit, so the site can say what it runs. Edited files are nobody's commit. */
function commit() {
  try {
    const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
    return git("status", "--porcelain") === "" ? git("rev-parse", "HEAD") : "local";
  } catch {
    return "local";
  }
}

execFileSync("npm", ["run", "build"], {
  stdio: "inherit",
  env: {
    ...process.env,
    ...values,
    WORKERS_CI_COMMIT_SHA: process.env.WORKERS_CI_COMMIT_SHA || commit(),
  },
});

// OpenNext copies every value from .env.production and .env.local into this
// file, as a fallback for the running Worker. On a developer's machine that
// includes production's service role key, so staging gets its own values only.
writeFileSync(
  ".open-next/cloudflare/next-env.mjs",
  `export const production = ${JSON.stringify(values)};\n` +
    "export const development = {};\nexport const test = {};\n",
);

execFileSync(process.execPath, ["scripts/check-target.mjs", "staging"], { stdio: "inherit" });
