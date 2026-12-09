import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as { pgPool?: Pool };

const pool =
  globalForDb.pgPool ??
  new Pool({
    connectionString:
      process.env.DATABASE_URL ?? "postgres://palmares:palmares@localhost:5432/palmares",
    // Serverless: many short-lived instances, so keep each one's pool small and let
    // the provider's pooled connection string do the real pooling.
    max: process.env.VERCEL ? 3 : 10,
    idleTimeoutMillis: 10_000,
  });
if (process.env.NODE_ENV !== "production") globalForDb.pgPool = pool;

export const db = drizzle(pool, { schema });
export { schema, pool };
