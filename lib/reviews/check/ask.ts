import "server-only";
import { randomBytes } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { REVIEW_CHECK_EFFORT, REVIEW_CHECK_MAX_TOKENS, REVIEW_CHECK_MODEL, REVIEW_CHECK_RETRIES, REVIEW_CHECK_TIMEOUT_MS } from "@/lib/config";
import { REVIEW_CHECK_SYSTEM, reviewCheckAnswerSchema, reviewCheckMessage, type ReviewCheckAnswer, type ReviewToCheck } from "./prompt";

// The one place that talks to the model. Server only: the key is read here, from ANTHROPIC_API_KEY, and nowhere else.
//
// It never throws, and it never says a review failed. Anything that is not a full answer is "not asked", with a reason.

/** True when this copy of the server has a key. Without one the check is off: nothing is sent and nothing is stored. */
export function reviewCheckConfigured(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

/** Why the model gave no answers. */
export const NOT_ASKED_REASONS = ["refusal", "max-tokens", "bad-answer", "timeout", "rate-limited", "api-error"] as const;
export type NotAskedReason = (typeof NOT_ASKED_REASONS)[number];

/** What the question cost, as the API counted it. Thinking is part of the tokens out. */
export type Tokens = { input: number; output: number };

export type Asked = { answered: true; answer: ReviewCheckAnswer; tokens: Tokens } | { answered: false; reason: NotAskedReason; tokens: Tokens | null };

/** How hard the model thinks, as the API names the levels. */
export type Effort = NonNullable<NonNullable<Anthropic.MessageCreateParams["output_config"]>["effort"]>;

/** The part of the SDK's client this file uses, so a test can stand in for it. */
export type ModelClient = { messages: Pick<Anthropic["messages"], "create"> };

// Kept between requests, so they share the SDK's connections. Made on first use, because the key is not there while the site is built.
let client: Anthropic | null = null;
const theClient = () =>
  (client ??= new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: REVIEW_CHECK_TIMEOUT_MS, maxRetries: REVIEW_CHECK_RETRIES }));

const FORMAT = zodOutputFormat(reviewCheckAnswerSchema);

/**
 * Asks the model the four questions about one review. One request, and the SDK tries again by itself after a
 * failure that may pass (REVIEW_CHECK_RETRIES), so there is no loop here.
 *
 * The answer is held to a JSON shape by the API (structured outputs). Thinking is left as the model's own default,
 * and how much of it is REVIEW_CHECK_EFFORT. No sampling settings: this model refuses them.
 *
 * `model` and `effort` are only ever given by a test, and by the script that runs the labelled set
 * (scripts/review-check), which compares efforts.
 */
export async function askModel(review: ReviewToCheck, model: ModelClient = theClient(), effort: Effort = REVIEW_CHECK_EFFORT): Promise<Asked> {
  let message: Anthropic.Message;
  try {
    message = await model.messages.create({
      model: REVIEW_CHECK_MODEL,
      max_tokens: REVIEW_CHECK_MAX_TOKENS,
      system: REVIEW_CHECK_SYSTEM,
      messages: [{ role: "user", content: reviewCheckMessage(review, randomBytes(6).toString("hex")) }],
      output_config: { effort, format: FORMAT },
    });
  } catch (error) {
    return { answered: false, reason: reasonFor(error), tokens: null };
  }

  const tokens = { input: message.usage.input_tokens, output: message.usage.output_tokens };
  // Before the content is read: a refusal or an answer cut short has no answers in it, or half of them.
  if (message.stop_reason === "refusal") return { answered: false, reason: "refusal", tokens };
  if (message.stop_reason === "max_tokens") return { answered: false, reason: "max-tokens", tokens };

  // Thinking blocks may come first. The answer is the text.
  const text = message.content.find((block) => block.type === "text")?.text;
  if (text === undefined) return { answered: false, reason: "bad-answer", tokens };
  try {
    return { answered: true, answer: FORMAT.parse(text), tokens };
  } catch {
    return { answered: false, reason: "bad-answer", tokens };
  }
}

/** Which reason an error from the SDK is, most particular first. The server's log gets the kind of error and never its words. */
function reasonFor(error: unknown): NotAskedReason {
  if (error instanceof Anthropic.APIConnectionTimeoutError) return "timeout";
  if (error instanceof Anthropic.RateLimitError) return "rate-limited";
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    console.error(`The review check's key was refused (${error.status}). Check ANTHROPIC_API_KEY.`);
    return "api-error";
  }
  if (error instanceof Anthropic.APIError) {
    console.error(`The review check's request failed: ${error.name}${error.status ? ` ${error.status}` : ""}.`);
    return "api-error";
  }
  console.error(`The review check's request failed: ${error instanceof Error ? error.name : "unknown error"}.`);
  return "api-error";
}
