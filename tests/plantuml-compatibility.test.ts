import { describe, expect, test } from "bun:test";
import { parseArchitectureDsl, serializeArchitectureDsl } from "../app/architecture-dsl";
import { compileBehaviorModel, createInitialSimulationState, stepSimulation } from "../app/behavior-analysis";
import { applyAutoLayout, renderSvg } from "../app/uml-core.js";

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
