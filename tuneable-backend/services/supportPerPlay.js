/**
 * Listener support per qualified play, plus the platform average.
 * Platform totals are cached. User totals are read on each request.
 */

const Bid = require('../models/Bid');
const ListeningHistory = require('../models/ListeningHistory');
const {
  ARTIST_SHARE_PERCENT,
  GBP_PER_USD,
  buildSupportSlice,
  buildBenchmarks,
} = require('../utils/supportPerPlay');

const CACHE_MS = 5 * 60 * 1000;

let platformCache = null;
let platformCachedAt = 0;
let platformInflight = null;

async function sumActiveTipPence(userId) {
  const match = { status: 'active', amount: { $gt: 0 } };
  if (userId) match.userId = userId;
  const rows = await Bid.aggregate([
    { $match: match },
    { $group: { _id: null, total: { $sum: '$amount' } } },
  ]);
  const total = rows[0]?.total;
  return typeof total === 'number' && Number.isFinite(total) ? total : 0;
}

async function countQualifiedPlays(userId) {
  const query = { countedAsPlay: true };
  if (userId) query.userId = userId;
  return ListeningHistory.countDocuments(query);
}

async function getUserSupportPerPlay(userId) {
  const [activeTipPence, qualifiedPlays] = await Promise.all([
    sumActiveTipPence(userId),
    countQualifiedPlays(userId),
  ]);
  return buildSupportSlice(activeTipPence, qualifiedPlays);
}

async function getPlatformSupportPerPlay() {
  const now = Date.now();
  if (platformCache && now - platformCachedAt < CACHE_MS) return platformCache;
  if (!platformInflight) {
    platformInflight = Promise.all([
      sumActiveTipPence(),
      countQualifiedPlays(),
    ])
      .then(([tips, plays]) => {
        const slice = buildSupportSlice(tips, plays);
        platformCache = slice;
        platformCachedAt = Date.now();
        return slice;
      })
      .catch((error) => {
        console.error('Error computing platform support per play:', error);
        return platformCache || buildSupportSlice(0, 0);
      })
      .finally(() => {
        platformInflight = null;
      });
  }
  return platformInflight;
}

async function getSupportPerPlayReport(userId) {
  const [user, platform] = await Promise.all([
    getUserSupportPerPlay(userId),
    getPlatformSupportPerPlay(),
  ]);
  return {
    artistSharePercent: ARTIST_SHARE_PERCENT,
    user,
    platform,
    benchmarks: buildBenchmarks(),
    fx: { gbpPerUsd: GBP_PER_USD, source: 'illustrative' },
  };
}

function resetSupportPerPlayCacheForTests() {
  platformCache = null;
  platformCachedAt = 0;
  platformInflight = null;
}

module.exports = {
  getSupportPerPlayReport,
  resetSupportPerPlayCacheForTests,
};
