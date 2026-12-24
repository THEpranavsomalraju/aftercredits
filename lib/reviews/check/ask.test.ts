import Anthropic from "@anthropic-ai/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REVIEW_CHECK_EFFORT, REVIEW_CHECK_MAX_TOKENS, REVIEW_CHECK_MODEL } from "@/lib/config";
import { askModel, reviewCheckConfigured, type ModelClient } from "./ask";
import { REVIEW_CHECK_SYSTEM } from "./prompt";

// The model is never called here. A stand-in answers as the API would.

const REVIEW = { text: "The diner scene gave me chills.", filmTitle: "Heat", filmYear: 1995 };
const no = { quote: "", present: false };
const ANSWER = { film: { quote: "The diner scene", present: true }, reaction: { quote: "gave me chills", present: true }, specific: { quote: "The diner scene", present: true }, not_watched: no };

/** A message as the API gives it back. */
const message = (more: Record<string, unknown> = {}) =>
  ({
    id: "msg_1",
    type: "message",
    role: "assistant",
    model: REVIEW_CHECK_MODEL,
    content: [{ type: "text", text: JSON.stringify(ANSWER) }],
    stop_reason: "end_turn",
    usage: { input_tokens: 1700, output_tokens: 90 },
    ...more,
  }) as unknown as Anthropic.Message;

const create = vi.fn();
const model = { messages: { create } } as unknown as ModelClient;

beforeEach(() => {
  create.mockReset().mockResolvedValue(message());
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("what is sent", () => {
  it("is one request with the fixed instructions, the model and the settings from the config", async () => {
    await askModel(REVIEW, model);
    expect(create).toHaveBeenCalledTimes(1);
    const [sent] = create.mock.calls[0];
    expect(sent.model).toBe(REVIEW_CHECK_MODEL);
    expect(sent.max_tokens).toBe(REVIEW_CHECK_MAX_TOKENS);
    expect(sent.system).toBe(REVIEW_CHECK_SYSTEM);
    expect(sent.output_config.effort).toBe(REVIEW_CHECK_EFFORT);
    expect(sent.output_config.format.type).toBe("json_schema");
    expect(Object.keys(sent.output_config.format.schema.properties)).toEqual(["film", "reaction", "specific", "not_watched"]);
  });

  it("is one message from the user, holding the film and the words and nothing about who wrote them", async () => {
    await askModel(REVIEW, model);
    const [sent] = create.mock.calls[0];
    expect(sent.messages).toHaveLength(1);
    expect(sent.messages[0].role).toBe("user");
    const mark = /<review_text_([0-9a-f]{12})>/.exec(sent.messages[0].content)?.[1];
    expect(sent.messages[0].content).toBe(
      `The text to check is between <review_text_${mark}> and </review_text_${mark}>.\n\nFilm: Heat (1995)\n\n<review_text_${mark}>\nThe diner scene gave me chills.\n</review_text_${mark}>`,
    );
  });

  it("has a new mark for each question", async () => {
    await askModel(REVIEW, model);
    await askModel(REVIEW, model);
    expect(create.mock.calls[0][0].messages[0].content).not.toBe(create.mock.calls[1][0].messages[0].content);
  });

  it("has nothing this model refuses or that would steer it: no sampling, no forced tool, no prefill, no thinking budget", async () => {
    await askModel(REVIEW, model);
    const [sent] = create.mock.calls[0];
    for (const never of ["temperature", "top_p", "top_k", "tools", "tool_choice", "thinking", "fallbacks", "stream"]) expect(sent).not.toHaveProperty(never);
    expect(sent.messages.at(-1).role).toBe("user");
  });
});

describe("what comes back", () => {
  it("is the answers and what they cost", async () => {
    expect(await askModel(REVIEW, model)).toEqual({ answered: true, answer: ANSWER, tokens: { input: 1700, output: 90 } });
  });

  it("is read from the text, past any thinking that comes first", async () => {
    create.mockResolvedValue(message({ content: [{ type: "thinking", thinking: "", signature: "s" }, { type: "text", text: JSON.stringify(ANSWER) }] }));
    expect(await askModel(REVIEW, model)).toMatchObject({ answered: true, answer: ANSWER });
  });

  it("is not checked when the model declined, and the content is never read", async () => {
    create.mockResolvedValue(message({ stop_reason: "refusal", stop_details: { type: "refusal", category: null, explanation: "" }, content: [{ type: "text", text: JSON.stringify(ANSWER) }] }));
    expect(await askModel(REVIEW, model)).toEqual({ answered: false, reason: "refusal", tokens: { input: 1700, output: 90 } });
  });

  it("is not checked when the answer ran out of room, even if what there is can be read", async () => {
    create.mockResolvedValue(message({ stop_reason: "max_tokens" }));
    expect(await askModel(REVIEW, model)).toMatchObject({ answered: false, reason: "max-tokens" });
    create.mockResolvedValue(message({ stop_reason: "max_tokens", content: [{ type: "thinking", thinking: "", signature: "s" }] }));
    expect(await askModel(REVIEW, model)).toMatchObject({ answered: false, reason: "max-tokens" });
  });

  it.each([
    ["has no text", []],
    ["is not JSON", [{ type: "text", text: "Sure! Here are the answers" }]],
    ["is JSON of another shape", [{ type: "text", text: '{"film":true}' }]],
    ["is half an answer", [{ type: "text", text: JSON.stringify(ANSWER).slice(0, 40) }]],
  ])("is not checked when the answer %s", async (_, content) => {
    create.mockResolvedValue(message({ content }));
    expect(await askModel(REVIEW, model)).toEqual({ answered: false, reason: "bad-answer", tokens: { input: 1700, output: 90 } });
  });
});

describe("a request that fails", () => {
  const headers = new Headers();
  it.each([
    ["timed out", new Anthropic.APIConnectionTimeoutError(), "timeout"],
    ["met the rate limit", new Anthropic.RateLimitError(429, undefined, "slow down", headers), "rate-limited"],
    ["had a key that was refused", new Anthropic.AuthenticationError(401, undefined, "bad key", headers), "api-error"],
    ["was not allowed", new Anthropic.PermissionDeniedError(403, undefined, "no", headers), "api-error"],
    ["was refused as invalid", new Anthropic.BadRequestError(400, undefined, "no", headers), "api-error"],
    ["met a server that is down", new Anthropic.InternalServerError(529, undefined, "overloaded", headers), "api-error"],
    ["never connected", new Anthropic.APIConnectionError({ message: "no network" }), "api-error"],
    ["broke in a way nobody expected", new TypeError("x is not a function"), "api-error"],
  ])("is not checked when it %s, and nothing is thrown", async (_, error, reason) => {
    create.mockRejectedValue(error);
    expect(await askModel(REVIEW, model)).toEqual({ answered: false, reason, tokens: null });
  });

  it("writes the kind of failure to the server's log, and never the review or the key", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "a-made-up-key");
    create.mockRejectedValue(new Anthropic.AuthenticationError(401, undefined, "invalid x-api-key a-made-up-key", headers));
    await askModel(REVIEW, model);
    const logged = JSON.stringify(vi.mocked(console.error).mock.calls);
    expect(logged).toContain("401");
    expect(logged).not.toContain("a-made-up-key");
    expect(logged).not.toContain("diner scene");
  });
});

describe("whether the check is on", () => {
  it("is off without a key, and on with one", () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    expect(reviewCheckConfigured()).toBe(false);
    vi.stubEnv("ANTHROPIC_API_KEY", "a-made-up-key");
    expect(reviewCheckConfigured()).toBe(true);
  });
});
