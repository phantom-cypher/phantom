import { PhantomError } from "./diagnostics.ts";
import { tokenize } from "./lexer.ts";
import { parse } from "./parser.ts";
import { compileToBytecode } from "./compiler.ts";
import type { BytecodeChunk, FnProto } from "./bytecode.ts";
import {
  RuntimeEnv,
  V_VOID,
  createGlobalRuntimeEnv,
  dictKeyFor,
  formatRuntimeValue,
  runtimeEqual,
  type InterpreterOptions,
  type RuntimeValue,
} from "./interpreter.ts";

// Note: Reuses RuntimeEnv, built-ins, and RuntimeValue representation so VM
// values and tree-walker values are 100% interchangeable.

interface TryHandler {
  catchTarget: number;
  catchVar: string | null;
  stackHeight: number;
  env: RuntimeEnv;
}

type VmValue =
  | RuntimeValue
  | { kind: "vm_fn"; proto: FnProto; closure: RuntimeEnv }
  | { kind: "vm_iter"; items: RuntimeValue[]; index: number }
  | { kind: "vm_repeat"; remaining: number };

export class PhantomVM {
  private readonly globalEnv: RuntimeEnv;
  private readonly options: InterpreterOptions;
  private readonly baseDir: string;
  private readonly loadedModules: Map<string, RuntimeEnv>;
  private readonly maxSteps: number | undefined;
  private readonly yieldEverySteps: number | undefined;
  private readonly shouldAbort: (() => boolean) | undefined;
  private steps = 0;

  constructor(options: InterpreterOptions = {}) {
    this.options = options;
    this.baseDir = options.baseDir ?? ".";
    this.loadedModules = options.loadedModules ?? new Map();
    this.maxSteps = options.maxSteps;
    this.yieldEverySteps = options.yieldEverySteps;
    this.shouldAbort = options.shouldAbort;
    this.globalEnv = createGlobalRuntimeEnv(options);
  }

  async run(chunk: BytecodeChunk, env: RuntimeEnv = this.globalEnv): Promise<RuntimeValue> {
    return await this.executeChunk(chunk, env);
  }

  private async executeChunk(chunk: BytecodeChunk, initialEnv: RuntimeEnv): Promise<RuntimeValue> {
    const stack: VmValue[] = [];
    const handlers: TryHandler[] = [];
    let env = initialEnv;
    let ip = 0;

    const pop = (): VmValue => stack.pop()!;

    while (ip < chunk.instructions.length) {
      const inst = chunk.instructions[ip++]!;

      if (this.shouldAbort?.()) {
        throw new PhantomError("RuntimeError", "Program stopped.", inst.span);
      }
      this.steps++;
      if (this.maxSteps !== undefined && this.steps > this.maxSteps) {
        throw new PhantomError(
          "RuntimeError",
          `Stopped after ${this.maxSteps} steps (possible infinite loop).`,
          inst.span,
        );
      }
      if (this.yieldEverySteps && this.steps % this.yieldEverySteps === 0) {
        await new Promise<void>((r) => setTimeout(r, 0));
      }

      try {
        switch (inst.op) {
          case "PUSH_INT":
            stack.push({ kind: "int", value: inst.value });
            break;
          case "PUSH_FLOAT":
            stack.push({ kind: "float", value: inst.value });
            break;
          case "PUSH_STR":
            stack.push({ kind: "str", value: inst.value });
            break;
          case "PUSH_BOOL":
            stack.push({ kind: "bool", value: inst.value });
            break;
          case "PUSH_VOID":
            stack.push(V_VOID);
            break;
          case "POP":
            stack.pop();
            break;
          case "DUP":
            stack.push(stack[stack.length - 1]!);
            break;
          case "PUSH_SCOPE":
            env = new RuntimeEnv(env);
            break;
          case "POP_SCOPE":
            env = env.parent ?? env;
            break;
          case "DEFINE_VAR":
            env.define(inst.name, pop() as RuntimeValue);
            break;
          case "LOAD_VAR":
            stack.push(env.lookup(inst.name, inst.span));
            break;
          case "STORE_VAR":
            env.assign(inst.name, pop() as RuntimeValue, inst.span);
            break;

          case "BUILD_LIST": {
            const items = stack.splice(stack.length - inst.count, inst.count) as RuntimeValue[];
            stack.push({ kind: "list", elements: items });
            break;
          }
          case "BUILD_DICT": {
            const raw = stack.splice(stack.length - inst.count * 2, inst.count * 2) as RuntimeValue[];
            const entries = new Map<string, { key: RuntimeValue; value: RuntimeValue }>();
            for (let i = 0; i < raw.length; i += 2) {
              const k = raw[i]!;
              const v = raw[i + 1]!;
              entries.set(dictKeyFor(k), { key: k, value: v });
            }
            stack.push({ kind: "dict", entries });
            break;
          }
          case "BUILD_RANGE": {
            const end = pop() as RuntimeValue;
            const start = pop() as RuntimeValue;
            if (start.kind !== "int" || end.kind !== "int") {
              throw new PhantomError("RuntimeError", "Range bounds must be whole numbers.", inst.span);
            }
            const elements: RuntimeValue[] = [];
            for (let n = start.value; n <= end.value; n++) {
              elements.push({ kind: "int", value: n });
            }
            stack.push({ kind: "list", elements });
            break;
          }
          case "FORMAT_INTERP": {
            const parts = stack.splice(stack.length - inst.count, inst.count) as RuntimeValue[];
            stack.push({ kind: "str", value: parts.map(formatRuntimeValue).join("") });
            break;
          }

          case "INDEX_GET": {
            const idx = pop() as RuntimeValue;
            const obj = pop() as RuntimeValue;
            if (obj.kind === "dict") {
              const found = obj.entries.get(dictKeyFor(idx));
              if (!found) {
                throw new PhantomError(
                  "RuntimeError",
                  `Key '${formatRuntimeValue(idx)}' not found in dict.`,
                  inst.span,
                );
              }
              stack.push(found.value);
              break;
            }
            if (idx.kind !== "int") {
              throw new PhantomError("RuntimeError", "Index must be whole.", inst.span);
            }
            if (obj.kind === "list") {
              if (idx.value < 0 || idx.value >= obj.elements.length) {
                throw new PhantomError(
                  "RuntimeError",
                  `List index ${idx.value} out of bounds for length ${obj.elements.length}.`,
                  inst.span,
                );
              }
              stack.push(obj.elements[idx.value]!);
              break;
            }
            if (obj.kind === "str") {
              if (idx.value < 0 || idx.value >= obj.value.length) {
                throw new PhantomError(
                  "RuntimeError",
                  `String index ${idx.value} out of bounds for length ${obj.value.length}.`,
                  inst.span,
                );
              }
              stack.push({ kind: "str", value: obj.value[idx.value]! });
              break;
            }
            throw new PhantomError("RuntimeError", "Cannot index value.", inst.span);
          }

          case "INDEX_SET": {
            const val = pop() as RuntimeValue;
            const idx = pop() as RuntimeValue;
            const obj = pop() as RuntimeValue;
            if (obj.kind === "dict") {
              obj.entries.set(dictKeyFor(idx), { key: idx, value: val });
              break;
            }
            if (obj.kind !== "list" || idx.kind !== "int") {
              throw new PhantomError("RuntimeError", "Invalid index assignment.", inst.span);
            }
            if (idx.value < 0 || idx.value >= obj.elements.length) {
              throw new PhantomError(
                "RuntimeError",
                `List index ${idx.value} out of bounds for length ${obj.elements.length}.`,
                inst.span,
              );
            }
            obj.elements[idx.value] = val;
            break;
          }

          case "FIELD_GET": {
            const obj = pop() as RuntimeValue;
            if (obj.kind !== "record" || !obj.fields.has(inst.field)) {
              throw new PhantomError("RuntimeError", `Cannot read field '${inst.field}'.`, inst.span);
            }
            stack.push(obj.fields.get(inst.field)!);
            break;
          }

          case "FIELD_SET": {
            const val = pop() as RuntimeValue;
            const obj = pop() as RuntimeValue;
            if (obj.kind !== "record" || !obj.fields.has(inst.field)) {
              throw new PhantomError("RuntimeError", `Invalid field assignment '${inst.field}'.`, inst.span);
            }
            obj.fields.set(inst.field, val);
            break;
          }

          case "UNARY_NEG": {
            const v = pop() as RuntimeValue;
            if (v.kind === "int") stack.push({ kind: "int", value: -v.value });
            else if (v.kind === "float") stack.push({ kind: "float", value: -v.value });
            else throw new PhantomError("RuntimeError", "Invalid unary '-'.", inst.span);
            break;
          }
          case "UNARY_NOT": {
            const v = pop() as RuntimeValue;
            if (v.kind === "bool") stack.push({ kind: "bool", value: !v.value });
            else throw new PhantomError("RuntimeError", "Invalid unary 'not'.", inst.span);
            break;
          }

          case "BINARY": {
            const right = pop() as RuntimeValue;
            const left = pop() as RuntimeValue;
            if (inst.operator === "==") {
              stack.push({ kind: "bool", value: runtimeEqual(left, right) });
              break;
            }
            if (inst.operator === "!=") {
              stack.push({ kind: "bool", value: !runtimeEqual(left, right) });
              break;
            }
            if (left.kind === "str" && right.kind === "str") {
              switch (inst.operator) {
                case "+":
                  stack.push({ kind: "str", value: left.value + right.value });
                  break;
                case "<":
                  stack.push({ kind: "bool", value: left.value < right.value });
                  break;
                case "<=":
                  stack.push({ kind: "bool", value: left.value <= right.value });
                  break;
                case ">":
                  stack.push({ kind: "bool", value: left.value > right.value });
                  break;
                case ">=":
                  stack.push({ kind: "bool", value: left.value >= right.value });
                  break;
                default:
                  throw new PhantomError("RuntimeError", `Unsupported operation '${inst.operator}'.`, inst.span);
              }
              break;
            }
            if (left.kind === "list" && right.kind === "list" && inst.operator === "+") {
              stack.push({ kind: "list", elements: [...left.elements, ...right.elements] });
              break;
            }
            if ((left.kind === "int" && right.kind === "int") || (left.kind === "float" && right.kind === "float")) {
              const nk = left.kind;
              switch (inst.operator) {
                case "+":
                  stack.push({ kind: nk, value: left.value + right.value });
                  break;
                case "-":
                  stack.push({ kind: nk, value: left.value - right.value });
                  break;
                case "*":
                  stack.push({ kind: nk, value: left.value * right.value });
                  break;
                case "/":
                  if (right.value === 0) {
                    throw new PhantomError("RuntimeError", "Division by zero.", inst.span);
                  }
                  stack.push({
                    kind: nk,
                    value: nk === "int" ? Math.trunc(left.value / right.value) : left.value / right.value,
                  });
                  break;
                case "%":
                  if (right.value === 0) {
                    throw new PhantomError("RuntimeError", "Modulo by zero.", inst.span);
                  }
                  stack.push({ kind: "int", value: left.value % right.value });
                  break;
                case "<":
                  stack.push({ kind: "bool", value: left.value < right.value });
                  break;
                case "<=":
                  stack.push({ kind: "bool", value: left.value <= right.value });
                  break;
                case ">":
                  stack.push({ kind: "bool", value: left.value > right.value });
                  break;
                case ">=":
                  stack.push({ kind: "bool", value: left.value >= right.value });
                  break;
              }
              break;
            }
            throw new PhantomError("RuntimeError", `Unsupported operation '${inst.operator}'.`, inst.span);
          }

          case "JUMP":
            ip = inst.target;
            break;
          case "JUMP_IF_FALSE": {
            const cond = pop() as RuntimeValue;
            if (cond.kind !== "bool" || !cond.value) ip = inst.target;
            break;
          }
          case "JUMP_IF_FALSE_KEEP": {
            const cond = stack[stack.length - 1] as RuntimeValue;
            if (cond.kind !== "bool" || !cond.value) ip = inst.target;
            break;
          }
          case "JUMP_IF_TRUE_KEEP": {
            const cond = stack[stack.length - 1] as RuntimeValue;
            if (cond.kind === "bool" && cond.value) ip = inst.target;
            break;
          }

          case "FOR_PREP": {
            const iter = pop() as RuntimeValue;
            const items: RuntimeValue[] =
              iter.kind === "list"
                ? iter.elements
                : iter.kind === "dict"
                  ? [...iter.entries.values()].map((e) => e.key)
                  : iter.kind === "str"
                    ? [...iter.value].map((ch) => ({ kind: "str", value: ch }))
                    : [];
            env.define(inst.slotName, { kind: "vm_iter", items, index: 0 } as unknown as RuntimeValue);
            break;
          }
          case "FOR_STEP": {
            const state = env.lookup(inst.slotName, inst.span) as unknown as {
              kind: "vm_iter";
              items: RuntimeValue[];
              index: number;
            };
            if (state.index >= state.items.length) {
              ip = inst.endTarget;
            } else {
              env.define(inst.loopVar, state.items[state.index++]!);
            }
            break;
          }

          case "REPEAT_PREP": {
            const count = pop() as RuntimeValue;
            if (count.kind !== "int") {
              throw new PhantomError("RuntimeError", "Repeat count must be a whole number.", inst.span);
            }
            env.define(inst.slotName, { kind: "vm_repeat", remaining: count.value } as unknown as RuntimeValue);
            break;
          }
          case "REPEAT_STEP": {
            const state = env.lookup(inst.slotName, inst.span) as unknown as {
              kind: "vm_repeat";
              remaining: number;
            };
            if (state.remaining <= 0) {
              ip = inst.endTarget;
            } else {
              state.remaining--;
            }
            break;
          }

          case "WHEN_MATCH": {
            const pat = pop() as RuntimeValue;
            const subject = pop() as RuntimeValue;
            const matched =
              runtimeEqual(subject, pat) ||
              (pat.kind === "list" && pat.elements.some((el) => runtimeEqual(subject, el)));
            stack.push({ kind: "bool", value: matched });
            break;
          }

          case "MAKE_FN": {
            const proto = inst.proto;
            const closureEnv = env;
            const vm = this;
            stack.push({
              kind: "fn",
              name: proto.name,
              params: proto.params,
              body: [],
              closure: closureEnv,
              vmCall: async (args) => {
                const fnEnv = new RuntimeEnv(closureEnv);
                proto.params.forEach((pName, idx) => {
                  fnEnv.define(pName, args[idx]!);
                });
                return await vm.executeChunk(proto.chunk, fnEnv);
              },
            });
            break;
          }

          case "DEFINE_RECORD": {
            const fieldNames = inst.fields;
            const typeName = inst.name;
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
            break;
          }

          case "IMPORT_MOD": {
            if (!this.options.moduleLoader) {
              throw new PhantomError("RuntimeError", "Module imports are not available in this environment.", inst.span);
            }
            const loaded = this.options.moduleLoader(inst.path, this.baseDir);
            const cached = this.loadedModules.get(loaded.id);
            if (cached) {
              cached.exportOwnInto(env);
              break;
            }
            const tokens = tokenize(loaded.source);
            const program = parse(tokens);
            const modChunk = compileToBytecode(program);
            const modEnv = createGlobalRuntimeEnv(this.options);
            this.loadedModules.set(loaded.id, modEnv);
            const subVm = new PhantomVM({
              ...this.options,
              baseDir: loaded.baseDir,
              loadedModules: this.loadedModules,
            });
            await subVm.run(modChunk, modEnv);
            modEnv.exportOwnInto(env);
            break;
          }

          case "CALL": {
            const args = stack.splice(stack.length - inst.argCount, inst.argCount) as RuntimeValue[];
            const callee = pop() as RuntimeValue;
            if (callee.kind === "builtin") {
              stack.push(await callee.call(args, inst.span));
              break;
            }
            if (callee.kind === "fn" && callee.vmCall) {
              stack.push(await callee.vmCall(args));
              break;
            }
            throw new PhantomError("RuntimeError", "Target is not callable.", inst.span);
          }

          case "RETURN":
            return (stack.pop() as RuntimeValue) ?? V_VOID;

          case "PUSH_TRY":
            handlers.push({
              catchTarget: inst.catchTarget,
              catchVar: inst.catchVar,
              stackHeight: stack.length,
              env,
            });
            break;
          case "POP_TRY":
            handlers.pop();
            break;
        }
      } catch (err) {
        if (err instanceof PhantomError && err.phase === "RuntimeError" && !this.shouldAbort?.()) {
          const handler = handlers.pop();
          if (handler) {
            stack.length = handler.stackHeight;
            env = new RuntimeEnv(handler.env);
            if (handler.catchVar) {
              env.define(handler.catchVar, { kind: "str", value: err.message });
            }
            ip = handler.catchTarget;
            continue;
          }
        }
        throw err;
      }
    }

    return V_VOID;
  }
}
