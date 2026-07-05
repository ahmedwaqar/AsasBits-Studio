# Native Architecture Verification Workshop

This course teaches engineers to express architecture expectations as executable component constraints, detect deliberate violations, interpret semantic findings, and export reviewable verification reports from AsasBits Studio.

Allow 2 to 3 hours for the full course, or 60 minutes for Sections 1–7 only. Work in a disposable project so each exercise can intentionally break the model.

## Course map

| Part | Focus | Practical outcome |
| --- | --- | --- |
| 1–2 | Model and first constraint | Create a component-owned rule without creating a shape |
| 3–6 | Topology, paths, counts, and errors | Cause, explain, and repair several rule violations |
| 7 | Safety traceability | Verify requirements, hazards, FMEA, FMEDA, and fault-tree references |
| 8 | Behavioral graph semantics | Diagnose unreachable activity/state nodes and dead ends |
| 9–10 | Rule quality and reporting | Build maintainable rules and review exported results |
| 11 | Capstone | Design and verify a small safety architecture independently |

## Learning objectives

After completing the workshop, you should be able to:

1. Distinguish live UML syntax validation, semantic verification, and an executable constraint assertion.
2. Add a constraint from the Architecture inspector without editing DSL manually.
3. Write topology, path, count, and traceability rules.
4. Interpret pass, warning, fail, and error outcomes.
5. Introduce a controlled violation, diagnose it, and repair the architecture.
6. Export JSON and printable HTML reports while understanding their evidence limitations.
7. Choose an appropriate severity and write a useful failure message.
8. Avoid weak, redundant, over-broad, or implementation-dependent rules.
9. Review another engineer's constraint set using an evidence-based rubric.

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

Select the `SCANNER` component on the canvas or outline, then select **Add constraint** in its inspector. Enter:

| Field | Value |
| --- | --- |
| Name | `Protective stop path exists` |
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

## 9. Design high-quality constraints

### 9.1 Start with an engineering invariant

Write the expectation in plain language before writing syntax:

> The safety scanner shall have a directed path to the mechanical brake through the protective-stop architecture.

Then identify:

| Question | Workshop answer |
| --- | --- |
| Governed component | `SCANNER` |
| Required relationship | A directed path to `BRAKE` |
| Relevant relationship kind | Any kind for the broad path rule; `interfaceConnector` for the direct scanner interface |
| Failure significance | Error because loss of the path defeats the intended safety function |
| Reviewer guidance | Explain the missing path and expected destination |

Only then encode `reachable(SELF, BRAKE)`. This keeps the rule tied to engineering intent instead of incidental diagram layout.

### 9.2 Function cookbook

Use these patterns as starting points. Replace aliases and kinds with values from the current model.

| Intent | Example | Deliberate violation |
| --- | --- | --- |
| Required element remains present | `exists(PLC)` | Rename or remove `PLC` without updating the rule |
| Governed element remains a component | `kind(SELF, "component")` | Change its UML kind to `node` |
| Required stereotype remains applied | `stereotype(SELF, "safety")` | Remove or change the stereotype |
| Required direct outgoing link | `connected(SELF, DRIVE)` | Delete or reverse the relationship |
| Required relationship semantics | `connected(SELF, PLC, "interfaceConnector")` | Replace the interface with a dependency |
| End-to-end path | `reachable(SELF, BRAKE)` | Break any relationship in the path |
| Path restricted to one edge kind | `reachable(SELF, BRAKE, "dependency")` | Insert an interface connector into the dependency-only path |
| Minimum component population | `elementCount("component") >= 4` | Remove one component |
| Limit interface count | `connectionCount("interfaceConnector") <= 2` | Add a third interface connector |
| Prohibit a reverse command | `not connected(PLC, SCANNER)` | Add a PLC-to-scanner relationship |
| Require allocated analysis | `hasTrace(SELF, "fmea")` | Remove or reallocate the component's FMEA rows |
| Require broad coverage | `allTraced("component", "requirement")` | Leave one component without a requirement |
| Prevent executable dead ends in a state/activity model | `noDeadEnds()` | Remove an outgoing flow from a non-terminal activity/state |

`connected` and `reachable` are directional. `connected(A, B)` does not imply `connected(B, A)`. Use the optional relationship kind only when that notation carries a real engineering requirement.

### 9.3 Boolean composition

Prefer small rules with one clear failure message. Combine expressions only when they represent one inseparable invariant:

```text
exists(BRAKE) and reachable(SELF, BRAKE)
```

Parentheses make precedence explicit:

```text
kind(SELF, "component") and (connected(SELF, DRIVE) or connected(SELF, PLC))
```

Negation is useful for prohibited structures:

```text
not connected(DRIVE, SCANNER)
```

Avoid one giant expression covering unrelated concerns. Separate rules produce clearer findings, severities, owners, and repair guidance.

### 9.4 Severity policy

| Severity | Use when false means | Example |
| --- | --- | --- |
| `error` | The architecture violates a required safety, functional, or interface invariant | Required protective-stop path is missing |
| `warning` | The architecture needs review but may have a justified alternative | Expected redundancy count is lower than the project guideline |
| `info` | The rule records a convention or review prompt | Preferred traceability record is absent during early design |

Severity does not certify risk. Set it from the project's review and acceptance policy, and explain why the limitation matters in the failure message.

### 9.5 Failure-message quality

Weak message:

```text
Rule failed.
```

Useful message:

```text
SCANNER must have a directed path to BRAKE; restore the DRIVE-to-BRAKE demand or document an approved alternative stopping path.
```

A useful message identifies the governed component, violated expectation, likely repair, and any acceptable review alternative.

### 9.6 Common mistakes

| Symptom | Likely cause | Correction |
| --- | --- | --- |
| `error` with an unknown alias | Rule refers to an alias that is absent from the model | Use the stable alias shown in the outline, or use `SELF` for the governed component |
| Rule fails after reversing an arrow | Connections and paths are directional | Restore the intended direction or correct the rule's source and target |
| Direct-link rule fails although a path exists | `connected` checks one relationship only | Use `reachable` when intermediate components are allowed |
| Path-kind rule fails unexpectedly | One edge in the path has another relationship kind | Remove the kind filter or correct the inconsistent edge semantics |
| `allTraced` fails | At least one matching element has no selected record type | Add the record or narrow the rule to the intended model scope |
| Constraint disappears after replacing all source | The new component block omitted its nested constraints | Preserve the constraint blocks when replacing DSL source |
| Report clears after editing | Verification results are deliberately transient | Run verification again on the new revision |

## 10. Export and review

After a verification run:

1. Export JSON and confirm it contains format version, workspace, diagram revision, timestamp, summary, and individual results.
2. Export HTML and print or save it as a review attachment.
3. Change the model and confirm the on-screen report clears because it is stale.
4. Run verification again before relying on a new report.

Do not treat exported reports as approved evidence without configuration identification, independent review, applicable acceptance criteria, and the organization’s evidence-control process.

### Reviewer checklist

- Does each constraint belong to the component whose limitation it expresses?
- Does `SELF` make the governed subject unambiguous?
- Is the rule based on semantic architecture—not canvas position, naming style, or visual proximity?
- Are direction and relationship-kind assumptions intentional?
- Does each error or warning have an actionable message?
- Are architecture-wide count/coverage rules attached to a meaningful system-boundary component?
- Are traceability rules appropriate for the project's current lifecycle phase?
- Were all failures either repaired or formally justified outside this transient report?

## 11. Capstone: guarded transfer cell

### Scenario

A transfer cell has a guard-door interlock, safety PLC, motor controller, contactor, and conveyor motor. Opening the door must lead to removal of motor power. The safety PLC needs a safety requirement and FMEA coverage. A reverse command from the motor controller to the guard interlock is prohibited.

### Starter model

```text
diagram component "Guarded transfer cell" {
  subsystem "Transfer-cell safety architecture" as SYSTEM
  component "Guard-door interlock" as GUARD
  component "Safety PLC" as SPLC
  component "Motor controller" as DRIVE
  component "Safety contactor" as CONTACTOR
  component "Conveyor motor" as MOTOR

  interface GUARD -> SPLC : "guard state"
  dependency SPLC -> DRIVE : "safe-stop command"
  dependency DRIVE -> CONTACTOR : "power removal demand"
  dependency CONTACTOR -> MOTOR : "motor power"
}
```

### Tasks

1. Attach a rule to `GUARD` requiring a path to `MOTOR`.
2. Require the direct `GUARD`-to-`SPLC` relationship to remain an `interfaceConnector`.
3. Attach a rule to `SPLC` requiring both requirement and FMEA traceability.
4. Prohibit a direct `DRIVE`-to-`GUARD` relationship.
5. Attach a model-size rule to `SYSTEM` requiring at least five `component` elements.
6. Verify the clean model and export both reports.
7. Introduce these violations one at a time and record the outcome:
   - Reverse `CONTACTOR -> MOTOR`.
   - Change `interface GUARD -> SPLC` to a dependency.
   - Remove the SPLC requirement allocation.
   - Add `DRIVE ..> GUARD : "unauthorized reset"`.
8. Repair every violation and produce a final report with no failed/error-severity assertions.

### Reference rules

Attach these through each component's inspector; the snippets show the semantic content expected inside the corresponding component block.

```text
constraint "Guard reaches motor power" {
  assert "reachable(SELF, MOTOR)"
  message "GUARD must have a directed path to MOTOR power removal."
}

constraint "Guard uses safety interface" {
  assert "connected(SELF, SPLC, \"interfaceConnector\")"
  message "GUARD must report through a direct safety interface to SPLC."
}

constraint "Safety PLC analysis coverage" {
  assert "hasTrace(SELF, \"requirement\") and hasTrace(SELF, \"fmea\")"
  message "SPLC requires an allocated safety requirement and at least one FMEA row."
}

constraint "No reverse guard command" {
  assert "not connected(SELF, GUARD)"
  severity "warning"
  message "DRIVE must not command the guard interlock directly."
}

constraint "Complete component set" {
  assert "elementCount(\"component\") >= 5"
  severity "warning"
  message "The transfer-cell boundary expects five component elements."
}
```

The first two rules belong to `GUARD`, the coverage rule to `SPLC`, the prohibition to `DRIVE`, and the count rule to `SYSTEM`.

### Expected violation matrix

| Introduced change | Expected finding |
| --- | --- |
| Reverse contactor-to-motor edge | Guard-to-motor reachability fails |
| Replace guard interface with dependency | Direct interface-kind rule fails |
| Remove SPLC requirement | Analysis-coverage rule fails |
| Add drive-to-guard edge | Prohibition produces a warning |
| Remove one component | System-boundary count rule warns |

## Assessment rubric

Score each category from 0 to 3.

| Category | 0 | 1 | 2 | 3 |
| --- | --- | --- | --- | --- |
| Component ownership | Rules are detached or on unrelated components | Some ownership is arbitrary | Most rules govern the correct component | Every rule has a clear, justified owner |
| Expression correctness | Rules do not evaluate | Several aliases/functions are wrong | Rules evaluate with minor weaknesses | Rules precisely encode the stated invariants |
| Violation testing | No negative tests | One violation attempted | Most rules are deliberately violated | Every rule has a controlled violation and repair |
| Severity/message quality | Defaults with vague messages | Mixed quality | Mostly appropriate and actionable | Severity rationale and repair guidance are consistently strong |
| Traceability | Not attempted | One trace check without lifecycle rationale | Useful trace checks implemented | Coverage is complete, scoped, and lifecycle-appropriate |
| Review/reporting | No report review | Report exported only | Results interpreted and repaired | Revision, limitations, findings, and evidence boundary are clearly reviewed |

Suggested interpretation: `15–18` ready to author rules with peer review; `10–14` needs targeted practice; below `10` repeat the violation and debugging exercises.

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
- [ ] I completed the capstone and explained every severity choice.
- [ ] I can identify when a desired property requires analysis beyond this verifier.
