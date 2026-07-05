import { describe, expect, test } from "bun:test";
import { parseArchitectureDsl, serializeArchitectureDsl } from "../app/architecture-dsl";
import { evaluateArchitectureAssertion, verifyArchitecture } from "../app/architecture-verifier";

function componentDiagram() {
  return parseArchitectureDsl(`diagram component "Safety architecture" {
  component "Scanner" as SCANNER {
    constraint "Independent stop path" {
      assert "reachable(SELF, ROBOT) and connected(SELF, PLC, \\"interfaceConnector\\")"
      severity "error"
      message "Protective stop path is incomplete."
    }
  }
  component "Safety PLC" as PLC
  component "Robot" as ROBOT
  interface SCANNER -> PLC : "protective field"
  dependency PLC -> ROBOT : "safe stop"
}`);
}

describe("architecture assertion evaluator", () => {
  test("evaluates topology, kinds, counts, and boolean composition", () => {
    const diagram = componentDiagram();
    expect(evaluateArchitectureAssertion('exists(SCANNER) and kind(PLC, "component")', diagram).value).toBe(true);
    expect(evaluateArchitectureAssertion('connected(SCANNER, PLC, "interfaceConnector")', diagram).value).toBe(true);
    expect(evaluateArchitectureAssertion('reachable(SCANNER, ROBOT) and elementCount("component") == 3', diagram).value).toBe(true);
    expect(evaluateArchitectureAssertion('not connected(ROBOT, PLC) and connectionCount() >= 2', diagram).value).toBe(true);
    expect(evaluateArchitectureAssertion('connected(SELF, PLC)', diagram, {}, { targetAlias: "SCANNER" }).value).toBe(true);
  });

  test("evaluates core safety traceability", () => {
    const diagram = componentDiagram();
    const workspace = {
      requirements: [{ component: "PLC", hazard: "H-1" }, { component: "ROBOT", hazard: "H-2" }],
      fmea: [{ component: "SCANNER", hazard: "H-1" }],
      fmeda: { rows: [{ component: "PLC" }] },
      faultTree: { dsl: "basic SENSOR_FAIL {\n component: SCANNER\n}" }
    };
    expect(evaluateArchitectureAssertion('hasTrace(PLC, "requirement") and hasTrace(PLC, "fmeda")', diagram, workspace).value).toBe(true);
    expect(evaluateArchitectureAssertion('hasTrace(SCANNER, "faultTree") and hasTrace(SCANNER, "hazard")', diagram, workspace).value).toBe(true);
    expect(evaluateArchitectureAssertion('allTraced("component", "hazard")', diagram, workspace).value).toBe(true);
  });

  test("rejects unknown functions and aliases", () => {
    const diagram = componentDiagram();
    expect(() => evaluateArchitectureAssertion("connected(MISSING, PLC)", diagram)).toThrow("Unknown architecture alias");
    expect(() => evaluateArchitectureAssertion("executeJavaScript()", diagram)).toThrow("Unknown assertion function");
  });
});

describe("architecture verification", () => {
  test("round-trips executable constraint properties", () => {
    const first = componentDiagram();
    const source = serializeArchitectureDsl(first);
    const second = parseArchitectureDsl(source, first);
    const constraint = second.elements.find(element => element.taggedValues.alias === "SCANNER").properties.constraints[0];
    expect(constraint.assertion).toContain("reachable(SELF, ROBOT)");
    expect(constraint.message).toBe("Protective stop path is incomplete.");
    expect(constraint.severity).toBe("error");
  });

  test("reports passing, failing, skipped, and malformed constraints", () => {
    const diagram = componentDiagram();
    const robot = diagram.elements.find(element => element.taggedValues.alias === "ROBOT");
    robot.properties.constraints = [
      { id: "fail", name: "Failure", assertion: "connected(SELF, SCANNER)", severity: "warning", message: "Reverse path is absent." },
      { id: "fail-hard", name: "Required path", assertion: "connected(SELF, SCANNER)", severity: "error", message: "Required path is absent." },
      { id: "bad", name: "Malformed", assertion: "unknown()", severity: "error", message: "" },
      { id: "note", name: "Visual only", assertion: "", severity: "error", message: "" }
    ];
    const report = verifyArchitecture(diagram);
    expect(report.summary.pass).toBe(2);
    expect(report.summary.warning).toBe(1);
    expect(report.summary.fail).toBe(1);
    expect(report.summary.error).toBe(1);
    expect(report.format).toBe("asasbits-architecture-verification");
  });

  test("finds unreachable nodes and dead ends in activity diagrams", () => {
    const diagram = parseArchitectureDsl(`diagram activity "Flow" {
  start "Start" as START
  activity "Run" as RUN
  activity "Orphan" as ORPHAN
  end "Done" as DONE
  controlFlow START -> RUN
}`);
    const report = verifyArchitecture(diagram);
    expect(report.results.some(result => result.title === "Unreachable model element" && result.message.includes("Orphan"))).toBe(true);
    expect(report.results.some(result => result.title === "Unexpected dead end" && result.message.includes("Run"))).toBe(true);
  });
});
