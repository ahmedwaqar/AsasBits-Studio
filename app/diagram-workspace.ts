import { architectureDiagramFromPlantUml } from "./architecture-model";
import { createElement, createRelationship, relationshipStylePreset } from "./uml-core.js";

export const DIAGRAM_TYPES = ["component", "state", "sequence", "activity", "general"];
const COMPATIBLE_DIAGRAM_TYPES = [...DIAGRAM_TYPES, "class", "useCase", "deployment"];
export const DEFAULT_LAYER_ID = "layer-main";

export type DiagramNudgeDirection = "left" | "right" | "up" | "down" | "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown";
export type DiagramRelationshipHandle = { type: "source" | "target" | "label" } | { type: "waypoint"; index: number };
export type DiagramOrderMode = "front" | "back" | "forward" | "backward";

const NUDGE_FINE_PX = 1;
const NUDGE_COARSE_PX = 10;
const ANCHOR_SIDES = new Set(["top", "right", "bottom", "left"]);

export function diagramNudgeDelta(direction: DiagramNudgeDirection | string, accelerated = false) {
  const distance = accelerated ? NUDGE_COARSE_PX : NUDGE_FINE_PX;
  const normalized = String(direction || "").replace(/^Arrow/, "").toLowerCase();
  if (normalized === "left") return { x: -distance, y: 0 };
  if (normalized === "right") return { x: distance, y: 0 };
  if (normalized === "up") return { x: 0, y: -distance };
  if (normalized === "down") return { x: 0, y: distance };
  return { x: 0, y: 0 };
}

export function nudgeShapeGeometry(view, direction: DiagramNudgeDirection | string, options: { accelerated?: boolean; locked?: boolean } = {}) {
  const delta = diagramNudgeDelta(direction, options.accelerated);
  if (options.locked || !view || (!delta.x && !delta.y)) return view;
  const x = Number(view.x); const y = Number(view.y);
  return { ...view, x: (Number.isFinite(x) ? x : 0) + delta.x, y: (Number.isFinite(y) ? y : 0) + delta.y };
}

function diagramElementCenter(element) {
  return { x: Number(element?.view?.x || 0) + Number(element?.view?.width || 0) / 2, y: Number(element?.view?.y || 0) + Number(element?.view?.height || 0) / 2 };
}

function sideTowardElement(element, toward) {
  const center = diagramElementCenter(element);
  const dx = Number(toward?.x || 0) - center.x; const dy = Number(toward?.y || 0) - center.y;
  const width = Math.max(1, Number(element?.view?.width) || 1); const height = Math.max(1, Number(element?.view?.height) || 1);
  if (element?.kind === "interfaceConnector") return dx >= 0 ? "right" : "left";
  return Math.abs(dx / width) >= Math.abs(dy / height) ? (dx >= 0 ? "right" : "left") : (dy >= 0 ? "bottom" : "top");
}

function finitePoint(point, fallback = { x: 0, y: 0 }) {
  const x = Number(point?.x); const y = Number(point?.y);
  return { x: Number.isFinite(x) ? x : fallback.x, y: Number.isFinite(y) ? y : fallback.y };
}

/**
 * Return a relationship route with one keyboard nudge applied. The diagram and
 * relationship are never mutated; an unchanged route reference signals a no-op.
 */
export function nudgeRelationshipHandle(diagram, relationshipId, handle: DiagramRelationshipHandle, direction: DiagramNudgeDirection | string, options: { accelerated?: boolean; locked?: boolean; respectLockedLayers?: boolean } = {}) {
  const relationship = diagram?.relationships?.find(item => item.id === relationshipId);
  if (!relationship || !handle) return null;
  const route = relationship.route || { points: [], labelOffset: { x: 0, y: -8 }, sourceSide: "", targetSide: "" };
  const layerLocked = options.respectLockedLayers !== false && diagram?.layers?.find(layer => layer.id === relationship.layerId)?.locked;
  const delta = diagramNudgeDelta(direction, options.accelerated);
  if (options.locked || layerLocked || (!delta.x && !delta.y)) return relationship.route || route;

  if (handle.type === "waypoint") {
    const index = Number(handle.index);
    const currentPoints = Array.isArray(route.points) ? route.points : [];
    if (!Number.isInteger(index) || index < 0 || index >= currentPoints.length) return relationship.route || route;
    const current = finitePoint(currentPoints[index]);
    const points = currentPoints.map((point, pointIndex) => pointIndex === index ? { ...point, x: current.x + delta.x, y: current.y + delta.y } : point);
    return { ...route, points };
  }

  if (handle.type === "label") {
    const current = finitePoint(route.labelOffset, { x: 0, y: -8 });
    return { ...route, labelOffset: { ...(route.labelOffset || {}), x: current.x + delta.x, y: current.y + delta.y } };
  }

  if (handle.type !== "source" && handle.type !== "target") return relationship.route || route;
  const element = diagram?.elements?.find(item => item.id === relationship[handle.type]);
  const counterpartId = relationship[handle.type === "source" ? "target" : "source"];
  const counterpart = diagram?.elements?.find(item => item.id === counterpartId);
  if (!element?.view || !counterpart?.view) return relationship.route || route;
  const anchorKey = handle.type === "source" ? "sourceAnchor" : "targetAnchor";
  const sideKey = handle.type === "source" ? "sourceSide" : "targetSide";
  const currentAnchor = route[anchorKey] || {};
  const configuredSide = ANCHOR_SIDES.has(currentAnchor.side) ? currentAnchor.side : ANCHOR_SIDES.has(route[sideKey]) ? route[sideKey] : "";
  const side = configuredSide || sideTowardElement(element, diagramElementCenter(counterpart));
  const along = side === "top" || side === "bottom" ? delta.x : delta.y;
  if (!along) return relationship.route || route;
  const edgeLength = Math.max(1, Number(side === "top" || side === "bottom" ? element.view.width : element.view.height) || 1);
  const numericOffset = Number(currentAnchor.offset);
  const offset = Number.isFinite(numericOffset) ? numericOffset : 0.5;
  const nextOffset = Math.max(0, Math.min(1, offset + along / edgeLength));
  if (nextOffset === offset && currentAnchor.side === side && currentAnchor.fixed === true && route[sideKey] === side) return relationship.route || route;
  return { ...route, [sideKey]: side, [anchorKey]: { ...currentAnchor, side, offset: nextOffset, fixed: true } };
}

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

/** Reorder selected shapes/connectors within their visual stratum, preserving selection order. */
export function orderDiagramSelection(diagram, tokens, mode: DiagramOrderMode) {
  const selected = new Set(tokens || []);
  if (!selected.size || !["front", "back", "forward", "backward"].includes(mode)) return false;
  const containerIds = new Set((diagram.elements || []).filter(element => element.kind === "package" || element.properties?.renderBehindContents || (diagram.elements || []).some(candidate => candidate.parentId === element.id)).map(element => element.id));
  const strataByScope = new Map<string, any[]>();
  const add = (scope, entry) => { const entries = strataByScope.get(scope) || []; entries.push(entry); strataByScope.set(scope, entries); };
  (diagram.elements || []).forEach((item, index) => {
    const region = Number.isInteger(item.properties?.concurrentRegion) ? item.properties.concurrentRegion : -1;
    add(`${containerIds.has(item.id) ? "container" : "content"}:${item.parentId || "root"}:${region}`, { item, token: item.id, z: Number(item.view?.z || 0), index, relationship: false });
  });
  (diagram.relationships || []).forEach((item, index) => {
    const region = Number.isInteger(item.concurrentRegion) ? item.concurrentRegion : -1;
    add(`content:${item.parentId || "root"}:${region}`, { item, token: `edge:${item.id}`, z: Number(item.z || 0), index: (diagram.elements || []).length + index, relationship: true });
  });
  const strata = [...strataByScope.values()];
  let changed = false;
  strata.forEach(entries => {
    entries.sort((left, right) => left.z - right.z || left.index - right.index);
    if (!entries.some(entry => selected.has(entry.token))) return;
    const before = entries.map(entry => entry.token).join("\0");
    if (mode === "front" || mode === "back") {
      const chosen = entries.filter(entry => selected.has(entry.token));
      const rest = entries.filter(entry => !selected.has(entry.token));
      entries.splice(0, entries.length, ...(mode === "front" ? [...rest, ...chosen] : [...chosen, ...rest]));
    } else if (mode === "forward") {
      for (let index = entries.length - 2; index >= 0; index--) if (selected.has(entries[index].token) && !selected.has(entries[index + 1].token)) [entries[index], entries[index + 1]] = [entries[index + 1], entries[index]];
    } else {
      for (let index = 1; index < entries.length; index++) if (selected.has(entries[index].token) && !selected.has(entries[index - 1].token)) [entries[index], entries[index - 1]] = [entries[index - 1], entries[index]];
    }
    entries.forEach((entry, index) => { if (entry.relationship) entry.item.z = index + 1; else entry.item.view.z = index + 1; });
    changed ||= before !== entries.map(entry => entry.token).join("\0");
  });
  return changed;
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
  diagram.elements.forEach(element => {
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

/**
 * Return a shape and every shape structurally nested below it. Coordinates are
 * absolute on the canvas; parentId supplies containment and move semantics.
 */
export function containedElementIds(diagram, parentId) {
  if (!diagram?.elements?.some(element => element.id === parentId)) return [];
  const members = [parentId];
  const visit = parentId => diagram.elements.filter(element => element.parentId === parentId).forEach(element => {
    if (!members.includes(element.id)) { members.push(element.id); visit(element.id); }
  });
  visit(parentId);
  return members;
}

// Backward-compatible name retained for callers that predate generic shape
// containment. Packages and every other canvas shape now share the same tree.
export function packageMemberIds(diagram, packageId) {
  return containedElementIds(diagram, packageId);
}

export function diagramElementNestingTarget(diagram, elementOrId, options: { requireFullContainment?: boolean; candidateFilter?: (element: any) => boolean } = {}) {
  const element = typeof elementOrId === "string" ? diagram?.elements?.find(candidate => candidate.id === elementOrId) : elementOrId;
  if (!element?.view) return null;
  const excluded = new Set(containedElementIds(diagram, element.id));
  const left = Number(element.view.x) || 0; const top = Number(element.view.y) || 0;
  const width = Math.max(0, Number(element.view.width) || 0); const height = Math.max(0, Number(element.view.height) || 0);
  const right = left + width; const bottom = top + height;
  const center = { x: left + width / 2, y: top + height / 2 };
  const contains = candidate => {
    if (!candidate?.view || excluded.has(candidate.id) || options.candidateFilter && !options.candidateFilter(candidate)) return false;
    const candidateLeft = Number(candidate.view.x) || 0; const candidateTop = Number(candidate.view.y) || 0;
    const candidateWidth = Math.max(0, Number(candidate.view.width) || 0); const candidateHeight = Math.max(0, Number(candidate.view.height) || 0);
    const candidateRight = candidateLeft + candidateWidth; const candidateBottom = candidateTop + candidateHeight;
    if (options.requireFullContainment) return left >= candidateLeft && top >= candidateTop && right <= candidateRight && bottom <= candidateBottom;
    return center.x >= candidateLeft && center.x <= candidateRight && center.y >= candidateTop && center.y <= candidateBottom;
  };
  const depth = candidate => {
    let value = 0; let parentId = candidate.parentId; const seen = new Set([candidate.id]);
    while (parentId && !seen.has(parentId)) { seen.add(parentId); value++; parentId = diagram.elements.find(item => item.id === parentId)?.parentId || ""; }
    return value;
  };
  return diagram.elements.filter(contains).sort((leftCandidate, rightCandidate) => {
    const depthDifference = depth(rightCandidate) - depth(leftCandidate);
    if (depthDifference) return depthDifference;
    const leftArea = Math.max(0, Number(leftCandidate.view.width) || 0) * Math.max(0, Number(leftCandidate.view.height) || 0);
    const rightArea = Math.max(0, Number(rightCandidate.view.width) || 0) * Math.max(0, Number(rightCandidate.view.height) || 0);
    return leftArea - rightArea || Number(rightCandidate.view.z || 0) - Number(leftCandidate.view.z || 0);
  })[0] || null;
}

export function setDiagramElementParent(diagram, elementId, parentId = "") {
  const element = diagram?.elements?.find(candidate => candidate.id === elementId);
  if (!element) return false;
  if (parentId) {
    const parent = diagram.elements.find(candidate => candidate.id === parentId);
    if (!parent || containedElementIds(diagram, elementId).includes(parentId)) return false;
  }
  const nextParentId = parentId || "";
  if ((element.parentId || "") === nextParentId) return false;
  element.parentId = nextParentId;
  diagram.elements.forEach(candidate => {
    candidate.properties ||= {};
    candidate.properties.containsElements = diagram.elements.some(child => child.parentId === candidate.id);
  });
  return true;
}

export function groupedElementIds(diagram, elementId) {
  const manual = (diagram.groups || []).find(group => group.memberIds.includes(elementId));
  if (manual) return [...manual.memberIds];
  const element = diagram.elements.find(item => item.id === elementId);
  if (!element) return [];
  return diagram.elements.some(candidate => candidate.parentId === elementId) ? containedElementIds(diagram, elementId) : [elementId];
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

export function ungroupContainerContents(diagram, containerId) {
  const container = diagram.elements.find(element => element.id === containerId);
  if (!container) return null;
  const childIds = diagram.elements.filter(element => element.parentId === containerId).map(element => element.id);
  if (!childIds.length) return null;
  const children = diagram.elements.filter(element => childIds.includes(element.id));
  const childFloor = Math.min(...children.map(element => Number(element.view?.z || 1)));
  container.view.z = childFloor - 1;
  children.forEach((element, index) => { element.parentId = container.parentId || ""; element.view.z = Math.max(Number(element.view?.z || 1), container.view.z + index + 1); });
  diagram.relationships.forEach(relationship => {
    if (relationship.parentId !== containerId) return;
    relationship.parentId = container.parentId || "";
    relationship.concurrentRegion = -1;
    relationship.z = Math.max(Number(relationship.z || 0), container.view.z + 0.5);
  });
  container.properties ||= {};
  container.properties.containsElements = false;
  container.properties.renderBehindContents = true;
  delete container.properties.concurrentRegions;
  delete container.properties.concurrentSeparatorOffsets;
  diagram.elements.forEach(element => {
    element.properties ||= {};
    element.properties.containsElements = diagram.elements.some(candidate => candidate.parentId === element.id);
  });
  return { containerId, childIds };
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
