import { z } from "zod";
import { PASSWORD_MAX_CHARS, PASSWORD_MIN_CHARS } from "@/lib/config";

const emailSchema = z.string("Enter a valid email address.").trim().toLowerCase().pipe(z.email("Enter a valid email address."));

/**
 * The rules for a password, wherever one is chosen: creating an account, setting a new one from the emailed
 * link, and changing it from Account. Long enough to be safe, short enough that nobody can send us a novel.
 */
export const passwordSchema = z
  .string("Enter a password.")
  .min(PASSWORD_MIN_CHARS, `Use at least ${PASSWORD_MIN_CHARS} characters for your password.`)
  .max(PASSWORD_MAX_CHARS, `Use ${PASSWORD_MAX_CHARS} characters or fewer for your password.`);

/** What the email form on the join page sends. Checked on the server. */
export const credentialsSchema = z.object({
  mode: z.enum(["sign-in", "sign-up"]),
  email: emailSchema,
  password: passwordSchema,
});

/** What "Forgot password?" sends: the email to send the link to. */
export const forgotPasswordSchema = z.object({ email: emailSchema });

/** What the "Set a new password" screen sends. */
export const newPasswordSchema = z.object({ password: passwordSchema });

/**
 * What "Change password" on Account sends. The current password is only compared, so it is held to no rules
 * but a length: an account stays usable when the rules for a new password change.
 */
export const changePasswordSchema = z.object({
  current: z.string("Enter your current password.").min(1, "Enter your current password.").max(PASSWORD_MAX_CHARS, "That isn’t your current password."),
  password: passwordSchema,
});

export type Credentials = z.infer<typeof credentialsSchema>;
