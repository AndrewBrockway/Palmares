import { cookies } from "next/headers";
import { after, NextResponse, type NextRequest } from "next/server";
import { db, schema } from "@/lib/db";
import { appUrl, exchangeCode, importHistory, saveTokens, syncActivities } from "@/lib/strava/client";
import { detectParticipations } from "@/lib/record/service";
import { homeFromRides } from "@/lib/home/service";

// Leaves room for the background history import after the redirect.
export const maxDuration = 300;
import { setSession } from "@/lib/session";

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const jar = await cookies();
  const expected = jar.get("strava_oauth_state")?.value;
  jar.delete("strava_oauth_state");
  const code = q.get("code");
  const scope = q.get("scope") ?? "";
  if (q.get("error") || !code || !expected || q.get("state") !== expected) {
    return NextResponse.redirect(`${appUrl()}/?error=strava_denied`);
  }
  if (!scope.includes("activity:read")) {
    return NextResponse.redirect(`${appUrl()}/?error=strava_scope`);
  }
  try {
    const token = await exchangeCode(code);
    const athlete = token.athlete;
    if (!athlete) throw new Error("No athlete in token response");
    const profile = {
      stravaAthleteId: athlete.id,
      displayName: [athlete.firstname, athlete.lastname].filter(Boolean).join(" ") || "Rider",
    };
    const [user] = await db
      .insert(schema.users)
      .values({ ...profile, weightKg: athlete.weight || null })
      .onConflictDoUpdate({ target: schema.users.stravaAthleteId, set: profile })
      .returning({ id: schema.users.id, homeLat: schema.users.homeLat });
    await saveTokens(user.id, token, scope);
    await syncActivities(user.id);
    // A new rider gets a home straight away, so distances and travel advice work.
    if (user.homeLat == null) await homeFromRides(user.id, true).catch(() => null);
    await setSession(user.id);
    // Older rides feed the record of past events. Not needed for the first page view.
    after(async () => {
      try {
        await importHistory(user.id);
        await detectParticipations(user.id);
      } catch (e) {
        console.error("[history import]", e instanceof Error ? e.message : e);
      }
    });
    return NextResponse.redirect(`${appUrl()}/`);
  } catch (e) {
    console.error("[strava callback]", e instanceof Error ? e.message : e);
    return NextResponse.redirect(`${appUrl()}/?error=strava_failed`);
  }
}
