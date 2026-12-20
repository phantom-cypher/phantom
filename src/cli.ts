#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import * as readline from "node:readline";
import { buildOfflinePlaygroundHtml } from "../scripts/build_offline.ts";
import { formatSource } from "./formatter.ts";
import { startPlaygroundServer } from "./playground_server.ts";
import {
  PhantomError,
  PhantomSession,
  checkSource,
  formatError,
  formatRuntimeValue,
  formatType,
  runSource,
} from "./phantom.ts";

function printHelp(): void {
  console.log(
    [
      "  ____  _   _    _    _   _ _____ ___  __  __ ",
      " |  _ \\| | | |  / \\  | \\ | |_   _/ _ \\|  \\/  |",
      " | |_) | |_| | / _ \\ |  \\| | | || | | | |\\/| |",
      " |  __/|  _  |/ ___ \\| |\\  | | || |_| | |  | |",
      " |_|   |_| |_/_/   \\_\\_| \\_| |_| \\___/|_|  |_|",
      " P.H.A.N.T.O.M. v0.1.0 — Plain Human Algorithmic Notation That Opens Minds",
      "",
      "Usage:",
      "  phantom run [--vm] <file.ph>  Type-check and execute (use --vm for bytecode VM)",
      "  phantom check <file.ph>       Type-check a Phantom file without executing",
      "  phantom fmt [--check] <file>  Format a Phantom file cleanly",
      "  phantom repl                  Start the interactive REPL",
      "  phantom playground [port]     Launch the browser playground (default port 4173)",
      "  phantom build-offline         Build standalone dist/phantom-offline.html",
      "  phantom <file.ph>             Shorthand for 'run <file.ph>'",
    ].join("\n"),
  );
}

function createCliLineReader() {
  let rl: readline.Interface | null = null;
  const lineQueue: string[] = [];
  const waiters: Array<(line: string) => void> = [];
  let closed = false;

  const ensurePipeRl = () => {
    if (rl) return;
    rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
    rl.on("line", (line) => {
      const waiter = waiters.shift();
      if (waiter) {
        waiter(line);
      } else {
        lineQueue.push(line);
      }
    });
    rl.on("close", () => {
      closed = true;
      while (waiters.length > 0) {
        waiters.shift()!("");
      }
    });
  };

  return {
    async readLine(promptText: string): Promise<string> {
      if (process.stdin.isTTY) {
        const ttyRl = readline.createInterface({
          input: process.stdin,
          output: process.stdout,
        });
        return await new Promise<string>((resolveLine) => {
          ttyRl.question(promptText, (answer) => {
            ttyRl.close();
            resolveLine(answer);
          });
        });
      }

      if (promptText) {
        process.stdout.write(promptText);
      }
      ensurePipeRl();
      if (lineQueue.length > 0) {
        return lineQueue.shift()!;
      }
      if (closed) {
        return "";
      }
      return await new Promise<string>((resolveLine) => {
        waiters.push(resolveLine);
      });
    },
    close() {
      rl?.close();
    },
  };
}

async function runFile(filePath: string, checkOnly: boolean, engine: "tree" | "vm" = "tree"): Promise<number> {
  const fullPath = resolve(filePath);
  let source: string;
  try {
    source = readFileSync(fullPath, "utf8");
  } catch (err) {
    console.error(`Could not read '${filePath}': ${(err as Error).message}`);
    return 1;
  }

  const reader = createCliLineReader();
  try {
    if (checkOnly) {
      checkSource(source, { baseDir: dirname(fullPath) });
      console.log(`OK: ${filePath} passed static type checking.`);
    } else {
      await runSource(source, {
        baseDir: dirname(fullPath),
        engine,
        stdout: (line) => console.log(line),
        promptWriter: () => {},
        stdin: (promptText) => reader.readLine(promptText),
      });
    }
    return 0;
  } catch (err) {
    if (err instanceof PhantomError) {
      console.error(formatError(err, source, filePath));
      return 1;
    }
    throw err;
  } finally {
    reader.close();
  }
}

function startRepl(): void {
  let pendingAskResolve: ((answer: string) => void) | null = null;
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: "phantom> ",
  });

  const session = new PhantomSession({
    stdout: (line) => console.log(line),
    promptWriter: (text) => process.stdout.write(text),
    stdin: () =>
      new Promise<string>((resolveAsk) => {
        pendingAskResolve = resolveAsk;
      }),
  });

  console.log("  < >  P.H.A.N.T.O.M. v0.1.0 REPL");
  console.log("  Plain Human Algorithmic Notation That Opens Minds");
  console.log("  Type :help for commands, :exit to quit.");
  rl.prompt();

  let buffer: string[] = [];
  let inBlock = false;
  let busy = false;

  rl.on("line", async (line) => {
    if (pendingAskResolve) {
      const resolveAsk = pendingAskResolve;
      pendingAskResolve = null;
      resolveAsk(line);
      return;
    }
    if (busy) return;

    const trimmed = line.trim();

    if (!inBlock) {
      if (trimmed === ":exit" || trimmed === ":quit") {
        rl.close();
        return;
      }
      if (trimmed === ":help") {
        console.log(
          [
            "REPL commands:",
            "  :type <expr>   Inspect the static type of an expression",
            "  :help          Show this help",
            "  :exit          Quit the REPL",
            "Tip: Lines ending with ':' start an indented block; submit an empty line to execute it.",
          ].join("\n"),
        );
        rl.prompt();
        return;
      }
      if (trimmed.startsWith(":type ")) {
        const exprSrc = trimmed.slice(6);
        try {
          const t = session.typeOfExpr(exprSrc);
          console.log(`: ${formatType(t)}`);
        } catch (err) {
          if (err instanceof PhantomError) {
            console.error(formatError(err, exprSrc, "<repl>"));
          } else {
            throw err;
          }
        }
        rl.prompt();
        return;
      }
      if (trimmed === "") {
        rl.prompt();
        return;
      }
      if (trimmed.endsWith(":")) {
        inBlock = true;
        buffer = [line];
        rl.setPrompt("...      ");
        rl.prompt();
        return;
      }
    } else {
      if (trimmed !== "") {
        buffer.push(line);
        rl.prompt();
        return;
      }
      inBlock = false;
      rl.setPrompt("phantom> ");
    }

    const source = buffer.length > 0 ? buffer.join("\n") : line;
    buffer = [];
    busy = true;

    try {
      const result = await session.eval(source);
      if (result.lastValue.kind !== "void") {
        console.log(`${formatRuntimeValue(result.lastValue)} : ${formatType(result.lastType)}`);
      }
    } catch (err) {
      if (err instanceof PhantomError) {
        console.error(formatError(err, source, "<repl>"));
      } else {
        throw err;
      }
    } finally {
      busy = false;
    }
    rl.prompt();
  });

  rl.on("close", () => {
    process.exit(0);
  });
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 0 || args[0] === "repl") {
    startRepl();
  } else if (args[0] === "playground") {
    const port = args[1] ? Number.parseInt(args[1], 10) : 4173;
    startPlaygroundServer(Number.isNaN(port) ? 4173 : port);
  } else if (args[0] === "build-offline") {
    const out = buildOfflinePlaygroundHtml();
    console.log(`Built standalone offline playground: ${out}`);
  } else if (args[0] === "-h" || args[0] === "--help" || args[0] === "help") {
    printHelp();
  } else if (args[0] === "run") {
    const useVm = args.includes("--vm");
    const fileArg = args.slice(1).find((a) => !a.startsWith("-"));
    if (!fileArg) {
      printHelp();
      process.exitCode = 1;
      return;
    }
    process.exitCode = await runFile(fileArg, false, useVm ? "vm" : "tree");
  } else if (args[0] === "check" && args[1]) {
    process.exitCode = await runFile(args[1], true);
  } else if (args[0] === "fmt") {
    const checkMode = args.includes("--check");
    const fileArg = args.slice(1).find((a) => !a.startsWith("-"));
    if (!fileArg) {
      printHelp();
      process.exitCode = 1;
      return;
    }
    const fullPath = resolve(fileArg);
    const source = readFileSync(fullPath, "utf8");
    try {
      const formatted = formatSource(source);
      if (checkMode) {
        if (formatted !== source) {
          console.error(`Needs formatting: ${fileArg}`);
          process.exitCode = 1;
        } else {
          console.log(`OK: ${fileArg} is formatted.`);
        }
      } else {
        writeFileSync(fullPath, formatted, "utf8");
        console.log(`Formatted ${fileArg}`);
      }
    } catch (err) {
      if (err instanceof PhantomError) {
        console.error(formatError(err, source, fileArg));
        process.exitCode = 1;
      } else {
        throw err;
      }
    }
  } else if (!args[0]!.startsWith("-")) {
    process.exitCode = await runFile(args[0]!, false);
  } else {
    printHelp();
    process.exitCode = 1;
  }
}

void main();
