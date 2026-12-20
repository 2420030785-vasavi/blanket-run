import { NextResponse } from "next/server";
import { markShelterFull, updateShelterOccupancy } from "@/lib/repository";

export const dynamic = "force-dynamic";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = (await req.json()) as {
      occupiedCount?: number;
      autoRerouteAtCapacity?: boolean;
    };

    if (typeof body.occupiedCount !== "number" || Number.isNaN(body.occupiedCount)) {
      return NextResponse.json(
        { ok: false, error: "occupiedCount number is required" },
        { status: 400 }
      );
    }

    const updated = await updateShelterOccupancy(id, body.occupiedCount);
    if (!updated) {
      return NextResponse.json({ ok: false, error: "Shelter not found" }, { status: 404 });
    }

    // If admin pushes occupancy to 100% with auto-reroute enabled, trigger full capacity reroute
    if (body.autoRerouteAtCapacity && updated.occupiedCount >= updated.totalCapacity && updated.status === "OPEN") {
      const fullRes = await markShelterFull(
        id,
        `${updated.name} reached ${updated.occupiedCount}/${updated.totalCapacity} capacity (Shelter Admin)`
      );
      return NextResponse.json({ ok: true, shelter: fullRes.shelter ?? updated, reroutedTrips: fullRes.reroutedTrips ?? [] });
    }

    return NextResponse.json({ ok: true, shelter: updated, reroutedTrips: [] });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
