import { Sparkles } from 'lucide-react';
import {
  LISTEN_STATE_HINT,
  LISTEN_STATE_OPTIONS,
  listenStateLabel,
  listenStateTriggerLabel,
  type ListenState,
} from '../utils/listenState';

type TriggerProps = {
  state: ListenState;
  open: boolean;
  onToggle: () => void;
};

export function ListenStateTrigger({ state, open, onToggle }: TriggerProps) {
  const selection = listenStateLabel(state);
  const label = listenStateTriggerLabel(state);
  const active = open || state !== 'all';

  return (
    <button
      type="button"
      onClick={onToggle}
      title={`Show: ${selection}`}
      aria-label={`Show ${selection}`}
      aria-expanded={open}
      className={`px-3 sm:px-4 py-2 rounded-lg hover:bg-gray-700 text-gray-200 font-medium transition-colors text-xs sm:text-sm flex items-center gap-1.5 sm:gap-2 ${
        active ? 'bg-gray-700 ring-1 ring-purple-500/50' : 'bg-gray-800'
      }`}
    >
      <Sparkles className="h-4 w-4 text-purple-400 flex-shrink-0" />
      {label}
    </button>
  );
}

type PanelProps = {
  state: ListenState;
  onChange: (next: ListenState) => void;
  onHide: () => void;
  hint?: string;
};

export function ListenStatePanel({
  state,
  onChange,
  onHide,
  hint = LISTEN_STATE_HINT,
}: PanelProps) {
  return (
    <div className="card p-3 md:p-6 mt-3 max-w-2xl mx-auto">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-lg font-semibold text-white flex items-center">
          <Sparkles className="h-4 w-4 mr-2 text-purple-400" />
          Show
        </h3>
        <button
          type="button"
          onClick={onHide}
          className="text-sm text-gray-400 hover:text-white"
        >
          Hide
        </button>
      </div>
      <div className="flex flex-row flex-wrap gap-1 sm:gap-2 justify-center items-center">
        {LISTEN_STATE_OPTIONS.map((option) => (
          <button
            key={option.key}
            type="button"
            onClick={() => onChange(option.key)}
            className={`px-3 py-1.5 sm:py-2 rounded-md font-medium transition-colors text-xs sm:text-sm ${
              state === option.key
                ? 'bg-purple-700 text-white'
                : 'bg-gray-800 text-gray-300 hover:bg-gray-600'
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
      {hint ? (
        <p className="mt-3 text-center text-[11px] sm:text-xs text-gray-400">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
