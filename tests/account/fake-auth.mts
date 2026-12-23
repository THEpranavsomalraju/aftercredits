import { createHmac, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import postgres from "postgres";

// Stands in for Supabase's sign-in while the account tests run. Any email and password work: the first sign-in
// makes the account, as a row in auth.users, which is where a profile's id must come from.

const sql = postgres(process.env.TEST_DATABASE_URL!);
const ids = new Map<string, string>();

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** A signed token in the shape Supabase gives. The app asks this server whether it is good, so the key means nothing. */
function tokenFor(id: string, email: string): string {
  const expires = Math.floor(Date.now() / 1000) + 3600;
  const body = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: id, email, role: "authenticated", exp: expires })}`;
  return `${body}.${createHmac("sha256", "made-up").update(body).digest("base64url")}`;
}

async function signIn(email: string) {
  const id = ids.get(email) ?? randomUUID();
  if (!ids.has(email)) await sql`insert into auth.users (id) values (${id})`;
  ids.set(email, id);
  return { access_token: tokenFor(id, email), token_type: "bearer", expires_in: 3600, refresh_token: id, user: { id, email } };
}

createServer(async (request, response) => {
  const path = new URL(request.url!, "http://localhost").pathname;
  let answer: object = {};
  if (path === "/auth/v1/token") {
    const { email } = (await new Response(request as unknown as ReadableStream).json()) as { email: string };
    answer = await signIn(email);
  } else if (path === "/auth/v1/user") {
    const claims = request.headers.authorization!.split(".")[1];
    const { sub, email } = JSON.parse(Buffer.from(claims, "base64url").toString());
    answer = { id: sub, email };
  }
  response.setHeader("Content-Type", "application/json").end(JSON.stringify(answer));
}).listen(Number(process.env.AUTH_PORT), "127.0.0.1");
