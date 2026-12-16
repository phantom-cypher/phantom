# P.H.A.N.T.O.M. Language Specification (v0.1)

**P.H.A.N.T.O.M.** (*Plain Human Algorithmic Notation That Opens Minds*) is a statically typed, indentation-scoped scripting language designed for readability and teaching.

## 1. Lexical Structure

- **Encoding & File Extension**: UTF-8 source files with `.ph` extension.
- **Comments**: Line comments begin with `#` and run to the end of the line.
- **Indentation**: Blocks are introduced by `:` followed by a newline and increased leading spaces (`INDENT`). Tabs are disallowed for indentation to prevent mixed-whitespace errors. Newlines inside `(...)`, `[...]`, and `{...}` are ignored.
- **Identifiers**: `[A-Za-z_][A-Za-z0-9_]*`.
- **Literals**:
  - `whole` (`int`): base-10 integers, e.g. `0`, `42`.
  - `decimal` (`float`): decimal numbers, e.g. `3.14`.
  - `text` (`str`): single- or double-quoted strings with escapes (`\n`, `\t`, `\r`, `\\`, `\"`, `\'`, `\{`, `\}`) and inline `{expr}` interpolation.
  - `bool`: `true` or `false`.

## 2. Static Type System

Every expression has a static type checked before execution:

| Primary Name | Aliases | Description |
|---|---|---|
| `whole` | `int` | Signed integer (`/` truncates toward zero) |
| `decimal` | `float` | 64-bit floating-point number |
| `text` | `str` | UTF-16 string |
| `bool` | `flag` | Boolean (`true` / `false`) |
| `void` | `nothing` | Absence of a value |
| `list of T` | `list[T]` | Ordered mutable list of uniform type `T` |
| `dict of K to V` | `dict[K, V]` | Ordered mutable dictionary (`K` in `{whole, decimal, text, bool}`) |
| `fn(P1, ...) -> R` | — | First-class function / closure |
| `record Name` | — | User-defined nominal product type with typed fields |

## 3. Expressions & Precedence (Lowest to Highest)

1. `or` (short-circuit logical OR)
2. `and` (short-circuit logical AND)
3. `==`, `!=`, `is`, `is not` (equality)
4. `<`, `<=`, `>`, `>=`, `at least`, `is at least`, `at most`, `is at most` (ordered comparison)
5. `a to b` (inclusive `whole` range producing `list of whole`; empty `[]` if `a > b`)
6. `+`, `-` (`+` supports `whole`, `decimal`, `text`, and `list`)
7. `*`, `/`, `%` (`%` requires `whole`)
8. Unary `-`, `not`
9. Postfix calls `f(args...)`, indexing `x[i]`, field access `x.field`
10. Primaries: literals, `(expr)`, `[...]`, `{k: v, ...}`, `fn(p: T) -> R: expr` lambdas

## 4. Statements

- `let name [: Type] = expr` — declares a scoped variable (inferred if `: Type` is omitted; empty `[]` / `{}` require annotation).
- `target = expr` — reassigns variable, list/dict index, or record field.
- `fn name(p: T, ...) [-> R]: block` — declares a typed function; non-`void` functions require every control-flow path to return a value.
- `record Name: (field: Type)+` — defines a record type and constructor `Name(...)`.
- `import "path.ph"` — imports top-level bindings and records relative to the current file; circular imports are rejected at type-check time.
- `if cond: block (elif cond: block)* (else: block)?`
- `when subject: (is pat1, pat2: block)+ (otherwise | else: block)?` — matches equality or list/range membership.
- `while cond: block`, `for var in iterable: block`, `repeat count times: block` (supporting `break` and `continue`).
- `try: block catch [errVar]: block` — catches runtime errors; `errVar` has type `text`.

## 5. Execution Engines

P.H.A.N.T.O.M. ships with two equivalent execution engines sharing the same lexer, parser, and static type checker:
- **Tree-walking interpreter** ([src/interpreter.ts](src/interpreter.ts)) — default engine.
- **Bytecode Compiler + Stack VM** ([src/compiler.ts](src/compiler.ts), [src/vm.ts](src/vm.ts)) — enabled with `--vm` or `{ engine: "vm" }`.
