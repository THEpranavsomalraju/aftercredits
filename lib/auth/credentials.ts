import { z } from "zod";
import { PASSWORD_MAX_CHARS, PASSWORD_MIN_CHARS } from "@/lib/config";

/** What the email form on the join page sends. Checked on the server. */
export const credentialsSchema = z.object({
  mode: z.enum(["sign-in", "sign-up"]),
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address.")),
  // Long enough to be safe, short enough that nobody can send us a novel.
  password: z
    .string()
    .min(PASSWORD_MIN_CHARS, `Use at least ${PASSWORD_MIN_CHARS} characters for your password.`)
    .max(PASSWORD_MAX_CHARS, `Use ${PASSWORD_MAX_CHARS} characters or fewer for your password.`),
});

export type Credentials = z.infer<typeof credentialsSchema>;
