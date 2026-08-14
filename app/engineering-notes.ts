import { Editor, Extension, Node, generateJSON, mergeAttributes, type JSONContent } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import TextAlign from "@tiptap/extension-text-align";
import { TextStyleKit } from "@tiptap/extension-text-style";
import Highlight from "@tiptap/extension-highlight";
import Image from "@tiptap/extension-image";
import { TableKit } from "@tiptap/extension-table";
import Placeholder from "@tiptap/extension-placeholder";
import { Selection } from "@tiptap/pm/state";
import type { ResolvedPos } from "@tiptap/pm/model";

export type NotePageFormat = "A4" | "Letter";
export type NoteOrientation = "portrait" | "landscape";

export interface NotePageSetup {
  format: NotePageFormat;
  orientation: NoteOrientation;
  marginsMm: { top: number; right: number; bottom: number; left: number };
  header: JSONContent;
  footer: JSONContent;
  showPageNumbers: boolean;
  zoom: number;
}

export interface EngineeringNotepadData {
  schemaVersion: 1;
  document: JSONContent;
  pageSetup: NotePageSetup;
  recentColors: { text: string[]; highlight: string[] };
  brainstormType: "fmea" | "hara";
  brainstormRows: Array<Record<string, any>>;
  /** A renderable compatibility copy for older exports and integrations. */
  html?: string;
}

export interface NotesEditorSnapshot {
  document: JSONContent;
  html: string;
  pageCount: number;
  wordCount: number;
}

export type NoteAssetResolver = (id: string) => Promise<string | undefined>;

export interface EngineeringNotesEditorOptions {
  element: HTMLElement;
  data: EngineeringNotepadData;
  project?: string;
  documentTitle?: string;
  onChange?: (snapshot: NotesEditorSnapshot) => void;
  /** Return a transient blob/data URL for the stored asset ID. Blob URLs are revoked by the editor. */
  resolveAsset?: NoteAssetResolver;
}

export const NOTE_TEXT_COLORS = Object.freeze(["#172033", "#475569", "#B42318", "#B54708", "#027A48", "#175CD3", "#6941C6", "#C11574"]);
export const NOTE_HIGHLIGHT_COLORS = Object.freeze(["", "#FEF3C7", "#FEE4E2", "#D1FADF", "#D1E9FF", "#E9D7FE", "#FCE7F6", "#E2E8F0"]);

const DEFAULT_HEADER: JSONContent = { type: "doc", content: [{ type: "paragraph" }] };
const DEFAULT_FOOTER: JSONContent = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Page {page} of {pages}" }] }] };

function uuid() {
  return globalThis.crypto?.randomUUID?.() || `note-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function paragraph(text = ""): JSONContent {
  return { type: "paragraph", ...(text ? { content: [{ type: "text", text }] } : {}) };
}

function page(content: JSONContent[] = [paragraph()], id = uuid(), forcedBreak = false): JSONContent {
  return { type: "page", attrs: { id, forcedBreak, header: "", footer: "", pageNumber: 1, totalPages: 1 }, content: content.length ? content : [paragraph()] };
}

export function defaultNotePageSetup(): NotePageSetup {
  return {
    format: "A4",
    orientation: "portrait",
    marginsMm: { top: 20, right: 20, bottom: 20, left: 20 },
    header: structuredClone(DEFAULT_HEADER),
    footer: structuredClone(DEFAULT_FOOTER),
    showPageNumbers: true,
    zoom: 1
  };
}

export function defaultNoteDocument(): JSONContent {
  return { type: "doc", content: [page()] };
}

function clamp(value: unknown, minimum: number, maximum: number, fallback: number) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(minimum, Math.min(maximum, number)) : fallback;
}

function plainText(content: JSONContent | undefined): string {
  if (!content) return "";
  if (content.type === "text") return String(content.text || "");
  return (content.content || []).map(plainText).join(content.type === "paragraph" ? "" : " ").replace(/\s+/g, " ").trim();
}

function escapeHtml(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

const SAFE_LINK_PROTOCOL = /^(#|https?:|mailto:)/i;
const SAFE_LEGACY_IMAGE_DATA = /^data:image\/(?:png|jpe?g|gif|webp|avif);base64,/i;
const SAFE_COLOR = /^#[0-9a-f]{6}$/i;
const SAFE_FONT_FAMILIES = new Set(["Manrope", "Arial", "Georgia", "DM Mono"]);
const SAFE_FONT_SIZES = new Set(["9pt", "10pt", "11pt", "12pt", "14pt", "18pt", "24pt", "32pt"]);
const SAFE_LINE_HEIGHTS = new Set(["1", "1.15", "1.5", "2"]);

export const NOTE_ASSET_PLACEHOLDER_SRC = "data:image/svg+xml;charset=utf-8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='640' height='360' viewBox='0 0 640 360'%3E%3Crect width='640' height='360' rx='12' fill='%23eef3f0'/%3E%3Cpath d='M170 255l82-87 57 59 57-66 104 94H170z' fill='%23b8c9c1'/%3E%3Ccircle cx='236' cy='119' r='25' fill='%2393aca1'/%3E%3Ctext x='320' y='310' text-anchor='middle' font-family='Arial,sans-serif' font-size='18' fill='%23596b63'%3EEngineering note image%3C/text%3E%3C/svg%3E";

function noteAssetId(value: unknown) {
  const source = String(value || "").trim();
  const candidate = source.toLowerCase().startsWith("asset:") ? source.slice(6) : source;
  return candidate && candidate.length <= 500 && !/[\u0000-\u001f\u007f]/.test(candidate) ? candidate : "";
}

export function noteImageRenderAttributes(source: unknown) {
  const value = String(source || "").trim();
  const assetId = value.toLowerCase().startsWith("asset:") ? noteAssetId(value) : "";
  return assetId
    ? { src: NOTE_ASSET_PLACEHOLDER_SRC, "data-note-asset": assetId }
    : { src: SAFE_LEGACY_IMAGE_DATA.test(value) ? value : "" };
}

function canonicalImageSource(source: unknown, explicitAssetId?: unknown) {
  const assetId = noteAssetId(explicitAssetId) || (String(source || "").toLowerCase().startsWith("asset:") ? noteAssetId(source) : "");
  if (assetId) return `asset:${assetId}`;
  const value = String(source || "").trim();
  return SAFE_LEGACY_IMAGE_DATA.test(value) ? value : "";
}

function safeResolvedAssetUrl(value: unknown) {
  const url = String(value || "").trim();
  return /^(blob:)/i.test(url) || SAFE_LEGACY_IMAGE_DATA.test(url) ? url : "";
}

function safeImageDimension(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.round(Math.max(24, Math.min(2400, number))) : null;
}

function safeCssStyle(style: string) {
  const declarations: string[] = [];
  for (const declaration of String(style || "").split(";")) {
    const separator = declaration.indexOf(":");
    if (separator < 1) continue;
    const property = declaration.slice(0, separator).trim().toLowerCase();
    const value = declaration.slice(separator + 1).trim().replace(/[{}<>]/g, "");
    if ((property === "color" || property === "background-color") && SAFE_COLOR.test(value)) declarations.push(`${property}:${value}`);
    else if (property === "text-align" && ["left", "center", "right", "justify"].includes(value)) declarations.push(`${property}:${value}`);
    else if (property === "font-family" && SAFE_FONT_FAMILIES.has(value.replace(/^['"]|['"]$/g, ""))) declarations.push(`${property}:${value}`);
    else if (property === "font-size" && SAFE_FONT_SIZES.has(value)) declarations.push(`${property}:${value}`);
    else if (property === "line-height" && SAFE_LINE_HEIGHTS.has(value)) declarations.push(`${property}:${value}`);
    else if (property === "margin-left" && /^(?:24|48|72|96|120|144)px$/.test(value)) declarations.push(`${property}:${value}`);
  }
  return declarations.join(";");
}

/** Normalize legacy or pasted HTML to the editor's permitted, local-first schema. */
export function sanitizeNoteHtml(html: string) {
  const input = String(html || "");
  if (typeof DOMParser === "undefined") {
    const text = input
      .replace(/<(script|style|iframe|object|embed|svg|math|form|button|input)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
      .replace(/<[^>]*>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return `<p>${escapeHtml(text)}</p>`;
  }
  const body = new DOMParser().parseFromString(`<body>${String(html || "")}</body>`, "text/html").body;
  const allowed = new Set(["A", "ASIDE", "B", "BLOCKQUOTE", "BR", "CODE", "DIV", "EM", "FIGCAPTION", "FIGURE", "H1", "H2", "H3", "HR", "I", "IMG", "LI", "OL", "P", "PRE", "S", "SECTION", "SPAN", "STRONG", "TABLE", "TBODY", "TD", "TH", "THEAD", "TR", "U", "UL"]);
  const safeClasses = new Set(["note-artifact-link", "note-page", "note-page-break", "note-raw-block", "note-raw-meta", "note-raw-content"]);
  for (const element of Array.from(body.querySelectorAll("*"))) {
    if (["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "SVG", "MATH", "FORM", "BUTTON", "INPUT"].includes(element.tagName)) {
      element.remove();
      continue;
    }
    if (!allowed.has(element.tagName)) { element.replaceWith(...element.childNodes); continue; }
    const customStructure =
      (element.tagName === "SECTION" && element.hasAttribute("data-note-page")) ||
      (element.tagName === "ASIDE" && element.hasAttribute("data-raw-note")) ||
      (element.tagName === "DIV" && (element.hasAttribute("data-page-break") || ["note-raw-meta", "note-raw-content"].includes(element.className)));
    if (["SECTION", "ASIDE", "DIV"].includes(element.tagName) && !customStructure) { element.replaceWith(...element.childNodes); continue; }
    if (element.tagName === "IMG") {
      const imageElement = element as HTMLImageElement;
      for (const dimension of ["width", "height"] as const) {
        const value = safeImageDimension(imageElement.getAttribute(dimension) || imageElement.style[dimension]);
        if (value) element.setAttribute(dimension, String(value));
      }
    }
    for (const attribute of Array.from(element.attributes)) {
      const name = attribute.name.toLowerCase();
      const value = attribute.value;
      const allowedAttribute = [
        "href", "src", "alt", "title", "width", "height", "class", "style", "target", "rel", "data-notepad-artifact", "data-go", "colspan", "rowspan",
        "data-note-page", "data-page-id", "data-id", "data-forced-break", "data-header", "data-footer", "data-page-number", "data-total-pages",
        "data-raw-note", "data-raw-note-id", "data-recorded-at", "data-source", "data-page-break", "data-note-asset"
      ].includes(name);
      const unsafeLink = name === "href" && !SAFE_LINK_PROTOCOL.test(value);
      const htmlAssetId = noteAssetId(element.getAttribute("data-note-asset"));
      const unsafeSource = name === "src" && !canonicalImageSource(value, htmlAssetId);
      const unsafeClass = name === "class" && !value.split(/\s+/).filter(Boolean).every((className: string) => safeClasses.has(className));
      const unsafeTarget = name === "target" && value !== "_blank";
      const unsafeDimension = (name === "width" || name === "height") && safeImageDimension(value) === null;
      const unsafeAssetId = name === "data-note-asset" && (element.tagName !== "IMG" || !noteAssetId(value));
      if (!allowedAttribute || unsafeLink || unsafeSource || unsafeClass || unsafeTarget || unsafeDimension || unsafeAssetId || name.startsWith("on")) {
        element.removeAttribute(attribute.name);
      } else if (name === "style") {
        const style = safeCssStyle(value);
        if (style) element.setAttribute("style", style); else element.removeAttribute("style");
      } else if (name === "rel") {
        element.setAttribute("rel", "noopener noreferrer nofollow");
      } else if (name === "src" && htmlAssetId) {
        element.setAttribute("src", NOTE_ASSET_PLACEHOLDER_SRC);
      } else if (name === "width" || name === "height") {
        element.setAttribute(name, String(safeImageDimension(value)));
      }
    }
  }
  return body.innerHTML || "<p></p>";
}

const NoteDocument = Node.create({ name: "doc", topNode: true, content: "notePage+" });

const NotePage = Node.create({
  name: "page",
  group: "notePage",
  content: "block+",
  defining: true,
  isolating: true,
  addAttributes() {
    return {
      id: { default: null, parseHTML: element => element.getAttribute("data-page-id") || element.getAttribute("data-id") || element.id || null },
      forcedBreak: { default: false, parseHTML: element => element.hasAttribute("data-forced-break") },
      header: { default: "", parseHTML: element => element.getAttribute("data-header") || "" },
      footer: { default: "", parseHTML: element => element.getAttribute("data-footer") || "" },
      pageNumber: { default: 1, parseHTML: element => clamp(element.getAttribute("data-page-number"), 1, 1_000_000, 1) },
      totalPages: { default: 1, parseHTML: element => clamp(element.getAttribute("data-total-pages"), 1, 1_000_000, 1) }
    };
  },
  parseHTML() { return [{ tag: "section[data-note-page]" }]; },
  renderHTML({ HTMLAttributes }) {
    return ["section", mergeAttributes(HTMLAttributes, {
      class: "note-page", "data-note-page": "", "data-page-id": HTMLAttributes.id || "",
      "data-header": HTMLAttributes.header || "", "data-footer": HTMLAttributes.footer || "",
      ...(HTMLAttributes.forcedBreak ? { "data-forced-break": "" } : {}),
      "data-page-number": HTMLAttributes.pageNumber || 1, "data-total-pages": HTMLAttributes.totalPages || 1
    }), 0];
  }
});

const PageBreak = Node.create({
  name: "pageBreak",
  group: "block",
  atom: true,
  selectable: true,
  parseHTML() { return [{ tag: "div[data-page-break]" }]; },
  renderHTML() { return ["div", { class: "note-page-break", "data-page-break": "", contenteditable: "false" }, ["span", {}, "Page break"]]; }
});

const RawNote = Node.create({
  name: "rawNote",
  group: "block",
  content: "block+",
  defining: true,
  isolating: true,
  addAttributes() {
    return {
      id: { default: null, parseHTML: element => element.getAttribute("data-raw-note-id") || element.id || null },
      recordedAt: { default: null, parseHTML: element => element.getAttribute("data-recorded-at") || null },
      source: { default: "", parseHTML: element => element.getAttribute("data-source") || "" }
    };
  },
  parseHTML() { return [{ tag: "aside[data-raw-note]", contentElement: ".note-raw-content" }]; },
  renderHTML({ HTMLAttributes }) {
    const recordedAt = String(HTMLAttributes.recordedAt || "");
    const source = String(HTMLAttributes.source || "");
    return ["aside", mergeAttributes(HTMLAttributes, {
      class: "note-raw-block", "data-raw-note": "", "data-raw-note-id": HTMLAttributes.id || "", "data-recorded-at": recordedAt, "data-source": source
    }), ["div", { class: "note-raw-meta", contenteditable: "false" }, `Raw note · ${recordedAt}${source ? ` · ${source}` : ""}`], ["div", { class: "note-raw-content" }, 0]];
  }
});

const NoteImage = Image.extend({
  addAttributes() {
    const parent = (this.parent?.() || {}) as Record<string, any>;
    return {
      ...parent,
      src: {
        ...parent.src,
        default: null,
        parseHTML: element => canonicalImageSource(element.getAttribute("src"), element.getAttribute("data-note-asset")) || null,
        renderHTML: attributes => noteImageRenderAttributes(attributes.src)
      }
    };
  }
});

const Indent = Extension.create({
  name: "noteIndent",
  addGlobalAttributes() {
    return [{
      types: ["paragraph", "heading"],
      attributes: {
        indent: {
          default: 0,
          parseHTML: element => clamp(element.getAttribute("data-indent"), 0, 6, 0),
          renderHTML: attributes => attributes.indent ? { "data-indent": attributes.indent, style: `margin-left:${attributes.indent * 24}px` } : {}
        }
      }
    }];
  }
});

function extensions() {
  return [
    NoteDocument,
    NotePage,
    PageBreak,
    RawNote,
    StarterKit.configure({ document: false, link: { openOnClick: false, autolink: true, defaultProtocol: "https" } }),
    TextAlign.configure({ types: ["heading", "paragraph"] }),
    TextStyleKit.configure({ backgroundColor: false }),
    Highlight.configure({ multicolor: true }),
    NoteImage.configure({ allowBase64: true, inline: false, resize: { enabled: true, directions: ["top-left", "top-right", "bottom-left", "bottom-right"] } }),
    TableKit.configure({ table: { resizable: true, allowTableNodeSelection: true } }),
    Placeholder.configure({ placeholder: "Capture design reasoning, calculations, assumptions, and raw engineering notes…", includeChildren: true }),
    Indent
  ];
}

function legacyDocument(html: string): JSONContent {
  const safe = sanitizeNoteHtml(html);
  try {
    const wrapped = `<section data-note-page data-id="${uuid()}">${safe}</section>`;
    const result = generateJSON(wrapped, extensions());
    return normalizeNoteDocument(result);
  } catch {
    const text = safe.replace(/<[^>]*>/g, " ")
      .replace(/&nbsp;/gi, " ").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&amp;/gi, "&")
      .replace(/\s+/g, " ").trim();
    return { type: "doc", content: [page([paragraph(text)])] };
  }
}

function cleanIdentifier(value: unknown, fallback = uuid()) {
  const identifier = typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 160) : "";
  return identifier || fallback;
}

function normalizeColor(value: unknown) {
  return typeof value === "string" && SAFE_COLOR.test(value) ? value.toUpperCase() : "";
}

function sanitizeMarks(value: unknown): Array<{ type: string; attrs?: Record<string, any> }> | undefined {
  if (!Array.isArray(value)) return undefined;
  const marks: Array<{ type: string; attrs?: Record<string, any> }> = [];
  for (const mark of value) {
    if (!mark || typeof mark !== "object" || typeof mark.type !== "string") continue;
    if (["bold", "italic", "underline", "strike", "code"].includes(mark.type)) {
      if (!marks.some(item => item.type === mark.type)) marks.push({ type: mark.type });
      continue;
    }
    if (mark.type === "link") {
      const href = String(mark.attrs?.href || "").trim();
      if (!SAFE_LINK_PROTOCOL.test(href)) continue;
      const target = mark.attrs?.target === "_blank" ? "_blank" : null;
      marks.push({
        type: "link",
        attrs: {
          href,
          target,
          rel: target ? "noopener noreferrer nofollow" : null,
          class: mark.attrs?.class === "note-artifact-link" ? "note-artifact-link" : null
        }
      });
      continue;
    }
    if (mark.type === "highlight") {
      const color = normalizeColor(mark.attrs?.color);
      if (color) marks.push({ type: "highlight", attrs: { color } });
      continue;
    }
    if (mark.type === "textStyle") {
      const attrs: Record<string, string> = {};
      const color = normalizeColor(mark.attrs?.color);
      const fontFamily = String(mark.attrs?.fontFamily || "").replace(/^['"]|['"]$/g, "");
      const fontSize = String(mark.attrs?.fontSize || "");
      const lineHeight = String(mark.attrs?.lineHeight || "");
      if (color) attrs.color = color;
      if (SAFE_FONT_FAMILIES.has(fontFamily)) attrs.fontFamily = fontFamily;
      if (SAFE_FONT_SIZES.has(fontSize)) attrs.fontSize = fontSize;
      if (SAFE_LINE_HEIGHTS.has(lineHeight)) attrs.lineHeight = lineHeight;
      if (Object.keys(attrs).length) marks.push({ type: "textStyle", attrs });
    }
  }
  return marks.length ? marks : undefined;
}

function sanitizeInline(value: unknown): JSONContent[] {
  if (!Array.isArray(value)) return [];
  const content: JSONContent[] = [];
  for (const node of value) {
    if (!node || typeof node !== "object") continue;
    if (node.type === "text") {
      const text = String(node.text || "");
      const marks = sanitizeMarks(node.marks);
      if (text) content.push({ type: "text", text, ...(marks ? { marks } : {}) });
    } else if (node.type === "hardBreak") {
      content.push({ type: "hardBreak" });
    } else {
      const text = plainText(node);
      if (text) content.push({ type: "text", text });
    }
  }
  return content;
}

function blockAttrs(node: any) {
  const attrs: Record<string, unknown> = {};
  const alignment = String(node?.attrs?.textAlign || "");
  if (["left", "center", "right", "justify"].includes(alignment)) attrs.textAlign = alignment;
  const indent = clamp(node?.attrs?.indent, 0, 6, 0);
  if (indent) attrs.indent = indent;
  return Object.keys(attrs).length ? attrs : undefined;
}

function sanitizeTableCell(node: any, type: "tableCell" | "tableHeader") {
  const colspan = Math.round(clamp(node?.attrs?.colspan, 1, 100, 1));
  const rowspan = Math.round(clamp(node?.attrs?.rowspan, 1, 100, 1));
  const blocks = sanitizeBlocks(node?.content);
  return {
    type,
    attrs: {
      colspan,
      rowspan,
      colwidth: Array.isArray(node?.attrs?.colwidth) ? node.attrs.colwidth.map((width: unknown) => Math.round(clamp(width, 25, 2400, 100))) : null,
      align: ["left", "center", "right"].includes(String(node?.attrs?.align || "")) ? node.attrs.align : null
    },
    content: blocks.length ? blocks : [paragraph()]
  } satisfies JSONContent;
}

function sanitizeBlock(node: any): JSONContent | null {
  if (!node || typeof node !== "object") return null;
  if (node.type === "paragraph") {
    const content = sanitizeInline(node.content);
    return { type: "paragraph", ...(blockAttrs(node) ? { attrs: blockAttrs(node) } : {}), ...(content.length ? { content } : {}) };
  }
  if (node.type === "heading") {
    const content = sanitizeInline(node.content);
    return { type: "heading", attrs: { level: Math.round(clamp(node.attrs?.level, 1, 3, 2)), ...(blockAttrs(node) || {}) }, ...(content.length ? { content } : {}) };
  }
  if (node.type === "blockquote") {
    const content = sanitizeBlocks(node.content);
    return { type: "blockquote", content: content.length ? content : [paragraph()] };
  }
  if (node.type === "bulletList" || node.type === "orderedList") {
    const items = (Array.isArray(node.content) ? node.content : []).map((item: any) => sanitizeBlock({ ...item, type: "listItem" })).filter(Boolean) as JSONContent[];
    return {
      type: node.type,
      ...(node.type === "orderedList" ? { attrs: { start: Math.round(clamp(node.attrs?.start, 1, 1_000_000, 1)), type: null } } : {}),
      content: items.length ? items : [{ type: "listItem", content: [paragraph()] }]
    };
  }
  if (node.type === "listItem") {
    const content = sanitizeBlocks(node.content).filter(item => item.type !== "pageBreak" && item.type !== "rawNote");
    return { type: "listItem", content: content.length ? content : [paragraph()] };
  }
  if (node.type === "codeBlock") {
    const text = plainText(node);
    return { type: "codeBlock", attrs: { language: null }, ...(text ? { content: [{ type: "text", text }] } : {}) };
  }
  if (node.type === "horizontalRule" || node.type === "pageBreak") return { type: node.type };
  if (node.type === "image") {
    const src = canonicalImageSource(node.attrs?.src, node.attrs?.assetId);
    if (!src) return null;
    return {
      type: "image",
      attrs: {
        src,
        alt: String(node.attrs?.alt || "").slice(0, 500),
        title: String(node.attrs?.title || "").slice(0, 500),
        width: safeImageDimension(node.attrs?.width),
        height: safeImageDimension(node.attrs?.height)
      }
    };
  }
  if (node.type === "rawNote") {
    const content = sanitizeBlocks(node.content).filter(item => item.type !== "pageBreak" && item.type !== "rawNote");
    return {
      type: "rawNote",
      attrs: {
        id: cleanIdentifier(node.attrs?.id),
        recordedAt: String(node.attrs?.recordedAt || new Date().toISOString()).replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 120),
        source: String(node.attrs?.source || "").replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, 500)
      },
      content: content.length ? content : [paragraph()]
    };
  }
  if (node.type === "table") {
    const rows = (Array.isArray(node.content) ? node.content : []).filter((row: any) => row?.type === "tableRow").map((row: any) => ({
      type: "tableRow",
      content: (Array.isArray(row.content) ? row.content : []).filter((cell: any) => cell?.type === "tableCell" || cell?.type === "tableHeader").map((cell: any) => sanitizeTableCell(cell, cell.type))
    })).filter((row: any) => row.content.length);
    return rows.length ? { type: "table", content: rows } : null;
  }
  const text = plainText(node);
  return text ? paragraph(text) : null;
}

function sanitizeBlocks(value: unknown): JSONContent[] {
  if (!Array.isArray(value)) return [];
  return value.map(sanitizeBlock).filter(Boolean) as JSONContent[];
}

export function createRawNoteNode(source = "", text = "Record the unprocessed observation, assumption, or stakeholder statement here.", recordedAt = new Date().toISOString()): JSONContent {
  return sanitizeBlock({
    type: "rawNote",
    attrs: { id: uuid(), recordedAt, source },
    content: [paragraph(text)]
  }) || paragraph(text);
}

function normalizePageTemplate(value: unknown, fallback: JSONContent) {
  if (!value || typeof value !== "object" || (value as JSONContent).type !== "doc") return structuredClone(fallback);
  const content = sanitizeBlocks((value as JSONContent).content);
  return { type: "doc", content: content.length ? content : [paragraph()] } satisfies JSONContent;
}

export function normalizeNoteDocument(value: any): JSONContent {
  if (!value || value.type !== "doc") return defaultNoteDocument();
  let content: any[] = Array.isArray(value.content) ? structuredClone(value.content) : [];
  if (!content.every(item => item?.type === "page")) content = [page(content.filter(Boolean))];
  const pageIds = new Set<string>();
  content = content.map((item, index) => {
    const blocks = sanitizeBlocks(item.content);
    let id = cleanIdentifier(item.attrs?.id);
    while (pageIds.has(id)) id = uuid();
    pageIds.add(id);
    return {
      type: "page",
      attrs: {
        id, forcedBreak: item.attrs?.forcedBreak === true || item.attrs?.forcedBreak === "true", header: String(item.attrs?.header || "").slice(0, 500),
        footer: String(item.attrs?.footer || "").slice(0, 500), pageNumber: index + 1, totalPages: content.length
      },
      content: blocks.length ? blocks : [paragraph()]
    };
  });
  return { type: "doc", content: content.length ? content : [page()] };
}

export function normalizeEngineeringNotepad(value: any): EngineeringNotepadData {
  const pageSetup = defaultNotePageSetup();
  const candidate = value && typeof value === "object" ? value : {};
  const sourceSetup = candidate.pageSetup || {};
  const margins = sourceSetup.marginsMm || {};
  pageSetup.format = sourceSetup.format === "Letter" ? "Letter" : "A4";
  pageSetup.orientation = sourceSetup.orientation === "landscape" ? "landscape" : "portrait";
  pageSetup.marginsMm = {
    top: clamp(margins.top, 5, 50, 20), right: clamp(margins.right, 5, 50, 20),
    bottom: clamp(margins.bottom, 5, 50, 20), left: clamp(margins.left, 5, 50, 20)
  };
  pageSetup.header = normalizePageTemplate(sourceSetup.header, DEFAULT_HEADER);
  pageSetup.footer = normalizePageTemplate(sourceSetup.footer, DEFAULT_FOOTER);
  pageSetup.showPageNumbers = sourceSetup.showPageNumbers !== false;
  pageSetup.zoom = clamp(sourceSetup.zoom, .5, 1.5, 1);
  const document = candidate.document ? normalizeNoteDocument(candidate.document) : legacyDocument(candidate.html || "");
  return {
    schemaVersion: 1,
    document,
    pageSetup,
    recentColors: {
      text: [...new Set<string>((Array.isArray(candidate.recentColors?.text) ? candidate.recentColors.text : []).map(normalizeColor).filter(Boolean))].slice(0, 8),
      highlight: [...new Set<string>((Array.isArray(candidate.recentColors?.highlight) ? candidate.recentColors.highlight : []).map(normalizeColor).filter(Boolean))].slice(0, 8)
    },
    brainstormType: candidate.brainstormType === "hara" ? "hara" : "fmea",
    brainstormRows: Array.isArray(candidate.brainstormRows) ? candidate.brainstormRows : [],
    html: candidate.html ? sanitizeNoteHtml(String(candidate.html)) : ""
  };
}

function pageDimensions(setup: NotePageSetup) {
  const base = setup.format === "Letter" ? { width: 215.9, height: 279.4 } : { width: 210, height: 297 };
  return setup.orientation === "landscape" ? { width: base.height, height: base.width } : base;
}

function estimatedBlockHeight(block: JSONContent, bodyWidthPx: number): number {
  const text = plainText(block);
  const charsPerLine = Math.max(28, Math.floor(bodyWidthPx / 7.2));
  const lines = Math.max(1, Math.ceil(text.length / charsPerLine));
  if (block.type === "heading") return 28 + lines * 25;
  if (block.type === "image") return 360;
  if (block.type === "horizontalRule" || block.type === "pageBreak") return 34;
  if (block.type === "codeBlock") return 34 + lines * 19;
  if (block.type === "table") return 50 + (block.content?.length || 1) * 42;
  if (block.type === "bulletList" || block.type === "orderedList") return 18 + (block.content?.length || 1) * 30 + lines * 8;
  if (block.type === "rawNote") return 64 + lines * 21;
  return 18 + lines * 22;
}

function inlineLength(node: JSONContent): number {
  if (node.type === "text") return String(node.text || "").length;
  if (node.type === "hardBreak") return 1;
  return (node.content || []).reduce((total, item) => total + inlineLength(item), 0);
}

function inlineString(content: JSONContent[] = []): string {
  return content.map(node => node.type === "hardBreak" ? "\n" : node.type === "text" ? String(node.text || "") : inlineString(node.content)).join("");
}

function splitInlineContent(content: JSONContent[] = [], position: number): [JSONContent[], JSONContent[]] {
  const before: JSONContent[] = [];
  const after: JSONContent[] = [];
  let remaining = position;
  for (const node of content) {
    const length = inlineLength(node);
    if (remaining <= 0) {
      after.push(structuredClone(node));
    } else if (remaining >= length) {
      before.push(structuredClone(node));
      remaining -= length;
    } else if (node.type === "text") {
      const text = String(node.text || "");
      const left = text.slice(0, remaining);
      const right = text.slice(remaining);
      if (left) before.push({ ...structuredClone(node), text: left });
      if (right) after.push({ ...structuredClone(node), text: right });
      remaining = 0;
    } else {
      after.push(structuredClone(node));
      remaining = 0;
    }
  }
  return [before, after];
}

function splitParagraph(block: JSONContent, characterCapacity: number): [JSONContent, JSONContent] | null {
  if (block.type !== "paragraph") return null;
  const text = inlineString(block.content);
  if (text.length <= characterCapacity || characterCapacity < 1) return null;
  const minimum = Math.max(1, Math.floor(characterCapacity * .55));
  let splitAt = -1;
  for (let index = Math.min(characterCapacity, text.length - 1); index >= minimum; index--) {
    if (/\s/.test(text[index - 1] || "")) { splitAt = index; break; }
  }
  if (splitAt < 1) splitAt = Math.min(characterCapacity, text.length - 1);
  const [before, after] = splitInlineContent(block.content, splitAt);
  if (!before.length || !after.length) return null;
  return [{ ...structuredClone(block), content: before }, { ...structuredClone(block), content: after }];
}

function splitTable(block: JSONContent, rowCapacity: number): [JSONContent, JSONContent] | null {
  const rows = block.type === "table" && Array.isArray(block.content) ? block.content : [];
  if (rows.length < 2 || rowCapacity < 1 || rows.length <= rowCapacity) return null;
  const hasHeader = rows[0]?.content?.some(cell => cell.type === "tableHeader") === true;
  if (hasHeader && rowCapacity < 2) return null;
  const count = Math.min(rowCapacity, rows.length - 1);
  const headRows = rows.slice(0, count).map(item => structuredClone(item));
  const tailRows = rows.slice(count).map(item => structuredClone(item));
  if (hasHeader && tailRows.length && count > 0) tailRows.unshift(structuredClone(rows[0]));
  return [{ ...structuredClone(block), content: headRows }, { ...structuredClone(block), content: tailRows }];
}

/**
 * Deterministic first-pass pagination. DOM layout still owns exact printing,
 * while this keeps normal documents distributed into editable paper nodes.
 */
export function paginateNoteDocument(document: JSONContent, setup: NotePageSetup): JSONContent {
  const normalized = normalizeNoteDocument(document);
  const dimensions = pageDimensions(setup);
  const bodyHeightPx = Math.max(220, (dimensions.height - setup.marginsMm.top - setup.marginsMm.bottom) * 96 / 25.4 - 44);
  const bodyWidthPx = Math.max(220, (dimensions.width - setup.marginsMm.left - setup.marginsMm.right) * 96 / 25.4);
  const previousPages = normalized.content || [];
  const pages: JSONContent[] = [];
  let blocks: JSONContent[] = [];
  let used = 0;
  let currentForcedBreak = false;
  const finishPage = (allowBlank = false) => {
    if (!blocks.length && !allowBlank) return;
    const previous = previousPages[pages.length];
    pages.push(page(blocks.length ? blocks : [paragraph()], previous?.attrs?.id || uuid(), currentForcedBreak));
    blocks = [];
    used = 0;
    currentForcedBreak = false;
  };
  const addBlock = (sourceBlock: JSONContent) => {
    let block: JSONContent | null = structuredClone(sourceBlock);
    while (block) {
      const available = bodyHeightPx - used;
      const height = estimatedBlockHeight(block, bodyWidthPx);
      if (height <= available || (!blocks.length && !["paragraph", "table"].includes(String(block.type)))) {
        blocks.push(block);
        used += height;
        return;
      }

      if (block.type === "paragraph") {
        const linesAvailable = Math.floor((available - 18) / 22);
        const charsPerLine = Math.max(28, Math.floor(bodyWidthPx / 7.2));
        const split: [JSONContent, JSONContent] | null = linesAvailable > 0 ? splitParagraph(block, linesAvailable * charsPerLine) : null;
        if (split) {
          blocks.push(split[0]);
          used += estimatedBlockHeight(split[0], bodyWidthPx);
          finishPage();
          block = split[1];
          continue;
        }
      }

      if (block.type === "table") {
        const rowsAvailable = Math.floor((available - 50) / 42);
        const split: [JSONContent, JSONContent] | null = splitTable(block, rowsAvailable);
        if (split) {
          blocks.push(split[0]);
          used += estimatedBlockHeight(split[0], bodyWidthPx);
          finishPage();
          block = split[1];
          continue;
        }
      }

      if (blocks.length) {
        finishPage();
        continue;
      }

      // Images and raw notes remain intact even when a single block is taller than the body.
      blocks.push(block);
      used += height;
      return;
    }
  };
  for (let pageIndex = 0; pageIndex < previousPages.length; pageIndex++) {
    const source = previousPages[pageIndex];
    if (pageIndex > 0 && source.attrs?.forcedBreak) {
      finishPage(true);
      currentForcedBreak = true;
    }
    for (const block of source.content || []) {
      if (block.type === "pageBreak") {
        finishPage(true);
        currentForcedBreak = true;
        continue;
      }
      addBlock(block);
    }
  }
  if (blocks.length || !pages.length || currentForcedBreak) finishPage(true);
  const total = pages.length;
  pages.forEach((item, index) => { item.attrs = { ...item.attrs, pageNumber: index + 1, totalPages: total }; });
  return { type: "doc", content: pages };
}

function templateText(content: JSONContent, pageNumber: number, pages: number, project: string, documentTitle: string, includePageTokens = true) {
  const template = includePageTokens
    ? plainText(content).replaceAll("{page}", String(pageNumber)).replaceAll("{pages}", String(pages))
    : plainText(content).replace(/\{pages?\}/g, "").replace(/\bPage\s+of\b/gi, "").replace(/\s{2,}/g, " ").trim();
  return template
    .replaceAll("{project}", project)
    .replaceAll("{document}", documentTitle);
}

function decoratePages(document: JSONContent, setup: NotePageSetup, project: string, documentTitle: string) {
  const next = normalizeNoteDocument(document);
  const total = next.content?.length || 1;
  next.content?.forEach((item, index) => {
    const pageNumber = index + 1;
    item.attrs = {
      ...item.attrs,
      pageNumber,
      totalPages: total,
      header: templateText(setup.header, pageNumber, total, project, documentTitle),
      footer: templateText(setup.footer, pageNumber, total, project, documentTitle, setup.showPageNumbers)
    };
  });
  return next;
}

/** Return a position immediately after the page-level block containing the caret. */
export function notePageBreakInsertionPosition(position: ResolvedPos, fallback: number) {
  for (let depth = position.depth; depth >= 0; depth--) {
    if (position.node(depth).type.name !== "page") continue;
    return position.depth > depth ? position.after(depth + 1) : fallback;
  }
  return fallback;
}

export class EngineeringNotesEditor {
  readonly editor: Editor;
  private setup: NotePageSetup;
  private project = "";
  private documentTitle = "Engineering notes";
  private onChange?: (snapshot: NotesEditorSnapshot) => void;
  private resolveAsset?: NoteAssetResolver;
  private paginationTimer?: ReturnType<typeof setTimeout>;
  private applying = false;
  private destroyed = false;
  private assetRefreshScheduled = false;
  private assetRefreshVersion = 0;
  private resolvedAssetUrls = new Map<string, string>();
  private pendingAssetUrls = new Map<string, Promise<string>>();

  constructor(options: EngineeringNotesEditorOptions) {
    this.setup = structuredClone(options.data.pageSetup);
    this.project = options.project || "";
    this.documentTitle = options.documentTitle || "Engineering notes";
    this.onChange = options.onChange;
    this.resolveAsset = options.resolveAsset;
    this.editor = new Editor({
      element: options.element,
      extensions: extensions(),
      content: decoratePages(options.data.document, this.setup, this.project, this.documentTitle),
      editorProps: {
        attributes: { class: "notes-prosemirror", spellcheck: "true", "aria-label": "Engineering notes document" },
        transformPastedHTML: html => sanitizeNoteHtml(html),
        handleDOMEvents: {
          compositionend: () => {
            clearTimeout(this.paginationTimer);
            this.paginationTimer = setTimeout(() => this.repaginate(), 0);
            return false;
          }
        }
      },
      onUpdate: () => {
        this.scheduleAssetRefresh();
        if (this.applying) return;
        this.emitChange();
        clearTimeout(this.paginationTimer);
        this.paginationTimer = setTimeout(() => this.repaginate(), 450);
      },
      onBlur: () => this.repaginate()
    });
    this.applyPageSetup(this.setup, false);
    queueMicrotask(() => { if (!this.destroyed) { this.emitChange(); this.scheduleAssetRefresh(); } });
  }

  destroy() {
    this.destroyed = true;
    clearTimeout(this.paginationTimer);
    this.revokeResolvedAssets();
    this.editor.destroy();
  }

  load(data: EngineeringNotepadData, project = this.project, documentTitle = this.documentTitle) {
    clearTimeout(this.paginationTimer);
    this.paginationTimer = undefined;
    this.revokeResolvedAssets();
    this.project = project; this.documentTitle = documentTitle; this.setup = structuredClone(data.pageSetup);
    this.applying = true;
    this.editor.commands.setContent(decoratePages(data.document, this.setup, project, documentTitle), { emitUpdate: false });
    this.applying = false;
    this.applyPageSetup(this.setup, false);
    this.emitChange();
    this.scheduleAssetRefresh();
  }

  snapshot(): NotesEditorSnapshot {
    const document = normalizeNoteDocument(this.editor.getJSON());
    const text = this.editor.getText({ blockSeparator: " " }).trim();
    return { document, html: this.editor.getHTML(), pageCount: document.content?.length || 1, wordCount: text ? text.split(/\s+/).length : 0 };
  }

  getPageSetup() { return structuredClone(this.setup); }

  setContext(project: string, documentTitle: string) {
    if (this.project === project && this.documentTitle === documentTitle) return;
    this.project = project;
    this.documentTitle = documentTitle;
    this.refreshMetadata();
  }

  applyPageSetup(setup: NotePageSetup, repaginate = true) {
    this.setup = normalizeEngineeringNotepad({ pageSetup: setup }).pageSetup;
    const dimensions = pageDimensions(this.setup);
    const mount = this.editor.options.element as HTMLElement;
    mount.dataset.notePrintPage = `${this.setup.format.toLowerCase()}-${this.setup.orientation}`;
    mount.style.setProperty("--note-page-width", `${dimensions.width}mm`);
    mount.style.setProperty("--note-page-height", `${dimensions.height}mm`);
    mount.style.setProperty("--note-margin-top", `${this.setup.marginsMm.top}mm`);
    mount.style.setProperty("--note-margin-right", `${this.setup.marginsMm.right}mm`);
    mount.style.setProperty("--note-margin-bottom", `${this.setup.marginsMm.bottom}mm`);
    mount.style.setProperty("--note-margin-left", `${this.setup.marginsMm.left}mm`);
    mount.style.setProperty("--note-zoom", String(this.setup.zoom));
    if (repaginate) this.repaginate(); else this.refreshMetadata();
  }

  repaginate() {
    if (this.applying || this.editor.isDestroyed || this.editor.view.composing) return;
    const current = normalizeNoteDocument(this.editor.getJSON());
    const next = decoratePages(paginateNoteDocument(current, this.setup), this.setup, this.project, this.documentTitle);
    if (JSON.stringify(current) === JSON.stringify(next)) { this.emitChange(); this.scheduleAssetRefresh(); return; }
    this.applying = true;
    this.replaceDocument(next);
    this.applying = false;
    this.emitChange();
    this.scheduleAssetRefresh();
  }

  refreshMetadata() {
    const current = normalizeNoteDocument(this.editor.getJSON());
    const next = decoratePages(current, this.setup, this.project, this.documentTitle);
    if (JSON.stringify(current) === JSON.stringify(next)) { this.emitChange(); this.scheduleAssetRefresh(); return; }
    this.applying = true;
    this.replaceDocument(next);
    this.applying = false;
    this.emitChange();
    this.scheduleAssetRefresh();
  }

  syncExternalDom() {
    const mount = this.editor.options.element as HTMLElement;
    if (this.editor.view.dom.isConnected && mount.contains(this.editor.view.dom)) { this.repaginate(); return; }
    const html = mount.innerHTML;
    if (html && html !== this.editor.getHTML()) {
      try { this.editor.commands.setContent(`<section data-note-page data-id="${uuid()}">${sanitizeNoteHtml(html)}</section>`, { emitUpdate: false }); }
      catch { /* Keep the last valid editor state. */ }
    }
    this.repaginate();
  }

  command(name: string, value?: any) {
    const chain: any = this.editor.chain().focus();
    const blockType = this.editor.state.selection.$from.parent.type.name;
    const currentIndent = Number(this.editor.getAttributes(blockType).indent || 0);
    const commands: Record<string, () => any> = {
      undo: () => chain.undo(), redo: () => chain.redo(), bold: () => chain.toggleBold(), italic: () => chain.toggleItalic(),
      underline: () => chain.toggleUnderline(), strike: () => chain.toggleStrike(), paragraph: () => chain.setParagraph(),
      bulletList: () => chain.toggleBulletList(), orderedList: () => chain.toggleOrderedList(), blockquote: () => chain.toggleBlockquote(),
      codeBlock: () => chain.toggleCodeBlock(), horizontalRule: () => chain.setHorizontalRule(), clear: () => chain.unsetAllMarks().clearNodes(),
      align: () => chain.setTextAlign(value), font: () => chain.setFontFamily(value), fontSize: () => chain.setFontSize(`${value}pt`),
      lineHeight: () => chain.setLineHeight(String(value)), color: () => value ? chain.setColor(value) : chain.unsetColor(),
      highlight: () => value ? chain.setHighlight({ color: value }) : chain.unsetHighlight(),
      heading: () => chain.toggleHeading({ level: Number(value) }),
      indent: () => ["paragraph", "heading"].includes(blockType) ? chain.updateAttributes(blockType, { indent: clamp(currentIndent + Number(value || 0), 0, 6, 0) }) : chain,
      insertTable: () => chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }),
      addRow: () => chain.addRowAfter(), addColumn: () => chain.addColumnAfter(), deleteRow: () => chain.deleteRow(), deleteColumn: () => chain.deleteColumn(), deleteTable: () => chain.deleteTable()
    };
    const result = commands[name]?.();
    result?.run?.();
    this.emitChange();
  }

  insertLink(href: string) {
    if (!/^(https?:|mailto:|#)/i.test(href)) throw new Error("Use an HTTPS, mailto, or in-app link.");
    this.editor.chain().focus().extendMarkRange("link").setLink({ href }).run(); this.emitChange();
  }

  insertArtifact(label: string, view: string) {
    this.editor.chain().focus().insertContent({ type: "text", text: label, marks: [{ type: "link", attrs: { href: `#${view}`, target: null, rel: null, class: "note-artifact-link" } }] }).run();
  }

  insertImage(assetId: string, alt: string) {
    const id = noteAssetId(assetId);
    if (!id) throw new Error("Store the image as a note asset before inserting it.");
    const { $from, to } = this.editor.state.selection;
    const insertAt = notePageBreakInsertionPosition($from, to);
    const inserted = this.editor.chain().focus().insertContentAt(insertAt, { type: "image", attrs: { src: `asset:${id}`, alt } }).run();
    if (!inserted) throw new Error("Place the cursor in the document before inserting a figure.");
  }

  /** Retry resolving visible asset IDs, for example after local storage reconnects. */
  refreshAssets() { this.scheduleAssetRefresh(); }

  insertRawNote(source = "") {
    this.editor.chain().focus().insertContent(createRawNoteNode(source)).run();
  }

  convertRawNote() {
    const converted = (this.editor.chain() as any).focus().lift("rawNote").run();
    if (!converted) throw new Error("Place the cursor inside a raw note before converting it.");
    this.emitChange();
  }

  insertPageBreak() {
    const { $from, to } = this.editor.state.selection;
    const insertAt = notePageBreakInsertionPosition($from, to);
    this.editor.chain().focus().insertContentAt(insertAt, { type: "pageBreak" }).run();
    this.repaginate();
  }

  private replaceDocument(next: JSONContent) {
    const selection = this.editor.state.selection.from;
    this.editor.commands.command(({ tr, state, dispatch }) => {
      if (!dispatch) return true;
      const document = state.schema.nodeFromJSON(next);
      tr.replaceWith(0, state.doc.content.size, document.content);
      tr.setSelection(Selection.near(tr.doc.resolve(Math.min(selection, tr.doc.content.size))));
      tr.setMeta("preventUpdate", true);
      tr.setMeta("addToHistory", false);
      return true;
    });
  }

  private scheduleAssetRefresh() {
    if (!this.resolveAsset || this.destroyed || this.assetRefreshScheduled) return;
    this.assetRefreshScheduled = true;
    queueMicrotask(() => {
      this.assetRefreshScheduled = false;
      void this.refreshRenderedAssets();
    });
  }

  private resolveAssetUrl(id: string) {
    const existing = this.resolvedAssetUrls.get(id);
    if (existing) return Promise.resolve(existing);
    const pending = this.pendingAssetUrls.get(id);
    if (pending) return pending;
    const promise = Promise.resolve(this.resolveAsset?.(id))
      .then(safeResolvedAssetUrl)
      .catch(() => "")
      .finally(() => { if (this.pendingAssetUrls.get(id) === promise) this.pendingAssetUrls.delete(id); });
    this.pendingAssetUrls.set(id, promise);
    return promise;
  }

  private async refreshRenderedAssets() {
    if (!this.resolveAsset || this.destroyed || this.editor.isDestroyed) return;
    const version = this.assetRefreshVersion;
    const mount = this.editor.options.element as HTMLElement;
    const ids = [...new Set(Array.from(mount.querySelectorAll<HTMLImageElement>("img[data-note-asset]"))
      .map(image => noteAssetId(image.dataset.noteAsset)).filter(Boolean))];
    const resolved = await Promise.all(ids.map(async id => [id, await this.resolveAssetUrl(id)] as const));
    if (this.destroyed || version !== this.assetRefreshVersion) {
      for (const [, url] of resolved) if (url && ![...this.resolvedAssetUrls.values()].includes(url)) this.revokeObjectUrl(url);
      return;
    }
    for (const [id, url] of resolved) {
      if (!url) continue;
      const previous = this.resolvedAssetUrls.get(id);
      if (previous && previous !== url) this.revokeObjectUrl(previous);
      this.resolvedAssetUrls.set(id, url);
      for (const image of Array.from(mount.querySelectorAll<HTMLImageElement>("img[data-note-asset]"))) {
        if (noteAssetId(image.dataset.noteAsset) !== id) continue;
        image.src = url;
        image.dataset.noteAssetState = "resolved";
      }
    }
    const visible = new Set(ids);
    for (const [id, url] of [...this.resolvedAssetUrls]) {
      if (visible.has(id)) continue;
      this.revokeObjectUrl(url);
      this.resolvedAssetUrls.delete(id);
    }
  }

  private revokeResolvedAssets() {
    this.assetRefreshVersion += 1;
    this.assetRefreshScheduled = false;
    for (const url of new Set(this.resolvedAssetUrls.values())) this.revokeObjectUrl(url);
    this.resolvedAssetUrls.clear();
    this.pendingAssetUrls.clear();
  }

  private revokeObjectUrl(url: string) {
    if (/^blob:/i.test(url) && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") URL.revokeObjectURL(url);
  }

  private emitChange() { this.onChange?.(this.snapshot()); }
}
