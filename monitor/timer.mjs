/**
 * Starts the Monitor workflow on time.
 *
 * GitHub's own schedule was meant to run it every 15 minutes and ran it once in
 * ten hours. Cloudflare keeps time, so this asks GitHub to run it, and nothing
 * more: what to check and whom to tell stays in .github/workflows/monitor.yml.
 *
 * GITHUB_TOKEN may only start and stop workflows in this one repository. It
 * cannot approve a production deploy.
 */
const START = "https://api.github.com/repos/Ketu25/AavisITDesk/actions/workflows/monitor.yml/dispatches";

const timer = {
  async scheduled(_event, env) {
    const response = await fetch(START, {
      method: "POST",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        "User-Agent": "aavisitdesk-monitor",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      body: JSON.stringify({ ref: "main" }),
      signal: AbortSignal.timeout(20_000),
    });
    // Shows as a failed run in Cloudflare. The workflow notices the silence too.
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  },
};

export default timer;
