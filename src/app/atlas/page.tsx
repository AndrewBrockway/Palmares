import { redirect } from "next/navigation";
import { currentUser } from "@/lib/session";
import { loadAtlas } from "@/lib/atlas/data";
import { cellLat, cellLng } from "@/lib/atlas/cells";
import { haversineKm } from "@/lib/readiness/engine";
import { AtlasMap } from "@/components/atlas-map";
import { SubmitButton } from "@/components/submit-button";
import { Card, Stat } from "@/components/ui";
import { importStravaHistory } from "@/app/actions";

export const maxDuration = 300;

const n = (v: number) => Math.round(v).toLocaleString("en-GB");

export default async function AtlasPage() {
  const user = await currentUser();
  if (!user) redirect("/");
  const atlas = await loadAtlas(user.id);
  const thisYear = new Date().getUTCFullYear();
  let reach: number | null = null;
  if (atlas.squares && user.homeLat != null && user.homeLng != null) {
    reach = 0;
    for (let i = 0; i < atlas.cells.length; i += 4) {
      reach = Math.max(reach, haversineKm(user.homeLat, user.homeLng, cellLat(atlas.cells[i + 1] + 0.5), cellLng(atlas.cells[i] + 0.5)));
    }
  }

  return (
    <div className="space-y-6">
      <section>
        <h1 className="text-2xl font-semibold tracking-tight">Your atlas</h1>
        <p className="mt-1 text-sm text-black/60">
          Everywhere you have ridden, one square at a time. Each square is about a mile across. Only you can see this map.
        </p>
      </section>

      {atlas.squares === 0 ? (
        <Card>
          <h2 className="font-semibold">No GPS rides yet</h2>
          <p className="mt-1 text-sm text-black/60">
            {user.stravaAthleteId
              ? "Import your Strava history to draw your map. Rides synced before this feature existed need importing once more to pick up their routes."
              : "Connect Strava from the home page to draw your map."}
          </p>
          {user.stravaAthleteId && (
            <form action={importStravaHistory} className="mt-3 flex flex-wrap items-center">
              <input type="hidden" name="back" value="/atlas" />
              <SubmitButton variant="primary" pending="Importing from Strava" note="Fetching up to five years of rides. This can take a minute; keep this page open.">
                Import Strava history
              </SubmitButton>
            </form>
          )}
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Squares ridden" value={n(atlas.squares)} hint={`About ${n(atlas.areaKm2)} km² of ground`} />
            <Stat label={`New in ${thisYear}`} value={n(atlas.discoveredByYear[thisYear] ?? 0)} hint="Squares you had never ridden before" />
            <Stat label="Most ridden square" value={`${atlas.busiest!.visits} rides`} hint="Tap the darkest square to find it" />
            <Stat label="Furthest reach" value={reach != null ? `${n(reach)} km` : "Set home"} hint={reach != null ? "From home, as the crow flies" : "Add a home location in settings"} />
          </div>
          <AtlasMap cells={atlas.cells} years={atlas.years} centre={atlas.centre!} bounds={atlas.bounds!} />
          <p className="text-xs text-black/50">
            Drawn from {n(atlas.rides)} outdoor rides with GPS. Indoor rides have no location and are left out.
          </p>
        </>
      )}
    </div>
  );
}
