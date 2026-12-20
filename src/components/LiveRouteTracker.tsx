"use client";

import { ArrowRight, CheckCircle2, MapPin, Navigation, Zap } from "lucide-react";
import { Trip, UserRole } from "@/lib/types";

export function LiveRouteTracker({
  trips,
  role,
}: {
  trips: Trip[];
  role: UserRole;
}) {
  // Prefer the active role's in-flight/rerouted trip, otherwise any rerouted or active trip
  const prioritized =
    trips.find((t) => role !== "Shelter Admin" && t.volunteerName === role && t.reroutePendingAccept) ||
    trips.find((t) => role !== "Shelter Admin" && t.volunteerName === role && t.status !== "DELIVERED") ||
    trips.find((t) => t.reroutePendingAccept) ||
    trips.find((t) => t.status === "IN_TRANSIT") ||
    trips.find((t) => t.status === "CLAIMED") ||
    trips[0];

  if (!prioritized) {
    return (
      <div className="mx-3 mt-3 rounded-xl border border-dashed border-[#2a3f66] bg-[#0a1324] px-3 py-3 text-center text-[11px] text-slate-400">
        No active dispatch route yet. Claim a verified bundle to launch the live tracker.
      </div>
    );
  }

  const isRerouted = prioritized.status === "REROUTED" || prioritized.reroutePendingAccept;
  const isDelivered = prioritized.status === "DELIVERED";
  const progressX =
    prioritized.status === "CLAIMED"
      ? 92
      : prioritized.status === "IN_TRANSIT"
        ? 188
        : isRerouted
          ? 162
          : 304;

  const badgeText = isDelivered
    ? "DELIVERED"
    : isRerouted
      ? "REROUTED → NEW RED"
      : prioritized.status;

  return (
    <div
      className={`mx-3 mt-3 overflow-hidden rounded-xl border p-2.5 transition-all ${
        isRerouted
          ? "border-amber-400/60 bg-gradient-to-br from-amber-500/10 via-[#0d1629] to-rose-500/10"
          : isDelivered
            ? "border-emerald-500/40 bg-emerald-500/5"
            : "border-[#23385e] bg-[#091224]"
      }`}
    >
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-sky-300">
          <Navigation className={`h-3 w-3 ${isRerouted ? "text-amber-400" : isDelivered ? "text-emerald-400" : "text-sky-400"}`} />
          Live Dispatch Route
        </div>
        <span
          className={`rounded-full border px-2 py-0.5 font-mono text-[9px] font-bold ${
            isRerouted
              ? "border-amber-400/60 bg-amber-500/20 text-amber-200"
              : isDelivered
                ? "border-emerald-500/40 bg-emerald-500/20 text-emerald-200"
                : "border-sky-500/40 bg-sky-500/15 text-sky-200"
          }`}
        >
          {badgeText}
        </span>
      </div>

      <svg
        viewBox="0 0 360 92"
        className="h-auto w-full"
        role="img"
        aria-label="Live volunteer route tracker"
      >
        <defs>
          <linearGradient id="routeGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#38bdf8" />
            <stop offset="100%" stopColor={isDelivered ? "#10b981" : isRerouted ? "#f59e0b" : "#6366f1"} />
          </linearGradient>
        </defs>

        {/* Subtle grid */}
        <line x1="16" y1="48" x2="344" y2="48" stroke="#1b2b47" strokeWidth="1" strokeDasharray="3 4" />

        {/* Rerouted original dashed path to closed shelter */}
        {isRerouted && prioritized.previousShelterName && (
          <>
            <path
              d="M 162 50 Q 235 80 304 72"
              fill="none"
              stroke="#f43f5e"
              strokeOpacity="0.45"
              strokeWidth="2"
              strokeDasharray="4 4"
            />
            <circle cx="304" cy="72" r="6" fill="#4c0519" stroke="#f43f5e" strokeWidth="1.5" />
            <text x="304" y="88" textAnchor="middle" fill="#fda4af" fontSize="7.5" fontWeight="600">
              FULL (OLD)
            </text>
          </>
        )}

        {/* Primary active route path */}
        <path
          d={isRerouted ? "M 48 48 L 162 50 Q 232 16 304 26" : "M 48 48 Q 176 34 304 48"}
          fill="none"
          stroke="url(#routeGrad)"
          strokeWidth="3"
          strokeLinecap="round"
        />

        {/* Origin Hub node */}
        <circle cx="48" cy="48" r="8" fill="#0c2a4a" stroke="#38bdf8" strokeWidth="2" />
        <circle cx="48" cy="48" r="3" fill="#7dd3fc" />
        <text x="48" y="70" textAnchor="middle" fill="#94a3b8" fontSize="8" fontWeight="600">
          Hub ({prioritized.shelterCity})
        </text>

        {/* Target Shelter node */}
        <circle
          cx="304"
          cy={isRerouted ? 26 : 48}
          r="9"
          fill={isDelivered ? "#064e3b" : isRerouted ? "#451a03" : "#3f1021"}
          stroke={isDelivered ? "#10b981" : isRerouted ? "#fbbf24" : "#fb7185"}
          strokeWidth="2"
        />
        <text
          x="304"
          y={isRerouted ? 13 : 33}
          textAnchor="middle"
          fill={isDelivered ? "#6ee7b7" : isRerouted ? "#fde68a" : "#fecdd3"}
          fontSize="7.5"
          fontWeight="700"
        >
          {prioritized.shelterUrgency}
        </text>

        {/* Moving Volunteer Beacon */}
        <g transform={`translate(${progressX}, ${isRerouted ? 48 : isDelivered ? 48 : 42})`}>
          {!isDelivered && (
            <circle r="12" fill={isRerouted ? "#f59e0b" : "#38bdf8"} fillOpacity="0.22">
              <animate attributeName="r" values="8;16;8" dur="1.8s" repeatCount="indefinite" />
              <animate attributeName="fill-opacity" values="0.35;0.05;0.35" dur="1.8s" repeatCount="indefinite" />
            </circle>
          )}
          <circle
            r="7"
            fill={isDelivered ? "#10b981" : isRerouted ? "#f59e0b" : "#38bdf8"}
            stroke="#080f1d"
            strokeWidth="2"
          />
          <text y="-12" textAnchor="middle" fill="#e2e8f0" fontSize="8" fontWeight="700">
            {prioritized.volunteerName}
          </text>
        </g>
      </svg>

      <div className="mt-1 flex flex-wrap items-center justify-between gap-1.5 border-t border-[#1e2d4a] pt-1.5 text-[10px]">
        <div className="flex min-w-0 items-center gap-1 text-slate-300">
          {isRerouted ? (
            <Zap className="h-3 w-3 shrink-0 text-amber-400" />
          ) : isDelivered ? (
            <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-400" />
          ) : (
            <MapPin className="h-3 w-3 shrink-0 text-sky-400" />
          )}
          {isRerouted && prioritized.previousShelterName ? (
            <span className="truncate">
              <span className="text-slate-500 line-through">{prioritized.previousShelterName}</span>
              <ArrowRight className="mx-1 inline h-2.5 w-2.5 text-amber-300" />
              <strong className="text-amber-200">{prioritized.shelterName}</strong>
            </span>
          ) : (
            <span className="truncate font-medium text-white">{prioritized.shelterName}</span>
          )}
        </div>
        <span className="shrink-0 font-mono text-slate-400">
          {prioritized.distanceKm} km • v{prioritized.version}
        </span>
      </div>
    </div>
  );
}
