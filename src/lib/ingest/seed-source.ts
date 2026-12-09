import { readFile } from "node:fs/promises";
import path from "node:path";
import type { EventSource } from "./types";

/** Hand-curated flagship events. The highest priority source: curated facts always win. */
export const seedSource: EventSource = {
  id: "seed",
  priority: 100,
  async fetch() {
    const file = path.join(process.cwd(), "src/data/events.seed.json");
    return JSON.parse(await readFile(file, "utf8")) as unknown[];
  },
};
