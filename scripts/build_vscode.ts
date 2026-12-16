import { readFileSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(__dirname, "..");

const CHECKER_FILES = [
  "src/diagnostics.ts",
  "src/lexer.ts",
  "src/ast.ts",
  "src/types.ts",
  "src/parser.ts",
  "src/typechecker.ts",
];

function stripToCjs(tsSource: string): string {
  const stripped = stripTypeScriptTypes(tsSource, { mode: "strip" });
  return stripped
    .replace(/^import\s+[\s\S]*?from\s+["'][^"']+["'];?\r?\n?/gm, "")
    .replace(/^export\s+\{[^}]*\};?\r?\n?/gm, "")
    .replace(/^export\s+(?=(?:class|function|const|let|var|async)\b)/gm, "");
}

export function buildVscodeCore(outPath = join(PROJECT_ROOT, "editors", "vscode-phantom", "phantom-lang-core.cjs")): string {
  const bundled = CHECKER_FILES.map((relPath) => {
    const raw = readFileSync(join(PROJECT_ROOT, relPath), "utf8");
    return `// === ${relPath} ===\n${stripToCjs(raw)}`;
  }).join("\n\n");

  const output = `"use strict";
const { readFileSync } = require("node:fs");
const { dirname, extname, resolve } = require("node:path");

${bundled}

function createNodeModuleLoader() {
  return (rawPath, fromDir) => {
    const withExt = extname(rawPath) === "" ? rawPath + ".ph" : rawPath;
    const fullPath = resolve(fromDir, withExt);
    const source = readFileSync(fullPath, "utf8");
    return { id: fullPath, baseDir: dirname(fullPath), source };
  };
}

module.exports = {
  PhantomError,
  tokenize,
  parse,
  TypeChecker,
  createGlobalTypeEnv,
  formatType,
  createNodeModuleLoader,
};
`;
  writeFileSync(outPath, output, "utf8");
  return outPath;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const out = buildVscodeCore();
  console.log(`Built VS Code language core: ${out}`);
}
