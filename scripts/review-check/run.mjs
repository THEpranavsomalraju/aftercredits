// Runs the labelled set of made-up reviews through the real review check and prints how often the model agrees
// with the labels (#44, #310). Run it by hand before a change to the prompt, the model or the effort goes out:
//
//   node scripts/review-check/run.mjs --split tune --details       the tuning part, with every wrong answer listed
//   node scripts/review-check/run.mjs --runs 3 --save tuned        every review three times, kept in runs/tuned.jsonl
//   node scripts/review-check/run.mjs --effort medium              another effort, to compare
//   node scripts/review-check/run.mjs --only pair,injection        some categories only (--ids for some reviews)
//   node scripts/review-check/run.mjs --report baseline,tuned --split held-out --details
//                                                     reads saved runs again and prints them side by side. Asks
//                                                     nothing, costs nothing and needs no key.
//   node scripts/review-check/run.mjs --set scripts/review-check/overturned.json
//                                                     another set in the same shape: the rulings that overturned the
//                                                     check, saved by an admin from GET /api/v1/admin/review-appeals/cases.
//                                                     A changed prompt must get every one of them right. They are real
//                                                     people's words: git ignores that file name, and it stays that way.
//
// TUNE AGAINST --split tune ONLY. The held-out part (split.mjs) is for one look at the end, to see whether the
// tuning carried over. Do not pass --details for it until the prompt is final.
//
// IT CALLS THE REAL API AND COSTS MONEY: one question for each review in each run, about a thirtieth of a cent
// each. It needs ANTHROPIC_API_KEY in .env.local. Every run is saved in runs/, and the script says what they have
// cost. It will not start a run it guesses would cost over a dollar unless --cap says a higher number. It is not part of `npm run check`, and no test calls the API.
//
// This file only loads eval.ts the way the app's own code is loaded, so "@/..." addresses work. The asking is in
// eval.ts and the counting in measure.ts.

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
