import {
  DEFAULT_COLOR,
  FORMAT_VERSION,
  isColorToken,
  isSide,
  sanitizeText,
  type Diagram,
  type DiagramEdge,
  type DiagramNode,
  type EdgeEnd,
} from "./model.ts";

export type DiagramResult = { readonly ok: true; readonly diagram: Diagram } | { readonly ok: false; readonly error: string };

class DiagramValidationError extends Error {}

const fail = (message: string): never => {
  throw new DiagramValidationError(message);
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isFiniteNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

const requireId = (value: unknown, label: string): string =>
  typeof value === "string" && value.length > 0 && value.length <= 64 ? value : fail(`${label}: invalid id`);

const toNode = (value: unknown, index: number): DiagramNode => {
  if (!isRecord(value)) return fail(`nodes[${index}]: expected an object`);
  const id = requireId(value.id, `nodes[${index}]`);
  if (!isFiniteNumber(value.x) || !isFiniteNumber(value.y)) return fail(`node ${id}: x and y must be numbers`);
  if (typeof value.text !== "string") return fail(`node ${id}: text must be a string`);
  return {
    id,
    x: value.x,
    y: value.y,
    text: sanitizeText(value.text),
    color: isColorToken(value.color) ? value.color : DEFAULT_COLOR,
  };
};

const toEdgeEnd = (value: unknown, label: string, nodeIds: ReadonlySet<string>): EdgeEnd => {
  if (!isRecord(value)) return fail(`${label}: expected an object`);
  if (typeof value.node !== "string" || !nodeIds.has(value.node)) return fail(`${label}: unknown node`);
  if (!isSide(value.side)) return fail(`${label}: invalid side`);
  const offset = value.offset ?? 0;
  if (!isFiniteNumber(offset)) return fail(`${label}: offset must be a number`);
  return { node: value.node, side: value.side, offset };
};

const toSegments = (value: unknown, label: string): readonly number[] | null => {
  if (value === null || value === undefined) return null;
  if (!Array.isArray(value) || !value.every(isFiniteNumber)) return fail(`${label}: segments must be numbers`);
  return [...value];
};

const toEdge = (value: unknown, index: number, nodeIds: ReadonlySet<string>): DiagramEdge => {
  if (!isRecord(value)) return fail(`edges[${index}]: expected an object`);
  const id = requireId(value.id, `edges[${index}]`);
  return {
    id,
    from: toEdgeEnd(value.from, `edge ${id} from`, nodeIds),
    to: toEdgeEnd(value.to, `edge ${id} to`, nodeIds),
    segments: toSegments(value.segments, `edge ${id}`),
  };
};

const ensureUniqueIds = (items: readonly { readonly id: string }[]): void => {
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.id)) fail(`duplicate id ${item.id}`);
    seen.add(item.id);
  }
};

export const toDiagram = (value: unknown): DiagramResult => {
  try {
    if (!isRecord(value)) return fail("diagram must be an object");
    if (!isFiniteNumber(value.version)) return fail("missing version");
    if (value.version > FORMAT_VERSION) {
      return fail(`diagram version ${value.version} is newer than supported version ${FORMAT_VERSION}`);
    }
    if (!Array.isArray(value.nodes) || !Array.isArray(value.edges)) return fail("nodes and edges must be arrays");
    const nodes = value.nodes.map(toNode);
    const nodeIds = new Set(nodes.map((node) => node.id));
    const edges = value.edges.map((edge, index) => toEdge(edge, index, nodeIds));
    ensureUniqueIds([...nodes, ...edges]);
    return { ok: true, diagram: { version: FORMAT_VERSION, nodes, edges } };
  } catch (error) {
    if (error instanceof DiagramValidationError) return { ok: false, error: error.message };
    throw error;
  }
};
