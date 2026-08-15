import { architectureAlias, architectureComponentsFromDiagram, architectureWorkspaceFromPlantUml, normalizeLegacyInterfaceConnectors, plantUmlFromArchitectureDiagram } from "./architecture-model";
import { parseArchitectureDsl, serializeArchitectureDsl } from "./architecture-dsl";
import { verifyArchitecture, type VerificationReport } from "./architecture-verifier";
import { compileBehaviorModel, createInitialSimulationState, simulationBranches, stepSimulation, type BehaviorModel, type SimulationState } from "./behavior-analysis";
import { UML_PALETTE_GROUPS, applyAutoLayout, createElement, createRelationship, elementSidePoint, relationshipStylePreset, renderSvg, validateDiagram } from "./uml-core.js";
import { DIAGRAM_TYPES, alignDiagramElements, containedElementIds, createDiagramTemplate, diagramElementNestingTarget, distributeDiagramElements, groupElements, groupedElementIds, normalizeArchitectureWorkspace, normalizeDiagram, nudgeRelationshipHandle, nudgeShapeGeometry, orderDiagramSelection, sanitizeDiagramRichText, setDiagramElementParent, snapCoordinate, ungroupContainerContents, ungroupElements, uniqueDiagramName, type DiagramRelationshipHandle } from "./diagram-workspace";
import { EngineeringNotesEditor, NOTE_HIGHLIGHT_COLORS, NOTE_TEXT_COLORS, normalizeEngineeringNotepad, type NotePageSetup } from "./engineering-notes";
import { ProjectRepository, type ProjectRepositoryEvent, type StoredProject } from "./project-repository";

// Application configuration and persisted project formats.

const STORAGE_KEY = "safeguard-cobot-workspace-v1";
const WORKSPACES_KEY = "safeguard-workspaces-v1";
const WORKSPACES_RECOVERY_KEY = "safeguard-workspaces-recovery-v1";
const SERVER_SYNC_STATE_KEY = "asasbits-server-sync-state-v1";
const ACTIVE_WORKSPACE_KEY = "safeguard-active-workspace-v1";
const TAB_WORKSPACES_KEY = "asasbits-open-workspaces-v1";
const LEGACY_TAB_WORKSPACES_KEY = "praxis-open-workspaces-v1";
const PROJECT_FORMAT = "asasbits-studio-workspace";
const LEGACY_PROJECT_FORMATS = ["praxis-studio-workspace", "safeguard-safety-workspace"];
const PROJECT_VERSION = 3;
const DIRECTORY_HANDLE_DB = "asasbits-directory-handles";
const DIRECTORY_HANDLE_STORE = "project-directories";
const NAV_COLLAPSED_KEY = "asasbits-navigation-collapsed-v1";
const GUIDE_PROGRESS_KEY = "asasbits-guide-progress-v1";
const ASSIGNABLE_FEATURE_IDS = ["notepad", "architecture", "situations", "hazards", "sil", "quantitative", "fmeda", "fault-tree", "hara", "fmea", "requirements", "assurance"];
const OWNED_FEATURE_IDS = new Set(["notepad", "sil", "quantitative", "fmeda", "fault-tree", "hara", "fmea"]);
const FEATURE_DEFAULT_NAMES: Record<string, string> = {
  notepad: "Engineering notes", architecture: "System architecture", situations: "Operational situations", hazards: "Hazard catalogue",
  sil: "SIL assessment", quantitative: "Quantitative safety", fmeda: "FMEDA", "fault-tree": "Fault tree analysis", hara: "HARA",
  fmea: "FMEA", requirements: "Safety requirements", assurance: "Lifecycle assurance"
};
const directoryHandles = new Map<string, any>();
const PROJECT_STATUSES = ["Planning", "Active", "On hold", "Complete"];
const RELATIONSHIP_LABELS: Record<string, string> = {
  association: "Association", directionalAssociation: "Directed association", dependency: "Dependency", generalization: "Generalization",
  realization: "Realization", aggregation: "Shared aggregation", composition: "Composite aggregation", include: "Use-case include",
  extend: "Use-case extend", message: "Message", synchronousMessage: "Synchronous message", asynchronousMessage: "Asynchronous message",
  returnMessage: "Reply / return message", createMessage: "Create message", destroyMessage: "Destroy message", controlFlow: "Control flow",
  objectFlow: "Object flow", interruptFlow: "Interrupting flow", transition: "State transition", interfaceConnector: "Assembly connector",
  delegation: "Delegation connector", line: "Line", arrow: "Arrow", doubleArrow: "Double-ended arrow"
};
const CONNECTOR_MARKERS = [
  ["auto", "Automatic (from type)"], ["none", "None"], ["openArrow", "Open arrow"], ["filledArrow", "Filled arrow"],
  ["triangle", "Hollow triangle"], ["openDiamond", "Hollow diamond"], ["filledDiamond", "Filled diamond"], ["circle", "Circle"], ["cross", "Cross"]
];
function relationshipOptions(selected = "") {
  const groups: [string, string[]][] = [
    ["UML structural", ["association", "directionalAssociation", "dependency", "generalization", "realization", "aggregation", "composition", "include", "extend", "interfaceConnector", "delegation"]],
    ["UML behavioural", ["transition", "controlFlow", "objectFlow", "interruptFlow", "message", "synchronousMessage", "asynchronousMessage", "returnMessage", "createMessage", "destroyMessage"]],
    ["Basic connectors", ["line", "arrow", "doubleArrow"]]
  ];
  return groups.map(([label, kinds]) => `<optgroup label="${label}">${kinds.map(kind => `<option value="${kind}" ${kind === selected ? "selected" : ""}>${RELATIONSHIP_LABELS[kind] || kind}</option>`).join("")}</optgroup>`).join("");
}
function markerOptions(selected = "auto") {
  return CONNECTOR_MARKERS.map(([value, label]) => `<option value="${value}" ${value === selected ? "selected" : ""}>${label}</option>`).join("");
}

// Engineering workflow feature: reusable phases and safety-checkpoint defaults.
function engineeringWorkflowTemplate() {
  const phases = [
    { id: crypto.randomUUID(), name: "Define", purpose: "Establish purpose, boundaries, stakeholders, lifecycle, and applicable obligations.", toolIds: ["architecture"] },
    { id: crypto.randomUUID(), name: "Explore", purpose: "Understand operating contexts, hazards, misuse, assumptions, and unacceptable outcomes.", toolIds: ["situations", "hazards", "hara", "sil"] },
    { id: crypto.randomUUID(), name: "Architect", purpose: "Develop system structure, interfaces, safety functions, and risk-reduction strategies.", toolIds: ["fmea", "fmeda", "fault-tree", "quantitative"] },
    { id: crypto.randomUUID(), name: "Specify", purpose: "Derive requirements, allocations, acceptance criteria, and verification methods.", toolIds: ["requirements"] },
    { id: crypto.randomUUID(), name: "Verify and assure", purpose: "Confirm implementation, validate assumptions, close risks, and assemble evidence.", toolIds: ["assurance"] }
  ];
  const activity = (phase, title, objective, safetyCheckpoint, analysis, completionCriteria) => ({
    id: crypto.randomUUID(), phaseId: phases[phase].id, title, objective, owner: "", inputs: "", outputs: "", safetyCheckpoint, analysis, standardReference: "", completionCriteria, evidence: "", status: "Not started"
  });
  return {
    phases,
    activities: [
      activity(1, "Identify operating situations and hazards", "Explore normal operation, degraded modes, foreseeable misuse, maintenance, and environmental conditions.", "Which combinations of system behavior and operating context could cause harm?", "hazards", "Relevant operating situations and hazards are recorded with supporting assumptions."),
      activity(2, "Select risk-reduction architecture", "Compare design alternatives and allocate safety functions before detailed implementation.", "Can the hazard be eliminated by design? Are safety mechanisms independent and capable of reaching a safe state?", "fmea", "Architecture decisions address identified hazards and record rejected alternatives."),
      activity(3, "Derive verifiable requirements", "Translate design decisions and risk controls into allocated, testable requirements.", "Does every risk control have measurable behavior, timing, integrity, and verification criteria?", "requirements", "Requirements trace to hazards, architecture, and planned verification evidence."),
      activity(4, "Review evidence and residual risk", "Confirm analyses, tests, assumptions, and traceability support release decisions.", "Are any hazards uncontrolled, assumptions unvalidated, requirements unverified, or changes not impact-assessed?", "requirements", "Open safety concerns are resolved or explicitly accepted by authorized reviewers.")
    ]
  };
}

// Starter project data. New blank projects use blankWorkspace() instead.
const seed = {
  plantuml: `@startuml
title Collaborative robot cell
component "Robot controller" as CTRL
component "Cobot arm" as ARM
component "Safety PLC" as PLC
component "Area scanner" as SCAN
component "Emergency stop" as ESTOP
component "End effector" as TOOL
component "Operator HMI" as HMI

PLC --> CTRL : safe stop
SCAN --> PLC : protective field
ESTOP --> PLC : emergency stop
CTRL --> ARM : motion command
ARM --> TOOL : mechanical interface
HMI --> CTRL : task selection
@enduml`,
  architecture: architectureWorkspaceFromPlantUml(`@startuml
title Collaborative robot cell
component "Robot controller" as CTRL
component "Cobot arm" as ARM
component "Safety PLC" as PLC
component "Area scanner" as SCAN
component "Emergency stop" as ESTOP
component "End effector" as TOOL
component "Operator HMI" as HMI

PLC --> CTRL : safe stop
SCAN --> PLC : protective field
ESTOP --> PLC : emergency stop
CTRL --> ARM : motion command
ARM --> TOOL : mechanical interface
HMI --> CTRL : task selection
@enduml`, "Collaborative robot cell"),
  simulator: { seed: 1, scenarios: [], bounds: {} },
  components: [
    { id: "CTRL", name: "Robot controller" }, { id: "ARM", name: "Cobot arm" },
    { id: "PLC", name: "Safety PLC" }, { id: "SCAN", name: "Area scanner" },
    { id: "ESTOP", name: "Emergency stop" }, { id: "TOOL", name: "End effector" },
    { id: "HMI", name: "Operator HMI" }
  ],
  hazards: [
    { id: "H-01", name: "Unexpected robot motion", category: "Control system", description: "Uncommanded or incorrectly commanded movement creates a collision or crushing exposure." },
    { id: "H-02", name: "Tool-related injury", category: "Mechanical", description: "Contact with the end effector, workpiece, or released material causes harm." },
    { id: "H-03", name: "Loss of protective stop", category: "Control system", description: "The robot does not enter or maintain a safe state when a protective function is demanded." },
    { id: "H-04", name: "Electrical exposure", category: "Electrical", description: "Accessible energized parts create an electric shock or thermal injury risk." }
  ],
  situations: [
    { id: "OS-01", name: "Collaborative production", category: "Normal operation", description: "Operator and cobot share a workspace while the cobot performs its nominal task." },
    { id: "OS-02", name: "Teaching and setup", category: "Setup", description: "Integrator or trained operator configures poses and validates the task at reduced speed." },
    { id: "OS-03", name: "Jam recovery", category: "Intervention", description: "Operator enters the cell to remove a blocked or incorrectly positioned workpiece." },
    { id: "OS-04", name: "Maintenance", category: "Maintenance", description: "Technician inspects, repairs, or replaces robot-cell equipment." }
  ],
  requirements: [
    { id: "SR-01", text: "The safety PLC shall initiate a protective stop when a person enters the configured scanner protective field.", hazard: "H-03", component: "PLC", verification: "Validation test VT-01", status: "Verified" },
    { id: "SR-02", text: "The robot controller shall limit tool-center-point speed to 250 mm/s while teaching mode is active.", hazard: "H-01", component: "CTRL", verification: "Functional test VT-02", status: "Verified" },
    { id: "SR-03", text: "The end effector shall retain the workpiece following loss of primary power.", hazard: "H-02", component: "TOOL", verification: "Load retention test VT-03", status: "Planned" },
    { id: "SR-04", text: "The emergency-stop function shall achieve a stop category appropriate to the cell risk assessment.", hazard: "H-03", component: "ESTOP", verification: "Stop-time measurement VT-04", status: "Draft" }
  ],
  assurance: {
    testCaseFields: [],
    testResultFields: [],
    tests: [
      { id: "VT-01", title: "Protective-field stop validation", type: "Validation", requirement: "SR-01", objective: "Demonstrate that entry into the protective field initiates the required stop.", method: "Enter each configured field at representative approach speeds and measure the response.", expected: "Protective stop is initiated within the accepted stopping-distance envelope.", actual: "All challenged field positions initiated the protective stop.", configuration: "Cobot cell baseline B1", owner: "Validation engineer", independence: "Independent", status: "Passed", evidence: "EV-01", deviation: "" },
      { id: "VT-03", title: "Loss-of-power retention test", type: "Validation", requirement: "SR-03", objective: "Confirm workpiece retention after primary power loss.", method: "Interrupt primary power at representative payload and pose.", expected: "The workpiece remains retained without creating a secondary hazard.", actual: "", configuration: "Prototype configuration", owner: "Mechanical test engineer", independence: "Peer reviewed", status: "Ready", evidence: "", deviation: "" }
    ],
    evidence: [
      { id: "EV-01", title: "Protective stop validation report", kind: "Test report", reference: "reports/VT-01.pdf", version: "1.0", owner: "Validation engineer", status: "Approved", description: "Signed results and stopping-time measurements for VT-01." }
    ],
    deviations: [],
    changes: [],
    baselines: [
      { id: "BL-01", title: "Cobot cell baseline B1", version: "1.0", scope: "Architecture, hazards, requirements, and validation configuration", status: "Approved", approver: "Chief engineer", date: "2026-01-15", inventory: "Initial example baseline" }
    ],
    reviews: [
      { id: "RV-01", title: "Concept safety review", type: "Safety review", scope: "Hazards, architecture, and safety requirements", owner: "Safety lead", participants: "Systems, controls, mechanical, validation", decision: "Approved with actions", status: "Complete", evidence: "EV-01" }
    ],
    interfaces: [
      { id: "IF-01", title: "Scanner to safety PLC", source: "SCAN", target: "PLC", description: "Dual-channel protective-field state and diagnostic status.", owner: "Controls engineer", failureResponse: "Initiate safe stop on invalid or inconsistent interface state.", status: "Verified" }
    ],
    ram: [
      { id: "RAM-01", title: "Protective-stop availability", measure: "Operational availability", target: "≥ 99.9% during scheduled production", method: "Operational event and downtime monitoring", owner: "RAM engineer", status: "Monitoring" }
    ],
    claims: [
      { id: "CL-01", title: "Personnel are protected from unexpected robot motion", argument: "Hazards are controlled by protective-field detection, safety logic, and validated stopping performance.", evidence: "EV-01", owner: "Safety lead", status: "Supported" }
    ],
    audit: []
  },
  safetyGoals: [
    { id: "SG-01", text: "Prevent unintended robot motion when a person is present in the collaborative workspace.", asil: "ASIL D", safeState: "Controlled stop", ftti: "100 ms" },
    { id: "SG-02", text: "Prevent release of the workpiece during robot motion.", asil: "ASIL B", safeState: "Retain workpiece and stop motion", ftti: "200 ms" }
  ],
  hara: [
    { id: crypto.randomUUID(), eventId: "HE-01", hazard: "H-01", situation: "OS-01", malfunction: "The robot controller issues an unintended motion command while the operator shares the workspace.", consequence: "Collision or crushing injury to the operator.", severity: "S3", exposure: "E4", controllability: "C3", safetyGoal: "SG-01" },
    { id: crypto.randomUUID(), eventId: "HE-02", hazard: "H-02", situation: "OS-01", malfunction: "The end effector loses workpiece retention while the cobot is moving.", consequence: "The released workpiece strikes the operator.", severity: "S2", exposure: "E3", controllability: "C3", safetyGoal: "SG-02" }
  ],
  silAssessments: [
    { id: crypto.randomUUID(), assessmentId: "SIL-01", safetyFunction: "Protective stop on obstacle detection", hazard: "H-03", situation: "OS-01", hazardousEvent: "The AMR continues moving after a person enters its travel path, creating a collision or crushing hazard.", consequence: "C3", frequency: "F2", avoidance: "P2", demand: "W3", safeState: "Controlled protective stop", evidence: "Stopping-distance and protective-field validation" }
  ],
  quantitative: {
    safetyFunction: "Protective stop on obstacle detection",
    targetSil: "SIL 2",
    mode: "continuous",
    architecture: "1oo1",
    components: [
      { id: crypto.randomUUID(), component: "SCAN", role: "Obstacle detection", lambdaTotal: 2e-6, dangerousFraction: 0.4, diagnosticCoverage: 0.9, proofTestHours: 8760, channels: 1, beta: 0.05 },
      { id: crypto.randomUUID(), component: "PLC", role: "Safety logic", lambdaTotal: 1e-6, dangerousFraction: 0.3, diagnosticCoverage: 0.95, proofTestHours: 8760, channels: 1, beta: 0.05 },
      { id: crypto.randomUUID(), component: "CTRL", role: "Safe stop execution", lambdaTotal: 1.5e-6, dangerousFraction: 0.35, diagnosticCoverage: 0.9, proofTestHours: 8760, channels: 1, beta: 0.05 }
    ]
  },
  fmeda: {
    constants: [
      { symbol: "lambda_scanner", value: 2e-6, description: "Safety scanner total failure rate" },
      { symbol: "frac_safe", value: 0.35, description: "Scanner safe-failure fraction" },
      { symbol: "frac_dangerous", value: 0.4, description: "Scanner dangerous-failure fraction" },
      { symbol: "dc_scanner", value: 0.9, description: "Scanner diagnostic coverage" }
    ],
    rows: [
      { id: crypto.randomUUID(), component: "SCAN", failureMode: "Scanner output frozen occupied", localEffect: "Protective field reports an obstacle continuously", endEffect: "AMR enters a safe stop", classification: "safe", diagnostic: "Operator observation and scanner diagnostics", expression: "lambda_scanner * frac_safe" },
      { id: crypto.randomUUID(), component: "SCAN", failureMode: "Scanner output frozen clear detected by timeout", localEffect: "Protective-field intrusion may be missed until diagnostic response", endEffect: "Diagnostic initiates safe stop", classification: "dangerous_detected", diagnostic: "Cross-check and timeout monitor", expression: "lambda_scanner * frac_dangerous * dc_scanner" },
      { id: crypto.randomUUID(), component: "SCAN", failureMode: "Scanner output frozen clear not detected", localEffect: "Protective-field intrusion is not reported", endEffect: "Protective stop may fail on demand", classification: "dangerous_undetected", diagnostic: "Residual failure after scanner diagnostics", expression: "lambda_scanner * frac_dangerous * (1 - dc_scanner)" }
    ]
  },
  faultTree: {
    dsl: `fault_tree "Loss of protective stop" {
  top: TOP

  gate TOP {
    type: OR
    label: "Protective stop unavailable"
    children: [SCAN_FAIL, PLC_FAIL, CTRL_FAIL]
    layer: Layer 1
  }

  gate SCAN_FAIL {
    type: AND
    label: "Scanner channel fails dangerously"
    children: [SCAN_BLIND, SCAN_DIAG_MISSED]
    layer: Layer 1
  }

  basic SCAN_BLIND {
    label: "Scanner protective field not detected"
    component: SCAN
    layer: Layer 2
  }

  basic SCAN_DIAG_MISSED {
    label: "Scanner diagnostic does not detect blind state"
    component: SCAN
    layer: Layer 2
  }

  basic PLC_FAIL {
    label: "Safety PLC does not command safe stop"
    component: PLC
    layer: Layer 2
  }

  basic CTRL_FAIL {
    label: "Robot controller ignores safe-stop command"
    component: CTRL
    layer: Layer 3
  }
}`,
    activeLayer: "All", layerCount: 3
  },
  notepad: {
    html: "<h3>Engineering notes</h3><p>Capture raw stakeholder observations, calculations, assumptions, and early analysis ideas here.</p>",
    brainstormType: "fmea",
    brainstormRows: [
      { kind: "fmea", component: "SCAN", failureMode: "Scanner muted during setup", effect: "Protective field may not stop robot", hazard: "H-03", situation: "OS-02", severity: "9", occurrence: "2", detection: "4", action: "Review setup-mode muting logic" },
      { kind: "hara", eventId: "HE-DRAFT", hazard: "H-01", situation: "OS-03", malfunction: "Unexpected motion during jam recovery", consequence: "Operator hand caught near tooling", severity: "S3", exposure: "E3", controllability: "C2", safetyGoal: "SG-01" }
    ]
  },
  workflow: engineeringWorkflowTemplate(),
  customColumns: [{ key: "owner", label: "Owner" }],
  fmea: [
    { id: crypto.randomUUID(), component: "SCAN", failureMode: "Protective field not detected", effect: "Robot continues moving while operator enters shared workspace", hazard: "H-03", situation: "OS-01", severity: 9, occurrence: 2, detection: 3, action: "Add cyclic diagnostic monitoring", custom: { owner: "Controls" } },
    { id: crypto.randomUUID(), component: "TOOL", failureMode: "Workpiece released during motion", effect: "Released part may strike the nearby operator", hazard: "H-02", situation: "OS-01", severity: 7, occurrence: 3, detection: 4, action: "Verify retention after loss of power", custom: { owner: "Mechanical" } },
    { id: crypto.randomUUID(), component: "CTRL", failureMode: "Incorrect speed limit applied", effect: "Contact energy exceeds collaborative operation limit", hazard: "H-01", situation: "OS-02", severity: 8, occurrence: 2, detection: 3, action: "Validate mode-specific speed monitoring", custom: { owner: "Controls" } },
    { id: crypto.randomUUID(), component: "ESTOP", failureMode: "Emergency-stop contact fails open", effect: "Emergency stop demand does not reach safety PLC", hazard: "H-03", situation: "OS-03", severity: 9, occurrence: 1, detection: 2, action: "Use dual-channel monitored circuit", custom: { owner: "Electrical" } }
  ]
};
function blankWorkspace() {
  return {
    plantuml: "@startuml\n@enduml", architecture: architectureWorkspaceFromPlantUml("@startuml\n@enduml"), simulator: { seed: 1, scenarios: [], bounds: {} }, components: [], hazards: [], situations: [], requirements: [], safetyGoals: [], hara: [], silAssessments: [],
    quantitative: { safetyFunction: "", targetSil: "SIL 1", mode: "continuous", architecture: "1oo1", components: [] },
    fmeda: { constants: [], rows: [] }, faultTree: { dsl: defaultFaultTreeDsl(), activeLayer: "All", layerCount: 3 }, notepad: normalizeEngineeringNotepad({ html: "", brainstormType: "fmea", brainstormRows: [] }), workflow: engineeringWorkflowTemplate(), featureInstances: [], customColumns: [], fmea: [],
    assurance: { tests: [], testCaseFields: [], testResultFields: [], evidence: [], deviations: [], changes: [], baselines: [], reviews: [], interfaces: [], ram: [], claims: [], audit: [] }
  };
}

// Shared application context. Feature code reads the active state and commits
// changes through save() so storage and rendering stay outside feature logic.
type ProjectCollection = "workspaces" | "closedWorkspaces" | "archivedWorkspaces";
type RepositoryProjectPayload = { format: typeof PROJECT_FORMAT; version: number; workspace: FeatureRecord; collection: ProjectCollection };
type PendingProjectConflict = { projectId: string; local: RepositoryProjectPayload; current: RepositoryProjectPayload; currentRevision: number; source: "browser" | "server"; remoteAssets?: FeatureRecord[] };
type PendingServerDelete = { id: string; baseRevision: number; queuedAt: string };
type ServerSyncBaseline = { id: string; revision: number; hash: string | null; deleted: boolean };
type ServerSyncState = { version: 1; pendingDeletes: PendingServerDelete[]; baselines: ServerSyncBaseline[] };
type RecoveryRevisionAncestry = { version: 1; projects: Array<{ id: string; baseRevision: number | null }> };
let workspaceRegistry;
let serverSyncReady = false;
let legacyRecoveryAvailable = false;
let projectRepository: ProjectRepository | null = null;
let repositoryHydrated = false;
let repositorySuppressScheduling = false;
let legacyRecoveryWriteFailed = false;
const repositoryRevisions = new Map<string, number>();
const repositoryCommittedHashes = new Map<string, string>();
const repositoryPendingSnapshots = new Map<string, { payload: RepositoryProjectPayload; hash: string }>();
const repositoryCommitQueues = new Map<string, Promise<void>>();
const repositoryCommitTimers = new Map<string, ReturnType<typeof setTimeout>>();
const repositoryRetryTimers = new Map<string, ReturnType<typeof setTimeout>>();
const repositoryRetryAttempts = new Map<string, number>();
const repositoryDirtyProjects = new Set<string>();
const projectsImporting = new Set<string>();
const serverRevisions = new Map<string, number>();
const serverSyncedHashes = new Map<string, string>();
const serverPendingSnapshots = new Map<string, RepositoryProjectPayload>();
const serverSyncQueues = new Map<string, Promise<void>>();
const pendingServerDeletes = new Map<string, PendingServerDelete>();
const serverSyncBaselines = new Map<string, ServerSyncBaseline>();
const serverDeletedProjects = new Set<string>();
const serverSyncPaused = new Set<string>();
let serverSyncStateWriteQueue: Promise<void> = Promise.resolve();
const folderPendingSnapshots = new Map<string, RepositoryProjectPayload>();
const folderSyncQueues = new Map<string, Promise<void>>();
const directoryWriteQueues = new Map<string, Promise<void>>();
let pendingProjectConflict: PendingProjectConflict | null = null;
restoreServerSyncRecovery();
let state = load();
let activeNotepadCell: HTMLTableCellElement | null = null;
let notepadSaveTimer: ReturnType<typeof setTimeout>;
let notepadStatusTimer: ReturnType<typeof setTimeout>;
let notepadDirty = false;
let engineeringNotesEditor: EngineeringNotesEditor | null = null;
let activeNotesInstanceId = "";
let suppressNotesEditorChange = false;
let pendingNoteFigureFile: File | null = null;
let activeTestTab = "cases";
let editedTestSteps: FeatureRecord[] = [];
let activeTestFieldScope = "case";
let activeTestRunStartedAt = "";
let editedStageToolIds: string[] = [];
let newProjectStructure: FeatureRecord[] = [];
let pendingStructureDeletion: FeatureRecord | null = null;
let pendingWorkflowLink: { editor: HTMLElement; range: Range | null } | null = null;
let faultTreeZoom = 1;
let faultTreeSearch = "";
let faultTreeCutSetLimit = 25;
let faultTreeEditorLayer = "All";
let architectureSelectedId = "";
let architectureSelectedIds = new Set<string>();
let architectureActiveHandle: DiagramRelationshipHandle | null = null;
let architectureActiveHandleRelationshipId = "";
let architectureKeyboardNudgeTimer: ReturnType<typeof setTimeout> | null = null;
let architectureKeyboardNudgeTarget = "";
let architectureSelectedConstraintId = "";
let architectureZoom = 1;
let detachedArchitectureZoom = 1;
let architectureInteractionStage: HTMLElement | null = null;
let architectureInteractionZoom = 1;
let architecturePaneSizes = (() => {
  try { return { palette: 210, inspector: 280, ...JSON.parse(localStorage.getItem("asasbits-architecture-pane-sizes") || "{}") }; }
  catch { return { palette: 210, inspector: 280 }; }
})();
let architectureHistory = [];
let architectureFuture = [];
let architecturePaletteGroup = "Structural";
let architectureConnectorKind = "dependency";
let architectureInspectorEditing = false;
let architectureInspectorRenderTimer: ReturnType<typeof setTimeout>;
let architectureRichTextSession: { fieldId: string; range: Range | null; originalHtml: string; historyRemembered: boolean } | null = null;
let architectureSourceTimer: ReturnType<typeof setTimeout>;
let architectureSavedTimer: ReturnType<typeof setTimeout>;
let architectureDrag: { id: string; pointerId: number; startX: number; startY: number; x: number; y: number; originalParentId: string; positions: Record<string, { x: number; y: number }>; latestX: number; latestY: number; moved: boolean; remembered: boolean; bypassSnap: boolean; frame: number; viewport: { minX: number; minY: number; width: number; height: number } } | null = null;
let architectureResize: { id: string; pointerId: number; handle: string; start: { x: number; y: number }; original: { x: number; y: number; width: number; height: number }; lockAspectRatio: boolean; moved: boolean; remembered: boolean; viewport: { minX: number; minY: number; width: number; height: number } } | null = null;
let architectureConnection: { pointerId: number; relationshipId: string; endpoint: "source" | "target"; fixedElementId: string; fixedSide: string; fixedOffset: number; point: { x: number; y: number }; targetId: string; targetSide: string; targetOffset: number; moved: boolean; frame: number; viewport: { minX: number; minY: number; width: number; height: number } } | null = null;
let architectureWaypointDrag: { pointerId: number; relationshipId: string; index: number; moved: boolean } | null = null;
let architectureMarquee: { pointerId: number; start: { x: number; y: number }; current: { x: number; y: number }; additive: boolean; moved: boolean } | null = null;
let architectureClipboard: FeatureRecord | null = null;
let architectureSuppressClick = false;
let architectureSelectionHandledByPointer = false;
let architecturePointerSelectionWasGroup = false;
let architectureLastCanvasActivation = { token: "", at: 0 };
let architectureVerification: VerificationReport | null = null;
let simulationModel: BehaviorModel | null = null;
let simulationState: SimulationState | null = null;
let simulationDiagnostics: any[] = [];
let simulationRunning = false;
let simulationTimer: ReturnType<typeof setTimeout> | null = null;
type SimulationPlaybackMode = "idle" | "ready" | "running" | "paused" | "awaiting-choice" | "complete" | "blocked" | "invalid" | "unavailable";
let simulationPlayback: {
  mode: SimulationPlaybackMode; speed: number; diagramId: string; traversedRelationshipId: string;
  completedRelationshipIds: string[]; eligibleBranchIds: string[]; selectedBranchId: string; changedData: string[]; message: string;
} = { mode: "idle", speed: 1, diagramId: "", traversedRelationshipId: "", completedRelationshipIds: [], eligibleBranchIds: [], selectedBranchId: "", changedData: [], message: "" };

// Shared DOM and presentation helpers.
const $ = <T extends Element = any>(selector: string, parent: ParentNode = document): T => parent.querySelector(selector) as T;
const $$ = <T extends Element = HTMLElement>(selector: string, parent: ParentNode = document): T[] => [...parent.querySelectorAll<T>(selector)];
const esc = (value = "") => String(value).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[char]);
type FeatureRecord = Record<string, any>;
type UniqueIdentifierOptions = { field?: string; ignoreField?: string; ignoreValue?: string };
type FmedaTotals = Record<"safe" | "dangerous_detected" | "dangerous_undetected" | "no_effect" | "total", number> & {
  diagnosticCoverage: number;
  safeFailureFraction: number;
};
type FaultTreeNode = { id: string; kind: "top" | "gate" | "basic"; gate?: string; label: string; children: string[]; component?: string; layer: string; line: number };
type FaultTreeModel = { top: string; nodes: Map<string, FaultTreeNode>; layers: string[]; warnings: string[] };
const eventElement = (event: Event): Element => event.target instanceof Element ? event.target : document.documentElement;
const formValues = (form: HTMLFormElement): Record<string, string> => Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, String(value)]));
const itemBy = (group, id) => state[group].find(item => item.id === id);
const rpn = row => Number(row.severity) * Number(row.occurrence) * Number(row.detection);
const riskClass = score => score >= 100 ? "high" : score >= 40 ? "medium" : "low";
const asilClass = asil => `asil-${asil.replace("ASIL ", "").toLowerCase()}`;

function richTextValue(value: any) {
  const source = typeof value === "object" && value ? value.html || value.plainText || "" : String(value || "");
  const escapeText = text => String(text).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[char]);
  const html = sanitizeWorkflowRichHtml(/<\/?[a-z][\s\S]*>/i.test(source) ? source : source.split(/\n{2,}/).map(part => `<p>${escapeText(part).replace(/\n/g, "<br>")}</p>`).join(""));
  const body = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html").body;
  return { html, plainText: String(body.textContent || "").replace(/\s+/g, " ").trim() };
}
function richPlain(value: any) { return richTextValue(value).plainText; }
function richHtml(value: any) { return richTextValue(value).html; }
function ownedFeatureData(workspace, featureId) {
  const values = {
    notepad: () => structuredClone(workspace.notepad),
    sil: () => structuredClone(workspace.silAssessments),
    quantitative: () => structuredClone(workspace.quantitative),
    fmeda: () => structuredClone(workspace.fmeda),
    "fault-tree": () => structuredClone(workspace.faultTree),
    hara: () => ({ rows: structuredClone(workspace.hara), safetyGoals: structuredClone(workspace.safetyGoals), template: structuredClone(workspace.haraTemplate || { fields: [] }) }),
    fmea: () => ({ rows: structuredClone(workspace.fmea), customColumns: structuredClone(workspace.customColumns) })
  };
  return values[featureId]?.();
}
function applyOwnedFeatureData(workspace, featureId, data) {
  if (featureId === "notepad") workspace.notepad = structuredClone(data);
  if (featureId === "sil") workspace.silAssessments = structuredClone(data);
  if (featureId === "quantitative") workspace.quantitative = structuredClone(data);
  if (featureId === "fmeda") workspace.fmeda = structuredClone(data);
  if (featureId === "fault-tree") workspace.faultTree = structuredClone(data);
  if (featureId === "hara") { workspace.hara = structuredClone(data.rows || []); workspace.safetyGoals = structuredClone(data.safetyGoals || []); workspace.haraTemplate = structuredClone(data.template || { fields: [] }); }
  if (featureId === "fmea") { workspace.fmea = structuredClone(data.rows || []); workspace.customColumns = structuredClone(data.customColumns || []); }
}
function featureInstanceById(id, workspace = state) { return workspace.featureInstances?.find(instance => instance.id === id); }
function activeFeatureInstance(featureId, workspace = state) {
  const activeId = workspace.workflow?.activeFeatureInstanceIds?.[featureId];
  return featureInstanceById(activeId, workspace) || workspace.featureInstances?.find(instance => instance.featureId === featureId);
}
function syncActiveFeatureInstances(workspace = state) {
  if (!workspace?.featureInstances) return;
  for (const featureId of OWNED_FEATURE_IDS) {
    const instance = activeFeatureInstance(featureId, workspace);
    if (instance) instance.data = ownedFeatureData(workspace, featureId);
  }
}
function activateFeatureInstance(instanceId) {
  const instance = featureInstanceById(instanceId);
  if (!instance) return null;
  flushActiveEditors();
  if (instance.featureId === "notepad") { clearTimeout(notepadSaveTimer); notepadDirty = false; }
  syncActiveFeatureInstances();
  state.workflow.activeFeatureInstanceIds[instance.featureId] = instance.id;
  if (instance.storageMode === "owned") applyOwnedFeatureData(state, instance.featureId, instance.data);
  if (instance.featureId === "notepad") { state.notepad = normalizeEngineeringNotepad(state.notepad); activeNotesInstanceId = ""; }
  return instance;
}
function phaseForFeatureInstance(instanceId, preferredPhaseId = "") {
  return state.workflow.phases.find(phase => phase.id === preferredPhaseId && phase.featureInstanceIds?.includes(instanceId)) || state.workflow.phases.find(phase => phase.featureInstanceIds?.includes(instanceId));
}
const RECENT_FEATURE_LIMIT = 8;
function recordFeatureVisit(instance, phaseId = "") {
  if (!instance) return;
  const recent = Array.isArray(state.workflow.recentFeatures) ? state.workflow.recentFeatures : [];
  const prior = recent.find(item => item.featureInstanceId === instance.id);
  const phase = phaseForFeatureInstance(instance.id, phaseId || prior?.phaseId || "");
  state.workflow.recentFeatures = [{ featureInstanceId: instance.id, phaseId: phase?.id || "", lastVisitedAt: new Date().toISOString(), visitCount: Math.max(0, Number(prior?.visitCount) || 0) + 1 }, ...recent.filter(item => item.featureInstanceId !== instance.id)].slice(0, RECENT_FEATURE_LIMIT);
  persistState();
}
function recentFeatureTargets(limit = 5) {
  return (state.workflow?.recentFeatures || []).map(entry => {
    const instance = featureInstanceById(entry.featureInstanceId);
    if (!instance) return null;
    return { entry, instance, phase: phaseForFeatureInstance(instance.id, entry.phaseId) || null };
  }).filter(Boolean).slice(0, limit);
}
function reconcileDeletedFeatureInstances(deletedIds: string[]) {
  for (const featureId of OWNED_FEATURE_IDS) {
    if (!deletedIds.includes(state.workflow.activeFeatureInstanceIds[featureId])) continue;
    const replacement = state.featureInstances.find(instance => instance.featureId === featureId && !deletedIds.includes(instance.id));
    state.workflow.activeFeatureInstanceIds[featureId] = replacement?.id || "";
    if (replacement) applyOwnedFeatureData(state, featureId, replacement.data);
  }
}

// Validation and migration boundary for stored and imported project data.
function migrateWorkspace(workspace: any, defaults: any = blankWorkspace()) {
  const needsLegacyArchitectureMigration = !workspace.architecture?.diagrams?.length;
  for (const [key, value] of Object.entries(defaults)) workspace[key] ??= structuredClone(value);
  for (const [key, value] of Object.entries(defaults.assurance)) workspace.assurance[key] ??= structuredClone(value);
  if (needsLegacyArchitectureMigration) workspace.architecture = architectureWorkspaceFromPlantUml(workspace.plantuml || "@startuml\n@enduml");
  normalizeArchitectureWorkspace(workspace.architecture);
  workspace.architecture.diagrams.forEach(diagram => {
    normalizeLegacyInterfaceConnectors(diagram);
    const legacyConstraints = diagram.elements?.filter(element => element.kind === "constraint") || [];
    diagram.elements?.filter(element => element.kind !== "constraint").forEach(element => { element.properties ||= {}; element.properties.constraints ??= []; });
    diagram.properties ||= {}; diagram.properties.constraints ??= [];
    legacyConstraints.forEach(element => {
      const rule = { id: element.id || crypto.randomUUID(), name: element.name || "Constraint", assertion: element.properties?.assertion || "", severity: element.properties?.severity || "error", message: element.properties?.message || "" };
      const target = diagram.elements.find(candidate => String(candidate.taggedValues?.alias || "") === String(element.properties?.appliesTo || ""));
      if (target) target.properties.constraints.push(rule); else diagram.properties.constraints.push(rule);
    });
    if (legacyConstraints.length) {
      const removed = new Set(legacyConstraints.map(element => element.id));
      diagram.elements = diagram.elements.filter(element => !removed.has(element.id));
      diagram.modelElementIds = (diagram.modelElementIds || []).filter(id => !removed.has(id));
      diagram.relationships = (diagram.relationships || []).filter(rel => !removed.has(rel.source) && !removed.has(rel.target));
      diagram.source = serializeArchitectureDsl(diagram, { includeMetadata: false });
    } else diagram.source ||= serializeArchitectureDsl(diagram, { includeMetadata: false });
  });
  normalizeArchitectureWorkspace(workspace.architecture);
  const primaryDiagram = workspace.architecture.diagrams.find(diagram => diagram.id === workspace.architecture.primaryDiagramId);
  if (primaryDiagram) workspace.components = architectureComponentsFromDiagram(primaryDiagram);
  workspace.simulator ??= structuredClone(defaults.simulator || { seed: 1, scenarios: [], bounds: {} });
  workspace.simulator.seed = Number(workspace.simulator.seed) || 1;
  workspace.simulator.scenarios ??= [];
  workspace.simulator.bounds ??= {};
  workspace.hazards.forEach(hazard => {
    hazard.status ??= "Open"; hazard.owner ??= ""; hazard.control ??= ""; hazard.residualRisk ??= ""; hazard.closureEvidence ??= "";
  });
  const legacyFeatureModel = !Array.isArray(workspace.featureInstances);
  workspace.featureInstances = legacyFeatureModel ? [] : workspace.featureInstances;
  for (const featureId of legacyFeatureModel ? ASSIGNABLE_FEATURE_IDS : []) {
    if (!workspace.featureInstances.some(instance => instance.featureId === featureId)) {
      workspace.featureInstances.push({ id: crypto.randomUUID(), featureId, name: FEATURE_DEFAULT_NAMES[featureId], storageMode: OWNED_FEATURE_IDS.has(featureId) ? "owned" : "shared", ...(OWNED_FEATURE_IDS.has(featureId) ? { data: ownedFeatureData(workspace, featureId) } : {}) });
    }
  }
  workspace.notepad = normalizeEngineeringNotepad(workspace.notepad);
  workspace.featureInstances.filter(instance => instance.featureId === "notepad" && instance.storageMode === "owned").forEach(instance => {
    instance.data = normalizeEngineeringNotepad(instance.data);
  });
  workspace.workflow.activeFeatureInstanceIds ||= {};
  for (const featureId of ASSIGNABLE_FEATURE_IDS) workspace.workflow.activeFeatureInstanceIds[featureId] ||= workspace.featureInstances.find(instance => instance.featureId === featureId)?.id;
  const assignedTools = new Set();
  workspace.workflow.phases.forEach(phase => {
    if (!Array.isArray(phase.toolIds)) {
      phase.toolIds = workspace.workflow.activities.filter(activity => activity.phaseId === phase.id).map(activity => activity.analysis).filter(Boolean).filter(toolId => !assignedTools.has(toolId) && assignedTools.add(toolId));
    }
    phase.toolIds = [...new Set(phase.toolIds.filter(toolId => typeof toolId === "string"))];
    if (!Array.isArray(phase.featureInstanceIds)) phase.featureInstanceIds = phase.toolIds.map(toolId => workspace.featureInstances.find(instance => instance.featureId === toolId)?.id).filter(Boolean);
    phase.featureInstanceIds = [...new Set(phase.featureInstanceIds.filter(id => workspace.featureInstances.some(instance => instance.id === id)))];
    delete phase.toolIds;
  });
  workspace.workflow.activities.forEach(activity => {
    activity.predecessor ??= "";
    for (const key of ["objective", "inputs", "outputs", "safetyCheckpoint", "completionCriteria", "evidence"]) activity[key] = richTextValue(activity[key]);
  });
  workspace.workflow.activities = workspace.workflow.activities.filter(activity => !(activity.title === "Define system purpose and boundary" && activity.analysis === "architecture" && richPlain(activity.objective) === "Agree what the system must achieve, what is inside its boundary, and which lifecycle stages are in scope."));
  const legacyRecent = workspace.workflow.lastWorked ? [{ featureInstanceId: workspace.workflow.lastWorked.featureInstanceId, phaseId: workspace.workflow.lastWorked.phaseId, lastVisitedAt: workspace.workflow.lastWorked.updatedAt, visitCount: 1 }] : [];
  const recentIds = new Set();
  workspace.workflow.recentFeatures = (Array.isArray(workspace.workflow.recentFeatures) ? workspace.workflow.recentFeatures : legacyRecent).filter(entry => {
    if (!workspace.featureInstances.some(instance => instance.id === entry?.featureInstanceId) || recentIds.has(entry.featureInstanceId)) return false;
    recentIds.add(entry.featureInstanceId); return true;
  }).map(entry => {
    const phase = workspace.workflow.phases.find(item => item.id === entry.phaseId && item.featureInstanceIds?.includes(entry.featureInstanceId)) || workspace.workflow.phases.find(item => item.featureInstanceIds?.includes(entry.featureInstanceId));
    return { featureInstanceId: entry.featureInstanceId, phaseId: phase?.id || "", lastVisitedAt: entry.lastVisitedAt || new Date().toISOString(), visitCount: Math.max(1, Number(entry.visitCount) || 1) };
  }).slice(0, RECENT_FEATURE_LIMIT);
  delete workspace.workflow.lastWorked;
  workspace.workflow.phases.forEach(phase => { phase.purpose = richTextValue(phase.purpose); });
  workspace.haraTemplate ??= { fields: [] };
  workspace.haraTemplate.fields = Array.isArray(workspace.haraTemplate.fields) ? workspace.haraTemplate.fields : [];
  workspace.hara.forEach(row => row.custom ??= {});
  // Layer selection is a transient review filter; every project opens at the complete tree.
  workspace.faultTree.activeLayer = "All";
  workspace.faultTree.layerCount = Number.isInteger(workspace.faultTree.layerCount) && workspace.faultTree.layerCount >= 1 && workspace.faultTree.layerCount <= 12 ? workspace.faultTree.layerCount : 3;
  workspace.faultTree.dsl ??= defaultFaultTreeDsl();
  workspace.notepad.brainstormRows.forEach(row => row.id ??= crypto.randomUUID());
  workspace.assurance.testCaseFields ??= [];
  workspace.assurance.testResultFields ??= [];
  workspace.assurance.tests.forEach(test => {
    test.lifecycleStatus ??= ["Draft", "Ready"].includes(test.status) ? test.status : "Ready";
    test.priority ??= "Medium";
    test.preconditions ??= "";
    test.testData ??= "";
    test.postconditions ??= "";
    test.estimatedDuration ??= "";
    test.automation ??= "Manual";
    test.custom ??= {};
    test.steps ??= [{ id: crypto.randomUUID(), action: test.method || test.objective || "Perform the verification or validation activity.", expected: test.expected || "Acceptance criteria are satisfied." }];
    test.executions ??= [];
    if (!test.executions.length && ["Passed", "Failed", "Blocked"].includes(test.status)) {
      test.executions.push({
        id: `${test.id}-RUN-001`, runNumber: 1, tester: test.owner || "", startedAt: "", completedAt: "",
        configuration: test.configuration || "", baseline: "", comments: "", evidence: test.evidence || "", deviation: test.deviation || "",
        calculatedOutcome: test.status, outcome: test.status, overrideRationale: "", custom: {},
        stepResults: test.steps.map(step => ({ stepId: step.id, outcome: test.status, actual: test.actual || "", notes: "", evidence: test.evidence || "", deviation: test.deviation || "" }))
      });
    }
  });
  return workspace;
}
function validateNumber(value, label, { min = -Infinity, max = Infinity, integer = false } = {}) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < min || number > max || (integer && !Number.isInteger(number))) throw new Error(`${label} must be ${integer ? "an integer " : ""}between ${min} and ${max}.`);
  return number;
}
function requireValue(value, label) { const text = String(value ?? "").trim(); if (!text) throw new Error(`${label} is required.`); return text; }
function requireIdentifier(value, label) { const text = requireValue(value, label); if (!/^[A-Za-z][A-Za-z0-9_.-]*$/.test(text)) throw new Error(`${label} must start with a letter and use only letters, numbers, ".", "_" or "-".`); return text; }
function requireSymbol(value, label) { const text = requireValue(value, label); if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(text)) throw new Error(`${label} must use letters, numbers, or "_" and cannot start with a number.`); return text; }
function requireEnum(value, label, allowed) { if (!allowed.includes(value)) throw new Error(`${label} must be one of: ${allowed.join(", ")}.`); return value; }
function sameIdentifier(left, right) { return String(left ?? "").trim().toLowerCase() === String(right ?? "").trim().toLowerCase(); }
function requireUniqueIdentifier(items, value, label, { field = "id", ignoreField, ignoreValue }: UniqueIdentifierOptions = {}) {
  if (items.some(item => sameIdentifier(item[field], value) && (!ignoreField || !sameIdentifier(item[ignoreField], ignoreValue)))) throw new Error(`${label} "${value}" already exists.`);
  return value;
}
function validateIdentifierCollection(items, field, label) {
  const seen = new Set();
  items?.forEach(item => {
    const identifier = requireIdentifier(item[field], label);
    const normalized = identifier.toLowerCase();
    if (seen.has(normalized)) throw new Error(`${label} "${identifier}" is duplicated.`);
    seen.add(normalized);
  });
}
function validateWorkspaceData(data) {
  if (!data || typeof data !== "object") throw new Error("Workspace data must be a JSON object.");
  for (const key of ["components", "hazards", "situations", "requirements", "safetyGoals", "hara", "silAssessments", "fmea"]) if (data[key] !== undefined && !Array.isArray(data[key])) throw new Error(`Workspace field "${key}" must be an array.`);
  if (data.quantitative !== undefined && (!data.quantitative || typeof data.quantitative !== "object" || !Array.isArray(data.quantitative.components))) throw new Error('Workspace field "quantitative.components" must be an array.');
  if (data.fmeda !== undefined && (!data.fmeda || typeof data.fmeda !== "object" || !Array.isArray(data.fmeda.constants) || !Array.isArray(data.fmeda.rows))) throw new Error('Workspace FMEDA fields must be arrays.');
  if (data.faultTree !== undefined && (!data.faultTree || typeof data.faultTree !== "object" || typeof data.faultTree.dsl !== "string")) throw new Error("Workspace fault tree DSL must be text.");
  if (data.architecture !== undefined && (!data.architecture || typeof data.architecture !== "object" || !Array.isArray(data.architecture.diagrams))) throw new Error("Workspace architecture diagrams must be an array.");
  if (data.notepad !== undefined && (!data.notepad || typeof data.notepad !== "object" || !Array.isArray(data.notepad.brainstormRows))) throw new Error("Workspace notepad brainstorming rows must be an array.");
  if (data.workflow !== undefined && (!data.workflow || typeof data.workflow !== "object" || !Array.isArray(data.workflow.phases) || !Array.isArray(data.workflow.activities))) throw new Error("Workspace workflow phases and activities must be arrays.");
  if (data.featureInstances !== undefined && !Array.isArray(data.featureInstances)) throw new Error("Workspace feature instances must be an array.");
  if (data.assurance !== undefined && (!data.assurance || typeof data.assurance !== "object" || ["tests", "evidence", "deviations", "changes", "baselines", "reviews", "interfaces", "ram", "claims", "audit"].some(key => !Array.isArray(data.assurance[key])))) throw new Error("Workspace lifecycle assurance fields must be arrays.");
  validateIdentifierCollection(data.components, "id", "Component identifier");
  validateIdentifierCollection(data.hazards, "id", "Hazard identifier");
  validateIdentifierCollection(data.situations, "id", "Situation identifier");
  validateIdentifierCollection(data.requirements, "id", "Requirement identifier");
  validateIdentifierCollection(data.safetyGoals, "id", "Safety-goal identifier");
  validateIdentifierCollection(data.hara, "eventId", "Hazardous-event identifier");
  validateIdentifierCollection(data.silAssessments, "assessmentId", "SIL-assessment identifier");
  const featureInstanceIds = new Set<string>();
  (data.featureInstances || []).forEach(instance => { const id = requireValue(instance.id, "Feature-instance identifier"); if (featureInstanceIds.has(id)) throw new Error(`Feature-instance identifier "${id}" is duplicated.`); featureInstanceIds.add(id); });
  const phaseNames = new Set<string>();
  (data.workflow?.phases || []).forEach(phase => { const name = requireValue(phase.name, "Phase name"); const key = name.toLowerCase(); if (phaseNames.has(key)) throw new Error(`Phase name "${name}" is duplicated.`); phaseNames.add(key); });
  (data.featureInstances || []).forEach(instance => {
    requireEnum(instance.featureId, "Feature type", ASSIGNABLE_FEATURE_IDS);
    requireEnum(instance.storageMode, "Feature storage mode", ["owned", "shared"]);
    requireValue(instance.name, "Feature instance name");
    if (instance.storageMode === "owned" && instance.data === undefined) throw new Error(`Feature instance "${instance.name}" is missing its data.`);
    if ((data.featureInstances || []).some(other => other !== instance && other.featureId === instance.featureId && sameIdentifier(other.name, instance.name))) throw new Error(`Feature instance name "${instance.name}" is duplicated for ${instance.featureId}.`);
  });
  data.workflow?.phases?.forEach(phase => { if (phase.featureInstanceIds !== undefined && !Array.isArray(phase.featureInstanceIds)) throw new Error(`Phase "${phase.name}" feature links must be an array.`); });
  if (data.assurance) {
    for (const [key, label] of [["tests", "Test"], ["evidence", "Evidence"], ["deviations", "Deviation"], ["changes", "Change"], ["baselines", "Baseline"], ["reviews", "Review"], ["interfaces", "Interface"], ["ram", "RAM objective"], ["claims", "Claim"]]) validateIdentifierCollection(data.assurance[key], "id", `${label} identifier`);
    for (const [key, label] of [["testCaseFields", "Test-case field"], ["testResultFields", "Test-result field"]]) {
      if (data.assurance[key] !== undefined && !Array.isArray(data.assurance[key])) throw new Error(`${label} definitions must be an array.`);
      validateIdentifierCollection(data.assurance[key] || [], "key", `${label} key`);
      data.assurance[key]?.forEach(field => {
        requireEnum(field.type, `${label} type`, ["text", "textarea", "number", "date", "checkbox", "select"]);
        if (field.type === "select" && !Array.isArray(field.options)) throw new Error(`${label} select options must be an array.`);
      });
    }
    data.assurance.tests.forEach(test => {
      if (test.steps !== undefined && !Array.isArray(test.steps)) throw new Error(`Test "${test.id}" steps must be an array.`);
      if (test.executions !== undefined && !Array.isArray(test.executions)) throw new Error(`Test "${test.id}" executions must be an array.`);
      validateIdentifierCollection(test.executions || [], "id", `Execution identifier for ${test.id}`);
      test.executions?.forEach(execution => {
        requireEnum(execution.outcome, "Test execution outcome", ["Not run", "In progress", "Passed", "Failed", "Blocked", "Not applicable"]);
        if (!Array.isArray(execution.stepResults)) throw new Error(`Execution "${execution.id}" step results must be an array.`);
      });
    });
  }
  data.fmea?.forEach(row => { validateNumber(row.severity, "FMEA severity", { min: 1, max: 10, integer: true }); validateNumber(row.occurrence, "FMEA occurrence", { min: 1, max: 10, integer: true }); validateNumber(row.detection, "FMEA detection", { min: 1, max: 10, integer: true }); });
  data.hara?.forEach(row => { requireEnum(row.severity, "HARA severity", ["S0", "S1", "S2", "S3"]); requireEnum(row.exposure, "HARA exposure", ["E0", "E1", "E2", "E3", "E4"]); requireEnum(row.controllability, "HARA controllability", ["C0", "C1", "C2", "C3"]); });
  data.silAssessments?.forEach(row => { requireEnum(row.consequence, "SIL consequence", ["C1", "C2", "C3", "C4"]); requireEnum(row.frequency, "SIL frequency", ["F1", "F2"]); requireEnum(row.avoidance, "SIL avoidance", ["P1", "P2"]); requireEnum(row.demand, "SIL demand", ["W1", "W2", "W3"]); });
  if (data.quantitative) { requireEnum(data.quantitative.targetSil, "Target SIL", ["SIL 1", "SIL 2", "SIL 3", "SIL 4"]); requireEnum(data.quantitative.mode, "Quantitative mode", ["continuous", "low"]); requireEnum(data.quantitative.architecture, "Quantitative architecture", ["1oo1", "1oo2"]); }
  data.quantitative?.components?.forEach(row => { validateNumber(row.lambdaTotal, "Total failure rate", { min: 0 }); validateNumber(row.dangerousFraction, "Dangerous fraction", { min: 0, max: 1 }); validateNumber(row.diagnosticCoverage, "Diagnostic coverage", { min: 0, max: 1 }); validateNumber(row.proofTestHours, "Proof-test interval", { min: Number.EPSILON }); validateNumber(row.channels, "Channels", { min: 1, max: 2, integer: true }); validateNumber(row.beta, "Common-cause beta", { min: 0, max: 1 }); });
  data.fmeda?.constants?.forEach(item => { requireSymbol(item.symbol, "FMEDA symbol"); validateNumber(item.value, "FMEDA constant", { min: 0 }); });
  data.fmeda?.rows?.forEach(row => requireEnum(row.classification, "FMEDA classification", ["safe", "dangerous_detected", "dangerous_undetected", "no_effect"]));
  if (data.notepad?.brainstormType) requireEnum(data.notepad.brainstormType, "Notepad brainstorm type", ["fmea", "hara"]);
  data.workflow?.activities?.forEach(activity => requireEnum(activity.status, "Workflow activity status", ["Not started", "In progress", "Complete"]));
  return migrateWorkspace(data);
}
function handleFormError(error) { alert(error.message); }
function handleStructuredFormError(form: HTMLFormElement, error) {
  let message = form.querySelector<HTMLElement>(".structured-form-error");
  if (!message) { message = document.createElement("div"); message.className = "structured-form-error"; message.setAttribute("role", "alert"); form.querySelector(".dialog-actions")?.before(message); }
  message.textContent = error.message || "Review the highlighted information and try again.";
  form.querySelector<HTMLElement>("input:invalid, textarea:invalid, select:invalid, [contenteditable]")?.focus();
}

// Workspace feature: lifecycle, browser persistence, and portable project files.
function workspaceId() { return `workspace-${crypto.randomUUID()}`; }
function normalizeWorkspaceRecord(workspace) {
  const now = new Date().toISOString();
  workspace.name = String(workspace.name || "Imported safety workspace").trim();
  workspace.description = String(workspace.description || "");
  workspace.owner = String(workspace.owner || "");
  workspace.status = PROJECT_STATUSES.includes(workspace.status) ? workspace.status : "Planning";
  workspace.templateId = String(workspace.templateId || "legacy");
  workspace.createdAt ||= workspace.updatedAt || now;
  workspace.updatedAt ||= now;
  workspace.checkpoints = Array.isArray(workspace.checkpoints) ? workspace.checkpoints.slice(0, 20) : [];
  return workspace;
}
function allWorkspaceRecords() {
  return [...(workspaceRegistry.workspaces || []), ...(workspaceRegistry.archivedWorkspaces || []), ...(workspaceRegistry.closedWorkspaces || [])];
}
function requestedWorkspaceId() { return new URLSearchParams(location.search).get("workspace"); }
function requestedView() {
  const view = new URLSearchParams(location.search).get("view");
  if (view === "simulation") return "architecture";
  return featureById(view)?.id || "overview";
}
function activeView() {
  const item = document.querySelector<HTMLElement>("#main-nav .nav-item.active");
  return item?.dataset.view || item?.dataset.primaryView || item?.dataset.workflowView || "overview";
}
function updateBrowserLocation(workspace, view, mode = "replace") {
  if (location.protocol === "file:") return;
  const url = new URL(location.href);
  url.searchParams.set("workspace", workspace);
  url.searchParams.set("view", view);
  history[mode === "push" ? "pushState" : "replaceState"]({ workspace, view }, "", url);
}
function activeWorkspaceId() { return sessionStorage.getItem(ACTIVE_WORKSPACE_KEY) || localStorage.getItem(ACTIVE_WORKSPACE_KEY); }
function setActiveWorkspaceId(id, historyMode: string | false = "replace") {
  sessionStorage.setItem(ACTIVE_WORKSPACE_KEY, id);
  if (historyMode) updateBrowserLocation(id, activeView(), historyMode);
}
function tabWorkspaceIds() {
  const available = new Set(workspaceRegistry.workspaces.map(workspace => workspace.id));
  const stored = sessionStorage.getItem(TAB_WORKSPACES_KEY) || sessionStorage.getItem(LEGACY_TAB_WORKSPACES_KEY);
  let ids = stored ? JSON.parse(stored) : [];
  if (!stored) {
    const requested = requestedWorkspaceId();
    ids = requested && available.has(requested) ? [requested] : workspaceRegistry.workspaces.map(workspace => workspace.id);
  }
  ids = ids.filter(id => available.has(id));
  sessionStorage.setItem(TAB_WORKSPACES_KEY, JSON.stringify(ids));
  return ids;
}
function setTabWorkspaceIds(ids) {
  const unique = [...new Set(ids)];
  sessionStorage.setItem(TAB_WORKSPACES_KEY, JSON.stringify(unique));
  return unique;
}
function openWorkspaceInTab(id) {
  if (!workspaceRegistry.workspaces.some(workspace => workspace.id === id)) return;
  setTabWorkspaceIds([...tabWorkspaceIds(), id]);
}
function tabWorkspaces() {
  const openIds = new Set(tabWorkspaceIds());
  return workspaceRegistry.workspaces.filter(workspace => openIds.has(workspace.id));
}
function refreshWorkspaceRegistry() {
  // Once IndexedDB is hydrated, BroadcastChannel events carry both project data
  // and its CAS revision. Re-reading the shared recovery journal here could make
  // another tab's project visible before its matching revision ancestry arrives.
  if (!repositoryHydrated) {
    const stored = localStorage.getItem(WORKSPACES_KEY);
    if (stored) {
      try {
        const parsed = JSON.parse(stored);
        if (parsed && Array.isArray(parsed.workspaces)) workspaceRegistry = parsed;
      } catch {
        try { localStorage.setItem(WORKSPACES_RECOVERY_KEY, stored); } catch { /* Preserve the in-memory registry if recovery storage is also unavailable. */ }
      }
    }
  }
  workspaceRegistry.closedWorkspaces ??= [];
  workspaceRegistry.version = PROJECT_VERSION;
  workspaceRegistry.archivedWorkspaces ??= [];
  workspaceRegistry.workspaces = workspaceRegistry.workspaces.map(normalizeWorkspaceRecord);
  workspaceRegistry.archivedWorkspaces = workspaceRegistry.archivedWorkspaces.map(normalizeWorkspaceRecord);
}
function load() {
  const storedRegistry = localStorage.getItem(WORKSPACES_KEY);
  let validStoredRegistry = false;
  try {
    workspaceRegistry = storedRegistry ? JSON.parse(storedRegistry) : { version: PROJECT_VERSION, workspaces: [], closedWorkspaces: [], archivedWorkspaces: [] };
    validStoredRegistry = Boolean(storedRegistry && workspaceRegistry && Array.isArray(workspaceRegistry.workspaces));
    if (!workspaceRegistry || !Array.isArray(workspaceRegistry.workspaces)) throw new Error("The legacy project registry is invalid.");
  }
  catch {
    if (storedRegistry) try { localStorage.setItem(WORKSPACES_RECOVERY_KEY, storedRegistry); } catch { /* Recovery remains best effort. */ }
    workspaceRegistry = { version: PROJECT_VERSION, workspaces: [], closedWorkspaces: [], archivedWorkspaces: [] };
  }
  workspaceRegistry.closedWorkspaces ??= [];
  workspaceRegistry.version = PROJECT_VERSION;
  workspaceRegistry.archivedWorkspaces ??= [];
  workspaceRegistry.workspaces = workspaceRegistry.workspaces.map(normalizeWorkspaceRecord);
  workspaceRegistry.archivedWorkspaces = workspaceRegistry.archivedWorkspaces.map(normalizeWorkspaceRecord);
  const legacy = localStorage.getItem(STORAGE_KEY);
  legacyRecoveryAvailable = validStoredRegistry || Boolean(legacy);
  if (!workspaceRegistry.workspaces.length) {
    workspaceRegistry.workspaces.push(normalizeWorkspaceRecord({ id: workspaceId(), name: "Untitled safety project", templateId: legacy ? "legacy" : "cobot", data: migrateWorkspace(legacy ? JSON.parse(legacy) : structuredClone(seed), seed) }));
  }
  let activeId = requestedWorkspaceId() || activeWorkspaceId();
  if (!workspaceRegistry.workspaces.some(workspace => workspace.id === activeId)) activeId = workspaceRegistry.workspaces[0].id;
  openWorkspaceInTab(activeId);
  setActiveWorkspaceId(activeId);
  persistRegistry();
  return migrateWorkspace(structuredClone(activeWorkspace().data));
}
function activeWorkspace() {
  const activeId = activeWorkspaceId();
  return workspaceRegistry.workspaces.find(workspace => workspace.id === activeId) || workspaceRegistry.workspaces[0];
}
const projectCollections: ProjectCollection[] = ["workspaces", "closedWorkspaces", "archivedWorkspaces"];
function workspaceWithCollection(id: string): { workspace: FeatureRecord; collection: ProjectCollection } | null {
  for (const collection of projectCollections) {
    const workspace = workspaceRegistry[collection]?.find(item => item.id === id);
    if (workspace) return { workspace, collection };
  }
  return null;
}
function repositoryPayload(workspace: FeatureRecord, collection: ProjectCollection): RepositoryProjectPayload {
  return { format: PROJECT_FORMAT, version: PROJECT_VERSION, workspace: structuredClone(workspace), collection };
}
function payloadFromStored(project: StoredProject<any>): RepositoryProjectPayload {
  const value = project.data;
  if (value?.format === PROJECT_FORMAT && value?.workspace) {
    return { format: PROJECT_FORMAT, version: PROJECT_VERSION, workspace: normalizeWorkspaceRecord(structuredClone(value.workspace)), collection: projectCollections.includes(value.collection) ? value.collection : "workspaces" };
  }
  return { format: PROJECT_FORMAT, version: PROJECT_VERSION, workspace: normalizeWorkspaceRecord(structuredClone(value?.workspace || value)), collection: "workspaces" };
}
function payloadHash(payload: RepositoryProjectPayload) { return JSON.stringify(payload); }
function recoveryRevisionAncestry(value: unknown) {
  const revisions = new Map<string, number | null>();
  if (!value || typeof value !== "object") return revisions;
  const candidate = value as Partial<RecoveryRevisionAncestry>;
  if (candidate.version !== 1 || !Array.isArray(candidate.projects)) return revisions;
  for (const project of candidate.projects) {
    if (!project || typeof project.id !== "string" || !project.id.trim()) continue;
    if (project.baseRevision !== null && (!Number.isSafeInteger(project.baseRevision) || project.baseRevision < 1)) continue;
    revisions.set(project.id, project.baseRevision);
  }
  return revisions;
}
function updateRecoveryRevisionAncestry() {
  if (!repositoryHydrated) return;
  workspaceRegistry.recoveryRevisionAncestry = {
    version: 1,
    projects: allRepositoryPayloads().map(payload => ({
      id: payload.workspace.id,
      baseRevision: repositoryRevisions.get(payload.workspace.id) ?? null
    }))
  } satisfies RecoveryRevisionAncestry;
}
async function payloadDigest(payload: RepositoryProjectPayload) {
  const source = new TextEncoder().encode(payloadHash(payload));
  const digest = await globalThis.crypto.subtle.digest("SHA-256", source);
  return Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, "0")).join("");
}
function mergeServerSyncState(value: unknown) {
  if (!value || typeof value !== "object") return;
  const candidate = value as Partial<ServerSyncState>;
  for (const raw of Array.isArray(candidate.pendingDeletes) ? candidate.pendingDeletes : []) {
    if (!raw || typeof raw.id !== "string" || !raw.id.trim() || !Number.isInteger(raw.baseRevision) || raw.baseRevision < 0) continue;
    const intent = { id: raw.id, baseRevision: raw.baseRevision, queuedAt: typeof raw.queuedAt === "string" && raw.queuedAt ? raw.queuedAt : new Date().toISOString() };
    const existing = pendingServerDeletes.get(intent.id);
    if (!existing || intent.baseRevision >= existing.baseRevision) pendingServerDeletes.set(intent.id, intent);
  }
  for (const raw of Array.isArray(candidate.baselines) ? candidate.baselines : []) {
    if (!raw || typeof raw.id !== "string" || !raw.id.trim() || !Number.isInteger(raw.revision) || raw.revision < 0 || (raw.hash !== null && typeof raw.hash !== "string")) continue;
    const baseline = { id: raw.id, revision: raw.revision, hash: raw.hash, deleted: Boolean(raw.deleted) };
    const existing = serverSyncBaselines.get(baseline.id);
    if (!existing || baseline.revision >= existing.revision) {
      serverSyncBaselines.set(baseline.id, baseline);
      if (baseline.deleted) serverDeletedProjects.add(baseline.id); else serverDeletedProjects.delete(baseline.id);
    }
  }
}
function serverSyncStateSnapshot(): ServerSyncState {
  return { version: 1, pendingDeletes: [...pendingServerDeletes.values()].map(item => ({ ...item })), baselines: [...serverSyncBaselines.values()].map(item => ({ ...item })) };
}
function restoreServerSyncRecovery() {
  try { mergeServerSyncState(JSON.parse(localStorage.getItem(SERVER_SYNC_STATE_KEY) || "null")); }
  catch { /* IndexedDB remains the authoritative synchronization-state store. */ }
}
async function loadServerSyncState() {
  if (!projectRepository) return;
  mergeServerSyncState(await projectRepository.getSetting<ServerSyncState>(SERVER_SYNC_STATE_KEY));
  await persistServerSyncState();
}
function persistServerSyncState() {
  const snapshot = serverSyncStateSnapshot();
  try { localStorage.setItem(SERVER_SYNC_STATE_KEY, JSON.stringify(snapshot)); }
  catch { /* The IndexedDB setting remains authoritative when recovery storage is full. */ }
  if (!projectRepository) return Promise.resolve();
  const repository = projectRepository;
  const result = serverSyncStateWriteQueue.then(async () => { await repository.setSetting(SERVER_SYNC_STATE_KEY, snapshot); });
  serverSyncStateWriteQueue = result.catch(error => { console.error("Server synchronization state could not be stored", error); });
  return result;
}
function acknowledgedServerRevision(id: string) {
  return serverRevisions.get(id) ?? serverSyncBaselines.get(id)?.revision ?? 0;
}
async function updateServerBaseline(id: string, revision: number, payload: RepositoryProjectPayload | null, deleted = false, acknowledgedHash?: string) {
  const baseline = { id, revision, hash: payload ? acknowledgedHash ?? await payloadDigest(payload) : null, deleted };
  serverSyncBaselines.set(id, baseline);
  if (deleted) serverDeletedProjects.add(id); else serverDeletedProjects.delete(id);
  await persistServerSyncState();
}
async function rememberPendingServerDelete(id: string) {
  const intent = { id, baseRevision: acknowledgedServerRevision(id), queuedAt: new Date().toISOString() };
  pendingServerDeletes.set(id, intent); serverPendingSnapshots.delete(id); serverSyncPaused.delete(id);
  await persistServerSyncState();
  return intent;
}
function allRepositoryPayloads() {
  return projectCollections.flatMap(collection => (workspaceRegistry[collection] || []).map(workspace => repositoryPayload(workspace, collection)));
}
function setProjectSaveStatus(message: string, kind = "") {
  const target = $("#project-save-status");
  if (target) { target.textContent = message; target.dataset.kind = kind; }
  if (activeView() === "notepad" && message) setNotepadPersistenceStatus(message, kind);
}
function requestPersistentBrowserStorage() {
  if (navigator.storage?.persist) void navigator.storage.persist().catch(() => false);
}
function showProjectConflict(conflict: PendingProjectConflict) {
  pendingProjectConflict = conflict;
  setProjectSaveStatus("Conflict", "conflict");
  const dialog = $<HTMLDialogElement>("#project-conflict-dialog");
  if (!dialog) return;
  $("#project-conflict-copy").textContent = `“${conflict.local.workspace.name}” changed in another ${conflict.source === "browser" ? "tab" : "synchronization target"}. Keep this tab as a copy or discard it and load revision ${conflict.currentRevision}.`;
  if (!dialog.open) dialog.showModal();
}
async function resolveProjectConflict(keepLocalCopy: boolean) {
  const conflict = pendingProjectConflict; if (!conflict) return;
  const id = conflict.projectId;
  if (id === activeWorkspaceId()) { clearTimeout(notepadSaveTimer); notepadDirty = false; }
  clearTimeout(repositoryCommitTimers.get(id)); clearTimeout(repositoryRetryTimers.get(id));
  repositoryCommitTimers.delete(id); repositoryRetryTimers.delete(id); repositoryRetryAttempts.delete(id); repositoryPendingSnapshots.delete(id); repositoryDirtyProjects.delete(id);
  pendingProjectConflict = null;
  if (conflict.source === "browser") {
    repositoryRevisions.set(id, conflict.currentRevision); repositoryCommittedHashes.set(id, payloadHash(conflict.current));
  } else {
    serverRevisions.set(id, conflict.currentRevision); serverSyncedHashes.set(id, payloadHash(conflict.current)); serverSyncPaused.delete(id);
    await updateServerBaseline(id, conflict.currentRevision, conflict.current);
  }
  applyRepositoryPayload(conflict.current);
  let copy: FeatureRecord | null = null;
  if (keepLocalCopy) {
    const timestamp = new Date().toISOString().replace("T", " ").slice(0, 16);
    const base = `${conflict.local.workspace.name} conflict copy ${timestamp}`;
    let name = base;
    for (let index = 2; allWorkspaceRecords().some(item => sameIdentifier(item.name, name)); index++) name = `${base} ${index}`;
    const now = new Date().toISOString();
    copy = normalizeWorkspaceRecord({ ...structuredClone(conflict.local.workspace), id: workspaceId(), name, createdAt: now, updatedAt: now });
    workspaceRegistry.workspaces.push(copy);
    await copyProjectAssets(id, copy.id, copy.data);
  }
  if (conflict.source === "server" && conflict.remoteAssets?.length) {
    const identifiers = await storePortableProjectAssets(conflict.remoteAssets, id);
    remapEngineeringNoteAssets(conflict.current.workspace.data, identifiers);
    const applied = workspaceWithCollection(id)?.workspace;
    if (applied) remapEngineeringNoteAssets(applied.data, identifiers);
  }
  repositorySuppressScheduling = true; persistRegistry(); repositorySuppressScheduling = false;
  if (conflict.source === "server") scheduleRepositoryCommit(conflict.current, true);
  if (copy) scheduleRepositoryCommit(repositoryPayload(copy, "workspaces"), true);
  $<HTMLDialogElement>("#project-conflict-dialog")?.close();
  if (copy) {
    if (id === activeWorkspaceId()) {
      clearTimeout(notepadSaveTimer); notepadDirty = false; activeNotesInstanceId = "";
      state = migrateWorkspace(structuredClone(conflict.current.workspace.data));
    }
    switchWorkspace(copy.id, "replace", { skipCurrentPersist: true });
  }
  else if (id === activeWorkspaceId()) { state = migrateWorkspace(structuredClone(conflict.current.workspace.data)); activeNotesInstanceId = ""; renderAll(); showView(activeView(), false); }
  else renderWorkspaceControls();
  setProjectSaveStatus("Saved locally", "saved");
  if (pendingServerDeletes.has(id)) queueServerProjectDelete(id);
  else {
    const resolved = workspaceWithCollection(id);
    if (resolved) queueServerProjectSync(repositoryPayload(resolved.workspace, resolved.collection));
  }
  await flushProjectRepository(copy?.id || id);
}
function applyRepositoryPayload(payload: RepositoryProjectPayload) {
  for (const collection of projectCollections) workspaceRegistry[collection] = (workspaceRegistry[collection] || []).filter(item => item.id !== payload.workspace.id);
  workspaceRegistry[payload.collection].push(normalizeWorkspaceRecord(structuredClone(payload.workspace)));
}
function activeRepositoryPayloadSnapshot(projectId: string) {
  if (projectId !== activeWorkspaceId()) return null;
  flushActiveEditors();
  syncActiveFeatureInstances();
  const found = workspaceWithCollection(projectId);
  if (!found) return null;
  const workspace = structuredClone(found.workspace);
  workspace.data = structuredClone(state);
  return repositoryPayload(workspace, found.collection);
}
async function recoverDirtyNotesAfterRepositoryDeletion(projectId: string, local: RepositoryProjectPayload) {
  const view = activeView();
  const timestamp = new Date().toISOString().replace("T", " ").slice(0, 16);
  const base = `${local.workspace.name} recovered after tab deletion ${timestamp}`;
  let name = base;
  for (let index = 2; allWorkspaceRecords().some(item => sameIdentifier(item.name, name)); index++) name = `${base} ${index}`;
  const now = new Date().toISOString();
  const copy = normalizeWorkspaceRecord({ ...structuredClone(local.workspace), id: workspaceId(), name, createdAt: now, updatedAt: now });

  clearTimeout(notepadSaveTimer); notepadDirty = false; activeNotesInstanceId = "";
  clearTimeout(repositoryCommitTimers.get(projectId)); clearTimeout(repositoryRetryTimers.get(projectId));
  repositoryCommitTimers.delete(projectId); repositoryRetryTimers.delete(projectId); repositoryRetryAttempts.delete(projectId); repositoryPendingSnapshots.delete(projectId); repositoryDirtyProjects.delete(projectId);
  for (const collection of projectCollections) workspaceRegistry[collection] = (workspaceRegistry[collection] || []).filter(item => item.id !== projectId);
  workspaceRegistry.workspaces.push(copy);
  setTabWorkspaceIds([...tabWorkspaceIds().filter(id => id !== projectId), copy.id]);
  setActiveWorkspaceId(copy.id, "replace");
  state = migrateWorkspace(structuredClone(copy.data));
  repositoryRevisions.delete(projectId); repositoryCommittedHashes.delete(projectId);
  if (pendingProjectConflict?.projectId === projectId) { pendingProjectConflict = null; $<HTMLDialogElement>("#project-conflict-dialog")?.close(); }
  repositorySuppressScheduling = true;
  try { persistRegistry(); }
  finally { repositorySuppressScheduling = false; }
  scheduleRepositoryCommit(repositoryPayload(copy, "workspaces"), true);
  renderAll(); showView(view, false);
  await flushProjectRepository(copy.id);
}
async function applyServerTombstone(raw: any) {
  const id = typeof raw?.id === "string" ? raw.id : "";
  const revision = Number(raw?.revision);
  if (!id.trim() || !Number.isInteger(revision) || revision < 1) return false;
  const existing = workspaceWithCollection(id);
  const pendingPayload = repositoryPendingSnapshots.get(id)?.payload;
  const activeSnapshot = notepadDirty ? activeRepositoryPayloadSnapshot(id) : null;
  if (activeSnapshot) clearTimeout(notepadSaveTimer);
  const localPayload = activeSnapshot || pendingPayload || (existing ? repositoryPayload(existing.workspace, existing.collection) : null);
  const baseline = serverSyncBaselines.get(id);
  let copy: FeatureRecord | null = null;
  if (localPayload) {
    const unchanged = Boolean(baseline && !baseline.deleted && baseline.hash === await payloadDigest(localPayload));
    if (!unchanged) {
      const timestamp = new Date().toISOString().replace("T", " ").slice(0, 16);
      const base = `${localPayload.workspace.name} recovered after remote deletion ${timestamp}`;
      let name = base;
      for (let index = 2; allWorkspaceRecords().some(item => sameIdentifier(item.name, name)); index++) name = `${base} ${index}`;
      const now = new Date().toISOString();
      copy = normalizeWorkspaceRecord({ ...structuredClone(localPayload.workspace), id: workspaceId(), name, createdAt: now, updatedAt: now });
      workspaceRegistry.workspaces.push(copy);
      await copyProjectAssets(id, copy.id, copy.data);
    }
  }

  clearTimeout(repositoryCommitTimers.get(id)); clearTimeout(repositoryRetryTimers.get(id));
  repositoryCommitTimers.delete(id); repositoryRetryTimers.delete(id); repositoryRetryAttempts.delete(id); repositoryPendingSnapshots.delete(id); repositoryDirtyProjects.delete(id);
  for (const collection of projectCollections) workspaceRegistry[collection] = (workspaceRegistry[collection] || []).filter(item => item.id !== id);
  let fallback: FeatureRecord | null = null;
  if (!workspaceRegistry.workspaces.length) { fallback = copy || blankWorkspaceRecord(); if (!copy) workspaceRegistry.workspaces.push(fallback); }
  const nextActive = copy || workspaceRegistry.workspaces[0];
  const activeChanged = id === activeWorkspaceId();
  if (activeChanged) {
    notepadDirty = false;
    setActiveWorkspaceId(nextActive.id, "replace");
    state = migrateWorkspace(structuredClone(nextActive.data)); activeNotesInstanceId = "";
  }
  repositorySuppressScheduling = true; persistRegistry(); repositorySuppressScheduling = false;

  if (projectRepository) {
    try {
      await repositoryCommitQueues.get(id);
      const stored = await projectRepository.getProject(id);
      if (stored) await projectRepository.deleteProject(id, stored.revision);
    } catch (error) { console.error("A remotely deleted local project remains queued for cleanup", error); }
  }
  repositoryRevisions.delete(id); repositoryCommittedHashes.delete(id); serverSyncedHashes.delete(id); serverPendingSnapshots.delete(id);
  pendingServerDeletes.delete(id); serverRevisions.set(id, revision);
  await updateServerBaseline(id, revision, null, true);
  if (copy) scheduleRepositoryCommit(repositoryPayload(copy, "workspaces"), true);
  else if (fallback) scheduleRepositoryCommit(repositoryPayload(fallback, "workspaces"), true);
  return activeChanged;
}
async function handleRepositoryEvent(event: ProjectRepositoryEvent) {
  if (!projectRepository || event.sourceId === projectRepository.sourceId || !("projectId" in event)) return;
  if (event.type !== "project-deleted" && event.type !== "project-committed" && event.type !== "project-imported") return;
  if (event.type === "project-deleted") {
    const activeSnapshot = activeRepositoryPayloadSnapshot(event.projectId);
    const hasLiveNoteChanges = Boolean(activeSnapshot && notepadDirty);
    if (hasLiveNoteChanges && activeSnapshot) {
      await recoverDirtyNotesAfterRepositoryDeletion(event.projectId, activeSnapshot);
      return;
    }
    if (repositoryDirtyProjects.has(event.projectId)) return;
    for (const collection of projectCollections) workspaceRegistry[collection] = (workspaceRegistry[collection] || []).filter(item => item.id !== event.projectId);
    repositoryRevisions.delete(event.projectId); repositoryCommittedHashes.delete(event.projectId);
    repositorySuppressScheduling = true; persistRegistry(); repositorySuppressScheduling = false;
    if (event.projectId === activeWorkspaceId() && workspaceRegistry.workspaces[0]) switchWorkspace(workspaceRegistry.workspaces[0].id, "replace");
    else renderWorkspaceControls();
    return;
  }
  const current = await projectRepository.getProject<RepositoryProjectPayload>(event.projectId);
  if (!current || current.revision <= (repositoryRevisions.get(event.projectId) || 0)) return;
  const incoming = payloadFromStored(current);
  // Snapshot after the asynchronous read so no editor transaction can land
  // between the dirty check and applying the incoming revision.
  const activeSnapshot = activeRepositoryPayloadSnapshot(event.projectId);
  const hasLiveNoteChanges = Boolean(activeSnapshot && notepadDirty);
  if (hasLiveNoteChanges || repositoryDirtyProjects.has(event.projectId) || repositoryPendingSnapshots.has(event.projectId) || repositoryCommitQueues.has(event.projectId)) {
    if (hasLiveNoteChanges) clearTimeout(notepadSaveTimer);
    const local = (hasLiveNoteChanges ? activeSnapshot : null) || repositoryPendingSnapshots.get(event.projectId)?.payload || (() => { const found = workspaceWithCollection(event.projectId); return found ? repositoryPayload(found.workspace, found.collection) : incoming; })();
    showProjectConflict({ projectId: event.projectId, local, current: incoming, currentRevision: current.revision, source: "browser" });
    return;
  }
  applyRepositoryPayload(incoming); repositoryRevisions.set(event.projectId, current.revision); repositoryCommittedHashes.set(event.projectId, payloadHash(incoming));
  repositorySuppressScheduling = true; persistRegistry(); repositorySuppressScheduling = false;
  if (event.projectId === activeWorkspaceId()) {
    state = migrateWorkspace(structuredClone(incoming.workspace.data)); activeNotesInstanceId = ""; renderAll(); showView(activeView(), false);
  } else renderWorkspaceControls();
}
function scheduleRepositoryCommit(payload: RepositoryProjectPayload, immediate = false) {
  if (!projectRepository || !repositoryHydrated || repositorySuppressScheduling || projectsImporting.has(payload.workspace.id) || pendingProjectConflict?.projectId === payload.workspace.id) return;
  const id = payload.workspace.id; const hash = payloadHash(payload);
  if (repositoryCommittedHashes.get(id) === hash && !repositoryPendingSnapshots.has(id)) return;
  repositoryPendingSnapshots.set(id, { payload: structuredClone(payload), hash }); repositoryDirtyProjects.add(id);
  setProjectSaveStatus("Saving…", "saving"); clearTimeout(repositoryCommitTimers.get(id)); clearTimeout(repositoryRetryTimers.get(id)); repositoryRetryTimers.delete(id);
  if (immediate) void queueRepositoryCommit(id);
  else repositoryCommitTimers.set(id, setTimeout(() => { repositoryCommitTimers.delete(id); void queueRepositoryCommit(id); }, 250));
}
function queueRepositoryCommit(id: string) {
  const prior = repositoryCommitQueues.get(id) || Promise.resolve();
  const next = prior.then(async () => {
    if (!projectRepository) return;
    const snapshot = repositoryPendingSnapshots.get(id); if (!snapshot) return;
    repositoryPendingSnapshots.delete(id);
    try {
      const result = await projectRepository.tryCommitProject({ id, data: snapshot.payload, baseRevision: repositoryRevisions.get(id) || null, createdAt: snapshot.payload.workspace.createdAt, updatedAt: snapshot.payload.workspace.updatedAt });
      if ("reason" in result) {
        const current = result.current;
        const incoming = current ? payloadFromStored(current) : snapshot.payload;
        showProjectConflict({ projectId: id, local: repositoryPendingSnapshots.get(id)?.payload || snapshot.payload, current: incoming, currentRevision: current?.revision || 0, source: "browser" });
        return;
      }
      repositoryRevisions.set(id, result.project.revision); repositoryCommittedHashes.set(id, snapshot.hash);
      repositoryRetryAttempts.delete(id); clearTimeout(repositoryRetryTimers.get(id)); repositoryRetryTimers.delete(id);
      if (!repositoryPendingSnapshots.has(id)) {
        repositoryDirtyProjects.delete(id); setProjectSaveStatus("Saved locally", "saved");
        if (id === activeWorkspaceId() && activeView() === "notepad") setNotepadSaveState(false);
      }
      queueServerProjectSync(snapshot.payload);
      queueFolderProjectSync(snapshot.payload);
    } catch (error) {
      repositoryPendingSnapshots.set(id, snapshot); repositoryDirtyProjects.add(id);
      setProjectSaveStatus("Save failed", "error");
      console.error("IndexedDB project commit failed", error);
      const attempt = (repositoryRetryAttempts.get(id) || 0) + 1; repositoryRetryAttempts.set(id, attempt);
      const delay = Math.min(30_000, 500 * 2 ** Math.min(attempt - 1, 6));
      if (!repositoryRetryTimers.has(id)) repositoryRetryTimers.set(id, setTimeout(() => {
        repositoryRetryTimers.delete(id); void queueRepositoryCommit(id);
      }, delay));
    }
  });
  repositoryCommitQueues.set(id, next);
  void next.finally(() => {
    if (repositoryCommitQueues.get(id) === next) repositoryCommitQueues.delete(id);
    if (repositoryPendingSnapshots.has(id) && !pendingProjectConflict && !repositoryRetryTimers.has(id)) queueMicrotask(() => void queueRepositoryCommit(id));
  });
  return next;
}
async function flushProjectRepository(projectId?: string) {
  const ids = projectId ? [projectId] : [...repositoryPendingSnapshots.keys()];
  ids.forEach(id => {
    clearTimeout(repositoryCommitTimers.get(id)); clearTimeout(repositoryRetryTimers.get(id)); repositoryCommitTimers.delete(id); repositoryRetryTimers.delete(id); void queueRepositoryCommit(id);
  });
  await Promise.all(ids.map(id => repositoryCommitQueues.get(id)).filter(Boolean));
  await projectRepository?.flush(projectId);
}
async function flushServerProjectSync(projectId: string) {
  // A server queue can replace itself from a completion microtask when a newer
  // snapshot arrives. Keep draining until this project's current queue settles.
  while (true) {
    startServerSyncQueue(projectId);
    const queued = serverSyncQueues.get(projectId);
    if (!queued) return;
    await queued;
    await Promise.resolve();
    if (serverSyncPaused.has(projectId)) return;
    if (!serverSyncQueues.has(projectId) && !serverPendingSnapshots.has(projectId) && !pendingServerDeletes.has(projectId)) return;
  }
}
function scheduleRepositoryRegistryDiff(immediate = false) {
  if (!projectRepository || !repositoryHydrated || repositorySuppressScheduling) return;
  const payloads = allRepositoryPayloads(); const present = new Set(payloads.map(payload => payload.workspace.id));
  payloads.forEach(payload => scheduleRepositoryCommit(payload, immediate));
  for (const [id, revision] of repositoryRevisions) {
    if (present.has(id) || repositoryDirtyProjects.has(id)) continue;
    void projectRepository.deleteProject(id, revision).then(() => { repositoryRevisions.delete(id); repositoryCommittedHashes.delete(id); }).catch(() => {});
  }
}
async function extractLegacyNoteAssets(payload: RepositoryProjectPayload) {
  if (!projectRepository) return false;
  let changed = false;
  const visit = async (node: any) => {
    if (!node || typeof node !== "object") return;
    const src = String(node.attrs?.src || "");
    if (node.type === "image" && /^data:image\//i.test(src)) {
      try {
        const blob = await (await fetch(src)).blob();
        const asset = await projectRepository!.putAsset({ projectId: payload.workspace.id, blob, name: String(node.attrs?.alt || "Engineering note image"), mimeType: blob.type }, { allowMissingProject: false });
        node.attrs = { ...node.attrs, src: `asset:${asset.id}`, title: asset.id }; changed = true;
      } catch { /* Keep a legacy image intact if the browser cannot decode it. */ }
    }
    for (const child of node.content || []) await visit(child);
  };
  const notebooks = [payload.workspace.data?.notepad, ...(payload.workspace.data?.featureInstances || []).filter(instance => instance.featureId === "notepad" && instance.storageMode === "owned").map(instance => instance.data)].filter(Boolean);
  for (const notebook of notebooks) {
    await visit(notebook.document);
    if (changed && typeof notebook.html === "string" && /data:image\//i.test(notebook.html)) notebook.html = "";
  }
  return changed;
}
async function initializeProjectRepository() {
  try {
    setProjectSaveStatus("Saving…", "saving");
    projectRepository = await ProjectRepository.open();
    await loadServerSyncState();
    const recoveryRevisions = recoveryRevisionAncestry(workspaceRegistry.recoveryRevisionAncestry);
    let startupRecoveryConflict: PendingProjectConflict | null = null;
    const recoveryPayloads = allRepositoryPayloads().map(payload => {
      payload.workspace.data = migrateWorkspace(structuredClone(payload.workspace.data));
      return payload;
    });
    let stored = await projectRepository.listProjects<RepositoryProjectPayload>();
    const migration = await projectRepository.getSetting<{ verified: boolean }>("legacy-v3-migration");
    if (!migration?.verified) {
      const legacyPayloads = legacyRecoveryAvailable || !stored.length ? recoveryPayloads : [];
      await projectRepository.importProjects(legacyPayloads.map(payload => ({ id: payload.workspace.id, data: payload, createdAt: payload.workspace.createdAt, updatedAt: payload.workspace.updatedAt })), { mode: "skip-existing" });
      const verified = await projectRepository.listProjects<RepositoryProjectPayload>();
      if (legacyPayloads.some(payload => !verified.some(project => project.id === payload.workspace.id))) throw new Error("Legacy project migration could not be verified.");
      await projectRepository.setSetting("legacy-v3-migration", { verified: true, migratedAt: new Date().toISOString(), count: verified.length });
      stored = verified;
    }
    // A synchronous recovery journal can be newer when the browser reloads or
    // suspends before its final IndexedDB transaction completes. Promote only
    // demonstrably newer records, preserving IndexedDB as the normal authority.
    if (legacyRecoveryAvailable) {
      const byId = new Map(stored.map(project => [project.id, project]));
      for (const recovery of recoveryPayloads) {
        const current = byId.get(recovery.workspace.id);
        const currentPayload = current ? payloadFromStored(current) : null;
        if (current && payloadHash(recovery) === payloadHash(currentPayload!)) continue;
        const recoveryBaseRevision = recoveryRevisions.get(recovery.workspace.id);
        const ancestryMatches = current ? recoveryBaseRevision === current.revision : recoveryBaseRevision === null || recoveryBaseRevision === undefined;
        if (!ancestryMatches) {
          if (current && !startupRecoveryConflict) {
            startupRecoveryConflict = {
              projectId: recovery.workspace.id,
              local: recovery,
              current: currentPayload!,
              currentRevision: current.revision,
              source: "browser"
            };
          }
          continue;
        }
        const restored = current
          ? await projectRepository.commitProject({ id: recovery.workspace.id, data: recovery, baseRevision: current.revision, createdAt: current.createdAt, updatedAt: recovery.workspace.updatedAt })
          : await projectRepository.createProject(recovery.workspace.id, recovery);
        byId.set(restored.id, restored);
      }
      stored = await projectRepository.listProjects<RepositoryProjectPayload>();
    }
    for (const intent of pendingServerDeletes.values()) {
      const pending = stored.find(project => project.id === intent.id);
      if (!pending) continue;
      try { await projectRepository.deleteProject(pending.id, pending.revision); }
      catch (error) { console.error("A locally deleted project remains queued for cleanup", error); }
    }
    stored = stored.filter(project => !pendingServerDeletes.has(project.id));
    for (let index = 0; index < stored.length; index++) {
      const project = stored[index]; const payload = payloadFromStored(project);
      if (!await extractLegacyNoteAssets(payload)) continue;
      stored[index] = await projectRepository.commitProject({ id: project.id, data: payload, baseRevision: project.revision, createdAt: project.createdAt, updatedAt: new Date().toISOString() });
    }
    const next = { version: PROJECT_VERSION, workspaces: [], closedWorkspaces: [], archivedWorkspaces: [] } as any;
    for (const project of stored) {
      const payload = payloadFromStored(project); next[payload.collection].push(payload.workspace);
      repositoryRevisions.set(project.id, project.revision); repositoryCommittedHashes.set(project.id, payloadHash(payload));
    }
    if (next.workspaces.length) {
      workspaceRegistry = next;
      if (!workspaceRegistry.workspaces.some(item => item.id === activeWorkspaceId())) setActiveWorkspaceId(workspaceRegistry.workspaces[0].id);
      state = migrateWorkspace(structuredClone(activeWorkspace().data)); activeNotesInstanceId = "";
    }
    projectRepository.subscribe(event => { void handleRepositoryEvent(event); });
    repositoryHydrated = true; repositorySuppressScheduling = true; persistRegistry(); repositorySuppressScheduling = false;
    setProjectSaveStatus("Saved locally", "saved");
    if (startupRecoveryConflict) showProjectConflict(startupRecoveryConflict);
  } catch (error) {
    repositoryHydrated = false; setProjectSaveStatus("Save failed", "error");
    console.error("IndexedDB project repository is unavailable; using legacy recovery storage", error);
  }
}
function syncRegistryToServer() {
  if (!serverSyncReady || !["http:", "https:"].includes(location.protocol)) return;
  for (const payload of allRepositoryPayloads()) {
    if (projectsImporting.has(payload.workspace.id) || pendingServerDeletes.has(payload.workspace.id) || serverDeletedProjects.has(payload.workspace.id) || pendingProjectConflict?.projectId === payload.workspace.id) continue;
    const hash = payloadHash(payload);
    if (projectRepository && repositoryHydrated && (repositoryDirtyProjects.has(payload.workspace.id) || repositoryCommittedHashes.get(payload.workspace.id) !== hash)) continue;
    if (serverSyncedHashes.get(payload.workspace.id) !== hash) queueServerProjectSync(payload);
  }
}
async function serverProjectRecord(payload: RepositoryProjectPayload) {
  const record = structuredClone(payload.workspace);
  const assets = await portableProjectAssets(payload.workspace.id);
  if (assets.length) record.assets = assets;
  return record;
}
function queueServerProjectSync(payload: RepositoryProjectPayload) {
  const id = payload.workspace.id;
  if (projectsImporting.has(id) || pendingServerDeletes.has(id) || serverDeletedProjects.has(id) || pendingProjectConflict?.projectId === id) return;
  if (serverSyncedHashes.get(id) === payloadHash(payload)) return;
  serverPendingSnapshots.set(id, structuredClone(payload)); serverSyncPaused.delete(id);
  startServerSyncQueue(id);
}
function queueServerProjectDelete(id: string) {
  if (pendingProjectConflict?.projectId === id) return;
  serverPendingSnapshots.delete(id); serverSyncPaused.delete(id); startServerSyncQueue(id);
}
function startServerSyncQueue(id: string) {
  if (!serverSyncReady || !["http:", "https:"].includes(location.protocol) || serverSyncQueues.has(id) || serverSyncPaused.has(id) || pendingProjectConflict?.projectId === id) return;
  const run = async () => {
    while ((pendingServerDeletes.has(id) || serverPendingSnapshots.has(id)) && pendingProjectConflict?.projectId !== id) {
      const deletion = pendingServerDeletes.get(id);
      if (deletion) {
        try {
          const response = await fetch(`/api/projects/${encodeURIComponent(id)}`, { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ baseRevision: deletion.baseRevision }) });
          const body = await response.json().catch(() => ({}));
          if (response.status === 409 && !body.deleted) {
            serverSyncPaused.add(id); setProjectSaveStatus("Conflict", "conflict");
            console.warn(`Project deletion conflict for ${id}; remote revision ${Number(body.currentRevision) || 0} was retained.`);
            break;
          }
          if (!response.ok && !(response.status === 409 && body.deleted)) throw new Error(`Project deletion synchronization failed (${response.status}).`);
          const revision = Number(body.revision || body.currentRevision) || deletion.baseRevision + 1;
          pendingServerDeletes.delete(id); serverPendingSnapshots.delete(id); serverRevisions.set(id, revision); serverSyncedHashes.delete(id);
          await updateServerBaseline(id, revision, null, true);
          setProjectSaveStatus("Saved locally", "saved");
          continue;
        } catch {
          serverSyncPaused.add(id); setProjectSaveStatus("Saved locally · Sync pending", "pending"); break;
        }
      }

      const next = serverPendingSnapshots.get(id)!; serverPendingSnapshots.delete(id);
      try {
        const response = await fetch(`/api/projects/${encodeURIComponent(id)}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ baseRevision: acknowledgedServerRevision(id), project: await serverProjectRecord(next), collection: next.collection }) });
        const body = await response.json().catch(() => ({}));
        if (response.status === 409) {
          if (body.deleted && body.tombstone) {
            await applyServerTombstone(body.tombstone); serverSyncPaused.add(id); break;
          }
          const remoteRecord = body.project ? { ...body.project } : next.workspace;
          const remoteAssets = Array.isArray(remoteRecord.assets) ? remoteRecord.assets : [];
          delete remoteRecord.assets;
          delete remoteRecord.revision;
          const remoteWorkspace = normalizeWorkspaceRecord(remoteRecord);
          showProjectConflict({ projectId: id, local: next, current: repositoryPayload(remoteWorkspace, body.collection || "workspaces"), currentRevision: Number(body.currentRevision) || 0, source: "server", remoteAssets });
          serverSyncPaused.add(id);
          break;
        }
        if (!response.ok) throw new Error(`Project synchronization failed (${response.status}).`);
        const revision = Number(body.revision) || 0;
        serverRevisions.set(id, revision); serverSyncedHashes.set(id, payloadHash(next));
        await updateServerBaseline(id, revision, next);
        const pendingDeletion = pendingServerDeletes.get(id);
        if (pendingDeletion && pendingDeletion.baseRevision < revision) {
          pendingDeletion.baseRevision = revision; await persistServerSyncState();
        }
      } catch {
        serverPendingSnapshots.set(id, next); serverSyncPaused.add(id); setProjectSaveStatus("Saved locally · Sync pending", "pending"); break;
      }
    }
  };
  const queued = run(); serverSyncQueues.set(id, queued);
  void queued.finally(() => {
    serverSyncQueues.delete(id);
    if (!serverSyncPaused.has(id) && pendingProjectConflict?.projectId !== id && (pendingServerDeletes.has(id) || serverPendingSnapshots.has(id))) queueMicrotask(() => startServerSyncQueue(id));
  });
}
async function hydrateRegistryFromServer() {
  if (!["http:", "https:"].includes(location.protocol)) return;
  try {
    const response = await fetch("/api/projects");
    if (!response.ok) throw new Error("Project service is unavailable.");
    const remote = await response.json();
    let activeChanged = false;
    for (const tombstone of (Array.isArray(remote.tombstones) ? remote.tombstones : [])) {
      if (pendingProjectConflict?.projectId === tombstone?.id) continue;
      activeChanged = await applyServerTombstone(tombstone) || activeChanged;
    }
    for (const collection of projectCollections) for (const raw of (Array.isArray(remote[collection]) ? remote[collection] : [])) {
      if (pendingProjectConflict?.projectId === raw?.id) continue;
      const { revision, assets, ...record } = raw; const workspace = normalizeWorkspaceRecord(record); const remoteRevision = Number(revision) || 0;
      const remoteAssets = Array.isArray(assets) ? assets : [];
      if (pendingServerDeletes.has(workspace.id)) continue;
      const remotePayload = repositoryPayload(workspace, collection); const local = workspaceWithCollection(workspace.id);
      const remoteDigest = await payloadDigest(remotePayload);
      if (!local) {
        serverRevisions.set(workspace.id, remoteRevision); serverDeletedProjects.delete(workspace.id);
        const remapped = await importServerProjectAssets(remoteAssets, remotePayload);
        applyRepositoryPayload(remotePayload); activeChanged ||= workspace.id === activeWorkspaceId(); scheduleRepositoryCommit(remotePayload, true);
        if (remapped) serverSyncedHashes.delete(workspace.id); else serverSyncedHashes.set(workspace.id, payloadHash(remotePayload));
        await updateServerBaseline(workspace.id, remoteRevision, remotePayload, false, remoteDigest);
        continue;
      }

      const localPayload = repositoryPayload(local.workspace, local.collection);
      const localDigest = await payloadDigest(localPayload);
      const baseline = serverSyncBaselines.get(workspace.id);
      if (localDigest === remoteDigest) {
        serverRevisions.set(workspace.id, remoteRevision); serverDeletedProjects.delete(workspace.id);
        const remapped = await importServerProjectAssets(remoteAssets, remotePayload);
        if (remapped) {
          applyRepositoryPayload(remotePayload); activeChanged ||= workspace.id === activeWorkspaceId(); scheduleRepositoryCommit(remotePayload, true); serverSyncedHashes.delete(workspace.id);
        } else serverSyncedHashes.set(workspace.id, payloadHash(remotePayload));
        await updateServerBaseline(workspace.id, remoteRevision, remotePayload, false, remoteDigest);
      } else if (baseline && !baseline.deleted && baseline.hash === remoteDigest) {
        // The synchronization target still contains the last acknowledged data;
        // only the local project changed, so its next CAS write may use this revision.
        serverRevisions.set(workspace.id, remoteRevision); serverDeletedProjects.delete(workspace.id);
        await updateServerBaseline(workspace.id, remoteRevision, remotePayload, false, remoteDigest);
      } else if (baseline && !baseline.deleted && baseline.hash === localDigest) {
        // The local project is unchanged from the acknowledgement while the remote
        // project advanced, so applying the remote value cannot discard local work.
        serverRevisions.set(workspace.id, remoteRevision); serverDeletedProjects.delete(workspace.id);
        const remapped = await importServerProjectAssets(remoteAssets, remotePayload);
        applyRepositoryPayload(remotePayload); activeChanged ||= workspace.id === activeWorkspaceId(); scheduleRepositoryCommit(remotePayload, true);
        if (remapped) serverSyncedHashes.delete(workspace.id); else serverSyncedHashes.set(workspace.id, payloadHash(remotePayload));
        await updateServerBaseline(workspace.id, remoteRevision, remotePayload, false, remoteDigest);
      } else {
        showProjectConflict({ projectId: workspace.id, local: localPayload, current: remotePayload, currentRevision: remoteRevision, source: "server", remoteAssets });
        serverSyncPaused.add(workspace.id);
      }
    }
    if (!workspaceRegistry.workspaces.some(workspace => workspace.id === activeWorkspaceId()) && workspaceRegistry.workspaces[0]) setActiveWorkspaceId(workspaceRegistry.workspaces[0].id);
    if (activeChanged) { state = migrateWorkspace(structuredClone(activeWorkspace().data)); activeNotesInstanceId = ""; }
  } catch (error) {
    // Browser storage remains the offline fallback when the project service is unavailable.
    console.warn("Project service hydration was unavailable", error);
  } finally {
    serverSyncReady = true;
    repositorySuppressScheduling = true; persistRegistry(); repositorySuppressScheduling = false;
    for (const id of pendingServerDeletes.keys()) queueServerProjectDelete(id);
    syncRegistryToServer();
  }
}
function writeLegacyRecovery(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
    legacyRecoveryWriteFailed = false;
  } catch (error) {
    // IndexedDB is authoritative after bootstrap. A full or unavailable legacy
    // recovery journal must never prevent the durable project commit.
    if (!projectRepository || !repositoryHydrated) {
      if ((error as DOMException)?.name === "QuotaExceededError") throw new Error("Browser storage is full. Export or archive projects before trying again.");
      throw error;
    }
    if (!legacyRecoveryWriteFailed) console.warn("Legacy localStorage recovery could not be updated; the project remains saved in IndexedDB.", error);
    legacyRecoveryWriteFailed = true;
  }
}
function persistRegistry() {
  updateRecoveryRevisionAncestry();
  writeLegacyRecovery(WORKSPACES_KEY, JSON.stringify(workspaceRegistry));
  scheduleRepositoryRegistryDiff();
  if (!projectRepository || !repositoryHydrated) syncRegistryToServer();
}
function flushActiveEditors() {
  const notesInstanceId = activeFeatureInstance("notepad")?.id || "shared-notes";
  if (engineeringNotesEditor && state?.notepad && activeNotesInstanceId === notesInstanceId) {
    const snapshot = engineeringNotesEditor.snapshot();
    state.notepad.document = snapshot.document;
    state.notepad.html = snapshot.html;
    state.notepad.pageSetup = engineeringNotesEditor.getPageSetup();
    renderNotepadDocumentStatus(snapshot);
  }
}
function persistState() {
  flushActiveEditors();
  syncActiveFeatureInstances();
  const activeId = activeWorkspaceId();
  refreshWorkspaceRegistry();
  const workspace = workspaceRegistry.workspaces.find(item => item.id === activeId);
  if (!workspace) return;
  workspace.data = structuredClone(state); workspace.updatedAt = new Date().toISOString();
  persistRegistry(); writeLegacyRecovery(STORAGE_KEY, JSON.stringify(state));
}
function save() { invalidateArchitectureVerification(); state = migrateWorkspace(state); persistState(); renderAll(); }
function switchWorkspace(id, historyMode: string | false = "push", options: { skipCurrentPersist?: boolean } = {}) {
  const architectureEditor = $("#plantuml-source") as HTMLTextAreaElement;
  if (document.activeElement === architectureEditor) architectureEditor.blur();
  clearTimeout(architectureSourceTimer);
  architectureSourceDraft = "";
  flushActiveEditors();
  if (!options.skipCurrentPersist && activeWorkspaceId() && workspaceRegistry?.workspaces?.some(workspace => workspace.id === activeWorkspaceId())) persistState();
  clearTimeout(notepadSaveTimer); notepadDirty = false;
  refreshWorkspaceRegistry();
  if (!workspaceRegistry.workspaces.some(workspace => workspace.id === id)) return;
  openWorkspaceInTab(id);
  setActiveWorkspaceId(id, historyMode); state = migrateWorkspace(structuredClone(activeWorkspace().data)); faultTreeEditorLayer = "All"; architectureVerification = null; writeLegacyRecovery(STORAGE_KEY, JSON.stringify(state)); activeNotesInstanceId = ""; renderAll();
}
function createWorkspace(name, data = blankWorkspace(), storage: any = null, metadata: FeatureRecord = {}) {
  // Finish the current project before introducing the new registry record. This
  // keeps the two repository snapshots ordered and prevents a late save of the
  // old project from racing the workspace switch.
  const currentWorkspaceId = activeWorkspaceId();
  persistState();
  refreshWorkspaceRegistry();
  const workspaceName = requireUniqueIdentifier(allWorkspaceRecords(), requireValue(name, "Project name"), "Project name", { field: "name" });
  const workspace = normalizeWorkspaceRecord({ id: workspaceId(), name: workspaceName, description: metadata.description || "", owner: metadata.owner || "", status: metadata.status || "Planning", templateId: metadata.templateId || "blank", data: validateWorkspaceData(structuredClone(data)), ...(storage ? { storage } : {}) });
  workspaceRegistry.workspaces.push(workspace);
  setTabWorkspaceIds([...tabWorkspaceIds(), ...(currentWorkspaceId ? [currentWorkspaceId] : []), workspace.id]);
  persistRegistry(); switchWorkspace(workspace.id, "push", { skipCurrentPersist: true });
  return workspace;
}
function projectFileName(name: string) {
  const slug = String(name || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "safety-workspace";
  return `${slug}.asasbits.json`;
}
function directoryHandleDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DIRECTORY_HANDLE_DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(DIRECTORY_HANDLE_STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Unable to open directory-handle storage."));
  });
}
async function storeDirectoryHandle(workspaceId: string, handle: any) {
  directoryHandles.set(workspaceId, handle);
  if (projectRepository) {
    try { await projectRepository.setDirectoryHandle(workspaceId, handle); }
    catch { /* The legacy handle database remains available as a compatibility fallback. */ }
  }
  const database = await directoryHandleDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(DIRECTORY_HANDLE_STORE, "readwrite");
    transaction.objectStore(DIRECTORY_HANDLE_STORE).put(handle, workspaceId);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error("Unable to store the selected directory."));
  });
  database.close();
}
async function loadDirectoryHandle(workspaceId: string) {
  if (directoryHandles.has(workspaceId)) return directoryHandles.get(workspaceId);
  if (projectRepository) {
    try {
      const stored = await projectRepository.getDirectoryHandle(workspaceId);
      if (stored) { directoryHandles.set(workspaceId, stored); return stored; }
    } catch { /* Fall through to the legacy handle database. */ }
  }
  const database = await directoryHandleDatabase();
  const handle = await new Promise<any>((resolve, reject) => {
    const request = database.transaction(DIRECTORY_HANDLE_STORE).objectStore(DIRECTORY_HANDLE_STORE).get(workspaceId);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Unable to restore the selected directory."));
  });
  database.close();
  if (handle) directoryHandles.set(workspaceId, handle);
  return handle;
}
async function ensureDirectoryPermission(handle: any) {
  if (!handle) return false;
  if (!handle.queryPermission || await handle.queryPermission({ mode: "readwrite" }) === "granted") return true;
  return await handle.requestPermission({ mode: "readwrite" }) === "granted";
}
function serializeDirectoryWrite(projectId: string, operation: () => Promise<void>) {
  const prior = directoryWriteQueues.get(projectId) || Promise.resolve();
  const next = prior.then(operation, operation);
  directoryWriteQueues.set(projectId, next);
  const cleanup = () => { if (directoryWriteQueues.get(projectId) === next) directoryWriteQueues.delete(projectId); };
  void next.then(cleanup, cleanup);
  return next;
}
async function saveWorkspaceToDirectory(workspace = activeWorkspace()) {
  let handle = await loadDirectoryHandle(workspace.id);
  if (!handle && typeof (window as any).showDirectoryPicker === "function") {
    handle = await (window as any).showDirectoryPicker({ id: "asasbits-projects", mode: "readwrite", startIn: "documents" });
    await storeDirectoryHandle(workspace.id, handle);
  }
  if (!handle || !await ensureDirectoryPermission(handle)) throw new Error("Access to the project directory was not granted. Use Save to choose the folder again.");
  const fileName = workspace.storage?.fileName || projectFileName(workspace.name);
  await serializeDirectoryWrite(workspace.id, async () => {
    const fileHandle = await handle.getFileHandle(fileName, { create: true });
    const writable = await fileHandle.createWritable();
    try { await writable.write(JSON.stringify(await projectEnvelopeWithAssets(workspace), null, 2)); }
    finally { await writable.close(); }
  });
  workspace.storage = { kind: "directory", directoryName: handle.name || workspace.storage?.directoryName || "Selected folder", fileName };
  workspace.updatedAt = new Date().toISOString();
  persistRegistry();
  return fileName;
}
async function autosaveWorkspaceToDirectory(payload: RepositoryProjectPayload) {
  const workspace = payload.workspace;
  if (workspace.storage?.kind !== "directory") return;
  setProjectSaveStatus("Folder sync pending", "pending");
  try {
    const handle = await loadDirectoryHandle(workspace.id);
    if (!handle) { setProjectSaveStatus("Reconnect folder", "pending"); return; }
    if (handle.queryPermission && await handle.queryPermission({ mode: "readwrite" }) !== "granted") {
      setProjectSaveStatus("Reconnect folder", "pending"); return;
    }
    const fileName = workspace.storage?.fileName || projectFileName(workspace.name);
    await serializeDirectoryWrite(workspace.id, async () => {
      const fileHandle = await handle.getFileHandle(fileName, { create: true });
      const writable = await fileHandle.createWritable();
      try {
        const envelope = await projectEnvelopeWithAssets(workspace, workspace.id, workspace.data);
        await writable.write(JSON.stringify(envelope, null, 2));
      } finally { await writable.close(); }
    });
    setProjectSaveStatus("Saved locally", "saved");
  } catch {
    setProjectSaveStatus("Reconnect folder", "pending");
  }
}
function queueFolderProjectSync(payload: RepositoryProjectPayload) {
  if (payload.workspace.storage?.kind !== "directory") return;
  const id = payload.workspace.id;
  folderPendingSnapshots.set(id, structuredClone(payload));
  if (folderSyncQueues.has(id)) return;
  const run = async () => {
    while (folderPendingSnapshots.has(id)) {
      const next = folderPendingSnapshots.get(id)!;
      folderPendingSnapshots.delete(id);
      await autosaveWorkspaceToDirectory(next);
    }
  };
  const queued = run(); folderSyncQueues.set(id, queued);
  void queued.finally(() => {
    if (folderSyncQueues.get(id) === queued) folderSyncQueues.delete(id);
    if (folderPendingSnapshots.has(id)) queueMicrotask(() => queueFolderProjectSync(folderPendingSnapshots.get(id)!));
  });
}
function templateWorkspace(templateId: string) {
  if (templateId === "blank") return blankWorkspace();
  const starter = migrateWorkspace(structuredClone(seed), seed);
  if (templateId === "cobot") return starter;
  if (templateId === "amr") {
    starter.plantuml = starter.plantuml.replace(/Collaborative robot cell/g, "Autonomous mobile robot");
    starter.architecture = architectureWorkspaceFromPlantUml(starter.plantuml);
    starter.silAssessments ||= [];
    return starter;
  }
  if (templateId === "automotive") {
    starter.fmea = []; starter.quantitative = blankWorkspace().quantitative; starter.fmeda = blankWorkspace().fmeda;
    return starter;
  }
  if (templateId === "railway") {
    starter.fmea = []; starter.silAssessments ||= [];
    starter.assurance.ram ||= [];
    starter.assurance.ram.push({ id: "RAM-STARTER", title: "Service reliability objective", status: "Draft" });
    return starter;
  }
  return blankWorkspace();
}
function openNewProjectWizard() {
  const form = $("#new-project-form") as HTMLFormElement;
  form.reset();
  form.querySelector<HTMLSelectElement>("[name=status]").value = "Planning";
  form.querySelector<HTMLInputElement>("[name=templateId][value=blank]").checked = true;
  form.querySelector<HTMLInputElement>("[name=storage][value=browser]").checked = true;
  loadNewProjectStructure("blank");
  $("#new-project-dialog").showModal();
}
function loadNewProjectStructure(templateId: string) {
  if (templateId === "blank" || templateId === "import") newProjectStructure = [{ id: crypto.randomUUID(), originalId: "", name: "Project work", purpose: "Organize the engineering work selected for this project.", featureIds: [] }];
  else {
    const template = templateWorkspace(templateId);
    newProjectStructure = template.workflow.phases.map(phase => ({ id: crypto.randomUUID(), originalId: phase.id, name: phase.name, purpose: richPlain(phase.purpose), featureIds: (phase.featureInstanceIds || []).map(id => featureInstanceById(id, template)?.featureId).filter(Boolean) }));
  }
  renderNewProjectStructure();
}
function renderNewProjectStructure() {
  $("#new-project-phases").innerHTML = newProjectStructure.map((phase, index) => `<article class="project-phase-editor" data-new-project-phase="${phase.id}"><div class="project-phase-editor-heading"><strong>Phase ${index + 1}</strong><div><button class="mini-btn" type="button" data-new-phase-move="-1" title="Move up" ${index === 0 ? "disabled" : ""}>↑</button><button class="mini-btn" type="button" data-new-phase-move="1" title="Move down" ${index === newProjectStructure.length - 1 ? "disabled" : ""}>↓</button><button class="mini-btn" type="button" data-new-phase-delete title="Remove phase">×</button></div></div><div class="form-grid"><label><span>Phase name</span><input data-new-phase-field="name" value="${esc(phase.name)}" required /></label><label><span>Purpose</span><textarea data-new-phase-field="purpose" required>${esc(phase.purpose)}</textarea></label></div><div class="project-feature-picker">${ASSIGNABLE_FEATURE_IDS.map(id => `<label><input type="checkbox" data-new-phase-feature="${id}" ${phase.featureIds.includes(id) ? "checked" : ""}/><span>${featureById(id)?.icon}</span>${esc(FEATURE_DEFAULT_NAMES[id])}</label>`).join("")}</div></article>`).join("") || '<div class="workflow-empty"><strong>No phases yet</strong><p>Add a phase to organize project features.</p></div>';
}
function applyNewProjectStructure(workspace) {
  const names = new Set<string>();
  newProjectStructure.forEach(phase => { const name = requireValue(phase.name, "Phase name"); const key = name.toLowerCase(); if (names.has(key)) throw new Error(`Phase name "${name}" is duplicated.`); names.add(key); requireValue(phase.purpose, `Purpose for ${name}`); });
  const selectedFeatureIds = new Set(newProjectStructure.flatMap(phase => phase.featureIds));
  for (const featureId of selectedFeatureIds) if (!workspace.featureInstances.some(instance => instance.featureId === featureId)) workspace.featureInstances.push({ id: crypto.randomUUID(), featureId, name: FEATURE_DEFAULT_NAMES[featureId], storageMode: OWNED_FEATURE_IDS.has(featureId) ? "owned" : "shared", ...(OWNED_FEATURE_IDS.has(featureId) ? { data: ownedFeatureData(workspace, featureId) } : {}) });
  workspace.featureInstances = workspace.featureInstances.filter(instance => selectedFeatureIds.has(instance.featureId));
  workspace.workflow.activeFeatureInstanceIds = Object.fromEntries(workspace.featureInstances.map(instance => [instance.featureId, instance.id]));
  const oldToNew = new Map<string, string>();
  workspace.workflow.phases = newProjectStructure.map(phase => {
    const id = crypto.randomUUID(); if (phase.originalId) oldToNew.set(phase.originalId, id);
    return { id, name: phase.name.trim(), purpose: richTextValue(phase.purpose), featureInstanceIds: phase.featureIds.map(featureId => workspace.featureInstances.find(instance => instance.featureId === featureId)?.id).filter(Boolean) };
  });
  workspace.workflow.activities = workspace.workflow.activities.filter(activity => oldToNew.has(activity.phaseId)).map(activity => ({ ...activity, phaseId: oldToNew.get(activity.phaseId) }));
  return workspace;
}
async function saveWorkspaceAs() {
  if (typeof (window as any).showDirectoryPicker !== "function") return alert("Save As requires a browser that supports folder access, such as Chrome or Edge.");
  try {
    persistState();
    const directory = await (window as any).showDirectoryPicker({ id: "asasbits-projects", mode: "readwrite", startIn: "documents" });
    const workspace = activeWorkspace();
    const requestedName = prompt("Project name:", workspace.name);
    if (requestedName === null) return;
    const otherWorkspaces = [...workspaceRegistry.workspaces, ...workspaceRegistry.closedWorkspaces].filter(item => item.id !== workspace.id);
    const validatedName = requireValue(requestedName, "Project name");
    const nextName = sameIdentifier(validatedName, workspace.name) ? validatedName : requireUniqueIdentifier(otherWorkspaces, validatedName, "Project name", { field: "name" });
    workspace.name = nextName;
    workspace.storage = { kind: "directory", directoryName: directory.name || "Selected folder", fileName: projectFileName(nextName) };
    await storeDirectoryHandle(workspace.id, directory);
    await saveWorkspaceToDirectory(workspace);
    renderWorkspaceControls();
  } catch (error) {
    if (error?.name === "AbortError") return;
    alert(error.message || "The project could not be saved to the selected workspace.");
  }
}
async function openWorkspaceDirectory() {
  if (typeof (window as any).showDirectoryPicker !== "function") {
    $("#workspace-file-input").click();
    return;
  }
  try {
    const directory = await (window as any).showDirectoryPicker({ id: "asasbits-projects", mode: "readwrite", startIn: "documents" });
    const candidates: any[] = [];
    for await (const entry of directory.values()) if (entry.kind === "file" && String(entry.name).toLowerCase().endsWith(".asasbits.json")) candidates.push(entry);
    candidates.sort((left, right) => left.name.localeCompare(right.name));
    if (!candidates.length) throw new Error("The selected workspace does not contain an .asasbits.json project file.");
    let selected = candidates[0];
    if (candidates.length > 1) {
      const requested = prompt(`Project file (${candidates.map(item => item.name).join(", ")}):`, selected.name);
      if (requested === null) return;
      selected = candidates.find(item => sameIdentifier(item.name, requested));
      if (!selected) throw new Error(`Project file "${requested}" was not found in the selected workspace.`);
    }
    const project = parseProject(await (await selected.getFile()).text());
    const imported = await importPortableProject(project, async workspace => {
      workspace.storage = { kind: "directory", directoryName: directory.name || "Selected folder", fileName: selected.name };
      await storeDirectoryHandle(workspace.id, directory);
    });
    if (!imported) return;
    renderWorkspaceControls();
  } catch (error) {
    if (error?.name === "AbortError") return;
    alert(error.message || "The workspace could not be opened.");
  }
}
function safeArtifactFileName(value: string, fallback: string) {
  const normalized = String(value || "").trim().replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-").replace(/^\.+/, "");
  return normalized || fallback;
}
function projectArtifactDefinitions() {
  const diagram = activeArchitectureDiagram();
  const diagramSlug = String(diagram.name || "diagram").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "diagram";
  const json = (value: any) => JSON.stringify(value, null, 2);
  return [
    { id: "diagram-dsl", label: "Active UML diagram · DSL", fileName: `${diagramSlug}.uml`, type: "text/plain", content: () => diagram.sourceDraft || diagram.source || serializeArchitectureDsl(diagram, { includeMetadata: false }) },
    { id: "diagram-svg", label: "Active UML diagram · SVG", fileName: `${diagramSlug}.svg`, type: "image/svg+xml", content: () => renderSvg(diagram, { includeMetadata: true }) },
    { id: "diagram-json", label: "Active UML diagram · JSON", fileName: `${diagramSlug}.diagram.json`, type: "application/json", content: () => json(diagram) },
    { id: "architecture-verification", label: "Architecture verification report", fileName: `${diagramSlug}-verification.json`, type: "application/json", available: Boolean(architectureVerification), content: () => json(architectureVerification) },
    { id: "fault-tree", label: "Fault tree DSL", fileName: "fault-tree.ft", type: "text/plain", content: () => state.faultTree.dsl },
    { id: "hazards", label: "Hazard catalogue · JSON", fileName: "hazards.json", type: "application/json", content: () => json(state.hazards) },
    { id: "requirements", label: "Safety requirements · JSON", fileName: "requirements.json", type: "application/json", content: () => json(state.requirements) },
    { id: "fmea", label: "FMEA worksheet · JSON", fileName: "fmea.json", type: "application/json", content: () => json(state.fmea) },
    { id: "fmeda", label: "FMEDA worksheet · JSON", fileName: "fmeda.json", type: "application/json", content: () => json(state.fmeda) },
    { id: "project-snapshot", label: "Complete project snapshot", fileName: projectFileName(activeWorkspace().name), type: "application/json", content: async () => JSON.stringify(await projectEnvelopeWithAssets(), null, 2) }
  ];
}
function openSaveArtifactDialog() {
  if (activeWorkspace().storage?.kind !== "directory") return alert("Use Save As to assign a workspace folder before saving project artifacts.");
  const definitions = projectArtifactDefinitions();
  $("#save-artifact-kind").innerHTML = definitions.map(item => `<option value="${esc(item.id)}" ${item.available === false ? "disabled" : ""}>${esc(item.label)}${item.available === false ? " · run analysis first" : ""}</option>`).join("");
  const selected = definitions.find(item => item.available !== false)!;
  $("#save-artifact-kind").value = selected.id;
  $("#save-artifact-file-name").value = selected.fileName;
  $("#save-artifact-dialog").showModal();
}
async function saveProjectArtifact(kind: string, requestedFileName: string) {
  const workspace = activeWorkspace();
  let directory = await loadDirectoryHandle(workspace.id);
  if (!directory || !await ensureDirectoryPermission(directory)) throw new Error("The workspace folder is unavailable. Use Save As to reconnect it.");
  const definition = projectArtifactDefinitions().find(item => item.id === kind && item.available !== false);
  if (!definition) throw new Error("The selected artifact is not currently available.");
  const artifactsDirectory = await directory.getDirectoryHandle("artifacts", { create: true });
  const fileName = safeArtifactFileName(requestedFileName, definition.fileName);
  const fileHandle = await artifactsDirectory.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  try { await writable.write(await definition.content()); }
  finally { await writable.close(); }
  return fileName;
}
function matchingWorkspace(items, project) {
  return items.find(workspace => (project.id && workspace.id === project.id) || sameIdentifier(workspace.name, project.name));
}
function blankWorkspaceRecord() {
  const existing = allWorkspaceRecords();
  let name = "Untitled workspace";
  for (let suffix = 2; existing.some(workspace => sameIdentifier(workspace.name, name)); suffix++) name = `Untitled workspace ${suffix}`;
  return normalizeWorkspaceRecord({ id: workspaceId(), name, data: blankWorkspace(), templateId: "blank" });
}
function openProject(project, options: { deferPersistence?: boolean } = {}) {
  refreshWorkspaceRegistry();
  const open = matchingWorkspace(workspaceRegistry.workspaces, project);
  if (open) {
    const alreadyOpen = tabWorkspaceIds().includes(open.id);
    openWorkspaceInTab(open.id);
    switchWorkspace(open.id);
    alert(alreadyOpen ? `Workspace "${open.name}" is already open in this tab.` : `Workspace "${open.name}" opened in this tab.`);
    return null;
  }
  const closed = matchingWorkspace(workspaceRegistry.closedWorkspaces, project);
  if (closed) {
    workspaceRegistry.closedWorkspaces = workspaceRegistry.closedWorkspaces.filter(workspace => workspace.id !== closed.id);
    const index = Math.min(closed.closedIndex ?? workspaceRegistry.workspaces.length, workspaceRegistry.workspaces.length);
    delete closed.closedIndex;
    workspaceRegistry.workspaces.splice(index, 0, closed);
    persistRegistry(); openWorkspaceInTab(closed.id); switchWorkspace(closed.id);
    alert(`Workspace "${closed.name}" reopened.`);
    return null;
  }
  const archived = matchingWorkspace(workspaceRegistry.archivedWorkspaces, project);
  if (archived) {
    workspaceRegistry.archivedWorkspaces = workspaceRegistry.archivedWorkspaces.filter(workspace => workspace.id !== archived.id);
    delete archived.archivedAt;
    workspaceRegistry.workspaces.push(archived);
    persistRegistry(); openWorkspaceInTab(archived.id); switchWorkspace(archived.id);
    alert(`Archived workspace "${archived.name}" restored and opened.`);
    return null;
  }
  const workspace = normalizeWorkspaceRecord({ id: project.id || workspaceId(), name: requireValue(project.name, "Workspace name"), description: project.description, owner: project.owner, status: project.status, templateId: project.templateId || "import", createdAt: project.createdAt, checkpoints: project.checkpoints, data: validateWorkspaceData(structuredClone(project.data)) });
  if (options.deferPersistence) projectsImporting.add(workspace.id);
  workspaceRegistry.workspaces.push(workspace); persistRegistry(); openWorkspaceInTab(workspace.id); switchWorkspace(workspace.id);
  alert(`Workspace "${workspace.name}" opened.`);
  return workspace;
}
function openActiveWorkspaceInNewTab() {
  persistState();
  const url = new URL(location.href);
  url.searchParams.set("workspace", activeWorkspace().id);
  window.open(url, "_blank", "noopener");
}
function closeActiveWorkspace() {
  persistState();
  refreshWorkspaceRegistry();
  const workspace = activeWorkspace();
  const remaining = setTabWorkspaceIds(tabWorkspaceIds().filter(id => id !== workspace.id));
  let next = workspaceRegistry.workspaces.find(item => remaining.includes(item.id));
  if (!next) {
    next = workspaceRegistry.workspaces.find(item => item.id !== workspace.id);
    if (!next) {
      next = blankWorkspaceRecord();
      workspaceRegistry.workspaces.push(next);
      persistRegistry();
    }
    openWorkspaceInTab(next.id);
  }
  switchWorkspace(next.id);
}
function projectEnvelope(workspace = activeWorkspace(), dataOverride?: FeatureRecord) {
  if (workspace.id === activeWorkspaceId() && dataOverride === undefined) { flushActiveEditors(); syncActiveFeatureInstances(); }
  const data = dataOverride ?? (workspace.id === activeWorkspaceId() ? state : workspace.data);
  return { format: PROJECT_FORMAT, version: PROJECT_VERSION, exportedAt: new Date().toISOString(), workspace: { id: workspace.id, name: workspace.name, description: workspace.description || "", owner: workspace.owner || "", status: workspace.status || "Planning", templateId: workspace.templateId || "legacy", createdAt: workspace.createdAt, checkpoints: structuredClone(workspace.checkpoints || []), data: structuredClone(data) } };
}
function blobDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(reader.error || new Error("Unable to encode project asset.")); reader.readAsDataURL(blob);
  });
}
async function portableProjectAssets(projectId: string) {
  const assets = await projectRepository?.listAssets(projectId) || [];
  return Promise.all(assets.map(async asset => ({ id: asset.id, name: asset.name, mimeType: asset.mimeType, data: await blobDataUrl(asset.blob), metadata: asset.metadata || {} })));
}
function engineeringNotebooks(workspaceData: FeatureRecord) {
  return [workspaceData?.notepad, ...(workspaceData?.featureInstances || [])
    .filter(instance => instance.featureId === "notepad" && instance.storageMode === "owned")
    .map(instance => instance.data)].filter(Boolean);
}
function remapEngineeringNoteAssets(workspaceData: FeatureRecord, identifiers: Map<string, string>) {
  if (!identifiers.size) return;
  const visit = (node: any) => {
    if (!node || typeof node !== "object") return;
    if (node.type === "image") {
      const source = String(node.attrs?.src || "");
      const currentId = source.toLowerCase().startsWith("asset:") ? source.slice(6) : "";
      const nextId = identifiers.get(currentId);
      if (nextId) node.attrs = { ...node.attrs, src: `asset:${nextId}`, ...(node.attrs?.title === currentId ? { title: nextId } : {}) };
    }
    for (const child of node.content || []) visit(child);
  };
  for (const notebook of engineeringNotebooks(workspaceData)) {
    visit(notebook.document);
    // The JSON document is canonical. Avoid retaining compatibility HTML with
    // stale asset identifiers; it is regenerated on the next editor snapshot.
    if (typeof notebook.html === "string") notebook.html = "";
  }
}
async function copyProjectAssets(sourceProjectId: string, targetProjectId: string, targetData: FeatureRecord) {
  if (!projectRepository || sourceProjectId === targetProjectId) return new Map<string, string>();
  const identifiers = new Map<string, string>();
  for (const asset of await projectRepository.listAssets(sourceProjectId)) {
    const copied = await projectRepository.putAsset({
      projectId: targetProjectId,
      blob: asset.blob,
      name: asset.name,
      mimeType: asset.mimeType,
      metadata: structuredClone(asset.metadata || {})
    }, { allowMissingProject: true });
    identifiers.set(asset.id, copied.id);
  }
  remapEngineeringNoteAssets(targetData, identifiers);
  return identifiers;
}
async function projectEnvelopeWithAssets(workspace = activeWorkspace(), assetProjectId = workspace.id, dataOverride?: FeatureRecord) {
  const envelope: any = projectEnvelope(workspace, dataOverride);
  const assets = await portableProjectAssets(assetProjectId);
  if (assets.length) envelope.assets = assets;
  return envelope;
}
async function storePortableProjectAssets(assets: FeatureRecord[], projectId: string) {
  const identifiers = new Map<string, string>();
  if (!projectRepository || !Array.isArray(assets)) return identifiers;
  for (const asset of assets) {
    if (!asset || typeof asset.id !== "string" || !/^data:image\/(?:png|jpe?g|gif|webp|avif);base64,/i.test(String(asset.data || ""))) continue;
    const blob = await (await fetch(asset.data)).blob();
    if (!/^image\/(?:png|jpe?g|gif|webp|avif)$/i.test(blob.type) || blob.size > 25 * 1024 * 1024) continue;
    const existing = await projectRepository.getAsset(asset.id);
    const id = existing && existing.projectId !== projectId ? crypto.randomUUID() : asset.id;
    await projectRepository.putAsset({ id, projectId, blob, name: String(asset.name || asset.id), mimeType: blob.type, metadata: asset.metadata && typeof asset.metadata === "object" ? asset.metadata : {} }, { allowMissingProject: true });
    if (id !== asset.id) identifiers.set(asset.id, id);
  }
  return identifiers;
}
async function importServerProjectAssets(assets: FeatureRecord[], payload: RepositoryProjectPayload) {
  const identifiers = await storePortableProjectAssets(assets, payload.workspace.id);
  remapEngineeringNoteAssets(payload.workspace.data, identifiers);
  return identifiers.size > 0;
}
async function importPortableProjectAssets(project: FeatureRecord, projectId: string) {
  if (!projectRepository && Array.isArray(project.assets) && project.assets.length) throw new Error("Project assets cannot be imported because durable browser storage is unavailable.");
  if (!projectRepository || !Array.isArray(project.assets)) return;
  const identifiers = await storePortableProjectAssets(project.assets, projectId);
  if (identifiers.size) {
    remapEngineeringNoteAssets(project.data, identifiers);
    const target = workspaceWithCollection(projectId)?.workspace;
    if (target) remapEngineeringNoteAssets(target.data, identifiers);
    if (projectId === activeWorkspaceId()) {
      clearTimeout(notepadSaveTimer); notepadDirty = false; activeNotesInstanceId = "";
      remapEngineeringNoteAssets(state, identifiers); persistState(); renderAll();
    } else persistRegistry();
  }
  engineeringNotesEditor?.refreshAssets();
}
async function finalizePortableProjectImport(projectId: string) {
  const found = workspaceWithCollection(projectId);
  if (!found) throw new Error("The imported workspace is no longer available.");
  if (projectId === activeWorkspaceId()) {
    flushActiveEditors(); syncActiveFeatureInstances();
    found.workspace.data = structuredClone(state);
  }
  found.workspace.updatedAt = new Date().toISOString();

  // Keep the import gate in place while writing the synchronous recovery
  // snapshot. The one authoritative commit below is the first point at which
  // this project may be announced to another tab or synchronization target.
  persistRegistry();
  const payload = repositoryPayload(found.workspace, found.collection);
  const hash = payloadHash(payload);
  projectsImporting.delete(projectId);
  scheduleRepositoryCommit(payload, true);
  await flushProjectRepository(projectId);
  if (projectRepository && repositoryHydrated && repositoryCommittedHashes.get(projectId) !== hash) {
    throw new Error("The imported workspace could not be saved locally.");
  }

  // The repository commit normally starts this queue. Start it explicitly only
  // when needed (including the legacy-storage fallback), then wait for the
  // current server write to finish so import completion is a true barrier.
  if (!serverSyncQueues.has(projectId) && !serverPendingSnapshots.has(projectId)) queueServerProjectSync(payload);
  await flushServerProjectSync(projectId);
}
async function discardIncompletePortableProject(projectId: string, previousProjectId: string | null) {
  clearTimeout(repositoryCommitTimers.get(projectId)); clearTimeout(repositoryRetryTimers.get(projectId));
  repositoryCommitTimers.delete(projectId); repositoryRetryTimers.delete(projectId); repositoryRetryAttempts.delete(projectId);
  repositoryPendingSnapshots.delete(projectId); repositoryDirtyProjects.delete(projectId); serverPendingSnapshots.delete(projectId);
  for (const collection of projectCollections) workspaceRegistry[collection] = (workspaceRegistry[collection] || []).filter(item => item.id !== projectId);
  persistRegistry();
  projectsImporting.delete(projectId);
  if (projectRepository) {
    for (const asset of await projectRepository.listAssets(projectId)) await projectRepository.deleteAsset(asset.id);
    await projectRepository.deleteDirectoryHandle(projectId).catch(() => false);
    const stored = await projectRepository.getProject(projectId);
    if (stored) await projectRepository.deleteProject(projectId, stored.revision).catch(() => undefined);
  }
  const fallback = (previousProjectId && workspaceWithCollection(previousProjectId)?.workspace)
    || workspaceRegistry.workspaces[0];
  if (activeWorkspaceId() === projectId && fallback) switchWorkspace(fallback.id, "replace");
  else renderWorkspaceControls();
}
async function importPortableProject(project: FeatureRecord, configure?: (workspace: FeatureRecord) => void | Promise<void>) {
  const previousProjectId = activeWorkspaceId();
  const opened = openProject(project, { deferPersistence: true });
  if (!opened) return null;
  try {
    await importPortableProjectAssets(project, opened.id);
    // openProject switches workspaces, and switchWorkspace refreshes the
    // registry from recovery storage. Always configure the resulting live
    // record rather than the pre-switch object returned by openProject.
    const live = workspaceWithCollection(opened.id)?.workspace;
    if (!live) throw new Error("The imported workspace is no longer available.");
    await configure?.(live);
    await finalizePortableProjectImport(opened.id);
    return workspaceWithCollection(opened.id)?.workspace || live;
  } catch (error) {
    await discardIncompletePortableProject(opened.id, previousProjectId);
    throw error;
  }
}
function parseProject(text) {
  const parsed = JSON.parse(text);
  const hasEnvelope = [PROJECT_FORMAT, ...LEGACY_PROJECT_FORMATS].includes(parsed.format);
  const data = hasEnvelope ? parsed.workspace?.data : parsed;
  const name = hasEnvelope ? parsed.workspace?.name : "Imported safety workspace";
  if (!data || !Array.isArray(data.components) || !Array.isArray(data.hazards) || !Array.isArray(data.fmea)) throw new Error("The JSON file is not a valid AsasBits Studio workspace.");
  return { id: hasEnvelope ? parsed.workspace?.id : undefined, name: name || "Imported safety workspace", description: hasEnvelope ? parsed.workspace?.description || "" : "", owner: hasEnvelope ? parsed.workspace?.owner || "" : "", status: hasEnvelope ? parsed.workspace?.status || "Planning" : "Planning", templateId: hasEnvelope ? parsed.workspace?.templateId || "legacy" : "import", createdAt: hasEnvelope ? parsed.workspace?.createdAt : undefined, checkpoints: hasEnvelope ? parsed.workspace?.checkpoints || [] : [], assets: hasEnvelope && Array.isArray(parsed.assets) ? parsed.assets : [], data: validateWorkspaceData(data) };
}
async function downloadProject(workspace = activeWorkspace(), fileName = projectFileName(workspace.name), assetProjectId = workspace.id) {
  if (workspace.id === activeWorkspaceId()) persistState();
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([JSON.stringify(await projectEnvelopeWithAssets(workspace, assetProjectId), null, 2)], { type: "application/json" }));
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 0);
}
function openProjectDetails() {
  const workspace = activeWorkspace();
  const form = $("#project-details-form") as HTMLFormElement;
  form.querySelector<HTMLInputElement>("[name=name]").value = workspace.name;
  form.querySelector<HTMLTextAreaElement>("[name=description]").value = workspace.description || "";
  form.querySelector<HTMLInputElement>("[name=owner]").value = workspace.owner || "";
  form.querySelector<HTMLSelectElement>("[name=status]").value = workspace.status || "Planning";
  $("#project-details-dialog").showModal();
}
async function duplicateProject(workspace = activeWorkspace(), suffix = "copy", dataOverride?: FeatureRecord) {
  persistState();
  const base = `${workspace.name} ${suffix}`;
  let name = base;
  for (let index = 2; allWorkspaceRecords().some(item => sameIdentifier(item.name, name)); index++) name = `${base} ${index}`;
  const data = structuredClone(dataOverride ?? (workspace.id === activeWorkspaceId() ? state : workspace.data));
  const copy = createWorkspace(name, data, null, { description: workspace.description, owner: workspace.owner, status: "Planning", templateId: workspace.templateId });
  await copyProjectAssets(workspace.id, copy.id, copy.data);
  if (copy.id === activeWorkspaceId()) {
    clearTimeout(notepadSaveTimer); notepadDirty = false; activeNotesInstanceId = "";
    state = migrateWorkspace(structuredClone(copy.data)); persistState(); renderAll();
  } else {
    copy.updatedAt = new Date().toISOString(); persistRegistry();
  }
  await flushProjectRepository(copy.id);
  return copy;
}
function archiveActiveProject() {
  persistState(); refreshWorkspaceRegistry();
  const workspace = activeWorkspace();
  if (!confirm(`Archive "${workspace.name}"? It will close in all local tabs and remain recoverable.`)) return;
  workspace.archivedAt = new Date().toISOString();
  workspaceRegistry.workspaces = workspaceRegistry.workspaces.filter(item => item.id !== workspace.id);
  workspaceRegistry.archivedWorkspaces.push(workspace);
  setTabWorkspaceIds(tabWorkspaceIds().filter(id => id !== workspace.id));
  if (!workspaceRegistry.workspaces.length) workspaceRegistry.workspaces.push(blankWorkspaceRecord());
  const next = workspaceRegistry.workspaces[0];
  persistRegistry();
  architectureSelectedId = ""; architectureSelectedConstraintId = ""; architectureVerification = null;
  openWorkspaceInTab(next.id);
  switchWorkspace(next.id, "replace");
}
function restoreArchivedProject(id: string) {
  refreshWorkspaceRegistry();
  const workspace = workspaceRegistry.archivedWorkspaces.find(item => item.id === id);
  if (!workspace) return;
  workspaceRegistry.archivedWorkspaces = workspaceRegistry.archivedWorkspaces.filter(item => item.id !== id);
  delete workspace.archivedAt;
  workspace.updatedAt = new Date().toISOString();
  workspaceRegistry.workspaces.push(workspace);
  persistRegistry(); openWorkspaceInTab(id); switchWorkspace(id);
  renderArchives();
}
async function permanentlyDeleteArchivedProject(id: string) {
  const workspace = workspaceRegistry.archivedWorkspaces.find(item => item.id === id);
  if (!workspace || !confirm(`Permanently delete archived project "${workspace.name}"? This cannot be undone.`)) return;
  let locallyRemoved = false;
  try {
    await rememberPendingServerDelete(id);
    workspaceRegistry.archivedWorkspaces = workspaceRegistry.archivedWorkspaces.filter(item => item.id !== id);
    repositorySuppressScheduling = true;
    try { persistRegistry(); }
    finally { repositorySuppressScheduling = false; }
    locallyRemoved = true;
    clearTimeout(repositoryCommitTimers.get(id)); clearTimeout(repositoryRetryTimers.get(id));
    repositoryCommitTimers.delete(id); repositoryRetryTimers.delete(id); repositoryRetryAttempts.delete(id); repositoryPendingSnapshots.delete(id); repositoryDirtyProjects.delete(id);
    if (projectRepository) {
      await repositoryCommitQueues.get(id);
      const stored = await projectRepository.getProject(id);
      if (stored) await projectRepository.deleteProject(id, stored.revision);
    }
    repositoryRevisions.delete(id); repositoryCommittedHashes.delete(id); serverSyncedHashes.delete(id);
    queueServerProjectDelete(id); renderArchives();
  } catch (error) {
    if (!locallyRemoved) {
      pendingServerDeletes.delete(id); await persistServerSyncState().catch(() => undefined);
      alert(error instanceof Error ? error.message : "The project could not be permanently deleted.");
    } else {
      queueServerProjectDelete(id); renderArchives(); setProjectSaveStatus("Saved locally · Sync pending", "pending");
      console.error("The local project was removed but cleanup remains queued", error);
    }
  }
}
function renderArchives() {
  refreshWorkspaceRegistry();
  $("#archives-list").innerHTML = workspaceRegistry.archivedWorkspaces.length ? workspaceRegistry.archivedWorkspaces.map(workspace => `
    <article><div><strong>${esc(workspace.name)}</strong><p>${esc(workspace.description || "No description")}</p><small>Archived ${esc(new Date(workspace.archivedAt || workspace.updatedAt).toLocaleString())}</small></div>
    <div class="management-actions"><button type="button" class="button secondary" data-restore-archive="${workspace.id}">Restore</button><button type="button" class="button secondary" data-export-archive="${workspace.id}">Export</button><button type="button" class="button danger" data-delete-archive="${workspace.id}">Delete permanently</button></div></article>`).join("") : `<div class="empty-state">No archived projects.</div>`;
}
function saveCheckpoint(title: string, description = "", requestedWorkspace = activeWorkspace()) {
  const workspaceRecordId = requestedWorkspace.id;
  if (workspaceRecordId === activeWorkspaceId()) persistState(); else refreshWorkspaceRegistry();
  const workspace = allWorkspaceRecords().find(item => item.id === workspaceRecordId);
  if (!workspace) throw new Error("The project is no longer available.");
  if ((workspace.checkpoints || []).length >= 20) throw new Error("This project already has 20 checkpoints. Delete one from Version History before adding another.");
  const checkpoint = { id: crypto.randomUUID(), title: requireValue(title, "Checkpoint title"), description: String(description || "").trim(), timestamp: new Date().toISOString(), data: structuredClone(workspace.data) };
  workspace.checkpoints.unshift(checkpoint);
  try { persistRegistry(); } catch (error) { workspace.checkpoints.shift(); throw error; }
  return checkpoint;
}
function restoreCheckpoint(id: string) {
  const workspace = activeWorkspace();
  const checkpoint = workspace.checkpoints.find(item => item.id === id);
  if (!checkpoint || !confirm(`Restore checkpoint "${checkpoint.title}"? A recovery checkpoint of the current state will be created first.`)) return;
  if (workspace.checkpoints.length >= 20) return alert("Delete one checkpoint first so a recovery checkpoint can be created.");
  saveCheckpoint("Before restore", `Automatic recovery before restoring “${checkpoint.title}”.`, workspace);
  state = validateWorkspaceData(structuredClone(checkpoint.data));
  persistState(); renderAll(); renderVersionHistory();
}
function renderVersionHistory() {
  const checkpoints = activeWorkspace().checkpoints || [];
  $("#version-history-list").innerHTML = checkpoints.length ? checkpoints.map(item => `
    <article><div><strong>${esc(item.title)}</strong><p>${esc(item.description || "No description")}</p><small>${esc(new Date(item.timestamp).toLocaleString())}</small></div>
    <div class="management-actions"><button type="button" class="button secondary" data-restore-checkpoint="${item.id}">Restore</button><button type="button" class="button secondary" data-duplicate-checkpoint="${item.id}">Duplicate</button><button type="button" class="button secondary" data-export-checkpoint="${item.id}">Export</button><button type="button" class="mini-btn" data-delete-checkpoint="${item.id}" aria-label="Delete checkpoint">×</button></div></article>`).join("") : `<div class="empty-state">No checkpoints yet. Save one before a significant change.</div>`;
}

const GUIDE_ARTICLES = [
  { id: "getting-started", category: "Getting started", title: "Start a dependable project", views: ["overview"], html: `<p>Create a project with a meaningful name, scope description, owner, and lifecycle status. Then follow <strong>Continue work</strong> through the first incomplete workflow activity.</p>` },
  { id: "workflow", category: "Workflow", title: "Use the guided workflow", views: ["workflow"], html: `<p>Project workflow phases organize engineering work without locking later tools. Completion is explicit; readiness is inferred from expected artifacts.</p>` },
  { id: "architecture", category: "Feature guides", title: "Define system architecture", views: ["architecture"], html: `<p>Define components before creating component-linked records. Use stable aliases such as <code>SCAN</code> or <code>PLC</code>, then validate interfaces and behavior.</p>` },
  { id: "assurance", category: "Feature guides", title: "Verify and assure", views: ["assurance"], html: `<p>Use Lifecycle assurance for V&amp;V execution, approved evidence, deviations, change impact, baselines, reviews, hazard closure, RAM objectives, interfaces, and safety-case claims.</p>` },
  { id: "inputs", category: "Inputs", title: "Engineering input reference", views: ["fmea", "fmeda", "quantitative", "sil"], html: `<h3>Ratings and calculations</h3><p>Severity, occurrence, and detection use integer values from <code>1</code> to <code>10</code>. Document the rating scale and apply it consistently.</p><p>Fractions, diagnostic coverage, and beta factors must be between <code>0</code> and <code>1</code>. Failure rates are finite, non-negative failures per hour; proof-test intervals are positive hours.</p><p>FMEDA symbols may use names such as <code>lambda_scanner</code>.</p>` },
  { id: "shortcuts", category: "Shortcuts", title: "Keyboard shortcuts", views: [], html: `<p><kbd>Ctrl/⌘ K</kbd> searches commands, features, and guides. <kbd>Ctrl/⌘ S</kbd> saves, <kbd>Ctrl/⌘ N</kbd> creates a project, <kbd>Ctrl/⌘ O</kbd> opens one, <kbd>F1</kbd> opens contextual help, and <kbd>Escape</kbd> closes menus.</p>` },
  { id: "samples", category: "Samples", title: "Starter templates", views: ["workflow"], html: `<p>Blank, Cobot, AMR, Automotive, and Railway templates provide engineering starter content. Your project identity always remains user supplied.</p>` },
  { id: "release-notes", category: "Release notes", title: "What’s new", views: [], html: `<p>Professional project profiles, accessible menus, project templates, local checkpoints, archives, and a contextual guide center are now available.</p>` },
  { id: "maintainer", category: "About", title: "Maintain the application without AI", views: [], html: `<p>Learn the source structure, browser debugging, safe change workflow, troubleshooting, recovery, and feature development through ten guided labs.</p><p><a class="button secondary" href="docs/MAINTAINER-HANDBOOK.md" target="_blank" rel="noopener">Open maintainer handbook ↗</a></p>` },
  { id: "about", category: "About", title: "About AsasBits Studio", views: [], html: `<p><strong>Asas</strong> comes from the Arabic word <strong>أساس</strong>, meaning foundation or basis. <strong>Bits</strong> are digital building blocks. Together they express sound foundations for dependable systems. Pronounce it <strong>uh-SAAS bits</strong>.</p>` }
];
function guideProgress() {
  try { return JSON.parse(localStorage.getItem(GUIDE_PROGRESS_KEY) || "{}"); } catch { return {}; }
}
function contextualGuideId() {
  return GUIDE_ARTICLES.find(article => article.views.includes(activeView()))?.id || "getting-started";
}
function renderGuide(selectedId = "getting-started", query = "") {
  const term = query.trim().toLowerCase();
  const visible = GUIDE_ARTICLES.filter(article => !term || `${article.category} ${article.title} ${article.html}`.toLowerCase().includes(term));
  const selected = visible.find(article => article.id === selectedId) || visible[0] || GUIDE_ARTICLES[0];
  $("#guide-nav").innerHTML = visible.map(article => `<button type="button" class="${article.id === selected.id ? "active" : ""}" data-guide="${article.id}"><span>${esc(article.category)}</span>${esc(article.title)}</button>`).join("");
  $("#guide-title").textContent = selected.title;
  $("#guide-content").innerHTML = selected.html;
  const progress = guideProgress();
  const checklist = [["profile", "Complete project details"], ["workflow", "Review the project workflow"], ["checkpoint", "Save a first checkpoint"]];
  $("#guide-checklist").innerHTML = `<h3>First-run checklist</h3>${checklist.map(([id, label]) => `<label><input type="checkbox" data-guide-check="${id}" ${progress[id] ? "checked" : ""} />${label}</label>`).join("")}`;
}
function openGuide(id = contextualGuideId()) {
  $("#guide-search").value = "";
  renderGuide(id);
  $("#help-dialog").showModal();
}

// Cross-feature lookup helpers used to preserve traceability in the UI.
function options(items, selected = "", optional = false) {
  return `${optional ? '<option value="">Not linked</option>' : ""}${items.map(x => `<option value="${esc(x.id)}" ${x.id === selected ? "selected" : ""}>${esc(x.id)} · ${esc(x.name)}</option>`).join("")}`;
}
function named(group, id) { return itemBy(group, id)?.name || "Not linked"; }

// HARA and SIL features: deterministic risk classification rules.
function deriveAsil(severity, exposure, controllability) {
  if (severity === "S0" || exposure === "E0" || controllability === "C0") return "QM";
  const table = {
    S1: { E1: ["QM", "QM", "QM"], E2: ["QM", "QM", "QM"], E3: ["QM", "QM", "ASIL A"], E4: ["QM", "ASIL A", "ASIL B"] },
    S2: { E1: ["QM", "QM", "QM"], E2: ["QM", "QM", "ASIL A"], E3: ["QM", "ASIL A", "ASIL B"], E4: ["ASIL A", "ASIL B", "ASIL C"] },
    S3: { E1: ["QM", "QM", "ASIL A"], E2: ["QM", "ASIL A", "ASIL B"], E3: ["ASIL A", "ASIL B", "ASIL C"], E4: ["ASIL B", "ASIL C", "ASIL D"] }
  };
  return table[severity]?.[exposure]?.[Number(controllability.slice(1)) - 1] || "QM";
}
function deriveSil(consequence, frequency, avoidance, demand) {
  const riskWeight = Number(consequence.slice(1)) + Number(frequency.slice(1)) + Number(avoidance.slice(1)) - 3;
  const demandShift = Number(demand.slice(1)) - 2;
  const level = Math.max(0, Math.min(4, riskWeight + demandShift));
  return level ? `SIL ${level}` : "No SIL";
}
function silClass(sil) { return sil === "No SIL" ? "asil-qm" : `sil-${sil.slice(-1)}`; }
const silBands = {
  continuous: { "SIL 1": [1e-6, 1e-5], "SIL 2": [1e-7, 1e-6], "SIL 3": [1e-8, 1e-7], "SIL 4": [1e-9, 1e-8] },
  low: { "SIL 1": [1e-2, 1e-1], "SIL 2": [1e-3, 1e-2], "SIL 3": [1e-4, 1e-3], "SIL 4": [1e-5, 1e-4] }
};

// Architecture DSL completion state and behavior.
const plantumlCompletions = [
  ["@startuml", "@startuml\ntitle $0\n\n@enduml", "PlantUML document"],
  ["title", "title $0", "PlantUML diagram title"],
  ["component", 'component "$0" as COMPONENT', "component entity"],
  ["nested rectangle", 'rectangle "$0" as PARENT {\n  rectangle "Child" as CHILD\n}', "shape containing another shape"],
  ["class", 'class "$0" as CLASS {\n  + id: UUID\n  + validate(): Result\n}', "class entity"],
  ["node", 'node "$0" as NODE', "deployment node"],
  ["artifact", 'artifact "$0" as ARTIFACT', "artifact entity"],
  ["state", 'state "$0" as STATE', "PlantUML state"],
  ["state machine", 'state "$0" as IDLE\nstate "Running" as RUNNING\n[*] --> IDLE\nIDLE --> RUNNING : start\nRUNNING --> [*] : stop', "PlantUML state machine"],
  ["participant", 'participant "$0" as PARTICIPANT', "PlantUML sequence participant"],
  ["start", "start\n:$0;\nstop", "PlantUML activity flow"],
  ["dependency", 'SOURCE ..> TARGET : "$0"', "dependency connector"],
  ["association", 'SOURCE -- TARGET : "$0"', "association connector"],
  ["generalization", 'SOURCE --|> TARGET : "$0"', "generalization connector"],
  ["simulation", 'simulation {\n  variable $0: boolean = false shared\n  architecture {\n    scheduling deterministic-priority\n    capacity 1\n    eventLatency 0 ms\n    sharedResourcePolicy mutex\n    concurrency 1\n  }\n}', "AsasBits simulation extension"],
  ["behavior", 'behavior "$0" for SOURCE --> TARGET {\n  guard "condition"\n  effect "variable = true"\n  duration 1 ms\n  deadline 10 ms\n  priority 0\n}', "AsasBits transition behavior extension"],
  ["stereotype", '<<$0>>', "element stereotype"],
  ["legacy diagram", 'diagram "$0" {\n}', "legacy AsasBits diagram"]
].map(([label, insert, detail]) => ({ label, insert, detail }));
let plantumlMatches = [];
let plantumlCompletionIndex = 0;
let plantumlCompletionRange;
let architectureSourceDraft = "";

function currentPlantumlToken(editor = $("#plantuml-source")) {
  const beforeCursor = editor.value.slice(0, editor.selectionStart);
  const match = beforeCursor.match(/(?:^|\s)([@A-Za-z][A-Za-z ]*)$/);
  if (!match) return null;
  const text = match[1];
  return { text, start: editor.selectionStart - text.length, end: editor.selectionStart };
}
function closePlantumlCompletions() {
  const editor = $("#plantuml-source"); const menu = $("#plantuml-completions");
  plantumlMatches = []; plantumlCompletionRange = null; menu.hidden = true; menu.replaceChildren();
  editor.setAttribute("aria-expanded", "false"); editor.removeAttribute("aria-activedescendant");
}
function renderPlantumlCompletions() {
  const editor = $("#plantuml-source"); const menu = $("#plantuml-completions"); const token = currentPlantumlToken(editor);
  if (!token?.text) return closePlantumlCompletions();
  const query = token.text.toLowerCase();
  plantumlMatches = plantumlCompletions.filter(item => item.label.startsWith(query)).slice(0, 7);
  if (!plantumlMatches.length) return closePlantumlCompletions();
  plantumlCompletionRange = token; plantumlCompletionIndex = Math.min(plantumlCompletionIndex, plantumlMatches.length - 1);
  menu.innerHTML = plantumlMatches.map((item, index) => `<button type="button" class="completion-item ${index === plantumlCompletionIndex ? "active" : ""}" id="plantuml-completion-${index}" role="option" aria-selected="${index === plantumlCompletionIndex}" data-completion-index="${index}"><strong>${esc(item.label)}</strong><span>${esc(item.detail)}</span></button>`).join("");
  menu.hidden = false; editor.setAttribute("aria-expanded", "true"); editor.setAttribute("aria-activedescendant", `plantuml-completion-${plantumlCompletionIndex}`);
}
function insertPlantumlCompletion(index = plantumlCompletionIndex) {
  const editor = $("#plantuml-source"); const item = plantumlMatches[index];
  if (!item || !plantumlCompletionRange) return;
  const marker = item.insert.indexOf("$0"); const inserted = item.insert.replace("$0", "");
  editor.setRangeText(inserted, plantumlCompletionRange.start, plantumlCompletionRange.end, "end");
  const cursor = plantumlCompletionRange.start + (marker === -1 ? inserted.length : marker);
  editor.setSelectionRange(cursor, cursor); editor.focus(); closePlantumlCompletions();
  editor.dispatchEvent(new Event("input", { bubbles: true }));
}

// Fault-tree DSL editor completion: templates keep the structured syntax discoverable.
const faultTreeCompletions = [
  ["fault_tree", 'fault_tree "$0" {\n  top: TOP\n\n  gate TOP {\n    type: OR\n    label: "Top event"\n    children: [EVENT_ID]\n    layer: Layer 1\n  }\n}', "new fault tree"],
  ["top", "top: $0", "select top event"],
  ["gate", "gate $0 {\n  type: OR\n  label: \"Intermediate event\"\n  children: [EVENT_ID]\n  layer: Layer 1\n}", "intermediate gate"],
  ["basic", "basic $0 {\n  label: \"Basic failure event\"\n  component: COMPONENT_ID\n  layer: Layer 2\n}", "basic event"],
  ["AND", "type: AND", "all inputs required"],
  ["OR", "type: OR", "any input causes output"],
  ["NOT", "type: NOT", "single inverted input"],
  ["label", 'label: "$0"', "event description"],
  ["children", "children: [$0]", "input event IDs"],
  ["component", "component: $0", "architecture component ID"],
  ["layer", "layer: Layer $0", "numbered review layer"]
].map(([label, insert, detail]) => ({ label, insert, detail }));
let faultTreeMatches = [];
let faultTreeCompletionIndex = 0;
let faultTreeCompletionRange;
function currentFaultTreeToken(editor = $("#fault-tree-source")) {
  const beforeCursor = editor.value.slice(0, editor.selectionStart);
  const match = beforeCursor.match(/(?:^|\s)([A-Za-z_][A-Za-z_]*)$/);
  if (!match) return null;
  const text = match[1];
  return { text, start: editor.selectionStart - text.length, end: editor.selectionStart };
}
function closeFaultTreeCompletions() {
  const editor = $("#fault-tree-source"); const menu = $("#fault-tree-completions");
  faultTreeMatches = []; faultTreeCompletionRange = null; menu.hidden = true; menu.replaceChildren();
  editor.setAttribute("aria-expanded", "false"); editor.removeAttribute("aria-activedescendant");
}
function renderFaultTreeCompletions() {
  const editor = $("#fault-tree-source"); const menu = $("#fault-tree-completions"); const token = currentFaultTreeToken(editor);
  if (!token?.text) return closeFaultTreeCompletions();
  const query = token.text.toLowerCase();
  faultTreeMatches = faultTreeCompletions.filter(item => item.label.toLowerCase().startsWith(query)).slice(0, 7);
  if (!faultTreeMatches.length) return closeFaultTreeCompletions();
  faultTreeCompletionRange = token; faultTreeCompletionIndex = Math.min(faultTreeCompletionIndex, faultTreeMatches.length - 1);
  menu.innerHTML = faultTreeMatches.map((item, index) => `<button type="button" class="completion-item ${index === faultTreeCompletionIndex ? "active" : ""}" id="fault-tree-completion-${index}" role="option" aria-selected="${index === faultTreeCompletionIndex}" data-fault-tree-completion-index="${index}"><strong>${esc(item.label)}</strong><span>${esc(item.detail)}</span></button>`).join("");
  menu.hidden = false; editor.setAttribute("aria-expanded", "true"); editor.setAttribute("aria-activedescendant", `fault-tree-completion-${faultTreeCompletionIndex}`);
}
function insertFaultTreeCompletion(index = faultTreeCompletionIndex) {
  const editor = $("#fault-tree-source"); const item = faultTreeMatches[index];
  if (!item || !faultTreeCompletionRange) return;
  const lineStart = editor.value.lastIndexOf("\n", faultTreeCompletionRange.start - 1) + 1;
  const indent = editor.value.slice(lineStart, faultTreeCompletionRange.start).match(/^\s*/)?.[0] || "";
  const marker = item.insert.indexOf("$0");
  const inserted = item.insert.replace("$0", "").replace(/\n/g, `\n${indent}`);
  editor.setRangeText(inserted, faultTreeCompletionRange.start, faultTreeCompletionRange.end, "end");
  const cursor = faultTreeCompletionRange.start + (marker === -1 ? inserted.length : marker);
  editor.setSelectionRange(cursor, cursor); editor.focus(); closeFaultTreeCompletions();
  editor.dispatchEvent(new Event("input", { bubbles: true }));
}

// Quantitative safety feature: component and safety-function calculations.
function componentRates(row) {
  const lambdaDangerous = Number(row.lambdaTotal) * Number(row.dangerousFraction);
  const singleResidual = lambdaDangerous * (1 - Number(row.diagnosticCoverage));
  const beta = Number(row.beta);
  const residualDangerous = Number(row.channels) === 2 ? beta * singleResidual + (1 - beta) * singleResidual * singleResidual * 24 : singleResidual;
  return { lambdaDangerous, residualDangerous, pfdavg: residualDangerous * Number(row.proofTestHours) / 2 };
}
function quantitativeTotals() {
  return state.quantitative.components.reduce((total, row) => {
    const rates = componentRates(row);
    total.lambdaTotal += Number(row.lambdaTotal); total.lambdaDangerous += rates.lambdaDangerous; total.residualDangerous += rates.residualDangerous; total.pfdavg += rates.pfdavg;
    return total;
  }, { lambdaTotal: 0, lambdaDangerous: 0, residualDangerous: 0, pfdavg: 0 });
}
function scientific(value) { return Number(value).toExponential(2); }
function quantitativeValue(totals = quantitativeTotals()) { return state.quantitative.mode === "low" ? totals.pfdavg : totals.residualDangerous; }
function quantitativeMeetsTarget(value = quantitativeValue()) {
  const band = silBands[state.quantitative.mode][state.quantitative.targetSil];
  return value < band[1];
}

// FMEDA feature: restricted expression evaluator and aggregate calculations.
function evaluateExpression(expression) {
  const symbols = Object.fromEntries(state.fmeda.constants.map(item => [item.symbol, Number(item.value)]));
  const tokens = expression.match(/[A-Za-z_][A-Za-z0-9_]*|(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?|[()+\-*/]/gi) || [];
  if (tokens.join("").toLowerCase() !== expression.replace(/\s+/g, "").toLowerCase()) throw new Error("Expression contains unsupported characters.");
  let index = 0;
  function parseExpression() {
    let value = parseTerm();
    while (tokens[index] === "+" || tokens[index] === "-") { const operator = tokens[index++]; const right = parseTerm(); value = operator === "+" ? value + right : value - right; }
    return value;
  }
  function parseTerm() {
    let value = parseFactor();
    while (tokens[index] === "*" || tokens[index] === "/") { const operator = tokens[index++]; const right = parseFactor(); if (operator === "/" && right === 0) throw new Error("Division by zero is not allowed."); value = operator === "*" ? value * right : value / right; }
    return value;
  }
  function parseFactor() {
    const token = tokens[index++];
    if (token === "-") return -parseFactor();
    if (token === "(") { const value = parseExpression(); if (tokens[index++] !== ")") throw new Error("Missing closing parenthesis."); return value; }
    if (/^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(token || "")) return Number(token);
    if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(token || "")) { if (!(token in symbols)) throw new Error(`Unknown symbol: ${token}`); return symbols[token]; }
    throw new Error("Expected a number, symbol, or parenthesis.");
  }
  const result = parseExpression();
  if (index !== tokens.length) throw new Error("Expression could not be fully parsed.");
  if (!Number.isFinite(result) || result < 0) throw new Error("Expression must evaluate to a non-negative finite rate.");
  return result;
}
function fmedaTotals() {
  const totals: FmedaTotals = { safe: 0, dangerous_detected: 0, dangerous_undetected: 0, no_effect: 0, total: 0, diagnosticCoverage: 0, safeFailureFraction: 0 };
  state.fmeda.rows.forEach(row => { const rate = evaluateExpression(row.expression); totals[row.classification] += rate; totals.total += rate; });
  totals.diagnosticCoverage = totals.dangerous_detected + totals.dangerous_undetected ? totals.dangerous_detected / (totals.dangerous_detected + totals.dangerous_undetected) : 0;
  totals.safeFailureFraction = totals.total ? (totals.safe + totals.dangerous_detected) / totals.total : 0;
  return totals;
}
function goalBy(id) { return state.safetyGoals.find(goal => goal.id === id); }

// Fault tree analysis feature: DSL parsing, diagram layout, and qualitative cut sets.
const faultTreeGateTypes = new Set(["AND", "OR", "NAND", "NOR", "XOR", "NOT"]);
function configuredFaultTreeLayers() {
  const count = Math.max(1, Math.min(12, Number(state.faultTree.layerCount) || 3));
  return Array.from({ length: count }, (_, index) => `Layer ${index + 1}`);
}
function validateFaultTreeGate(id: string, gate: string, children: string[], warnings: string[]) {
  const count = children.length;
  if (new Set(children.map(child => child.toLowerCase())).size !== count) throw new Error(`Gate "${id}" contains the same input more than once.`);
  if (gate === "NOT" && count !== 1) throw new Error(`NOT gate "${id}" must have exactly one child.`);
  if (gate !== "NOT" && !gate.startsWith("KOFN:") && count === 1) warnings.push(`Gate "${id}" has one child; remove the gate or add the intended independent inputs.`);
  const match = gate.match(/^KOFN:(\d+)\/(\d+)$/i);
  if (!match) return;
  const k = Number(match[1]); const n = Number(match[2]);
  if (!Number.isSafeInteger(k) || !Number.isSafeInteger(n) || k < 1 || n < 2 || k > n) {
    throw new Error(`K-of-N gate "${id}" must satisfy 1 ≤ K ≤ N and N ≥ 2.`);
  }
  if (count !== n) throw new Error(`K-of-N gate "${id}" declares N=${n} but has ${count} children.`);
  if (k === 1) warnings.push(`K-of-N gate "${id}" is 1-of-${n}; use OR unless voting terminology is required.`);
  if (k === n) warnings.push(`K-of-N gate "${id}" is ${n}-of-${n}; use AND unless voting terminology is required.`);
}
function defaultFaultTreeDsl() {
  return `fault_tree "Top event" {
  top: TOP

  gate TOP {
    type: OR
    label: "System-level fault"
    children: [COMPONENT_FAILURE]
    layer: Layer 1
  }

  basic COMPONENT_FAILURE {
    label: "Architecture component failure"
    layer: Layer 1
  }
}`;
}
function tokenizeFaultTreeLine(line) {
  return [...line.matchAll(/"[^"]*"|->|\S+/g)].map(match => match[0]);
}
function cleanFaultTreeText(value) {
  return String(value || "").replace(/^"|"$/g, "");
}
function splitFaultTreeList(value) {
  return String(value || "").replace(/^\[|\]$/g, "").split(",").map(item => item.trim()).filter(Boolean);
}
function parseFaultTreeProperties(body, lineOffset) {
  const properties: Record<string, string> = {};
  body.split(/\r?\n/).forEach((rawLine, index) => {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) return;
    const match = line.match(/^([A-Za-z][A-Za-z0-9_-]*)\s*:\s*(.+)$/);
    if (!match) throw new Error(`Fault tree property expected on line ${lineOffset + index + 1}.`);
    properties[match[1]] = match[2].trim().replace(/,$/, "");
  });
  return properties;
}
function completeFaultTreeModel(top: string, nodes: Map<string, FaultTreeNode>, warnings: string[]): FaultTreeModel {
  if (!top) throw new Error("Fault tree DSL must declare a top event.");
  if (!nodes.has(top)) throw new Error(`Top event "${top}" is not defined.`);
  const topNode = nodes.get(top)!;
  topNode.kind = topNode.kind === "basic" ? "basic" : "top";
  for (const node of nodes.values()) node.children.forEach(child => { if (!nodes.has(child)) throw new Error(`Gate "${node.id}" references missing child "${child}" on line ${node.line}.`); });
  const visiting = new Set<string>(); const visited = new Set<string>();
  function visit(id) {
    if (visiting.has(id)) throw new Error(`Fault tree contains a cycle at "${id}" on line ${nodes.get(id)?.line || "?"}.`);
    if (visited.has(id)) return;
    visiting.add(id); nodes.get(id)!.children.forEach(visit); visiting.delete(id); visited.add(id);
  }
  visit(top);
  for (const node of nodes.values()) if (!visited.has(node.id)) warnings.push(`Node ${node.id} is not connected to the top event.`);
  return { top, nodes, layers: ["All", ...[...new Set([...nodes.values()].map(node => node.layer))]], warnings };
}
function parseStructuredFaultTreeDsl(dsl) {
  const root = dsl.match(/^\s*fault_tree\s+"([^"]+)"\s*\{([\s\S]*)\}\s*$/);
  if (!root) throw new Error('Structured fault tree DSL must start with: fault_tree "Title" {');
  const title = root[1];
  const body = root[2];
  const nodes = new Map<string, FaultTreeNode>();
  const warnings: string[] = [];
  let top = "";
  const blockPattern = /^\s*(gate|basic)\s+([A-Za-z][A-Za-z0-9_.-]*)\s*\{([\s\S]*?)^\s*\}/gim;
  const blockRanges: Array<[number, number]> = [];
  for (const match of body.matchAll(blockPattern)) {
    const kind = match[1].toLowerCase();
    const id = requireIdentifier(match[2], `Fault tree node identifier`);
    if (nodes.has(id)) throw new Error(`Fault tree node "${id}" is defined more than once.`);
    const line = body.slice(0, match.index).split(/\r?\n/).length + 1;
    const props = parseFaultTreeProperties(match[3], line);
    if (kind === "gate") {
      const gate = requireValue(props.type, `Gate type for ${id}`).toUpperCase();
      if (!faultTreeGateTypes.has(gate) && !/^KOFN:\d+\/\d+$/i.test(gate)) throw new Error(`Unsupported fault tree gate "${gate}".`);
      const children = splitFaultTreeList(requireValue(props.children, `Children for gate ${id}`)).map(child => requireIdentifier(child, `Child identifier for gate ${id}`));
      if (!children.length) throw new Error(`Gate "${id}" must have at least one child.`);
      validateFaultTreeGate(id, gate, children, warnings);
      nodes.set(id, { id, kind: "gate", gate, label: cleanFaultTreeText(props.label || id), children, layer: cleanFaultTreeText(props.layer || "Logic"), line });
    } else {
      nodes.set(id, { id, kind: "basic", label: cleanFaultTreeText(props.label || id), children: [], component: props.component ? cleanFaultTreeText(props.component) : "", layer: cleanFaultTreeText(props.layer || "Events"), line });
    }
    blockRanges.push([match.index!, match.index! + match[0].length]);
  }
  const headerBody = blockRanges.reduce((text, [start, end]) => `${text.slice(0, start)}${" ".repeat(end - start)}${text.slice(end)}`, body);
  headerBody.split(/\r?\n/).forEach((rawLine, index) => {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) return;
    const match = line.match(/^top\s*:\s*([A-Za-z][A-Za-z0-9_.-]*)$/i);
    if (!match) throw new Error(`Unexpected fault tree statement on line ${index + 2}. Use top:, gate blocks, or basic blocks.`);
    top = requireIdentifier(match[1], "Fault tree top event");
  });
  if (!top && title) warnings.push(`Fault tree title "${title}" is descriptive; add top: <id> to select the analyzed event.`);
  return completeFaultTreeModel(top, nodes, warnings);
}
function parseLegacyFaultTreeDsl(dsl = state.faultTree.dsl): FaultTreeModel {
  const nodes = new Map<string, FaultTreeNode>();
  const warnings: string[] = [];
  let top = "";
  dsl.split(/\r?\n/).forEach((rawLine, index) => {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) return;
    const tokens = tokenizeFaultTreeLine(line);
    const keyword = tokens.shift()?.toUpperCase();
    if (keyword === "TOP") {
      top = requireIdentifier(tokens[0], `Fault tree top event on line ${index + 1}`);
      const label = cleanFaultTreeText(tokens.slice(1).join(" ")) || top;
      const existing = nodes.get(top);
      nodes.set(top, { id: top, kind: existing?.kind || "top", gate: existing?.gate || "OR", label, children: existing?.children || [], component: existing?.component, layer: existing?.layer || "System", line: index + 1 });
      return;
    }
    if (keyword === "BASIC") {
      const id = requireIdentifier(tokens.shift(), `Basic event identifier on line ${index + 1}`);
      if (nodes.has(id)) throw new Error(`Fault tree node "${id}" is defined more than once.`);
      const labelParts = [];
      const attrs: Record<string, string> = {};
      tokens.forEach(token => token.includes("=") ? attrs[token.split("=")[0]] = token.split("=").slice(1).join("=") : labelParts.push(token));
      nodes.set(id, { id, kind: "basic", label: cleanFaultTreeText(labelParts.join(" ")) || id, children: [], component: attrs.component, layer: attrs.layer || "Events", line: index + 1 });
      return;
    }
    if (keyword === "GATE") {
      const id = requireIdentifier(tokens.shift(), `Gate identifier on line ${index + 1}`);
      const gate = requireValue(tokens.shift(), `Gate type on line ${index + 1}`).toUpperCase();
      if (!faultTreeGateTypes.has(gate) && !/^KOFN:\d+\/\d+$/i.test(gate)) throw new Error(`Unsupported fault tree gate "${gate}".`);
      if (nodes.has(id) && nodes.get(id)!.children.length) throw new Error(`Fault tree node "${id}" is defined more than once.`);
      const arrow = tokens.indexOf("->");
      if (arrow < 0) throw new Error(`Gate "${id}" must declare children with ->.`);
      const label = cleanFaultTreeText(tokens.slice(0, arrow).join(" ")) || id;
      const children = tokens.slice(arrow + 1).map(child => requireIdentifier(child, `Child identifier for gate ${id}`));
      if (!children.length) throw new Error(`Gate "${id}" must have at least one child.`);
      validateFaultTreeGate(id, gate, children, warnings);
      nodes.set(id, { id, kind: id === top ? "top" : "gate", gate, label, children, layer: "Logic", line: index + 1 });
      return;
    }
    throw new Error(`Unknown fault tree DSL keyword "${keyword}" on line ${index + 1}.`);
  });
  return completeFaultTreeModel(top, nodes, warnings);
}
function parseFaultTreeDsl(dsl = state.faultTree.dsl): FaultTreeModel {
  return /^\s*fault_tree\b/i.test(dsl) ? parseStructuredFaultTreeDsl(dsl) : parseLegacyFaultTreeDsl(dsl);
}
const faultTreeBlockPattern = /^\s*(?:gate|basic)\s+[A-Za-z][A-Za-z0-9_.-]*\s*\{[\s\S]*?^\s*\}/gim;
function faultTreeBlocksForLayer(dsl: string, layer: string) {
  return [...String(dsl || "").matchAll(faultTreeBlockPattern)].map(match => match[0]).filter(block => new RegExp(`^\\s*layer\\s*:\\s*${layer.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "im").test(block));
}
function filteredFaultTreeDsl(dsl: string, layer: string) {
  if (layer === "All" || !/^\s*fault_tree\b/i.test(dsl)) return dsl;
  const root = String(dsl).match(/^\s*fault_tree\s+"([^"]+)"\s*\{([\s\S]*)\}\s*$/);
  if (!root) return dsl;
  const top = root[2].match(/^\s*top\s*:\s*[^\r\n]+$/im)?.[0]?.trim() || "top: TOP";
  const blocks = faultTreeBlocksForLayer(dsl, layer);
  return `fault_tree "${root[1]}" {\n  # Filtered editor view: ${layer}. Changes merge into the full tree.\n  ${top}\n\n${blocks.map(block => block.trim()).join("\n\n")}\n}`;
}
function mergeFaultTreeLayerDraft(canonical: string, draft: string, layer: string) {
  if (layer === "All" || !/^\s*fault_tree\b/i.test(canonical)) return draft;
  const root = String(canonical).match(/^(\s*fault_tree\s+"[^"]+"\s*\{)([\s\S]*)(\}\s*)$/);
  if (!root) return canonical;
  const ranges = [...root[2].matchAll(faultTreeBlockPattern)].filter(match => new RegExp(`^\\s*layer\\s*:\\s*${layer.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "im").test(match[0])).map(match => [match.index!, match.index! + match[0].length] as [number, number]);
  let body = root[2];
  ranges.reverse().forEach(([start, end]) => { body = `${body.slice(0, start)}${body.slice(end)}`; });
  const replacement = faultTreeBlocksForLayer(draft, layer).map(block => block.trim()).join("\n\n");
  const separator = body.trimEnd() ? "\n\n" : "\n";
  return `${root[1]}${body.trimEnd()}${replacement ? `${separator}${replacement}\n` : "\n"}${root[3]}`;
}
function commitFaultTreeEditorDraft(value = ($("#fault-tree-source") as HTMLTextAreaElement).value) {
  state.faultTree.dsl = mergeFaultTreeLayerDraft(state.faultTree.dsl, value, faultTreeEditorLayer);
}
function combineCutSets(left: string[][], right: string[][]) {
  const combined: string[][] = [];
  left.forEach(a => right.forEach(b => combined.push([...new Set([...a, ...b])].sort())));
  return minimizeCutSets(combined);
}
function minimizeCutSets(sets: string[][]) {
  const unique = [...new Map(sets.map(set => [set.join("|"), set])).values()];
  return unique.filter(set => !unique.some(other => other !== set && other.every(item => set.includes(item))));
}
function combinations<T>(items: T[], count: number): T[][] {
  if (count <= 0) return [[]];
  if (items.length < count) return [];
  if (items.length === count) return [items];
  const [first, ...rest] = items;
  return combinations(rest, count - 1).map(combo => [first, ...combo]).concat(combinations(rest, count));
}
function faultTreeCutSets(model: FaultTreeModel, id = model.top): { sets: string[][]; nonCoherent: boolean } {
  const node = model.nodes.get(id)!;
  if (node.kind === "basic") return { sets: [[node.id]], nonCoherent: false };
  const analyses = node.children.map(child => faultTreeCutSets(model, child));
  const childSets: string[][] = analyses.flatMap(analysis => analysis.sets);
  let sets: string[][] = childSets;
  let nonCoherent = analyses.some(analysis => analysis.nonCoherent);
  if (node.gate === "AND") sets = analyses.reduce((memo, analysis) => combineCutSets(memo, analysis.sets), [[]]);
  else if (node.gate === "OR") sets = childSets;
  else if (node.gate?.startsWith("KOFN:")) {
    const [, kText] = node.gate.match(/^KOFN:(\d+)\/\d+$/i) || [];
    sets = combinations(analyses, Number(kText)).flatMap(group => group.reduce((memo, analysis) => combineCutSets(memo, analysis.sets), [[]]));
  } else {
    sets = [];
    nonCoherent = true;
  }
  return { sets: minimizeCutSets(sets), nonCoherent };
}
function activeArchitectureDiagram() {
  state.architecture ??= architectureWorkspaceFromPlantUml(state.plantuml || "@startuml\n@enduml");
  normalizeArchitectureWorkspace(state.architecture);
  return normalizeDiagram(state.architecture.diagrams.find(diagram => diagram.id === state.architecture.activeDiagramId) || state.architecture.diagrams[0]);
}
function primaryArchitectureDiagram() {
  normalizeArchitectureWorkspace(state.architecture);
  return state.architecture.diagrams.find(diagram => diagram.id === state.architecture.primaryDiagramId) || state.architecture.diagrams[0];
}
function setActiveArchitectureDiagram(diagram) {
  normalizeLegacyInterfaceConnectors(diagram);
  const index = state.architecture.diagrams.findIndex(item => item.id === diagram.id);
  if (index >= 0) state.architecture.diagrams[index] = diagram; else state.architecture.diagrams.push(diagram);
  state.architecture.activeDiagramId = diagram.id;
}
function invalidateSimulationPlayback(message = "") {
  simulationRunning = false;
  if (simulationTimer) clearTimeout(simulationTimer);
  simulationTimer = null;
  simulationModel = null;
  simulationState = null;
  simulationDiagnostics = [];
  simulationPlayback = { ...simulationPlayback, mode: "idle", diagramId: "", traversedRelationshipId: "", completedRelationshipIds: [], eligibleBranchIds: [], selectedBranchId: "", changedData: [], message };
}
function invalidateArchitectureVerification() { architectureVerification = null; }
function syncArchitectureContext(diagram = activeArchitectureDiagram(), { updateSource = true } = {}) {
  if (diagram.id === state.architecture.primaryDiagramId) state.components = architectureComponentsFromDiagram(diagram);
  state.plantuml = plantUmlFromArchitectureDiagram(diagram);
  if (updateSource) diagram.source = serializeArchitectureDsl(diagram, { includeMetadata: false });
}
function setArchitectureSaveStatus(status: "saving" | "saved" | "error" = "saved") {
  const element = $("#architecture-save-status");
  if (!element) return;
  clearTimeout(architectureSavedTimer);
  element.className = `autosave-status ${status === "saved" ? "" : status}`;
  element.textContent = status === "saving" ? "Saving…" : status === "error" ? "Save failed" : "Saved";
  if (status === "saving") architectureSavedTimer = setTimeout(() => setArchitectureSaveStatus("saved"), 350);
}
function switchArchitectureDiagram(id: string) {
  const diagram = state.architecture.diagrams.find(item => item.id === id);
  if (!diagram || diagram.id === state.architecture.activeDiagramId) return;
  const editor = $<HTMLTextAreaElement>("#plantuml-source");
  if (document.activeElement === editor) editor.blur();
  clearTimeout(architectureSourceTimer);
  state.architecture.activeDiagramId = diagram.id;
  architectureSelectedId = ""; architectureSelectedConstraintId = ""; architectureHistory = []; architectureFuture = [];
  invalidateSimulationPlayback(); invalidateArchitectureVerification();
  persistState(); setArchitectureSaveStatus("saved"); renderArchitecture();
}
function renderDiagramLibrary() {
  normalizeArchitectureWorkspace(state.architecture);
  $("#architecture-diagram-tabs").innerHTML = state.architecture.diagrams.map(diagram => `<button class="diagram-tab" type="button" role="tab" aria-selected="${diagram.id === state.architecture.activeDiagramId}" data-open-diagram="${esc(diagram.id)}" title="${esc(diagram.type)} diagram · ${esc(diagram.name)}">${esc(diagram.name)}</button>`).join("");
}
function renderDiagramManager() {
  const query = String($<HTMLInputElement>("#architecture-diagram-search")?.value || "").trim().toLowerCase();
  const diagrams = state.architecture.diagrams.filter(diagram => !query || `${diagram.name} ${diagram.type}`.toLowerCase().includes(query));
  $("#architecture-diagram-list").innerHTML = diagrams.length ? diagrams.map(diagram => {
    const index = state.architecture.diagrams.indexOf(diagram);
    return `<article class="diagram-management-row ${diagram.id === state.architecture.activeDiagramId ? "active" : ""}"><div><strong>${esc(diagram.name)}${diagram.id === state.architecture.primaryDiagramId ? '<span class="primary-diagram-badge">Primary</span>' : ""}</strong><small>${esc(diagram.type)} · ${diagram.elements.length} elements · revision ${diagram.revision || 1}</small></div><div class="toolbar-actions"><button type="button" class="button secondary small" data-open-diagram="${esc(diagram.id)}">Open</button><button type="button" class="button secondary small" data-rename-diagram="${esc(diagram.id)}">Rename</button><button type="button" class="button secondary small" data-duplicate-diagram="${esc(diagram.id)}">Duplicate</button><button type="button" class="button secondary small" data-primary-diagram="${esc(diagram.id)}" ${diagram.id === state.architecture.primaryDiagramId ? "disabled" : ""}>Make primary</button><button type="button" class="mini-btn" title="Move up" data-move-diagram="${esc(diagram.id)}" data-direction="-1" ${index === 0 ? "disabled" : ""}>↑</button><button type="button" class="mini-btn" title="Move down" data-move-diagram="${esc(diagram.id)}" data-direction="1" ${index === state.architecture.diagrams.length - 1 ? "disabled" : ""}>↓</button><button type="button" class="button danger small" data-delete-diagram="${esc(diagram.id)}" ${state.architecture.diagrams.length === 1 ? "disabled" : ""}>Delete</button></div></article>`;
  }).join("") : '<p class="empty-state">No diagrams match this search.</p>';
}
function saveArchitectureWorkspace() {
  try { setArchitectureSaveStatus("saving"); persistState(); }
  catch (error) { setArchitectureSaveStatus("error"); throw error; }
}
function applyArchitectureSource(source = ($("#plantuml-source") as HTMLTextAreaElement).value, { remember = true } = {}) {
  const status = $("#render-status");
  try {
    const current = activeArchitectureDiagram();
    const priorByAlias = new Map<string, any>(current.elements.map(element => [String(element.taggedValues?.alias || "").toLowerCase(), element]));
    let parsed = parseArchitectureDsl(source, current);
    const hasNewEntities = parsed.elements.some(element => !priorByAlias.has(String(element.taggedValues?.alias || "").toLowerCase()));
    if (hasNewEntities) {
      const hasNestedElements = parsed.elements.some(element => element.parentId && parsed.elements.some(parent => parent.id === element.parentId));
      const direction = parsed.view?.style?.renderProfile?.direction || "";
      const directedMode = ["LR", "RL"].includes(direction) ? "left-right" : ["TB", "BT"].includes(direction) ? "layered" : current.view?.style?.layoutMode || "left-right";
      // The PlantUML parser already performs a bottom-up, region-aware nested
      // layout. A generic second pass flattens concurrent regions and inflates
      // pseudostates to ordinary node dimensions.
      const laidOut = hasNestedElements && parsed.type === "state" ? parsed : applyAutoLayout(parsed, hasNestedElements ? "plantuml-nested" : directedMode);
      laidOut.elements.forEach(element => {
        const prior = priorByAlias.get(String(element.taggedValues?.alias || "").toLowerCase());
        if (prior?.view) element.view = structuredClone(prior.view);
      });
      laidOut.relationships.forEach(relationship => {
        const prior = parsed.relationships.find(item => item.id === relationship.id);
        if (prior?.route) relationship.route = structuredClone(prior.route);
      });
      parsed = laidOut;
    }
    if (remember) rememberArchitecture();
    parsed.source = source;
    delete (parsed as any).sourceDraft;
    setActiveArchitectureDiagram(parsed);
    invalidateSimulationPlayback("Model changed. Run simulation to start again.");
    invalidateArchitectureVerification();
    if (architectureSelectedId && !parsed.elements.some(element => element.id === architectureSelectedId) && !parsed.relationships.some(rel => `edge:${rel.id}` === architectureSelectedId)) architectureSelectedId = "";
    syncArchitectureContext(parsed, { updateSource: false });
    persistState();
    status.className = "render-status success";
    status.textContent = `${parsed.elements.length} entities · ${parsed.relationships.length} connectors`;
    renderArchitecture();
    renderMetrics();
    renderFaultTreeBuilder();
    return true;
  } catch (error) {
    activeArchitectureDiagram().sourceDraft = source;
    persistState();
    status.className = "render-status error";
    status.textContent = error.message || "Invalid UML source";
    return false;
  }
}
function rememberArchitecture() {
  architectureHistory.push(structuredClone(activeArchitectureDiagram()));
  architectureFuture = [];
  if (architectureHistory.length > 40) architectureHistory.shift();
}
function mutateArchitecture(mutator, { updateSource = true } = {}) {
  rememberArchitecture();
  const diagram = structuredClone(activeArchitectureDiagram());
  mutator(diagram);
  invalidateSimulationPlayback("Model changed. Run simulation to start again.");
  diagram.revision = (diagram.revision || 0) + 1;
  invalidateArchitectureVerification();
  setActiveArchitectureDiagram(diagram);
  syncArchitectureContext(diagram, { updateSource });
  saveArchitectureWorkspace();
  renderArchitecture();
  renderMetrics();
  renderFaultTreeBuilder();
}
function transitionGuard(relationship) {
  const line = (relationship?.taggedValues?.behavior || []).find(value => /^guard\s+/i.test(String(value)));
  return line ? String(line).replace(/^guard\s+/i, "").trim().replace(/^"|"$/g, "") : "";
}
function setTransitionGuard(relationship, guard: string) {
  relationship.taggedValues ||= {};
  const behavior = [...(relationship.taggedValues.behavior || [])].filter(value => !/^guard\s+/i.test(String(value)));
  const normalized = guard.trim();
  if (normalized) behavior.unshift(`guard "${normalized.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`);
  relationship.taggedValues.behavior = behavior;
  const label = String(relationship.label || "");
  if (/\[[^\]]+\]\s*(?:\/.*)?$/.test(label)) relationship.label = normalized
    ? label.replace(/\[[^\]]+\](\s*(?:\/.*)?)$/, `[${normalized}]$1`)
    : label.replace(/\s*\[[^\]]+\](\s*(?:\/.*)?)$/, "$1").trim();
}
function updateArchitectureInspectorDraft(target: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement) {
  const diagram = activeArchitectureDiagram();
  const selected = diagram.elements.find(element => element.id === architectureSelectedId);
  const rel = diagram.relationships.find(item => `edge:${item.id}` === architectureSelectedId);
  const numericValue = target instanceof HTMLInputElement ? target.valueAsNumber : Number.NaN;
  const geometryField = ["architecture-element-x", "architecture-element-y", "architecture-element-width", "architecture-element-height"].includes(target.id);
  const selectedElements = diagram.elements.filter(element => selectedArchitectureElementIds(diagram).includes(element.id) && !diagram.layers.find(layer => layer.id === element.layerId)?.locked);
  const selectedRelationships = diagram.relationships.filter(rel => selectedArchitectureRelationshipIds(diagram).includes(rel.id) && !diagram.layers.find(layer => layer.id === rel.layerId)?.locked);
  if (target.id === "architecture-batch-fill") selectedElements.forEach(element => element.view.style.fill = target.value);
  if (target.id === "architecture-batch-stroke") selectedElements.forEach(element => element.view.style.stroke = target.value);
  if (target.id === "architecture-batch-text") selectedElements.forEach(element => element.view.style.text = target.value);
  if (target.id === "architecture-batch-edge-color") selectedRelationships.forEach(rel => rel.style.color = target.value);
  if (target.id === "architecture-batch-edge-path" && target.value) selectedRelationships.forEach(rel => rel.route.path = target.value);
  if (selected && target.id === "architecture-element-name") selected.name = target.value;
  if (selected && target.id === "architecture-element-kind") selected.kind = target.value;
  if (selected && target.id === "architecture-element-alias") {
    selected.taggedValues ||= {};
    const nextAlias = architectureAlias(target.value);
    selected.taggedValues.alias = nextAlias;
  }
  if (selected && target.id === "architecture-element-parent") {
    const requestedParent = diagram.elements.find(element => element.id === target.value);
    if (architectureElementTreeHasLockedLayer(selected.id, diagram) || architectureElementHasLockedAncestor(selected, diagram) || requestedParent && architectureElementOrAncestorUnavailable(requestedParent, diagram)) {
      target.value = selected.parentId || "";
      announceArchitectureKeyboardStatus("Locked or hidden shape trees cannot be reparented.");
      return false;
    }
    setDiagramElementParent(diagram, selected.id, target.value);
    const parent = diagram.elements.find(element => element.id === selected.parentId);
    if (parent) placeArchitectureElementInsideParent(selected, parent, diagram);
    refreshArchitectureContainment(diagram);
  }
  if (selected && geometryField && (architectureElementTreeHasLockedLayer(selected.id, diagram) || architectureElementHasLockedAncestor(selected, diagram))) {
    announceArchitectureKeyboardStatus("The selected shape tree includes a locked layer and cannot be repositioned or resized.");
    return false;
  }
  if (selected && target.id === "architecture-element-x" && Number.isFinite(numericValue)) moveArchitectureElementTree(selected, numericValue - selected.view.x, 0, diagram);
  if (selected && target.id === "architecture-element-y" && Number.isFinite(numericValue)) moveArchitectureElementTree(selected, 0, numericValue - selected.view.y, diagram);
  if (selected && target.id === "architecture-element-lock-aspect") selected.view.lockAspectRatio = (target as HTMLInputElement).checked;
  if (selected && target.id === "architecture-element-width" && numericValue >= 20) {
    const ratio = Math.max(.001, Number(selected.view.width || 1) / Math.max(1, Number(selected.view.height || 1)));
    selected.view.width = numericValue;
    if (selected.view.lockAspectRatio) selected.view.height = Math.max(20, Math.round(numericValue / ratio * 10) / 10);
  }
  if (selected && target.id === "architecture-element-height" && numericValue >= 20) {
    const ratio = Math.max(.001, Number(selected.view.width || 1) / Math.max(1, Number(selected.view.height || 1)));
    selected.view.height = numericValue;
    if (selected.view.lockAspectRatio) selected.view.width = Math.max(20, Math.round(numericValue * ratio * 10) / 10);
  }
  if (selected && geometryField) {
    keepArchitectureParentAroundChildren(selected, diagram);
    const parent = diagram.elements.find(element => element.id === selected.parentId);
    if (parent) placeArchitectureElementInsideParent(selected, parent, diagram);
  }
  if (selected && target.id === "architecture-element-fill") selected.view.style.fill = target.value;
  if (selected && target.id === "architecture-element-stroke") selected.view.style.stroke = target.value;
  if (selected && target.id === "architecture-element-text") selected.view.style.text = target.value;
  if (selected && target.id === "architecture-element-opacity" && numericValue >= 0.1 && numericValue <= 1) selected.view.style.opacity = numericValue;
  if (selected && target.id === "architecture-element-stroke-width" && numericValue >= 1 && numericValue <= 8) selected.view.style.strokeWidth = numericValue;
  if (selected && target.id === "architecture-element-corner-radius" && numericValue >= 0) selected.view.style.cornerRadius = numericValue;
  if (selected && target.id === "architecture-element-font-family") selected.view.style.fontFamily = target.value;
  if (selected && target.id === "architecture-element-font-size" && numericValue >= 8 && numericValue <= 96) selected.view.style.fontSize = numericValue;
  if (selected && target.id === "architecture-element-text-align") selected.view.style.textAlign = target.value;
  if (selected && target.id === "architecture-element-docs") { selected.properties ||= {}; selected.properties.documentation = target.value; selected.properties.body = target.value; }
  const selectedConstraint = selected?.properties?.constraints?.find(item => item.id === architectureSelectedConstraintId);
  if (selectedConstraint && target.id === "architecture-constraint-name") selectedConstraint.name = target.value;
  if (selectedConstraint && target.id === "architecture-constraint-assertion") selectedConstraint.assertion = target.value;
  if (selectedConstraint && target.id === "architecture-constraint-severity") selectedConstraint.severity = target.value;
  if (selectedConstraint && target.id === "architecture-constraint-message") selectedConstraint.message = target.value;
  if (rel && target.id === "architecture-edge-label") rel.label = target.value;
  if (rel && target.id === "architecture-transition-guard") setTransitionGuard(rel, target.value);
  if (rel && target.id === "architecture-edge-kind") {
    rel.kind = target.value;
    rel.style = { ...(rel.style || {}), ...relationshipStylePreset(target.value) };
  }
  if (rel && target.id === "architecture-edge-source") { rel.source = target.value; rel.route.sourceSide = ""; rel.route.sourceAnchor = { side: "", offset: .5, fixed: false }; }
  if (rel && target.id === "architecture-edge-target") { rel.target = target.value; rel.route.targetSide = ""; rel.route.targetAnchor = { side: "", offset: .5, fixed: false }; }
  if (rel && target.id === "architecture-edge-path") rel.route.path = target.value;
  if (rel && target.id === "architecture-edge-line") rel.style.line = target.value;
  if (rel && target.id === "architecture-edge-jump") rel.style.jump = target.value;
  if (rel && target.id === "architecture-edge-color") rel.style.color = target.value;
  if (rel && target.id === "architecture-edge-width" && numericValue >= 1 && numericValue <= 8) rel.style.width = numericValue;
  if (rel && target.id === "architecture-edge-start-marker") rel.style.startMarker = target.value;
  if (rel && target.id === "architecture-edge-end-marker") rel.style.endMarker = target.value;
  if (!selected && !rel && !target.id.startsWith("architecture-batch-")) return false;
  diagram.revision = (diagram.revision || 0) + 1;
  if (target.id === "architecture-transition-guard") invalidateSimulationPlayback("Transition guard changed. Run simulation to reevaluate the DSL.");
  invalidateArchitectureVerification();
  syncArchitectureContext(diagram, { updateSource: !geometryField });
  persistState();
  return true;
}
function upgradeArchitectureRichTextField(id: string, kind: string, richText, fallback = "", multiline = false, richId = "", richIndex = -1) {
  const original = $<HTMLElement>(`#${id}`); if (!original) return;
  const editor = document.createElement("div"); editor.id = id; editor.className = `diagram-rich-field ${multiline ? "multiline" : ""}`; editor.contentEditable = "true"; editor.dataset.richField = kind; editor.dataset.richOriginal = richText?.html || esc(fallback); if (richId) editor.dataset.richId = richId; if (richIndex >= 0) editor.dataset.richIndex = String(richIndex); editor.setAttribute("role", "textbox"); editor.setAttribute("aria-multiline", String(multiline)); editor.innerHTML = editor.dataset.richOriginal; original.replaceWith(editor);
}
function attachArchitectureRichToolbar(id: string) {
  const editor = $<HTMLElement>(`#${id}`); const label = editor?.closest("label"); if (!editor || !label) return;
  label.insertAdjacentHTML("afterbegin", `<div class="inspector-rich-toolbar" data-rich-for="${id}" aria-label="${esc(label.querySelector("span")?.textContent || "Text")} formatting"><div class="rich-preset-row"><label><span>Font</span><select data-rich-style="font-family" title="Font family"><option value="Inter">Inter</option><option value="Arial">Arial</option><option value="Georgia">Georgia</option><option value="monospace">Monospace</option></select></label><label><span>Size</span><select data-rich-style="font-size" title="Text size preset"><option value="10pt">Small · 10pt</option><option value="12pt" selected>Medium · 12pt</option><option value="18pt">Large · 18pt</option><option value="24pt">Extra Large · 24pt</option></select></label><label class="rich-size-exact"><span>Exact</span><input data-rich-size-exact type="number" min="6" max="96" step="1" value="12" title="Exact font size in points" /><small>pt</small></label></div><div class="rich-command-row"><button type="button" data-rich-command="bold" title="Bold"><strong>B</strong></button><button type="button" data-rich-command="italic" title="Italic"><em>I</em></button><button type="button" data-rich-command="underline" title="Underline"><u>U</u></button><button type="button" data-rich-command="strikeThrough" title="Strike-through"><s>S</s></button><input data-rich-style="color" type="color" value="#172033" title="Text colour" /><button type="button" data-rich-command="justifyLeft" title="Align left">≡</button><button type="button" data-rich-command="justifyCenter" title="Align center">≣</button><button type="button" data-rich-command="justifyRight" title="Align right">≡</button><button type="button" data-rich-command="insertUnorderedList" title="Bulleted list">•</button><button type="button" data-rich-command="insertOrderedList" title="Numbered list">1.</button><button type="button" data-rich-command="createLink" title="Add link">🔗</button><button type="button" data-rich-command="removeFormat" title="Clear formatting">Tx</button></div></div>`);
  const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT); const text = walker.nextNode(); const range = document.createRange();
  if (text) { range.selectNodeContents(text); range.collapse(true); } else range.selectNodeContents(editor);
  syncArchitectureRichToolbar(editor, range);
}
function updateArchitectureRichTextField(editor: HTMLElement) {
  const richText = sanitizeDiagramRichText(editor.innerHTML); const diagram = activeArchitectureDiagram();
  const selected = diagram.elements.find(element => element.id === architectureSelectedId); const rel = diagram.relationships.find(item => `edge:${item.id}` === architectureSelectedId);
  if (editor.dataset.richField === "element-title" && selected) { selected.richText = richText; selected.name = richText.plainText.replace(/\s*\n\s*/g, " ") || "Text"; if (selected.kind === "text") selected.properties.body = selected.name; }
  if (editor.dataset.richField === "element-stereotype" && selected) { selected.stereotypeRichText = richText; selected.stereotype = richText.plainText.replace(/\s*\n\s*/g, " "); }
  if (editor.dataset.richField === "element-documentation" && selected) { selected.documentationRichText = richText; selected.properties ||= {}; selected.properties.documentation = richText.plainText; selected.properties.body = richText.plainText; }
  if (editor.dataset.richField === "connector-label" && rel) { rel.richText = richText; rel.label = richText.plainText; }
  const constraint = selected?.properties?.constraints?.find(item => item.id === architectureSelectedConstraintId);
  if (editor.dataset.richField === "constraint-name" && constraint) { constraint.nameRichText = richText; constraint.name = richText.plainText; }
  if (editor.dataset.richField === "constraint-message" && constraint) { constraint.messageRichText = richText; constraint.message = richText.plainText; }
  if (editor.dataset.richField === "diagram-name") { diagram.nameRichText = richText; diagram.name = richText.plainText || "Untitled diagram"; }
  const group = (diagram.groups || []).find(item => item.id === editor.dataset.richId);
  if (editor.dataset.richField === "group-name" && group) { group.nameRichText = richText; group.name = richText.plainText || "Group"; }
  const layer = diagram.layers.find(item => item.id === editor.dataset.richId);
  if (editor.dataset.richField === "layer-name" && layer) { layer.nameRichText = richText; layer.name = richText.plainText || "Layer"; }
  const collection = editor.dataset.richField === "attribute" ? "attributes" : editor.dataset.richField === "operation" ? "operations" : "";
  if (selected && collection) { const index = Number(editor.dataset.richIndex); selected.properties[`${collection}RichText`] ||= []; selected.properties[`${collection}RichText`][index] = richText; selected.properties[collection][index] = richText.plainText; }
  diagram.revision = (diagram.revision || 0) + 1; invalidateArchitectureVerification(); syncArchitectureContext(diagram); persistState(); renderArchitectureCanvas();
}
function scheduleArchitectureInspectorRefresh(delay = 260) {
  clearTimeout(architectureInspectorRenderTimer);
  architectureInspectorRenderTimer = setTimeout(() => {
    architectureInspectorEditing = false;
    renderArchitecture();
    renderMetrics();
    renderFaultTreeBuilder();
  }, delay);
}
function isDynamicSimulationDiagram(diagram = activeArchitectureDiagram()) {
  return ["state", "state-machine", "statemachine", "activity", "sequence"].includes(String(diagram.type || "").toLowerCase());
}
function addSimulationToken(edge: SVGGElement, className: string, label = "") {
  const path = edge.querySelector<SVGPathElement>(".edge-path");
  const svg = edge.ownerSVGElement;
  if (!path || !svg) return;
  const namespace = "http://www.w3.org/2000/svg";
  const token = document.createElementNS(namespace, "circle");
  token.setAttribute("class", className);
  token.setAttribute("r", className.includes("data") ? "7" : "9");
  const motion = document.createElementNS(namespace, "animateMotion");
  motion.setAttribute("path", path.getAttribute("d") || "");
  motion.setAttribute("dur", `${Math.max(0.16, 0.65 / simulationPlayback.speed)}s`);
  motion.setAttribute("fill", "freeze");
  token.append(motion);
  edge.append(token);
  if (label) {
    const text = document.createElementNS(namespace, "text");
    text.setAttribute("class", "simulation-data-label");
    text.setAttribute("x", "12"); text.setAttribute("y", "-12");
    text.textContent = label.length > 34 ? `${label.slice(0, 31)}…` : label;
    const labelMotion = document.createElementNS(namespace, "animateMotion");
    labelMotion.setAttribute("path", path.getAttribute("d") || "");
    labelMotion.setAttribute("dur", `${Math.max(0.16, 0.65 / simulationPlayback.speed)}s`);
    labelMotion.setAttribute("fill", "freeze");
    text.append(labelMotion);
    edge.append(text);
  }
}
function applySimulationOverlay(stage: HTMLElement) {
  if (!simulationState || simulationPlayback.diagramId !== activeArchitectureDiagram().id) return;
  const select = (kind: "node" | "edge", id: string) => stage.querySelector<SVGGElement>(`.uml-${kind}[data-id="${CSS.escape(id)}"]`);
  simulationState.active.forEach(id => {
    const node = select("node", id);
    node?.classList.add("simulation-active");
    if (simulationModel?.finalStateIds.includes(id)) node?.classList.add("simulation-final");
  });
  simulationPlayback.completedRelationshipIds.forEach(id => select("edge", id)?.classList.add("simulation-completed"));
  simulationPlayback.eligibleBranchIds.forEach(id => select("edge", id)?.classList.add("simulation-eligible"));
  if (simulationPlayback.selectedBranchId) select("edge", simulationPlayback.selectedBranchId)?.classList.add("simulation-branch-selected");
  const traversing = select("edge", simulationPlayback.traversedRelationshipId);
  if (traversing) {
    traversing.classList.add("simulation-traversing");
    addSimulationToken(traversing, "simulation-control-token");
    if (simulationPlayback.changedData.length) addSimulationToken(traversing, "simulation-data-token", simulationPlayback.changedData.join(" · "));
  }
}
function selectSimulationCanvasBranch({ relationshipId = "", elementId = "" } = {}) {
  if (simulationPlayback.mode !== "awaiting-choice" || !simulationModel) return false;
  const diagram = activeArchitectureDiagram();
  let branchId = relationshipId && simulationPlayback.eligibleBranchIds.includes(relationshipId) ? relationshipId : "";
  if (!branchId && elementId) {
    const candidates = simulationPlayback.eligibleBranchIds.filter(id => diagram.relationships.find(relationship => relationship.id === id)?.target === elementId);
    if (candidates.length === 1) branchId = candidates[0];
  }
  if (!branchId) return false;
  return selectHighlightedSimulationTransition(branchId);
}
function selectHighlightedSimulationTransition(branchId: string) {
  if (!simulationModel || !simulationPlayback.eligibleBranchIds.includes(branchId)) return false;
  simulationRunning = false;
  if (simulationTimer) clearTimeout(simulationTimer);
  simulationTimer = null;
  simulationPlayback.selectedBranchId = branchId;
  simulationPlayback.message = "Transition selected. Press Run or Step to execute it.";
  renderArchitecture(); renderDetachedArchitecture();
  return true;
}
function renderArchitectureCanvas() {
  const diagram = activeArchitectureDiagram();
  const stage = $("#architecture-stage") as HTMLElement;
  const selectedIds = selectedArchitectureElementIds(diagram);
  stage.style.transform = `scale(${architectureZoom})`;
  stage.innerHTML = renderSvg(diagram, {
    selectedId: architectureSelectedId.startsWith("edge:") ? "" : architectureSelectedId,
    selectedIds,
    selectedRelationshipIds: selectedArchitectureRelationshipIds(diagram),
    viewport: architectureDrag?.viewport || architectureResize?.viewport || architectureConnection?.viewport,
    connectionPreview: architectureConnection ? {
      fixedElementId: architectureConnection.fixedElementId,
      fixedSide: architectureConnection.fixedSide,
      point: architectureConnection.point,
      targetId: architectureConnection.targetId,
      targetSide: architectureConnection.targetSide
    } : null
  });
  const svg = stage.querySelector("svg") as SVGSVGElement;
  const canvas = $("#architecture-canvas") as HTMLElement;
  if (svg) {
    const width = Number(svg.getAttribute("width")) || svg.viewBox.baseVal.width;
    const height = Number(svg.getAttribute("height")) || svg.viewBox.baseVal.height;
    stage.style.width = `${width}px`; stage.style.height = `${height}px`; stage.style.minWidth = "0"; stage.style.minHeight = "0";
    stage.style.marginLeft = `${Math.max(0, (canvas.clientWidth - width * architectureZoom) / 2)}px`;
    stage.style.marginTop = `${Math.max(0, (canvas.clientHeight - height * architectureZoom) / 2)}px`;
  }
  syncArchitectureKeyboardHandles(stage);
  applySimulationOverlay(stage);
}
function applyArchitecturePaneSizes() {
  const grid = $("#architecture-view .architecture-native-grid") as HTMLElement;
  grid?.style.setProperty("--palette-width", `${architecturePaneSizes.palette}px`);
  grid?.style.setProperty("--inspector-width", `${architecturePaneSizes.inspector}px`);
}
function fitArchitectureToCanvas() {
  const canvas = $("#architecture-canvas") as HTMLElement;
  const svg = $("#architecture-stage svg") as SVGSVGElement;
  if (!canvas || !svg) return;
  const width = Number(svg.getAttribute("width")) || svg.viewBox.baseVal.width;
  const height = Number(svg.getAttribute("height")) || svg.viewBox.baseVal.height;
  if (!width || !height) return;
  const viewport = canvas.getBoundingClientRect();
  const availableWidth = Math.max(1, viewport.width - 32); const availableHeight = Math.max(1, viewport.height - 32);
  architectureZoom = Math.max(0.1, Math.min(2.5, Math.min(availableWidth / width, availableHeight / height)));
  renderArchitectureCanvas();
  $("#architecture-zoom-value").textContent = `${Math.round(architectureZoom * 100)}%`;
  requestAnimationFrame(() => { canvas.scrollLeft = Math.max(0, (canvas.scrollWidth - canvas.clientWidth) / 2); canvas.scrollTop = Math.max(0, (canvas.scrollHeight - canvas.clientHeight) / 2); });
}
function renderDetachedArchitecture() {
  const dialog = $("#architecture-detached-dialog") as HTMLDialogElement;
  if (!dialog.open) return;
  const diagram = activeArchitectureDiagram();
  $("#architecture-detached-title").textContent = diagram.name || "Diagram";
  const stage = $("#architecture-detached-stage") as HTMLElement;
  stage.innerHTML = renderSvg(diagram, { selectedId: architectureSelectedId.startsWith("edge:") ? "" : architectureSelectedId, selectedIds: selectedArchitectureElementIds(diagram), selectedRelationshipIds: selectedArchitectureRelationshipIds(diagram) });
  applySimulationOverlay(stage);
  const svg = stage.querySelector("svg") as SVGSVGElement;
  if (svg) {
    svg.style.transform = `scale(${detachedArchitectureZoom})`;
    stage.style.width = `${(Number(svg.getAttribute("width")) || 960) * detachedArchitectureZoom}px`;
    stage.style.height = `${(Number(svg.getAttribute("height")) || 640) * detachedArchitectureZoom}px`;
  }
  $("#architecture-detached-zoom-value").textContent = `${Math.round(detachedArchitectureZoom * 100)}%`;
  $("#architecture-detached-grid").setAttribute("aria-pressed", String(diagram.view.style.grid !== false));
  $("#architecture-detached-snap").setAttribute("aria-pressed", String(diagram.view.style.snapToGrid !== false || diagram.view.style.snapToShapes !== false));
  const layout = $<HTMLSelectElement>("#architecture-detached-layout"); if (layout && diagram.view?.style?.layoutMode) layout.value = diagram.view.style.layoutMode;
}
function fitDetachedArchitecture() {
  const canvas = $("#architecture-detached-canvas") as HTMLElement;
  const svg = $("#architecture-detached-stage svg") as SVGSVGElement;
  if (!canvas || !svg) return;
  const width = Number(svg.getAttribute("width")) || svg.viewBox.baseVal.width;
  const height = Number(svg.getAttribute("height")) || svg.viewBox.baseVal.height;
  detachedArchitectureZoom = Math.max(0.1, Math.min(3, Math.floor(Math.min((canvas.clientWidth - 32) / width, (canvas.clientHeight - 32) / height) * 100) / 100));
  renderDetachedArchitecture();
  canvas.scrollLeft = 0; canvas.scrollTop = 0;
}
function openDetachedArchitecture() {
  const dialog = $("#architecture-detached-dialog") as HTMLDialogElement;
  if (!dialog.open) dialog.showModal();
  detachedArchitectureZoom = 1;
  renderDetachedArchitecture();
  requestAnimationFrame(fitDetachedArchitecture);
}
function attachArchitectureSplitter(splitterId: string, side: "palette" | "inspector") {
  const splitter = $(`#${splitterId}`) as HTMLElement;
  splitter.addEventListener("pointerdown", event => {
    if (matchMedia("(max-width: 1180px)").matches) return;
    const startX = event.clientX; const start = architecturePaneSizes[side];
    splitter.setPointerCapture(event.pointerId); splitter.classList.add("is-resizing"); document.body.classList.add("architecture-pane-resizing");
    const move = (moveEvent: PointerEvent) => {
      const delta = moveEvent.clientX - startX;
      architecturePaneSizes[side] = Math.max(side === "palette" ? 150 : 220, Math.min(side === "palette" ? 380 : 520, Math.round(start + (side === "palette" ? delta : -delta))));
      applyArchitecturePaneSizes();
    };
    const finish = () => {
      splitter.classList.remove("is-resizing"); document.body.classList.remove("architecture-pane-resizing");
      splitter.removeEventListener("pointermove", move); splitter.removeEventListener("pointerup", finish); splitter.removeEventListener("pointercancel", finish);
      localStorage.setItem("asasbits-architecture-pane-sizes", JSON.stringify(architecturePaneSizes));
    };
    splitter.addEventListener("pointermove", move); splitter.addEventListener("pointerup", finish); splitter.addEventListener("pointercancel", finish);
  });
  splitter.addEventListener("keydown", event => {
    if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
    event.preventDefault();
    const direction = event.key === "ArrowRight" ? 1 : -1;
    architecturePaneSizes[side] += direction * (side === "palette" ? 10 : -10);
    architecturePaneSizes[side] = Math.max(side === "palette" ? 150 : 220, Math.min(side === "palette" ? 380 : 520, architecturePaneSizes[side]));
    applyArchitecturePaneSizes(); localStorage.setItem("asasbits-architecture-pane-sizes", JSON.stringify(architecturePaneSizes));
  });
}
function architectureClientPoint(clientX: number, clientY: number) {
  const svg = (architectureInteractionStage?.querySelector("svg") || $("#architecture-stage svg")) as SVGSVGElement;
  const matrix = svg?.getScreenCTM();
  if (svg && matrix) {
    const point = svg.createSVGPoint();
    point.x = clientX; point.y = clientY;
    const local = point.matrixTransform(matrix.inverse());
    return { x: local.x, y: local.y };
  }
  return { x: clientX / architectureInteractionZoom, y: clientY / architectureInteractionZoom };
}
function architectureSideToward(element, point: { x: number; y: number }) {
  const centerX = element.view.x + element.view.width / 2;
  const centerY = element.view.y + element.view.height / 2;
  const dx = point.x - centerX;
  const dy = point.y - centerY;
  if (element.kind === "interfaceConnector") return dx >= 0 ? "right" : "left";
  return Math.abs(dx / element.view.width) >= Math.abs(dy / element.view.height) ? (dx >= 0 ? "right" : "left") : (dy >= 0 ? "bottom" : "top");
}
function architectureAnchorPoint(element, side: string, offset = 0.5) {
  return elementSidePoint(element, side, offset);
}
function architectureDescendantIds(parentId: string, diagram = activeArchitectureDiagram()) {
  return containedElementIds(diagram, parentId).slice(1);
}
function refreshArchitectureContainment(diagram = activeArchitectureDiagram()) {
  diagram.elements.forEach(element => {
    element.properties ||= {};
    element.properties.containsElements = diagram.elements.some(candidate => candidate.parentId === element.id);
  });
}
function architectureElementTreeHasLockedLayer(elementId: string, diagram = activeArchitectureDiagram()) {
  const memberIds = new Set(containedElementIds(diagram, elementId));
  return diagram.elements.some(element => memberIds.has(element.id) && diagram.layers.find(layer => layer.id === element.layerId)?.locked);
}
function architectureElementHasLockedAncestor(element, diagram = activeArchitectureDiagram()) {
  const seen = new Set([element.id]); let parentId = element.parentId || "";
  while (parentId && !seen.has(parentId)) {
    seen.add(parentId);
    const parent = diagram.elements.find(candidate => candidate.id === parentId);
    if (!parent) break;
    if (diagram.layers.find(layer => layer.id === parent.layerId)?.locked) return true;
    parentId = parent.parentId || "";
  }
  return false;
}
function architectureElementOrAncestorUnavailable(element, diagram = activeArchitectureDiagram()) {
  const seen = new Set<string>(); let current = element;
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    const layer = diagram.layers.find(item => item.id === current.layerId);
    if (layer?.visible === false || layer?.locked) return true;
    current = diagram.elements.find(candidate => candidate.id === current.parentId);
  }
  return false;
}
function moveArchitectureElementTree(element, dx: number, dy: number, diagram = activeArchitectureDiagram()) {
  if (!dx && !dy) return;
  const memberIds = new Set(containedElementIds(diagram, element.id));
  diagram.elements.filter(candidate => memberIds.has(candidate.id)).forEach(candidate => {
    candidate.view.x += dx;
    candidate.view.y += dy;
  });
}
function keepArchitectureParentAroundChildren(element, diagram = activeArchitectureDiagram()) {
  const descendants = diagram.elements.filter(candidate => architectureDescendantIds(element.id, diagram).includes(candidate.id));
  if (!descendants.length) return;
  const left = Math.min(element.view.x, Math.min(...descendants.map(candidate => candidate.view.x)) - 24);
  const top = Math.min(element.view.y, Math.min(...descendants.map(candidate => candidate.view.y)) - 52);
  const right = Math.max(element.view.x + element.view.width, Math.max(...descendants.map(candidate => candidate.view.x + candidate.view.width)) + 24);
  const bottom = Math.max(element.view.y + element.view.height, Math.max(...descendants.map(candidate => candidate.view.y + candidate.view.height)) + 24);
  element.view.x = left;
  element.view.y = top;
  element.view.width = right - left;
  element.view.height = bottom - top;
}
function placeArchitectureElementInsideParent(element, parent, diagram = activeArchitectureDiagram(), seen = new Set<string>()) {
  if (seen.has(element.id)) return;
  seen.add(element.id);
  const horizontalPadding = 24; const header = 52; const bottomPadding = 24;
  parent.view.width = Math.max(parent.view.width, element.view.width + horizontalPadding * 2);
  parent.view.height = Math.max(parent.view.height, element.view.height + header + bottomPadding);
  const left = parent.view.x + horizontalPadding;
  const top = parent.view.y + header;
  const right = parent.view.x + parent.view.width - element.view.width - horizontalPadding;
  const bottom = parent.view.y + parent.view.height - element.view.height - bottomPadding;
  const nextX = Math.min(Math.max(element.view.x, left), Math.max(left, right));
  const nextY = Math.min(Math.max(element.view.y, top), Math.max(top, bottom));
  const dx = nextX - element.view.x; const dy = nextY - element.view.y;
  const moving = new Set([element.id, ...architectureDescendantIds(element.id, diagram)]);
  diagram.elements.filter(candidate => moving.has(candidate.id)).forEach(candidate => {
    candidate.view.x += dx; candidate.view.y += dy;
    candidate.view.z = Math.max(Number(parent.view.z || 0) + 1, Number(candidate.view.z || 1));
  });
  const grandparent = diagram.elements.find(candidate => candidate.id === parent.parentId);
  if (grandparent) placeArchitectureElementInsideParent(parent, grandparent, diagram, seen);
}
function selectedArchitectureElementIds(diagram = activeArchitectureDiagram()) {
  if (architectureSelectedId && !architectureSelectedIds.has(architectureSelectedId)) architectureSelectedIds = new Set([architectureSelectedId]);
  architectureSelectedIds = new Set([...architectureSelectedIds].filter(id => id.startsWith("edge:") ? diagram.relationships.some(rel => `edge:${rel.id}` === id) : diagram.elements.some(element => element.id === id)));
  return [...architectureSelectedIds].filter(id => !id.startsWith("edge:"));
}
function selectedArchitectureRelationshipIds(diagram = activeArchitectureDiagram()) {
  selectedArchitectureElementIds(diagram);
  return [...architectureSelectedIds].filter(id => id.startsWith("edge:")).map(id => id.slice(5));
}
function setArchitectureElementSelection(ids: string[], primaryId = ids[0] || "") {
  const previousPrimary = architectureSelectedId;
  architectureSelectedIds = new Set(ids);
  architectureSelectedId = primaryId && architectureSelectedIds.has(primaryId) ? primaryId : ids[0] || "";
  if (previousPrimary !== architectureSelectedId || !architectureSelectedId.startsWith("edge:")) { architectureActiveHandle = null; architectureActiveHandleRelationshipId = ""; }
}
function toggleArchitectureRelationshipSelection(id: string, additive = false) {
  const token = `edge:${id}`;
  const previousPrimary = architectureSelectedId;
  if (!additive) architectureSelectedIds = new Set([token]);
  else if (architectureSelectedIds.has(token)) architectureSelectedIds.delete(token); else architectureSelectedIds.add(token);
  architectureSelectedId = architectureSelectedIds.has(token) ? token : [...architectureSelectedIds][0] || "";
  if (previousPrimary !== architectureSelectedId || architectureSelectedId !== token) { architectureActiveHandle = null; architectureActiveHandleRelationshipId = ""; }
}
function architectureRelationshipHandleToken(handle: DiagramRelationshipHandle | null) {
  return handle?.type === "waypoint" ? `waypoint:${handle.index}` : handle?.type || "";
}
function architectureRelationshipHandles(relationship): DiagramRelationshipHandle[] {
  return [
    { type: "source" },
    ...(relationship.route?.points || []).map((_point, index) => ({ type: "waypoint" as const, index })),
    { type: "label" },
    { type: "target" }
  ];
}
function architectureHandleDescription(handle: DiagramRelationshipHandle | null) {
  if (!handle) return "connector";
  if (handle.type === "waypoint") return `waypoint ${handle.index + 1}`;
  return `${handle.type} ${handle.type === "label" ? "position" : "endpoint"}`;
}
function announceArchitectureKeyboardStatus(message: string) {
  const status = $("#architecture-keyboard-status");
  if (status) status.textContent = message;
}
function architectureCanvasHasFocus() {
  const stage = $("#architecture-stage") as HTMLElement;
  return Boolean(stage && (document.activeElement === stage || stage.contains(document.activeElement)));
}
function architectureLabelHandlePoint(stage: HTMLElement, relationship) {
  const edge = stage.querySelector<SVGGElement>(`.uml-edge[data-id="${CSS.escape(relationship.id)}"]`);
  const label = edge?.querySelector<SVGTextElement>(".edge-label");
  if (label) return { x: Number(label.getAttribute("x")) || 0, y: Number(label.getAttribute("y")) || 0 };
  const labelBackground = edge?.querySelector<SVGRectElement>(".edge-label-bg");
  if (labelBackground) return {
    x: (Number(labelBackground.getAttribute("x")) || 0) + (Number(labelBackground.getAttribute("width")) || 0) / 2,
    y: (Number(labelBackground.getAttribute("y")) || 0) + (Number(labelBackground.getAttribute("height")) || 0) / 2
  };
  const richLabel = edge?.querySelector<SVGForeignObjectElement>("foreignObject");
  if (richLabel) return {
    x: (Number(richLabel.getAttribute("x")) || 0) + (Number(richLabel.getAttribute("width")) || 0) / 2,
    y: (Number(richLabel.getAttribute("y")) || 0) + (Number(richLabel.getAttribute("height")) || 0) / 2
  };
  const path = edge?.querySelector<SVGPathElement>(".edge-path");
  if (path) {
    try {
      const point = path.getPointAtLength(path.getTotalLength() / 2);
      return { x: point.x + (relationship.route?.labelOffset?.x ?? 0), y: point.y + (relationship.route?.labelOffset?.y ?? -8) };
    } catch {}
  }
  return { x: 0, y: 0 };
}
function syncArchitectureKeyboardHandles(stage = $("#architecture-stage") as HTMLElement) {
  if (!stage) return;
  const diagram = activeArchitectureDiagram();
  const relationshipId = architectureSelectedId.startsWith("edge:") ? architectureSelectedId.slice(5) : "";
  const relationship = diagram.relationships.find(item => item.id === relationshipId);
  if (!relationship || selectedArchitectureRelationshipIds(diagram).length !== 1) {
    architectureActiveHandle = null; architectureActiveHandleRelationshipId = "";
    stage.removeAttribute("aria-activedescendant");
    return;
  }
  if (architectureActiveHandleRelationshipId && architectureActiveHandleRelationshipId !== relationship.id) { architectureActiveHandle = null; architectureActiveHandleRelationshipId = ""; }
  const validTokens = new Set(architectureRelationshipHandles(relationship).map(architectureRelationshipHandleToken));
  if (architectureActiveHandle && !validTokens.has(architectureRelationshipHandleToken(architectureActiveHandle))) { architectureActiveHandle = null; architectureActiveHandleRelationshipId = ""; }
  const selection = stage.querySelector<SVGGElement>(`.uml-edge-selection[data-selected="${CSS.escape(relationship.id)}"]`);
  if (selection && !selection.querySelector(".edge-label-handle")) {
    const point = architectureLabelHandlePoint(stage, relationship);
    const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    circle.setAttribute("class", "edge-label-handle");
    circle.setAttribute("cx", String(point.x)); circle.setAttribute("cy", String(point.y)); circle.setAttribute("r", "6");
    circle.dataset.relationshipId = relationship.id; circle.dataset.handle = "label";
    selection.append(circle);
  }
  const handles = [...stage.querySelectorAll<SVGElement>(`.edge-endpoint-handle[data-relationship-id="${CSS.escape(relationship.id)}"],.edge-waypoint-handle[data-relationship-id="${CSS.escape(relationship.id)}"],.edge-label-handle[data-relationship-id="${CSS.escape(relationship.id)}"]`)];
  let activeElement: SVGElement | null = null;
  handles.forEach((element, index) => {
    const handle: DiagramRelationshipHandle = element.classList.contains("edge-waypoint-handle")
      ? { type: "waypoint", index: Number(element.dataset.waypointIndex) }
      : { type: (element.dataset.endpoint || element.dataset.handle) as "source" | "target" | "label" };
    const active = architectureRelationshipHandleToken(handle) === architectureRelationshipHandleToken(architectureActiveHandle);
    element.id = `architecture-connector-handle-${relationship.id.replace(/[^a-z0-9_-]/gi, "-")}-${index}`;
    element.setAttribute("role", "button"); element.setAttribute("tabindex", "-1");
    element.setAttribute("aria-label", architectureHandleDescription(handle));
    element.setAttribute("aria-current", active ? "true" : "false");
    element.classList.toggle("is-keyboard-active", active);
    if (active) activeElement = element;
  });
  if (activeElement) stage.setAttribute("aria-activedescendant", activeElement.id);
  else stage.removeAttribute("aria-activedescendant");
}
function cycleArchitectureRelationshipHandle(backwards = false) {
  const diagram = activeArchitectureDiagram();
  const relationship = diagram.relationships.find(item => `edge:${item.id}` === architectureSelectedId);
  if (!relationship || selectedArchitectureRelationshipIds(diagram).length !== 1) return false;
  const handles = architectureRelationshipHandles(relationship);
  const currentToken = architectureRelationshipHandleToken(architectureActiveHandle);
  const currentIndex = handles.findIndex(handle => architectureRelationshipHandleToken(handle) === currentToken);
  const nextIndex = currentIndex < 0 ? (backwards ? handles.length - 1 : 0) : (currentIndex + (backwards ? -1 : 1) + handles.length) % handles.length;
  architectureActiveHandle = handles[nextIndex];
  architectureActiveHandleRelationshipId = relationship.id;
  const stage = $("#architecture-stage") as HTMLElement;
  syncArchitectureKeyboardHandles(stage); stage.focus({ preventScroll: true });
  announceArchitectureKeyboardStatus(`${architectureHandleDescription(architectureActiveHandle)} selected. Use arrow keys to move 1 pixel or Shift plus arrow keys to move 10 pixels. Press Escape for the whole connector.`);
  return true;
}
function mutateArchitectureFromKeyboard(target: string, mutator: (diagram: FeatureRecord) => boolean) {
  const diagram = structuredClone(activeArchitectureDiagram());
  if (!mutator(diagram)) return false;
  if (!architectureKeyboardNudgeTimer || architectureKeyboardNudgeTarget !== target) rememberArchitecture();
  if (architectureKeyboardNudgeTimer) clearTimeout(architectureKeyboardNudgeTimer);
  architectureKeyboardNudgeTarget = target;
  architectureKeyboardNudgeTimer = setTimeout(() => { architectureKeyboardNudgeTimer = null; architectureKeyboardNudgeTarget = ""; }, 240);
  invalidateSimulationPlayback("Model changed. Run simulation to start again.");
  diagram.revision = (diagram.revision || 0) + 1;
  invalidateArchitectureVerification();
  setActiveArchitectureDiagram(diagram);
  syncArchitectureContext(diagram);
  saveArchitectureWorkspace();
  renderArchitecture(); renderMetrics(); renderFaultTreeBuilder();
  return true;
}
function nudgeArchitectureSelection(direction: string, accelerated = false) {
  const diagram = activeArchitectureDiagram();
  if (architectureActiveHandle && architectureSelectedId.startsWith("edge:")) {
    const relationshipId = architectureSelectedId.slice(5);
    const handle = structuredClone(architectureActiveHandle);
    const changed = mutateArchitectureFromKeyboard(`edge:${relationshipId}:${architectureRelationshipHandleToken(handle)}`, current => {
      const relationship = current.relationships.find(item => item.id === relationshipId);
      if (!relationship) return false;
      const route = nudgeRelationshipHandle(current, relationshipId, handle, direction, { accelerated });
      if (!route || route === relationship.route) return false;
      relationship.route = route;
      return true;
    });
    if (changed) announceArchitectureKeyboardStatus(`${architectureHandleDescription(handle)} moved ${accelerated ? 10 : 1} pixel${accelerated ? "s" : ""}.`);
    else {
      const relationship = diagram.relationships.find(item => item.id === relationshipId);
      const locked = diagram.layers.find(layer => layer.id === relationship?.layerId)?.locked;
      announceArchitectureKeyboardStatus(locked ? "Connector is on a locked layer and cannot move." : `${architectureHandleDescription(handle)} remains attached to its current boundary. Use an arrow parallel to that boundary.`);
    }
    return changed;
  }
  const movingIds = [...new Set(selectedArchitectureElementIds(diagram).flatMap(id => groupedElementIds(diagram, id)).flatMap(id => [id, ...architectureDescendantIds(id, diagram)]))];
  if (!movingIds.length) return false;
  const changed = mutateArchitectureFromKeyboard(`shapes:${[...movingIds].sort().join(",")}`, current => {
    const moving = current.elements.filter(element => movingIds.includes(element.id));
    if (moving.some(element => current.layers.find(layer => layer.id === element.layerId)?.locked || architectureElementHasLockedAncestor(element, current))) return false;
    moving.forEach(element => { element.view = nudgeShapeGeometry(element.view, direction, { accelerated }); });
    moving.filter(element => element.parentId && !movingIds.includes(element.parentId)).forEach(element => {
      const parent = current.elements.find(candidate => candidate.id === element.parentId);
      if (parent) placeArchitectureElementInsideParent(element, parent, current);
    });
    return true;
  });
  announceArchitectureKeyboardStatus(changed ? `${movingIds.length === 1 ? "Shape" : `${movingIds.length} grouped shapes`} moved ${accelerated ? 10 : 1} pixel${accelerated ? "s" : ""}.` : "The selected shape or group is locked and cannot move.");
  return changed;
}
function architectureContainerGroupIds(element, diagram = activeArchitectureDiagram()) {
  const manual = (diagram.groups || []).find(group => group.memberIds.includes(element.id));
  if (manual) return [...manual.memberIds];
  let root = element;
  const seen = new Set([element.id]);
  while (root.parentId && !seen.has(root.parentId)) {
    const parent = diagram.elements.find(candidate => candidate.id === root.parentId);
    if (!parent) break;
    seen.add(parent.id); root = parent;
  }
  return containedElementIds(diagram, root.id);
}
function selectArchitectureElement(element, additive = false, drill = true) {
  const diagram = activeArchitectureDiagram();
  const unit = architectureContainerGroupIds(element, diagram);
  const current = selectedArchitectureElementIds(diagram);
  if (additive) {
    const next = new Set(current);
    const removing = unit.every(id => next.has(id));
    unit.forEach(id => removing ? next.delete(id) : next.add(id));
    setArchitectureElementSelection([...next], next.has(element.id) ? element.id : [...next][0]);
    return;
  }
  const sameUnit = current.length === unit.length && unit.every(id => architectureSelectedIds.has(id));
  const individualMemberAlreadySelected = current.length === 1 && current[0] === element.id && unit.length > 1;
  setArchitectureElementSelection((drill && sameUnit && unit.length > 1) || individualMemberAlreadySelected ? [element.id] : unit, element.id);
}
function architectureSelectionGroup(diagram = activeArchitectureDiagram()) {
  const ids = selectedArchitectureElementIds(diagram);
  const manual = (diagram.groups || []).find(group => group.memberIds.length === ids.length && group.memberIds.every(id => ids.includes(id)));
  if (manual) return { kind: "manual", id: manual.id, memberIds: manual.memberIds };
  const container = diagram.elements.find(element => {
    const members = containedElementIds(diagram, element.id);
    return members.length > 1 && members.length === ids.length && members.every(id => ids.includes(id));
  });
  return container ? { kind: "container", id: container.id, memberIds: ids } : null;
}
function groupArchitectureSelection() {
  const ids = selectedArchitectureElementIds();
  if (ids.length < 2 || architectureSelectionGroup()) return;
  mutateArchitecture(diagram => {
    const group = groupElements(diagram, ids, `Group ${(diagram.groups || []).length + 1}`);
    if (group) setArchitectureElementSelection(group.memberIds as string[], group.memberIds[0] as string);
  });
}
function ungroupArchitectureSelection() {
  const selection = architectureSelectionGroup();
  if (!selection) return;
  mutateArchitecture(diagram => {
    if (selection.kind === "manual") ungroupElements(diagram, selection.id);
    else ungroupContainerContents(diagram, selection.id);
    if (selection.kind === "manual") setArchitectureElementSelection(selection.memberIds, selection.memberIds[0]);
    else setArchitectureElementSelection([selection.id], selection.id);
  });
}
function architectureNestingTarget(element, diagram = activeArchitectureDiagram()) {
  return diagramElementNestingTarget(diagram, element, {
    candidateFilter: candidate => !architectureElementOrAncestorUnavailable(candidate, diagram)
  });
}
function architectureConnectionTarget(point: { x: number; y: number }, fixedElementId: string) {
  const target = [...activeArchitectureDiagram().elements].reverse().find(element => element.id !== fixedElementId && point.x >= element.view.x && point.x <= element.view.x + element.view.width && point.y >= element.view.y && point.y <= element.view.y + element.view.height);
  if (!target) return { id: "", side: "", offset: 0.5 };
  const fixed = activeArchitectureDiagram().elements.find(element => element.id === fixedElementId);
  if (target.kind === "interfaceConnector") {
    const fixedCenterX = fixed ? fixed.view.x + fixed.view.width / 2 : point.x;
    return { id: target.id, side: fixedCenterX >= target.view.x + target.view.width / 2 ? "right" : "left", offset: 0.5 };
  }
  const edgeDistances = [
    [point.y - target.view.y, "top"],
    [target.view.x + target.view.width - point.x, "right"],
    [target.view.y + target.view.height - point.y, "bottom"],
    [point.x - target.view.x, "left"]
  ] as [number, string][];
  edgeDistances.sort((a, b) => a[0] - b[0]);
  const nearEdge = edgeDistances[0][0] <= Math.min(target.view.width, target.view.height) * 0.22;
  const fixedCenter = fixed ? { x: fixed.view.x + fixed.view.width / 2, y: fixed.view.y + fixed.view.height / 2 } : point;
  const side = nearEdge ? edgeDistances[0][1] : architectureSideToward(target, fixedCenter);
  const rawOffset = ["top", "bottom"].includes(side) ? (point.x - target.view.x) / target.view.width : (point.y - target.view.y) / target.view.height;
  // Endpoints slide continuously around the perimeter, like draw.io. Keep a
  // small inset from corners so marker geometry remains legible.
  const offset = Math.round(Math.max(.04, Math.min(.96, rawOffset)) * 100) / 100;
  return { id: target.id, side, offset };
}
function scheduleArchitectureConnectionFrame(clientX: number, clientY: number) {
  if (!architectureConnection) return;
  architectureConnection.point = architectureClientPoint(clientX, clientY);
  const target = architectureConnectionTarget(architectureConnection.point, architectureConnection.fixedElementId);
  architectureConnection.targetId = target.id;
  architectureConnection.targetSide = target.side;
  architectureConnection.targetOffset = target.offset;
  if (!architectureConnection.frame) architectureConnection.frame = requestAnimationFrame(() => {
    if (!architectureConnection) return;
    architectureConnection.frame = 0;
    renderArchitectureCanvas();
  });
}
function applyArchitectureDragFrame() {
  if (!architectureDrag) return;
  architectureDrag.frame = 0;
  const element = activeArchitectureDiagram().elements.find(item => item.id === architectureDrag?.id);
  if (!element) return;
  const dx = (architectureDrag.latestX - architectureDrag.startX) / architectureInteractionZoom;
  const dy = (architectureDrag.latestY - architectureDrag.startY) / architectureInteractionZoom;
  const style = activeArchitectureDiagram().view?.style || {};
  let nextX = architectureDrag.x + dx; let nextY = architectureDrag.y + dy;
  if (!architectureDrag.bypassSnap && style.snapToGrid !== false) { nextX = snapCoordinate(nextX, style.gridSize); nextY = snapCoordinate(nextY, style.gridSize); }
  if (!architectureDrag.bypassSnap && style.snapToShapes !== false) {
    const peers = activeArchitectureDiagram().elements.filter(item => item.id !== element.id);
    const threshold = 6;
    const xCandidates = peers.flatMap(item => [item.view.x, item.view.x + item.view.width / 2 - element.view.width / 2, item.view.x + item.view.width - element.view.width]);
    const yCandidates = peers.flatMap(item => [item.view.y, item.view.y + item.view.height / 2 - element.view.height / 2, item.view.y + item.view.height - element.view.height]);
    const closeX = xCandidates.find(value => Math.abs(value - nextX) <= threshold); const closeY = yCandidates.find(value => Math.abs(value - nextY) <= threshold);
    if (closeX !== undefined) nextX = closeX; if (closeY !== undefined) nextY = closeY;
  }
  element.view.x = Math.round(nextX * 10) / 10;
  element.view.y = Math.round(nextY * 10) / 10;
  const appliedX = element.view.x - architectureDrag.x; const appliedY = element.view.y - architectureDrag.y;
  Object.entries(architectureDrag.positions).forEach(([id, position]) => {
    if (id === element.id) return; const child = activeArchitectureDiagram().elements.find(item => item.id === id); if (!child) return;
    child.view.x = Math.round((position.x + appliedX) * 10) / 10; child.view.y = Math.round((position.y + appliedY) * 10) / 10;
  });
  renderArchitectureCanvas();
  renderDetachedArchitecture();
}
function applyArchitectureResize(clientX: number, clientY: number, bypassSnap = false) {
  if (!architectureResize) return;
  const element = activeArchitectureDiagram().elements.find(item => item.id === architectureResize?.id);
  if (!element) return;
  const point = architectureClientPoint(clientX, clientY);
  const dx = point.x - architectureResize.start.x;
  const dy = point.y - architectureResize.start.y;
  const original = architectureResize.original;
  const style = activeArchitectureDiagram().view?.style || {};
  const snap = (value: number) => !bypassSnap && style.snapToGrid !== false ? snapCoordinate(value, style.gridSize) : value;
  let left = original.x; let top = original.y; let right = original.x + original.width; let bottom = original.y + original.height;
  if (architectureResize.handle.includes("w")) left = snap(original.x + dx);
  if (architectureResize.handle.includes("e")) right = snap(original.x + original.width + dx);
  if (architectureResize.handle.includes("n")) top = snap(original.y + dy);
  if (architectureResize.handle.includes("s")) bottom = snap(original.y + original.height + dy);
  const minimum = 20;
  if (right - left < minimum) architectureResize.handle.includes("w") ? left = right - minimum : right = left + minimum;
  if (bottom - top < minimum) architectureResize.handle.includes("n") ? top = bottom - minimum : bottom = top + minimum;
  if (architectureResize.lockAspectRatio) {
    const ratio = Math.max(.001, original.width / Math.max(1, original.height));
    const horizontal = architectureResize.handle.includes("e") || architectureResize.handle.includes("w");
    const vertical = architectureResize.handle.includes("n") || architectureResize.handle.includes("s");
    let width = right - left; let height = bottom - top;
    const sizeFromWidth = !vertical || horizontal && Math.abs(width / original.width - 1) >= Math.abs(height / original.height - 1);
    if (sizeFromWidth) height = Math.max(minimum, width / ratio); else width = Math.max(minimum, height * ratio);
    if (vertical) architectureResize.handle.includes("n") ? top = bottom - height : bottom = top + height;
    else { const center = (top + bottom) / 2; top = center - height / 2; bottom = center + height / 2; }
    if (horizontal) architectureResize.handle.includes("w") ? left = right - width : right = left + width;
    else { const center = (left + right) / 2; left = center - width / 2; right = center + width / 2; }
  }
  const descendantIds = new Set(architectureDescendantIds(element.id));
  const descendants = activeArchitectureDiagram().elements.filter(candidate => descendantIds.has(candidate.id));
  if (descendants.length) {
    left = Math.min(left, Math.min(...descendants.map(candidate => candidate.view.x)) - 24);
    top = Math.min(top, Math.min(...descendants.map(candidate => candidate.view.y)) - 52);
    right = Math.max(right, Math.max(...descendants.map(candidate => candidate.view.x + candidate.view.width)) + 24);
    bottom = Math.max(bottom, Math.max(...descendants.map(candidate => candidate.view.y + candidate.view.height)) + 24);
  }
  element.view.x = Math.round(left * 10) / 10;
  element.view.y = Math.round(top * 10) / 10;
  element.view.width = Math.round((right - left) * 10) / 10;
  element.view.height = Math.round((bottom - top) * 10) / 10;
  renderArchitectureCanvas();
  renderDetachedArchitecture();
}
function commitArchitectureResize() {
  if (!architectureResize?.moved) return;
  const diagram = activeArchitectureDiagram();
  const element = diagram.elements.find(item => item.id === architectureResize.id);
  const parent = element && diagram.elements.find(item => item.id === element.parentId);
  if (element && parent) placeArchitectureElementInsideParent(element, parent, diagram);
  refreshArchitectureContainment(diagram);
  diagram.revision = (diagram.revision || 0) + 1;
  invalidateSimulationPlayback("Model changed. Run simulation to start again.");
  invalidateArchitectureVerification();
  syncArchitectureContext(diagram);
  persistState();
  renderArchitecture();
  renderMetrics();
  renderFaultTreeBuilder();
}
function commitArchitectureDrag() {
  if (!architectureDrag?.moved) return;
  if (architectureDrag.frame) {
    cancelAnimationFrame(architectureDrag.frame);
    applyArchitectureDragFrame();
  }
  const diagram = activeArchitectureDiagram();
  const movedElement = diagram.elements.find(element => element.id === architectureDrag.id);
  if (movedElement) {
    setDiagramElementParent(diagram, movedElement.id, architectureNestingTarget(movedElement, diagram)?.id || "");
    const parent = diagram.elements.find(element => element.id === movedElement.parentId);
    if (parent) placeArchitectureElementInsideParent(movedElement, parent, diagram);
  }
  const nestingChanged = Boolean(movedElement && movedElement.parentId !== architectureDrag.originalParentId);
  refreshArchitectureContainment(diagram);
  diagram.revision = (diagram.revision || 0) + 1;
  syncArchitectureContext(diagram, { updateSource: nestingChanged });
  persistState();
  renderArchitecture();
  renderMetrics();
  renderFaultTreeBuilder();
}
function deleteArchitectureSelection() {
  if (!architectureSelectedId) return;
  mutateArchitecture(diagram => {
    const elementIds = new Set(selectedArchitectureElementIds(diagram));
    const relationshipIds = new Set(selectedArchitectureRelationshipIds(diagram));
    diagram.elements.forEach(element => { if (element.parentId && elementIds.has(element.parentId)) element.parentId = diagram.elements.find(parent => parent.id === element.parentId)?.parentId || ""; });
    diagram.elements = diagram.elements.filter(element => !elementIds.has(element.id));
    diagram.modelElementIds = diagram.modelElementIds.filter(id => !elementIds.has(id));
    diagram.relationships = diagram.relationships.filter(rel => !relationshipIds.has(rel.id) && !elementIds.has(rel.source) && !elementIds.has(rel.target));
    diagram.groups = (diagram.groups || []).map(group => ({ ...group, memberIds: group.memberIds.filter(id => !elementIds.has(id)) })).filter(group => group.memberIds.length > 1);
    architectureSelectedIds.clear(); architectureSelectedId = "";
  });
}
function starterFailureModes(component: { id: string; name: string }) {
  const text = `${component.id} ${component.name}`.toLowerCase();
  if (/(camera|radar|lidar|sensor|scanner|gnss|locali[sz]|perception)/.test(text)) return [
    ["NO_OUTPUT", "no output or loss of data"], ["INVALID_OUTPUT", "dangerous invalid or implausible output"], ["STALE_OUTPUT", "stale output accepted as current"]
  ];
  if (/(plc|ecu|controller|compute|processor|cpu|software|fusion|logic)/.test(text)) return [
    ["UNAVAILABLE", "unavailable or halted execution"], ["INCORRECT_OUTPUT", "dangerous incorrect command or decision"], ["TIMING_FAILURE", "timing or watchdog failure"]
  ];
  if (/(brake|steer|motor|arm|actuator|drive|relay|valve|tool)/.test(text)) return [
    ["FAIL_TO_ACTUATE", "fails to execute the demanded action"], ["UNINTENDED_ACTUATION", "unintended actuation or motion"], ["SAFE_STATE_NOT_REACHED", "fails to reach or maintain the safe state"]
  ];
  if (/(can|ethernet|network|bus|gateway|communication|comm)/.test(text)) return [
    ["LOSS_OF_COMMUNICATION", "loss of communication"], ["CORRUPTED_DATA", "corrupted or inconsistent data accepted"], ["STALE_DATA", "stale message accepted as current"]
  ];
  if (/(power|battery|supply|voltage|ground)/.test(text)) return [
    ["LOSS_OF_POWER", "loss of required power"], ["OUT_OF_TOLERANCE", "out-of-tolerance supply output"], ["PROTECTION_FAILURE", "protection or monitoring failure"]
  ];
  if (/(hmi|display|operator|button|switch|pedal)/.test(text)) return [
    ["UNINTENDED_COMMAND", "unintended command"], ["COMMAND_UNAVAILABLE", "required command unavailable"], ["INCORRECT_INDICATION", "incorrect or missing mode indication"]
  ];
  return [["UNAVAILABLE", "unavailable or no output"], ["INCORRECT_OUTPUT", "dangerous incorrect output"], ["TIMING_OR_INTERFACE", "timing or interface failure"]];
}
function faultTreeFromArchitectureDsl() {
  const components = state.components;
  if (!components.length) return defaultFaultTreeDsl();
  const componentId = (component: { id: string }) => String(component.id).replace(/[^A-Za-z0-9_]/g, "_").toUpperCase();
  const groups = components.map(component => `${componentId(component)}_MALFUNCTION`);
  return `fault_tree "Architecture-derived malfunctioning behaviour starter" {
  # Starter only: refine the top event, operational context, dependencies, and safety mechanisms.
  top: TOP

  gate TOP {
    type: OR
    label: "Any selected component malfunction contributes to the top event"
    children: [${groups.join(", ")}]
    layer: Layer 1
  }

${components.map(component => {
  const id = componentId(component); const modes = starterFailureModes(component); const children = modes.map(([suffix]) => `${id}_${suffix}`);
  return `  gate ${id}_MALFUNCTION {
    type: OR
    label: "${component.name} malfunctioning behaviour"
    children: [${children.join(", ")}]
    layer: Layer 1
  }

${modes.map(([suffix, label]) => `  basic ${id}_${suffix} {
    label: "${component.name}: ${label}"
    component: ${component.id}
    layer: Layer 2
  }`).join("\n\n")}`;
}).join("\n\n")}
}`;
}

// Notepad feature: rich notes plus structured stakeholder brainstorming.
const brainstormColumns = {
  fmea: [
    ["component", "Component"], ["failureMode", "Failure mode"], ["effect", "Potential effect"], ["hazard", "Hazard ID"], ["situation", "Situation ID"],
    ["severity", "S"], ["occurrence", "O"], ["detection", "D"], ["action", "Recommended action"]
  ],
  hara: [
    ["eventId", "Event ID"], ["hazard", "Hazard ID"], ["situation", "Situation ID"], ["malfunction", "Malfunctioning behaviour"],
    ["consequence", "Consequence"], ["severity", "S"], ["exposure", "E"], ["controllability", "C"], ["safetyGoal", "Safety goal"]
  ]
};
const notepadArtifacts = [
  ["Architecture", "architecture"],
  ["Operational situations", "situations"],
  ["Hazard catalogue", "hazards"],
  ["ISO 26262 HARA", "hara"],
  ["AMR SIL assessment", "sil"],
  ["Quantitative safety", "quantitative"],
  ["FMEDA worksheet", "fmeda"],
  ["Fault tree analysis", "fault-tree"],
  ["FMEA worksheet", "fmea"],
  ["Safety requirements", "requirements"],
  ["Engineering workflow", "workflow"],
  ["Lifecycle assurance", "assurance"]
];
function resolveNotepadArtifact(value) {
  const normalized = String(value || "").trim().toLowerCase();
  return notepadArtifacts.find(([label, view]) => normalized === label.toLowerCase() || normalized === view);
}
function normalizeNotepadFontSizes(root) {
  root.querySelectorAll("font[size]").forEach(element => {
    const replacement = document.createElement("span");
    replacement.className = element.getAttribute("size") === "7" ? "note-text-xlarge" : "note-text-large";
    replacement.append(...element.childNodes);
    element.replaceWith(replacement);
  });
}
function sanitizeRichHtml(html) {
  const documentFragment = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html").body;
  normalizeNotepadFontSizes(documentFragment);
  const allowedTags = new Set(["A", "B", "BLOCKQUOTE", "BR", "CODE", "EM", "FIGCAPTION", "FIGURE", "H2", "H3", "HR", "I", "IMG", "LI", "OL", "P", "PRE", "S", "SPAN", "STRONG", "TABLE", "TBODY", "TD", "TH", "THEAD", "TR", "U", "UL"]);
  for (const element of [...documentFragment.querySelectorAll("*")]) {
    if (!allowedTags.has(element.tagName)) { element.replaceWith(...element.childNodes); continue; }
    for (const attribute of [...element.attributes]) {
      const allowedClass = attribute.name === "class" && ["note-text-large", "note-text-xlarge"].includes(attribute.value);
      const allowed = allowedClass || attribute.name === "href" || attribute.name === "src" || attribute.name === "alt" || attribute.name === "data-notepad-artifact" || attribute.name === "data-go";
      const unsafeSource = attribute.name === "src" && !attribute.value.startsWith("data:image/");
      const unsafeLink = attribute.name === "href" && !/^(#|https?:|mailto:)/i.test(attribute.value);
      if (!allowed || unsafeSource || unsafeLink) element.removeAttribute(attribute.name);
    }
  }
  return documentFragment.innerHTML;
}
function sanitizeWorkflowRichHtml(html) {
  const body = new DOMParser().parseFromString(`<body>${sanitizeRichHtml(html)}</body>`, "text/html").body;
  const allowed = new Set(["A", "B", "BR", "CODE", "EM", "H2", "H3", "I", "LI", "OL", "P", "PRE", "S", "STRONG", "TABLE", "TBODY", "TD", "TH", "THEAD", "TR", "U", "UL"]);
  for (const element of [...body.querySelectorAll("*")]) {
    if (!allowed.has(element.tagName)) element.replaceWith(...element.childNodes);
    else for (const attribute of [...element.attributes]) if (attribute.name !== "href" || !/^(https?:|mailto:)/i.test(attribute.value)) element.removeAttribute(attribute.name);
  }
  return body.innerHTML;
}
function saveNotepad() {
  clearTimeout(notepadSaveTimer);
  if (engineeringNotesEditor) {
    engineeringNotesEditor.syncExternalDom();
    const snapshot = engineeringNotesEditor.snapshot();
    state.notepad.document = snapshot.document;
    state.notepad.html = snapshot.html;
    state.notepad.pageSetup = engineeringNotesEditor.getPageSetup();
    renderNotepadDocumentStatus(snapshot);
  } else state.notepad.html = sanitizeRichHtml($("#notepad-editor").innerHTML);
  try {
    persistState();
    if (projectRepository && repositoryHydrated) { notepadDirty = false; setNotepadPersistenceStatus("Saving…", "saving"); }
    else setNotepadSaveState(false);
  }
  catch (error) { setNotepadPersistenceStatus("Save failed", "error"); throw error; }
}
function setNotepadSaveState(dirty: boolean) {
  clearTimeout(notepadStatusTimer);
  notepadDirty = dirty;
  const status = $("#notepad-save-status");
  status.textContent = dirty ? "Saving…" : "Saved locally";
  status.classList.toggle("dirty", dirty);
  status.classList.toggle("saving", dirty);
  status.classList.remove("error", "conflict");
  $("#notepad-save-btn").classList.toggle("attention", dirty);
  if (!dirty) {
    notepadStatusTimer = setTimeout(() => {
      if (!notepadDirty) status.textContent = "";
    }, 1800);
  }
}
function scheduleNotepadSave() {
  clearTimeout(notepadSaveTimer);
  setNotepadSaveState(true);
  notepadSaveTimer = setTimeout(() => {
    saveNotepad();
  }, 250);
}
function setNotepadPersistenceStatus(message: string, kind = "") {
  const status = $("#notepad-save-status");
  status.textContent = message;
  status.classList.remove("dirty", "saving", "error", "conflict");
  if (kind) status.classList.add(kind);
}
function selectNotepadCell(cell: HTMLTableCellElement | null) {
  activeNotepadCell?.classList.remove("notepad-cell-selected");
  activeNotepadCell = cell;
  activeNotepadCell?.classList.add("notepad-cell-selected");
  updateNotepadTableControls();
}
function updateNotepadTableControls() {
  const available = Boolean(activeNotepadCell?.isConnected);
  $("#notepad-table-action").disabled = !available;
  $("#notepad-table-status").textContent = available
    ? `Selected row ${(activeNotepadCell!.parentElement as HTMLTableRowElement).rowIndex + 1}, column ${activeNotepadCell!.cellIndex + 1}`
    : "Select a table cell to edit its structure";
}
function createNotepadCell(row: HTMLTableRowElement, index: number) {
  const tag = row.parentElement?.tagName === "THEAD" || row.cells[0]?.tagName === "TH" ? "th" : "td";
  const cell = document.createElement(tag) as HTMLTableCellElement;
  cell.innerHTML = "<br>";
  row.insertBefore(cell, row.cells[index] || null);
  return cell;
}
function editNotepadTable(action: string) {
  if (engineeringNotesEditor) {
    const commands = { "row-above": "addRow", "row-below": "addRow", "column-left": "addColumn", "column-right": "addColumn", "delete-row": "deleteRow", "delete-column": "deleteColumn", "delete-table": "deleteTable" };
    if (commands[action]) engineeringNotesEditor.command(commands[action]);
    scheduleNotepadSave();
    return;
  }
  const cell = activeNotepadCell;
  const table = cell?.closest("table");
  const row = cell?.parentElement as HTMLTableRowElement | null;
  if (!cell || !table || !row) return;
  const column = cell.cellIndex;
  if (action === "row-above" || action === "row-below") {
    const body = table.tBodies[0] || table.createTBody();
    const bodyRow = row.parentElement === body ? row : body.rows[0];
    const index = bodyRow ? bodyRow.sectionRowIndex + (action === "row-below" ? 1 : 0) : 0;
    const newRow = body.insertRow(index);
    const width = Math.max(1, table.rows[0]?.cells.length || 1);
    for (let i = 0; i < width; i++) createNotepadCell(newRow, i);
    selectNotepadCell(newRow.cells[Math.min(column, width - 1)]);
  } else if (action === "column-left" || action === "column-right") {
    const index = column + (action === "column-right" ? 1 : 0);
    let selected: HTMLTableCellElement | null = null;
    [...table.rows].forEach(currentRow => {
      const newCell = createNotepadCell(currentRow, index);
      if (currentRow === row) selected = newCell;
    });
    selectNotepadCell(selected);
  } else if (action === "delete-row") {
    const nextRow = (row.nextElementSibling || row.previousElementSibling) as HTMLTableRowElement | null;
    const next = nextRow?.cells[column] || null;
    row.remove();
    if (!table.rows.length) table.remove();
    selectNotepadCell(next);
  } else if (action === "delete-column") {
    if (row.cells.length <= 1) return;
    [...table.rows].forEach(currentRow => currentRow.cells[column]?.remove());
    selectNotepadCell(row.cells[Math.min(column, row.cells.length - 1)] || null);
  } else if (action === "delete-table") {
    table.remove();
    selectNotepadCell(null);
  }
  saveNotepad();
}
function currentBrainstormRows() {
  return state.notepad.brainstormRows.filter(row => row.kind === state.notepad.brainstormType);
}
function blankBrainstormRow(kind = state.notepad.brainstormType) {
  return kind === "hara"
    ? { id: crypto.randomUUID(), kind, eventId: "", hazard: "", situation: "", malfunction: "", consequence: "", severity: "S0", exposure: "E0", controllability: "C0", safetyGoal: "" }
    : { id: crypto.randomUUID(), kind, component: "", failureMode: "", effect: "", hazard: "", situation: "", severity: "1", occurrence: "1", detection: "1", action: "" };
}
function cleanupBrainstormRows() {
  const kind = state.notepad.brainstormType;
  const columns = brainstormColumns[kind];
  const rows = currentBrainstormRows().filter(row => columns.some(([field]) => String(row[field] || "").trim()));
  rows.forEach(row => {
    columns.forEach(([field]) => row[field] = String(row[field] || "").trim());
    if (kind === "fmea") {
      ["severity", "occurrence", "detection"].forEach(field => row[field] = String(Math.max(1, Math.min(10, Math.round(Number(row[field]) || 1)))));
    } else {
      if (!["S0", "S1", "S2", "S3"].includes(row.severity)) row.severity = "S0";
      if (!["E0", "E1", "E2", "E3", "E4"].includes(row.exposure)) row.exposure = "E0";
      if (!["C0", "C1", "C2", "C3"].includes(row.controllability)) row.controllability = "C0";
    }
  });
  state.notepad.brainstormRows = [...state.notepad.brainstormRows.filter(row => row.kind !== kind), ...rows];
  save();
  const invalid = rows.filter(row => brainstormRowErrors(row).length).length;
  $("#brainstorm-status").textContent = `${rows.length} draft row${rows.length === 1 ? "" : "s"} cleaned. ${invalid ? `${invalid} still need valid references or required values.` : "Rows are ready to import."}`;
}
function brainstormRowErrors(row) {
  const errors = [];
  if (row.kind === "fmea") {
    if (!state.components.some(item => sameIdentifier(item.id, row.component))) errors.push("component");
    if (!row.failureMode) errors.push("failure mode");
    if (!row.effect) errors.push("effect");
    if (row.hazard && !state.hazards.some(item => sameIdentifier(item.id, row.hazard))) errors.push("hazard");
    if (row.situation && !state.situations.some(item => sameIdentifier(item.id, row.situation))) errors.push("situation");
  } else {
    if (!row.eventId || state.hara.some(item => sameIdentifier(item.eventId, row.eventId))) errors.push("unique event ID");
    if (!state.hazards.some(item => sameIdentifier(item.id, row.hazard))) errors.push("hazard");
    if (!state.situations.some(item => sameIdentifier(item.id, row.situation))) errors.push("situation");
    if (!row.malfunction) errors.push("malfunction");
    if (!row.consequence) errors.push("consequence");
    if (row.safetyGoal && !state.safetyGoals.some(item => sameIdentifier(item.id, row.safetyGoal))) errors.push("safety goal");
  }
  return errors;
}
function importBrainstormRows() {
  cleanupBrainstormRows();
  const kind = state.notepad.brainstormType;
  const rows = currentBrainstormRows();
  const valid = rows.filter(row => !brainstormRowErrors(row).length);
  if (kind === "fmea") {
    valid.forEach(row => state.fmea.push({
      id: crypto.randomUUID(), component: row.component, failureMode: row.failureMode, effect: row.effect, hazard: row.hazard,
      situation: row.situation, severity: Number(row.severity), occurrence: Number(row.occurrence), detection: Number(row.detection), action: row.action, custom: {}
    }));
  } else {
    valid.forEach(row => state.hara.push({
      id: crypto.randomUUID(), eventId: row.eventId, hazard: row.hazard, situation: row.situation, malfunction: row.malfunction,
      consequence: row.consequence, severity: row.severity, exposure: row.exposure, controllability: row.controllability, safetyGoal: row.safetyGoal
    }));
  }
  const importedIds = new Set(valid.map(row => row.id));
  state.notepad.brainstormRows = state.notepad.brainstormRows.filter(row => !importedIds.has(row.id));
  save();
  $("#brainstorm-status").textContent = `${valid.length} cleaned ${kind.toUpperCase()} row${valid.length === 1 ? "" : "s"} imported. ${rows.length - valid.length} draft row${rows.length - valid.length === 1 ? "" : "s"} retained for correction.`;
}

// Lifecycle assurance feature: controlled records, derived traceability, and
// readiness checks spanning requirements, hazards, tests, evidence, and change.
const assuranceSchemas = {
  tests: [
    ["id", "Identifier", "text", "e.g. VT-05"], ["title", "Title", "text", "Test or analysis title"], ["type", "Type", "select", ["Verification", "Validation"]],
    ["requirement", "Requirement", "requirements"], ["objective", "Objective", "textarea"], ["method", "Method / procedure", "textarea"],
    ["expected", "Expected result / acceptance criteria", "textarea"], ["actual", "Actual result", "textarea"], ["configuration", "Configuration / baseline", "text"],
    ["owner", "Owner", "text"], ["independence", "Independence", "select", ["None", "Peer reviewed", "Independent"]],
    ["status", "Status", "select", ["Draft", "Ready", "Passed", "Failed", "Blocked"]], ["evidence", "Evidence", "evidence"], ["deviation", "Deviation", "deviations"]
  ],
  evidence: [
    ["id", "Identifier", "text", "e.g. EV-05"], ["title", "Title", "text"], ["kind", "Evidence type", "select", ["Test report", "Review record", "Analysis", "Certificate", "Model", "Calculation", "Operational record"]],
    ["reference", "Reference or URI", "text"], ["version", "Version", "text"], ["owner", "Owner", "text"],
    ["status", "Status", "select", ["Draft", "In review", "Approved", "Obsolete"]], ["description", "Description", "textarea"]
  ],
  deviations: [
    ["id", "Identifier", "text", "e.g. DEV-01"], ["title", "Issue or deviation", "text"], ["source", "Source record", "text", "Test, review, audit, or field event"],
    ["severity", "Severity", "select", ["Low", "Medium", "High", "Critical"]], ["owner", "Owner", "text"], ["disposition", "Disposition / corrective action", "textarea"],
    ["dueDate", "Due date", "date"], ["status", "Status", "select", ["Open", "Investigating", "Corrective action", "Closed"]], ["closureEvidence", "Closure evidence", "evidence"]
  ],
  changes: [
    ["id", "Identifier", "text", "e.g. CR-01"], ["title", "Change", "text"], ["reason", "Reason", "textarea"], ["affectedArtifacts", "Affected artifacts", "text", "IDs separated by commas"],
    ["safetyImpact", "Safety / RAM impact", "textarea"], ["verificationImpact", "Required regression or V&V", "textarea"], ["owner", "Owner", "text"],
    ["decision", "Decision", "select", ["Proposed", "Approved", "Rejected", "Implemented"]], ["baseline", "Target baseline", "baselines"], ["evidence", "Approval evidence", "evidence"]
  ],
  baselines: [
    ["id", "Identifier", "text", "e.g. BL-02"], ["title", "Baseline name", "text"], ["version", "Version", "text"], ["scope", "Controlled scope", "textarea"],
    ["status", "Status", "select", ["Draft", "In review", "Approved", "Superseded"]], ["approver", "Approver", "text"], ["date", "Baseline date", "date"], ["inventory", "Configuration inventory", "textarea"]
  ],
  reviews: [
    ["id", "Identifier", "text", "e.g. RV-02"], ["title", "Review", "text"], ["type", "Review type", "select", ["Design review", "Safety review", "V&V review", "RAM review", "Release review", "Audit"]],
    ["scope", "Scope and entry criteria", "textarea"], ["owner", "Chair / owner", "text"], ["participants", "Participants and independence", "text"],
    ["decision", "Decision and actions", "textarea"], ["status", "Status", "select", ["Planned", "In progress", "Complete", "Blocked"]], ["evidence", "Review evidence", "evidence"]
  ],
  interfaces: [
    ["id", "Identifier", "text", "e.g. IF-02"], ["title", "Interface", "text"], ["source", "Source component", "components"], ["target", "Target component", "components"],
    ["description", "Data, energy, or mechanical contract", "textarea"], ["owner", "Interface owner", "text"], ["failureResponse", "Failure detection and response", "textarea"],
    ["status", "Status", "select", ["Draft", "Agreed", "Verified"]]
  ],
  ram: [
    ["id", "Identifier", "text", "e.g. RAM-02"], ["title", "RAM objective", "text"], ["measure", "Measure", "select", ["Reliability", "Availability", "Maintainability", "Operational availability", "Failure rate", "Restoration time"]],
    ["target", "Quantified target", "text"], ["method", "Demonstration / monitoring method", "textarea"], ["owner", "Owner", "text"],
    ["status", "Status", "select", ["Draft", "Allocated", "Demonstrated", "Monitoring", "Not met"]]
  ],
  claims: [
    ["id", "Identifier", "text", "e.g. CL-02"], ["title", "Claim", "text"], ["parentClaim", "Parent claim", "claims"], ["argument", "Argument / rationale", "textarea"], ["evidence", "Supporting evidence", "evidence"],
    ["owner", "Claim owner", "text"], ["status", "Status", "select", ["Draft", "Needs evidence", "Supported", "Rejected"]]
  ],
  hazard: [
    ["id", "Hazard", "hazards"], ["owner", "Owner", "text"], ["control", "Implemented control", "textarea"], ["residualRisk", "Residual risk and acceptance rationale", "textarea"],
    ["closureEvidence", "Closure evidence", "evidence"], ["status", "Status", "select", ["Open", "Controlled", "Accepted", "Closed"]]
  ]
};
const assuranceLabels = { tests: "V&V", evidence: "Evidence", deviations: "Deviations", changes: "Changes", baselines: "Baselines", reviews: "Reviews", interfaces: "Interfaces", ram: "RAM objectives", claims: "Safety-case claims" };
function assuranceItems(kind) { return kind === "hazard" ? state.hazards : state.assurance[kind]; }
function assuranceOptions(kind, selected = "") {
  const source = kind === "requirements" ? state.requirements : kind === "components" ? state.components : kind === "hazards" ? state.hazards : state.assurance[kind];
  return `<option value="">Not linked</option>${source.map(item => `<option value="${esc(item.id)}" ${item.id === selected ? "selected" : ""}>${esc(item.id)} · ${esc(item.title || item.text || item.name || "")}</option>`).join("")}`;
}
function assuranceStatusClass(status = "") {
  if (["Passed", "Approved", "Complete", "Closed", "Verified", "Demonstrated", "Monitoring", "Supported", "Accepted"].includes(status)) return "verified";
  if (["Ready", "In review", "In progress", "Investigating", "Corrective action", "Allocated", "Agreed", "Controlled", "Proposed"].includes(status)) return "planned";
  return "draft";
}
function auditAssurance(action, kind, id, detail = "") {
  state.assurance.audit.unshift({ id: crypto.randomUUID(), timestamp: new Date().toISOString(), action, kind, record: id, detail });
  state.assurance.audit = state.assurance.audit.slice(0, 100);
}
function approvedEvidence(id) { return state.assurance.evidence.some(item => item.id === id && item.status === "Approved"); }
function latestTestExecution(test) { return [...(test.executions || [])].sort((a, b) => Number(b.runNumber) - Number(a.runNumber))[0]; }
function testCoverage(requirementId) {
  const tests = state.assurance.tests.filter(test => test.requirement === requirementId);
  const passed = tests.filter(test => {
    const execution = latestTestExecution(test);
    return execution ? execution.outcome === "Passed" && (approvedEvidence(execution.evidence) || execution.stepResults?.some(step => approvedEvidence(step.evidence))) : test.status === "Passed" && approvedEvidence(test.evidence);
  });
  return { tests, passed, covered: passed.length > 0 };
}
function hazardClosureReady(hazard) {
  return Boolean(String(hazard.control || "").trim() && String(hazard.residualRisk || "").trim() && approvedEvidence(hazard.closureEvidence));
}
function lifecycleReadiness() {
  const requirementsCovered = state.requirements.filter(requirement => testCoverage(requirement.id).covered).length;
  const hazardsClosed = state.hazards.filter(hazard => hazard.status === "Closed" && hazardClosureReady(hazard)).length;
  const openDeviations = state.assurance.deviations.filter(item => item.status !== "Closed").length;
  const supportedClaims = state.assurance.claims.filter(item => item.status === "Supported" && approvedEvidence(item.evidence)).length;
  return { requirementsCovered, hazardsClosed, openDeviations, supportedClaims };
}
function renderAssurance() {
  const readiness = lifecycleReadiness();
  const totalRecords = Object.keys(assuranceLabels).reduce((total, key) => total + state.assurance[key].length, 0);
  $("#assurance-summary").innerHTML = [
    [readiness.requirementsCovered, `Covered requirements / ${state.requirements.length}`],
    [readiness.hazardsClosed, `Closed hazards / ${state.hazards.length}`],
    [readiness.openDeviations, "Open deviations"],
    [state.assurance.baselines.filter(item => item.status === "Approved").length, "Approved baselines"],
    [readiness.supportedClaims, `Supported claims / ${state.assurance.claims.length}`]
  ].map(([value, label]) => `<div class="workflow-stat"><strong>${value}</strong><span>${label}</span></div>`).join("");
  const releaseReady = state.requirements.length > 0 && readiness.requirementsCovered === state.requirements.length && readiness.openDeviations === 0 && state.hazards.every(hazard => hazard.status === "Closed" && hazardClosureReady(hazard)) && state.assurance.claims.every(claim => claim.status === "Supported" && approvedEvidence(claim.evidence));
  $("#assurance-health").innerHTML = `<div class="card-header"><div><p class="eyebrow">Release readiness</p><h3>${releaseReady ? "Lifecycle evidence supports release review" : "Lifecycle closure is incomplete"}</h3></div><span class="status ${releaseReady ? "verified" : "planned"}">${releaseReady ? "Ready" : "Action required"}</span></div><p>${totalRecords} controlled lifecycle records. Release readiness requires every requirement to have a passed V&amp;V record with approved evidence, every hazard to have justified closure, no open deviations, and every safety-case claim to be supported.</p>`;
  $("#traceability-body").innerHTML = state.requirements.map(requirement => {
    const coverage = testCoverage(requirement.id);
    return `<tr><td><strong>${esc(requirement.id)}</strong><span class="subtext">${esc(requirement.text)}</span></td><td>${esc(requirement.hazard || "—")}</td><td>${esc(requirement.component || "—")}</td><td>${coverage.tests.map(test => `${esc(test.id)} · ${esc(test.status)}`).join("<br>") || "No V&V record"}</td><td>${coverage.tests.map(test => esc(test.evidence || "—")).join("<br>") || "—"}</td><td><span class="status ${coverage.covered ? "verified" : "draft"}">${coverage.covered ? "Covered" : "Gap"}</span></td></tr>`;
  }).join("");
  $("#hazard-log-body").innerHTML = state.hazards.map(hazard => `<tr><td><strong>${esc(hazard.id)} · ${esc(hazard.name)}</strong></td><td>${esc(hazard.owner || "Unassigned")}</td><td>${esc(hazard.control || "Not recorded")}</td><td>${esc(hazard.residualRisk || "Not assessed")}</td><td><span class="status ${hazard.status === "Closed" && hazardClosureReady(hazard) ? "verified" : assuranceStatusClass(hazard.status)}">${esc(hazard.status)}${hazard.status === "Closed" && !hazardClosureReady(hazard) ? " · incomplete" : ""}</span></td><td><button class="mini-btn" title="Update hazard lifecycle" data-edit-assurance="hazard:${esc(hazard.id)}">✎</button></td></tr>`).join("");
  $("#assurance-board").innerHTML = Object.entries(assuranceLabels).filter(([kind]) => kind !== "tests").map(([kind, label]) => `<section class="assurance-record-group"><div class="assurance-group-header"><div><p class="eyebrow">${esc(label)}</p><h3>${state.assurance[kind].length} record${state.assurance[kind].length === 1 ? "" : "s"}</h3></div><button class="button secondary small" data-add-assurance="${kind}">Add</button></div><div class="assurance-record-list">${state.assurance[kind].length ? state.assurance[kind].map(record => `<article class="assurance-record"><div><strong>${esc(record.id)} · ${esc(record.title)}</strong><p>${esc(record.objective || record.description || record.reason || record.scope || record.argument || record.target || record.failureResponse || record.decision || "")}</p><span>${esc(record.owner || record.approver || "")}${record.requirement ? ` · ${esc(record.requirement)}` : ""}${record.evidence ? ` · ${esc(record.evidence)}` : ""}</span></div><div class="assurance-record-actions"><span class="status ${assuranceStatusClass(record.status || record.decision)}">${esc(record.status || record.decision || "Recorded")}</span><div class="row-actions"><button class="mini-btn" title="Edit" data-edit-assurance="${kind}:${esc(record.id)}">✎</button><button class="mini-btn" title="Delete" data-delete-assurance="${kind}:${esc(record.id)}">×</button></div></div></article>`).join("") : '<p class="workflow-empty">No controlled records yet.</p>'}</div></section>`).join("");
  $("#assurance-audit").innerHTML = state.assurance.audit.length ? state.assurance.audit.slice(0, 20).map(entry => `<div class="audit-entry"><time>${esc(new Date(entry.timestamp).toLocaleString())}</time><strong>${esc(entry.action)} ${esc(assuranceLabels[entry.kind] || entry.kind)}</strong><span>${esc(entry.record)}${entry.detail ? ` · ${esc(entry.detail)}` : ""}</span></div>`).join("") : '<p class="workflow-empty">Lifecycle record changes will appear here.</p>';
  renderTestWorkspace();
}

function testOutcome(stepResults) {
  const outcomes = stepResults.map(step => step.outcome);
  if (!outcomes.length || outcomes.every(value => value === "Not run")) return "Not run";
  if (outcomes.includes("Blocked")) return "Blocked";
  if (outcomes.includes("Failed")) return "Failed";
  if (outcomes.some(value => value === "Not run")) return "In progress";
  if (outcomes.every(value => value === "Not applicable")) return "Not applicable";
  return "Passed";
}
function testOutcomeClass(outcome = "") {
  if (outcome === "Passed") return "verified";
  if (["Failed", "Blocked"].includes(outcome)) return "high";
  if (outcome === "In progress") return "planned";
  return "draft";
}
function customFieldControl(field, value: any = "") {
  const required = field.required ? "required" : "";
  const description = field.description ? `<small>${esc(field.description)}</small>` : "";
  let control = `<input name="custom_${esc(field.key)}" value="${esc(value ?? field.defaultValue ?? "")}" ${required} />`;
  if (field.type === "textarea") control = `<textarea name="custom_${esc(field.key)}" ${required}>${esc(value ?? field.defaultValue ?? "")}</textarea>`;
  if (field.type === "number") control = `<input type="number" name="custom_${esc(field.key)}" value="${esc(value ?? field.defaultValue ?? "")}" ${required} />`;
  if (field.type === "date") control = `<input type="date" name="custom_${esc(field.key)}" value="${esc(value ?? field.defaultValue ?? "")}" ${required} />`;
  if (field.type === "checkbox") control = `<input type="checkbox" name="custom_${esc(field.key)}" ${value === true || value === "true" ? "checked" : ""} />`;
  if (field.type === "select") control = `<select name="custom_${esc(field.key)}" ${required}><option value="">Select…</option>${field.options.map(option => `<option ${option === value ? "selected" : ""}>${esc(option)}</option>`).join("")}</select>`;
  return `<label class="${field.type === "textarea" ? "wide" : ""}"><span>${esc(field.label)}</span>${control}${description}</label>`;
}
function customValues(form, fields) {
  const values = {};
  fields.filter(field => field.active !== false).forEach(field => {
    const input = form.elements.namedItem(`custom_${field.key}`) as HTMLInputElement;
    values[field.key] = field.type === "checkbox" ? Boolean(input?.checked) : input?.value || "";
  });
  return values;
}
function filteredTests() {
  const query = ($("#test-search")?.value || "").trim().toLowerCase();
  const status = $("#test-status-filter")?.value || "";
  return state.assurance.tests.filter(test => {
    const latest = latestTestExecution(test);
    const haystack = [test.id, test.title, test.requirement, test.owner].join(" ").toLowerCase();
    return (!query || haystack.includes(query)) && (!status || test.lifecycleStatus === status || (latest?.outcome || "Not run") === status);
  });
}
function renderTestWorkspace() {
  const tests = filteredTests();
  $$(".test-tabs button").forEach(button => {
    const active = button.dataset.testTab === activeTestTab;
    button.classList.toggle("active", active); button.setAttribute("aria-selected", String(active));
  });
  const content = $("#test-workspace-content");
  if (activeTestTab === "cases") {
    content.innerHTML = `<div class="test-case-list">${tests.map(test => {
      const latest = latestTestExecution(test); const outcome = latest?.outcome || "Not run";
      return `<article class="test-case-card"><div class="test-case-main"><div class="test-case-id">${esc(test.id)}</div><div><h4>${esc(test.title)}</h4><p>${esc(test.objective)}</p><div class="test-meta"><span>${esc(test.type)}</span><span>${esc(test.priority)}</span><span>${esc(test.requirement || "No requirement")}</span><span>${test.steps.length} step${test.steps.length === 1 ? "" : "s"}</span></div></div></div><div class="test-case-state"><span class="status ${testOutcomeClass(outcome)}">${esc(outcome)}</span><small>${esc(test.lifecycleStatus)}</small><div class="row-actions"><button class="mini-btn" title="Execute" data-run-test="${esc(test.id)}">▶</button><button class="mini-btn" title="Duplicate" data-duplicate-test="${esc(test.id)}">⧉</button><button class="mini-btn" title="Edit" data-edit-test="${esc(test.id)}">✎</button><button class="mini-btn" title="Delete" data-delete-test="${esc(test.id)}">×</button></div></div></article>`;
    }).join("") || '<p class="workflow-empty">No test cases match the current filters.</p>'}</div>`;
  } else if (activeTestTab === "execute") {
    const ready = tests.filter(test => test.lifecycleStatus === "Ready");
    content.innerHTML = `<div class="execution-queue">${ready.map(test => `<article><div><strong>${esc(test.id)} · ${esc(test.title)}</strong><p>${esc(test.requirement)} · ${test.steps.length} controlled steps · ${esc(test.configuration || "Configuration required")}</p></div><button class="button primary small" data-run-test="${esc(test.id)}">Start execution</button></article>`).join("") || '<p class="workflow-empty">No Ready test cases match the current filters.</p>'}</div>`;
  } else {
    const results = tests.flatMap(test => (test.executions || []).map(execution => ({ test, execution }))).sort((a, b) => String(b.execution.completedAt).localeCompare(String(a.execution.completedAt)));
    content.innerHTML = `<div class="test-results-list">${results.map(({ test, execution }) => `<article><div><strong>${esc(execution.id)} · ${esc(test.title)}</strong><p>${esc(execution.tester || "Unassigned")} · ${esc(execution.configuration || "No configuration")} · ${execution.completedAt ? esc(new Date(execution.completedAt).toLocaleString()) : "Date not recorded"}</p><small>${execution.stepResults.filter(step => step.outcome === "Passed").length}/${execution.stepResults.length} steps passed${execution.overrideRationale ? ` · Override: ${esc(execution.overrideRationale)}` : ""}</small></div><span class="status ${testOutcomeClass(execution.outcome)}">${esc(execution.outcome)}</span></article>`).join("") || '<p class="workflow-empty">No executions have been recorded.</p>'}</div>`;
  }
}
function renderEditedTestSteps() {
  $("#test-step-list").innerHTML = editedTestSteps.map((step, index) => `<div class="test-step-row" data-step-index="${index}"><span class="test-step-number">${index + 1}</span><label><span>Action</span><textarea data-step-field="action">${esc(step.action)}</textarea></label><label><span>Expected result</span><textarea data-step-field="expected">${esc(step.expected)}</textarea></label><div class="test-step-actions"><button type="button" class="mini-btn" data-move-step="${index}:-1" title="Move up">↑</button><button type="button" class="mini-btn" data-move-step="${index}:1" title="Move down">↓</button><button type="button" class="mini-btn" data-remove-step="${index}" title="Remove">×</button></div></div>`).join("");
}
function fillTestCaseForm(test: FeatureRecord = {}) {
  const form = $("#test-case-form"); form.reset();
  form.elements.originalId.value = test.id || "";
  form.elements.requirement.innerHTML = assuranceOptions("requirements", test.requirement);
  form.elements.baseline.innerHTML = assuranceOptions("baselines", test.baseline);
  ["id", "title", "type", "lifecycleStatus", "priority", "requirement", "owner", "automation", "objective", "preconditions", "testData", "configuration", "baseline", "estimatedDuration", "postconditions"].forEach(key => { if (test[key] !== undefined) form.elements[key].value = test[key]; });
  editedTestSteps = structuredClone(test.steps || [{ id: crypto.randomUUID(), action: "", expected: "" }]);
  renderEditedTestSteps();
  $("#test-case-custom-fields").innerHTML = state.assurance.testCaseFields.filter(field => field.active !== false).map(field => customFieldControl(field, test.custom?.[field.key])).join("") || '<p class="workflow-empty wide">No custom case fields configured.</p>';
  $("#test-case-dialog-title").textContent = test.id ? `Edit ${test.id}` : "Add test case";
  $("#test-case-dialog").showModal();
}
function calculateRunPreview() {
  const results = $$("#test-run-steps .test-run-step").map(row => ({ outcome: row.querySelector<HTMLSelectElement>("[data-run-outcome]").value }));
  const calculated = testOutcome(results);
  const override = $("#test-run-form").elements.override.value;
  $("#test-outcome-preview").innerHTML = `<span>Calculated outcome</span><strong class="${testOutcomeClass(override || calculated)}">${esc(override || calculated)}</strong>${override ? `<small>Calculated: ${esc(calculated)}</small>` : ""}`;
  return calculated;
}
function fillTestRunForm(test) {
  if (test.lifecycleStatus !== "Ready") return alert("Only Ready test cases can be executed.");
  const form = $("#test-run-form"); form.reset(); form.elements.testId.value = test.id;
  form.elements.configuration.value = test.configuration || "";
  form.elements.baseline.innerHTML = assuranceOptions("baselines", test.baseline);
  form.elements.evidence.innerHTML = assuranceOptions("evidence");
  form.elements.deviation.innerHTML = assuranceOptions("deviations");
  activeTestRunStartedAt = new Date().toISOString();
  $("#test-run-dialog-title").textContent = `Execute ${test.id}`;
  $("#test-run-context").textContent = `${test.title} · ${test.requirement} · ${test.configuration || "Configuration not set"}`;
  $("#test-run-steps").innerHTML = test.steps.map((step, index) => `<article class="test-run-step" data-step-id="${esc(step.id)}"><div class="test-run-step-heading"><span>${index + 1}</span><div><strong>${esc(step.action)}</strong><p>${esc(step.expected)}</p></div><select data-run-outcome><option>Not run</option><option>Passed</option><option>Failed</option><option>Blocked</option><option>Not applicable</option></select></div><div class="form-grid"><label class="wide"><span>Actual result</span><textarea data-run-actual></textarea></label><label class="wide"><span>Notes</span><textarea data-run-notes></textarea></label><label><span>Evidence</span><select data-run-evidence>${assuranceOptions("evidence")}</select></label><label><span>Deviation</span><select data-run-deviation>${assuranceOptions("deviations")}</select></label></div></article>`).join("");
  $("#test-result-custom-fields").innerHTML = state.assurance.testResultFields.filter(field => field.active !== false).map(field => customFieldControl(field)).join("") || '<p class="workflow-empty wide">No custom result fields configured.</p>';
  calculateRunPreview(); $("#test-run-dialog").showModal();
}
function renderTestFieldManager() {
  const fields = activeTestFieldScope === "case" ? state.assurance.testCaseFields : state.assurance.testResultFields;
  $("#test-fields-form").elements.scope.value = activeTestFieldScope;
  $$(".test-field-tabs button").forEach(button => button.classList.toggle("active", button.dataset.fieldScope === activeTestFieldScope));
  $("#test-field-list").innerHTML = fields.map(field => `<div class="test-field-entry"><div><strong>${esc(field.label)}</strong><span>${esc(field.type)}${field.required ? " · required" : ""}${field.active === false ? " · inactive" : ""}</span></div><button type="button" class="button secondary small" data-toggle-test-field="${esc(field.key)}">${field.active === false ? "Reactivate" : "Deactivate"}</button></div>`).join("") || '<p class="workflow-empty">No custom fields configured.</p>';
}
function assuranceFieldHtml(field, record) {
  const [name, label, kind, values] = field;
  const value = record[name] || "";
  let control;
  if (kind === "textarea") control = `<textarea name="${name}">${esc(value)}</textarea>`;
  else if (kind === "select") control = `<select name="${name}">${values.map(option => `<option ${option === value ? "selected" : ""}>${esc(option)}</option>`).join("")}</select>`;
  else if (["requirements", "components", "hazards", "evidence", "deviations", "baselines", "claims"].includes(kind)) control = `<select name="${name}">${assuranceOptions(kind, value)}</select>`;
  else control = `<input type="${kind === "date" ? "date" : "text"}" name="${name}" value="${esc(value)}" placeholder="${esc(values || "")}" />`;
  return `<label class="${kind === "textarea" ? "wide" : ""}"><span>${esc(label)}</span>${control}</label>`;
}
function fillAssuranceForm(kind = "tests", record: FeatureRecord = {}) {
  const form = $("#assurance-form"); form.reset();
  form.elements.recordType.value = kind; form.elements.recordId.value = record.id || "";
  $("#assurance-record-type").disabled = kind === "hazard" || Boolean(record.id);
  $("#assurance-dialog-title").textContent = record.id ? `Edit ${kind === "hazard" ? "hazard lifecycle" : assuranceLabels[kind]}` : `Add ${assuranceLabels[kind]}`;
  $("#assurance-fields").innerHTML = assuranceSchemas[kind].map(field => assuranceFieldHtml(field, record)).join("");
  if (record.id) $("#assurance-fields").querySelector("[name=id]")?.setAttribute("readonly", "");
  $("#assurance-dialog").showModal();
}

// Application shell: navigation is independent of individual feature renderers.
function showView(name, historyMode: string | false = "push", instanceId = "", phaseId = "") {
  const priorView = activeView();
  if (priorView === "notepad" && notepadDirty) saveNotepad(); else flushActiveEditors();
  const feature = featureById(name) || featureById("overview");
  name = feature.id;
  const instance = instanceId ? activateFeatureInstance(instanceId) : activeFeatureInstance(name);
  if (instance) recordFeatureVisit(instance, phaseId);
  const previous = priorView;
  $$(".view").forEach(view => view.classList.remove("active"));
  $$(".nav-item").forEach(item => item.classList.toggle("active", (item.dataset.view || item.dataset.primaryView || item.dataset.workflowView) === name && (!item.dataset.featureInstance || item.dataset.featureInstance === instance?.id)));
  $(`#${name}-view`).classList.add("active");
  $("#page-title").textContent = instance && ASSIGNABLE_FEATURE_IDS.includes(name) ? instance.name : feature.title;
  $("#page-purpose").textContent = feature.purpose;
  $("#add-fmea-row-btn").hidden = name !== "fmea";
  if (instanceId) feature.render();
  if (historyMode && (historyMode === "replace" || previous !== name)) updateBrowserLocation(activeWorkspace().id, name, historyMode);
  renderNavigation();
  closeMobileNavigation();
}

function notePlainDocument(text = "") {
  return { type: "doc", content: [{ type: "paragraph", ...(text ? { content: [{ type: "text", text }] } : {}) }] };
}
function renderNotepadPalettes() {
  const render = (selector, colors, kind) => {
    const target = $(selector); if (!target) return;
    const recent = state.notepad.recentColors?.[kind] || [];
    const palette = [...new Set([...recent, ...colors])];
    const signature = palette.join(":"); if (target.dataset.paletteSignature === signature) return;
    target.dataset.paletteSignature = signature;
    target.innerHTML = palette.map(color => `<button class="note-swatch" type="button" data-note-colour="${kind}" data-color="${esc(color)}" style="background:${color || "transparent"}" aria-label="${color || "No colour"}"></button>`).join("");
  };
  render("#notepad-text-palette", NOTE_TEXT_COLORS, "text");
  render("#notepad-highlight-palette", NOTE_HIGHLIGHT_COLORS, "highlight");
}
function renderNotepadDocumentStatus(snapshot = engineeringNotesEditor?.snapshot()) {
  if (!snapshot) return;
  $("#notepad-page-total").textContent = String(snapshot.pageCount);
  $("#notepad-word-count").textContent = `${snapshot.wordCount} word${snapshot.wordCount === 1 ? "" : "s"}`;
  const pages = snapshot.document.content || [];
  const list = $("#notepad-page-list");
  const previousId = $<HTMLElement>(".notepad-page-link.active", list)?.dataset.notePageTarget || "";
  const pageIds = pages.map((item, index) => String(item.attrs?.id || index));
  const existingIds = $$<HTMLElement>(".notepad-page-link", list).map(item => String(item.dataset.notePageTarget || ""));
  if (pageIds.join("\u0000") !== existingIds.join("\u0000")) {
    list.innerHTML = pages.map((item, index) => `<button class="notepad-page-link" type="button" data-note-page-target="${esc(item.attrs?.id || String(index))}" aria-label="Go to page ${index + 1}"><span>Page</span><strong>${index + 1}</strong></button>`).join("");
  }
  let current = Math.max(0, pageIds.indexOf(previousId));
  if (!previousId || !pageIds.includes(previousId)) {
    const scroller = $("#notepad-editor-scroll"); const bounds = scroller.getBoundingClientRect(); let distance = Infinity;
    $$<HTMLElement>(".note-page", scroller).forEach((item, index) => { const next = Math.abs(item.getBoundingClientRect().top - bounds.top - 12); if (next < distance) { distance = next; current = index; } });
  }
  $$(".notepad-page-link", list).forEach((item, index) => { item.classList.toggle("active", index === current); item.setAttribute("aria-current", index === current ? "page" : "false"); });
  $("#notepad-current-page").textContent = `Page ${current + 1} of ${snapshot.pageCount}`;
}
function refreshNotepadToolbarState() {
  const editor = engineeringNotesEditor?.editor; if (!editor) return;
  const active = { bold: "bold", italic: "italic", underline: "underline", strike: "strike", bulletList: "bulletList", orderedList: "orderedList" };
  Object.entries(active).forEach(([command, mark]) => {
    const button = $<HTMLButtonElement>(`#notepad-toolbar [data-note-command="${command}"]`);
    const pressed = editor.isActive(mark);
    button?.classList.toggle("is-active", pressed);
    button?.setAttribute("aria-pressed", String(pressed));
  });
  const block = editor.isActive("heading", { level: 1 }) ? "1" : editor.isActive("heading", { level: 2 }) ? "2" : editor.isActive("heading", { level: 3 }) ? "3" : "paragraph";
  $<HTMLSelectElement>("#notepad-style").value = block;
  const textStyle = editor.getAttributes("textStyle");
  const font = String(textStyle.fontFamily || "").replace(/^['"]|['"]$/g, "");
  if (["Manrope", "Arial", "Georgia", "DM Mono"].includes(font)) $<HTMLSelectElement>("#notepad-font-family").value = font;
  const size = String(textStyle.fontSize || "").replace(/pt$/i, "");
  if (["9", "10", "11", "12", "14", "18", "24", "32"].includes(size)) $<HTMLSelectElement>("#notepad-font-size").value = size;
  const spacing = String(textStyle.lineHeight || "");
  if (["1", "1.15", "1.5", "2"].includes(spacing)) $<HTMLSelectElement>("#notepad-line-height").value = spacing;
  const alignment = String((editor.isActive("heading") ? editor.getAttributes("heading") : editor.getAttributes("paragraph")).textAlign || "left");
  $$<HTMLButtonElement>('#notepad-toolbar [data-note-command="align"]').forEach(button => {
    const pressed = button.dataset.value === alignment;
    button.classList.toggle("is-active", pressed); button.setAttribute("aria-pressed", String(pressed));
  });
  const textColor = String(textStyle.color || "#172033");
  const highlightColor = String(editor.getAttributes("highlight").color || "transparent");
  $<HTMLElement>(".note-colour-indicator.text").style.background = textColor;
  $<HTMLElement>(".note-colour-indicator.highlight").style.background = highlightColor;
}
function initializeEngineeringNotesEditor(force = false) {
  const instance = activeFeatureInstance("notepad");
  const instanceId = instance?.id || "shared-notes";
  const normalized = normalizeEngineeringNotepad(state.notepad);
  state.notepad = normalized;
  if (!engineeringNotesEditor) {
    suppressNotesEditorChange = true;
    engineeringNotesEditor = new EngineeringNotesEditor({
      element: $("#notepad-editor"), data: normalized, project: activeWorkspace()?.name || "", documentTitle: instance?.name || "Engineering notes",
      resolveAsset: async id => {
        const asset = await projectRepository?.getAsset(id);
        return asset ? URL.createObjectURL(asset.blob) : undefined;
      },
      onChange: snapshot => {
        state.notepad.document = snapshot.document; state.notepad.html = snapshot.html;
        renderNotepadDocumentStatus(snapshot); refreshNotepadToolbarState();
        if (!suppressNotesEditorChange) scheduleNotepadSave();
      }
    });
    engineeringNotesEditor.editor.on("selectionUpdate", refreshNotepadToolbarState);
    activeNotesInstanceId = instanceId;
    queueMicrotask(() => { suppressNotesEditorChange = false; setNotepadSaveState(false); });
  } else if (force || activeNotesInstanceId !== instanceId) {
    suppressNotesEditorChange = true;
    engineeringNotesEditor.load(normalized, activeWorkspace()?.name || "", instance?.name || "Engineering notes");
    activeNotesInstanceId = instanceId;
    queueMicrotask(() => { suppressNotesEditorChange = false; setNotepadSaveState(false); });
  }
  engineeringNotesEditor.setContext(activeWorkspace()?.name || "", instance?.name || "Engineering notes");
  engineeringNotesEditor.applyPageSetup(normalized.pageSetup, false);
  renderNotepadDocumentStatus(); renderNotepadPalettes(); refreshNotepadToolbarState();
  const zoom = Math.round(normalized.pageSetup.zoom * 100);
  $<HTMLInputElement>("#notepad-zoom").value = String(zoom); $("#notepad-zoom-output").textContent = `${zoom}%`;
}
function renderNotepad() {
  initializeEngineeringNotesEditor();
  $("#brainstorm-type").value = state.notepad.brainstormType;
  const columns = brainstormColumns[state.notepad.brainstormType];
  $("#brainstorm-head").innerHTML = `<tr>${columns.map(([, label]) => `<th>${esc(label)}</th>`).join("")}<th></th></tr>`;
  $("#brainstorm-body").innerHTML = currentBrainstormRows().map(row => `<tr data-brainstorm-row="${row.id}">
    ${columns.map(([field]) => `<td><input value="${esc(row[field] || "")}" data-brainstorm-field="${field}" /></td>`).join("")}
    <td><button class="mini-btn" type="button" data-delete-brainstorm="${row.id}" title="Delete">×</button></td>
  </tr>`).join("");
}

// Overview feature.
function renderMetrics() {
  const sum = state.fmea.reduce((total, row) => total + rpn(row), 0);
  $("#hero-score").textContent = sum;
  const metrics = [
    [state.fmea.length, "Failure modes", "≡"], [state.hazards.length, "Hazards catalogued", "◇"],
    [state.requirements.length, "Safety requirements", "✓"], [state.components.length, "Architecture components", "⌘"]
  ];
  $("#metrics").innerHTML = metrics.map(([count, label, icon]) => `<div class="metric"><div class="metric-top"><strong>${count}</strong><span class="metric-icon">${icon}</span></div><p>${label}</p></div>`).join("");
  $("#priority-list").innerHTML = [...state.fmea].sort((a, b) => rpn(b) - rpn(a)).slice(0, 4).map(row => {
    const score = rpn(row);
    return `<div class="priority-row"><div><strong>${esc(row.failureMode)}</strong><span>${esc(named("components", row.component))}</span></div><div class="risk-bar"><i style="width:${Math.min(score / 1.3, 100)}%"></i></div><div class="score"><strong>${score}</strong><span>RPN</span></div></div>`;
  }).join("");
  const linkedHazards = new Set(state.fmea.map(x => x.hazard).filter(Boolean)).size;
  const verified = state.requirements.filter(x => x.status === "Verified").length;
  const coverage = [
    ["Hazards linked to FMEA", state.hazards.length ? Math.round(linkedHazards / state.hazards.length * 100) : 0],
    ["Requirements verified", state.requirements.length ? Math.round(verified / state.requirements.length * 100) : 0],
    ["Components analyzed", state.components.length ? Math.round(new Set(state.fmea.map(x => x.component)).size / state.components.length * 100) : 0]
  ];
  $("#coverage-list").innerHTML = coverage.map(([label, value]) => `<div class="coverage-row"><div class="coverage-label"><span>${label}</span><strong>${value}%</strong></div><div class="coverage-track"><i style="width:${value}%"></i></div></div>`).join("");
  $("#overview-components").innerHTML = state.components.map(x => `<span class="component-chip">${esc(x.name)}</span>`).join("");
}

// FMEA feature.
function renderFmea() {
  const query = $("#fmea-search").value.toLowerCase();
  const filtered = state.fmea.filter(row => Object.values(row).join(" ").toLowerCase().includes(query) || named("hazards", row.hazard).toLowerCase().includes(query));
  $("#fmea-count").textContent = filtered.length;
  $("#fmea-head").innerHTML = `<tr><th>Component</th><th>Failure mode</th><th>Potential effect</th><th>Reference</th><th>S</th><th>O</th><th>D</th><th>RPN</th>${state.customColumns.map(x => `<th>${esc(x.label)}</th>`).join("")}<th></th></tr>`;
  $("#fmea-body").innerHTML = filtered.map(row => `<tr>
    <td><strong>${esc(row.component)}</strong><span class="subtext">${esc(named("components", row.component))}</span></td>
    <td><strong>${esc(row.failureMode)}</strong><span class="subtext">${esc(row.action || "No recommended action")}</span></td>
    <td>${esc(row.effect)}</td>
    <td><strong>${esc(row.hazard || "—")}</strong><span class="subtext">${esc(named("hazards", row.hazard))}<br>${esc(named("situations", row.situation))}</span></td>
    <td>${row.severity}</td><td>${row.occurrence}</td><td>${row.detection}</td>
    <td><span class="risk-score ${riskClass(rpn(row))}">${rpn(row)}</span></td>
    ${state.customColumns.map(x => `<td>${esc(row.custom?.[x.key] || "—")}</td>`).join("")}
    <td><div class="row-actions"><button class="mini-btn" title="Edit" data-edit-row="${row.id}">✎</button><button class="mini-btn" title="Delete" data-delete-row="${row.id}">×</button></div></td>
  </tr>`).join("");
}

// Hazard and operational-situation catalogue feature.
function renderCatalog(group) {
  $(`#${group}-grid`).innerHTML = state[group].map(item => {
    const links = group === "hazards" ? state.fmea.filter(x => x.hazard === item.id).length + state.requirements.filter(x => x.hazard === item.id).length + state.hara.filter(x => x.hazard === item.id).length + state.silAssessments.filter(x => x.hazard === item.id).length : state.fmea.filter(x => x.situation === item.id).length + state.hara.filter(x => x.situation === item.id).length + state.silAssessments.filter(x => x.situation === item.id).length;
    return `<article class="catalog-card"><div class="catalog-card-top"><span class="catalog-id">${esc(item.id)}</span><span class="category">${esc(item.category)}</span></div><h3>${esc(item.name)}</h3><p>${esc(item.description)}</p><div class="catalog-footer"><span>${links} linked reference${links === 1 ? "" : "s"}</span><button class="mini-btn" data-delete-catalog="${group}:${item.id}" title="Delete">×</button></div></article>`;
  }).join("");
}

// AMR SIL assessment feature.
function renderSil() {
  $("#sil-count").textContent = state.silAssessments.length;
  $("#sil-summary").innerHTML = ["No SIL", "SIL 1", "SIL 2", "SIL 3", "SIL 4"].map(sil => `<div class="hara-stat"><strong>${state.silAssessments.filter(row => deriveSil(row.consequence, row.frequency, row.avoidance, row.demand) === sil).length}</strong><span>${sil} functions</span></div>`).join("");
  $("#sil-body").innerHTML = state.silAssessments.map(row => {
    const sil = deriveSil(row.consequence, row.frequency, row.avoidance, row.demand);
    return `<tr>
      <td><strong>${esc(row.assessmentId)} · ${esc(row.safetyFunction)}</strong><span class="subtext">${esc(row.hazardousEvent)}</span></td>
      <td><strong>${esc(row.hazard)} · ${esc(named("hazards", row.hazard))}</strong><span class="subtext">${esc(row.situation)} · ${esc(named("situations", row.situation))}</span></td>
      <td><strong>${esc(row.consequence)} / ${esc(row.frequency)} / ${esc(row.avoidance)} / ${esc(row.demand)}</strong></td>
      <td><span class="asil ${silClass(sil)}">${esc(sil)}</span></td><td>${esc(row.safeState || "TBD")}</td><td>${esc(row.evidence || "TBD")}</td>
      <td><div class="row-actions"><button class="mini-btn" title="Edit" data-edit-sil="${row.id}">✎</button><button class="mini-btn" title="Delete" data-delete-sil="${row.id}">×</button></div></td>
    </tr>`;
  }).join("");
}

// Quantitative safety feature.
function renderQuantitative() {
  const quant = state.quantitative; const totals = quantitativeTotals(); const result = quantitativeValue(totals); const band = silBands[quant.mode][quant.targetSil]; const meets = quantitativeMeetsTarget(result);
  $("#quant-function").value = quant.safetyFunction; $("#quant-target").value = quant.targetSil; $("#quant-mode").value = quant.mode; $("#quant-architecture").value = quant.architecture;
  $("#quant-count").textContent = quant.components.length;
  $("#quant-results").innerHTML = [
    ["λ total", scientific(totals.lambdaTotal), "Combined random failure rate / h"],
    ["λ dangerous", scientific(totals.lambdaDangerous), "Before diagnostic coverage / h"],
    ["λ residual dangerous", scientific(totals.residualDangerous), "Residual dangerous failure rate / h"],
    [quant.mode === "low" ? "PFDavg" : "PFH", scientific(result), quant.mode === "low" ? "Average probability of failure on demand" : "Probability of dangerous failure per hour"]
  ].map(([label, value, note]) => `<div class="quant-result"><span>${label}</span><strong>${value}</strong><small>${note}</small></div>`).join("");
  const highIntegrity = Number(quant.targetSil.slice(-1)) >= 3;
  const redundant = quant.architecture === "1oo2" || quant.components.some(row => Number(row.channels) === 2);
  const recommendation = !meets ? "The random-hardware estimate does not meet the selected target band. Review diagnostics, component rates, proof-test interval, and redundant architecture options." : highIntegrity && !redundant ? "The numerical estimate is within the selected band, but the high target SIL needs an explicit redundant-architecture review. Evaluate hardware fault tolerance, safe failure fraction, independence, and common-cause failures." : "The numerical estimate is within the selected target band. Continue with architectural constraints, common-cause analysis, systematic capability, and validation evidence.";
  $("#quant-guidance").innerHTML = `<div class="card-header"><div><p class="eyebrow">Architecture guidance</p><h3>${meets ? "Target band check passed" : "Target band check needs attention"}</h3></div><span class="status ${meets ? "verified" : "draft"}">${esc(quant.targetSil)}</span></div><p>${esc(recommendation)}</p><span class="requirement-meta">Selected band: ${scientific(band[0])} ≤ ${quant.mode === "low" ? "PFDavg" : "PFH"} &lt; ${scientific(band[1])} · Architecture: ${esc(quant.architecture)}</span>`;
  $("#quant-body").innerHTML = quant.components.map(row => {
    const rates = componentRates(row);
    return `<tr><td><strong>${esc(row.component)} · ${esc(named("components", row.component))}</strong><span class="subtext">${esc(row.role)}</span></td><td>${scientific(row.lambdaTotal)}</td><td>${Number(row.dangerousFraction).toFixed(2)}</td><td>${scientific(rates.lambdaDangerous)}</td><td>${(Number(row.diagnosticCoverage) * 100).toFixed(1)}%</td><td>${scientific(rates.residualDangerous)}</td><td>${Number(row.proofTestHours).toLocaleString()} h</td><td>${Number(row.channels) === 2 ? `2 · β ${Number(row.beta).toFixed(2)}` : "1"}</td><td><div class="row-actions"><button class="mini-btn" title="Edit" data-edit-quant="${row.id}">✎</button><button class="mini-btn" title="Delete" data-delete-quant="${row.id}">×</button></div></td></tr>`;
  }).join("");
}

// FMEDA feature.
function renderFmeda() {
  const labels = { safe: "Safe · λS", dangerous_detected: "Dangerous detected · λDD", dangerous_undetected: "Dangerous undetected · λDU", no_effect: "No effect · λNE" };
  $("#constant-list").innerHTML = state.fmeda.constants.map(item => `<div class="constant-entry"><div><strong>${esc(item.symbol)}</strong><span>${esc(item.description)}</span></div><code>${scientific(item.value)}</code><button class="mini-btn" title="Delete" data-delete-constant="${esc(item.symbol)}">×</button></div>`).join("");
  let totals;
  try { totals = fmedaTotals(); } catch (error) { totals = { safe: 0, dangerous_detected: 0, dangerous_undetected: 0, total: 0, diagnosticCoverage: 0, safeFailureFraction: 0 }; }
  $("#fmeda-count").textContent = state.fmeda.rows.length;
  $("#fmeda-summary").innerHTML = [
    ["λS", scientific(totals.safe), "Safe failures / h"], ["λDD", scientific(totals.dangerous_detected), "Detected dangerous / h"], ["λDU", scientific(totals.dangerous_undetected), "Undetected dangerous / h"],
    ["DC", `${(totals.diagnosticCoverage * 100).toFixed(1)}%`, "Dangerous detected / dangerous total"], ["SFF", `${(totals.safeFailureFraction * 100).toFixed(1)}%`, "(λS + λDD) / λ total"]
  ].map(([label, value, note]) => `<div class="fmeda-summary-row"><span>${label}</span><strong>${value}</strong><small>${note}</small></div>`).join("");
  $("#fmeda-body").innerHTML = state.fmeda.rows.map(row => {
    let value; let error = "";
    try { value = scientific(evaluateExpression(row.expression)); } catch (issue) { value = "Invalid"; error = issue.message; }
    return `<tr><td><strong>${esc(row.component)} · ${esc(named("components", row.component))}</strong></td><td>${esc(row.failureMode)}</td><td>${esc(row.localEffect)}</td><td>${esc(row.endEffect)}</td><td><span class="category">${esc(labels[row.classification])}</span></td><td>${esc(row.diagnostic || "—")}</td><td><code>${esc(row.expression)}</code>${error ? `<span class="subtext">${esc(error)}</span>` : ""}</td><td><strong>${esc(value)}</strong></td><td><div class="row-actions"><button class="mini-btn" title="Edit" data-edit-fmeda="${row.id}">✎</button><button class="mini-btn" title="Delete" data-delete-fmeda="${row.id}">×</button></div></td></tr>`;
  }).join("");
}

function renderFaultTreeLineNumbers(errorLine?: number) {
  const source = $("#fault-tree-source") as HTMLTextAreaElement;
  const gutter = $("#fault-tree-line-numbers") as HTMLElement;
  const lineCount = Math.max(1, source.value.split(/\r?\n/).length);
  gutter.innerHTML = Array.from({ length: lineCount }, (_, index) => `<span${index + 1 === errorLine ? ' class="error"' : ""}>${index + 1}</span>`).join("");
  gutter.style.width = `${Math.max(3, String(lineCount).length + 1.4)}ch`;
  gutter.scrollTop = source.scrollTop;
}
function focusFaultTreeLine(line: number) {
  if (!Number.isInteger(line) || line < 1) return;
  // Parser diagnostics use canonical-source line numbers. Restore that source before
  // navigating so the highlighted line is always the actual failing statement.
  if (faultTreeEditorLayer !== "All") {
    commitFaultTreeEditorDraft();
    state.faultTree.activeLayer = "All";
    faultTreeEditorLayer = "All";
    persistState();
    renderFaultTree();
  }
  const editor = $("#fault-tree-source") as HTMLTextAreaElement;
  const lines = editor.value.split(/\r?\n/);
  const start = lines.slice(0, line - 1).reduce((offset, text) => offset + text.length + 1, 0);
  const end = start + (lines[line - 1] || "").length;
  const lineHeight = Number.parseFloat(getComputedStyle(editor).lineHeight) || 19;
  editor.focus(); editor.setSelectionRange(start, end);
  editor.scrollTop = Math.max(0, (line - 2) * lineHeight);
  renderFaultTreeLineNumbers(line);
}
function renderFaultTree() {
  const editor = $("#fault-tree-source") as HTMLTextAreaElement;
  const editorDsl = faultTreeEditorLayer === "All" ? state.faultTree.dsl : filteredFaultTreeDsl(state.faultTree.dsl, faultTreeEditorLayer);
  if (document.activeElement !== editor) editor.value = editorDsl;
  const status = $("#fault-tree-status");
  const canvas = $("#fault-tree-canvas");
  const analysis = $("#fault-tree-analysis");
  const layers = $("#fault-tree-layer") as HTMLSelectElement;
  const layerCount = $("#fault-tree-layer-count") as HTMLInputElement;
  renderFaultTreeLineNumbers();
  try {
    function getGateSvg(gate) {
      const t = String(gate || "").toUpperCase();
      if (t.startsWith("KOFN")) return `<svg width="36" height="24" viewBox="0 0 36 24" xmlns="http://www.w3.org/2000/svg"><rect x="0" y="4" width="30" height="16" rx="3" fill="none" stroke="currentColor"/><text x="6" y="16" font-size="10" fill="currentColor">${esc(t)}</text></svg>`;
      if (t === "AND") return `<svg width="36" height="24" viewBox="0 0 36 24" xmlns="http://www.w3.org/2000/svg"><path d="M0 4 H18 A12 12 0 0 1 18 20 H0 Z" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>`;
      if (t === "OR") return `<svg width="36" height="24" viewBox="0 0 36 24" xmlns="http://www.w3.org/2000/svg"><path d="M0 4 Q12 12 0 20 Q18 12 36 12 Q18 12 0 4 Z" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>`;
      if (t === "NOT") return `<svg width="36" height="24" viewBox="0 0 36 24" xmlns="http://www.w3.org/2000/svg"><path d="M2 4 L28 12 L2 20 Z" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="32" cy="12" r="2" fill="none" stroke="currentColor"/></svg>`;
      if (t === "NAND") return `<svg width="36" height="24" viewBox="0 0 36 24" xmlns="http://www.w3.org/2000/svg"><path d="M0 4 H18 A12 12 0 0 1 18 20 H0 Z" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="28" cy="12" r="2" fill="none" stroke="currentColor"/></svg>`;
      if (t === "NOR") return `<svg width="36" height="24" viewBox="0 0 36 24" xmlns="http://www.w3.org/2000/svg"><path d="M0 4 Q12 12 0 20 Q18 12 36 12 Q18 12 0 4 Z" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="34" cy="12" r="2" fill="none" stroke="currentColor"/></svg>`;
      if (t === "XOR") return `<svg width="36" height="24" viewBox="0 0 36 24" xmlns="http://www.w3.org/2000/svg"><path d="M2 4 Q12 12 2 20" fill="none" stroke="currentColor" stroke-width="1"/><path d="M0 4 Q12 12 0 20 Q18 12 36 12 Q18 12 0 4 Z" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>`;
      return `<svg width="36" height="24" viewBox="0 0 36 24" xmlns="http://www.w3.org/2000/svg"><rect x="2" y="4" width="30" height="16" rx="3" fill="none" stroke="currentColor"/></svg>`;
    }
    // The canvas and analysis always use the complete model. A layer is an editor/review
    // filter, not a separate incomplete fault tree.
    const model = parseFaultTreeDsl(state.faultTree.dsl);
    const cut = faultTreeCutSets(model);
    const searchInput = $("#fault-tree-search") as HTMLInputElement;
    searchInput.value = faultTreeSearch;
    const query = faultTreeSearch.trim().toLowerCase();
    const matchesNode = (node: FaultTreeNode) => !query || [node.id, node.label, node.component, node.layer].some(value => String(value || "").toLowerCase().includes(query));
    const configuredLayers = configuredFaultTreeLayers();
    layerCount.value = String(state.faultTree.layerCount);
    if (!["All", ...configuredLayers].includes(state.faultTree.activeLayer)) state.faultTree.activeLayer = "All";
    layers.innerHTML = ["All", ...configuredLayers].map(layer => `<option value="${esc(layer)}" ${layer === state.faultTree.activeLayer ? "selected" : ""}>${layer === "All" ? "All layers" : esc(layer)}</option>`).join("");
    status.className = "render-status success"; status.textContent = `${model.nodes.size} nodes · ${cut.sets.length} minimal cut set${cut.sets.length === 1 ? "" : "s"}`;
    const allLayers = state.faultTree.activeLayer === "All";
    const inSelectedLayer = (id: string) => allLayers || model.nodes.get(id)?.layer === state.faultTree.activeLayer;
    const rootIds = allLayers ? [model.top] : [...model.nodes.values()]
      .filter(node => node.layer === state.faultTree.activeLayer)
      .filter(node => node.id === model.top || ![...model.nodes.values()].some(parent => parent.layer === state.faultTree.activeLayer && parent.children.includes(node.id)))
      .map(node => node.id);
    type LayoutBranch = { id: string; depth: number; children: LayoutBranch[]; x: number; y: number };
    const matchesBranch = (id: string): boolean => {
      const node = model.nodes.get(id)!;
      return inSelectedLayer(id) && (matchesNode(node) || node.children.some(child => inSelectedLayer(child) && matchesBranch(child)));
    };
    const visible = (id: string) => inSelectedLayer(id) && matchesBranch(id);
    function branchFor(id: string, depth = 0): LayoutBranch | null {
      if (!visible(id)) return null;
      const node = model.nodes.get(id)!;
      return { id, depth, children: node.children.map(child => branchFor(child, depth + 1)).filter(Boolean) as LayoutBranch[], x: 0, y: 0 };
    }
    const branches = rootIds.map(id => branchFor(id)).filter(Boolean) as LayoutBranch[];
    let cursor = 140; let maxDepth = 0;
    function place(branch: LayoutBranch) {
      maxDepth = Math.max(maxDepth, branch.depth);
      if (!branch.children.length) { branch.x = cursor; cursor += 250; }
      else { branch.children.forEach(place); branch.x = (branch.children[0].x + branch.children[branch.children.length - 1].x) / 2; }
      branch.y = 34 + branch.depth * 176;
    }
    branches.forEach(branch => { place(branch); cursor += 80; });
    function drawConnectors(branch: LayoutBranch): string {
      const paths = branch.children.map(child => {
        const joinY = branch.y + 132 + Math.max(20, (child.y - branch.y - 132) / 2);
        return `<path d="M ${branch.x} ${branch.y + 132} V ${joinY} H ${child.x} V ${child.y}"/>${drawConnectors(child)}`;
      });
      return paths.join("");
    }
    function drawNode(branch: LayoutBranch): string {
      const node = model.nodes.get(branch.id)!;
      const gate = node.kind === "basic" ? "BASIC EVENT" : node.gate || "GATE";
      return `<article class="fault-node ${node.kind} ${matchesNode(node) && query ? "search-match" : ""}" style="left:${branch.x}px;top:${branch.y}px">
        <div class="fault-node-card"><span class="fault-gate">${getGateSvg(gate)}</span><span class="fault-gate-label">${esc(gate)}</span><strong>${esc(node.id)}</strong><p>${esc(node.label)}</p>${node.component ? `<small>Component: ${esc(node.component)} · ${esc(named("components", node.component))}</small>` : ""}<small>${esc(node.layer)}</small></div>
      </article>${branch.children.map(drawNode).join("")}`;
    }
    if (!branches.length) canvas.innerHTML = `<p class="standards-note">No nodes are assigned to ${esc(state.faultTree.activeLayer)}. Add or move nodes with the builder.</p>`;
    else {
      const width = Math.max(760, cursor + 120); const height = Math.max(250, 190 + maxDepth * 176);
      const zoomedWidth = Math.ceil(width * faultTreeZoom); const zoomedHeight = Math.ceil(height * faultTreeZoom);
      canvas.innerHTML = `<div class="fault-tree-viewport" style="width:${zoomedWidth}px;height:${zoomedHeight}px"><div class="fault-tree-layout" style="width:${width}px;height:${height}px;transform:scale(${faultTreeZoom})"><svg class="fault-tree-connectors" id="fault-tree-connectors" width="${width}" height="${height}" aria-hidden="true">${branches.map(drawConnectors).join("")}</svg>${branches.map(drawNode).join("")}</div></div>`;
    }
    $("#fault-tree-zoom-value").textContent = `${Math.round(faultTreeZoom * 100)}%`;
    const selectedCuts = query ? cut.sets.filter(set => set.some(id => matchesNode(model.nodes.get(id)!))) : cut.sets;
    const orderCounts = new Map<number, number>(); const participation = new Map<string, { count: number; score: number }>();
    selectedCuts.forEach(set => {
      orderCounts.set(set.length, (orderCounts.get(set.length) || 0) + 1);
      set.forEach(id => { const item = participation.get(id) || { count: 0, score: 0 }; item.count += 1; item.score += 1 / set.length; participation.set(id, item); });
    });
    const singletonCuts = selectedCuts.filter(set => set.length === 1);
    const priorityEvents = [...participation.entries()].sort(([, left], [, right]) => right.score - left.score || right.count - left.count).slice(0, 5);
    const visibleCuts = faultTreeCutSetLimit === 0 ? selectedCuts : selectedCuts.slice(0, faultTreeCutSetLimit);
    const cutRows = visibleCuts.map((set, index) => `<tr><td>${index + 1}</td><td>${set.map(id => `<code>${esc(id)}</code>`).join(" + ")}</td><td>${set.map(id => esc(model.nodes.get(id)?.label || id)).join("; ")}</td></tr>`).join("");
    const orderSummary = [...orderCounts.entries()].sort(([left], [right]) => left - right).map(([order, count]) => `${count} × order ${order}`).join(" · ") || "No coherent cut sets";
    analysis.innerHTML = `<div class="fault-analysis-grid">
      <section><h3>Qualitative result</h3><p>${cut.nonCoherent ? "Non-coherent gates such as NOT, NAND, NOR, or XOR are present. Minimal cut sets are not valid for the complete top event; use a dedicated Boolean/probabilistic analysis." : `Minimal cut sets are reduced so supersets are removed. ${selectedCuts.length}${query ? ` of ${cut.sets.length}` : ""} cut sets shown by the current filter.`}</p><p class="subtext">Order profile: ${esc(orderSummary)}.</p></section>
      <section><h3>Review priorities</h3><p>${singletonCuts.length ? `${singletonCuts.length} single-point failure${singletonCuts.length === 1 ? "" : "s"} identified: ${singletonCuts.map(set => esc(set[0])).join(", ")}.` : "No order-1 minimal cut sets in the current result."}</p><p class="subtext">Top-event participation: ${priorityEvents.length ? priorityEvents.map(([id, item]) => `${esc(id)} (${item.count})`).join(", ") : "No events to rank."}</p></section>
    </div><div class="fault-cut-controls"><label>Visible rows <select id="fault-tree-cutset-limit"><option value="10" ${faultTreeCutSetLimit === 10 ? "selected" : ""}>10</option><option value="25" ${faultTreeCutSetLimit === 25 ? "selected" : ""}>25</option><option value="50" ${faultTreeCutSetLimit === 50 ? "selected" : ""}>50</option><option value="100" ${faultTreeCutSetLimit === 100 ? "selected" : ""}>100</option><option value="0" ${faultTreeCutSetLimit === 0 ? "selected" : ""}>All</option></select></label><span>${visibleCuts.length} of ${selectedCuts.length} cut sets visible</span></div><div class="table-scroll"><table class="fault-cut-table"><thead><tr><th>#</th><th>Minimal cut set</th><th>Basic event descriptions</th></tr></thead><tbody>${cutRows || '<tr><td colspan="3">No coherent cut sets available for this top event.</td></tr>'}</tbody></table></div>`;
  } catch (error) {
    const line = Number(String(error.message || "").match(/line\s+(\d+)/i)?.[1]);
    renderFaultTreeLineNumbers(Number.isFinite(line) ? line : undefined);
    status.className = "render-status error"; status.textContent = "FTA model error";
    canvas.innerHTML = `<p>${esc(error.message)}</p>`;
    analysis.innerHTML = `<p class="standards-note">${esc(error.message)}${Number.isFinite(line) ? ` <button class="text-btn" type="button" data-fault-tree-go-to-line="${line}">Go to line ${line}</button>` : ""}</p>`;
  }
}

// ISO 26262 HARA and safety-goal feature.
function renderHara() {
  const customFields = (state.haraTemplate?.fields || []).filter(field => !field.archived && field.visible !== false);
  $("#hara-head").innerHTML = `<tr><th>Event</th><th>Hazard and situation</th><th>Malfunction</th><th>S</th><th>E</th><th>C</th><th>ASIL</th><th>Safety goal</th>${customFields.map(field => `<th title="${esc(field.helpText || field.label)}">${esc(field.label)}</th>`).join("")}<th>Actions</th></tr>`;
  $("#hara-count").textContent = state.hara.length;
  $("#hara-summary").innerHTML = ["QM", "ASIL A", "ASIL B", "ASIL C", "ASIL D"].map(asil => `<div class="hara-stat"><strong>${state.hara.filter(row => deriveAsil(row.severity, row.exposure, row.controllability) === asil).length}</strong><span>${asil} events</span></div>`).join("");
  $("#hara-body").innerHTML = state.hara.map(row => {
    const asil = deriveAsil(row.severity, row.exposure, row.controllability);
    return `<tr>
      <td><strong>${esc(row.eventId)}</strong><span class="subtext">${esc(row.consequence)}</span></td>
      <td><strong>${esc(row.hazard)} · ${esc(named("hazards", row.hazard))}</strong><span class="subtext">${esc(row.situation)} · ${esc(named("situations", row.situation))}</span></td>
      <td>${esc(row.malfunction)}</td><td>${esc(row.severity)}</td><td>${esc(row.exposure)}</td><td>${esc(row.controllability)}</td>
      <td><span class="asil ${asilClass(asil)}">${esc(asil)}</span></td><td>${esc(row.safetyGoal || "—")}<span class="subtext">${esc(goalBy(row.safetyGoal)?.text || "Not linked")}</span></td>
      ${customFields.map(field => `<td>${formatHaraCustomValue(field, row.custom?.[field.key])}</td>`).join("")}
      <td><div class="row-actions"><button class="mini-btn" title="Edit" data-edit-hara="${row.id}">✎</button><button class="mini-btn" title="Delete" data-delete-hara="${row.id}">×</button></div></td>
    </tr>`;
  }).join("");
  $("#goal-list").innerHTML = state.safetyGoals.map(goal => {
    const links = state.hara.filter(row => row.safetyGoal === goal.id);
    return `<article class="requirement"><span class="requirement-id">${esc(goal.id)}</span><div><p>${esc(goal.text)}</p><span class="requirement-meta">Safe state: ${esc(goal.safeState || "TBD")} &nbsp; / &nbsp; FTTI: ${esc(goal.ftti || "TBD")}</span><div class="goal-links">${links.length ? `Hazardous events: ${links.map(row => esc(row.eventId)).join(", ")}` : "No hazardous events linked"}</div></div><div class="req-side"><span class="asil ${asilClass(goal.asil)}">${esc(goal.asil)}</span><div class="row-actions"><button class="mini-btn" title="Edit" data-edit-goal="${esc(goal.id)}">✎</button><button class="mini-btn" title="Delete" data-delete-goal="${esc(goal.id)}">×</button></div></div></article>`;
  }).join("");
}

// Safety requirements feature.
function renderRequirements() {
  $("#requirement-list").innerHTML = state.requirements.map(req => {
    const coverage = testCoverage(req.id);
    const status = coverage.covered ? "Verified" : req.status === "Verified" ? "Planned" : req.status;
    return `<article class="requirement">
    <span class="requirement-id">${esc(req.id)}</span>
    <div><p>${esc(req.text)}</p><span class="requirement-meta">Source: ${esc(req.hazard)} · ${esc(named("hazards", req.hazard))} &nbsp; / &nbsp; Allocation: ${esc(named("components", req.component))}</span></div>
    <div class="req-side"><span class="status ${status.toLowerCase()}">${esc(status)}</span><span class="requirement-meta">${coverage.covered ? `${coverage.passed.length} passed V&V record(s)` : esc(req.verification || "Verification TBD")}</span><div class="row-actions"><button class="mini-btn" title="Edit" data-edit-requirement="${esc(req.id)}">✎</button><button class="mini-btn" title="Delete" data-delete-requirement="${esc(req.id)}">×</button></div></div>
  </article>`;
  }).join("");
}

// Engineering workflow and safety-checkpoint feature.
function workflowGateReady(activity, visited = new Set()) {
  if (visited.has(activity.id)) return false;
  visited.add(activity.id);
  const predecessor = activity.predecessor ? state.workflow.activities.find(item => item.id === activity.predecessor) : null;
  return activity.status === "Complete" && (!predecessor || workflowGateReady(predecessor, visited)) && (!richPlain(activity.safetyCheckpoint) || richPlain(activity.evidence)) && richPlain(activity.completionCriteria);
}
function renderWorkflow() {
  const activities = state.workflow.activities;
  const completed = activities.filter(activity => activity.status === "Complete").length;
  const safetyChecks = activities.filter(activity => richPlain(activity.safetyCheckpoint)).length;
  const ready = activities.filter(activity => workflowGateReady(activity)).length;
  const gaps = activities.filter(activity => activity.status === "Complete" && !workflowGateReady(activity)).length;
  $("#workflow-summary").innerHTML = [
    [state.workflow.phases.length, "Engineering phases"], [activities.length, "Activities"], [safetyChecks, "Safety checkpoints"], [ready, "Gates ready"]
  ].map(([value, label]) => `<div class="workflow-stat"><strong>${value}</strong><span>${label}</span></div>`).join("");
  const percent = activities.length ? Math.round(completed / activities.length * 100) : 0;
  $("#workflow-guidance").innerHTML = `<div class="card-header"><div><p class="eyebrow">Workflow health</p><h3>${percent}% complete · ${gaps} gate gap${gaps === 1 ? "" : "s"}</h3></div><span class="status ${gaps ? "planned" : completed === activities.length && activities.length ? "verified" : "draft"}">${gaps ? "Needs evidence" : "On track"}</span></div><p>Complete an activity only when its engineering output and completion criteria are satisfied. A completed safety checkpoint also needs recorded evidence before its gate is ready.</p>`;
  $("#workflow-board").innerHTML = state.workflow.phases.map((phase, phaseIndex) => {
    const phaseActivities = activities.filter(activity => activity.phaseId === phase.id);
    const phaseReady = phaseActivities.length && phaseActivities.every(activity => workflowGateReady(activity));
    return `<section class="workflow-phase">
      <div class="workflow-phase-header"><div><p class="eyebrow">Phase ${phaseIndex + 1}</p><h3>${esc(phase.name)}</h3><div class="workflow-rich-content">${richHtml(phase.purpose)}</div><div class="stage-tool-chips">${(phase.featureInstanceIds || []).map(id => featureInstanceById(id)).filter(Boolean).map(instance => `<button type="button" data-view="${instance.featureId}" data-feature-instance="${instance.id}" data-phase-id="${phase.id}">${esc(instance.name)}</button>`).join("") || "<span>No features assigned</span>"}</div></div><div class="workflow-phase-actions"><span class="status ${phaseActivities.length ? phaseReady ? "verified" : "draft" : (phase.featureInstanceIds || []).length ? "planned" : "draft"}">${phaseActivities.length ? phaseReady ? "Gate ready" : `${phaseActivities.filter(activity => activity.status === "Complete").length}/${phaseActivities.length} activities complete` : `${(phase.featureInstanceIds || []).length} feature${(phase.featureInstanceIds || []).length === 1 ? "" : "s"}`}</span><button class="button secondary small" type="button" data-edit-workflow-phase="${phase.id}">Edit phase</button><button class="mini-btn" type="button" title="Move phase up" data-move-workflow-phase="${phase.id}" data-direction="-1">↑</button><button class="mini-btn" type="button" title="Move phase down" data-move-workflow-phase="${phase.id}" data-direction="1">↓</button><button class="button secondary small" type="button" data-manage-stage-tools="${phase.id}">Manage features</button><button class="mini-btn" title="Delete phase" data-delete-workflow-phase="${phase.id}">×</button></div></div>
      <div class="workflow-activity-list">${phaseActivities.length ? phaseActivities.map(activity => {
        const ready = workflowGateReady(activity);
        const statusClass = activity.status === "Complete" ? "verified" : activity.status === "In progress" ? "planned" : "draft";
        const predecessor = state.workflow.activities.find(item => item.id === activity.predecessor);
        return `<article class="workflow-activity">
          <input class="workflow-check" type="checkbox" title="Mark complete" data-toggle-workflow-activity="${activity.id}" ${activity.status === "Complete" ? "checked" : ""} />
          <div class="workflow-activity-content">
            <div class="workflow-activity-heading">
              <div><h3>${esc(activity.title)}</h3><div class="workflow-objective"><strong>Objective</strong><div class="workflow-rich-content">${richHtml(activity.objective)}</div></div></div>
              <div class="workflow-meta">
                <span class="status ${statusClass}">${esc(activity.status)}</span>
                ${activity.owner ? `<span class="workflow-chip owner"><b>Owner</b>${esc(activity.owner)}</span>` : ""}
                ${activity.analysis ? `<span class="workflow-chip analysis"><b>Analysis</b>${esc(activity.analysis.toUpperCase())}</span>` : ""}
                ${activity.standardReference ? `<span class="workflow-chip standard"><b>Standard</b>${esc(activity.standardReference)}</span>` : ""}
                ${activity.predecessor ? `<span class="workflow-chip predecessor"><b>After</b>${esc(predecessor?.title || "Missing gate")}</span>` : ""}
              </div>
            </div>
            <div class="workflow-flow">
              <section class="workflow-data inputs"><strong>Inputs</strong><div class="workflow-rich-content">${richHtml(activity.inputs) || "<p>No inputs recorded</p>"}</div></section>
              <span class="workflow-flow-arrow" aria-hidden="true">→</span>
              <section class="workflow-data outputs"><strong>Outputs</strong><div class="workflow-rich-content">${richHtml(activity.outputs) || "<p>No outputs recorded</p>"}</div></section>
            </div>
            <div class="workflow-assurance-grid">
              <div class="workflow-checkpoint"><strong>Safety checkpoint</strong><div class="workflow-rich-content">${richHtml(activity.safetyCheckpoint) || "<p>No checkpoint defined. Review whether this decision can affect risk.</p>"}</div></div>
              <div class="workflow-evidence ${activity.status === "Complete" && !ready ? "missing" : ""}"><strong>${ready ? "Gate evidence ready" : "Gate requirements"}</strong><div class="workflow-rich-content">${richHtml(richPlain(activity.evidence) ? activity.evidence : activity.completionCriteria) || "<p>Add completion criteria and evidence.</p>"}</div></div>
            </div>
            <div class="workflow-row-actions">${activity.analysis ? `<button class="button secondary small" data-open-workflow-analysis="${activity.analysis}">Open ${esc(activity.analysis)} analysis</button>` : ""}<div class="row-actions"><button class="mini-btn" title="Edit" data-edit-workflow-activity="${activity.id}">✎</button><button class="mini-btn" title="Delete" data-delete-workflow-activity="${activity.id}">×</button></div></div>
          </div>
        </article>`;
      }).join("") : '<p class="workflow-empty">No activities in this phase yet.</p>'}</div>
    </section>`;
  }).join("");
}

// Architecture feature.
function renderArchitecture() {
  const diagram = activeArchitectureDiagram();
  renderDiagramLibrary();
  applyArchitecturePaneSizes();
  syncArchitectureContext(diagram, { updateSource: !diagram.source });
  const validation = validateDiagram(diagram);
  const selectedIds = selectedArchitectureElementIds(diagram);
  const selectedRelationshipIds = selectedArchitectureRelationshipIds(diagram);
  const selectedElement = diagram.elements.find(element => element.id === architectureSelectedId);
  const selectedRelationship = diagram.relationships.find(rel => `edge:${rel.id}` === architectureSelectedId);
  $("#architecture-diagram-title").textContent = diagram.name || "System architecture";
  const renderProfile = diagram.view?.style?.renderProfile;
  $("#architecture-diagram-meta").textContent = `${diagram.type} diagram · ${diagram.elements.length} elements · ${diagram.relationships.length} relationships · ${(diagram.groups || []).length} manual groups${renderProfile ? ` · ${renderProfile.theme} · ${renderProfile.direction} · ${renderProfile.lineType}` : ""}`;
  const selectedGroup = architectureSelectionGroup(diagram);
  ($<HTMLButtonElement>("#architecture-group-btn")).disabled = selectedIds.length < 2 || Boolean(selectedGroup);
  ($<HTMLButtonElement>("#architecture-ungroup-btn")).disabled = !selectedGroup;
  $("#architecture-convert-plantuml-btn").hidden = diagram.sourceFormat === "plantuml-asasbits-v1";
  const layoutSelect = $("#architecture-layout") as HTMLSelectElement;
  if (diagram.view?.style?.layoutMode && [...layoutSelect.options].some(option => option.value === diagram.view.style.layoutMode)) layoutSelect.value = diagram.view.style.layoutMode;
  $("#architecture-palette-group").innerHTML = UML_PALETTE_GROUPS.map(group => `<option value="${esc(group.name)}" ${group.name === architecturePaletteGroup ? "selected" : ""}>${esc(group.name)}</option>`).join("");
  $("#architecture-palette").innerHTML = UML_PALETTE_GROUPS.filter(group => group.name === architecturePaletteGroup).map(group => `<div class="palette-grid">${group.kinds.map(kind => `<button class="shape-pick" data-add-architecture="${esc(kind)}" title="Add ${esc(kind)}"><span>${esc(kind.replace(/([A-Z])/g, " $1").replace(/^./, char => char.toUpperCase()))}</span></button>`).join("")}</div>`).join("");
  renderArchitectureCanvas();
  $("#architecture-connector-kind").innerHTML = relationshipOptions(architectureConnectorKind);
  $("#architecture-grid-btn").setAttribute("aria-pressed", String(diagram.view.style.grid !== false));
  $("#architecture-snap-btn").setAttribute("aria-pressed", String(diagram.view.style.snapToGrid !== false || diagram.view.style.snapToShapes !== false));
  $("#architecture-zoom-value").textContent = `${Math.round(architectureZoom * 100)}%`;
  const validationClass = validation.status === "valid" ? "valid" : validation.status === "warning" ? "warning" : "error";
  $("#architecture-validation").className = `canvas-status ${validationClass}`;
  $("#architecture-validation").textContent = validation.warnings.length ? `${validation.warnings.length} model warning${validation.warnings.length === 1 ? "" : "s"}` : "Valid UML architecture";
  renderArchitectureSimulationUI();
  const plantumlEditor = $("#plantuml-source") as HTMLTextAreaElement;
  if (document.activeElement !== plantumlEditor) plantumlEditor.value = diagram.sourceDraft || diagram.source || serializeArchitectureDsl(diagram, { includeMetadata: false });
  $("#architecture-layers").innerHTML = diagram.layers.map(layer => `<div class="layer-row ${layer.id === diagram.activeLayerId ? "active" : ""}"><button type="button" data-select-layer="${esc(layer.id)}">${esc(layer.name)}</button><button type="button" class="mini-btn" data-toggle-layer="${esc(layer.id)}" title="${layer.visible === false ? "Show" : "Hide"} layer">${layer.visible === false ? "◌" : "●"}</button><button type="button" class="mini-btn" data-lock-layer="${esc(layer.id)}" title="${layer.locked ? "Unlock" : "Lock"} layer">${layer.locked ? "🔒" : "○"}</button></div>`).join("");
  if (selectedIds.length + selectedRelationshipIds.length > 1 && !selectedGroup) {
    const shapes = diagram.elements.filter(element => selectedIds.includes(element.id));
    const edges = diagram.relationships.filter(rel => selectedRelationshipIds.includes(rel.id));
    $("#architecture-inspector").innerHTML = `<div class="selection-group-summary"><strong>${shapes.length} shapes · ${edges.length} connectors</strong><p>Style changes apply to every compatible unlocked item. Geometry commands affect shapes only.</p></div><div class="architecture-style-fields">${shapes.length ? '<label><span>Fill</span><input id="architecture-batch-fill" type="color" value="#ffffff" /></label><label><span>Border</span><input id="architecture-batch-stroke" type="color" value="#233044" /></label><label><span>Text</span><input id="architecture-batch-text" type="color" value="#172033" /></label>' : ""}${edges.length ? '<label><span>Connector colour</span><input id="architecture-batch-edge-color" type="color" value="#3c4658" /></label><label><span>Connector path</span><select id="architecture-batch-edge-path"><option value="">Mixed</option><option>straight</option><option>orthogonal</option><option>rounded-orthogonal</option><option>curved</option></select></label>' : ""}</div><button class="button secondary small" id="architecture-delete-selection">Delete selection</button>`;
  } else if (selectedRelationship) {
    const executableTransition = ["transition", "controlFlow", "objectFlow", "interruptFlow", "message"].includes(selectedRelationship.kind);
    const guard = transitionGuard(selectedRelationship);
    const behaviorVariables = (activeArchitectureDiagram().behaviorDeclarations || []).flatMap(declaration => String(declaration).split(/\r?\n/)).map(line => line.trim().match(/^variable\s+([A-Za-z_][A-Za-z0-9_.-]*)\s*:\s*(boolean|number|string)/i)).filter(Boolean).map(match => ({ name: match![1], type: match![2].toLowerCase() }));
    const sourceOptions = diagram.elements.map(element => `<option value="${esc(element.id)}" ${element.id === selectedRelationship.source ? "selected" : ""}>${esc(element.name)}</option>`).join("");
    const targetOptions = diagram.elements.map(element => `<option value="${esc(element.id)}" ${element.id === selectedRelationship.target ? "selected" : ""}>${esc(element.name)}</option>`).join("");
    $("#architecture-inspector").innerHTML = `<label><span>Relationship preset</span><select id="architecture-edge-kind">${relationshipOptions(selectedRelationship.kind)}</select><small>Changing the preset applies its standard UML line and endpoints. You can then override either marker.</small></label><label><span>Connector label</span><input id="architecture-edge-label" value="${esc(selectedRelationship.label || "")}" /></label><label><span>Source</span><select id="architecture-edge-source">${sourceOptions}</select></label><label><span>Destination</span><select id="architecture-edge-target">${targetOptions}</select></label><div class="architecture-style-fields"><label><span>Path</span><select id="architecture-edge-path">${["straight", "orthogonal", "rounded-orthogonal", "curved"].map(value => `<option ${value === selectedRelationship.route.path ? "selected" : ""}>${value}</option>`).join("")}</select></label><label><span>Line</span><select id="architecture-edge-line">${["solid", "dashed", "dotted"].map(value => `<option ${value === selectedRelationship.style.line ? "selected" : ""}>${value}</option>`).join("")}</select></label><label><span>Start marker</span><select id="architecture-edge-start-marker">${markerOptions(selectedRelationship.style.startMarker)}</select></label><label><span>End marker</span><select id="architecture-edge-end-marker">${markerOptions(selectedRelationship.style.endMarker)}</select></label><label><span>Colour</span><input id="architecture-edge-color" type="color" value="${esc(selectedRelationship.style.color)}" /></label><label><span>Width</span><input id="architecture-edge-width" type="number" min="1" max="8" value="${selectedRelationship.style.width}" /></label></div><div class="toolbar-actions"><button type="button" class="button secondary small" id="architecture-add-waypoint">Add waypoint</button><button type="button" class="button secondary small" id="architecture-clear-waypoints" ${selectedRelationship.route.points.length ? "" : "disabled"}>Clear waypoints</button></div><button class="button secondary small" id="architecture-delete-selection">Delete connector</button>`;
    const startMarkerField = $("#architecture-edge-start-marker")?.closest("label");
    startMarkerField?.insertAdjacentHTML("beforebegin", `<label><span>Line jumps</span><select id="architecture-edge-jump" title="How this connector crosses connectors drawn beneath it">${[["arc", "Arc"], ["gap", "Gap"], ["none", "None"]].map(([value, label]) => `<option value="${value}" ${value === (selectedRelationship.style.jump || "arc") ? "selected" : ""}>${label}</option>`).join("")}</select></label>`);
    if (executableTransition) $("#architecture-inspector").insertAdjacentHTML("afterbegin", `<section class="transition-condition-editor"><div><strong>Transition enablement</strong><small>The DSL guard is the source of truth. A transition is enabled when this expression evaluates to true.</small></div><label><span>Guard expression</span><textarea id="architecture-transition-guard" placeholder="e.g. speed &lt;= safeSpeed">${esc(guard)}</textarea></label><div class="transition-condition-builder"><select id="architecture-transition-variable" aria-label="Condition variable"><option value="">Variable…</option>${behaviorVariables.map(variable => `<option value="${esc(variable.name)}" data-type="${esc(variable.type)}">${esc(variable.name)}</option>`).join("")}</select><select id="architecture-transition-operator" aria-label="Condition operator"><option>==</option><option>!=</option><option>&lt;</option><option>&lt;=</option><option>&gt;</option><option>&gt;=</option></select><input id="architecture-transition-value" placeholder="value" aria-label="Condition value"/><button type="button" class="button secondary small" id="architecture-transition-apply-condition">Apply</button></div><small>Select variable values in the Simulation palette to preview which concurrent transitions are enabled.</small></section>`);
  } else if (selectedGroup && selectedIds.length > 1) {
    const containerGroup = selectedGroup.kind === "container";
    $("#architecture-inspector").innerHTML = `<div class="selection-group-summary"><strong>${containerGroup ? "Nested group" : "Canvas group"}</strong><p>${selectedIds.length} elements are selected and move together. ${containerGroup ? "Ungroup keeps every shape and connector while removing the parent-child grouping." : "This group affects canvas editing only and is retained in AsasBits metadata."}</p><div class="toolbar-actions"><button type="button" class="button secondary small" id="architecture-ungroup-selection">Ungroup</button></div><small>Double-click a shape or connector to select and edit it individually, like draw.io.</small></div>`;
    if (!containerGroup) $("#architecture-inspector").insertAdjacentHTML("afterbegin", `<label><span>Group name</span><input id="architecture-group-name" value="${esc((diagram.groups || []).find(item => item.id === selectedGroup.id)?.name || "Group")}" /></label>`);
  } else if (selectedElement) {
    const targets = diagram.elements.filter(element => element.id !== selectedElement.id);
    const selectedAlias = String(selectedElement.taggedValues?.alias || "");
    const isComponent = state.components.some(component => component.id === selectedAlias);
    const attachedConstraints = selectedElement.properties?.constraints || [];
    const selectedConstraint = attachedConstraints.find(item => item.id === architectureSelectedConstraintId);
    const constraintEditor = selectedConstraint ? `<div class="constraint-verification-fields"><div class="constraint-rule-guide"><strong>Constraint on ${esc(selectedAlias)}</strong><p>This is a semantic limitation of the component, not a diagram shape. Use <code>SELF</code> to reference ${esc(selectedAlias)}.</p><code>connected(SELF, DRIVE, "dependency")</code><code>hasTrace(SELF, "requirement")</code><p>Combine expressions with <code>not</code>, <code>and</code>, <code>or</code>, and parentheses.</p></div><label><span>Constraint name</span><input id="architecture-constraint-name" value="${esc(selectedConstraint.name)}" /></label><label><span>Rule</span><textarea id="architecture-constraint-assertion" placeholder='e.g. connected(SELF, ROBOT, "dependency")'>${esc(selectedConstraint.assertion || "")}</textarea></label><label><span>Failure severity</span><select id="architecture-constraint-severity">${["error", "warning", "info"].map(value => `<option value="${value}" ${value === (selectedConstraint.severity || "error") ? "selected" : ""}>${value}</option>`).join("")}</select></label><label><span>Failure message</span><textarea id="architecture-constraint-message" placeholder="Explain the violated limitation and the expected component behavior.">${esc(selectedConstraint.message || "")}</textarea></label><button type="button" class="button secondary small" id="architecture-delete-constraint">Delete constraint</button></div>` : "";
    const componentRuleFields = isComponent ? `<div class="component-constraint-controls"><div><strong>Component constraints</strong><p>Record limitations separately from the component description. Rules can reference this component as <code>SELF</code>.</p></div><button type="button" class="button secondary small" data-add-component-constraint="${esc(selectedElement.id)}">Add constraint</button>${attachedConstraints.map(item => `<button type="button" class="component-constraint-link ${item.id === architectureSelectedConstraintId ? "active" : ""}" data-select-component-constraint="${esc(item.id)}">${esc(item.name)}</button>`).join("")}${constraintEditor}</div>` : "";
    const invalidParents = new Set([selectedElement.id, ...architectureDescendantIds(selectedElement.id, diagram)]);
    const parentField = `<label><span>Nested in shape</span><select id="architecture-element-parent"><option value="">Top level</option>${diagram.elements.filter(element => !invalidParents.has(element.id)).map(element => { const unavailable = architectureElementOrAncestorUnavailable(element, diagram); return `<option value="${esc(element.id)}" ${element.id === selectedElement.parentId ? "selected" : ""} ${unavailable && element.id !== selectedElement.parentId ? "disabled" : ""}>${esc(element.name)} · ${esc(element.kind)}${unavailable ? " · locked or hidden" : ""}</option>`; }).join("")}</select><small>Nested shapes move with their parent and are serialized as nested PlantUML blocks.</small></label>`;
    $("#architecture-inspector").innerHTML = `<label><span>Name</span><input id="architecture-element-name" value="${esc(selectedElement.name)}" /></label><label><span>Kind</span><select id="architecture-element-kind">${UML_PALETTE_GROUPS.flatMap(group => group.kinds).map(kind => `<option value="${esc(kind)}" ${kind === selectedElement.kind ? "selected" : ""}>${esc(kind)}</option>`).join("")}</select></label><label><span>Alias</span><input id="architecture-element-alias" value="${esc(selectedElement.taggedValues?.alias || architectureAlias(selectedElement.name))}" /></label>${parentField}<div class="architecture-geometry-fields"><label><span>X</span><input id="architecture-element-x" type="number" value="${selectedElement.view.x}" /></label><label><span>Y</span><input id="architecture-element-y" type="number" value="${selectedElement.view.y}" /></label><label><span>Width</span><input id="architecture-element-width" type="number" min="20" value="${selectedElement.view.width}" /></label><label><span>Height</span><input id="architecture-element-height" type="number" min="20" value="${selectedElement.view.height}" /></label></div><label class="architecture-aspect-lock"><input id="architecture-element-lock-aspect" type="checkbox" ${selectedElement.view.lockAspectRatio ? "checked" : ""} /><span>Keep aspect ratio</span></label><small>Drag any blue handle to resize. Hold Shift for temporary proportional resizing or Alt/Option to bypass grid snapping.</small><div class="architecture-style-fields"><label><span>Fill</span><input id="architecture-element-fill" type="color" value="${esc(selectedElement.view.style.fill)}" /></label><label><span>Border</span><input id="architecture-element-stroke" type="color" value="${esc(selectedElement.view.style.stroke)}" /></label><label><span>Text</span><input id="architecture-element-text" type="color" value="${esc(selectedElement.view.style.text)}" /></label><label><span>Opacity</span><input id="architecture-element-opacity" type="number" min="0.1" max="1" step="0.1" value="${selectedElement.view.style.opacity}" /></label><label><span>Border width</span><input id="architecture-element-stroke-width" type="number" min="1" max="8" value="${selectedElement.view.style.strokeWidth}" /></label><label><span>Corner radius</span><input id="architecture-element-corner-radius" type="number" min="0" max="80" value="${selectedElement.view.style.cornerRadius}" /></label></div><label><span>Description</span><textarea id="architecture-element-docs">${esc(selectedElement.properties?.documentation || selectedElement.properties?.body || "")}</textarea></label>${componentRuleFields}<div class="connect-box"><label><span>Connect to</span><select id="architecture-connect-target" ${targets.length ? "" : "disabled"}>${targets.map(element => `<option value="${esc(element.id)}">${esc(element.name)}</option>`).join("")}</select></label><label><span>Connector</span><select id="architecture-connect-kind">${relationshipOptions()}</select></label><button class="button secondary small" id="architecture-connect-btn" ${targets.length ? "" : "disabled"}>Connect</button></div><button class="button secondary small" id="architecture-delete-selection">Delete element</button>`;
    $("#architecture-element-name")?.closest("label")?.insertAdjacentHTML("afterend", `<label><span>Stereotype</span><input id="architecture-element-stereotype" value="${esc(selectedElement.stereotype || "")}" /></label>`);
    const documentationField = $("#architecture-element-docs")?.closest("label");
    const compartments = [...(selectedElement.properties?.attributes || []).map((value, index) => `<label><span>Attribute ${index + 1}</span><input id="architecture-attribute-${index}" value="${esc(value)}" /></label>`), ...(selectedElement.properties?.operations || []).map((value, index) => `<label><span>Operation ${index + 1}</span><input id="architecture-operation-${index}" value="${esc(value)}" /></label>`)].join("");
    if (compartments) documentationField?.insertAdjacentHTML("beforebegin", `<div class="constraint-verification-fields"><strong>UML compartments</strong>${compartments}</div>`);
  } else {
    const activeLayer = diagram.layers.find(layer => layer.id === diagram.activeLayerId) || diagram.layers[0];
    $("#architecture-inspector").innerHTML = `<label><span>Diagram name</span><input id="architecture-diagram-rich-name" value="${esc(diagram.name)}" /></label>${activeLayer ? `<label><span>Active layer name</span><input id="architecture-layer-name" value="${esc(activeLayer.name)}" /></label>` : ""}<p class="dialog-copy">Select an element or connector to edit its notation, alias, and relationships.</p>`;
  }
  if (selectedRelationship) upgradeArchitectureRichTextField("architecture-edge-label", "connector-label", selectedRelationship.richText, selectedRelationship.label);
  if (selectedElement) {
    [
      ["architecture-element-name", "element-title", selectedElement.richText, selectedElement.name],
      ["architecture-element-stereotype", "element-stereotype", selectedElement.stereotypeRichText, selectedElement.stereotype || ""],
      ["architecture-element-docs", "element-documentation", selectedElement.documentationRichText, selectedElement.properties?.documentation || selectedElement.properties?.body || ""]
    ].forEach(([id, kind, richText, fallback]) => { upgradeArchitectureRichTextField(id, kind, richText, fallback, true); attachArchitectureRichToolbar(id); });
    (selectedElement.properties?.attributes || []).forEach((value, index) => upgradeArchitectureRichTextField(`architecture-attribute-${index}`, "attribute", selectedElement.properties.attributesRichText?.[index], value, false, "", index));
    (selectedElement.properties?.operations || []).forEach((value, index) => upgradeArchitectureRichTextField(`architecture-operation-${index}`, "operation", selectedElement.properties.operationsRichText?.[index], value, false, "", index));
    const constraint = selectedElement.properties?.constraints?.find(item => item.id === architectureSelectedConstraintId);
    if (constraint) {
      upgradeArchitectureRichTextField("architecture-constraint-name", "constraint-name", constraint.nameRichText, constraint.name);
      upgradeArchitectureRichTextField("architecture-constraint-message", "constraint-message", constraint.messageRichText, constraint.message, true);
    }
  }
  if (selectedGroup?.kind === "manual") { const group = (diagram.groups || []).find(item => item.id === selectedGroup.id); if (group) upgradeArchitectureRichTextField("architecture-group-name", "group-name", group.nameRichText, group.name, false, group.id); }
  if (!selectedElement && !selectedRelationship && !selectedGroup) { const activeLayer = diagram.layers.find(layer => layer.id === diagram.activeLayerId) || diagram.layers[0]; upgradeArchitectureRichTextField("architecture-diagram-rich-name", "diagram-name", diagram.nameRichText, diagram.name); if (activeLayer) upgradeArchitectureRichTextField("architecture-layer-name", "layer-name", activeLayer.nameRichText, activeLayer.name, false, activeLayer.id); }
  renderArchitectureVerification();
  renderDetachedArchitecture();
}

function verificationModelLabel(id: string) {
  const diagram = activeArchitectureDiagram();
  const element = diagram.elements.find(item => item.id === id);
  if (element) return element.taggedValues?.alias || element.name;
  const relationship = diagram.relationships.find(item => item.id === id);
  return relationship ? relationship.label || relationship.kind : id;
}
function renderArchitectureVerification() {
  const jsonButton = $("#architecture-export-verification-json") as HTMLButtonElement;
  const htmlButton = $("#architecture-export-verification-html") as HTMLButtonElement;
  jsonButton.disabled = !architectureVerification; htmlButton.disabled = !architectureVerification;
  if (!architectureVerification) {
    $("#architecture-verification-summary").className = "verification-empty";
    $("#architecture-verification-summary").innerHTML = "Select <strong>Verify architecture</strong> to check the current valid model.";
    $("#architecture-verification-results").innerHTML = "";
    return;
  }
  const { summary } = architectureVerification;
  $("#architecture-verification-summary").className = "verification-summary";
  $("#architecture-verification-summary").innerHTML = `<span><strong>${summary.pass}</strong> passed</span><span><strong>${summary.warning}</strong> warnings</span><span><strong>${summary.fail}</strong> failed</span><span><strong>${summary.error}</strong> errors</span><small>${esc(new Date(architectureVerification.generatedAt).toLocaleString())}</small>`;
  $("#architecture-verification-results").innerHTML = architectureVerification.results.map(result => `<article class="verification-result ${result.status}"><button type="button" class="verification-result-main" data-verification-select="${esc(result.governedModelId || result.referencedModelIds[0] || "")}" data-verification-constraint="${esc(result.constraintId || "")}"><span class="verification-status">${esc(result.status)}</span><span><strong>${esc(result.title)}</strong><small>${esc(result.message)}</small>${result.rule ? `<code>${esc(result.rule)}</code>` : ""}</span></button>${result.referencedModelIds.length ? `<div class="verification-references">${result.referencedModelIds.map(id => `<button type="button" data-verification-select="${esc(id)}">${esc(verificationModelLabel(id))}</button>`).join("")}</div>` : ""}</article>`).join("") || `<p class="verification-empty">No semantic findings or executable constraints were found.</p>`;
}
function downloadArchitectureVerification(kind: "json" | "html") {
  if (!architectureVerification) return;
  const report = architectureVerification;
  const slug = String(report.diagram.name || "architecture").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "architecture";
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(report.diagram.name)} verification</title><style>body{font:14px system-ui;margin:40px;color:#17211f}h1{margin-bottom:4px}.meta{color:#52615e}.summary{display:flex;gap:18px;margin:24px 0}.result{border:1px solid #ccd5d2;border-left:5px solid #64748b;margin:10px 0;padding:12px}.result.pass{border-left-color:#16836f}.result.warning{border-left-color:#b7791f}.result.fail,.result.error{border-left-color:#b42318}code{display:block;background:#f4f6f5;padding:8px;margin-top:8px;white-space:pre-wrap}@media print{body{margin:16mm}}</style></head><body><h1>${esc(report.diagram.name)} verification</h1><p class="meta">${esc(report.workspace.name || "Workspace")} · revision ${report.diagram.revision} · ${esc(report.generatedAt)}</p><div class="summary"><strong>${report.summary.pass} passed</strong><strong>${report.summary.warning} warnings</strong><strong>${report.summary.fail} failed</strong><strong>${report.summary.error} errors</strong></div>${report.results.map(result => `<section class="result ${result.status}"><strong>${esc(result.status.toUpperCase())} · ${esc(result.title)}</strong><p>${esc(result.message)}</p>${result.rule ? `<code>${esc(result.rule)}</code>` : ""}</section>`).join("")}</body></html>`;
  const content = kind === "json" ? JSON.stringify(report, null, 2) : html;
  const blob = new Blob([content], { type: kind === "json" ? "application/json" : "text/html" });
  const link = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `${slug}-verification.${kind}` });
  link.click(); URL.revokeObjectURL(link.href);
}
// Builder UI: populate builder selects and handle insertion of DSL snippets
function renderFaultTreeBuilder() {
  const snippetTypeSel = $("#fault-tree-snippet-type") as HTMLSelectElement;
  const gateTypeSel = $("#fault-tree-builder-gate-type") as HTMLSelectElement;
  const layerSel = $("#fault-tree-builder-layer") as HTMLSelectElement;
  const compSel = $("#fault-tree-builder-component") as HTMLSelectElement;
  const inputsSel = $("#fault-tree-builder-inputs") as HTMLSelectElement;
  const outputInput = $("#fault-tree-builder-output") as HTMLInputElement;
  const labelInput = $("#fault-tree-builder-label") as HTMLInputElement;
  const validationDiv = $("#fault-tree-builder-validation") as HTMLDivElement;
  const componentHint = $("#fault-tree-component-hint");
  const inputsLabel = $("#fault-tree-inputs-label");
  const inputsHint = $("#fault-tree-inputs-hint");
  const basicFields = [...document.querySelectorAll(".fault-tree-basic-field")] as HTMLElement[];
  const gateFields = [...document.querySelectorAll(".fault-tree-gate-fields")] as HTMLElement[];
  const insertBtn = $("#fault-tree-insert-btn") as HTMLButtonElement;
  // populate components
  compSel.innerHTML = state.components.length ? `<option value="">No component selected</option>${state.components.map(c => `<option value="${esc(c.id)}">${esc(c.id)} — ${esc(c.name)}</option>`).join("")}` : `<option value="">No imported components</option>`;
  compSel.disabled = !state.components.length;
  componentHint.textContent = state.components.length ? "Defined in System architecture." : "Define components in System architecture to link this event.";
  // toggle K/N settings visibility based on gate type
  function updateInputSelectionMode() {
    const singleInput = gateTypeSel.value === "NOT";
    inputsSel.multiple = !singleInput;
    inputsLabel.textContent = singleInput ? "Select one event or nested gate" : "Select events or nested gates";
    inputsHint.textContent = singleInput ? "NOT gates accept exactly one input." : gateTypeSel.value === "AND" || gateTypeSel.value === "OR" ? "Hold Ctrl/Cmd to select multiple inputs." : "Select the inputs used by this gate.";
    if (singleInput && inputsSel.selectedOptions.length > 1) [...inputsSel.options].forEach((option, index) => option.selected = index === 0 && option.selected);
  }
  function updateBuilderMode() {
    const isBasic = snippetTypeSel.value === "basic";
    const isGate = !isBasic;
    basicFields.forEach(field => field.hidden = !isBasic);
    gateFields.forEach(field => field.hidden = !isGate);
    gateTypeSel.disabled = !isGate;
    inputsSel.disabled = !isGate;
    (document.querySelector("#fault-tree-builder-new-input") as HTMLInputElement).disabled = !isGate;
    (document.querySelector("#fault-tree-builder-add-input") as HTMLButtonElement).disabled = !isGate;
    insertBtn.textContent = isBasic ? "Add basic event" : snippetTypeSel.value === "top" ? "Create top event" : "Add nested gate";
    const help = $("#fault-tree-builder-mode-help");
    help.textContent = isBasic ? "A terminal failure event linked to a component." : snippetTypeSel.value === "top" ? "The root gate for this fault tree." : "Combine existing event IDs into intermediate logic.";
    if (!outputInput.value || outputInput.dataset.mode !== snippetTypeSel.value) {
      outputInput.value = makeUniqueId(isBasic ? "BE" : snippetTypeSel.value === "top" ? "TOP" : "G");
      outputInput.dataset.mode = snippetTypeSel.value;
    }
    updateInputSelectionMode();
  }
  if (!snippetTypeSel.dataset.builderAttached) {
    snippetTypeSel.addEventListener("change", updateBuilderMode);
    gateTypeSel.addEventListener('change', updateInputSelectionMode);
    snippetTypeSel.dataset.builderAttached = "1";
  }
  // helper to show validation messages inline
  function showValidation(message: string, type: 'error' | 'warning' = 'error'){
    validationDiv.className = `fault-tree-validation ${type}`;
    const icon = type === 'error' ? '⚠' : 'ⓘ';
    validationDiv.innerHTML = `<strong>${icon}</strong> ${message}`;
  }
  function clearValidation(){
    validationDiv.className = 'fault-tree-validation';
    validationDiv.innerHTML = '';
  }
  
  // derive model nodes for input suggestions
  let model;
  try { model = parseFaultTreeDsl($("#fault-tree-source").value || state.faultTree.dsl); } catch (e) { model = { top: "", nodes: new Map(), layers: ["All"], warnings: [] }; }
  layerSel.innerHTML = configuredFaultTreeLayers().map(layer => `<option value="${esc(layer)}">${esc(layer)}</option>`).join("");
  // persist custom, freeform event names so they survive re-renders
  state.faultTree.customInputs = state.faultTree.customInputs || [];
  const customInputs: string[] = state.faultTree.customInputs || [];
  // helper to refresh the inputs multi-select combining model nodes and custom inputs
  function updateInputsOptions(){
    const nodes = model && model.nodes ? [...model.nodes.values()] : [];
    const basics = nodes.filter(node => node.kind === "basic");
    const gates = nodes.filter(node => node.kind !== "basic");
    const custom = customInputs.filter(id => !model.nodes?.has(id));
    const options = (items: any[]) => items.map(item => `<option value="${esc(item.id || item)}">${esc(item.id || item)}${item.label ? ` — ${esc(item.label)}` : ""}${item.layer ? ` [${esc(item.layer)}]` : ""}</option>`).join("");
    inputsSel.innerHTML = [
      basics.length ? `<optgroup label="Basic events">${options(basics)}</optgroup>` : "",
      gates.length ? `<optgroup label="Nested gates">${options(gates)}</optgroup>` : "",
      custom.length ? `<optgroup label="Placeholders to define">${options(custom)}</optgroup>` : ""
    ].join("") || `<option disabled>No events available — add a basic event first.</option>`;
  }
  updateInputsOptions();
  // helper: create a unique id not colliding with existing nodes
  const existingIds = new Set(model.nodes ? [...model.nodes.keys()] : []);
  function makeUniqueId(base = 'G'){
    base = String(base).replace(/[^A-Za-z0-9_]/g, '') || 'G';
    if (!existingIds.has(base)) return base;
    for(let i=1;i<10000;i++){
      const cand = `${base}${i}`;
      if(!existingIds.has(cand)) return cand;
    }
    return `${base}${Math.floor(Math.random()*90000)}`;
  }
  updateBuilderMode();
  if (!insertBtn) return;
  // wire the freeform input add button and enter key
  const newInputField = $("#fault-tree-builder-new-input") as HTMLInputElement | null;
  const addInputBtn = $("#fault-tree-builder-add-input") as HTMLButtonElement | null;
  function addCustomInput(valueRaw: string){
    const v = String(valueRaw || "").trim();
    if(!v) return;
    // normalise to identifier-like token
    const token = v.replace(/\s+/g, "_").replace(/[^A-Za-z0-9_\-]/g, '');
    if(!token) return;
    if(!customInputs.includes(token)){
      customInputs.push(token);
      state.faultTree.customInputs = customInputs;
      persistState();
    }
    updateInputsOptions();
    // select the newly added option
    const opt = Array.from(inputsSel.options).find(o => o.value === token) as HTMLOptionElement | undefined;
    if(opt){ opt.selected = true; inputsSel.focus(); }
    if(newInputField) newInputField.value = "";
  }
  if(newInputField){
    newInputField.addEventListener('keydown', (e) => {
      if(e.key === 'Enter'){
        e.preventDefault(); addCustomInput(newInputField.value);
      }
    });
  }
  if(addInputBtn){ addInputBtn.addEventListener('click', () => addCustomInput(newInputField ? newInputField.value : '')); }

  if (!insertBtn.dataset.builderAttached) {
    insertBtn.addEventListener("click", () => {
      const snippetType = ($("#fault-tree-snippet-type") as HTMLSelectElement).value;
      const gateType = ($("#fault-tree-builder-gate-type") as HTMLSelectElement).value;
      const layer = layerSel.value || "Logic";
      const component = compSel.value || "";
      let output = (outputInput.value || makeUniqueId('G')).trim();
      // auto-fill label with output if needed
      const label = (labelInput.value || output).trim();
      // validate output id
      if(!/^[A-Za-z_][A-Za-z0-9_]*$/.test(output)){
        showValidation('Invalid output ID. Use letters, numbers, underscore; start with letter or underscore.');
        outputInput.focus();
        return;
      }
      if(existingIds.has(output)){
        showValidation(`Output ID '${output}' already exists. Gates and events must have unique IDs.`);
        outputInput.focus();
        return;
      }
      const selectedInputs = Array.from(inputsSel.selectedOptions).map(o => o.value).filter(Boolean);
      if (selectedInputs.includes(output)) {
        showValidation(`Output ID '${output}' cannot also be an input. Choose a different output ID to avoid a self-reference.`);
        outputInput.focus();
        return;
      }
      // validate selected inputs for gates
      if(snippetType !== 'basic'){
        // NOT gate requires exactly 1 input
        if(gateType === 'NOT'){
          if(selectedInputs.length !== 1){
            showValidation('NOT gate requires exactly 1 input. Please select one input (uncheck others if selected).');
            return;
          }
        }
        // Other gates require at least 2 inputs for meaningful logic
        else if(selectedInputs.length < 2){
          showValidation(`${gateType} gate requires at least 2 inputs. You selected ${selectedInputs.length}. Use Ctrl/Cmd+Click to select multiple events.`, 'error');
          return;
        }
        
      }
      clearValidation();
      const editor = $("#fault-tree-source") as HTMLTextAreaElement;
      let snippet = "";
      if (snippetType === "basic") {
        snippet = `\nbasic ${output} {\n  label: "${label}"${component ? `\n  component: ${component}` : ""}\n  layer: ${layer}\n}\n`;
      } else if (snippetType === "top") {
        snippet = `\nfault_tree "${label}" {\n  top: ${output}\n\n  gate ${output} {\n    type: ${gateType}\n    label: "${label}"\n    children: [${selectedInputs.join(", ")}]\n    layer: ${layer}\n  }\n}\n`;
      } else {
        snippet = `\n  gate ${output} {\n    type: ${gateType}\n    label: "${label}"\n    children: [${selectedInputs.join(", ")}]\n    layer: ${layer}\n  }\n`;
      }
      // Keep snippets inside a structured tree; users should not need to place the cursor precisely.
      if (snippetType !== "top" && /^\s*fault_tree\b/i.test(editor.value)) {
        const closingBrace = editor.value.lastIndexOf("}");
        editor.value = closingBrace >= 0 ? `${editor.value.slice(0, closingBrace)}${snippet}${editor.value.slice(closingBrace)}` : `${editor.value}\n${snippet}`;
      } else if (snippetType === "top") {
        editor.value = snippet;
      } else {
        editor.value = `${editor.value}\n${snippet}`;
      }
      commitFaultTreeEditorDraft(editor.value);
      editor.focus();
      persistState();
      // update model caches and builder lists so new id becomes available immediately
      try{
        model = parseFaultTreeDsl(state.faultTree.dsl);
        existingIds.add(output);
        updateInputsOptions();
      }catch(e){}
      if (snippetType === "basic") {
        labelInput.value = "";
        outputInput.value = makeUniqueId("BE");
      }
      renderFaultTree();
    });
    insertBtn.dataset.builderAttached = "1";
  }
}

function renderWorkspaceControls() {
  const active = activeWorkspace();
  $("#workspace-select").innerHTML = tabWorkspaces().map(workspace => `<option value="${esc(workspace.id)}" ${workspace.id === active.id ? "selected" : ""}>${esc(workspace.name)}${workspace.storage?.kind === "directory" ? ` · ${esc(workspace.storage.directoryName || "folder")}` : ""}</option>`).join("");
  $("#project-hero-name").textContent = active.name;
  $("#project-hero-description").textContent = active.description || "Add a concise project description so collaborators understand the scope and intended outcome.";
  $("#project-hero-description").classList.toggle("metadata-missing", !active.description);
  $("#project-hero-owner").textContent = active.owner ? `Owner · ${active.owner}` : "Owner not assigned";
  $("#project-hero-status").textContent = active.status || "Planning";
  $("#hero-edit-project-btn").textContent = (!active.description || !active.owner || active.name.startsWith("Untitled")) ? "Complete project details →" : "Edit project details →";
  const artifactButton = $("#save-artifact-btn") as HTMLButtonElement;
  artifactButton.disabled = active.storage?.kind !== "directory";
  artifactButton.title = artifactButton.disabled ? "Connect a project folder with Save As before saving individual artifacts." : "";
  $("#manage-archives-btn").innerHTML = `<span>Manage Archived…</span>${workspaceRegistry.archivedWorkspaces?.length ? `<small>${workspaceRegistry.archivedWorkspaces.length}</small>` : ""}`;
  document.title = `${active.name} | AsasBits Studio`;
}

function selectedSimulationDiagram() {
  return activeArchitectureDiagram();
}
function simulationSource(diagram = selectedSimulationDiagram()) {
  return diagram.sourceDraft || diagram.source || serializeArchitectureDsl(diagram, { includeMetadata: false });
}
function applySimulationBounds(model: BehaviorModel) {
  const persisted = state.simulator.bounds || {};
  const fields = { maxStates: "simulation-max-states", maxTransitions: "simulation-max-transitions", maxTime: "simulation-max-time", wallClockMs: "simulation-wall-clock" };
  for (const [key, id] of Object.entries(fields)) {
    const control = $<HTMLInputElement>(`#${id}`);
    const value = Number(control?.value || persisted[key] || model.bounds[key]);
    if (Number.isFinite(value) && value > 0) model.bounds[key] = value;
  }
}
function compileSimulation(reset = false) {
  const diagram = selectedSimulationDiagram();
  const compiled = compileBehaviorModel(simulationSource(diagram), diagram);
  simulationModel = compiled.model;
  applySimulationBounds(simulationModel);
  simulationDiagnostics = compiled.diagnostics;
  if (reset || !simulationState) simulationState = createInitialSimulationState(simulationModel);
  return compiled;
}
function renderSimulationPalette() {
  const variablesHost = $("#architecture-simulation-variables");
  const transitionsHost = $("#architecture-simulation-transitions");
  if (!variablesHost || !transitionsHost) return;
  if (!simulationModel || !simulationState || simulationPlayback.diagramId !== activeArchitectureDiagram().id) {
    variablesHost.innerHTML = `<p class="simulation-palette-empty">Run or reset the simulation to load DSL variables.</p>`;
    transitionsHost.innerHTML = "";
    return;
  }
  variablesHost.innerHTML = `<h4>Variables</h4>${simulationModel.variables.map(variable => {
    const value = simulationState!.variables[variable.name];
    const control = variable.type === "boolean"
      ? `<select data-simulation-variable="${esc(variable.name)}"><option value="true" ${value === true ? "selected" : ""}>true</option><option value="false" ${value === false ? "selected" : ""}>false</option></select>`
      : `<input data-simulation-variable="${esc(variable.name)}" type="${variable.type === "number" ? "number" : "text"}" value="${esc(String(value))}" />`;
    return `<label class="simulation-variable"><span>${esc(variable.name)}<small>${esc(variable.type)}${variable.shared ? " · shared" : ""}</small></span>${control}</label>`;
  }).join("") || `<p class="simulation-palette-empty">No variables are declared in the DSL.</p>`}`;
  const activeIds = new Set(simulationState.active);
  const eligible = new Set(simulationPlayback.eligibleBranchIds.length ? simulationPlayback.eligibleBranchIds : simulationBranches(simulationModel, simulationState).map(item => item.id));
  const candidates = simulationModel.transitions.filter(item => activeIds.has(item.sourceId));
  transitionsHost.innerHTML = `<h4>Transitions</h4>${candidates.map(transition => {
    const enabled = eligible.has(transition.id); const selected = simulationPlayback.selectedBranchId === transition.id;
    return `<label class="simulation-transition ${enabled ? "enabled" : "disabled"}"><input type="radio" name="simulation-transition" data-simulation-transition="${esc(transition.id)}" ${selected ? "checked" : ""} ${enabled ? "" : "disabled"}/><span><strong>${esc(transition.sourceAlias)} → ${esc(transition.targetAlias)}</strong><small>${transition.guard ? `Guard: ${esc(transition.guard)}` : "No guard"} · ${enabled ? "enabled" : "disabled"}</small></span></label>`;
  }).join("") || `<p class="simulation-palette-empty">No outgoing transitions from the active state.</p>`}`;
}
function renderArchitectureSimulationUI() {
  const diagram = activeArchitectureDiagram();
  const available = isDynamicSimulationDiagram(diagram);
  if (simulationPlayback.diagramId && simulationPlayback.diagramId !== diagram.id) invalidateSimulationPlayback();
  const runButtons = [$<HTMLButtonElement>("#architecture-simulation-run"), $<HTMLButtonElement>("#architecture-detached-simulation-run")].filter(Boolean);
  runButtons.forEach(button => {
    button.textContent = simulationRunning ? "Pause" : simulationPlayback.mode === "complete" ? "Run again" : "Run";
    button.disabled = !available;
  });
  $<HTMLButtonElement>("#architecture-simulation-step").disabled = !available;
  $<HTMLButtonElement>("#architecture-simulation-reset").disabled = !available;
  const speed = $<HTMLSelectElement>("#architecture-simulation-speed");
  if (speed && document.activeElement !== speed) speed.value = String(simulationPlayback.speed);
  const time = `${simulationState?.time || 0} ms`;
  $("#architecture-simulation-time").textContent = time;
  $("#architecture-detached-simulation-time").textContent = time;
  const transitionOptions = simulationPlayback.eligibleBranchIds.map(id => simulationModel?.transitions.find(item => item.id === id)).filter(Boolean).map(transition => `<option value="${esc(transition!.id)}">${esc(transition!.sourceAlias)} → ${esc(transition!.targetAlias)}${transition!.guard ? ` · [${esc(transition!.guard)}]` : ""}</option>`).join("");
  [$<HTMLSelectElement>("#architecture-simulation-transition"), $<HTMLSelectElement>("#architecture-detached-simulation-transition")].filter(Boolean).forEach(control => {
    control.innerHTML = transitionOptions ? `<option value="">Choose highlighted transition…</option>${transitionOptions}` : `<option value="">No highlighted transitions</option>`;
    control.disabled = !transitionOptions;
    control.value = simulationPlayback.selectedBranchId || "";
  });
  const status = $("#architecture-validation");
  const blocking = simulationDiagnostics.find(item => item.severity === "error");
  status.classList.toggle("is-actionable", Boolean(blocking?.source?.line || blocking?.modelIds?.[0]));
  $(".architecture-canvas-card").classList.toggle("simulation-blocked", simulationPlayback.mode === "blocked" || simulationPlayback.mode === "invalid");
  if (!available) {
    simulationPlayback.mode = "unavailable";
    status.className = "canvas-status warning";
    status.textContent = "No executable behavior in this structural diagram";
  } else if (blocking) {
    status.className = "canvas-status error is-actionable";
    status.textContent = `${blocking.code} · ${blocking.message}`;
  } else if (simulationPlayback.mode !== "idle") {
    const messages: Record<SimulationPlaybackMode, string> = {
      idle: "", ready: "Ready to simulate", running: "Simulation running", paused: "Simulation paused",
      "awaiting-choice": "Choose a highlighted transition", complete: "Simulation completed",
      blocked: "Simulation stopped: no enabled transition", invalid: "Model is not executable", unavailable: "No executable behavior"
    };
    status.className = `canvas-status ${["blocked", "invalid"].includes(simulationPlayback.mode) ? "error" : simulationPlayback.mode === "awaiting-choice" ? "warning" : "valid"}`;
    status.textContent = simulationPlayback.message || messages[simulationPlayback.mode];
  }
  renderSimulationPalette();
}
function resetSimulation() {
  invalidateSimulationPlayback();
  const diagram = activeArchitectureDiagram();
  if (!isDynamicSimulationDiagram(diagram)) {
    simulationPlayback.mode = "unavailable";
    renderArchitecture();
    renderDetachedArchitecture();
    return false;
  }
  try {
    const compiled = compileSimulation(true);
    simulationPlayback = { ...simulationPlayback, mode: compiled.diagnostics.some(item => item.severity === "error") ? "invalid" : "ready", diagramId: diagram.id, message: "" };
  } catch (error) {
    simulationModel = null; simulationState = null;
    simulationDiagnostics = [{ code: "BEH-COMPILE", severity: "error", message: error.message || "Compilation failed.", modelIds: [] }];
    simulationPlayback = { ...simulationPlayback, mode: "invalid", diagramId: diagram.id, message: "Model is not executable" };
  }
  renderArchitecture();
  renderDetachedArchitecture();
  return simulationPlayback.mode !== "invalid";
}
function simulationBranchesIncludingNextWake(model: BehaviorModel, state: SimulationState) {
  const current = simulationBranches(model, state);
  if (current.length) return current;
  const delayed = model.transitions.filter(item => state.active.includes(item.sourceId) && item.after !== undefined)
    .map(item => (state.enteredAt[item.sourceId] || 0) + item.after!).filter(time => time > state.time);
  const queued = state.queue.filter(item => item.at > state.time).map(item => item.at);
  const wakeTime = Math.min(...delayed, ...queued);
  if (!Number.isFinite(wakeTime)) return current;
  state.time = wakeTime;
  return simulationBranches(model, state);
}
function executeSimulationStep(transitionId?: string) {
  if ((!simulationModel || !simulationState) && !resetSimulation()) return false;
  if (!simulationModel || !simulationState || simulationDiagnostics.some(item => item.severity === "error")) return false;
  const branches = simulationBranchesIncludingNextWake(simulationModel, simulationState);
  const selectedTransitionId = transitionId || (branches.some(branch => branch.id === simulationPlayback.selectedBranchId) ? simulationPlayback.selectedBranchId : "");
  if (!selectedTransitionId && branches.length > 1) {
    simulationRunning = false;
    simulationPlayback = { ...simulationPlayback, mode: "awaiting-choice", eligibleBranchIds: branches.map(item => item.id), selectedBranchId: "", traversedRelationshipId: "", message: "Select a highlighted transition, then press Run or Step" };
    renderArchitecture(); renderDetachedArchitecture();
    return false;
  }
  const before = simulationState;
  const beforeTraceLength = before.trace.length;
  const next = stepSimulation(simulationModel, before, selectedTransitionId || transitionId);
  simulationState = next;
  const trace = next.trace.at(-1);
  if (next.trace.length > beforeTraceLength && trace) {
    const transition = simulationModel.transitions.find(item => item.id === trace.transitionId);
    const changedVariables = Object.keys(next.variables).filter(key => before.variables[key] !== next.variables[key]).map(key => `${key}=${String(next.variables[key])}`);
    const data = [...changedVariables, ...(trace.event ? [`event ${trace.event}`] : []), ...((transition?.emits || []).map(event => `emit ${event}`))];
    simulationPlayback = {
      ...simulationPlayback, mode: "paused", diagramId: simulationModel.diagramId, traversedRelationshipId: trace.transitionId,
      completedRelationshipIds: [...new Set([...simulationPlayback.completedRelationshipIds, trace.transitionId])],
      eligibleBranchIds: [], selectedBranchId: "", changedData: data, message: `${trace.message} · ${trace.time} ms`
    };
  } else {
    simulationRunning = false;
    simulationPlayback = { ...simulationPlayback, mode: "blocked", traversedRelationshipId: "", eligibleBranchIds: [], selectedBranchId: "", changedData: [], message: "Simulation stopped: no enabled transition" };
  }
  if (next.active.length && next.active.every(id => simulationModel!.finalStateIds.includes(id))) {
    simulationRunning = false;
    simulationPlayback.mode = "complete";
    simulationPlayback.message = `Simulation completed at ${next.time} ms`;
  } else if (simulationRunning) simulationPlayback.mode = "running";
  renderArchitecture();
  renderDetachedArchitecture();
  return next.trace.length > beforeTraceLength;
}
function runSimulationTick() {
  if (!simulationRunning || !simulationModel || !simulationState) return;
  const branches = simulationBranches(simulationModel, simulationState);
  if (branches.length > 1) { executeSimulationStep(); return; }
  executeSimulationStep();
  if (!simulationRunning || !simulationState || simulationState.steps >= simulationModel.bounds.maxTransitions) return;
  simulationTimer = setTimeout(runSimulationTick, Math.max(160, 650 / simulationPlayback.speed));
}
function runSimulation() {
  if (simulationRunning) {
    simulationRunning = false;
    if (simulationTimer) clearTimeout(simulationTimer);
    simulationPlayback.mode = "paused";
    renderArchitecture(); renderDetachedArchitecture();
    return;
  }
  if (!simulationState || simulationPlayback.mode === "complete" || simulationPlayback.mode === "blocked") {
    if (!resetSimulation()) return;
  }
  if (!simulationModel || !simulationState) return;
  simulationRunning = true;
  simulationPlayback.mode = "running";
  runSimulationTick();
}
function focusSimulationSource(line: number, modelId = "") {
  const diagram = selectedSimulationDiagram();
  state.architecture.activeDiagramId = diagram.id;
  architectureSelectedId = diagram.relationships.some(item => item.id === modelId) ? `edge:${modelId}` : modelId;
  showView("architecture");
  renderArchitecture();
  const editor = $<HTMLTextAreaElement>("#plantuml-source"); const lines = editor.value.split(/\r?\n/);
  const start = lines.slice(0, Math.max(0, line - 1)).reduce((total, item) => total + item.length + 1, 0);
  editor.focus(); editor.setSelectionRange(start, start + (lines[line - 1]?.length || 0));
}

// Feature registry: this is the single manually editable list for navigation,
// page titles, URL validation, ordering, and rendering. A feature also needs a
// matching `<section id="<id>-view">` in index.html.
const FEATURES = [
  { id: "overview", title: "Project overview", shortTitle: "Overview", icon: "⌂", purpose: "Understand project readiness and continue the most important engineering work.", render: renderMetrics },
  { id: "notepad", title: "Engineering notes", icon: "✎", purpose: "Capture design reasoning, calculations, assumptions, and stakeholder input.", render: renderNotepad },
  { id: "workflow", title: "Engineering workflow", shortTitle: "Workflow", icon: "↳", purpose: "Plan, perform, and review the activities that turn engineering work into defensible evidence.", render: renderWorkflow },
  { id: "architecture", title: "System architecture", shortTitle: "Architecture", icon: "⌘", purpose: "Define system boundaries, components, interfaces, behavior, and safety constraints.", render: renderArchitecture },
  { id: "situations", title: "Operational situations", icon: "◎", purpose: "Describe the operating contexts, modes, people, and environments relevant to risk.", render: () => renderCatalog("situations") },
  { id: "hazards", title: "Hazard catalogue", icon: "◇", purpose: "Record hazardous conditions and connect them to system context and controls.", render: () => renderCatalog("hazards") },
  { id: "sil", title: "AMR SIL assessment", icon: "▱", purpose: "Estimate target integrity levels from documented operating-zone risk evidence.", render: renderSil },
  { id: "quantitative", title: "Quantitative safety", icon: "∑", purpose: "Evaluate failure rates, diagnostic coverage, and integrity targets.", render: renderQuantitative },
  { id: "fmeda", title: "FMEDA worksheet", shortTitle: "FMEDA", icon: "ƒ", purpose: "Classify component failure modes and quantify diagnostic effectiveness.", render: renderFmeda },
  { id: "fault-tree", title: "Fault tree analysis", shortTitle: "Fault tree", icon: "⊢", purpose: "Model combinations of faults that can produce an unacceptable top event.", render: () => { renderFaultTreeBuilder(); renderFaultTree(); } },
  { id: "hara", title: "ISO 26262 HARA", shortTitle: "HARA", icon: "△", purpose: "Assess hazardous events and derive automotive safety goals and integrity levels.", render: renderHara },
  { id: "fmea", title: "FMEA worksheet", shortTitle: "FMEA", icon: "≡", purpose: "Prioritize failure modes and define actions that reduce design risk.", render: renderFmea },
  { id: "requirements", title: "Safety requirements", icon: "✓", purpose: "Specify traceable, testable controls with clear acceptance criteria.", render: renderRequirements },
  { id: "assurance", title: "Lifecycle assurance", shortTitle: "Assurance", icon: "◆", purpose: "Connect verification, evidence, decisions, changes, and claims for release review.", render: renderAssurance }
];
function featureById(id) { return FEATURES.find(feature => feature.id === id); }
function featureHasArtifacts(id) {
  const collections = {
    architecture: state.components,
    situations: state.situations,
    hazards: state.hazards,
    sil: state.silAssessments,
    quantitative: state.quantitative?.components,
    fmeda: state.fmeda?.rows,
    "fault-tree": state.faultTree?.dsl?.includes("basic ") ? [state.faultTree.dsl] : [],
    hara: state.hara,
    fmea: state.fmea,
    requirements: state.requirements,
    assurance: Object.values(state.assurance || {}).flat()
  };
  return !Object.prototype.hasOwnProperty.call(collections, id) || Boolean(collections[id]?.length);
}
function recommendedWorkflowActivity() {
  const activities = state.workflow?.activities || [];
  return activities.find(activity => activity.status !== "Complete" || (featureById(activity.analysis) && !featureHasArtifacts(activity.analysis)));
}
function navigationItem(feature, extraClass = "", routeAttribute = "data-view", instance: any = null) {
  return `<button class="nav-item ${extraClass} ${feature.id === activeView() && (!instance || activeFeatureInstance(feature.id)?.id === instance.id) ? "active" : ""}" ${routeAttribute}="${feature.id}" ${instance ? `data-feature-instance="${instance.id}"` : ""} title="${esc(instance?.name || feature.title)}"><span class="nav-icon" aria-hidden="true">${feature.icon}</span><span class="nav-label">${esc(instance?.name || feature.shortTitle || feature.title)}</span>${instance ? `<small class="instance-badge">${instance.storageMode === "shared" ? "Shared" : "Independent"}</small>` : ""}</button>`;
}
function renderNavigation() {
  const recommended = recommendedWorkflowActivity();
  const recentFeatures = recentFeatureTargets();
  const mostRecent = recentFeatures[0];
  const workflow = state.workflow || engineeringWorkflowTemplate();
  const placedInstanceIds = new Set(workflow.phases.flatMap(phase => phase.featureInstanceIds || []));
  const phaseHtml = workflow.phases.map((phase, index) => {
    const activities = workflow.activities.filter(activity => activity.phaseId === phase.id);
    const complete = activities.filter(activity => activity.status === "Complete" && (!featureById(activity.analysis) || featureHasArtifacts(activity.analysis))).length;
    const stageInstances = (phase.featureInstanceIds || []).map(id => featureInstanceById(id)).filter(Boolean);
    const isActive = stageInstances.some(instance => instance.id === activeFeatureInstance(activeView())?.id) || activities.some(activity => activity.id === recommended?.id);
    const phaseSummary = activities.length ? `${complete}/${activities.length} activities ready` : `${stageInstances.length} feature${stageInstances.length === 1 ? "" : "s"}`;
    const phaseProgress = activities.length ? complete / activities.length * 100 : stageInstances.length ? 100 : 0;
    return `<details class="nav-stage ${mostRecent?.phase?.id === phase.id ? "last-worked-phase" : ""}" ${isActive || mostRecent?.phase?.id === phase.id ? "open" : ""}>
      <summary title="${esc(phase.name)}"><span class="stage-number">${index + 1}</span><span class="nav-stage-copy"><strong>${esc(phase.name)}</strong><small>${esc(phaseSummary)}</small></span><span class="stage-progress" aria-label="${esc(phaseSummary)}"><i style="width:${phaseProgress}%"></i></span></summary>
      <div class="nav-activities">${stageInstances.map(instance => {
        const feature = featureById(instance.featureId);
        const linked = activities.filter(activity => activity.analysis === feature.id);
        const ready = featureHasArtifacts(feature.id) && (!linked.length || linked.every(activity => activity.status === "Complete"));
        return `<button class="nav-activity ${mostRecent?.instance.id === instance.id && mostRecent.phase?.id === phase.id ? "last-worked" : recommended?.analysis === feature.id ? "recommended" : ""} ${instance.id === activeFeatureInstance(feature.id)?.id && feature.id === activeView() ? "active" : ""}" data-workflow-view="${feature.id}" data-feature-instance="${instance.id}" data-phase-id="${phase.id}" title="${esc(instance.name)}"><span class="activity-state ${ready ? "ready" : linked.some(activity => activity.status === "In progress") ? "working" : ""}"></span><span>${esc(instance.name)}</span>${mostRecent?.instance.id === instance.id && mostRecent.phase?.id === phase.id ? "<small>Last visited</small>" : ""}</button>`;
      }).join("") || '<span class="nav-empty">No features in this phase</span>'}<button class="nav-phase-manage" type="button" data-manage-stage-tools="${phase.id}"><span aria-hidden="true">＋</span> Add or manage features</button></div>
    </details>`;
  }).join("");
  const recentHtml = recentFeatures.map(({ instance, phase }) => {
    const feature = featureById(instance.featureId);
    return `<button class="recent-feature" type="button" data-recent-view="${feature.id}" data-feature-instance="${instance.id}" ${phase ? `data-phase-id="${phase.id}"` : ""} title="${esc(`${instance.name} · ${phase?.name || "Unplaced"}`)}"><span class="activity-state"></span><span class="recent-feature-copy"><strong>${esc(instance.name)}</strong><small>${esc(phase?.name || "All features · Unplaced")}</small></span></button>`;
  }).join("") || '<span class="recent-features-empty">Open a feature to build your recent history.</span>';
  const catalog = FEATURES.filter(feature => ASSIGNABLE_FEATURE_IDS.includes(feature.id));
  const instanceItems = state.featureInstances.map(instance => `<div class="feature-instance-row">${navigationItem(featureById(instance.featureId), placedInstanceIds.has(instance.id) ? "placed-feature" : "unplaced-feature", "data-view", instance)}<button class="mini-btn" type="button" data-rename-feature="${instance.id}" title="Rename ${esc(instance.name)}">✎</button>${instance.storageMode === "owned" ? `<button class="mini-btn" type="button" data-delete-feature="${instance.id}" title="Delete ${esc(instance.name)}">×</button>` : ""}</div>`).join("");
  $("#main-nav").innerHTML = `<div class="nav-primary">${navigationItem(featureById("overview"), "", "data-primary-view")}
    <details class="recent-features"><summary class="recent-features-heading"><span class="continue-icon" aria-hidden="true">↻</span><span class="nav-label"><strong id="recent-features-title">Recently Visited Features</strong><small>Jump back to recent work</small></span><span class="recent-features-chevron" aria-hidden="true">⌄</span></summary><div class="recent-feature-list">${recentHtml}</div></details>
    ${navigationItem(featureById("workflow"), "", "data-primary-view")}</div>
    <div class="nav-section-label">Project phases</div><div class="nav-stages">${phaseHtml}</div>
    <details class="all-tools"><summary title="All features"><span class="nav-icon">⌘</span><span class="nav-label">All features</span></summary>
      <label class="tool-search"><span>⌕</span><input id="tool-search" type="search" placeholder="Find a feature…" aria-label="Find a feature" /></label>
      <div class="feature-catalog-label">Feature catalog</div><div class="tool-list feature-types">${catalog.map(feature => `<button class="nav-item utility-tool" type="button" data-create-feature="${feature.id}" title="Add ${esc(feature.title)}"><span class="nav-icon">${feature.icon}</span><span class="nav-label">${esc(feature.shortTitle || feature.title)}</span><small>Add</small></button>`).join("")}</div>
      <div class="feature-catalog-label">Project instances</div><div class="tool-list feature-instances">${instanceItems}</div>
    </details>`;
}
function validateFeatureRegistry() {
  const ids = new Set();
  for (const feature of FEATURES) {
    if (ids.has(feature.id)) throw new Error(`Duplicate feature id: ${feature.id}`);
    ids.add(feature.id);
    if (!document.querySelector(`#${feature.id}-view`)) throw new Error(`Feature view is missing: #${feature.id}-view`);
  }
}
function renderAll() {
  renderWorkspaceControls();
  FEATURES.forEach(feature => feature.render());
  renderNavigation();
}

// Feature dialog adapters. They translate feature state into form controls.
function fillRowForm(row: FeatureRecord = {}) {
  const form = $("#row-form");
  form.reset();
  $("#row-dialog-title").textContent = row.id ? "Edit failure mode" : "Add failure mode";
  form.elements.id.value = row.id || "";
  form.elements.component.innerHTML = options(state.components, row.component);
  form.elements.hazard.innerHTML = options(state.hazards, row.hazard, true);
  form.elements.situation.innerHTML = options(state.situations, row.situation, true);
  ["failureMode", "effect", "severity", "occurrence", "detection", "action"].forEach(key => { if (row[key] !== undefined) form.elements[key].value = row[key]; });
  $("#custom-row-fields").innerHTML = state.customColumns.map(column => `<label><span>${esc(column.label)}</span><input name="custom_${esc(column.key)}" value="${esc(row.custom?.[column.key] || "")}" /></label>`).join("");
  $("#row-dialog").showModal();
}
function fillWorkflowActivityForm(activity: FeatureRecord = {}) {
  const form = $("#workflow-activity-form"); form.reset();
  $("#workflow-activity-title").textContent = activity.id ? "Edit activity" : "Add activity";
  form.elements.id.value = activity.id || "";
  form.elements.phaseId.innerHTML = state.workflow.phases.map(phase => `<option value="${esc(phase.id)}">${esc(phase.name)}</option>`).join("");
  form.elements.predecessor.innerHTML = `<option value="">No predecessor</option>${state.workflow.activities.filter(item => item.id !== activity.id).map(item => `<option value="${esc(item.id)}">${esc(item.title)}</option>`).join("")}`;
  ["phaseId", "owner", "predecessor", "title", "analysis", "status", "standardReference"].forEach(key => { if (activity[key] !== undefined) form.elements[key].value = activity[key]; });
  prepareWorkflowRichEditors(form, activity);
  $("#workflow-activity-dialog").showModal();
}
function workflowRichToolbar() {
  return `<div class="workflow-rich-toolbar" role="toolbar" aria-label="Text formatting"><button type="button" data-workflow-command="formatBlock" data-value="p" title="Paragraph">¶</button><button type="button" data-workflow-command="formatBlock" data-value="h3" title="Heading">H</button><button type="button" data-workflow-command="bold" title="Bold"><strong>B</strong></button><button type="button" data-workflow-command="italic" title="Italic"><em>I</em></button><button type="button" data-workflow-command="underline" title="Underline"><u>U</u></button><button type="button" data-workflow-command="strikeThrough" title="Strike-through"><s>S</s></button><button type="button" data-workflow-command="insertUnorderedList" title="Bulleted list">•</button><button type="button" data-workflow-command="insertOrderedList" title="Numbered list">1.</button><button type="button" data-workflow-command="formatBlock" data-value="pre" title="Code block">&lt;/&gt;</button><button type="button" data-workflow-command="createLink" title="Link">🔗</button><button type="button" data-workflow-insert-table title="Insert table">▦</button><button type="button" data-workflow-command="removeFormat" title="Clear formatting">Tx</button></div>`;
}
function prepareWorkflowRichEditors(form: HTMLFormElement, record: FeatureRecord = {}) {
  form.querySelectorAll<HTMLElement>("[data-rich-name]").forEach(editor => {
    const key = editor.dataset.richName;
    if (!editor.previousElementSibling?.classList.contains("workflow-rich-toolbar")) editor.insertAdjacentHTML("beforebegin", workflowRichToolbar());
    editor.innerHTML = richHtml(record[key]);
  });
}
function workflowRichFormValue(form: HTMLFormElement, key: string) {
  return richTextValue(form.querySelector<HTMLElement>(`[data-rich-name="${key}"]`)?.innerHTML || "");
}
function fillWorkflowPhaseForm(phase: FeatureRecord = {}) {
  const form = $("#workflow-phase-form") as HTMLFormElement; form.reset();
  form.querySelector<HTMLInputElement>("[name=id]").value = phase.id || ""; form.querySelector<HTMLInputElement>("[name=name]").value = phase.name || "";
  $("#workflow-phase-title").textContent = phase.id ? "Edit engineering phase" : "Add engineering phase";
  prepareWorkflowRichEditors(form, { purpose: phase.purpose || "" });
  $("#workflow-phase-dialog").showModal();
}
function uniqueFeatureInstanceName(featureId, requested, exceptId = "") {
  const name = requireValue(requested, "Feature instance name");
  const duplicate = state.featureInstances.find(instance => instance.featureId === featureId && instance.id !== exceptId && sameIdentifier(instance.name, name));
  if (duplicate) throw new Error(`Feature instance name "${name}" is already used for ${FEATURE_DEFAULT_NAMES[featureId]}.`);
  return name;
}
function openFeatureInstanceDialog(featureId, instanceId = "") {
  const feature = featureById(featureId); const instance = featureInstanceById(instanceId); if (!feature) return;
  if (!OWNED_FEATURE_IDS.has(featureId) && !instance) {
    const shared = state.featureInstances.find(item => item.featureId === featureId);
    if (shared && $("#stage-tools-dialog").open && !editedStageToolIds.includes(shared.id)) { editedStageToolIds.push(shared.id); renderStageToolEditor(); return; }
    if (shared) return showView(featureId, "push", shared.id);
  }
  const form = $("#feature-instance-form") as HTMLFormElement; form.reset();
  form.querySelector<HTMLInputElement>("[name=featureId]").value = featureId; form.querySelector<HTMLInputElement>("[name=instanceId]").value = instance?.id || "";
  form.querySelector<HTMLInputElement>("[name=name]").value = instance?.name || `${FEATURE_DEFAULT_NAMES[featureId]}${state.featureInstances.some(item => item.featureId === featureId) ? ` ${state.featureInstances.filter(item => item.featureId === featureId).length + 1}` : ""}`;
  const sources = state.featureInstances.filter(item => item.featureId === featureId && item.storageMode === "owned");
  form.querySelector<HTMLSelectElement>("[name=sourceId]").innerHTML = `<option value="">Start blank</option>${sources.map(item => `<option value="${item.id}" ${item.id === activeFeatureInstance(featureId)?.id ? "selected" : ""}>Copy ${esc(item.name)}</option>`).join("")}`;
  $("#feature-source-field").hidden = Boolean(instance) || !OWNED_FEATURE_IDS.has(featureId);
  $("#feature-instance-title").textContent = instance ? `Rename ${feature.title}` : `Add ${feature.title}`;
  $("#feature-instance-copy").textContent = instance ? "Names distinguish feature instances throughout the project." : sources.length ? "Choose an existing instance to duplicate its data, or start with a blank independent instance." : "Create the first independent instance of this feature.";
  $("#feature-instance-dialog").showModal();
}
function openPhaseDeletion(phaseId) {
  const phase = state.workflow.phases.find(item => item.id === phaseId); if (!phase) return;
  const activities = state.workflow.activities.filter(activity => activity.phaseId === phaseId);
  if (activities.length) {
    pendingStructureDeletion = null; $("#structure-delete-title").textContent = `${phase.name} cannot be deleted`;
    $("#structure-delete-copy").textContent = `Move or delete the ${activities.length} workflow activit${activities.length === 1 ? "y" : "ies"} listed below before deleting this phase.`;
    $("#structure-delete-impact").innerHTML = activities.map(activity => `<div class="management-row"><div><strong>${esc(activity.title)}</strong><span>${esc(activity.status)}</span></div></div>`).join("");
    $("#structure-delete-data-option").hidden = true; (document.querySelector("#structure-delete-form .danger") as HTMLButtonElement).disabled = true; $("#structure-delete-dialog").showModal(); return;
  }
  const orphaned = (phase.featureInstanceIds || []).map(id => featureInstanceById(id)).filter(instance => instance && !state.workflow.phases.some(other => other.id !== phase.id && other.featureInstanceIds?.includes(instance.id)));
  pendingStructureDeletion = { kind: "phase", id: phase.id, orphanedIds: orphaned.map(instance => instance.id) };
  $("#structure-delete-title").textContent = `Delete ${phase.name}?`;
  $("#structure-delete-copy").textContent = "The phase will be removed. Feature data is retained in All features unless you explicitly choose permanent deletion.";
  $("#structure-delete-impact").innerHTML = orphaned.length ? orphaned.map(instance => `<div class="management-row"><div><strong>${esc(instance.name)}</strong><span>${instance.storageMode === "shared" ? "Shared project data" : "Independent feature data"}</span></div></div>`).join("") : '<p class="workflow-empty">No feature instance becomes unplaced.</p>';
  $("#structure-delete-data-option").hidden = !orphaned.some(instance => instance.storageMode === "owned");
  $("#structure-delete-form").reset(); (document.querySelector("#structure-delete-form .danger") as HTMLButtonElement).disabled = false; $("#structure-delete-dialog").showModal();
}
function openFeatureDeletion(instanceId) {
  const instance = featureInstanceById(instanceId); if (!instance) return;
  const phases = state.workflow.phases.filter(phase => phase.featureInstanceIds?.includes(instance.id));
  pendingStructureDeletion = { kind: "feature", id: instance.id, phaseIds: phases.map(phase => phase.id), orphanedIds: [instance.id] };
  $("#structure-delete-title").textContent = `Delete ${instance.name}?`;
  $("#structure-delete-copy").textContent = phases.length ? "This instance will be removed from every listed phase before its data is deleted." : "This unplaced feature instance and its data will be permanently deleted.";
  $("#structure-delete-impact").innerHTML = phases.length ? phases.map(phase => `<div class="management-row"><div><strong>${esc(phase.name)}</strong><span>Feature placement will be removed</span></div></div>`).join("") : '<p class="workflow-empty">This feature is not placed in a phase.</p>';
  $("#structure-delete-data-option").hidden = true; $("#structure-delete-form").reset(); $("#structure-delete-dialog").showModal();
  (document.querySelector("#structure-delete-form .danger") as HTMLButtonElement).disabled = false;
}
function renderStageToolEditor() {
  $("#stage-tools-list").innerHTML = ASSIGNABLE_FEATURE_IDS.map(featureId => {
    const feature = featureById(featureId); const instances = state.featureInstances.filter(instance => instance.featureId === featureId);
    return `<section class="stage-feature-group"><div class="stage-feature-heading"><span class="nav-icon">${feature.icon}</span><div><strong>${esc(feature.title)}</strong><small>${esc(feature.purpose)}</small></div><button type="button" class="button secondary small" data-create-feature="${feature.id}">${instances.length ? OWNED_FEATURE_IDS.has(feature.id) ? "New copy" : "Add shared" : "Add feature"}</button></div>${instances.map(instance => {
      const selectedIndex = editedStageToolIds.indexOf(instance.id); const selected = selectedIndex >= 0;
      const placements = state.workflow.phases.filter(phase => phase.featureInstanceIds?.includes(instance.id)).map(phase => phase.name);
      return `<div class="stage-tool-row ${selected ? "selected" : ""}"><label><input type="checkbox" data-stage-tool="${instance.id}" ${selected ? "checked" : ""}/><span><strong>${esc(instance.name)}</strong><small>${instance.storageMode === "shared" ? "Shared project data" : "Independent data"}${placements.length ? ` · ${esc(placements.join(", "))}` : " · Unplaced"}</small></span></label><div><button type="button" class="mini-btn" data-rename-feature="${instance.id}" title="Rename">✎</button><button type="button" class="mini-btn" data-move-stage-tool="${instance.id}" data-direction="-1" ${!selected || selectedIndex === 0 ? "disabled" : ""}>↑</button><button type="button" class="mini-btn" data-move-stage-tool="${instance.id}" data-direction="1" ${!selected || selectedIndex === editedStageToolIds.length - 1 ? "disabled" : ""}>↓</button></div></div>`;
    }).join("")}</section>`;
  }).join("");
}
function openStageTools(phaseId: string) {
  const phase = state.workflow.phases.find(item => item.id === phaseId); if (!phase) return;
  const form = $<HTMLFormElement>("#stage-tools-form"); form.querySelector<HTMLInputElement>("[name=phaseId]").value = phase.id;
  editedStageToolIds = [...(phase.featureInstanceIds || [])]; $("#stage-tools-title").textContent = `${phase.name} features`; renderStageToolEditor(); $("#stage-tools-dialog").showModal();
}

function openCatalog(group) {
  $("#catalog-form").reset();
  $("#catalog-form").elements.catalog.value = group;
  $("#catalog-title").textContent = group === "hazards" ? "Add hazard" : "Add operational situation";
  $("#category-field").style.display = group === "hazards" ? "" : "none";
  $("#catalog-dialog").showModal();
}
function fillRequirementForm(requirement: FeatureRecord = {}) {
  const form = $("#requirement-form"); form.reset();
  $("#requirement-dialog-title").textContent = requirement.id ? "Edit requirement" : "Add requirement";
  form.elements.originalId.value = requirement.id || "";
  form.elements.hazard.innerHTML = options(state.hazards, requirement.hazard);
  form.elements.component.innerHTML = options(state.components, requirement.component);
  ["id", "status", "text", "verification"].forEach(key => { if (requirement[key] !== undefined) form.elements[key].value = requirement[key]; });
  $("#requirement-dialog").showModal();
}
function renderColumns() {
  $("#column-list").innerHTML = state.customColumns.length ? state.customColumns.map(x => `<div class="column-entry"><span>${esc(x.label)}</span><button type="button" class="remove-column" data-delete-column="${x.key}">Remove</button></div>`).join("") : `<p class="dialog-copy">No additional columns yet.</p>`;
}
function fillHaraForm(row: FeatureRecord = {}) {
  const form = $("#hara-form"); form.reset();
  $("#hara-dialog-title").textContent = row.id ? "Edit hazardous event" : "Add hazardous event";
  form.elements.id.value = row.id || "";
  form.elements.hazard.innerHTML = options(state.hazards, row.hazard);
  form.elements.situation.innerHTML = options(state.situations, row.situation);
  form.elements.safetyGoal.innerHTML = options(state.safetyGoals.map(goal => ({ id: goal.id, name: goal.text })), row.safetyGoal, true);
  ["eventId", "malfunction", "consequence", "severity", "exposure", "controllability"].forEach(key => { if (row[key] !== undefined) form.elements[key].value = row[key]; });
  const fields = (state.haraTemplate?.fields || []).filter(field => !field.archived && field.visible !== false);
  $("#hara-custom-fields").innerHTML = fields.map(field => haraCustomInput(field, row.custom?.[field.key] ?? field.defaultValue)).join("");
  updateAsilPreview(); $("#hara-dialog").showModal();
}

function formatHaraCustomValue(field, value) {
  if (field.type === "checkbox") return value === true || value === "true" ? "Yes" : "No";
  return esc(value === undefined || value === null || value === "" ? "—" : String(value));
}

function haraCustomInput(field, value) {
  const name = `custom_${field.key}`; const required = field.required ? "required" : ""; const help = field.helpText ? `<small>${esc(field.helpText)}</small>` : "";
  let control;
  if (field.type === "textarea") control = `<textarea name="${esc(name)}" ${required}>${esc(value || "")}</textarea>`;
  else if (field.type === "select") control = `<select name="${esc(name)}" ${required}><option value="">Choose…</option>${(field.options || []).map(option => `<option ${String(value ?? "") === option ? "selected" : ""}>${esc(option)}</option>`).join("")}</select>`;
  else if (field.type === "checkbox") control = `<input type="checkbox" name="${esc(name)}" ${value === true || value === "true" ? "checked" : ""} />`;
  else control = `<input type="${field.type === "number" || field.type === "date" ? field.type : "text"}" name="${esc(name)}" value="${esc(value ?? "")}" ${required} />`;
  return `<label class="${field.type === "textarea" ? "wide" : ""}"><span>${esc(field.label)}${field.required ? " *" : ""}</span>${control}${help}</label>`;
}

function normalizeHaraFieldKey(label) { return String(label || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, ""); }
function renderHaraTemplate() {
  const fields = state.haraTemplate.fields || [];
  $("#hara-template-fields").innerHTML = fields.length ? fields.map((field, index) => `<article class="management-row ${field.archived ? "is-archived" : ""}"><div><strong>${esc(field.label)}</strong><span>${esc(field.type)} · ${field.required ? "Required" : "Optional"}${field.archived ? " · Archived" : field.visible === false ? " · Hidden" : ""}</span></div><div class="row-actions"><button type="button" class="mini-btn" title="Move up" data-hara-field-up="${field.id}" ${index === 0 ? "disabled" : ""}>↑</button><button type="button" class="mini-btn" title="Move down" data-hara-field-down="${field.id}" ${index === fields.length - 1 ? "disabled" : ""}>↓</button><button type="button" class="mini-btn" title="Edit" data-hara-field-edit="${field.id}">✎</button><button type="button" class="mini-btn" title="${field.archived ? "Restore" : "Archive"}" data-hara-field-archive="${field.id}">${field.archived ? "↺" : "×"}</button></div></article>`).join("") : `<p class="dialog-copy">No custom fields. The locked ISO 26262 fields remain available.</p>`;
}
function resetHaraTemplateForm() {
  const form = $<HTMLFormElement>("#hara-template-form"); const elements = form.elements as any; form.reset(); elements.id.value = ""; $("#hara-field-options-wrap").style.display = "none";
}
function editHaraTemplateField(field) {
  resetHaraTemplateForm(); const form = $<HTMLFormElement>("#hara-template-form"); const elements = form.elements as any;
  elements.id.value = field.id; elements.label.value = field.label; elements.type.value = field.type; elements.helpText.value = field.helpText || ""; elements.options.value = (field.options || []).join("\n"); elements.defaultValue.value = field.defaultValue ?? ""; elements.required.checked = Boolean(field.required); $("#hara-field-options-wrap").style.display = field.type === "select" ? "" : "none";
}
function fillGoalForm(goal: FeatureRecord = {}) {
  const form = $("#goal-form"); form.reset();
  $("#goal-dialog-title").textContent = goal.id ? "Edit safety goal" : "Add safety goal";
  form.elements.originalId.value = goal.id || "";
  ["id", "text", "asil", "safeState", "ftti"].forEach(key => { if (goal[key] !== undefined) form.elements[key].value = goal[key]; });
  $("#goal-dialog").showModal();
}
function updateAsilPreview() {
  const form = $("#hara-form");
  $("#asil-preview").textContent = deriveAsil(form.elements.severity.value, form.elements.exposure.value, form.elements.controllability.value);
}
function fillSilForm(row: FeatureRecord = {}) {
  const form = $("#sil-form"); form.reset();
  $("#sil-dialog-title").textContent = row.id ? "Edit SIL assessment" : "Add SIL assessment";
  form.elements.id.value = row.id || "";
  form.elements.hazard.innerHTML = options(state.hazards, row.hazard);
  form.elements.situation.innerHTML = options(state.situations, row.situation);
  ["assessmentId", "safetyFunction", "hazardousEvent", "consequence", "frequency", "avoidance", "demand", "safeState", "evidence"].forEach(key => { if (row[key] !== undefined) form.elements[key].value = row[key]; });
  updateSilPreview(); $("#sil-dialog").showModal();
}
function updateSilPreview() {
  const form = $("#sil-form");
  $("#sil-preview").textContent = deriveSil(form.elements.consequence.value, form.elements.frequency.value, form.elements.avoidance.value, form.elements.demand.value);
}
function fillQuantitativeForm(row: FeatureRecord = {}) {
  const form = $("#quant-component-form"); form.reset();
  $("#quant-component-title").textContent = row.id ? "Edit component rate" : "Add component rate";
  form.elements.id.value = row.id || ""; form.elements.component.innerHTML = options(state.components, row.component);
  ["role", "lambdaTotal", "dangerousFraction", "diagnosticCoverage", "proofTestHours", "channels", "beta"].forEach(key => { if (row[key] !== undefined) form.elements[key].value = row[key]; });
  $("#quant-component-dialog").showModal();
}
function fillFmedaForm(row: FeatureRecord = {}) {
  const form = $("#fmeda-form"); form.reset();
  $("#fmeda-dialog-title").textContent = row.id ? "Edit FMEDA failure mode" : "Add FMEDA failure mode";
  form.elements.id.value = row.id || ""; form.elements.component.innerHTML = options(state.components, row.component);
  ["failureMode", "localEffect", "endEffect", "classification", "diagnostic", "expression"].forEach(key => { if (row[key] !== undefined) form.elements[key].value = row[key]; });
  updateExpressionPreview(); $("#fmeda-dialog").showModal();
}
function updateExpressionPreview() {
  try { $("#expression-preview").textContent = scientific(evaluateExpression($("#fmeda-form").elements.expression.value)); $("#expression-error").textContent = ""; }
  catch (error) { $("#expression-preview").textContent = "Invalid"; $("#expression-error").textContent = error.message; }
}
let menuReturnFocus: HTMLElement | null = null;
function closeWorkspaceMenu(restoreFocus = false) {
  $$(".workspace-menu").forEach(menu => { menu.hidden = true; });
  $$(".menu-trigger").forEach(button => button.setAttribute("aria-expanded", "false"));
  if (restoreFocus) menuReturnFocus?.focus();
}
function toggleApplicationMenu(button: HTMLElement) {
  const menu = document.getElementById(button.getAttribute("aria-controls"));
  const opening = menu.hidden;
  closeWorkspaceMenu();
  if (opening) {
    menuReturnFocus = button;
    menu.hidden = false;
    button.setAttribute("aria-expanded", "true");
  }
}
function commandCatalog() {
  const commands: FeatureRecord[] = [
    ["New Project", () => openNewProjectWizard(), "File"],
    ["Open Project", () => openWorkspaceDirectory(), "File"],
    ["Save Project", () => ($("#export-btn") as HTMLElement).click(), "File"],
    ["Save Checkpoint", () => $("#checkpoint-dialog").showModal(), "File"],
    ["Version History", () => { renderVersionHistory(); $("#version-history-dialog").showModal(); }, "File"],
    ["Project Details", openProjectDetails, "Project"],
    ["Archive Project", archiveActiveProject, "Project"],
    ["Manage Archived", () => { renderArchives(); $("#archives-dialog").showModal(); }, "Project"],
    ["Guide Center", () => openGuide("getting-started"), "Guide"]
  ].map(([label, run, group]) => ({ label, run, group }));
  FEATURES.forEach(feature => commands.push({ label: `Open ${feature.title}`, group: "Feature", run: () => showView(feature.id) }));
  GUIDE_ARTICLES.forEach(article => commands.push({ label: article.title, group: "Guide", run: () => openGuide(article.id) }));
  return commands;
}
let visibleCommands: FeatureRecord[] = [];
function renderCommandPalette(query = "") {
  const term = query.trim().toLowerCase();
  visibleCommands = commandCatalog().filter(item => !term || `${item.label} ${item.group}`.toLowerCase().includes(term)).slice(0, 12);
  $("#command-results").innerHTML = visibleCommands.length ? visibleCommands.map((item, index) => `<button type="button" role="option" data-command-index="${index}" class="${index === 0 ? "active" : ""}"><span>${esc(item.label)}</span><small>${esc(item.group)}</small></button>`).join("") : `<div class="empty-state">No matching command.</div>`;
}
function openCommandPalette() {
  const dialog = $("#command-palette-dialog") as HTMLDialogElement;
  ($("#command-search") as HTMLInputElement).value = "";
  renderCommandPalette();
  dialog.showModal();
  setTimeout(() => ($("#command-search") as HTMLInputElement).focus(), 0);
}

// Application shell and workspace events.
function setNavigationCollapsed(collapsed, persist = true) {
  document.body.classList.toggle("nav-collapsed", collapsed);
  $("#sidebar-collapse").setAttribute("aria-expanded", String(!collapsed));
  $("#sidebar-collapse").setAttribute("aria-label", collapsed ? "Expand navigation" : "Collapse navigation");
  $("#sidebar-collapse").textContent = collapsed ? "›" : "‹";
  if (persist) localStorage.setItem(NAV_COLLAPSED_KEY, String(collapsed));
}
function closeMobileNavigation() {
  document.body.classList.remove("mobile-nav-open");
  $("#mobile-nav-toggle").setAttribute("aria-expanded", "false");
  $("#sidebar-scrim").hidden = true;
}
$("#sidebar-collapse").addEventListener("click", () => setNavigationCollapsed(!document.body.classList.contains("nav-collapsed")));
$("#mobile-nav-toggle").addEventListener("click", () => {
  const open = !document.body.classList.contains("mobile-nav-open");
  document.body.classList.toggle("mobile-nav-open", open);
  $("#mobile-nav-toggle").setAttribute("aria-expanded", String(open));
  $("#sidebar-scrim").hidden = !open;
});
$("#sidebar-scrim").addEventListener("click", closeMobileNavigation);
$("#main-nav").addEventListener("input", event => {
  const input = eventElement(event).closest<HTMLInputElement>("#tool-search");
  if (!input) return;
  const query = input.value.trim().toLowerCase();
  $$("#main-nav .tool-list .nav-item").forEach(item => { item.hidden = !item.textContent.toLowerCase().includes(query); });
});
$("#main-nav").addEventListener("click", event => {
  const button = eventElement(event).closest<HTMLElement>("[data-view], [data-primary-view], [data-workflow-view], [data-recent-view]");
  const view = button?.dataset.view || button?.dataset.primaryView || button?.dataset.workflowView || button?.dataset.recentView;
  if (view) showView(view, "push", button?.dataset.featureInstance || "", button?.dataset.phaseId || "");
});
$("#workspace-select").addEventListener("change", event => switchWorkspace(event.target.value));
window.addEventListener("popstate", () => {
  refreshWorkspaceRegistry();
  const workspace = workspaceRegistry.workspaces.find(item => item.id === requestedWorkspaceId());
  if (workspace && workspace.id !== activeWorkspaceId()) switchWorkspace(workspace.id, false);
  showView(requestedView(), false);
  if (!workspace) updateBrowserLocation(activeWorkspace().id, activeView(), "replace");
});
$(".app-menus").addEventListener("click", event => {
  const trigger = eventElement(event).closest<HTMLElement>(".menu-trigger");
  if (trigger) { event.stopPropagation(); toggleApplicationMenu(trigger); return; }
  if (eventElement(event).closest("[role=menuitem]")) closeWorkspaceMenu();
});
$(".app-menus").addEventListener("keydown", event => {
  const target = eventElement(event) as HTMLElement;
  const menu = target.closest<HTMLElement>("[role=menu]");
  const trigger = target.closest<HTMLElement>(".menu-trigger");
  if (trigger && ["ArrowDown", "Enter", " "].includes(event.key)) {
    event.preventDefault(); toggleApplicationMenu(trigger);
    menuReturnFocus = trigger;
    trigger.parentElement.querySelector<HTMLElement>("[role=menu] button:not(:disabled)")?.focus();
  } else if (trigger && ["ArrowLeft", "ArrowRight"].includes(event.key)) {
    event.preventDefault();
    const triggers = $$<HTMLElement>(".menu-trigger");
    triggers[(triggers.indexOf(trigger) + (event.key === "ArrowRight" ? 1 : -1) + triggers.length) % triggers.length].focus();
  } else if (menu && ["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
    event.preventDefault();
    const items = $$<HTMLButtonElement>("button:not(:disabled)", menu);
    const index = Math.max(0, items.indexOf(target as HTMLButtonElement));
    const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    items[next]?.focus();
  }
});
document.addEventListener("click", event => { if (!eventElement(event).closest(".app-menus")) closeWorkspaceMenu(); });
document.addEventListener("keydown", event => {
  if (event.key === "Escape") closeWorkspaceMenu(true);
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") { event.preventDefault(); openCommandPalette(); }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "n") { event.preventDefault(); openNewProjectWizard(); }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "o") { event.preventDefault(); openWorkspaceDirectory(); }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") { event.preventDefault(); ($("#export-btn") as HTMLElement).click(); }
  if (event.key === "F1") { event.preventDefault(); openGuide(); }
  const editable = eventElement(event).closest("input, textarea, select, [contenteditable='true']");
  const architectureCanvasFocused = activeView() === "architecture" && architectureCanvasHasFocus();
  if (activeView() === "architecture" && !editable && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
    event.preventDefault(); const diagram = activeArchitectureDiagram(); setArchitectureElementSelection([...diagram.elements.map(item => item.id), ...diagram.relationships.map(item => `edge:${item.id}`)], diagram.elements[0]?.id || (diagram.relationships[0] ? `edge:${diagram.relationships[0].id}` : "")); renderArchitecture();
  }
  if (architectureCanvasFocused && !editable && event.key === "Tab" && architectureSelectedId.startsWith("edge:")) {
    if (cycleArchitectureRelationshipHandle(event.shiftKey)) event.preventDefault();
  }
  if (activeView() === "architecture" && !editable && event.key === "Escape") {
    if (architectureActiveHandle && architectureSelectedId.startsWith("edge:")) {
      event.preventDefault(); architectureActiveHandle = null; architectureActiveHandleRelationshipId = ""; syncArchitectureKeyboardHandles();
      ($("#architecture-stage") as HTMLElement).focus({ preventScroll: true });
      announceArchitectureKeyboardStatus("Whole connector selected. Press Tab to select an endpoint, waypoint, or label position.");
    } else { setArchitectureElementSelection([]); renderArchitecture(); }
  }
  if (activeView() === "architecture" && !editable && event.key === "Enter" && architectureSelectedId) {
    const target = architectureSelectedId.startsWith("edge:") ? $<HTMLElement>(`.uml-edge[data-id="${CSS.escape(architectureSelectedId.slice(5))}"]`) : $<HTMLElement>(`.uml-node[data-id="${CSS.escape(architectureSelectedId)}"]`);
    if (target) { event.preventDefault(); const bounds = target.getBoundingClientRect(); openArchitectureRichTextEditor(target, bounds.left + bounds.width / 2, bounds.top + bounds.height / 2); }
  }
  if ((event.key === "Delete" || event.key === "Backspace") && activeView() === "architecture" && architectureSelectedId && !editable) {
    event.preventDefault();
    deleteArchitectureSelection();
  }
  if (activeView() === "architecture" && !editable && (event.ctrlKey || event.metaKey) && ["c", "v", "d"].includes(event.key.toLowerCase())) {
    const diagram = activeArchitectureDiagram(); const key = event.key.toLowerCase(); event.preventDefault();
    if (key === "c") { const element = diagram.elements.find(item => item.id === architectureSelectedId); if (element) architectureClipboard = structuredClone(element); }
    if (key === "v" || key === "d") {
      const source = key === "d" ? diagram.elements.find(item => item.id === architectureSelectedId) : architectureClipboard;
      if (source) mutateArchitecture(current => { const copy = structuredClone(source); copy.id = `el_${crypto.randomUUID().slice(0, 8)}`; copy.name = `${source.name} copy`; copy.taggedValues.alias = architectureAlias(copy.name); copy.view.x += 20; copy.view.y += 20; current.elements.push(copy); current.modelElementIds.push(copy.id); architectureSelectedId = copy.id; });
    }
  }
  if (activeView() === "architecture" && !editable && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "g" && !event.shiftKey) {
    event.preventDefault(); groupArchitectureSelection();
  }
  if (activeView() === "architecture" && !editable && (event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "u") {
    event.preventDefault(); ungroupArchitectureSelection();
  }
  if (architectureCanvasFocused && !editable && architectureSelectedId && ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) {
    const canNudge = Boolean(architectureActiveHandle && architectureSelectedId.startsWith("edge:")) || selectedArchitectureElementIds().length > 0;
    if (canNudge) { event.preventDefault(); nudgeArchitectureSelection(event.key, event.shiftKey); }
  }
});
$("#new-workspace-btn").addEventListener("click", () => { requestPersistentBrowserStorage(); openNewProjectWizard(); });
$("#save-as-btn").addEventListener("click", () => { requestPersistentBrowserStorage(); void saveWorkspaceAs(); });
$("#save-artifact-btn").addEventListener("click", openSaveArtifactDialog);
$("#save-artifact-kind").addEventListener("change", event => {
  const definition = projectArtifactDefinitions().find(item => item.id === (event.target as HTMLSelectElement).value);
  if (definition) $("#save-artifact-file-name").value = definition.fileName;
});
$("#save-artifact-form").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.target as HTMLFormElement;
  try {
    const kind = (form.elements.namedItem("kind") as HTMLSelectElement).value;
    const fileName = (form.elements.namedItem("fileName") as HTMLInputElement).value;
    await saveProjectArtifact(kind, fileName);
    $("#save-artifact-dialog").close();
  } catch (error) { alert(error.message || "The artifact could not be saved."); }
});
$("#open-workspace-tab-btn").addEventListener("click", openActiveWorkspaceInNewTab);
$("#close-workspace-btn").addEventListener("click", closeActiveWorkspace);
$("#recent-workspaces-btn").addEventListener("click", () => { ($("#workspace-select") as HTMLSelectElement).focus(); });
$("#checkpoint-btn").addEventListener("click", () => { ($("#checkpoint-form") as HTMLFormElement).reset(); $("#checkpoint-dialog").showModal(); });
$("#version-history-btn").addEventListener("click", () => { renderVersionHistory(); $("#version-history-dialog").showModal(); });
$("#export-download-btn").addEventListener("click", () => downloadProject());
$("#edit-project-btn").addEventListener("click", openProjectDetails);
$("#hero-edit-project-btn").addEventListener("click", openProjectDetails);
$("#duplicate-project-btn").addEventListener("click", () => { void duplicateProject(); });
$("#archive-project-btn").addEventListener("click", archiveActiveProject);
$("#manage-archives-btn").addEventListener("click", () => { renderArchives(); $("#archives-dialog").showModal(); });
$("#storage-project-btn").addEventListener("click", () => {
  const storage = activeWorkspace().storage;
  alert(storage?.kind === "directory" ? `Connected to ${storage.directoryName || "project folder"} as ${storage.fileName}. Use Save As to reconnect.` : "This project is stored in this browser. Use Save As to connect a project folder.");
});
$("#project-details-form").addEventListener("submit", event => {
  event.preventDefault();
  try {
    const values = formValues(event.target as HTMLFormElement);
    const workspace = activeWorkspace();
    const other = allWorkspaceRecords().filter(item => item.id !== workspace.id);
    workspace.name = sameIdentifier(values.name, workspace.name) ? requireValue(values.name, "Project name") : requireUniqueIdentifier(other, requireValue(values.name, "Project name"), "Project name", { field: "name" });
    workspace.description = values.description.trim(); workspace.owner = values.owner.trim(); workspace.status = requireEnum(values.status, "Project status", PROJECT_STATUSES);
    workspace.updatedAt = new Date().toISOString();
    persistRegistry(); $("#project-details-dialog").close(); renderAll();
  } catch (error) { handleStructuredFormError(event.target as HTMLFormElement, error); }
});
$("#new-project-form").addEventListener("submit", async event => {
  event.preventDefault();
  const values = formValues(event.target as HTMLFormElement);
  let workspace;
  try {
    requireValue(values.description, "Project description"); requireValue(values.owner, "Project owner");
    if (values.templateId === "import") {
      ($("#workspace-file-input") as HTMLInputElement).dataset.pendingIdentity = JSON.stringify(values);
      $("#new-project-dialog").close(); ($("#workspace-file-input") as HTMLInputElement).click(); return;
    }
    let storage = null; let directory;
    if (values.storage === "folder") {
      if (typeof (window as any).showDirectoryPicker !== "function") throw new Error("Folder storage requires Chrome or Edge. Choose This browser or use a supported browser.");
      directory = await (window as any).showDirectoryPicker({ id: "asasbits-projects", mode: "readwrite", startIn: "documents" });
      storage = { kind: "directory", directoryName: directory.name || "Selected folder", fileName: projectFileName(values.name) };
    }
    workspace = createWorkspace(values.name, applyNewProjectStructure(migrateWorkspace(templateWorkspace(values.templateId))), storage, values);
    if (directory) { await storeDirectoryHandle(workspace.id, directory); await saveWorkspaceToDirectory(workspace); }
    $("#new-project-dialog").close(); renderAll();
  } catch (error) {
    if (error?.name !== "AbortError") handleStructuredFormError(event.target as HTMLFormElement, error);
    if (workspace && !workspaceRegistry.workspaces.includes(workspace)) workspace = null;
  }
});
$("#new-project-form").addEventListener("change", event => {
  const template = eventElement(event).closest<HTMLInputElement>("[name=templateId]"); if (template) loadNewProjectStructure(template.value);
});
$("#new-project-add-phase").addEventListener("click", () => { newProjectStructure.push({ id: crypto.randomUUID(), originalId: "", name: `Phase ${newProjectStructure.length + 1}`, purpose: "Describe what this phase should establish.", featureIds: [] }); renderNewProjectStructure(); });
$("#new-project-phases").addEventListener("input", event => {
  const control = eventElement(event).closest<HTMLInputElement | HTMLTextAreaElement>("[data-new-phase-field]"); if (!control) return;
  const phase = newProjectStructure.find(item => item.id === control.closest<HTMLElement>("[data-new-project-phase]")?.dataset.newProjectPhase); if (phase) phase[control.dataset.newPhaseField] = control.value;
});
$("#new-project-phases").addEventListener("change", event => {
  const input = eventElement(event).closest<HTMLInputElement>("[data-new-phase-feature]"); if (!input) return;
  const phase = newProjectStructure.find(item => item.id === input.closest<HTMLElement>("[data-new-project-phase]")?.dataset.newProjectPhase); if (!phase) return;
  phase.featureIds = input.checked ? [...new Set([...phase.featureIds, input.dataset.newPhaseFeature])] : phase.featureIds.filter(id => id !== input.dataset.newPhaseFeature);
});
$("#new-project-phases").addEventListener("click", event => {
  const row = eventElement(event).closest<HTMLElement>("[data-new-project-phase]"); if (!row) return; const index = newProjectStructure.findIndex(item => item.id === row.dataset.newProjectPhase);
  if (eventElement(event).closest("[data-new-phase-delete]")) { newProjectStructure.splice(index, 1); renderNewProjectStructure(); return; }
  const move = eventElement(event).closest<HTMLElement>("[data-new-phase-move]"); const next = index + Number(move?.dataset.newPhaseMove || 0); if (move && next >= 0 && next < newProjectStructure.length) { [newProjectStructure[index], newProjectStructure[next]] = [newProjectStructure[next], newProjectStructure[index]]; renderNewProjectStructure(); }
});
$("#checkpoint-form").addEventListener("submit", event => {
  event.preventDefault();
  try { const values = formValues(event.target as HTMLFormElement); saveCheckpoint(values.title, values.description); $("#checkpoint-dialog").close(); }
  catch (error) { alert(error.message); }
});
$("#command-palette-btn").addEventListener("click", openCommandPalette);
$("#command-search").addEventListener("input", event => renderCommandPalette((event.target as HTMLInputElement).value));
$("#command-search").addEventListener("keydown", event => {
  if (event.key === "ArrowDown") { event.preventDefault(); $("#command-results button")?.focus(); }
  if (event.key === "Enter" && visibleCommands[0]) { event.preventDefault(); $("#command-palette-dialog").close(); visibleCommands[0].run(); }
});
$("#command-results").addEventListener("click", event => {
  const item = eventElement(event).closest<HTMLElement>("[data-command-index]");
  if (!item) return;
  $("#command-palette-dialog").close(); visibleCommands[Number(item.dataset.commandIndex)]?.run();
});
$("#command-results").addEventListener("keydown", event => {
  if (!["ArrowDown", "ArrowUp", "Enter"].includes(event.key)) return;
  const buttons = $$<HTMLButtonElement>("button", $("#command-results"));
  const target = eventElement(event) as HTMLButtonElement;
  const index = buttons.indexOf(target);
  event.preventDefault();
  if (event.key === "Enter") { $("#command-palette-dialog").close(); visibleCommands[index]?.run(); }
  else buttons[(index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length]?.focus();
});

// Rich notepad and structured brainstorming events.
$("#notepad-toolbar").addEventListener("mousedown", event => {
  if (eventElement(event).closest("button")) event.preventDefault();
});
$("#notepad-toolbar").addEventListener("click", event => {
  const button = eventElement(event).closest<HTMLElement>("[data-note-command]");
  if (!button || !engineeringNotesEditor) return;
  engineeringNotesEditor.command(button.dataset.noteCommand, button.dataset.value);
  scheduleNotepadSave();
});
$("#notepad-style").addEventListener("change", event => {
  const value = (event.target as HTMLSelectElement).value;
  engineeringNotesEditor?.command(value === "paragraph" ? "paragraph" : "heading", value);
  scheduleNotepadSave();
});
$("#notepad-font-family").addEventListener("change", event => { engineeringNotesEditor?.command("font", (event.target as HTMLSelectElement).value); scheduleNotepadSave(); });
$("#notepad-font-size").addEventListener("change", event => { engineeringNotesEditor?.command("fontSize", (event.target as HTMLSelectElement).value); scheduleNotepadSave(); });
$("#notepad-line-height").addEventListener("change", event => { engineeringNotesEditor?.command("lineHeight", (event.target as HTMLSelectElement).value); scheduleNotepadSave(); });
function applyNotepadColour(kind: "text" | "highlight", color: string) {
  if (!engineeringNotesEditor) return;
  engineeringNotesEditor.command(kind === "text" ? "color" : "highlight", color);
  if (color) {
    const recent = state.notepad.recentColors[kind];
    state.notepad.recentColors[kind] = [color.toUpperCase(), ...recent.filter(item => item.toUpperCase() !== color.toUpperCase())].slice(0, 8);
  }
  $<HTMLElement>(`.note-colour-indicator.${kind === "text" ? "text" : "highlight"}`).style.background = color || (kind === "text" ? "#172033" : "transparent");
  $<HTMLDetailsElement>(`#notepad-${kind}-palette`)?.closest("details")?.removeAttribute("open");
  scheduleNotepadSave();
}
$("#notepad-toolbar").addEventListener("click", event => {
  const swatch = eventElement(event).closest<HTMLElement>("[data-note-colour]");
  if (swatch) applyNotepadColour(swatch.dataset.noteColour as "text" | "highlight", swatch.dataset.color || "");
  const clear = eventElement(event).closest<HTMLElement>("[data-note-clear-colour]");
  if (clear) applyNotepadColour(clear.dataset.noteClearColour as "text" | "highlight", "");
});
$("#notepad-text-custom").addEventListener("input", event => applyNotepadColour("text", (event.target as HTMLInputElement).value));
$("#notepad-highlight-custom").addEventListener("input", event => applyNotepadColour("highlight", (event.target as HTMLInputElement).value));
$("#notepad-save-btn").addEventListener("click", saveNotepad);
$("#notepad-editor").addEventListener("click", event => {
  const target = eventElement(event);
  selectNotepadCell(target.closest<HTMLTableCellElement>("td, th"));
  const link = target.closest<HTMLAnchorElement>("a[href^='#']");
  const artifact = link ? resolveNotepadArtifact(link.getAttribute("href")?.slice(1)) : null;
  if (artifact) { event.preventDefault(); showView(artifact[1]); }
});
window.addEventListener("beforeunload", event => {
  if (notepadDirty) saveNotepad(); else flushActiveEditors();
  scheduleRepositoryRegistryDiff(true);
  if (!repositoryDirtyProjects.size && !repositoryPendingSnapshots.size && !repositoryCommitQueues.size) return;
  event.preventDefault();
  event.returnValue = "";
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "hidden") return;
  if (notepadDirty) saveNotepad(); else flushActiveEditors();
  scheduleRepositoryRegistryDiff(true); void flushProjectRepository(activeWorkspaceId());
});
window.addEventListener("pagehide", () => {
  if (notepadDirty) saveNotepad(); else flushActiveEditors();
  scheduleRepositoryRegistryDiff(true); void flushProjectRepository(activeWorkspaceId());
});
$("#notepad-table-action").addEventListener("change", event => {
  const menu = event.target as HTMLSelectElement;
  if (menu.value) editNotepadTable(menu.value);
  menu.value = "";
});
$("#notepad-table-btn").addEventListener("click", () => { engineeringNotesEditor?.command("insertTable"); scheduleNotepadSave(); });
$("#notepad-page-break-btn").addEventListener("click", () => { engineeringNotesEditor?.insertPageBreak(); scheduleNotepadSave(); });
$("#notepad-raw-btn").addEventListener("click", () => { ($("#notepad-raw-form") as HTMLFormElement).reset(); $("#notepad-raw-dialog").showModal(); });
$("#notepad-raw-form").addEventListener("submit", event => {
  event.preventDefault(); const form = event.target as HTMLFormElement;
  engineeringNotesEditor?.insertRawNote(String(new FormData(form).get("source") || ""));
  $("#notepad-raw-dialog").close(); scheduleNotepadSave();
});
$("#notepad-convert-raw-btn").addEventListener("click", () => {
  try { engineeringNotesEditor?.convertRawNote(); scheduleNotepadSave(); }
  catch (error) { setNotepadPersistenceStatus(error instanceof Error ? error.message : "Select a raw note first.", "error"); }
});
$("#notepad-link-btn").addEventListener("click", () => { ($("#notepad-link-form") as HTMLFormElement).reset(); $("#notepad-link-dialog").showModal(); });
$("#notepad-link-form").addEventListener("submit", event => {
  event.preventDefault(); const href = String(new FormData(event.target as HTMLFormElement).get("href") || "").trim();
  try {
    if (engineeringNotesEditor?.editor.state.selection.empty) engineeringNotesEditor.editor.chain().focus().insertContent({ type: "text", text: href, marks: [{ type: "link", attrs: { href } }] }).run();
    else engineeringNotesEditor?.insertLink(href);
    $("#notepad-link-dialog").close(); scheduleNotepadSave();
  } catch (error) { setNotepadPersistenceStatus(error instanceof Error ? error.message : "The link is not permitted.", "error"); }
});
$("#notepad-artifact-btn").addEventListener("click", () => {
  $<HTMLSelectElement>("#notepad-artifact-form [name=artifact]").innerHTML = notepadArtifacts.map(([label, view]) => `<option value="${esc(view)}">${esc(label)}</option>`).join("");
  $("#notepad-artifact-dialog").showModal();
});
$("#notepad-artifact-form").addEventListener("submit", event => {
  event.preventDefault(); const match = resolveNotepadArtifact(new FormData(event.target as HTMLFormElement).get("artifact"));
  if (match) engineeringNotesEditor?.insertArtifact(match[0], match[1]);
  $("#notepad-artifact-dialog").close(); scheduleNotepadSave();
});
$("#notepad-math-btn").addEventListener("click", () => { ($("#notepad-equation-form") as HTMLFormElement).reset(); $("#notepad-equation-dialog").showModal(); });
$("#notepad-equation-form").addEventListener("submit", event => {
  event.preventDefault(); const expression = String(new FormData(event.target as HTMLFormElement).get("expression") || "");
  engineeringNotesEditor?.editor.chain().focus().insertContent({ type: "codeBlock", content: [{ type: "text", text: expression }] }).run();
  $("#notepad-equation-dialog").close(); scheduleNotepadSave();
});
$("#notepad-figure-btn").addEventListener("click", () => $("#notepad-figure-input").click());
$("#notepad-figure-input").addEventListener("change", event => {
  const input = event.target as HTMLInputElement; pendingNoteFigureFile = input.files?.[0] || null;
  if (!pendingNoteFigureFile) return;
  const form = $("#notepad-figure-form") as HTMLFormElement; form.reset();
  (form.elements.namedItem("caption") as HTMLInputElement).value = pendingNoteFigureFile.name;
  $("#notepad-figure-name").textContent = pendingNoteFigureFile.name; $("#notepad-figure-dialog").showModal();
});
$("#notepad-figure-form").addEventListener("submit", async event => {
  event.preventDefault(); if (!pendingNoteFigureFile) return;
  const file = pendingNoteFigureFile; const caption = String(new FormData(event.target as HTMLFormElement).get("caption") || file.name);
  try {
    if (!/^image\/(?:png|jpe?g|gif|webp|avif)$/i.test(file.type)) throw new Error("Use a PNG, JPEG, GIF, WebP, or AVIF image.");
    if (file.size > 25 * 1024 * 1024) throw new Error("Figures must be 25 MB or smaller.");
    if (!projectRepository) throw new Error("Durable image storage is unavailable.");
    persistState(); scheduleRepositoryRegistryDiff(true); await flushProjectRepository(activeWorkspaceId());
    const asset = await projectRepository.putAsset({ projectId: activeWorkspaceId(), blob: file, name: file.name, mimeType: file.type, metadata: { caption } });
    engineeringNotesEditor?.insertImage(asset.id, caption);
    if (engineeringNotesEditor) {
      const captionAt = engineeringNotesEditor.editor.state.selection.to;
      engineeringNotesEditor.editor.commands.insertContentAt(captionAt, { type: "paragraph", content: [{ type: "text", text: caption, marks: [{ type: "italic" }] }] });
    }
    engineeringNotesEditor?.refreshAssets(); pendingNoteFigureFile = null; $<HTMLInputElement>("#notepad-figure-input").value = ""; scheduleNotepadSave(); $("#notepad-figure-dialog").close();
  } catch (error) { setNotepadPersistenceStatus(error instanceof Error ? error.message : "The figure could not be stored.", "error"); }
});
$("#notepad-page-setup-btn").addEventListener("click", () => {
  if (!engineeringNotesEditor) return; const setup = engineeringNotesEditor.getPageSetup(); const form = $("#notepad-page-setup-form") as HTMLFormElement;
  const set = (name: string, value: string | number) => { (form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement).value = String(value); };
  set("format", setup.format); set("orientation", setup.orientation); set("top", setup.marginsMm.top); set("right", setup.marginsMm.right); set("bottom", setup.marginsMm.bottom); set("left", setup.marginsMm.left);
  const margins = Object.values(setup.marginsMm);
  const preset = margins.every(value => Math.abs(value - 20) < .01) ? "normal" : margins.every(value => Math.abs(value - 12.7) < .01) ? "narrow" : margins.every(value => Math.abs(value - 25) < .01) ? "wide" : "custom";
  set("marginPreset", preset);
  set("header", setup.header.content?.[0]?.content?.[0]?.text || ""); set("footer", setup.footer.content?.[0]?.content?.[0]?.text || "");
  (form.elements.namedItem("showPageNumbers") as HTMLInputElement).checked = setup.showPageNumbers; $("#notepad-page-setup-dialog").showModal();
});
$("#notepad-margin-preset").addEventListener("change", event => {
  const value = (event.target as HTMLSelectElement).value;
  const margin = value === "narrow" ? 12.7 : value === "wide" ? 25 : value === "normal" ? 20 : null;
  if (margin === null) return;
  const form = $("#notepad-page-setup-form") as HTMLFormElement;
  for (const name of ["top", "right", "bottom", "left"]) (form.elements.namedItem(name) as HTMLInputElement).value = String(margin);
});
$("#notepad-page-setup-form").addEventListener("input", event => {
  if (eventElement(event).matches("[name=top],[name=right],[name=bottom],[name=left]")) $<HTMLSelectElement>("#notepad-margin-preset").value = "custom";
});
$("#notepad-page-setup-form").addEventListener("submit", event => {
  event.preventDefault(); if (!engineeringNotesEditor) return; const form = event.target as HTMLFormElement; const values = formValues(form);
  const setup: NotePageSetup = {
    format: values.format === "Letter" ? "Letter" : "A4", orientation: values.orientation === "landscape" ? "landscape" : "portrait",
    marginsMm: { top: Number(values.top), right: Number(values.right), bottom: Number(values.bottom), left: Number(values.left) },
    header: notePlainDocument(values.header), footer: notePlainDocument(values.footer), showPageNumbers: (form.elements.namedItem("showPageNumbers") as HTMLInputElement).checked,
    zoom: engineeringNotesEditor.getPageSetup().zoom
  };
  engineeringNotesEditor.applyPageSetup(setup); state.notepad.pageSetup = engineeringNotesEditor.getPageSetup(); $("#notepad-page-setup-dialog").close(); scheduleNotepadSave();
});
$("#notepad-zoom").addEventListener("input", event => {
  if (!engineeringNotesEditor) return; const zoom = Number((event.target as HTMLInputElement).value); $("#notepad-zoom-output").textContent = `${zoom}%`;
  const setup = engineeringNotesEditor.getPageSetup(); setup.zoom = zoom / 100; engineeringNotesEditor.applyPageSetup(setup, false); state.notepad.pageSetup = setup; scheduleNotepadSave();
});
$("#notepad-page-list").addEventListener("click", event => {
  const button = eventElement(event).closest<HTMLElement>("[data-note-page-target]"); if (!button) return;
  const pages = $$<HTMLElement>(".note-page", $("#notepad-editor")); const page = pages.find(item => item.dataset.pageId === button.dataset.notePageTarget); page?.scrollIntoView({ behavior: "smooth", block: "start" });
});
$("#notepad-editor-scroll").addEventListener("scroll", () => {
  const scroller = $("#notepad-editor-scroll"); const bounds = scroller.getBoundingClientRect(); const pages = $$<HTMLElement>(".note-page", scroller);
  if (!pages.length) return; let current = 0; let distance = Infinity;
  pages.forEach((page, index) => { const next = Math.abs(page.getBoundingClientRect().top - bounds.top - 12); if (next < distance) { distance = next; current = index; } });
  $$(".notepad-page-link", $("#notepad-page-list")).forEach((item, index) => {
    const active = index === current;
    item.classList.toggle("active", active);
    item.setAttribute("aria-current", active ? "page" : "false");
  });
  $("#notepad-current-page").textContent = `Page ${current + 1} of ${pages.length}`;
});
$("#notepad-print-btn").addEventListener("click", () => { saveNotepad(); window.print(); });
$("#brainstorm-type").addEventListener("change", event => {
  state.notepad.brainstormType = (event.target as HTMLSelectElement).value;
  save();
});
$("#notepad-add-brainstorm-row-btn").addEventListener("click", () => {
  state.notepad.brainstormRows.push(blankBrainstormRow());
  save();
});
$("#brainstorm-clean-btn").addEventListener("click", cleanupBrainstormRows);
$("#brainstorm-import-btn").addEventListener("click", importBrainstormRows);

// Engineering workflow events.
$("#add-workflow-phase-btn").addEventListener("click", () => fillWorkflowPhaseForm());
$("#add-workflow-activity-btn").addEventListener("click", () => {
  if (!state.workflow.phases.length) return alert("Add an engineering phase before creating an activity.");
  fillWorkflowActivityForm();
});
$("#add-assurance-btn").addEventListener("click", () => fillAssuranceForm("evidence"));
$("#add-test-case-btn").addEventListener("click", () => fillTestCaseForm());
$("#manage-test-fields-btn").addEventListener("click", () => { activeTestFieldScope = "case"; renderTestFieldManager(); $("#test-fields-dialog").showModal(); });
$(".test-tabs").addEventListener("click", event => {
  const button = eventElement(event).closest<HTMLElement>("[data-test-tab]"); if (!button) return;
  activeTestTab = button.dataset.testTab; renderTestWorkspace();
});
$("#test-search").addEventListener("input", renderTestWorkspace);
$("#test-status-filter").addEventListener("change", renderTestWorkspace);
$("#add-test-step-btn").addEventListener("click", () => { editedTestSteps.push({ id: crypto.randomUUID(), action: "", expected: "" }); renderEditedTestSteps(); });
$("#test-step-list").addEventListener("input", event => {
  const element = eventElement(event) as HTMLElement; const row = element.closest<HTMLElement>("[data-step-index]"); const field = element.dataset.stepField;
  if (row && field) editedTestSteps[Number(row.dataset.stepIndex)][field] = (event.target as HTMLTextAreaElement).value;
});
$("#test-step-list").addEventListener("click", event => {
  const remove = eventElement(event).closest<HTMLElement>("[data-remove-step]");
  if (remove) { editedTestSteps.splice(Number(remove.dataset.removeStep), 1); renderEditedTestSteps(); return; }
  const move = eventElement(event).closest<HTMLElement>("[data-move-step]");
  if (move) {
    const [from, delta] = move.dataset.moveStep.split(":").map(Number); const to = from + delta;
    if (to >= 0 && to < editedTestSteps.length) { [editedTestSteps[from], editedTestSteps[to]] = [editedTestSteps[to], editedTestSteps[from]]; renderEditedTestSteps(); }
  }
});
$("#test-run-steps").addEventListener("change", calculateRunPreview);
$("#test-run-form").elements.override.addEventListener("change", calculateRunPreview);
$(".test-field-tabs").addEventListener("click", event => {
  const button = eventElement(event).closest<HTMLElement>("[data-field-scope]"); if (!button) return;
  activeTestFieldScope = button.dataset.fieldScope; renderTestFieldManager();
});
$("#assurance-record-type").addEventListener("change", event => {
  const kind = (event.target as HTMLSelectElement).value;
  $("#assurance-form").elements.recordId.value = "";
  $("#assurance-dialog-title").textContent = `Add ${kind === "hazard" ? "hazard lifecycle update" : assuranceLabels[kind]}`;
  $("#assurance-fields").innerHTML = assuranceSchemas[kind].map(field => assuranceFieldHtml(field, {})).join("");
});
$("#help-btn").addEventListener("click", () => openGuide());
$("#current-guide-btn").addEventListener("click", () => openGuide());
$("#guide-menu").addEventListener("click", event => {
  const link = eventElement(event).closest<HTMLElement>("[data-guide]");
  if (link) openGuide(link.dataset.guide);
});
$("#guide-nav").addEventListener("click", event => {
  const link = eventElement(event).closest<HTMLElement>("[data-guide]");
  if (link) renderGuide(link.dataset.guide, ($("#guide-search") as HTMLInputElement).value);
});
$("#guide-search").addEventListener("input", event => renderGuide(contextualGuideId(), (event.target as HTMLInputElement).value));
$("#guide-checklist").addEventListener("change", event => {
  const checkbox = eventElement(event).closest<HTMLInputElement>("[data-guide-check]");
  if (!checkbox) return;
  const progress = guideProgress(); progress[checkbox.dataset.guideCheck] = checkbox.checked;
  localStorage.setItem(GUIDE_PROGRESS_KEY, JSON.stringify(progress));
});

// Portable project import and cross-tab workspace synchronization.
$("#project-conflict-copy-btn").addEventListener("click", () => { void resolveProjectConflict(true); });
$("#project-conflict-discard-btn").addEventListener("click", () => { void resolveProjectConflict(false); });
$("#import-workspace-btn").addEventListener("click", () => { requestPersistentBrowserStorage(); void openWorkspaceDirectory(); });
$("#workspace-file-input").addEventListener("change", async event => {
  const file = event.target.files[0]; if (!file) return;
  try {
    const input = event.target as HTMLInputElement;
    const project = parseProject(await file.text());
    if (input.dataset.pendingIdentity) {
      const identity = JSON.parse(input.dataset.pendingIdentity);
      project.id = undefined; project.name = identity.name; project.description = identity.description; project.owner = identity.owner; project.status = identity.status; project.templateId = "import";
      delete input.dataset.pendingIdentity;
    }
    await importPortableProject(project);
  }
  catch (error) { alert(error.message); }
  finally { event.target.value = ""; delete (event.target as HTMLInputElement).dataset.pendingIdentity; }
});
$("#version-history-list").addEventListener("click", event => {
  const target = eventElement(event) as HTMLElement;
  const workspace = activeWorkspace();
  const checkpointId = target.closest<HTMLElement>("[data-restore-checkpoint]")?.dataset.restoreCheckpoint;
  if (checkpointId) return restoreCheckpoint(checkpointId);
  const duplicateId = target.closest<HTMLElement>("[data-duplicate-checkpoint]")?.dataset.duplicateCheckpoint;
  if (duplicateId) {
    const checkpoint = workspace.checkpoints.find(item => item.id === duplicateId);
    if (checkpoint) void duplicateProject(workspace, `· ${checkpoint.title}`, checkpoint.data);
    $("#version-history-dialog").close();
    return;
  }
  const exportId = target.closest<HTMLElement>("[data-export-checkpoint]")?.dataset.exportCheckpoint;
  if (exportId) {
    const checkpoint = workspace.checkpoints.find(item => item.id === exportId);
    if (checkpoint) void downloadProject({ ...workspace, id: `${workspace.id}-${checkpoint.id}`, name: `${workspace.name} · ${checkpoint.title}`, checkpoints: [], data: checkpoint.data }, projectFileName(`${workspace.name}-${checkpoint.title}`), workspace.id);
    return;
  }
  const deleteId = target.closest<HTMLElement>("[data-delete-checkpoint]")?.dataset.deleteCheckpoint;
  if (deleteId && confirm("Delete this checkpoint? This does not change current project data.")) {
    workspace.checkpoints = workspace.checkpoints.filter(item => item.id !== deleteId);
    persistRegistry(); renderVersionHistory();
  }
});
$("#archives-list").addEventListener("click", event => {
  const target = eventElement(event) as HTMLElement;
  const restoreId = target.closest<HTMLElement>("[data-restore-archive]")?.dataset.restoreArchive;
  if (restoreId) return restoreArchivedProject(restoreId);
  const exportId = target.closest<HTMLElement>("[data-export-archive]")?.dataset.exportArchive;
  if (exportId) { const workspace = workspaceRegistry.archivedWorkspaces.find(item => item.id === exportId); if (workspace) downloadProject(workspace); return; }
  const deleteId = target.closest<HTMLElement>("[data-delete-archive]")?.dataset.deleteArchive;
  if (deleteId) permanentlyDeleteArchivedProject(deleteId);
});
window.addEventListener("storage", event => {
  if (event.key !== WORKSPACES_KEY) return;
  if (repositoryHydrated) return;
  refreshWorkspaceRegistry();
  if (!workspaceRegistry.workspaces.some(workspace => workspace.id === activeWorkspaceId())) {
    const next = tabWorkspaces()[0] || workspaceRegistry.workspaces[0];
    openWorkspaceInTab(next.id);
    setActiveWorkspaceId(next.id);
    state = migrateWorkspace(structuredClone(activeWorkspace().data));
    renderAll();
  } else renderWorkspaceControls();
});
window.addEventListener("online", () => {
  serverSyncReady = true; serverSyncPaused.clear();
  for (const id of pendingServerDeletes.keys()) queueServerProjectDelete(id);
  for (const payload of allRepositoryPayloads()) queueServerProjectSync(payload);
});

// Delegated feature actions. Data attributes keep rendered rows independent
// from event registration and avoid one listener per dynamic record.
document.addEventListener("click", event => {
  const target = eventElement(event);
  const phaseFeature = target.closest<HTMLElement>(".stage-tool-chips [data-view]"); if (phaseFeature) { showView(phaseFeature.dataset.view, "push", phaseFeature.dataset.featureInstance || "", phaseFeature.dataset.phaseId || ""); return; }
  const createFeature = target.closest<HTMLElement>("[data-create-feature]"); if (createFeature) { openFeatureInstanceDialog(createFeature.dataset.createFeature); return; }
  const renameFeature = target.closest<HTMLElement>("[data-rename-feature]"); if (renameFeature) { const instance = featureInstanceById(renameFeature.dataset.renameFeature); if (instance) openFeatureInstanceDialog(instance.featureId, instance.id); return; }
  const deleteFeature = target.closest<HTMLElement>("[data-delete-feature]"); if (deleteFeature) { openFeatureDeletion(deleteFeature.dataset.deleteFeature); return; }
  const editPhase = target.closest<HTMLElement>("[data-edit-workflow-phase]"); if (editPhase) { const phase = state.workflow.phases.find(item => item.id === editPhase.dataset.editWorkflowPhase); if (phase) fillWorkflowPhaseForm(phase); return; }
  const movePhase = target.closest<HTMLElement>("[data-move-workflow-phase]");
  if (movePhase) { const index = state.workflow.phases.findIndex(item => item.id === movePhase.dataset.moveWorkflowPhase); const next = index + Number(movePhase.dataset.direction); if (index >= 0 && next >= 0 && next < state.workflow.phases.length) { [state.workflow.phases[index], state.workflow.phases[next]] = [state.workflow.phases[next], state.workflow.phases[index]]; save(); } return; }
  const editTest = target.closest<HTMLElement>("[data-edit-test]"); if (editTest) fillTestCaseForm(state.assurance.tests.find(test => test.id === editTest.dataset.editTest));
  const runTest = target.closest<HTMLElement>("[data-run-test]"); if (runTest) fillTestRunForm(state.assurance.tests.find(test => test.id === runTest.dataset.runTest));
  const duplicateTest = target.closest<HTMLElement>("[data-duplicate-test]");
  if (duplicateTest) {
    const source = state.assurance.tests.find(test => test.id === duplicateTest.dataset.duplicateTest);
    if (source) fillTestCaseForm({ ...structuredClone(source), id: "", title: `${source.title} — copy`, lifecycleStatus: "Draft", executions: [] });
  }
  const deleteTest = target.closest<HTMLElement>("[data-delete-test]");
  if (deleteTest && confirm(`Delete test case ${deleteTest.dataset.deleteTest} and its execution history?`)) {
    state.assurance.tests = state.assurance.tests.filter(test => test.id !== deleteTest.dataset.deleteTest);
    auditAssurance("Deleted", "tests", deleteTest.dataset.deleteTest); save();
  }
  const toggleField = target.closest<HTMLElement>("[data-toggle-test-field]");
  if (toggleField) {
    const fields = activeTestFieldScope === "case" ? state.assurance.testCaseFields : state.assurance.testResultFields;
    const field = fields.find(item => item.key === toggleField.dataset.toggleTestField);
    if (field) { field.active = field.active === false; auditAssurance(field.active ? "Reactivated" : "Deactivated", "test-field", field.key, activeTestFieldScope); save(); renderTestFieldManager(); }
  }
  const removeBrainstorm = target.closest<HTMLElement>("[data-delete-brainstorm]");
  if (removeBrainstorm) {
    state.notepad.brainstormRows = state.notepad.brainstormRows.filter(row => row.id !== removeBrainstorm.dataset.deleteBrainstorm);
    save();
  }
  const close = target.closest("[data-close-dialog]"); if (close) close.closest<HTMLDialogElement>("dialog")?.close();
  const go = target.closest<HTMLElement>("[data-go]"); if (go) showView(go.dataset.go);
  const workflowAnalysis = target.closest<HTMLElement>("[data-open-workflow-analysis]"); if (workflowAnalysis) showView(workflowAnalysis.dataset.openWorkflowAnalysis);
  const addAssurance = target.closest<HTMLElement>("[data-add-assurance]"); if (addAssurance) fillAssuranceForm(addAssurance.dataset.addAssurance);
  const editAssurance = target.closest<HTMLElement>("[data-edit-assurance]");
  if (editAssurance) {
    const [kind, id] = editAssurance.dataset.editAssurance.split(":");
    fillAssuranceForm(kind, assuranceItems(kind).find(item => item.id === id));
  }
  const removeAssurance = target.closest<HTMLElement>("[data-delete-assurance]");
  if (removeAssurance) {
    const [kind, id] = removeAssurance.dataset.deleteAssurance.split(":");
    const record = state.assurance[kind].find(item => item.id === id);
    const linkedEvidence = kind === "evidence" && (state.assurance.tests.some(item => item.evidence === id) || state.assurance.deviations.some(item => item.closureEvidence === id) || state.assurance.changes.some(item => item.evidence === id) || state.assurance.reviews.some(item => item.evidence === id) || state.assurance.claims.some(item => item.evidence === id) || state.hazards.some(item => item.closureEvidence === id));
    const linkedRecord = kind === "deviations" && state.assurance.tests.some(item => item.deviation === id) || kind === "baselines" && state.assurance.changes.some(item => item.baseline === id) || kind === "claims" && state.assurance.claims.some(item => item.parentClaim === id);
    const controlled = kind === "evidence" && record?.status === "Approved" || kind === "baselines" && record?.status === "Approved" || kind === "reviews" && record?.status === "Complete" || kind === "tests" && ["Passed", "Failed"].includes(record?.status) || kind === "changes" && record?.decision === "Implemented";
    if (linkedEvidence || linkedRecord) alert("This lifecycle record is referenced and cannot be deleted.");
    else if (controlled) alert("Completed or approved lifecycle records cannot be deleted. Supersede or replace the controlled record instead.");
    else if (confirm(`Delete lifecycle record "${id}"?`)) { state.assurance[kind] = state.assurance[kind].filter(item => item.id !== id); auditAssurance("Deleted", kind, id); save(); }
  }
  const editWorkflow = target.closest<HTMLElement>("[data-edit-workflow-activity]"); if (editWorkflow) fillWorkflowActivityForm(state.workflow.activities.find(activity => activity.id === editWorkflow.dataset.editWorkflowActivity));
  const manageStageTools = target.closest<HTMLElement>("[data-manage-stage-tools]"); if (manageStageTools) openStageTools(manageStageTools.dataset.manageStageTools);
  const toggleWorkflow = target.closest<HTMLInputElement>("[data-toggle-workflow-activity]");
  if (toggleWorkflow) {
    const activity = state.workflow.activities.find(item => item.id === toggleWorkflow.dataset.toggleWorkflowActivity);
    if (activity) { activity.status = toggleWorkflow.checked ? "Complete" : "In progress"; save(); }
  }
  const removeWorkflow = target.closest<HTMLElement>("[data-delete-workflow-activity]");
  if (removeWorkflow && confirm("Delete this workflow activity?")) { state.workflow.activities = state.workflow.activities.filter(activity => activity.id !== removeWorkflow.dataset.deleteWorkflowActivity); save(); }
  const removeWorkflowPhase = target.closest<HTMLElement>("[data-delete-workflow-phase]");
  if (removeWorkflowPhase) { openPhaseDeletion(removeWorkflowPhase.dataset.deleteWorkflowPhase); return; }
  if (target.closest("[data-open-row]")) fillRowForm();
  const catalog = target.closest<HTMLElement>("[data-open-catalog]"); if (catalog) openCatalog(catalog.dataset.openCatalog);
  const edit = target.closest<HTMLElement>("[data-edit-row]"); if (edit) fillRowForm(state.fmea.find(x => x.id === edit.dataset.editRow));
  const remove = target.closest<HTMLElement>("[data-delete-row]"); if (remove && confirm("Delete this failure mode?")) { state.fmea = state.fmea.filter(x => x.id !== remove.dataset.deleteRow); save(); }
  const editRequirement = target.closest<HTMLElement>("[data-edit-requirement]"); if (editRequirement) fillRequirementForm(state.requirements.find(item => item.id === editRequirement.dataset.editRequirement));
  const removeRequirement = target.closest<HTMLElement>("[data-delete-requirement]");
  if (removeRequirement) {
    const id = removeRequirement.dataset.deleteRequirement;
    if (state.assurance.tests.some(test => test.requirement === id)) alert("This requirement is referenced by V&V records and cannot be deleted.");
    else if (confirm(`Delete requirement "${id}"?`)) { state.requirements = state.requirements.filter(item => item.id !== id); save(); }
  }
  const removeCatalog = target.closest<HTMLElement>("[data-delete-catalog]");
  if (removeCatalog) {
    const [group, id] = removeCatalog.dataset.deleteCatalog.split(":");
    const linked = group === "hazards" ? state.fmea.some(x => x.hazard === id) || state.requirements.some(x => x.hazard === id) || state.hara.some(x => x.hazard === id) || state.silAssessments.some(x => x.hazard === id) : state.fmea.some(x => x.situation === id) || state.hara.some(x => x.situation === id) || state.silAssessments.some(x => x.situation === id);
    if (linked) alert("This catalogue entry is referenced by the analysis and cannot be deleted.");
    else if (confirm("Delete this catalogue entry?")) { state[group] = state[group].filter(x => x.id !== id); save(); }
  }
  const removeColumn = target.closest<HTMLElement>("[data-delete-column]");
  if (removeColumn) { state.customColumns = state.customColumns.filter(x => x.key !== removeColumn.dataset.deleteColumn); save(); renderColumns(); }
  const editHara = target.closest<HTMLElement>("[data-edit-hara]"); if (editHara) fillHaraForm(state.hara.find(x => x.id === editHara.dataset.editHara));
  const removeHara = target.closest<HTMLElement>("[data-delete-hara]"); if (removeHara && confirm("Delete this hazardous event?")) { state.hara = state.hara.filter(x => x.id !== removeHara.dataset.deleteHara); save(); }
  const editGoal = target.closest<HTMLElement>("[data-edit-goal]"); if (editGoal) fillGoalForm(goalBy(editGoal.dataset.editGoal));
  const removeGoal = target.closest<HTMLElement>("[data-delete-goal]");
  if (removeGoal) {
    if (state.hara.some(row => row.safetyGoal === removeGoal.dataset.deleteGoal)) alert("This safety goal is referenced by a hazardous event and cannot be deleted.");
    else if (confirm("Delete this safety goal?")) { state.safetyGoals = state.safetyGoals.filter(goal => goal.id !== removeGoal.dataset.deleteGoal); save(); }
  }
  const editSil = target.closest<HTMLElement>("[data-edit-sil]"); if (editSil) fillSilForm(state.silAssessments.find(x => x.id === editSil.dataset.editSil));
  const removeSil = target.closest<HTMLElement>("[data-delete-sil]"); if (removeSil && confirm("Delete this SIL assessment?")) { state.silAssessments = state.silAssessments.filter(x => x.id !== removeSil.dataset.deleteSil); save(); }
  const editQuant = target.closest<HTMLElement>("[data-edit-quant]"); if (editQuant) fillQuantitativeForm(state.quantitative.components.find(x => x.id === editQuant.dataset.editQuant));
  const removeQuant = target.closest<HTMLElement>("[data-delete-quant]"); if (removeQuant && confirm("Delete this component rate?")) { state.quantitative.components = state.quantitative.components.filter(x => x.id !== removeQuant.dataset.deleteQuant); save(); }
  const editFmeda = target.closest<HTMLElement>("[data-edit-fmeda]"); if (editFmeda) fillFmedaForm(state.fmeda.rows.find(x => x.id === editFmeda.dataset.editFmeda));
  const removeFmeda = target.closest<HTMLElement>("[data-delete-fmeda]"); if (removeFmeda && confirm("Delete this FMEDA row?")) { state.fmeda.rows = state.fmeda.rows.filter(x => x.id !== removeFmeda.dataset.deleteFmeda); save(); }
  const removeConstant = target.closest<HTMLElement>("[data-delete-constant]");
  if (removeConstant) {
    const symbol = removeConstant.dataset.deleteConstant; const used = state.fmeda.rows.some(row => new RegExp(`\\b${symbol}\\b`).test(row.expression));
    if (used) alert("This constant is referenced by an FMEDA expression and cannot be deleted."); else if (confirm("Delete this constant?")) { state.fmeda.constants = state.fmeda.constants.filter(item => item.symbol !== symbol); save(); }
  }
});

$("#feature-instance-form").addEventListener("submit", event => {
  event.preventDefault(); const form = event.target as HTMLFormElement; const values = formValues(form);
  try {
    const existing = featureInstanceById(values.instanceId);
    const name = uniqueFeatureInstanceName(values.featureId, values.name, values.instanceId);
    if (existing) existing.name = name;
    else {
      syncActiveFeatureInstances();
      const source = featureInstanceById(values.sourceId);
      const data = source ? structuredClone(source.data) : ownedFeatureData(state, values.featureId);
      const instance = { id: crypto.randomUUID(), featureId: values.featureId, name, storageMode: OWNED_FEATURE_IDS.has(values.featureId) ? "owned" : "shared", ...(OWNED_FEATURE_IDS.has(values.featureId) ? { data } : {}) };
      state.featureInstances.push(instance);
      if ($("#stage-tools-dialog").open && !editedStageToolIds.includes(instance.id)) editedStageToolIds.push(instance.id);
      state.workflow.activeFeatureInstanceIds[instance.featureId] = instance.id;
      if (instance.storageMode === "owned") applyOwnedFeatureData(state, instance.featureId, instance.data);
    }
    $("#feature-instance-dialog").close();
    if ($("#stage-tools-dialog").open) renderStageToolEditor();
    save();
  } catch (error) { handleStructuredFormError(form, error); }
});
$("#structure-delete-form").addEventListener("submit", event => {
  event.preventDefault(); if (!pendingStructureDeletion) return;
  const values = formValues(event.target as HTMLFormElement);
  if (pendingStructureDeletion.kind === "phase") {
    state.workflow.phases = state.workflow.phases.filter(phase => phase.id !== pendingStructureDeletion.id);
    if (values.deleteData) { const deleted = pendingStructureDeletion.orphanedIds.filter(id => featureInstanceById(id)?.storageMode === "owned"); reconcileDeletedFeatureInstances(deleted); state.featureInstances = state.featureInstances.filter(instance => !deleted.includes(instance.id)); }
  } else {
    state.workflow.phases.forEach(phase => { phase.featureInstanceIds = (phase.featureInstanceIds || []).filter(id => id !== pendingStructureDeletion.id); });
    reconcileDeletedFeatureInstances([pendingStructureDeletion.id]);
    state.featureInstances = state.featureInstances.filter(instance => instance.id !== pendingStructureDeletion.id);
  }
  pendingStructureDeletion = null; $("#structure-delete-dialog").close(); save();
});

document.addEventListener("mousedown", event => { if (eventElement(event).closest(".workflow-rich-toolbar button")) event.preventDefault(); });
document.addEventListener("click", event => {
  const button = eventElement(event).closest<HTMLElement>("[data-workflow-command], [data-workflow-insert-table]"); if (!button) return;
  const editor = button.closest(".workflow-rich-field")?.querySelector<HTMLElement>(".workflow-rich-editor"); if (!editor) return;
  editor.focus();
  if (button.dataset.workflowInsertTable !== undefined) document.execCommand("insertHTML", false, "<table><thead><tr><th>Heading</th><th>Heading</th></tr></thead><tbody><tr><td>Value</td><td>Value</td></tr></tbody></table>");
  else if (button.dataset.workflowCommand === "createLink") { pendingWorkflowLink = { editor, range: window.getSelection()?.rangeCount ? window.getSelection().getRangeAt(0).cloneRange() : null }; $("#workflow-link-form").reset(); $("#workflow-link-dialog").showModal(); }
  else document.execCommand(button.dataset.workflowCommand, false, button.dataset.value || null);
});
$("#workflow-link-form").addEventListener("submit", event => {
  event.preventDefault(); const form = event.target as HTMLFormElement; const href = formValues(form).href.trim();
  if (!/^(https?:|mailto:)/i.test(href)) return handleStructuredFormError(form, new Error("Enter an HTTPS address or mailto: link."));
  if (pendingWorkflowLink) { pendingWorkflowLink.editor.focus(); const selection = window.getSelection(); selection.removeAllRanges(); if (pendingWorkflowLink.range) selection.addRange(pendingWorkflowLink.range); document.execCommand("createLink", false, href); }
  pendingWorkflowLink = null; $("#workflow-link-dialog").close();
});
$("#brainstorm-body").addEventListener("input", event => {
  const input = event.target as HTMLInputElement;
  const rowId = input.closest<HTMLElement>("[data-brainstorm-row]")?.dataset.brainstormRow;
  const field = input.dataset.brainstormField;
  const row = state.notepad.brainstormRows.find(item => item.id === rowId);
  if (row && field) { row[field] = input.value; persistState(); }
});

// Engineering workflow forms.
$("#workflow-phase-form").addEventListener("submit", event => {
  event.preventDefault();
  const form = event.target as HTMLFormElement; const data = formValues(form); const existing = state.workflow.phases.find(phase => phase.id === data.id);
  try {
    const candidates = state.workflow.phases.filter(phase => phase.id !== data.id);
    data.name = requireUniqueIdentifier(candidates, requireValue(data.name, "Phase name"), "Phase name", { field: "name" });
    const purpose = workflowRichFormValue(form, "purpose");
    if (!purpose.plainText) throw new Error("Phase purpose is required.");
    if (existing) { existing.name = data.name; existing.purpose = purpose; }
    else state.workflow.phases.push({ id: crypto.randomUUID(), name: data.name, purpose, featureInstanceIds: [] });
  } catch (error) { return handleStructuredFormError(form, error); }
  $("#workflow-phase-dialog").close(); save();
});
$("#workflow-activity-form").addEventListener("submit", event => {
  event.preventDefault();
  const data = formValues(event.target as HTMLFormElement);
  let activity;
  try {
    activity = {
      id: data.id || crypto.randomUUID(),
      phaseId: requireValue(data.phaseId, "Engineering phase"),
      title: requireValue(data.title, "Activity"),
      objective: workflowRichFormValue(event.target as HTMLFormElement, "objective"),
      owner: data.owner.trim(), inputs: workflowRichFormValue(event.target as HTMLFormElement, "inputs"), outputs: workflowRichFormValue(event.target as HTMLFormElement, "outputs"),
      predecessor: data.predecessor,
      safetyCheckpoint: workflowRichFormValue(event.target as HTMLFormElement, "safetyCheckpoint"), analysis: data.analysis,
      standardReference: data.standardReference.trim(),
      completionCriteria: workflowRichFormValue(event.target as HTMLFormElement, "completionCriteria"), evidence: workflowRichFormValue(event.target as HTMLFormElement, "evidence"),
      status: requireEnum(data.status, "Activity status", ["Not started", "In progress", "Complete"])
    };
    if (!activity.objective.plainText) throw new Error("Objective is required.");
  } catch (error) { return handleStructuredFormError(event.target as HTMLFormElement, error); }
  const existing = state.workflow.activities.find(item => item.id === data.id);
  if (activity.predecessor) {
    const visited = new Set([activity.id]);
    let predecessor = state.workflow.activities.find(item => item.id === activity.predecessor);
    while (predecessor) {
      if (visited.has(predecessor.id)) return handleStructuredFormError(event.target as HTMLFormElement, new Error("Workflow dependencies cannot form a cycle."));
      visited.add(predecessor.id);
      predecessor = state.workflow.activities.find(item => item.id === predecessor.predecessor);
    }
  }
  if (existing) Object.assign(existing, activity); else state.workflow.activities.push(activity);
  $("#workflow-activity-dialog").close(); save();
});
$("#stage-tools-list").addEventListener("change", event => {
  const input = eventElement(event).closest<HTMLInputElement>("[data-stage-tool]"); if (!input) return;
  if (input.checked && !editedStageToolIds.includes(input.dataset.stageTool)) editedStageToolIds.push(input.dataset.stageTool);
  if (!input.checked) editedStageToolIds = editedStageToolIds.filter(id => id !== input.dataset.stageTool);
  renderStageToolEditor();
});
$("#stage-tools-list").addEventListener("click", event => {
  const button = eventElement(event).closest<HTMLElement>("[data-move-stage-tool]"); if (!button) return;
  const index = editedStageToolIds.indexOf(button.dataset.moveStageTool); const next = index + Number(button.dataset.direction || 0);
  if (index >= 0 && next >= 0 && next < editedStageToolIds.length) [editedStageToolIds[index], editedStageToolIds[next]] = [editedStageToolIds[next], editedStageToolIds[index]];
  renderStageToolEditor();
});
$("#stage-tools-form").addEventListener("submit", event => {
  event.preventDefault(); const phaseId = formValues(event.target as HTMLFormElement).phaseId; const phase = state.workflow.phases.find(item => item.id === phaseId); if (!phase) return;
  phase.featureInstanceIds = [...editedStageToolIds]; $("#stage-tools-dialog").close(); save();
});

// FMEA, catalogue, and requirements forms.
$("#row-form").addEventListener("submit", event => {
  event.preventDefault();
  if (event.submitter?.value === "cancel") { $("#row-dialog").close(); return; }
  const data = formValues(event.target as HTMLFormElement);
  let row;
  try { row = { id: data.id || crypto.randomUUID(), component: requireValue(data.component, "Component"), failureMode: requireValue(data.failureMode, "Failure mode"), effect: requireValue(data.effect, "Potential effect"), hazard: data.hazard, situation: data.situation, severity: validateNumber(data.severity, "Severity", { min: 1, max: 10, integer: true }), occurrence: validateNumber(data.occurrence, "Occurrence", { min: 1, max: 10, integer: true }), detection: validateNumber(data.detection, "Detection", { min: 1, max: 10, integer: true }), action: data.action, custom: {} }; } catch (error) { return handleFormError(error); }
  const existing = state.fmea.find(x => x.id === data.id);
  state.customColumns.forEach(x => row.custom[x.key] = data[`custom_${x.key}`] || "");
  if (existing) Object.assign(existing, row); else state.fmea.push(row);
  $("#row-dialog").close(); save();
});
$("#catalog-form").addEventListener("submit", event => {
  event.preventDefault();
  if (event.submitter?.value === "cancel") { $("#catalog-dialog").close(); return; }
  const data = formValues(event.target as HTMLFormElement); const group = data.catalog;
  let id, name, description;
  try { id = requireUniqueIdentifier(state[group], requireIdentifier(data.id, "Identifier"), "Identifier"); name = requireValue(data.name, "Name"); description = requireValue(data.description, "Description"); } catch (error) { return handleFormError(error); }
  state[group].push({ id, name, description, category: group === "hazards" ? data.category : "Operational context" });
  $("#catalog-dialog").close(); save();
});
$("#add-requirement-btn").addEventListener("click", () => fillRequirementForm());
$("#requirement-form").addEventListener("submit", event => {
  event.preventDefault();
  if (event.submitter?.value === "cancel") { $("#requirement-dialog").close(); return; }
  const data = formValues(event.target as HTMLFormElement);
  try { data.id = requireUniqueIdentifier(state.requirements, requireIdentifier(data.id, "Requirement identifier"), "Requirement identifier", { ignoreField: "id", ignoreValue: data.originalId }); data.text = requireValue(data.text, "Requirement statement"); data.hazard = requireValue(data.hazard, "Source hazard"); data.component = requireValue(data.component, "Allocated component"); } catch (error) { return handleFormError(error); }
  const existing = state.requirements.find(item => item.id === data.originalId);
  const requirement = { id: data.id, text: data.text, hazard: data.hazard, component: data.component, verification: data.verification, status: data.status };
  if (existing) {
    Object.assign(existing, requirement);
    if (data.originalId !== data.id) state.assurance.tests.forEach(test => { if (test.requirement === data.originalId) test.requirement = data.id; });
  } else state.requirements.push(requirement);
  $("#requirement-dialog").close(); save();
});

$("#test-case-form").addEventListener("submit", event => {
  event.preventDefault();
  const form = event.target as HTMLFormElement; const data = formValues(form);
  try {
    data.id = requireUniqueIdentifier(state.assurance.tests, requireIdentifier(data.id, "Test identifier"), "Test identifier", { ignoreField: "id", ignoreValue: data.originalId });
    data.title = requireValue(data.title, "Title"); data.objective = requireValue(data.objective, "Objective");
    if (!editedTestSteps.length) throw new Error("Add at least one test step.");
    editedTestSteps.forEach((step, index) => { step.action = requireValue(step.action, `Step ${index + 1} action`); step.expected = requireValue(step.expected, `Step ${index + 1} expected result`); });
    if (data.lifecycleStatus === "Ready") {
      data.requirement = requireValue(data.requirement, "Requirement");
      data.configuration = requireValue(data.configuration, "Configuration");
    }
  } catch (error) { return handleFormError(error); }
  const existing = state.assurance.tests.find(test => test.id === data.originalId);
  const record = {
    id: data.id, title: data.title, type: data.type, lifecycleStatus: data.lifecycleStatus, priority: data.priority,
    requirement: data.requirement, owner: data.owner, automation: data.automation, objective: data.objective,
    preconditions: data.preconditions, testData: data.testData, configuration: data.configuration, baseline: data.baseline,
    estimatedDuration: data.estimatedDuration, postconditions: data.postconditions, steps: structuredClone(editedTestSteps),
    custom: customValues(form, state.assurance.testCaseFields), executions: existing?.executions || [],
    method: editedTestSteps.map(step => step.action).join("\n"), expected: editedTestSteps.map(step => step.expected).join("\n"),
    actual: existing?.actual || "", status: existing?.status || data.lifecycleStatus, evidence: existing?.evidence || "", deviation: existing?.deviation || "", independence: existing?.independence || "None"
  };
  if (existing) {
    Object.assign(existing, record);
    if (data.originalId !== data.id) existing.executions.forEach((execution, index) => execution.id = `${data.id}-RUN-${String(index + 1).padStart(3, "0")}`);
  } else state.assurance.tests.push(record);
  auditAssurance(existing ? "Updated" : "Created", "tests", record.id, record.lifecycleStatus);
  $("#test-case-dialog").close(); save();
});

$("#test-run-form").addEventListener("submit", event => {
  event.preventDefault();
  const form = event.target as HTMLFormElement; const data = formValues(form);
  const test = state.assurance.tests.find(item => item.id === data.testId);
  if (!test) return handleFormError(new Error("The test case no longer exists."));
  const stepResults = $$("#test-run-steps .test-run-step").map(row => ({
    stepId: row.dataset.stepId,
    outcome: row.querySelector<HTMLSelectElement>("[data-run-outcome]").value,
    actual: row.querySelector<HTMLTextAreaElement>("[data-run-actual]").value.trim(),
    notes: row.querySelector<HTMLTextAreaElement>("[data-run-notes]").value.trim(),
    evidence: row.querySelector<HTMLSelectElement>("[data-run-evidence]").value,
    deviation: row.querySelector<HTMLSelectElement>("[data-run-deviation]").value
  }));
  const calculatedOutcome = testOutcome(stepResults); const outcome = data.override || calculatedOutcome;
  try {
    data.tester = requireValue(data.tester, "Tester"); data.configuration = requireValue(data.configuration, "Configuration");
    if (data.override && !data.overrideRationale.trim()) throw new Error("An outcome override requires a rationale.");
    if (outcome === "Passed") {
      if (stepResults.some(step => step.outcome === "Passed" && !step.actual)) throw new Error("Every passed validation step requires an actual result.");
      if (!approvedEvidence(data.evidence) && !stepResults.some(step => approvedEvidence(step.evidence))) throw new Error("A passed execution requires approved evidence.");
    }
    if (outcome === "Failed" && !data.deviation && !stepResults.some(step => step.deviation)) throw new Error("A failed execution requires a linked deviation.");
    if (outcome === "Blocked" && !data.comments.trim() && !stepResults.some(step => step.notes)) throw new Error("A blocked execution requires a blocking explanation.");
  } catch (error) { return handleFormError(error); }
  const runNumber = (test.executions?.length || 0) + 1;
  const execution = {
    id: `${test.id}-RUN-${String(runNumber).padStart(3, "0")}`, runNumber, tester: data.tester,
    startedAt: activeTestRunStartedAt || new Date().toISOString(), completedAt: new Date().toISOString(), configuration: data.configuration,
    baseline: data.baseline, comments: data.comments, evidence: data.evidence, deviation: data.deviation,
    calculatedOutcome, outcome, overrideRationale: data.overrideRationale, stepsSnapshot: structuredClone(test.steps), stepResults,
    custom: customValues(form, state.assurance.testResultFields)
  };
  test.executions ??= []; test.executions.push(execution);
  test.status = outcome; test.actual = stepResults.map(step => step.actual).filter(Boolean).join("\n");
  test.evidence = data.evidence || stepResults.find(step => step.evidence)?.evidence || "";
  test.deviation = data.deviation || stepResults.find(step => step.deviation)?.deviation || "";
  auditAssurance("Executed", "tests", test.id, `${execution.id} · ${outcome}${data.override ? ` · override from ${calculatedOutcome}` : ""}`);
  activeTestTab = "results"; $("#test-run-dialog").close(); save();
});

$("#test-fields-form").addEventListener("submit", event => {
  event.preventDefault();
  const form = event.target as HTMLFormElement; const data = formValues(form); const label = data.label.trim();
  if (!label) return handleFormError(new Error("Custom field label is required."));
  const fields = activeTestFieldScope === "case" ? state.assurance.testCaseFields : state.assurance.testResultFields;
  const key = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  if (!key || fields.some(field => field.key === key)) return handleFormError(new Error("Use a unique custom field label."));
  const options = data.options.split(",").map(item => item.trim()).filter(Boolean);
  if (data.type === "select" && !options.length) return handleFormError(new Error("Single-select fields require at least one option."));
  fields.push({ key, label, description: data.description, type: data.type, required: Boolean((form.elements.namedItem("required") as HTMLInputElement).checked), defaultValue: data.defaultValue, options, active: true });
  auditAssurance("Created", "test-field", key, activeTestFieldScope); form.reset(); (form.elements.namedItem("scope") as HTMLInputElement).value = activeTestFieldScope; save(); renderTestFieldManager();
});

$("#assurance-form").addEventListener("submit", event => {
  event.preventDefault();
  const form = event.target as HTMLFormElement;
  const data = formValues(form);
  const kind = $("#assurance-record-type").value;
  const existingId = data.recordId;
  try {
    data.id = requireIdentifier(data.id, kind === "hazard" ? "Hazard identifier" : "Record identifier");
    if (kind !== "hazard") {
      data.id = requireUniqueIdentifier(state.assurance[kind], data.id, "Record identifier", { ignoreField: "id", ignoreValue: existingId });
      data.title = requireValue(data.title, "Title");
    }
    if (kind === "tests") {
      data.requirement = requireValue(data.requirement, "Linked requirement");
      data.objective = requireValue(data.objective, "Objective");
      data.expected = requireValue(data.expected, "Expected result");
      data.configuration = requireValue(data.configuration, "Configuration");
      if (data.status === "Passed" && (!data.actual.trim() || !approvedEvidence(data.evidence))) throw new Error("A passed V&V record needs an actual result and approved evidence.");
      if (data.status === "Failed" && !data.deviation) throw new Error("A failed V&V record must link an issue or deviation.");
    }
    if (kind === "evidence") {
      data.reference = requireValue(data.reference, "Evidence reference");
      data.version = requireValue(data.version, "Evidence version");
    }
    if (kind === "deviations" && data.status === "Closed" && (!data.disposition.trim() || !approvedEvidence(data.closureEvidence))) throw new Error("A closed deviation needs a disposition and approved closure evidence.");
    if (kind === "changes" && ["Approved", "Implemented"].includes(data.decision) && (!data.safetyImpact.trim() || !approvedEvidence(data.evidence))) throw new Error("An approved or implemented change needs an impact assessment and approved evidence.");
    if (kind === "baselines" && data.status === "Approved" && (!data.approver.trim() || !data.date)) throw new Error("An approved baseline needs an approver and baseline date.");
    if (kind === "reviews" && data.status === "Complete" && (!data.decision.trim() || !approvedEvidence(data.evidence))) throw new Error("A completed review needs a decision and approved review evidence.");
    if (kind === "interfaces" && data.status === "Verified" && !data.failureResponse.trim()) throw new Error("A verified interface needs a documented failure response.");
    if (kind === "ram" && data.status === "Demonstrated" && !data.method.trim()) throw new Error("A demonstrated RAM objective needs a demonstration method.");
    if (kind === "claims" && data.status === "Supported" && !approvedEvidence(data.evidence)) throw new Error("A supported safety-case claim needs approved evidence.");
    if (kind === "hazard" && data.status === "Closed" && (!data.control.trim() || !data.residualRisk.trim() || !approvedEvidence(data.closureEvidence))) throw new Error("A closed hazard needs a control, residual-risk rationale, and approved closure evidence.");
  } catch (error) { return handleFormError(error); }
  if (kind === "hazard") {
    const hazard = state.hazards.find(item => item.id === data.id);
    if (!hazard) return handleFormError(new Error("Select an existing hazard."));
    Object.assign(hazard, { owner: data.owner, control: data.control, residualRisk: data.residualRisk, closureEvidence: data.closureEvidence, status: data.status });
    auditAssurance("Updated", "hazard", hazard.id, hazard.status);
  } else {
    const record = Object.fromEntries(assuranceSchemas[kind].map(([name]) => [name, data[name] || ""]));
    const existing = state.assurance[kind].find(item => item.id === existingId);
    if (kind === "tests") {
      record.lifecycleStatus = ["Draft", "Ready"].includes(record.status) ? record.status : "Ready";
      record.priority = existing?.priority || "Medium"; record.preconditions = existing?.preconditions || ""; record.testData = existing?.testData || "";
      record.postconditions = existing?.postconditions || ""; record.estimatedDuration = existing?.estimatedDuration || ""; record.automation = existing?.automation || "Manual";
      record.custom = existing?.custom || {}; record.steps = existing?.steps || [{ id: crypto.randomUUID(), action: record.method, expected: record.expected }];
      record.executions = existing?.executions || [];
    }
    if (kind === "baselines" && record.status === "Approved") {
      record.inventory ||= `${state.components.length} components, ${state.hazards.length} hazards, ${state.requirements.length} requirements, ${state.workflow.activities.length} workflow activities, ${state.assurance.tests.length} V&V records`;
      record.snapshot = existing?.snapshot || structuredClone({
        plantuml: state.plantuml, components: state.components, hazards: state.hazards, situations: state.situations,
        requirements: state.requirements, safetyGoals: state.safetyGoals, hara: state.hara, silAssessments: state.silAssessments,
        quantitative: state.quantitative, fmeda: state.fmeda, workflow: state.workflow, fmea: state.fmea,
        assurance: Object.fromEntries(Object.entries(state.assurance).filter(([key]) => !["baselines", "audit"].includes(key)))
      });
    }
    if (existing) Object.assign(existing, record); else state.assurance[kind].push(record);
    auditAssurance(existing ? "Updated" : "Created", kind, record.id, record.status || record.decision || "");
  }
  $("#assurance-record-type").disabled = false;
  $("#assurance-dialog").close();
  save();
});
$("#template-btn").addEventListener("click", () => { renderColumns(); $("#template-dialog").showModal(); });
$("#add-column-btn").addEventListener("click", () => {
  const input = $("#new-column"); const label = input.value.trim(); if (!label) return;
  const key = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  if (!key || state.customColumns.some(x => x.key === key)) return alert("Use a unique column label.");
  state.customColumns.push({ key, label }); input.value = ""; save(); renderColumns();
});
$("#fmea-search").addEventListener("input", renderFmea);

// HARA and safety-goal forms.
$("#add-hara-btn").addEventListener("click", () => fillHaraForm());
$("#add-goal-btn").addEventListener("click", () => fillGoalForm());
$("#hara-template-btn").addEventListener("click", () => { resetHaraTemplateForm(); renderHaraTemplate(); $("#hara-template-dialog").showModal(); });
$("#hara-field-reset").addEventListener("click", resetHaraTemplateForm);
$("#hara-template-form").addEventListener("change", event => { if ((event.target as HTMLInputElement).name === "type") $("#hara-field-options-wrap").style.display = (event.target as HTMLInputElement).value === "select" ? "" : "none"; });
$("#hara-template-form").addEventListener("submit", event => {
  event.preventDefault(); const form = event.target as HTMLFormElement; const data = formValues(form); const fields = state.haraTemplate.fields || [];
  const existing = fields.find(field => field.id === data.id); const key = existing?.key || normalizeHaraFieldKey(data.label);
  const options = String(data.options || "").split(/\r?\n/).map(option => option.trim()).filter(Boolean);
  try {
    data.label = requireValue(data.label, "Field label");
    if (!key || !/^[a-z][a-z0-9_]*$/.test(key)) throw new Error("Field label must produce a key beginning with a letter.");
    if (!existing && fields.length >= 50) throw new Error("A HARA template can contain at most 50 custom fields.");
    if (fields.some(field => field.id !== data.id && field.key === key)) throw new Error("Use a unique HARA field label.");
    if (data.type === "select" && options.length < 1) throw new Error("Selection fields need at least one option.");
  } catch (error) { return handleFormError(error); }
  const field = { id: existing?.id || crypto.randomUUID(), key, label: data.label.trim(), type: data.type, helpText: data.helpText.trim(), required: (form.elements as any).required.checked, defaultValue: data.defaultValue, options, visible: existing?.visible !== false, archived: Boolean(existing?.archived) };
  if (existing) Object.assign(existing, field); else fields.push(field);
  resetHaraTemplateForm(); save(); renderHaraTemplate();
});
$("#hara-template-fields").addEventListener("click", event => {
  const target = eventElement(event); const action = target.closest<HTMLElement>("[data-hara-field-edit],[data-hara-field-archive],[data-hara-field-up],[data-hara-field-down]"); if (!action) return;
  const id = action.dataset.haraFieldEdit || action.dataset.haraFieldArchive || action.dataset.haraFieldUp || action.dataset.haraFieldDown; const fields = state.haraTemplate.fields; const index = fields.findIndex(field => field.id === id); if (index < 0) return;
  if (action.dataset.haraFieldEdit) return editHaraTemplateField(fields[index]);
  if (action.dataset.haraFieldArchive) fields[index].archived = !fields[index].archived;
  if (action.dataset.haraFieldUp && index > 0) [fields[index - 1], fields[index]] = [fields[index], fields[index - 1]];
  if (action.dataset.haraFieldDown && index < fields.length - 1) [fields[index + 1], fields[index]] = [fields[index], fields[index + 1]];
  save(); renderHaraTemplate();
});
$("#hara-form").addEventListener("change", updateAsilPreview);
$("#hara-form").addEventListener("submit", event => {
  event.preventDefault(); const data = formValues(event.target as HTMLFormElement);
  try { data.eventId = requireUniqueIdentifier(state.hara, requireIdentifier(data.eventId, "Hazardous-event identifier"), "Hazardous-event identifier", { field: "eventId", ignoreField: "id", ignoreValue: data.id }); data.hazard = requireValue(data.hazard, "Linked hazard"); data.situation = requireValue(data.situation, "Operational situation"); data.malfunction = requireValue(data.malfunction, "Malfunctioning behaviour"); data.consequence = requireValue(data.consequence, "Consequence"); } catch (error) { return handleFormError(error); }
  const existing = state.hara.find(row => row.id === data.id);
  const custom = { ...(existing?.custom || {}) };
  try {
    (state.haraTemplate.fields || []).filter(field => !field.archived && field.visible !== false).forEach(field => {
      const control = (event.target as HTMLFormElement).elements[`custom_${field.key}`];
      let value: any = field.type === "checkbox" ? Boolean(control?.checked) : String(control?.value ?? "").trim();
      if (field.required && (value === "" || value === false)) throw new Error(`${field.label} is required.`);
      if (field.type === "number" && value !== "" && !Number.isFinite(Number(value))) throw new Error(`${field.label} must be a number.`);
      if (field.type === "select" && value && !(field.options || []).includes(value)) throw new Error(`${field.label} has an invalid selection.`);
      if (field.type === "number" && value !== "") value = Number(value);
      custom[field.key] = value;
    });
  } catch (error) { return handleFormError(error); }
  const row = { id: data.id || crypto.randomUUID(), eventId: data.eventId, hazard: data.hazard, situation: data.situation, malfunction: data.malfunction, consequence: data.consequence, severity: data.severity, exposure: data.exposure, controllability: data.controllability, safetyGoal: data.safetyGoal, custom };
  if (existing) Object.assign(existing, row); else state.hara.push(row);
  $("#hara-dialog").close(); save();
});
$("#goal-form").addEventListener("submit", event => {
  event.preventDefault(); const data = formValues(event.target as HTMLFormElement);
  try { data.id = requireUniqueIdentifier(state.safetyGoals, requireIdentifier(data.id, "Safety-goal identifier"), "Safety-goal identifier", { ignoreField: "id", ignoreValue: data.originalId }); data.text = requireValue(data.text, "Safety goal"); } catch (error) { return handleFormError(error); }
  const existing = goalBy(data.originalId);
  const goal = { id: data.id, text: data.text, asil: data.asil, safeState: data.safeState, ftti: data.ftti };
  if (existing) {
    Object.assign(existing, goal);
    if (data.originalId !== data.id) state.hara.forEach(row => { if (row.safetyGoal === data.originalId) row.safetyGoal = data.id; });
  } else state.safetyGoals.push(goal);
  $("#goal-dialog").close(); save();
});

// AMR SIL assessment form.
$("#add-sil-btn").addEventListener("click", () => fillSilForm());
$("#sil-form").addEventListener("change", updateSilPreview);
$("#sil-form").addEventListener("submit", event => {
  event.preventDefault(); const data = formValues(event.target as HTMLFormElement);
  try { data.assessmentId = requireUniqueIdentifier(state.silAssessments, requireIdentifier(data.assessmentId, "SIL-assessment identifier"), "SIL-assessment identifier", { field: "assessmentId", ignoreField: "id", ignoreValue: data.id }); data.safetyFunction = requireValue(data.safetyFunction, "Safety function"); data.hazard = requireValue(data.hazard, "Linked hazard"); data.situation = requireValue(data.situation, "Operational situation"); data.hazardousEvent = requireValue(data.hazardousEvent, "Hazardous event"); } catch (error) { return handleFormError(error); }
  const existing = state.silAssessments.find(row => row.id === data.id);
  const row = { id: data.id || crypto.randomUUID(), assessmentId: data.assessmentId, safetyFunction: data.safetyFunction, hazard: data.hazard, situation: data.situation, hazardousEvent: data.hazardousEvent, consequence: data.consequence, frequency: data.frequency, avoidance: data.avoidance, demand: data.demand, safeState: data.safeState, evidence: data.evidence };
  if (existing) Object.assign(existing, row); else state.silAssessments.push(row);
  $("#sil-dialog").close(); save();
});

// Quantitative safety form.
$("#add-quant-component-btn").addEventListener("click", () => fillQuantitativeForm());
["quant-function", "quant-target", "quant-mode", "quant-architecture"].forEach(id => $(`#${id}`).addEventListener("change", event => {
  const keys = { "quant-function": "safetyFunction", "quant-target": "targetSil", "quant-mode": "mode", "quant-architecture": "architecture" };
  state.quantitative[keys[id]] = event.target.value; save();
}));
$("#quant-function").addEventListener("input", event => { state.quantitative.safetyFunction = event.target.value; persistState(); });
$("#quant-component-form").addEventListener("submit", event => {
  event.preventDefault(); const data = formValues(event.target as HTMLFormElement);
  const existing = state.quantitative.components.find(row => row.id === data.id);
  let row;
  try { row = { id: data.id || crypto.randomUUID(), component: requireValue(data.component, "Architecture component"), role: requireValue(data.role, "Component role"), lambdaTotal: validateNumber(data.lambdaTotal, "Total failure rate", { min: 0 }), dangerousFraction: validateNumber(data.dangerousFraction, "Dangerous fraction", { min: 0, max: 1 }), diagnosticCoverage: validateNumber(data.diagnosticCoverage, "Diagnostic coverage", { min: 0, max: 1 }), proofTestHours: validateNumber(data.proofTestHours, "Proof-test interval", { min: Number.EPSILON }), channels: validateNumber(data.channels, "Channels", { min: 1, max: 2, integer: true }), beta: validateNumber(data.beta, "Common-cause beta", { min: 0, max: 1 }) }; } catch (error) { return handleFormError(error); }
  if (existing) Object.assign(existing, row); else state.quantitative.components.push(row);
  $("#quant-component-dialog").close(); save();
});

// FMEDA constants, rows, and handoff to quantitative safety.
$("#add-constant-btn").addEventListener("click", () => { $("#constant-form").reset(); $("#constant-dialog").showModal(); });
$("#constant-form").addEventListener("submit", event => {
  event.preventDefault(); const data = formValues(event.target as HTMLFormElement);
  let value;
  try { data.symbol = requireSymbol(data.symbol, "Symbol"); data.description = requireValue(data.description, "Description"); value = validateNumber(data.value, "Constant value", { min: 0 }); } catch (error) { return handleFormError(error); }
  if (state.fmeda.constants.some(item => item.symbol === data.symbol)) return alert("That symbolic constant already exists.");
  state.fmeda.constants.push({ symbol: data.symbol, value, description: data.description }); $("#constant-dialog").close(); save();
});
$("#add-fmeda-btn").addEventListener("click", () => fillFmedaForm());
$("#fmeda-form").elements.expression.addEventListener("input", updateExpressionPreview);
$("#fmeda-form").addEventListener("submit", event => {
  event.preventDefault(); const data = formValues(event.target as HTMLFormElement);
  try { data.component = requireValue(data.component, "Architecture component"); data.failureMode = requireValue(data.failureMode, "Failure mode"); data.localEffect = requireValue(data.localEffect, "Local effect"); data.endEffect = requireValue(data.endEffect, "End effect"); data.expression = requireValue(data.expression, "Failure-rate expression"); evaluateExpression(data.expression); } catch (error) { $("#expression-error").textContent = error.message; return; }
  const existing = state.fmeda.rows.find(row => row.id === data.id);
  const row = { id: data.id || crypto.randomUUID(), component: data.component, failureMode: data.failureMode, localEffect: data.localEffect, endEffect: data.endEffect, classification: data.classification, diagnostic: data.diagnostic, expression: data.expression };
  if (existing) Object.assign(existing, row); else state.fmeda.rows.push(row);
  $("#fmeda-dialog").close(); save();
});

// Native architecture workbench and source-first UML DSL synchronization.
$("#architecture-new-diagram-btn").addEventListener("click", () => {
  const form = $<HTMLFormElement>("#architecture-diagram-form"); form.reset(); form.querySelector<HTMLInputElement>("[name=id]").value = "";
  $("#architecture-diagram-dialog h2").textContent = "Create diagram";
  $("#architecture-diagram-dialog").showModal();
});
$("#architecture-manage-diagrams-btn").addEventListener("click", () => { $<HTMLInputElement>("#architecture-diagram-search").value = ""; renderDiagramManager(); $("#architecture-diagram-manager").showModal(); });
$("#architecture-diagram-search").addEventListener("input", renderDiagramManager);
$("#architecture-diagram-tabs").addEventListener("click", event => {
  const target = eventElement(event).closest<HTMLElement>("[data-open-diagram]");
  if (target?.dataset.openDiagram) switchArchitectureDiagram(target.dataset.openDiagram);
});
$("#architecture-diagram-form").addEventListener("submit", event => {
  event.preventDefault();
  const data = formValues(event.target as HTMLFormElement);
  try {
    const name = requireValue(data.name, "Diagram name");
    if (data.id) {
      const diagram = state.architecture.diagrams.find(item => item.id === data.id);
      if (!diagram) throw new Error("The diagram no longer exists.");
      if (state.architecture.diagrams.some(item => item.id !== diagram.id && sameIdentifier(item.name, name))) throw new Error(`Diagram name "${name}" already exists.`);
      diagram.name = name; diagram.nameRichText = sanitizeDiagramRichText(name); diagram.type = requireEnum(data.type, "Diagram type", DIAGRAM_TYPES); diagram.source = serializeArchitectureDsl(diagram, { includeMetadata: false });
    } else {
      const type = requireEnum(data.type, "Diagram type", DIAGRAM_TYPES);
      const diagram = createDiagramTemplate(type, uniqueDiagramName(state.architecture.diagrams, name));
      state.architecture.diagrams.push(diagram); state.architecture.activeDiagramId = diagram.id;
      architectureHistory = []; architectureFuture = []; architectureSelectedId = "";
    }
    saveArchitectureWorkspace(); $("#architecture-diagram-dialog").close(); renderArchitecture(); renderDiagramManager();
  } catch (error) { handleFormError(error); }
});
$("#architecture-diagram-list").addEventListener("click", event => {
  const target = eventElement(event).closest<HTMLElement>("button"); if (!target) return;
  const openId = target.dataset.openDiagram;
  if (openId) { switchArchitectureDiagram(openId); renderDiagramManager(); return; }
  const renameId = target.dataset.renameDiagram;
  if (renameId) {
    const diagram = state.architecture.diagrams.find(item => item.id === renameId); if (!diagram) return;
    const form = $<HTMLFormElement>("#architecture-diagram-form"); form.reset(); form.querySelector<HTMLInputElement>("[name=id]").value = diagram.id; form.querySelector<HTMLInputElement>("[name=name]").value = diagram.name; form.querySelector<HTMLSelectElement>("[name=type]").value = diagram.type;
    $("#architecture-diagram-dialog h2").textContent = "Edit diagram details"; $("#architecture-diagram-dialog").showModal(); return;
  }
  const duplicateId = target.dataset.duplicateDiagram;
  if (duplicateId) {
    const source = state.architecture.diagrams.find(item => item.id === duplicateId); if (!source) return;
    const copy = normalizeDiagram(structuredClone(source)); copy.id = crypto.randomUUID(); copy.name = uniqueDiagramName(state.architecture.diagrams, `${source.name} copy`); copy.revision = 1;
    const copiedIds = new Map(copy.elements.map(element => [element.id, `el_${crypto.randomUUID().slice(0, 8)}`]));
    copy.elements.forEach(element => { const previous = element.id; element.id = copiedIds.get(previous); if (element.parentId) element.parentId = copiedIds.get(element.parentId) || ""; });
    copy.groups = (copy.groups || []).map(group => ({ ...group, id: `group_${crypto.randomUUID().slice(0, 8)}`, memberIds: group.memberIds.map(id => copiedIds.get(id)).filter(Boolean) }));
    copy.relationships.forEach(rel => { rel.source = copiedIds.get(rel.source) || rel.source; rel.target = copiedIds.get(rel.target) || rel.target; });
    copy.relationships.forEach(rel => rel.id = `rel_${crypto.randomUUID().slice(0, 8)}`); copy.modelElementIds = copy.elements.map(element => element.id); copy.source = serializeArchitectureDsl(copy, { includeMetadata: false });
    state.architecture.diagrams.push(copy); state.architecture.activeDiagramId = copy.id; saveArchitectureWorkspace(); renderArchitecture(); renderDiagramManager(); return;
  }
  const primaryId = target.dataset.primaryDiagram;
  if (primaryId) {
    state.architecture.primaryDiagramId = primaryId; state.components = architectureComponentsFromDiagram(primaryArchitectureDiagram()); saveArchitectureWorkspace(); renderAll(); renderDiagramManager(); return;
  }
  const moveId = target.dataset.moveDiagram;
  if (moveId) {
    const index = state.architecture.diagrams.findIndex(item => item.id === moveId); const next = index + Number(target.dataset.direction || 0);
    if (index >= 0 && next >= 0 && next < state.architecture.diagrams.length) [state.architecture.diagrams[index], state.architecture.diagrams[next]] = [state.architecture.diagrams[next], state.architecture.diagrams[index]];
    saveArchitectureWorkspace(); renderArchitecture(); renderDiagramManager(); return;
  }
  const deleteId = target.dataset.deleteDiagram;
  if (deleteId) {
    const diagram = state.architecture.diagrams.find(item => item.id === deleteId); if (!diagram || state.architecture.diagrams.length === 1) return;
    const primary = diagram.id === state.architecture.primaryDiagramId;
    if (primary) return alert("Choose Make primary on a replacement diagram before deleting the current primary diagram.");
    if (!confirm(`Delete diagram "${diagram.name}"?`)) return;
    state.architecture.diagrams = state.architecture.diagrams.filter(item => item.id !== diagram.id);
    if (state.architecture.activeDiagramId === diagram.id) state.architecture.activeDiagramId = state.architecture.diagrams[0].id;
    state.components = architectureComponentsFromDiagram(primaryArchitectureDiagram()); architectureSelectedId = ""; architectureHistory = []; architectureFuture = [];
    saveArchitectureWorkspace(); renderAll(); renderDiagramManager();
  }
});
$("#architecture-palette-group").addEventListener("change", event => { architecturePaletteGroup = (event.target as HTMLSelectElement).value; renderArchitecture(); });
$("#architecture-group-btn").addEventListener("click", groupArchitectureSelection);
$("#architecture-ungroup-btn").addEventListener("click", ungroupArchitectureSelection);
function architectureRichContext(requestedEditor?: HTMLElement | null) {
  const editor = requestedEditor || (architectureRichTextSession?.fieldId ? $<HTMLElement>(`#${architectureRichTextSession.fieldId}`) : null);
  if (!editor) return null;
  let range = architectureRichTextSession?.fieldId === editor.id ? architectureRichTextSession.range?.cloneRange() || null : null;
  if (!range || !editor.contains(range.commonAncestorContainer)) { range = document.createRange(); range.selectNodeContents(editor); }
  architectureRichTextSession = { fieldId: editor.id, range: range.cloneRange(), originalHtml: architectureRichTextSession?.fieldId === editor.id ? architectureRichTextSession.originalHtml : editor.innerHTML, historyRemembered: architectureRichTextSession?.fieldId === editor.id && architectureRichTextSession.historyRemembered };
  const selection = window.getSelection(); selection?.removeAllRanges(); selection?.addRange(range);
  return { editor, range };
}
function commitArchitectureRichFormat(editor: HTMLElement, range: Range) {
  if (!architectureRichTextSession?.historyRemembered) { rememberArchitecture(); if (architectureRichTextSession) architectureRichTextSession.historyRemembered = true; }
  updateArchitectureRichTextField(editor); editor.dataset.richOriginal = editor.innerHTML;
  architectureRichTextSession = { fieldId: editor.id, range: range.cloneRange(), originalHtml: editor.innerHTML, historyRemembered: true };
}
function wrapArchitectureRange(range: Range, wrapper: HTMLElement) { wrapper.append(range.extractContents()); range.insertNode(wrapper); range.selectNodeContents(wrapper); }
function architectureRangeElement(range: Range) { return range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE ? range.commonAncestorContainer as HTMLElement : range.commonAncestorContainer.parentElement; }
function architectureRangeWrapper(editor: HTMLElement, range: Range, selector: string) {
  const boundaryElement = (container: Node, offset: number, end = false) => {
    if (container.nodeType !== Node.ELEMENT_NODE) return container.parentElement;
    const element = container as Element; const child = element.childNodes[Math.max(0, end ? offset - 1 : offset)];
    return child?.nodeType === Node.ELEMENT_NODE ? child as HTMLElement : child?.parentElement || element as HTMLElement;
  };
  const start = boundaryElement(range.startContainer, range.startOffset)?.closest<HTMLElement>(selector);
  const end = boundaryElement(range.endContainer, range.endOffset, true)?.closest<HTMLElement>(selector);
  const wrapper = start && start === end ? start : architectureRangeElement(range)?.closest<HTMLElement>(selector);
  return wrapper && editor.contains(wrapper) ? wrapper : null;
}
function unwrapArchitectureRange(range: Range, wrapper: HTMLElement) {
  const first = wrapper.firstChild; const last = wrapper.lastChild;
  while (wrapper.firstChild) wrapper.before(wrapper.firstChild);
  wrapper.remove();
  if (first && last) { range.setStartBefore(first); range.setEndAfter(last); }
}
function syncArchitectureRichToolbar(editor: HTMLElement, range: Range) {
  const toolbar = document.querySelector<HTMLElement>(`[data-rich-for="${CSS.escape(editor.id)}"]`); if (!toolbar) return;
  const element = architectureRangeElement(range); const active = (selector: string) => Boolean(element?.closest(selector) && editor.contains(element.closest(selector)));
  const commandSelectors = { bold: "strong,b", italic: "em,i", underline: "u", strikeThrough: "s,strike", justifyLeft: '[style*="text-align: left"]', justifyCenter: '[style*="text-align: center"]', justifyRight: '[style*="text-align: right"]', insertUnorderedList: "ul", insertOrderedList: "ol" };
  toolbar.querySelectorAll<HTMLButtonElement>("[data-rich-command]").forEach(button => { const selector = commandSelectors[button.dataset.richCommand]; const pressed = selector ? active(selector) : false; button.classList.toggle("is-active", pressed); button.setAttribute("aria-pressed", String(pressed)); });
  const computed = element ? getComputedStyle(element) : null; const pointSize = computed ? Math.round(parseFloat(computed.fontSize) * 0.75) : 12;
  const family = toolbar.querySelector<HTMLSelectElement>('[data-rich-style="font-family"]'); if (family && computed) { const match = [...family.options].find(option => computed.fontFamily.toLowerCase().includes(option.value.toLowerCase())); family.value = match?.value || "Inter"; }
  const color = toolbar.querySelector<HTMLInputElement>('[data-rich-style="color"]'); if (color && computed) { const values = computed.color.match(/\d+/g)?.slice(0, 3).map(Number); if (values?.length === 3) color.value = `#${values.map(value => value.toString(16).padStart(2, "0")).join("")}`; }
  const exact = toolbar.querySelector<HTMLInputElement>("[data-rich-size-exact]"); if (exact) exact.value = String(Math.max(6, Math.min(96, pointSize || 12)));
  const preset = toolbar.querySelector<HTMLSelectElement>('[data-rich-style="font-size"]'); if (preset) preset.value = [10, 12, 18, 24].includes(pointSize) ? `${pointSize}pt` : "";
}
function applyArchitectureRichCommand(command: string, requestedEditor?: HTMLElement | null) {
  const context = architectureRichContext(requestedEditor); if (!context) return;
  const { editor, range } = context; const tags = { bold: "strong", italic: "em", underline: "u", strikeThrough: "s" };
  if (tags[command]) { const existing = architectureRangeWrapper(editor, range, `${tags[command]},${command === "bold" ? "b" : command === "italic" ? "i" : command === "strikeThrough" ? "strike" : tags[command]}`); if (existing) unwrapArchitectureRange(range, existing); else wrapArchitectureRange(range, document.createElement(tags[command])); }
  if (["justifyLeft", "justifyCenter", "justifyRight"].includes(command)) { const alignment = command === "justifyLeft" ? "left" : command === "justifyRight" ? "right" : "center"; const existing = architectureRangeWrapper(editor, range, '[style*="text-align"]'); if (existing?.style.textAlign === alignment) unwrapArchitectureRange(range, existing); else if (existing) { existing.style.textAlign = alignment; range.selectNodeContents(existing); } else { const block = document.createElement("div"); block.style.textAlign = alignment; wrapArchitectureRange(range, block); } }
  if (["insertUnorderedList", "insertOrderedList"].includes(command)) { const tag = command === "insertOrderedList" ? "ol" : "ul"; const existing = architectureRangeWrapper(editor, range, tag); if (existing) { const fragment = document.createDocumentFragment(); [...existing.children].forEach((item, index) => { if (index) fragment.append(document.createElement("br")); fragment.append(...item.childNodes); }); existing.replaceWith(fragment); range.selectNodeContents(editor); } else { const list = document.createElement(tag); const values = range.toString().split(/\n+/).filter(Boolean); list.append(...(values.length ? values : [range.toString()]).map(value => { const li = document.createElement("li"); li.textContent = value; return li; })); range.deleteContents(); range.insertNode(list); range.selectNodeContents(list); } }
  if (command === "createLink") { const href = prompt("Link URL (https:// or mailto:)", "https://") || ""; if (!/^(https?:|mailto:)/i.test(href)) return; const link = document.createElement("a"); link.href = href; wrapArchitectureRange(range, link); }
  if (command === "removeFormat") { const text = document.createTextNode(range.toString()); range.deleteContents(); range.insertNode(text); range.selectNode(text); }
  commitArchitectureRichFormat(editor, range); syncArchitectureRichToolbar(editor, range);
}
function applyArchitectureRichValue(control: HTMLInputElement | HTMLSelectElement, requestedEditor?: HTMLElement | null) {
  const context = architectureRichContext(requestedEditor); if (!context) return;
  const { editor, range } = context;
  const property = control.dataset.richSizeExact !== undefined ? "font-size" : control.dataset.richStyle || "";
  if (!property) return;
  const exactSize = Math.max(6, Math.min(96, Number(control.value) || 12));
  const value = control.dataset.richSizeExact !== undefined ? `${exactSize}pt` : control.value;
  const existing = architectureRangeWrapper(editor, range, "span");
  if (existing) { existing.style.setProperty(property, value); range.selectNodeContents(existing); }
  else { const span = document.createElement("span"); span.style.setProperty(property, value); wrapArchitectureRange(range, span); }
  commitArchitectureRichFormat(editor, range); syncArchitectureRichToolbar(editor, range);
}
$("#architecture-format-toolbar").addEventListener("click", event => {
  const button = eventElement(event).closest<HTMLButtonElement>("button"); if (!button) return;
  if (button.dataset.align) mutateArchitecture(diagram => alignDiagramElements(diagram, selectedArchitectureElementIds(diagram), button.dataset.align));
  if (button.dataset.distribute) mutateArchitecture(diagram => distributeDiagramElements(diagram, selectedArchitectureElementIds(diagram), button.dataset.distribute));
  if (button.dataset.order) mutateArchitecture(diagram => orderDiagramSelection(diagram, [...architectureSelectedIds], button.dataset.order as any));
});
document.addEventListener("selectionchange", () => { const selection = window.getSelection(); if (!selection?.rangeCount) return; const range = selection.getRangeAt(0); const node = range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE ? range.commonAncestorContainer as Element : range.commonAncestorContainer.parentElement; const editor = node?.closest<HTMLElement>(".diagram-rich-field"); if (editor) { architectureRichTextSession = { fieldId: editor.id, range: range.cloneRange(), originalHtml: architectureRichTextSession?.fieldId === editor.id ? architectureRichTextSession.originalHtml : editor.innerHTML, historyRemembered: architectureRichTextSession?.fieldId === editor.id && architectureRichTextSession.historyRemembered }; syncArchitectureRichToolbar(editor, range); } });
$("#architecture-connector-kind").addEventListener("change", event => { architectureConnectorKind = (event.target as HTMLSelectElement).value; });
$("#architecture-palette").addEventListener("click", event => {
  const target = eventElement(event).closest<HTMLElement>("[data-add-architecture]");
  if (!target) return;
  mutateArchitecture(diagram => {
    const element = createElement(target.dataset.addArchitecture, `New ${target.dataset.addArchitecture}`, 140 + diagram.elements.length * 26, 130 + diagram.elements.length * 22);
    element.taggedValues.alias = architectureAlias(element.name);
    element.layerId = diagram.activeLayerId;
    diagram.elements.push(element); diagram.modelElementIds.push(element.id); architectureSelectedId = element.id;
  });
});
$("#architecture-stage").addEventListener("pointerdown", event => {
  if ((event as PointerEvent).button !== 0) return;
  if (eventElement(event).closest(".rich-text-editor,[contenteditable='true']")) return;
  const stage = $("#architecture-stage") as HTMLElement;
  architectureInteractionStage = stage; architectureInteractionZoom = architectureZoom;
  stage.focus({ preventScroll: true });
  const connectionHandle = eventElement(event).closest<SVGElement>(".connection-handle");
  const resizeHandle = eventElement(event).closest<SVGElement>(".selection-handle[data-resize-handle],.resize-boundary-handle[data-resize-handle]");
  const endpointHandle = eventElement(event).closest<SVGElement>(".edge-endpoint-handle");
  const waypointHandle = eventElement(event).closest<SVGElement>(".edge-waypoint-handle");
  const labelHandle = eventElement(event).closest<SVGElement>(".edge-label-handle");
  const svg = stage.querySelector("svg");
  const viewBox = svg?.viewBox.baseVal;
  const viewport = viewBox ? { minX: viewBox.x, minY: viewBox.y, width: viewBox.width, height: viewBox.height } : { minX: 0, minY: 0, width: 960, height: 640 };
  if (resizeHandle?.dataset.elementId && resizeHandle.dataset.resizeHandle) {
    const element = activeArchitectureDiagram().elements.find(item => item.id === resizeHandle.dataset.elementId);
    const layer = element && activeArchitectureDiagram().layers.find(item => item.id === element.layerId);
    if (!element || layer?.locked || architectureElementTreeHasLockedLayer(element.id) || architectureElementHasLockedAncestor(element)) {
      announceArchitectureKeyboardStatus("The selected shape tree includes a locked layer and cannot resize.");
      return;
    }
    event.preventDefault(); event.stopPropagation(); architectureActiveHandle = null; architectureActiveHandleRelationshipId = "";
    architectureResize = { id: element.id, pointerId: (event as PointerEvent).pointerId, handle: resizeHandle.dataset.resizeHandle, start: architectureClientPoint((event as PointerEvent).clientX, (event as PointerEvent).clientY), original: { x: element.view.x, y: element.view.y, width: element.view.width, height: element.view.height }, lockAspectRatio: Boolean(element.view.lockAspectRatio) || (event as PointerEvent).shiftKey, moved: false, remembered: false, viewport };
    stage.classList.add("is-resizing");
    try { stage.setPointerCapture?.((event as PointerEvent).pointerId); } catch {}
    return;
  }
  if (waypointHandle?.dataset.relationshipId && waypointHandle.dataset.waypointIndex !== undefined) {
    const relationship = activeArchitectureDiagram().relationships.find(item => item.id === waypointHandle.dataset.relationshipId);
    const locked = activeArchitectureDiagram().layers.find(layer => layer.id === relationship?.layerId)?.locked;
    if (!relationship || locked) { announceArchitectureKeyboardStatus("Connector is on a locked layer and cannot move."); return; }
    event.preventDefault(); event.stopPropagation(); rememberArchitecture();
    setArchitectureElementSelection([`edge:${relationship.id}`], `edge:${relationship.id}`);
    architectureActiveHandle = { type: "waypoint", index: Number(waypointHandle.dataset.waypointIndex) };
    architectureActiveHandleRelationshipId = relationship.id;
    architectureWaypointDrag = { pointerId: (event as PointerEvent).pointerId, relationshipId: waypointHandle.dataset.relationshipId, index: Number(waypointHandle.dataset.waypointIndex), moved: false };
    try { stage.setPointerCapture?.((event as PointerEvent).pointerId); } catch {} return;
  }
  if (labelHandle?.dataset.relationshipId) {
    event.preventDefault(); event.stopPropagation();
    setArchitectureElementSelection([`edge:${labelHandle.dataset.relationshipId}`], `edge:${labelHandle.dataset.relationshipId}`);
    architectureActiveHandle = { type: "label" }; architectureActiveHandleRelationshipId = labelHandle.dataset.relationshipId; syncArchitectureKeyboardHandles(stage);
    announceArchitectureKeyboardStatus("Label position selected. Use arrow keys to move it.");
    return;
  }
  if (connectionHandle?.dataset.elementId && connectionHandle.dataset.side) {
    const element = activeArchitectureDiagram().elements.find(item => item.id === connectionHandle.dataset.elementId);
    if (!element) return;
    event.preventDefault(); event.stopPropagation();
    architectureSelectedId = element.id;
    const fixedOffset = Number(connectionHandle.dataset.offset ?? 0.5);
    architectureActiveHandle = null; architectureActiveHandleRelationshipId = "";
    architectureConnection = { pointerId: (event as PointerEvent).pointerId, relationshipId: "", endpoint: "target", fixedElementId: element.id, fixedSide: connectionHandle.dataset.side, fixedOffset, point: architectureAnchorPoint(element, connectionHandle.dataset.side, fixedOffset), targetId: "", targetSide: "", targetOffset: 0.5, moved: false, frame: 0, viewport };
    stage.classList.add("is-connecting");
    try { stage.setPointerCapture?.((event as PointerEvent).pointerId); } catch {}
    renderArchitectureCanvas();
    return;
  }
  if (endpointHandle?.dataset.relationshipId && endpointHandle.dataset.endpoint) {
    const relationship = activeArchitectureDiagram().relationships.find(item => item.id === endpointHandle.dataset.relationshipId);
    if (!relationship) return;
    if (activeArchitectureDiagram().layers.find(layer => layer.id === relationship.layerId)?.locked) { announceArchitectureKeyboardStatus("Connector is on a locked layer and cannot move."); return; }
    const endpoint = endpointHandle.dataset.endpoint as "source" | "target";
    const fixedElementId = endpoint === "source" ? relationship.target : relationship.source;
    const draggedElementId = endpoint === "source" ? relationship.source : relationship.target;
    const fixedElement = activeArchitectureDiagram().elements.find(item => item.id === fixedElementId);
    const draggedElement = activeArchitectureDiagram().elements.find(item => item.id === draggedElementId);
    if (!fixedElement || !draggedElement) return;
    const fixedRouteKey = endpoint === "source" ? "targetSide" : "sourceSide";
    const draggedRouteKey = endpoint === "source" ? "sourceSide" : "targetSide";
    const fixedSide = relationship.route?.[fixedRouteKey] || architectureSideToward(fixedElement, { x: draggedElement.view.x + draggedElement.view.width / 2, y: draggedElement.view.y + draggedElement.view.height / 2 });
    const draggedSide = relationship.route?.[draggedRouteKey] || architectureSideToward(draggedElement, { x: fixedElement.view.x + fixedElement.view.width / 2, y: fixedElement.view.y + fixedElement.view.height / 2 });
    event.preventDefault(); event.stopPropagation();
    setArchitectureElementSelection([`edge:${relationship.id}`], `edge:${relationship.id}`);
    architectureActiveHandle = { type: endpoint };
    architectureActiveHandleRelationshipId = relationship.id;
    const fixedAnchor = relationship.route?.[endpoint === "source" ? "targetAnchor" : "sourceAnchor"];
    architectureConnection = { pointerId: (event as PointerEvent).pointerId, relationshipId: relationship.id, endpoint, fixedElementId, fixedSide, fixedOffset: fixedAnchor?.offset ?? 0.5, point: architectureAnchorPoint(draggedElement, draggedSide), targetId: "", targetSide: "", targetOffset: 0.5, moved: false, frame: 0, viewport };
    stage.classList.add("is-connecting");
    try { stage.setPointerCapture?.((event as PointerEvent).pointerId); } catch {}
    renderArchitectureCanvas();
    return;
  }
  const node = eventElement(event).closest<HTMLElement>(".uml-node");
  const edge = eventElement(event).closest<HTMLElement>(".uml-edge");
  if (!node && edge?.dataset.id) {
    const now = Date.now(); const token = `edge:${edge.dataset.id}`;
    const doubleActivation = architectureLastCanvasActivation.token === token && now - architectureLastCanvasActivation.at < 450;
    architectureLastCanvasActivation = { token, at: now };
    if (doubleActivation) { event.preventDefault(); event.stopPropagation(); setArchitectureElementSelection([token], token); architectureSuppressClick = true; renderArchitecture(); }
    return;
  }
  if (!node?.dataset.id) {
    architectureActiveHandle = null; architectureActiveHandleRelationshipId = "";
    const point = architectureClientPoint((event as PointerEvent).clientX, (event as PointerEvent).clientY);
    architectureMarquee = { pointerId: (event as PointerEvent).pointerId, start: point, current: point, additive: (event as PointerEvent).shiftKey || (event as PointerEvent).metaKey || (event as PointerEvent).ctrlKey, moved: false };
    try { stage.setPointerCapture?.((event as PointerEvent).pointerId); } catch {}
    event.preventDefault(); return;
  }
  const element = activeArchitectureDiagram().elements.find(item => item.id === node.dataset.id);
  if (!element) return;
  const now = Date.now(); const activationToken = `node:${element.id}`;
  const doubleActivation = architectureLastCanvasActivation.token === activationToken && now - architectureLastCanvasActivation.at < 450;
  architectureLastCanvasActivation = { token: activationToken, at: now };
  if (doubleActivation) {
    event.preventDefault(); event.stopPropagation(); architectureActiveHandle = null; architectureActiveHandleRelationshipId = "";
    setArchitectureElementSelection([element.id], element.id); architectureSuppressClick = true; architectureSelectionHandledByPointer = false; architecturePointerSelectionWasGroup = false;
    renderArchitecture(); return;
  }
  const layer = activeArchitectureDiagram().layers.find(item => item.id === element.layerId); if (layer?.locked || architectureElementHasLockedAncestor(element)) {
    announceArchitectureKeyboardStatus("The selected shape or one of its parents is locked and cannot move.");
    return;
  }
  event.preventDefault(); architectureActiveHandle = null; architectureActiveHandleRelationshipId = "";
  const unitBeforePointer = architectureContainerGroupIds(element);
  architecturePointerSelectionWasGroup = unitBeforePointer.length > 1 && selectedArchitectureElementIds().length === unitBeforePointer.length && unitBeforePointer.every(id => architectureSelectedIds.has(id));
  selectArchitectureElement(element, (event as PointerEvent).shiftKey || (event as PointerEvent).metaKey || (event as PointerEvent).ctrlKey, false);
  architectureSelectionHandledByPointer = true;
  const movingIds = [...new Set(selectedArchitectureElementIds().flatMap(id => groupedElementIds(activeArchitectureDiagram(), id)).flatMap(id => [id, ...architectureDescendantIds(id)]))];
  const lockedMember = activeArchitectureDiagram().elements.find(item => movingIds.includes(item.id) && (activeArchitectureDiagram().layers.find(layer => layer.id === item.layerId)?.locked || architectureElementHasLockedAncestor(item)));
  if (lockedMember) {
    announceArchitectureKeyboardStatus("The selected shape tree includes a locked layer and cannot move.");
    renderArchitecture();
    return;
  }
  const positions = Object.fromEntries(activeArchitectureDiagram().elements.filter(item => movingIds.includes(item.id)).map(item => [item.id, { x: item.view.x, y: item.view.y }]));
  architectureDrag = { id: element.id, pointerId: (event as PointerEvent).pointerId, startX: (event as PointerEvent).clientX, startY: (event as PointerEvent).clientY, latestX: (event as PointerEvent).clientX, latestY: (event as PointerEvent).clientY, x: element.view.x, y: element.view.y, originalParentId: element.parentId || "", positions, moved: false, remembered: false, bypassSnap: (event as PointerEvent).altKey, frame: 0, viewport };
  stage.classList.add("is-dragging");
  try { stage.setPointerCapture?.((event as PointerEvent).pointerId); } catch {}
  renderArchitecture();
});
$("#architecture-stage").addEventListener("click", event => {
  if (architectureSuppressClick) {
    architectureSuppressClick = false;
    architectureSelectionHandledByPointer = false;
    architecturePointerSelectionWasGroup = false;
    event.preventDefault();
    return;
  }
  if (eventElement(event).closest(".edge-endpoint-handle,.edge-waypoint-handle,.edge-label-handle")) {
    event.preventDefault(); event.stopPropagation(); syncArchitectureKeyboardHandles();
    return;
  }
  const edge = eventElement(event).closest<HTMLElement>(".uml-edge");
  const node = eventElement(event).closest<HTMLElement>(".uml-node");
  if (edge?.dataset.id && selectSimulationCanvasBranch({ relationshipId: edge.dataset.id })) {
    event.preventDefault();
    return;
  }
  if (node?.dataset.id && selectSimulationCanvasBranch({ elementId: node.dataset.id })) { event.preventDefault(); return; }
  if (edge?.dataset.id) { architectureActiveHandle = null; architectureActiveHandleRelationshipId = ""; toggleArchitectureRelationshipSelection(edge.dataset.id, (event as MouseEvent).shiftKey || (event as MouseEvent).metaKey || (event as MouseEvent).ctrlKey); }
  else if (node?.dataset.id) {
    architectureActiveHandle = null; architectureActiveHandleRelationshipId = "";
    const element = activeArchitectureDiagram().elements.find(item => item.id === node.dataset.id);
    if (!architectureSelectionHandledByPointer && element) selectArchitectureElement(element, (event as MouseEvent).shiftKey || (event as MouseEvent).metaKey || (event as MouseEvent).ctrlKey);
    else if (architecturePointerSelectionWasGroup && element) selectArchitectureElement(element, false, true);
    architectureSelectionHandledByPointer = false;
    architecturePointerSelectionWasGroup = false;
  } else { architectureActiveHandle = null; architectureActiveHandleRelationshipId = ""; setArchitectureElementSelection([]); }
  renderArchitecture();
});
function openArchitectureRichTextEditor(target: HTMLElement, clientX: number, clientY: number) {
  $("#architecture-stage .rich-text-editor")?.remove();
  const diagram = activeArchitectureDiagram(); const node = target.closest<HTMLElement>(".uml-node"); const edge = target.closest<HTMLElement>(".uml-edge");
  const element = node?.dataset.id ? diagram.elements.find(item => item.id === node.dataset.id) : null;
  const relationship = edge?.dataset.id ? diagram.relationships.find(item => item.id === edge.dataset.id) : null;
  if (!element && !relationship) return;
  const editor = document.createElement("div"); editor.className = "rich-text-editor"; editor.contentEditable = "true"; editor.setAttribute("role", "textbox"); editor.setAttribute("aria-multiline", "true");
  const point = element ? { x: element.view.x, y: element.view.y, width: element.view.width, height: element.view.height } : { ...architectureClientPoint(clientX, clientY), width: 220, height: 70 };
  editor.style.left = String(point.x) + "px"; editor.style.top = String(point.y) + "px"; editor.style.width = String(Math.max(120, point.width)) + "px"; editor.style.minHeight = String(Math.max(40, point.height)) + "px";
  editor.innerHTML = (element?.richText || relationship?.richText)?.html || esc(element ? (element.kind === "text" ? element.properties?.body || element.name : element.name) : relationship?.label || "");
  let finished = false;
  const finish = (commit = true) => {
    if (finished) return; finished = true;
    if (!commit) { editor.remove(); renderArchitecture(); return; }
    const richText = sanitizeDiagramRichText(editor.innerHTML);
    mutateArchitecture(current => {
      if (element) { const item = current.elements.find(candidate => candidate.id === element.id); if (item) { item.richText = richText; item.name = richText.plainText || "Text"; if (item.kind === "text") item.properties.body = item.name; } }
      if (relationship) { const item = current.relationships.find(candidate => candidate.id === relationship.id); if (item) { item.richText = richText; item.label = richText.plainText; } }
    });
  };
  editor.addEventListener("blur", () => finish(true));
  editor.addEventListener("keydown", event => { if (event.key === "Escape") { event.preventDefault(); finish(false); } if ((event.ctrlKey || event.metaKey) && event.key === "Enter") { event.preventDefault(); finish(true); } });
  $("#architecture-stage").append(editor); requestAnimationFrame(() => editor.focus());
}
$("#architecture-stage").addEventListener("dblclick", event => {
  const target = eventElement(event).closest<HTMLElement>(".uml-node,.uml-edge"); if (!target) return;
  event.preventDefault(); event.stopPropagation();
  const diagram = activeArchitectureDiagram();
  if (target.classList.contains("uml-edge") && target.dataset.id) {
    if (selectSimulationCanvasBranch({ relationshipId: target.dataset.id })) return;
    setArchitectureElementSelection([`edge:${target.dataset.id}`], `edge:${target.dataset.id}`);
    renderArchitecture();
    return;
  }
  const element = target.dataset.id ? diagram.elements.find(item => item.id === target.dataset.id) : null;
  if (!element) return;
  if (selectSimulationCanvasBranch({ elementId: element.id })) return;
  const grouped = architectureContainerGroupIds(element, diagram);
  const wasIndividual = selectedArchitectureElementIds(diagram).length === 1 && architectureSelectedIds.has(element.id);
  setArchitectureElementSelection([element.id], element.id);
  renderArchitecture();
  if (grouped.length === 1 && wasIndividual) openArchitectureRichTextEditor(target, (event as MouseEvent).clientX, (event as MouseEvent).clientY);
});
$("#architecture-stage").addEventListener("pointermove", event => {
  if (architectureDrag || architectureResize || architectureConnection || architectureMarquee) return;
  const target = eventElement(event);
  const id = target.closest<HTMLElement>(".connection-handle")?.dataset.elementId || target.closest<HTMLElement>(".uml-node")?.dataset.id || "";
  $$("#architecture-stage .connection-hover-points").forEach(group => group.classList.toggle("is-visible", Boolean(id) && group.getAttribute("data-connection-points-for") === id));
});
$("#architecture-stage").addEventListener("pointerleave", () => $$("#architecture-stage .connection-hover-points").forEach(group => group.classList.remove("is-visible")));
window.addEventListener("pointermove", event => {
  if (architectureMarquee && event.pointerId === architectureMarquee.pointerId) {
    architectureMarquee.current = architectureClientPoint(event.clientX, event.clientY);
    architectureMarquee.moved ||= Math.hypot(architectureMarquee.current.x - architectureMarquee.start.x, architectureMarquee.current.y - architectureMarquee.start.y) > 3;
    const svg = $("#architecture-stage svg") as SVGSVGElement; if (!svg) return;
    let rect = svg.querySelector<SVGRectElement>(".marquee-selection");
    if (!rect) { rect = document.createElementNS("http://www.w3.org/2000/svg", "rect"); rect.setAttribute("class", "marquee-selection"); svg.append(rect); }
    const left = Math.min(architectureMarquee.start.x, architectureMarquee.current.x); const top = Math.min(architectureMarquee.start.y, architectureMarquee.current.y);
    rect.setAttribute("x", String(left)); rect.setAttribute("y", String(top)); rect.setAttribute("width", String(Math.abs(architectureMarquee.current.x - architectureMarquee.start.x))); rect.setAttribute("height", String(Math.abs(architectureMarquee.current.y - architectureMarquee.start.y)));
    event.preventDefault(); return;
  }
  if (architectureResize && event.pointerId === architectureResize.pointerId) {
    const point = architectureClientPoint(event.clientX, event.clientY);
    if (!architectureResize.moved && Math.hypot(point.x - architectureResize.start.x, point.y - architectureResize.start.y) < 2) return;
    if (!architectureResize.remembered) { rememberArchitecture(); architectureResize.remembered = true; }
    architectureResize.moved = true;
    applyArchitectureResize(event.clientX, event.clientY, event.altKey);
    event.preventDefault(); return;
  }
  if (architectureWaypointDrag && event.pointerId === architectureWaypointDrag.pointerId) {
    const relationship = activeArchitectureDiagram().relationships.find(item => item.id === architectureWaypointDrag?.relationshipId); const point = relationship?.route?.points?.[architectureWaypointDrag.index]; if (!point) return;
    const next = architectureClientPoint(event.clientX, event.clientY); const style = activeArchitectureDiagram().view.style; point.x = event.altKey || style.snapToGrid === false ? next.x : snapCoordinate(next.x, style.gridSize); point.y = event.altKey || style.snapToGrid === false ? next.y : snapCoordinate(next.y, style.gridSize); architectureWaypointDrag.moved = true; renderArchitectureCanvas(); event.preventDefault(); return;
  }
  if (architectureConnection && event.pointerId === architectureConnection.pointerId) {
    architectureConnection.moved = true;
    scheduleArchitectureConnectionFrame(event.clientX, event.clientY);
    event.preventDefault();
    return;
  }
  if (!architectureDrag || event.pointerId !== architectureDrag.pointerId) return;
  const dx = (event.clientX - architectureDrag.startX) / architectureInteractionZoom;
  const dy = (event.clientY - architectureDrag.startY) / architectureInteractionZoom;
  if (!architectureDrag.moved && Math.hypot(dx, dy) < 3) return;
  if (!architectureDrag.remembered) {
    rememberArchitecture();
    architectureDrag.remembered = true;
  }
  architectureDrag.moved = true;
  architectureDrag.bypassSnap = event.altKey;
  architectureDrag.latestX = event.clientX;
  architectureDrag.latestY = event.clientY;
  if (!architectureDrag.frame) architectureDrag.frame = requestAnimationFrame(applyArchitectureDragFrame);
  event.preventDefault();
});
window.addEventListener("pointerup", event => {
  if (architectureMarquee && event.pointerId === architectureMarquee.pointerId) {
    const marquee = architectureMarquee; architectureMarquee = null;
    const left = Math.min(marquee.start.x, marquee.current.x); const right = Math.max(marquee.start.x, marquee.current.x); const top = Math.min(marquee.start.y, marquee.current.y); const bottom = Math.max(marquee.start.y, marquee.current.y);
    const contained = marquee.current.x >= marquee.start.x;
    const hits: string[] = [];
    $<SVGSVGElement>("#architecture-stage svg")?.querySelectorAll<SVGGraphicsElement>(".uml-node,.uml-edge").forEach(item => {
      const box = item.getBBox(); const inside = box.x >= left && box.y >= top && box.x + box.width <= right && box.y + box.height <= bottom; const intersects = box.x <= right && box.x + box.width >= left && box.y <= bottom && box.y + box.height >= top;
      if ((contained ? inside : intersects) && item.dataset.id) hits.push(item.classList.contains("uml-edge") ? `edge:${item.dataset.id}` : item.dataset.id);
    });
    const next = marquee.additive ? new Set([...architectureSelectedIds, ...hits]) : new Set(hits); setArchitectureElementSelection([...next], hits[0] || [...next][0] || "");
    architectureSuppressClick = marquee.moved; renderArchitecture(); event.preventDefault(); return;
  }
  if (architectureResize && event.pointerId === architectureResize.pointerId) {
    const stage = architectureInteractionStage || $("#architecture-stage") as HTMLElement;
    const resized = architectureResize;
    commitArchitectureResize();
    try { stage.releasePointerCapture?.(resized.pointerId); } catch {}
    architectureResize = null; stage.classList.remove("is-resizing"); architectureInteractionStage = null; architectureInteractionZoom = architectureZoom;
    if (resized.moved) { architectureSuppressClick = true; event.preventDefault(); }
    return;
  }
  if (architectureWaypointDrag && event.pointerId === architectureWaypointDrag.pointerId) {
    const moved = architectureWaypointDrag.moved; architectureWaypointDrag = null; if (moved) { const diagram = activeArchitectureDiagram(); diagram.revision = (diagram.revision || 0) + 1; syncArchitectureContext(diagram); persistState(); renderArchitecture(); } event.preventDefault(); return;
  }
  if (architectureConnection && event.pointerId === architectureConnection.pointerId) {
    const stage = $("#architecture-stage") as HTMLElement;
    scheduleArchitectureConnectionFrame(event.clientX, event.clientY);
    const connection = architectureConnection;
    if (connection.frame) cancelAnimationFrame(connection.frame);
    architectureConnection = null;
    try { stage.releasePointerCapture?.(connection.pointerId); } catch {}
    stage.classList.remove("is-connecting");
    architectureSuppressClick = true;
    if (connection.moved && connection.targetId) {
      mutateArchitecture(diagram => {
        if (connection.relationshipId) {
          const relationship = diagram.relationships.find(item => item.id === connection.relationshipId);
          if (!relationship) return;
          relationship[connection.endpoint] = connection.targetId;
          relationship.route ||= { points: [], labelOffset: { x: 0, y: -8 } };
          relationship.route[connection.endpoint === "source" ? "sourceSide" : "targetSide"] = connection.targetSide;
          relationship.route[connection.endpoint === "source" ? "sourceAnchor" : "targetAnchor"] = { side: connection.targetSide, offset: connection.targetOffset, fixed: true };
          architectureSelectedId = `edge:${relationship.id}`;
        } else {
          const relationship = createRelationship(architectureConnectorKind, connection.fixedElementId, connection.targetId, "");
          relationship.route.sourceSide = connection.fixedSide;
          relationship.route.targetSide = connection.targetSide;
          relationship.route.sourceAnchor = { side: connection.fixedSide, offset: connection.fixedOffset, fixed: true };
          relationship.route.targetAnchor = { side: connection.targetSide, offset: connection.targetOffset, fixed: true };
          diagram.relationships.push(relationship);
          architectureSelectedId = `edge:${relationship.id}`;
        }
      });
    } else {
      renderArchitecture();
    }
    event.preventDefault();
    return;
  }
  if (!architectureDrag || event.pointerId !== architectureDrag.pointerId) return;
  const stage = architectureInteractionStage || $("#architecture-stage") as HTMLElement;
  const moved = architectureDrag.moved;
  commitArchitectureDrag();
  try { stage.releasePointerCapture?.(architectureDrag.pointerId); } catch {}
  architectureDrag = null;
  stage.classList.remove("is-dragging"); architectureInteractionStage = null; architectureInteractionZoom = architectureZoom;
  if (moved) {
    architectureSuppressClick = true;
    event.preventDefault();
  }
});
function addComponentConstraint(elementId: string) {
  mutateArchitecture(diagram => {
    const element = diagram.elements.find(item => item.id === elementId);
    if (!element) return;
    element.properties ||= {}; element.properties.constraints ||= [];
    const constraint = { id: crypto.randomUUID(), name: "Component constraint", assertion: "", severity: "error", message: "" };
    element.properties.constraints.push(constraint);
    architectureSelectedId = element.id;
    architectureSelectedConstraintId = constraint.id;
  });
  requestAnimationFrame(() => ($("#architecture-constraint-assertion") as HTMLTextAreaElement)?.focus());
}
$("#architecture-inspector").addEventListener("input", event => {
  const richEditor = eventElement(event).closest<HTMLElement>(".diagram-rich-field");
  if (richEditor) { if (!architectureInspectorEditing) { rememberArchitecture(); architectureInspectorEditing = true; } updateArchitectureRichTextField(richEditor); return; }
  const target = event.target as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
  if (!target.id) return;
  if (!architectureInspectorEditing) { rememberArchitecture(); architectureInspectorEditing = true; }
  updateArchitectureInspectorDraft(target);
});
$("#architecture-inspector").addEventListener("change", event => {
  const richValueControl = eventElement(event).closest<HTMLInputElement | HTMLSelectElement>("[data-rich-style],[data-rich-size-exact]");
  if (richValueControl) { const toolbar = richValueControl.closest<HTMLElement>("[data-rich-for]"); applyArchitectureRichValue(richValueControl, toolbar ? $<HTMLElement>(`#${toolbar.dataset.richFor}`) : null); return; }
  const richEditor = eventElement(event).closest<HTMLElement>(".diagram-rich-field");
  if (richEditor) { updateArchitectureRichTextField(richEditor); architectureInspectorEditing = false; renderArchitecture(); renderMetrics(); renderFaultTreeBuilder(); return; }
  const target = event.target as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
  if (!target.id) return;
  if (!architectureInspectorEditing) rememberArchitecture();
  if (updateArchitectureInspectorDraft(target)) {
    architectureInspectorEditing = false;
    renderArchitecture();
    renderMetrics();
    renderFaultTreeBuilder();
  }
});
$("#architecture-inspector").addEventListener("focusout", event => {
  const richEditor = eventElement(event).closest<HTMLElement>(".diagram-rich-field");
  if (richEditor) { const richText = sanitizeDiagramRichText(richEditor.innerHTML); richEditor.innerHTML = richText.html; updateArchitectureRichTextField(richEditor); }
  if (!architectureInspectorEditing) return;
  if ($("#architecture-inspector").contains((event as FocusEvent).relatedTarget as Node)) return;
  scheduleArchitectureInspectorRefresh(0);
});
$("#architecture-inspector").addEventListener("keydown", event => {
  const editor = eventElement(event).closest<HTMLElement>(".diagram-rich-field"); if (!editor) return;
  if (event.key === "Escape") { event.preventDefault(); editor.innerHTML = editor.dataset.richOriginal || ""; architectureInspectorEditing = false; editor.blur(); renderArchitecture(); return; }
  if (event.key === "Enter" && ((event as KeyboardEvent).metaKey || (event as KeyboardEvent).ctrlKey || editor.getAttribute("aria-multiline") === "false")) { event.preventDefault(); editor.blur(); }
});
$("#architecture-inspector").addEventListener("paste", event => {
  const editor = eventElement(event).closest<HTMLElement>(".diagram-rich-field"); if (!editor) return;
  event.preventDefault();
  const html = (event as ClipboardEvent).clipboardData?.getData("text/html") || esc((event as ClipboardEvent).clipboardData?.getData("text/plain") || "").replace(/\n/g, "<br>");
  const rich = sanitizeDiagramRichText(html); const content = editor.getAttribute("aria-multiline") === "false" ? esc(rich.plainText.replace(/\s*\n\s*/g, " ")) : rich.html;
  const context = architectureRichContext(editor); if (!context) return; const fragment = context.range.createContextualFragment(content); const last = fragment.lastChild; context.range.deleteContents(); context.range.insertNode(fragment); if (last) context.range.setStartAfter(last); context.range.collapse(true); commitArchitectureRichFormat(editor, context.range);
});
$("#architecture-inspector").addEventListener("pointerdown", event => {
  const toolbar = eventElement(event).closest<HTMLElement>("[data-rich-for]"); if (!toolbar) return;
  const editor = $<HTMLElement>(`#${toolbar.dataset.richFor}`); const selection = window.getSelection();
  if (editor && selection?.rangeCount && editor.contains(selection.getRangeAt(0).commonAncestorContainer)) {
    const range = selection.getRangeAt(0).cloneRange();
    architectureRichTextSession = { fieldId: editor.id, range, originalHtml: architectureRichTextSession?.fieldId === editor.id ? architectureRichTextSession.originalHtml : editor.innerHTML, historyRemembered: architectureRichTextSession?.fieldId === editor.id && architectureRichTextSession.historyRemembered };
  }
  if (eventElement(event).closest("button")) event.preventDefault();
});
$("#architecture-inspector").addEventListener("click", event => {
  const richCommand = eventElement(event).closest<HTMLButtonElement>("[data-rich-command]");
  if (richCommand?.dataset.richCommand) { const toolbar = richCommand.closest<HTMLElement>("[data-rich-for]"); applyArchitectureRichCommand(richCommand.dataset.richCommand, toolbar ? $<HTMLElement>(`#${toolbar.dataset.richFor}`) : null); return; }
  if (eventElement(event).closest("#architecture-ungroup-selection")) { ungroupArchitectureSelection(); return; }
  if (eventElement(event).closest("#architecture-transition-apply-condition")) {
    const variable = $<HTMLSelectElement>("#architecture-transition-variable")?.value;
    const operator = $<HTMLSelectElement>("#architecture-transition-operator")?.value;
    const rawValue = $<HTMLInputElement>("#architecture-transition-value")?.value.trim();
    const guard = $<HTMLTextAreaElement>("#architecture-transition-guard");
    if (variable && operator && rawValue && guard) {
      const variableType = $<HTMLOptionElement>("#architecture-transition-variable option:checked")?.dataset.type;
      const literal = variableType === "string" && !/^['"].*['"]$/.test(rawValue) ? JSON.stringify(rawValue) : rawValue;
      guard.value = `${variable} ${operator} ${literal}`;
      guard.dispatchEvent(new Event("change", { bubbles: true }));
    }
    return;
  }
  const addConstraint = eventElement(event).closest<HTMLElement>("[data-add-component-constraint]");
  if (addConstraint) addComponentConstraint(addConstraint.dataset.addComponentConstraint || "");
  const selectConstraint = eventElement(event).closest<HTMLElement>("[data-select-component-constraint]");
  if (selectConstraint) { architectureSelectedConstraintId = selectConstraint.dataset.selectComponentConstraint || ""; renderArchitecture(); }
  if (eventElement(event).closest("#architecture-delete-constraint")) {
    mutateArchitecture(diagram => {
      const element = diagram.elements.find(item => item.id === architectureSelectedId);
      if (element?.properties?.constraints) element.properties.constraints = element.properties.constraints.filter(item => item.id !== architectureSelectedConstraintId);
      architectureSelectedConstraintId = "";
    });
  }
  if (eventElement(event).closest("#architecture-connect-btn")) {
    const selected = activeArchitectureDiagram().elements.find(element => element.id === architectureSelectedId);
    const target = ($("#architecture-connect-target") as HTMLSelectElement)?.value;
    if (selected && target) mutateArchitecture(diagram => diagram.relationships.push(createRelationship(($("#architecture-connect-kind") as HTMLSelectElement).value || "dependency", selected.id, target, "interface")));
  }
  if (eventElement(event).closest("#architecture-delete-selection")) {
    deleteArchitectureSelection();
  }
  if (eventElement(event).closest("#architecture-add-waypoint")) {
    mutateArchitecture(diagram => {
      const rel = diagram.relationships.find(item => `edge:${item.id}` === architectureSelectedId); if (!rel) return;
      const source = diagram.elements.find(item => item.id === rel.source); const target = diagram.elements.find(item => item.id === rel.target); if (!source || !target) return;
      rel.route.points.push({ x: Math.round((source.view.x + source.view.width / 2 + target.view.x + target.view.width / 2) / 2), y: Math.round((source.view.y + source.view.height / 2 + target.view.y + target.view.height / 2) / 2) });
    });
  }
  if (eventElement(event).closest("#architecture-clear-waypoints")) mutateArchitecture(diagram => { const rel = diagram.relationships.find(item => `edge:${item.id}` === architectureSelectedId); if (rel) rel.route.points = []; });
});
$("#architecture-layers").addEventListener("click", event => {
  const target = eventElement(event).closest<HTMLElement>("button"); if (!target) return;
  const diagram = activeArchitectureDiagram();
  if (target.dataset.selectLayer) { diagram.activeLayerId = target.dataset.selectLayer; persistState(); renderArchitecture(); return; }
  const layer = diagram.layers.find(item => item.id === (target.dataset.toggleLayer || target.dataset.lockLayer)); if (!layer) return;
  if (target.dataset.toggleLayer) layer.visible = layer.visible === false;
  if (target.dataset.lockLayer) layer.locked = !layer.locked;
  saveArchitectureWorkspace(); renderArchitecture();
});
$("#architecture-add-layer").addEventListener("click", () => {
  const name = prompt("Layer name:", `Layer ${activeArchitectureDiagram().layers.length + 1}`)?.trim(); if (!name) return;
  mutateArchitecture(diagram => { const layer = { id: `layer-${crypto.randomUUID().slice(0, 8)}`, name, visible: true, locked: false }; diagram.layers.push(layer); diagram.activeLayerId = layer.id; }, { updateSource: false });
});
$("#architecture-grid-btn").addEventListener("click", () => mutateArchitecture(diagram => { diagram.view.style.grid = diagram.view.style.grid === false; }, { updateSource: false }));
$("#architecture-snap-btn").addEventListener("click", () => mutateArchitecture(diagram => { const enabled = !(diagram.view.style.snapToGrid !== false || diagram.view.style.snapToShapes !== false); diagram.view.style.snapToGrid = enabled; diagram.view.style.snapToShapes = enabled; }, { updateSource: false }));
function downloadDiagramSvg() {
  const diagram = activeArchitectureDiagram(); const link = document.createElement("a"); const blob = new Blob([renderSvg(diagram, { exportMode: "keynote" })], { type: "image/svg+xml" });
  link.href = URL.createObjectURL(blob); link.download = `${diagram.name.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "diagram"}.svg`; link.click(); setTimeout(() => URL.revokeObjectURL(link.href));
}
$("#architecture-export-svg-btn").addEventListener("click", downloadDiagramSvg);
$("#architecture-export-png-btn").addEventListener("click", () => {
  const diagram = activeArchitectureDiagram(); const svg = renderSvg(diagram, { includeMetadata: true }); const image = new Image(); const source = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  image.onload = () => { const canvas = document.createElement("canvas"); canvas.width = Math.max(1, image.naturalWidth * 2); canvas.height = Math.max(1, image.naturalHeight * 2); const context = canvas.getContext("2d"); context?.scale(2, 2); context?.drawImage(image, 0, 0); URL.revokeObjectURL(source); canvas.toBlob(blob => { if (!blob) return; const link = document.createElement("a"); link.href = URL.createObjectURL(blob); link.download = `${diagram.name.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "diagram"}.png`; link.click(); setTimeout(() => URL.revokeObjectURL(link.href)); }, "image/png"); };
  image.onerror = () => { URL.revokeObjectURL(source); alert("The PNG export could not be created."); }; image.src = source;
});
$("#architecture-layout").addEventListener("change", event => mutateArchitecture(diagram => Object.assign(diagram, applyAutoLayout(diagram, (event.target as HTMLSelectElement).value)), { updateSource: false }));
$("#architecture-verify-btn").addEventListener("click", () => {
  if (!applyArchitectureSource(($("#plantuml-source") as HTMLTextAreaElement).value)) return;
  const workspace = activeWorkspace();
  architectureVerification = verifyArchitecture(activeArchitectureDiagram(), state, { workspaceId: workspace.id, workspaceName: workspace.name });
  renderArchitectureVerification();
  $("#architecture-verification-panel").scrollIntoView({ behavior: "smooth", block: "nearest" });
});
$("#architecture-export-verification-json").addEventListener("click", () => downloadArchitectureVerification("json"));
$("#architecture-export-verification-html").addEventListener("click", () => downloadArchitectureVerification("html"));
$("#architecture-verification-results").addEventListener("click", event => {
  const target = eventElement(event).closest<HTMLElement>("[data-verification-select]");
  const id = target?.dataset.verificationSelect;
  if (!id) return;
  const diagram = activeArchitectureDiagram();
  architectureSelectedId = diagram.relationships.some(item => item.id === id) ? `edge:${id}` : id;
  architectureSelectedConstraintId = target?.dataset.verificationConstraint || "";
  renderArchitecture();
});
$("#architecture-undo-btn").addEventListener("click", () => {
  const previous = architectureHistory.pop(); if (!previous) return;
  architectureFuture.push(structuredClone(activeArchitectureDiagram()));
  setActiveArchitectureDiagram(previous); invalidateArchitectureVerification(); syncArchitectureContext(previous); persistState(); renderArchitecture();
});
$("#architecture-redo-btn").addEventListener("click", () => {
  const next = architectureFuture.pop(); if (!next) return;
  architectureHistory.push(structuredClone(activeArchitectureDiagram()));
  setActiveArchitectureDiagram(next); invalidateArchitectureVerification(); syncArchitectureContext(next); persistState(); renderArchitecture();
});
$("#architecture-convert-plantuml-btn").addEventListener("click", () => {
  const current = activeArchitectureDiagram();
  if (current.sourceFormat === "plantuml-asasbits-v1") return;
  const candidate = structuredClone(current);
  candidate.sourceFormat = "plantuml-asasbits-v1";
  try {
    const source = serializeArchitectureDsl(candidate, { includeMetadata: false });
    const converted = parseArchitectureDsl(source, current);
    rememberArchitecture();
    converted.source = source;
    setActiveArchitectureDiagram(converted);
    syncArchitectureContext(converted, { updateSource: false });
    invalidateSimulationPlayback("Source converted. Run simulation to start again.");
    persistState();
    renderArchitecture();
  } catch (error) {
    alert(`PlantUML conversion was not applied: ${error.message || error}`);
  }
});
$("#architecture-zoom-in").addEventListener("click", () => { architectureZoom = Math.min(2.5, Math.round((architectureZoom + 0.1) * 10) / 10); renderArchitecture(); });
$("#architecture-zoom-out").addEventListener("click", () => { architectureZoom = Math.max(0.1, Math.round((architectureZoom - 0.1) * 10) / 10); renderArchitecture(); });
$("#architecture-fit-btn").addEventListener("click", fitArchitectureToCanvas);
$("#architecture-detach-btn").addEventListener("click", openDetachedArchitecture);
$("#architecture-detached-fit").addEventListener("click", fitDetachedArchitecture);
$("#architecture-detached-zoom-in").addEventListener("click", () => { detachedArchitectureZoom = Math.min(3, Math.round((detachedArchitectureZoom + .1) * 10) / 10); renderDetachedArchitecture(); });
$("#architecture-detached-zoom-out").addEventListener("click", () => { detachedArchitectureZoom = Math.max(.1, Math.round((detachedArchitectureZoom - .1) * 10) / 10); renderDetachedArchitecture(); });
$("#architecture-detached-layout").addEventListener("change", event => mutateArchitecture(diagram => Object.assign(diagram, applyAutoLayout(diagram, (event.target as HTMLSelectElement).value))));
$("#architecture-detached-grid").addEventListener("click", () => mutateArchitecture(diagram => { diagram.view.style.grid = diagram.view.style.grid === false; }, { updateSource: false }));
$("#architecture-detached-snap").addEventListener("click", () => mutateArchitecture(diagram => { const enabled = !(diagram.view.style.snapToGrid !== false || diagram.view.style.snapToShapes !== false); diagram.view.style.snapToGrid = enabled; diagram.view.style.snapToShapes = enabled; }, { updateSource: false }));
$("#architecture-detached-undo").addEventListener("click", () => $<HTMLButtonElement>("#architecture-undo-btn").click());
$("#architecture-detached-redo").addEventListener("click", () => $<HTMLButtonElement>("#architecture-redo-btn").click());
$("#architecture-detached-fullscreen").addEventListener("click", async () => {
  const dialog = $("#architecture-detached-dialog") as HTMLDialogElement;
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await dialog.requestFullscreen();
    requestAnimationFrame(fitDetachedArchitecture);
  } catch { alert("Full-screen view is unavailable in this browser."); }
});
document.addEventListener("fullscreenchange", () => {
  $("#architecture-detached-fullscreen").textContent = document.fullscreenElement ? "Exit full screen" : "Full screen";
  if (($("#architecture-detached-dialog") as HTMLDialogElement).open) requestAnimationFrame(fitDetachedArchitecture);
});
attachArchitectureSplitter("architecture-palette-splitter", "palette");
attachArchitectureSplitter("architecture-inspector-splitter", "inspector");
$("#plantuml-source").addEventListener("input", () => {
  invalidateArchitectureVerification();
  invalidateSimulationPlayback("Model changed. Run simulation to start again.");
  renderArchitectureVerification();
  plantumlCompletionIndex = 0;
  architectureSourceDraft = ($("#plantuml-source") as HTMLTextAreaElement).value;
  activeArchitectureDiagram().sourceDraft = architectureSourceDraft;
  persistState();
  const status = $("#render-status");
  status.className = "render-status";
  status.textContent = "Editing UML source...";
  clearTimeout(architectureSourceTimer);
  architectureSourceTimer = setTimeout(() => applyArchitectureSource(architectureSourceDraft), 260);
  renderPlantumlCompletions();
});
$("#plantuml-source").addEventListener("keydown", event => {
  if ($("#plantuml-completions").hidden && (event.key === "Enter" || event.key === "Tab")) renderPlantumlCompletions();
  if ($("#plantuml-completions").hidden) return;
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    plantumlCompletionIndex = (plantumlCompletionIndex + (event.key === "ArrowDown" ? 1 : -1) + plantumlMatches.length) % plantumlMatches.length;
    renderPlantumlCompletions();
  } else if (event.key === "Enter" || event.key === "Tab") {
    event.preventDefault();
    const token = currentPlantumlToken($("#plantuml-source"));
    if (!plantumlMatches[plantumlCompletionIndex] && token) {
      plantumlCompletionRange = token;
      plantumlMatches = plantumlCompletions.filter(item => item.label.startsWith(token.text.toLowerCase())).slice(0, 7);
      plantumlCompletionIndex = 0;
    }
    insertPlantumlCompletion();
  } else if (event.key === "Escape") {
    event.preventDefault(); closePlantumlCompletions();
  }
});
$("#plantuml-completions").addEventListener("mousedown", event => {
  const item = eventElement(event).closest<HTMLElement>("[data-completion-index]");
  if (item) { event.preventDefault(); insertPlantumlCompletion(Number(item.dataset.completionIndex)); }
});
$("#plantuml-source").addEventListener("blur", () => {
  clearTimeout(architectureSourceTimer);
  applyArchitectureSource(($("#plantuml-source") as HTMLTextAreaElement).value);
  setTimeout(closePlantumlCompletions);
});
$("#sync-fmeda-btn").addEventListener("click", () => {
  const byComponent = new Map();
  state.fmeda.rows.filter(row => row.classification === "dangerous_undetected").forEach(row => byComponent.set(row.component, (byComponent.get(row.component) || 0) + evaluateExpression(row.expression)));
  for (const [component, rate] of byComponent) {
    const existing = state.quantitative.components.find(row => row.component === component);
    const update = { lambdaTotal: rate, dangerousFraction: 1, diagnosticCoverage: 0 };
    if (existing) Object.assign(existing, update); else state.quantitative.components.push({ id: crypto.randomUUID(), component, role: "FMEDA λDU handoff", ...update, proofTestHours: 8760, channels: 1, beta: 0.05 });
  }
  save(); alert(`${byComponent.size} FMEDA component rate${byComponent.size === 1 ? "" : "s"} synced to quantitative safety.`);
});

// Fault tree DSL editor and architecture handoff.
$("#fault-tree-source").addEventListener("input", event => {
  commitFaultTreeEditorDraft((event.target as HTMLTextAreaElement).value);
  persistState();
  renderFaultTree();
  renderFaultTreeCompletions();
});
$("#fault-tree-source").addEventListener("keydown", event => {
  if ($("#fault-tree-completions").hidden) return;
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    faultTreeCompletionIndex = (faultTreeCompletionIndex + (event.key === "ArrowDown" ? 1 : -1) + faultTreeMatches.length) % faultTreeMatches.length;
    renderFaultTreeCompletions();
  } else if (event.key === "Enter" || event.key === "Tab") {
    event.preventDefault(); insertFaultTreeCompletion();
  } else if (event.key === "Escape") {
    event.preventDefault(); closeFaultTreeCompletions();
  }
});
$("#fault-tree-completions").addEventListener("mousedown", event => {
  const item = eventElement(event).closest<HTMLElement>("[data-fault-tree-completion-index]");
  if (item) { event.preventDefault(); insertFaultTreeCompletion(Number(item.dataset.faultTreeCompletionIndex)); }
});
$("#fault-tree-source").addEventListener("blur", () => setTimeout(closeFaultTreeCompletions));
$("#fault-tree-source").addEventListener("scroll", () => {
  ($("#fault-tree-line-numbers") as HTMLElement).scrollTop = ($("#fault-tree-source") as HTMLTextAreaElement).scrollTop;
});
$("#fault-tree-help-btn").addEventListener("click", () => {
  let modal = document.getElementById('fault-tree-help-modal') as HTMLDivElement;
  if(!modal){
    // Create help content inline (no external dependency)
    modal = document.createElement('div');
    modal.id = 'fault-tree-help-modal';
    modal.style.cssText = `display:none;position:fixed;z-index:9999;left:0;top:0;width:100%;height:100%;background:rgba(0,0,0,0.6)`;
    modal.innerHTML = `<div style="background:white;margin:5% auto;padding:20px;border-radius:8px;width:90%;max-width:900px;max-height:80vh;overflow-y:auto;box-shadow:0 4px 20px rgba(0,0,0,0.2)"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;border-bottom:3px solid #2563eb;padding-bottom:10px"><h2 style="margin:0;font-size:22px;color:#1e40af">Fault Tree Analysis Guide</h2><button style="background:none;border:none;font-size:24px;cursor:pointer;color:#666" onclick="document.getElementById('fault-tree-help-modal').style.display='none'">✕</button></div><div style="color:#333;line-height:1.6"><h3 style="color:#2563eb;margin-top:0">What this workspace does</h3><p>FTA is a deductive method for showing how basic events combine into a defined top event. This workspace validates structure and derives qualitative minimal cut sets for coherent AND/OR/K-of-N trees; it does not establish compliance, independence, or a quantified safety target.</p><h3 style="color:#2563eb">Gate selection</h3><div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:15px"><div style="border:1px solid #ddd;padding:10px;background:#f9f9f9"><strong style="color:#1e40af">AND / OR</strong><br><small>Use for coherent causal logic and qualitative cut sets.</small></div><div style="border:1px solid #ddd;padding:10px;background:#f9f9f9"><strong style="color:#1e40af">K-of-N</strong><br><small>Use voting logic; N must match the number of inputs.</small></div><div style="border:1px solid #ddd;padding:10px;background:#f9f9f9"><strong style="color:#1e40af">NOT / NAND / NOR / XOR</strong><br><small>Rendered but non-coherent: use dedicated Boolean/probabilistic analysis.</small></div><div style="border:1px solid #ddd;padding:10px;background:#f9f9f9"><strong style="color:#1e40af">Common cause</strong><br><small>Model shared power, time, calibration, configuration, and systematic causes explicitly.</small></div></div><h3 style="color:#2563eb">Review before relying on a result</h3><ul><li>State the top event, vehicle state, ODD/operational situation, and analysis boundary.</li><li>Challenge independence and diagnostic timing; a redundant block diagram is not evidence.</li><li>Trace each finding to requirements, design actions, and verification evidence.</li></ul></div></div>`;
    document.body.appendChild(modal);
  }
  modal.style.display = 'block';
  modal.addEventListener('click', (e) => {
    if(e.target === modal) modal.style.display = 'none';
  });
});
$("#fault-tree-export-btn").addEventListener("click", () => {
  const dsl = ($("#fault-tree-source") as HTMLTextAreaElement).value;
  if(!dsl.trim()) return alert("No fault tree to export. Create or load a fault tree first.");
  const model = parseFaultTreeDsl(dsl);
  
  // Create export menu
  const menu = document.createElement('div');
  menu.style.cssText = `position:fixed;top:200px;left:50%;transform:translateX(-50%);background:white;border:1px solid #ddd;border-radius:4px;box-shadow:0 2px 8px rgba(0,0,0,0.2);z-index:9999;min-width:200px`;
  menu.innerHTML = `
    <button style="display:block;width:100%;padding:10px;border:none;background:none;text-align:left;cursor:pointer;border-bottom:1px solid #eee" id="export-dsl">📄 Export DSL (.ft)</button>
    <button style="display:block;width:100%;padding:10px;border:none;background:none;text-align:left;cursor:pointer;border-bottom:1px solid #eee" id="export-cutsets">📊 Export Cut Sets (.csv)</button>
    <button style="display:block;width:100%;padding:10px;border:none;background:none;text-align:left;cursor:pointer" id="export-json">📋 Export as JSON</button>
  `;
  document.body.appendChild(menu);
  
  // Export DSL
  document.getElementById("export-dsl").addEventListener("click", () => {
    const fileName = (model.top || "fault-tree").toLowerCase() + ".ft";
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([dsl], { type: "text/plain" }));
    link.download = fileName;
    link.click();
    document.body.removeChild(menu);
  });
  
  // Export Cut Sets
  document.getElementById("export-cutsets").addEventListener("click", () => {
    const result = faultTreeCutSets(model, model.top);
    if (result.nonCoherent) return alert("Cut-set CSV is unavailable for a tree with NOT, NAND, NOR, or XOR gates. Use a dedicated Boolean/probabilistic analysis.");
    const cutSets = result.sets;
    let csv = "Order,Cut Set,Event IDs\n";
    const byOrder = {};
    cutSets.forEach(cs => {
      const order = cs.length;
      if(!byOrder[order]) byOrder[order] = [];
      byOrder[order].push(cs);
    });
    Object.keys(byOrder).sort((a,b) => parseInt(a) - parseInt(b)).forEach(order => {
      byOrder[order].forEach(cs => {
        csv += `${order},"${cs.join(', ')}","${cs.join("; ")}"\n`;
      });
    });
    const fileName = (model.top || "cut-sets").toLowerCase() + ".csv";
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    link.download = fileName;
    link.click();
    document.body.removeChild(menu);
  });
  
  // Export JSON
  document.getElementById("export-json").addEventListener("click", () => {
    const json = JSON.stringify({ model: { ...model, nodes: [...model.nodes.values()] }, qualitativeAnalysis: faultTreeCutSets(model, model.top) }, null, 2);
    const fileName = (model.top || "fault-tree").toLowerCase() + ".json";
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    link.download = fileName;
    link.click();
    document.body.removeChild(menu);
  });
  
  // Close menu on Escape
  const closeMenu = (e) => {
    if(e.key === "Escape") { document.body.removeChild(menu); document.removeEventListener("keydown", closeMenu); }
  };
  document.addEventListener("keydown", closeMenu);
});
$("#fault-tree-save-btn").addEventListener("click", () => {
  try {
    commitFaultTreeEditorDraft();
    parseFaultTreeDsl(state.faultTree.dsl);
    save();
  } catch (error) {
    const line = Number(String(error.message || "").match(/line\s+(\d+)/i)?.[1]);
    renderFaultTree();
    if (Number.isFinite(line)) focusFaultTreeLine(line);
    handleFormError(error);
  }
});
$("#fault-tree-generate-btn").addEventListener("click", () => {
  if (!applyArchitectureSource(($("#plantuml-source") as HTMLTextAreaElement).value)) return alert("Fix the UML source before generating a fault tree.");
  if (!state.components.length) return alert("No architecture components found. Define component-like entities in UML source, then generate the starter tree.");
  state.faultTree.dsl = faultTreeFromArchitectureDsl();
  state.faultTree.activeLayer = "All";
  faultTreeEditorLayer = "All";
  state.faultTree.layerCount = Math.max(state.faultTree.layerCount || 3, 2);
  save();
  alert(`${state.components.length} architecture components were expanded into starter malfunctioning behaviours. Refine the top event and remove inapplicable events before using the analysis.`);
});
$("#fault-tree-layer").addEventListener("change", event => {
  commitFaultTreeEditorDraft();
  state.faultTree.activeLayer = (event.target as HTMLSelectElement).value;
  faultTreeEditorLayer = state.faultTree.activeLayer;
  persistState();
  ($("#fault-tree-source") as HTMLTextAreaElement).value = faultTreeEditorLayer === "All" ? state.faultTree.dsl : filteredFaultTreeDsl(state.faultTree.dsl, faultTreeEditorLayer);
  renderFaultTree();
});
$("#fault-tree-layer-count").addEventListener("change", event => {
  const value = Number((event.target as HTMLInputElement).value);
  if (!Number.isInteger(value) || value < 1 || value > 12) return alert("Layer count must be an integer between 1 and 12.");
  state.faultTree.layerCount = value;
  if (!configuredFaultTreeLayers().includes(state.faultTree.activeLayer)) state.faultTree.activeLayer = "All";
  faultTreeEditorLayer = state.faultTree.activeLayer;
  save();
});
function adjustFaultTreeZoom(change: number) {
  faultTreeZoom = Math.max(0.5, Math.min(2.5, Math.round((faultTreeZoom + change) * 10) / 10));
  renderFaultTree();
}
$("#fault-tree-zoom-in").addEventListener("click", () => adjustFaultTreeZoom(0.1));
$("#fault-tree-zoom-out").addEventListener("click", () => adjustFaultTreeZoom(-0.1));
$("#fault-tree-zoom-reset").addEventListener("click", () => { faultTreeZoom = 1; renderFaultTree(); });
$("#fault-tree-search").addEventListener("input", event => { faultTreeSearch = (event.target as HTMLInputElement).value; renderFaultTree(); });
$("#fault-tree-analysis").addEventListener("change", event => {
  const target = event.target as HTMLSelectElement;
  if (target.id === "fault-tree-cutset-limit") { faultTreeCutSetLimit = Number(target.value); renderFaultTree(); }
});
$("#fault-tree-analysis").addEventListener("click", event => {
  const target = eventElement(event).closest<HTMLElement>("[data-fault-tree-go-to-line]");
  if (target) focusFaultTreeLine(Number(target.dataset.faultTreeGoToLine));
});

// Deterministic UML simulation is integrated with the active architecture canvas.
$("#architecture-simulation-reset").addEventListener("click", resetSimulation);
$("#architecture-simulation-step").addEventListener("click", () => {
  simulationRunning = false;
  if (simulationTimer) clearTimeout(simulationTimer);
  executeSimulationStep();
});
$("#architecture-simulation-run").addEventListener("click", runSimulation);
$("#architecture-detached-simulation-run").addEventListener("click", runSimulation);
$("#architecture-simulation-speed").addEventListener("change", event => {
  simulationPlayback.speed = Math.max(0.5, Math.min(4, Number((event.target as HTMLSelectElement).value) || 1));
  renderArchitecture(); renderDetachedArchitecture();
});
$("#architecture-simulation-palette").addEventListener("change", event => {
  const variableControl = eventElement(event).closest<HTMLInputElement | HTMLSelectElement>("[data-simulation-variable]");
  if (variableControl?.dataset.simulationVariable && simulationModel && simulationState) {
    const definition = simulationModel.variables.find(item => item.name === variableControl.dataset.simulationVariable);
    if (!definition) return;
    const raw = variableControl.value;
    simulationState.variables[definition.name] = definition.type === "boolean" ? raw === "true" : definition.type === "number" ? Number(raw) : raw;
    const branches = simulationBranches(simulationModel, simulationState);
    simulationRunning = false;
    if (simulationTimer) clearTimeout(simulationTimer);
    simulationTimer = null;
    simulationPlayback = { ...simulationPlayback, mode: branches.length > 1 ? "awaiting-choice" : branches.length === 1 ? "ready" : "blocked", eligibleBranchIds: branches.map(item => item.id), selectedBranchId: branches.length === 1 ? branches[0].id : "", traversedRelationshipId: "", changedData: [`${definition.name}=${String(simulationState.variables[definition.name])}`], message: branches.length ? `${branches.length} transition${branches.length === 1 ? "" : "s"} enabled by DSL guards` : "No transition is enabled by the current variable values" };
    renderArchitecture(); renderDetachedArchitecture();
    return;
  }
  const transitionControl = eventElement(event).closest<HTMLInputElement>("[data-simulation-transition]");
  const transitionId = transitionControl?.dataset.simulationTransition || "";
  if (transitionId) selectHighlightedSimulationTransition(transitionId);
});
[$<HTMLSelectElement>("#architecture-simulation-transition"), $<HTMLSelectElement>("#architecture-detached-simulation-transition")].forEach(control => control.addEventListener("change", () => {
  if (control.value) selectHighlightedSimulationTransition(control.value);
}));
$("#architecture-validation").addEventListener("click", () => {
  const diagnostic = simulationDiagnostics.find(item => item.severity === "error");
  if (diagnostic) focusSimulationSource(Number(diagnostic.source?.line || 1), diagnostic.modelIds?.[0] || "");
});
$("#architecture-detached-stage").addEventListener("pointerdown", event => {
  const pointer = event as PointerEvent; if (pointer.button !== 0) return;
  const stage = $<HTMLElement>("#architecture-detached-stage"); const diagram = activeArchitectureDiagram();
  architectureInteractionStage = stage; architectureInteractionZoom = detachedArchitectureZoom; stage.focus({ preventScroll: true });
  const svg = stage.querySelector("svg"); const viewBox = svg?.viewBox.baseVal;
  const viewport = viewBox ? { minX: viewBox.x, minY: viewBox.y, width: viewBox.width, height: viewBox.height } : { minX: 0, minY: 0, width: 960, height: 640 };
  const resizeHandle = eventElement(event).closest<SVGElement>(".selection-handle[data-resize-handle],.resize-boundary-handle[data-resize-handle]");
  if (resizeHandle?.dataset.elementId && resizeHandle.dataset.resizeHandle) {
    const element = diagram.elements.find(item => item.id === resizeHandle.dataset.elementId); if (!element || diagram.layers.find(layer => layer.id === element.layerId)?.locked) return;
    pointer.preventDefault(); pointer.stopPropagation();
    architectureResize = { id: element.id, pointerId: pointer.pointerId, handle: resizeHandle.dataset.resizeHandle, start: architectureClientPoint(pointer.clientX, pointer.clientY), original: { x: element.view.x, y: element.view.y, width: element.view.width, height: element.view.height }, lockAspectRatio: Boolean(element.view.lockAspectRatio) || pointer.shiftKey, moved: false, remembered: false, viewport };
    stage.classList.add("is-resizing"); try { stage.setPointerCapture(pointer.pointerId); } catch {} return;
  }
  const node = eventElement(event).closest<HTMLElement>(".uml-node");
  if (!node?.dataset.id) return;
  const element = diagram.elements.find(item => item.id === node.dataset.id); if (!element || diagram.layers.find(layer => layer.id === element.layerId)?.locked || architectureElementHasLockedAncestor(element)) return;
  pointer.preventDefault();
  const selectedBeforePointer = selectedArchitectureElementIds(diagram);
  const individualDrillSelection = selectedBeforePointer.length === 1 && selectedBeforePointer[0] === element.id;
  if (!individualDrillSelection) selectArchitectureElement(element, pointer.shiftKey || pointer.metaKey || pointer.ctrlKey, false);
  const movingIds = individualDrillSelection
    ? [element.id, ...architectureDescendantIds(element.id)]
    : [...new Set(selectedArchitectureElementIds().flatMap(id => groupedElementIds(diagram, id)).flatMap(id => [id, ...architectureDescendantIds(id)]))];
  const positions = Object.fromEntries(diagram.elements.filter(item => movingIds.includes(item.id)).map(item => [item.id, { x: item.view.x, y: item.view.y }]));
  architectureDrag = { id: element.id, pointerId: pointer.pointerId, startX: pointer.clientX, startY: pointer.clientY, latestX: pointer.clientX, latestY: pointer.clientY, x: element.view.x, y: element.view.y, originalParentId: element.parentId || "", positions, moved: false, remembered: false, bypassSnap: pointer.altKey, frame: 0, viewport };
  stage.classList.add("is-dragging"); try { stage.setPointerCapture(pointer.pointerId); } catch {}
  renderArchitecture();
});
$("#architecture-detached-stage").addEventListener("click", event => {
  if (architectureSuppressClick) { architectureSuppressClick = false; event.preventDefault(); return; }
  const edge = eventElement(event).closest<HTMLElement>(".uml-edge");
  const node = eventElement(event).closest<HTMLElement>(".uml-node");
  if (edge?.dataset.id) {
    if (!selectSimulationCanvasBranch({ relationshipId: edge.dataset.id })) toggleArchitectureRelationshipSelection(edge.dataset.id, (event as MouseEvent).shiftKey || (event as MouseEvent).metaKey || (event as MouseEvent).ctrlKey);
  } else if (node?.dataset.id) {
    if (!selectSimulationCanvasBranch({ elementId: node.dataset.id })) setArchitectureElementSelection([node.dataset.id], node.dataset.id);
  } else setArchitectureElementSelection([]);
  renderArchitecture();
});
$("#architecture-detached-stage").addEventListener("dblclick", event => {
  const target = eventElement(event).closest<HTMLElement>(".uml-node,.uml-edge"); if (!target?.dataset.id) return;
  event.preventDefault(); event.stopPropagation();
  setArchitectureElementSelection([target.classList.contains("uml-edge") ? `edge:${target.dataset.id}` : target.dataset.id], target.classList.contains("uml-edge") ? `edge:${target.dataset.id}` : target.dataset.id);
  renderArchitecture();
});

// Portable project export.
$("#export-btn").addEventListener("click", async () => {
  const source = ($("#plantuml-source") as HTMLTextAreaElement).value;
  if (!applyArchitectureSource(source, { remember: false })) activeArchitectureDiagram().sourceDraft = source;
  persistState();
  const workspace = activeWorkspace();
  if (workspace.storage?.kind !== "directory") return saveWorkspaceAs();
  try { await saveWorkspaceToDirectory(workspace); renderWorkspaceControls(); }
  catch (error) { alert(error.message || "The project could not be saved to its folder."); }
});

// Bootstrap after every feature has registered its renderer and events.
async function bootstrapApplication() {
  validateFeatureRegistry();
  const main = $("main") as HTMLElement & { inert: boolean }; main.inert = true;
  setNavigationCollapsed(localStorage.getItem(NAV_COLLAPSED_KEY) === "true", false);
  await initializeProjectRepository();
  await hydrateRegistryFromServer();
  renderNavigation(); renderAll(); showView(requestedView(), "replace");
  main.inert = false;
}
void bootstrapApplication();
