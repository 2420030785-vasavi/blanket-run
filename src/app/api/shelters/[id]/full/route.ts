import { NextResponse } from "next/server";
import { markShelterFull } from "@/lib/repository";

export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await req.json().catch(() => ({}));
    const res = await markShelterFull(id, body?.reason);
    if (!res.ok) {
      return NextResponse.json(res, { status: 404 });
    }
    return NextResponse.json(res);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
