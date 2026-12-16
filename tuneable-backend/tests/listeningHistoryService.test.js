/**
 * Listening history play counting (mocked models).
 * Run: npx jest tests/listeningHistoryService.test.js
 */

const mongoose = require('mongoose');

const mediaId = new mongoose.Types.ObjectId();
const userId = new mongoose.Types.ObjectId();
const historyId = new mongoose.Types.ObjectId();

const mediaDoc = {
  _id: mediaId,
  uuid: 'media-uuid',
  title: 'Test Track',
  artist: [{ name: 'Test Artist' }],
  coverArt: 'https://example.com/art.jpg',
  duration: 200,
};

jest.mock('../models/Media', () => ({
  findByIdentifier: jest.fn(),
  updateOne: jest.fn(),
}));

jest.mock('../models/ListeningHistory', () => ({
  findOne: jest.fn(),
  findOneAndUpdate: jest.fn(),
}));

jest.mock('../services/solvencyService', () => ({
  evaluatePlayAccess: jest.fn(),
}));

const Media = require('../models/Media');
const ListeningHistory = require('../models/ListeningHistory');
const { evaluatePlayAccess } = require('../services/solvencyService');
const {
  ListeningHistoryError,
  trackListeningSession,
} = require('../services/listeningHistoryService');

function historyDoc(overrides = {}) {
  return {
    _id: historyId,
    userId,
    mediaId,
    sessionId: 'session-1',
    countedAsPlay: false,
    listenDurationSeconds: 0,
    completedAt: null,
    ...overrides,
  };
}

describe('trackListeningSession', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Media.findByIdentifier.mockResolvedValue(mediaDoc);
    Media.updateOne.mockResolvedValue({ modifiedCount: 1 });
    ListeningHistory.findOne.mockResolvedValue(null);
    evaluatePlayAccess.mockResolvedValue({
      decision: {
        allowed: true,
        tipToUnlockUserPence: 0,
        tipToUnlockMediaPence: 0,
      },
    });
  });

  it('rejects missing mediaId/sessionId', async () => {
    await expect(trackListeningSession({
      userId,
      mediaId: null,
      sessionId: 's',
    })).rejects.toMatchObject({ status: 400 });
  });

  it('rejects unknown media', async () => {
    Media.findByIdentifier.mockResolvedValue(null);
    await expect(trackListeningSession({
      userId,
      mediaId: mediaId.toString(),
      sessionId: 's',
    })).rejects.toBeInstanceOf(ListeningHistoryError);
  });

  it('does not increment playCount for a short skip', async () => {
    const saved = historyDoc({ listenDurationSeconds: 8 });
    ListeningHistory.findOneAndUpdate.mockResolvedValue(saved);

    const result = await trackListeningSession({
      userId,
      mediaId: mediaId.toString(),
      sessionId: 'session-1',
      currentTime: 8,
      duration: 200,
      client: 'web',
    });

    expect(result.playCounted).toBe(false);
    expect(Media.updateOne).not.toHaveBeenCalled();
    expect(ListeningHistory.findOneAndUpdate).toHaveBeenCalledTimes(1);

    const update = ListeningHistory.findOneAndUpdate.mock.calls[0][1];
    const overlap = Object.keys(update.$set).filter((key) => Object.prototype.hasOwnProperty.call(update.$setOnInsert, key));
    expect(overlap).toEqual([]);
    expect(update.$set.mediaId).toBe(mediaId);
    expect(update.$setOnInsert).not.toHaveProperty('mediaId');
  });

  it('increments playCount once when the session first qualifies', async () => {
    const existing = historyDoc({
      listenDurationSeconds: 10,
      lastPositionSeconds: 10,
      lastPlayedAt: new Date(Date.now() - 25_000),
    });
    ListeningHistory.findOne.mockImplementation((query) => {
      if (query && query.countedAsPlay === true) return Promise.resolve(null);
      return Promise.resolve(existing);
    });
    const saved = historyDoc({ listenDurationSeconds: 35 });
    ListeningHistory.findOneAndUpdate
      .mockResolvedValueOnce(saved)
      .mockResolvedValueOnce({ ...saved, countedAsPlay: true });

    const result = await trackListeningSession({
      userId,
      mediaId: mediaId.toString(),
      sessionId: 'session-1',
      currentTime: 35,
      duration: 200,
      client: 'mobile',
    });

    expect(result.playCounted).toBe(true);
    expect(Media.updateOne).toHaveBeenCalledWith(
      { _id: mediaId },
      { $inc: { playCount: 1 } }
    );
  });

  it('does not count a forward seek or a completed flag without listen time', async () => {
    const existing = historyDoc({
      listenDurationSeconds: 2,
      lastPositionSeconds: 2,
      lastPlayedAt: new Date(),
    });
    ListeningHistory.findOne.mockResolvedValue(existing);
    ListeningHistory.findOneAndUpdate.mockResolvedValue(existing);

    const result = await trackListeningSession({
      userId,
      mediaId: mediaId.toString(),
      sessionId: 'session-1',
      currentTime: 180,
      duration: 200,
      completed: true,
    });

    expect(result.playCounted).toBe(false);
    expect(Media.updateOne).not.toHaveBeenCalled();
  });

  it('counts a later session even when this listener already played the tune', async () => {
    const existing = historyDoc({
      listenDurationSeconds: 15,
      lastPositionSeconds: 15,
      lastPlayedAt: new Date(Date.now() - 20_000),
    });
    ListeningHistory.findOne.mockImplementation((query) => {
      if (query && query.countedAsPlay === true) {
        return Promise.resolve({ _id: new mongoose.Types.ObjectId() });
      }
      return Promise.resolve(existing);
    });
    const saved = historyDoc({ listenDurationSeconds: 35 });
    ListeningHistory.findOneAndUpdate
      .mockResolvedValueOnce(saved)
      .mockResolvedValueOnce({ ...saved, countedAsPlay: true });

    const result = await trackListeningSession({
      userId,
      mediaId: mediaId.toString(),
      sessionId: 'session-2',
      currentTime: 35,
      duration: 200,
    });

    expect(result.playCounted).toBe(true);
    expect(Media.updateOne).toHaveBeenCalledWith(
      { _id: mediaId },
      { $inc: { playCount: 1 } }
    );
  });

  it('does not increment again on a later heartbeat of the same session', async () => {
    const saved = historyDoc({
      countedAsPlay: true,
      listenDurationSeconds: 45,
    });
    ListeningHistory.findOne.mockResolvedValue(saved);
    ListeningHistory.findOneAndUpdate.mockResolvedValue(saved);

    const result = await trackListeningSession({
      userId,
      mediaId: mediaId.toString(),
      sessionId: 'session-1',
      currentTime: 90,
      duration: 200,
    });

    expect(result.playCounted).toBe(false);
    expect(Media.updateOne).not.toHaveBeenCalled();
    expect(ListeningHistory.findOneAndUpdate).toHaveBeenCalledTimes(1);
  });

  it('does not double-count when a concurrent request already claimed the play', async () => {
    const existing = historyDoc({
      listenDurationSeconds: 20,
      lastPositionSeconds: 20,
      lastPlayedAt: new Date(Date.now() - 25_000),
    });
    ListeningHistory.findOne.mockImplementation((query) => {
      if (query && query.countedAsPlay === true) return Promise.resolve(null);
      return Promise.resolve(existing);
    });
    const saved = historyDoc({ listenDurationSeconds: 45 });
    ListeningHistory.findOneAndUpdate
      .mockResolvedValueOnce(saved)
      .mockResolvedValueOnce(null);

    const result = await trackListeningSession({
      userId,
      mediaId: mediaId.toString(),
      sessionId: 'session-1',
      currentTime: 45,
      duration: 200,
    });

    expect(result.playCounted).toBe(false);
    expect(Media.updateOne).not.toHaveBeenCalled();
  });

  it('rejects a new session when solvency locks both sides', async () => {
    evaluatePlayAccess.mockResolvedValue({
      decision: {
        allowed: false,
        tipToUnlockUserPence: 40,
        tipToUnlockMediaPence: 12,
      },
    });

    await expect(trackListeningSession({
      userId,
      mediaId: mediaId.toString(),
      sessionId: 'new-session',
      currentTime: 5,
      duration: 200,
    })).rejects.toMatchObject({
      status: 402,
      code: 'SOLVENCY_LOCKED',
    });
    expect(ListeningHistory.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('does not re-check solvency on an in-flight session', async () => {
    ListeningHistory.findOne.mockResolvedValue(historyDoc({
      listenDurationSeconds: 8,
      lastPositionSeconds: 8,
    }));
    ListeningHistory.findOneAndUpdate.mockResolvedValue(historyDoc({
      listenDurationSeconds: 10,
    }));
    evaluatePlayAccess.mockResolvedValue({
      decision: { allowed: false, tipToUnlockUserPence: 9, tipToUnlockMediaPence: 9 },
    });

    const result = await trackListeningSession({
      userId,
      mediaId: mediaId.toString(),
      sessionId: 'session-1',
      currentTime: 10,
      duration: 200,
    });

    expect(result.playCounted).toBe(false);
    expect(evaluatePlayAccess).not.toHaveBeenCalled();
  });
});
