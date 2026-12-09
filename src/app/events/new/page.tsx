import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/session";
import { EVENT_KINDS } from "@/lib/data";
import { SURFACES } from "@/lib/events/own";
import { Card } from "@/components/ui";
import { OwnEventForm } from "@/components/own-event-form";

export const metadata = { title: "Add your own event" };

export default async function NewEventPage() {
  const user = await currentUser();
  if (!user) redirect("/");
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <Link href="/events" className="text-sm text-black/50 hover:underline">Events</Link>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight">Add your own event</h1>
        <p className="mt-2 text-black/65">
          Not every big day is a sportive in the calendar. Add a charity ride, a trail challenge, an audax or a club run and it gets the same treatment: readiness, a training plan, kit and travel, and a place in your palmarès once you have ridden it.
        </p>
        <p className="mt-2 text-sm text-black/60">Only you can see events you add.</p>
      </div>
      <Card>
        <OwnEventForm
          kinds={Object.entries(EVENT_KINDS)}
          surfaces={Object.entries(SURFACES).map(([k, s]) => [k, s.label])}
          initial={{ name: "", kind: "charity", date: "", start: null, finish: null, distanceKm: "", elevationM: "", surface: "road", cutoffHours: "", url: "" }}
        />
      </Card>
    </div>
  );
}
