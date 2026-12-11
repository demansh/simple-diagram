import {
  anchorAt,
  layoutDiagram,
  nearestSegmentIndex,
  nodeRect,
  nodeSize,
  orientationAt,
  portPoint,
  rectFromPoints,
  rectCenter,
  segmentEndpoints,
  segmentLength,
  sideOrientation,
  simplifyPoints,
  type DiagramLayout,
  type Orientation,
  type Point,
  type Rect,
} from "../core/geometry.ts";
import { polylinePath } from "../core/jumps.ts";
import {
  COLOR_TOKENS,
  DEFAULT_COLOR,
  GRID,
  PALETTE,
  SIDES,
  emptyDiagram,
  isColorToken,
  isSide,
  type ColorToken,
  type Diagram,
  type Side,
} from "../core/model.ts";
import {
  addEdge,
  addEdgeBend,
  addNode,
  deleteItems,
  findFreeSpot,
  moveEdgeSegment,
  moveNodes,
  nodeAt,
  edgesInRect,
  nodesInRect,
  overlapsOtherNodes,
  reconnectEdge,
  setNodeColor,
  setNodeText,
  type EdgeEndName,
} from "../core/ops.ts";
import { escapeXml, formatViewBox, renderSvgParts } from "../core/render.ts";
import { toDiagram } from "../core/validate.ts";
import { isHostMessage } from "../protocol.ts";

interface VsCodeApi {
  postMessage(message: unknown): void;
}
declare function acquireVsCodeApi(): VsCodeApi;

type Interaction =
  | { readonly kind: "idle" }
  | { readonly kind: "movingNodes"; readonly origin: Point; readonly base: Diagram; readonly ids: ReadonlySet<string> }
  | {
      readonly kind: "movingSegment";
      readonly base: Diagram;
      readonly edgeId: string;
      readonly index: number;
      readonly orientation: Orientation;
    }
  | { readonly kind: "connecting"; readonly fromNode: string; readonly fromSide: Side; readonly pointer: Point }
  | {
      readonly kind: "reconnecting";
      readonly base: Diagram;
      readonly edgeId: string;
      readonly end: EdgeEndName;
      readonly pointer: Point;
    }
  | {
      readonly kind: "selecting";
      readonly origin: Point;
      readonly pointer: Point;
      readonly baseNodes: ReadonlySet<string>;
      readonly baseEdges: ReadonlySet<string>;
    };

const PORT_RADIUS = 5;
const END_HANDLE_RADIUS = 7;
const HOVER_MARGIN = 8;
const HANDLE_SIZE = 10;
const SELECTION_OUTSET = 4;
const DOUBLE_CLICK_MS = 400;
const DOUBLE_CLICK_DISTANCE = 6;
const LARGE_STEP = 5 * GRID;
const IDLE: Interaction = { kind: "idle" };

const requireElement = <T extends Element>(id: string): T => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Simple Diagram: missing #${id}`);
  return element as unknown as T;
};

const vscodeApi = acquireVsCodeApi();
const viewport = requireElement<HTMLDivElement>("viewport");
const canvas = requireElement<SVGSVGElement>("canvas");
const textEditor = requireElement<HTMLTextAreaElement>("text-editor");
const errorBanner = requireElement<HTMLDivElement>("error");
const paletteElement = requireElement<HTMLDivElement>("palette");
const addNodeButton = requireElement<HTMLButtonElement>("add-node");

let diagram: Diagram = emptyDiagram();
let isReady = false;
let selectedNodes = new Set<string>();
let selectedEdges = new Set<string>();
let hoveredNode: string | null = null;
let interaction: Interaction = IDLE;
let activeColor: ColorToken = DEFAULT_COLOR;
let editingNodeId: string | null = null;
let viewBox: Rect = { x: 0, y: 0, width: 0, height: 0 };
let lastPointerDown = { time: 0, x: 0, y: 0 };

const toDiagramPoint = (event: { readonly clientX: number; readonly clientY: number }): Point => {
  const matrix = canvas.getScreenCTM();
  if (!matrix) return { x: event.clientX, y: event.clientY };
  const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
  return { x: point.x, y: point.y };
};

const pruneSelection = (): void => {
  const nodeIds = new Set(diagram.nodes.map((node) => node.id));
  const edgeIds = new Set(diagram.edges.map((edge) => edge.id));
  selectedNodes = new Set([...selectedNodes].filter((id) => nodeIds.has(id)));
  selectedEdges = new Set([...selectedEdges].filter((id) => edgeIds.has(id)));
  if (hoveredNode && !nodeIds.has(hoveredNode)) hoveredNode = null;
};

const selectOnly = (nodeIds: readonly string[], edgeIds: readonly string[]): void => {
  selectedNodes = new Set(nodeIds);
  selectedEdges = new Set(edgeIds);
};

const publish = (next: Diagram): void => {
  diagram = next;
  pruneSelection();
  render();
  vscodeApi.postMessage({ type: "edit", diagram: next });
};

const renderPorts = (nodeId: string, rect: Rect): string =>
  SIDES.map((side) => {
    const point = portPoint(rect, side);
    return (
      `<circle class="sd-port" cx="${point.x}" cy="${point.y}" r="${PORT_RADIUS}" ` +
      `data-port-node="${escapeXml(nodeId)}" data-port-side="${side}"/>`
    );
  }).join("");

const renderEdgeHandles = (edgeId: string, layout: DiagramLayout): string => {
  const route = layout.routes.get(edgeId);
  if (!route) return "";
  const firstOrientation = sideOrientation(route.anchors.startSide);
  const id = escapeXml(edgeId);
  const segmentHandles = route.coordinates.slice(1, -1).flatMap((_, offset) => {
    const index = offset + 1;
    if (segmentLength(route.points, index) === 0) return [];
    const [a, b] = segmentEndpoints(route.points, index);
    const orientation = orientationAt(firstOrientation, index);
    return [
      `<rect class="sd-handle sd-handle-${orientation}" x="${(a.x + b.x) / 2 - HANDLE_SIZE / 2}" ` +
        `y="${(a.y + b.y) / 2 - HANDLE_SIZE / 2}" width="${HANDLE_SIZE}" height="${HANDLE_SIZE}" rx="2" ` +
        `data-edge="${id}" data-segment-index="${index}" data-orientation="${orientation}"/>`,
    ];
  });
  const start = route.points[0]!;
  const end = route.points[route.points.length - 1]!;
  const endHandles = [
    { point: start, name: "from" },
    { point: end, name: "to" },
  ].map(
    ({ point, name }) =>
      `<circle class="sd-end-handle" cx="${point.x}" cy="${point.y}" r="${END_HANDLE_RADIUS}" data-edge="${id}" data-edge-end="${name}"/>`,
  );
  return [...segmentHandles, ...endHandles].join("");
};

const renderConnectionPreview = (start: Point, pointer: Point, excludedNode: string): string => {
  const target = nodeAt(diagram, pointer);
  if (!target || target.id === excludedNode) {
    return `<path class="sd-preview" d="${polylinePath([start, pointer])}"/>`;
  }
  const rect = nodeRect(target);
  const anchor = anchorAt(rect, pointer);
  const port = portPoint(rect, anchor.side, anchor.offset);
  return (
    `<rect class="sd-target" x="${rect.x}" y="${rect.y}" width="${rect.width}" height="${rect.height}" rx="4"/>` +
    `<circle class="sd-target-port" cx="${port.x}" cy="${port.y}" r="${PORT_RADIUS + 1}"/>` +
    `<path class="sd-preview" d="${polylinePath([start, port])}"/>`
  );
};

const renderOverlay = (layout: DiagramLayout): string => {
  const parts: string[] = [];
  for (const id of selectedEdges) {
    const route = layout.routes.get(id);
    if (route) parts.push(`<path class="sd-edge-selection" d="${polylinePath(simplifyPoints(route.points))}"/>`);
  }
  for (const id of selectedNodes) {
    const rect = layout.rects.get(id);
    if (!rect) continue;
    parts.push(
      `<rect class="sd-selection" x="${rect.x - SELECTION_OUTSET}" y="${rect.y - SELECTION_OUTSET}" ` +
        `width="${rect.width + 2 * SELECTION_OUTSET}" height="${rect.height + 2 * SELECTION_OUTSET}" rx="6"/>`,
    );
  }
  if (interaction.kind === "idle" && editingNodeId === null) {
    const portNodes = new Set([...(hoveredNode ? [hoveredNode] : []), ...(selectedNodes.size === 1 ? selectedNodes : [])]);
    for (const id of portNodes) {
      const rect = layout.rects.get(id);
      if (rect) parts.push(renderPorts(id, rect));
    }
  }
  const [onlySelectedEdge] = selectedEdges;
  if (selectedEdges.size === 1 && onlySelectedEdge && (interaction.kind === "idle" || interaction.kind === "movingSegment")) {
    parts.push(renderEdgeHandles(onlySelectedEdge, layout));
  }
  if (interaction.kind === "selecting") {
    const area = rectFromPoints(interaction.origin, interaction.pointer);
    parts.push(`<rect class="sd-marquee" x="${area.x}" y="${area.y}" width="${area.width}" height="${area.height}"/>`);
  }
  if (interaction.kind === "connecting") {
    const rect = layout.rects.get(interaction.fromNode);
    if (rect) parts.push(renderConnectionPreview(portPoint(rect, interaction.fromSide), interaction.pointer, interaction.fromNode));
  }
  if (interaction.kind === "reconnecting") {
    const { edgeId, end } = interaction;
    const edge = diagram.edges.find((candidate) => candidate.id === edgeId);
    const fixedEnd = edge ? (end === "from" ? edge.to : edge.from) : null;
    const rect = fixedEnd ? layout.rects.get(fixedEnd.node) : undefined;
    if (fixedEnd && rect) {
      parts.push(
        renderConnectionPreview(portPoint(rect, fixedEnd.side, fixedEnd.offset), interaction.pointer, fixedEnd.node),
      );
    }
  }
  return parts.join("");
};

const updateToolbar = (): void => {
  for (const swatch of paletteElement.querySelectorAll<HTMLButtonElement>("button")) {
    swatch.classList.toggle("active", swatch.dataset.color === activeColor);
    swatch.disabled = !isReady;
  }
  addNodeButton.disabled = !isReady;
};

const positionTextEditor = (): void => {
  const node = diagram.nodes.find((candidate) => candidate.id === editingNodeId);
  if (!node) return;
  const center = rectCenter(nodeRect(node));
  const size = nodeSize(textEditor.value);
  textEditor.style.left = `${center.x - size.width / 2 - viewBox.x}px`;
  textEditor.style.top = `${center.y - size.height / 2 - viewBox.y}px`;
  textEditor.style.width = `${size.width}px`;
  textEditor.style.height = `${size.height}px`;
};

function render(): void {
  const layout = layoutDiagram(diagram);
  const rendered = renderSvgParts(diagram, {
    isInteractive: true,
    minWidth: viewport.clientWidth,
    minHeight: viewport.clientHeight,
  });
  viewBox = rendered.viewBox;
  canvas.setAttribute("viewBox", formatViewBox(viewBox));
  canvas.setAttribute("width", String(viewBox.width));
  canvas.setAttribute("height", String(viewBox.height));
  canvas.innerHTML = rendered.content + renderOverlay(layout);
  updateToolbar();
  if (editingNodeId) positionTextEditor();
}

const startTextEdit = (nodeId: string): void => {
  const node = diagram.nodes.find((candidate) => candidate.id === nodeId);
  if (!node) return;
  editingNodeId = nodeId;
  textEditor.value = node.text;
  textEditor.classList.toggle("transparent", node.color === "transparent");
  textEditor.style.backgroundColor = node.color === "transparent" ? "" : PALETTE[node.color].fill;
  textEditor.style.borderColor = node.color === "transparent" ? "" : PALETTE[node.color].stroke;
  textEditor.hidden = false;
  render();
  textEditor.focus();
  textEditor.select();
};

const finishTextEdit = (shouldCommit: boolean): void => {
  const nodeId = editingNodeId;
  if (!nodeId) return;
  editingNodeId = null;
  textEditor.hidden = true;
  const node = diagram.nodes.find((candidate) => candidate.id === nodeId);
  if (shouldCommit && node && node.text !== textEditor.value) publish(setNodeText(diagram, nodeId, textEditor.value));
  else render();
  viewport.focus();
};

const isDoubleClick = (event: PointerEvent): boolean => {
  const isDouble =
    event.timeStamp - lastPointerDown.time < DOUBLE_CLICK_MS &&
    Math.hypot(event.clientX - lastPointerDown.x, event.clientY - lastPointerDown.y) < DOUBLE_CLICK_DISTANCE;
  lastPointerDown = isDouble ? { time: 0, x: 0, y: 0 } : { time: event.timeStamp, x: event.clientX, y: event.clientY };
  return isDouble;
};

const edgeIdOf = (target: Element | null): string | null =>
  target?.closest("[data-edge]")?.getAttribute("data-edge") ??
  target?.closest("[data-edge-id]")?.getAttribute("data-edge-id") ??
  null;

const createNodeAt = (center: Point): void => {
  const created = addNode(diagram, center, activeColor);
  if (overlapsOtherNodes(created.diagram, new Set([created.id]))) return;
  selectOnly([created.id], []);
  publish(created.diagram);
  startTextEdit(created.id);
};

const handleDoubleClick = (point: Point, target: Element | null): boolean => {
  if (target?.closest("[data-port-node], [data-edge-end]")) return false;
  const nodeId = target?.closest("[data-node-id]")?.getAttribute("data-node-id");
  if (nodeId) {
    selectOnly([nodeId], []);
    startTextEdit(nodeId);
    return true;
  }
  const edgeId = edgeIdOf(target);
  if (edgeId) {
    const route = layoutDiagram(diagram).routes.get(edgeId);
    if (!route) return true;
    const index = nearestSegmentIndex(route.points, point);
    const orientation = orientationAt(sideOrientation(route.anchors.startSide), index);
    const updated = addEdgeBend(diagram, edgeId, index, orientation === "horizontal" ? point.x : point.y);
    selectOnly([], [edgeId]);
    if (updated) publish(updated);
    else render();
    return true;
  }
  createNodeAt(point);
  return true;
};

const beginPointerInteraction = (event: PointerEvent, next: Interaction): void => {
  interaction = next;
  canvas.setPointerCapture(event.pointerId);
};

const toggle = (set: Set<string>, id: string): Set<string> => {
  const next = new Set(set);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
};

const isMultiSelect = (event: PointerEvent): boolean => event.shiftKey || event.metaKey || event.ctrlKey;

const handlePointerDown = (event: PointerEvent): void => {
  if (event.button !== 0 || !isReady) return;
  if (editingNodeId) finishTextEdit(true);
  const point = toDiagramPoint(event);
  const target = event.target instanceof Element ? event.target : null;
  if (isDoubleClick(event) && handleDoubleClick(point, target)) {
    event.preventDefault();
    return;
  }

  const port = target?.closest("[data-port-node]");
  const portSide = port?.getAttribute("data-port-side");
  const portNode = port?.getAttribute("data-port-node");
  if (portNode && isSide(portSide)) {
    beginPointerInteraction(event, { kind: "connecting", fromNode: portNode, fromSide: portSide, pointer: point });
    render();
    return;
  }

  const segmentHandle = target?.closest("[data-segment-index]");
  const handleEdge = segmentHandle?.getAttribute("data-edge");
  const handleOrientation = segmentHandle?.getAttribute("data-orientation");
  if (segmentHandle && handleEdge && (handleOrientation === "horizontal" || handleOrientation === "vertical")) {
    beginPointerInteraction(event, {
      kind: "movingSegment",
      base: diagram,
      edgeId: handleEdge,
      index: Number(segmentHandle.getAttribute("data-segment-index")),
      orientation: handleOrientation,
    });
    return;
  }

  const endHandle = target?.closest("[data-edge-end]");
  const endEdge = endHandle?.getAttribute("data-edge");
  const endName = endHandle?.getAttribute("data-edge-end");
  if (endEdge && (endName === "from" || endName === "to")) {
    beginPointerInteraction(event, { kind: "reconnecting", base: diagram, edgeId: endEdge, end: endName, pointer: point });
    render();
    return;
  }

  const nodeId = target?.closest("[data-node-id]")?.getAttribute("data-node-id");
  const edgeId = target?.closest("[data-edge-id]")?.getAttribute("data-edge-id");
  if (nodeId) {
    if (isMultiSelect(event)) selectedNodes = toggle(selectedNodes, nodeId);
    else if (!selectedNodes.has(nodeId)) selectOnly([nodeId], []);
    const node = diagram.nodes.find((candidate) => candidate.id === nodeId);
    if (node && selectedNodes.size === 1) activeColor = node.color;
    if (selectedNodes.has(nodeId)) {
      beginPointerInteraction(event, { kind: "movingNodes", origin: point, base: diagram, ids: new Set(selectedNodes) });
    }
  } else if (edgeId) {
    if (isMultiSelect(event)) selectedEdges = toggle(selectedEdges, edgeId);
    else selectOnly([], [edgeId]);
  } else {
    if (!isMultiSelect(event)) selectOnly([], []);
    beginPointerInteraction(event, {
      kind: "selecting",
      origin: point,
      pointer: point,
      baseNodes: new Set(selectedNodes),
      baseEdges: new Set(selectedEdges),
    });
  }
  render();
};

const handlePointerMove = (event: PointerEvent): void => {
  const point = toDiagramPoint(event);
  switch (interaction.kind) {
    case "idle": {
      const hovered = nodeAt(diagram, point, HOVER_MARGIN)?.id ?? null;
      if (hovered !== hoveredNode) {
        hoveredNode = hovered;
        render();
      }
      return;
    }
    case "movingNodes": {
      const candidate = moveNodes(interaction.base, interaction.ids, point.x - interaction.origin.x, point.y - interaction.origin.y);
      if (candidate !== diagram && !overlapsOtherNodes(candidate, interaction.ids)) {
        diagram = candidate;
        render();
      }
      return;
    }
    case "movingSegment": {
      const value = interaction.orientation === "horizontal" ? point.y : point.x;
      const moved = moveEdgeSegment(interaction.base, interaction.edgeId, interaction.index, value);
      if (moved) {
        diagram = moved;
        render();
      }
      return;
    }
    case "connecting":
    case "reconnecting":
      interaction = { ...interaction, pointer: point };
      render();
      return;
    case "selecting": {
      interaction = { ...interaction, pointer: point };
      const area = rectFromPoints(interaction.origin, point);
      selectOnly(
        [...interaction.baseNodes, ...nodesInRect(diagram, area)],
        [...interaction.baseEdges, ...edgesInRect(diagram, area)],
      );
      render();
      return;
    }
  }
};

const finishConnection = (fromNode: string, fromSide: Side, point: Point): void => {
  const target = nodeAt(diagram, point);
  if (!target) return;
  const created = addEdge(
    diagram,
    { node: fromNode, side: fromSide, offset: 0 },
    { node: target.id, ...anchorAt(nodeRect(target), point) },
  );
  if (!created) return;
  selectOnly([], [created.id]);
  publish(created.diagram);
};

const finishReconnection = (edgeId: string, end: EdgeEndName, point: Point): void => {
  const target = nodeAt(diagram, point);
  if (!target) return;
  const updated = reconnectEdge(diagram, edgeId, end, { node: target.id, ...anchorAt(nodeRect(target), point) });
  if (updated) publish(updated);
};

const handlePointerUp = (event: PointerEvent): void => {
  const finished = interaction;
  interaction = IDLE;
  if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
  const point = toDiagramPoint(event);
  switch (finished.kind) {
    case "movingNodes":
    case "movingSegment":
      if (diagram !== finished.base) {
        publish(diagram);
        return;
      }
      break;
    case "connecting":
      finishConnection(finished.fromNode, finished.fromSide, point);
      break;
    case "reconnecting":
      finishReconnection(finished.edgeId, finished.end, point);
      break;
    case "selecting":
      break;
    case "idle":
      return;
  }
  render();
};

const handlePointerCancel = (): void => {
  if (interaction.kind === "movingNodes" || interaction.kind === "movingSegment") diagram = interaction.base;
  if (interaction.kind === "selecting") selectOnly([...interaction.baseNodes], [...interaction.baseEdges]);
  interaction = IDLE;
  render();
};

const nudgeSelection = (dx: number, dy: number): void => {
  const moved = moveNodes(diagram, selectedNodes, dx, dy);
  if (moved !== diagram && !overlapsOtherNodes(moved, selectedNodes)) publish(moved);
};

const deleteSelection = (): void => {
  if (selectedNodes.size === 0 && selectedEdges.size === 0) return;
  publish(deleteItems(diagram, selectedNodes, selectedEdges));
};

const ARROW_DIRECTIONS: Readonly<Record<string, Point>> = {
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
};

const handleKeyDown = (event: KeyboardEvent): void => {
  if (!isReady || editingNodeId || event.target === textEditor) return;
  const arrow = ARROW_DIRECTIONS[event.key];
  if (arrow && selectedNodes.size > 0) {
    const step = event.shiftKey ? LARGE_STEP : GRID;
    nudgeSelection(arrow.x * step, arrow.y * step);
    event.preventDefault();
    return;
  }
  switch (event.key) {
    case "Delete":
    case "Backspace":
      if (selectedNodes.size === 0 && selectedEdges.size === 0) return;
      deleteSelection();
      event.preventDefault();
      return;
    case "Escape":
      selectOnly([], []);
      render();
      return;
    case "Enter":
    case "F2": {
      const [onlyNode] = selectedNodes;
      if (selectedNodes.size === 1 && onlyNode) {
        startTextEdit(onlyNode);
        event.preventDefault();
      }
      return;
    }
    case "a":
      if (event.metaKey || event.ctrlKey) {
        selectOnly(
          diagram.nodes.map((node) => node.id),
          diagram.edges.map((edge) => edge.id),
        );
        render();
        event.preventDefault();
      }
      return;
  }
};

const handleTextEditorKeyDown = (event: KeyboardEvent): void => {
  event.stopPropagation();
  if (event.key === "Escape") {
    event.preventDefault();
    finishTextEdit(false);
  } else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
    event.preventDefault();
    finishTextEdit(true);
  }
};

const showError = (message: string): void => {
  isReady = false;
  errorBanner.textContent = message;
  errorBanner.hidden = false;
  diagram = emptyDiagram();
  selectOnly([], []);
  render();
};

const handleHostMessage = (event: MessageEvent): void => {
  const message: unknown = event.data;
  if (!isHostMessage(message)) return;
  if (message.type === "error") {
    showError(message.message);
    return;
  }
  const result = toDiagram(message.diagram);
  if (!result.ok) {
    showError(result.error);
    return;
  }
  errorBanner.hidden = true;
  isReady = true;
  if (interaction.kind !== "idle") return;
  if (JSON.stringify(result.diagram) !== JSON.stringify(diagram)) {
    diagram = result.diagram;
    pruneSelection();
    if (editingNodeId && !diagram.nodes.some((node) => node.id === editingNodeId)) finishTextEdit(false);
  }
  render();
};

const buildPalette = (): void => {
  for (const token of COLOR_TOKENS) {
    const swatch = document.createElement("button");
    swatch.className = "swatch";
    swatch.title = token;
    swatch.dataset.color = token;
    swatch.classList.toggle("swatch-transparent", token === "transparent");
    swatch.style.backgroundColor = PALETTE[token].swatch;
    paletteElement.append(swatch);
  }
  paletteElement.addEventListener("click", (event) => {
    const color = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>("button")?.dataset.color;
    if (!isColorToken(color)) return;
    activeColor = color;
    if (selectedNodes.size > 0) publish(setNodeColor(diagram, selectedNodes, color));
    else render();
  });
};

const addNodeFromToolbar = (): void => {
  const spot = findFreeSpot(diagram);
  const size = nodeSize("");
  createNodeAt({ x: spot.x + size.width / 2, y: spot.y + size.height / 2 });
};

buildPalette();
addNodeButton.addEventListener("click", addNodeFromToolbar);
canvas.addEventListener("pointerdown", handlePointerDown);
canvas.addEventListener("pointermove", handlePointerMove);
canvas.addEventListener("pointerup", handlePointerUp);
canvas.addEventListener("pointercancel", handlePointerCancel);
canvas.addEventListener("pointerleave", () => {
  if (interaction.kind === "idle" && hoveredNode) {
    hoveredNode = null;
    render();
  }
});
textEditor.addEventListener("input", positionTextEditor);
textEditor.addEventListener("keydown", handleTextEditorKeyDown);
textEditor.addEventListener("blur", () => finishTextEdit(true));
document.addEventListener("keydown", handleKeyDown);
window.addEventListener("message", handleHostMessage);
window.addEventListener("resize", render);
render();
vscodeApi.postMessage({ type: "ready" });
