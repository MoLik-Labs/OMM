export interface Workflow {
  id: string;
  title: string;
  steps: string[];
  deliverable: string;
}
export interface Catalog {
  schema_version: number;
  execution_enabled: false;
  workflows: Workflow[];
  profiles: {
    id: string;
    input_tokens: number;
    output_tokens: number;
    reserve_tokens: number;
  }[];
}
export interface DraftInput {
  title: string;
  task: string;
  workflow: string;
}
export interface Draft extends DraftInput {
  id: string;
  revision: number;
  updated_at: string;
}
export type DraftSummary = Omit<Draft, "task">;
export interface Bootstrap {
  schema_version: 1;
  edition: "TypeScript preview";
  read_only: boolean;
  persistent: boolean;
  execution_enabled: false;
  constraints: { max_drafts: number; max_title: number; max_task: number };
  catalog: Catalog;
}

/** Portable plaintext drafts only; excludes server identity, revisions and configuration. */
export interface DraftBackup {
  format: "omm.draft-backup";
  schema_version: 1;
  exported_at: string;
  drafts: DraftInput[];
}
