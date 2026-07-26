# PlantUML and AsasBits extension guide

The Architecture editor accepts familiar PlantUML syntax and adds explicit AsasBits blocks for simulation and safety-analysis information that PlantUML does not define. The app handles shape position, size, routing, and layout separately.

Use the DSL to describe **what the architecture means**. Use the canvas and inspector to decide **how the diagram is arranged**.

## Quick start

```plantuml
@startuml
title Collaborative robot cell
component "Safety PLC" as PLC
component "Robot controller" as CTRL
component "Area scanner" as SCAN

SCAN --> PLC : Protective-field status
PLC ..> CTRL : Safe-stop command
@enduml
```

1. Open **Architecture**.
2. Enter or paste DSL into **Architecture source**.
3. Wait briefly while valid source applies automatically. Invalid source remains as an editable draft and leaves the last valid canvas unchanged.
4. Choose a layout mode to rearrange the diagram immediately if the initial arrangement needs improvement.
5. Drag shapes with the mouse or edit X, Y, width, and height in the inspector.

Manual layout does not add coordinates or sizes to the DSL. Geometry is stored as editor view state and remains associated with each stable alias.

## PlantUML document

Wrap the model in one diagram block:

```plantuml
@startuml
title Warehouse AMR
component "Fleet manager" as FLEET
@enduml
```

Use `@startuml` and `@enduml` as the document boundary and `title` for the diagram name. Blank lines are allowed. Comments begin with `'`. Existing projects using `diagram "Name" { ... }` remain supported as legacy AsasBits sources and are not rewritten merely by opening them.

```text
' Reviewed with the controls team
```

New projects and PlantUML sources serialize using the PlantUML document form. AsasBits-specific `simulation` and `behavior` blocks are described below.

## Entities

The standard declaration follows PlantUML's familiar name-and-alias form:

```text
<kind> "<display name>" as <ALIAS>
```

Examples:

```text
component "Safety PLC" as PLC
node "Vehicle computer" as COMPUTER
actor "Maintenance technician" as TECH
useCase "Recover from safe stop" as RECOVER
state "Protective stop" as SAFE_STOP
```

Aliases identify entities in relationships and downstream safety analyses.

- Start an alias with a letter.
- Use letters, numbers, `_`, and `-`.
- Keep aliases short and stable, such as `PLC`, `SCAN`, or `BRAKE_CTRL`.
- Aliases are case-insensitively unique within the diagram.
- Rename display text freely; avoid changing an alias unless the entity's identity really changed.

Supported entity kinds are:

| Family | Kinds |
| --- | --- |
| Structural | `class`, `abstractClass`, `enumeration`, `dataType`, `object`, `package`, `component`, `subsystem`, `port`, `node`, `artifact` |
| Real-time software | `process`, `thread`, `task`, `executable` |
| Use case | `actor`, `useCase`, `boundary`, `control`, `entity` |
| Sequence | `lifeline`, `activation`, `frame`, `message` |
| Activity | `start`, `activity`, `activityObject`, `decision`, `merge`, `forkJoin`, `swimlane`, `interruptibleRegion`, `signalSend`, `signalReceive`, `guard`, `activityFrame`, `end` |
| State | `initialState`, `state`, `finalState` |
| Annotation | `note` |

`node` renders as a UML deployment node. Interfaces are native relationships, not intermediary entity shapes.

### Real-time software semantics

The real-time software entities are deliberately profile-qualified rather than presented as core UML metaclasses. This avoids giving an ordinary UML class or activity a stronger runtime meaning than it actually has.

| DSL entity | Semantic basis | Meaning | Native notation |
| --- | --- | --- | --- |
| `process` | SAE AADL | A protected virtual address space that contains threads and data | Active-class rectangle with `AADL` and `process` markings |
| `thread` | SAE AADL | A schedulable unit with a sequential flow of control | Active-class rectangle with `AADL` and `thread` markings |
| `task` | AUTOSAR Classic Platform | An operating-system scheduling container in whose context runnable entities execute | Active-class rectangle with `AUTOSAR` and `task` markings |
| `executable` | UML Deployment | A deployable artifact representing executable software or a binary image | UML artifact with `executable` marking and folded corner |

Use `activity` for functional behavior, `thread` for a schedulable runtime unit, and `task` only when modelling the AUTOSAR OS mapping. A task is not a synonym for a UML activity. Use `artifact` for any deployable file and `executable` only when that artifact is runnable software.

The notation follows the UML extension mechanism: active-class side bars communicate autonomous execution, while visible AADL and AUTOSAR profile labels preserve the industry-specific semantics. See the dedicated [UML and real-time notation standards reference](UML-STANDARDS-REFERENCE.md) for the compliance boundary, traceability matrix, normative documents, and reviewer-ready rationale.

```text
diagram "Brake control runtime" {
  process "Brake application" as BRAKE_PROCESS
  thread "Wheel-speed acquisition" as SPEED_THREAD
  task "10 ms control task" as CONTROL_TASK
  executable "brake-control.elf" as BRAKE_ELF

  BRAKE_PROCESS *-- SPEED_THREAD : "contains"
  SPEED_THREAD ..> CONTROL_TASK : "mapped to"
  CONTROL_TASK ..> BRAKE_ELF : "implemented by"
}
```

## Entity details

Use a block only when an entity needs additional UML meaning:

```text
class "SafetyCommand" as COMMAND {
  <<safety data>>
  + functionId: String
  + demandedState: SafeState
  + validate(): Result
  doc "Command exchanged across the safety boundary"
}
```

Inside an entity block:

- `<<text>>` defines a stereotype.
- A member containing `(` is rendered as an operation.
- Other member lines are rendered as attributes or enumeration literals.
- `doc "text"` records inspector documentation.
- `body "text"` defines visible body text for notes and text-oriented entities.

The explicit forms `stereotype "..."`, `attribute "..."`, `operation "..."`, and `documentation "..."` are also accepted for compatibility.

Example enumeration:

```text
enumeration "SafeState" as SAFE_STATE {
  STOPPED
  TORQUE_OFF
  CONTROLLED_STOP
}
```

## Relationships

Connect aliases with simple arrows:

```text
SOURCE ..> TARGET : "Label"
```

The label is optional. These arrow forms map to native UML connectors:

| Syntax | Relationship |
| --- | --- |
| `A -- B` | Association |
| `A -> B` or `A ..> B` | Dependency |
| `A --|> B` | Generalization |
| `A ..|> B` | Realization |
| `A o-- B` | Aggregation |
| `A *-- B` | Composition |

Examples:

```text
OPERATOR -- HMI : "Operates"
CTRL ..> DRIVE : "Motion command"
SAFETY_CTRL ..|> SAFETY_FUNCTION : "Implements"
WHEEL *-- BRAKE : "Contains"
```

For connector types without a distinct arrow token, prefix the relationship kind:

```text
interface SCAN -> PLC : "Protective-field status"
delegation PORT_A -> CONTROLLER : "Delegates input"
include TRANSPORT -> PROTECT : "Includes protection"
extend RECOVER -> PROTECT : "Recovery after stop"
controlFlow VALIDATE -> DECISION : "Checked"
interruptFlow RUNNING -> SAFE_STOP : "Protective-stop demand"
```

`interface` renders native ball-and-socket notation directly on the connector.

## Automatic and manual layout

The DSL has no position or size syntax. The Architecture editor owns presentation:

- New entities are positioned automatically using the selected layout mode.
- Existing aliases retain their current geometry when source is reapplied.
- Selecting a **layout mode** immediately arranges the complete diagram using that algorithm.
- Mouse dragging adjusts a shape interactively.
- Inspector fields provide exact X, Y, width, and height values.
- Connector endpoints can be dragged and reconnected directly on the canvas.
- **Fit** calculates a zoom level that places the complete diagram inside the current canvas.
- **Detach** opens a larger, resizable read-only viewer; it can also enter the browser's full-screen mode.
- Drag the vertical workbench splitters to resize the palette, canvas, and inspector. Pane widths are retained for later sessions.
- Drag the lower edge of the UML workbench or the lower-right edge of the detached viewer to increase the available diagram area.
- None of these presentation changes add geometry to source.

This separation keeps architecture text concise while allowing a carefully reviewed visual layout. If source adds one new entity, existing manually positioned entities remain fixed and the new entity receives an automatic position.

## Executable behavior and bounded analysis

State-machine, activity, and sequence diagrams become executable when their runtime semantics are declared. Existing diagrams remain valid visual UML models, but the integrated Architecture simulator reports missing information before allowing execution.

Keep the diagram itself in familiar PlantUML and add only the information PlantUML does not define:

```plantuml
@startuml
title Protective stop
state "Running" as RUNNING
state "Stopped" as STOPPED
[*] --> RUNNING
RUNNING --> STOPPED : intrusion
STOPPED --> [*]

simulation {
  variable stopped: boolean = false shared
  event intrusion
  resource controller capacity 1
  guarantee "eventually[<= 100 ms] stopped == true"
  architecture {
    scheduling deterministic-priority
    capacity 1
    eventLatency 0 ms
    sharedResourcePolicy mutex
    concurrency 1
  }
}

behavior "protective-stop" for RUNNING --> STOPPED {
  on intrusion
  guard "stopped == false"
  effect "stopped = true"
  reads stopped
  writes stopped
  acquire controller
  deadline 100 ms
  duration 20 ms
  priority 100
}
@enduml
```

The legacy form below remains supported for existing projects and migration testing:

```text
diagram state "Protective stop" {
  variable stopped: boolean = false shared
  event intrusion
  resource controller capacity 1

  guarantee "eventually[<= 100 ms] stopped == true"
  invariant "always not state(HAZARD)"

  bounds {
    maxStates 5000
    maxTransitions 20000
    maxTime 60 s
    maxLoopVisits 100
    maxQueueDepth 100
    wallClock 5 s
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
  finalState "Complete" as COMPLETE

  controlFlow INITIAL -> RUNNING {
    duration 1 ms
    priority 10
  }
  interruptFlow RUNNING -> STOPPED {
    on intrusion
    guard "stopped == false"
    effect "stopped = true"
    reads stopped
    writes stopped
    acquire controller
    deadline 100 ms
    duration 20 ms
    priority 100
  }
  controlFlow STOPPED -> COMPLETE {
    release controller
  }
}
```

Diagram-level declarations:

- `variable NAME: boolean|number|string = VALUE [shared]` declares mutable state.
- `constant` uses the same typed syntax for immutable model input; `clock NAME` declares a logical-time value.
- `event NAME [: PAYLOAD_TYPE]` declares an event used across state, activity, and sequence diagrams.
- `resource NAME capacity N` declares synchronization capacity.
- `assumption`, `guarantee`, and `invariant` declare monitored properties.
- `bounds` limits state count, transitions, logical time, loop visits, queue depth, and analysis wall-clock time.
- `architectureLimits` declares scheduling, capacity, event latency, shared-resource policy, and concurrency.

Executable flow blocks accept `on`, `after`, `guard`, `effect`, `deadline`, `priority`, `duration`, `reads`, `writes`, `acquire`, `release`, and `emit`. Sequence messages additionally accept `expected true` and `forbidden true`.

Temporal monitors support `always EXPR`, `eventually[<= DURATION] EXPR`, `LEFT until RIGHT`, and `after EVENT eventually[<= DURATION] EXPR`. Expressions can reference typed variables plus `state(ALIAS)` and `event(NAME)`.

Logical time uses `ms`, `s`, or `min`. Events at the same timestamp are ordered by priority and then stable model ID for manual simulation. Equal-priority alternatives are explored as separate branches during bounded analysis. Results marked **complete within bounds** are not unrestricted mathematical proofs; an **inconclusive** result means an exploration limit or cancellation prevented completeness.

Preflight diagnostics identify missing initial nodes, unresolved events and variables, ambiguous writers, guard overlap or gaps, missing timing, and missing architecture semantics. Each finding records its source line and associated model element. Analysis reports include the model hash and revision, seed, bounds, scheduling policy, coverage, replayable counterexamples, and explicit limitations.

## Example: safety component diagram

```text
diagram "Collaborative robot safety architecture" {
  component "Area scanner" as SCANNER {
    doc "Detects intrusion into the protective field"
  }
  component "Safety PLC" as PLC {
    <<safety controller>>
    doc "Evaluates protective devices and commands a safe state"
  }
  component "Robot controller" as CTRL
  component "Emergency stop" as ESTOP
  component "Robot drives" as DRIVE

  interface SCANNER -> PLC : "Protective-field status"
  interface ESTOP -> PLC : "Emergency-stop status"
  PLC ..> CTRL : "Safe-stop command"
  CTRL ..> DRIVE : "Torque-off request"
}
```

## Example: class diagram

```text
diagram "Safety command model" {
  class "SafetyCommand" as COMMAND {
    <<value object>>
    + functionId: String
    + demandedState: SafeState
    + timestamp: Instant
    + isFresh(now): Boolean
  }

  enumeration "SafeState" as SAFE_STATE {
    STOPPED
    TORQUE_OFF
    CONTROLLED_STOP
  }

  class "CommandValidator" as VALIDATOR {
    + validate(command): Result
    doc "Checks freshness, source, range, and permitted transition"
  }

  COMMAND -- SAFE_STATE : "Uses state"
  VALIDATOR ..> COMMAND : "Validates"
}
```

## Example: use-case diagram

```text
diagram "AMR operating use cases" {
  actor "Warehouse operator" as OPERATOR
  actor "Maintenance technician" as TECH
  useCase "Transport tote" as TRANSPORT
  useCase "Initiate protective stop" as PROTECT
  useCase "Recover from safe stop" as RECOVER

  OPERATOR -- TRANSPORT : "Requests transport"
  include TRANSPORT -> PROTECT
  TECH -- RECOVER : "Performs recovery"
  extend RECOVER -> PROTECT : "Recovery after stop"
}
```

## Example: activity diagram

```text
diagram "Protective-stop response" {
  start "Demand received" as START
  activity "Validate demand" as VALIDATE
  decision "Demand valid?" as VALID
  activity "Command controlled stop" as STOP
  activity "Reject and diagnose" as REJECT
  end "Safe state reached" as SAFE

  controlFlow START -> VALIDATE
  controlFlow VALIDATE -> VALID
  controlFlow VALID -> STOP : "valid"
  controlFlow VALID -> REJECT : "invalid"
  controlFlow STOP -> SAFE
}
```

## Example: state diagram

```text
diagram "Robot safety states" {
  initialState "Initial" as INITIAL
  state "Ready" as READY
  state "Running" as RUNNING
  state "Safe stop" as SAFE_STOP
  finalState "Powered down" as OFF

  controlFlow INITIAL -> READY : "initialization complete"
  controlFlow READY -> RUNNING : "start command"
  interruptFlow RUNNING -> SAFE_STOP : "protective-stop demand"
  controlFlow SAFE_STOP -> READY : "validated reset"
  controlFlow SAFE_STOP -> OFF : "shutdown"
}
```

## Source and canvas synchronization

The source editor and canvas operate on one semantic model:

- Valid source changes parse automatically into native entities and relationships after a short pause.
- **Palette insertion** adds an entity and regenerates concise source.
- **Inspector editing** updates names, aliases, documentation, and relationships.
- **Dragging and geometry fields** update view state only.
- **Connector drawing** adds a relationship declaration to source.
- **Connector endpoint movement** updates view routing without adding layout syntax.
- **Undo/redo** restores model and view state together.

Invalid text is retained as a separate draft. It does not replace the last valid canvas. Correct the line-specific error and apply again.

## Native architecture verification

Select a UML component and use **Add constraint** in its inspector. Constraints are semantic properties of that component and are kept separate from its description; they do not create shapes on the canvas. Enter the rule, severity, and failure message, then select **Verify architecture** in the Native model verification card. Verification is manual and non-blocking: failed rules do not prevent editing, saving, or exporting the workspace.

Executable rules are nested in the governed component:

```text
component "Safety scanner" as SCANNER {
  doc "Detects entry into the protective field."
  constraint "Independent stop path" {
    assert "reachable(SELF, ROBOT, \"interfaceConnector\")"
    severity "error"
    message "A protective-stop path must reach the robot controller."
  }
}
```

Within a component constraint, `SELF` resolves to the containing component. `severity` accepts `error` (the default), `warning`, or `info`. A constraint without `assert` remains descriptive metadata and is reported as skipped. To express a property of the complete architecture, place the constraint on the component or subsystem that represents the architecture boundary.

The sandboxed expression language supports parentheses, `not`, `and`, `or`, numeric comparisons (`==`, `!=`, `<`, `<=`, `>`, `>=`), and these functions:

| Function | Meaning |
| --- | --- |
| `exists(alias)` | The alias is defined in the current diagram. |
| `kind(alias, kind)` | The element has the requested native UML kind. |
| `stereotype(alias, value)` | The element has the requested stereotype. |
| `connected(source, target[, kind])` | A directed relationship exists. |
| `reachable(source, target[, kind])` | A directed path exists, optionally restricted to one relationship kind. |
| `elementCount([kind])` | Count all elements or elements of one kind. |
| `connectionCount([kind])` | Count all relationships or relationships of one kind. |
| `hasTrace(alias, recordType)` | The component is referenced by a `requirement`, `hazard`, `fmea`, `fmeda`, or `faultTree` record. |
| `allTraced(kind, recordType)` | Every element of the kind has the requested trace. |
| `noDeadEnds()` | Every non-terminal executable element has an outgoing relationship. |

Deeper semantic checks also identify invalid endpoints, self-references, missing initial or terminal nodes, unexpected flow kinds, unreachable state/activity elements, and dead ends. JSON and printable HTML exports are timestamped snapshots of the current run; they are review aids, not approved lifecycle evidence.

Verification operates on the current model graph. It checks state/activity reachability but does not simulate execution, prove timing behavior, or perform temporal model checking.

## Troubleshooting

| Message or symptom | Resolution |
| --- | --- |
| `Expected: diagram "Diagram name" {` | Add or correct the outer diagram declaration. |
| `Duplicate element alias` | Give every entity a unique alias, ignoring case. |
| `Unknown source element` or `Unknown target element` | Define the referenced alias or correct the arrow endpoint. |
| `Unsupported element property` | Use a stereotype, member line, `doc`, `body`, or a nested component `constraint` containing `assert`, `severity`, and `message`. |
| `Element ... is missing a closing brace` | Close the entity block before the next declaration. |
| `Diagram is missing a closing brace` | Add the final `}`. |
| Shapes overlap | Select another layout mode, then drag or use inspector geometry fields for further refinement. |
| Reapplying source moves a renamed entity | Keep its alias stable; geometry is matched by alias. |
| Invalid source does not change the canvas | This is intentional. Correct the retained draft and apply again. |

## Review checklist

- Does the diagram answer a clear engineering question?
- Are aliases stable and consistent with downstream analyses?
- Does each entity have a clear responsibility and boundary?
- Do connector labels describe commands, information, dependencies, or ownership precisely?
- Are safety interfaces and safe-state commands explicit?
- Is the final automatic/manual layout readable without misleading crossings?
- Has the source and rendered canvas been reviewed together?
- Are architecture changes traced to hazards, requirements, FMEA/FMEDA, fault trees, and verification evidence where applicable?
