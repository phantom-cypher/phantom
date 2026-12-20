import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadLessonCatalog } from "../src/lessons.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(__dirname, "..");

const CORE_FILES = [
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
];

function stripToInlineJs(tsSource: string): string {
  const stripped = stripTypeScriptTypes(tsSource, { mode: "strip" });
  return stripped
    .replace(/^import\s+[\s\S]*?from\s+["'][^"']+["'];?\r?\n?/gm, "")
    .replace(/^export\s+\{[^}]*\};?\r?\n?/gm, "")
    .replace(/^export\s+(?=(?:class|function|const|let|var|async)\b)/gm, "");
}

export function buildOfflineRuntimeJs(): string {
  const { lessons, virtualFiles } = loadLessonCatalog(join(PROJECT_ROOT, "examples"));

  const coreBundle = CORE_FILES.map((relPath) => {
    const src = readFileSync(join(PROJECT_ROOT, relPath), "utf8");
    return `// === ${relPath} ===\n${stripToInlineJs(src)}`;
  }).join("\n\n");

  const safeLessonsJson = JSON.stringify(lessons).replace(/<\/script>/gi, "<\\/script>");
  const safeVirtualJson = JSON.stringify(virtualFiles).replace(/<\/script>/gi, "<\\/script>");

  return `(function (global) {
  "use strict";
  ${coreBundle}

  const OFFLINE_LESSONS = ${safeLessonsJson};
  const VIRTUAL_FILES = ${safeVirtualJson};
  const memoryLoader = createMemoryModuleLoader(VIRTUAL_FILES);
  const browserFiles = new Map();

  const browserFileDriver = {
    readFile(path) {
      const key = "phantom.fs.v1." + path;
      if (browserFiles.has(path)) return browserFiles.get(path);
      if (typeof global.localStorage !== "undefined") {
        const stored = global.localStorage.getItem(key);
        if (stored !== null) return stored;
      }
      if (VIRTUAL_FILES[path] !== undefined) return VIRTUAL_FILES[path];
      throw new Error("File not found in browser storage: " + path);
    },
    writeFile(path, content) {
      browserFiles.set(path, content);
      if (typeof global.localStorage !== "undefined") {
        try {
          global.localStorage.setItem("phantom.fs.v1." + path, content);
        } catch {}
      }
    },
  };

  global.PhantomOffline = {
    lessons: OFFLINE_LESSONS,
    virtualFiles: VIRTUAL_FILES,
    format(code) {
      try {
        return { ok: true, formatted: formatSource(code) };
      } catch (err) {
        if (err instanceof PhantomError) {
          return {
            ok: false,
            phase: err.phase,
            message: err.message,
            formattedError: formatError(err, code, "playground.ph"),
          };
        }
        return { ok: false, phase: "Error", message: String(err) };
      }
    },
    check(code) {
      try {
        checkCore(code, { baseDir: ".", moduleLoader: memoryLoader });
        return { ok: true, message: "No type or syntax errors found!" };
      } catch (err) {
        if (err instanceof PhantomError) {
          return {
            ok: false,
            phase: err.phase,
            message: err.message,
            formatted: formatError(err, code, "playground.ph"),
            line: err.span.line,
            col: err.span.col,
          };
        }
        return { ok: false, phase: "Error", message: String(err) };
      }
    },
    async run(code, runOpts) {
      const opts = Array.isArray(runOpts) ? { inputs: runOpts } : (runOpts || {});
      const inputs = Array.isArray(opts.inputs) ? [...opts.inputs] : [];
      const outputLines = [];
      let pendingPrompt = "";
      try {
        await runCore(code, {
          baseDir: ".",
          moduleLoader: memoryLoader,
          canvas: opts.canvas,
          files: opts.files || browserFileDriver,
          maxSteps: 200000,
          yieldEverySteps: typeof global.setTimeout === "function" ? 1000 : undefined,
          shouldAbort: opts.shouldAbort,
          stdout(line) {
            const fullLine = pendingPrompt ? pendingPrompt + line : line;
            pendingPrompt = "";
            outputLines.push(fullLine);
            if (typeof opts.onPrint === "function") {
              opts.onPrint(fullLine);
            }
          },
          promptWriter(text) {
            pendingPrompt += text;
          },
          async stdin(promptText) {
            const label = pendingPrompt || promptText || "";
            pendingPrompt = "";
            let answer;
            if (inputs.length > 0) {
              answer = inputs.shift();
              const echoed = label + answer;
              outputLines.push(echoed);
              if (typeof opts.onPrint === "function") {
                opts.onPrint(echoed);
              }
            } else if (typeof opts.onAsk === "function") {
              answer = await opts.onAsk(label);
              outputLines.push(label + answer);
            } else if (typeof global.prompt === "function") {
              const asked = global.prompt(label || "Enter input:");
              if (asked === null) {
                throw new PhantomError("RuntimeError", "Input cancelled.", { line: 1, col: 1, length: 1 });
              }
              answer = asked;
              const echoed = label + answer;
              outputLines.push(echoed);
              if (typeof opts.onPrint === "function") {
                opts.onPrint(echoed);
              }
            } else {
              throw new PhantomError(
                "RuntimeError",
                "Program called ask(), but no input lines were provided.",
                { line: 1, col: 1, length: 1 }
              );
            }
            return answer;
          },
        });
        if (pendingPrompt) {
          outputLines.push(pendingPrompt);
          if (typeof opts.onPrint === "function") {
            opts.onPrint(pendingPrompt);
          }
        }
        return { ok: true, output: outputLines };
      } catch (err) {
        if (err instanceof PhantomError) {
          return {
            ok: false,
            phase: err.phase,
            message: err.message,
            formatted: formatError(err, code, "playground.ph"),
            line: err.span.line,
            col: err.span.col,
          };
        }
        return { ok: false, phase: "Error", message: String(err) };
      }
    },
  };
})(typeof window !== "undefined" ? window : globalThis);`;
}

export function buildOfflinePlaygroundHtml(outPath = join(PROJECT_ROOT, "dist", "phantom-offline.html")): string {
  const template = readFileSync(join(PROJECT_ROOT, "playground", "index.html"), "utf8");
  const runtimeJs = buildOfflineRuntimeJs();
  const marker = "<!--PHANTOM_OFFLINE_RUNTIME-->";
  if (!template.includes(marker)) {
    throw new Error("Could not find offline runtime marker in playground/index.html");
  }

  const finalHtml = template.replace(marker, () => `<script>\n${runtimeJs}\n</script>`);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, finalHtml, "utf8");
  return outPath;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const out = buildOfflinePlaygroundHtml();
  console.log(`Built standalone offline playground: ${out}`);
}
