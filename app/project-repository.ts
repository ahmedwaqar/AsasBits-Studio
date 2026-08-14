// Durable, local-first project storage. The repository deliberately treats project
// data as opaque structured-clone values so format migrations remain owned by the
// application rather than the persistence layer.

export const PROJECT_REPOSITORY_DATABASE = "asasbits-project-repository";
export const PROJECT_REPOSITORY_VERSION = 1;
export const PROJECT_REPOSITORY_CHANNEL = "asasbits-project-repository-events";

export const PROJECT_STORE = "projects";
export const ASSET_STORE = "assets";
export const SETTING_STORE = "settings";
export const DIRECTORY_HANDLE_STORE = "directoryHandles";

export interface StoredProject<T = unknown> {
  id: string;
  revision: number;
  createdAt: string;
  updatedAt: string;
  data: T;
}

export interface ProjectCommit<T = unknown> {
  id: string;
  data: T;
  /** `null` means the project must not exist. */
  baseRevision: number | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface ProjectImport<T = unknown> {
  id: string;
  data: T;
  /** Preserved when creating; an overwrite always advances the local revision. */
  revision?: number;
  createdAt?: string;
  updatedAt?: string;
}

export type ProjectImportMode = "create-only" | "overwrite" | "skip-existing";

export interface StoredAsset {
  id: string;
  projectId: string;
  blob: Blob;
  name: string;
  mimeType: string;
  createdAt: string;
  updatedAt: string;
  metadata?: Record<string, unknown>;
}

export interface AssetWrite {
  id?: string;
  projectId: string;
  blob: Blob;
  name?: string;
  mimeType?: string;
  metadata?: Record<string, unknown>;
}

export interface StoredSetting<T = unknown> {
  key: string;
  value: T;
  updatedAt: string;
}

export interface StoredDirectoryHandle<T = unknown> {
  projectId: string;
  handle: T;
  updatedAt: string;
}

export type ProjectRepositoryEvent =
  | { version: 1; type: "project-committed" | "project-imported"; sourceId: string; occurredAt: string; projectId: string; revision: number }
  | { version: 1; type: "project-deleted"; sourceId: string; occurredAt: string; projectId: string; revision: number }
  | { version: 1; type: "asset-upserted" | "asset-deleted"; sourceId: string; occurredAt: string; projectId: string; assetId: string }
  | { version: 1; type: "setting-updated" | "setting-deleted"; sourceId: string; occurredAt: string; key: string }
  | { version: 1; type: "directory-handle-updated" | "directory-handle-deleted"; sourceId: string; occurredAt: string; projectId: string };

type ProjectRepositoryEventDetails = ProjectRepositoryEvent extends infer TEvent
  ? TEvent extends ProjectRepositoryEvent
    ? Omit<TEvent, "version" | "sourceId" | "occurredAt">
    : never
  : never;

export type ProjectCommitResult<T = unknown> =
  | { ok: true; project: StoredProject<T> }
  | { ok: false; reason: "conflict"; error: ProjectConflictError; current?: StoredProject<T> };

export type ProjectImportResult<T = unknown> =
  | { status: "imported"; project: StoredProject<T> }
  | { status: "skipped"; project: StoredProject<T> }
  | { status: "conflict"; error: ProjectConflictError; current?: StoredProject<T> };

export interface ProjectImportSummary<T = unknown> {
  imported: number;
  skipped: number;
  conflicts: number;
  results: ProjectImportResult<T>[];
}

export type ProjectRepositoryErrorCode = "conflict" | "not-found" | "closed" | "storage" | "validation";

export class ProjectRepositoryError extends Error {
  readonly code: ProjectRepositoryErrorCode;
  readonly cause?: unknown;

  constructor(code: ProjectRepositoryErrorCode, message: string, cause?: unknown) {
    super(message);
    this.name = "ProjectRepositoryError";
    this.code = code;
    this.cause = cause;
  }
}

export class ProjectConflictError extends ProjectRepositoryError {
  readonly projectId: string;
  readonly expectedRevision: number | null;
  readonly actualRevision: number | null;
  readonly current?: StoredProject;

  constructor(projectId: string, expectedRevision: number | null, current?: StoredProject) {
    const actualRevision = current?.revision ?? null;
    super("conflict", `Project ${projectId} changed: expected revision ${expectedRevision ?? "missing"}, found ${actualRevision ?? "missing"}.`);
    this.name = "ProjectConflictError";
    this.projectId = projectId;
    this.expectedRevision = expectedRevision;
    this.actualRevision = actualRevision;
    this.current = current;
  }
}

export class ProjectNotFoundError extends ProjectRepositoryError {
  readonly projectId: string;

  constructor(projectId: string) {
    super("not-found", `Project ${projectId} was not found.`);
    this.name = "ProjectNotFoundError";
    this.projectId = projectId;
  }
}

export class ProjectRepositoryClosedError extends ProjectRepositoryError {
  constructor() {
    super("closed", "The project repository is closed.");
    this.name = "ProjectRepositoryClosedError";
  }
}

export class ProjectRepositoryStorageError extends ProjectRepositoryError {
  readonly operation: string;

  constructor(operation: string, cause?: unknown) {
    super("storage", `Project storage failed while attempting to ${operation}.`, cause);
    this.name = "ProjectRepositoryStorageError";
    this.operation = operation;
  }
}

export class ProjectRepositoryValidationError extends ProjectRepositoryError {
  constructor(message: string) {
    super("validation", message);
    this.name = "ProjectRepositoryValidationError";
  }
}

export interface BackendProjectWrite {
  id: string;
  data: unknown;
  expectedRevision: number | null;
  minimumRevision?: number;
  createdAt: string;
  updatedAt: string;
}

export type BackendCompareAndSwapResult =
  | { ok: true; project: StoredProject }
  | { ok: false; current?: StoredProject };

export type BackendDeleteResult =
  | { ok: true; project: StoredProject }
  | { ok: false; current?: StoredProject };

/** Storage seam used by IndexedDB in production and in-memory fakes in unit tests. */
export interface ProjectRepositoryBackend {
  open(): Promise<void>;
  close(): void;
  getProject(id: string): Promise<StoredProject | undefined>;
  listProjects(): Promise<StoredProject[]>;
  compareAndSwapProject(write: BackendProjectWrite): Promise<BackendCompareAndSwapResult>;
  deleteProject(id: string, expectedRevision?: number): Promise<BackendDeleteResult>;
  putAsset(asset: StoredAsset): Promise<StoredAsset>;
  getAsset(id: string): Promise<StoredAsset | undefined>;
  listAssets(projectId: string): Promise<StoredAsset[]>;
  deleteAsset(id: string): Promise<StoredAsset | undefined>;
  putSetting(setting: StoredSetting): Promise<void>;
  getSetting(key: string): Promise<StoredSetting | undefined>;
  listSettings(): Promise<StoredSetting[]>;
  deleteSetting(key: string): Promise<boolean>;
  putDirectoryHandle(record: StoredDirectoryHandle): Promise<void>;
  getDirectoryHandle(projectId: string): Promise<StoredDirectoryHandle | undefined>;
  deleteDirectoryHandle(projectId: string): Promise<boolean>;
}

export interface RepositoryBroadcastPort {
  postMessage(message: unknown): void;
  addEventListener(type: "message", listener: EventListener): void;
  removeEventListener(type: "message", listener: EventListener): void;
  close(): void;
}

export interface ProjectRepositoryOptions {
  backend?: ProjectRepositoryBackend;
  indexedDB?: IDBFactory;
  databaseName?: string;
  channelName?: string;
  broadcast?: boolean;
  broadcastPort?: RepositoryBroadcastPort | null;
  sourceId?: string;
  clock?: () => Date;
  idGenerator?: () => string;
}

function validString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function validateId(value: unknown, label: string) {
  if (!validString(value)) throw new ProjectRepositoryValidationError(`${label} must be a non-empty string.`);
  return value;
}

function validateRevision(value: number | null, label = "Revision") {
  if (value !== null && (!Number.isSafeInteger(value) || value < 1)) {
    throw new ProjectRepositoryValidationError(`${label} must be null or a positive integer.`);
  }
  return value;
}

function eventBase(value: Record<string, unknown>) {
  return value.version === 1 && validString(value.type) && validString(value.sourceId) && validString(value.occurredAt);
}

export function isProjectRepositoryEvent(value: unknown): value is ProjectRepositoryEvent {
  if (!value || typeof value !== "object") return false;
  const event = value as Record<string, unknown>;
  if (!eventBase(event)) return false;
  switch (event.type) {
    case "project-committed":
    case "project-imported":
    case "project-deleted":
      return validString(event.projectId) && Number.isSafeInteger(event.revision) && Number(event.revision) >= 1;
    case "asset-upserted":
    case "asset-deleted":
      return validString(event.projectId) && validString(event.assetId);
    case "setting-updated":
    case "setting-deleted":
      return validString(event.key);
    case "directory-handle-updated":
    case "directory-handle-deleted":
      return validString(event.projectId);
    default:
      return false;
  }
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("IndexedDB request failed."));
  });
}

function transactionCompletion(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error || new Error("IndexedDB transaction was aborted."));
    transaction.onerror = () => reject(transaction.error || new Error("IndexedDB transaction failed."));
  });
}

function cursorDeleteAll(request: IDBRequest<IDBCursorWithValue | null>): Promise<void> {
  return new Promise((resolve, reject) => {
    request.onerror = () => reject(request.error || new Error("Unable to enumerate project assets."));
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) {
        resolve();
        return;
      }
      cursor.delete();
      cursor.continue();
    };
  });
}

/** IndexedDB implementation with an atomic compare-and-swap transaction. */
export class IndexedDbProjectRepositoryBackend implements ProjectRepositoryBackend {
  private readonly factory?: IDBFactory;
  private readonly databaseName: string;
  private database?: IDBDatabase;
  private opening?: Promise<void>;

  constructor(factory: IDBFactory | undefined = globalThis.indexedDB, databaseName = PROJECT_REPOSITORY_DATABASE) {
    this.factory = factory;
    this.databaseName = databaseName;
  }

  open(): Promise<void> {
    if (this.database) return Promise.resolve();
    if (this.opening) return this.opening;
    this.opening = new Promise<void>((resolve, reject) => {
      if (!this.factory) {
        reject(new Error("IndexedDB is not available in this browser."));
        return;
      }
      const request = this.factory.open(this.databaseName, PROJECT_REPOSITORY_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        const transaction = request.transaction;
        if (!database.objectStoreNames.contains(PROJECT_STORE)) database.createObjectStore(PROJECT_STORE, { keyPath: "id" });
        let assets: IDBObjectStore;
        if (!database.objectStoreNames.contains(ASSET_STORE)) assets = database.createObjectStore(ASSET_STORE, { keyPath: "id" });
        else assets = transaction!.objectStore(ASSET_STORE);
        if (!assets.indexNames.contains("projectId")) assets.createIndex("projectId", "projectId", { unique: false });
        if (!database.objectStoreNames.contains(SETTING_STORE)) database.createObjectStore(SETTING_STORE, { keyPath: "key" });
        if (!database.objectStoreNames.contains(DIRECTORY_HANDLE_STORE)) database.createObjectStore(DIRECTORY_HANDLE_STORE, { keyPath: "projectId" });
      };
      request.onsuccess = () => {
        this.database = request.result;
        this.database.onversionchange = () => this.close();
        resolve();
      };
      request.onerror = () => reject(request.error || new Error("Unable to open project storage."));
    }).catch(error => {
      this.opening = undefined;
      throw error;
    });
    return this.opening;
  }

  close() {
    this.database?.close();
    this.database = undefined;
    this.opening = undefined;
  }

  private db() {
    if (!this.database) throw new Error("Project storage has not been opened.");
    return this.database;
  }

  async getProject(id: string) {
    const transaction = this.db().transaction(PROJECT_STORE, "readonly");
    const completion = transactionCompletion(transaction);
    const project = await requestResult<StoredProject | undefined>(transaction.objectStore(PROJECT_STORE).get(id));
    await completion;
    return project;
  }

  async listProjects() {
    const transaction = this.db().transaction(PROJECT_STORE, "readonly");
    const completion = transactionCompletion(transaction);
    const projects = await requestResult<StoredProject[]>(transaction.objectStore(PROJECT_STORE).getAll());
    await completion;
    return projects;
  }

  async compareAndSwapProject(write: BackendProjectWrite): Promise<BackendCompareAndSwapResult> {
    const transaction = this.db().transaction(PROJECT_STORE, "readwrite");
    const completion = transactionCompletion(transaction);
    const store = transaction.objectStore(PROJECT_STORE);
    const current = await requestResult<StoredProject | undefined>(store.get(write.id));
    if ((current?.revision ?? null) !== write.expectedRevision) {
      await completion;
      return { ok: false, current };
    }
    const revision = Math.max((current?.revision ?? 0) + 1, write.minimumRevision || 1);
    const project: StoredProject = {
      id: write.id,
      revision,
      createdAt: current?.createdAt || write.createdAt,
      updatedAt: write.updatedAt,
      data: write.data
    };
    await requestResult(store.put(project));
    await completion;
    return { ok: true, project };
  }

  async deleteProject(id: string, expectedRevision?: number): Promise<BackendDeleteResult> {
    const transaction = this.db().transaction([PROJECT_STORE, ASSET_STORE, DIRECTORY_HANDLE_STORE], "readwrite");
    const completion = transactionCompletion(transaction);
    const projectStore = transaction.objectStore(PROJECT_STORE);
    const current = await requestResult<StoredProject | undefined>(projectStore.get(id));
    if (!current || (expectedRevision !== undefined && current.revision !== expectedRevision)) {
      await completion;
      return { ok: false, current };
    }
    await cursorDeleteAll(transaction.objectStore(ASSET_STORE).index("projectId").openCursor(id));
    await requestResult(transaction.objectStore(DIRECTORY_HANDLE_STORE).delete(id));
    await requestResult(projectStore.delete(id));
    await completion;
    return { ok: true, project: current };
  }

  async putAsset(asset: StoredAsset) {
    const transaction = this.db().transaction(ASSET_STORE, "readwrite");
    const completion = transactionCompletion(transaction);
    await requestResult(transaction.objectStore(ASSET_STORE).put(asset));
    await completion;
    return asset;
  }

  async getAsset(id: string) {
    const transaction = this.db().transaction(ASSET_STORE, "readonly");
    const completion = transactionCompletion(transaction);
    const asset = await requestResult<StoredAsset | undefined>(transaction.objectStore(ASSET_STORE).get(id));
    await completion;
    return asset;
  }

  async listAssets(projectId: string) {
    const transaction = this.db().transaction(ASSET_STORE, "readonly");
    const completion = transactionCompletion(transaction);
    const assets = await requestResult<StoredAsset[]>(transaction.objectStore(ASSET_STORE).index("projectId").getAll(projectId));
    await completion;
    return assets;
  }

  async deleteAsset(id: string) {
    const transaction = this.db().transaction(ASSET_STORE, "readwrite");
    const completion = transactionCompletion(transaction);
    const store = transaction.objectStore(ASSET_STORE);
    const asset = await requestResult<StoredAsset | undefined>(store.get(id));
    if (asset) await requestResult(store.delete(id));
    await completion;
    return asset;
  }

  async putSetting(setting: StoredSetting) {
    const transaction = this.db().transaction(SETTING_STORE, "readwrite");
    const completion = transactionCompletion(transaction);
    await requestResult(transaction.objectStore(SETTING_STORE).put(setting));
    await completion;
  }

  async getSetting(key: string) {
    const transaction = this.db().transaction(SETTING_STORE, "readonly");
    const completion = transactionCompletion(transaction);
    const setting = await requestResult<StoredSetting | undefined>(transaction.objectStore(SETTING_STORE).get(key));
    await completion;
    return setting;
  }

  async listSettings() {
    const transaction = this.db().transaction(SETTING_STORE, "readonly");
    const completion = transactionCompletion(transaction);
    const settings = await requestResult<StoredSetting[]>(transaction.objectStore(SETTING_STORE).getAll());
    await completion;
    return settings;
  }

  async deleteSetting(key: string) {
    const transaction = this.db().transaction(SETTING_STORE, "readwrite");
    const completion = transactionCompletion(transaction);
    const store = transaction.objectStore(SETTING_STORE);
    const existing = await requestResult<StoredSetting | undefined>(store.get(key));
    if (existing) await requestResult(store.delete(key));
    await completion;
    return Boolean(existing);
  }

  async putDirectoryHandle(record: StoredDirectoryHandle) {
    const transaction = this.db().transaction(DIRECTORY_HANDLE_STORE, "readwrite");
    const completion = transactionCompletion(transaction);
    await requestResult(transaction.objectStore(DIRECTORY_HANDLE_STORE).put(record));
    await completion;
  }

  async getDirectoryHandle(projectId: string) {
    const transaction = this.db().transaction(DIRECTORY_HANDLE_STORE, "readonly");
    const completion = transactionCompletion(transaction);
    const record = await requestResult<StoredDirectoryHandle | undefined>(transaction.objectStore(DIRECTORY_HANDLE_STORE).get(projectId));
    await completion;
    return record;
  }

  async deleteDirectoryHandle(projectId: string) {
    const transaction = this.db().transaction(DIRECTORY_HANDLE_STORE, "readwrite");
    const completion = transactionCompletion(transaction);
    const store = transaction.objectStore(DIRECTORY_HANDLE_STORE);
    const existing = await requestResult<StoredDirectoryHandle | undefined>(store.get(projectId));
    if (existing) await requestResult(store.delete(projectId));
    await completion;
    return Boolean(existing);
  }
}

export class ProjectRepository {
  private readonly backend: ProjectRepositoryBackend;
  private readonly clock: () => Date;
  private readonly idGenerator: () => string;
  /** Stable for this repository instance, allowing subscribers to distinguish local events. */
  readonly sourceId: string;
  private readonly channel: RepositoryBroadcastPort | null;
  private readonly listeners = new Set<(event: ProjectRepositoryEvent) => void>();
  private readonly queues = new Map<string, Promise<void>>();
  private readyPromise?: Promise<void>;
  private closing = false;
  private closed = false;
  private readonly channelListener: EventListener;

  constructor(options: ProjectRepositoryOptions = {}) {
    this.backend = options.backend || new IndexedDbProjectRepositoryBackend(options.indexedDB, options.databaseName);
    this.clock = options.clock || (() => new Date());
    this.idGenerator = options.idGenerator || (() => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`);
    this.sourceId = options.sourceId || this.idGenerator();
    if (options.broadcastPort !== undefined) this.channel = options.broadcastPort;
    else if (options.broadcast !== false && typeof globalThis.BroadcastChannel === "function") this.channel = new BroadcastChannel(options.channelName || PROJECT_REPOSITORY_CHANNEL);
    else this.channel = null;
    this.channelListener = (raw: Event) => {
      const event = (raw as MessageEvent<unknown>).data;
      if (!isProjectRepositoryEvent(event) || event.sourceId === this.sourceId) return;
      this.notify(event);
    };
    this.channel?.addEventListener("message", this.channelListener);
  }

  static async open(options: ProjectRepositoryOptions = {}) {
    const repository = new ProjectRepository(options);
    try {
      await repository.ready();
      return repository;
    } catch (error) {
      await repository.close();
      throw error;
    }
  }

  async ready() {
    this.assertAvailable();
    if (!this.readyPromise) {
      this.readyPromise = this.backend.open().catch(error => {
        this.readyPromise = undefined;
        throw error instanceof ProjectRepositoryError ? error : new ProjectRepositoryStorageError("open the database", error);
      });
    }
    await this.readyPromise;
    return this;
  }

  subscribe(listener: (event: ProjectRepositoryEvent) => void) {
    this.assertAvailable();
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async getProject<T = unknown>(id: string): Promise<StoredProject<T> | undefined> {
    validateId(id, "Project id");
    return await this.storage("read a project", () => this.backend.getProject(id)) as StoredProject<T> | undefined;
  }

  async listProjects<T = unknown>(): Promise<StoredProject<T>[]> {
    const projects = await this.storage("list projects", () => this.backend.listProjects()) as StoredProject<T>[];
    return projects.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || left.id.localeCompare(right.id));
  }

  async commitProject<T = unknown>(commit: ProjectCommit<T>): Promise<StoredProject<T>> {
    validateId(commit.id, "Project id");
    validateRevision(commit.baseRevision, "Base revision");
    return this.enqueue(commit.id, () => this.commitNow(commit, "project-committed"));
  }

  async tryCommitProject<T = unknown>(commit: ProjectCommit<T>): Promise<ProjectCommitResult<T>> {
    try {
      return { ok: true, project: await this.commitProject(commit) };
    } catch (error) {
      if (!(error instanceof ProjectConflictError)) throw error;
      return { ok: false, reason: "conflict", error, current: error.current as StoredProject<T> | undefined };
    }
  }

  createProject<T = unknown>(id: string, data: T) {
    return this.commitProject({ id, data, baseRevision: null });
  }

  async importProject<T = unknown>(project: ProjectImport<T>, options: { mode?: ProjectImportMode } = {}): Promise<ProjectImportResult<T>> {
    validateId(project.id, "Project id");
    if (project.revision !== undefined) validateRevision(project.revision, "Imported revision");
    const mode = options.mode || "create-only";
    if (!["create-only", "overwrite", "skip-existing"].includes(mode)) {
      throw new ProjectRepositoryValidationError(`Unknown project import mode: ${String(mode)}.`);
    }
    return this.enqueue<ProjectImportResult<T>>(project.id, async () => {
      const current = await this.storage("inspect an imported project", () => this.backend.getProject(project.id)) as StoredProject<T> | undefined;
      if (current && mode === "skip-existing") return { status: "skipped", project: current };
      if (current && mode === "create-only") {
        const error = new ProjectConflictError(project.id, null, current);
        return { status: "conflict", error, current };
      }
      const result = await this.commitNow({
        id: project.id,
        data: project.data,
        baseRevision: current?.revision ?? null,
        createdAt: project.createdAt,
        updatedAt: project.updatedAt
      }, "project-imported", project.revision);
      return { status: "imported", project: result };
    }).catch(error => {
      if (!(error instanceof ProjectConflictError)) throw error;
      return { status: "conflict", error, current: error.current as StoredProject<T> | undefined } as ProjectImportResult<T>;
    });
  }

  async importProjects<T = unknown>(projects: Iterable<ProjectImport<T>>, options: { mode?: ProjectImportMode } = {}): Promise<ProjectImportSummary<T>> {
    const results = await Promise.all([...projects].map(project => this.importProject(project, options)));
    return {
      imported: results.filter(result => result.status === "imported").length,
      skipped: results.filter(result => result.status === "skipped").length,
      conflicts: results.filter(result => result.status === "conflict").length,
      results
    };
  }

  async importLegacyProjects<TLegacy, T = unknown>(
    projects: Iterable<TLegacy> | AsyncIterable<TLegacy>,
    migrate: (legacy: TLegacy, index: number) => ProjectImport<T> | null | Promise<ProjectImport<T> | null>,
    options: { mode?: ProjectImportMode } = {}
  ): Promise<ProjectImportSummary<T>> {
    const migrated: ProjectImport<T>[] = [];
    let index = 0;
    for await (const legacy of projects) {
      const project = await migrate(legacy, index++);
      if (project) migrated.push(project);
    }
    return this.importProjects(migrated, options);
  }

  async deleteProject(id: string, expectedRevision?: number) {
    validateId(id, "Project id");
    if (expectedRevision !== undefined) validateRevision(expectedRevision, "Expected revision");
    return this.enqueue(id, async () => {
      const result = await this.storage("delete a project", () => this.backend.deleteProject(id, expectedRevision));
      if (!result.ok) {
        const current = "current" in result ? result.current : undefined;
        if (!current) throw new ProjectNotFoundError(id);
        throw new ProjectConflictError(id, expectedRevision ?? null, current);
      }
      this.publish({ type: "project-deleted", projectId: id, revision: result.project.revision });
      return result.project;
    });
  }

  async putAsset(write: AssetWrite, options: { allowMissingProject?: boolean } = {}) {
    validateId(write.projectId, "Asset project id");
    if (!(write.blob instanceof Blob)) throw new ProjectRepositoryValidationError("Asset data must be a Blob.");
    if (!options.allowMissingProject && !await this.getProject(write.projectId)) throw new ProjectNotFoundError(write.projectId);
    const id = validateId(write.id || this.idGenerator(), "Asset id");
    const existing = await this.getAsset(id);
    if (existing && existing.projectId !== write.projectId) throw new ProjectRepositoryValidationError(`Asset ${id} already belongs to another project.`);
    const now = this.now();
    const asset: StoredAsset = {
      id,
      projectId: write.projectId,
      blob: write.blob,
      name: write.name || existing?.name || id,
      mimeType: write.mimeType || write.blob.type || existing?.mimeType || "application/octet-stream",
      createdAt: existing?.createdAt || now,
      updatedAt: now,
      ...(write.metadata ? { metadata: write.metadata } : existing?.metadata ? { metadata: existing.metadata } : {})
    };
    const stored = await this.storage("store an asset", () => this.backend.putAsset(asset));
    this.publish({ type: "asset-upserted", projectId: stored.projectId, assetId: stored.id });
    return stored;
  }

  async getAsset(id: string) {
    validateId(id, "Asset id");
    return this.storage("read an asset", () => this.backend.getAsset(id));
  }

  async listAssets(projectId: string) {
    validateId(projectId, "Project id");
    const assets = await this.storage("list project assets", () => this.backend.listAssets(projectId));
    return assets.sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id));
  }

  async deleteAsset(id: string) {
    validateId(id, "Asset id");
    const asset = await this.storage("delete an asset", () => this.backend.deleteAsset(id));
    if (asset) this.publish({ type: "asset-deleted", projectId: asset.projectId, assetId: asset.id });
    return Boolean(asset);
  }

  async setSetting<T = unknown>(key: string, value: T) {
    validateId(key, "Setting key");
    const setting: StoredSetting<T> = { key, value, updatedAt: this.now() };
    await this.storage("store a setting", () => this.backend.putSetting(setting));
    this.publish({ type: "setting-updated", key });
    return setting;
  }

  async getSetting<T = unknown>(key: string): Promise<T | undefined> {
    validateId(key, "Setting key");
    const setting = await this.storage("read a setting", () => this.backend.getSetting(key));
    return setting?.value as T | undefined;
  }

  async listSettings() {
    const settings = await this.storage("list settings", () => this.backend.listSettings());
    return settings.sort((left, right) => left.key.localeCompare(right.key));
  }

  async deleteSetting(key: string) {
    validateId(key, "Setting key");
    const deleted = await this.storage("delete a setting", () => this.backend.deleteSetting(key));
    if (deleted) this.publish({ type: "setting-deleted", key });
    return deleted;
  }

  async setDirectoryHandle<T = unknown>(projectId: string, handle: T) {
    validateId(projectId, "Project id");
    const record: StoredDirectoryHandle<T> = { projectId, handle, updatedAt: this.now() };
    await this.storage("store a directory handle", () => this.backend.putDirectoryHandle(record));
    this.publish({ type: "directory-handle-updated", projectId });
    return record;
  }

  async getDirectoryHandle<T = unknown>(projectId: string): Promise<T | undefined> {
    validateId(projectId, "Project id");
    const record = await this.storage("read a directory handle", () => this.backend.getDirectoryHandle(projectId));
    return record?.handle as T | undefined;
  }

  async deleteDirectoryHandle(projectId: string) {
    validateId(projectId, "Project id");
    const deleted = await this.storage("delete a directory handle", () => this.backend.deleteDirectoryHandle(projectId));
    if (deleted) this.publish({ type: "directory-handle-deleted", projectId });
    return deleted;
  }

  async flush(projectId?: string) {
    this.assertAvailable();
    if (projectId) {
      validateId(projectId, "Project id");
      await this.queues.get(projectId);
      return;
    }
    while (this.queues.size) await Promise.all([...this.queues.values()]);
  }

  async close() {
    if (this.closed || this.closing) return;
    await this.flush();
    this.closing = true;
    this.channel?.removeEventListener("message", this.channelListener);
    this.channel?.close();
    this.listeners.clear();
    this.backend.close();
    this.closed = true;
    this.closing = false;
  }

  private async commitNow<T>(commit: ProjectCommit<T>, eventType: "project-committed" | "project-imported", minimumRevision?: number) {
    const now = this.now();
    const result = await this.storage("commit a project", () => this.backend.compareAndSwapProject({
      id: commit.id,
      data: commit.data,
      expectedRevision: commit.baseRevision,
      minimumRevision,
      createdAt: commit.createdAt || now,
      updatedAt: commit.updatedAt || now
    }));
    if (!result.ok) throw new ProjectConflictError(commit.id, commit.baseRevision, "current" in result ? result.current : undefined);
    this.publish({ type: eventType, projectId: commit.id, revision: result.project.revision });
    return result.project as StoredProject<T>;
  }

  private enqueue<T>(projectId: string, operation: () => Promise<T>) {
    this.assertAvailable();
    const prior = this.queues.get(projectId) || Promise.resolve();
    const result = prior.then(operation, operation);
    const tail = result.then(() => undefined, () => undefined);
    this.queues.set(projectId, tail);
    void tail.finally(() => {
      if (this.queues.get(projectId) === tail) this.queues.delete(projectId);
    });
    return result;
  }

  private async storage<T>(operation: string, action: () => Promise<T>) {
    this.assertAvailable();
    await this.ready();
    try {
      return await action();
    } catch (error) {
      if (error instanceof ProjectRepositoryError) throw error;
      throw new ProjectRepositoryStorageError(operation, error);
    }
  }

  private publish(details: ProjectRepositoryEventDetails) {
    const event = { version: 1, sourceId: this.sourceId, occurredAt: this.now(), ...details } as ProjectRepositoryEvent;
    this.notify(event);
    try { this.channel?.postMessage(event); }
    catch { /* A notification failure must never invalidate a durable commit. */ }
  }

  private notify(event: ProjectRepositoryEvent) {
    for (const listener of this.listeners) {
      try { listener(event); }
      catch { /* Isolate subscribers from the repository's storage lifecycle. */ }
    }
  }

  private now() {
    return this.clock().toISOString();
  }

  private assertAvailable() {
    if (this.closed || this.closing) throw new ProjectRepositoryClosedError();
  }
}
