import { redirect } from "next/navigation";
import { currentUser } from "@/lib/session";
import { riderContext } from "@/lib/data";
import { classifyRider, TYPE_RULES } from "@/lib/profile/rider-type";
import { TraitBars, typeTitle } from "@/components/rider-type";
import { Card } from "@/components/ui";

export default async function RiderPage() {
  const user = await currentUser();
  if (!user) redirect("/");
  const ctx = await riderContext(user);
  const type = classifyRider(ctx.activities, ctx.metrics.ftpWatts, ctx.now);

  return (
    <div className="space-y-6">
      <section>
        <p className="text-sm text-black/60">Your rider type, from the last 12 months</p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight">{typeTitle(type)}</h1>
        <p className="mt-2 max-w-2xl text-black/70">{type.primary.blurb}</p>
      </section>
      <Card>
        <h2 className="font-semibold">What your riding says</h2>
        <p className="mt-1 text-sm text-black/60">
          Each trait is scored 0 to 100 from {type.rideCount} rides. A score of {TYPE_RULES.namingScore} or more earns the label.
        </p>
        <div className="mt-4">
          <TraitBars type={type} />
        </div>
      </Card>
      <p className="text-xs text-black/50">
        Worked out with fixed rules, not a trained model. Weekdays are judged in UTC, so rides close to midnight may land on the wrong day.
      </p>
    </div>
  );
}
