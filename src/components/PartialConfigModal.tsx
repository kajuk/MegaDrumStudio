import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  FileCode2,
  FolderOpen,
  Layers,
  Upload,
  X,
} from 'lucide-react';
import { MegaDrumConfig } from '../types/megadrum';
import {
  applySelectiveConfigMerge,
  getPairPadIds,
  InspectedConfigFile,
  inspectUploadedConfigFile,
  PartialConfigSelection,
  serializeCurveMdv,
  serializePadOrPairMdp,
  serializePartialMds,
} from '../utils/partialConfig';

export type PartialConfigModalMode = 'import' | 'export';

interface PartialConfigModalProps {
  open: boolean;
  initialMode?: PartialConfigModalMode;
  initialFile?: File | null;
  config: MegaDrumConfig;
  selectedPairIndex: number;
  selectedCurveIndex?: number;
  onDismiss: () => void;
  onApplyImport: (
    nextConfig: MegaDrumConfig,
    liveBlocks: string[],
    summary: string
  ) => void;
  onDownloadTextFile: (content: string, filename: string, notice: string) => void;
}

export const PartialConfigModal: React.FC<PartialConfigModalProps> = ({
  open,
  initialMode = 'import',
  initialFile = null,
  config,
  selectedPairIndex,
  selectedCurveIndex = 0,
  onDismiss,
  onApplyImport,
  onDownloadTextFile,
}) => {
  const [mode, setMode] = useState<PartialConfigModalMode>(initialMode);
  const [inspected, setInspected] = useState<InspectedConfigFile | null>(null);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [isInspecting, setIsInspecting] = useState(false);

  // Selective Import state
  const [importSelection, setImportSelection] = useState<PartialConfigSelection>({
    global: false,
    misc: false,
    pedal: false,
    pads: false,
    selectedPairIndices: [],
    curves: false,
    selectedCurveIndices: [],
    customNames: false,
  });
  const [preservePadNotes, setPreservePadNotes] = useState<boolean>(true);
  const [mdpTargetPair, setMdpTargetPair] = useState<number>(selectedPairIndex);
  const [mdpIncludePos, setMdpIncludePos] = useState<boolean>(true);
  const [mdpInclude3rd, setMdpInclude3rd] = useState<boolean>(true);
  const [mdvTargetCurve, setMdvTargetCurve] = useState<number>(selectedCurveIndex);

  // Selective Export state
  const pairCount = Math.max(1, Math.floor(config.global.maxInputs / 2));
  const allPairIndices = useMemo(
    () => Array.from({ length: pairCount }, (_, i) => i),
    [pairCount]
  );
  const allCurveIndices = useMemo(() => Array.from({ length: 16 }, (_, i) => i), []);

  const [exportSelection, setExportSelection] = useState<PartialConfigSelection>({
    global: false,
    misc: false,
    pedal: true,
    pads: true,
    selectedPairIndices: [selectedPairIndex],
    curves: false,
    selectedCurveIndices: allCurveIndices,
    customNames: false,
  });

  const fileInputRef = useRef<HTMLInputElement>(null);

  const pairLabels = useMemo(() => {
    return allPairIndices.map((p) => {
      if (p === 0) {
        return {
          pairIdx: 0,
          jack: 'In 01',
          name: config.pads[0]?.name.replace(/\s+(Head|Bow)$/i, '') || 'Kick',
        };
      }
      const left = config.pads[p * 2 - 1];
      const right = config.pads[p * 2];
      return {
        pairIdx: p,
        jack: `In ${String(left?.id ?? p * 2).padStart(2, '0')}+${String(
          right?.id ?? p * 2 + 1
        ).padStart(2, '0')}`,
        name: left?.name.replace(/\s+(Head|Bow)$/i, '') || `Pair ${p}`,
      };
    });
  }, [allPairIndices, config.pads]);

  const handleFileInspect = async (file: File) => {
    setInspectError(null);
    setIsInspecting(true);
    try {
      const res = await inspectUploadedConfigFile(file, config);
      const anyDetected =
        res.detectedSections.global ||
        res.detectedSections.misc ||
        res.detectedSections.pedal ||
        res.detectedSections.pads ||
        res.detectedSections.curves ||
        res.detectedSections.customNames;

      if (!anyDetected) {
        setInspected(null);
        setInspectError(`No recognizable MegaDrum parameters were found in "${file.name}".`);
      } else {
        setInspected(res);
        setImportSelection({
          global: res.detectedSections.global,
          misc: res.detectedSections.misc,
          pedal: res.detectedSections.pedal,
          pads: res.detectedSections.pads,
          selectedPairIndices: res.detectedPairIndices,
          curves: res.detectedSections.curves,
          selectedCurveIndices: res.detectedCurveIndices,
          customNames: res.detectedSections.customNames,
        });
        if (res.mdvParsed?.sourceCurveIndex !== null && res.mdvParsed?.sourceCurveIndex !== undefined) {
          setMdvTargetCurve(res.mdvParsed.sourceCurveIndex);
        }
      }
    } catch (err) {
      setInspected(null);
      setInspectError(err instanceof Error ? err.message : 'Failed to parse file.');
    } finally {
      setIsInspecting(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    setMdpTargetPair(selectedPairIndex);
    setMdvTargetCurve(selectedCurveIndex);
    setInspectError(null);
    if (initialFile) {
      setMode('import');
      void handleFileInspect(initialFile);
    } else if (initialMode === 'export') {
      setExportSelection((prev) => ({
        ...prev,
        selectedPairIndices:
          prev.selectedPairIndices.length > 0 ? prev.selectedPairIndices : [selectedPairIndex],
      }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialMode, initialFile, selectedPairIndex, selectedCurveIndex]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDismiss();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onDismiss]);

  if (!open) return null;

  const toggleIndex = (list: number[], idx: number) =>
    list.includes(idx) ? list.filter((i) => i !== idx) : [...list, idx].sort((a, b) => a - b);

  const canConfirmImport = (() => {
    if (!inspected) return false;
    if (inspected.format === 'mdp') return Boolean(inspected.mdpParsed);
    if (inspected.format === 'mdv') return Boolean(inspected.mdvParsed);
    return (
      (importSelection.global && inspected.detectedSections.global) ||
      (importSelection.misc && inspected.detectedSections.misc) ||
      (importSelection.pedal && inspected.detectedSections.pedal) ||
      (importSelection.pads &&
        inspected.detectedSections.pads &&
        importSelection.selectedPairIndices.length > 0) ||
      (importSelection.curves &&
        inspected.detectedSections.curves &&
        importSelection.selectedCurveIndices.length > 0) ||
      (importSelection.customNames && inspected.detectedSections.customNames)
    );
  })();

  const handleConfirmImport = () => {
    if (!inspected || !canConfirmImport) return;
    const { nextConfig, liveBlocks, summary } = applySelectiveConfigMerge(
      config,
      inspected,
      importSelection,
      {
        preservePadNotesAndChannel: preservePadNotes,
        targetPairIndex: mdpTargetPair,
        targetCurveIndex: mdvTargetCurve,
        mdpIncludePositional: mdpIncludePos,
        mdpIncludeThirdZone: mdpInclude3rd,
      }
    );
    onApplyImport(nextConfig, liveBlocks, summary);
    setInspected(null);
    onDismiss();
  };

  const canExport =
    exportSelection.global ||
    exportSelection.misc ||
    exportSelection.pedal ||
    (exportSelection.pads && exportSelection.selectedPairIndices.length > 0) ||
    (exportSelection.curves && exportSelection.selectedCurveIndices.length > 0) ||
    exportSelection.customNames;

  const isSinglePairOnlyExport =
    exportSelection.pads &&
    exportSelection.selectedPairIndices.length === 1 &&
    !exportSelection.global &&
    !exportSelection.misc &&
    !exportSelection.pedal &&
    !exportSelection.curves &&
    !exportSelection.customNames;

  const isSingleCurveOnlyExport =
    exportSelection.curves &&
    exportSelection.selectedCurveIndices.length === 1 &&
    !exportSelection.global &&
    !exportSelection.misc &&
    !exportSelection.pedal &&
    !exportSelection.pads &&
    !exportSelection.customNames;

  const handleExportMdsPartial = () => {
    if (!canExport) return;
    const { text, sectionLabels } = serializePartialMds(config, exportSelection);
    const slug = (config.kitName || 'megadrum').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const filename = `${slug}-partial.mds`;
    onDownloadTextFile(text, filename, `Exported ${filename} (${sectionLabels.join(', ')})`);
    onDismiss();
  };

  const handleExportPortablePreset = () => {
    if (isSinglePairOnlyExport) {
      const pIdx = exportSelection.selectedPairIndices[0];
      const { leftIdx, rightIdx, thirdIdx } = getPairPadIds(pIdx);
      const leftPad = config.pads[leftIdx];
      if (!leftPad) return;
      const rightPad = rightIdx !== null ? config.pads[rightIdx] : undefined;
      const thirdZone = thirdIdx !== null ? config.thirdZones[thirdIdx] : undefined;
      const text = serializePadOrPairMdp(
        leftPad,
        rightPad,
        thirdZone,
        config.positionals[leftIdx],
        rightIdx !== null ? config.positionals[rightIdx] : undefined
      );
      const slug = leftPad.name
        .replace(/\s+(Head|Bow)$/i, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-');
      onDownloadTextFile(text, `${slug || 'pad'}.mdp`, `Exported portable pad preset ${slug}.mdp`);
      onDismiss();
      return;
    }

    if (isSingleCurveOnlyExport) {
      const cIdx = exportSelection.selectedCurveIndices[0];
      const curve = config.curves[cIdx];
      if (!curve) return;
      const text = serializeCurveMdv(curve);
      const slug = curve.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      onDownloadTextFile(text, `${slug}.mdv`, `Exported velocity curve ${slug}.mdv`);
      onDismiss();
    }
  };

  const applyExportQuickPreset = (
    preset: 'full' | 'selected_pair' | 'pedal' | 'curves' | 'pads_all'
  ) => {
    if (preset === 'full') {
      setExportSelection({
        global: true,
        misc: true,
        pedal: true,
        pads: true,
        selectedPairIndices: allPairIndices,
        curves: true,
        selectedCurveIndices: allCurveIndices,
        customNames: true,
      });
    } else if (preset === 'selected_pair') {
      setExportSelection({
        global: false,
        misc: false,
        pedal: false,
        pads: true,
        selectedPairIndices: [selectedPairIndex],
        curves: false,
        selectedCurveIndices: [],
        customNames: false,
      });
    } else if (preset === 'pedal') {
      setExportSelection({
        global: false,
        misc: false,
        pedal: true,
        pads: false,
        selectedPairIndices: [],
        curves: false,
        selectedCurveIndices: [],
        customNames: false,
      });
    } else if (preset === 'curves') {
      setExportSelection({
        global: false,
        misc: false,
        pedal: false,
        pads: false,
        selectedPairIndices: [],
        curves: true,
        selectedCurveIndices: allCurveIndices,
        customNames: false,
      });
    } else if (preset === 'pads_all') {
      setExportSelection({
        global: false,
        misc: false,
        pedal: false,
        pads: true,
        selectedPairIndices: allPairIndices,
        curves: false,
        selectedCurveIndices: [],
        customNames: false,
      });
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Partial Config & Preset File Workflows"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onDismiss();
      }}
    >
      <div className="w-full max-w-3xl max-h-[88vh] flex flex-col rounded-xl border border-[var(--md-border-strong)] bg-[var(--md-panel)] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[var(--md-border)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Layers className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-white truncate">
                Partial Config &amp; Preset Files
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Merge or export specific sections (.mds), portable pad presets (.mdp), and velocity curves (.mdv)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-[var(--md-inset)] border border-[var(--md-border)]">
              <button
                type="button"
                onClick={() => setMode('import')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                  mode === 'import'
                    ? 'bg-[var(--md-panel)] text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Upload className="w-3.5 h-3.5" />
                Selective Import
              </button>
              <button
                type="button"
                onClick={() => setMode('export')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                  mode === 'export'
                    ? 'bg-[var(--md-panel)] text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Download className="w-3.5 h-3.5" />
                Partial Export
              </button>
            </div>

            <button
              type="button"
              onClick={onDismiss}
              aria-label="Close modal"
              className="p-1.5 rounded text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-[var(--md-hover)] transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {mode === 'import' ? (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept=".mds,.mdp,.mdv,.syx,.json,.txt"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    void handleFileInspect(file);
                    e.target.value = '';
                  }
                }}
              />

              {/* File Picker Banner */}
              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-lg border border-dashed border-[var(--md-border-strong)] bg-[var(--md-inset)]">
                <div className="flex items-center gap-2.5 min-w-0">
                  <FileCode2 className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-900 dark:text-white truncate">
                      {inspected
                        ? `${inspected.fileName} (${inspected.format.toUpperCase()})`
                        : 'Select a MegaDrum file to inspect before importing'}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Supports full/partial .mds, pad presets (.mdp), curves (.mdv), .syx dumps, and .json
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-800 dark:text-slate-100 hover:bg-[var(--md-hover)] whitespace-nowrap shrink-0"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  {inspected ? 'Choose Another File' : 'Choose File...'}
                </button>
              </div>

              {isInspecting && (
                <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  Inspecting file contents...
                </div>
              )}

              {inspectError && (
                <div className="p-3 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
                  {inspectError}
                </div>
              )}

              {/* Case 1: Portable Pad / Pair Preset (.mdp) */}
              {inspected && inspected.format === 'mdp' && inspected.mdpParsed && (
                <div className="space-y-4">
                  <div className="p-4 rounded-lg border border-[var(--md-border)] bg-[var(--md-inset)] space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-slate-900 dark:text-white">
                          Portable Pad Preset: {inspected.mdpParsed.sourceName || inspected.fileName}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                          {inspected.mdpParsed.kind === 'pair' ? 'Stereo Pair (Head + Rim)' : 'Single Input'} ·{' '}
                          {inspected.mdpParsed.paramCount} parameters
                          {inspected.mdpParsed.thirdZonePatch ? ' · Includes 3rd Zone' : ''}
                          {inspected.mdpParsed.leftPosPatch ? ' · Includes Positional' : ''}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      <label className="space-y-1">
                        <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                          Load into Target Input / Pair
                        </span>
                        <select
                          value={mdpTargetPair}
                          onChange={(e) => setMdpTargetPair(Number(e.target.value))}
                          className="w-full px-2.5 py-1.5 text-xs rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-900 dark:text-slate-100"
                        >
                          {pairLabels.map((pl) => (
                            <option key={pl.pairIdx} value={pl.pairIdx}>
                              {pl.jack} — {pl.name}
                            </option>
                          ))}
                        </select>
                      </label>

                      <div className="space-y-2 pt-4 sm:pt-5">
                        <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={preservePadNotes}
                            onChange={(e) => setPreservePadNotes(e.target.checked)}
                            className="w-3.5 h-3.5 accent-blue-600 rounded"
                          />
                          <span>Keep target pad&apos;s current MIDI notes &amp; channel</span>
                        </label>
                        {inspected.mdpParsed.leftPosPatch && (
                          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={mdpIncludePos}
                              onChange={(e) => setMdpIncludePos(e.target.checked)}
                              className="w-3.5 h-3.5 accent-blue-600 rounded"
                            />
                            <span>Include Positional Sensing (Lvl / Low / High)</span>
                          </label>
                        )}
                        {inspected.mdpParsed.thirdZonePatch && mdpTargetPair > 0 && (
                          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={mdpInclude3rd}
                              onChange={(e) => setMdpInclude3rd(e.target.checked)}
                              className="w-3.5 h-3.5 accent-blue-600 rounded"
                            />
                            <span>Include 3rd Zone (Bell / Dampened)</span>
                          </label>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Case 2: Single Curve (.mdv) */}
              {inspected && inspected.format === 'mdv' && inspected.mdvParsed && (
                <div className="p-4 rounded-lg border border-[var(--md-border)] bg-[var(--md-inset)] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-semibold text-slate-900 dark:text-white">
                        Velocity Curve File: {inspected.mdvParsed.sourceName || inspected.fileName}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        P1–P9: {inspected.mdvParsed.points.join(', ')}
                      </div>
                    </div>
                    <label className="flex items-center gap-2 text-xs">
                      <span className="text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        Target Curve Slot:
                      </span>
                      <select
                        value={mdvTargetCurve}
                        onChange={(e) => setMdvTargetCurve(Number(e.target.value))}
                        className="px-2.5 py-1.5 text-xs rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-900 dark:text-slate-100"
                      >
                        {config.curves.map((c) => (
                          <option key={c.id} value={c.id}>
                            #{String(c.id + 1).padStart(2, '0')} · {c.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  {/* Mini SVG Curve Preview */}
                  <div className="border border-[var(--md-border)] rounded bg-[var(--md-panel)] p-2">
                    <svg viewBox="0 0 360 110" className="w-full h-24">
                      <line
                        x1="12"
                        y1="98"
                        x2="348"
                        y2="12"
                        stroke="currentColor"
                        className="text-slate-300 dark:text-slate-700"
                        strokeDasharray="4 4"
                        strokeWidth="1"
                      />
                      <polyline
                        fill="none"
                        stroke="#2563eb"
                        strokeWidth="2.2"
                        strokeLinejoin="round"
                        points={inspected.mdvParsed.points
                          .map((pt, i) => {
                            const x = 12 + (i / 8) * 336;
                            const y = 12 + (1 - pt / 255) * 86;
                            return `${x.toFixed(1)},${y.toFixed(1)}`;
                          })
                          .join(' ')}
                      />
                      {inspected.mdvParsed.points.map((pt, i) => {
                        const x = 12 + (i / 8) * 336;
                        const y = 12 + (1 - pt / 255) * 86;
                        return <circle key={i} cx={x} cy={y} r="3" className="fill-blue-600" />;
                      })}
                    </svg>
                  </div>
                </div>
              )}

              {/* Case 3: Multi-section .mds / .syx / .json */}
              {inspected &&
                inspected.format !== 'mdp' &&
                inspected.format !== 'mdv' && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900 dark:text-white">
                        Choose Sections to Merge into Current Kit
                      </span>
                      <div className="flex items-center gap-2 text-[11px]">
                        <button
                          type="button"
                          onClick={() =>
                            setImportSelection({
                              global: inspected.detectedSections.global,
                              misc: inspected.detectedSections.misc,
                              pedal: inspected.detectedSections.pedal,
                              pads: inspected.detectedSections.pads,
                              selectedPairIndices: inspected.detectedPairIndices,
                              curves: inspected.detectedSections.curves,
                              selectedCurveIndices: inspected.detectedCurveIndices,
                              customNames: inspected.detectedSections.customNames,
                            })
                          }
                          className="text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          Select All Present
                        </button>
                        <span className="text-slate-300 dark:text-slate-700">·</span>
                        <button
                          type="button"
                          onClick={() =>
                            setImportSelection({
                              global: inspected.detectedSections.global && inspected.diffCounts.global > 0,
                              misc: inspected.detectedSections.misc && inspected.diffCounts.misc > 0,
                              pedal: inspected.detectedSections.pedal && inspected.diffCounts.pedal > 0,
                              pads: inspected.detectedSections.pads && inspected.diffCounts.pads > 0,
                              selectedPairIndices: inspected.detectedPairIndices.filter(
                                (p) => (inspected.diffCounts.pairDiffs[p] ?? 0) > 0
                              ),
                              curves:
                                inspected.detectedSections.curves && inspected.diffCounts.curves > 0,
                              selectedCurveIndices: inspected.detectedCurveIndices.filter(
                                (c) => (inspected.diffCounts.curveDiffs[c] ?? 0) > 0
                              ),
                              customNames:
                                inspected.detectedSections.customNames &&
                                inspected.diffCounts.customNames > 0,
                            })
                          }
                          className="text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          Only Changed
                        </button>
                        <span className="text-slate-300 dark:text-slate-700">·</span>
                        <button
                          type="button"
                          onClick={() =>
                            setImportSelection({
                              global: false,
                              misc: false,
                              pedal: false,
                              pads: false,
                              selectedPairIndices: [],
                              curves: false,
                              selectedCurveIndices: [],
                              customNames: false,
                            })
                          }
                          className="text-slate-500 hover:underline"
                        >
                          Clear
                        </button>
                      </div>
                    </div>

                    {/* Top-level section grid */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {(
                        [
                          {
                            id: 'global' as const,
                            label: 'Global Misc',
                            desc: 'Inputs count, LCD contrast, MIDI2 SysEx',
                            present: inspected.detectedSections.global,
                            diffs: inspected.diffCounts.global,
                          },
                          {
                            id: 'misc' as const,
                            label: 'Misc Trigger Engine',
                            desc: 'Latency, NoteOff, Noise Filter, TriggeredIn',
                            present: inspected.detectedSections.misc,
                            diffs: inspected.diffCounts.misc,
                          },
                          {
                            id: 'pedal' as const,
                            label: 'Hi-Hat Pedal',
                            desc: 'Pedal levels, curves, chick/splash & zone notes',
                            present: inspected.detectedSections.pedal,
                            diffs: inspected.diffCounts.pedal,
                          },
                          {
                            id: 'customNames' as const,
                            label: 'Custom Pad Names',
                            desc: 'EEPROM custom pad name slots (1–32)',
                            present: inspected.detectedSections.customNames,
                            diffs: inspected.diffCounts.customNames,
                          },
                        ] as const
                      ).map((sec) => (
                        <label
                          key={sec.id}
                          className={`flex items-start gap-2.5 p-3 rounded-lg border transition-colors ${
                            !sec.present
                              ? 'opacity-45 border-[var(--md-border)] bg-[var(--md-inset)] cursor-not-allowed'
                              : importSelection[sec.id]
                              ? 'border-blue-500/60 bg-blue-50/40 dark:bg-blue-950/20 cursor-pointer'
                              : 'border-[var(--md-border)] bg-[var(--md-inset)] hover:border-[var(--md-border-strong)] cursor-pointer'
                          }`}
                        >
                          <input
                            type="checkbox"
                            disabled={!sec.present}
                            checked={importSelection[sec.id] && sec.present}
                            onChange={(e) =>
                              setImportSelection((prev) => ({ ...prev, [sec.id]: e.target.checked }))
                            }
                            className="mt-0.5 w-3.5 h-3.5 accent-blue-600 rounded shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-medium text-slate-900 dark:text-white">
                                {sec.label}
                              </span>
                              <span
                                className={`text-[11px] font-mono tabular-nums ${
                                  !sec.present
                                    ? 'text-slate-400'
                                    : sec.diffs > 0
                                    ? 'text-amber-700 dark:text-amber-400'
                                    : 'text-emerald-600 dark:text-emerald-400'
                                }`}
                              >
                                {!sec.present
                                  ? 'Not in file'
                                  : sec.diffs > 0
                                  ? `${sec.diffs} diff${sec.diffs === 1 ? '' : 's'}`
                                  : 'Identical'}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {sec.desc}
                            </p>
                          </div>
                        </label>
                      ))}
                    </div>

                    {/* Pads & Cymbals Granular Selector */}
                    {inspected.detectedSections.pads && inspected.detectedPairIndices.length > 0 && (
                      <div className="rounded-lg border border-[var(--md-border)] bg-[var(--md-inset)] p-3 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-900 dark:text-white cursor-pointer">
                            <input
                              type="checkbox"
                              checked={importSelection.pads}
                              onChange={(e) =>
                                setImportSelection((prev) => ({
                                  ...prev,
                                  pads: e.target.checked,
                                  selectedPairIndices:
                                    e.target.checked && prev.selectedPairIndices.length === 0
                                      ? inspected.detectedPairIndices
                                      : prev.selectedPairIndices,
                                }))
                              }
                              className="w-3.5 h-3.5 accent-blue-600 rounded"
                            />
                            <span>
                              Pads &amp; Cymbals ({importSelection.selectedPairIndices.length}/
                              {inspected.detectedPairIndices.length} pairs)
                            </span>
                          </label>

                          <div className="flex flex-wrap items-center gap-3 text-[11px]">
                            <label className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={preservePadNotes}
                                onChange={(e) => setPreservePadNotes(e.target.checked)}
                                className="w-3 h-3 accent-blue-600 rounded"
                              />
                              <span>Keep current MIDI notes &amp; channels</span>
                            </label>
                            <button
                              type="button"
                              onClick={() =>
                                setImportSelection((prev) => ({
                                  ...prev,
                                  pads: true,
                                  selectedPairIndices: inspected.detectedPairIndices,
                                }))
                              }
                              className="text-blue-600 dark:text-blue-400 hover:underline"
                            >
                              All
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setImportSelection((prev) => ({
                                  ...prev,
                                  pads: true,
                                  selectedPairIndices: inspected.detectedPairIndices.filter(
                                    (p) => (inspected.diffCounts.pairDiffs[p] ?? 0) > 0
                                  ),
                                }))
                              }
                              className="text-blue-600 dark:text-blue-400 hover:underline"
                            >
                              Changed
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setImportSelection((prev) => ({
                                  ...prev,
                                  selectedPairIndices: [],
                                }))
                              }
                              className="text-slate-500 hover:underline"
                            >
                              None
                            </button>
                          </div>
                        </div>

                        {importSelection.pads && (
                          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-1.5 max-h-40 overflow-y-auto pt-1">
                            {inspected.detectedPairIndices.map((pIdx) => {
                              const meta = pairLabels.find((pl) => pl.pairIdx === pIdx) || {
                                jack: pIdx === 0 ? 'In 01' : `Pair ${pIdx}`,
                                name: `Pair ${pIdx}`,
                              };
                              const checked = importSelection.selectedPairIndices.includes(pIdx);
                              const d = inspected.diffCounts.pairDiffs[pIdx] ?? 0;
                              return (
                                <button
                                  key={pIdx}
                                  type="button"
                                  onClick={() =>
                                    setImportSelection((prev) => ({
                                      ...prev,
                                      selectedPairIndices: toggleIndex(prev.selectedPairIndices, pIdx),
                                    }))
                                  }
                                  className={`px-2 py-1.5 rounded border text-left text-[11px] flex items-center justify-between gap-1.5 transition-colors ${
                                    checked
                                      ? 'border-blue-500/70 bg-blue-50/70 dark:bg-blue-950/35 text-slate-900 dark:text-white'
                                      : 'border-[var(--md-border)] bg-[var(--md-panel)] text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                                  }`}
                                >
                                  <span className="truncate font-medium">{meta.name}</span>
                                  <span
                                    className={`font-mono tabular-nums text-[10px] shrink-0 ${
                                      d > 0
                                        ? 'text-amber-700 dark:text-amber-400'
                                        : 'text-slate-400'
                                    }`}
                                  >
                                    {d > 0 ? `${d}Δ` : '='}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Curves Granular Selector */}
                    {inspected.detectedSections.curves && inspected.detectedCurveIndices.length > 0 && (
                      <div className="rounded-lg border border-[var(--md-border)] bg-[var(--md-inset)] p-3 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-900 dark:text-white cursor-pointer">
                            <input
                              type="checkbox"
                              checked={importSelection.curves}
                              onChange={(e) =>
                                setImportSelection((prev) => ({
                                  ...prev,
                                  curves: e.target.checked,
                                  selectedCurveIndices:
                                    e.target.checked && prev.selectedCurveIndices.length === 0
                                      ? inspected.detectedCurveIndices
                                      : prev.selectedCurveIndices,
                                }))
                              }
                              className="w-3.5 h-3.5 accent-blue-600 rounded"
                            />
                            <span>
                              Velocity Curves ({importSelection.selectedCurveIndices.length}/
                              {inspected.detectedCurveIndices.length})
                            </span>
                          </label>
                          <div className="flex items-center gap-2 text-[11px]">
                            <button
                              type="button"
                              onClick={() =>
                                setImportSelection((prev) => ({
                                  ...prev,
                                  curves: true,
                                  selectedCurveIndices: inspected.detectedCurveIndices,
                                }))
                              }
                              className="text-blue-600 dark:text-blue-400 hover:underline"
                            >
                              All
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setImportSelection((prev) => ({
                                  ...prev,
                                  selectedCurveIndices: [],
                                }))
                              }
                              className="text-slate-500 hover:underline"
                            >
                              None
                            </button>
                          </div>
                        </div>

                        {importSelection.curves && (
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-1">
                            {inspected.detectedCurveIndices.map((cIdx) => {
                              const c = config.curves[cIdx];
                              const checked = importSelection.selectedCurveIndices.includes(cIdx);
                              const d = inspected.diffCounts.curveDiffs[cIdx] ?? 0;
                              return (
                                <button
                                  key={cIdx}
                                  type="button"
                                  onClick={() =>
                                    setImportSelection((prev) => ({
                                      ...prev,
                                      selectedCurveIndices: toggleIndex(prev.selectedCurveIndices, cIdx),
                                    }))
                                  }
                                  className={`px-2 py-1 rounded border text-left text-[11px] flex items-center justify-between gap-1 transition-colors ${
                                    checked
                                      ? 'border-blue-500/70 bg-blue-50/70 dark:bg-blue-950/35 text-slate-900 dark:text-white'
                                      : 'border-[var(--md-border)] bg-[var(--md-panel)] text-slate-500 dark:text-slate-400'
                                  }`}
                                >
                                  <span className="truncate">{c?.name || `Curve ${cIdx + 1}`}</span>
                                  <span
                                    className={`font-mono tabular-nums text-[10px] shrink-0 ${
                                      d > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-slate-400'
                                    }`}
                                  >
                                    {d > 0 ? `${d}Δ` : '='}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
            </>
          ) : (
            /* PARTIAL EXPORT TAB */
            <div className="space-y-4">
              {/* Quick Presets */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900 dark:text-white">
                  Select Sections to Include in Export
                </span>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="text-slate-500 dark:text-slate-400">Quick:</span>
                  {(
                    [
                      { id: 'selected_pair', label: 'Current Pair' },
                      { id: 'pedal', label: 'Pedal Only' },
                      { id: 'curves', label: 'All 16 Curves' },
                      { id: 'pads_all', label: 'All Pads' },
                      { id: 'full', label: 'Full Kit' },
                    ] as const
                  ).map((q) => (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => applyExportQuickPreset(q.id)}
                      className="px-2 py-0.5 rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)] transition-colors"
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Section checkboxes */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {(
                  [
                    {
                      id: 'global' as const,
                      label: 'Global Misc',
                      desc: `${config.global.maxInputs} inputs, LCD contrast, MIDI2 SysEx`,
                    },
                    {
                      id: 'misc' as const,
                      label: 'Misc Trigger Engine',
                      desc: `Latency ${(config.misc.latency / 10).toFixed(1)}ms, Noise Filter, TriggeredIn`,
                    },
                    {
                      id: 'pedal' as const,
                      label: 'Hi-Hat Pedal',
                      desc: `CC #${config.pedal.cc}, levels, chick/splash & zone notes`,
                    },
                    {
                      id: 'customNames' as const,
                      label: 'Custom Pad Names',
                      desc: '32 custom EEPROM pad name slots',
                    },
                  ] as const
                ).map((sec) => (
                  <label
                    key={sec.id}
                    className={`flex items-start gap-2.5 p-3 rounded-lg border cursor-pointer transition-colors ${
                      exportSelection[sec.id]
                        ? 'border-blue-500/60 bg-blue-50/40 dark:bg-blue-950/20'
                        : 'border-[var(--md-border)] bg-[var(--md-inset)] hover:border-[var(--md-border-strong)]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={exportSelection[sec.id]}
                      onChange={(e) =>
                        setExportSelection((prev) => ({ ...prev, [sec.id]: e.target.checked }))
                      }
                      className="mt-0.5 w-3.5 h-3.5 accent-blue-600 rounded shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-900 dark:text-white">
                        {sec.label}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {sec.desc}
                      </div>
                    </div>
                  </label>
                ))}
              </div>

              {/* Pads & Cymbals Export Grid */}
              <div className="rounded-lg border border-[var(--md-border)] bg-[var(--md-inset)] p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-900 dark:text-white cursor-pointer">
                    <input
                      type="checkbox"
                      checked={exportSelection.pads}
                      onChange={(e) =>
                        setExportSelection((prev) => ({
                          ...prev,
                          pads: e.target.checked,
                          selectedPairIndices:
                            e.target.checked && prev.selectedPairIndices.length === 0
                              ? [selectedPairIndex]
                              : prev.selectedPairIndices,
                        }))
                      }
                      className="w-3.5 h-3.5 accent-blue-600 rounded"
                    />
                    <span>
                      Pads &amp; Cymbals ({exportSelection.selectedPairIndices.length}/{pairCount} pairs)
                    </span>
                  </label>
                  <div className="flex items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() =>
                        setExportSelection((prev) => ({
                          ...prev,
                          pads: true,
                          selectedPairIndices: allPairIndices,
                        }))
                      }
                      className="text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      All
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setExportSelection((prev) => ({
                          ...prev,
                          pads: true,
                          selectedPairIndices: [selectedPairIndex],
                        }))
                      }
                      className="text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      Current Only
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setExportSelection((prev) => ({ ...prev, selectedPairIndices: [] }))
                      }
                      className="text-slate-500 hover:underline"
                    >
                      None
                    </button>
                  </div>
                </div>

                {exportSelection.pads && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-1.5 max-h-40 overflow-y-auto pt-1">
                    {pairLabels.map((pl) => {
                      const checked = exportSelection.selectedPairIndices.includes(pl.pairIdx);
                      return (
                        <button
                          key={pl.pairIdx}
                          type="button"
                          onClick={() =>
                            setExportSelection((prev) => ({
                              ...prev,
                              selectedPairIndices: toggleIndex(prev.selectedPairIndices, pl.pairIdx),
                            }))
                          }
                          className={`px-2 py-1.5 rounded border text-left text-[11px] flex items-center justify-between gap-1.5 transition-colors ${
                            checked
                              ? 'border-blue-500/70 bg-blue-50/70 dark:bg-blue-950/35 text-slate-900 dark:text-white'
                              : 'border-[var(--md-border)] bg-[var(--md-panel)] text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          <span className="truncate font-medium">{pl.name}</span>
                          <span className="font-mono text-[10px] text-slate-400 shrink-0">
                            {pl.jack}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Curves Export Grid */}
              <div className="rounded-lg border border-[var(--md-border)] bg-[var(--md-inset)] p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-900 dark:text-white cursor-pointer">
                    <input
                      type="checkbox"
                      checked={exportSelection.curves}
                      onChange={(e) =>
                        setExportSelection((prev) => ({
                          ...prev,
                          curves: e.target.checked,
                          selectedCurveIndices:
                            e.target.checked && prev.selectedCurveIndices.length === 0
                              ? allCurveIndices
                              : prev.selectedCurveIndices,
                        }))
                      }
                      className="w-3.5 h-3.5 accent-blue-600 rounded"
                    />
                    <span>
                      Velocity Curves ({exportSelection.selectedCurveIndices.length}/16)
                    </span>
                  </label>
                  <div className="flex items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() =>
                        setExportSelection((prev) => ({
                          ...prev,
                          curves: true,
                          selectedCurveIndices: allCurveIndices,
                        }))
                      }
                      className="text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      All 16
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setExportSelection((prev) => ({ ...prev, selectedCurveIndices: [] }))
                      }
                      className="text-slate-500 hover:underline"
                    >
                      None
                    </button>
                  </div>
                </div>

                {exportSelection.curves && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-1">
                    {config.curves.map((c) => {
                      const checked = exportSelection.selectedCurveIndices.includes(c.id);
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() =>
                            setExportSelection((prev) => ({
                              ...prev,
                              selectedCurveIndices: toggleIndex(prev.selectedCurveIndices, c.id),
                            }))
                          }
                          className={`px-2 py-1 rounded border text-left text-[11px] flex items-center justify-between gap-1 transition-colors ${
                            checked
                              ? 'border-blue-500/70 bg-blue-50/70 dark:bg-blue-950/35 text-slate-900 dark:text-white'
                              : 'border-[var(--md-border)] bg-[var(--md-panel)] text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          <span className="truncate">{c.name}</span>
                          <span className="font-mono text-[10px] text-slate-400 shrink-0">
                            #{c.id + 1}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-[var(--md-border)] bg-[var(--md-inset)] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {mode === 'import'
              ? 'Unselected sections of your current kit remain completely untouched.'
              : 'Partial .mds files are 100% compatible with MegaDrum Manager FX.'}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onDismiss}
              className="px-3 py-1.5 text-xs font-medium rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)]"
            >
              Cancel
            </button>

            {mode === 'import' ? (
              <button
                type="button"
                disabled={!canConfirmImport}
                onClick={handleConfirmImport}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
              >
                <Check className="w-3.5 h-3.5" />
                Merge Selected into Kit
              </button>
            ) : (
              <>
                {(isSinglePairOnlyExport || isSingleCurveOnlyExport) && (
                  <button
                    type="button"
                    onClick={handleExportPortablePreset}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-800 dark:text-slate-100 hover:bg-[var(--md-hover)] transition-colors"
                  >
                    <Download className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    {isSinglePairOnlyExport ? 'Save Portable .mdp' : 'Save Curve .mdv'}
                  </button>
                )}
                <button
                  type="button"
                  disabled={!canExport}
                  onClick={handleExportMdsPartial}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export Partial .mds
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
