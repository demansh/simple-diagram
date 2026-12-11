import * as vscode from "vscode";
import { DIAGRAM_FILE_SUFFIX, serializeDiagram } from "./core/format.ts";
import { emptyDiagram } from "./core/model.ts";
import { DiagramEditorProvider } from "./diagramEditor.ts";

const DIAGRAM_NAME_PATTERN = /^[\w.-]+$/;
const DEFAULT_DIAGRAM_NAME = "diagram";

const exists = async (uri: vscode.Uri): Promise<boolean> => {
  try {
    await vscode.workspace.fs.stat(uri);
    return true;
  } catch {
    return false;
  }
};

const writeEmptyDiagram = async (uri: vscode.Uri): Promise<void> => {
  await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(serializeDiagram(emptyDiagram())));
};

const openDiagram = async (uri: vscode.Uri): Promise<void> => {
  await vscode.commands.executeCommand("vscode.openWith", uri, DiagramEditorProvider.viewType, vscode.ViewColumn.Active);
};

const suggestAvailableName = async (directory: vscode.Uri): Promise<string> => {
  for (let index = 1; ; index++) {
    const name = index === 1 ? DEFAULT_DIAGRAM_NAME : `${DEFAULT_DIAGRAM_NAME}-${index}`;
    if (!(await exists(vscode.Uri.joinPath(directory, `${name}${DIAGRAM_FILE_SUFFIX}`)))) return name;
  }
};

export const insertDiagram = async (): Promise<void> => {
  const editor = vscode.window.activeTextEditor;
  if (!editor || editor.document.languageId !== "markdown") {
    void vscode.window.showWarningMessage("Simple Diagram: open a Markdown file to insert a diagram.");
    return;
  }
  if (editor.document.isUntitled) {
    void vscode.window.showWarningMessage("Simple Diagram: save the Markdown file first.");
    return;
  }
  const directory = vscode.Uri.joinPath(editor.document.uri, "..");
  const name = await vscode.window.showInputBox({
    title: "Insert Diagram",
    prompt: `File name (without ${DIAGRAM_FILE_SUFFIX}), created next to the Markdown file`,
    value: await suggestAvailableName(directory),
    validateInput: (value) =>
      DIAGRAM_NAME_PATTERN.test(value) ? null : "Use only letters, digits, '-', '_' or '.'",
  });
  if (!name) return;
  const fileName = `${name}${DIAGRAM_FILE_SUFFIX}`;
  const target = vscode.Uri.joinPath(directory, fileName);
  if (await exists(target)) {
    void vscode.window.showErrorMessage(`Simple Diagram: ${fileName} already exists.`);
    return;
  }
  await writeEmptyDiagram(target);
  const isInserted = await editor.edit((builder) => builder.insert(editor.selection.active, `![${name}](${fileName})`));
  if (!isInserted) void vscode.window.showErrorMessage("Simple Diagram: could not insert the image link.");
  await openDiagram(target);
};
