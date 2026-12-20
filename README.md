# Blanket Run

Real-time winter-relief dispatch platform for coordinating donated blankets, jackets, sweaters, and shawls across **Hyderabad** and **Delhi**—with atomic inventory locking on Amazon DynamoDB and photo-verified intake via Amazon Bedrock Nova Lite.

![Next.js](https://img.shields.io/badge/Next.js-15.2-000000?logo=next.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript&logoColor=white)
![Amazon DynamoDB](https://img.shields.io/badge/Amazon_DynamoDB-PAY__PER__REQUEST-4053D6?logo=amazondynamodb&logoColor=white)
![Amazon Bedrock](https://img.shields.io/badge/Amazon_Bedrock-Nova_Lite-232F3E?logo=amazonaws&logoColor=white)
![AWS Amplify](https://img.shields.io/badge/AWS_Amplify-Hosting_SSR-FF9900?logo=awsamplify&logoColor=white)

- **Live demo:** `<LIVE_AMPLIFY_URL>`
- **Demo video:** `<DEMO_VIDEO_URL>`

---

## Problem Statement

During acute winter cold waves in Indian cities, volunteer relief groups struggle with three operational failures:

1. **Unverified donations pile up:** Donated crates of mixed blankets and clothing arrive without item counts, warmth grading, or condition checks, slowing dispatch to the coldest shelters.
2. **Volunteers double-claim the same bundle:** When two field runners see the last available winter pack and tap *Claim* at the same millisecond, naive read-then-write backends assign the same bundle twice—leaving one shelter empty-handed.
3. **Shelter needs change mid-route:** A shelter can hit capacity or urgently switch what garment it needs (e.g., sweaters → wool shawls) while a rider is already in transit.

---

## Solution Overview & Key Features

Blanket Run provides a light-mode, mobile-friendly two-workspace dispatch interface synced to a single Amazon DynamoDB table (`BlanketRunTable` in `ap-southeast-2`), polling `/api/state` every `1500ms` so phones and coordinators stay synchronized in near real time.

| Feature | Implementation Files | How It Works |
| --- | --- | --- |
| **Photo-Verified Donation Intake** | `src/components/PhotoIntakeModal.tsx`, `src/app/api/bundles/verify-photo/route.ts`, `src/lib/bedrock.ts` | Compresses uploaded JPG/PNG/WebP images client-side (max 720px JPEG) or accepts 4 preset photo options, calls Bedrock `amazon.nova-lite-v1:0` (`ConverseCommand`) to extract item count, warmth grade (`HEAVY_WINTER`, `MEDIUM`, `LIGHT`), condition, breakdown, title, and confidence, and writes the verified bundle to DynamoDB. Falls back to `deterministicFallback()` if Bedrock is unavailable or image format is unsupported. |
| **Atomic Bundle Claiming** | `src/app/api/bundles/claim/route.ts`, `src/lib/repository.ts` (`claimBundleAtomic`) | Enforces optimistic concurrency with DynamoDB `UpdateCommand` + `ConditionExpression` (`#status = :available AND #version = :expectedVersion`), returning `200 OK` to one winner and `409 Conflict` to concurrent contenders. |
| **Race Claim & Surge Simulation** | `src/components/CommandCenter.tsx` (`handleRaceClaim`, `handleSimulateSurge`) | Fires 2 simultaneous claims (`Volunteer A` vs `Volunteer B`)—or 5 simultaneous claims in *Simulate Surge* plus a `-3°C` cold-wave drop and mid-route item swap—and displays a `200 OK` vs `409 Conflict` banner. |
| **Idempotency Protection** | `src/lib/repository.ts` (`claimBundleAtomic`), `src/lib/local-store.ts` (`claimBundle`) | Persists successful claim responses under `PK: IDEMP#<idempotencyKey>, SK: CLAIM` with a 24-hour TTL and safely replays cached responses (`outcome: "IDEMPOTENT_REPLAY"`) on duplicate keys. |
| **Mid-Route Replace Item** | `src/app/api/trips/[id]/modify-order/route.ts`, `src/lib/repository.ts` (`modifyTripOrder`) | Lets *Shelters Control* swap a booked incoming order's item mid-route (e.g., *Knit Sweater Pack* → *Wool Shawl Pack*) using DynamoDB `TransactWriteCommand`, flagging `reroutePendingAccept: true` for one-tap volunteer confirmation. |
| **Mark Shelter Full / Auto-Reroute & Reopen** | `src/app/api/shelters/[id]/full/route.ts`, `src/app/api/shelters/[id]/reopen/route.ts`, `src/lib/repository.ts` (`markShelterFull`, `reopenShelter`) | Marks a shelter `FULL` and atomically reroutes active trips to the next highest-urgency `OPEN` shelter in the same city using `TransactWriteCommand`. |
| **Occupancy Slider & `+10 Arrivals`** | `src/app/api/shelters/[id]/occupancy/route.ts`, `src/lib/repository.ts` (`updateShelterOccupancy`) | Updates `occupiedCount` and scales `vulnerableCount`, recalculates urgency score/level, and auto-triggers `markShelterFull` when occupancy reaches 100%. |
| **Weather-Weighted Urgency Ranking** | `src/lib/scoring.ts` (`computeUrgency`, `sortSheltersByUrgency`), `src/app/api/weather/cold-wave/route.ts` | Ranks shelters `RED` / `AMBER` / `GREEN` from overnight temperature, elderly/children/vulnerable counts, and hours since last delivery. |
| **Trip Lifecycle Transitions** | `src/app/api/trips/[id]/route.ts`, `src/lib/repository.ts` (`updateTripAction`) | Supports `START_TRANSIT`, `ACCEPT_REROUTE`, `DELIVER` (also resets shelter `hoursSinceLastDelivery` to `0` and decrements `reservedBundles`), and API-level `TIMEOUT_ESCALATE`. |
| **City-Synced Animated Bike Map** | `src/components/CityBikeMap.tsx` | Light-mode SVG dispatch map synced to `Hyderabad` or `Delhi` with an animated bike marker, dashed red cancelled route, and emerald/amber reroute path. |
| **Role/Workspace Switcher & City Toggle** | `src/components/RoleSwitcher.tsx`, `src/components/CommandCenter.tsx` | One-click workspace tabs (`Volunteer A` / `VOL-A1`, `Volunteer B` / `VOL-B2`, `Shelters Control`) and city filter (`Hyderabad` default \| `Delhi`). No login screen. |
| **Slim 1-Line Live Telemetry Bar & Stack Modal** | `src/components/TelemetryBar.tsx`, `src/components/AwsStackModal.tsx` | Shows live DynamoDB region status, `Claims Locked`, `Race Conflicts Blocked`, `Mid-Route Swaps`, expandable latest 4 log entries, and an *AWS Stack* modal. |

> **Note on `infra/` and unused components:** The repository contains optional, **not deployed** CloudFormation/Lambda/Step Functions templates (`infra/template.yaml`, `infra/step-functions-asl.json`, `infra/lambda/reroute-handler.mjs`, `scripts/provision-aws.ps1`, `scripts/provision-aws.sh`). The running application executes claiming, mid-route swaps, and rerouting directly inside Next.js API routes against DynamoDB and Bedrock Nova Lite. Two older UI components (`src/components/LiveRouteTracker.tsx` and `src/components/TelemetryDrawer.tsx`) also remain unused on disk.

---

## Architecture

```mermaid
flowchart LR
    subgraph Clients["Browser Clients (poll /api/state every 1.5s)"]
        VA["Volunteer A (VOL-A1)"]
        VB["Volunteer B (VOL-B2)"]
        SC["Shelters Control (Laptop)"]
    end

    subgraph Amplify["AWS Amplify Hosting (SSR + API Routes)"]
        NEXT["Next.js 15 App Router"]
        API["API Routes (/api/*)"]
    end

    DDB["Amazon DynamoDB\nBlanketRunTable (ap-southeast-2)\nPAY_PER_REQUEST + GSI1"]
    BR["Amazon Bedrock\namazon.nova-lite-v1:0\n(us-east-1)"]

    VA --> NEXT
    VB --> NEXT
    SC --> NEXT
    NEXT --> API
    API -->|"UpdateCommand / TransactWriteCommand /\nQueryCommand / GetCommand / PutCommand"| DDB
    API -->|"ConverseCommand (photo intake)"| BR
```

### Race-Claim Sequence (`POST /api/bundles/claim`)

```mermaid
sequenceDiagram
    participant PA as Phone A (Volunteer A)
    participant PB as Phone B (Volunteer B)
    participant API as Next.js API (/api/bundles/claim)
    participant DDB as DynamoDB (BlanketRunTable)

    par Simultaneous Claim Requests
        PA->>API: POST claim (bundleId, expectedVersion=1, idempotencyKey=A)
    and
        PB->>API: POST claim (bundleId, expectedVersion=1, idempotencyKey=B)
    end

    API->>DDB: GetCommand (IDEMP#A, IDEMP#B)
    DDB-->>API: Miss (new keys)

    API->>DDB: UpdateCommand (Condition: #status=:available AND #version=1)
    DDB-->>API: 200 OK (bundle locked, version 1 -> 2)
    API->>DDB: Promise.all (Put TRIP#, Put IDEMP#A, Update SHELTER#, Metric, Log)
    API-->>PA: 200 OK (CLAIMED)

    API->>DDB: UpdateCommand (Condition: #status=:available AND #version=1)
    DDB-->>API: ConditionalCheckFailedException
    API->>DDB: UpdateCommand (ADD raceConditionsBlocked 1) + Put LOG#LIVE
    API-->>PB: 409 Conflict (CONFLICT_LOCKED)
```

### Mid-Route Order Swap Sequence (`POST /api/trips/[id]/modify-order`)

```mermaid
sequenceDiagram
    participant SC as Laptop (Shelters Control)
    participant API as Next.js API (modify-order)
    participant DDB as DynamoDB (BlanketRunTable)
    participant PA as Phone A (Volunteer A)

    SC->>API: POST /api/trips/trip-hyd-901/modify-order (wool-shawl)
    API->>DDB: GetCommand (TRIP#trip-hyd-901)
    DDB-->>API: Current trip item
    API->>DDB: TransactWriteCommand (Update TRIP#, Update BUNDLE#, ADD midRouteReroutesExecuted)
    DDB-->>API: Transaction committed atomically
    API->>DDB: PutCommand (LOG#LIVE)
    API-->>SC: 200 OK (orderReplaced=true, status=REROUTED)
    PA->>API: GET /api/state (1.5s poll)
    API-->>PA: Updated trip + reroutePendingAccept=true
    PA-->>PA: Bike map curves onto detour; shows Accept Updated Route
```

---

## The Two Hard Problems

### 1. Atomic Bundle Claiming (`claimBundleAtomic` in `src/lib/repository.ts`)

- **Idempotency check first:** Reads `PK: IDEMP#<idempotencyKey>, SK: CLAIM` using `GetCommand`. If `responseJson` is already present, it increments `TELEMETRY.idempotentReplays` and returns the cached response with `outcome: "IDEMPOTENT_REPLAY"` without touching the bundle again.
- **Conditional lock on the bundle:** Executes DynamoDB `UpdateCommand` on `PK: BUNDLE#<bundleId>, SK: METADATA`:
  - **`ConditionExpression`:** `#status = :available AND #version = :expectedVersion`
  - **`UpdateExpression`:** `SET #status = :claimed, #version = #version + :one, claimedBy = :volunteer, claimedAt = :now, idempotencyKey = :idemp, tripId = :tripId, GSI1PK = :gsiPk, updatedAt = :now`
- **Optimistic version attribute:** Every available bundle starts at `version: 1` and increments atomically to `2` when locked. Concurrent requests with `expectedVersion: 1` throw `ConditionalCheckFailedException` and receive HTTP `409 Conflict`.
- **Idempotency record TTL:** Successful claims store `responseJson` under `PK: IDEMP#<idempotencyKey>, SK: CLAIM` with `ttl` set to 24 hours (`Math.floor(Date.now() / 1000) + 86400`).
- **Atomicity caveat (honest note):** The bundle lock itself is strictly atomic via `UpdateCommand`. The follow-up writes—creating `TRIP#<tripId>`, saving `IDEMP#<idempotencyKey>`, incrementing `SHELTER#<id>.reservedBundles`, incrementing `TELEMETRY.atomicClaimsSucceeded`, and writing `LOG#LIVE`—execute immediately afterward in a separate `Promise.all` rather than inside the same `TransactWriteCommand`.

### 2. Mid-Route Changes (`TransactWriteCommand` in `src/lib/repository.ts`)

- **Mid-route item replacement (`modifyTripOrder`):** Commits **3 updates atomically** in a single `TransactWriteCommand`:
  1. `TRIP#<tripId>` (`SK: METADATA`): sets `bundleTitle`, `bundleWarmth`, `bundleItemCount`, `previousItemTitle`, `orderReplaced: true`, `status: "REROUTED"`, `reroutePendingAccept: true`, `rerouteReason`, increments `rerouteCount` and `version`, adds `+0.7` to `distanceKm`, appends to `history`.
  2. `BUNDLE#<bundleId>` (`SK: METADATA`): updates `title`, `warmthGrade`, `itemCount`, and optional `photoDataUrl`.
  3. `TELEMETRY` (`SK: METRIC`): increments `midRouteReroutesExecuted` by `1`.
- **Shelter capacity reached (`markShelterFull`):** Updates `SHELTER#<id>` to `status: "FULL"`, selects the highest-urgency `OPEN` shelter in the same city, and commits **4 updates atomically** per impacted active trip in `TransactWriteCommand` (retrying with the first 3 items if the old shelter had `reservedBundles === 0`):
  1. `TRIP#<tripId>`: sets `status: "REROUTED"`, `previousShelterId`, `previousShelterName`, new shelter metadata, `reroutePendingAccept: true`, increments `rerouteCount` and `version`, appends `history`.
  2. `SHELTER#<newId>`: increments `reservedBundles` with `ConditionExpression: "#status = :open"`.
  3. `TELEMETRY` (`SK: METRIC`): increments `midRouteReroutesExecuted` by `1`.
  4. `SHELTER#<oldId>`: decrements `reservedBundles` with `ConditionExpression: "attribute_exists(PK) AND reservedBundles >= :one"`.

---

## Data Model (`BlanketRunTable`)

Single-table design with primary key `(PK, SK)` and one global secondary index `GSI1` (`GSI1PK`, `GSI1SK`, projection `ALL`), billing mode `PAY_PER_REQUEST`:

| Item Type | `PK` | `SK` | `GSI1PK` | `GSI1SK` |
| --- | --- | --- | --- | --- |
| **Collection Point** | `CITY#<city>` | `CP#<id>` | `COLLECTION_POINT` | `<city>#<id>` |
| **Shelter / Cluster** | `SHELTER#<id>` | `METADATA` | `SHELTER` | `<city>#<id>` |
| **Bundle** | `BUNDLE#<id>` | `METADATA` | `BUNDLE_STATUS#<status>` | `<city>#<createdAt>` |
| **Trip (Active Delivery)** | `TRIP#<id>` | `METADATA` | `TRIP` | `<updatedAt>#<id>` |
| **Weather** | `WEATHER#<city>` | `CURRENT` | — | — |
| **Telemetry Counters** | `TELEMETRY` | `METRIC` | — | — |
| **Live Log Entry** | `LOG#LIVE` | `<isoTimestamp>#<uuid>` | — | — |
| **Idempotency Record** | `IDEMP#<idempotencyKey>` | `CLAIM` | — | — *(has `ttl`)* |

*(Note: `getAppState()` queries `GSI1` for collection points, shelters, and trips, and uses a filtered `ScanCommand` with `begins_with(PK, "BUNDLE#")` for bundles.)*

---

## Urgency Scoring (`src/lib/scoring.ts`)

`computeUrgency()` combines overnight cold severity, vulnerable population, and time since last delivery:

```ts
coldWeight          = Math.max(0, 20 - overnightTempC) * 4.5
vulnerabilityWeight = elderlyCount * 1.4 + childrenCount * 1.2 + vulnerableCount * 0.6
recencyWeight       = Math.min(hoursSinceLastDelivery, 48) * 1.1
urgencyScore        = Math.round(coldWeight + vulnerabilityWeight + recencyWeight)
```

| Urgency Level | Score Threshold | Sort Priority |
| --- | --- | --- |
| **`RED`** | `urgencyScore >= 115` | `OPEN` shelters sorted above `FULL`, then `urgencyScore` descending |
| **`AMBER`** | `78 <= urgencyScore < 115` | Same |
| **`GREEN`** | `urgencyScore < 78` | Same |

---

## AWS Services Used

| Service | Purpose | Region | Code Location |
| --- | --- | --- | --- |
| **Amazon DynamoDB** | Single-table storage (`BlanketRunTable`), atomic conditional locking (`UpdateCommand`), multi-item swaps/reroutes (`TransactWriteCommand`), idempotency records with TTL | `ap-southeast-2` | `src/lib/aws-config.ts`, `src/lib/repository.ts` |
| **Amazon Bedrock Runtime** | Vision intake analysis via `ConverseCommand` using `amazon.nova-lite-v1:0` (with deterministic fallback) | `us-east-1` | `src/lib/aws-config.ts`, `src/lib/bedrock.ts` |
| **AWS Amplify Hosting** | Next.js 15 SSR + API route hosting and build pipeline (`amplify.yml`) | `ap-southeast-2` | `amplify.yml`, `next.config.ts` |

*(Optional / Not Deployed: `src/lib/repository.ts` also includes a non-fatal best-effort `PutEventsCommand` call inside `emitRerouteEvent()` and conditional `StartExecutionCommand` gated behind an empty `STEP_FUNCTION_ARN`, paired with unused templates under `infra/`.)*

---

## API Reference

| Route | Method | Purpose |
| --- | --- | --- |
| `/api/health` | `GET` | Probes DynamoDB availability and returns backend mode, region, table name, and item counts. |
| `/api/state` | `GET` | Returns full snapshot (`collectionPoints`, `bundles`, `shelters`, `trips`, `weather`, `metrics`, `logs`, `backend`). Polled every `1500ms`. |
| `/api/seed` | `POST` | Batch-writes realistic Hyderabad & Delhi collection points, 6 shelters, 7 real-photo bundles, 2 active orders, weather, metrics, and logs. |
| `/api/bundles/verify-photo` | `POST` | Runs Bedrock Nova Lite (`amazon.nova-lite-v1:0`) photo/preset analysis (or deterministic fallback) and saves a verified `AVAILABLE` bundle. |
| `/api/bundles/claim` | `POST` | Atomically claims a bundle using `ConditionExpression` + `version` + `idempotencyKey` (`200 OK`, `IDEMPOTENT_REPLAY`, or `409 Conflict`). |
| `/api/trips/[id]` | `PATCH` | Updates trip lifecycle (`START_TRANSIT`, `ACCEPT_REROUTE`, `DELIVER`, or `TIMEOUT_ESCALATE`). |
| `/api/trips/[id]/modify-order` | `POST` | Atomically swaps an active trip's item mid-route via `TransactWriteCommand` and flags `reroutePendingAccept: true`. |
| `/api/shelters/[id]/full` | `POST` | Marks a shelter `FULL` and atomically reroutes active trips to the next highest-urgency `OPEN` shelter in the same city. |
| `/api/shelters/[id]/occupancy` | `PATCH` | Updates shelter occupancy/vulnerability, recalculates urgency score, and optionally auto-reroutes at 100% capacity. |
| `/api/shelters/[id]/reopen` | `POST` | Reopens a `FULL` shelter for incoming deliveries. |
| `/api/weather/cold-wave` | `POST` | Drops a city's overnight temperature, recomputes shelter urgency scores, and logs a cold-wave alert. |

---

## Local Development

### Prerequisites
- Node.js 20+ (tested on Node 22) and `npm`
- An AWS account with DynamoDB access (`ap-southeast-2`) and Bedrock Nova Lite model access (`us-east-1`)

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env.local` and supply your own local configuration (never commit `.env.local` or AWS keys):

Variable names referenced in `.env.example`:
- `AWS_PROFILE`
- `AWS_REGION`
- `BEDROCK_REGION`
- `BEDROCK_MODEL_ID`
- `DYNAMODB_TABLE_NAME`
- `EVENTBRIDGE_BUS_NAME`
- `EVENTBRIDGE_SOURCE`
- `STEP_FUNCTION_ARN`
- `BR_REGION`
- `BR_BEDROCK_REGION`
- `BR_TABLE_NAME`
- `BR_STORAGE_MODE`

### 3. Create `BlanketRunTable` in DynamoDB (`ap-southeast-2`)
- **Table name:** `BlanketRunTable`
- **Billing mode:** On-demand (`PAY_PER_REQUEST`)
- **Partition key:** `PK` (`String`) | **Sort key:** `SK` (`String`)
- **Global Secondary Index:** Name `GSI1`, Partition key `GSI1PK` (`String`), Sort key `GSI1SK` (`String`), Projection `ALL`
- **TTL (optional):** Enable Time to Live on attribute `ttl` for `IDEMP#` records

### 4. Run & Seed Locally
```bash
npm run dev
```
Open `http://localhost:3000`, then click the **Reset/Seed** button (or call `POST http://localhost:3000/api/seed`) to load Hyderabad and Delhi demo data.

---

## Deployment on AWS Amplify

1. Push this repository to GitHub and connect it in **AWS Amplify Console** (`ap-southeast-2`).
2. Add these **non-`AWS_`-prefixed** environment variables in **App settings → Environment variables**:
   - `BR_REGION=ap-southeast-2`
   - `BR_BEDROCK_REGION=us-east-1`
   - `BR_TABLE_NAME=BlanketRunTable`
   - `BR_STORAGE_MODE=aws`
3. Attach an **Amplify IAM Compute Role** granting least-privilege access (no static access keys needed):
   - DynamoDB actions (`GetItem`, `PutItem`, `UpdateItem`, `Query`, `Scan`, `BatchWriteItem`) on `BlanketRunTable` and `BlanketRunTable/index/*` in `ap-southeast-2`
   - Bedrock action `bedrock:InvokeModel` on `amazon.nova-lite-v1:0` in `us-east-1`
4. **`amplify.yml` runtime env forwarding:** Because Amplify Console environment variables are guaranteed at build time, `amplify.yml` runs `env | grep -E '^BR_' >> .env.production` immediately before `npm run build` so Next.js 15 SSR and API routes read `BR_*` values at runtime.
5. Deploy, then hit `POST /api/seed` once against your live URL (or click the seed icon in the header).

---

## Cost

Fully serverless and **pay-per-request**—zero EC2 instances, RDS/Aurora databases, NAT Gateways, VPCs, Load Balancers, or OpenSearch clusters. DynamoDB runs in `PAY_PER_REQUEST` mode, Bedrock charges only per verification call, and Amplify Hosting bills only for build minutes and SSR/data usage.

---

## 3-Device Demo Walkthrough

1. **Setup:** Open the app on **Laptop** (`Shelters Control` tab), **Phone A** (`Volunteer A` / `VOL-A1`), and **Phone B** (`Volunteer B` / `VOL-B2`), all set to **Hyderabad**.
2. **Verify Photo Intake (Laptop or Phone A):** Click **Verify Photo**, upload a real garment photo (or pick a preset), and publish it. Confirm it appears on all 3 screens within 1.5 seconds.
3. **Race Claim (Phone A + Phone B):** Tap **Claim Bundle** on the same available bundle on both phones at once—or tap **Race Claim (Vol A vs Vol B)**. One wins (`200 OK`, badge updates to *Locked by Volunteer A/B*), the other is blocked by DynamoDB `ConditionExpression` (`409 Conflict`).
4. **Mid-Route Replace Item (Laptop → Winning Phone):** Under **Shelters Control**, locate **Nampally Station Shelter**, switch the replacement dropdown to **Wool Shawl Pack**, and click **Replace Item**. Watch the winning phone receive the **Mid-Route Order Replaced** banner and the Hyderabad bike map curve onto the emerald detour. Tap **Accept Updated Route** to confirm.
5. **Mark Shelter Full / Reroute:** Click **Mark Shelter Full / Reroute** on a shelter with an active delivery and watch the bike reroute atomically to the next highest-urgency open shelter.
6. **Live Telemetry:** Expand the slim bottom bar to inspect the latest 4 DynamoDB-backed log events alongside `Claims Locked`, `Race Conflicts Blocked`, and `Mid-Route Swaps`.

---

## Limitations & Future Work

- **No authentication:** Uses one-click role tabs (`Volunteer A`, `Volunteer B`, `Shelters Control`) instead of Amazon Cognito for zero-friction judging.
- **Polling sync:** Clients poll `GET /api/state` every `1500ms` rather than using WebSockets or DynamoDB Streams.
- **In-memory fallback:** When `BR_STORAGE_MODE` is not set to `aws` and DynamoDB is unreachable, `checkDynamoAvailable()` falls back to `src/lib/local-store.ts` (`Local Mirror` shown in the bottom bar).
- **Planned orchestration extension:** Automated 20-minute unconfirmed delivery escalation via Amazon EventBridge → AWS Step Functions → Lambda (`infra/` templates included, not yet deployed).
- **Transactional claim follow-ups:** Fold the post-lock `TRIP#`, `IDEMP#`, and `SHELTER#` writes into a single `TransactWriteCommand` alongside the bundle conditional lock.

---

## Hackathon

Built for **AWS Winter Hacks** (*Bharat Builds Tour*, WeMakeDevs).  
**Team Name:** `<TEAM_NAME>`
