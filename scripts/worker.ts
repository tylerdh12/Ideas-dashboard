/**
 * Background worker: runs queued jobs (Sheet mirror, Drive copies, search indexing) every few seconds.
 *   pnpm worker
 * Run one per environment (DB_SCHEMA). Safe to run several: jobs are claimed with SKIP LOCKED.
 */
import "dotenv/config";
import { runDueJobs } from "../src/lib/jobs";
import "../src/lib/sheet-mirror";
import "../src/lib/drive-sync";
import "../src/lib/semantic";
import "../src/lib/workflow-jobs";

let stopping = false;
process.on("SIGTERM", () => { stopping = true; });
process.on("SIGINT", () => { stopping = true; });

async function main() {
  console.log(`worker started (schema ${process.env.DB_SCHEMA ?? "public"})`);
  while (!stopping) {
    try {
      const r = await runDueJobs(25);
      if (r.ok || r.failed) console.log(`jobs: ${r.ok} ok, ${r.failed} failed`);
    } catch (e) {
      console.error("worker loop error", (e as Error).message);
    }
    await new Promise((res) => setTimeout(res, 5_000));
  }
  console.log("worker stopped");
  process.exit(0);
}
main();
