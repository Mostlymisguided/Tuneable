/**
 * Effective support per qualified play.
 * A tip is not a per-play charge. This divides active tips by counted plays
 * so a listener can see what that support works out to.
 * Benchmarks are typical published artist payouts per stream, not live feeds.
 */

const { ARTIST_SHARE_PERCENTAGE, ARTIST_SHARE_PERCENT } = require('./revenueSplit');
const { FALLBACK_GBP_PER_UNIT } = require('../services/fxRateService');

/** Conservative GBP value of 1 USD from the FX fallback table. */
const GBP_PER_USD = FALLBACK_GBP_PER_UNIT.USD;

/**
 * Midpoints already used in Tuneable's own description of streaming payouts
 * (Spotify about $0.003–$0.005). Apple Music and YouTube are the usual
 * published ballparks beside that range.
 */
const STREAM_PAYOUTS_USD = [
  { id: 'apple', label: 'Apple Music', usdPerStream: 0.01 },
  { id: 'spotify', label: 'Spotify', usdPerStream: 0.004 },
  { id: 'youtube', label: 'YouTube', usdPerStream: 0.002 },
];

function toNonNegative(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return n;
}

function roundPence(value) {
  return Math.round(value * 10000) / 10000;
}

function buildSupportSlice(activeTipPence, qualifiedPlays) {
  const tips = toNonNegative(activeTipPence);
  const plays = Math.floor(toNonNegative(qualifiedPlays));
  if (plays <= 0) {
    return {
      activeTipPence: tips,
      qualifiedPlays: 0,
      pencePerPlay: null,
      artistPencePerPlay: null,
    };
  }
  const pencePerPlay = tips / plays;
  return {
    activeTipPence: tips,
    qualifiedPlays: plays,
    pencePerPlay: roundPence(pencePerPlay),
    artistPencePerPlay: roundPence(pencePerPlay * ARTIST_SHARE_PERCENTAGE),
  };
}

function buildBenchmarks() {
  return STREAM_PAYOUTS_USD.map((row) => ({
    id: row.id,
    label: row.label,
    usdPerStream: row.usdPerStream,
    pencePerPlay: roundPence(row.usdPerStream * GBP_PER_USD * 100),
  }));
}

module.exports = {
  ARTIST_SHARE_PERCENT,
  GBP_PER_USD,
  buildSupportSlice,
  buildBenchmarks,
};
