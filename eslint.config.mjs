import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

/**
 * A spread in a database write. The database code drops a field that has no
 * column, and TypeScript does not check a spread for extra fields, so the field
 * is lost and nobody is told.
 */
const INSERT = 'CallExpression[callee.property.name="values"][callee.object.callee.property.name="insert"]';
const UPDATE = 'CallExpression[callee.property.name="set"][callee.object.callee.property.name="update"]';
const UPSERT = 'CallExpression[callee.property.name="onConflictDoUpdate"]';
const spreadInDatabaseWrite = [
  `${INSERT} > ObjectExpression > SpreadElement`,
  `${INSERT} > ArrayExpression > ObjectExpression > SpreadElement`,
  `${INSERT} > CallExpression > ArrowFunctionExpression > ObjectExpression > SpreadElement`,
  `${UPDATE} > ObjectExpression > SpreadElement`,
  `${UPSERT} > ObjectExpression > Property[key.name="set"] > ObjectExpression > SpreadElement`,
].map((selector) => ({
  selector,
  message: "Name each column here. A spread can hold a field with no column, and that field is lost without an error.",
}));

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  { rules: { "no-restricted-syntax": ["error", ...spreadInDatabaseWrite] } },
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
