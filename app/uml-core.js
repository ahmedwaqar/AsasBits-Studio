export const UML_ELEMENT_KINDS = [
  "class", "abstractClass", "enumeration", "dataType", "object",
  "package", "component", "port", "interfaceConnector",
  "deploymentNode", "artifact", "subsystem", "process", "thread", "task", "executableSoftware",
  "actor", "useCase", "boundary", "control",
  "entity", "lifeline", "activation", "frame", "message", "activity",
  "activityObject", "activityFrame", "interruptibleRegion", "signalSend",
  "signalReceive", "guard", "decision", "merge", "start", "end",
  "initialState", "finalState", "state", "compositeState", "choice", "junction", "historyShallow", "historyDeep", "entryPoint", "exitPoint", "terminate", "forkJoin", "swimlane", "partition", "flowFinal", "expansionRegion", "actorLifeline", "combinedFragment", "gate", "note",
  "rectangle", "roundedRectangle", "ellipse", "circle", "diamond", "triangle", "hexagon", "parallelogram", "cylinder", "document", "cloud", "container", "text", "waypoint"
];

export const UML_PALETTE_GROUPS = [
  { name: "Structural", kinds: ["class", "abstractClass", "enumeration", "dataType", "object", "package", "component", "subsystem", "port", "deploymentNode", "artifact"] },
  { name: "Real-Time Software", kinds: ["process", "thread", "task", "executableSoftware"] },
  { name: "Use Case", kinds: ["actor", "useCase", "boundary", "control", "entity"] },
  { name: "Sequence", kinds: ["actorLifeline", "lifeline", "activation", "combinedFragment", "gate", "frame", "note"] },
  { name: "Activity", kinds: ["start", "activity", "activityObject", "decision", "merge", "forkJoin", "swimlane", "partition", "interruptibleRegion", "expansionRegion", "signalSend", "signalReceive", "guard", "activityFrame", "flowFinal", "end"] },
  { name: "State", kinds: ["initialState", "state", "compositeState", "choice", "junction", "forkJoin", "historyShallow", "historyDeep", "entryPoint", "exitPoint", "terminate", "finalState"] },
  { name: "General", kinds: ["rectangle", "roundedRectangle", "ellipse", "circle", "diamond", "triangle", "hexagon", "parallelogram", "cylinder", "document", "cloud", "container", "text", "waypoint"] },
  { name: "Annotation", kinds: ["note"] }
];

export const UML_RELATIONSHIP_KINDS = [
  "association", "directionalAssociation", "dependency", "generalization", "realization", "aggregation",
  "composition", "include", "extend", "message", "controlFlow", "objectFlow",
  "interruptFlow", "interfaceConnector", "delegation"
  , "transition", "synchronousMessage", "asynchronousMessage", "returnMessage", "createMessage", "destroyMessage",
  "line", "arrow", "doubleArrow"
];

export const UML_RELATIONSHIP_PRESETS = {
  association: { line: "solid", startMarker: "none", endMarker: "none" },
  directionalAssociation: { line: "solid", startMarker: "none", endMarker: "openArrow" },
  dependency: { line: "dashed", startMarker: "none", endMarker: "openArrow" },
  generalization: { line: "solid", startMarker: "none", endMarker: "triangle" },
  realization: { line: "dashed", startMarker: "none", endMarker: "triangle" },
  aggregation: { line: "solid", startMarker: "openDiamond", endMarker: "none" },
  composition: { line: "solid", startMarker: "filledDiamond", endMarker: "none" },
  include: { line: "dashed", startMarker: "none", endMarker: "openArrow" },
  extend: { line: "dashed", startMarker: "none", endMarker: "openArrow" },
  message: { line: "solid", startMarker: "none", endMarker: "filledArrow" },
  synchronousMessage: { line: "solid", startMarker: "none", endMarker: "filledArrow" },
  asynchronousMessage: { line: "solid", startMarker: "none", endMarker: "openArrow" },
  returnMessage: { line: "dashed", startMarker: "none", endMarker: "openArrow" },
  createMessage: { line: "solid", startMarker: "none", endMarker: "filledArrow" },
  destroyMessage: { line: "solid", startMarker: "none", endMarker: "cross" },
  controlFlow: { line: "solid", startMarker: "none", endMarker: "openArrow" },
  objectFlow: { line: "solid", startMarker: "none", endMarker: "openArrow" },
  interruptFlow: { line: "solid", startMarker: "none", endMarker: "openArrow" },
  transition: { line: "solid", startMarker: "none", endMarker: "openArrow" },
  interfaceConnector: { line: "solid", startMarker: "none", endMarker: "none" },
  delegation: { line: "solid", startMarker: "none", endMarker: "openArrow" },
  line: { line: "solid", startMarker: "none", endMarker: "none" },
  arrow: { line: "solid", startMarker: "none", endMarker: "filledArrow" },
  doubleArrow: { line: "solid", startMarker: "filledArrow", endMarker: "filledArrow" }
};

export function relationshipStylePreset(kind) {
  return { ...(UML_RELATIONSHIP_PRESETS[kind] || UML_RELATIONSHIP_PRESETS.arrow) };
}

const now = () => new Date().toISOString();
const id = (prefix) => `${prefix}_${crypto.randomUUID().slice(0, 8)}`;

const DEFAULT_SHAPES = {
  actor: [132, 128],
  useCase: [190, 94],
  boundary: [150, 110],
  control: [150, 110],
  entity: [150, 110],
  lifeline: [170, 300],
  activation: [34, 190],
  frame: [280, 190],
  message: [160, 48],
  activity: [190, 78],
  activityObject: [170, 70],
  activityFrame: [360, 260],
  interruptibleRegion: [300, 210],
  signalSend: [150, 78],
  signalReceive: [150, 78],
  guard: [170, 58],
  decision: [110, 90],
  merge: [110, 90],
  start: [58, 58],
  end: [70, 70],
  initialState: [24, 24],
  finalState: [30, 30],
  state: [190, 84],
  compositeState: [300, 210],
  choice: [70, 70], junction: [44, 44], historyShallow: [62, 62], historyDeep: [62, 62], entryPoint: [44, 44], exitPoint: [44, 44], terminate: [54, 54],
  forkJoin: [190, 24],
  swimlane: [260, 320],
  partition: [280, 360], flowFinal: [58, 58], expansionRegion: [340, 220], actorLifeline: [170, 300], combinedFragment: [360, 250], gate: [54, 54],
  package: [220, 130],
  component: [220, 104],
  subsystem: [300, 190],
  port: [44, 44],
  interfaceConnector: [150, 72],
  deploymentNode: [230, 130],
  artifact: [180, 110],
  process: [230, 112],
  thread: [220, 104],
  task: [220, 104],
  executableSoftware: [210, 116],
  note: [180, 110],
  object: [190, 86], rectangle: [180, 92], roundedRectangle: [180, 92], ellipse: [180, 92], circle: [96, 96], diamond: [120, 96], triangle: [120, 100], hexagon: [180, 92], parallelogram: [180, 92], cylinder: [170, 110], document: [180, 110], cloud: [190, 110], container: [320, 220], text: [180, 58], waypoint: [24, 24]
};

const DEFAULT_STEREOTYPES = {
  enumeration: "enumeration",
  dataType: "dataType",
  component: "component",
  subsystem: "subsystem",
  boundary: "boundary",
  control: "control",
  entity: "entity",
  artifact: "artifact"
};

const EXECUTION_SEMANTICS = {
  process: { profile: "AADL", keyword: "process", detail: "protected address space" },
  thread: { profile: "AADL", keyword: "thread", detail: "schedulable execution unit" },
  task: { profile: "AUTOSAR", keyword: "task", detail: "OS scheduling container" }
};

export function createElement(kind, name, x, y, width, height) {
  const [defaultWidth, defaultHeight] = DEFAULT_SHAPES[kind] || [180, 92];
  return {
    id: id("el"),
    kind,
    name,
    stereotype: DEFAULT_STEREOTYPES[kind] || "",
    taggedValues: {},
    properties: {
      attributes: ["class", "abstractClass", "object"].includes(kind) ? ["+ id: UUID"] : kind === "enumeration" ? ["Ready", "Faulted", "Stopped"] : [],
      operations: ["class", "abstractClass"].includes(kind) ? ["+ validate(): Result"] : [],
      visibility: "public",
      multiplicity: "",
      documentation: "",
      body: "",
      constraints: []
    },
    validation: [],
    view: { x, y, width: width || defaultWidth, height: height || defaultHeight, z: 1, collapsed: false, style: { textScale: 1 } }
  };
}

export function createRelationship(kind, source, target, label = "") {
  return {
    id: id("rel"),
    kind,
    source,
    target,
    label,
    z: 0,
    endpoints: { sourceMultiplicity: "", targetMultiplicity: "", navigable: true, ownership: "none" },
    route: { points: [], labelOffset: { x: 0, y: -8 }, sourceSide: "", targetSide: "" },
    style: { ...relationshipStylePreset(kind), width: 2, color: "#3c4658", rounded: true },
    validation: []
  };
}

export function validateDiagram(diagram) {
  const warnings = [];
  if (!diagram) return { status: "error", warnings: [{ message: "Missing diagram" }] };
  const ids = new Set((diagram.elements || []).map((e) => e.id));
  for (const element of diagram.elements || []) {
    if (!UML_ELEMENT_KINDS.includes(element.kind)) warnings.push({ elementId: element.id, message: `Unsupported UML element kind: ${element.kind}` });
    if (!element.name?.trim()) warnings.push({ elementId: element.id, message: "UML element should have a name" });
    if (diagram.type === "sequence" && !["actor", "actorLifeline", "lifeline", "activation", "combinedFragment", "gate", "frame", "note"].includes(element.kind)) warnings.push({ elementId: element.id, message: "Sequence diagrams should use lifelines, activations, fragments, gates, messages, and notes" });
    if (diagram.type === "component" && !["component", "subsystem", "process", "thread", "task", "executableSoftware", "port", "interfaceConnector", "package", "artifact", "note"].includes(element.kind)) warnings.push({ elementId: element.id, message: "Component diagrams should use structural or profiled real-time software elements, ports, interfaces, and annotations" });
    if (diagram.type === "activity" && !["start", "end", "flowFinal", "activity", "activityObject", "activityFrame", "interruptibleRegion", "expansionRegion", "signalSend", "signalReceive", "guard", "decision", "merge", "forkJoin", "swimlane", "partition", "note"].includes(element.kind)) warnings.push({ elementId: element.id, message: "Activity diagrams should use actions, objects, decisions, merges, fork/join bars, partitions, regions, signals, guards, notes, and start/end nodes" });
    if (diagram.type === "state" && !["initialState", "finalState", "state", "compositeState", "choice", "junction", "forkJoin", "historyShallow", "historyDeep", "entryPoint", "exitPoint", "terminate", "note"].includes(element.kind)) warnings.push({ elementId: element.id, message: "State diagrams should use states, pseudostates, transitions, histories, entry/exit points, and notes" });
    if (diagram.type === "component" && element.kind === "component" && !element.stereotype && !element.view?.style?.showComponentIcon) warnings.push({ elementId: element.id, message: "Component shapes should include a <<component>> stereotype or component icon" });
  }
  for (const rel of diagram.relationships || []) {
    if (!UML_RELATIONSHIP_KINDS.includes(rel.kind)) warnings.push({ relationshipId: rel.id, message: `Unsupported relationship kind: ${rel.kind}` });
    if (!ids.has(rel.source) || !ids.has(rel.target)) warnings.push({ relationshipId: rel.id, message: "Relationship endpoint is missing from the diagram" });
    if (rel.kind === "generalization" && rel.source === rel.target) warnings.push({ relationshipId: rel.id, message: "Generalization cannot target itself" });
  }
  return { status: warnings.length ? "warning" : "valid", warnings };
}

function layoutNestedDiagram(diagram) {
  const elements = diagram.elements || [];
  const profile = diagram.view?.style?.renderProfile || {};
  const byId = new Map(elements.map(element => [element.id, element]));
  const children = new Map();
  elements.forEach(element => {
    if (!element.parentId || !byId.has(element.parentId)) return;
    const siblings = children.get(element.parentId) || [];
    siblings.push(element); children.set(element.parentId, siblings);
  });
  const sizes = new Map();
  const layouts = new Map();
  const measure = element => {
    if (sizes.has(element.id)) return sizes.get(element.id);
    const nested = children.get(element.id) || [];
    if (!nested.length) {
      const size = ["initialState", "start"].includes(element.kind) ? { width: 24, height: 24 }
        : ["finalState", "end"].includes(element.kind) ? { width: 30, height: 30 }
        : element.kind === "note" ? { width: 210, height: 105 }
        : element.kind === "component" ? { width: 170, height: 76 }
        : { width: Math.max(150, Number(element.view?.width) || 180), height: Math.max(70, Number(element.view?.height) || 92) };
      sizes.set(element.id, size); return size;
    }
    const items = nested.map(child => ({ child, ...measure(child) }));
    const gap = Math.max(16, Number(profile.nodeSpacing) || 24); const pad = Math.max(20, Math.round(gap * .85));
    const header = element.kind === "package" ? 48 : element.kind === "container" || element.kind === "compositeState" ? 46 : 56;
    const area = items.reduce((sum, item) => sum + (item.width + gap) * (item.height + gap), 0);
    const packageChildren = items.filter(item => item.child.kind === "package").length;
    const targetAspect = packageChildren >= 3 ? 6.2 : 2.8;
    const targetWidth = Math.max(...items.map(item => item.width), Math.min(1900, Math.max(420, Math.sqrt(area * targetAspect))));
    const rows = []; const concurrentRegions = Array.isArray(element.properties?.concurrentRegions) ? element.properties.concurrentRegions : [];
    if (concurrentRegions.length > 1) {
      const positioned = new Set();
      concurrentRegions.forEach(region => {
        const regionItems = (region.memberIds || []).map(id => items.find(item => item.child.id === id)).filter(Boolean);
        regionItems.forEach(item => positioned.add(item.child.id));
        rows.push({ items: regionItems, width: regionItems.reduce((sum, item, index) => sum + item.width + (index ? gap : 0), 0), height: Math.max(80, ...regionItems.map(item => item.height)), region: true });
      });
      items.filter(item => !positioned.has(item.child.id)).forEach(item => rows.push({ items: [item], width: item.width, height: item.height, region: false }));
    } else {
      let row = []; let rowWidth = 0; let rowHeight = 0;
      items.forEach(item => {
        const nextWidth = row.length ? rowWidth + gap + item.width : item.width;
        if (row.length && nextWidth > targetWidth) { rows.push({ items: row, width: rowWidth, height: rowHeight, region: false }); row = []; rowWidth = 0; rowHeight = 0; }
        row.push(item); rowWidth += (row.length > 1 ? gap : 0) + item.width; rowHeight = Math.max(rowHeight, item.height);
      });
      if (row.length) rows.push({ items: row, width: rowWidth, height: rowHeight, region: false });
    }
    const contentWidth = Math.max(360, Number(element.view?.width || 0) - pad * 2, ...rows.map(item => item.width));
    const contentHeight = rows.reduce((sum, item) => sum + item.height, 0) + Math.max(0, rows.length - 1) * gap;
    const size = {
      width: Math.max(Number(element.view?.width) || 0, contentWidth + pad * 2),
      height: Math.max(Number(element.view?.height) || 0, header + contentHeight + pad)
    };
    sizes.set(element.id, size); layouts.set(element.id, { rows, pad, header, gap }); return size;
  };
  const place = (element, x, y, z = 1) => {
    const size = measure(element); element.view.x = Math.round(x); element.view.y = Math.round(y); element.view.width = Math.round(size.width); element.view.height = Math.round(size.height); element.view.z = z;
    const layout = layouts.get(element.id); if (!layout) return;
    let rowY = y + layout.header; const separatorOffsets = [];
    layout.rows.forEach((row, rowIndex) => {
      let itemX = x + layout.pad;
      row.items.forEach(item => { place(item.child, itemX, rowY, z + 1); itemX += item.width + layout.gap; });
      rowY += row.height + layout.gap;
      if (row.region && rowIndex < layout.rows.length - 1) separatorOffsets.push(Math.round(rowY - layout.gap / 2 - y));
    });
    if (separatorOffsets.length) element.properties.concurrentSeparatorOffsets = separatorOffsets;
  };
  const roots = elements.filter(element => !element.parentId || !byId.has(element.parentId));
  roots.forEach(measure);
  roots.sort((left, right) => {
    const leftSize = sizes.get(left.id); const rightSize = sizes.get(right.id);
    return rightSize.width * rightSize.height - leftSize.width * leftSize.height;
  });
  const rootGap = Math.max(32, Number(profile.rankSpacing) || 46); const rootArea = roots.reduce((sum, root) => { const size = sizes.get(root.id); return sum + (size.width + rootGap) * (size.height + rootGap); }, 0);
  const rootTargetWidth = Math.min(3800, Math.max(3000, Math.sqrt(rootArea * 6)));
  let x = 70; let y = 70; let rowHeight = 0; let z = 1;
  roots.forEach(root => {
    const size = sizes.get(root.id);
    if (x > 70 && x + size.width > rootTargetWidth) { x = 70; y += rowHeight + rootGap; rowHeight = 0; }
    place(root, x, y, z++); x += size.width + rootGap; rowHeight = Math.max(rowHeight, size.height);
  });
  diagram.relationships.forEach(relationship => {
    relationship.route ||= {}; relationship.route.points = []; relationship.route.labelOffset = { x: 0, y: -12 };
    relationship.route.path = profile.lineType || (relationship.kind === "dependency" ? "curved" : "rounded-orthogonal");
    relationship.style ||= {}; relationship.style.rounded = true;
  });
  return diagram;
}

export function applyAutoLayout(diagram, mode = "layered") {
  const next = structuredClone(diagram);
  const elements = next.elements || [];
  const profile = next.view?.style?.renderProfile || {};
  const nodeSpacing = Math.max(16, Number(profile.nodeSpacing) || 32);
  const rankSpacing = Math.max(36, Number(profile.rankSpacing) || 70);
  const incoming = new Map(elements.map((el) => [el.id, 0]));
  const outgoing = new Map(elements.map((el) => [el.id, 0]));
  for (const rel of next.relationships || []) {
    incoming.set(rel.target, (incoming.get(rel.target) || 0) + 1);
    outgoing.set(rel.source, (outgoing.get(rel.source) || 0) + 1);
  }
  const ordered = [...elements].sort((a, b) => (incoming.get(a.id) || 0) - (incoming.get(b.id) || 0) || a.name.localeCompare(b.name));
  const placeGrid = (cols, gapX, gapY, startX = 120, startY = 120) => ordered.forEach((el, i) => {
    el.view.x = startX + (i % cols) * gapX;
    el.view.y = startY + Math.floor(i / cols) * gapY;
    el.view.z = i + 1;
  });
  if (["layered", "layered-tb", "hierarchical"].includes(mode)) {
    const layers = buildLayers(ordered, next.relationships || []);
    layers.forEach((layer, row) => layer.forEach((el, col) => {
      el.view.x = 120 + col * (220 + nodeSpacing);
      el.view.y = 110 + row * (115 + rankSpacing);
      el.view.z = row * 100 + col;
    }));
  } else if (["left-right", "layered-lr", "service-flow"].includes(mode)) {
    const layers = buildLayers(ordered, next.relationships || []);
    layers.forEach((layer, col) => layer.forEach((el, row) => {
      el.view.x = 120 + col * (230 + rankSpacing);
      el.view.y = 110 + row * (110 + nodeSpacing);
      el.view.z = col * 100 + row;
    }));
  } else if (["c4-nested", "plantuml-nested"].includes(mode)) {
    layoutNestedDiagram(next);
  } else if (mode === "radial") {
    const hub = ordered.reduce((best, el) => ((incoming.get(el.id) || 0) + (outgoing.get(el.id) || 0)) > ((incoming.get(best.id) || 0) + (outgoing.get(best.id) || 0)) ? el : best, ordered[0]);
    const cx = 520;
    const cy = 360;
    if (hub) {
      hub.view.x = cx - hub.view.width / 2;
      hub.view.y = cy - hub.view.height / 2;
    }
    ordered.filter((el) => el !== hub).forEach((el, i, arr) => {
      const angle = (Math.PI * 2 * i) / Math.max(1, arr.length);
      const radius = arr.length > 8 ? 360 : 280;
      el.view.x = Math.round(cx + Math.cos(angle) * radius - el.view.width / 2);
      el.view.y = Math.round(cy + Math.sin(angle) * radius - el.view.height / 2);
      el.view.z = i + 1;
    });
  } else if (mode === "organic") {
    ordered.forEach((el, i) => {
      const band = i % 5;
      el.view.x = 120 + band * 230 + (Math.floor(i / 5) % 2) * 70;
      el.view.y = 110 + Math.floor(i / 5) * 180 + (band % 2) * 45;
      el.view.z = i + 1;
    });
  } else if (mode === "matrix") {
    placeGrid(Math.ceil(Math.sqrt(Math.max(1, ordered.length))), 250, 165, 100, 100);
  } else {
    placeGrid(mode === "compact" ? 3 : 2, mode === "compact" ? 220 : 270, mode === "compact" ? 150 : 190);
  }
  if (profile.direction === "RL" && ["left-right", "layered-lr", "service-flow"].includes(mode)) {
    const right = Math.max(...elements.map(element => element.view.x + element.view.width));
    elements.forEach(element => { element.view.x = right - element.view.x - element.view.width + 120; });
  }
  if (profile.direction === "BT" && ["layered", "layered-tb", "hierarchical"].includes(mode)) {
    const bottom = Math.max(...elements.map(element => element.view.y + element.view.height));
    elements.forEach(element => { element.view.y = bottom - element.view.y - element.view.height + 110; });
  }
  if (!["c4-nested", "plantuml-nested"].includes(mode)) next.relationships.forEach((rel) => {
    rel.route = { points: [], labelOffset: { x: 0, y: -10 } };
  });
  next.view.style.layoutMode = mode;
  next.revision = (next.revision || 0) + 1;
  return next;
}

function buildLayers(elements, relationships) {
  const byId = new Map(elements.map((el) => [el.id, el]));
  const rank = new Map(elements.map((el) => [el.id, 0]));
  for (let i = 0; i < elements.length; i++) {
    for (const rel of relationships) {
      if (byId.has(rel.source) && byId.has(rel.target)) {
        rank.set(rel.target, Math.max(rank.get(rel.target) || 0, (rank.get(rel.source) || 0) + 1));
      }
    }
  }
  const layers = [];
  for (const el of elements) {
    const index = Math.min(rank.get(el.id) || 0, 8);
    layers[index] ||= [];
    layers[index].push(el);
  }
  return layers.filter(Boolean);
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function textLines(value) {
  return String(value ?? "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

function truncateText(value, maxChars) {
  const text = String(value ?? "");
  if (maxChars < 4) return "";
  return text.length > maxChars ? `${text.slice(0, maxChars - 3)}...` : text;
}

function maxCharsFor(width, textScale = 1, charWidth = 7) {
  return Math.max(4, Math.floor(width / (charWidth * textScale)));
}

function textBlock(lines, { x, y, width, className = "member", anchor = "start", lineHeight = 17, maxLines = 4, textScale = 1 }) {
  const maxChars = maxCharsFor(width, textScale, className === "node-title" ? 8 : 7);
  return lines.slice(0, maxLines).map((line, i) => (
    `<text x="${x}" y="${y + i * lineHeight}" ${anchor === "middle" ? `text-anchor="middle"` : ""} class="${className}">${esc(truncateText(line, maxChars))}</text>`
  )).join("");
}

function bounds(diagram) {
  const els = diagram.elements || [];
  if (!els.length) return { minX: 0, minY: 0, width: 960, height: 640 };
  const minX = Math.min(...els.map((e) => e.view.x)) - 80;
  const minY = Math.min(...els.map((e) => e.view.y)) - 80;
  const maxX = Math.max(...els.map((e) => e.view.x + e.view.width)) + 120;
  const maxY = Math.max(...els.map((e) => e.view.y + e.view.height)) + 120;
  return { minX, minY, width: Math.max(960, maxX - minX), height: Math.max(640, maxY - minY) };
}

function center(el) {
  return { x: el.view.x + el.view.width / 2, y: el.view.y + el.view.height / 2 };
}

function boundaryPoint(el, toward) {
  const c = center(el);
  const dx = toward.x - c.x;
  const dy = toward.y - c.y;
  if (dx === 0 && dy === 0) return c;
  if (el.kind === "interfaceConnector") return sidePoint(el, dx >= 0 ? "right" : "left");
  const halfW = el.view.width / 2;
  const halfH = el.view.height / 2;
  const scale = Math.min(Math.abs(halfW / (dx || 0.0001)), Math.abs(halfH / (dy || 0.0001)));
  return {
    x: c.x + dx * scale,
    y: c.y + dy * scale
  };
}

function polygonRayPoint(el, side, position, points) {
  const { width, height, x, y } = el.view;
  const origin = { x: width / 2, y: height / 2 };
  const target = side === "top" ? { x: width * position, y: 0 } : side === "right" ? { x: width, y: height * position } : side === "bottom" ? { x: width * position, y: height } : { x: 0, y: height * position };
  const ray = { x: target.x - origin.x, y: target.y - origin.y };
  const cross = (a, b) => a.x * b.y - a.y * b.x;
  let nearest = null;
  points.forEach((point, index) => {
    const next = points[(index + 1) % points.length]; const segment = { x: next.x - point.x, y: next.y - point.y }; const denominator = cross(ray, segment);
    if (Math.abs(denominator) < 1e-8) return;
    const delta = { x: point.x - origin.x, y: point.y - origin.y };
    const distance = cross(delta, segment) / denominator; const along = cross(delta, ray) / denominator;
    if (distance >= 0 && along >= 0 && along <= 1 && (nearest === null || distance < nearest)) nearest = distance;
  });
  const distance = nearest ?? 1;
  return { x: x + origin.x + ray.x * distance, y: y + origin.y + ray.y * distance };
}

export function elementSidePoint(el, side, offset = 0.5) {
  const { x, y, width, height } = el.view;
  const numericOffset = Number(offset);
  const position = Math.max(0, Math.min(1, Number.isFinite(numericOffset) ? numericOffset : 0.5));
  if (el.kind === "interfaceConnector") return { x: side === "right" ? x + width - 4 : x + 4, y: y + height / 2 };
  const ellipsePoint = ({ cx = width / 2, cy = height / 2, rx = width / 2 - 3, ry = height / 2 - 3 } = {}) => {
    const origin = { x: cx, y: cy };
    const target = side === "top" ? { x: cx - rx + rx * 2 * position, y: cy - ry } : side === "right" ? { x: cx + rx, y: cy - ry + ry * 2 * position } : side === "bottom" ? { x: cx - rx + rx * 2 * position, y: cy + ry } : { x: cx - rx, y: cy - ry + ry * 2 * position };
    const dx = target.x - origin.x; const dy = target.y - origin.y; rx = Math.max(1, rx); ry = Math.max(1, ry);
    const scale = 1 / Math.sqrt((dx * dx) / (rx * rx) + (dy * dy) / (ry * ry));
    return { x: x + origin.x + dx * scale, y: y + origin.y + dy * scale };
  };
  if (["ellipse", "circle", "cloud", "useCase"].includes(el.kind)) return ellipsePoint();
  if (["start", "initialState"].includes(el.kind)) {
    const radius = Math.max(1, Math.min(width, height) / 2 - 4);
    return ellipsePoint({ rx: radius, ry: radius });
  }
  if (["end", "finalState"].includes(el.kind)) {
    const radius = Math.max(1, Math.min(width, height) / 2 - 6);
    return ellipsePoint({ rx: radius, ry: radius });
  }
  if (["choice", "junction", "historyShallow", "historyDeep", "entryPoint", "exitPoint", "gate"].includes(el.kind)) {
    const radius = Math.max(1, Math.min(width, height) / 2 - 3);
    return ellipsePoint({ rx: radius, ry: radius });
  }
  if (el.kind === "flowFinal") {
    const radius = Math.max(1, Math.min(width, height) / 2 - 5);
    return ellipsePoint({ rx: radius, ry: radius });
  }
  if (el.kind === "waypoint") {
    const radius = Math.max(1, Math.min(width, height) / 2 - 2);
    return ellipsePoint({ rx: radius, ry: radius });
  }
  if (["boundary", "control", "entity"].includes(el.kind)) {
    const radius = el.kind === "boundary" ? 26 : 28;
    return ellipsePoint({ cx: width / 2, cy: 38, rx: radius, ry: radius });
  }
  if (el.kind === "actor") {
    if (side === "top") return { x: x + width / 2, y: y + 7 };
    if (side === "left" || side === "right") return { x: x + width / 2 + (side === "right" ? 28 : -28), y: y + 50 };
    return { x: x + width / 2 + (position >= .5 ? 26 : -26), y: y + 102 };
  }
  if (el.kind === "actorLifeline") {
    if (side === "top") return { x: x + width / 2, y: y + 6 };
    if (side === "left" || side === "right") return { x: x + width / 2 + (side === "right" ? 22 : -22), y: y + 40 };
    return { x: x + width / 2, y: y + height };
  }
  if (el.kind === "message") return { x: x + (side === "left" ? 4 : side === "right" ? width - 8 : 4 + (width - 12) * position), y: y + height / 2 };
  if (el.kind === "lifeline" && (side === "bottom" || position * height > 46)) return { x: x + width / 2, y: y + (side === "bottom" ? height : Math.max(0, position * height)) };
  if (el.kind === "document" && side === "bottom") {
    const localX = width * position;
    const t = position <= .5 ? position * 2 : (position - .5) * 2;
    const startY = height - 18;
    const controlY = position <= .5 ? height - 34 : height - 2;
    const localY = (1 - t) * (1 - t) * startY + 2 * (1 - t) * t * controlY + t * t * startY;
    return { x: x + localX, y: y + localY };
  }
  if (el.kind === "cylinder") {
    if (side === "top") return ellipsePoint({ cx: width / 2, cy: 18, rx: width / 2 - 2, ry: 16 });
    if (side === "bottom") return ellipsePoint({ cx: width / 2, cy: height - 18, rx: width / 2 - 2, ry: 16 });
    return { x: x + (side === "right" ? width - 2 : 2), y: y + height * position };
  }
  let polygon = null;
  if (["diamond", "decision", "choice"].includes(el.kind)) polygon = [{ x: width / 2, y: 2 }, { x: width - 2, y: height / 2 }, { x: width / 2, y: height - 2 }, { x: 2, y: height / 2 }];
  if (el.kind === "triangle") polygon = [{ x: width / 2, y: 2 }, { x: width - 2, y: height - 2 }, { x: 2, y: height - 2 }];
  if (el.kind === "hexagon") polygon = [{ x: width * .18, y: 2 }, { x: width * .82, y: 2 }, { x: width - 2, y: height / 2 }, { x: width * .82, y: height - 2 }, { x: width * .18, y: height - 2 }, { x: 2, y: height / 2 }];
  if (el.kind === "parallelogram") polygon = [{ x: width * .15, y: 2 }, { x: width - 2, y: 2 }, { x: width * .85, y: height - 2 }, { x: 2, y: height - 2 }];
  if (el.kind === "package") {
    const tabWidth = Math.max(82, Math.min(width * .42, String(el.name || "").length * 7.4 + 28));
    polygon = [{ x: 0, y: 0 }, { x: tabWidth, y: 0 }, { x: tabWidth + 14, y: 26 }, { x: width, y: 26 }, { x: width, y: height }, { x: 0, y: height }];
  }
  if (el.kind === "deploymentNode") polygon = [{ x: 18, y: 0 }, { x: width, y: 0 }, { x: width, y: height - 18 }, { x: width - 18, y: height }, { x: 0, y: height }, { x: 0, y: 18 }];
  if (["artifact", "executableSoftware", "note"].includes(el.kind)) polygon = [{ x: 0, y: 0 }, { x: width - 24, y: 0 }, { x: width, y: 24 }, { x: width, y: height }, { x: 0, y: height }];
  if (el.kind === "signalSend") polygon = [{ x: 0, y: 0 }, { x: width - 28, y: 0 }, { x: width, y: height / 2 }, { x: width - 28, y: height }, { x: 0, y: height }];
  if (el.kind === "signalReceive") polygon = [{ x: 28, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 28, y: height }, { x: 0, y: height / 2 }];
  if (polygon) return polygonRayPoint(el, side, position, polygon);
  const inset = el.kind === "port" ? 4 : 0;
  if (side === "top") return { x: x + inset + (width - inset * 2) * position, y: y + inset };
  if (side === "right") return { x: x + width - inset, y: y + inset + (height - inset * 2) * position };
  if (side === "bottom") return { x: x + inset + (width - inset * 2) * position, y: y + height - inset };
  if (side === "left") return { x: x + inset, y: y + inset + (height - inset * 2) * position };
  return center(el);
}

const sidePoint = elementSidePoint;

function sideToward(el, toward) {
  const c = center(el);
  const dx = toward.x - c.x;
  const dy = toward.y - c.y;
  if (el.kind === "interfaceConnector") return dx >= 0 ? "right" : "left";
  return Math.abs(dx / el.view.width) >= Math.abs(dy / el.view.height) ? (dx >= 0 ? "right" : "left") : (dy >= 0 ? "bottom" : "top");
}

const sideVector = side => ({ top: { x: 0, y: -1 }, right: { x: 1, y: 0 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 } })[side] || { x: 1, y: 0 };

function orthogonalPoints(start, end, sourceSide, targetSide) {
  const stub = 24;
  const sourceVector = sideVector(sourceSide);
  const targetVector = sideVector(targetSide);
  const sourceStub = { x: start.x + sourceVector.x * stub, y: start.y + sourceVector.y * stub };
  const targetStub = { x: end.x + targetVector.x * stub, y: end.y + targetVector.y * stub };
  let points;
  const sourceHorizontal = sourceVector.x !== 0;
  const targetHorizontal = targetVector.x !== 0;
  if (sourceSide === targetSide) {
    if (sourceHorizontal) {
      const outsideX = sourceSide === "right" ? Math.max(sourceStub.x, targetStub.x) + stub : Math.min(sourceStub.x, targetStub.x) - stub;
      points = [start, sourceStub, { x: outsideX, y: sourceStub.y }, { x: outsideX, y: targetStub.y }, targetStub, end];
    } else {
      const outsideY = sourceSide === "bottom" ? Math.max(sourceStub.y, targetStub.y) + stub : Math.min(sourceStub.y, targetStub.y) - stub;
      points = [start, sourceStub, { x: sourceStub.x, y: outsideY }, { x: targetStub.x, y: outsideY }, targetStub, end];
    }
  } else if (sourceHorizontal && targetHorizontal) {
    const midX = (sourceStub.x + targetStub.x) / 2;
    points = [start, sourceStub, { x: midX, y: sourceStub.y }, { x: midX, y: targetStub.y }, targetStub, end];
  } else if (!sourceHorizontal && !targetHorizontal) {
    const midY = (sourceStub.y + targetStub.y) / 2;
    points = [start, sourceStub, { x: sourceStub.x, y: midY }, { x: targetStub.x, y: midY }, targetStub, end];
  } else {
    points = sourceHorizontal
      ? [start, sourceStub, { x: targetStub.x, y: sourceStub.y }, targetStub, end]
      : [start, sourceStub, { x: sourceStub.x, y: targetStub.y }, targetStub, end];
  }
  return points.filter((point, index) => !index || point.x !== points[index - 1].x || point.y !== points[index - 1].y);
}

function roundedPath(points, radius = 10) {
  if (points.length < 2) return "";
  let path = `M ${points[0].x} ${points[0].y}`;
  for (let index = 1; index < points.length - 1; index++) {
    const previous = points[index - 1];
    const corner = points[index];
    const next = points[index + 1];
    const beforeLength = Math.hypot(corner.x - previous.x, corner.y - previous.y);
    const afterLength = Math.hypot(next.x - corner.x, next.y - corner.y);
    const bend = Math.min(radius, beforeLength / 2, afterLength / 2);
    const before = { x: corner.x + (previous.x - corner.x) * bend / (beforeLength || 1), y: corner.y + (previous.y - corner.y) * bend / (beforeLength || 1) };
    const after = { x: corner.x + (next.x - corner.x) * bend / (afterLength || 1), y: corner.y + (next.y - corner.y) * bend / (afterLength || 1) };
    path += ` L ${before.x} ${before.y} Q ${corner.x} ${corner.y} ${after.x} ${after.y}`;
  }
  const end = points[points.length - 1];
  return `${path} L ${end.x} ${end.y}`;
}

function pathMidpoint(points) {
  const segments = points.slice(1).map((point, index) => ({ start: points[index], end: point, length: Math.hypot(point.x - points[index].x, point.y - points[index].y) }));
  const halfway = segments.reduce((sum, segment) => sum + segment.length, 0) / 2;
  let travelled = 0;
  for (const segment of segments) {
    if (travelled + segment.length >= halfway) {
      const ratio = (halfway - travelled) / (segment.length || 1);
      return { x: segment.start.x + (segment.end.x - segment.start.x) * ratio, y: segment.start.y + (segment.end.y - segment.start.y) * ratio };
    }
    travelled += segment.length;
  }
  return points[points.length - 1];
}

function pathMidpointGeometry(points) {
  const segments = points.slice(1).map((point, index) => ({ start: points[index], end: point, length: Math.hypot(point.x - points[index].x, point.y - points[index].y) }));
  const halfway = segments.reduce((sum, segment) => sum + segment.length, 0) / 2;
  let travelled = 0;
  for (const segment of segments) {
    if (travelled + segment.length >= halfway) {
      const ratio = (halfway - travelled) / (segment.length || 1);
      return {
        x: segment.start.x + (segment.end.x - segment.start.x) * ratio,
        y: segment.start.y + (segment.end.y - segment.start.y) * ratio,
        angle: Math.atan2(segment.end.y - segment.start.y, segment.end.x - segment.start.x) * 180 / Math.PI
      };
    }
    travelled += segment.length;
  }
  const end = points[points.length - 1];
  return { x: end.x, y: end.y, angle: 0 };
}

function renderInterfaceAssembly(points) {
  const midpoint = pathMidpointGeometry(points);
  return `<g class="interface-assembly" transform="translate(${midpoint.x} ${midpoint.y}) rotate(${midpoint.angle})" pointer-events="none">
    <rect x="-32" y="-13" width="64" height="26" rx="5" fill="#fff"/>
    <line x1="-30" y1="0" x2="-16" y2="0" stroke="#3c4658" stroke-width="2"/>
    <circle cx="-8" cy="0" r="8" fill="#fff" stroke="#3c4658" stroke-width="2"/>
    <path d="M 8 -10 A 10 10 0 0 1 8 10" fill="none" stroke="#3c4658" stroke-width="2"/>
    <line x1="8" y1="0" x2="30" y2="0" stroke="#3c4658" stroke-width="2"/>
  </g>`;
}

function relationshipGeometry(rel, byId) {
  const source = byId.get(rel.source);
  const target = byId.get(rel.target);
  if (!source || !target) return null;
  const sourceAnchor = rel.route?.sourceAnchor || { side: rel.route?.sourceSide || sideToward(source, center(target)), offset: 0.5 };
  const targetAnchor = rel.route?.targetAnchor || { side: rel.route?.targetSide || sideToward(target, center(source)), offset: 0.5 };
  const sourceSide = sourceAnchor.side || sideToward(source, center(target));
  const targetSide = targetAnchor.side || sideToward(target, center(source));
  const start = sidePoint(source, sourceSide, sourceAnchor.offset);
  const end = sidePoint(target, targetSide, targetAnchor.offset);
  const manual = Array.isArray(rel.route?.points) ? rel.route.points : [];
  const routeKind = rel.route?.path || "orthogonal";
  const curveControl = manual[0] || { x: (start.x + end.x) / 2, y: Math.min(start.y, end.y) - Math.max(40, Math.abs(end.x - start.x) * .12) };
  const points = routeKind === "curved" ? [start, curveControl, end] : manual.length ? [start, ...manual, end] : routeKind === "straight" ? [start, end] : orthogonalPoints(start, end, sourceSide, targetSide);
  const path = routeKind === "curved" ? `M ${start.x} ${start.y} Q ${curveControl.x} ${curveControl.y} ${end.x} ${end.y}` : routeKind === "rounded-orthogonal" || rel.style?.rounded !== false ? roundedPath(points) : `M ${points.map(point => `${point.x} ${point.y}`).join(" L ")}`;
  return { start, end, sourceSide, targetSide, points, path };
}

function segmentIntersection(a, b, c, d) {
  const ab = { x: b.x - a.x, y: b.y - a.y }; const cd = { x: d.x - c.x, y: d.y - c.y };
  const denominator = ab.x * cd.y - ab.y * cd.x;
  if (Math.abs(denominator) < .0001) return null;
  const ac = { x: c.x - a.x, y: c.y - a.y };
  const t = (ac.x * cd.y - ac.y * cd.x) / denominator; const u = (ac.x * ab.y - ac.y * ab.x) / denominator;
  if (t <= .04 || t >= .96 || u <= .04 || u >= .96) return null;
  return { x: a.x + ab.x * t, y: a.y + ab.y * t, dx: ab.x, dy: ab.y };
}

function relationshipJumps(relationships, byId) {
  const geometries = relationships.map(rel => relationshipGeometry(rel, byId));
  return relationships.map((rel, index) => {
    if (rel.style?.jump === "none" || rel.route?.path === "curved" || !geometries[index]) return [];
    const jumps = []; const points = geometries[index].points;
    for (let earlier = 0; earlier < index; earlier++) {
      const other = relationships[earlier]; const otherGeometry = geometries[earlier];
      if (!otherGeometry || other.route?.path === "curved" || [other.source, other.target].includes(rel.source) || [other.source, other.target].includes(rel.target)) continue;
      for (let segment = 1; segment < points.length; segment++) for (let otherSegment = 1; otherSegment < otherGeometry.points.length; otherSegment++) {
        const crossing = segmentIntersection(points[segment - 1], points[segment], otherGeometry.points[otherSegment - 1], otherGeometry.points[otherSegment]);
        if (crossing && !jumps.some(item => Math.hypot(item.x - crossing.x, item.y - crossing.y) < 8)) jumps.push(crossing);
      }
    }
    return jumps;
  });
}

function renderConnectorJumps(jumps, rel, background) {
  const color = rel.style?.color || "#3c4658"; const width = Number(rel.style?.width) || 2; const kind = rel.style?.jump || "arc";
  return jumps.map(({ x, y, dx, dy }) => {
    const length = Math.hypot(dx, dy) || 1; const ux = dx / length; const uy = dy / length; const px = -uy; const py = ux; const radius = 7;
    const start = { x: x - ux * radius, y: y - uy * radius }; const end = { x: x + ux * radius, y: y + uy * radius };
    const gap = `<path class="connector-jump connector-jump-gap" d="M ${start.x} ${start.y} L ${end.x} ${end.y}" fill="none" stroke="${esc(background)}" stroke-width="${Math.max(width + 5, 7)}" stroke-linecap="round" pointer-events="none"/>`;
    if (kind === "gap") return gap;
    const crest = { x: x + px * radius, y: y + py * radius };
    return `${gap}<path class="connector-jump connector-jump-arc" d="M ${start.x} ${start.y} Q ${crest.x} ${crest.y} ${end.x} ${end.y}" fill="none" stroke="${esc(color)}" stroke-width="${width}" stroke-linecap="round" pointer-events="none"/>`;
  }).join("");
}

function renderRelationship(rel, byId, jumps = [], background = "#f8fafc", portableText = false) {
  const geometry = relationshipGeometry(rel, byId);
  if (!geometry) return "";
  const { start: a, end: b, points, path } = geometry;
  const preset = relationshipStylePreset(rel.kind);
  const lineStyle = rel.style?.line || preset.line;
  const dash = lineStyle === "dashed" ? `stroke-dasharray="7 6"` : lineStyle === "dotted" ? `stroke-dasharray="2 6" stroke-linecap="round"` : "";
  const color = rel.style?.color || "#3c4658";
  const width = Number(rel.style?.width) || 2;
  const relClass = rel.kind === "dependency" ? "uml-dependency" : rel.kind === "interfaceConnector" ? "uml-interface-link" : "";
  const midpoint = pathMidpoint(points);
  const interfaceMidpoint = rel.kind === "interfaceConnector" ? pathMidpointGeometry(points) : null;
  const interfaceAngle = interfaceMidpoint ? interfaceMidpoint.angle * Math.PI / 180 : 0;
  const interfaceLabelDistance = interfaceMidpoint && Math.abs(Math.sin(interfaceAngle)) > 0.7 ? 62 : 26;
  const labelOffset = rel.route?.labelOffset || { x: 0, y: -8 };
  const labelX = (interfaceMidpoint ? interfaceMidpoint.x + Math.sin(interfaceAngle) * interfaceLabelDistance : midpoint.x) + (labelOffset.x ?? 0);
  const labelY = (interfaceMidpoint ? interfaceMidpoint.y - Math.cos(interfaceAngle) * interfaceLabelDistance : midpoint.y) + (labelOffset.y ?? -8);
  const startMarker = rel.style?.startMarker && rel.style.startMarker !== "auto" ? rel.style.startMarker : preset.startMarker;
  const endMarker = rel.style?.endMarker && rel.style.endMarker !== "auto" ? rel.style.endMarker : preset.endMarker;
  const startCap = renderConnectorCap(startMarker, points[1] || b, a, color);
  const endCap = renderConnectorCap(endMarker, points.at(-2) || a, b, color);
  const interrupt = rel.kind === "interruptFlow" ? renderInterruptZigZag(a, b) : "";
  const interfaceAssembly = rel.kind === "interfaceConnector" ? renderInterfaceAssembly(points) : "";
  const label = rel.label || (rel.kind === "interfaceConnector" ? "interface" : "");
  const richLabel = !portableText && rel.richText?.html && /<(b|strong|i|em|u|s|strike|span|font|p|div|ul|ol|li|a|br)\b/i.test(rel.richText.html)
    ? `<foreignObject x="${labelX - 80}" y="${labelY - 29}" width="160" height="48"><div xmlns="http://www.w3.org/1999/xhtml" style="background:rgba(255,255,255,.9);border-radius:4px;box-sizing:border-box;color:${esc(rel.style?.text || "#334155")};font-family:${esc(rel.style?.fontFamily || "Inter,Arial,sans-serif")};font-size:${Number(rel.style?.fontSize) || 12}px;line-height:1.25;overflow:hidden;padding:3px 5px;text-align:center">${rel.richText.html}</div></foreignObject>` : "";
  return `<g class="uml-edge ${relClass}" data-id="${esc(rel.id)}">
    <path class="edge-hit" d="${path}" fill="none" stroke="transparent" stroke-width="16"/>
    <path class="edge-path" d="${path}" fill="none" stroke="${esc(color)}" stroke-width="${width}" stroke-linejoin="round" ${dash}/>
    ${renderConnectorJumps(jumps, rel, background)}
    ${interfaceAssembly}
    ${startCap}
    ${endCap}
    ${interrupt}
    ${richLabel || (label ? `<rect class="edge-label-bg" x="${labelX - 48}" y="${labelY - 15}" width="96" height="22" rx="4" fill="#ffffff" opacity=".88"/><text x="${labelX}" y="${labelY}" text-anchor="middle" class="edge-label">${esc(label)}</text>` : "")}
  </g>`;
}

function renderConnectorCap(kind, start, end, color = "#3c4658") {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const px = -uy;
  const py = ux;
  const point = (distance, spread) => ({
    x: end.x - ux * distance + px * spread,
    y: end.y - uy * distance + py * spread
  });
  const p1 = point(18, 8);
  const p2 = point(18, -8);
  if (kind === "none") return "";
  if (kind === "openArrow") {
    return `<path class="connector-cap open-arrow" d="M ${p1.x} ${p1.y} L ${end.x} ${end.y} L ${p2.x} ${p2.y}" fill="none" stroke="${esc(color)}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`;
  }
  if (kind === "triangle") {
    const base = point(20, 0);
    const t1 = point(22, 10);
    const t2 = point(22, -10);
    return `<path class="connector-cap hollow-triangle" d="M ${end.x} ${end.y} L ${t1.x} ${t1.y} L ${t2.x} ${t2.y} Z" fill="#fff" stroke="${esc(color)}" stroke-width="2" stroke-linejoin="round"/><line x1="${base.x}" y1="${base.y}" x2="${end.x}" y2="${end.y}" stroke="${esc(color)}" stroke-width="2" opacity="0"/>`;
  }
  if (["openDiamond", "filledDiamond"].includes(kind)) {
    const d1 = point(12, 8);
    const d2 = point(24, 0);
    const d3 = point(12, -8);
    const fill = kind === "filledDiamond" ? color : "#fff";
    return `<path class="connector-cap ${kind}" d="M ${end.x} ${end.y} L ${d1.x} ${d1.y} L ${d2.x} ${d2.y} L ${d3.x} ${d3.y} Z" fill="${esc(fill)}" stroke="${esc(color)}" stroke-width="2" stroke-linejoin="round"/>`;
  }
  if (kind === "filledArrow") {
    return `<path class="connector-cap filled-arrow" d="M ${p1.x} ${p1.y} L ${end.x} ${end.y} L ${p2.x} ${p2.y} Z" fill="${esc(color)}" stroke="${esc(color)}" stroke-width="2" stroke-linejoin="round"/>`;
  }
  if (kind === "circle") return `<circle cx="${end.x}" cy="${end.y}" r="7" fill="#fff" stroke="${esc(color)}" stroke-width="2"/>`;
  if (kind === "cross") {
    const c1 = point(8, 8); const c2 = point(8, -8); const c3 = point(-8, 8); const c4 = point(-8, -8);
    return `<path class="connector-cap cross" d="M ${c1.x} ${c1.y} L ${c4.x} ${c4.y} M ${c2.x} ${c2.y} L ${c3.x} ${c3.y}" fill="none" stroke="${esc(color)}" stroke-width="2.5"/>`;
  }
  return "";
}

function renderInterruptZigZag(start, end) {
  const midX = (start.x + end.x) / 2;
  const midY = (start.y + end.y) / 2;
  return `<path class="interrupt-zigzag" d="M ${midX - 18} ${midY - 10} L ${midX - 6} ${midY + 10} L ${midX + 6} ${midY - 10} L ${midX + 18} ${midY + 10}" fill="none" stroke="#b42318" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`;
}

function renderElement(el, portableText = false) {
  const { x, y, width: w, height: h } = el.view;
  const name = esc(el.name);
  const stereo = el.view?.style?.hideStereotype ? "" : el.stereotype ? `«${esc(el.stereotype)}»` : "";
  const textScale = Number(el.view?.style?.textScale || 1);
  const visual = { fill: "#ffffff", stroke: "#233044", text: "#172033", opacity: 1, strokeWidth: 2, cornerRadius: 4, ...(el.view?.style || {}) };
  const surface = `fill="${esc(visual.fill)}" stroke="${esc(visual.stroke)}" stroke-width="${Number(visual.strokeWidth) || 2}" opacity="${Number(visual.opacity) || 1}"`;
  const fontSize = Number(visual.fontSize) || Math.round(14 * textScale * 10) / 10;
  const generalKinds = new Set(["rectangle", "roundedRectangle", "ellipse", "circle", "diamond", "triangle", "hexagon", "parallelogram", "cylinder", "document", "cloud", "container", "text", "waypoint"]);
  const externalRichLabel = (portableText || !generalKinds.has(el.kind)) && Boolean(el.richText?.html || el.stereotypeRichText?.plainText || el.documentationRichText?.plainText);
  const textVars = `--title-size:${fontSize}px;--member-size:${Math.max(8, fontSize - 2)}px;--stereo-size:${Math.max(8, fontSize - 3)}px;--label-opacity:${externalRichLabel ? 0 : 1};color:${esc(visual.text)};font-family:${esc(visual.fontFamily || "Inter,Arial,sans-serif")};font-weight:${esc(visual.fontWeight || 700)};font-style:${esc(visual.fontStyle || "normal")};text-decoration:${esc(visual.textDecoration || "none")}`;
  const titleText = truncateText(el.name, maxCharsFor(w - 16, textScale, 8));
  const body = textLines(el.properties?.body || "");
  const containsElements = Boolean(el.properties?.containsElements);
  const centeredBody = (centerY, maxLines = 2) => textBlock(body.length ? body : [titleText], { x: w / 2, y: centerY, width: w - 18, className: "node-title", anchor: "middle", lineHeight: Math.max(15, 17 * textScale), maxLines, textScale });
  const hasRichName = el.richText?.html && /<(b|strong|i|em|u|s|strike|span|font|p|div|ul|ol|li|a|br)\b/i.test(el.richText.html);
  const hasShapeDetails = el.kind !== "text" && Boolean(el.stereotypeRichText?.plainText || el.documentationRichText?.plainText);
  const richBody = !portableText && (hasRichName || hasShapeDetails)
    ? '<foreignObject x="6" y="4" width="' + Math.max(1, w - 12) + '" height="' + Math.max(1, containsElements ? Math.min(h - 8, 46) : h - 8) + '"><div xmlns="http://www.w3.org/1999/xhtml" class="shape-rich-label" style="box-sizing:border-box;color:' + esc(visual.text) + ';font-family:' + esc(visual.fontFamily || "Inter,Arial,sans-serif") + ';font-size:' + fontSize + 'px;text-align:' + esc(visual.textAlign || "center") + ';height:100%;overflow:hidden;display:flex;flex-direction:column;justify-content:' + (containsElements || visual.verticalAlign === "top" ? "flex-start" : visual.verticalAlign === "bottom" ? "flex-end" : "center") + '">' + (el.stereotypeRichText?.plainText ? '<div class="shape-rich-stereotype" style="font-size:.8em;opacity:.72">«' + el.stereotypeRichText.html + '»</div>' : '') + '<div class="shape-rich-name" style="font-weight:700">' + (el.richText?.html || esc(el.name)) + '</div>' + (el.kind !== "text" && el.documentationRichText?.plainText ? '<div class="shape-rich-description" style="font-size:.85em;font-weight:400;margin-top:.35em">' + el.documentationRichText.html + '</div>' : '') + '</div></foreignObject>'
    : "";
  // Symbols such as actors, endpoints, messages, and waypoints have no usable
  // interior in their normal UML notation. When one becomes a parent, switch
  // it to an explicit container presentation so children are visibly inside a
  // surface rather than merely inside an invisible rectangular view box.
  const compactContainerKinds = new Set(["actor", "actorLifeline", "boundary", "control", "entity", "choice", "junction", "historyShallow", "historyDeep", "entryPoint", "exitPoint", "gate", "terminate", "flowFinal", "start", "end", "initialState", "finalState", "forkJoin", "lifeline", "activation", "message", "port", "interfaceConnector", "text", "waypoint"]);
  if (containsElements && compactContainerKinds.has(el.kind)) {
    const kindLabel = esc(el.kind.replace(/([A-Z])/g, " $1").replace(/^./, value => value.toUpperCase()));
    return `<g class="uml-node uml-container-frame" style="${textVars}" data-id="${esc(el.id)}" transform="translate(${x} ${y})">
      <rect x="0" y="0" width="${w}" height="${h}" rx="8" ${surface}/>
      <rect x="0" y="0" width="${w}" height="42" rx="8" fill="${esc(visual.fill)}" stroke="${esc(visual.stroke)}" stroke-width="${Number(visual.strokeWidth) || 2}"/>
      <line x1="0" y1="42" x2="${w}" y2="42" stroke="${esc(visual.stroke)}"/>
      ${richBody || `<text x="14" y="27" class="node-title">${titleText}</text>`}
      <text x="${w - 14}" y="27" text-anchor="end" fill="${esc(visual.text)}" font-family="Inter,Arial,sans-serif" font-size="10" opacity=".62">${kindLabel}</text>
    </g>`;
  }
  const drawCompartment = (top = 42) => {
    const attrs = el.properties?.attributes || [];
    const ops = el.properties?.operations || [];
    const lineHeight = Math.max(15, Math.round(17 * textScale));
    const available = Math.max(0, h - top - 18);
    const attrMax = Math.max(0, Math.min(attrs.length, Math.floor(available * 0.48 / lineHeight)));
    const divider = Math.min(h - 34, top + 14 + attrMax * lineHeight);
    const opMax = Math.max(0, Math.floor((h - divider - 14) / lineHeight));
    const richAttrs = !portableText && (el.properties?.attributesRichText || []).some(value => value?.html && value.html !== esc(value.plainText));
    const richOps = !portableText && (el.properties?.operationsRichText || []).some(value => value?.html && value.html !== esc(value.plainText));
    return `
      <line x1="0" y1="${top}" x2="${w}" y2="${top}" stroke="#233044" stroke-width="1.5"/>
      ${richAttrs ? `<foreignObject x="10" y="${top + 5}" width="${w - 20}" height="${Math.max(1, divider - top - 8)}"><div xmlns="http://www.w3.org/1999/xhtml" style="font:12px Inter,Arial,sans-serif;overflow:hidden">${el.properties.attributesRichText.map(value => `<div>${value.html}</div>`).join("")}</div></foreignObject>` : textBlock(attrs, { x: 12, y: top + lineHeight, width: w - 24, lineHeight, maxLines: attrMax, textScale })}
      <line x1="0" y1="${divider}" x2="${w}" y2="${divider}" stroke="#233044" stroke-width="1.2"/>
      ${richOps ? `<foreignObject x="10" y="${divider + 5}" width="${w - 20}" height="${Math.max(1, h - divider - 8)}"><div xmlns="http://www.w3.org/1999/xhtml" style="font:12px Inter,Arial,sans-serif;overflow:hidden">${el.properties.operationsRichText.map(value => `<div>${value.html}</div>`).join("")}</div></foreignObject>` : textBlock(ops, { x: 12, y: divider + lineHeight, width: w - 24, lineHeight, maxLines: opMax, textScale })}
    `;
  };
  if (generalKinds.has(el.kind)) {
    let shape = `<rect x="0" y="0" width="${w}" height="${h}" rx="${el.kind === "roundedRectangle" ? Math.max(12, Number(visual.cornerRadius) || 18) : el.kind === "container" ? 8 : Number(visual.cornerRadius) || 0}" ${surface}/>`;
    if (el.kind === "ellipse" || el.kind === "circle") shape = `<ellipse cx="${w / 2}" cy="${h / 2}" rx="${w / 2 - 3}" ry="${h / 2 - 3}" ${surface}/>`;
    if (el.kind === "diamond") shape = `<polygon points="${w / 2},2 ${w - 2},${h / 2} ${w / 2},${h - 2} 2,${h / 2}" ${surface}/>`;
    if (el.kind === "triangle") shape = `<polygon points="${w / 2},2 ${w - 2},${h - 2} 2,${h - 2}" ${surface}/>`;
    if (el.kind === "hexagon") shape = `<polygon points="${w * .18},2 ${w * .82},2 ${w - 2},${h / 2} ${w * .82},${h - 2} ${w * .18},${h - 2} 2,${h / 2}" ${surface}/>`;
    if (el.kind === "parallelogram") shape = `<polygon points="${w * .15},2 ${w - 2},2 ${w * .85},${h - 2} 2,${h - 2}" ${surface}/>`;
    if (el.kind === "cylinder") shape = `<path d="M 2 18 C 2 2 ${w - 2} 2 ${w - 2} 18 V ${h - 18} C ${w - 2} ${h - 2} 2 ${h - 2} 2 ${h - 18} Z M 2 18 C 2 34 ${w - 2} 34 ${w - 2} 18" ${surface}/>`;
    if (el.kind === "document") shape = `<path d="M 2 2 H ${w - 2} V ${h - 18} Q ${w * .75} ${h - 2} ${w / 2} ${h - 18} Q ${w * .25} ${h - 34} 2 ${h - 18} Z" ${surface}/>`;
    if (el.kind === "cloud") shape = `<path d="M ${w * .2} ${h * .76} C ${w * .02} ${h * .72} ${w * .05} ${h * .42} ${w * .24} ${h * .42} C ${w * .25} ${h * .18} ${w * .53} ${h * .08} ${w * .65} ${h * .3} C ${w * .88} ${h * .2} ${w * .98} ${h * .52} ${w * .82} ${h * .66} C ${w * .75} ${h * .84} ${w * .36} ${h * .85} ${w * .2} ${h * .76} Z" ${surface}/>`;
    if (el.kind === "text") shape = "";
    if (el.kind === "waypoint") shape = `<circle cx="${w / 2}" cy="${h / 2}" r="${Math.min(w, h) / 2 - 2}" ${surface}/>`;
    const headerLine = el.kind === "container" || containsElements && ["rectangle", "roundedRectangle"].includes(el.kind) ? `<line x1="0" y1="42" x2="${w}" y2="42" stroke="${esc(visual.stroke)}"/>` : "";
    return `<g class="uml-node uml-general-shape" style="${textVars};color:${esc(visual.text)}" data-id="${esc(el.id)}" transform="translate(${x} ${y})">${shape}${headerLine}${el.kind === "waypoint" ? "" : richBody || centeredBody(el.kind === "container" || containsElements ? 27 : h / 2)}</g>`;
  }
  if (["choice", "junction"].includes(el.kind)) {
    return `<g class="uml-node" style="${textVars}" data-id="${esc(el.id)}" transform="translate(${x} ${y})"><${el.kind === "choice" ? "polygon" : "circle"} ${el.kind === "choice" ? `points="${w / 2},3 ${w - 3},${h / 2} ${w / 2},${h - 3} 3,${h / 2}"` : `cx="${w / 2}" cy="${h / 2}" r="${Math.min(w, h) / 2 - 3}"`} ${surface}/></g>`;
  }
  if (["historyShallow", "historyDeep", "entryPoint", "exitPoint", "gate"].includes(el.kind)) {
    const label = el.kind === "historyShallow" ? "H" : el.kind === "historyDeep" ? "H*" : el.kind === "entryPoint" ? "in" : el.kind === "exitPoint" ? "out" : "";
    return `<g class="uml-node" style="${textVars}" data-id="${esc(el.id)}" transform="translate(${x} ${y})"><circle cx="${w / 2}" cy="${h / 2}" r="${Math.min(w, h) / 2 - 3}" ${surface}/><text x="${w / 2}" y="${h / 2 + 5}" text-anchor="middle" class="node-title">${label}</text></g>`;
  }
  if (el.kind === "terminate") return `<g class="uml-node" data-id="${esc(el.id)}" transform="translate(${x} ${y})"><line x1="8" y1="8" x2="${w - 8}" y2="${h - 8}" stroke="${esc(visual.stroke)}" stroke-width="4"/><line x1="${w - 8}" y1="8" x2="8" y2="${h - 8}" stroke="${esc(visual.stroke)}" stroke-width="4"/></g>`;
  if (el.kind === "flowFinal") return `<g class="uml-node" data-id="${esc(el.id)}" transform="translate(${x} ${y})"><circle cx="${w / 2}" cy="${h / 2}" r="${Math.min(w, h) / 2 - 5}" fill="#fff" stroke="${esc(visual.stroke)}" stroke-width="2"/><line x1="13" y1="13" x2="${w - 13}" y2="${h - 13}" stroke="${esc(visual.stroke)}" stroke-width="3"/></g>`;
  if (el.kind === "compositeState") return `<g class="uml-node" style="${textVars}" data-id="${esc(el.id)}" transform="translate(${x} ${y})"><rect x="0" y="0" width="${w}" height="${h}" rx="18" ${surface}/><line x1="0" y1="42" x2="${w}" y2="42" stroke="${esc(visual.stroke)}"/><text x="${w / 2}" y="27" text-anchor="middle" class="node-title">${titleText}</text><text x="14" y="67" class="stereo">composite region</text></g>`;
  if (el.kind === "actorLifeline") return `<g class="uml-node" style="${textVars}" data-id="${esc(el.id)}" transform="translate(${x} ${y})"><circle cx="${w / 2}" cy="18" r="12" fill="#fff" stroke="#233044" stroke-width="2"/><line x1="${w / 2}" y1="30" x2="${w / 2}" y2="58" stroke="#233044" stroke-width="2"/><line x1="${w / 2 - 22}" y1="40" x2="${w / 2 + 22}" y2="40" stroke="#233044" stroke-width="2"/><line x1="${w / 2}" y1="58" x2="${w / 2 - 18}" y2="78" stroke="#233044" stroke-width="2"/><line x1="${w / 2}" y1="58" x2="${w / 2 + 18}" y2="78" stroke="#233044" stroke-width="2"/><text x="${w / 2}" y="98" text-anchor="middle" class="node-title">${titleText}</text><line x1="${w / 2}" y1="108" x2="${w / 2}" y2="${h}" stroke="#697386" stroke-width="2" stroke-dasharray="8 7"/></g>`;
  if (["combinedFragment", "expansionRegion"].includes(el.kind)) {
    const operator = el.kind === "combinedFragment" ? (el.properties?.operator || "alt") : "expansion";
    return `<g class="uml-node" style="${textVars}" data-id="${esc(el.id)}" transform="translate(${x} ${y})"><rect x="0" y="0" width="${w}" height="${h}" fill="none" stroke="${esc(visual.stroke)}" stroke-width="2" ${el.kind === "expansionRegion" ? 'stroke-dasharray="7 5"' : ""}/><path d="M 0 0 H 105 L 126 28 H 0 Z" fill="#edf5ff" stroke="${esc(visual.stroke)}"/><text x="12" y="19" class="node-title">${esc(operator)}</text><text x="16" y="52" class="edge-label">${titleText}</text></g>`;
  }
  if (["class", "abstractClass", "enumeration", "dataType", "object"].includes(el.kind)) {
    const attrs = el.kind === "enumeration" ? (el.properties?.attributes || []) : null;
    const titleDecoration = el.kind === "object" ? "text-decoration:underline" : el.kind === "abstractClass" ? "font-style:italic" : "";
    const title = truncateText(name, maxCharsFor(w - 20, textScale, 8));
    const enumMax = Math.max(0, Math.floor((h - 56) / Math.max(15, 18 * textScale)));
    return `<g class="uml-node uml-${esc(el.kind)}" style="${textVars}" data-id="${esc(el.id)}" transform="translate(${x} ${y})">
      <rect x="0" y="0" width="${w}" height="${h}" rx="4" fill="#ffffff" stroke="#233044" stroke-width="2"/>
      <rect x="0" y="0" width="${w}" height="42" rx="4" fill="#edf5ff" stroke="#233044" stroke-width="2"/>
      ${stereo ? `<text x="${w / 2}" y="16" text-anchor="middle" class="stereo">${stereo}</text>` : ""}
      <text x="${w / 2}" y="${stereo ? 33 : 27}" text-anchor="middle" class="node-title" style="${titleDecoration}">${title}</text>
      ${attrs ? `<line x1="0" y1="42" x2="${w}" y2="42" stroke="#233044" stroke-width="1.5"/>${textBlock(attrs, { x: 14, y: 64, width: w - 28, lineHeight: Math.max(15, 18 * textScale), maxLines: enumMax, textScale })}` : drawCompartment(42)}
    </g>`;
  }
  if (el.kind === "actor") {
    return `<g class="uml-node" style="${textVars}" data-id="${esc(el.id)}" transform="translate(${x} ${y})">
      <circle cx="${w / 2}" cy="22" r="15" fill="#fff" stroke="#233044" stroke-width="2"/>
      <line x1="${w / 2}" y1="37" x2="${w / 2}" y2="72" stroke="#233044" stroke-width="2"/>
      <line x1="${w / 2 - 28}" y1="50" x2="${w / 2 + 28}" y2="50" stroke="#233044" stroke-width="2"/>
      <line x1="${w / 2}" y1="72" x2="${w / 2 - 26}" y2="102" stroke="#233044" stroke-width="2"/>
      <line x1="${w / 2}" y1="72" x2="${w / 2 + 26}" y2="102" stroke="#233044" stroke-width="2"/>
      <text x="${w / 2}" y="${h + 18}" text-anchor="middle" class="node-title">${titleText}</text>
    </g>`;
  }
  if (["boundary", "control", "entity"].includes(el.kind)) {
    const cy = 38;
    const icon = el.kind === "boundary"
      ? `<circle cx="${w / 2}" cy="${cy}" r="26" fill="#fff" stroke="#233044" stroke-width="2"/><line x1="${w / 2 - 42}" y1="${cy - 22}" x2="${w / 2 - 42}" y2="${cy + 22}" stroke="#233044" stroke-width="2"/><line x1="${w / 2 - 42}" y1="${cy}" x2="${w / 2 - 26}" y2="${cy}" stroke="#233044" stroke-width="2"/>`
      : el.kind === "control"
        ? `<circle cx="${w / 2}" cy="${cy}" r="28" fill="#fff" stroke="#233044" stroke-width="2"/><path d="M ${w / 2 + 10} ${cy - 28} L ${w / 2 + 24} ${cy - 42} M ${w / 2 + 10} ${cy - 28} L ${w / 2 + 27} ${cy - 26}" stroke="#233044" stroke-width="2" fill="none"/>`
        : `<circle cx="${w / 2}" cy="${cy}" r="28" fill="#fff" stroke="#233044" stroke-width="2"/><line x1="${w / 2 - 28}" y1="${cy + 20}" x2="${w / 2 + 28}" y2="${cy + 20}" stroke="#233044" stroke-width="2"/>`;
    return `<g class="uml-node" style="${textVars}" data-id="${esc(el.id)}" transform="translate(${x} ${y})">
      ${icon}
      <text x="${w / 2}" y="${h - 10}" text-anchor="middle" class="node-title">${titleText}</text>
    </g>`;
  }
  if (el.kind === "useCase") {
    return `<g class="uml-node" style="${textVars}" data-id="${esc(el.id)}" transform="translate(${x} ${y})">
      <ellipse cx="${w / 2}" cy="${h / 2}" rx="${w / 2 - 6}" ry="${h / 2 - 8}" fill="#fffefb" stroke="#233044" stroke-width="2"/>
      ${centeredBody(h / 2)}
    </g>`;
  }
  if (["decision", "merge"].includes(el.kind)) {
    return `<g class="uml-node" style="${textVars}" data-id="${esc(el.id)}" transform="translate(${x} ${y})">
      <polygon points="${w / 2},4 ${w - 6},${h / 2} ${w / 2},${h - 4} 6,${h / 2}" fill="#fff" stroke="#233044" stroke-width="2"/>
      ${centeredBody(h / 2)}
    </g>`;
  }
  if (["start", "initialState"].includes(el.kind)) {
    const r = Math.min(w, h) / 2 - 4;
    return `<g class="uml-node" style="${textVars}" data-id="${esc(el.id)}" transform="translate(${x} ${y})">
      <circle cx="${w / 2}" cy="${h / 2}" r="${r}" fill="#233044" stroke="#233044" stroke-width="2"/>
    </g>`;
  }
  if (["end", "finalState"].includes(el.kind)) {
    const r = Math.min(w, h) / 2 - 6;
    return `<g class="uml-node" style="${textVars}" data-id="${esc(el.id)}" transform="translate(${x} ${y})">
      <circle cx="${w / 2}" cy="${h / 2}" r="${r}" fill="#fff" stroke="#233044" stroke-width="2"/>
      <circle cx="${w / 2}" cy="${h / 2}" r="${r - 8}" fill="#233044"/>
    </g>`;
  }
  if (el.kind === "activity") {
    return `<g class="uml-node" style="${textVars}" data-id="${esc(el.id)}" transform="translate(${x} ${y})">
      <rect x="0" y="0" width="${w}" height="${h}" rx="${Math.min(28, h / 2)}" fill="#fffefb" stroke="#233044" stroke-width="2"/>
      ${centeredBody(h / 2)}
    </g>`;
  }
  if (el.kind === "activityObject") {
    return `<g class="uml-node" style="${textVars}" data-id="${esc(el.id)}" transform="translate(${x} ${y})">
      <rect x="0" y="0" width="${w}" height="${h}" rx="0" fill="#ffffff" stroke="#233044" stroke-width="2"/>
      <text x="${w / 2}" y="${h / 2 + 5}" text-anchor="middle" class="node-title">${name}</text>
    </g>`;
  }
  if (el.kind === "guard") {
    return `<g class="uml-node" style="${textVars}" data-id="${esc(el.id)}" transform="translate(${x} ${y})">
      <rect x="0" y="0" width="${w}" height="${h}" rx="2" fill="#ffffff" stroke="#233044" stroke-width="2"/>
      <text x="${w / 2}" y="${h / 2 + 5}" text-anchor="middle" class="node-title">:${esc(truncateText(el.name, maxCharsFor(w - 20, textScale, 8)))}</text>
    </g>`;
  }
  if (el.kind === "interruptibleRegion") {
    return `<g class="uml-node" style="${textVars}" data-id="${esc(el.id)}" transform="translate(${x} ${y})">
      <rect x="0" y="0" width="${w}" height="${h}" rx="22" fill="none" stroke="#7b8798" stroke-width="2" stroke-dasharray="8 6"/>
      ${textBlock(body.length ? body : [el.name], { x: 16, y: 28, width: w - 32, className: "node-title", lineHeight: Math.max(15, 17 * textScale), maxLines: Math.max(1, Math.floor((h - 24) / Math.max(15, 17 * textScale))), textScale })}
    </g>`;
  }
  if (el.kind === "activityFrame") {
    return `<g class="uml-node" style="${textVars}" data-id="${esc(el.id)}" transform="translate(${x} ${y})">
      <rect x="0" y="0" width="${w}" height="${h}" rx="8" fill="none" stroke="#233044" stroke-width="2"/>
      <path d="M 0 0 H 124 L 146 28 H 0 Z" fill="#edf5ff" stroke="#233044" stroke-width="2"/>
      <text x="14" y="19" class="node-title">act ${esc(truncateText(el.name, maxCharsFor(120, textScale, 8)))}</text>
    </g>`;
  }
  if (["signalSend", "signalReceive"].includes(el.kind)) {
    const points = el.kind === "signalSend"
      ? `0,0 ${w - 28},0 ${w},${h / 2} ${w - 28},${h} 0,${h}`
      : `28,0 ${w},0 ${w},${h} 28,${h} 0,${h / 2}`;
    return `<g class="uml-node" style="${textVars}" data-id="${esc(el.id)}" transform="translate(${x} ${y})">
      <polygon points="${points}" fill="#ffffff" stroke="#233044" stroke-width="2"/>
      ${centeredBody(h / 2)}
    </g>`;
  }
  if (el.kind === "state") {
    const separators = containsElements && Array.isArray(el.properties?.concurrentSeparatorOffsets)
      ? el.properties.concurrentSeparatorOffsets.filter(offset => Number(offset) > 42 && Number(offset) < h).map(offset => `<line class="state-region-separator" x1="0" y1="${Number(offset)}" x2="${w}" y2="${Number(offset)}" stroke="${esc(visual.stroke)}" stroke-width="1.5"/>`).join("")
      : "";
    return `<g class="uml-node" style="${textVars}" data-id="${esc(el.id)}" transform="translate(${x} ${y})">
      <rect x="0" y="0" width="${w}" height="${h}" rx="18" ${surface}/>
      ${containsElements ? `<line x1="0" y1="42" x2="${w}" y2="42" stroke="${esc(visual.stroke)}"/><text x="${w / 2}" y="27" text-anchor="middle" class="node-title">${titleText}</text>${separators}` : centeredBody(h / 2)}
    </g>`;
  }
  if (el.kind === "forkJoin") {
    return `<g class="uml-node" style="${textVars}" data-id="${esc(el.id)}" transform="translate(${x} ${y})">
      <rect x="0" y="0" width="${w}" height="${h}" rx="2" fill="#233044" stroke="#233044" stroke-width="2"/>
      <text x="${w / 2}" y="${h + 18}" text-anchor="middle" class="edge-label">${name}</text>
    </g>`;
  }
  if (["swimlane", "partition"].includes(el.kind)) {
    const laneCount = Number(el.properties?.laneCount || 3);
    const laneWidth = w / laneCount;
    return `<g class="uml-node" style="${textVars}" data-id="${esc(el.id)}" transform="translate(${x} ${y})">
      <rect x="0" y="0" width="${w}" height="${h}" rx="4" fill="#f8fafc" stroke="#7b8798" stroke-width="2"/>
      <rect x="0" y="0" width="${w}" height="38" fill="#e9eef6" stroke="#7b8798" stroke-width="1.5"/>
      ${Array.from({ length: laneCount - 1 }, (_, i) => `<line x1="${laneWidth * (i + 1)}" y1="38" x2="${laneWidth * (i + 1)}" y2="${h}" stroke="#b8c2d1" stroke-width="1.5"/>`).join("")}
      <text x="${w / 2}" y="25" text-anchor="middle" class="node-title">${titleText}</text>
    </g>`;
  }
  if (el.kind === "lifeline") {
    return `<g class="uml-node" style="${textVars}" data-id="${esc(el.id)}" transform="translate(${x} ${y})">
      <rect x="0" y="0" width="${w}" height="46" rx="3" fill="#fff" stroke="#233044" stroke-width="2"/>
      <text x="${w / 2}" y="29" text-anchor="middle" class="node-title">${titleText}</text>
      <line x1="${w / 2}" y1="46" x2="${w / 2}" y2="${h}" stroke="#697386" stroke-width="2" stroke-dasharray="8 7"/>
    </g>`;
  }
  if (el.kind === "activation") {
    return `<g class="uml-node" style="${textVars}" data-id="${esc(el.id)}" transform="translate(${x} ${y})">
      <rect x="0" y="0" width="${w}" height="${h}" rx="3" fill="#ffffff" stroke="#233044" stroke-width="2"/>
      <text x="${w / 2}" y="${h + 18}" text-anchor="middle" class="edge-label">${titleText}</text>
    </g>`;
  }
  if (el.kind === "frame") {
    return `<g class="uml-node" style="${textVars}" data-id="${esc(el.id)}" transform="translate(${x} ${y})">
      <rect x="0" y="0" width="${w}" height="${h}" rx="2" fill="none" stroke="#233044" stroke-width="2"/>
      <path d="M 0 0 H 92 L 112 24 H 0 Z" fill="#edf5ff" stroke="#233044" stroke-width="2"/>
      <text x="14" y="17" class="node-title">${esc(truncateText(el.name, maxCharsFor(88, textScale, 8)))}</text>
    </g>`;
  }
  if (el.kind === "message") {
    const p1 = { x: w - 24, y: h / 2 - 8 };
    const p2 = { x: w - 24, y: h / 2 + 8 };
    return `<g class="uml-node" style="${textVars}" data-id="${esc(el.id)}" transform="translate(${x} ${y})">
      <line x1="4" y1="${h / 2}" x2="${w - 8}" y2="${h / 2}" stroke="#233044" stroke-width="2"/>
      <path d="M ${p1.x} ${p1.y} L ${w - 8} ${h / 2} L ${p2.x} ${p2.y}" fill="none" stroke="#233044" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      <text x="${w / 2}" y="${h / 2 - 8}" text-anchor="middle" class="edge-label">${titleText}</text>
    </g>`;
  }
  if (["component", "subsystem"].includes(el.kind)) {
    const isSubsystem = el.kind === "subsystem";
    const inner = (el.properties?.attributes || []).slice(0, 3);
    const componentIcon = el.view?.style?.showComponentIcon === false ? "" : `<rect x="${w - 48}" y="16" width="28" height="22" fill="${esc(visual.fill)}" stroke="${esc(visual.stroke)}" stroke-width="1.7"/><rect x="${w - 58}" y="21" width="16" height="7" fill="${esc(visual.fill)}" stroke="${esc(visual.stroke)}" stroke-width="1.4"/><rect x="${w - 58}" y="31" width="16" height="7" fill="${esc(visual.fill)}" stroke="${esc(visual.stroke)}" stroke-width="1.4"/>`;
    return `<g class="uml-node" style="${textVars}" data-id="${esc(el.id)}" transform="translate(${x} ${y})">
      <rect x="0" y="0" width="${w}" height="${h}" rx="${Number(visual.cornerRadius) || 0}" fill="${esc(visual.fill)}" stroke="${esc(visual.stroke)}" stroke-width="${Number(visual.strokeWidth) || 2}" opacity="${Number(visual.opacity) || 1}"/>
      ${componentIcon}
      ${stereo ? `<text x="${w / 2}" y="24" text-anchor="middle" class="stereo">${stereo}</text>` : ""}
      <text x="${w / 2}" y="${stereo ? 46 : 36}" text-anchor="middle" class="node-title">${titleText}</text>
      ${isSubsystem ? `<line x1="0" y1="64" x2="${w}" y2="64" stroke="#8792a2" stroke-width="1.4"/>${textBlock(inner, { x: 18, y: 92, width: w - 36, lineHeight: 24, maxLines: Math.max(1, Math.floor((h - 82) / 24)), textScale })}` : ""}
    </g>`;
  }
  if (["process", "thread", "task"].includes(el.kind)) {
    const semantics = EXECUTION_SEMANTICS[el.kind];
    return `<g class="uml-node uml-execution-unit uml-${esc(el.kind)}" data-profile="${semantics.profile}" style="${textVars}" data-id="${esc(el.id)}" transform="translate(${x} ${y})">
      <rect x="0" y="0" width="${w}" height="${h}" rx="4" fill="#fbfdff" stroke="#233044" stroke-width="2"/>
      <line x1="9" y1="2" x2="9" y2="${h - 2}" stroke="#233044" stroke-width="2"/>
      <line x1="${w - 9}" y1="2" x2="${w - 9}" y2="${h - 2}" stroke="#233044" stroke-width="2"/>
      <rect x="16" y="12" width="${semantics.profile === "AADL" ? 42 : 66}" height="20" rx="3" fill="${semantics.profile === "AADL" ? "#e8f3ff" : "#e9f7ef"}" stroke="#64748b" stroke-width="1"/>
      <text x="${semantics.profile === "AADL" ? 37 : 49}" y="26" text-anchor="middle" class="stereo">${semantics.profile}</text>
      <text x="${w / 2}" y="25" text-anchor="middle" class="stereo">«${semantics.keyword}»</text>
      <text x="${w / 2}" y="55" text-anchor="middle" class="node-title">${titleText}</text>
      <text x="${w / 2}" y="${h - 20}" text-anchor="middle" class="edge-label">${semantics.detail}</text>
    </g>`;
  }
  if (el.kind === "package") {
    const tabWidth = Math.max(82, Math.min(w * 0.42, name.length * 7.4 + 28));
    const tabHeight = 26;
    // A package keeps its UML tab caption whether or not it currently contains
    // children. Ungrouping changes containment, not the package's notation.
    const label = `<text x="14" y="21" class="node-title">${esc(truncateText(el.name, maxCharsFor(tabWidth - 16, textScale, 8)))}</text>`;
    return `<g class="uml-node" style="${textVars}" data-id="${esc(el.id)}" transform="translate(${x} ${y})">
      <path d="M 0 ${tabHeight} H ${w} V ${h} H 0 Z" fill="${esc(visual.fill)}" stroke="${esc(visual.stroke)}" stroke-width="${Number(visual.strokeWidth) || 1.5}" opacity="${Number(visual.opacity) || 1}"/>
      <path d="M 0 0 H ${tabWidth} L ${tabWidth + 14} ${tabHeight} H 0 Z" fill="${esc(visual.fill)}" stroke="${esc(visual.stroke)}" stroke-width="${Number(visual.strokeWidth) || 1.5}"/>
      ${label}
    </g>`;
  }
  if (el.kind === "deploymentNode") {
    return `<g class="uml-node" style="${textVars}" data-id="${esc(el.id)}" transform="translate(${x} ${y})">
      <path d="M 18 0 H ${w} V ${h - 18} L ${w - 18} ${h} H 0 V 18 Z" fill="#fbfdff" stroke="#233044" stroke-width="2"/>
      <path d="M 18 0 L 0 18 H ${w - 18} L ${w} 0 Z M ${w - 18} 18 V ${h} M 0 18 H ${w - 18}" fill="none" stroke="#233044" stroke-width="1.5"/>
      ${centeredBody(h / 2 + 5)}
    </g>`;
  }
  if (["artifact", "executableSoftware"].includes(el.kind)) {
    const executable = el.kind === "executableSoftware";
    return `<g class="uml-node" style="${textVars}" data-id="${esc(el.id)}" transform="translate(${x} ${y})">
      <path d="M 0 0 H ${w - 24} L ${w} 24 V ${h} H 0 Z" fill="#ffffff" stroke="#233044" stroke-width="2"/>
      <path d="M ${w - 24} 0 V 24 H ${w}" fill="none" stroke="#233044" stroke-width="1.5"/>
      <text x="${w / 2}" y="28" text-anchor="middle" class="stereo">${executable ? "«executable» · UML artifact" : stereo}</text>
      <text x="${w / 2}" y="50" text-anchor="middle" class="node-title">${titleText}</text>
      ${executable ? `<text x="${w / 2}" y="${h - 20}" text-anchor="middle" class="edge-label">deployable binary</text>` : ""}
    </g>`;
  }
  if (el.kind === "port") {
    return `<g class="uml-node" style="${textVars}" data-id="${esc(el.id)}" transform="translate(${x} ${y})">
      <rect x="4" y="4" width="${w - 8}" height="${h - 8}" fill="#ffffff" stroke="#233044" stroke-width="2"/>
      <text x="${w / 2}" y="${h + 16}" text-anchor="middle" class="edge-label">${titleText}</text>
    </g>`;
  }
  if (el.kind === "interfaceConnector") {
    const cy = h / 2;
    const jointX = w / 2;
    const lollipopX = jointX - 8;
    const socketX = jointX + 8;
    return `<g class="uml-node uml-interface-connector" style="${textVars}" data-id="${esc(el.id)}" transform="translate(${x} ${y})">
      <line class="interface-provider-stub" x1="4" y1="${cy}" x2="${lollipopX - 8}" y2="${cy}" stroke="#233044" stroke-width="2"/>
      <circle class="interface-lollipop" cx="${lollipopX}" cy="${cy}" r="8" fill="#fff" stroke="#233044" stroke-width="2"/>
      <path class="interface-socket" d="M ${socketX} ${cy - 10} A 10 10 0 0 1 ${socketX} ${cy + 10}" fill="none" stroke="#233044" stroke-width="2"/>
      <line class="interface-consumer-stub" x1="${socketX}" y1="${cy}" x2="${w - 4}" y2="${cy}" stroke="#233044" stroke-width="2"/>
      <text x="${w / 2}" y="${h + 16}" text-anchor="middle" class="edge-label">${titleText}</text>
    </g>`;
  }
  if (el.kind === "note") {
    const richNote = !portableText && el.documentationRichText?.html && /<(b|strong|i|em|u|s|strike|span|font|p|div|ul|ol|li|a|br)\b/i.test(el.documentationRichText.html)
      ? `<foreignObject x="12" y="14" width="${Math.max(1, w - 28)}" height="${Math.max(1, h - 24)}"><div xmlns="http://www.w3.org/1999/xhtml" style="box-sizing:border-box;color:${esc(visual.text)};font-family:${esc(visual.fontFamily || "Inter,Arial,sans-serif")};font-size:${fontSize}px;line-height:1.3;overflow:hidden">${el.documentationRichText.html}</div></foreignObject>` : "";
    return `<g class="uml-node" style="${textVars}" data-id="${esc(el.id)}" transform="translate(${x} ${y})">
      <path d="M 0 0 H ${w - 24} L ${w} 24 V ${h} H 0 Z" fill="#fff8d6" stroke="#7a5d00" stroke-width="2"/>
      <path d="M ${w - 24} 0 V 24 H ${w}" fill="#f8e7ae" stroke="#7a5d00" stroke-width="1.5"/>
      ${richNote || textBlock(body.length ? body : [el.name], { x: 14, y: 32, width: w - 28, lineHeight: Math.max(15, 17 * textScale), maxLines: Math.max(1, Math.floor((h - 28) / Math.max(15, 17 * textScale))), textScale })}
    </g>`;
  }
  return `<g class="uml-node" style="${textVars}" data-id="${esc(el.id)}" transform="translate(${x} ${y})">
    <rect x="0" y="0" width="${w}" height="${h}" rx="4" fill="#ffffff" stroke="#233044" stroke-width="2"/>
    ${centeredBody(h / 2)}
  </g>`;
}

function richTextStyle(value, fallback = {}) {
  const style = value?.html?.match(/\bstyle="([^"]+)"/i)?.[1] || "";
  return {
    color: style.match(/(?:^|;)\s*color:\s*(#[0-9a-f]{3,8})/i)?.[1] || fallback.color || "#172033",
    family: style.match(/(?:^|;)\s*font-family:\s*([^;]+)/i)?.[1] || fallback.family || "Arial,sans-serif",
    size: style.match(/(?:^|;)\s*font-size:\s*([\d.]+(?:pt|px))/i)?.[1] || fallback.size || "14px",
    weight: /<(b|strong)\b/i.test(value?.html || "") ? "bold" : "normal",
    italic: /<(i|em)\b/i.test(value?.html || "") ? "italic" : "normal",
    decoration: /<u\b/i.test(value?.html || "") ? "underline" : /<(s|strike)\b/i.test(value?.html || "") ? "line-through" : "none"
  };
}

function renderPortableRichField(value, x, y, width, className, fallbackStyle) {
  if (!value?.plainText) return ""; const style = richTextStyle(value, fallbackStyle); const numericSize = Number.parseFloat(style.size) || 14;
  return `<text class="${className}" x="${x + width / 2}" y="${y}" text-anchor="middle" fill="${esc(style.color)}" font-family="${esc(style.family)}" font-size="${esc(style.size)}" font-weight="${style.weight}" font-style="${style.italic}" text-decoration="${style.decoration}">${value.plainText.split(/\n+/).map((line, index) => `<tspan x="${x + width / 2}" dy="${index ? numericSize * 1.25 : 0}">${esc(line)}</tspan>`).join("")}</text>`;
}

function renderRichLabelOverlay(el, portableText = false) {
  const generalKinds = new Set(["rectangle", "roundedRectangle", "ellipse", "circle", "diamond", "triangle", "hexagon", "parallelogram", "cylinder", "document", "cloud", "container", "text", "waypoint"]);
  if (!portableText && generalKinds.has(el.kind)) return "";
  const { x, y, width, height } = el.view; const fallback = { color: el.view?.style?.text || "#172033", family: el.view?.style?.fontFamily || "Inter,Arial,sans-serif", size: `${Number(el.view?.style?.fontSize) || 14}px` };
  const containsElements = Boolean(el.properties?.containsElements);
  if (portableText) return `<g class="shape-rich-overlay portable" pointer-events="none">${renderPortableRichField(el.stereotypeRichText, x + 8, y + (containsElements ? 14 : 18), width - 16, "shape-rich-stereotype", { ...fallback, size: "10pt" })}${renderPortableRichField(el.richText, x + 8, y + (containsElements ? 30 : height * .44), width - 16, "shape-rich-name", fallback)}${renderPortableRichField(el.documentationRichText, x + 8, y + (containsElements ? 44 : height * .7), width - 16, "shape-rich-description", { ...fallback, size: "10pt" })}</g>`;
  if (!el.richText?.plainText && !el.stereotypeRichText?.plainText && !el.documentationRichText?.plainText) return "";
  return `<foreignObject class="shape-rich-overlay" x="${x + 6}" y="${y + 4}" width="${Math.max(1, width - 12)}" height="${Math.max(1, containsElements ? Math.min(height - 8, 46) : height - 8)}" pointer-events="none"><div xmlns="http://www.w3.org/1999/xhtml" style="box-sizing:border-box;color:${esc(fallback.color)};font-family:${esc(fallback.family)};font-size:${esc(fallback.size)};height:100%;overflow:hidden;text-align:${esc(el.view?.style?.textAlign || "center")};display:flex;flex-direction:column;justify-content:${containsElements ? "flex-start" : "center"}">${el.stereotypeRichText?.plainText ? `<div class="shape-rich-stereotype" style="font-size:.8em;opacity:.72">«${el.stereotypeRichText.html}»</div>` : ""}<div class="shape-rich-name" style="font-weight:700">${el.richText?.html || esc(el.name)}</div>${el.documentationRichText?.plainText ? `<div class="shape-rich-description" style="font-size:.85em;font-weight:400;margin-top:.35em">${el.documentationRichText.html}</div>` : ""}</div></foreignObject>`;
}

function renderElementWithRichText(el, portableText = false) {
  const containsElements = Boolean(el.properties?.containsElements);
  const parentAttribute = el.parentId ? ` data-parent-id="${esc(el.parentId)}"` : "";
  const node = renderElement(el, portableText).replace(/^<g class="([^"]*\buml-node\b[^"]*)"/, (_match, classes) => `<g class="${classes}${containsElements ? " uml-container-parent" : ""}"${parentAttribute}`);
  return `${node}${renderRichLabelOverlay(el, portableText)}`;
}

function renderGroupSelection(elements) {
  const pad = 10;
  const left = Math.min(...elements.map(element => element.view.x)) - pad;
  const top = Math.min(...elements.map(element => element.view.y)) - pad;
  const right = Math.max(...elements.map(element => element.view.x + element.view.width)) + pad;
  const bottom = Math.max(...elements.map(element => element.view.y + element.view.height)) + pad;
  return `<g class="uml-group-selection" data-selected-group="true">
    <rect class="selection-outline group-selection-outline" x="${left}" y="${top}" width="${right - left}" height="${bottom - top}" rx="8"/>
    <circle class="selection-handle" cx="${left}" cy="${top}" r="4"/>
    <circle class="selection-handle" cx="${right}" cy="${top}" r="4"/>
    <circle class="selection-handle" cx="${right}" cy="${bottom}" r="4"/>
    <circle class="selection-handle" cx="${left}" cy="${bottom}" r="4"/>
  </g>`;
}

export function renderSvg(diagram, options = {}) {
  const cleanExport = Boolean(options.exportMode);
  const portableText = options.exportMode === "keynote";
  const renderProfile = diagram.view?.style?.renderProfile || {};
  const visibleLayers = new Set((diagram.layers || []).filter(layer => layer.visible !== false).map(layer => layer.id));
  const allElements = diagram.elements || [];
  const nestingDepth = (element) => { const seen = new Set([element.id]); let depth = 0; let parentId = element.parentId; while (parentId && !seen.has(parentId)) { seen.add(parentId); depth++; parentId = allElements.find(candidate => candidate.id === parentId)?.parentId; } return depth; };
  const allById = new Map(allElements.map(element => [element.id, element]));
  const isVisible = element => {
    const seen = new Set([element.id]); let current = element;
    while (current) {
      if (diagram.layers?.length && !visibleLayers.has(current.layerId)) return false;
      if (!current.parentId || seen.has(current.parentId)) return true;
      seen.add(current.parentId); current = allById.get(current.parentId);
    }
    return true;
  };
  const elements = allElements.filter(isVisible).sort((left, right) => nestingDepth(left) - nestingDepth(right) || Number(left.view?.z || 0) - Number(right.view?.z || 0));
  const visibleIds = new Set(elements.map(element => element.id));
  const relationships = (diagram.relationships || []).filter(relationship => (!diagram.layers?.length || visibleLayers.has(relationship.layerId)) && visibleIds.has(relationship.source) && visibleIds.has(relationship.target)).sort((left, right) => Number(left.z || 0) - Number(right.z || 0));
  const renderedDiagram = { ...diagram, elements, relationships };
  const box = options.viewport || bounds(renderedDiagram || { elements: [] });
  const byId = new Map(elements.map((e) => [e.id, e]));
  const background = renderProfile.background || diagram.view?.style?.background || "#f8fafc";
  const jumps = relationshipJumps(relationships, byId);
  const metadata = options.includeMetadata ? `<metadata>${esc(JSON.stringify({ app: "UML Vector Studio", version: "0.1.0", diagramId: diagram.id, exportedAt: now(), source: diagram }))}</metadata>` : "";
  const selected = options.selectedId ? byId.get(options.selectedId) : null;
  const selectedElements = (options.selectedIds || []).map(id => byId.get(id)).filter(Boolean);
  const selectedRelationshipIds = new Set([...(options.selectedRelationshipIds || []), ...(options.selectedRelationshipId ? [options.selectedRelationshipId] : [])]);
  const selectedRelationships = relationships.filter(rel => selectedRelationshipIds.has(rel.id));
  const gridSize = Math.max(2, Number(diagram.view?.style?.gridSize) || 10);
  const selection = !options.includeMetadata && !cleanExport && selectedElements.length > 1 ? renderGroupSelection(selectedElements) : selected && !options.includeMetadata && !cleanExport ? renderSelection(selected) : "";
  const relationshipSelection = !options.includeMetadata && !cleanExport ? selectedRelationships.map((rel, index) => renderRelationshipSelection(rel, byId, index === 0 && selectedRelationships.length === 1)).join("") : "";
  const connectionPreview = options.connectionPreview && !options.includeMetadata && !cleanExport ? renderConnectionPreview(options.connectionPreview, byId) : "";
  const containerIds = new Set(elements.filter(element => element.kind === "package" || element.properties?.renderBehindContents || elements.some(candidate => candidate.parentId === element.id)).map(element => element.id));
  const containerElements = elements.filter(element => containerIds.has(element.id));
  const leafElements = elements.filter(element => !containerIds.has(element.id));
  const content = [
    ...relationships.map((relationship, index) => ({ z: Number(relationship.z || 0), index, svg: renderRelationship(relationship, byId, jumps[index], background, portableText) })),
    ...leafElements.map((element, index) => ({ z: Number(element.view?.z || 0), index: relationships.length + index, svg: renderElementWithRichText(element, portableText) }))
  ].sort((left, right) => left.z - right.z || left.index - right.index).map(item => item.svg).join("\n");
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" version="1.1" width="${box.width}" height="${box.height}" viewBox="${box.minX} ${box.minY} ${box.width} ${box.height}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${esc(diagram.name)}">
  <defs>
    <pattern id="editor-grid" width="${gridSize}" height="${gridSize}" patternUnits="userSpaceOnUse">
      <path d="M ${gridSize} 0 H 0 V ${gridSize}" fill="none" stroke="${renderProfile.theme === "superhero" ? "#405264" : "#dfe6f1"}" stroke-width=".8"/>
    </pattern>
    <style>
      .uml-node{cursor:move;${renderProfile.shadowing ? "filter:drop-shadow(0 3px 4px rgba(15,23,42,.18))" : ""}}.uml-edge{cursor:pointer}.edge-hit{pointer-events:stroke}.node-title{font-family:Inter,Arial,sans-serif;font-size:var(--title-size,14px);font-weight:700;fill:currentColor}.member{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:var(--member-size,12px);fill:currentColor}.stereo{font-family:Inter,Arial,sans-serif;font-size:var(--stereo-size,11px);fill:currentColor;opacity:.72}.edge-label{font-family:Inter,Arial,sans-serif;font-size:12px;fill:${esc(renderProfile.text || "#334155")}}.selection-outline{fill:none;stroke:#1f6feb;stroke-width:2;stroke-dasharray:6 4;pointer-events:none}.selection-handle{fill:#fff;stroke:#1f6feb;stroke-width:2;pointer-events:none}.selection-handle[data-resize-handle],.resize-boundary-handle{pointer-events:all}.selection-handle[data-resize-handle^="n"],.selection-handle[data-resize-handle^="s"],.resize-boundary-handle[data-resize-handle="n"],.resize-boundary-handle[data-resize-handle="s"]{cursor:ns-resize}.selection-handle[data-resize-handle="e"],.selection-handle[data-resize-handle="w"],.resize-boundary-handle[data-resize-handle="e"],.resize-boundary-handle[data-resize-handle="w"]{cursor:ew-resize}.selection-handle[data-resize-handle="ne"],.selection-handle[data-resize-handle="sw"]{cursor:nesw-resize}.selection-handle[data-resize-handle="nw"],.selection-handle[data-resize-handle="se"]{cursor:nwse-resize}.connection-handle,.edge-endpoint-handle,.edge-waypoint-handle{fill:#fff;stroke:#137c68;stroke-width:2;cursor:crosshair;pointer-events:all}.connection-handle:hover,.edge-endpoint-handle:hover,.edge-waypoint-handle:hover{fill:#137c68;stroke:#fff}.connection-preview{pointer-events:none}.connection-target{fill:none;stroke:#137c68;stroke-width:3;stroke-dasharray:7 5;pointer-events:none}
      .connection-hover-points{opacity:0;pointer-events:none;transition:opacity .12s ease}.connection-hover-points.is-visible{opacity:1;pointer-events:all}.connection-hover-points .connection-handle{fill:#fff;stroke:#1f6feb;stroke-width:1.7}.connection-hover-points .connection-handle:hover{fill:#1f6feb;stroke:#fff;transform-box:fill-box;transform-origin:center;transform:scale(1.25)}
      .uml-node .node-title{opacity:var(--label-opacity,1)}.uml-node .stereo{opacity:calc(var(--label-opacity,1) * .72)}
    </style>
  </defs>
  ${metadata}
  <rect x="${box.minX}" y="${box.minY}" width="${box.width}" height="${box.height}" fill="${esc(background)}"/>
  ${!options.includeMetadata && !cleanExport && diagram.view?.style?.grid !== false ? `<rect x="${box.minX}" y="${box.minY}" width="${box.width}" height="${box.height}" fill="url(#editor-grid)"/>` : ""}
  ${containerElements.map(element => renderElementWithRichText(element, portableText)).join("\n")}
  ${content}
  ${connectionPreview}
  ${!options.includeMetadata && !cleanExport ? elements.filter(element => !selectedElements.includes(element)).map(renderHoverConnectionPoints).join("\n") : ""}
  ${relationshipSelection}
  ${selection}
</svg>`;
}

function renderRelationshipSelection(rel, byId, handles = true) {
  const geometry = relationshipGeometry(rel, byId);
  if (!geometry) return "";
  const { start: a, end: b, path } = geometry;
  const waypoints = rel.route?.points || [];
  return `<g class="uml-edge-selection" data-selected="${esc(rel.id)}">
    <path d="${path}" fill="none" stroke="#1f6feb" stroke-width="7" opacity=".18" pointer-events="none"/>
    ${handles ? `<circle class="edge-endpoint-handle" data-relationship-id="${esc(rel.id)}" data-endpoint="source" cx="${a.x}" cy="${a.y}" r="7"/><circle class="edge-endpoint-handle" data-relationship-id="${esc(rel.id)}" data-endpoint="target" cx="${b.x}" cy="${b.y}" r="7"/>${waypoints.map((point, index) => `<circle class="edge-waypoint-handle" data-relationship-id="${esc(rel.id)}" data-waypoint-index="${index}" cx="${point.x}" cy="${point.y}" r="6"/>`).join("")}` : ""}
  </g>`;
}

function renderConnectionPreview(preview, byId) {
  const fixed = byId.get(preview.fixedElementId);
  if (!fixed) return "";
  const start = sidePoint(fixed, preview.fixedSide, preview.fixedOffset);
  const target = byId.get(preview.targetId);
  const end = target && preview.targetSide ? sidePoint(target, preview.targetSide, preview.targetOffset) : preview.point || start;
  const targetSide = target && preview.targetSide ? preview.targetSide : sideToward({ kind: "preview", view: { x: end.x - 1, y: end.y - 1, width: 2, height: 2 } }, start);
  const path = roundedPath(orthogonalPoints(start, end, preview.fixedSide, targetSide));
  const targetOutline = target ? `<rect class="connection-target" x="${target.view.x - 5}" y="${target.view.y - 5}" width="${target.view.width + 10}" height="${target.view.height + 10}" rx="7"/>` : "";
  return `<g class="connection-preview">
    <path d="${path}" fill="none" stroke="#137c68" stroke-width="2.5" stroke-dasharray="8 5"/>
    <circle cx="${end.x}" cy="${end.y}" r="5" fill="#fff" stroke="#137c68" stroke-width="2"/>
    ${targetOutline}
  </g>`;
}

function renderSelection(el) {
  const { x, y, width: w, height: h } = el.view;
  const pad = 7;
  const left = x - pad;
  const top = y - pad;
  const right = x + w + pad;
  const bottom = y + h + pad;
  const points = [
    [left, top, "nw"], [(left + right) / 2, top, "n"], [right, top, "ne"],
    [right, (top + bottom) / 2, "e"], [right, bottom, "se"], [(left + right) / 2, bottom, "s"],
    [left, bottom, "sw"], [left, (top + bottom) / 2, "w"]
  ];
  const connectionPoints = el.kind === "interfaceConnector" ? [
    [x + 4, y + h / 2, "left", .5], [x + w - 4, y + h / 2, "right", .5]
  ] : ["top", "right", "bottom", "left"].flatMap(side => [.125, .25, .375, .5, .625, .75, .875].map(offset => {
    const point = sidePoint(el, side, offset); return [point.x, point.y, side, offset];
  }));
  return `<g class="uml-selection" data-selected="${esc(el.id)}">
    <rect class="selection-outline" x="${left}" y="${top}" width="${w + pad * 2}" height="${h + pad * 2}" rx="6"/>
    <rect class="resize-boundary-handle" data-element-id="${esc(el.id)}" data-resize-handle="n" x="${left + 8}" y="${top - 5}" width="${Math.max(1, right - left - 16)}" height="12" fill="transparent"/>
    <rect class="resize-boundary-handle" data-element-id="${esc(el.id)}" data-resize-handle="e" x="${right - 6}" y="${top + 8}" width="12" height="${Math.max(1, bottom - top - 16)}" fill="transparent"/>
    <rect class="resize-boundary-handle" data-element-id="${esc(el.id)}" data-resize-handle="s" x="${left + 8}" y="${bottom - 6}" width="${Math.max(1, right - left - 16)}" height="12" fill="transparent"/>
    <rect class="resize-boundary-handle" data-element-id="${esc(el.id)}" data-resize-handle="w" x="${left - 5}" y="${top + 8}" width="12" height="${Math.max(1, bottom - top - 16)}" fill="transparent"/>
    ${points.map(([cx, cy, handle]) => `<rect class="selection-handle" data-element-id="${esc(el.id)}" data-resize-handle="${handle}" x="${cx - 4}" y="${cy - 4}" width="8" height="8" rx="1.5"/>`).join("")}
    ${connectionPoints.map(([cx, cy, side, offset]) => `<circle class="connection-handle" data-element-id="${esc(el.id)}" data-side="${side}" data-offset="${offset}" cx="${cx}" cy="${cy}" r="6"/>`).join("")}
  </g>`;
}

function renderHoverConnectionPoints(el) {
  if (el.kind === "waypoint") return "";
  const offsets = [.125, .25, .375, .5, .625, .75, .875];
  const points = ["top", "right", "bottom", "left"].flatMap(side => offsets.map(offset => {
    const point = sidePoint(el, side, offset); return [point.x, point.y, side, offset];
  }));
  return `<g class="connection-hover-points" data-connection-points-for="${esc(el.id)}">${points.map(([cx, cy, side, offset]) => `<circle class="connection-handle hover-connection-handle" data-element-id="${esc(el.id)}" data-side="${side}" data-offset="${offset}" cx="${cx}" cy="${cy}" r="5"/>`).join("")}</g>`;
}

export function parseNotation(text, type = "class") {
  const elements = [];
  const relationships = [];
  const warnings = [];
  const byName = new Map();
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (const line of lines) {
    if (line.startsWith("@") || line.startsWith("'")) continue;
    const classMatch = line.match(/^(class|abstractclass|interface|interfaceconnector|enumeration|enum|datatype|object|activityobject|package|component|subsystem|process|thread|task|executable|executablesoftware|node|artifact|actor|usecase|boundary|control|entity|lifeline|activation|frame|message|activity|activityframe|interruptibleregion|signalsend|signalreceive|guard|decision|merge|start|end|initialstate|finalstate|state|forkjoin|swimlane|note)\s+"?([^"{]+)"?/i);
    if (classMatch) {
      const kindMap = { usecase: "useCase", abstractclass: "abstractClass", interfaceconnector: "interfaceConnector", enum: "enumeration", datatype: "dataType", node: "deploymentNode", executable: "executableSoftware", executablesoftware: "executableSoftware", activityobject: "activityObject", activityframe: "activityFrame", interruptibleregion: "interruptibleRegion", signalsend: "signalSend", signalreceive: "signalReceive", initialstate: "initialState", finalstate: "finalState", forkjoin: "forkJoin" };
      const kind = kindMap[classMatch[1].toLowerCase()] || classMatch[1].toLowerCase();
      const el = createElement(kind, classMatch[2].trim(), 120 + elements.length * 230, 140 + (elements.length % 2) * 170);
      elements.push(el);
      byName.set(el.name, el.id);
      continue;
    }
    const relMatch = line.match(/^"?([^"<]+)"?\s+([.<|*o-]+)\s+"?([^":]+)"?(?:\s*:\s*(.+))?/);
    if (relMatch) {
      const sourceName = relMatch[1].trim();
      const targetName = relMatch[3].trim();
      for (const name of [sourceName, targetName]) {
        if (!byName.has(name)) {
          const el = createElement("class", name, 120 + elements.length * 230, 140 + (elements.length % 2) * 170);
          elements.push(el);
          byName.set(name, el.id);
        }
      }
      const token = relMatch[2];
      const kind = token.includes("<|") ? "generalization" : token.includes("..") ? "dependency" : token.includes("*") ? "composition" : token.includes("o") ? "aggregation" : "association";
      relationships.push(createRelationship(kind, byName.get(sourceName), byName.get(targetName), relMatch[4] || kind));
      continue;
    }
    warnings.push({ line, message: "Unsupported notation was skipped" });
  }
  const diagram = {
    id: id("dia"),
    type,
    name: "Imported UML Diagram",
    modelElementIds: elements.map((e) => e.id),
    elements,
    relationships,
    view: { viewport: { x: 0, y: 0, zoom: 1 }, style: { theme: "studio", grid: true }, nodes: {}, edges: {} },
    validationStatus: "unchecked",
    revision: 1
  };
  return { diagram, warnings: [...warnings, ...validateDiagram(diagram).warnings] };
}
