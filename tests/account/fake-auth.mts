import { createHmac, randomUUID } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";
import postgres from "postgres";

// Stands in for Supabase's sign-in while the account tests run. Any email works: the first sign-in makes the
// account, as a row in auth.users, which is where a profile's id must come from, and keeps the password it was
// made with. After that only that password signs in, until it is changed.
// "Create account" makes one the way Supabase does, and refuses an email that already has one.
//
// It also stands in for the "forgot password" email (#340). No email is sent. The link an email would carry is
// kept here, and a test reads it from /test/outbox.

const sql = postgres(process.env.TEST_DATABASE_URL!);
const ids = new Map<string, string>();
const passwords = new Map<string, string>();
/** Every sign-in that has not been ended, with whose it is. */
const sessions = new Map<string, string>();
/** The one-time tokens of the links "sent", each with the email it was sent to. A token is deleted when it is used. */
const resetTokens = new Map<string, string>();
/** The links "sent" to each email, oldest first. */
const outbox = new Map<string, string[]>();
// The people whose ids are known before they sign in: the admins, because the app is started with a list of admin
// ids. ADMINS is JSON, each admin's email with their id.
for (const [email, id] of Object.entries(JSON.parse(process.env.ADMINS ?? "{}") as Record<string, string>)) ids.set(email, id);

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** An account whose email has "+google" in it was made with Google, and has no password of its own. */
const providersOf = (email: string) => (email.includes("+google") ? ["google"] : ["email"]);

type Claims = { sub: string; email: string; session_id: string };

/**
 * A signed token in the shape Supabase gives. The app asks this server whether it is good, so the key means nothing.
 * `method` is how the sign-in began, as Supabase writes it: "password", or "otp" for a link from an email.
 */
function tokenFor(id: string, email: string, method: string): string {
  const now = Math.floor(Date.now() / 1000);
  const session = randomUUID();
  sessions.set(session, id);
  const claims = {
    sub: id,
    email,
    role: "authenticated",
    exp: now + 3600,
    session_id: session,
    amr: [{ method, timestamp: now }],
    app_metadata: { provider: providersOf(email)[0], providers: providersOf(email) },
  };
  const body = `${encode({ alg: "HS256", typ: "JWT" })}.${encode(claims)}`;
  return `${body}.${createHmac("sha256", "made-up").update(body).digest("base64url")}`;
}

const userOf = (id: string, email: string) => ({ id, email, app_metadata: { provider: providersOf(email)[0], providers: providersOf(email) } });

async function signIn(email: string, method: string) {
  const id = ids.get(email) ?? randomUUID();
  await sql`insert into auth.users (id) values (${id}) on conflict (id) do nothing`;
  ids.set(email, id);
  return { access_token: tokenFor(id, email, method), token_type: "bearer", expires_in: 3600, refresh_token: id, user: userOf(id, email) };
}

/** Whose request this is, from the token it carries. Null when it carries none. */
function asking(request: IncomingMessage): Claims | null {
  const claims = request.headers.authorization?.split(".")[1];
  return claims ? (JSON.parse(Buffer.from(claims, "base64url").toString()) as Claims) : null;
}

const sent = async (request: IncomingMessage) => (await new Response(request as unknown as ReadableStream).json()) as Record<string, string | undefined>;

createServer(async (request, response) => {
  const url = new URL(request.url!, "http://localhost");
  const path = url.pathname;
  let answer: object = {};
  const refuse = (status: number, code: string, message: string) => {
    response.statusCode = status;
    // Supabase's client reads `code` from a newer server, which names its version, and `error_code` from any.
    answer = { code, error_code: code, message };
  };

  if (path === "/auth/v1/token") {
    const { email, password } = await sent(request);
    if (!email || !password) refuse(400, "validation_failed", "Only an email and password sign in here");
    else if (passwords.has(email) && passwords.get(email) !== password) refuse(400, "invalid_credentials", "Invalid login credentials");
    else {
      passwords.set(email, password);
      answer = await signIn(email, "password");
    }
  } else if (path === "/auth/v1/signup") {
    // "Create account", as Supabase answers while it asks for no confirmation email: the person is signed in at once.
    const { email, password } = await sent(request);
    if (!email || !password) refuse(400, "validation_failed", "Only an email and password sign up here");
    else if (passwords.has(email)) refuse(422, "user_already_exists", "User already registered");
    else {
      passwords.set(email, password);
      answer = await signIn(email, "password");
    }
  } else if (path === "/auth/v1/user" && request.method === "PUT") {
    const who = asking(request);
    const { password } = await sent(request);
    if (!who || !sessions.has(who.session_id)) refuse(403, "session_not_found", "Session from session_id claim in JWT does not exist");
    else if (!password) refuse(400, "validation_failed", "Only a password is changed here");
    else if (passwords.get(who.email) === password) refuse(422, "same_password", "New password should be different from the old password.");
    else {
      passwords.set(who.email, password);
      answer = userOf(who.sub, who.email);
    }
  } else if (path === "/auth/v1/user") {
    const who = asking(request);
    const [account] = who ? await sql`select id from auth.users where id = ${who.sub}` : [];
    // Supabase refuses a sign-in whose account was deleted, however new its token is, and one that was ended.
    if (!who || !account) refuse(403, "user_not_found", "User from sub claim in JWT does not exist");
    else if (!sessions.has(who.session_id)) refuse(403, "session_not_found", "Session from session_id claim in JWT does not exist");
    else answer = userOf(who.sub, who.email);
  } else if (path === "/auth/v1/logout") {
    const who = asking(request);
    const scope = url.searchParams.get("scope") ?? "global";
    for (const [session, id] of sessions) {
      if (id !== who?.sub) continue;
      const own = session === who.session_id;
      if (scope === "global" || (scope === "local" && own) || (scope === "others" && !own)) sessions.delete(session);
    }
  } else if (path === "/auth/v1/recover") {
    const { email } = await sent(request);
    // As Supabase does: the same answer for every email, and a link only for one that has an account. The link
    // is built the way the "Reset password" email template is set to build it (see CONTRIBUTING.md).
    if (email && passwords.has(email)) {
      const token = `pkce_${randomUUID()}`;
      resetTokens.set(token, email);
      outbox.set(email, [...(outbox.get(email) ?? []), `${url.searchParams.get("redirect_to")}&token_hash=${token}`]);
    }
  } else if (path === "/auth/v1/verify") {
    const { type, token_hash } = await sent(request);
    const email = type === "recovery" && token_hash ? resetTokens.get(token_hash) : undefined;
    if (!email) refuse(403, "otp_expired", "Email link is invalid or has expired");
    else {
      resetTokens.delete(token_hash!);
      answer = await signIn(email, "otp");
    }
  } else if (path === "/test/outbox") {
    // Not Supabase's: for the tests, in place of opening an inbox.
    answer = { links: outbox.get(url.searchParams.get("email") ?? "") ?? [] };
  }
  response.setHeader("Content-Type", "application/json").end(JSON.stringify(answer));
}).listen(Number(process.env.AUTH_PORT), "127.0.0.1");
