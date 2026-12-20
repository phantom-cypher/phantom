"use strict";
const vscode = require("vscode");
const path = require("node:path");
const {
  PhantomError,
  tokenize,
  parse,
  TypeChecker,
  createGlobalTypeEnv,
  formatType,
  createNodeModuleLoader,
} = require("./phantom-lang-core.cjs");

const BUILTIN_DOCS = {
  print: { sig: "print(...values)", doc: "Print values to the terminal separated by spaces." },
  ask: { sig: "ask(prompt?: text) -> text", doc: "Prompt the user and wait for a line of input." },
  len: { sig: "len(value: text | list | dict) -> whole", doc: "Return the length of text, a list, or a dict." },
  push: { sig: "push(items: list of T, item: T) -> void", doc: "Append an item to the end of a list." },
  pop: { sig: "pop(items: list of T) -> T", doc: "Remove and return the last item of a list." },
  range: { sig: "range(end: whole) | range(start: whole, end: whole) -> list of whole", doc: "Create an exclusive integer list. Tip: use `1 to 5` for an inclusive range!" },
  random: { sig: "random() -> decimal | random(min: whole, max: whole) -> whole", doc: "Generate a random decimal [0, 1) or inclusive whole number [min, max]." },
  round: { sig: "round(x: decimal) -> whole", doc: "Round a decimal number to the nearest whole number." },
  min: { sig: "min(a, b) | min(items: list)", doc: "Return the smallest number." },
  max: { sig: "max(a, b) | max(items: list)", doc: "Return the largest number." },
  abs: { sig: "abs(x: whole | decimal) -> whole | decimal", doc: "Return the absolute value of a number." },
  sqrt: { sig: "sqrt(x: whole | decimal) -> decimal", doc: "Return the square root of a non-negative number." },
  split: { sig: "split(s: text, sep: text) -> list of text", doc: "Split text into a list of parts." },
  join: { sig: "join(items: list of text, sep: text) -> text", doc: "Join a list of text values with a separator." },
  trim: { sig: "trim(s: text) -> text", doc: "Remove leading and trailing spaces." },
  upper: { sig: "upper(s: text) -> text", doc: "Convert text to UPPERCASE." },
  lower: { sig: "lower(s: text) -> text", doc: "Convert text to lowercase." },
  contains: { sig: "contains(container, item) -> bool", doc: "Check whether text, a list, or a dict contains an item/key." },
  has_key: { sig: "has_key(d: dict of K to V, key: K) -> bool", doc: "Check if a key exists in a dictionary." },
  keys: { sig: "keys(d: dict of K to V) -> list of K", doc: "Return all keys of a dictionary." },
  values: { sig: "values(d: dict of K to V) -> list of V", doc: "Return all values of a dictionary." },
  remove: { sig: "remove(d: dict of K to V, key: K) -> bool", doc: "Delete a key from a dictionary." },
  read_file: { sig: "read_file(path: text) -> text", doc: "Read a UTF-8 text file." },
  write_file: { sig: "write_file(path: text, content: text) -> void", doc: "Write text to a file." },
  clear_screen: { sig: "clear_screen(color: text) -> void", doc: "Fill the 2D Playground canvas with a background color." },
  draw_rect: { sig: "draw_rect(x: whole, y: whole, w: whole, h: whole, color: text) -> void", doc: "Draw a filled rectangle on the 2D canvas." },
  draw_circle: { sig: "draw_circle(x: whole, y: whole, r: whole, color: text) -> void", doc: "Draw a filled circle on the 2D canvas." },
  draw_line: { sig: "draw_line(x1: whole, y1: whole, x2: whole, y2: whole, color: text) -> void", doc: "Draw a line on the 2D canvas." },
  draw_text: { sig: "draw_text(x: whole, y: whole, msg: text, color: text) -> void", doc: "Draw text on the 2D canvas." },
  wait: { sig: "wait(ms: whole) -> void", doc: "Pause execution for `ms` milliseconds (great for animations!)." },
  key_down: { sig: "key_down(key: text) -> bool", doc: "Check if a key (e.g. `ArrowLeft`) is currently held in the Playground." },
  whole: { sig: "whole(value) -> whole", doc: "Convert text, decimal, or bool to a whole number." },
  decimal: { sig: "decimal(value) -> decimal", doc: "Convert text or whole to a decimal number." },
  text: { sig: "text(value) -> text", doc: "Convert any value to text." },
  type_of: { sig: "type_of(value) -> text", doc: "Return the plain-English type name of a value." },
  clock: { sig: "clock() -> decimal", doc: "Return elapsed seconds." },
};

const KEYWORDS = [
  "let", "fn", "record", "import", "if", "elif", "else", "when", "is", "otherwise",
  "while", "for", "repeat", "times", "in", "to", "try", "catch", "return", "break", "continue",
  "and", "or", "not", "true", "false", "at least", "at most",
];

const TYPES = ["whole", "decimal", "text", "bool", "void", "list of ", "dict of "];

const moduleLoader = createNodeModuleLoader();
const docSymbols = new Map();

function analyzeDocument(doc, diagnostics) {
  if (doc.languageId !== "phantom") return;
  const source = doc.getText();
  const baseDir = doc.uri.scheme === "file" ? path.dirname(doc.uri.fsPath) : process.cwd();

  try {
    const tokens = tokenize(source);
    const program = parse(tokens);
    const env = createGlobalTypeEnv();
    const checker = new TypeChecker({ baseDir, moduleLoader });
    checker.checkProgram(program, env);
    diagnostics.set(doc.uri, []);

    const symbols = [];
    for (const stmt of program.statements) {
      if (stmt.kind === "LetStmt") {
        let typeStr = "inferred";
        try {
          typeStr = formatType(env.lookup(stmt.name, stmt.span));
        } catch {}
        symbols.push({ name: stmt.name, kind: "variable", detail: `let ${stmt.name}: ${typeStr}` });
      } else if (stmt.kind === "FnStmt") {
        let sig = `fn ${stmt.name}(...)`;
        try {
          sig = `${stmt.name}: ${formatType(env.lookup(stmt.name, stmt.span))}`;
        } catch {}
        symbols.push({ name: stmt.name, kind: "function", detail: sig });
      } else if (stmt.kind === "RecordStmt") {
        const fields = stmt.fields.map((f) => f.name).join(", ");
        symbols.push({ name: stmt.name, kind: "record", detail: `record ${stmt.name}(${fields})` });
      }
    }
    docSymbols.set(doc.uri.toString(), symbols);
  } catch (err) {
    if (err instanceof PhantomError) {
      const lineIdx = Math.max(0, Math.min(doc.lineCount - 1, err.span.line - 1));
      const startCol = Math.max(0, err.span.col - 1);
      const endCol = startCol + Math.max(1, err.span.length);
      const range = new vscode.Range(lineIdx, startCol, lineIdx, endCol);
      const diag = new vscode.Diagnostic(range, `${err.phase}: ${err.message}`, vscode.DiagnosticSeverity.Error);
      diag.source = "P.H.A.N.T.O.M.";
      diagnostics.set(doc.uri, [diag]);
    }
  }
}

function activate(context) {
  const diagnostics = vscode.languages.createDiagnosticCollection("phantom");
  context.subscriptions.push(diagnostics);

  vscode.workspace.textDocuments.forEach((doc) => analyzeDocument(doc, diagnostics));
  context.subscriptions.push(
    vscode.workspace.onDidOpenTextDocument((doc) => analyzeDocument(doc, diagnostics)),
    vscode.workspace.onDidChangeTextDocument((e) => analyzeDocument(e.document, diagnostics)),
    vscode.workspace.onDidCloseTextDocument((doc) => {
      diagnostics.delete(doc.uri);
      docSymbols.delete(doc.uri.toString());
    }),
  );

  context.subscriptions.push(
    vscode.languages.registerCompletionItemProvider("phantom", {
      provideCompletionItems(document) {
        const items = [];
        for (const kw of KEYWORDS) {
          const item = new vscode.CompletionItem(kw, vscode.CompletionItemKind.Keyword);
          items.push(item);
        }
        for (const t of TYPES) {
          const item = new vscode.CompletionItem(t, vscode.CompletionItemKind.TypeParameter);
          items.push(item);
        }
        for (const [name, info] of Object.entries(BUILTIN_DOCS)) {
          const item = new vscode.CompletionItem(name, vscode.CompletionItemKind.Function);
          item.detail = info.sig;
          item.documentation = new vscode.MarkdownString(info.doc);
          items.push(item);
        }
        const symbols = docSymbols.get(document.uri.toString()) || [];
        for (const sym of symbols) {
          const kind =
            sym.kind === "function"
              ? vscode.CompletionItemKind.Function
              : sym.kind === "record"
                ? vscode.CompletionItemKind.Struct
                : vscode.CompletionItemKind.Variable;
          const item = new vscode.CompletionItem(sym.name, kind);
          item.detail = sym.detail;
          items.push(item);
        }
        return items;
      },
    }),
  );

  context.subscriptions.push(
    vscode.languages.registerHoverProvider("phantom", {
      provideHover(document, position) {
        const wordRange = document.getWordRangeAtPosition(position, /[A-Za-z_][A-Za-z0-9_]*/);
        if (!wordRange) return null;
        const word = document.getText(wordRange);
        const builtin = BUILTIN_DOCS[word];
        if (builtin) {
          const md = new vscode.MarkdownString();
          md.appendCodeblock(builtin.sig, "phantom");
          md.appendMarkdown(`\n${builtin.doc}`);
          return new vscode.Hover(md, wordRange);
        }
        const symbols = docSymbols.get(document.uri.toString()) || [];
        const sym = symbols.find((s) => s.name === word);
        if (sym) {
          const md = new vscode.MarkdownString();
          md.appendCodeblock(sym.detail, "phantom");
          return new vscode.Hover(md, wordRange);
        }
        return null;
      },
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("phantom.newFile", async () => {
      const doc = await vscode.workspace.openTextDocument({
        language: "phantom",
        content: '# New P.H.A.N.T.O.M. program\nlet name = trim(ask("What is your name? "))\nprint("Hello, {name}!")\n',
      });
      await vscode.window.showTextDocument(doc);
    }),
    vscode.commands.registerCommand("phantom.runFile", async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) return;
      await editor.document.save();
      const filePath = editor.document.fileName;
      const terminal = vscode.window.activeTerminal || vscode.window.createTerminal("P.H.A.N.T.O.M.");
      terminal.show();
      terminal.sendText(`phantom run "${filePath}"`);
    }),
  );
}

function deactivate() {}

module.exports = { activate, deactivate };
