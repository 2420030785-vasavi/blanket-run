import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { EventBridgeClient } from "@aws-sdk/client-eventbridge";
import { SFNClient } from "@aws-sdk/client-sfn";
import { BedrockRuntimeClient } from "@aws-sdk/client-bedrock-runtime";
import { fromIni } from "@aws-sdk/credential-providers";

/**
 * Amplify Hosting forbids environment variables prefixed with `AWS_`.
 * We support both standard local AWS_* vars (using AWS_PROFILE=blanketrun)
 * and BR_*-prefixed vars or Amplify Compute Role IAM credentials in production.
 */
export const AWS_REGION = process.env.BR_REGION || process.env.AWS_REGION || "ap-southeast-2";
export const BEDROCK_REGION = process.env.BR_BEDROCK_REGION || process.env.BEDROCK_REGION || "us-east-1";
export const BEDROCK_MODEL_ID = process.env.BEDROCK_MODEL_ID || "amazon.nova-lite-v1:0";
export const TABLE_NAME = process.env.BR_TABLE_NAME || process.env.DYNAMODB_TABLE_NAME || "BlanketRunTable";
export const EVENT_BUS_NAME = process.env.EVENTBRIDGE_BUS_NAME || "default";
export const EVENT_SOURCE = process.env.EVENTBRIDGE_SOURCE || "blanket-run.app";
export const STEP_FUNCTION_ARN = process.env.STEP_FUNCTION_ARN || "";

function resolveCredentials() {
  // Explicit BR_* keys if ever supplied via non-git Amplify env vars
  const accessKeyId = process.env.BR_ACCESS_KEY_ID;
  const secretAccessKey = process.env.BR_SECRET_ACCESS_KEY;
  if (accessKeyId && secretAccessKey) {
    return {
      accessKeyId,
      secretAccessKey,
      sessionToken: process.env.BR_SESSION_TOKEN,
    };
  }
  // Local dev profile (`blanketrun`) when configured
  const profile = process.env.AWS_PROFILE || process.env.BR_AWS_PROFILE;
  if (profile) {
    return fromIni({ profile });
  }
  // Default chain (EC2/ECS/Lambda/Amplify Compute Role IAM role)
  return undefined;
}

let cachedDdb: DynamoDBDocumentClient | null = null;
let cachedEb: EventBridgeClient | null = null;
let cachedSfn: SFNClient | null = null;
let cachedBedrock: BedrockRuntimeClient | null = null;

export function getDdbClient(): DynamoDBDocumentClient {
  if (!cachedDdb) {
    const raw = new DynamoDBClient({
      region: AWS_REGION,
      credentials: resolveCredentials(),
      maxAttempts: 2,
    });
    cachedDdb = DynamoDBDocumentClient.from(raw, {
      marshallOptions: { removeUndefinedValues: true },
    });
  }
  return cachedDdb;
}

export function getEventBridgeClient(): EventBridgeClient {
  if (!cachedEb) {
    cachedEb = new EventBridgeClient({
      region: AWS_REGION,
      credentials: resolveCredentials(),
      maxAttempts: 2,
    });
  }
  return cachedEb;
}

export function getSfnClient(): SFNClient {
  if (!cachedSfn) {
    cachedSfn = new SFNClient({
      region: AWS_REGION,
      credentials: resolveCredentials(),
      maxAttempts: 2,
    });
  }
  return cachedSfn;
}

export function getBedrockClient(): BedrockRuntimeClient {
  if (!cachedBedrock) {
    cachedBedrock = new BedrockRuntimeClient({
      region: BEDROCK_REGION,
      credentials: resolveCredentials(),
      maxAttempts: 2,
    });
  }
  return cachedBedrock;
}
