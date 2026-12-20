import { NextResponse } from "next/server";
import { REPLACEMENT_ITEMS } from "@/lib/presets";
import { modifyTripOrder } from "@/lib/repository";
import { WarmthGrade } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = (await req.json()) as {
      replacementKey?: string;
      newItemTitle?: string;
      newWarmthGrade?: WarmthGrade;
      newItemCount?: number;
      reason?: string;
    };

    const preset = REPLACEMENT_ITEMS.find((i) => i.key === body.replacementKey);
    const newItemTitle = preset?.label || body.newItemTitle || "Wool Shawl Pack";
    const newWarmthGrade = preset?.warmthGrade || body.newWarmthGrade || "MEDIUM";
    const newItemCount = preset?.itemCount || Number(body.newItemCount ?? 12);

    const res = await modifyTripOrder({
      tripId: id,
      newItemTitle,
      newWarmthGrade,
      newItemCount,
      newPhotoUrl: preset?.photoUrl,
      reason: body.reason,
    });

    if (!res.ok) {
      return NextResponse.json(res, { status: 404 });
    }
    return NextResponse.json(res);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
