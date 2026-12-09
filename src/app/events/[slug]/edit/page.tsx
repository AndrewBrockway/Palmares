import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { currentUser } from "@/lib/session";
import { EVENT_KINDS, getEvent } from "@/lib/data";
import { SURFACES, surfaceOf } from "@/lib/events/own";
import { Card } from "@/components/ui";
import { OwnEventForm } from "@/components/own-event-form";

export const metadata = { title: "Change your event" };

export default async function EditEventPage({ params }: { params: Promise<{ slug: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/");
  const { slug } = await params;
  const event = await getEvent(slug, user.id);
  if (!event || event.ownerId !== user.id) notFound();
  const route = event.routes[0];
  if (!route) notFound();
  const text = (n: number | null) => (n == null ? "" : String(n));
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <Link href={`/events/${event.slug}`} className="text-sm text-black/50 hover:underline">{event.name}</Link>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight">Change your event</h1>
      </div>
      <Card>
        <OwnEventForm
          slug={event.slug}
          kinds={Object.entries(EVENT_KINDS)}
          surfaces={Object.entries(SURFACES).map(([k, s]) => [k, s.label])}
          initial={{
            name: event.name,
            kind: event.kind,
            date: event.eventDate ?? "",
            start: { label: event.startTown ?? event.name, detail: event.region ?? "", lat: event.lat, lng: event.lng, country: event.country },
            finish:
              event.finishLat != null && event.finishLng != null
                ? { label: event.finishTown ?? "Finish", detail: "", lat: event.finishLat, lng: event.finishLng, country: event.country }
                : null,
            distanceKm: text(route.distanceKm),
            elevationM: text(route.elevationM),
            surface: surfaceOf(route.surfaceFactor),
            cutoffHours: text(route.cutoffHours),
            url: event.url ?? "",
          }}
        />
      </Card>
    </div>
  );
}
