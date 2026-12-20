import { readFileSync, readSync, writeFileSync } from "node:fs";
import { dirname, extname, resolve } from "node:path";
import { PhantomError, formatError } from "./diagnostics.ts";
import { tokenize } from "./lexer.ts";
import { parse } from "./parser.ts";
import { TypeChecker, createGlobalTypeEnv, type TypeCheckOptions, type TypeEnv } from "./typechecker.ts";
import { formatType, type ModuleLoader, type PhantomType } from "./types.ts";
import { compileToBytecode } from "./compiler.ts";
import { PhantomVM } from "./vm.ts";
import {
  Interpreter,
  createGlobalRuntimeEnv,
  formatRuntimeValue,
  type FileDriver,
  type InterpreterOptions,
  type RuntimeEnv,
  type RuntimeValue,
} from "./interpreter.ts";

export { PhantomError, formatError, formatType, formatRuntimeValue };

export interface RunResult {
  lastValue: RuntimeValue;
  lastType: PhantomType;
  output: string[];
}

export function createNodeModuleLoader(): ModuleLoader {
  return (rawPath: string, fromDir: string) => {
    const withExt = extname(rawPath) === "" ? `${rawPath}.ph` : rawPath;
    const fullPath = resolve(fromDir, withExt);
    const source = readFileSync(fullPath, "utf8");
    return {
      id: fullPath,
      baseDir: dirname(fullPath),
      source,
    };
  };
}

export function readLineFromStdin(): string {
  const buf = Buffer.alloc(1);
  const bytes: number[] = [];
  while (true) {
    let n = 0;
    try {
      n = readSync(0, buf, 0, 1, null);
    } catch {
      break;
    }
    if (n === 0) break;
    const byte = buf[0]!;
    if (byte === 10) break;
    if (byte !== 13) bytes.push(byte);
  }
  return Buffer.from(bytes).toString("utf8");
}

const DEFAULT_NODE_LOADER = createNodeModuleLoader();

export function createNodeFileDriver(baseDir: string): FileDriver {
  return {
    readFile(filePath: string): string {
      return readFileSync(resolve(baseDir, filePath), "utf8");
    },
    writeFile(filePath: string, content: string): void {
      writeFileSync(resolve(baseDir, filePath), content, "utf8");
    },
  };
}

function withNodeDefaults(options: InterpreterOptions = {}): InterpreterOptions {
  const baseDir = options.baseDir ?? process.cwd();
  return {
    baseDir,
    moduleLoader: DEFAULT_NODE_LOADER,
    files: options.files ?? createNodeFileDriver(baseDir),
    promptWriter: (text: string) => process.stdout.write(text),
    stdin: readLineFromStdin,
    ...options,
  };
}

export function checkSource(source: string, options: TypeCheckOptions = {}): PhantomType {
  const tokens = tokenize(source);
  const program = parse(tokens);
  const checker = new TypeChecker({
    baseDir: process.cwd(),
    moduleLoader: DEFAULT_NODE_LOADER,
    ...options,
  });
  return checker.checkProgram(program);
}

export interface RunSourceOptions extends InterpreterOptions {
  engine?: "tree" | "vm";
}

export async function runSource(source: string, options: RunSourceOptions = {}): Promise<RunResult> {
  const output: string[] = [];
  const resolved = withNodeDefaults({
    ...options,
    stdout:
      options.stdout ??
      ((line: string) => {
        output.push(line);
      }),
  });

  const tokens = tokenize(source);
  const program = parse(tokens);
  const checker = new TypeChecker({
    baseDir: resolved.baseDir,
    moduleLoader: resolved.moduleLoader,
  });
  const lastType = checker.checkProgram(program);
  if (options.engine === "vm") {
    const chunk = compileToBytecode(program);
    const vm = new PhantomVM(resolved);
    const lastValue = await vm.run(chunk);
    return { lastValue, lastType, output };
  }
  const interpreter = new Interpreter(resolved);
  const lastValue = await interpreter.run(program);

  return { lastValue, lastType, output };
}

/**
 * Stateful Phantom session used by the interactive REPL.
 */
export class PhantomSession {
  private typeEnv: TypeEnv = createGlobalTypeEnv();
  private runtimeEnv: RuntimeEnv;
  private readonly checker: TypeChecker;
  private readonly interpreter: Interpreter;

  constructor(options: InterpreterOptions = {}) {
    const resolved = withNodeDefaults(options);
    this.checker = new TypeChecker({
      baseDir: resolved.baseDir,
      moduleLoader: resolved.moduleLoader,
    });
    this.runtimeEnv = createGlobalRuntimeEnv(resolved);
    this.interpreter = new Interpreter(resolved);
  }

  async eval(source: string): Promise<RunResult> {
    const tokens = tokenize(source);
    const program = parse(tokens);
    const nextTypeEnv = this.typeEnv.clone();
    const lastType = this.checker.checkProgram(program, nextTypeEnv);
    const nextRuntimeEnv = this.runtimeEnv.clone();
    const lastValue = await this.interpreter.run(program, nextRuntimeEnv);
    this.typeEnv = nextTypeEnv;
    this.runtimeEnv = nextRuntimeEnv;
    return { lastValue, lastType, output: [] };
  }

  typeOfExpr(exprSource: string): PhantomType {
    const tokens = tokenize(exprSource);
    const program = parse(tokens);
    if (program.statements.length !== 1 || program.statements[0]!.kind !== "ExprStmt") {
      throw new PhantomError("ParseError", ":type expects a single expression.", {
        line: 1,
        col: 1,
        length: 1,
      });
    }
    return this.checker.checkExpr(program.statements[0]!.expr, this.typeEnv.clone());
  }
}
