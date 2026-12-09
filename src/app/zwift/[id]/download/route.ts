import { NextResponse, type NextRequest } from "next/server";
import { currentUser } from "@/lib/session";
import { riderContext } from "@/lib/data";
import { buildWorkout, toZwo } from "@/lib/zwift/workout";
import { powerFor, readOptions, rideFor, workoutName } from "@/lib/zwift/service";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return new NextResponse("Sign in first", { status: 401 });
  const ride = await rideFor(user.id, (await params).id);
  if (!ride) return new NextResponse("Ride not found", { status: 404 });
  const q = req.nextUrl.searchParams;
  const opts = readOptions({ mode: q.get("mode") ?? undefined, minutes: q.get("minutes") ?? undefined });
  const ftp = (await riderContext(user)).metrics.ftpWatts;
  const power = ftp ? await powerFor(ride, user.weightKg) : null;
  const workout = power?.ok && ftp ? buildWorkout(power.watts, ftp, opts) : null;
  if (!workout) return new NextResponse("No workout could be built from this ride", { status: 422 });
  const name = workoutName(ride, opts);
  const date = ride.startAt.toISOString().slice(0, 10);
  const body = toZwo(name, `Built by Palmares from your ride on ${date}. Power targets are fractions of your FTP.`, workout);
  const file = `${name.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "workout"}.zwo`;
  return new NextResponse(body, {
    headers: { "content-type": "application/xml; charset=utf-8", "content-disposition": `attachment; filename="${file}"`, "cache-control": "private, no-store" },
  });
}
