export interface Span {
  line: number;
  col: number;
  length: number;
}

export type ErrorPhase = "LexError" | "ParseError" | "TypeError" | "RuntimeError";

export class PhantomError extends Error {
  readonly phase: ErrorPhase;
  readonly span: Span;

  constructor(phase: ErrorPhase, message: string, span: Span) {
    super(message);
    this.name = phase;
    this.phase = phase;
    this.span = span;
  }
}

export function formatError(err: PhantomError, source: string, fileName = "<repl>"): string {
  const lines = source.split(/\r?\n/);
  const lineIndex = err.span.line - 1;
  const lineText = lines[lineIndex] ?? "";
  const lineNumStr = String(err.span.line);
  const pad = " ".repeat(lineNumStr.length);
  const caretOffset = Math.max(0, err.span.col - 1);
  const caretLen = Math.max(1, err.span.length);
  const carets = "^".repeat(caretLen);

  return [
    `${err.phase}: ${err.message}`,
    `  --> ${fileName}:${err.span.line}:${err.span.col}`,
    `   ${pad} |`,
    `   ${lineNumStr} | ${lineText}`,
    `   ${pad} | ${" ".repeat(caretOffset)}${carets}`,
  ].join("\n");
}
