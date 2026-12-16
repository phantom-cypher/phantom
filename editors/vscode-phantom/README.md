# P.H.A.N.T.O.M. for VS Code

Official VS Code language extension for **P.H.A.N.T.O.M.** (*Plain Human Algorithmic Notation That Opens Minds*) `.ph` files.

## Features

- Full syntax highlighting for keywords (`let`, `fn`, `record`, `when`, `is`, `otherwise`, `repeat`, `try`, `catch`, `import`), plain-English types (`whole`, `decimal`, `text`, `bool`, `list`, `dict`), `{expr}` string interpolation, and built-in functions (`ask`, `print`, `draw_rect`, `draw_circle`, etc.)
- Smart indentation after `:` and auto-closing brackets/quotes
- Student snippets (`fn`, `record`, `when`, `repeat`, `for`, `try`)

## Publishing to the VS Code Marketplace

1. Sign in to [marketplace.visualstudio.com/manage](https://marketplace.visualstudio.com/manage) and create your Publisher ID (e.g. `your-publisher-id`).
2. Update `"publisher"` in `package.json` to match your Publisher ID (if different from `phantom-lang`) and rebuild the `.vsix` with:
   ```powershell
   npx.cmd @vscode/vsce package --out ..\..\dist\phantom-lang-0.1.0.vsix
   ```
3. Upload the `.vsix` file on your Publisher page under **New extension -> Visual Studio Code** (or run `npx.cmd @vscode/vsce publish`).
