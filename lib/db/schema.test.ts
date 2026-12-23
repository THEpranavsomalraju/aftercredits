import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import * as schema from "./schema";
import { testDatabase } from "./test-database";

const tables = Object.values(schema).filter((value) => value instanceof PgTable);

describe("the table types", () => {
  // When this fails, a migration changed the tables: run "npm run db:types".
  it("match the tables the migrations make", async () => {
    const database = await testDatabase();
    const { rows } = await database.$client.query<{ column: string }>(
      `select table_name || '.' || column_name || ' ' || is_nullable as column from information_schema.columns
       where table_schema = 'public' and table_name <> 'goose_db_version'`,
    );
    const typed = tables.map(getTableConfig).flatMap(({ name, columns }) =>
      columns.map((column) => `${name}.${column.name} ${column.notNull ? "NO" : "YES"}`),
    );
    expect(typed.sort()).toEqual(rows.map((row) => row.column).sort());
  });
});
