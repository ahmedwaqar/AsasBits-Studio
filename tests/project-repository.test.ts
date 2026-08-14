import { describe, expect, test } from "bun:test";
import {
  ProjectConflictError,
  ProjectNotFoundError,
  ProjectRepository,
  ProjectRepositoryClosedError,
  type BackendCompareAndSwapResult,
  type BackendDeleteResult,
  type ProjectRepositoryBackend,
  type ProjectRepositoryEvent,
  type RepositoryBroadcastPort,
  type StoredAsset,
  type StoredDirectoryHandle,
  type StoredProject,
  type StoredSetting,
  isProjectRepositoryEvent
} from "../app/project-repository";

type BackendWrite = Parameters<ProjectRepositoryBackend["compareAndSwapProject"]>[0];

function clone<T>(value: T): T {
  return structuredClone(value);
}

class MemoryBackend implements ProjectRepositoryBackend {
  readonly projects = new Map<string, StoredProject>();
  readonly assets = new Map<string, StoredAsset>();
  readonly settings = new Map<string, StoredSetting>();
  readonly handles = new Map<string, StoredDirectoryHandle>();
  isOpen = false;

  async open() { this.isOpen = true; }
  close() { this.isOpen = false; }

  async getProject(id: string) { return this.projects.has(id) ? clone(this.projects.get(id)!) : undefined; }
  async listProjects() { return [...this.projects.values()].map(clone); }

  async compareAndSwapProject(write: BackendWrite): Promise<BackendCompareAndSwapResult> {
    const current = this.projects.get(write.id);
    if ((current?.revision ?? null) !== write.expectedRevision) return { ok: false, current: current ? clone(current) : undefined };
    const project: StoredProject = {
      id: write.id,
      revision: Math.max((current?.revision ?? 0) + 1, write.minimumRevision || 1),
      createdAt: current?.createdAt || write.createdAt,
      updatedAt: write.updatedAt,
      data: clone(write.data)
    };
    this.projects.set(project.id, clone(project));
    return { ok: true, project: clone(project) };
  }

  async deleteProject(id: string, expectedRevision?: number): Promise<BackendDeleteResult> {
    const current = this.projects.get(id);
    if (!current || (expectedRevision !== undefined && expectedRevision !== current.revision)) {
      return { ok: false, current: current ? clone(current) : undefined };
    }
    this.projects.delete(id);
    for (const [assetId, asset] of this.assets) if (asset.projectId === id) this.assets.delete(assetId);
    this.handles.delete(id);
    return { ok: true, project: clone(current) };
  }

  async putAsset(asset: StoredAsset) { this.assets.set(asset.id, clone(asset)); return clone(asset); }
  async getAsset(id: string) { return this.assets.has(id) ? clone(this.assets.get(id)!) : undefined; }
  async listAssets(projectId: string) { return [...this.assets.values()].filter(asset => asset.projectId === projectId).map(clone); }
  async deleteAsset(id: string) { const asset = await this.getAsset(id); this.assets.delete(id); return asset; }
  async putSetting(setting: StoredSetting) { this.settings.set(setting.key, clone(setting)); }
  async getSetting(key: string) { return this.settings.has(key) ? clone(this.settings.get(key)!) : undefined; }
  async listSettings() { return [...this.settings.values()].map(clone); }
  async deleteSetting(key: string) { return this.settings.delete(key); }
  async putDirectoryHandle(record: StoredDirectoryHandle) { this.handles.set(record.projectId, record); }
  async getDirectoryHandle(projectId: string) { return this.handles.get(projectId); }
  async deleteDirectoryHandle(projectId: string) { return this.handles.delete(projectId); }
}

class PausingBackend extends MemoryBackend {
  readonly writeOrder: string[] = [];
  private releaseWrite?: () => void;
  private writeReached?: () => void;
  private block = false;

  blockNextWrite() {
    this.block = true;
    return new Promise<void>(resolve => { this.writeReached = resolve; });
  }

  release() {
    this.block = false;
    this.releaseWrite?.();
  }

  override async compareAndSwapProject(write: BackendWrite): Promise<BackendCompareAndSwapResult> {
    this.writeOrder.push(String((write.data as { label?: string }).label || "create"));
    if (this.block) {
      this.writeReached?.();
      await new Promise<void>(resolve => { this.releaseWrite = resolve; });
    }
    return super.compareAndSwapProject(write);
  }
}

class MemoryBroadcastPort implements RepositoryBroadcastPort {
  readonly sent: unknown[] = [];
  readonly listeners = new Set<EventListener>();
  closed = false;

  postMessage(message: unknown) { this.sent.push(clone(message)); }
  addEventListener(_type: "message", listener: EventListener) { this.listeners.add(listener); }
  removeEventListener(_type: "message", listener: EventListener) { this.listeners.delete(listener); }
  close() { this.closed = true; }
  deliver(message: unknown) {
    for (const listener of this.listeners) listener({ data: message } as MessageEvent<unknown>);
  }
}

function repository(backend = new MemoryBackend(), extra: ConstructorParameters<typeof ProjectRepository>[0] = {}) {
  let tick = 0;
  return new ProjectRepository({
    backend,
    broadcast: false,
    sourceId: "test-tab",
    idGenerator: () => `generated-${++tick}`,
    clock: () => new Date(`2026-08-09T12:00:${String(tick++).padStart(2, "0")}.000Z`),
    ...extra
  });
}

describe("ProjectRepository", () => {
  test("stores projects, Blob assets, settings, and directory handles", async () => {
    const repo = repository();
    const project = await repo.createProject("alpha", { name: "Alpha" });
    expect(project.revision).toBe(1);
    expect((await repo.getProject<{ name: string }>("alpha"))?.data.name).toBe("Alpha");

    const asset = await repo.putAsset({ projectId: "alpha", blob: new Blob(["figure"], { type: "image/svg+xml" }), name: "figure.svg" });
    expect(asset.id).toMatch(/^generated-/);
    expect(await (await repo.getAsset(asset.id))?.blob.text()).toBe("figure");
    expect((await repo.listAssets("alpha"))[0].mimeType).toBe("image/svg+xml");

    await repo.setSetting("notes.zoom", 125);
    expect(await repo.getSetting<number>("notes.zoom")).toBe(125);
    expect((await repo.listSettings()).map(setting => setting.key)).toEqual(["notes.zoom"]);

    const handle = { kind: "directory", name: "Safety projects" };
    await repo.setDirectoryHandle("alpha", handle);
    expect(await repo.getDirectoryHandle("alpha")).toEqual(handle);
    await repo.close();
  });

  test("uses monotonic compare-and-swap revisions and reports stale writes without data loss", async () => {
    const backend = new MemoryBackend();
    const firstTab = repository(backend, { sourceId: "first" });
    const secondTab = repository(backend, { sourceId: "second" });
    await firstTab.createProject("shared", { value: 1 });
    const secondSnapshot = await secondTab.getProject<{ value: number }>("shared");
    const saved = await firstTab.commitProject({ id: "shared", data: { value: 2 }, baseRevision: 1 });
    expect(saved.revision).toBe(2);

    const conflict = await secondTab.tryCommitProject({ id: "shared", data: { value: 99 }, baseRevision: secondSnapshot!.revision });
    expect(conflict.ok).toBe(false);
    if (!conflict.ok) {
      expect(conflict.error).toBeInstanceOf(ProjectConflictError);
      expect(conflict.error.actualRevision).toBe(2);
      expect((conflict.current?.data as { value: number }).value).toBe(2);
    }
    expect((await firstTab.getProject<{ value: number }>("shared"))?.data.value).toBe(2);
    await firstTab.close();
    await secondTab.close();
  });

  test("serializes queued commits and exposes a flush barrier", async () => {
    const backend = new PausingBackend();
    const repo = repository(backend);
    await repo.createProject("queued", { label: "initial" });
    const blockedWriteReached = backend.blockNextWrite();
    const first = repo.commitProject({ id: "queued", data: { label: "first" }, baseRevision: 1 });
    const second = repo.commitProject({ id: "queued", data: { label: "second" }, baseRevision: 2 });
    await blockedWriteReached;
    expect(backend.writeOrder).toEqual(["initial", "first"]);
    let flushed = false;
    const flush = repo.flush("queued").then(() => { flushed = true; });
    await Promise.resolve();
    expect(flushed).toBe(false);
    backend.release();
    expect((await first).revision).toBe(2);
    expect((await second).revision).toBe(3);
    await flush;
    expect(backend.writeOrder).toEqual(["initial", "first", "second"]);
    expect((await repo.getProject<{ label: string }>("queued"))?.data.label).toBe("second");
    await repo.close();
  });

  test("supports migration imports while preserving or advancing revisions", async () => {
    const repo = repository();
    const created = await repo.importProject({ id: "legacy", data: { format: 2 }, revision: 7 });
    expect(created.status).toBe("imported");
    if (created.status === "imported") expect(created.project.revision).toBe(7);

    const skipped = await repo.importProject({ id: "legacy", data: { format: 3 } }, { mode: "skip-existing" });
    expect(skipped.status).toBe("skipped");
    const conflict = await repo.importProject({ id: "legacy", data: { format: 3 } });
    expect(conflict.status).toBe("conflict");

    const overwritten = await repo.importProject({ id: "legacy", data: { format: 3 }, revision: 2 }, { mode: "overwrite" });
    expect(overwritten.status).toBe("imported");
    if (overwritten.status === "imported") expect(overwritten.project.revision).toBe(8);

    const summary = await repo.importLegacyProjects(
      [{ legacyId: "old-a" }, { legacyId: "old-b" }],
      legacy => ({ id: legacy.legacyId, data: { migrated: true } })
    );
    expect(summary).toMatchObject({ imported: 2, skipped: 0, conflicts: 0 });
    await repo.close();
  });

  test("cascades assets and directory handles when a project is deleted", async () => {
    const repo = repository();
    await repo.createProject("remove-me", {});
    const asset = await repo.putAsset({ id: "asset-1", projectId: "remove-me", blob: new Blob(["x"]) });
    await repo.setDirectoryHandle("remove-me", { name: "folder" });
    await expect(repo.deleteProject("remove-me", 99)).rejects.toBeInstanceOf(ProjectConflictError);
    await repo.deleteProject("remove-me", 1);
    expect(await repo.getAsset(asset.id)).toBeUndefined();
    expect(await repo.getDirectoryHandle("remove-me")).toBeUndefined();
    await expect(repo.deleteProject("remove-me")).rejects.toBeInstanceOf(ProjectNotFoundError);
    await repo.close();
  });

  test("publishes typed local events and accepts valid events from other tabs", async () => {
    const backend = new MemoryBackend();
    const port = new MemoryBroadcastPort();
    const repo = repository(backend, { sourceId: "local", broadcastPort: port });
    const received: ProjectRepositoryEvent[] = [];
    repo.subscribe(event => received.push(event));
    await repo.createProject("events", {});
    expect(received[0]).toMatchObject({ type: "project-committed", projectId: "events", revision: 1, sourceId: "local" });
    expect(isProjectRepositoryEvent(port.sent[0])).toBe(true);
    expect(isProjectRepositoryEvent({ type: "project-committed", revision: "one" })).toBe(false);

    port.deliver(port.sent[0]);
    expect(received).toHaveLength(1);
    port.deliver({ version: 1, type: "project-committed", projectId: "events", revision: 2, sourceId: "remote", occurredAt: "2026-08-09T12:00:00.000Z" });
    expect(received).toHaveLength(2);
    expect(received[1].sourceId).toBe("remote");
    await repo.close();
    expect(port.closed).toBe(true);
  });

  test("rejects orphan assets and use after close", async () => {
    const repo = repository();
    await expect(repo.putAsset({ projectId: "missing", blob: new Blob(["x"]) })).rejects.toBeInstanceOf(ProjectNotFoundError);
    await repo.close();
    await expect(repo.getProject("anything")).rejects.toBeInstanceOf(ProjectRepositoryClosedError);
  });

  test("waits for queued durable work before closing the backend", async () => {
    const backend = new PausingBackend();
    const repo = repository(backend);
    await repo.createProject("closing", { label: "initial" });
    const blockedWriteReached = backend.blockNextWrite();
    const commit = repo.commitProject({ id: "closing", data: { label: "saved" }, baseRevision: 1 });
    await blockedWriteReached;
    let closed = false;
    const close = repo.close().then(() => { closed = true; });
    await Promise.resolve();
    expect(closed).toBe(false);
    expect(backend.isOpen).toBe(true);
    backend.release();
    expect((await commit).revision).toBe(2);
    await close;
    expect(backend.isOpen).toBe(false);
  });
});
