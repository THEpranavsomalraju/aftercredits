import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { addAccount, addFilm, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { listOfPerson } from "./public";

// One of a person's lists at /@username/lists/<id>, against a real Postgres with our real migrations in it.
// Tess reads Mara's lists. Theo is a third person.

const test = vi.hoisted(() => ({}) as { database: TestDatabase });
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  getDatabase: () => test.database,
  databaseConfigured: () => true,
}));

const TESS = "11111111-1111-4111-8111-111111111111";
const MARA = "22222222-2222-4222-8222-222222222222";
const THEO = "33333333-3333-4333-8333-333333333333";

let database: TestDatabase;
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) => (await database.$client.query<Row>(query, values)).rows;
let film: string;

async function addList(owner: string, name: string, onlyMe: boolean): Promise<string> {
  const [{ id }] = await sql<{ id: string }>("insert into lists (user_id, name, description, ranked, only_me) values ($1, $2, 'About it.', true, $3) returning id", [owner, name, onlyMe]);
  await sql("insert into list_films (list_id, film_id, position, note) values ($1, $2, 0, 'A note beside it.')", [id, film]);
  return id;
}

beforeAll(async () => {
  database = await testDatabase();
  test.database = database;
  for (const person of [TESS, MARA, THEO]) await addAccount(database, person);
  film = await addFilm(database, 970001, { title: "Quarry Light", year: 1979 });
});

beforeEach(async () => {
  await sql("delete from lists");
  await sql("delete from blocks");
  await sql("delete from profiles");
  await sql("insert into profiles (id, username, display_name) values ($1, 'tess', 'Tess'), ($2, 'mara_k', 'Mara K'), ($3, 'theo', 'Theo')", [TESS, MARA, THEO]);
});

describe("one of a person's lists, for someone else", () => {
  it("gives a public list with its name, description, films in order and their notes, and no account id", async () => {
    const id = await addList(MARA, "Ferries, in order of dread", false);
    const list = await listOfPerson("mara_k", id, TESS);
    expect(list).toMatchObject({
      id,
      name: "Ferries, in order of dread",
      description: "About it.",
      ranked: true,
      yours: false,
      by: { username: "mara_k", displayName: "Mara K" },
      entries: [{ film: { filmId: "tmdb-970001", title: "Quarry Light", year: 1979 }, note: "A note beside it." }],
    });
    const text = JSON.stringify(list);
    for (const person of [TESS, MARA, THEO]) expect(text).not.toContain(person);
    expect(text).not.toMatch(/only_?me/i);
    // The username in the address is read whatever its capitals.
    expect(await listOfPerson("MARA_K", id, TESS)).toEqual(list);
  });

  it("gives nothing for a private list, an id no list has, text that is no id, and a list under the wrong person's name", async () => {
    const open = await addList(MARA, "Open", false);
    const closed = await addList(MARA, "Only I see this list", true);
    const theos = await addList(THEO, "Theo's", false);
    expect(await listOfPerson("mara_k", closed, TESS)).toBeNull();
    expect(await listOfPerson("mara_k", "00000000-0000-4000-8000-000000000000", TESS)).toBeNull();
    for (const text of ["nonsense", "", "1; drop table lists", `${open}x`]) expect(await listOfPerson("mara_k", text, TESS), text).toBeNull();
    // Theo's public list is not Mara's, and Mara's is not Theo's.
    expect(await listOfPerson("mara_k", theos, TESS)).toBeNull();
    expect(await listOfPerson("theo", open, TESS)).toBeNull();
    expect(await listOfPerson("nobody_has_this", open, TESS)).toBeNull();
    // A person's own list is not read this way, public or not.
    expect(await listOfPerson("mara_k", open, MARA)).toBeNull();
    expect(await listOfPerson("mara_k", closed, MARA)).toBeNull();
  });

  it("gives nothing across a block in either direction, and takes a list back the moment it is made private", async () => {
    const id = await addList(MARA, "Open", false);
    for (const [blocker, blocked] of [[TESS, MARA], [MARA, TESS]]) {
      await sql("delete from blocks");
      await sql("insert into blocks (blocker_id, blocked_id) values ($1, $2)", [blocker, blocked]);
      expect(await listOfPerson("mara_k", id, TESS)).toBeNull();
      // A third person is not kept out by it.
      expect(await listOfPerson("mara_k", id, THEO)).not.toBeNull();
    }
    await sql("delete from blocks");
    expect(await listOfPerson("mara_k", id, TESS)).not.toBeNull();
    await sql("update lists set only_me = true where id = $1", [id]);
    expect(await listOfPerson("mara_k", id, TESS)).toBeNull();
  });
});
