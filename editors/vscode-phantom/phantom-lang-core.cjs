"use strict";
const { readFileSync } = require("node:fs");
const { dirname, extname, resolve } = require("node:path");

// === src/diagnostics.ts ===
                       
               
              
                 
 

                                                                                  

class PhantomError extends Error {
           phase            ;
           span      ;

  constructor(phase            , message        , span      ) {
    super(message);
    this.name = phase;
    this.phase = phase;
    this.span = span;
  }
}

function formatError(err              , source        , fileName = "<repl>")         {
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


// === src/lexer.ts ===

                       
                           
         
           
            
                  
                
                
           
             
         
        
            
        
          
          
           
         
            
        
        
        
          
            
            
         
           
           
              
          
           
         
        
         
                            
          
           
          
           
             
        
          
         
        
         
        
         
           
           
           
         
            
            
              
              
            
            
              
             
            
            
          

                        
                  
                 
             
 

const KEYWORDS                            = {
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

                         
                
                     
                    
                   
 

function isDigit(ch        )          {
  return ch >= "0" && ch <= "9";
}

function isAlpha(ch        )          {
  return (ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || ch === "_";
}

function isAlphaNumeric(ch        )          {
  return isAlpha(ch) || isDigit(ch);
}

/**
 * Tokenizes Phantom source code, emitting Python-style INDENT/DEDENT tokens
 * and supporting "{expr}" string interpolation.
 */
function tokenize(source        )          {
  const tokens          = [];
  const indentStack           = [0];
  const interpStack                  = [];
  let i = 0;
  let line = 1;
  let col = 1;
  let atLineStart = true;
  let bracketDepth = 0;

  const peek = (offset = 0)         => source[i + offset] ?? "\0";

  const advance = ()         => {
    const ch = source[i++] ?? "\0";
    if (ch === "\n") {
      line++;
      col = 1;
    } else {
      col++;
    }
    return ch;
  };

  const push = (type           , lexeme        , startLine        , startCol        , length = lexeme.length) => {
    tokens.push({
      type,
      lexeme,
      span: { line: startLine, col: startCol, length: Math.max(1, length) },
    });
  };

  const scanStringSegment = (quote        , startLine        , startCol        , continuingInterp         ) => {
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

      const currentIndent = indentStack[indentStack.length - 1] ;
      if (spaces > currentIndent) {
        indentStack.push(spaces);
        push("INDENT", "", line, indentStartCol, Math.max(1, spaces - currentIndent));
      } else if (spaces < currentIndent) {
        while (indentStack.length > 1 && indentStack[indentStack.length - 1]  > spaces) {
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
          interpStack[interpStack.length - 1] .braceDepth++;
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
    const unclosed = interpStack[interpStack.length - 1] ;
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


// === src/ast.ts ===
                                             

                      
                                                   
                                                       
                                                                    
                                                                             

                        
               
                     
             
 

                             
                  
               
             
 

                              
               
                     
             
 

                          
                   
               
             
 

                  
                                                                                               
                                                                         
                                                                                                            
                                                                           
                                                    
                                                                                                                   
                                                                                             
                                                                                                
                                                                    
                                                                                  
                                                                 
                                                          
                                     
                                        
                                                 

                          
                                                   
                                                                  
                                                                     

                      
       
       
       
       
       
        
        
       
        
       
        
         
         

                                  

                        
                                  
                                 

                            
            
              
             
 

                  
                                                 
                                                   
                                                    
                                                                 
                                                   
                                                   
                                                                                 
                                                          
                                                             
                                                               
                                                                             
                                                                
                                                                
                                                                  
                                                                                          

                          
                     
 


// === src/types.ts ===
                               
             
                  
                 
 

                                                                              

                                  
               
                    
 

                         
                   
                     
                   
                    
                    
                                          
                                                          
                                                                  
                                                               
                                      

const T_INT              = { kind: "int" };
const T_FLOAT              = { kind: "float" };
const T_STR              = { kind: "str" };
const T_BOOL              = { kind: "bool" };
const T_VOID              = { kind: "void" };

function listType(element             )              {
  return { kind: "list", element };
}

function dictType(key             , value             )              {
  return { kind: "dict", key, value };
}

function fnType(params               , returnType             )              {
  return { kind: "fn", params, returnType };
}

function recordType(name        , fields                   )                                           {
  return { kind: "record", name, fields };
}

function typesEqual(a             , b             )          {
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
      a.params.every((p, idx) => typesEqual(p, b.params[idx] )) &&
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

function formatType(t             )         {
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


// === src/parser.ts ===
                                                   
             
           
            
             
       
             
        
          
              
       
           
          
                  

class Parser {
                   tokens         ;
          pos = 0;

  constructor(tokens         ) {
    this.tokens = tokens;
  }

          peek(offset = 0)        {
    return this.tokens[this.pos + offset] ?? this.tokens[this.tokens.length - 1] ;
  }

          check(type           )          {
    return this.peek().type === type;
  }

          match(...types             )               {
    for (const t of types) {
      if (this.check(t)) {
        return this.advance();
      }
    }
    return null;
  }

          advance()        {
    const tok = this.peek();
    if (tok.type !== "EOF") {
      this.pos++;
    }
    return tok;
  }

          consume(type           , message        )        {
    if (this.check(type)) {
      return this.advance();
    }
    const tok = this.peek();
    throw new PhantomError("ParseError", message, tok.span);
  }

          skipNewlines()       {
    while (this.check("NEWLINE")) {
      this.advance();
    }
  }

          expectNewlineOrEof(context        )       {
    if (this.check("NEWLINE") || this.check("EOF") || this.check("DEDENT")) {
      while (this.check("NEWLINE")) {
        this.advance();
      }
      return;
    }
    const tok = this.peek();
    throw new PhantomError("ParseError", `Expected end of line after ${context}, got '${tok.lexeme || tok.type}'.`, tok.span);
  }

  parseProgram()          {
    const statements         = [];
    this.skipNewlines();
    while (!this.check("EOF")) {
      statements.push(this.parseStatement());
      this.skipNewlines();
    }
    return { statements };
  }

          parseBlock()         {
    this.consume("COLON", "Expected ':' before indented block.");
    this.consume("NEWLINE", "Expected newline after ':'.");
    this.consume("INDENT", "Expected an indented block.");
    const stmts         = [];
    this.skipNewlines();
    while (!this.check("DEDENT") && !this.check("EOF")) {
      stmts.push(this.parseStatement());
      this.skipNewlines();
    }
    this.consume("DEDENT", "Expected end of indented block.");
    if (stmts.length === 0) {
      throw new PhantomError("ParseError", "Block cannot be empty.", this.peek().span);
    }
    return stmts;
  }

          parseStatement()       {
    if (this.check("LET")) return this.parseLetStmt();
    if (this.check("FN") && this.peek(1).type === "IDENT") return this.parseFnStmt();
    if (this.check("RECORD")) return this.parseRecordStmt();
    if (this.check("IMPORT")) return this.parseImportStmt();
    if (this.check("IF")) return this.parseIfStmt();
    if (this.check("WHEN")) return this.parseWhenStmt();
    if (this.check("TRY")) return this.parseTryStmt();
    if (this.check("WHILE")) return this.parseWhileStmt();
    if (this.check("FOR")) return this.parseForStmt();
    if (this.check("REPEAT")) return this.parseRepeatStmt();
    if (this.check("RETURN")) return this.parseReturnStmt();
    if (this.check("BREAK")) {
      const tok = this.advance();
      this.expectNewlineOrEof("'break'");
      return { kind: "BreakStmt", span: tok.span };
    }
    if (this.check("CONTINUE")) {
      const tok = this.advance();
      this.expectNewlineOrEof("'continue'");
      return { kind: "ContinueStmt", span: tok.span };
    }

    const expr = this.parseExpression();
    if (this.match("EQ")) {
      const value = this.parseExpression();
      this.expectNewlineOrEof("assignment");
      if (expr.kind === "IdentExpr") {
        return {
          kind: "AssignStmt",
          target: { kind: "VarTarget", name: expr.name, span: expr.span },
          value,
          span: expr.span,
        };
      }
      if (expr.kind === "IndexExpr") {
        return {
          kind: "AssignStmt",
          target: { kind: "IndexTarget", object: expr.object, index: expr.index, span: expr.span },
          value,
          span: expr.span,
        };
      }
      if (expr.kind === "FieldExpr") {
        return {
          kind: "AssignStmt",
          target: { kind: "FieldTarget", object: expr.object, field: expr.field, span: expr.span },
          value,
          span: expr.span,
        };
      }
      throw new PhantomError("ParseError", "Invalid assignment target.", expr.span);
    }

    this.expectNewlineOrEof("expression");
    return { kind: "ExprStmt", expr, span: expr.span };
  }

          parseLetStmt()       {
    const letTok = this.advance();
    const nameTok = this.consume("IDENT", "Expected variable name after 'let'.");
    let typeAnnotation                  = null;
    if (this.match("COLON")) {
      typeAnnotation = this.parseTypeExpr();
    }
    this.consume("EQ", "Expected '=' in variable declaration.");
    const value = this.parseExpression();
    this.expectNewlineOrEof("'let' declaration");
    return {
      kind: "LetStmt",
      name: nameTok.lexeme,
      typeAnnotation,
      value,
      span: letTok.span,
    };
  }

          parseParams()          {
    const params          = [];
    if (!this.check("RPAREN")) {
      do {
        const paramName = this.consume("IDENT", "Expected parameter name.");
        this.consume("COLON", `Expected ':' and type annotation for parameter '${paramName.lexeme}'.`);
        const typeExpr = this.parseTypeExpr();
        params.push({ name: paramName.lexeme, typeExpr, span: paramName.span });
      } while (this.match("COMMA"));
    }
    this.consume("RPAREN", "Expected ')' after parameters.");
    return params;
  }

          parseFnStmt()       {
    const fnTok = this.advance();
    const nameTok = this.consume("IDENT", "Expected function name after 'fn'.");
    this.consume("LPAREN", "Expected '(' after function name.");
    const params = this.parseParams();
    let returnType                  = null;
    if (this.match("ARROW")) {
      returnType = this.parseTypeExpr();
    }
    const body = this.parseBlock();
    return {
      kind: "FnStmt",
      name: nameTok.lexeme,
      params,
      returnType,
      body,
      span: fnTok.span,
    };
  }

          parseRecordStmt()       {
    const recTok = this.advance();
    const nameTok = this.consume("IDENT", "Expected record name after 'record'.");
    this.consume("COLON", "Expected ':' after record name.");
    this.consume("NEWLINE", "Expected newline after ':'.");
    this.consume("INDENT", "Expected indented field declarations inside record.");
    const fields                = [];
    this.skipNewlines();
    while (!this.check("DEDENT") && !this.check("EOF")) {
      const fieldTok = this.consume("IDENT", "Expected field name inside record.");
      this.consume("COLON", `Expected ':' and type after field '${fieldTok.lexeme}'.`);
      const typeExpr = this.parseTypeExpr();
      this.expectNewlineOrEof("record field");
      fields.push({ name: fieldTok.lexeme, typeExpr, span: fieldTok.span });
      this.skipNewlines();
    }
    this.consume("DEDENT", "Expected end of record block.");
    if (fields.length === 0) {
      throw new PhantomError("ParseError", `Record '${nameTok.lexeme}' must define at least one field.`, recTok.span);
    }
    return { kind: "RecordStmt", name: nameTok.lexeme, fields, span: recTok.span };
  }

          parseImportStmt()       {
    const impTok = this.advance();
    const pathTok = this.consume("STRING", "Expected file path string after 'import' (for example: import \"helpers.ph\").");
    this.expectNewlineOrEof("'import'");
    return { kind: "ImportStmt", path: pathTok.lexeme, span: impTok.span };
  }

          parseWhenStmt()       {
    const whenTok = this.advance();
    const subject = this.parseExpression();
    this.consume("COLON", "Expected ':' after 'when' expression.");
    this.consume("NEWLINE", "Expected newline after ':'.");
    this.consume("INDENT", "Expected indented branches inside 'when' block.");

    const arms            = [];
    let elseBody                = null;
    this.skipNewlines();

    while (!this.check("DEDENT") && !this.check("EOF")) {
      if (elseBody !== null) {
        throw new PhantomError(
          "ParseError",
          "'otherwise' / 'else' must be the last branch in a 'when' block.",
          this.peek().span,
        );
      }
      if (this.check("IS")) {
        const isTok = this.advance();
        const patterns         = [];
        do {
          patterns.push(this.parseExpression());
        } while (this.match("COMMA"));
        const body = this.parseBlock();
        arms.push({ patterns, body, span: isTok.span });
      } else if (this.check("ELSE") || (this.check("IDENT") && this.peek().lexeme === "otherwise")) {
        this.advance();
        elseBody = this.parseBlock();
      } else {
        throw new PhantomError(
          "ParseError",
          "Expected 'is <value>:' or 'otherwise:' inside 'when' block.",
          this.peek().span,
        );
      }
      this.skipNewlines();
    }

    this.consume("DEDENT", "Expected end of 'when' block.");
    if (arms.length === 0 && elseBody === null) {
      throw new PhantomError("ParseError", "'when' block cannot be empty.", whenTok.span);
    }
    return { kind: "WhenStmt", subject, arms, elseBody, span: whenTok.span };
  }

          parseTryStmt()       {
    const tryTok = this.advance();
    const tryBody = this.parseBlock();
    this.skipNewlines();
    this.consume("CATCH", "Expected 'catch' block after 'try'.");
    let catchVar                = null;
    if (this.check("IDENT")) {
      catchVar = this.advance().lexeme;
    }
    const catchBody = this.parseBlock();
    return { kind: "TryStmt", tryBody, catchVar, catchBody, span: tryTok.span };
  }

          parseConditionExpr()       {
    const cond = this.parseExpression();
    if (this.check("EQ")) {
      throw new PhantomError(
        "ParseError",
        "Use '==' to compare values in a condition (for example: 'if x == 5:'), not '='.",
        this.peek().span,
      );
    }
    return cond;
  }

          parseIfStmt()       {
    const ifTok = this.advance();
    const condition = this.parseConditionExpr();
    const thenBody = this.parseBlock();
    const elifs               = [];
    this.skipNewlines();
    while (this.check("ELIF")) {
      const elifTok = this.advance();
      const elifCond = this.parseConditionExpr();
      const elifBody = this.parseBlock();
      elifs.push({ condition: elifCond, body: elifBody, span: elifTok.span });
      this.skipNewlines();
    }
    let elseBody                = null;
    if (this.match("ELSE")) {
      elseBody = this.parseBlock();
    }
    return {
      kind: "IfStmt",
      condition,
      thenBody,
      elifs,
      elseBody,
      span: ifTok.span,
    };
  }

          parseWhileStmt()       {
    const tok = this.advance();
    const condition = this.parseConditionExpr();
    const body = this.parseBlock();
    return { kind: "WhileStmt", condition, body, span: tok.span };
  }

          parseForStmt()       {
    const tok = this.advance();
    const varTok = this.consume("IDENT", "Expected loop variable name after 'for'.");
    this.consume("IN", "Expected 'in' after loop variable.");
    const iterable = this.parseExpression();
    const body = this.parseBlock();
    return { kind: "ForStmt", varName: varTok.lexeme, iterable, body, span: tok.span };
  }

          parseRepeatStmt()       {
    const tok = this.advance();
    const count = this.parseExpression();
    if (this.check("IDENT") && this.peek().lexeme === "times") {
      this.advance();
    } else {
      throw new PhantomError(
        "ParseError",
        "Expected 'times' after count in repeat loop (for example: 'repeat 5 times:').",
        this.peek().span,
      );
    }
    const body = this.parseBlock();
    return { kind: "RepeatStmt", count, body, span: tok.span };
  }

          parseReturnStmt()       {
    const tok = this.advance();
    if (this.check("NEWLINE") || this.check("EOF") || this.check("DEDENT")) {
      this.expectNewlineOrEof("'return'");
      return { kind: "ReturnStmt", value: null, span: tok.span };
    }
    const value = this.parseExpression();
    this.expectNewlineOrEof("'return'");
    return { kind: "ReturnStmt", value, span: tok.span };
  }

  parseTypeExpr()           {
    if (this.check("FN")) {
      const fnTok = this.advance();
      this.consume("LPAREN", "Expected '(' in function type.");
      const params             = [];
      if (!this.check("RPAREN")) {
        do {
          params.push(this.parseTypeExpr());
        } while (this.match("COMMA"));
      }
      this.consume("RPAREN", "Expected ')' in function type.");
      this.consume("ARROW", "Expected '->' and return type in function type.");
      const returnType = this.parseTypeExpr();
      return { kind: "FnType", params, returnType, span: fnTok.span };
    }

    const nameTok = this.consume("IDENT", "Expected type name.");
    if (nameTok.lexeme === "list") {
      if (this.match("LBRACKET")) {
        const element = this.parseTypeExpr();
        this.consume("RBRACKET", "Expected ']' after list element type.");
        return { kind: "ListType", element, span: nameTok.span };
      }
      if (this.check("IDENT") && this.peek().lexeme === "of") {
        this.advance();
        const element = this.parseTypeExpr();
        return { kind: "ListType", element, span: nameTok.span };
      }
      throw new PhantomError(
        "ParseError",
        "Expected 'of <type>' or '[<type>]' after 'list' (for example: 'list of text').",
        this.peek().span,
      );
    }
    if (nameTok.lexeme === "dict") {
      if (this.match("LBRACKET")) {
        const key = this.parseTypeExpr();
        this.consume("COMMA", "Expected ',' between key and value types in 'dict[...]'.");
        const value = this.parseTypeExpr();
        this.consume("RBRACKET", "Expected ']' after dict value type.");
        return { kind: "DictType", key, value, span: nameTok.span };
      }
      if (this.check("IDENT") && this.peek().lexeme === "of") {
        this.advance();
        const key = this.parseTypeExpr();
        this.consume("TO", "Expected 'to' between key and value types (for example: 'dict of text to whole').");
        const value = this.parseTypeExpr();
        return { kind: "DictType", key, value, span: nameTok.span };
      }
      throw new PhantomError(
        "ParseError",
        "Expected 'of <key> to <value>' or '[<key>, <value>]' after 'dict' (for example: 'dict of text to whole').",
        this.peek().span,
      );
    }
    return { kind: "NamedType", name: nameTok.lexeme, span: nameTok.span };
  }

  parseExpression()       {
    return this.parseOr();
  }

          parseOr()       {
    let expr = this.parseAnd();
    while (this.match("OR")) {
      const right = this.parseAnd();
      expr = { kind: "BinaryExpr", op: "or", left: expr, right, span: expr.span };
    }
    return expr;
  }

          parseAnd()       {
    let expr = this.parseEquality();
    while (this.match("AND")) {
      const right = this.parseEquality();
      expr = { kind: "BinaryExpr", op: "and", left: expr, right, span: expr.span };
    }
    return expr;
  }

          parseEquality()       {
    let expr = this.parseComparison();
    while (true) {
      if (this.match("EQEQ")) {
        const right = this.parseComparison();
        expr = { kind: "BinaryExpr", op: "==", left: expr, right, span: expr.span };
        continue;
      }
      if (this.match("NEQ")) {
        const right = this.parseComparison();
        expr = { kind: "BinaryExpr", op: "!=", left: expr, right, span: expr.span };
        continue;
      }
      if (this.match("IS")) {
        const op           = this.match("NOT") ? "!=" : "==";
        const right = this.parseComparison();
        expr = { kind: "BinaryExpr", op, left: expr, right, span: expr.span };
        continue;
      }
      break;
    }
    return expr;
  }

          matchNaturalComparison()                  {
    // 'at least' / 'at most'
    if (this.check("IDENT") && this.peek().lexeme === "at" && this.peek(1).type === "IDENT") {
      const second = this.peek(1).lexeme;
      if (second === "least") {
        this.advance();
        this.advance();
        return ">=";
      }
      if (second === "most") {
        this.advance();
        this.advance();
        return "<=";
      }
    }
    // 'is at least' / 'is at most'
    if (
      this.check("IS") &&
      this.peek(1).type === "IDENT" &&
      this.peek(1).lexeme === "at" &&
      this.peek(2).type === "IDENT"
    ) {
      const third = this.peek(2).lexeme;
      if (third === "least") {
        this.advance();
        this.advance();
        this.advance();
        return ">=";
      }
      if (third === "most") {
        this.advance();
        this.advance();
        this.advance();
        return "<=";
      }
    }
    return null;
  }

          parseComparison()       {
    let expr = this.parseRange();
    while (true) {
      const natOp = this.matchNaturalComparison();
      if (natOp) {
        const right = this.parseRange();
        expr = { kind: "BinaryExpr", op: natOp, left: expr, right, span: expr.span };
        continue;
      }
      const tok = this.match("LT", "LTE", "GT", "GTE");
      if (!tok) break;
      const opMap                           = {
        LT: "<",
        LTE: "<=",
        GT: ">",
        GTE: ">=",
      };
      const right = this.parseRange();
      expr = { kind: "BinaryExpr", op: opMap[tok.type] , left: expr, right, span: expr.span };
    }
    return expr;
  }

          parseRange()       {
    const start = this.parseTerm();
    if (this.match("TO")) {
      const end = this.parseTerm();
      return { kind: "RangeExpr", start, end, span: start.span };
    }
    return start;
  }

          parseTerm()       {
    let expr = this.parseFactor();
    while (true) {
      const tok = this.match("PLUS", "MINUS");
      if (!tok) break;
      const op           = tok.type === "PLUS" ? "+" : "-";
      const right = this.parseFactor();
      expr = { kind: "BinaryExpr", op, left: expr, right, span: expr.span };
    }
    return expr;
  }

          parseFactor()       {
    let expr = this.parseUnary();
    while (true) {
      const tok = this.match("STAR", "SLASH", "PERCENT");
      if (!tok) break;
      const opMap                           = {
        STAR: "*",
        SLASH: "/",
        PERCENT: "%",
      };
      const right = this.parseUnary();
      expr = { kind: "BinaryExpr", op: opMap[tok.type] , left: expr, right, span: expr.span };
    }
    return expr;
  }

          parseUnary()       {
    const tok = this.match("MINUS", "NOT");
    if (tok) {
      const right = this.parseUnary();
      return {
        kind: "UnaryExpr",
        op: tok.type === "MINUS" ? "-" : "not",
        right,
        span: tok.span,
      };
    }
    return this.parsePostfix();
  }

          parsePostfix()       {
    let expr = this.parsePrimary();
    while (true) {
      if (this.match("LPAREN")) {
        const args         = [];
        if (!this.check("RPAREN")) {
          do {
            args.push(this.parseExpression());
          } while (this.match("COMMA"));
        }
        this.consume("RPAREN", "Expected ')' after arguments.");
        expr = { kind: "CallExpr", callee: expr, args, span: expr.span };
      } else if (this.match("LBRACKET")) {
        const index = this.parseExpression();
        this.consume("RBRACKET", "Expected ']' after index.");
        expr = { kind: "IndexExpr", object: expr, index, span: expr.span };
      } else if (this.match("DOT")) {
        const fieldTok = this.consume("IDENT", "Expected field name after '.'.");
        expr = { kind: "FieldExpr", object: expr, field: fieldTok.lexeme, span: fieldTok.span };
      } else {
        break;
      }
    }
    return expr;
  }

          parsePrimary()       {
    const tok = this.peek();

    if (this.match("INT")) {
      return { kind: "IntLit", value: Number.parseInt(tok.lexeme, 10), span: tok.span };
    }
    if (this.match("FLOAT")) {
      return { kind: "FloatLit", value: Number.parseFloat(tok.lexeme), span: tok.span };
    }
    if (this.match("STRING")) {
      return { kind: "StringLit", value: tok.lexeme, span: tok.span };
    }
    if (this.match("INTERP_START")) {
      const parts               = [];
      if (tok.lexeme.length > 0) {
        parts.push({ kind: "lit", value: tok.lexeme });
      }
      while (true) {
        parts.push({ kind: "expr", expr: this.parseExpression() });
        if (this.check("INTERP_MID")) {
          const mid = this.advance();
          if (mid.lexeme.length > 0) {
            parts.push({ kind: "lit", value: mid.lexeme });
          }
          continue;
        }
        const endTok = this.consume("INTERP_END", "Expected '}' and closing quote in interpolated string.");
        if (endTok.lexeme.length > 0) {
          parts.push({ kind: "lit", value: endTok.lexeme });
        }
        break;
      }
      return { kind: "InterpStringExpr", parts, span: tok.span };
    }
    if (this.match("TRUE")) {
      return { kind: "BoolLit", value: true, span: tok.span };
    }
    if (this.match("FALSE")) {
      return { kind: "BoolLit", value: false, span: tok.span };
    }
    if (this.match("IDENT")) {
      return { kind: "IdentExpr", name: tok.lexeme, span: tok.span };
    }
    if (this.match("LPAREN")) {
      const expr = this.parseExpression();
      this.consume("RPAREN", "Expected ')' after expression.");
      return expr;
    }
    if (this.match("LBRACKET")) {
      const elements         = [];
      if (!this.check("RBRACKET")) {
        do {
          elements.push(this.parseExpression());
        } while (this.match("COMMA"));
      }
      this.consume("RBRACKET", "Expected ']' after list literal.");
      return { kind: "ListExpr", elements, span: tok.span };
    }
    if (this.match("LBRACE")) {
      const entries              = [];
      if (!this.check("RBRACE")) {
        while (!this.check("RBRACE") && !this.check("EOF")) {
          const key = this.parseExpression();
          this.consume("COLON", "Expected ':' between key and value in dictionary literal.");
          const value = this.parseExpression();
          entries.push({ key, value, span: key.span });
          if (!this.match("COMMA")) break;
        }
      }
      this.consume("RBRACE", "Expected '}' after dictionary literal.");
      return { kind: "DictExpr", entries, span: tok.span };
    }
    if (this.match("FN")) {
      this.consume("LPAREN", "Expected '(' after 'fn' in lambda expression.");
      const params = this.parseParams();
      this.consume("ARROW", "Expected '->' and return type in lambda expression.");
      const returnType = this.parseTypeExpr();
      this.consume("COLON", "Expected ':' before lambda body expression.");
      const body = this.parseExpression();
      return { kind: "LambdaExpr", params, returnType, body, span: tok.span };
    }

    throw new PhantomError("ParseError", `Unexpected token '${tok.lexeme || tok.type}'.`, tok.span);
  }
}

function parse(tokens         )          {
  return new Parser(tokens).parseProgram();
}


// === src/typechecker.ts ===
                                                              

class TypeEnv {
                   bindings = new Map                     ();
                   records = new Map                                                  ();
           parent                ;

  constructor(parent                 = null) {
    this.parent = parent;
  }

  define(name        , type             , span      )       {
    if (this.bindings.has(name)) {
      throw new PhantomError("TypeError", `'${name}' is already declared in this scope.`, span);
    }
    this.bindings.set(name, type);
  }

  defineRecord(name        , type                                          , span      )       {
    if (this.records.has(name)) {
      throw new PhantomError("TypeError", `Record '${name}' is already declared in this scope.`, span);
    }
    this.records.set(name, type);
  }

  lookupRecord(name        )                                                  {
    const found = this.records.get(name);
    if (found) return found;
    return this.parent ? this.parent.lookupRecord(name) : null;
  }

  setOrReplace(name        , type             )       {
    this.bindings.set(name, type);
  }

  setOrReplaceRecord(name        , type                                          )       {
    this.records.set(name, type);
  }

  allRecordNames()           {
    const names = [...this.records.keys()];
    if (this.parent) {
      names.push(...this.parent.allRecordNames());
    }
    return names;
  }

  exportOwnInto(target         )       {
    for (const [k, v] of this.records) {
      target.setOrReplaceRecord(k, v);
    }
    for (const [k, v] of this.bindings) {
      if (v.kind !== "builtin") {
        target.setOrReplace(k, v);
      }
    }
  }

  lookup(name        , span      )              {
    const found = this.bindings.get(name);
    if (found) return found;
    if (this.parent) return this.parent.lookupFromRoot(name, span, this.collectNames());
    const suggestion = findClosestName(name, this.collectNames());
    const hint = suggestion ? ` Did you mean '${suggestion}'?` : "";
    throw new PhantomError("TypeError", `Undefined name '${name}'.${hint}`, span);
  }

          lookupFromRoot(name        , span      , childNames          )              {
    const found = this.bindings.get(name);
    if (found) return found;
    const merged = [...childNames, ...this.bindings.keys()];
    if (this.parent) return this.parent.lookupFromRoot(name, span, merged);
    const suggestion = findClosestName(name, merged);
    const hint = suggestion ? ` Did you mean '${suggestion}'?` : "";
    throw new PhantomError("TypeError", `Undefined name '${name}'.${hint}`, span);
  }

          collectNames()           {
    return [...this.bindings.keys()];
  }

  clone()          {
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
]         ;

function createGlobalTypeEnv()          {
  const env = new TypeEnv();
  for (const name of BUILTIN_NAMES) {
    env.setOrReplace(name, { kind: "builtin", name });
  }
  return env;
}

                                   
                   
                              
                                       
                          
 

class TypeChecker {
          currentReturnType                     = null;
          loopDepth = 0;
                   baseDir        ;
                   moduleLoader                          ;
                   loadedModules                      ;
                   importing             ;

  constructor(options                   = {}) {
    this.baseDir = options.baseDir ?? ".";
    this.moduleLoader = options.moduleLoader;
    this.loadedModules = options.loadedModules ?? new Map();
    this.importing = options.importing ?? new Set();
  }

  checkProgram(program         , env          = createGlobalTypeEnv())              {
    let lastType              = T_VOID;
    for (const stmt of program.statements) {
      lastType = this.checkStmt(stmt, env);
    }
    return lastType;
  }

  resolveTypeExpr(te          , env         )              {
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

          checkBlock(stmts        , env         )          {
    let definitelyReturns = false;
    for (const stmt of stmts) {
      this.checkStmt(stmt, env);
      if (this.stmtDefinitelyReturns(stmt)) {
        definitelyReturns = true;
      }
    }
    return definitelyReturns;
  }

          stmtDefinitelyReturns(stmt      )          {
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

          checkStmt(stmt      , env         )              {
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
        const seen = new Set        ();
        const fields                    = [];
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
            `Could not import '${stmt.path}': ${(err         ).message}`,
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
          fnEnv.define(p.name, paramTypes[idx] , p.span);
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
        let itemType             ;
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

  checkExpr(expr      , env         , expectedType                     = null)              {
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
        const firstType = this.checkExpr(expr.elements[0] , env, elemHint);
        if (firstType.kind === "void") {
          throw new PhantomError("TypeError", "List elements cannot have type 'void'.", expr.elements[0] .span);
        }
        for (let i = 1; i < expr.elements.length; i++) {
          const item = expr.elements[i] ;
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
        const first = expr.entries[0] ;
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
          const entry = expr.entries[i] ;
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
        const colorT = this.checkExpr(args[0] , env, T_STR);
        if (!typesEqual(colorT, T_STR)) {
          throw new PhantomError("TypeError", `'clear_screen' expects color 'text', got '${formatType(colorT)}'.`, args[0] .span);
        }
        return T_VOID;
      }
      case "draw_rect": {
        checkArgCount(5);
        for (let idx = 0; idx < 4; idx++) {
          const t = this.checkExpr(args[idx] , env, T_INT);
          if (!typesEqual(t, T_INT)) {
            throw new PhantomError("TypeError", `'draw_rect' coordinate/size must be 'whole', got '${formatType(t)}'.`, args[idx] .span);
          }
        }
        const colorT = this.checkExpr(args[4] , env, T_STR);
        if (!typesEqual(colorT, T_STR)) {
          throw new PhantomError("TypeError", `'draw_rect' color must be 'text', got '${formatType(colorT)}'.`, args[4] .span);
        }
        return T_VOID;
      }
      case "draw_circle": {
        checkArgCount(4);
        for (let idx = 0; idx < 3; idx++) {
          const t = this.checkExpr(args[idx] , env, T_INT);
          if (!typesEqual(t, T_INT)) {
            throw new PhantomError("TypeError", `'draw_circle' coordinate/radius must be 'whole', got '${formatType(t)}'.`, args[idx] .span);
          }
        }
        const colorT = this.checkExpr(args[3] , env, T_STR);
        if (!typesEqual(colorT, T_STR)) {
          throw new PhantomError("TypeError", `'draw_circle' color must be 'text', got '${formatType(colorT)}'.`, args[3] .span);
        }
        return T_VOID;
      }
      case "draw_line": {
        checkArgCount(5);
        for (let idx = 0; idx < 4; idx++) {
          const t = this.checkExpr(args[idx] , env, T_INT);
          if (!typesEqual(t, T_INT)) {
            throw new PhantomError("TypeError", `'draw_line' coordinates must be 'whole', got '${formatType(t)}'.`, args[idx] .span);
          }
        }
        const colorT = this.checkExpr(args[4] , env, T_STR);
        if (!typesEqual(colorT, T_STR)) {
          throw new PhantomError("TypeError", `'draw_line' color must be 'text', got '${formatType(colorT)}'.`, args[4] .span);
        }
        return T_VOID;
      }
      case "draw_text": {
        checkArgCount(4);
        for (let idx = 0; idx < 2; idx++) {
          const t = this.checkExpr(args[idx] , env, T_INT);
          if (!typesEqual(t, T_INT)) {
            throw new PhantomError("TypeError", `'draw_text' coordinates must be 'whole', got '${formatType(t)}'.`, args[idx] .span);
          }
        }
        const msgT = this.checkExpr(args[2] , env, T_STR);
        const colorT = this.checkExpr(args[3] , env, T_STR);
        if (!typesEqual(msgT, T_STR) || !typesEqual(colorT, T_STR)) {
          throw new PhantomError("TypeError", `'draw_text' expects (whole, whole, text, text).`, span);
        }
        return T_VOID;
      }
      case "wait": {
        checkArgCount(1);
        const msT = this.checkExpr(args[0] , env, T_INT);
        if (!typesEqual(msT, T_INT)) {
          throw new PhantomError("TypeError", `'wait' milliseconds must be 'whole', got '${formatType(msT)}'.`, args[0] .span);
        }
        return T_VOID;
      }
      case "key_down": {
        checkArgCount(1);
        const keyT = this.checkExpr(args[0] , env, T_STR);
        if (!typesEqual(keyT, T_STR)) {
          throw new PhantomError("TypeError", `'key_down' expects key name 'text', got '${formatType(keyT)}'.`, args[0] .span);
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
          lambdaEnv.define(p.name, paramTypes[idx] , p.span);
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
          const expected = calleeType.params[idx] ;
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

          checkBuiltinCall(name        , args        , span      , env         )              {
    const checkArgCount = (expected                           ) => {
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
          const t = this.checkExpr(args[0] , env);
          if (!typesEqual(t, T_STR)) {
            throw new PhantomError("TypeError", `'ask' prompt must be 'text', got '${formatType(t)}'.`, args[0] .span);
          }
        }
        return T_STR;
      }
      case "len": {
        checkArgCount(1);
        const t = this.checkExpr(args[0] , env);
        if (t.kind !== "list" && t.kind !== "str" && t.kind !== "dict") {
          throw new PhantomError(
            "TypeError",
            `'len' requires 'text', a list, or a dict, got '${formatType(t)}'.`,
            args[0] .span,
          );
        }
        return T_INT;
      }
      case "push": {
        checkArgCount(2);
        const listT = this.checkExpr(args[0] , env);
        if (listT.kind !== "list") {
          throw new PhantomError("TypeError", `'push' first argument must be a list, got '${formatType(listT)}'.`, args[0] .span);
        }
        const itemT = this.checkExpr(args[1] , env, listT.element);
        if (!typesEqual(listT.element, itemT)) {
          throw new PhantomError(
            "TypeError",
            `Cannot push '${formatType(itemT)}' into '${formatType(listT)}'.`,
            args[1] .span,
          );
        }
        return T_VOID;
      }
      case "pop": {
        checkArgCount(1);
        const listT = this.checkExpr(args[0] , env);
        if (listT.kind !== "list") {
          throw new PhantomError("TypeError", `'pop' argument must be a list, got '${formatType(listT)}'.`, args[0] .span);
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
        const t = this.checkExpr(args[0] , env);
        if (t.kind !== "int" && t.kind !== "float") {
          throw new PhantomError("TypeError", `'round' requires 'whole' or 'decimal', got '${formatType(t)}'.`, args[0] .span);
        }
        return T_INT;
      }
      case "min":
      case "max": {
        checkArgCount([1, 2]);
        if (args.length === 1) {
          const listT = this.checkExpr(args[0] , env);
          if (listT.kind !== "list" || (listT.element.kind !== "int" && listT.element.kind !== "float")) {
            throw new PhantomError(
              "TypeError",
              `'${name}' with 1 argument requires 'list of whole' or 'list of decimal', got '${formatType(listT)}'.`,
              args[0] .span,
            );
          }
          return listT.element;
        }
        const leftT = this.checkExpr(args[0] , env);
        const rightT = this.checkExpr(args[1] , env);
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
        const t = this.checkExpr(args[0] , env);
        if (t.kind !== "int" && t.kind !== "float") {
          throw new PhantomError("TypeError", `'abs' requires 'whole' or 'decimal', got '${formatType(t)}'.`, args[0] .span);
        }
        return t;
      }
      case "sqrt": {
        checkArgCount(1);
        const t = this.checkExpr(args[0] , env);
        if (t.kind !== "int" && t.kind !== "float") {
          throw new PhantomError("TypeError", `'sqrt' requires 'whole' or 'decimal', got '${formatType(t)}'.`, args[0] .span);
        }
        return T_FLOAT;
      }
      case "read_file": {
        checkArgCount(1);
        const p = this.checkExpr(args[0] , env, T_STR);
        if (!typesEqual(p, T_STR)) {
          throw new PhantomError("TypeError", `'read_file' expects path 'text', got '${formatType(p)}'.`, args[0] .span);
        }
        return T_STR;
      }
      case "write_file": {
        checkArgCount(2);
        const p = this.checkExpr(args[0] , env, T_STR);
        const c = this.checkExpr(args[1] , env, T_STR);
        if (!typesEqual(p, T_STR) || !typesEqual(c, T_STR)) {
          throw new PhantomError("TypeError", `'write_file' expects (text, text).`, span);
        }
        return T_VOID;
      }
      case "split": {
        checkArgCount(2);
        const strT = this.checkExpr(args[0] , env);
        const sepT = this.checkExpr(args[1] , env);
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
        const listT = this.checkExpr(args[0] , env);
        const sepT = this.checkExpr(args[1] , env);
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
        const t = this.checkExpr(args[0] , env);
        if (!typesEqual(t, T_STR)) {
          throw new PhantomError("TypeError", `'${name}' requires 'text', got '${formatType(t)}'.`, args[0] .span);
        }
        return T_STR;
      }
      case "contains": {
        checkArgCount(2);
        const containerT = this.checkExpr(args[0] , env);
        if (containerT.kind === "str") {
          const subT = this.checkExpr(args[1] , env, T_STR);
          if (!typesEqual(subT, T_STR)) {
            throw new PhantomError("TypeError", `'contains' on text expects 'text', got '${formatType(subT)}'.`, args[1] .span);
          }
          return T_BOOL;
        }
        if (containerT.kind === "list") {
          const itemT = this.checkExpr(args[1] , env, containerT.element);
          if (!typesEqual(containerT.element, itemT)) {
            throw new PhantomError(
              "TypeError",
              `'contains' on '${formatType(containerT)}' expects '${formatType(containerT.element)}', got '${formatType(itemT)}'.`,
              args[1] .span,
            );
          }
          return T_BOOL;
        }
        if (containerT.kind === "dict") {
          const keyT = this.checkExpr(args[1] , env, containerT.key);
          if (!typesEqual(containerT.key, keyT)) {
            throw new PhantomError(
              "TypeError",
              `'contains' on '${formatType(containerT)}' expects key '${formatType(containerT.key)}', got '${formatType(keyT)}'.`,
              args[1] .span,
            );
          }
          return T_BOOL;
        }
        throw new PhantomError(
          "TypeError",
          `'contains' requires 'text', a list, or a dict, got '${formatType(containerT)}'.`,
          args[0] .span,
        );
      }
      case "has_key": {
        checkArgCount(2);
        const dictT = this.checkExpr(args[0] , env);
        if (dictT.kind !== "dict") {
          throw new PhantomError("TypeError", `'has_key' requires a dict, got '${formatType(dictT)}'.`, args[0] .span);
        }
        const keyT = this.checkExpr(args[1] , env, dictT.key);
        if (!typesEqual(dictT.key, keyT)) {
          throw new PhantomError(
            "TypeError",
            `'has_key' expects key of type '${formatType(dictT.key)}', got '${formatType(keyT)}'.`,
            args[1] .span,
          );
        }
        return T_BOOL;
      }
      case "clear_screen": {
        checkArgCount(1);
        const colorT = this.checkExpr(args[0] , env, T_STR);
        if (!typesEqual(colorT, T_STR)) {
          throw new PhantomError("TypeError", `'clear_screen' expects color 'text', got '${formatType(colorT)}'.`, args[0] .span);
        }
        return T_VOID;
      }
      case "draw_rect": {
        checkArgCount(5);
        for (let idx = 0; idx < 4; idx++) {
          const t = this.checkExpr(args[idx] , env, T_INT);
          if (!typesEqual(t, T_INT)) {
            throw new PhantomError("TypeError", `'draw_rect' coordinate/size must be 'whole', got '${formatType(t)}'.`, args[idx] .span);
          }
        }
        const colorT = this.checkExpr(args[4] , env, T_STR);
        if (!typesEqual(colorT, T_STR)) {
          throw new PhantomError("TypeError", `'draw_rect' color must be 'text', got '${formatType(colorT)}'.`, args[4] .span);
        }
        return T_VOID;
      }
      case "draw_circle": {
        checkArgCount(4);
        for (let idx = 0; idx < 3; idx++) {
          const t = this.checkExpr(args[idx] , env, T_INT);
          if (!typesEqual(t, T_INT)) {
            throw new PhantomError("TypeError", `'draw_circle' coordinate/radius must be 'whole', got '${formatType(t)}'.`, args[idx] .span);
          }
        }
        const colorT = this.checkExpr(args[3] , env, T_STR);
        if (!typesEqual(colorT, T_STR)) {
          throw new PhantomError("TypeError", `'draw_circle' color must be 'text', got '${formatType(colorT)}'.`, args[3] .span);
        }
        return T_VOID;
      }
      case "draw_line": {
        checkArgCount(5);
        for (let idx = 0; idx < 4; idx++) {
          const t = this.checkExpr(args[idx] , env, T_INT);
          if (!typesEqual(t, T_INT)) {
            throw new PhantomError("TypeError", `'draw_line' coordinates must be 'whole', got '${formatType(t)}'.`, args[idx] .span);
          }
        }
        const colorT = this.checkExpr(args[4] , env, T_STR);
        if (!typesEqual(colorT, T_STR)) {
          throw new PhantomError("TypeError", `'draw_line' color must be 'text', got '${formatType(colorT)}'.`, args[4] .span);
        }
        return T_VOID;
      }
      case "draw_text": {
        checkArgCount(4);
        for (let idx = 0; idx < 2; idx++) {
          const t = this.checkExpr(args[idx] , env, T_INT);
          if (!typesEqual(t, T_INT)) {
            throw new PhantomError("TypeError", `'draw_text' coordinates must be 'whole', got '${formatType(t)}'.`, args[idx] .span);
          }
        }
        const msgT = this.checkExpr(args[2] , env, T_STR);
        const colorT = this.checkExpr(args[3] , env, T_STR);
        if (!typesEqual(msgT, T_STR) || !typesEqual(colorT, T_STR)) {
          throw new PhantomError("TypeError", `'draw_text' expects (whole, whole, text, text).`, span);
        }
        return T_VOID;
      }
      case "wait": {
        checkArgCount(1);
        const msT = this.checkExpr(args[0] , env, T_INT);
        if (!typesEqual(msT, T_INT)) {
          throw new PhantomError("TypeError", `'wait' milliseconds must be 'whole', got '${formatType(msT)}'.`, args[0] .span);
        }
        return T_VOID;
      }
      case "key_down": {
        checkArgCount(1);
        const keyT = this.checkExpr(args[0] , env, T_STR);
        if (!typesEqual(keyT, T_STR)) {
          throw new PhantomError("TypeError", `'key_down' expects key name 'text', got '${formatType(keyT)}'.`, args[0] .span);
        }
        return T_BOOL;
      }
      case "keys": {
        checkArgCount(1);
        const dictT = this.checkExpr(args[0] , env);
        if (dictT.kind !== "dict") {
          throw new PhantomError("TypeError", `'keys' requires a dict, got '${formatType(dictT)}'.`, args[0] .span);
        }
        return listType(dictT.key);
      }
      case "values": {
        checkArgCount(1);
        const dictT = this.checkExpr(args[0] , env);
        if (dictT.kind !== "dict") {
          throw new PhantomError("TypeError", `'values' requires a dict, got '${formatType(dictT)}'.`, args[0] .span);
        }
        return listType(dictT.value);
      }
      case "remove": {
        checkArgCount(2);
        const dictT = this.checkExpr(args[0] , env);
        if (dictT.kind !== "dict") {
          throw new PhantomError("TypeError", `'remove' requires a dict, got '${formatType(dictT)}'.`, args[0] .span);
        }
        const keyT = this.checkExpr(args[1] , env, dictT.key);
        if (!typesEqual(dictT.key, keyT)) {
          throw new PhantomError(
            "TypeError",
            `'remove' expects key of type '${formatType(dictT.key)}', got '${formatType(keyT)}'.`,
            args[1] .span,
          );
        }
        return T_BOOL;
      }
      case "clear_screen": {
        checkArgCount(1);
        const colorT = this.checkExpr(args[0] , env, T_STR);
        if (!typesEqual(colorT, T_STR)) {
          throw new PhantomError("TypeError", `'clear_screen' expects color 'text', got '${formatType(colorT)}'.`, args[0] .span);
        }
        return T_VOID;
      }
      case "draw_rect": {
        checkArgCount(5);
        for (let idx = 0; idx < 4; idx++) {
          const t = this.checkExpr(args[idx] , env, T_INT);
          if (!typesEqual(t, T_INT)) {
            throw new PhantomError("TypeError", `'draw_rect' coordinate/size must be 'whole', got '${formatType(t)}'.`, args[idx] .span);
          }
        }
        const colorT = this.checkExpr(args[4] , env, T_STR);
        if (!typesEqual(colorT, T_STR)) {
          throw new PhantomError("TypeError", `'draw_rect' color must be 'text', got '${formatType(colorT)}'.`, args[4] .span);
        }
        return T_VOID;
      }
      case "draw_circle": {
        checkArgCount(4);
        for (let idx = 0; idx < 3; idx++) {
          const t = this.checkExpr(args[idx] , env, T_INT);
          if (!typesEqual(t, T_INT)) {
            throw new PhantomError("TypeError", `'draw_circle' coordinate/radius must be 'whole', got '${formatType(t)}'.`, args[idx] .span);
          }
        }
        const colorT = this.checkExpr(args[3] , env, T_STR);
        if (!typesEqual(colorT, T_STR)) {
          throw new PhantomError("TypeError", `'draw_circle' color must be 'text', got '${formatType(colorT)}'.`, args[3] .span);
        }
        return T_VOID;
      }
      case "draw_line": {
        checkArgCount(5);
        for (let idx = 0; idx < 4; idx++) {
          const t = this.checkExpr(args[idx] , env, T_INT);
          if (!typesEqual(t, T_INT)) {
            throw new PhantomError("TypeError", `'draw_line' coordinates must be 'whole', got '${formatType(t)}'.`, args[idx] .span);
          }
        }
        const colorT = this.checkExpr(args[4] , env, T_STR);
        if (!typesEqual(colorT, T_STR)) {
          throw new PhantomError("TypeError", `'draw_line' color must be 'text', got '${formatType(colorT)}'.`, args[4] .span);
        }
        return T_VOID;
      }
      case "draw_text": {
        checkArgCount(4);
        for (let idx = 0; idx < 2; idx++) {
          const t = this.checkExpr(args[idx] , env, T_INT);
          if (!typesEqual(t, T_INT)) {
            throw new PhantomError("TypeError", `'draw_text' coordinates must be 'whole', got '${formatType(t)}'.`, args[idx] .span);
          }
        }
        const msgT = this.checkExpr(args[2] , env, T_STR);
        const colorT = this.checkExpr(args[3] , env, T_STR);
        if (!typesEqual(msgT, T_STR) || !typesEqual(colorT, T_STR)) {
          throw new PhantomError("TypeError", `'draw_text' expects (whole, whole, text, text).`, span);
        }
        return T_VOID;
      }
      case "wait": {
        checkArgCount(1);
        const msT = this.checkExpr(args[0] , env, T_INT);
        if (!typesEqual(msT, T_INT)) {
          throw new PhantomError("TypeError", `'wait' milliseconds must be 'whole', got '${formatType(msT)}'.`, args[0] .span);
        }
        return T_VOID;
      }
      case "key_down": {
        checkArgCount(1);
        const keyT = this.checkExpr(args[0] , env, T_STR);
        if (!typesEqual(keyT, T_STR)) {
          throw new PhantomError("TypeError", `'key_down' expects key name 'text', got '${formatType(keyT)}'.`, args[0] .span);
        }
        return T_BOOL;
      }
      case "str":
      case "text": {
        checkArgCount(1);
        const t = this.checkExpr(args[0] , env);
        if (t.kind === "void") {
          throw new PhantomError("TypeError", `Cannot convert 'void' to '${name}'.`, args[0] .span);
        }
        return T_STR;
      }
      case "int":
      case "whole": {
        checkArgCount(1);
        const t = this.checkExpr(args[0] , env);
        if (t.kind !== "int" && t.kind !== "float" && t.kind !== "str" && t.kind !== "bool") {
          throw new PhantomError("TypeError", `Cannot convert '${formatType(t)}' to '${name}'.`, args[0] .span);
        }
        return T_INT;
      }
      case "float":
      case "decimal": {
        checkArgCount(1);
        const t = this.checkExpr(args[0] , env);
        if (t.kind !== "int" && t.kind !== "float" && t.kind !== "str") {
          throw new PhantomError("TypeError", `Cannot convert '${formatType(t)}' to '${name}'.`, args[0] .span);
        }
        return T_FLOAT;
      }
      case "type_of": {
        checkArgCount(1);
        this.checkExpr(args[0] , env);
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

function findClosestName(target        , candidates          )                {
  let best                = null;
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

function levenshtein(a        , b        )         {
  const dp           = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0] ;
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = dp[j] ;
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j]  + 1, dp[j - 1]  + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[b.length] ;
}


function createNodeModuleLoader() {
  return (rawPath, fromDir) => {
    const withExt = extname(rawPath) === "" ? rawPath + ".ph" : rawPath;
    const fullPath = resolve(fromDir, withExt);
    const source = readFileSync(fullPath, "utf8");
    return { id: fullPath, baseDir: dirname(fullPath), source };
  };
}

module.exports = {
  PhantomError,
  tokenize,
  parse,
  TypeChecker,
  createGlobalTypeEnv,
  formatType,
  createNodeModuleLoader,
};
