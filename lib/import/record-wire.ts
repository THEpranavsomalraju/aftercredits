import { z } from "zod";
import { idSchema } from "@/lib/logs/wire";
import { importRecordSchema } from "./trail";

// What travels between the browser and the routes under /api/v1/me/imports: what one import added besides its
// logs, kept in the account so the import can be undone from any browser (#358).
//
// Whose import it is is in none of these. The server takes that from the sign-in and from nowhere else.

/** The import in the address of /me/imports/:id/record. It is the id the import's logs carry. */
export const importAddressSchema = z.object({ id: idSchema });

/**
 * A record as the account keeps it: the whole of what the import added, as the browser that ran it knows it.
 * One that was worked out from the account in another browser (`elsewhere`) is not that, and is refused.
 */
const recordToKeepSchema = importRecordSchema.omit({ elsewhere: true }).strict();

/** What PUT /me/imports/:id/record carries. */
export const keepRecordSchema = z.strictObject({ record: recordToKeepSchema });

/** One import and its record. The record is null for an import made before records were kept, and once it is undone. */
const keptImportSchema = z.object({ id: idSchema, record: importRecordSchema.nullable() });
export type KeptImport = z.infer<typeof keptImportSchema>;

/** What PUT, GET and DELETE /me/imports/:id/record answer: the import as the account has it now. */
export const keptImportAnswerSchema = z.object({ import: keptImportSchema });
export type KeptImportAnswer = z.infer<typeof keptImportAnswerSchema>;

/**
 * What GET /me/imports answers: whose imports these are, and the records of the newest of them, newest first.
 * On a copy of the site with no database, that the browser keeps them.
 */
export const importsAnswerSchema = z.discriminatedUnion("keptIn", [
  z.object({ keptIn: z.literal("browser") }),
  z.object({ keptIn: z.literal("account"), person: z.string(), records: z.array(importRecordSchema) }),
]);
export type ImportsAnswer = z.infer<typeof importsAnswerSchema>;
