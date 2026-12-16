import { PhantomError, formatError } from "./diagnostics.ts";
import { tokenize } from "./lexer.ts";
import { parse } from "./parser.ts";
import { TypeChecker, type TypeCheckOptions } from "./typechecker.ts";
import { formatType, type ModuleLoader, type PhantomType } from "./types.ts";
import { compileToBytecode } from "./compiler.ts";
import { PhantomVM } from "./vm.ts";
import {
  Interpreter,
  formatRuntimeValue,
  type InterpreterOptions,
  type RuntimeValue,
} from "./interpreter.ts";

export { PhantomError, formatError, formatType, formatRuntimeValue };

export interface CoreRunResult {
  lastValue: RuntimeValue;
  lastType: PhantomType;
  output: string[];
}

export function createMemoryModuleLoader(files: Record<string, string>): ModuleLoader {
  return (rawPath: string) => {
    const normalized = rawPath.replace(/^\.\//, "");
    const withExt = normalized.endsWith(".ph") ? normalized : `${normalized}.ph`;
    const source = files[normalized] ?? files[withExt];
    if (source === undefined) {
      throw new Error(`Module '${rawPath}' is not bundled in this offline workspace.`);
    }
    return { id: withExt, baseDir: ".", source };
  };
}

export function checkCore(source: string, options: TypeCheckOptions = {}): PhantomType {
  const tokens = tokenize(source);
  const program = parse(tokens);
  const checker = new TypeChecker(options);
  return checker.checkProgram(program);
}

export interface CoreRunOptions extends InterpreterOptions {
  engine?: "tree" | "vm";
}

export async function runCore(source: string, options: CoreRunOptions = {}): Promise<CoreRunResult> {
  const output: string[] = [];
  const stdout =
    options.stdout ??
    ((line: string) => {
      output.push(line);
    });

  const tokens = tokenize(source);
  const program = parse(tokens);
  const checker = new TypeChecker({
    baseDir: options.baseDir,
    moduleLoader: options.moduleLoader,
  });
  const lastType = checker.checkProgram(program);

  if (options.engine === "vm") {
    const chunk = compileToBytecode(program);
    const vm = new PhantomVM({ ...options, stdout });
    const lastValue = await vm.run(chunk);
    return { lastValue, lastType, output };
  }

  const interpreter = new Interpreter({ ...options, stdout });
  const lastValue = await interpreter.run(program);

  return { lastValue, lastType, output };
}
