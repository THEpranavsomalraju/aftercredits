import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { temporaryDatabase } from "./temporary.mjs";

// Writes lib/db/schema.ts, the TypeScript types of our tables. Start it with "npm run db:types".
//
// It runs the migrations on a temporary database and lets drizzle-kit read the tables back from there, so it
// never needs DATABASE_URL. drizzle-kit also writes migration files of its own. We do not want those, because
// the SQL in db/migrations is the only place tables are described, so they go in a temporary folder and are deleted.

const schemaFile = fileURLToPath(new URL("../lib/db/schema.ts", import.meta.url));

// The accounts table is Supabase's, not ours, so drizzle-kit names it without writing it. Drizzle has it ready made.
const header = `// Written by "npm run db:types" from the SQL in db/migrations. Do not edit it by hand: run that again after a migration.
import { authUsers as users } from "drizzle-orm/supabase"
`;

const folder = await mkdtemp(join(tmpdir(), "halation-types-"));
try {
  const data = join(folder, "data");
  const database = await temporaryDatabase(data);
  await database.close();

  const out = join(folder, "out");
  const { stdout } = await promisify(execFile)("npx", [
    "drizzle-kit",
    "pull",
    "--dialect=postgresql",
    "--driver=pglite",
    `--url=${data}`,
    `--out=${out}`,
    "--introspect-casing=camel",
    "--schemaFilters=public",
    // Goose's own list of finished migrations.
    "--tablesFilter=!goose_db_version",
  ]);
  const schema = await readFile(join(out, "schema.ts"), "utf8").catch(() => {
    throw new Error(`drizzle-kit wrote no types. It said:\n${stdout}`);
  });
  await writeFile(schemaFile, header + schema);
  console.log("Wrote lib/db/schema.ts");
} finally {
  await rm(folder, { recursive: true, force: true });
}
