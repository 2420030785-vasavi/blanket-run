import crypto from "crypto";
import { buildSeedData } from "./seed-data";
import { computeUrgency, sortSheltersByUrgency } from "./scoring";
import {
  Bundle,
  CityName,
  ClaimResult,
  CollectionPoint,
  Shelter,
  TelemetryLog,
  TelemetryMetrics,
  Trip,
  WeatherState,
} from "./types";

interface LocalDbState {
  collectionPoints: Map<string, CollectionPoint>;
  bundles: Map<string, Bundle>;
  shelters: Map<string, Shelter>;
  trips: Map<string, Trip>;
  weather: Map<CityName, WeatherState>;
  idempotency: Map<string, { bundleId: string; tripId: string; volunteerId: string; result: ClaimResult }>;
  metrics: TelemetryMetrics;
  logs: TelemetryLog[];
}

declare global {
  // eslint-disable-next-line no-var
  var __blanketRunLocalDb: LocalDbState | undefined;
}

function initFromSeed(): LocalDbState {
  const seed = buildSeedData();
  const state: LocalDbState = {
    collectionPoints: new Map(seed.collectionPoints.map((c) => [c.id, c])),
    bundles: new Map(seed.bundles.map((b) => [b.id, b])),
    shelters: new Map(seed.shelters.map((s) => [s.id, s])),
    trips: new Map(seed.trips.map((t) => [t.id, t])),
    weather: new Map(seed.weather.map((w) => [w.city, w])),
    idempotency: new Map(),
    metrics: { ...seed.metrics },
    logs: [...seed.logs],
  };
  return state;
}

function getDb(): LocalDbState {
  if (!globalThis.__blanketRunLocalDb) {
    globalThis.__blanketRunLocalDb = initFromSeed();
  }
  return globalThis.__blanketRunLocalDb;
}

function pushLog(db: LocalDbState, entry: Omit<TelemetryLog, "id" | "createdAt">) {
  const now = new Date().toISOString();
  db.logs.unshift({
    id: crypto.randomUUID(),
    createdAt: now,
    ...entry,
  });
  if (db.logs.length > 60) {
    db.logs.length = 60;
  }
}

export const localStore = {
  getSnapshot() {
    const db = getDb();
    const shelters = sortSheltersByUrgency(Array.from(db.shelters.values()));
    const bundles = Array.from(db.bundles.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
    const trips = Array.from(db.trips.values()).sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt)
    );
    return {
      collectionPoints: Array.from(db.collectionPoints.values()),
      bundles,
      shelters,
      trips,
      weather: Array.from(db.weather.values()),
      metrics: { ...db.metrics },
      logs: [...db.logs],
    };
  },

  seed() {
    globalThis.__blanketRunLocalDb = initFromSeed();
    return this.getSnapshot();
  },

  addBundle(bundle: Bundle) {
    const db = getDb();
    db.bundles.set(bundle.id, bundle);
    db.metrics.photosVerified += 1;
    db.metrics.updatedAt = new Date().toISOString();
    pushLog(db, {
      level: "BEDROCK",
      source: bundle.verificationSource === "bedrock-nova-lite" ? "Bedrock Nova Lite" : "Intake Fallback",
      message: `Verified ${bundle.itemCount}× ${bundle.warmthGrade} (${bundle.title}) in ${bundle.city}.`,
      detail: bundle.verificationNote || bundle.itemBreakdown,
    });
    return bundle;
  },

  /**
   * Synchronous atomic claim mirroring DynamoDB UpdateCommand:
   * ConditionExpression: "#status = :available AND #version = :expectedVersion"
   * plus idempotencyKey replay protection.
   */
  claimBundle(params: {
    bundleId: string;
    expectedVersion: number;
    volunteerId: string;
    idempotencyKey: string;
    preferredShelterId?: string;
  }): ClaimResult {
    const started = Date.now();
    const db = getDb();
    const condExpr = "#status = :available AND #version = :expectedVersion";

    // Idempotency replay check (matches IDEMP#<key> item in DynamoDB)
    const existingIdemp = db.idempotency.get(params.idempotencyKey);
    if (existingIdemp) {
      db.metrics.idempotentReplays += 1;
      db.metrics.updatedAt = new Date().toISOString();
      pushLog(db, {
        level: "IDEMPOTENT",
        source: "IdempotencyGuard",
        message: `Duplicate retry from ${params.volunteerId} for ${params.bundleId} replayed safely (key=${params.idempotencyKey.slice(0, 8)}…).`,
      });
      return {
        ...existingIdemp.result,
        outcome: "IDEMPOTENT_REPLAY",
        message: "Duplicate request safely replayed via idempotencyKey — zero double-claim.",
        latencyMs: Date.now() - started,
      };
    }

    const bundle = db.bundles.get(params.bundleId);
    if (!bundle) {
      return {
        httpStatus: 404,
        ok: false,
        outcome: "NOT_FOUND",
        message: `Bundle ${params.bundleId} not found.`,
        idempotencyKey: params.idempotencyKey,
        expectedVersion: params.expectedVersion,
        volunteerId: params.volunteerId,
        latencyMs: Date.now() - started,
        conditionExpression: condExpr,
        storageMode: "local-sandbox",
      };
    }

    // Atomic conditional lock check
    if (bundle.status !== "AVAILABLE" || bundle.version !== params.expectedVersion) {
      db.metrics.raceConditionsBlocked += 1;
      db.metrics.updatedAt = new Date().toISOString();
      pushLog(db, {
        level: "CONFLICT_409",
        source: "AtomicLock (ConditionExpression)",
        message: `409 Conflict blocked ${params.volunteerId} on ${bundle.title} (expected v${params.expectedVersion}, actual v${bundle.version}, status=${bundle.status}).`,
        detail: condExpr,
      });
      return {
        httpStatus: 409,
        ok: false,
        outcome: "CONFLICT_LOCKED",
        message: `Conflict: bundle already ${bundle.status} at v${bundle.version} (expected v${params.expectedVersion}). ConditionExpression prevented double-claim.`,
        bundle: { ...bundle },
        idempotencyKey: params.idempotencyKey,
        expectedVersion: params.expectedVersion,
        volunteerId: params.volunteerId,
        latencyMs: Date.now() - started,
        conditionExpression: condExpr,
        storageMode: "local-sandbox",
      };
    }

    // Pick best OPEN shelter (same city preferred, ranked by urgency score)
    const openShelters = sortSheltersByUrgency(
      Array.from(db.shelters.values()).filter((s) => s.status === "OPEN")
    );
    const chosenShelter =
      (params.preferredShelterId && db.shelters.get(params.preferredShelterId)?.status === "OPEN"
        ? db.shelters.get(params.preferredShelterId)
        : undefined) ||
      openShelters.find((s) => s.city === bundle.city) ||
      openShelters[0];

    if (!chosenShelter) {
      return {
        httpStatus: 409,
        ok: false,
        outcome: "ERROR",
        message: "No OPEN shelters available for dispatch.",
        idempotencyKey: params.idempotencyKey,
        expectedVersion: params.expectedVersion,
        volunteerId: params.volunteerId,
        latencyMs: Date.now() - started,
        conditionExpression: condExpr,
        storageMode: "local-sandbox",
      };
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const tripId = `trip-${crypto.randomUUID().slice(0, 8)}`;

    // Mutate bundle atomically (increment version)
    const updatedBundle: Bundle = {
      ...bundle,
      status: "CLAIMED",
      version: bundle.version + 1,
      claimedBy: params.volunteerId,
      claimedAt: nowIso,
      idempotencyKey: params.idempotencyKey,
      tripId,
      updatedAt: nowIso,
    };
    db.bundles.set(bundle.id, updatedBundle);

    // Reserve shelter slot
    const updatedShelter: Shelter = {
      ...chosenShelter,
      reservedBundles: chosenShelter.reservedBundles + 1,
      updatedAt: nowIso,
    };
    db.shelters.set(chosenShelter.id, updatedShelter);

    // Create active delivery trip
    const trip: Trip = {
      id: tripId,
      bundleId: bundle.id,
      bundleTitle: bundle.title,
      bundleWarmth: bundle.warmthGrade,
      bundleItemCount: bundle.itemCount,
      volunteerId: params.volunteerId,
      volunteerName: params.volunteerId,
      status: "CLAIMED",
      shelterId: chosenShelter.id,
      shelterName: chosenShelter.name,
      shelterCity: chosenShelter.city,
      shelterUrgency: chosenShelter.urgencyLevel,
      distanceKm: chosenShelter.distanceKm,
      reroutePendingAccept: false,
      rerouteCount: 0,
      claimedAt: nowIso,
      deadlineAt: new Date(now.getTime() + 20 * 60_000).toISOString(),
      history: [
        {
          at: nowIso,
          status: "CLAIMED",
          note: `Atomic lock acquired (${bundle.version} → ${updatedBundle.version}) • assigned ${chosenShelter.name} [${chosenShelter.urgencyLevel}]`,
        },
      ],
      version: 1,
      updatedAt: nowIso,
    };
    db.trips.set(tripId, trip);

    db.metrics.atomicClaimsSucceeded += 1;
    db.metrics.updatedAt = nowIso;

    pushLog(db, {
      level: "CLAIM_OK",
      source: "AtomicLock (ConditionExpression)",
      message: `200 OK — ${params.volunteerId} claimed ${bundle.title} (v${bundle.version} → v${updatedBundle.version}) → ${chosenShelter.name} [${chosenShelter.urgencyLevel}]`,
      detail: `idempotencyKey=${params.idempotencyKey.slice(0, 12)}…`,
    });

    const result: ClaimResult = {
      httpStatus: 200,
      ok: true,
      outcome: "CLAIMED",
      message: `Claimed ${bundle.title} atomically (v${bundle.version} → v${updatedBundle.version}). Assigned to ${chosenShelter.name}.`,
      bundle: { ...updatedBundle },
      trip: { ...trip },
      idempotencyKey: params.idempotencyKey,
      expectedVersion: params.expectedVersion,
      volunteerId: params.volunteerId,
      latencyMs: Date.now() - started,
      conditionExpression: condExpr,
      storageMode: "local-sandbox",
    };

    db.idempotency.set(params.idempotencyKey, {
      bundleId: bundle.id,
      tripId,
      volunteerId: params.volunteerId,
      result,
    });

    return result;
  },

  markShelterFullAndReroute(shelterId: string, reason?: string) {
    const db = getDb();
    const shelter = db.shelters.get(shelterId);
    if (!shelter) return { ok: false as const, error: "Shelter not found" };

    const nowIso = new Date().toISOString();
    const updatedShelter: Shelter = {
      ...shelter,
      status: "FULL",
      occupiedCount: shelter.totalCapacity,
      updatedAt: nowIso,
    };
    db.shelters.set(shelterId, updatedShelter);

    const impacted = Array.from(db.trips.values()).filter(
      (t) => t.shelterId === shelterId && ["CLAIMED", "IN_TRANSIT", "REROUTED"].includes(t.status)
    );

    const reroutedTrips: Trip[] = [];
    const rerouteReason = reason || `${shelter.name} marked Capacity Reached mid-route`;

    for (const trip of impacted) {
      const candidates = sortSheltersByUrgency(
        Array.from(db.shelters.values()).filter(
          (s) => s.status === "OPEN" && s.id !== shelterId
        )
      );
      const next = candidates.find((s) => s.city === trip.shelterCity) || candidates[0];
      if (!next) continue;

      // Atomic TransactWriteItems equivalent: release old, reserve new, update trip
      updatedShelter.reservedBundles = Math.max(0, updatedShelter.reservedBundles - 1);
      db.shelters.set(updatedShelter.id, updatedShelter);

      const reservedNext: Shelter = {
        ...next,
        reservedBundles: next.reservedBundles + 1,
        updatedAt: nowIso,
      };
      db.shelters.set(reservedNext.id, reservedNext);

      const updatedTrip: Trip = {
        ...trip,
        status: "REROUTED",
        previousShelterId: shelter.id,
        previousShelterName: shelter.name,
        shelterId: next.id,
        shelterName: next.name,
        shelterCity: next.city,
        shelterUrgency: next.urgencyLevel,
        distanceKm: Number((next.distanceKm + 0.6).toFixed(1)),
        rerouteReason,
        reroutePendingAccept: true,
        rerouteCount: trip.rerouteCount + 1,
        version: trip.version + 1,
        updatedAt: nowIso,
        history: [
          ...trip.history,
          {
            at: nowIso,
            status: "REROUTED",
            note: `ShelterCapacityChanged → TransactWriteItems rerouted to ${next.name} [${next.urgencyLevel}]`,
          },
        ],
      };
      db.trips.set(trip.id, updatedTrip);
      reroutedTrips.push(updatedTrip);
      db.metrics.midRouteReroutesExecuted += 1;

      pushLog(db, {
        level: "REROUTE",
        source: "EventBridge→SFN (Local Mirror)",
        message: `Auto-rerouted ${trip.volunteerName}: ${shelter.name} (FULL) → ${next.name} [${next.urgencyLevel}, ${updatedTrip.distanceKm} km]`,
        detail: rerouteReason,
      });
    }

    if (impacted.length === 0) {
      pushLog(db, {
        level: "WEATHER",
        source: "Shelter Admin",
        message: `${shelter.name} marked FULL. Zero active deliveries impacted.`,
      });
    }

    db.metrics.updatedAt = nowIso;
    return { ok: true as const, shelter: updatedShelter, reroutedTrips };
  },

  reopenShelter(shelterId: string) {
    const db = getDb();
    const shelter = db.shelters.get(shelterId);
    if (!shelter) return null;
    const nowIso = new Date().toISOString();
    const updated: Shelter = {
      ...shelter,
      status: "OPEN",
      occupiedCount: Math.max(0, shelter.totalCapacity - 10),
      updatedAt: nowIso,
    };
    db.shelters.set(shelterId, updated);
    pushLog(db, {
      level: "SYSTEM",
      source: "Shelter Admin",
      message: `${shelter.name} reopened for winter dispatch.`,
    });
    return updated;
  },

  updateShelterOccupancy(shelterId: string, occupiedCount: number) {
    const db = getDb();
    const shelter = db.shelters.get(shelterId);
    if (!shelter) return null;
    const nowIso = new Date().toISOString();
    const clamped = Math.max(0, Math.min(shelter.totalCapacity, Math.round(occupiedCount)));
    const delta = clamped - shelter.occupiedCount;
    const vulnerableCount = Math.max(0, shelter.vulnerableCount + Math.round(delta * 0.6));
    const u = computeUrgency({ ...shelter, vulnerableCount });
    const updated: Shelter = {
      ...shelter,
      occupiedCount: clamped,
      vulnerableCount,
      urgencyScore: u.urgencyScore,
      urgencyLevel: u.urgencyLevel,
      updatedAt: nowIso,
    };
    db.shelters.set(shelterId, updated);
    pushLog(db, {
      level: "WEATHER",
      source: "Shelter Admin",
      message: `${shelter.name} occupancy updated to ${clamped}/${shelter.totalCapacity} (Urgency ${u.urgencyScore} [${u.urgencyLevel}]).`,
    });
    return updated;
  },

  updateTripAction(
    tripId: string,
    action: "START_TRANSIT" | "ACCEPT_REROUTE" | "DELIVER" | "TIMEOUT_ESCALATE"
  ) {
    const db = getDb();
    const trip = db.trips.get(tripId);
    if (!trip) return { ok: false as const, error: "Trip not found" };
    const nowIso = new Date().toISOString();

    if (action === "START_TRANSIT") {
      const updated: Trip = {
        ...trip,
        status: "IN_TRANSIT",
        version: trip.version + 1,
        updatedAt: nowIso,
        history: [...trip.history, { at: nowIso, status: "IN_TRANSIT", note: "Volunteer departed collection point" }],
      };
      db.trips.set(tripId, updated);
      const b = db.bundles.get(trip.bundleId);
      if (b) db.bundles.set(b.id, { ...b, status: "IN_TRANSIT", updatedAt: nowIso });
      pushLog(db, { level: "SYSTEM", source: trip.volunteerName, message: `${trip.bundleTitle} is now IN_TRANSIT → ${trip.shelterName}.` });
      return { ok: true as const, trip: updated };
    }

    if (action === "ACCEPT_REROUTE") {
      const updated: Trip = {
        ...trip,
        status: "IN_TRANSIT",
        reroutePendingAccept: false,
        version: trip.version + 1,
        updatedAt: nowIso,
        history: [...trip.history, { at: nowIso, status: "REROUTE_ACCEPTED", note: `Volunteer accepted reroute to ${trip.shelterName}` }],
      };
      db.trips.set(tripId, updated);
      pushLog(db, { level: "CLAIM_OK", source: trip.volunteerName, message: `Accepted reroute → heading to ${trip.shelterName} [${trip.shelterUrgency}].` });
      return { ok: true as const, trip: updated };
    }

    if (action === "DELIVER") {
      const updated: Trip = {
        ...trip,
        status: "DELIVERED",
        reroutePendingAccept: false,
        deliveredAt: nowIso,
        version: trip.version + 1,
        updatedAt: nowIso,
        history: [...trip.history, { at: nowIso, status: "DELIVERED", note: `Confirmed handoff at ${trip.shelterName}` }],
      };
      db.trips.set(tripId, updated);
      const b = db.bundles.get(trip.bundleId);
      if (b) db.bundles.set(b.id, { ...b, status: "DELIVERED", updatedAt: nowIso });
      const s = db.shelters.get(trip.shelterId);
      if (s) {
        const refreshed = computeUrgency({ ...s, hoursSinceLastDelivery: 0 });
        db.shelters.set(s.id, {
          ...s,
          hoursSinceLastDelivery: 0,
          lastDeliveryAt: nowIso,
          reservedBundles: Math.max(0, s.reservedBundles - 1),
          urgencyScore: refreshed.urgencyScore,
          urgencyLevel: refreshed.urgencyLevel,
          updatedAt: nowIso,
        });
      }
      pushLog(db, { level: "DELIVERED", source: trip.volunteerName, message: `Delivered ${trip.bundleTitle} (${trip.bundleItemCount} items) to ${trip.shelterName}.` });
      return { ok: true as const, trip: updated };
    }

    // TIMEOUT_ESCALATE: emits DeliveryTimeout -> reroutes to next highest-urgency OPEN shelter
    const candidates = sortSheltersByUrgency(
      Array.from(db.shelters.values()).filter(
        (s) => s.status === "OPEN" && s.id !== trip.shelterId
      )
    );
    const next = candidates.find((s) => s.city === trip.shelterCity) || candidates[0];
    if (!next) return { ok: false as const, error: "No alternate shelter open" };

    const oldShelter = db.shelters.get(trip.shelterId);
    if (oldShelter) {
      db.shelters.set(oldShelter.id, {
        ...oldShelter,
        reservedBundles: Math.max(0, oldShelter.reservedBundles - 1),
        updatedAt: nowIso,
      });
    }
    db.shelters.set(next.id, {
      ...next,
      reservedBundles: next.reservedBundles + 1,
      updatedAt: nowIso,
    });

    const updated: Trip = {
      ...trip,
      status: "REROUTED",
      previousShelterId: trip.shelterId,
      previousShelterName: trip.shelterName,
      shelterId: next.id,
      shelterName: next.name,
      shelterCity: next.city,
      shelterUrgency: next.urgencyLevel,
      distanceKm: Number((next.distanceKm + 0.5).toFixed(1)),
      rerouteReason: "DeliveryTimeout (20-min confirmation window exceeded)",
      reroutePendingAccept: true,
      rerouteCount: trip.rerouteCount + 1,
      version: trip.version + 1,
      updatedAt: nowIso,
      history: [
        ...trip.history,
        { at: nowIso, status: "ESCALATED", note: `DeliveryTimeout → escalated & rerouted to ${next.name} [${next.urgencyLevel}]` },
      ],
    };
    db.trips.set(tripId, updated);
    db.metrics.midRouteReroutesExecuted += 1;
    db.metrics.updatedAt = nowIso;
    pushLog(db, {
      level: "REROUTE",
      source: "DeliveryTimeout Escalation",
      message: `20-min window expired on ${trip.id} → rerouted ${trip.shelterName} → ${next.name} [${next.urgencyLevel}]`,
    });
    return { ok: true as const, trip: updated };
  },

  modifyTripOrder(params: {
    tripId: string;
    newItemTitle: string;
    newWarmthGrade: Trip["bundleWarmth"];
    newItemCount: number;
    newPhotoUrl?: string;
    reason?: string;
  }) {
    const db = getDb();
    const trip = db.trips.get(params.tripId);
    if (!trip) return { ok: false as const, error: "Trip not found" };
    const nowIso = new Date().toISOString();
    const previousItemTitle = trip.bundleTitle;
    const swapReason =
      params.reason || `Mid-Route Order Replaced: ${previousItemTitle} → ${params.newItemTitle}`;

    const updated: Trip = {
      ...trip,
      bundleTitle: params.newItemTitle,
      bundleWarmth: params.newWarmthGrade,
      bundleItemCount: params.newItemCount,
      previousItemTitle,
      orderReplaced: true,
      status: "REROUTED",
      reroutePendingAccept: true,
      rerouteReason: swapReason,
      rerouteCount: trip.rerouteCount + 1,
      distanceKm: Number((trip.distanceKm + 0.7).toFixed(1)),
      version: trip.version + 1,
      updatedAt: nowIso,
      history: [
        ...trip.history,
        {
          at: nowIso,
          status: "REROUTED",
          note: `Order replaced mid-route: ${previousItemTitle} → ${params.newItemTitle} (${params.newItemCount} pcs)`,
        },
      ],
    };
    db.trips.set(trip.id, updated);

    const b = db.bundles.get(trip.bundleId);
    if (b) {
      db.bundles.set(b.id, {
        ...b,
        title: params.newItemTitle,
        warmthGrade: params.newWarmthGrade,
        itemCount: params.newItemCount,
        photoDataUrl: params.newPhotoUrl || b.photoDataUrl,
        updatedAt: nowIso,
      });
    }

    db.metrics.midRouteReroutesExecuted += 1;
    db.metrics.updatedAt = nowIso;
    pushLog(db, {
      level: "REROUTE",
      source: "TransactWriteItems (Order Swap)",
      message: `${trip.shelterName}: ${previousItemTitle} → ${params.newItemTitle} for ${trip.volunteerName}`,
      detail: swapReason,
    });
    return { ok: true as const, trip: updated };
  },

  triggerColdWave(city: CityName, dropDegrees = 4) {
    const db = getDb();
    const nowIso = new Date().toISOString();
    const current = db.weather.get(city);
    const nextTemp = Math.max(2, (current?.tempC ?? (city === "Delhi" ? 6 : 11)) - dropDegrees);

    const updatedWeather: WeatherState = {
      city,
      tempC: nextTemp,
      overnightDropC: (current?.overnightDropC ?? -3) - dropDegrees,
      alertActive: true,
      alertMessage: `COLD WAVE ALERT: ${city} plunged to ${nextTemp}°C overnight — urgency scores recomputed.`,
      updatedAt: nowIso,
    };
    db.weather.set(city, updatedWeather);

    const updatedShelters: Shelter[] = [];
    for (const s of db.shelters.values()) {
      if (s.city === city) {
        const u = computeUrgency({ ...s, overnightTempC: nextTemp });
        const ns: Shelter = {
          ...s,
          overnightTempC: nextTemp,
          urgencyScore: u.urgencyScore,
          urgencyLevel: u.urgencyLevel,
          updatedAt: nowIso,
        };
        db.shelters.set(s.id, ns);
        updatedShelters.push(ns);
      }
    }

    db.metrics.coldWaveAlerts += 1;
    db.metrics.updatedAt = nowIso;
    pushLog(db, {
      level: "WEATHER",
      source: "Cold Wave Alert",
      message: `${city} temp dropped to ${nextTemp}°C (−${dropDegrees}°C). ${updatedShelters.filter((s) => s.urgencyLevel === "RED").length} shelters now RED.`,
    });

    return { weather: updatedWeather, updatedShelters };
  },
};
