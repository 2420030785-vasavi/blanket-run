"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  CheckCircle2,
  Clock,
  Cloud,
  Flame,
  Loader2,
  MapPin,
  Package,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Swords,
  ThermometerSnowflake,
  Users,
  Zap,
} from "lucide-react";
import { AwsStackModal } from "./AwsStackModal";
import { CityBikeMap } from "./CityBikeMap";
import { PhotoIntakeModal } from "./PhotoIntakeModal";
import { RoleSwitcher } from "./RoleSwitcher";
import { TelemetryBar } from "./TelemetryBar";
import { FALLBACK_IMAGE, REPLACEMENT_ITEMS } from "@/lib/presets";
import {
  AppStateSnapshot,
  Bundle,
  CityName,
  ClaimResult,
  Shelter,
  Trip,
  UrgencyLevel,
  UserRole,
  WarmthGrade,
} from "@/lib/types";

function warmthPill(grade: WarmthGrade) {
  switch (grade) {
    case "HEAVY_WINTER":
      return { label: "Heavy Winter", cls: "bg-rose-50 text-rose-700 border-rose-200" };
    case "MEDIUM":
      return { label: "Medium", cls: "bg-amber-50 text-amber-700 border-amber-200" };
    default:
      return { label: "Light", cls: "bg-sky-50 text-sky-700 border-sky-200" };
  }
}

function urgencyPill(level: UrgencyLevel) {
  switch (level) {
    case "RED":
      return { badge: "bg-rose-50 text-rose-700 border-rose-200", bar: "bg-rose-500" };
    case "AMBER":
      return { badge: "bg-amber-50 text-amber-700 border-amber-200", bar: "bg-amber-500" };
    default:
      return { badge: "bg-emerald-50 text-emerald-700 border-emerald-200", bar: "bg-emerald-500" };
  }
}

function TripProgressBar({ trip }: { trip: Trip }) {
  const isRerouted = trip.status === "REROUTED" || trip.reroutePendingAccept;
  const isDelivered = trip.status === "DELIVERED";
  const steps = [
    { label: "Claimed", done: true },
    { label: "In Transit", done: ["IN_TRANSIT", "REROUTED", "DELIVERED"].includes(trip.status) },
    {
      label: isRerouted ? "Accept Update" : trip.orderReplaced ? "Swapped" : "Route Check",
      done: isDelivered || (trip.rerouteCount > 0 && !trip.reroutePendingAccept),
      warn: isRerouted,
    },
    { label: "Delivered", done: isDelivered },
  ];

  return (
    <div className="mt-3 grid grid-cols-4 gap-1.5">
      {steps.map((s) => (
        <div key={s.label}>
          <div
            className={`h-1.5 w-full rounded-full ${
              s.warn ? "bg-amber-400" : s.done ? "bg-emerald-500" : "bg-slate-200"
            }`}
          />
          <div
            className={`mt-1 text-[10px] font-medium ${
              s.warn ? "text-amber-700" : s.done ? "text-emerald-700" : "text-slate-400"
            }`}
          >
            {s.label}
          </div>
        </div>
      ))}
    </div>
  );
}

function generateId(): string {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

interface RaceBannerResult {
  bundleTitle: string;
  winner: string;
  blocked: { vol: string; ms: number }[];
  winnerMs: number;
}

export function CommandCenter({ initialState }: { initialState: AppStateSnapshot }) {
  const [state, setState] = useState<AppStateSnapshot>(initialState);
  const [city, setCity] = useState<CityName>("Hyderabad");
  const [role, setRole] = useState<UserRole>("Volunteer A");
  const [intakeOpen, setIntakeOpen] = useState(false);
  const [stackOpen, setStackOpen] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [toast, setToast] = useState<{ kind: "ok" | "warn" | "err"; text: string } | null>(null);
  const [raceBanner, setRaceBanner] = useState<RaceBannerResult | null>(null);
  const [surgeRunning, setSurgeRunning] = useState(false);
  const [draftOcc, setDraftOcc] = useState<Record<string, number>>({});
  const [replaceChoice, setReplaceChoice] = useState<Record<string, string>>({});

  const isAdmin = role === "Shelter Admin";

  const showToast = useCallback((kind: "ok" | "warn" | "err", text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => {
      setToast((cur) => (cur?.text === text ? null : cur));
    }, 5200);
  }, []);

  const refreshState = useCallback(async () => {
    const res = await fetch("/api/state", { cache: "no-store" });
    if (res.ok) {
      const next = (await res.json()) as AppStateSnapshot;
      setState(next);
      return next;
    }
    return null;
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!surgeRunning) void refreshState();
    }, 1500);
    return () => window.clearInterval(timer);
  }, [refreshState, surgeRunning]);

  const handleSeed = async () => {
    setBusyAction("seed");
    try {
      const res = await fetch("/api/seed", { method: "POST" });
      const data = await res.json();
      if (data.state) setState(data.state);
      else await refreshState();
      setRaceBanner(null);
      setDraftOcc({});
      showToast("ok", "Seeded Hyderabad & Delhi stock, shelters, and active orders.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleClaim = async (bundle: Bundle) => {
    if (isAdmin) return;
    setBusyAction(`claim-${bundle.id}`);
    try {
      const res = await fetch("/api/bundles/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bundleId: bundle.id,
          expectedVersion: bundle.version,
          volunteerId: role,
          idempotencyKey: generateId(),
        }),
      });
      const data = (await res.json()) as ClaimResult;
      if (res.status === 200) {
        showToast("ok", `${role} locked ${bundle.title} (200 OK).`);
      } else if (res.status === 409) {
        showToast("warn", `Blocked by DynamoDB ConditionExpression (409 Conflict).`);
      } else {
        showToast("err", data.message || "Could not claim bundle.");
      }
      await refreshState();
    } finally {
      setBusyAction(null);
    }
  };

  const handleRaceClaim = async (bundle: Bundle) => {
    setBusyAction(`race-${bundle.id}`);
    try {
      const results = await Promise.all(
        ["Volunteer A", "Volunteer B"].map(async (vol) => {
          const res = await fetch("/api/bundles/claim", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              bundleId: bundle.id,
              expectedVersion: bundle.version,
              volunteerId: vol,
              idempotencyKey: generateId(),
            }),
          });
          const body = (await res.json()) as ClaimResult;
          return { vol, status: res.status, ms: body.latencyMs };
        })
      );

      const winner = results.find((r) => r.status === 200);
      const blocked = results.filter((r) => r.status === 409).map((r) => ({ vol: r.vol, ms: r.ms }));
      if (winner) {
        setRaceBanner({
          bundleTitle: bundle.title,
          winner: winner.vol,
          winnerMs: winner.ms,
          blocked,
        });
      }
      await refreshState();
    } finally {
      setBusyAction(null);
    }
  };

  const handleSimulateSurge = async () => {
    if (surgeRunning) return;
    setSurgeRunning(true);
    try {
      let current = await refreshState();
      let target = current?.bundles.find((b) => b.city === city && b.status === "AVAILABLE");
      if (!target) {
        const vRes = await fetch("/api/bundles/verify-photo", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            presetId: city === "Hyderabad" ? "preset-jackets-hyd" : "preset-wool-delhi",
            city,
          }),
        });
        const vJson = await vRes.json();
        target = vJson.bundle as Bundle;
      }
      if (!target) return;

      const contenders = ["Volunteer A", "Volunteer B", "Runner 3", "Runner 4", "Runner 5"];
      const race = await Promise.all(
        contenders.map(async (vol) => {
          const res = await fetch("/api/bundles/claim", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              bundleId: target!.id,
              expectedVersion: target!.version,
              volunteerId: vol,
              idempotencyKey: generateId(),
            }),
          });
          const body = (await res.json()) as ClaimResult;
          return { vol, status: res.status, ms: body.latencyMs };
        })
      );

      const winner = race.find((r) => r.status === 200);
      const blocked = race.filter((r) => r.status === 409).map((r) => ({ vol: r.vol, ms: r.ms }));
      if (winner) {
        setRaceBanner({
          bundleTitle: target.title,
          winner: winner.vol,
          winnerMs: winner.ms,
          blocked,
        });
      }

      // Also simulate a mid-route cold-wave alert
      await fetch("/api/weather/cold-wave", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ city, dropDegrees: 3 }),
      });

      current = await refreshState();
      const activeTrip = current?.trips.find(
        (t) => t.shelterCity === city && ["CLAIMED", "IN_TRANSIT"].includes(t.status)
      );
      if (activeTrip) {
        await fetch(`/api/trips/${activeTrip.id}/modify-order`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            replacementKey: "wool-shawl",
            reason: `Surge alert in ${city}: upgraded active order to Wool Shawl Pack`,
          }),
        });
      }

      await refreshState();
      showToast(
        "ok",
        `Surge finished: 1 claim locked (200 OK), ${blocked.length} conflicts blocked (409), and active route updated.`
      );
    } finally {
      setSurgeRunning(false);
    }
  };

  const handleModifyOrder = async (trip: Trip) => {
    const key = replaceChoice[trip.id] || "wool-shawl";
    const chosen = REPLACEMENT_ITEMS.find((i) => i.key === key) || REPLACEMENT_ITEMS[0];
    setBusyAction(`swap-${trip.id}`);
    try {
      const res = await fetch(`/api/trips/${trip.id}/modify-order`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          replacementKey: chosen.key,
          reason: `Mid-Route Order Replaced: ${trip.bundleTitle} → ${chosen.label}`,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        showToast(
          "warn",
          `Mid-route swap complete: ${trip.bundleTitle} → ${chosen.label} (${trip.volunteerName} notified).`
        );
      }
      await refreshState();
    } finally {
      setBusyAction(null);
    }
  };

  const handleShelterFull = async (shelter: Shelter) => {
    setBusyAction(`full-${shelter.id}`);
    try {
      const res = await fetch(`/api/shelters/${shelter.id}/full`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: `${shelter.name} reached capacity mid-route` }),
      });
      const data = await res.json();
      const count = data.reroutedTrips?.length ?? 0;
      showToast(
        count > 0 ? "warn" : "ok",
        count > 0
          ? `${shelter.name} marked full — rerouted ${count} active delivery.`
          : `${shelter.name} marked full.`
      );
      await refreshState();
    } finally {
      setBusyAction(null);
    }
  };

  const handleShelterReopen = async (shelter: Shelter) => {
    setBusyAction(`open-${shelter.id}`);
    try {
      await fetch(`/api/shelters/${shelter.id}/reopen`, { method: "POST" });
      showToast("ok", `${shelter.name} reopened for deliveries.`);
      await refreshState();
    } finally {
      setBusyAction(null);
    }
  };

  const handleOccupancy = async (shelter: Shelter, nextOccupied: number) => {
    setBusyAction(`occ-${shelter.id}`);
    try {
      const res = await fetch(`/api/shelters/${shelter.id}/occupancy`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ occupiedCount: nextOccupied, autoRerouteAtCapacity: true }),
      });
      const data = await res.json();
      if (data.reroutedTrips?.length) {
        showToast("warn", `${shelter.name} hit full capacity — auto-rerouted active bike.`);
      } else {
        showToast("ok", `${shelter.name} occupancy updated to ${nextOccupied}/${shelter.totalCapacity}.`);
      }
      await refreshState();
    } finally {
      setBusyAction(null);
    }
  };

  const handleTripAction = async (
    trip: Trip,
    action: "START_TRANSIT" | "ACCEPT_REROUTE" | "DELIVER"
  ) => {
    setBusyAction(`trip-${trip.id}-${action}`);
    try {
      const res = await fetch(`/api/trips/${trip.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (data.ok) {
        showToast(
          "ok",
          action === "ACCEPT_REROUTE"
            ? `Accepted updated route to ${data.trip.shelterName}.`
            : action === "DELIVER"
              ? `Confirmed delivery of ${trip.bundleTitle}!`
              : `${trip.bundleTitle} is now en route.`
        );
      }
      await refreshState();
    } finally {
      setBusyAction(null);
    }
  };

  // Filtered city views
  const cityWeather = state.weather.find((w) => w.city === city);
  const cityBundles = state.bundles.filter((b) => b.city === city);
  const cityShelters = state.shelters.filter((s) => s.city === city);
  const cityTrips = state.trips.filter((t) => t.shelterCity === city);

  // Choose active delivery for the bike map
  const myTrip =
    cityTrips.find((t) => !isAdmin && t.volunteerName === role && t.reroutePendingAccept) ||
    cityTrips.find((t) => !isAdmin && t.volunteerName === role && t.status !== "DELIVERED") ||
    cityTrips.find((t) => t.reroutePendingAccept) ||
    cityTrips.find((t) => t.status !== "DELIVERED") ||
    cityTrips[0];

  const myActiveTrips = isAdmin
    ? cityTrips
    : [
        ...cityTrips.filter((t) => t.volunteerName === role),
        ...cityTrips.filter((t) => t.volunteerName !== role),
      ];

  const isLive = state.backend.storageMode === "aws-dynamodb";

  const volunteerProfile =
    role === "Volunteer A"
      ? {
          id: "VOL-A1",
          zone: city === "Hyderabad" ? "Banjara Hills Zone" : "Hauz Khas Zone",
          badgeCls: "border-sky-200 bg-sky-50 text-sky-800",
          dotCls: "bg-sky-500",
        }
      : {
          id: "VOL-B2",
          zone: city === "Hyderabad" ? "Secunderabad Zone" : "Kashmere Gate Zone",
          badgeCls: "border-violet-200 bg-violet-50 text-violet-800",
          dotCls: "bg-violet-500",
        };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900 overflow-x-hidden">
      {/* Clean White Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-2.5 px-3 py-2.5 sm:gap-3 sm:px-6 sm:py-3">
          {/* Brand + Weather */}
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-900 text-white shadow-xs">
              <ThermometerSnowflake className="h-4.5 w-4.5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-bold tracking-tight text-slate-900">Blanket Run</h1>
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                  <span className={`h-1.5 w-1.5 rounded-full ${isLive ? "bg-emerald-500" : "bg-amber-500"}`} />
                  {isLive ? "Live" : "Local"}
                </span>
                {cityWeather && (
                  <span className="hidden text-xs font-medium text-slate-500 sm:inline">
                    {city} • {cityWeather.tempC}°C tonight
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500">
                Real-time winter relief dispatch & atomic stock control
              </p>
            </div>
          </div>

          {/* Center: City Sync + Workspace Tabs */}
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <div
              className="flex flex-wrap items-center rounded-xl border border-slate-200 bg-slate-100/90 p-1"
              role="group"
              aria-label="City switcher"
            >
              {(["Hyderabad", "Delhi"] as CityName[]).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => {
                    setCity(c);
                    setRaceBanner(null);
                  }}
                  className={`rounded-lg px-2.5 py-1.5 text-[11px] sm:px-3 sm:text-xs font-medium transition cursor-pointer ${
                    city === c
                      ? "bg-white text-slate-900 shadow-xs ring-1 ring-slate-200/80"
                      : "text-slate-500 hover:text-slate-800"
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>

            <RoleSwitcher role={role} onChange={setRole} />
          </div>

          {/* Right: Compact Action Controls */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setIntakeOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 cursor-pointer"
            >
              <Camera className="h-3.5 w-3.5 text-slate-500" />
              <span className="hidden sm:inline">Verify Photo</span>
            </button>

            <button
              type="button"
              onClick={handleSimulateSurge}
              disabled={surgeRunning}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
            >
              {surgeRunning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Flame className="h-3.5 w-3.5 text-amber-400" />}
              <span>{surgeRunning ? "Running..." : "Simulate Surge"}</span>
            </button>

            <button
              type="button"
              onClick={handleSeed}
              disabled={busyAction === "seed"}
              title="Reset & seed demo stock and active orders"
              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 transition hover:bg-slate-50 hover:text-slate-800 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${busyAction === "seed" ? "animate-spin" : ""}`} />
            </button>

            <button
              type="button"
              onClick={() => setStackOpen(true)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] font-medium text-slate-600 transition hover:bg-slate-100 cursor-pointer"
            >
              <Cloud className="h-3 w-3 text-sky-600" />
              AWS Stack
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-[1360px] flex-1 px-4 py-5 sm:px-6">
        {/* Crisp Toast Feedback */}
        {toast && (
          <div
            className={`mb-4 flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium shadow-xs ${
              toast.kind === "ok"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : toast.kind === "warn"
                  ? "border-amber-200 bg-amber-50 text-amber-900"
                  : "border-rose-200 bg-rose-50 text-rose-800"
            }`}
          >
            <span>{toast.text}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="text-[11px] font-medium opacity-70 hover:opacity-100 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Atomic Race Claim Outcome Banner */}
        {raceBanner && (
          <div className="mb-4 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs">
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                <Swords className="h-4 w-4 text-slate-700" />
                Concurrent Claim Race Result — {raceBanner.bundleTitle}
              </div>
              <button
                type="button"
                onClick={() => setRaceBanner(null)}
                className="text-[11px] text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                Close
              </button>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                <span className="font-semibold">
                  ✅ {raceBanner.winner} Locked Stock (200 OK)
                </span>
                <span className="font-mono text-[10px] text-emerald-700">
                  {raceBanner.winnerMs}ms
                </span>
              </div>
              {raceBanner.blocked.map((b) => (
                <div
                  key={b.vol}
                  className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900"
                >
                  <span className="font-semibold">
                    ⛔ {b.vol} Blocked by DynamoDB ConditionExpression (409 Conflict)
                  </span>
                  <span className="font-mono text-[10px] text-rose-700">{b.ms}ms</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* WORKSPACE 1: VOLUNTEER A / VOLUNTEER B (2 Spacious Columns) */}
        {!isAdmin && (
          <div className="space-y-4">
            {/* Distinct Active Volunteer Profile Header */}
            <div className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${volunteerProfile.badgeCls}`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className={`h-2 w-2 rounded-full ${volunteerProfile.dotCls}`} />
                <span className="font-semibold">{role}</span>
                <span className="opacity-50">•</span>
                <span className="font-mono text-[11px] font-semibold">ID: {volunteerProfile.id}</span>
                <span className="opacity-50">•</span>
                <span className="font-medium">{volunteerProfile.zone}</span>
              </div>
              <span className="text-[11px] opacity-80">
                Shared {city} stock • Syncs every 1.5s
              </span>
            </div>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Left Column: Collection Point Stock */}
            <section className="rounded-2xl bg-slate-100/80 p-4 lg:col-span-6">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Collection Point Stock ({city})
                  </h2>
                  <p className="text-xs text-slate-500">
                    Verified by Bedrock Nova Lite • Claiming as <strong>{role}</strong>
                  </p>
                </div>
                <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-medium text-slate-600 shadow-2xs ring-1 ring-slate-200">
                  {cityBundles.filter((b) => b.status === "AVAILABLE").length} available
                </span>
              </div>

              <div className="space-y-3">
                {cityBundles.map((bundle) => {
                  const wp = warmthPill(bundle.warmthGrade);
                  const isAvailable = bundle.status === "AVAILABLE";
                  return (
                    <article
                      key={bundle.id}
                      className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs transition hover:border-slate-300"
                    >
                      <div className="flex gap-3.5">
                        {/* Real Photography Thumbnail */}
                        <div className="h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-slate-100">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={bundle.photoDataUrl || FALLBACK_IMAGE}
                            alt={bundle.title}
                            onError={(e) => {
                              (e.currentTarget as HTMLImageElement).src = FALLBACK_IMAGE;
                            }}
                            className="h-full w-full object-cover"
                          />
                        </div>

                        <div className="flex min-w-0 flex-1 flex-col justify-between">
                          <div>
                            <div className="flex items-start justify-between gap-2">
                              <h3 className="truncate text-sm font-semibold text-slate-900">
                                {bundle.title}
                              </h3>
                              <span
                                className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                  isAvailable
                                    ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                                    : bundle.claimedBy === "Volunteer A"
                                      ? "bg-sky-50 text-sky-700 ring-1 ring-sky-200"
                                      : bundle.claimedBy === "Volunteer B"
                                        ? "bg-violet-50 text-violet-700 ring-1 ring-violet-200"
                                        : "bg-slate-100 text-slate-600"
                                }`}
                              >
                                {isAvailable ? "Available" : `Locked by ${bundle.claimedBy || "Volunteer"}`}
                              </span>
                            </div>

                            <div className="mt-0.5 flex items-center gap-1 text-xs text-slate-500">
                              <MapPin className="h-3 w-3 shrink-0" />
                              <span className="truncate">{bundle.collectionPointName}</span>
                              <span>•</span>
                              <span className="font-medium text-slate-700">
                                {bundle.itemCount} items
                              </span>
                            </div>

                            <div className="mt-2 flex flex-wrap items-center gap-1.5">
                              <span className={`rounded-md border px-2 py-0.5 text-[10px] font-medium ${wp.cls}`}>
                                {wp.label}
                              </span>
                              <span className="inline-flex items-center gap-1 rounded-md border border-violet-200 bg-violet-50 px-2 py-0.5 text-[10px] font-medium text-violet-700">
                                <Sparkles className="h-2.5 w-2.5" />
                                {bundle.verificationSource === "bedrock-nova-lite"
                                  ? `Bedrock ${Math.round(bundle.confidence * 100)}%`
                                  : `Verified ${Math.round(bundle.confidence * 100)}%`}
                              </span>
                            </div>
                          </div>

                          {isAvailable ? (
                            <div className="mt-2.5 flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={() => handleClaim(bundle)}
                                disabled={
                                  busyAction === `claim-${bundle.id}` ||
                                  busyAction === `race-${bundle.id}`
                                }
                                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                              >
                                {busyAction === `claim-${bundle.id}` ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Package className="h-3.5 w-3.5" />
                                )}
                                Claim Bundle
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRaceClaim(bundle)}
                                disabled={
                                  busyAction === `race-${bundle.id}` ||
                                  busyAction === `claim-${bundle.id}`
                                }
                                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
                              >
                                {busyAction === `race-${bundle.id}` ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Swords className="h-3.5 w-3.5 text-rose-500" />
                                )}
                                Race Claim (Vol A vs Vol B)
                              </button>
                            </div>
                          ) : (
                            <div className="mt-2.5 text-[11px] text-slate-500">
                              {bundle.itemBreakdown}
                            </div>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>

            {/* Right Column: Rapido Bike Map + Active Delivery */}
            <section className="space-y-4 rounded-2xl bg-slate-100/80 p-4 lg:col-span-6">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Live Map & Active Delivery
                  </h2>
                  <p className="text-xs text-slate-500">
                    Instant route updates when shelters adjust orders mid-route
                  </p>
                </div>
              </div>

              <CityBikeMap city={city} trip={myTrip} />

              <div className="space-y-3">
                {myActiveTrips.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-500">
                    No active deliveries in {city}. Claim a bundle on the left to dispatch.
                  </div>
                ) : (
                  myActiveTrips.map((trip) => {
                    const isMine = trip.volunteerName === role;
                    const isRerouted = trip.status === "REROUTED" || trip.reroutePendingAccept;
                    const isDelivered = trip.status === "DELIVERED";
                    return (
                      <article
                        key={trip.id}
                        className={`rounded-xl border bg-white p-4 shadow-xs transition ${
                          isRerouted
                            ? "animate-soft-reroute border-amber-300"
                            : isMine
                              ? "border-slate-900/20 ring-1 ring-slate-900/5"
                              : "border-slate-200"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2">
                              <h3 className="text-sm font-semibold text-slate-900">
                                {trip.bundleTitle}
                              </h3>
                              <span
                                className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                                  isDelivered
                                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                    : isRerouted
                                      ? "border-amber-200 bg-amber-50 text-amber-800"
                                      : "border-sky-200 bg-sky-50 text-sky-700"
                                }`}
                              >
                                {isDelivered
                                  ? "Delivered"
                                  : isRerouted
                                    ? "Action Needed"
                                    : trip.status === "IN_TRANSIT"
                                      ? "En Route"
                                      : "Assigned"}
                              </span>
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-slate-500">
                              <span>{trip.shelterName}</span>
                              <span>•</span>
                              <span>{trip.bundleItemCount} items</span>
                              <span>•</span>
                              <span>{trip.distanceKm} km</span>
                              <span>•</span>
                              <span
                                className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                  trip.volunteerName === "Volunteer A"
                                    ? "bg-sky-50 text-sky-700 ring-1 ring-sky-200"
                                    : trip.volunteerName === "Volunteer B"
                                      ? "bg-violet-50 text-violet-700 ring-1 ring-violet-200"
                                      : "bg-slate-100 text-slate-700"
                                }`}
                              >
                                Locked by {trip.volunteerName}
                              </span>
                            </div>
                          </div>
                        </div>

                        <TripProgressBar trip={trip} />

                        {/* Prominent Mid-Route Order Swap / Reroute Banner */}
                        {trip.reroutePendingAccept && (
                          <div className="mt-3.5 rounded-xl border border-amber-200 bg-amber-50 p-3">
                            <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-900">
                              <Zap className="h-3.5 w-3.5 text-amber-600" />
                              {trip.orderReplaced && trip.previousItemTitle
                                ? `Mid-Route Order Replaced: ${trip.previousItemTitle} → ${trip.bundleTitle}`
                                : `Route Changed: ${trip.previousShelterName || "Previous Shelter"} → ${trip.shelterName}`}
                            </div>
                            <p className="mt-1 text-[11px] text-amber-800">
                              Updated atomically by Shelters Control. Tap below to confirm the new pickup/route.
                            </p>
                            <button
                              type="button"
                              onClick={() => handleTripAction(trip, "ACCEPT_REROUTE")}
                              disabled={busyAction === `trip-${trip.id}-ACCEPT_REROUTE`}
                              className="mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 cursor-pointer"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                              Accept Updated Route
                            </button>
                          </div>
                        )}

                        {!isDelivered && (
                          <div className="mt-3 flex gap-2">
                            {trip.status === "CLAIMED" && (
                              <button
                                type="button"
                                onClick={() => handleTripAction(trip, "START_TRANSIT")}
                                className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
                              >
                                Start Transit
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleTripAction(trip, "DELIVER")}
                              className="flex-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-500 cursor-pointer"
                            >
                              Confirm Delivery
                            </button>
                          </div>
                        )}
                      </article>
                    );
                  })
                )}
              </div>
            </section>
          </div>
          </div>
        )}

        {/* WORKSPACE 2: SHELTERS CONTROL (Dedicated Shelter Demand & Mid-Route Order Editor) */}
        {isAdmin && (
          <section className="rounded-2xl bg-slate-100/80 p-4">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Shelters Control & Mid-Route Order Editor ({city})
                </h2>
                <p className="text-xs text-slate-500">
                  Monitor occupancy, replace items on active orders mid-route, or reroute bikes when capacity fills.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIntakeOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
              >
                <Camera className="h-3.5 w-3.5" />
                Add Verified Stock
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {cityShelters.map((shelter) => {
                const up = urgencyPill(shelter.urgencyLevel);
                const displayedOcc = draftOcc[shelter.id] ?? shelter.occupiedCount;
                const pct = Math.min(
                  100,
                  Math.round((displayedOcc / Math.max(1, shelter.totalCapacity)) * 100)
                );
                const isFull = shelter.status === "FULL";
                const bookedTrip = cityTrips.find(
                  (t) => t.shelterId === shelter.id && t.status !== "DELIVERED"
                );
                const selectedSwap =
                  (bookedTrip && replaceChoice[bookedTrip.id]) || "wool-shawl";

                return (
                  <article
                    key={shelter.id}
                    className={`flex flex-col rounded-xl border bg-white p-4 shadow-xs ${
                      isFull ? "border-slate-200 opacity-80" : "border-slate-200"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-sm font-semibold text-slate-900">{shelter.name}</h3>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                              isFull
                                ? "border-slate-200 bg-slate-100 text-slate-500"
                                : up.badge
                            }`}
                          >
                            {isFull ? "FULL" : shelter.urgencyLevel}
                          </span>
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500">
                          {shelter.area} • {shelter.overnightTempC}°C tonight
                        </div>
                      </div>
                      <div className="text-right text-xs text-slate-500">
                        <div className="flex items-center justify-end gap-1 font-medium text-slate-800">
                          <Users className="h-3.5 w-3.5 text-slate-400" />
                          {shelter.vulnerableCount} vulnerable
                        </div>
                        <div className="mt-0.5 flex items-center justify-end gap-1 text-[11px]">
                          <Clock className="h-3 w-3 text-slate-400" />
                          {shelter.hoursSinceLastDelivery}h since last aid
                        </div>
                      </div>
                    </div>

                    {/* Occupancy Bar + Controls */}
                    <div className="mt-3">
                      <div className="mb-1 flex justify-between text-[11px] text-slate-600">
                        <span>
                          Occupancy <strong>{displayedOcc}</strong>/{shelter.totalCapacity} ({pct}%)
                        </span>
                        <span>Score {shelter.urgencyScore}</span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className={`h-full rounded-full transition-all ${isFull ? "bg-slate-400" : up.bar}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>

                      {!isFull && (
                        <div className="mt-2.5 flex items-center gap-2">
                          <input
                            type="range"
                            min={0}
                            max={shelter.totalCapacity}
                            value={displayedOcc}
                            aria-label={`Occupancy for ${shelter.name}`}
                            onChange={(e) =>
                              setDraftOcc((prev) => ({
                                ...prev,
                                [shelter.id]: Number(e.target.value),
                              }))
                            }
                            onMouseUp={(e) =>
                              void handleOccupancy(
                                shelter,
                                Number((e.target as HTMLInputElement).value)
                              )
                            }
                            onTouchEnd={(e) =>
                              void handleOccupancy(
                                shelter,
                                Number((e.target as HTMLInputElement).value)
                              )
                            }
                            className="h-1.5 flex-1 cursor-pointer accent-slate-900"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              void handleOccupancy(
                                shelter,
                                Math.min(shelter.totalCapacity, shelter.occupiedCount + 10)
                              )
                            }
                            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                          >
                            <Plus className="h-3 w-3" />
                            10 Arrivals
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Currently Booked Order & Modify Mid-Route Editor */}
                    <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3">
                      {bookedTrip ? (
                        <>
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-slate-900">
                              Booked Order: {bookedTrip.bundleTitle}
                            </span>
                            <span className="text-[11px] text-slate-500">
                              En route with {bookedTrip.volunteerName}
                            </span>
                          </div>
                          {bookedTrip.orderReplaced && bookedTrip.previousItemTitle && (
                            <div className="mt-1 text-[11px] text-amber-700">
                              Previously: <span className="line-through">{bookedTrip.previousItemTitle}</span>
                              <ArrowRight className="mx-1 inline h-3 w-3" />
                              {bookedTrip.bundleTitle}
                            </div>
                          )}

                          <div className="mt-2.5 flex flex-wrap gap-2">
                            <select
                              value={selectedSwap}
                              onChange={(e) =>
                                setReplaceChoice((prev) => ({
                                  ...prev,
                                  [bookedTrip.id]: e.target.value,
                                }))
                              }
                              aria-label="Replacement item"
                              className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-slate-400 focus:outline-none"
                            >
                              {REPLACEMENT_ITEMS.map((item) => (
                                <option key={item.key} value={item.key}>
                                  Replace → {item.label} ({item.itemCount} pcs)
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={() => handleModifyOrder(bookedTrip)}
                              disabled={busyAction === `swap-${bookedTrip.id}`}
                              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                            >
                              {busyAction === `swap-${bookedTrip.id}` ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Zap className="h-3.5 w-3.5 text-amber-400" />
                              )}
                              Replace Item
                            </button>
                          </div>
                        </>
                      ) : (
                        <div className="flex items-center gap-1.5 text-xs text-slate-500">
                          <ShieldCheck className="h-3.5 w-3.5 text-slate-400" />
                          No active incoming order right now.
                        </div>
                      )}
                    </div>

                    <div className="mt-3">
                      {isFull ? (
                        <button
                          type="button"
                          onClick={() => handleShelterReopen(shelter)}
                          className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Reopen Shelter
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleShelterFull(shelter)}
                          disabled={busyAction === `full-${shelter.id}`}
                          className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-600 transition hover:bg-rose-50 cursor-pointer"
                        >
                          <AlertTriangle className="h-3.5 w-3.5" />
                          Mark Shelter Full / Reroute
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}
      </main>

      {/* Slim 1-Line Live Telemetry Bar */}
      <TelemetryBar
        metrics={state.metrics}
        logs={state.logs}
        backend={state.backend}
      />

      <PhotoIntakeModal
        open={intakeOpen}
        defaultCity={city}
        onClose={() => setIntakeOpen(false)}
        onVerified={(bundle) => {
          setCity(bundle.city);
          showToast(
            "ok",
            `Verified ${bundle.itemCount} items (${bundle.title}) and published to ${bundle.city}.`
          );
          void refreshState();
        }}
      />

      <AwsStackModal
        open={stackOpen}
        onClose={() => setStackOpen(false)}
        backend={state.backend}
      />
    </div>
  );
}
