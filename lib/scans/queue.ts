import { Queue } from "bullmq";
import { redisConnection, SCAN_QUEUE_NAME } from "./config";

let queue: Queue | undefined;

export function getScanQueue(): Queue {
  if (!queue) {
    queue = new Queue(SCAN_QUEUE_NAME, {
      connection: redisConnection(),
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 5_000 },
        removeOnComplete: { age: 86_400, count: 1_000 },
        removeOnFail: { age: 604_800, count: 5_000 },
      },
    });
  }
  return queue;
}
export async function enqueueScan(scanId: string): Promise<void> {
  await getScanQueue().add("scan", { scanId }, { jobId: scanId });
}

export async function removeQueuedScanJob(scanId: string): Promise<void> {
  const job = await getScanQueue().getJob(scanId);
  if (!job) return;
  const state = await job.getState();
  if (state === "waiting" || state === "delayed" || state === "prioritized") {
    await job.remove();
  }
}

export async function enqueueRecapture(scanId: string, stepId: string): Promise<string> {
  const jobId = `${scanId}:recapture:${stepId}`;
  const job = await getScanQueue().add(
    "recapture",
    { scanId, stepId, kind: "recapture" },
    { jobId, attempts: 2 },
  );
  return job.id || jobId;
}
