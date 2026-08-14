import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ProjectService, type ProjectRecord } from "../services/project-service";
import { routeProjectRequest } from "../server";

const temporaryRoots: string[] = [];

function project(id: string, name = id, revision?: number): ProjectRecord {
  return { id, name, updatedAt: "2026-08-09T12:00:00.000Z", data: { note: name }, ...(revision === undefined ? {} : { revision }) };
}

async function fixture(registry: unknown = { version: 1, workspaces: [], closedWorkspaces: [], archivedWorkspaces: [] }) {
  const root = await mkdtemp(join(tmpdir(), "asasbits-project-service-"));
  temporaryRoots.push(root);
  const storagePath = join(root, "projects.json");
  await writeFile(storagePath, JSON.stringify(registry));
  return { root, storagePath, service: new ProjectService(storagePath) };
}

function projectRequest(id: string, baseRevision: number, next: ProjectRecord, collection?: string) {
  return new Request(`http://localhost/api/projects/${encodeURIComponent(id)}`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ baseRevision, project: next, ...(collection ? { collection } : {}) })
  });
}

function deleteRequest(id: string, baseRevision: number) {
  return new Request(`http://localhost/api/projects/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ baseRevision })
  });
}

afterEach(async () => {
  await Promise.all(temporaryRoots.splice(0).map(root => rm(root, { recursive: true, force: true })));
});

describe("project service", () => {
  test("loads active, closed, and archived legacy registry records without dropping metadata", async () => {
    const registry = {
      version: 2,
      marker: "preserved",
      workspaces: [project("active")],
      closedWorkspaces: [project("closed", "Closed", 2)],
      archivedWorkspaces: [project("archived", "Archived", 4)]
    };
    const { service } = await fixture(registry);
    const response = await service.handle(new Request("http://localhost/api/projects"));
    const stored = await response.json();

    expect(response.status).toBe(200);
    expect(stored.marker).toBe("preserved");
    expect(stored.workspaces.map(item => item.id)).toEqual(["active"]);
    expect(stored.closedWorkspaces.map(item => item.id)).toEqual(["closed"]);
    expect(stored.archivedWorkspaces.map(item => item.id)).toEqual(["archived"]);
    expect(stored.tombstones).toEqual([]);
  });

  test("increments revisions, moves collections, and rejects stale writes without changing disk", async () => {
    const { storagePath, service } = await fixture({ version: 2, workspaces: [project("alpha")], closedWorkspaces: [] });
    const first = await service.handle(projectRequest("alpha", 0, project("alpha", "Updated")), "alpha");
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ revision: 1, collection: "workspaces", project: { id: "alpha", revision: 1 } });

    const moved = await service.handle(projectRequest("alpha", 1, project("alpha", "Archived"), "archivedWorkspaces"), "alpha");
    expect(moved.status).toBe(200);
    expect(await moved.json()).toMatchObject({ revision: 2, collection: "archivedWorkspaces" });

    const stale = await service.handle(projectRequest("alpha", 1, project("alpha", "Stale")), "alpha");
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ code: "REVISION_CONFLICT", currentRevision: 2, project: { name: "Archived" } });

    const stored = JSON.parse(await readFile(storagePath, "utf8"));
    expect(stored.workspaces).toEqual([]);
    expect(stored.archivedWorkspaces).toMatchObject([{ id: "alpha", name: "Archived", revision: 2 }]);
  });

  test("serializes competing writes and leaves one complete atomic registry file", async () => {
    const { root, storagePath, service } = await fixture();
    const responses = await Promise.all([
      service.handle(projectRequest("new", 0, project("new", "First")), "new"),
      service.handle(projectRequest("new", 0, project("new", "Second")), "new")
    ]);

    expect(responses.map(response => response.status).sort()).toEqual([200, 409]);
    const stored = JSON.parse(await readFile(storagePath, "utf8"));
    expect(stored.workspaces).toHaveLength(1);
    expect(stored.workspaces[0]).toMatchObject({ id: "new", revision: 1 });
    expect((await readdir(root)).filter(name => name.endsWith(".tmp"))).toEqual([]);
  });

  test("persists a deletion tombstone and blocks stale PUT and DELETE after reload", async () => {
    const { storagePath, service } = await fixture({
      version: 3,
      workspaces: [project("deleted-project", "Delete me", 2)],
      closedWorkspaces: [],
      archivedWorkspaces: []
    });
    const deleted = await service.handle(deleteRequest("deleted-project", 2), "deleted-project");
    expect(deleted.status).toBe(200);
    const deletion = await deleted.json();
    expect(deletion).toMatchObject({ id: "deleted-project", revision: 3, deleted: true });
    expect(Date.parse(deletion.deletedAt)).not.toBeNaN();

    const stored = JSON.parse(await readFile(storagePath, "utf8"));
    expect(stored.workspaces).toEqual([]);
    expect(stored.tombstones).toEqual([{ id: "deleted-project", revision: 3, deletedAt: deletion.deletedAt }]);

    const reloaded = new ProjectService(storagePath);
    const stalePut = await reloaded.handle(projectRequest("deleted-project", 2, project("deleted-project", "Offline edit")), "deleted-project");
    expect(stalePut.status).toBe(409);
    expect(await stalePut.json()).toMatchObject({
      code: "REVISION_CONFLICT",
      currentRevision: 3,
      deleted: true,
      project: null,
      collection: null,
      tombstone: { id: "deleted-project", revision: 3 }
    });

    const staleDelete = await reloaded.handle(deleteRequest("deleted-project", 2), "deleted-project");
    expect(staleDelete.status).toBe(409);
    expect(await staleDelete.json()).toMatchObject({ code: "REVISION_CONFLICT", currentRevision: 3, deleted: true });
  });

  test("permits an explicit current-revision recreation and removes its tombstone", async () => {
    const deletedAt = "2026-08-09T12:30:00.000Z";
    const { storagePath, service } = await fixture({
      version: 3,
      workspaces: [],
      closedWorkspaces: [],
      archivedWorkspaces: [],
      tombstones: [{ id: "restore", revision: 6, deletedAt }]
    });
    const response = await service.handle(projectRequest("restore", 6, project("restore", "Restored")), "restore");
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ revision: 7, project: { id: "restore", revision: 7 } });

    const stored = JSON.parse(await readFile(storagePath, "utf8"));
    expect(stored.tombstones).toEqual([]);
    expect(stored.workspaces).toMatchObject([{ id: "restore", name: "Restored", revision: 7 }]);
  });

  test("serializes a same-revision PUT and DELETE without leaving live and deleted records", async () => {
    const { root, storagePath, service } = await fixture({
      version: 3,
      workspaces: [project("race", "Before", 4)],
      closedWorkspaces: [],
      archivedWorkspaces: [],
      tombstones: []
    });
    const responses = await Promise.all([
      service.handle(deleteRequest("race", 4), "race"),
      service.handle(projectRequest("race", 4, project("race", "Concurrent edit")), "race")
    ]);
    expect(responses.map(response => response.status).sort()).toEqual([200, 409]);

    const stored = JSON.parse(await readFile(storagePath, "utf8"));
    const live = stored.workspaces.filter(item => item.id === "race");
    const tombstones = stored.tombstones.filter(item => item.id === "race");
    expect(live.length + tombstones.length).toBe(1);
    expect((live[0]?.revision || tombstones[0]?.revision)).toBe(5);
    expect((await readdir(root)).filter(name => name.endsWith(".tmp"))).toEqual([]);
  });

  test("keeps registry GET compatible while requiring revision-aware project writes", async () => {
    const { service } = await fixture();
    const replacement = { version: 3, workspaces: [project("replacement")], closedWorkspaces: [], archivedWorkspaces: [] };
    const response = await service.handle(new Request("http://localhost/api/projects", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(replacement)
    }));
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET");
  });

  test("routes encoded project ids through the server request router", async () => {
    const { service } = await fixture();
    const id = "project with spaces";
    const routed = routeProjectRequest(new Request(`http://localhost/api/projects/${encodeURIComponent(id)}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ baseRevision: 0, project: project(id) })
    }), service);
    if (!routed) throw new Error("The project route was not recognized.");
    const response = await routed;

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ revision: 1, project: { id } });
    const deleteRoute = routeProjectRequest(deleteRequest(id, 1), service);
    if (!deleteRoute) throw new Error("The project delete route was not recognized.");
    expect((await deleteRoute).status).toBe(200);
    const registryRoute = routeProjectRequest(new Request("http://localhost/api/projects"), service);
    if (!registryRoute) throw new Error("The registry route was not recognized.");
    const registryResponse = await registryRoute;
    expect(await registryResponse.json()).toMatchObject({ workspaces: [], tombstones: [{ id, revision: 2 }] });
  });
});
