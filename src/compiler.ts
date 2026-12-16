import type { Span } from "./diagnostics.ts";
import type { Expr, Program, Stmt } from "./ast.ts";
import type { BytecodeChunk, FnProto, Instruction } from "./bytecode.ts";

interface LoopContext {
  scopeDepth: number;
  tryDepth: number;
  continueTarget: number;
  breakPatches: number[];
  continuePatches: number[];
}

export class BytecodeCompiler {
  private readonly instructions: Instruction[] = [];
  private readonly loopStack: LoopContext[] = [];
  private scopeDepth = 0;
  private tryDepth = 0;
  private tempCounter = 0;

  compileProgram(program: Program): BytecodeChunk {
    for (let i = 0; i < program.statements.length; i++) {
      const stmt = program.statements[i]!;
      const isLast = i === program.statements.length - 1;
      this.compileStmt(stmt, isLast);
    }
    if (program.statements.length === 0 || program.statements[program.statements.length - 1]!.kind !== "ExprStmt") {
      this.emit({ op: "PUSH_VOID", span: { line: 1, col: 1, length: 1 } });
    }
    this.emit({ op: "RETURN", span: { line: 1, col: 1, length: 1 } });
    return { instructions: this.instructions };
  }

  private compileFunctionBody(stmts: Stmt[], span: Span): BytecodeChunk {
    for (const stmt of stmts) {
      this.compileStmt(stmt, false);
    }
    this.emit({ op: "PUSH_VOID", span });
    this.emit({ op: "RETURN", span });
    return { instructions: this.instructions };
  }

  private compileLambdaBody(expr: Expr): BytecodeChunk {
    this.compileExpr(expr);
    this.emit({ op: "RETURN", span: expr.span });
    return { instructions: this.instructions };
  }

  private emit(inst: Instruction): number {
    this.instructions.push(inst);
    return this.instructions.length - 1;
  }

  private currentOffset(): number {
    return this.instructions.length;
  }

  private patchJump(index: number, target: number): void {
    const inst = this.instructions[index]!;
    if (
      inst.op === "JUMP" ||
      inst.op === "JUMP_IF_FALSE" ||
      inst.op === "JUMP_IF_FALSE_KEEP" ||
      inst.op === "JUMP_IF_TRUE_KEEP"
    ) {
      inst.target = target;
    } else if (inst.op === "FOR_STEP" || inst.op === "REPEAT_STEP") {
      inst.endTarget = target;
    } else if (inst.op === "PUSH_TRY") {
      inst.catchTarget = target;
    }
  }

  private compileBlock(stmts: Stmt[]): void {
    for (const s of stmts) {
      this.compileStmt(s, false);
    }
  }

  private nextTemp(prefix: string): string {
    return `$${prefix}_${this.tempCounter++}`;
  }

  private compileStmt(stmt: Stmt, keepExprResult: boolean): void {
    switch (stmt.kind) {
      case "LetStmt":
        this.compileExpr(stmt.value);
        this.emit({ op: "DEFINE_VAR", name: stmt.name, span: stmt.span });
        return;

      case "AssignStmt":
        if (stmt.target.kind === "VarTarget") {
          this.compileExpr(stmt.value);
          this.emit({ op: "STORE_VAR", name: stmt.target.name, span: stmt.target.span });
          return;
        }
        if (stmt.target.kind === "FieldTarget") {
          this.compileExpr(stmt.target.object);
          this.compileExpr(stmt.value);
          this.emit({ op: "FIELD_SET", field: stmt.target.field, span: stmt.target.span });
          return;
        }
        this.compileExpr(stmt.target.object);
        this.compileExpr(stmt.target.index);
        this.compileExpr(stmt.value);
        this.emit({ op: "INDEX_SET", span: stmt.target.span });
        return;

      case "RecordStmt":
        this.emit({
          op: "DEFINE_RECORD",
          name: stmt.name,
          fields: stmt.fields.map((f) => f.name),
          span: stmt.span,
        });
        return;

      case "ImportStmt":
        this.emit({ op: "IMPORT_MOD", path: stmt.path, span: stmt.span });
        return;

      case "FnStmt": {
        const sub = new BytecodeCompiler();
        const proto: FnProto = {
          name: stmt.name,
          params: stmt.params.map((p) => p.name),
          chunk: sub.compileFunctionBody(stmt.body, stmt.span),
        };
        this.emit({ op: "MAKE_FN", proto, span: stmt.span });
        this.emit({ op: "DEFINE_VAR", name: stmt.name, span: stmt.span });
        return;
      }

      case "IfStmt": {
        const endJumps: number[] = [];
        this.compileExpr(stmt.condition);
        let nextBranch = this.emit({ op: "JUMP_IF_FALSE", target: 0, span: stmt.condition.span });

        this.scopeDepth++;
        this.emit({ op: "PUSH_SCOPE", span: stmt.span });
        this.compileBlock(stmt.thenBody);
        this.emit({ op: "POP_SCOPE", span: stmt.span });
        this.scopeDepth--;
        endJumps.push(this.emit({ op: "JUMP", target: 0, span: stmt.span }));

        for (const elif of stmt.elifs) {
          this.patchJump(nextBranch, this.currentOffset());
          this.compileExpr(elif.condition);
          nextBranch = this.emit({ op: "JUMP_IF_FALSE", target: 0, span: elif.condition.span });

          this.scopeDepth++;
          this.emit({ op: "PUSH_SCOPE", span: elif.span });
          this.compileBlock(elif.body);
          this.emit({ op: "POP_SCOPE", span: elif.span });
          this.scopeDepth--;
          endJumps.push(this.emit({ op: "JUMP", target: 0, span: elif.span }));
        }

        this.patchJump(nextBranch, this.currentOffset());
        if (stmt.elseBody) {
          this.scopeDepth++;
          this.emit({ op: "PUSH_SCOPE", span: stmt.span });
          this.compileBlock(stmt.elseBody);
          this.emit({ op: "POP_SCOPE", span: stmt.span });
          this.scopeDepth--;
        }

        const endAddr = this.currentOffset();
        for (const j of endJumps) {
          this.patchJump(j, endAddr);
        }
        return;
      }

      case "WhenStmt": {
        const subjectSlot = this.nextTemp("when");
        this.scopeDepth++;
        this.emit({ op: "PUSH_SCOPE", span: stmt.span });
        this.compileExpr(stmt.subject);
        this.emit({ op: "DEFINE_VAR", name: subjectSlot, span: stmt.subject.span });

        const endJumps: number[] = [];
        for (const arm of stmt.arms) {
          const bodyJumps: number[] = [];
          for (const pat of arm.patterns) {
            this.emit({ op: "LOAD_VAR", name: subjectSlot, span: pat.span });
            this.compileExpr(pat);
            this.emit({ op: "WHEN_MATCH", span: pat.span });
            const miss = this.emit({ op: "JUMP_IF_FALSE", target: 0, span: pat.span });
            bodyJumps.push(this.emit({ op: "JUMP", target: 0, span: pat.span }));
            this.patchJump(miss, this.currentOffset());
          }
          const skipArm = this.emit({ op: "JUMP", target: 0, span: arm.span });
          const bodyStart = this.currentOffset();
          for (const bj of bodyJumps) {
            this.patchJump(bj, bodyStart);
          }
          this.scopeDepth++;
          this.emit({ op: "PUSH_SCOPE", span: arm.span });
          this.compileBlock(arm.body);
          this.emit({ op: "POP_SCOPE", span: arm.span });
          this.scopeDepth--;
          endJumps.push(this.emit({ op: "JUMP", target: 0, span: arm.span }));
          this.patchJump(skipArm, this.currentOffset());
        }

        if (stmt.elseBody) {
          this.scopeDepth++;
          this.emit({ op: "PUSH_SCOPE", span: stmt.span });
          this.compileBlock(stmt.elseBody);
          this.emit({ op: "POP_SCOPE", span: stmt.span });
          this.scopeDepth--;
        }

        const endAddr = this.currentOffset();
        for (const ej of endJumps) {
          this.patchJump(ej, endAddr);
        }
        this.emit({ op: "POP_SCOPE", span: stmt.span });
        this.scopeDepth--;
        return;
      }

      case "TryStmt": {
        const pushTryIdx = this.emit({
          op: "PUSH_TRY",
          catchTarget: 0,
          catchVar: stmt.catchVar,
          span: stmt.span,
        });
        this.tryDepth++;
        this.scopeDepth++;
        this.emit({ op: "PUSH_SCOPE", span: stmt.span });
        this.compileBlock(stmt.tryBody);
        this.emit({ op: "POP_SCOPE", span: stmt.span });
        this.scopeDepth--;
        this.emit({ op: "POP_TRY", span: stmt.span });
        this.tryDepth--;

        const endJump = this.emit({ op: "JUMP", target: 0, span: stmt.span });
        this.patchJump(pushTryIdx, this.currentOffset());

        // VM pushes catch scope with catchVar already populated
        this.scopeDepth++;
        this.compileBlock(stmt.catchBody);
        this.emit({ op: "POP_SCOPE", span: stmt.span });
        this.scopeDepth--;
        this.patchJump(endJump, this.currentOffset());
        return;
      }

      case "WhileStmt": {
        const loopStart = this.currentOffset();
        this.compileExpr(stmt.condition);
        const exitJump = this.emit({ op: "JUMP_IF_FALSE", target: 0, span: stmt.condition.span });

        const ctx: LoopContext = {
          scopeDepth: this.scopeDepth,
          tryDepth: this.tryDepth,
          continueTarget: loopStart,
          breakPatches: [exitJump],
          continuePatches: [],
        };
        this.loopStack.push(ctx);
        this.scopeDepth++;
        this.emit({ op: "PUSH_SCOPE", span: stmt.span });
        this.compileBlock(stmt.body);
        this.emit({ op: "POP_SCOPE", span: stmt.span });
        this.scopeDepth--;
        this.emit({ op: "JUMP", target: loopStart, span: stmt.span });
        this.loopStack.pop();

        const loopEnd = this.currentOffset();
        for (const bp of ctx.breakPatches) {
          this.patchJump(bp, loopEnd);
        }
        return;
      }

      case "ForStmt": {
        const slot = this.nextTemp("for");
        this.scopeDepth++;
        this.emit({ op: "PUSH_SCOPE", span: stmt.span });
        this.compileExpr(stmt.iterable);
        this.emit({ op: "FOR_PREP", slotName: slot, span: stmt.iterable.span });

        const loopStart = this.currentOffset();
        const stepIdx = this.emit({
          op: "FOR_STEP",
          slotName: slot,
          loopVar: stmt.varName,
          endTarget: 0,
          span: stmt.span,
        });

        const ctx: LoopContext = {
          scopeDepth: this.scopeDepth,
          tryDepth: this.tryDepth,
          continueTarget: loopStart,
          breakPatches: [stepIdx],
          continuePatches: [],
        };
        this.loopStack.push(ctx);
        this.scopeDepth++;
        this.emit({ op: "PUSH_SCOPE", span: stmt.span });
        this.emit({ op: "LOAD_VAR", name: stmt.varName, span: stmt.span });
        this.emit({ op: "DEFINE_VAR", name: stmt.varName, span: stmt.span });
        this.compileBlock(stmt.body);
        this.emit({ op: "POP_SCOPE", span: stmt.span });
        this.scopeDepth--;
        this.emit({ op: "JUMP", target: loopStart, span: stmt.span });
        this.loopStack.pop();

        const loopEnd = this.currentOffset();
        for (const bp of ctx.breakPatches) {
          this.patchJump(bp, loopEnd);
        }
        this.emit({ op: "POP_SCOPE", span: stmt.span });
        this.scopeDepth--;
        return;
      }

      case "RepeatStmt": {
        const slot = this.nextTemp("rep");
        this.scopeDepth++;
        this.emit({ op: "PUSH_SCOPE", span: stmt.span });
        this.compileExpr(stmt.count);
        this.emit({ op: "REPEAT_PREP", slotName: slot, span: stmt.count.span });

        const loopStart = this.currentOffset();
        const stepIdx = this.emit({ op: "REPEAT_STEP", slotName: slot, endTarget: 0, span: stmt.span });

        const ctx: LoopContext = {
          scopeDepth: this.scopeDepth,
          tryDepth: this.tryDepth,
          continueTarget: loopStart,
          breakPatches: [stepIdx],
          continuePatches: [],
        };
        this.loopStack.push(ctx);
        this.scopeDepth++;
        this.emit({ op: "PUSH_SCOPE", span: stmt.span });
        this.compileBlock(stmt.body);
        this.emit({ op: "POP_SCOPE", span: stmt.span });
        this.scopeDepth--;
        this.emit({ op: "JUMP", target: loopStart, span: stmt.span });
        this.loopStack.pop();

        const loopEnd = this.currentOffset();
        for (const bp of ctx.breakPatches) {
          this.patchJump(bp, loopEnd);
        }
        this.emit({ op: "POP_SCOPE", span: stmt.span });
        this.scopeDepth--;
        return;
      }

      case "ReturnStmt":
        if (stmt.value) {
          this.compileExpr(stmt.value);
        } else {
          this.emit({ op: "PUSH_VOID", span: stmt.span });
        }
        this.emit({ op: "RETURN", span: stmt.span });
        return;

      case "BreakStmt": {
        const ctx = this.loopStack[this.loopStack.length - 1]!;
        for (let t = this.tryDepth; t > ctx.tryDepth; t--) {
          this.emit({ op: "POP_TRY", span: stmt.span });
        }
        for (let s = this.scopeDepth; s > ctx.scopeDepth; s--) {
          this.emit({ op: "POP_SCOPE", span: stmt.span });
        }
        ctx.breakPatches.push(this.emit({ op: "JUMP", target: 0, span: stmt.span }));
        return;
      }

      case "ContinueStmt": {
        const ctx = this.loopStack[this.loopStack.length - 1]!;
        for (let t = this.tryDepth; t > ctx.tryDepth; t--) {
          this.emit({ op: "POP_TRY", span: stmt.span });
        }
        for (let s = this.scopeDepth; s > ctx.scopeDepth; s--) {
          this.emit({ op: "POP_SCOPE", span: stmt.span });
        }
        this.emit({ op: "JUMP", target: ctx.continueTarget, span: stmt.span });
        return;
      }

      case "ExprStmt":
        this.compileExpr(stmt.expr);
        if (!keepExprResult) {
          this.emit({ op: "POP", span: stmt.span });
        }
        return;
    }
  }

  private compileExpr(expr: Expr): void {
    switch (expr.kind) {
      case "IntLit":
        this.emit({ op: "PUSH_INT", value: expr.value, span: expr.span });
        return;
      case "FloatLit":
        this.emit({ op: "PUSH_FLOAT", value: expr.value, span: expr.span });
        return;
      case "StringLit":
        this.emit({ op: "PUSH_STR", value: expr.value, span: expr.span });
        return;
      case "BoolLit":
        this.emit({ op: "PUSH_BOOL", value: expr.value, span: expr.span });
        return;
      case "IdentExpr":
        this.emit({ op: "LOAD_VAR", name: expr.name, span: expr.span });
        return;
      case "InterpStringExpr":
        for (const part of expr.parts) {
          if (part.kind === "lit") {
            this.emit({ op: "PUSH_STR", value: part.value, span: expr.span });
          } else {
            this.compileExpr(part.expr);
          }
        }
        this.emit({ op: "FORMAT_INTERP", count: expr.parts.length, span: expr.span });
        return;
      case "RangeExpr":
        this.compileExpr(expr.start);
        this.compileExpr(expr.end);
        this.emit({ op: "BUILD_RANGE", span: expr.span });
        return;
      case "ListExpr":
        for (const el of expr.elements) {
          this.compileExpr(el);
        }
        this.emit({ op: "BUILD_LIST", count: expr.elements.length, span: expr.span });
        return;
      case "DictExpr":
        for (const entry of expr.entries) {
          this.compileExpr(entry.key);
          this.compileExpr(entry.value);
        }
        this.emit({ op: "BUILD_DICT", count: expr.entries.length, span: expr.span });
        return;
      case "LambdaExpr": {
        const sub = new BytecodeCompiler();
        const proto: FnProto = {
          name: "<lambda>",
          params: expr.params.map((p) => p.name),
          chunk: sub.compileLambdaBody(expr.body),
        };
        this.emit({ op: "MAKE_FN", proto, span: expr.span });
        return;
      }
      case "UnaryExpr":
        this.compileExpr(expr.right);
        this.emit({ op: expr.op === "-" ? "UNARY_NEG" : "UNARY_NOT", span: expr.span });
        return;
      case "BinaryExpr":
        if (expr.op === "and") {
          this.compileExpr(expr.left);
          const skipRight = this.emit({ op: "JUMP_IF_FALSE_KEEP", target: 0, span: expr.span });
          this.emit({ op: "POP", span: expr.span });
          this.compileExpr(expr.right);
          this.patchJump(skipRight, this.currentOffset());
          return;
        }
        if (expr.op === "or") {
          this.compileExpr(expr.left);
          const skipRight = this.emit({ op: "JUMP_IF_TRUE_KEEP", target: 0, span: expr.span });
          this.emit({ op: "POP", span: expr.span });
          this.compileExpr(expr.right);
          this.patchJump(skipRight, this.currentOffset());
          return;
        }
        this.compileExpr(expr.left);
        this.compileExpr(expr.right);
        this.emit({ op: "BINARY", operator: expr.op, span: expr.span });
        return;
      case "IndexExpr":
        this.compileExpr(expr.object);
        this.compileExpr(expr.index);
        this.emit({ op: "INDEX_GET", span: expr.span });
        return;
      case "FieldExpr":
        this.compileExpr(expr.object);
        this.emit({ op: "FIELD_GET", field: expr.field, span: expr.span });
        return;
      case "CallExpr":
        this.compileExpr(expr.callee);
        for (const a of expr.args) {
          this.compileExpr(a);
        }
        this.emit({ op: "CALL", argCount: expr.args.length, span: expr.span });
        return;
    }
  }
}

export function compileToBytecode(program: Program): BytecodeChunk {
  return new BytecodeCompiler().compileProgram(program);
}
