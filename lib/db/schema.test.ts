import { is, SQL } from "drizzle-orm";
import { getTableConfig, IndexedColumn, PgDialect, PgTable, type PgColumn } from "drizzle-orm/pg-core";
import { expect, it } from "vitest";
import * as schema from "./schema";
import { testDatabase } from "./test-database";

// Both sides are lists of lines, one for each column and each index, in the words Postgres uses.

const asText = (part: SQL) => new PgDialect().sqlToQuery(part).sql;

function columnLine(table: string, column: PgColumn): string {
  const value: unknown = column.default;
  let startsAs = "";
  if (is(value, SQL)) startsAs = asText(value);
  else if (typeof value === "boolean" || typeof value === "number") startsAs = String(value);
  else if (value !== undefined) startsAs = `'${column.mapToDriverValue(value)}'::${column.getSQLType()}`;
  return `${table}.${column.name} ${column.getSQLType()}${column.notNull ? " not null" : ""}${startsAs && ` default ${startsAs}`}`;
}

function indexLine(table: string, name: string | undefined, unique: boolean, parts: unknown[]): string {
  const columns = parts.map((part) => {
    if (is(part, SQL)) return asText(part).replace(`"${table}".`, "");
    const { name, indexConfig } = part as Partial<IndexedColumn>;
    return `${name}${indexConfig?.order === "desc" ? " DESC" : ""}`;
  });
  return `CREATE ${unique ? "UNIQUE " : ""}INDEX ${name} ON public.${table} USING btree (${columns.join(", ")})`;
}

/** The lines for one table in schema.ts. */
function linesFor(table: PgTable): string[] {
  const { name, columns, indexes, primaryKeys, uniqueConstraints } = getTableConfig(table);
  return [
    ...columns.map((column) => columnLine(name, column)),
    ...columns.filter((column) => column.primary).map((column) => indexLine(name, `${name}_pkey`, true, [column])),
    ...columns.filter((column) => column.isUnique).map((column) => indexLine(name, column.uniqueName, true, [column])),
    ...primaryKeys.map((key) => indexLine(name, key.getName(), true, key.columns)),
    ...uniqueConstraints.map((key) => indexLine(name, key.name, true, key.columns)),
    ...indexes.map(({ config }) => indexLine(name, config.name, config.unique, config.columns)),
  ];
}

it("schema.ts has the columns, types, defaults and indexes that the migrations make", async () => {
  const { rows } = await (await testDatabase()).$client.query<{ line: string }>(`
    select concat(attrelid::regclass, '.', attname, ' ', format_type(atttypid, atttypmod),
      case when attnotnull then ' not null' end, ' default ' || pg_get_expr(adbin, adrelid)) as line
    from pg_class join pg_attribute on attrelid = pg_class.oid left join pg_attrdef on adrelid = attrelid and adnum = attnum
    where relnamespace = 'public'::regnamespace and relkind = 'r' and attnum > 0 and not attisdropped
      and relname <> 'goose_db_version'
    union all select indexdef from pg_indexes where schemaname = 'public' and tablename <> 'goose_db_version'`);

  // When this fails, a migration changed the tables. Make schema.ts say the same: the "-" lines are what the database has.
  const lines = Object.values(schema).filter((table) => is(table, PgTable)).flatMap(linesFor);
  const plain = (line: string) => line.replaceAll('"', "");
  expect(lines.map(plain).sort()).toEqual(rows.map(({ line }) => plain(line)).sort());
});
