# Palmarès

Find sportives, know whether you are ready for them, and build the plan to get there.

## What is built (first slice)

- **Event catalogue**: 25 flagship UK and European sportives in `src/data/events.seed.json`, each with provenance and data notes.
- **Strava connect**: OAuth sign in, rides fetched only when the rider asks (last 180 days, then incremental), webhook for deletions, deauthorisation and noting new rides. Zwift and Garmin rides count when they sync to Strava.
- **Readiness**: a deterministic model in `src/lib/readiness/engine.ts` scoring endurance, climbing and fitness against each route, with a predicted finish time and a list of gaps.
- **Suggestions**: events graded comfortable, stretch, epic or beyond reach, ranked by distance from home.
- **Training plan**: week by week plan generated back from event day (`src/lib/plan/generator.ts`).
- **Demo rider**: try everything without Strava credentials.

## Run it

```bash
cp .env.example .env.local      # fill in what you have
npm install
npm run db:migrate              # needs Postgres at DATABASE_URL
npm run ingest                  # loads the seed catalogue
npm run dev
```

`npm test` runs the engine and plan tests. `npm run typecheck` and `npm run lint` do what they say.

## Layout

| Path | Purpose |
| --- | --- |
| `src/lib/readiness/engine.ts` | Pure scoring and prediction. All tunable constants are in `MODEL`. |
| `src/lib/plan/generator.ts` | Training plan generation. |
| `src/lib/ingest/` | Pluggable event sources. `seed-source.ts` is curated data; `jsonld-source.ts` is a disabled-by-default spike that reads schema.org data from organiser pages. Higher priority sources are never overwritten by lower ones. |
| `src/lib/strava/client.ts` | OAuth, token refresh, sync. Tokens are encrypted at rest. |
| `src/lib/data.ts` | Queries and the suggestion ranking. |
| `src/app/` | Next.js routes and server actions. |

## Things to know

- **Seed data is not shippable as is.** It was compiled from search results rather than organiser pages, many 2027 dates are estimates, and several routes lack climbing figures (the engine then assumes 12 m per km and says so). Each record's `notes` field lists what is unverified.
- **The model is rule based and untuned.** Constants are sensible starting points, not fitted to outcomes.
- **Strava API terms** shape the design: a rider only ever sees their own data, nothing is used for model training, and data is deleted on deauthorisation. A new Strava app is limited to one athlete ("Single Player Mode"); a self-serve upgrade in Strava's API settings raises that to 10, and more needs Strava's review.

### Strava API allowance

Strava's limits are per application and shared by every rider: by default 100 reads every 15 minutes and 1,000 a day (200 and 2,000 after the self-serve upgrade). Every response's `X-RateLimit-*` and `X-ReadRateLimit-*` headers are stored in the one-row `strava_usage` table (`src/lib/strava/limits.ts`). Before each call the app checks what is left, keeping a small reserve, and when it is used up the fetch buttons are greyed out with the time it frees up (the next quarter hour, or midnight UTC) and a pointer to the file uploads. A 429 blocks further calls until the window resets. Sign in makes no API calls: the token reply carries the rider's name and weight. The webhook only notes new rides in `strava_tokens.waiting_ids`, so a rider whose webhook has been seen and has nothing waiting is shown as up to date without calling Strava.
- **Not built yet**: Garmin (needs an approved developer programme account), ride-day matching, grading and the permanent record, pro race calendar, GPX route profiles, native apps.

## Deploying to Vercel

1. Import the repo in Vercel (framework preset: Next.js, nothing else to change).
2. Add Postgres from the Vercel Marketplace (Neon), in the London region to match `vercel.json`. Use the pooled connection string as `DATABASE_URL`.
3. Set environment variables for Production: `SESSION_SECRET` and `TOKEN_ENCRYPTION_KEY` (each `openssl rand -base64 32`), `STRAVA_CLIENT_ID`, `STRAVA_CLIENT_SECRET`, `STRAVA_WEBHOOK_VERIFY_TOKEN` (any random string). Optionally `APP_URL` if you use a custom domain.
4. In Strava's API settings set "Authorization Callback Domain" to the production domain (no scheme, no path).
5. After the first deploy run `npm run strava:subscribe` once with the same variables, then add the returned id as `STRAVA_WEBHOOK_SUBSCRIPTION_ID` and redeploy.

Each deploy runs migrations and refreshes the seed catalogue (`scripts/vercel-build.mjs`). Keep preview deployments on their own database branch so they never migrate production.

## Atlas, rider type and year in review

- **Atlas** (`/atlas`): every outdoor ride drawn as squares on the web map grid at zoom 14, about a mile across. Colour by how often a square was ridden or by the year it was first ridden, and replay the map growing year by year. Built from Strava's summary polylines, stored in `activity_tracks`. Rides synced before this feature need one more "Import Strava history" to pick up their routes. The basemap uses OpenStreetMap's public tiles, which are fine for a prototype but need a paid tile provider before any real traffic.
- **Rider type** (`/rider`): eight traits scored 0 to 100 with fixed rules in `src/lib/profile/rider-type.ts` (thresholds in `TYPE_RULES`). Sprinting needs a power meter and a threshold power.
- **Year in review** (`/year/2026`): totals against the previous year, a calendar of riding days, monthly distance, weekly fitness, biggest days, events ridden with grades, and new squares explored.

The atlas only ever shows a rider their own rides. A map of how many riders have covered each square would need riders to opt in, and is not allowed for Strava-sourced data under their API terms without that.

## Getting rides in

All in **Settings, Your data**:

- **Fetch from Strava** fetches rides added since the last fetch, plus any older ride the webhook reported as changed. Nothing is fetched at sign in or in the background.
- **Import Strava history** fetches the last five years or everything, with routes for the atlas. If the API allowance runs out part way it keeps what it has and offers "Carry on importing" from the page it stopped at.
- **Upload a ride file** reads one GPX or FIT file in the browser (`src/lib/import/ride-file.ts`) and stores its summary and a simplified route line. Uploading the same ride again updates it; a ride already held from Strava at the same start time is not duplicated, and a later Strava fetch replaces the file copy.
- **Upload a Strava export** reads `activities.csv` from a Strava account archive in the browser and stores ride summaries (source `upload`, no routes). A later API import of the same ride replaces the uploaded copy. The column mapping in `src/lib/import/strava-csv.ts` is written from Strava's documented export layout and has not yet been run against a real archive; English-language exports only.

## Sign-ups and event prep

- **Your events**: on an event page a rider can mark a route "I have signed up" or "Target this route" (`entries.signed_up`). The Events page lists both at the top with days to go, and has a "Mine" filter.
- **Kit and travel** (`/events/<slug>/prep`): weather for event day, a packing list and travel advice.
  - Weather comes from Open-Meteo: the forecast within 15 days of the event, otherwise the same week averaged over the last five years. Lookups are cached for an hour and the page works without them. The free tier is for non-commercial use and is rate limited per IP address, which shared hosting can exhaust; a paid key is needed before launch.
  - The packing list is fixed rules in `src/lib/prep/kit.ts` (`KIT_RULES`), driven by weather, climbing, gradient, surface and predicted time.
  - Travel is estimated from straight-line distance in `src/lib/prep/travel.ts`; no routing service is called. The direction links open Google Maps with the rider's home location.

## Home location

Riders never see coordinates. Home is set after the first fetch or upload from where most rides start (`src/lib/home/detect.ts`), and can be changed in settings by searching for a town (Open-Meteo geocoding), entering a UK postcode (postcodes.io; only the outward half is kept, for example HX7), or sharing the browser's location. Coordinates are rounded to two decimals, about a kilometre.

## Zwift workouts from real rides

`/zwift` lists rides with filters and suggestions; `/zwift/<ride>` previews a workout and downloads it as a `.zwo` file. The ride's power is fetched from Strava's streams API on demand and never stored, cut into steady blocks as fractions of FTP (`src/lib/zwift/workout.ts`), and offered three ways: the hardest stretch, the whole ride squeezed to a session length, or the whole ride. Rides without a power meter use a physics estimate from speed and gradient. Zwift has no API and cannot load real routes, so this recreates the effort, not the road.

## Design tooling for Claude Code sessions

`.mcp.json` registers the 21st.dev MCP server and `.claude/settings.json` enables the `frontend-design` plugin, so sessions opened on this repository load both. A cloud session also needs `21st.dev` allowed in its environment's network settings.

## Your own events

Not every big day is a sportive in the shared calendar. A signed-in rider can add a charity ride, audax, gravel event, trail challenge or club run at `/events/new`, and it gets readiness, a training plan, kit and travel, and a place in the palmarès like any other event.

- Events carry a `kind`, and the Events page offers a kind filter once more than one kind is visible.
- A rider's own event has `owner_id` set and is private to them. `listEvents` and `getEvent` in `src/lib/data.ts` take the rider and return the shared calendar plus their own. Ingestion never touches an owned event.
- Point-to-point rides store a finish town, and the kit and travel page reminds the rider to plan the trip back.
- The form rules live in `src/lib/events/input.ts` (tested) and the database work in `src/lib/events/own.ts`. Server actions take the rider from the session and check ownership before any change.

## Ride a route (trial)

`/ride` opens a GPX or FIT file, or one of the rider's own rides, and plays it back over 3D terrain at the pace a chosen power would give.

- Files are parsed in the browser (`src/lib/sim/course.ts`, `src/lib/sim/fit.ts`) and never uploaded.
- The pace model is in `src/lib/sim/course.ts`: steady speed from power, gradient, weight, rolling and air resistance.
- The view is MapLibre GL with keyless sources: Terrarium elevation tiles on AWS Open Data, Sentinel-2 cloudless imagery from EOX (10 m, non-commercial licence) and OpenStreetMap tiles. Set `NEXT_PUBLIC_MAPTILER_KEY` to use sharper MapTiler satellite imagery instead.
- Routes without elevation (including rides from Strava, which only store an outline) take their heights from the terrain tiles, so their climbing figure is an estimate.
- `scripts/copy-map-worker.mjs` runs after install and copies MapLibre's worker into `public/`.
- Not built yet: trainer control, recording the ride, uploading it to Strava.
