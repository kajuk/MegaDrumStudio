import React, { useEffect } from 'react';
import { SlidersHorizontal, X } from 'lucide-react';
import {
  MidiTransportOptionsPanel,
  MidiTransportOptionsPanelProps,
} from './MidiTransportOptionsPanel';

interface MidiOptionsModalProps extends Omit<MidiTransportOptionsPanelProps, 'compact'> {
  open: boolean;
  onDismiss: () => void;
}

export const MidiOptionsModal: React.FC<MidiOptionsModalProps> = ({
  open,
  onDismiss,
  ...panelProps
}) => {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDismiss();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onDismiss]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[1px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="midi-options-modal-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onDismiss();
      }}
    >
      <div className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-xl border border-[var(--md-border-strong)] bg-[var(--md-panel)] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[var(--md-border)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <SlidersHorizontal className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <div>
              <h2
                id="midi-options-modal-title"
                className="text-sm font-display font-semibold text-slate-900 dark:text-white"
              >
                MIDI2 / Thru Port Routing &amp; SysEx Transport Options
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Changes save automatically and take effect immediately on open WebMIDI connections
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Close MIDI options"
            className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-[var(--md-hover)] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto">
          <MidiTransportOptionsPanel {...panelProps} compact />
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-[var(--md-border)] bg-[var(--md-inset)] flex items-center justify-between gap-3 shrink-0">
          <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            SysEx: {panelProps.transportOptions.sysexDelayMs}ms delay ·{' '}
            {panelProps.transportOptions.sysexTimeoutMs}ms timeout ·{' '}
            {panelProps.transportOptions.sysexRetries}× retries ·{' '}
            {panelProps.transportOptions.verifyAfterSend ? 'Verify On' : 'Verify Off'}
          </span>
          <button
            type="button"
            onClick={onDismiss}
            className="px-3.5 py-1.5 text-xs font-semibold rounded bg-blue-600 hover:bg-blue-700 text-white transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
