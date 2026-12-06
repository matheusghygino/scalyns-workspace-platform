import type { db } from "@scalyns/db";

import type { Logger } from "../../shared/logger.js";
import { claimReconciliationEvent } from "./reconciliation.events.js";
import { processNextReconciliationEvent } from "./reconciliation.service.js";

export async function runReconciliationEvents(database: typeof db, logger: Logger, limit = 20) {
  let processed = 0;
  let applied = 0;
  for (let index = 0; index < limit; index += 1) {
    const claimed = await claimReconciliationEvent(database);
    if (!claimed) break;
    try {
      const result = await processNextReconciliationEvent(database, claimed);
      processed += 1;
      applied += result.applied;
    } catch (error) {
      logger.error(`Reconciliation event ${claimed.event.id} failed`, error);
    }
  }
  return { processed, applied };
}
