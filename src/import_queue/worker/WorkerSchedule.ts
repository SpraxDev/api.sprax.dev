export type WorkerSchedule = {
  tickIntervalMs: number;
  maxConcurrentTicks: number;
};

export function deriveWorkerSchedule(tasksPerMinute: number): WorkerSchedule {
  return {
    tickIntervalMs: Math.round(60_000 / tasksPerMinute),
    maxConcurrentTicks: Math.ceil(tasksPerMinute / 20),
  };
}
