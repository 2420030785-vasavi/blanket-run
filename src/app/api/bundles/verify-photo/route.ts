import crypto from "crypto";
import { NextResponse } from "next/server";
import { analyzeDonationPhoto } from "@/lib/bedrock";
import { PHOTO_PRESETS } from "@/lib/presets";
import { saveVerifiedBundle } from "@/lib/repository";
import { Bundle, CityName } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      presetId?: string;
      imageDataUrl?: string;
      city?: CityName;
      collectionPointId?: string;
      collectionPointName?: string;
      caption?: string;
    };

    const preset = PHOTO_PRESETS.find((p) => p.id === body.presetId);
    const analysis = await analyzeDonationPhoto({
      presetId: body.presetId,
      imageDataUrl: body.imageDataUrl,
      caption: body.caption,
    });

    const nowIso = new Date().toISOString();
    const city: CityName = body.city || preset?.city || "Delhi";
    const cpId =
      body.collectionPointId ||
      preset?.collectionPointId ||
      (city === "Hyderabad" ? "cp-hyd-banjara" : "cp-del-hauzkhas");
    const cpName =
      body.collectionPointName ||
      preset?.collectionPointName ||
      (city === "Hyderabad" ? "Banjara Hills Relief Desk" : "Hauz Khas Community Hub");

    const bundle: Bundle = {
      id: `bnd-${city === "Hyderabad" ? "hyd" : "del"}-${crypto.randomUUID().slice(0, 6)}`,
      city,
      collectionPointId: cpId,
      collectionPointName: cpName,
      title: analysis.title,
      status: "AVAILABLE",
      version: 1,
      itemCount: analysis.itemCount,
      warmthGrade: analysis.warmthGrade,
      condition: analysis.condition,
      itemBreakdown: analysis.itemBreakdown,
      photoDataUrl: body.imageDataUrl || preset?.svgDataUrl || PHOTO_PRESETS[0].svgDataUrl,
      verifiedBy: analysis.verifiedBy,
      verificationSource: analysis.verificationSource,
      verificationNote: analysis.verificationNote,
      confidence: analysis.confidence,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const saved = await saveVerifiedBundle(bundle);
    return NextResponse.json({
      ok: true,
      bundle: saved.bundle,
      analysis,
      backend: saved.backend,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
