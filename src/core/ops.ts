import {
  MANUAL_MIN_STUB,
  edgeAnchors,
  fullCoordinates,
  isParityValid,
  isRouteValid,
  layoutDiagram,
  manualRoute,
  nodeRect,
  nodeRects,
  nodeSize,
  normalizeCoordinates,
  orientationAt,
  pointsFromCoordinates,
  rectContains,
  rectsOverlap,
  sideOrientation,
  type EdgeAnchors,
  type Point,
  type Rect,
} from "./geometry.ts";
import {
  GRID,
  nextId,
  sanitizeText,
  snapToGrid,
  type ColorToken,
  type Diagram,
  type DiagramEdge,
  type DiagramNode,
  type EdgeEnd,
} from "./model.ts";

export interface Created {
  readonly diagram: Diagram;
  readonly id: string;
}

export type EdgeEndName = "from" | "to";

const FREE_SPOT_START = 4 * GRID;
const FREE_SPOT_STEP_X = 14 * GRID;
const FREE_SPOT_STEP_Y = 8 * GRID;
const FREE_SPOT_COLUMNS = 6;
const BEND_OFFSET = 2 * GRID;

export const nodeAt = (diagram: Diagram, point: Point, margin = 0): DiagramNode | undefined =>
  diagram.nodes.findLast((node) => rectContains(nodeRect(node), point, margin));

export const nodesInRect = (diagram: Diagram, area: Rect): string[] =>
  diagram.nodes.filter((node) => rectsOverlap(nodeRect(node), area)).map((node) => node.id);

const segmentTouchesRect = (a: Point, b: Point, area: Rect): boolean =>
  Math.min(a.x, b.x) <= area.x + area.width &&
  Math.max(a.x, b.x) >= area.x &&
  Math.min(a.y, b.y) <= area.y + area.height &&
  Math.max(a.y, b.y) >= area.y;

export const edgesInRect = (diagram: Diagram, area: Rect): string[] => {
  const { routes } = layoutDiagram(diagram);
  return diagram.edges
    .filter((edge) => {
      const points = routes.get(edge.id)?.points ?? [];
      return points.slice(1).some((point, index) => segmentTouchesRect(points[index]!, point, area));
    })
    .map((edge) => edge.id);
};

export const overlapsOtherNodes = (diagram: Diagram, ids: ReadonlySet<string>): boolean => {
  const moved = diagram.nodes.filter((node) => ids.has(node.id)).map(nodeRect);
  const others = diagram.nodes.filter((node) => !ids.has(node.id)).map(nodeRect);
  return moved.some((rect) => others.some((other) => rectsOverlap(rect, other)));
};

const isFree = (diagram: Diagram, rect: Rect): boolean =>
  diagram.nodes.every((node) => !rectsOverlap(rect, nodeRect(node)));

export const findFreeSpot = (diagram: Diagram): Point => {
  const size = nodeSize("");
  for (let row = 0; ; row++) {
    for (let column = 0; column < FREE_SPOT_COLUMNS; column++) {
      const spot = { x: FREE_SPOT_START + column * FREE_SPOT_STEP_X, y: FREE_SPOT_START + row * FREE_SPOT_STEP_Y };
      if (isFree(diagram, { ...spot, ...size })) return spot;
    }
  }
};

export const addNode = (diagram: Diagram, center: Point, color: ColorToken): Created => {
  const id = nextId("n", diagram.nodes);
  const size = nodeSize("");
  const node: DiagramNode = {
    id,
    x: Math.max(0, snapToGrid(center.x - size.width / 2)),
    y: Math.max(0, snapToGrid(center.y - size.height / 2)),
    text: "",
    color,
  };
  return { diagram: { ...diagram, nodes: [...diagram.nodes, node] }, id };
};

const isEdgeStillValid = (diagram: Diagram, edge: DiagramEdge): boolean => {
  if (!edge.segments) return true;
  const anchors = edgeAnchors(nodeRects(diagram), edge);
  return anchors !== null && manualRoute(anchors, edge.segments) !== null;
};

const dropInvalidManualRoutes = (diagram: Diagram, touchedNodeIds: ReadonlySet<string>): Diagram => ({
  ...diagram,
  edges: diagram.edges.map((edge) =>
    (touchedNodeIds.has(edge.from.node) || touchedNodeIds.has(edge.to.node)) && !isEdgeStillValid(diagram, edge)
      ? { ...edge, segments: null }
      : edge,
  ),
});

const translateSegments = (edge: DiagramEdge, dx: number, dy: number): DiagramEdge => {
  if (!edge.segments) return edge;
  const firstOrientation = sideOrientation(edge.from.side);
  return {
    ...edge,
    segments: edge.segments.map((value, index) =>
      orientationAt(firstOrientation, index + 1) === "horizontal" ? value + dy : value + dx,
    ),
  };
};

export const moveNodes = (diagram: Diagram, ids: ReadonlySet<string>, dx: number, dy: number): Diagram => {
  const moving = diagram.nodes.filter((node) => ids.has(node.id));
  if (moving.length === 0) return diagram;
  const safeDx = Math.max(snapToGrid(dx), -Math.min(...moving.map((node) => node.x)));
  const safeDy = Math.max(snapToGrid(dy), -Math.min(...moving.map((node) => node.y)));
  if (safeDx === 0 && safeDy === 0) return diagram;
  const moved: Diagram = {
    ...diagram,
    nodes: diagram.nodes.map((node) => (ids.has(node.id) ? { ...node, x: node.x + safeDx, y: node.y + safeDy } : node)),
    edges: diagram.edges.map((edge) =>
      ids.has(edge.from.node) && ids.has(edge.to.node) ? translateSegments(edge, safeDx, safeDy) : edge,
    ),
  };
  return dropInvalidManualRoutes(moved, ids);
};

export const setNodeText = (diagram: Diagram, id: string, text: string): Diagram => {
  const cleanText = sanitizeText(text);
  const updated: Diagram = {
    ...diagram,
    nodes: diagram.nodes.map((node) => {
      if (node.id !== id || node.text === cleanText) return node;
      const oldSize = nodeSize(node.text);
      const newSize = nodeSize(cleanText);
      return {
        ...node,
        text: cleanText,
        x: Math.max(0, node.x + (oldSize.width - newSize.width) / 2),
        y: Math.max(0, node.y + (oldSize.height - newSize.height) / 2),
      };
    }),
  };
  return dropInvalidManualRoutes(updated, new Set([id]));
};

export const setNodeColor = (diagram: Diagram, ids: ReadonlySet<string>, color: ColorToken): Diagram => ({
  ...diagram,
  nodes: diagram.nodes.map((node) => (ids.has(node.id) ? { ...node, color } : node)),
});

const sameEnd = (a: EdgeEnd, b: EdgeEnd): boolean => a.node === b.node && a.side === b.side && a.offset === b.offset;

export const addEdge = (diagram: Diagram, from: EdgeEnd, to: EdgeEnd): Created | null => {
  if (from.node === to.node) return null;
  if (diagram.edges.some((edge) => sameEnd(edge.from, from) && sameEnd(edge.to, to))) return null;
  const id = nextId("e", diagram.edges);
  return { diagram: { ...diagram, edges: [...diagram.edges, { id, from, to, segments: null }] }, id };
};

export const reconnectEdge = (diagram: Diagram, id: string, endName: EdgeEndName, end: EdgeEnd): Diagram | null => {
  const edge = diagram.edges.find((candidate) => candidate.id === id);
  if (!edge) return null;
  const otherEnd = endName === "from" ? edge.to : edge.from;
  if (otherEnd.node === end.node) return null;
  const previousEnd = endName === "from" ? edge.from : edge.to;
  if (sameEnd(previousEnd, end)) return null;
  const moved: DiagramEdge = endName === "from" ? { ...edge, from: end } : { ...edge, to: end };
  const isSameSide = previousEnd.node === end.node && previousEnd.side === end.side;
  const updated = isSameSide && isEdgeStillValid(diagram, moved) ? moved : { ...moved, segments: null };
  return { ...diagram, edges: diagram.edges.map((candidate) => (candidate.id === id ? updated : candidate)) };
};

const currentCoordinates = (diagram: Diagram, id: string): { anchors: EdgeAnchors; coordinates: number[] } | null => {
  const route = layoutDiagram(diagram).routes.get(id);
  return route ? { anchors: route.anchors, coordinates: [...route.coordinates] } : null;
};

const withManualCoordinates = (
  diagram: Diagram,
  id: string,
  anchors: EdgeAnchors,
  coordinates: readonly number[],
): Diagram | null => {
  const normalized = normalizeCoordinates(coordinates);
  const middle = normalized.slice(1, -1);
  if (!isParityValid(anchors, middle.length)) return null;
  const points = pointsFromCoordinates(anchors, fullCoordinates(anchors, middle));
  if (!isRouteValid(anchors, points, MANUAL_MIN_STUB)) return null;
  return {
    ...diagram,
    edges: diagram.edges.map((edge) => (edge.id === id ? { ...edge, segments: middle } : edge)),
  };
};

export const isMovableSegment = (coordinateCount: number, index: number): boolean =>
  index >= 1 && index <= coordinateCount - 2;

export const moveEdgeSegment = (diagram: Diagram, id: string, index: number, value: number): Diagram | null => {
  const current = currentCoordinates(diagram, id);
  if (!current || !isMovableSegment(current.coordinates.length, index)) return null;
  const coordinates = [...current.coordinates];
  coordinates[index] = snapToGrid(value);
  return withManualCoordinates(diagram, id, current.anchors, coordinates);
};

export const addEdgeBend = (diagram: Diagram, id: string, segmentIndex: number, along: number): Diagram | null => {
  const current = currentCoordinates(diagram, id);
  if (!current) return null;
  const { coordinates } = current;
  const lastIndex = coordinates.length - 1;
  if (segmentIndex < 0 || segmentIndex > lastIndex) return null;
  const position = snapToGrid(along);
  const value = coordinates[segmentIndex]!;
  const next =
    segmentIndex === lastIndex
      ? [...coordinates.slice(0, lastIndex), value + BEND_OFFSET, position, value]
      : [
          ...coordinates.slice(0, segmentIndex + 1),
          position,
          value + BEND_OFFSET,
          ...coordinates.slice(segmentIndex + 1),
        ];
  return withManualCoordinates(diagram, id, current.anchors, next);
};

export const deleteItems = (diagram: Diagram, nodeIds: ReadonlySet<string>, edgeIds: ReadonlySet<string>): Diagram => ({
  ...diagram,
  nodes: diagram.nodes.filter((node) => !nodeIds.has(node.id)),
  edges: diagram.edges.filter(
    (edge) => !edgeIds.has(edge.id) && !nodeIds.has(edge.from.node) && !nodeIds.has(edge.to.node),
  ),
});
