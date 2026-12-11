import type { Point } from "./geometry.ts";

export const JUMP_RADIUS = 5;

export interface EdgePolyline {
  readonly id: string;
  readonly points: readonly Point[];
}

interface VerticalSegment {
  readonly edgeIndex: number;
  readonly x: number;
  readonly minY: number;
  readonly maxY: number;
}

const formatNumber = (value: number): string => String(Math.round(value * 100) / 100);

const collectVerticalSegments = (edges: readonly EdgePolyline[]): VerticalSegment[] =>
  edges.flatMap((edge, edgeIndex) =>
    edge.points.slice(0, -1).flatMap((a, index) => {
      const b = edge.points[index + 1]!;
      if (a.x !== b.x || a.y === b.y) return [];
      return [{ edgeIndex, x: a.x, minY: Math.min(a.y, b.y), maxY: Math.max(a.y, b.y) }];
    }),
  );

const jumpPositions = (
  a: Point,
  b: Point,
  edgeIndex: number,
  verticals: readonly VerticalSegment[],
): number[] => {
  const direction = Math.sign(b.x - a.x);
  const minX = Math.min(a.x, b.x) + JUMP_RADIUS;
  const maxX = Math.max(a.x, b.x) - JUMP_RADIUS;
  const crossings = verticals
    .filter(
      (vertical) =>
        vertical.edgeIndex !== edgeIndex &&
        vertical.x > minX &&
        vertical.x < maxX &&
        a.y > vertical.minY + JUMP_RADIUS &&
        a.y < vertical.maxY - JUMP_RADIUS,
    )
    .map((vertical) => vertical.x)
    .sort((left, right) => (left - right) * direction);
  const accepted: number[] = [];
  for (const x of crossings) {
    const previous = accepted.at(-1);
    if (previous === undefined || Math.abs(x - previous) >= 2 * JUMP_RADIUS) accepted.push(x);
  }
  return accepted;
};

const pathForEdge = (edge: EdgePolyline, edgeIndex: number, verticals: readonly VerticalSegment[]): string => {
  const [first, ...rest] = edge.points;
  if (!first) return "";
  const commands = [`M${formatNumber(first.x)} ${formatNumber(first.y)}`];
  let previous = first;
  for (const point of rest) {
    if (previous.y === point.y && previous.x !== point.x) {
      const direction = Math.sign(point.x - previous.x);
      const sweep = direction > 0 ? 1 : 0;
      for (const x of jumpPositions(previous, point, edgeIndex, verticals)) {
        const y = formatNumber(point.y);
        commands.push(`L${formatNumber(x - direction * JUMP_RADIUS)} ${y}`);
        commands.push(`A${JUMP_RADIUS} ${JUMP_RADIUS} 0 0 ${sweep} ${formatNumber(x + direction * JUMP_RADIUS)} ${y}`);
      }
    }
    commands.push(`L${formatNumber(point.x)} ${formatNumber(point.y)}`);
    previous = point;
  }
  return commands.join(" ");
};

export const buildEdgePaths = (edges: readonly EdgePolyline[]): Map<string, string> => {
  const verticals = collectVerticalSegments(edges);
  return new Map(edges.map((edge, edgeIndex) => [edge.id, pathForEdge(edge, edgeIndex, verticals)]));
};

export const polylinePath = (points: readonly Point[]): string =>
  points.map((point, index) => `${index === 0 ? "M" : "L"}${formatNumber(point.x)} ${formatNumber(point.y)}`).join(" ");
