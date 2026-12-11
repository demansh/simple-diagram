import { describe, expect, it } from "vitest";
import { parseDiagramDocument, serializeDiagram } from "../src/core/format.ts";
import { emptyDiagram, type Diagram } from "../src/core/model.ts";
import { toDiagram } from "../src/core/validate.ts";

const sample = (text: string): Diagram => ({
  version: 1,
  nodes: [
    { id: "n1", x: 40, y: 40, text, color: "green" },
    { id: "n2", x: 300, y: 200, text: "B", color: "red" },
  ],
  edges: [{ id: "e1", from: { node: "n1", side: "right", offset: 0 }, to: { node: "n2", side: "left", offset: 0 }, segments: null }],
});

describe("serializeDiagram / parseDiagramDocument", () => {
  it("should round-trip a diagram through the SVG file format", () => {
    // GIVEN
    const diagram = sample("Hello\nworld");

    // WHEN
    const parsed = parseDiagramDocument(serializeDiagram(diagram));

    // THEN
    expect(parsed).toEqual({ ok: true, diagram });
  });

  it("should escape hostile text so the SVG stays well-formed and the metadata is not cut", () => {
    // GIVEN
    const hostile = `</metadata><script>alert("x")</script> & ]]> '`;
    const diagram = sample(hostile);

    // WHEN
    const svg = serializeDiagram(diagram);

    // THEN
    expect(svg).not.toContain("<script>");
    expect(svg.match(/<\/metadata>/g)).toHaveLength(1);
    expect(parseDiagramDocument(svg)).toEqual({ ok: true, diagram });
  });

  it("should treat an empty file as an empty diagram", () => {
    // GIVEN / WHEN / THEN
    expect(parseDiagramDocument("  \n")).toEqual({ ok: true, diagram: emptyDiagram() });
  });

  it("should report an SVG without diagram metadata", () => {
    // GIVEN / WHEN
    const parsed = parseDiagramDocument('<svg xmlns="http://www.w3.org/2000/svg"></svg>');

    // THEN
    expect(parsed.ok).toBe(false);
  });

  it("should report broken JSON in the metadata", () => {
    // GIVEN / WHEN
    const parsed = parseDiagramDocument('<svg><metadata id="simple-diagram">{oops</metadata></svg>');

    // THEN
    expect(parsed.ok).toBe(false);
  });

  it("should render arrows, the background and both nodes into the SVG", () => {
    // GIVEN / WHEN
    const svg = serializeDiagram(sample("A"));

    // THEN
    expect(svg).toContain('marker-end="url(#sd-arrow)"');
    expect(svg).toContain('fill="#f3f4f6"');
    expect(svg.match(/<rect [^>]*rx="4"/g)).toHaveLength(2);
  });
});

describe("transparent nodes", () => {
  it("should render without fill and border in the exported SVG but keep the text", () => {
    // GIVEN
    const diagram: Diagram = {
      version: 1,
      nodes: [{ id: "n1", x: 40, y: 40, text: "Just text", color: "transparent" }],
      edges: [],
    };

    // WHEN
    const svg = serializeDiagram(diagram);

    // THEN
    expect(svg).toMatch(/<rect [^>]*rx="4" fill="none" stroke="none"/);
    expect(svg).toContain(">Just text</tspan>");
    expect(parseDiagramDocument(svg)).toEqual({ ok: true, diagram });
  });
});

describe("toDiagram", () => {
  it("should reject edges pointing at unknown nodes", () => {
    // GIVEN
    const raw = { ...sample("A"), nodes: [sample("A").nodes[0]] };

    // WHEN / THEN
    expect(toDiagram(raw).ok).toBe(false);
  });

  it("should default a missing anchor offset to the side center for older files", () => {
    // GIVEN
    const diagram = sample("A");
    const raw = {
      ...diagram,
      edges: [{ id: "e1", from: { node: "n1", side: "right" }, to: { node: "n2", side: "left" }, segments: null }],
    };

    // WHEN / THEN
    expect(toDiagram(raw)).toEqual({ ok: true, diagram });
  });

  it("should reject a newer format version", () => {
    // GIVEN / WHEN / THEN
    expect(toDiagram({ ...sample("A"), version: 99 }).ok).toBe(false);
  });

  it("should reject duplicate ids", () => {
    // GIVEN
    const diagram = sample("A");
    const raw = { ...diagram, nodes: [diagram.nodes[0], { ...diagram.nodes[1]!, id: "n1" }], edges: [] };

    // WHEN / THEN
    expect(toDiagram(raw).ok).toBe(false);
  });

  it("should fall back to the default color for unknown tokens", () => {
    // GIVEN
    const raw = { version: 1, nodes: [{ id: "n1", x: 0, y: 0, text: "", color: "#ff00ff" }], edges: [] };

    // WHEN
    const result = toDiagram(raw);

    // THEN
    expect(result.ok && result.diagram.nodes[0]!.color).toBe("blue");
  });
});
