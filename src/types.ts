export interface LoadedModule {
  id: string;
  baseDir: string;
  source: string;
}

export type ModuleLoader = (rawPath: string, fromDir: string) => LoadedModule;

export interface RecordFieldType {
  name: string;
  type: PhantomType;
}

export type PhantomType =
  | { kind: "int" }
  | { kind: "float" }
  | { kind: "str" }
  | { kind: "bool" }
  | { kind: "void" }
  | { kind: "list"; element: PhantomType }
  | { kind: "dict"; key: PhantomType; value: PhantomType }
  | { kind: "fn"; params: PhantomType[]; returnType: PhantomType }
  | { kind: "record"; name: string; fields: RecordFieldType[] }
  | { kind: "builtin"; name: string };

export const T_INT: PhantomType = { kind: "int" };
export const T_FLOAT: PhantomType = { kind: "float" };
export const T_STR: PhantomType = { kind: "str" };
export const T_BOOL: PhantomType = { kind: "bool" };
export const T_VOID: PhantomType = { kind: "void" };

export function listType(element: PhantomType): PhantomType {
  return { kind: "list", element };
}

export function dictType(key: PhantomType, value: PhantomType): PhantomType {
  return { kind: "dict", key, value };
}

export function fnType(params: PhantomType[], returnType: PhantomType): PhantomType {
  return { kind: "fn", params, returnType };
}

export function recordType(name: string, fields: RecordFieldType[]): Extract<PhantomType, { kind: "record" }> {
  return { kind: "record", name, fields };
}

export function typesEqual(a: PhantomType, b: PhantomType): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "list" && b.kind === "list") {
    return typesEqual(a.element, b.element);
  }
  if (a.kind === "dict" && b.kind === "dict") {
    return typesEqual(a.key, b.key) && typesEqual(a.value, b.value);
  }
  if (a.kind === "fn" && b.kind === "fn") {
    if (a.params.length !== b.params.length) return false;
    return (
      a.params.every((p, idx) => typesEqual(p, b.params[idx]!)) &&
      typesEqual(a.returnType, b.returnType)
    );
  }
  if (a.kind === "record" && b.kind === "record") {
    return a.name === b.name;
  }
  if (a.kind === "builtin" && b.kind === "builtin") {
    return a.name === b.name;
  }
  return true;
}

export function formatType(t: PhantomType): string {
  switch (t.kind) {
    case "int":
      return "whole";
    case "float":
      return "decimal";
    case "str":
      return "text";
    case "bool":
    case "void":
      return t.kind;
    case "list":
      return `list of ${formatType(t.element)}`;
    case "dict":
      return `dict of ${formatType(t.key)} to ${formatType(t.value)}`;
    case "fn":
      return `fn(${t.params.map(formatType).join(", ")}) -> ${formatType(t.returnType)}`;
    case "record":
      return t.name;
    case "builtin":
      return `<builtin ${t.name}>`;
  }
}
