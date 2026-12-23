import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

/**
 * A database write has to name each column. Drizzle drops a field that has no column, and TypeScript only checks
 * for extra fields when they are written out in place, so a spread or a whole object can lose a field silently.
 * A list of rows is written with .map((row) => ({ ... })).
 */
const INSERT = 'CallExpression[callee.property.name="values"][callee.object.callee.property.name="insert"]';
const UPDATE = 'CallExpression[callee.property.name="set"][callee.object.callee.property.name="update"]';
const UPSERT = 'CallExpression[callee.property.name="onConflictDoUpdate"]';
const MAP = 'CallExpression[callee.property.name="map"]';
const columnsNotNamed = [
  // Something other than a row written out in place.
  `${INSERT} > .arguments:not(ObjectExpression, ArrayExpression, ${MAP})`,
  `${INSERT} > ArrayExpression > :not(ObjectExpression)`,
  `${INSERT} > ${MAP} > .arguments:not(ArrowFunctionExpression)`,
  `${INSERT} > ${MAP} > ArrowFunctionExpression > .body:not(ObjectExpression)`,
  `${UPDATE} > .arguments:not(ObjectExpression)`,
  `${UPSERT} > .arguments:not(ObjectExpression)`,
  `${UPSERT} > ObjectExpression > Property[key.name="set"] > .value:not(ObjectExpression)`,
  // A spread inside a row.
  `${INSERT} > ObjectExpression > SpreadElement`,
  `${INSERT} > ArrayExpression > ObjectExpression > SpreadElement`,
  `${INSERT} > ${MAP} > ArrowFunctionExpression > ObjectExpression > SpreadElement`,
  `${UPDATE} > ObjectExpression > SpreadElement`,
  `${UPSERT} > ObjectExpression > Property[key.name="set"] > ObjectExpression > SpreadElement`,
].map((selector) => ({
  selector,
  message: "Name each column here. A field with no column is lost without an error.",
}));

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  { rules: { "no-restricted-syntax": ["error", ...columnsNotNamed] } },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Python packages for the notebook. Not our code.
    "research/.venv/**",
  ]),
]);

export default eslintConfig;
