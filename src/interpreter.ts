import { PhantomError, type Span } from "./diagnostics.ts";
import { tokenize } from "./lexer.ts";
import { parse } from "./parser.ts";
import type { ModuleLoader } from "./types.ts";
import type { Expr, Program, Stmt } from "./ast.ts";

export type RuntimeValue =
  | { kind: "int"; value: number }
  | { kind: "float"; value: number }
  | { kind: "str"; value: string }
  | { kind: "bool"; value: boolean }
  | { kind: "void" }
  | { kind: "list"; elements: RuntimeValue[] }
  | { kind: "dict"; entries: Map<string, { key: RuntimeValue; value: RuntimeValue }> }
  | { kind: "record"; typeName: string; fields: Map<string, RuntimeValue> }
  | {
      kind: "fn";
      name: string;
      params: string[];
      body: Stmt[] | Expr;
      closure: RuntimeEnv;
      vmCall?: (args: RuntimeValue[]) => Promise<RuntimeValue>;
    }
  | {
      kind: "builtin";
      name: string;
      call: (args: RuntimeValue[], span: Span) => RuntimeValue | Promise<RuntimeValue>;
    };

export const V_VOID: RuntimeValue = { kind: "void" };

class ReturnSignal {
  readonly value: RuntimeValue;
  constructor(value: RuntimeValue) {
    this.value = value;
  }
}

class BreakSignal {}
class ContinueSignal {}

export class RuntimeEnv {
  private readonly values = new Map<string, RuntimeValue>();
  readonly parent: RuntimeEnv | null;

  constructor(parent: RuntimeEnv | null = null) {
    this.parent = parent;
  }

  define(name: string, value: RuntimeValue): void {
    this.values.set(name, value);
  }

  assign(name: string, value: RuntimeValue, span: Span): void {
    if (this.values.has(name)) {
      this.values.set(name, value);
      return;
    }
    if (this.parent) {
      this.parent.assign(name, value, span);
      return;
    }
    throw new PhantomError("RuntimeError", `Undefined variable '${name}'.`, span);
  }

  lookup(name: string, span: Span): RuntimeValue {
    const val = this.values.get(name);
    if (val !== undefined) return val;
    if (this.parent) return this.parent.lookup(name, span);
    throw new PhantomError("RuntimeError", `Undefined variable '${name}'.`, span);
  }

  exportOwnInto(target: RuntimeEnv): void {
    for (const [k, v] of this.values) {
      if (v.kind !== "builtin" || isRecordConstructor(v)) {
        target.define(k, v);
      }
    }
  }

  clone(): RuntimeEnv {
    const copy = new RuntimeEnv(this.parent ? this.parent.clone() : null);
    for (const [k, v] of this.values) {
      copy.values.set(k, v);
    }
    return copy;
  }
}

function isRecordConstructor(v: RuntimeValue): boolean {
  return v.kind === "builtin" && v.name.startsWith("record:");
}

export function formatRuntimeValue(val: RuntimeValue): string {
  switch (val.kind) {
    case "int":
    case "float":
      return String(val.value);
    case "str":
      return val.value;
    case "bool":
      return val.value ? "true" : "false";
    case "void":
      return "void";
    case "list":
      return `[${val.elements.map((e) => (e.kind === "str" ? JSON.stringify(e.value) : formatRuntimeValue(e))).join(", ")}]`;
    case "dict": {
      const pairs = [...val.entries.values()].map(
        ({ key, value }) =>
          `${key.kind === "str" ? JSON.stringify(key.value) : formatRuntimeValue(key)}: ${value.kind === "str" ? JSON.stringify(value.value) : formatRuntimeValue(value)}`,
      );
      return `{${pairs.join(", ")}}`;
    }
    case "record": {
      const entries = [...val.fields.entries()].map(
        ([k, v]) => `${k}: ${v.kind === "str" ? JSON.stringify(v.value) : formatRuntimeValue(v)}`,
      );
      return `${val.typeName}(${entries.join(", ")})`;
    }
    case "fn":
      return `<fn ${val.name}>`;
    case "builtin":
      return isRecordConstructor(val) ? `<record ${val.name.slice(7)}>` : `<builtin ${val.name}>`;
  }
}

export interface CanvasDriver {
  clear(color: string): void;
  rect(x: number, y: number, w: number, h: number, color: string): void;
  circle(x: number, y: number, r: number, color: string): void;
  line(x1: number, y1: number, x2: number, y2: number, color: string): void;
  text(x: number, y: number, msg: string, color: string): void;
  isKeyDown?(key: string): boolean;
}

export interface FileDriver {
  readFile(path: string): string;
  writeFile(path: string, content: string): void;
}

export interface InterpreterOptions {
  stdout?: (line: string) => void;
  promptWriter?: (text: string) => void;
  stdin?: (promptText: string) => string | Promise<string>;
  canvas?: CanvasDriver;
  files?: FileDriver;
  baseDir?: string;
  moduleLoader?: ModuleLoader;
  loadedModules?: Map<string, RuntimeEnv>;
  maxSteps?: number;
  yieldEverySteps?: number;
  shouldAbort?: () => boolean;
}

export function createGlobalRuntimeEnv(options: InterpreterOptions = {}): RuntimeEnv {
  const stdout = options.stdout ?? ((line: string) => console.log(line));
  const promptWriter = options.promptWriter ?? (() => {});
  const stdin =
    options.stdin ??
    (() => {
      throw new PhantomError("RuntimeError", "Input via ask() is not available in this environment.", {
        line: 1,
        col: 1,
        length: 1,
      });
    });
  const env = new RuntimeEnv();

  const register = (
    name: string,
    call: (args: RuntimeValue[], span: Span) => RuntimeValue | Promise<RuntimeValue>,
  ) => {
    env.define(name, { kind: "builtin", name, call });
  };

  register("print", (args) => {
    stdout(args.map(formatRuntimeValue).join(" "));
    return V_VOID;
  });

  register("ask", async (args) => {
    const promptText = args.length === 1 ? formatRuntimeValue(args[0]!) : "";
    if (promptText) {
      promptWriter(promptText);
    }
    const answer = await stdin(promptText);
    return { kind: "str", value: answer };
  });

  register("len", (args) => {
    const target = args[0]!;
    if (target.kind === "list") return { kind: "int", value: target.elements.length };
    if (target.kind === "dict") return { kind: "int", value: target.entries.size };
    if (target.kind === "str") return { kind: "int", value: target.value.length };
    return { kind: "int", value: 0 };
  });

  register("push", (args) => {
    const list = args[0]!;
    const item = args[1]!;
    if (list.kind === "list") {
      list.elements.push(item);
    }
    return V_VOID;
  });

  register("pop", (args, span) => {
    const list = args[0]!;
    if (list.kind === "list") {
      if (list.elements.length === 0) {
        throw new PhantomError("RuntimeError", "Cannot pop from an empty list.", span);
      }
      return list.elements.pop()!;
    }
    return V_VOID;
  });

  register("range", (args) => {
    const start = args.length === 2 ? (args[0] as { kind: "int"; value: number }).value : 0;
    const end =
      args.length === 2
        ? (args[1] as { kind: "int"; value: number }).value
        : (args[0] as { kind: "int"; value: number }).value;
    const elements: RuntimeValue[] = [];
    for (let i = start; i < end; i++) {
      elements.push({ kind: "int", value: i });
    }
    return { kind: "list", elements };
  });

  register("random", (args, span) => {
    if (args.length === 0) {
      return { kind: "float", value: Math.random() };
    }
    const min = (args[0] as { kind: "int"; value: number }).value;
    const max = (args[1] as { kind: "int"; value: number }).value;
    if (min > max) {
      throw new PhantomError("RuntimeError", `random(min, max) requires min <= max (got ${min} and ${max}).`, span);
    }
    return { kind: "int", value: Math.floor(Math.random() * (max - min + 1)) + min };
  });

  register("round", (args) => {
    const val = args[0]!;
    if (val.kind === "int") return val;
    if (val.kind === "float") return { kind: "int", value: Math.round(val.value) };
    return { kind: "int", value: 0 };
  });

  const minOrMax = (isMin: boolean) => (args: RuntimeValue[], span: Span): RuntimeValue => {
    if (args.length === 1) {
      const list = args[0]! as { kind: "list"; elements: RuntimeValue[] };
      if (list.elements.length === 0) {
        throw new PhantomError("RuntimeError", `Cannot take ${isMin ? "min" : "max"} of an empty list.`, span);
      }
      let best = list.elements[0]!;
      for (let i = 1; i < list.elements.length; i++) {
        const cur = list.elements[i]! as { kind: "int" | "float"; value: number };
        const bestNum = (best as { kind: "int" | "float"; value: number }).value;
        if (isMin ? cur.value < bestNum : cur.value > bestNum) {
          best = cur;
        }
      }
      return best;
    }
    const a = args[0]! as { kind: "int" | "float"; value: number };
    const b = args[1]! as { kind: "int" | "float"; value: number };
    return isMin ? (a.value <= b.value ? a : b) : a.value >= b.value ? a : b;
  };
  register("min", minOrMax(true));
  register("max", minOrMax(false));

  register("abs", (args) => {
    const val = args[0]!;
    if (val.kind === "int") return { kind: "int", value: Math.abs(val.value) };
    if (val.kind === "float") return { kind: "float", value: Math.abs(val.value) };
    return val;
  });

  register("sqrt", (args, span) => {
    const val = args[0]! as { kind: "int" | "float"; value: number };
    if (val.value < 0) {
      throw new PhantomError("RuntimeError", `Cannot take square root of negative number (${val.value}).`, span);
    }
    return { kind: "float", value: Math.sqrt(val.value) };
  });

  register("read_file", (args, span) => {
    if (!options.files) {
      throw new PhantomError("RuntimeError", "File reading is not available in this environment.", span);
    }
    const path = (args[0]! as { kind: "str"; value: string }).value;
    try {
      return { kind: "str", value: options.files.readFile(path) };
    } catch (err) {
      throw new PhantomError("RuntimeError", `Could not read file '${path}': ${(err as Error).message}`, span);
    }
  });

  register("write_file", (args, span) => {
    if (!options.files) {
      throw new PhantomError("RuntimeError", "File writing is not available in this environment.", span);
    }
    const path = (args[0]! as { kind: "str"; value: string }).value;
    const content = (args[1]! as { kind: "str"; value: string }).value;
    try {
      options.files.writeFile(path, content);
      return V_VOID;
    } catch (err) {
      throw new PhantomError("RuntimeError", `Could not write file '${path}': ${(err as Error).message}`, span);
    }
  });

  register("split", (args) => {
    const strVal = (args[0]! as { kind: "str"; value: string }).value;
    const sepVal = (args[1]! as { kind: "str"; value: string }).value;
    return {
      kind: "list",
      elements: strVal.split(sepVal).map((s) => ({ kind: "str", value: s })),
    };
  });

  register("join", (args) => {
    const listVal = (args[0]! as { kind: "list"; elements: RuntimeValue[] }).elements;
    const sepVal = (args[1]! as { kind: "str"; value: string }).value;
    return {
      kind: "str",
      value: listVal.map((e) => (e as { kind: "str"; value: string }).value).join(sepVal),
    };
  });

  register("trim", (args) => ({
    kind: "str",
    value: (args[0]! as { kind: "str"; value: string }).value.trim(),
  }));

  register("upper", (args) => ({
    kind: "str",
    value: (args[0]! as { kind: "str"; value: string }).value.toUpperCase(),
  }));

  register("lower", (args) => ({
    kind: "str",
    value: (args[0]! as { kind: "str"; value: string }).value.toLowerCase(),
  }));

  register("contains", (args) => {
    const container = args[0]!;
    const item = args[1]!;
    if (container.kind === "str" && item.kind === "str") {
      return { kind: "bool", value: container.value.includes(item.value) };
    }
    if (container.kind === "list") {
      return { kind: "bool", value: container.elements.some((el) => runtimeEqual(el, item)) };
    }
    if (container.kind === "dict") {
      return { kind: "bool", value: container.entries.has(dictKeyFor(item)) };
    }
    return { kind: "bool", value: false };
  });

  register("has_key", (args) => {
    const dict = args[0]! as { kind: "dict"; entries: Map<string, { key: RuntimeValue; value: RuntimeValue }> };
    return { kind: "bool", value: dict.entries.has(dictKeyFor(args[1]!)) };
  });

  register("keys", (args) => {
    const dict = args[0]! as { kind: "dict"; entries: Map<string, { key: RuntimeValue; value: RuntimeValue }> };
    return { kind: "list", elements: [...dict.entries.values()].map((e) => e.key) };
  });

  register("values", (args) => {
    const dict = args[0]! as { kind: "dict"; entries: Map<string, { key: RuntimeValue; value: RuntimeValue }> };
    return { kind: "list", elements: [...dict.entries.values()].map((e) => e.value) };
  });

  register("remove", (args) => {
    const dict = args[0]! as { kind: "dict"; entries: Map<string, { key: RuntimeValue; value: RuntimeValue }> };
    return { kind: "bool", value: dict.entries.delete(dictKeyFor(args[1]!)) };
  });

  const requireCanvas = (span: Span): CanvasDriver => {
    if (!options.canvas) {
      throw new PhantomError("RuntimeError", "2D canvas drawing is only available in the Playground.", span);
    }
    return options.canvas;
  };

  register("clear_screen", (args, span) => {
    requireCanvas(span).clear((args[0]! as { kind: "str"; value: string }).value);
    return V_VOID;
  });

  register("draw_rect", (args, span) => {
    requireCanvas(span).rect(
      (args[0]! as { kind: "int"; value: number }).value,
      (args[1]! as { kind: "int"; value: number }).value,
      (args[2]! as { kind: "int"; value: number }).value,
      (args[3]! as { kind: "int"; value: number }).value,
      (args[4]! as { kind: "str"; value: string }).value,
    );
    return V_VOID;
  });

  register("draw_circle", (args, span) => {
    requireCanvas(span).circle(
      (args[0]! as { kind: "int"; value: number }).value,
      (args[1]! as { kind: "int"; value: number }).value,
      (args[2]! as { kind: "int"; value: number }).value,
      (args[3]! as { kind: "str"; value: string }).value,
    );
    return V_VOID;
  });

  register("draw_line", (args, span) => {
    requireCanvas(span).line(
      (args[0]! as { kind: "int"; value: number }).value,
      (args[1]! as { kind: "int"; value: number }).value,
      (args[2]! as { kind: "int"; value: number }).value,
      (args[3]! as { kind: "int"; value: number }).value,
      (args[4]! as { kind: "str"; value: string }).value,
    );
    return V_VOID;
  });

  register("draw_text", (args, span) => {
    requireCanvas(span).text(
      (args[0]! as { kind: "int"; value: number }).value,
      (args[1]! as { kind: "int"; value: number }).value,
      (args[2]! as { kind: "str"; value: string }).value,
      (args[3]! as { kind: "str"; value: string }).value,
    );
    return V_VOID;
  });

  register("wait", async (args) => {
    const ms = Math.max(0, (args[0]! as { kind: "int"; value: number }).value);
    await new Promise<void>((resolveWait) => setTimeout(resolveWait, ms));
    return V_VOID;
  });

  register("key_down", (args) => {
    const key = (args[0]! as { kind: "str"; value: string }).value;
    return { kind: "bool", value: options.canvas?.isKeyDown?.(key) ?? false };
  });

  const toStr = (args: RuntimeValue[]): RuntimeValue => ({
    kind: "str",
    value: formatRuntimeValue(args[0]!),
  });
  register("str", toStr);
  register("text", toStr);

  const toWhole = (args: RuntimeValue[], span: Span): RuntimeValue => {
    const val = args[0]!;
    if (val.kind === "int") return val;
    if (val.kind === "float") return { kind: "int", value: Math.trunc(val.value) };
    if (val.kind === "bool") return { kind: "int", value: val.value ? 1 : 0 };
    if (val.kind === "str") {
      const parsed = Number.parseInt(val.value.trim(), 10);
      if (Number.isNaN(parsed) || !/^[+-]?\d+$/.test(val.value.trim())) {
        throw new PhantomError("RuntimeError", `Cannot parse '${val.value}' as whole number.`, span);
      }
      return { kind: "int", value: parsed };
    }
    throw new PhantomError("RuntimeError", `Cannot convert '${val.kind}' to whole number.`, span);
  };
  register("int", toWhole);
  register("whole", toWhole);

  const toDecimal = (args: RuntimeValue[], span: Span): RuntimeValue => {
    const val = args[0]!;
    if (val.kind === "float") return val;
    if (val.kind === "int") return { kind: "float", value: val.value };
    if (val.kind === "str") {
      const trimmed = val.value.trim();
      const parsed = Number(trimmed);
      if (trimmed.length === 0 || Number.isNaN(parsed)) {
        throw new PhantomError("RuntimeError", `Cannot parse '${val.value}' as decimal.`, span);
      }
      return { kind: "float", value: parsed };
    }
    throw new PhantomError("RuntimeError", `Cannot convert '${val.kind}' to decimal.`, span);
  };
  register("float", toDecimal);
  register("decimal", toDecimal);

  register("type_of", (args) => {
    const val = args[0]!;
    if (val.kind === "record") return { kind: "str", value: val.typeName };
    const k = val.kind;
    const friendly = k === "int" ? "whole" : k === "float" ? "decimal" : k === "str" ? "text" : k;
    return { kind: "str", value: friendly };
  });

  register("clock", () => ({ kind: "float", value: performance.now() / 1000 }));

  return env;
}

export class Interpreter {
  private readonly globalEnv: RuntimeEnv;
  private readonly options: InterpreterOptions;
  private readonly baseDir: string;
  private readonly moduleLoader: ModuleLoader | undefined;
  private readonly loadedModules: Map<string, RuntimeEnv>;
  private readonly maxSteps: number | undefined;
  private readonly yieldEverySteps: number | undefined;
  private readonly shouldAbort: (() => boolean) | undefined;
  private steps = 0;

  constructor(options: InterpreterOptions = {}) {
    this.options = options;
    this.baseDir = options.baseDir ?? ".";
    this.moduleLoader = options.moduleLoader;
    this.loadedModules = options.loadedModules ?? new Map();
    this.maxSteps = options.maxSteps;
    this.yieldEverySteps = options.yieldEverySteps;
    this.shouldAbort = options.shouldAbort;
    this.globalEnv = createGlobalRuntimeEnv(options);
  }

  async run(program: Program, env: RuntimeEnv = this.globalEnv): Promise<RuntimeValue> {
    let last: RuntimeValue = V_VOID;
    for (const stmt of program.statements) {
      last = await this.execStmt(stmt, env);
    }
    return last;
  }

  private async execBlock(stmts: Stmt[], env: RuntimeEnv): Promise<void> {
    for (const stmt of stmts) {
      await this.execStmt(stmt, env);
    }
  }

  private async execStmt(stmt: Stmt, env: RuntimeEnv): Promise<RuntimeValue> {
    if (this.shouldAbort?.()) {
      throw new PhantomError("RuntimeError", "Program stopped.", stmt.span);
    }
    this.steps++;
    if (this.maxSteps !== undefined && this.steps > this.maxSteps) {
      throw new PhantomError(
        "RuntimeError",
        `Stopped after ${this.maxSteps} steps (possible infinite loop).`,
        stmt.span,
      );
    }
    if (this.yieldEverySteps && this.steps % this.yieldEverySteps === 0) {
      await new Promise<void>((r) => setTimeout(r, 0));
    }
    switch (stmt.kind) {
      case "LetStmt": {
        const val = await this.evalExpr(stmt.value, env);
        env.define(stmt.name, val);
        return V_VOID;
      }

      case "AssignStmt": {
        const val = await this.evalExpr(stmt.value, env);
        if (stmt.target.kind === "VarTarget") {
          env.assign(stmt.target.name, val, stmt.target.span);
          return V_VOID;
        }
        if (stmt.target.kind === "FieldTarget") {
          const obj = await this.evalExpr(stmt.target.object, env);
          if (obj.kind !== "record" || !obj.fields.has(stmt.target.field)) {
            throw new PhantomError("RuntimeError", `Invalid field assignment '${stmt.target.field}'.`, stmt.target.span);
          }
          obj.fields.set(stmt.target.field, val);
          return V_VOID;
        }
        const obj = await this.evalExpr(stmt.target.object, env);
        const idx = await this.evalExpr(stmt.target.index, env);
        if (obj.kind === "dict") {
          obj.entries.set(dictKeyFor(idx), { key: idx, value: val });
          return V_VOID;
        }
        if (obj.kind !== "list" || idx.kind !== "int") {
          throw new PhantomError("RuntimeError", "Invalid index assignment.", stmt.target.span);
        }
        if (idx.value < 0 || idx.value >= obj.elements.length) {
          throw new PhantomError(
            "RuntimeError",
            `List index ${idx.value} out of bounds for length ${obj.elements.length}.`,
            stmt.target.index.span,
          );
        }
        obj.elements[idx.value] = val;
        return V_VOID;
      }

      case "RecordStmt": {
        const fieldNames = stmt.fields.map((f) => f.name);
        const typeName = stmt.name;
        env.define(typeName, {
          kind: "builtin",
          name: `record:${typeName}`,
          call: (args) => {
            const fields = new Map<string, RuntimeValue>();
            fieldNames.forEach((fName, idx) => {
              fields.set(fName, args[idx]!);
            });
            return { kind: "record", typeName, fields };
          },
        });
        return V_VOID;
      }

      case "ImportStmt": {
        if (!this.moduleLoader) {
          throw new PhantomError("RuntimeError", "Module imports are not available in this environment.", stmt.span);
        }
        const loaded = this.moduleLoader(stmt.path, this.baseDir);
        const cached = this.loadedModules.get(loaded.id);
        if (cached) {
          cached.exportOwnInto(env);
          return V_VOID;
        }
        const tokens = tokenize(loaded.source);
        const program = parse(tokens);
        const modEnv = createGlobalRuntimeEnv(this.options);
        this.loadedModules.set(loaded.id, modEnv);
        const subInterpreter = new Interpreter({
          ...this.options,
          baseDir: loaded.baseDir,
          moduleLoader: this.moduleLoader,
          loadedModules: this.loadedModules,
        });
        await subInterpreter.run(program, modEnv);
        modEnv.exportOwnInto(env);
        return V_VOID;
      }

      case "FnStmt": {
        env.define(stmt.name, {
          kind: "fn",
          name: stmt.name,
          params: stmt.params.map((p) => p.name),
          body: stmt.body,
          closure: env,
        });
        return V_VOID;
      }

      case "IfStmt": {
        const cond = await this.evalExpr(stmt.condition, env);
        if (cond.kind === "bool" && cond.value) {
          await this.execBlock(stmt.thenBody, new RuntimeEnv(env));
          return V_VOID;
        }
        for (const elif of stmt.elifs) {
          const elifCond = await this.evalExpr(elif.condition, env);
          if (elifCond.kind === "bool" && elifCond.value) {
            await this.execBlock(elif.body, new RuntimeEnv(env));
            return V_VOID;
          }
        }
        if (stmt.elseBody) {
          await this.execBlock(stmt.elseBody, new RuntimeEnv(env));
        }
        return V_VOID;
      }

      case "TryStmt": {
        try {
          await this.execBlock(stmt.tryBody, new RuntimeEnv(env));
        } catch (err) {
          if (err instanceof PhantomError && err.phase === "RuntimeError" && !this.shouldAbort?.()) {
            const catchEnv = new RuntimeEnv(env);
            if (stmt.catchVar) {
              catchEnv.define(stmt.catchVar, { kind: "str", value: err.message });
            }
            await this.execBlock(stmt.catchBody, catchEnv);
          } else {
            throw err;
          }
        }
        return V_VOID;
      }

      case "WhenStmt": {
        const subject = await this.evalExpr(stmt.subject, env);
        for (const arm of stmt.arms) {
          let matched = false;
          for (const pat of arm.patterns) {
            const patVal = await this.evalExpr(pat, env);
            if (runtimeEqual(subject, patVal)) {
              matched = true;
              break;
            }
            if (patVal.kind === "list" && patVal.elements.some((el) => runtimeEqual(subject, el))) {
              matched = true;
              break;
            }
          }
          if (matched) {
            await this.execBlock(arm.body, new RuntimeEnv(env));
            return V_VOID;
          }
        }
        if (stmt.elseBody) {
          await this.execBlock(stmt.elseBody, new RuntimeEnv(env));
        }
        return V_VOID;
      }

      case "WhileStmt": {
        while (true) {
          const cond = await this.evalExpr(stmt.condition, env);
          if (cond.kind !== "bool" || !cond.value) break;
          try {
            await this.execBlock(stmt.body, new RuntimeEnv(env));
          } catch (signal) {
            if (signal instanceof BreakSignal) break;
            if (signal instanceof ContinueSignal) continue;
            throw signal;
          }
        }
        return V_VOID;
      }

      case "ForStmt": {
        const iterable = await this.evalExpr(stmt.iterable, env);
        const items: RuntimeValue[] =
          iterable.kind === "list"
            ? iterable.elements
            : iterable.kind === "dict"
              ? [...iterable.entries.values()].map((e) => e.key)
              : iterable.kind === "str"
                ? [...iterable.value].map((ch) => ({ kind: "str", value: ch }))
                : [];

        for (const item of items) {
          const loopEnv = new RuntimeEnv(env);
          loopEnv.define(stmt.varName, item);
          try {
            await this.execBlock(stmt.body, loopEnv);
          } catch (signal) {
            if (signal instanceof BreakSignal) break;
            if (signal instanceof ContinueSignal) continue;
            throw signal;
          }
        }
        return V_VOID;
      }

      case "RepeatStmt": {
        const countVal = await this.evalExpr(stmt.count, env);
        if (countVal.kind !== "int") {
          throw new PhantomError("RuntimeError", "Repeat count must be a whole number.", stmt.count.span);
        }
        for (let iter = 0; iter < countVal.value; iter++) {
          try {
            await this.execBlock(stmt.body, new RuntimeEnv(env));
          } catch (signal) {
            if (signal instanceof BreakSignal) break;
            if (signal instanceof ContinueSignal) continue;
            throw signal;
          }
        }
        return V_VOID;
      }

      case "ReturnStmt": {
        const val = stmt.value ? await this.evalExpr(stmt.value, env) : V_VOID;
        throw new ReturnSignal(val);
      }

      case "BreakStmt":
        throw new BreakSignal();

      case "ContinueStmt":
        throw new ContinueSignal();

      case "ExprStmt":
        return await this.evalExpr(stmt.expr, env);
    }
  }

  private async evalExpr(expr: Expr, env: RuntimeEnv): Promise<RuntimeValue> {
    switch (expr.kind) {
      case "IntLit":
        return { kind: "int", value: expr.value };
      case "FloatLit":
        return { kind: "float", value: expr.value };
      case "StringLit":
        return { kind: "str", value: expr.value };
      case "InterpStringExpr": {
        let result = "";
        for (const part of expr.parts) {
          if (part.kind === "lit") {
            result += part.value;
          } else {
            result += formatRuntimeValue(await this.evalExpr(part.expr, env));
          }
        }
        return { kind: "str", value: result };
      }
      case "BoolLit":
        return { kind: "bool", value: expr.value };
      case "IdentExpr":
        return env.lookup(expr.name, expr.span);
      case "RangeExpr": {
        const startVal = await this.evalExpr(expr.start, env);
        const endVal = await this.evalExpr(expr.end, env);
        if (startVal.kind !== "int" || endVal.kind !== "int") {
          throw new PhantomError("RuntimeError", "Range bounds must be whole numbers.", expr.span);
        }
        const elements: RuntimeValue[] = [];
        for (let n = startVal.value; n <= endVal.value; n++) {
          elements.push({ kind: "int", value: n });
        }
        return { kind: "list", elements };
      }
      case "ListExpr": {
        const elements: RuntimeValue[] = [];
        for (const e of expr.elements) {
          elements.push(await this.evalExpr(e, env));
        }
        return { kind: "list", elements };
      }
      case "DictExpr": {
        const entries = new Map<string, { key: RuntimeValue; value: RuntimeValue }>();
        for (const entry of expr.entries) {
          const k = await this.evalExpr(entry.key, env);
          const v = await this.evalExpr(entry.value, env);
          entries.set(dictKeyFor(k), { key: k, value: v });
        }
        return { kind: "dict", entries };
      }

      case "LambdaExpr":
        return {
          kind: "fn",
          name: "<lambda>",
          params: expr.params.map((p) => p.name),
          body: expr.body,
          closure: env,
        };

      case "UnaryExpr": {
        const right = await this.evalExpr(expr.right, env);
        if (expr.op === "-") {
          if (right.kind === "int") return { kind: "int", value: -right.value };
          if (right.kind === "float") return { kind: "float", value: -right.value };
        }
        if (expr.op === "not" && right.kind === "bool") {
          return { kind: "bool", value: !right.value };
        }
        throw new PhantomError("RuntimeError", `Invalid unary operand for '${expr.op}'.`, expr.span);
      }

      case "BinaryExpr": {
        if (expr.op === "and") {
          const left = await this.evalExpr(expr.left, env);
          if (left.kind === "bool" && !left.value) return { kind: "bool", value: false };
          return await this.evalExpr(expr.right, env);
        }
        if (expr.op === "or") {
          const left = await this.evalExpr(expr.left, env);
          if (left.kind === "bool" && left.value) return { kind: "bool", value: true };
          return await this.evalExpr(expr.right, env);
        }

        const left = await this.evalExpr(expr.left, env);
        const right = await this.evalExpr(expr.right, env);

        if (expr.op === "==") {
          return { kind: "bool", value: runtimeEqual(left, right) };
        }
        if (expr.op === "!=") {
          return { kind: "bool", value: !runtimeEqual(left, right) };
        }

        if (left.kind === "str" && right.kind === "str") {
          switch (expr.op) {
            case "+":
              return { kind: "str", value: left.value + right.value };
            case "<":
              return { kind: "bool", value: left.value < right.value };
            case "<=":
              return { kind: "bool", value: left.value <= right.value };
            case ">":
              return { kind: "bool", value: left.value > right.value };
            case ">=":
              return { kind: "bool", value: left.value >= right.value };
          }
        }

        if (left.kind === "list" && right.kind === "list" && expr.op === "+") {
          return { kind: "list", elements: [...left.elements, ...right.elements] };
        }

        if ((left.kind === "int" && right.kind === "int") || (left.kind === "float" && right.kind === "float")) {
          const numKind = left.kind;
          switch (expr.op) {
            case "+":
              return { kind: numKind, value: left.value + right.value };
            case "-":
              return { kind: numKind, value: left.value - right.value };
            case "*":
              return { kind: numKind, value: left.value * right.value };
            case "/":
              if (right.value === 0) {
                throw new PhantomError("RuntimeError", "Division by zero.", expr.right.span);
              }
              return numKind === "int"
                ? { kind: "int", value: Math.trunc(left.value / right.value) }
                : { kind: "float", value: left.value / right.value };
            case "%":
              if (right.value === 0) {
                throw new PhantomError("RuntimeError", "Modulo by zero.", expr.right.span);
              }
              return { kind: "int", value: left.value % right.value };
            case "<":
              return { kind: "bool", value: left.value < right.value };
            case "<=":
              return { kind: "bool", value: left.value <= right.value };
            case ">":
              return { kind: "bool", value: left.value > right.value };
            case ">=":
              return { kind: "bool", value: left.value >= right.value };
          }
        }

        throw new PhantomError("RuntimeError", `Unsupported operation '${expr.op}'.`, expr.span);
      }

      case "IndexExpr": {
        const obj = await this.evalExpr(expr.object, env);
        const idx = await this.evalExpr(expr.index, env);
        if (obj.kind === "dict") {
          const found = obj.entries.get(dictKeyFor(idx));
          if (!found) {
            throw new PhantomError(
              "RuntimeError",
              `Key '${formatRuntimeValue(idx)}' not found in dict.`,
              expr.index.span,
            );
          }
          return found.value;
        }
        if (idx.kind !== "int") {
          throw new PhantomError("RuntimeError", "Index must be whole.", expr.index.span);
        }
        if (obj.kind === "list") {
          if (idx.value < 0 || idx.value >= obj.elements.length) {
            throw new PhantomError(
              "RuntimeError",
              `List index ${idx.value} out of bounds for length ${obj.elements.length}.`,
              expr.index.span,
            );
          }
          return obj.elements[idx.value]!;
        }
        if (obj.kind === "str") {
          if (idx.value < 0 || idx.value >= obj.value.length) {
            throw new PhantomError(
              "RuntimeError",
              `String index ${idx.value} out of bounds for length ${obj.value.length}.`,
              expr.index.span,
            );
          }
          return { kind: "str", value: obj.value[idx.value]! };
        }
        throw new PhantomError("RuntimeError", "Cannot index value.", expr.object.span);
      }

      case "FieldExpr": {
        const obj = await this.evalExpr(expr.object, env);
        if (obj.kind !== "record" || !obj.fields.has(expr.field)) {
          throw new PhantomError("RuntimeError", `Cannot read field '${expr.field}'.`, expr.span);
        }
        return obj.fields.get(expr.field)!;
      }

      case "CallExpr": {
        const callee = await this.evalExpr(expr.callee, env);
        const args: RuntimeValue[] = [];
        for (const a of expr.args) {
          args.push(await this.evalExpr(a, env));
        }
        if (callee.kind === "builtin") {
          return await callee.call(args, expr.span);
        }
        if (callee.kind === "fn") {
          const fnEnv = new RuntimeEnv(callee.closure);
          callee.params.forEach((paramName, idx) => {
            fnEnv.define(paramName, args[idx]!);
          });
          if (!Array.isArray(callee.body)) {
            return await this.evalExpr(callee.body, fnEnv);
          }
          try {
            await this.execBlock(callee.body, fnEnv);
            return V_VOID;
          } catch (signal) {
            if (signal instanceof ReturnSignal) {
              return signal.value;
            }
            throw signal;
          }
        }
        throw new PhantomError("RuntimeError", "Target is not callable.", expr.callee.span);
      }
    }
  }
}

export function dictKeyFor(val: RuntimeValue): string {
  switch (val.kind) {
    case "int":
    case "float":
    case "str":
    case "bool":
      return `${val.kind}:${String(val.value)}`;
    default:
      return `${val.kind}:${formatRuntimeValue(val)}`;
  }
}

export function runtimeEqual(a: RuntimeValue, b: RuntimeValue): boolean {
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case "int":
    case "float":
    case "str":
    case "bool":
      return a.value === (b as typeof a).value;
    case "void":
      return true;
    case "list": {
      const other = b as typeof a;
      return (
        a.elements.length === other.elements.length &&
        a.elements.every((el, idx) => runtimeEqual(el, other.elements[idx]!))
      );
    }
    case "dict": {
      const other = b as typeof a;
      if (a.entries.size !== other.entries.size) return false;
      for (const [k, entry] of a.entries) {
        const otherEntry = other.entries.get(k);
        if (!otherEntry || !runtimeEqual(entry.value, otherEntry.value)) return false;
      }
      return true;
    }
    case "record": {
      const other = b as typeof a;
      if (a.typeName !== other.typeName || a.fields.size !== other.fields.size) return false;
      for (const [k, v] of a.fields) {
        const otherVal = other.fields.get(k);
        if (!otherVal || !runtimeEqual(v, otherVal)) return false;
      }
      return true;
    }
    case "fn":
    case "builtin":
      return a === b;
  }
}
