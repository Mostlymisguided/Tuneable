/**
 * Support-per-play math. No database.
 * Run: npx jest tests/supportPerPlay.test.js
 */

const {
  GBP_PER_USD,
  buildSupportSlice,
  buildBenchmarks,
} = require('../utils/supportPerPlay');

describe('buildSupportSlice', () => {
  it('returns no rate when there are no qualified plays', () => {
    expect(buildSupportSlice(500, 0)).toEqual({
      activeTipPence: 500,
      qualifiedPlays: 0,
      pencePerPlay: null,
      artistPencePerPlay: null,
    });
  });

  it('divides active tips by qualified plays and keeps the artist share', () => {
    const slice = buildSupportSlice(420, 18);
    expect(slice.qualifiedPlays).toBe(18);
    expect(slice.pencePerPlay).toBeCloseTo(420 / 18, 4);
    expect(slice.artistPencePerPlay).toBeCloseTo((420 / 18) * 0.8, 4);
  });

  it('is zero per play when the listener has plays and no active tips', () => {
    expect(buildSupportSlice(0, 4)).toEqual({
      activeTipPence: 0,
      qualifiedPlays: 4,
      pencePerPlay: 0,
      artistPencePerPlay: 0,
    });
  });

  it('ignores negative or non-numeric inputs', () => {
    expect(buildSupportSlice(-20, Number.NaN).pencePerPlay).toBeNull();
    expect(buildSupportSlice('nope', 2).pencePerPlay).toBe(0);
  });
});

describe('buildBenchmarks', () => {
  it('converts published USD stream payouts at the fallback GBP rate', () => {
    const byId = Object.fromEntries(buildBenchmarks().map((row) => [row.id, row]));
    expect(byId.spotify.pencePerPlay).toBeCloseTo(0.004 * GBP_PER_USD * 100, 4);
    expect(byId.youtube.pencePerPlay).toBeCloseTo(0.002 * GBP_PER_USD * 100, 4);
    expect(byId.apple.pencePerPlay).toBeCloseTo(0.01 * GBP_PER_USD * 100, 4);
    expect(byId.apple.pencePerPlay).toBeGreaterThan(byId.spotify.pencePerPlay);
    expect(byId.spotify.pencePerPlay).toBeGreaterThan(byId.youtube.pencePerPlay);
  });
});
