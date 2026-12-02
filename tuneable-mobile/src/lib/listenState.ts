export type ListenState = 'all' | 'fresh' | 'tipped' | 'dismissed';

export const LISTEN_STATE_OPTIONS: ReadonlyArray<{ key: ListenState; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'fresh', label: 'Fresh' },
  { key: 'tipped', label: 'Tipped' },
  { key: 'dismissed', label: 'Dismissed' },
];

export const LISTEN_STATE_HINT =
  'Fresh has not been played or tipped. Tipped is yours. Dismissed has been played, without a tip.';

export function listenStateLabel(state: ListenState): string {
  return LISTEN_STATE_OPTIONS.find((option) => option.key === state)?.label ?? 'All';
}

/** Collapsed chart button. "All" already labels BPM and playable, so the unfiltered state says Show. */
export function listenStateTriggerLabel(state: ListenState): string {
  if (state === 'all') return 'Show';
  return listenStateLabel(state);
}

type ListenFlags = {
  viewerTipped?: boolean;
  viewerHeard?: boolean;
  tipped?: boolean;
};

/** A tip wins. Dismissed is a qualified play with no tip. Everything else is fresh. */
export function matchesListenState(
  item: ListenFlags | null | undefined,
  state: ListenState
): boolean {
  if (state === 'all') return true;
  const tipped = item?.viewerTipped === true || item?.tipped === true;
  if (state === 'tipped') return tipped;
  if (tipped) return false;
  const heard = item?.viewerHeard === true;
  if (state === 'dismissed') return heard;
  return !heard;
}
