import { mkdir, open, rename, unlink } from "node:fs/promises";
import { constants } from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { workflowIds } from "./catalog.js";
import type {
  Draft,
  DraftBackup,
  DraftInput,
  DraftSummary,
} from "./contracts.js";

export const limits = Object.freeze({
  max_drafts: 32,
  max_title: 80,
  max_task: 16000,
});
const MAX_FILE_BYTES = 4 * 1024 * 1024;
export class DomainError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
export function validId(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    id,
  );
}
export function validateInput(value: unknown): DraftInput {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new DomainError(400, "Invalid draft.");
  const v = value as Record<string, unknown>;
  if (
    typeof v.title !== "string" ||
    !v.title.trim() ||
    v.title.length > limits.max_title ||
    v.title.includes("\0") ||
    typeof v.task !== "string" ||
    v.task.length > limits.max_task ||
    v.task.includes("\0") ||
    typeof v.workflow !== "string" ||
    !workflowIds.has(v.workflow)
  )
    throw new DomainError(400, "Invalid draft title, text or workflow.");
  return { title: v.title, task: v.task, workflow: v.workflow };
}
function same(a: DraftInput, b: DraftInput): boolean {
  return a.title === b.title && a.task === b.task && a.workflow === b.workflow;
}
function checkRevision(value: number): void {
  if (!Number.isSafeInteger(value) || value < 0)
    throw new DomainError(400, "Invalid expected revision.");
}

/** One process owns one bounded file. Not a distributed database or workspace editor. */
export class DraftStore {
  #drafts = new Map<string, Draft>();
  #tail: Promise<unknown> = Promise.resolve();
  #queued = 0;
  private constructor(readonly file: string | null) {}
  static async create(file: string | null): Promise<DraftStore> {
    const store = new DraftStore(file);
    if (file) {
      await mkdir(dirname(file), { recursive: true, mode: 0o700 });
      let handle;
      try {
        handle = await open(
          file,
          constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0),
        );
        const stat = await handle.stat();
        if (!stat.isFile() || stat.size > MAX_FILE_BYTES)
          throw new Error("Invalid draft store");
        const bytes = await handle.readFile();
        if (bytes.length > MAX_FILE_BYTES)
          throw new Error("Invalid draft store");
        const data: unknown = JSON.parse(
          new TextDecoder("utf-8", { fatal: true }).decode(bytes),
        );
        if (!data || typeof data !== "object" || Array.isArray(data))
          throw new Error("Invalid draft store");
        const envelope = data as Record<string, unknown>;
        if (
          envelope.schema_version !== 1 ||
          !Array.isArray(envelope.drafts) ||
          envelope.drafts.length > limits.max_drafts
        )
          throw new Error("Invalid draft store");
        for (const entry of envelope.drafts as unknown[]) {
          if (!entry || typeof entry !== "object")
            throw new Error("Invalid draft store");
          const d = entry as Draft;
          validateInput(d);
          if (
            !validId(d.id) ||
            !Number.isSafeInteger(d.revision) ||
            d.revision < 1 ||
            typeof d.updated_at !== "string" ||
            !Number.isFinite(Date.parse(d.updated_at)) ||
            store.#drafts.has(d.id)
          )
            throw new Error("Invalid draft store");
          store.#drafts.set(d.id, {
            ...validateInput(d),
            id: d.id,
            revision: d.revision,
            updated_at: d.updated_at,
          });
        }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT")
          throw new Error(
            "Cannot open draft store safely. Restore a validated backup; no data was overwritten.",
          );
      } finally {
        await handle?.close();
      }
    }
    return store;
  }
  backup(): DraftBackup {
    return {
      format: "omm.draft-backup",
      schema_version: 1,
      exported_at: new Date().toISOString(),
      drafts: [...this.#drafts.values()].map(({ title, task, workflow }) => ({
        title,
        task,
        workflow,
      })),
    };
  }
  restore(value: unknown): Promise<DraftSummary[]> {
    return this.#serialize(async () => {
      if (this.#drafts.size !== 0)
        throw new DomainError(
          409,
          "Restore requires an empty server draft list. Export existing drafts first; nothing was replaced.",
        );
      if (!value || typeof value !== "object" || Array.isArray(value))
        throw new DomainError(400, "Invalid draft backup.");
      const backup = value as Record<string, unknown>;
      if (
        Object.keys(backup).some(
          (key) =>
            !["format", "schema_version", "exported_at", "drafts"].includes(
              key,
            ),
        ) ||
        backup.format !== "omm.draft-backup" ||
        backup.schema_version !== 1 ||
        typeof backup.exported_at !== "string" ||
        backup.exported_at.length > 40 ||
        !Number.isFinite(Date.parse(backup.exported_at)) ||
        !Array.isArray(backup.drafts) ||
        backup.drafts.length < 1 ||
        backup.drafts.length > limits.max_drafts
      )
        throw new DomainError(
          400,
          "Unsupported or invalid draft backup. Use a version 1 OMM draft backup with 1–32 drafts.",
        );
      const next = new Map<string, Draft>();
      const updated_at = new Date().toISOString();
      for (const item of backup.drafts as unknown[]) {
        const input = validateInput(item);
        if (
          Object.keys(item as Record<string, unknown>).some(
            (key) => !["title", "task", "workflow"].includes(key),
          )
        )
          throw new DomainError(
            400,
            "Unknown backup draft fields. No data was imported.",
          );
        let id: string;
        do {
          id = randomUUID();
        } while (next.has(id));
        next.set(id, { ...input, id, revision: 1, updated_at });
      }
      // Validate every entry before any write, then commit one atomic replacement.
      await this.#write(next);
      return this.list();
    });
  }
  list(): DraftSummary[] {
    return [...this.#drafts.values()]
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      .map(({ task: _task, ...rest }) => ({ ...rest }));
  }
  get(id: string): Draft {
    const value = this.#drafts.get(id);
    if (!value) throw new DomainError(404, "Draft not found.");
    return { ...value };
  }
  async #write(next: Map<string, Draft>): Promise<void> {
    if (this.file) {
      const text = JSON.stringify({
        schema_version: 1,
        drafts: [...next.values()],
      });
      if (Buffer.byteLength(text) > MAX_FILE_BYTES)
        throw new DomainError(413, "Draft storage limit reached.");
      const temporary = `${this.file}.${randomUUID()}.tmp`;
      try {
        const handle = await open(temporary, "wx", 0o600);
        try {
          await handle.writeFile(text, "utf8");
          await handle.sync();
        } finally {
          await handle.close();
        }
        await rename(temporary, this.file);
      } finally {
        await unlink(temporary).catch(() => {});
      }
    }
    this.#drafts = next;
  }
  #serialize<T>(action: () => Promise<T>): Promise<T> {
    if (this.#queued >= 32)
      return Promise.reject(
        new DomainError(503, "Draft writer busy. Retry manually."),
      );
    ++this.#queued;
    const pending = this.#tail.then(action).finally(() => {
      --this.#queued;
    });
    this.#tail = pending.catch(() => {});
    return pending;
  }
  save(id: string, expected: number, input: unknown): Promise<Draft> {
    return this.#serialize(async () => {
      if (!validId(id)) throw new DomainError(400, "Invalid draft identifier.");
      checkRevision(expected);
      const fields = validateInput(input),
        previous = this.#drafts.get(id);
      // An uncertain response can be retried with the same id/body/revision.
      // Only the immediately succeeding identical write qualifies as a replay.
      if (
        previous &&
        previous.revision === expected + 1 &&
        same(previous, fields)
      )
        return { ...previous };
      if ((previous?.revision ?? 0) !== expected)
        throw new DomainError(
          409,
          "Draft changed elsewhere. Reload and reconcile before saving.",
        );
      if (!previous && this.#drafts.size >= limits.max_drafts)
        throw new DomainError(
          409,
          "Draft limit reached. Export and remove an older draft.",
        );
      const draft: Draft = {
        ...fields,
        id,
        revision: expected + 1,
        updated_at: new Date().toISOString(),
      };
      if (!Number.isSafeInteger(draft.revision))
        throw new DomainError(
          409,
          "Revision limit reached. Export this draft.",
        );
      const next = new Map(this.#drafts);
      next.set(id, draft);
      await this.#write(next);
      return { ...draft };
    });
  }
  remove(id: string, expected: number): Promise<void> {
    return this.#serialize(async () => {
      checkRevision(expected);
      const previous = this.get(id);
      if (previous.revision !== expected)
        throw new DomainError(
          409,
          "Draft changed elsewhere. Reload before removing.",
        );
      const next = new Map(this.#drafts);
      next.delete(id);
      await this.#write(next);
    });
  }
  async flush(): Promise<void> {
    await this.#tail;
  }
}
