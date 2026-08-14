import { describe, expect, test } from "bun:test";
import { alignDiagramElements, containedElementIds, createDiagramTemplate, diagramElementNestingTarget, diagramNudgeDelta, distributeDiagramElements, groupElements, groupedElementIds, normalizeArchitectureWorkspace, normalizeDiagram, nudgeRelationshipHandle, nudgeShapeGeometry, orderDiagramSelection, packageMemberIds, sanitizeDiagramRichText, setDiagramElementParent, snapCoordinate, ungroupContainerContents, ungroupElements, uniqueDiagramName } from "../app/diagram-workspace";
import { parseArchitectureDsl, serializeArchitectureDsl } from "../app/architecture-dsl";
import { applyAutoLayout, createElement, createRelationship, elementSidePoint, relationshipStylePreset, renderSvg, UML_ELEMENT_KINDS } from "../app/uml-core.js";

describe("professional diagram workspace", () => {
  test("migrates a legacy single diagram with layers, normalized anchors, and grid defaults", () => {
    const diagram: any = createDiagramTemplate("component", "Legacy");
    diagram.layers = undefined; diagram.view.style = {}; diagram.relationships = [{ id: "r1", kind: "dependency", source: "a", target: "b", route: { sourceSide: "right", targetSide: "left" } }];
    const workspace: any = normalizeArchitectureWorkspace({ diagrams: [diagram] });
    expect(workspace.activeDiagramId).toBe(diagram.id);
    expect(workspace.primaryDiagramId).toBe(diagram.id);
    expect(diagram.layers).toHaveLength(1);
    expect(diagram.view.style.gridSize).toBe(10);
    expect(diagram.relationships[0].route.sourceAnchor).toEqual({ side: "right", offset: 0.5, fixed: true });
  });

  test("creates practical templates and preserves at least one primary diagram", () => {
    const diagrams = ["component", "state", "sequence", "activity", "general"].map(type => createDiagramTemplate(type, type));
    const workspace: any = normalizeArchitectureWorkspace({ diagrams, activeDiagramId: "missing", primaryDiagramId: "missing" });
    expect(workspace.diagrams).toHaveLength(5);
    expect(workspace.diagrams.some(item => item.primary)).toBe(true);
    expect(workspace.diagrams.find(item => item.type === "state").relationships.length).toBe(2);
    expect(workspace.diagrams.find(item => item.type === "sequence").elements.length).toBe(2);
  });

  test("normalizes names and bounded grid snapping", () => {
    expect(uniqueDiagramName([{ name: "Overview" }, { name: "Overview 2" }], "Overview")).toBe("Overview 3");
    expect(snapCoordinate(26, 10)).toBe(30);
    expect(snapCoordinate(26, 500)).toBe(0);
  });

  test("moves shapes and connectors forward, backward, front, and back", () => {
    const diagram: any = createDiagramTemplate("component", "Ordering");
    const first: any = createElement("component", "First", 20, 20); const second: any = createElement("component", "Second", 240, 20);
    const relationship: any = createRelationship("dependency", first.id, second.id); diagram.elements.push(first, second); diagram.relationships.push(relationship);
    first.view.z = 1; relationship.z = 2; second.view.z = 3;
    expect(orderDiagramSelection(diagram, [`edge:${relationship.id}`], "front")).toBe(true);
    expect(relationship.z).toBeGreaterThan(second.view.z);
    expect(orderDiagramSelection(diagram, [`edge:${relationship.id}`], "backward")).toBe(true);
    expect(relationship.z).toBeLessThan(second.view.z);
    expect(orderDiagramSelection(diagram, [first.id], "front")).toBe(true);
    expect(first.view.z).toBeGreaterThan(relationship.z);
    expect(orderDiagramSelection(diagram, [first.id], "back")).toBe(true);
    expect(first.view.z).toBeLessThan(relationship.z);
  });

  test("constrains ordering to siblings in the same parent and concurrent region", () => {
    const diagram: any = createDiagramTemplate("state", "Scoped ordering");
    const parent: any = createElement("state", "Parent", 20, 20); parent.id = "parent";
    const regionZero: any = createElement("state", "Region zero", 60, 80); regionZero.id = "r0"; regionZero.parentId = parent.id; regionZero.properties.concurrentRegion = 0; regionZero.view.z = 1;
    const regionOne: any = createElement("state", "Region one", 60, 200); regionOne.id = "r1"; regionOne.parentId = parent.id; regionOne.properties.concurrentRegion = 1; regionOne.view.z = 7;
    const peer: any = createElement("state", "Peer", 280, 80); peer.id = "peer"; peer.parentId = parent.id; peer.properties.concurrentRegion = 0; peer.view.z = 2;
    diagram.elements = [parent, regionZero, regionOne, peer]; diagram.relationships = [];
    expect(orderDiagramSelection(diagram, [regionZero.id], "front")).toBe(true);
    expect(regionZero.view.z).toBeGreaterThan(peer.view.z);
    expect(regionOne.view.z).toBe(7);
  });

  test("provides UML relationship presets and independently rendered endpoint markers", () => {
    expect(relationshipStylePreset("dependency")).toEqual({ line: "dashed", startMarker: "none", endMarker: "openArrow" });
    expect(relationshipStylePreset("generalization").endMarker).toBe("triangle");
    expect(relationshipStylePreset("aggregation").startMarker).toBe("openDiamond");
    expect(relationshipStylePreset("composition").startMarker).toBe("filledDiamond");
    expect(relationshipStylePreset("doubleArrow")).toMatchObject({ startMarker: "filledArrow", endMarker: "filledArrow" });
    const source: any = createElement("rectangle", "Source", 100, 100, 120, 70);
    const target: any = createElement("rectangle", "Target", 400, 100, 120, 70);
    const relationship: any = createRelationship("aggregation", source.id, target.id);
    relationship.route.path = "straight";
    relationship.style.endMarker = "circle";
    const diagram: any = normalizeDiagram({ id: "markers", name: "Markers", type: "general", elements: [source, target], relationships: [relationship], modelElementIds: [source.id, target.id] });
    const svg = renderSvg(diagram, { includeMetadata: true });
    expect(svg).toContain("openDiamond");
    expect(svg).toContain("<circle");
  });

  test("treats nested packages as automatic groups and supports manual group lifecycle", () => {
    const diagram: any = createDiagramTemplate("general", "Grouping");
    const outer = { ...diagram.elements[0], id: "outer", kind: "package", parentId: "", properties: {}, view: { ...diagram.elements[0].view } };
    const inner = { ...diagram.elements[0], id: "inner", kind: "package", parentId: "outer", properties: {}, view: { ...diagram.elements[0].view } };
    const component = { ...diagram.elements[0], id: "component", kind: "component", parentId: "inner", properties: {}, view: { ...diagram.elements[0].view } };
    const peer = { ...diagram.elements[0], id: "peer", kind: "component", parentId: "", properties: {}, view: { ...diagram.elements[0].view } };
    diagram.elements = [outer, inner, component, peer]; diagram.modelElementIds = diagram.elements.map(item => item.id);
    normalizeDiagram(diagram);
    expect(packageMemberIds(diagram, "outer")).toEqual(["outer", "inner", "component"]);
    expect(groupedElementIds(diagram, "outer")).toEqual(["outer", "inner", "component"]);
    const group = groupElements(diagram, ["component", "peer"], "Pair");
    expect(groupedElementIds(diagram, "peer")).toEqual(["component", "peer"]);
    expect(ungroupElements(diagram, group.id)?.name).toBe("Pair");
    expect(groupedElementIds(diagram, "peer")).toEqual(["peer"]);
  });

  test("ungroups nested contents without deleting or hiding their connectors", () => {
    const parent: any = createElement("state", "Composite", 20, 20, 500, 300); parent.id = "parent";
    const first: any = createElement("state", "First", 70, 90); first.id = "first"; first.parentId = parent.id;
    const second: any = createElement("state", "Second", 300, 90); second.id = "second"; second.parentId = parent.id;
    const connector: any = createRelationship("transition", first.id, second.id, "advance"); connector.id = "connector"; connector.parentId = parent.id; connector.concurrentRegion = 0;
    parent.properties.concurrentRegions = [{ index: 0, memberIds: [first.id, second.id], relationshipIds: [connector.id] }];
    const diagram: any = normalizeDiagram({ id: "ungroup-state", name: "Ungroup state", type: "state", elements: [parent, first, second], relationships: [connector], modelElementIds: [parent.id, first.id, second.id] });
    expect(ungroupContainerContents(diagram, parent.id)?.childIds).toEqual([first.id, second.id]);
    expect(first.parentId).toBe("");
    expect(second.parentId).toBe("");
    expect(diagram.relationships).toHaveLength(1);
    expect(connector.parentId).toBe("");
    expect(connector.concurrentRegion).toBe(-1);
    expect(parent.view.z).toBeLessThan(first.view.z);
    expect(parent.view.z).toBeLessThan(second.view.z);
    expect(parent.properties.renderBehindContents).toBe(true);
    const svg = renderSvg(diagram);
    expect(svg).toContain('data-id="connector"');
    expect(svg.indexOf('data-id="parent"')).toBeLessThan(svg.indexOf('data-id="first"'));
    expect(svg.indexOf('data-id="parent"')).toBeLessThan(svg.indexOf('data-id="second"'));
  });

  test("uses the same recursive containment model for every canvas shape", () => {
    const outer: any = createElement("rectangle", "Outer rectangle", 20, 20, 500, 360); outer.id = "outer";
    const inner: any = createElement("ellipse", "Inner ellipse", 80, 80, 300, 220); inner.id = "inner"; inner.parentId = outer.id;
    const child: any = createElement("component", "Nested component", 140, 140, 140, 70); child.id = "child"; child.parentId = inner.id;
    const diagram: any = normalizeDiagram({ id: "generic-containment", name: "Generic containment", type: "general", elements: [child, outer, inner], relationships: [], modelElementIds: [child.id, outer.id, inner.id] });

    expect(outer.properties.containsElements).toBe(true);
    expect(inner.properties.containsElements).toBe(true);
    expect(containedElementIds(diagram, outer.id)).toEqual([outer.id, inner.id, child.id]);
    expect(groupedElementIds(diagram, outer.id)).toEqual([outer.id, inner.id, child.id]);
    expect(packageMemberIds(diagram, outer.id)).toEqual([outer.id, inner.id, child.id]);
    expect(diagramElementNestingTarget(diagram, child.id)?.id).toBe(inner.id);
    expect(diagramElementNestingTarget(diagram, child.id, { requireFullContainment: true })?.id).toBe(inner.id);
    expect(setDiagramElementParent(diagram, inner.id, child.id)).toBe(false);
    expect(setDiagramElementParent(diagram, child.id, outer.id)).toBe(true);
    expect(child.parentId).toBe(outer.id);
  });

  test("lays out and paints arbitrary nested shapes from parent to child", () => {
    const outer: any = createElement("rectangle", "Outer", 20, 20, 220, 130); outer.id = "outer";
    const inner: any = createElement("roundedRectangle", "Inner", 40, 60, 180, 100); inner.id = "inner"; inner.parentId = outer.id;
    const leaf: any = createElement("component", "Leaf", 70, 100, 140, 70); leaf.id = "leaf"; leaf.parentId = inner.id;
    const peer: any = createElement("component", "Peer", 700, 100, 140, 70); peer.id = "peer";
    const relationship: any = createRelationship("dependency", leaf.id, peer.id, "nested route");
    const diagram: any = normalizeDiagram({ id: "nested-shape-layout", name: "Nested shape layout", type: "general", elements: [leaf, peer, inner, outer], relationships: [relationship], modelElementIds: [leaf.id, peer.id, inner.id, outer.id] });
    const laidOut: any = applyAutoLayout(diagram, "plantuml-nested");
    const byId = new Map<string, any>(laidOut.elements.map(element => [element.id, element]));
    const contains = (parent, child) => child.view.x >= parent.view.x && child.view.y >= parent.view.y && child.view.x + child.view.width <= parent.view.x + parent.view.width && child.view.y + child.view.height <= parent.view.y + parent.view.height;

    expect(contains(byId.get("outer"), byId.get("inner"))).toBe(true);
    expect(contains(byId.get("inner"), byId.get("leaf"))).toBe(true);
    const svg = renderSvg(laidOut, { includeMetadata: true });
    expect(svg).toContain('class="uml-node uml-general-shape uml-container-parent" data-parent-id="outer"');
    expect(svg).toContain('data-parent-id="inner"');
    expect(svg).toContain('<line x1="0" y1="42" x2="440" y2="42"');
    expect(svg).toContain('<text x="220" y="27" text-anchor="middle" class="node-title">Outer</text>');
    expect(svg.indexOf('data-id="outer"')).toBeLessThan(svg.indexOf('data-id="inner"'));
    expect(svg.indexOf('data-id="inner"')).toBeLessThan(svg.indexOf('data-id="leaf"'));
  });

  test("renders a rich generic parent caption exactly once in its header", () => {
    const parent: any = createElement("rectangle", "Parent", 20, 20, 320, 220); parent.id = "rich-parent";
    parent.richText = sanitizeDiagramRichText("<strong>Parent</strong>");
    const child: any = createElement("rectangle", "Child", 60, 90, 180, 92); child.id = "rich-child"; child.parentId = parent.id;
    const diagram: any = normalizeDiagram({ id: "rich-parent-label", name: "Rich parent label", type: "general", elements: [parent, child], relationships: [], modelElementIds: [parent.id, child.id] });
    const svg = renderSvg(diagram);

    expect(svg.match(/<strong>Parent<\/strong>/g)).toHaveLength(1);
    expect(svg).toContain('class="shape-rich-label"');
    expect(svg).toContain('<line x1="0" y1="42"');
  });

  test("gives compact UML symbols a visible container surface when they own children", () => {
    const actor: any = createElement("actor", "Operator", 20, 20, 360, 240); actor.id = "actor-parent";
    const endpoint: any = createElement("initialState", "Startup", 420, 20, 360, 240); endpoint.id = "endpoint-parent";
    const actorChild: any = createElement("rectangle", "Actor child", 60, 90, 180, 92); actorChild.id = "actor-child"; actorChild.parentId = actor.id;
    const endpointChild: any = createElement("rectangle", "Endpoint child", 460, 90, 180, 92); endpointChild.id = "endpoint-child"; endpointChild.parentId = endpoint.id;
    const diagram: any = normalizeDiagram({ id: "compact-container-frames", name: "Compact parent frames", type: "general", elements: [actor, actorChild, endpoint, endpointChild], relationships: [], modelElementIds: [actor.id, actorChild.id, endpoint.id, endpointChild.id] });
    const svg = renderSvg(diagram);

    expect(svg.match(/uml-container-frame uml-container-parent/g)).toHaveLength(2);
    expect(svg).toContain(">Actor</text>");
    expect(svg).toContain(">Initial State</text>");
    expect(svg.indexOf('data-id="actor-parent"')).toBeLessThan(svg.indexOf('data-id="actor-child"'));
    expect(svg.indexOf('data-id="endpoint-parent"')).toBeLessThan(svg.indexOf('data-id="endpoint-child"'));
  });

  test("hides nested descendants when an ancestor layer is hidden", () => {
    const parent: any = createElement("rectangle", "Hidden parent", 20, 20, 400, 260); parent.id = "parent"; parent.layerId = "hidden";
    const child: any = createElement("component", "Visible-layer child", 80, 90, 160, 80); child.id = "child"; child.parentId = parent.id; child.layerId = "main";
    const diagram: any = normalizeDiagram({ id: "nested-visibility", name: "Nested visibility", type: "general", layers: [{ id: "main", name: "Main", visible: true }, { id: "hidden", name: "Hidden", visible: false }], activeLayerId: "main", elements: [parent, child], relationships: [], modelElementIds: [parent.id, child.id] });
    const svg = renderSvg(diagram);
    expect(svg).not.toContain('data-id="parent"');
    expect(svg).not.toContain('data-id="child"');
  });

  test("supports a child in every available parent shape kind", () => {
    for (const kind of UML_ELEMENT_KINDS) {
      const parent: any = createElement(kind, `${kind} parent`, 20, 20, 240, 150); parent.id = `parent-${kind}`;
      const child: any = createElement("rectangle", `${kind} child`, 60, 70, 100, 50); child.id = `child-${kind}`; child.parentId = parent.id;
      const diagram: any = normalizeDiagram({ id: `contain-${kind}`, name: `${kind} containment`, type: "general", elements: [parent, child], relationships: [], modelElementIds: [parent.id, child.id] });
      expect(parent.properties.containsElements, kind).toBe(true);
      expect(groupedElementIds(diagram, parent.id), kind).toEqual([parent.id, child.id]);
      const laidOut: any = applyAutoLayout(diagram, "plantuml-nested");
      const laidOutParent = laidOut.elements.find(element => element.id === parent.id);
      const laidOutChild = laidOut.elements.find(element => element.id === child.id);
      expect(laidOutChild.view.x, kind).toBeGreaterThanOrEqual(laidOutParent.view.x);
      expect(laidOutChild.view.y, kind).toBeGreaterThanOrEqual(laidOutParent.view.y);
      expect(laidOutChild.view.x + laidOutChild.view.width, kind).toBeLessThanOrEqual(laidOutParent.view.x + laidOutParent.view.width);
      expect(laidOutChild.view.y + laidOutChild.view.height, kind).toBeLessThanOrEqual(laidOutParent.view.y + laidOutParent.view.height);
    }
  });

  test("round-trips lossless metadata directives while remaining valid PlantUML", () => {
    const diagram: any = normalizeDiagram(createDiagramTemplate("general", "Layout"));
    diagram.primary = true; diagram.view.viewport = { x: 20, y: 30, zoom: 1.25 };
    diagram.elements[0].view.style.fill = "#ffeecc";
    const groupedPeer = structuredClone(diagram.elements[0]); groupedPeer.id = "grouped-peer"; groupedPeer.taggedValues.alias = "GROUPED_PEER"; groupedPeer.view.x += 220;
    diagram.elements.push(groupedPeer); diagram.modelElementIds.push(groupedPeer.id);
    groupElements(diagram, [diagram.elements[0].id, groupedPeer.id], "Canvas group");
    const edge: any = createRelationship("arrow", diagram.elements[0].id, groupedPeer.id, "precise route");
    edge.route = { path: "curved", points: [{ x: 240, y: 42 }], labelOffset: { x: 7, y: 0 }, sourceSide: "right", targetSide: "left", sourceAnchor: { side: "right", offset: 0.75, fixed: true }, targetAnchor: { side: "left", offset: 0.25, fixed: true } };
    diagram.relationships.push(edge);
    const source = serializeArchitectureDsl(diagram);
    expect(source).toContain("' @asasbits.diagram ");
    expect(source).toContain("' @asasbits.element ");
    expect(source.trim().endsWith("@enduml")).toBe(true);
    const parsed: any = parseArchitectureDsl(source, diagram);
    expect(parsed.id).toBe(diagram.id);
    expect(parsed.type).toBe("general");
    expect(parsed.elements[0].view.style.fill).toBe("#ffeecc");
    expect(parsed.view.viewport.zoom).toBe(1.25);
    expect(parsed.groups[0].memberIds).toHaveLength(2);
    expect(parsed.relationships[0].route.points).toEqual([{ x: 240, y: 42 }]);
    expect(parsed.relationships[0].route.labelOffset).toEqual({ x: 7, y: 0 });
    expect(parsed.relationships[0].route.sourceAnchor).toEqual({ side: "right", offset: 0.75, fixed: true });
  });

  test("treats removed or changed DSL text as authoritative over stale metadata", () => {
    const diagram: any = normalizeDiagram(createDiagramTemplate("component", "Text removal"));
    const first: any = createElement("component", "Old visible name", 120, 120); first.id = "first"; first.taggedValues.alias = "FIRST";
    const second: any = createElement("component", "Target", 400, 120); second.id = "target"; second.taggedValues.alias = "TARGET";
    diagram.elements.push(first, second); diagram.modelElementIds.push(first.id, second.id);
    diagram.relationships.push(createRelationship("dependency", first.id, second.id, "obsolete label"));
    const edited = serializeArchitectureDsl(diagram)
      .replace('component "Old visible name" as FIRST', 'component "Updated name" as FIRST')
      .replace(' : obsolete label', '');
    const parsed: any = parseArchitectureDsl(edited, diagram);
    expect(parsed.elements.find(element => element.taggedValues.alias === "FIRST").name).toBe("Updated name");
    expect(parsed.relationships[0].label).toBe("");
  });

  test("rejects malformed metadata so callers can preserve the last valid canvas", () => {
    const source = `@startuml\nrectangle "Safe node" as SAFE\n' @asasbits.diagram {broken}\n@enduml`;
    expect(() => parseArchitectureDsl(source)).toThrow("Malformed AsasBits metadata directive");
  });

  test("sanitizes diagram rich text and retains a portable plain-text fallback", () => {
    const rich = sanitizeDiagramRichText('<p><strong>Safe</strong> <font size="7" face="Georgia" color="#112233">large</font> <a href="javascript:alert(1)" onclick="x()">link</a></p><script>alert(1)</script>');
    expect(rich.html).toContain("<strong>Safe</strong>");
    expect(rich.html).not.toContain("javascript:");
    expect(rich.html).not.toContain("onclick");
    expect(rich.html).not.toContain("script");
    expect(rich.html).toContain('<span style="color:#112233; font-family:Georgia; font-size:24pt">large</span>');
    expect(rich.plainText).toBe("Safe large link");
  });

  test("aligns to the primary element and distributes three or more shapes", () => {
    const diagram: any = createDiagramTemplate("general", "Arrange");
    const first = diagram.elements[0]; first.id = "a"; first.view = { ...first.view, x: 20, y: 30, width: 100, height: 50 };
    const middle = structuredClone(first); middle.id = "b"; middle.view = { ...middle.view, x: 180, y: 90, width: 60 };
    const last = structuredClone(first); last.id = "c"; last.view = { ...last.view, x: 400, y: 160, width: 100 };
    diagram.elements = [first, middle, last];
    expect(alignDiagramElements(diagram, ["a", "b", "c"], "middle")).toBe(true);
    expect(middle.view.y + middle.view.height / 2).toBe(first.view.y + first.view.height / 2);
    expect(distributeDiagramElements(diagram, ["a", "b", "c"], "horizontal")).toBe(true);
    expect(middle.view.x).toBe(230);
  });

  test("nudges shape geometry by fine or accelerated keyboard increments without mutating it", () => {
    const view = { x: 20, y: 30, width: 100, height: 50, style: { fill: "#fff" } };
    expect(diagramNudgeDelta("ArrowLeft")).toEqual({ x: -1, y: 0 });
    expect(diagramNudgeDelta("down", true)).toEqual({ x: 0, y: 10 });
    expect(nudgeShapeGeometry(view, "ArrowRight")).toEqual({ ...view, x: 21 });
    expect(nudgeShapeGeometry(view, "ArrowUp", { accelerated: true })).toEqual({ ...view, y: 20 });
    expect(nudgeShapeGeometry(view, "ArrowDown", { locked: true })).toBe(view);
    expect(view).toMatchObject({ x: 20, y: 30 });
  });

  test("nudges connector waypoints, labels, and endpoint offsets without mutating the relationship", () => {
    const source: any = createElement("rectangle", "Source", 20, 30, 100, 50);
    const target: any = createElement("rectangle", "Target", 320, 30, 120, 80);
    const relationship: any = createRelationship("arrow", source.id, target.id, "precise");
    relationship.route.path = "curved";
    relationship.route.points = [{ x: 220, y: 10 }];
    relationship.route.labelOffset = { x: 0, y: 0 };
    relationship.route.sourceAnchor = { side: "top", offset: 0.5, fixed: true };
    const diagram: any = normalizeDiagram({ id: "nudge", name: "Nudge", type: "general", elements: [source, target], relationships: [relationship], modelElementIds: [source.id, target.id] });
    const originalRoute = structuredClone(relationship.route);

    const waypoint = nudgeRelationshipHandle(diagram, relationship.id, { type: "waypoint", index: 0 }, "ArrowUp");
    expect(waypoint.points[0]).toEqual({ x: 220, y: 9 });
    const label = nudgeRelationshipHandle(diagram, relationship.id, { type: "label" }, "ArrowRight", { accelerated: true });
    expect(label.labelOffset).toEqual({ x: 10, y: 0 });
    const endpoint = nudgeRelationshipHandle(diagram, relationship.id, { type: "source" }, "ArrowRight");
    expect(endpoint.sourceAnchor).toEqual({ side: "top", offset: 0.51, fixed: true });
    expect(relationship.route).toEqual(originalRoute);
  });

  test("infers endpoint sides, clamps offsets, and leaves locked connectors unchanged", () => {
    const source: any = createElement("rectangle", "Source", 20, 30, 100, 50);
    const target: any = createElement("rectangle", "Target", 320, 30, 120, 80);
    const relationship: any = createRelationship("arrow", source.id, target.id);
    relationship.layerId = "locked";
    relationship.route.sourceAnchor = { side: "", offset: 0.99, fixed: false };
    const diagram: any = normalizeDiagram({ id: "locked-nudge", name: "Locked nudge", type: "general", layers: [{ id: "locked", name: "Locked", visible: true, locked: false }], activeLayerId: "locked", elements: [source, target], relationships: [relationship], modelElementIds: [source.id, target.id] });

    const inferred = nudgeRelationshipHandle(diagram, relationship.id, { type: "source" }, "ArrowDown", { accelerated: true });
    expect(inferred.sourceSide).toBe("right");
    expect(inferred.sourceAnchor).toEqual({ side: "right", offset: 1, fixed: true });
    relationship.layerId = "locked"; diagram.layers[0].locked = true;
    expect(nudgeRelationshipHandle(diagram, relationship.id, { type: "source" }, "ArrowUp")).toBe(relationship.route);
  });

  test("migrates text objects and connector labels to rich text without changing their fallback", () => {
    const text: any = createElement("text", "Editable text", 20, 20);
    text.properties.body = "Editable text";
    const target: any = createElement("rectangle", "Target", 300, 20);
    const edge: any = createRelationship("arrow", text.id, target.id, "plain label");
    const diagram: any = normalizeDiagram({ id: "rich", name: "Rich", type: "general", elements: [text, target], relationships: [edge], modelElementIds: [text.id, target.id] });
    expect(text.richText.plainText).toBe("Editable text");
    expect(text.view.style.fill).toBe("transparent");
    expect(edge.richText.plainText).toBe("plain label");
  });

  test("normalizes every human-readable diagram field to rich text", () => {
    const element: any = createElement("class", "Controller", 20, 20);
    element.properties.attributes = ["mode: Safe"];
    element.properties.operations = ["stop(): void"];
    element.properties.documentation = "Safety controller";
    element.stereotype = "safety critical";
    element.properties.constraints = [{ id: "c1", name: "Safe state", assertion: "connected(SELF, DRIVE)", message: "Drive must remain connected" }];
    const diagram: any = normalizeDiagram({ id: "all-rich", name: "Architecture", type: "class", layers: [{ id: "main", name: "Primary", visible: true }], activeLayerId: "main", groups: [{ id: "g1", name: "Control group", memberIds: [element.id, "peer"] }], elements: [element, { ...createElement("class", "Peer", 260, 20), id: "peer" }], relationships: [], modelElementIds: [element.id, "peer"] });
    expect(diagram.nameRichText.plainText).toBe("Architecture");
    expect(diagram.layers[0].nameRichText.plainText).toBe("Primary");
    expect(diagram.groups[0].nameRichText.plainText).toBe("Control group");
    expect(element.documentationRichText.plainText).toBe("Safety controller");
    expect(element.stereotypeRichText.plainText).toBe("safety critical");
    expect(element.properties.attributesRichText[0].plainText).toBe("mode: Safe");
    expect(element.properties.operationsRichText[0].plainText).toBe("stop(): void");
    expect(element.properties.constraints[0].nameRichText.plainText).toBe("Safe state");
    expect(element.properties.constraints[0].messageRichText.plainText).toBe("Drive must remain connected");
    expect(element.properties.constraints[0].assertion).toBe("connected(SELF, DRIVE)");
  });

  test("renders formatted name, stereotype, and description inside a shape", () => {
    const element: any = createElement("rectangle", "Controller", 20, 20, 240, 150);
    element.richText = sanitizeDiagramRichText('<font face="Georgia" color="#112233" size="7"><strong>Controller</strong></font>');
    element.stereotypeRichText = sanitizeDiagramRichText('<ul><li><font color="#b42318">Safety critical</font></li></ul>');
    element.documentationRichText = sanitizeDiagramRichText('<ul><li>Stops hazardous motion</li></ul>');
    const diagram: any = normalizeDiagram({ id: "shape-rich-fields", name: "Rich fields", type: "general", elements: [element], relationships: [], modelElementIds: [element.id] });
    const svg = renderSvg(diagram);
    expect(svg).toContain("shape-rich-name");
    expect(svg).toContain("shape-rich-stereotype");
    expect(svg).toContain("shape-rich-description");
    expect(svg).toContain("Stops hazardous motion");
    expect(svg).toContain("font-size:24pt");
  });

  test("keeps package captions in the UML tab after releasing their children", () => {
    const diagram: any = createDiagramTemplate("general", "Package caption");
    const pkg: any = createElement("package", "Control package", 20, 20, 260, 180);
    const child: any = createElement("component", "Controller", 60, 80); child.parentId = pkg.id;
    diagram.elements = [pkg, child]; diagram.modelElementIds = [pkg.id, child.id]; normalizeDiagram(diagram);
    expect(renderSvg(diagram)).toContain('<text x="14" y="21" class="node-title">');
    child.parentId = ""; normalizeDiagram(diagram);
    const ungrouped = renderSvg(diagram, { selectedId: pkg.id, selectedIds: [pkg.id] });
    expect(ungrouped).toContain('<text x="14" y="21" class="node-title">');
    expect(ungrouped).toContain('class="resize-boundary-handle"');
  });

  test("renders dense draw.io-style perimeter attachment points", () => {
    const diagram: any = createDiagramTemplate("general", "Ports");
    const element = diagram.elements[0];
    const idle = renderSvg(diagram);
    expect(idle.match(/class="connection-handle hover-connection-handle"/g)?.length).toBe(28);
    const selected = renderSvg(diagram, { selectedId: element.id, selectedIds: [element.id] });
    expect(selected.match(/class="connection-handle"/g)?.length).toBe(28);
    expect(selected).toContain('data-offset="0.125"');
    expect(selected).toContain('data-offset="0.875"');
  });

  test("places connector anchors on the visible boundary of non-rectangular shapes", () => {
    const pkg: any = createElement("package", "Short", 20, 30, 260, 180);
    const packageTop = elementSidePoint(pkg, "top", .875);
    expect(packageTop.y).toBe(56);
    expect(packageTop.x).toBeGreaterThan(150);
    const ellipse: any = createElement("ellipse", "Ellipse", 400, 40, 180, 100);
    const ellipseTop = elementSidePoint(ellipse, "top", .75);
    expect(ellipseTop.y).toBeGreaterThan(40);
    expect(ellipseTop.y).toBeLessThan(90);
    const diamond: any = createElement("diamond", "Decision", 650, 40, 120, 96);
    const diamondRight = elementSidePoint(diamond, "right", .25);
    expect(diamondRight.x).toBeLessThan(770);
    expect(diamondRight.x).toBeGreaterThan(710);
    const rectangle: any = createElement("rectangle", "Rectangle", 20, 30, 100, 50);
    expect(elementSidePoint(rectangle, "top", 0)).toEqual({ x: 20, y: 30 });

    const initial: any = createElement("initialState", "Initial", 100, 200, 58, 58);
    expect(elementSidePoint(initial, "right", .5)).toEqual({ x: 154, y: 229 });
    const final: any = createElement("finalState", "Final", 200, 200, 70, 70);
    expect(elementSidePoint(final, "left", .5)).toEqual({ x: 206, y: 235 });
    const port: any = createElement("port", "Port", 300, 200, 28, 28);
    expect(elementSidePoint(port, "top", .5)).toEqual({ x: 314, y: 204 });
    const send: any = createElement("signalSend", "Signal", 400, 200, 120, 60);
    expect(elementSidePoint(send, "right", .5)).toEqual({ x: 520, y: 230 });
  });

  test("starts and ends connectors directly on initial-state and target boundaries", () => {
    const initial: any = createElement("initialState", "Initial", 100, 100, 58, 58); initial.id = "initial";
    const state: any = createElement("state", "Ready", 300, 90, 190, 84); state.id = "ready";
    const relationship: any = createRelationship("controlFlow", initial.id, state.id);
    relationship.route.path = "straight";
    relationship.route.sourceAnchor = { side: "right", offset: .5, fixed: true };
    relationship.route.targetAnchor = { side: "left", offset: .5, fixed: true };
    const diagram: any = normalizeDiagram({ id: "initial-boundary", name: "Initial boundary", type: "state", elements: [initial, state], relationships: [relationship], modelElementIds: [initial.id, state.id] });
    expect(renderSvg(diagram)).toContain('d="M 154 129 L 300 132"');
  });

  test("uses the first curved-connector waypoint as its quadratic Bezier control point", () => {
    const source: any = createElement("rectangle", "Source", 20, 30, 100, 50);
    const target: any = createElement("rectangle", "Target", 320, 30, 120, 80);
    const relationship: any = createRelationship("arrow", source.id, target.id, "curve");
    relationship.route.path = "curved";
    relationship.route.points = [{ x: 210, y: 0 }];
    relationship.route.sourceAnchor = { side: "right", offset: 0.5, fixed: true };
    relationship.route.targetAnchor = { side: "left", offset: 0.5, fixed: true };
    const diagram: any = normalizeDiagram({ id: "curve-control", name: "Curve control", type: "general", elements: [source, target], relationships: [relationship], modelElementIds: [source.id, target.id] });
    expect(renderSvg(diagram)).toContain('d="M 120 55 Q 210 0 320 70"');
  });

  test("applies keyboard label offsets to interface connectors", () => {
    const diagram: any = createDiagramTemplate("component", "Interface labels");
    const source: any = createElement("component", "Source", 100, 100);
    const target: any = createElement("component", "Target", 420, 100);
    const relationship: any = createRelationship("interfaceConnector", source.id, target.id, "interface");
    relationship.route.labelOffset = { x: 0, y: -8 };
    const layerId = diagram.layers[0].id;
    source.layerId = layerId; target.layerId = layerId; relationship.layerId = layerId;
    diagram.elements = [source, target]; diagram.relationships = [relationship];
    const coordinate = (svg: string) => svg.match(/class="edge-label-bg" x="([^"]+)" y="([^"]+)"/)!.slice(1).map(Number);
    const before = coordinate(renderSvg(diagram));
    relationship.route.labelOffset = { x: 10, y: -3 };
    const after = coordinate(renderSvg(diagram));
    expect(after).toEqual([before[0] + 10, before[1] + 5]);
  });

  test("renders configurable connector jumps at line crossings", () => {
    const left: any = createElement("rectangle", "Left", 20, 180, 80, 60);
    const right: any = createElement("rectangle", "Right", 420, 180, 80, 60);
    const top: any = createElement("rectangle", "Top", 220, 20, 80, 60);
    const bottom: any = createElement("rectangle", "Bottom", 220, 340, 80, 60);
    const horizontal: any = createRelationship("arrow", left.id, right.id);
    const vertical: any = createRelationship("arrow", top.id, bottom.id);
    horizontal.route.path = vertical.route.path = "straight";
    const diagram: any = normalizeDiagram({ id: "jumps", name: "Jumps", type: "general", elements: [left, right, top, bottom], relationships: [horizontal, vertical], modelElementIds: [left.id, right.id, top.id, bottom.id] });
    expect(vertical.style.jump).toBe("arc");
    expect(renderSvg(diagram)).toContain('class="connector-jump connector-jump-arc"');
    vertical.style.jump = "gap";
    const gapSvg = renderSvg(diagram);
    expect(gapSvg).toContain('class="connector-jump connector-jump-gap"');
    expect(gapSvg).not.toContain('connector-jump-arc');
    vertical.style.jump = "none";
    expect(renderSvg(diagram)).not.toContain('connector-jump');
  });

  test("exports a clean portable SVG for Keynote", () => {
    const rich: any = createElement("rectangle", "Portable text", 20, 20, 180, 80);
    rich.richText = { html: "<p><strong>Portable text</strong></p>", plainText: "Portable text" };
    const diagram: any = normalizeDiagram({ id: "keynote", name: "Keynote", type: "general", elements: [rich], relationships: [], modelElementIds: [rich.id] });
    const svg = renderSvg(diagram, { exportMode: "keynote", selectedId: rich.id, selectedIds: [rich.id] });
    expect(svg).toContain('version="1.1"');
    expect(svg).toContain('preserveAspectRatio="xMidYMid meet"');
    expect(svg).toContain("Portable text");
    expect(svg).toContain('font-weight="bold"');
    expect(svg).not.toContain("foreignObject");
    expect(svg).not.toContain('fill="url(#editor-grid)"');
    expect(svg).not.toContain('class="selection-outline"');
    expect(svg).not.toContain("<metadata>");
  });
});
