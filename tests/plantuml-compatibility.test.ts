import { describe, expect, test } from "bun:test";
import { parseArchitectureDsl, serializeArchitectureDsl } from "../app/architecture-dsl";
import { compileBehaviorModel, createInitialSimulationState, stepSimulation } from "../app/behavior-analysis";

const aliases = diagram => new Map(diagram.elements.map(element => [element.taggedValues.alias, element]));

describe("PlantUML-first architecture DSL", () => {
  test("parses and round-trips a structural PlantUML document", () => {
    const source = `@startuml
title Safety architecture
component "Area Scanner" as SCAN
component "Safety PLC" as PLC
node "Robot Controller" as CTRL
SCAN --> PLC : field status
PLC ..> CTRL : safe stop
@enduml`;
    const first = parseArchitectureDsl(source);
    expect(first.sourceFormat).toBe("plantuml-asasbits-v1");
    expect(first.elements).toHaveLength(3);
    expect(first.relationships).toHaveLength(2);
    const regenerated = serializeArchitectureDsl(first);
    expect(regenerated).toStartWith("@startuml");
    expect(regenerated).toContain("component \"Safety PLC\" as PLC");
    const second = parseArchitectureDsl(regenerated, first);
    expect(second.elements.map(element => element.id)).toEqual(first.elements.map(element => element.id));
    expect(second.relationships.map(relationship => relationship.id)).toEqual(first.relationships.map(relationship => relationship.id));
  });

  test("maps PlantUML initial and final states and compiles AsasBits behavior extensions", () => {
    const source = `@startuml
title Emergency stop
state "Monitoring" as MONITORING
state "Safe State" as SAFE
[*] --> MONITORING
MONITORING --> SAFE : emergencyStop
SAFE --> [*]

simulation {
  variable stopped: boolean = false shared
  event emergencyStop
  guarantee "eventually[<= 100 ms] stopped == true"
  architecture {
    scheduling deterministic-priority
    capacity 1
    eventLatency 0 ms
    sharedResourcePolicy mutex
    concurrency 1
  }
}

behavior "emergency-stop" for MONITORING --> SAFE {
  guard "stopped == false"
  effect "stopped = true"
  writes stopped
  duration 2 ms
  deadline 10 ms
  priority 100
}
@enduml`;
    const diagram = parseArchitectureDsl(source);
    expect(diagram.type).toBe("state");
    expect(diagram.elements.some(element => element.kind === "initialState")).toBe(true);
    expect(diagram.elements.some(element => element.kind === "finalState")).toBe(true);
    const compiled = compileBehaviorModel(source, diagram);
    expect(compiled.diagnostics.filter(item => item.severity === "error")).toHaveLength(0);
    expect(compiled.model.transitions.find(item => item.sourceAlias === "MONITORING")?.deadline).toBe(10);
    let runtime = createInitialSimulationState(compiled.model);
    runtime = stepSimulation(compiled.model, runtime);
    runtime = stepSimulation(compiled.model, runtime);
    expect(runtime.variables.stopped).toBe(true);
    const regenerated = serializeArchitectureDsl(diagram);
    expect(regenerated).toContain("simulation {");
    expect(regenerated).toContain('behavior "emergency-stop" for MONITORING --> SAFE');
    expect(compileBehaviorModel(regenerated, parseArchitectureDsl(regenerated, diagram)).diagnostics.filter(item => item.severity === "error")).toHaveLength(0);
    const implicit = parseArchitectureDsl("@startuml\n[*] --> Idle\nIdle --> [*]\n@enduml");
    expect(implicit.elements.some(element => element.kind === "state" && element.taggedValues.alias === "Idle")).toBe(true);
  });

  test("translates familiar activity and sequence syntax", () => {
    const activity = parseArchitectureDsl(`@startuml
title Stop workflow
start
:Validate demand;
if (Demand valid?) then (yes)
  :Command stop;
else (no)
  :Report fault;
endif
stop
@enduml`);
    expect(activity.type).toBe("activity");
    expect(activity.elements.some(element => element.kind === "decision")).toBe(true);
    expect(activity.elements.some(element => element.kind === "merge")).toBe(true);
    expect(activity.relationships.every(relationship => relationship.kind === "controlFlow")).toBe(true);

    const sequence = parseArchitectureDsl(`@startuml
title Stop scenario
participant Scanner
participant "Safety PLC" as PLC
participant Controller
Scanner -> PLC : intrusion
activate PLC
PLC --> Controller : safeStop
deactivate PLC
@enduml`);
    expect(sequence.type).toBe("sequence");
    expect(sequence.elements.every(element => element.kind === "lifeline")).toBe(true);
    expect(sequence.relationships.every(relationship => relationship.kind === "message")).toBe(true);
    expect(aliases(sequence).has("PLC")).toBe(true);
  });

  test("continues to accept and serialize legacy AsasBits diagrams", () => {
    const source = `diagram state "Legacy" {
  initialState "Initial" as INITIAL
  state "Running" as RUNNING
  finalState "Done" as DONE
  controlFlow INITIAL -> RUNNING
  controlFlow RUNNING -> DONE
}`;
    const diagram = parseArchitectureDsl(source);
    expect(diagram.sourceFormat).toBeUndefined();
    expect(serializeArchitectureDsl(diagram)).toStartWith('diagram state "Legacy" {');
    diagram.elements[1].properties.constraints.push({ id: "rule-1", name: "Must exist", assertion: "exists(SELF)", severity: "error", message: "Required" });
    const candidate = structuredClone(diagram);
    candidate.sourceFormat = "plantuml-asasbits-v1";
    const converted = serializeArchitectureDsl(candidate);
    const reparsed = parseArchitectureDsl(converted, diagram);
    expect(reparsed.sourceFormat).toBe("plantuml-asasbits-v1");
    expect(reparsed.elements.find(element => element.taggedValues.alias === "RUNNING").properties.constraints[0].assertion).toBe("exists(SELF)");
  });
});
