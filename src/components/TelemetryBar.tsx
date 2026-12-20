"use client";

import { useEffect, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { BackendModeInfo, TelemetryLog, TelemetryMetrics } from "@/lib/types";

function formatTime(iso: string, mounted: boolean): string {
  if (!mounted) {
    return typeof iso === "string" && iso.length >= 19 ? `${iso.slice(11, 19)} UTC` : "--:--";
  }
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export function TelemetryBar({
  metrics,
  logs,
  backend,
}: {
  metrics: TelemetryMetrics;
  logs: TelemetryLog[];
  backend: BackendModeInfo;
}) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const isLive = backend.storageMode === "aws-dynamodb";

  return (
    <footer className="sticky bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto max-w-[1360px] px-4 sm:px-6">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex w-full flex-wrap items-center justify-between gap-x-5 gap-y-1.5 py-2.5 text-left text-xs cursor-pointer"
        >
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-900">
              <span
                className={`h-2 w-2 rounded-full ${isLive ? "bg-emerald-500" : "bg-amber-500"}`}
              />
              {isLive ? `DynamoDB LIVE • ${backend.region}` : "Local Mirror"}
            </span>
            <span className="text-slate-300">|</span>
            <span className="text-slate-600">
              Claims Locked:{" "}
              <strong className="font-mono text-slate-900">{metrics.atomicClaimsSucceeded}</strong>
            </span>
            <span className="text-slate-600">
              Race Conflicts Blocked:{" "}
              <strong className="font-mono text-rose-600">{metrics.raceConditionsBlocked}</strong>
            </span>
            <span className="text-slate-600">
              Mid-Route Swaps:{" "}
              <strong className="font-mono text-amber-600">{metrics.midRouteReroutesExecuted}</strong>
            </span>
          </div>

          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-800">
            {open ? "Hide Events" : "Latest Events"}
            {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
          </span>
        </button>

        {open && (
          <div className="border-t border-slate-100 py-2.5">
            <div className="grid grid-cols-1 gap-1.5 md:grid-cols-2">
              {logs.slice(0, 4).map((log) => (
                <div
                  key={log.id}
                  className="flex items-start justify-between gap-2 rounded-lg border border-slate-200/80 bg-slate-50 px-2.5 py-1.5 text-[11px]"
                >
                  <div className="min-w-0">
                    <span className="font-semibold text-slate-800">{log.source}: </span>
                    <span className="text-slate-600">{log.message}</span>
                  </div>
                  <span
                    suppressHydrationWarning
                    className="shrink-0 font-mono text-[10px] text-slate-400"
                  >
                    {formatTime(log.createdAt, mounted)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </footer>
  );
}
