"use client";

import { createContext, useContext } from "react";
import type { ScanSnapshot } from "@/lib/scans/types";

interface ScanReportContextValue {
  snapshot: ScanSnapshot;
  setSnapshot: (next: ScanSnapshot) => void;
  refreshSnapshot: () => Promise<void>;
}

const ScanReportContext = createContext<ScanReportContextValue | null>(null);

export function ScanReportProvider({
  value,
  children,
}: {
  value: ScanReportContextValue;
  children: React.ReactNode;
}) {
  return <ScanReportContext.Provider value={value}>{children}</ScanReportContext.Provider>;
}

export function useScanReport(): ScanReportContextValue {
  const ctx = useContext(ScanReportContext);
  if (!ctx) {
    throw new Error("useScanReport must be used within ScanReportShell");
  }
  return ctx;
}
