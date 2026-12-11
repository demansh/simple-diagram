export const FORMAT_VERSION = 1;
export const GRID = 10;
export const FONT_SIZE = 14;
export const CHAR_WIDTH = 8.4;
export const LINE_HEIGHT = 20;
export const NODE_PADDING_X = 16;
export const NODE_PADDING_Y = 10;
export const MIN_NODE_WIDTH = 80;
export const MIN_NODE_HEIGHT = 40;
export const MAX_TEXT_LENGTH = 2000;
export const FONT_FAMILY = "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace";
export const TEXT_COLOR = "#1f2328";
export const EDGE_COLOR = "#424a53";
export const BACKGROUND_COLOR = "#f3f4f6";
export const TRANSPARENT_OUTLINE_COLOR = "#8c959f";

export interface PaletteEntry {
  readonly fill: string;
  readonly stroke: string;
  readonly swatch: string;
}

export const PALETTE = {
  white: { fill: "#ffffff", stroke: "#1f2328", swatch: "#ffffff" },
  gray: { fill: "#eaeef2", stroke: "#57606a", swatch: "#8c959f" },
  blue: { fill: "#ddf4ff", stroke: "#0969da", swatch: "#0969da" },
  green: { fill: "#dafbe1", stroke: "#1a7f37", swatch: "#1a7f37" },
  yellow: { fill: "#fff8c5", stroke: "#9a6700", swatch: "#d4a72c" },
  orange: { fill: "#fff1e5", stroke: "#bc4c00", swatch: "#e16f24" },
  red: { fill: "#ffebe9", stroke: "#cf222e", swatch: "#cf222e" },
  purple: { fill: "#fbefff", stroke: "#8250df", swatch: "#8250df" },
  transparent: { fill: "none", stroke: "none", swatch: "transparent" },
} as const satisfies Record<string, PaletteEntry>;

export type ColorToken = keyof typeof PALETTE;
export const COLOR_TOKENS = Object.keys(PALETTE) as ColorToken[];
export const DEFAULT_COLOR: ColorToken = "blue";

export type Side = "top" | "right" | "bottom" | "left";
export const SIDES: readonly Side[] = ["top", "right", "bottom", "left"];

export interface DiagramNode {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly text: string;
  readonly color: ColorToken;
}

export interface EdgeEnd {
  readonly node: string;
  readonly side: Side;
  readonly offset: number;
}

export interface DiagramEdge {
  readonly id: string;
  readonly from: EdgeEnd;
  readonly to: EdgeEnd;
  readonly segments: readonly number[] | null;
}

export interface Diagram {
  readonly version: number;
  readonly nodes: readonly DiagramNode[];
  readonly edges: readonly DiagramEdge[];
}

export const emptyDiagram = (): Diagram => ({ version: FORMAT_VERSION, nodes: [], edges: [] });

export const isColorToken = (value: unknown): value is ColorToken =>
  typeof value === "string" && Object.hasOwn(PALETTE, value);

export const isSide = (value: unknown): value is Side => typeof value === "string" && SIDES.includes(value as Side);

export const snapToGrid = (value: number): number => Math.round(value / GRID) * GRID;

export const sanitizeText = (text: string): string =>
  text
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "")
    .slice(0, MAX_TEXT_LENGTH);

export const nextId = (prefix: string, items: readonly { readonly id: string }[]): string => {
  const pattern = new RegExp(`^${prefix}(\\d+)$`);
  const maxUsed = items.reduce((max, item) => {
    const match = pattern.exec(item.id);
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);
  return `${prefix}${maxUsed + 1}`;
};
