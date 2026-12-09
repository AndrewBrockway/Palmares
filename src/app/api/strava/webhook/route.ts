import { after, NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { deleteActivity, deleteAthlete, syncOne } from "@/lib/strava/client";
import { detectParticipations } from "@/lib/record/service";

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
 * payload only as a hint: activity data is always re-fetched with the athlete's token.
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
      const [user] = await db
        .select({ id: schema.users.id })
        .from(schema.users)
        .where(eq(schema.users.stravaAthleteId, ev.owner_id));
      if (user) {
        await syncOne(user.id, ev.object_id);
        // A new ride might be an event: suggest it for the record.
        if (ev.aspect_type === "create") await detectParticipations(user.id);
      }
    } catch (e) {
      console.error("[strava webhook]", e instanceof Error ? e.message : e);
    }
  });
  return NextResponse.json({ ok: true });
}
