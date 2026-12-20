import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
  PutCommand,
} from "@aws-sdk/lib-dynamodb";

const region = process.env.AWS_REGION || "ap-south-1";
const tableName = process.env.TABLE_NAME || "BlanketRunTable";

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({ region }), {
  marshallOptions: { removeUndefinedValues: true },
});

function computeUrgencyScore(shelter, tempOverride) {
  const tempC = typeof tempOverride === "number" ? tempOverride : shelter.overnightTempC ?? 12;
  const coldWeight = Math.max(0, 20 - tempC) * 4.5; // Delhi 6C -> 63, Hyd 11C -> 40.5
  const vulnWeight = (shelter.elderlyCount || 0) * 1.4 + (shelter.childrenCount || 0) * 1.2 + (shelter.vulnerableCount || 0) * 0.6;
  const hoursSince = shelter.hoursSinceLastDelivery ?? 12;
  const recencyWeight = Math.min(hoursSince, 48) * 1.1;
  const score = Math.round(coldWeight + vulnWeight + recencyWeight);
  const level = score >= 95 ? "RED" : score >= 65 ? "AMBER" : "GREEN";
  return { score, level };
}

export const handler = async (event) => {
  console.log("BlanketRunRerouteHandler invoked:", JSON.stringify(event));

  const detail = event?.detail || event || {};
  const detailType = event?.["detail-type"] || detail.eventType || "ShelterCapacityChanged";
  const reason =
    detail.reason ||
    (detailType === "DeliveryTimeout"
      ? "20-minute confirmation window exceeded — automatic escalation"
      : `Shelter ${detail.shelterName || detail.shelterId || "unknown"} reached capacity mid-route`);

  // Find impacted active trips: either specific tripId or all trips heading to shelterId
  let tripsToReroute = [];
  if (detail.tripId) {
    const tripRes = await ddb.send(
      new GetCommand({
        TableName: tableName,
        Key: { PK: `TRIP#${detail.tripId}`, SK: "METADATA" },
      })
    );
    if (tripRes.Item && ["CLAIMED", "IN_TRANSIT", "REROUTED"].includes(tripRes.Item.status)) {
      tripsToReroute.push(tripRes.Item);
    }
  } else if (detail.shelterId) {
    const tripsQuery = await ddb.send(
      new QueryCommand({
        TableName: tableName,
        IndexName: "GSI1",
        KeyConditionExpression: "GSI1PK = :pk",
        ExpressionAttributeValues: { ":pk": "TRIP" },
      })
    );
    tripsToReroute = (tripsQuery.Items || []).filter(
      (t) =>
        t.shelterId === detail.shelterId &&
        ["CLAIMED", "IN_TRANSIT", "REROUTED"].includes(t.status)
    );
  }

  if (tripsToReroute.length === 0) {
    return {
      status: "NO_ACTIVE_TRIPS",
      detailType,
      shelterId: detail.shelterId,
      tripId: detail.tripId,
    };
  }

  // Load all shelters to choose the next highest-urgency OPEN shelter
  const shelterQuery = await ddb.send(
    new QueryCommand({
      TableName: tableName,
      IndexName: "GSI1",
      KeyConditionExpression: "GSI1PK = :pk",
      ExpressionAttributeValues: { ":pk": "SHELTER" },
    })
  );

  const openShelters = (shelterQuery.Items || [])
    .filter((s) => s.status === "OPEN" && s.id !== detail.shelterId)
    .map((s) => {
      const { score, level } = computeUrgencyScore(s);
      return { ...s, urgencyScore: score, urgencyLevel: level };
    })
    .sort((a, b) => b.urgencyScore - a.urgencyScore);

  const results = [];
  const now = new Date().toISOString();

  for (const trip of tripsToReroute) {
    const excludedId = trip.shelterId;
    const sameCityCandidates = openShelters.filter(
      (s) => s.city === trip.shelterCity && s.id !== excludedId
    );
    const anyCandidates = openShelters.filter((s) => s.id !== excludedId);
    const nextShelter = sameCityCandidates[0] || anyCandidates[0];

    if (!nextShelter) {
      results.push({ tripId: trip.id, status: "NO_OPEN_SHELTER_AVAILABLE" });
      continue;
    }

    const historyEntry = {
      at: now,
      status: "REROUTED",
      note: `Auto-rerouted via Step Functions (${detailType}): ${trip.shelterName} → ${nextShelter.name} [${nextShelter.urgencyLevel}]`,
    };
    const updatedHistory = [...(trip.history || []), historyEntry].slice(-12);

    const transactItems = [
      // 1. Update trip to REROUTED with optimistic lock on version
      {
        Update: {
          TableName: tableName,
          Key: { PK: `TRIP#${trip.id}`, SK: "METADATA" },
          UpdateExpression:
            "SET #status = :rerouted, previousShelterId = :prevId, previousShelterName = :prevName, shelterId = :newId, shelterName = :newName, shelterCity = :newCity, shelterUrgency = :newUrg, distanceKm = :dist, rerouteReason = :reason, reroutePendingAccept = :pending, rerouteCount = if_not_exists(rerouteCount, :zero) + :one, history = :history, updatedAt = :now, #version = if_not_exists(#version, :one) + :one",
          ConditionExpression:
            "attribute_exists(PK) AND #status IN (:claimed, :inTransit, :rerouted) AND #version = :expectedVersion",
          ExpressionAttributeNames: {
            "#status": "status",
            "#version": "version",
          },
          ExpressionAttributeValues: {
            ":rerouted": "REROUTED",
            ":claimed": "CLAIMED",
            ":inTransit": "IN_TRANSIT",
            ":prevId": trip.shelterId,
            ":prevName": trip.shelterName,
            ":newId": nextShelter.id,
            ":newName": nextShelter.name,
            ":newCity": nextShelter.city,
            ":newUrg": nextShelter.urgencyLevel,
            ":dist": Math.max(1.2, Number(((nextShelter.distanceKm || 3.5) + 0.6).toFixed(1))),
            ":reason": reason,
            ":pending": true,
            ":history": updatedHistory,
            ":now": now,
            ":zero": 0,
            ":one": 1,
            ":expectedVersion": trip.version || 1,
          },
        },
      },
      // 2. Lock reservation on the new OPEN shelter
      {
        Update: {
          TableName: tableName,
          Key: { PK: `SHELTER#${nextShelter.id}`, SK: "METADATA" },
          UpdateExpression:
            "SET reservedBundles = if_not_exists(reservedBundles, :zero) + :one, updatedAt = :now",
          ConditionExpression: "#status = :open",
          ExpressionAttributeNames: { "#status": "status" },
          ExpressionAttributeValues: {
            ":open": "OPEN",
            ":zero": 0,
            ":one": 1,
            ":now": now,
          },
        },
      },
      // 3. Increment midRouteReroutesExecuted telemetry counter
      {
        Update: {
          TableName: tableName,
          Key: { PK: "TELEMETRY", SK: "METRIC" },
          UpdateExpression:
            "ADD midRouteReroutesExecuted :one SET updatedAt = :now",
          ExpressionAttributeValues: {
            ":one": 1,
            ":now": now,
          },
        },
      },
    ];

    // 4. Release reservation on old shelter if present
    if (trip.shelterId) {
      transactItems.push({
        Update: {
          TableName: tableName,
          Key: { PK: `SHELTER#${trip.shelterId}`, SK: "METADATA" },
          UpdateExpression:
            "SET reservedBundles = if_not_exists(reservedBundles, :zero) - :one, updatedAt = :now",
          ConditionExpression:
            "attribute_exists(PK) AND reservedBundles >= :one",
          ExpressionAttributeValues: {
            ":zero": 0,
            ":one": 1,
            ":now": now,
          },
        },
      });
    }

    try {
      await ddb.send(new TransactWriteCommand({ TransactItems: transactItems }));
    } catch (err) {
      // If old shelter had 0 reserved bundles, retry transaction without the decrement guard
      if (trip.shelterId) {
        const retryItems = transactItems.slice(0, 3);
        await ddb.send(new TransactWriteCommand({ TransactItems: retryItems }));
      } else {
        throw err;
      }
    }

    // Emit live telemetry log entry
    await ddb.send(
      new PutCommand({
        TableName: tableName,
        Item: {
          PK: "LOG#LIVE",
          SK: `${now}#${trip.id}`,
          id: `${Date.now()}-${trip.id}`,
          level: "REROUTE",
          source: "StepFunctions→Lambda",
          message: `TransactWriteItems rerouted ${trip.volunteerName || trip.volunteerId} (${trip.id}): ${trip.shelterName} → ${nextShelter.name} [${nextShelter.urgencyLevel}]`,
          detail: reason,
          createdAt: now,
        },
      })
    );

    results.push({
      tripId: trip.id,
      status: "REROUTED",
      fromShelter: trip.shelterName,
      toShelter: nextShelter.name,
      toUrgency: nextShelter.urgencyLevel,
    });
  }

  return {
    status: "OK",
    detailType,
    reroutedCount: results.filter((r) => r.status === "REROUTED").length,
    results,
  };
};
