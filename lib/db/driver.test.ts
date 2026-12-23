import { connect, createServer, type AddressInfo, type Server, type Socket } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DATABASE_RECONNECT_SECONDS } from "@/lib/config";
import { openProfile, saveProfile } from "@/lib/profile/saved";
import { getDatabase, isAlreadyTaken } from "./index";
import { profiles } from "./schema";

// The other tests use a small Postgres inside Node, through another driver. These use the driver the live site uses,
// because the errors it gives and the way it reconnects are its own. "npm run db:test" starts a full, temporary
// Postgres for them and sets TEST_DATABASE_URL. Without it, as in "npm run check", they are skipped.
const address = process.env.TEST_DATABASE_URL;

const mara = { username: "mara", displayName: "Mara", about: "", link: "https://mara.example/", pronouns: "she / her", showCounts: false };

describe.skipIf(!address)("the driver the live site uses", () => {
  // Stands between the driver and Postgres, so a test can cut the connection and bring it back.
  let door: Server;
  let port = 0;
  const open = new Set<Socket>();
  const openDoor = () => new Promise<void>((resolve) => door.listen(port, "127.0.0.1", resolve));

  beforeAll(async () => {
    const url = new URL(address!);
    const postgresPort = Number(url.port);
    door = createServer((from) => {
      const to = connect(postgresPort, "127.0.0.1");
      from.pipe(to).pipe(from);
      for (const socket of [from, to]) {
        open.add(socket);
        socket.on("error", () => {}).on("close", () => (from.destroy(), to.destroy()));
      }
    });
    await openDoor();
    port = (door.address() as AddressInfo).port;
    url.port = String(port);
    vi.stubEnv("DATABASE_URL", url.href);
  });

  afterAll(async () => {
    await getDatabase().$client.end();
    door.close();
  });

  /** A new account, as Supabase makes it when a person signs up. */
  async function person(): Promise<string> {
    const [{ id }] = await getDatabase().$client`insert into auth.users (id) values (gen_random_uuid()) returning id`;
    return id;
  }

  it("saves a profile, and says a username is taken when the unique index refuses it", async () => {
    const id = await person();
    expect(await saveProfile(id, mara)).toEqual(mara);
    expect(await openProfile(id)).toEqual(mara);
    expect(await saveProfile(await person(), mara)).toBe("taken");
  });

  it("lets one of many people who send one name at the same moment have it", async () => {
    const people = await Promise.all(Array.from({ length: 12 }, person));
    const outcomes = await Promise.all(people.map((id) => saveProfile(id, { ...mara, username: "reel" })));
    expect(outcomes.filter((outcome) => outcome !== "taken")).toHaveLength(1);
  });

  it("does not call another refusal a taken username", async () => {
    const insert = getDatabase().insert(profiles).values({ id: await person(), username: "Not Allowed" });
    const refused = await insert.catch((error: unknown) => error);
    expect(refused).toMatchObject({ cause: { code: "23514", constraint_name: "profiles_username_allowed" } });
    expect(isAlreadyTaken(refused, "profiles_username_key")).toBe(false);
  });

  it("works again right after the database comes back", { timeout: 30_000 }, async () => {
    const id = await person();
    const answered = () => openProfile(id).then(() => true, () => false);
    door.close();
    for (const socket of open) socket.destroy();
    // Long enough for the driver's own growing wait to pass several seconds.
    const outageEnds = Date.now() + 6000;
    while (Date.now() < outageEnds) expect(await answered()).toBe(false);

    await openDoor();
    const back = Date.now();
    while (!(await answered()));
    // One wait, and half a second for a slow machine to connect.
    expect(Date.now() - back).toBeLessThan(DATABASE_RECONNECT_SECONDS * 1000 + 500);
  });
});
