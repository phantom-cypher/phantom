import { PhantomError, type Span } from "./diagnostics.ts";
import type { Token, TokenType } from "./lexer.ts";
import type {
  BinaryOp,
  DictEntry,
  ElifBranch,
  Expr,
  InterpPart,
  Param,
  Program,
  RecordField,
  Stmt,
  TypeExpr,
  WhenArm,
} from "./ast.ts";

class Parser {
  private readonly tokens: Token[];
  private pos = 0;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  private peek(offset = 0): Token {
    return this.tokens[this.pos + offset] ?? this.tokens[this.tokens.length - 1]!;
  }

  private check(type: TokenType): boolean {
    return this.peek().type === type;
  }

  private match(...types: TokenType[]): Token | null {
    for (const t of types) {
      if (this.check(t)) {
        return this.advance();
      }
    }
    return null;
  }

  private advance(): Token {
    const tok = this.peek();
    if (tok.type !== "EOF") {
      this.pos++;
    }
    return tok;
  }

  private consume(type: TokenType, message: string): Token {
    if (this.check(type)) {
      return this.advance();
    }
    const tok = this.peek();
    throw new PhantomError("ParseError", message, tok.span);
  }

  private skipNewlines(): void {
    while (this.check("NEWLINE")) {
      this.advance();
    }
  }

  private expectNewlineOrEof(context: string): void {
    if (this.check("NEWLINE") || this.check("EOF") || this.check("DEDENT")) {
      while (this.check("NEWLINE")) {
        this.advance();
      }
      return;
    }
    const tok = this.peek();
    throw new PhantomError("ParseError", `Expected end of line after ${context}, got '${tok.lexeme || tok.type}'.`, tok.span);
  }

  parseProgram(): Program {
    const statements: Stmt[] = [];
    this.skipNewlines();
    while (!this.check("EOF")) {
      statements.push(this.parseStatement());
      this.skipNewlines();
    }
    return { statements };
  }

  private parseBlock(): Stmt[] {
    this.consume("COLON", "Expected ':' before indented block.");
    this.consume("NEWLINE", "Expected newline after ':'.");
    this.consume("INDENT", "Expected an indented block.");
    const stmts: Stmt[] = [];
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

  private parseStatement(): Stmt {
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

  private parseLetStmt(): Stmt {
    const letTok = this.advance();
    const nameTok = this.consume("IDENT", "Expected variable name after 'let'.");
    let typeAnnotation: TypeExpr | null = null;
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

  private parseParams(): Param[] {
    const params: Param[] = [];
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

  private parseFnStmt(): Stmt {
    const fnTok = this.advance();
    const nameTok = this.consume("IDENT", "Expected function name after 'fn'.");
    this.consume("LPAREN", "Expected '(' after function name.");
    const params = this.parseParams();
    let returnType: TypeExpr | null = null;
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

  private parseRecordStmt(): Stmt {
    const recTok = this.advance();
    const nameTok = this.consume("IDENT", "Expected record name after 'record'.");
    this.consume("COLON", "Expected ':' after record name.");
    this.consume("NEWLINE", "Expected newline after ':'.");
    this.consume("INDENT", "Expected indented field declarations inside record.");
    const fields: RecordField[] = [];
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

  private parseImportStmt(): Stmt {
    const impTok = this.advance();
    const pathTok = this.consume("STRING", "Expected file path string after 'import' (for example: import \"helpers.ph\").");
    this.expectNewlineOrEof("'import'");
    return { kind: "ImportStmt", path: pathTok.lexeme, span: impTok.span };
  }

  private parseWhenStmt(): Stmt {
    const whenTok = this.advance();
    const subject = this.parseExpression();
    this.consume("COLON", "Expected ':' after 'when' expression.");
    this.consume("NEWLINE", "Expected newline after ':'.");
    this.consume("INDENT", "Expected indented branches inside 'when' block.");

    const arms: WhenArm[] = [];
    let elseBody: Stmt[] | null = null;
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
        const patterns: Expr[] = [];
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

  private parseTryStmt(): Stmt {
    const tryTok = this.advance();
    const tryBody = this.parseBlock();
    this.skipNewlines();
    this.consume("CATCH", "Expected 'catch' block after 'try'.");
    let catchVar: string | null = null;
    if (this.check("IDENT")) {
      catchVar = this.advance().lexeme;
    }
    const catchBody = this.parseBlock();
    return { kind: "TryStmt", tryBody, catchVar, catchBody, span: tryTok.span };
  }

  private parseConditionExpr(): Expr {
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

  private parseIfStmt(): Stmt {
    const ifTok = this.advance();
    const condition = this.parseConditionExpr();
    const thenBody = this.parseBlock();
    const elifs: ElifBranch[] = [];
    this.skipNewlines();
    while (this.check("ELIF")) {
      const elifTok = this.advance();
      const elifCond = this.parseConditionExpr();
      const elifBody = this.parseBlock();
      elifs.push({ condition: elifCond, body: elifBody, span: elifTok.span });
      this.skipNewlines();
    }
    let elseBody: Stmt[] | null = null;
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

  private parseWhileStmt(): Stmt {
    const tok = this.advance();
    const condition = this.parseConditionExpr();
    const body = this.parseBlock();
    return { kind: "WhileStmt", condition, body, span: tok.span };
  }

  private parseForStmt(): Stmt {
    const tok = this.advance();
    const varTok = this.consume("IDENT", "Expected loop variable name after 'for'.");
    this.consume("IN", "Expected 'in' after loop variable.");
    const iterable = this.parseExpression();
    const body = this.parseBlock();
    return { kind: "ForStmt", varName: varTok.lexeme, iterable, body, span: tok.span };
  }

  private parseRepeatStmt(): Stmt {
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

  private parseReturnStmt(): Stmt {
    const tok = this.advance();
    if (this.check("NEWLINE") || this.check("EOF") || this.check("DEDENT")) {
      this.expectNewlineOrEof("'return'");
      return { kind: "ReturnStmt", value: null, span: tok.span };
    }
    const value = this.parseExpression();
    this.expectNewlineOrEof("'return'");
    return { kind: "ReturnStmt", value, span: tok.span };
  }

  parseTypeExpr(): TypeExpr {
    if (this.check("FN")) {
      const fnTok = this.advance();
      this.consume("LPAREN", "Expected '(' in function type.");
      const params: TypeExpr[] = [];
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

  parseExpression(): Expr {
    return this.parseOr();
  }

  private parseOr(): Expr {
    let expr = this.parseAnd();
    while (this.match("OR")) {
      const right = this.parseAnd();
      expr = { kind: "BinaryExpr", op: "or", left: expr, right, span: expr.span };
    }
    return expr;
  }

  private parseAnd(): Expr {
    let expr = this.parseEquality();
    while (this.match("AND")) {
      const right = this.parseEquality();
      expr = { kind: "BinaryExpr", op: "and", left: expr, right, span: expr.span };
    }
    return expr;
  }

  private parseEquality(): Expr {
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
        const op: BinaryOp = this.match("NOT") ? "!=" : "==";
        const right = this.parseComparison();
        expr = { kind: "BinaryExpr", op, left: expr, right, span: expr.span };
        continue;
      }
      break;
    }
    return expr;
  }

  private matchNaturalComparison(): BinaryOp | null {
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

  private parseComparison(): Expr {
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
      const opMap: Record<string, BinaryOp> = {
        LT: "<",
        LTE: "<=",
        GT: ">",
        GTE: ">=",
      };
      const right = this.parseRange();
      expr = { kind: "BinaryExpr", op: opMap[tok.type]!, left: expr, right, span: expr.span };
    }
    return expr;
  }

  private parseRange(): Expr {
    const start = this.parseTerm();
    if (this.match("TO")) {
      const end = this.parseTerm();
      return { kind: "RangeExpr", start, end, span: start.span };
    }
    return start;
  }

  private parseTerm(): Expr {
    let expr = this.parseFactor();
    while (true) {
      const tok = this.match("PLUS", "MINUS");
      if (!tok) break;
      const op: BinaryOp = tok.type === "PLUS" ? "+" : "-";
      const right = this.parseFactor();
      expr = { kind: "BinaryExpr", op, left: expr, right, span: expr.span };
    }
    return expr;
  }

  private parseFactor(): Expr {
    let expr = this.parseUnary();
    while (true) {
      const tok = this.match("STAR", "SLASH", "PERCENT");
      if (!tok) break;
      const opMap: Record<string, BinaryOp> = {
        STAR: "*",
        SLASH: "/",
        PERCENT: "%",
      };
      const right = this.parseUnary();
      expr = { kind: "BinaryExpr", op: opMap[tok.type]!, left: expr, right, span: expr.span };
    }
    return expr;
  }

  private parseUnary(): Expr {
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

  private parsePostfix(): Expr {
    let expr = this.parsePrimary();
    while (true) {
      if (this.match("LPAREN")) {
        const args: Expr[] = [];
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

  private parsePrimary(): Expr {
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
      const parts: InterpPart[] = [];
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
      const elements: Expr[] = [];
      if (!this.check("RBRACKET")) {
        do {
          elements.push(this.parseExpression());
        } while (this.match("COMMA"));
      }
      this.consume("RBRACKET", "Expected ']' after list literal.");
      return { kind: "ListExpr", elements, span: tok.span };
    }
    if (this.match("LBRACE")) {
      const entries: DictEntry[] = [];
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

export function parse(tokens: Token[]): Program {
  return new Parser(tokens).parseProgram();
}
