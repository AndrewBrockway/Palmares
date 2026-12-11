import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { db, schema } from "@/lib/db";
import { appUrl, exchangeCode, saveTokens } from "@/lib/strava/client";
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
      .returning({ id: schema.users.id });
    await saveTokens(user.id, token, scope);
    await setSession(user.id);
    // Signing in only exchanges the code: the token reply carries the rider's name and
    // weight, so no API call is made. Rides are fetched when the rider asks, which
    // keeps sign in working even when the app's API allowance is used up.
    return NextResponse.redirect(`${appUrl()}/`);
  } catch (e) {
    console.error("[strava callback]", e instanceof Error ? e.message : e);
    return NextResponse.redirect(`${appUrl()}/?error=strava_failed`);
  }
}
