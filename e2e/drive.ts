import type { BrowserContext } from '@playwright/test';

/** A stand-in for Google's sign-in script and for Drive, shared by the browsers of a test. */
const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
export class FakeDrive {
  files = new Map<string, { name: string; body: string }>(); n = 0; windows = 0;
  async attach(context: BrowserContext) {
    await context.exposeFunction('__googleWindow', () => { this.windows++; });
    await context.route('https://accounts.google.com/gsi/client', (r) => r.fulfill({ contentType: 'text/javascript', body: `window.google = { accounts: { oauth2: { initTokenClient: (c) => ({ requestAccessToken: () => {
      if (!navigator.userActivation.isActive) return c.error_callback({ type: 'popup_failed_to_open' });
      window.__googleWindow(); setTimeout(() => c.callback({ access_token: 'tok', expires_in: 3599, scope: '${SCOPE}' }), 50);
    } }) } } };` }));
    await context.route('https://www.googleapis.com/**', async (r) => {
      const q = r.request(), url = new URL(q.url()), id = url.pathname.split('/files/')[1];
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
      const json = (o: unknown) => r.fulfill({ headers, contentType: 'application/json', body: JSON.stringify(o) });
      if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers });
      if (q.headers().authorization !== 'Bearer tok') return r.fulfill({ status: 401, headers });
      if (url.pathname.endsWith('/about')) return json({ user: { emailAddress: 'me@example.com' } });
      if (q.method() === 'POST') {
        const parts = q.postData()!.split(/--lp\d+(?:--)?(?:\r\n)?/).filter((p) => p.trim()).map((p) => p.slice(p.indexOf('\r\n\r\n') + 4).trimEnd());
        const made = `f${++this.n}`; this.files.set(made, { name: JSON.parse(parts[0]).name, body: parts[1] }); return json({ id: made });
      }
      if (q.method() === 'PATCH') { this.files.get(id)!.body = q.postData()!; return json({ id }); }
      if (q.method() === 'DELETE') { this.files.delete(id); return r.fulfill({ status: 204, headers }); }
      if (id) { const f = this.files.get(id); return f ? r.fulfill({ headers, contentType: 'application/json', body: f.body }) : r.fulfill({ status: 404, headers }); }
      return json({ files: [...this.files].map(([fid, f]) => ({ id: fid, name: f.name })) });
    });
  }
}
