import { mock } from 'vitest-mock-extended';
import ClearExpiredEntriesInMapsWithTtlTask from '../../../src/task_queue/tasks/ClearExpiredEntriesInMapsWithTtlTask.js';
import UpdateMinecraftServerBlocklistTask from '../../../src/task_queue/tasks/UpdateMinecraftServerBlocklistTask.js';
import WriteImportQueueSizeToQuestDBTask from '../../../src/task_queue/tasks/WriteImportQueueSizeToQuestDBTask.js';
import TaskExecutingQueue from '../../../src/task_queue/TaskExecutingQueue.js';
import TaskScheduler from '../../../src/task_queue/TaskScheduler.js';
import SentrySdk from '../../../src/util/SentrySdk.js';

let taskScheduler: TaskScheduler;

beforeEach(() => {
  vi.useFakeTimers();
  taskScheduler = new TaskScheduler(
    mock<TaskExecutingQueue>(),
    mock<UpdateMinecraftServerBlocklistTask>(),
    mock<ClearExpiredEntriesInMapsWithTtlTask>(),
    mock<WriteImportQueueSizeToQuestDBTask>(),
  );
});

afterEach(() => {
  taskScheduler.dispose();
  vi.useRealTimers();
});

describe('#runRepeating', () => {
  const error = new Error('Expected test error');

  test.each([
    ['throws', () => {
      throw error;
    }],
    ['rejects', () => Promise.reject(error)],
  ])('Reports the error and keeps repeating when the callback %s', async (_, callback) => {
    const logAndCaptureError = vi.spyOn(SentrySdk, 'logAndCaptureError').mockReturnValue();

    taskScheduler.runRepeating(callback, 1000);
    await vi.advanceTimersByTimeAsync(2000);

    expect(logAndCaptureError.mock.calls).toEqual([[error], [error]]);
  });
});
