import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUpFromLine,
  ArrowUpRight,
  CheckCircle2,
  FolderOpen,
  GitCompareArrows,
  RotateCcw,
  X,
} from 'lucide-react';
import { FACTORY_PRESETS } from '../data/presets';
import { MegaDrumConfig, ModuleSyncSnapshot } from '../types/megadrum';
import {
  applyRevertDiffItems,
  buildConfigDiffAgainstConfig,
  buildConfigDiffAgainstSnapshot,
  DiffFieldItem,
  DiffSectionGroup,
} from '../utils/configDiff';
import { parseMds } from '../utils/sysex';

interface ConfigDiffModalProps {
  open: boolean;
  config: MegaDrumConfig;
  syncSnapshot: ModuleSyncSnapshot;
  midiConnected: boolean;
  detectedMcuTypeId: number | null;
  onDismiss: () => void;
  onApplyConfigChange: (nextConfig: MegaDrumConfig, liveBlocks: string[], summary: string) => void;
  onSendModifiedBlocks: (liveBlocks: string[]) => void;
  onJumpToSection: (section: DiffSectionGroup) => void;
}

type DiffTabMode = 'module' | 'baseline';

export const ConfigDiffModal: React.FC<ConfigDiffModalProps> = ({
  open,
  config,
  syncSnapshot,
  midiConnected,
  detectedMcuTypeId,
  onDismiss,
  onApplyConfigChange,
  onSendModifiedBlocks,
  onJumpToSection,
}) => {
  const [tab, setTab] = useState<DiffTabMode>('module');
  const [presetId, setPresetId] = useState<string>(FACTORY_PRESETS[0].id);
  const [uploadedBaseline, setUploadedBaseline] = useState<{
    name: string;
    config: MegaDrumConfig;
  } | null>(null);
  const [search, setSearch] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const hasModuleSnapshot = Boolean(
    syncSnapshot.global ||
      syncSnapshot.misc ||
      syncSnapshot.pedal ||
      syncSnapshot.pads.some(Boolean) ||
      syncSnapshot.curves.some(Boolean)
  );

  const moduleGroups = useMemo(
    () =>
      buildConfigDiffAgainstSnapshot(
        config,
        syncSnapshot,
        midiConnected,
        detectedMcuTypeId
      ),
    [config, syncSnapshot, midiConnected, detectedMcuTypeId]
  );

  const activeBaselineConfig = useMemo(() => {
    if (uploadedBaseline) return uploadedBaseline.config;
    return FACTORY_PRESETS.find((p) => p.id === presetId)?.config || FACTORY_PRESETS[0].config;
  }, [presetId, uploadedBaseline]);

  const activeBaselineLabel = uploadedBaseline
    ? uploadedBaseline.name
    : FACTORY_PRESETS.find((p) => p.id === presetId)?.name || 'Factory Preset';

  const baselineGroups = useMemo(
    () =>
      buildConfigDiffAgainstConfig(
        config,
        activeBaselineConfig,
        midiConnected,
        detectedMcuTypeId
      ),
    [config, activeBaselineConfig, midiConnected, detectedMcuTypeId]
  );

  const activeGroups = tab === 'module' ? moduleGroups : baselineGroups;

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return activeGroups;
    return activeGroups
      .map((g) => ({
        ...g,
        items: g.items.filter(
          (it) =>
            g.sectionTitle.toLowerCase().includes(q) ||
            it.fieldLabel.toLowerCase().includes(q) ||
            it.currentDisplay.toLowerCase().includes(q) ||
            it.baselineDisplay.toLowerCase().includes(q)
        ),
      }))
      .filter((g) => g.items.length > 0);
  }, [activeGroups, search]);

  const totalDiffFields = useMemo(
    () => activeGroups.reduce((sum, g) => sum + g.items.length, 0),
    [activeGroups]
  );

  const allModifiedLiveBlocks = useMemo(() => {
    const set = new Set<string>();
    for (const g of moduleGroups) {
      for (const b of g.liveBlocks) set.add(b);
    }
    return Array.from(set);
  }, [moduleGroups]);

  if (!open) return null;

  const handleRevertItems = (items: DiffFieldItem[], label: string) => {
    const { nextConfig, liveBlocks } = applyRevertDiffItems(config, items);
    onApplyConfigChange(nextConfig, liveBlocks, label);
  };

  const handleUploadBaseline = async (file: File) => {
    const text = await file.text();
    let parsed: MegaDrumConfig;
    if (file.name.toLowerCase().endsWith('.json')) {
      try {
        const obj = JSON.parse(text);
        if (obj && Array.isArray(obj.pads)) {
          parsed = obj as MegaDrumConfig;
        } else {
          parsed = parseMds(text, config);
        }
      } catch {
        parsed = parseMds(text, config);
      }
    } else {
      parsed = parseMds(text, config);
    }
    setUploadedBaseline({ name: file.name, config: parsed });
    setTab('baseline');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[1px] p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Configuration Diff Inspector"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onDismiss();
      }}
    >
      <div className="w-full max-w-4xl max-h-[86vh] flex flex-col rounded-lg border border-[var(--md-border-strong)] bg-[var(--md-panel)] shadow-xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[var(--md-border)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <GitCompareArrows className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-white truncate">
                Configuration Diff Inspector
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Review unsent edits vs. your MegaDrum module, send only changed blocks, or compare against any preset / .mds file
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Close Diff Inspector"
            className="p-1.5 rounded text-slate-400 hover:text-slate-800 dark:hover:text-white hover:bg-[var(--md-hover)] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Bar & Controls */}
        <div className="px-5 py-2.5 border-b border-[var(--md-border)] bg-[var(--md-toolbar)] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="inline-flex items-center p-0.5 rounded-md border border-[var(--md-border-strong)] bg-[var(--md-panel)]">
            <button
              type="button"
              onClick={() => setTab('module')}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors tabular-nums ${
                tab === 'module'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Unsent vs. MegaDrum ({moduleGroups.reduce((s, g) => s + g.items.length, 0)})
            </button>
            <button
              type="button"
              onClick={() => setTab('baseline')}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors ${
                tab === 'baseline'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Compare vs. Preset / File
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {tab === 'baseline' && (
              <>
                <select
                  aria-label="Baseline Factory Preset"
                  value={uploadedBaseline ? '__file__' : presetId}
                  onChange={(e) => {
                    if (e.target.value !== '__file__') {
                      setUploadedBaseline(null);
                      setPresetId(e.target.value);
                    }
                  }}
                  className="px-2 py-1 text-xs rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-900 dark:text-slate-100 max-w-[200px]"
                >
                  {uploadedBaseline && (
                    <option value="__file__">File: {uploadedBaseline.name}</option>
                  )}
                  {FACTORY_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".mds,.json,.txt"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      void handleUploadBaseline(file);
                      e.target.value = '';
                    }
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)]"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  Compare .mds…
                </button>
              </>
            )}

            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter parameter…"
              className="w-40 px-2.5 py-1 text-xs rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-900 dark:text-slate-100"
            />
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {tab === 'module' && !hasModuleSnapshot ? (
            <div className="py-12 text-center space-y-2">
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                No MegaDrum hardware snapshot captured yet
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Connect your MegaDrum and click <strong>Get All</strong> (or Get Pair / Get Pedal) to track exact parameter diffs against hardware. You can also switch to <strong>Compare vs. Preset / File</strong> to diff offline.
              </p>
            </div>
          ) : filteredGroups.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <CheckCircle2 className="w-7 h-7 text-emerald-500 mx-auto" />
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                {search
                  ? `No differences match "${search}".`
                  : tab === 'module'
                  ? 'All synced sections match your MegaDrum module.'
                  : `Current kit matches ${activeBaselineLabel}.`}
              </p>
            </div>
          ) : (
            filteredGroups.map((group) => (
              <div
                key={group.sectionId}
                className="rounded-lg border border-[var(--md-border)] overflow-hidden"
              >
                <div className="px-4 py-2 bg-[var(--md-control-alt)] border-b border-[var(--md-border)] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-white">
                      {group.sectionTitle}
                    </span>
                    <span className="text-[11px] font-mono tabular-nums text-amber-700 dark:text-amber-400">
                      {group.items.length} diff{group.items.length === 1 ? '' : 's'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onJumpToSection(group);
                        onDismiss();
                      }}
                      className="inline-flex items-center gap-0.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      Open
                      <ArrowUpRight className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleRevertItems(
                          group.items,
                          `Reverted ${group.items.length} field${
                            group.items.length === 1 ? '' : 's'
                          } in ${group.sectionTitle}`
                        )
                      }
                      className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)]"
                    >
                      <RotateCcw className="w-3 h-3" />
                      {tab === 'module' ? 'Revert Section' : 'Apply Section'}
                    </button>
                  </div>
                </div>

                <div className="divide-y divide-[var(--md-border)]">
                  {group.items.map((item) => (
                    <div
                      key={item.id}
                      className="px-4 py-2 flex items-center justify-between gap-3 text-xs hover:bg-[var(--md-hover)]/40"
                    >
                      <span className="text-slate-700 dark:text-slate-300 font-medium min-w-0 truncate">
                        {item.fieldLabel}
                      </span>
                      <div className="flex items-center gap-3 shrink-0">
                        <div className="flex items-center gap-1.5 font-mono tabular-nums text-[11px]">
                          <span
                            className="text-slate-500 dark:text-slate-400"
                            title={tab === 'module' ? 'MegaDrum module value' : activeBaselineLabel}
                          >
                            {item.baselineDisplay}
                          </span>
                          <ArrowRight className="w-3 h-3 text-slate-400" />
                          <span className="font-semibold text-amber-700 dark:text-amber-300">
                            {item.currentDisplay}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            handleRevertItems(
                              [item],
                              `Reverted ${item.fieldLabel} to ${item.baselineDisplay}`
                            )
                          }
                          title={
                            tab === 'module'
                              ? `Revert to MegaDrum value (${item.baselineDisplay})`
                              : `Set to baseline value (${item.baselineDisplay})`
                          }
                          className="p-1 rounded text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-[var(--md-hover)] transition-colors"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-[var(--md-border)] bg-[var(--md-toolbar)] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {totalDiffFields} differing parameter{totalDiffFields === 1 ? '' : 's'} across{' '}
            {activeGroups.length} section{activeGroups.length === 1 ? '' : 's'}
          </span>

          <div className="flex items-center gap-2">
            {tab === 'module' && moduleGroups.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const allItems = moduleGroups.flatMap((g) => g.items);
                    handleRevertItems(
                      allItems,
                      `Reverted all ${allItems.length} unsent edits to MegaDrum module state`
                    );
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)]"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Revert All
                </button>
                <button
                  type="button"
                  disabled={!midiConnected || allModifiedLiveBlocks.length === 0}
                  onClick={() => {
                    onSendModifiedBlocks(allModifiedLiveBlocks);
                    onDismiss();
                  }}
                  title={
                    midiConnected
                      ? `Send only the ${allModifiedLiveBlocks.length} modified SysEx blocks to MegaDrum`
                      : 'Connect MegaDrum MIDI ports to send modified blocks'
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded bg-amber-600 hover:bg-amber-700 disabled:opacity-45 text-white tabular-nums"
                >
                  <ArrowUpFromLine className="w-3.5 h-3.5" />
                  Send Only Modified ({allModifiedLiveBlocks.length} block
                  {allModifiedLiveBlocks.length === 1 ? '' : 's'})
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onDismiss}
              className="px-3 py-1.5 text-xs font-medium rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)]"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
