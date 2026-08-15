import { spawn } from "bun";
import { join } from "path";
import { buildApp } from "../scripts/build-app.ts";
import { resolveChromeDebugPort, resolveChromePath } from "../scripts/browser-environment.ts";
import { ProjectService } from "../services/project-service.ts";
import { routeProjectRequest } from "../server.js";

const root = join(import.meta.dir, "..");
const chrome = resolveChromePath();
if (!chrome) throw new Error("Chrome or Chromium was not found. Install it or set CHROME_PATH to the executable.");
const debugPort = resolveChromeDebugPort();
const profile = `/tmp/safeguard-chrome-${Date.now()}`;
const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".md": "text/markdown" };
const projectService = new ProjectService(`/tmp/asasbits-project-service-${Date.now()}.json`);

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
          const projectResponse = routeProjectRequest(request, projectService);
          if (projectResponse) return projectResponse;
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
  throw new Error(`Unable to reserve a browser-test server port after 20 attempts: ${lastError?.message || lastError}`);
}
const server = startTestServer();
const chromeArguments = [
  chrome,
  "--headless=new",
  "--disable-gpu",
  "--no-first-run",
  "--no-default-browser-check",
  "--remote-debugging-address=127.0.0.1",
  `--remote-debugging-port=${debugPort}`,
  `--user-data-dir=${profile}`
];
if (process.platform === "linux" && process.env.CI) {
  chromeArguments.push("--no-sandbox", "--disable-dev-shm-usage");
}
chromeArguments.push("about:blank");
const browser = spawn(chromeArguments, {
  stdout: "ignore",
  stderr: process.env.CI ? "inherit" : "ignore"
});

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const assert = (condition, message) => { if (!condition) throw new Error(message); };
async function retry(action, attempts = 40) {
  for (let i = 0; i < attempts; i++) {
    try { return await action(); } catch (error) { if (i === attempts - 1) throw error; await sleep(100); }
  }
}

let ws;
let sequence = 0;
const pending = new Map();
const browserErrors = [];
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const response = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text);
  return response.result.value;
}
const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
const fill = (selector, value) => evaluate(`(() => { const field = document.querySelector(${JSON.stringify(selector)}); if (field.isContentEditable) field.innerHTML = ${JSON.stringify(value)}; else field.value = ${JSON.stringify(value)}; field.dispatchEvent(new Event("input", { bubbles: true })); field.dispatchEvent(new Event("change", { bubbles: true })); })()`);
const isOpen = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).open`);
const count = selector => evaluate(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
function test(name, action) {
  if (process.env.BROWSER_TEST_FILTER && !name.toLowerCase().includes(process.env.BROWSER_TEST_FILTER.toLowerCase())) return Promise.resolve();
  return action().then(() => console.log(`PASS ${name}`));
}

await buildApp();

try {
  const tabs = await retry(async () => {
    const response = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
    if (!response.ok) throw new Error("Chrome DevTools endpoint is not ready");
    return response.json();
  }, process.env.CI ? 600 : 200);
  const page = tabs.find(tab => tab.type === "page" && !tab.url.startsWith("chrome-extension://"));
  assert(page, "Chrome did not expose a test page");
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = event => {
    const message = JSON.parse(event.data);
    if (message.method === "Runtime.exceptionThrown") browserErrors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
    if (!message.id) return;
    const handler = pending.get(message.id);
    if (!handler) return;
    pending.delete(message.id);
    message.error ? handler.reject(new Error(message.error.message)) : handler.resolve(message.result);
  };
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Page.navigate", { url: `http://127.0.0.1:${server.port}` });
  await retry(async () => { assert(await evaluate("document.readyState") === "complete", "page did not load"); });
  await evaluate(`localStorage.clear(); location.reload()`);
  await retry(async () => {
    assert(await count("#metrics .metric") === 4, "app did not render");
    assert(await evaluate(`repositoryHydrated && !document.querySelector("main").inert`), "app storage did not finish hydrating");
  });
  await evaluate(`window.alert = message => window.__lastAlert = message; window.confirm = () => true;`);

  await test("AsasBits Studio branding appears in the app and browser tab", async () => {
    assert(await evaluate(`document.querySelector(".brand strong").textContent`) === "AsasBits Studio", "sidebar branding is incorrect");
    assert(await evaluate(`document.querySelector(".brand span").textContent`) === "Foundations for dependable systems", "brand meaning is not visible in the sidebar");
    assert(await evaluate(`document.title.endsWith("| AsasBits Studio")`), "browser tab title is incorrect");
    await evaluate(`document.querySelector("#help-btn").click()`);
    assert(await evaluate(`document.querySelector("#help-dialog").textContent.includes("foundation or basis")`), "brand meaning is missing from in-app help");
    await evaluate(`document.querySelector("#help-dialog [data-close-dialog]").click()`);
  });

  await test("legacy Praxis project envelopes remain readable", async () => {
    assert(await evaluate(`parseProject(JSON.stringify({ format: "praxis-studio-workspace", workspace: { id: "legacy-brand", name: "Legacy brand project", data: structuredClone(state) } })).name`) === "Legacy brand project", "legacy Praxis project format is not supported");
  });

  await test("application shell has unique identifiers and navigation routes", async () => {
    const duplicates = await evaluate(`(() => {
      const repeated = values => [...new Set(values.filter((value, index) => values.indexOf(value) !== index))];
      return {
        ids: repeated([...document.querySelectorAll("[id]")].map(element => element.id)),
        routes: repeated([...document.querySelectorAll("#main-nav [data-view]")].map(element => element.dataset.view + ":" + (element.dataset.featureInstance || "global")))
      };
    })()`);
    assert(!duplicates.ids.length, `duplicate element IDs found: ${duplicates.ids.join(", ")}`);
    assert(!duplicates.routes.length, `duplicate navigation routes found: ${duplicates.routes.join(", ")}`);
    assert(await evaluate(`FEATURES.every(feature => document.querySelector(["overview", "workflow"].includes(feature.id) ? '#main-nav [data-primary-view="' + feature.id + '"]' : '#main-nav [data-create-feature="' + feature.id + '"]'))`), "navigation does not expose the feature registry");
    assert(await evaluate(`document.querySelectorAll('#main-nav .feature-instances [data-view="notepad"]').length === state.featureInstances.filter(item => item.featureId === "notepad").length`), "Engineering notes instances are not represented exactly once in All features");
    assert(await count("#notepad-view") === 1, "Engineering notes view appears more than once");
  });

  await test("workflow navigation collapses, guides, and adapts to mobile", async () => {
    assert(await evaluate(`document.querySelectorAll("#main-nav .nav-stage").length === state.workflow.phases.length`), "navigation stages do not follow the project workflow");
    assert(await evaluate(`document.querySelector("#recent-features-title").textContent === "Recently Visited Features"`), "recent features navigation is missing");
    assert(await evaluate(`document.querySelector("#page-title").textContent === "Project overview"`), "page title is not meaningful");
    assert(await evaluate(`document.querySelector("#page-purpose").textContent.trim().length > 20`), "page purpose is missing");
    await click("#sidebar-collapse");
    assert(await evaluate(`document.body.classList.contains("nav-collapsed")`), "navigation did not collapse");
    assert(await evaluate(`localStorage.getItem(NAV_COLLAPSED_KEY) === "true"`), "collapsed preference was not persisted");
    await click("#sidebar-collapse");
    assert(!await evaluate(`document.body.classList.contains("nav-collapsed")`), "navigation did not expand");
    await send("Emulation.setDeviceMetricsOverride", { width: 700, height: 1000, deviceScaleFactor: 1, mobile: false });
    assert(await evaluate(`getComputedStyle(document.querySelector("#mobile-nav-toggle")).display !== "none"`), "mobile navigation trigger is not visible");
    await click("#mobile-nav-toggle");
    assert(await evaluate(`document.body.classList.contains("mobile-nav-open") && !document.querySelector("#sidebar-scrim").hidden`), "mobile navigation drawer did not open");
    await click("#sidebar-scrim");
    assert(!await evaluate(`document.body.classList.contains("mobile-nav-open")`), "mobile navigation drawer did not close");
    await send("Emulation.clearDeviceMetricsOverride");
  });

  await test("Recently Visited Features tracks and reopens work across phases", async () => {
    const targets = await evaluate(`(() => state.workflow.phases.flatMap(phase => (phase.featureInstanceIds || []).map(instanceId => { const instance = featureInstanceById(instanceId); return { phaseId: phase.id, phaseName: phase.name, instanceId, featureId: instance.featureId, instanceName: instance.name }; })).filter((item, index, all) => all.findIndex(other => other.instanceId === item.instanceId) === index).slice(0, 2))()`);
    assert(targets.length === 2, "project does not expose two feature instances for recent history");
    await click(`#main-nav .nav-stage [data-phase-id="${targets[0].phaseId}"][data-feature-instance="${targets[0].instanceId}"]`);
    await click(`#main-nav .nav-stage [data-phase-id="${targets[1].phaseId}"][data-feature-instance="${targets[1].instanceId}"]`);
    const recent = await evaluate(`state.workflow.recentFeatures.slice(0, 2)`);
    assert(recent[0].featureInstanceId === targets[1].instanceId && recent[1].featureInstanceId === targets[0].instanceId, "recent features are not ordered by latest visit");
    assert(recent[0].phaseId === targets[1].phaseId, "recent feature did not retain its phase context");
    assert(await evaluate(`document.querySelector('.recent-feature').dataset.featureInstance`) === targets[1].instanceId, "recent feature list does not show the latest feature first");
    await click('[data-primary-view="overview"]');
    await click(".recent-features > summary");
    await click(`.recent-feature[data-feature-instance="${targets[1].instanceId}"]`);
    assert(await evaluate(`document.querySelector("#${targets[1].featureId}-view").classList.contains("active")`), "recent navigation did not reopen the feature");
    assert(await evaluate(`activeFeatureInstance(${JSON.stringify(targets[1].featureId)}).id`) === targets[1].instanceId, "recent navigation reopened the wrong feature instance");
    assert(await evaluate(`state.workflow.recentFeatures[0].visitCount`) >= 2, "recent navigation did not track visit frequency");
  });

  await test("workspace manager creates, switches, and isolates local projects", async () => {
    const original = await evaluate(`document.querySelector("#workspace-select").value`);
    await evaluate(`createWorkspace("Warehouse AMR project")`);
    await retry(async () => {
      const createdWorkspaceState = JSON.parse(await evaluate(`JSON.stringify({ options: [...document.querySelectorAll("#workspace-select option")].map(option => ({ value: option.value, name: option.textContent })), registry: workspaceRegistry.workspaces.map(workspace => ({ id: workspace.id, name: workspace.name })), tabs: tabWorkspaceIds(), active: activeWorkspaceId(), conflict: pendingProjectConflict?.projectId || "" })`));
      assert(createdWorkspaceState.options.length === 2 && createdWorkspaceState.options.some(option => option.name === "Warehouse AMR project"), `workspace was not created: ${JSON.stringify(createdWorkspaceState)}`);
    });
    assert(await evaluate(`document.querySelector("#workspace-select").selectedOptions[0].textContent`) === "Warehouse AMR project", "new workspace did not become active");
    assert(await evaluate(`state.components.length`) === 0, "new workspace did not start with blank architecture");
    assert(await count("#hazards-grid .catalog-card") === 0, "new workspace did not start with blank hazard catalogue");
    await evaluate(`state.hazards.push({ id: "H-ISOLATED", name: "Isolated workspace hazard", category: "Operational", description: "Test-only project data" }); save();`);
    await fill("#workspace-select", original);
    await retry(async () => assert(!await evaluate(`document.querySelector("#hazards-grid").textContent.includes("H-ISOLATED")`), "workspace state leaked into original project"));
    const second = await evaluate(`[...document.querySelectorAll("#workspace-select option")].find(x => x.textContent === "Warehouse AMR project").value`);
    await fill("#workspace-select", second);
    await retry(async () => assert(await evaluate(`document.querySelector("#hazards-grid").textContent.includes("H-ISOLATED")`), "workspace switch did not restore project data"));
    await fill("#workspace-select", original);
  });

  await test("File > New creates and activates a blank named workspace", async () => {
    const original = await evaluate(`document.querySelector("#workspace-select").value`);
    const before = await count("#workspace-select option");
    await evaluate(`(() => {
      window.__workspaceWrites = [];
      window.__artifactWrites = [];
      const writable = (name, collection) => ({ write: async content => collection.push({ name, content }), close: async () => {} });
      const directory = {
        name: "Packaging Workspace",
        queryPermission: async () => "granted",
        getFileHandle: async name => ({ createWritable: async () => writable(name, window.__workspaceWrites) }),
        getDirectoryHandle: async name => ({
          name,
          getFileHandle: async fileName => ({ createWritable: async () => writable(fileName, window.__artifactWrites) })
        })
      };
      window.showDirectoryPicker = async () => directory;
      storeDirectoryHandle = async (workspaceId, handle) => { directoryHandles.set(workspaceId, handle); };
    })()`);
    await click("#workspace-menu-btn");
    await click("#new-workspace-btn");
    assert(await isOpen("#new-project-dialog"), "New did not open the project wizard");
    await fill('#new-project-form [name="name"]', "Packaging line project");
    await fill('#new-project-form [name="description"]', "Safety lifecycle for a packaging line.");
    await fill('#new-project-form [name="owner"]', "Packaging safety team");
    await evaluate(`document.querySelector('#new-project-form [name="storage"][value="folder"]').click()`);
    await click("#new-project-form .primary");
    await retry(async () => { assert(await evaluate(`window.__workspaceWrites.length`) === 1, "New did not create the project file"); });
    assert(await count("#workspace-select option") === before + 1, "New did not create a workspace");
    assert((await evaluate(`document.querySelector("#workspace-select").selectedOptions[0].textContent`)).includes("Packaging line project"), "New workspace did not become active");
    assert(await evaluate(`activeWorkspace().storage.directoryName`) === "Packaging Workspace", "New did not retain the workspace folder");
    assert(await evaluate(`activeWorkspace().description`) === "Safety lifecycle for a packaging line.", "New did not persist the user-provided project description");
    assert(await evaluate(`window.__workspaceWrites[0].name`) === "packaging-line-project.asasbits.json", "New created the wrong project file");
    assert(await evaluate(`state.components.length`) === 0, "New workspace did not start blank");
    assert(await count("#hazards-grid .catalog-card") === 0, "New workspace inherited hazard data");
    await fill("#workspace-select", original);
  });

  await test("Save As relocates a project and Save Artifact writes project data inside its workspace", async () => {
    const original = await evaluate(`document.querySelector("#workspace-select").value`);
    const packaging = await evaluate(`[...document.querySelectorAll("#workspace-select option")].find(option => option.textContent.includes("Packaging line project")).value`);
    await fill("#workspace-select", packaging);
    await evaluate(`(() => {
      window.prompt = (_message, value) => value || "Packaging line project";
      const relocated = {
        name: "Reviewed Projects",
        queryPermission: async () => "granted",
        getFileHandle: async name => ({ createWritable: async () => ({ write: async content => window.__workspaceWrites.push({ name, content }), close: async () => {} }) }),
        getDirectoryHandle: async name => ({
          name,
          getFileHandle: async fileName => ({ createWritable: async () => ({ write: async content => window.__artifactWrites.push({ name: fileName, content }), close: async () => {} }) })
        })
      };
      window.showDirectoryPicker = async () => relocated;
    })()`);
    await click("#workspace-menu-btn");
    await click("#save-as-btn");
    await retry(async () => { assert(await evaluate(`activeWorkspace().storage.directoryName`) === "Reviewed Projects", "Save As did not relocate the project workspace"); });
    await click("#workspace-menu-btn");
    await click("#save-artifact-btn");
    await fill("#save-artifact-kind", "hazards");
    await fill("#save-artifact-file-name", "reviewed-hazards.json");
    await click("#save-artifact-form .primary");
    await retry(async () => { assert(await evaluate(`window.__artifactWrites.some(item => item.name === "reviewed-hazards.json")`), "Save Artifact did not write project data into the artifacts folder"); });
    assert(await evaluate(`Array.isArray(JSON.parse(window.__artifactWrites.find(item => item.name === "reviewed-hazards.json").content))`), "saved project artifact does not contain structured JSON");
    await fill("#workspace-select", original);
    await evaluate(`(() => {
      const project = workspaceRegistry.workspaces.find(workspace => workspace.name === "Packaging line project");
      workspaceRegistry.workspaces = workspaceRegistry.workspaces.filter(workspace => workspace.id !== project?.id);
      if (project) setTabWorkspaceIds(tabWorkspaceIds().filter(id => id !== project.id));
      persistRegistry();
      renderWorkspaceControls();
    })()`);
  });

  await test("Open restores a project from its workspace directory", async () => {
    const original = await evaluate(`document.querySelector("#workspace-select").value`);
    await evaluate(`(() => {
      const envelope = projectEnvelope();
      delete envelope.workspace.id;
      envelope.workspace.name = "Reopened directory project";
      const text = JSON.stringify(envelope);
      const projectHandle = { kind: "file", name: "reopened-directory-project.asasbits.json", getFile: async () => new File([text], "reopened-directory-project.asasbits.json", { type: "application/json" }) };
      const directory = {
        name: "Existing Workspace",
        queryPermission: async () => "granted",
        values: async function* () { yield projectHandle; },
        getFileHandle: async () => projectHandle
      };
      window.showDirectoryPicker = async () => directory;
      storeDirectoryHandle = async (workspaceId, handle) => { directoryHandles.set(workspaceId, handle); };
    })()`);
    await click("#workspace-menu-btn");
    await click("#import-workspace-btn");
    await retry(async () => {
      assert(await evaluate(`activeWorkspace().name`) === "Reopened directory project", "Open did not activate the project found in the workspace");
      assert(await evaluate(`activeWorkspace().storage?.directoryName`) === "Existing Workspace", "Open did not finish binding the restored project to its workspace folder");
    });
    assert(await evaluate(`activeWorkspace().storage.directoryName`) === "Existing Workspace", "Open did not bind the restored project to its workspace folder");
    await fill("#workspace-select", original);
    await evaluate(`(() => {
      const project = workspaceRegistry.workspaces.find(workspace => workspace.name === "Reopened directory project");
      workspaceRegistry.workspaces = workspaceRegistry.workspaces.filter(workspace => workspace.id !== project?.id);
      if (project) setTabWorkspaceIds(tabWorkspaceIds().filter(id => id !== project.id));
      persistRegistry(); renderWorkspaceControls();
    })()`);
  });

  await test("projects can open in independent browser tabs", async () => {
    await evaluate(`window.open = (url, target, features) => { window.__openedTab = { url: String(url), target, features }; };`);
    const activeId = await evaluate(`document.querySelector("#workspace-select").value`);
    await click("#workspace-menu-btn");
    await click("#open-workspace-tab-btn");
    const opened = await evaluate(`window.__openedTab`);
    assert(new URL(opened.url).searchParams.get("workspace") === activeId, "new tab URL did not preserve the active project");
    assert(opened.target === "_blank" && opened.features.includes("noopener"), "project did not open in an isolated browser tab");
    assert(await evaluate(`sessionStorage.getItem("safeguard-active-workspace-v1")`) === activeId, "active project is not stored per tab");
  });

  await test("close workspace affects only the current tab and allows reopening", async () => {
    const before = await count("#workspace-select option");
    const globalBefore = await evaluate(`workspaceRegistry.workspaces.length`);
    const closedId = await evaluate(`document.querySelector("#workspace-select").value`);
    const closedName = await evaluate(`document.querySelector("#workspace-select").selectedOptions[0].textContent`);
    await click("#workspace-menu-btn");
    await click("#close-workspace-btn");
    assert(await count("#workspace-select option") === before - 1, "close workspace did not remove the project from the switcher");
    assert(await evaluate(`workspaceRegistry.workspaces.length`) === globalBefore, "close workspace removed the project from the shared registry");
    assert(!await evaluate(`JSON.parse(sessionStorage.getItem("asasbits-open-workspaces-v1")).includes(${JSON.stringify(closedId)})`), "closed project remains open in the current tab");
    assert(await evaluate(`workspaceRegistry.workspaces.some(workspace => workspace.id === ${JSON.stringify(closedId)})`), "closed project is unavailable to other tabs");
    await evaluate(`openProject({ name: ${JSON.stringify(closedName)}, data: blankWorkspace() })`);
    assert(await count("#workspace-select option") === before, "reopening a closed project did not restore it");
    assert(await evaluate(`document.querySelector("#workspace-select").selectedOptions[0].textContent`) === closedName, "reopened project did not become active");
  });

  await test("project service mirrors the browser workspace registry", async () => {
    const registry = await retry(async () => {
      const response = await fetch(`http://127.0.0.1:${server.port}/api/projects`);
      assert(response.ok, "project service GET failed");
      const data = await response.json();
      assert(data.workspaces.some(workspace => workspace.name === "Warehouse AMR project"), "project service has not received browser projects");
      return data;
    });
    assert(registry.version === 3, "project service registry version is missing");
  });

  await test("workspace manager rejects duplicate project names", async () => {
    const before = await count("#workspace-select option");
    await evaluate(`try { createWorkspace("warehouse amr PROJECT"); } catch (error) { window.__lastAlert = error.message; }`);
    assert(await count("#workspace-select option") === before, "case-insensitive duplicate project name was created");
    assert(await evaluate(`window.__lastAlert.includes('Project name "warehouse amr PROJECT" already exists')`), "duplicate project name did not report a useful error");
  });

  await test("professional application actions are grouped in accessible menus", async () => {
    assert(await evaluate(`document.querySelector("#workspace-menu-btn").textContent`) === "File", "file menu has the wrong label");
    assert(await evaluate(`document.querySelector("#project-menu-btn").textContent`) === "Project", "project menu has the wrong label");
    assert(await evaluate(`document.querySelector("#guide-menu-btn").textContent`) === "Guide", "guide menu has the wrong label");
    assert(await evaluate(`document.querySelector("#workspace-menu").hidden`), "file menu should start closed");
    await click("#workspace-menu-btn");
    assert(!await evaluate(`document.querySelector("#workspace-menu").hidden`), "file menu did not open");
    assert(await evaluate(`[...document.querySelectorAll("#workspace-menu button span")].map(item => item.textContent).join(",")`) === "New Project…,Open Project…,Recent Projects,Save,Save As…,Save Checkpoint…,Version History…,Export Project,Save Artifact…,Open in New Tab,Close Tab", "file menu does not contain the project actions");
    await evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`);
    assert(await evaluate(`document.querySelector("#workspace-menu").hidden`), "Escape did not close the file menu");
    await click("#guide-menu-btn");
    await click('#guide-menu [data-guide="maintainer"]');
    assert(await isOpen("#help-dialog"), "Maintainer handbook did not open from the Guide menu");
    assert(await evaluate(`document.querySelector("#guide-title").textContent`) === "Maintain the application without AI", "Maintainer guide article has the wrong title");
    assert(await evaluate(`document.querySelector('#guide-content a[href="docs/MAINTAINER-HANDBOOK.md"]')?.target`) === "_blank", "Maintainer guide does not link to the handbook");
    await click("#help-dialog [data-close-dialog]");
  });

  await test("project identity, checkpoints, command search, and contextual guide persist", async () => {
    await click("#hero-edit-project-btn");
    await fill('#project-details-form [name="description"]', "User-managed safety project identity.");
    await fill('#project-details-form [name="owner"]', "System assurance");
    await fill('#project-details-form [name="status"]', "Active");
    await click("#project-details-form .primary");
    assert(await evaluate(`activeWorkspace().description`) === "User-managed safety project identity.", "project description did not persist");
    assert(await evaluate(`projectEnvelope().workspace.owner`) === "System assurance", "portable envelope omitted the project owner");
    assert(await evaluate(`document.querySelector("#project-hero-status").textContent`) === "Active", "overview hero did not render project status");
    const hazardsBefore = await evaluate(`state.hazards.length`);
    await evaluate(`saveCheckpoint("Before smoke change", "Focused restore test"); state.hazards.push({ id: "H-TEMP-CHECKPOINT", name: "Temporary", category: "Test", description: "Restore removes this" }); persistState();`);
    await evaluate(`renderVersionHistory(); document.querySelector("#version-history-dialog").showModal()`);
    await click('#version-history-list [data-restore-checkpoint]');
    assert(await evaluate(`state.hazards.length`) === hazardsBefore, "checkpoint restore did not restore the engineering snapshot");
    assert(await evaluate(`activeWorkspace().checkpoints.some(item => item.title === "Before restore")`), "checkpoint restore did not create a recovery checkpoint");
    await evaluate(`document.querySelector("#version-history-dialog").close()`);
    await evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true }))`);
    assert(await isOpen("#command-palette-dialog"), "Ctrl/Cmd+K did not open command search");
    await fill("#command-search", "architecture");
    await evaluate(`document.querySelector("#command-search").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))`);
    assert(await evaluate(`activeView()`) === "architecture", "command search did not navigate to the selected feature");
    await evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "F1", bubbles: true }))`);
    assert(await isOpen("#help-dialog"), "F1 did not open contextual guidance");
    assert(await evaluate(`document.querySelector("#guide-title").textContent`) === "Define system architecture", "contextual guide did not route to the active feature");
    await click("#help-dialog [data-close-dialog]");
    assert(await evaluate(`(() => { const migrated = normalizeWorkspaceRecord({ name: "Legacy", data: blankWorkspace() }); return migrated.description === "" && migrated.owner === ""; })()`), "legacy metadata migration invented project identity");
  });

  await test("save preserves current UML DSL editor changes", async () => {
    await click('[data-view="architecture"]');
    const existingSource = await evaluate(`document.querySelector("#plantuml-source").value`);
    await fill("#plantuml-source", existingSource.includes("@enduml")
      ? existingSource.replace(/\n@enduml\s*$/i, "\n' Explicit save test\n@enduml")
      : existingSource.replace(/\n}\s*$/, "\n  # Explicit save test\n}"));
    await evaluate(`(() => {
      window.prompt = (_message, value) => value || "Untitled safety project";
      const saveDirectory = {
        name: "Cobot Workspace",
        queryPermission: async () => "granted",
        getFileHandle: async name => ({ createWritable: async () => ({ write: async content => window.__workspaceWrites.push({ name, content }), close: async () => {} }) })
      };
      window.showDirectoryPicker = async () => saveDirectory;
      storeDirectoryHandle = async (workspaceId, handle) => { directoryHandles.set(workspaceId, handle); };
    })()`);
    const writesBefore = await evaluate(`window.__workspaceWrites.length`);
    await click("#export-btn");
    await retry(async () => { assert(await evaluate(`window.__workspaceWrites.length`) === writesBefore + 1, `Save did not write the project file: ${await evaluate(`window.__lastAlert || activeWorkspace().storage?.directoryName || "no status"`)}`); });
    assert(await evaluate(`JSON.parse(localStorage.getItem("safeguard-workspaces-v1")).workspaces.find(workspace => workspace.id === sessionStorage.getItem("safeguard-active-workspace-v1")).data.architecture.diagrams[0].source.includes("Explicit save test")`), "save did not preserve UML DSL editor text");
    assert(await evaluate(`JSON.parse(window.__workspaceWrites.at(-1).content).workspace.data.architecture.diagrams[0].source.includes("Explicit save test")`), "workspace project file did not preserve UML DSL editor text");
  });

  await test("projects must be archived before permanent deletion and keep a blank fallback", async () => {
    await evaluate(`createWorkspace("Delete me")`);
    const before = await count("#workspace-select option");
    await click("#archive-project-btn");
    assert(await count("#workspace-select option") === before - 1, "workspace was not deleted");
    assert(await evaluate(`workspaceRegistry.archivedWorkspaces.some(item => item.name === "Delete me")`), "archived workspace is not recoverable");
    await evaluate(`renderArchives(); document.querySelector("#archives-dialog").showModal()`);
    await click('#archives-list [data-delete-archive]');
    await retry(async () => { assert(!await evaluate(`workspaceRegistry.archivedWorkspaces.some(item => item.name === "Delete me")`), "permanently deleted archive remains stored"); });
    await evaluate(`document.querySelector("#archives-dialog").close()`);
    await evaluate(`window.__workspaceSnapshot = structuredClone(workspaceRegistry); workspaceRegistry.workspaces = [activeWorkspace()]; persistRegistry();`);
    await click("#archive-project-btn");
    assert(await count("#workspace-select option") === 1, "archiving the final workspace did not create a blank fallback");
    assert(await evaluate(`document.querySelector("#workspace-select").selectedOptions[0].textContent`) === "Untitled workspace", "blank fallback workspace is missing");
    assert(await evaluate(`state.components.length`) === 0, `blank fallback workspace contains architecture data: ${await evaluate(`JSON.stringify({ components: state.components, workspaces: workspaceRegistry.workspaces.map(item => item.name) })`)}`);
    await evaluate(`workspaceRegistry = structuredClone(window.__workspaceSnapshot); persistRegistry(); switchWorkspace(workspaceRegistry.workspaces[0].id);`);
  });

  await test("portable JSON workspace file opens as a new project", async () => {
    const before = await count("#workspace-select option");
    await evaluate(`(() => {
      const envelope = projectEnvelope();
      delete envelope.workspace.id;
      envelope.workspace.name = "Imported AMR project";
      envelope.workspace.data.hazards.push({ id: "H-IMPORTED", name: "Imported JSON hazard", category: "Operational", description: "Portable project test" });
      const file = new File([JSON.stringify(envelope)], "imported.asasbits.json", { type: "application/json" });
      const transfer = new DataTransfer(); transfer.items.add(file);
      const input = document.querySelector("#workspace-file-input"); input.files = transfer.files; input.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
    await retry(async () => { assert(await count("#workspace-select option") === before + 1, "JSON workspace was not imported"); });
    assert(await evaluate(`document.querySelector("#workspace-select").selectedOptions[0].textContent`) === "Imported AMR project", "imported workspace did not become active");
    assert(await evaluate(`document.querySelector("#hazards-grid").textContent.includes("H-IMPORTED")`), "imported workspace data is missing");
  });

  await test("robotic cell training project is a complete importable workspace", async () => {
    const summary = await evaluate(`(async () => {
      const project = parseProject(await (await fetch("/training/examples/palletizing-cell.asasbits.json")).text());
      return {
        name: project.name,
        phases: project.data.workflow.phases.length,
        activities: project.data.workflow.activities.length,
        components: project.data.components.length,
        situations: project.data.situations.length,
        hazards: project.data.hazards.length,
        requirements: project.data.requirements.length,
        sil: project.data.silAssessments.length,
        fmea: project.data.fmea.length,
        fmeda: project.data.fmeda.rows.length,
        noteTables: (project.data.notepad.html.match(/<table/g) || []).length,
        noteLinks: (project.data.notepad.html.match(/data-notepad-artifact/g) || []).length,
        brainstormRows: project.data.notepad.brainstormRows.length,
        tests: project.data.assurance.tests.length,
        changes: project.data.assurance.changes.length,
        claims: project.data.assurance.claims.length
      };
    })()`);
    assert(summary.name === "Palletizing Cell Training Project", "training project name is incorrect");
    assert(summary.phases >= 6 && summary.activities >= 12, "training project workflow is incomplete");
    assert(summary.components >= 12 && summary.situations >= 8 && summary.hazards >= 8, "training project system context is incomplete");
    assert(summary.requirements >= 7 && summary.sil >= 3 && summary.fmea >= 6 && summary.fmeda >= 5, "training project analyses are incomplete");
    assert(summary.noteTables >= 1 && summary.noteLinks >= 2, "training project Engineering notes exercise is incomplete");
    assert(summary.brainstormRows >= 1, "training project has no analysis draft to clean and import");
    assert(summary.tests >= 2 && summary.changes >= 1 && summary.claims >= 1, "training project lifecycle assurance exercises are incomplete");
  });

  await test("EN 50126 railway RAMS training project is complete and importable", async () => {
    const summary = await evaluate(`(async () => {
      const project = parseProject(await (await fetch("/training/examples/metro-psd-rams.asasbits.json")).text());
      return {
        name: project.name,
        phases: project.data.workflow.phases.length,
        activities: project.data.workflow.activities.length,
        components: project.data.components.length,
        situations: project.data.situations.length,
        hazards: project.data.hazards.length,
        requirements: project.data.requirements.length,
        fmea: project.data.fmea.length,
        noteTables: (project.data.notepad.html.match(/<table/g) || []).length,
        noteLinks: (project.data.notepad.html.match(/data-notepad-artifact/g) || []).length,
        brainstormRows: project.data.notepad.brainstormRows.length,
        tests: project.data.assurance.tests.length,
        ram: project.data.assurance.ram.length,
        interfaces: project.data.assurance.interfaces.length
      };
    })()`);
    assert(summary.name === "Metro PSD EN 50126 Training", "railway training project name is incorrect");
    assert(summary.phases === 12 && summary.activities === 12, "railway RAMS lifecycle is incomplete");
    assert(summary.components >= 12 && summary.situations >= 8, "railway system definition is incomplete");
    assert(summary.hazards >= 8 && summary.requirements >= 8 && summary.fmea >= 5, "railway RAMS analyses are incomplete");
    assert(summary.noteTables >= 1 && summary.noteLinks >= 3 && summary.brainstormRows >= 1, "railway training exercises are incomplete");
    assert(summary.tests >= 2 && summary.ram >= 2 && summary.interfaces >= 1, "railway lifecycle assurance exercises are incomplete");
  });

  await test("portable JSON import activates an existing project without duplicating it", async () => {
    const before = await count("#workspace-select option");
    await evaluate(`(() => {
      const envelope = projectEnvelope();
      envelope.workspace.name = "imported amr PROJECT";
      const file = new File([JSON.stringify(envelope)], "duplicate-project-name.asasbits.json", { type: "application/json" });
      const transfer = new DataTransfer(); transfer.items.add(file);
      const input = document.querySelector("#workspace-file-input"); input.files = transfer.files; input.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
    await retry(async () => { assert(await evaluate(`window.__lastAlert.includes("already open")`), "existing imported project did not report that it was already open"); });
    assert(await count("#workspace-select option") === before, "existing imported project was duplicated");
  });

  await test("portable JSON import rejects invalid typed values", async () => {
    const before = await count("#workspace-select option");
    await evaluate(`(() => {
      const envelope = projectEnvelope();
      envelope.workspace.name = "Invalid imported project";
      envelope.workspace.data.quantitative.components[0] ??= { id: crypto.randomUUID(), component: "TEST", role: "Validation test", lambdaTotal: 1e-6, dangerousFraction: 0.5, diagnosticCoverage: 0.9, proofTestHours: 8760, channels: 1, beta: 0.05 };
      envelope.workspace.data.quantitative.components[0].diagnosticCoverage = 2;
      const file = new File([JSON.stringify(envelope)], "invalid.asasbits.json", { type: "application/json" });
      const transfer = new DataTransfer(); transfer.items.add(file);
      const input = document.querySelector("#workspace-file-input"); input.files = transfer.files; input.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
    await retry(async () => { assert(await evaluate(`window.__lastAlert.includes("Diagnostic coverage")`), "invalid JSON did not report diagnostic-coverage error"); });
    assert(await count("#workspace-select option") === before, "invalid JSON workspace was imported");
  });

  await test("portable JSON import rejects duplicate identifiers", async () => {
    const before = await count("#workspace-select option");
    await evaluate(`(() => {
      const envelope = projectEnvelope();
      envelope.workspace.name = "Duplicate-ID imported project";
      envelope.workspace.data.hazards.push({ ...envelope.workspace.data.hazards[0], id: envelope.workspace.data.hazards[0].id.toLowerCase() });
      const file = new File([JSON.stringify(envelope)], "duplicate-id.asasbits.json", { type: "application/json" });
      const transfer = new DataTransfer(); transfer.items.add(file);
      const input = document.querySelector("#workspace-file-input"); input.files = transfer.files; input.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
    await retry(async () => { assert(await evaluate(`window.__lastAlert.includes("Hazard identifier") && window.__lastAlert.includes("duplicated")`), "duplicate JSON identifier did not report a useful error"); });
    assert(await count("#workspace-select option") === before, "workspace with duplicate identifiers was imported");
  });

  await test("help option explains appropriate input values", async () => {
    await click("#help-btn");
    assert(await isOpen("#help-dialog"), "help dialog did not open");
    assert(await evaluate(`document.querySelector("#help-dialog").textContent.includes("Fractions, diagnostic coverage, and beta factors")`), "numeric input guidance is missing");
    await click("#help-dialog .dialog-actions .primary");
    assert(!await isOpen("#help-dialog"), "help dialog did not close");
  });

  await test("navigation buttons switch all application views", async () => {
    for (const view of ["notepad", "workflow", "fmea", "fmeda", "fault-tree", "hara", "sil", "quantitative", "hazards", "situations", "requirements", "architecture", "overview"]) {
      await click(["workflow", "overview"].includes(view) ? `[data-primary-view="${view}"]` : `#main-nav .feature-instances [data-view="${view}"]`);
      assert(await evaluate(`document.querySelector("#${view}-view").classList.contains("active")`), `${view} view did not activate`);
      assert(await evaluate(`document.querySelector("#add-fmea-row-btn").hidden`) === (view !== "fmea"), `Add FMEA row visibility was incorrect in ${view} view`);
    }
    assert(await evaluate(`!document.querySelector('#training-view') && !FEATURES.some(feature => feature.id === "training")`), "redundant guided workflow remains registered");
  });

  await test("browser back and forward restore views and workspaces in the same tab", async () => {
    const originalWorkspace = await evaluate(`document.querySelector("#workspace-select").value`);
    await click('[data-view="architecture"]');
    await evaluate(`showView("fmea")`);
    assert(await evaluate(`new URL(location.href).searchParams.get("view")`) === "fmea", "active view was not written to the URL");
    await evaluate(`history.back()`);
    await retry(async () => { assert(await evaluate(`document.querySelector("#architecture-view").classList.contains("active")`), "Back did not restore the previous view"); });
    await evaluate(`history.forward()`);
    await retry(async () => { assert(await evaluate(`document.querySelector("#fmea-view").classList.contains("active")`), "Forward did not restore the next view"); });

    await evaluate(`createWorkspace("Browser history project")`);
    const historyWorkspace = await evaluate(`document.querySelector("#workspace-select").value`);
    assert(historyWorkspace !== originalWorkspace, "history test workspace was not created");
    await evaluate(`history.back()`);
    await retry(async () => { assert(await evaluate(`document.querySelector("#workspace-select").value`) === originalWorkspace, "Back did not restore the previous workspace"); });
    assert(await evaluate(`document.querySelector("#fmea-view").classList.contains("active")`), "workspace Back navigation did not preserve the active view");
    await evaluate(`history.forward()`);
    await retry(async () => { assert(await evaluate(`document.querySelector("#workspace-select").value`) === historyWorkspace, "Forward did not restore the next workspace"); });
    await evaluate(`history.back()`);
    await retry(async () => { assert(await evaluate(`document.querySelector("#workspace-select").value`) === originalWorkspace, "history test did not restore its original workspace"); });
  });

  await test("engineering notes provides paginated rich editing, raw capture, palettes, and durable transitions", async () => {
    await click('[data-view="notepad"]');
    assert(["", "Saved locally"].includes(await evaluate(`document.querySelector("#notepad-save-status").textContent`)), "notes did not begin in a saved state");
    assert(await count('#notepad-toolbar [role="group"][aria-label]') >= 6, "notes toolbar groups are not exposed accessibly");
    assert(await evaluate(`document.querySelector('#notepad-toolbar [data-note-command="undo"]').getAttribute("aria-label")`) === "Undo", "glyph-only notes controls are missing accessible names");
    await evaluate(`engineeringNotesEditor.editor.commands.setContent({ type: "doc", content: [{ type: "page", attrs: { id: crypto.randomUUID() }, content: [{ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Review notes" }] }, { type: "paragraph", content: [{ type: "text", text: "Raw force calculation" }] }] }] })`);
    await click("#notepad-save-btn");
    assert(await evaluate(`JSON.stringify(state.notepad.document).includes("Raw force calculation")`), "canonical note JSON was not saved");
    assert(await evaluate(`document.querySelector("#brainstorm-status").textContent.includes("Use this table")`), "saving notes overwrote brainstorming guidance");

    await evaluate(`engineeringNotesEditor.editor.commands.selectAll()`);
    await fill("#notepad-font-size", "18");
    await fill("#notepad-font-family", "Georgia");
    await click('#notepad-toolbar [data-note-command="align"][data-value="center"]');
    await click('#notepad-text-palette [data-color="#B42318"]');
    assert(await evaluate(`JSON.stringify(engineeringNotesEditor.editor.getJSON()).includes("18pt")`), "point-size formatting was not applied");
    assert(await evaluate(`JSON.stringify(engineeringNotesEditor.editor.getJSON()).includes("Georgia")`), "font-family formatting was not applied");
    assert(await evaluate(`JSON.stringify(engineeringNotesEditor.editor.getJSON()).includes("#B42318")`), "text palette colour was not applied");
    assert(await evaluate(`state.notepad.recentColors.text.includes("#B42318")`), "recent text colours were not retained");

    await evaluate(`engineeringNotesEditor.editor.commands.setTextSelection(engineeringNotesEditor.editor.state.doc.content.size - 1)`);
    await click("#notepad-raw-btn");
    await fill('#notepad-raw-form [name="source"]', "Design review");
    await click("#notepad-raw-form .primary");
    assert(await count("#notepad-editor [data-raw-note]") === 1, "raw-note callout was not inserted");
    assert(await evaluate(`JSON.stringify(engineeringNotesEditor.editor.getJSON()).includes("Design review")`), "raw-note source was not persisted");

    await evaluate(`engineeringNotesEditor.editor.commands.setTextSelection(engineeringNotesEditor.editor.state.doc.content.size - 1)`);
    await click('#notepad-toolbar [data-note-command="horizontalRule"]');
    assert(await count("#notepad-editor hr") === 1, "horizontal rule was not inserted");
    await click("#notepad-math-btn");
    await fill('#notepad-equation-form [name="expression"]', "F = m × a");
    await click("#notepad-equation-form .primary");
    await click("#notepad-table-btn");
    assert(await count("#notepad-editor pre code") === 1, "equation/code block was not inserted");
    assert(await count("#notepad-editor table") === 1, "rich table was not inserted");
    assert(await count("#notepad-table-action optgroup") === 2, "table options were not grouped professionally");

    await evaluate(`engineeringNotesEditor.editor.commands.setTextSelection(engineeringNotesEditor.editor.state.doc.content.size - 1)`);
    await click("#notepad-link-btn");
    await fill('#notepad-link-form [name="href"]', "https://example.com/evidence");
    await click("#notepad-link-form .primary");
    assert(await count('#notepad-editor a[href="https://example.com/evidence"]') === 1, "validated web link was not inserted");
    await click("#notepad-artifact-btn");
    await fill('#notepad-artifact-form [name="artifact"]', "fmea");
    await click("#notepad-artifact-form .primary");
    assert(await count('#notepad-editor a[href="#fmea"]') === 1, "project artifact link was not inserted");

    await click("#notepad-page-break-btn");
    await retry(async () => { assert(await count("#notepad-editor .note-page") >= 2, "explicit page break did not create another page"); });
    assert(await count("#notepad-page-list .notepad-page-link") >= 2, "page navigator did not reflect the document");
    await evaluate(`(() => { const scroller = document.querySelector("#notepad-editor-scroll"); scroller.scrollTop = scroller.scrollHeight; scroller.dispatchEvent(new Event("scroll")); })()`);
    assert(await evaluate(`document.querySelector("#notepad-page-list .notepad-page-link:last-child").getAttribute("aria-current")`) === "page", "scroll-driven page navigation did not expose the current page");
    await click("#notepad-page-setup-btn");
    await fill('#notepad-page-setup-form [name="format"]', "Letter");
    await fill('#notepad-page-setup-form [name="orientation"]', "landscape");
    await fill("#notepad-margin-preset", "narrow");
    assert(await evaluate(`["top", "right", "bottom", "left"].every(name => Number(document.querySelector('#notepad-page-setup-form [name="' + name + '"]').value) === 12.7)`), "narrow margin preset was not applied");
    await fill('#notepad-page-setup-form [name="left"]', "25");
    assert(await evaluate(`document.querySelector("#notepad-margin-preset").value`) === "custom", "manual margin edits did not select the custom preset");
    await fill('#notepad-page-setup-form [name="header"]', "{project} · {document}");
    await click("#notepad-page-setup-form .primary");
    assert(await evaluate(`state.notepad.pageSetup.format === "Letter" && state.notepad.pageSetup.orientation === "landscape" && state.notepad.pageSetup.marginsMm.left === 25`), "page setup was not applied");
    assert(await evaluate(`document.querySelector("#notepad-editor").dataset.notePrintPage`) === "letter-landscape", "print paper mapping did not follow page setup");
    await fill("#notepad-zoom", "120");
    assert(await evaluate(`state.notepad.pageSetup.zoom`) === 1.2, "editor zoom was not retained");

    await evaluate(`engineeringNotesEditor.editor.chain().focus("end").insertContent({ type: "paragraph", content: [{ type: "text", text: "Final transition keystroke" }] }).run()`);
    assert(await evaluate(`document.querySelector("#notepad-save-status").textContent`) === "Saving…", "dirty note state was not announced");
    assert(await evaluate(`(() => { const event = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented; })()`), "closing was not guarded while a durable write was pending");
    await click('[data-view="hazards"]');
    await click('[data-view="notepad"]');
    assert(await evaluate(`engineeringNotesEditor.editor.getText().includes("Final transition keystroke")`), "final keystroke was lost during an immediate view transition");
    await retry(async () => { assert(!await evaluate(`repositoryDirtyProjects.size`), "note changes did not reach IndexedDB"); });

    await evaluate(`(async () => {
      const blob = await (await fetch("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=")).blob();
      const transfer = new DataTransfer(); transfer.items.add(new File([blob], "cell.png", { type: "image/png" }));
      const input = document.querySelector("#notepad-figure-input"); input.files = transfer.files; input.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
    await retry(async () => { assert(await isOpen("#notepad-figure-dialog"), "figure caption dialog did not open"); });
    await fill('#notepad-figure-form [name="caption"]', "Robot cell figure");
    await click("#notepad-figure-form .primary");
    await retry(async () => {
      const figure = await evaluate(`(async () => { const editor = engineeringNotesEditor?.editor; const position = editor?.state.selection.$from; return { images: document.querySelectorAll("#notepad-editor img").length, status: document.querySelector("#notepad-save-status").textContent, assets: projectRepository ? (await projectRepository.listAssets(activeWorkspaceId())).length : -1, selection: position?.parent.type.name, ancestors: position ? Array.from({ length: position.depth + 1 }, (_, depth) => position.node(depth).type.name) : [], blocks: editor?.getJSON().content?.flatMap(page => page.content?.map(block => block.type) || []), hasAsset: JSON.stringify(editor?.getJSON()).includes("asset:") }; })()`);
      assert(figure.images === 1, `figure was not inserted (${JSON.stringify(figure)})`);
    });

    const fmeaBefore = await evaluate(`state.fmea.length`);
    await evaluate(`state.notepad.brainstormType = "fmea"; state.notepad.brainstormRows = [{
      id: crypto.randomUUID(), kind: "fmea", component: "SCAN", failureMode: "  Stakeholder scanner concern  ", effect: " Missed person detection ",
      hazard: "H-03", situation: "OS-01", severity: "12", occurrence: "2.4", detection: "3", action: " Add diagnostic review "
    }]; renderNotepad();`);
    await click("#brainstorm-clean-btn");
    assert(await evaluate(`state.notepad.brainstormRows[0].severity`) === "10", "FMEA cleanup did not normalize ratings");
    await click("#brainstorm-import-btn");
    assert(await evaluate(`state.fmea.length`) === fmeaBefore + 1, "cleaned FMEA row was not imported");
    assert(await evaluate(`state.fmea.at(-1).failureMode`) === "Stakeholder scanner concern", "FMEA text was not cleaned");

    const haraBefore = await evaluate(`state.hara.length`);
    await evaluate(`state.notepad.brainstormType = "hara"; state.notepad.brainstormRows = [{
      id: crypto.randomUUID(), kind: "hara", eventId: "HE-NOTE", hazard: "H-01", situation: "OS-03",
      malfunction: " Unexpected motion during intervention ", consequence: " Hand injury ", severity: "S3", exposure: "E3", controllability: "C2", safetyGoal: "SG-01"
    }]; renderNotepad();`);
    await click("#brainstorm-clean-btn");
    await click("#brainstorm-import-btn");
    assert(await evaluate(`state.hara.length`) === haraBefore + 1, "cleaned HARA row was not imported");
    assert(await evaluate(`state.hara.at(-1).eventId`) === "HE-NOTE", "HARA event ID was not imported");

    await click('[data-view="notepad"]');
    const linkResult = await evaluate(`(() => {
      const link = document.querySelector('#notepad-editor a[href="#fmea"]');
      link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      return { target: link.getAttribute("href").slice(1), active: document.querySelector("#fmea-view").classList.contains("active") };
    })()`);
    assert(linkResult.target === "fmea" && linkResult.active, "notepad artifact link did not navigate");
  });

  await test("engineering workflow manages phases, safety gates, evidence, and analysis links", async () => {
    await click('[data-primary-view="workflow"]');
    const phaseCount = await count("#workflow-board .workflow-phase");
    const activityCount = await count("#workflow-board .workflow-activity");
    await click("#add-workflow-phase-btn");
    await fill('#workflow-phase-form [name="name"]', "Release");
    await evaluate(`document.querySelector('#workflow-phase-form [data-rich-name="purpose"]').innerHTML = "<p>Confirm readiness for <strong>controlled deployment</strong>.</p>"`);
    await click("#workflow-phase-dialog .dialog-actions .primary");
    assert(await count("#workflow-board .workflow-phase") === phaseCount + 1, "workflow phase was not added");
    await click("#add-workflow-activity-btn");
    await fill('#workflow-activity-form [name="phaseId"]', await evaluate(`state.workflow.phases.find(phase => phase.name === "Release").id`));
    await fill('#workflow-activity-form [name="title"]', "Review residual risk");
    await evaluate(`document.querySelector('#workflow-activity-form [data-rich-name="objective"]').innerHTML = "<p>Confirm release decisions are supported by <strong>engineering evidence</strong>.</p>"`);
    await fill('#workflow-activity-form [name="owner"]', "Safety lead");
    await evaluate(`document.querySelector('#workflow-activity-form [data-rich-name="inputs"]').innerHTML = "<ul><li>Hazard log and validation results</li></ul>"; document.querySelector('#workflow-activity-form [data-rich-name="outputs"]').innerHTML = "<p>Residual risk acceptance record</p>"; document.querySelector('#workflow-activity-form [data-rich-name="safetyCheckpoint"]').innerHTML = "<p>Are residual risks accepted by authorized reviewers?</p>"`);
    await fill('#workflow-activity-form [name="analysis"]', "requirements");
    await fill('#workflow-activity-form [name="standardReference"]', "Internal release assurance objective");
    await evaluate(`document.querySelector('#workflow-activity-form [data-rich-name="completionCriteria"]').innerHTML = "<p>All release-blocking concerns are resolved.</p>"`);
    await fill('#workflow-activity-form [name="status"]', "Complete");
    await click("#workflow-activity-dialog .dialog-actions .primary");
    assert(await count("#workflow-board .workflow-activity") === activityCount + 1, "workflow activity was not added");
    assert(await evaluate(`document.querySelector("#workflow-board .workflow-phase:last-child .workflow-flow").textContent.includes("Hazard log and validation results")`), "workflow inputs were not visible");
    assert(await evaluate(`document.querySelector("#workflow-board .workflow-phase:last-child .workflow-flow").textContent.includes("Residual risk acceptance record")`), "workflow outputs were not visible");
    assert(await evaluate(`document.querySelector("#workflow-board .workflow-phase:last-child .workflow-objective strong").textContent`) === "Objective", "workflow objective heading was not visible");
    assert(await count("#workflow-board .workflow-phase:last-child .workflow-chip.owner") === 1, "workflow owner was not visually distinguished");
    assert(await count("#workflow-board .workflow-phase:last-child .workflow-chip.analysis") === 1, "workflow analysis was not visually distinguished");
    assert(await evaluate(`document.querySelector("#workflow-guidance").textContent.includes("1 gate gap")`), "missing evidence did not create a workflow gate gap");
    await click("#workflow-board .workflow-phase:last-child [data-edit-workflow-activity]");
    await evaluate(`document.querySelector('#workflow-activity-form [data-rich-name="evidence"]').innerHTML = "<p>Residual risk review <strong>RR-01</strong></p>"`);
    await click("#workflow-activity-dialog .dialog-actions .primary");
    assert(!await evaluate(`document.querySelector("#workflow-guidance").textContent.includes("1 gate gap")`), "workflow evidence did not close the gate gap");
    await click("#workflow-board .workflow-phase:last-child [data-open-workflow-analysis]");
    assert(await evaluate(`document.querySelector("#requirements-view").classList.contains("active")`), "workflow analysis link did not open its worksheet");
    await click('[data-primary-view="workflow"]');
    await click("#workflow-board .workflow-phase:last-child [data-delete-workflow-activity]");
    assert(await count("#workflow-board .workflow-activity") === activityCount, "workflow activity was not deleted");
    await click("#workflow-board .workflow-phase:last-child [data-delete-workflow-phase]");
    await click("#structure-delete-form .danger");
    assert(await count("#workflow-board .workflow-phase") === phaseCount, "empty workflow phase was not deleted");
  });

  await test("overview shortcuts navigate to worksheets", async () => {
    await click('[data-go="fmea"]');
    assert(await evaluate(`document.querySelector("#fmea-view").classList.contains("active")`), "worksheet shortcut failed");
    await click('[data-primary-view="overview"]');
    await click('[data-go="architecture"]');
    assert(await evaluate(`document.querySelector("#architecture-view").classList.contains("active")`), "architecture shortcut failed");
  });

  await test("empty add-row dialog dismisses with close and cancel", async () => {
    await click("[data-open-row]");
    assert(await isOpen("#row-dialog"), "row dialog did not open");
    await click("#row-dialog .dialog-close");
    assert(!await isOpen("#row-dialog"), "row dialog close button failed");
    await click("[data-open-row]");
    await click("#row-dialog [data-close-dialog].secondary");
    assert(!await isOpen("#row-dialog"), "row dialog cancel button failed");
  });

  await test("failure mode add, edit, search, and delete buttons work", async () => {
    const before = await count("#fmea-body tr");
    await click("[data-open-row]");
    await fill('#row-form [name="failureMode"]', "Test encoder failure");
    await fill('#row-form [name="effect"]', "Test-only motion effect");
    await click("#row-dialog .dialog-actions .primary");
    assert(await count("#fmea-body tr") === before + 1, "failure mode was not added");
    await click("#fmea-body tr:last-child [data-edit-row]");
    assert(await isOpen("#row-dialog"), "edit button did not open dialog");
    await fill('#row-form [name="failureMode"]', "Updated encoder failure");
    await click("#row-dialog .dialog-actions .primary");
    await fill("#fmea-search", "Updated encoder");
    assert(await count("#fmea-body tr") === 1, "search did not filter worksheet");
    await fill("#fmea-search", "");
    await click("#fmea-body tr:last-child [data-delete-row]");
    assert(await count("#fmea-body tr") === before, "failure mode was not deleted");
  });

  await test("typed numeric validation rejects invalid FMEA values", async () => {
    const before = await count("#fmea-body tr");
    await click("[data-open-row]");
    await fill('#row-form [name="failureMode"]', "Invalid rating test");
    await fill('#row-form [name="effect"]', "Should not save");
    await fill('#row-form [name="severity"]', "1.5");
    await evaluate(`document.querySelector("#row-form").dispatchEvent(new SubmitEvent("submit", { bubbles: true, cancelable: true }))`);
    assert(await count("#fmea-body tr") === before, "invalid decimal FMEA rating was saved");
    assert(await evaluate(`window.__lastAlert.includes("Severity must be an integer")`), "invalid FMEA rating did not report a useful error");
    await click("#row-dialog .dialog-close");
  });

  await test("custom template column add and remove buttons work", async () => {
    await click("#template-btn");
    await fill("#new-column", "Review note");
    await click("#add-column-btn");
    assert(await evaluate(`[...document.querySelectorAll("#column-list span")].some(x => x.textContent === "Review note")`), "template column was not added");
    await click('#column-list [data-delete-column="review_note"]');
    assert(!await evaluate(`[...document.querySelectorAll("#column-list span")].some(x => x.textContent === "Review note")`), "template column was not removed");
    await click("#template-dialog .dialog-actions .primary");
    assert(!await isOpen("#template-dialog"), "template dialog did not close");
  });

  await test("hazard catalogue add and close buttons work", async () => {
    await click('[data-view="hazards"]');
    const before = await count("#hazards-grid .catalog-card");
    await click('[data-open-catalog="hazards"]');
    await click("#catalog-dialog .dialog-close");
    assert(!await isOpen("#catalog-dialog"), "catalog close button failed");
    await click('[data-open-catalog="hazards"]');
    await fill('#catalog-form [name="id"]', "H-TEST");
    await fill('#catalog-form [name="name"]', "Test hazard");
    await fill('#catalog-form [name="description"]', "Test-only hazard entry");
    await click("#catalog-dialog .dialog-actions .primary");
    assert(await count("#hazards-grid .catalog-card") === before + 1, "hazard was not added");
    await click('[data-delete-catalog="hazards:H-TEST"]');
    assert(await count("#hazards-grid .catalog-card") === before, "hazard was not deleted");
  });

  await test("ID fields reject case-insensitive duplicates", async () => {
    await click('[data-view="hazards"]');
    const before = await count("#hazards-grid .catalog-card");
    await click('[data-open-catalog="hazards"]');
    await fill('#catalog-form [name="id"]', "h-01");
    await fill('#catalog-form [name="name"]', "Duplicate hazard");
    await fill('#catalog-form [name="description"]', "This entry must not be saved.");
    await click("#catalog-dialog .dialog-actions .primary");
    assert(await count("#hazards-grid .catalog-card") === before, "case-insensitive duplicate hazard ID was saved");
    assert(await evaluate(`window.__lastAlert.includes('Identifier "h-01" already exists')`), "duplicate ID did not report a useful error");
    assert(await isOpen("#catalog-dialog"), "duplicate ID unexpectedly closed the form");
    await click("#catalog-dialog .dialog-close");
  });

  await test("operational situation add button works", async () => {
    await click('[data-view="situations"]');
    const before = await count("#situations-grid .catalog-card");
    await click('[data-open-catalog="situations"]');
    await fill('#catalog-form [name="id"]', "OS-TEST");
    await fill('#catalog-form [name="name"]', "Test situation");
    await fill('#catalog-form [name="description"]', "Test-only situation entry");
    await click("#catalog-dialog .dialog-actions .primary");
    assert(await count("#situations-grid .catalog-card") === before + 1, "situation was not added");
  });

  await test("safety requirement add and cancel buttons work", async () => {
    await click('[data-view="requirements"]');
    const before = await count("#requirement-list .requirement");
    await click("#add-requirement-btn");
    await click("#requirement-dialog .dialog-actions .secondary");
    assert(!await isOpen("#requirement-dialog"), "requirement cancel button failed");
    await click("#add-requirement-btn");
    await fill('#requirement-form [name="id"]', "SR-TEST");
    await fill('#requirement-form [name="text"]', "The test system shall record a verification requirement.");
    await click("#requirement-dialog .dialog-actions .primary");
    assert(await count("#requirement-list .requirement") === before + 1, "requirement was not added");
  });

  await test("ISO 26262 safety goal add and delete buttons work", async () => {
    await click('[data-view="hara"]');
    const before = await count("#goal-list .requirement");
    await click("#add-goal-btn");
    assert(await isOpen("#goal-dialog"), "safety-goal dialog did not open");
    await click("#goal-dialog .dialog-close");
    assert(!await isOpen("#goal-dialog"), "safety-goal dialog close button failed");
    await click("#add-goal-btn");
    await fill('#goal-form [name="id"]', "SG-TEST");
    await fill('#goal-form [name="text"]', "Prevent the test hazardous behaviour.");
    await fill('#goal-form [name="asil"]', "ASIL D");
    await fill('#goal-form [name="safeState"]', "Test safe state");
    await fill('#goal-form [name="ftti"]', "50 ms");
    await click("#goal-dialog .dialog-actions .primary");
    assert(await count("#goal-list .requirement") === before + 1, "safety goal was not added");
  });

  await test("ISO 26262 HARA derives ASIL D and supports edit and delete", async () => {
    const before = await count("#hara-body tr");
    await click("#add-hara-btn");
    assert(await isOpen("#hara-dialog"), "HARA dialog did not open");
    await fill('#hara-form [name="eventId"]', "HE-TEST");
    await fill('#hara-form [name="malfunction"]', "Test controller applies unintended torque.");
    await fill('#hara-form [name="consequence"]', "Potential fatal collision.");
    await fill('#hara-form [name="severity"]', "S3");
    await fill('#hara-form [name="exposure"]', "E4");
    await fill('#hara-form [name="controllability"]', "C3");
    await fill('#hara-form [name="safetyGoal"]', "SG-TEST");
    assert(await evaluate(`document.querySelector("#asil-preview").textContent`) === "ASIL D", "ASIL preview did not derive ASIL D");
    await click("#hara-dialog .dialog-actions .primary");
    assert(await count("#hara-body tr") === before + 1, "hazardous event was not added");
    assert(await evaluate(`document.querySelector("#hara-body tr:last-child").textContent.includes("ASIL D")`), "saved hazardous event does not show ASIL D");
    assert(await evaluate(`document.querySelector("#goal-list").textContent.includes("HE-TEST")`), "safety goal does not trace hazardous event");
    await click("#hara-body tr:last-child [data-edit-hara]");
    await fill('#hara-form [name="consequence"]', "Updated test consequence.");
    await click("#hara-dialog .dialog-actions .primary");
    assert(await evaluate(`document.querySelector("#hara-body tr:last-child").textContent.includes("Updated test consequence")`), "hazardous event was not edited");
    await click("#hara-body tr:last-child [data-delete-hara]");
    assert(await count("#hara-body tr") === before, "hazardous event was not deleted");
    await click('[data-delete-goal="SG-TEST"]');
    assert(!await evaluate(`document.querySelector("#goal-list").textContent.includes("SG-TEST")`), "safety goal was not deleted");
  });

  await test("ISO 26262 S/E/C matrix derives every ASIL boundary", async () => {
    await click("#add-hara-btn");
    const expected = {
      S1: { E1: ["QM", "QM", "QM"], E2: ["QM", "QM", "QM"], E3: ["QM", "QM", "ASIL A"], E4: ["QM", "ASIL A", "ASIL B"] },
      S2: { E1: ["QM", "QM", "QM"], E2: ["QM", "QM", "ASIL A"], E3: ["QM", "ASIL A", "ASIL B"], E4: ["ASIL A", "ASIL B", "ASIL C"] },
      S3: { E1: ["QM", "QM", "ASIL A"], E2: ["QM", "ASIL A", "ASIL B"], E3: ["ASIL A", "ASIL B", "ASIL C"], E4: ["ASIL B", "ASIL C", "ASIL D"] }
    };
    for (const [severity, exposures] of Object.entries(expected)) {
      for (const [exposure, levels] of Object.entries(exposures)) {
        for (const [index, asil] of levels.entries()) {
          const controllability = `C${index + 1}`;
          const actual = await evaluate(`(() => {
            const form = document.querySelector("#hara-form");
            form.elements.severity.value = "${severity}";
            form.elements.exposure.value = "${exposure}";
            form.elements.controllability.value = "${controllability}";
            form.dispatchEvent(new Event("change", { bubbles: true }));
            return document.querySelector("#asil-preview").textContent;
          })()`);
          assert(actual === asil, `${severity}/${exposure}/${controllability} derived ${actual}, expected ${asil}`);
        }
      }
    }
    for (const [severity, exposure, controllability] of [["S0", "E4", "C3"], ["S3", "E0", "C3"], ["S3", "E4", "C0"]]) {
      const actual = await evaluate(`(() => {
        const form = document.querySelector("#hara-form");
        form.elements.severity.value = "${severity}";
        form.elements.exposure.value = "${exposure}";
        form.elements.controllability.value = "${controllability}";
        form.dispatchEvent(new Event("change", { bubbles: true }));
        return document.querySelector("#asil-preview").textContent;
      })()`);
      assert(actual === "QM", `${severity}/${exposure}/${controllability} should derive QM`);
    }
    await click("#hara-dialog .dialog-close");
  });

  await test("AMR SIL assessment derives SIL 4 and supports edit and delete", async () => {
    await click('[data-view="sil"]');
    const before = await count("#sil-body tr");
    await click("#add-sil-btn");
    assert(await isOpen("#sil-dialog"), "SIL dialog did not open");
    await click("#sil-dialog .dialog-close");
    assert(!await isOpen("#sil-dialog"), "SIL dialog close button failed");
    await click("#add-sil-btn");
    await fill('#sil-form [name="assessmentId"]', "SIL-TEST");
    await fill('#sil-form [name="safetyFunction"]', "Test AMR protective stop");
    await fill('#sil-form [name="hazardousEvent"]', "AMR fails to stop before collision.");
    await fill('#sil-form [name="consequence"]', "C4");
    await fill('#sil-form [name="frequency"]', "F2");
    await fill('#sil-form [name="avoidance"]', "P2");
    await fill('#sil-form [name="demand"]', "W3");
    assert(await evaluate(`document.querySelector("#sil-preview").textContent`) === "SIL 4", "SIL preview did not derive SIL 4");
    await click("#sil-dialog .dialog-actions .primary");
    assert(await count("#sil-body tr") === before + 1, "SIL assessment was not added");
    assert(await evaluate(`document.querySelector("#sil-body tr:last-child").textContent.includes("SIL 4")`), "saved SIL assessment does not show SIL 4");
    await click("#sil-body tr:last-child [data-edit-sil]");
    await fill('#sil-form [name="evidence"]', "Updated stopping-distance report");
    await click("#sil-dialog .dialog-actions .primary");
    assert(await evaluate(`document.querySelector("#sil-body tr:last-child").textContent.includes("Updated stopping-distance")`), "SIL assessment was not edited");
    await click("#sil-body tr:last-child [data-delete-sil]");
    assert(await count("#sil-body tr") === before, "SIL assessment was not deleted");
  });

  await test("AMR risk graph derives each target SIL boundary", async () => {
    await click("#add-sil-btn");
    for (const [consequence, frequency, avoidance, demand, expected] of [
      ["C1", "F1", "P1", "W1", "No SIL"],
      ["C1", "F1", "P2", "W2", "SIL 1"],
      ["C2", "F1", "P2", "W2", "SIL 2"],
      ["C3", "F1", "P2", "W2", "SIL 3"],
      ["C4", "F1", "P2", "W2", "SIL 4"],
      ["C4", "F2", "P2", "W3", "SIL 4"]
    ]) {
      const actual = await evaluate(`(() => {
        const form = document.querySelector("#sil-form");
        form.elements.consequence.value = "${consequence}";
        form.elements.frequency.value = "${frequency}";
        form.elements.avoidance.value = "${avoidance}";
        form.elements.demand.value = "${demand}";
        form.dispatchEvent(new Event("change", { bubbles: true }));
        return document.querySelector("#sil-preview").textContent;
      })()`);
      assert(actual === expected, `${consequence}/${frequency}/${avoidance}/${demand} derived ${actual}, expected ${expected}`);
    }
    await click("#sil-dialog .dialog-close");
  });

  await test("quantitative safety calculator derives PFH and PFDavg", async () => {
    await click('[data-view="quantitative"]');
    await evaluate(`state.quantitative.components = []; save();`);
    await click("#add-quant-component-btn");
    assert(await isOpen("#quant-component-dialog"), "quantitative component dialog did not open");
    await click("#quant-component-dialog .dialog-close");
    assert(!await isOpen("#quant-component-dialog"), "quantitative component dialog close button failed");
    await click("#add-quant-component-btn");
    await fill('#quant-component-form [name="role"]', "Test obstacle detection");
    await fill('#quant-component-form [name="lambdaTotal"]', "1e-6");
    await fill('#quant-component-form [name="dangerousFraction"]', "0.5");
    await fill('#quant-component-form [name="diagnosticCoverage"]', "0.8");
    await fill('#quant-component-form [name="proofTestHours"]', "8760");
    await click("#quant-component-dialog .dialog-actions .primary");
    assert(await count("#quant-body tr") === 1, "quantitative component was not added");
    assert(await evaluate(`document.querySelector("#quant-results").textContent.includes("1.00e-7")`), "PFH residual rate was not calculated");
    await fill("#quant-mode", "low");
    assert(await evaluate(`document.querySelector("#quant-results").textContent.includes("4.38e-4")`), "PFDavg was not calculated");
    await click("#quant-body [data-edit-quant]");
    await fill('#quant-component-form [name="channels"]', "2");
    await fill('#quant-component-form [name="beta"]', "0.05");
    await click("#quant-component-dialog .dialog-actions .primary");
    assert(await evaluate(`document.querySelector("#quant-body").textContent.includes("β 0.05")`), "redundant channel beta factor was not displayed");
    await click("#quant-body [data-delete-quant]");
    assert(await count("#quant-body tr") === 0, "quantitative component was not deleted");
  });

  await test("quantitative safety guidance flags high-SIL architecture review", async () => {
    await evaluate(`state.quantitative = structuredClone(seed.quantitative); save();`);
    await evaluate(`state.quantitative.components.forEach(row => { row.lambdaTotal = 1e-9; }); save();`);
    await fill("#quant-mode", "continuous");
    await fill("#quant-target", "SIL 3");
    await fill("#quant-architecture", "1oo1");
    assert(await evaluate(`document.querySelector("#quant-guidance").textContent.includes("redundant-architecture review")`), "high-SIL redundancy guidance is missing");
    await fill("#quant-architecture", "1oo2");
    assert(!await evaluate(`document.querySelector("#quant-guidance").textContent.includes("needs an explicit redundant-architecture review")`), "redundant architecture selection did not update guidance");
  });

  await test("FMEDA evaluates symbolic rates and rolls up diagnostics", async () => {
    await evaluate(`state.fmeda = structuredClone(seed.fmeda); save();`);
    await click('[data-view="fmeda"]');
    assert(await evaluate(`document.querySelector("#fmeda-summary").textContent.includes("8.00e-8")`), "seeded FMEDA λDU rollup is missing");
    assert(await evaluate(`document.querySelector("#fmeda-summary").textContent.includes("90.0%")`), "seeded FMEDA diagnostic coverage is missing");
    await click("#add-constant-btn");
    assert(await isOpen("#constant-dialog"), "constant dialog did not open");
    await fill('#constant-form [name="symbol"]', "lambda_brake");
    await fill('#constant-form [name="value"]', "4e-7");
    await fill('#constant-form [name="description"]', "Brake release failure rate");
    await click("#constant-dialog .dialog-actions .primary");
    assert(await evaluate(`document.querySelector("#constant-list").textContent.includes("lambda_brake")`), "symbolic constant was not added");
    await click("#add-fmeda-btn");
    assert(await isOpen("#fmeda-dialog"), "FMEDA dialog did not open");
    await click("#fmeda-dialog .dialog-close");
    assert(!await isOpen("#fmeda-dialog"), "FMEDA dialog close button failed");
    await click("#add-fmeda-btn");
    await fill('#fmeda-form [name="failureMode"]', "Brake does not release diagnostic stop");
    await fill('#fmeda-form [name="localEffect"]', "Brake state mismatch");
    await fill('#fmeda-form [name="endEffect"]', "AMR remains stopped");
    await fill('#fmeda-form [name="classification"]', "safe");
    await fill('#fmeda-form [name="expression"]', "lambda_brake * (1 + 0.5)");
    assert(await evaluate(`document.querySelector("#expression-preview").textContent`) === "6.00e-7", "symbolic expression preview is incorrect");
    await click("#fmeda-dialog .dialog-actions .primary");
    assert(await count("#fmeda-body tr") === 4, "FMEDA row was not added");
    await click("#fmeda-body tr:last-child [data-edit-fmeda]");
    await fill('#fmeda-form [name="expression"]', "unknown_symbol * 2");
    assert(await evaluate(`document.querySelector("#expression-preview").textContent`) === "Invalid", "unknown symbol was not rejected");
    await fill('#fmeda-form [name="expression"]', "lambda_brake");
    await click("#fmeda-dialog .dialog-actions .primary");
    await click("#fmeda-body tr:last-child [data-delete-fmeda]");
    assert(await count("#fmeda-body tr") === 3, "FMEDA row was not deleted");
    await click('[data-delete-constant="lambda_brake"]');
    assert(!await evaluate(`document.querySelector("#constant-list").textContent.includes("lambda_brake")`), "unused symbolic constant was not deleted");
  });

  await test("FMEDA λDU handoff updates quantitative safety", async () => {
    await click("#sync-fmeda-btn");
    await click('[data-view="quantitative"]');
    assert(await evaluate(`document.querySelector("#quant-body").textContent.includes("SCAN")`), "FMEDA handoff did not preserve architecture component");
    assert(await evaluate(`document.querySelector("#quant-body").textContent.includes("8.00e-8")`), "FMEDA handoff did not update scanner λDU rate");
  });

  await test("UML DSL defines native entities, connectors, and component context", async () => {
    await click('[data-view="architecture"]');
    await fill("#plantuml-source", 'diagram "Test architecture" {\n  component "Test controller" as TEST_CTRL\n  node "Test arm" as TEST_ARM\n  interface TEST_CTRL -> TEST_ARM : "Safe stop interface"\n}');
    await sleep(350);
    assert(await evaluate(`state.components.length`) === 2, "UML DSL did not update component context");
    assert(await evaluate(`state.components.some(item => item.id === "TEST_ARM")`), "UML DSL alias is missing");
    assert(await count("#architecture-stage .uml-node") === 2, "UML DSL entities did not render as native shapes");
    assert(await count("#architecture-stage .interface-assembly") === 1, "UML DSL interface did not render as a native connector");
    assert(await evaluate(`(() => { const [first, second] = activeArchitectureDiagram().elements; return Number.isFinite(first.view.x) && Number.isFinite(second.view.x) && (first.view.x !== second.view.x || first.view.y !== second.view.y); })()`), "UML DSL entities were not positioned automatically");
    assert(!await evaluate(`/\bat\s+-?\d|\bsize\s+\d/.test(document.querySelector("#plantuml-source").value)`), "UML DSL exposed canvas geometry in source");
    assert(!await evaluate(`document.querySelector("#architecture-convert-plantuml-btn").hidden`), "legacy diagram does not offer PlantUML conversion");
    await click("#architecture-convert-plantuml-btn");
    assert(await evaluate(`document.querySelector("#plantuml-source").value.startsWith("@startuml")`), "legacy diagram was not converted to PlantUML-first syntax");
    assert(await count("#architecture-stage .uml-node") === 2, "PlantUML conversion changed the canvas model");
    await click("#architecture-undo-btn");
    assert(await evaluate(`activeArchitectureDiagram().sourceFormat === undefined && document.querySelector("#plantuml-source").value.startsWith("diagram")`), "conversion cannot be undone back to the legacy source");
  });

  await test("UML simulation runs directly on the architecture canvas", async () => {
    await evaluate(`showView("architecture", "replace")`);
    await fill("#plantuml-source", 'diagram state "Stop behavior" {\n  variable stopped: boolean = false shared\n  guarantee "eventually[<= 100 ms] stopped == true"\n  bounds {\n    maxStates 100\n    maxTransitions 200\n    maxTime 500 ms\n    maxLoopVisits 10\n    maxQueueDepth 10\n    wallClock 1 s\n  }\n  architectureLimits {\n    scheduling deterministic-priority\n    capacity 1\n    eventLatency 0 ms\n    sharedResourcePolicy mutex\n    concurrency 1\n  }\n  initialState "Initial" as INITIAL\n  state "Running" as RUNNING\n  finalState "Stopped" as STOPPED\n  controlFlow INITIAL -> RUNNING {\n    duration 1 ms\n    priority 10\n  }\n  controlFlow RUNNING -> STOPPED {\n    guard "stopped == false"\n    effect "stopped = true"\n    writes stopped\n    duration 5 ms\n    deadline 10 ms\n  }\n}');
    await sleep(350);
    assert(await count('[data-view="simulation"]') === 0, "separate Simulation navigation is still present");
    assert(await count("#simulation-view") === 0, "separate Simulation workspace is still present");
    assert(await evaluate(`(() => { history.replaceState({}, "", "?view=simulation"); const result = requestedView(); history.replaceState({}, "", "?view=architecture"); return result; })()`) === "architecture", "legacy Simulation links do not redirect to Architecture");
    await click("#architecture-simulation-reset");
    assert(await evaluate(`document.querySelector("#architecture-validation").textContent`) === "Ready to simulate", `behavior model did not pass canvas preflight: ${await evaluate(`JSON.stringify(simulationDiagnostics)`)}`);
    assert(await evaluate(`simulationDiagnostics.every(item => item.severity !== "error")`), "executable behavior has blocking diagnostics");
    assert(await count("#architecture-stage .uml-node.simulation-active") === 1, "initial execution token is not visible on the canvas");
    await click("#architecture-simulation-step");
    assert(await count("#architecture-stage .uml-edge.simulation-traversing") === 1, "traversed control-flow connector is not highlighted");
    assert(await count("#architecture-stage .simulation-control-token animateMotion") === 1, "animated control token is not attached to the traversed connector");
    assert(await count("#architecture-stage .uml-node.simulation-active") === 1, "active state highlight did not advance");
    await click("#architecture-simulation-step");
    assert(await evaluate(`simulationState.variables.stopped`) === true, "simulation did not apply the transition effect");
    assert(await evaluate(`simulationState.trace.length`) === 2, "simulation trace did not record deterministic steps");
    assert(await count("#architecture-stage .simulation-data-token") === 1, "changed data is not visualized on the connector");
    assert(await evaluate(`document.querySelector("#architecture-validation").textContent.includes("completed")`), "final simulation outcome is not shown on the canvas");
    await click("#architecture-simulation-reset");
    assert(await evaluate(`simulationState.trace.length`) === 0, "Reset did not clear transient playback state");
    await evaluate(`mutateArchitecture(diagram => { diagram.elements.find(element => element.taggedValues.alias === "RUNNING").name = "Operational monitoring"; });`);
    assert(await evaluate(`simulationState === null && simulationPlayback.mode === "idle"`), "canvas model edit did not reset simulation playback");
    assert(await evaluate(`document.querySelector("#plantuml-source").value.includes('state "Operational monitoring" as RUNNING')`), "canvas model edit did not synchronize the changed element to DSL");
    assert(await evaluate(`["variable stopped:", "guarantee ", "bounds {", "architecture {", 'guard "stopped == false"', 'effect "stopped = true"', "deadline 10 ms"].every(text => document.querySelector("#plantuml-source").value.includes(text))`), "canvas model edit discarded executable DSL semantics");
    assert(await evaluate(`compileBehaviorModel(document.querySelector("#plantuml-source").value, activeArchitectureDiagram()).diagnostics.every(item => item.severity !== "error")`), "regenerated DSL no longer compiles for simulation");
    await fill("#plantuml-source", 'diagram state "Branch behavior" {\n  architectureLimits {\n    scheduling deterministic-priority\n    capacity 1\n    eventLatency 0 ms\n    sharedResourcePolicy mutex\n    concurrency 1\n  }\n  initialState "Initial" as INITIAL\n  finalState "Safe" as SAFE\n  finalState "Stopped" as STOPPED\n  controlFlow INITIAL -> SAFE {\n    priority 1\n  }\n  controlFlow INITIAL -> STOPPED {\n    priority 1\n  }\n}');
    await sleep(350);
    await click("#architecture-simulation-reset");
    await click("#architecture-simulation-step");
    assert(await evaluate(`simulationPlayback.mode`) === "awaiting-choice", "nondeterministic simulation did not pause for a canvas choice");
    assert(await count("#architecture-stage .uml-edge.simulation-eligible") === 2, "valid nondeterministic branches are not highlighted");
    assert(await count("#architecture-simulation-transition option") === 3 && await count("#architecture-detached-simulation-transition option") === 3, "highlighted transitions are not listed in the simulator choosers");
    await evaluate(`(() => { const select = document.querySelector("#architecture-simulation-transition"); select.value = select.options[2].value; select.dispatchEvent(new Event("change", { bubbles: true })); })()`);
    assert(await evaluate(`simulationPlayback.selectedBranchId === document.querySelector("#architecture-simulation-transition").value`), "transition chooser did not synchronize the selected highlighted branch");
    assert(await count("#architecture-stage .uml-edge.simulation-branch-selected") === 1, "transition chooser selection was not highlighted on the canvas");
    const traceBeforeBranchClick = await evaluate(`simulationState.trace.length`);
    await evaluate(`document.querySelector("#architecture-stage .uml-edge.simulation-eligible").dispatchEvent(new MouseEvent("click", { bubbles: true }))`);
    assert(await evaluate(`simulationState.trace.length`) === traceBeforeBranchClick, "clicking a highlighted connector advanced the simulation");
    assert(await count("#architecture-stage .uml-edge.simulation-branch-selected") === 1, "clicking a branch did not select it visually");
    await click("#architecture-simulation-reset");
    await click("#architecture-simulation-step");
    await evaluate(`(() => { const safe = activeArchitectureDiagram().elements.find(element => element.taggedValues.alias === "SAFE"); document.querySelector('#architecture-stage .uml-node[data-id="' + safe.id + '"]').dispatchEvent(new MouseEvent("click", { bubbles: true })); })()`);
    assert(await evaluate(`activeArchitectureDiagram().relationships.find(relationship => relationship.id === simulationPlayback.selectedBranchId).target === activeArchitectureDiagram().elements.find(element => element.taggedValues.alias === "SAFE").id`), "clicking an eligible target shape did not select its simulation transition");
    await click("#architecture-simulation-step");
    assert(await evaluate(`simulationState.trace.length`) === traceBeforeBranchClick + 1, "Step did not execute the selected branch");
    await fill("#plantuml-source", 'diagram state "Guard palette" {\n  variable chooseSafe: boolean = true shared\n  initialState "Initial" as INITIAL\n  finalState "Safe" as SAFE\n  finalState "Stopped" as STOPPED\n  controlFlow INITIAL -> SAFE {\n    guard "chooseSafe == true"\n  }\n  controlFlow INITIAL -> STOPPED {\n    guard "chooseSafe == false"\n  }\n}');
    await sleep(350);
    await click("#architecture-simulation-reset");
    assert(await count('[data-simulation-variable="chooseSafe"]') === 1, "DSL variables are not available in the simulation palette");
    assert(await count(".simulation-transition.enabled") === 1 && await count(".simulation-transition.disabled") === 1, "guard evaluation is not reflected in the palette transition states");
    await evaluate(`(() => { const control = document.querySelector('[data-simulation-variable="chooseSafe"]'); control.value = "false"; control.dispatchEvent(new Event("change", { bubbles: true })); })()`);
    assert(await evaluate(`simulationState.variables.chooseSafe`) === false, "palette variable selection did not update simulation inputs");
    assert(await evaluate(`simulationPlayback.eligibleBranchIds.length`) === 1, "palette variable selection did not recompute enabled transitions");
    await evaluate(`document.querySelector(".simulation-transition.enabled input").dispatchEvent(new Event("change", { bubbles: true }))`);
    const chosenPaletteTransition = await evaluate(`simulationPlayback.selectedBranchId`);
    await click("#architecture-simulation-step");
    assert(await evaluate(`simulationState.trace.at(-1).transitionId`) === chosenPaletteTransition, "the transition selected in the palette was not executed");
    await click("#architecture-simulation-reset");
    await evaluate(`(() => { const diagram = activeArchitectureDiagram(); const rel = diagram.relationships.find(item => diagram.elements.find(element => element.id === item.target)?.taggedValues.alias === "SAFE"); architectureSelectedId = "edge:" + rel.id; renderArchitecture(); })()`);
    await fill("#architecture-transition-guard", "chooseSafe == false");
    await evaluate(`document.querySelector("#architecture-transition-guard").dispatchEvent(new Event("change", { bubbles: true }))`);
    assert(await evaluate(`document.querySelector("#plantuml-source").value.includes('guard "chooseSafe == false"')`), "transition condition changes were not synchronized back to the DSL");
    assert(await evaluate(`compileBehaviorModel(document.querySelector("#plantuml-source").value, activeArchitectureDiagram()).model.transitions.length`) !== 0, "guard-synchronized DSL no longer compiles");
    await fill("#plantuml-source", 'diagram "Test architecture" {\n  component "Test controller" as TEST_CTRL\n  node "Test arm" as TEST_ARM\n  interface TEST_CTRL -> TEST_ARM : "Safe stop interface"\n}');
    await sleep(350);
    await evaluate(`architectureSuppressClick = false`);
  });

  await test("PlantUML state syntax and AsasBits extensions drive the integrated simulator", async () => {
    await fill("#plantuml-source", `@startuml
title PlantUML stop behavior
state "Monitoring" as MONITORING
state "Safe State" as SAFE
[*] --> MONITORING
MONITORING --> SAFE : stopDemand
SAFE --> [*]

simulation {
  variable stopped: boolean = false shared
  event stopDemand
  architecture {
    scheduling deterministic-priority
    capacity 1
    eventLatency 0 ms
    sharedResourcePolicy mutex
    concurrency 1
  }
}

behavior "stop-transition" for MONITORING --> SAFE {
  guard "stopped == false"
  effect "stopped = true"
  writes stopped
  duration 2 ms
  deadline 10 ms
  priority 10
}
@enduml`);
    await sleep(350);
    assert(await evaluate(`activeArchitectureDiagram().sourceFormat`) === "plantuml-asasbits-v1", "PlantUML source format was not detected");
    assert(await count("#architecture-stage .uml-node") === 4, "PlantUML initial, states, and final nodes did not render");
    await click("#architecture-simulation-reset");
    await click("#architecture-simulation-step");
    await click("#architecture-simulation-step");
    assert(await evaluate(`simulationState.variables.stopped`) === true, "PlantUML-bound behavior did not update simulation data");
    await evaluate(`mutateArchitecture(diagram => { diagram.elements.find(element => element.taggedValues.alias === "SAFE").name = "Verified Safe State"; });`);
    assert(await evaluate(`document.querySelector("#plantuml-source").value.startsWith("@startuml") && document.querySelector("#plantuml-source").value.includes('state "Verified Safe State" as SAFE')`), "canvas editing did not preserve PlantUML-first serialization");
    assert(await evaluate(`document.querySelector("#plantuml-source").value.includes('behavior "stop-transition" for MONITORING --> SAFE')`), "canvas editing discarded the AsasBits behavior binding");
    await fill("#plantuml-source", 'diagram "Test architecture" {\n  component "Test controller" as TEST_CTRL\n  node "Test arm" as TEST_ARM\n  interface TEST_CTRL -> TEST_ARM : "Safe stop interface"\n}');
    await sleep(350);
  });

  await test("concurrent PlantUML state regions survive canvas connector edits", async () => {
    await fill("#plantuml-source", `@startuml
title Concurrent controls
hide empty description
state "System" as SYSTEM {
  state "Camera" as CAMERA {
    [*] --> C_Normal
    C_Normal --> C_Failed : frame_stall
  }
  --
  state "Control" as CONTROL {
    [*] --> CTRL_Normal
    CTRL_Normal --> CTRL_Inhibited : unsafe_command
  }
}
@enduml`);
    await sleep(350);
    assert(await count("#architecture-stage .state-region-separator") === 1, "concurrent state separator did not render");
    assert(await evaluate(`activeArchitectureDiagram().elements.find(element => element.taggedValues.alias === "SYSTEM").properties.concurrentRegions.length`) === 2, "concurrent region membership was not modeled");
    const concurrentModel = JSON.parse(await evaluate(`(() => { const diagram = activeArchitectureDiagram(); const byAlias = Object.fromEntries(diagram.elements.map(element => [element.taggedValues.alias, element])); const initials = diagram.elements.filter(element => element.kind === "initialState"); return JSON.stringify({ cameraParent: byAlias.CAMERA?.parentId, controlParent: byAlias.CONTROL?.parentId, systemId: byAlias.SYSTEM?.id, cameraRegion: byAlias.CAMERA?.properties.concurrentRegion, controlRegion: byAlias.CONTROL?.properties.concurrentRegion, initials: initials.map(element => ({ width: element.view.width, height: element.view.height, parentId: element.parentId })), regionIds: [byAlias.CAMERA?.id, byAlias.CONTROL?.id] }); })()`));
    assert(concurrentModel.cameraParent === concurrentModel.systemId && concurrentModel.controlParent === concurrentModel.systemId && concurrentModel.cameraRegion === 0 && concurrentModel.controlRegion === 1 && concurrentModel.initials.length === 2 && concurrentModel.initials.every(element => element.width === 24 && element.height === 24 && concurrentModel.regionIds.includes(element.parentId)), `PlantUML state ownership, concurrent-region order, or pseudostate dimensions were flattened on the canvas: ${JSON.stringify(concurrentModel)}`);
    await evaluate(`mutateArchitecture(diagram => { diagram.relationships.find(relationship => relationship.label === "unsafe_command").label = "unsafe control command"; });`);
    const concurrentSource = await evaluate(`document.querySelector("#plantuml-source").value`);
    assert(concurrentSource.includes("hide empty description") && concurrentSource.includes("  --") && concurrentSource.includes("CTRL_Normal --> CTRL_Inhibited : unsafe control command"), "canvas connector edit discarded concurrent PlantUML structure");
    assert(!concurrentSource.includes("@asasbits"), "canvas connector edit exposed AsasBits metadata in the DSL editor");
    const connectorsBeforeUngroup = await count("#architecture-stage .uml-edge");
    await evaluate(`(() => { const diagram = activeArchitectureDiagram(); const system = diagram.elements.find(element => element.taggedValues.alias === "SYSTEM"); setArchitectureElementSelection(containedElementIds(diagram, system.id), system.id); renderArchitecture(); document.querySelector("#architecture-ungroup-selection").click(); })()`);
    assert(await count("#architecture-stage .uml-edge") === connectorsBeforeUngroup, "ungrouping nested states hid their connectors");
    assert(await evaluate(`(() => { const diagram = activeArchitectureDiagram(); const system = diagram.elements.find(element => element.taggedValues.alias === "SYSTEM"); const released = diagram.elements.filter(element => ["CAMERA", "CONTROL"].includes(element.taggedValues.alias)); const nodes = [...document.querySelectorAll("#architecture-stage .uml-node")]; const systemIndex = nodes.findIndex(node => node.dataset.id === system.id); return released.length === 2 && released.every(element => element.parentId === "" && element.view.z > system.view.z && nodes.findIndex(node => node.dataset.id === element.id) > systemIndex); })()`), "ungrouping painted the former outer shape over its released child shapes");
    assert(!await evaluate(`document.querySelector("#architecture-inspector").textContent.includes("Release nested contents")`), "legacy Release nested contents wording is still shown");
    await fill("#plantuml-source", 'diagram "Test architecture" {\n  component "Test controller" as TEST_CTRL\n  node "Test arm" as TEST_ARM\n  interface TEST_CTRL -> TEST_ARM : "Safe stop interface"\n}');
    await sleep(350);
  });

  await test("architecture inspector creates and explains executable constraints", async () => {
    await evaluate(`(() => { architectureSelectedId = activeArchitectureDiagram().elements.find(element => element.taggedValues.alias === "TEST_CTRL").id; renderArchitecture(); })()`);
    const shapeCount = await count("#architecture-stage .uml-node");
    await click("[data-add-component-constraint]");
    assert(await count("#architecture-constraint-assertion") === 1, "Add constraint did not open constraint fields in the inspector");
    assert(await evaluate(`document.querySelector(".constraint-rule-guide").textContent.includes("SELF") && document.querySelector(".constraint-rule-guide").textContent.includes("connected")`), "constraint inspector does not explain the component rule format");
    await fill("#architecture-constraint-name", "Controller exists");
    await fill("#architecture-constraint-assertion", "exists(SELF)");
    await fill("#architecture-constraint-message", "The controller alias must remain in the architecture.");
    await evaluate(`document.querySelector("#architecture-constraint-message").dispatchEvent(new Event("change", { bubbles: true }))`);
    assert(await evaluate(`document.querySelector("#plantuml-source").value.includes('constraint "Controller exists"') && document.querySelector("#plantuml-source").value.includes('assert "exists(SELF)"')`), "component constraint was not synchronized into its component source block");
    assert(await count("#architecture-stage .uml-node") === shapeCount, "component constraint incorrectly created a diagram shape");
    assert(await evaluate(`activeArchitectureDiagram().elements.some(element => element.kind === "constraint")`) === false, "constraint remains in the UML element collection");
    await evaluate(`(() => { architectureSelectedId = activeArchitectureDiagram().elements.find(element => element.taggedValues.alias === "TEST_CTRL").id; renderArchitecture(); })()`);
    await fill("#architecture-element-alias", "TEST_CONTROLLER");
    assert(await evaluate(`activeArchitectureDiagram().elements.find(element => element.taggedValues.alias === "TEST_CONTROLLER").properties.constraints.length`) === 1, "component constraint was lost when its component alias changed");
    assert(await count("#render-btn") === 0, "redundant Apply source button is still present");
  });

  await test("native architecture verification evaluates and exports constraint assertions", async () => {
    await fill("#plantuml-source", 'diagram component "Verified architecture" {\n  component "Scanner" as SCANNER {\n    constraint "Stop path exists" {\n      assert "reachable(SELF, ROBOT) and connected(SELF, PLC, \\"interfaceConnector\\")"\n      message "Protective stop path is incomplete."\n    }\n  }\n  component "Safety PLC" as PLC\n  component "Robot" as ROBOT {\n    constraint "Reverse path absent" {\n      assert "connected(SELF, SCANNER)"\n      severity "warning"\n      message "Reverse path is intentionally absent."\n    }\n  }\n  interface SCANNER -> PLC : "protective field"\n  dependency PLC -> ROBOT : "safe stop"\n}');
    await click("#architecture-verify-btn");
    assert(await evaluate(`architectureVerification.format`) === "asasbits-architecture-verification", "verification report format is incorrect");
    assert(await evaluate(`architectureVerification.summary.pass`) === 1, "passing assertion was not reported");
    assert(await evaluate(`architectureVerification.summary.warning`) === 1, "warning assertion was not reported");
    assert(await count("#architecture-verification-results .verification-result") === 2, "verification results were not rendered");
    assert(await evaluate(`activeArchitectureDiagram().elements.find(element => element.taggedValues.alias === "SCANNER").properties.constraints[0].assertion.includes("reachable")`), "constraint assertion was not stored on its component");
    await click('[data-verification-select]:not([data-verification-select=""])');
    assert(await count("#architecture-constraint-assertion") === 1, "verification result did not select its constraint");
    await fill("#architecture-constraint-message", "Updated reviewer guidance.");
    await evaluate(`document.querySelector("#architecture-constraint-message").dispatchEvent(new Event("change", { bubbles: true }))`);
    assert(await evaluate(`document.querySelector("#plantuml-source").value.includes('message "Updated reviewer guidance."')`), "constraint inspector did not synchronize the failure message to source");
    assert(await evaluate(`architectureVerification === null`), "verification results were not invalidated after a model edit");
    await click("#architecture-verify-btn");
    await evaluate(`HTMLAnchorElement.prototype.click = function () { window.__verificationDownload = this.download; };`);
    await evaluate(`document.querySelector("#architecture-export-verification-json").click()`);
    assert(await evaluate(`window.__verificationDownload`) === "verified-architecture-verification.json", "JSON verification export has the wrong filename");
    await evaluate(`document.querySelector("#architecture-export-verification-html").click()`);
    assert(await evaluate(`window.__verificationDownload`) === "verified-architecture-verification.html", "HTML verification export has the wrong filename");
  });

  await test("architecture layout selection applies immediately", async () => {
    const beforeRevision = await evaluate(`activeArchitectureDiagram().revision`);
    await fill("#architecture-layout", "matrix");
    assert(await evaluate(`activeArchitectureDiagram().view.style.layoutMode`) === "matrix", "selected architecture layout was not applied");
    assert(await evaluate(`activeArchitectureDiagram().revision`) > beforeRevision, "layout selection did not revise the architecture");
    assert(await count("#architecture-layout-btn") === 0, "redundant Layout button is still present");
  });

  await test("architecture canvas fits, detaches, and resizes its panes", async () => {
    await evaluate(`showView("architecture", "replace")`);
    assert(await evaluate(`[".architecture-palette", ".architecture-inspector"].every(selector => ["auto", "scroll"].includes(getComputedStyle(document.querySelector(selector)).overflowY))`), "palette and inspector are not independently scrollable");
    assert(await count("#component-list, #component-count, #architecture-outline") === 0, "removed component scope or model outline controls are still present");
    assert(await evaluate(`(() => { const panel = document.querySelector(".canvas-organization-panel"); const layers = document.querySelector("#architecture-layers"); const inspector = document.querySelector(".architecture-inspector"); const style = getComputedStyle(layers); return Boolean(panel && layers && panel.getBoundingClientRect().top >= inspector.getBoundingClientRect().top && ["auto", "scroll"].includes(style.overflowY)); })()`), "canvas organization is not visible at the top of the scrollable inspector");
    assert(await evaluate(`(() => { const card = document.querySelector(".architecture-canvas-card"); const tools = document.querySelector(".canvas-topline"); return card.scrollWidth <= card.clientWidth + 1 && tools.scrollWidth <= tools.clientWidth + 1; })()`), "canvas controls overflow their pane");
    assert(await evaluate(`(() => { const card = document.querySelector(".architecture-canvas-card").getBoundingClientRect(); const inspector = document.querySelector(".architecture-inspector").getBoundingClientRect(); return inspector.top >= card.bottom - 1 || card.right <= inspector.left + 1; })()`), "canvas overlaps the inspector pane");
    await evaluate(`architectureZoom = 2.5; renderArchitecture();`);
    await click("#architecture-fit-btn");
    assert(await evaluate(`architectureZoom`) < 2.5, "Fit did not resize the complete diagram into the canvas");
    assert(await evaluate(`document.querySelector("#architecture-zoom-value").textContent`) === `${Math.round(await evaluate(`architectureZoom`) * 100)}%`, "Fit did not update the visible zoom value");
    const fittedViewport = JSON.parse(await evaluate(`(() => { const canvas = document.querySelector("#architecture-canvas"); const stage = document.querySelector("#architecture-stage"); const svg = stage.querySelector("svg"); const width = Number(svg.getAttribute("width")) * architectureZoom; const height = Number(svg.getAttribute("height")) * architectureZoom; const availableWidth = canvas.getBoundingClientRect().width - 32; const availableHeight = canvas.getBoundingClientRect().height - 32; return JSON.stringify({ width, height, availableWidth, availableHeight, zoom: architectureZoom, marginLeft: parseFloat(stage.style.marginLeft), marginTop: parseFloat(stage.style.marginTop) }); })()`));
    assert(fittedViewport.width <= fittedViewport.availableWidth + 1 && fittedViewport.height <= fittedViewport.availableHeight + 1 && (fittedViewport.zoom === 2.5 || Math.abs(fittedViewport.width - fittedViewport.availableWidth) < 2 || Math.abs(fittedViewport.height - fittedViewport.availableHeight) < 2) && fittedViewport.marginLeft >= 0 && fittedViewport.marginTop >= 0, `Fit did not use and center within the complete visible canvas viewport: ${JSON.stringify(fittedViewport)}`);
    await click("#architecture-detach-btn");
    assert(await evaluate(`document.querySelector("#architecture-detached-dialog").open`), "Detach did not open the large diagram viewer");
    assert(await count("#architecture-detached-stage svg") === 1, "detached viewer did not render the active diagram");
    await click("#architecture-detached-fit");
    assert(await evaluate(`detachedArchitectureZoom`) > 0, "detached Fit did not calculate a valid scale");
    const detachedNestedDrag = await evaluate(`(() => {
      mutateArchitecture(diagram => {
        const parent = createElement("state", "Detached parent", 120, 120); parent.id = "detached-parent"; parent.view.width = 420; parent.view.height = 260;
        const child = createElement("state", "Detached child", 210, 210); child.id = "detached-child"; child.parentId = parent.id; child.view.width = 130; child.view.height = 70;
        diagram.elements.push(parent, child); diagram.modelElementIds.push(parent.id, child.id);
      });
      const childNode = document.querySelector('#architecture-detached-stage .uml-node[data-id="detached-child"]');
      childNode.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
      const diagram = activeArchitectureDiagram(); const parent = diagram.elements.find(item => item.id === "detached-parent"); const child = diagram.elements.find(item => item.id === "detached-child");
      const before = { parentX: parent.view.x, parentY: parent.view.y, childX: child.view.x, childY: child.view.y };
      const selectedNode = document.querySelector('#architecture-detached-stage .uml-node[data-id="detached-child"]'); const box = selectedNode.getBoundingClientRect();
      selectedNode.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 76, clientX: box.left + 8, clientY: box.top + 8 }));
      window.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 76, clientX: box.left + 38, clientY: box.top + 28 }));
      window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 76, clientX: box.left + 38, clientY: box.top + 28 }));
      const updatedParent = activeArchitectureDiagram().elements.find(item => item.id === "detached-parent"); const updatedChild = activeArchitectureDiagram().elements.find(item => item.id === "detached-child");
      return architectureSelectedId === "detached-child" && updatedChild.parentId === updatedParent.id && (updatedChild.view.x !== before.childX || updatedChild.view.y !== before.childY) && updatedParent.view.x === before.parentX && updatedParent.view.y === before.parentY;
    })()`);
    assert(detachedNestedDrag, "double-click drill-in did not move a nested shape independently in detached mode");
    const detachedDrag = await evaluate(`(() => {
      const diagram = activeArchitectureDiagram(); const element = diagram.elements.find(item => !item.parentId && item.kind !== "package");
      const before = { x: element.view.x, y: element.view.y };
      const node = document.querySelector('#architecture-detached-stage .uml-node[data-id="' + element.id + '"]'); const box = node.getBoundingClientRect();
      node.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 77, clientX: box.left + 10, clientY: box.top + 10 }));
      window.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 77, clientX: box.left + 90, clientY: box.top + 55 }));
      window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 77, clientX: box.left + 90, clientY: box.top + 55 }));
      const updated = activeArchitectureDiagram().elements.find(item => item.id === element.id);
      return updated.view.x !== before.x || updated.view.y !== before.y;
    })()`);
    assert(detachedDrag, "detached canvas did not move a shape with the mouse");
    await evaluate(`document.querySelector("#architecture-detached-stage .uml-node").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))`);
    assert(await count("#architecture-detached-stage .selection-handle") > 0, "detached canvas does not expose resize handles for its selection");
    const detachedResize = await evaluate(`(() => {
      const id = architectureSelectedId; const before = activeArchitectureDiagram().elements.find(item => item.id === id)?.view.width;
      const handle = document.querySelector('#architecture-detached-stage .resize-boundary-handle[data-resize-handle="e"]'); const box = handle.getBoundingClientRect();
      handle.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 78, clientX: box.left + 2, clientY: box.top + 2 }));
      window.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 78, clientX: box.left + 62, clientY: box.top + 2 }));
      window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 78, clientX: box.left + 62, clientY: box.top + 2 }));
      return activeArchitectureDiagram().elements.find(item => item.id === id)?.view.width > before;
    })()`);
    assert(detachedResize, "detached canvas resize handles did not resize the selected shape");
    await fill("#architecture-detached-layout", "matrix");
    assert(await evaluate(`activeArchitectureDiagram().view.style.layoutMode`) === "matrix", "detached layout control did not update the diagram");
    await click("#architecture-detached-dialog [data-close-dialog]");
    const paletteBefore = await evaluate(`architecturePaneSizes.palette`);
    await evaluate(`document.querySelector("#architecture-palette-splitter").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }))`);
    assert(await evaluate(`architecturePaneSizes.palette`) === paletteBefore + 10, "palette splitter did not resize the workbench");
    assert(await evaluate(`JSON.parse(localStorage.getItem("asasbits-architecture-pane-sizes")).palette`) === paletteBefore + 10, "resized pane width was not persisted");
    assert(await evaluate(`getComputedStyle(document.querySelector("#architecture-palette-splitter")).cursor`) === "col-resize", "pane splitter is not exposed as a mouse resize control");
    await evaluate(`architectureZoom = 1; renderArchitecture(); document.querySelector("#architecture-canvas").scrollTo(0, 0);`);
  });

  await test("real-time software elements preserve AADL, AUTOSAR, and UML semantics", async () => {
    await fill("#plantuml-source", 'diagram "Runtime architecture" {\n  process "Brake application" as BRAKE_PROCESS\n  thread "Wheel-speed acquisition" as SPEED_THREAD\n  task "10 ms control task" as CONTROL_TASK\n  executable "brake-control.elf" as BRAKE_ELF\n  BRAKE_PROCESS *-- SPEED_THREAD : "contains"\n  SPEED_THREAD ..> CONTROL_TASK : "mapped to"\n  CONTROL_TASK ..> BRAKE_ELF : "implemented by"\n}');
    await sleep(350);
    assert(await evaluate(`activeArchitectureDiagram().type`) === "deployment", "real-time software model was not inferred as a deployment diagram");
    assert(await count("#architecture-stage .uml-process[data-profile='AADL']") === 1, "AADL process notation is missing");
    assert(await count("#architecture-stage .uml-thread[data-profile='AADL']") === 1, "AADL thread notation is missing");
    assert(await count("#architecture-stage .uml-task[data-profile='AUTOSAR']") === 1, "AUTOSAR task notation is missing");
    assert(await evaluate(`document.querySelector("#architecture-stage").textContent.includes("UML artifact")`), "executable software is not rendered as a UML artifact");
    assert(await evaluate(`document.querySelector("#plantuml-source").value.includes('executable "brake-control.elf" as BRAKE_ELF')`), "executable DSL keyword was not preserved");
    assert(await evaluate(`state.components.some(item => item.id === "BRAKE_PROCESS") && state.components.some(item => item.id === "BRAKE_ELF")`), "real-time software elements are unavailable to downstream analyses");
    await fill("#plantuml-source", 'diagram "Test architecture" {\n  component "Test controller" as TEST_CTRL\n  node "Test arm" as TEST_ARM\n  interface TEST_CTRL -> TEST_ARM : "Safe stop interface"\n}');
    await sleep(350);
  });

  await test("professional PlantUML themes and layout directives render and round-trip", async () => {
    await fill("#plantuml-source", '@startuml\n!theme spacelab\n!pragma layout smetana\nleft to right direction\nskinparam linetype ortho\nskinparam nodesep 44\nskinparam ranksep 96\nskinparam shadowing true\nskinparam roundcorner 12\nskinparam componentStyle rectangle\nskinparam component {\n  BackgroundColor #F4F8FC\n  BorderColor #315A7D\n  FontColor #17324D\n}\npackage "Platform" as PLATFORM {\n  component "Gateway" as GATEWAY\n  component "Safety monitor" as MONITOR\n}\nGATEWAY ..> MONITOR : health status\n@enduml');
    await sleep(350);
    assert(await evaluate(`(() => { const profile = activeArchitectureDiagram().view.style.renderProfile; return profile.theme === "spacelab" && profile.engine === "smetana" && profile.direction === "LR" && profile.nodeSpacing === 44 && profile.rankSpacing === 96 && profile.shadowing && profile.roundCorner === 12; })()`), "professional PlantUML rendering profile was not applied");
    assert(await evaluate(`document.querySelector("#architecture-diagram-meta").textContent.includes("spacelab · LR · rounded-orthogonal")`), "active rendering profile is not visible in the diagram status");
    assert(await evaluate(`(() => { const gateway = activeArchitectureDiagram().elements.find(item => item.taggedValues.alias === "GATEWAY"); const node = document.querySelector('#architecture-stage .uml-node[data-id="' + gateway.id + '"]'); return node.querySelectorAll("rect").length === 1 && !node.textContent.includes("«component»") && node.querySelector("rect").getAttribute("fill").toLowerCase() === "#f4f8fc" && getComputedStyle(node).filter !== "none"; })()`), "theme colors, rectangle component style, or shadows were not rendered");
    assert(await evaluate(`activeArchitectureDiagram().relationships[0].route.path`) === "rounded-orthogonal", "PlantUML line routing directive was not applied");
    await evaluate(`(() => { const diagram = activeArchitectureDiagram(); diagram.elements.find(item => item.taggedValues.alias === "GATEWAY").name = "Gateway service"; syncArchitectureContext(diagram); renderArchitecture(); })()`);
    assert(await evaluate(`(() => { const source = document.querySelector("#plantuml-source").value; return source.includes("!theme spacelab") && source.includes("skinparam component {") && source.includes('component "Gateway service" as GATEWAY'); })()`), "professional rendering directives were lost after a canvas edit");
    await fill("#plantuml-source", 'diagram "Test architecture" {\n  component "Test controller" as TEST_CTRL\n  node "Test arm" as TEST_ARM\n  interface TEST_CTRL -> TEST_ARM : "Safe stop interface"\n}');
    await sleep(350);
  });

  await test("PlantUML packages nest components and move as canvas groups", async () => {
    await fill("#plantuml-source", '@startuml\ntitle Nested architecture\npackage "Control system" as CONTROL {\n  component "Safety PLC" as PLC\n  package "Field devices" as FIELD {\n    component "Area scanner" as SCANNER\n  }\n}\nPLC --> SCANNER : protective field\n@enduml');
    await sleep(350);
    assert(await evaluate(`(() => { const items = Object.fromEntries(activeArchitectureDiagram().elements.map(item => [item.taggedValues.alias, item])); return items.PLC.parentId === items.CONTROL.id && items.FIELD.parentId === items.CONTROL.id && items.SCANNER.parentId === items.FIELD.id; })()`), "PlantUML package membership was not represented on the canvas");
    assert(await evaluate(`(() => { const diagram = activeArchitectureDiagram(); const items = Object.fromEntries(diagram.elements.map(item => [item.taggedValues.alias, item])); const control = items.CONTROL; return diagram.view.style.layoutMode === "plantuml-nested" && [items.PLC, items.FIELD, items.SCANNER].every(item => item.view.x >= control.view.x && item.view.y >= control.view.y && item.view.x + item.view.width <= control.view.x + control.view.width && item.view.y + item.view.height <= control.view.y + control.view.height); })()`), "PlantUML import did not size and lay out the package around its nested content");
    await evaluate(`(() => { const scanner = activeArchitectureDiagram().elements.find(item => item.taggedValues.alias === "SCANNER"); document.querySelector('#architecture-stage .uml-node[data-id="' + scanner.id + '"]').dispatchEvent(new MouseEvent("click", { bubbles: true })); })()`);
    assert(await count("#architecture-stage [data-selected-group='true']") === 1 && await evaluate(`architectureSelectedIds.size`) === 4, "nested PlantUML content was not automatically selected as one container group");
    assert(!(await evaluate(`document.querySelector("#architecture-ungroup-btn").disabled`)), "automatic package group cannot be released");
    await evaluate(`(() => { const scanner = activeArchitectureDiagram().elements.find(item => item.taggedValues.alias === "SCANNER"); document.querySelector('#architecture-stage .uml-node[data-id="' + scanner.id + '"]').dispatchEvent(new MouseEvent("click", { bubbles: true })); })()`);
    assert(await evaluate(`(() => { const items = Object.fromEntries(activeArchitectureDiagram().elements.map(item => [item.taggedValues.alias, item])); return document.querySelector("#architecture-element-parent").value === items.FIELD.id; })()`), "nested package membership is missing from the inspector");
    await fill("#architecture-element-parent", "");
    assert(await evaluate(`(() => { const semantic = parseArchitectureDsl(document.querySelector("#plantuml-source").value.replace(/^'.*$/gm, "")); return !semantic.elements.find(item => item.taggedValues.alias === "SCANNER").parentId; })()`), "moving an element to the top level did not update standard PlantUML");
    const canvasRenested = await evaluate(`(() => {
      const scanner = activeArchitectureDiagram().elements.find(item => item.taggedValues.alias === "SCANNER"); const node = document.querySelector('#architecture-stage .uml-node[data-id="' + scanner.id + '"]');
      node.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 70, clientX: 180, clientY: 180 }));
      window.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 70, clientX: 188, clientY: 180 }));
      window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 70, clientX: 188, clientY: 180 }));
      const semantic = parseArchitectureDsl(document.querySelector("#plantuml-source").value.replace(/^'.*$/gm, "")); const items = Object.fromEntries(semantic.elements.map(item => [item.taggedValues.alias, item]));
      return items.SCANNER.parentId === items.FIELD.id;
    })()`);
    assert(canvasRenested, "dragging a component into a package did not regenerate nested PlantUML");
    const movedTogether = await evaluate(`(() => {
      const diagram = activeArchitectureDiagram(); const items = Object.fromEntries(diagram.elements.map(item => [item.taggedValues.alias, item]));
      const before = { packageX: items.CONTROL.view.x, packageY: items.CONTROL.view.y, childX: items.SCANNER.view.x, childY: items.SCANNER.view.y };
      const node = document.querySelector('#architecture-stage .uml-node[data-id="' + items.CONTROL.id + '"]');
      node.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 71, clientX: 200, clientY: 200 }));
      window.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 71, clientX: 240, clientY: 225 }));
      window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 71, clientX: 240, clientY: 225 }));
      const updated = Object.fromEntries(activeArchitectureDiagram().elements.map(item => [item.taggedValues.alias, item]));
      return updated.CONTROL.view.x - before.packageX === updated.SCANNER.view.x - before.childX && updated.CONTROL.view.y - before.packageY === updated.SCANNER.view.y - before.childY;
    })()`);
    assert(movedTogether, "moving a package did not preserve its nested canvas layout");
    assert(await evaluate(`document.querySelector("#plantuml-source").value.includes('package "Control system" as CONTROL {')`), "nested package syntax was not retained in PlantUML");
    await fill("#plantuml-source", 'diagram "Test architecture" {\n  component "Test controller" as TEST_CTRL\n  node "Test arm" as TEST_ARM\n  interface TEST_CTRL -> TEST_ARM : "Safe stop interface"\n}');
    await sleep(350);
    await evaluate(`architectureSuppressClick = false`);
  });

  await test("every PlantUML shape can contain nested shapes on the canvas", async () => {
    await fill("#plantuml-source", '@startuml\ntitle Nested shapes\nrectangle "Outer rectangle" as OUTER {\n  rectangle "Inner rectangle" as INNER {\n    component "Nested controller" as CTRL\n  }\n  ellipse "Inspection zone" as ZONE {\n    diamond "Decision cell" as DECISION\n  }\n}\nCTRL --> DECISION : status\n@enduml');
    await sleep(350);
    const nested = await evaluate(`(() => {
      const diagram = activeArchitectureDiagram();
      const items = Object.fromEntries(diagram.elements.map(item => [item.taggedValues.alias, item]));
      const contained = (child, parent) => child.view.x >= parent.view.x && child.view.y >= parent.view.y && child.view.x + child.view.width <= parent.view.x + parent.view.width && child.view.y + child.view.height <= parent.view.y + parent.view.height;
      const order = [...document.querySelectorAll("#architecture-stage .uml-node")].map(node => node.dataset.id);
      return {
        parents: items.INNER.parentId === items.OUTER.id && items.CTRL.parentId === items.INNER.id && items.ZONE.parentId === items.OUTER.id && items.DECISION.parentId === items.ZONE.id,
        contained: contained(items.INNER, items.OUTER) && contained(items.CTRL, items.INNER) && contained(items.ZONE, items.OUTER) && contained(items.DECISION, items.ZONE),
        renderOrder: order.indexOf(items.OUTER.id) < order.indexOf(items.INNER.id) && order.indexOf(items.INNER.id) < order.indexOf(items.CTRL.id),
        layout: diagram.view.style.layoutMode
      };
    })()`);
    assert(nested.parents, "nested non-package PlantUML blocks were not represented by canvas parent IDs");
    assert(nested.contained && nested.layout === "plantuml-nested", "nested shapes were not laid out within their immediate parent shapes");
    assert(nested.renderOrder, "parent shapes were not rendered beneath their nested children");

    const movedTogether = await evaluate(`(() => {
      const diagram = activeArchitectureDiagram(); const items = Object.fromEntries(diagram.elements.map(item => [item.taggedValues.alias, item]));
      const before = Object.fromEntries(["OUTER", "INNER", "CTRL", "ZONE", "DECISION"].map(alias => [alias, { x: items[alias].view.x, y: items[alias].view.y }]));
      setArchitectureElementSelection([items.OUTER.id, ...architectureDescendantIds(items.OUTER.id, diagram)], items.OUTER.id);
      nudgeArchitectureSelection("ArrowRight", true);
      const after = Object.fromEntries(activeArchitectureDiagram().elements.map(item => [item.taggedValues.alias, item]));
      return ["OUTER", "INNER", "CTRL", "ZONE", "DECISION"].every(alias => after[alias].view.x - before[alias].x === 10 && after[alias].view.y === before[alias].y);
    })()`);
    assert(movedTogether, "moving a non-package parent did not move every nested descendant");

    const inspector = await evaluate(`(() => {
      const diagram = activeArchitectureDiagram(); const items = Object.fromEntries(diagram.elements.map(item => [item.taggedValues.alias, item]));
      selectArchitectureElement(items.CTRL, false, true); selectArchitectureElement(items.CTRL, false, true); renderArchitecture();
      const parent = document.querySelector("#architecture-element-parent");
      return { selected: parent.value === items.INNER.id, zoneAvailable: [...parent.options].some(option => option.value === items.ZONE.id), outerExcluded: ![...parent.options].some(option => option.value === items.CTRL.id) };
    })()`);
    assert(inspector.selected && inspector.zoneAvailable && inspector.outerExcluded, "the nesting inspector did not offer valid non-package parent shapes");
    const zoneId = await evaluate(`activeArchitectureDiagram().elements.find(item => item.taggedValues.alias === "ZONE").id`);
    await fill("#architecture-element-parent", zoneId);
    const synchronized = await evaluate(`(() => {
      const diagram = activeArchitectureDiagram(); const items = Object.fromEntries(diagram.elements.map(item => [item.taggedValues.alias, item]));
      const semantic = parseArchitectureDsl(document.querySelector("#plantuml-source").value.replace(/^'.*$/gm, ""));
      const parsed = Object.fromEntries(semantic.elements.map(item => [item.taggedValues.alias, item]));
      return items.CTRL.parentId === items.ZONE.id && parsed.CTRL.parentId === parsed.ZONE.id && items.CTRL.view.x >= items.ZONE.view.x && items.CTRL.view.y >= items.ZONE.view.y && items.CTRL.view.x + items.CTRL.view.width <= items.ZONE.view.x + items.ZONE.view.width && items.CTRL.view.y + items.CTRL.view.height <= items.ZONE.view.y + items.ZONE.view.height;
    })()`);
    assert(synchronized, "canvas reparenting into a non-package shape did not update PlantUML or preserve visual containment");
    assert(await evaluate(`document.querySelector("#plantuml-source").value.includes('rectangle "Outer rectangle" as OUTER {') && document.querySelector("#plantuml-source").value.includes('ellipse "Inspection zone" as ZONE {')`), "generic nested PlantUML blocks were not retained after a canvas edit");
    const draggedRectangle = JSON.parse(await evaluate(`(() => {
      const diagram = activeArchitectureDiagram();
      const parent = createElement("rectangle", "Drag parent", 460, 180, 180, 92); parent.taggedValues.alias = "DRAG_PARENT";
      const child = createElement("rectangle", "Drag child", 120, 180, 180, 92); child.taggedValues.alias = "DRAG_CHILD";
      diagram.elements = [parent, child]; diagram.modelElementIds = [parent.id, child.id]; diagram.relationships = []; diagram.groups = [];
      diagram.view.style.snapToGrid = false; diagram.view.style.snapToShapes = false;
      setArchitectureElementSelection([]); syncArchitectureContext(diagram); renderArchitecture();
      const node = document.querySelector('#architecture-stage .uml-node[data-id="' + child.id + '"]');
      const startX = 160; const startY = 220;
      // Deliberately drop with only the child's centre inside the same-sized
      // rectangle. A human should not need pixel-perfect full overlap.
      const endX = startX + (parent.view.x - child.view.x + 40) * architectureZoom;
      const endY = startY + 20 * architectureZoom;
      node.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 74, clientX: startX, clientY: startY }));
      window.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 74, clientX: endX, clientY: endY }));
      window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 74, clientX: endX, clientY: endY }));
      const current = activeArchitectureDiagram(); const currentParent = current.elements.find(item => item.id === parent.id); const currentChild = current.elements.find(item => item.id === child.id);
      const semantic = parseArchitectureDsl(document.querySelector("#plantuml-source").value.replace(/^'.*$/gm, ""));
      const parsed = Object.fromEntries(semantic.elements.map(item => [item.taggedValues.alias, item]));
      return JSON.stringify({
        parentId: currentChild.parentId,
        expectedParentId: currentParent.id,
        left: currentChild.view.x - currentParent.view.x,
        top: currentChild.view.y - currentParent.view.y,
        right: currentParent.view.x + currentParent.view.width - currentChild.view.x - currentChild.view.width,
        bottom: currentParent.view.y + currentParent.view.height - currentChild.view.y - currentChild.view.height,
        dslNested: parsed.DRAG_CHILD?.parentId === parsed.DRAG_PARENT?.id,
        source: document.querySelector("#plantuml-source").value
      });
    })()`));
    assert(draggedRectangle.parentId === draggedRectangle.expectedParentId && draggedRectangle.left >= 24 && draggedRectangle.top >= 52 && draggedRectangle.right >= 24 && draggedRectangle.bottom >= 24, `dragging one default rectangle into another did not create visible padded containment: ${JSON.stringify(draggedRectangle)}`);
    assert(draggedRectangle.dslNested && draggedRectangle.source.includes('rectangle "Drag parent" as DRAG_PARENT {'), "rectangle-to-rectangle drag did not regenerate nested PlantUML");
    const nestedResize = JSON.parse(await evaluate(`(() => {
      const diagram = activeArchitectureDiagram(); const parent = diagram.elements.find(item => item.taggedValues.alias === "DRAG_PARENT"); const child = diagram.elements.find(item => item.taggedValues.alias === "DRAG_CHILD");
      setArchitectureElementSelection([child.id], child.id); renderArchitecture();
      const handle = document.querySelector('#architecture-stage .selection-handle[data-element-id="' + child.id + '"][data-resize-handle="e"]');
      const box = handle.getBoundingClientRect(); const x = box.left + box.width / 2; const y = box.top + box.height / 2;
      handle.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 75, clientX: x, clientY: y }));
      window.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 75, clientX: x + 80, clientY: y }));
      window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 75, clientX: x + 80, clientY: y }));
      const current = activeArchitectureDiagram(); const updatedParent = current.elements.find(item => item.id === parent.id); const updatedChild = current.elements.find(item => item.id === child.id);
      const beforeLocked = { parentX: updatedParent.view.x, childX: updatedChild.view.x };
      current.layers.push({ id: "locked-nesting", name: "Locked nesting", visible: true, locked: true }); updatedChild.layerId = "locked-nesting";
      setArchitectureElementSelection([updatedParent.id, updatedChild.id], updatedParent.id); const nudged = nudgeArchitectureSelection("ArrowRight", true);
      const lockedAtomic = !nudged && updatedParent.view.x === beforeLocked.parentX && updatedChild.view.x === beforeLocked.childX;
      updatedChild.layerId = current.layers[0].id; current.layers = current.layers.filter(layer => layer.id !== "locked-nesting");
      const semantic = parseArchitectureDsl(document.querySelector("#plantuml-source").value.replace(/^'.*$/gm, "")); const parsed = Object.fromEntries(semantic.elements.map(item => [item.taggedValues.alias, item]));
      return JSON.stringify({
        contained: updatedChild.view.x >= updatedParent.view.x + 24 && updatedChild.view.y >= updatedParent.view.y + 52 && updatedChild.view.x + updatedChild.view.width <= updatedParent.view.x + updatedParent.view.width - 24 && updatedChild.view.y + updatedChild.view.height <= updatedParent.view.y + updatedParent.view.height - 24,
        expanded: updatedChild.view.width > 180 && updatedParent.view.width >= updatedChild.view.width + 48,
        dslNested: parsed.DRAG_CHILD?.parentId === parsed.DRAG_PARENT?.id,
        lockedAtomic
      });
    })()`));
    assert(nestedResize.contained && nestedResize.expanded && nestedResize.dslNested, `resizing a nested rectangle did not grow its parent and preserve DSL containment: ${JSON.stringify(nestedResize)}`);
    assert(nestedResize.lockedAtomic, "a locked descendant allowed its parent tree to split during keyboard movement");
    await fill("#plantuml-source", 'diagram "Test architecture" {\n  component "Test controller" as TEST_CTRL\n  node "Test arm" as TEST_ARM\n  interface TEST_CTRL -> TEST_ARM : "Safe stop interface"\n}');
    await sleep(350);
  });

  await test("canvas elements group and ungroup like a professional diagram editor", async () => {
    const grouped = await evaluate(`(() => {
      const diagram = activeArchitectureDiagram(); const first = diagram.elements[0]; const second = diagram.elements[1];
      setArchitectureElementSelection([first.id, second.id], first.id); renderArchitecture();
      document.querySelector("#architecture-group-btn").click();
      return diagram !== activeArchitectureDiagram() && activeArchitectureDiagram().groups.length === 1 && !document.querySelector("#plantuml-source").value.includes("@asasbits");
    })()`);
    assert(grouped, "manual group was not persisted in the model or exposed private metadata in the DSL editor");
    assert(await count("#architecture-stage [data-selected-group='true']") === 1, "manual group bounds are not shown");
    const doubleClickDrillsIntoGroup = await evaluate(`(() => { const diagram = activeArchitectureDiagram(); const firstId = diagram.groups[0].memberIds[0]; const activateTwice = selector => { for (let index = 0; index < 2; index++) { const target = document.querySelector(selector); target.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 120 + index, clientX: 180, clientY: 180 })); target.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 0, pointerId: 120 + index, clientX: 180, clientY: 180 })); target.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 180, clientY: 180 })); } }; activateTwice('#architecture-stage .uml-node[data-id="' + firstId + '"]'); const shapeSelected = architectureSelectedIds.size === 1 && architectureSelectedIds.has(firstId); const connector = diagram.relationships.find(rel => diagram.groups[0].memberIds.includes(rel.source) && diagram.groups[0].memberIds.includes(rel.target)); let connectorSelected = true; if (connector) { renderArchitecture(); activateTwice('#architecture-stage .uml-edge[data-id="' + connector.id + '"]'); connectorSelected = architectureSelectedIds.size === 1 && architectureSelectedIds.has("edge:" + connector.id); } architectureSuppressClick = false; setArchitectureElementSelection(diagram.groups[0].memberIds, firstId); renderArchitecture(); return shapeSelected && connectorSelected; })()`);
    assert(doubleClickDrillsIntoGroup, "double-click did not select an individual shape or connector inside its group");
    const orderingWorks = await evaluate(`(() => { const diagram = activeArchitectureDiagram(); const group = diagram.groups[0]; const firstId = group.memberIds[0]; setArchitectureElementSelection([firstId], firstId); renderArchitecture(); document.querySelector('[data-order="front"]').click(); const frontZ = activeArchitectureDiagram().elements.find(item => item.id === firstId).view.z; document.querySelector('[data-order="back"]').click(); const backZ = activeArchitectureDiagram().elements.find(item => item.id === firstId).view.z; const connector = activeArchitectureDiagram().relationships.find(rel => group.memberIds.includes(rel.source) && group.memberIds.includes(rel.target)); if (!connector) return frontZ > backZ; setArchitectureElementSelection(["edge:" + connector.id], "edge:" + connector.id); renderArchitecture(); document.querySelector('[data-order="front"]').click(); return frontZ > backZ && activeArchitectureDiagram().relationships.find(rel => rel.id === connector.id).z > 0; })()`);
    assert(orderingWorks, "front/back ordering did not apply to both shapes and connectors");
    const individualSelection = await evaluate(`(() => {
      const diagram = activeArchitectureDiagram(); const group = diagram.groups[0]; const first = diagram.elements.find(item => item.id === group.memberIds[0]);
      setArchitectureElementSelection(group.memberIds, group.memberIds[0]);
      selectArchitectureElement(first, false, true);
      const shapeSelected = architectureSelectedIds.size === 1 && architectureSelectedIds.has(first.id);
      const connector = diagram.relationships.find(rel => group.memberIds.includes(rel.source) && group.memberIds.includes(rel.target));
      if (connector) toggleArchitectureRelationshipSelection(connector.id, false);
      const connectorSelected = !connector || (architectureSelectedIds.size === 1 && architectureSelectedIds.has("edge:" + connector.id));
      setArchitectureElementSelection(group.memberIds, group.memberIds[0]); renderArchitecture();
      return shapeSelected && connectorSelected;
    })()`);
    assert(individualSelection, "individual shapes and connectors cannot be selected while their group remains intact");
    const movedTogether = await evaluate(`(() => {
      const diagram = activeArchitectureDiagram(); const [firstId, secondId] = diagram.groups[0].memberIds; const first = diagram.elements.find(item => item.id === firstId); const second = diagram.elements.find(item => item.id === secondId); const before = { firstX: first.view.x, secondX: second.view.x };
      const node = document.querySelector('#architecture-stage .uml-node[data-id="' + firstId + '"]');
      node.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 72, clientX: 180, clientY: 180 }));
      window.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 72, clientX: 220, clientY: 180 }));
      window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 72, clientX: 220, clientY: 180 }));
      const updated = activeArchitectureDiagram(); return updated.elements.find(item => item.id === firstId).view.x - before.firstX === updated.elements.find(item => item.id === secondId).view.x - before.secondX;
    })()`);
    assert(movedTogether, "manual group members did not move together");
    await evaluate(`architectureSuppressClick = false; document.querySelector("#architecture-ungroup-btn").click()`);
    assert(await evaluate(`activeArchitectureDiagram().groups.length`) === 0, "ungroup did not retain the elements independently");
    const shortcutsWork = await evaluate(`(() => {
      const diagram = activeArchitectureDiagram(); setArchitectureElementSelection(diagram.elements.slice(0, 2).map(item => item.id), diagram.elements[0].id); renderArchitecture();
      document.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, ctrlKey: true, key: "g" }));
      const grouped = activeArchitectureDiagram().groups.length === 1;
      document.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, ctrlKey: true, shiftKey: true, key: "u" }));
      return grouped && activeArchitectureDiagram().groups.length === 0;
    })()`);
    assert(shortcutsWork, "Ctrl/Cmd group and ungroup shortcuts did not update the canvas group");
    await fill("#plantuml-source", 'diagram "Test architecture" {\n  component "Test controller" as TEST_CTRL\n  node "Test arm" as TEST_ARM\n  interface TEST_CTRL -> TEST_ARM : "Safe stop interface"\n}');
    await sleep(350);
  });

  await test("inspector geometry is preserved separately from UML source", async () => {
    await evaluate(`(() => { const item = activeArchitectureDiagram().elements.find(element => element.taggedValues.alias === "TEST_CTRL"); document.querySelector('#architecture-stage .uml-node[data-id="' + item.id + '"]').dispatchEvent(new MouseEvent("click", { bubbles: true })); })()`);
    assert(await evaluate(`getComputedStyle(document.querySelector(".architecture-geometry-fields")).display`) === "grid", "architecture geometry controls are not arranged as a compact grid");
    const beforeSource = await evaluate(`document.querySelector("#plantuml-source").value`);
    await fill("#architecture-element-x", "333");
    await fill("#architecture-element-y", "222");
    await fill("#architecture-element-width", "250");
    await fill("#architecture-element-height", "120");
    await evaluate(`document.querySelector("#architecture-element-height").dispatchEvent(new Event("change", { bubbles: true }))`);
    const source = await evaluate(`document.querySelector("#plantuml-source").value`);
    assert(source === beforeSource, "inspector geometry reformatted or changed semantic UML source");
    assert(!/\bat\s+-?\d|\bsize\s+\d/.test(source), "inspector geometry leaked into UML source");
    await fill("#plantuml-source", source);
    await sleep(350);
    assert(await evaluate(`(() => { const item = activeArchitectureDiagram().elements.find(element => element.taggedValues.alias === "TEST_CTRL"); return item.view.x === 333 && item.view.y === 222 && item.view.width === 250 && item.view.height === 120; })()`), "source reapply discarded inspector geometry");
  });

  await test("native architecture inspector supports smooth text editing", async () => {
    await retry(async () => { assert(await count("#architecture-stage .uml-node") > 0, "architecture canvas did not render UML nodes"); });
    await evaluate(`(() => { const item = activeArchitectureDiagram().elements.find(element => element.taggedValues.alias === "TEST_CTRL"); document.querySelector('#architecture-stage .uml-node[data-id="' + item.id + '"]').dispatchEvent(new MouseEvent("click", { bubbles: true })); })()`);
    assert(await count("#architecture-element-name") === 1, "architecture element inspector did not open");
    assert(await evaluate(`(() => {
      const field = document.querySelector("#architecture-element-name");
      field.focus();
      for (const value of ["T", "Te", "Test controller commercial edit"]) {
        field.innerHTML = value;
        field.dispatchEvent(new Event("input", { bubbles: true }));
        if (document.activeElement !== field || field.textContent !== value) return false;
      }
      return true;
    })()`), "architecture inspector rebuilt or lost focus during text entry");
    await evaluate(`document.querySelector("#architecture-element-name").dispatchEvent(new Event("change", { bubbles: true }))`);
    assert(await evaluate(`activeArchitectureDiagram().elements.some(item => item.name === "Test controller commercial edit")`), "architecture inspector edit did not commit to the model");
    assert(await evaluate(`document.querySelector("#architecture-element-name").isContentEditable && document.querySelector("#architecture-element-stereotype").isContentEditable && document.querySelector("#architecture-element-docs").isContentEditable && document.querySelectorAll("#architecture-inspector .inspector-rich-toolbar [data-rich-command]").length >= 4`), "inspector Name, Stereotype, and Description are not draw.io-style rich-text editors");
    assert(await evaluate(`Array.from(document.querySelector('[data-rich-for="architecture-element-name"] [data-rich-style="font-size"]').options).map(item => item.value).join(",")`) === "10pt,12pt,18pt,24pt", "inspector text size presets are missing");
    assert(await evaluate(`!document.querySelector("#architecture-format-toolbar [data-rich-command], #architecture-format-toolbar [data-rich-style], #architecture-format-toolbar [data-rich-value]")`), "canvas toolbar still exposes rich-text controls that interfere with inspector fields");
    await evaluate(`(() => { const field = document.querySelector("#architecture-element-name"); field.innerHTML = '<font size="7" face="Georgia" color="#112233">Presentation title</font>'; field.dispatchEvent(new Event("input", { bubbles: true })); field.dispatchEvent(new Event("change", { bubbles: true })); })()`);
    assert(await evaluate(`(() => { const item = activeArchitectureDiagram().elements.find(element => element.name === "Presentation title"); return item?.richText?.html.includes('font-size:24pt') && item.richText.html.includes('font-family:Georgia') && !item.richText.html.includes("<font"); })()`), "legacy rich formatting was not migrated to canonical point-based spans");
    const richSync = JSON.parse(await evaluate(`(() => {
      const field = document.querySelector("#architecture-element-name"); field.innerHTML = "Canvas synchronized"; field.focus();
      const range = document.createRange(); range.selectNodeContents(field); const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range); architectureRichTextSession = { fieldId: field.id, range: range.cloneRange(), originalHtml: field.innerHTML, historyRemembered: false };
      document.querySelector('[data-rich-for="architecture-element-name"] [data-rich-command=bold]').click();
      const sizedRange = document.createRange(); sizedRange.selectNodeContents(field); selection.removeAllRanges(); selection.addRange(sizedRange); architectureRichTextSession = { fieldId: field.id, range: sizedRange.cloneRange(), originalHtml: field.innerHTML, historyRemembered: true };
      const size = document.querySelector('[data-rich-for="architecture-element-name"] [data-rich-size-exact]'); size.value = "30"; size.dispatchEvent(new Event("change", { bubbles: true }));
      const item = activeArchitectureDiagram().elements.find(element => element.name === "Canvas synchronized"); const shape = document.querySelector('#architecture-stage .uml-node[data-id="' + item.id + '"]');
      const renderedFont = document.querySelector('#architecture-stage .uml-node[data-id="' + item.id + '"] + .shape-rich-overlay .shape-rich-name span[style*="font-size"], #architecture-stage .uml-node[data-id="' + item.id + '"] .shape-rich-name span[style*="font-size"]');
      const beforeResize = renderedFont ? parseFloat(getComputedStyle(renderedFont).fontSize) : 0; item.view.width += 80; item.view.height += 40; renderArchitectureCanvas();
      const afterResize = parseFloat(getComputedStyle(document.querySelector('#architecture-stage .uml-node[data-id="' + item.id + '"] + .shape-rich-overlay .shape-rich-name span[style*="font-size"], #architecture-stage .uml-node[data-id="' + item.id + '"] .shape-rich-name span[style*="font-size"]')).fontSize);
      return JSON.stringify({ passed: /<(b|strong)>/i.test(item.richText.html) && /font-size:\\s*30pt/.test(item.richText.html) && beforeResize >= 39 && afterResize === beforeResize && document.querySelectorAll("#architecture-inspector [data-rich-for]").length >= 3, html: item.richText.html, beforeResize, afterResize, toolbars: document.querySelectorAll("#architecture-inspector [data-rich-for]").length });
    })()`));
    assert(richSync.passed, `inspector toolbar formatting did not immediately synchronize to the canvas: ${JSON.stringify(richSync)}`);
    assert(await evaluate(`(() => {
      const field = document.querySelector("#architecture-element-name"); const toolbar = document.querySelector('[data-rich-for="architecture-element-name"]');
      const selectAll = () => { const range = document.createRange(); range.selectNodeContents(field); const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range); return range; };
      selectAll(); const italic = toolbar.querySelector('[data-rich-command="italic"]'); italic.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); italic.click();
      const toggledOn = italic.classList.contains("is-active") && /<em>/i.test(field.innerHTML);
      italic.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); italic.click();
      const toggledOff = !italic.classList.contains("is-active") && !/<em>/i.test(field.innerHTML);
      selectAll(); const preset = toolbar.querySelector('[data-rich-style="font-size"]'); preset.value = "18pt"; preset.dispatchEvent(new Event("change", { bubbles: true }));
      const item = activeArchitectureDiagram().elements.find(element => element.name === "Canvas synchronized"); const rendered = document.querySelector('#architecture-stage .shape-rich-name span[style*="font-size"]');
      return toggledOn && toggledOff && /font-size:\\s*18pt/.test(item.richText.html) && Math.abs(parseFloat(getComputedStyle(rendered).fontSize) - 24) < .1;
    })()`), "mouse toolbar toggles or point-size presets did not update the selected Name text");
    assert(await evaluate(`(() => {
      const stereotype = document.querySelector("#architecture-element-stereotype");
      stereotype.innerHTML = '<ul><li><font face="Georgia" color="#b42318">Safety critical</font></li></ul>';
      stereotype.dispatchEvent(new Event("input", { bubbles: true }));
      const description = document.querySelector("#architecture-element-docs");
      description.innerHTML = '<ul><li><strong>Stops hazardous motion</strong></li></ul>';
      description.dispatchEvent(new Event("input", { bubbles: true })); renderArchitectureCanvas();
      const item = activeArchitectureDiagram().elements.find(element => element.name === "Canvas synchronized"); const shape = document.querySelector('#architecture-stage .uml-node[data-id="' + item.id + '"]');
      const overlay = shape.nextElementSibling?.classList.contains("shape-rich-overlay") ? shape.nextElementSibling : shape;
      return item.stereotypeRichText.html.includes("<ul>") && item.documentationRichText.html.includes("<ul>") && overlay.innerHTML.includes("Safety critical") && overlay.innerHTML.includes("Stops hazardous motion") && document.querySelector("#architecture-inspector [data-rich-style=font-family]") && document.querySelector("#architecture-inspector [data-rich-command=insertUnorderedList]");
    })()`), "Name, Stereotype, and Description formatting was not rendered inside the shape");
    assert(await evaluate(`(() => {
      const diagram = activeArchitectureDiagram(); const item = diagram.elements.find(element => element.name === "Canvas synchronized");
      item.properties.attributes = ["mode: Safe"]; item.properties.operations = ["stop(): void"]; normalizeDiagram(diagram); renderArchitecture();
      const richCompartments = document.querySelector("#architecture-attribute-0")?.isContentEditable && document.querySelector("#architecture-operation-0")?.isContentEditable;
      setArchitectureElementSelection([]); renderArchitecture();
      return richCompartments && document.querySelector("#architecture-diagram-rich-name")?.isContentEditable && document.querySelector("#architecture-layer-name")?.isContentEditable;
    })()`), "diagram, layer, attribute, or operation prose did not use the shared rich-text editor");
    await fill("#plantuml-source", 'diagram "Test architecture" {\n  component "Test controller" as TEST_CTRL\n  node "Test arm" as TEST_ARM\n  interface TEST_CTRL -> TEST_ARM : "Safe stop interface"\n}');
    await sleep(350);
  });

  await test("native architecture canvas drags shapes with pointer interaction", async () => {
    const moved = await evaluate(`(() => {
      const diagram = activeArchitectureDiagram();
      const ordered = [...diagram.elements].sort((a, b) => a.view.y - b.view.y);
      const id = ordered[0]?.id;
      const otherId = ordered.find(item => item.id !== id)?.id;
      const node = document.querySelector("#architecture-stage .uml-node[data-id='" + id + "']");
      const other = document.querySelector("#architecture-stage .uml-node[data-id='" + otherId + "']");
      const element = diagram.elements.find(item => item.id === id);
      if (!node || !other || !element) return false;
      const before = { x: element.view.x, y: element.view.y };
      const otherBefore = other.getBoundingClientRect();
      const viewBoxBefore = document.querySelector("#architecture-stage svg").getAttribute("viewBox");
      node.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 7, clientX: 240, clientY: 240 }));
      window.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 7, clientX: 313, clientY: 289 }));
      const otherAfter = document.querySelector("#architecture-stage .uml-node[data-id='" + otherId + "']").getBoundingClientRect();
      const viewBoxDuringDrag = document.querySelector("#architecture-stage svg").getAttribute("viewBox");
      window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 7, clientX: 313, clientY: 289 }));
      const after = activeArchitectureDiagram().elements.find(item => item.id === id).view;
      const otherStayedPut = Math.abs(otherBefore.left - otherAfter.left) < 1 && Math.abs(otherBefore.top - otherAfter.top) < 1;
      const movedSmoothly = Math.abs(after.x - (before.x + 73)) < 0.2 && Math.abs(after.y - (before.y + 49)) < 0.2;
      const sourceIsSemantic = !/\bat\s+-?\d|\bsize\s+\d/.test(document.querySelector("#plantuml-source").value);
      return Boolean(movedSmoothly && otherStayedPut && viewBoxBefore === viewBoxDuringDrag && sourceIsSemantic && document.querySelector("#architecture-stage .uml-node[data-id='" + id + "']"));
    })()`);
    assert(moved, "architecture shape drag moved the wrong visual target or shifted the canvas viewport");
  });

  await test("architecture shapes resize from eight handles with snapping and persistence", async () => {
    const resizeResult = JSON.parse(await evaluate(`(() => {
      const diagram = activeArchitectureDiagram();
      const element = diagram.elements.find(item => item.kind !== "package");
      if (!element) return JSON.stringify({ passed: false, reason: "missing element" });
      diagram.view.style.snapToGrid = true; diagram.view.style.gridSize = 10;
      setArchitectureElementSelection([element.id], element.id); renderArchitecture();
      const handle = document.querySelector('#architecture-stage .selection-handle[data-element-id="' + element.id + '"][data-resize-handle="se"]');
      if (!handle) return JSON.stringify({ passed: false, reason: "missing handle", selection: architectureSelectedId, count: document.querySelectorAll(".selection-handle").length });
      const box = handle.getBoundingClientRect(); const startX = box.left + box.width / 2; const startY = box.top + box.height / 2;
      const before = { width: element.view.width, height: element.view.height };
      handle.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 81, clientX: startX, clientY: startY }));
      window.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 81, clientX: startX + 63, clientY: startY + 47 }));
      window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 81, clientX: startX + 63, clientY: startY + 47 }));
      const updated = activeArchitectureDiagram().elements.find(item => item.id === element.id);
      const reparsed = parseArchitectureDsl(document.querySelector("#plantuml-source").value, activeArchitectureDiagram()).elements.find(item => item.taggedValues.alias === updated.taggedValues.alias);
      const passed = updated.view.width > before.width + 30 && updated.view.height > before.height + 20 && (updated.view.x + updated.view.width) % 10 === 0 && (updated.view.y + updated.view.height) % 10 === 0 && reparsed.view.width === updated.view.width && reparsed.view.height === updated.view.height;
      return JSON.stringify({ passed, before, after: updated.view, reparsed: reparsed?.view, sourceHasMetadata: document.querySelector("#plantuml-source").value.includes("@asasbits.element") });
    })()`));
    assert(resizeResult.passed, `shape resize handles did not resize, snap, and persist the selected element: ${JSON.stringify(resizeResult)}`);
    const boundaryResize = await evaluate(`(() => {
      const diagram = activeArchitectureDiagram(); const element = diagram.elements.find(item => item.kind !== "package");
      setArchitectureElementSelection([element.id], element.id); renderArchitecture();
      const boundary = document.querySelector('#architecture-stage .resize-boundary-handle[data-element-id="' + element.id + '"][data-resize-handle="e"]');
      if (!boundary) return false;
      const box = boundary.getBoundingClientRect(); const x = box.left + box.width / 2; const y = box.top + box.height / 2; const before = element.view.width;
      boundary.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 82, clientX: x, clientY: y }));
      window.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 82, clientX: x + 50, clientY: y }));
      window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 82, clientX: x + 50, clientY: y }));
      return activeArchitectureDiagram().elements.find(item => item.id === element.id).view.width >= before + 40;
    })()`);
    assert(boundaryResize, "dragging the selected shape boundary did not resize the shape");
    const aspectResize = await evaluate(`(() => {
      const diagram = activeArchitectureDiagram(); const element = diagram.elements.find(item => item.kind !== "package");
      setArchitectureElementSelection([element.id], element.id); renderArchitecture();
      const beforeWidth = element.view.width; const beforeRatio = element.view.width / element.view.height;
      const lock = document.querySelector("#architecture-element-lock-aspect"); lock.checked = true; lock.dispatchEvent(new Event("change", { bubbles: true }));
      const width = document.querySelector("#architecture-element-width"); width.value = String(element.view.width + 80); width.dispatchEvent(new Event("change", { bubbles: true }));
      const updated = activeArchitectureDiagram().elements.find(item => item.id === element.id); const afterRatio = updated.view.width / updated.view.height;
      return updated.view.lockAspectRatio === true && Math.abs(afterRatio - beforeRatio) < .01 && updated.view.width > beforeWidth;
    })()`);
    assert(aspectResize, "inspector shape resizing did not preserve the selected aspect ratio");
  });

  await test("architecture supports mixed multi-selection, batch alignment, and rich text shapes", async () => {
    const result = JSON.parse(await evaluate(`(() => {
      const diagram = activeArchitectureDiagram();
      const shapes = diagram.elements.filter(item => item.kind !== "package").slice(0, 2);
      if (shapes.length < 2) return JSON.stringify({ passed: false, reason: "missing shapes" });
      let relationship = diagram.relationships.find(item => item.source === shapes[0].id && item.target === shapes[1].id);
      if (!relationship) { relationship = createRelationship("arrow", shapes[0].id, shapes[1].id, "mixed"); diagram.relationships.push(relationship); }
      const text = createElement("text", "Rich note", shapes[0].view.x, shapes[0].view.y + 180); text.richText = sanitizeDiagramRichText("<strong>Rich</strong> note"); text.properties.body = text.richText.plainText; diagram.elements.push(text); diagram.modelElementIds.push(text.id);
      setArchitectureElementSelection([shapes[0].id, shapes[1].id, "edge:" + relationship.id], shapes[0].id); syncArchitectureContext(diagram); persistState(); renderArchitecture();
      document.querySelector('[data-align="left"]').click();
      const current = activeArchitectureDiagram(); const aligned = shapes.map(shape => current.elements.find(item => item.id === shape.id));
      return JSON.stringify({ passed: aligned[0].view.x === aligned[1].view.x && document.querySelectorAll("#architecture-stage .uml-edge-selection").length >= 1 && Boolean(document.querySelector('#architecture-stage .uml-node[data-id="' + text.id + '"] foreignObject')) && document.querySelector("#architecture-inspector").textContent.includes("connectors") });
    })()`));
    assert(result.passed, `mixed selection, alignment, or rich text rendering failed: ${JSON.stringify(result)}`);
  });

  await test("connector selection and perimeter attachment behave like draw.io", async () => {
    const result = JSON.parse(await evaluate(`(() => {
      const diagram = activeArchitectureDiagram(); let [source, target] = diagram.elements.filter(item => item.kind !== "package" && !item.parentId && !diagram.elements.some(child => child.parentId === item.id)).slice(0, 2);
      if (!source || !target) { source = createElement("rectangle", "Mouse source", 80, 420); target = createElement("rectangle", "Mouse target", 400, 420); diagram.elements.push(source, target); diagram.modelElementIds.push(source.id, target.id); }
      const first = createRelationship("arrow", source.id, target.id, "first"); const second = createRelationship("dependency", source.id, target.id, "second"); diagram.relationships.push(first, second); syncArchitectureContext(diagram); renderArchitecture();
      architectureSuppressClick = false; architectureSelectionHandledByPointer = false; architecturePointerSelectionWasGroup = false;
      document.querySelector('#architecture-stage .uml-node[data-id="' + source.id + '"]').dispatchEvent(new MouseEvent("click", { bubbles: true }));
      architectureSuppressClick = false; architectureSelectionHandledByPointer = false; architecturePointerSelectionWasGroup = false;
      document.querySelector('#architecture-stage .uml-node[data-id="' + target.id + '"]').dispatchEvent(new MouseEvent("click", { bubbles: true, ctrlKey: true }));
      const afterTarget = [...architectureSelectedIds]; const sourceUnit = architectureContainerGroupIds(source); const targetUnit = architectureContainerGroupIds(target);
      document.querySelector('#architecture-stage .uml-edge[data-id="' + first.id + '"]').dispatchEvent(new MouseEvent("click", { bubbles: true, ctrlKey: true }));
      const mixedMouseSelection = architectureSelectedIds.has(source.id) && architectureSelectedIds.has(target.id) && architectureSelectedIds.has("edge:" + first.id);
      const mixedTokens = [...architectureSelectedIds];
      setArchitectureElementSelection([]); renderArchitecture();
      document.querySelector('#architecture-stage .uml-edge[data-id="' + first.id + '"]').dispatchEvent(new MouseEvent("click", { bubbles: true })); document.querySelector('#architecture-stage .uml-edge[data-id="' + second.id + '"]').dispatchEvent(new MouseEvent("click", { bubbles: true }));
      const ordinarySingle = selectedArchitectureRelationshipIds().length === 1 && selectedArchitectureRelationshipIds()[0] === second.id;
      document.querySelector('#architecture-stage .uml-edge[data-id="' + first.id + '"]').dispatchEvent(new MouseEvent("click", { bubbles: true, ctrlKey: true })); const modifierMulti = selectedArchitectureRelationshipIds().length === 2;
      setArchitectureElementSelection([]); renderArchitecture();
      const node = document.querySelector('#architecture-stage .uml-node[data-id="' + target.id + '"]'); node.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 91 }));
      const hoverGroup = document.querySelector('[data-connection-points-for="' + target.id + '"]'); const hoverPorts = hoverGroup.querySelectorAll(".hover-connection-handle").length;
      const point = { x: target.view.x + target.view.width * .33, y: target.view.y + 1 }; const attachment = architectureConnectionTarget(point, source.id);
      return JSON.stringify({ passed: mixedMouseSelection && ordinarySingle && modifierMulti && hoverGroup.classList.contains("is-visible") && hoverPorts === 28 && attachment.side === "top" && Math.abs(attachment.offset - .33) <= .02, mixedMouseSelection, mixedTokens, afterTarget, sourceUnit, targetUnit, sourceId: source.id, targetId: target.id, edgeId: first.id, ordinarySingle, modifierMulti, hoverPorts, attachment });
    })()`));
    assert(result.passed, `connector selection or perimeter attachment failed: ${JSON.stringify(result)}`);
  });

  await test("UML presets and basic arrows change line and endpoint notation", async () => {
    const relationshipId = await evaluate(`(() => {
      const diagram = activeArchitectureDiagram(); const source = diagram.elements[0]; const target = diagram.elements.find(item => item.id !== source?.id);
      if (!source || !target) return "";
      const relationship = createRelationship("association", source.id, target.id, "notation test"); relationship.route.path = "straight";
      diagram.relationships.push(relationship); architectureSelectedId = "edge:" + relationship.id; syncArchitectureContext(diagram); persistState(); renderArchitecture(); return relationship.id;
    })()`);
    assert(Boolean(relationshipId), "could not create the connector notation fixture");
    await fill("#architecture-edge-kind", "generalization");
    assert(await evaluate(`(() => { const rel = activeArchitectureDiagram().relationships.find(item => item.id === ${JSON.stringify(relationshipId)}); return rel.kind === "generalization" && rel.style.line === "solid" && rel.style.endMarker === "triangle" && Boolean(document.querySelector('#architecture-stage .uml-edge[data-id="' + rel.id + '"] .hollow-triangle')); })()`), "generalization did not apply its UML line and hollow triangle");
    await fill("#architecture-edge-kind", "dependency");
    assert(await evaluate(`(() => { const rel = activeArchitectureDiagram().relationships.find(item => item.id === ${JSON.stringify(relationshipId)}); const edge = document.querySelector('#architecture-stage .uml-edge[data-id="' + rel.id + '"]'); return rel.style.line === "dashed" && rel.style.endMarker === "openArrow" && edge.querySelector(".edge-path").hasAttribute("stroke-dasharray") && Boolean(edge.querySelector(".open-arrow")); })()`), "dependency did not change to a dashed open-arrow connector");
    await fill("#architecture-edge-kind", "doubleArrow");
    assert(await evaluate(`(() => { const rel = activeArchitectureDiagram().relationships.find(item => item.id === ${JSON.stringify(relationshipId)}); return rel.style.startMarker === "filledArrow" && rel.style.endMarker === "filledArrow" && document.querySelectorAll('#architecture-stage .uml-edge[data-id="' + rel.id + '"] .filled-arrow').length === 2; })()`), "basic double-ended arrow did not render both arrowheads");
    await fill("#architecture-edge-start-marker", "openDiamond");
    await fill("#architecture-edge-end-marker", "circle");
    assert(await evaluate(`(() => { const edge = document.querySelector('#architecture-stage .uml-edge[data-id=${JSON.stringify(relationshipId)}]'); return Boolean(edge.querySelector(".openDiamond") && edge.querySelector("circle")); })()`), "independent start and end marker overrides were not rendered");
  });

  await test("native architecture canvas creates anchored connectors by dragging ports", async () => {
    const connected = await evaluate(`(() => {
      const diagram = activeArchitectureDiagram();
      const source = diagram.elements[0];
      const target = diagram.elements.find(item => item.id !== source?.id);
      if (!source || !target) return false;
      architectureSelectedId = source.id;
      renderArchitecture();
      const before = activeArchitectureDiagram().relationships.length;
      const handle = document.querySelector("#architecture-stage .connection-handle[data-element-id='" + source.id + "'][data-side='right']");
      const targetNode = document.querySelector("#architecture-stage .uml-node[data-id='" + target.id + "']");
      if (!handle || !targetNode) return false;
      const handleBox = handle.getBoundingClientRect();
      const targetBox = targetNode.getBoundingClientRect();
      const startX = handleBox.left + handleBox.width / 2;
      const startY = handleBox.top + handleBox.height / 2;
      const endX = targetBox.left + targetBox.width / 2;
      const endY = targetBox.top + targetBox.height / 2;
      handle.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 11, clientX: startX, clientY: startY }));
      window.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 11, clientX: endX, clientY: endY }));
      window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 11, clientX: endX, clientY: endY }));
      const updated = activeArchitectureDiagram();
      const relationship = updated.relationships[updated.relationships.length - 1];
      return updated.relationships.length === before + 1 && relationship.source === source.id && relationship.target === target.id && relationship.route.sourceSide === "right" && Boolean(relationship.route.targetSide) && document.querySelector("#architecture-stage .uml-edge[data-id='" + relationship.id + "']");
    })()`);
    assert(connected, "dragging a native connection port did not create and render an anchored relationship");
  });

  await test("interface connectors are native edges rather than intermediary shapes", async () => {
    const nativeConnector = await evaluate(`(() => {
      const diagram = activeArchitectureDiagram();
      const source = diagram.elements.find(item => item.kind === "component");
      const target = diagram.elements.find(item => item.id !== source?.id);
      if (!source || !target) return false;
      const relationship = createRelationship("interfaceConnector", source.id, target.id, "safe stop interface");
      relationship.route.sourceSide = "right";
      relationship.route.targetSide = "left";
      diagram.relationships.push(relationship);
      architectureSelectedId = "edge:" + relationship.id;
      syncArchitectureContext(diagram);
      renderArchitecture();
      const path = document.querySelector("#architecture-stage .uml-edge[data-id='" + relationship.id + "'] .edge-path");
      const assembly = document.querySelector("#architecture-stage .uml-edge[data-id='" + relationship.id + "'] .interface-assembly");
      const label = document.querySelector("#architecture-stage .uml-edge[data-id='" + relationship.id + "'] .edge-label-bg");
      if (!path || !assembly || !label) return false;
      const assemblyBox = assembly.getBoundingClientRect();
      const labelBox = label.getBoundingClientRect();
      const overlaps = assemblyBox.left < labelBox.right && assemblyBox.right > labelBox.left && assemblyBox.top < labelBox.bottom && assemblyBox.bottom > labelBox.top;
      return !overlaps && !document.querySelector("#architecture-stage .uml-interface-connector") && !document.querySelector("#architecture-palette [data-add-architecture='interfaceConnector']") && [...document.querySelector("#architecture-connector-kind").options].some(option => option.value === "interfaceConnector");
    })()`);
    assert(nativeConnector, "interface connector was not rendered as a native shape-to-shape edge");
  });

  await test("legacy interface connector shapes migrate to native edges", async () => {
    const migrated = await evaluate(`(() => {
      const source = createElement("component", "Legacy source", 100, 100);
      const connector = createElement("interfaceConnector", "Legacy safety interface", 400, 120);
      const target = createElement("component", "Legacy target", 700, 100);
      const incoming = createRelationship("association", source.id, connector.id, "provider");
      const outgoing = createRelationship("association", connector.id, target.id, "consumer");
      incoming.route.sourceSide = "right";
      outgoing.route.targetSide = "left";
      const diagram = { elements: [source, connector, target], modelElementIds: [source.id, connector.id, target.id], relationships: [incoming, outgoing], revision: 1 };
      const changed = normalizeLegacyInterfaceConnectors(diagram);
      const relationship = diagram.relationships[0];
      return changed && diagram.elements.length === 2 && !diagram.elements.some(item => item.kind === "interfaceConnector") && diagram.relationships.length === 1 && relationship.kind === "interfaceConnector" && relationship.source === source.id && relationship.target === target.id && relationship.label === "Legacy safety interface";
    })()`);
    assert(migrated, "legacy interface shape and edge pairs were not collapsed into one native connector");
  });

  await test("fault tree analysis supports DSL gates, layers, architecture generation, and qualitative cuts", async () => {
    await click('[data-view="fault-tree"]');
    assert(await evaluate(`document.querySelector("#fault-tree-view").classList.contains("active")`), "fault tree view did not open");
    assert(await evaluate(`document.querySelector("#fault-tree-layer").value`) === "All", "fault tree should open in the All layers view");
    await click("#fault-tree-generate-btn");
    assert(await evaluate(`document.querySelector("#fault-tree-source").value.includes("TEST_CTRL_INCORRECT_OUTPUT") && document.querySelector("#fault-tree-source").value.includes("TEST_ARM_FAIL_TO_ACTUATE")`), "architecture-generated fault tree did not derive component-specific malfunctioning behaviours");
    assert(await evaluate(`document.querySelector("#fault-tree-source").value.includes('fault_tree "Architecture-derived malfunctioning behaviour starter"')`), "architecture-generated fault tree did not use the starter model");
    assert(await count("#fault-tree-canvas .fault-node.basic") === 6, "architecture-generated fault tree did not render starter failure modes");
    assert(await evaluate(`document.querySelectorAll("#fault-tree-line-numbers span").length === document.querySelector("#fault-tree-source").value.split("\\n").length`), "fault tree DSL line numbers are not synchronized with the editor");
    assert(await count("#fault-tree-connectors path") > 0, "fault tree did not render connector paths");
    await click("#fault-tree-zoom-in");
    assert(await evaluate(`document.querySelector("#fault-tree-zoom-value").textContent`) === "110%", "fault tree zoom-in did not update the rendered view");
    await click("#fault-tree-zoom-reset");
    assert(await evaluate(`document.querySelector("#fault-tree-zoom-value").textContent`) === "100%", "fault tree zoom reset did not restore the rendered view");
    assert(await evaluate(`document.querySelector("#fault-tree-snippet-type").value`) === "basic", "basic event is not the builder default");
    assert(await evaluate(`document.querySelector(".fault-tree-gate-fields").hidden`), "gate controls are visible while adding a basic event");
    assert(await evaluate(`[...document.querySelector("#fault-tree-builder-component").options].some(option => option.value === "TEST_CTRL")`), "architecture components are not available in the basic-event builder");
    await fill("#fault-tree-builder-output", "EXTRA_BASIC");
    await fill("#fault-tree-builder-label", "Additional architecture-linked failure");
    await fill("#fault-tree-builder-component", "TEST_CTRL");
    await click("#fault-tree-insert-btn");
    assert(await evaluate(`document.querySelector("#fault-tree-source").value.includes("basic EXTRA_BASIC") && document.querySelector("#fault-tree-source").value.includes("component: TEST_CTRL")`), "basic event was not added inside the structured tree with its architecture link");
    await fill("#fault-tree-layer", "Layer 1");
    assert(await evaluate(`document.querySelector("#fault-tree-source").value.includes("basic EXTRA_BASIC")`), "switching the layer filter discarded an unsaved builder change");
    await fill("#fault-tree-layer", "All");
    await fill("#fault-tree-snippet-type", "gate");
    assert(!await evaluate(`document.querySelector(".fault-tree-gate-fields").hidden`), "gate controls did not appear for gate mode");
    assert(await evaluate(`document.querySelector(".fault-tree-basic-field").hidden`), "basic-only controls remained visible in gate mode");
    assert(await evaluate(`document.querySelector("#fault-tree-builder-inputs").multiple && document.querySelector("#fault-tree-builder-inputs").textContent.includes("TEST_CTRL_INCORRECT_OUTPUT")`), "AND/OR gate input list does not support multiple architecture-linked events");
    assert(await evaluate(`[...document.querySelectorAll("#fault-tree-builder-inputs optgroup")].some(group => group.label === "Nested gates")`), "nested gates are not offered as gate inputs");
    await fill("#fault-tree-builder-gate-type", "NOT");
    assert(!await evaluate(`document.querySelector("#fault-tree-builder-inputs").multiple`), "NOT gate should restrict the input picker to one event");
    await fill("#fault-tree-builder-gate-type", "AND");
    await fill("#fault-tree-source", "bas");
    assert(!await evaluate(`document.querySelector("#fault-tree-completions").hidden`), "fault tree completion menu did not open");
    assert(await evaluate(`document.querySelector("#fault-tree-completions").textContent.includes("basic")`), "basic-event DSL template is missing");
    await evaluate(`document.querySelector("#fault-tree-source").dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }))`);
    assert(await evaluate(`document.querySelector("#fault-tree-source").value.startsWith("basic ")`), "fault tree basic-event template was not inserted");

    const legacyDsl = `TOP TOP "Legacy top"
GATE TOP OR "Legacy gate" -> LEGACY_A
BASIC LEGACY_A "Legacy basic event" layer=Legacy`;
    await fill("#fault-tree-source", legacyDsl);
    assert(await evaluate(`document.querySelector("#fault-tree-status").textContent.includes("1 minimal cut set")`), "legacy fault tree DSL was not accepted");

    const dsl = `fault_tree "Loss of safety function" {
  top: TOP

  gate TOP {
    type: OR
    label: "Top combinations"
    children: [LOGIC, VOTE, INHIBIT, NORCASE]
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

  gate INHIBIT {
    type: NAND
    label: "Inhibited by diagnostic logic"
    children: [D1, D2]
  }

  gate NORCASE {
    type: NOR
    label: "No valid command path"
    children: [C1, C2]
  }

  gate ALT {
    type: XOR
    label: "Alternative latent condition"
    children: [X1, X2]
  }

  basic A {
    label: "Channel A dangerous failure"
    component: TEST_CTRL
    layer: Logic
  }
  basic B {
    label: "Channel B dangerous failure"
    component: TEST_ARM
    layer: Logic
  }
  basic S1 {
    label: "Sensor one dangerous failure"
    layer: Sensors
  }
  basic S2 {
    label: "Sensor two dangerous failure"
    layer: Sensors
  }
  basic S3 {
    label: "Sensor three dangerous failure"
    layer: Sensors
  }
  basic D1 {
    label: "Diagnostic input stuck"
    layer: Diagnostics
  }
  basic D2 {
    label: "Diagnostic output stuck"
    layer: Diagnostics
  }
  basic C1 {
    label: "Command path one unavailable"
    layer: Command
  }
  basic C2 {
    label: "Command path two unavailable"
    layer: Command
  }
  basic X1 {
    label: "Alternative event one"
    layer: Latent
  }
  basic X2 {
    label: "Alternative event two"
    layer: Latent
  }
}`;
    await fill("#fault-tree-source", dsl);
    await retry(async () => { assert(await evaluate(`document.querySelector("#fault-tree-status").textContent.includes("minimal cut set")`), "fault tree qualitative analysis did not run"); });
    assert(await evaluate(`document.querySelector("#fault-tree-canvas").textContent.includes("KOFN:2/3")`), "K-of-N gate was not rendered");
    assert(await evaluate(`document.querySelector("#fault-tree-source").value.includes("NAND") && document.querySelector("#fault-tree-source").value.includes("NOR") && document.querySelector("#fault-tree-source").value.includes("XOR")`), "standard logical gates were not accepted");
    assert(await evaluate(`document.querySelector("#fault-tree-analysis").textContent.includes("Non-coherent gates")`), "non-coherent gate guidance was missing");
    assert(await evaluate(`document.querySelector("#fault-tree-analysis").textContent.includes("Qualitative result") && document.querySelector("#fault-tree-analysis").textContent.includes("Review priorities")`), "qualitative fault-tree screening results are missing");
    await fill("#fault-tree-search", "Sensor one");
    assert(await evaluate(`document.querySelector("#fault-tree-canvas").textContent.includes("Sensor one dangerous failure") && document.querySelector("#fault-tree-canvas").querySelectorAll(".search-match").length === 1`), "fault tree entity search did not filter and highlight the matching event");
    await fill("#fault-tree-search", "");
    await fill("#fault-tree-cutset-limit", "10");
    assert(await evaluate(`document.querySelector("#fault-tree-cutset-limit").value`) === "10", "cut-set visible-row control did not update");
    await fill("#fault-tree-source", dsl.replaceAll("layer: Sensors", "layer: Layer 2"));
    await fill("#fault-tree-layer-count", "4");
    assert(await evaluate(`document.querySelector("#fault-tree-layer").textContent.includes("Layer 4")`), "configured layer count did not update the layer view");
    await fill("#fault-tree-layer", "Layer 2");
    assert(await evaluate(`document.querySelector("#fault-tree-layer").value`) === "Layer 2", "fault tree layer selection was not retained");
    assert(await evaluate(`document.querySelector("#fault-tree-source").value.includes("basic S1") && !document.querySelector("#fault-tree-source").value.includes("basic A")`), "editor layer filter did not show only Layer 2 DSL elements");
    await fill("#fault-tree-source", await evaluate(`document.querySelector("#fault-tree-source").value.replace("Sensor one dangerous failure", "Layer-filtered sensor edit")`));
    assert(await evaluate(`document.querySelector("#fault-tree-canvas").textContent.includes("Layer-filtered sensor edit")`), "fault tree layer did not render matching basic events");
    assert(!await evaluate(`document.querySelector("#fault-tree-canvas").textContent.includes("Channel A dangerous failure")`), "numbered layer filter rendered an entity from another layer");
    await fill("#fault-tree-layer", "All");
    assert(await evaluate(`document.querySelector("#fault-tree-source").value.includes("Layer-filtered sensor edit") && document.querySelector("#fault-tree-source").value.includes("basic A")`), "layer-filtered DSL edits were not merged back into the full tree");
    assert(await evaluate(`document.querySelector("#fault-tree-canvas").textContent.includes("Channel A dangerous failure")`), "All layers view did not restore every layer entity");
    await evaluate(`(() => {
      const ids = Array.from({ length: 120 }, (_, index) => "E" + String(index + 1).padStart(3, "0"));
      const dsl = ['fault_tree "Large top event" {', "  top: TOP", "", "  gate TOP {", "    type: OR", '    label: "Large generated tree"', "    children: [" + ids.join(", ") + "]", "  }", "", ...ids.flatMap(id => ['  basic ' + id + ' {', '    label: "Generated basic event ' + id + '"', '    layer: Large', '  }']), "}"].join("\\n");
      const editor = document.querySelector("#fault-tree-source");
      editor.value = dsl;
      editor.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: dsl }));
    })()`);
    assert(await count("#fault-tree-canvas .fault-node.basic") === 120, "large fault tree did not render hundreds of nodes");
    assert(await evaluate(`document.querySelector("#fault-tree-status").textContent.includes("120 minimal cut sets")`), "large fault tree qualitative analysis did not complete");
    await fill("#fault-tree-source", `fault_tree "Broken" {
  top: TOP
  gate TOP {
    type: AND
    label: "Missing child"
    children: [MISSING]
  }
}`);
    assert(await evaluate(`document.querySelector("#fault-tree-status").textContent`) === "FTA model error", "fault tree validation error was not shown");
    assert(await count("[data-fault-tree-go-to-line]") === 1, "fault tree error did not offer direct line navigation");
    await click("[data-fault-tree-go-to-line]");
    assert(await evaluate(`document.activeElement === document.querySelector("#fault-tree-source")`), "fault tree error navigation did not focus the DSL editor");
    await fill("#fault-tree-source", `fault_tree "Invalid voting" {
  top: TOP
  gate TOP {
    type: KOFN:2/3
    label: "Mismatched vote"
    children: [A, B]
  }
  basic A {
    label: "A"
  }
  basic B {
    label: "B"
  }
}`);
    assert(await evaluate(`document.querySelector("#fault-tree-status").textContent`) === "FTA model error", "K-of-N cardinality mismatch was accepted");
    await fill("#fault-tree-source", dsl);
  });

  await test("UML DSL editor autocompletes domain constructs", async () => {
    await fill("#plantuml-source", "comp");
    assert(!await evaluate(`document.querySelector("#plantuml-completions").hidden`), "UML DSL completion menu did not open");
    assert(await evaluate(`document.querySelector("#plantuml-completions").textContent.includes("component")`), "component completion is missing");
    await evaluate(`document.querySelector("#plantuml-source").dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }))`);
    assert(await evaluate(`document.querySelector("#plantuml-source").value`) === 'component "" as COMPONENT', "UML DSL component snippet was not inserted");
    assert(await evaluate(`document.querySelector("#plantuml-source").selectionStart === document.querySelector("#plantuml-source").value.indexOf('""') + 1`), "UML DSL snippet cursor was not placed inside the entity name");
    assert(await evaluate(`document.querySelector("#plantuml-completions").hidden`), "UML DSL completion menu did not close after insertion");
  });

  await test("removing DSL text removes it from canvas shapes and connectors", async () => {
    await fill("#plantuml-source", '@startuml\ntitle Text removal\nstate "Running" as RUNNING\nRUNNING : obsolete description\nstate "Stopped" as STOPPED\nRUNNING --> STOPPED : obsolete label\n@enduml');
    await sleep(350);
    assert(await evaluate(`document.querySelector("#architecture-stage").textContent.includes("obsolete description") && document.querySelector("#architecture-stage").textContent.includes("obsolete label")`), "DSL fixture text did not render");
    await fill("#plantuml-source", '@startuml\ntitle Text removal\nstate "Running" as RUNNING\nstate "Stopped" as STOPPED\nRUNNING --> STOPPED\n@enduml');
    await sleep(350);
    assert(await evaluate(`!document.querySelector("#architecture-stage").textContent.includes("obsolete description") && !document.querySelector("#architecture-stage").textContent.includes("obsolete label") && !activeArchitectureDiagram().elements.find(element => element.taggedValues.alias === "RUNNING").properties.body && activeArchitectureDiagram().relationships[0].label === ""`), "removed DSL text remained on the canvas model");
    await fill("#plantuml-source", 'diagram "Test architecture" {\n  component "Test controller" as TEST_CTRL\n  node "Test arm" as TEST_ARM\n  interface TEST_CTRL -> TEST_ARM : "Safe stop interface"\n}');
    await sleep(350);
  });

  await test("automatic source application protects the canvas from invalid UML DSL", async () => {
    const before = await count("#architecture-stage .uml-node");
    await fill("#plantuml-source", 'diagram "Broken" {\n  component "Only component" as ONLY\n  ONLY ..> UNKNOWN : "Missing target"\n}');
    await sleep(350);
    assert(await evaluate(`document.querySelector("#render-status").textContent.includes("Unknown target element UNKNOWN")`), "invalid UML DSL did not report the failing construct");
    assert(await count("#architecture-stage .uml-node") === before, "invalid UML DSL replaced the last valid canvas");
    assert(await evaluate(`document.querySelector("#plantuml-source").value.includes("UNKNOWN")`), "invalid UML DSL draft was not retained for correction");
    assert(await evaluate(`activeArchitectureDiagram().sourceDraft.includes("UNKNOWN")`), "invalid UML DSL draft was not persisted separately from the valid model");
    await fill("#plantuml-source", 'diagram "Test architecture" {\n  component "Test controller" as TEST_CTRL\n  node "Test arm" as TEST_ARM\n  interface TEST_CTRL -> TEST_ARM : "Safe stop interface"\n}');
    await sleep(350);
    assert(await evaluate(`document.querySelector("#render-status").textContent`) === "2 entities · 1 connectors", "valid UML DSL did not report the applied native model");
  });

  await test("lifecycle assurance executes V&V and derives traceability", async () => {
    await click('[data-view="assurance"]');
    assert(await count("#assurance-board .assurance-record-group") === 8, "lifecycle assurance record groups are incomplete");
    await evaluate(`fillAssuranceForm("evidence")`);
    await fill('#assurance-fields [name="id"]', "EV-TEST");
    await fill('#assurance-fields [name="title"]', "Load retention evidence");
    await fill('#assurance-fields [name="kind"]', "Test report");
    await fill('#assurance-fields [name="reference"]', "reports/load-retention.pdf");
    await fill('#assurance-fields [name="version"]', "1.0");
    await fill('#assurance-fields [name="status"]', "Approved");
    await click('#assurance-form button[value="default"]');
    assert(await evaluate(`state.assurance.evidence.some(item => item.id === "EV-TEST" && item.status === "Approved")`), "approved evidence was not saved");

    await evaluate(`fillAssuranceForm("tests")`);
    await fill('#assurance-fields [name="id"]', "VT-TEST");
    await fill('#assurance-fields [name="title"]', "Workpiece retention validation");
    await fill('#assurance-fields [name="requirement"]', "SR-03");
    await fill('#assurance-fields [name="objective"]', "Validate retention after loss of power");
    await fill('#assurance-fields [name="expected"]', "Workpiece remains retained");
    await fill('#assurance-fields [name="actual"]', "Workpiece remained retained in all trials");
    await fill('#assurance-fields [name="configuration"]', "Baseline B1");
    await fill('#assurance-fields [name="status"]', "Passed");
    await fill('#assurance-fields [name="evidence"]', "EV-TEST");
    await click('#assurance-form button[value="default"]');
    assert(await evaluate(`testCoverage("SR-03").covered`), "passed V&V with approved evidence did not cover the requirement");
    assert(await evaluate(`document.querySelector("#traceability-body").textContent.includes("VT-TEST")`), "traceability matrix did not show the V&V record");
    await click('[data-view="requirements"]');
    assert(await evaluate(`[...document.querySelectorAll("#requirement-list .requirement")].find(item => item.textContent.includes("SR-03")).textContent.includes("Verified")`), "requirement status was not derived from V&V evidence");
  });

  await test("professional test workspace authors cases, custom fields, and step results", async () => {
    await click('[data-view="assurance"]');
    assert(await count(".test-tabs [data-test-tab]") === 3, "test management workspace tabs are missing");
    await click("#manage-test-fields-btn");
    await fill('#test-fields-form [name="label"]', "Procedure owner");
    await fill('#test-fields-form [name="type"]', "text");
    await click('#test-fields-form button[value="default"]');
    assert(await evaluate(`state.assurance.testCaseFields.some(field => field.key === "procedure_owner")`), "custom case field was not created");
    await click('[data-field-scope="result"]');
    await fill('#test-fields-form [name="label"]', "Ambient temperature");
    await fill('#test-fields-form [name="type"]', "number");
    await click('#test-fields-form button[value="default"]');
    assert(await evaluate(`state.assurance.testResultFields.some(field => field.key === "ambient_temperature")`), "custom result field was not created");
    await click('#test-fields-dialog [data-close-dialog]');

    await click("#add-test-case-btn");
    await fill('#test-case-form [name="id"]', "VT-PRO");
    await fill('#test-case-form [name="title"]', "Professional stop validation");
    await fill('#test-case-form [name="lifecycleStatus"]', "Ready");
    await fill('#test-case-form [name="priority"]', "Critical");
    await fill('#test-case-form [name="requirement"]', "SR-04");
    await fill('#test-case-form [name="objective"]', "Demonstrate the emergency-stop response");
    await fill('#test-case-form [name="configuration"]', "Cobot cell baseline B1");
    await fill('#test-case-form [data-step-field="action"]', "Demand the emergency stop");
    await fill('#test-case-form [data-step-field="expected"]', "Motion stops within the accepted time");
    await fill('#test-case-form [name="custom_procedure_owner"]', "Validation lead");
    await click('#test-case-form button[value="default"]');
    assert(await evaluate(`state.assurance.tests.some(test => test.id === "VT-PRO" && test.steps.length === 1 && test.custom.procedure_owner === "Validation lead")`), "structured test case was not saved");

    await click('[data-run-test="VT-PRO"]');
    await fill('#test-run-form [name="tester"]', "Independent assessor");
    await fill('#test-run-form [name="configuration"]', "Cobot cell baseline B1");
    await fill('#test-run-form [name="evidence"]', "EV-01");
    await fill('#test-run-form [data-run-outcome]', "Passed");
    await fill('#test-run-form [data-run-actual]', "Measured stop time remained within the accepted envelope");
    await fill('#test-run-form [name="custom_ambient_temperature"]', "22");
    await click('#test-run-form button[value="default"]');
    assert(await evaluate(`latestTestExecution(state.assurance.tests.find(test => test.id === "VT-PRO")).outcome`) === "Passed", "step results did not derive a passed execution");
    assert(await evaluate(`latestTestExecution(state.assurance.tests.find(test => test.id === "VT-PRO")).custom.ambient_temperature`) === "22", "custom result value was not retained");
    assert(await evaluate(`testCoverage("SR-04").covered`), "professional execution did not update requirement coverage");
    assert(await evaluate(`document.querySelector("#test-workspace-content").textContent.includes("VT-PRO-RUN-001")`), "result history did not render the execution");
  });

  await test("diagram library creates, switches, duplicates, and protects its primary diagram", async () => {
    await evaluate(`showView("architecture")`);
    const before = await evaluate(`state.architecture.diagrams.length`);
    await click("#architecture-new-diagram-btn");
    await fill('#architecture-diagram-form [name="name"]', "Operational states");
    await fill('#architecture-diagram-form [name="type"]', "state");
    await click('#architecture-diagram-form button[value="default"]');
    assert(await evaluate(`state.architecture.diagrams.length`) === before + 1, "diagram was not created");
    assert(await evaluate(`activeArchitectureDiagram().type`) === "state", "created diagram did not become active");
    assert(await count("#architecture-diagram-tabs .diagram-tab") === before + 1, "diagram tabs did not update");
    await click("#architecture-manage-diagrams-btn");
    await click('#architecture-diagram-list [data-duplicate-diagram]');
    assert(await evaluate(`state.architecture.diagrams.length`) === before + 2, "diagram was not duplicated");
    const primaryName = await evaluate(`primaryArchitectureDiagram().name`);
    await evaluate(`(() => { window.__lastAlert = ""; const button = [...document.querySelectorAll('#architecture-diagram-list [data-delete-diagram]')].find(item => item.dataset.deleteDiagram === state.architecture.primaryDiagramId); if (!button) throw new Error("Primary diagram action is missing"); button.click(); })()`);
    assert((await evaluate(`window.__lastAlert`)).includes("replacement"), "primary diagram deletion was not protected");
    assert(await evaluate(`primaryArchitectureDiagram().name`) === primaryName, "primary diagram changed during a rejected deletion");
    await click('#architecture-diagram-manager [data-close-dialog]');
  });

  await test("project phases organize feature instances without removing All features access", async () => {
    await evaluate(`showView("workflow")`);
    const phaseId = await evaluate(`state.workflow.phases[0].id`);
    assert(!await evaluate(`document.querySelector("#main-nav .nav-stage:first-child .nav-stage-copy small").textContent.includes("0/0")`), "feature-only phase still shows an activity-oriented 0/0 status");
    await click(`#main-nav .nav-stage:first-child [data-manage-stage-tools="${phaseId}"]`);
    assert(await isOpen("#stage-tools-dialog"), "project phase did not open feature management");
    const architectureInstance = await evaluate(`state.featureInstances.find(item => item.featureId === "architecture").id`);
    await evaluate(`(() => { const input = document.querySelector('[data-stage-tool="${architectureInstance}"]'); if (!input.checked) input.click(); })()`);
    await click('#stage-tools-form button[value="default"]');
    assert(await evaluate(`state.workflow.phases[0].featureInstanceIds.includes(${JSON.stringify(architectureInstance)})`), "phase feature assignment did not persist");
    assert(await count(`#main-nav .all-tools [data-feature-instance="${architectureInstance}"]`) === 1, "phase placement removed the instance from All features");
  });

  await test("feature instances link, duplicate data, and migrate idempotently", async () => {
    const migration = await evaluate(`(() => {
      const legacy = structuredClone(state); delete legacy.featureInstances; delete legacy.workflow.activeFeatureInstanceIds;
      legacy.workflow.phases.forEach(phase => { phase.toolIds = (phase.featureInstanceIds || []).map(id => state.featureInstances.find(item => item.id === id)?.featureId).filter(Boolean); delete phase.featureInstanceIds; phase.purpose = richPlain(phase.purpose); });
      legacy.workflow.activities.forEach(activity => { for (const key of ["objective", "inputs", "outputs", "safetyCheckpoint", "completionCriteria", "evidence"]) activity[key] = richPlain(activity[key]); });
      const first = migrateWorkspace(legacy); const ids = first.featureInstances.map(item => item.id); const second = migrateWorkspace(first);
      return { firstCount: ids.length, secondCount: second.featureInstances.length, stable: ids.every(id => second.featureInstances.some(item => item.id === id)), rich: typeof second.workflow.phases[0].purpose.html === "string" };
    })()`);
    assert(migration.firstCount === migration.secondCount && migration.stable && migration.rich, `workspace migration is not idempotent: ${JSON.stringify(migration)}`);
    assert(!await evaluate(`state.workflow.activities.some(activity => activity.title === "Define system purpose and boundary" && activity.analysis === "architecture")`), "redundant Define/Architecture activity was not removed");
    const originalId = await evaluate(`state.featureInstances.find(item => item.featureId === "fmea").id`);
    await evaluate(`showView("fmea", false, ${JSON.stringify(originalId)}); state.fmea[0].action = "Unsaved source action";`);
    await evaluate(`openFeatureInstanceDialog("fmea")`);
    await fill('#feature-instance-form [name="name"]', "Design FMEA");
    await click('#feature-instance-form .primary');
    const instances = await evaluate(`state.featureInstances.filter(item => item.featureId === "fmea").map(item => ({ id: item.id, name: item.name, rows: item.data.rows.length }))`);
    assert(instances.some(item => item.name === "Design FMEA"), "independent FMEA instance was not created");
    const designId = instances.find(item => item.name === "Design FMEA").id;
    assert(await evaluate(`state.fmea[0]?.action`) === "Unsaved source action", "adding a feature erased the current FMEA data");
    await evaluate(`state.fmea[0].action = "Instance-specific action"; save(); showView("fmea", false, ${JSON.stringify(originalId)});`);
    assert(await evaluate(`state.fmea[0]?.action`) === "Unsaved source action", "duplicated FMEA edits leaked into or erased the source instance");
    await evaluate(`state.workflow.phases.slice(0, 2).forEach(phase => { if (!phase.featureInstanceIds.includes(${JSON.stringify(designId)})) phase.featureInstanceIds.push(${JSON.stringify(designId)}); }); save();`);
    assert(await evaluate(`state.workflow.phases.filter(phase => phase.featureInstanceIds.includes(${JSON.stringify(designId)})).length`) === 2, "one feature instance could not be linked to multiple phases");
    const sanitized = await evaluate(`richTextValue('<p onclick="bad()">Safe <strong>content</strong><script>alert(1)</script><a href="javascript:bad()">link</a></p>')`);
    assert(sanitized.plainText.includes("Safe content") && !/script|onclick|javascript:/i.test(sanitized.html), `workflow rich text was not sanitized: ${JSON.stringify(sanitized)}`);
  });

  await test("new-project wizard creates a user-defined FMEA-only structure", async () => {
    const original = await evaluate(`activeWorkspace().id`);
    await click("#new-workspace-btn");
    await fill('#new-project-form [name="name"]', "Custom FMEA structure");
    await fill('#new-project-form [name="description"]', "A focused project containing only an FMEA analysis phase.");
    await fill('#new-project-form [name="owner"]', "Safety team");
    await fill('#new-project-phases [data-new-phase-field="name"]', "Failure analysis");
    await fill('#new-project-phases [data-new-phase-field="purpose"]', "Perform and review the project FMEA.");
    await click('#new-project-phases [data-new-phase-feature="fmea"]');
    await click('#new-project-form .dialog-actions .primary');
    assert(await evaluate(`state.workflow.phases.length === 1 && state.workflow.phases[0].name === "Failure analysis"`), "custom phase structure was not created");
    assert(await evaluate(`state.featureInstances.length === 1 && state.workflow.phases[0].featureInstanceIds.length === 1 && featureInstanceById(state.workflow.phases[0].featureInstanceIds[0]).featureId === "fmea"`), "FMEA-only feature selection was not preserved");
    await evaluate(`switchWorkspace(${JSON.stringify(original)}, false)`);
  });

  await test("typed HARA template fields retain values when archived", async () => {
    await evaluate(`showView("hara")`); await click("#hara-template-btn");
    await fill('#hara-template-form [name="label"]', "Review authority");
    await fill('#hara-template-form [name="type"]', "select");
    await fill('#hara-template-form [name="options"]', "Safety lead\nIndependent assessor");
    await click('#hara-template-form button[value="default"]');
    assert(await evaluate(`state.haraTemplate.fields.some(field => field.key === "review_authority" && field.type === "select")`), "typed HARA field was not created");
    await click('#hara-template-dialog [data-close-dialog]');
    await click('#hara-body [data-edit-hara]');
    await fill('#hara-form [name="custom_review_authority"]', "Independent assessor");
    const rowId = await evaluate(`document.querySelector('#hara-form [name="id"]').value`);
    await click('#hara-form button[value="default"]');
    assert(await evaluate(`state.hara.find(row => row.id === ${JSON.stringify(rowId)}).custom.review_authority`) === "Independent assessor", "HARA custom value did not persist");
    await click("#hara-template-btn");
    await click('[data-hara-field-archive]');
    assert(await evaluate(`state.haraTemplate.fields.find(field => field.key === "review_authority").archived`), "HARA field was not archived");
    assert(await evaluate(`state.hara.find(row => row.id === ${JSON.stringify(rowId)}).custom.review_authority`) === "Independent assessor", "archiving removed an existing HARA value");
    await click('#hara-template-dialog [data-close-dialog]');
  });

  await test("lifecycle assurance prevents unsupported closure", async () => {
    await click('[data-view="assurance"]');
    await evaluate(`fillAssuranceForm("tests")`);
    await fill('#assurance-fields [name="id"]', "VT-NO-EVIDENCE");
    await fill('#assurance-fields [name="title"]', "Unsupported pass");
    await fill('#assurance-fields [name="requirement"]', "SR-04");
    await fill('#assurance-fields [name="objective"]', "Attempt unsupported closure");
    await fill('#assurance-fields [name="expected"]', "A measurable result");
    await fill('#assurance-fields [name="actual"]', "Claimed pass");
    await fill('#assurance-fields [name="configuration"]', "Unknown configuration");
    await fill('#assurance-fields [name="status"]', "Passed");
    await click('#assurance-form button[value="default"]');
    assert(await evaluate(`window.__lastAlert.includes("approved evidence")`), "unsupported V&V pass did not report the evidence requirement");
    assert(!await evaluate(`state.assurance.tests.some(item => item.id === "VT-NO-EVIDENCE")`), "unsupported V&V pass was saved");
    await evaluate(`document.querySelector("#assurance-dialog").close()`);
  });

  await test("blank workspace clears all preloaded worksheet data", async () => {
    await evaluate(`state = blankWorkspace(); save();`);
    assert(await evaluate(`state.components.length`) === 0, "reset did not clear architecture components");
    await evaluate(`showView("fmea")`);
    assert(await count("#fmea-body tr") === 0, "reset did not clear FMEA rows");
    assert(await count("#hara-body tr") === 0, "reset did not clear HARA rows");
    assert(await count("#sil-body tr") === 0, "reset did not clear SIL assessments");
    assert(await count("#quant-body tr") === 0, "reset did not clear quantitative components");
    assert(await count("#fmeda-body tr") === 0, "reset did not clear FMEDA rows");
    assert(await evaluate(`Object.values(state.assurance).every(items => items.length === 0)`), "reset did not clear lifecycle assurance records");
  });

  await test("existing browser workspaces migrate to include new analysis data", async () => {
    await evaluate(`(async () => {
      const workspace = JSON.parse(localStorage.getItem("safeguard-cobot-workspace-v1"));
      delete workspace.hara;
      delete workspace.safetyGoals;
      delete workspace.silAssessments;
      delete workspace.quantitative;
      delete workspace.fmeda;
      const storedProjects = await projectRepository.listProjects();
      for (const project of storedProjects) await projectRepository.deleteProject(project.id, project.revision);
      await projectRepository.deleteSetting("legacy-v3-migration");
      localStorage.removeItem("safeguard-workspaces-v1");
      sessionStorage.removeItem("safeguard-active-workspace-v1");
      localStorage.setItem("safeguard-cobot-workspace-v1", JSON.stringify(workspace));
      setTimeout(() => location.reload(), 0);
    })()`);
    await retry(async () => { assert(await count("#hara-body tr") === 2, "legacy workspace did not receive HARA seed data"); });
    assert(await count("#goal-list .requirement") === 2, "legacy workspace did not receive safety goals");
    assert(await count("#sil-body tr") === 1, "legacy workspace did not receive AMR SIL assessment data");
    assert(await count("#quant-body tr") === 3, "legacy workspace did not receive quantitative safety data");
    assert(await count("#fmeda-body tr") === 3, "legacy workspace did not receive FMEDA data");
    assert(await count("#assurance-board .assurance-record-group") === 8, "legacy workspace did not receive lifecycle assurance data");
  });

  await test("project files retain the portable versioned envelope", async () => {
    assert(await evaluate(`projectEnvelope().format`) === "asasbits-studio-workspace", "export envelope format is missing");
    assert(await evaluate(`parseProject(JSON.stringify({ ...projectEnvelope(), format: "safeguard-safety-workspace" })).name`) === await evaluate(`activeWorkspace().name`), "legacy project format is no longer supported");
    assert(await evaluate(`projectEnvelope().version`) === 3, "export envelope version is missing");
  });

  assert(browserErrors.length === 0, `browser reported exceptions:\n${browserErrors.join("\n")}`);
  console.log("All browser smoke tests passed.");
} catch (error) {
  console.error(error.message);
  if (browserErrors.length) console.error(browserErrors.join("\n"));
  if (ws?.readyState === WebSocket.OPEN) {
    console.error("Loaded URL:", await evaluate("location.href"));
    console.error("Loaded scripts:", await evaluate(`[...document.scripts].map(x => x.src).join(", ")`));
  }
  process.exitCode = 1;
} finally {
  ws?.close();
  browser.kill();
  server.stop();
}
