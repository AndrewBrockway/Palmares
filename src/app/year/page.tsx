import { redirect } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { currentUser } from "@/lib/session";

/** Opens the most recent year the rider has rides in. */
export default async function YearIndex() {
  const user = await currentUser();
  if (!user) redirect("/");
  const [latest] = await db
    .select({ startAt: schema.activities.startAt })
    .from(schema.activities)
    .where(eq(schema.activities.userId, user.id))
    .orderBy(desc(schema.activities.startAt))
    .limit(1);
  redirect(`/year/${(latest?.startAt ?? new Date()).getUTCFullYear()}`);
}
