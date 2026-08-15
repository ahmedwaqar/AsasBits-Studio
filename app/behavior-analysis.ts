export type SourceSpan = {
  diagramId?: string;
  modelId?: string;
  alias?: string;
  field?: string;
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
};

export type BehaviorDiagnostic = {
  id: string;
  code: string;
  severity: "error" | "warning" | "info";
  phase: "parse" | "preflight" | "simulation" | "analysis";
  category: "model" | "reachability" | "timing" | "race" | "invariant" | "assumption" | "guarantee";
  message: string;
  explanation: string;
  requiredInformation?: string;
  suggestion?: string;
  modelIds: string[];
  source?: SourceSpan;
};

export type BehaviorVariable = { name: string; type: "boolean" | "number" | "string"; initial: boolean | number | string; shared: boolean; source: SourceSpan };
export type BehaviorEvent = { name: string; payloadType?: string; source: SourceSpan };
export type BehaviorResource = { name: string; capacity: number; source: SourceSpan };
export type BehaviorProperty = { id: string; kind: "assumption" | "guarantee" | "invariant"; expression: string; source: SourceSpan };
export type BehaviorTransition = {
  id: string; sourceId: string; targetId: string; sourceAlias: string; targetAlias: string;
  event?: string; after?: number; guard?: string; effects: string[]; deadline?: number; priority: number;
  duration: number; reads: string[]; writes: string[]; acquires: string[]; releases: string[]; emits: string[];
  expected?: boolean; forbidden?: boolean; source: SourceSpan;
};
export type AnalysisBounds = { maxStates: number; maxTransitions: number; maxTime: number; maxLoopVisits: number; maxQueueDepth: number; wallClockMs: number };
export type BehaviorModel = {
  format: "asasbits-behavior-ir"; version: 1; diagramId: string; diagramName: string; diagramType: string; revision: number;
  variables: BehaviorVariable[]; events: BehaviorEvent[]; resources: BehaviorResource[]; properties: BehaviorProperty[];
  states: Array<{ id: string; alias: string; name: string; kind: string; entry: string[]; exit: string[]; source: SourceSpan }>;
  transitions: BehaviorTransition[]; initialStateIds: string[]; finalStateIds: string[]; bounds: AnalysisBounds;
  architecture: { scheduling: string; capacity: number; eventLatency: number; sharedResourcePolicy: string; concurrency: number };
};

export type RuntimeEvent = { name: string; at: number; priority: number; stableId: string };
export type SimulationState = {
  time: number; active: string[]; variables: Record<string, boolean | number | string>;
  enteredAt: Record<string, number>; queue: RuntimeEvent[]; resources: Record<string, string[]>; trace: TraceStep[]; steps: number; visits: Record<string, number>;
};
export type TraceStep = {
  index: number; time: number; transitionId: string; sourceId: string; targetId: string; event?: string;
  variables: Record<string, boolean | number | string>; message: string; source?: SourceSpan;
};
export type AnalysisFinding = {
  id: string; category: BehaviorDiagnostic["category"]; status: "passed" | "violated" | "invalid-model" | "inconclusive";
  title: string; message: string; modelIds: string[]; source?: SourceSpan; counterexample?: TraceStep[];
};
export type AnalysisReport = {
  format: "asasbits-behavior-analysis"; version: 1; engineVersion: "1.0.0"; generatedAt: string;
  model: { id: string; name: string; revision: number; hash: string };
  mode: "simulation" | "bounded-exploration"; seed: number; bounds: AnalysisBounds;
  scheduling: string; completeness: "complete-within-bounds" | "inconclusive" | "invalid-model";
  summary: Record<"passed" | "violated" | "invalidModel" | "inconclusive", number>;
  coverage: { exploredStates: number; exploredTransitions: number; reachedModelIds: string[]; elapsedMs: number };
  diagnostics: BehaviorDiagnostic[]; findings: AnalysisFinding[]; limitations: string[];
};

const DEFAULT_BOUNDS: AnalysisBounds = { maxStates: 5000, maxTransitions: 20000, maxTime: 60000, maxLoopVisits: 100, maxQueueDepth: 100, wallClockMs: 5000 };
const durationUnits = { ms: 1, s: 1000, min: 60000 };
const identifier = "[A-Za-z_][A-Za-z0-9_.-]*";
const unquote = (value: string) => {
  const text = value.trim();
  if (!text.startsWith('"')) return text;
  try { return JSON.parse(text); } catch { return text.slice(1, -1); }
};
export function parseDuration(value: string): number {
  const match = String(value).trim().match(/^(\d+(?:\.\d+)?)\s*(ms|s|min)?$/i);
  if (!match) throw new Error(`Invalid duration "${value}"; expected ms, s, or min.`);
  return Number(match[1]) * durationUnits[(match[2]?.toLowerCase() || "ms") as keyof typeof durationUnits];
}
function splitList(value = "") { return value.split(",").map(item => item.trim()).filter(Boolean); }
function span(line: number, raw: string, field?: string): SourceSpan {
  const column = Math.max(1, raw.search(/\S/) + 1);
  return { line, column, endLine: line, endColumn: raw.length + 1, field };
}
function valueOf(text: string, type: BehaviorVariable["type"]) {
  const raw = unquote(text);
  if (type === "boolean") {
    if (!["true", "false"].includes(raw.toLowerCase())) throw new Error(`Expected boolean initial value, received "${raw}".`);
    return raw.toLowerCase() === "true";
  }
  if (type === "number") {
    const number = Number(raw);
    if (!Number.isFinite(number)) throw new Error(`Expected numeric initial value, received "${raw}".`);
    return number;
  }
  return raw;
}
function modelAlias(element: any, index: number) { return String(element.taggedValues?.alias || `E${index + 1}`); }

export function compileBehaviorModel(source: string, diagram: any): { model: BehaviorModel; diagnostics: BehaviorDiagnostic[] } {
  const lines = String(source || "").split(/\r?\n/);
  const diagnostics: BehaviorDiagnostic[] = [];
  const variables: BehaviorVariable[] = [];
  const events: BehaviorEvent[] = [];
  const resources: BehaviorResource[] = [];
  const properties: BehaviorProperty[] = [];
  const transitionDetails = new Map<string, Partial<BehaviorTransition> & { source: SourceSpan }>();
  const elementDetails = new Map<string, { entry: string[]; exit: string[] }>();
  const bounds = { ...DEFAULT_BOUNDS };
  const architecture = { scheduling: "", capacity: 0, eventLatency: 0, sharedResourcePolicy: "", concurrency: 0 };
  const addParseError = (line: number, raw: string, message: string) => diagnostics.push({
    id: `parse-${line}-${diagnostics.length}`, code: "BEH-PARSE", severity: "error", phase: "parse", category: "model",
    message, explanation: "The behavioral declaration could not be compiled.", suggestion: "Correct the declaration using the UML DSL behavior syntax.",
    modelIds: [], source: span(line, raw)
  });
  // PlantUML users commonly document executable inputs in an attached
  // "Variables / Guards" note. Treat that well-defined table as shorthand
  // while leaving ordinary notes purely presentational.
  const explicitlyDeclared = new Set([...String(source || "").matchAll(/^(?:\s*)(?:variable|constant)\s+([A-Za-z_][A-Za-z0-9_.-]*)\s*:/gim)].map(match => match[1].toLowerCase()));
  const notePattern = /note\s+(?:right|left|top|bottom)\s+of\s+[A-Za-z][A-Za-z0-9_.-]*\s*\n([\s\S]*?)\n\s*end\s+note/gi;
  for (const note of String(source || "").matchAll(notePattern)) {
    if (!/^\s*Variables\s*\/\s*Guards\s*$/im.test(note[1])) continue;
    const noteStartLine = String(source || "").slice(0, note.index).split(/\r?\n/).length;
    note[1].split(/\r?\n/).forEach((raw, offset) => {
      let match = raw.trim().match(/^([A-Za-z_][A-Za-z0-9_.-]*)\s*:\s*(boolean|integer|real|number|string)\s*$/i);
      if (match && !explicitlyDeclared.has(match[1].toLowerCase())) {
        const type = match[2].toLowerCase() === "boolean" ? "boolean" : match[2].toLowerCase() === "string" ? "string" : "number";
        variables.push({ name: match[1], type: type as any, initial: type === "boolean" ? false : type === "number" ? 0 : "", shared: false, source: span(noteStartLine + offset + 1, raw, "variable") });
        explicitlyDeclared.add(match[1].toLowerCase());
        return;
      }
      match = raw.trim().match(/^([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(.+)$/);
      if (match && !explicitlyDeclared.has(match[1].toLowerCase())) {
        const value = match[2].trim(); const type = /^(?:true|false)$/i.test(value) ? "boolean" : /^-?\d+(?:\.\d+)?$/.test(value) ? "number" : "string";
        variables.push({ name: match[1], type: type as any, initial: valueOf(value, type as any), shared: false, source: span(noteStartLine + offset + 1, raw, "constant") });
        explicitlyDeclared.add(match[1].toLowerCase());
      }
    });
  }
  for (let index = 0; index < lines.length; index++) {
    const raw = lines[index]; const text = raw.trim(); const line = index + 1;
    try {
      let match = text.match(new RegExp(`^variable\\s+(${identifier})\\s*:\\s*(boolean|number|string)\\s*=\\s*(.+?)(?:\\s+(shared))?$`, "i"));
      if (match) { variables.push({ name: match[1], type: match[2].toLowerCase() as any, initial: valueOf(match[3], match[2].toLowerCase() as any), shared: Boolean(match[4]), source: span(line, raw, "variable") }); continue; }
      match = text.match(new RegExp(`^constant\\s+(${identifier})\\s*:\\s*(boolean|number|string)\\s*=\\s*(.+)$`, "i"));
      if (match) { variables.push({ name: match[1], type: match[2].toLowerCase() as any, initial: valueOf(match[3], match[2].toLowerCase() as any), shared: false, source: span(line, raw, "constant") }); continue; }
      match = text.match(new RegExp(`^clock\\s+(${identifier})$`, "i"));
      if (match) { variables.push({ name: match[1], type: "number", initial: 0, shared: false, source: span(line, raw, "clock") }); continue; }
      match = text.match(new RegExp(`^event\\s+(${identifier})(?:\\s*:\\s*(${identifier}))?$`, "i"));
      if (match) { events.push({ name: match[1], payloadType: match[2], source: span(line, raw, "event") }); continue; }
      match = text.match(new RegExp(`^resource\\s+(${identifier})(?:\\s+capacity\\s+(\\d+))?$`, "i"));
      if (match) { resources.push({ name: match[1], capacity: Number(match[2] || 1), source: span(line, raw, "resource") }); continue; }
      match = text.match(/^(assumption|guarantee|invariant)\s+("(?:\\.|[^"\\])*"|.+)$/i);
      if (match) { properties.push({ id: `${match[1].toLowerCase()}-${line}`, kind: match[1].toLowerCase() as any, expression: unquote(match[2]), source: span(line, raw, match[1].toLowerCase()) }); continue; }
      match = text.match(/^bounds\s*\{$/i);
      if (match) {
        for (index++; index < lines.length && lines[index].trim() !== "}"; index++) {
          const boundRaw = lines[index]; const bound = boundRaw.trim().match(/^(maxStates|maxTransitions|maxTime|maxLoopVisits|maxQueueDepth|wallClock)\s+(.+)$/i);
          if (!bound) { if (lines[index].trim()) addParseError(index + 1, boundRaw, "Unsupported analysis bound."); continue; }
          const key = ({ maxstates: "maxStates", maxtransitions: "maxTransitions", maxtime: "maxTime", maxloopvisits: "maxLoopVisits", maxqueuedepth: "maxQueueDepth", wallclock: "wallClockMs" } as any)[bound[1].toLowerCase()];
          bounds[key] = ["maxTime", "wallClockMs"].includes(key) ? parseDuration(bound[2]) : Number(bound[2]);
        }
        continue;
      }
      match = text.match(/^(?:architectureLimits|architecture)\s*\{$/i);
      if (match) {
        for (index++; index < lines.length && lines[index].trim() !== "}"; index++) {
          const limitRaw = lines[index]; const limit = limitRaw.trim().match(/^(scheduling|capacity|eventLatency|sharedResourcePolicy|concurrency)\s+(.+)$/i);
          if (!limit) { if (lines[index].trim()) addParseError(index + 1, limitRaw, "Unsupported architecture limitation."); continue; }
          const key = limit[1] as keyof typeof architecture;
          (architecture as any)[key] = key === "eventLatency" ? parseDuration(limit[2]) : ["capacity", "concurrency"].includes(key) ? Number(limit[2]) : unquote(limit[2]);
        }
        continue;
      }
      match = text.match(new RegExp(`^(${identifier})\\s+(?:-->|->|\\.\\.>)\\s+(${identifier})\\s*:\\s*.*?\\[([^\\]]+)\\]\\s*(?:/.*)?$`, "i"));
      if (match) {
        const key = `${match[1].toLowerCase()}->${match[2].toLowerCase()}`;
        transitionDetails.set(key, { source: span(line, raw, "transition"), guard: match[3].trim(), effects: [], reads: [], writes: [], acquires: [], releases: [], emits: [] });
        continue;
      }
      const relationship = text.match(new RegExp(`^(?:(?:controlFlow|objectFlow|interruptFlow|message)?\\s*(${identifier})\\s+(?:-->|->|\\.\\.>)\\s+(${identifier})(?:\\s*:\\s*.*?)?|behavior\\s+"[^"]+"\\s+for\\s+(${identifier})\\s+(?:-->|->|\\.\\.>)\\s+(${identifier}))\\s*\\{$`, "i"));
      if (relationship) {
        const sourceAlias = relationship[1] || relationship[3]; const targetAlias = relationship[2] || relationship[4];
        const key = `${sourceAlias.toLowerCase()}->${targetAlias.toLowerCase()}`;
        const detail: Partial<BehaviorTransition> & { source: SourceSpan } = { source: span(line, raw, "transition"), effects: [], reads: [], writes: [], acquires: [], releases: [], emits: [] };
        for (index++; index < lines.length && lines[index].trim() !== "}"; index++) {
          const propertyRaw = lines[index]; const property = propertyRaw.trim().match(/^(on|after|guard|effect|deadline|priority|duration|reads|writes|acquire|release|emit|expected|forbidden)\s+(.+)$/i);
          if (!property) { if (lines[index].trim()) addParseError(index + 1, propertyRaw, "Unsupported transition behavior property."); continue; }
          const name = property[1].toLowerCase(); const value = unquote(property[2]);
          if (name === "on") detail.event = value;
          else if (name === "after") detail.after = parseDuration(value);
          else if (name === "guard") detail.guard = value;
          else if (name === "effect") detail.effects!.push(value);
          else if (name === "deadline") detail.deadline = parseDuration(value);
          else if (name === "priority") detail.priority = Number(value);
          else if (name === "duration") detail.duration = parseDuration(value);
          else if (name === "expected" || name === "forbidden") (detail as any)[name] = value.toLowerCase() !== "false";
          else (detail as any)[name === "acquire" ? "acquires" : name === "release" ? "releases" : name === "emit" ? "emits" : name] = splitList(value);
        }
        transitionDetails.set(key, detail);
        continue;
      }
      const element = text.match(new RegExp(`^(?:state|activity|lifeline)\\s+.+\\s+as\\s+(${identifier})\\s*\\{$`, "i"));
      if (element) {
        const detail = { entry: [] as string[], exit: [] as string[] };
        const nextContent = lines.slice(index + 1).find(line => line.trim() && !/^'/.test(line.trim()))?.trim() || "";
        // Composite PlantUML state blocks contain nested states and
        // transitions; do not consume them as an entry/exit extension block.
        if (/^(?:entry|exit)\s+/i.test(nextContent)) {
          for (index++; index < lines.length && lines[index].trim() !== "}"; index++) {
            const property = lines[index].trim().match(/^(entry|exit)\s+(.+)$/i);
            if (property) detail[property[1].toLowerCase() as "entry" | "exit"].push(unquote(property[2]));
          }
          elementDetails.set(element[1].toLowerCase(), detail);
        }
      }
    } catch (error) { addParseError(line, raw, error instanceof Error ? error.message : "Invalid behavior declaration."); }
  }
  const elements = diagram?.elements || [];
  const byId = new Map(elements.map((element: any, index: number) => [element.id, { element, alias: modelAlias(element, index) }]));
  const states = elements.filter((element: any) => !["note", "swimlane", "activityFrame", "frame", "activation"].includes(element.kind)).map((element: any, index: number) => {
    const alias = modelAlias(element, index); const detail = elementDetails.get(alias.toLowerCase()) || { entry: [], exit: [] };
    return { id: element.id, alias, name: element.name, kind: element.kind, ...detail, source: { diagramId: diagram.id, modelId: element.id, alias, line: 1, column: 1, endLine: 1, endColumn: 1 } };
  });
  const transitions: BehaviorTransition[] = (diagram?.relationships || []).filter((rel: any) => ["controlFlow", "objectFlow", "interruptFlow", "message"].includes(rel.kind)).map((rel: any) => {
    const source = byId.get(rel.source) as any; const target = byId.get(rel.target) as any;
    const key = `${source?.alias.toLowerCase()}->${target?.alias.toLowerCase()}`; const detail = transitionDetails.get(key);
    return {
      id: rel.id, sourceId: rel.source, targetId: rel.target, sourceAlias: source?.alias || rel.source, targetAlias: target?.alias || rel.target,
      event: detail?.event, after: detail?.after, guard: detail?.guard, effects: detail?.effects || [], deadline: detail?.deadline,
      priority: Number(detail?.priority || 0), duration: Number(detail?.duration || 0), reads: detail?.reads || [], writes: detail?.writes || [],
      acquires: detail?.acquires || [], releases: detail?.releases || [], emits: detail?.emits || [], expected: detail?.expected, forbidden: detail?.forbidden,
      source: { ...(detail?.source || span(1, "", "transition")), diagramId: diagram.id, modelId: rel.id, alias: rel.taggedValues?.alias }
    };
  });
  const model: BehaviorModel = {
    format: "asasbits-behavior-ir", version: 1, diagramId: diagram.id, diagramName: diagram.name, diagramType: diagram.type, revision: diagram.revision || 0,
    variables, events, resources, properties, states, transitions,
    initialStateIds: states.filter(state => ["initialState", "start"].includes(state.kind)).map(state => state.id),
    finalStateIds: states.filter(state => ["finalState", "end"].includes(state.kind)).map(state => state.id),
    bounds, architecture
  };
  model.states.forEach(state => { state.source.diagramId = diagram.id; });
  return { model, diagnostics: [...diagnostics, ...preflightBehaviorModel(model)] };
}

function diagnostic(model: BehaviorModel, code: string, severity: BehaviorDiagnostic["severity"], category: BehaviorDiagnostic["category"], message: string, source?: SourceSpan, modelIds: string[] = [], requiredInformation?: string, suggestion?: string): BehaviorDiagnostic {
  void model;
  return { id: `${code}-${source?.line || 0}-${modelIds.join("-")}`, code, severity, phase: "preflight", category, message, explanation: message, requiredInformation, suggestion, modelIds, source };
}
export function preflightBehaviorModel(model: BehaviorModel): BehaviorDiagnostic[] {
  const result: BehaviorDiagnostic[] = [];
  const stateIds = new Set(model.states.map(state => state.id)); const events = new Set(model.events.map(event => event.name)); const variables = new Set(model.variables.map(variable => variable.name)); const resources = new Set(model.resources.map(resource => resource.name));
  if (!model.initialStateIds.length) result.push(diagnostic(model, "BEH-INITIAL-MISSING", "error", "model", "No executable initial node is defined.", undefined, [], "Add an initialState or start node.", "Connect one initial node to the first executable state."));
  if (!model.transitions.length) result.push(diagnostic(model, "BEH-TRANSITIONS-MISSING", "error", "model", "The diagram has no executable flow relationships.", undefined, [], "Add controlFlow, interruptFlow, objectFlow, or message relationships."));
  if (!model.architecture.scheduling) result.push(diagnostic(model, "BEH-SCHEDULING-MISSING", "warning", "model", "Scheduling policy is not specified.", undefined, [], "Set architectureLimits.scheduling.", "Use deterministic-priority unless another policy is required."));
  if (!model.architecture.concurrency) result.push(diagnostic(model, "BEH-CONCURRENCY-MISSING", "warning", "model", "Architecture concurrency is not specified.", undefined, [], "Set architectureLimits.concurrency.", "Use 1 for single-threaded run-to-completion execution."));
  for (const transition of model.transitions) {
    if (!stateIds.has(transition.sourceId) || !stateIds.has(transition.targetId)) result.push(diagnostic(model, "BEH-ENDPOINT", "error", "model", "Transition endpoint cannot be resolved.", transition.source, [transition.id]));
    if (transition.event && !events.has(transition.event)) result.push(diagnostic(model, "BEH-EVENT-UNRESOLVED", "error", "model", `Event "${transition.event}" is not declared.`, transition.source, [transition.id], `Declare event ${transition.event}.`));
    for (const name of [...transition.reads, ...transition.writes]) if (!variables.has(name)) result.push(diagnostic(model, "BEH-VARIABLE-UNRESOLVED", "error", "model", `Variable "${name}" is not declared.`, transition.source, [transition.id]));
    for (const name of [...transition.acquires, ...transition.releases]) if (!resources.has(name)) result.push(diagnostic(model, "BEH-RESOURCE-UNRESOLVED", "error", "model", `Resource "${name}" is not declared.`, transition.source, [transition.id]));
    if (model.diagramType === "activity" && !transition.duration && !model.finalStateIds.includes(transition.targetId)) result.push(diagnostic(model, "BEH-DURATION-MISSING", "warning", "timing", `Flow ${transition.sourceAlias} → ${transition.targetAlias} has no duration.`, transition.source, [transition.id], "Specify duration to make deadline analysis meaningful."));
  }
  const outgoing = new Map<string, BehaviorTransition[]>();
  model.transitions.forEach(transition => { const list = outgoing.get(transition.sourceId) || []; list.push(transition); outgoing.set(transition.sourceId, list); });
  for (const [sourceId, transitions] of outgoing) {
    const unconditional = transitions.filter(transition => !transition.guard && transition.event === undefined && transition.after === undefined);
    if (unconditional.length > 1 && new Set(unconditional.map(item => item.priority)).size !== unconditional.length) result.push(diagnostic(model, "BEH-GUARD-OVERLAP", "warning", "model", "Multiple unconditional transitions have equal priority and will be explored nondeterministically.", unconditional[0].source, [sourceId, ...unconditional.map(item => item.id)], "Add mutually exclusive guards or distinct priorities when nondeterminism is unintended."));
    if (transitions.length > 1 && transitions.some(transition => !transition.guard)) result.push(diagnostic(model, "BEH-GUARD-GAP", "warning", "model", "A branch has incomplete guard coverage or an unconditional alternative.", transitions[0].source, [sourceId], "Provide explicit, mutually exclusive guards."));
  }
  const writers = new Map<string, BehaviorTransition[]>();
  model.transitions.forEach(transition => transition.writes.forEach(name => { const list = writers.get(name) || []; list.push(transition); writers.set(name, list); }));
  for (const [name, transitions] of writers) if (transitions.length > 1 && !transitions.every(item => item.acquires.length)) result.push(diagnostic(model, "BEH-AMBIGUOUS-WRITERS", "warning", "race", `Shared variable "${name}" has multiple unprotected writers.`, transitions[0].source, transitions.map(item => item.id), "Declare and acquire a shared resource around conflicting access."));
  return result;
}

function evalExpression(expression: string, state: SimulationState, model: BehaviorModel, lastEvent = ""): boolean {
  let source = expression.trim();
  source = source.replace(/\bstate\(([^)]+)\)/gi, (_, alias) => String(state.active.some(id => model.states.find(item => item.id === id)?.alias.toLowerCase() === String(alias).replace(/["']/g, "").toLowerCase())));
  source = source.replace(/\bevent\(([^)]+)\)/gi, (_, event) => String(lastEvent.toLowerCase() === String(event).replace(/["']/g, "").toLowerCase()));
  source = source.replace(/\b([A-Za-z_][A-Za-z0-9_.-]*)\b/g, token => {
    if (["true", "false", "and", "or", "not"].includes(token.toLowerCase())) return ({ true: "1", false: "0", and: "&&", or: "||", not: "!" } as any)[token.toLowerCase()];
    if (Object.prototype.hasOwnProperty.call(state.variables, token)) {
      const value = state.variables[token];
      return typeof value === "boolean" ? (value ? "1" : "0") : JSON.stringify(value);
    }
    return JSON.stringify(token);
  });
  if (!/^[\s\d"'().=!<>&|+\-*/]+$/.test(source)) throw new Error("Unsupported expression.");
  return Boolean(Function(`"use strict"; return (${source})`)());
}
function applyEffect(effect: string, state: SimulationState) {
  const match = effect.match(/^([A-Za-z_][A-Za-z0-9_.-]*)\s*(=|\+=|-=)\s*(.+)$/);
  if (!match || !(match[1] in state.variables)) throw new Error(`Unsupported effect "${effect}".`);
  const current = state.variables[match[1]]; const raw = match[3].trim();
  const value = raw in state.variables ? state.variables[raw] : raw === "true" ? true : raw === "false" ? false : /^-?\d+(?:\.\d+)?$/.test(raw) ? Number(raw) : unquote(raw);
  if (match[2] === "=") state.variables[match[1]] = value;
  else state.variables[match[1]] = Number(current) + (match[2] === "+=" ? 1 : -1) * Number(value);
}
export function createInitialSimulationState(model: BehaviorModel): SimulationState {
  return { time: 0, active: [...model.initialStateIds], enteredAt: Object.fromEntries(model.initialStateIds.map(id => [id, 0])), variables: Object.fromEntries(model.variables.map(variable => [variable.name, variable.initial])), queue: [], resources: Object.fromEntries(model.resources.map(resource => [resource.name, []])), trace: [], steps: 0, visits: {} };
}
function enabledTransitions(model: BehaviorModel, state: SimulationState): BehaviorTransition[] {
  return model.transitions.filter(transition => state.active.includes(transition.sourceId) && (!transition.event || state.queue.some(event => event.name === transition.event && event.at <= state.time)) && (transition.after === undefined || state.time - (state.enteredAt[transition.sourceId] || 0) >= transition.after) && (!transition.guard || evalExpression(transition.guard, state, model, transition.event)) && transition.acquires.every(resource => (state.resources[resource]?.length || 0) < (model.resources.find(item => item.name === resource)?.capacity || 1))).sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id));
}
export function simulationBranches(model: BehaviorModel, state: SimulationState) {
  const enabled = enabledTransitions(model, state);
  if (!enabled.length) return [];
  const priority = enabled[0].priority;
  return enabled.filter(item => item.priority === priority);
}
function nextSimulationWakeTime(model: BehaviorModel, state: SimulationState) {
  const delayed = model.transitions
    .filter(item => state.active.includes(item.sourceId) && item.after !== undefined)
    .map(item => (state.enteredAt[item.sourceId] || 0) + item.after!)
    .filter(time => time > state.time);
  const queued = state.queue.filter(item => item.at > state.time).map(item => item.at);
  return Math.min(...delayed, ...queued);
}
export function stepSimulation(model: BehaviorModel, input: SimulationState, transitionId?: string): SimulationState {
  const state = structuredClone(input); let candidates = simulationBranches(model, state);
  if (transitionId) candidates = candidates.filter(candidate => candidate.id === transitionId);
  if (!candidates.length) {
    const nextTime = nextSimulationWakeTime(model, state);
    if (Number.isFinite(nextTime)) { state.time = nextTime; return stepSimulation(model, state, transitionId); }
    return state;
  }
  const transition = candidates[0];
  transition.releases.forEach(resource => { state.resources[resource] = (state.resources[resource] || []).filter(owner => owner !== transition.sourceId); });
  transition.acquires.forEach(resource => { (state.resources[resource] ||= []).push(transition.targetId); });
  transition.effects.forEach(effect => applyEffect(effect, state));
  if (transition.event) {
    const index = state.queue.findIndex(event => event.name === transition.event && event.at <= state.time);
    if (index >= 0) state.queue.splice(index, 1);
  }
  transition.emits.forEach((event, index) => state.queue.push({ name: event, at: state.time + model.architecture.eventLatency, priority: transition.priority, stableId: `${transition.id}-${index}` }));
  state.queue.sort((a, b) => a.at - b.at || b.priority - a.priority || a.stableId.localeCompare(b.stableId));
  state.time += transition.duration;
  state.active = state.active.filter(id => id !== transition.sourceId).concat(transition.targetId);
  delete state.enteredAt[transition.sourceId];
  state.enteredAt[transition.targetId] = state.time;
  state.steps++;
  state.visits[transition.id] = (state.visits[transition.id] || 0) + 1;
  state.trace.push({ index: state.trace.length, time: state.time, transitionId: transition.id, sourceId: transition.sourceId, targetId: transition.targetId, event: transition.event, variables: structuredClone(state.variables), message: `${transition.sourceAlias} → ${transition.targetAlias}`, source: transition.source });
  return state;
}
function stateKey(state: SimulationState) { return JSON.stringify([state.time, [...state.active].sort(), state.enteredAt, state.variables, state.queue, state.resources]); }
function hashText(source: string) { let hash = 2166136261; for (let index = 0; index < source.length; index++) hash = Math.imul(hash ^ source.charCodeAt(index), 16777619); return (hash >>> 0).toString(16).padStart(8, "0"); }
function propertyStatus(property: BehaviorProperty, state: SimulationState, model: BehaviorModel, lastEvent: string): boolean | null {
  const expression = property.expression.trim();
  const always = expression.match(/^always\s+(.+)$/i);
  const eventually = expression.match(/^eventually\s*\[\s*<=\s*([^\]]+)\]\s+(.+)$/i);
  const after = expression.match(/^after\s+([A-Za-z_][A-Za-z0-9_.-]*)\s+eventually\s*\[\s*<=\s*([^\]]+)\]\s+(.+)$/i);
  const until = expression.match(/^(.+)\s+until\s+(.+)$/i);
  if (always) return evalExpression(always[1], state, model, lastEvent);
  if (eventually) return evalExpression(eventually[2], state, model, lastEvent) ? true : state.time > parseDuration(eventually[1]) ? false : null;
  if (after) return lastEvent !== after[1] ? null : evalExpression(after[3], state, model, lastEvent) ? true : state.time > parseDuration(after[2]) ? false : null;
  if (until) return evalExpression(until[2], state, model, lastEvent) || evalExpression(until[1], state, model, lastEvent) ? null : false;
  return evalExpression(expression, state, model, lastEvent);
}

export function analyzeBehavior(model: BehaviorModel, diagnostics: BehaviorDiagnostic[] = [], options: { seed?: number; cancelled?: () => boolean; progress?: (value: any) => void } = {}): AnalysisReport {
  const started = Date.now(); const findings: AnalysisFinding[] = [];
  const fatal = diagnostics.some(item => item.severity === "error");
  const reached = new Set<string>(); let exploredTransitions = 0; let boundReached = false;
  if (fatal) findings.push({ id: "invalid-model", category: "model", status: "invalid-model", title: "Model is not executable", message: "Resolve preflight errors before bounded exploration.", modelIds: [] });
  const queue = fatal ? [] : [createInitialSimulationState(model)]; const visited = new Set<string>();
  const violations = new Set<string>();
  while (queue.length) {
    if (options.cancelled?.()) { boundReached = true; break; }
    if (visited.size >= model.bounds.maxStates || exploredTransitions >= model.bounds.maxTransitions || Date.now() - started >= model.bounds.wallClockMs) { boundReached = true; break; }
    const state = queue.shift()!; const key = stateKey(state); if (visited.has(key)) continue; visited.add(key);
    state.active.forEach(id => reached.add(id));
    const lastEvent = state.trace.at(-1)?.event || "";
    for (const property of model.properties) {
      try {
        const result = propertyStatus(property, state, model, lastEvent);
        if (result === false && !violations.has(property.id)) {
          violations.add(property.id);
          findings.push({ id: property.id, category: property.kind, status: "violated", title: `${property.kind} violated`, message: property.expression, modelIds: state.active, source: property.source, counterexample: state.trace });
        }
      } catch (error) {
        findings.push({ id: `${property.id}-invalid`, category: property.kind, status: "invalid-model", title: `Invalid ${property.kind}`, message: error instanceof Error ? error.message : "Invalid property.", modelIds: [], source: property.source });
      }
    }
    const branches = simulationBranches(model, state);
    if (!branches.length) {
      const nextTime = nextSimulationWakeTime(model, state);
      if (Number.isFinite(nextTime) && nextTime <= model.bounds.maxTime) {
        const advanced = structuredClone(state);
        advanced.time = nextTime;
        queue.push(advanced);
        continue;
      }
      if (!state.active.every(id => model.finalStateIds.includes(id))) findings.push({ id: `deadlock-${hashText(key)}`, category: "reachability", status: "violated", title: "Deadlock or unexpected terminal configuration", message: `Execution stopped at ${state.time} ms outside a final node.`, modelIds: state.active, counterexample: state.trace });
      continue;
    }
    if (branches.length > 1) {
      const writes = branches.flatMap(item => item.writes.map(name => ({ name, transition: item })));
      for (const pair of writes) if (writes.some(other => other.name === pair.name && other.transition.id !== pair.transition.id && !pair.transition.acquires.some(resource => other.transition.acquires.includes(resource)))) findings.push({ id: `race-${pair.name}-${state.steps}`, category: "race", status: "violated", title: "Data race", message: `Concurrent transitions can write "${pair.name}" without a shared resource.`, modelIds: branches.map(item => item.id), counterexample: state.trace });
      const outcomes = branches.map(branch => stateKey(stepSimulation(model, state, branch.id)));
      if (new Set(outcomes).size > 1) findings.push({ id: `event-race-${state.steps}`, category: "race", status: "violated", title: "Event ordering race", message: "Equal-priority transitions lead to observably different outcomes.", modelIds: branches.map(item => item.id), counterexample: state.trace });
    }
    for (const branch of branches) {
      const next = stepSimulation(model, state, branch.id); exploredTransitions++;
      const responseTime = next.time - (state.enteredAt[branch.sourceId] ?? state.time);
      if (branch.deadline !== undefined && responseTime > branch.deadline) findings.push({ id: `deadline-${branch.id}-${state.steps}`, category: "timing", status: "violated", title: "Deadline missed", message: `${branch.sourceAlias} → ${branch.targetAlias} completed ${responseTime} ms after entering its source state; deadline is ${branch.deadline} ms.`, modelIds: [branch.id], source: branch.source, counterexample: next.trace });
      if (next.time > model.bounds.maxTime || (next.visits[branch.id] || 0) > model.bounds.maxLoopVisits || next.queue.length > model.bounds.maxQueueDepth) { boundReached = true; continue; }
      queue.push(next);
    }
    if (visited.size % 100 === 0) options.progress?.({ exploredStates: visited.size, exploredTransitions, queuedStates: queue.length });
  }
  for (const state of model.states) if (!reached.has(state.id) && !["initialState", "start"].includes(state.kind)) findings.push({ id: `unreachable-${state.id}`, category: "reachability", status: boundReached ? "inconclusive" : "violated", title: "Unreachable model element", message: `${state.name} was not reached during bounded exploration.`, modelIds: [state.id], source: state.source });
  for (const property of model.properties) if (!findings.some(item => item.id === property.id || item.id === `${property.id}-invalid`)) findings.push({ id: property.id, category: property.kind, status: boundReached ? "inconclusive" : "passed", title: `${property.kind} satisfied within bounds`, message: property.expression, modelIds: [], source: property.source });
  const unique = [...new Map(findings.map(item => [item.id, item])).values()];
  const summary = { passed: 0, violated: 0, invalidModel: 0, inconclusive: 0 };
  unique.forEach(item => { if (item.status === "invalid-model") summary.invalidModel++; else summary[item.status]++; });
  return {
    format: "asasbits-behavior-analysis", version: 1, engineVersion: "1.0.0", generatedAt: new Date().toISOString(),
    model: { id: model.diagramId, name: model.diagramName, revision: model.revision, hash: hashText(JSON.stringify(model)) },
    mode: "bounded-exploration", seed: options.seed || 1, bounds: model.bounds, scheduling: model.architecture.scheduling || "deterministic-priority",
    completeness: fatal ? "invalid-model" : boundReached ? "inconclusive" : "complete-within-bounds",
    summary, coverage: { exploredStates: visited.size, exploredTransitions, reachedModelIds: [...reached], elapsedMs: Date.now() - started },
    diagnostics, findings: unique,
    limitations: ["Results are exhaustive only within the reported bounds.", "This report is engineering evidence, not certification or an unrestricted formal proof.", "Starvation and priority inversion are outside this engine version."]
  };
}
