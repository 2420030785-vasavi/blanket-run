"use client";

import { ArrowRight, CheckCircle2, MapPin, Navigation } from "lucide-react";
import { CityName, Trip } from "@/lib/types";

interface MapLandmark {
  x: number;
  y: number;
  label: string;
  align?: "start" | "middle" | "end";
}

interface CityGeometry {
  waterPath: string;
  waterLabel: { x: number; y: number; text: string };
  hub: MapLandmark;
  altHub: MapLandmark;
  primaryShelter: MapLandmark;
  secondaryShelter: MapLandmark;
  cancelledPath: string;
  activePath: string;
  reroutePath: string;
  bikePoint: { x: number; y: number };
}

const CITY_MAPS: Record<CityName, CityGeometry> = {
  Hyderabad: {
    waterPath: "M 185 18 Q 202 58 176 92 T 192 178",
    waterLabel: { x: 204, y: 82, text: "Hussain Sagar" },
    hub: { x: 76, y: 68, label: "Banjara Hills Hub", align: "middle" },
    altHub: { x: 274, y: 46, label: "Secunderabad Hub", align: "middle" },
    primaryShelter: { x: 316, y: 120, label: "Nampally Station", align: "middle" },
    secondaryShelter: { x: 404, y: 152, label: "Charminar Refuge", align: "end" },
    cancelledPath: "M 76 68 Q 186 96 316 120",
    activePath: "M 76 68 Q 186 96 316 120",
    reroutePath: "M 192 92 Q 242 52 274 46 Q 350 72 404 152",
    bikePoint: { x: 192, y: 92 },
  },
  Delhi: {
    waterPath: "M 326 12 Q 358 58 336 106 T 360 184",
    waterLabel: { x: 368, y: 88, text: "Yamuna River" },
    hub: { x: 84, y: 132, label: "Hauz Khas Hub", align: "middle" },
    altHub: { x: 202, y: 46, label: "Kashmere Gate", align: "middle" },
    primaryShelter: { x: 306, y: 66, label: "Yamuna Pushta", align: "middle" },
    secondaryShelter: { x: 238, y: 146, label: "AIIMS Subway", align: "middle" },
    cancelledPath: "M 202 46 Q 254 50 306 66",
    activePath: "M 202 46 Q 254 50 306 66",
    reroutePath: "M 244 54 Q 168 90 84 132 Q 162 142 238 146",
    bikePoint: { x: 244, y: 54 },
  },
};

export function CityBikeMap({
  city,
  trip,
}: {
  city: CityName;
  trip?: Trip;
}) {
  const geo = CITY_MAPS[city];
  const isRerouted = Boolean(trip && (trip.status === "REROUTED" || trip.reroutePendingAccept));
  const isDelivered = Boolean(trip && trip.status === "DELIVERED");
  const isOrderSwap = Boolean(trip?.orderReplaced);

  const bikePos = isDelivered
    ? geo.primaryShelter
    : isRerouted
      ? geo.bikePoint
      : trip?.status === "CLAIMED"
        ? { x: geo.hub.x + 28, y: geo.hub.y + (city === "Hyderabad" ? 8 : -10) }
        : geo.bikePoint;

  const statusLabel = !trip
    ? `${city} Live Map • Idle`
    : isDelivered
      ? `Delivered • ${trip.shelterName}`
      : isOrderSwap && isRerouted
        ? `Order Swapped • Re-routing`
        : isRerouted
          ? `Rerouted • New Stop`
          : trip.status === "IN_TRANSIT"
            ? `En route • ${trip.distanceKm} km`
            : `Assigned • Ready to depart`;

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
      {/* Map Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <div className="flex h-6 w-6 items-center justify-center rounded-lg bg-slate-900 text-white">
            <Navigation className="h-3.5 w-3.5" />
          </div>
          <div>
            <div className="text-xs font-semibold text-slate-900">
              {city} Live Dispatch Map
            </div>
            <div className="text-[10px] text-slate-500">
              {trip ? `${trip.volunteerName} • ${trip.bundleTitle}` : "Claim a bundle to dispatch rider"}
            </div>
          </div>
        </div>
        <span
          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${
            isRerouted
              ? "border-amber-200 bg-amber-50 text-amber-800"
              : isDelivered
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : trip
                  ? "border-sky-200 bg-sky-50 text-sky-800"
                  : "border-slate-200 bg-slate-50 text-slate-600"
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              isRerouted
                ? "bg-amber-500 animate-pulse"
                : isDelivered
                  ? "bg-emerald-500"
                  : trip
                    ? "bg-sky-500 animate-pulse"
                    : "bg-slate-400"
            }`}
          />
          {statusLabel}
        </span>
      </div>

      {/* Crisp Light-Mode Rapido-Style Vector Map */}
      <div className="relative bg-[#f4f7fb]">
        <svg
          viewBox="0 0 460 185"
          className="block h-auto w-full"
          role="img"
          aria-label={`${city} live volunteer bike dispatch map`}
        >
          <defs>
            <pattern id={`grid-${city}`} width="32" height="32" patternUnits="userSpaceOnUse">
              <path d="M 32 0 L 0 0 0 32" fill="none" stroke="#e6ecf4" strokeWidth="1" />
            </pattern>
            <filter id="bikeShadow" x="-40%" y="-40%" width="180%" height="180%">
              <feDropShadow dx="0" dy="2" stdDeviation="2.2" floodColor="#0f172a" floodOpacity="0.2" />
            </filter>
          </defs>

          {/* Base soft street grid */}
          <rect width="460" height="185" fill={`url(#grid-${city})`} />

          {/* Subtle arterial roads */}
          <path d="M 0 124 Q 160 112 310 132 T 460 116" fill="none" stroke="#ffffff" strokeWidth="9" />
          <path d="M 0 124 Q 160 112 310 132 T 460 116" fill="none" stroke="#e2e8f0" strokeWidth="1" />
          <path d="M 110 0 Q 134 90 120 185" fill="none" stroke="#ffffff" strokeWidth="7" />
          <path d="M 275 0 Q 260 95 292 185" fill="none" stroke="#ffffff" strokeWidth="7" />
          <path d="M 0 58 Q 220 40 460 66" fill="none" stroke="#ffffff" strokeWidth="6" />

          {/* River / Lake */}
          <path d={geo.waterPath} fill="none" stroke="#bae6fd" strokeWidth="16" strokeLinecap="round" opacity="0.7" />
          <path d={geo.waterPath} fill="none" stroke="#7dd3fc" strokeWidth="2" strokeLinecap="round" opacity="0.5" />
          <text
            x={geo.waterLabel.x}
            y={geo.waterLabel.y}
            fill="#0284c7"
            fontSize="8.5"
            fontWeight="600"
            opacity="0.85"
          >
            {geo.waterLabel.text}
          </text>

          {/* Cancelled route in dashed red when rerouted or order swapped */}
          {isRerouted && (
            <path
              d={geo.cancelledPath}
              fill="none"
              stroke="#ef4444"
              strokeWidth="2.5"
              strokeDasharray="5 5"
              opacity="0.75"
            />
          )}

          {/* Active route path */}
          {!isRerouted && trip && (
            <path
              d={geo.activePath}
              fill="none"
              stroke={isDelivered ? "#10b981" : "#0ea5e9"}
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeDasharray={isDelivered ? undefined : "7 5"}
              className={isDelivered ? undefined : "animate-dash-flow"}
            />
          )}

          {/* New glowing emerald/amber route on mid-route swap or reroute */}
          {isRerouted && (
            <>
              <path
                d={geo.reroutePath}
                fill="none"
                stroke="#f59e0b"
                strokeWidth="7"
                strokeLinecap="round"
                opacity="0.22"
              />
              <path
                d={geo.reroutePath}
                fill="none"
                stroke="#059669"
                strokeWidth="3.2"
                strokeLinecap="round"
                strokeDasharray="8 5"
                className="animate-dash-flow"
              />
            </>
          )}

          {/* Hub pin */}
          <g transform={`translate(${geo.hub.x}, ${geo.hub.y})`}>
            <circle r="7" fill="#ffffff" stroke="#0f172a" strokeWidth="2.5" />
            <circle r="2.5" fill="#0f172a" />
            <rect x="-46" y="10" width="92" height="16" rx="8" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1" />
            <text y="21" textAnchor="middle" fill="#0f172a" fontSize="8.5" fontWeight="600">
              {geo.hub.label}
            </text>
          </g>

          {/* Alt Hub pin */}
          <g transform={`translate(${geo.altHub.x}, ${geo.altHub.y})`}>
            <circle r="6" fill="#ffffff" stroke="#475569" strokeWidth="2" />
            <rect x="-46" y="-26" width="92" height="16" rx="8" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1" />
            <text y="-15" textAnchor="middle" fill="#334155" fontSize="8.2" fontWeight="600">
              {geo.altHub.label}
            </text>
          </g>

          {/* Primary Shelter pin */}
          <g transform={`translate(${geo.primaryShelter.x}, ${geo.primaryShelter.y})`}>
            <circle
              r="8"
              fill={isRerouted && !isOrderSwap ? "#fee2e2" : isDelivered ? "#d1fae5" : "#ffe4e6"}
              stroke={isRerouted && !isOrderSwap ? "#dc2626" : isDelivered ? "#059669" : "#e11d48"}
              strokeWidth="2.2"
            />
            <circle r="3" fill={isDelivered ? "#059669" : "#e11d48"} />
            <rect x="-46" y="11" width="92" height="16" rx="8" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1" />
            <text
              y="22"
              textAnchor="middle"
              fill={isRerouted && !isOrderSwap ? "#dc2626" : "#0f172a"}
              fontSize="8.2"
              fontWeight="600"
              textDecoration={isRerouted && !isOrderSwap ? "line-through" : undefined}
            >
              {geo.primaryShelter.label}
            </text>
          </g>

          {/* Secondary Shelter pin (lights up on reroute) */}
          <g transform={`translate(${geo.secondaryShelter.x}, ${geo.secondaryShelter.y})`}>
            <circle
              r={isRerouted ? "9" : "6.5"}
              fill={isRerouted ? "#d1fae5" : "#f1f5f9"}
              stroke={isRerouted ? "#059669" : "#64748b"}
              strokeWidth={isRerouted ? "2.5" : "1.8"}
            />
            <circle r="2.8" fill={isRerouted ? "#059669" : "#64748b"} />
            <rect x="-54" y="11" width="100" height="16" rx="8" fill="#ffffff" stroke={isRerouted ? "#6ee7b7" : "#cbd5e1"} strokeWidth="1" />
            <text y="22" textAnchor="middle" fill={isRerouted ? "#047857" : "#475569"} fontSize="8.2" fontWeight="600">
              {geo.secondaryShelter.label}
            </text>
          </g>

          {/* Animated Delivery Bike Marker (Rapido-style) */}
          {trip && (
            <g
              transform={`translate(${bikePos.x}, ${bikePos.y})`}
              filter="url(#bikeShadow)"
              style={{ transition: "transform 700ms cubic-bezier(0.22, 1, 0.36, 1)" }}
            >
              {!isDelivered && (
                <circle r="15" fill={isRerouted ? "#f59e0b" : "#0ea5e9"} fillOpacity="0.18">
                  <animate attributeName="r" values="10;18;10" dur="1.7s" repeatCount="indefinite" />
                  <animate attributeName="fill-opacity" values="0.32;0.04;0.32" dur="1.7s" repeatCount="indefinite" />
                </circle>
              )}
              <circle
                r="12"
                fill={isDelivered ? "#059669" : isRerouted ? "#f59e0b" : "#0f172a"}
                stroke="#ffffff"
                strokeWidth="2.5"
              />
              {/* Crisp minimal scooter/bike glyph */}
              <g transform="translate(-7, -6)" stroke="#ffffff" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="2.5" cy="9.5" r="2" />
                <circle cx="11.5" cy="9.5" r="2" />
                <path d="M 4.5 9.5 L 7 5 L 10 5 L 11.5 9.5" />
                <path d="M 9 3 L 11.2 3 L 10 5" />
                <path d="M 2.5 7 L 5.8 7" />
              </g>
              {!isDelivered && (
                <animateTransform
                  attributeName="transform"
                  type="translate"
                  values={`${bikePos.x - 1} ${bikePos.y - 1}; ${bikePos.x + 2} ${bikePos.y + 1}; ${bikePos.x - 1} ${bikePos.y - 1}`}
                  dur={isRerouted ? "1.1s" : "3.2s"}
                  repeatCount="indefinite"
                />
              )}
            </g>
          )}
        </svg>
      </div>

      {/* Bottom Route Summary Bar */}
      {trip && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-white px-3.5 py-2 text-[11px]">
          <div className="flex min-w-0 items-center gap-1.5 text-slate-600">
            {isDelivered ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
            ) : (
              <MapPin className="h-3.5 w-3.5 shrink-0 text-rose-500" />
            )}
            {isRerouted && trip.previousItemTitle ? (
              <span className="truncate">
                <span className="text-slate-400 line-through">{trip.previousItemTitle}</span>
                <ArrowRight className="mx-1 inline h-3 w-3 text-amber-600" />
                <strong className="text-slate-900">{trip.bundleTitle}</strong>
              </span>
            ) : isRerouted && trip.previousShelterName ? (
              <span className="truncate">
                <span className="text-slate-400 line-through">{trip.previousShelterName}</span>
                <ArrowRight className="mx-1 inline h-3 w-3 text-amber-600" />
                <strong className="text-slate-900">{trip.shelterName}</strong>
              </span>
            ) : (
              <span className="truncate font-medium text-slate-800">{trip.shelterName}</span>
            )}
          </div>
          <span className="shrink-0 font-mono text-[10px] font-medium text-slate-500">
            {trip.distanceKm} km ETA
          </span>
        </div>
      )}
    </div>
  );
}
