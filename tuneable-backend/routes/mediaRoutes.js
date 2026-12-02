const express = require('express');
const multer = require('multer');
const path = require('path');
const router = express.Router();
const Media = require('../models/Media');
const Comment = require('../models/Comment');
const {
  listTimelineMarks,
  createTimelineMark,
  deleteTimelineMark,
} = require('../utils/timelineMarks');
const Claim = require('../models/Claim');
const User = require('../models/User');
const authMiddleware = require('../middleware/authMiddleware');
const optionalAuthMiddleware = require('../middleware/optionalAuthMiddleware');
const { getBlockedUserIds, isBlockedBetween } = require('../utils/userBlocks');
const { isValidObjectId } = require('../utils/validators');
// const { transformResponse } = require('../utils/uuidTransform'); // Removed - using ObjectIds directly
// const { resolveId } = require('../utils/idResolver'); // Removed - using ObjectIds directly
const {
  createCoverArtUpload,
  getPublicUrl,
  filterUploadAudioFile,
  checkUploadAudioFile,
  MAX_AUDIO_UPLOAD_BYTES,
} = require('../utils/r2Upload');
const { buildReadableAudioKey, buildReadableCoverKey } = require('../utils/readableUploadKey');
const { toCreatorSubdocs } = require('../utils/creatorHelpers');
const notificationService = require('../services/notificationService');
const { normalizeLanguageInput } = require('../utils/language');
const { parseArtistString, formatCreatorDisplay } = require('../utils/artistParser');
const { getMediaCoverArt, DEFAULT_COVER_ART } = require('../utils/coverArtUtils');
const { buildMediaStoryCard, publicStoryCardUrl } = require('../services/storyCardService');
const { detectMediaKind, canonicalMediaPath, buildStoryCardCopy, creatorLabel } = require('../services/storyCardCopy');
const MetadataExtractor = require('../utils/metadataExtractor');
const {
  parseLibraryXmlContent,
  lookupTrackInLibrary,
  resolveBpmKey,
} = require('../utils/libraryXml');
const { canUploadMedia, canEditMedia, canDeleteMedia, isAdmin } = require('../utils/permissionHelpers');
const { getCanonicalTag, normalizeTagList, tagsMatch } = require('../utils/tagNormalizer');
const {
  applyTipChipsToMedia,
  normalizeElementList,
} = require('../utils/elementNormalizer');
const { enrichMediaWithPlayability, playabilityOptionsFromRequest } = require('../utils/mediaPlayability');
const { roundBpm } = require('../utils/bpm');
const { bitrateToKbps } = require('../utils/bitrate');
const {
  sumConfirmedTuneBytesByMediaId,
  tuneBytesFor,
  rankMediaByConfirmedTuneBytes,
} = require('../utils/mediaTuneBytes');
const {
  shouldClearRightsOnAttach,
  pendingRightsFields,
  clearedRightsFields,
  permittedRightsFields,
  applyRightsStatus,
  isValidRightsStatus,
  isVerifiedOriginalUpload,
  demoteUnclaimedOwners,
} = require('../utils/mediaRights');
const { parseLicenceChoice, stampLicence, musicTuneNeedsLicence } = require('../utils/mediaLicence');
const {
  parsePermittedPermission,
  permittedHistoryEntry,
  openPermittedRightsCase,
} = require('../utils/permittedUpload');
const {
  assertWithinUploadQuota,
  tryClaimFoundingSeat,
} = require('../utils/foundingCreators');
const {
  attachGearIdsToProductionStack,
  refreshGearStats,
  buildMediaGearQuery,
} = require('../services/gearService');
const { getRelatedPlaylistsForMedia } = require('../services/relatedMediaService');
const { stampViewerTipped } = require('../utils/viewerTipped');
const { normalizeIsrc } = require('../utils/mediaMatchUtils');
const { normalizeIsbn } = require('../utils/isbn');
const { parseReleaseDate } = require('../utils/releaseDateUtils');
const Gear = require('../models/Gear');
const { resolveDeletedSuccessor } = require('../services/mediaSlugHandoff');

function excludeDeletedMedia(query) {
  if (query.status?.$nin) {
    if (!query.status.$nin.includes('deleted')) query.status.$nin.push('deleted');
    return query;
  }
  if (query.status?.$ne && query.status.$ne !== 'deleted') {
    query.status = { $nin: [query.status.$ne, 'deleted'] };
    return query;
  }
  if (!query.status) query.status = { $ne: 'deleted' };
  return query;
}

router.use(optionalAuthMiddleware);

async function findMediaByParam(mediaId, options = {}) {
  return Media.findByIdentifier(mediaId, options);
}

/** Public reads: a deleted duplicate's uuid/slug opens the live recording. */
async function findPlayableMedia(mediaId) {
  let media = await findMediaByParam(mediaId);
  if (media?.status === 'deleted') {
    const successor = await resolveDeletedSuccessor(Media, media);
    if (successor?._id) media = await Media.findById(successor._id);
  }
  if (!media || media.status === 'deleted') return null;
  return media;
}

async function resolveMediaIdFromParam(mediaId) {
  const media = await Media.findByIdentifier(mediaId, { select: '_id' });
  return media?._id || null;
}

/**
 * Extract release year from releaseDate or use provided releaseYear
 * @param {Date|string|null} releaseDate - The release date
 * @param {number|null} releaseYear - The release year (if provided directly)
 * @returns {number|null} - The release year or null
 */
const extractReleaseYear = (releaseDate, releaseYear) => {
  // If releaseYear is provided directly, use it
  if (releaseYear && typeof releaseYear === 'number' && releaseYear >= 1900 && releaseYear <= 2100) {
    return releaseYear;
  }
  
  // Otherwise, extract from releaseDate
  if (releaseDate) {
    const date = releaseDate instanceof Date ? releaseDate : new Date(releaseDate);
    if (!isNaN(date.getTime())) {
      return date.getFullYear();
    }
  }
  
  return null;
};

const toPlainUserReference = (user) => {
  if (!user) return null;

  if (typeof user === 'string') {
    return {
      _id: user,
      username: null,
      email: null,
      profilePic: null,
      uuid: null
    };
  }

  if (user instanceof Date) {
    return null;
  }

  if (typeof user === 'object' && user !== null) {
    if (user._id || user.id || user.uuid) {
      const id = user._id || user.id || user.uuid;
      return {
        _id: id && id.toString ? id.toString() : id,
        username: user.username || null,
        email: user.email || null,
        profilePic: user.profilePic || null,
        uuid: user.uuid || null
      };
    }

    if (typeof user.toString === 'function') {
      return {
        _id: user.toString(),
        username: null,
        email: null,
        profilePic: null,
        uuid: null
      };
    }
  }

  return null;
};

const buildOwnershipResponse = (media) => {
  const owners = (media.mediaOwners || []).map(owner => {
    const userRef = toPlainUserReference(owner.userId);
    const verifiedByRef = toPlainUserReference(owner.verifiedBy);
    const addedByRef = toPlainUserReference(owner.addedBy);
    const lastUpdatedByRef = toPlainUserReference(owner.lastUpdatedBy);

    return {
      userId: userRef?._id || (owner.userId && owner.userId.toString ? owner.userId.toString() : owner.userId),
      ownershipPercentage: owner.percentage,
      role: owner.role,
      verified: owner.verified,
      verifiedAt: owner.verifiedAt,
      verifiedBy: verifiedByRef,
      verificationMethod: owner.verificationMethod || null,
      verificationNotes: owner.verificationNotes || null,
      verificationSource: owner.verificationSource || null,
      addedBy: addedByRef,
      addedAt: owner.addedAt || null,
      lastUpdatedAt: owner.lastUpdatedAt || null,
      lastUpdatedBy: lastUpdatedByRef,
      owner: userRef
    };
  });

  const history = (media.ownershipHistory || []).map(entry => ({
    action: entry.action,
    timestamp: entry.timestamp,
    actor: toPlainUserReference(entry.actor),
    summary: entry.note || null,
    diff: Array.isArray(entry.diff)
      ? entry.diff.map(diffEntry => ({
          field: diffEntry.field,
          from: diffEntry.from,
          to: diffEntry.to
        }))
      : []
  }));

  return { owners, history };
};

const parseArtistsPayload = (input) => {
  if (!input) return [];
  let parsed = input;
  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed);
    } catch (error) {
      console.warn('Unable to parse artists payload:', error.message);
      return [];
    }
  }
  if (!Array.isArray(parsed)) {
    return [];
  }

  return parsed
    .map(entry => {
      if (!entry) return null;
      const name = typeof entry.name === 'string' ? entry.name.trim() : '';
      if (!name) return null;
      return {
        name,
        userId: entry.userId || null,
        relationToNext: entry.relationToNext || null
      };
    })
    .filter(Boolean);
};

// Escapes user input for safe use inside a RegExp (prevents ReDoS / injection)
const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Enum allow-lists mirror the Media schema for productionStack
const PRODUCTION_STACK_ENUMS = {
  dawRole: ['primary', 'mix', 'master', 'collab'],
  pluginCategory: ['synth', 'sampler', 'drum_machine', 'fx', 'eq', 'compressor', 'reverb', 'delay', 'mastering', 'utility', 'other'],
  pluginRole: ['instrument', 'sound_design', 'mix', 'master', 'processing'],
  hardwareCategory: ['synth', 'drum_machine', 'sampler', 'controller', 'interface', 'outboard', 'monitor', 'mic', 'other'],
  hardwareRole: ['instrument', 'control', 'recording', 'monitoring', 'processing']
};

const AI_TOOL_CATEGORIES = ['generation', 'enhancement', 'mixing', 'mastering', 'composition', 'lyrics', 'other'];

// Parses AI tool entries from upload/edit payloads.
const parseAiTools = (input) => {
  if (!input) return [];
  let parsed = input;
  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed);
    } catch (error) {
      console.warn('Unable to parse aiTools payload:', error.message);
      return [];
    }
  }
  if (!Array.isArray(parsed)) return [];

  const cleanName = (v) => (typeof v === 'string' ? v.trim() : '');
  const cleanStr = (v) => {
    const s = typeof v === 'string' ? v.trim() : '';
    return s || undefined;
  };
  const inEnum = (v, list, fallback = 'other') => (list.includes(v) ? v : fallback);

  return parsed
    .map((tool) => {
      const name = cleanName(tool?.name);
      if (!name) return null;
      return {
        category: inEnum(tool.category, AI_TOOL_CATEGORIES),
        name,
        provider: cleanStr(tool.provider) || ''
      };
    })
    .filter(Boolean);
};

// Builds aiUsage with auto-derived disclosure (no manual dropdown).
const buildAiUsage = (aiUsed, aiTools, aiNotes) => {
  const used = aiUsed === 'true' || aiUsed === true;
  const tools = parseAiTools(aiTools);
  const notes = typeof aiNotes === 'string' ? aiNotes.trim() : '';
  let disclosure = 'none';
  if (used) {
    disclosure = tools.length > 0 ? 'full' : 'partial';
  }
  return {
    used,
    disclosure,
    tools,
    notes: notes || ''
  };
};

/** Collect unique gear ObjectIds from a production stack for stats refresh */
const collectGearIdsFromStack = (stack) => {
  const ids = new Set();
  if (!stack) return ids;
  ['daws', 'plugins', 'hardware'].forEach((key) => {
    (stack[key] || []).forEach((entry) => {
      if (entry?.gearId) ids.add(entry.gearId.toString());
    });
  });
  return ids;
};

const refreshGearStatsForStack = async (stack) => {
  const ids = collectGearIdsFromStack(stack);
  await Promise.all([...ids].map((id) => refreshGearStats(id)));
};

// Parses/normalizes the productionStack payload (daws, plugins, hardware).
// Accepts a JSON string or object; drops entries without a name and coerces
// invalid enum values to safe defaults so bad client input never 500s.
const parseProductionStack = (input) => {
  const empty = { daws: [], plugins: [], hardware: [] };
  if (!input) return empty;

  let parsed = input;
  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed);
    } catch (error) {
      console.warn('Unable to parse productionStack payload:', error.message);
      return empty;
    }
  }
  if (typeof parsed !== 'object' || Array.isArray(parsed)) {
    return empty;
  }

  const cleanName = (v) => (typeof v === 'string' ? v.trim() : '');
  const cleanStr = (v) => {
    const s = typeof v === 'string' ? v.trim() : '';
    return s || undefined;
  };
  const inEnum = (v, list, fallback = undefined) => (list.includes(v) ? v : fallback);

  const daws = Array.isArray(parsed.daws) ? parsed.daws : [];
  const plugins = Array.isArray(parsed.plugins) ? parsed.plugins : [];
  const hardware = Array.isArray(parsed.hardware) ? parsed.hardware : [];

  return {
    daws: daws
      .map(d => d && cleanName(d.name) ? {
        name: cleanName(d.name),
        version: cleanStr(d.version),
        role: inEnum(d.role, PRODUCTION_STACK_ENUMS.dawRole, null)
      } : null)
      .filter(Boolean),
    plugins: plugins
      .map(p => p && cleanName(p.name) ? {
        name: cleanName(p.name),
        manufacturer: cleanStr(p.manufacturer),
        category: inEnum(p.category, PRODUCTION_STACK_ENUMS.pluginCategory, 'other'),
        role: inEnum(p.role, PRODUCTION_STACK_ENUMS.pluginRole, null)
      } : null)
      .filter(Boolean),
    hardware: hardware
      .map(h => h && cleanName(h.name) ? {
        name: cleanName(h.name),
        manufacturer: cleanStr(h.manufacturer),
        category: inEnum(h.category, PRODUCTION_STACK_ENUMS.hardwareCategory, 'other'),
        role: inEnum(h.role, PRODUCTION_STACK_ENUMS.hardwareRole, null)
      } : null)
      .filter(Boolean)
  };
};

// Configure media upload
const coverArtUpload = createCoverArtUpload();

// Create a custom multer configuration that handles both files
const mixedUpload = multer({
  storage: multer.memoryStorage(),
  limits: { 
    fileSize: MAX_AUDIO_UPLOAD_BYTES,
    files: 3 // audio + cover art + optional library XML
  },
  fileFilter: (req, file, cb) => {
    if (file.fieldname === 'audioFile') {
      return filterUploadAudioFile(file, cb, 'Only MP3 or WAV files are allowed for audio');
    } else if (file.fieldname === 'coverArtFile') {
      // Only image files for cover art
      if (file.mimetype.startsWith('image/')) {
        return cb(null, true);
      } else {
        return cb(new Error('Only image files are allowed for cover art'));
      }
    } else if (file.fieldname === 'libraryXmlFile') {
      const ext = path.extname(file.originalname).toLowerCase();
      if (ext === '.xml' || file.mimetype === 'text/xml' || file.mimetype === 'application/xml') {
        return cb(null, true);
      }
      return cb(new Error('Only XML files are allowed for library metadata'));
    } else {
      return cb(new Error('Invalid field name'));
    }
  }
});

// Multer config for cover art upload only (for update endpoint)
const coverArtUploadSingle = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB max
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/')) {
      return cb(null, true);
    } else {
      return cb(new Error('Only image files are allowed for cover art'));
    }
  }
});

// Memory storage for attach-upload (needs buffer for manual R2 PutObject)
const attachAudioUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_AUDIO_UPLOAD_BYTES },
  fileFilter: (req, file, cb) => {
    if (file.fieldname === 'libraryXmlFile') {
      const ext = path.extname(file.originalname).toLowerCase();
      if (ext === '.xml' || file.mimetype === 'text/xml' || file.mimetype === 'application/xml') {
        return cb(null, true);
      }
      return cb(new Error('Only XML files are allowed for library metadata'));
    }

    return filterUploadAudioFile(file, cb);
  },
});

const libraryXmlUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ext === '.xml' || file.mimetype === 'text/xml' || file.mimetype === 'application/xml') {
      return cb(null, true);
    }
    return cb(new Error('Only XML library export files are allowed'));
  },
});

async function lookupLibraryMetadataFromUpload(libraryXmlFile, { filename, title, artist }) {
  if (!libraryXmlFile?.buffer?.length) return null;
  try {
    const parsed = await parseLibraryXmlContent(libraryXmlFile.buffer.toString('utf8'));
    return lookupTrackInLibrary(parsed.tracks, { filename, title, artist });
  } catch (error) {
    console.warn('Library XML lookup skipped:', error.message);
    return null;
  }
}

// @route   POST /api/media/library-xml/parse
// @desc    Parse Rekordbox or iTunes Library.xml for BPM/key enrichment
// @access  Private (verified creators and admins)
router.post('/library-xml/parse', authMiddleware, libraryXmlUpload.single('libraryXmlFile'), async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    if (!canUploadMedia(user)) {
      return res.status(403).json({ error: 'Only verified creators and admins can parse library XML' });
    }

    const xmlFile = req.file;
    if (!xmlFile?.buffer?.length) {
      return res.status(400).json({ error: 'libraryXmlFile is required' });
    }

    const parsed = await parseLibraryXmlContent(xmlFile.buffer.toString('utf8'));
    const tracks = parsed.tracks.map((track) => ({
      basename: track.basename,
      title: track.title,
      artist: track.artist,
      album: track.album,
      bpm: track.bpm,
      key: track.key,
      duration: track.duration,
      genre: track.genre,
    }));

    res.json({
      source: parsed.source,
      trackCount: parsed.trackCount,
      tracks,
      hasKeyData: tracks.some((track) => !!track.key),
      message: parsed.source === 'itunes'
        ? 'iTunes Library.xml provides BPM only (no musical key field).'
        : 'Rekordbox XML loaded — BPM and key available where analyzed.',
    });
  } catch (error) {
    console.error('Library XML parse error:', error);
    res.status(400).json({ error: error.message || 'Failed to parse library XML' });
  }
});

// @route   POST /api/media/library-xml/enrich/preview
// @desc    Preview BPM/key backfill from Rekordbox/iTunes XML against catalog media
// @access  Private (creators: own media; admins: full catalog with scope=all)
router.post('/library-xml/enrich/preview', authMiddleware, libraryXmlUpload.single('libraryXmlFile'), async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    if (!canUploadMedia(user)) {
      return res.status(403).json({ error: 'Only verified creators and admins can enrich library metadata' });
    }

    const xmlFile = req.file;
    if (!xmlFile?.buffer?.length) {
      return res.status(400).json({ error: 'libraryXmlFile is required' });
    }

    const scope = req.body.scope === 'all' ? 'all' : 'mine';
    const limit = req.body.limit ? parseInt(req.body.limit, 10) : 500;

    const {
      previewLibraryXmlEnrichment,
    } = require('../services/libraryXmlEnrichmentService');

    const preview = await previewLibraryXmlEnrichment(xmlFile.buffer.toString('utf8'), {
      user,
      scope,
      limit,
    });

    res.json(preview);
  } catch (error) {
    console.error('Library XML enrich preview error:', error);
    res.status(error.status || 500).json({ error: error.message || 'Failed to preview enrichment' });
  }
});

// @route   POST /api/media/library-xml/enrich/execute
// @desc    Apply BPM/key backfill to matched media (only fills empty fields)
// @access  Private (creators: own media; admins: any media)
router.post('/library-xml/enrich/execute', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    if (!canUploadMedia(user)) {
      return res.status(403).json({ error: 'Only verified creators and admins can enrich library metadata' });
    }

    const { updates } = req.body;
    const {
      executeLibraryXmlEnrichment,
    } = require('../services/libraryXmlEnrichmentService');

    const results = await executeLibraryXmlEnrichment(updates, { user });
    res.json(results);
  } catch (error) {
    console.error('Library XML enrich execute error:', error);
    res.status(error.status || 500).json({ error: error.message || 'Failed to apply enrichment' });
  }
});

// @route   POST /api/media/upload
// @desc    Upload media file (MP3 or WAV) - Creator/Admin only
// @access  Private (Verified creators and admins)
router.post('/upload', authMiddleware, mixedUpload.fields([
  { name: 'audioFile', maxCount: 1 },
  { name: 'coverArtFile', maxCount: 1 },
  { name: 'libraryXmlFile', maxCount: 1 },
]), async (req, res) => {
  try {
    const userId = req.user._id;
    
    // Check if user is a verified creator or admin
    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    
    if (!canUploadMedia(user)) {
      return res.status(403).json({ error: 'Only verified creators and admins can upload media' });
    }

    const { rightsConfirmed } = req.body;
    if (rightsConfirmed !== 'true' && rightsConfirmed !== true) {
      return res.status(400).json({ error: 'Rights confirmation is required' });
    }
    
    if (!req.files || !req.files.audioFile || req.files.audioFile.length === 0) {
      return res.status(400).json({ error: 'No audio file uploaded' });
    }
    
    const audioFile = req.files.audioFile[0];
    const coverArtFile = req.files.coverArtFile ? req.files.coverArtFile[0] : null;

    const audioCheck = checkUploadAudioFile(audioFile);
    if (audioCheck.error) {
      return res.status(400).json({ error: audioCheck.error });
    }
    const audioFormat = audioCheck.format;
    if (coverArtFile && coverArtFile.size > 5 * 1024 * 1024) {
      return res.status(400).json({ error: 'Cover art must be 5MB or smaller' });
    }
    
    console.log(`🎵 Processing upload: ${audioFile.originalname} (${audioFile.size} bytes)`);
    if (coverArtFile) {
      console.log(`🖼️ Cover art file: ${coverArtFile.originalname} (${coverArtFile.size} bytes)`);
    }

    // Founding creators have a cumulative upload allowance (tuneable via env).
    const isAdminPermittedUpload = isAdmin(user) && (
      req.body.rightsStatus === 'permitted'
    );
    let permission = null;
    if (isAdminPermittedUpload) {
      const parsed = parsePermittedPermission(req.body);
      if (parsed.error) {
        return res.status(400).json({ error: parsed.error });
      }
      permission = parsed.permission;
    } else {
      const quotaCheck = await assertWithinUploadQuota(user, audioFile.size);
      if (!quotaCheck.ok) {
        return res.status(quotaCheck.status).json({
          error: quotaCheck.error,
          usedBytes: quotaCheck.usedBytes,
          quotaBytes: quotaCheck.quotaBytes,
        });
      }
    }
    
    // Extract metadata from uploaded file
    let extractedMetadata = null;
    
    try {
      console.log('🔍 Extracting metadata from uploaded file...');
      extractedMetadata = await MetadataExtractor.extractFromBuffer(audioFile.buffer, audioFile.originalname);
      
      // Validate extracted metadata
      const validation = MetadataExtractor.validateMetadata(extractedMetadata);
      if (validation.warnings.length > 0) {
        console.log('⚠️ Metadata validation warnings:', validation.warnings);
      }
      
    } catch (metadataError) {
      console.error('❌ Metadata extraction failed:', metadataError.message);
      // Continue with manual metadata if extraction fails
    }
    
    // Extract metadata from request (user-provided, takes priority over extracted)
    const {
      title,
      artistName,
      album,
      genre,
      releaseDate,
      releaseYear,
      duration,
      explicit,
      tags,
      description,
      coverArt,
      language,
      aiUsed,
      aiTools,
      aiNotes,
      productionStack,
      bpm,
      key,
      isrc,
      upc,
      lyrics,
      composer,
      producer,
      label,
    } = req.body;

    // Resolve display metadata before upload so R2 keys are human-readable
    const parsedTags = typeof tags === 'string' ? normalizeTagList([tags]) : [];
    const finalTitle = title || extractedMetadata?.title || 'Untitled';
    const finalArtistName = artistName?.trim() || extractedMetadata?.artist || user.creatorProfile?.artistName || user.username;
    const providedArtists = parseArtistsPayload(req.body.artists);
    const finalAlbum = album || extractedMetadata?.album || null;
    const finalGenres = genre ? [genre] : (extractedMetadata?.genres || []);
    const finalDuration = duration ? parseInt(duration) : (extractedMetadata?.duration || null);
    const finalExplicit = explicit === 'true' || explicit === true || extractedMetadata?.explicit || false;
    const finalCoverArt = coverArt || null;

    if (!finalTitle) {
      return res.status(400).json({ error: 'Title is required' });
    }

    // Upload audio file to R2 with artist-title key
    let fileUrl;
    try {
      console.log('📤 Uploading audio file to R2...');
      const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');
      const s3Client = new S3Client({
        region: 'auto',
        endpoint: process.env.R2_ENDPOINT,
        credentials: {
          accessKeyId: process.env.R2_ACCESS_KEY_ID,
          secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
        },
      });

      const audioKey = buildReadableAudioKey({
        title: finalTitle,
        artist: finalArtistName,
        ext: audioFormat.ext,
        fallbackBasename: path.basename(audioFile.originalname, path.extname(audioFile.originalname)),
      });

      const audioCommand = new PutObjectCommand({
        Bucket: process.env.R2_BUCKET_NAME,
        Key: audioKey,
        Body: audioFile.buffer,
        ContentType: audioFormat.contentType,
        ContentDisposition: 'inline',
        ACL: 'public-read',
        CacheControl: 'public, max-age=31536000'
      });

      await s3Client.send(audioCommand);
      fileUrl = getPublicUrl(audioKey);
      console.log(`✅ Audio file uploaded to R2: ${fileUrl}`);
    } catch (uploadError) {
      console.error('❌ Error uploading audio file to R2:', uploadError.message);
      return res.status(500).json({ error: 'Failed to upload audio file' });
    }
    
    // Map extracted metadata to Media model format
    const mappedMetadata = extractedMetadata ? 
      MetadataExtractor.mapToMediaModel(extractedMetadata, userId) : {};

    const libraryXmlFile = req.files?.libraryXmlFile?.[0] || null;
    const libraryMatch = await lookupLibraryMetadataFromUpload(libraryXmlFile, {
      filename: audioFile.originalname,
      title: finalTitle,
      artist: finalArtistName,
    });
    const resolvedMeta = resolveBpmKey({
      bodyBpm: bpm,
      bodyKey: key,
      libraryMatch,
      extracted: extractedMetadata,
    });
    const finalIsrc = normalizeIsrc(isrc || mappedMetadata.isrc);
    const finalUpc = upc || mappedMetadata.upc || null;
    const finalLyrics = lyrics || mappedMetadata.lyrics || null;
    const finalComposer = composer
      ? [{ name: composer, userId: null, verified: false }]
      : (mappedMetadata.composer || []);
    const finalProducer = producer
      ? [{ name: producer, userId: null, verified: false }]
      : (mappedMetadata.producer || []);
    const finalLabel = label
      ? [{ name: label, labelId: null, verified: false }]
      : (mappedMetadata.label || []);
    
    const userIdString = userId?.toString();
    
    // Parse artists from payload or fallback to string parsing
    let artistArray = [];
    let featuringArray = [];
    
    if (providedArtists.length > 0) {
      artistArray = providedArtists.map((artist, index) => ({
        name: artist.name,
        userId: artist.userId || null,
        relationToNext: index === providedArtists.length - 1 ? null : (artist.relationToNext || null),
        verified: artist.userId && userIdString ? artist.userId.toString() === userIdString : false
      }));
    } else {
      // Parse artist string if it contains "ft.", "feat.", "&", "and", etc.
      const parsedArtist = parseArtistString(finalArtistName);
      
      // Build artist and featuring arrays from parsed data
      artistArray = parsedArtist.artists.map((name, index) => ({
        name: name.trim(),
        userId: name.trim() === user.creatorProfile?.artistName || name.trim() === user.username ? userId : null,
        relationToNext: index === parsedArtist.artists.length - 1 ? null : null,
        verified: name.trim() === user.creatorProfile?.artistName || name.trim() === user.username
      }));
      
      featuringArray = parsedArtist.featuring.map(name => ({
        name: name.trim(),
        userId: null,
        verified: false
      }));
    }
    
    // Generate creatorDisplay from parsed arrays
    const creatorDisplay = formatCreatorDisplay(artistArray, featuringArray);
    
    const parsedProductionStack = parseProductionStack(productionStack);
    const stackWithGear = await attachGearIdsToProductionStack(parsedProductionStack, {
      createIfMissing: true,
    });
    
    // Process release date and year
    const finalReleaseDate = releaseDate ? new Date(releaseDate) : (mappedMetadata.releaseDate || null);
    const finalReleaseYear = extractReleaseYear(finalReleaseDate, releaseYear ? parseInt(releaseYear) : null);
    
    // The uploader's home is not the artist's home on a permitted upload.
    const useUploaderLocation = !isAdminPermittedUpload
      && user.homeLocation && Object.keys(user.homeLocation).length > 0;
    const useUploaderSecondaryLocation = !isAdminPermittedUpload
      && user.secondaryLocation && Object.keys(user.secondaryLocation).length > 0;

    let uploadLicence = null;
    if (!isAdminPermittedUpload) {
      const parsedLicence = parseLicenceChoice(req.body.licence);
      if (parsedLicence.error) {
        return res.status(400).json({ error: parsedLicence.error });
      }
      uploadLicence = stampLicence(parsedLicence.licence, userId);
    }

    let waveformPeaks = null;
    try {
      const { scanWaveformPeaks } = require('../utils/waveformScan');
      waveformPeaks = await scanWaveformPeaks(audioFile.buffer, audioFile.originalname);
    } catch (scanError) {
      console.warn('waveform scan failed:', scanError.message);
    }

    // Create Media entry with extracted and manual metadata
    const media = new Media({
      // Basic information (user input takes priority)
      title: finalTitle,
      album: finalAlbum,
      releaseDate: finalReleaseDate,
      releaseYear: finalReleaseYear,
      
      // Location fields - auto-populate from user's locations if present
      primaryLocation: useUploaderLocation ? { ...user.homeLocation } : undefined,
      secondaryLocation: useUploaderSecondaryLocation ? { ...user.secondaryLocation } : undefined,
      locationSource: useUploaderLocation ? 'uploader' : undefined,
      
      // Creators (parsed from artist string or use extracted metadata)
      artist: artistArray.length > 0 ? artistArray : (mappedMetadata.artist || toCreatorSubdocs([{
        name: finalArtistName,
        userId: userId,
        verified: true
      }])),
      featuring: featuringArray.length > 0 ? featuringArray : (mappedMetadata.featuring || []),
      
      // Additional creators from metadata
      producer: finalProducer,
      songwriter: mappedMetadata.songwriter || [],
      composer: finalComposer,
      label: finalLabel,
      
      // Display field for UI
      creatorDisplay: creatorDisplay,
      
      // Technical metadata
      duration: finalDuration,
      bitrate: mappedMetadata.bitrate || null,
      sampleRate: mappedMetadata.sampleRate || null,
      explicit: finalExplicit,
      
      // Advanced metadata
      bpm: resolvedMeta.bpm,
      key: resolvedMeta.key,
      isrc: finalIsrc,
      upc: finalUpc,
      lyrics: finalLyrics,
      
      // Content classification
      genres: finalGenres,
      language: normalizeLanguageInput(language || mappedMetadata.language || 'en'),
      tags: parsedTags,
      description: description || '',
      coverArt: finalCoverArt,
      category: 'music', // Auto-assign 'music' category for creator uploads
      
      // Note: trackNumber, discNumber, and publisher fields don't exist in Media model
      encodedBy: mappedMetadata.encodedBy || null,
      comment: mappedMetadata.comment || null,
      
      // File information
      sources: { upload: fileUrl },
      contentType: ['music'],
      contentForm: ['tune'],
      mediaType: [audioFormat.mediaType],
      fileSize: audioFile.size,
      ...(waveformPeaks ? { waveformPeaks } : {}),
      
      // System fields
      addedBy: userId,
      uploadedAt: new Date(),
      
      // AI Usage fields (disclosure auto-derived from used + tools)
      aiUsage: buildAiUsage(aiUsed, aiTools, aiNotes),

      // Production equipment / gear (structured)
      productionStack: stackWithGear,

      // Rights attestation from the upload form (rightsConfirmed) is stored as
      // rightsConfirmedBy / rightsConfirmedAt. Creator self-upload is cleared.
      // Admins can mark permitted (off-platform permission, artist not on
      // Tuneable yet) — playable, but not stamped as the admin's own work.
      ...(isAdminPermittedUpload
        ? permittedRightsFields(userId)
        : {
            rightsCleared: true,
            rightsStatus: 'cleared',
            rightsConfirmedBy: userId,
            rightsConfirmedAt: new Date(),
            licence: uploadLicence,
          }),
      
      // Auto-assign ownership to uploader unless this is an admin permitted upload
      ...(isAdminPermittedUpload
        ? { ownershipHistory: [permittedHistoryEntry(permission, userId)] }
        : {}),

      mediaOwners: isAdminPermittedUpload
        ? []
        : [{
            userId: userId,
            percentage: 100,
            role: 'creator',
            verified: true,
            verifiedAt: new Date(),
            verifiedBy: userId,
            verificationMethod: 'Self-upload',
            verificationNotes: null,
            verificationSource: 'upload',
            addedBy: userId,
            addedAt: new Date(),
            lastUpdatedAt: new Date(),
            lastUpdatedBy: userId
          }]
    });
    
    await media.save();
    await notificationService.notifyNewlyLinkedMediaUsers({
      media,
      previousCreators: [],
      actorId: userId,
    });
    await refreshGearStatsForStack(media.productionStack);

    const rightsCase = permission
      ? await openPermittedRightsCase(media, permission, userId)
      : null;

    // First qualifying original upload claims a Founding Creator seat (cap 1111).
    let foundingClaim = null;
    if (isVerifiedOriginalUpload(media)) {
      try {
        foundingClaim = await tryClaimFoundingSeat(userId, { reason: 'original_upload' });
      } catch (foundingErr) {
        console.error('Founding seat claim failed (upload still saved):', foundingErr.message);
      }
    }
    
    // Process cover art file if provided
    if (coverArtFile) {
      try {
        console.log('🖼️ Processing cover art file...');
        
        // Upload cover art to R2 manually
        const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');
        const s3Client = new S3Client({
          region: 'auto',
          endpoint: process.env.R2_ENDPOINT,
          credentials: {
            accessKeyId: process.env.R2_ACCESS_KEY_ID,
            secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
          },
        });
        
        const coverArtKey = buildReadableCoverKey({
          title: finalTitle,
          artist: finalArtistName,
          ext: path.extname(coverArtFile.originalname) || '.jpg',
          uuid: media.uuid,
        });

        const coverArtCommand = new PutObjectCommand({
          Bucket: process.env.R2_BUCKET_NAME,
          Key: coverArtKey,
          Body: coverArtFile.buffer,
          ContentType: coverArtFile.mimetype,
          ACL: 'public-read',
          CacheControl: 'public, max-age=31536000'
        });
        
        await s3Client.send(coverArtCommand);
        const coverArtUrl = getPublicUrl(coverArtKey);
        
        // Update media with cover art URL
        media.coverArt = coverArtUrl;
        await media.save();
        console.log(`✅ Cover art saved: ${coverArtUrl}`);
      } catch (coverArtError) {
        console.error('❌ Error processing cover art file:', coverArtError.message);
        // Continue without cover art - don't fail the upload
      }
    }
    // Process artwork if found in extracted metadata (fallback)
    else if (extractedMetadata && extractedMetadata.artwork && extractedMetadata.artwork.length > 0) {
      try {
        console.log('🖼️ Processing extracted artwork...');
        const artworkUrl = await MetadataExtractor.processArtwork(extractedMetadata.artwork, media._id.toString());
        
        if (artworkUrl) {
          // Update media with artwork URL
          media.coverArt = artworkUrl;
          await media.save();
          console.log(`✅ Artwork saved: ${artworkUrl}`);
        }
      } catch (artworkError) {
        console.error('❌ Error processing artwork:', artworkError.message);
        // Continue without artwork - don't fail the upload
      }
    }
    
    // Set default cover art if none was provided or extracted
    if (!media.coverArt) {
      media.coverArt = DEFAULT_COVER_ART;
      await media.save();
      console.log('✅ Set default cover art for media');
    }
    
    if (permission) {
      console.log(`✅ Admin ${user.username} uploaded permitted track for ${permission.fromName}: ${finalTitle} (${media.uuid})`);
    } else {
      console.log(`✅ Creator ${user.username} uploaded: ${finalTitle} (${media.uuid})`);
    }
    
    res.status(201).json({
      message: 'Media uploaded successfully',
      media: {
        uuid: media.uuid,
        _id: media._id,
        title: media.title,
        artist: media.artist,
        coverArt: media.coverArt,
        sources: media.sources,
        rightsStatus: media.rightsStatus,
      },
      rightsCaseId: rightsCase ? rightsCase._id : null,
      foundingCreator: foundingClaim ? {
        status: foundingClaim.status,
        seatNumber: foundingClaim.seatNumber || null,
      } : null,
    });
    
  } catch (error) {
    console.error('Error uploading media:', error);
    res.status(500).json({ error: 'Failed to upload media', details: error.message });
  }
});

// @route   POST /api/media/:mediaId/attach-upload
// @desc    Add or replace the MP3/WAV on existing media (e.g. a YouTube-only catalog entry)
// @access  Private (admin or media editor, with rights confirmation)
router.post('/:mediaId/attach-upload', authMiddleware, attachAudioUpload.fields([
  { name: 'audioFile', maxCount: 1 },
  { name: 'libraryXmlFile', maxCount: 1 },
]), async (req, res) => {
  try {
    const { mediaId } = req.params;
    const userId = req.user._id;
    const user = req.user;
    const {
      rightsConfirmed,
      uploaderRole = 'owner',
      rightsDisclaimer,
      replaceExisting,
      bpm,
      key,
      rightsStatus: requestedRightsStatus,
    } = req.body;

    if (rightsConfirmed !== 'true' && rightsConfirmed !== true) {
      return res.status(400).json({ error: 'Rights confirmation is required' });
    }

    const audioFile = req.files?.audioFile?.[0];
    if (!audioFile) {
      return res.status(400).json({ error: 'MP3 or WAV audio file is required' });
    }
    if (!audioFile.buffer?.length) {
      return res.status(400).json({ error: 'Uploaded audio file is empty' });
    }
    const audioCheck = checkUploadAudioFile(audioFile);
    if (audioCheck.error) {
      return res.status(400).json({ error: audioCheck.error });
    }
    const audioFormat = audioCheck.format;

    const adminPermitted = isAdmin(user) && requestedRightsStatus === 'permitted';
    let permission = null;
    if (adminPermitted) {
      const parsed = parsePermittedPermission(req.body);
      if (parsed.error) {
        return res.status(400).json({ error: parsed.error });
      }
      permission = parsed.permission;
    }

    const fullUser = adminPermitted ? null : await User.findById(userId);
    if (fullUser) {
      const quotaCheck = await assertWithinUploadQuota(fullUser, audioFile.size);
      if (!quotaCheck.ok) {
        return res.status(quotaCheck.status).json({
          error: quotaCheck.error,
          usedBytes: quotaCheck.usedBytes,
          quotaBytes: quotaCheck.quotaBytes,
        });
      }
    }

    console.log(`🎵 attach-upload: ${audioFile.originalname} (${audioFile.size} bytes)`);

    let media = await findMediaByParam(mediaId);
    if (!media) {
      return res.status(404).json({ error: 'Media not found' });
    }

    const canAttach = isAdmin(user) || canEditMedia(user, media);
    if (!canAttach) {
      return res.status(403).json({ error: 'Not authorized to add audio to this media' });
    }

    const hasExistingUpload = !!(media.sources?.get?.('upload') || media.sources?.upload);
    const allowReplace = replaceExisting === 'true' || replaceExisting === true;
    if (hasExistingUpload && !allowReplace) {
      return res.status(409).json({ error: 'This media already has an uploaded audio file' });
    }

    let fileUrl;
    try {
      const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');
      const s3Client = new S3Client({
        region: 'auto',
        endpoint: process.env.R2_ENDPOINT,
        credentials: {
          accessKeyId: process.env.R2_ACCESS_KEY_ID,
          secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
        },
      });

      const audioKey = buildReadableAudioKey({
        title: media.title,
        artist: media.artist,
        ext: audioFormat.ext,
        uuid: media.uuid || media._id.toString(),
        fallbackBasename: path.basename(audioFile.originalname, path.extname(audioFile.originalname)),
      });

      await s3Client.send(new PutObjectCommand({
        Bucket: process.env.R2_BUCKET_NAME,
        Key: audioKey,
        Body: audioFile.buffer,
        ContentType: audioFormat.contentType,
        ContentDisposition: 'inline',
        ACL: 'public-read',
        CacheControl: 'public, max-age=31536000',
      }));

      fileUrl = getPublicUrl(audioKey);
    } catch (uploadError) {
      console.error('attach-upload R2 error:', uploadError);
      return res.status(500).json({ error: 'Failed to upload audio file' });
    }

    const isThirdParty = uploaderRole === 'third_party';
    const clearRights = adminPermitted
      ? false
      : shouldClearRightsOnAttach({
          uploaderRole,
          isAdminUser: isAdmin(user),
          existingOwner: media.mediaOwners?.find(
            (o) => o.userId && o.userId.toString() === userId.toString()
          ) || null,
        });
    const verificationMethod = isThirdParty ? 'third_party_claim' : 'attach_upload';
    const verificationNotes = isThirdParty
      ? (rightsDisclaimer || 'Third-party upload with rights disclaimer')
      : (clearRights
        ? 'Audio attached to existing catalog entry'
        : 'Operator attach — rights pending artist claim');
    const previousRightsStatus = media.rightsStatus || null;

    if (!media.sources || typeof media.sources.set !== 'function') {
      media.sources = new Map(Object.entries(media.sources || {}));
    }
    media.sources.set('upload', fileUrl);
    media.fileSize = audioFile.size;
    try {
      const { scanWaveformPeaks } = require('../utils/waveformScan');
      const scannedPeaks = await scanWaveformPeaks(audioFile.buffer, audioFile.originalname);
      if (scannedPeaks) media.waveformPeaks = scannedPeaks;
    } catch (scanError) {
      console.warn('waveform scan failed:', scanError.message);
    }
    Object.assign(
      media,
      adminPermitted
        ? permittedRightsFields(userId)
        : (clearRights ? clearedRightsFields(userId) : pendingRightsFields(userId, isAdmin(user) ? 'operator_attach' : null))
    );
    const otherUploadType = audioFormat.mediaType === 'wav' ? 'mp3' : 'wav';
    media.mediaType = [
      ...(media.mediaType || []).filter((t) => t !== otherUploadType && t !== audioFormat.mediaType),
      audioFormat.mediaType,
    ];

    const existingOwner = media.mediaOwners?.find(
      (o) => o.userId && o.userId.toString() === userId.toString()
    );
    if (adminPermitted) {
      demoteUnclaimedOwners(media);
      media.ownershipHistory = media.ownershipHistory || [];
      media.ownershipHistory.push(permittedHistoryEntry(permission, userId, previousRightsStatus));
    } else if (!existingOwner) {
      media.mediaOwners = media.mediaOwners || [];
      media.mediaOwners.push({
        userId,
        percentage: clearRights && !isThirdParty ? 100 : 0,
        role: clearRights && !isThirdParty ? 'creator' : (isThirdParty ? 'contributor' : 'aux'),
        verified: Boolean(clearRights && !isThirdParty),
        verifiedAt: clearRights && !isThirdParty ? new Date() : null,
        verifiedBy: clearRights && !isThirdParty ? userId : null,
        verificationMethod: clearRights ? 'Self-upload' : verificationMethod,
        verificationNotes,
        verificationSource: clearRights ? 'upload' : 'operator_attach',
        addedBy: userId,
        addedAt: new Date(),
        lastUpdatedAt: new Date(),
        lastUpdatedBy: userId,
      });
    } else if (clearRights && !isThirdParty) {
      existingOwner.verified = true;
      existingOwner.verifiedAt = new Date();
      existingOwner.verifiedBy = userId;
      existingOwner.verificationMethod = 'Self-upload';
      existingOwner.verificationSource = 'upload';
      if (!existingOwner.percentage || existingOwner.percentage <= 0) {
        existingOwner.percentage = 100;
      }
      existingOwner.lastUpdatedAt = new Date();
      existingOwner.lastUpdatedBy = userId;
    }

    if (audioFile.buffer) {
      try {
        const extracted = await MetadataExtractor.extractFromBuffer(audioFile.buffer, audioFile.originalname);
        const libraryXmlFile = req.files?.libraryXmlFile?.[0] || null;
        const libraryMatch = await lookupLibraryMetadataFromUpload(libraryXmlFile, {
          filename: audioFile.originalname,
          title: media.title,
          artist: media.artist?.[0]?.name || '',
        });
        const resolvedMeta = resolveBpmKey({
          bodyBpm: bpm,
          bodyKey: key,
          libraryMatch,
          extracted,
        });

        if (extracted?.duration && !media.duration) {
          media.duration = extracted.duration;
        }
        if (resolvedMeta.bpm && !media.bpm) {
          media.bpm = resolvedMeta.bpm;
        }
        if (resolvedMeta.key && !media.key) {
          media.key = resolvedMeta.key;
        }
        if (extracted?.bitrate && !media.bitrate) {
          media.bitrate = extracted.bitrate;
        }
        if (extracted?.sampleRate && !media.sampleRate) {
          media.sampleRate = extracted.sampleRate;
        }
      } catch (metaErr) {
        console.warn('attach-upload metadata extraction skipped:', metaErr.message);
      }
    }

    await media.save();

    const rightsCase = permission
      ? await openPermittedRightsCase(media, permission, userId)
      : null;

    let foundingClaim = null;
    if (isVerifiedOriginalUpload(media)) {
      try {
        foundingClaim = await tryClaimFoundingSeat(userId, { reason: 'attach_upload' });
      } catch (foundingErr) {
        console.error('Founding seat claim failed (attach still saved):', foundingErr.message);
      }
    }

    const sourcesObj = {};
    media.sources.forEach((value, key) => {
      sourcesObj[key] = value;
    });

    console.log(`✅ Attached upload to media "${media.title}" (${media.uuid}) by ${user.username}`);

    res.json({
      message: clearRights
        ? 'Audio attached successfully — media is now playable'
        : (adminPermitted
          ? 'Audio attached as permitted — playable, tips held until the artist claims it'
          : 'Audio attached — listing stays catalog-only until a rights holder claims it'),
      media: {
        _id: media._id,
        uuid: media.uuid,
        title: media.title,
        sources: sourcesObj,
        rightsCleared: media.rightsCleared,
        ...enrichMediaWithPlayability({ ...media.toObject(), sources: sourcesObj }, playabilityOptionsFromRequest(req)),
      },
      rightsCaseId: rightsCase ? rightsCase._id : null,
      foundingCreator: foundingClaim ? {
        status: foundingClaim.status,
        seatNumber: foundingClaim.seatNumber || null,
      } : null,
    });
  } catch (error) {
    console.error('Error attaching upload:', error);
    res.status(500).json({ error: 'Failed to attach upload', details: error.message });
  }
});

// @route   GET /api/media
// @desc    Get all media with pagination and filtering
// @access  Public
router.get('/', async (req, res) => {
  try {
    const { 
      page = 1, 
      limit = 20, 
      sortBy = 'globalMediaAggregate',
      sortOrder = 'desc',
      genre,
      creator,
      search,
      gear,
      gearType, // optional: 'daw' | 'plugin' | 'hardware' to scope the gear match
      gearSlug, // optional: canonical catalog slug (preferred over gear name)
    } = req.query;

    const skip = (parseInt(page) - 1) * parseInt(limit);
    
    // Build query
    const query = { contentType: { $in: ['music'] } };
    
    if (genre) {
      query.genres = { $in: [genre] };
    }
    
    if (creator) {
      query.creatorNames = { $regex: creator, $options: 'i' };
    }
    
    if (search) {
      query.$or = [
        { title: { $regex: search, $options: 'i' } },
        { 'artist.name': { $regex: search, $options: 'i' } },
        { creatorNames: { $regex: search, $options: 'i' } }
      ];
    }

    // Filter by production gear — prefer catalog slug, else name match on productionStack
    if (gearSlug && typeof gearSlug === 'string' && gearSlug.trim()) {
      const gearDoc = await Gear.findBySlug(gearSlug.trim());
      if (gearDoc) {
        const gearQuery = buildMediaGearQuery(gearDoc);
        if (gearQuery.$or) {
          query.$and = [...(query.$and || []), { $or: gearQuery.$or }];
        }
        if (gearQuery.status) {
          query.status = gearQuery.status;
        }
      } else {
        query._id = { $in: [] };
      }
    } else if (gear && typeof gear === 'string' && gear.trim()) {
      const gearRegex = new RegExp(`^${escapeRegex(gear.trim())}$`, 'i');
      const typeToPath = {
        daw: 'productionStack.daws.name',
        plugin: 'productionStack.plugins.name',
        hardware: 'productionStack.hardware.name'
      };
      const scopedPath = typeToPath[gearType];
      if (scopedPath) {
        query[scopedPath] = gearRegex;
      } else {
        query.$and = [
          ...(query.$and || []),
          {
            $or: [
              { 'productionStack.daws.name': gearRegex },
              { 'productionStack.plugins.name': gearRegex },
              { 'productionStack.hardware.name': gearRegex }
            ]
          }
        ];
      }
    }

    // Build sort object
    const sortObj = {};
    sortObj[sortBy] = sortOrder === 'desc' ? -1 : 1;
    sortObj.createdAt = -1; // Secondary sort by creation date

    excludeDeletedMedia(query);

    const media = await Media.find(query)
      .sort(sortObj)
      .skip(skip)
      .limit(parseInt(limit))
      .populate('addedBy', 'username profilePic uuid')
      .lean();

    const total = await Media.countDocuments(query);

    res.json({
      media: media.map((item) => ({
        ...item,
        ...enrichMediaWithPlayability(item, playabilityOptionsFromRequest(req)),
      })),
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Error fetching media:', error);
    res.status(500).json({ error: 'Failed to fetch media' });
  }
});

// @route   GET /api/media/public
// @desc    Get public media (same as /api/media but with different access)
// @access  Public
router.get('/public', async (req, res) => {
  try {
    const { 
      page = 1, 
      limit = 20, 
      sortBy = 'globalMediaAggregate',
      sortOrder = 'desc',
      genre,
      creator,
      search
    } = req.query;

    const skip = (parseInt(page) - 1) * parseInt(limit);
    
    // Build query for public media
    const query = { 
      contentType: { $in: ['music'] },
      // Add any public-specific filters here
    };
    
    if (genre) {
      query.genres = { $in: [genre] };
    }
    
    if (creator) {
      query.creatorNames = { $regex: creator, $options: 'i' };
    }
    
    if (search) {
      query.$or = [
        { title: { $regex: search, $options: 'i' } },
        { 'artist.name': { $regex: search, $options: 'i' } },
        { creatorNames: { $regex: search, $options: 'i' } }
      ];
    }

    // Build sort object
    const sortObj = {};
    sortObj[sortBy] = sortOrder === 'desc' ? -1 : 1;
    sortObj.createdAt = -1; // Secondary sort by creation date

    excludeDeletedMedia(query);

    const media = await Media.find(query)
      .sort(sortObj)
      .skip(skip)
      .limit(parseInt(limit))
      .populate('addedBy', 'username profilePic uuid')
      .lean();

    const total = await Media.countDocuments(query);

    res.json({
      media: media.map((item) => ({
        ...item,
        ...enrichMediaWithPlayability(item, playabilityOptionsFromRequest(req)),
      })),
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Error fetching public media:', error);
    res.status(500).json({ error: 'Failed to fetch public media' });
  }
});

// @route   GET /api/media/top-tunes
// @desc    Get top media by global bid value for Top Tunes
// @access  Public
router.get('/top-tunes', async (req, res) => {
  try {
    const { sortBy = 'globalMediaAggregate', limit = 10, timePeriod = 'all-time', search, tags } = req.query;
    
    // Validate sortBy parameter - map to Media model fields
    const validSortFields = ['globalMediaAggregate', 'title', 'creators', 'duration', 'uploadedAt'];
    const sortField = validSortFields.includes(sortBy) ? sortBy : 'globalMediaAggregate';
    
    // Map field names to Media model fields
    const fieldMapping = {
      'title': 'title',
      'artist': 'creators', // Map artist to creators
      'duration': 'duration',
      'globalMediaAggregate': 'globalMediaAggregate', // Updated to schema grammar
      'uploadedAt': 'uploadedAt'
    };
    
    const mediaSortField = fieldMapping[sortField] || sortField;
    
    // Validate limit parameter
    const limitNum = Math.min(parseInt(limit) || 10, 100); // Max 100 items
    
    // Build sort object
    let sortObj = {};
    if (mediaSortField === 'globalMediaAggregate') {
      sortObj[mediaSortField] = -1; // Descending for bid value
    } else if (mediaSortField === 'title' || mediaSortField === 'creators') {
      sortObj[mediaSortField] = 1; // Ascending for text fields
    } else {
      sortObj[mediaSortField] = -1; // Descending for duration and date
    }
    
    // Build query object
    let query = { 
      globalMediaAggregate: { $gt: 0 }, // Updated to schema grammar
      contentType: { $in: ['music'] }, // Only music content for now
      status: { $ne: 'deleted' },
    };
    
    // Ensure proper population by manually checking and populating if needed
    const Bid = require('../models/Bid');
    const User = require('../models/User');
    
    // Add time period filtering
    if (timePeriod !== 'all-time') {
      const now = new Date();
      let startDate;
      
      switch (timePeriod) {
        case 'today':
          startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
          break;
        case 'week':
          startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
          break;
        case 'month':
          startDate = new Date(now.getFullYear(), now.getMonth(), 1);
          break;
        case 'year':
          startDate = new Date(now.getFullYear(), 0, 1);
          break;
        default:
          startDate = null;
      }
      
      if (startDate) {
        query.uploadedAt = { $gte: startDate };
      }
    }
    
    // Add search filtering
    if (search && search.trim()) {
      const searchRegex = new RegExp(search.trim(), 'i');
      query.$or = [
        { title: searchRegex },
        { 'artist.name': searchRegex },
        { creatorNames: searchRegex }
      ];
    }
    
    // Use new Media model, filtering for music content
    let media;
    if (sortBy === 'most-tunebytes' || sortBy === 'tuneBytes') {
      const ranked = await rankMediaByConfirmedTuneBytes({
        mediaMatch: query,
        limit: limitNum * 2,
      });
      const rankedIds = ranked.map((row) => row.mediaId);
      const fetched = rankedIds.length
        ? await Media.find({ _id: { $in: rankedIds } })
          .populate({
            path: 'bids',
            model: 'Bid',
            populate: {
              path: 'userId',
              model: 'User',
              select: 'username profilePic uuid',
            },
          })
          .select('title artist producer featuring creatorNames duration coverArt globalMediaAggregate uploadedAt bids uuid slug contentType contentForm genres category tags')
        : [];
      const order = new Map(rankedIds.map((id, index) => [id.toString(), index]));
      media = fetched.sort(
        (a, b) => (order.get(a._id.toString()) ?? 0) - (order.get(b._id.toString()) ?? 0)
      );
    } else {
    media = await Media.find(query)
      .sort(sortObj)
      .limit(limitNum * 2) // Get more results for filtering
      .populate({
        path: 'bids',
        model: 'Bid',
        populate: {
          path: 'userId',
          model: 'User',
          select: 'username profilePic uuid',
        },
      })
      .select('title artist producer featuring creatorNames duration coverArt globalMediaAggregate uploadedAt bids uuid slug contentType contentForm genres category tags'); // Updated to schema grammar
    }

    // Apply fuzzy tag matching on results if tags are specified
    if (tags && Array.isArray(tags) && tags.length > 0) {
      console.log('🔍 Tag filtering - tags received:', tags);
      
      // Get canonical forms of search tags (handles aliases like D&b -> drumandbass)
      const canonicalSearchTags = tags
        .map(tag => tag && typeof tag === 'string' ? getCanonicalTag(tag.trim()) : '')
        .filter(tag => tag); // Remove empty strings
      
      console.log('🔍 Canonical search tags:', canonicalSearchTags);
      
      // Filter media items that have matching tags (using canonical matching)
      media = media.filter(item => {
        if (!item.tags || !Array.isArray(item.tags)) return false;
        
        return item.tags.some(storedTag => {
          if (!storedTag || typeof storedTag !== 'string') return false;
          const canonicalStoredTag = getCanonicalTag(storedTag);
          return canonicalSearchTags.includes(canonicalStoredTag);
        });
      }).slice(0, limitNum); // Limit to requested count
      
      console.log('🔍 Media found after tag filtering:', media.length, 'items');
    }

    console.log('🔍 Media found:', media.length, 'items');
    
    // Ensure proper population by manually checking and populating if needed
    for (let mediaItem of media) {
      if (mediaItem.bids && mediaItem.bids.length > 0) {
        for (let bid of mediaItem.bids) {
          // If userId is still a string, populate it manually
          if (typeof bid.userId === 'string') {
            const user = await User.findOne({ uuid: bid.userId }).select('username profilePic uuid');
            if (user) {
              bid.userId = user;
            }
          }
        }
      }
    }
    
    // Transform Media items to match expected frontend format
    const transformedSongs = media.map(item => ({
      id: item._id || item.uuid,
      uuid: item.uuid,
      title: item.title,
      artist: item.artist && item.artist.length > 0 ? item.artist[0].name : 'Unknown Artist', // Primary artist name (backward compatibility)
      artists: item.artist || [], // Full artist array with subdocuments
      creators: item.creatorNames || [], // All creator names
      creatorDisplay: item.creatorDisplay || formatCreatorDisplay(item.artist || [], item.featuring || []), // Display string for UI
      producer: item.producer || [],
      featuring: item.featuring || [],
      duration: item.duration,
      coverArt: item.coverArt,
      globalMediaAggregate: item.globalMediaAggregate, // Updated to schema grammar
      uploadedAt: item.uploadedAt,
      bids: item.bids,
      contentType: item.contentType,
      contentForm: item.contentForm,
      tags: item.tags || []
    }));
    
    res.json({
      success: true,
      songs: transformedSongs, // Keep field name for frontend compatibility
      total: transformedSongs.length,
      sortBy: sortField,
      limit: limitNum
    });
  } catch (err) {
    console.error('Error fetching Top Tunes:', err);
    res.status(500).json({ 
      success: false, 
      error: 'Error fetching Top Tunes', 
      details: err.message 
    });
  }
});

// @route   PUT /api/media/:id/licence
// @desc    Save the artist's licence choice. Streaming is always included.
// @access  Private (admin, owner with a stake, or verified creator credited on this media)
router.put('/:id/licence', authMiddleware, async (req, res) => {
  try {
    const media = await findMediaByParam(req.params.id);
    if (!media || media.status === 'deleted') {
      return res.status(404).json({ error: 'Media not found' });
    }
    if (!canEditMedia(req.user, media)) {
      return res.status(403).json({ error: 'Not authorized to choose licences for this media' });
    }
    if (!musicTuneNeedsLicence(media)) {
      return res.status(400).json({ error: 'Licences can be chosen for tunes' });
    }

    const parsed = parseLicenceChoice(req.body.licence || req.body);
    if (parsed.error) {
      return res.status(400).json({ error: parsed.error });
    }

    const previous = media.licence?.chosen ? { ...media.licence.toObject?.() || media.licence } : null;
    media.licence = stampLicence(parsed.licence, req.user._id);
    media.editHistory.push({
      editedBy: req.user._id,
      editedAt: new Date(),
      changes: [{
        field: 'licence',
        oldValue: previous,
        newValue: media.licence,
      }],
    });
    await media.save();

    if (media.licence.personalDownload) {
      try {
        const copyAccessService = require('../services/copyAccessService');
        await copyAccessService.grantCurrentHalf(media._id);
      } catch (copyError) {
        console.error('Failed to refresh download unlocks after licence save:', copyError);
      }
    }

    res.json({ licence: media.licence });
  } catch (error) {
    console.error('Error saving media licence:', error);
    res.status(500).json({ error: 'Failed to save licence' });
  }
});

// @route   GET /api/media/:mediaId/copy-access
// @desc    Whether the viewer is in the most generous half, or still holds a copy from when they were
// @access  Public (user fields only when a valid token is sent)
router.get('/:mediaId/copy-access', async (req, res) => {
  try {
    const media = await findPlayableMedia(req.params.mediaId);
    if (!media) {
      return res.status(404).json({ error: 'Media not found' });
    }

    let userId = null;
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      try {
        const jwt = require('jsonwebtoken');
        const User = require('../models/User');
        const { getJwtSecret } = require('../config/jwtSecret');
        const decoded = jwt.verify(authHeader.slice(7), getJwtSecret());
        const { isTokenRevoked } = require('../utils/sessionRevocation');
        const user = decoded.userId && String(decoded.userId).includes('-')
          ? await User.findOne({ uuid: decoded.userId }).select('_id passwordChangedAt')
          : await User.findById(decoded.userId).select('_id passwordChangedAt');
        userId = user && !isTokenRevoked(decoded, user) ? user._id : null;
      } catch (_error) {
        userId = null;
      }
    }

    const copyAccessService = require('../services/copyAccessService');
    const status = await copyAccessService.getStatus(media._id, userId);
    return res.json(status);
  } catch (error) {
    console.error('Error loading copy access:', error);
    return res.status(500).json({ error: 'Failed to load copy access' });
  }
});

// @route   GET /api/media/:mediaId/profile
// @desc    Get comprehensive media details for Tune Profile page
// @access  Public (for viewing media details)
router.get('/:mediaId/profile', async (req, res) => {
  try {
    const { mediaId } = req.params;
    console.log('🔍 Media profile request for mediaId:', mediaId);

    const media = await findPlayableMedia(mediaId);

    if (!media) {
      console.log('❌ Media not found for ID:', mediaId);
      return res.status(404).json({ error: 'Media not found' });
    }

    await Media.ensureSlug(media);
    
    console.log('✅ Media found:', media.title);

    // Populate media with user/creator data (active tips loaded from Bid collection below)
    const populatedMedia = await Media.findById(media._id)
      .populate({
        path: 'addedBy',
        model: 'User',
        select: 'username profilePic uuid',
      })
      .populate({
        path: 'label.labelId',
        model: 'Label',
        select: 'name slug logo verificationStatus stats.artistCount stats.releaseCount stats.globalLabelAggregate'
      })
      .populate({
        path: 'artist.userId',
        model: 'User',
        select: 'username profilePic uuid creatorProfile.artistName'
      })
      .populate({
        path: 'artist.collectiveId',
        model: 'Collective',
        select: 'name slug profilePicture verificationStatus'
      })
      .populate({
        path: 'producer.collectiveId',
        model: 'Collective',
        select: 'name slug profilePicture verificationStatus'
      })
      .populate({
        path: 'featuring.userId',
        model: 'User',
        select: 'username profilePic uuid creatorProfile.artistName'
      })
      .populate({
        path: 'featuring.collectiveId',
        model: 'Collective',
        select: 'name slug profilePicture verificationStatus'
      })
      .populate({
        path: 'podcastSeries',
        model: 'Media',
        select: '_id uuid slug title coverArt description frequency genres tags'
      });

    // Fetch recent comments
    const commentBlockIds = req.user ? [...(await getBlockedUserIds(req.user._id))] : [];
    const recentComments = await Comment.find({ 
      mediaId: media._id,
      parentCommentId: null,
      isDeleted: false,
      ...(commentBlockIds.length ? { userId: { $nin: commentBlockIds } } : {}),
    })
      .populate('userId', 'username profilePic uuid')
      .sort({ createdAt: -1 })
      .limit(5);

    // Add comments to the response
    populatedMedia.comments = recentComments;

    // Authoritative tip list + total from active Bid docs (not denormalized Media.bids)
    const Bid = require('../models/Bid');
    const allBids = await Bid.find({
      mediaId: media._id,
      status: 'active'
    }).populate({
      path: 'userId',
      model: 'User',
      select: 'username profilePic uuid',
    });
    
    const calculatedGlobalMediaAggregate = allBids.reduce((sum, bid) => sum + bid.amount, 0);
    const activeBidIds = allBids.map((bid) => bid._id);
    const storedBidIds = (populatedMedia.bids || []).map((id) => id.toString()).sort();
    const actualBidIds = activeBidIds.map((id) => id.toString()).sort();
    const bidsOutOfSync =
      storedBidIds.length !== actualBidIds.length ||
      storedBidIds.some((id, i) => id !== actualBidIds[i]);
    
    console.log(`📊 Calculated globalMediaAggregate: ${calculatedGlobalMediaAggregate} (from ${allBids.length} bids) vs stored: ${populatedMedia.globalMediaAggregate || 0}; Media.bids length: ${(populatedMedia.bids || []).length}`);

    // Self-heal stored aggregate and denormalized bids array when they drift
    const storedValue = populatedMedia.globalMediaAggregate || 0;
    const tolerance = 0.01; // Allow small floating point differences
    const aggregateOutOfSync = Math.abs(calculatedGlobalMediaAggregate - storedValue) > tolerance;
    if (aggregateOutOfSync || bidsOutOfSync) {
      if (aggregateOutOfSync) {
        console.log(`⚠️  Stored globalMediaAggregate is incorrect, updating from ${storedValue} to ${calculatedGlobalMediaAggregate}`);
      }
      if (bidsOutOfSync) {
        console.log(`⚠️  Media.bids out of sync (${storedBidIds.length} vs ${actualBidIds.length} active), healing`);
      }
      await Media.findByIdAndUpdate(media._id, {
        ...(aggregateOutOfSync ? { globalMediaAggregate: calculatedGlobalMediaAggregate } : {}),
        ...(bidsOutOfSync ? { bids: activeBidIds } : {}),
      });
      populatedMedia.globalMediaAggregate = calculatedGlobalMediaAggregate;
      populatedMedia.bids = activeBidIds;
    }

    // Compute GlobalMediaAggregateRank (rank by total bid value) - use calculated value
    // Podcasts rank among spoken episodes, not mixed with music.
    const mediaForms = Array.isArray(populatedMedia.contentForm)
      ? populatedMedia.contentForm
      : [populatedMedia.contentForm].filter(Boolean);
    const isPodcastMedia = mediaForms.some((form) =>
      ['podcast', 'podcastseries', 'episode', 'podcastepisode'].includes(form)
    );
    const rankQuery = isPodcastMedia
      ? {
          contentType: { $in: ['spoken'] },
          contentForm: { $in: ['podcastepisode', 'podcast', 'episode'] },
          globalMediaAggregate: { $gt: calculatedGlobalMediaAggregate },
        }
      : { globalMediaAggregate: { $gt: calculatedGlobalMediaAggregate } };
    const rank = await Media.countDocuments(rankQuery) + 1; // +1 because rank is 1-indexed

    // Convert sources Map to plain object BEFORE toObject()
    let sourcesObj = {};
    if (populatedMedia.sources) {
      if (populatedMedia.sources instanceof Map) {
        // Convert Map to plain object
        populatedMedia.sources.forEach((value, key) => {
          sourcesObj[key] = value;
        });
      } else if (typeof populatedMedia.sources === 'object' && populatedMedia.sources !== null) {
        // Handle if it's already an object
        sourcesObj = { ...populatedMedia.sources };
      }
    }
    
    console.log('📡 Backend sources conversion:', {
      originalType: populatedMedia.sources?.constructor?.name,
      isMap: populatedMedia.sources instanceof Map,
      convertedSources: sourcesObj
    });
    
    // Transform Media to match expected frontend format
    const mediaObj = populatedMedia.toObject();
    
    const transformedMedia = {
      ...mediaObj,
      sources: sourcesObj, // Use pre-converted sources
      artist: populatedMedia.artist && populatedMedia.artist.length > 0 ? 
              populatedMedia.artist[0].name : 'Unknown Artist', // Primary artist name (backward compatibility)
      artists: populatedMedia.artist || [], // Full artist subdocuments
      creators: populatedMedia.creatorNames || [], // All creator names
      creatorDisplay: populatedMedia.creatorDisplay || formatCreatorDisplay(populatedMedia.artist || [], populatedMedia.featuring || []), // Display string for UI
      globalMediaAggregateTopRank: rank, // Add computed rank
      globalMediaAggregate: calculatedGlobalMediaAggregate, // Override with calculated value from all bids
      ...enrichMediaWithPlayability({ ...mediaObj, sources: sourcesObj }, playabilityOptionsFromRequest(req)),
      // Tip count/supporters must match Bid collection (Media.bids can be stale)
      bids: allBids.map((bid) => (typeof bid.toObject === 'function' ? bid.toObject() : bid)),
      tipCount: allBids.length,
    };

    let rankedTags = [];
    try {
      const mediaTagClaimService = require('../services/mediaTagClaimService');
      rankedTags = await mediaTagClaimService.getRankedTagsForMedia(media._id, { limit: 24 });
    } catch (rankedError) {
      console.error('Failed to load ranked tags for media profile:', rankedError);
    }

    let tuneBytesEarned = 0;
    try {
      const tuneBytesByMedia = await sumConfirmedTuneBytesByMediaId([media._id]);
      tuneBytesEarned = tuneBytesFor(tuneBytesByMedia, media._id);
    } catch (tuneBytesError) {
      console.error('Failed to load TuneBytes for media profile:', tuneBytesError);
    }
    transformedMedia.tuneBytesEarned = tuneBytesEarned;

    console.log('📤 Sending media profile response:', {
      message: 'Media profile fetched successfully',
      media: transformedMedia
    });
    
    res.json({
      message: 'Media profile fetched successfully',
      media: transformedMedia, // Updated to 'media' key for frontend compatibility
      rankedTags,
    });

  } catch (error) {
    console.error('Error fetching media profile:', error);
    res.status(500).json({ error: 'Error fetching media profile', details: error.message });
  }
});

// @route   GET /api/media/:mediaId/related-playlists
// @desc    Get related recommendations and fan-driven picks for a media item
// @access  Public
router.get('/:mediaId/related-playlists', async (req, res) => {
  try {
    const { mediaId } = req.params;
    const { relatedLimit = 12, fansLimit = 8 } = req.query;

    const resolved = await findPlayableMedia(mediaId);
    if (!resolved) {
      return res.status(404).json({ error: 'Media not found' });
    }
    const resolvedMediaId = resolved._id;

    const playlists = await getRelatedPlaylistsForMedia(resolvedMediaId, {
      relatedLimit: Math.min(Math.max(parseInt(relatedLimit, 10) || 12, 1), 24),
      fansAlsoTipLimit: (() => {
        const parsed = parseInt(fansLimit, 10);
        if (!Number.isFinite(parsed)) return 8;
        return Math.min(Math.max(parsed, 0), 16);
      })(),
      authenticated: Boolean(req.user),
    });

    const [relatedMedia, fansAlsoTip] = await Promise.all([
      stampViewerTipped(playlists.relatedMedia, req.user?._id),
      stampViewerTipped(playlists.fansAlsoTip, req.user?._id),
    ]);

    res.json({
      sourceMediaId: resolvedMediaId,
      sourceTitle: playlists.source?.title || null,
      sourceTags: playlists.source?.tags || [],
      relatedMedia,
      fansAlsoTip,
    });
  } catch (error) {
    console.error('Error fetching related playlists:', error);
    res.status(500).json({ error: 'Failed to fetch related playlists', details: error.message });
  }
});

// @route   GET /api/media/:mediaId/ownership
// @desc    Get ownership overview for a media item
// @access  Private (admins, media owners, or verified creators linked to the media)
router.get('/:mediaId/ownership', authMiddleware, async (req, res) => {
  try {
    const { mediaId } = req.params;
    const resolvedMediaId = await resolveMediaIdFromParam(mediaId);
    if (!resolvedMediaId) {
      return res.status(404).json({ error: 'Media not found' });
    }

    const media = await Media.findById(resolvedMediaId)
      .populate([
        { path: 'mediaOwners.userId', select: 'username email profilePic uuid' },
        { path: 'mediaOwners.verifiedBy', select: 'username email profilePic uuid' },
        { path: 'mediaOwners.addedBy', select: 'username email profilePic uuid' },
        { path: 'mediaOwners.lastUpdatedBy', select: 'username email profilePic uuid' },
        { path: 'ownershipHistory.actor', select: 'username email profilePic uuid' }
      ]);

    if (!media) {
      return res.status(404).json({ error: 'Media not found' });
    }

    if (!canEditMedia(req.user, media)) {
      return res.status(403).json({ error: 'Not authorized to view ownership for this media' });
    }

    const { owners, history } = buildOwnershipResponse(media);

    const claims = await Claim.find({ mediaId: resolvedMediaId })
      .populate('userId', 'username email profilePic uuid')
      .populate('reviewedBy', 'username email profilePic uuid')
      .sort({ submittedAt: -1 });

    const formattedClaims = claims.map(claim => ({
      _id: claim._id,
      mediaId: claim.mediaId?.toString?.() || claim.mediaId,
      status: claim.status,
      proofText: claim.proofText,
      proofFiles: claim.proofFiles || [],
      submittedAt: claim.submittedAt,
      updatedAt: claim.updatedAt,
      reviewNotes: claim.reviewNotes || null,
      reviewedAt: claim.reviewedAt || null,
      claimant: toPlainUserReference(claim.userId),
      reviewer: toPlainUserReference(claim.reviewedBy)
    }));

    res.json({
      owners,
      claims: formattedClaims,
      history
    });
  } catch (error) {
    console.error('Error fetching media ownership:', error);
    res.status(500).json({ error: 'Failed to load ownership data', details: error.message });
  }
});

// @route   PUT /api/media/:mediaId/ownership
// @desc    Update ownership configuration for a media item
// @access  Private (admins, media owners, or verified creators linked to the media)
router.put('/:mediaId/ownership', authMiddleware, async (req, res) => {
  try {
    const { mediaId } = req.params;
    const { owners, note } = req.body || {};

    const resolvedMediaId = await resolveMediaIdFromParam(mediaId);
    if (!resolvedMediaId) {
      return res.status(404).json({ error: 'Media not found' });
    }

    if (!Array.isArray(owners) || owners.length === 0) {
      return res.status(400).json({ error: 'At least one ownership entry is required' });
    }

    const media = await Media.findById(resolvedMediaId);
    if (!media) {
      return res.status(404).json({ error: 'Media not found' });
    }

    if (!canEditMedia(req.user, media)) {
      return res.status(403).json({ error: 'Not authorized to update ownership for this media' });
    }

    try {
      media.replaceMediaOwners(owners, req.user._id, note);
    } catch (validationError) {
      return res.status(400).json({ error: validationError.message });
    }

    await media.save();

    const refreshedMedia = await Media.findById(resolvedMediaId)
      .populate([
        { path: 'mediaOwners.userId', select: 'username email profilePic uuid' },
        { path: 'mediaOwners.verifiedBy', select: 'username email profilePic uuid' },
        { path: 'mediaOwners.addedBy', select: 'username email profilePic uuid' },
        { path: 'mediaOwners.lastUpdatedBy', select: 'username email profilePic uuid' },
        { path: 'ownershipHistory.actor', select: 'username email profilePic uuid' }
      ]);

    const { owners: updatedOwners, history } = buildOwnershipResponse(refreshedMedia);

    const claims = await Claim.find({ mediaId: resolvedMediaId })
      .populate('userId', 'username email profilePic uuid')
      .populate('reviewedBy', 'username email profilePic uuid')
      .sort({ submittedAt: -1 });

    const formattedClaims = claims.map(claim => ({
      _id: claim._id,
      mediaId: claim.mediaId?.toString?.() || claim.mediaId,
      status: claim.status,
      proofText: claim.proofText,
      proofFiles: claim.proofFiles || [],
      submittedAt: claim.submittedAt,
      updatedAt: claim.updatedAt,
      reviewNotes: claim.reviewNotes || null,
      reviewedAt: claim.reviewedAt || null,
      claimant: toPlainUserReference(claim.userId),
      reviewer: toPlainUserReference(claim.reviewedBy)
    }));

    res.json({
      message: 'Ownership updated successfully',
      owners: updatedOwners,
      claims: formattedClaims,
      history
    });
  } catch (error) {
    console.error('Error updating media ownership:', error);
    res.status(500).json({ error: 'Failed to update ownership', details: error.message });
  }
});

// @route   PUT /api/media/:id
// @desc    Update media details
// @access  Private (Admin or Verified Creator only)
router.put('/:id', authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user._id;
    
    // Use ObjectId directly (no resolution needed)
    if (!isValidObjectId(id)) {
      return res.status(400).json({ error: 'Invalid media ID format' });
    }
    
    // Find the media
    const media = await Media.findById(id);
    if (!media) {
      return res.status(404).json({ error: 'Media not found' });
    }

    if (media.status === 'deleted') {
      return res.status(404).json({ error: 'Media not found' });
    }
    
    // Check permissions: must be admin OR media owner OR verified creator
    if (!canEditMedia(req.user, media)) {
      return res.status(403).json({ error: 'Not authorized to edit this media' });
    }
    
    // Track changes for edit history
    const changes = [];
    
    // Update allowed fields
    // Note: 'sources' is handled separately below due to Map type
    const allowedUpdates = [
      'title', 'producer', 'album', 'genre',
      'releaseDate', 'releaseYear', 'duration', 'explicit', 'isrc', 'upc', 'isbn', 'bpm',
      'pitch', 'key', 'bitrate', 'elements', 'tags', 'category', 'timeSignature',
      'lyrics', 'description', 'language', 'minimumBid', 'copySharePercent'
      // Note: 'featuring' is handled separately below (needs subdocument conversion)
    ];

    if (req.body.isbn !== undefined) {
      if (req.body.isbn === '' || req.body.isbn == null) {
        req.body.isbn = null;
      } else {
        const normalizedIsbn = normalizeIsbn(req.body.isbn);
        if (!normalizedIsbn) {
          return res.status(400).json({ error: 'ISBN is not valid' });
        }
        req.body.isbn = normalizedIsbn;
      }
    }

    if (req.body.copySharePercent !== undefined && req.body.copySharePercent !== null && req.body.copySharePercent !== '') {
      const share = Math.round(Number(req.body.copySharePercent));
      if (!Number.isFinite(share) || share < 1 || share > 100) {
        return res.status(400).json({ error: 'Copy share must be between 1 and 100' });
      }
      req.body.copySharePercent = share;
    }
    
    allowedUpdates.forEach(field => {
      if (req.body[field] !== undefined) {
        let value = req.body[field];
        
        // Convert numeric fields from string to number if needed
        const numericFields = ['pitch', 'bpm', 'duration', 'bitrate', 'sampleRate', 'releaseYear', 'minimumBid', 'copySharePercent'];
        if (numericFields.includes(field) && typeof value === 'string' && value.trim() !== '') {
          const numValue = field === 'releaseYear' ? parseInt(value) : parseFloat(value);
          if (!isNaN(numValue)) {
            value = numValue;
          }
        }
        
        // Validate minimumBid (must be at least 0.01 or null to clear override)
        if (field === 'copySharePercent') {
          const { normalizeCopySharePercent } = require('../utils/generousHalf');
          value = normalizeCopySharePercent(value);
        }

        if (field === 'minimumBid') {
          if (value !== null && value !== undefined && value !== '') {
            const numValue = typeof value === 'string' ? parseFloat(value) : value;
            if (isNaN(numValue) || numValue < 0.01) {
              return res.status(400).json({ error: 'Minimum bid must be at least £0.01 or null to clear override' });
            }
            value = numValue;
          } else {
            // Allow null/undefined/empty string to clear the media-level override
            value = null;
          }
        }

        if (field === 'isrc') {
          value = (value === '' || value == null) ? null : normalizeIsrc(value);
        }
        
        // Handle releaseDate and releaseYear together
        if (field === 'releaseDate') {
          const dateValue = value ? new Date(value) : null;
          const yearValue = extractReleaseYear(dateValue, req.body.releaseYear ? parseInt(req.body.releaseYear) : null);
          if (media.releaseYear !== yearValue) {
            changes.push({
              field: 'releaseYear',
              oldValue: media.releaseYear,
              newValue: yearValue
            });
            media.releaseYear = yearValue;
          }
          value = dateValue;
          media.releaseDatePrecision = dateValue ? 'day' : (yearValue ? 'year' : null);
          media.releaseDateSource = 'manual';
        } else if (field === 'releaseYear') {
          // If releaseYear is set but releaseDate is not, extract from releaseDate if it exists
          if (!value && media.releaseDate) {
            const yearValue = extractReleaseYear(media.releaseDate, null);
            if (yearValue) {
              value = yearValue;
            }
          }
          if (value && !media.releaseDate) {
            media.releaseDatePrecision = 'year';
            media.releaseDateSource = 'manual';
          }
        }
        
        // Handle language field normalization
        if (field === 'language') {
          value = normalizeLanguageInput(value);
        }

        if (field === 'tags') {
          if (Array.isArray(value)) {
            value = normalizeTagList(value.filter(tag => typeof tag === 'string'));
          } else if (typeof value === 'string') {
            value = normalizeTagList([value]);
          } else {
            value = [];
          }
        }

        if (field === 'elements') {
          value = normalizeElementList(value);
        }

        if (field === 'bpm') {
          value = roundBpm(value);
        }

        if (field === 'bitrate') {
          value = bitrateToKbps(value);
        }
        
        // Check if value actually changed
        if (media[field] !== value) {
          changes.push({
            field,
            oldValue: media[field],
            newValue: value
          });
          media[field] = value;
        }
      }
    });
    
    // Special handling for creator fields (convert strings/arrays to subdocument format)
    
    // Artist field (string or array -> array of subdocuments)
    // Parse artist string to extract primary artists and featuring artists
    let previousLinkedArtists = null;
    if (req.body.artist !== undefined) {
      previousLinkedArtists = (media.artist || []).map((artist) => ({
        userId: artist.userId || null,
      }));
      // Handle array format (from autocomplete selection with userId)
      if (Array.isArray(req.body.artist) && req.body.artist.length > 0) {
        media.artist = req.body.artist.map(artist => {
          // If artist is already in subdocument format
          if (typeof artist === 'object' && artist.name) {
            return {
              name: artist.name.trim(),
              userId: artist.userId || null,
              collectiveId: artist.collectiveId || req.body.artistCollectiveId || null,
              relationToNext: artist.relationToNext || null,
              verified: artist.verified || false
            };
          }
          // If it's just a string in the array
          return {
            name: typeof artist === 'string' ? artist.trim() : '',
            userId: null,
            collectiveId: req.body.artistCollectiveId || null,
            relationToNext: null,
            verified: false
          };
        });
      } else if (typeof req.body.artist === 'string' && req.body.artist.trim()) {
        const parsedArtist = parseArtistString(req.body.artist.trim());
        
        // Build artist array from parsed primary artists
        // Check if artistUserId or artistCollectiveId is provided
        const artistUserId = req.body.artistUserId || null;
        const artistCollectiveId = req.body.artistCollectiveId || null;
        
        media.artist = parsedArtist.artists.map(name => ({
          name: name.trim(),
          userId: artistUserId,
          collectiveId: artistCollectiveId,
          relationToNext: null,
          verified: false
        }));
        
        // Build featuring array from parsed featuring artists
        // Merge with existing featuring if it exists
        const newFeaturing = parsedArtist.featuring.map(name => ({
          name: name.trim(),
          userId: null,
          collectiveId: null, // Featuring collectiveId handled separately if needed
          verified: false
        }));
        
        if (req.body.featuring !== undefined && Array.isArray(req.body.featuring)) {
          // Merge parsed featuring with existing featuring array
          const existingFeaturing = req.body.featuring
            .filter(name => name && typeof name === 'string' && name.trim())
            .map(name => ({
              name: typeof name === 'string' ? name.trim() : name.name,
              userId: null,
              collectiveId: null,
              verified: false
            }));
          media.featuring = [...newFeaturing, ...existingFeaturing];
        } else {
          media.featuring = newFeaturing;
        }
      } else if (req.body.artist === '') {
        media.artist = [];
      }
    }
    
    // Handle collectiveId for artist if artistCollectiveId is provided separately
    if (req.body.artistCollectiveId !== undefined && media.artist && media.artist.length > 0) {
      const Collective = require('../models/Collective');
      const collectiveId = req.body.artistCollectiveId;
      
      if (collectiveId && collectiveId !== null && collectiveId !== '') {
        try {
          const collective = await Collective.findById(collectiveId);
          if (collective) {
            // Update collectiveId for all artist entries
            media.artist = media.artist.map(artist => ({
              ...artist,
              collectiveId: collective._id
            }));
          }
        } catch (error) {
          console.error('Error finding collective:', error);
        }
      } else {
        // Clear collectiveId if null/empty
        media.artist = media.artist.map(artist => ({
          ...artist,
          collectiveId: null
        }));
      }
    }
    
    // Producer field (string -> array of subdocuments)
    if (req.body.producer !== undefined) {
      if (typeof req.body.producer === 'string' && req.body.producer.trim()) {
        media.producer = [{
          name: req.body.producer.trim(),
          userId: null,
          verified: false
        }];
      } else if (req.body.producer === '') {
        media.producer = [];
      }
    }
    
    // Featuring field (array of strings or {name,userId} -> subdocuments).
    // A non-empty artist string is parsed into featuring above; an empty
    // artist string should still accept an explicit featuring list.
    const artistIsParsedString = typeof req.body.artist === 'string' && req.body.artist.trim();
    if (req.body.featuring !== undefined && !artistIsParsedString) {
      if (Array.isArray(req.body.featuring)) {
        // Handle both string arrays and empty arrays
        if (req.body.featuring.length === 0) {
          media.featuring = [];
        } else {
          media.featuring = req.body.featuring
            .filter((entry) => {
              if (typeof entry === 'string') return entry.trim().length > 0;
              return entry && typeof entry.name === 'string' && entry.name.trim().length > 0;
            })
            .map((entry) => ({
              name: typeof entry === 'string' ? entry.trim() : entry.name.trim(),
              userId: typeof entry === 'object' && entry.userId ? entry.userId : null,
              verified: typeof entry === 'object' ? !!entry.verified : false
            }));
        }
      } else if (req.body.featuring === '' || req.body.featuring === null) {
        // Clear featuring if empty string or null
        media.featuring = [];
      }
    }
    
    // Generate creatorDisplay from artist and featuring arrays after updates
    if (media.artist || media.featuring) {
      media.creatorDisplay = formatCreatorDisplay(media.artist || [], media.featuring || []);
    }
    
    // Genres field (array of strings -> genres array)
    // Handle both 'genre' (singular, for backward compatibility) and 'genres' (plural, array)
    if (req.body.genres !== undefined) {
      const oldGenres = media.genres || [];
      let newGenres = [];
      
      if (Array.isArray(req.body.genres)) {
        // If genres is already an array, use it directly (filter empty strings)
        newGenres = req.body.genres
          .filter(g => g && typeof g === 'string' && g.trim().length > 0)
          .map(g => g.trim());
      } else if (typeof req.body.genres === 'string' && req.body.genres.trim()) {
        // If genres is a string (comma-separated), split it
        newGenres = req.body.genres.split(',')
          .map(g => g.trim())
          .filter(g => g.length > 0);
      }
      
      // Only update if changed
      if (JSON.stringify(oldGenres.sort()) !== JSON.stringify(newGenres.sort())) {
        changes.push({
          field: 'genres',
          oldValue: oldGenres,
          newValue: newGenres
        });
        media.genres = newGenres;
      }
    } else if (req.body.genre !== undefined) {
      // Backward compatibility: handle singular 'genre' field
      const oldGenres = media.genres || [];
      const newGenres = req.body.genre ? [req.body.genre] : [];
      if (JSON.stringify(oldGenres) !== JSON.stringify(newGenres)) {
        changes.push({
          field: 'genres',
          oldValue: oldGenres,
          newValue: newGenres
        });
        media.genres = newGenres;
      }
    }
    
    // Label field (handle label linking)
    if (req.body.label !== undefined || req.body.labelId !== undefined) {
      const Label = require('../models/Label');
      const oldLabel = media.label && media.label.length > 0 ? media.label[0] : null;
      
      // If labelId is provided, link to existing label
      if (req.body.labelId && req.body.labelId !== null && req.body.labelId !== '') {
        try {
          const labelToLink = await Label.findById(req.body.labelId);
          if (labelToLink) {
            media.label = [{
              name: labelToLink.name,
              labelId: labelToLink._id,
              verified: false, // Leave false for MVP as per user request
              catalogNumber: req.body.catalogNumber || null,
              releaseDate: req.body.labelReleaseDate ? new Date(req.body.labelReleaseDate) : null
            }];
            
            if (JSON.stringify(oldLabel) !== JSON.stringify(media.label[0])) {
              changes.push({
                field: 'label',
                oldValue: oldLabel,
                newValue: media.label[0]
              });
            }
          } else {
            // Label ID provided but not found - just use name
            let labelName = '';
            if (Array.isArray(req.body.label)) {
              labelName = req.body.label.length > 0 && typeof req.body.label[0] === 'string' 
                ? req.body.label[0] 
                : '';
            } else if (typeof req.body.label === 'string') {
              labelName = req.body.label;
            }
            
            if (labelName && labelName.trim()) {
              media.label = [{
                name: labelName.trim(),
                userId: null,
                labelId: null,
                verified: false
              }];
            } else {
              media.label = [];
            }
          }
        } catch (error) {
          console.error('Error finding label:', error);
          // Fallback to just name
          let labelName = '';
          if (Array.isArray(req.body.label)) {
            labelName = req.body.label.length > 0 && typeof req.body.label[0] === 'string' 
              ? req.body.label[0] 
              : '';
          } else if (typeof req.body.label === 'string') {
            labelName = req.body.label;
          }
          
          if (labelName && labelName.trim()) {
            media.label = [{
              name: labelName.trim(),
              userId: null,
              labelId: null,
              verified: false
            }];
          } else {
            media.label = [];
          }
        }
      } else if (req.body.label !== undefined) {
        // Just label name provided (no labelId)
        // Handle both string and array formats
        let labelName = '';
        if (Array.isArray(req.body.label)) {
          // If it's an array, use the first element if it's a string, otherwise ignore
          labelName = req.body.label.length > 0 && typeof req.body.label[0] === 'string' 
            ? req.body.label[0] 
            : '';
        } else if (typeof req.body.label === 'string') {
          labelName = req.body.label;
        }
        
        if (labelName && labelName.trim()) {
          // Try to find label by name
          const labelByName = await Label.findOne({ name: labelName.trim() });
          if (labelByName) {
            media.label = [{
              name: labelByName.name,
              labelId: labelByName._id,
              verified: false,
              catalogNumber: req.body.catalogNumber || null,
              releaseDate: req.body.labelReleaseDate ? new Date(req.body.labelReleaseDate) : null
            }];
          } else {
            // Label not found - just store name
            media.label = [{
              name: labelName.trim(),
              userId: null,
              labelId: null,
              verified: false
            }];
          }
        } else {
          // Empty label - remove it
          media.label = [];
        }
        
        if (JSON.stringify(oldLabel) !== JSON.stringify(media.label.length > 0 ? media.label[0] : null)) {
          changes.push({
            field: 'label',
            oldValue: oldLabel,
            newValue: media.label.length > 0 ? media.label[0] : null
          });
        }
      }
    }
    
    // Special handling for location fields — persist full Mapbox-resolved shape
    // so country/place links work on QueueMediaCard and place profiles.
    // Legacy free-text locations (pre-Mapbox autocomplete) are geocoded when possible.
    const {
      applyResolvedLocation,
      ensureMapboxResolvedLocation,
    } = require('../utils/locationUtils');

    if (req.body.primaryLocation !== undefined) {
      const oldPrimaryLocation = media.primaryLocation || {};
      let newPrimaryLocation = null;
      
      if (req.body.primaryLocation && typeof req.body.primaryLocation === 'object') {
        // If it's an object with data, use it
        if (Object.keys(req.body.primaryLocation).length > 0) {
          newPrimaryLocation = applyResolvedLocation(req.body.primaryLocation, null);
          if (newPrimaryLocation && !newPrimaryLocation.placeId) {
            try {
              newPrimaryLocation = await ensureMapboxResolvedLocation(newPrimaryLocation);
            } catch (geoErr) {
              console.warn(
                'primaryLocation Mapbox enrich failed:',
                geoErr.message
              );
            }
          }
        }
      } else if (req.body.primaryLocation === null || req.body.primaryLocation === '') {
        // Clear location if null or empty string
        newPrimaryLocation = null;
      }
      
      if (JSON.stringify(oldPrimaryLocation) !== JSON.stringify(newPrimaryLocation || {})) {
        changes.push({
          field: 'primaryLocation',
          oldValue: oldPrimaryLocation,
          newValue: newPrimaryLocation
        });
        media.primaryLocation = newPrimaryLocation;
        media.locationSource = newPrimaryLocation ? 'manual' : null;
      }
    }
    
    if (req.body.secondaryLocation !== undefined) {
      const oldSecondaryLocation = media.secondaryLocation || {};
      let newSecondaryLocation = null;
      
      if (req.body.secondaryLocation && typeof req.body.secondaryLocation === 'object') {
        // If it's an object with data, use it
        if (Object.keys(req.body.secondaryLocation).length > 0) {
          newSecondaryLocation = applyResolvedLocation(req.body.secondaryLocation, null);
          if (newSecondaryLocation && !newSecondaryLocation.placeId) {
            try {
              newSecondaryLocation = await ensureMapboxResolvedLocation(newSecondaryLocation);
            } catch (geoErr) {
              console.warn(
                'secondaryLocation Mapbox enrich failed:',
                geoErr.message
              );
            }
          }
        }
      } else if (req.body.secondaryLocation === null || req.body.secondaryLocation === '') {
        // Clear location if null or empty string
        newSecondaryLocation = null;
      }
      
      if (JSON.stringify(oldSecondaryLocation) !== JSON.stringify(newSecondaryLocation || {})) {
        changes.push({
          field: 'secondaryLocation',
          oldValue: oldSecondaryLocation,
          newValue: newSecondaryLocation
        });
        media.secondaryLocation = newSecondaryLocation;
      }
    }
    
    // Special handling for sources field (Map type)
    if (req.body.sources !== undefined) {
      // Get old sources before modifying
      const oldSources = media.sources instanceof Map 
        ? Object.fromEntries(media.sources) 
        : (media.sources || {});
      
      // Convert object to Map if needed
      if (req.body.sources && typeof req.body.sources === 'object' && !(req.body.sources instanceof Map)) {
        // Clear existing sources
        if (media.sources instanceof Map) {
          media.sources.clear();
        } else {
          media.sources = new Map();
        }
        
        // Add new sources from object
        Object.entries(req.body.sources).forEach(([key, value]) => {
          if (value && typeof value === 'string' && value.trim()) {
            media.sources.set(key, value.trim());
          }
        });
        
        // Track change
        const newSources = Object.fromEntries(media.sources);
        if (JSON.stringify(oldSources) !== JSON.stringify(newSources)) {
          changes.push({
            field: 'sources',
            oldValue: oldSources,
            newValue: newSources
          });
        }
      } else if (req.body.sources === null || req.body.sources === '') {
        // Clear sources
        if (media.sources instanceof Map) {
          media.sources.clear();
        } else {
          media.sources = new Map();
        }
        
        // Track change if sources were cleared
        if (Object.keys(oldSources).length > 0) {
          changes.push({
            field: 'sources',
            oldValue: oldSources,
            newValue: {}
          });
        }
      }
    }
    
    // Composer field (string -> array of subdocuments) - mirrors producer handling
    if (req.body.composer !== undefined) {
      if (typeof req.body.composer === 'string' && req.body.composer.trim()) {
        media.composer = [{
          name: req.body.composer.trim(),
          userId: null,
          verified: false
        }];
      } else if (req.body.composer === '') {
        media.composer = [];
      }
    }

    // Author, host, and songwriter — same name-list shape as composer.
    // Books credit `author`; podcast shows often credit `host`.
    const applyCreatorField = (field) => {
      if (req.body[field] === undefined) return;
      const value = req.body[field];
      if (value === '' || value === null) {
        media[field] = [];
        return;
      }
      if (typeof value === 'string') {
        const names = value.split(',').map((name) => name.trim()).filter(Boolean);
        media[field] = names.map((name) => ({ name, userId: null, verified: false }));
        return;
      }
      if (Array.isArray(value)) {
        media[field] = toCreatorSubdocs(value);
      }
    };
    applyCreatorField('author');
    applyCreatorField('host');
    applyCreatorField('songwriter');

    if (req.body.author !== undefined || req.body.host !== undefined) {
      const artistDisplay = formatCreatorDisplay(media.artist || [], media.featuring || []);
      if (!artistDisplay) {
        const creditNames = []
          .concat(media.host || [], media.author || [])
          .map((entry) => (typeof entry === 'string' ? entry : entry?.name))
          .filter(Boolean);
        if (creditNames.length) {
          media.creatorDisplay = creditNames.join(', ');
        }
      }
    }

    // encodedBy (DAW/encoder string, freeform)
    if (req.body.encodedBy !== undefined) {
      const newEncodedBy = typeof req.body.encodedBy === 'string' && req.body.encodedBy.trim()
        ? req.body.encodedBy.trim()
        : null;
      if (media.encodedBy !== newEncodedBy) {
        changes.push({ field: 'encodedBy', oldValue: media.encodedBy, newValue: newEncodedBy });
        media.encodedBy = newEncodedBy;
      }
    }

    // AI usage (used flag, tools, notes — disclosure auto-derived)
    if (
      req.body.aiUsed !== undefined ||
      req.body.aiTools !== undefined ||
      req.body.aiNotes !== undefined ||
      req.body.aiUsage !== undefined
    ) {
      const current = media.aiUsage || { used: false, disclosure: 'none', tools: [], notes: '' };
      const usedInput = req.body.aiUsed !== undefined
        ? req.body.aiUsed
        : req.body.aiUsage?.used !== undefined
          ? req.body.aiUsage.used
          : current.used;
      const toolsInput = req.body.aiTools !== undefined
        ? req.body.aiTools
        : req.body.aiUsage?.tools !== undefined
          ? req.body.aiUsage.tools
          : current.tools;
      const notesInput = req.body.aiNotes !== undefined
        ? req.body.aiNotes
        : req.body.aiUsage?.notes !== undefined
          ? req.body.aiUsage.notes
          : current.notes;

      const newAiUsage = buildAiUsage(usedInput, toolsInput, notesInput);
      const oldAiUsage = {
        used: !!current.used,
        disclosure: current.disclosure || 'none',
        tools: current.tools || [],
        notes: current.notes || ''
      };

      if (JSON.stringify(oldAiUsage) !== JSON.stringify(newAiUsage)) {
        changes.push({ field: 'aiUsage', oldValue: oldAiUsage, newValue: newAiUsage });
        media.aiUsage = newAiUsage;
      }
    }

    // Production stack (daws, plugins, hardware) - structured gear metadata
    if (req.body.productionStack !== undefined) {
      const oldStack = media.productionStack ? {
        daws: media.productionStack.daws || [],
        plugins: media.productionStack.plugins || [],
        hardware: media.productionStack.hardware || []
      } : { daws: [], plugins: [], hardware: [] };
      const newStack = await attachGearIdsToProductionStack(
        parseProductionStack(req.body.productionStack),
        { createIfMissing: true }
      );

      if (JSON.stringify(oldStack) !== JSON.stringify(newStack)) {
        changes.push({ field: 'productionStack', oldValue: oldStack, newValue: newStack });
        media.productionStack = newStack;
      }
    }

    if (req.body.rightsStatus !== undefined && isAdmin(req.user)) {
      const previousStatus = media.rightsStatus;
      const previousCleared = media.rightsCleared;
      const applied = applyRightsStatus(media, req.body.rightsStatus, userId);
      if (applied.error) {
        return res.status(400).json({ error: applied.error });
      }
      if (applied.changed) {
        changes.push({
          field: 'rightsStatus',
          oldValue: previousStatus,
          newValue: req.body.rightsStatus,
        });
        if (previousCleared !== media.rightsCleared) {
          changes.push({
            field: 'rightsCleared',
            oldValue: previousCleared,
            newValue: media.rightsCleared,
          });
        }
      }
    }

    // Add to edit history if there are changes
    if (changes.length > 0) {
      // Ensure editHistory array exists
      if (!media.editHistory) {
        media.editHistory = [];
      }
      media.editHistory.push({
        editedBy: userId,
        editedAt: new Date(),
        changes: changes
      });
    }
    
    await media.save();
    if (
      req.body.title !== undefined
      || req.body.artist !== undefined
      || req.body.artists !== undefined
    ) {
      try {
        const { syncDenormalizedMediaLabels } = require('../services/mediaLabelSync');
        await syncDenormalizedMediaLabels(media);
      } catch (labelError) {
        console.error('Error syncing media labels onto tips:', labelError);
      }
    }
    if (previousLinkedArtists) {
      await notificationService.notifyNewlyLinkedMediaUsers({
        media,
        previousCreators: previousLinkedArtists,
        actorId: userId,
      });
    }
    if (req.body.productionStack !== undefined) {
      await refreshGearStatsForStack(media.productionStack);
    }
    
    // Return media with ObjectId directly
    res.json({ 
      message: 'Media updated successfully',
      media: media 
    });
  } catch (error) {
    console.error('Error updating media:', error);
    console.error('Error stack:', error.stack);
    console.error('Request body:', req.body);
    console.error('Media ID:', req.params.id);
    res.status(500).json({ 
      error: 'Failed to update media',
      details: error.message 
    });
  }
});

// @route   PUT /api/media/:id/cover-art
// @desc    Upload cover art for existing media
// @access  Private (Admin or Verified Creator only)
router.put('/:id/cover-art', authMiddleware, coverArtUploadSingle.single('coverArtFile'), async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user._id;
    
    // Validate media ID
    if (!isValidObjectId(id)) {
      return res.status(400).json({ error: 'Invalid media ID format' });
    }
    
    // Find the media
    const media = await Media.findById(id);
    if (!media) {
      return res.status(404).json({ error: 'Media not found' });
    }
    
    // Check permissions: must be admin OR media owner OR verified creator
    if (!canEditMedia(req.user, media)) {
      return res.status(403).json({ error: 'Not authorized to edit this media' });
    }
    
    // Check if file was uploaded
    if (!req.file) {
      return res.status(400).json({ error: 'No cover art file uploaded' });
    }
    
    try {
      console.log('🖼️ Processing cover art upload for media:', id);
      
      // Upload cover art to R2 manually
      const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');
      const s3Client = new S3Client({
        region: 'auto',
        endpoint: process.env.R2_ENDPOINT,
        credentials: {
          accessKeyId: process.env.R2_ACCESS_KEY_ID,
          secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
        },
      });
      
      const coverArtKey = buildReadableCoverKey({
        title: media.title,
        artist: media.artist,
        ext: path.extname(req.file.originalname) || '.jpg',
        uuid: media.uuid,
      });

      const coverArtCommand = new PutObjectCommand({
        Bucket: process.env.R2_BUCKET_NAME,
        Key: coverArtKey,
        Body: req.file.buffer,
        ContentType: req.file.mimetype,
        ACL: 'public-read',
        CacheControl: 'public, max-age=31536000'
      });
      
      await s3Client.send(coverArtCommand);
      const coverArtUrl = getPublicUrl(coverArtKey);
      
      // Update media with cover art URL
      media.coverArt = coverArtUrl;
      await media.save();
      
      console.log(`✅ Cover art uploaded and saved: ${coverArtUrl}`);
      
      res.json({
        success: true,
        coverArt: coverArtUrl,
        message: 'Cover art uploaded successfully'
      });
    } catch (uploadError) {
      console.error('❌ Error uploading cover art:', uploadError.message);
      res.status(500).json({ 
        error: 'Failed to upload cover art',
        details: uploadError.message 
      });
    }
  } catch (error) {
    console.error('Error uploading cover art:', error);
    res.status(500).json({ 
      error: 'Failed to upload cover art',
      details: error.message 
    });
  }
});

// @route   DELETE /api/media/:id/cover-art
// @desc    Remove cover art and reset to default fallback image
// @access  Private (Admin or media owner or verified creator)
router.delete('/:id/cover-art', authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user._id;

    if (!isValidObjectId(id)) {
      return res.status(400).json({ error: 'Invalid media ID format' });
    }

    const media = await Media.findById(id);
    if (!media) {
      return res.status(404).json({ error: 'Media not found' });
    }

    if (!canEditMedia(req.user, media)) {
      return res.status(403).json({ error: 'Not authorized to edit this media' });
    }

    const oldCoverArt = media.coverArt;
    if (oldCoverArt === DEFAULT_COVER_ART) {
      return res.json({
        success: true,
        coverArt: DEFAULT_COVER_ART,
        message: 'Cover art already using default'
      });
    }

    media.coverArt = DEFAULT_COVER_ART;

    if (!media.editHistory) {
      media.editHistory = [];
    }
    media.editHistory.push({
      editedBy: userId,
      editedAt: new Date(),
      changes: [{
        field: 'coverArt',
        oldValue: oldCoverArt,
        newValue: DEFAULT_COVER_ART
      }]
    });

    await media.save();

    console.log(`✅ Cover art removed for media ${id}, reset to default`);

    res.json({
      success: true,
      coverArt: DEFAULT_COVER_ART,
      message: 'Cover art removed and reset to default'
    });
  } catch (error) {
    console.error('Error removing cover art:', error);
    res.status(500).json({
      error: 'Failed to remove cover art',
      details: error.message
    });
  }
});

// @route   GET /api/media/:mediaId/comments
// @desc    Get all comments for a media item
// @access  Public
router.get('/:mediaId/comments', async (req, res) => {
  try {
    const { mediaId } = req.params;
    const { page = 1, limit = 20, sortBy = 'createdAt', sortOrder = 'desc' } = req.query;

    let media = await findMediaByParam(mediaId);
    if (!media) {
      return res.status(404).json({ error: 'Media not found' });
    }

    // Build sort object
    const sortObj = {};
    sortObj[sortBy] = sortOrder === 'desc' ? -1 : 1;

    // Pagination
    const skip = (parseInt(page) - 1) * parseInt(limit);

    const blockedIds = req.user ? [...(await getBlockedUserIds(req.user._id))] : [];
    const commentQuery = {
      mediaId: media._id,
      parentCommentId: null,
      isDeleted: false,
      ...(blockedIds.length ? { userId: { $nin: blockedIds } } : {}),
    };

    // Fetch comments
    const comments = await Comment.find(commentQuery)
      .populate('userId', 'username profilePic uuid')
      .sort(sortObj)
      .skip(skip)
      .limit(parseInt(limit));

    // Get total count
    const totalComments = await Comment.countDocuments(commentQuery);

    res.json({
      message: 'Comments fetched successfully',
      comments,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total: totalComments,
        pages: Math.ceil(totalComments / parseInt(limit)),
      },
    });

  } catch (error) {
    console.error('Error fetching comments:', error);
    res.status(500).json({ error: 'Error fetching comments', details: error.message });
  }
});

// @route   POST /api/media/:mediaId/comments
// @desc    Create a new comment on a media item
// @access  Private (requires authentication)
router.post('/:mediaId/comments', authMiddleware, async (req, res) => {
  try {
    const { mediaId } = req.params;
    const { content, parentCommentId } = req.body;
    const userId = req.user._id;

    // Validate content
    if (!content || content.trim().length === 0) {
      return res.status(400).json({ error: 'Comment content is required' });
    }

    if (content.length > 1000) {
      return res.status(400).json({ error: 'Comment must be less than 1000 characters' });
    }

    let media = await findMediaByParam(mediaId);
    if (!media) {
      return res.status(404).json({ error: 'Media not found' });
    }

    if (parentCommentId) {
      const parent = await Comment.findById(parentCommentId).select('userId');
      if (parent?.userId && (await isBlockedBetween(userId, parent.userId))) {
        return res.status(403).json({
          error: 'You cannot reply to this comment',
          code: 'USER_BLOCKED',
        });
      }
    }

    // Create comment with mediaId
    const comment = new Comment({
      content: content.trim(),
      userId,
      mediaId: media._id,
      parentCommentId: parentCommentId || null,
    });

    await comment.save();

    // Populate user data for response
    await comment.populate('userId', 'username profilePic uuid');

    // Send notification if this is a reply to another comment
    if (parentCommentId) {
      try {
        const notificationService = require('../services/notificationService');
        const parentComment = await Comment.findById(parentCommentId);
        if (parentComment && parentComment.userId.toString() !== userId.toString()) {
          notificationService.notifyCommentReply(
            parentComment.userId.toString(),
            userId.toString(),
            media._id.toString(),
            parentCommentId,
            comment._id.toString(),
            media.title
          ).catch(err => console.error('Error sending comment reply notification:', err));
        }
      } catch (error) {
        console.error('Error setting up comment reply notification:', error);
      }
    }

    res.status(201).json({
      message: 'Comment created successfully',
      comment,
    });

  } catch (error) {
    console.error('Error creating comment:', error);
    res.status(500).json({ error: 'Error creating comment', details: error.message });
  }
});

function sendTimelineError(res, error, fallback) {
  const status = error.status || 500;
  if (status >= 500) {
    console.error(fallback, error);
    return res.status(500).json({ error: fallback, details: error.message });
  }
  return res.status(status).json({ error: error.message, code: error.code });
}

// @route   GET /api/media/:mediaId/timeline
// @desc    Tip marks on a tune. A note is optional.
// @access  Public (viewer.canMark when signed in)
router.get('/:mediaId/timeline', async (req, res) => {
  try {
    const media = await findMediaByParam(req.params.mediaId);
    if (!media) {
      return res.status(404).json({ error: 'Media not found' });
    }
    const blockedIds = req.user ? [...(await getBlockedUserIds(req.user._id))] : [];
    const timeline = await listTimelineMarks(media._id, {
      viewerId: req.user?._id || null,
      blockedUserIds: blockedIds,
    });
    res.json(timeline);
  } catch (error) {
    sendTimelineError(res, error, 'Error fetching timeline');
  }
});

// @route   POST /api/media/:mediaId/timeline
// @desc    Drop a mark using an unused tip. Note is optional.
// @access  Private
router.post('/:mediaId/timeline', authMiddleware, async (req, res) => {
  try {
    const media = await findMediaByParam(req.params.mediaId);
    if (!media) {
      return res.status(404).json({ error: 'Media not found' });
    }
    const mark = await createTimelineMark({
      media,
      userId: req.user._id,
      timestampSeconds: req.body?.timestampSeconds,
      note: req.body?.note,
      bidId: req.body?.bidId,
    });
    res.status(201).json({ mark });
  } catch (error) {
    sendTimelineError(res, error, 'Error creating timeline mark');
  }
});

// @route   DELETE /api/media/:mediaId/timeline/:markId
// @desc    Remove your mark. The tip stays; it can hold a new mark.
// @access  Private
router.delete('/:mediaId/timeline/:markId', authMiddleware, async (req, res) => {
  try {
    const { markId } = req.params;
    if (!isValidObjectId(markId)) {
      return res.status(400).json({ error: 'Invalid mark ID format' });
    }
    const media = await findMediaByParam(req.params.mediaId);
    if (!media) {
      return res.status(404).json({ error: 'Media not found' });
    }
    const result = await deleteTimelineMark({
      mediaId: media._id,
      markId,
      userId: req.user._id,
    });
    res.json(result);
  } catch (error) {
    sendTimelineError(res, error, 'Error deleting timeline mark');
  }
});

// @route   POST /api/comments/:commentId/like
// @desc    Like/unlike a comment
// @access  Private (requires authentication)
router.post('/comments/:commentId/like', authMiddleware, async (req, res) => {
  try {
    const { commentId } = req.params;
    const userId = req.user._id;

    if (!isValidObjectId(commentId)) {
      return res.status(400).json({ error: 'Invalid comment ID format' });
    }

    const comment = await Comment.findById(commentId);
    if (!comment) {
      return res.status(404).json({ error: 'Comment not found' });
    }

    // Check if user already liked the comment
    const hasLiked = comment.likes.includes(userId);

    if (hasLiked) {
      // Unlike
      comment.likes.pull(userId);
    } else {
      // Like
      comment.likes.push(userId);
    }

    await comment.save();
    await comment.populate('userId', 'username profilePic uuid');

    res.json({
      message: hasLiked ? 'Comment unliked' : 'Comment liked',
      comment,
      hasLiked: !hasLiked,
    });

  } catch (error) {
    console.error('Error toggling comment like:', error);
    res.status(500).json({ error: 'Error toggling comment like', details: error.message });
  }
});

// @route   DELETE /api/comments/:commentId
// @desc    Delete a comment (soft delete)
// @access  Private (comment owner only)
router.delete('/comments/:commentId', authMiddleware, async (req, res) => {
  try {
    const { commentId } = req.params;
    const userId = req.user._id;

    if (!isValidObjectId(commentId)) {
      return res.status(400).json({ error: 'Invalid comment ID format' });
    }

    const comment = await Comment.findById(commentId);
    if (!comment) {
      return res.status(404).json({ error: 'Comment not found' });
    }

    // Check if user owns the comment
    if (comment.userId.toString() !== userId.toString()) {
      return res.status(403).json({ error: 'You can only delete your own comments' });
    }

    // Soft delete
    comment.isDeleted = true;
    comment.deletedAt = new Date();
    await comment.save();

    res.json({
      message: 'Comment deleted successfully',
    });

  } catch (error) {
    console.error('Error deleting comment:', error);
    res.status(500).json({ error: 'Error deleting comment', details: error.message });
  }
});

// @route   POST /api/media/:mediaId/tag-claims
// @desc    Tipper claims tags (post-tip) and/or agrees with top £-backed tags
// @access  Private
router.post('/:mediaId/tag-claims', authMiddleware, async (req, res) => {
  try {
    const { mediaId } = req.params;
    const { tags, agreeTop, agreeLimit } = req.body || {};
    const userId = req.user._id;

    const media = await findMediaByParam(mediaId, { select: '_id' });
    if (!media) {
      return res.status(404).json({ error: 'Media not found' });
    }

    const hasTags = Array.isArray(tags) && tags.length > 0;
    if (!hasTags && !agreeTop) {
      return res.status(400).json({
        error: 'Provide tags and/or agreeTop: true',
      });
    }

    const mediaTagClaimService = require('../services/mediaTagClaimService');
    const result = await mediaTagClaimService.claimTagsForTipper({
      userId,
      mediaId: media._id,
      tags: hasTags ? tags : [],
      agreeTop: Boolean(agreeTop),
      agreeLimit: agreeLimit != null ? Number(agreeLimit) : 5,
    });

    try {
      const tagRankingsService = require('../services/tagRankingsService');
      tagRankingsService.invalidateUserTagRankings(userId).catch(() => {});
      tagRankingsService
        .calculateAndUpdateUserTagRankings(userId, 10, true)
        .catch((err) => console.error('Failed to recalculate tag rankings:', err));
    } catch (rankError) {
      console.error('Error scheduling tag rankings after claim:', rankError);
    }

    // Auto-join tag parties for newly claimed tags (async)
    if (result.claimedTags?.length) {
      try {
        const { autoJoinTagParties } = require('../services/partyAutoJoinService');
        const User = require('../models/User');
        const refreshedUser = await User.findById(userId);
        if (refreshedUser && result.media) {
          autoJoinTagParties(refreshedUser, result.media).catch((error) => {
            console.error('Failed to auto-join tag parties after claim:', error);
          });
        }
      } catch (joinError) {
        console.error('Error setting up tag party auto-join after claim:', joinError);
      }
    }

    res.json({
      message: 'Tags claimed successfully',
      claimedTags: result.claimedTags,
      tags: result.tags,
      elements: result.elements,
      rankedTags: result.rankedTags,
      userTipPence: result.userTipPence,
    });
  } catch (error) {
    console.error('Error claiming media tags:', error);
    const status = error.status || 500;
    res.status(status).json({
      error: error.message || 'Failed to claim tags',
    });
  }
});

// @route   POST /api/media/:mediaId/global-bid
// @desc    Place a global bid (chart support) on a media item
// @access  Private
router.post('/:mediaId/global-bid', authMiddleware, async (req, res) => {
  try {
    const { mediaId } = req.params;
    const { amount, externalMedia, tags, currentLocation } = req.body;
    const userId = req.user._id;

    // Validate amount
    if (!amount || amount < 0.01) {
      return res.status(400).json({ error: 'Minimum bid is £0.01' });
    }

    // Get user and check balance
    const User = require('../models/User');
    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Convert bid amount from pounds to pence (user input is in pounds)
    const bidAmountPence = Math.round(amount * 100);
    
    // Balance is already stored in pence
    if (user.balance < bidAmountPence) {
      return res.status(400).json({ 
        error: 'Insufficient balance',
        required: amount,
        available: user.balance / 100  // Convert to pounds for error message
      });
    }

    const { isUuidString, isMongoObjectIdString } = require('../utils/identifierFormat');
    let media = (mediaId && mediaId !== 'external')
      ? await findMediaByParam(mediaId)
      : null;
    const isExternalRequest = !media && Boolean(externalMedia) && !isUuidString(mediaId) && !isMongoObjectIdString(mediaId);

    if (!media && isExternalRequest) {
      if (!externalMedia) {
        return res.status(400).json({ error: 'External media metadata is required to create a new track.' });
      }

      const { title, artist, sources, coverArt, duration, tags, category, externalIds, album, releaseDate, releaseYear, releaseDatePrecision } = externalMedia;
      if (!title || !artist) {
        return res.status(400).json({ error: 'Title and artist are required for new media.' });
      }

      const externalIdEntries = externalIds && typeof externalIds === 'object'
        ? Object.entries(externalIds).filter(([, value]) => !!value)
        : [];

      const sourceEntries = sources && typeof sources === 'object'
        ? Object.entries(sources).filter(([, url]) => !!url)
        : [];

      if (externalIdEntries.length > 0) {
        const externalLookup = externalIdEntries.map(([key, value]) => ({ [`externalIds.${key}`]: value }));
        media = await Media.findOne({ $or: externalLookup });
      }

      if (!media) {
        media = await Media.findOne({
          title,
          'artist.name': artist
        });
      }

      if (!media && sourceEntries.length === 0 && externalIdEntries.length === 0) {
        return res.status(400).json({ error: 'A music source or catalog identifier is required for new media.' });
      }

      if (!media) {
        const sourcesMap = new Map(sourceEntries);
        const externalIdsMap = new Map(externalIdEntries);
        const parsedRelease = parseReleaseDate(
          releaseDate || (releaseYear ? String(releaseYear) : null),
          releaseDatePrecision || null
        );
        const releaseSource = externalIds?.spotify || sources?.spotify
          ? 'spotify'
          : (externalIds?.musicbrainz ? 'musicbrainz' : null);

        const seededChips = applyTipChipsToMedia(
          { tags: [], elements: [] },
          Array.isArray(tags) ? tags : []
        );

        media = new Media({
          title,
          artist: [{ name: artist, userId: null, verified: false }],
          coverArt: coverArt || DEFAULT_COVER_ART,
          duration: duration || 0,
          sources: sourcesMap,
          externalIds: externalIdsMap,
          tags: seededChips.tags,
          elements: seededChips.elements,
          category: category || 'Music',
          album: album || null,
          releaseDate: parsedRelease.releaseDate,
          releaseYear: parsedRelease.releaseYear || releaseYear || null,
          releaseDatePrecision: parsedRelease.precision,
          releaseDateSource: releaseSource,
          addedBy: userId,
          globalMediaAggregate: 0,
          contentType: ['music'],
          contentForm: ['tune'],
          mediaType: ['mp3'],
          rightsStatus: 'pending',
          rightsCleared: false,
        });

        await media.save();
        console.log(`✅ Created new media via global bid: "${media.title}" (${media._id})`);
      }
    }

    if (!media) {
      return res.status(404).json({ error: 'Media not found' });
    }

    if (media.status === 'deleted' || media.status === 'vetoed') {
      return res.status(404).json({ error: 'Media not found' });
    }

    let tipChipsAdded = false;
    if (media && Array.isArray(tags) && tags.length > 0) {
      const applied = applyTipChipsToMedia(media, tags);
      if (applied.didAddTag || applied.didAddElement) {
        media.tags = applied.tags;
        media.elements = applied.elements;
        tipChipsAdded = true;
        if (applied.didAddElement) {
          console.log(
            `✅ Merged tip elements into media: "${media.title}" → [${applied.elements.join(', ')}]`
          );
        }
      }
    }

    // Load only the fields needed to construct the bid. The Global Party's
    // embedded media array can be very large.
    const Party = require('../models/Party');
    const globalParty = await Party.getGlobalPartyForBid();
    
    if (!globalParty) {
      return res.status(500).json({ error: 'Global Party not found. Please contact support.' });
    }

    const partyAlreadyHasMedia = await Party.exists({
      _id: globalParty._id,
      'media.mediaId': media._id
    });

    const { assertWelcomeMediaSpend, sendPolicyError } = require('../utils/welcomeCreditPolicy');
    try {
      await assertWelcomeMediaSpend({ user, amountPence: bidAmountPence, media });
    } catch (policyErr) {
      if (sendPolicyError(res, policyErr)) return;
      throw policyErr;
    }
    
    // Create bid using standard party bid flow
    const Bid = require('../models/Bid');
    const { peekWelcomeCreditApplied, persistWalletSpend } = require('../utils/welcomeCreditHelper');
    // Store amount in pence (convert from pounds input)
    const bid = new Bid({
      userId,
      partyId: globalParty._id,
      mediaId: media._id,
      amount: bidAmountPence, // Store in pence
      welcomeCreditAppliedPence: peekWelcomeCreditApplied(user, bidAmountPence),
      status: 'active',
      bidScope: 'global', // Mark as global bid
      username: user.username,
      partyName: globalParty.name, // 'Global Party'
      partyType: globalParty.type, // 'global'
      mediaTitle: media.title,
      mediaArtist: media.artist?.[0]?.name || 'Unknown',
      mediaCoverArt: media.coverArt,
      isInitialBid: !partyAlreadyHasMedia,
      mediaContentType: media.contentType,
      mediaContentForm: media.contentForm,
      mediaDuration: media.duration,
      ...require('../utils/locationUtils').buildBidLocationSnapshot(user, currentLocation),
    });

    await bid.save();

    // Hybrid: only tips that include tags create £-backed claims (no auto-back).
    // One ranking query covers both the response and the "agree" suggestions.
    let rankedTags = [];
    let suggestedAgreeTags = [];
    const mediaTagClaimService = require('../services/mediaTagClaimService');
    if (Array.isArray(tags) && tags.length > 0) {
      try {
        await mediaTagClaimService.incrementClaimsForTags({
          userId,
          mediaId: media._id,
          tags,
          amountPence: bidAmountPence,
          bidId: bid._id,
          source: 'tip',
        });
      } catch (claimError) {
        console.error('Failed to record tip tag claims:', claimError);
      }
    }
    try {
      rankedTags = await mediaTagClaimService.getRankedTagsForMedia(media._id, { limit: 12 });
      if (!(Array.isArray(tags) && tags.length > 0)) {
        suggestedAgreeTags = rankedTags.slice(0, 5).map((row) => row.tag).filter(Boolean);
      }
    } catch (claimError) {
      console.error('Failed to load ranked tags for tip:', claimError);
    }

    // ✅ OPTIMIZED: TuneBytes will be calculated async after response (non-blocking)

    // Allocate artist escrow for this bid (async, don't block response)
    try {
      const artistEscrowService = require('../services/artistEscrowService');
      artistEscrowService.allocateEscrowForBid(bid._id, media._id, bidAmountPence).catch(error => {
        console.error('Failed to allocate escrow for bid:', bid._id, error);
        // Don't fail the bid if escrow allocation fails - log and continue
      });
    } catch (error) {
      console.error('Error setting up escrow allocation:', error);
      // Don't fail the bid if escrow setup fails
    }

    // Invalidate and recalculate tag rankings for this user (async, don't block response)
    try {
      const tagRankingsService = require('../services/tagRankingsService');
      tagRankingsService.invalidateUserTagRankings(userId).catch(error => {
        console.error('Failed to invalidate tag rankings:', error);
      });
      // Recalculate tag rankings in background
      tagRankingsService.calculateAndUpdateUserTagRankings(userId, 10, true).catch(error => {
        console.error('Failed to recalculate tag rankings:', error);
      });
    } catch (error) {
      console.error('Error setting up tag rankings calculation:', error);
    }

    // Update label stats if media has a label (async, don't block response)
    try {
      const labelStatsService = require('../services/labelStatsService');
      if (media.label && Array.isArray(media.label) && media.label.length > 0) {
        // Get all unique labelIds from media's label array
        const labelIds = media.label
          .map(l => l.labelId)
          .filter(id => id != null)
          .filter((id, index, self) => self.indexOf(id) === index); // Remove duplicates
        
        // Update stats for each label
        labelIds.forEach(labelId => {
          labelStatsService.calculateAndUpdateLabelStats(labelId).catch(error => {
            console.error(`Failed to update stats for label ${labelId}:`, error);
          });
        });
      }
    } catch (error) {
      console.error('Error setting up label stats calculation:', error);
    }

    const { isNewMedia: isNewGlobalPartyMedia } = await Party.addGlobalBidToMedia({
      partyId: globalParty._id,
      media,
      bid,
      userId,
      amount: bidAmountPence
    });

    // Store previous top bid info for outbid notification
    const previousTopBidAmount = media.globalMediaBidTop || 0; // Already in pence
    const previousTopBidderId = media.globalMediaBidTopUser;
    const wasNewTopBid = bidAmountPence > previousTopBidAmount; // Compare pence to pence

    // Capture PRE balances before the wallet debit. The ledger write itself
    // waits until after the response: it reloads user and media and sums every
    // active bid on the platform, which the tipper does not need to wait for.
    const userBalancePre = user.balance;
    const mediaAggregatePre = media.globalMediaAggregate || 0;

    const mediaUpdate = { $push: { bids: bid._id } };
    const mediaSet = {};
    if (tipChipsAdded) {
      mediaSet.tags = media.tags;
      mediaSet.elements = media.elements;
    }
    if (wasNewTopBid) {
      media.globalMediaBidTop = bidAmountPence;
      media.globalMediaBidTopUser = userId;
      mediaSet.globalMediaBidTop = bidAmountPence;
      mediaSet.globalMediaBidTopUser = userId;
    }
    if (Object.keys(mediaSet).length > 0) {
      mediaUpdate.$set = mediaSet;
    }
    await Media.updateOne({ _id: media._id }, mediaUpdate);

    if (tipChipsAdded && Array.isArray(media.tags) && media.tags.length > 0) {
      const tagsForParties = media.tags.slice();
      const contentType = media.contentType;
      const contentForm = media.contentForm;
      setImmediate(() => {
        const isMusic = Array.isArray(contentType)
          ? contentType.includes('music')
          : contentType === 'music';
        const podcastForms = ['podcast', 'podcastseries', 'episode', 'podcastepisode'];
        const isPodcast = Array.isArray(contentForm)
          ? contentForm.some((form) => podcastForms.includes(form))
          : podcastForms.includes(contentForm);
        if (!isMusic || isPodcast) return;
        const tagPartyService = require('../services/tagPartyService');
        tagPartyService.checkAndCreateTagParties(tagsForParties).catch((error) => {
          console.error('Error creating tag parties after tip:', error);
        });
      });
    }

    // Send notifications (async, don't block response)
    try {
      const notificationService = require('../services/notificationService');
      
      // Notify media owner if bidder is not the owner
      const mediaOwnerId = media.addedBy?.toString() || media.addedBy?._id?.toString();
      if (mediaOwnerId && mediaOwnerId !== userId.toString()) {
        notificationService.notifyBidReceived(
          mediaOwnerId,
          userId.toString(),
          media._id.toString(),
          bid._id.toString(),
          bidAmountPence, // Use pence
          media.title
        ).catch(err => console.error('Error sending bid received notification:', err));
      }
      
      // Notify previous top bidder if they were outbid (and it's not the same user)
      if (wasNewTopBid && previousTopBidderId && previousTopBidderId.toString() !== userId.toString()) {
        notificationService.notifyOutbid(
          previousTopBidderId.toString(),
          media._id.toString(),
          bid._id.toString(),
          bidAmountPence, // Use pence
          media.title
        ).catch(err => console.error('Error sending outbid notification:', err));
      }
    } catch (error) {
      console.error('Error setting up notifications:', error);
    }

    // Atomic debit. A lost race refunds the bid.
    await persistWalletSpend(user, bidAmountPence, bid);

    const ledgerSnapshot = {
      userId,
      mediaId: media._id,
      partyId: globalParty._id,
      bidId: bid._id,
      amount: bidAmountPence,
      userBalancePre,
      mediaAggregatePre,
      isNewGlobalPartyMedia,
    };
    setImmediate(() => {
      Bid.sumActiveAmount({
        userId: ledgerSnapshot.userId,
        excludeBidId: ledgerSnapshot.bidId,
      })
        .then((userAggregatePre) => {
          const tuneableLedgerService = require('../services/tuneableLedgerService');
          return tuneableLedgerService.createTipEntry({
            userId: ledgerSnapshot.userId,
            mediaId: ledgerSnapshot.mediaId,
            partyId: ledgerSnapshot.partyId,
            bidId: ledgerSnapshot.bidId,
            amount: ledgerSnapshot.amount,
            userBalancePre: ledgerSnapshot.userBalancePre,
            userAggregatePre,
            mediaAggregatePre: ledgerSnapshot.mediaAggregatePre,
            userTuneBytesPre: null,
            userTuneBytesPost: null,
            referenceTransactionId: ledgerSnapshot.bidId,
            metadata: {
              bidScope: 'global',
              isNewMedia: ledgerSnapshot.isNewGlobalPartyMedia,
              platform: 'global-bid',
              tunebytesCalculatedAsync: true,
            },
          });
        })
        .then(() => {
          console.log(`✅ Ledger entry created for global bid ${ledgerSnapshot.bidId}`);
        })
        .catch((error) => {
          console.error('❌ Failed to create ledger entry for global bid:', ledgerSnapshot.bidId);
          console.error('Ledger error details:', {
            userId: ledgerSnapshot.userId,
            mediaId: ledgerSnapshot.mediaId,
            bidId: ledgerSnapshot.bidId,
            amount: ledgerSnapshot.amount,
            userBalancePre: ledgerSnapshot.userBalancePre,
            mediaAggregatePre: ledgerSnapshot.mediaAggregatePre,
            error: error.message,
            stack: error.stack,
          });
        });
    });

    // Settle TuneBytes after the response path. Idempotency is enforced by the
    // TuneBytes transaction model, so retries cannot award the bid twice.
    setImmediate(() => {
      const tuneBytesService = require('../services/tuneBytesService');
      tuneBytesService.awardTuneBytesForBid(bid._id).catch(error => {
        console.error('Failed to calculate/award TuneBytes for global bid:', bid._id, error);
      });
    });

    // Send high-value bid notification
    // Note: bid.amount is in pence, threshold is in pounds (£10 = 1000 pence)
    const { sendHighValueBidNotification } = require('../utils/emailService');
    const HIGH_VALUE_THRESHOLD_PENCE = 1000; // £10 in pence
    if (bidAmountPence >= HIGH_VALUE_THRESHOLD_PENCE) {
      setImmediate(() => {
        sendHighValueBidNotification(bid, media, user, 10).catch(emailError => {
          console.error('Failed to send high-value bid notification:', emailError);
        });
      });
    }

    if (req.body?.moment) {
      const { attachTipMoment } = require('../utils/timelineMarks');
      await attachTipMoment({ media, userId, bid, moment: req.body.moment });
    }

    res.json({
      message: 'Global bid placed successfully',
      bid,
      updatedBalance: user.balance,
      globalPartyId: globalParty._id,
      media: {
        _id: media._id,
        uuid: media.uuid,
        tags: media.tags || [],
        elements: media.elements || [],
        globalMediaAggregate: media.globalMediaAggregate,
      },
      rankedTags,
      suggestedAgreeTags,
      // Client can offer "agree with top tags" when the tipper skipped tags.
      canAgreeTopTags:
        !(Array.isArray(tags) && tags.length > 0) && suggestedAgreeTags.length > 0,
    });
  } catch (error) {
    console.error('Error placing global bid:', error);
    const { sendPolicyError } = require('../utils/welcomeCreditPolicy');
    if (sendPolicyError(res, error)) return;
    res.status(error.status || 500).json({ error: error.message || 'Failed to place global bid', details: error.message });
  }
});

// @route   GET /api/media/:mediaId/top-parties
// @desc    Get top parties where this media appears
// @access  Public
router.get('/:mediaId/top-parties', async (req, res) => {
  try {
    const { mediaId } = req.params;
    const { limit = 10 } = req.query;

    console.log('🎪 Top parties request for media:', mediaId);

    const media = await findMediaByParam(mediaId, { select: '_id' });
    if (!media) {
      return res.status(404).json({ error: 'Media not found' });
    }
    const actualMediaId = media._id;

    console.log('✅ Using media ID:', actualMediaId);

    // Find all parties that contain this media
    const Party = require('../models/Party');
    // TODO: Exclude Global Party once we have many parties
    // const GLOBAL_PARTY_ID = '67c6a02895baad05d3a97cf4';
    
    const parties = await Party.find({
      'media.mediaId': actualMediaId,
      status: { $in: ['active', 'scheduled'] }
      // _id: { $ne: GLOBAL_PARTY_ID } // Temporarily include Global Party for visibility
    })
      .populate('host', 'username uuid profilePic')
      .lean();

    console.log('📊 Found parties containing this media:', parties.length);

    // Extract party info and bid totals for this media
    const partyStats = parties.map(party => {
      const mediaEntry = party.media.find(m => m.mediaId.toString() === actualMediaId.toString());
      console.log(`  Party "${party.name}": aggregate=${mediaEntry?.partyMediaAggregate || 0}, bids=${mediaEntry?.partyBids?.length || 0}`);
      return {
        _id: party._id,
        name: party.name,
        location: party.location,
        host: party.host,
        partyMediaAggregate: mediaEntry?.partyMediaAggregate || 0,
        bidCount: mediaEntry?.partyBids?.length || 0,
        status: party.status
      };
    })
      .filter(p => p.partyMediaAggregate > 0) // Only include parties with bids
      .sort((a, b) => b.partyMediaAggregate - a.partyMediaAggregate) // Sort by bid total
      .slice(0, parseInt(limit) || 10);

    console.log('✅ Returning', partyStats.length, 'parties with bids');

    res.json({
      parties: partyStats
    });
  } catch (error) {
    console.error('Error fetching top parties:', error);
    res.status(500).json({ error: 'Failed to fetch top parties' });
  }
});

// @route   GET /api/media/:mediaId/tag-rankings
// @desc    Get tag rankings for a specific media item
// @access  Public
router.get('/:mediaId/tag-rankings', async (req, res) => {
  try {
    const { mediaId } = req.params;

    console.log('🏷️ Tag rankings request for media:', mediaId);

    const resolved = await findPlayableMedia(mediaId);
    if (!resolved) {
      return res.status(404).json({ error: 'Media not found' });
    }
    const actualMediaId = resolved._id;

    const media = await Media.findById(actualMediaId)
      .populate('podcastSeries', 'title coverArt genres tags')
      .lean();
    if (!media) {
      return res.status(404).json({ error: 'Media not found' });
    }

    const { getMediaTagRankings } = require('../services/mediaTagRankingsService');
    const tagRankings = await getMediaTagRankings(media);

    console.log('✅ Returning', tagRankings.length, 'tag rankings');

    res.json({
      tagRankings
    });
  } catch (error) {
    console.error('Error fetching tag rankings:', error);
    res.status(500).json({ error: 'Failed to fetch tag rankings' });
  }
});

// @route   GET /api/media/:mediaId/location-rankings
// @desc    Get primaryLocation place rankings for a media item (city / region / country chips)
// @access  Public
// @query   limit — max rankings to return (default 3, max 5)
router.get('/:mediaId/location-rankings', async (req, res) => {
  try {
    const { mediaId } = req.params;
    const { limit } = req.query;

    console.log('📍 Location rankings request for media:', mediaId);

    const resolved = await findPlayableMedia(mediaId);
    if (!resolved) {
      return res.status(404).json({ error: 'Media not found' });
    }
    const actualMediaId = resolved._id;

    const media = await Media.findById(actualMediaId)
      .select('_id primaryLocation globalMediaAggregate contentType contentForm status')
      .lean();
    if (!media) {
      return res.status(404).json({ error: 'Media not found' });
    }

    if (!media.primaryLocation?.placeId) {
      return res.json({ locationRankings: [] });
    }

    const { getMediaLocationRankings } = require('../services/locationProfileService');
    const locationRankings = await getMediaLocationRankings(media, {
      limit: limit != null ? parseInt(limit, 10) : 3,
      minTotal: 2,
    });

    console.log('✅ Returning', locationRankings.length, 'location rankings');

    res.json({ locationRankings });
  } catch (error) {
    console.error('Error fetching location rankings:', error);
    res.status(500).json({ error: 'Failed to fetch location rankings' });
  }
});

// @route   POST /api/media/:mediaId/tip-projection
// @desc    Where this tip amount lands on tip charts, priced once per open
// @access  Private
router.post('/:mediaId/tip-projection', authMiddleware, async (req, res) => {
  try {
    const media = await findPlayableMedia(req.params.mediaId);
    if (!media) {
      return res.status(404).json({ error: 'Media not found' });
    }
    const { projectTipPlacement } = require('../services/tipProjectionService');
    const projection = await projectTipPlacement(media, req.body || {});
    res.json(projection);
  } catch (error) {
    const status = error.status || 500;
    if (status >= 500) console.error('Error projecting tip placement:', error);
    res.status(status).json({ error: error.message || 'Could not project this tip' });
  }
});

// @route   GET /api/media/:mediaId/champions
// @desc    Tip-aggregate champions for a media item (global or Mapbox place scope)
// @access  Public
// @query   locationPlaceId — optional Mapbox place id; tip-scoped champions (tippers in place and below)
// @query   limit — max rankings (default 10, max 50)
router.get('/:mediaId/champions', async (req, res) => {
  try {
    const { mediaId } = req.params;
    const { locationPlaceId, limit } = req.query;

    const { getMediaChampions } = require('../services/mediaChampionsService');
    const result = await getMediaChampions(mediaId, {
      locationPlaceId,
      limit,
    });

    if (!result) {
      return res.status(404).json({ error: 'Media not found' });
    }

    res.json(result);
  } catch (error) {
    console.error('Error fetching media champions:', error);
    res.status(500).json({ error: 'Failed to fetch media champions' });
  }
});

// @route   GET /api/media/admin/stats
// @desc    Get media statistics (admin only)
// @access  Private (Admin)
router.get('/admin/stats', authMiddleware, async (req, res) => {
  try {
    // Check if user is admin
    if (!req.user.role || !req.user.role.includes('admin')) {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const totalMedia = await Media.countDocuments({ contentType: { $in: ['music'] } });
    let playStats = { playsToday: 0, playsThisWeek: 0, uniqueListenersThisWeek: 0 };
    try {
      const { getPlayOverview } = require('../services/listeningHistoryService');
      playStats = await getPlayOverview();
    } catch (playError) {
      console.error('Error fetching play overview:', playError);
    }

    res.json({
      totalMedia,
      ...playStats,
    });
  } catch (error) {
    console.error('Error fetching media stats:', error);
    res.status(500).json({ error: 'Failed to fetch media stats' });
  }
});

// @route   GET /api/media/admin/:mediaId/plays
// @desc    Listening sessions for one tune (admin only)
// @access  Private (Admin)
router.get('/admin/:mediaId/plays', authMiddleware, async (req, res) => {
  try {
    if (!req.user.role || !req.user.role.includes('admin')) {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const { listMediaPlaySessions } = require('../services/listeningHistoryService');
    const countedParam = req.query.counted;
    const countedOnly = countedParam === undefined
      ? true
      : !['false', '0', 'all'].includes(String(countedParam).toLowerCase());

    const data = await listMediaPlaySessions(req.params.mediaId, {
      page: req.query.page,
      limit: req.query.limit,
      countedOnly,
    });
    res.json(data);
  } catch (error) {
    const { ListeningHistoryError } = require('../services/listeningHistoryService');
    if (error instanceof ListeningHistoryError) {
      return res.status(error.status).json({ error: error.message });
    }
    console.error('Error fetching media plays:', error);
    res.status(500).json({ error: 'Failed to fetch media plays' });
  }
});

// @route   GET /api/media/admin/likely-duplicates
// @desc    Clusters of likely duplicate media (ISRC / exact title+artist)
// @access  Private (Admin)
router.get('/admin/likely-duplicates', authMiddleware, async (req, res) => {
  try {
    if (!req.user.role || !req.user.role.includes('admin')) {
      return res.status(403).json({ error: 'Admin access required' });
    }
    const mediaMergeService = require('../services/mediaMergeService');
    const data = await mediaMergeService.findLikelyDuplicates({ limit: req.query.limit });
    res.json(data);
  } catch (error) {
    console.error('Error finding likely duplicates:', error);
    res.status(500).json({ error: error.message || 'Failed to find duplicates' });
  }
});

// @route   GET /api/media/admin/enrichment
// @desc    List metadata enrichment queue items
// @access  Private (Admin)
router.get('/admin/enrichment', authMiddleware, async (req, res) => {
  try {
    if (!req.user.role || !req.user.role.includes('admin')) {
      return res.status(403).json({ error: 'Admin access required' });
    }
    const metadataEnrichmentService = require('../services/metadataEnrichmentService');
    const data = await metadataEnrichmentService.listEnrichments({
      status: req.query.group ? undefined : (req.query.status || 'needs_review'),
      group: req.query.group || undefined,
      page: parseInt(req.query.page, 10) || 1,
      limit: parseInt(req.query.limit, 10) || 30,
      importSource: req.query.importSource || undefined,
    });
    res.json(data);
  } catch (error) {
    console.error('Error listing enrichments:', error);
    res.status(500).json({ error: error.message || 'Failed to list enrichments' });
  }
});

// @route   GET /api/media/admin/enrichment/coverage
// @desc    Catalogue completeness: MusicBrainz link, tags, release date, location
// @access  Private (Admin)
router.get('/admin/enrichment/coverage', authMiddleware, async (req, res) => {
  try {
    if (!req.user.role || !req.user.role.includes('admin')) {
      return res.status(403).json({ error: 'Admin access required' });
    }
    const { getEnrichmentCoverage, isDripRunning } = require('../services/enrichmentDripService');
    const coverage = await getEnrichmentCoverage();
    res.json({ success: true, coverage, dripRunning: isDripRunning() });
  } catch (error) {
    console.error('Error loading enrichment coverage:', error);
    res.status(500).json({ error: error.message || 'Failed to load coverage' });
  }
});

// @route   POST /api/media/admin/enrichment/process
// @desc    Process pending MusicBrainz enrichment queue
// @access  Private (Admin)
router.post('/admin/enrichment/process', authMiddleware, async (req, res) => {
  try {
    if (!req.user.role || !req.user.role.includes('admin')) {
      return res.status(403).json({ error: 'Admin access required' });
    }
    const metadataEnrichmentService = require('../services/metadataEnrichmentService');
    const result = await metadataEnrichmentService.processQueue({
      limit: parseInt(req.body?.limit, 10) || 20,
    });
    res.json(result);
  } catch (error) {
    console.error('Error processing enrichment queue:', error);
    res.status(500).json({ error: error.message || 'Failed to process queue' });
  }
});

// @route   POST /api/media/admin/enrichment/backfill
// @desc    Enqueue MusicBrainz tag/year/ISRC backfill (supplement or untagged)
// @access  Private (Admin)
router.post('/admin/enrichment/backfill', authMiddleware, async (req, res) => {
  try {
    if (!req.user.role || !req.user.role.includes('admin')) {
      return res.status(403).json({ error: 'Admin access required' });
    }
    const metadataEnrichmentService = require('../services/metadataEnrichmentService');
    const mode = req.body?.mode === 'untagged' ? 'untagged' : 'supplement';
    const linkage = ['linked', 'unlinked', 'any'].includes(req.body?.linkage)
      ? req.body.linkage
      : undefined;
    const result = await metadataEnrichmentService.enqueueUntaggedBackfill({
      limit: parseInt(req.body?.limit, 10) || 50,
      onlyLinked: req.body?.onlyLinked,
      linkage,
      processImmediately: req.body?.processImmediately !== false,
      mode,
    });
    res.json({ success: true, ...result });
  } catch (error) {
    console.error('Error enqueueing enrichment backfill:', error);
    res.status(500).json({ error: error.message || 'Failed to enqueue backfill' });
  }
});

// @route   POST /api/media/admin/enrichment/drip
// @desc    Run one tags + location enrichment drip tick (bounded batches)
// @access  Private (Admin)
router.post('/admin/enrichment/drip', authMiddleware, async (req, res) => {
  try {
    if (!req.user.role || !req.user.role.includes('admin')) {
      return res.status(403).json({ error: 'Admin access required' });
    }
    const { runEnrichmentDrip, isDripRunning } = require('../services/enrichmentDripService');
    const { isLocationBackfillRunning } = require('../services/mediaLocationBackfillService');
    if (isDripRunning() || isLocationBackfillRunning()) {
      return res.status(409).json({ error: 'Enrichment drip or location backfill already running' });
    }
    const body = req.body || {};
    const result = await runEnrichmentDrip({
      dryRun: body.dryRun === true,
      skipTags: body.skipTags === true || body.locationsOnly === true,
      skipLocations: body.skipLocations === true || body.tagsOnly === true,
      tagLimit: parseInt(body.tagLimit, 10) || 25,
      locationLimit: parseInt(body.locationLimit, 10) || 25,
      unlinkedTagLimit: parseInt(body.unlinkedTagLimit, 10) || 10,
      tagMode: body.tagMode === 'supplement' ? 'supplement' : 'untagged',
      tagLinkage: ['linked', 'unlinked', 'any'].includes(body.tagLinkage)
        ? body.tagLinkage
        : 'linked',
      nameSearch: body.nameSearch === true,
      upgradeInferred: body.upgradeInferred === true,
      includeCoverage: body.includeCoverage !== false,
    });
    res.json({ success: true, ...result });
  } catch (error) {
    console.error('Error running enrichment drip:', error);
    res.status(500).json({ error: error.message || 'Failed to run enrichment drip' });
  }
});

// @route   POST /api/media/admin/enrichment/location-backfill
// @desc    Run dedicated Media.primaryLocation backfill (bounded; optional dry-run/stats)
// @access  Private (Admin)
router.post('/admin/enrichment/location-backfill', authMiddleware, async (req, res) => {
  try {
    if (!req.user.role || !req.user.role.includes('admin')) {
      return res.status(403).json({ error: 'Admin access required' });
    }
    const {
      runMediaLocationBackfill,
      isLocationBackfillRunning,
    } = require('../services/mediaLocationBackfillService');
    const { isDripRunning } = require('../services/enrichmentDripService');
    if (isLocationBackfillRunning() || isDripRunning()) {
      return res.status(409).json({ error: 'Location backfill or enrichment drip already running' });
    }

    const body = req.body || {};
    const rawLimit = parseInt(body.limit, 10);
    const limit = Number.isFinite(rawLimit)
      ? Math.min(Math.max(rawLimit, 1), 200)
      : 50;

    const result = await runMediaLocationBackfill({
      dryRun: body.dryRun !== false && body.execute !== true,
      statsOnly: body.statsOnly === true,
      limit: body.statsOnly === true ? null : limit,
      artistHomeOnly: body.artistHomeOnly === true || body.mode === 'artist_home',
      musicbrainzOnly: body.musicbrainzOnly === true || body.mode === 'musicbrainz',
      nameSearch: body.nameSearch === true,
      upgradeInferred: body.upgradeInferred === true,
      upgradeMapbox: body.upgradeMapbox === true || body.mode === 'upgrade_mapbox',
      recheck: body.recheck === true,
      quiet: body.quiet !== false,
      includeStats: body.includeStats !== false,
    });

    if (result?.skipped) {
      return res.status(409).json({ error: 'Location backfill already running', ...result });
    }

    res.json({ success: true, ...result });
  } catch (error) {
    console.error('Error running location backfill:', error);
    res.status(500).json({ error: error.message || 'Failed to run location backfill' });
  }
});

// @route   POST /api/media/admin/enrichment/batch-apply
// @desc    Apply multiple enrichment suggestions
// @access  Private (Admin)
router.post('/admin/enrichment/batch-apply', authMiddleware, async (req, res) => {
  try {
    if (!req.user.role || !req.user.role.includes('admin')) {
      return res.status(403).json({ error: 'Admin access required' });
    }
    const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
    if (ids.length === 0) {
      return res.status(400).json({ error: 'ids array is required' });
    }
    const metadataEnrichmentService = require('../services/metadataEnrichmentService');
    const result = await metadataEnrichmentService.batchApplyEnrichments(
      ids,
      req.user._id,
      req.body?.overrides || {}
    );
    res.json({ success: true, ...result });
  } catch (error) {
    console.error('Error batch-applying enrichments:', error);
    res.status(500).json({ error: error.message || 'Failed to batch apply' });
  }
});

// @route   POST /api/media/admin/enrichment/batch-dismiss
// @desc    Dismiss multiple enrichment items
// @access  Private (Admin)
router.post('/admin/enrichment/batch-dismiss', authMiddleware, async (req, res) => {
  try {
    if (!req.user.role || !req.user.role.includes('admin')) {
      return res.status(403).json({ error: 'Admin access required' });
    }
    const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
    if (ids.length === 0) {
      return res.status(400).json({ error: 'ids array is required' });
    }
    const metadataEnrichmentService = require('../services/metadataEnrichmentService');
    const result = await metadataEnrichmentService.batchDismissEnrichments(
      ids,
      req.user._id,
      req.body?.adminNotes
    );
    res.json({ success: true, ...result });
  } catch (error) {
    console.error('Error batch-dismissing enrichments:', error);
    res.status(500).json({ error: error.message || 'Failed to batch dismiss' });
  }
});

// @route   POST /api/media/admin/enrichment/:id/apply
// @desc    Apply enrichment suggestion (optional field overrides)
// @access  Private (Admin)
router.post('/admin/enrichment/:id/apply', authMiddleware, async (req, res) => {
  try {
    if (!req.user.role || !req.user.role.includes('admin')) {
      return res.status(403).json({ error: 'Admin access required' });
    }
    const metadataEnrichmentService = require('../services/metadataEnrichmentService');
    const result = await metadataEnrichmentService.applyEnrichment(
      req.params.id,
      req.user._id,
      req.body || {}
    );
    res.json({
      success: true,
      item: result.item,
      media: {
        _id: result.media._id,
        uuid: result.media.uuid,
        title: result.media.title,
        artist: result.media.artist,
      },
    });
  } catch (error) {
    console.error('Error applying enrichment:', error);
    res.status(error.status || 500).json({ error: error.message || 'Failed to apply enrichment' });
  }
});

// @route   POST /api/media/admin/enrichment/:id/dismiss
// @desc    Dismiss enrichment item
// @access  Private (Admin)
router.post('/admin/enrichment/:id/dismiss', authMiddleware, async (req, res) => {
  try {
    if (!req.user.role || !req.user.role.includes('admin')) {
      return res.status(403).json({ error: 'Admin access required' });
    }
    const metadataEnrichmentService = require('../services/metadataEnrichmentService');
    const item = await metadataEnrichmentService.dismissEnrichment(
      req.params.id,
      req.user._id,
      req.body?.adminNotes
    );
    res.json({ success: true, item });
  } catch (error) {
    console.error('Error dismissing enrichment:', error);
    res.status(error.status || 500).json({ error: error.message || 'Failed to dismiss enrichment' });
  }
});

// @route   POST /api/media/admin/enrichment/:id/preview-candidate
// @desc    Lazy-load MusicBrainz details (tags/album/duration) for a candidate
// @access  Private (Admin)
router.post('/admin/enrichment/:id/preview-candidate', authMiddleware, async (req, res) => {
  try {
    if (!req.user.role || !req.user.role.includes('admin')) {
      return res.status(403).json({ error: 'Admin access required' });
    }
    const metadataEnrichmentService = require('../services/metadataEnrichmentService');
    const index = parseInt(req.body?.candidateIndex, 10);
    if (!Number.isFinite(index) || index < 0) {
      return res.status(400).json({ error: 'candidateIndex is required' });
    }
    const result = await metadataEnrichmentService.previewCandidate(
      req.params.id,
      index
    );
    res.json({ success: true, candidate: result.candidate });
  } catch (error) {
    console.error('Error previewing enrichment candidate:', error);
    res.status(error.status || 500).json({ error: error.message || 'Failed to preview candidate' });
  }
});

// @route   POST /api/media/admin/enrichment/:id/choose-candidate
// @desc    Apply a specific MusicBrainz candidate by index
// @access  Private (Admin)
router.post('/admin/enrichment/:id/choose-candidate', authMiddleware, async (req, res) => {
  try {
    if (!req.user.role || !req.user.role.includes('admin')) {
      return res.status(403).json({ error: 'Admin access required' });
    }
    const metadataEnrichmentService = require('../services/metadataEnrichmentService');
    const index = parseInt(req.body?.candidateIndex, 10);
    if (!Number.isFinite(index) || index < 0) {
      return res.status(400).json({ error: 'candidateIndex is required' });
    }
    const result = await metadataEnrichmentService.chooseCandidate(
      req.params.id,
      index,
      req.user._id
    );
    res.json({ success: true, item: result.item });
  } catch (error) {
    console.error('Error choosing enrichment candidate:', error);
    res.status(error.status || 500).json({ error: error.message || 'Failed to choose candidate' });
  }
});

// @route   POST /api/media/admin/merge/preview
// @desc    Preview merging source media into keep media
// @access  Private (Admin)
router.post('/admin/merge/preview', authMiddleware, async (req, res) => {
  try {
    if (!req.user.role || !req.user.role.includes('admin')) {
      return res.status(403).json({ error: 'Admin access required' });
    }
    const { sourceId, keepId } = req.body || {};
    if (!sourceId || !keepId) {
      return res.status(400).json({ error: 'sourceId and keepId are required' });
    }
    const mediaMergeService = require('../services/mediaMergeService');
    const preview = await mediaMergeService.previewMerge(sourceId, keepId);
    res.json(preview);
  } catch (error) {
    console.error('Error previewing media merge:', error);
    res.status(error.status || 500).json({ error: error.message || 'Failed to preview merge' });
  }
});

// @route   POST /api/media/admin/merge
// @desc    Merge source media into keep media (reassign refs, soft-delete source)
// @access  Private (Admin)
router.post('/admin/merge', authMiddleware, async (req, res) => {
  try {
    if (!req.user.role || !req.user.role.includes('admin')) {
      return res.status(403).json({ error: 'Admin access required' });
    }
    const { sourceId, keepId, dryRun } = req.body || {};
    if (!sourceId || !keepId) {
      return res.status(400).json({ error: 'sourceId and keepId are required' });
    }
    const mediaMergeService = require('../services/mediaMergeService');
    const result = await mediaMergeService.mergeMedia(sourceId, keepId, req.user._id, {
      dryRun: !!dryRun,
    });
    res.json(result);
  } catch (error) {
    console.error('Error merging media:', error);
    res.status(error.status || 500).json({ error: error.message || 'Failed to merge media' });
  }
});

// @route   GET /api/media/admin/all
// @desc    Get all media with filtering, sorting, and pagination (admin only)
// @access  Private (Admin)
router.get('/admin/all', authMiddleware, async (req, res) => {
  try {
    // Check if user is admin
    if (!req.user.role || !req.user.role.includes('admin')) {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const {
      page = 1,
      limit = 50,
      sortBy = 'uploadedAt',
      sortOrder = 'desc',
      contentType,
      contentForm,
      search,
      addedBy,
      labelId,
      rightsCleared,
      rightsStatus,
      dateFrom,
      dateTo
    } = req.query;

    // Build query
    const query = {};

    // Content type filter
    if (contentType) {
      if (Array.isArray(contentType)) {
        query.contentType = { $in: contentType };
      } else {
        query.contentType = contentType;
      }
    }

    // Content form filter
    if (contentForm) {
      if (Array.isArray(contentForm)) {
        query.contentForm = { $in: contentForm };
      } else {
        query.contentForm = contentForm;
      }
    }

    // Added by filter
    if (addedBy && isValidObjectId(addedBy)) {
      query.addedBy = addedBy;
    }

    // Label filter (check if media has this label in label array)
    if (labelId && isValidObjectId(labelId)) {
      query['label.labelId'] = labelId;
    }

    // Rights filter
    if (rightsStatus && isValidRightsStatus(rightsStatus)) {
      query.rightsStatus = rightsStatus;
    } else if (rightsCleared !== undefined) {
      query.rightsCleared = rightsCleared === 'true';
    }

    // Search filter (searches title, artist names, tags, genres)
    if (search && search.trim().length > 0) {
      const searchRegex = new RegExp(search.trim(), 'i');
      query.$or = [
        { title: searchRegex },
        { 'artist.name': searchRegex },
        { creatorNames: searchRegex },
        { tags: searchRegex },
        { genres: searchRegex }
      ];
    }

    // Date range filter
    if (dateFrom || dateTo) {
      query.uploadedAt = {};
      if (dateFrom) {
        query.uploadedAt.$gte = new Date(dateFrom);
      }
      if (dateTo) {
        query.uploadedAt.$lte = new Date(dateTo);
      }
    }

    // Build sort object
    const sort = {};
    const validSortFields = ['uploadedAt', 'title', 'globalMediaAggregate', 'globalMediaBidTop', 'playCount', 'popularity', 'createdAt', 'duration', 'fileSize', 'creatorNames'];
    let sortField = validSortFields.includes(sortBy) ? sortBy : 'uploadedAt';
    
    // Special handling for artist sorting - use creatorNames array first element
    if (sortBy === 'artist') {
      sortField = 'creatorNames';
    }
    
    sort[sortField] = sortOrder === 'asc' ? 1 : -1;

    // Fetch media with populated references
    const media = await Media.find(query)
      .populate('addedBy', 'username profilePic uuid')
      .populate('globalMediaBidTopUser', 'username uuid')
      .populate('globalMediaAggregateTopUser', 'username uuid')
      .populate('mediaOwners.userId', 'username uuid')
      .populate('label.labelId', 'name slug')
      .populate({
        path: 'artist.userId',
        model: 'User',
        select: 'username profilePic uuid creatorProfile.artistName'
      })
      .populate({
        path: 'artist.collectiveId',
        model: 'Collective',
        select: 'name slug profilePicture verificationStatus'
      })
      .populate({
        path: 'featuring.userId',
        model: 'User',
        select: 'username profilePic uuid creatorProfile.artistName'
      })
      .sort(sort)
      .limit(parseInt(limit))
      .skip((parseInt(page) - 1) * parseInt(limit));

    const total = await Media.countDocuments(query);

    // Format response
    const formattedMedia = media.map(item => {
      const artistNames = item.artist && item.artist.length > 0
        ? item.artist.map(a => a.name).join(', ')
        : (item.creatorNames && item.creatorNames.length > 0 ? item.creatorNames[0] : 'Unknown Artist');

      const totalOwnership = item.mediaOwners && item.mediaOwners.length > 0
        ? item.mediaOwners.reduce((sum, owner) => sum + (owner.percentage || 0), 0)
        : 0;

      return {
        _id: item._id,
        uuid: item.uuid,
        title: item.title,
        artist: artistNames,
        artists: item.artist || [], // Full artist array with userIds for ClickableArtistDisplay
        artistArray: item.artist || [],
        coverArt: item.coverArt,
        contentType: item.contentType || [],
        contentForm: item.contentForm || [],
        mediaType: item.mediaType || [],
        duration: item.duration,
        fileSize: item.fileSize,
        tags: item.tags || [],
        genres: item.genres || [],
        explicit: item.explicit || false,
        rightsCleared: item.rightsCleared || false,
        rightsStatus: item.rightsStatus || 'pending',
        uploadedAt: item.uploadedAt || item.createdAt,
        createdAt: item.createdAt,
        addedBy: item.addedBy ? {
          _id: item.addedBy._id,
          username: item.addedBy.username,
          profilePic: item.addedBy.profilePic,
          uuid: item.addedBy.uuid
        } : null,
        globalMediaAggregate: item.globalMediaAggregate || 0,
        globalMediaBidTop: item.globalMediaBidTop || 0,
        globalMediaBidTopUser: item.globalMediaBidTopUser ? {
          _id: item.globalMediaBidTopUser._id,
          username: item.globalMediaBidTopUser.username,
          uuid: item.globalMediaBidTopUser.uuid
        } : null,
        globalMediaAggregateTopUser: item.globalMediaAggregateTopUser ? {
          _id: item.globalMediaAggregateTopUser._id,
          username: item.globalMediaAggregateTopUser.username,
          uuid: item.globalMediaAggregateTopUser.uuid
        } : null,
        playCount: item.playCount || 0,
        popularity: item.popularity || 0,
        mediaOwners: item.mediaOwners ? item.mediaOwners.map(owner => ({
          userId: owner.userId?._id || owner.userId,
          username: owner.userId?.username,
          percentage: owner.percentage,
          role: owner.role,
          verified: owner.verified
        })) : [],
        totalOwnership: totalOwnership,
        ownerCount: item.mediaOwners ? item.mediaOwners.length : 0,
        label: item.label && item.label.length > 0 ? item.label.map(l => ({
          labelId: l.labelId?._id || l.labelId,
          name: l.labelId?.name || 'Unknown',
          slug: l.labelId?.slug
        })) : []
      };
    });

    res.json({
      media: formattedMedia,
      total,
      page: parseInt(page),
      limit: parseInt(limit),
      totalPages: Math.ceil(total / parseInt(limit))
    });
  } catch (error) {
    console.error('Error fetching media:', error);
    res.status(500).json({ error: 'Failed to fetch media', details: error.message });
  }
});

// @route   PUT /api/media/admin/:mediaId
// @desc    Update media metadata (admin only)
// @access  Private (Admin)
router.put('/admin/:mediaId', authMiddleware, async (req, res) => {
  try {
    // Check if user is admin
    if (!req.user.role || !req.user.role.includes('admin')) {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const { mediaId } = req.params;
    const { title, artist, artists } = req.body;

    if (!isValidObjectId(mediaId)) {
      return res.status(400).json({ error: 'Invalid media ID format' });
    }

    const media = await Media.findById(mediaId);
    if (!media) {
      return res.status(404).json({ error: 'Media not found' });
    }

    // Update title if provided
    if (title !== undefined) {
      if (!title || title.trim().length === 0) {
        return res.status(400).json({ error: 'Title cannot be empty' });
      }
      media.title = title.trim();
    }

    // Store old artist for edit history
    const oldArtist = media.artist && media.artist.length > 0 
      ? media.artist.map(a => a.name).join(', ')
      : '';
    const previousLinkedArtists = (artists !== undefined || artist !== undefined)
      ? (media.artist || []).map((entry) => ({ userId: entry.userId || null }))
      : null;

    // Update artist if provided (handle both array and string formats)
    let newArtistNames = null;
    if (artists !== undefined && Array.isArray(artists)) {
      // Handle artists array format (from MultiArtistInput)
      if (artists.length === 0) {
        return res.status(400).json({ error: 'At least one artist is required' });
      }
      
      media.artist = artists.map((artistEntry, index) => {
        if (typeof artistEntry === 'object' && artistEntry.name) {
          return {
            name: artistEntry.name.trim(),
            userId: artistEntry.userId || null,
            collectiveId: artistEntry.collectiveId || null,
            relationToNext: index === artists.length - 1 ? null : (artistEntry.relationToNext || null),
            verified: artistEntry.verified || false
          };
        }
        // Fallback if it's just a string
        return {
          name: typeof artistEntry === 'string' ? artistEntry.trim() : '',
          userId: null,
          collectiveId: null,
          relationToNext: null,
          verified: false
        };
      });
      
      newArtistNames = media.artist.map(a => a.name);
      media.creatorNames = newArtistNames;
    } else if (artist !== undefined) {
      // Handle legacy string format or array format in artist field
      if (Array.isArray(artist) && artist.length > 0) {
        // Array format in artist field
        media.artist = artist.map((artistEntry, index) => {
          if (typeof artistEntry === 'object' && artistEntry.name) {
            return {
              name: artistEntry.name.trim(),
              userId: artistEntry.userId || null,
              collectiveId: artistEntry.collectiveId || null,
              relationToNext: index === artist.length - 1 ? null : (artistEntry.relationToNext || null),
              verified: artistEntry.verified || false
            };
          }
          return {
            name: typeof artistEntry === 'string' ? artistEntry.trim() : '',
            userId: null,
            collectiveId: null,
            relationToNext: null,
            verified: false
          };
        });
        newArtistNames = media.artist.map(a => a.name);
      } else if (typeof artist === 'string' && artist.trim().length > 0) {
        // String format - parse comma-separated
        newArtistNames = artist.split(',').map(name => name.trim()).filter(name => name.length > 0);
        if (newArtistNames.length === 0) {
          return res.status(400).json({ error: 'At least one artist name is required' });
        }

        // Convert to artist subdocuments
        media.artist = newArtistNames.map(name => ({
          name: name,
          userId: null,
          collectiveId: null,
          verified: false
        }));
      } else {
        return res.status(400).json({ error: 'Artist cannot be empty' });
      }

      // Update creatorNames for search
      media.creatorNames = newArtistNames;
    }

    // Add to edit history
    if (!media.editHistory) {
      media.editHistory = [];
    }
    
    const changes = [];
    if (title !== undefined && title.trim() !== media.title) {
      changes.push({
        field: 'title',
        oldValue: media.title,
        newValue: title.trim()
      });
    }
    if (artist !== undefined && newArtistNames) {
      const newArtist = newArtistNames.join(', ');
      if (oldArtist !== newArtist) {
        changes.push({
          field: 'artist',
          oldValue: oldArtist,
          newValue: newArtist
        });
      }
    }

    if (changes.length > 0) {
      media.editHistory.push({
        editedBy: req.user._id,
        editedAt: new Date(),
        changes: changes
      });
    }

    await media.save();
    if (title !== undefined || artist !== undefined || artists !== undefined) {
      try {
        const { syncDenormalizedMediaLabels } = require('../services/mediaLabelSync');
        await syncDenormalizedMediaLabels(media);
      } catch (labelError) {
        console.error('Error syncing media labels onto tips:', labelError);
      }
    }
    if (previousLinkedArtists) {
      await notificationService.notifyNewlyLinkedMediaUsers({
        media,
        previousCreators: previousLinkedArtists,
        actorId: req.user._id,
      });
    }

    if (req.body.copySharePercent !== undefined) {
      try {
        const copyAccessService = require('../services/copyAccessService');
        await copyAccessService.grantCurrentHalf(media._id);
      } catch (copyError) {
        console.error('Error granting copy access after share change:', copyError);
      }
    }

    // Format response
    const artistNames = media.artist && media.artist.length > 0
      ? media.artist.map(a => a.name).join(', ')
      : (media.creatorNames && media.creatorNames.length > 0 ? media.creatorNames[0] : 'Unknown Artist');

    res.json({
      message: 'Media updated successfully',
      media: {
        _id: media._id,
        uuid: media.uuid,
        title: media.title,
        artist: artistNames,
        artistArray: media.artist || []
      }
    });
  } catch (error) {
    console.error('Error updating media:', error);
    res.status(500).json({ error: 'Failed to update media', details: error.message });
  }
});

// @route   GET /api/media/story-card/:id
// @desc    Branded 9:16 story PNG (or 1200×630 OG via ?format=og)
// @access  Public
router.get('/story-card/:id', async (req, res) => {
  try {
    const format = req.query.format === 'og' ? 'og' : 'story';
    const result = await buildMediaStoryCard(req.params.id, { format });
    if (!result) {
      return res.status(404).json({ error: 'Media not found' });
    }

    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Content-Disposition', `inline; filename="${result.filename}"`);
    res.setHeader('X-Tuneable-Share-Url', result.shareUrl);
    return res.send(result.buffer);
  } catch (error) {
    console.error('Error rendering story card:', error);
    return res.status(500).json({ error: 'Failed to render story card' });
  }
});

// @route   GET /api/media/share/:id
// @desc    Serve HTML with Open Graph meta tags for Facebook sharing
// @access  Public
router.get('/share/:id', async (req, res) => {
  // Log immediately to ensure route is being hit
  // This will appear in BACKEND server logs, not browser console
  console.log('🔵🔵🔵 SHARE ROUTE HIT 🔵🔵🔵');
  console.log('Request details:', {
    id: req.params.id,
    url: req.url,
    path: req.path,
    originalUrl: req.originalUrl,
    userAgent: req.headers['user-agent']?.substring(0, 100),
    referer: req.headers['referer'],
    query: req.query,
    headers: Object.keys(req.headers)
  });
  
  try {
    const { id } = req.params;
    
    // Clean up ID - remove any extra slashes or whitespace
    const cleanId = id ? id.trim().replace(/^\/+|\/+$/g, '') : null;
    
    if (!cleanId) {
      console.error('❌ No ID provided in share route');
      return res.status(400).send('Invalid media ID');
    }
    
    const frontendUrl = (process.env.FRONTEND_URL || 'http://localhost:5173')
      .replace(/\/$/, '')
      .replace('://www.tuneable.stream', '://tuneable.stream');
    
    // Detect if this is Facebook's crawler (or other social media crawlers)
    const userAgent = req.headers['user-agent'] || '';
    const referer = req.headers['referer'] || '';
    const requestUrl = req.url || '';
    
    // Facebook uses facebookexternalhit/1.1 or facebookexternalhit/2.0 or Facebot
    // Also check for any request with fbclid parameter (Facebook link tracking)
    const isFacebookCrawler = /facebookexternalhit|Facebot/i.test(userAgent);
    const isInstagramCrawler = /InstagramExternalHit|Instagram/i.test(userAgent);
    const isOtherSocialBot = /Twitterbot|LinkedInBot|WhatsApp|Slackbot|SkypeUriPreview|Applebot|Googlebot/i.test(userAgent);
    
    // Check for Facebook's specific headers or query params
    const hasFbclid = !!req.query.fbclid;
    const hasFacebookHeader = !!req.headers['x-facebook-request-id'] || !!req.headers['x-forwarded-for'];
    
    // Facebook Sharing Debugger might not have typical user-agent - check for fbclid in URL
    // This is a reliable indicator that Facebook is accessing the link
    const isFacebookShareDebugger = hasFbclid || /fbclid=/i.test(requestUrl);
    
    // More lenient detection - if user-agent contains 'facebook', 'bot', 'crawler', 'spider', or 'scraper'
    // OR if it's missing a typical browser user-agent, treat as potential crawler
    const isGenericBot = /bot|crawler|spider|scraper|facebook/i.test(userAgent);
    const looksLikeBrowser = /mozilla|chrome|safari|firefox|edge|opera/i.test(userAgent);
    
    // CRITICAL: If URL contains /api/media/share/ - ALWAYS treat as potential crawler
    // This ensures Facebook's crawler NEVER gets redirected before reading meta tags
    const isShareRoute = /\/api\/media\/share\//i.test(requestUrl);
    
    // CRITICAL: For /api/media/share/ route, ALWAYS treat as crawler - NEVER redirect
    // This ensures Facebook's crawler ALWAYS gets meta tags, never redirected
    // NO EXCEPTIONS - share route NEVER redirects
    const isCrawler = true; // ALWAYS true for share route - never redirect
    
    // For debugging - log what we detect
    const shouldServeMetaTags = isCrawler; // Serve meta tags without redirect for crawlers

    let media = await findMediaByParam(cleanId);
    if (!media) {
      console.error('❌ Invalid media ID in share route:', cleanId);
      return res.status(400).send(`
        <!DOCTYPE html>
        <html prefix="og: http://ogp.me/ns# fb: http://ogp.me/ns/fb#">
        <head>
          <meta charset="UTF-8">
          <meta property="og:title" content="Tuneable - Invalid ID" />
          <meta property="og:description" content="The tune you're looking for could not be found." />
          <meta property="og:url" content="${frontendUrl}" />
          <meta property="og:image" content="${DEFAULT_COVER_ART}" />
          <meta property="fb:app_id" content="${process.env.FACEBOOK_APP_ID || '2050833255363564'}" />
          <title>Tuneable - Invalid ID</title>
        </head>
        <body>
          <p>Invalid media ID.</p>
        </body>
        </html>
      `);
    }

    if (!media) {
      // For share route, always return error page with meta tags (never redirect)
      console.error('❌ Media not found in share route:', cleanId);
      return res.status(404).send(`
        <!DOCTYPE html>
        <html prefix="og: http://ogp.me/ns# fb: http://ogp.me/ns/fb#">
        <head>
          <meta charset="UTF-8">
          <meta property="og:title" content="Tuneable - Tune Not Found" />
          <meta property="og:description" content="The tune you're looking for could not be found." />
          <meta property="og:url" content="${frontendUrl}/tune/${cleanId}" />
          <meta property="og:image" content="${DEFAULT_COVER_ART}" />
          <meta property="fb:app_id" content="${process.env.FACEBOOK_APP_ID || '2050833255363564'}" />
          <title>Tuneable - Tune Not Found</title>
        </head>
        <body>
          <p>Tune not found.</p>
        </body>
        </html>
      `);
      // For regular browsers, redirect
      return res.send(`
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="UTF-8">
          <meta http-equiv="refresh" content="0;url=${frontendUrl}/tune/${id}">
          <title>Tuneable - Tune Not Found</title>
        </head>
        <body>
          <p>Redirecting to <a href="${frontendUrl}/tune/${id}">Tuneable</a>...</p>
        </body>
        </html>
      `);
    }

    // Get cover art using the utility function (handles fallback chain)
    const coverArtUrl = getMediaCoverArt(media);
    
    // Get absolute image URL - ensure it's always a full URL
    const getAbsoluteImageUrl = (imageUrl) => {
      if (!imageUrl || imageUrl.trim() === '') {
        console.warn('⚠️ No cover art URL, using default');
        return DEFAULT_COVER_ART;
      }
      
      const trimmed = imageUrl.trim();
      
      // Already a full URL
      if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
        return trimmed;
      }
      
      // Relative path starting with /
      if (trimmed.startsWith('/')) {
        // If it's already a full path like /uploads/..., use frontend URL
        if (trimmed.startsWith('/uploads/') || trimmed.startsWith('/cover-art/')) {
          return `${frontendUrl}${trimmed}`;
        }
        return `${frontendUrl}${trimmed}`;
      }
      
      // Relative path without leading slash
      return `${frontendUrl}/${trimmed}`;
    };

    // Helper function to escape HTML
    const escapeHtml = (text) => {
      if (!text) return '';
      return String(text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
    };

    // Use creatorDisplay field (already a formatted string from artist/featuring arrays)
    // If creatorDisplay doesn't exist, try to build it from artist array
    let creatorDisplay = media.creatorDisplay;
    if (!creatorDisplay && media.artist && Array.isArray(media.artist) && media.artist.length > 0) {
      creatorDisplay = media.artist.map(a => a.name || a).join(', ');
    }
    
    const artistText = creatorDisplay ? ` by ${creatorDisplay}` : '';
    const mediaTitle = (media.title && media.title.trim()) || 'Untitled Tune';
    const mediaKind = detectMediaKind(media);
    const sharePath = canonicalMediaPath(mediaKind, media.slug || media.uuid || media._id);
    
    // Ensure we have a valid cover art URL
    const ogImage = publicStoryCardUrl(req, media._id, 'og');
    
    // Build title and description
    const ogTitle = escapeHtml(`${mediaTitle}${artistText} | Tuneable`);
    const storyCopy = buildStoryCardCopy({
      kind: mediaKind,
      title: mediaTitle,
      artist: creatorLabel(media),
      championPence: media.globalMediaAggregateTop,
    });
    const ogDescription = escapeHtml(
      storyCopy.stat
        ? `${storyCopy.stat}. ${storyCopy.cta}`
        : `Support your Favourite Creators on Tuneable! Check out "${mediaTitle}"${artistText} and show it some love.`
    );
    const ogUrl = `${frontendUrl}${sharePath}`;
    const ogType = mediaKind === 'tune' ? 'music.song' : 'website';
    const escapedTitle = escapeHtml(mediaTitle);
    const escapedId = escapeHtml(media._id.toString());
    
    // Log for debugging (including production for troubleshooting)
    console.log('🔍 Share route debug:', {
      mediaId: id,
      mediaFound: !!media,
      mediaTitle: media?.title,
      mediaCreatorDisplay: media?.creatorDisplay,
      computedCreatorDisplay: creatorDisplay,
      coverArtUrl: coverArtUrl,
      ogImage: ogImage,
      ogTitle: ogTitle,
      ogDescription: ogDescription,
      ogUrl: ogUrl,
      isFacebookCrawler: isFacebookCrawler,
      isInstagramCrawler: isInstagramCrawler,
      isOtherSocialBot: isOtherSocialBot,
      hasFbclid: hasFbclid,
      hasFacebookHeader: hasFacebookHeader,
      isShareRoute: isShareRoute,
      isCrawler: isCrawler,
      shouldServeMetaTags: shouldServeMetaTags,
      userAgent: userAgent.substring(0, 150), // First 150 chars of UA
      referer: referer ? referer.substring(0, 100) : '(none)' // First 100 chars of referer
    });

    // Serve HTML with proper meta tags
    // CRITICAL: Meta tags MUST be in <head> before any redirect meta tags
    // Facebook's crawler needs time to read meta tags before redirect
    const html = `<!DOCTYPE html>
<html lang="en" prefix="og: http://ogp.me/ns# fb: http://ogp.me/ns/fb# music: http://ogp.me/ns/music#">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <link rel="canonical" href="${ogUrl}" />
  <title>${ogTitle}</title>
  <meta name="description" content="${ogDescription}">
  
  <!-- Open Graph / Facebook - MUST be in this order for Facebook -->
  <meta property="og:type" content="${ogType}" />
  <meta property="og:url" content="${ogUrl}" />
  <meta property="og:title" content="${ogTitle}" />
  <meta property="og:description" content="${ogDescription}" />
  <meta property="og:image" content="${ogImage}" />
  <meta property="og:image:secure_url" content="${ogImage}" />
  <meta property="og:image:type" content="image/png" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:image:alt" content="${escapeHtml(mediaTitle + artistText)}" />
  <meta property="og:site_name" content="Tuneable" />
  <meta property="og:locale" content="en_US" />
  <meta property="fb:app_id" content="${process.env.FACEBOOK_APP_ID ? escapeHtml(process.env.FACEBOOK_APP_ID) : '2050833255363564'}" />
  
  <!-- Twitter Card -->
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:url" content="${ogUrl}" />
  <meta name="twitter:title" content="${ogTitle}" />
  <meta name="twitter:description" content="${ogDescription}" />
  <meta name="twitter:image" content="${ogImage}" />
  
  ${!isCrawler ? `
  <!-- Redirect to frontend after a delay (only for regular browsers, not crawlers) -->
  <!-- Note: Meta tags above are already served, so crawlers can read them before redirect -->
  <!-- Increased delay to 5 seconds to ensure crawlers have time to read meta tags -->
  <meta http-equiv="refresh" content="5;url=${ogUrl}">
  
  <!-- Fallback redirect via JavaScript (delayed to allow crawlers to read meta tags) -->
  <script>
    // Only redirect if this is definitely a browser (not a crawler)
    // Crawlers typically don't execute JavaScript, but we add this as a fallback
    setTimeout(function() {
      // Double-check we're not a crawler before redirecting
      if (navigator.userAgent && !/bot|crawler|spider|facebookexternalhit|facebot|instagram/i.test(navigator.userAgent.toLowerCase())) {
        window.location.href = "${ogUrl}";
      }
    }, 5000); // 5 second delay to allow crawlers to read meta tags
  </script>
  ` : ''}
</head>
<body>
  ${isCrawler ? `
  <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 50px auto; padding: 20px; text-align: center;">
    <h1>${escapedTitle}</h1>
    <p>${ogDescription}</p>
    <p><a href="${ogUrl}">Listen on Tuneable</a></p>
  </div>
  ` : `
  <p>Redirecting to <a href="${ogUrl}">${escapedTitle}</a> on Tuneable...</p>
  `}
</body>
</html>`;

    // Ensure we always send HTML with proper headers
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300'); // Cache for 5 minutes
    res.send(html);
  } catch (error) {
    console.error('❌ Error serving share page:', error);
    console.error('Error stack:', error.stack);
    const frontendUrl = (process.env.FRONTEND_URL || 'http://localhost:5173')
      .replace(/\/$/, '')
      .replace('://www.tuneable.stream', '://tuneable.stream');
    
    // Detect if this is a crawler even in error case
    const userAgent = req.headers['user-agent'] || '';
    const hasFbclid = !!req.query.fbclid;
    const isCrawler = /facebookexternalhit|Facebot|Twitterbot|LinkedInBot|WhatsApp|Slackbot|SkypeUriPreview|Applebot|Googlebot|bot|crawler|spider|scraper/i.test(userAgent) || hasFbclid;
    
    // For crawlers, serve error page with meta tags instead of redirecting
    if (isCrawler) {
      return res.status(500).send(`
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="UTF-8">
          <meta property="og:title" content="Tuneable - Error" />
          <meta property="og:description" content="Sorry, there was an error loading this tune." />
          <meta property="og:url" content="${frontendUrl}" />
          <meta property="og:image" content="${DEFAULT_COVER_ART}" />
          <meta property="og:site_name" content="Tuneable" />
          <meta property="fb:app_id" content="${process.env.FACEBOOK_APP_ID ? process.env.FACEBOOK_APP_ID : '2050833255363564'}" />
          <title>Tuneable - Error</title>
        </head>
        <body>
          <p>Sorry, there was an error loading this tune.</p>
        </body>
        </html>
      `);
    }
    
    // For regular browsers, redirect
    res.status(500).send(`
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="UTF-8">
        <meta http-equiv="refresh" content="0;url=${frontendUrl}">
        <title>Tuneable - Error</title>
      </head>
      <body>
        <p>Error loading tune. Redirecting to <a href="${frontendUrl}">Tuneable</a>...</p>
      </body>
      </html>
    `);
  }
});

// ========================================
// GLOBAL VETO ENDPOINTS (Admin only)
// ========================================

const adminMiddleware = require('../middleware/adminMiddleware');

/**
 * @route   POST /api/media/:mediaId/veto
 * @desc    Globally veto a media item (admin only)
 * @access  Private (admin)
 * 
 * This endpoint performs a complete global veto:
 * - Updates Media.status to 'vetoed'
 * - Refunds ALL active bids across ALL parties
 * - Updates ALL bid statuses to 'vetoed'
 * - Updates party.media[].status to 'vetoed' for ALL parties that have this media
 * - Sends notifications to all affected users
 */
router.post('/:mediaId/veto', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { mediaId } = req.params;
    const { reason } = req.body;
    const mongoose = require('mongoose');
    const Bid = require('../models/Bid');
    const User = require('../models/User');
    const Party = require('../models/Party');
    const notificationService = require('../services/notificationService');

    // Handle both ObjectId and UUID formats
    let media = await findMediaByParam(mediaId);
    if (media) {
      actualMediaId = media._id.toString();
    }

    if (!media) {
      return res.status(404).json({ error: 'Media not found' });
    }

    if (media.status === 'vetoed') {
      return res.status(400).json({ error: 'Media is already globally vetoed' });
    }

    // Ensure actualMediaId is an ObjectId for queries
    const mediaObjectIdForQuery = mongoose.isValidObjectId(actualMediaId) 
      ? new mongoose.Types.ObjectId(actualMediaId)
      : actualMediaId;

    // Find ALL active bids for this media across ALL parties
    const bidsToRefund = await Bid.find({
      mediaId: mediaObjectIdForQuery,
      status: 'active'
    }).populate('userId', 'balance uuid username');
    
    console.log(`🌍 Global veto: Found ${bidsToRefund.length} total active bids for this media across all parties`);

    // Group bids by userId for efficient refunds
    const refundsByUser = new Map();
    
    for (const bid of bidsToRefund) {
      // Skip bids with null or invalid userId (e.g., deleted users)
      if (!bid.userId || !bid.userId._id) {
        console.warn(`⚠️ Skipping bid ${bid._id} - user not found (likely deleted)`);
        // Still mark the bid as vetoed even if we can't refund
        await Bid.findByIdAndUpdate(bid._id, { status: 'vetoed' });
        continue;
      }
      
      const userId = bid.userId._id.toString();
      
      if (!refundsByUser.has(userId)) {
        refundsByUser.set(userId, {
          user: bid.userId,
          totalAmount: 0,
          bidIds: []
        });
      }
      
      const refund = refundsByUser.get(userId);
      refund.totalAmount += bid.amount;
      refund.bidIds.push(bid._id);
    }

    // Refund all users and update bid statuses
    const refundPromises = [];
    
    for (const [userId, refund] of refundsByUser) {
      // Get user and media for PRE balances
      const user = await User.findById(userId);
      
      if (!user || !media) {
        console.warn(`⚠️ Skipping refund - user or media not found`);
        continue;
      }
      
      // Capture PRE balances BEFORE updating
      const userBalancePre = user.balance || 0;
      const mediaAggregatePre = media.globalMediaAggregate || 0;
      
      // Calculate user aggregate PRE (sum of all active bids BEFORE refund)
      const Bid = require('../models/Bid');
      const userBidsPre = await Bid.find({
        userId: userId,
        status: 'active'
      }).lean();
      const userAggregatePre = userBidsPre.reduce((sum, bid) => sum + (bid.amount || 0), 0);
      
      // Create ledger entries for each bid being refunded BEFORE balance update
      // Process bids in order to maintain accurate balance and aggregate tracking
      let runningUserBalance = userBalancePre;
      let runningUserAggregate = userAggregatePre;
      let runningMediaAggregate = mediaAggregatePre;
      
      for (const bidId of refund.bidIds) {
        try {
          const bid = await Bid.findById(bidId);
          if (bid) {
            const tuneableLedgerService = require('../services/tuneableLedgerService');
            await tuneableLedgerService.createRefundEntry({
              userId: user._id,
              mediaId: media._id,
              partyId: bid.partyId || null,
              bidId: bid._id,
              amount: bid.amount,
              userBalancePre: runningUserBalance, // Cumulative balance
              userAggregatePre: runningUserAggregate, // Adjust per bid
              mediaAggregatePre: runningMediaAggregate, // Adjust per bid
              referenceTransactionId: null,
              metadata: {
                reason: 'Media globally vetoed',
                vetoedBy: req.user._id.toString()
              }
            });
            
            // Update running balances/aggregates for next bid
            runningUserBalance = runningUserBalance + bid.amount;
            runningUserAggregate = Math.max(0, runningUserAggregate - bid.amount);
            runningMediaAggregate = Math.max(0, runningMediaAggregate - bid.amount);
          }
        } catch (ledgerError) {
          console.error(`Failed to create ledger entry for refund bid ${bidId}:`, ledgerError);
          // Don't fail the refund if ledger entry fails
        }
      }
      
      // Refund user balance (add back the amount) AFTER ledger entries are created
      const { sumWelcomeCreditAppliedForBids, balanceRefundInc } = require('../utils/welcomeCreditHelper');
      const welcomeRestore = await sumWelcomeCreditAppliedForBids(refund.bidIds);
      refundPromises.push(
        User.findByIdAndUpdate(userId, {
          $inc: balanceRefundInc(refund.totalAmount, welcomeRestore)
        })
      );
      
      const username = refund.user?.username || 'Unknown User';
      console.log(`💰 Refunding £${(refund.totalAmount / 100).toFixed(2)} to user ${username}`);
      
      // Update all bids for this user to 'vetoed' status
      refundPromises.push(
        Bid.updateMany(
          { _id: { $in: refund.bidIds } },
          { 
            $set: { 
              status: 'vetoed',
              vetoedBy: req.user._id,
              vetoedReason: reason || null,
              vetoedAt: new Date()
            } 
          }
        )
      );
    }
    
    await Promise.all(refundPromises);

    // Update Media.status to 'vetoed'
    media.status = 'vetoed';
    media.vetoedAt = new Date();
    media.vetoedBy = req.user._id;
    media.vetoedReason = reason || null;
    await media.save();

    // Update party.media[].status to 'vetoed' for ALL parties that have this media
    const partyUpdateResult = await Party.updateMany(
      { 'media.mediaId': mediaObjectIdForQuery },
      {
        $set: {
          'media.$.status': 'vetoed',
          'media.$.vetoedAt': new Date(),
          'media.$.vetoedBy': req.user._id
        }
      }
    );
    console.log(`📋 Updated party.media[] status for ${partyUpdateResult.modifiedCount} party entries`);

    // Send notifications to all users who bid on this media
    try {
      for (const [userId, refund] of refundsByUser) {
        // For global veto, we don't have a specific partyId, so we'll use null
        // The notification service should handle this gracefully
        notificationService.notifyMediaVetoed(
          userId,
          actualMediaId,
          media.title,
          null, // partyId - null for global veto
          'Global', // partyName
          refund.totalAmount,
          reason || null
        ).catch(err => console.error(`Error sending veto notification to user ${userId}:`, err));
      }
    } catch (notifError) {
      console.error('Error setting up notifications:', notifError);
      // Don't fail the veto if notifications fail
    }

    const totalRefunded = Array.from(refundsByUser.values()).reduce((sum, r) => sum + r.totalAmount, 0);

    res.json({
      message: 'Media globally vetoed successfully',
      media: {
        _id: media._id,
        uuid: media.uuid,
        title: media.title,
        status: media.status,
        vetoedAt: media.vetoedAt,
        vetoedBy: media.vetoedBy,
        vetoedReason: media.vetoedReason
      },
      refundedBidsCount: bidsToRefund.length,
      refundedUsersCount: refundsByUser.size,
      refundedAmount: totalRefunded,
      partyEntriesUpdated: partyUpdateResult.modifiedCount,
      notificationsSent: refundsByUser.size
    });
  } catch (error) {
    console.error('Error vetoing media:', error);
    res.status(500).json({ error: 'Error vetoing media', details: error.message });
  }
});

/**
 * @route   POST /api/media/:mediaId/unveto
 * @desc    Remove global veto from a media item (admin only)
 * @access  Private (admin)
 */
router.post('/:mediaId/unveto', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { mediaId } = req.params;

    if (!isValidObjectId(mediaId)) {
      return res.status(400).json({ error: 'Invalid media ID format' });
    }

    const media = await Media.findById(mediaId);
    if (!media) {
      return res.status(404).json({ error: 'Media not found' });
    }

    if (media.status !== 'vetoed') {
      return res.status(400).json({ error: 'Media is not globally vetoed' });
    }

    // Remove global veto
    media.status = 'active';
    media.vetoedAt = null;
    media.vetoedBy = null;
    media.vetoedReason = null;

    await media.save();

    // Send notifications to users who had bids on this media
    try {
      const notificationService = require('../services/notificationService');
      const Bid = require('../models/Bid');
      
      // Find all users who have vetoed bids on this media
      const bids = await Bid.find({ 
        mediaId: media._id, 
        status: 'vetoed' 
      }).populate('userId', '_id');

      const userIds = [...new Set(bids.map(bid => bid.userId._id.toString()))];

      // Send notifications
      for (const userId of userIds) {
        notificationService.notifyMediaUnvetoed(
          userId,
          media._id,
          media.title
        ).catch(err => console.error(`Error sending unveto notification to user ${userId}:`, err));
      }
    } catch (notifError) {
      console.error('Error sending unveto notifications:', notifError);
      // Don't fail the unveto if notifications fail
    }

    res.json({
      message: 'Global veto removed successfully',
      media: {
        _id: media._id,
        uuid: media.uuid,
        title: media.title,
        status: media.status
      },
      note: 'Media can now be added to parties again. Existing party vetoes remain in effect.'
    });
  } catch (error) {
    console.error('Error unvetoing media:', error);
    res.status(500).json({ error: 'Error unvetoing media', details: error.message });
  }
});

/**
 * @route   GET /api/media/vetoed
 * @desc    Get all globally vetoed media (admin only)
 * @access  Private (admin)
 */
router.get('/vetoed', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { page = 1, limit = 50, sortBy = 'vetoedAt', sortOrder = 'desc' } = req.query;

    const query = { status: 'vetoed' };
    const sort = {};
    
    if (sortBy === 'vetoedAt') {
      sort.vetoedAt = sortOrder === 'desc' ? -1 : 1;
    } else if (sortBy === 'title') {
      sort.title = sortOrder === 'desc' ? -1 : 1;
    } else {
      sort.vetoedAt = -1; // Default sort
    }

    const skip = (parseInt(page) - 1) * parseInt(limit);

    const [vetoedMedia, total] = await Promise.all([
      Media.find(query)
        .populate('vetoedBy', 'username uuid')
        .sort(sort)
        .skip(skip)
        .limit(parseInt(limit))
        .lean(),
      Media.countDocuments(query)
    ]);

    const formattedMedia = vetoedMedia.map(media => ({
      _id: media._id,
      uuid: media.uuid,
      title: media.title,
      artist: Array.isArray(media.artist) && media.artist.length > 0 ? media.artist[0].name : 'Unknown',
      coverArt: media.coverArt,
      status: media.status,
      vetoedAt: media.vetoedAt,
      vetoedBy: media.vetoedBy ? {
        _id: media.vetoedBy._id,
        username: media.vetoedBy.username,
        uuid: media.vetoedBy.uuid
      } : null,
      vetoedReason: media.vetoedReason
    }));

    res.json({
      vetoedMedia: formattedMedia,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Error fetching vetoed media:', error);
    res.status(500).json({ error: 'Failed to fetch vetoed media', details: error.message });
  }
});

// ========================================
// MEDIA DELETION LIFECYCLE (soft delete / restore / purge)
// ========================================

const mediaLifecycleService = require('../services/mediaLifecycleService');

/**
 * @route   GET /api/media/deleted
 * @desc    Get all soft-deleted media (admin only)
 */
router.get('/deleted', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { page = 1, limit = 50, sortBy = 'deletedAt', sortOrder = 'desc' } = req.query;
    const query = { status: 'deleted' };
    const sort = {};

    if (sortBy === 'deletedAt') {
      sort.deletedAt = sortOrder === 'desc' ? -1 : 1;
    } else if (sortBy === 'title') {
      sort.title = sortOrder === 'desc' ? -1 : 1;
    } else {
      sort.deletedAt = -1;
    }

    const skip = (parseInt(page, 10) - 1) * parseInt(limit, 10);
    const [deletedMedia, total] = await Promise.all([
      Media.find(query)
        .populate('deletedBy', 'username uuid')
        .sort(sort)
        .skip(skip)
        .limit(parseInt(limit, 10))
        .lean(),
      Media.countDocuments(query),
    ]);

    const formattedMedia = deletedMedia.map((item) => ({
      _id: item._id,
      uuid: item.uuid,
      title: item.title,
      artist: Array.isArray(item.artist) && item.artist.length > 0 ? item.artist[0].name : 'Unknown',
      coverArt: item.coverArt,
      contentForm: item.contentForm,
      contentType: item.contentType,
      status: item.status,
      deletedAt: item.deletedAt,
      deletedBy: item.deletedBy
        ? {
            _id: item.deletedBy._id,
            username: item.deletedBy.username,
            uuid: item.deletedBy.uuid,
          }
        : null,
      deletedReason: item.deletedReason,
    }));

    res.json({
      deletedMedia: formattedMedia,
      pagination: {
        page: parseInt(page, 10),
        limit: parseInt(limit, 10),
        total,
        pages: Math.ceil(total / parseInt(limit, 10)),
      },
    });
  } catch (error) {
    console.error('Error fetching deleted media:', error);
    res.status(500).json({ error: 'Failed to fetch deleted media', details: error.message });
  }
});

/**
 * @route   DELETE /api/media/:mediaId
 * @desc    Soft-delete media (owner or admin). Refunds active tips.
 */
router.delete('/:mediaId', authMiddleware, async (req, res) => {
  try {
    const { mediaId } = req.params;
    const { reason } = req.body || {};

    const media = await mediaLifecycleService.resolveMediaByIdentifier(mediaId);
    if (!media) {
      return res.status(404).json({ error: 'Media not found' });
    }

    if (!canDeleteMedia(req.user, media)) {
      return res.status(403).json({ error: 'Not authorized to delete this media' });
    }

    const result = await mediaLifecycleService.softDeleteMedia(media, req.user, reason);

    res.json({
      message: 'Media deleted successfully',
      media: {
        _id: result.media._id,
        uuid: result.media.uuid,
        title: result.media.title,
        status: result.media.status,
        deletedAt: result.media.deletedAt,
      },
      refundedBidsCount: result.refundedBidsCount,
      refundedUsersCount: result.refundedUsersCount,
      refundedAmount: result.refundedAmount,
    });
  } catch (error) {
    console.error('Error deleting media:', error);
    const status = error.message?.includes('already deleted') || error.message?.includes('vetoed') ? 400 : 500;
    res.status(status).json({ error: error.message || 'Error deleting media' });
  }
});

/**
 * @route   POST /api/media/:mediaId/restore
 * @desc    Restore soft-deleted media (admin only). Does not restore refunded tips.
 */
router.post('/:mediaId/restore', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const media = await mediaLifecycleService.resolveMediaByIdentifier(req.params.mediaId);
    if (!media) {
      return res.status(404).json({ error: 'Media not found' });
    }

    const restored = await mediaLifecycleService.restoreMedia(media);

    res.json({
      message: 'Media restored successfully',
      media: {
        _id: restored._id,
        uuid: restored.uuid,
        title: restored.title,
        status: restored.status,
      },
      note: 'Refunded tips are not re-applied. The media can receive new tips.',
    });
  } catch (error) {
    console.error('Error restoring media:', error);
    const status = error.message?.includes('not deleted') ? 400 : 500;
    res.status(status).json({ error: error.message || 'Error restoring media' });
  }
});

/**
 * @route   DELETE /api/media/:mediaId/purge
 * @desc    Permanently delete soft-deleted media (admin only). Financial records are retained.
 */
router.delete('/:mediaId/purge', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const media = await mediaLifecycleService.resolveMediaByIdentifier(req.params.mediaId);
    if (!media) {
      return res.status(404).json({ error: 'Media not found' });
    }

    const result = await mediaLifecycleService.purgeMedia(media);

    res.json({
      message: 'Media permanently deleted',
      purgedId: result.purgedId,
      title: result.title,
      note: 'Bid and ledger records are retained for audit purposes.',
    });
  } catch (error) {
    console.error('Error purging media:', error);
    const status = error.message?.includes('soft-deleted') ? 400 : 500;
    res.status(status).json({ error: error.message || 'Error purging media' });
  }
});

module.exports = router;

