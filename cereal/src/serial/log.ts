export type Direction = "rx" | "tx";

export type LogEntry = {
  direction: Direction;
  /** Milliseconds since 1970. */
  time: number;
  bytes: Uint8Array;
};

export type LogListener = {
  append(entry: LogEntry): void;
  clear(): void;
};

const BLOCK_BYTES = 64 * 1024;
const BLOCK_ENTRIES = 4096;
const MAX_BLOCKS = 48;
const NEWLINE = 10;

/** Many small entries packed into flat arrays. An object per entry costs ten times more. */
class Block {
  bytes = new Uint8Array(BLOCK_BYTES);
  starts = new Uint32Array(BLOCK_ENTRIES);
  times = new Float64Array(BLOCK_ENTRIES);
  sent = new Uint8Array(BLOCK_ENTRIES);
  used = 0;
  count = 0;

  end(index: number) {
    return index + 1 < this.count ? this.starts[index + 1] : this.used;
  }
}

/**
 * The raw history of one port. It holds at most MAX_BLOCKS blocks, about 6 MB,
 * then reuses the oldest block, so a long session neither grows nor makes garbage.
 */
export class SerialLog {
  #blocks: Block[] = [];
  #maxBlocks: number;
  #size = 0;
  #listeners = new Set<LogListener>();

  constructor(maxBlocks = MAX_BLOCKS) {
    this.#maxBlocks = maxBlocks;
  }

  /** Bytes held now. */
  get size() {
    return this.#size;
  }

  /** Memory reserved now, in bytes. */
  get reserved() {
    return this.#blocks.length * (BLOCK_BYTES + BLOCK_ENTRIES * (4 + 8 + 1));
  }

  append(direction: Direction, bytes: Uint8Array, time = Date.now()) {
    if (bytes.length === 0) return;
    for (let at = 0; at < bytes.length; at += BLOCK_BYTES) {
      this.#store(direction, bytes.subarray(at, at + BLOCK_BYTES), time);
    }
    const entry = { direction, bytes, time };
    for (const listener of this.#listeners) listener.append(entry);
  }

  clear() {
    this.#blocks = [];
    this.#size = 0;
    for (const listener of this.#listeners) listener.clear();
  }

  subscribe(listener: LogListener) {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /**
   * Visits entries from oldest to newest. With maxBytes, visits only about that
   * much of the end, starting on a new line. The bytes are a view into the log:
   * use them during the visit and do not keep them.
   */
  replay(visit: (entry: LogEntry) => void, maxBytes = Infinity) {
    let skip = Math.max(0, this.#size - maxBytes);
    let findLine = skip > 0;
    for (const block of this.#blocks) {
      if (skip >= block.used) {
        skip -= block.used;
        continue;
      }
      for (let i = 0; i < block.count; i++) {
        const end = block.end(i);
        if (end <= skip) continue;
        let start = Math.max(skip, block.starts[i]);
        const sent = block.sent[i] === 1;
        if (findLine && !sent) {
          const newline = block.bytes.subarray(start, end).indexOf(NEWLINE);
          if (newline < 0) continue;
          start += newline + 1;
          findLine = false;
          if (start === end) continue;
        }
        visit({
          direction: sent ? "tx" : "rx",
          time: block.times[i],
          bytes: block.bytes.subarray(start, end),
        });
      }
      skip = 0;
    }
  }

  /** How many bytes from the end hold this many received lines, at least. */
  bytesInLastLines(lines: number) {
    let total = 0;
    for (let b = this.#blocks.length - 1; b >= 0; b--) {
      const { bytes, used } = this.#blocks[b];
      for (let at = used; at > 0; lines--) {
        at = bytes.lastIndexOf(NEWLINE, at - 1);
        if (at < 0) break;
        if (lines === 0) return total + used - at;
      }
      total += used;
    }
    return total;
  }

  #store(direction: Direction, bytes: Uint8Array, time: number) {
    const sent = direction === "tx" ? 1 : 0;
    let block = this.#blocks.at(-1);
    const fits = block !== undefined && block.used + bytes.length <= BLOCK_BYTES;
    const last = block ? block.count - 1 : -1;
    // Chunks from the same millisecond show the same time, so they share an entry.
    // Sent commands stay apart because each one is shown on its own line.
    const joins = fits && last >= 0 && !sent && block!.sent[last] === 0 && block!.times[last] === time;

    if (!joins) {
      if (!block || !fits || block.count === BLOCK_ENTRIES) block = this.#nextBlock();
      block.starts[block.count] = block.used;
      block.times[block.count] = time;
      block.sent[block.count] = sent;
      block.count++;
    }
    block!.bytes.set(bytes, block!.used);
    block!.used += bytes.length;
    this.#size += bytes.length;
  }

  #nextBlock() {
    let block: Block;
    if (this.#blocks.length < this.#maxBlocks) {
      block = new Block();
    } else {
      block = this.#blocks.shift()!;
      this.#size -= block.used;
      block.used = block.count = 0;
    }
    this.#blocks.push(block);
    return block;
  }
}
