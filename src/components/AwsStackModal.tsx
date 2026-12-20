"use client";

import { Cloud, Database, ShieldCheck, Sparkles, Workflow, X, Zap } from "lucide-react";
import { BackendModeInfo } from "@/lib/types";

export function AwsStackModal({
  open,
  onClose,
  backend,
}: {
  open: boolean;
  onClose: () => void;
  backend: BackendModeInfo;
}) {
  if (!open) return null;

  const services = [
    {
      icon: Database,
      name: "Amazon DynamoDB",
      meta: `${backend.tableName} • ${backend.region}`,
      desc: "Single-table design (PK/SK + GSI1), PAY_PER_REQUEST. Enforces atomic claims with ConditionExpression and mid-route swaps with TransactWriteItems.",
      color: "text-emerald-700 bg-emerald-50 border-emerald-200",
    },
    {
      icon: Sparkles,
      name: "Amazon Bedrock Nova Lite",
      meta: `${backend.bedrockModel} • ${backend.bedrockRegion}`,
      desc: "Multimodal vision verification counts donated blankets/jackets, tags warmth grades, and checks garment condition from uploaded photos.",
      color: "text-violet-700 bg-violet-50 border-violet-200",
    },
    {
      icon: Zap,
      name: "Amazon EventBridge",
      meta: "ShelterCapacityChanged • DeliveryTimeout",
      desc: "Emits real-time domain events when a shelter hits capacity, swaps items mid-route, or exceeds the 20-minute delivery confirmation window.",
      color: "text-amber-700 bg-amber-50 border-amber-200",
    },
    {
      icon: Workflow,
      name: "AWS Step Functions + Lambda",
      meta: "Node.js 20 • Serverless Pay-Per-Request",
      desc: "Orchestrates escalation waits and invokes Lambda TransactWriteItems to release old shelter reservations and lock replacement items atomically.",
      color: "text-sky-700 bg-sky-50 border-sky-200",
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <Cloud className="h-3.5 w-3.5 text-sky-600" />
              $0 Always-Free Serverless Stack
            </div>
            <h2 className="mt-0.5 text-base font-semibold text-slate-900">
              Blanket Run AWS Infrastructure
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-2.5">
          {services.map(({ icon: Icon, name, meta, desc, color }) => (
            <div
              key={name}
              className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3"
            >
              <div className={`shrink-0 rounded-lg border p-2 ${color}`}>
                <Icon className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-slate-900">{name}</span>
                  <span className="font-mono text-[10px] text-slate-500">{meta}</span>
                </div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600">{desc}</p>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-[11px] text-slate-500">
          <span className="flex items-center gap-1 text-emerald-700 font-medium">
            <ShieldCheck className="h-3.5 w-3.5" />
            Zero EC2 • Zero RDS • Zero NAT • Zero VPC
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
