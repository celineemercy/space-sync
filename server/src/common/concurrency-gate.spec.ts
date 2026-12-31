import { describe, expect, it } from 'vitest';
import { ConcurrencyGate } from './concurrency-gate.js';

describe('ConcurrencyGate', () => {
  it('caps concurrent execution, drains queued callers, and rejects with 503 when saturated', async () => {
    const gate = new ConcurrencyGate(2, 1);
    const releases: Array<() => void> = [];
    let active = 0;
    let maxActive = 0;

    const makeTask = () =>
      gate.run(async () => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await new Promise<void>((resolve) => {
          releases.push(resolve);
        });
        active -= 1;
        return 'ok';
      });

    const p1 = makeTask();
    const p2 = makeTask();
    const p3 = makeTask(); // queued (queue length = 1)

    // 4th task exceeds maxQueued=1 -> immediate 503 backpressure
    await expect(makeTask()).rejects.toMatchObject({
      status: 503,
      response: { code: 'SERVER_BUSY' },
    });

    expect(maxActive).toBe(2);
    releases.shift()?.();
    await p1;
    releases.shift()?.();
    await p2;
    releases.shift()?.();
    await expect(p3).resolves.toBe('ok');
    expect(maxActive).toBe(2);
  });
});
