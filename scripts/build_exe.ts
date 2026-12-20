import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadLessonCatalog } from "../src/lessons.ts";
import { buildOfflineRuntimeJs } from "./build_offline.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(__dirname, "..");

const CLI_FILES = [
  "src/diagnostics.ts",
  "src/lexer.ts",
  "src/ast.ts",
  "src/types.ts",
  "src/parser.ts",
  "src/typechecker.ts",
  "src/interpreter.ts",
  "src/bytecode.ts",
  "src/compiler.ts",
  "src/vm.ts",
  "src/formatter.ts",
  "src/core.ts",
  "src/phantom.ts",
  "src/lessons.ts",
  "src/playground_server.ts",
  "src/cli.ts",
];

function stripForCjsBundle(tsSource: string): string {
  const stripped = stripTypeScriptTypes(tsSource, { mode: "strip" });
  return stripped
    .replace(/^#!.*\r?\n/gm, "")
    .replace(/^import\s+[\s\S]*?from\s+["'][^"']+["'];?\r?\n?/gm, "")
    .replace(/^export\s+\{[^}]*\};?\r?\n?/gm, "")
    .replace(/^export\s+(?=(?:class|function|const|let|var|async)\b)/gm, "")
    .replace(/\bimport\.meta\.url\b/g, '"file:///phantom.js"');
}

export function buildStandaloneExe(): string {
  const distDir = join(PROJECT_ROOT, "dist");
  mkdirSync(distDir, { recursive: true });

  const html = readFileSync(join(PROJECT_ROOT, "playground", "index.html"), "utf8");
  const runtimeJs = buildOfflineRuntimeJs();
  const { lessons, virtualFiles } = loadLessonCatalog(join(PROJECT_ROOT, "examples"));

  const sources = CLI_FILES.map((relPath) => {
    const raw = readFileSync(join(PROJECT_ROOT, relPath), "utf8");
    return `// === ${relPath} ===\n${stripForCjsBundle(raw)}`;
  }).join("\n\n");

  const bundlePath = join(distDir, "phantom-sea.cjs");
  const configPath = join(distDir, "sea-config.json");
  const exePath = join(distDir, "phantom.exe");

  const bundleContent = `"use strict";
const { readFileSync, readSync } = require("node:fs");
const { createServer } = require("node:http");
const { dirname, extname, join, resolve } = require("node:path");
const { fileURLToPath } = require("node:url");
const readline = require("node:readline");

globalThis.__PHANTOM_EMBEDDED__ = {
  html: ${JSON.stringify(html)},
  runtimeJs: ${JSON.stringify(runtimeJs)},
  lessons: ${JSON.stringify(lessons)},
  virtualFiles: ${JSON.stringify(virtualFiles)},
};

function buildOfflinePlaygroundHtml() {
  throw new Error("build-offline is only available from the TypeScript source repo.");
}

${sources}
`;

  writeFileSync(bundlePath, bundleContent, "utf8");
  writeFileSync(
    configPath,
    JSON.stringify(
      {
        main: bundlePath,
        output: exePath,
        disableExperimentalSEAWarning: true,
        useSnapshot: false,
      },
      null,
      2,
    ),
    "utf8",
  );

  execFileSync(process.execPath, [`--build-sea=${configPath}`], {
    stdio: "inherit",
    cwd: PROJECT_ROOT,
  });

  rmSync(bundlePath, { force: true });
  rmSync(configPath, { force: true });
  return exePath;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const out = buildStandaloneExe();
  console.log(`Built standalone executable: ${out}`);
}
