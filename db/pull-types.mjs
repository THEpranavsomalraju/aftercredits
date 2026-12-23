import { writeFile } from "node:fs/promises";
import { schemaFile, tableTypes } from "./table-types.mjs";

// Writes lib/db/schema.ts, the TypeScript types of our tables. Start it with "npm run db:types".
await writeFile(schemaFile, await tableTypes());
console.log("Wrote lib/db/schema.ts");
