import { PhantomError, type Span } from "./diagnostics.ts";

export type TokenType =
  // Literals & identifiers
  | "INT"
  | "FLOAT"
  | "STRING"
  | "INTERP_START"
  | "INTERP_MID"
  | "INTERP_END"
  | "IDENT"
  // Keywords
  | "LET"
  | "FN"
  | "RETURN"
  | "IF"
  | "ELIF"
  | "ELSE"
  | "WHILE"
  | "FOR"
  | "REPEAT"
  | "IN"
  | "TO"
  | "IS"
  | "WHEN"
  | "RECORD"
  | "IMPORT"
  | "TRY"
  | "CATCH"
  | "BREAK"
  | "CONTINUE"
  | "TRUE"
  | "FALSE"
  | "AND"
  | "OR"
  | "NOT"
  // Operators & punctuation
  | "PLUS"
  | "MINUS"
  | "STAR"
  | "SLASH"
  | "PERCENT"
  | "EQ"
  | "EQEQ"
  | "NEQ"
  | "LT"
  | "LTE"
  | "GT"
  | "GTE"
  | "ARROW"
  | "COLON"
  | "COMMA"
  | "DOT"
  | "LPAREN"
  | "RPAREN"
  | "LBRACKET"
  | "RBRACKET"
  | "LBRACE"
  | "RBRACE"
  // Structure
  | "NEWLINE"
  | "INDENT"
  | "DEDENT"
  | "EOF";

export interface Token {
  type: TokenType;
  lexeme: string;
  span: Span;
}

const KEYWORDS: Record<string, TokenType> = {
  let: "LET",
  fn: "FN",
  return: "RETURN",
  if: "IF",
  elif: "ELIF",
  else: "ELSE",
  while: "WHILE",
  for: "FOR",
  repeat: "REPEAT",
  in: "IN",
  to: "TO",
  is: "IS",
  when: "WHEN",
  record: "RECORD",
  import: "IMPORT",
  try: "TRY",
  catch: "CATCH",
  break: "BREAK",
  continue: "CONTINUE",
  true: "TRUE",
  false: "FALSE",
  and: "AND",
  or: "OR",
  not: "NOT",
};

interface InterpContext {
  quote: string;
  braceDepth: number;
  startLine: number;
  startCol: number;
}

function isDigit(ch: string): boolean {
  return ch >= "0" && ch <= "9";
}

function isAlpha(ch: string): boolean {
  return (ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || ch === "_";
}

function isAlphaNumeric(ch: string): boolean {
  return isAlpha(ch) || isDigit(ch);
}

/**
 * Tokenizes Phantom source code, emitting Python-style INDENT/DEDENT tokens
 * and supporting "{expr}" string interpolation.
 */
export function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  const indentStack: number[] = [0];
  const interpStack: InterpContext[] = [];
  let i = 0;
  let line = 1;
  let col = 1;
  let atLineStart = true;
  let bracketDepth = 0;

  const peek = (offset = 0): string => source[i + offset] ?? "\0";

  const advance = (): string => {
    const ch = source[i++] ?? "\0";
    if (ch === "\n") {
      line++;
      col = 1;
    } else {
      col++;
    }
    return ch;
  };

  const push = (type: TokenType, lexeme: string, startLine: number, startCol: number, length = lexeme.length) => {
    tokens.push({
      type,
      lexeme,
      span: { line: startLine, col: startCol, length: Math.max(1, length) },
    });
  };

  const scanStringSegment = (quote: string, startLine: number, startCol: number, continuingInterp: boolean) => {
    let value = "";
    while (i < source.length) {
      const c = peek();
      if (c === "\n") {
        break;
      }
      if (c === quote) {
        advance();
        push(continuingInterp ? "INTERP_END" : "STRING", value, startLine, startCol, col - startCol);
        return;
      }
      if (c === "{") {
        advance();
        push(continuingInterp ? "INTERP_MID" : "INTERP_START", value, startLine, startCol, col - startCol);
        interpStack.push({ quote, braceDepth: 0, startLine, startCol });
        bracketDepth++;
        return;
      }
      if (c === "\\") {
        advance();
        const esc = advance();
        switch (esc) {
          case "n":
            value += "\n";
            break;
          case "t":
            value += "\t";
            break;
          case "r":
            value += "\r";
            break;
          case "\\":
            value += "\\";
            break;
          case '"':
            value += '"';
            break;
          case "'":
            value += "'";
            break;
          case "{":
            value += "{";
            break;
          case "}":
            value += "}";
            break;
          default:
            throw new PhantomError("LexError", `Unknown escape sequence '\\${esc}'.`, {
              line,
              col: Math.max(1, col - 2),
              length: 2,
            });
        }
      } else {
        value += advance();
      }
    }

    throw new PhantomError("LexError", "Unterminated string literal.", {
      line: startLine,
      col: startCol,
      length: 1,
    });
  };

  while (i < source.length) {
    // Handle indentation at the start of a logical line (only outside () / [] / {})
    if (atLineStart && bracketDepth === 0) {
      let spaces = 0;
      const indentStartCol = col;
      while (i < source.length) {
        const ch = peek();
        if (ch === " ") {
          spaces++;
          advance();
        } else if (ch === "\t") {
          throw new PhantomError("LexError", "Tabs are not allowed for indentation; use spaces.", {
            line,
            col,
            length: 1,
          });
        } else {
          break;
        }
      }

      const next = peek();
      if (next === "\r") {
        advance();
        if (peek() === "\n") advance();
        atLineStart = true;
        continue;
      }
      if (next === "\n") {
        advance();
        atLineStart = true;
        continue;
      }
      if (next === "#") {
        while (i < source.length && peek() !== "\n") advance();
        if (peek() === "\n") advance();
        atLineStart = true;
        continue;
      }
      if (i >= source.length) {
        break;
      }

      const currentIndent = indentStack[indentStack.length - 1]!;
      if (spaces > currentIndent) {
        indentStack.push(spaces);
        push("INDENT", "", line, indentStartCol, Math.max(1, spaces - currentIndent));
      } else if (spaces < currentIndent) {
        while (indentStack.length > 1 && indentStack[indentStack.length - 1]! > spaces) {
          indentStack.pop();
          push("DEDENT", "", line, indentStartCol, 1);
        }
        if (indentStack[indentStack.length - 1] !== spaces) {
          throw new PhantomError(
            "LexError",
            `Inconsistent indentation: got ${spaces} spaces, expected ${indentStack[indentStack.length - 1]}.`,
            { line, col, length: 1 },
          );
        }
      }
      atLineStart = false;
    }

    if (i >= source.length) break;

    const ch = peek();
    const startLine = line;
    const startCol = col;

    // Whitespace inside a line (or inside brackets)
    if (ch === " " || ch === "\t" || ch === "\r") {
      advance();
      continue;
    }

    if (ch === "\n") {
      advance();
      if (bracketDepth === 0) {
        const lastType = tokens[tokens.length - 1]?.type;
        if (lastType && lastType !== "NEWLINE" && lastType !== "INDENT" && lastType !== "DEDENT") {
          push("NEWLINE", "\\n", startLine, startCol, 1);
        }
        atLineStart = true;
      }
      continue;
    }

    // Comments
    if (ch === "#") {
      while (i < source.length && peek() !== "\n") {
        advance();
      }
      continue;
    }

    // Strings (including interpolated strings)
    if (ch === '"' || ch === "'") {
      const quote = advance();
      scanStringSegment(quote, startLine, startCol, false);
      continue;
    }

    // Numbers (int or float)
    if (isDigit(ch)) {
      let num = "";
      let isFloat = false;
      while (isDigit(peek())) {
        num += advance();
      }
      if (peek() === "." && isDigit(peek(1))) {
        isFloat = true;
        num += advance();
        while (isDigit(peek())) {
          num += advance();
        }
      }
      push(isFloat ? "FLOAT" : "INT", num, startLine, startCol);
      continue;
    }

    // Identifiers and keywords
    if (isAlpha(ch)) {
      let ident = "";
      while (isAlphaNumeric(peek())) {
        ident += advance();
      }
      const kw = KEYWORDS[ident];
      push(kw ?? "IDENT", ident, startLine, startCol);
      continue;
    }

    // Two-character and single-character operators
    advance();
    switch (ch) {
      case "+":
        push("PLUS", "+", startLine, startCol);
        break;
      case "-":
        if (peek() === ">") {
          advance();
          push("ARROW", "->", startLine, startCol);
        } else {
          push("MINUS", "-", startLine, startCol);
        }
        break;
      case "*":
        push("STAR", "*", startLine, startCol);
        break;
      case "/":
        push("SLASH", "/", startLine, startCol);
        break;
      case "%":
        push("PERCENT", "%", startLine, startCol);
        break;
      case "=":
        if (peek() === "=") {
          advance();
          push("EQEQ", "==", startLine, startCol);
        } else {
          push("EQ", "=", startLine, startCol);
        }
        break;
      case "!":
        if (peek() === "=") {
          advance();
          push("NEQ", "!=", startLine, startCol);
        } else {
          throw new PhantomError("LexError", "Unexpected '!'. Use 'not' for logical negation.", {
            line: startLine,
            col: startCol,
            length: 1,
          });
        }
        break;
      case "<":
        if (peek() === "=") {
          advance();
          push("LTE", "<=", startLine, startCol);
        } else {
          push("LT", "<", startLine, startCol);
        }
        break;
      case ">":
        if (peek() === "=") {
          advance();
          push("GTE", ">=", startLine, startCol);
        } else {
          push("GT", ">", startLine, startCol);
        }
        break;
      case ":":
        push("COLON", ":", startLine, startCol);
        break;
      case ",":
        push("COMMA", ",", startLine, startCol);
        break;
      case ".":
        push("DOT", ".", startLine, startCol);
        break;
      case "(":
        bracketDepth++;
        push("LPAREN", "(", startLine, startCol);
        break;
      case ")":
        bracketDepth = Math.max(0, bracketDepth - 1);
        push("RPAREN", ")", startLine, startCol);
        break;
      case "[":
        bracketDepth++;
        push("LBRACKET", "[", startLine, startCol);
        break;
      case "]":
        bracketDepth = Math.max(0, bracketDepth - 1);
        push("RBRACKET", "]", startLine, startCol);
        break;
      case "{":
        if (interpStack.length > 0) {
          interpStack[interpStack.length - 1]!.braceDepth++;
        }
        bracketDepth++;
        push("LBRACE", "{", startLine, startCol);
        break;
      case "}": {
        const active = interpStack[interpStack.length - 1];
        if (active && active.braceDepth === 0) {
          interpStack.pop();
          bracketDepth = Math.max(0, bracketDepth - 1);
          scanStringSegment(active.quote, startLine, startCol, true);
        } else {
          if (active) active.braceDepth--;
          bracketDepth = Math.max(0, bracketDepth - 1);
          push("RBRACE", "}", startLine, startCol);
        }
        break;
      }
      default:
        throw new PhantomError("LexError", `Unexpected character '${ch}'.`, {
          line: startLine,
          col: startCol,
          length: 1,
        });
    }
  }

  if (interpStack.length > 0) {
    const unclosed = interpStack[interpStack.length - 1]!;
    throw new PhantomError("LexError", "Unterminated interpolated string (missing '}').", {
      line: unclosed.startLine,
      col: unclosed.startCol,
      length: 1,
    });
  }

  // Close trailing line and any remaining indentation levels
  const lastType = tokens[tokens.length - 1]?.type;
  if (lastType && lastType !== "NEWLINE" && lastType !== "INDENT" && lastType !== "DEDENT") {
    push("NEWLINE", "\\n", line, col, 1);
  }
  while (indentStack.length > 1) {
    indentStack.pop();
    push("DEDENT", "", line, col, 1);
  }
  push("EOF", "", line, col, 1);
  return tokens;
}
