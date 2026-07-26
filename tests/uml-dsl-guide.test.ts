import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { parseArchitectureDsl, serializeArchitectureDsl } from "../app/architecture-dsl";
import { compileBehaviorModel } from "../app/behavior-analysis";
import { renderSvg, validateDiagram } from "../app/uml-core.js";

const guide = readFileSync(new URL("../training/UML-DSL-GUIDE.md", import.meta.url), "utf8");
const examples = [...guide.matchAll(/```(?:text|plantuml)\n([\s\S]*?)```/g)]
  .map(match => match[1].trim())
  .filter(source => /^(?:diagram|uml|@startuml)\b/.test(source));

function semanticSnapshot(diagram: any) {
  const aliases = new Map(diagram.elements.map(element => [element.id, element.taggedValues.alias]));
  return {
    name: diagram.name,
    type: diagram.type,
    elements: diagram.elements.map(element => ({
      alias: element.taggedValues.alias,
      kind: element.kind,
      name: element.name,
      stereotype: element.stereotype,
      attributes: element.properties.attributes,
      operations: element.properties.operations,
      behavior: element.properties.behavior || []
    })),
    relationships: diagram.relationships.map(relationship => ({
      kind: relationship.kind,
      source: aliases.get(relationship.source),
      target: aliases.get(relationship.target),
      label: relationship.label,
      behavior: relationship.taggedValues?.behavior || []
    }))
  };
}

describe("UML DSL guide examples", () => {
  test("contains a substantial executable example set", () => {
    expect(examples.length).toBeGreaterThanOrEqual(9);
  });

  for (const [index, source] of examples.entries()) {
    test(`example ${index + 1} parses, renders, and round-trips without semantic loss`, () => {
      const first = parseArchitectureDsl(source);
      const validation = validateDiagram(first);
      expect(validation.status).not.toBe("error");
      const svg = renderSvg(first);
      expect((svg.match(/class="uml-node/g) || []).length).toBe(first.elements.length);

      const serialized = serializeArchitectureDsl(first);
      const second = parseArchitectureDsl(serialized, first);
      expect(semanticSnapshot(second)).toEqual(semanticSnapshot(first));
      expect(second.elements.map(element => element.id)).toEqual(first.elements.map(element => element.id));
      expect(second.relationships.map(relationship => relationship.id)).toEqual(first.relationships.map(relationship => relationship.id));
    });
  }

  test("the executable state-machine example retains all simulation semantics after canvas serialization", () => {
    const source = examples.find(example => example.includes('diagram state "Protective stop"'))!;
    const first = parseArchitectureDsl(source);
    const regenerated = serializeArchitectureDsl(first);
    for (const expected of ["variable stopped:", "guarantee ", "invariant ", "bounds {", "architectureLimits {", 'guard "stopped == false"', 'effect "stopped = true"', "deadline 100 ms", "acquire controller"]) {
      expect(regenerated).toContain(expected);
    }
    const compiled = compileBehaviorModel(regenerated, parseArchitectureDsl(regenerated, first));
    expect(compiled.diagnostics.filter(item => item.severity === "error")).toHaveLength(0);
    expect(compiled.model.transitions.some(transition => transition.deadline === 100 && transition.effects.includes("stopped = true"))).toBe(true);
  });
});
