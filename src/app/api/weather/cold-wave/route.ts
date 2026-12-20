import { NextResponse } from "next/server";
import { triggerColdWaveAlert } from "@/lib/repository";
import { CityName } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      city?: CityName;
      dropDegrees?: number;
    };
    const city: CityName = body.city === "Hyderabad" ? "Hyderabad" : "Delhi";
    const drop = Math.max(1, Math.min(10, Number(body.dropDegrees ?? 4)));
    const res = await triggerColdWaveAlert(city, drop);
    return NextResponse.json({ ok: true, ...res });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
