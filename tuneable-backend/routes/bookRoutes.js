const express = require('express');
const mongoose = require('mongoose');
const Media = require('../models/Media');
const Bid = require('../models/Bid');
const User = require('../models/User');
const Party = require('../models/Party');
const authMiddleware = require('../middleware/authMiddleware');
const optionalAuthMiddleware = require('../middleware/optionalAuthMiddleware');
const { firstIsbn } = require('../utils/isbn');
const { BOOK_CATALOG_QUERY } = require('../utils/mediaKinds');
const { toClientMedia } = require('../utils/mediaPlayability');
const { resolveBookCoverArt } = require('../utils/coverArtUtils');
const { searchOpenLibrary } = require('../services/openLibraryService');
const { searchGoogleBooks, isGoogleBooksEnabled } = require('../services/googleBooksService');
const { findOrCreateBook } = require('../services/bookAdapter');
const { buildBidLocationSnapshot } = require('../utils/locationUtils');
const {
  getPeriodStartDate,
  loadTopSupportersByMedia,
  computeTopLocations,
  DEFAULT_SUPPORTERS_LIMIT,
  toObjectIds,
} = require('../utils/globalPartyChart');
const {
  normalizeLocationScope,
  locationScopeIncludesOrigin,
  locationScopeIncludesTips,
  locationScopeRanksByLocalTips,
} = require('../utils/locationScope');
const { normalizeChartSort } = require('../utils/chartSort');
const {
  sumConfirmedTuneBytesByMediaId,
  tuneBytesFor,
  rankMediaByConfirmedTuneBytes,
  rankIdListByTuneBytes,
} = require('../utils/mediaTuneBytes');
const { stampViewerTipped } = require('../utils/viewerTipped');
const {
  normalizeListenState,
  loadViewerListenIndex,
  andListenFilter,
  restrictIdList,
  stampViewerListen,
} = require('../utils/listenState');

const router = express.Router();

function mapsToObject(value) {
  if (!value) return {};
  if (value instanceof Map) return Object.fromEntries(value);
  if (typeof value.toObject === 'function') return value.toObject();
  return { ...value };
}

function serializeBook(media) {
  if (!media) return media;
  const raw = typeof media.toObject === 'function' ? media.toObject() : { ...media };
  raw.sources = mapsToObject(raw.sources);
  raw.externalIds = mapsToObject(raw.externalIds);
  const authors = Array.isArray(raw.author)
    ? raw.author.map((a) => (typeof a === 'string' ? a : a?.name)).filter(Boolean)
    : [];
  raw.authors = authors;
  raw.creatorDisplay = raw.creatorDisplay || authors.join(', ');
  raw.coverArt = resolveBookCoverArt(raw.coverArt);
  return toClientMedia(raw);
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseLimit(value, fallback = 50, max = 200) {
  const n = parseInt(value, 10);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(n, max);
}

router.get('/discovery/open-library/search', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) {
      return res.status(400).json({ error: 'Search query must be at least 2 characters' });
    }
    const books = await searchOpenLibrary(q, { limit: req.query.limit });
    res.json({ source: 'openLibrary', books, count: books.length, query: q });
  } catch (error) {
    console.error('Open Library search failed:', error.message);
    res.status(502).json({ error: 'Open Library search failed' });
  }
});

router.get('/discovery/google-books/search', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) {
      return res.status(400).json({ error: 'Search query must be at least 2 characters' });
    }
    const result = await searchGoogleBooks(q, { limit: req.query.limit });
    if (result.disabled) {
      return res.json({
        source: 'googleBooks',
        disabled: true,
        books: [],
        count: 0,
        query: q,
        message: 'Google Books is not configured',
      });
    }
    res.json({
      source: 'googleBooks',
      disabled: false,
      books: result.books,
      count: result.books.length,
      query: q,
    });
  } catch (error) {
    console.error('Google Books search failed:', error.message);
    res.status(502).json({ error: 'Google Books search failed' });
  }
});

router.get('/discovery/status', (req, res) => {
  res.json({
    openLibrary: true,
    googleBooks: isGoogleBooksEnabled(),
  });
});

router.post('/import', authMiddleware, async (req, res) => {
  try {
    const payload = req.body || {};
    const result = await findOrCreateBook(payload, req.user._id);
    res.status(result.created ? 201 : 200).json({
      created: result.created,
      match: result.match,
      book: serializeBook(result.media),
    });
  } catch (error) {
    console.error('Book import failed:', error);
    res.status(error.status || 500).json({ error: error.message || 'Failed to import book' });
  }
});

router.get('/search', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) {
      return res.status(400).json({ error: 'Search query must be at least 2 characters' });
    }
    const limit = parseLimit(req.query.limit, 50);
    const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
    const isbn = firstIsbn(q);
    const rx = new RegExp(escapeRegex(q), 'i');
    const searchQuery = {
      ...BOOK_CATALOG_QUERY,
      $or: [
        ...(isbn ? [{ isbn }] : []),
        { title: rx },
        { description: rx },
        { 'author.name': rx },
        { creatorNames: rx },
        { publisher: rx },
        { tags: rx },
      ],
    };

    const total = await Media.countDocuments(searchQuery);
    const books = await Media.find(searchQuery)
      .sort({ globalMediaAggregate: -1, createdAt: -1 })
      .skip(offset)
      .limit(limit)
      .populate('addedBy', 'username')
      .lean();

    res.json({
      books: books.map(serializeBook),
      count: books.length,
      total,
      offset,
      hasMore: offset + books.length < total,
      query: q,
    });
  } catch (error) {
    console.error('Book catalog search failed:', error);
    res.status(500).json({ error: 'Failed to search books' });
  }
});

function originPlaceMatch(locationPlaceId) {
  return {
    $or: [
      { 'primaryLocation.placeId': locationPlaceId },
      { 'primaryLocation.ancestorIds': locationPlaceId },
    ],
  };
}

router.get('/chart', optionalAuthMiddleware, async (req, res) => {
  try {
    const limit = parseLimit(req.query.limit, 50);
    const timePeriod = req.query.timePeriod || req.query.timeRange || 'all-time';
    const locationPlaceId = typeof req.query.locationPlaceId === 'string'
      ? req.query.locationPlaceId.trim()
      : '';
    const locationScope = normalizeLocationScope(req.query.locationScope);
    const tag = typeof req.query.tag === 'string' ? req.query.tag.trim() : '';
    const startDate = getPeriodStartDate(timePeriod);
    const chartSort = normalizeChartSort(req.query.sortBy);
    const rankByTuneBytes = chartSort !== 'most-tipped';
    const listen = normalizeListenState(req.query.listen);
    const listenIndex = listen === 'all' ? null : await loadViewerListenIndex(req.user?._id);

    const query = andListenFilter({ ...BOOK_CATALOG_QUERY }, listen, listenIndex);
    if (tag) query.tags = new RegExp(escapeRegex(tag), 'i');

    let books = [];
    let tuneByteSumOptions = {};
    const rankByLocalTips = Boolean(
      locationPlaceId && locationScopeRanksByLocalTips(locationScope)
    );

    async function booksInIdOrder(rankedRows, extrasById = new Map()) {
      const ids = rankedRows.map((row) => row.mediaId || row.id);
      if (!ids.length) return [];
      const docs = await Media.find({ _id: { $in: toObjectIds(ids) } }).lean();
      const byId = new Map(docs.map((doc) => [doc._id.toString(), doc]));
      return ids.map((id) => {
        const key = id.toString();
        const doc = byId.get(key);
        if (!doc) return null;
        const extra = extrasById.get(key);
        return extra ? { ...doc, ...extra } : doc;
      }).filter(Boolean);
    }

    if (!startDate && !locationPlaceId) {
      if (rankByTuneBytes) {
        const ranked = await rankMediaByConfirmedTuneBytes({ mediaMatch: query, limit });
        books = await booksInIdOrder(ranked);
      } else {
        books = await Media.find(query)
          .sort({ globalMediaAggregate: -1, createdAt: -1 })
          .limit(limit)
          .lean();
      }
    } else {
      const catalogIds = await Media.find(query).distinct('_id');
      let filteredIds = catalogIds.map((id) => id.toString());

      if (locationPlaceId && catalogIds.length) {
        const includeTips = locationScopeIncludesTips(locationScope);
        const includeOrigin = locationScopeIncludesOrigin(locationScope);
        const idSet = new Set();

        if (includeTips) {
          const tipBidQuery = {
            status: 'active',
            mediaId: { $in: catalogIds },
            bidderLocationAncestorIds: locationPlaceId,
          };
          if (startDate) tipBidQuery.createdAt = { $gte: startDate };
          const tipMatchedIds = await Bid.distinct('mediaId', tipBidQuery);
          for (const id of tipMatchedIds) {
            if (id) idSet.add(id.toString());
          }
        }

        if (includeOrigin) {
          const originMatchedIds = await Media.find({
            ...query,
            ...originPlaceMatch(locationPlaceId),
          }).distinct('_id');
          for (const id of originMatchedIds) {
            if (id) idSet.add(id.toString());
          }
        }

        filteredIds = [...idSet];
      }

      filteredIds = restrictIdList(filteredIds, listen, listenIndex).map((id) => id.toString());

      const useStoredGlobalAggregate = Boolean(
        locationPlaceId && !startDate && !rankByLocalTips
      );

      if (!filteredIds.length) {
        books = [];
      } else if (rankByTuneBytes) {
        let bidIds = null;
        if (rankByLocalTips) {
          const localBids = await Bid.find({
            status: 'active',
            mediaId: { $in: toObjectIds(filteredIds) },
            bidderLocationAncestorIds: locationPlaceId,
            ...(startDate ? { createdAt: { $gte: startDate } } : {}),
          }).select('_id').lean();
          bidIds = localBids.map((bid) => bid._id);
        }
        tuneByteSumOptions = { startDate: startDate || null, bidIds };
        const totals = await sumConfirmedTuneBytesByMediaId(filteredIds, tuneByteSumOptions);
        const ranked = rankIdListByTuneBytes(filteredIds, totals, {
          limit,
          keepZero: Boolean(locationPlaceId) && !rankByLocalTips,
        });
        let periodTotals = new Map();
        if (startDate || rankByLocalTips) {
          const tipQuery = {
            status: 'active',
            mediaId: { $in: toObjectIds(ranked.map((row) => row.mediaId)) },
          };
          if (startDate) tipQuery.createdAt = { $gte: startDate };
          if (rankByLocalTips) tipQuery.bidderLocationAncestorIds = locationPlaceId;
          const tipRows = await Bid.aggregate([
            { $match: tipQuery },
            { $group: { _id: '$mediaId', periodTotal: { $sum: '$amount' } } },
          ]);
          periodTotals = new Map(tipRows.map((row) => [row._id.toString(), row.periodTotal || 0]));
        }
        const showPeriodTips = Boolean(startDate || rankByLocalTips);
        const extras = new Map(ranked.map((row) => {
          const periodTotal = periodTotals.get(row.mediaId) || 0;
          return [row.mediaId, showPeriodTips ? {
            periodTotal,
            timePeriodBidValue: periodTotal,
          } : {}];
        }));
        books = await booksInIdOrder(ranked, extras);
      } else if (useStoredGlobalAggregate) {
        books = await Media.find({ _id: { $in: toObjectIds(filteredIds) } })
          .sort({ globalMediaAggregate: -1, createdAt: -1 })
          .limit(limit)
          .lean();
      } else {
        const rankBidQuery = {
          status: 'active',
          mediaId: { $in: toObjectIds(filteredIds) },
        };
        if (startDate) rankBidQuery.createdAt = { $gte: startDate };
        if (rankByLocalTips) rankBidQuery.bidderLocationAncestorIds = locationPlaceId;

        const ranked = await Bid.aggregate([
          { $match: rankBidQuery },
          { $group: { _id: '$mediaId', periodTotal: { $sum: '$amount' } } },
        ]);
        const totals = new Map(ranked.map((row) => [row._id.toString(), row.periodTotal]));
        let rows = filteredIds.map((id) => ({ id, periodTotal: totals.get(id) || 0 }));
        if (!locationPlaceId || rankByLocalTips) {
          rows = rows.filter((row) => row.periodTotal > 0);
        }
        rows.sort((a, b) => b.periodTotal - a.periodTotal);
        rows = rows.slice(0, limit);

        const docs = await Media.find({ _id: { $in: toObjectIds(rows.map((row) => row.id)) } }).lean();
        const byId = new Map(docs.map((doc) => [doc._id.toString(), doc]));
        books = rows
          .map((row) => {
            const doc = byId.get(row.id);
            if (!doc) return null;
            return {
              ...doc,
              periodTotal: row.periodTotal,
              timePeriodBidValue: row.periodTotal,
            };
          })
          .filter(Boolean);
      }
    }

    const bookIds = books.map((book) => book._id).filter(Boolean);
    const [supportersByMedia, tuneBytesByMedia] = await Promise.all([
      loadTopSupportersByMedia(bookIds, {
        supportersLimit: DEFAULT_SUPPORTERS_LIMIT,
        userId: req.user?._id || null,
        startDate: startDate || null,
        locationPlaceId: rankByLocalTips ? locationPlaceId : null,
      }),
      sumConfirmedTuneBytesByMediaId(bookIds, tuneByteSumOptions),
    ]);

    const serializedBooks = await stampViewerListen(
      books.map((book) => serializeBook({
        ...book,
        bids: supportersByMedia.get(book._id.toString()) || [],
        tuneBytesEarned: tuneBytesFor(tuneBytesByMedia, book._id),
      })),
      req.user?._id || null
    );

    const topLocations = await computeTopLocations({ startDate });

    res.json({
      books: serializedBooks,
      count: books.length,
      timePeriod,
      locationPlaceId: locationPlaceId || null,
      locationScope: locationPlaceId ? locationScope : 'in',
      topLocations,
    });
  } catch (error) {
    console.error('Book chart failed:', error);
    res.status(500).json({ error: 'Failed to load books chart' });
  }
});

router.post('/:bookId/boost', authMiddleware, async (req, res) => {
  try {
    const { bookId } = req.params;
    const { amount, currentLocation } = req.body;
    const userId = req.user._id;

    if (!mongoose.isValidObjectId(bookId)) {
      return res.status(400).json({ error: 'Invalid book ID' });
    }
    if (!amount || amount <= 0) {
      return res.status(400).json({ error: 'Boost amount must be greater than 0' });
    }
    if (amount < 0.01) {
      return res.status(400).json({ error: 'Minimum bid is £0.01' });
    }

    const user = await User.findById(userId);
    if (!user) return res.status(404).json({ error: 'User not found' });

    const bidAmountPence = Math.round(amount * 100);
    if ((user.balance || 0) < bidAmountPence) {
      return res.status(400).json({
        error: 'Insufficient balance',
        required: amount,
        available: (user.balance || 0) / 100,
      });
    }

    const book = await Media.findOne({ _id: bookId, ...BOOK_CATALOG_QUERY });
    if (!book) return res.status(404).json({ error: 'Book not found' });

    const { assertWelcomeMediaSpend, sendPolicyError } = require('../utils/welcomeCreditPolicy');
    try {
      await assertWelcomeMediaSpend({ user, amountPence: bidAmountPence, media: book });
    } catch (policyErr) {
      if (sendPolicyError(res, policyErr)) return;
      throw policyErr;
    }

    const globalParty = await Party.getGlobalPartyForBid();
    if (!globalParty) {
      return res.status(500).json({ error: 'Global party not found' });
    }

    const userBalancePre = user.balance || 0;
    const mediaAggregatePre = book.globalMediaAggregate || 0;
    const userBidsPre = await Bid.find({ userId, status: 'active' }).lean();
    const userAggregatePre = userBidsPre.reduce((sum, b) => sum + (b.amount || 0), 0);

    const { peekWelcomeCreditApplied, persistWalletSpend } = require('../utils/welcomeCreditHelper');
    const bid = new Bid({
      userId,
      partyId: globalParty._id,
      mediaId: book._id,
      amount: bidAmountPence,
      welcomeCreditAppliedPence: peekWelcomeCreditApplied(user, bidAmountPence),
      bidScope: 'global',
      partyType: 'global',
      username: req.user.username,
      partyName: globalParty.name,
      mediaTitle: book.title,
      mediaArtist: book.author?.[0]?.name || '',
      mediaCoverArt: resolveBookCoverArt(book.coverArt),
      mediaContentType: book.contentType,
      mediaContentForm: book.contentForm,
      ...buildBidLocationSnapshot(user, currentLocation),
    });

    await bid.save();
    await Media.findByIdAndUpdate(book._id, { $addToSet: { bids: bid._id } });

    try {
      const tuneableLedgerService = require('../services/tuneableLedgerService');
      await tuneableLedgerService.createTipEntry({
        userId,
        mediaId: book._id,
        partyId: globalParty._id,
        bidId: bid._id,
        amount: bidAmountPence,
        userBalancePre,
        userAggregatePre,
        mediaAggregatePre,
        userTuneBytesPre: null,
        userTuneBytesPost: null,
        referenceTransactionId: bid._id,
        metadata: { bidScope: 'global', platform: 'book-boost' },
      });
    } catch (ledgerError) {
      console.error('Failed to create ledger entry for book boost:', ledgerError);
    }

    await persistWalletSpend(user, bidAmountPence, bid);

    try {
      const artistEscrowService = require('../services/artistEscrowService');
      artistEscrowService.allocateEscrowForBid(bid._id, book._id, bidAmountPence).catch((error) => {
        console.error('Failed to allocate escrow for book boost bid:', bid._id, error);
      });
    } catch (error) {
      console.error('Error setting up escrow allocation:', error);
    }

    try {
      const tuneBytesService = require('../services/tuneBytesService');
      tuneBytesService.awardTuneBytesForBid(bid._id).catch((error) => {
        console.error('Failed to calculate TuneBytes for bid:', bid._id, error);
      });
    } catch (error) {
      console.error('Error setting up TuneBytes calculation:', error);
    }

    const updatedBook = await Media.findById(bookId);
    const serialized = serializeBook(updatedBook || book);
    const totals = await Bid.aggregate([
      {
        $match: {
          mediaId: book._id,
          userId: new mongoose.Types.ObjectId(userId),
          status: 'active',
        },
      },
      { $group: { _id: null, total: { $sum: '$amount' } } },
    ]);
    serialized.viewerAggregatePence = totals[0]?.total || bidAmountPence;
    res.json({
      message: 'Book boosted successfully!',
      book: serialized,
      updatedBalance: user.balance,
    });
  } catch (error) {
    console.error('Error boosting book:', error);
    const { sendPolicyError } = require('../utils/welcomeCreditPolicy');
    if (sendPolicyError(res, error)) return;
    res.status(error.status || 500).json({ error: error.message || 'Failed to boost book' });
  }
});

router.get('/:bookId', optionalAuthMiddleware, async (req, res) => {
  try {
    const { bookId } = req.params;
    const resolved = await Media.findByIdentifier(bookId, { select: '_id' });
    if (!resolved) return res.status(404).json({ error: 'Book not found' });
    const book = await Media.findOne({ _id: resolved._id, ...BOOK_CATALOG_QUERY })
      .populate('addedBy', 'username profilePic uuid');
    if (!book) return res.status(404).json({ error: 'Book not found' });
    await Media.ensureSlug(book);
    const [stamped] = await stampViewerTipped([serializeBook(book)], req.user?._id || null);
    if (stamped && req.user?._id) {
      const totals = await Bid.aggregate([
        {
          $match: {
            mediaId: book._id,
            userId: new mongoose.Types.ObjectId(req.user._id),
            status: 'active',
          },
        },
        { $group: { _id: null, total: { $sum: '$amount' } } },
      ]);
      stamped.viewerAggregatePence = totals[0]?.total || 0;
    }
    res.json({ book: stamped });
  } catch (error) {
    console.error('Error loading book:', error);
    res.status(500).json({ error: 'Failed to load book' });
  }
});

module.exports = router;
