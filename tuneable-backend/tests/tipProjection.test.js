/**
 * Tip-chart projection math. No database.
 * Run: npx jest tests/tipProjection.test.js
 */

const { summarizePool, requiredTipPence } = require('../services/tipProjectionService');

const tunes = [
  { id: 'a', title: 'Alpha', pence: 500 },
  { id: 'b', title: 'Bravo', pence: 400 },
  { id: 'me', title: 'Mine', pence: 300 },
  { id: 'c', title: 'Charlie', pence: 200 },
  { id: 'zero', title: 'Silent', pence: 0 },
];

describe('summarizePool', () => {
  test('a higher tip moves one place and equal money stays behind', () => {
    const placed = summarizePool(tunes, 'me', 300, 450, [1, 3, 10]);
    expect(placed.currentRank).toBe(3);
    expect(placed.projectedRank).toBe(2);
    expect(placed.cutoffs.map((row) => [row.rank, row.pence, row.title])).toEqual([
      [1, 500, 'Alpha'],
      [3, 300, 'Mine'],
    ]);

    const tied = summarizePool(
      [
        { id: 'a', title: 'Alpha', pence: 100 },
        { id: 'me', title: 'Mine', pence: 100 },
      ],
      'me',
      100,
      101,
      [1]
    );
    expect(tied.currentRank).toBe(2);
    expect(tied.projectedRank).toBe(1);
  });

  test('a tune with no tips in the window is off the chart until the tip lands', () => {
    const unlisted = summarizePool(tunes, 'new', 0, 50, [10]);
    expect(unlisted.currentRank).toBeNull();
    expect(unlisted.projectedRank).toBe(5);
    expect(unlisted.cutoffs.find((row) => row.rank === 10)).toBeUndefined();
  });
});

describe('requiredTipPence', () => {
  test('the gap is one penny past the tune at that rank, raised to the minimum', () => {
    expect(requiredTipPence({
      currentRank: 3,
      currentPence: 300,
      targetRank: 1,
      occupantPence: 500,
      minPence: 1,
    }).requiredPence).toBe(201);

    expect(requiredTipPence({
      currentRank: 1,
      currentPence: 500,
      targetRank: 1,
      occupantPence: 500,
      minPence: 1,
    })).toMatchObject({ requiredPence: 0, alreadyThere: true });

    expect(requiredTipPence({
      currentRank: null,
      currentPence: 0,
      targetRank: 10,
      occupantPence: null,
      minPence: 11,
    }).requiredPence).toBe(11);

    expect(requiredTipPence({
      currentRank: null,
      currentPence: 0,
      targetRank: 1,
      occupantPence: 5,
      minPence: 50,
    }).requiredPence).toBe(50);
  });
});
