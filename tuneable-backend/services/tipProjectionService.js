/**
 * Where a tip would place a tune on tip charts.
 *
 * Opened from the sparkles chip. One request, not a live wheel update.
 * All-time global, tag, and origin ranks are counts on Media.globalMediaAggregate.
 * A short period is one bid aggregation. Supported-by is the local tip sum.
 *
 * TuneBytes chart position is not quoted. A new tip's immediate TuneBytes are
 * its pence; growth arrives when other people tip later, and chart totals are
 * not stored on Media.
 */

const mongoose = require('mongoose');
const Media = require('../models/Media');
const Bid = require('../models/Bid');
const { getPeriodStartDate } = require('../utils/globalPartyChart');
const { getCanonicalTag, tagsMatch } = require('../utils/tagNormalizer');
const { collectTagVariants, PODCAST_FORMS, WRITTEN_FORMS } = require('./tagProfileService');
const {
  collectRankingTags,
  uniqueTagLabels,
  rankingKind,
  EPISODE_FORMS,
} = require('./mediaTagRankingsService');

const PERIODS = ['today', 'this-week', 'this-month', 'this-year', 'all-time'];
const PRESET_RANKS = [1, 3, 10];
const MAX_AIM_RANK = 100;
const MAX_TIP_PENCE = 100000;
const MAX_TAGS = 5;
const TUNEBYTES_NOTE = 'This tip adds these TuneBytes now. Later tips from other people add growth. Ranks below are by tips.';

function httpError(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function normalizePeriod(value) {
  return PERIODS.includes(value) ? value : 'today';
}

function parseTipPence(value) {
  const pence = Math.round(Number(value));
  if (!Number.isFinite(pence) || pence < 0) {
    throw httpError('Enter a tip amount');
  }
  if (pence > MAX_TIP_PENCE) {
    throw httpError('Maximum tip is £1000.00');
  }
  return pence;
}

function parseAimRank(value) {
  if (value == null || value === '') return null;
  const rank = Math.round(Number(value));
  if (!Number.isFinite(rank) || rank < 1 || rank > MAX_AIM_RANK) {
    throw httpError(`Choose a rank from 1 to ${MAX_AIM_RANK}`);
  }
  return rank;
}

function cleanPlaceId(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 200) return null;
  if (trimmed.includes('$') || trimmed.includes('\0')) return null;
  return trimmed;
}

function cleanTags(value) {
  if (!Array.isArray(value)) return [];
  const tags = [];
  for (const raw of value) {
    if (typeof raw !== 'string') continue;
    const tag = raw.trim();
    if (!tag || tag.length > 40) continue;
    tags.push(tag);
    if (tags.length >= 12) break;
  }
  return tags;
}

function aimRanksFor(extraRank) {
  const ranks = [...PRESET_RANKS];
  if (extraRank && !ranks.includes(extraRank)) ranks.push(extraRank);
  return ranks;
}

function minTipPence(media) {
  const pounds = media?.minimumBid;
  if (typeof pounds === 'number' && pounds > 0) {
    return Math.max(1, Math.round(pounds * 100));
  }
  return 1;
}

function kindQuery(kind) {
  const alive = { status: { $nin: ['vetoed', 'deleted'] } };
  if (kind === 'written') {
    return { ...alive, contentType: { $in: ['written'] }, contentForm: { $in: WRITTEN_FORMS } };
  }
  if (kind === 'episode') {
    return { ...alive, contentType: { $in: ['spoken'] }, contentForm: { $in: EPISODE_FORMS } };
  }
  if (kind === 'series') {
    return { ...alive, contentForm: { $in: ['podcastseries'] } };
  }
  return {
    ...alive,
    contentType: { $in: ['music'] },
    contentForm: { $nin: [...PODCAST_FORMS, ...WRITTEN_FORMS] },
  };
}

function tagVariants(tag) {
  const canonical = getCanonicalTag(tag) || String(tag).trim().toLowerCase();
  return collectTagVariants(tag, canonical);
}

function catalogOr(variants) {
  return [
    { tags: { $in: variants } },
    { genres: { $in: variants } },
    { category: { $in: variants } },
  ];
}

function projectionTags(media, tipTags) {
  return uniqueTagLabels([...(tipTags || []), ...collectRankingTags(media)]).slice(0, MAX_TAGS);
}

function originPlace(media) {
  const loc = media?.primaryLocation;
  if (!loc?.placeId) return null;
  const name = loc.label || loc.city || loc.display || loc.country || '';
  if (!String(name).trim()) return null;
  return { placeId: String(loc.placeId), name: String(name).trim() };
}

/**
 * Rank among other scores. Equal money stays behind.
 * entries with pence > 0 are on the chart, including this tune when it already has a total.
 */
function summarizePool(entries, selfId, currentPence, projectedPence, aimRanks) {
  const selfKey = String(selfId);
  const listed = [];
  const others = [];
  for (const entry of entries || []) {
    const pence = Math.round(Number(entry?.pence) || 0);
    if (pence <= 0) continue;
    const row = {
      id: String(entry.id),
      title: entry.title || 'Untitled',
      pence,
    };
    listed.push(row);
    if (row.id !== selfKey) others.push(row);
  }
  listed.sort(
    (a, b) => b.pence - a.pence || a.title.localeCompare(b.title) || a.id.localeCompare(b.id)
  );
  const ahead = (score) => others.reduce((count, entry) => count + (entry.pence >= score ? 1 : 0), 0);
  const cutoffs = [];
  for (const rank of aimRanks || []) {
    const occupant = listed[rank - 1];
    if (!occupant) continue;
    cutoffs.push({ rank, pence: occupant.pence, title: occupant.title });
  }
  return {
    currentRank: currentPence > 0 ? ahead(currentPence) + 1 : null,
    projectedRank: projectedPence > 0 ? ahead(projectedPence) + 1 : null,
    cutoffs,
  };
}

function emptyRow(id, kind, label, reason) {
  return {
    id,
    kind,
    label,
    counts: false,
    reason,
    currentRank: null,
    projectedRank: null,
    currentPence: 0,
    projectedPence: 0,
    cutoffs: [],
  };
}

function countedRow(id, kind, label, currentPence, projectedPence, summary) {
  return {
    id,
    kind,
    label,
    counts: true,
    reason: null,
    currentRank: summary.currentRank,
    projectedRank: summary.projectedRank,
    currentPence,
    projectedPence,
    cutoffs: summary.cutoffs,
  };
}

/**
 * Tip size that reaches a chart rank. 0 when this tune is already there.
 * occupantPence is the tune currently sitting at that rank. Null when the chart is shorter.
 */
function requiredTipPence({ currentRank, currentPence, targetRank, occupantPence, minPence }) {
  const minimum = Math.max(1, Math.round(minPence) || 1);
  if (typeof currentRank === 'number' && currentRank <= targetRank) {
    return { requiredPence: 0, alreadyThere: true, passTitle: null, passPence: null };
  }
  if (occupantPence == null) {
    const alreadyListed = currentPence > 0;
    return {
      requiredPence: alreadyListed ? 0 : minimum,
      alreadyThere: alreadyListed,
      passTitle: null,
      passPence: null,
    };
  }
  const needed = Math.max(1, occupantPence - currentPence + 1);
  return {
    requiredPence: Math.max(minimum, needed),
    alreadyThere: false,
    passPence: occupantPence,
  };
}

function rowPlan(media, tipTags, place) {
  const origin = originPlace(media);
  const rows = [{ id: 'global', kind: 'global', label: 'Global' }];
  if (place?.placeId) {
    rows.push({
      id: `supported:${place.placeId}`,
      kind: 'supported-by',
      label: place.label ? `Supported by ${place.label}` : 'Supported by your place',
      placeId: place.placeId,
    });
  } else {
    rows.push(emptyRow(
      'supported',
      'supported-by',
      'Supported by your place',
      'Set a home place, or enable current location, to see this chart.'
    ));
  }
  if (origin) {
    rows.push({
      id: `from:${origin.placeId}`,
      kind: 'from',
      label: `From ${origin.name}`,
      placeId: origin.placeId,
    });
  }
  for (const tag of projectionTags(media, tipTags)) {
    const canonical = getCanonicalTag(tag) || tag.toLowerCase();
    rows.push({
      id: `tag:${canonical}`,
      kind: 'tag',
      label: tag,
      tag,
      variants: tagVariants(tag),
    });
  }
  return rows;
}

function applySummary(row, currentPence, projectedPence, aheadCurrent, aheadProjected, cutoffs) {
  return countedRow(
    row.id,
    row.kind,
    row.label,
    currentPence,
    projectedPence,
    {
      currentRank: currentPence > 0 ? aheadCurrent + 1 : null,
      projectedRank: projectedPence > 0 ? aheadProjected + 1 : null,
      cutoffs,
    }
  );
}

async function countAhead(query, score, mediaId) {
  if (!(score > 0)) return 0;
  return Media.countDocuments({
    ...query,
    _id: { $ne: mediaId },
    globalMediaAggregate: { $gte: score },
  });
}

async function cutoffAt(query, rank) {
  const doc = await Media.find({
    ...query,
    globalMediaAggregate: { $gt: 0 },
  })
    .sort({ globalMediaAggregate: -1, title: 1, _id: 1 })
    .skip(rank - 1)
    .limit(1)
    .select('title globalMediaAggregate')
    .lean();
  const row = doc[0];
  if (!row || !(row.globalMediaAggregate > 0)) return null;
  return {
    rank,
    pence: row.globalMediaAggregate,
    title: row.title || 'Untitled',
  };
}

function tagQuery(kind, variants) {
  return { ...kindQuery(kind), $or: catalogOr(variants) };
}

function fromQuery(kind, placeId) {
  return {
    ...kindQuery(kind),
    $or: [
      { 'primaryLocation.placeId': placeId },
      { 'primaryLocation.ancestorIds': placeId },
    ],
  };
}

async function projectStoredRows({ media, rows, currentPence, tipPence, aimRanks }) {
  const kind = rankingKind(media);
  const projectedPence = currentPence + tipPence;
  const base = kindQuery(kind);
  const tasks = rows.map(async (row) => {
    if (row.counts === false) return row;
    if (row.kind === 'supported-by') return null;
    const query = row.kind === 'tag'
      ? tagQuery(kind, row.variants)
      : row.kind === 'from'
        ? fromQuery(kind, row.placeId)
        : base;
    const [aheadCurrent, aheadProjected, cutoffs] = await Promise.all([
      countAhead(query, currentPence, media._id),
      countAhead(query, projectedPence, media._id),
      Promise.all(aimRanks.map((rank) => cutoffAt(query, rank))),
    ]);
    return applySummary(
      row,
      currentPence,
      projectedPence,
      aheadCurrent,
      aheadProjected,
      cutoffs.filter(Boolean)
    );
  });
  return Promise.all(tasks);
}

function mediaProjectStage(kind) {
  return {
    $lookup: {
      from: 'media',
      localField: '_id',
      foreignField: '_id',
      as: 'media',
      pipeline: [
        { $match: kindQuery(kind) },
        {
          $project: {
            title: 1,
            tags: 1,
            genres: 1,
            category: 1,
            'primaryLocation.placeId': 1,
            'primaryLocation.ancestorIds': 1,
          },
        },
      ],
    },
  };
}

function flattenedMediaStage() {
  return {
    $project: {
      total: 1,
      title: { $ifNull: [{ $arrayElemAt: ['$media.title', 0] }, 'Untitled'] },
      tags: { $ifNull: [{ $arrayElemAt: ['$media.tags', 0] }, []] },
      genres: { $ifNull: [{ $arrayElemAt: ['$media.genres', 0] }, []] },
      category: { $arrayElemAt: ['$media.category', 0] },
      placeId: { $arrayElemAt: ['$media.primaryLocation.placeId', 0] },
      ancestorIds: { $ifNull: [{ $arrayElemAt: ['$media.primaryLocation.ancestorIds', 0] }, []] },
    },
  };
}

function chartMatch(row) {
  if (row.kind === 'tag') return { $or: catalogOr(row.variants) };
  if (row.kind === 'from') {
    return {
      $or: [
        { placeId: row.placeId },
        { ancestorIds: row.placeId },
      ],
    };
  }
  return null;
}

function aheadStages(chart, mediaId, score) {
  const clauses = [{ _id: { $ne: mediaId } }, { total: { $gte: score } }];
  if (chart) clauses.unshift(chart);
  return [{ $match: { $and: clauses } }, { $count: 'n' }];
}

function cutoffStages(rank, chart) {
  const stages = [];
  if (chart) stages.push({ $match: chart });
  stages.push(
    { $match: { total: { $gt: 0 } } },
    { $sort: { total: -1, title: 1, _id: 1 } },
    { $skip: rank - 1 },
    { $limit: 1 },
    { $project: { total: 1, title: 1 } }
  );
  return stages;
}

async function sumBids({ mediaId, startDate, placeId }) {
  const match = { status: 'active', mediaId };
  if (startDate) match.createdAt = { $gte: startDate };
  if (placeId) match.bidderLocationAncestorIds = placeId;
  const rows = await Bid.aggregate([
    { $match: match },
    { $group: { _id: null, total: { $sum: '$amount' } } },
  ]);
  return rows[0]?.total || 0;
}

/**
 * Rank inside Mongo. The grouped totals never come back to Node.
 * All-time charts do not use this; they count the stored aggregate.
 */
async function facetRanks({ match, kind, rows, mediaId, currentPence, projectedPence, aimRanks }) {
  const facets = {};
  rows.forEach((row, index) => {
    const chart = chartMatch(row);
    const prefix = `r${index}`;
    if (currentPence > 0) {
      facets[`${prefix}Current`] = aheadStages(chart, mediaId, currentPence);
    }
    if (projectedPence > 0) {
      facets[`${prefix}Projected`] = aheadStages(chart, mediaId, projectedPence);
    }
    for (const rank of aimRanks) {
      facets[`${prefix}Cut${rank}`] = cutoffStages(rank, chart);
    }
  });

  const [facet] = await Bid.aggregate([
    { $match: match },
    { $group: { _id: '$mediaId', total: { $sum: '$amount' } } },
    mediaProjectStage(kind),
    { $match: { 'media.0': { $exists: true } } },
    flattenedMediaStage(),
    { $facet: facets },
  ]).allowDiskUse(true);

  return rows.map((row, index) => {
    const prefix = `r${index}`;
    const cutoffs = aimRanks
      .map((rank) => {
        const occupant = facet?.[`${prefix}Cut${rank}`]?.[0];
        if (!occupant || !(occupant.total > 0)) return null;
        return { rank, pence: occupant.total, title: occupant.title || 'Untitled' };
      })
      .filter(Boolean);
    return applySummary(
      row,
      currentPence,
      projectedPence,
      facet?.[`${prefix}Current`]?.[0]?.n || 0,
      facet?.[`${prefix}Projected`]?.[0]?.n || 0,
      cutoffs
    );
  });
}

async function projectBidRows({ media, rows, tipPence, aimRanks, startDate, place }) {
  const kind = rankingKind(media);
  const mediaId = new mongoose.Types.ObjectId(String(media._id));
  const sharedRows = rows.filter((row) => row.counts !== false && row.kind !== 'supported-by');
  const currentPence = await sumBids({ mediaId, startDate });
  const projectedPence = currentPence + tipPence;
  const match = { status: 'active' };
  if (startDate) match.createdAt = { $gte: startDate };
  const shared = sharedRows.length
    ? await facetRanks({
      match,
      kind,
      rows: sharedRows,
      mediaId,
      currentPence,
      projectedPence,
      aimRanks,
    })
    : [];

  let supported = rows.find((row) => row.kind === 'supported-by' && row.counts !== false);
  if (supported && place?.placeId) {
    supported = await projectSupportedRow({
      mediaId,
      kind,
      placeId: place.placeId,
      label: supported.label,
      id: supported.id,
      tipPence,
      aimRanks,
      startDate,
    });
  }

  return rows.map((row) => {
    if (row.counts === false) return row;
    if (row.kind === 'supported-by') return supported;
    return shared.find((item) => item.id === row.id) || row;
  });
}

function entryMatchesRow(entry, row) {
  if (row.kind === 'global') return true;
  if (row.kind === 'from') {
    return entry.placeId === row.placeId
      || (Array.isArray(entry.ancestorIds) && entry.ancestorIds.includes(row.placeId));
  }
  if (row.kind === 'tag') {
    const variants = new Set((row.variants || []).map((value) => String(value).toLowerCase()));
    const labels = [
      ...(Array.isArray(entry.tags) ? entry.tags : []),
      ...(Array.isArray(entry.genres) ? entry.genres : []),
      entry.category,
    ];
    return labels.some((label) => {
      if (typeof label !== 'string') return false;
      if (variants.has(label.toLowerCase())) return true;
      return row.tag ? tagsMatch(label, row.tag) : false;
    });
  }
  return false;
}

async function projectSupportedRow({ mediaId, kind, placeId, label, id, tipPence, aimRanks, startDate }) {
  const currentPence = await sumBids({ mediaId, startDate, placeId });
  const match = { status: 'active', bidderLocationAncestorIds: placeId };
  if (startDate) match.createdAt = { $gte: startDate };
  const [row] = await facetRanks({
    match,
    kind,
    rows: [{ id, kind: 'supported-by', label }],
    mediaId,
    currentPence,
    projectedPence: currentPence + tipPence,
    aimRanks,
  });
  return row;
}

async function projectSeriesRows({ media, rows, tipPence, aimRanks, startDate, place }) {
  const scores = await loadSeriesScores(startDate);
  const selfKey = String(media._id);
  const currentPence = scores.get(selfKey) || 0;
  const projectedPence = currentPence + tipPence;
  const docs = await Media.find(kindQuery('series'))
    .select('title tags genres category primaryLocation')
    .lean();
  const entries = docs.map((doc) => ({
    id: doc._id,
    title: doc.title,
    pence: scores.get(String(doc._id)) || 0,
    tags: doc.tags,
    genres: doc.genres,
    category: doc.category,
    placeId: doc.primaryLocation?.placeId,
    ancestorIds: doc.primaryLocation?.ancestorIds,
  }));

  const shared = rows.map((row) => {
    if (row.counts === false || row.kind === 'supported-by') return row;
    const pool = entries.filter((entry) => entryMatchesRow(entry, row));
    return countedRow(
      row.id,
      row.kind,
      row.label,
      currentPence,
      projectedPence,
      summarizePool(pool, selfKey, currentPence, projectedPence, aimRanks)
    );
  });

  const supportedPlan = rows.find((row) => row.kind === 'supported-by' && row.counts !== false);
  if (!supportedPlan || !place?.placeId) return shared;

  const local = await loadSeriesScores(startDate, place.placeId);
  const localCurrent = local.get(selfKey) || 0;
  const localEntries = docs.map((doc) => ({
    id: doc._id,
    title: doc.title,
    pence: local.get(String(doc._id)) || 0,
  }));
  const supported = countedRow(
    supportedPlan.id,
    'supported-by',
    supportedPlan.label,
    localCurrent,
    localCurrent + tipPence,
    summarizePool(localEntries, selfKey, localCurrent, localCurrent + tipPence, aimRanks)
  );
  return shared.map((row) => (row.kind === 'supported-by' && row.counts !== false ? supported : row));
}

async function loadSeriesScores(startDate, placeId) {
  if (!startDate && !placeId) {
    const rows = await Media.aggregate([
      {
        $match: {
          podcastSeries: { $exists: true, $ne: null },
          contentForm: { $in: EPISODE_FORMS },
          status: { $nin: ['vetoed', 'deleted'] },
        },
      },
      {
        $group: {
          _id: '$podcastSeries',
          total: { $sum: { $ifNull: ['$globalMediaAggregate', 0] } },
        },
      },
    ]);
    return new Map(rows.map((row) => [String(row._id), row.total || 0]));
  }

  const match = { status: 'active' };
  if (startDate) match.createdAt = { $gte: startDate };
  if (placeId) match.bidderLocationAncestorIds = placeId;
  const rows = await Bid.aggregate([
    { $match: match },
    {
      $lookup: {
        from: 'media',
        localField: 'mediaId',
        foreignField: '_id',
        as: 'episode',
        pipeline: [
          {
            $match: {
              contentForm: { $in: EPISODE_FORMS },
              podcastSeries: { $ne: null },
              status: { $nin: ['vetoed', 'deleted'] },
            },
          },
          { $project: { podcastSeries: 1 } },
        ],
      },
    },
    { $match: { 'episode.0': { $exists: true } } },
    {
      $group: {
        _id: { $arrayElemAt: ['$episode.podcastSeries', 0] },
        total: { $sum: '$amount' },
      },
    },
  ]).allowDiskUse(true);
  return new Map(rows.map((row) => [String(row._id), row.total || 0]));
}

async function projectTipPlacement(media, input = {}) {
  if (!media?._id) throw httpError('Media not found', 404);
  if (media.status === 'vetoed' || media.status === 'deleted') {
    throw httpError('This tune is not on the charts');
  }

  const tipPence = parseTipPence(input.tipPence);
  const timePeriod = normalizePeriod(input.timePeriod);
  const aimRank = parseAimRank(input.aimRank);
  const aimRanks = aimRanksFor(aimRank);
  const placeId = cleanPlaceId(input.placeId);
  const placeLabel = typeof input.placeLabel === 'string' ? input.placeLabel.trim().slice(0, 80) : '';
  const place = placeId ? { placeId, label: placeLabel } : null;
  const plan = rowPlan(media, cleanTags(input.tags), place);
  const startDate = getPeriodStartDate(timePeriod);
  const kind = rankingKind(media);

  let rows;
  if (kind === 'series') {
    rows = await projectSeriesRows({
      media,
      rows: plan,
      tipPence,
      aimRanks,
      startDate,
      place,
    });
  } else if (!startDate) {
    const stored = await projectStoredRows({
      media,
      rows: plan,
      currentPence: Math.max(0, Math.round(media.globalMediaAggregate || 0)),
      tipPence,
      aimRanks,
    });
    const supportedPlan = plan.find((row) => row.kind === 'supported-by' && row.counts !== false);
    let supported = null;
    if (supportedPlan && place) {
      supported = await projectSupportedRow({
        mediaId: new mongoose.Types.ObjectId(String(media._id)),
        kind,
        placeId: place.placeId,
        label: supportedPlan.label,
        id: supportedPlan.id,
        tipPence,
        aimRanks,
        startDate: null,
      });
    }
    rows = stored.map((row) => {
      if (row == null) return supported;
      return row;
    });
  } else {
    rows = await projectBidRows({
      media,
      rows: plan,
      tipPence,
      aimRanks,
      startDate,
      place,
    });
  }

  return {
    timePeriod,
    tipPence,
    minTipPence: minTipPence(media),
    tuneBytesNow: tipPence,
    tuneBytesNote: TUNEBYTES_NOTE,
    rows,
  };
}

module.exports = {
  projectTipPlacement,
  summarizePool,
  requiredTipPence,
  projectionTags,
  normalizePeriod,
  parseTipPence,
  PERIODS,
  PRESET_RANKS,
  MAX_AIM_RANK,
  TUNEBYTES_NOTE,
};
