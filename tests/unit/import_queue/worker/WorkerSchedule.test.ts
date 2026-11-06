import { deriveWorkerSchedule } from '../../../../src/import_queue/worker/WorkerSchedule.js';

describe(deriveWorkerSchedule, () => {
  test.for([
    { tasksPerMinute: 24, tickIntervalMs: 2500, maxConcurrentTicks: 2 },
    { tasksPerMinute: 1, tickIntervalMs: 60000, maxConcurrentTicks: 1 },
    { tasksPerMinute: 20, tickIntervalMs: 3000, maxConcurrentTicks: 1 },
    { tasksPerMinute: 21, tickIntervalMs: 2857, maxConcurrentTicks: 2 },
    { tasksPerMinute: 100, tickIntervalMs: 600, maxConcurrentTicks: 5 },
  ])('Spaces $tasksPerMinute tasks/min as a tick every $tickIntervalMs ms with $maxConcurrentTicks in flight', ({ tasksPerMinute, tickIntervalMs, maxConcurrentTicks }) => {
    expect(deriveWorkerSchedule(tasksPerMinute)).toEqual({ tickIntervalMs, maxConcurrentTicks });
  });
});
