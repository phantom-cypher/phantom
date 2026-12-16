# Contributing to P.H.A.N.T.O.M.

Thanks for helping make **P.H.A.N.T.O.M.** (*Plain Human Algorithmic Notation That Opens Minds*) even better for students!

## Requirements

- **Node.js >= 22.18** (tested on Node 26 with zero npm dependencies)

## Development Workflow

Run the full test suite:

```powershell
node --test tests/*.test.ts
```

Type-check and run examples on either engine:

```powershell
node src/cli.ts check examples/showcase.ph
node src/cli.ts run examples/showcase.ph
node src/cli.ts run --vm examples/showcase.ph
```

Rebuild the standalone offline HTML learning app after editing `src/`, `playground/index.html`, or `examples/`:

```powershell
node scripts/build_offline.ts
```

## Guidelines

- Keep `src/diagnostics.ts`, `src/lexer.ts`, `src/ast.ts`, `src/types.ts`, `src/parser.ts`, `src/typechecker.ts`, `src/interpreter.ts`, `src/bytecode.ts`, `src/compiler.ts`, `src/vm.ts`, and `src/core.ts` free of `node:*` imports so the offline browser bundle keeps working with zero polyfills.
- Keep new features covered in both `tests/phantom.test.ts` (tree-walker + VM parity) and `SPEC.md`.
- Maintain clear, student-friendly error messages with helpful hints.
