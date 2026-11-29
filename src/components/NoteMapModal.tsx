import React, { useEffect, useMemo, useState } from 'react';
import { Check, Music, RotateCcw, Search, Volume2, X } from 'lucide-react';
import { useNoteMap } from '../contexts/NoteMapContext';
import { DRUM_NOTE_MAP_PRESETS, formatMidiPitch } from '../utils/drumNoteMaps';
import { playDrumSound } from '../utils/drumAudio';

interface NoteMapModalProps {
  open: boolean;
  onDismiss: () => void;
  audioEnabled: boolean;
}

export const NoteMapModal: React.FC<NoteMapModalProps> = ({
  open,
  onDismiss,
  audioEnabled,
}) => {
  const {
    noteMapId,
    activePreset,
    customOverrides,
    customOverrideCount,
    setNoteMapId,
    setCustomNoteLabel,
    clearCustomNoteLabel,
    resetCustomOverrides,
  } = useNoteMap();

  const [search, setSearch] = useState<string>('');
  const [showAll128, setShowAll128] = useState<boolean>(false);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDismiss();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onDismiss]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list: {
      note: number;
      pitch: string;
      presetLabel: string;
      customLabel: string;
    }[] = [];

    for (let n = 1; n <= 127; n++) {
      const presetLabel = activePreset.notes[n] || '';
      const customLabel = customOverrides[n] || '';
      if (!showAll128 && !presetLabel && !customLabel) continue;
      const pitch = formatMidiPitch(n);
      if (q) {
        const hay = `${n} ${pitch} ${presetLabel} ${customLabel}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      list.push({ note: n, pitch, presetLabel, customLabel });
    }
    return list;
  }, [activePreset.notes, customOverrides, search, showAll128]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[1px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="note-map-modal-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onDismiss();
      }}
    >
      <div className="w-full max-w-4xl max-h-[88vh] flex flex-col rounded-xl border border-[var(--md-border-strong)] bg-[var(--md-panel)] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[var(--md-border)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Music className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <div className="min-w-0">
              <h2
                id="note-map-modal-title"
                className="text-sm font-display font-semibold text-slate-900 dark:text-white truncate"
              >
                VST Drum Note Name Map
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Choose your drum software mapping or customize individual MIDI note labels across Pads, Pedal, and MIDI Log
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Close note map manager"
            className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-[var(--md-hover)] transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Preset Selector Grid */}
        <div className="px-5 py-4 border-b border-[var(--md-border)] bg-[var(--md-inset)] space-y-2.5 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium text-slate-700 dark:text-slate-300">
              Active Drum Map Preset
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {activePreset.vendor} · {Object.keys(activePreset.notes).length - 1} mapped articulations
              {customOverrideCount > 0 ? ` · ${customOverrideCount} custom overrides` : ''}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
            {DRUM_NOTE_MAP_PRESETS.map((preset) => {
              const selected = preset.id === noteMapId;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setNoteMapId(preset.id)}
                  aria-pressed={selected}
                  title={preset.description}
                  className={`px-2.5 py-2 rounded-md border text-left transition-colors ${
                    selected
                      ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40 text-blue-800 dark:text-blue-200'
                      : 'border-[var(--md-border)] bg-[var(--md-panel)] text-slate-700 dark:text-slate-200 hover:border-blue-400'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-semibold truncate">{preset.shortName}</span>
                    {selected && <Check className="w-3 h-3 text-blue-600 dark:text-blue-400 shrink-0" />}
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {preset.vendor}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Search & Filter Toolbar */}
        <div className="px-5 py-2.5 border-b border-[var(--md-border)] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search note #, pitch (D2), snare, hi-hat..."
              className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-[var(--md-control)] border border-[var(--md-border-strong)] rounded text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div className="flex items-center gap-3 text-xs">
            <label className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showAll128}
                onChange={(e) => setShowAll128(e.target.checked)}
                className="w-3.5 h-3.5 rounded border-slate-300 dark:border-slate-600 accent-blue-600"
              />
              <span>Show all 127 notes</span>
            </label>

            {customOverrideCount > 0 && (
              <button
                type="button"
                onClick={resetCustomOverrides}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:text-red-600 dark:hover:text-red-400 transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                Reset {customOverrideCount} Overrides
              </button>
            )}
          </div>
        </div>

        {/* Editable Note Table */}
        <div className="flex-1 overflow-y-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 z-10 bg-[var(--md-inset)] border-b border-[var(--md-border)] text-[11px] text-slate-500 dark:text-slate-400">
              <tr>
                <th className="py-2 pl-5 pr-2 font-medium w-16">Note</th>
                <th className="py-2 px-2 font-medium w-16">Pitch</th>
                <th className="py-2 px-2 font-medium w-52">{activePreset.shortName} Default</th>
                <th className="py-2 px-2 font-medium">Custom Label Override</th>
                <th className="py-2 pl-2 pr-5 font-medium text-right w-20">Audition</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--md-border)]">
              {rows.map((row) => (
                <tr key={row.note} className="hover:bg-[var(--md-hover)]/45 transition-colors">
                  <td className="py-1.5 pl-5 pr-2 font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                    {row.note}
                  </td>
                  <td className="py-1.5 px-2 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {row.pitch}
                  </td>
                  <td className="py-1.5 px-2 text-slate-600 dark:text-slate-300 truncate max-w-[210px]">
                    {row.presetLabel || <span className="text-slate-400">—</span>}
                  </td>
                  <td className="py-1.5 px-2">
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        maxLength={48}
                        value={row.customLabel}
                        placeholder={row.presetLabel || `Custom name for #${row.note}`}
                        onChange={(e) => setCustomNoteLabel(row.note, e.target.value)}
                        className={`w-full px-2 py-1 text-xs rounded border bg-[var(--md-control)] focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                          row.customLabel
                            ? 'border-blue-500/70 text-slate-900 dark:text-white font-medium'
                            : 'border-[var(--md-border)] text-slate-700 dark:text-slate-200 placeholder:text-slate-400'
                        }`}
                      />
                      {row.customLabel && (
                        <button
                          type="button"
                          onClick={() => clearCustomNoteLabel(row.note)}
                          title="Revert to preset label"
                          className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 shrink-0"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </td>
                  <td className="py-1.5 pl-2 pr-5 text-right">
                    <button
                      type="button"
                      onClick={() => {
                        if (audioEnabled) playDrumSound(row.note, 108);
                      }}
                      title={`Audition MIDI Note #${row.note}`}
                      className="inline-flex items-center justify-center p-1.5 rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                    No matching MIDI notes found. Try clearing your search or enabling &ldquo;Show all 127 notes&rdquo;.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-[var(--md-border)] bg-[var(--md-inset)] flex items-center justify-between gap-3 shrink-0">
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Note names are saved locally and applied immediately across Pad Notes, Hi-Hat Matrix, and MIDI Logs.
          </span>
          <button
            type="button"
            onClick={onDismiss}
            className="px-3.5 py-1.5 text-xs font-semibold rounded bg-blue-600 hover:bg-blue-700 text-white transition-colors shrink-0"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
