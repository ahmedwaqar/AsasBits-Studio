import { describe, expect, test } from "bun:test";
import type { JSONContent } from "@tiptap/core";
import { Schema } from "@tiptap/pm/model";
import { EditorState } from "@tiptap/pm/state";
import {
  NOTE_HIGHLIGHT_COLORS,
  NOTE_ASSET_PLACEHOLDER_SRC,
  NOTE_TEXT_COLORS,
  createRawNoteNode,
  defaultNoteDocument,
  defaultNotePageSetup,
  normalizeEngineeringNotepad,
  normalizeNoteDocument,
  noteImageRenderAttributes,
  notePageBreakInsertionPosition,
  paginateNoteDocument,
  sanitizeNoteHtml
} from "../app/engineering-notes";

function textOf(node: JSONContent | undefined): string {
  if (!node) return "";
  if (node.type === "text") return String(node.text || "");
  return (node.content || []).map(textOf).join("");
}

function noteDocument(blocks: JSONContent[], id = "page-one"): JSONContent {
  return { type: "doc", content: [{ type: "page", attrs: { id }, content: blocks }] };
}

function paragraph(text: string, marks?: Array<{ type: string; attrs?: Record<string, any> }>): JSONContent {
  return { type: "paragraph", content: [{ type: "text", text, ...(marks ? { marks } : {}) }] };
}

describe("engineering notes document model", () => {
  test("creates independent A4 defaults and the complete immutable palettes", () => {
    const firstSetup = defaultNotePageSetup();
    const secondSetup = defaultNotePageSetup();
    firstSetup.marginsMm.top = 35;
    expect(secondSetup).toMatchObject({
      format: "A4",
      orientation: "portrait",
      marginsMm: { top: 20, right: 20, bottom: 20, left: 20 },
      showPageNumbers: true,
      zoom: 1
    });
    expect(textOf(secondSetup.footer)).toBe("Page {page} of {pages}");
    expect(defaultNoteDocument().content).toHaveLength(1);
    expect(NOTE_TEXT_COLORS).toEqual(["#172033", "#475569", "#B42318", "#B54708", "#027A48", "#175CD3", "#6941C6", "#C11574"]);
    expect(NOTE_HIGHLIGHT_COLORS).toEqual(["", "#FEF3C7", "#FEE4E2", "#D1FADF", "#D1E9FF", "#E9D7FE", "#FCE7F6", "#E2E8F0"]);
    expect(Object.isFrozen(NOTE_TEXT_COLORS)).toBe(true);
  });

  test("migrates legacy HTML without retaining executable content", () => {
    const migrated = normalizeEngineeringNotepad({
      html: '<p onclick="steal()"><strong>Recorded force</strong> <a href="javascript:steal()">source</a></p><script>bad()</script>',
      brainstormType: "hara",
      brainstormRows: [{ hazard: "Unexpected motion" }]
    });
    expect(migrated.schemaVersion).toBe(1);
    expect(textOf(migrated.document)).toContain("Recorded force source");
    expect(textOf(migrated.document)).not.toContain("bad()");
    expect(migrated.html).not.toContain("javascript:");
    expect(migrated.html).not.toContain("onclick");
    expect(migrated.html).not.toContain("script");
    expect(migrated.brainstormType).toBe("hara");
    expect(migrated.brainstormRows).toEqual([{ hazard: "Unexpected motion" }]);
  });

  test("normalizes page setup bounds, templates, and recent colors", () => {
    const colors = ["#abcdef", "#ABCDEF", "invalid", "#111111", "#222222", "#333333", "#444444", "#555555", "#666666", "#777777", "#888888", "#999999"];
    const normalized = normalizeEngineeringNotepad({
      pageSetup: {
        format: "Letter",
        orientation: "landscape",
        marginsMm: { top: -2, right: 90, bottom: "bad", left: 12.5 },
        zoom: 9,
        showPageNumbers: false,
        header: { type: "doc", content: [paragraph("{project}", [{ type: "link", attrs: { href: "javascript:bad()" } }])] },
        footer: { type: "script", content: [paragraph("bad")] }
      },
      recentColors: { text: colors, highlight: "not-an-array" }
    });
    expect(normalized.pageSetup).toMatchObject({
      format: "Letter",
      orientation: "landscape",
      marginsMm: { top: 5, right: 50, bottom: 20, left: 12.5 },
      zoom: 1.5,
      showPageNumbers: false
    });
    expect(normalized.pageSetup.header.content?.[0].content?.[0].marks).toBeUndefined();
    expect(textOf(normalized.pageSetup.footer)).toBe("Page {page} of {pages}");
    expect(normalized.recentColors.text).toEqual(["#ABCDEF", "#111111", "#222222", "#333333", "#444444", "#555555", "#666666", "#777777"]);
    expect(normalized.recentColors.highlight).toEqual([]);
  });

  test("sanitizes JSON nodes, marks, image protocols, and duplicate page IDs", () => {
    const document = normalizeNoteDocument({
      type: "doc",
      content: [
        {
          type: "page",
          attrs: { id: "same" },
          content: [
            paragraph("Unsafe", [{ type: "link", attrs: { href: "javascript:bad()" } }, { type: "bold" }]),
            paragraph("Safe", [
              { type: "link", attrs: { href: "https://example.com", target: "_blank" } },
              { type: "textStyle", attrs: { color: "#abcdef", fontFamily: "Georgia", fontSize: "24pt", lineHeight: "1.5", position: "fixed" } },
              { type: "highlight", attrs: { color: "#fef3c7" } }
            ]),
            { type: "image", attrs: { src: "javascript:bad()" } },
            { type: "customExecutableNode", content: [{ type: "text", text: "Portable fallback" }] }
          ]
        },
        { type: "page", attrs: { id: "same" }, content: [paragraph("Second page")] }
      ]
    });
    const pages = document.content || [];
    expect(pages[0].attrs?.id).toBe("same");
    expect(pages[1].attrs?.id).not.toBe("same");
    expect(pages[0].content?.some(item => item.type === "image")).toBe(false);
    expect(textOf(pages[0])).toContain("Portable fallback");
    const unsafeMarks = pages[0].content?.[0].content?.[0].marks || [];
    expect(unsafeMarks.map(mark => mark.type)).toEqual(["bold"]);
    const safeMarks = pages[0].content?.[1].content?.[0].marks || [];
    expect(safeMarks.find(mark => mark.type === "link")?.attrs).toMatchObject({ href: "https://example.com", target: "_blank", rel: "noopener noreferrer nofollow" });
    expect(safeMarks.find(mark => mark.type === "textStyle")?.attrs).toEqual({ color: "#ABCDEF", fontFamily: "Georgia", fontSize: "24pt", lineHeight: "1.5" });
    expect(safeMarks.find(mark => mark.type === "highlight")?.attrs?.color).toBe("#FEF3C7");
  });

  test("creates timestamped raw notes with stable IDs and ordinary block content", () => {
    const raw = createRawNoteNode("test rig\u0000 A", "Unfiltered observation", "2026-08-09T12:34:56.000Z");
    const first = normalizeNoteDocument(noteDocument([raw]));
    const second = normalizeNoteDocument(first);
    const firstRaw = first.content?.[0].content?.[0];
    const secondRaw = second.content?.[0].content?.[0];
    expect(firstRaw?.type).toBe("rawNote");
    expect(firstRaw?.attrs).toMatchObject({ recordedAt: "2026-08-09T12:34:56.000Z", source: "test rig  A" });
    expect(firstRaw?.attrs?.id).toBeTruthy();
    expect(secondRaw?.attrs?.id).toBe(firstRaw?.attrs?.id);
    expect(textOf(firstRaw)).toBe("Unfiltered observation");
  });

  test("keeps asset IDs canonical while rendering only a safe DOM placeholder", () => {
    const rendered = noteImageRenderAttributes("asset:figure-a17");
    expect(rendered).toEqual({ src: NOTE_ASSET_PLACEHOLDER_SRC, "data-note-asset": "figure-a17" });
    expect(noteImageRenderAttributes("blob:https://example.test/transient").src).toBe("");

    const legacyData = "data:image/png;base64,iVBORw0KGgo=";
    const normalized = normalizeNoteDocument(noteDocument([
      { type: "image", attrs: { src: "asset:figure-a17", alt: "Guard layout", width: 720, height: 405 } },
      { type: "image", attrs: { src: "blob:https://example.test/transient", alt: "Must not persist" } },
      { type: "image", attrs: { src: legacyData, alt: "Legacy migration" } }
    ]));
    const images = normalized.content?.[0].content?.filter(item => item.type === "image") || [];
    expect(images).toHaveLength(2);
    expect(images[0].attrs).toMatchObject({ src: "asset:figure-a17", alt: "Guard layout", width: 720, height: 405 });
    expect(images[0].attrs?.src).not.toStartWith("blob:");
    expect(images[0].attrs?.src).not.toStartWith("data:");
    expect(images[1].attrs?.src).toBe(legacyData);
  });

  test("preserves explicit and trailing page breaks across repeated reflow", () => {
    const setup = defaultNotePageSetup();
    const withBreak = noteDocument([paragraph("Before"), { type: "pageBreak" }, paragraph("After")]);
    const first = paginateNoteDocument(withBreak, setup);
    const second = paginateNoteDocument(first, setup);
    expect(first.content).toHaveLength(2);
    expect(first.content?.map(item => item.attrs?.forcedBreak)).toEqual([false, true]);
    expect(second.content?.map(item => item.attrs?.forcedBreak)).toEqual([false, true]);
    expect(textOf(second.content?.[0])).toBe("Before");
    expect(textOf(second.content?.[1])).toBe("After");

    const trailing = paginateNoteDocument(noteDocument([paragraph("Last written page"), { type: "pageBreak" }]), setup);
    expect(trailing.content).toHaveLength(2);
    expect(trailing.content?.[1].attrs?.forcedBreak).toBe(true);
    expect(trailing.content?.[1].content?.[0].type).toBe("paragraph");
  });

  test("places a requested page break after the enclosing page-level block", () => {
    const schema = new Schema({
      nodes: {
        doc: { content: "page+" },
        page: { content: "block+" },
        paragraph: { content: "text*", group: "block" },
        rawNote: { content: "block+", group: "block" },
        pageBreak: { group: "block", atom: true },
        text: { group: "inline" }
      }
    });
    const document = schema.nodeFromJSON({
      type: "doc",
      content: [{ type: "page", content: [{ type: "rawNote", content: [{ type: "paragraph", content: [{ type: "text", text: "nested caret" }] }] }] }]
    });
    let textPosition = 0;
    document.descendants((node, position) => { if (node.isText) textPosition = position + 2; });
    const resolved = document.resolve(textPosition);
    const insertAt = notePageBreakInsertionPosition(resolved, textPosition);
    const transaction = EditorState.create({ schema, doc: document }).tr.insert(insertAt, schema.node("pageBreak"));
    expect(transaction.doc.toJSON().content[0].content.map((node: JSONContent) => node.type)).toEqual(["rawNote", "pageBreak"]);
  });

  test("pulls short automatic pages together and splits long marked paragraphs losslessly", () => {
    const setup = defaultNotePageSetup();
    const underflow = paginateNoteDocument({
      type: "doc",
      content: [
        { type: "page", attrs: { id: "one", forcedBreak: false }, content: [paragraph("One")] },
        { type: "page", attrs: { id: "two", forcedBreak: false }, content: [paragraph("Two")] }
      ]
    }, setup);
    expect(underflow.content).toHaveLength(1);
    expect(textOf(underflow)).toBe("OneTwo");

    const sourceText = "alpha beta gamma delta ".repeat(1_000);
    const overflow = paginateNoteDocument(noteDocument([paragraph(sourceText, [{ type: "bold" }])]), setup);
    expect((overflow.content?.length || 0) > 2).toBe(true);
    expect(textOf(overflow)).toBe(sourceText);
    const paragraphs = (overflow.content || []).flatMap(item => item.content || []).filter(item => item.type === "paragraph");
    expect(paragraphs.every(item => item.content?.every(text => text.marks?.some(mark => mark.type === "bold")))).toBe(true);
    expect(overflow.content?.every((item, index) => item.attrs?.pageNumber === index + 1 && item.attrs?.totalPages === overflow.content?.length)).toBe(true);
  });

  test("splits tables only at rows and repeats their header", () => {
    const cell = (type: "tableHeader" | "tableCell", text: string): JSONContent => ({ type, attrs: { colspan: 1, rowspan: 1 }, content: [paragraph(text)] });
    const rows: JSONContent[] = [
      { type: "tableRow", content: [cell("tableHeader", "Item"), cell("tableHeader", "Evidence")] },
      ...Array.from({ length: 44 }, (_, index) => ({ type: "tableRow", content: [cell("tableCell", `row-${index + 1}`), cell("tableCell", "verified")] }))
    ];
    const result = paginateNoteDocument(noteDocument([{ type: "table", content: rows }]), defaultNotePageSetup());
    const tables = (result.content || []).flatMap(item => item.content || []).filter(item => item.type === "table");
    expect(tables.length).toBeGreaterThan(1);
    expect(tables.every(table => table.content?.[0].content?.every(cellNode => cellNode.type === "tableHeader"))).toBe(true);
    const bodyLabels = tables.flatMap(table => (table.content || []).slice(1)).map(row => textOf(row.content?.[0]));
    expect(bodyLabels).toEqual(Array.from({ length: 44 }, (_, index) => `row-${index + 1}`));
  });

  test("keeps raw-note blocks intact and uses margins when calculating overflow", () => {
    const raw = createRawNoteNode("operator", "observation ".repeat(4_000), "2026-08-09T12:34:56.000Z");
    const result = paginateNoteDocument(noteDocument([raw]), defaultNotePageSetup());
    const rawNotes = (result.content || []).flatMap(item => item.content || []).filter(item => item.type === "rawNote");
    expect(rawNotes).toHaveLength(1);
    expect(textOf(rawNotes[0])).toBe("observation ".repeat(4_000));

    const longText = "safety evidence ".repeat(1_200);
    const normal = paginateNoteDocument(noteDocument([paragraph(longText)]), defaultNotePageSetup());
    const constrainedSetup = defaultNotePageSetup();
    constrainedSetup.marginsMm = { top: 50, right: 50, bottom: 50, left: 50 };
    const constrained = paginateNoteDocument(noteDocument([paragraph(longText)]), constrainedSetup);
    expect((constrained.content?.length || 0) >= (normal.content?.length || 0)).toBe(true);
  });

  test("sanitizes pasted HTML even when no browser DOM is available", () => {
    const safe = sanitizeNoteHtml('<p style="position:fixed;color:#172033" onclick="bad()">Safe <a href="javascript:bad()">link</a></p><iframe>bad frame</iframe>');
    expect(safe).toContain("Safe link");
    expect(safe).not.toContain("javascript:");
    expect(safe).not.toContain("onclick");
    expect(safe).not.toContain("position");
    expect(safe).not.toContain("bad frame");
  });
});
