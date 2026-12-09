// Build step for Vercel: apply migrations, refresh the curated catalogue, then build.
// Migrations are additive and idempotent. The seed upsert never overwrites higher
// priority sources, so it is safe to run on every deploy.
import { execSync } from "node:child_process";

const run = (cmd) => execSync(cmd, { stdio: "inherit" });

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set. Add a Postgres database to the Vercel project first.");
  process.exit(1);
}
run("npx drizzle-kit migrate");
run("npx tsx scripts/ingest.ts");
run("npx next build");
