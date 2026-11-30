const mongoose = require('mongoose');
const TuneBytesTransaction = require('../models/TuneBytesTransaction');

function mediaIdKey(id) {
  if (id == null || id === '') return null;
  if (typeof id === 'object') {
    // Mongoose ObjectId's `_id` getter returns the id itself. Recursing on it
    // overflows the stack while building the Global Party chart.
    if (id._id && id._id !== id) return mediaIdKey(id._id);
    if (typeof id.toString === 'function') {
      const key = id.toString();
      if (key && key !== '[object Object]') return key;
    }
    return null;
  }
  return String(id);
}

function objectIdsFrom(ids) {
  const objectIds = [];
  const seen = new Set();
  for (const raw of ids || []) {
    const key = mediaIdKey(raw);
    if (!key || seen.has(key) || !mongoose.Types.ObjectId.isValid(key)) continue;
    seen.add(key);
    objectIds.push(new mongoose.Types.ObjectId(key));
  }
  return objectIds;
}

/**
 * Confirmed TuneBytes awarded on each media id.
 * This is the media total (every tipper), not one user's balance.
 * startDate limits the sum to awards in that window.
 * bidIds limits the sum to TuneBytes from those tips (local charts).
 */
async function sumConfirmedTuneBytesByMediaId(mediaIds, { startDate = null, bidIds = null } = {}) {
  const objectIds = objectIdsFrom(mediaIds);
  const totals = new Map();
  if (!objectIds.length) return totals;
  if (Array.isArray(bidIds) && bidIds.length === 0) return totals;

  const match = { mediaId: { $in: objectIds }, status: 'confirmed' };
  if (startDate) match.createdAt = { $gte: startDate };
  if (Array.isArray(bidIds)) match.bidId = { $in: bidIds };

  const rows = await TuneBytesTransaction.aggregate([
    { $match: match },
    {
      $group: {
        _id: '$mediaId',
        totalTuneBytes: { $sum: '$tuneBytesEarned' },
      },
    },
  ]);

  for (const row of rows) {
    if (row._id) totals.set(row._id.toString(), row.totalTuneBytes || 0);
  }
  return totals;
}

/**
 * Order a known id list by a TuneBytes map. Newer ids win ties.
 * Zero totals stay in the list when keepZero is set, so origin charts
 * still include tracks that have not earned TuneBytes yet.
 */
function rankIdListByTuneBytes(ids, totals, { skip = 0, limit = null, keepZero = true } = {}) {
  const ranked = [];
  const seen = new Set();
  for (const raw of ids || []) {
    const key = mediaIdKey(raw);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    ranked.push({ mediaId: key, tuneBytes: totals?.get(key) || 0 });
  }
  ranked.sort((a, b) => b.tuneBytes - a.tuneBytes || b.mediaId.localeCompare(a.mediaId));
  const filtered = keepZero ? ranked : ranked.filter((row) => row.tuneBytes > 0);
  const start = Math.max(0, skip);
  const end = typeof limit === 'number' ? start + Math.max(limit, 0) : undefined;
  return filtered.slice(start, end);
}

/**
 * Top media by confirmed TuneBytes. mediaMatch is applied to the Media
 * collection (charts do not store tuneBytesEarned on Media).
 */
async function rankMediaByConfirmedTuneBytes({
  mediaMatch = null,
  mediaIds = null,
  startDate = null,
  bidIds = null,
  skip = 0,
  limit = 250,
} = {}) {
  if (Array.isArray(bidIds) && bidIds.length === 0) return [];
  if (Array.isArray(mediaIds) && mediaIds.length === 0) return [];

  const match = { status: 'confirmed' };
  if (startDate) match.createdAt = { $gte: startDate };
  if (Array.isArray(bidIds)) match.bidId = { $in: bidIds };
  if (Array.isArray(mediaIds)) match.mediaId = { $in: objectIdsFrom(mediaIds) };

  const pipeline = [
    { $match: match },
    {
      $group: {
        _id: '$mediaId',
        tuneBytes: { $sum: '$tuneBytesEarned' },
        latest: { $max: '$createdAt' },
      },
    },
  ];

  if (mediaMatch && Object.keys(mediaMatch).length > 0) {
    pipeline.push(
      {
        $lookup: {
          from: 'media',
          localField: '_id',
          foreignField: '_id',
          as: 'media',
          pipeline: [
            { $match: mediaMatch },
            { $project: { _id: 1 } },
          ],
        },
      },
      { $match: { 'media.0': { $exists: true } } }
    );
  }

  pipeline.push(
    { $sort: { tuneBytes: -1, latest: -1, _id: 1 } },
    { $skip: Math.max(0, skip) },
    { $limit: Math.max(0, limit) },
    { $project: { tuneBytes: 1 } }
  );

  const rows = await TuneBytesTransaction.aggregate(pipeline).allowDiskUse(true);
  return rows.map((row) => ({
    mediaId: row._id,
    tuneBytes: row.tuneBytes || 0,
  }));
}

function tuneBytesFor(totals, mediaId) {
  const key = mediaIdKey(mediaId);
  if (!key || !totals) return 0;
  return totals.get(key) || 0;
}

function nonNegativeTuneBytes(value) {
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 ? amount : 0;
}

/**
 * Library cards always carry the TuneBytes a track generated.
 * The viewer's own earned amount is included only when they are looking
 * at their own library.
 */
function libraryTuneByteFields(mediaTotal, userEarned, { includeUserEarned = false } = {}) {
  const fields = { tuneBytesEarned: nonNegativeTuneBytes(mediaTotal) };
  if (!includeUserEarned) return fields;
  fields.userTuneBytesEarned = nonNegativeTuneBytes(userEarned);
  return fields;
}

function isVerifiedCreator(user) {
  return user?.creatorProfile?.verificationStatus === 'verified';
}

/**
 * Profile TuneBytes for a verified creator are the TuneBytes they earned
 * plus the TuneBytes generated by media they own. Everyone else shows only
 * what they earned. The stored user.tuneBytes balance is unchanged.
 */
function displayedProfileTuneBytes(user, ownedMediaTuneBytes) {
  const earned = Math.max(0, Number(user?.tuneBytes) || 0);
  if (!isVerifiedCreator(user)) return earned;
  return earned + Math.max(0, Number(ownedMediaTuneBytes) || 0);
}

/**
 * Confirmed TuneBytes generated by live media this user owns (percentage > 0).
 * A 0% mediaOwners row is a library-import placeholder, not ownership.
 */
async function sumTuneBytesGeneratedByOwnedMedia(userId) {
  const key = mediaIdKey(userId);
  if (!key || !mongoose.Types.ObjectId.isValid(key)) return 0;

  const Media = require('../models/Media');
  const ownerId = new mongoose.Types.ObjectId(key);
  const owned = await Media.find({
    status: { $nin: ['deleted', 'vetoed'] },
    mediaOwners: {
      $elemMatch: {
        userId: ownerId,
        percentage: { $gt: 0 },
      },
    },
  })
    .select('_id')
    .lean();

  if (!owned.length) return 0;
  const totals = await sumConfirmedTuneBytesByMediaId(owned.map((row) => row._id));
  let generated = 0;
  for (const value of totals.values()) {
    generated += Number(value) || 0;
  }
  return generated;
}

module.exports = {
  mediaIdKey,
  sumConfirmedTuneBytesByMediaId,
  rankIdListByTuneBytes,
  rankMediaByConfirmedTuneBytes,
  tuneBytesFor,
  libraryTuneByteFields,
  isVerifiedCreator,
  displayedProfileTuneBytes,
  sumTuneBytesGeneratedByOwnedMedia,
};
