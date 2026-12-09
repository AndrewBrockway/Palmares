import { ingest } from "../src/lib/ingest/run";
import { pool } from "../src/lib/db";

ingest()
  .then((reports) => {
    for (const r of reports) {
      console.log(`${r.source}: fetched ${r.fetched}, upserted ${r.upserted}, skipped ${r.skipped}, invalid ${r.invalid.length}`);
      for (const i of r.invalid) console.log(`  invalid ${i.slug}: ${i.error}`);
    }
  })
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
