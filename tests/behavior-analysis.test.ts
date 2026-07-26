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
    expect(state.time).toBe(16);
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

  test("evaluates after delays relative to each state entry in cyclic models", () => {
    const cyclic = `diagram state "Relative timers" {
  architectureLimits {
    scheduling deterministic-priority
    concurrency 1
  }
  initialState "Initial" as INITIAL
  state "A" as A
  state "B" as B
  finalState "Done" as DONE
  controlFlow INITIAL -> A {
    duration 10 ms
  }
  controlFlow A -> B {
    after 5 ms
    duration 2 ms
    priority 10
  }
  controlFlow B -> A {
    duration 3 ms
  }
  controlFlow A -> DONE {
    after 5 ms
    duration 1 ms
    priority 10
  }
}`;
    const diagram = parseArchitectureDsl(cyclic);
    const { model } = compileBehaviorModel(cyclic, diagram);
    const transition = (source, target) => model.transitions.find(item => item.sourceAlias === source && item.targetAlias === target)!.id;
    let state = createInitialSimulationState(model);
    state = stepSimulation(model, state, transition("INITIAL", "A"));
    expect(state.time).toBe(10);
    state = stepSimulation(model, state, transition("A", "B"));
    expect(state.time).toBe(17);
    state = stepSimulation(model, state, transition("B", "A"));
    expect(state.time).toBe(20);
    state = stepSimulation(model, state, transition("A", "DONE"));
    expect(state.time).toBe(26);
  });

  test("explores a complex timed model and reports races, deadline misses, and unreachable hazards", () => {
    const complex = `diagram state "Redundant safety controller" {
  variable command: number = 0 shared
  variable stopped: boolean = false shared
  guarantee "eventually[<= 100 ms] stopped == true"
  bounds {
    maxStates 500
    maxTransitions 2000
    maxTime 200 ms
    maxLoopVisits 20
    maxQueueDepth 20
    wallClock 2 s
  }
  architectureLimits {
    scheduling deterministic-priority
    capacity 2
    eventLatency 0 ms
    sharedResourcePolicy mutex
    concurrency 2
  }
  initialState "Boot" as BOOT
  state "Monitoring" as MONITORING
  state "Channel A stop" as CHANNEL_A
  state "Channel B stop" as CHANNEL_B
  state "Hazardous motion" as HAZARD
  finalState "Stopped" as STOPPED
  controlFlow BOOT -> MONITORING {
    duration 5 ms
  }
  interruptFlow MONITORING -> CHANNEL_A {
    after 30 ms
    effect "command = 1"
    writes command
    duration 10 ms
    deadline 35 ms
    priority 100
  }
  interruptFlow MONITORING -> CHANNEL_B {
    after 30 ms
    effect "command = 2"
    writes command
    duration 8 ms
    deadline 35 ms
    priority 100
  }
  controlFlow CHANNEL_A -> STOPPED {
    effect "stopped = true"
    writes stopped
    duration 5 ms
  }
  controlFlow CHANNEL_B -> STOPPED {
    effect "stopped = true"
    writes stopped
    duration 5 ms
  }
}`;
    const diagram = parseArchitectureDsl(complex);
    const compiled = compileBehaviorModel(complex, diagram);
    const report = analyzeBehavior(compiled.model, compiled.diagnostics);
    expect(report.coverage.exploredStates).toBeGreaterThan(4);
    expect(report.findings.some(item => item.title === "Data race")).toBe(true);
    expect(report.findings.some(item => item.title === "Event ordering race")).toBe(true);
    expect(report.findings.some(item => item.title === "Deadline missed")).toBe(true);
    expect(report.findings.some(item => item.title === "Unreachable model element" && item.message.includes("Hazardous motion"))).toBe(true);
    expect(report.findings.filter(item => item.status === "violated").every(item => !["Data race", "Event ordering race", "Deadline missed"].includes(item.title) || Boolean(item.counterexample))).toBe(true);
  });
});
