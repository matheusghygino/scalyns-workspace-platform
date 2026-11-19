export const integrationQueueStatus: {
  running: boolean;
  lastStartedAt: Date | null;
  lastCompletedAt: Date | null;
  lastProcessed: number;
  lastError: string | null;
} = {
  running: false,
  lastStartedAt: null,
  lastCompletedAt: null,
  lastProcessed: 0,
  lastError: null,
};
