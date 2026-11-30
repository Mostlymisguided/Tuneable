import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { userAPI } from '../lib/api';
import { penceToPounds } from '../utils/currency';
import {
  barWidthPercent,
  formatPencePerPlay,
  spotifyComparison,
  supportBars,
  supportFootnote,
  type SupportPerPlayReport,
} from '../utils/supportPerPlay';

const SupportPerPlayCard: React.FC<{ refreshKey?: number }> = ({ refreshKey = 0 }) => {
  const [report, setReport] = useState<SupportPerPlayReport | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    userAPI
      .getSupportPerPlay()
      .then((data) => {
        if (!cancelled) setReport(data);
      })
      .catch(() => {
        if (!cancelled) setReport((current) => current);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  if (loading) {
    return (
      <div className="mb-6 rounded-lg border border-purple-500/20 bg-gray-800 p-5">
        <p className="text-sm text-gray-400">Loading your support rate…</p>
      </div>
    );
  }

  if (!report) return null;

  const plays = report.user.qualifiedPlays;
  const hasPlays = plays > 0;
  const bars = supportBars(report);
  const max = Math.max(...bars.map((row) => row.pence ?? 0), 0);
  const comparison = spotifyComparison(report);
  const playLabel = plays === 1 ? 'play' : 'plays';

  return (
    <div className="mb-6 rounded-lg border border-purple-500/30 bg-gray-800 p-5">
      <p className="text-sm font-medium text-purple-300">Your support per play</p>
      <p className="mt-1 text-3xl font-semibold text-white tabular-nums">
        {hasPlays ? formatPencePerPlay(report.user.pencePerPlay) : '—'}
      </p>
      <p className="mt-1 text-sm text-gray-400">
        {hasPlays
          ? `Creators receive ${formatPencePerPlay(report.user.artistPencePerPlay)} (${report.artistSharePercent}%). Based on ${plays.toLocaleString()} ${playLabel}.`
          : 'Listen for 30 seconds to count a play. Listening is free. This rate is support, not a charge.'}
        {!hasPlays && report.user.activeTipPence > 0
          ? ` You've tipped ${penceToPounds(report.user.activeTipPence)} so far.`
          : ''}
      </p>
      {comparison && <p className="mt-3 text-sm text-gray-200">{comparison}</p>}
      {report.user.activeTipPence <= 0 && (
        <Link
          to="/party/global?period=all-time"
          className="mt-3 inline-flex text-sm font-semibold text-purple-300 hover:text-purple-200"
        >
          Find something to tip
        </Link>
      )}
      <div className="mt-4 space-y-2.5">
        {bars.map((row) => {
          const width = barWidthPercent(row.pence, max);
          const yours = row.id === 'you';
          return (
            <div key={row.id}>
              <div className="mb-1 flex items-center justify-between text-xs text-gray-300">
                <span className={yours ? 'font-semibold text-white' : undefined}>{row.label}</span>
                <span className="tabular-nums">{formatPencePerPlay(row.pence)}</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-gray-900">
                <div
                  className={`h-2 rounded-full ${yours ? 'bg-purple-400' : 'bg-purple-700/80'}`}
                  style={{ width: `${width}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
      <p className="mt-4 text-xs leading-relaxed text-gray-500">{supportFootnote(report)}</p>
    </div>
  );
};

export default SupportPerPlayCard;
