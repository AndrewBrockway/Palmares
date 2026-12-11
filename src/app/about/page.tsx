import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "About Palmarès",
  description: "A hobby project by a cyclist who likes sportives. What it does with your data, and what it never does.",
};

const PROMISES: [string, string][] = [
  ["Your rides are shown to you and nobody else.", "There are no public profiles, leaderboards or feeds. Nothing you do here is visible to another rider."],
  ["Your data is not for sale.", "It is not sold, rented, swapped or handed to advertisers, sponsors or event organisers. There are no adverts and no tracking scripts."],
  ["Nothing is used to train AI.", "Readiness scores, rider types and kit lists come from fixed, written-down rules, not from a model trained on riders."],
  ["Palmarès can only read from Strava.", "It asks for permission to read your profile and activities. It cannot post, edit or delete anything on your Strava account, and it only fetches your rides when you press the button to."],
  ["You can leave at any time.", "Delete everything in settings and your rides, record and settings are removed, and the Strava connection is revoked. Revoking access from Strava's side does the same."],
];

const HELD: [string, string][] = [
  ["From Strava", "Your name and Strava athlete number, and for each bike ride: its name, date, distance, climbing, time, average power and heart rate, and the line of the route."],
  ["From you", "Your FTP and weight if you give them, a home location kept to the nearest kilometre or so, the events you are aiming at or have signed up to, and the rides you confirm as events."],
  ["Not held", "No email address, no password, no payment details. Second-by-second ride recordings are fetched from Strava when you build a workout and thrown away afterwards."],
];

const OTHERS: [string, string][] = [
  ["Strava", "Where your rides come from."],
  ["Vercel and Neon", "Host the site and the database."],
  ["Open-Meteo", "Weather for an event's start town and date, and the town search in settings. It is sent the place, never who is asking."],
  ["postcodes.io", "Turns a UK postcode district or a shared location into a place name."],
  ["OpenStreetMap", "Draws the map under your atlas. Your browser fetches map tiles from it directly, so it sees which area you are looking at."],
  ["Google Maps", "Only if you press a directions button on a travel page, which opens Google Maps with your home location and the event start."],
];

function Rows({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="mt-4 divide-y divide-black/10 border-y border-black/10">
      {rows.map(([term, text]) => (
        <div key={term} className="grid gap-1 py-3 sm:grid-cols-[11rem_1fr] sm:gap-6">
          <dt className="font-medium">{term}</dt>
          <dd className="text-black/70">{text}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function AboutPage() {
  return (
    <article className="mx-auto max-w-2xl space-y-12 text-[15px] leading-7">
      <header>
        <h1 className="text-4xl font-semibold leading-tight tracking-tight">Built by a cyclist who kept asking &ldquo;am I ready for this one?&rdquo;</h1>
        <p className="mt-5 text-lg leading-8 text-black/75">
          Palmarès is a hobby project. I ride sportives, I like planning a season around them, and I wanted one place that could tell me
          whether my legs matched my ambitions, then keep a record of how each day went. So I built it in my spare time.
        </p>
        <p className="mt-4 text-black/70">
          It is not a company and there is no business model behind it. Nobody is paying for it and nothing in it is trying to sell you anything.
        </p>
      </header>

      <section>
        <h2 className="text-2xl font-semibold tracking-tight">What happens to your data</h2>
        <ul className="mt-4 space-y-5">
          {PROMISES.map(([title, text]) => (
            <li key={title} className="border-l-2 border-accent pl-4">
              <p className="font-medium">{title}</p>
              <p className="text-black/70">{text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2 className="text-2xl font-semibold tracking-tight">What is kept</h2>
        <Rows rows={HELD} />
      </section>

      <section>
        <h2 className="text-2xl font-semibold tracking-tight">How it is looked after</h2>
        <p className="mt-4 text-black/70">
          The keys that let Palmarès read your Strava account are encrypted before they are stored. You sign in through Strava, so there is no
          password here to leak. The site sets one cookie, to keep you signed in, and everything travels over an encrypted connection.
        </p>
        <p className="mt-4 text-black/70">
          That is care, not a guarantee. This is one person&apos;s side project: it has not had an independent security audit, and it may
          be slow, wrong or offline at times. If that worries you, the delete button in{" "}
          <Link href="/settings" className="underline">settings</Link> is always there.
        </p>
      </section>

      <section>
        <h2 className="text-2xl font-semibold tracking-tight">Other services involved</h2>
        <Rows rows={OTHERS} />
      </section>

      <section>
        <h2 className="text-2xl font-semibold tracking-tight">Worth knowing</h2>
        <p className="mt-4 text-black/70">
          Readiness scores and training plans are estimates from your ride history, not coaching or medical advice. Event dates, routes
          and cut-offs are gathered by hand and can be out of date, so check the organiser&apos;s site before you enter or travel.
        </p>
        <p className="mt-4 text-black/70">
          Palmarès is independent. It is not affiliated with or endorsed by Strava, Zwift, Garmin or any event organiser.
        </p>
      </section>
    </article>
  );
}
