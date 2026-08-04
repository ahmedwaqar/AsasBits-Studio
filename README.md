# AsasBits Studio App

[AsasBits Studio](https://github.com/ahmedwaqar/AsasBits-Studio) is an open-source, browser-based safety engineering and systems engineering app for developing traceable safety cases for cobots, autonomous mobile robots, automotive systems, and other critical systems.

The AsasBits Studio App combines visual UML architecture modeling with HARA, FMEA, FMEDA, fault-tree analysis, safety requirements, verification evidence, and lifecycle assurance in one local-first workspace.

It keeps architecture, operational context, hazards, risk and integrity assessments, FMEA/FMEDA records, fault trees, safety requirements, verification evidence, and lifecycle decisions together in one project. The included example cobot-cell project makes the workflow visible immediately after startup.

## Core Capabilities

- Model system architecture with the native AsasBits UML DSL and visual editor, then verify semantics, paths, traceability, and executable constraints.
- Catalogue operating situations and hazards.
- Perform ISO 26262 HARA, AMR SIL estimation, quantitative PFH/PFDavg analysis, FMEA, FMEDA, and qualitative fault-tree analysis.
- Link safety goals and requirements to hazards and architecture components.
- Manage engineering workflows, evidence, verification, changes, baselines, reviews, and safety-case claims.
- Save portable `.asasbits.json` project files and work with multiple local projects.

## Quick Start

Requirements: [Bun](https://bun.sh/) and a modern browser.

```sh
bun server.js
```

Then open [http://localhost:8080](http://localhost:8080).

To build without starting the server:

```sh
bun run build
```

Opening `index.html` directly provides the analysis workspace and native UML rendering. The local server adds project-service synchronization.

## Typical Workflow

1. Define the engineering workflow and system architecture.
2. Record operational situations and hazards.
3. Run the relevant HARA, SIL, quantitative, FMEA, FMEDA, or fault-tree analyses.
4. Define safety goals and requirements with traceable source links.
5. Record verification evidence and lifecycle-assurance decisions.
6. Save the project as a portable `.asasbits.json` file.

## Further Information

- [Application reference](docs/README.md) — feature screenshots, workspace instructions, calculations, validation, testing, and project structure.
- [Maintainer handbook](docs/MAINTAINER-HANDBOOK.md) — architecture, app-focused JavaScript, safe change workflow, troubleshooting, recovery, and ten guided maintenance labs.
- [Maintainer lab solutions](docs/MAINTAINER-LAB-SOLUTIONS.md) — reference implementations and explanations for the handbook exercises.
- [Branching and releases](docs/BRANCHING-AND-RELEASES.md) — the `dev` integration workflow, CI quality gate, protected `main`, baselines, and recovery.
- [AsasBits UML DSL guide](training/UML-DSL-GUIDE.md) — architecture syntax, examples, workflow, and troubleshooting.
- [UML standards reference](training/UML-STANDARDS-REFERENCE.md) — notation sources and reviewer-ready guidance.
- [Architecture verification workshop](training/architecture-verification-workshop.md) — guided passing rules, deliberate violations, repairs, and report review.
- [Training overview](training/README.md) — introductory AMR safety course and links to advanced practicums.
- [Developer tools](tools/README.md) — standalone fault-tree parser instructions.

## License and Safety Notice

AsasBits Studio is released under the [MIT License](LICENSE). It is an engineering support tool, not a certified safety system, conformity-assessment body, or substitute for competent engineering judgment.

The software and its outputs are provided **as is**. Independently review all implementation, calculations, assumptions, generated content, and project outputs against applicable laws, standards, operating conditions, and organizational safety processes before using them in a production system.
