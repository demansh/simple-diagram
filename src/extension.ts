import * as vscode from "vscode";
import { insertDiagram, newDiagram } from "./commands.ts";
import { DiagramEditorProvider } from "./diagramEditor.ts";

const runSafely =
  (action: () => Promise<void>) =>
  async (): Promise<void> => {
    try {
      await action();
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      void vscode.window.showErrorMessage(`Simple Diagram: ${reason}`);
    }
  };

export const activate = (context: vscode.ExtensionContext): void => {
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(
      DiagramEditorProvider.viewType,
      new DiagramEditorProvider(context.extensionUri),
      { supportsMultipleEditorsPerDocument: false },
    ),
    vscode.commands.registerCommand("simpleDiagram.newDiagram", runSafely(newDiagram)),
    vscode.commands.registerCommand("simpleDiagram.insertDiagram", runSafely(insertDiagram)),
  );
};

export const deactivate = (): void => {};
