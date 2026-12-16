/**
 * Platform solvency: an aim (default 1p per qualified play), not a hard per-stream price.
 *
 * While platform tip÷play meets the floor, listening stays open (rich uphold the poor).
 * When the platform is short, a play is allowed if the listener OR the media is unlocked
 * (OR gate). Either side clears by tipping enough to cover F × chargeable plays after
 * free allowances.
 *
 * Tunables via env (defaults in parentheses):
 *   SOLVENCY_FLOOR_PENCE (1)
 *   SOLVENCY_FREE_LISTENER_PLAYS (1111)
 *   SOLVENCY_FREE_MEDIA_PLAYS (1111)
 *   SOLVENCY_FREE_PODCAST_PLAYS (111)
 *   SOLVENCY_ENFORCEMENT (true)
 */

function envInt(name, fallback) {
  const raw = process.env[name];
  if (raw == null || raw === '') return fallback;
  const n = parseInt(raw, 10);
  return Number.isFinite(n) ? n : fallback;
}

function envBool(name, fallback) {
  const raw = process.env[name];
  if (raw == null || raw === '') return fallback;
  const v = String(raw).trim().toLowerCase();
  if (['0', 'false', 'no', 'off'].includes(v)) return false;
  if (['1', 'true', 'yes', 'on'].includes(v)) return true;
  return fallback;
}

const SOLVENCY_FLOOR_PENCE = Math.max(0, envInt('SOLVENCY_FLOOR_PENCE', 1));
const SOLVENCY_FREE_LISTENER_PLAYS = Math.max(0, envInt('SOLVENCY_FREE_LISTENER_PLAYS', 1111));
const SOLVENCY_FREE_MEDIA_PLAYS = Math.max(0, envInt('SOLVENCY_FREE_MEDIA_PLAYS', 1111));
const SOLVENCY_FREE_PODCAST_PLAYS = Math.max(0, envInt('SOLVENCY_FREE_PODCAST_PLAYS', 111));
const SOLVENCY_ENFORCEMENT = envBool('SOLVENCY_ENFORCEMENT', true);

const PODCAST_CONTENT_FORMS = new Set([
  'podcast',
  'podcastseries',
  'episode',
  'podcastepisode',
]);

function toNonNegative(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return n;
}

function roundPence(value) {
  return Math.round(value * 10000) / 10000;
}

function asList(value) {
  if (value == null || value === '') return [];
  return Array.isArray(value) ? value : [value];
}

function isPodcastMedia(media) {
  if (!media) return false;
  const forms = asList(media.contentForm).map((v) => String(v).toLowerCase());
  if (forms.some((f) => PODCAST_CONTENT_FORMS.has(f))) return true;
  const types = asList(media.contentType).map((v) => String(v).toLowerCase());
  return types.some((t) => t.includes('podcast'));
}

function freePlaysForMedia(media) {
  return isPodcastMedia(media)
    ? SOLVENCY_FREE_PODCAST_PLAYS
    : SOLVENCY_FREE_MEDIA_PLAYS;
}

/**
 * Entity (user or media) deficit after free-play grant.
 * unlocked when deficit is 0 (still inside free allowance, or tips cover the rest).
 */
function buildEntitySolvency({
  tipPence,
  qualifiedPlays,
  freePlays,
  floorPence = SOLVENCY_FLOOR_PENCE,
}) {
  const tips = toNonNegative(tipPence);
  const plays = Math.floor(toNonNegative(qualifiedPlays));
  const free = Math.max(0, Math.floor(toNonNegative(freePlays)));
  const floor = Math.max(0, toNonNegative(floorPence));
  const chargeablePlays = Math.max(0, plays - free);
  const requiredPence = floor * chargeablePlays;
  const deficitPence = Math.max(0, requiredPence - tips);
  const surplusPence = Math.max(0, tips - requiredPence);
  const pencePerPlay = plays > 0 ? roundPence(tips / plays) : null;

  return {
    tipPence: tips,
    qualifiedPlays: plays,
    freePlays: free,
    freePlaysRemaining: Math.max(0, free - plays),
    chargeablePlays,
    floorPence: floor,
    requiredPence,
    deficitPence: roundPence(deficitPence),
    surplusPence: roundPence(surplusPence),
    pencePerPlay,
    unlocked: deficitPence <= 0,
  };
}

/** Platform aim uses raw tips÷plays (no free buffer). */
function buildPlatformSolvency({
  tipPence,
  qualifiedPlays,
  floorPence = SOLVENCY_FLOOR_PENCE,
}) {
  const tips = toNonNegative(tipPence);
  const plays = Math.floor(toNonNegative(qualifiedPlays));
  const floor = Math.max(0, toNonNegative(floorPence));
  const requiredPence = floor * plays;
  const deficitPence = Math.max(0, requiredPence - tips);
  const surplusPence = Math.max(0, tips - requiredPence);
  const pencePerPlay = plays > 0 ? roundPence(tips / plays) : null;

  return {
    tipPence: tips,
    qualifiedPlays: plays,
    floorPence: floor,
    requiredPence,
    deficitPence: roundPence(deficitPence),
    surplusPence: roundPence(surplusPence),
    pencePerPlay,
    solvent: deficitPence <= 0,
  };
}

/**
 * OR gate: when the platform is underwater, allow if listener OR media is unlocked.
 * When solvent, allow everyone.
 */
function decidePlayAccess({
  platform,
  user,
  media,
  enforcement = SOLVENCY_ENFORCEMENT,
  gate = 'or',
}) {
  const platformSolvent = Boolean(platform?.solvent);
  const userUnlocked = Boolean(user?.unlocked);
  const mediaUnlocked = Boolean(media?.unlocked);

  let allowed = true;
  let reason = 'platform_solvent';

  if (!platformSolvent) {
    if (gate === 'and') {
      allowed = userUnlocked && mediaUnlocked;
      reason = allowed ? 'both_unlocked' : 'and_gate_locked';
    } else {
      allowed = userUnlocked || mediaUnlocked;
      if (allowed) {
        reason = userUnlocked ? 'user_unlocked' : 'media_unlocked';
      } else {
        reason = 'both_locked';
      }
    }
  }

  const wouldAllow = allowed;
  const enforced = Boolean(enforcement);
  if (!enforced) {
    allowed = true;
    if (!wouldAllow) reason = 'enforcement_off';
  }

  return {
    allowed,
    wouldAllow,
    enforcement: enforced,
    gate: gate === 'and' ? 'and' : 'or',
    reason,
    platformSolvent,
    userUnlocked,
    mediaUnlocked,
    tipToUnlockUserPence: userUnlocked ? 0 : Math.ceil(toNonNegative(user?.deficitPence)),
    tipToUnlockMediaPence: mediaUnlocked ? 0 : Math.ceil(toNonNegative(media?.deficitPence)),
  };
}

function getSolvencyConfig() {
  return {
    floorPence: SOLVENCY_FLOOR_PENCE,
    freeListenerPlays: SOLVENCY_FREE_LISTENER_PLAYS,
    freeMediaPlays: SOLVENCY_FREE_MEDIA_PLAYS,
    freePodcastPlays: SOLVENCY_FREE_PODCAST_PLAYS,
    enforcement: SOLVENCY_ENFORCEMENT,
    gate: 'or',
  };
}

module.exports = {
  SOLVENCY_FLOOR_PENCE,
  SOLVENCY_FREE_LISTENER_PLAYS,
  SOLVENCY_FREE_MEDIA_PLAYS,
  SOLVENCY_FREE_PODCAST_PLAYS,
  SOLVENCY_ENFORCEMENT,
  PODCAST_CONTENT_FORMS,
  isPodcastMedia,
  freePlaysForMedia,
  buildEntitySolvency,
  buildPlatformSolvency,
  decidePlayAccess,
  getSolvencyConfig,
};
