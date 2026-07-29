# AsasBits Studio — Full Reference

**AsasBits** combines the Arabic word **asas** (**أساس**), meaning *foundation* or *basis*, with **bits**, the digital building blocks of software and connected systems. The name reflects the product's purpose: helping engineers establish sound foundations for dependable systems. It is pronounced **uh-SAAS bits**.

AsasBits Studio helps engineers do good engineering before asking them to produce safety paperwork. It provides a structured workspace for defining the system, understanding how it will be used, exploring architecture, making design decisions, and recording the reasoning and evidence behind those decisions.

As the engineering workflow develops, AsasBits Studio helps the team identify the points where a decision could introduce, increase, or reduce risk. Engineers can place safety checkpoints at those points, define what must be reviewed before work proceeds, and connect each checkpoint to the appropriate analysis, requirement, owner, and verification evidence. Safety becomes an integrated outcome of disciplined, traceable engineering rather than a separate activity added near the end.

Architecture, operational context, hazards, integrity assessments, FMEA records, and requirements remain together in one traceable project, helping teams develop critical systems with greater clarity, confidence, and assurance.

The initial browser workspace uses cobot starter engineering content so the workflow is visible immediately after startup, while project identity remains user-managed. Archiving the final browser workspace creates a blank replacement.

## License and Safety Notice

AsasBits Studio is released under the [MIT License](../LICENSE) for public use, modification, and distribution.

AsasBits Studio was developed with AI-assisted workflows, including large language model support and vibe-coding practices. Review the implementation, calculations, assumptions, generated content, and project outputs carefully before relying on them.

The software is provided **as is**, without warranty of any kind and without liability for claims, damages, production losses, safety incidents, compliance gaps, or other issues arising from use of the app or its outputs. AsasBits Studio is an engineering support tool, not a certified safety system, conformity-assessment body, or substitute for competent engineering judgment. Before using any analysis, calculation, requirement, evidence record, or exported project in a production system, have it independently reviewed and approved by qualified professionals against the applicable laws, standards, operating context, and organizational safety processes.

## Feature Snapshot

| Workspace | Capabilities |
| --- | --- |
| Overview | Safety-case metrics, residual-risk summary, high-priority failure modes, analysis coverage, and architecture components in scope |
| Engineering notes | Capture rich text, equations, tables, figures, artifact links, and stakeholder FMEA/HARA drafts that can be cleaned and imported |
| Engineering workflow | Configure development phases and activities, insert safety checkpoints, define gate criteria, record evidence, assign owners, and launch linked analyses |
| Architecture | Define diagrams in the AsasBits UML DSL, render native shapes and connectors, refine layout on the canvas, and reuse stable component aliases throughout the safety workspace |
| Operational situations | Catalogue normal operation, setup, intervention, maintenance, and other relevant operating contexts |
| Hazard catalogue | Maintain reusable hazards and view linked analysis references |
| AMR SIL assessment | Estimate a target Safety Integrity Level for AMR safety functions with a transparent C/F/P/W risk graph |
| Quantitative safety | Connect reliability inputs to architecture components, calculate residual dangerous failure rates, estimate PFH or PFDavg, and review redundancy needs |
| FMEDA worksheet | Classify architecture-linked hardware failure modes, evaluate symbolic failure-rate expressions, and roll up λS, λDD, λDU, DC, and SFF |
| Fault tree analysis | Model top events with a DSL, render nested/layered fault trees with connector paths and zoom controls, generate starting trees from architecture, filter editor layers, and derive qualitative minimal cut sets |
| ISO 26262 HARA | Create hazardous events, classify severity (`S0`-`S3`), exposure (`E0`-`E4`), and controllability (`C0`-`C3`), then derive ASIL automatically |
| Safety goals | Define top-level safety objectives with ASIL, safe state, FTTI, and hazardous-event traceability |
| FMEA worksheet | Record component failure modes, effects, linked hazards and situations, recommended actions, and automatic RPN scoring |
| Custom FMEA templates | Add and remove organization-specific worksheet columns |
| Safety requirements | Define mitigations, allocate them to architecture components, link source hazards, and track verification status |
| Lifecycle assurance | Execute verification and validation, derive traceability coverage, control evidence and deviations, assess changes, approve baselines and reviews, manage interfaces and hazard closure, monitor RAM objectives, and build safety-case claims |
| Project lifecycle | Create projects from templates, edit project identity, switch or close tabs, save checkpoints, review version history, archive projects, and exchange portable project files |
| Guide Center | Search getting-started, workflow, feature, input, shortcut, sample, release, maintainer, and product guidance without leaving the current workflow |

## Feature Figures

Select any figure to open the full-resolution snapshot.

<table>
  <tr><th>Overview</th><th>Engineering notes</th></tr>
  <tr>
    <td><a href="images/features/overview.png"><img src="images/features/overview.png" alt="AsasBits Studio overview workspace"></a></td>
    <td><a href="images/features/engineering-notes.png"><img src="images/features/engineering-notes.png" alt="Engineering notes workspace"></a></td>
  </tr>
  <tr><th>Engineering workflow</th><th>Architecture</th></tr>
  <tr>
    <td><a href="images/features/engineering-workflow.png"><img src="images/features/engineering-workflow.png" alt="Engineering workflow workspace"></a></td>
    <td><a href="images/features/architecture.png"><img src="images/features/architecture.png" alt="Native UML architecture workbench"></a></td>
  </tr>
  <tr><th>Operational situations</th><th>Hazard catalogue</th></tr>
  <tr>
    <td><a href="images/features/operational-situations.png"><img src="images/features/operational-situations.png" alt="Operational situations catalogue"></a></td>
    <td><a href="images/features/hazard-catalogue.png"><img src="images/features/hazard-catalogue.png" alt="Hazard catalogue"></a></td>
  </tr>
  <tr><th>AMR SIL assessment</th><th>Quantitative safety</th></tr>
  <tr>
    <td><a href="images/features/amr-sil-assessment.png"><img src="images/features/amr-sil-assessment.png" alt="AMR SIL assessment workspace"></a></td>
    <td><a href="images/features/quantitative-safety.png"><img src="images/features/quantitative-safety.png" alt="Quantitative safety calculation workspace"></a></td>
  </tr>
  <tr><th>FMEDA worksheet</th><th>Fault tree analysis</th></tr>
  <tr>
    <td><a href="images/features/fmeda-worksheet.png"><img src="images/features/fmeda-worksheet.png" alt="FMEDA worksheet"></a></td>
    <td><a href="images/features/fault-tree-analysis.png"><img src="images/features/fault-tree-analysis.png" alt="Fault tree analysis workspace"></a></td>
  </tr>
  <tr><th>ISO 26262 HARA and safety goals</th><th>FMEA worksheet</th></tr>
  <tr>
    <td><a href="images/features/iso-26262-hara.png"><img src="images/features/iso-26262-hara.png" alt="ISO 26262 HARA and safety goals workspace"></a></td>
    <td><a href="images/features/fmea-worksheet.png"><img src="images/features/fmea-worksheet.png" alt="FMEA worksheet"></a></td>
  </tr>
  <tr><th>Custom FMEA templates</th><th>Safety requirements</th></tr>
  <tr>
    <td><a href="images/features/custom-fmea-template.png"><img src="images/features/custom-fmea-template.png" alt="Custom FMEA template dialog"></a></td>
    <td><a href="images/features/safety-requirements.png"><img src="images/features/safety-requirements.png" alt="Safety requirements workspace"></a></td>
  </tr>
  <tr><th>Lifecycle assurance</th><th>Workspace data</th></tr>
  <tr>
    <td><a href="images/features/lifecycle-assurance.png"><img src="images/features/lifecycle-assurance.png" alt="Lifecycle assurance workspace"></a></td>
    <td><a href="images/features/workspace-data.png"><img src="images/features/workspace-data.png" alt="Workspace file menu"></a></td>
  </tr>
  <tr><th>Input guidance</th><th></th></tr>
  <tr>
    <td><a href="images/features/input-guidance.png"><img src="images/features/input-guidance.png" alt="Input guidance dialog"></a></td>
    <td></td>
  </tr>
</table>

Refresh the figures after a UI change with:

```sh
bun run screenshots
```

## Requirements

- [Bun](https://bun.sh/) for the local server and browser test suite
- A modern browser
- Google Chrome for the automated interaction suite

AsasBits UML DSL diagrams render natively in the browser.

## Maintaining The Application

The [Maintainer Handbook](MAINTAINER-HANDBOOK.md) explains the source/build relationship, application state flow, repository-specific JavaScript and TypeScript, browser debugging, safe Git workflow, troubleshooting decision trees, and emergency recovery.

Work through its ten guided labs on a disposable learning branch. Use the separate [Maintainer Lab Solutions](MAINTAINER-LAB-SOLUTIONS.md) only after attempting each task.

Useful maintainer commands:

```sh
bun run doctor
bun run dev
bun run check
bun run build
bun run test:unit
bun run test:browser
bun run verify
```

## Beginner Training

For an industry-style learning path, use the [`Robotic Cell Engineering Practicum`](../training/robotic-cell-practicum.md) with its completed [`palletizing-cell.asasbits.json`](../training/examples/palletizing-cell.asasbits.json) project.

The shorter [`AMR Robot Safety Training`](../training/README.md) remains available as an introductory course. Training assets include:

- Five beginner modules
- Runnable warehouse-AMR AsasBits UML DSL and legacy PlantUML examples
- A detailed palletizing-cell project covering Engineering notes, workflow, architecture, hazards, safety functions, FMEA, FMEDA, requirements, validation, and change impact
- Working SIL, FMEA, and safety-requirement examples
- Student tasks and a capstone assessment
- A separate instructor answer key

For railway systems engineering, use the [`EN 50126 Railway RAMS Practicum`](../training/en-50126-rams-practicum.md) with its completed [`metro-psd-rams.asasbits.json`](../training/examples/metro-psd-rams.asasbits.json) project and [`instructor answer key`](../training/en-50126-answer-key.md). It covers the 12-phase RAMS lifecycle, system definition, RAM requirements, hazard control, apportionment, assurance, acceptance, operation, modification, and decommissioning.

For experience-based interview preparation, use the [`Critical Systems Lifecycle Interview Practicum`](../training/lifecycle-interview-practicum.md), its [`interview guide`](../training/lifecycle-interview-answer-key.md), and the reusable [`story workbook`](../training/interview-story-workbook.md). The course provides a two-week practice schedule, fourteen lifecycle simulations, failed-test and field-incident exercises, management-pressure scenarios, timed questions, follow-up probes, and an evidence-based scoring rubric.

## Start The App

Run:

```sh
bun server.js
```

The server compiles the TypeScript browser source before starting. To build the browser artifact without starting the server, run:

```sh
bun run build
```

Open:

```text
http://localhost:8080
```

Opening `index.html` directly provides the complete analysis workspace and native UML rendering. The local server is needed for project-service synchronization.

## Suggested Workflow

1. Open **Engineering workflow** to plan phases, activities, safety checkpoints, gates, and evidence.
2. Open **Architecture** to describe the model in AsasBits UML source or add entities from the native palette. The source renders directly into the canvas, manual layout changes synchronize back to the DSL, and component aliases become available throughout the analysis.
4. Add the relevant **Operational situations**.
5. Maintain the reusable **Hazard catalogue**.
6. Use **ISO 26262 HARA** to create hazardous events and derive ASIL from S/E/C classifications.
7. For an AMR application, use **AMR SIL assessment** to estimate the target SIL for each safety function.
8. Add **Safety goals** for the classified hazardous events.
9. Use **Quantitative safety** to add component failure-rate assumptions and compare PFH or PFDavg with the target SIL.
10. Use the **FMEDA worksheet** to classify hardware failure modes and evaluate symbolic rate expressions.
11. Use the **FMEA worksheet** to assess component-level failure modes and prioritize actions by risk priority number.
12. Add **Safety requirements**, linking each control to its source hazard and allocated architecture component.
13. Use **Lifecycle assurance** to execute V&V, approve evidence, close deviations and hazards, assess changes, establish baselines, record reviews, and support safety-case claims.
14. Use the top-bar controls to save the active project as a portable `.asasbits.json` file.

## Using Each Workspace

### Engineering Notes

Use the Engineering notes workspace for raw engineering thinking before information is mature enough for a controlled worksheet. Rich notes can include headings, emphasis, lists, equations, editable tables, embedded figures, and links to other AsasBits Studio artifacts. Notes auto-save while you type. Select a table cell to add or delete surrounding rows and columns, or remove the complete table.

For stakeholder reviews, select an **FMEA draft** or **HARA draft**, add rows, and capture ideas collaboratively. **Clean up table** trims text, removes empty drafts, normalizes ratings, and identifies missing references. **Import cleaned rows** promotes valid entries into the formal FMEA or HARA worksheet while retaining incomplete rows for correction.

### Engineering Workflow

The workflow starts with a generic critical-systems template covering definition, exploration, architecture, specification, verification, and assurance.

- Add phases and activities to reflect the project's development lifecycle.
- Add safety checkpoints where engineering decisions can introduce or reduce risk.
- Link activities to architecture, hazard analysis, FMEA, FMEDA, SIL, quantitative analysis, or requirements.
- Map activities to applicable standards clauses or internal assurance objectives.
- Define completion criteria and record evidence before treating a gate as ready.
- Use owners and activity status to make open engineering work visible.

Safety is treated as a continuous engineering lens rather than a single downstream review phase.

### Architecture

Use **Architecture** as a native UML workbench inside the safety workspace:

See the dedicated [`AsasBits UML DSL guide`](../training/UML-DSL-GUIDE.md) for the complete syntax, modelling workflow, examples, and troubleshooting reference. The [`UML and real-time notation standards reference`](../training/UML-STANDARDS-REFERENCE.md) traces shapes and semantics to OMG UML 2.5.1, OMG MARTE, SAE AS5506D AADL, and AUTOSAR OS/RTE documents and provides reviewer-ready wording.

- Treat the AsasBits UML DSL as the authoritative diagram definition; applying valid source replaces the native model while invalid drafts leave the last valid canvas intact.
- Add UML elements from the palette and select them on the canvas or outline.
- Drag shapes directly on the canvas with smooth, zoom-aware movement.
- Edit names, aliases, kind, documentation, and connector labels in the inspector.
- Type freely in inspector property fields; edits are captured as drafts and committed without rebuilding the field on every keystroke.
- Add executable constraints from the inspector, where rule syntax and examples remain visible beside the assertion fields.
- Drag from native connection ports to another shape, choose the relationship type from the canvas toolbar, and reconnect selected connector endpoints in place.
- Connectors use rounded orthogonal routing and remain anchored as shapes move. UML interface connectors are native shape-to-shape edges with ball-and-socket notation rendered directly on the route, not intermediary shapes.
- Use relationship types such as dependency, association, realization, aggregation, composition, delegation, and interface connectors; edit their type, label, source, and destination in the inspector.
- Use layout modes such as layered left-to-right, hierarchical top-to-bottom, service flow, C4 nested, radial, matrix, and compact.
- Use undo, redo, keyboard delete, and zoom controls while refining the model.
- Review validation warnings for unsupported element kinds, missing names, missing relationship endpoints, and diagram-specific notation issues.
- Run **Verify architecture** beside the native verifier results to evaluate semantic findings and constraint assertions, then export JSON or printable HTML snapshots.

The architecture model and its DSL source are stored in the active AsasBits Studio workspace. Compatible legacy interface-connector shapes with two incident edges are migrated into one native connector. Component-like UML elements automatically define reusable architecture references for FMEA rows, FMEDA rows, quantitative safety inputs, requirements, and fault-tree basic events. A derived PlantUML representation remains in project data for backward compatibility, but it is not the editor's source of truth.

The DSL uses concise PlantUML-style names, aliases, and arrows:

```text
diagram "Collaborative robot cell" {
  component "Safety PLC" as PLC
  component "Robot controller" as CTRL

  class "Safe-stop command" as COMMAND {
    <<safety data>>
    + demanded: Boolean
    + validate(): Result
    doc "Command exchanged across the safety boundary"
  }

  interface PLC -> CTRL : "Safe stop interface"
  COMMAND ..> CTRL : "Validated command"
}
```

Entity declarations use `<kind> "<name>" as <alias>`. Supported kinds come from the native UML palette, including `component`, `subsystem`, `class`, `node`, `artifact`, `port`, actors, activities, states, packages, and notes. Constraints are properties nested inside component declarations rather than palette entities or canvas shapes. The real-time software palette adds profile-qualified `process` and `thread` elements with SAE AADL semantics, an AUTOSAR `task`, and a UML deployment `executable`; see the DSL guide for their precise meanings and notation.

Relationships use familiar arrows such as `A -- B`, `A ..> B`, and `A --|> B`; prefix special kinds such as `interface A -> B`. The DSL contains no coordinates or sizes. New shapes are positioned automatically, while mouse dragging and X/Y/width/height inspector fields update separate editor view state keyed by stable alias. The autocomplete menu inserts complete domain constructs with `ArrowUp` / `ArrowDown` and `Enter` or `Tab`.

Executable constraint example:

```text
component "Safety scanner" as SCANNER {
  doc "Detects protective-field intrusion."
  constraint "Protective stop path" {
    assert "reachable(SELF, ROBOT) and connected(SELF, PLC, \"interfaceConnector\")"
    severity "error"
    message "The scanner must reach the robot through the protective-stop architecture."
  }
}
```

To see a useful violation, reverse or remove one relationship on that path and run verification again. A false error-severity rule reports **fail**; a malformed expression or unknown alias reports **error**. See the [`Native Architecture Verification Workshop`](../training/architecture-verification-workshop.md) for topology, count, Boolean, traceability, state/activity, and report-export exercises.

### Operational Situations And Hazards

Use **Add situation** and **Add hazard** to maintain reusable catalogues. Catalogue entries that are already referenced by an analysis record cannot be deleted until those references are removed.

### ISO 26262 HARA

Use **Add hazardous event** to combine a hazard with an operational situation and describe:

- Malfunctioning behaviour
- Potential harm or consequence
- Severity, exposure, and controllability
- Linked safety goal

The app derives the Automotive Safety Integrity Level automatically. Add safety goals with **Add safety goal** and capture the safe state and fault tolerant time interval (FTTI).

ISO 26262 is intended for safety-related E/E systems installed in series-production road vehicles. This app supports HARA records and traceability; using it does not by itself establish standards compliance.

Reference: [ISO 26262-3:2018 - Road vehicles - Functional safety - Part 3: Concept phase](https://www.iso.org/standard/68385.html).

### AMR SIL Assessment

Use **Add SIL assessment** to estimate a target SIL for an AMR safety function. Each assessment records:

- Safety function, such as protective stop on obstacle detection
- Linked hazard and operational situation
- Hazardous event and potential consequence
- Consequence (`C1`-`C4`)
- Exposure frequency (`F1`-`F2`)
- Possibility of avoidance (`P1`-`P2`)
- Probability of the unwanted occurrence or demand (`W1`-`W3`)
- Safe state and validation evidence

The app uses the selected C/F/P/W values to display a transparent target estimate from **No SIL** through **SIL 4**. Treat the result as an engineering input for review, not an automatic compliance decision. The final required integrity level depends on the AMR type, safety function, operating zone, applicable machinery standards, and the organization's accepted risk-assessment method.

[ISO 3691-4:2023](https://www.iso.org/standard/83545.html) specifies safety requirements and verification means for driverless industrial trucks and explicitly includes autonomous mobile robots among its examples. For functional-safety lifecycle and SIL concepts, consult the applicable IEC 61508-family standard and competent functional-safety practitioners.

### Quantitative Safety Calculation

Use **Quantitative safety** for an early random-hardware estimate. Select a safety function, target SIL, and operating mode:

- **High-demand / continuous** calculates the probability of dangerous failure per hour (`PFH`).
- **Low-demand** calculates the average probability of failure on demand (`PFDavg`).

Add architecture-linked components and provide:

- Total failure rate `λ`
- Dangerous failure fraction
- Diagnostic coverage (`DC`)
- Proof-test interval (`T1`)
- One or two channels
- Common-cause beta factor for a simplified two-channel estimate

The app displays:

```text
λD = λ x dangerous fraction
λDU = λD x (1 - DC)
PFH ≈ sum of residual λDU values
PFDavg ≈ sum of residual λDU x T1 / 2
```

For two channels, the app combines an independent dual-channel term with a beta-factor common-cause term. This is useful for early architecture discussion, but it is not a complete FMEDA.

The guidance panel compares the numerical estimate with the selected target SIL and prompts a redundant-architecture review for higher-integrity designs. A valid safety case must also address hardware fault tolerance, safe failure fraction, common-cause failures, independence, systematic capability, proof-test effectiveness, and validation evidence.

[IEC 61508-1:2010](https://webstore.iec.ch/en/publication/5515) covers E/E/PE systems used to carry out safety functions. [IEC 61508-2:2010](https://webstore.iec.ch/en/publication/5516) specifies design and manufacture requirements for E/E/PE safety-related systems, including techniques and measures graded against SIL.

### FMEDA Worksheet

Use **FMEDA worksheet** for architecture-linked failure modes, effects, and diagnostic analysis. Classify each row as:

- Safe failure (`λS`)
- Dangerous detected failure (`λDD`)
- Dangerous undetected failure (`λDU`)
- No-effect failure (`λNE`)

Define named constants such as `lambda_scanner` and `dc_scanner`, then use them in symbolic expressions:

```text
lambda_scanner * frac_dangerous * (1 - dc_scanner)
```

The worksheet evaluates each expression without executing JavaScript and rolls up:

```text
DC = λDD / (λDD + λDU)
SFF = (λS + λDD) / λ total
```

Select **Sync λDU to quantitative safety** to copy architecture-component residual dangerous rates into the PFH/PFDavg calculator.

FMEDA quality depends on credible source data, failure-mode distributions, diagnostic assumptions, dependent-failure analysis, and expert review. The worksheet supports engineering analysis; it does not make a component or architecture compliant by itself.

Beginner lesson: [`fmeda-for-beginners.md`](../training/fmeda-for-beginners.md).

### Fault Tree Analysis

Use **Fault tree analysis** to model top events deductively with a structured domain-specific language. The editor supports nested and layered diagrams, architecture-linked basic events, architecture-generated starter trees, top-down connector layout, zoom controls, and continuous DSL validation. The builder provides `AND`, `OR`, `NAND`, `NOR`, `XOR`, and `NOT`; existing DSL files with `KOFN:k/n` remain readable.

```text
fault_tree "Loss of safety function" {
  top: TOP

  gate TOP {
    type: OR
    label: "Top combinations"
    children: [LOGIC, VOTE]
  }

  gate LOGIC {
    type: AND
    label: "Both channels fail"
    children: [A, B]
  }

  gate VOTE {
    type: KOFN:2/3
    label: "Two of three sensors fail"
    children: [S1, S2, S3]
  }

  basic A {
    label: "Channel A dangerous failure"
    component: PLC
    layer: Logic
  }

  basic B {
    label: "Channel B dangerous failure"
    component: CTRL
    layer: Logic
  }
}
```

The renderer evaluates the current DSL continuously without treating it as a completed analysis. It reports parse errors directly. The app validates duplicate identifiers, duplicate gate inputs, unsupported gates, missing children, cycles, NOT-gate arity, and K-of-N cardinality. Qualitative analysis derives reduced minimal cut sets only for coherent `AND`/`OR`/K-of-N trees, with cut-set order profiles, single-point-failure identification, and transparent event-participation screening. Use the layer/entity filters and visible-row control to focus large reviews. It flags `NOT`, `NAND`, `NOR`, and `XOR` as non-coherent: use a dedicated Boolean/probabilistic analysis and do not treat the displayed cut sets as a complete top-event result. FTA output is qualitative; independence, common-cause, mission-time, exposure, and quantitative-rate assumptions remain review items.

#### Fault Tree DSL BNF

```bnf
<fault-tree>    ::= "fault_tree" <quoted-text> "{" <top> <node>* "}"
<top>           ::= "top" ":" <identifier>
<node>          ::= <gate-block> | <basic-block>
<gate-block>    ::= "gate" <identifier> "{" <gate-property>+ "}"
<basic-block>   ::= "basic" <identifier> "{" <basic-property>+ "}"
<gate-property> ::= "type" ":" <gate-type>
                  | "label" ":" <quoted-text>
                  | "layer" ":" <identifier>
                  | "children" ":" "[" <identifier-list> "]"
<basic-property>::= "label" ":" <quoted-text>
                  | "component" ":" <identifier>
                  | "layer" ":" <identifier>
<gate-type>     ::= "AND" | "OR" | "NAND" | "NOR" | "XOR" | "NOT" | <kofn>
<kofn>          ::= "KOFN" ":" <integer> "/" <integer>
<identifier-list> ::= <identifier> ("," <identifier>)*
<identifier>    ::= letter (letter | digit | "_" | "." | "-")*
<quoted-text>   ::= '"' character* '"'
```

The previous line-oriented syntax is still accepted for older project files, but new trees and architecture-generated trees use the structured form.

### FMEA Worksheet

Use **Add failure mode** to record:

- Architecture component
- Failure mode and potential effect
- Linked hazard and operational situation
- Severity, occurrence, and detection ratings
- Recommended risk-reduction action

The worksheet calculates the risk priority number:

```text
RPN = severity x occurrence x detection
```

Use **Customize template** to add organization-specific columns such as owner, review status, or evidence reference.

### Safety Requirements

Use **Add requirement** to specify the control statement, source hazard, allocated architecture component, planning status, and verification method. A requirement is shown as verified only when Lifecycle assurance contains a passed V&V record with approved evidence.

### Lifecycle Assurance

Use **Lifecycle assurance** to turn plans and analyses into controlled lifecycle execution:

- Create verification and validation records linked to requirements, configurations, acceptance criteria, actual results, evidence, and deviations.
- Use the derived traceability matrix to identify requirements without passed, evidence-backed V&V.
- Register evidence with an owner, version, reference, and approval state.
- Track failures, review findings, nonconformities, corrective actions, and approved closure evidence.
- Assess proposed changes against affected artifacts, safety and RAM impact, regression scope, approval evidence, and target baseline.
- Approve configuration baselines with scope, inventory, approver, date, and a captured project snapshot.
- Record design, safety, V&V, RAM, release, and audit reviews with participants, decisions, and evidence.
- Maintain interface contracts and required fault responses between architecture components.
- Set reliability, availability, maintainability, restoration-time, and failure-rate objectives with demonstration or monitoring methods.
- Structure safety-case claims, parent claims, arguments, owners, and supporting evidence.
- Update hazard ownership, controls, residual-risk rationale, closure evidence, and lifecycle status.

The release-readiness check requires complete requirement coverage, justified hazard closure, no open deviations, and evidence-supported safety-case claims. Passed tests, completed reviews, closed deviations, approved changes, supported claims, and closed hazards are rejected when their required evidence is missing.

## Workspaces And Portable Project Files

AsasBits Studio supports multiple independent local workspaces. Use the top-bar workspace selector to switch projects and the **File** menu to:

- Select **New** to choose a workspace folder, name the project, and immediately create its `.asasbits.json` project file
- Select **Open** to choose an existing workspace folder and reopen its `.asasbits.json` project file
- Select **Open in new tab** to work with the active project alongside other projects
- Select **Save** to update the project file in its workspace folder
- Select **Save As…** to rename or relocate the project into another workspace folder
- Select **Save Artifact…** to save the active diagram, verification or simulation report, fault tree, or structured safety dataset under the workspace’s `artifacts` folder
- Select **Close workspace** to remove the project from the current tab only; other tabs and stored project data are unaffected
- Select **Delete** to remove the active project from browser storage
- Select the **?** button to open input guidance

Portable project files use a versioned JSON envelope:

```json
{
  "format": "asasbits-studio-workspace",
  "version": 1,
  "exportedAt": "2026-05-31T00:00:00.000Z",
  "workspace": {
    "name": "Warehouse AMR project",
    "data": {}
  }
}
```

The `data` object contains architecture, catalogues, AMR SIL assessments, quantitative safety inputs, FMEDA records, fault tree DSL, HARA records, FMEA rows, safety goals, requirements, and lifecycle-assurance records. The JSON format is platform-independent and can be moved between browsers and operating systems.

Project data is cached in browser `localStorage`, while each tab keeps its own open-project list and active-project selection in `sessionStorage`. In server mode, the browser registry is also mirrored through the `/api/projects` project service to `.asasbits-data/projects.json`. Existing `.praxis-data` registries, `.praxis.json` files, and legacy storage keys remain supported for backward compatibility.

A workspace is the project directory: it contains the primary `.asasbits.json` project file and an `artifacts` directory for exported diagrams, reports, and project-specific datasets. Folder-backed projects use the browser File System Access API. The granted directory handle is retained in IndexedDB and may require permission confirmation after restarting the browser. If the saved handle is unavailable, selecting **Save** prompts for the project directory again. Imported and legacy browser projects remain readable; their first **Save** uses **Save As** to assign a workspace folder.

## Input Validation

AsasBits Studio validates typed values before saving records and checks imported JSON project structure before opening a workspace.

Key rules:

- Identifiers start with a letter and use letters, numbers, `.`, `_`, or `-`.
- Identifiers must be unique within their record type; comparisons are case-insensitive.
- Project names must be unique; comparisons are case-insensitive.
- FMEA severity, occurrence, and detection ratings are integers from `1` to `10`.
- Failure rates are finite non-negative values in failures per hour.
- Dangerous fractions, diagnostic coverage, and beta factors are between `0` and `1`.
- Proof-test intervals are positive hours.
- FMEDA symbols use identifier syntax and symbolic expressions reject unknown names, unsupported characters, division by zero, and negative results.
- Fault tree DSL rejects duplicate identifiers, unsupported gates, missing children, and cycles.
- Passed V&V records require an actual result and approved evidence; failed records require a linked deviation.
- Closed deviations and hazards require dispositions or controls plus approved closure evidence.
- Approved changes and completed reviews require impact or decision records plus approved evidence.
- Supported safety-case claims require approved evidence.
- Workflow activity dependencies cannot contain cycles.

Use the top-bar **?** button for contextual guidance when entering values.

## Test

Run the headless Chrome interaction suite:

```sh
bun tests/browser-smoke.js
```

The suite verifies workspace creation, switching, tab closing, archive-only deletion, checkpoints, isolation, project-file save and open, Guide Center routing, navigation, dialogs, FMEA editing, FMEDA symbolic expressions and rollups, fault tree DSL parsing, architecture generation, gate rendering, layer-filtered editing, qualitative cut sets, AsasBits UML DSL parsing and completion, source-defined native entities and connectors, invalid-draft isolation, manual-layout preservation and source synchronization, smooth property editing, shape dragging, port-to-shape connector creation, native interface-edge rendering and legacy interface migration, custom columns, catalogue entries, requirements, safety goals, lifecycle V&V and traceability, evidence-backed closure rules, AMR SIL risk-graph boundaries, quantitative PFH and PFDavg calculations, architecture guidance, the complete ISO 26262 S/E/C matrix, legacy migration, and reset.

Compile-check the browser and server entry points:

```sh
bun run check
bun run build
bun build server.js --target=bun --outfile=/tmp/asasbits-server-check.js
```

## Adding A Feature

The `FEATURES` registry in `app/asasbits-studio.ts` is the manually editable source of truth for feature order, navigation labels, icons, URL routes, page titles, and render functions. Add one registry entry and a matching `<section id="<feature-id>-view">` in `index.html`. Startup validation rejects duplicate identifiers and missing view sections.

For a complete beginner-safe implementation sequence—including defaults, migration, validation, persistence, browser tests, rollback, and a practice Assumption register—follow Labs 4 and 5 in the [Maintainer Handbook](MAINTAINER-HANDBOOK.md).

## Project Layout

```text
index.html               Web-app structure and dialogs
styles.css               Responsive application styling
app/
  uml-core.js            Native UML model, validation, layout, notation, and SVG renderer
  architecture-dsl.ts    AsasBits UML DSL parser and canonical source serializer
  architecture-model.ts  Architecture workspace, PlantUML conversion, and component-reference helpers
  asasbits-studio.ts       Typed feature registry, browser state, workflows, and traceability source
  asasbits-studio.browser.js
                         Generated browser artifact for direct index.html use
scripts/build-app.ts      Shared TypeScript-to-JavaScript browser build
services/project-service.ts
                         Project registry persistence microservice
server.js                Lightweight static and project-service server
tests/browser-smoke.js   Headless Chrome interaction suite
```
