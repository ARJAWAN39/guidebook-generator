import { closeDatabase, ensureSchema } from "../lib/scans/db";

async function run() {
  await ensureSchema();
  await closeDatabase();
  process.stdout.write("Scan database schema is ready.\n");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
