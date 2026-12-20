import crypto from "crypto";
import {
  BatchWriteCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  ScanCommand,
  TransactWriteCommand,
  TransactWriteCommandInput,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import { PutEventsCommand } from "@aws-sdk/client-eventbridge";
import { StartExecutionCommand } from "@aws-sdk/client-sfn";
import {
  AWS_REGION,
  BEDROCK_MODEL_ID,
  BEDROCK_REGION,
  EVENT_BUS_NAME,
  EVENT_SOURCE,
  STEP_FUNCTION_ARN,
  TABLE_NAME,
  getDdbClient,
  getEventBridgeClient,
  getSfnClient,
} from "./aws-config";
import { localStore } from "./local-store";
import { computeUrgency, sortSheltersByUrgency } from "./scoring";
import { buildSeedData } from "./seed-data";
import {
  AppStateSnapshot,
  BackendModeInfo,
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

let probeCache: { ok: boolean; error?: string; checkedAt: number } | null = null;
const PROBE_TTL_MS = 60_000;

async function checkDynamoAvailable(): Promise<{ ok: boolean; error?: string }> {
  const mode = (process.env.BR_STORAGE_MODE || "auto").toLowerCase();
  if (mode === "local") {
    return { ok: false, error: "BR_STORAGE_MODE=local explicitly configured." };
  }
  if (mode === "aws") {
    return { ok: true };
  }
  if (probeCache && Date.now() - probeCache.checkedAt < PROBE_TTL_MS) {
    return { ok: probeCache.ok, error: probeCache.error };
  }

  try {
    const ddb = getDdbClient();
    await ddb.send(
      new GetCommand({
        TableName: TABLE_NAME,
        Key: { PK: "TELEMETRY", SK: "METRIC" },
      })
    );
    probeCache = { ok: true, checkedAt: Date.now() };
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    probeCache = { ok: false, error: msg, checkedAt: Date.now() };
    return { ok: false, error: msg };
  }
}

function makeBackendInfo(awsOk: boolean, error?: string): BackendModeInfo {
  if (awsOk) {
    return {
      storageMode: "aws-dynamodb",
      eventMode: STEP_FUNCTION_ARN ? "aws-eventbridge-sfn" : "local-state-machine",
      region: AWS_REGION,
      tableName: TABLE_NAME,
      bedrockModel: BEDROCK_MODEL_ID,
      bedrockRegion: BEDROCK_REGION,
    };
  }
  const shortErr = error
    ? error.includes("service_control_policy")
      ? `AWS SCP explicitly denies DynamoDB in ${AWS_REGION}. Using honest local atomic mirror until SCP is lifted.`
      : error.slice(0, 140)
    : "AWS DynamoDB unreachable; running local atomic mirror.";
  return {
    storageMode: "local-sandbox",
    eventMode: "local-state-machine",
    region: AWS_REGION,
    tableName: TABLE_NAME,
    bedrockModel: BEDROCK_MODEL_ID,
    bedrockRegion: BEDROCK_REGION,
    notice: shortErr,
  };
}

async function ddbLog(entry: Omit<TelemetryLog, "id" | "createdAt">) {
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  await getDdbClient().send(
    new PutCommand({
      TableName: TABLE_NAME,
      Item: {
        PK: "LOG#LIVE",
        SK: `${now}#${id}`,
        id,
        createdAt: now,
        ...entry,
      },
    })
  );
}

async function emitRerouteEvent(detailType: "ShelterCapacityChanged" | "DeliveryTimeout", detail: Record<string, unknown>) {
  let eventBridgeEventId: string | undefined;
  let stepFunctionExecutionArn: string | undefined;

  try {
    const ebResp = await getEventBridgeClient().send(
      new PutEventsCommand({
        Entries: [
          {
            EventBusName: EVENT_BUS_NAME,
            Source: EVENT_SOURCE,
            DetailType: detailType,
            Detail: JSON.stringify(detail),
          },
        ],
      })
    );
    eventBridgeEventId = ebResp.Entries?.[0]?.EventId;
  } catch {
    // Non-fatal; fallback execution below handles local parity
  }

  if (STEP_FUNCTION_ARN) {
    try {
      const sfnResp = await getSfnClient().send(
        new StartExecutionCommand({
          stateMachineArn: STEP_FUNCTION_ARN,
          input: JSON.stringify({
            source: EVENT_SOURCE,
            "detail-type": detailType,
            detail,
          }),
        })
      );
      stepFunctionExecutionArn = sfnResp.executionArn;
    } catch {
      // Non-fatal
    }
  }

  return { eventBridgeEventId, stepFunctionExecutionArn };
}

export async function getAppState(): Promise<AppStateSnapshot> {
  const probe = await checkDynamoAvailable();
  if (!probe.ok) {
    const snap = localStore.getSnapshot();
    return {
      backend: makeBackendInfo(false, probe.error),
      ...snap,
      timestamp: new Date().toISOString(),
    };
  }

  const ddb = getDdbClient();
  const [cpRes, shRes, trRes, bnRes, logRes, metRes, wDel, wHyd] = await Promise.all([
    ddb.send(new QueryCommand({ TableName: TABLE_NAME, IndexName: "GSI1", KeyConditionExpression: "GSI1PK = :pk", ExpressionAttributeValues: { ":pk": "COLLECTION_POINT" } })),
    ddb.send(new QueryCommand({ TableName: TABLE_NAME, IndexName: "GSI1", KeyConditionExpression: "GSI1PK = :pk", ExpressionAttributeValues: { ":pk": "SHELTER" } })),
    ddb.send(new QueryCommand({ TableName: TABLE_NAME, IndexName: "GSI1", KeyConditionExpression: "GSI1PK = :pk", ExpressionAttributeValues: { ":pk": "TRIP" } })),
    ddb.send(new ScanCommand({ TableName: TABLE_NAME, FilterExpression: "begins_with(PK, :p)", ExpressionAttributeValues: { ":p": "BUNDLE#" } })),
    ddb.send(new QueryCommand({ TableName: TABLE_NAME, KeyConditionExpression: "PK = :pk", ExpressionAttributeValues: { ":pk": "LOG#LIVE" }, ScanIndexForward: false, Limit: 40 })),
    ddb.send(new GetCommand({ TableName: TABLE_NAME, Key: { PK: "TELEMETRY", SK: "METRIC" } })),
    ddb.send(new GetCommand({ TableName: TABLE_NAME, Key: { PK: "WEATHER#Delhi", SK: "CURRENT" } })),
    ddb.send(new GetCommand({ TableName: TABLE_NAME, Key: { PK: "WEATHER#Hyderabad", SK: "CURRENT" } })),
  ]);

  const shelters = sortSheltersByUrgency(
    ((shRes.Items || []) as Shelter[]).map((s) => {
      const u = computeUrgency(s);
      return { ...s, urgencyScore: u.urgencyScore, urgencyLevel: u.urgencyLevel };
    })
  );
  const bundles = ((bnRes.Items || []) as Bundle[]).sort((a, b) =>
    (b.createdAt || "").localeCompare(a.createdAt || "")
  );
  const trips = ((trRes.Items || []) as Trip[]).sort((a, b) =>
    (b.updatedAt || "").localeCompare(a.updatedAt || "")
  );
  const weather = [wDel.Item, wHyd.Item].filter(Boolean) as WeatherState[];
  const metrics = (metRes.Item || {
    atomicClaimsSucceeded: 0,
    raceConditionsBlocked: 0,
    midRouteReroutesExecuted: 0,
    idempotentReplays: 0,
    photosVerified: 0,
    coldWaveAlerts: 0,
    updatedAt: new Date().toISOString(),
  }) as TelemetryMetrics;

  return {
    backend: makeBackendInfo(true),
    collectionPoints: (cpRes.Items || []) as CollectionPoint[],
    bundles,
    shelters,
    trips,
    weather,
    metrics,
    logs: (logRes.Items || []) as TelemetryLog[],
    timestamp: new Date().toISOString(),
  };
}

export async function seedDemoData(): Promise<AppStateSnapshot> {
  const probe = await checkDynamoAvailable();
  if (!probe.ok) {
    const snap = localStore.seed();
    return {
      backend: makeBackendInfo(false, probe.error),
      ...snap,
      timestamp: new Date().toISOString(),
    };
  }

  const ddb = getDdbClient();
  const seed = buildSeedData();

  const puts = [
    ...seed.collectionPoints.map((cp) => ({
      PK: `CITY#${cp.city}`,
      SK: `CP#${cp.id}`,
      GSI1PK: "COLLECTION_POINT",
      GSI1SK: `${cp.city}#${cp.id}`,
      ...cp,
    })),
    ...seed.shelters.map((s) => ({
      PK: `SHELTER#${s.id}`,
      SK: "METADATA",
      GSI1PK: "SHELTER",
      GSI1SK: `${s.city}#${s.id}`,
      ...s,
    })),
    ...seed.bundles.map((b) => ({
      PK: `BUNDLE#${b.id}`,
      SK: "METADATA",
      GSI1PK: `BUNDLE_STATUS#${b.status}`,
      GSI1SK: `${b.city}#${b.createdAt}`,
      ...b,
    })),
    ...seed.trips.map((t) => ({
      PK: `TRIP#${t.id}`,
      SK: "METADATA",
      GSI1PK: "TRIP",
      GSI1SK: `${t.updatedAt}#${t.id}`,
      ...t,
    })),
    ...seed.weather.map((w) => ({
      PK: `WEATHER#${w.city}`,
      SK: "CURRENT",
      ...w,
    })),
    {
      PK: "TELEMETRY",
      SK: "METRIC",
      ...seed.metrics,
    },
    ...seed.logs.map((l) => ({
      PK: "LOG#LIVE",
      SK: `${l.createdAt}#${l.id}`,
      ...l,
    })),
  ];

  // DynamoDB BatchWrite supports up to 25 items per call
  for (let i = 0; i < puts.length; i += 25) {
    const chunk = puts.slice(i, i + 25);
    await ddb.send(
      new BatchWriteCommand({
        RequestItems: {
          [TABLE_NAME]: chunk.map((Item) => ({ PutRequest: { Item } })),
        },
      })
    );
  }

  return getAppState();
}

export async function saveVerifiedBundle(bundle: Bundle): Promise<{ bundle: Bundle; backend: BackendModeInfo }> {
  const probe = await checkDynamoAvailable();
  if (!probe.ok) {
    const saved = localStore.addBundle(bundle);
    return { bundle: saved, backend: makeBackendInfo(false, probe.error) };
  }

  const ddb = getDdbClient();
  await ddb.send(
    new PutCommand({
      TableName: TABLE_NAME,
      Item: {
        PK: `BUNDLE#${bundle.id}`,
        SK: "METADATA",
        GSI1PK: `BUNDLE_STATUS#${bundle.status}`,
        GSI1SK: `${bundle.city}#${bundle.createdAt}`,
        ...bundle,
      },
    })
  );
  await ddb.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: { PK: "TELEMETRY", SK: "METRIC" },
      UpdateExpression: "ADD photosVerified :one SET updatedAt = :now",
      ExpressionAttributeValues: { ":one": 1, ":now": bundle.createdAt },
    })
  );
  await ddbLog({
    level: "BEDROCK",
    source: bundle.verificationSource === "bedrock-nova-lite" ? "Bedrock Nova Lite" : "Intake Fallback",
    message: `Verified ${bundle.itemCount}× ${bundle.warmthGrade} (${bundle.title}) in ${bundle.city}.`,
    detail: bundle.verificationNote || bundle.itemBreakdown,
  });

  return { bundle, backend: makeBackendInfo(true) };
}

export async function claimBundleAtomic(params: {
  bundleId: string;
  expectedVersion: number;
  volunteerId: string;
  idempotencyKey: string;
  preferredShelterId?: string;
}): Promise<ClaimResult> {
  const probe = await checkDynamoAvailable();
  if (!probe.ok) {
    return localStore.claimBundle(params);
  }

  const started = Date.now();
  const ddb = getDdbClient();
  const condExpr = "#status = :available AND #version = :expectedVersion";

  // 1. Idempotency check
  const idempRes = await ddb.send(
    new GetCommand({
      TableName: TABLE_NAME,
      Key: { PK: `IDEMP#${params.idempotencyKey}`, SK: "CLAIM" },
    })
  );
  if (idempRes.Item?.responseJson) {
    await ddb.send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: { PK: "TELEMETRY", SK: "METRIC" },
        UpdateExpression: "ADD idempotentReplays :one SET updatedAt = :now",
        ExpressionAttributeValues: { ":one": 1, ":now": new Date().toISOString() },
      })
    );
    const cached = JSON.parse(idempRes.Item.responseJson as string) as ClaimResult;
    return {
      ...cached,
      outcome: "IDEMPOTENT_REPLAY",
      message: "Duplicate request safely replayed via idempotencyKey — zero double-claim.",
      latencyMs: Date.now() - started,
    };
  }

  // 2. Fetch shelters for target assignment
  const shRes = await ddb.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      IndexName: "GSI1",
      KeyConditionExpression: "GSI1PK = :pk",
      ExpressionAttributeValues: { ":pk": "SHELTER" },
    })
  );
  const openShelters = sortSheltersByUrgency(
    ((shRes.Items || []) as Shelter[]).filter((s) => s.status === "OPEN")
  );
  const bundlePeek = await ddb.send(
    new GetCommand({
      TableName: TABLE_NAME,
      Key: { PK: `BUNDLE#${params.bundleId}`, SK: "METADATA" },
    })
  );
  if (!bundlePeek.Item) {
    return {
      httpStatus: 404,
      ok: false,
      outcome: "NOT_FOUND",
      message: `Bundle ${params.bundleId} not found in DynamoDB.`,
      idempotencyKey: params.idempotencyKey,
      expectedVersion: params.expectedVersion,
      volunteerId: params.volunteerId,
      latencyMs: Date.now() - started,
      conditionExpression: condExpr,
      storageMode: "aws-dynamodb",
    };
  }
  const bPeek = bundlePeek.Item as Bundle;
  const chosenShelter =
    (params.preferredShelterId ? openShelters.find((s) => s.id === params.preferredShelterId) : undefined) ||
    openShelters.find((s) => s.city === bPeek.city) ||
    openShelters[0];

  const nowIso = new Date().toISOString();
  const tripId = `trip-${crypto.randomUUID().slice(0, 8)}`;

  // 3. ATOMIC conditional UpdateCommand on DynamoDB
  try {
    const updateRes = await ddb.send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: { PK: `BUNDLE#${params.bundleId}`, SK: "METADATA" },
        UpdateExpression:
          "SET #status = :claimed, #version = #version + :one, claimedBy = :volunteer, claimedAt = :now, idempotencyKey = :idemp, tripId = :tripId, GSI1PK = :gsiPk, updatedAt = :now",
        ConditionExpression: condExpr,
        ExpressionAttributeNames: {
          "#status": "status",
          "#version": "version",
        },
        ExpressionAttributeValues: {
          ":available": "AVAILABLE",
          ":claimed": "CLAIMED",
          ":expectedVersion": params.expectedVersion,
          ":one": 1,
          ":volunteer": params.volunteerId,
          ":now": nowIso,
          ":idemp": params.idempotencyKey,
          ":tripId": tripId,
          ":gsiPk": "BUNDLE_STATUS#CLAIMED",
        },
        ReturnValues: "ALL_NEW",
      })
    );

    const updatedBundle = updateRes.Attributes as Bundle;
    const targetShelter = chosenShelter || {
      id: "sh-del-yamuna",
      name: "Yamuna Pushta Night Shelter",
      city: bPeek.city,
      urgencyLevel: "RED" as const,
      distanceKm: 2.8,
    };

    const trip: Trip = {
      id: tripId,
      bundleId: updatedBundle.id,
      bundleTitle: updatedBundle.title,
      bundleWarmth: updatedBundle.warmthGrade,
      bundleItemCount: updatedBundle.itemCount,
      volunteerId: params.volunteerId,
      volunteerName: params.volunteerId,
      status: "CLAIMED",
      shelterId: targetShelter.id,
      shelterName: targetShelter.name,
      shelterCity: targetShelter.city,
      shelterUrgency: targetShelter.urgencyLevel,
      distanceKm: targetShelter.distanceKm,
      reroutePendingAccept: false,
      rerouteCount: 0,
      claimedAt: nowIso,
      deadlineAt: new Date(Date.now() + 20 * 60_000).toISOString(),
      history: [
        {
          at: nowIso,
          status: "CLAIMED",
          note: `DynamoDB ConditionExpression passed (v${params.expectedVersion} → v${updatedBundle.version})`,
        },
      ],
      version: 1,
      updatedAt: nowIso,
    };

    const result: ClaimResult = {
      httpStatus: 200,
      ok: true,
      outcome: "CLAIMED",
      message: `Claimed ${updatedBundle.title} atomically in DynamoDB (v${params.expectedVersion} → v${updatedBundle.version}).`,
      bundle: updatedBundle,
      trip,
      idempotencyKey: params.idempotencyKey,
      expectedVersion: params.expectedVersion,
      volunteerId: params.volunteerId,
      latencyMs: Date.now() - started,
      conditionExpression: condExpr,
      storageMode: "aws-dynamodb",
    };

    await Promise.all([
      ddb.send(
        new PutCommand({
          TableName: TABLE_NAME,
          Item: {
            PK: `TRIP#${tripId}`,
            SK: "METADATA",
            GSI1PK: "TRIP",
            GSI1SK: `${nowIso}#${tripId}`,
            ...trip,
          },
        })
      ),
      ddb.send(
        new PutCommand({
          TableName: TABLE_NAME,
          Item: {
            PK: `IDEMP#${params.idempotencyKey}`,
            SK: "CLAIM",
            bundleId: params.bundleId,
            tripId,
            volunteerId: params.volunteerId,
            responseJson: JSON.stringify(result),
            ttl: Math.floor(Date.now() / 1000) + 86400,
            createdAt: nowIso,
          },
        })
      ),
      ddb.send(
        new UpdateCommand({
          TableName: TABLE_NAME,
          Key: { PK: `SHELTER#${targetShelter.id}`, SK: "METADATA" },
          UpdateExpression: "SET reservedBundles = if_not_exists(reservedBundles, :zero) + :one, updatedAt = :now",
          ExpressionAttributeValues: { ":zero": 0, ":one": 1, ":now": nowIso },
        })
      ),
      ddb.send(
        new UpdateCommand({
          TableName: TABLE_NAME,
          Key: { PK: "TELEMETRY", SK: "METRIC" },
          UpdateExpression: "ADD atomicClaimsSucceeded :one SET updatedAt = :now",
          ExpressionAttributeValues: { ":one": 1, ":now": nowIso },
        })
      ),
      ddbLog({
        level: "CLAIM_OK",
        source: "DynamoDB ConditionExpression",
        message: `200 OK — ${params.volunteerId} claimed ${updatedBundle.title} (v${params.expectedVersion} → v${updatedBundle.version}) → ${targetShelter.name}`,
      }),
    ]);

    return result;
  } catch (err) {
    const errName = (err as { name?: string })?.name || "";
    if (errName === "ConditionalCheckFailedException") {
      await Promise.all([
        ddb.send(
          new UpdateCommand({
            TableName: TABLE_NAME,
            Key: { PK: "TELEMETRY", SK: "METRIC" },
            UpdateExpression: "ADD raceConditionsBlocked :one SET updatedAt = :now",
            ExpressionAttributeValues: { ":one": 1, ":now": nowIso },
          })
        ),
        ddbLog({
          level: "CONFLICT_409",
          source: "DynamoDB ConditionExpression",
          message: `409 Conflict blocked ${params.volunteerId} on ${params.bundleId} (expected v${params.expectedVersion})`,
          detail: condExpr,
        }),
      ]);

      return {
        httpStatus: 409,
        ok: false,
        outcome: "CONFLICT_LOCKED",
        message: `409 Conflict — Prevented by DynamoDB ConditionExpression (${condExpr}).`,
        idempotencyKey: params.idempotencyKey,
        expectedVersion: params.expectedVersion,
        volunteerId: params.volunteerId,
        latencyMs: Date.now() - started,
        conditionExpression: condExpr,
        storageMode: "aws-dynamodb",
      };
    }
    throw err;
  }
}

export async function markShelterFull(shelterId: string, reason?: string) {
  const probe = await checkDynamoAvailable();
  if (!probe.ok) {
    return {
      ...localStore.markShelterFullAndReroute(shelterId, reason),
      backend: makeBackendInfo(false, probe.error),
    };
  }

  const ddb = getDdbClient();
  const nowIso = new Date().toISOString();
  const shRes = await ddb.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: { PK: `SHELTER#${shelterId}`, SK: "METADATA" },
      UpdateExpression: "SET #status = :full, updatedAt = :now",
      ExpressionAttributeNames: { "#status": "status" },
      ExpressionAttributeValues: { ":full": "FULL", ":now": nowIso },
      ReturnValues: "ALL_NEW",
    })
  );
  const shelter = shRes.Attributes as Shelter;

  // Emit EventBridge event (+ Step Functions when configured)
  const { eventBridgeEventId, stepFunctionExecutionArn } = await emitRerouteEvent(
    "ShelterCapacityChanged",
    {
      shelterId,
      shelterName: shelter.name,
      city: shelter.city,
      reason: reason || `${shelter.name} reached capacity mid-route`,
      triggeredAt: nowIso,
    }
  );

  // Execute immediate DynamoDB TransactWriteItems if Step Functions isn't wired yet
  const reroutedTrips: Trip[] = [];
  if (!stepFunctionExecutionArn) {
    const trRes = await ddb.send(
      new QueryCommand({
        TableName: TABLE_NAME,
        IndexName: "GSI1",
        KeyConditionExpression: "GSI1PK = :pk",
        ExpressionAttributeValues: { ":pk": "TRIP" },
      })
    );
    const allShRes = await ddb.send(
      new QueryCommand({
        TableName: TABLE_NAME,
        IndexName: "GSI1",
        KeyConditionExpression: "GSI1PK = :pk",
        ExpressionAttributeValues: { ":pk": "SHELTER" },
      })
    );
    const candidates = sortSheltersByUrgency(
      ((allShRes.Items || []) as Shelter[]).filter((s) => s.status === "OPEN" && s.id !== shelterId)
    );
    const impacted = ((trRes.Items || []) as Trip[]).filter(
      (t) => t.shelterId === shelterId && ["CLAIMED", "IN_TRANSIT", "REROUTED"].includes(t.status)
    );

    for (const trip of impacted) {
      const next = candidates.find((s) => s.city === trip.shelterCity) || candidates[0];
      if (!next) continue;
      const newHistory = [
        ...(trip.history || []),
        {
          at: nowIso,
          status: "REROUTED" as const,
          note: `TransactWriteItems rerouted ${shelter.name} → ${next.name} [${next.urgencyLevel}]`,
        },
      ];
      const transactItems: NonNullable<TransactWriteCommandInput["TransactItems"]> = [
        {
          Update: {
            TableName: TABLE_NAME,
            Key: { PK: `TRIP#${trip.id}`, SK: "METADATA" },
            UpdateExpression:
              "SET #status = :rerouted, previousShelterId = :prevId, previousShelterName = :prevName, shelterId = :newId, shelterName = :newName, shelterCity = :newCity, shelterUrgency = :newUrg, distanceKm = :dist, rerouteReason = :reason, reroutePendingAccept = :pending, rerouteCount = if_not_exists(rerouteCount, :zero) + :one, history = :history, updatedAt = :now, #version = if_not_exists(#version, :one) + :one",
            ExpressionAttributeNames: { "#status": "status", "#version": "version" },
            ExpressionAttributeValues: {
              ":rerouted": "REROUTED",
              ":prevId": shelter.id,
              ":prevName": shelter.name,
              ":newId": next.id,
              ":newName": next.name,
              ":newCity": next.city,
              ":newUrg": next.urgencyLevel,
              ":dist": Number((next.distanceKm + 0.6).toFixed(1)),
              ":reason": reason || `${shelter.name} reached capacity mid-route`,
              ":pending": true,
              ":zero": 0,
              ":one": 1,
              ":history": newHistory,
              ":now": nowIso,
            },
          },
        },
        {
          Update: {
            TableName: TABLE_NAME,
            Key: { PK: `SHELTER#${next.id}`, SK: "METADATA" },
            UpdateExpression: "SET reservedBundles = if_not_exists(reservedBundles, :zero) + :one, updatedAt = :now",
            ConditionExpression: "#status = :open",
            ExpressionAttributeNames: { "#status": "status" },
            ExpressionAttributeValues: { ":open": "OPEN", ":zero": 0, ":one": 1, ":now": nowIso },
          },
        },
        {
          Update: {
            TableName: TABLE_NAME,
            Key: { PK: "TELEMETRY", SK: "METRIC" },
            UpdateExpression: "ADD midRouteReroutesExecuted :one SET updatedAt = :now",
            ExpressionAttributeValues: { ":one": 1, ":now": nowIso },
          },
        },
        {
          Update: {
            TableName: TABLE_NAME,
            Key: { PK: `SHELTER#${shelter.id}`, SK: "METADATA" },
            UpdateExpression: "SET reservedBundles = if_not_exists(reservedBundles, :zero) - :one, updatedAt = :now",
            ConditionExpression: "attribute_exists(PK) AND reservedBundles >= :one",
            ExpressionAttributeValues: { ":zero": 0, ":one": 1, ":now": nowIso },
          },
        },
      ];
      try {
        await ddb.send(new TransactWriteCommand({ TransactItems: transactItems }));
      } catch {
        // Retry without decrement guard if old shelter had 0 reserved bundles
        await ddb.send(new TransactWriteCommand({ TransactItems: transactItems.slice(0, 3) }));
      }
      await ddbLog({
        level: "REROUTE",
        source: eventBridgeEventId ? "EventBridge→TransactWriteItems" : "DynamoDB TransactWriteItems",
        message: `Auto-rerouted ${trip.volunteerName}: ${shelter.name} → ${next.name} [${next.urgencyLevel}]`,
        detail: eventBridgeEventId ? `eventId=${eventBridgeEventId}` : undefined,
      });
      reroutedTrips.push({
        ...trip,
        status: "REROUTED",
        previousShelterName: shelter.name,
        shelterId: next.id,
        shelterName: next.name,
        shelterUrgency: next.urgencyLevel,
        reroutePendingAccept: true,
        eventBridgeEventId,
      });
    }
  }

  return {
    ok: true as const,
    shelter,
    reroutedTrips,
    eventBridgeEventId,
    stepFunctionExecutionArn,
    backend: makeBackendInfo(true),
  };
}

export async function reopenShelter(shelterId: string) {
  const probe = await checkDynamoAvailable();
  if (!probe.ok) {
    return localStore.reopenShelter(shelterId);
  }
  const nowIso = new Date().toISOString();
  const res = await getDdbClient().send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: { PK: `SHELTER#${shelterId}`, SK: "METADATA" },
      UpdateExpression: "SET #status = :open, updatedAt = :now",
      ExpressionAttributeNames: { "#status": "status" },
      ExpressionAttributeValues: { ":open": "OPEN", ":now": nowIso },
      ReturnValues: "ALL_NEW",
    })
  );
  return res.Attributes as Shelter;
}

export async function updateShelterOccupancy(shelterId: string, occupiedCount: number) {
  const probe = await checkDynamoAvailable();
  if (!probe.ok) {
    return localStore.updateShelterOccupancy(shelterId, occupiedCount);
  }
  const ddb = getDdbClient();
  const existing = await ddb.send(
    new GetCommand({
      TableName: TABLE_NAME,
      Key: { PK: `SHELTER#${shelterId}`, SK: "METADATA" },
    })
  );
  const shelter = existing.Item as Shelter | undefined;
  if (!shelter) return null;

  const nowIso = new Date().toISOString();
  const clamped = Math.max(0, Math.min(shelter.totalCapacity, Math.round(occupiedCount)));
  const delta = clamped - shelter.occupiedCount;
  const vulnerableCount = Math.max(0, shelter.vulnerableCount + Math.round(delta * 0.6));
  const u = computeUrgency({ ...shelter, vulnerableCount });

  const res = await ddb.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: { PK: `SHELTER#${shelterId}`, SK: "METADATA" },
      UpdateExpression:
        "SET occupiedCount = :occ, vulnerableCount = :vuln, urgencyScore = :sc, urgencyLevel = :lv, updatedAt = :now",
      ExpressionAttributeValues: {
        ":occ": clamped,
        ":vuln": vulnerableCount,
        ":sc": u.urgencyScore,
        ":lv": u.urgencyLevel,
        ":now": nowIso,
      },
      ReturnValues: "ALL_NEW",
    })
  );

  await ddbLog({
    level: "WEATHER",
    source: "Shelter Admin",
    message: `${shelter.name} occupancy updated to ${clamped}/${shelter.totalCapacity} (Urgency ${u.urgencyScore} [${u.urgencyLevel}]).`,
  });

  return res.Attributes as Shelter;
}

export async function updateTripAction(
  tripId: string,
  action: "START_TRANSIT" | "ACCEPT_REROUTE" | "DELIVER" | "TIMEOUT_ESCALATE"
) {
  const probe = await checkDynamoAvailable();
  if (!probe.ok) {
    return {
      ...localStore.updateTripAction(tripId, action),
      backend: makeBackendInfo(false, probe.error),
    };
  }

  const ddb = getDdbClient();
  const tripRes = await ddb.send(
    new GetCommand({ TableName: TABLE_NAME, Key: { PK: `TRIP#${tripId}`, SK: "METADATA" } })
  );
  const trip = tripRes.Item as Trip | undefined;
  if (!trip) return { ok: false as const, error: "Trip not found" };
  const nowIso = new Date().toISOString();

  if (action === "TIMEOUT_ESCALATE") {
    const { eventBridgeEventId, stepFunctionExecutionArn } = await emitRerouteEvent("DeliveryTimeout", {
      tripId,
      shelterId: trip.shelterId,
      shelterName: trip.shelterName,
      immediate: true,
      waitSeconds: 1200,
      reason: "20-minute delivery confirmation window exceeded",
    });

    if (!stepFunctionExecutionArn) {
      const allShRes = await ddb.send(
        new QueryCommand({
          TableName: TABLE_NAME,
          IndexName: "GSI1",
          KeyConditionExpression: "GSI1PK = :pk",
          ExpressionAttributeValues: { ":pk": "SHELTER" },
        })
      );
      const candidates = sortSheltersByUrgency(
        ((allShRes.Items || []) as Shelter[]).filter((s) => s.status === "OPEN" && s.id !== trip.shelterId)
      );
      const next = candidates.find((s) => s.city === trip.shelterCity) || candidates[0];
      if (!next) {
        return { ok: false as const, error: "No alternate OPEN shelter available" };
      }
      const newHistory = [
        ...(trip.history || []),
        {
          at: nowIso,
          status: "ESCALATED" as const,
          note: `DeliveryTimeout → escalated & rerouted to ${next.name} [${next.urgencyLevel}]`,
        },
      ];
      const timeoutTx: NonNullable<TransactWriteCommandInput["TransactItems"]> = [
        {
          Update: {
            TableName: TABLE_NAME,
            Key: { PK: `TRIP#${trip.id}`, SK: "METADATA" },
            UpdateExpression:
              "SET #status = :rerouted, previousShelterId = :prevId, previousShelterName = :prevName, shelterId = :newId, shelterName = :newName, shelterCity = :newCity, shelterUrgency = :newUrg, distanceKm = :dist, rerouteReason = :reason, reroutePendingAccept = :pending, rerouteCount = if_not_exists(rerouteCount, :zero) + :one, history = :history, updatedAt = :now, #version = if_not_exists(#version, :one) + :one",
            ExpressionAttributeNames: { "#status": "status", "#version": "version" },
            ExpressionAttributeValues: {
              ":rerouted": "REROUTED",
              ":prevId": trip.shelterId,
              ":prevName": trip.shelterName,
              ":newId": next.id,
              ":newName": next.name,
              ":newCity": next.city,
              ":newUrg": next.urgencyLevel,
              ":dist": Number((next.distanceKm + 0.5).toFixed(1)),
              ":reason": "DeliveryTimeout (20-min confirmation window exceeded)",
              ":pending": true,
              ":zero": 0,
              ":one": 1,
              ":history": newHistory,
              ":now": nowIso,
            },
          },
        },
        {
          Update: {
            TableName: TABLE_NAME,
            Key: { PK: `SHELTER#${next.id}`, SK: "METADATA" },
            UpdateExpression: "SET reservedBundles = if_not_exists(reservedBundles, :zero) + :one, updatedAt = :now",
            ConditionExpression: "#status = :open",
            ExpressionAttributeNames: { "#status": "status" },
            ExpressionAttributeValues: { ":open": "OPEN", ":zero": 0, ":one": 1, ":now": nowIso },
          },
        },
        {
          Update: {
            TableName: TABLE_NAME,
            Key: { PK: "TELEMETRY", SK: "METRIC" },
            UpdateExpression: "ADD midRouteReroutesExecuted :one SET updatedAt = :now",
            ExpressionAttributeValues: { ":one": 1, ":now": nowIso },
          },
        },
        {
          Update: {
            TableName: TABLE_NAME,
            Key: { PK: `SHELTER#${trip.shelterId}`, SK: "METADATA" },
            UpdateExpression: "SET reservedBundles = if_not_exists(reservedBundles, :zero) - :one, updatedAt = :now",
            ConditionExpression: "attribute_exists(PK) AND reservedBundles >= :one",
            ExpressionAttributeValues: { ":zero": 0, ":one": 1, ":now": nowIso },
          },
        },
      ];
      try {
        await ddb.send(new TransactWriteCommand({ TransactItems: timeoutTx }));
      } catch {
        await ddb.send(new TransactWriteCommand({ TransactItems: timeoutTx.slice(0, 3) }));
      }
      await ddbLog({
        level: "REROUTE",
        source: "DeliveryTimeout→TransactWriteItems",
        message: `20-min window expired on ${trip.id} → rerouted ${trip.shelterName} → ${next.name} [${next.urgencyLevel}]`,
      });
      return {
        ok: true as const,
        trip: {
          ...trip,
          status: "REROUTED" as const,
          previousShelterId: trip.shelterId,
          previousShelterName: trip.shelterName,
          shelterId: next.id,
          shelterName: next.name,
          shelterCity: next.city,
          shelterUrgency: next.urgencyLevel,
          distanceKm: Number((next.distanceKm + 0.5).toFixed(1)),
          reroutePendingAccept: true,
          eventBridgeEventId,
        },
        eventBridgeEventId,
        stepFunctionExecutionArn,
        backend: makeBackendInfo(true),
      };
    }

    return {
      ok: true as const,
      trip,
      eventBridgeEventId,
      stepFunctionExecutionArn,
      backend: makeBackendInfo(true),
    };
  }

  const nextStatus = action === "START_TRANSIT" ? "IN_TRANSIT" : action === "ACCEPT_REROUTE" ? "IN_TRANSIT" : "DELIVERED";
  const note =
    action === "START_TRANSIT"
      ? "Volunteer departed collection point"
      : action === "ACCEPT_REROUTE"
        ? `Accepted reroute to ${trip.shelterName}`
        : `Confirmed delivery at ${trip.shelterName}`;

  const updatedHistory = [...(trip.history || []), { at: nowIso, status: action === "ACCEPT_REROUTE" ? "REROUTE_ACCEPTED" : nextStatus, note }];

  const upd = await ddb.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: { PK: `TRIP#${tripId}`, SK: "METADATA" },
      UpdateExpression:
        "SET #status = :status, reroutePendingAccept = :pending, history = :history, updatedAt = :now, #version = if_not_exists(#version, :one) + :one" +
        (action === "DELIVER" ? ", deliveredAt = :now" : ""),
      ExpressionAttributeNames: { "#status": "status", "#version": "version" },
      ExpressionAttributeValues: {
        ":status": nextStatus,
        ":pending": false,
        ":history": updatedHistory,
        ":now": nowIso,
        ":one": 1,
      },
      ReturnValues: "ALL_NEW",
    })
  );

  if (action === "DELIVER" || action === "START_TRANSIT") {
    await ddb.send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: { PK: `BUNDLE#${trip.bundleId}`, SK: "METADATA" },
        UpdateExpression: "SET #status = :status, GSI1PK = :gsiPk, updatedAt = :now",
        ExpressionAttributeNames: { "#status": "status" },
        ExpressionAttributeValues: {
          ":status": nextStatus,
          ":gsiPk": `BUNDLE_STATUS#${nextStatus}`,
          ":now": nowIso,
        },
      })
    );
  }

  if (action === "DELIVER") {
    const shGet = await ddb.send(
      new GetCommand({
        TableName: TABLE_NAME,
        Key: { PK: `SHELTER#${trip.shelterId}`, SK: "METADATA" },
      })
    );
    if (shGet.Item) {
      const sh = shGet.Item as Shelter;
      const refreshed = computeUrgency({ ...sh, hoursSinceLastDelivery: 0 });
      await ddb.send(
        new UpdateCommand({
          TableName: TABLE_NAME,
          Key: { PK: `SHELTER#${trip.shelterId}`, SK: "METADATA" },
          UpdateExpression:
            "SET hoursSinceLastDelivery = :zero, lastDeliveryAt = :now, reservedBundles = :res, urgencyScore = :sc, urgencyLevel = :lv, updatedAt = :now",
          ExpressionAttributeValues: {
            ":zero": 0,
            ":now": nowIso,
            ":res": Math.max(0, (sh.reservedBundles || 0) - 1),
            ":sc": refreshed.urgencyScore,
            ":lv": refreshed.urgencyLevel,
          },
        })
      );
    }
  }

  await ddbLog({
    level: action === "DELIVER" ? "DELIVERED" : "SYSTEM",
    source: trip.volunteerName,
    message: `${trip.bundleTitle} → ${nextStatus} (${trip.shelterName})`,
  });

  return { ok: true as const, trip: upd.Attributes as Trip, backend: makeBackendInfo(true) };
}

export async function modifyTripOrder(params: {
  tripId: string;
  newItemTitle: string;
  newWarmthGrade: Trip["bundleWarmth"];
  newItemCount: number;
  newPhotoUrl?: string;
  reason?: string;
}) {
  const probe = await checkDynamoAvailable();
  if (!probe.ok) {
    return {
      ...localStore.modifyTripOrder(params),
      backend: makeBackendInfo(false, probe.error),
    };
  }

  const ddb = getDdbClient();
  const tripRes = await ddb.send(
    new GetCommand({
      TableName: TABLE_NAME,
      Key: { PK: `TRIP#${params.tripId}`, SK: "METADATA" },
    })
  );
  const trip = tripRes.Item as Trip | undefined;
  if (!trip) return { ok: false as const, error: "Trip not found" };

  const nowIso = new Date().toISOString();
  const previousItemTitle = trip.bundleTitle;
  const swapReason =
    params.reason || `Mid-Route Order Replaced: ${previousItemTitle} → ${params.newItemTitle}`;
  const newDistance = Number((trip.distanceKm + 0.7).toFixed(1));
  const updatedHistory = [
    ...(trip.history || []),
    {
      at: nowIso,
      status: "REROUTED" as const,
      note: `Order replaced mid-route: ${previousItemTitle} → ${params.newItemTitle} (${params.newItemCount} pcs)`,
    },
  ];

  // Atomic DynamoDB TransactWriteItems: swap trip item + update bundle metadata + increment telemetry
  const txItems: NonNullable<TransactWriteCommandInput["TransactItems"]> = [
    {
      Update: {
        TableName: TABLE_NAME,
        Key: { PK: `TRIP#${trip.id}`, SK: "METADATA" },
        UpdateExpression:
          "SET bundleTitle = :title, bundleWarmth = :warmth, bundleItemCount = :cnt, previousItemTitle = :prevTitle, orderReplaced = :replaced, #status = :rerouted, reroutePendingAccept = :pending, rerouteReason = :reason, rerouteCount = if_not_exists(rerouteCount, :zero) + :one, distanceKm = :dist, history = :history, updatedAt = :now, #version = if_not_exists(#version, :one) + :one",
        ExpressionAttributeNames: { "#status": "status", "#version": "version" },
        ExpressionAttributeValues: {
          ":title": params.newItemTitle,
          ":warmth": params.newWarmthGrade,
          ":cnt": params.newItemCount,
          ":prevTitle": previousItemTitle,
          ":replaced": true,
          ":rerouted": "REROUTED",
          ":pending": true,
          ":reason": swapReason,
          ":zero": 0,
          ":one": 1,
          ":dist": newDistance,
          ":history": updatedHistory,
          ":now": nowIso,
        },
      },
    },
    {
      Update: {
        TableName: TABLE_NAME,
        Key: { PK: `BUNDLE#${trip.bundleId}`, SK: "METADATA" },
        UpdateExpression: params.newPhotoUrl
          ? "SET title = :title, warmthGrade = :warmth, itemCount = :cnt, photoDataUrl = :photo, updatedAt = :now"
          : "SET title = :title, warmthGrade = :warmth, itemCount = :cnt, updatedAt = :now",
        ExpressionAttributeValues: params.newPhotoUrl
          ? {
              ":title": params.newItemTitle,
              ":warmth": params.newWarmthGrade,
              ":cnt": params.newItemCount,
              ":photo": params.newPhotoUrl,
              ":now": nowIso,
            }
          : {
              ":title": params.newItemTitle,
              ":warmth": params.newWarmthGrade,
              ":cnt": params.newItemCount,
              ":now": nowIso,
            },
      },
    },
    {
      Update: {
        TableName: TABLE_NAME,
        Key: { PK: "TELEMETRY", SK: "METRIC" },
        UpdateExpression: "ADD midRouteReroutesExecuted :one SET updatedAt = :now",
        ExpressionAttributeValues: { ":one": 1, ":now": nowIso },
      },
    },
  ];

  await ddb.send(new TransactWriteCommand({ TransactItems: txItems }));
  await ddbLog({
    level: "REROUTE",
    source: "DynamoDB TransactWriteItems",
    message: `${trip.shelterName}: ${previousItemTitle} → ${params.newItemTitle} for ${trip.volunteerName}`,
    detail: swapReason,
  });

  const updatedTrip: Trip = {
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
    distanceKm: newDistance,
    history: updatedHistory,
    version: trip.version + 1,
    updatedAt: nowIso,
  };

  return { ok: true as const, trip: updatedTrip, backend: makeBackendInfo(true) };
}

export async function triggerColdWaveAlert(city: CityName, dropDegrees = 4) {
  const probe = await checkDynamoAvailable();
  if (!probe.ok) {
    return {
      ...localStore.triggerColdWave(city, dropDegrees),
      backend: makeBackendInfo(false, probe.error),
    };
  }

  const ddb = getDdbClient();
  const nowIso = new Date().toISOString();
  const curW = await ddb.send(new GetCommand({ TableName: TABLE_NAME, Key: { PK: `WEATHER#${city}`, SK: "CURRENT" } }));
  const nextTemp = Math.max(2, ((curW.Item?.tempC as number) ?? (city === "Delhi" ? 6 : 11)) - dropDegrees);

  const weather: WeatherState = {
    city,
    tempC: nextTemp,
    overnightDropC: ((curW.Item?.overnightDropC as number) ?? -3) - dropDegrees,
    alertActive: true,
    alertMessage: `COLD WAVE ALERT: ${city} plunged to ${nextTemp}°C overnight — urgency scores recomputed.`,
    updatedAt: nowIso,
  };
  await ddb.send(new PutCommand({ TableName: TABLE_NAME, Item: { PK: `WEATHER#${city}`, SK: "CURRENT", ...weather } }));

  const shRes = await ddb.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      IndexName: "GSI1",
      KeyConditionExpression: "GSI1PK = :pk",
      ExpressionAttributeValues: { ":pk": "SHELTER" },
    })
  );
  const cityShelters = ((shRes.Items || []) as Shelter[]).filter((s) => s.city === city);
  const updatedShelters: Shelter[] = [];
  for (const s of cityShelters) {
    const u = computeUrgency({ ...s, overnightTempC: nextTemp });
    await ddb.send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: { PK: `SHELTER#${s.id}`, SK: "METADATA" },
        UpdateExpression: "SET overnightTempC = :t, urgencyScore = :sc, urgencyLevel = :lv, updatedAt = :now",
        ExpressionAttributeValues: { ":t": nextTemp, ":sc": u.urgencyScore, ":lv": u.urgencyLevel, ":now": nowIso },
      })
    );
    updatedShelters.push({ ...s, overnightTempC: nextTemp, urgencyScore: u.urgencyScore, urgencyLevel: u.urgencyLevel });
  }

  await ddb.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: { PK: "TELEMETRY", SK: "METRIC" },
      UpdateExpression: "ADD coldWaveAlerts :one SET updatedAt = :now",
      ExpressionAttributeValues: { ":one": 1, ":now": nowIso },
    })
  );
  await ddbLog({
    level: "WEATHER",
    source: "Cold Wave Alert",
    message: `${city} temp dropped to ${nextTemp}°C (−${dropDegrees}°C). ${updatedShelters.filter((s) => s.urgencyLevel === "RED").length} shelters now RED.`,
  });

  return { weather, updatedShelters, backend: makeBackendInfo(true) };
}
