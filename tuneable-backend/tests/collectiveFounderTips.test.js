const {
  founderTipWindows,
  founderTipTotal,
  founderTuneByteAwards,
  attributeCollectiveTuneBytes,
  sumFounderTipsForCollectives,
  collectiveRankingAggregate,
  freezeFounderTipScope,
  parseFoundedAt,
} = require('../utils/collectiveFounderTips');

const founderId = '64b000000000000000000001';
const otherId = '64b000000000000000000002';
const createdAt = new Date('2024-01-01T00:00:00.000Z');

function collective(members, id = 'col-1') {
  return { _id: id, createdAt, members };
}

describe('collective founder tips', () => {
  it('counts a founding owner\'s tips from before the collective existed', () => {
    const windows = founderTipWindows(collective([{
      userId: founderId,
      role: 'founder',
      joinedAt: new Date('2024-01-01T00:00:20.000Z'),
    }]));
    const total = founderTipTotal(windows, [
      { userId: founderId, amount: 100, createdAt: new Date('2023-06-01T00:00:00.000Z'), status: 'active' },
      { userId: founderId, amount: 50, createdAt: new Date('2024-03-01T00:00:00.000Z'), status: 'active' },
      { userId: founderId, amount: 25, createdAt: new Date('2024-04-01T00:00:00.000Z'), status: 'refunded' },
    ]);
    expect(total).toBe(150);
  });

  it('sums TuneBytes on the founder tips that count, and skips refunded tips', () => {
    const windows = founderTipWindows(collective([{
      userId: founderId,
      role: 'founder',
      joinedAt: new Date('2024-01-01T00:00:20.000Z'),
    }]));
    const awards = founderTuneByteAwards(windows, [
      { _id: 'b1', userId: founderId, amount: 100, tuneBytesEarned: 12.5, createdAt: new Date('2023-06-01T00:00:00.000Z'), status: 'active' },
      { _id: 'b2', userId: founderId, amount: 50, tuneBytesEarned: 4, createdAt: new Date('2024-03-01T00:00:00.000Z'), status: 'active' },
      { _id: 'b3', userId: founderId, amount: 25, tuneBytesEarned: 99, createdAt: new Date('2024-04-01T00:00:00.000Z'), status: 'refunded' },
    ]);
    expect(awards.map((award) => award.bidId)).toEqual(['b1', 'b2']);
    expect(awards.reduce((sum, award) => sum + award.earned, 0)).toBe(16.5);
  });

  it('keeps the media id on each founder TuneBytes award', () => {
    const windows = founderTipWindows(collective([{
      userId: founderId,
      role: 'founder',
      joinedAt: new Date('2024-01-01T00:00:20.000Z'),
    }]));
    const awards = founderTuneByteAwards(windows, [
      { _id: 'b1', mediaId: 'm1', userId: founderId, tuneBytesEarned: 3, createdAt: new Date('2024-02-01T00:00:00.000Z'), status: 'active' },
    ]);
    expect(awards).toEqual([{ bidId: 'b1', mediaId: 'm1', earned: 3 }]);
  });

  it('attributes TuneBytes per media and counts a bid only once', () => {
    const { total, byMedia } = attributeCollectiveTuneBytes(
      [
        { bidId: 'b1', mediaId: 'm1', earned: 10 },
        { bidId: 'b2', mediaId: 'm2', earned: 4 },
      ],
      [
        { bidId: 'b1', mediaId: 'm1', tuneBytesEarned: 10 },
        { bidId: 'b3', mediaId: 'm1', tuneBytesEarned: 6 },
        { bidId: '', mediaId: 'm9', tuneBytesEarned: 100 },
      ]
    );
    expect(total).toBe(20);
    expect(byMedia.get('m1')).toBe(16);
    expect(byMedia.get('m2')).toBe(4);
    expect(byMedia.has('m9')).toBe(false);
  });

  it('counts founder tips from the founded date, including tips from before they were made founder', () => {
    const windows = founderTipWindows({
      ...collective([{
        userId: founderId,
        role: 'founder',
        founderTipScope: 'since',
        founderSince: new Date('2024-09-01T00:00:00.000Z'),
        joinedAt: new Date('2024-09-01T00:00:00.000Z'),
      }]),
      foundedAt: new Date('2024-06-01T00:00:00.000Z'),
    });
    const total = founderTipTotal(windows, [
      { userId: founderId, amount: 40, createdAt: new Date('2024-02-01T00:00:00.000Z'), status: 'active' },
      { userId: founderId, amount: 15, createdAt: new Date('2024-06-01T00:00:00.000Z'), status: 'active' },
      { userId: founderId, amount: 8, createdAt: new Date('2024-08-01T00:00:00.000Z'), status: 'active' },
    ]);
    expect(total).toBe(23);
  });

  it('counts every founder tip when the collective has no founded date', () => {
    const windows = founderTipWindows(collective([{
      userId: founderId,
      role: 'founder',
      founderTipScope: 'since',
      founderSince: new Date('2024-09-01T00:00:00.000Z'),
      joinedAt: new Date('2024-09-01T00:00:00.000Z'),
    }]));
    const total = founderTipTotal(windows, [
      { userId: founderId, amount: 40, createdAt: new Date('2024-02-01T00:00:00.000Z'), status: 'active' },
      { userId: founderId, amount: 15, createdAt: new Date('2024-10-01T00:00:00.000Z'), status: 'active' },
    ]);
    expect(total).toBe(55);
  });

  it('counts every tip when a founder is invited as a founder', () => {
    const windows = founderTipWindows(collective([{
      userId: founderId,
      role: 'founder',
      founderTipScope: 'all',
      founderSince: new Date('2024-08-01T00:00:00.000Z'),
      joinedAt: new Date('2024-08-01T00:00:00.000Z'),
    }]));
    const total = founderTipTotal(windows, [
      { userId: founderId, amount: 80, createdAt: new Date('2024-02-01T00:00:00.000Z'), status: 'active' },
    ]);
    expect(total).toBe(80);
  });

  it('counts admins and members from when they joined, and still counts a founder from the founded date', () => {
    const memberId = '64b000000000000000000003';
    const windows = founderTipWindows({
      ...collective([
        {
          userId: founderId,
          role: 'founder',
          founderTipScope: 'since',
          founderSince: new Date('2024-05-01T00:00:00.000Z'),
          joinedAt: new Date('2024-05-01T00:00:00.000Z'),
        },
        {
          userId: otherId,
          role: 'admin',
          joinedAt: new Date('2024-06-01T00:00:00.000Z'),
        },
        {
          userId: memberId,
          role: 'member',
          joinedAt: new Date('2024-03-01T00:00:00.000Z'),
        },
      ]),
      foundedAt: new Date('2024-01-01T00:00:00.000Z'),
    });

    const total = founderTipTotal(windows, [
      { userId: founderId, amount: 40, createdAt: new Date('2024-04-01T00:00:00.000Z'), status: 'active' },
      { userId: founderId, amount: 60, createdAt: new Date('2024-05-01T00:00:00.000Z'), status: 'active' },
      { userId: otherId, amount: 9, createdAt: new Date('2024-05-15T00:00:00.000Z'), status: 'active' },
      { userId: otherId, amount: 11, createdAt: new Date('2024-06-01T00:00:00.000Z'), status: 'active' },
      { userId: memberId, amount: 4, createdAt: new Date('2024-02-01T00:00:00.000Z'), status: 'active' },
      { userId: memberId, amount: 6, createdAt: new Date('2024-03-01T00:00:00.000Z'), status: 'active' },
    ]);
    expect(total).toBe(117);
  });

  it('stops counting an admin\'s tips after they leave', () => {
    const windows = founderTipWindows(collective([{
      userId: otherId,
      role: 'admin',
      joinedAt: new Date('2024-03-01T00:00:00.000Z'),
      leftAt: new Date('2024-07-01T00:00:00.000Z'),
    }]));
    const total = founderTipTotal(windows, [
      { userId: otherId, amount: 5, createdAt: new Date('2024-02-01T00:00:00.000Z'), status: 'active' },
      { userId: otherId, amount: 8, createdAt: new Date('2024-04-01T00:00:00.000Z'), status: 'active' },
      { userId: otherId, amount: 13, createdAt: new Date('2024-08-01T00:00:00.000Z'), status: 'active' },
    ]);
    expect(total).toBe(8);
  });

  it('leaves the Tuneable account out of a collective total', () => {
    const windows = founderTipWindows(collective([
      { userId: founderId, role: 'founder', joinedAt: createdAt },
      { userId: otherId, role: 'admin', joinedAt: createdAt },
    ]), { excludeUserIds: [founderId] });
    const total = founderTipTotal(windows, [
      { userId: founderId, amount: 500, createdAt: new Date('2024-06-01T00:00:00.000Z'), status: 'active' },
      { userId: otherId, amount: 12, createdAt: new Date('2024-06-01T00:00:00.000Z'), status: 'active' },
    ]);
    expect(total).toBe(12);
  });

  it('keeps a former founder\'s tips from before they left', () => {
    const windows = founderTipWindows(collective([{
      userId: founderId,
      role: 'founder',
      founderTipScope: 'all',
      leftAt: new Date('2024-07-01T00:00:00.000Z'),
    }]));
    const total = founderTipTotal(windows, [
      { userId: founderId, amount: 30, createdAt: new Date('2024-02-01T00:00:00.000Z'), status: 'active' },
      { userId: founderId, amount: 70, createdAt: new Date('2024-08-01T00:00:00.000Z'), status: 'active' },
    ]);
    expect(total).toBe(30);
  });

  it('gives the same founder history to each collective they founded', () => {
    const tips = [
      { userId: founderId, amount: 100, createdAt: new Date('2023-01-01T00:00:00.000Z'), status: 'active' },
    ];
    const founder = {
      userId: { _id: founderId },
      role: 'founder',
      founderTipScope: 'all',
    };
    const totals = sumFounderTipsForCollectives([
      collective([founder], 'col-a'),
      collective([founder], 'col-b'),
    ], tips);
    expect(totals.get('col-a')).toBe(100);
    expect(totals.get('col-b')).toBe(100);
  });

  it('remembers an original founder so a later join-date edit does not drop their history', () => {
    const row = {
      userId: founderId,
      role: 'founder',
      joinedAt: new Date('2024-01-01T00:00:10.000Z'),
    };
    expect(freezeFounderTipScope(collective([row]), row)).toBe(true);
    expect(row.founderTipScope).toBe('all');
    row.joinedAt = new Date('2026-01-01T00:00:00.000Z');
    const total = founderTipTotal(founderTipWindows(collective([row])), [
      { userId: founderId, amount: 20, createdAt: new Date('2023-01-01T00:00:00.000Z'), status: 'active' },
    ]);
    expect(total).toBe(20);
  });

  it('stores a founded date and treats a blank value as no date', () => {
    const parsed = parseFoundedAt('2014-05-01');
    expect(parsed.ok).toBe(true);
    expect(parsed.date.toISOString()).toBe('2014-05-01T00:00:00.000Z');
    expect(parseFoundedAt('').date).toBeNull();
    expect(parseFoundedAt('not-a-date').ok).toBe(false);
  });

  it('adds founder tips on top of tips the collective\'s media already received', () => {
    expect(collectiveRankingAggregate(200, 150)).toBe(350);
    expect(collectiveRankingAggregate(undefined, 150)).toBe(150);
  });
});
