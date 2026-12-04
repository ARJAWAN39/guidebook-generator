"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import LoadingScanner from "./LoadingScanner";
import { isTerminalScanStatus } from "@/lib/scans/snapshot-helpers";
import type { ScanSnapshot } from "@/lib/scans/types";

export default function ScanMonitorClient({ initialSnapshot }: { initialSnapshot: ScanSnapshot }) {
  const router = useRouter();
  const [snapshot, setSnapshot] = useState<ScanSnapshot>(initialSnapshot);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadSnapshot = useCallback(async () => {
    const response = await fetch(`/api/scans/${initialSnapshot.id}`, { cache: "no-store" });
    if (response.status === 401) {
      router.replace(`/login?next=${encodeURIComponent(`/scans/${initialSnapshot.id}/monitor`)}`);
      router.refresh();
      return null;
    }
    const data = (await response.json()) as ScanSnapshot & { error?: string };
    if (!response.ok) throw new Error(data.error || "Unable to load scan status");
    setSnapshot(data);
    return data;
  }, [initialSnapshot.id, router]);

  useEffect(() => {
    window.sessionStorage.removeItem("guidebook-active-scan");
  }, []);

  useEffect(() => {
    if (isTerminalScanStatus(snapshot.status)) {
      router.replace(`/scans/${snapshot.id}/guidebook`);
      router.refresh();
      return;
    }

    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;

    let consecutiveErrors = 0;

    const poll = async () => {
      try {
        const next = await loadSnapshot();
        if (!stopped && next) {
          consecutiveErrors = 0;
          setError(null);
          if (isTerminalScanStatus(next.status)) {
            router.replace(`/scans/${next.id}/guidebook`);
            router.refresh();
            return;
          }
          timer = setTimeout(() => void poll(), 2_000);
        }
      } catch (reason) {
        if (!stopped) {
          consecutiveErrors++;
          // Only show persistent error banner if 3 consecutive polls fail (e.g. sustained disconnect)
          if (consecutiveErrors >= 3) {
            setError(
              reason instanceof Error && reason.message.includes("fetch")
                ? "Connection hiccup detected. Reconnecting to scan monitor..."
                : (reason instanceof Error ? reason.message : "Status polling failed"),
            );
          }
          // Always keep retrying so transient VPN/network jitter doesn't freeze the scan monitor
          timer = setTimeout(() => void poll(), 3_000);
        }
      }
    };

    timer = setTimeout(() => void poll(), 2_000);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [loadSnapshot, router, snapshot.id, snapshot.status]);

  const cancelScan = async () => {
    if (cancelling) return;
    setCancelling(true);
    setError(null);
    try {
      const res = await fetch(`/api/scans/${snapshot.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Cancel request was rejected — the scan keeps running.");
      await loadSnapshot();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to cancel scan");
    } finally {
      setCancelling(false);
    }
  };

  const cancelPending = cancelling || Boolean(snapshot.cancelRequested);

  return (
    <>
      {error && <div className="error-banner" role="alert" style={{ marginBottom: 16 }}>{error}</div>}
      <LoadingScanner snapshot={snapshot} onCancel={() => void cancelScan()} cancelling={cancelPending} />
    </>
  );
}
