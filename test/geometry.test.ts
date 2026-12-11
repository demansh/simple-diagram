import { describe, expect, it } from "vitest";
import {
  MANUAL_MIN_STUB,
  isRouteValid,
  layoutDiagram,
  nearestSide,
  nodeSize,
  normalizeCoordinates,
  simplifyPoints,
  type Point,
} from "../src/core/geometry.ts";
import { SIDES, type Diagram, type DiagramNode, type Side } from "../src/core/model.ts";

const node = (id: string, x: number, y: number, text = ""): DiagramNode => ({ id, x, y, text, color: "blue" });

const twoNodeDiagram = (fromSide: Side, toSide: Side, second: Point = { x: 300, y: 200 }): Diagram => ({
  version: 1,
  nodes: [node("n1", 40, 40), node("n2", second.x, second.y)],
  edges: [{ id: "e1", from: { node: "n1", side: fromSide }, to: { node: "n2", side: toSide }, segments: null }],
});

const isOrthogonal = (points: readonly Point[]): boolean =>
  points.slice(1).every((point, index) => point.x === points[index]!.x || point.y === points[index]!.y);

describe("nodeSize", () => {
  it("should use the minimum size for empty text", () => {
    // GIVEN / WHEN
    const size = nodeSize("");

    // THEN
    expect(size).toEqual({ width: 80, height: 40 });
  });

  it("should grow with the longest line and the number of lines, staying on a 20px grid", () => {
    // GIVEN
    const text = "short\na much longer line here\nend";

    // WHEN
    const size = nodeSize(text);

    // THEN
    expect(size.width).toBe(240);
    expect(size.height).toBe(80);
    expect(size.width % 20).toBe(0);
    expect(size.height % 20).toBe(0);
  });

  it("should count code points, not UTF-16 units", () => {
    // GIVEN
    const emoji = "😀".repeat(10);

    // WHEN / THEN
    expect(nodeSize(emoji)).toEqual(nodeSize("x".repeat(10)));
  });
});

describe("auto routing", () => {
  const placements: readonly Point[] = [
    { x: 300, y: 200 },
    { x: 300, y: 40 },
    { x: 40, y: 200 },
    { x: 300, y: -100 },
  ];

  it.each(SIDES.flatMap((from) => SIDES.flatMap((to) => placements.map((placement) => [from, to, placement] as const))))(
    "should produce a valid orthogonal route from %s to %s with target at %o",
    (fromSide, toSide, placement) => {
      // GIVEN
      const diagram = twoNodeDiagram(fromSide, toSide, placement);

      // WHEN
      const route = layoutDiagram(diagram).routes.get("e1")!;

      // THEN
      expect(isOrthogonal(route.points)).toBe(true);
      expect(isRouteValid(route.anchors, route.points, MANUAL_MIN_STUB)).toBe(true);
      expect(route.isManual).toBe(false);
    },
  );

  it("should route a right-to-left connection as a straight line when ports are aligned", () => {
    // GIVEN
    const diagram = twoNodeDiagram("right", "left", { x: 300, y: 40 });

    // WHEN
    const route = layoutDiagram(diagram).routes.get("e1")!;

    // THEN
    expect(simplifyPoints(route.points)).toEqual([
      { x: 120, y: 60 },
      { x: 300, y: 60 },
    ]);
  });

  it("should fall back to the auto route when stored manual segments became invalid", () => {
    // GIVEN
    const diagram: Diagram = {
      ...twoNodeDiagram("right", "left"),
      edges: [{ id: "e1", from: { node: "n1", side: "right" }, to: { node: "n2", side: "left" }, segments: [0] }],
    };

    // WHEN
    const route = layoutDiagram(diagram).routes.get("e1")!;

    // THEN
    expect(route.isManual).toBe(false);
  });
});

describe("normalizeCoordinates", () => {
  it("should merge a zero-length middle segment with its neighbours", () => {
    // GIVEN
    const coordinates = [60, 200, 100, 200, 220];

    // WHEN
    const normalized = normalizeCoordinates(coordinates);

    // THEN
    expect(normalized).toEqual([60, 200, 220]);
  });

  it("should keep the only middle segment even when it has zero length", () => {
    // GIVEN
    const coordinates = [60, 200, 60];

    // WHEN / THEN
    expect(normalizeCoordinates(coordinates)).toEqual([60, 200, 60]);
  });
});

describe("nearestSide", () => {
  it("should pick the side closest to the point relative to the rectangle shape", () => {
    // GIVEN
    const rect = { x: 0, y: 0, width: 200, height: 40 };

    // WHEN / THEN
    expect(nearestSide(rect, { x: 190, y: 20 })).toBe("right");
    expect(nearestSide(rect, { x: 100, y: 2 })).toBe("top");
    expect(nearestSide(rect, { x: 100, y: 39 })).toBe("bottom");
    expect(nearestSide(rect, { x: 5, y: 20 })).toBe("left");
  });
});

describe("auto routing around obstacles", () => {
  it("should prefer a route with more bends over one that crosses another rectangle", () => {
    // GIVEN
    const diagram: Diagram = {
      version: 1,
      nodes: [node("n1", 40, 40), node("n2", 320, 220), node("n3", 40, 220)],
      edges: [{ id: "e1", from: { node: "n1", side: "bottom" }, to: { node: "n2", side: "left" }, segments: null }],
    };

    // WHEN
    const route = layoutDiagram(diagram).routes.get("e1")!;

    // THEN
    const blocker = { x: 40, y: 220, width: 80, height: 40 };
    const crossesBlocker = route.points.slice(1).some((point, index) => {
      const previous = route.points[index]!;
      return (
        Math.min(previous.x, point.x) < blocker.x + blocker.width &&
        Math.max(previous.x, point.x) > blocker.x &&
        Math.min(previous.y, point.y) < blocker.y + blocker.height &&
        Math.max(previous.y, point.y) > blocker.y
      );
    });
    expect(crossesBlocker).toBe(false);
  });
});
