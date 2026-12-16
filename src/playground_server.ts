import { createServer, type Server } from "node:http";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildOfflineRuntimeJs } from "../scripts/build_offline.ts";
import { loadLessonCatalog, type LessonItem } from "./lessons.ts";
import { PhantomError, checkSource, formatError, runSource } from "./phantom.ts";

interface EmbeddedBundle {
  html: string;
  runtimeJs: string;
  lessons: LessonItem[];
  virtualFiles: Record<string, string>;
}

function resolveAssets(): {
  html: string;
  runtimeJs: string;
  lessons: LessonItem[];
  examplesDir: string;
} {
  const embedded = (globalThis as Record<string, unknown>).__PHANTOM_EMBEDDED__ as EmbeddedBundle | undefined;
  if (embedded) {
    return {
      html: embedded.html.replace("<!--PHANTOM_OFFLINE_RUNTIME-->", '<script src="/phantom-runtime.js"></script>'),
      runtimeJs: embedded.runtimeJs,
      lessons: embedded.lessons,
      examplesDir: ".",
    };
  }
  const currentDir = dirname(fileURLToPath(import.meta.url));
  const projectRoot = resolve(currentDir, "..");
  const examplesDir = join(projectRoot, "examples");
  const templateHtml = readFileSync(join(projectRoot, "playground", "index.html"), "utf8");
  return {
    html: templateHtml.replace("<!--PHANTOM_OFFLINE_RUNTIME-->", '<script src="/phantom-runtime.js"></script>'),
    runtimeJs: buildOfflineRuntimeJs(),
    lessons: loadLessonCatalog(examplesDir).lessons,
    examplesDir,
  };
}

export function createPlaygroundServer(): Server {
  const { html, runtimeJs, lessons, examplesDir } = resolveAssets();

  return createServer((req, res) => {
    const url = req.url ?? "/";

    if (req.method === "GET" && url === "/") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(html);
      return;
    }

    if (req.method === "GET" && url === "/phantom-runtime.js") {
      res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8" });
      res.end(runtimeJs);
      return;
    }

    if (req.method === "GET" && url === "/api/examples") {
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ examples: lessons }));
      return;
    }

    if (req.method === "POST" && (url === "/api/run" || url === "/api/check")) {
      let body = "";
      req.on("data", (chunk) => {
        body += String(chunk);
        if (body.length > 256_000) {
          req.destroy();
        }
      });
      req.on("end", async () => {
        let payload: { code?: string; inputs?: string[] };
        try {
          payload = JSON.parse(body || "{}") as { code?: string; inputs?: string[] };
        } catch {
          res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, message: "Invalid JSON request body." }));
          return;
        }

        const code = typeof payload.code === "string" ? payload.code : "";
        const inputs = Array.isArray(payload.inputs) ? [...payload.inputs] : [];

        try {
          if (url === "/api/check") {
            checkSource(code, { baseDir: examplesDir });
            res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ ok: true, message: "No type or syntax errors found!" }));
            return;
          }

          const outputLines: string[] = [];
          let pendingPrompt = "";
          await runSource(code, {
            baseDir: examplesDir,
            maxSteps: 200_000,
            stdout: (line) => {
              if (pendingPrompt) {
                outputLines.push(pendingPrompt + line);
                pendingPrompt = "";
              } else {
                outputLines.push(line);
              }
            },
            promptWriter: (prompt) => {
              pendingPrompt += prompt;
            },
            stdin: () => {
              if (inputs.length === 0) {
                throw new PhantomError(
                  "RuntimeError",
                  "Program called ask(), but no more input lines were provided in the Inputs box.",
                  { line: 1, col: 1, length: 1 },
                );
              }
              const answer = inputs.shift()!;
              outputLines.push(`${pendingPrompt}${answer}`);
              pendingPrompt = "";
              return answer;
            },
          });
          if (pendingPrompt) outputLines.push(pendingPrompt);

          res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: true, output: outputLines }));
        } catch (err) {
          if (err instanceof PhantomError) {
            res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
            res.end(
              JSON.stringify({
                ok: false,
                phase: err.phase,
                message: err.message,
                formatted: formatError(err, code, "playground.ph"),
                line: err.span.line,
                col: err.span.col,
              }),
            );
            return;
          }
          res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, message: (err as Error).message }));
        }
      });
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ error: "Not found" }));
  });
}

export function startPlaygroundServer(port = 4173): Server {
  const server = createPlaygroundServer();
  server.listen(port, "127.0.0.1", () => {
    console.log(`Phantom Playground running at http://127.0.0.1:${port}`);
    console.log("Press Ctrl+C to stop.");
  });
  return server;
}
