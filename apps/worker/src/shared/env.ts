export interface WorkerEnv {
  nodeEnv: string;
  workerName: string;
}

export function loadWorkerEnv(): WorkerEnv {
  return {
    nodeEnv: process.env.NODE_ENV ?? "development",
    workerName: process.env.WORKER_NAME ?? "scalyns-worker",
  };
}
