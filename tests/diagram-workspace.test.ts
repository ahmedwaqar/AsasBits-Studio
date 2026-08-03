import { describe, expect, test } from "bun:test";
import { createDiagramTemplate, normalizeArchitectureWorkspace, normalizeDiagram, snapCoordinate, uniqueDiagramName } from "../app/diagram-workspace";
import { parseArchitectureDsl, serializeArchitectureDsl } from "../app/architecture-dsl";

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

  test("round-trips lossless metadata directives while remaining valid PlantUML", () => {
    const diagram: any = normalizeDiagram(createDiagramTemplate("general", "Layout"));
    diagram.primary = true; diagram.view.viewport = { x: 20, y: 30, zoom: 1.25 };
    diagram.elements[0].view.style.fill = "#ffeecc";
    const source = serializeArchitectureDsl(diagram);
    expect(source).toContain("' @asasbits.diagram ");
    expect(source).toContain("' @asasbits.element ");
    expect(source.trim().endsWith("@enduml")).toBe(true);
    const parsed: any = parseArchitectureDsl(source, diagram);
    expect(parsed.id).toBe(diagram.id);
    expect(parsed.type).toBe("general");
    expect(parsed.elements[0].view.style.fill).toBe("#ffeecc");
    expect(parsed.view.viewport.zoom).toBe(1.25);
  });

  test("rejects malformed metadata so callers can preserve the last valid canvas", () => {
    const source = `@startuml\nrectangle "Safe node" as SAFE\n' @asasbits.diagram {broken}\n@enduml`;
    expect(() => parseArchitectureDsl(source)).toThrow("Malformed AsasBits metadata directive");
  });
});
