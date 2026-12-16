/**
 * Platform solvency reads + play-access decisions.
 * Tips and qualified plays match support-per-play (active bids ÷ counted sessions).
 */

const Bid = require('../models/Bid');
const ListeningHistory = require('../models/ListeningHistory');
const {
  SOLVENCY_FREE_LISTENER_PLAYS,
  buildEntitySolvency,
  buildPlatformSolvency,
  decidePlayAccess,
  freePlaysForMedia,
  getSolvencyConfig,
  isPodcastMedia,
} = require('../utils/solvencyPolicy');

const CACHE_MS = 5 * 60 * 1000;

let platformCache = null;
let platformCachedAt = 0;
let platformInflight = null;

async function sumActiveTipPence({ userId, mediaId } = {}) {
  const match = { status: 'active', amount: { $gt: 0 } };
  if (userId) match.userId = userId;
  if (mediaId) match.mediaId = mediaId;
  const rows = await Bid.aggregate([
    { $match: match },
    { $group: { _id: null, total: { $sum: '$amount' } } },
  ]);
  const total = rows[0]?.total;
  return typeof total === 'number' && Number.isFinite(total) ? total : 0;
}

async function countQualifiedPlays({ userId, mediaId } = {}) {
  const query = { countedAsPlay: true };
  if (userId) query.userId = userId;
  if (mediaId) query.mediaId = mediaId;
  return ListeningHistory.countDocuments(query);
}

async function getPlatformSolvencySlice() {
  const now = Date.now();
  if (platformCache && now - platformCachedAt < CACHE_MS) return platformCache;
  if (!platformInflight) {
    platformInflight = Promise.all([
      sumActiveTipPence(),
      countQualifiedPlays(),
    ])
      .then(([tips, plays]) => {
        const slice = buildPlatformSolvency({ tipPence: tips, qualifiedPlays: plays });
        platformCache = slice;
        platformCachedAt = Date.now();
        return slice;
      })
      .catch((error) => {
        console.error('Error computing platform solvency:', error);
        return platformCache || buildPlatformSolvency({ tipPence: 0, qualifiedPlays: 0 });
      })
      .finally(() => {
        platformInflight = null;
      });
  }
  return platformInflight;
}

async function getUserSolvencySlice(userId) {
  const [tipPence, qualifiedPlays] = await Promise.all([
    sumActiveTipPence({ userId }),
    countQualifiedPlays({ userId }),
  ]);
  return buildEntitySolvency({
    tipPence,
    qualifiedPlays,
    freePlays: SOLVENCY_FREE_LISTENER_PLAYS,
  });
}

async function getMediaSolvencySlice(media) {
  if (!media?._id) {
    return buildEntitySolvency({ tipPence: 0, qualifiedPlays: 0, freePlays: 0 });
  }
  const [tipPence, qualifiedPlays] = await Promise.all([
    sumActiveTipPence({ mediaId: media._id }),
    countQualifiedPlays({ mediaId: media._id }),
  ]);
  return buildEntitySolvency({
    tipPence,
    qualifiedPlays,
    freePlays: freePlaysForMedia(media),
  });
}

async function evaluatePlayAccess(userId, media) {
  const config = getSolvencyConfig();
  const [platform, user, mediaSlice] = await Promise.all([
    getPlatformSolvencySlice(),
    getUserSolvencySlice(userId),
    getMediaSolvencySlice(media),
  ]);
  const decision = decidePlayAccess({
    platform,
    user,
    media: mediaSlice,
    enforcement: config.enforcement,
    gate: config.gate,
  });

  return {
    config,
    platform,
    user,
    media: {
      ...mediaSlice,
      mediaId: media?._id || null,
      isPodcast: isPodcastMedia(media),
      freePlaysGrant: freePlaysForMedia(media),
    },
    decision,
  };
}

async function getSolvencyReport(userId, media = null) {
  if (media) return evaluatePlayAccess(userId, media);

  const config = getSolvencyConfig();
  const [platform, user] = await Promise.all([
    getPlatformSolvencySlice(),
    getUserSolvencySlice(userId),
  ]);

  return {
    config,
    platform,
    user,
    media: null,
    decision: null,
  };
}

function resetSolvencyCacheForTests() {
  platformCache = null;
  platformCachedAt = 0;
  platformInflight = null;
}

module.exports = {
  sumActiveTipPence,
  countQualifiedPlays,
  getPlatformSolvencySlice,
  getUserSolvencySlice,
  getMediaSolvencySlice,
  evaluatePlayAccess,
  getSolvencyReport,
  resetSolvencyCacheForTests,
};
