import { describe, expect, it } from "vitest";
import { layoutDiagram } from "../src/core/geometry.ts";
import type { Diagram, DiagramNode } from "../src/core/model.ts";
import {
  addEdge,
  addEdgeBend,
  addNode,
  deleteItems,
  findFreeSpot,
  moveEdgeSegment,
  moveNodes,
  edgesInRect,
  nodesInRect,
  overlapsOtherNodes,
  reconnectEdge,
  setNodeText,
} from "../src/core/ops.ts";

const node = (id: string, x: number, y: number, text = ""): DiagramNode => ({ id, x, y, text, color: "blue" });

const connected = (): Diagram => ({
  version: 1,
  nodes: [node("n1", 40, 40), node("n2", 300, 200)],
  edges: [{ id: "e1", from: { node: "n1", side: "right", offset: 0 }, to: { node: "n2", side: "left", offset: 0 }, segments: null }],
});

const middleSegmentIndex = 1;

describe("addNode", () => {
  it("should center the node on the point, snapped to the grid, with the next free id", () => {
    // GIVEN
    const diagram = connected();

    // WHEN
    const created = addNode(diagram, { x: 503, y: 117 }, "green");

    // THEN
    expect(created.id).toBe("n3");
    expect(created.diagram.nodes.at(-1)).toEqual({ id: "n3", x: 460, y: 100, text: "", color: "green" });
  });
});

describe("findFreeSpot", () => {
  it("should skip occupied positions", () => {
    // GIVEN
    const diagram: Diagram = { version: 1, nodes: [node("n1", 40, 40)], edges: [] };

    // WHEN
    const spot = findFreeSpot(diagram);

    // THEN
    expect(spot).toEqual({ x: 180, y: 40 });
  });
});

describe("moveNodes", () => {
  it("should snap the delta to the grid and never move nodes into negative coordinates", () => {
    // GIVEN
    const diagram = connected();

    // WHEN
    const moved = moveNodes(diagram, new Set(["n1"]), -123, 14);

    // THEN
    expect(moved.nodes[0]).toMatchObject({ x: 0, y: 50 });
  });

  it("should translate manual segments when both ends move together", () => {
    // GIVEN
    const diagram = moveEdgeSegment(connected(), "e1", middleSegmentIndex, 200)!;

    // WHEN
    const moved = moveNodes(diagram, new Set(["n1", "n2"]), 50, 30);

    // THEN
    expect(moved.edges[0]!.segments).toEqual([250]);
  });

  it("should drop a manual route that becomes invalid after one end moves", () => {
    // GIVEN
    const diagram = moveEdgeSegment(connected(), "e1", middleSegmentIndex, 140)!;

    // WHEN
    const moved = moveNodes(diagram, new Set(["n1"]), 100, 0);

    // THEN
    expect(moved.edges[0]!.segments).toBeNull();
  });
});

describe("nodesInRect", () => {
  it("should return nodes touched by the selection box", () => {
    // GIVEN
    const diagram: Diagram = {
      version: 1,
      nodes: [node("n1", 0, 0), node("n2", 200, 0), node("n3", 0, 200)],
      edges: [],
    };

    // WHEN
    const ids = nodesInRect(diagram, { x: 60, y: -10, width: 160, height: 30 });

    // THEN
    expect(ids).toEqual(["n1", "n2"]);
  });

  it("should return nothing for an empty area", () => {
    // GIVEN / WHEN / THEN
    expect(nodesInRect(connected(), { x: 500, y: 500, width: 10, height: 10 })).toEqual([]);
  });
});

describe("edgesInRect", () => {
  it("should return edges whose route passes through the selection box", () => {
    // GIVEN
    const diagram = connected();
    const route = layoutDiagram(diagram).routes.get("e1")!;
    const middle = route.points[2]!;

    // WHEN
    const ids = edgesInRect(diagram, { x: middle.x - 5, y: middle.y - 50, width: 10, height: 10 });

    // THEN
    expect(ids).toEqual(["e1"]);
  });

  it("should not return edges outside the selection box", () => {
    // GIVEN / WHEN / THEN
    expect(edgesInRect(connected(), { x: 500, y: 500, width: 10, height: 10 })).toEqual([]);
  });
});

describe("overlapsOtherNodes", () => {
  it("should detect overlap only between moved and other nodes", () => {
    // GIVEN
    const diagram: Diagram = { version: 1, nodes: [node("n1", 0, 0), node("n2", 60, 20)], edges: [] };

    // WHEN / THEN
    expect(overlapsOtherNodes(diagram, new Set(["n1"]))).toBe(true);
    expect(overlapsOtherNodes(diagram, new Set(["n1", "n2"]))).toBe(false);
  });
});

describe("setNodeText", () => {
  it("should keep the node centered when it grows and sanitize control characters", () => {
    // GIVEN
    const diagram = connected();

    // WHEN
    const updated = setNodeText(diagram, "n2", "a fairly long label\u0007");

    // THEN
    expect(updated.nodes[1]).toMatchObject({ text: "a fairly long label", x: 240, y: 200 });
  });
});

describe("addEdge", () => {
  it("should reject self-connections and exact duplicates", () => {
    // GIVEN
    const diagram = connected();

    // WHEN / THEN
    expect(addEdge(diagram, { node: "n1", side: "top", offset: 0 }, { node: "n1", side: "left", offset: 0 })).toBeNull();
    expect(addEdge(diagram, { node: "n1", side: "right", offset: 0 }, { node: "n2", side: "left", offset: 0 })).toBeNull();
  });

  it("should create an auto-routed edge with the next id", () => {
    // GIVEN
    const diagram = connected();

    // WHEN
    const created = addEdge(diagram, { node: "n2", side: "top", offset: 0 }, { node: "n1", side: "bottom", offset: 0 });

    // THEN
    expect(created?.id).toBe("e2");
    expect(created?.diagram.edges.at(-1)?.segments).toBeNull();
  });
});

describe("moveEdgeSegment", () => {
  it("should store the moved middle segment as a manual route", () => {
    // GIVEN
    const diagram = connected();

    // WHEN
    const moved = moveEdgeSegment(diagram, "e1", middleSegmentIndex, 247);

    // THEN
    expect(moved?.edges[0]!.segments).toEqual([250]);
    expect(layoutDiagram(moved!).routes.get("e1")!.isManual).toBe(true);
  });

  it("should reject a position that would make the connector leave its port backwards", () => {
    // GIVEN
    const diagram = connected();

    // WHEN / THEN
    expect(moveEdgeSegment(diagram, "e1", middleSegmentIndex, 100)).toBeNull();
  });

  it("should reject moving the first or the last segment", () => {
    // GIVEN
    const diagram = connected();

    // WHEN / THEN
    expect(moveEdgeSegment(diagram, "e1", 0, 100)).toBeNull();
    expect(moveEdgeSegment(diagram, "e1", 2, 100)).toBeNull();
  });
});

describe("addEdgeBend", () => {
  it("should insert a step into the first segment keeping the route orthogonal and valid", () => {
    // GIVEN
    const diagram = connected();

    // WHEN
    const bent = addEdgeBend(diagram, "e1", 0, 160);

    // THEN
    expect(bent?.edges[0]!.segments).toEqual([160, 80, 210]);
    expect(layoutDiagram(bent!).routes.get("e1")!.isManual).toBe(true);
  });

  it("should insert a step into the last segment keeping its end fixed", () => {
    // GIVEN
    const diagram = connected();

    // WHEN
    const bent = addEdgeBend(diagram, "e1", 2, 260);

    // THEN
    const route = layoutDiagram(bent!).routes.get("e1")!;
    expect(route.isManual).toBe(true);
    expect(route.points.at(-1)).toEqual({ x: 300, y: 220 });
  });
});

describe("reconnectEdge", () => {
  it("should move an end to another node and reset the manual route", () => {
    // GIVEN
    const withThird: Diagram = { ...moveEdgeSegment(connected(), "e1", middleSegmentIndex, 200)!, nodes: [...connected().nodes, node("n3", 300, 400)] };

    // WHEN
    const reconnected = reconnectEdge(withThird, "e1", "to", { node: "n3", side: "top", offset: 0 });

    // THEN
    expect(reconnected?.edges[0]).toMatchObject({ to: { node: "n3", side: "top", offset: 0 }, segments: null });
  });

  it("should keep the manual route when the end slides along the same side and the route stays valid", () => {
    // GIVEN
    const diagram = moveEdgeSegment(connected(), "e1", middleSegmentIndex, 200)!;

    // WHEN
    const moved = reconnectEdge(diagram, "e1", "to", { node: "n2", side: "left", offset: 10 });

    // THEN
    expect(moved?.edges[0]).toMatchObject({ to: { node: "n2", side: "left", offset: 10 }, segments: [200] });
  });

  it("should treat dropping the end on its current anchor as no change", () => {
    // GIVEN / WHEN / THEN
    expect(reconnectEdge(connected(), "e1", "to", { node: "n2", side: "left", offset: 0 })).toBeNull();
  });

  it("should reject connecting both ends to the same node", () => {
    // GIVEN / WHEN / THEN
    expect(reconnectEdge(connected(), "e1", "to", { node: "n1", side: "top", offset: 0 })).toBeNull();
  });
});

describe("deleteItems", () => {
  it("should delete edges attached to deleted nodes", () => {
    // GIVEN
    const diagram = connected();

    // WHEN
    const result = deleteItems(diagram, new Set(["n2"]), new Set());

    // THEN
    expect(result.nodes.map((item) => item.id)).toEqual(["n1"]);
    expect(result.edges).toEqual([]);
  });
});
