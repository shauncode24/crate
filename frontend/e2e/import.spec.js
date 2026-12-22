import { test, expect } from './fixtures.js';

const input = (page) => page.getByLabel('Your list of songs');

async function extract(page, text) {
  await input(page).fill(text);
  await page.getByRole('button', { name: 'Extract Songs' }).click();
}

async function openReview(page, text) {
  await extract(page, text);
  await page.getByRole('button', { name: 'Search Spotify' }).click();
  await page.getByRole('button', { name: 'Review matches' }).click();
  // Shown once the duplicate check is done; key presses before that go nowhere.
  await expect(page.getByRole('button', { name: /^Import \d+ song/ })).toBeVisible();
}

test('imports a list into a new playlist and remembers it', async ({ app, spotify }) => {
  await openReview(app, 'Bohemian Rhapsody - Queen\nHotel California - Eagles');
  await app.getByRole('button', { name: 'Import 2 songs' }).click();
  await expect(app.getByLabel('Playlist Name')).toHaveValue('Velvet Static');
  await app.getByRole('button', { name: 'Create playlist' }).click();

  await expect(app.getByRole('heading', { name: '2 tracks added' })).toBeVisible();
  expect(spotify.created[0]).toMatchObject({ name: 'Velvet Static', public: false });
  expect(spotify.added).toEqual([{ playlistId: 'new1', uris: ['spotify:track:queen1', 'spotify:track:eagles1'] }]);

  await app.getByRole('button', { name: 'Import another list' }).click();
  await expect(input(app)).toHaveValue('');
  await expect(app.getByRole('link', { name: /Velvet Static/ })).toHaveAttribute('href', /playlist\/new1/);
});

test('a song listed twice is added once, unless asked for', async ({ app, spotify }) => {
  await openReview(app, 'Hello - Adele\nHello - Adele');
  await expect(app.getByRole('button', { name: 'Import 1 song' })).toBeVisible();
  await expect(app.getByText('Repeated in this list')).toBeVisible();
  await app.getByRole('button', { name: /Include anyway/ }).click();
  await app.getByRole('button', { name: 'Import 2 songs' }).click();
  await app.getByRole('button', { name: 'Create playlist' }).click();
  await expect(app.getByRole('heading', { name: '2 tracks added' })).toBeVisible();
  expect(spotify.added[0].uris).toEqual(['spotify:track:adele1', 'spotify:track:adele1']);
});

test('songs already in the target playlist are left out', async ({ app, spotify }) => {
  await extract(app, 'Hello - Adele\nKarma Police - Radiohead');
  await app.getByRole('button', { name: 'Search Spotify' }).click();
  const target = app.getByLabel('Target Playlist');
  await expect(target.getByRole('option', { name: /Not Mine/ })).toHaveCount(0);
  await target.selectOption({ label: 'Road Trip (1 tracks)' });
  await app.getByRole('button', { name: 'Review matches' }).click();
  await expect(app.getByText('Already in playlist')).toBeVisible();
  await app.getByRole('button', { name: 'Import 1 song' }).click();
  await app.getByRole('button', { name: 'Add 1 song' }).click();
  await expect(app.getByRole('heading', { name: '1 track added' })).toBeVisible();
  expect(spotify.created).toEqual([]);
  expect(spotify.added).toEqual([{ playlistId: 'existing1', uris: ['spotify:track:radiohead1'] }]);
});

test('uncertain and missing songs can be settled by hand', async ({ app, spotify }) => {
  await openReview(app, 'Yellow - Coldplay\nKrama Polcie - Nobody');
  await expect(app.getByRole('heading', { name: /You asked for\s*Yellow by Coldplay/ })).toBeVisible();
  await expect(app.getByRole('button', { name: /^Import/ })).toBeDisabled();
  await app.keyboard.press('Enter');
  await expect(app.getByRole('button', { name: 'Import 1 song' })).toBeEnabled();

  await app.getByRole('button', { name: 'Find it' }).click();
  await app.getByLabel('Search Spotify for Krama Polcie').fill('karma police');
  await app.keyboard.press('Enter');
  await app.getByRole('button', { name: /Karma Police.*Radiohead/ }).click();
  await app.getByRole('button', { name: 'Import 2 songs' }).click();
  await app.getByRole('button', { name: 'Create playlist' }).click();
  await expect(app.getByRole('heading', { name: '2 tracks added' })).toBeVisible();
  expect(spotify.added[0].uris).toEqual(['spotify:track:yellow1', 'spotify:track:radiohead1']);
});

test('a reload keeps the list, the results and the decisions', async ({ app }) => {
  await openReview(app, 'Yellow - Coldplay\nHello - Adele');
  await app.keyboard.press('s');
  await expect(app.getByText('This song will not be imported.')).toBeVisible();
  await app.waitForTimeout(600);   // the session is saved shortly after a change
  await app.reload();
  await expect(app.getByText('This song will not be imported.')).toBeVisible();
  await expect(app.getByRole('button', { name: 'Import 1 song' })).toBeEnabled();
});

test('the list can be corrected before searching', async ({ app }) => {
  await extract(app, 'Helo - Adelle\nKarma Police - Radiohead');
  await app.getByRole('button', { name: 'Edit Helo' }).click();
  await app.getByLabel('Title', { exact: true }).first().fill('Hello');
  await app.getByLabel('Artist', { exact: true }).first().fill('Adele');
  await app.getByRole('button', { name: 'Save' }).click();
  await app.getByRole('button', { name: 'Remove Karma Police' }).click();
  await app.getByRole('button', { name: 'Search Spotify' }).click();
  await app.getByRole('button', { name: 'Review matches' }).click();
  await expect(app.getByRole('button', { name: 'Import 1 song' })).toBeEnabled();
});

test('failed writes can be retried without repeating the rest', async ({ app, spotify }) => {
  spotify.failWrites = 1;
  await openReview(app, 'Hello - Adele');
  await app.getByRole('button', { name: 'Import 1 song' }).click();
  await app.getByRole('button', { name: 'Create playlist' }).click();
  await expect(app.getByText('Spotify is down')).toBeVisible();
  await app.getByRole('button', { name: 'Retry failed songs' }).click();
  await expect(app.getByRole('heading', { name: '1 track added' })).toBeVisible();
  expect(spotify.created).toHaveLength(1);
});

test('a failed search is reported and leaves the others usable', async ({ app }) => {
  await extract(app, 'Hello - Adele\nNetwork Failure - Nobody');
  await app.getByRole('button', { name: 'Search Spotify' }).click();
  await expect(app.getByRole('button', { name: 'Retry failed searches' })).toBeVisible();
  await expect(app.getByRole('button', { name: 'Review matches' })).toBeVisible();
});

test('a CSV export is read without AI', async ({ app }) => {
  await app.locator('input[type=file]').setInputFiles({
    name: 'summer-mix.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Track Name,Artist Name(s)\n"Hello","Adele"\n"Karma Police","Radiohead"\n'),
  });
  await expect(app.getByText('2 songs', { exact: true })).toBeVisible();
  await app.getByRole('button', { name: 'Search Spotify' }).click();
  await app.getByRole('button', { name: 'Review matches' }).click();
  await app.getByRole('button', { name: 'Import 2 songs' }).click();
  await expect(app.getByLabel('Playlist Name')).toHaveValue('summer mix');
});

test('tidy lists still work while Gemini is down', async ({ app }) => {
  await extract(app, 'Hello - Adele\nGemini Down - Nobody');
  await expect(app.getByText(/without AI/)).toBeVisible();
  await expect(app.getByText('2 songs', { exact: true })).toBeVisible();
});

test('an expired login asks to log in again and keeps the list', async ({ app }) => {
  await extract(app, 'Hello - Adele');
  await expect(app.getByRole('button', { name: 'Search Spotify' })).toBeVisible();
  await app.waitForTimeout(600);
  await app.route('https://accounts.spotify.com/api/token', (r) => r.fulfill({ status: 400, json: { error: 'invalid_grant' } }));
  await app.evaluate(() => {
    const tokens = JSON.parse(localStorage.getItem('crate_spotify_tokens'));
    localStorage.setItem('crate_spotify_tokens', JSON.stringify({ ...tokens, expires_at: 0 }));
  });
  await app.getByRole('button', { name: 'Search Spotify' }).click();
  await expect(app.getByRole('alert')).toContainText('your list is saved');
  await app.reload();   // the fixture logs in again
  await expect(app.getByRole('button', { name: 'Search Spotify' })).toBeVisible();
});
