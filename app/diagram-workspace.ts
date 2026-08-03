import { architectureDiagramFromPlantUml } from "./architecture-model";
import { createElement, createRelationship } from "./uml-core.js";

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

export function normalizeDiagram(diagram) {
  diagram.id ||= crypto.randomUUID();
  diagram.type = COMPATIBLE_DIAGRAM_TYPES.includes(diagram.type) ? diagram.type : "component";
  diagram.name = String(diagram.name || "Untitled diagram").trim();
  diagram.elements ??= [];
  diagram.relationships ??= [];
  diagram.modelElementIds ??= diagram.elements.map(element => element.id);
  diagram.layers = Array.isArray(diagram.layers) && diagram.layers.length
    ? diagram.layers
    : [{ id: DEFAULT_LAYER_ID, name: "Main", visible: true, locked: false }];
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
      fill: "#ffffff",
      stroke: "#233044",
      text: "#172033",
      opacity: 1,
      strokeWidth: 2,
      cornerRadius: 4,
      ...(element.view.style || {})
    };
  });
  diagram.relationships.forEach(relationship => {
    relationship.layerId ||= DEFAULT_LAYER_ID;
    relationship.route ??= { points: [], labelOffset: { x: 0, y: -8 }, sourceSide: "", targetSide: "" };
    relationship.route.points ??= [];
    relationship.route.labelOffset ??= { x: 0, y: -8 };
    relationship.route.path ||= "orthogonal";
    relationship.route.sourceAnchor ??= relationship.route.sourceSide ? { side: relationship.route.sourceSide, offset: 0.5, fixed: true } : { side: "", offset: 0.5, fixed: false };
    relationship.route.targetAnchor ??= relationship.route.targetSide ? { side: relationship.route.targetSide, offset: 0.5, fixed: true } : { side: "", offset: 0.5, fixed: false };
    relationship.style = { line: "solid", width: 2, color: "#3c4658", startMarker: "none", endMarker: "auto", rounded: true, ...(relationship.style || {}) };
  });
  diagram.revision = Number(diagram.revision) || 1;
  return diagram;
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
