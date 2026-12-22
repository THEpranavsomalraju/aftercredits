type Env = Record<string, string | undefined>;

/**
 * True on the live site that real users visit.
 *
 * Vercel sets VERCEL_ENV to "production" for the live site and "preview" for
 * pull request links. Preview links are built in production mode, so NODE_ENV
 * alone cannot tell them apart. Without Vercel we fall back to NODE_ENV.
 */
export function isLiveSite(env: Env = process.env): boolean {
  return (env.VERCEL_ENV ?? env.NODE_ENV) === "production";
}
