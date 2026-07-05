# Native Architecture Verification Workshop

This workshop teaches engineers to express architecture expectations as executable constraints, detect deliberate violations, interpret semantic findings, and export reviewable verification reports from AsasBits Studio.

Allow 60 to 90 minutes. Work in a disposable project so each exercise can intentionally break the model.

## Learning objectives

After completing the workshop, you should be able to:

1. Distinguish live UML syntax validation, semantic verification, and an executable constraint assertion.
2. Add a constraint from the Architecture inspector without editing DSL manually.
3. Write topology, path, count, and traceability rules.
4. Interpret pass, warning, fail, and error outcomes.
5. Introduce a controlled violation, diagnose it, and repair the architecture.
6. Export JSON and printable HTML reports while understanding their evidence limitations.

## Important boundary

The verifier evaluates the current native model graph and selected project traceability records. It does not execute software, prove timing behavior, explore every runtime state, establish independence, or perform temporal model checking. A passing report is a review input—not certification evidence by itself.

## 1. Prepare the baseline architecture

Create a blank project and open **Architecture**. Paste this model into **Architecture source**; it applies automatically after a short pause:

```text
diagram component "Warehouse AMR protective stop" {
  subsystem "Protective-stop architecture" as SYSTEM
  component "Safety scanner" as SCANNER
  component "Safety PLC" as PLC
  component "Drive controller" as DRIVE
  component "Mechanical brake" as BRAKE

  interface SCANNER -> PLC : "protective-field state"
  dependency PLC -> DRIVE : "safe-torque-off command"
  dependency DRIVE -> BRAKE : "brake demand"
}
```

Expected result: one system boundary, four components, and three directed relationships appear. Select different layout modes and confirm that each selection immediately rearranges the same semantic model.

## 2. Add the first rule from the inspector

Select the `SCANNER` component on the canvas or outline, then select **Add constraint to component** in its inspector. Enter:

| Field | Value |
| --- | --- |
| Name | `Protective stop path exists` |
| Alias | `STOP_PATH` |
| Assertion | `reachable(SELF, BRAKE)` |
| Failure severity | `error` |
| Failure message | `The scanner must have a directed protective-stop path to the brake.` |

The source now contains the constraint inside the governed component block; no additional canvas shape appears:

```text
component "Safety scanner" as SCANNER {
  constraint "Protective stop path exists" {
    assert "reachable(SELF, BRAKE)"
    message "The scanner must have a directed protective-stop path to the brake."
  }
}
```

Select **Verify architecture** in the Native model verification card.

Expected result: `Protective stop path exists` passes.

## 3. Verify a specific interface

Select `SCANNER` and add another constraint. Its component block will contain:

```text
constraint "Scanner uses a safety interface" {
  assert "connected(SELF, PLC, \"interfaceConnector\")"
  severity "error"
  message "SCANNER must connect directly to PLC through an interface connector."
}
```

Verify again. This rule should pass because `interface SCANNER -> PLC` creates a directed `interfaceConnector`.

Now change that relationship in source to:

```text
SCANNER ..> PLC : "protective-field state"
```

Wait for automatic application and verify again.

Expected violation: the rule fails because a dependency is not an interface connector. The relationship still exists, but its semantics no longer satisfy the constraint.

Repair the relationship by restoring `interface SCANNER -> PLC`, then verify that the failure clears.

## 4. Break and repair path reachability

Delete or reverse the drive-to-brake relationship:

```text
BRAKE ..> DRIVE : "incorrect reversed demand"
```

Run verification.

Expected violation: `reachable(SELF, BRAKE)` fails for the governed `SCANNER` component. Select the failed result and use its reference chips to inspect the constraint and related model elements.

Restore the correct direction:

```text
DRIVE ..> BRAKE : "brake demand"
```

Verify that the path assertion passes again.

## 5. Apply count and Boolean rules

Attach the count rule to the `SYSTEM` boundary component: the constraint belongs to that model element while its rule evaluates a property of the overall architecture. Attach the combined rule to `PLC`; `SELF` then resolves to `PLC`. Attach the negative rule to `PLC` as well:

```text
constraint "Architecture has multiple protective components" {
  assert "elementCount(\"component\") >= 4"
  severity "warning"
  message "The protective-stop example expects at least four components."
}

constraint "PLC exists and brake is reachable" {
  assert "exists(SELF) and (kind(SELF, \"component\") and reachable(SELF, BRAKE))"
  severity "error"
  message "PLC must remain a component with a path to BRAKE."
}

constraint "No reverse scanner command" {
  assert "not connected(PLC, SCANNER)"
  severity "warning"
  message "The baseline does not permit a PLC-to-scanner command relationship."
}
```

Expected result: all three rules pass.

Violation exercise: add `PLC ..> SCANNER : "configuration command"`. The negative rule should report a warning. Decide whether the architecture is wrong or the rule is too strict; verification findings should trigger engineering judgment, not automatic design decisions.

## 6. Detect authoring errors

Attach this deliberately malformed rule to any component:

```text
constraint "Bad alias demonstration" {
  assert "connected(UNKNOWN_SENSOR, PLC)"
  message "This message is not reached because the rule cannot be evaluated."
}
```

Expected result: `error`, not `fail`. The expression is syntactically valid, but `UNKNOWN_SENSOR` is not a model alias.

Compare the meanings:

| Outcome | Meaning |
| --- | --- |
| Pass | The current model satisfies the rule. |
| Warning | A warning/info-severity rule is false, or semantic review found a non-blocking concern. |
| Fail | An error-severity rule evaluated successfully and is false. |
| Error | The rule could not be evaluated or the model contains a severe semantic defect. |

Repair the alias or delete the demonstration constraint before continuing.

## 7. Verify safety traceability

Create a Safety requirement allocated to `PLC`. Then add:

```text
constraint "PLC has a requirement" {
  assert "hasTrace(SELF, \"requirement\")"
  message "PLC needs at least one allocated safety requirement."
}
```

Expected result: pass.

Change the requirement allocation to another component and verify again.

Expected violation: fail. Restore the `PLC` allocation to repair it.

Supported trace types are `requirement`, `hazard`, `fmea`, `fmeda`, and `faultTree`. Hazard traceability is derived when a component-linked requirement or FMEA row references a hazard.

For a broader coverage rule, try:

```text
allTraced("component", "requirement")
```

This intentionally fails until every component has at least one allocated requirement. That can be useful as a completeness gate, but only if the project genuinely requires component-level allocation everywhere.

## 8. Review state/activity semantics

Replace the disposable architecture with this activity diagram:

```text
diagram activity "Protective stop flow" {
  start "Demand received" as START
  activity "Validate scanner state" as VALIDATE
  activity "Command safe stop" as STOP
  activity "Unreachable diagnostic" as ORPHAN
  end "Stopped" as END

  controlFlow START -> VALIDATE
  controlFlow VALIDATE -> STOP
}
```

Run verification.

Expected semantic findings:

- `Unreachable diagnostic` cannot be reached from the start node.
- `Command safe stop` is an unexpected dead end because it has no outgoing flow to `END`.

Repair both issues:

```text
controlFlow STOP -> END
controlFlow VALIDATE -> ORPHAN
controlFlow ORPHAN -> STOP
```

Verify again and confirm the reachability/dead-end findings are gone.

## 9. Export and review

After a verification run:

1. Export JSON and confirm it contains format version, workspace, diagram revision, timestamp, summary, and individual results.
2. Export HTML and print or save it as a review attachment.
3. Change the model and confirm the on-screen report clears because it is stale.
4. Run verification again before relying on a new report.

Do not treat exported reports as approved evidence without configuration identification, independent review, applicable acceptance criteria, and the organization’s evidence-control process.

## Completion checklist

- [ ] I can create a constraint from the inspector.
- [ ] I can explain aliases, function calls, Boolean operators, and comparisons.
- [ ] I observed a passing topology rule.
- [ ] I deliberately caused and repaired a relationship-kind violation.
- [ ] I deliberately caused and repaired a reachability violation.
- [ ] I distinguished a failed assertion from an evaluation error.
- [ ] I tested requirement traceability.
- [ ] I interpreted unreachable-node and dead-end semantic findings.
- [ ] I exported and reviewed both report formats.
