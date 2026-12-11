# Simple Diagram

A lightweight VS Code diagram editor. Diagrams are stored as `*.diagram.svg` files: a regular SVG image
(renders on GitHub, in VS Code Markdown preview, anywhere) with the editable model embedded in `<metadata>`.

In Markdown, reference the file with the standard image syntax, exactly like a PNG.
`Simple Diagram: Insert Diagram` creates the file and inserts the image link for you.

## Features

- Rectangles with auto-size by text (monospace font, manual line breaks)
- Fixed palette of 8 fill/border color pairs plus a transparent style for plain text labels
- Orthogonal connectors with arrows, attached to side centers
- Line jumps where connectors cross
- Manual route editing: drag middle segments, double-click a connector to add a bend, "Reset route" to go back to auto
- Undo/redo, dirty state and save are handled by VS Code

## Usage

| Action                        | How                                                              |
|-------------------------------|------------------------------------------------------------------|
| New diagram                   | `Simple Diagram: New Diagram`                                    |
| Insert into Markdown          | `Simple Diagram: Insert Diagram` (palette, editor title, context menu) |
| Add rectangle                 | Double-click on empty canvas or `+ Rectangle`                    |
| Edit text                     | Double-click a rectangle, `Enter` or `F2`; `Cmd/Ctrl+Enter` or click outside to commit, `Esc` to cancel |
| Connect                       | Drag from a port dot (hover a rectangle) onto another rectangle  |
| Re-attach connector end       | Select connector, drag its end circle                            |
| Bend connector                | Select connector, drag square handles; double-click to add a bend |
| Color                         | Select rectangles and click a swatch                             |
| Move                          | Drag, or arrow keys (`Shift` for larger steps)                   |
| Multi-select / select all     | `Shift+click` or `Cmd/Ctrl+click` / `Cmd/Ctrl+A`                                     |
| Delete                        | `Delete` / `Backspace`                                           |

## Development

```bash
npm install
npm run build        # dist/extension.cjs + dist/webview.js
npm test             # vitest, pure core logic
npm run typecheck
npm run install-extension   # package .vsix and install into VS Code
```

Press `F5` in VS Code to launch an Extension Development Host.

## Layout

- `src/core` — pure model, validation, geometry/routing, line jumps, SVG rendering, file format, edit operations
- `src/webview` — interactive canvas
- `src/diagramEditor.ts` — `CustomTextEditorProvider` bridging the webview and the text document
- `src/commands.ts` — New / Insert Diagram commands
