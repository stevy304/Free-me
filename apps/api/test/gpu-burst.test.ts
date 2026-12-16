import { shouldStartGpu } from '../src/media/gpu-burst';

describe('GPU on demand: when to start the rented GPU', () => {
  const base = { waiting: 0, oldestWaitMs: 0, gpuRunning: false, minWaiting: 3, maxWaitMs: 300_000 };
  it('does nothing with an empty queue', () => expect(shouldStartGpu(base)).toBe(false));
  it('waits for a few videos before paying for a GPU', () => expect(shouldStartGpu({ ...base, waiting: 2, oldestWaitMs: 60_000 })).toBe(false));
  it('starts once enough videos wait', () => expect(shouldStartGpu({ ...base, waiting: 3 })).toBe(true));
  it('starts for one video that waited too long', () => expect(shouldStartGpu({ ...base, waiting: 1, oldestWaitMs: 300_000 })).toBe(true));
  it('never starts a second GPU while one is alive', () => expect(shouldStartGpu({ ...base, waiting: 50, oldestWaitMs: 1e9, gpuRunning: true })).toBe(false));
});
