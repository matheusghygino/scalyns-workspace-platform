import type { db } from "@scalyns/db";

/** Short transactions surround persistence/effects; provider network requests never run inside them. */
export interface IntegrationExecution {
  jobId: string;
  attempt: number;
  completedEntities: string[];
  beforeNetwork: () => Promise<void>;
  persist: <T>(operation: (database: typeof db) => Promise<T>) => Promise<T>;
  effect: <T>(operation: (database: typeof db) => Promise<T>) => Promise<T>;
}
