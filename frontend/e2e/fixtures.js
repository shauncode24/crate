import { test as base, expect } from '@playwright/test';

const API = 'https://api.spotify.com/v1';

/** In-memory stand-in for the Spotify endpoints the browser calls directly. */
export class FakeSpotify {
  created = [];
  added = [];               // [{ playlistId, uris }]
  failWrites = 0;           // fail this many playlist writes with a 500
  existing = [{ id: 'adele1', name: 'Hello', artists: [{ name: 'Adele' }] }];

  async install(page) {
    await page.route('https://i.scdn.co/**', (r) => r.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8" fill="#5b6b8c"/><circle cx="4" cy="4" r="2" fill="#dfe6f5"/></svg>',
    }));
    await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ contentType: 'text/css', body: '' }));
    await page.route('https://open.spotify.com/**', (r) => r.fulfill({ contentType: 'text/html', body: 'player' }));
    await page.route(`${API}/**`, (route) => this.handle(route));
  }

  handle(route) {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace('/v1', '');
    const json = (body, status = 200) => route.fulfill({ status, json: body });

    if (path === '/me') return json({ id: 'me', display_name: 'Test User' });
    if (path === '/me/playlists' && req.method() === 'GET') {
      return json({ next: null, items: [
        { id: 'existing1', name: 'Road Trip', owner: { id: 'me' }, items: { total: this.existing.length } },
        { id: 'foreign', name: 'Not Mine', owner: { id: 'other' }, items: { total: 9 } },
      ] });
    }
    if (path === '/me/playlists') {
      this.created.push(req.postDataJSON());
      return json({ id: 'new1' }, 201);
    }
    const items = path.match(/^\/playlists\/(\w+)\/items$/);
    if (items && req.method() === 'GET') {
      return json({ next: null, items: this.existing.map((item) => ({ item })) });
    }
    if (items) {
      if (this.failWrites > 0) { this.failWrites -= 1; return json({ error: { message: 'Spotify is down' } }, 500); }
      this.added.push({ playlistId: items[1], uris: req.postDataJSON().uris });
      return json({ snapshot_id: 's' }, 201);
    }
    return json({ error: { message: `unmocked ${req.method()} ${path}` } }, 404);
  }
}

export const test = base.extend({
  spotify: async ({ page }, use) => {
    const spotify = new FakeSpotify();
    await spotify.install(page);
    await use(spotify);
  },
  /** A page that is already logged in. */
  app: async ({ page, spotify: _spotify }, use) => {
    await page.addInitScript(() => {
      if (!localStorage.getItem('crate_spotify_tokens')) {
        localStorage.setItem('crate_spotify_tokens', JSON.stringify({
          access_token: 'tok', refresh_token: 'ref', expires_at: Date.now() + 3_600_000,
        }));
      }
    });
    await page.goto('/');
    await use(page);
  },
});

export { expect };
