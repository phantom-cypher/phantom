import { PhantomError, formatError, type Span } from "./diagnostics.ts";
import { tokenize } from "./lexer.ts";
import { parse } from "./parser.ts";
import type { Expr, Program, Stmt, TypeExpr } from "./ast.ts";
import {
  T_BOOL,
  T_FLOAT,
  T_INT,
  T_STR,
  T_VOID,
  dictType,
  fnType,
  formatType,
  listType,
  recordType,
  typesEqual,
  type ModuleLoader,
  type PhantomType,
  type RecordFieldType,
} from "./types.ts";

export class TypeEnv {
  private readonly bindings = new Map<string, PhantomType>();
  private readonly records = new Map<string, Extract<PhantomType, { kind: "record" }>>();
  readonly parent: TypeEnv | null;

  constructor(parent: TypeEnv | null = null) {
    this.parent = parent;
  }

  define(name: string, type: PhantomType, span: Span): void {
    if (this.bindings.has(name)) {
      throw new PhantomError("TypeError", `'${name}' is already declared in this scope.`, span);
    }
    this.bindings.set(name, type);
  }

  defineRecord(name: string, type: Extract<PhantomType, { kind: "record" }>, span: Span): void {
    if (this.records.has(name)) {
      throw new PhantomError("TypeError", `Record '${name}' is already declared in this scope.`, span);
    }
    this.records.set(name, type);
  }

  lookupRecord(name: string): Extract<PhantomType, { kind: "record" }> | null {
    const found = this.records.get(name);
    if (found) return found;
    return this.parent ? this.parent.lookupRecord(name) : null;
  }

  setOrReplace(name: string, type: PhantomType): void {
    this.bindings.set(name, type);
  }

  setOrReplaceRecord(name: string, type: Extract<PhantomType, { kind: "record" }>): void {
    this.records.set(name, type);
  }

  allRecordNames(): string[] {
    const names = [...this.records.keys()];
    if (this.parent) {
      names.push(...this.parent.allRecordNames());
    }
    return names;
  }

  exportOwnInto(target: TypeEnv): void {
    for (const [k, v] of this.records) {
      target.setOrReplaceRecord(k, v);
    }
    for (const [k, v] of this.bindings) {
      if (v.kind !== "builtin") {
        target.setOrReplace(k, v);
      }
    }
  }

  lookup(name: string, span: Span): PhantomType {
    const found = this.bindings.get(name);
    if (found) return found;
    if (this.parent) return this.parent.lookupFromRoot(name, span, this.collectNames());
    const suggestion = findClosestName(name, this.collectNames());
    const hint = suggestion ? ` Did you mean '${suggestion}'?` : "";
    throw new PhantomError("TypeError", `Undefined name '${name}'.${hint}`, span);
  }

  private lookupFromRoot(name: string, span: Span, childNames: string[]): PhantomType {
    const found = this.bindings.get(name);
    if (found) return found;
    const merged = [...childNames, ...this.bindings.keys()];
    if (this.parent) return this.parent.lookupFromRoot(name, span, merged);
    const suggestion = findClosestName(name, merged);
    const hint = suggestion ? ` Did you mean '${suggestion}'?` : "";
    throw new PhantomError("TypeError", `Undefined name '${name}'.${hint}`, span);
  }

  private collectNames(): string[] {
    return [...this.bindings.keys()];
  }

  clone(): TypeEnv {
    const copy = new TypeEnv(this.parent ? this.parent.clone() : null);
    for (const [k, v] of this.bindings) {
      copy.bindings.set(k, v);
    }
    for (const [k, v] of this.records) {
      copy.records.set(k, v);
    }
    return copy;
  }
}

const BUILTIN_NAMES = [
  "print",
  "ask",
  "len",
  "push",
  "pop",
  "range",
  "random",
  "round",
  "min",
  "max",
  "abs",
  "sqrt",
  "split",
  "join",
  "trim",
  "upper",
  "lower",
  "contains",
  "has_key",
  "keys",
  "values",
  "remove",
  "read_file",
  "write_file",
  "clear_screen",
  "draw_rect",
  "draw_circle",
  "draw_line",
  "draw_text",
  "wait",
  "key_down",
  "str",
  "text",
  "int",
  "whole",
  "float",
  "decimal",
  "type_of",
  "clock",
] as const;

export function createGlobalTypeEnv(): TypeEnv {
  const env = new TypeEnv();
  for (const name of BUILTIN_NAMES) {
    env.setOrReplace(name, { kind: "builtin", name });
  }
  return env;
}

export interface TypeCheckOptions {
  baseDir?: string;
  moduleLoader?: ModuleLoader;
  loadedModules?: Map<string, TypeEnv>;
  importing?: Set<string>;
}

export class TypeChecker {
  private currentReturnType: PhantomType | null = null;
  private loopDepth = 0;
  private readonly baseDir: string;
  private readonly moduleLoader: ModuleLoader | undefined;
  private readonly loadedModules: Map<string, TypeEnv>;
  private readonly importing: Set<string>;

  constructor(options: TypeCheckOptions = {}) {
    this.baseDir = options.baseDir ?? ".";
    this.moduleLoader = options.moduleLoader;
    this.loadedModules = options.loadedModules ?? new Map();
    this.importing = options.importing ?? new Set();
  }

  checkProgram(program: Program, env: TypeEnv = createGlobalTypeEnv()): PhantomType {
    let lastType: PhantomType = T_VOID;
    for (const stmt of program.statements) {
      lastType = this.checkStmt(stmt, env);
    }
    return lastType;
  }

  resolveTypeExpr(te: TypeExpr, env: TypeEnv): PhantomType {
    switch (te.kind) {
      case "NamedType": {
        switch (te.name) {
          case "whole":
          case "int":
            return T_INT;
          case "decimal":
          case "float":
            return T_FLOAT;
          case "text":
          case "str":
            return T_STR;
          case "bool":
          case "flag":
            return T_BOOL;
          case "void":
          case "nothing":
            return T_VOID;
          default: {
            const rec = env.lookupRecord(te.name);
            if (rec) return rec;
            const suggestion = findClosestName(te.name, [
              "whole",
              "decimal",
              "text",
              "bool",
              "void",
              "list",
              "int",
              "float",
              "str",
              ...env.allRecordNames(),
            ]);
            const hint = suggestion ? ` Did you mean '${suggestion}'?` : "";
            throw new PhantomError("TypeError", `Unknown type '${te.name}'.${hint}`, te.span);
          }
        }
      }
      case "ListType": {
        const elem = this.resolveTypeExpr(te.element, env);
        if (elem.kind === "void") {
          throw new PhantomError("TypeError", "Cannot create a list of 'void'.", te.span);
        }
        return listType(elem);
      }
      case "DictType": {
        const keyType = this.resolveTypeExpr(te.key, env);
        if (
          keyType.kind !== "int" &&
          keyType.kind !== "float" &&
          keyType.kind !== "str" &&
          keyType.kind !== "bool"
        ) {
          throw new PhantomError(
            "TypeError",
            `Dictionary keys must be 'whole', 'decimal', 'text', or 'bool', got '${formatType(keyType)}'.`,
            te.key.span,
          );
        }
        const valType = this.resolveTypeExpr(te.value, env);
        if (valType.kind === "void") {
          throw new PhantomError("TypeError", "Dictionary values cannot have type 'void'.", te.value.span);
        }
        return dictType(keyType, valType);
      }
      case "FnType":
        return fnType(
          te.params.map((p) => this.resolveTypeExpr(p, env)),
          this.resolveTypeExpr(te.returnType, env),
        );
    }
  }

  private checkBlock(stmts: Stmt[], env: TypeEnv): boolean {
    let definitelyReturns = false;
    for (const stmt of stmts) {
      this.checkStmt(stmt, env);
      if (this.stmtDefinitelyReturns(stmt)) {
        definitelyReturns = true;
      }
    }
    return definitelyReturns;
  }

  private stmtDefinitelyReturns(stmt: Stmt): boolean {
    if (stmt.kind === "ReturnStmt") return true;
    if (stmt.kind === "IfStmt") {
      if (!stmt.elseBody) return false;
      const thenRet = stmt.thenBody.some((s) => this.stmtDefinitelyReturns(s));
      const elifsRet = stmt.elifs.every((e) => e.body.some((s) => this.stmtDefinitelyReturns(s)));
      const elseRet = stmt.elseBody.some((s) => this.stmtDefinitelyReturns(s));
      return thenRet && elifsRet && elseRet;
    }
    if (stmt.kind === "WhenStmt") {
      if (!stmt.elseBody) return false;
      const armsRet = stmt.arms.every((a) => a.body.some((s) => this.stmtDefinitelyReturns(s)));
      const elseRet = stmt.elseBody.some((s) => this.stmtDefinitelyReturns(s));
      return armsRet && elseRet;
    }
    if (stmt.kind === "TryStmt") {
      const tryRet = stmt.tryBody.some((s) => this.stmtDefinitelyReturns(s));
      const catchRet = stmt.catchBody.some((s) => this.stmtDefinitelyReturns(s));
      return tryRet && catchRet;
    }
    return false;
  }

  private checkStmt(stmt: Stmt, env: TypeEnv): PhantomType {
    switch (stmt.kind) {
      case "LetStmt": {
        const expected = stmt.typeAnnotation ? this.resolveTypeExpr(stmt.typeAnnotation, env) : null;
        if (expected && expected.kind === "void") {
          throw new PhantomError("TypeError", "Variables cannot have type 'void'.", stmt.span);
        }
        const valueType = this.checkExpr(stmt.value, env, expected);
        if (valueType.kind === "void") {
          throw new PhantomError("TypeError", "Cannot assign a 'void' expression to a variable.", stmt.value.span);
        }
        if (expected && !typesEqual(expected, valueType)) {
          throw new PhantomError(
            "TypeError",
            `Type mismatch in 'let ${stmt.name}': expected '${formatType(expected)}', got '${formatType(valueType)}'.`,
            stmt.value.span,
          );
        }
        env.define(stmt.name, expected ?? valueType, stmt.span);
        return T_VOID;
      }

      case "AssignStmt": {
        if (stmt.target.kind === "VarTarget") {
          const varType = env.lookup(stmt.target.name, stmt.target.span);
          if (varType.kind === "builtin") {
            throw new PhantomError("TypeError", `Cannot reassign built-in '${stmt.target.name}'.`, stmt.target.span);
          }
          const valType = this.checkExpr(stmt.value, env, varType);
          if (!typesEqual(varType, valType)) {
            throw new PhantomError(
              "TypeError",
              `Cannot assign '${formatType(valType)}' to '${stmt.target.name}' of type '${formatType(varType)}'.`,
              stmt.value.span,
            );
          }
          return T_VOID;
        }
        if (stmt.target.kind === "FieldTarget") {
          const objType = this.checkExpr(stmt.target.object, env);
          if (objType.kind !== "record") {
            throw new PhantomError(
              "TypeError",
              `Cannot set field '${stmt.target.field}' on non-record type '${formatType(objType)}'.`,
              stmt.target.object.span,
            );
          }
          const fieldDef = objType.fields.find((f) => f.name === stmt.target.field);
          if (!fieldDef) {
            const suggestion = findClosestName(
              stmt.target.field,
              objType.fields.map((f) => f.name),
            );
            const hint = suggestion ? ` Did you mean '${suggestion}'?` : "";
            throw new PhantomError(
              "TypeError",
              `Record '${objType.name}' has no field '${stmt.target.field}'.${hint}`,
              stmt.target.span,
            );
          }
          const valType = this.checkExpr(stmt.value, env, fieldDef.type);
          if (!typesEqual(fieldDef.type, valType)) {
            throw new PhantomError(
              "TypeError",
              `Field '${objType.name}.${fieldDef.name}' expects '${formatType(fieldDef.type)}', got '${formatType(valType)}'.`,
              stmt.value.span,
            );
          }
          return T_VOID;
        }
        const objType = this.checkExpr(stmt.target.object, env);
        if (objType.kind === "dict") {
          const keyType = this.checkExpr(stmt.target.index, env, objType.key);
          if (!typesEqual(objType.key, keyType)) {
            throw new PhantomError(
              "TypeError",
              `Dictionary key must be '${formatType(objType.key)}', got '${formatType(keyType)}'.`,
              stmt.target.index.span,
            );
          }
          const valType = this.checkExpr(stmt.value, env, objType.value);
          if (!typesEqual(objType.value, valType)) {
            throw new PhantomError(
              "TypeError",
              `Dictionary value must be '${formatType(objType.value)}', got '${formatType(valType)}'.`,
              stmt.value.span,
            );
          }
          return T_VOID;
        }
        if (objType.kind !== "list") {
          throw new PhantomError(
            "TypeError",
            `Index assignment requires a list or dict, got '${formatType(objType)}'.`,
            stmt.target.object.span,
          );
        }
        const idxType = this.checkExpr(stmt.target.index, env);
        if (!typesEqual(idxType, T_INT)) {
          throw new PhantomError(
            "TypeError",
            `List index must be 'whole', got '${formatType(idxType)}'.`,
            stmt.target.index.span,
          );
        }
        const valType = this.checkExpr(stmt.value, env, objType.element);
        if (!typesEqual(objType.element, valType)) {
          throw new PhantomError(
            "TypeError",
            `Cannot assign '${formatType(valType)}' into '${formatType(objType)}'.`,
            stmt.value.span,
          );
        }
        return T_VOID;
      }

      case "RecordStmt": {
        const seen = new Set<string>();
        const fields: RecordFieldType[] = [];
        for (const f of stmt.fields) {
          if (seen.has(f.name)) {
            throw new PhantomError("TypeError", `Duplicate field '${f.name}' in record '${stmt.name}'.`, f.span);
          }
          seen.add(f.name);
          const fType = this.resolveTypeExpr(f.typeExpr, env);
          if (fType.kind === "void") {
            throw new PhantomError("TypeError", `Record field '${f.name}' cannot have type 'void'.`, f.span);
          }
          fields.push({ name: f.name, type: fType });
        }
        const recType = recordType(stmt.name, fields);
        env.defineRecord(stmt.name, recType, stmt.span);
        env.define(
          stmt.name,
          fnType(
            fields.map((f) => f.type),
            recType,
          ),
          stmt.span,
        );
        return T_VOID;
      }

      case "ImportStmt": {
        if (!this.moduleLoader) {
          throw new PhantomError("TypeError", "Module imports are not available in this environment.", stmt.span);
        }
        let loaded;
        try {
          loaded = this.moduleLoader(stmt.path, this.baseDir);
        } catch (err) {
          throw new PhantomError(
            "TypeError",
            `Could not import '${stmt.path}': ${(err as Error).message}`,
            stmt.span,
          );
        }
        const targetId = loaded.id;
        if (this.importing.has(targetId)) {
          throw new PhantomError("TypeError", `Circular import detected for '${stmt.path}'.`, stmt.span);
        }
        const cached = this.loadedModules.get(targetId);
        if (cached) {
          cached.exportOwnInto(env);
          return T_VOID;
        }
        this.importing.add(targetId);
        try {
          const tokens = tokenize(loaded.source);
          const program = parse(tokens);
          const modEnv = createGlobalTypeEnv();
          const subChecker = new TypeChecker({
            baseDir: loaded.baseDir,
            moduleLoader: this.moduleLoader,
            loadedModules: this.loadedModules,
            importing: this.importing,
          });
          subChecker.checkProgram(program, modEnv);
          this.loadedModules.set(targetId, modEnv);
          modEnv.exportOwnInto(env);
        } catch (err) {
          if (err instanceof PhantomError) {
            throw new PhantomError(
              err.phase,
              `In imported module '${stmt.path}':\n${formatError(err, loaded.source, stmt.path)}`,
              stmt.span,
            );
          }
          throw err;
        } finally {
          this.importing.delete(targetId);
        }
        return T_VOID;
      }

      case "FnStmt": {
        const paramTypes = stmt.params.map((p) => {
          const t = this.resolveTypeExpr(p.typeExpr, env);
          if (t.kind === "void") {
            throw new PhantomError("TypeError", `Parameter '${p.name}' cannot have type 'void'.`, p.span);
          }
          return t;
        });
        const retType = stmt.returnType ? this.resolveTypeExpr(stmt.returnType, env) : T_VOID;
        const signature = fnType(paramTypes, retType);
        env.define(stmt.name, signature, stmt.span);

        const fnEnv = new TypeEnv(env);
        stmt.params.forEach((p, idx) => {
          fnEnv.define(p.name, paramTypes[idx]!, p.span);
        });

        const prevRet = this.currentReturnType;
        const prevLoop = this.loopDepth;
        this.currentReturnType = retType;
        this.loopDepth = 0;
        let definitelyReturns = false;
        try {
          definitelyReturns = this.checkBlock(stmt.body, fnEnv);
        } finally {
          this.currentReturnType = prevRet;
          this.loopDepth = prevLoop;
        }

        if (retType.kind !== "void" && !definitelyReturns) {
          throw new PhantomError(
            "TypeError",
            `Function '${stmt.name}' declares return type '${formatType(retType)}', but not all paths return a value.`,
            stmt.span,
          );
        }
        return T_VOID;
      }

      case "IfStmt": {
        const condType = this.checkExpr(stmt.condition, env);
        if (!typesEqual(condType, T_BOOL)) {
          throw new PhantomError(
            "TypeError",
            `'if' condition must be 'bool', got '${formatType(condType)}'.`,
            stmt.condition.span,
          );
        }
        this.checkBlock(stmt.thenBody, new TypeEnv(env));
        for (const elif of stmt.elifs) {
          const elifCond = this.checkExpr(elif.condition, env);
          if (!typesEqual(elifCond, T_BOOL)) {
            throw new PhantomError(
              "TypeError",
              `'elif' condition must be 'bool', got '${formatType(elifCond)}'.`,
              elif.condition.span,
            );
          }
          this.checkBlock(elif.body, new TypeEnv(env));
        }
        if (stmt.elseBody) {
          this.checkBlock(stmt.elseBody, new TypeEnv(env));
        }
        return T_VOID;
      }

      case "TryStmt": {
        this.checkBlock(stmt.tryBody, new TypeEnv(env));
        const catchEnv = new TypeEnv(env);
        if (stmt.catchVar) {
          catchEnv.define(stmt.catchVar, T_STR, stmt.span);
        }
        this.checkBlock(stmt.catchBody, catchEnv);
        return T_VOID;
      }

      case "WhenStmt": {
        const subjectType = this.checkExpr(stmt.subject, env);
        if (subjectType.kind === "void") {
          throw new PhantomError("TypeError", "'when' expression cannot have type 'void'.", stmt.subject.span);
        }
        for (const arm of stmt.arms) {
          for (const pat of arm.patterns) {
            const patType = this.checkExpr(pat, env, subjectType);
            const isDirectMatch = typesEqual(subjectType, patType);
            const isRangeOrListMembership =
              patType.kind === "list" && typesEqual(subjectType, patType.element);
            if (!isDirectMatch && !isRangeOrListMembership) {
              throw new PhantomError(
                "TypeError",
                `'when' branch expects '${formatType(subjectType)}' (or 'list of ${formatType(subjectType)}'), got '${formatType(patType)}'.`,
                pat.span,
              );
            }
          }
          this.checkBlock(arm.body, new TypeEnv(env));
        }
        if (stmt.elseBody) {
          this.checkBlock(stmt.elseBody, new TypeEnv(env));
        }
        return T_VOID;
      }

      case "TryStmt": {
        this.checkBlock(stmt.tryBody, new TypeEnv(env));
        const catchEnv = new TypeEnv(env);
        if (stmt.catchVar) {
          catchEnv.define(stmt.catchVar, T_STR, stmt.span);
        }
        this.checkBlock(stmt.catchBody, catchEnv);
        return T_VOID;
      }

      case "WhileStmt": {
        const condType = this.checkExpr(stmt.condition, env);
        if (!typesEqual(condType, T_BOOL)) {
          throw new PhantomError(
            "TypeError",
            `'while' condition must be 'bool', got '${formatType(condType)}'.`,
            stmt.condition.span,
          );
        }
        this.loopDepth++;
        try {
          this.checkBlock(stmt.body, new TypeEnv(env));
        } finally {
          this.loopDepth--;
        }
        return T_VOID;
      }

      case "ForStmt": {
        const iterType = this.checkExpr(stmt.iterable, env);
        let itemType: PhantomType;
        if (iterType.kind === "list") {
          itemType = iterType.element;
        } else if (iterType.kind === "dict") {
          itemType = iterType.key;
        } else if (iterType.kind === "str") {
          itemType = T_STR;
        } else {
          throw new PhantomError(
            "TypeError",
            `Cannot iterate over '${formatType(iterType)}'; expected a list, dict, or text.`,
            stmt.iterable.span,
          );
        }
        const loopEnv = new TypeEnv(env);
        loopEnv.define(stmt.varName, itemType, stmt.span);
        this.loopDepth++;
        try {
          this.checkBlock(stmt.body, loopEnv);
        } finally {
          this.loopDepth--;
        }
        return T_VOID;
      }

      case "RepeatStmt": {
        const countType = this.checkExpr(stmt.count, env);
        if (!typesEqual(countType, T_INT)) {
          throw new PhantomError(
            "TypeError",
            `'repeat ... times' expects a whole number, got '${formatType(countType)}'.`,
            stmt.count.span,
          );
        }
        this.loopDepth++;
        try {
          this.checkBlock(stmt.body, new TypeEnv(env));
        } finally {
          this.loopDepth--;
        }
        return T_VOID;
      }

      case "ReturnStmt": {
        if (!this.currentReturnType) {
          throw new PhantomError("TypeError", "'return' can only be used inside a function.", stmt.span);
        }
        if (stmt.value === null) {
          if (this.currentReturnType.kind !== "void") {
            throw new PhantomError(
              "TypeError",
              `Expected return value of type '${formatType(this.currentReturnType)}'.`,
              stmt.span,
            );
          }
          return T_VOID;
        }
        const valType = this.checkExpr(stmt.value, env, this.currentReturnType);
        if (this.currentReturnType.kind === "void") {
          throw new PhantomError("TypeError", "Void function cannot return a value.", stmt.value.span);
        }
        if (!typesEqual(this.currentReturnType, valType)) {
          throw new PhantomError(
            "TypeError",
            `Return type mismatch: expected '${formatType(this.currentReturnType)}', got '${formatType(valType)}'.`,
            stmt.value.span,
          );
        }
        return T_VOID;
      }

      case "BreakStmt":
        if (this.loopDepth === 0) {
          throw new PhantomError("TypeError", "'break' can only be used inside a loop.", stmt.span);
        }
        return T_VOID;

      case "ContinueStmt":
        if (this.loopDepth === 0) {
          throw new PhantomError("TypeError", "'continue' can only be used inside a loop.", stmt.span);
        }
        return T_VOID;

      case "ExprStmt":
        return this.checkExpr(stmt.expr, env);
    }
  }

  checkExpr(expr: Expr, env: TypeEnv, expectedType: PhantomType | null = null): PhantomType {
    switch (expr.kind) {
      case "IntLit":
        return T_INT;
      case "FloatLit":
        return T_FLOAT;
      case "StringLit":
        return T_STR;
      case "InterpStringExpr": {
        for (const part of expr.parts) {
          if (part.kind === "expr") {
            const t = this.checkExpr(part.expr, env);
            if (t.kind === "void") {
              throw new PhantomError(
                "TypeError",
                "Cannot insert a 'void' value inside '{...}' text interpolation.",
                part.expr.span,
              );
            }
          }
        }
        return T_STR;
      }
      case "BoolLit":
        return T_BOOL;
      case "IdentExpr":
        return env.lookup(expr.name, expr.span);

      case "RangeExpr": {
        const startType = this.checkExpr(expr.start, env);
        const endType = this.checkExpr(expr.end, env);
        if (!typesEqual(startType, T_INT)) {
          throw new PhantomError(
            "TypeError",
            `Range start in 'to' must be 'whole', got '${formatType(startType)}'.`,
            expr.start.span,
          );
        }
        if (!typesEqual(endType, T_INT)) {
          throw new PhantomError(
            "TypeError",
            `Range end in 'to' must be 'whole', got '${formatType(endType)}'.`,
            expr.end.span,
          );
        }
        return listType(T_INT);
      }

      case "ListExpr": {
        if (expr.elements.length === 0) {
          if (expectedType && expectedType.kind === "list") {
            return expectedType;
          }
          throw new PhantomError(
            "TypeError",
            "Cannot infer element type of empty list '[]'; add a type annotation like 'let xs: list of whole = []'.",
            expr.span,
          );
        }
        const elemHint = expectedType?.kind === "list" ? expectedType.element : null;
        const firstType = this.checkExpr(expr.elements[0]!, env, elemHint);
        if (firstType.kind === "void") {
          throw new PhantomError("TypeError", "List elements cannot have type 'void'.", expr.elements[0]!.span);
        }
        for (let i = 1; i < expr.elements.length; i++) {
          const item = expr.elements[i]!;
          const itemType = this.checkExpr(item, env, firstType);
          if (!typesEqual(firstType, itemType)) {
            throw new PhantomError(
              "TypeError",
              `List elements must have uniform type: expected '${formatType(firstType)}', got '${formatType(itemType)}'.`,
              item.span,
            );
          }
        }
        return listType(firstType);
      }

      case "DictExpr": {
        if (expr.entries.length === 0) {
          if (expectedType && expectedType.kind === "dict") {
            return expectedType;
          }
          throw new PhantomError(
            "TypeError",
            "Cannot infer types of empty dict '{}'; add a type annotation like 'let scores: dict of text to whole = {}'.",
            expr.span,
          );
        }
        const keyHint = expectedType?.kind === "dict" ? expectedType.key : null;
        const valHint = expectedType?.kind === "dict" ? expectedType.value : null;
        const first = expr.entries[0]!;
        const firstKeyType = this.checkExpr(first.key, env, keyHint);
        if (
          firstKeyType.kind !== "int" &&
          firstKeyType.kind !== "float" &&
          firstKeyType.kind !== "str" &&
          firstKeyType.kind !== "bool"
        ) {
          throw new PhantomError(
            "TypeError",
            `Dictionary keys must be 'whole', 'decimal', 'text', or 'bool', got '${formatType(firstKeyType)}'.`,
            first.key.span,
          );
        }
        const firstValType = this.checkExpr(first.value, env, valHint);
        if (firstValType.kind === "void") {
          throw new PhantomError("TypeError", "Dictionary values cannot have type 'void'.", first.value.span);
        }
        for (let i = 1; i < expr.entries.length; i++) {
          const entry = expr.entries[i]!;
          const kType = this.checkExpr(entry.key, env, firstKeyType);
          if (!typesEqual(firstKeyType, kType)) {
            throw new PhantomError(
              "TypeError",
              `Dictionary keys must match '${formatType(firstKeyType)}', got '${formatType(kType)}'.`,
              entry.key.span,
            );
          }
          const vType = this.checkExpr(entry.value, env, firstValType);
          if (!typesEqual(firstValType, vType)) {
            throw new PhantomError(
              "TypeError",
              `Dictionary values must match '${formatType(firstValType)}', got '${formatType(vType)}'.`,
              entry.value.span,
            );
          }
        }
        return dictType(firstKeyType, firstValType);
      }

      case "UnaryExpr": {
        const right = this.checkExpr(expr.right, env);
        if (expr.op === "-") {
          if (right.kind === "int" || right.kind === "float") return right;
          throw new PhantomError(
            "TypeError",
            `Unary '-' requires 'whole' or 'decimal', got '${formatType(right)}'.`,
            expr.right.span,
          );
        }
        if (!typesEqual(right, T_BOOL)) {
          throw new PhantomError(
            "TypeError",
            `Logical 'not' requires 'bool', got '${formatType(right)}'.`,
            expr.right.span,
          );
        }
        return T_BOOL;
      }
      case "clear_screen": {
        checkArgCount(1);
        const colorT = this.checkExpr(args[0]!, env, T_STR);
        if (!typesEqual(colorT, T_STR)) {
          throw new PhantomError("TypeError", `'clear_screen' expects color 'text', got '${formatType(colorT)}'.`, args[0]!.span);
        }
        return T_VOID;
      }
      case "draw_rect": {
        checkArgCount(5);
        for (let idx = 0; idx < 4; idx++) {
          const t = this.checkExpr(args[idx]!, env, T_INT);
          if (!typesEqual(t, T_INT)) {
            throw new PhantomError("TypeError", `'draw_rect' coordinate/size must be 'whole', got '${formatType(t)}'.`, args[idx]!.span);
          }
        }
        const colorT = this.checkExpr(args[4]!, env, T_STR);
        if (!typesEqual(colorT, T_STR)) {
          throw new PhantomError("TypeError", `'draw_rect' color must be 'text', got '${formatType(colorT)}'.`, args[4]!.span);
        }
        return T_VOID;
      }
      case "draw_circle": {
        checkArgCount(4);
        for (let idx = 0; idx < 3; idx++) {
          const t = this.checkExpr(args[idx]!, env, T_INT);
          if (!typesEqual(t, T_INT)) {
            throw new PhantomError("TypeError", `'draw_circle' coordinate/radius must be 'whole', got '${formatType(t)}'.`, args[idx]!.span);
          }
        }
        const colorT = this.checkExpr(args[3]!, env, T_STR);
        if (!typesEqual(colorT, T_STR)) {
          throw new PhantomError("TypeError", `'draw_circle' color must be 'text', got '${formatType(colorT)}'.`, args[3]!.span);
        }
        return T_VOID;
      }
      case "draw_line": {
        checkArgCount(5);
        for (let idx = 0; idx < 4; idx++) {
          const t = this.checkExpr(args[idx]!, env, T_INT);
          if (!typesEqual(t, T_INT)) {
            throw new PhantomError("TypeError", `'draw_line' coordinates must be 'whole', got '${formatType(t)}'.`, args[idx]!.span);
          }
        }
        const colorT = this.checkExpr(args[4]!, env, T_STR);
        if (!typesEqual(colorT, T_STR)) {
          throw new PhantomError("TypeError", `'draw_line' color must be 'text', got '${formatType(colorT)}'.`, args[4]!.span);
        }
        return T_VOID;
      }
      case "draw_text": {
        checkArgCount(4);
        for (let idx = 0; idx < 2; idx++) {
          const t = this.checkExpr(args[idx]!, env, T_INT);
          if (!typesEqual(t, T_INT)) {
            throw new PhantomError("TypeError", `'draw_text' coordinates must be 'whole', got '${formatType(t)}'.`, args[idx]!.span);
          }
        }
        const msgT = this.checkExpr(args[2]!, env, T_STR);
        const colorT = this.checkExpr(args[3]!, env, T_STR);
        if (!typesEqual(msgT, T_STR) || !typesEqual(colorT, T_STR)) {
          throw new PhantomError("TypeError", `'draw_text' expects (whole, whole, text, text).`, span);
        }
        return T_VOID;
      }
      case "wait": {
        checkArgCount(1);
        const msT = this.checkExpr(args[0]!, env, T_INT);
        if (!typesEqual(msT, T_INT)) {
          throw new PhantomError("TypeError", `'wait' milliseconds must be 'whole', got '${formatType(msT)}'.`, args[0]!.span);
        }
        return T_VOID;
      }
      case "key_down": {
        checkArgCount(1);
        const keyT = this.checkExpr(args[0]!, env, T_STR);
        if (!typesEqual(keyT, T_STR)) {
          throw new PhantomError("TypeError", `'key_down' expects key name 'text', got '${formatType(keyT)}'.`, args[0]!.span);
        }
        return T_BOOL;
      }

      case "BinaryExpr": {
        const left = this.checkExpr(expr.left, env);
        const right = this.checkExpr(expr.right, env);
        switch (expr.op) {
          case "and":
          case "or":
            if (!typesEqual(left, T_BOOL) || !typesEqual(right, T_BOOL)) {
              throw new PhantomError(
                "TypeError",
                `Operator '${expr.op}' requires 'bool' operands, got '${formatType(left)}' and '${formatType(right)}'.`,
                expr.span,
              );
            }
            return T_BOOL;

          case "==":
          case "!=":
            if (!typesEqual(left, right)) {
              throw new PhantomError(
                "TypeError",
                `Cannot compare '${formatType(left)}' and '${formatType(right)}' with '${expr.op}'.`,
                expr.span,
              );
            }
            return T_BOOL;

          case "<":
          case "<=":
          case ">":
          case ">=":
            if (
              (left.kind === "int" || left.kind === "float" || left.kind === "str") &&
              typesEqual(left, right)
            ) {
              return T_BOOL;
            }
            throw new PhantomError(
              "TypeError",
              `Operator '${expr.op}' cannot compare '${formatType(left)}' and '${formatType(right)}'.`,
              expr.span,
            );

          case "+":
            if (left.kind === "str" && right.kind === "str") return T_STR;
            if (left.kind === "list" && typesEqual(left, right)) return left;
            if ((left.kind === "int" || left.kind === "float") && typesEqual(left, right)) {
              return left;
            }
            throw new PhantomError(
              "TypeError",
              `Operator '+' cannot be applied to '${formatType(left)}' and '${formatType(right)}'.`,
              expr.span,
            );

          case "-":
          case "*":
          case "/":
            if ((left.kind === "int" || left.kind === "float") && typesEqual(left, right)) {
              return left;
            }
            throw new PhantomError(
              "TypeError",
              `Operator '${expr.op}' requires matching 'whole' or 'decimal' operands, got '${formatType(left)}' and '${formatType(right)}'.`,
              expr.span,
            );

          case "%":
            if (left.kind === "int" && right.kind === "int") return T_INT;
            throw new PhantomError(
              "TypeError",
              `Operator '%' requires 'whole' operands, got '${formatType(left)}' and '${formatType(right)}'.`,
              expr.span,
            );
        }
      }

      case "IndexExpr": {
        const objType = this.checkExpr(expr.object, env);
        if (objType.kind === "dict") {
          const keyType = this.checkExpr(expr.index, env, objType.key);
          if (!typesEqual(objType.key, keyType)) {
            throw new PhantomError(
              "TypeError",
              `Dictionary key must be '${formatType(objType.key)}', got '${formatType(keyType)}'.`,
              expr.index.span,
            );
          }
          return objType.value;
        }
        const idxType = this.checkExpr(expr.index, env);
        if (!typesEqual(idxType, T_INT)) {
          throw new PhantomError(
            "TypeError",
            `Index must be 'whole', got '${formatType(idxType)}'.`,
            expr.index.span,
          );
        }
        if (objType.kind === "list") return objType.element;
        if (objType.kind === "str") return T_STR;
        throw new PhantomError(
          "TypeError",
          `Cannot index into '${formatType(objType)}'.`,
          expr.object.span,
        );
      }

      case "FieldExpr": {
        const objType = this.checkExpr(expr.object, env);
        if (objType.kind !== "record") {
          throw new PhantomError(
            "TypeError",
            `Cannot read field '.${expr.field}' on non-record type '${formatType(objType)}'.`,
            expr.object.span,
          );
        }
        const fieldDef = objType.fields.find((f) => f.name === expr.field);
        if (!fieldDef) {
          const suggestion = findClosestName(
            expr.field,
            objType.fields.map((f) => f.name),
          );
          const hint = suggestion ? ` Did you mean '${suggestion}'?` : "";
          throw new PhantomError(
            "TypeError",
            `Record '${objType.name}' has no field '${expr.field}'.${hint}`,
            expr.span,
          );
        }
        return fieldDef.type;
      }

      case "LambdaExpr": {
        const paramTypes = expr.params.map((p) => {
          const t = this.resolveTypeExpr(p.typeExpr, env);
          if (t.kind === "void") {
            throw new PhantomError("TypeError", `Parameter '${p.name}' cannot have type 'void'.`, p.span);
          }
          return t;
        });
        const retType = this.resolveTypeExpr(expr.returnType, env);
        const lambdaEnv = new TypeEnv(env);
        expr.params.forEach((p, idx) => {
          lambdaEnv.define(p.name, paramTypes[idx]!, p.span);
        });
        const bodyType = this.checkExpr(expr.body, lambdaEnv, retType);
        if (!typesEqual(retType, bodyType)) {
          throw new PhantomError(
            "TypeError",
            `Lambda body returns '${formatType(bodyType)}', expected '${formatType(retType)}'.`,
            expr.body.span,
          );
        }
        return fnType(paramTypes, retType);
      }

      case "CallExpr": {
        const calleeType = this.checkExpr(expr.callee, env);
        if (calleeType.kind === "builtin") {
          return this.checkBuiltinCall(calleeType.name, expr.args, expr.span, env);
        }
        if (calleeType.kind !== "fn") {
          throw new PhantomError(
            "TypeError",
            `Cannot call value of non-function type '${formatType(calleeType)}'.`,
            expr.callee.span,
          );
        }
        if (expr.args.length !== calleeType.params.length) {
          throw new PhantomError(
            "TypeError",
            `Expected ${calleeType.params.length} argument(s), got ${expr.args.length}.`,
            expr.span,
          );
        }
        expr.args.forEach((arg, idx) => {
          const expected = calleeType.params[idx]!;
          const actual = this.checkExpr(arg, env, expected);
          if (!typesEqual(expected, actual)) {
            throw new PhantomError(
              "TypeError",
              `Argument ${idx + 1} type mismatch: expected '${formatType(expected)}', got '${formatType(actual)}'.`,
              arg.span,
            );
          }
        });
        return calleeType.returnType;
      }
    }
  }

  private checkBuiltinCall(name: string, args: Expr[], span: Span, env: TypeEnv): PhantomType {
    const checkArgCount = (expected: number | [number, number]) => {
      if (typeof expected === "number") {
        if (args.length !== expected) {
          throw new PhantomError("TypeError", `'${name}' expects ${expected} argument(s), got ${args.length}.`, span);
        }
      } else {
        const [min, max] = expected;
        if (args.length < min || args.length > max) {
          throw new PhantomError(
            "TypeError",
            `'${name}' expects ${min} to ${max} argument(s), got ${args.length}.`,
            span,
          );
        }
      }
    };

    switch (name) {
      case "print": {
        for (const arg of args) {
          const t = this.checkExpr(arg, env);
          if (t.kind === "void") {
            throw new PhantomError("TypeError", "Cannot print a 'void' value.", arg.span);
          }
        }
        return T_VOID;
      }
      case "ask": {
        checkArgCount([0, 1]);
        if (args.length === 1) {
          const t = this.checkExpr(args[0]!, env);
          if (!typesEqual(t, T_STR)) {
            throw new PhantomError("TypeError", `'ask' prompt must be 'text', got '${formatType(t)}'.`, args[0]!.span);
          }
        }
        return T_STR;
      }
      case "len": {
        checkArgCount(1);
        const t = this.checkExpr(args[0]!, env);
        if (t.kind !== "list" && t.kind !== "str" && t.kind !== "dict") {
          throw new PhantomError(
            "TypeError",
            `'len' requires 'text', a list, or a dict, got '${formatType(t)}'.`,
            args[0]!.span,
          );
        }
        return T_INT;
      }
      case "push": {
        checkArgCount(2);
        const listT = this.checkExpr(args[0]!, env);
        if (listT.kind !== "list") {
          throw new PhantomError("TypeError", `'push' first argument must be a list, got '${formatType(listT)}'.`, args[0]!.span);
        }
        const itemT = this.checkExpr(args[1]!, env, listT.element);
        if (!typesEqual(listT.element, itemT)) {
          throw new PhantomError(
            "TypeError",
            `Cannot push '${formatType(itemT)}' into '${formatType(listT)}'.`,
            args[1]!.span,
          );
        }
        return T_VOID;
      }
      case "pop": {
        checkArgCount(1);
        const listT = this.checkExpr(args[0]!, env);
        if (listT.kind !== "list") {
          throw new PhantomError("TypeError", `'pop' argument must be a list, got '${formatType(listT)}'.`, args[0]!.span);
        }
        return listT.element;
      }
      case "range": {
        checkArgCount([1, 2]);
        for (const arg of args) {
          const t = this.checkExpr(arg, env);
          if (!typesEqual(t, T_INT)) {
            throw new PhantomError("TypeError", `'range' arguments must be 'whole', got '${formatType(t)}'.`, arg.span);
          }
        }
        return listType(T_INT);
      }
      case "random": {
        if (args.length === 0) return T_FLOAT;
        checkArgCount(2);
        for (const arg of args) {
          const t = this.checkExpr(arg, env);
          if (!typesEqual(t, T_INT)) {
            throw new PhantomError(
              "TypeError",
              `'random(min, max)' requires 'whole' arguments, got '${formatType(t)}'.`,
              arg.span,
            );
          }
        }
        return T_INT;
      }
      case "round": {
        checkArgCount(1);
        const t = this.checkExpr(args[0]!, env);
        if (t.kind !== "int" && t.kind !== "float") {
          throw new PhantomError("TypeError", `'round' requires 'whole' or 'decimal', got '${formatType(t)}'.`, args[0]!.span);
        }
        return T_INT;
      }
      case "min":
      case "max": {
        checkArgCount([1, 2]);
        if (args.length === 1) {
          const listT = this.checkExpr(args[0]!, env);
          if (listT.kind !== "list" || (listT.element.kind !== "int" && listT.element.kind !== "float")) {
            throw new PhantomError(
              "TypeError",
              `'${name}' with 1 argument requires 'list of whole' or 'list of decimal', got '${formatType(listT)}'.`,
              args[0]!.span,
            );
          }
          return listT.element;
        }
        const leftT = this.checkExpr(args[0]!, env);
        const rightT = this.checkExpr(args[1]!, env);
        if ((leftT.kind !== "int" && leftT.kind !== "float") || !typesEqual(leftT, rightT)) {
          throw new PhantomError(
            "TypeError",
            `'${name}' requires matching 'whole' or 'decimal' arguments, got '${formatType(leftT)}' and '${formatType(rightT)}'.`,
            span,
          );
        }
        return leftT;
      }
      case "abs": {
        checkArgCount(1);
        const t = this.checkExpr(args[0]!, env);
        if (t.kind !== "int" && t.kind !== "float") {
          throw new PhantomError("TypeError", `'abs' requires 'whole' or 'decimal', got '${formatType(t)}'.`, args[0]!.span);
        }
        return t;
      }
      case "sqrt": {
        checkArgCount(1);
        const t = this.checkExpr(args[0]!, env);
        if (t.kind !== "int" && t.kind !== "float") {
          throw new PhantomError("TypeError", `'sqrt' requires 'whole' or 'decimal', got '${formatType(t)}'.`, args[0]!.span);
        }
        return T_FLOAT;
      }
      case "read_file": {
        checkArgCount(1);
        const p = this.checkExpr(args[0]!, env, T_STR);
        if (!typesEqual(p, T_STR)) {
          throw new PhantomError("TypeError", `'read_file' expects path 'text', got '${formatType(p)}'.`, args[0]!.span);
        }
        return T_STR;
      }
      case "write_file": {
        checkArgCount(2);
        const p = this.checkExpr(args[0]!, env, T_STR);
        const c = this.checkExpr(args[1]!, env, T_STR);
        if (!typesEqual(p, T_STR) || !typesEqual(c, T_STR)) {
          throw new PhantomError("TypeError", `'write_file' expects (text, text).`, span);
        }
        return T_VOID;
      }
      case "split": {
        checkArgCount(2);
        const strT = this.checkExpr(args[0]!, env);
        const sepT = this.checkExpr(args[1]!, env);
        if (!typesEqual(strT, T_STR) || !typesEqual(sepT, T_STR)) {
          throw new PhantomError(
            "TypeError",
            `'split' expects (text, text), got (${formatType(strT)}, ${formatType(sepT)}).`,
            span,
          );
        }
        return listType(T_STR);
      }
      case "join": {
        checkArgCount(2);
        const listT = this.checkExpr(args[0]!, env);
        const sepT = this.checkExpr(args[1]!, env);
        if (listT.kind !== "list" || !typesEqual(listT.element, T_STR) || !typesEqual(sepT, T_STR)) {
          throw new PhantomError(
            "TypeError",
            `'join' expects (list of text, text), got (${formatType(listT)}, ${formatType(sepT)}).`,
            span,
          );
        }
        return T_STR;
      }
      case "trim":
      case "upper":
      case "lower": {
        checkArgCount(1);
        const t = this.checkExpr(args[0]!, env);
        if (!typesEqual(t, T_STR)) {
          throw new PhantomError("TypeError", `'${name}' requires 'text', got '${formatType(t)}'.`, args[0]!.span);
        }
        return T_STR;
      }
      case "contains": {
        checkArgCount(2);
        const containerT = this.checkExpr(args[0]!, env);
        if (containerT.kind === "str") {
          const subT = this.checkExpr(args[1]!, env, T_STR);
          if (!typesEqual(subT, T_STR)) {
            throw new PhantomError("TypeError", `'contains' on text expects 'text', got '${formatType(subT)}'.`, args[1]!.span);
          }
          return T_BOOL;
        }
        if (containerT.kind === "list") {
          const itemT = this.checkExpr(args[1]!, env, containerT.element);
          if (!typesEqual(containerT.element, itemT)) {
            throw new PhantomError(
              "TypeError",
              `'contains' on '${formatType(containerT)}' expects '${formatType(containerT.element)}', got '${formatType(itemT)}'.`,
              args[1]!.span,
            );
          }
          return T_BOOL;
        }
        if (containerT.kind === "dict") {
          const keyT = this.checkExpr(args[1]!, env, containerT.key);
          if (!typesEqual(containerT.key, keyT)) {
            throw new PhantomError(
              "TypeError",
              `'contains' on '${formatType(containerT)}' expects key '${formatType(containerT.key)}', got '${formatType(keyT)}'.`,
              args[1]!.span,
            );
          }
          return T_BOOL;
        }
        throw new PhantomError(
          "TypeError",
          `'contains' requires 'text', a list, or a dict, got '${formatType(containerT)}'.`,
          args[0]!.span,
        );
      }
      case "has_key": {
        checkArgCount(2);
        const dictT = this.checkExpr(args[0]!, env);
        if (dictT.kind !== "dict") {
          throw new PhantomError("TypeError", `'has_key' requires a dict, got '${formatType(dictT)}'.`, args[0]!.span);
        }
        const keyT = this.checkExpr(args[1]!, env, dictT.key);
        if (!typesEqual(dictT.key, keyT)) {
          throw new PhantomError(
            "TypeError",
            `'has_key' expects key of type '${formatType(dictT.key)}', got '${formatType(keyT)}'.`,
            args[1]!.span,
          );
        }
        return T_BOOL;
      }
      case "clear_screen": {
        checkArgCount(1);
        const colorT = this.checkExpr(args[0]!, env, T_STR);
        if (!typesEqual(colorT, T_STR)) {
          throw new PhantomError("TypeError", `'clear_screen' expects color 'text', got '${formatType(colorT)}'.`, args[0]!.span);
        }
        return T_VOID;
      }
      case "draw_rect": {
        checkArgCount(5);
        for (let idx = 0; idx < 4; idx++) {
          const t = this.checkExpr(args[idx]!, env, T_INT);
          if (!typesEqual(t, T_INT)) {
            throw new PhantomError("TypeError", `'draw_rect' coordinate/size must be 'whole', got '${formatType(t)}'.`, args[idx]!.span);
          }
        }
        const colorT = this.checkExpr(args[4]!, env, T_STR);
        if (!typesEqual(colorT, T_STR)) {
          throw new PhantomError("TypeError", `'draw_rect' color must be 'text', got '${formatType(colorT)}'.`, args[4]!.span);
        }
        return T_VOID;
      }
      case "draw_circle": {
        checkArgCount(4);
        for (let idx = 0; idx < 3; idx++) {
          const t = this.checkExpr(args[idx]!, env, T_INT);
          if (!typesEqual(t, T_INT)) {
            throw new PhantomError("TypeError", `'draw_circle' coordinate/radius must be 'whole', got '${formatType(t)}'.`, args[idx]!.span);
          }
        }
        const colorT = this.checkExpr(args[3]!, env, T_STR);
        if (!typesEqual(colorT, T_STR)) {
          throw new PhantomError("TypeError", `'draw_circle' color must be 'text', got '${formatType(colorT)}'.`, args[3]!.span);
        }
        return T_VOID;
      }
      case "draw_line": {
        checkArgCount(5);
        for (let idx = 0; idx < 4; idx++) {
          const t = this.checkExpr(args[idx]!, env, T_INT);
          if (!typesEqual(t, T_INT)) {
            throw new PhantomError("TypeError", `'draw_line' coordinates must be 'whole', got '${formatType(t)}'.`, args[idx]!.span);
          }
        }
        const colorT = this.checkExpr(args[4]!, env, T_STR);
        if (!typesEqual(colorT, T_STR)) {
          throw new PhantomError("TypeError", `'draw_line' color must be 'text', got '${formatType(colorT)}'.`, args[4]!.span);
        }
        return T_VOID;
      }
      case "draw_text": {
        checkArgCount(4);
        for (let idx = 0; idx < 2; idx++) {
          const t = this.checkExpr(args[idx]!, env, T_INT);
          if (!typesEqual(t, T_INT)) {
            throw new PhantomError("TypeError", `'draw_text' coordinates must be 'whole', got '${formatType(t)}'.`, args[idx]!.span);
          }
        }
        const msgT = this.checkExpr(args[2]!, env, T_STR);
        const colorT = this.checkExpr(args[3]!, env, T_STR);
        if (!typesEqual(msgT, T_STR) || !typesEqual(colorT, T_STR)) {
          throw new PhantomError("TypeError", `'draw_text' expects (whole, whole, text, text).`, span);
        }
        return T_VOID;
      }
      case "wait": {
        checkArgCount(1);
        const msT = this.checkExpr(args[0]!, env, T_INT);
        if (!typesEqual(msT, T_INT)) {
          throw new PhantomError("TypeError", `'wait' milliseconds must be 'whole', got '${formatType(msT)}'.`, args[0]!.span);
        }
        return T_VOID;
      }
      case "key_down": {
        checkArgCount(1);
        const keyT = this.checkExpr(args[0]!, env, T_STR);
        if (!typesEqual(keyT, T_STR)) {
          throw new PhantomError("TypeError", `'key_down' expects key name 'text', got '${formatType(keyT)}'.`, args[0]!.span);
        }
        return T_BOOL;
      }
      case "keys": {
        checkArgCount(1);
        const dictT = this.checkExpr(args[0]!, env);
        if (dictT.kind !== "dict") {
          throw new PhantomError("TypeError", `'keys' requires a dict, got '${formatType(dictT)}'.`, args[0]!.span);
        }
        return listType(dictT.key);
      }
      case "values": {
        checkArgCount(1);
        const dictT = this.checkExpr(args[0]!, env);
        if (dictT.kind !== "dict") {
          throw new PhantomError("TypeError", `'values' requires a dict, got '${formatType(dictT)}'.`, args[0]!.span);
        }
        return listType(dictT.value);
      }
      case "remove": {
        checkArgCount(2);
        const dictT = this.checkExpr(args[0]!, env);
        if (dictT.kind !== "dict") {
          throw new PhantomError("TypeError", `'remove' requires a dict, got '${formatType(dictT)}'.`, args[0]!.span);
        }
        const keyT = this.checkExpr(args[1]!, env, dictT.key);
        if (!typesEqual(dictT.key, keyT)) {
          throw new PhantomError(
            "TypeError",
            `'remove' expects key of type '${formatType(dictT.key)}', got '${formatType(keyT)}'.`,
            args[1]!.span,
          );
        }
        return T_BOOL;
      }
      case "clear_screen": {
        checkArgCount(1);
        const colorT = this.checkExpr(args[0]!, env, T_STR);
        if (!typesEqual(colorT, T_STR)) {
          throw new PhantomError("TypeError", `'clear_screen' expects color 'text', got '${formatType(colorT)}'.`, args[0]!.span);
        }
        return T_VOID;
      }
      case "draw_rect": {
        checkArgCount(5);
        for (let idx = 0; idx < 4; idx++) {
          const t = this.checkExpr(args[idx]!, env, T_INT);
          if (!typesEqual(t, T_INT)) {
            throw new PhantomError("TypeError", `'draw_rect' coordinate/size must be 'whole', got '${formatType(t)}'.`, args[idx]!.span);
          }
        }
        const colorT = this.checkExpr(args[4]!, env, T_STR);
        if (!typesEqual(colorT, T_STR)) {
          throw new PhantomError("TypeError", `'draw_rect' color must be 'text', got '${formatType(colorT)}'.`, args[4]!.span);
        }
        return T_VOID;
      }
      case "draw_circle": {
        checkArgCount(4);
        for (let idx = 0; idx < 3; idx++) {
          const t = this.checkExpr(args[idx]!, env, T_INT);
          if (!typesEqual(t, T_INT)) {
            throw new PhantomError("TypeError", `'draw_circle' coordinate/radius must be 'whole', got '${formatType(t)}'.`, args[idx]!.span);
          }
        }
        const colorT = this.checkExpr(args[3]!, env, T_STR);
        if (!typesEqual(colorT, T_STR)) {
          throw new PhantomError("TypeError", `'draw_circle' color must be 'text', got '${formatType(colorT)}'.`, args[3]!.span);
        }
        return T_VOID;
      }
      case "draw_line": {
        checkArgCount(5);
        for (let idx = 0; idx < 4; idx++) {
          const t = this.checkExpr(args[idx]!, env, T_INT);
          if (!typesEqual(t, T_INT)) {
            throw new PhantomError("TypeError", `'draw_line' coordinates must be 'whole', got '${formatType(t)}'.`, args[idx]!.span);
          }
        }
        const colorT = this.checkExpr(args[4]!, env, T_STR);
        if (!typesEqual(colorT, T_STR)) {
          throw new PhantomError("TypeError", `'draw_line' color must be 'text', got '${formatType(colorT)}'.`, args[4]!.span);
        }
        return T_VOID;
      }
      case "draw_text": {
        checkArgCount(4);
        for (let idx = 0; idx < 2; idx++) {
          const t = this.checkExpr(args[idx]!, env, T_INT);
          if (!typesEqual(t, T_INT)) {
            throw new PhantomError("TypeError", `'draw_text' coordinates must be 'whole', got '${formatType(t)}'.`, args[idx]!.span);
          }
        }
        const msgT = this.checkExpr(args[2]!, env, T_STR);
        const colorT = this.checkExpr(args[3]!, env, T_STR);
        if (!typesEqual(msgT, T_STR) || !typesEqual(colorT, T_STR)) {
          throw new PhantomError("TypeError", `'draw_text' expects (whole, whole, text, text).`, span);
        }
        return T_VOID;
      }
      case "wait": {
        checkArgCount(1);
        const msT = this.checkExpr(args[0]!, env, T_INT);
        if (!typesEqual(msT, T_INT)) {
          throw new PhantomError("TypeError", `'wait' milliseconds must be 'whole', got '${formatType(msT)}'.`, args[0]!.span);
        }
        return T_VOID;
      }
      case "key_down": {
        checkArgCount(1);
        const keyT = this.checkExpr(args[0]!, env, T_STR);
        if (!typesEqual(keyT, T_STR)) {
          throw new PhantomError("TypeError", `'key_down' expects key name 'text', got '${formatType(keyT)}'.`, args[0]!.span);
        }
        return T_BOOL;
      }
      case "str":
      case "text": {
        checkArgCount(1);
        const t = this.checkExpr(args[0]!, env);
        if (t.kind === "void") {
          throw new PhantomError("TypeError", `Cannot convert 'void' to '${name}'.`, args[0]!.span);
        }
        return T_STR;
      }
      case "int":
      case "whole": {
        checkArgCount(1);
        const t = this.checkExpr(args[0]!, env);
        if (t.kind !== "int" && t.kind !== "float" && t.kind !== "str" && t.kind !== "bool") {
          throw new PhantomError("TypeError", `Cannot convert '${formatType(t)}' to '${name}'.`, args[0]!.span);
        }
        return T_INT;
      }
      case "float":
      case "decimal": {
        checkArgCount(1);
        const t = this.checkExpr(args[0]!, env);
        if (t.kind !== "int" && t.kind !== "float" && t.kind !== "str") {
          throw new PhantomError("TypeError", `Cannot convert '${formatType(t)}' to '${name}'.`, args[0]!.span);
        }
        return T_FLOAT;
      }
      case "type_of": {
        checkArgCount(1);
        this.checkExpr(args[0]!, env);
        return T_STR;
      }
      case "clock": {
        checkArgCount(0);
        return T_FLOAT;
      }
      default:
        throw new PhantomError("TypeError", `Unknown built-in '${name}'.`, span);
    }
  }
}

function findClosestName(target: string, candidates: string[]): string | null {
  let best: string | null = null;
  let bestDist = 3;
  for (const cand of candidates) {
    if (cand === target) continue;
    const dist = levenshtein(target, cand);
    if (dist < bestDist) {
      bestDist = dist;
      best = cand;
    }
  }
  return best;
}

function levenshtein(a: string, b: string): number {
  const dp: number[] = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0]!;
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = dp[j]!;
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j]! + 1, dp[j - 1]! + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[b.length]!;
}
