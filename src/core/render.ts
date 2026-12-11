import {
  layoutDiagram,
  rectCenter,
  simplifyPoints,
  textLines,
  unionRects,
  type DiagramLayout,
  type Rect,
} from "./geometry.ts";
import { buildEdgePaths, polylinePath } from "./jumps.ts";
import {
  BACKGROUND_COLOR,
  EDGE_COLOR,
  FONT_FAMILY,
  FONT_SIZE,
  LINE_HEIGHT,
  PALETTE,
  TEXT_COLOR,
  TRANSPARENT_OUTLINE_COLOR,
  type Diagram,
  type DiagramNode,
} from "./model.ts";

export const CANVAS_PADDING = 20;
const EMPTY_CANVAS: Rect = { x: 0, y: 0, width: 200, height: 100 };
const ARROW_MARKER_ID = "sd-arrow";

export interface RenderOptions {
  readonly isInteractive?: boolean;
  readonly minWidth?: number;
  readonly minHeight?: number;
}

export interface RenderedSvg {
  readonly viewBox: Rect;
  readonly content: string;
}

export const escapeXml = (value: string): string =>
  value.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&apos;";
    }
  });

const contentBounds = (layout: DiagramLayout): Rect | null => {
  const pointRects = [...layout.routes.values()].flatMap((route) =>
    route.points.map((point) => ({ x: point.x, y: point.y, width: 0, height: 0 })),
  );
  return unionRects([...layout.rects.values(), ...pointRects]);
};

const padRect = (rect: Rect, padding: number): Rect => ({
  x: rect.x - padding,
  y: rect.y - padding,
  width: rect.width + 2 * padding,
  height: rect.height + 2 * padding,
});

const computeViewBox = (layout: DiagramLayout, options: RenderOptions): Rect => {
  const bounds = contentBounds(layout);
  if (!options.isInteractive) return bounds ? padRect(bounds, CANVAS_PADDING) : EMPTY_CANVAS;
  const padded = bounds ? padRect(bounds, CANVAS_PADDING) : EMPTY_CANVAS;
  const x = Math.min(0, padded.x);
  const y = Math.min(0, padded.y);
  return {
    x,
    y,
    width: Math.max(x + (options.minWidth ?? 0), padded.x + padded.width) - x,
    height: Math.max(y + (options.minHeight ?? 0), padded.y + padded.height) - y,
  };
};

const renderDefs = (): string =>
  `<defs><marker id="${ARROW_MARKER_ID}" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="10" markerHeight="10" ` +
  `markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill="${EDGE_COLOR}"/></marker></defs>`;

const renderNodeText = (node: DiagramNode, rect: Rect): string => {
  const lines = textLines(node.text);
  const center = rectCenter(rect);
  const firstLineY = center.y - ((lines.length - 1) * LINE_HEIGHT) / 2;
  const spans = lines
    .map((line, index) => `<tspan x="${center.x}" y="${firstLineY + index * LINE_HEIGHT}">${escapeXml(line)}</tspan>`)
    .join("");
  return (
    `<text font-family="${escapeXml(FONT_FAMILY)}" font-size="${FONT_SIZE}" fill="${TEXT_COLOR}" ` +
    `text-anchor="middle" dominant-baseline="central" xml:space="preserve">${spans}</text>`
  );
};

const nodeShapeAttributes = (node: DiagramNode, isInteractive: boolean): string => {
  if (node.color !== "transparent") {
    const colors = PALETTE[node.color];
    return `fill="${colors.fill}" stroke="${colors.stroke}" stroke-width="1.5"`;
  }
  return isInteractive
    ? `fill="transparent" stroke="${TRANSPARENT_OUTLINE_COLOR}" stroke-width="1" stroke-dasharray="4 3"`
    : `fill="none" stroke="none"`;
};

const renderNode = (node: DiagramNode, rect: Rect, isInteractive: boolean): string => {
  const attributes = isInteractive ? ` data-node-id="${escapeXml(node.id)}" class="sd-node"` : "";
  return (
    `<g${attributes}><rect x="${rect.x}" y="${rect.y}" width="${rect.width}" height="${rect.height}" rx="4" ` +
    `${nodeShapeAttributes(node, isInteractive)}/>${renderNodeText(node, rect)}</g>`
  );
};

const renderEdges = (diagram: Diagram, layout: DiagramLayout, isInteractive: boolean): string => {
  const polylines = diagram.edges.flatMap((edge) => {
    const route = layout.routes.get(edge.id);
    return route ? [{ id: edge.id, points: simplifyPoints(route.points) }] : [];
  });
  const paths = buildEdgePaths(polylines);
  return polylines
    .map((polyline) => {
      const visible =
        `<path d="${paths.get(polyline.id)}" fill="none" stroke="${EDGE_COLOR}" stroke-width="1.5" ` +
        `stroke-linejoin="round" marker-end="url(#${ARROW_MARKER_ID})"/>`;
      if (!isInteractive) return visible;
      const hitArea = `<path class="sd-edge-hit" d="${polylinePath(polyline.points)}" fill="none" stroke="transparent" stroke-width="12"/>`;
      return `<g data-edge-id="${escapeXml(polyline.id)}" class="sd-edge">${hitArea}${visible}</g>`;
    })
    .join("");
};

export const renderSvgParts = (diagram: Diagram, options: RenderOptions = {}): RenderedSvg => {
  const layout = layoutDiagram(diagram);
  const isInteractive = options.isInteractive ?? false;
  const viewBox = computeViewBox(layout, options);
  const background = `<rect x="${viewBox.x}" y="${viewBox.y}" width="${viewBox.width}" height="${viewBox.height}" fill="${BACKGROUND_COLOR}"/>`;
  const nodes = diagram.nodes.map((node) => renderNode(node, layout.rects.get(node.id)!, isInteractive)).join("");
  return { viewBox, content: renderDefs() + background + renderEdges(diagram, layout, isInteractive) + nodes };
};

export const formatViewBox = (rect: Rect): string => `${rect.x} ${rect.y} ${rect.width} ${rect.height}`;

export const renderSvg = (diagram: Diagram, metadata: string): string => {
  const { viewBox, content } = renderSvgParts(diagram);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${viewBox.width}" height="${viewBox.height}" ` +
    `viewBox="${formatViewBox(viewBox)}">\n${metadata}\n${content}\n</svg>\n`
  );
};
