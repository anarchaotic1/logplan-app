/** A published build. CI tags each one `v<version>-<build number>`; the build number is the APK's version code, which only grows. */
export interface Release { version: string; build: number }
export function parseRelease(r: unknown): Release | null {
  const tag = (r as { tag_name?: unknown } | null)?.tag_name;
  const m = typeof tag === 'string' ? /^v(\d+\.\d+\.\d+)-(\d{6,9})$/.exec(tag) : null;
  return m ? { version: m[1], build: +m[2] } : null;
}
