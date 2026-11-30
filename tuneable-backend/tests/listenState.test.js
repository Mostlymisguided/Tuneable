const {
  normalizeListenState,
  classifyListenState,
  matchesListenState,
  allowsViewerRecentTips,
  listenMongoClause,
  restrictIdList,
  filterItemsByListenState,
  annotateViewerListen,
} = require('../utils/listenState');

const TIPPED = 'a'.repeat(24);
const HEARD = 'b'.repeat(24);
const FRESH = 'c'.repeat(24);
const BOTH = 'd'.repeat(24);

function index() {
  return {
    tippedIds: new Set([TIPPED, BOTH]),
    heardIds: new Set([HEARD, BOTH]),
  };
}

describe('listen state', () => {
  it('treats a missing or unknown value as the public chart', () => {
    expect(normalizeListenState(undefined)).toBe('all');
    expect(normalizeListenState('Fresh')).toBe('fresh');
    expect(normalizeListenState('nope')).toBe('all');
  });

  it('lets a tip win over a qualified play', () => {
    expect(classifyListenState({ tipped: true, heard: true })).toBe('tipped');
    expect(classifyListenState({ tipped: false, heard: true })).toBe('dismissed');
    expect(classifyListenState({ tipped: false, heard: false })).toBe('fresh');
  });

  it('keeps recent personal tips only on the public chart and the tipped slice', () => {
    expect(allowsViewerRecentTips('all')).toBe(true);
    expect(allowsViewerRecentTips('tipped')).toBe(true);
    expect(allowsViewerRecentTips('fresh')).toBe(false);
    expect(allowsViewerRecentTips('dismissed')).toBe(false);
  });

  it('builds a pre-limit id constraint', () => {
    const heard = index();
    expect(listenMongoClause('all', heard)).toBeNull();
    expect(listenMongoClause('tipped', heard)._id.$in.map(String)).toEqual([TIPPED, BOTH]);
    expect(listenMongoClause('dismissed', heard)._id.$in.map(String)).toEqual([HEARD]);
    expect(listenMongoClause('fresh', heard)._id.$nin.map(String).sort()).toEqual(
      [BOTH, HEARD, TIPPED].sort()
    );
    expect(listenMongoClause('fresh', { tippedIds: new Set(), heardIds: new Set() })).toBeNull();
    expect(listenMongoClause('tipped', null)).toEqual({ _id: { $in: [] } });
  });

  it('drops ids and rows that are outside the slice', () => {
    const heard = index();
    expect(restrictIdList([FRESH, TIPPED, HEARD, BOTH], 'fresh', heard).map(String)).toEqual([FRESH]);
    expect(restrictIdList([FRESH], 'dismissed', null)).toEqual([]);
    expect(filterItemsByListenState(
      [{ _id: FRESH }, { _id: TIPPED }, { _id: HEARD }],
      'dismissed',
      heard
    ).map((row) => row._id)).toEqual([HEARD]);
  });

  it('stamps both flags from the viewer index', () => {
    const rows = annotateViewerListen(
      [{ _id: BOTH }, { _id: HEARD }, { _id: FRESH }],
      index()
    );
    expect(rows.map((row) => [row.viewerTipped, row.viewerHeard])).toEqual([
      [true, true],
      [false, true],
      [false, false],
    ]);
    expect(matchesListenState('tipped', { tipped: true, heard: true })).toBe(true);
  });
});
