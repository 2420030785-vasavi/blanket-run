"use client";

import { useEffect, useState } from "react";
import { Activity, ChevronDown, ChevronUp, Cpu, ShieldAlert, Zap } from "lucide-react";
import { BackendModeInfo, TelemetryLog, TelemetryMetrics } from "@/lib/types";

function formatUtcShort(iso: string): string {
  // Deterministic across SSR & client to eliminate hydration mismatches
  if (typeof iso === "string" && iso.length >= 19) {
    return `${iso.slice(11, 19)} UTC`;
  }
  return "--:--:--";
}

function logBadgeClass(level: TelemetryLog["level"]): string {
  switch (level) {
    case "CLAIM_OK":
      return "bg-emerald-500/20 text-emerald-300 border-emerald-500/40";
    case "CONFLICT_409":
      return "bg-rose-500/20 text-rose-300 border-rose-500/40";
    case "REROUTE":
      return "bg-amber-500/20 text-amber-300 border-amber-500/40";
    case "IDEMPOTENT":
      return "bg-violet-500/20 text-violet-300 border-violet-500/40";
    case "BEDROCK":
      return "bg-sky-500/20 text-sky-300 border-sky-500/40";
    case "WEATHER":
      return "bg-orange-500/20 text-orange-300 border-orange-500/40";
    case "DELIVERED":
      return "bg-teal-500/20 text-teal-300 border-teal-500/40";
    default:
      return "bg-slate-700/40 text-slate-300 border-slate-600/40";
  }
}

export function TelemetryDrawer({
  metrics,
  logs,
  backend,
  defaultOpen = true,
}: {
  metrics: TelemetryMetrics;
  logs: TelemetryLog[];
  backend: BackendModeInfo;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  return (
    <section className="mt-4 overflow-hidden rounded-2xl border border-[#223456] bg-[#0d1629]/95 shadow-xl">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-[#13203b]/60 cursor-pointer"
      >
        <div className="flex items-center gap-2.5">
          <Activity className="h-4 w-4 text-sky-400" />
          <span className="text-sm font-semibold text-white">
            Live Concurrency Telemetry & Serverless Architecture
          </span>
          <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 font-mono text-[10px] text-sky-300">
            {backend.tableName} • {backend.region}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5 text-xs">
            <span className="font-mono font-bold text-emerald-400">{metrics.atomicClaimsSucceeded}</span>
            <span className="text-slate-400">Atomic Claims</span>
          </div>
          <div className="flex items-center gap-1.5 text-xs">
            <span className="font-mono font-bold text-rose-400">{metrics.raceConditionsBlocked}</span>
            <span className="text-slate-400">Races Blocked</span>
          </div>
          <div className="flex items-center gap-1.5 text-xs">
            <span className="font-mono font-bold text-amber-400">{metrics.midRouteReroutesExecuted}</span>
            <span className="text-slate-400">Reroutes Executed</span>
          </div>
          {open ? (
            <ChevronDown className="h-4 w-4 text-slate-400" />
          ) : (
            <ChevronUp className="h-4 w-4 text-slate-400" />
          )}
        </div>
      </button>

      {open && (
        <div className="grid grid-cols-1 gap-4 border-t border-[#1e2d4a] p-4 lg:grid-cols-12">
          {/* Left: Metrics + Live Console */}
          <div className="flex flex-col gap-3 lg:col-span-6">
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-2.5">
                <div className="text-[10px] font-medium uppercase tracking-wide text-emerald-300/80">
                  Atomic Claims
                </div>
                <div className="mt-0.5 font-mono text-2xl font-bold text-emerald-400">
                  {metrics.atomicClaimsSucceeded}
                </div>
                <div className="text-[10px] text-slate-400">200 OK locked</div>
              </div>
              <div className="rounded-xl border border-rose-500/25 bg-rose-500/5 p-2.5">
                <div className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wide text-rose-300/80">
                  <ShieldAlert className="h-3 w-3" /> Blocked
                </div>
                <div className="mt-0.5 font-mono text-2xl font-bold text-rose-400">
                  {metrics.raceConditionsBlocked}
                </div>
                <div className="text-[10px] text-slate-400">409 ConditionExpr</div>
              </div>
              <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-2.5">
                <div className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wide text-amber-300/80">
                  <Zap className="h-3 w-3" /> Reroutes
                </div>
                <div className="mt-0.5 font-mono text-2xl font-bold text-amber-400">
                  {metrics.midRouteReroutesExecuted}
                </div>
                <div className="text-[10px] text-slate-400">TransactWriteItems</div>
              </div>
            </div>

            <div className="max-h-56 overflow-y-auto rounded-xl border border-[#1d2d4a] bg-[#070d18] p-2 font-mono text-[11px]">
              {logs.length === 0 ? (
                <div className="p-3 text-center text-slate-500">No telemetry events yet.</div>
              ) : (
                logs.slice(0, 18).map((log) => (
                  <div
                    key={log.id}
                    className="mb-1.5 flex items-start gap-2 rounded-lg border border-transparent px-2 py-1 hover:border-slate-800 hover:bg-slate-900/60"
                  >
                    <span
                      className={`shrink-0 rounded border px-1.5 py-0.5 text-[9px] font-semibold ${logBadgeClass(log.level)}`}
                    >
                      {log.level}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="break-words text-slate-200">{log.message}</div>
                      <div className="text-[9px] text-slate-500">
                        {log.source} •{" "}
                        <span suppressHydrationWarning>
                          {mounted ? new Date(log.createdAt).toLocaleTimeString() : formatUtcShort(log.createdAt)}
                        </span>
                        {log.detail ? ` • ${log.detail}` : ""}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Right: Inline SVG AWS Architecture Diagram */}
          <div className="flex flex-col rounded-xl border border-[#1f3154] bg-[#070d18] p-3 lg:col-span-6">
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-300">
                <Cpu className="h-3.5 w-3.5" />
                $0 Always-Free Serverless AWS Architecture ({backend.region})
              </div>
              <span className="font-mono text-[10px] text-slate-400">
                No EC2 • No RDS • No NAT • No VPC
              </span>
            </div>

            <svg
              viewBox="0 0 640 245"
              className="h-auto w-full"
              role="img"
              aria-label="Blanket Run AWS Serverless Architecture Diagram"
            >
              <defs>
                <marker id="arrowCyan" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 0 L 10 5 L 0 10 z" fill="#38bdf8" />
                </marker>
                <marker id="arrowAmber" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 0 L 10 5 L 0 10 z" fill="#f59e0b" />
                </marker>
                <marker id="arrowGreen" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 0 L 10 5 L 0 10 z" fill="#10b981" />
                </marker>
              </defs>

              {/* Amplify + Next.js */}
              <rect x="14" y="80" width="128" height="72" rx="10" fill="#111e38" stroke="#38bdf8" strokeWidth="1.5" />
              <text x="78" y="106" textAnchor="middle" fill="#e2e8f0" fontSize="11" fontWeight="700">AWS Amplify</text>
              <text x="78" y="122" textAnchor="middle" fill="#7dd3fc" fontSize="9.5">Next.js 15 App Router</text>
              <text x="78" y="138" textAnchor="middle" fill="#94a3b8" fontSize="8.5">API Routes + 3-Col UI</text>

              {/* Bedrock Nova Lite */}
              <rect x="192" y="14" width="150" height="58" rx="10" fill="#17223e" stroke="#a78bfa" strokeWidth="1.5" />
              <text x="267" y="36" textAnchor="middle" fill="#e9d5ff" fontSize="11" fontWeight="700">Amazon Bedrock</text>
              <text x="267" y="51" textAnchor="middle" fill="#c4b5fd" fontSize="9">amazon.nova-lite-v1:0</text>
              <text x="267" y="64" textAnchor="middle" fill="#94a3b8" fontSize="8">us-east-1 • Vision Intake</text>

              {/* DynamoDB */}
              <rect x="192" y="92" width="150" height="66" rx="10" fill="#0d2621" stroke="#10b981" strokeWidth="1.5" />
              <text x="267" y="114" textAnchor="middle" fill="#d1fae5" fontSize="11" fontWeight="700">Amazon DynamoDB</text>
              <text x="267" y="129" textAnchor="middle" fill="#6ee7b7" fontSize="9">BlanketRunTable (PAY_PER_REQ)</text>
              <text x="267" y="145" textAnchor="middle" fill="#94a3b8" fontSize="8">ConditionExpr + Idempotency</text>

              {/* EventBridge */}
              <rect x="192" y="176" width="150" height="56" rx="10" fill="#2a1f10" stroke="#f59e0b" strokeWidth="1.5" />
              <text x="267" y="198" textAnchor="middle" fill="#fef3c7" fontSize="11" fontWeight="700">EventBridge Rule</text>
              <text x="267" y="213" textAnchor="middle" fill="#fcd34d" fontSize="8.5">ShelterCapacityChanged</text>
              <text x="267" y="225" textAnchor="middle" fill="#94a3b8" fontSize="8">DeliveryTimeout (20m)</text>

              {/* Step Functions */}
              <rect x="386" y="150" width="122" height="74" rx="10" fill="#2c1724" stroke="#f43f5e" strokeWidth="1.5" />
              <text x="447" y="176" textAnchor="middle" fill="#ffe4e6" fontSize="10.5" fontWeight="700">Step Functions</text>
              <text x="447" y="192" textAnchor="middle" fill="#fda4af" fontSize="8.5">RerouteWorkflow</text>
              <text x="447" y="207" textAnchor="middle" fill="#94a3b8" fontSize="8">Choice → Wait → Task</text>

              {/* Lambda */}
              <rect x="526" y="84" width="102" height="76" rx="10" fill="#17243c" stroke="#38bdf8" strokeWidth="1.5" />
              <text x="577" y="110" textAnchor="middle" fill="#e0f2fe" fontSize="10.5" fontWeight="700">AWS Lambda</text>
              <text x="577" y="126" textAnchor="middle" fill="#7dd3fc" fontSize="8.5">Node.js 20</text>
              <text x="577" y="142" textAnchor="middle" fill="#94a3b8" fontSize="7.8">TransactWriteItems</text>

              {/* Edges */}
              <path d="M 142 98 L 190 46" fill="none" stroke="#38bdf8" strokeWidth="1.5" markerEnd="url(#arrowCyan)" />
              <path d="M 142 118 L 190 122" fill="none" stroke="#10b981" strokeWidth="1.8" markerEnd="url(#arrowGreen)" />
              <path d="M 142 138 L 190 202" fill="none" stroke="#f59e0b" strokeWidth="1.5" markerEnd="url(#arrowAmber)" />
              <path d="M 342 204 L 384 192" fill="none" stroke="#f59e0b" strokeWidth="1.6" markerEnd="url(#arrowAmber)" />
              <path d="M 508 176 L 526 146" fill="none" stroke="#f59e0b" strokeWidth="1.6" markerEnd="url(#arrowAmber)" />
              <path d="M 526 116 L 344 120" fill="none" stroke="#10b981" strokeWidth="1.6" strokeDasharray="5 3" markerEnd="url(#arrowGreen)" />
              <path d="M 267 72 L 267 90" fill="none" stroke="#38bdf8" strokeWidth="1.4" markerEnd="url(#arrowCyan)" />

              <text x="435" y="108" textAnchor="middle" fill="#6ee7b7" fontSize="8" fontWeight="600">
                Atomic release old + lock new RED
              </text>
            </svg>

            <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-[#1c2b47] pt-2 text-[10px] text-slate-400">
              <span>
                Single-table PK/SK + GSI1 • Zero idle cost • One-click role switching
              </span>
              <span className="font-mono text-sky-300">
                {backend.storageMode === "aws-dynamodb"
                  ? `LIVE DYNAMODB (${backend.region})`
                  : "LOCAL MIRROR (SCP BLOCKED)"}
              </span>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
