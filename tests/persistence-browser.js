import { spawn } from "bun";
import { join } from "path";
import { unlink } from "node:fs/promises";
import { buildApp } from "../scripts/build-app.ts";
import { resolveChromeDebugPort, resolveChromePath } from "../scripts/browser-environment.ts";
import { ProjectService } from "../services/project-service.ts";

const root = join(import.meta.dir, "..");
const chrome = resolveChromePath();
if (!chrome) throw new Error("Chrome or Chromium was not found. Install it or set CHROME_PATH to the executable.");

const debugPort = resolveChromeDebugPort();
const profile = `/tmp/asasbits-persistence-chrome-${Date.now()}`;
const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".md": "text/markdown" };
const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const failures = [];

async function retry(action, attempts = 80) {
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try { return await action(); }
    catch (error) { lastError = error; await sleep(100); }
  }
  throw lastError;
}

function testServerPort() {
  return 20_000 + crypto.getRandomValues(new Uint16Array(1))[0] % 40_000;
}

function startTestServer() {
  let lastError;
  for (let attempt = 0; attempt < 20; attempt++) {
    try {
      return Bun.serve({
        port: testServerPort(),
        async fetch(request) {
          const url = new URL(request.url);
          if (url.pathname === "/__persistence_test_reset") {
            return new Response(`<!doctype html><body data-ready="no"><script>
              localStorage.clear();
              sessionStorage.clear();
              const remove = name => new Promise((resolve, reject) => {
                const request = indexedDB.deleteDatabase(name);
                request.onsuccess = () => resolve();
                request.onerror = () => reject(request.error);
                request.onblocked = () => reject(new Error("Database deletion was blocked"));
              });
              Promise.all([
                remove("asasbits-project-repository"),
                remove("asasbits-directory-handles")
              ]).then(() => document.body.dataset.ready = "yes");
            </script></body>`, { headers: { "content-type": "text/html" } });
          }
          if (url.pathname === "/api/projects" && request.method === "GET") {
            return Response.json({ version: 3, workspaces: [], closedWorkspaces: [], archivedWorkspaces: [] });
          }
          if (url.pathname.startsWith("/api/projects/") && request.method === "PUT") {
            // This suite isolates browser durability and BroadcastChannel behavior.
            // Remote synchronization is deliberately unavailable, just as when offline.
            return Response.json({ error: "Offline in persistence browser test" }, { status: 503 });
          }
          const path = url.pathname === "/" ? "/index.html" : url.pathname;
          const file = Bun.file(join(root, path));
          if (!await file.exists()) return new Response("Not found", { status: 404 });
          return new Response(file, { headers: { "content-type": mime[path.slice(path.lastIndexOf("."))] || "application/octet-stream" } });
        }
      });
    } catch (error) {
      lastError = error;
      if (error?.code !== "EADDRINUSE") throw error;
    }
  }
  throw new Error(`Unable to reserve a persistence-test server port: ${lastError?.message || lastError}`);
}

function startStatefulSyncServer() {
  const storagePath = `/tmp/asasbits-client-sync-${Date.now()}-${Math.random().toString(16).slice(2)}.json`;
  const projectService = new ProjectService(storagePath);
  let lastError;
  for (let attempt = 0; attempt < 20; attempt++) {
    try {
      const server = Bun.serve({
        port: testServerPort(),
        async fetch(request) {
          const url = new URL(request.url);
          if (url.pathname === "/api/projects") return projectService.handle(request);
          const match = url.pathname.match(/^\/api\/projects\/([^/]+)$/);
          if (match) return projectService.handle(request, decodeURIComponent(match[1]));
          const path = url.pathname === "/" ? "/index.html" : url.pathname;
          const file = Bun.file(join(root, path));
          if (!await file.exists()) return new Response("Not found", { status: 404 });
          return new Response(file, { headers: { "content-type": mime[path.slice(path.lastIndexOf("."))] || "application/octet-stream" } });
        }
      });
      return { server, projectService, storagePath };
    } catch (error) {
      lastError = error;
      if (error?.code !== "EADDRINUSE") throw error;
    }
  }
  throw new Error(`Unable to reserve a server-sync test port: ${lastError?.message || lastError}`);
}

class CdpPage {
  constructor(target, name) {
    this.name = name;
    this.target = target;
    this.sequence = 0;
    this.pending = new Map();
    this.errors = [];
    this.socket = new WebSocket(target.webSocketDebuggerUrl);
  }

  async connect() {
    await new Promise((resolve, reject) => {
      this.socket.onopen = resolve;
      this.socket.onerror = reject;
    });
    this.socket.onmessage = event => {
      const message = JSON.parse(event.data);
      if (message.method === "Runtime.exceptionThrown") {
        this.errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
      }
      if (message.method === "Page.javascriptDialogOpening") {
        void this.send("Page.handleJavaScriptDialog", { accept: true });
      }
      if (!message.id) return;
      const handler = this.pending.get(message.id);
      if (!handler) return;
      this.pending.delete(message.id);
      message.error ? handler.reject(new Error(message.error.message)) : handler.resolve(message.result);
    };
    await this.send("Page.enable");
    await this.send("Runtime.enable");
    return this;
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this.sequence;
      this.pending.set(id, { resolve, reject });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const response = await this.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text);
    return response.result.value;
  }

  close() {
    this.socket.close();
  }
}

async function createPage(url, name) {
  const response = await fetch(`http://127.0.0.1:${debugPort}/json/new?${encodeURIComponent(url)}`, { method: "PUT" });
  if (!response.ok) throw new Error(`Chrome did not create ${name}: ${response.status}`);
  return new CdpPage(await response.json(), name).connect();
}

async function waitForApplication(page) {
  await retry(async () => {
    assert(await page.evaluate(`document.readyState === "complete"`), `${page.name} did not load`);
    assert(await page.evaluate(`typeof repositoryHydrated !== "undefined" && repositoryHydrated && !document.querySelector("main").inert`), `${page.name} did not hydrate the project repository`);
    assert(await page.evaluate(`typeof engineeringNotesEditor !== "undefined" && Boolean(engineeringNotesEditor)`), `${page.name} did not initialize Engineering Notes`);
  }, 120);
}

async function waitForRepositoryIdle(page, projectId) {
  await retry(async () => {
    const status = await page.evaluate(`(async () => ({
      idle: !repositoryDirtyProjects.has(${JSON.stringify(projectId)}) && !repositoryPendingSnapshots.has(${JSON.stringify(projectId)}) && !repositoryCommitQueues.has(${JSON.stringify(projectId)}),
      activeId: activeWorkspaceId(),
      noteDirty: notepadDirty,
      repositoryDirty: repositoryDirtyProjects.has(${JSON.stringify(projectId)}),
      repositoryPending: repositoryPendingSnapshots.has(${JSON.stringify(projectId)}),
      repositoryQueued: repositoryCommitQueues.has(${JSON.stringify(projectId)}),
      retryScheduled: repositoryRetryTimers.has(${JSON.stringify(projectId)}),
      knownRevision: repositoryRevisions.get(${JSON.stringify(projectId)}) ?? null,
      durableRevision: (await projectRepository.getProject(${JSON.stringify(projectId)}))?.revision ?? null,
      conflict: pendingProjectConflict ? { projectId: pendingProjectConflict.projectId, source: pendingProjectConflict.source, currentRevision: pendingProjectConflict.currentRevision } : null
    }))()`);
    assert(status.idle, `${page.name} still has a pending IndexedDB commit for ${projectId} (${JSON.stringify(status)})`);
  });
}

function pass(name) {
  console.log(`PASS ${name}`);
}

await buildApp();
const server = startTestServer();
const chromeArguments = [
  chrome,
  "--headless=new",
  "--disable-gpu",
  "--no-first-run",
  "--no-default-browser-check",
  "--remote-debugging-address=127.0.0.1",
  `--remote-debugging-port=${debugPort}`,
  `--user-data-dir=${profile}`,
  "about:blank"
];
if (process.platform === "linux" && process.env.CI) chromeArguments.splice(-1, 0, "--no-sandbox", "--disable-dev-shm-usage");
const browser = spawn(chromeArguments, { stdout: "ignore", stderr: process.env.CI ? "inherit" : "ignore" });
const pages = [];
let statefulSync = null;

try {
  await retry(async () => {
    const response = await fetch(`http://127.0.0.1:${debugPort}/json/version`);
    assert(response.ok, "Chrome DevTools endpoint is not ready");
  }, process.env.CI ? 600 : 200);

  const reset = await createPage(`http://127.0.0.1:${server.port}/__persistence_test_reset`, "reset tab");
  pages.push(reset);
  await retry(async () => assert(await reset.evaluate(`document.body.dataset.ready === "yes"`), "browser storage was not reset"));
  reset.close();

  const appUrl = `http://127.0.0.1:${server.port}`;
  const first = await createPage(appUrl, "first tab");
  pages.push(first);
  await waitForApplication(first);
  const projectId = await first.evaluate(`activeWorkspaceId()`);
  await waitForRepositoryIdle(first, projectId);

  const noteMarker = `Final keystroke ${Date.now()}`;
  await first.evaluate(`showView("notepad", false, activeFeatureInstance("notepad")?.id || "")`);
  await first.evaluate(`engineeringNotesEditor.editor.chain().setTextSelection(engineeringNotesEditor.editor.state.doc.content.size - 1).focus().run()`);
  await retry(async () => assert(await first.evaluate(`document.activeElement?.classList.contains("ProseMirror")`), "Tiptap did not receive DOM focus"));
  await first.send("Input.insertText", { text: noteMarker });
  assert(await first.evaluate(`engineeringNotesEditor.editor.getText().includes(${JSON.stringify(noteMarker)})`), "Chrome did not deliver the final note keystroke to Tiptap");
  await first.evaluate(`showView("overview", false)`);
  assert(await first.evaluate(`JSON.stringify(state).includes(${JSON.stringify(noteMarker)}) && localStorage.getItem(WORKSPACES_KEY).includes(${JSON.stringify(noteMarker)})`), "the navigation flush did not synchronously update application and recovery state");
  await first.send("Page.reload", { ignoreCache: true });
  await waitForApplication(first);
  await first.evaluate(`showView("notepad", false, activeFeatureInstance("notepad")?.id || "")`);
  const reloadDurability = await first.evaluate(`(async () => ({
    editor: engineeringNotesEditor.editor.getText().includes(${JSON.stringify(noteMarker)}),
    state: JSON.stringify(state).includes(${JSON.stringify(noteMarker)}),
    registry: localStorage.getItem(WORKSPACES_KEY)?.includes(${JSON.stringify(noteMarker)}),
    indexedDb: JSON.stringify((await projectRepository.getProject(${JSON.stringify(projectId)})).data).includes(${JSON.stringify(noteMarker)})
  }))()`);
  if (!reloadDurability.editor || !reloadDurability.indexedDb) {
    failures.push(`the final note keystroke was lost during immediate navigation and reload (${JSON.stringify(reloadDurability)})`);
    console.error(`FAIL ${failures.at(-1)}`);
  } else pass("final Engineering Notes keystroke survives immediate navigation and reload");

  const second = await createPage(`${appUrl}/?workspace=${encodeURIComponent(projectId)}&view=overview`, "second tab");
  pages.push(second);
  await waitForApplication(second);
  assert(await second.evaluate(`activeWorkspaceId()`) === projectId, "the second tab did not open the same project");
  await Promise.all([waitForRepositoryIdle(first, projectId), waitForRepositoryIdle(second, projectId)]);

  const tabSwitchMarker = `Tab switch keystroke ${Date.now()}`;
  await first.send("Page.bringToFront");
  await first.evaluate(`showView("notepad", false, activeFeatureInstance("notepad")?.id || "")`);
  await first.evaluate(`engineeringNotesEditor.editor.chain().setTextSelection(engineeringNotesEditor.editor.state.doc.content.size - 1).focus().run()`);
  await retry(async () => assert(await first.evaluate(`document.activeElement?.classList.contains("ProseMirror")`), "Tiptap did not receive focus before the tab switch"));
  await first.send("Input.insertText", { text: tabSwitchMarker });
  assert(await first.evaluate(`engineeringNotesEditor.editor.getText().includes(${JSON.stringify(tabSwitchMarker)})`), "Chrome did not deliver the pre-switch note keystroke");
  await second.send("Page.bringToFront");
  await retry(async () => assert(await first.evaluate(`document.visibilityState === "hidden"`), "the first page did not receive a hidden visibility state"));
  await waitForRepositoryIdle(first, projectId);
  await first.send("Page.bringToFront");
  await first.send("Page.reload", { ignoreCache: true });
  await waitForApplication(first);
  await first.evaluate(`showView("notepad", false, activeFeatureInstance("notepad")?.id || "")`);
  assert(await first.evaluate(`engineeringNotesEditor.editor.getText().includes(${JSON.stringify(tabSwitchMarker)})`), "the final note keystroke was lost after switching browser tabs");
  pass("visibility change flushes the final Engineering Notes keystroke");

  const cleanMarker = `H-CLEAN-${Date.now()}`;
  await first.evaluate(`(async () => {
    state.hazards.push({ id: ${JSON.stringify(cleanMarker)}, name: "Clean cross-tab sync", category: "Test", description: "Committed in the first tab" });
    persistState();
    await flushProjectRepository(${JSON.stringify(projectId)});
  })()`);
  await retry(async () => {
    assert(await second.evaluate(`state.hazards.some(item => item.id === ${JSON.stringify(cleanMarker)})`), "the clean second tab did not apply the newer IndexedDB revision");
  });
  assert(!await second.evaluate(`Boolean(pendingProjectConflict)`), "a clean receiver incorrectly reported a same-project conflict");
  pass("a clean tab automatically applies a newer same-project revision");
  await Promise.all([waitForRepositoryIdle(first, projectId), waitForRepositoryIdle(second, projectId)]);

  const debounceNoteMarker = `Unsaved cross-tab note ${Date.now()}`;
  const debounceRemoteMarker = `H-DEBOUNCE-REMOTE-${Date.now()}`;
  await second.send("Page.bringToFront");
  await second.evaluate(`showView("notepad", false, activeFeatureInstance("notepad")?.id || "")`);
  await retry(async () => assert(!await second.evaluate(`suppressNotesEditorChange`), "the Notes editor was still suppressing user changes"));
  await waitForRepositoryIdle(second, projectId);
  const debounceWindow = await second.evaluate(`(() => {
    engineeringNotesEditor.editor.chain().focus("end").insertContent({ type: "paragraph", content: [{ type: "text", text: ${JSON.stringify(debounceNoteMarker)} }] }).run();
    clearTimeout(notepadSaveTimer);
    return {
      editorHasMarker: engineeringNotesEditor.editor.getText().includes(${JSON.stringify(debounceNoteMarker)}),
      noteDirty: notepadDirty,
      repositoryDirty: repositoryDirtyProjects.has(${JSON.stringify(projectId)}) || repositoryPendingSnapshots.has(${JSON.stringify(projectId)}) || repositoryCommitQueues.has(${JSON.stringify(projectId)})
    };
  })()`);
  assert(debounceWindow.editorHasMarker && debounceWindow.noteDirty && !debounceWindow.repositoryDirty, `the regression did not stop inside the Notes debounce window (${JSON.stringify(debounceWindow)})`);
  await first.evaluate(`(async () => {
    state.hazards.push({ id: ${JSON.stringify(debounceRemoteMarker)}, name: "Remote debounce commit", category: "Test", description: "Must not erase a live note" });
    persistState();
    await flushProjectRepository(${JSON.stringify(projectId)});
  })()`);
  await retry(async () => assert(await second.evaluate(`pendingProjectConflict?.source === "browser"`), "a live note did not conflict with the incoming cross-tab revision"));
  const debounceConflict = await second.evaluate(`({
    editorHasMarker: engineeringNotesEditor.editor.getText().includes(${JSON.stringify(debounceNoteMarker)}),
    localHasMarker: JSON.stringify(pendingProjectConflict?.local).includes(${JSON.stringify(debounceNoteMarker)}),
    currentHasRemote: JSON.stringify(pendingProjectConflict?.current).includes(${JSON.stringify(debounceRemoteMarker)}),
    timerHeld: notepadDirty
  })`);
  assert(debounceConflict.editorHasMarker && debounceConflict.localHasMarker && debounceConflict.currentHasRemote && debounceConflict.timerHeld, `the live note was not preserved on both sides of the conflict (${JSON.stringify(debounceConflict)})`);
  const debounceCopyId = await second.evaluate(`(async () => { await resolveProjectConflict(true); return activeWorkspaceId(); })()`);
  assert(debounceCopyId !== projectId, "keeping the debounce conflict did not create a separate project");
  await waitForRepositoryIdle(second, debounceCopyId);
  assert(await second.evaluate(`(async () => engineeringNotesEditor.editor.getText().includes(${JSON.stringify(debounceNoteMarker)}) && JSON.stringify((await projectRepository.getProject(${JSON.stringify(debounceCopyId)})).data).includes(${JSON.stringify(debounceNoteMarker)}))()`), "the live note was not durable in its conflict copy");
  await second.evaluate(`switchWorkspace(${JSON.stringify(projectId)}, "replace", { skipCurrentPersist: true })`);
  await Promise.all([waitForRepositoryIdle(first, projectId), waitForRepositoryIdle(second, projectId)]);
  assert(await second.evaluate(`state.hazards.some(item => item.id === ${JSON.stringify(debounceRemoteMarker)})`), "the original project did not retain the incoming revision after resolving the note conflict");
  pass("an incoming cross-tab commit cannot erase an Engineering Notes keystroke during debounce");

  const figureName = `conflict-copy-figure-${Date.now()}.png`;
  const figureAlt = `Conflict copy figure ${Date.now()}`;
  const figureDataUrl = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZsS4AAAAASUVORK5CYII=";
  const sourceFigure = await first.evaluate(`(async () => {
    showView("notepad", false, activeFeatureInstance("notepad")?.id || "");
    const blob = await (await fetch(${JSON.stringify(figureDataUrl)})).blob();
    const asset = await projectRepository.putAsset({
      projectId: ${JSON.stringify(projectId)},
      blob,
      name: ${JSON.stringify(figureName)},
      mimeType: blob.type,
      metadata: { purpose: "conflict-copy-regression" }
    });
    engineeringNotesEditor.editor.chain().setTextSelection(engineeringNotesEditor.editor.state.doc.content.size - 1).run();
    engineeringNotesEditor.insertImage(asset.id, ${JSON.stringify(figureAlt)});
    persistState();
    await flushProjectRepository(${JSON.stringify(projectId)});
    return { id: asset.id, size: asset.blob.size, mimeType: asset.mimeType, bytes: Array.from(new Uint8Array(await asset.blob.arrayBuffer())) };
  })()`);
  await retry(async () => {
    assert(await second.evaluate(`JSON.stringify(state.notepad.document).includes(${JSON.stringify(`asset:${sourceFigure.id}`)})`), "the clean receiving tab did not apply the asset-backed figure document");
  });
  await Promise.all([waitForRepositoryIdle(first, projectId), waitForRepositoryIdle(second, projectId)]);

  const collidingAssetId = `collision-asset-${Date.now()}`;
  const collidingAssetName = `collision-figure-${Date.now()}.png`;
  const collidingDocumentMarker = `COLLIDING-IMPORT-${Date.now()}`;
  const collisionDispatch = await first.evaluate(`(async () => {
    const incoming = projectEnvelope();
    incoming.workspace.data = structuredClone(state);
    incoming.workspace.data.notepad.document = {
      type: "doc",
      content: [{ type: "page", content: [
        { type: "paragraph", content: [{ type: "text", text: ${JSON.stringify(collidingDocumentMarker)} }] },
        { type: "image", attrs: { src: ${JSON.stringify(`asset:${collidingAssetId}`)}, alt: "Foreign collision figure" } }
      ] }]
    };
    incoming.assets = [{
      id: ${JSON.stringify(collidingAssetId)},
      name: ${JSON.stringify(collidingAssetName)},
      mimeType: "image/png",
      data: ${JSON.stringify(figureDataUrl)},
      metadata: { purpose: "must-not-leak-into-existing-project" }
    }];
    const input = document.querySelector("#workspace-file-input");
    const transfer = new DataTransfer();
    transfer.items.add(new File([JSON.stringify(incoming)], "colliding-project.asasbits.json", { type: "application/json" }));
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return { files: input.files.length, activeId: activeWorkspaceId() };
  })()`);
  assert(collisionDispatch.files === 1 && collisionDispatch.activeId === projectId, "the colliding portable-file test did not dispatch against the existing project");
  await retry(async () => assert(await first.evaluate(`document.querySelector("#workspace-file-input").files.length === 0`), "the colliding portable-file import did not finish"));
  const collisionResult = await first.evaluate(`(async () => ({
    activeId: activeWorkspaceId(),
    documentChanged: JSON.stringify(state.notepad.document).includes(${JSON.stringify(collidingDocumentMarker)}),
    foreignAssetPresent: Boolean(await projectRepository.getAsset(${JSON.stringify(collidingAssetId)})),
    sourceAssetPresent: Boolean(await projectRepository.getAsset(${JSON.stringify(sourceFigure.id)}))
  }))()`);
  assert(collisionResult.activeId === projectId && !collisionResult.documentChanged, "a colliding portable file replaced the already-open project document");
  assert(!collisionResult.foreignAssetPresent, "a colliding portable file attached its figure asset even though its document was not imported");
  assert(collisionResult.sourceAssetPresent, "the colliding portable file damaged the existing project's figure asset");
  pass("a colliding portable import cannot attach assets without importing its document");

  await Promise.all([waitForRepositoryIdle(first, projectId), waitForRepositoryIdle(second, projectId)]);
  const conflictsBeforeRecoveryFixture = await Promise.all([
    first.evaluate(`pendingProjectConflict ? { projectId: pendingProjectConflict.projectId, source: pendingProjectConflict.source, currentRevision: pendingProjectConflict.currentRevision, local: JSON.stringify(pendingProjectConflict.local), current: JSON.stringify(pendingProjectConflict.current) } : null`),
    second.evaluate(`pendingProjectConflict ? { projectId: pendingProjectConflict.projectId, source: pendingProjectConflict.source, currentRevision: pendingProjectConflict.currentRevision, local: JSON.stringify(pendingProjectConflict.local), current: JSON.stringify(pendingProjectConflict.current) } : null`)
  ]);
  const summarizedPriorConflicts = conflictsBeforeRecoveryFixture.map(conflict => conflict ? {
    projectId: conflict.projectId,
    source: conflict.source,
    currentRevision: conflict.currentRevision,
    isOriginal: conflict.projectId === projectId,
    isDebounceCopy: conflict.projectId === debounceCopyId,
    localHasDebounceNote: conflict.local.includes(debounceNoteMarker),
    currentHasDebounceRemote: conflict.current.includes(debounceRemoteMarker),
    localHasFigure: conflict.local.includes(sourceFigure.id),
    currentHasFigure: conflict.current.includes(sourceFigure.id)
  } : null);
  assert(conflictsBeforeRecoveryFixture.every(value => !value), `the recovery fixture started with an unrelated pending conflict (${JSON.stringify(summarizedPriorConflicts)})`);
  const firstConflictMarker = `H-CONFLICT-A-${Date.now()}`;
  const secondConflictMarker = `H-CONFLICT-B-${Date.now()}`;
  await Promise.all([
    first.evaluate(`(() => { state.hazards.push({ id: ${JSON.stringify(firstConflictMarker)}, name: "First tab edit", category: "Test", description: "Concurrent" }); persistState(); })()`),
    second.evaluate(`(() => { state.hazards.push({ id: ${JSON.stringify(secondConflictMarker)}, name: "Second tab edit", category: "Test", description: "Concurrent" }); persistState(); })()`)
  ]);
  const conflicted = await retry(async () => {
    const values = await Promise.all([
      first.evaluate(`pendingProjectConflict ? { source: pendingProjectConflict.source, open: document.querySelector("#project-conflict-dialog").open } : null`),
      second.evaluate(`pendingProjectConflict ? { source: pendingProjectConflict.source, open: document.querySelector("#project-conflict-dialog").open } : null`)
    ]);
    assert(values.filter(Boolean).length === 1, `expected exactly one conflicted tab, received ${JSON.stringify(values)}`);
    return values;
  });
  const loser = conflicted[0] ? first : second;
  const winner = conflicted[0] ? second : first;
  const loserMarker = conflicted[0] ? firstConflictMarker : secondConflictMarker;
  const winnerMarker = winner === first ? firstConflictMarker : secondConflictMarker;
  assert((conflicted.find(Boolean)).source === "browser", "the same-project conflict was not raised by tab-safe IndexedDB synchronization");
  await loser.evaluate(`persistState()`);
  const recoveryBeforeReload = await loser.evaluate(`(async () => {
    const durable = await projectRepository.getProject(${JSON.stringify(projectId)});
    const journal = JSON.parse(localStorage.getItem(WORKSPACES_KEY));
    const ancestry = journal.recoveryRevisionAncestry?.projects?.find(item => item.id === ${JSON.stringify(projectId)});
    return {
      knownRevision: repositoryRevisions.get(${JSON.stringify(projectId)}) ?? null,
      durableRevision: durable?.revision ?? null,
      ancestryRevision: ancestry ? ancestry.baseRevision : "missing",
      durableHasWinner: JSON.stringify(durable?.data).includes(${JSON.stringify(winnerMarker)}),
      durableHasLoser: JSON.stringify(durable?.data).includes(${JSON.stringify(loserMarker)}),
      journalHasWinner: JSON.stringify(journal).includes(${JSON.stringify(winnerMarker)}),
      journalHasLoser: JSON.stringify(journal).includes(${JSON.stringify(loserMarker)})
    };
  })()`);
  await loser.send("Page.reload", { ignoreCache: true });
  await waitForApplication(loser);
  await retry(async () => {
    const recovery = await loser.evaluate(`(async () => ({
      conflict: pendingProjectConflict?.source || null,
      hydrated: repositoryHydrated,
      activeId: activeWorkspaceId(),
      stateHasLoser: JSON.stringify(state).includes(${JSON.stringify(loserMarker)}),
      recoveryHasLoser: (localStorage.getItem(WORKSPACES_KEY) || "").includes(${JSON.stringify(loserMarker)}),
      revision: (await projectRepository.getProject(${JSON.stringify(projectId)}))?.revision || null,
      ancestry: workspaceRegistry.recoveryRevisionAncestry || null
    }))()`);
    assert(recovery.conflict === "browser", `reload did not restore the unresolved browser conflict (before=${JSON.stringify(recoveryBeforeReload)}, after=${JSON.stringify(recovery)})`);
  });
  const recoveryGuard = await loser.evaluate(`(async () => {
    const durable = payloadFromStored(await projectRepository.getProject(${JSON.stringify(projectId)}));
    return {
      durableHasWinner: JSON.stringify(durable).includes(${JSON.stringify(winnerMarker)}),
      durableHasLoser: JSON.stringify(durable).includes(${JSON.stringify(loserMarker)}),
      conflictHasLoser: JSON.stringify(pendingProjectConflict?.local).includes(${JSON.stringify(loserMarker)}),
      currentHasWinner: JSON.stringify(pendingProjectConflict?.current).includes(${JSON.stringify(winnerMarker)})
    };
  })()`);
  assert(recoveryGuard.durableHasWinner && !recoveryGuard.durableHasLoser, `stale recovery journal overwrote the winning IndexedDB revision (${JSON.stringify(recoveryGuard)})`);
  assert(recoveryGuard.conflictHasLoser && recoveryGuard.currentHasWinner, `reload did not preserve both sides of the unresolved recovery conflict (${JSON.stringify(recoveryGuard)})`);
  const hydrationGuard = await loser.evaluate(`(async () => {
    const originalFetch = window.fetch;
    const remote = structuredClone(pendingProjectConflict.current.workspace);
    remote.data.hazards.push({ id: "REMOTE-MUST-WAIT", name: "Remote must wait", category: "Test", description: "Pending browser conflict" });
    remote.revision = pendingProjectConflict.currentRevision + 1;
    window.fetch = async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input.url, location.href);
      if (url.pathname === "/api/projects" && (!init?.method || init.method === "GET")) {
        return Response.json({ version: 3, workspaces: [remote], closedWorkspaces: [], archivedWorkspaces: [], tombstones: [] });
      }
      return originalFetch(input, init);
    };
    try { await hydrateRegistryFromServer(); }
    finally { window.fetch = originalFetch; }
    const durable = payloadFromStored(await projectRepository.getProject(${JSON.stringify(projectId)}));
    return {
      source: pendingProjectConflict?.source || "",
      conflictHasLoser: JSON.stringify(pendingProjectConflict?.local).includes(${JSON.stringify(loserMarker)}),
      conflictHasWinner: JSON.stringify(pendingProjectConflict?.current).includes(${JSON.stringify(winnerMarker)}),
      remoteApplied: JSON.stringify(durable).includes("REMOTE-MUST-WAIT")
    };
  })()`);
  assert(hydrationGuard.source === "browser" && hydrationGuard.conflictHasLoser && hydrationGuard.conflictHasWinner && !hydrationGuard.remoteApplied, `server hydration replaced a pending browser conflict (${JSON.stringify(hydrationGuard)})`);
  pass("reload preserves an unresolved cross-tab conflict without overwriting IndexedDB");
  const conflictResolution = await loser.evaluate(`Promise.race([
    resolveProjectConflict(true).then(() => ({ completed: true })),
    new Promise(resolve => setTimeout(() => resolve({
      completed: false,
      pendingConflict: pendingProjectConflict?.source || "",
      activeId: activeWorkspaceId(),
      repositoryQueues: [...repositoryCommitQueues.keys()],
      repositoryPending: [...repositoryPendingSnapshots.keys()],
      repositoryDirty: [...repositoryDirtyProjects]
    }), 10_000))
  ])`);
  assert(conflictResolution.completed, `copying the recovery conflict did not settle (${JSON.stringify(conflictResolution)})`);
  await retry(async () => assert(!await loser.evaluate(`Boolean(pendingProjectConflict)`), "copying the losing revision did not resolve the conflict"));
  await Promise.all([waitForRepositoryIdle(first, projectId), waitForRepositoryIdle(second, projectId)]);
  const conflictCopyId = await loser.evaluate(`activeWorkspaceId()`);
  assert(conflictCopyId !== projectId, "keeping the losing revision did not create a separate project");
  assert(await loser.evaluate(`activeWorkspace().name.includes("conflict copy") && state.hazards.some(item => item.id === ${JSON.stringify(loserMarker)})`), "the conflict copy did not preserve the losing tab's complete state");
  const copiedFigure = await loser.evaluate(`(async () => {
    const assets = await projectRepository.listAssets(activeWorkspaceId());
    const asset = assets.find(item => item.name === ${JSON.stringify(figureName)});
    const documentText = JSON.stringify(state.notepad.document);
    return {
      id: asset?.id || "",
      size: asset?.blob.size || 0,
      mimeType: asset?.mimeType || "",
      bytes: asset ? Array.from(new Uint8Array(await asset.blob.arrayBuffer())) : [],
      referencesCopy: Boolean(asset && documentText.includes("asset:" + asset.id)),
      referencesSource: documentText.includes(${JSON.stringify(`asset:${sourceFigure.id}`)})
    };
  })()`);
  assert(copiedFigure.id && copiedFigure.id !== sourceFigure.id, "the conflict copy did not create a project-owned figure asset ID");
  assert(copiedFigure.referencesCopy && !copiedFigure.referencesSource, "the conflict copy did not remap the Engineering Notes figure to its copied asset");
  assert(copiedFigure.size === sourceFigure.size && copiedFigure.mimeType === sourceFigure.mimeType && JSON.stringify(copiedFigure.bytes) === JSON.stringify(sourceFigure.bytes), "the conflict copy changed the Engineering Notes figure Blob");
  await loser.evaluate(`showView("notepad", false, activeFeatureInstance("notepad")?.id || ""); engineeringNotesEditor.refreshAssets()`);
  await retry(async () => {
    assert(await loser.evaluate(`(() => {
      const image = document.querySelector('img[data-note-asset="${copiedFigure.id}"][data-note-asset-state="resolved"]');
      if (!image?.src.startsWith("blob:")) return false;
      return image.complete && image.naturalWidth === 1 && image.naturalHeight === 1;
    })()`), "the copied Engineering Notes figure did not resolve and decode from its Blob URL");
  });
  await loser.evaluate(`switchWorkspace(${JSON.stringify(projectId)}, false)`);
  await Promise.all([waitForRepositoryIdle(first, projectId), waitForRepositoryIdle(second, projectId)]);
  assert(await loser.evaluate(`state.hazards.some(item => item.id === ${JSON.stringify(winnerMarker)}) && !state.hazards.some(item => item.id === ${JSON.stringify(loserMarker)})`), "the original project did not retain only the winning revision");
  pass("concurrent same-project edits produce one deterministic, asset-complete copy conflict");

  const isolatedProjectName = `Persistence isolation ${Date.now()}`;
  const isolatedProjectId = await first.evaluate(`createWorkspace(${JSON.stringify(isolatedProjectName)}, blankWorkspace()).id`);
  await waitForRepositoryIdle(first, isolatedProjectId);
  await retry(async () => assert(await second.evaluate(`workspaceRegistry.workspaces.some(item => item.id === ${JSON.stringify(isolatedProjectId)})`), "the second project was not announced to the other tab"));
  await second.evaluate(`switchWorkspace(${JSON.stringify(projectId)}, false)`);
  assert(await first.evaluate(`activeWorkspaceId()`) === isolatedProjectId, "the first tab did not remain on the isolated project");
  assert(await second.evaluate(`activeWorkspaceId()`) === projectId, "the second tab did not remain on the original project");
  await Promise.all([waitForRepositoryIdle(first, isolatedProjectId), waitForRepositoryIdle(second, projectId)]);

  const isolatedFirstMarker = `H-ISOLATED-A-${Date.now()}`;
  const isolatedSecondMarker = `H-ISOLATED-B-${Date.now()}`;
  await Promise.all([
    first.evaluate(`(async () => { state.hazards.push({ id: ${JSON.stringify(isolatedFirstMarker)}, name: "Isolated A", category: "Test", description: "Project A" }); persistState(); await flushProjectRepository(${JSON.stringify(isolatedProjectId)}); })()`),
    second.evaluate(`(async () => { state.hazards.push({ id: ${JSON.stringify(isolatedSecondMarker)}, name: "Isolated B", category: "Test", description: "Project B" }); persistState(); await flushProjectRepository(${JSON.stringify(projectId)}); })()`)
  ]);
  await Promise.all([waitForRepositoryIdle(first, isolatedProjectId), waitForRepositoryIdle(second, projectId)]);
  await sleep(300);
  assert(!await first.evaluate(`Boolean(pendingProjectConflict)`), "the first tab reported a conflict for a different project");
  assert(!await second.evaluate(`Boolean(pendingProjectConflict)`), "the second tab reported a conflict for a different project");
  assert(await first.evaluate(`activeWorkspaceId() === ${JSON.stringify(isolatedProjectId)} && state.hazards.some(item => item.id === ${JSON.stringify(isolatedFirstMarker)}) && !state.hazards.some(item => item.id === ${JSON.stringify(isolatedSecondMarker)})`), "the first tab's active project was contaminated by the second tab");
  assert(await second.evaluate(`activeWorkspaceId() === ${JSON.stringify(projectId)} && state.hazards.some(item => item.id === ${JSON.stringify(isolatedSecondMarker)}) && !state.hazards.some(item => item.id === ${JSON.stringify(isolatedFirstMarker)})`), "the second tab's active project was contaminated by the first tab");
  assert(await first.evaluate(`(async () => JSON.stringify((await projectRepository.getProject(${JSON.stringify(projectId)})).data).includes(${JSON.stringify(isolatedSecondMarker)}))()`), "the original project's isolated edit was not durable");
  assert(await second.evaluate(`(async () => JSON.stringify((await projectRepository.getProject(${JSON.stringify(isolatedProjectId)})).data).includes(${JSON.stringify(isolatedFirstMarker)}))()`), "the second project's isolated edit was not durable");
  pass("different-project edits remain isolated across real browser tabs");

  const deletionNoteMarker = `Recovered deleted-tab note ${Date.now()}`;
  await first.evaluate(`switchWorkspace(${JSON.stringify(projectId)}, false)`);
  await second.evaluate(`switchWorkspace(${JSON.stringify(isolatedProjectId)}, false)`);
  await Promise.all([waitForRepositoryIdle(first, projectId), waitForRepositoryIdle(second, isolatedProjectId)]);
  await second.evaluate(`showView("notepad", false, activeFeatureInstance("notepad")?.id || "")`);
  await retry(async () => assert(!await second.evaluate(`suppressNotesEditorChange`), "the deletion Notes editor was still suppressing user changes"));
  await waitForRepositoryIdle(second, isolatedProjectId);
  const deletionDebounce = await second.evaluate(`(() => {
    engineeringNotesEditor.editor.chain().focus("end").insertContent({ type: "paragraph", content: [{ type: "text", text: ${JSON.stringify(deletionNoteMarker)} }] }).run();
    clearTimeout(notepadSaveTimer);
    return { noteDirty: notepadDirty, editorHasMarker: engineeringNotesEditor.editor.getText().includes(${JSON.stringify(deletionNoteMarker)}) };
  })()`);
  assert(deletionDebounce.noteDirty && deletionDebounce.editorHasMarker, "the deletion regression did not stop inside the Notes debounce window");
  await first.evaluate(`(async () => {
    for (const collection of projectCollections) workspaceRegistry[collection] = (workspaceRegistry[collection] || []).filter(item => item.id !== ${JSON.stringify(isolatedProjectId)});
    repositorySuppressScheduling = true;
    try { persistRegistry(); }
    finally { repositorySuppressScheduling = false; }
    const stored = await projectRepository.getProject(${JSON.stringify(isolatedProjectId)});
    if (stored) await projectRepository.deleteProject(${JSON.stringify(isolatedProjectId)}, stored.revision);
    repositoryRevisions.delete(${JSON.stringify(isolatedProjectId)}); repositoryCommittedHashes.delete(${JSON.stringify(isolatedProjectId)});
  })()`);
  await retry(async () => assert(await second.evaluate(`activeWorkspaceId() !== ${JSON.stringify(isolatedProjectId)} && activeWorkspace().name.includes("recovered after tab deletion")`), "the dirty Notes document was not moved to a recovery copy after cross-tab deletion"));
  const deletionCopyId = await second.evaluate(`activeWorkspaceId()`);
  await waitForRepositoryIdle(second, deletionCopyId);
  const deletionRecovery = await second.evaluate(`(async () => ({
    editorHasMarker: engineeringNotesEditor.editor.getText().includes(${JSON.stringify(deletionNoteMarker)}),
    stateHasMarker: JSON.stringify(state.notepad.document).includes(${JSON.stringify(deletionNoteMarker)}),
    durableHasMarker: JSON.stringify((await projectRepository.getProject(activeWorkspaceId())).data).includes(${JSON.stringify(deletionNoteMarker)}),
    originalDeleted: !(await projectRepository.getProject(${JSON.stringify(isolatedProjectId)})),
    conflictOpen: Boolean(pendingProjectConflict)
  }))()`);
  assert(deletionRecovery.editorHasMarker && deletionRecovery.stateHasMarker && deletionRecovery.durableHasMarker && deletionRecovery.originalDeleted && !deletionRecovery.conflictOpen, `cross-tab deletion did not preserve the live Notes snapshot losslessly (${JSON.stringify(deletionRecovery)})`);
  pass("cross-tab deletion preserves a dirty Engineering Notes document as a recovery copy");
  await second.evaluate(`switchWorkspace(${JSON.stringify(projectId)}, false)`);
  await Promise.all([waitForRepositoryIdle(first, projectId), waitForRepositoryIdle(second, projectId)]);

  statefulSync = startStatefulSyncServer();
  const syncPage = await createPage(`http://127.0.0.1:${statefulSync.server.port}`, "server sync tab");
  pages.push(syncPage);
  await waitForApplication(syncPage);
  const syncedProjectId = await syncPage.evaluate(`activeWorkspaceId()`);
  await retry(async () => {
    const registry = await (await statefulSync.projectService.handle(new Request("http://localhost/api/projects"))).json();
    assert(registry.workspaces.some(item => item.id === syncedProjectId), "the initial project did not reach the stateful service");
  });

  const serverFigure = await syncPage.evaluate(`(async () => {
    showView("notepad", false, activeFeatureInstance("notepad")?.id || "");
    const blob = await (await fetch(${JSON.stringify(figureDataUrl)})).blob();
    const asset = await projectRepository.putAsset({ projectId: activeWorkspaceId(), blob, name: "server-roundtrip.png", mimeType: blob.type });
    engineeringNotesEditor.editor.chain().setTextSelection(engineeringNotesEditor.editor.state.doc.content.size - 1).run();
    engineeringNotesEditor.insertImage(asset.id, "Server round-trip");
    persistState(); await flushProjectRepository(activeWorkspaceId());
    return { id: asset.id, bytes: Array.from(new Uint8Array(await blob.arrayBuffer())) };
  })()`);
  await retry(async () => {
    const registry = await (await statefulSync.projectService.handle(new Request("http://localhost/api/projects"))).json();
    const remote = registry.workspaces.find(item => item.id === syncedProjectId);
    assert(remote?.assets?.some(asset => asset.id === serverFigure.id && String(asset.data).startsWith("data:image/png;base64,")), "the note asset did not round-trip into the server project record");
  });
  await syncPage.evaluate(`(async () => { await projectRepository.deleteAsset(${JSON.stringify(serverFigure.id)}); await hydrateRegistryFromServer(); })()`);
  const hydratedFigure = await syncPage.evaluate(`(async () => { const asset = await projectRepository.getAsset(${JSON.stringify(serverFigure.id)}); return asset ? Array.from(new Uint8Array(await asset.blob.arrayBuffer())) : null; })()`);
  assert(JSON.stringify(hydratedFigure) === JSON.stringify(serverFigure.bytes), "server hydration did not restore the portable note asset Blob");
  pass("server synchronization round-trips portable Engineering Notes assets");

  const slowImportProjectId = `slow-portable-import-${Date.now()}`;
  const slowImportAssetId = `slow-portable-asset-${Date.now()}`;
  const slowImportMarker = `SLOW-PORTABLE-ASSET-${Date.now()}`;
  await syncPage.evaluate(`(() => {
    const incoming = projectEnvelope();
    incoming.workspace.id = ${JSON.stringify(slowImportProjectId)};
    incoming.workspace.name = ${JSON.stringify(`Slow portable import ${Date.now()}`)};
    incoming.workspace.createdAt = new Date().toISOString();
    incoming.workspace.updatedAt = incoming.workspace.createdAt;
    incoming.workspace.data = blankWorkspace();
    incoming.workspace.data.notepad.document.content[0].content.push(
      { type: "paragraph", content: [{ type: "text", text: ${JSON.stringify(slowImportMarker)} }] },
      { type: "image", attrs: { src: ${JSON.stringify(`asset:${slowImportAssetId}`)}, alt: "Slow portable import figure" } }
    );
    incoming.assets = [{
      id: ${JSON.stringify(slowImportAssetId)},
      name: "slow-portable-import.png",
      mimeType: "image/png",
      data: ${JSON.stringify(figureDataUrl)},
      metadata: { purpose: "import-commit-barrier-regression" }
    }];

    const nativeFetch = window.fetch.bind(window);
    let releaseAsset;
    const assetGate = new Promise(resolve => { releaseAsset = resolve; });
    window.__releaseSlowPortableAsset = () => {
      window.fetch = nativeFetch;
      releaseAsset();
    };
    window.fetch = (input, init) => String(input) === ${JSON.stringify(figureDataUrl)}
      ? assetGate.then(() => nativeFetch(input, init))
      : nativeFetch(input, init);

    const input = document.querySelector("#workspace-file-input");
    const transfer = new DataTransfer();
    transfer.items.add(new File([JSON.stringify(incoming)], "slow-portable-import.asasbits.json", { type: "application/json" }));
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
  await retry(async () => assert(await syncPage.evaluate(`projectsImporting.has(${JSON.stringify(slowImportProjectId)})`), "the slow portable import did not enter its synchronization gate"));
  const registryWhileAssetBlocked = await (await statefulSync.projectService.handle(new Request("http://localhost/api/projects"))).json();
  assert(!registryWhileAssetBlocked.workspaces.some(item => item.id === slowImportProjectId), "the portable project reached the server before its slow asset was stored");
  assert(!await syncPage.evaluate(`(async () => Boolean(await projectRepository.getProject(${JSON.stringify(slowImportProjectId)})))()`), "the portable project reached IndexedDB before its slow asset was stored");

  await syncPage.evaluate(`window.__releaseSlowPortableAsset()`);
  await retry(async () => assert(await syncPage.evaluate(`document.querySelector("#workspace-file-input").files.length === 0 && !projectsImporting.has(${JSON.stringify(slowImportProjectId)})`), "the slow portable import did not cross its final commit barrier"));
  await retry(async () => {
    const registry = await (await statefulSync.projectService.handle(new Request("http://localhost/api/projects"))).json();
    const remote = registry.workspaces.find(item => item.id === slowImportProjectId);
    assert(remote?.assets?.some(asset => asset.id === slowImportAssetId && String(asset.data).startsWith("data:image/png;base64,")), "the completed portable import omitted its slow asset from the server record");
  });
  const completedSlowImport = await syncPage.evaluate(`(async () => ({
    durable: Boolean(await projectRepository.getProject(${JSON.stringify(slowImportProjectId)})),
    asset: Boolean(await projectRepository.getAsset(${JSON.stringify(slowImportAssetId)})),
    queued: serverSyncQueues.has(${JSON.stringify(slowImportProjectId)}) || serverPendingSnapshots.has(${JSON.stringify(slowImportProjectId)})
  }))()`);
  assert(completedSlowImport.durable && completedSlowImport.asset && !completedSlowImport.queued, `the portable import barrier did not settle local and server durability (${JSON.stringify(completedSlowImport)})`);
  await syncPage.evaluate(`switchWorkspace(${JSON.stringify(syncedProjectId)}, false)`);
  pass("portable import waits for slow assets before local commit and server synchronization");

  await syncPage.evaluate(`(async () => { window.confirm = () => true; archiveActiveProject(); await permanentlyDeleteArchivedProject(${JSON.stringify(syncedProjectId)}); })()`);
  await retry(async () => {
    const registry = await (await statefulSync.projectService.handle(new Request("http://localhost/api/projects"))).json();
    assert(!registry.workspaces.some(item => item.id === syncedProjectId) && registry.tombstones.some(item => item.id === syncedProjectId), "the permanent deletion did not produce a remote tombstone");
    assert(!await syncPage.evaluate(`pendingServerDeletes.has(${JSON.stringify(syncedProjectId)})`), "the completed server deletion remained queued");
  });
  await syncPage.send("Page.reload", { ignoreCache: true });
  await waitForApplication(syncPage);
  assert(!await syncPage.evaluate(`allWorkspaceRecords().some(item => item.id === ${JSON.stringify(syncedProjectId)})`), "a remotely tombstoned project was resurrected during hydration");
  pass("durable DELETE tombstones prevent project resurrection after reload");

  const conflictProjectId = await syncPage.evaluate(`activeWorkspaceId()`);
  await retry(async () => {
    const registry = await (await statefulSync.projectService.handle(new Request("http://localhost/api/projects"))).json();
    assert(registry.workspaces.some(item => item.id === conflictProjectId), "the conflict fixture project did not reach the server");
    assert(await syncPage.evaluate(`!serverSyncQueues.has(${JSON.stringify(conflictProjectId)})`), "the conflict fixture server queue did not settle");
  });
  await syncPage.evaluate(`(async () => { await serverSyncStateWriteQueue; serverSyncReady = false; state.hazards.push({ id: "LOCAL-DIVERGENCE", name: "Local divergence", category: "Test", description: "Offline" }); persistState(); await flushProjectRepository(activeWorkspaceId()); })()`);
  const registryBeforeRemoteEdit = await (await statefulSync.projectService.handle(new Request("http://localhost/api/projects"))).json();
  const rawRemote = registryBeforeRemoteEdit.workspaces.find(item => item.id === conflictProjectId);
  const remoteRecord = structuredClone(rawRemote); delete remoteRecord.revision;
  remoteRecord.data.hazards.push({ id: "REMOTE-DIVERGENCE", name: "Remote divergence", category: "Test", description: "Concurrent" });
  remoteRecord.updatedAt = new Date(Date.now() + 1000).toISOString();
  const remoteWrite = await statefulSync.projectService.handle(new Request(`http://localhost/api/projects/${encodeURIComponent(conflictProjectId)}`, {
    method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ baseRevision: rawRemote.revision, project: remoteRecord, collection: "workspaces" })
  }), conflictProjectId);
  assert(remoteWrite.status === 200, "the remote divergence fixture could not be committed");
  const remoteRevision = (await remoteWrite.json()).revision;
  await syncPage.send("Page.reload", { ignoreCache: true });
  await waitForApplication(syncPage);
  await retry(async () => assert(await syncPage.evaluate(`pendingProjectConflict?.source === "server"`), "divergent startup data did not raise a server conflict"));
  assert(await syncPage.evaluate(`serverRevisions.get(${JSON.stringify(conflictProjectId)}) !== ${JSON.stringify(remoteRevision)}`), "startup hydration adopted the remote revision as authority for divergent local data");
  pass("startup hydration conflicts on divergent local and remote data without borrowing the remote CAS revision");

  const browserErrors = pages.flatMap(page => page.errors.map(error => `${page.name}: ${error}`));
  assert(browserErrors.length === 0, `browser reported exceptions:\n${browserErrors.join("\n")}`);
  assert(failures.length === 0, `persistence regressions:\n${failures.join("\n")}`);
  console.log("All persistence browser tests passed.");
} finally {
  pages.forEach(page => page.close());
  browser.kill();
  server.stop(true);
  if (statefulSync) {
    statefulSync.server.stop(true);
    await unlink(statefulSync.storagePath).catch(() => undefined);
  }
}
