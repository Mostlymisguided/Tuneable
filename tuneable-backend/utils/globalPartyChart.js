/**
 * Slim Global Party chart helpers.
 * Avoids loading every active bid + full Global Party embedded media[] on read paths.
 */
const mongoose = require('mongoose');
const Media = require('../models/Media');
const Bid = require('../models/Bid');
const User = require('../models/User');
const { DEFAULT_COVER_ART } = require('./coverArtUtils');
const {
  enrichMediaWithPlayability,
  availablePlatformsFromSources,
  playableHostedMusicMongoFilter,
  normalizeSources,
} = require('./mediaPlayability');
const { normalizeChartSort, mediaChartMongoSort, sortChartItems, chartReleaseDate } = require('./chartSort');
const {
  sumConfirmedTuneBytesByMediaId,
  tuneBytesFor,
  rankMediaByConfirmedTuneBytes,
  rankIdListByTuneBytes,
} = require('./mediaTuneBytes');
const {
  normalizeListenState,
  loadViewerListenIndex,
  andListenFilter,
  restrictIdList,
  allowsViewerRecentTips,
  stampViewerListen,
} = require('./listenState');
const {
  normalizeLocationScope,
  locationScopeIncludesOrigin,
  locationScopeIncludesTips,
  locationScopeRanksByLocalTips,
} = require('./locationScope');

const GLOBAL_PARTY_TUNES_FILTER = {
  contentType: { $in: ['music'] },
  contentForm: { $in: ['tune'] },
  // Deleted duplicates keep their old rights + upload. Without this they still
  // match the playable chart after the live recording is set to rights pending.
  status: { $ne: 'deleted' },
};

const MEDIA_CHART_SELECT = [
  'title',
  'artist',
  'featuring',
  'coverArt',
  'sources',
  'duration',
  'waveformPeaks',
  'tags',
  'category',
  'bpm',
  'releaseDate',
  'releaseYear',
  'primaryLocation',
  'uuid',
  'slug',
  'globalMediaAggregate',
  'globalMediaBidTop',
  'globalMediaBidTopUser',
  'globalMediaAggregateTop',
  'globalMediaAggregateTopUser',
  'addedBy',
  'status',
  'createdAt',
  'uploadedAt',
  'creatorDisplay',
  'contentType',
  'contentForm',
  'aiUsage',
  'rightsStatus',
  'rightsCleared',
].join(' ');

const USER_PUBLIC_SELECT = '_id username profilePic uuid';
const DEFAULT_SUPPORTERS_LIMIT = 5;
const DEFAULT_CHART_LIMIT = 250;
const MAX_CHART_LIMIT = 500;
// Most-tipped charts otherwise drop brand-new tips that have not reached the top N.
const RECENT_TIPPED_RESERVE = 25;
const VIEWER_RECENT_TIP_DAYS = 7;
const VIEWER_RECENT_TIP_LIMIT = 25;

function withChartPopulate(findQuery) {
  return findQuery
    .select(MEDIA_CHART_SELECT)
    .populate('globalMediaBidTopUser', USER_PUBLIC_SELECT)
    .populate('globalMediaAggregateTopUser', USER_PUBLIC_SELECT)
    .populate('addedBy', USER_PUBLIC_SELECT)
    .lean({ flattenMaps: true });
}

function andChartFilters(...filters) {
  const clauses = filters.filter((filter) => filter && Object.keys(filter).length > 0);
  if (clauses.length === 0) return {};
  if (clauses.length === 1) return clauses[0];
  return { $and: clauses };
}

/**
 * Bid.aggregate $in does not cast hex strings to ObjectId (unlike Media.find on _id).
 * Period charts stringify IDs for Set de-dupe — convert back before querying Bid.
 */
function toObjectIds(ids) {
  const objectIds = [];
  const seen = new Set();
  for (const id of ids || []) {
    if (id == null || id === '') continue;
    if (id instanceof mongoose.Types.ObjectId) {
      const hex = id.toString();
      if (seen.has(hex)) continue;
      seen.add(hex);
      objectIds.push(id);
      continue;
    }
    const hex = String(id);
    if (seen.has(hex) || !mongoose.Types.ObjectId.isValid(hex)) continue;
    const objectId = new mongoose.Types.ObjectId(hex);
    if (objectId.toString() !== hex) continue;
    seen.add(hex);
    objectIds.push(objectId);
  }
  return objectIds;
}

function chartTunesFilter({ playableOnly = true, extra = {} } = {}) {
  return andChartFilters(
    GLOBAL_PARTY_TUNES_FILTER,
    extra,
    playableOnly ? playableHostedMusicMongoFilter() : null
  );
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Match a chart search against title, creators, tags, and category.
 * Null until there are at least two characters — one letter matches too much
 * of a capped chart to be useful.
 */
function chartTextSearchClause(raw) {
  const q = String(raw || '').trim();
  if (q.length < 2) return null;
  const rx = new RegExp(escapeRegExp(q), 'i');
  return {
    $or: [
      { title: rx },
      { 'artist.name': rx },
      { 'featuring.name': rx },
      { creatorDisplay: rx },
      { creatorNames: rx },
      { tags: rx },
      { category: rx },
    ],
  };
}

const ALL_TIME_CHART_EXTRA = {
  bids: { $exists: true, $ne: [] },
  status: { $ne: 'vetoed' },
};

/** Catalog rows excluded by Playable — 0 when the All chart is requested. */
function hiddenCatalogCount(playableOnly, totalCount, playableCount) {
  if (!playableOnly) return 0;
  return Math.max(0, Number(totalCount || 0) - Number(playableCount || 0));
}

async function countHiddenCatalogTunes({ extra = {}, playableOnly = true } = {}) {
  if (!playableOnly) return 0;
  const inIds = extra?._id?.$in;
  if (Array.isArray(inIds) && inIds.length === 0) return 0;
  const [totalCount, playableCount] = await Promise.all([
    Media.countDocuments(chartTunesFilter({ playableOnly: false, extra })),
    Media.countDocuments(chartTunesFilter({ playableOnly: true, extra })),
  ]);
  return hiddenCatalogCount(true, totalCount, playableCount);
}

/**
 * Drop unplayable IDs before ranking so the top-N cut is among playable tracks.
 */
async function filterPlayableMediaIds(ids, playableOnly) {
  if (!playableOnly || !ids.length) return ids;
  const docs = await Media.find(
    chartTunesFilter({
      playableOnly: true,
      extra: { _id: { $in: ids }, status: { $ne: 'vetoed' } },
    })
  )
    .select('_id')
    .lean();
  const playable = new Set(docs.map((doc) => doc._id.toString()));
  return ids.filter((id) => playable.has(id.toString()));
}

/**
 * Media the viewer tipped in the last week, even if it missed the top-N cut.
 * Uses Bid docs (not media.bids) so a successful tip still surfaces.
 */
async function fetchViewerRecentTippedMedia({
  userId,
  existingIds = [],
  startDate = null,
  playableOnly = true,
} = {}) {
  if (!userId) return [];
  const since = startDate || new Date(Date.now() - VIEWER_RECENT_TIP_DAYS * 24 * 60 * 60 * 1000);
  const mediaIds = await Bid.distinct('mediaId', {
    userId,
    status: 'active',
    createdAt: { $gte: since },
  });
  const existing = new Set((existingIds || []).map((id) => id.toString()));
  const missing = mediaIds.filter((id) => id && !existing.has(id.toString()));
  if (missing.length === 0) return [];
  return withChartPopulate(
    Media.find(
      chartTunesFilter({
        playableOnly,
        extra: {
          _id: { $in: missing.slice(0, VIEWER_RECENT_TIP_LIMIT) },
          status: { $ne: 'vetoed' },
        },
      })
    ).sort({ createdAt: -1 })
  );
}

const MISSING_RELEASE_NEWEST = new Date(0);
const MISSING_RELEASE_OLDEST = new Date('9999-12-31T00:00:00.000Z');

/**
 * Page of media ids ordered by release date. Year-only releases use 1 January
 * of that year. Tunes with neither date sort last in both directions.
 */
async function mediaIdsByReleaseSort(filter, sortBy, skip, limit) {
  const oldest = sortBy === 'oldest';
  const rows = await Media.aggregate([
    { $match: filter },
    {
      $addFields: {
        _releaseSort: {
          $ifNull: [
            '$releaseDate',
            {
              $cond: [
                {
                  $and: [
                    { $gte: ['$releaseYear', 1900] },
                    { $lte: ['$releaseYear', 2100] },
                  ],
                },
                { $dateFromParts: { year: '$releaseYear', month: 1, day: 1 } },
                oldest ? MISSING_RELEASE_OLDEST : MISSING_RELEASE_NEWEST,
              ],
            },
          ],
        },
      },
    },
    {
      $sort: {
        _releaseSort: oldest ? 1 : -1,
        globalMediaAggregate: -1,
        _id: 1,
      },
    },
    { $skip: skip },
    { $limit: limit },
    { $project: { _id: 1 } },
  ]).allowDiskUse(true);
  return rows.map((row) => row._id);
}

function orderDocsByIds(docs, ids) {
  const order = new Map(ids.map((id, index) => [id.toString(), index]));
  return docs.sort(
    (a, b) => (order.get(String(a._id)) ?? 0) - (order.get(String(b._id)) ?? 0)
  );
}

/**
 * Recent reserves and the viewer's own tips are merged into the page so they
 * stay reachable past the top-N cut. Rank that merged list by the chart sort.
 * Newest and oldest use the release date; tip ties still use when it was added.
 */
function sortAssembledChartRows(rows, sortBy) {
  return sortChartItems(rows, sortBy, {
    getDate: (row) => {
      const media = row?.media || row;
      return media?.createdAt || media?.uploadedAt || row?.createdAt || null;
    },
    getReleaseDate: (row) => chartReleaseDate(row),
    getTip: (row) => {
      if (typeof row?.timePeriodBidValue === 'number') return row.timePeriodBidValue;
      const media = row?.media || row;
      return media?.globalMediaAggregate || 0;
    },
  });
}

function effectiveChartLimit(limit) {
  if (typeof limit === 'number' && limit > 0) {
    return Math.min(limit, MAX_CHART_LIMIT);
  }
  return DEFAULT_CHART_LIMIT;
}

function sourcesToObject(sources) {
  return normalizeSources(sources);
}

function artistNameFromMedia(media) {
  if (Array.isArray(media.artist) && media.artist.length > 0) {
    return media.artist[0].name;
  }
  return media.artist || 'Unknown Artist';
}

function chartMediaDateFields(media) {
  return {
    createdAt: media.createdAt || null,
    uploadedAt: media.uploadedAt || null,
  };
}

function withPublicPlayability(media, sourcesObj, options = {}) {
  return enrichMediaWithPlayability({
    ...media,
    sources: sourcesObj,
    contentForm: media.contentForm,
    rightsStatus: media.rightsStatus,
    rightsCleared: media.rightsCleared,
  }, options);
}

/**
 * Period start for chart filters (matches partyRoutes sorted endpoint rolling windows).
 */
function getPeriodStartDate(timePeriod) {
  const now = new Date();
  switch (timePeriod) {
    case 'today':
      return new Date(now.getTime() - (24 * 60 * 60 * 1000));
    case 'this-week':
      return new Date(now.getTime() - (7 * 24 * 60 * 60 * 1000));
    case 'this-month':
      return new Date(now.getTime() - (28 * 24 * 60 * 60 * 1000));
    case 'this-year':
      return new Date(now.getTime() - (365 * 24 * 60 * 60 * 1000));
    case 'all-time':
    default:
      return null;
  }
}

/**
 * Load top N active bids per media (by amount), optionally merging the viewer's own bids.
 */
function shapeSupporterBid(bid) {
  return {
    _id: bid._id,
    userId: bid.userId,
    amount: bid.amount,
    status: bid.status,
    createdAt: bid.createdAt,
    bidderLocationDisplay: bid.bidderLocationDisplay,
    bidderLocationAncestorIds: bid.bidderLocationAncestorIds,
    bidderHomePlaceId: bid.bidderHomePlaceId,
    bidderCountryPlaceId: bid.bidderCountryPlaceId,
    bidderCountry: bid.bidderCountry,
    bidderCountryCode: bid.bidderCountryCode,
    bidderPlaceLabel: bid.bidderPlaceLabel,
    bidderFeatureType: bid.bidderFeatureType,
  };
}

async function loadTopSupportersByMedia(mediaIds, {
  supportersLimit = DEFAULT_SUPPORTERS_LIMIT,
  userId = null,
  locationPlaceId = null,
  startDate = null,
} = {}) {
  if (!mediaIds.length) {
    return new Map();
  }

  const match = {
    mediaId: { $in: toObjectIds(mediaIds) },
    status: 'active',
  };
  if (startDate) {
    match.createdAt = { $gte: startDate };
  }
  if (locationPlaceId) {
    match.bidderLocationAncestorIds = locationPlaceId;
  }

  // Rank within each media so we never materialize full bid arrays in memory
  const pipeline = [
    { $match: match },
    {
      $setWindowFields: {
        partitionBy: '$mediaId',
        sortBy: { amount: -1 },
        output: { rank: { $documentNumber: {} } },
      },
    },
    { $match: { rank: { $lte: supportersLimit } } },
    {
      $project: {
        mediaId: 1,
        userId: 1,
        amount: 1,
        status: 1,
        createdAt: 1,
        bidderLocationDisplay: 1,
        bidderLocationAncestorIds: 1,
        bidderHomePlaceId: 1,
        bidderCountryPlaceId: 1,
        bidderCountry: 1,
        bidderCountryCode: 1,
        bidderPlaceLabel: 1,
        bidderFeatureType: 1,
      },
    },
  ];

  const topRows = await Bid.aggregate(pipeline);
  const byMedia = new Map();
  for (const bid of topRows) {
    const key = bid.mediaId.toString();
    if (!byMedia.has(key)) byMedia.set(key, []);
    byMedia.get(key).push(shapeSupporterBid(bid));
  }

  if (userId) {
    const viewerMatch = {
      mediaId: { $in: toObjectIds(mediaIds) },
      userId: new mongoose.Types.ObjectId(userId),
      status: 'active',
    };
    if (startDate) {
      viewerMatch.createdAt = { $gte: startDate };
    }
    if (locationPlaceId) {
      viewerMatch.bidderLocationAncestorIds = locationPlaceId;
    }

    const viewerBids = await Bid.find(viewerMatch)
      .select('_id userId amount status createdAt bidderLocationDisplay bidderLocationAncestorIds bidderHomePlaceId bidderCountryPlaceId bidderCountry bidderCountryCode bidderPlaceLabel bidderFeatureType mediaId')
      .lean();

    for (const bid of viewerBids) {
      const key = bid.mediaId.toString();
      const existing = byMedia.get(key) || [];
      if (!existing.some((b) => b._id.toString() === bid._id.toString())) {
        existing.push(shapeSupporterBid(bid));
        byMedia.set(key, existing);
      }
    }
  }

  // Populate user stubs for all bid userIds in one query
  const userIds = new Set();
  for (const bids of byMedia.values()) {
    for (const bid of bids) {
      if (bid.userId) userIds.add(bid.userId.toString());
    }
  }

  const users = userIds.size
    ? await User.find({ _id: { $in: [...userIds] } }).select(USER_PUBLIC_SELECT).lean()
    : [];
  const usersById = new Map(users.map((u) => [u._id.toString(), u]));

  for (const [mediaKey, bids] of byMedia.entries()) {
    byMedia.set(
      mediaKey,
      bids.map((bid) => ({
        ...bid,
        userId: usersById.get(bid.userId?.toString()) || bid.userId,
      }))
    );
  }

  return byMedia;
}

/**
 * Country tip volume from Bid location snapshots (no full bid populate).
 */
/**
 * Parse "City, Region, Country" style display strings.
 */
function parseLocationDisplayParts(display) {
  const parts = String(display || '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (!parts.length) {
    return { placeLabel: null, country: null };
  }
  if (parts.length === 1) {
    return { placeLabel: null, country: parts[0] };
  }
  return {
    placeLabel: parts[0],
    country: parts[parts.length - 1],
  };
}

function countryMetaFromUserLocation(location) {
  if (!location) return null;
  if (location.featureType === 'country' && location.placeId) {
    return {
      placeId: location.placeId,
      country: location.country || location.label || location.display || 'Country',
      countryCode: location.countryCode || '',
    };
  }
  const ancestor = Array.isArray(location.ancestors)
    ? location.ancestors.find((a) => a.placetype === 'country')
    : null;
  if (ancestor?.placeId) {
    return {
      placeId: ancestor.placeId,
      country: ancestor.label || location.country || 'Country',
      countryCode: ancestor.countryCode || location.countryCode || '',
    };
  }
  if (location.country) {
    return {
      placeId: null,
      country: location.country,
      countryCode: location.countryCode || '',
    };
  }
  return null;
}

/**
 * Popular location chips: countries and lower-level places by tip volume.
 * Uses denormalized bid snapshot fields when present; falls back to display parsing
 * + a small User lookup to resolve country Mapbox placeIds for older bids.
 * Returned as one list, most tipped first, so a chart can fill about two chip rows.
 */
async function computeTopLocations({
  startDate = null,
  limit = 18,
} = {}) {
  const match = { status: 'active', bidderHomePlaceId: { $exists: true, $ne: null } };
  if (startDate) {
    match.createdAt = { $gte: startDate };
  }

  const placeRows = await Bid.aggregate([
    { $match: match },
    {
      $group: {
        _id: '$bidderHomePlaceId',
        total: { $sum: '$amount' },
        count: { $sum: 1 },
        display: { $first: '$bidderLocationDisplay' },
        placeLabel: { $first: '$bidderPlaceLabel' },
        featureType: { $first: '$bidderFeatureType' },
        countryPlaceId: { $first: '$bidderCountryPlaceId' },
        country: { $first: '$bidderCountry' },
        countryCode: { $first: '$bidderCountryCode' },
        userId: { $first: '$userId' },
      },
    },
    { $sort: { total: -1, count: -1 } },
    { $limit: Math.max(limit, 18) * 4 },
  ]);

  // Enrich place rows missing country placeId (legacy snapshots)
  const missingCountryUserIds = [
    ...new Set(
      placeRows
        .filter((row) => !row.countryPlaceId && row.userId)
        .map((row) => row.userId.toString())
    ),
  ];

  const userCountryById = new Map();
  if (missingCountryUserIds.length > 0) {
    const users = await User.find({ _id: { $in: missingCountryUserIds } })
      .select('homeLocation secondaryLocation')
      .lean();
    for (const user of users) {
      const meta =
        countryMetaFromUserLocation(user.homeLocation) ||
        countryMetaFromUserLocation(user.secondaryLocation);
      if (meta) userCountryById.set(user._id.toString(), meta);
    }
  }

  const countryTotals = new Map(); // key -> { placeId, country, countryCode, total, count }

  const addCountry = (meta, total, count) => {
    if (!meta?.country) return;
    const key = meta.placeId || `name:${String(meta.country).toLowerCase()}`;
    const existing = countryTotals.get(key);
    if (existing) {
      existing.total += total;
      existing.count += count;
      if (!existing.placeId && meta.placeId) existing.placeId = meta.placeId;
      if (!existing.countryCode && meta.countryCode) existing.countryCode = meta.countryCode;
    } else {
      countryTotals.set(key, {
        placeId: meta.placeId || null,
        country: meta.country,
        countryCode: meta.countryCode || '',
        total,
        count,
      });
    }
  };

  const places = [];
  for (const row of placeRows) {
    const parsed = parseLocationDisplayParts(row.display);
    const featureType = row.featureType || null;
    let countryPlaceId = row.countryPlaceId || null;
    let country = row.country || parsed.country || null;
    let countryCode = row.countryCode || '';

    if (!countryPlaceId && row.userId) {
      const fromUser = userCountryById.get(row.userId.toString());
      if (fromUser) {
        countryPlaceId = fromUser.placeId || countryPlaceId;
        country = fromUser.country || country;
        countryCode = fromUser.countryCode || countryCode;
      }
    }

    if (country) {
      addCountry({ placeId: countryPlaceId, country, countryCode }, row.total, row.count);
    }

    const isCountryHome =
      featureType === 'country' ||
      (!row.placeLabel && !parsed.placeLabel && !!country);

    if (isCountryHome) continue;

    const label = row.placeLabel || parsed.placeLabel;
    if (!label || !row._id) continue;

    places.push({
      placeId: row._id,
      label,
      country: country || '',
      countryCode,
      display: row.display || [label, country].filter(Boolean).join(', '),
      kind: 'place',
      featureType: featureType || 'place',
      total: row.total,
      count: row.count,
    });
  }

  // Resolve country placeIds still missing (name-only keys) via users with that country
  const unresolvedCountries = [...countryTotals.values()].filter((c) => !c.placeId && c.country);
  if (unresolvedCountries.length > 0) {
    const names = unresolvedCountries.map((c) => c.country);
    const users = await User.find({
      $or: [
        { 'homeLocation.country': { $in: names } },
        { 'secondaryLocation.country': { $in: names } },
      ],
    })
      .select('homeLocation secondaryLocation')
      .limit(Math.min(names.length * 3, 50))
      .lean();

    const placeIdByCountryName = new Map();
    for (const user of users) {
      for (const loc of [user.homeLocation, user.secondaryLocation]) {
        const meta = countryMetaFromUserLocation(loc);
        if (meta?.placeId && meta.country && !placeIdByCountryName.has(meta.country.toLowerCase())) {
          placeIdByCountryName.set(meta.country.toLowerCase(), meta);
        }
      }
    }

    for (const entry of countryTotals.values()) {
      if (entry.placeId || !entry.country) continue;
      const resolved = placeIdByCountryName.get(entry.country.toLowerCase());
      if (resolved?.placeId) {
        entry.placeId = resolved.placeId;
        if (!entry.countryCode && resolved.countryCode) {
          entry.countryCode = resolved.countryCode;
        }
      }
    }
  }

  // Merge name-only country buckets into placeId buckets after resolution
  for (const [key, entry] of [...countryTotals.entries()]) {
    if (!key.startsWith('name:') || !entry.placeId) continue;
    const placeKey = entry.placeId;
    const existing = countryTotals.get(placeKey);
    if (existing) {
      existing.total += entry.total;
      existing.count += entry.count;
      if (!existing.countryCode && entry.countryCode) existing.countryCode = entry.countryCode;
      countryTotals.delete(key);
    } else {
      countryTotals.set(placeKey, entry);
      countryTotals.delete(key);
    }
  }

  const countries = [...countryTotals.values()]
    .filter((c) => c.placeId)
    .sort((a, b) => b.total - a.total || b.count - a.count)
    .map((c) => ({
      placeId: c.placeId,
      label: c.country,
      country: c.country,
      countryCode: c.countryCode || '',
      display: c.country,
      kind: 'country',
      featureType: 'country',
      total: c.total,
      count: c.count,
    }));

  const countryPlaceIds = new Set(countries.map((c) => c.placeId));
  const topPlaces = places.filter((p) => !countryPlaceIds.has(p.placeId));

  return [...countries, ...topPlaces]
    .sort((a, b) => b.total - a.total || b.count - a.count)
    .slice(0, limit);
}

/**
 * All-time Global Party chart: tipped tunes sorted by stored aggregate, slim supporters.
 */
async function fetchAllTimeGlobalChart({
  userId = null,
  supportersLimit = DEFAULT_SUPPORTERS_LIMIT,
  limit = null,
  offset = 0,
  sortBy = 'most-tunebytes',
  playableOnly = true,
  search = '',
  listenState = 'all',
} = {}) {
  const startTime = Date.now();
  const chartSort = normalizeChartSort(sortBy);
  const listen = normalizeListenState(listenState);
  const listenIndex = listen === 'all' ? null : await loadViewerListenIndex(userId);
  const chartLimit = effectiveChartLimit(limit);
  const startOffset = typeof offset === 'number' && offset > 0 ? offset : 0;
  const textClause = chartTextSearchClause(search);
  const catalogExtra = {
    ...ALL_TIME_CHART_EXTRA,
    ...(textClause || {}),
  };
  const baseFilter = andListenFilter(
    chartTunesFilter({ playableOnly, extra: catalogExtra }),
    listen,
    listenIndex
  );
  const hiddenCountPromise = countHiddenCatalogTunes({
    extra: andListenFilter(catalogExtra, listen, listenIndex),
    playableOnly,
  });

  // Keep newest tipped tracks in the all-time payload so a just-tipped upload
  // is searchable / show-more-reachable instead of falling off the top-250 cut.
  // A text search already queries the full tipped catalog, so don't pad it
  // with unrelated recent tunes.
  const reserveRecent = !textClause
    && (chartSort === 'most-tipped' || chartSort === 'most-tunebytes')
    && startOffset === 0;
  const recentLimit = reserveRecent ? Math.min(RECENT_TIPPED_RESERVE, chartLimit) : 0;
  const primaryLimit = chartLimit - recentLimit;

  let mediaList;
  if (chartSort === 'newest' || chartSort === 'oldest') {
    const releaseIds = await mediaIdsByReleaseSort(baseFilter, chartSort, startOffset, primaryLimit);
    mediaList = releaseIds.length
      ? orderDocsByIds(
        await withChartPopulate(Media.find({ _id: { $in: releaseIds } })),
        releaseIds
      )
      : [];
  } else if (chartSort === 'most-tunebytes') {
    const ranked = await rankMediaByConfirmedTuneBytes({
      mediaMatch: baseFilter,
      skip: startOffset,
      limit: primaryLimit,
    });
    const rankedIds = ranked.map((row) => row.mediaId);
    mediaList = rankedIds.length
      ? orderDocsByIds(
        await withChartPopulate(Media.find({ _id: { $in: rankedIds } })),
        rankedIds
      )
      : [];
  } else {
    mediaList = await withChartPopulate(
      Media.find(baseFilter)
        .sort(mediaChartMongoSort(chartSort))
        .skip(startOffset)
        .limit(primaryLimit)
    );
  }

  if (recentLimit > 0) {
    const existingIds = mediaList.map((m) => m._id);
    const recent = await withChartPopulate(
      Media.find(
        andListenFilter(
          chartTunesFilter({
            playableOnly,
            extra: {
              ...ALL_TIME_CHART_EXTRA,
              ...(existingIds.length ? { _id: { $nin: existingIds } } : {}),
            },
          }),
          listen,
          listenIndex
        )
      )
        .sort({ createdAt: -1, globalMediaAggregate: -1 })
        .limit(recentLimit)
    );
    mediaList.push(...recent);
  }

  if (!textClause && allowsViewerRecentTips(listen)) {
    const viewerRecent = await fetchViewerRecentTippedMedia({
      userId,
      existingIds: mediaList.map((m) => m._id),
      playableOnly,
    });
    if (viewerRecent.length) {
      mediaList.push(...viewerRecent);
    }
  }
  const tuneBytesByMedia = await sumConfirmedTuneBytesByMediaId(mediaList.map((media) => media._id));
  for (const media of mediaList) {
    media.tuneBytesEarned = tuneBytesFor(tuneBytesByMedia, media._id);
  }
  const rankedMedia = sortAssembledChartRows(mediaList, chartSort);

  const mediaIds = rankedMedia.map((m) => m._id);
  const supportersByMedia = await loadTopSupportersByMedia(mediaIds, {
    supportersLimit,
    userId,
  });

  const chartMedia = rankedMedia.map((media) => {
    const activeBids = supportersByMedia.get(media._id.toString()) || [];
    const aggregate = media.globalMediaAggregate || 0;
    const playability = withPublicPlayability(
      media,
      sourcesToObject(media.sources),
      { authenticated: Boolean(userId) }
    );

    return {
      _id: media._id,
      id: media._id || media.uuid,
      uuid: media.uuid || media._id,
      slug: media.slug || null,
      title: media.title,
      artist: artistNameFromMedia(media),
      artists: Array.isArray(media.artist) ? media.artist : [],
      featuring: media.featuring || [],
      creatorDisplay: media.creatorDisplay,
      duration: media.duration || '666',
      waveformPeaks: Array.isArray(media.waveformPeaks) && media.waveformPeaks.length
        ? media.waveformPeaks
        : undefined,
      coverArt: media.coverArt || DEFAULT_COVER_ART,
      sources: playability.sources,
      availablePlatforms: availablePlatformsFromSources(playability.sources),
      globalMediaAggregate: aggregate,
      partyMediaAggregate: aggregate,
      timePeriodBidValue: aggregate,
      totalBidValue: aggregate,
      bids: activeBids,
      addedBy: media.addedBy,
      tags: media.tags || [],
      category: media.category || 'Unknown',
      bpm: media.bpm ?? null,
      releaseDate: media.releaseDate || null,
      releaseYear: media.releaseYear ?? null,
      primaryLocation: media.primaryLocation || null,
      partyMediaBidTop: media.globalMediaBidTop || 0,
      partyMediaBidTopUser: media.globalMediaBidTopUser,
      partyMediaAggregateTop: media.globalMediaAggregateTop || 0,
      partyMediaAggregateTopUser: media.globalMediaAggregateTopUser,
      globalMediaBidTop: media.globalMediaBidTop || 0,
      globalMediaBidTopUser: media.globalMediaBidTopUser,
      globalMediaAggregateTop: media.globalMediaAggregateTop || 0,
      globalMediaAggregateTopUser: media.globalMediaAggregateTopUser,
      tuneBytesEarned: media.tuneBytesEarned || 0,
      status: 'active',
      ...chartMediaDateFields(media),
      queuedAt: media.createdAt || new Date(),
      playedAt: null,
      completedAt: null,
      vetoedAt: null,
      vetoedBy: null,
      vetoedBy_uuid: null,
      vetoedReason: null,
      contentType: media.contentType || 'music',
      contentForm: media.contentForm,
      rightsStatus: media.rightsStatus,
      rightsCleared: media.rightsCleared,
      ...playability,
    };
  });

  const [topLocations, hiddenCount, media] = await Promise.all([
    computeTopLocations({ startDate: null }),
    hiddenCountPromise,
    stampViewerListen(chartMedia, userId),
  ]);

  return {
    media,
    topLocations,
    meta: {
      count: chartMedia.length,
      hiddenCount,
      processingTimeMs: Date.now() - startTime,
      supportersLimit,
      limited: true,
      offset: offset || 0,
    },
  };
}

/**
 * Media whose primaryLocation is this Mapbox place or anywhere within it.
 * Matches placeId itself or ancestorIds (hierarchical containment).
 */
function mediaOriginPlaceMatch(locationPlaceId) {
  return {
    $or: [
      { 'primaryLocation.placeId': locationPlaceId },
      { 'primaryLocation.ancestorIds': locationPlaceId },
    ],
  };
}

/**
 * Period / location Global Party chart.
 *
 * Location filter (when set) uses locationScope:
 * - in (default): tips from tippers in that place AND/OR media originating there
 * - from: media originating from that place (primaryLocation) only
 * - supported-by: tips from tippers in that place only, ranked by local tip volume
 * In/from default to TuneBytes within the filtered set (period awards when
 * time-scoped; all confirmed awards for all-time). Most Tips still uses tip
 * volume (period tips, or stored globalMediaAggregate for all-time).
 */
async function fetchPeriodGlobalChart({
  timePeriod = 'today',
  locationPlaceId = null,
  locationScope = 'in',
  userId = null,
  supportersLimit = DEFAULT_SUPPORTERS_LIMIT,
  limit = null,
  offset = 0,
  sortBy = 'most-tunebytes',
  playableOnly = true,
  search = '',
  listenState = 'all',
} = {}) {
  const startTime = Date.now();
  const chartSort = normalizeChartSort(sortBy);
  const listen = normalizeListenState(listenState);
  const textClause = chartTextSearchClause(search);
  const scope = normalizeLocationScope(locationScope);
  const startDate = getPeriodStartDate(timePeriod);
  const placeId = typeof locationPlaceId === 'string' && locationPlaceId.trim()
    ? locationPlaceId.trim()
    : null;

  // All-time with no location filter must use the slim chart path — loading every
  // active bid into memory for ranking OOMs / 500s on production-sized datasets.
  if (!startDate && !placeId) {
    return fetchAllTimeGlobalChart({
      userId,
      supportersLimit,
      limit,
      offset,
      sortBy: chartSort,
      playableOnly,
      search,
      listenState: listen,
    });
  }

  let matchingMediaIds;

  if (placeId) {
    const includeTips = locationScopeIncludesTips(scope);
    const includeOrigin = locationScopeIncludesOrigin(scope);
    const idSet = new Set();

    if (includeTips) {
      const tipBidQuery = { status: 'active', bidderLocationAncestorIds: placeId };
      if (startDate) {
        tipBidQuery.createdAt = { $gte: startDate };
      }
      const tipMatchedIds = await Bid.distinct('mediaId', tipBidQuery);
      for (const id of tipMatchedIds) {
        if (id) idSet.add(id.toString());
      }
    }

    if (includeOrigin) {
      const originMatchedIds = await Media.distinct('_id', chartTunesFilter({
        playableOnly: false,
        extra: {
          status: { $ne: 'vetoed' },
          ...mediaOriginPlaceMatch(placeId),
        },
      }));
      for (const id of originMatchedIds) {
        if (id) idSet.add(id.toString());
      }
    }

    matchingMediaIds = [...idSet];
  } else {
    const bidQuery = { status: 'active' };
    if (startDate) {
      bidQuery.createdAt = { $gte: startDate };
    }
    const periodMediaIds = await Bid.distinct('mediaId', bidQuery);
    matchingMediaIds = periodMediaIds.filter(Boolean).map((id) => id.toString());
  }

  matchingMediaIds = toObjectIds(matchingMediaIds);

  const hiddenCount = await countHiddenCatalogTunes({
    extra: {
      _id: { $in: matchingMediaIds },
      status: { $ne: 'vetoed' },
      ...(textClause || {}),
    },
    playableOnly,
  });

  matchingMediaIds = await filterPlayableMediaIds(matchingMediaIds, playableOnly);

  // Search the full tipped set for this period, not the top-N page. Otherwise
  // a tune with tips that missed the chart cap cannot be found from the box.
  if (textClause && matchingMediaIds.length > 0) {
    const matched = await Media.find(chartTunesFilter({
      playableOnly,
      extra: {
        _id: { $in: matchingMediaIds },
        status: { $ne: 'vetoed' },
        ...textClause,
      },
    }))
      .select('_id')
      .lean();
    const matchedIds = new Set(matched.map((doc) => doc._id.toString()));
    matchingMediaIds = matchingMediaIds.filter((id) => matchedIds.has(id.toString()));
  }

  if (listen !== 'all') {
    const listenIndex = await loadViewerListenIndex(userId);
    matchingMediaIds = restrictIdList(matchingMediaIds, listen, listenIndex);
  }

  if (matchingMediaIds.length === 0) {
    return {
      media: [],
      topLocations: await computeTopLocations({ startDate }),
      meta: {
        count: 0,
        hiddenCount,
        processingTimeMs: Date.now() - startTime,
        supportersLimit,
        limited: true,
        offset: offset || 0,
      },
    };
  }

  const rankByLocalTips = Boolean(placeId && locationScopeRanksByLocalTips(scope));
  // All-time + location: prefer stored globalMediaAggregate unless ranking by local support
  const useStoredGlobalAggregate = placeId && !startDate && !rankByLocalTips;

  // Rank by tip volume within the filtered set (skip full bid scan when using stored aggregates)
  const mediaBidValues = {};
  if (!useStoredGlobalAggregate) {
    const rankBidQuery = {
      status: 'active',
      mediaId: { $in: toObjectIds(matchingMediaIds) },
    };
    if (startDate) {
      rankBidQuery.createdAt = { $gte: startDate };
    }
    if (rankByLocalTips) {
      rankBidQuery.bidderLocationAncestorIds = placeId;
    }

    const grouped = await Bid.aggregate([
      { $match: rankBidQuery },
      { $group: { _id: '$mediaId', total: { $sum: '$amount' } } },
    ]);
    for (const row of grouped) {
      const mediaId = row._id?.toString();
      if (!mediaId) continue;
      mediaBidValues[mediaId] = row.total;
    }
  }

  const chartLimit = effectiveChartLimit(limit);
  const startOffset = typeof offset === 'number' && offset > 0 ? offset : 0;

  const dateSort = chartSort === 'newest' || chartSort === 'oldest';
  let candidateIds;
  if (useStoredGlobalAggregate) {
    candidateIds = matchingMediaIds;
  } else {
    const idSet = new Set(Object.keys(mediaBidValues));
    if (placeId) {
      for (const id of matchingMediaIds) idSet.add(id);
    }
    candidateIds = [...idSet].filter((id) => placeId || (mediaBidValues[id] || 0) > 0);
  }

  let scopedBidIds = null;
  let mediaList;
  if (chartSort === 'most-tunebytes' && !dateSort) {
    if (rankByLocalTips) {
      const localBids = await Bid.find({
        status: 'active',
        mediaId: { $in: toObjectIds(candidateIds) },
        bidderLocationAncestorIds: placeId,
        ...(startDate ? { createdAt: { $gte: startDate } } : {}),
      }).select('_id').lean();
      scopedBidIds = localBids.map((bid) => bid._id);
    }
    const tuneByteTotals = await sumConfirmedTuneBytesByMediaId(candidateIds, {
      startDate: startDate || null,
      bidIds: scopedBidIds,
    });
    const recentReserve = !textClause && startOffset === 0
      ? Math.min(RECENT_TIPPED_RESERVE, chartLimit)
      : 0;
    let reservedRecentIds = [];
    if (recentReserve > 0) {
      const recentDocs = await Media.find(chartTunesFilter({
        playableOnly,
        extra: {
          _id: { $in: candidateIds },
          status: { $ne: 'vetoed' },
        },
      }))
        .select('_id')
        .sort({ createdAt: -1 })
        .limit(recentReserve)
        .lean();
      reservedRecentIds = recentDocs.map((doc) => doc._id.toString());
    }
    const recentIdSet = new Set(reservedRecentIds);
    const ranked = rankIdListByTuneBytes(
      candidateIds.filter((id) => !recentIdSet.has(String(id))),
      tuneByteTotals,
      {
        skip: startOffset,
        limit: Math.max(chartLimit - reservedRecentIds.length, 0),
        keepZero: Boolean(placeId) && !rankByLocalTips,
      }
    );
    const rankedIds = [...ranked.map((row) => row.mediaId), ...reservedRecentIds];
    const fetched = rankedIds.length
      ? await Media.find(chartTunesFilter({
        playableOnly,
        extra: {
          _id: { $in: rankedIds },
          status: { $ne: 'vetoed' },
        },
      }))
        .select(MEDIA_CHART_SELECT)
        .populate('globalMediaBidTopUser', USER_PUBLIC_SELECT)
        .populate('globalMediaAggregateTopUser', USER_PUBLIC_SELECT)
        .populate('addedBy', 'username profilePic uuid')
        .lean()
      : [];
    const order = new Map(rankedIds.map((id, index) => [String(id), index]));
    fetched.sort(
      (a, b) => (order.get(a._id.toString()) ?? 0) - (order.get(b._id.toString()) ?? 0)
    );
    mediaList = fetched.map((media) => {
      const id = media._id.toString();
      return {
        media,
        timePeriodBidValue: useStoredGlobalAggregate
          ? media.globalMediaAggregate || 0
          : mediaBidValues[id] || 0,
      };
    });
  } else if (dateSort || useStoredGlobalAggregate) {
    const pageFilter = chartTunesFilter({
      playableOnly,
      extra: {
        _id: { $in: candidateIds },
        status: { $ne: 'vetoed' },
      },
    });
    let fetched;
    if (dateSort) {
      const releaseIds = await mediaIdsByReleaseSort(pageFilter, chartSort, startOffset, chartLimit);
      fetched = releaseIds.length
        ? orderDocsByIds(
          await Media.find({ _id: { $in: releaseIds } })
            .select(MEDIA_CHART_SELECT)
            .populate('globalMediaBidTopUser', USER_PUBLIC_SELECT)
            .populate('globalMediaAggregateTopUser', USER_PUBLIC_SELECT)
            .populate('addedBy', 'username profilePic uuid')
            .lean(),
          releaseIds
        )
        : [];
    } else {
      fetched = await Media.find(pageFilter)
        .select(MEDIA_CHART_SELECT)
        .sort({ globalMediaAggregate: -1 })
        .skip(startOffset)
        .limit(chartLimit)
        .populate('globalMediaBidTopUser', USER_PUBLIC_SELECT)
        .populate('globalMediaAggregateTopUser', USER_PUBLIC_SELECT)
        .populate('addedBy', 'username profilePic uuid')
        .lean();
    }
    mediaList = fetched.map((media) => ({
      media,
      timePeriodBidValue: useStoredGlobalAggregate
        ? media.globalMediaAggregate || 0
        : mediaBidValues[media._id.toString()] || 0,
    }));
  } else {
    const recentReserve = startOffset === 0 ? Math.min(RECENT_TIPPED_RESERVE, chartLimit) : 0;
    let reservedRecentIds = [];
    if (recentReserve > 0) {
      const recentDocs = await Media.find(chartTunesFilter({
        playableOnly,
        extra: {
          _id: { $in: candidateIds },
          status: { $ne: 'vetoed' },
        },
      }))
        .select('_id')
        .sort({ createdAt: -1, globalMediaAggregate: -1 })
        .limit(recentReserve)
        .lean();
      reservedRecentIds = recentDocs.map((doc) => doc._id.toString());
    }
    const recentIdSet = new Set(reservedRecentIds);
    const topByTips = candidateIds
      .filter((id) => !recentIdSet.has(id))
      .sort((a, b) => {
        const byTips = (mediaBidValues[b] || 0) - (mediaBidValues[a] || 0);
        if (byTips !== 0) return byTips;
        // ObjectIds encode creation time, so equal tips keep the newer tune.
        return String(b).localeCompare(String(a));
      })
      .slice(startOffset, startOffset + Math.max(chartLimit - reservedRecentIds.length, 0));
    const rankedIds = [...topByTips, ...reservedRecentIds];

    const fetched = await Media.find(chartTunesFilter({
      playableOnly,
      extra: {
        _id: { $in: rankedIds },
        status: { $ne: 'vetoed' },
      },
    }))
      .select(MEDIA_CHART_SELECT)
      .populate('globalMediaBidTopUser', USER_PUBLIC_SELECT)
      .populate('globalMediaAggregateTopUser', USER_PUBLIC_SELECT)
      .populate('addedBy', 'username profilePic uuid')
      .lean();

    mediaList = fetched.map((media) => {
      const id = media._id.toString();
      return { media, timePeriodBidValue: mediaBidValues[id] || 0 };
    });
  }

  if (startOffset === 0 && allowsViewerRecentTips(listen)) {
    const viewerRecent = await fetchViewerRecentTippedMedia({
      userId,
      existingIds: mediaList.map((row) => row.media._id),
      startDate: startDate || undefined,
      playableOnly,
    });
    if (viewerRecent.length) {
      mediaList.push(...viewerRecent.map((media) => ({
        media,
        timePeriodBidValue: mediaBidValues[media._id.toString()] || media.globalMediaAggregate || 0,
      })));
    }
  }

  const periodTuneBytes = await sumConfirmedTuneBytesByMediaId(
    mediaList.map((row) => row.media._id),
    chartSort === 'most-tunebytes'
      ? { startDate: startDate || null, bidIds: scopedBidIds }
      : {}
  );
  mediaList = mediaList.map((row) => ({
    ...row,
    tuneBytesEarned: tuneBytesFor(periodTuneBytes, row.media._id),
  }));
  mediaList = sortAssembledChartRows(mediaList, chartSort);

  const pageMediaIds = mediaList.map((row) => row.media._id);
  // Origin-matched rows still show global tippers; supported-by shows local supporters
  const supportersByMedia = await loadTopSupportersByMedia(pageMediaIds, {
    supportersLimit,
    userId,
    locationPlaceId: rankByLocalTips ? placeId : null,
    startDate,
  });

  const chartMedia = mediaList.map(({ media, timePeriodBidValue, tuneBytesEarned }) => {
    const activeBids = supportersByMedia.get(media._id.toString()) || [];
    const playability = withPublicPlayability(
      media,
      sourcesToObject(media.sources),
      { authenticated: Boolean(userId) }
    );

    return {
      _id: media._id,
      id: media._id || media.uuid,
      uuid: media.uuid || media._id,
      slug: media.slug || null,
      title: media.title,
      artist: artistNameFromMedia(media),
      artists: Array.isArray(media.artist) ? media.artist : [],
      featuring: media.featuring || [],
      creatorDisplay: media.creatorDisplay,
      duration: media.duration,
      waveformPeaks: Array.isArray(media.waveformPeaks) && media.waveformPeaks.length
        ? media.waveformPeaks
        : undefined,
      coverArt: media.coverArt || DEFAULT_COVER_ART,
      sources: playability.sources,
      availablePlatforms: availablePlatformsFromSources(playability.sources),
      globalMediaAggregate: media.globalMediaAggregate || 0,
      partyMediaAggregate: timePeriodBidValue,
      timePeriodBidValue,
      totalBidValue: timePeriodBidValue,
      bids: activeBids,
      tags: media.tags || [],
      category: media.category || null,
      bpm: media.bpm ?? null,
      releaseDate: media.releaseDate || null,
      releaseYear: media.releaseYear ?? null,
      primaryLocation: media.primaryLocation || null,
      addedBy: media.addedBy,
      // Keep champion fallbacks even when slim period bids omit a tipper
      partyMediaBidTop: media.globalMediaBidTop || 0,
      partyMediaBidTopUser: media.globalMediaBidTopUser,
      partyMediaAggregateTop: media.globalMediaAggregateTop || 0,
      partyMediaAggregateTopUser: media.globalMediaAggregateTopUser,
      globalMediaBidTop: media.globalMediaBidTop || 0,
      globalMediaBidTopUser: media.globalMediaBidTopUser,
      globalMediaAggregateTop: media.globalMediaAggregateTop || 0,
      globalMediaAggregateTopUser: media.globalMediaAggregateTopUser,
      tuneBytesEarned: tuneBytesEarned || 0,
      status: 'active',
      ...chartMediaDateFields(media),
      queuedAt: media.createdAt || new Date(),
      playedAt: null,
      completedAt: null,
      vetoedAt: null,
      vetoedBy: null,
      contentType: media.contentType || 'music',
      contentForm: media.contentForm,
      rightsStatus: media.rightsStatus,
      rightsCleared: media.rightsCleared,
      ...playability,
    };
  });

  return {
    media: await stampViewerListen(chartMedia, userId),
    topLocations: await computeTopLocations({ startDate }),
    meta: {
      count: chartMedia.length,
      hiddenCount,
      processingTimeMs: Date.now() - startTime,
      supportersLimit,
      limited: true,
      offset: offset || 0,
    },
  };
}

module.exports = {
  GLOBAL_PARTY_TUNES_FILTER,
  MEDIA_CHART_SELECT,
  USER_PUBLIC_SELECT,
  DEFAULT_SUPPORTERS_LIMIT,
  DEFAULT_CHART_LIMIT,
  getPeriodStartDate,
  fetchAllTimeGlobalChart,
  fetchPeriodGlobalChart,
  computeTopLocations,
  loadTopSupportersByMedia,
  chartTunesFilter,
  chartTextSearchClause,
  andChartFilters,
  toObjectIds,
  hiddenCatalogCount,
  countHiddenCatalogTunes,
  sortAssembledChartRows,
};
