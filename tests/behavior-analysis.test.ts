import { describe, expect, test } from "bun:test";
import { parseArchitectureDsl, serializeArchitectureDsl } from "../app/architecture-dsl";
import { analyzeBehavior, compileBehaviorModel, createInitialSimulationState, simulationBranches, stepSimulation } from "../app/behavior-analysis";

const source = `diagram state "Protective stop behavior" {
  variable stopped: boolean = false shared
  event intrusion
  resource controller capacity 1
  invariant "always not state(HAZARD)"
  guarantee "eventually[<= 100 ms] stopped == true"
  bounds {
    maxStates 100
    maxTransitions 200
    maxTime 500 ms
    maxLoopVisits 10
    maxQueueDepth 10
    wallClock 1 s
  }
  architectureLimits {
    scheduling deterministic-priority
    capacity 1
    eventLatency 0 ms
    sharedResourcePolicy mutex
    concurrency 1
  }

  initialState "Initial" as INITIAL
  state "Running" as RUNNING
  state "Stopped" as STOPPED
  state "Hazard" as HAZARD
  finalState "Done" as DONE

  controlFlow INITIAL -> RUNNING {
    duration 1 ms
    priority 10
  }
  interruptFlow RUNNING -> STOPPED {
    after 10 ms
    guard "stopped == false"
    effect "stopped = true"
    writes stopped
    acquire controller
    deadline 20 ms
    duration 5 ms
    priority 10
  }
  controlFlow STOPPED -> DONE {
    duration 1 ms
    release controller
  }
}`;

describe("behavior DSL and deterministic simulation", () => {
  test("parses behavioral blocks without breaking the native UML model", () => {
    const diagram = parseArchitectureDsl(source);
    expect(diagram.type).toBe("state");
    expect(diagram.elements).toHaveLength(5);
    expect(diagram.relationships).toHaveLength(3);
    expect(serializeArchitectureDsl(diagram)).toContain("initialState");
  });

  test("compiles source spans, bounds, timing, effects, and architecture limits", () => {
    const diagram = parseArchitectureDsl(source);
    const { model, diagnostics } = compileBehaviorModel(source, diagram);
    expect(model.format).toBe("asasbits-behavior-ir");
    expect(model.bounds.maxTime).toBe(500);
    expect(model.architecture.scheduling).toBe("deterministic-priority");
    expect(model.transitions[1].deadline).toBe(20);
    expect(model.transitions[1].source.line).toBeGreaterThan(1);
    expect(diagnostics.filter(item => item.severity === "error")).toHaveLength(0);
  });

  test("steps reproducibly and applies transition effects", () => {
    const diagram = parseArchitectureDsl(source);
    const { model } = compileBehaviorModel(source, diagram);
    let state = createInitialSimulationState(model);
    expect(simulationBranches(model, state)).toHaveLength(1);
    state = stepSimulation(model, state);
    expect(state.time).toBe(1);
    state = stepSimulation(model, state);
    expect(state.time).toBe(15);
    expect(state.variables.stopped).toBe(true);
    expect(state.trace.map(item => item.message)).toEqual(["INITIAL → RUNNING", "RUNNING → STOPPED"]);
  });

  test("produces a bounded report with coverage and explicit limitations", () => {
    const diagram = parseArchitectureDsl(source);
    const compiled = compileBehaviorModel(source, diagram);
    const report = analyzeBehavior(compiled.model, compiled.diagnostics);
    expect(report.format).toBe("asasbits-behavior-analysis");
    expect(report.coverage.exploredStates).toBeGreaterThan(0);
    expect(report.findings.some(item => item.id.startsWith("unreachable-") && item.message.includes("Hazard"))).toBe(true);
    expect(report.limitations.join(" ")).toContain("within the reported bounds");
  });
});

describe("behavior preflight and race analysis", () => {
  test("pinpoints unresolved events and missing execution information", () => {
    const invalid = `diagram state "Invalid" {
  initialState "Initial" as INITIAL
  state "Run" as RUN
  controlFlow INITIAL -> RUN {
    on missing_event
  }
}`;
    const diagram = parseArchitectureDsl(invalid);
    const compiled = compileBehaviorModel(invalid, diagram);
    const unresolved = compiled.diagnostics.find(item => item.code === "BEH-EVENT-UNRESOLVED");
    expect(unresolved?.severity).toBe("error");
    expect(unresolved?.source?.line).toBeGreaterThan(1);
    expect(analyzeBehavior(compiled.model, compiled.diagnostics).completeness).toBe("invalid-model");
  });

  test("detects data and outcome-dependent event races", () => {
    const racing = `diagram activity "Race" {
  variable command: number = 0 shared
  architectureLimits {
    scheduling deterministic-priority
    concurrency 2
  }
  start "Start" as START
  activity "A" as A
  activity "B" as B
  end "End" as END
  controlFlow START -> A {
    effect "command = 1"
    writes command
    priority 1
  }
  controlFlow START -> B {
    effect "command = 2"
    writes command
    priority 1
  }
  controlFlow A -> END {
    duration 1 ms
  }
  controlFlow B -> END {
    duration 1 ms
  }
}`;
    const diagram = parseArchitectureDsl(racing);
    const compiled = compileBehaviorModel(racing, diagram);
    const report = analyzeBehavior(compiled.model, compiled.diagnostics);
    expect(report.findings.some(item => item.title === "Data race")).toBe(true);
    expect(report.findings.some(item => item.title === "Event ordering race")).toBe(true);
  });
});
