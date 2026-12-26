import sharp from "sharp";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PROFILE_PICTURE_CACHE_SECONDS, PROFILE_PICTURE_MAX_BYTES, PROFILE_PICTURE_MAX_SIDE_PX, PROFILE_PICTURE_PX } from "@/lib/config";
import { addAccount, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { countAgain } from "@/lib/limits";
import { fillLimit } from "@/lib/limits/test-limits";
import { PICTURE_FIELD, pictureAnswerSchema } from "@/lib/profile/picture-wire";
import { GET as myProfile } from "../route";
import { DELETE, GET, PUT } from "./route";

// A person's own profile picture: GET, PUT and DELETE /me/profile/picture. Against a real Postgres with our real
// migrations in it. Only the sign-in is made up. Every picture is made here, from plain colours: none is of anybody.

const test = vi.hoisted(() => ({ configured: true, signedInAs: null as string | null, address: "203.0.113.7" }) as {
  database: TestDatabase | null;
  configured: boolean;
  signedInAs: string | null;
  address: string;
});

vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  databaseConfigured: () => test.configured,
  getDatabase: () => {
    if (!test.database) throw new Error("connect ECONNREFUSED 10.0.0.7:5432");
    return test.database;
  },
}));
// The admin route waits for a real request before it does anything. A test has none.
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-real-ip": test.address }) }));
vi.mock("@/lib/supabase/env", () => ({ supabaseConfigured: true }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    const user = test.signedInAs && { id: test.signedInAs };
    const claims = test.signedInAs && { sub: test.signedInAs };
    return { auth: { getUser: async () => ({ data: { user }, error: null }), getClaims: async () => ({ data: claims ? { claims } : null, error: null }) } };
  },
}));

const TESS = "11111111-1111-4111-8111-111111111111";
const MARA = "22222222-2222-4222-8222-222222222222";

const ROUTE = "http://localhost/api/v1/me/profile/picture";
const NOT_A_PICTURE = { error: "That file isn’t a JPEG, PNG or WebP picture. Choose another." };
const TOO_BIG = { error: "That picture is over 2 MB. Choose a smaller one." };
const CHECK = { error: "Check what you sent." };

let database: TestDatabase;
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) =>
  (await database.$client.query<Row>(query, values)).rows;

const plain = (width: number, height: number, background = { r: 200, g: 30, b: 30 }) => sharp({ create: { width, height, channels: 3, background } });
let red: Buffer;
let green: Buffer;

/** A form as the page sends it: one file under the picture's name. What the file says it is, is up to the test. */
function formWith(file: Uint8Array | string, type = "image/png", name = "picture.png"): FormData {
  const form = new FormData();
  form.set(PICTURE_FIELD, typeof file === "string" ? file : new File([new Uint8Array(file)], name, { type }));
  return form;
}

const put = (body: FormData | string, headers: Record<string, string> = {}) => PUT(new Request(ROUTE, { method: "PUT", body, headers }));
const save = (file: Uint8Array, type?: string, name?: string) => put(formWith(file, type, name));
const read = (more = "") => GET(new Request(`${ROUTE}${more}`));
const kept = () => sql<{ person_id: string; version: string; image: Uint8Array }>("select person_id, version, image from profile_pictures order by person_id");

/** The version a save or a removal answered with. */
async function answered(response: Response, status = 200): Promise<string | null> {
  expect(response.status).toBe(status);
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  return pictureAnswerSchema.parse(await response.json()).picture;
}

beforeAll(async () => {
  database = await testDatabase();
  for (const person of [TESS, MARA]) await addAccount(database, person);
  red = await plain(300, 300).png().toBuffer();
  green = await plain(300, 300, { r: 30, g: 200, b: 30 }).jpeg().toBuffer();
});

beforeEach(async () => {
  Object.assign(test, { database, configured: true, signedInAs: TESS });
  await sql("delete from profiles");
  await sql("insert into profiles (id, username, display_name) values ($1, 'tess_marlow', 'Tess Marlow'), ($2, 'mara_l', 'Mara Lindqvist')", [TESS, MARA]);
  await sql("delete from rate_limits");
  countAgain();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a person's own picture", () => {
  it("refuses a person who is not signed in, whatever they send, and saves nothing", async () => {
    test.signedInAs = null;
    for (const response of [await read(), await save(red), await DELETE()]) {
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "Sign in first." });
    }
    expect(await kept()).toEqual([]);
  });

  it("saves the picture the server made, not the file that was sent, and answers with what was saved", async () => {
    const version = await answered(await save(red));
    const [row] = await kept();
    expect(row).toMatchObject({ person_id: TESS, version });
    expect(Buffer.from(row.image).equals(red)).toBe(false);
    const { format, width, height } = await sharp(Buffer.from(row.image)).metadata();
    expect({ format, width, height }).toEqual({ format: "webp", width: PROFILE_PICTURE_PX, height: PROFILE_PICTURE_PX });
  });

  it("takes a JPEG, a PNG and a WebP by what the bytes are, whatever the file says it is", async () => {
    const webp = await plain(64, 64).webp().toBuffer();
    expect(await answered(await save(green, "image/png", "really-a-jpeg.png"))).not.toBeNull();
    expect(await answered(await save(webp, "text/plain", "notes.txt"))).not.toBeNull();
    expect(await answered(await save(red, "", "picture"))).not.toBeNull();
    expect(await kept()).toHaveLength(1);
  });

  it("replaces the picture on a second save, and the profile names the new one", async () => {
    const first = await answered(await save(red));
    const second = await answered(await save(green));
    expect(second).not.toBe(first);
    expect((await kept()).map((row) => row.version)).toEqual([second]);
    expect(await (await myProfile()).json()).toMatchObject({ keptIn: "account", profile: { username: "tess_marlow" }, picture: second });
  });

  it("gives the picture back as a WebP file the browser may keep while its address names it", async () => {
    const version = await answered(await save(red));
    const named = await read(`?v=${version}`);
    expect(named.status).toBe(200);
    expect(named.headers.get("Content-Type")).toBe("image/webp");
    expect(named.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(named.headers.get("Cache-Control")).toBe(`private, max-age=${PROFILE_PICTURE_CACHE_SECONDS}, immutable`);
    const [row] = await kept();
    expect(Buffer.from(await named.arrayBuffer()).equals(Buffer.from(row.image))).toBe(true);
    // An address that names another picture, or none, is still answered, and not kept.
    for (const more of ["", "?v=0000000000000000"]) expect((await read(more)).headers.get("Cache-Control")).toBe("private, no-store");
  });

  it("answers a person with no picture with a 404", async () => {
    const response = await read();
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "That picture wasn’t found." });
    expect(await (await myProfile()).json()).toMatchObject({ picture: null });
  });

  it("removes the picture, and removing none answers the same", async () => {
    await answered(await save(red));
    expect(await answered(await DELETE())).toBeNull();
    expect(await kept()).toEqual([]);
    expect(await answered(await DELETE())).toBeNull();
    expect((await read()).status).toBe(404);
  });

  it("only ever touches the picture of the person who is signed in", async () => {
    const tess = await answered(await save(red));
    test.signedInAs = MARA;
    // Mara has none, and nothing she can send names Tess: no address, field or header says whose picture it is.
    expect((await read(`?v=${tess}`)).status).toBe(404);
    expect(await answered(await DELETE())).toBeNull();
    expect(await answered(await PUT(new Request(`${ROUTE}?person=${TESS}`, { method: "PUT", body: formWith(green), headers: { "X-Signed-In-As": TESS } })))).not.toBe(tess);
    const rows = await kept();
    expect(rows.map((row) => row.person_id)).toEqual([TESS, MARA]);
    expect(rows[0].version).toBe(tess);
    await DELETE();
    expect((await kept()).map((row) => row.person_id)).toEqual([TESS]);
  });

  it("saves a picture for a new person who has no profile row yet, before they choose a username", async () => {
    await sql("delete from profiles where id = $1", [TESS]);
    const version = await answered(await save(red));
    expect(await sql("select username from profiles where id = $1", [TESS])).toEqual([{ username: null }]);
    expect(await (await myProfile()).json()).toEqual({ keptIn: "account", profile: null, picture: version });
    expect((await read(`?v=${version}`)).status).toBe(200);
  });

  it("refuses a file that is not a picture, and keeps the picture the person had", async () => {
    const before = await answered(await save(red));
    const refused: Record<string, Uint8Array> = {
      "text called picture.png": new TextEncoder().encode("Not a picture at all."),
      "a GIF": await plain(8, 8).gif().toBuffer(),
      "an SVG with a script in it": new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
      "half a PNG": red.subarray(0, 60),
      "an empty file": new Uint8Array(),
    };
    for (const [what, file] of Object.entries(refused)) {
      const response = await save(file, "image/png", "picture.png");
      expect(response.status, what).toBe(400);
      expect(await response.json(), what).toEqual(NOT_A_PICTURE);
    }
    expect((await kept()).map((row) => row.version)).toEqual([before]);
  });

  it("refuses a file with too many bytes, by what it says before reading and by what it holds after", async () => {
    const tooBig = new Uint8Array(PROFILE_PICTURE_MAX_BYTES + 1);
    tooBig.set(red);
    const held = await save(tooBig);
    expect(held.status).toBe(400);
    expect(await held.json()).toEqual(TOO_BIG);

    // A body that says it is far too long is refused without being read at all.
    const body = { formData: vi.fn(), headers: new Headers({ "Content-Length": String(PROFILE_PICTURE_MAX_BYTES * 2) }) };
    const said = await PUT(body as unknown as Request);
    expect(said.status).toBe(400);
    expect(await said.json()).toEqual(TOO_BIG);
    expect(body.formData).not.toHaveBeenCalled();
    expect(await kept()).toEqual([]);
  });

  it("refuses a picture with too many pixels along a side", async () => {
    const response = await save(await plain(PROFILE_PICTURE_MAX_SIDE_PX + 1, 16).png().toBuffer());
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "That picture is over 4,096 pixels on a side. Choose a smaller one." });
    expect(await kept()).toEqual([]);
  });

  it("refuses anything that is not a form with the one file in it", async () => {
    const twoFiles = formWith(red);
    twoFiles.append(PICTURE_FIELD, new File([new Uint8Array(green)], "second.jpg"));
    const withMore = formWith(red);
    withMore.set("person", MARA);
    const sent: Record<string, [FormData | string, Record<string, string>, unknown]> = {
      "JSON": [JSON.stringify({ picture: "data:image/png;base64,AAAA" }), { "Content-Type": "application/json" }, CHECK],
      "nothing": ["", {}, CHECK],
      "a form with no file": [new FormData(), {}, NOT_A_PICTURE],
      "a form with text where the file belongs": [formWith("https://example.com/somebody.jpg"), {}, NOT_A_PICTURE],
      "a form with two files": [twoFiles, {}, CHECK],
      "a form with another field": [withMore, {}, CHECK],
    };
    for (const [what, [body, headers, line]] of Object.entries(sent)) {
      const response = await put(body, headers);
      expect(response.status, what).toBe(400);
      expect(await response.json(), what).toEqual(line);
    }
    expect(await kept()).toEqual([]);
  });

  it("stops a person who saves or removes too often, and says when to try again", async () => {
    await fillLimit(database, "picture-write", TESS);
    for (const response of [await save(red), await DELETE()]) {
      expect(response.status).toBe(429);
      expect(response.headers.get("Retry-After")).toMatch(/^\d+$/);
    }
    expect(await kept()).toEqual([]);
    // Mara's count is her own.
    test.signedInAs = MARA;
    expect((await save(red)).status).toBe(200);
  });

  it("says so on a copy of the site with no database, and when the database does not answer", async () => {
    test.configured = false;
    const none = await save(red);
    expect(none.status).toBe(503);
    expect(await none.json()).toEqual({ error: "Pictures can’t be saved on this copy yet." });

    Object.assign(test, { configured: true, database: null });
    vi.spyOn(console, "error").mockImplementation(() => {});
    for (const response of [await save(red), await read(), await DELETE()]) {
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "The site didn’t answer. Nothing was changed. Try again." });
    }
  });
});
