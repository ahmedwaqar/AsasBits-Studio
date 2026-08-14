import { mkdir, rename, unlink, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { basename, dirname, join } from "node:path";

export type ProjectRecord = {
  id: string;
  name: string;
  updatedAt: string;
  data: unknown;
  revision?: number;
  [key: string]: unknown;
};

export type ProjectCollection = "workspaces" | "closedWorkspaces" | "archivedWorkspaces";

export type ProjectTombstone = {
  id: string;
  revision: number;
  deletedAt: string;
};

export type ProjectRegistry = {
  version: number;
  workspaces: ProjectRecord[];
  closedWorkspaces: ProjectRecord[];
  archivedWorkspaces: ProjectRecord[];
  tombstones?: ProjectTombstone[];
  [key: string]: unknown;
};

/** Wire format for revision-aware project writes at PUT /api/projects/:id. */
export type ProjectWriteRequest = {
  baseRevision: number;
  project: ProjectRecord;
  collection?: ProjectCollection;
};

/** Wire format for revision-aware project deletion at DELETE /api/projects/:id. */
export type ProjectDeleteRequest = {
  baseRevision: number;
};

const projectCollections: ProjectCollection[] = ["workspaces", "closedWorkspaces", "archivedWorkspaces"];
const emptyRegistry = (): ProjectRegistry => ({ version: 3, workspaces: [], closedWorkspaces: [], archivedWorkspaces: [], tombstones: [] });

export class ProjectService {
  private registry = emptyRegistry();
  private loadPromise: Promise<void> | null = null;
  private writeQueue: Promise<void> = Promise.resolve();
  private readonly storagePath: string;
  private readonly legacyStoragePath: string;

  constructor(storagePath?: string) {
    this.storagePath = storagePath || join(import.meta.dir, "..", ".asasbits-data", "projects.json");
    this.legacyStoragePath = storagePath ? "" : join(import.meta.dir, "..", ".praxis-data", "projects.json");
  }

  private async load() {
    if (!this.loadPromise) this.loadPromise = this.loadFromDisk();
    await this.loadPromise;
  }

  private async loadFromDisk() {
    const file = Bun.file(this.storagePath);
    if (await file.exists()) {
      this.registry = this.validateRegistry(await file.json());
      return;
    }
    if (this.legacyStoragePath) {
      const legacyFile = Bun.file(this.legacyStoragePath);
      if (await legacyFile.exists()) {
        const registry = this.validateRegistry(await legacyFile.json());
        await this.persist(registry);
        this.registry = registry;
      }
    }
  }

  private validateProject(value: unknown): ProjectRecord {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Each project must be an object.");
    const project = value as Record<string, unknown>;
    if (typeof project.id !== "string" || !project.id.trim()) throw new Error("Each project requires an id.");
    if (typeof project.name !== "string" || !project.name.trim()) throw new Error("Each project requires a name.");
    if (!Object.prototype.hasOwnProperty.call(project, "data")) throw new Error("Each project requires data.");
    if (project.revision !== undefined && (!Number.isInteger(project.revision) || Number(project.revision) < 0)) {
      throw new Error("Project revision must be a non-negative integer.");
    }
    return {
      ...project,
      id: project.id,
      name: project.name,
      updatedAt: typeof project.updatedAt === "string" ? project.updatedAt : "",
      data: project.data
    } as ProjectRecord;
  }

  private validateRegistry(value: unknown): ProjectRegistry {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Project registry must be an object.");
    const registry = value as Record<string, unknown>;
    if (!Array.isArray(registry.workspaces)) throw new Error("The active project registry list is required.");
    for (const collection of ["closedWorkspaces", "archivedWorkspaces"] as const) {
      if (registry[collection] !== undefined && !Array.isArray(registry[collection])) {
        throw new Error(`The ${collection} project registry list must be an array.`);
      }
    }
    if (registry.tombstones !== undefined && !Array.isArray(registry.tombstones)) {
      throw new Error("The project tombstones registry list must be an array.");
    }
    const tombstones = ((registry.tombstones as unknown[]) || []).map(value => {
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Each project tombstone must be an object.");
      const tombstone = value as Record<string, unknown>;
      if (typeof tombstone.id !== "string" || !tombstone.id.trim()) throw new Error("Each project tombstone requires an id.");
      if (!Number.isInteger(tombstone.revision) || Number(tombstone.revision) < 1) throw new Error("Project tombstone revision must be a positive integer.");
      if (typeof tombstone.deletedAt !== "string" || !tombstone.deletedAt) throw new Error("Each project tombstone requires a deletion timestamp.");
      return { id: tombstone.id, revision: Number(tombstone.revision), deletedAt: tombstone.deletedAt };
    });
    const liveIds = new Set<string>();
    for (const collection of projectCollections) {
      for (const value of (registry[collection] as unknown[]) || []) {
        if (value && typeof value === "object" && !Array.isArray(value) && typeof (value as Record<string, unknown>).id === "string") {
          liveIds.add((value as Record<string, unknown>).id as string);
        }
      }
    }
    const tombstoneIds = new Set<string>();
    for (const tombstone of tombstones) {
      if (liveIds.has(tombstone.id) || tombstoneIds.has(tombstone.id)) throw new Error(`Project "${tombstone.id}" has conflicting registry records.`);
      tombstoneIds.add(tombstone.id);
    }
    return {
      ...registry,
      version: Number(registry.version) || 1,
      workspaces: registry.workspaces.map(project => this.validateProject(project)),
      closedWorkspaces: ((registry.closedWorkspaces as unknown[]) || []).map(project => this.validateProject(project)),
      archivedWorkspaces: ((registry.archivedWorkspaces as unknown[]) || []).map(project => this.validateProject(project)),
      tombstones
    } as ProjectRegistry;
  }

  private async persist(registry: ProjectRegistry) {
    const directory = dirname(this.storagePath);
    const temporaryPath = join(directory, `.${basename(this.storagePath)}.${process.pid}.${randomUUID()}.tmp`);
    await mkdir(directory, { recursive: true });
    try {
      await writeFile(temporaryPath, JSON.stringify(registry, null, 2), { encoding: "utf8", flag: "wx" });
      await rename(temporaryPath, this.storagePath);
    } catch (error) {
      await unlink(temporaryPath).catch(() => undefined);
      throw error;
    }
  }

  private serializeWrite<T>(operation: () => Promise<T>) {
    const result = this.writeQueue.then(operation);
    this.writeQueue = result.then(() => undefined, () => undefined);
    return result;
  }

  private locateProject(registry: ProjectRegistry, id: string) {
    for (const collection of projectCollections) {
      const index = registry[collection].findIndex(project => project.id === id);
      if (index >= 0) return { collection, index, project: registry[collection][index] };
    }
    return null;
  }

  private locateTombstone(registry: ProjectRegistry, id: string) {
    const index = (registry.tombstones || []).findIndex(tombstone => tombstone.id === id);
    return index >= 0 ? { index, tombstone: (registry.tombstones || [])[index] } : null;
  }

  private conflictResponse(baseRevision: number, current: ReturnType<ProjectService["locateProject"]>, deleted: ReturnType<ProjectService["locateTombstone"]>) {
    const currentRevision = deleted?.tombstone.revision ?? (Number(current?.project.revision) || 0);
    return Response.json({
      code: "REVISION_CONFLICT",
      message: `Project revision ${baseRevision} does not match current revision ${currentRevision}.`,
      currentRevision,
      project: current?.project || null,
      collection: current?.collection || null,
      deleted: Boolean(deleted),
      tombstone: deleted?.tombstone || null
    }, { status: 409 });
  }

  private async replaceProject(request: Request, id: string) {
    let body: ProjectWriteRequest;
    try {
      body = await request.json() as ProjectWriteRequest;
      if (!body || typeof body !== "object") throw new Error("Project write request must be an object.");
      if (!Number.isInteger(body.baseRevision) || body.baseRevision < 0) throw new Error("baseRevision must be a non-negative integer.");
      body.project = this.validateProject(body.project);
      if (body.project.id !== id) throw new Error("Project id must match the request URL.");
      if (body.collection !== undefined && !projectCollections.includes(body.collection)) throw new Error("Unknown project collection.");
    } catch (error) {
      return new Response(error instanceof Error ? error.message : "Invalid project write request.", { status: 400 });
    }

    try {
      return await this.serializeWrite(async () => {
        const current = this.locateProject(this.registry, id);
        const deleted = this.locateTombstone(this.registry, id);
        const currentRevision = deleted?.tombstone.revision ?? (Number(current?.project.revision) || 0);
        if (body.baseRevision !== currentRevision) {
          return this.conflictResponse(body.baseRevision, current, deleted);
        }

        const collection = body.collection || current?.collection || "workspaces";
        const project = { ...body.project, id, revision: currentRevision + 1 };
        const next = structuredClone(this.registry);
        next.version = Math.max(Number(next.version) || 1, 3);
        for (const name of projectCollections) next[name] = next[name].filter(item => item.id !== id);
        next.tombstones = (next.tombstones || []).filter(tombstone => tombstone.id !== id);
        const destinationIndex = current?.collection === collection ? Math.min(current.index, next[collection].length) : next[collection].length;
        next[collection].splice(destinationIndex, 0, project);
        await this.persist(next);
        this.registry = next;
        return Response.json({ project, revision: project.revision, collection });
      });
    } catch (error) {
      return new Response(error instanceof Error ? error.message : "Project could not be saved.", { status: 500 });
    }
  }

  private async deleteProject(request: Request, id: string) {
    let body: ProjectDeleteRequest;
    try {
      body = await request.json() as ProjectDeleteRequest;
      if (!body || typeof body !== "object") throw new Error("Project delete request must be an object.");
      if (!Number.isInteger(body.baseRevision) || body.baseRevision < 0) throw new Error("baseRevision must be a non-negative integer.");
    } catch (error) {
      return new Response(error instanceof Error ? error.message : "Invalid project delete request.", { status: 400 });
    }

    try {
      return await this.serializeWrite(async () => {
        const current = this.locateProject(this.registry, id);
        const deleted = this.locateTombstone(this.registry, id);
        const currentRevision = deleted?.tombstone.revision ?? (Number(current?.project.revision) || 0);
        if (body.baseRevision !== currentRevision) return this.conflictResponse(body.baseRevision, current, deleted);
        if (deleted) {
          return Response.json({ id, revision: deleted.tombstone.revision, deletedAt: deleted.tombstone.deletedAt, deleted: true });
        }

        const tombstone = { id, revision: currentRevision + 1, deletedAt: new Date().toISOString() };
        const next = structuredClone(this.registry);
        next.version = Math.max(Number(next.version) || 1, 3);
        for (const name of projectCollections) next[name] = next[name].filter(item => item.id !== id);
        next.tombstones = [...(next.tombstones || []).filter(item => item.id !== id), tombstone];
        await this.persist(next);
        this.registry = next;
        return Response.json({ ...tombstone, deleted: true });
      });
    } catch (error) {
      return new Response(error instanceof Error ? error.message : "Project could not be deleted.", { status: 500 });
    }
  }

  async handle(request: Request, projectId?: string) {
    await this.load();
    if (projectId !== undefined) {
      if (!projectId.trim()) return new Response("Project id is required.", { status: 400 });
      if (request.method === "PUT") return this.replaceProject(request, projectId);
      if (request.method === "DELETE") return this.deleteProject(request, projectId);
      return new Response("Method not allowed", { status: 405, headers: { allow: "PUT, DELETE" } });
    }
    if (request.method === "GET") {
      await this.writeQueue;
      return Response.json(this.registry);
    }
    return new Response("Method not allowed", { status: 405, headers: { allow: "GET" } });
  }
}
