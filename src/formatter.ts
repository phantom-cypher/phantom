import { tokenize } from "./lexer.ts";
import { parse } from "./parser.ts";

function formatCodeSegment(seg: string): string {
  // Normalize multi-char operators, single-char operators, commas, colons, and brackets
  const tokens: string[] = [];
  let i = 0;

  while (i < seg.length) {
    const ch = seg[i]!;
    if (ch === " " || ch === "\t") {
      i++;
      continue;
    }

    const two = seg.slice(i, i + 2);
    if (two === "->" || two === "==" || two === "!=" || two === "<=" || two === ">=") {
      tokens.push(two);
      i += 2;
      continue;
    }

    if ("+-*/%=<>:,()[]{}".includes(ch)) {
      tokens.push(ch);
      i++;
      continue;
    }

    let word = "";
    while (i < seg.length && !/[\s+\-*/%=<>:,()[\]{}]/.test(seg[i]!)) {
      word += seg[i]!;
      i++;
    }
    if (word.length > 0) {
      tokens.push(word);
    }
  }

  let out = "";
  for (let idx = 0; idx < tokens.length; idx++) {
    const tok = tokens[idx]!;
    const prev = idx > 0 ? tokens[idx - 1]! : "";
    const next = idx + 1 < tokens.length ? tokens[idx + 1]! : "";

    const isBinaryOp = (t: string) =>
      ["+", "*", "/", "%", "=", "==", "!=", "<", "<=", ">", ">=", "->"].includes(t);

    if (tok === "-") {
      const isUnary =
        prev === "" ||
        prev === "(" ||
        prev === "[" ||
        prev === "{" ||
        prev === "," ||
        prev === ":" ||
        isBinaryOp(prev) ||
        ["return", "if", "elif", "while", "when", "is", "and", "or", "not", "to", "in"].includes(prev);
      if (isUnary) {
        if (out.length > 0 && !out.endsWith(" ") && !out.endsWith("(") && !out.endsWith("[") && !out.endsWith("{")) {
          out += " ";
        }
        out += "-";
      } else {
        out = out.trimEnd() + " - ";
      }
      continue;
    }

    if (isBinaryOp(tok)) {
      out = out.trimEnd() + ` ${tok} `;
      continue;
    }

    if (tok === ",") {
      out = out.trimEnd() + (next === ")" || next === "]" || next === "}" ? "," : ", ");
      continue;
    }

    if (tok === ":") {
      // Block colon (at end of line) has no space after; type/dict colon has space after
      out = out.trimEnd() + (next === "" ? ":" : ": ");
      continue;
    }

    if (tok === "(" || tok === "[") {
      // Keep space after keywords or operators before '(' / '[', strip space after function name
      const needsSpaceBefore =
        prev !== "" &&
        (isBinaryOp(prev) ||
          prev === "," ||
          prev === ":" ||
          prev === "return" ||
          prev === "if" ||
          prev === "elif" ||
          prev === "while" ||
          prev === "and" ||
          prev === "or" ||
          prev === "not" ||
          prev === "in" ||
          prev === "to" ||
          prev === "is");
      if (needsSpaceBefore && !out.endsWith(" ")) {
        out += " ";
      }
      out += tok;
      continue;
    }

    if (tok === ")" || tok === "]") {
      out = out.trimEnd() + tok;
      continue;
    }

    if (tok === "{") {
      if (prev !== "" && !out.endsWith(" ") && !out.endsWith("(") && !out.endsWith("[")) {
        out += " ";
      }
      out += "{";
      continue;
    }

    if (tok === "}") {
      out = out.trimEnd() + "}";
      continue;
    }

    if (tok === ".") {
      out = out.trimEnd() + ".";
      continue;
    }

    // Word / number / dot-chained token
    if (
      out.length > 0 &&
      !out.endsWith(" ") &&
      !out.endsWith("(") &&
      !out.endsWith("[") &&
      !out.endsWith("{") &&
      !out.endsWith(".") &&
      !(prev === "-" && (idx < 2 || ["(", "[", "{", ",", ":", "=", "==", "!=", "<", "<=", ">", ">=", "+", "*", "/", "%", "->", "return"].includes(tokens[idx - 2]!)))
    ) {
      if (!tok.startsWith(".")) {
        out += " ";
      }
    }
    out += tok;
  }

  return out.trim();
}

function formatLineContent(raw: string): string {
  // Split line into string literals, code segments, and trailing # comment while preserving strings/comments verbatim
  let out = "";
  let i = 0;
  let codeStart = 0;

  while (i < raw.length) {
    const ch = raw[i]!;
    if (ch === "#") {
      const codePart = formatCodeSegment(raw.slice(codeStart, i));
      if (codePart.length > 0) {
        out += (out.length > 0 && !out.endsWith(" ") ? " " : "") + codePart + " ";
      }
      out += raw.slice(i).trimEnd();
      return out.trimEnd();
    }
    if (ch === '"' || ch === "'") {
      const before = formatCodeSegment(raw.slice(codeStart, i));
      if (before.length > 0) {
        const needsSpace =
          out.length > 0 &&
          !out.endsWith(" ") &&
          !out.endsWith("(") &&
          !out.endsWith("[") &&
          !out.endsWith("{") &&
          !before.startsWith(":") &&
          !before.startsWith(",") &&
          !before.startsWith(")") &&
          !before.startsWith("]") &&
          !before.startsWith("}");
        out += (needsSpace ? " " : "") + before;
      }
      if (
        out.length > 0 &&
        !out.endsWith(" ") &&
        !out.endsWith("(") &&
        !out.endsWith("[") &&
        !out.endsWith("{")
      ) {
        out += " ";
      }
      const quote = ch;
      let j = i + 1;
      while (j < raw.length) {
        if (raw[j] === "\\" && j + 1 < raw.length) {
          j += 2;
          continue;
        }
        if (raw[j] === quote) {
          j++;
          break;
        }
        j++;
      }
      out += raw.slice(i, j);
      i = j;
      codeStart = j;
      // Add space after string if followed by operator/keyword
      const rest = raw.slice(j).trimStart();
      if (rest.length > 0 && !rest.startsWith(",") && !rest.startsWith(")") && !rest.startsWith("]") && !rest.startsWith("}") && !rest.startsWith(":")) {
        out += " ";
      }
      continue;
    }
    i++;
  }

  const tail = formatCodeSegment(raw.slice(codeStart));
  if (tail.length > 0) {
    const needsSpace =
      out.length > 0 &&
      !out.endsWith(" ") &&
      !out.endsWith("(") &&
      !out.endsWith("[") &&
      !out.endsWith("{") &&
      !tail.startsWith(",") &&
      !tail.startsWith(")") &&
      !tail.startsWith("]") &&
      !tail.startsWith("}") &&
      !tail.startsWith(":");
    out += (needsSpace ? " " : "") + tail;
  }
  return out.trimEnd();
}

/**
 * Formats valid P.H.A.N.T.O.M. source code with consistent 4-space indentation,
 * clean operator spacing, and preserved comments/strings.
 */
export function formatSource(source: string): string {
  // Validate syntax first so invalid source is never partially rewritten
  parse(tokenize(source));

  const lines = source.split(/\r?\n/);
  const indentStack: number[] = [0];
  const formatted: string[] = [];
  let consecutiveBlanks = 0;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed.length === 0) {
      if (formatted.length > 0 && consecutiveBlanks === 0) {
        formatted.push("");
        consecutiveBlanks = 1;
      }
      continue;
    }
    consecutiveBlanks = 0;

    let spaces = 0;
    while (spaces < rawLine.length && rawLine[spaces] === " ") {
      spaces++;
    }

    const top = indentStack[indentStack.length - 1]!;
    if (spaces > top) {
      indentStack.push(spaces);
    } else if (spaces < top) {
      while (indentStack.length > 1 && indentStack[indentStack.length - 1]! > spaces) {
        indentStack.pop();
      }
    }

    const depth = Math.max(0, indentStack.length - 1);
    const body = formatLineContent(trimmed);
    formatted.push(`${"    ".repeat(depth)}${body}`);
  }

  while (formatted.length > 0 && formatted[formatted.length - 1] === "") {
    formatted.pop();
  }
  return formatted.length > 0 ? formatted.join("\n") + "\n" : "";
}
