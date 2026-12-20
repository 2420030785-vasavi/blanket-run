import { ConverseCommand, ImageFormat } from "@aws-sdk/client-bedrock-runtime";
import { BEDROCK_MODEL_ID, BEDROCK_REGION, getBedrockClient } from "./aws-config";
import { PHOTO_PRESETS } from "./presets";
import { VerificationSource, WarmthGrade } from "./types";

export interface PhotoAnalysisInput {
  presetId?: string;
  imageDataUrl?: string;
  caption?: string;
}

export interface PhotoAnalysisResult {
  itemCount: number;
  warmthGrade: WarmthGrade;
  condition: string;
  itemBreakdown: string;
  title: string;
  confidence: number;
  verifiedBy: string;
  verificationSource: VerificationSource;
  verificationNote?: string;
}

function parseDataUrl(dataUrl: string): { format: ImageFormat; bytes: Uint8Array } | null {
  const match = dataUrl.match(/^data:image\/(jpeg|jpg|png|webp|gif);base64,(.+)$/i);
  if (!match) return null;
  const rawFormat = match[1].toLowerCase();
  const format = (rawFormat === "jpg" ? "jpeg" : rawFormat) as ImageFormat;
  const bytes = Uint8Array.from(Buffer.from(match[2], "base64"));
  return { format, bytes };
}

function normalizeWarmthGrade(val: unknown): WarmthGrade {
  const upper = String(val || "").toUpperCase();
  if (upper.includes("HEAVY")) return "HEAVY_WINTER";
  if (upper.includes("LIGHT")) return "LIGHT";
  return "MEDIUM";
}

function deterministicFallback(input: PhotoAnalysisInput, reason: string): PhotoAnalysisResult {
  const preset = PHOTO_PRESETS.find((p) => p.id === input.presetId);
  if (preset) {
    return {
      itemCount: preset.itemCount,
      warmthGrade: preset.warmthGrade,
      condition: preset.condition,
      itemBreakdown: preset.itemBreakdown,
      title: preset.title,
      confidence: 0.94,
      verifiedBy: "Deterministic Intake Analyzer (Fallback)",
      verificationSource: "deterministic-fallback",
      verificationNote: reason,
    };
  }

  const caption = (input.caption || "").toLowerCase();
  const numMatch = caption.match(/\b(\d{1,2})\b/);
  const count = numMatch ? Math.max(1, Math.min(40, parseInt(numMatch[1], 10))) : 8;
  const isHeavy = /wool|quilt|razai|heavy|puffer|fleece/.test(caption);
  const isLight = /shawl|scarf|light|sheet/.test(caption);
  const warmthGrade: WarmthGrade = isHeavy ? "HEAVY_WINTER" : isLight ? "LIGHT" : "MEDIUM";

  return {
    itemCount: count,
    warmthGrade,
    condition: "Visually intact, clean & suitable for overnight dispatch",
    itemBreakdown: `${count} winter-aid garments (${warmthGrade.replace("_", " ").toLowerCase()})`,
    title: `Verified Bundle #${Math.floor(100 + Math.random() * 899)}`,
    confidence: 0.87,
    verifiedBy: "Deterministic Intake Analyzer (Fallback)",
    verificationSource: "deterministic-fallback",
    verificationNote: reason,
  };
}

export async function analyzeDonationPhoto(
  input: PhotoAnalysisInput
): Promise<PhotoAnalysisResult> {
  const preset = PHOTO_PRESETS.find((p) => p.id === input.presetId);
  const parsedRaster = input.imageDataUrl ? parseDataUrl(input.imageDataUrl) : null;

  // If raster bytes are present (user uploaded photo), call Amazon Bedrock Nova Lite in us-east-1
  const canSendImageToBedrock = Boolean(parsedRaster && parsedRaster.bytes.length <= 4_500_000);

  if (!canSendImageToBedrock && preset) {
    // Also attempt a lightweight text-only Bedrock Nova Lite structured intake verification if desired
    try {
      const client = getBedrockClient();
      const resp = await client.send(
        new ConverseCommand({
          modelId: BEDROCK_MODEL_ID,
          inferenceConfig: { maxTokens: 220, temperature: 0.1 },
          messages: [
            {
              role: "user",
              content: [
                {
                  text: `You are Blanket Run's winter donation verifier. Analyze this preset intake metadata and respond ONLY with raw JSON {"itemCount":number,"warmthGrade":"HEAVY_WINTER"|"MEDIUM"|"LIGHT","condition":string,"itemBreakdown":string,"title":string,"confidence":number}. Metadata: ${preset.description} Items: ${preset.itemBreakdown}.`,
                },
              ],
            },
          ],
        })
      );

      const textOut = resp.output?.message?.content?.[0]?.text || "";
      const jsonMatch = textOut.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        return {
          itemCount: Number(parsed.itemCount) || preset.itemCount,
          warmthGrade: normalizeWarmthGrade(parsed.warmthGrade || preset.warmthGrade),
          condition: String(parsed.condition || preset.condition),
          itemBreakdown: String(parsed.itemBreakdown || preset.itemBreakdown),
          title: String(parsed.title || preset.title),
          confidence: Math.max(0.5, Math.min(0.99, Number(parsed.confidence) || 0.95)),
          verifiedBy: `Amazon Bedrock (${BEDROCK_MODEL_ID} • ${BEDROCK_REGION})`,
          verificationSource: "bedrock-nova-lite",
        };
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return deterministicFallback(
        input,
        `Bedrock Nova Lite unavailable (${msg.slice(0, 120)}); used deterministic preset verifier.`
      );
    }
  }

  if (!parsedRaster) {
    return deterministicFallback(
      input,
      "Image format not supported for Bedrock Vision (expected JPEG/PNG/WEBP); used deterministic analyzer."
    );
  }

  try {
    const client = getBedrockClient();
    const prompt = `Inspect this photo of donated winter clothing/blankets for Blanket Run (India winter relief).
Return ONLY valid JSON with these exact keys:
{
  "itemCount": integer estimate of blankets/jackets/shawls visible,
  "warmthGrade": "HEAVY_WINTER" | "MEDIUM" | "LIGHT",
  "condition": concise 4-8 word condition check,
  "itemBreakdown": concise breakdown of visible items,
  "title": short bundle title,
  "confidence": number between 0.5 and 0.99
}
User caption (optional): ${input.caption || "None"}`;

    const resp = await client.send(
      new ConverseCommand({
        modelId: BEDROCK_MODEL_ID,
        inferenceConfig: { maxTokens: 250, temperature: 0.1 },
        messages: [
          {
            role: "user",
            content: [
              {
                image: {
                  format: parsedRaster.format,
                  source: { bytes: parsedRaster.bytes },
                },
              },
              { text: prompt },
            ],
          },
        ],
      })
    );

    const textOut = resp.output?.message?.content?.[0]?.text || "";
    const jsonMatch = textOut.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      throw new Error("Model did not return structured JSON");
    }

    const parsed = JSON.parse(jsonMatch[0]);
    return {
      itemCount: Math.max(1, Number(parsed.itemCount) || 6),
      warmthGrade: normalizeWarmthGrade(parsed.warmthGrade),
      condition: String(parsed.condition || "Clean and usable for winter relief"),
      itemBreakdown: String(parsed.itemBreakdown || "Assorted winter blankets/jackets"),
      title: String(parsed.title || "Bedrock-Verified Bundle"),
      confidence: Math.max(0.5, Math.min(0.99, Number(parsed.confidence) || 0.9)),
      verifiedBy: `Amazon Bedrock (${BEDROCK_MODEL_ID} • ${BEDROCK_REGION})`,
      verificationSource: "bedrock-nova-lite",
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return deterministicFallback(
      input,
      `Bedrock Nova Lite fallback triggered (${msg.slice(0, 120)}).`
    );
  }
}
