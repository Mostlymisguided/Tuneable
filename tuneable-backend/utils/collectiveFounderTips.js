/**
 * Tips that count toward a collective's ranking.
 *
 * Founders contribute active tips from the collective's founded date. A place
 * with no founded date was founded before it appeared on Tuneable, so every
 * founder tip counts, including tips placed before the record was created and
 * before that person was made a founder.
 * Admins and members contribute active tips from the day they joined.
 * Tips after someone leaves do not count.
 * The Tuneable account is left out of every collective.
 */

const ORIGINAL_FOUNDER_SLACK_MS = 2 * 60 * 1000;
const TUNEABLE_USERNAME = 'Tuneable';
const COUNTING_ROLES = new Set(['founder', 'admin', 'member']);

function validDate(value) {
  if (value == null || value === '') return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Founded date used as the start of a founder's tip window.
 * Missing or invalid means the place predates Tuneable, so there is no start.
 */
function collectiveFoundedAt(collective) {
  return validDate(collective && collective.foundedAt);
}

/**
 * Accept a founded date from a create or edit payload.
 * Blank clears it. A date-only value is stored as UTC midnight.
 */
function parseFoundedAt(value) {
  if (value == null || value === '') return { ok: true, date: null };
  const date = validDate(value);
  if (!date) return { ok: false, error: 'Founded date is not a valid date' };
  if (date.getTime() > Date.now() + (36 * 60 * 60 * 1000)) {
    return { ok: false, error: 'Founded date cannot be in the future' };
  }
  return { ok: true, date };
}

async function excludedCollectiveTipUserIds() {
  const User = require('../models/User');
  const user = await User.findOne({ username: TUNEABLE_USERNAME }).select('_id').lean();
  return user && user._id ? [String(user._id)] : [];
}

function memberUserId(member) {
  const id = member && member.userId;
  if (!id) return null;
  if (typeof id === 'object' && id._id) return String(id._id);
  if (typeof id === 'object' && typeof id.toString === 'function') {
    const asString = id.toString();
    if (asString && asString !== '[object Object]') return asString;
  }
  return String(id);
}

function tipUserId(tip) {
  return memberUserId({ userId: tip.userId });
}

function isOriginalFounderMarker(marker, createdAt) {
  if (!createdAt || !marker) return true;
  return new Date(marker).getTime() <= new Date(createdAt).getTime() + ORIGINAL_FOUNDER_SLACK_MS;
}

/**
 * @returns {{ userId: string, since: Date|null, until: Date|null }[]}
 * since null means every tip up to until. until null means the window is still open.
 */
function freezeFounderTipScope(collective, member) {
  if (!member || member.role !== 'founder' || member.founderTipScope) return false;
  const marker = member.founderSince || member.joinedAt || null;
  const original = isOriginalFounderMarker(marker, collective && collective.createdAt);
  member.founderTipScope = original ? 'all' : 'since';
  if (!member.founderSince && marker) member.founderSince = new Date(marker);
  return true;
}

/**
 * @param {object} collective
 * @param {{ excludeUserIds?: string[] }} [options]
 * @returns {{ userId: string, since: Date|null, until: Date|null }[]}
 * since null means every tip up to until. until null means the window is still open.
 */
function founderTipWindows(collective, { excludeUserIds = [] } = {}) {
  const merged = new Map();
  const excluded = new Set((excludeUserIds || []).map((id) => String(id)));
  const foundedAt = collectiveFoundedAt(collective);

  for (const member of (collective && collective.members) || []) {
    if (!member || !COUNTING_ROLES.has(member.role)) continue;
    const userId = memberUserId(member);
    if (!userId || excluded.has(userId)) continue;

    const until = validDate(member.leftAt);
    let since = null;
    if (member.role === 'founder') {
      since = foundedAt;
    } else {
      since = validDate(member.joinedAt) || foundedAt;
    }

    const previous = merged.get(userId);
    if (!previous) {
      merged.set(userId, { userId, since, until });
      continue;
    }

    const openSince = previous.since == null || since == null
      ? null
      : (previous.since < since ? previous.since : since);
    const openUntil = previous.until == null || until == null
      ? null
      : (previous.until > until ? previous.until : until);
    merged.set(userId, { userId, since: openSince, until: openUntil });
  }

  return [...merged.values()];
}

function tipFallsInWindow(tip, window) {
  if (!window || tipUserId(tip) !== window.userId) return false;
  if (tip.status && tip.status !== 'active') return false;
  const at = new Date(tip.createdAt).getTime();
  if (Number.isNaN(at)) return false;
  if (window.since && at < window.since.getTime()) return false;
  if (window.until && at >= window.until.getTime()) return false;
  return true;
}

function founderTipTotal(windows, tips) {
  const byUser = new Map(windows.map((window) => [window.userId, window]));
  let total = 0;
  for (const tip of tips || []) {
    const window = byUser.get(tipUserId(tip));
    if (!tipFallsInWindow(tip, window)) continue;
    total += Number(tip.amount) || 0;
  }
  return total;
}

function refId(value) {
  if (value == null || value === '') return '';
  if (typeof value === 'object' && value._id && value._id !== value) return refId(value._id);
  const asString = typeof value.toString === 'function' ? value.toString() : String(value);
  return asString && asString !== '[object Object]' ? asString : '';
}

function founderTuneByteAwards(windows, tips) {
  const byUser = new Map((windows || []).map((window) => [window.userId, window]));
  const awards = [];
  for (const tip of tips || []) {
    if (!tipFallsInWindow(tip, byUser.get(tipUserId(tip)))) continue;
    awards.push({
      bidId: tip && tip._id ? refId(tip._id) : '',
      mediaId: refId(tip && tip.mediaId),
      earned: Number(tip.tuneBytesEarned) || 0,
    });
  }
  return awards;
}

/**
 * Same bid rules as the places-page collective TuneBytes total.
 * Founder awards are applied first, then credited-media rows whose bid was not already counted.
 * mediaRows must already be limited to media this collective is credited on.
 */
function attributeCollectiveTuneBytes(founderAwards, mediaRows) {
  const seenBids = new Set();
  const byMedia = new Map();
  let total = 0;

  const add = (bidId, mediaId, earned) => {
    const id = bidId ? String(bidId) : '';
    if (!id || seenBids.has(id)) return;
    seenBids.add(id);
    const amount = Number(earned) || 0;
    total += amount;
    const mediaKey = mediaId ? String(mediaId) : '';
    if (!mediaKey) return;
    byMedia.set(mediaKey, (byMedia.get(mediaKey) || 0) + amount);
  };

  for (const award of founderAwards || []) {
    add(award.bidId, award.mediaId, award.earned);
  }
  for (const row of mediaRows || []) {
    add(row.bidId, row.mediaId, row.tuneBytesEarned);
  }

  return { total, byMedia };
}

function sumFounderTipsForCollectives(collectives, tips) {
  const totals = new Map();
  for (const collective of collectives || []) {
    totals.set(String(collective._id), founderTipTotal(founderTipWindows(collective), tips));
  }
  return totals;
}

function collectiveRankingAggregate(mediaAggregatePence, founderTipAggregatePence) {
  return (Number(mediaAggregatePence) || 0) + (Number(founderTipAggregatePence) || 0);
}

module.exports = {
  ORIGINAL_FOUNDER_SLACK_MS,
  TUNEABLE_USERNAME,
  collectiveFoundedAt,
  parseFoundedAt,
  excludedCollectiveTipUserIds,
  freezeFounderTipScope,
  founderTipWindows,
  founderTipTotal,
  founderTuneByteAwards,
  attributeCollectiveTuneBytes,
  sumFounderTipsForCollectives,
  collectiveRankingAggregate,
};
