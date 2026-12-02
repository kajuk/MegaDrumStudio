import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpFromLine,
  ArrowUpRight,
  Check,
  Download,
  LayoutGrid,
  List,
  RotateCcw,
  Search,
  Volume2,
} from 'lucide-react';
import {
  ActiveHit,
  CurveConfig,
  getPadDisplayName,
  MD_CURVES_LIST,
  ModuleSyncSnapshot,
  PAD_DYN_TIME_VALUES,
  PAD_LEVEL_SHIFT_VALUES,
  PadConfig,
  PositionalConfig,
  ThirdZoneConfig,
} from '../types/megadrum';
import { useNoteMap } from '../contexts/NoteMapContext';
import { findDuplicateActiveNotes } from '../utils/configDiff';
import { getFieldSync, getPadSyncSummary } from '../utils/syncStatus';
import { syncInputClass } from './SyncIndicator';

type ColumnPreset = 'core' | 'dynamics' | 'xtalk' | 'all';
type RowFilter = 'all' | 'enabled' | 'modified' | 'duplicates';

interface AllInputsViewProps {
  pads: PadConfig[];
  thirdZones: ThirdZoneConfig[];
  positionals: PositionalConfig[];
  curves: CurveConfig[];
  syncSnapshot: ModuleSyncSnapshot;
  maxInputs: number;
  customNames: string[];
  activeHit: ActiveHit | null;
  midiConnected: boolean;
  onUpdatePad: (padId: number, patch: Partial<PadConfig>) => void;
  onBatchUpdatePads: (padIds: number[], patch: Partial<PadConfig>) => void;
  onUpdatePositional: (padId: number, patch: Partial<PositionalConfig>) => void;
  onSendSelectedInputs: (padIds: number[]) => void;
  onRevertSelectedInputs: (padIds: number[]) => void;
  onTriggerPad: (padId: number, zone?: 'head' | 'rim' | 'bell') => void;
  onJumpToPair: (pairIdx: number) => void;
  onSwitchToPairEditor: () => void;
  onDownloadCsv: (content: string, filename: string, notice: string) => void;
  onGetAllPadsSysex?: () => void;
  onSendAllPadsSysex?: () => void;
}

export const AllInputsView: React.FC<AllInputsViewProps> = ({
  pads,
  positionals,
  curves,
  syncSnapshot,
  maxInputs,
  customNames,
  activeHit,
  midiConnected,
  onUpdatePad,
  onBatchUpdatePads,
  onUpdatePositional,
  onSendSelectedInputs,
  onRevertSelectedInputs,
  onTriggerPad,
  onJumpToPair,
  onSwitchToPairEditor,
  onDownloadCsv,
  onGetAllPadsSysex,
  onSendAllPadsSysex,
}) => {
  const { formatNote } = useNoteMap();
  const [columnPreset, setColumnPreset] = useState<ColumnPreset>('core');
  const [rowFilter, setRowFilter] = useState<RowFilter>('all');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());

  // Bulk edit fields
  const [bulkField, setBulkField] = useState<
    'midiChannel' | 'curve' | 'threshold' | 'gain' | 'xtalkGroup' | 'xtalkLevel' | 'autoLevel' | 'disabled'
  >('xtalkGroup');
  const [bulkNumValue, setBulkNumValue] = useState<number>(0);
  const [bulkBoolValue, setBulkBoolValue] = useState<boolean>(false);

  const activeCount = Math.min(pads.length, Math.max(17, maxInputs - 1));
  const activePads = useMemo(() => pads.slice(0, activeCount), [pads, activeCount]);

  const duplicateMap = useMemo(
    () => findDuplicateActiveNotes(pads, maxInputs, customNames),
    [pads, maxInputs, customNames]
  );

  const rowRecords = useMemo(() => {
    return activePads.map((pad, idx) => {
      const pairIdx = pad.id <= 1 ? 0 : Math.floor(pad.id / 2);
      const isRight = pad.id > 1 && (pad.id & 1) === 1;
      const pos = positionals[idx];
      const snapPad = syncSnapshot.pads[idx];
      const snapPos = syncSnapshot.positionals[idx];
      const syncSum = getPadSyncSummary(pad, snapPad, pos, snapPos);
      const dup = duplicateMap.get(pad.id) ?? null;
      const displayName = getPadDisplayName(pad, customNames);
      const mapped = formatNote(pad.note);
      return {
        pad,
        pos,
        snapPad,
        snapPos,
        pairIdx,
        isRight,
        syncSum,
        dup,
        displayName,
        mapped,
      };
    });
  }, [activePads, positionals, syncSnapshot, duplicateMap, customNames, formatNote]);

  const counts = useMemo(() => {
    let modified = 0;
    let enabled = 0;
    let duplicates = 0;
    for (const r of rowRecords) {
      if (r.syncSum.state === 'modified') modified++;
      if (!r.pad.disabled) enabled++;
      if (r.dup) duplicates++;
    }
    return { total: rowRecords.length, modified, enabled, duplicates };
  }, [rowRecords]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rowRecords.filter((r) => {
      if (rowFilter === 'enabled' && r.pad.disabled) return false;
      if (rowFilter === 'modified' && r.syncSum.state !== 'modified') return false;
      if (rowFilter === 'duplicates' && !r.dup) return false;
      if (!q) return true;
      return (
        String(r.pad.id).includes(q) ||
        r.pad.name.toLowerCase().includes(q) ||
        r.displayName.toLowerCase().includes(q) ||
        String(r.pad.note).includes(q) ||
        r.mapped.label.toLowerCase().includes(q) ||
        r.mapped.pitch.toLowerCase().includes(q)
      );
    });
  }, [rowRecords, rowFilter, search]);

  const allVisibleSelected =
    filteredRows.length > 0 && filteredRows.every((r) => selectedIds.has(r.pad.id));

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const r of filteredRows) next.delete(r.pad.id);
        return next;
      });
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const r of filteredRows) next.add(r.pad.id);
        return next;
      });
    }
  };

  const toggleRow = (padId: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(padId)) next.delete(padId);
      else next.add(padId);
      return next;
    });
  };

  const handleApplyBulk = () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    let patch: Partial<PadConfig> = {};
    if (bulkField === 'autoLevel') {
      patch = { autoLevel: bulkBoolValue };
    } else if (bulkField === 'disabled') {
      patch = { disabled: bulkBoolValue };
    } else if (bulkField === 'midiChannel') {
      patch = { midiChannel: Math.max(1, Math.min(16, bulkNumValue)) };
    } else if (bulkField === 'curve') {
      patch = { curve: Math.max(0, Math.min(15, bulkNumValue)) };
    } else if (bulkField === 'threshold') {
      patch = { threshold: Math.max(0, Math.min(127, bulkNumValue)) };
    } else if (bulkField === 'gain') {
      patch = { gain: Math.max(0, Math.min(8, bulkNumValue)) };
    } else if (bulkField === 'xtalkGroup') {
      patch = { xtalkGroup: Math.max(0, Math.min(7, bulkNumValue)) };
    } else if (bulkField === 'xtalkLevel') {
      patch = { xtalkLevel: Math.max(0, Math.min(7, bulkNumValue)) };
    }
    onBatchUpdatePads(ids, patch);
  };

  const handleExportCsv = () => {
    const header = [
      'Input',
      'Name',
      'LCD Name',
      'Disabled',
      'Channel',
      'Note',
      'Note Name',
      'Alt Note',
      'Curve',
      'Threshold',
      'Gain',
      'HighLevel',
      'AutoLevel',
      'Retrigger',
      'MinScan',
      'DynLevel',
      'DynTimeMs',
      'XTalkGroup',
      'XTalkLevel',
      'PosLevel',
    ].join(',');
    const lines = rowRecords.map((r) => {
      const p = r.pad;
      const curveName = curves[p.curve]?.name || MD_CURVES_LIST[p.curve]?.name || `Curve ${p.curve + 1}`;
      return [
        p.id,
        `"${p.name.replace(/"/g, '""')}"`,
        `"${r.displayName.replace(/"/g, '""')}"`,
        p.disabled ? 'Yes' : 'No',
        p.midiChannel,
        p.note,
        `"${r.mapped.pitch} ${r.mapped.label.replace(/"/g, '""')}"`,
        p.altNote,
        `"${curveName}"`,
        p.threshold,
        p.gain,
        p.levelMax,
        p.autoLevel ? 'On' : 'Off',
        p.retrigger,
        p.minScan,
        p.dynLevel,
        PAD_DYN_TIME_VALUES[p.dynTime] ?? 0,
        p.xtalkGroup,
        p.xtalkLevel,
        r.pos?.level ?? 0,
      ].join(',');
    });
    onDownloadCsv(
      [header, ...lines].join('\n'),
      'megadrum-all-inputs.csv',
      `Exported ${rowRecords.length} inputs to megadrum-all-inputs.csv`
    );
  };

  const showCore = columnPreset === 'core' || columnPreset === 'all';
  const showDynamics = columnPreset === 'dynamics' || columnPreset === 'all';
  const showXtalk = columnPreset === 'xtalk' || columnPreset === 'all';

  const selectedArray = Array.from(selectedIds);
  const canRevertSelected = selectedArray.some((id) => Boolean(syncSnapshot.pads[id - 1]));

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-[var(--md-canvas)]">
      {/* Top Overview Header & Switcher */}
      <div className="px-5 py-3 border-b border-[var(--md-border)] bg-[var(--md-panel)] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex flex-wrap items-center gap-3">
          {/* Mode Switcher */}
          <div className="inline-flex items-center p-0.5 rounded-md border border-[var(--md-border-strong)] bg-[var(--md-toolbar)]">
            <button
              type="button"
              onClick={onSwitchToPairEditor}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              <List className="w-3.5 h-3.5" />
              Pair Editor
            </button>
            <button
              type="button"
              aria-current="page"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded bg-white dark:bg-[#1E2533] text-slate-900 dark:text-white shadow-xs"
            >
              <LayoutGrid className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              All Inputs ({counts.total})
            </button>
          </div>

          <div className="h-4 w-px bg-[var(--md-border)] hidden sm:block" aria-hidden="true" />

          {/* Column Preset Switcher */}
          <div className="inline-flex items-center gap-1">
            {(
              [
                { id: 'core', label: 'Core & Notes' },
                { id: 'dynamics', label: 'Trigger Dynamics' },
                { id: 'xtalk', label: 'Crosstalk & Pos' },
                { id: 'all', label: 'All Columns' },
              ] as { id: ColumnPreset; label: string }[]
            ).map((col) => (
              <button
                key={col.id}
                type="button"
                onClick={() => setColumnPreset(col.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap ${
                  columnPreset === col.id
                    ? 'border-blue-500/60 bg-blue-500/10 text-blue-700 dark:text-blue-300'
                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:bg-[var(--md-hover)]'
                }`}
              >
                {col.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter input, pad, or note…"
              className="w-48 pl-8 pr-2.5 py-1 text-xs bg-[var(--md-control-alt)] border border-[var(--md-border-strong)] rounded text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
            />
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            title="Export all active input settings as a CSV spreadsheet"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)] transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>

          {onGetAllPadsSysex && (
            <button
              type="button"
              onClick={onGetAllPadsSysex}
              title="Query MegaDrum's active input count and fetch all existing pads, cymbals, 3rd zones & positional settings"
              className="px-2.5 py-1 text-xs font-medium rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)] transition-colors whitespace-nowrap"
            >
              Get All
            </button>
          )}
          {onSendAllPadsSysex && (
            <button
              type="button"
              onClick={onSendAllPadsSysex}
              title="Send all active pads, cymbals, 3rd zones & positional settings to MegaDrum"
              className={`px-2.5 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap tabular-nums ${
                counts.modified > 0
                  ? 'border-amber-600 bg-amber-600 hover:bg-amber-700 text-white'
                  : 'border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)]'
              }`}
            >
              {counts.modified > 0 ? `Send (${counts.modified})` : 'Send All'}
            </button>
          )}
        </div>
      </div>

      {/* Filter Strip & Contextual Multi-Select Bulk Edit Bar */}
      <div className="px-5 py-2 border-b border-[var(--md-border)] bg-[var(--md-toolbar)] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {(
            [
              { id: 'all', label: `All (${counts.total})` },
              { id: 'enabled', label: `Enabled (${counts.enabled})` },
              {
                id: 'modified',
                label: `Modified (${counts.modified})`,
                accent: counts.modified > 0 ? 'amber' : undefined,
              },
              {
                id: 'duplicates',
                label: `Note Collisions (${counts.duplicates})`,
                accent: counts.duplicates > 0 ? 'red' : undefined,
              },
            ] as { id: RowFilter; label: string; accent?: 'amber' | 'red' }[]
          ).map((f) => {
            const active = rowFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setRowFilter(f.id)}
                className={`px-2.5 py-1 rounded text-xs font-medium transition-colors tabular-nums ${
                  active
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : f.accent === 'red'
                    ? 'text-red-700 dark:text-red-300 bg-red-500/10 hover:bg-red-500/15'
                    : f.accent === 'amber'
                    ? 'text-amber-700 dark:text-amber-300 bg-amber-500/10 hover:bg-amber-500/15'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-[var(--md-hover)]'
                }`}
              >
                {f.label}
              </button>
            );
          })}
        </div>

        {/* Contextual Bulk Edit Controls — only shown when rows are checked */}
        {selectedArray.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-blue-700 dark:text-blue-300 tabular-nums">
              {selectedArray.length} selected:
            </span>
            <select
              aria-label="Bulk edit parameter"
              value={bulkField}
              onChange={(e) => {
                const nextField = e.target.value as typeof bulkField;
                setBulkField(nextField);
                if (nextField === 'midiChannel') setBulkNumValue(10);
                else if (nextField === 'threshold') setBulkNumValue(25);
                else if (nextField === 'gain') setBulkNumValue(4);
                else setBulkNumValue(0);
              }}
              className="px-2 py-1 text-xs rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-900 dark:text-slate-100"
            >
              <option value="xtalkGroup">Set XTalk Group</option>
              <option value="xtalkLevel">Set XTalk Level</option>
              <option value="midiChannel">Set MIDI Channel</option>
              <option value="curve">Set Velocity Curve</option>
              <option value="gain">Set Gain</option>
              <option value="threshold">Set Threshold</option>
              <option value="autoLevel">Set HighLevel Auto</option>
              <option value="disabled">Set Disabled</option>
            </select>

            {bulkField === 'autoLevel' || bulkField === 'disabled' ? (
              <select
                value={bulkBoolValue ? 'true' : 'false'}
                onChange={(e) => setBulkBoolValue(e.target.value === 'true')}
                className="px-2 py-1 text-xs rounded border border-[var(--md-border-strong)] bg-[var(--md-control)]"
              >
                <option value="true">On</option>
                <option value="false">Off</option>
              </select>
            ) : bulkField === 'curve' ? (
              <select
                value={bulkNumValue}
                onChange={(e) => setBulkNumValue(Number(e.target.value))}
                className="px-2 py-1 text-xs rounded border border-[var(--md-border-strong)] bg-[var(--md-control)]"
              >
                {curves.map((c) => (
                  <option key={c.id} value={c.id}>
                    #{c.id + 1} {c.name}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="number"
                value={bulkNumValue}
                min={bulkField === 'midiChannel' ? 1 : 0}
                max={
                  bulkField === 'midiChannel'
                    ? 16
                    : bulkField === 'threshold'
                    ? 127
                    : bulkField === 'gain'
                    ? 8
                    : 7
                }
                onChange={(e) => setBulkNumValue(Number(e.target.value) || 0)}
                className="w-16 px-2 py-1 text-xs font-mono tabular-nums rounded border border-[var(--md-border-strong)] bg-[var(--md-control)]"
              />
            )}

            <button
              type="button"
              onClick={handleApplyBulk}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded bg-blue-600 hover:bg-blue-700 text-white"
            >
              <Check className="w-3.5 h-3.5" />
              Apply
            </button>

            {midiConnected && (
              <button
                type="button"
                onClick={() => onSendSelectedInputs(selectedArray)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)]"
              >
                <ArrowUpFromLine className="w-3 h-3 text-blue-600 dark:text-blue-400" />
                Send Selected
              </button>
            )}

            {canRevertSelected && (
              <button
                type="button"
                onClick={() => onRevertSelectedInputs(selectedArray)}
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded border border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300 hover:bg-amber-500/20"
              >
                <RotateCcw className="w-3 h-3" />
                Revert
              </button>
            )}

            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 underline"
            >
              Clear
            </button>
          </div>
        ) : (
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Check rows for bulk editing · Click any value to edit inline · Click Edit to open full Pair view
          </span>
        )}
      </div>

      {/* Spreadsheet Table */}
      <div className="flex-1 overflow-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead className="sticky top-0 z-10 bg-[var(--md-header)] text-slate-500 dark:text-slate-400 border-b border-[var(--md-border)]">
            <tr>
              <th className="px-3 py-2.5 w-8">
                <input
                  type="checkbox"
                  aria-label="Select all visible inputs"
                  checked={allVisibleSelected}
                  onChange={toggleSelectAllVisible}
                  className="rounded border-slate-300 dark:border-slate-600 text-blue-600"
                />
              </th>
              <th className="px-2 py-2.5 font-medium whitespace-nowrap">In</th>
              <th className="px-2.5 py-2.5 font-medium whitespace-nowrap">Input / LCD Name</th>
              <th className="px-2 py-2.5 font-medium whitespace-nowrap text-center">On</th>

              {showCore && (
                <>
                  <th className="px-2 py-2.5 font-medium whitespace-nowrap">Ch</th>
                  <th className="px-2 py-2.5 font-medium whitespace-nowrap">Main Note</th>
                  <th className="px-2 py-2.5 font-medium whitespace-nowrap">Alt</th>
                  <th className="px-2 py-2.5 font-medium whitespace-nowrap">Curve</th>
                </>
              )}

              {showDynamics && (
                <>
                  <th className="px-2 py-2.5 font-medium whitespace-nowrap">Thres</th>
                  <th className="px-2 py-2.5 font-medium whitespace-nowrap">Gain</th>
                  <th className="px-2 py-2.5 font-medium whitespace-nowrap">HighLvl</th>
                  <th className="px-2 py-2.5 font-medium whitespace-nowrap text-center">Auto</th>
                  <th className="px-2 py-2.5 font-medium whitespace-nowrap">Retrig</th>
                  <th className="px-2 py-2.5 font-medium whitespace-nowrap">MinScn</th>
                  <th className="px-2 py-2.5 font-medium whitespace-nowrap">DynL / T</th>
                  <th className="px-2 py-2.5 font-medium whitespace-nowrap">Comp / Shft</th>
                </>
              )}

              {showXtalk && (
                <>
                  <th className="px-2 py-2.5 font-medium whitespace-nowrap">XTalk Grp</th>
                  <th className="px-2 py-2.5 font-medium whitespace-nowrap">XTalk Lvl</th>
                  <th className="px-2 py-2.5 font-medium whitespace-nowrap text-center">ExtraSupp</th>
                  <th className="px-2 py-2.5 font-medium whitespace-nowrap">RollSm</th>
                  <th className="px-2 py-2.5 font-medium whitespace-nowrap">Pos Lvl / Lo / Hi</th>
                </>
              )}

              <th className="px-3 py-2.5 font-medium whitespace-nowrap text-right">Sync / Jump</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--md-border)] bg-[var(--md-panel)]">
            {filteredRows.length === 0 ? (
              <tr>
                <td colSpan={22} className="px-6 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  No inputs match the current filter.
                </td>
              </tr>
            ) : (
              filteredRows.map((r) => {
                const { pad, pos, snapPad, snapPos, pairIdx, isRight, syncSum, dup, displayName, mapped } = r;
                const isSelected = selectedIds.has(pad.id);
                const isHit =
                  activeHit && Date.now() - activeHit.timestamp < 320 && activeHit.padId === pad.id;

                const fNote = getFieldSync(pad, snapPad, 'note');
                const fAlt = getFieldSync(pad, snapPad, 'altNote');
                const fCh = getFieldSync(pad, snapPad, 'midiChannel');
                const fCurve = getFieldSync(pad, snapPad, 'curve');
                const fThres = getFieldSync(pad, snapPad, 'threshold');
                const fGain = getFieldSync(pad, snapPad, 'gain');
                const fHigh = getFieldSync(pad, snapPad, 'levelMax');
                const fRetrig = getFieldSync(pad, snapPad, 'retrigger');
                const fMinScan = getFieldSync(pad, snapPad, 'minScan');
                const fDynLvl = getFieldSync(pad, snapPad, 'dynLevel');
                const fDynTime = getFieldSync(pad, snapPad, 'dynTime');
                const fXtGrp = getFieldSync(pad, snapPad, 'xtalkGroup');
                const fXtLvl = getFieldSync(pad, snapPad, 'xtalkLevel');
                const fPosLvl = pos ? getFieldSync(pos, snapPos, 'level') : null;

                return (
                  <tr
                    key={pad.id}
                    className={`transition-colors ${
                      isHit
                        ? 'bg-emerald-500/15'
                        : isSelected
                        ? 'bg-blue-500/10'
                        : 'hover:bg-[var(--md-hover)]/45'
                    } ${pad.disabled ? 'opacity-55' : ''}`}
                  >
                    <td className="px-3 py-1.5">
                      <input
                        type="checkbox"
                        aria-label={`Select Input ${pad.id}`}
                        checked={isSelected}
                        onChange={() => toggleRow(pad.id)}
                        className="rounded border-slate-300 dark:border-slate-600 text-blue-600"
                      />
                    </td>

                    <td className="px-2 py-1.5 font-mono tabular-nums whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            isHit
                              ? 'bg-emerald-500'
                              : syncSum.state === 'modified'
                              ? 'bg-amber-500'
                              : 'bg-slate-300 dark:bg-slate-700'
                          }`}
                        />
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {String(pad.id).padStart(2, '0')}
                        </span>
                      </div>
                    </td>

                    <td className="px-2.5 py-1.5 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span className="font-medium text-slate-900 dark:text-slate-100">
                          {pad.name}
                        </span>
                        {displayName !== pad.name && (
                          <span className="text-[10px] font-mono text-slate-400">
                            ({displayName})
                          </span>
                        )}
                        <span className="text-[10px] text-slate-400">
                          {pad.id === 1 ? 'Kick' : isRight ? (pad.type ? 'Sw' : 'Rim') : 'Head'}
                        </span>
                      </div>
                    </td>

                    <td className="px-2 py-1.5 text-center">
                      <input
                        type="checkbox"
                        title={pad.disabled ? 'Disabled — click to enable' : 'Enabled — click to disable'}
                        checked={!pad.disabled}
                        onChange={(e) => onUpdatePad(pad.id, { disabled: !e.target.checked })}
                        className="rounded border-slate-300 dark:border-slate-600 text-blue-600"
                      />
                    </td>

                    {showCore && (
                      <>
                        <td className="px-2 py-1.5">
                          <input
                            type="number"
                            min={1}
                            max={16}
                            value={pad.midiChannel}
                            title={
                              fCh.state === 'modified' ? `MegaDrum: Ch ${fCh.moduleValue}` : undefined
                            }
                            onChange={(e) =>
                              onUpdatePad(pad.id, {
                                midiChannel: Math.max(1, Math.min(16, Number(e.target.value) || 1)),
                              })
                            }
                            className={`w-11 px-1 py-0.5 text-right text-xs font-mono tabular-nums bg-[var(--md-control-alt)] border rounded ${syncInputClass(
                              fCh.state
                            )}`}
                          />
                        </td>

                        <td className="px-2 py-1.5 whitespace-nowrap">
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              min={0}
                              max={127}
                              value={pad.note}
                              title={
                                dup
                                  ? `Collision on Ch ${dup.channel} Note #${dup.note}: ${dup.padNames.join(', ')}`
                                  : fNote.state === 'modified'
                                  ? `MegaDrum: #${fNote.moduleValue}`
                                  : `${mapped.pitch} · ${mapped.label}`
                              }
                              onChange={(e) => {
                                const n = Math.max(0, Math.min(127, Number(e.target.value) || 0));
                                onUpdatePad(pad.id, {
                                  note: n,
                                  ...(pad.altNoteLinked ? { altNote: n } : {}),
                                  ...(pad.pressrollNoteLinked ? { pressrollNote: n } : {}),
                                });
                              }}
                              className={`w-12 px-1 py-0.5 text-right text-xs font-mono tabular-nums bg-[var(--md-control-alt)] border rounded ${
                                dup
                                  ? 'border-red-500 text-red-700 dark:text-red-300'
                                  : syncInputClass(fNote.state)
                              }`}
                            />
                            <button
                              type="button"
                              onClick={() => onTriggerPad(pad.id, isRight ? 'rim' : 'head')}
                              title={`Audition ${mapped.pitch} (${mapped.label})`}
                              className="p-0.5 text-slate-400 hover:text-blue-500 transition-colors"
                            >
                              <Volume2 className="w-3.5 h-3.5" />
                            </button>
                            {dup && (
                              <span
                                title={`Note collision with ${dup.padNames
                                  .filter((s) => !s.startsWith(`#${pad.id} `))
                                  .join(', ')}`}
                                className="text-red-500 shrink-0"
                              >
                                <AlertTriangle className="w-3.5 h-3.5" />
                              </span>
                            )}
                            <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[110px]">
                              {pad.note === 0 ? 'Off' : `${mapped.pitch} ${mapped.label}`}
                            </span>
                          </div>
                        </td>

                        <td className="px-2 py-1.5">
                          <input
                            type="number"
                            min={0}
                            max={127}
                            value={pad.altNote}
                            title={
                              fAlt.state === 'modified' ? `MegaDrum: #${fAlt.moduleValue}` : undefined
                            }
                            onChange={(e) => {
                              const n = Math.max(0, Math.min(127, Number(e.target.value) || 0));
                              onUpdatePad(pad.id, { altNote: n, altNoteLinked: n === pad.note && pad.altNoteLinked });
                            }}
                            className={`w-12 px-1 py-0.5 text-right text-xs font-mono tabular-nums bg-[var(--md-control-alt)] border rounded ${syncInputClass(
                              fAlt.state
                            )}`}
                          />
                        </td>

                        <td className="px-2 py-1.5">
                          <select
                            value={pad.curve}
                            onChange={(e) => onUpdatePad(pad.id, { curve: Number(e.target.value) })}
                            className={`w-28 px-1.5 py-0.5 text-xs bg-[var(--md-control-alt)] border rounded ${syncInputClass(
                              fCurve.state
                            )}`}
                          >
                            {curves.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.id + 1}. {c.name.replace(/Custom\d+$/, '')}
                              </option>
                            ))}
                          </select>
                        </td>
                      </>
                    )}

                    {showDynamics && (
                      <>
                        <td className="px-2 py-1.5">
                          <input
                            type="number"
                            min={0}
                            max={127}
                            value={pad.threshold}
                            onChange={(e) =>
                              onUpdatePad(pad.id, {
                                threshold: Math.max(0, Math.min(127, Number(e.target.value) || 0)),
                              })
                            }
                            className={`w-12 px-1 py-0.5 text-right text-xs font-mono tabular-nums bg-[var(--md-control-alt)] border rounded ${syncInputClass(
                              fThres.state
                            )}`}
                          />
                        </td>
                        <td className="px-2 py-1.5">
                          <input
                            type="number"
                            min={0}
                            max={8}
                            value={pad.gain}
                            onChange={(e) =>
                              onUpdatePad(pad.id, {
                                gain: Math.max(0, Math.min(8, Number(e.target.value) || 0)),
                              })
                            }
                            className={`w-11 px-1 py-0.5 text-right text-xs font-mono tabular-nums bg-[var(--md-control-alt)] border rounded ${syncInputClass(
                              fGain.state
                            )}`}
                          />
                        </td>
                        <td className="px-2 py-1.5">
                          <input
                            type="number"
                            min={64}
                            max={1023}
                            value={pad.levelMax}
                            onChange={(e) =>
                              onUpdatePad(pad.id, {
                                levelMax: Math.max(64, Math.min(1023, Number(e.target.value) || 64)),
                              })
                            }
                            className={`w-14 px-1 py-0.5 text-right text-xs font-mono tabular-nums bg-[var(--md-control-alt)] border rounded ${syncInputClass(
                              fHigh.state
                            )}`}
                          />
                        </td>
                        <td className="px-2 py-1.5 text-center">
                          <input
                            type="checkbox"
                            checked={pad.autoLevel}
                            onChange={(e) => onUpdatePad(pad.id, { autoLevel: e.target.checked })}
                            className="rounded border-slate-300 dark:border-slate-600 text-blue-600"
                          />
                        </td>
                        <td className="px-2 py-1.5">
                          <input
                            type="number"
                            min={1}
                            max={127}
                            value={pad.retrigger}
                            onChange={(e) =>
                              onUpdatePad(pad.id, {
                                retrigger: Math.max(1, Math.min(127, Number(e.target.value) || 1)),
                              })
                            }
                            className={`w-12 px-1 py-0.5 text-right text-xs font-mono tabular-nums bg-[var(--md-control-alt)] border rounded ${syncInputClass(
                              fRetrig.state
                            )}`}
                          />
                        </td>
                        <td className="px-2 py-1.5">
                          <input
                            type="number"
                            min={10}
                            max={100}
                            value={pad.minScan}
                            onChange={(e) =>
                              onUpdatePad(pad.id, {
                                minScan: Math.max(10, Math.min(100, Number(e.target.value) || 10)),
                              })
                            }
                            className={`w-12 px-1 py-0.5 text-right text-xs font-mono tabular-nums bg-[var(--md-control-alt)] border rounded ${syncInputClass(
                              fMinScan.state
                            )}`}
                          />
                        </td>
                        <td className="px-2 py-1.5 whitespace-nowrap">
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              min={0}
                              max={15}
                              value={pad.dynLevel}
                              title="Dynamic Level (0–15)"
                              onChange={(e) =>
                                onUpdatePad(pad.id, {
                                  dynLevel: Math.max(0, Math.min(15, Number(e.target.value) || 0)),
                                })
                              }
                              className={`w-11 px-1 py-0.5 text-right text-xs font-mono tabular-nums bg-[var(--md-control-alt)] border rounded ${syncInputClass(
                                fDynLvl.state
                              )}`}
                            />
                            <select
                              value={pad.dynTime}
                              title="Dynamic Time (ms)"
                              onChange={(e) =>
                                onUpdatePad(pad.id, { dynTime: Number(e.target.value) })
                              }
                              className={`w-16 px-1 py-0.5 text-xs font-mono tabular-nums bg-[var(--md-control-alt)] border rounded ${syncInputClass(
                                fDynTime.state
                              )}`}
                            >
                              {PAD_DYN_TIME_VALUES.map((ms, idx) => (
                                <option key={ms} value={idx}>
                                  {ms}ms
                                </option>
                              ))}
                            </select>
                          </div>
                        </td>
                        <td className="px-2 py-1.5 font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          C{pad.compression} / +{PAD_LEVEL_SHIFT_VALUES[pad.shift] ?? 0}
                        </td>
                      </>
                    )}

                    {showXtalk && (
                      <>
                        <td className="px-2 py-1.5">
                          <input
                            type="number"
                            min={0}
                            max={7}
                            value={pad.xtalkGroup}
                            onChange={(e) =>
                              onUpdatePad(pad.id, {
                                xtalkGroup: Math.max(0, Math.min(7, Number(e.target.value) || 0)),
                              })
                            }
                            className={`w-11 px-1 py-0.5 text-right text-xs font-mono tabular-nums bg-[var(--md-control-alt)] border rounded ${syncInputClass(
                              fXtGrp.state
                            )}`}
                          />
                        </td>
                        <td className="px-2 py-1.5">
                          <input
                            type="number"
                            min={0}
                            max={7}
                            value={pad.xtalkLevel}
                            onChange={(e) =>
                              onUpdatePad(pad.id, {
                                xtalkLevel: Math.max(0, Math.min(7, Number(e.target.value) || 0)),
                              })
                            }
                            className={`w-11 px-1 py-0.5 text-right text-xs font-mono tabular-nums bg-[var(--md-control-alt)] border rounded ${syncInputClass(
                              fXtLvl.state
                            )}`}
                          />
                        </td>
                        <td className="px-2 py-1.5 text-center">
                          <input
                            type="checkbox"
                            checked={pad.extraFalseSupp}
                            onChange={(e) =>
                              onUpdatePad(pad.id, { extraFalseSupp: e.target.checked })
                            }
                            className="rounded border-slate-300 dark:border-slate-600 text-blue-600"
                          />
                        </td>
                        <td className="px-2 py-1.5">
                          <input
                            type="number"
                            min={0}
                            max={3}
                            value={pad.rollSmoothLevel}
                            onChange={(e) =>
                              onUpdatePad(pad.id, {
                                rollSmoothLevel: Math.max(0, Math.min(3, Number(e.target.value) || 0)),
                              })
                            }
                            className="w-11 px-1 py-0.5 text-right text-xs font-mono tabular-nums bg-[var(--md-control-alt)] border border-[var(--md-border-strong)] rounded"
                          />
                        </td>
                        <td className="px-2 py-1.5 whitespace-nowrap">
                          {pos ? (
                            <div className="flex items-center gap-1">
                              <select
                                value={pos.level}
                                onChange={(e) =>
                                  onUpdatePositional(pad.id, { level: Number(e.target.value) })
                                }
                                className={`w-14 px-1 py-0.5 text-xs font-mono bg-[var(--md-control-alt)] border rounded ${
                                  fPosLvl ? syncInputClass(fPosLvl.state) : 'border-[var(--md-border-strong)]'
                                }`}
                              >
                                <option value={0}>Off</option>
                                <option value={1}>L1</option>
                                <option value={2}>L2</option>
                                <option value={3}>L3</option>
                              </select>
                              <span className="text-[11px] font-mono tabular-nums text-slate-400">
                                {pos.low}–{pos.high}
                              </span>
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                      </>
                    )}

                    <td className="px-3 py-1.5 whitespace-nowrap text-right">
                      <div className="inline-flex items-center gap-2">
                        {syncSum.state === 'modified' && (
                          <span className="text-[11px] font-mono tabular-nums text-amber-700 dark:text-amber-400">
                            {syncSum.diffCount} diff
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => onJumpToPair(pairIdx)}
                          className="inline-flex items-center gap-0.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          Edit
                          <ArrowUpRight className="w-3 h-3" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
