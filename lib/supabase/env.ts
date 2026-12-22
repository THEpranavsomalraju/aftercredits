// The two public Supabase values. They are safe to send to the browser.
// Get them from the Supabase dashboard and put them in .env.local.
export const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";

/** False on a machine that has no Supabase keys yet. */
export const supabaseConfigured = supabaseUrl !== "" && supabaseKey !== "";
