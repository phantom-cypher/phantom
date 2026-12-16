import type { Span } from "./diagnostics.ts";
import type { BinaryOp } from "./ast.ts";

export interface FnProto {
  name: string;
  params: string[];
  chunk: BytecodeChunk;
}

export type Instruction =
  | { op: "PUSH_INT"; value: number; span: Span }
  | { op: "PUSH_FLOAT"; value: number; span: Span }
  | { op: "PUSH_STR"; value: string; span: Span }
  | { op: "PUSH_BOOL"; value: boolean; span: Span }
  | { op: "PUSH_VOID"; span: Span }
  | { op: "POP"; span: Span }
  | { op: "DUP"; span: Span }
  | { op: "PUSH_SCOPE"; span: Span }
  | { op: "POP_SCOPE"; span: Span }
  | { op: "DEFINE_VAR"; name: string; span: Span }
  | { op: "LOAD_VAR"; name: string; span: Span }
  | { op: "STORE_VAR"; name: string; span: Span }
  | { op: "BUILD_LIST"; count: number; span: Span }
  | { op: "BUILD_DICT"; count: number; span: Span }
  | { op: "BUILD_RANGE"; span: Span }
  | { op: "FORMAT_INTERP"; count: number; span: Span }
  | { op: "INDEX_GET"; span: Span }
  | { op: "INDEX_SET"; span: Span }
  | { op: "FIELD_GET"; field: string; span: Span }
  | { op: "FIELD_SET"; field: string; span: Span }
  | { op: "UNARY_NEG"; span: Span }
  | { op: "UNARY_NOT"; span: Span }
  | { op: "BINARY"; operator: Exclude<BinaryOp, "and" | "or">; span: Span }
  | { op: "JUMP"; target: number; span: Span }
  | { op: "JUMP_IF_FALSE"; target: number; span: Span }
  | { op: "JUMP_IF_FALSE_KEEP"; target: number; span: Span }
  | { op: "JUMP_IF_TRUE_KEEP"; target: number; span: Span }
  | { op: "FOR_PREP"; slotName: string; span: Span }
  | { op: "FOR_STEP"; slotName: string; loopVar: string; endTarget: number; span: Span }
  | { op: "REPEAT_PREP"; slotName: string; span: Span }
  | { op: "REPEAT_STEP"; slotName: string; endTarget: number; span: Span }
  | { op: "WHEN_MATCH"; span: Span }
  | { op: "MAKE_FN"; proto: FnProto; span: Span }
  | { op: "DEFINE_RECORD"; name: string; fields: string[]; span: Span }
  | { op: "IMPORT_MOD"; path: string; span: Span }
  | { op: "CALL"; argCount: number; span: Span }
  | { op: "RETURN"; span: Span }
  | { op: "PUSH_TRY"; catchTarget: number; catchVar: string | null; span: Span }
  | { op: "POP_TRY"; span: Span };

export interface BytecodeChunk {
  instructions: Instruction[];
}
