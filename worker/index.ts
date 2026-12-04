import { Worker } from "bullmq";
import { redisConnection, SCAN_QUEUE_NAME, workerConcurrency } from "../lib/scans/config";
import { runScan } from "../lib/scans/run-scan";
import { runRecaptureStep } from "../lib/scans/recapture";
import { deleteExpiredScan, expiredScanArtifacts, isCancellationRequested, updateScan } from "../lib/scans/db";
import { deleteArtifact } from "../lib/scans/object-store";

const worker = new Worker(
  SCAN_QUEUE_NAME,
  async (job) => {
    if (job.name === "recapture" && typeof job.data?.stepId === "string") {
      const scanId = job.data?.scanId;
      if (typeof scanId !== "string") throw new Error("Recapture job is missing scanId");
      const result = await runRecaptureStep(scanId, job.data.stepId);
      if (!result.ok) throw new Error(result.reason || "recapture failed");
      return;
    }
    const scanId = job.data?.scanId;
    if (typeof scanId !== "string") throw new Error("Scan job is missing scanId");
    const attempts = job.opts.attempts || 1;
    await runScan(scanId, { finalAttempt: job.attemptsMade + 1 >= attempts });
  },
  {
    connection: redisConnection(),
    concurrency: workerConcurrency(),
    lockDuration: 300_000,    // 5 minutes lock duration for long-running AI / browser scans
    stalledInterval: 60_000,  // Check for stalls every 60s
    maxStalledCount: 2,
  },
);

worker.on("completed", (job) => process.stdout.write(`Completed scan ${job.id}\n`));
worker.on("failed", async (job, error) => {
  process.stderr.write(`Failed scan ${job?.id || "unknown"}: ${error.message}\n`);
  // Recapture jobs must not fail the parent scan: their outcome is already
  // recorded as recapture_completed/recapture_failed findings.
  if (job?.name === "recapture") return;
  const scanId = job?.data?.scanId || job?.id;
  if (scanId && typeof scanId === "string") {
    if (await isCancellationRequested(scanId).catch(() => false)) {
      await updateScan(scanId, { status: "cancelled", stage: "complete", completed: true }).catch(() => undefined);
      return;
    }
    await updateScan(scanId, {
      status: "failed",
      errorCode: "scan_stalled",
      errorMessage: `Scan job failed or stalled: ${error.message}`,
      completed: true,
    }).catch(() => undefined);
  }
});
worker.on("error", (error) => process.stderr.write(`Worker error: ${error.message}\n`));

async function shutdown(signal: string) {
  process.stdout.write(`Received ${signal}; closing scan worker.\n`);
  await worker.close();
  process.exit(0);
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));

async function removeExpiredEvidence() {
  const expired = await expiredScanArtifacts();
  for (const scan of expired) {
    await Promise.all(scan.keys.map((key) => deleteArtifact(key).catch(() => undefined)));
    await deleteExpiredScan(scan.scanId);
  }
}

const retentionTimer = setInterval(() => {
  void removeExpiredEvidence().catch((error) => process.stderr.write(`Retention cleanup failed: ${error.message}\n`));
}, 60 * 60 * 1_000);
retentionTimer.unref();
void removeExpiredEvidence().catch((error) => process.stderr.write(`Initial retention cleanup failed: ${error.message}\n`));

process.stdout.write(`WordPress evidence worker listening on ${SCAN_QUEUE_NAME}.\n`);
