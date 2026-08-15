import { describe, expect, test } from "bun:test";
import { parseArchitectureDsl, serializeArchitectureDsl } from "../app/architecture-dsl";
import { compileBehaviorModel, createInitialSimulationState, stepSimulation } from "../app/behavior-analysis";
import { applyAutoLayout, renderSvg, UML_ELEMENT_KINDS } from "../app/uml-core.js";

const aliases = diagram => new Map(diagram.elements.map(element => [element.taggedValues.alias, element]));

describe("PlantUML-first architecture DSL", () => {
  test("parses and round-trips nested packages as canvas containment", () => {
    const source = `@startuml
title Nested control architecture
package "Control system" as CONTROL {
  component "Safety PLC" as PLC
  package "Field devices" as FIELD {
    component "Area scanner" as SCANNER
  }
}
PLC --> SCANNER : protective field
@enduml`;
    const first: any = parseArchitectureDsl(source);
    const byAlias = new Map<string, any>(first.elements.map(element => [element.taggedValues.alias, element]));
    expect(byAlias.get("PLC").parentId).toBe(byAlias.get("CONTROL").id);
    expect(byAlias.get("FIELD").parentId).toBe(byAlias.get("CONTROL").id);
    expect(byAlias.get("SCANNER").parentId).toBe(byAlias.get("FIELD").id);
    expect(byAlias.get("CONTROL").view.width).toBeGreaterThan(400);
    const regenerated = serializeArchitectureDsl(first);
    expect(regenerated).toContain('package "Control system" as CONTROL {');
    expect(regenerated).toContain('  package "Field devices" as FIELD {');
    const second: any = parseArchitectureDsl(regenerated, first);
    const secondByAlias = new Map<string, any>(second.elements.map(element => [element.taggedValues.alias, element]));
    expect(secondByAlias.get("SCANNER").parentId).toBe(secondByAlias.get("FIELD").id);
    expect(secondByAlias.get("SCANNER").view).toEqual(byAlias.get("SCANNER").view);
    const canvasEdited: any = structuredClone(second);
    const editedByAlias = new Map<string, any>(canvasEdited.elements.map(element => [element.taggedValues.alias, element]));
    editedByAlias.get("SCANNER").parentId = editedByAlias.get("CONTROL").id;
    const semanticOnly = serializeArchitectureDsl(canvasEdited).replace(/^'.*$/gm, "");
    const synchronized: any = parseArchitectureDsl(semanticOnly);
    const synchronizedByAlias = new Map<string, any>(synchronized.elements.map(element => [element.taggedValues.alias, element]));
    expect(synchronizedByAlias.get("SCANNER").parentId).toBe(synchronizedByAlias.get("CONTROL").id);
  });

  test("nests arbitrary PlantUML shapes and preserves the hierarchy on the canvas", () => {
    const source = `@startuml
title Nested safety cell
rectangle "Safety cell" as CELL {
  doc "Physical safeguarding boundary"
  roundedRectangle "Controller zone" as CONTROL {
    circle "Safety PLC" as PLC
  }
  diamond "Access decision" as ACCESS
}
@enduml`;
    const first: any = parseArchitectureDsl(source);
    const byAlias = aliases(first);
    expect(byAlias.get("CONTROL").parentId).toBe(byAlias.get("CELL").id);
    expect(byAlias.get("PLC").parentId).toBe(byAlias.get("CONTROL").id);
    expect(byAlias.get("ACCESS").parentId).toBe(byAlias.get("CELL").id);
    expect(byAlias.get("CELL").properties.documentation).toBe("Physical safeguarding boundary");
    for (const [childAlias, parentAlias] of [["CONTROL", "CELL"], ["PLC", "CONTROL"], ["ACCESS", "CELL"]]) {
      const child = byAlias.get(childAlias); const parent = byAlias.get(parentAlias);
      expect(child.view.x).toBeGreaterThan(parent.view.x);
      expect(child.view.y).toBeGreaterThan(parent.view.y);
      expect(child.view.x + child.view.width).toBeLessThanOrEqual(parent.view.x + parent.view.width);
      expect(child.view.y + child.view.height).toBeLessThanOrEqual(parent.view.y + parent.view.height);
    }

    const regenerated = serializeArchitectureDsl(first);
    expect(regenerated).toContain('rectangle "Safety cell" as CELL {');
    expect(regenerated).toContain('  roundedRectangle "Controller zone" as CONTROL {');
    expect(regenerated).toContain('    circle "Safety PLC" as PLC');
    expect(regenerated).toContain('  diamond "Access decision" as ACCESS');
    const second: any = parseArchitectureDsl(regenerated, first);
    const roundTrip = aliases(second);
    expect(roundTrip.get("PLC").parentId).toBe(roundTrip.get("CONTROL").id);
    expect(roundTrip.get("CONTROL").parentId).toBe(roundTrip.get("CELL").id);
    expect(roundTrip.get("CELL").properties.documentation).toBe("Physical safeguarding boundary");
  });

  test("uses visible DSL nesting instead of stale metadata containment", () => {
    const source = `@startuml
rectangle "Outer" as OUTER {
  rectangle "Inner" as INNER
}
rectangle "Old parent" as OLD
' @asasbits.element OUTER {"id":"outer-id","parentId":"","view":{"x":40,"y":40,"width":180,"height":92}}
' @asasbits.element INNER {"id":"inner-id","parentId":"old-id","view":{"x":1600,"y":1200,"width":180,"height":92}}
' @asasbits.element OLD {"id":"old-id","parentId":"","view":{"x":500,"y":40,"width":180,"height":92}}
@enduml`;
    const diagram: any = parseArchitectureDsl(source);
    const byAlias = aliases(diagram);
    expect(byAlias.get("INNER").parentId).toBe("outer-id");
    expect(byAlias.get("INNER").view.x).toBeLessThan(byAlias.get("OUTER").view.x + byAlias.get("OUTER").view.width);
    expect(byAlias.get("INNER").view.y).toBeLessThan(byAlias.get("OUTER").view.y + byAlias.get("OUTER").view.height);
  });

  test("round-trips children inside every canvas element kind", () => {
    const kinds = [...new Set(UML_ELEMENT_KINDS)];
    for (const kind of kinds) {
      const parentSource = `@startuml\n${kind} "Parent" as P {\n  rectangle "Child" as C\n}\n@enduml`;
      const first: any = parseArchitectureDsl(parentSource);
      const firstByAlias = aliases(first);
      expect(firstByAlias.get("C")?.parentId, kind).toBe(firstByAlias.get("P")?.id);
      const second: any = parseArchitectureDsl(serializeArchitectureDsl(first), first);
      const secondByAlias = aliases(second);
      expect(secondByAlias.get("C")?.parentId, `${kind} round-trip`).toBe(secondByAlias.get("P")?.id);

      const childSource = `@startuml\nrectangle "Parent" as P {\n  ${kind} "Child" as C\n}\n@enduml`;
      const childFirst: any = parseArchitectureDsl(childSource);
      const childFirstByAlias = aliases(childFirst);
      expect(childFirstByAlias.get("C")?.parentId, `${kind} as child`).toBe(childFirstByAlias.get("P")?.id);
      const childSecond: any = parseArchitectureDsl(serializeArchitectureDsl(childFirst), childFirst);
      const childSecondByAlias = aliases(childSecond);
      expect(childSecondByAlias.get("C")?.parentId, `${kind} child round-trip`).toBe(childSecondByAlias.get("P")?.id);
    }
  });

  test("rejects an unclosed PlantUML package without replacing the valid model", () => {
    expect(() => parseArchitectureDsl('@startuml\npackage "Open" as OPEN {\ncomponent "PLC" as PLC\n@enduml')).toThrow("missing a closing brace");
  });

  test("accepts nested software-stack packages, attached notes, and reverse arrows", () => {
    const source = `@startuml
top to bottom direction
component "Steering System" as steeringSystem
component "Dashboard" as Dashboard
package Sensors as Sense {
  component Camera
  component "angle sensor" as angleSensor
}
package "Software Stack" {
  package RTOS {
    component "IO System" as IO
    component "Device Managers" as deviceManager
    component "Scheduler" as Scheduler
    component "File System" as fileSystem
  }
  package "Hardware Diagnostic" as hwdiagnostic {
    component "BSP (Startup Diagnostic)" as bspDiagnostics
    component "Hardware Safety Mechanisms" as hwSafetyMechanism
    component "Device Driver Diagnostics" as DDD
  }
  package drivers {
    component "Camera Driver" as cameraDriver
    component "Network Driver" as networkDriver
  }
  package "Driving Applications" as driverApps {
    component "Perception" as Perception
    component "Decision" as Decision
    component "Vehicle Control" as vehicleControl
  }
  note right of Perception
    Contains applications for:
    - Camera input acquisition
    - Image processing
    - Lane detection and tracking
  end note
  package "Safety Applications" as SafeApps {
    component "Health Monitoring" as HM
    component "Fault Detection" as faultDetection
    component "safe state Management" as safeStateManage
    component "Driver Notification" as driverNotification
  }
}
package "HW Platform" as hwPlatform {
  component "ECU Lane Controller" as laneController
}
hwPlatform ..> Sense
drivers ..> hwPlatform
RTOS ..> drivers
Perception ..> RTOS
Perception <..Decision
Decision <.. Dashboard
Decision <.. vehicleControl
vehicleControl ..> angleSensor
vehicleControl <.. steeringSystem
SafeApps ..> RTOS
SafeApps ..> driverApps
SafeApps ..> hwPlatform
hwdiagnostic ..> RTOS
hwdiagnostic ..> hwPlatform
@enduml`;
    const diagram: any = parseArchitectureDsl(source);
    const items = new Map<string, any>(diagram.elements.map(element => [element.taggedValues.alias, element]));
    expect(diagram.elements).toHaveLength(30);
    expect(diagram.relationships).toHaveLength(14);
    expect(items.get("RTOS").parentId).toBe(items.get("Software_Stack").id);
    expect(items.get("cameraDriver").parentId).toBe(items.get("drivers").id);
    expect(items.get("ASASBITS_NOTE_1").properties.noteTargetId).toBe(items.get("Perception").id);
    expect(diagram.relationships.some(rel => rel.source === items.get("Decision").id && rel.target === items.get("Perception").id)).toBe(true);
    const laidOut: any = applyAutoLayout(diagram, "plantuml-nested");
    const laidOutItems = new Map<string, any>(laidOut.elements.map(element => [element.taggedValues.alias, element]));
    const software = laidOutItems.get("Software_Stack");
    const softwareChildren = laidOut.elements.filter(element => element.parentId === software.id);
    expect(softwareChildren.every(child => child.view.x >= software.view.x && child.view.y >= software.view.y && child.view.x + child.view.width <= software.view.x + software.view.width && child.view.y + child.view.height <= software.view.y + software.view.height)).toBe(true);
    expect(software.view.width).toBeGreaterThan(900);
    expect(laidOut.relationships.every(relationship => ["curved", "rounded-orthogonal"].includes(relationship.route.path))).toBe(true);
    expect(laidOut.view.style.layoutMode).toBe("plantuml-nested");
    const exportedSvg = renderSvg(laidOut, { includeMetadata: true });
    expect(exportedSvg).not.toMatch(/&(laquo|raquo);/);
    expect(exportedSvg).toContain("«component»");
    const regenerated = serializeArchitectureDsl(diagram);
    expect(regenerated).toContain("note right of Perception");
    expect(regenerated).toContain("Decision ..> Perception");
    const roundTrip: any = parseArchitectureDsl(regenerated, diagram);
    expect(roundTrip.elements.find(element => element.taggedValues.alias === "cameraDriver").parentId).toBe(roundTrip.elements.find(element => element.taggedValues.alias === "drivers").id);
    const compact: any = parseArchitectureDsl(source.replace(/\n+/g, "  "));
    expect(compact.elements).toHaveLength(30);
    expect(compact.relationships).toHaveLength(14);
  });

  test("applies and preserves professional PlantUML rendering directives", () => {
    const source = `@startuml
!theme spacelab
!pragma layout smetana
left to right direction
skinparam linetype ortho
skinparam nodesep 44
skinparam ranksep 96
skinparam shadowing true
skinparam roundcorner 12
skinparam componentStyle rectangle
skinparam component {
  BackgroundColor #F4F8FC
  BorderColor #315A7D
  FontColor #17324D
}
<style>
arrow {
  LineColor: #326B8C;
}
package {
  BackGroundColor: #FAFCFE;
}
</style>
package "Platform" as PLATFORM {
  component "Gateway" as GATEWAY
  component "Safety monitor" as MONITOR
}
GATEWAY ..> MONITOR : health status
@enduml`;
    const diagram: any = parseArchitectureDsl(source);
    const profile = diagram.view.style.renderProfile;
    expect(profile).toMatchObject({ theme: "spacelab", engine: "smetana", direction: "LR", nodeSpacing: 44, rankSpacing: 96, lineType: "rounded-orthogonal", shadowing: true, roundCorner: 12, componentStyle: "rectangle", elementFill: "#F4F8FC", packageFill: "#FAFCFE", stroke: "#315A7D", text: "#17324D", line: "#326B8C" });
    expect(diagram.elements.find(element => element.kind === "component").view.style.showComponentIcon).toBe(false);
    expect(diagram.elements.find(element => element.kind === "component").view.style.hideStereotype).toBe(true);
    expect(diagram.relationships[0].route.path).toBe("rounded-orthogonal");
    const regenerated = serializeArchitectureDsl(diagram);
    expect(regenerated).toContain("!theme spacelab");
    expect(regenerated).toContain("skinparam component {");
    expect(regenerated).toContain("<style>");
    const roundTrip: any = parseArchitectureDsl(regenerated, diagram);
    expect(roundTrip.view.style.renderProfile).toMatchObject(profile);
    const svg = renderSvg(applyAutoLayout(roundTrip, "plantuml-nested"), { includeMetadata: true });
    expect(svg).toContain('fill="#F4F8FC"');
    expect(svg).toContain("drop-shadow");
  });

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

  test("regenerates state machines as clean PlantUML DSL", () => {
    const legacy = parseArchitectureDsl(`diagram state "Door controller" {
  initialState "Initial" as INITIAL
  state "Closed" as CLOSED
  state "Open" as OPEN
  finalState "Done" as DONE
  controlFlow INITIAL -> CLOSED
  transition CLOSED -> OPEN : "open command"
  controlFlow OPEN -> DONE
}`);
    const source = serializeArchitectureDsl(legacy, { includeMetadata: false });
    expect(source).toStartWith("@startuml");
    expect(source).toContain('state "Closed" as CLOSED');
    expect(source).toContain("[*] --> CLOSED");
    expect(source).toContain("CLOSED --> OPEN : open command");
    expect(source).toContain("OPEN --> [*]");
    expect(source).not.toContain("@asasbits");
    const roundTrip = parseArchitectureDsl(source, legacy);
    expect(roundTrip.type).toBe("state");
    expect(roundTrip.relationships).toHaveLength(3);
  });

  test("supports nested concurrent PlantUML state regions", () => {
    const source = `@startuml
title AI Safety - Concurrent State Machines

hide empty description

state "AI Driving System" as System {
  state "Camera" as CAMERA {
    [*] --> C_Normal
    C_Normal --> C_Degraded : image_quality < threshold
    C_Normal --> C_Failed : frame_stall
    C_Degraded --> C_Failed : repeated_invalid_frames
    C_Degraded --> C_Normal : image_recovered
    C_Failed --> C_Normal : restart_successful
  }
  --
  state "Perception" as PERCEPTION {
    [*] --> P_Normal
    P_Normal --> P_Degraded : camera_degraded
    P_Normal --> P_Failed : camera_failed
    P_Degraded --> P_Failed : confidence < minimum
    P_Degraded --> P_Normal : confidence_restored
  }
  --
  state "Planning" as PLANNING {
    [*] --> PL_Normal
    PL_Normal --> PL_Degraded : perception_degraded
    PL_Normal --> PL_Failed : perception_failed
    PL_Degraded --> PL_Failed : no_valid_path
  }
  --
  state "Control" as CONTROL {
    [*] --> CTRL_Normal
    CTRL_Normal --> CTRL_Degraded : planning_degraded
    CTRL_Normal --> CTRL_Inhibited : planning_failed
    CTRL_Degraded --> CTRL_Inhibited : unsafe_command
  }
  --
  state "Safety Supervisor" as SAFETY {
    [*] --> S_Normal
    S_Normal --> S_Degraded : component_degraded
    S_Normal --> S_Fallback : critical_fault
    S_Degraded --> S_Fallback : fault_persistent
    S_Fallback --> S_SafeState : FTTI_expiring
    S_Degraded --> S_Normal : fault_recovered
  }
}
@enduml`;
    const diagram: any = parseArchitectureDsl(source);
    const byAlias = aliases(diagram);
    const system = byAlias.get("System");
    expect(diagram.type).toBe("state");
    expect(system.properties.concurrentRegions).toHaveLength(5);
    expect(["CAMERA", "PERCEPTION", "PLANNING", "CONTROL", "SAFETY"].map(alias => byAlias.get(alias).parentId)).toEqual(Array(5).fill(system.id));
    expect(["CAMERA", "PERCEPTION", "PLANNING", "CONTROL", "SAFETY"].map(alias => byAlias.get(alias).properties.concurrentRegion)).toEqual([0, 1, 2, 3, 4]);
    expect(diagram.elements.filter(element => element.kind === "initialState")).toHaveLength(5);
    expect(diagram.elements.filter(element => element.kind === "initialState").every(element => element.view.width === 24 && element.view.height === 24)).toBe(true);
    const regionStateIds = new Set(["CAMERA", "PERCEPTION", "PLANNING", "CONTROL", "SAFETY"].map(alias => byAlias.get(alias).id));
    expect(diagram.elements.filter(element => element.kind === "initialState").every(element => regionStateIds.has(element.parentId))).toBe(true);
    expect(diagram.relationships.every(relationship => relationship.parentId)).toBe(true);
    expect(renderSvg(diagram).match(/class="state-region-separator"/g)).toHaveLength(4);

    const regenerated = serializeArchitectureDsl(diagram, { includeMetadata: false });
    expect(regenerated).toContain("hide empty description");
    expect(regenerated.match(/^\s*--\s*$/gm)).toHaveLength(4);
    expect(regenerated).not.toContain("@asasbits");
    expect(regenerated.indexOf("[*] --> C_Normal")).toBeLessThan(regenerated.indexOf("state \"Perception\" as PERCEPTION"));
    const roundTrip: any = parseArchitectureDsl(regenerated, diagram);
    expect(aliases(roundTrip).get("System").properties.concurrentRegions).toHaveLength(5);
    expect(roundTrip.relationships.map(relationship => relationship.label)).toEqual(diagram.relationships.map(relationship => relationship.label));
  });

  test("compiles PlantUML guard labels and typed Variables / Guards notes", () => {
    const source = `@startuml
title Guarded concurrent system
note top of SYSTEM
Variables / Guards
ready : boolean
confidence : real
WARN_THRESHOLD = 0.70
end note
state "System" as SYSTEM {
  state "Channel A" as A {
    [*] --> A_INIT
    A_INIT --> A_READY : initialization_complete [ready == true]
    A_INIT --> A_DEGRADED : monitor [confidence < WARN_THRESHOLD && ready == false]
  }
  --
  state "Channel B" as B {
    [*] --> B_READY
  }
}
@enduml`;
    const diagram = parseArchitectureDsl(source);
    const compiled = compileBehaviorModel(source, diagram);
    expect(compiled.diagnostics.filter(item => item.severity === "error")).toHaveLength(0);
    expect(compiled.model.variables.map(item => [item.name, item.type, item.initial])).toEqual([
      ["ready", "boolean", false], ["confidence", "number", 0], ["WARN_THRESHOLD", "number", 0.7]
    ]);
    expect(compiled.model.transitions.map(item => item.guard).filter(Boolean)).toEqual([
      "ready == true", "confidence < WARN_THRESHOLD && ready == false"
    ]);
    const regenerated = serializeArchitectureDsl(diagram, { includeMetadata: false });
    const roundTrip = compileBehaviorModel(regenerated, parseArchitectureDsl(regenerated, diagram));
    expect(roundTrip.model.variables).toHaveLength(3);
    expect(roundTrip.model.transitions.filter(item => item.guard)).toHaveLength(2);
    expect(roundTrip.diagnostics.filter(item => item.severity === "error")).toHaveLength(0);
  });

  test("rejects concurrent-state separators outside composite states", () => {
    expect(() => parseArchitectureDsl("@startuml\n--\n@enduml")).toThrow("must be inside a composite state");
    expect(() => parseArchitectureDsl('@startuml\nstate "System" as SYSTEM {\n--\nstate Ready\n}\n@enduml')).toThrow("region cannot be empty");
    expect(() => parseArchitectureDsl('@startuml\nstate "System" as SYSTEM {\nstate Ready\n--\n}\n@enduml')).toThrow("region cannot be empty");
    expect(() => parseArchitectureDsl('@startuml\nstate Ready\nstate "Duplicate" as Ready\n@enduml')).toThrow("Duplicate element alias Ready");
  });

  test("parses PlantUML state descriptions and actions", () => {
    const diagram: any = parseArchitectureDsl(`@startuml
state "Running" as RUNNING
RUNNING : entry / start motor
RUNNING : do / monitor speed
@enduml`);
    const running = aliases(diagram).get("RUNNING");
    expect(running.properties.behavior).toEqual(["entry / start motor", "do / monitor speed"]);
    const regenerated = serializeArchitectureDsl(diagram, { includeMetadata: false });
    expect(regenerated).toContain("RUNNING : entry / start motor");
    expect(regenerated).toContain("RUNNING : do / monitor speed");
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
    expect(serializeArchitectureDsl(diagram)).toStartWith("@startuml");
    diagram.elements[1].properties.constraints.push({ id: "rule-1", name: "Must exist", assertion: "exists(SELF)", severity: "error", message: "Required" });
    const candidate = structuredClone(diagram);
    candidate.sourceFormat = "plantuml-asasbits-v1";
    const converted = serializeArchitectureDsl(candidate);
    const reparsed = parseArchitectureDsl(converted, diagram);
    expect(reparsed.sourceFormat).toBe("plantuml-asasbits-v1");
    expect(reparsed.elements.find(element => element.taggedValues.alias === "RUNNING").properties.constraints[0].assertion).toBe("exists(SELF)");
  });
});
