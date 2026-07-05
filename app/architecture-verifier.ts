import { validateDiagram } from "./uml-core.js";

export type VerificationStatus = "pass" | "warning" | "fail" | "error";
export type VerificationSeverity = "error" | "warning" | "info";

export type VerificationResult = {
  id: string;
  kind: "semantic" | "assertion";
  status: VerificationStatus;
  severity: VerificationSeverity;
  title: string;
  message: string;
  rule?: string;
  constraintId?: string;
  governedModelId?: string;
  referencedModelIds: string[];
  source?: { alias?: string };
};

export type VerificationReport = {
  format: "asasbits-architecture-verification";
  version: 1;
  generatedAt: string;
  workspace: { id?: string; name?: string };
  diagram: { id: string; name: string; type: string; revision: number };
  summary: Record<VerificationStatus | "total", number>;
  results: VerificationResult[];
};

type Token = { type: "identifier" | "string" | "number" | "operator" | "punctuation" | "eof"; value: string; position: number };
type EvaluationContext = { diagram: any; workspace: any; aliases: Map<string, any>; references: Set<string>; target?: any };

export class ArchitectureAssertionError extends Error {
  position: number;
  constructor(message: string, position = 0) {
    super(`${message} at column ${position + 1}`);
    this.name = "ArchitectureAssertionError";
    this.position = position;
  }
}

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let index = 0;
  while (index < source.length) {
    if (/\s/.test(source[index])) { index++; continue; }
    const position = index;
    const char = source[index];
    if (char === '"') {
      let raw = '"'; index++;
      while (index < source.length) {
        raw += source[index];
        if (source[index] === '"' && source[index - 1] !== "\\") { index++; break; }
        index++;
      }
      if (!raw.endsWith('"') || raw.length === 1) throw new ArchitectureAssertionError("Unterminated string", position);
      try { tokens.push({ type: "string", value: JSON.parse(raw), position }); }
      catch { throw new ArchitectureAssertionError("Invalid string", position); }
      continue;
    }
    const two = source.slice(index, index + 2);
    if ([">=", "<=", "==", "!="].includes(two)) { tokens.push({ type: "operator", value: two, position }); index += 2; continue; }
    if ([">", "<"].includes(char)) { tokens.push({ type: "operator", value: char, position }); index++; continue; }
    if (["(", ")", ","].includes(char)) { tokens.push({ type: "punctuation", value: char, position }); index++; continue; }
    const number = source.slice(index).match(/^-?(?:\d+(?:\.\d+)?|\.\d+)/);
    if (number) { tokens.push({ type: "number", value: number[0], position }); index += number[0].length; continue; }
    const identifier = source.slice(index).match(/^[A-Za-z_][A-Za-z0-9_.-]*/);
    if (identifier) { tokens.push({ type: "identifier", value: identifier[0], position }); index += identifier[0].length; continue; }
    throw new ArchitectureAssertionError(`Unsupported character "${char}"`, position);
  }
  tokens.push({ type: "eof", value: "", position: source.length });
  return tokens;
}

function elementAlias(element: any) { return String(element?.taggedValues?.alias || ""); }
function relationshipMatches(rel: any, source: any, target: any, kind?: string) {
  return rel.source === source.id && rel.target === target.id && (!kind || rel.kind.toLowerCase() === kind.toLowerCase());
}
function traceRecords(workspace: any, alias: string, recordType: string) {
  const same = (value: any) => String(value || "").toLowerCase() === alias.toLowerCase();
  const requirements = (workspace?.requirements || []).filter((row: any) => same(row.component));
  const fmea = (workspace?.fmea || []).filter((row: any) => same(row.component));
  const fmeda = (workspace?.fmeda?.rows || []).filter((row: any) => same(row.component));
  const faultTree = String(workspace?.faultTree?.dsl || "").split(/\r?\n/).filter(line => /^\s*component\s*:/i.test(line) && same(line.replace(/^\s*component\s*:\s*/i, "").trim()));
  const hazards = [...requirements, ...fmea].filter((row: any) => row.hazard);
  return ({ requirement: requirements, hazard: hazards, fmea, fmeda, faulttree: faultTree } as Record<string, any[]>)[recordType.toLowerCase()] || null;
}

function resolveElement(value: any, context: EvaluationContext) {
  const alias = String(value);
  const element = alias.toLowerCase() === "self" ? context.target : context.aliases.get(alias.toLowerCase());
  if (alias.toLowerCase() === "self" && !element) throw new ArchitectureAssertionError("SELF is only available to a component-scoped constraint");
  if (!element) throw new ArchitectureAssertionError(`Unknown architecture alias "${alias}"`);
  context.references.add(element.id);
  return element;
}

function invoke(name: string, args: any[], context: EvaluationContext): any {
  const diagram = context.diagram;
  const lower = name.toLowerCase();
  if (lower === "exists") {
    if (args.length !== 1) throw new ArchitectureAssertionError("exists expects one alias");
    const requested = String(args[0]).toLowerCase();
    const element = requested === "self" ? context.target : context.aliases.get(requested);
    if (requested === "self" && !context.target) throw new ArchitectureAssertionError("SELF is only available to a component-scoped constraint");
    if (element) context.references.add(element.id);
    return Boolean(element);
  }
  if (lower === "kind" || lower === "stereotype") {
    if (args.length !== 2) throw new ArchitectureAssertionError(`${name} expects an alias and value`);
    const element = resolveElement(args[0], context);
    return String(lower === "kind" ? element.kind : element.stereotype || "").toLowerCase() === String(args[1]).toLowerCase();
  }
  if (lower === "connected") {
    if (args.length < 2 || args.length > 3) throw new ArchitectureAssertionError("connected expects source, target, and optional relationship kind");
    const source = resolveElement(args[0], context); const target = resolveElement(args[1], context);
    return (diagram.relationships || []).some((rel: any) => relationshipMatches(rel, source, target, args[2] && String(args[2])));
  }
  if (lower === "reachable") {
    if (args.length < 2 || args.length > 3) throw new ArchitectureAssertionError("reachable expects source, target, and optional relationship kind");
    const source = resolveElement(args[0], context); const target = resolveElement(args[1], context); const kind = args[2] && String(args[2]).toLowerCase();
    const visited = new Set([source.id]); const queue = [source.id];
    while (queue.length) {
      const current = queue.shift();
      for (const rel of diagram.relationships || []) {
        if (rel.source !== current || (kind && String(rel.kind).toLowerCase() !== kind)) continue;
        if (rel.target === target.id) return true;
        if (!visited.has(rel.target)) { visited.add(rel.target); queue.push(rel.target); }
      }
    }
    return source.id === target.id;
  }
  if (lower === "elementcount") {
    if (args.length > 1) throw new ArchitectureAssertionError("elementCount expects zero or one kind");
    return (diagram.elements || []).filter((element: any) => !args.length || String(element.kind).toLowerCase() === String(args[0]).toLowerCase()).length;
  }
  if (lower === "connectioncount") {
    if (args.length > 1) throw new ArchitectureAssertionError("connectionCount expects zero or one relationship kind");
    return (diagram.relationships || []).filter((rel: any) => !args.length || String(rel.kind).toLowerCase() === String(args[0]).toLowerCase()).length;
  }
  if (lower === "hastrace") {
    if (args.length !== 2) throw new ArchitectureAssertionError("hasTrace expects an alias and record type");
    const element = resolveElement(args[0], context); const records = traceRecords(context.workspace, elementAlias(element), String(args[1]));
    if (!records) throw new ArchitectureAssertionError(`Unsupported trace record type "${args[1]}"`);
    return records.length > 0;
  }
  if (lower === "alltraced") {
    if (args.length !== 2) throw new ArchitectureAssertionError("allTraced expects an element kind and record type");
    const elements = (diagram.elements || []).filter((element: any) => String(element.kind).toLowerCase() === String(args[0]).toLowerCase());
    elements.forEach((element: any) => context.references.add(element.id));
    return elements.length > 0 && elements.every((element: any) => {
      const records = traceRecords(context.workspace, elementAlias(element), String(args[1]));
      if (!records) throw new ArchitectureAssertionError(`Unsupported trace record type "${args[1]}"`);
      return records.length > 0;
    });
  }
  if (lower === "nodeadends") {
    if (args.length) throw new ArchitectureAssertionError("noDeadEnds expects no arguments");
    const terminalKinds = new Set(["end", "finalState"]);
    const flowKinds = diagram.type === "activity" ? new Set(["controlFlow", "objectFlow", "interruptFlow"]) : diagram.type === "state" ? new Set(["controlFlow", "interruptFlow"]) : null;
    return (diagram.elements || []).filter((element: any) => !terminalKinds.has(element.kind) && !["note", "swimlane", "activityFrame"].includes(element.kind)).every((element: any) => (diagram.relationships || []).some((rel: any) => rel.source === element.id && (!flowKinds || flowKinds.has(rel.kind))));
  }
  throw new ArchitectureAssertionError(`Unknown assertion function "${name}"`);
}

export function evaluateArchitectureAssertion(source: string, diagram: any, workspace: any = {}, options: { targetAlias?: string } = {}) {
  const tokens = tokenize(String(source || "")); let index = 0;
  const references = new Set<string>();
  const aliases = new Map<string, any>((diagram.elements || []).map((element: any) => [elementAlias(element).toLowerCase(), element]));
  const target = options.targetAlias ? aliases.get(options.targetAlias.toLowerCase()) : undefined;
  if (options.targetAlias && !target) throw new ArchitectureAssertionError(`Unknown governed component alias "${options.targetAlias}"`);
  const context: EvaluationContext = { diagram, workspace, aliases, references, target };
  const peek = () => tokens[index];
  const take = (value?: string) => { const token = tokens[index]; if (value && token.value.toLowerCase() !== value.toLowerCase()) throw new ArchitectureAssertionError(`Expected "${value}"`, token.position); index++; return token; };
  const parsePrimary = (): any => {
    const token = peek();
    if (token.value === "(") { take("("); const value = parseOr(); take(")"); return value; }
    if (token.type === "string") return take().value;
    if (token.type === "number") return Number(take().value);
    if (token.type !== "identifier") throw new ArchitectureAssertionError("Expected a value or function", token.position);
    const name = take().value;
    if (name.toLowerCase() === "true") return true;
    if (name.toLowerCase() === "false") return false;
    if (peek().value !== "(") return name;
    take("("); const args = [];
    if (peek().value !== ")") { do { args.push(parseOr()); if (peek().value !== ",") break; take(","); } while (true); }
    take(")"); return invoke(name, args, context);
  };
  const parseComparison = (): any => {
    const left = parsePrimary(); const operator = peek();
    if (operator.type !== "operator") return left;
    take(); const right = parsePrimary();
    return ({ "==": left === right, "!=": left !== right, ">": left > right, "<": left < right, ">=": left >= right, "<=": left <= right } as Record<string, boolean>)[operator.value];
  };
  const parseNot = (): any => peek().value.toLowerCase() === "not" ? (take("not"), !Boolean(parseNot())) : parseComparison();
  const parseAnd = (): any => { let value = parseNot(); while (peek().value.toLowerCase() === "and") { take("and"); const right = parseNot(); value = Boolean(value) && Boolean(right); } return value; };
  const parseOr = (): any => { let value = parseAnd(); while (peek().value.toLowerCase() === "or") { take("or"); const right = parseAnd(); value = Boolean(value) || Boolean(right); } return value; };
  const value = parseOr();
  if (peek().type !== "eof") throw new ArchitectureAssertionError(`Unexpected token "${peek().value}"`, peek().position);
  return { value: Boolean(value), referencedModelIds: [...references] };
}

function semanticVerification(diagram: any): VerificationResult[] {
  const results: VerificationResult[] = [];
  const add = (id: string, severity: VerificationSeverity, title: string, message: string, referencedModelIds: string[] = []) => results.push({ id, kind: "semantic", status: severity === "error" ? "error" : "warning", severity, title, message, referencedModelIds });
  const elements = diagram.elements || []; const relationships = diagram.relationships || []; const ids = new Set(elements.map((element: any) => element.id));
  validateDiagram(diagram).warnings.filter((warning: any) => !["Relationship endpoint is missing from the diagram", "Generalization cannot target itself"].includes(warning.message)).forEach((warning: any, index: number) => add(`uml-${index}`, "warning", "UML semantic warning", warning.message, [warning.elementId || warning.relationshipId].filter(Boolean)));
  relationships.forEach((rel: any, index: number) => {
    if (!ids.has(rel.source) || !ids.has(rel.target)) add(`endpoint-${index}`, "error", "Missing relationship endpoint", `Relationship ${rel.label || rel.kind} references an element outside this diagram.`, [rel.id]);
    if (rel.source === rel.target) add(`self-${index}`, rel.kind === "generalization" ? "error" : "warning", "Self-referencing relationship", `${rel.kind} connects an element to itself.`, [rel.id, rel.source]);
  });
  if (["activity", "state"].includes(diagram.type)) {
    const startKinds = diagram.type === "activity" ? ["start"] : ["initialState"];
    const endKinds = diagram.type === "activity" ? ["end"] : ["finalState"];
    const flowKinds = diagram.type === "activity" ? new Set(["controlFlow", "objectFlow", "interruptFlow"]) : new Set(["controlFlow", "interruptFlow"]);
    const starts = elements.filter((element: any) => startKinds.includes(element.kind));
    const terminals = new Set(elements.filter((element: any) => endKinds.includes(element.kind)).map((element: any) => element.id));
    if (!starts.length) add("missing-start", "error", "Missing initial node", `${diagram.type} diagrams require a ${startKinds[0]} node.`);
    if (!terminals.size) add("missing-end", "warning", "Missing terminal node", `${diagram.type} diagrams should define an ${endKinds[0]} node.`);
    relationships.filter((rel: any) => !flowKinds.has(rel.kind)).forEach((rel: any) => add(`flow-${rel.id}`, "warning", "Unexpected flow relationship", `${rel.kind} is not an executable ${diagram.type} flow.`, [rel.id]));
    const reachable = new Set(starts.map((element: any) => element.id)); const queue = [...reachable];
    while (queue.length) {
      const current = queue.shift();
      for (const rel of relationships) {
        if (rel.source !== current || !flowKinds.has(rel.kind)) continue;
        if (!ids.has(rel.target)) { add(`flow-endpoint-${rel.id}`, "error", "Invalid flow endpoint", "A flow points outside the diagram.", [rel.id]); continue; }
        if (!reachable.has(rel.target)) { reachable.add(rel.target); queue.push(rel.target); }
      }
    }
    elements.filter((element: any) => ![...startKinds, ...endKinds, "note", "swimlane", "activityFrame"].includes(element.kind) && !reachable.has(element.id)).forEach((element: any) => add(`unreachable-${element.id}`, "warning", "Unreachable model element", `${element.name} cannot be reached from an initial node.`, [element.id]));
    elements.filter((element: any) => reachable.has(element.id) && !terminals.has(element.id) && !["note", "swimlane", "activityFrame"].includes(element.kind) && !relationships.some((rel: any) => rel.source === element.id && flowKinds.has(rel.kind))).forEach((element: any) => add(`dead-end-${element.id}`, "warning", "Unexpected dead end", `${element.name} has no outgoing executable flow.`, [element.id]));
  }
  return results;
}

export function verifyArchitecture(diagram: any, workspaceContext: any = {}, metadata: { workspaceId?: string; workspaceName?: string; generatedAt?: string } = {}): VerificationReport {
  const results = semanticVerification(diagram);
  const scopedRules = [
    ...(diagram.properties?.constraints || []).map((constraint: any) => ({ constraint, target: null })),
    ...(diagram.elements || []).flatMap((target: any) => (target.properties?.constraints || []).map((constraint: any) => ({ constraint, target })))
  ];
  for (const { constraint, target } of scopedRules) {
    const expression = String(constraint.assertion || "").trim(); const alias = String(constraint.id || ""); const targetAlias = target ? elementAlias(target) : "";
    if (!expression) {
      results.push({ id: `constraint-${constraint.id}`, kind: "assertion", status: "pass", severity: "info", title: constraint.name, message: "Constraint has no executable assertion and was skipped.", constraintId: constraint.id, governedModelId: target?.id, referencedModelIds: target ? [target.id] : [], source: { alias } });
      continue;
    }
    const severity: VerificationSeverity = ["warning", "info"].includes(constraint.severity) ? constraint.severity : "error";
    try {
      const evaluated = evaluateArchitectureAssertion(expression, diagram, workspaceContext, { targetAlias });
      const status: VerificationStatus = evaluated.value ? "pass" : severity === "warning" || severity === "info" ? "warning" : "fail";
      results.push({ id: `constraint-${constraint.id}`, kind: "assertion", status, severity, title: targetAlias ? `${constraint.name} · ${targetAlias}` : constraint.name, message: evaluated.value ? "Assertion passed." : constraint.message || "Architecture assertion failed.", rule: expression, constraintId: constraint.id, governedModelId: target?.id, referencedModelIds: [...new Set([...(target ? [target.id] : []), ...evaluated.referencedModelIds])], source: { alias } });
    } catch (error) {
      results.push({ id: `constraint-${constraint.id}`, kind: "assertion", status: "error", severity: "error", title: constraint.name, message: error.message || "Assertion could not be evaluated.", rule: expression, constraintId: constraint.id, governedModelId: target?.id, referencedModelIds: target ? [target.id] : [], source: { alias } });
    }
  }
  const summary = { total: results.length, pass: 0, warning: 0, fail: 0, error: 0 };
  results.forEach(result => summary[result.status]++);
  return { format: "asasbits-architecture-verification", version: 1, generatedAt: metadata.generatedAt || new Date().toISOString(), workspace: { id: metadata.workspaceId, name: metadata.workspaceName }, diagram: { id: diagram.id, name: diagram.name || "Architecture", type: diagram.type || "component", revision: diagram.revision || 0 }, summary, results };
}
