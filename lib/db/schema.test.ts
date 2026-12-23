import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { schemaFile, tableTypes } from "@/db/table-types.mjs";

// Makes the types again from the migrations and compares the whole file, so a changed type, default, index or check
// is noticed as well as a new column. When this fails, a migration changed the tables: run "npm run db:types".
it("the table types match the migrations", { timeout: 60_000 }, async () => {
  expect(await tableTypes()).toBe(await readFile(schemaFile, "utf8"));
});
