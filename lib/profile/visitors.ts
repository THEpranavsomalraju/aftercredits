import { z } from "zod";

// The switch on the Account page that hides a person from visitors without an account (#321): what the browser
// sends and what the server answers. Plain shapes only. The server's side is lib/profile/hidden.ts.

/** Where the switch is read and written. */
export const HIDDEN_FROM_VISITORS_ROUTE = "/api/v1/me/profile/visitors";

/** What the switch sends, and nothing else: a field that is not this one is refused. The server checks with it too. */
export const hiddenFromVisitorsSchema = z.strictObject({
  /** True when the person's profile, favourites and lists are kept from visitors who are not signed in. */
  hiddenFromVisitors: z.boolean(),
});

/** What the route answers with: the row as the database now holds it. */
export type HiddenFromVisitorsAnswer = z.infer<typeof hiddenFromVisitorsSchema>;
