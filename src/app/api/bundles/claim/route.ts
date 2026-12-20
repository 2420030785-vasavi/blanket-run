import crypto from "crypto";
import { NextResponse } from "next/server";
import { claimBundleAtomic } from "@/lib/repository";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      bundleId?: string;
      expectedVersion?: number;
      volunteerId?: string;
      idempotencyKey?: string;
      preferredShelterId?: string;
    };

    if (!body.bundleId) {
      return NextResponse.json(
        { ok: false, error: "bundleId is required" },
        { status: 400 }
      );
    }

    const result = await claimBundleAtomic({
      bundleId: body.bundleId,
      expectedVersion: Number(body.expectedVersion ?? 1),
      volunteerId: body.volunteerId || "Volunteer A",
      idempotencyKey: body.idempotencyKey || crypto.randomUUID(),
      preferredShelterId: body.preferredShelterId,
    });

    return NextResponse.json(result, { status: result.httpStatus });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
