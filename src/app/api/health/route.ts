import { NextResponse } from "next/server";
import { getAppState } from "@/lib/repository";

export const dynamic = "force-dynamic";

export async function GET() {
  const state = await getAppState();
  return NextResponse.json({
    ok: true,
    backend: state.backend,
    counts: {
      collectionPoints: state.collectionPoints.length,
      bundles: state.bundles.length,
      shelters: state.shelters.length,
      trips: state.trips.length,
    },
    timestamp: state.timestamp,
  });
}
