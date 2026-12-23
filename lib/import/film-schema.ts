import { z } from "zod";
import { IMPORT_TITLE_MAX_CHARS } from "@/lib/config";

/** One film the browser asks the server to find: a title, and a year when the file has one. */
export const filmToMatchSchema = z.object({
  title: z.string().trim().min(1).max(IMPORT_TITLE_MAX_CHARS),
  // A four-digit year, the same rule the export parser uses.
  year: z.number().int().min(1000).max(9999).nullable(),
});
