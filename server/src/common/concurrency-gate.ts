import { ApiException } from './api-exception.js';

export class ConcurrencyGate {
  private active = 0;
  private readonly queue: Array<() => void> = [];

  constructor(
    private readonly maxConcurrent: number,
    private readonly maxQueued: number,
    private readonly busyMessage = 'The server is currently busy. Please retry in a moment.',
  ) {}

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.active >= this.maxConcurrent) {
      if (this.queue.length >= this.maxQueued) {
        throw new ApiException(503, 'SERVER_BUSY', this.busyMessage);
      }
      await new Promise<void>((resolve) => {
        this.queue.push(resolve);
      });
    }
    this.active += 1;
    try {
      return await task();
    } finally {
      this.active -= 1;
      const next = this.queue.shift();
      if (next) next();
    }
  }
}

export const imageProcessingGate = new ConcurrencyGate(
  4,
  16,
  'Image processing queue is busy. Please retry your upload in a moment.',
);

export const passwordHashingGate = new ConcurrencyGate(
  8,
  32,
  'Authentication service is busy. Please try again in a moment.',
);
