/**
 * Platform solvency math (no database).
 * Run: npx jest tests/solvencyPolicy.test.js
 */

const {
  buildEntitySolvency,
  buildPlatformSolvency,
  decidePlayAccess,
  freePlaysForMedia,
  isPodcastMedia,
} = require('../utils/solvencyPolicy');

describe('buildEntitySolvency', () => {
  it('stays unlocked inside the free-play grant with no tips', () => {
    const slice = buildEntitySolvency({
      tipPence: 0,
      qualifiedPlays: 500,
      freePlays: 1111,
      floorPence: 1,
    });
    expect(slice.chargeablePlays).toBe(0);
    expect(slice.deficitPence).toBe(0);
    expect(slice.unlocked).toBe(true);
    expect(slice.freePlaysRemaining).toBe(611);
  });

  it('requires floor × chargeable plays after free allowance', () => {
    const slice = buildEntitySolvency({
      tipPence: 10,
      qualifiedPlays: 1121,
      freePlays: 1111,
      floorPence: 1,
    });
    expect(slice.chargeablePlays).toBe(10);
    expect(slice.requiredPence).toBe(10);
    expect(slice.deficitPence).toBe(0);
    expect(slice.unlocked).toBe(true);
  });

  it('reports the tip needed to clear a deficit', () => {
    const slice = buildEntitySolvency({
      tipPence: 2,
      qualifiedPlays: 1121,
      freePlays: 1111,
      floorPence: 1,
    });
    expect(slice.deficitPence).toBe(8);
    expect(slice.unlocked).toBe(false);
  });
});

describe('buildPlatformSolvency', () => {
  it('is solvent at or above the floor with no free buffer', () => {
    expect(buildPlatformSolvency({
      tipPence: 100,
      qualifiedPlays: 100,
      floorPence: 1,
    }).solvent).toBe(true);

    expect(buildPlatformSolvency({
      tipPence: 99,
      qualifiedPlays: 100,
      floorPence: 1,
    }).deficitPence).toBe(1);
  });

  it('treats zero plays as solvent', () => {
    expect(buildPlatformSolvency({ tipPence: 0, qualifiedPlays: 0, floorPence: 1 }).solvent).toBe(true);
  });
});

describe('decidePlayAccess OR gate', () => {
  const underwaterPlatform = buildPlatformSolvency({
    tipPence: 0,
    qualifiedPlays: 2000,
    floorPence: 1,
  });
  const lockedUser = buildEntitySolvency({
    tipPence: 0,
    qualifiedPlays: 2000,
    freePlays: 1111,
    floorPence: 1,
  });
  const unlockedUser = buildEntitySolvency({
    tipPence: 0,
    qualifiedPlays: 10,
    freePlays: 1111,
    floorPence: 1,
  });
  const lockedMedia = buildEntitySolvency({
    tipPence: 0,
    qualifiedPlays: 500,
    freePlays: 111,
    floorPence: 1,
  });
  const unlockedMedia = buildEntitySolvency({
    tipPence: 50,
    qualifiedPlays: 150,
    freePlays: 111,
    floorPence: 1,
  });

  it('allows everyone while the platform is solvent', () => {
    const decision = decidePlayAccess({
      platform: buildPlatformSolvency({ tipPence: 50, qualifiedPlays: 40, floorPence: 1 }),
      user: lockedUser,
      media: lockedMedia,
      enforcement: true,
    });
    expect(decision.allowed).toBe(true);
    expect(decision.reason).toBe('platform_solvent');
  });

  it('allows when only the listener is unlocked', () => {
    const decision = decidePlayAccess({
      platform: underwaterPlatform,
      user: unlockedUser,
      media: lockedMedia,
      enforcement: true,
    });
    expect(decision.allowed).toBe(true);
    expect(decision.reason).toBe('user_unlocked');
  });

  it('allows when only the media is unlocked (creator/sponsor headroom)', () => {
    const decision = decidePlayAccess({
      platform: underwaterPlatform,
      user: lockedUser,
      media: unlockedMedia,
      enforcement: true,
    });
    expect(decision.allowed).toBe(true);
    expect(decision.reason).toBe('media_unlocked');
  });

  it('blocks only when both sides are locked', () => {
    const decision = decidePlayAccess({
      platform: underwaterPlatform,
      user: lockedUser,
      media: lockedMedia,
      enforcement: true,
    });
    expect(decision.allowed).toBe(false);
    expect(decision.reason).toBe('both_locked');
    expect(decision.tipToUnlockUserPence).toBeGreaterThan(0);
    expect(decision.tipToUnlockMediaPence).toBeGreaterThan(0);
  });

  it('reports wouldAllow but still allows when enforcement is off', () => {
    const decision = decidePlayAccess({
      platform: underwaterPlatform,
      user: lockedUser,
      media: lockedMedia,
      enforcement: false,
    });
    expect(decision.wouldAllow).toBe(false);
    expect(decision.allowed).toBe(true);
    expect(decision.reason).toBe('enforcement_off');
  });
});

describe('podcast free-play grant', () => {
  it('detects podcasts and uses the smaller free-play pool', () => {
    expect(isPodcastMedia({ contentForm: ['podcastepisode'] })).toBe(true);
    expect(freePlaysForMedia({ contentForm: ['tune'] })).toBe(1111);
    expect(freePlaysForMedia({ contentForm: ['podcast'] })).toBe(111);
  });
});
