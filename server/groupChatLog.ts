import { readFile } from 'node:fs/promises';

export type ChatLogEntry = { seq: number; at: number; speaker: string; text: string; bot?: true };

type KeyLog = { nextSeq: number; dropped: boolean; entries: ChatLogEntry[] };

const MAX_ENTRIES = 2000;
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_TEXT = 4000;
const MAX_SPEAKER = 200;
const DEFAULT_WINDOW = 300;

/** Per-group chat text kept on disk until it has been summarised. Keys are `line:<id>` / `telegram:<id>`. */
export class GroupChatLog {
  private logs = new Map<string, KeyLog>();

  constructor(
    private readonly path: string,
    private readonly writeJson: (path: string, data: () => unknown) => Promise<void>,
    private readonly now: () => number = Date.now,
  ) {}

  async load(): Promise<void> {
    this.logs.clear();
    let raw: string;
    try { raw = await readFile(this.path, 'utf8'); } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.warn('Group chat log unreadable; starting empty.');
      return;
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
      for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
        const log = value as Partial<KeyLog> | null;
        if (!log || !Array.isArray(log.entries)) throw new Error('bad entry list');
        const entries = log.entries.filter((e): e is ChatLogEntry => !!e && typeof e.seq === 'number' && typeof e.at === 'number'
          && typeof e.speaker === 'string' && typeof e.text === 'string');
        const last = entries.at(-1)?.seq ?? 0;
        this.logs.set(key, { nextSeq: Math.max(typeof log.nextSeq === 'number' ? log.nextSeq : 1, last + 1), dropped: log.dropped === true, entries });
      }
    } catch {
      this.logs.clear();
      console.warn('Group chat log is invalid; starting empty.');
    }
  }

  pendingKeys() {
    return [...this.logs.keys()].filter(key=>this.window(key).entries.some(e=>!e.bot));
  }

  async append(key: string, entry: { speaker: string; text: string; bot?: true }): Promise<void> {
    let log = this.logs.get(key);
    if (!log) { log = { nextSeq: 1, dropped: false, entries: [] }; this.logs.set(key, log); }
    const item: ChatLogEntry = {
      seq: log.nextSeq++, at: this.now(),
      speaker: entry.speaker.slice(0, MAX_SPEAKER), text: entry.text.slice(0, MAX_TEXT),
      ...(entry.bot ? { bot: true as const } : {}),
    };
    log.entries.push(item);
    this.prune(log);
    await this.save();
  }

  window(key: string, limit = DEFAULT_WINDOW): { entries: ChatLogEntry[]; remaining: number; dropped: boolean } {
    const log = this.logs.get(key);
    if (!log) return { entries: [], remaining: 0, dropped: false };
    this.prune(log);
    const entries = log.entries.slice(0, limit).map((e) => ({ ...e }));
    return { entries, remaining: log.entries.length - entries.length, dropped: log.dropped };
  }

  async trimThrough(key: string, seq: number): Promise<void> {
    const log = this.logs.get(key);
    if (!log) return;
    log.entries = log.entries.filter((e) => e.seq > seq);
    log.dropped = false;
    await this.save();
  }

  async forget(key: string): Promise<void> {
    if (!this.logs.delete(key)) return;
    await this.save();
  }

  /** Drops entries beyond the count or age caps, oldest first, and remembers that something was lost. */
  private prune(log: KeyLog) {
    const cutoff = this.now() - MAX_AGE_MS;
    const before = log.entries.length;
    log.entries = log.entries.filter((e) => e.at >= cutoff);
    if (log.entries.length > MAX_ENTRIES) log.entries = log.entries.slice(log.entries.length - MAX_ENTRIES);
    if (log.entries.length < before) log.dropped = true;
  }

  private save() {
    return this.writeJson(this.path, () => Object.fromEntries(this.logs));
  }
}
