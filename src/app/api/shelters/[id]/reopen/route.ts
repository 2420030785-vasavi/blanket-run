import { NextResponse } from "next/server";
import { reopenShelter } from "@/lib/repository";

export const dynamic = "force-dynamic";

export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const shelter = await reopenShelter(id);
  if (!shelter) {
    return NextResponse.json({ ok: false, error: "Shelter not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true, shelter });
}
