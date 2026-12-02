import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Copy,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  FolderOpen,
  Layers,
  LayoutGrid,
  List,
  RotateCcw,
  Search,
  Tag,
  Zap,
} from 'lucide-react';
import {
  ActiveHit,
  CurveConfig,
  FieldSyncInfo,
  getMaxCustomPadNames,
  getPadDisplayName,
  getPairZoneMode,
  InputCategory,
  MD_CURVES_LIST,
  MD_CUSTOM_PADS_NAMES_LIST,
  MD_PADS_NAMES_LIST,
  MegaDrumConfig,
  MidiEventLog,
  ModuleSyncSnapshot,
  PAD_DYN_TIME_VALUES,
  PAD_FUNCTION_LABELS,
  PAD_LEVEL_SHIFT_VALUES,
  PadConfig,
  PositionalConfig,
  ThirdZoneConfig,
  ZoneMode,
} from '../types/megadrum';
import { useNoteMap } from '../contexts/NoteMapContext';
import {
  getFieldSync,
  getPadSyncSummary,
  getPairSyncSummary,
  getThirdZoneSyncSummary,
} from '../utils/syncStatus';
import { AllInputsView } from './AllInputsView';
import { DockedMidiMonitor } from './DockedMidiMonitor';
import { KitVisualizer } from './KitVisualizer';
import { MidiNoteSelect } from './MidiNoteSelect';
import {
  ParamLabelRow,
  SectionSyncBanner,
  syncInputClass,
  syncLabelClass,
} from './SyncIndicator';
import { TriggerDynamicsVisualizer } from './TriggerDynamicsVisualizer';

export interface LastTriggeredInputInfo {
  padId: number;
  source: 'cc' | 'sysex' | 'note';
  timestamp: number;
}

interface KitPadsViewProps {
  fullConfig: MegaDrumConfig;
  pads: PadConfig[];
  thirdZones: ThirdZoneConfig[];
  positionals: PositionalConfig[];
  curves: CurveConfig[];
  syncSnapshot: ModuleSyncSnapshot;
  maxInputs: number;
  mcuTypeId: number;
  customNames: string[];
  customPadNamesEnabled: boolean;
  selectedPairIndex: number; // 0 = Kick (In 1), 1..27 = Stereo Pair (In 2+3 .. In 54+55)
  activeHit: ActiveHit | null;
  audioEnabled: boolean;
  autoSelectOnHit: boolean;
  sendTriggeredIn: boolean;
  midiConnected: boolean;
  midiLogs: MidiEventLog[];
  livePedalPosition: number;
  showDockedMonitor: boolean;
  lastTriggeredInput: LastTriggeredInputInfo | null;
  onSelectPair: (pairIdx: number) => void;
  onUpdatePad: (padId: number, patch: Partial<PadConfig>) => void;
  onUpdate3rdZone: (pairIndex: number, patch: Partial<ThirdZoneConfig>) => void;
  onUpdatePositional: (padId: number, patch: Partial<PositionalConfig>) => void;
  onApplyZoneTemplate: (pairIndex: number, template: ZoneMode) => void;
  onResetPair: (pairIndex: number) => void;
  onRevertPairToModule: (pairIndex: number) => void;
  onTriggerPad: (padId: number, zone?: 'head' | 'rim' | 'bell') => void;
  onSendPairSysex: (pairIndex: number) => void;
  onRequestPairSysex: (pairIndex: number) => void;
  onGetAllPadsSysex?: () => void;
  onSendAllPadsSysex?: () => void;
  onOpenCustomNamesManager?: () => void;
  onOpenCrossPadCopy?: (opts?: { mode?: 'pair' | 'input'; pairIndex?: number; padId?: number }) => void;
  onToggleAutoSelectOnHit?: () => void;
  onEnableSendTriggeredIn?: () => void;
  onToggleDockedMonitor: () => void;
  onClearMidiLogs: () => void;
  onOpenFullMidiLog: () => void;
  onSimulatePositionalHit: (cc16Value: number) => void;
  onSavePairMdp?: (pairIndex: number) => void;
  onLoadPairMdpFile?: (file: File) => void;
  onOpenPartialConfig?: (mode: 'import' | 'export') => void;
  onBatchUpdatePads?: (padIds: number[], patch: Partial<PadConfig>) => void;
  onSendSelectedInputs?: (padIds: number[]) => void;
  onRevertSelectedInputs?: (padIds: number[]) => void;
  onDownloadTextFile?: (content: string, filename: string, notice: string) => void;
}

const ZONE_TEMPLATES: {
  id: ZoneMode;
  label: string;
  hint: string;
}[] = [
  {
    id: 'single',
    label: 'Single Piezo',
    hint: 'Head/Bow only (Dual=Off, 3-Way=Off). Odd input stays disabled or independent.',
  },
  {
    id: 'dual_piezo',
    label: 'Dual Pad (Piezo + Piezo)',
    hint: 'Mesh pad with Head piezo (Even) + Rim piezo (Odd). Dual=On, Rim Type=Piezo.',
  },
  {
    id: 'piezo_switch',
    label: 'Dual Cymbal (Piezo + Switch)',
    hint: '2-zone cymbal with Bow piezo + Edge switch & choke. Dual=On, Edge Type=Switch.',
  },
  {
    id: 'three_way_roland',
    label: '3-Way Roland Cymbal',
    hint: 'Roland CY-13R/15R (dual TRS). 3Way=On, Edge Type=Switch, Bell via 3rd Zone threshold.',
  },
  {
    id: 'three_way_yamaha',
    label: '3-Way Yamaha Cymbal',
    hint: 'Yamaha PCY135/155 (single TRS resistor mux). Dual=On, Edge Type=Switch, Bell via 3rd Zone.',
  },
];

export const KitPadsView: React.FC<KitPadsViewProps> = ({
  fullConfig,
  pads,
  thirdZones,
  positionals,
  curves,
  syncSnapshot,
  maxInputs,
  mcuTypeId,
  customNames,
  customPadNamesEnabled,
  selectedPairIndex,
  activeHit,
  audioEnabled,
  autoSelectOnHit,
  sendTriggeredIn,
  midiConnected,
  midiLogs,
  livePedalPosition,
  showDockedMonitor,
  lastTriggeredInput,
  onSelectPair,
  onUpdatePad,
  onUpdate3rdZone,
  onUpdatePositional,
  onApplyZoneTemplate,
  onResetPair,
  onRevertPairToModule,
  onTriggerPad,
  onSendPairSysex,
  onRequestPairSysex,
  onGetAllPadsSysex,
  onSendAllPadsSysex,
  onOpenCustomNamesManager,
  onOpenCrossPadCopy,
  onToggleAutoSelectOnHit,
  onEnableSendTriggeredIn,
  onToggleDockedMonitor,
  onClearMidiLogs,
  onOpenFullMidiLog,
  onSimulatePositionalHit,
  onSavePairMdp,
  onLoadPairMdpFile,
  onOpenPartialConfig,
  onBatchUpdatePads,
  onSendSelectedInputs,
  onRevertSelectedInputs,
  onDownloadTextFile,
}) => {
  const { formatNote } = useNoteMap();
  const [viewMode, setViewMode] = useState<'pair' | 'all'>('pair');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<InputCategory>('all');
  const [showKitMap, setShowKitMap] = useState(true);
  const [padFileMenuOpen, setPadFileMenuOpen] = useState(false);
  const padFileMenuRef = useRef<HTMLDivElement>(null);
  const mdpInputRef = useRef<HTMLInputElement>(null);
  const sidebarItemRefs = useRef<Record<number, HTMLButtonElement | null>>({});

  useEffect(() => {
    if (!padFileMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (padFileMenuRef.current && !padFileMenuRef.current.contains(e.target as Node)) {
        setPadFileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [padFileMenuOpen]);

  useEffect(() => {
    const el = sidebarItemRefs.current[selectedPairIndex];
    if (el) {
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [selectedPairIndex]);

  const pairCount = Math.floor(maxInputs / 2);

  const currentConfigView = useMemo(
    () => ({
      pads,
      thirdZones,
      positionals,
      curves,
      global: { maxInputs },
    }),
    [pads, thirdZones, positionals, curves, maxInputs]
  );

  const pairItems = useMemo(() => {
    const items: {
      pairIdx: number;
      leftPad: PadConfig;
      rightPad?: PadConfig;
      thirdZone?: ThirdZoneConfig;
      mode: ZoneMode;
      title: string;
      jackText: string;
      syncState: 'in_sync' | 'modified' | 'unknown';
      diffCount: number;
    }[] = [];

    if (pads[0]) {
      const s0 = getPadSyncSummary(
        pads[0],
        syncSnapshot.pads[0],
        positionals[0],
        syncSnapshot.positionals[0]
      );
      items.push({
        pairIdx: 0,
        leftPad: pads[0],
        mode: 'single',
        title: pads[0].name.replace(/\s+(Head|Bow)$/i, ''),
        jackText: 'In 01',
        syncState: s0.state,
        diffCount: s0.diffCount,
      });
    }

    for (let p = 1; p < pairCount; p++) {
      const leftPad = pads[p * 2 - 1];
      const rightPad = pads[p * 2];
      const thirdZone = thirdZones[p - 1];
      if (!leftPad) continue;
      const mode = getPairZoneMode(leftPad, rightPad);
      const cleanName = leftPad.name.replace(/\s+(Head|Bow)$/i, '');
      const sum = getPairSyncSummary(
        p,
        currentConfigView as Parameters<typeof getPairSyncSummary>[1],
        syncSnapshot
      );
      items.push({
        pairIdx: p,
        leftPad,
        rightPad,
        thirdZone,
        mode,
        title: cleanName,
        jackText: `In ${String(leftPad.id).padStart(2, '0')}+${String(rightPad?.id ?? leftPad.id + 1).padStart(2, '0')}`,
        syncState: sum.state,
        diffCount: sum.diffCount,
      });
    }

    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (categoryFilter !== 'all' && item.leftPad.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.jackText.toLowerCase().includes(q) ||
        String(item.leftPad.note).includes(q) ||
        String(item.rightPad?.note ?? '').includes(q) ||
        formatNote(item.leftPad.note).label.toLowerCase().includes(q)
      );
    });
  }, [pads, thirdZones, positionals, syncSnapshot, pairCount, categoryFilter, search, currentConfigView, formatNote]);

  const totalModifiedPairs = useMemo(() => {
    let count = 0;
    for (let p = 0; p < pairCount; p++) {
      const sum = getPairSyncSummary(
        p,
        currentConfigView as Parameters<typeof getPairSyncSummary>[1],
        syncSnapshot
      );
      if (sum.state === 'modified') count++;
    }
    return count;
  }, [pairCount, currentConfigView, syncSnapshot]);

  const isKick = selectedPairIndex === 0;
  const leftPad = isKick ? pads[0] : pads[selectedPairIndex * 2 - 1] || pads[0];
  const rightPad = isKick ? undefined : pads[selectedPairIndex * 2];
  const thirdZone = isKick ? undefined : thirdZones[selectedPairIndex - 1];
  const leftPos = positionals[leftPad.id - 1];
  const rightPos = rightPad ? positionals[rightPad.id - 1] : undefined;

  const snapLeftPad = syncSnapshot.pads[leftPad.id - 1];
  const snapRightPad = rightPad ? syncSnapshot.pads[rightPad.id - 1] : null;
  const snapThirdZone = thirdZone ? syncSnapshot.thirdZones[thirdZone.id] : null;
  const snapLeftPos = syncSnapshot.positionals[leftPad.id - 1];
  const snapRightPos = rightPad ? syncSnapshot.positionals[rightPad.id - 1] : null;

  const pairSyncSummary = getPairSyncSummary(
    selectedPairIndex,
    currentConfigView as Parameters<typeof getPairSyncSummary>[1],
    syncSnapshot
  );

  const thirdSyncSummary = thirdZone
    ? getThirdZoneSyncSummary(thirdZone, snapThirdZone)
    : { state: 'in_sync' as const, diffCount: 0 };

  const currentMode = getPairZoneMode(leftPad, rightPad);
  const currentTemplateMeta =
    ZONE_TEMPLATES.find((t) => t.id === currentMode) || ZONE_TEMPLATES[0];

  const leftCurvePoints =
    curves[leftPad.curve]?.points || MD_CURVES_LIST[leftPad.curve]?.defaultPoints || MD_CURVES_LIST[0].defaultPoints;

  if (viewMode === 'all') {
    return (
      <AllInputsView
        pads={pads}
        thirdZones={thirdZones}
        positionals={positionals}
        curves={curves}
        syncSnapshot={syncSnapshot}
        maxInputs={maxInputs}
        customNames={customNames}
        activeHit={activeHit}
        midiConnected={midiConnected}
        onUpdatePad={onUpdatePad}
        onBatchUpdatePads={(padIds, patch) => {
          if (onBatchUpdatePads) {
            onBatchUpdatePads(padIds, patch);
          } else {
            for (const pid of padIds) onUpdatePad(pid, patch);
          }
        }}
        onUpdatePositional={onUpdatePositional}
        onSendSelectedInputs={(padIds) => onSendSelectedInputs?.(padIds)}
        onRevertSelectedInputs={(padIds) => onRevertSelectedInputs?.(padIds)}
        onTriggerPad={onTriggerPad}
        onJumpToPair={(pairIdx) => {
          onSelectPair(pairIdx);
          setViewMode('pair');
        }}
        onSwitchToPairEditor={() => setViewMode('pair')}
        onDownloadCsv={(content, filename, notice) =>
          onDownloadTextFile?.(content, filename, notice)
        }
        onGetAllPadsSysex={onGetAllPadsSysex}
        onSendAllPadsSysex={onSendAllPadsSysex}
      />
    );
  }

  return (
    <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
      {/* Left Sidebar: Kick + Paired Pads & Cymbals */}
      <aside className="w-full lg:w-76 border-b lg:border-b-0 lg:border-r border-[var(--md-border)] bg-[var(--md-header)] flex flex-col shrink-0 max-h-72 lg:max-h-none">
        <div className="px-3 py-2.5 border-b border-[var(--md-border)] flex items-center justify-between gap-2">
          <h2 className="text-xs font-display font-semibold text-slate-900 dark:text-white truncate">
            Pads &amp; Cymbals
            <span className="ml-1 font-mono font-normal text-[11px] text-slate-400 tabular-nums">
              ({Math.min(pads.length, Math.max(17, maxInputs - 1))})
            </span>
          </h2>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onGetAllPadsSysex}
              title="Query MegaDrum's active input count and fetch all existing pads, cymbals, 3rd zones & positional settings"
              className="px-2 py-1 text-[11px] font-medium rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)] whitespace-nowrap transition-colors"
            >
              Get All
            </button>
            <button
              type="button"
              onClick={onSendAllPadsSysex}
              title="Send all active pads, cymbals, 3rd zones & positional settings to MegaDrum"
              className={`px-2 py-1 text-[11px] font-medium rounded border whitespace-nowrap tabular-nums transition-colors ${
                totalModifiedPairs > 0
                  ? 'border-amber-600 bg-amber-600 hover:bg-amber-700 text-white'
                  : 'border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)]'
              }`}
            >
              {totalModifiedPairs > 0 ? `Send (${totalModifiedPairs})` : 'Send All'}
            </button>
          </div>
        </div>

        <div className="p-3 border-b border-[var(--md-border)] space-y-2.5">
          {/* Obvious, non-intrusive Pair Editor vs All-Inputs Overview switcher */}
          <div className="grid grid-cols-2 gap-1 p-0.5 bg-[var(--md-toolbar)] rounded-md border border-[var(--md-border)]">
            <button
              type="button"
              aria-pressed={true}
              className="inline-flex items-center justify-center gap-1.5 py-1 text-[11px] font-semibold rounded bg-white dark:bg-[#1E2533] text-slate-900 dark:text-white shadow-xs"
            >
              <List className="w-3 h-3 text-blue-600 dark:text-blue-400" />
              Pair Editor
            </button>
            <button
              type="button"
              onClick={() => setViewMode('all')}
              title="Open All-Inputs Matrix for side-by-side overview, note collision check, and bulk editing"
              className="inline-flex items-center justify-center gap-1.5 py-1 text-[11px] font-medium rounded text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              <LayoutGrid className="w-3 h-3" />
              All Inputs
            </button>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Search ${pairCount} pads / cymbals or notes...`}
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-[var(--md-control-alt)] border border-[var(--md-border-strong)] rounded text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div className="flex items-center gap-1 p-0.5 bg-[var(--md-toolbar)] rounded-md">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'drums', label: 'Pads' },
                { id: 'cymbals', label: 'Cymbals' },
                { id: 'aux', label: 'Aux' },
              ] as { id: InputCategory; label: string }[]
            ).map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoryFilter(cat.id)}
                className={`flex-1 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                  categoryFilter === cat.id
                    ? 'bg-white dark:bg-[#1E2533] text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/60">
          {pairItems.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              No pads or cymbals match "{search}".
            </div>
          ) : (
            pairItems.map((item) => {
              const selected = item.pairIdx === selectedPairIndex;
              const isHit =
                activeHit &&
                Date.now() - activeHit.timestamp < 300 &&
                (activeHit.padId === item.leftPad.id ||
                  activeHit.padId === item.rightPad?.id);

              const modeShort =
                item.mode === 'single'
                  ? 'Single'
                  : item.mode === 'dual_piezo'
                  ? 'Dual Piezo'
                  : item.mode === 'piezo_switch'
                  ? 'Piezo+Sw'
                  : item.mode === 'three_way_roland'
                  ? '3-Way Roland'
                  : '3-Way Yamaha';

              const noteChain =
                item.pairIdx === 0
                  ? `#${item.leftPad.note}`
                  : item.mode === 'single'
                  ? `#${item.leftPad.note}`
                  : item.thirdZone && !item.thirdZone.disabled
                  ? `#${item.leftPad.note}/${item.rightPad?.note ?? 0}/${item.thirdZone.note}`
                  : `#${item.leftPad.note}/${item.rightPad?.note ?? 0}`;

              return (
                <button
                  key={item.pairIdx}
                  ref={(el) => {
                    sidebarItemRefs.current[item.pairIdx] = el;
                  }}
                  type="button"
                  onClick={() => onSelectPair(item.pairIdx)}
                  className={`w-full px-3 py-2 text-left space-y-0.5 transition-colors ${
                    selected
                      ? 'bg-blue-50/80 dark:bg-blue-950/40 text-slate-900 dark:text-white'
                      : 'hover:bg-slate-50 dark:hover:bg-[#141923] text-slate-700 dark:text-slate-300'
                  } ${item.leftPad.disabled ? 'opacity-50' : ''}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-[3.75rem] text-[11px] font-mono text-slate-500 dark:text-slate-400 shrink-0 tabular-nums">
                        {item.jackText}
                      </span>
                      <span className="text-xs font-medium truncate">{item.title}</span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {isHit && (
                        <span
                          className="w-2 h-2 rounded-full bg-emerald-500"
                          title={`Velocity ${activeHit?.velocity}`}
                        />
                      )}
                      <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                        {noteChain}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400 truncate min-w-0">
                      <span>{modeShort}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">Ch {item.leftPad.midiChannel}</span>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      {item.syncState === 'modified' && (
                        <span className="font-mono text-amber-700 dark:text-amber-400">
                          {item.diffCount} diff
                        </span>
                      )}
                      {item.syncState === 'in_sync' && (
                        <span className="text-emerald-700 dark:text-emerald-400">Synced</span>
                      )}
                      {item.syncState === 'unknown' && (
                        <span className="text-sky-700/85 dark:text-sky-400/85">Unsynced</span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 overflow-y-auto scrollbar-stable p-5 lg:p-6 space-y-5">
        {/* Header & Actions (2-tier zero-shift layout) */}
        <div className="space-y-2.5">
          {(() => {
            const canAuditionRim = Boolean(
              !isKick && rightPad && currentMode !== 'single' && !rightPad.disabled
            );
            const canAuditionBell = Boolean(!isKick && thirdZone && !thirdZone.disabled);

            return (
              <>
                {/* Tier 1: Pair Identity + Primary Pair Hardware Actions */}
                <div className="space-y-1.5">
                  <div className="flex flex-wrap lg:flex-nowrap items-center justify-between gap-3">
                    <h1 className="text-lg font-display font-semibold text-slate-900 dark:text-white truncate min-w-0">
                      {isKick
                        ? `Input 01 — ${leftPad.name}`
                        : `Pair ${String(selectedPairIndex).padStart(2, '0')} (In ${leftPad.id} + In ${rightPad?.id ?? leftPad.id + 1}) — ${leftPad.name.replace(/\s+(Head|Bow)$/i, '')}`}
                    </h1>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {onOpenCrossPadCopy && (
                        <button
                          type="button"
                          onClick={() =>
                            onOpenCrossPadCopy({
                              mode: isKick ? 'input' : 'pair',
                              pairIndex: selectedPairIndex,
                              padId: leftPad.id,
                            })
                          }
                          title="Copy this pad/pair settings or individual blocks to other inputs"
                          className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)] transition-colors whitespace-nowrap shrink-0"
                        >
                          <Copy className="w-3.5 h-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
                          Copy To...
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => onRequestPairSysex(selectedPairIndex)}
                        className="inline-flex items-center justify-center w-[84px] px-2.5 py-1.5 text-xs font-medium rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)] transition-colors whitespace-nowrap shrink-0"
                      >
                        {isKick ? 'Get Input' : 'Get Pair'}
                      </button>

                      <button
                        type="button"
                        onClick={() => onSendPairSysex(selectedPairIndex)}
                        className={`inline-flex items-center justify-center w-[114px] px-2.5 py-1.5 text-xs rounded border transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                          pairSyncSummary.state === 'modified'
                            ? 'font-semibold border-amber-600 bg-amber-600 hover:bg-amber-700 text-white'
                            : 'font-medium border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)]'
                        }`}
                      >
                        {pairSyncSummary.state === 'modified'
                          ? `${isKick ? 'Send Input' : 'Send Pair'} (${pairSyncSummary.diffCount})`
                          : isKick
                          ? 'Send Input'
                          : 'Send Pair'}
                      </button>

                      <button
                        type="button"
                        onClick={() => onResetPair(selectedPairIndex)}
                        title="Reset pair to factory defaults"
                        className="p-1.5 rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white transition-colors shrink-0"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 min-h-5">
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate min-w-0">
                      {isKick
                        ? `LCD: ${getPadDisplayName(leftPad, customNames)} · Channel ${leftPad.midiChannel} · Note #${leftPad.note} (${formatNote(leftPad.note).label})`
                        : `${currentTemplateMeta.label} · LCD: ${getPadDisplayName(leftPad, customNames)} · Ch ${leftPad.midiChannel} · Head/Bow #${leftPad.note} · Rim/Edge #${rightPad?.note ?? 0}${
                            thirdZone && !thirdZone.disabled ? ` · Bell #${thirdZone.note}` : ''
                          }`}
                    </p>
                    <SectionSyncBanner
                      state={pairSyncSummary.state}
                      diffCount={pairSyncSummary.diffCount}
                      unknownLabel={
                        isKick
                          ? 'Sync unknown · Click Get Input to read from MegaDrum'
                          : 'Sync unknown · Click Get Pair to read from MegaDrum'
                      }
                      onRevert={
                        snapLeftPad ? () => onRevertPairToModule(selectedPairIndex) : undefined
                      }
                    />
                  </div>
                </div>

                {/* Tier 2: Compact Tuning & Zone Audition Bar (fixed slots — zero horizontal shift across pads) */}
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-lg border border-[var(--md-border)] bg-[var(--md-panel)]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowKitMap((v) => !v)}
                      aria-pressed={showKitMap}
                      title={showKitMap ? 'Hide interactive Kit Map' : 'Show interactive Kit Map'}
                      className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                        showKitMap
                          ? 'border-blue-500/50 bg-blue-50/80 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                          : 'border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-600 dark:text-slate-300 hover:bg-[var(--md-hover)]'
                      }`}
                    >
                      {showKitMap ? (
                        <Eye className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <EyeOff className="w-3.5 h-3.5 shrink-0" />
                      )}
                      Kit Map
                    </button>

                    <button
                      type="button"
                      onClick={onToggleDockedMonitor}
                      aria-pressed={showDockedMonitor}
                      title={
                        showDockedMonitor
                          ? 'Hide docked Live MIDI & Positional Monitor'
                          : 'Dock Live MIDI & Positional Monitor side-by-side while tuning'
                      }
                      className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                        showDockedMonitor
                          ? 'border-blue-600 bg-blue-600 text-white hover:bg-blue-700'
                          : 'border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-600 dark:text-slate-300 hover:bg-[var(--md-hover)]'
                      }`}
                    >
                      <Activity className="w-3.5 h-3.5 shrink-0" />
                      Live Monitor
                    </button>

                    {onToggleAutoSelectOnHit && (
                      <button
                        type="button"
                        onClick={onToggleAutoSelectOnHit}
                        aria-pressed={autoSelectOnHit}
                        title={
                          autoSelectOnHit
                            ? 'Auto-Select on Hit is ON — striking a pad jumps the editor to that input'
                            : 'Enable Auto-Select on Hit to jump to struck pads automatically'
                        }
                        className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                          autoSelectOnHit
                            ? 'border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700'
                            : 'border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-600 dark:text-slate-300 hover:bg-[var(--md-hover)]'
                        }`}
                      >
                        <Crosshair className="w-3.5 h-3.5 shrink-0" />
                        Auto-Select
                      </button>
                    )}

                    {(onSavePairMdp || onLoadPairMdpFile || onOpenPartialConfig) && (
                      <div ref={padFileMenuRef} className="relative shrink-0">
                        <input
                          ref={mdpInputRef}
                          type="file"
                          accept=".mdp,.mds,.txt"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) {
                              onLoadPairMdpFile?.(f);
                              e.target.value = '';
                            }
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => setPadFileMenuOpen((v) => !v)}
                          aria-expanded={padFileMenuOpen}
                          title="Save or load portable .mdp pad presets or partial kit configs"
                          className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap ${
                            padFileMenuOpen
                              ? 'border-blue-500/60 bg-blue-50/80 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                              : 'border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-600 dark:text-slate-300 hover:bg-[var(--md-hover)]'
                          }`}
                        >
                          <FileCode2 className="w-3.5 h-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
                          Pad .mdp
                        </button>

                        {padFileMenuOpen && (
                          <div className="absolute left-0 mt-1.5 w-56 rounded-lg border border-[var(--md-border-strong)] bg-[var(--md-panel)] shadow-xl py-1 z-30">
                            {onSavePairMdp && (
                              <button
                                type="button"
                                onClick={() => {
                                  setPadFileMenuOpen(false);
                                  onSavePairMdp(selectedPairIndex);
                                }}
                                className="w-full px-3 py-1.5 text-left text-xs text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)] flex items-center gap-2"
                              >
                                <Download className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                                <span>
                                  {isKick
                                    ? 'Save Kick Preset (.mdp)'
                                    : 'Save Current Pair (.mdp)'}
                                </span>
                              </button>
                            )}
                            {onLoadPairMdpFile && (
                              <button
                                type="button"
                                onClick={() => {
                                  setPadFileMenuOpen(false);
                                  mdpInputRef.current?.click();
                                }}
                                className="w-full px-3 py-1.5 text-left text-xs text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)] flex items-center gap-2"
                              >
                                <FolderOpen className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                                <span>Load Pad Preset (.mdp)...</span>
                              </button>
                            )}
                            {onOpenPartialConfig && (
                              <>
                                <div className="my-1 border-t border-[var(--md-border)]" />
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPadFileMenuOpen(false);
                                    onOpenPartialConfig('import');
                                  }}
                                  className="w-full px-3 py-1.5 text-left text-xs text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)] flex items-center gap-2"
                                >
                                  <Layers className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                                  <span>Selective Import / Export...</span>
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Segmented Zone Audition Control */}
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="hidden sm:inline text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Audition
                    </span>
                    <div
                      role="group"
                      aria-label="Audition pad zones"
                      className="inline-flex items-center rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] divide-x divide-[var(--md-border-strong)] overflow-hidden shrink-0"
                    >
                      <button
                        type="button"
                        onClick={() => onTriggerPad(leftPad.id, 'head')}
                        title={isKick ? 'Audition Kick (Input 01)' : 'Audition Head / Bow zone'}
                        className="inline-flex items-center justify-center gap-1 w-[68px] py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)] transition-colors whitespace-nowrap"
                      >
                        <Zap className="w-3 h-3 text-amber-500 shrink-0" />
                        Head
                      </button>
                      <button
                        type="button"
                        disabled={!canAuditionRim}
                        onClick={() => rightPad && onTriggerPad(rightPad.id, 'rim')}
                        title={
                          canAuditionRim
                            ? 'Audition Rim / Edge zone'
                            : isKick
                            ? 'Rim/Edge is not available on single Kick input'
                            : 'Switch pad to a Dual or 3-Way mode to audition Rim/Edge'
                        }
                        className="inline-flex items-center justify-center w-[54px] py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)] disabled:opacity-35 disabled:cursor-not-allowed disabled:hover:bg-transparent transition-colors whitespace-nowrap"
                      >
                        Rim
                      </button>
                      <button
                        type="button"
                        disabled={!canAuditionBell}
                        onClick={() => onTriggerPad(leftPad.id, 'bell')}
                        title={
                          canAuditionBell
                            ? 'Audition 3rd Zone (Bell)'
                            : isKick
                            ? '3rd Zone (Bell) is not available on single Kick input'
                            : 'Enable 3rd Zone below to audition Bell'
                        }
                        className="inline-flex items-center justify-center w-[54px] py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)] disabled:opacity-35 disabled:cursor-not-allowed disabled:hover:bg-transparent transition-colors whitespace-nowrap"
                      >
                        Bell
                      </button>
                    </div>
                  </div>
                </div>
              </>
            );
          })()}

          {autoSelectOnHit && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-md border border-emerald-500/30 bg-emerald-50/60 dark:bg-emerald-950/25 text-xs">
              <div className="flex flex-wrap items-center gap-2 text-emerald-900 dark:text-emerald-200 min-w-0">
                <Crosshair className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="font-medium">Auto-Select on Hit</span>
                {lastTriggeredInput ? (
                  <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-300">
                    · Last hit: In {String(lastTriggeredInput.padId).padStart(2, '0')} (
                    {pads[lastTriggeredInput.padId - 1]?.name || `Input ${lastTriggeredInput.padId}`}) via{' '}
                    {lastTriggeredInput.source === 'cc'
                      ? 'TriggeredIn CC #119'
                      : lastTriggeredInput.source === 'sysex'
                      ? 'TriggeredIn SysEx'
                      : 'MIDI Note'}
                  </span>
                ) : (
                  <span className="text-[11px] text-emerald-700/80 dark:text-emerald-300/80">
                    · Strike any pad on your kit to jump directly to its configuration
                  </span>
                )}
              </div>

              {!sendTriggeredIn && onEnableSendTriggeredIn && (
                <button
                  type="button"
                  onClick={onEnableSendTriggeredIn}
                  className="px-2 py-0.5 text-[11px] font-semibold rounded bg-emerald-600 hover:bg-emerald-700 text-white whitespace-nowrap shrink-0"
                  title="Enable Misc Send TriggeredIn (SysEx 0x01) so MegaDrum reports exact physical input numbers even for shared or unassigned notes"
                >
                  {midiConnected
                    ? 'Enable & Send TriggeredIn (0x01)'
                    : 'Enable Send TriggeredIn (0x01)'}
                </button>
              )}
            </div>
          )}

          {showKitMap && (
            <KitVisualizer
              pads={pads}
              selectedPairIndex={selectedPairIndex}
              activeHit={activeHit}
              onSelectPair={onSelectPair}
              onTriggerPad={onTriggerPad}
            />
          )}
        </div>

        {/* Easy One-Click Dual / Triple Zone Setup Strip */}
        {!isKick && rightPad && (
          <section className="border border-[var(--md-border)] rounded-lg bg-[var(--md-panel)] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-white">
                  Pad / Cymbal Zone Configuration (In {leftPad.id} + In {rightPad.id})
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {currentTemplateMeta.hint}
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdatePad(rightPad.id, {
                    threshold: leftPad.threshold,
                    gain: leftPad.gain,
                    levelMax: leftPad.levelMax,
                    autoLevel: leftPad.autoLevel,
                    retrigger: leftPad.retrigger,
                    minScan: leftPad.minScan,
                    dynLevel: leftPad.dynLevel,
                    dynTime: leftPad.dynTime,
                    curve: leftPad.curve,
                    midiChannel: leftPad.midiChannel,
                    xtalkGroup: leftPad.xtalkGroup,
                    xtalkLevel: leftPad.xtalkLevel,
                  })
                }
                className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5" /> Copy Head Dynamics → Rim/Edge
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {ZONE_TEMPLATES.map((tpl) => {
                const active = currentMode === tpl.id;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => onApplyZoneTemplate(selectedPairIndex, tpl.id)}
                    className={`px-3 py-2 text-left rounded-md border text-xs font-medium transition-colors ${
                      active
                        ? 'border-blue-600 bg-blue-600 text-white'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E121A] text-slate-700 dark:text-slate-300 hover:border-blue-400'
                    }`}
                  >
                    {tpl.label}
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Side-by-Side Head/Bow (Left Input) + Rim/Edge (Right Input) */}
        <div
          className={`grid grid-cols-1 ${
            !isKick && rightPad ? (showDockedMonitor ? '2xl:grid-cols-2' : 'xl:grid-cols-2') : ''
          } gap-6`}
        >
          <InputColumnSection
            title={isKick ? `Input 01 — ${leftPad.name}` : `Head / Bow (Input ${leftPad.id})`}
            isLeftInput={true}
            pad={leftPad}
            snapPad={snapLeftPad}
            pos={leftPos}
            snapPos={snapLeftPos}
            curves={curves}
            activeCurvePoints={leftCurvePoints}
            mcuTypeId={mcuTypeId}
            customNames={customNames}
            customPadNamesEnabled={customPadNamesEnabled}
            audioEnabled={audioEnabled}
            isRecentlyTriggered={Boolean(
              lastTriggeredInput &&
                lastTriggeredInput.padId === leftPad.id &&
                Date.now() - lastTriggeredInput.timestamp < 1400
            )}
            lastVelocity={
              activeHit && activeHit.padId === leftPad.id ? activeHit.velocity : undefined
            }
            onUpdatePad={(patch) => onUpdatePad(leftPad.id, patch)}
            onUpdatePos={
              leftPos ? (patch) => onUpdatePositional(leftPad.id, patch) : undefined
            }
            onOpenCustomNamesManager={onOpenCustomNamesManager}
            onCopyInputTo={
              onOpenCrossPadCopy
                ? () =>
                    onOpenCrossPadCopy({
                      mode: 'input',
                      pairIndex: selectedPairIndex,
                      padId: leftPad.id,
                    })
                : undefined
            }
          />

          {!isKick && rightPad && (
            <InputColumnSection
              title={`Rim / Edge (Input ${rightPad.id})`}
              isLeftInput={false}
              pad={rightPad}
              snapPad={snapRightPad}
              pos={rightPos}
              snapPos={snapRightPos}
              curves={curves}
              activeCurvePoints={
                curves[rightPad.curve]?.points ||
                MD_CURVES_LIST[rightPad.curve]?.defaultPoints ||
                MD_CURVES_LIST[0].defaultPoints
              }
              mcuTypeId={mcuTypeId}
              customNames={customNames}
              customPadNamesEnabled={customPadNamesEnabled}
              audioEnabled={audioEnabled}
              isRecentlyTriggered={Boolean(
                lastTriggeredInput &&
                  lastTriggeredInput.padId === rightPad.id &&
                  Date.now() - lastTriggeredInput.timestamp < 1400
              )}
              lastVelocity={
                activeHit && activeHit.padId === rightPad.id ? activeHit.velocity : undefined
              }
              onUpdatePad={(patch) => onUpdatePad(rightPad.id, patch)}
              onUpdatePos={
                rightPos ? (patch) => onUpdatePositional(rightPad.id, patch) : undefined
              }
              onOpenCustomNamesManager={onOpenCustomNamesManager}
              onCopyInputTo={
                onOpenCrossPadCopy
                  ? () =>
                      onOpenCrossPadCopy({
                        mode: 'input',
                        pairIndex: selectedPairIndex,
                        padId: rightPad.id,
                      })
                  : undefined
              }
            />
          )}
        </div>

        {/* 3rd Zone (Bell / Mid / Dampened Choke) for Stereo Pairs */}
        {!isKick && thirdZone && (
          <section className="border border-[var(--md-border)] rounded-lg bg-[var(--md-panel)] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-3">
                  <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-white">
                    3rd Zone — Bell / Rimshot / Dampened Choke (In {leftPad.id}+{rightPad?.id ?? leftPad.id + 1})
                  </h2>
                  <SectionSyncBanner
                    state={thirdSyncSummary.state}
                    diffCount={thirdSyncSummary.diffCount}
                    unknownLabel="3rd Zone not synced"
                  />
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Used on 3-way cymbals (Bell + Choke) or dual-piezo pads for middle-zone / side-stick separation
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={!thirdZone.disabled}
                  onChange={(e) =>
                    onUpdate3rdZone(selectedPairIndex, { disabled: !e.target.checked })
                  }
                  className="rounded border-slate-300 dark:border-slate-600 text-blue-600"
                />
                <span className={syncLabelClass(getFieldSync(thirdZone, snapThirdZone, 'disabled').state)}>
                  3rd Zone Enabled
                </span>
              </label>
            </div>

            <div
              className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 ${
                thirdZone.disabled ? 'opacity-50 pointer-events-none' : ''
              }`}
            >
              <MidiNoteSelect
                label="3rd Zone / Bell Note"
                value={thirdZone.note}
                sync={getFieldSync(thirdZone, snapThirdZone, 'note')}
                onRevert={
                  snapThirdZone
                    ? () => onUpdate3rdZone(selectedPairIndex, { note: snapThirdZone.note })
                    : undefined
                }
                onChange={(note) => onUpdate3rdZone(selectedPairIndex, { note })}
                audioEnabled={audioEnabled}
              />
              <MidiNoteSelect
                label="Dampened / Choke Note"
                value={thirdZone.dampenedNote}
                sync={getFieldSync(thirdZone, snapThirdZone, 'dampenedNote')}
                onRevert={
                  snapThirdZone
                    ? () =>
                        onUpdate3rdZone(selectedPairIndex, {
                          dampenedNote: snapThirdZone.dampenedNote,
                        })
                    : undefined
                }
                onChange={(dampenedNote) =>
                  onUpdate3rdZone(selectedPairIndex, { dampenedNote })
                }
                audioEnabled={audioEnabled}
              />
              <MidiNoteSelect
                label="3rd Alt Note"
                value={thirdZone.altNote}
                sync={getFieldSync(thirdZone, snapThirdZone, 'altNote')}
                linked={thirdZone.altNoteLinked}
                linkTitle="Lock 3rd Alt Note to 3rd Zone / Bell Note"
                onToggleLinked={(linked) =>
                  onUpdate3rdZone(selectedPairIndex, { altNoteLinked: linked })
                }
                onRevert={
                  snapThirdZone
                    ? () =>
                        onUpdate3rdZone(selectedPairIndex, {
                          altNote: snapThirdZone.altNote,
                          altNoteLinked: false,
                        })
                    : undefined
                }
                onChange={(altNote) => onUpdate3rdZone(selectedPairIndex, { altNote })}
                audioEnabled={audioEnabled}
              />
              <MidiNoteSelect
                label="3rd Pressroll Note"
                value={thirdZone.pressrollNote}
                sync={getFieldSync(thirdZone, snapThirdZone, 'pressrollNote')}
                linked={thirdZone.pressrollNoteLinked}
                linkTitle="Lock 3rd Pressroll Note to 3rd Zone / Bell Note"
                onToggleLinked={(linked) =>
                  onUpdate3rdZone(selectedPairIndex, { pressrollNoteLinked: linked })
                }
                onRevert={
                  snapThirdZone
                    ? () =>
                        onUpdate3rdZone(selectedPairIndex, {
                          pressrollNote: snapThirdZone.pressrollNote,
                          pressrollNoteLinked: false,
                        })
                    : undefined
                }
                onChange={(pressrollNote) =>
                  onUpdate3rdZone(selectedPairIndex, { pressrollNote })
                }
                audioEnabled={audioEnabled}
              />
              <SliderParam
                label="3rd Zone Threshold"
                value={thirdZone.threshold}
                min={0}
                max={255}
                sync={getFieldSync(thirdZone, snapThirdZone, 'threshold')}
                onRevert={
                  snapThirdZone
                    ? () =>
                        onUpdate3rdZone(selectedPairIndex, { threshold: snapThirdZone.threshold })
                    : undefined
                }
                onChange={(threshold) => onUpdate3rdZone(selectedPairIndex, { threshold })}
              />
            </div>
          </section>
        )}
      </main>

      {showDockedMonitor && (
        <DockedMidiMonitor
          logs={midiLogs}
          config={fullConfig}
          selectedPairIndex={selectedPairIndex}
          selectedPadPositional={leftPos}
          livePedalPosition={livePedalPosition}
          midiConnected={midiConnected}
          onClearLogs={onClearMidiLogs}
          onTestHit={() => onTriggerPad(leftPad.id, 'head')}
          onSimulatePositionalHit={onSimulatePositionalHit}
          onSelectPair={onSelectPair}
          onOpenFullMidiLog={onOpenFullMidiLog}
          onClose={onToggleDockedMonitor}
        />
      )}
    </div>
  );
};

interface InputColumnSectionProps {
  title: string;
  isLeftInput: boolean;
  pad: PadConfig;
  snapPad: PadConfig | null;
  pos?: PositionalConfig;
  snapPos?: PositionalConfig | null;
  curves: CurveConfig[];
  activeCurvePoints: number[];
  mcuTypeId: number;
  customNames: string[];
  customPadNamesEnabled: boolean;
  audioEnabled: boolean;
  isRecentlyTriggered?: boolean;
  lastVelocity?: number;
  onUpdatePad: (patch: Partial<PadConfig>) => void;
  onUpdatePos?: (patch: Partial<PositionalConfig>) => void;
  onOpenCustomNamesManager?: () => void;
  onCopyInputTo?: () => void;
}

const InputColumnSection: React.FC<InputColumnSectionProps> = ({
  title,
  isLeftInput,
  pad,
  snapPad,
  pos,
  snapPos,
  curves,
  activeCurvePoints,
  mcuTypeId,
  customNames,
  customPadNamesEnabled,
  audioEnabled,
  isRecentlyTriggered = false,
  lastVelocity,
  onUpdatePad,
  onUpdatePos,
  onOpenCustomNamesManager,
  onCopyInputTo,
}) => {
  const padSummary = getPadSyncSummary(pad, snapPad, pos, snapPos);
  const maxCustomNames = getMaxCustomPadNames(mcuTypeId);

  const fCustomName = getFieldSync(pad, snapPad, 'customNameIndex');
  const fNote = getFieldSync(pad, snapPad, 'note');
  const fAltNote = getFieldSync(pad, snapPad, 'altNote');
  const fPressNote = getFieldSync(pad, snapPad, 'pressrollNote');
  const fDisabled = getFieldSync(pad, snapPad, 'disabled');
  const fAutoLevel = getFieldSync(pad, snapPad, 'autoLevel');
  const fChannel = getFieldSync(pad, snapPad, 'midiChannel');
  const fFunction = getFieldSync(pad, snapPad, 'padFunction');
  const fThreshold = getFieldSync(pad, snapPad, 'threshold');
  const fGain = getFieldSync(pad, snapPad, 'gain');
  const fLevelMax = getFieldSync(pad, snapPad, 'levelMax');
  const fRetrigger = getFieldSync(pad, snapPad, 'retrigger');
  const fMinScan = getFieldSync(pad, snapPad, 'minScan');
  const fDynLevel = getFieldSync(pad, snapPad, 'dynLevel');
  const fDynTime = getFieldSync(pad, snapPad, 'dynTime');
  const fCompression = getFieldSync(pad, snapPad, 'compression');
  const fCurve = getFieldSync(pad, snapPad, 'curve');
  const fShift = getFieldSync(pad, snapPad, 'shift');
  const fXtalkGroup = getFieldSync(pad, snapPad, 'xtalkGroup');
  const fXtalkLevel = getFieldSync(pad, snapPad, 'xtalkLevel');
  const fRollSmooth = getFieldSync(pad, snapPad, 'rollSmoothLevel');
  const fExtraSupp = getFieldSync(pad, snapPad, 'extraFalseSupp');

  const formatHardwareNameIdx = (val: number | string | boolean) => {
    const idxVal = Number(val);
    if (idxVal === 0) return `Default (${MD_PADS_NAMES_LIST[pad.id - 1] || `In ${pad.id}`})`;
    if (idxVal >= 1 && idxVal <= 72) return MD_CUSTOM_PADS_NAMES_LIST[idxVal - 1] || `#${idxVal}`;
    const cIdx = idxVal - 73;
    return customNames[cIdx]?.trim() || `Custom${cIdx + 1}`;
  };

  const customSlotCount = Math.min(
    32,
    Math.max(maxCustomNames, pad.customNameIndex >= 73 ? pad.customNameIndex - 72 : 0)
  );

  const inputTypeSyncState = (() => {
    if (!snapPad) return 'unknown' as const;
    if (isLeftInput) {
      return snapPad.dual === pad.dual && snapPad.threeWay === pad.threeWay
        ? ('in_sync' as const)
        : ('modified' as const);
    }
    return snapPad.type === pad.type ? ('in_sync' as const) : ('modified' as const);
  })();

  return (
    <section
      className={`border rounded-lg bg-[var(--md-panel)] p-5 space-y-4 transition-colors ${
        isRecentlyTriggered
          ? 'border-emerald-500 ring-1 ring-emerald-500/35'
          : 'border-[var(--md-border)]'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-white">
            {title}
          </h2>
          {isRecentlyTriggered && (
            <span className="text-[10px] font-mono uppercase tracking-wide text-emerald-600 dark:text-emerald-400">
              Triggered
            </span>
          )}
          {padSummary.state === 'modified' && (
            <span className="text-[11px] font-mono text-amber-700 dark:text-amber-400">
              {padSummary.diffCount} modified
            </span>
          )}
          {padSummary.state === 'unknown' && (
            <span className="text-[11px] text-sky-700 dark:text-sky-400">Unsynced</span>
          )}
        </div>
        <div className="flex items-center gap-3">
          {onCopyInputTo && (
            <button
              type="button"
              onClick={onCopyInputTo}
              title={`Copy Input ${pad.id} parameters to other inputs`}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
            >
              <Copy className="w-3 h-3" />
              Copy...
            </button>
          )}
          <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={pad.autoLevel}
              onChange={(e) => onUpdatePad({ autoLevel: e.target.checked })}
              className="rounded border-slate-300 dark:border-slate-600 text-blue-600"
            />
            <span className={syncLabelClass(fAutoLevel.state)}>Auto HighLvl</span>
          </label>
          <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={!pad.disabled}
              onChange={(e) => onUpdatePad({ disabled: !e.target.checked })}
              className="rounded border-slate-300 dark:border-slate-600 text-blue-600"
            />
            <span className={syncLabelClass(fDisabled.state)}>Enabled</span>
          </label>
        </div>
      </div>

      {/* Hardware Name (SysEx 0x03 + EEPROM 0x08) & Local Studio Label */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="sm:col-span-2 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <ParamLabelRow
              label="Hardware Name (LCD)"
              sync={fCustomName}
              formatModuleValue={(v) => formatHardwareNameIdx(v)}
              onRevert={
                snapPad ? () => onUpdatePad({ customNameIndex: snapPad.customNameIndex }) : undefined
              }
            />
            {onOpenCustomNamesManager && (
              <button
                type="button"
                onClick={onOpenCustomNamesManager}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
                title="Manage custom 8-char EEPROM pad names (SysEx 0x08)"
              >
                <Tag className="w-3 h-3" />
                Edit EEPROM Names (0x08)
              </button>
            )}
          </div>
          <select
            value={pad.customNameIndex}
            onChange={(e) => onUpdatePad({ customNameIndex: Number(e.target.value) })}
            className={`w-full px-2 py-1.5 text-xs bg-white dark:bg-[#0E121A] border rounded ${syncInputClass(
              fCustomName.state
            )}`}
          >
            <option value={0}>
              0: Default ({MD_PADS_NAMES_LIST[pad.id - 1] || `Input ${pad.id}`})
            </option>
            <optgroup label="Built-in Pad Names (1–72)">
              {MD_CUSTOM_PADS_NAMES_LIST.map((name, idx) => (
                <option key={idx + 1} value={idx + 1}>
                  {idx + 1}: {name}
                </option>
              ))}
            </optgroup>
            <optgroup
              label={
                customPadNamesEnabled
                  ? `Custom EEPROM Names (SysEx 0x08 · 1–${maxCustomNames})`
                  : `Custom EEPROM Names (Disabled in Global 0x09)`
              }
            >
              {Array.from({ length: customSlotCount }, (_, idx) => {
                const slotVal = 73 + idx;
                const slotLabel = customNames[idx]?.trim() || `Custom${idx + 1}`;
                const overLimit = idx >= maxCustomNames;
                return (
                  <option key={slotVal} value={slotVal}>
                    {slotVal}: {slotLabel}
                    {overLimit ? ' (over MCU limit)' : ''}
                    {!customPadNamesEnabled ? ' [Off]' : ''}
                  </option>
                );
              })}
            </optgroup>
          </select>
          {pad.customNameIndex >= 73 && !customPadNamesEnabled && (
            <p className="text-[11px] text-amber-700 dark:text-amber-400">
              Enable Custom Pad Names in Global (0x09) or EEPROM editor for hardware display.
            </p>
          )}
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Local Label
          </label>
          <input
            type="text"
            maxLength={18}
            value={pad.name}
            onChange={(e) => onUpdatePad({ name: e.target.value })}
            placeholder="Studio label"
            className="w-full px-2 py-1.5 text-xs bg-white dark:bg-[#0E121A] border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
          />
        </div>
      </div>

      {/* Wiring Mode, Channel, Function */}
      <div className="grid grid-cols-3 gap-3">
        <div>
          <label className={`block text-xs font-medium mb-1 ${syncLabelClass(inputTypeSyncState)}`}>
            Input Type
          </label>
          {isLeftInput ? (
            <select
              value={pad.threeWay ? 2 : pad.dual ? 1 : 0}
              onChange={(e) => {
                const v = Number(e.target.value);
                onUpdatePad({ dual: v === 1, threeWay: v === 2, type: false });
              }}
              className={`w-full px-2 py-1.5 text-xs bg-white dark:bg-[#0E121A] border rounded ${syncInputClass(
                inputTypeSyncState
              )}`}
            >
              <option value={0}>Single Piezo</option>
              <option value={1}>Dual / 3way Yamaha</option>
              <option value={2}>3way Roland</option>
            </select>
          ) : (
            <select
              value={pad.type ? 1 : 0}
              onChange={(e) => onUpdatePad({ type: Number(e.target.value) === 1 })}
              className={`w-full px-2 py-1.5 text-xs bg-white dark:bg-[#0E121A] border rounded ${syncInputClass(
                inputTypeSyncState
              )}`}
            >
              <option value={0}>Piezo</option>
              <option value={1}>Switch</option>
            </select>
          )}
        </div>

        <div className="space-y-1">
          <ParamLabelRow
            label="MIDI Ch"
            sync={fChannel}
            onRevert={
              snapPad ? () => onUpdatePad({ midiChannel: snapPad.midiChannel }) : undefined
            }
          />
          <input
            type="number"
            min={1}
            max={16}
            value={pad.midiChannel}
            onChange={(e) =>
              onUpdatePad({
                midiChannel: Math.max(1, Math.min(16, Number(e.target.value) || 10)),
              })
            }
            className={`w-full px-2 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-[#0E121A] border rounded ${syncInputClass(
              fChannel.state
            )}`}
          />
        </div>

        <div className="space-y-1">
          <ParamLabelRow
            label="Function"
            sync={fFunction}
            formatModuleValue={(v) => PAD_FUNCTION_LABELS[Number(v)] || String(v)}
            onRevert={
              snapPad ? () => onUpdatePad({ padFunction: snapPad.padFunction }) : undefined
            }
          />
          <select
            value={pad.padFunction}
            onChange={(e) => onUpdatePad({ padFunction: Number(e.target.value) })}
            className={`w-full px-2 py-1.5 text-xs bg-white dark:bg-[#0E121A] border rounded ${syncInputClass(
              fFunction.state
            )}`}
          >
            {PAD_FUNCTION_LABELS.map((lbl, idx) => (
              <option key={lbl} value={idx}>
                {lbl}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* MIDI Notes */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <MidiNoteSelect
          label={isLeftInput ? 'Main Note' : 'Rim / Edge Note'}
          value={pad.note}
          sync={fNote}
          onRevert={snapPad ? () => onUpdatePad({ note: snapPad.note }) : undefined}
          onChange={(note) => onUpdatePad({ note })}
          audioEnabled={audioEnabled}
        />
        <MidiNoteSelect
          label="Alt Note"
          value={pad.altNote}
          sync={fAltNote}
          linked={pad.altNoteLinked}
          linkTitle={isLeftInput ? 'Lock Alt Note to Main Note' : 'Lock Alt Note to Rim / Edge Note'}
          onToggleLinked={(linked) => onUpdatePad({ altNoteLinked: linked })}
          onRevert={
            snapPad
              ? () => onUpdatePad({ altNote: snapPad.altNote, altNoteLinked: false })
              : undefined
          }
          onChange={(altNote) => onUpdatePad({ altNote })}
          audioEnabled={audioEnabled}
        />
        <MidiNoteSelect
          label="Pressroll Note"
          value={pad.pressrollNote}
          sync={fPressNote}
          linked={pad.pressrollNoteLinked}
          linkTitle={
            isLeftInput ? 'Lock Pressroll Note to Main Note' : 'Lock Pressroll Note to Rim / Edge Note'
          }
          onToggleLinked={(linked) => onUpdatePad({ pressrollNoteLinked: linked })}
          onRevert={
            snapPad
              ? () => onUpdatePad({ pressrollNote: snapPad.pressrollNote, pressrollNoteLinked: false })
              : undefined
          }
          onChange={(pressrollNote) => onUpdatePad({ pressrollNote })}
          audioEnabled={audioEnabled}
        />
      </div>

      <TriggerDynamicsVisualizer pad={pad} lastVelocity={lastVelocity} />

      {/* Sensitivity & Dynamics Sliders */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-3">
        <SliderParam
          label="Threshold"
          value={pad.threshold}
          min={0}
          max={127}
          sync={fThreshold}
          onRevert={snapPad ? () => onUpdatePad({ threshold: snapPad.threshold }) : undefined}
          onChange={(v) => onUpdatePad({ threshold: v })}
        />
        <SliderParam
          label="Gain"
          value={pad.gain}
          min={0}
          max={8}
          sync={fGain}
          onRevert={snapPad ? () => onUpdatePad({ gain: snapPad.gain }) : undefined}
          onChange={(v) => onUpdatePad({ gain: v })}
        />
        <SliderParam
          label="HighLevel"
          value={pad.levelMax}
          min={64}
          max={1023}
          disabled={pad.autoLevel}
          sync={fLevelMax}
          onRevert={snapPad ? () => onUpdatePad({ levelMax: snapPad.levelMax }) : undefined}
          onChange={(v) => onUpdatePad({ levelMax: v })}
        />
        <SliderParam
          label="Retrigger Mask"
          value={pad.retrigger}
          min={1}
          max={127}
          sync={fRetrigger}
          onRevert={snapPad ? () => onUpdatePad({ retrigger: snapPad.retrigger }) : undefined}
          onChange={(v) => onUpdatePad({ retrigger: v })}
        />
        <SliderParam
          label="MinScan"
          value={pad.minScan}
          min={10}
          max={100}
          sync={fMinScan}
          onRevert={snapPad ? () => onUpdatePad({ minScan: snapPad.minScan }) : undefined}
          onChange={(v) => onUpdatePad({ minScan: v })}
        />
        <SliderParam
          label="DynLevel"
          value={pad.dynLevel}
          min={0}
          max={15}
          sync={fDynLevel}
          onRevert={snapPad ? () => onUpdatePad({ dynLevel: snapPad.dynLevel }) : undefined}
          onChange={(v) => onUpdatePad({ dynLevel: v })}
        />
        <div className="space-y-1">
          <ParamLabelRow
            label="DynTime (ms)"
            sync={fDynTime}
            formatModuleValue={(v) => `${PAD_DYN_TIME_VALUES[Number(v)] ?? 0}ms`}
            onRevert={snapPad ? () => onUpdatePad({ dynTime: snapPad.dynTime }) : undefined}
          />
          <select
            value={pad.dynTime}
            onChange={(e) => onUpdatePad({ dynTime: Number(e.target.value) })}
            className={`w-full px-2 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-[#0E121A] border rounded ${syncInputClass(
              fDynTime.state
            )}`}
          >
            {PAD_DYN_TIME_VALUES.map((ms, idx) => (
              <option key={ms} value={idx}>
                {ms} ms
              </option>
            ))}
          </select>
        </div>
        <SliderParam
          label="Compression"
          value={pad.compression}
          min={0}
          max={7}
          sync={fCompression}
          onRevert={
            snapPad ? () => onUpdatePad({ compression: snapPad.compression }) : undefined
          }
          onChange={(v) => onUpdatePad({ compression: v })}
        />
      </div>

      {/* Curve, Shift, XTalk, Roll Smooth */}
      <div className="pt-2 border-t border-[var(--md-border)] flex flex-col sm:flex-row gap-4 items-start">
        <div className="w-full sm:w-28 h-24 border border-[var(--md-border)] rounded bg-[var(--md-inset)] p-1.5 shrink-0">
          <svg viewBox="0 0 100 100" className="w-full h-full">
            <line
              x1="6"
              y1="94"
              x2="94"
              y2="6"
              stroke="currentColor"
              className="text-slate-300 dark:text-slate-800"
              strokeDasharray="3 3"
              strokeWidth="1"
            />
            <polyline
              fill="none"
              stroke="#2563eb"
              strokeWidth="2.2"
              strokeLinejoin="round"
              points={activeCurvePoints
                .map((pt, idx) => {
                  const x = 6 + (idx / 8) * 88;
                  const y = 94 - (pt / 255) * 88;
                  return `${x.toFixed(1)},${y.toFixed(1)}`;
                })
                .join(' ')}
            />
          </svg>
        </div>

        <div className="flex-1 w-full grid grid-cols-2 sm:grid-cols-3 gap-3">
          <div className="col-span-2 sm:col-span-3 space-y-1">
            <ParamLabelRow
              label="Velocity Curve"
              sync={fCurve}
              formatModuleValue={(v) => curves[Number(v)]?.name || `#${Number(v) + 1}`}
              onRevert={snapPad ? () => onUpdatePad({ curve: snapPad.curve }) : undefined}
            />
            <select
              value={pad.curve}
              onChange={(e) => onUpdatePad({ curve: Number(e.target.value) })}
              className={`w-full px-2 py-1.5 text-xs bg-white dark:bg-[#0E121A] border rounded ${syncInputClass(
                fCurve.state
              )}`}
            >
              {curves.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <ParamLabelRow
              label="Level Shift"
              sync={fShift}
              formatModuleValue={(v) => String(PAD_LEVEL_SHIFT_VALUES[Number(v)] ?? 0)}
              onRevert={snapPad ? () => onUpdatePad({ shift: snapPad.shift }) : undefined}
            />
            <select
              value={pad.shift}
              onChange={(e) => onUpdatePad({ shift: Number(e.target.value) })}
              className={`w-full px-2 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-[#0E121A] border rounded ${syncInputClass(
                fShift.state
              )}`}
            >
              {PAD_LEVEL_SHIFT_VALUES.map((v, idx) => (
                <option key={v} value={idx}>
                  {v}
                </option>
              ))}
            </select>
          </div>

          <SliderParam
            label="XTalk Group"
            value={pad.xtalkGroup}
            min={0}
            max={7}
            sync={fXtalkGroup}
            onRevert={snapPad ? () => onUpdatePad({ xtalkGroup: snapPad.xtalkGroup }) : undefined}
            onChange={(v) => onUpdatePad({ xtalkGroup: v })}
          />
          <SliderParam
            label="XTalk Level"
            value={pad.xtalkLevel}
            min={0}
            max={7}
            sync={fXtalkLevel}
            onRevert={snapPad ? () => onUpdatePad({ xtalkLevel: snapPad.xtalkLevel }) : undefined}
            onChange={(v) => onUpdatePad({ xtalkLevel: v })}
          />
        </div>
      </div>

      {/* Positional Sensing & Roll Smoothing */}
      <div className="pt-2 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-3 items-end">
        <div className="space-y-1">
          <ParamLabelRow
            label="Roll Smooth"
            sync={fRollSmooth}
            onRevert={
              snapPad ? () => onUpdatePad({ rollSmoothLevel: snapPad.rollSmoothLevel }) : undefined
            }
          />
          <select
            value={pad.rollSmoothLevel}
            onChange={(e) => onUpdatePad({ rollSmoothLevel: Number(e.target.value) })}
            className={`w-full px-2 py-1.5 text-xs bg-white dark:bg-[#0E121A] border rounded ${syncInputClass(
              fRollSmooth.state
            )}`}
          >
            <option value={0}>Disabled</option>
            <option value={1}>Level 1</option>
            <option value={2}>Level 2</option>
            <option value={3}>Level 3</option>
          </select>
        </div>

        {pos && onUpdatePos && (
          <>
            <div className="space-y-1">
              <ParamLabelRow
                label="Positional"
                sync={getFieldSync(pos, snapPos, 'level')}
                onRevert={snapPos ? () => onUpdatePos({ level: snapPos.level }) : undefined}
              />
              <select
                value={pos.level}
                onChange={(e) => onUpdatePos({ level: Number(e.target.value) })}
                className={`w-full px-2 py-1.5 text-xs bg-white dark:bg-[#0E121A] border rounded ${syncInputClass(
                  getFieldSync(pos, snapPos, 'level').state
                )}`}
              >
                <option value={0}>Disabled</option>
                <option value={1}>Level 1</option>
                <option value={2}>Level 2</option>
                <option value={3}>Level 3</option>
              </select>
            </div>
            <SliderParam
              label="Pos Low"
              value={pos.low}
              min={0}
              max={100}
              disabled={pos.level === 0}
              sync={getFieldSync(pos, snapPos, 'low')}
              onRevert={snapPos ? () => onUpdatePos({ low: snapPos.low }) : undefined}
              onChange={(v) => onUpdatePos({ low: v })}
            />
            <SliderParam
              label="Pos High"
              value={pos.high}
              min={0}
              max={100}
              disabled={pos.level === 0}
              sync={getFieldSync(pos, snapPos, 'high')}
              onRevert={snapPos ? () => onUpdatePos({ high: snapPos.high }) : undefined}
              onChange={(v) => onUpdatePos({ high: v })}
            />
          </>
        )}
      </div>

      <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
        <input
          type="checkbox"
          checked={pad.extraFalseSupp}
          onChange={(e) => onUpdatePad({ extraFalseSupp: e.target.checked })}
          className="rounded border-slate-300 dark:border-slate-600 text-blue-600"
        />
        <span className={syncLabelClass(fExtraSupp.state)}>Extra False Trigger Suppression</span>
        {fExtraSupp.state === 'modified' && (
          <span className="text-[11px] font-mono text-amber-700 dark:text-amber-400">
            MD:{fExtraSupp.moduleValue ? 'On' : 'Off'}
          </span>
        )}
      </label>
    </section>
  );
};

interface SliderParamProps {
  label: string;
  value: number;
  min: number;
  max: number;
  unit?: string;
  disabled?: boolean;
  sync?: FieldSyncInfo<number>;
  onRevert?: () => void;
  onChange: (value: number) => void;
}

export const SliderParam: React.FC<SliderParamProps> = ({
  label,
  value,
  min,
  max,
  unit,
  disabled,
  sync,
  onRevert,
  onChange,
}) => {
  const state = sync?.state ?? 'in_sync';
  const [draft, setDraft] = useState<string>(String(value));
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!editing) {
      setDraft(String(value));
    }
  }, [value, editing]);

  const commitDraft = (raw: string) => {
    const parsed = Number(raw);
    if (raw.trim() !== '' && !Number.isNaN(parsed)) {
      const clamped = Math.max(min, Math.min(max, Math.round(parsed)));
      if (clamped !== value) onChange(clamped);
      setDraft(String(clamped));
    } else {
      setDraft(String(value));
    }
  };

  return (
    <div className={`space-y-1 ${disabled ? 'opacity-45 pointer-events-none' : ''}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <label
            onDoubleClick={() => {
              if (state === 'modified' && onRevert) onRevert();
            }}
            title={
              state === 'modified' && onRevert && sync?.moduleValue !== undefined
                ? `Double-click to revert to MegaDrum value (${sync.moduleValue})`
                : undefined
            }
            className={`text-xs font-medium truncate select-none ${
              state === 'modified' && onRevert ? 'cursor-pointer' : ''
            } ${syncLabelClass(state)}`}
          >
            {label}
          </label>
          {state === 'modified' && sync?.moduleValue !== undefined && (
            <button
              type="button"
              onClick={onRevert}
              disabled={!onRevert}
              title={
                onRevert
                  ? `Revert to MegaDrum value (${sync.moduleValue})`
                  : `MegaDrum value: ${sync.moduleValue}`
              }
              className="text-[10px] font-mono tabular-nums text-amber-700 dark:text-amber-400 hover:underline shrink-0 disabled:no-underline"
            >
              MD:{sync.moduleValue}
            </button>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <input
            type="number"
            min={min}
            max={max}
            value={editing ? draft : value}
            title="Use ↑/↓ for ±1 or Shift+↑/↓ for ±5"
            onFocus={(e) => {
              setEditing(true);
              setDraft(String(value));
              e.currentTarget.select();
            }}
            onChange={(e) => {
              const raw = e.target.value;
              setDraft(raw);
              const parsed = Number(raw);
              if (raw.trim() !== '' && !Number.isNaN(parsed) && parsed >= min && parsed <= max) {
                onChange(Math.round(parsed));
              }
            }}
            onBlur={() => {
              setEditing(false);
              commitDraft(draft);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                setEditing(false);
                commitDraft(draft);
                e.currentTarget.blur();
              } else if (e.key === 'Escape') {
                setEditing(false);
                setDraft(String(value));
                e.currentTarget.blur();
              } else if (e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
                e.preventDefault();
                const delta = e.key === 'ArrowUp' ? 5 : -5;
                const nextVal = Math.max(min, Math.min(max, value + delta));
                onChange(nextVal);
                setDraft(String(nextVal));
              }
            }}
            className={`w-14 px-1.5 py-0.5 text-right text-xs font-mono tabular-nums bg-slate-50 dark:bg-[#0E121A] border rounded ${syncInputClass(
              state
            )}`}
          />
          {unit && <span className="text-[11px] font-mono text-slate-400">{unit}</span>}
        </div>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        onDoubleClick={() => {
          if (state === 'modified' && onRevert) onRevert();
        }}
        onChange={(e) => onChange(Number(e.target.value))}
        className={`w-full h-1.5 bg-slate-200 dark:bg-slate-800 rounded-lg cursor-pointer ${
          state === 'modified' ? 'accent-amber-600' : ''
        }`}
      />
    </div>
  );
};
