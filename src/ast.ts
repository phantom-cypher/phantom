import type { Span } from "./diagnostics.ts";

export type TypeExpr =
  | { kind: "NamedType"; name: string; span: Span }
  | { kind: "ListType"; element: TypeExpr; span: Span }
  | { kind: "DictType"; key: TypeExpr; value: TypeExpr; span: Span }
  | { kind: "FnType"; params: TypeExpr[]; returnType: TypeExpr; span: Span };

export interface Param {
  name: string;
  typeExpr: TypeExpr;
  span: Span;
}

export interface ElifBranch {
  condition: Expr;
  body: Stmt[];
  span: Span;
}

export interface RecordField {
  name: string;
  typeExpr: TypeExpr;
  span: Span;
}

export interface WhenArm {
  patterns: Expr[];
  body: Stmt[];
  span: Span;
}

export type Stmt =
  | { kind: "LetStmt"; name: string; typeAnnotation: TypeExpr | null; value: Expr; span: Span }
  | { kind: "AssignStmt"; target: AssignTarget; value: Expr; span: Span }
  | { kind: "FnStmt"; name: string; params: Param[]; returnType: TypeExpr | null; body: Stmt[]; span: Span }
  | { kind: "RecordStmt"; name: string; fields: RecordField[]; span: Span }
  | { kind: "ImportStmt"; path: string; span: Span }
  | { kind: "IfStmt"; condition: Expr; thenBody: Stmt[]; elifs: ElifBranch[]; elseBody: Stmt[] | null; span: Span }
  | { kind: "WhenStmt"; subject: Expr; arms: WhenArm[]; elseBody: Stmt[] | null; span: Span }
  | { kind: "TryStmt"; tryBody: Stmt[]; catchVar: string | null; catchBody: Stmt[]; span: Span }
  | { kind: "WhileStmt"; condition: Expr; body: Stmt[]; span: Span }
  | { kind: "ForStmt"; varName: string; iterable: Expr; body: Stmt[]; span: Span }
  | { kind: "RepeatStmt"; count: Expr; body: Stmt[]; span: Span }
  | { kind: "ReturnStmt"; value: Expr | null; span: Span }
  | { kind: "BreakStmt"; span: Span }
  | { kind: "ContinueStmt"; span: Span }
  | { kind: "ExprStmt"; expr: Expr; span: Span };

export type AssignTarget =
  | { kind: "VarTarget"; name: string; span: Span }
  | { kind: "IndexTarget"; object: Expr; index: Expr; span: Span }
  | { kind: "FieldTarget"; object: Expr; field: string; span: Span };

export type BinaryOp =
  | "+"
  | "-"
  | "*"
  | "/"
  | "%"
  | "=="
  | "!="
  | "<"
  | "<="
  | ">"
  | ">="
  | "and"
  | "or";

export type UnaryOp = "-" | "not";

export type InterpPart =
  | { kind: "lit"; value: string }
  | { kind: "expr"; expr: Expr };

export interface DictEntry {
  key: Expr;
  value: Expr;
  span: Span;
}

export type Expr =
  | { kind: "IntLit"; value: number; span: Span }
  | { kind: "FloatLit"; value: number; span: Span }
  | { kind: "StringLit"; value: string; span: Span }
  | { kind: "InterpStringExpr"; parts: InterpPart[]; span: Span }
  | { kind: "BoolLit"; value: boolean; span: Span }
  | { kind: "IdentExpr"; name: string; span: Span }
  | { kind: "ListExpr"; elements: Expr[]; typeAnnotation?: TypeExpr; span: Span }
  | { kind: "DictExpr"; entries: DictEntry[]; span: Span }
  | { kind: "RangeExpr"; start: Expr; end: Expr; span: Span }
  | { kind: "UnaryExpr"; op: UnaryOp; right: Expr; span: Span }
  | { kind: "BinaryExpr"; op: BinaryOp; left: Expr; right: Expr; span: Span }
  | { kind: "CallExpr"; callee: Expr; args: Expr[]; span: Span }
  | { kind: "IndexExpr"; object: Expr; index: Expr; span: Span }
  | { kind: "FieldExpr"; object: Expr; field: string; span: Span }
  | { kind: "LambdaExpr"; params: Param[]; returnType: TypeExpr; body: Expr; span: Span };

export interface Program {
  statements: Stmt[];
}
