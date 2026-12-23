import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { answerWith, check, refuse, sentBody, tooMany } from "./answers";

const test = vi.hoisted(() => ({ configured: true }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  databaseConfigured: () => test.configured,
}));

afterEach(() => {
  test.configured = true;
  vi.restoreAllMocks();
});

const schema = z.strictObject({
  name: z.string().min(1, "Add a name."),
  age: z.number().int().optional(),
});

describe("check", () => {
  it("gives the checked value", () => {
    expect(check(schema, { name: "Tess" })).toEqual({ name: "Tess" });
  });

  it("answers a broken rule with the line written for it", async () => {
    const refused = check(schema, { name: "" });
    expect(refused).toBeInstanceOf(Response);
    expect((refused as Response).status).toBe(400);
    expect(await (refused as Response).json()).toEqual({ error: "Add a name." });
  });

  it.each([null, "text", {}, { name: 7 }, { name: "Tess", age: 1.5 }, { name: "Tess", extra: true }])(
    "answers %j with the plain line, never with Zod's words",
    async (sent) => {
      const refused = check(schema, sent) as Response;
      expect(refused.status).toBe(400);
      expect(await refused.json()).toEqual({ error: "Check what you sent." });
    },
  );
});

describe("sentBody", () => {
  it("reads JSON, and gives null for anything else", async () => {
    const request = (body: string) => new Request("http://localhost/", { method: "POST", body });
    expect(await sentBody(request('{"name":"Tess"}'))).toEqual({ name: "Tess" });
    expect(await sentBody(request("{not json"))).toBeNull();
  });
});

describe("answerWith", () => {
  it("gives the answer the work built, whatever its status", async () => {
    const answer = await answerWith("No database here.", async () => refuse(404, "That wasn’t found."));
    expect(answer.status).toBe(404);
    expect(await answer.json()).toEqual({ error: "That wasn’t found." });
  });

  it("never starts the work on a copy with no database", async () => {
    test.configured = false;
    const work = vi.fn(async () => Response.json({}));
    const answer = await answerWith("No database here.", work);
    expect(answer.status).toBe(503);
    expect(await answer.json()).toEqual({ error: "No database here." });
    expect(work).not.toHaveBeenCalled();
  });

  it("answers a failed database with one line, and keeps the reason for the server's log", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const answer = await answerWith("No database here.", async () => {
      throw new Error("connect ECONNREFUSED 10.0.0.7");
    });
    expect(answer.status).toBe(503);
    expect(await answer.text()).toBe('{"error":"The site didn’t answer. Nothing was changed. Try again."}');
    expect(log).toHaveBeenCalledTimes(1);
  });
});

describe("tooMany", () => {
  it("is a 429 in the shape of every refusal, that says when to try again in the header and in words", async () => {
    const answer = tooMany(90);
    expect(answer.status).toBe(429);
    expect(answer.headers.get("Retry-After")).toBe("90");
    expect(await answer.json()).toEqual({ error: "That’s too many in a short time. Try again in 2 minutes." });
  });

  it("never says to try again in no time at all", async () => {
    const answer = tooMany(0);
    expect(answer.headers.get("Retry-After")).toBe("1");
    expect(await answer.json()).toEqual({ error: "That’s too many in a short time. Try again in 1 second." });
  });
});
