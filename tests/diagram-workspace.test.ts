import { describe, expect, test } from "bun:test";
import { alignDiagramElements, createDiagramTemplate, distributeDiagramElements, groupElements, groupedElementIds, normalizeArchitectureWorkspace, normalizeDiagram, packageMemberIds, sanitizeDiagramRichText, snapCoordinate, ungroupElements, uniqueDiagramName } from "../app/diagram-workspace";
import { parseArchitectureDsl, serializeArchitectureDsl } from "../app/architecture-dsl";
import { createElement, createRelationship, elementSidePoint, relationshipStylePreset, renderSvg } from "../app/uml-core.js";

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

  test("round-trips lossless metadata directives while remaining valid PlantUML", () => {
    const diagram: any = normalizeDiagram(createDiagramTemplate("general", "Layout"));
    diagram.primary = true; diagram.view.viewport = { x: 20, y: 30, zoom: 1.25 };
    diagram.elements[0].view.style.fill = "#ffeecc";
    const groupedPeer = structuredClone(diagram.elements[0]); groupedPeer.id = "grouped-peer"; groupedPeer.taggedValues.alias = "GROUPED_PEER"; groupedPeer.view.x += 220;
    diagram.elements.push(groupedPeer); diagram.modelElementIds.push(groupedPeer.id);
    groupElements(diagram, [diagram.elements[0].id, groupedPeer.id], "Canvas group");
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
