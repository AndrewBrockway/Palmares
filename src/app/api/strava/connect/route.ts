import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { connection, NextResponse } from "next/server";
import { appUrl, authorizeUrl, stravaConfigured } from "@/lib/strava/client";

export async function GET() {
  await connection(); // always per request: reads env and issues a fresh state
  if (!stravaConfigured()) return NextResponse.redirect(`${appUrl()}/?error=strava_not_configured`);
  const state = randomBytes(16).toString("hex");
  (await cookies()).set("strava_oauth_state", state, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 600,
  });
  return NextResponse.redirect(authorizeUrl(state));
}
