/**
 * Personal chart slice for the signed-in viewer.
 *
 * Fresh: no qualified play and no active tip.
 * Tipped: an active tip, whether or not it was also played.
 * Dismissed: a qualified play (countedAsPlay) and no active tip.
 * Any other value, including a missing param, is the public chart.
 */
const ListeningHistory = require('../models/ListeningHistory');
const Bid = require('../models/Bid');
const { mediaIdOf, toObjectId, stampViewerTipped } = require('./viewerTipped');

const LISTEN_STATES = ['all', 'fresh', 'tipped', 'dismissed'];

function normalizeListenState(value) {
  const raw = String(value || '').trim().toLowerCase();
  return LISTEN_STATES.includes(raw) ? raw : 'all';
}

function classifyListenState({ tipped = false, heard = false } = {}) {
  if (tipped) return 'tipped';
  if (heard) return 'dismissed';
  return 'fresh';
}

function matchesListenState(state, flags) {
  const normalized = normalizeListenState(state);
  if (normalized === 'all') return true;
  return classifyListenState(flags) === normalized;
}

function allowsViewerRecentTips(state) {
  const normalized = normalizeListenState(state);
  return normalized === 'all' || normalized === 'tipped';
}

function toObjectIds(ids) {
  const objectIds = [];
  const seen = new Set();
  for (const id of ids || []) {
    const objectId = toObjectId(id);
    if (!objectId) continue;
    const hex = objectId.toString();
    if (seen.has(hex)) continue;
    seen.add(hex);
    objectIds.push(objectId);
  }
  return objectIds;
}

/**
 * Active tips and qualified plays for one viewer.
 * Null when there is no signed-in user.
 */
async function loadViewerListenIndex(userId) {
  const userObjectId = toObjectId(userId);
  if (!userObjectId) return null;

  const [tipped, heard] = await Promise.all([
    Bid.distinct('mediaId', { userId: userObjectId, status: 'active' }),
    ListeningHistory.distinct('mediaId', {
      userId: userObjectId,
      countedAsPlay: true,
    }),
  ]);

  return {
    tippedIds: new Set(tipped.filter(Boolean).map((id) => String(id))),
    heardIds: new Set(heard.filter(Boolean).map((id) => String(id))),
  };
}

/**
 * Mongo _id constraint for a chart query, applied before the ranking limit.
 * Null leaves the query unchanged (public chart, or Fresh with nothing to exclude).
 * A personal slice with no signed-in viewer matches nothing.
 */
function listenMongoClause(state, index) {
  const normalized = normalizeListenState(state);
  if (normalized === 'all') return null;
  if (!index) return { _id: { $in: [] } };

  if (normalized === 'tipped') {
    return { _id: { $in: toObjectIds(index.tippedIds) } };
  }

  if (normalized === 'dismissed') {
    const dismissed = [...index.heardIds].filter((id) => !index.tippedIds.has(id));
    return { _id: { $in: toObjectIds(dismissed) } };
  }

  const exclude = new Set([...index.tippedIds, ...index.heardIds]);
  if (exclude.size === 0) return null;
  return { _id: { $nin: toObjectIds(exclude) } };
}

function andListenFilter(filter, state, index) {
  const clause = listenMongoClause(state, index);
  if (!clause) return filter || {};
  if (!filter || Object.keys(filter).length === 0) return clause;
  return { $and: [filter, clause] };
}

function restrictIdList(ids, state, index) {
  const normalized = normalizeListenState(state);
  if (normalized === 'all') return ids || [];
  if (!index) return [];
  return (ids || []).filter((id) => matchesListenState(normalized, {
    tipped: index.tippedIds.has(String(id)),
    heard: index.heardIds.has(String(id)),
  }));
}

function filterItemsByListenState(items, state, index, getId = mediaIdOf) {
  if (!Array.isArray(items)) return [];
  if (normalizeListenState(state) === 'all') return items;
  if (!index) return [];
  return items.filter((item) => {
    const id = getId(item);
    if (!id) return false;
    return matchesListenState(state, {
      tipped: index.tippedIds.has(String(id)),
      heard: index.heardIds.has(String(id)),
    });
  });
}

function annotateViewerListen(items, index, getId = mediaIdOf) {
  if (!Array.isArray(items)) return items;
  const tipped = index?.tippedIds || new Set();
  const heard = index?.heardIds || new Set();
  return items.map((item) => {
    if (!item || typeof item !== 'object') return item;
    const id = getId(item);
    const key = id ? String(id) : '';
    return {
      ...item,
      viewerTipped: Boolean(key && tipped.has(key)),
      viewerHeard: Boolean(key && heard.has(key)),
    };
  });
}

async function stampViewerHeard(items, userId, getId = mediaIdOf) {
  if (!Array.isArray(items) || !items.length) return items;
  const userObjectId = toObjectId(userId);
  const ids = toObjectIds(items.map(getId));
  let heardIds = new Set();
  if (userObjectId && ids.length) {
    const heard = await ListeningHistory.distinct('mediaId', {
      userId: userObjectId,
      countedAsPlay: true,
      mediaId: { $in: ids },
    });
    heardIds = new Set(heard.filter(Boolean).map((id) => String(id)));
  }
  return items.map((item) => {
    if (!item || typeof item !== 'object') return item;
    const id = getId(item);
    return {
      ...item,
      viewerHeard: Boolean(id && heardIds.has(String(id))),
    };
  });
}

async function stampViewerListen(items, userId, getId = mediaIdOf) {
  const tipped = await stampViewerTipped(items, userId, getId);
  return stampViewerHeard(tipped, userId, getId);
}

module.exports = {
  LISTEN_STATES,
  normalizeListenState,
  classifyListenState,
  matchesListenState,
  allowsViewerRecentTips,
  loadViewerListenIndex,
  listenMongoClause,
  andListenFilter,
  restrictIdList,
  filterItemsByListenState,
  annotateViewerListen,
  stampViewerHeard,
  stampViewerListen,
};
