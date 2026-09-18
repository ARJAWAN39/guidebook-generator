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
