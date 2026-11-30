export type SupportSlice = {
  activeTipPence: number;
  qualifiedPlays: number;
  pencePerPlay: number | null;
  artistPencePerPlay: number | null;
};

export type SupportBenchmark = {
  id: string;
  label: string;
  usdPerStream: number;
  pencePerPlay: number;
};

export type SupportPerPlayReport = {
  artistSharePercent: number;
  user: SupportSlice;
  platform: SupportSlice;
  benchmarks: SupportBenchmark[];
  fx: { gbpPerUsd: number; source: string };
};

export type SupportBar = {
  id: string;
  label: string;
  pence: number | null;
};

/** Sub-pound rates stay in pence so 0.30p and £1.20 can sit on one scale. */
export function formatPencePerPlay(pence: number | null | undefined): string {
  if (pence == null || !Number.isFinite(pence)) return '—';
  if (pence <= 0) return '0p';
  if (pence >= 100) return `£${(pence / 100).toFixed(2)}`;
  return `${(Math.round(pence * 100) / 100).toFixed(2)}p`;
}

export function formatSupportMultiple(times: number): string {
  if (!Number.isFinite(times) || times <= 0) return '';
  if (times >= 10) return String(Math.round(times));
  const rounded = Math.round(times * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

export function supportBars(report: SupportPerPlayReport): SupportBar[] {
  return [
    { id: 'you', label: 'You', pence: report.user.artistPencePerPlay },
    { id: 'tuneable', label: 'Tuneable average', pence: report.platform.artistPencePerPlay },
    ...report.benchmarks.map((row) => ({
      id: row.id,
      label: row.label,
      pence: row.pencePerPlay,
    })),
  ];
}

export function barWidthPercent(pence: number | null, max: number): number {
  if (pence == null || pence <= 0 || max <= 0) return 0;
  return Math.max(2, Math.min(100, (pence / max) * 100));
}

/** Compares the creator share of the listener's rate with a typical Spotify stream. */
export function spotifyComparison(report: SupportPerPlayReport): string | null {
  const spotify = report.benchmarks.find((row) => row.id === 'spotify');
  const yours = report.user.artistPencePerPlay;
  if (yours == null || yours <= 0 || !spotify || spotify.pencePerPlay <= 0) return null;
  const times = yours / spotify.pencePerPlay;
  if (times >= 1.05) {
    return `Creators receive about ${formatSupportMultiple(times)}× a typical Spotify stream.`;
  }
  if (times >= 0.95) {
    return 'Creators receive about the same as a typical Spotify stream.';
  }
  return 'A typical Spotify stream pays the artist more than this rate.';
}

export function supportFootnote(report: SupportPerPlayReport): string {
  const gbp = report.fx?.gbpPerUsd;
  const rate =
    typeof gbp === 'number' && Number.isFinite(gbp) && gbp > 0
      ? `£${gbp.toFixed(2)} per US dollar`
      : 'a fixed US dollar rate';
  return `Bars show what creators receive per play. Yours is ${report.artistSharePercent}% of your tips, divided by qualified plays (30 seconds or half the track, once a day). Tuneable average is that same sum across everyone. Apple Music, Spotify, and YouTube are typical published artist payouts per stream, converted at ${rate}. Listening is free.`;
}
