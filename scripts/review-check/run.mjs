// Runs the labelled set of made-up reviews through the real review check and prints how often the model agrees
// with the labels (#44). Run it by hand before a change to the prompt, the model or the effort goes out:
//
//   node scripts/review-check/run.mjs                 every review, with the settings in lib/config.ts
//   node scripts/review-check/run.mjs --effort medium another effort, to compare
//   node scripts/review-check/run.mjs --only pair,injection   some categories only
//   node scripts/review-check/run.mjs --save          also writes results.json beside this file
//   node scripts/review-check/run.mjs --set scripts/review-check/overturned.json
//                                                     another set in the same shape: the rulings that overturned the
//                                                     check, saved by an admin from GET /api/v1/admin/review-appeals/cases.
//                                                     A changed prompt must get every one of them right. They are real
//                                                     people's words: git ignores that file name, and it stays that way.
//
// IT CALLS THE REAL API AND COSTS MONEY: one question for each review, about a thirtieth of a cent each. It needs
// ANTHROPIC_API_KEY in .env.local. It is not part of `npm run check`, and no test calls the API.
//
// This file only loads eval.ts the way the app's own code is loaded, so "@/..." addresses work. The work is in eval.ts.

import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const root = fileURLToPath(new URL("../..", import.meta.url));
try {
  process.loadEnvFile(`${root}.env.local`);
} catch {
  // No file: the key may be in the environment already.
}

const server = await createServer({
  root,
  configFile: false,
  logLevel: "error",
  server: { middlewareMode: true, ws: false, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
  resolve: {
    alias: {
      "@": root.replace(/\/$/, ""),
      // Next.js stops a build that sends a "server-only" file to the browser. There is no browser here.
      "server-only": `${root}node_modules/next/dist/compiled/server-only/empty.js`,
    },
  },
});
try {
  const { main } = await server.ssrLoadModule("/scripts/review-check/eval.ts");
  process.exitCode = await main(process.argv.slice(2));
} finally {
  await server.close();
}
