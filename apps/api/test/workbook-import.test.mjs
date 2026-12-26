import { EventEmitter } from 'node:events';
import { Logger } from '@nestjs/common';
import { afterEach, expect, jest, test } from '@jest/globals';

const readers = [];
jest.unstable_mockModule('node:worker_threads', () => ({
  Worker: class extends EventEmitter {
    postMessage = jest.fn();
    terminate = jest.fn(async () => 0);
    constructor() {
      super();
      readers.push(this);
    }
  },
}));
const { importRows } = await import('../dist/organizations/csv-import.js');
const source = { xlsx: Buffer.from('workbook fixture').toString('base64') };

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  readers.length = 0;
});

test('invalid workbook contents return a bad request', async () => {
  const warning = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  const parsing = importRows(source, ['name'], async () => {});
  const rejected = expect(parsing).rejects.toMatchObject({ status: 400 });
  await Promise.resolve();
  const [reader] = readers;
  reader.emit('message', null);
  await rejected;
  expect(reader.terminate).toHaveBeenCalledTimes(1);
  expect(warning).not.toHaveBeenCalled();
});

test('a workbook deadline returns a retryable failure and releases the worker', async () => {
  jest.useFakeTimers();
  const warning = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  const parsing = importRows(source, ['name'], async () => {});
  const rejected = expect(parsing).rejects.toMatchObject({ status: 503 });
  await Promise.resolve();
  readers[0].emit('message', 'ready');
  await jest.advanceTimersByTimeAsync(5000);
  await rejected;
  expect(readers[0].terminate).toHaveBeenCalledTimes(1);
  expect(warning).toHaveBeenCalledTimes(1);
  expect(warning).toHaveBeenCalledWith({ event: 'import.workbook.unavailable', reason: 'deadline', durationMs: 5000 });
});

test('a slower worker startup still leaves the reader time to parse', async () => {
  jest.useFakeTimers();
  const parsing = importRows(source, ['name'], async () => {});
  const completed = expect(parsing).resolves.toEqual([['Imported row']]);
  await jest.advanceTimersByTimeAsync(6000);
  const [reader] = readers;
  expect(reader.postMessage).not.toHaveBeenCalled();
  reader.emit('message', 'ready');
  expect(reader.postMessage).toHaveBeenCalledWith('read');
  await jest.advanceTimersByTimeAsync(2000);
  reader.emit('message', [['name'], ['Imported row']]);
  await completed;
  expect(reader.terminate).toHaveBeenCalledTimes(1);
});

test('a workbook worker that never becomes ready still times out', async () => {
  jest.useFakeTimers();
  const warning = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  const parsing = importRows(source, ['name'], async () => {});
  const rejected = expect(parsing).rejects.toMatchObject({ status: 503 });
  await jest.advanceTimersByTimeAsync(15_000);
  await rejected;
  expect(readers[0].terminate).toHaveBeenCalledTimes(1);
  expect(warning).toHaveBeenCalledWith({ event: 'import.workbook.unavailable', reason: 'startup', durationMs: 15_000 });
});

test('a workbook worker failure omits its raw error from the warning', async () => {
  const warning = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  const parsing = importRows(source, ['name'], async () => {});
  const rejected = expect(parsing).rejects.toMatchObject({ status: 503 });
  await Promise.resolve();
  const [reader] = readers;
  reader.emit('error', new Error('internal worker failure'));
  await rejected;
  expect(reader.terminate).toHaveBeenCalledTimes(1);
  expect(warning).toHaveBeenCalledTimes(1);
  expect(warning).toHaveBeenCalledWith({ event: 'import.workbook.unavailable', reason: 'worker', durationMs: expect.any(Number) });
});
