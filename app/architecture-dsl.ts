import { createElement, createRelationship, UML_ELEMENT_KINDS, UML_RELATIONSHIP_KINDS } from "./uml-core.js";

const identifierPattern = "[A-Za-z][A-Za-z0-9_.-]*";
const aliasPattern = "[A-Za-z][A-Za-z0-9_-]*";
const sidePattern = "top|right|bottom|left";
const elementAliases = { node: "deploymentNode", executable: "executableSoftware", usecase: "useCase", abstractclass: "abstractClass", datatype: "dataType" };
const relationshipAliases = { interface: "interfaceConnector" };
const plantElementKeywords = [...new Set([...UML_ELEMENT_KINDS, "abstract class", "enum", "interface", "node", "executable", "participant", "usecase"])]
  .sort((left, right) => right.length - left.length)
  .map(keyword => keyword.replace(/\s+/g, "\\s+"))
  .join("|");
const plantElementDeclarationPattern = new RegExp(`^(${plantElementKeywords})\\s+(?:"([^"]+)"|\\[([^\\]]+)\\]|([A-Za-z][A-Za-z0-9_.-]*))(?:\\s+as\\s+([A-Za-z][A-Za-z0-9_.-]*))?(?:\\s+<<([^>]+)>>)?\\s*(\\{)?$`, "i");
const plantBracketComponentPattern = /^\[([^\]]+)\](?:\s+as\s+([A-Za-z][A-Za-z0-9_.-]*))?$/;
const relationshipOperators = {
  "--": "association",
  "<-->": "doubleArrow",
  "->": "dependency",
  "-->": "dependency",
  "..>": "dependency",
  "--|>": "generalization",
  "..|>": "realization",
  "o--": "aggregation",
  "*--": "composition"
};

export class ArchitectureDslError extends Error {
  line: number;

  constructor(message: string, line: number) {
    super(`Line ${line}: ${message}`);
    this.name = "ArchitectureDslError";
    this.line = line;
  }
}

function quote(value = "") {
  return `"${String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n")}"`;
}

function unquote(value = "") {
  try { return JSON.parse(value); } catch { return value.slice(1, -1); }
}

function normalizeElementKind(keyword: string) {
  const direct = UML_ELEMENT_KINDS.find(kind => kind.toLowerCase() === keyword.toLowerCase());
  return direct || elementAliases[keyword.toLowerCase()];
}

function normalizeRelationshipKind(keyword: string) {
  const direct = UML_RELATIONSHIP_KINDS.find(kind => kind.toLowerCase() === keyword.toLowerCase());
  return direct || relationshipAliases[keyword.toLowerCase()];
}

function sourceElementKind(kind: string) {
  return kind === "deploymentNode" ? "node" : kind === "executableSoftware" ? "executable" : kind;
}

function sourceRelationshipKind(kind: string) {
  return kind === "interfaceConnector" ? "interface" : kind;
}

function isComment(line: string) {
  const text = line.trim();
  return text.startsWith("#") || text.startsWith("'");
}

function asasBitsDirectives(source: string) {
  const directives: Array<{ line: number; scope: string; key: string; value: any }> = [];
  String(source || "").split(/\r?\n/).forEach((line, index) => {
    const match = line.trim().match(/^'\s*@asasbits\.(diagram|element|edge)\s+([^\s]+)\s+(.+)$/i);
    const diagramMatch = line.trim().match(/^'\s*@asasbits\.diagram\s+(.+)$/i);
    if (!match && !diagramMatch) return;
    try {
      if (diagramMatch) directives.push({ line: index + 1, scope: "diagram", key: "diagram", value: JSON.parse(diagramMatch[1]) });
      else directives.push({ line: index + 1, scope: match![1].toLowerCase(), key: match![2], value: JSON.parse(match![3]) });
    } catch {
      throw new ArchitectureDslError("Malformed AsasBits metadata directive", index + 1);
    }
  });
  return directives;
}

function applyAsasBitsDirectives(diagram, source: string) {
  const directives = asasBitsDirectives(source);
  const diagramDirective = directives.find(item => item.scope === "diagram")?.value;
  if (diagramDirective && typeof diagramDirective === "object") {
    if (typeof diagramDirective.id === "string") diagram.id = diagramDirective.id;
    if (typeof diagramDirective.type === "string") diagram.type = diagramDirective.type;
    if (diagramDirective.view && typeof diagramDirective.view === "object") diagram.view = { ...diagram.view, ...structuredClone(diagramDirective.view), style: { ...(diagram.view?.style || {}), ...(diagramDirective.view.style || {}) } };
    if (Array.isArray(diagramDirective.layers)) diagram.layers = structuredClone(diagramDirective.layers);
    if (Array.isArray(diagramDirective.groups)) diagram.groups = structuredClone(diagramDirective.groups);
    if (typeof diagramDirective.activeLayerId === "string") diagram.activeLayerId = diagramDirective.activeLayerId;
    diagram.primary = Boolean(diagramDirective.primary);
  }
  const byAlias = new Map<string, any>(diagram.elements.map(element => [String(element.taggedValues?.alias || "").toLowerCase(), element]));
  const replacedIds = new Map<string, string>();
  const claimedDirectiveElements = new Set<any>();
  const plantUmlContainmentIsCanonical = diagram.sourceFormat === "plantuml-asasbits-v1";
  directives.filter(item => item.scope === "element").forEach(item => {
    let element = byAlias.get(item.key.toLowerCase());
    // [*] has no alias in PlantUML. Match its lossless directive to the next
    // unclaimed pseudostate so stable IDs and authored aliases survive.
    if (!element && ["initialState", "finalState", "start", "end"].includes(item.value?.kind)) {
      element = diagram.elements.find(candidate => candidate.kind === item.value.kind && !claimedDirectiveElements.has(candidate));
    }
    if (!element || !item.value || typeof item.value !== "object") return;
    claimedDirectiveElements.add(element);
    if (typeof item.value.id === "string") { replacedIds.set(element.id, item.value.id); element.id = item.value.id; }
    element.taggedValues ||= {}; element.taggedValues.alias = item.key;
    // Visible DSL text is canonical. Metadata may restore the otherwise
    // unaddressable display name of PlantUML [*] pseudostates only.
    if (typeof item.value.name === "string" && ["initialState", "finalState", "start", "end"].includes(element.kind)) element.name = item.value.name;
    if (typeof item.value.kind === "string") element.kind = item.value.kind;
    if (item.value.view && typeof item.value.view === "object") element.view = { ...element.view, ...structuredClone(item.value.view), style: { ...(element.view?.style || {}), ...(item.value.view.style || {}) } };
    if (typeof item.value.layerId === "string") element.layerId = item.value.layerId;
    // In PlantUML documents the visible brace structure is the canonical
    // containment model. Keeping an older metadata parent here would make a
    // DSL move appear to succeed while leaving the canvas in its old parent.
    if (!plantUmlContainmentIsCanonical && typeof item.value.parentId === "string") element.parentId = item.value.parentId;
  });
  const elementDirectiveOrder = new Map(directives.filter(item => item.scope === "element").map((item, index) => [item.key.toLowerCase(), index]));
  diagram.elements.sort((left, right) => (elementDirectiveOrder.get(String(left.taggedValues?.alias || "").toLowerCase()) ?? Number.MAX_SAFE_INTEGER) - (elementDirectiveOrder.get(String(right.taggedValues?.alias || "").toLowerCase()) ?? Number.MAX_SAFE_INTEGER));
  diagram.elements.forEach(element => { if (element.parentId) element.parentId = replacedIds.get(element.parentId) || element.parentId; });
  diagram.relationships.forEach(relationship => { relationship.source = replacedIds.get(relationship.source) || relationship.source; relationship.target = replacedIds.get(relationship.target) || relationship.target; if (relationship.parentId) relationship.parentId = replacedIds.get(relationship.parentId) || relationship.parentId; });
  diagram.modelElementIds = diagram.elements.map(element => element.id);
  const edgeDirectives = directives.filter(item => item.scope === "edge");
  edgeDirectives.forEach((item, index) => {
    const relationship = diagram.relationships[index]; if (!relationship || !item.value || typeof item.value !== "object") return;
    if (typeof item.value.id === "string") relationship.id = item.value.id;
    if (typeof item.value.kind === "string" && normalizeRelationshipKind(item.value.kind)) relationship.kind = item.value.kind;
    if (item.value.route && typeof item.value.route === "object") relationship.route = { ...relationship.route, ...structuredClone(item.value.route) };
    if (item.value.style && typeof item.value.style === "object") relationship.style = { ...(relationship.style || {}), ...structuredClone(item.value.style) };
    if (typeof item.value.layerId === "string") relationship.layerId = item.value.layerId;
    if (Number.isFinite(item.value.z)) relationship.z = Number(item.value.z);
    if (!plantUmlContainmentIsCanonical && typeof item.value.parentId === "string") relationship.parentId = item.value.parentId;
    if (Number.isInteger(item.value.concurrentRegion)) relationship.concurrentRegion = item.value.concurrentRegion;
  });
  return diagram;
}

function withAsasBitsDirectives(source: string, diagram) {
  const aliasById = new Map(diagram.elements.map((element, index) => [element.id, String(element.taggedValues?.alias || `E${index + 1}`)]));
  const directives = [
    `' @asasbits.diagram ${JSON.stringify({ id: diagram.id, type: diagram.type, primary: Boolean(diagram.primary), view: diagram.view, layers: diagram.layers || [], groups: diagram.groups || [], activeLayerId: diagram.activeLayerId || "" })}`,
    ...diagram.elements.map(element => `' @asasbits.element ${aliasById.get(element.id)} ${JSON.stringify({ id: element.id, kind: element.kind, name: element.name, view: element.view, layerId: element.layerId || "", parentId: element.parentId || "" })}`),
    ...diagram.relationships.map(relationship => `' @asasbits.edge ${relationship.id} ${JSON.stringify({ id: relationship.id, kind: relationship.kind, route: relationship.route, style: relationship.style || {}, z: Number(relationship.z || 0), layerId: relationship.layerId || "", parentId: relationship.parentId || "", concurrentRegion: Number.isInteger(relationship.concurrentRegion) ? relationship.concurrentRegion : -1 })}`)
  ];
  const lines = source.split(/\r?\n/);
  let end = lines.length - 1;
  while (end >= 0 && !/^\s*(?:@enduml|})\s*$/i.test(lines[end])) end--;
  lines.splice(end < 0 ? lines.length : end, 0, "", ...directives);
  return lines.join("\n");
}

function defaultPosition(index: number) {
  return { x: 120 + (index % 3) * 280, y: 120 + Math.floor(index / 3) * 180 };
}

function existingElementByAlias(diagram, alias: string) {
  return diagram?.elements?.find(element => String(element.taggedValues?.alias || "").toLowerCase() === alias.toLowerCase());
}

function parseElement(lines: string[], start: number, existingDiagram, placementIndex: number) {
  const raw = lines[start].trim();
  const simple = raw.match(new RegExp(`^(${identifierPattern})\\s+("(?:\\\\.|[^"\\\\])*")\\s+as\\s+(${aliasPattern})\\s*(\\{)?$`, "i"));
  const legacy = raw.match(new RegExp(`^(${identifierPattern})\\s+(${aliasPattern})\\s+("(?:\\\\.|[^"\\\\])*")(?:\\s+at\\s+(-?\\d+(?:\\.\\d+)?)\\s*,\\s*(-?\\d+(?:\\.\\d+)?))?(?:\\s+size\\s+(\\d+(?:\\.\\d+)?)\\s*,\\s*(\\d+(?:\\.\\d+)?))?\\s*(\\{)?$`, "i"));
  const match = simple || legacy;
  if (!match) return null;
  const kind = normalizeElementKind(match[1]);
  if (!kind) return null;
  const alias = simple ? match[3] : match[2];
  const name = simple ? match[2] : match[3];
  const hasBlock = simple ? match[4] : match[8];
  const prior = existingElementByAlias(existingDiagram, alias);
  const fallback = defaultPosition(placementIndex);
  const x = legacy?.[4] === undefined ? prior?.view?.x ?? fallback.x : Number(legacy[4]);
  const y = legacy?.[5] === undefined ? prior?.view?.y ?? fallback.y : Number(legacy[5]);
  const element = createElement(kind, unquote(name), x, y, legacy?.[6] === undefined ? prior?.view?.width : Number(legacy[6]), legacy?.[7] === undefined ? prior?.view?.height : Number(legacy[7]));
  if (prior?.id) element.id = prior.id;
  if (prior?.view) element.view = structuredClone(prior.view);
  element.taggedValues.alias = alias;
  if (!hasBlock) return { element, end: start };

  element.properties.attributes = [];
  element.properties.operations = [];
  element.properties.constraints = [];
  element.properties.behavior = [];
  for (let index = start + 1; index < lines.length; index++) {
    const line = lines[index].trim();
    if (!line || isComment(line)) continue;
    if (line === "}") return { element, end: index };
    const property = line.match(/^(stereotype|attribute|operation|documentation|doc|body)\s+("(?:\\.|[^"\\])*")$/i);
    const constraint = line.match(/^constraint\s+("(?:\\.|[^"\\])*")\s*\{$/i);
    const textScale = line.match(/^textScale\s+(\d+(?:\.\d+)?)$/i);
    const behaviorProperty = line.match(/^(entry|exit|do)\s+.+$/i);
    const stereotype = line.match(/^<<(.+)>>$/);
    const member = line.match(/^([+\-#~]?\s*[A-Za-z_][^{}]*)$/);
    if (property) {
      const value = unquote(property[2]);
      const key = property[1].toLowerCase() === "doc" ? "documentation" : property[1].toLowerCase();
      if (key === "stereotype") element.stereotype = value;
      else if (key === "attribute") element.properties.attributes.push(value);
      else if (key === "operation") element.properties.operations.push(value);
      else element.properties[key] = value;
      continue;
    }
    if (constraint) {
      const name = unquote(constraint[1]);
      const previous = prior?.properties?.constraints?.find(item => item.name === name) || prior?.properties?.constraints?.[element.properties.constraints.length];
      const rule = { id: previous?.id || crypto.randomUUID(), name, assertion: "", severity: "error", message: "" };
      let closed = false;
      for (let ruleIndex = index + 1; ruleIndex < lines.length; ruleIndex++) {
        const ruleLine = lines[ruleIndex].trim();
        if (!ruleLine || isComment(ruleLine)) continue;
        if (ruleLine === "}") { index = ruleIndex; closed = true; break; }
        const ruleProperty = ruleLine.match(/^(assert|severity|message)\s+("(?:\\.|[^"\\])*")$/i);
        if (!ruleProperty) throw new ArchitectureDslError("Expected assert, severity, or message in component constraint", ruleIndex + 1);
        const key = ruleProperty[1].toLowerCase() === "assert" ? "assertion" : ruleProperty[1].toLowerCase();
        rule[key] = unquote(ruleProperty[2]);
      }
      if (!closed) throw new ArchitectureDslError(`Constraint ${name} is missing a closing brace`, index + 1);
      element.properties.constraints.push(rule);
      continue;
    }
    if (behaviorProperty) { element.properties.behavior.push(line); continue; }
    if (stereotype) { element.stereotype = stereotype[1].trim(); continue; }
    if (member) {
      (member[1].includes("(") ? element.properties.operations : element.properties.attributes).push(member[1]);
      continue;
    }
    if (textScale) {
      element.view.style.textScale = Number(textScale[1]);
      continue;
    }
    throw new ArchitectureDslError("Unsupported element property", index + 1);
  }
  throw new ArchitectureDslError(`Element ${alias} is missing a closing brace`, start + 1);
}

function parseEndpoint(value: string) {
  const match = value.match(new RegExp(`^(${aliasPattern})(?:\\.(${sidePattern}))?$`, "i"));
  return match ? { alias: match[1], side: (match[2] || "").toLowerCase() } : null;
}

function parseRelationship(line: string, lineNumber: number) {
  const legacy = line.match(new RegExp(`^(${identifierPattern})\\s+(${aliasPattern})\\s+("(?:\\\\.|[^"\\\\])*")\\s+from\\s+(${aliasPattern})(?:\\.(${sidePattern}))?\\s+to\\s+(${aliasPattern})(?:\\.(${sidePattern}))?$`, "i"));
  if (legacy) {
    const kind = normalizeRelationshipKind(legacy[1]);
    if (!kind) return null;
    return { line: lineNumber, kind, authoredAlias: legacy[2], label: unquote(legacy[3]), sourceAlias: legacy[4], sourceSide: (legacy[5] || "").toLowerCase(), targetAlias: legacy[6], targetSide: (legacy[7] || "").toLowerCase() };
  }
  let rest = line;
  let explicitKind = "";
  const firstWord = line.match(new RegExp(`^(${identifierPattern})\\s+(.+)$`));
  const candidateKind = firstWord ? normalizeRelationshipKind(firstWord[1]) : "";
  if (candidateKind) { explicitKind = candidateKind; rest = firstWord[2]; }
  const match = rest.match(new RegExp(`^(${aliasPattern}(?:\\.(?:${sidePattern}))?)\\s+(<-->|--\\|>|\\.\\.\\|>|-->|\\.\\.>|o--|\\*--|--|->)\\s+(${aliasPattern}(?:\\.(?:${sidePattern}))?)(?:\\s*:\\s*(.+))?$`, "i"));
  if (!match) return null;
  const source = parseEndpoint(match[1]);
  const target = parseEndpoint(match[3]);
  if (!source || !target) return null;
  const rawLabel = (match[4] || "").trim();
  const label = rawLabel.startsWith('"') ? unquote(rawLabel) : rawLabel;
  return { line: lineNumber, kind: explicitKind || relationshipOperators[match[2]], authoredAlias: "", label, sourceAlias: source.alias, sourceSide: source.side, targetAlias: target.alias, targetSide: target.side };
}

function isBehaviorDeclaration(line: string) {
  return /^(?:variable|constant|clock|event|resource|assumption|guarantee|invariant)\b/i.test(line)
    || /^(?:bounds|architectureLimits)\s*\{$/i.test(line);
}

function skipBehaviorBlock(lines: string[], start: number) {
  if (!lines[start].trim().endsWith("{")) return start;
  let depth = 0;
  for (let index = start; index < lines.length; index++) {
    depth += (lines[index].match(/\{/g) || []).length;
    depth -= (lines[index].match(/\}/g) || []).length;
    if (depth === 0) return index;
  }
  throw new ArchitectureDslError("Behavior block is missing a closing brace", start + 1);
}

function inferDiagramType(elements) {
  const kinds = new Set(elements.map(element => element.kind));
  if (["activity", "activityObject", "activityFrame", "decision", "merge", "forkJoin", "swimlane", "interruptibleRegion", "signalSend", "signalReceive", "guard", "start", "end"].some(kind => kinds.has(kind))) return "activity";
  if (["state", "initialState", "finalState"].some(kind => kinds.has(kind))) return "state";
  if (["actor", "useCase", "boundary", "control", "entity"].some(kind => kinds.has(kind))) return "useCase";
  if (["class", "abstractClass", "enumeration", "dataType", "object"].some(kind => kinds.has(kind))) return "class";
  if (["deploymentNode", "artifact", "process", "thread", "task", "executableSoftware"].some(kind => kinds.has(kind))) return "deployment";
  return "component";
}

function parseLegacyArchitectureDsl(source: string, existingDiagram = null) {
  const lines = String(source || "").split(/\r?\n/);
  const firstContent = lines.findIndex(line => line.trim() && !isComment(line));
  if (firstContent < 0) throw new ArchitectureDslError("Expected a UML diagram declaration", 1);
  const header = lines[firstContent].trim().match(new RegExp(`^(?:uml|diagram)(?:\\s+(${identifierPattern}))?\\s+("(?:\\\\.|[^"\\\\])*")\\s*\\{$`, "i"));
  if (!header) throw new ArchitectureDslError('Expected: diagram "Diagram name" {', firstContent + 1);
  const diagram = {
    id: existingDiagram?.id || crypto.randomUUID(),
    type: header[1] || existingDiagram?.type || "component",
    name: unquote(header[2]),
    modelElementIds: [],
    elements: [],
    relationships: [],
    properties: structuredClone(existingDiagram?.properties || { constraints: [] }),
    behaviorDeclarations: [],
    view: structuredClone(existingDiagram?.view || { viewport: { x: 0, y: 0, zoom: 1 }, style: { theme: "asasbits", grid: true, layoutMode: "left-right" }, nodes: {}, edges: {} }),
    validationStatus: "unchecked",
    revision: (existingDiagram?.revision || 0) + 1,
    source: String(source || "")
  };
  const aliases = new Map<string, string>();
  const relationshipRows = [];
  let closed = false;
  for (let index = firstContent + 1; index < lines.length; index++) {
    const line = lines[index].trim();
    if (!line || isComment(line)) continue;
    if (line === "}") { closed = true; break; }
    const parsedElement = parseElement(lines, index, existingDiagram, diagram.elements.length);
    if (parsedElement) {
      const alias = parsedElement.element.taggedValues.alias;
      if (aliases.has(alias.toLowerCase())) throw new ArchitectureDslError(`Duplicate element alias ${alias}`, index + 1);
      aliases.set(alias.toLowerCase(), parsedElement.element.id);
      diagram.elements.push(parsedElement.element);
      index = parsedElement.end;
      continue;
    }
    const relationshipBlock = line.endsWith("{") ? line.slice(0, -1).trim() : line;
    const relationship = parseRelationship(relationshipBlock, index + 1);
    if (relationship) {
      if (line.endsWith("{")) {
        const end = skipBehaviorBlock(lines, index);
        (relationship as any).behavior = lines.slice(index + 1, end).map(value => value.trim()).filter(value => value && !isComment(value));
        index = end;
      }
      relationshipRows.push(relationship);
      continue;
    }
    if (isBehaviorDeclaration(line)) {
      const end = skipBehaviorBlock(lines, index);
      diagram.behaviorDeclarations.push(lines.slice(index, end + 1).map(value => value.trim()).join("\n"));
      index = end;
      continue;
    }
    throw new ArchitectureDslError("Expected a UML entity or relationship declaration", index + 1);
  }
  if (!closed) throw new ArchitectureDslError("Diagram is missing a closing brace", lines.length);
  if (!header[1]) diagram.type = inferDiagramType(diagram.elements);
  diagram.modelElementIds = diagram.elements.map(element => element.id);
  const existingRelationships = existingDiagram?.relationships || [];
  for (const row of relationshipRows) {
    const sourceId = aliases.get(row.sourceAlias.toLowerCase());
    const targetId = aliases.get(row.targetAlias.toLowerCase());
    if (!sourceId) throw new ArchitectureDslError(`Unknown source element ${row.sourceAlias}`, row.line);
    if (!targetId) throw new ArchitectureDslError(`Unknown target element ${row.targetAlias}`, row.line);
    const relationship = createRelationship(row.kind, sourceId, targetId, row.label);
    const prior = existingRelationships.find(rel => row.authoredAlias ? String(rel.taggedValues?.alias || "").toLowerCase() === row.authoredAlias.toLowerCase() : rel.kind === row.kind && rel.source === sourceId && rel.target === targetId);
    if (prior?.id) relationship.id = prior.id;
    relationship.taggedValues = { ...(prior?.taggedValues || {}), alias: row.authoredAlias || prior?.taggedValues?.alias || `R${diagram.relationships.length + 1}` };
    if (row.behavior?.length) relationship.taggedValues.behavior = row.behavior;
    relationship.route = structuredClone(prior?.route || relationship.route);
    if (row.sourceSide) relationship.route.sourceSide = row.sourceSide;
    if (row.targetSide) relationship.route.targetSide = row.targetSide;
    diagram.relationships.push(relationship);
  }
  return diagram;
}

type PlantRelationship = { source: string; target: string; operator: string; label: string; kind: string; behavior?: string[]; behaviorId?: string };

const PROFESSIONAL_PLANTUML_THEMES = {
  plain: { background: "#ffffff", elementFill: "#ffffff", packageFill: "#ffffff", stroke: "#334155", text: "#172033", line: "#475569", accent: "#2563eb" },
  spacelab: { background: "#f7f9fc", elementFill: "#ffffff", packageFill: "#f8fafc", stroke: "#3c4b64", text: "#172033", line: "#52627a", accent: "#2f6fbb" },
  cerulean: { background: "#f5faff", elementFill: "#ffffff", packageFill: "#edf7ff", stroke: "#2f5f82", text: "#123047", line: "#39749d", accent: "#0b83c9" },
  materia: { background: "#f7f8fa", elementFill: "#ffffff", packageFill: "#f3f6f8", stroke: "#455a64", text: "#263238", line: "#607d8b", accent: "#009688" },
  superhero: { background: "#202b38", elementFill: "#2b3a4a", packageFill: "#253342", stroke: "#91a4b7", text: "#f3f7fb", line: "#a9bac9", accent: "#4fb3ff" }
};

function professionalPlantUmlProfile(lines: string[], first: number, last: number) {
  const profile: any = { theme: "plain", direction: "TB", engine: "graphviz", nodeSpacing: 32, rankSpacing: 70, lineType: "rounded-orthogonal", shadowing: false, roundCorner: 6, componentStyle: "uml2" };
  const directives: string[] = []; const skip = new Set<number>();
  const safeColor = value => /^#[0-9a-f]{3,8}$/i.test(value) || /^(?:white|black|transparent|gray|grey|navy|blue|teal|green|red|orange|yellow)$/i.test(value) ? value : "";
  const applySetting = (key, rawValue, scope = "") => {
    const value = String(rawValue || "").trim().replace(/^"|"$/g, ""); const lower = key.toLowerCase();
    const scoped = String(scope).toLowerCase();
    if (lower === "backgroundcolor" && safeColor(value)) {
      if (/component|element/.test(scoped)) profile.elementFill = value;
      else if (/package/.test(scoped)) profile.packageFill = value;
      else profile.background = value;
    }
    if (lower === "componentbackgroundcolor" && safeColor(value)) profile.elementFill = value;
    if (lower === "packagebackgroundcolor" && safeColor(value)) profile.packageFill = value;
    if ((lower === "bordercolor" || lower === "linecolor") && safeColor(value) && !/arrow|relationship/.test(scoped)) profile.stroke = value;
    if ((lower === "componentbordercolor" || lower === "packagebordercolor") && safeColor(value)) profile.stroke = value;
    if ((lower === "arrowcolor" || lower === "linecolor" && /arrow|relationship/.test(scoped)) && safeColor(value)) profile.line = value;
    if ((lower === "defaultfontcolor" || lower === "fontcolor") && safeColor(value)) profile.text = value;
    if (lower === "nodesep" && Number.isFinite(Number(value))) profile.nodeSpacing = Math.max(12, Math.min(180, Number(value)));
    if (lower === "ranksep" && Number.isFinite(Number(value))) profile.rankSpacing = Math.max(24, Math.min(300, Number(value)));
    if (lower === "linetype" && /^(?:ortho|polyline|curved)$/i.test(value)) profile.lineType = value.toLowerCase() === "ortho" ? "rounded-orthogonal" : value.toLowerCase() === "polyline" ? "straight" : "curved";
    if (lower === "shadowing") profile.shadowing = /^(?:true|yes|on)$/i.test(value);
    if (lower === "roundcorner" && Number.isFinite(Number(value))) profile.roundCorner = Math.max(0, Math.min(40, Number(value)));
    if (lower === "componentstyle" && /^(?:uml1|uml2|rectangle)$/i.test(value)) profile.componentStyle = value.toLowerCase();
  };
  for (let index = first + 1; index < last; index++) {
    const text = lines[index].trim();
    if (!text || isComment(text)) continue;
    const direction = text.match(/^(left to right|right to left|top to bottom|bottom to top)\s+direction$/i);
    if (direction) { profile.direction = ({ "left to right": "LR", "right to left": "RL", "top to bottom": "TB", "bottom to top": "BT" } as any)[direction[1].toLowerCase()]; directives.push(text); skip.add(index); continue; }
    const theme = text.match(/^!theme\s+([A-Za-z0-9_-]+)\s*$/i);
    if (theme) { profile.theme = theme[1].toLowerCase(); directives.push(text); skip.add(index); continue; }
    const pragma = text.match(/^!pragma\s+layout\s+([A-Za-z0-9_-]+)\s*$/i);
    if (pragma) { profile.engine = pragma[1].toLowerCase(); directives.push(text); skip.add(index); continue; }
    const skinparam = text.match(/^skinparam\s+([A-Za-z][A-Za-z0-9]*)\s+(.+)$/i);
    if (skinparam && !text.endsWith("{")) { applySetting(skinparam[1], skinparam[2]); directives.push(text); skip.add(index); continue; }
    if (/^(?:skinparam\s+[A-Za-z][A-Za-z0-9]*\s*\{|<style>\s*)$/i.test(text)) {
      const styleBlock = /^<style>/i.test(text); const closing = styleBlock ? /^<\/style>$/i : /^}$/; const block = [lines[index].trimEnd()]; skip.add(index);
      let scope = styleBlock ? "" : text.match(/^skinparam\s+([A-Za-z][A-Za-z0-9]*)/i)?.[1] || "";
      for (let blockIndex = index + 1; blockIndex < last; blockIndex++) {
        const blockText = lines[blockIndex].trim(); block.push(lines[blockIndex].trimEnd()); skip.add(blockIndex);
        const selector = blockText.match(/^([A-Za-z][A-Za-z0-9]*)\s*\{$/); if (styleBlock && selector) scope = selector[1];
        const setting = blockText.match(/^([A-Za-z][A-Za-z0-9]*)\s*(?::|\s)\s*([^;{}]+);?$/); if (setting) applySetting(setting[1], setting[2], scope);
        if (closing.test(blockText)) { index = blockIndex; break; }
      }
      directives.push(block.join("\n")); continue;
    }
    if (/^(?:hide|show|scale)\b/i.test(text)) { directives.push(text); skip.add(index); }
  }
  const palette = PROFESSIONAL_PLANTUML_THEMES[profile.theme] || PROFESSIONAL_PLANTUML_THEMES.plain;
  const requested = { ...profile };
  Object.assign(profile, palette, requested, { background: requested.background || palette.background, line: requested.line || palette.line, text: requested.text || palette.text });
  return { profile, directives, skip };
}

function plantAlias(value: string) {
  return value.trim().replace(/^"|"$/g, "").replace(/[^A-Za-z0-9_-]/g, "_");
}

function expandCompactPlantUml(source: string) {
  if (!/@startuml\s+(?:(?:top|left)\s+to\s+(?:bottom|right)\s+direction|component\b|package\b)/i.test(source)) return source;
  let rest = String(source).trim(); const statements: string[] = [];
  const take = (pattern: RegExp) => { const match = rest.match(pattern); if (!match) return ""; rest = rest.slice(match[0].length).trimStart(); return match[0].trim(); };
  while (rest) {
    let statement = "";
    if ((statement = take(/^@startuml\b/i))) statements.push(statement);
    else if ((statement = take(/^@enduml\b/i))) statements.push(statement);
    else if ((statement = take(/^(?:top\s+to\s+bottom|left\s+to\s+right)\s+direction\b/i))) statements.push(statement);
    else if ((statement = take(/^package\s+(?:"[^"]+"|[A-Za-z][A-Za-z0-9_.-]*)(?:\s+as\s+[A-Za-z][A-Za-z0-9_.-]*)?\s*\{/i))) statements.push(statement);
    else if ((statement = take(/^component\s+(?:"[^"]+"|[A-Za-z][A-Za-z0-9_.-]*)(?:\s+as\s+[A-Za-z][A-Za-z0-9_.-]*)?/i))) statements.push(statement);
    else {
      const note = rest.match(/^note\s+(right|left|top|bottom)\s+of\s+([A-Za-z][A-Za-z0-9_.-]*)\s+([\s\S]*?)\s+end\s+note\b/i);
      if (note) { statements.push(`note ${note[1]} of ${note[2]}`, note[3].trim(), "end note"); rest = rest.slice(note[0].length).trimStart(); }
      else if (rest.startsWith("}")) { statements.push("}"); rest = rest.slice(1).trimStart(); }
      else {
        const relationship = take(/^[A-Za-z][A-Za-z0-9_.-]*\s*(?:-->|<--|->|<-|\.\.>|<\.\.|--|o--|--o|\*--|--\*)\s*[A-Za-z][A-Za-z0-9_.-]*/i);
        if (relationship) statements.push(relationship);
        else return source;
      }
    }
  }
  return statements.join("\n");
}

function plantBlockContainsNestedElement(lines: string[], start: number, last: number) {
  let depth = 1;
  for (let index = start + 1; index < last && depth > 0; index++) {
    const text = lines[index].trim();
    if (!text || isComment(text)) continue;
    if (depth === 1 && (plantElementDeclarationPattern.test(text) || plantBracketComponentPattern.test(text))) return true;
    depth += (text.match(/\{/g) || []).length;
    depth -= (text.match(/\}/g) || []).length;
  }
  return false;
}

function isPlantElementDetail(text: string) {
  return /^(?:stereotype|attribute|operation|documentation|doc|body)\s+"(?:\\.|[^"\\])*"$/i.test(text)
    || /^textScale\s+\d+(?:\.\d+)?$/i.test(text)
    || /^(?:entry|exit|do)\s+.+$/i.test(text)
    || /^<<.+>>$/.test(text)
    || /^[+\-#~]?\s*[A-Za-z_][^{}]*$/.test(text);
}

function parsePlantUmlDsl(source: string, existingDiagram = null) {
  const rawLines = expandCompactPlantUml(String(source || "")).split(/\r?\n/);
  const first = rawLines.findIndex(line => line.trim() && !isComment(line));
  if (first < 0 || !/^@startuml(?:\s+.*)?$/i.test(rawLines[first].trim())) throw new ArchitectureDslError("Expected @startuml", Math.max(1, first + 1));
  let last = -1;
  for (let index = rawLines.length - 1; index >= 0; index--) if (/^@enduml\s*$/i.test(rawLines[index].trim())) { last = index; break; }
  if (last < 0) throw new ArchitectureDslError("PlantUML document is missing @enduml", rawLines.length);
  const rendering = professionalPlantUmlProfile(rawLines, first, last);

  let name = "UML diagram";
  const declarations: string[] = [];
  const declarationAliases: string[] = [];
  const declarationDetails = new Map<string, string[]>();
  const relationships: PlantRelationship[] = [];
  const simulation: string[] = [];
  const elementAliases = new Set<string>();
  const initialAliases = new Set<string>();
  const finalAliases = new Set<string>();
  const participants = new Set<string>();
  const noteTargets = new Map<string, { targetAlias: string; placement: string }>();
  let noteIndex = 0;
  const containerStack: string[] = [];
  const parentByAlias = new Map<string, string>();
  const regionIndexByContainer = new Map<string, number>();
  const regionByAlias = new Map<string, { containerAlias: string; index: number }>();
  const regionContentCount = new Map<string, number>();
  const behaviorByKey = new Map<string, { id: string; lines: string[] }[]>();
  const inferredSimulationNames = new Set<string>();
  let activityCurrent = "";
  let activityIndex = 0;
  const activityStack: Array<{ decision: string; branchEnd: string }> = [];
  const addElement = (kind: string, display: string, alias: string) => {
    if (elementAliases.has(alias.toLowerCase())) return;
    elementAliases.add(alias.toLowerCase());
    declarations.push(`${kind} ${quote(display)} as ${alias}`);
    declarationAliases.push(alias.toLowerCase());
    const parentAlias = containerStack.at(-1);
    if (parentAlias) {
      parentByAlias.set(alias.toLowerCase(), parentAlias);
      const index = regionIndexByContainer.get(parentAlias.toLowerCase()) || 0;
      regionByAlias.set(alias.toLowerCase(), { containerAlias: parentAlias, index });
      const regionKey = `${parentAlias.toLowerCase()}:${index}`;
      regionContentCount.set(regionKey, (regionContentCount.get(regionKey) || 0) + 1);
    }
  };
  const addElementDetails = (alias: string, details: string[]) => {
    if (!details.length) return;
    const key = alias.toLowerCase();
    declarationDetails.set(key, [...(declarationDetails.get(key) || []), ...details]);
  };
  const addFlow = (sourceAlias: string, targetAlias: string, label = "", kind = "controlFlow", operator = "-->") => {
    const containerAlias = containerStack.at(-1) || "";
    relationships.push({ source: sourceAlias, target: targetAlias, operator, label, kind, parentAlias: containerAlias, regionIndex: containerAlias ? regionIndexByContainer.get(containerAlias.toLowerCase()) || 0 : -1 } as any);
    if (containerAlias) {
      const regionKey = `${containerAlias.toLowerCase()}:${regionIndexByContainer.get(containerAlias.toLowerCase()) || 0}`;
      regionContentCount.set(regionKey, (regionContentCount.get(regionKey) || 0) + 1);
    }
  };
  const inferSimulationDeclarationsFromNote = (body: string[]) => {
    if (!body.some(line => /^\s*Variables\s*\/\s*Guards\s*$/i.test(line))) return;
    body.forEach(raw => {
      const line = raw.trim();
      let match = line.match(/^([A-Za-z_][A-Za-z0-9_.-]*)\s*:\s*(boolean|integer|real|number|string)\s*$/i);
      if (match && !inferredSimulationNames.has(match[1].toLowerCase())) {
        const type = match[2].toLowerCase() === "boolean" ? "boolean" : match[2].toLowerCase() === "string" ? "string" : "number";
        inferredSimulationNames.add(match[1].toLowerCase());
        simulation.push(`variable ${match[1]}: ${type} = ${type === "boolean" ? "false" : type === "number" ? "0" : '""'}`);
        return;
      }
      match = line.match(/^([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(.+)$/);
      if (match && !inferredSimulationNames.has(match[1].toLowerCase())) {
        const value = match[2].trim(); const type = /^(?:true|false)$/i.test(value) ? "boolean" : /^-?\d+(?:\.\d+)?$/.test(value) ? "number" : "string";
        inferredSimulationNames.add(match[1].toLowerCase());
        simulation.push(`constant ${match[1]}: ${type} = ${type === "string" && !/^".*"$/.test(value) ? quote(value) : value}`);
      }
    });
  };
  const guardFromPlantTransitionLabel = (label: string) => {
    const match = String(label || "").match(/(?:^|\s)\[([^\]]+)\]\s*(?:\/.*)?$/);
    return match?.[1]?.trim() || "";
  };
  const ensureEndpoint = (token: string, role: "source" | "target") => {
    if (token !== "[*]") return token;
    const alias = role === "source" ? `ASASBITS_INITIAL_${initialAliases.size + 1}` : `ASASBITS_FINAL_${finalAliases.size + 1}`;
    if (role === "source") {
      initialAliases.add(alias);
      addElement("initialState", "Initial", alias);
    } else {
      finalAliases.add(alias);
      addElement("finalState", "Final", alias);
    }
    return alias;
  };
  const readBlock = (start: number) => {
    const content: string[] = []; let depth = 0;
    for (let index = start; index < last; index++) {
      const text = rawLines[index].trim();
      depth += (text.match(/\{/g) || []).length;
      depth -= (text.match(/\}/g) || []).length;
      if (index > start && depth > 0) content.push(text);
      if (depth === 0) return { content, end: index };
    }
    throw new ArchitectureDslError("Extension block is missing a closing brace", start + 1);
  };

  for (let index = first + 1; index < last; index++) {
    const raw = rawLines[index]; const text = raw.trim();
    if (!text || isComment(text)) continue;
    if (rendering.skip.has(index)) continue;
    if (text === "}") {
      if (!containerStack.length) throw new ArchitectureDslError("Unexpected closing shape brace", index + 1);
      const closingAlias = containerStack.at(-1)!; const closingKey = closingAlias.toLowerCase(); const closingRegion = regionIndexByContainer.get(closingKey) || 0;
      if (closingRegion > 0 && !regionContentCount.get(`${closingKey}:${closingRegion}`)) throw new ArchitectureDslError("Concurrent state region cannot be empty", index + 1);
      containerStack.pop(); continue;
    }
    if (text === "--") {
      const containerAlias = containerStack.at(-1);
      if (!containerAlias) throw new ArchitectureDslError("Concurrent-state separator must be inside a composite state", index + 1);
      const key = containerAlias.toLowerCase();
      const currentRegion = regionIndexByContainer.get(key) || 0;
      if (!regionContentCount.get(`${key}:${currentRegion}`)) throw new ArchitectureDslError("Concurrent state region cannot be empty", index + 1);
      regionIndexByContainer.set(key, currentRegion + 1);
      continue;
    }
    const title = text.match(/^title\s+(.+)$/i);
    if (title) { name = title[1].trim().replace(/^"|"$/g, ""); continue; }
    if (/^simulation\s*\{$/i.test(text)) {
      const block = readBlock(index);
      simulation.push(...block.content.map(line => line.replace(/^architecture\s*\{$/i, "architectureLimits {")));
      index = block.end; continue;
    }
    const behaviorHeader = text.match(/^behavior\s+"([^"]+)"\s+for\s+(\[\*\]|[A-Za-z][A-Za-z0-9_.-]*)\s+(?:-->|->|\.\.>)\s+(\[\*\]|[A-Za-z][A-Za-z0-9_.-]*)\s*\{$/i);
    if (behaviorHeader) {
      const block = readBlock(index);
      const preceding = relationships.at(-1);
      const source = behaviorHeader[2] === "[*]" ? preceding?.source || behaviorHeader[2] : behaviorHeader[2];
      const target = behaviorHeader[3] === "[*]" ? preceding?.target || behaviorHeader[3] : behaviorHeader[3];
      const key = `${source.toLowerCase()}->${target.toLowerCase()}`;
      const list = behaviorByKey.get(key) || []; list.push({ id: behaviorHeader[1], lines: block.content }); behaviorByKey.set(key, list);
      index = block.end; continue;
    }
    const participant = text.match(/^(participant|boundary|control|entity|database|collections|queue)\s+(?:"([^"]+)"|([A-Za-z][A-Za-z0-9_.-]*))(?:\s+as\s+([A-Za-z][A-Za-z0-9_.-]*))?$/i);
    if (participant) {
      const display = participant[2] || participant[3]; const alias = participant[4] || plantAlias(display);
      participants.add(alias.toLowerCase()); addElement("lifeline", display, alias); continue;
    }
    if (/^(activate|deactivate|destroy|autonumber|return)\b/i.test(text)) continue;
    const attachedNote = text.match(/^note\s+(right|left|top|bottom)\s+of\s+([A-Za-z][A-Za-z0-9_.-]*)\s*$/i);
    if (attachedNote) {
      const body: string[] = []; let closed = false;
      for (let noteLine = index + 1; noteLine < last; noteLine++) {
        const content = rawLines[noteLine].trim();
        if (/^end\s+note$/i.test(content)) { index = noteLine; closed = true; break; }
        body.push(rawLines[noteLine].trimEnd());
      }
      if (!closed) throw new ArchitectureDslError("Attached note is missing end note", index + 1);
      inferSimulationDeclarationsFromNote(body);
      const alias = `ASASBITS_NOTE_${++noteIndex}`; addElement("note", body.join("\n").trim() || "Note", alias);
      addElementDetails(alias, [`body ${quote(body.join("\n").trim())}`]);
      noteTargets.set(alias.toLowerCase(), { targetAlias: attachedNote[2], placement: attachedNote[1].toLowerCase() });
      continue;
    }
    const bracketComponent = text.match(/^\[([^\]]+)\](?:\s+as\s+([A-Za-z][A-Za-z0-9_.-]*))?$/);
    if (bracketComponent) {
      const display = bracketComponent[1]; addElement("component", display, bracketComponent[2] || plantAlias(display)); continue;
    }
    const standardElement = text.match(plantElementDeclarationPattern);
    if (standardElement) {
      const keyword = standardElement[1].toLowerCase().replace(/\s+/g, "");
      const display = standardElement[2] || standardElement[3] || standardElement[4];
      const alias = standardElement[5] || plantAlias(display);
      if (elementAliases.has(alias.toLowerCase())) throw new ArchitectureDslError(`Duplicate element alias ${alias}`, index + 1);
      const kind = ({ abstractclass: "abstractClass", enum: "enumeration", usecase: "useCase", interface: "port", participant: "lifeline" } as any)[keyword] || normalizeElementKind(keyword) || keyword;
      addElement(kind, display, alias);
      const properties = standardElement[6] ? [`<<${standardElement[6]}>>`] : [];
      if (standardElement[7] && (kind === "package" || kind === "state" || kind === "compositeState" || plantBlockContainsNestedElement(rawLines, index, last))) {
        containerStack.push(alias);
        regionIndexByContainer.set(alias.toLowerCase(), 0);
      } else if (standardElement[7]) {
        const block = readBlock(index); properties.push(...block.content); index = block.end;
      }
      addElementDetails(alias, properties);
      continue;
    }
    // PlantUML state descriptions and entry/do/exit actions are authored on
    // separate `STATE : text` lines, rather than inside an AsasBits block.
    const stateDescription = text.match(/^([A-Za-z][A-Za-z0-9_.-]*)\s*:\s*(.+)$/);
    if (stateDescription && elementAliases.has(stateDescription[1].toLowerCase())) {
      const details = declarationDetails.get(stateDescription[1].toLowerCase()) || [];
      const value = stateDescription[2].trim();
      if (/^(?:entry|exit|do)\b/i.test(value)) details.push(value);
      else details.push(`body ${quote(value)}`);
      declarationDetails.set(stateDescription[1].toLowerCase(), details);
      continue;
    }
    if (/^start$/i.test(text)) {
      const alias = `ASASBITS_START_${++activityIndex}`; addElement("start", "Start", alias); activityCurrent = alias; continue;
    }
    if (/^(stop|end)$/i.test(text)) {
      const alias = `ASASBITS_END_${++activityIndex}`; addElement("end", "End", alias);
      if (activityCurrent) addFlow(activityCurrent, alias); activityCurrent = alias; continue;
    }
    const action = text.match(/^:([\s\S]+);$/);
    if (action) {
      const alias = `ACTION_${++activityIndex}`; addElement("activity", action[1].trim(), alias);
      if (activityCurrent) addFlow(activityCurrent, alias); activityCurrent = alias; continue;
    }
    const decision = text.match(/^if\s*\((.+)\)\s+then(?:\s*\(([^)]*)\))?/i);
    if (decision) {
      const alias = `DECISION_${++activityIndex}`; addElement("decision", decision[1].trim(), alias);
      if (activityCurrent) addFlow(activityCurrent, alias);
      activityStack.push({ decision: alias, branchEnd: "" }); activityCurrent = alias; continue;
    }
    const elseBranch = text.match(/^else(?:\s*\(([^)]*)\))?/i);
    if (elseBranch && activityStack.length) {
      activityStack.at(-1)!.branchEnd = activityCurrent; activityCurrent = activityStack.at(-1)!.decision; continue;
    }
    if (/^endif$/i.test(text) && activityStack.length) {
      const branch = activityStack.pop()!; const merge = `MERGE_${++activityIndex}`; addElement("merge", "Merge", merge);
      if (branch.branchEnd) addFlow(branch.branchEnd, merge); if (activityCurrent) addFlow(activityCurrent, merge);
      activityCurrent = merge; continue;
    }
    const relationship = text.match(/^(?:(association|directionalAssociation|dependency|generalization|realization|aggregation|composition|interface|delegation|include|extend|controlFlow|objectFlow|interruptFlow|transition|message|synchronousMessage|asynchronousMessage|returnMessage|createMessage|destroyMessage|line|arrow|doubleArrow)\s+)?(\[\*\]|[A-Za-z][A-Za-z0-9_.-]*)\s*(<-->|-->|<--|->|<-|\.\.>|<\.\.|--|--\|>|\|<--|\.\.\|>|\|\.\.|o--|--o|\*--|--\*)\s*(\[\*\]|[A-Za-z][A-Za-z0-9_.-]*)(?:\s*:\s*(.+))?$/i);
    if (relationship) {
      const reverse = ["<--", "<-", "<..", "|<--", "|..", "--o", "--*"].includes(relationship[3]);
      const authoredSource = reverse ? relationship[4] : relationship[2]; const authoredTarget = reverse ? relationship[2] : relationship[4];
      const operator = ({ "<--": "-->", "<-": "->", "<..": "..>", "|<--": "--|>", "|..": "..|>", "--o": "o--", "--*": "*--" } as any)[relationship[3]] || relationship[3];
      const sourceAlias = ensureEndpoint(authoredSource, "source"); const targetAlias = ensureEndpoint(authoredTarget, "target");
      const stateContext = relationship[2] === "[*]" || relationship[4] === "[*]" || declarations.some(line => /^(?:state|initialState|finalState)\b/.test(line));
      if (stateContext) {
        if (!elementAliases.has(sourceAlias.toLowerCase())) addElement("state", sourceAlias, sourceAlias);
        if (!elementAliases.has(targetAlias.toLowerCase())) addElement("state", targetAlias, targetAlias);
      }
      const explicitKind = relationship[1] ? normalizeRelationshipKind(relationship[1]) || relationship[1] : "";
      const isBehavioral = relationship[2] === "[*]" || relationship[4] === "[*]" || elementAliases.has(sourceAlias.toLowerCase()) && elementAliases.has(targetAlias.toLowerCase()) && ([...initialAliases, ...finalAliases].includes(sourceAlias) || [...initialAliases, ...finalAliases].includes(targetAlias) || participants.has(sourceAlias.toLowerCase()) || participants.has(targetAlias.toLowerCase()) || declarations.some(line => /^(?:state|initialState|finalState|activity|start|end|decision|merge)\b/.test(line)));
      const label = (relationship[5] || "").trim();
      addFlow(sourceAlias, targetAlias, label, explicitKind || (participants.size ? "message" : isBehavioral ? "controlFlow" : ""), operator);
      const guard = isBehavioral ? guardFromPlantTransitionLabel(label) : "";
      if (guard) relationships.at(-1)!.behavior = [`guard ${quote(guard)}`];
      continue;
    }
    const activeContainer = containerStack.at(-1);
    if (activeContainer) {
      const constraint = text.match(/^constraint\s+"(?:\\.|[^"\\])*"\s*\{$/i);
      if (constraint) {
        const block = readBlock(index);
        addElementDetails(activeContainer, [text, ...block.content, "}"]);
        index = block.end;
        continue;
      }
      if (isPlantElementDetail(text)) {
        addElementDetails(activeContainer, [text]);
        continue;
      }
    }
    throw new ArchitectureDslError(`Unsupported PlantUML statement: ${text}`, index + 1);
  }

  if (containerStack.length) throw new ArchitectureDslError(`Shape ${containerStack.at(-1)} is missing a closing brace`, last);

  for (const relationship of relationships) {
    const key = `${relationship.source.toLowerCase()}->${relationship.target.toLowerCase()}`;
    const extension = behaviorByKey.get(key)?.shift();
    if (extension) { relationship.behavior = [...(relationship.behavior || []).filter(line => !/^guard\s+/i.test(line)), ...extension.lines]; relationship.behaviorId = extension.id; }
  }
  const unresolved = [...behaviorByKey.values()].flat();
  if (unresolved.length) throw new ArchitectureDslError(`Behavior "${unresolved[0].id}" does not match a PlantUML transition`, 1);
  const inferredType = participants.size ? "sequence" : declarations.some(line => /^(?:start|end|activity|decision|merge)\b/.test(line)) ? "activity" : declarations.some(line => /^(?:state|initialState|finalState)\b/.test(line)) ? "state" : "";
  const detailedDeclarations = declarations.map((declaration, index) => {
    const details = declarationDetails.get(declarationAliases[index]) || [];
    return details.length ? `${declaration} {\n${details.map(value => `  ${value}`).join("\n")}\n}` : declaration;
  });
  const legacy = [`diagram${inferredType ? ` ${inferredType}` : ""} ${quote(name)} {`,
    ...simulation.map(line => `  ${line}`),
    ...detailedDeclarations.flatMap(line => line.split("\n").map(part => `  ${part}`)),
    ...relationships.map(relationship => {
      const prefix = relationship.kind ? `${relationship.kind} ` : "";
      const label = relationship.label ? ` : ${quote(relationship.label.replace(/^"|"$/g, ""))}` : "";
      const declaration = `  ${prefix}${relationship.source} ${relationship.operator} ${relationship.target}${label}`;
      return relationship.behavior?.length ? `${declaration} {\n${relationship.behavior.map(line => `    ${line}`).join("\n")}\n  }` : declaration;
    }), "}"].join("\n");
  const diagram = parseLegacyArchitectureDsl(legacy, existingDiagram);
  diagram.view ||= { viewport: { x: 0, y: 0, zoom: 1 }, style: {}, nodes: {}, edges: {} };
  diagram.view.style ||= {};
  diagram.view.style.renderProfile = rendering.profile;
  diagram.view.style.background = rendering.profile.background;
  (diagram as any).plantUmlDirectives = rendering.directives;
  diagram.elements.forEach(element => {
    element.view ||= {}; element.view.style ||= {};
    element.view.style.fill = element.kind === "package" ? rendering.profile.packageFill : rendering.profile.elementFill;
    element.view.style.stroke = rendering.profile.stroke;
    element.view.style.text = rendering.profile.text;
    element.view.style.cornerRadius = rendering.profile.roundCorner;
    if (element.kind === "component") {
      element.view.style.showComponentIcon = rendering.profile.componentStyle !== "rectangle";
      // PlantUML's rectangle component style is intentionally plain: suppress
      // the default semantic stereotype while retaining explicit stereotypes.
      if (rendering.profile.componentStyle === "rectangle" && element.stereotype === element.kind) {
        element.view.style.hideStereotype = true;
      }
    }
  });
  diagram.relationships.forEach(relationship => {
    relationship.style = { ...(relationship.style || {}), color: rendering.profile.line };
    relationship.route ||= {}; relationship.route.path = rendering.profile.lineType;
  });
  const elementsByAlias = new Map(diagram.elements.map(element => [String(element.taggedValues?.alias || "").toLowerCase(), element]));
  parentByAlias.forEach((parentAlias, childAlias) => {
    const child = elementsByAlias.get(childAlias); const parent = elementsByAlias.get(parentAlias.toLowerCase());
    if (child && parent && child.id !== parent.id) {
      child.parentId = parent.id;
      const region = regionByAlias.get(childAlias);
      child.properties ||= {};
      child.properties.concurrentRegion = region?.containerAlias.toLowerCase() === parentAlias.toLowerCase() ? region.index : 0;
    }
  });
  layoutNestedPlantUmlElements(diagram, existingDiagram);
  noteTargets.forEach((noteTarget, noteAlias) => {
    const note = elementsByAlias.get(noteAlias); const target = elementsByAlias.get(noteTarget.targetAlias.toLowerCase()); if (!note || !target) return;
    note.properties ||= {}; note.properties.noteTargetId = target.id; note.properties.notePlacement = noteTarget.placement;
    if (noteTarget.placement === "left") { note.view.x = target.view.x - note.view.width - 40; note.view.y = target.view.y; }
    else if (noteTarget.placement === "top") { note.view.x = target.view.x; note.view.y = target.view.y - note.view.height - 40; }
    else if (noteTarget.placement === "bottom") { note.view.x = target.view.x; note.view.y = target.view.y + target.view.height + 40; }
    else { note.view.x = target.view.x + target.view.width + 40; note.view.y = target.view.y; }
  });
  relationships.forEach((relationship, index) => {
    const parsedRelationship: any = diagram.relationships[index];
    if (!parsedRelationship) return;
    if (relationship.behaviorId) parsedRelationship.taggedValues.alias = relationship.behaviorId;
    const parent = elementsByAlias.get(String((relationship as any).parentAlias || "").toLowerCase());
    parsedRelationship.parentId = parent?.id || "";
    parsedRelationship.concurrentRegion = Number((relationship as any).regionIndex ?? -1);
  });
  regionIndexByContainer.forEach((lastRegionIndex, containerAlias) => {
    if (lastRegionIndex < 1) return;
    const container = elementsByAlias.get(containerAlias); if (!container) return;
    container.properties ||= {};
    container.properties.concurrentRegions = Array.from({ length: lastRegionIndex + 1 }, (_, index) => ({
      index,
      memberIds: diagram.elements.filter(element => {
        const region = regionByAlias.get(String(element.taggedValues?.alias || "").toLowerCase());
        return region?.containerAlias.toLowerCase() === containerAlias && region.index === index;
      }).map(element => element.id),
      relationshipIds: diagram.relationships.filter(relationship => relationship.parentId === container.id && relationship.concurrentRegion === index).map(relationship => relationship.id)
    }));
  });
  diagram.source = source;
  (diagram as any).sourceFormat = "plantuml-asasbits-v1";
  return diagram;
}

function layoutNestedPlantUmlElements(diagram, existingDiagram = null) {
  diagram.elements.forEach(element => {
    if (["initialState", "start"].includes(element.kind)) { element.view.width = 24; element.view.height = 24; }
    if (["finalState", "end"].includes(element.kind)) { element.view.width = 30; element.view.height = 30; }
  });
  const byId = new Map(diagram.elements.map(element => [element.id, element]));
  const children = new Map<string, any[]>();
  diagram.elements.forEach(element => {
    if (!element.parentId || !byId.has(element.parentId)) return;
    const list = children.get(element.parentId) || []; list.push(element); children.set(element.parentId, list);
  });
  const priorByAlias = new Map<string, any>((existingDiagram?.elements || []).map(element => [String(element.taggedValues?.alias || "").toLowerCase(), element]));
  const visited = new Set<string>();
  const arrange = parent => {
    if (visited.has(parent.id)) return;
    visited.add(parent.id);
    const nested = children.get(parent.id) || [];
    parent.properties ||= {}; parent.properties.containsElements = nested.length > 0;
    const positionChild = (child, index, originY = parent.view.y + 58) => {
      const prior = priorByAlias.get(String(child.taggedValues?.alias || "").toLowerCase());
      const priorParentMatches = Boolean(prior?.parentId && prior.parentId === child.parentId);
      const startsWithinParent = child.view.x >= parent.view.x && child.view.y >= parent.view.y
        && child.view.x < parent.view.x + parent.view.width && child.view.y < parent.view.y + parent.view.height;
      if (!priorParentMatches || !startsWithinParent) {
        child.view.x = parent.view.x + 30 + index % 2 * 230;
        child.view.y = originY + Math.floor(index / 2) * 140;
      }
      child.view.z = Math.max(Number(parent.view.z) + 1, Number(child.view.z) || 1);
      arrange(child);
    };
    const regions = Array.isArray(parent.properties.concurrentRegions) ? parent.properties.concurrentRegions : [];
    if (regions.length > 1) {
      let regionTop = parent.view.y + 58;
      const separatorOffsets: number[] = [];
      const positioned = new Set<string>();
      regions.forEach((region, regionIndex) => {
        const members = (region.memberIds || []).map(id => byId.get(id)).filter(child => child?.parentId === parent.id);
        members.forEach((child, index) => { positioned.add(child.id); positionChild(child, index, regionTop); });
        const bottom = members.length ? Math.max(...members.map(child => child.view.y + child.view.height)) : regionTop + 80;
        regionTop = bottom + 30;
        if (regionIndex < regions.length - 1) separatorOffsets.push(regionTop - parent.view.y - 15);
      });
      nested.filter(child => !positioned.has(child.id)).forEach((child, index) => positionChild(child, index, regionTop));
      parent.properties.concurrentSeparatorOffsets = separatorOffsets;
    } else {
      delete parent.properties.concurrentSeparatorOffsets;
      nested.forEach((child, index) => positionChild(child, index));
    }
    if (nested.length) {
      const right = Math.max(...nested.map(child => child.view.x + child.view.width), parent.view.x + 460);
      const bottom = Math.max(...nested.map(child => child.view.y + child.view.height), parent.view.y + 190);
      parent.view.width = Math.max(parent.view.width, right - parent.view.x + 30);
      parent.view.height = Math.max(parent.view.height, bottom - parent.view.y + 30);
    }
  };
  diagram.elements.filter(element => !element.parentId).forEach(arrange);
}

export function parseArchitectureDsl(source: string, existingDiagram = null) {
  const first = String(source || "").split(/\r?\n/).find(line => line.trim() && !isComment(line))?.trim() || "";
  const diagram = /^@startuml\b/i.test(first) ? parsePlantUmlDsl(source, existingDiagram) : parseLegacyArchitectureDsl(source, existingDiagram);
  const hydrated = applyAsasBitsDirectives(diagram, source);
  // Metadata is applied after parsing so stable IDs and exact styles survive.
  // Reflow once more so a DSL containment edit also wins over stale geometry.
  if (hydrated.sourceFormat === "plantuml-asasbits-v1") layoutNestedPlantUmlElements(hydrated, existingDiagram);
  return hydrated;
}

function serializeLegacyArchitectureDsl(diagram) {
  const aliasById = new Map<string, string>();
  const usedAliases = new Set<string>();
  const elementAlias = (element, index) => {
    const base = String(element.taggedValues?.alias || `E${index + 1}`).replace(/[^A-Za-z0-9_-]/g, "_");
    const root = /^[A-Za-z]/.test(base) ? base : `E_${base}`;
    let alias = root;
    for (let suffix = 2; usedAliases.has(alias.toLowerCase()); suffix++) alias = `${root}_${suffix}`;
    usedAliases.add(alias.toLowerCase());
    aliasById.set(element.id, alias);
    return alias;
  };
  const elementAliases = (diagram?.elements || []).map(elementAlias);
  const explicitType = diagram?.type ? ` ${diagram.type}` : "";
  const lines = [`diagram${explicitType} ${quote(diagram?.name || "System architecture")} {`];
  (diagram?.behaviorDeclarations || []).forEach(declaration => {
    lines.push(...String(declaration).split(/\r?\n/).map(line => `  ${line}`), "");
  });
  (diagram?.elements || []).forEach((element, index) => {
    const alias = elementAliases[index];
    const properties = element.properties || {};
    const propertyLines = [];
    if (element.stereotype && element.stereotype !== element.kind) propertyLines.push(`<<${element.stereotype}>>`);
    (properties.attributes || []).forEach(value => propertyLines.push(value));
    (properties.operations || []).forEach(value => propertyLines.push(value));
    if (properties.documentation) propertyLines.push(`doc ${quote(properties.documentation)}`);
    if (properties.body && properties.body !== properties.documentation) propertyLines.push(`body ${quote(properties.body)}`);
    (properties.behavior || []).forEach(value => propertyLines.push(value));
    (properties.constraints || []).forEach(constraint => {
      propertyLines.push(`constraint ${quote(constraint.name || "Constraint")} {`);
      if (constraint.assertion) propertyLines.push(`  assert ${quote(constraint.assertion)}`);
      if (constraint.severity && constraint.severity !== "error") propertyLines.push(`  severity ${quote(constraint.severity)}`);
      if (constraint.message) propertyLines.push(`  message ${quote(constraint.message)}`);
      propertyLines.push("}");
    });
    const declaration = `  ${sourceElementKind(element.kind)} ${quote(element.name)} as ${alias}`;
    if (!propertyLines.length) lines.push(declaration);
    else lines.push(`${declaration} {`, ...propertyLines.map(line => `    ${line}`), "  }");
  });
  (diagram?.relationships || []).forEach(relationship => {
    const source = aliasById.get(relationship.source);
    const target = aliasById.get(relationship.target);
    if (!source || !target) return;
    const operator = ({ association: "--", directionalAssociation: "-->", dependency: "..>", generalization: "--|>", realization: "..|>", aggregation: "o--", composition: "*--", line: "--", arrow: "-->", doubleArrow: "<-->" })[relationship.kind] || "->";
    const prefix = ["association", "directionalAssociation", "dependency", "generalization", "realization", "aggregation", "composition", "line", "arrow", "doubleArrow"].includes(relationship.kind) ? "" : `${sourceRelationshipKind(relationship.kind)} `;
    const declaration = `  ${prefix}${source} ${operator} ${target}${relationship.label ? ` : ${quote(relationship.label)}` : ""}`;
    const inlineGuard = String(relationship.label || "").match(/(?:^|\s)\[([^\]]+)\]\s*(?:\/.*)?$/)?.[1]?.trim();
    const behavior = (relationship.taggedValues?.behavior || []).filter(line => {
      const guard = String(line).match(/^guard\s+(.+)$/i)?.[1];
      return !guard || unquote(guard).trim() !== inlineGuard;
    });
    if (behavior.length) lines.push(`${declaration} {`, ...behavior.map(line => `    ${line}`), "  }");
    else lines.push(declaration);
  });
  lines.push("}");
  return lines.join("\n");
}

function serializePlantUmlDsl(diagram) {
  const aliasById = new Map<string, string>();
  const used = new Set<string>();
  const aliasFor = (element, index) => {
    const base = String(element.taggedValues?.alias || `E${index + 1}`).replace(/[^A-Za-z0-9_-]/g, "_");
    const root = /^[A-Za-z]/.test(base) ? base : `E_${base}`; let alias = root;
    for (let suffix = 2; used.has(alias.toLowerCase()); suffix++) alias = `${root}_${suffix}`;
    used.add(alias.toLowerCase()); aliasById.set(element.id, alias); return alias;
  };
  const aliases = (diagram.elements || []).map(aliasFor);
  const lines = ["@startuml", ...(diagram.plantUmlDirectives || []), `title ${diagram.name || "UML diagram"}`];
  if (diagram.behaviorDeclarations?.length) {
    lines.push("", "simulation {");
    diagram.behaviorDeclarations.forEach(declaration => {
      const normalized = String(declaration).replace(/^architectureLimits\s*\{/i, "architecture {");
      lines.push(...normalized.split(/\r?\n/).map(line => `  ${line}`));
    });
    lines.push("}");
  }
  const hiddenKinds = new Set(["initialState", "finalState", "start", "end"]);
  const indexById = new Map<string, number>((diagram.elements || []).map((element, index) => [element.id, index]));
  const elementById = new Map<string, any>((diagram.elements || []).map(element => [element.id, element]));
  const childrenByParent = new Map<string, any[]>();
  (diagram.elements || []).forEach(element => {
    const parent = elementById.get(element.parentId);
    if (!parent) return;
    const children = childrenByParent.get(parent.id) || []; children.push(element); childrenByParent.set(parent.id, children);
  });
  const emitted = new Set<string>();
  const emittedRelationships = new Set<string>();
  const emitRelationship = (relationship, indent = "") => {
    if (emittedRelationships.has(relationship.id)) return;
    const sourceElement = elementById.get(relationship.source);
    const targetElement = elementById.get(relationship.target);
    if (!sourceElement || !targetElement) return;
    const source = ["initialState", "start"].includes(sourceElement.kind) && !childrenByParent.has(sourceElement.id) ? "[*]" : aliasById.get(sourceElement.id);
    const target = ["finalState", "end"].includes(targetElement.kind) && !childrenByParent.has(targetElement.id) ? "[*]" : aliasById.get(targetElement.id);
    if (!source || !target) return;
    emittedRelationships.add(relationship.id);
    const behavioral = ["controlFlow", "objectFlow", "interruptFlow", "message"].includes(relationship.kind);
    const operator = behavioral ? "-->" : ({ association: "--", directionalAssociation: "-->", dependency: "..>", generalization: "--|>", realization: "..|>", aggregation: "o--", composition: "*--", line: "--", arrow: "-->", doubleArrow: "<-->" } as any)[relationship.kind] || "-->";
    const customPrefix = !behavioral && !["association", "directionalAssociation", "dependency", "generalization", "realization", "aggregation", "composition", "line", "arrow", "doubleArrow"].includes(relationship.kind) ? `${sourceRelationshipKind(relationship.kind)} ` : "";
    lines.push("", `${indent}${customPrefix}${source} ${operator} ${target}${relationship.label ? ` : ${relationship.label}` : ""}`);
    const inlineGuard = String(relationship.label || "").match(/(?:^|\s)\[([^\]]+)\]\s*(?:\/.*)?$/)?.[1]?.trim();
    const behavior = (relationship.taggedValues?.behavior || []).filter(line => {
      const guard = String(line).match(/^guard\s+(.+)$/i)?.[1];
      return !guard || unquote(guard).trim() !== inlineGuard;
    });
    if (behavior.length) {
      const behaviorId = relationship.taggedValues?.alias || relationship.id;
      lines.push(`${indent}behavior ${quote(behaviorId)} for ${source} --> ${target} {`, ...behavior.map(value => `${indent}  ${value}`), `${indent}}`);
    }
  };
  const emitElement = (element, indent = "") => {
    if (element.kind === "note" && element.properties?.noteTargetId) return;
    const children = childrenByParent.get(element.id) || [];
    // A nested pseudostate cannot be emitted later as a global [*] transition
    // without losing its composite-state scope, so retain its named shape.
    const hiddenEndpoint = hiddenKinds.has(element.kind) && !children.length && diagram.relationships.some(relationship => relationship.source === element.id || relationship.target === element.id);
    if (emitted.has(element.id) || hiddenEndpoint) return;
    emitted.add(element.id);
    const index = indexById.get(element.id) ?? 0;
    const alias = aliases[index];
    const keyword = ({ abstractClass: "abstract class", enumeration: "enum", useCase: "usecase", deploymentNode: "node", lifeline: "participant", executableSoftware: "artifact" } as any)[element.kind] || element.kind;
    let declaration = `${keyword} ${quote(element.name)} as ${alias}`;
    if (element.stereotype && element.stereotype !== element.kind) declaration += ` <<${element.stereotype}>>`;
    const properties = element.properties || {};
    const detailLines = [...(properties.attributes || []), ...(properties.operations || [])];
    const stateDescriptionLines: string[] = [];
    if (element.kind === "state") {
      if (properties.documentation) stateDescriptionLines.push(properties.documentation);
      if (properties.body && properties.body !== properties.documentation) stateDescriptionLines.push(properties.body);
      (properties.behavior || []).forEach(value => stateDescriptionLines.push(value));
    } else {
      if (properties.documentation) detailLines.push(`doc ${quote(properties.documentation)}`);
      if (properties.body && properties.body !== properties.documentation) detailLines.push(`body ${quote(properties.body)}`);
      (properties.behavior || []).forEach(value => detailLines.push(value));
    }
    (properties.constraints || []).forEach(constraint => {
      detailLines.push(`constraint ${quote(constraint.name || "Constraint")} {`);
      if (constraint.assertion) detailLines.push(`  assert ${quote(constraint.assertion)}`);
      if (constraint.severity && constraint.severity !== "error") detailLines.push(`  severity ${quote(constraint.severity)}`);
      if (constraint.message) detailLines.push(`  message ${quote(constraint.message)}`);
      detailLines.push("}");
    });
    if (children.length) {
      lines.push("", `${indent}${declaration} {`);
      detailLines.forEach(member => lines.push(`${indent}  ${member}`));
      const regions = Array.isArray(properties.concurrentRegions) ? properties.concurrentRegions : [];
      if (regions.length > 1) {
        const emittedChildren = new Set<string>();
        regions.forEach((region, regionIndex) => {
          if (regionIndex) lines.push("", `${indent}  --`);
          (region.memberIds || []).map(id => elementById.get(id)).filter(Boolean).forEach(child => { emittedChildren.add(child.id); emitElement(child, `${indent}  `); });
          (region.relationshipIds || []).map(id => diagram.relationships.find(relationship => relationship.id === id)).filter(Boolean).forEach(relationship => emitRelationship(relationship, `${indent}  `));
        });
        children.filter(child => !emittedChildren.has(child.id)).forEach(child => emitElement(child, `${indent}  `));
      } else {
        children.forEach(child => emitElement(child, `${indent}  `));
        diagram.relationships.filter(relationship => relationship.parentId === element.id).forEach(relationship => emitRelationship(relationship, `${indent}  `));
      }
      lines.push(`${indent}}`);
    } else if (detailLines.length) lines.push("", `${indent}${declaration} {`, ...detailLines.map(member => `${indent}  ${member}`), `${indent}}`);
    else lines.push("", `${indent}${declaration}`);
    stateDescriptionLines.forEach(value => lines.push(`${indent}${alias} : ${value}`));
  };
  (diagram.elements || []).filter(element => !element.parentId || !elementById.has(element.parentId)).forEach(element => emitElement(element));
  (diagram.elements || []).forEach(element => emitElement(element));
  (diagram.elements || []).filter(element => element.kind === "note" && element.properties?.noteTargetId).forEach(element => {
    const targetAlias = aliasById.get(element.properties.noteTargetId); if (!targetAlias) return;
    const placement = ["right", "left", "top", "bottom"].includes(element.properties.notePlacement) ? element.properties.notePlacement : "right";
    const body = String(element.properties.body || element.name || "Note").split(/\r?\n/);
    lines.push("", `note ${placement} of ${targetAlias}`, ...body, "end note");
  });
  (diagram.relationships || []).filter(relationship => !relationship.parentId || !elementById.has(relationship.parentId)).forEach(relationship => emitRelationship(relationship));
  (diagram.relationships || []).forEach(relationship => emitRelationship(relationship));
  lines.push("@enduml");
  return lines.join("\n");
}

export function serializeArchitectureDsl(diagram, options: { includeMetadata?: boolean } = {}) {
  const source = diagram?.sourceFormat === "plantuml-asasbits-v1" || diagram?.type === "state" ? serializePlantUmlDsl(diagram) : serializeLegacyArchitectureDsl(diagram);
  return options.includeMetadata === false ? source : withAsasBitsDirectives(source, diagram);
}
