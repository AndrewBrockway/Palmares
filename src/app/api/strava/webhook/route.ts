import { after, NextResponse, type NextRequest } from "next/server";
import { deleteActivity, deleteAthlete, noteWaiting } from "@/lib/strava/client";

/** Subscription validation handshake. */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const token = process.env.STRAVA_WEBHOOK_VERIFY_TOKEN;
  if (!token || q.get("hub.verify_token") !== token) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  return NextResponse.json({ "hub.challenge": q.get("hub.challenge") });
}

interface WebhookEvent {
  object_type: "activity" | "athlete";
  aspect_type: "create" | "update" | "delete";
  object_id: number;
  owner_id: number;
  subscription_id: number;
  updates?: Record<string, string>;
}

/**
 * Strava does not sign webhook payloads. We check the subscription id and treat the
 * payload only as a hint. Deletions and revoked access are acted on straight away, as
 * Strava's terms require, and cost no API calls. New or changed rides are only noted:
 * they are fetched when the rider asks, so the shared API allowance is spent on
 * purpose and never in the background.
 */
export async function POST(req: NextRequest) {
  const ev = (await req.json()) as WebhookEvent;
  const expected = process.env.STRAVA_WEBHOOK_SUBSCRIPTION_ID;
  if (expected && String(ev.subscription_id) !== expected) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  // Strava expects a 200 within two seconds, so do the work after responding.
  after(async () => {
    try {
      if (ev.object_type === "athlete") {
        if (ev.updates?.authorized === "false") await deleteAthlete(ev.owner_id);
        return;
      }
      if (ev.aspect_type === "delete") return void (await deleteActivity(ev.object_id));
      await noteWaiting(ev.owner_id, ev.object_id);
    } catch (e) {
      console.error("[strava webhook]", e instanceof Error ? e.message : e);
    }
  });
  return NextResponse.json({ ok: true });
}
