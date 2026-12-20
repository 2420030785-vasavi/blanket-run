import { NextResponse } from "next/server";
import { seedDemoData } from "@/lib/repository";

export const dynamic = "force-dynamic";

export async function POST() {
  const state = await seedDemoData();
  return NextResponse.json({
    ok: true,
    message: "Seeded Hyderabad & Delhi collection points, verified bundles, shelters, and active delivery.",
    state,
  });
}
