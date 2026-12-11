import { FORMAT_VERSION, emptyDiagram, type Diagram } from "./model.ts";
import { renderSvg } from "./render.ts";
import { toDiagram, type DiagramResult } from "./validate.ts";

export const DIAGRAM_FILE_SUFFIX = ".diagram.svg";
const METADATA_ID = "simple-diagram";
const METADATA_PATTERN = new RegExp(`<metadata\\s+id="${METADATA_ID}"[^>]*>([\\s\\S]*?)</metadata>`);

const XML_ENTITIES: Readonly<Record<string, string>> = {
  "&quot;": '"',
  "&apos;": "'",
  "&lt;": "<",
  "&gt;": ">",
  "&amp;": "&",
};

const encodeJsonForXml = (json: string): string =>
  json.replace(/[<>&]/g, (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`);

const decodeXmlEntities = (text: string): string =>
  text.replace(/&(quot|apos|lt|gt|amp);/g, (entity) => XML_ENTITIES[entity] ?? entity);

export const serializeDiagram = (diagram: Diagram): string => {
  const json = encodeJsonForXml(JSON.stringify(diagram, null, 2));
  return renderSvg(diagram, `<metadata id="${METADATA_ID}" data-version="${FORMAT_VERSION}">${json}</metadata>`);
};

export const parseDiagramDocument = (text: string): DiagramResult => {
  if (text.trim() === "") return { ok: true, diagram: emptyDiagram() };
  const match = METADATA_PATTERN.exec(text);
  if (!match) return { ok: false, error: "This SVG has no simple-diagram metadata, so it cannot be edited here." };
  try {
    return toDiagram(JSON.parse(decodeXmlEntities(match[1]!)));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { ok: false, error: `Diagram metadata is not valid JSON: ${reason}` };
  }
};
