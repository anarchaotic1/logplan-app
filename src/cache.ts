/** The last result of each named query, so a screen that is opened again has its content on the first frame. Pure, no React. */
export class LastResults {
  private m = new Map<string, unknown>();
  constructor(private max = 60) {}
  has(k: string) { return this.m.has(k); }
  get<T>(k: string): T | undefined {
    const v = this.m.get(k);
    if (v !== undefined) { this.m.delete(k); this.m.set(k, v); } // most recently used last
    return v as T | undefined;
  }
  set(k: string, v: unknown) {
    this.m.delete(k); this.m.set(k, v);
    if (this.m.size > this.max) this.m.delete(this.m.keys().next().value!);
  }
  get size() { return this.m.size; }
}

const plain = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && Object.getPrototypeOf(x) === Object.prototype;
/** `next`, but with every part that did not change taken from `prev`, so unchanged rows keep their identity and are not drawn again.
 *  Records with an id are compared by their change stamp; anything else by value. */
export function reuse<T>(prev: unknown, next: T): T {
  if (Object.is(prev, next)) return next;
  if (Array.isArray(prev) && Array.isArray(next)) {
    const byId = new Map<unknown, unknown>();
    for (const p of prev) if (plain(p) && p.id !== undefined) byId.set(p.id, p);
    let same = prev.length === next.length;
    const out = next.map((n, i) => { const r = reuse(plain(n) && n.id !== undefined ? byId.get(n.id) : prev[i], n); if (r !== prev[i]) same = false; return r; });
    return (same ? prev : out) as T;
  }
  if (plain(prev) && plain(next)) {
    if (prev.id !== undefined && prev.id === next.id && prev.updatedAt && prev.updatedAt === next.updatedAt && prev.deleted === next.deleted) return prev as T;
    const ks = Object.keys(next);
    let same = ks.length === Object.keys(prev).length;
    const out: Record<string, unknown> = {};
    for (const k of ks) { out[k] = reuse(prev[k], next[k]); if (!(k in prev) || !Object.is(out[k], prev[k])) same = false; }
    return (same ? prev : out) as T;
  }
  return next;
}

/** Whether something in `next` went from open to done. Loading a day, adding, importing or deleting items never counts. */
export function justCompleted(prev: { id: string; done: boolean }[], next: { id: string; done: boolean }[]): boolean {
  const open = new Set(prev.filter((b) => !b.done).map((b) => b.id));
  return next.some((b) => b.done && open.has(b.id));
}
