import { test, expect } from './fixtures.js';

async function extract(page, text) {
  await page.getByRole('textbox').fill(text);
  await page.getByRole('button', { name: 'Extract Songs' }).click();
}

test('imports a list into a new playlist', async ({ app, spotify }) => {
  await extract(app, 'Bohemian Rhapsody - Queen\nHotel California - Eagles');
  await app.getByRole('button', { name: 'Search Spotify' }).click();
  await app.getByRole('button', { name: 'Review & confirm' }).click();
  await app.getByRole('button', { name: 'Import 2 tracks' }).click();
  await expect(app.getByLabel('Playlist Name')).toHaveValue('Velvet Static');
  await app.getByRole('button', { name: 'Finalize import' }).click();

  await expect(app.getByRole('heading', { name: '2 tracks added' })).toBeVisible();
  expect(spotify.created[0]).toMatchObject({ name: 'Velvet Static', public: false });
  expect(spotify.added).toEqual([{ playlistId: 'new1', uris: ['spotify:track:queen1', 'spotify:track:eagles1'] }]);
});
