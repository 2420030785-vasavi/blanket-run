export type CityName = "Delhi" | "Hyderabad";

export type WarmthGrade = "HEAVY_WINTER" | "MEDIUM" | "LIGHT";

export type BundleStatus = "AVAILABLE" | "CLAIMED" | "IN_TRANSIT" | "DELIVERED";

export type UrgencyLevel = "RED" | "AMBER" | "GREEN";

export type ShelterStatus = "OPEN" | "FULL";

export type TripStatus = "CLAIMED" | "IN_TRANSIT" | "REROUTED" | "DELIVERED";

export type UserRole = "Volunteer A" | "Volunteer B" | "Shelter Admin";

export type VerificationSource = "bedrock-nova-lite" | "deterministic-fallback";

export interface CollectionPoint {
  id: string;
  name: string;
  city: CityName;
  area: string;
  address: string;
  coordinator: string;
}

export interface Bundle {
  id: string;
  city: CityName;
  collectionPointId: string;
  collectionPointName: string;
  title: string;
  status: BundleStatus;
  version: number;
  itemCount: number;
  warmthGrade: WarmthGrade;
  condition: string;
  itemBreakdown: string;
  photoDataUrl: string;
  verifiedBy: string;
  verificationSource: VerificationSource;
  verificationNote?: string;
  confidence: number;
  claimedBy?: string;
  claimedAt?: string;
  idempotencyKey?: string;
  tripId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Shelter {
  id: string;
  name: string;
  city: CityName;
  area: string;
  type: "SHELTER" | "ROADSIDE_CLUSTER";
  vulnerableCount: number;
  elderlyCount: number;
  childrenCount: number;
  totalCapacity: number;
  occupiedCount: number;
  status: ShelterStatus;
  overnightTempC: number;
  hoursSinceLastDelivery: number;
  lastDeliveryAt: string;
  urgencyScore: number;
  urgencyLevel: UrgencyLevel;
  distanceKm: number;
  reservedBundles: number;
  updatedAt: string;
}

export interface TripHistoryEntry {
  at: string;
  status: TripStatus | "REROUTE_ACCEPTED" | "ESCALATED";
  note: string;
}

export interface Trip {
  id: string;
  bundleId: string;
  bundleTitle: string;
  bundleWarmth: WarmthGrade;
  bundleItemCount: number;
  volunteerId: string;
  volunteerName: string;
  status: TripStatus;
  shelterId: string;
  shelterName: string;
  shelterCity: CityName;
  shelterUrgency: UrgencyLevel;
  previousShelterId?: string;
  previousShelterName?: string;
  previousItemTitle?: string;
  orderReplaced?: boolean;
  distanceKm: number;
  rerouteReason?: string;
  reroutePendingAccept: boolean;
  rerouteCount: number;
  eventBridgeEventId?: string;
  stepFunctionExecutionArn?: string;
  claimedAt: string;
  deadlineAt: string;
  deliveredAt?: string;
  history: TripHistoryEntry[];
  version: number;
  updatedAt: string;
}

export interface WeatherState {
  city: CityName;
  tempC: number;
  overnightDropC: number;
  alertActive: boolean;
  alertMessage: string;
  updatedAt: string;
}

export interface TelemetryMetrics {
  atomicClaimsSucceeded: number;
  raceConditionsBlocked: number;
  midRouteReroutesExecuted: number;
  idempotentReplays: number;
  photosVerified: number;
  coldWaveAlerts: number;
  updatedAt: string;
}

export interface TelemetryLog {
  id: string;
  level: "CLAIM_OK" | "CONFLICT_409" | "IDEMPOTENT" | "REROUTE" | "BEDROCK" | "WEATHER" | "SYSTEM" | "DELIVERED";
  source: string;
  message: string;
  detail?: string;
  createdAt: string;
}

export interface BackendModeInfo {
  storageMode: "aws-dynamodb" | "local-sandbox";
  eventMode: "aws-eventbridge-sfn" | "local-state-machine";
  region: string;
  tableName: string;
  bedrockModel: string;
  bedrockRegion: string;
  notice?: string;
}

export interface AppStateSnapshot {
  backend: BackendModeInfo;
  collectionPoints: CollectionPoint[];
  bundles: Bundle[];
  shelters: Shelter[];
  trips: Trip[];
  weather: WeatherState[];
  metrics: TelemetryMetrics;
  logs: TelemetryLog[];
  timestamp: string;
}

export interface PhotoPreset {
  id: string;
  label: string;
  subtitle: string;
  city: CityName;
  collectionPointId: string;
  collectionPointName: string;
  warmthGrade: WarmthGrade;
  itemCount: number;
  condition: string;
  itemBreakdown: string;
  title: string;
  svgDataUrl: string;
  description: string;
}

export interface ClaimResult {
  httpStatus: 200 | 409 | 404 | 400;
  ok: boolean;
  outcome: "CLAIMED" | "IDEMPOTENT_REPLAY" | "CONFLICT_LOCKED" | "NOT_FOUND" | "ERROR";
  message: string;
  bundle?: Bundle;
  trip?: Trip;
  idempotencyKey: string;
  expectedVersion: number;
  volunteerId: string;
  latencyMs: number;
  conditionExpression: string;
  storageMode: "aws-dynamodb" | "local-sandbox";
}
