import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Runs the comparison in this folder. It talks to the network, so it is not part of "npm run check".
export default defineConfig({
  test: { include: ["research/awards/*.live.ts"], testTimeout: 30 * 60 * 1000 },
  resolve: { alias: { "@": fileURLToPath(new URL("../..", import.meta.url)) } },
});
