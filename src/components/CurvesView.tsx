import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUpFromLine,
  Check,
  Copy,
  Download,
  FolderOpen,
  RotateCcw,
  X,
} from 'lucide-react';
import {
  ActiveHit,
  CurveConfig,
  MD_CURVES_LIST,
  ModuleSyncSnapshot,
  PadConfig,
  PedalConfig,
} from '../types/megadrum';
import {
  parseCurveMdv,
  serializeCurveMdv,
  serializePartialMds,
} from '../utils/partialConfig';
import { getCurvePointSync, getCurveSyncSummary } from '../utils/syncStatus';
import { SectionSyncBanner, syncInputClass, syncLabelClass } from './SyncIndicator';

interface CurvesViewProps {
  curves: CurveConfig[];
  pads: PadConfig[];
  pedal: PedalConfig;
  maxInputs: number;
  activeHit?: ActiveHit | null;
  syncSnapshot: ModuleSyncSnapshot;
  onUpdateCurve: (curveIdx: number, points: number[]) => void;
  onCopyCurveToTargets: (sourceCurveIdx: number, targetCurveIndices: number[]) => void;
  onRevertCurveToModule: (curveIdx: number) => void;
  onGetCurveSysex: (curveIdx: number) => void;
  onSendCurveSysex: (curveIdx: number, points: number[]) => void;
  onGetAllCurvesSysex: () => void;
  onSendAllCurvesSysex: () => void;
  onDownloadTextFile: (content: string, filename: string, notice: string) => void;
  onOpenPartialConfig: (mode: 'import' | 'export', initialFile?: File) => void;
  onJumpToPadPair?: (pairIndex: number) => void;
  onJumpToPedal?: () => void;
  onNotice?: (text: string, isError?: boolean) => void;
}

export const CurvesView: React.FC<CurvesViewProps> = ({
  curves,
  pads,
  pedal,
  maxInputs,
  activeHit = null,
  syncSnapshot,
  onUpdateCurve,
  onCopyCurveToTargets,
  onRevertCurveToModule,
  onGetCurveSysex,
  onSendCurveSysex,
  onGetAllCurvesSysex,
  onSendAllCurvesSysex,
  onDownloadTextFile,
  onOpenPartialConfig,
  onJumpToPadPair,
  onJumpToPedal,
  onNotice,
}) => {
  const [selectedCurveId, setSelectedCurveId] = useState<number>(0);
  const [compareCurveId, setCompareCurveId] = useState<number | null>(null);
  const [draggingPointIdx, setDraggingPointIdx] = useState<number | null>(null);
  const [testInputForce, setTestInputForce] = useState<number>(72);
  const [copyPanelOpen, setCopyPanelOpen] = useState<boolean>(false);
  const [copyTargets, setCopyTargets] = useState<number[]>([]);
  const svgRef = useRef<SVGSVGElement>(null);
  const mdvInputRef = useRef<HTMLInputElement>(null);
  const bankInputRef = useRef<HTMLInputElement>(null);

  const activeCurve = curves[selectedCurveId] || curves[0];
  const snapCurve = syncSnapshot.curves[selectedCurveId];
  const activeSummary = getCurveSyncSummary(activeCurve, snapCurve);
  const activeMeta = MD_CURVES_LIST[selectedCurveId] || MD_CURVES_LIST[0];
  const points = activeCurve?.points || activeMeta.defaultPoints;
  const compareCurve =
    compareCurveId !== null && compareCurveId !== selectedCurveId
      ? curves[compareCurveId]
      : null;

  const totalModifiedCurves = curves.filter(
    (c, idx) => getCurveSyncSummary(c, syncSnapshot.curves[idx]).state === 'modified'
  ).length;

  // Determine which active pads & pedal currently use each curve
  const curveUsageMap = useMemo(() => {
    const activeCount = Math.min(pads.length, Math.max(17, maxInputs - 1));
    const map: Record<number, { padId: number; pairIdx: number; label: string }[]> = {};
    for (let c = 0; c < 16; c++) map[c] = [];
    for (let i = 0; i < activeCount; i++) {
      const p = pads[i];
      if (!p || p.disabled) continue;
      const pairIdx = p.id <= 1 ? 0 : Math.floor(p.id / 2);
      if (map[p.curve]) {
        map[p.curve].push({
          padId: p.id,
          pairIdx,
          label: p.name,
        });
      }
    }
    return map;
  }, [maxInputs, pads]);

  const activeUsers = curveUsageMap[selectedCurveId] || [];
  const usedByPedal = pedal.curve === selectedCurveId;
  const usedByPedalChick = pedal.chickCurve === selectedCurveId;

  const liveHitOnThisCurve = useMemo(() => {
    if (!activeHit || Date.now() - activeHit.timestamp > 2500) return null;
    const hitPad = pads[activeHit.padId - 1];
    if (!hitPad || hitPad.curve !== selectedCurveId) return null;
    return {
      padName: hitPad.name,
      velocity: activeHit.velocity,
    };
  }, [activeHit, pads, selectedCurveId]);

  const padLeft = 44;
  const padRight = 22;
  const padTop = 20;
  const padBottom = 38;
  const width = 620;
  const height = 380;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const pointToSvg = (idx: number, val: number) => ({
    x: padLeft + (idx / 8) * plotW,
    y: padTop + (1 - val / 255) * plotH,
  });

  const evaluateCurveMidi = (forcePct: number) => {
    const scaled = (forcePct / 100) * 8;
    const i0 = Math.min(7, Math.max(0, Math.floor(scaled)));
    const frac = scaled - i0;
    const val255 = points[i0] + (points[i0 + 1] - points[i0]) * frac;
    return Math.max(1, Math.min(127, Math.round((val255 / 255) * 127)));
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (draggingPointIdx === null || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const relY = ((e.clientY - rect.top) / rect.height) * height;
    const norm = 1 - (relY - padTop) / plotH;
    const val = Math.max(2, Math.min(255, Math.round(norm * 255)));
    const next = [...points];
    next[draggingPointIdx] = val;
    onUpdateCurve(selectedCurveId, next);
  };

  const applyShapeTransform = (shapeKey: string) => {
    if (shapeKey === 'default') {
      onUpdateCurve(selectedCurveId, [...activeMeta.defaultPoints]);
      return;
    }
    if (shapeKey === 'boost') {
      onUpdateCurve(
        selectedCurveId,
        points.map((p, idx) => (idx === 8 ? 255 : Math.min(255, Math.round(p * 1.15 + 10))))
      );
      return;
    }
    if (shapeKey === 'tame') {
      onUpdateCurve(
        selectedCurveId,
        points.map((p, idx) => (idx === 0 ? 2 : Math.max(2, Math.round(p * 0.85))))
      );
      return;
    }
    if (shapeKey === 'smooth') {
      // Smooth interior nodes and enforce monotonic non-decreasing progression
      const smoothed = points.map((p, i) => {
        if (i === 0 || i === 8) return p;
        return Math.round((points[i - 1] + p * 2 + points[i + 1]) / 4);
      });
      for (let i = 1; i < smoothed.length; i++) {
        if (smoothed[i] < smoothed[i - 1]) smoothed[i] = smoothed[i - 1];
      }
      onUpdateCurve(
        selectedCurveId,
        smoothed.map((v) => Math.max(2, Math.min(255, v)))
      );
      return;
    }
    if (shapeKey.startsWith('factory:')) {
      const idx = Number(shapeKey.slice('factory:'.length));
      const tpl = MD_CURVES_LIST[idx];
      if (tpl) {
        onUpdateCurve(selectedCurveId, [...tpl.defaultPoints]);
      }
    }
  };

  const handleSaveCurveMdv = () => {
    const slug = activeCurve.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    onDownloadTextFile(
      serializeCurveMdv(activeCurve),
      `${slug}.mdv`,
      `Exported Curve ${selectedCurveId + 1} (${activeCurve.name}) as ${slug}.mdv`
    );
  };

  const handleLoadCurveMdvFile = async (file: File) => {
    const text = await file.text();
    const parsed = parseCurveMdv(text, selectedCurveId);
    if (!parsed) {
      onNotice?.(`No valid curve P1–P9 points found in ${file.name}`, true);
      return;
    }
    onUpdateCurve(selectedCurveId, parsed.points);
    onNotice?.(
      `Loaded curve from ${file.name} into Curve ${selectedCurveId + 1} (${activeCurve.name})`
    );
  };

  const handleExportAllCurves = () => {
    const dummyConfig = {
      curves,
      pads: [],
      thirdZones: [],
      positionals: [],
      global: {
        lcdContrast: 48,
        maxInputs: maxInputs,
        customPadNames: false,
        customConfigNames: false,
        midi2ForSysex: false,
        globalMidiChannel: 10,
        configName: '',
        activeSlot: 1,
        maxConfigCount: 4,
      },
      misc: {
        noteOff: 20,
        latency: 40,
        pressroll: 0,
        octaveShift: 2,
        noiseFilter: 5,
        allGainsLow: false,
        bigVuMeter: false,
        bigVuSplit: false,
        quickAccess: false,
        altFalseTrSupp: false,
        inputsPriority: false,
        midiThru: false,
        sendTriggeredIn: false,
        altNoteChoking: false,
      },
      pedal,
      kitName: 'curves-bank',
      chainId: 0,
      version: '',
      mcuTypeId: 0,
      customNames: [],
    };
    const { text } = serializePartialMds(dummyConfig, {
      global: false,
      misc: false,
      pedal: false,
      pads: false,
      selectedPairIndices: [],
      curves: true,
      selectedCurveIndices: Array.from({ length: 16 }, (_, i) => i),
      customNames: false,
    });
    onDownloadTextFile(text, 'megadrum-16-curves.mds', 'Exported all 16 curves to megadrum-16-curves.mds');
  };

  const toggleCopyTarget = (idx: number) => {
    setCopyTargets((prev) =>
      prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx].sort((a, b) => a - b)
    );
  };

  const handleApplyCopyTargets = () => {
    if (copyTargets.length === 0) return;
    onCopyCurveToTargets(selectedCurveId, copyTargets);
    setCopyTargets([]);
    setCopyPanelOpen(false);
  };

  const testSvgPos = (() => {
    const x = padLeft + (testInputForce / 100) * plotW;
    const outVel = evaluateCurveMidi(testInputForce);
    const y = padTop + (1 - outVel / 127) * plotH;
    return { x, y, outVel };
  })();

  return (
    <main className="flex-1 overflow-y-auto p-5 lg:p-6">
      <input
        ref={mdvInputRef}
        type="file"
        accept=".mdv,.mds,.json,.txt"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            void handleLoadCurveMdvFile(f);
            e.target.value = '';
          }
        }}
      />
      <input
        ref={bankInputRef}
        type="file"
        accept=".mds,.syx,.json,.mdv,.txt"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            onOpenPartialConfig('import', f);
            e.target.value = '';
          }
        }}
      />

      <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-[276px_1fr] gap-6">
        {/* Left List: All 16 Editable MegaDrum Curves */}
        <aside className="border border-[var(--md-border)] rounded-lg bg-[var(--md-panel)] overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-[var(--md-border)] flex items-center justify-between gap-2">
            <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-white">
              16 Curves
            </h2>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onGetAllCurvesSysex}
                title="Get All 16 Curves from MegaDrum"
                className="px-2 py-1 text-[11px] font-medium rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)] whitespace-nowrap"
              >
                Get All
              </button>
              <button
                type="button"
                onClick={onSendAllCurvesSysex}
                title="Send All 16 Curves to MegaDrum"
                className={`px-2 py-1 text-[11px] font-medium rounded border whitespace-nowrap tabular-nums transition-colors ${
                  totalModifiedCurves > 0
                    ? 'border-amber-600 bg-amber-600 hover:bg-amber-700 text-white'
                    : 'border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)]'
                }`}
              >
                {totalModifiedCurves > 0 ? `Send (${totalModifiedCurves})` : 'Send All'}
              </button>
            </div>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800/70 overflow-y-auto max-h-[540px] flex-1">
            {curves.map((c) => {
              const active = selectedCurveId === c.id;
              const sum = getCurveSyncSummary(c, syncSnapshot.curves[c.id]);
              const usageCount =
                (curveUsageMap[c.id]?.length ?? 0) +
                (pedal.curve === c.id || pedal.chickCurve === c.id ? 1 : 0);
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedCurveId(c.id)}
                  className={`w-full px-4 py-2 text-left flex items-center justify-between gap-2 transition-colors ${
                    active
                      ? 'bg-blue-50/80 dark:bg-blue-950/40 text-slate-900 dark:text-white'
                      : 'hover:bg-slate-50 dark:hover:bg-[#151B27] text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium truncate">{c.name}</div>
                    {usageCount > 0 && (
                      <div className="text-[10px] text-slate-400 dark:text-slate-500 font-mono tabular-nums">
                        {usageCount} assigned
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {sum.state === 'modified' && (
                      <span className="text-[11px] font-mono tabular-nums text-amber-700 dark:text-amber-400">
                        {sum.diffCount} diff
                      </span>
                    )}
                    {sum.state === 'unknown' && (
                      <span className="text-[11px] font-mono text-sky-600/80 dark:text-sky-400/80">
                        ?
                      </span>
                    )}
                    {sum.state === 'in_sync' && (
                      <span className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400">
                        Sync
                      </span>
                    )}
                    <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                      #{String(c.id + 1).padStart(2, '0')}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Bank Export / Import Footer */}
          <div className="px-3 py-2.5 border-t border-[var(--md-border)] bg-[var(--md-inset)] flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleExportAllCurves}
              title="Export all 16 velocity curves into a partial .mds bank file"
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-2 py-1 text-[11px] font-medium rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)] whitespace-nowrap"
            >
              <Download className="w-3 h-3" />
              Export 16
            </button>
            <button
              type="button"
              onClick={() => bankInputRef.current?.click()}
              title="Import curves selectively from a .mds, .syx, or .mdv file"
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-2 py-1 text-[11px] font-medium rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)] whitespace-nowrap"
            >
              <FolderOpen className="w-3 h-3" />
              Import...
            </button>
          </div>
        </aside>

        {/* Right Canvas: Interactive Curve Graph + File & Copy Workflows */}
        <section className="border border-[var(--md-border)] rounded-lg bg-[var(--md-panel)] p-5 space-y-4">
          {/* Tier 1: Curve Title + Hardware Sync & .mdv File I/O */}
          <div className="space-y-2.5 border-b border-[var(--md-border)] pb-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h1 className="text-sm font-display font-semibold text-slate-900 dark:text-white truncate">
                  Curve {selectedCurveId + 1}: {activeCurve.name}
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {activeMeta.description} · Drag nodes P1–P9 vertically or edit numeric values (2–255)
                </p>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => mdvInputRef.current?.click()}
                  title="Load a single curve (.mdv or .mds) into this curve slot"
                  className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)] whitespace-nowrap shrink-0"
                >
                  <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                  Load .mdv
                </button>
                <button
                  type="button"
                  onClick={handleSaveCurveMdv}
                  title="Save this curve as an MDMFX-compatible .mdv file"
                  className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)] whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  Save .mdv
                </button>
                <button
                  type="button"
                  onClick={() => onGetCurveSysex(selectedCurveId)}
                  className="inline-flex items-center justify-center gap-1.5 w-[96px] py-1.5 text-xs font-medium rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)] whitespace-nowrap shrink-0"
                >
                  <ArrowDownToLine className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                  Get Curve
                </button>
                <button
                  type="button"
                  onClick={() => onSendCurveSysex(selectedCurveId, points)}
                  className={`inline-flex items-center justify-center gap-1.5 w-[122px] py-1.5 text-xs rounded border whitespace-nowrap shrink-0 tabular-nums transition-colors ${
                    activeSummary.state === 'modified'
                      ? 'font-semibold border-amber-600 bg-amber-600 hover:bg-amber-700 text-white'
                      : 'font-medium border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)]'
                  }`}
                >
                  <ArrowUpFromLine
                    className={`w-3.5 h-3.5 shrink-0 ${
                      activeSummary.state === 'modified'
                        ? 'text-white'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  />
                  {activeSummary.state === 'modified'
                    ? `Send Curve (${activeSummary.diffCount})`
                    : 'Send Curve'}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 min-h-5">
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-blue-600 inline-block" /> Active Curve
                </span>
                {activeSummary.state === 'modified' && snapCurve && (
                  <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-400">
                    <span className="w-3 border-t-2 border-dashed border-amber-600 inline-block" />{' '}
                    MegaDrum Snapshot
                  </span>
                )}
                {compareCurve && (
                  <span className="inline-flex items-center gap-1.5 text-purple-600 dark:text-purple-400">
                    <span className="w-3 border-t-2 border-dashed border-purple-500 inline-block" />{' '}
                    Compare: {compareCurve.name}
                  </span>
                )}
              </div>
              <SectionSyncBanner
                state={activeSummary.state}
                diffCount={activeSummary.diffCount}
                unknownLabel="Not synced · Click Get Curve to compare"
                onRevert={snapCurve ? () => onRevertCurveToModule(selectedCurveId) : undefined}
              />
            </div>

            {/* Tier 2: Curve Shaping, Reference Overlay & Copy To Slots */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  aria-label="Apply curve shape preset"
                  value=""
                  onChange={(e) => {
                    if (e.target.value) applyShapeTransform(e.target.value);
                  }}
                  className="px-2 py-1 text-xs rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200"
                >
                  <option value="">Apply Shape...</option>
                  <optgroup label="Quick Transforms">
                    <option value="default">Factory Default ({activeMeta.name})</option>
                    <option value="smooth">Smooth &amp; Enforce Monotonic</option>
                    <option value="boost">Boost Low Sensitivity (+15%)</option>
                    <option value="tame">Tame Hot Pad (-15%)</option>
                  </optgroup>
                  <optgroup label="Built-in Curve Templates">
                    {MD_CURVES_LIST.slice(0, 12).map((tpl) => (
                      <option key={tpl.id} value={`factory:${tpl.id}`}>
                        {tpl.name} — {tpl.description}
                      </option>
                    ))}
                  </optgroup>
                </select>

                <button
                  type="button"
                  onClick={() => applyShapeTransform('boost')}
                  className="px-2 py-1 text-xs font-medium rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] hover:bg-[var(--md-hover)] text-slate-700 dark:text-slate-200 whitespace-nowrap"
                >
                  Boost Low
                </button>
                <button
                  type="button"
                  onClick={() => applyShapeTransform('tame')}
                  className="px-2 py-1 text-xs font-medium rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] hover:bg-[var(--md-hover)] text-slate-700 dark:text-slate-200 whitespace-nowrap"
                >
                  Tame
                </button>
                <button
                  type="button"
                  onClick={() => applyShapeTransform('default')}
                  className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] hover:bg-[var(--md-hover)] text-slate-700 dark:text-slate-200 whitespace-nowrap"
                >
                  <RotateCcw className="w-3 h-3" /> Default
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  aria-label="Compare against reference curve"
                  value={compareCurveId === null ? '' : String(compareCurveId)}
                  onChange={(e) =>
                    setCompareCurveId(e.target.value === '' ? null : Number(e.target.value))
                  }
                  className="px-2 py-1 text-xs rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200"
                >
                  <option value="">Compare: Off</option>
                  {curves
                    .filter((c) => c.id !== selectedCurveId)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        Compare: #{c.id + 1} {c.name}
                      </option>
                    ))}
                </select>

                <button
                  type="button"
                  onClick={() => {
                    setCopyPanelOpen((v) => !v);
                    setCopyTargets([]);
                  }}
                  aria-pressed={copyPanelOpen}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap ${
                    copyPanelOpen
                      ? 'border-blue-600 bg-blue-600 text-white'
                      : 'border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)]'
                  }`}
                >
                  <Copy className="w-3.5 h-3.5" />
                  Copy To...
                </button>
              </div>
            </div>
          </div>

          {/* Inline Copy Curve To Other Slots Drawer */}
          {copyPanelOpen && (
            <div className="p-3.5 rounded-lg border border-blue-500/40 bg-blue-50/40 dark:bg-blue-950/20 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-900 dark:text-white">
                  Copy <strong>Curve {selectedCurveId + 1} ({activeCurve.name})</strong> points to target curve slots:
                </span>
                <div className="flex items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() =>
                      setCopyTargets([12, 13, 14, 15].filter((i) => i !== selectedCurveId))
                    }
                    className="text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    Custom 1–4
                  </button>
                  <button
                    type="button"
                    onClick={() => setCopyTargets([])}
                    className="text-slate-500 hover:underline"
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    onClick={() => setCopyPanelOpen(false)}
                    aria-label="Close copy panel"
                    className="p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5">
                {curves.map((c) => {
                  const isSelf = c.id === selectedCurveId;
                  const checked = copyTargets.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      disabled={isSelf}
                      onClick={() => toggleCopyTarget(c.id)}
                      className={`px-2 py-1 rounded border text-[11px] truncate transition-colors ${
                        isSelf
                          ? 'opacity-35 border-[var(--md-border)] bg-[var(--md-inset)] cursor-not-allowed'
                          : checked
                          ? 'border-blue-600 bg-blue-600 text-white font-medium'
                          : 'border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)]'
                      }`}
                    >
                      {c.name}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={copyTargets.length === 0}
                  onClick={handleApplyCopyTargets}
                  className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <Check className="w-3.5 h-3.5" />
                  Copy to {copyTargets.length} Slot{copyTargets.length === 1 ? '' : 's'}
                </button>
              </div>
            </div>
          )}

          {/* SVG Curve Canvas */}
          <div className="border border-[var(--md-border)] rounded-md bg-[var(--md-inset)] p-2">
            <svg
              ref={svgRef}
              viewBox={`0 0 ${width} ${height}`}
              onPointerMove={handlePointerMove}
              onPointerUp={() => setDraggingPointIdx(null)}
              onPointerLeave={() => setDraggingPointIdx(null)}
              className="w-full h-72 sm:h-80 select-none touch-none"
            >
              {[0, 32, 64, 96, 127].map((vel) => {
                const y = padTop + (1 - vel / 127) * plotH;
                return (
                  <g key={vel}>
                    <line
                      x1={padLeft}
                      y1={y}
                      x2={padLeft + plotW}
                      y2={y}
                      stroke="currentColor"
                      className="text-slate-200 dark:text-slate-800"
                      strokeWidth="1"
                    />
                    <text
                      x={padLeft - 8}
                      y={y + 3}
                      textAnchor="end"
                      className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
                    >
                      {vel}
                    </text>
                  </g>
                );
              })}

              {points.map((_, idx) => {
                const x = padLeft + (idx / 8) * plotW;
                return (
                  <g key={idx}>
                    <line
                      x1={x}
                      y1={padTop}
                      x2={x}
                      y2={padTop + plotH}
                      stroke="currentColor"
                      className="text-slate-200 dark:text-slate-800"
                      strokeWidth="1"
                    />
                    <text
                      x={x}
                      y={padTop + plotH + 18}
                      textAnchor="middle"
                      className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
                    >
                      P{idx + 1}
                    </text>
                  </g>
                );
              })}

              <line
                x1={padLeft}
                y1={padTop + plotH}
                x2={padLeft + plotW}
                y2={padTop}
                stroke="currentColor"
                className="text-slate-300 dark:text-slate-700"
                strokeDasharray="4 4"
                strokeWidth="1"
              />

              {/* Reference comparison curve */}
              {compareCurve && (
                <polyline
                  fill="none"
                  stroke="#9333ea"
                  strokeWidth="1.8"
                  strokeDasharray="4 3"
                  strokeLinejoin="round"
                  opacity="0.85"
                  points={compareCurve.points
                    .map((val, idx) => {
                      const { x, y } = pointToSvg(idx, val);
                      return `${x.toFixed(1)},${y.toFixed(1)}`;
                    })
                    .join(' ')}
                />
              )}

              {/* MegaDrum module snapshot ghost curve when modified */}
              {snapCurve && activeSummary.state === 'modified' && (
                <polyline
                  fill="none"
                  stroke="#d97706"
                  strokeWidth="2"
                  strokeDasharray="5 4"
                  strokeLinejoin="round"
                  points={snapCurve.points
                    .map((val, idx) => {
                      const { x, y } = pointToSvg(idx, val);
                      return `${x.toFixed(1)},${y.toFixed(1)}`;
                    })
                    .join(' ')}
                />
              )}

              {/* Active curve */}
              <polyline
                fill="none"
                stroke="#2563eb"
                strokeWidth="2.5"
                strokeLinejoin="round"
                points={points
                  .map((val, idx) => {
                    const { x, y } = pointToSvg(idx, val);
                    return `${x.toFixed(1)},${y.toFixed(1)}`;
                  })
                  .join(' ')}
              />

              {/* Live strike horizontal output marker when a pad using this curve is hit */}
              {liveHitOnThisCurve && (() => {
                const hitY = padTop + (1 - liveHitOnThisCurve.velocity / 127) * plotH;
                return (
                  <g>
                    <line
                      x1={padLeft}
                      y1={hitY}
                      x2={padLeft + plotW}
                      y2={hitY}
                      stroke="#f59e0b"
                      strokeWidth="1.5"
                      strokeDasharray="3 3"
                    />
                    <text
                      x={padLeft + plotW - 4}
                      y={Math.max(padTop + 11, hitY - 5)}
                      textAnchor="end"
                      className="fill-amber-600 dark:fill-amber-400 text-[10px] font-mono font-semibold"
                    >
                      {liveHitOnThisCurve.padName}: Vel {liveHitOnThisCurve.velocity}
                    </text>
                  </g>
                );
              })()}

              {/* Strike Force Simulator crosshair */}
              <line
                x1={testSvgPos.x}
                y1={padTop}
                x2={testSvgPos.x}
                y2={padTop + plotH}
                stroke="#16a34a"
                strokeWidth="1"
                strokeDasharray="2 2"
              />
              <circle
                cx={testSvgPos.x}
                cy={testSvgPos.y}
                r="5"
                className="fill-emerald-500 stroke-white dark:stroke-slate-900"
                strokeWidth="1.5"
              />

              {/* Draggable P1..P9 handles */}
              {points.map((val, idx) => {
                const { x, y } = pointToSvg(idx, val);
                const ptSync = getCurvePointSync(points, snapCurve, idx);
                return (
                  <g
                    key={idx}
                    onPointerDown={(e) => {
                      e.currentTarget.setPointerCapture(e.pointerId);
                      setDraggingPointIdx(idx);
                    }}
                    className="cursor-ns-resize"
                  >
                    <circle
                      cx={x}
                      cy={y}
                      r={draggingPointIdx === idx ? 7 : 5.5}
                      className={`${
                        ptSync.state === 'modified' ? 'fill-amber-600' : 'fill-blue-600'
                      } stroke-white dark:stroke-[#0B0E14]`}
                      strokeWidth="2"
                    />
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Numeric P1-P9 inputs */}
          <div className="grid grid-cols-3 sm:grid-cols-9 gap-2">
            {points.map((val, idx) => {
              const ptSync = getCurvePointSync(points, snapCurve, idx);
              return (
                <div key={idx} className="space-y-1">
                  <div className="flex items-center justify-between px-0.5">
                    <label className={`text-[11px] font-mono ${syncLabelClass(ptSync.state)}`}>
                      P{idx + 1}
                    </label>
                    {ptSync.state === 'modified' && ptSync.moduleValue !== undefined && (
                      <button
                        type="button"
                        onClick={() => {
                          const next = [...points];
                          next[idx] = ptSync.moduleValue!;
                          onUpdateCurve(selectedCurveId, next);
                        }}
                        title={`Revert P${idx + 1} to MegaDrum value (${ptSync.moduleValue})`}
                        className="text-[10px] font-mono tabular-nums text-amber-700 dark:text-amber-400 hover:underline"
                      >
                        {ptSync.moduleValue}
                      </button>
                    )}
                  </div>
                  <input
                    type="number"
                    min={2}
                    max={255}
                    value={val}
                    onChange={(e) => {
                      const next = [...points];
                      next[idx] = Math.max(2, Math.min(255, Number(e.target.value) || 2));
                      onUpdateCurve(selectedCurveId, next);
                    }}
                    className={`w-full px-1 py-1 text-center text-xs font-mono tabular-nums bg-slate-50 dark:bg-[#0E121A] border rounded ${syncInputClass(
                      ptSync.state
                    )}`}
                  />
                </div>
              );
            })}
          </div>

          {/* Strike Force Simulator */}
          <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-[var(--md-border)]">
            <div className="flex items-center gap-3 flex-1 min-w-[220px]">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400 whitespace-nowrap">
                Simulate Strike Force
              </span>
              <input
                type="range"
                min={0}
                max={100}
                value={testInputForce}
                onChange={(e) => setTestInputForce(Number(e.target.value))}
                className="flex-1 h-1.5 bg-slate-200 dark:bg-slate-800 rounded-lg cursor-pointer"
              />
            </div>
            <div className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
              Input {testInputForce}% → Output MIDI Velocity{' '}
              <strong className="text-emerald-600 dark:text-emerald-400">
                {testSvgPos.outVel}
              </strong>
            </div>
          </div>

          {/* Assigned Pads & Pedal Readout */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-2 border-t border-[var(--md-border)] text-xs text-slate-500 dark:text-slate-400">
            <span className="font-medium text-slate-600 dark:text-slate-300">Used by:</span>
            {activeUsers.length === 0 && !usedByPedal && !usedByPedalChick ? (
              <span>No active pads or pedal assigned to this curve yet.</span>
            ) : (
              <>
                {activeUsers.map((u, idx) => (
                  <React.Fragment key={u.padId}>
                    {idx > 0 && <span aria-hidden="true">·</span>}
                    {onJumpToPadPair ? (
                      <button
                        type="button"
                        onClick={() => onJumpToPadPair(u.pairIdx)}
                        className="inline-flex items-center gap-0.5 text-blue-600 dark:text-blue-400 hover:underline"
                      >
                        <span>{u.label}</span>
                        <ArrowRight className="w-2.5 h-2.5" />
                      </button>
                    ) : (
                      <span>{u.label}</span>
                    )}
                  </React.Fragment>
                ))}
                {(usedByPedal || usedByPedalChick) && (
                  <>
                    {activeUsers.length > 0 && <span aria-hidden="true">·</span>}
                    {onJumpToPedal ? (
                      <button
                        type="button"
                        onClick={onJumpToPedal}
                        className="inline-flex items-center gap-0.5 text-indigo-600 dark:text-indigo-400 hover:underline"
                      >
                        <span>
                          Hi-Hat Pedal ({usedByPedal && usedByPedalChick ? 'CC & Chick' : usedByPedal ? 'CC' : 'Chick'})
                        </span>
                        <ArrowRight className="w-2.5 h-2.5" />
                      </button>
                    ) : (
                      <span>Hi-Hat Pedal</span>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        </section>
      </div>
    </main>
  );
};
