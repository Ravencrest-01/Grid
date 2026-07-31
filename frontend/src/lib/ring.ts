/**
 * Fixed-size ring buffer for high-frequency time series data.
 * Avoiding array shifting/growing keeps memory stable under flood.
 */

export class RingBuffer<T> {
  private buffer: (T | null)[];
  private cursor: number = 0;
  private count: number = 0;

  constructor(public readonly capacity: number) {
    this.buffer = new Array(capacity).fill(null);
  }

  push(item: T): void {
    this.buffer[this.cursor] = item;
    this.cursor = (this.cursor + 1) % this.capacity;
    if (this.count < this.capacity) {
      this.count++;
    }
  }

  toArray(): T[] {
    if (this.count === 0) return [];
    if (this.count < this.capacity) {
      return this.buffer.slice(0, this.count) as T[];
    }
    
    // If full, items from cursor to end are the oldest, 
    // and items from 0 to cursor are the newest.
    const oldest = this.buffer.slice(this.cursor) as T[];
    const newest = this.buffer.slice(0, this.cursor) as T[];
    return oldest.concat(newest);
  }

  clear(): void {
    this.buffer.fill(null);
    this.cursor = 0;
    this.count = 0;
  }
}
