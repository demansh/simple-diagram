import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { parseDiagramDocument, serializeDiagram } from "./core/format.ts";
import { toDiagram } from "./core/validate.ts";
import { isWebviewMessage, type HostMessage } from "./protocol.ts";

export class DiagramEditorProvider implements vscode.CustomTextEditorProvider {
  static readonly viewType = "simpleDiagram.editor";

  private readonly extensionUri: vscode.Uri;

  constructor(extensionUri: vscode.Uri) {
    this.extensionUri = extensionUri;
  }

  resolveCustomTextEditor(document: vscode.TextDocument, panel: vscode.WebviewPanel): void {
    const webview = panel.webview;
    webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, "dist"), vscode.Uri.joinPath(this.extensionUri, "media")],
    };
    webview.html = this.buildHtml(webview);

    const post = (message: HostMessage): void => {
      void webview.postMessage(message);
    };
    const postDocumentState = (): void => {
      const parsed = parseDiagramDocument(document.getText());
      post(parsed.ok ? { type: "update", diagram: parsed.diagram } : { type: "error", message: parsed.error });
    };

    const subscriptions = [
      vscode.workspace.onDidChangeTextDocument((event) => {
        if (event.document.uri.toString() === document.uri.toString() && event.contentChanges.length > 0) {
          postDocumentState();
        }
      }),
      webview.onDidReceiveMessage(async (message: unknown) => {
        try {
          if (!isWebviewMessage(message)) return;
          if (message.type === "ready") postDocumentState();
          else await applyEdit(document, message.diagram);
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error);
          void vscode.window.showErrorMessage(`Simple Diagram: ${reason}`);
        }
      }),
    ];
    panel.onDidDispose(() => subscriptions.forEach((subscription) => subscription.dispose()));
  }

  private buildHtml(webview: vscode.Webview): string {
    const nonce = randomBytes(16).toString("base64");
    const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, "dist", "webview.js"));
    const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, "media", "editor.css"));
    const csp = [
      "default-src 'none'",
      `style-src ${webview.cspSource}`,
      `img-src ${webview.cspSource} data:`,
      `script-src 'nonce-${nonce}'`,
    ].join("; ");
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${styleUri}">
<title>Simple Diagram</title>
</head>
<body>
<div class="toolbar">
  <button id="add-node" title="Add rectangle (or double-click on the canvas)">+ Rectangle</button>
  <span class="separator"></span>
  <div id="palette" class="palette"></div>
  <span class="separator"></span>
  <button id="reset-route" title="Restore automatic route for selected connections">Reset route</button>
  <button id="delete" title="Delete selection (Delete / Backspace)">Delete</button>
  <span class="hint">Double-click: add / edit text / add bend · Drag a port dot to connect · Shift/Cmd+click: multi-select</span>
</div>
<div id="error" class="error" hidden></div>
<div id="viewport" class="viewport" tabindex="-1">
  <svg id="canvas" xmlns="http://www.w3.org/2000/svg"></svg>
  <textarea id="text-editor" class="text-editor" spellcheck="false" hidden></textarea>
</div>
<script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
  }
}

const applyEdit = async (document: vscode.TextDocument, rawDiagram: unknown): Promise<void> => {
  const current = parseDiagramDocument(document.getText());
  if (!current.ok) throw new Error(`refusing to overwrite a file that cannot be parsed: ${current.error}`);
  const result = toDiagram(rawDiagram);
  if (!result.ok) throw new Error(`invalid diagram from editor: ${result.error}`);
  const text = serializeDiagram(result.diagram);
  if (text === document.getText()) return;
  const edit = new vscode.WorkspaceEdit();
  edit.replace(document.uri, new vscode.Range(document.positionAt(0), document.positionAt(document.getText().length)), text);
  const isApplied = await vscode.workspace.applyEdit(edit);
  if (!isApplied) throw new Error("VS Code rejected the edit");
};
