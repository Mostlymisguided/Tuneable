import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, Sparkles, X } from 'lucide-react';
import { mediaAPI } from '../lib/api';
import { formatTuneBytes } from '../utils/formatTuneBytes';
import {
  TIP_PROJECTION_PERIODS,
  formatRank,
  normalizeProjectionPeriod,
  projectionPeriodLabel,
  requiredTipPence,
  type TipProjection,
  type TipProjectionPeriod,
  type TipProjectionRow,
} from '../utils/tipProjection';

const PRESET_RANKS = [1, 3, 10];

function pounds(pence: number) {
  return `£${(pence / 100).toFixed(2)}`;
}

interface TipProjectionDialogProps {
  open: boolean;
  onClose: () => void;
  mediaId: string;
  tipPounds: number;
  minTipPounds: number;
  tags: string[];
  placeId?: string | null;
  placeLabel?: string | null;
  initialPeriod?: string | null;
  onSetAmount: (pounds: number) => void;
}

const TipProjectionDialog: React.FC<TipProjectionDialogProps> = ({
  open,
  onClose,
  mediaId,
  tipPounds,
  minTipPounds,
  tags,
  placeId,
  placeLabel,
  initialPeriod,
  onSetAmount,
}) => {
  const [period, setPeriod] = useState<TipProjectionPeriod>(normalizeProjectionPeriod(initialPeriod));
  const [aimRowId, setAimRowId] = useState('global');
  const [aimRank, setAimRank] = useState(1);
  const [rankDraft, setRankDraft] = useState('1');
  const [projection, setProjection] = useState<TipProjection | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setPeriod(normalizeProjectionPeriod(initialPeriod));
    setAimRowId('global');
    setAimRank(1);
    setRankDraft('1');
    setProjection(null);
    setError('');
  }, [open, initialPeriod, mediaId]);

  const tagsKey = tags.join('\u0000');
  const tipPence = Math.max(0, Math.round((Number(tipPounds) || 0) * 100));
  const aimRankParam = PRESET_RANKS.includes(aimRank) ? undefined : aimRank;

  useEffect(() => {
    if (!open || !mediaId) return undefined;
    let cancelled = false;
    setLoading(true);
    setError('');
    const timer = window.setTimeout(async () => {
      try {
        const data = await mediaAPI.previewTipPlacement(mediaId, {
          tipPence,
          timePeriod: period,
          tags,
          placeId: placeId || null,
          placeLabel: placeLabel || null,
          aimRank: aimRankParam,
        });
        if (!cancelled) setProjection(data);
      } catch (err: any) {
        if (!cancelled) {
          setProjection(null);
          setError(err?.response?.data?.error || 'Could not price this tip');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // tagsKey stands in for the tags array.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mediaId, tipPence, period, tagsKey, placeId, placeLabel, aimRankParam]);

  const rows = projection?.rows || [];
  const aimChoices = rows.filter((row) => row.counts);
  const aimRow = aimChoices.find((row) => row.id === aimRowId) || aimChoices[0] || null;

  useEffect(() => {
    if (!aimRow) return;
    if (aimRow.id !== aimRowId) setAimRowId(aimRow.id);
  }, [aimRow, aimRowId]);

  const cutoffPending = Boolean(
    aimRow && loading && !aimRow.cutoffs.some((item) => item.rank === aimRank)
  );
  const aim = useMemo(() => {
    if (!aimRow || !projection || cutoffPending) return null;
    const cutoff = aimRow.cutoffs.find((item) => item.rank === aimRank) || null;
    const priced = requiredTipPence({
      currentRank: aimRow.currentRank,
      currentPence: aimRow.currentPence,
      targetRank: aimRank,
      occupantPence: cutoff?.pence ?? null,
      minPence: Math.max(projection.minTipPence || 1, Math.round(minTipPounds * 100)),
    });
    return { ...priced, passTitle: cutoff?.title || null };
  }, [aimRow, aimRank, projection, minTipPounds, cutoffPending]);

  if (!open) return null;

  const periodLabel = projectionPeriodLabel(period);

  return createPortal(
    <div
      className="fixed inset-0 bg-black/70 flex items-center justify-center p-4"
      style={{ zIndex: 10050 }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="tip-projection-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="bg-gray-800 border border-gray-700 rounded-lg w-full max-w-md max-h-[90vh] overflow-y-auto p-5">
        <div className="flex items-start justify-between gap-3 mb-3">
          <div>
            <h2 id="tip-projection-title" className="text-lg font-semibold text-white flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-purple-300" aria-hidden />
              Where this tip lands
            </h2>
            <p className="text-sm text-gray-400 mt-1">
              By tips, for {pounds(tipPence)}. TuneBytes chart position is not quoted.
            </p>
          </div>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-200" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex flex-wrap gap-2 mb-4">
          {TIP_PROJECTION_PERIODS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setPeriod(item.id)}
              className={`px-3 py-1 rounded-full text-xs border ${
                period === item.id
                  ? 'bg-purple-700 border-purple-500 text-white'
                  : 'bg-gray-900 border-gray-600 text-gray-200 hover:border-gray-400'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {loading && (
          <div className="flex items-center gap-2 text-sm text-gray-300 mb-3">
            <Loader2 className="h-4 w-4 animate-spin" />
            Checking the charts…
          </div>
        )}
        {error && !loading && <p className="text-sm text-red-300 mb-3">{error}</p>}

        {projection && (
          <>
            <p className="text-xs text-purple-200/90 mb-3">
              <Sparkles className="inline h-3 w-3 mr-1 text-purple-300" aria-hidden />
              This tip adds {formatTuneBytes(projection.tuneBytesNow)} TuneBytes now. Later tips from other people add growth.
            </p>
            <ul className="space-y-2 mb-4">
              {rows.map((row) => (
                <ProjectionRow key={row.id} row={row} periodLabel={periodLabel} />
              ))}
            </ul>

            {aimChoices.length > 0 && aim && (
              <div className="rounded-md bg-gray-900 border border-gray-700 p-3">
                <p className="text-sm font-medium text-white mb-2">Aim for a rank</p>
                <label className="block text-xs text-gray-400 mb-1" htmlFor="tip-projection-chart">
                  Chart
                </label>
                <select
                  id="tip-projection-chart"
                  value={aimRow?.id || ''}
                  onChange={(event) => setAimRowId(event.target.value)}
                  className="w-full bg-gray-800 border border-gray-600 rounded-md py-2 px-2 text-sm text-white mb-3"
                >
                  {aimChoices.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.label}
                    </option>
                  ))}
                </select>
                <div className="flex flex-wrap items-center gap-2 mb-3">
                  {PRESET_RANKS.map((rank) => (
                    <button
                      key={rank}
                      type="button"
                      onClick={() => {
                        setAimRank(rank);
                        setRankDraft(String(rank));
                      }}
                      className={`px-3 py-1 rounded-full text-xs border ${
                        aimRank === rank
                          ? 'bg-purple-700 border-purple-500 text-white'
                          : 'bg-gray-800 border-gray-600 text-gray-200'
                      }`}
                    >
                      #{rank}
                    </button>
                  ))}
                  <label className="sr-only" htmlFor="tip-projection-rank">
                    Rank
                  </label>
                  <input
                    id="tip-projection-rank"
                    type="number"
                    min={1}
                    max={100}
                    value={rankDraft}
                    onChange={(event) => {
                      setRankDraft(event.target.value);
                      const next = Math.round(Number(event.target.value));
                      if (Number.isFinite(next) && next >= 1 && next <= 100) setAimRank(next);
                    }}
                    className="w-16 bg-gray-800 border border-gray-600 rounded-md py-1 px-2 text-sm text-white"
                  />
                </div>
                {aim.alreadyThere ? (
                  <p className="text-sm text-gray-300">
                    Already {formatRank(aimRow?.currentRank ?? aimRank)} on {aimRow?.label} {periodLabel.toLowerCase()}.
                  </p>
                ) : (
                  <p className="text-sm text-gray-200">
                    {pounds(aim.requiredPence)} to reach #{aimRank} on {aimRow?.label} {periodLabel.toLowerCase()}
                    {aim.passTitle ? `, passing ${aim.passTitle}` : ''}.
                  </p>
                )}
                <div className="mt-3 flex justify-end">
                  <button
                    type="button"
                    disabled={aim.alreadyThere || aim.requiredPence < 1}
                    onClick={() => {
                      onSetAmount(aim.requiredPence / 100);
                      onClose();
                    }}
                    className="px-3 py-2 rounded-lg bg-purple-600 hover:bg-purple-500 disabled:bg-gray-700 disabled:text-gray-400 text-white text-sm font-medium"
                  >
                    {aim.alreadyThere ? 'Already there' : `Set tip to ${pounds(aim.requiredPence)}`}
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>,
    document.body
  );
};

function ProjectionRow({ row, periodLabel }: { row: TipProjectionRow; periodLabel: string }) {
  return (
    <li className="flex items-start justify-between gap-3 text-sm">
      <span className="text-gray-200">
        {row.label}
        <span className="text-gray-500"> · {periodLabel}</span>
        {!row.counts && row.reason ? (
          <span className="block text-xs text-gray-400 mt-0.5">{row.reason}</span>
        ) : null}
      </span>
      {row.counts ? (
        <span className="shrink-0 tabular-nums text-white">
          {formatRank(row.currentRank)}
          <span className="text-gray-500"> → </span>
          {formatRank(row.projectedRank)}
        </span>
      ) : null}
    </li>
  );
}

export default TipProjectionDialog;
