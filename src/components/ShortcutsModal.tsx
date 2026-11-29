import React from 'react';
import { Keyboard, X } from 'lucide-react';

interface ShortcutsModalProps {
  open: boolean;
  onDismiss: () => void;
}

const SHORTCUT_GROUPS: {
  title: string;
  items: { keys: string[]; desc: string }[];
}[] = [
  {
    title: 'Editing & History',
    items: [
      { keys: ['Ctrl / ⌘', 'Z'], desc: 'Undo last configuration edit' },
      { keys: ['Ctrl / ⌘', 'Shift', 'Z'], desc: 'Redo configuration edit (also Ctrl+Y)' },
      { keys: ['Ctrl / ⌘', 'S'], desc: 'Quick export full kit as .mds file' },
      { keys: ['Shift', '↑ / ↓'], desc: 'Coarse ±5 step in numeric parameter inputs' },
      { keys: ['Double-Click'], desc: 'Revert a modified slider label to MegaDrum value' },
    ],
  },
  {
    title: 'Navigation & Audition',
    items: [
      { keys: ['Alt', '↑ / ↓'], desc: 'Select previous / next pad pair in Kit & Pads' },
      { keys: ['[' , ']'], desc: 'Quick step previous / next pad pair (outside inputs)' },
      { keys: ['Space'], desc: 'Audition / Test Hit currently selected pad' },
      { keys: ['Ctrl / ⌘', 'D'], desc: 'Open Configuration Diff Inspector' },
      { keys: ['?'], desc: 'Toggle this shortcuts reference' },
    ],
  },
];

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ open, onDismiss }) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 backdrop-blur-[1px] p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard Shortcuts and Editing Ergonomics"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onDismiss();
      }}
    >
      <div className="w-full max-w-lg rounded-lg border border-[var(--md-border-strong)] bg-[var(--md-panel)] shadow-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[var(--md-border)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Keyboard className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-white">
              Keyboard Shortcuts &amp; Editing Tips
            </h2>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Close shortcuts"
            className="p-1 rounded text-slate-400 hover:text-slate-800 dark:hover:text-white hover:bg-[var(--md-hover)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {SHORTCUT_GROUPS.map((group) => (
            <div key={group.title} className="space-y-2">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {group.title}
              </h3>
              <div className="divide-y divide-[var(--md-border)] border border-[var(--md-border)] rounded-md">
                {group.items.map((item) => (
                  <div
                    key={item.desc}
                    className="px-3 py-2 flex items-center justify-between gap-4 text-xs"
                  >
                    <span className="text-slate-700 dark:text-slate-300">{item.desc}</span>
                    <div className="flex items-center gap-1 shrink-0">
                      {item.keys.map((k) => (
                        <kbd
                          key={k}
                          className="px-1.5 py-0.5 text-[11px] font-mono rounded border border-[var(--md-border-strong)] bg-[var(--md-control-alt)] text-slate-800 dark:text-slate-200"
                        >
                          {k}
                        </kbd>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
