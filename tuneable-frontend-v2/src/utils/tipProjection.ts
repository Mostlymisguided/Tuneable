export const TIP_PROJECTION_PERIODS = [
  { id: 'today', label: 'Today' },
  { id: 'this-week', label: 'This week' },
  { id: 'this-month', label: 'This month' },
  { id: 'this-year', label: 'This year' },
  { id: 'all-time', label: 'All time' },
] as const;

export type TipProjectionPeriod = (typeof TIP_PROJECTION_PERIODS)[number]['id'];

export type TipProjectionCutoff = {
  rank: number;
  pence: number;
  title: string;
};

export type TipProjectionRow = {
  id: string;
  kind: 'global' | 'tag' | 'from' | 'supported-by';
  label: string;
  counts: boolean;
  reason: string | null;
  currentRank: number | null;
  projectedRank: number | null;
  currentPence: number;
  projectedPence: number;
  cutoffs: TipProjectionCutoff[];
};

export type TipProjection = {
  timePeriod: TipProjectionPeriod | string;
  tipPence: number;
  minTipPence: number;
  tuneBytesNow: number;
  tuneBytesNote: string;
  rows: TipProjectionRow[];
};

export function normalizeProjectionPeriod(value?: string | null): TipProjectionPeriod {
  const match = TIP_PROJECTION_PERIODS.find((period) => period.id === value);
  return match?.id ?? 'today';
}

export function projectionPeriodLabel(value?: string | null): string {
  const id = normalizeProjectionPeriod(value);
  return TIP_PROJECTION_PERIODS.find((period) => period.id === id)?.label ?? 'Today';
}

/** Tip size, in pence, that reaches targetRank. 0 when the tune is already there. */
export function requiredTipPence(options: {
  currentRank: number | null;
  currentPence: number;
  targetRank: number;
  occupantPence: number | null;
  minPence: number;
}): { requiredPence: number; alreadyThere: boolean } {
  const minimum = Math.max(1, Math.round(options.minPence) || 1);
  if (typeof options.currentRank === 'number' && options.currentRank <= options.targetRank) {
    return { requiredPence: 0, alreadyThere: true };
  }
  if (options.occupantPence == null) {
    const alreadyListed = options.currentPence > 0;
    return { requiredPence: alreadyListed ? 0 : minimum, alreadyThere: alreadyListed };
  }
  const needed = Math.max(1, options.occupantPence - options.currentPence + 1);
  return { requiredPence: Math.max(minimum, needed), alreadyThere: false };
}

export function formatRank(rank: number | null): string {
  return rank == null ? 'Off chart' : `#${rank}`;
}
