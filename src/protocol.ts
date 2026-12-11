import type { Diagram } from "./core/model.ts";

export type HostMessage =
  | { readonly type: "update"; readonly diagram: Diagram }
  | { readonly type: "error"; readonly message: string };

export type WebviewMessage = { readonly type: "ready" } | { readonly type: "edit"; readonly diagram: unknown };

export const isWebviewMessage = (value: unknown): value is WebviewMessage => {
  if (typeof value !== "object" || value === null) return false;
  const type = (value as { type?: unknown }).type;
  return type === "ready" || (type === "edit" && "diagram" in value);
};

export const isHostMessage = (value: unknown): value is HostMessage => {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as { type?: unknown; diagram?: unknown; message?: unknown };
  return (
    (candidate.type === "update" && typeof candidate.diagram === "object" && candidate.diagram !== null) ||
    (candidate.type === "error" && typeof candidate.message === "string")
  );
};
