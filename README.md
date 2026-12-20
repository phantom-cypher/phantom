<div align="center">
  <img src="assets/phantom-logo.svg" alt="P.H.A.N.T.O.M. Logo" width="112" height="112" />
  <h1>P.H.A.N.T.O.M.</h1>
  <p><strong>Plain Human Algorithmic Notation That Opens Minds</strong></p>
  <p>A statically typed, human-readable programming language designed for students.</p>
</div>

## Offline Self-Paced Learning (Zero Setup!)

Anyone can use Phantom **100% offline at their own pace** with no Node.js install, no terminal, and no internet:

1. Open [dist/phantom-offline.html](dist/phantom-offline.html) directly in any web browser (Chrome, Edge, Firefox, Safari — even on a Chromebook or USB drive).
2. Work through the 9 guided lessons and sample projects, track your completion progress, auto-save edits in your browser, and download `.ph` files.

To rebuild the standalone offline file after making changes:

```powershell
phantom build-offline
```

## Quick Start (CLI & Server)

From **any folder** in PowerShell or Command Prompt (via the installed `phantom` command):

```powershell
phantom run examples/showcase.ph
phantom run examples/quiz_app.ph
phantom run examples/adventure.ph
phantom run examples/guess_game.ph
phantom repl
phantom playground
```

Run the test suite:

```powershell
node --test tests/*.test.ts
```

Type-check a file without running it:

```powershell
phantom check examples/showcase.ph
```

## Student-Friendly Language Features

- **Clean indentation-based blocks** (`:` + spaces)
- **String interpolation**: `"Hello, {name}! Next year you are {age + 1}."`
- **Natural comparisons**: `is`, `is not`, `at least`, `is at least`, `at most`, `is at most` (plus `==`, `!=`, `>=`, `<=`, `<`, `>`)
- **Inclusive ranges**: `1 to 5` produces `[1, 2, 3, 4, 5]`
- **Natural repeat loops**: `repeat 5 times:`
- **`when` branching**: `is 90 to 100:`, `is 80, 85:`, `otherwise:`
- **Custom `record` data types**: `record Student:` with dot access and mutation
- **Dictionaries (`dict`)**: `dict of text to whole`, `{"Ada": 98}`, `has_key`, `keys`, `values`, `remove`
- **Safe error handling**: `try:` / `catch err:`
- **Modules**: `import "math_utils.ph"`
- **Plain-English static types** (with classic aliases):
  - `whole` (`int`), `decimal` (`float`), `text` (`str`), `bool` (`flag`), `void` (`nothing`)
  - `list of T` (`list[T]`), `dict of K to V` (`dict[K, V]`), `fn(T1, T2) -> R`, and custom `record` types
- **Built-ins**: `print`, `ask`, `len`, `push`, `pop`, `range`, `random`, `round`, `min`, `max`, `abs`, `sqrt`, `split`, `join`, `trim`, `upper`, `lower`, `contains`, `has_key`, `keys`, `values`, `remove`, `read_file`, `write_file`, `text`/`str`, `whole`/`int`, `decimal`/`float`, `type_of`, `clock`
- **Code Formatter**: `phantom fmt <file.ph>` (or `phantom fmt --check <file.ph>`) and Playground **Format** button
- **Auto-Graded Challenges**: Interactive **Check Challenge ★** grading for guided lessons in the Playground
- **2D Canvas & Games** (in Playground): `clear_screen`, `draw_rect`, `draw_circle`, `draw_line`, `draw_text`, `wait`, `key_down`
- **Dual Engines**: Default tree-walking interpreter plus a Bytecode Compiler & Stack VM (`phantom run --vm <file.ph>`)
- **VS Code Extension**: Syntax highlighting, auto-indent, and snippets in [editors/vscode-phantom](editors/vscode-phantom)
- **Language Spec & Contributing**: [SPEC.md](SPEC.md), [CONTRIBUTING.md](CONTRIBUTING.md), [LICENSE](LICENSE)
- **Browser Playground**: `phantom playground` opens a web editor at `http://127.0.0.1:4173` with built-in lessons, 2D canvas, and instant type checking/execution.

## Project Structure

- [src/lexer.ts](src/lexer.ts) — Tokenizer with `INDENT`/`DEDENT` and string interpolation
- [src/ast.ts](src/ast.ts) — AST definitions
- [src/parser.ts](src/parser.ts) — Recursive-descent parser
- [src/types.ts](src/types.ts) & [src/typechecker.ts](src/typechecker.ts) — Static type system, modules, records, dicts & diagnostics
- [src/interpreter.ts](src/interpreter.ts) — Tree-walking interpreter & built-ins
- [src/bytecode.ts](src/bytecode.ts), [src/compiler.ts](src/compiler.ts), [src/vm.ts](src/vm.ts) — Bytecode compiler & Stack VM
- [src/phantom.ts](src/phantom.ts) — Runner & stateful REPL session API
- [src/playground_server.ts](src/playground_server.ts) & [playground/index.html](playground/index.html) — Local Browser Playground
- [editors/vscode-phantom](editors/vscode-phantom) — VS Code language extension
- [src/cli.ts](src/cli.ts) — CLI & interactive REPL
---

## Author & Portfolio

Built by **Bright Bentum Eshun (DEV CYPHER)** — explore more projects and technical writing at **[https://phantom-cypher.github.io/](https://phantom-cypher.github.io/)**.