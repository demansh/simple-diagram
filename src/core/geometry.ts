import {
  CHAR_WIDTH,
  GRID,
  LINE_HEIGHT,
  MIN_NODE_HEIGHT,
  MIN_NODE_WIDTH,
  NODE_PADDING_X,
  NODE_PADDING_Y,
  snapToGrid,
  type Diagram,
  type DiagramEdge,
  type DiagramNode,
  type Side,
} from "./model.ts";

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

export interface Rect extends Point, Size {}

export type Orientation = "horizontal" | "vertical";

export interface EdgeAnchors {
  readonly start: Point;
  readonly end: Point;
  readonly startSide: Side;
  readonly endSide: Side;
  readonly startRect: Rect;
  readonly endRect: Rect;
}

export interface EdgeRoute {
  readonly anchors: EdgeAnchors;
  readonly coordinates: readonly number[];
  readonly points: readonly Point[];
  readonly isManual: boolean;
}

export interface DiagramLayout {
  readonly rects: ReadonlyMap<string, Rect>;
  readonly routes: ReadonlyMap<string, EdgeRoute>;
}

export const STUB_LENGTH = 2 * GRID;
export const ANCHOR_CORNER_MARGIN = GRID;
export const ANCHOR_CENTER_SNAP = GRID;
export const MANUAL_MIN_STUB = GRID;
export const BEND_PENALTY = 40;
export const CROSSING_PENALTY = 1000;
export const INVALID_PENALTY = 100_000;

const ceilTo = (value: number, step: number): number => Math.ceil(value / step) * step;

export const textLines = (text: string): string[] => text.split("\n");

export const nodeSize = (text: string): Size => {
  const lines = textLines(text);
  const longestLine = lines.reduce((max, line) => Math.max(max, [...line].length), 0);
  return {
    width: Math.max(MIN_NODE_WIDTH, ceilTo(longestLine * CHAR_WIDTH + 2 * NODE_PADDING_X, 2 * GRID)),
    height: Math.max(MIN_NODE_HEIGHT, ceilTo(lines.length * LINE_HEIGHT + 2 * NODE_PADDING_Y, 2 * GRID)),
  };
};

export const nodeRect = (node: DiagramNode): Rect => ({ x: node.x, y: node.y, ...nodeSize(node.text) });

export const rectCenter = (rect: Rect): Point => ({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 });

export const rectsOverlap = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

export const rectContains = (rect: Rect, point: Point, margin = 0): boolean =>
  point.x >= rect.x - margin &&
  point.x <= rect.x + rect.width + margin &&
  point.y >= rect.y - margin &&
  point.y <= rect.y + rect.height + margin;

export const rectFromPoints = (a: Point, b: Point): Rect => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  width: Math.abs(a.x - b.x),
  height: Math.abs(a.y - b.y),
});

export const unionRects = (rects: readonly Rect[]): Rect | null => {
  if (rects.length === 0) return null;
  const minX = Math.min(...rects.map((rect) => rect.x));
  const minY = Math.min(...rects.map((rect) => rect.y));
  const maxX = Math.max(...rects.map((rect) => rect.x + rect.width));
  const maxY = Math.max(...rects.map((rect) => rect.y + rect.height));
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
};

const isAlongX = (side: Side): boolean => side === "top" || side === "bottom";

export const clampOffset = (rect: Rect, side: Side, offset: number): number => {
  const limit = Math.max(0, (isAlongX(side) ? rect.width : rect.height) / 2 - ANCHOR_CORNER_MARGIN);
  return Math.min(limit, Math.max(-limit, offset));
};

export const portPoint = (rect: Rect, side: Side, offset = 0): Point => {
  const center = rectCenter(rect);
  const shift = clampOffset(rect, side, offset);
  switch (side) {
    case "top":
      return { x: center.x + shift, y: rect.y };
    case "bottom":
      return { x: center.x + shift, y: rect.y + rect.height };
    case "left":
      return { x: rect.x, y: center.y + shift };
    case "right":
      return { x: rect.x + rect.width, y: center.y + shift };
  }
};

export const sideDirection = (side: Side): Point => {
  switch (side) {
    case "top":
      return { x: 0, y: -1 };
    case "bottom":
      return { x: 0, y: 1 };
    case "left":
      return { x: -1, y: 0 };
    case "right":
      return { x: 1, y: 0 };
  }
};

export const sideOrientation = (side: Side): Orientation =>
  side === "left" || side === "right" ? "horizontal" : "vertical";

export const nearestSide = (rect: Rect, point: Point): Side => {
  const center = rectCenter(rect);
  const normalizedX = (point.x - center.x) / (rect.width / 2);
  const normalizedY = (point.y - center.y) / (rect.height / 2);
  if (Math.abs(normalizedX) > Math.abs(normalizedY)) return normalizedX > 0 ? "right" : "left";
  return normalizedY > 0 ? "bottom" : "top";
};

export const anchorAt = (rect: Rect, point: Point): { readonly side: Side; readonly offset: number } => {
  const side = nearestSide(rect, point);
  const center = rectCenter(rect);
  const along = isAlongX(side) ? point.x - center.x : point.y - center.y;
  const snapped = Math.abs(along) <= ANCHOR_CENTER_SNAP ? 0 : snapToGrid(along);
  return { side, offset: clampOffset(rect, side, snapped) };
};

const flip = (orientation: Orientation): Orientation => (orientation === "horizontal" ? "vertical" : "horizontal");

export const orientationAt = (firstOrientation: Orientation, index: number): Orientation =>
  index % 2 === 0 ? firstOrientation : flip(firstOrientation);

const fixedCoordinate = (point: Point, orientation: Orientation): number =>
  orientation === "horizontal" ? point.y : point.x;

export const isParityValid = (anchors: EdgeAnchors, middleCount: number): boolean =>
  middleCount >= 0 &&
  (middleCount % 2 === 1) === (sideOrientation(anchors.startSide) === sideOrientation(anchors.endSide));

export const fullCoordinates = (anchors: EdgeAnchors, middle: readonly number[]): number[] => [
  fixedCoordinate(anchors.start, sideOrientation(anchors.startSide)),
  ...middle,
  fixedCoordinate(anchors.end, sideOrientation(anchors.endSide)),
];

export const pointsFromCoordinates = (anchors: EdgeAnchors, coordinates: readonly number[]): Point[] => {
  const firstOrientation = sideOrientation(anchors.startSide);
  const points: Point[] = [anchors.start];
  for (let index = 0; index < coordinates.length - 1; index++) {
    const current = coordinates[index]!;
    const next = coordinates[index + 1]!;
    const isHorizontal = orientationAt(firstOrientation, index) === "horizontal";
    points.push(isHorizontal ? { x: next, y: current } : { x: current, y: next });
  }
  points.push(anchors.end);
  return points;
};

const dot = (a: Point, b: Point): number => a.x * b.x + a.y * b.y;
const subtract = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });

export const isRouteValid = (anchors: EdgeAnchors, points: readonly Point[], minStub: number): boolean => {
  if (points.length < 3) return false;
  const leaving = dot(subtract(points[1]!, points[0]!), sideDirection(anchors.startSide));
  const arriving = dot(subtract(points[points.length - 2]!, points[points.length - 1]!), sideDirection(anchors.endSide));
  return leaving >= minStub && arriving >= minStub;
};

export const simplifyPoints = (points: readonly Point[]): Point[] => {
  const deduplicated = points.filter(
    (point, index) => index === 0 || point.x !== points[index - 1]!.x || point.y !== points[index - 1]!.y,
  );
  return deduplicated.filter((point, index) => {
    if (index === 0 || index === deduplicated.length - 1) return true;
    const previous = deduplicated[index - 1]!;
    const next = deduplicated[index + 1]!;
    const isCollinearX = previous.x === point.x && point.x === next.x;
    const isCollinearY = previous.y === point.y && point.y === next.y;
    return !isCollinearX && !isCollinearY;
  });
};

const segmentCrossesRect = (a: Point, b: Point, rect: Rect): boolean => {
  const minX = Math.min(a.x, b.x);
  const maxX = Math.max(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxY = Math.max(a.y, b.y);
  return minX < rect.x + rect.width - 1 && maxX > rect.x + 1 && minY < rect.y + rect.height - 1 && maxY > rect.y + 1;
};

export const routeScore = (points: readonly Point[], obstacles: readonly Rect[]): number => {
  const simplified = simplifyPoints(points);
  let length = 0;
  let crossings = 0;
  for (let index = 0; index < simplified.length - 1; index++) {
    const a = simplified[index]!;
    const b = simplified[index + 1]!;
    length += Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
    crossings += obstacles.filter((rect) => segmentCrossesRect(a, b, rect)).length;
  }
  return length + BEND_PENALTY * Math.max(0, simplified.length - 2) + CROSSING_PENALTY * crossings;
};

const uniqueValues = (values: readonly number[]): number[] => [...new Set(values.map(snapToGrid))];

function* cartesian(choices: readonly (readonly number[])[]): Generator<number[]> {
  if (choices.length === 0) {
    yield [];
    return;
  }
  const [first, ...rest] = choices;
  for (const value of first!) {
    for (const tail of cartesian(rest)) yield [value, ...tail];
  }
}

export const autoRouteCoordinates = (anchors: EdgeAnchors, obstacles: readonly Rect[]): number[] => {
  const firstOrientation = sideOrientation(anchors.startSide);
  const startDirection = sideDirection(anchors.startSide);
  const endDirection = sideDirection(anchors.endSide);
  const stubStart = { x: anchors.start.x + startDirection.x * STUB_LENGTH, y: anchors.start.y + startDirection.y * STUB_LENGTH };
  const stubEnd = { x: anchors.end.x + endDirection.x * STUB_LENGTH, y: anchors.end.y + endDirection.y * STUB_LENGTH };
  const bounds = unionRects([anchors.startRect, anchors.endRect])!;
  const xChoices = uniqueValues([
    (stubStart.x + stubEnd.x) / 2,
    stubStart.x,
    stubEnd.x,
    bounds.x - STUB_LENGTH,
    bounds.x + bounds.width + STUB_LENGTH,
  ]);
  const yChoices = uniqueValues([
    (stubStart.y + stubEnd.y) / 2,
    stubStart.y,
    stubEnd.y,
    bounds.y - STUB_LENGTH,
    bounds.y + bounds.height + STUB_LENGTH,
  ]);
  const middleCounts = sideOrientation(anchors.startSide) === sideOrientation(anchors.endSide) ? [1, 3] : [0, 2];

  let best: { readonly score: number; readonly coordinates: number[] } | null = null;
  for (const middleCount of middleCounts) {
    const choices = Array.from({ length: middleCount }, (_, index) =>
      orientationAt(firstOrientation, index + 1) === "horizontal" ? yChoices : xChoices,
    );
    for (const middle of cartesian(choices)) {
      const coordinates = fullCoordinates(anchors, middle);
      const points = pointsFromCoordinates(anchors, coordinates);
      const penalty = isRouteValid(anchors, points, STUB_LENGTH) ? 0 : INVALID_PENALTY;
      const score = routeScore(points, obstacles) + penalty;
      if (best === null || score < best.score) best = { score, coordinates };
    }
    if (best !== null && best.score < CROSSING_PENALTY) break;
  }
  return best!.coordinates;
};

export const normalizeCoordinates = (coordinates: readonly number[]): number[] => {
  const result = [...coordinates];
  let isChanged = true;
  while (isChanged) {
    isChanged = false;
    for (let index = 1; index < result.length - 1; index++) {
      if (result[index - 1] !== result[index + 1]) continue;
      if (index + 1 < result.length - 1) {
        result.splice(index, 2);
      } else if (index - 1 > 0) {
        result.splice(index - 1, 2);
      } else {
        continue;
      }
      isChanged = true;
      break;
    }
  }
  return result;
};

export const edgeAnchors = (rects: ReadonlyMap<string, Rect>, edge: DiagramEdge): EdgeAnchors | null => {
  const startRect = rects.get(edge.from.node);
  const endRect = rects.get(edge.to.node);
  if (!startRect || !endRect) return null;
  return {
    start: portPoint(startRect, edge.from.side, edge.from.offset),
    end: portPoint(endRect, edge.to.side, edge.to.offset),
    startSide: edge.from.side,
    endSide: edge.to.side,
    startRect,
    endRect,
  };
};

export const manualRoute = (anchors: EdgeAnchors, middle: readonly number[]): EdgeRoute | null => {
  if (!isParityValid(anchors, middle.length)) return null;
  const coordinates = fullCoordinates(anchors, middle);
  const points = pointsFromCoordinates(anchors, coordinates);
  return isRouteValid(anchors, points, MANUAL_MIN_STUB) ? { anchors, coordinates, points, isManual: true } : null;
};

export const resolveRoute = (
  rects: ReadonlyMap<string, Rect>,
  edge: DiagramEdge,
  obstacles: readonly Rect[],
): EdgeRoute | null => {
  const anchors = edgeAnchors(rects, edge);
  if (!anchors) return null;
  const manual = edge.segments ? manualRoute(anchors, edge.segments) : null;
  if (manual) return manual;
  const coordinates = autoRouteCoordinates(anchors, obstacles);
  return { anchors, coordinates, points: pointsFromCoordinates(anchors, coordinates), isManual: false };
};

export const nodeRects = (diagram: Diagram): Map<string, Rect> =>
  new Map(diagram.nodes.map((node) => [node.id, nodeRect(node)]));

export const layoutDiagram = (diagram: Diagram): DiagramLayout => {
  const rects = nodeRects(diagram);
  const obstacles = [...rects.values()];
  const routes = new Map<string, EdgeRoute>();
  for (const edge of diagram.edges) {
    const route = resolveRoute(rects, edge, obstacles);
    if (route) routes.set(edge.id, route);
  }
  return { rects, routes };
};

export const segmentEndpoints = (points: readonly Point[], index: number): readonly [Point, Point] => [
  points[index]!,
  points[index + 1]!,
];

export const segmentLength = (points: readonly Point[], index: number): number => {
  const [a, b] = segmentEndpoints(points, index);
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
};

export const nearestSegmentIndex = (points: readonly Point[], point: Point): number => {
  let bestIndex = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let index = 0; index < points.length - 1; index++) {
    const [a, b] = segmentEndpoints(points, index);
    const clampedX = Math.min(Math.max(point.x, Math.min(a.x, b.x)), Math.max(a.x, b.x));
    const clampedY = Math.min(Math.max(point.y, Math.min(a.y, b.y)), Math.max(a.y, b.y));
    const distance = Math.hypot(point.x - clampedX, point.y - clampedY);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestIndex = index;
    }
  }
  return bestIndex;
};
