import { architectureDiagramFromPlantUml } from "./architecture-model";
import { createElement, createRelationship, relationshipStylePreset } from "./uml-core.js";

export const DIAGRAM_TYPES = ["component", "state", "sequence", "activity", "general"];
const COMPATIBLE_DIAGRAM_TYPES = [...DIAGRAM_TYPES, "class", "useCase", "deployment"];
export const DEFAULT_LAYER_ID = "layer-main";

const defaultViewStyle = () => ({
  theme: "asasbits",
  grid: true,
  gridSize: 10,
  snapToGrid: false,
  snapToShapes: false,
  guides: true,
  layoutMode: "left-right",
  background: "#f8fafc"
});

const RICH_TAGS = new Set(["b", "strong", "i", "em", "u", "s", "strike", "br", "p", "div", "span", "ul", "ol", "li", "a"]);
const LEGACY_FONT_SIZE_PT = { 1: 7.5, 2: 8.25, 3: 9.75, 4: 11.25, 5: 13.5, 6: 18, 7: 24 };

function canonicalizeLegacyRichText(html = "") {
  return String(html).replace(/<font\b([^>]*)>/gi, (_match, rawAttributes) => {
    const attributes = String(rawAttributes); const styles: string[] = [];
    const color = attributes.match(/\bcolor\s*=\s*["']?(#[0-9a-f]{3,8})["']?/i)?.[1];
    const face = attributes.match(/\bface\s*=\s*["']([^"']*)["']/i)?.[1];
    const size = Number(attributes.match(/\bsize\s*=\s*["']?([1-7])["']?/i)?.[1]);
    if (color) styles.push(`color:${color}`); if (face && /^[a-z0-9 ,'-]+$/i.test(face)) styles.push(`font-family:${face}`); if (size) styles.push(`font-size:${LEGACY_FONT_SIZE_PT[size]}pt`);
    return `<span${styles.length ? ` style="${styles.join(";")}"` : ""}>`;
  }).replace(/<\/font\s*>/gi, "</span>");
}

export function richTextPlainText(html = "") {
  return String(html).replace(/<br\s*\/?\s*>/gi, "\n").replace(/<\/(p|div|li)>/gi, "\n").replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#0*39;/gi, "'")
    .replace(/\n{3,}/g, "\n\n").trim();
}

export function sanitizeDiagramRichText(html = "") {
  const source = canonicalizeLegacyRichText(html).replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style|iframe|object|embed)[^>]*>[\s\S]*?<\/\1\s*>/gi, "");
  const clean = source.replace(/<\/?([a-z0-9]+)([^>]*)>/gi, (match, rawTag, rawAttributes) => {
    const tag = String(rawTag).toLowerCase();
    if (!RICH_TAGS.has(tag)) return "";
    if (match.startsWith("</")) return tag === "br" ? "" : `</${tag}>`;
    if (tag === "br") return "<br>";
    const attributes: string[] = [];
    if (tag === "a") {
      const href = String(rawAttributes).match(/\bhref\s*=\s*["']([^"']*)["']/i)?.[1] || "";
      if (/^(https?:|mailto:)/i.test(href)) attributes.push(`href="${href.replace(/[&"<>]/g, "")}"`, 'target="_blank"', 'rel="noopener noreferrer"');
    }
    const style = String(rawAttributes).match(/\bstyle\s*=\s*["']([^"']*)["']/i)?.[1] || "";
    const safeStyle = style.split(";").map(rule => rule.trim()).filter(rule => /^(color:\s*#[0-9a-f]{3,8}|font-family:\s*[a-z0-9 ,'-]+|font-size:\s*\d+(?:\.\d+)?(?:px|pt)|text-align:\s*(?:left|center|right)|font-weight:\s*(?:normal|bold|[1-9]00)|font-style:\s*(?:normal|italic)|text-decoration:\s*(?:none|underline|line-through))$/i.test(rule)).join("; ");
    if (safeStyle) attributes.push(`style="${safeStyle}"`);
    return `<${tag}${attributes.length ? ` ${attributes.join(" ")}` : ""}>`;
  });
  return { html: clean, plainText: richTextPlainText(clean) };
}

export function alignDiagramElements(diagram, ids, mode) {
  const elements = [...new Set(ids)].map(id => diagram.elements.find(element => element.id === id)).filter(Boolean);
  if (elements.length < 2) return false;
  const primary = elements[0];
  const horizontal = ["left", "center", "right"].includes(mode);
  elements.slice(1).forEach(element => {
    if (mode === "left") element.view.x = primary.view.x;
    if (mode === "center") element.view.x = primary.view.x + primary.view.width / 2 - element.view.width / 2;
    if (mode === "right") element.view.x = primary.view.x + primary.view.width - element.view.width;
    if (mode === "top") element.view.y = primary.view.y;
    if (mode === "middle") element.view.y = primary.view.y + primary.view.height / 2 - element.view.height / 2;
    if (mode === "bottom") element.view.y = primary.view.y + primary.view.height - element.view.height;
  });
  return horizontal || ["top", "middle", "bottom"].includes(mode);
}

export function distributeDiagramElements(diagram, ids, axis) {
  const elements = [...new Set(ids)].map(id => diagram.elements.find(element => element.id === id)).filter(Boolean);
  if (elements.length < 3) return false;
  const horizontal = axis === "horizontal";
  elements.sort((a, b) => (horizontal ? a.view.x : a.view.y) - (horizontal ? b.view.x : b.view.y));
  const first = elements[0]; const last = elements[elements.length - 1];
  const start = horizontal ? first.view.x + first.view.width : first.view.y + first.view.height;
  const end = horizontal ? last.view.x : last.view.y;
  const occupied = elements.slice(1, -1).reduce((sum, element) => sum + (horizontal ? element.view.width : element.view.height), 0);
  const gap = (end - start - occupied) / (elements.length - 1);
  let cursor = start + gap;
  elements.slice(1, -1).forEach(element => { if (horizontal) element.view.x = cursor; else element.view.y = cursor; cursor += (horizontal ? element.view.width : element.view.height) + gap; });
  return true;
}

export function normalizeDiagram(diagram) {
  diagram.id ||= crypto.randomUUID();
  diagram.type = COMPATIBLE_DIAGRAM_TYPES.includes(diagram.type) ? diagram.type : "component";
  diagram.name = String(diagram.name || "Untitled diagram").trim();
  diagram.nameRichText = sanitizeDiagramRichText(diagram.nameRichText?.html || diagram.name);
  diagram.name = diagram.nameRichText.plainText || "Untitled diagram";
  diagram.elements ??= [];
  diagram.relationships ??= [];
  diagram.modelElementIds ??= diagram.elements.map(element => element.id);
  diagram.layers = Array.isArray(diagram.layers) && diagram.layers.length
    ? diagram.layers
    : [{ id: DEFAULT_LAYER_ID, name: "Main", visible: true, locked: false }];
  diagram.layers.forEach(layer => { layer.nameRichText = sanitizeDiagramRichText(layer.nameRichText?.html || layer.name || "Layer"); layer.name = layer.nameRichText.plainText || "Layer"; });
  diagram.activeLayerId = diagram.layers.some(layer => layer.id === diagram.activeLayerId) ? diagram.activeLayerId : diagram.layers[0].id;
  diagram.view ??= { viewport: { x: 0, y: 0, zoom: 1 }, style: {}, nodes: {}, edges: {} };
  diagram.view.viewport ??= { x: 0, y: 0, zoom: 1 };
  diagram.view.style = { ...defaultViewStyle(), ...(diagram.view.style || {}) };
  diagram.view.nodes ??= {};
  diagram.view.edges ??= {};
  diagram.elements.forEach(element => {
    element.layerId ||= DEFAULT_LAYER_ID;
    element.view ??= { x: 120, y: 120, width: 180, height: 92, z: 1, collapsed: false, style: {} };
    element.view.style = {
      textScale: 1,
      fontFamily: "Inter, Arial, sans-serif",
      fontSize: 14,
      fontWeight: 700,
      fontStyle: "normal",
      textDecoration: "none",
      textAlign: "center",
      verticalAlign: "middle",
      wrap: true,
      fill: "#ffffff",
      stroke: "#233044",
      text: "#172033",
      opacity: 1,
      strokeWidth: 2,
      cornerRadius: 4,
      ...(element.view.style || {})
    };
    const fallback = element.kind === "text" ? (element.properties?.body || element.name || "") : (element.name || "");
    element.richText = sanitizeDiagramRichText(element.richText?.html || fallback);
    element.stereotypeRichText = sanitizeDiagramRichText(element.stereotypeRichText?.html || element.stereotype || "");
    element.stereotype = element.stereotypeRichText.plainText;
    element.documentationRichText = sanitizeDiagramRichText(element.documentationRichText?.html || element.properties?.documentation || element.properties?.body || "");
    element.properties ||= {};
    element.name = element.richText.plainText || (element.kind === "text" ? "Text" : "Element");
    element.properties.documentation = element.documentationRichText.plainText;
    if (element.properties.body || element.documentationRichText.plainText) element.properties.body = element.documentationRichText.plainText;
    element.properties.attributesRichText = (element.properties.attributes || []).map((value, index) => sanitizeDiagramRichText(element.properties.attributesRichText?.[index]?.html || value));
    element.properties.operationsRichText = (element.properties.operations || []).map((value, index) => sanitizeDiagramRichText(element.properties.operationsRichText?.[index]?.html || value));
    element.properties.attributes = element.properties.attributesRichText.map(value => value.plainText);
    element.properties.operations = element.properties.operationsRichText.map(value => value.plainText);
    (element.properties?.constraints || []).forEach(constraint => {
      constraint.nameRichText = sanitizeDiagramRichText(constraint.nameRichText?.html || constraint.name || "");
      constraint.messageRichText = sanitizeDiagramRichText(constraint.messageRichText?.html || constraint.message || "");
      constraint.name = constraint.nameRichText.plainText;
      constraint.message = constraint.messageRichText.plainText;
    });
    if (element.kind === "text") {
      element.properties ||= {}; element.properties.body = element.richText.plainText;
      if (!element.view.style.fill || element.view.style.fill === "#ffffff") element.view.style.fill = "transparent";
      if (!element.view.style.stroke || element.view.style.stroke === "#233044") element.view.style.stroke = "transparent";
    }
  });
  const elementIds = new Set(diagram.elements.map(element => element.id));
  diagram.elements.forEach(element => {
    if (!element.parentId || !elementIds.has(element.parentId) || element.parentId === element.id) element.parentId = "";
    const seen = new Set([element.id]); let parentId = element.parentId;
    while (parentId) {
      if (seen.has(parentId)) { element.parentId = ""; break; }
      seen.add(parentId); parentId = diagram.elements.find(candidate => candidate.id === parentId)?.parentId || "";
    }
  });
  diagram.elements.filter(element => element.kind === "package").forEach(element => {
    element.properties ||= {}; element.properties.containsElements = diagram.elements.some(candidate => candidate.parentId === element.id);
  });
  diagram.groups = (Array.isArray(diagram.groups) ? diagram.groups : []).map(group => {
    const nameRichText = sanitizeDiagramRichText(group?.nameRichText?.html || group?.name || "Group");
    return { id: String(group?.id || crypto.randomUUID()), name: nameRichText.plainText || "Group", nameRichText, memberIds: [...new Set((Array.isArray(group?.memberIds) ? group.memberIds : []).filter(id => elementIds.has(id)))] };
  }).filter(group => group.memberIds.length > 1);
  diagram.relationships.forEach(relationship => {
    relationship.layerId ||= DEFAULT_LAYER_ID;
    relationship.route ??= { points: [], labelOffset: { x: 0, y: -8 }, sourceSide: "", targetSide: "" };
    relationship.route.points ??= [];
    relationship.route.labelOffset ??= { x: 0, y: -8 };
    relationship.route.path ||= "orthogonal";
    relationship.route.sourceAnchor ??= relationship.route.sourceSide ? { side: relationship.route.sourceSide, offset: 0.5, fixed: true } : { side: "", offset: 0.5, fixed: false };
    relationship.route.targetAnchor ??= relationship.route.targetSide ? { side: relationship.route.targetSide, offset: 0.5, fixed: true } : { side: "", offset: 0.5, fixed: false };
    const existingStyle = relationship.style || {};
    const legacyAutomaticMarkers = existingStyle.startMarker === "none" && existingStyle.endMarker === "auto";
    relationship.style = { ...relationshipStylePreset(relationship.kind), width: 2, color: "#3c4658", rounded: true, jump: "arc", ...existingStyle };
    relationship.richText = sanitizeDiagramRichText(relationship.richText?.html || relationship.label || "");
    relationship.label = relationship.richText.plainText;
    // Earlier workspaces stored a universal none/auto pair. Treat that pair as
    // semantic defaults so aggregation/composition and other UML presets render correctly.
    if (legacyAutomaticMarkers) {
      relationship.style.startMarker = "auto";
      relationship.style.line = relationshipStylePreset(relationship.kind).line;
    }
  });
  diagram.revision = Number(diagram.revision) || 1;
  return diagram;
}

export function packageMemberIds(diagram, packageId) {
  const members = [packageId];
  const visit = parentId => diagram.elements.filter(element => element.parentId === parentId).forEach(element => {
    if (!members.includes(element.id)) { members.push(element.id); visit(element.id); }
  });
  visit(packageId);
  return members;
}

export function groupedElementIds(diagram, elementId) {
  const manual = (diagram.groups || []).find(group => group.memberIds.includes(elementId));
  if (manual) return [...manual.memberIds];
  const element = diagram.elements.find(item => item.id === elementId);
  return element?.kind === "package" ? packageMemberIds(diagram, elementId) : [elementId];
}

export function groupElements(diagram, memberIds, name = "Group") {
  const available = new Set(diagram.elements.map(element => element.id));
  const selected = [...new Set(memberIds)].filter(id => available.has(id));
  if (selected.length < 2) return null;
  diagram.groups = (diagram.groups || []).map(group => ({ ...group, memberIds: group.memberIds.filter(id => !selected.includes(id)) })).filter(group => group.memberIds.length > 1);
  const group = { id: `group_${crypto.randomUUID().slice(0, 8)}`, name, memberIds: selected };
  diagram.groups.push(group);
  return group;
}

export function ungroupElements(diagram, elementId) {
  const group = (diagram.groups || []).find(item => item.id === elementId || item.memberIds.includes(elementId));
  if (!group) return null;
  diagram.groups = diagram.groups.filter(item => item.id !== group.id);
  return group;
}

export function normalizeArchitectureWorkspace(architecture) {
  architecture.diagrams = (architecture.diagrams || []).map(normalizeDiagram);
  if (!architecture.diagrams.length) architecture.diagrams.push(createDiagramTemplate("component", "System architecture"));
  architecture.activeDiagramId = architecture.diagrams.some(diagram => diagram.id === architecture.activeDiagramId) ? architecture.activeDiagramId : architecture.diagrams[0].id;
  const structural = architecture.diagrams.find(diagram => diagram.type === "component") || architecture.diagrams[0];
  architecture.primaryDiagramId = architecture.diagrams.some(diagram => diagram.id === architecture.primaryDiagramId) ? architecture.primaryDiagramId : structural.id;
  architecture.diagrams.forEach(diagram => { diagram.primary = diagram.id === architecture.primaryDiagramId; });
  return architecture;
}

function add(diagram, kind, name, x, y) {
  const element = createElement(kind, name, x, y);
  element.taggedValues.alias = String(name).toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "") || "ELEMENT";
  diagram.elements.push(element);
  diagram.modelElementIds.push(element.id);
  return element;
}

export function createDiagramTemplate(type = "component", name = "Untitled diagram") {
  const diagram = normalizeDiagram(architectureDiagramFromPlantUml("@startuml\n@enduml", name));
  diagram.view.style.snapToGrid = true;
  diagram.view.style.snapToShapes = true;
  diagram.type = DIAGRAM_TYPES.includes(type) ? type : "general";
  diagram.elements = [];
  diagram.relationships = [];
  diagram.modelElementIds = [];
  if (type === "state") {
    const start = add(diagram, "initialState", "Initial", 130, 170);
    const state = add(diagram, "state", "Ready", 280, 155);
    const end = add(diagram, "finalState", "Final", 560, 165);
    diagram.relationships.push(createRelationship("controlFlow", start.id, state.id, "start"), createRelationship("controlFlow", state.id, end.id, "complete"));
  } else if (type === "sequence") {
    const actor = add(diagram, "actorLifeline", "Operator", 130, 90);
    const system = add(diagram, "lifeline", "System", 430, 90);
    diagram.relationships.push(createRelationship("message", actor.id, system.id, "request"));
  } else if (type === "activity") {
    const start = add(diagram, "start", "Start", 140, 160);
    const action = add(diagram, "activity", "Perform activity", 300, 150);
    const end = add(diagram, "end", "End", 600, 155);
    diagram.relationships.push(createRelationship("controlFlow", start.id, action.id), createRelationship("controlFlow", action.id, end.id));
  } else if (type === "general") {
    add(diagram, "roundedRectangle", "New process", 180, 150);
  }
  return normalizeDiagram(diagram);
}

export function uniqueDiagramName(diagrams, requested) {
  const base = String(requested || "Untitled diagram").trim() || "Untitled diagram";
  let candidate = base;
  for (let suffix = 2; diagrams.some(diagram => diagram.name.toLowerCase() === candidate.toLowerCase()); suffix++) candidate = `${base} ${suffix}`;
  return candidate;
}

export function snapCoordinate(value, size = 10) {
  const grid = Math.max(2, Math.min(100, Number(size) || 10));
  return Math.round(value / grid) * grid;
}
