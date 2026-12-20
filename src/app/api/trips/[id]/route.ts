import { NextResponse } from "next/server";
import { updateTripAction } from "@/lib/repository";

export const dynamic = "force-dynamic";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = (await req.json()) as {
      action: "START_TRANSIT" | "ACCEPT_REROUTE" | "DELIVER" | "TIMEOUT_ESCALATE";
    };
    const allowed = ["START_TRANSIT", "ACCEPT_REROUTE", "DELIVER", "TIMEOUT_ESCALATE"];
    if (!allowed.includes(body.action)) {
      return NextResponse.json({ ok: false, error: "Invalid action" }, { status: 400 });
    }
    const res = await updateTripAction(id, body.action);
    if (!res.ok) {
      return NextResponse.json(res, { status: 404 });
    }
    return NextResponse.json(res);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
