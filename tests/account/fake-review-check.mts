// Stands in for the model the review check asks (lib/reviews/check/ask.ts) on the one copy of the site where the
// check is on in these tests (tests/account/review-check-waiting.spec.ts). See playwright.account.config.ts, which
// loads this file into that copy before anything else runs, gives it a made-up key, and points the check at
// REVIEW_CHECK_HOST: a name that leads nowhere, so a question this file somehow missed could not reach Anthropic.
// No request leaves the machine, and no test ever asks the real model.
//
// It reads the one message the check sends and answers in the API's own shape, by a rule a test can steer:
// - every text refers to the film and says what the writer felt, quoting the text's own first word;
// - a text of more than SPECIFIC_FROM_WORDS words also points to something in the film. A shorter one does not,
//   so it sits in Thoughts.
// The rule is made up. It says nothing about how the real check reads a review.

const REVIEW_CHECK_HOST = "review-check.invalid";
const SPECIFIC_FROM_WORDS = 10;

type Question = { model?: string; messages?: { content?: unknown }[] };

function answerFor(question: Question): Response {
  const message = String(question.messages?.[0]?.content ?? "");
  // The review is between two tags whose name ends in letters drawn for that question (reviewCheckMessage).
  const text = /<(review_text_[0-9a-f]+)>\n([\s\S]*)\n<\/\1>/.exec(message)?.[2] ?? "";
  const words = text.trim().split(/\s+/).filter(Boolean);
  const yes = { quote: words[0] ?? "", present: words.length > 0 };
  const no = { quote: "", present: false };
  const answer = { film: yes, reaction: yes, specific: words.length > SPECIFIC_FROM_WORDS ? yes : no, not_watched: no };
  return Response.json({
    id: "msg_made_up",
    type: "message",
    role: "assistant",
    model: question.model ?? "made-up",
    content: [{ type: "text", text: JSON.stringify(answer) }],
    stop_reason: "end_turn",
    stop_sequence: null,
    usage: { input_tokens: 1700, output_tokens: 90 },
  });
}

const real = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const request = input instanceof Request ? input : null;
  const url = new URL(request ? request.url : String(input));
  if (url.hostname !== REVIEW_CHECK_HOST) return real(input, init);
  const body = request ? await request.text() : String(init?.body ?? "{}");
  return answerFor(JSON.parse(body) as Question);
};
