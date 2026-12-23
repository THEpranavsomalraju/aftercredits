import { createServer, connect, type AddressInfo, type Server, type Socket } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DATABASE_RECONNECT_SECONDS } from "@/lib/config";
import type { ProfileDetails } from "@/lib/profile/details";

// The other tests use a small Postgres inside Node, through another driver. These use the driver the live site uses,
// against a full Postgres, because the errors it gives and the way it reconnects are its own.
//
// "npm run db:test" starts that Postgres and sets TEST_DATABASE_URL. Without it, as in "npm run check", they are skipped.
const address = process.env.TEST_DATABASE_URL;

const profile = (username: string): ProfileDetails => ({
  username,
  displayName: "Made Up",
  about: "",
  link: "",
  pronouns: "",
  showCounts: true,
});

describe.skipIf(!address)("the driver the live site uses", () => {
  // Stands between the driver and Postgres, so a test can cut the connection and bring it back.
  let door: Server;
  const open = new Set<Socket>();
  let port = 0;

  const openDoor = () => new Promise<void>((resolve) => door.listen(port, "127.0.0.1", resolve));
  function closeDoor() {
    const closed = new Promise((resolve) => door.close(resolve));
    for (const socket of open) socket.destroy();
    return closed;
  }

  let saved: typeof import("@/lib/profile/saved");
  let database: typeof import("./index");
  let profiles: typeof import("./schema").profiles;

  beforeAll(async () => {
    const real = new URL(address!);
    // These tests write to the database, so they only ever run on a temporary one on this machine.
    if (real.hostname !== "127.0.0.1") throw new Error("TEST_DATABASE_URL must be on this machine.");

    const realPort = Number(real.port);
    door = createServer((from) => {
      const to = connect(realPort, "127.0.0.1");
      for (const [socket, other] of [[from, to], [to, from]]) {
        open.add(socket);
        socket.pipe(other);
        socket.on("error", () => other.destroy()).on("close", () => (open.delete(socket), other.destroy()));
      }
    });
    await openDoor();
    port = (door.address() as AddressInfo).port;

    real.port = String(port);
    vi.stubEnv("DATABASE_URL", real.href);
    database = await import("./index");
    saved = await import("@/lib/profile/saved");
    ({ profiles } = await import("./schema"));
  });

  afterAll(async () => {
    await database.getDatabase().$client.end();
    await closeDoor();
    vi.unstubAllEnvs();
  });

  /** A new account, as Supabase makes it when a person signs up. */
  async function person(): Promise<string> {
    const [{ id }] = await database.getDatabase().$client`insert into auth.users (id) values (gen_random_uuid()) returning id`;
    return id;
  }

  it("saves a profile and gives back the row", async () => {
    const id = await person();
    const extras = { link: "https://mara.example/", pronouns: "she / her", showCounts: false };
    expect(await saved.saveProfile(id, { ...profile("mara"), ...extras })).toEqual({ ...profile("mara"), ...extras });
    expect(await saved.openProfile(id)).toEqual({ ...profile("mara"), ...extras });
  });

  it("says a username is taken when the unique index refuses it", async () => {
    await saved.saveProfile(await person(), profile("grainy"));
    const other = await person();
    expect(await saved.saveProfile(other, profile("grainy"))).toBe("taken");
    expect(await saved.openProfile(other)).toBeNull();
  });

  it("lets one of many people who send one name at the same moment have it", async () => {
    const people = await Promise.all(Array.from({ length: 12 }, person));
    const outcomes = await Promise.all(people.map((id) => saved.saveProfile(id, profile("reel"))));
    expect(outcomes.filter((outcome) => outcome !== "taken")).toHaveLength(1);
  });

  it("does not call another refusal a taken username", async () => {
    const refused = await database
      .getDatabase()
      .insert(profiles)
      .values({ id: await person(), username: "Not Allowed" })
      .catch((error: unknown) => error);
    expect(refused).toMatchObject({ cause: { code: "23514", constraint_name: "profiles_username_allowed" } });
    expect(database.isAlreadyTaken(refused, "profiles_username_key")).toBe(false);
  });

  it("works again right after the database comes back", { timeout: 30_000 }, async () => {
    const id = await person();
    await closeDoor();
    // Long enough, with enough tries, for the driver's own growing wait to pass several seconds.
    const outageEnds = Date.now() + 6000;
    let failures = 0;
    while (Date.now() < outageEnds) {
      await saved.openProfile(id).catch(() => failures++);
    }
    expect(failures).toBeGreaterThan(5);

    await openDoor();
    const back = Date.now();
    while (true) {
      const answered = await saved.openProfile(id).then(() => true, () => false);
      if (answered) break;
    }
    // One wait, and half a second for a slow machine to connect.
    expect(Date.now() - back).toBeLessThan(DATABASE_RECONNECT_SECONDS * 1000 + 500);
  });
});
