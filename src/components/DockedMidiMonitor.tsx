import React, { useMemo, useState } from 'react';
import {
  Activity,
  ExternalLink,
  Music,
  Pause,
  Play,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { MegaDrumConfig, MidiEventLog, PositionalConfig } from '../types/megadrum';
import { useNoteMap } from '../contexts/NoteMapContext';
import {
  buildVisualMidiRows,
  getPedalStateLabel,
  getPositionalZoneLabel,
  getVelocityTier,
} from '../utils/midiHitAnalysis';
import { PositionalSensingMeter } from './PositionalSensingMeter';

interface DockedMidiMonitorProps {
  logs: MidiEventLog[];
  config: MegaDrumConfig;
  selectedPairIndex: number;
  selectedPadPositional?: PositionalConfig | null;
  livePedalPosition: number;
  midiConnected: boolean;
  onClearLogs: () => void;
  onTestHit: () => void;
  onSimulatePositionalHit: (cc16Value: number) => void;
  onSelectPair: (pairIndex: number) => void;
  onOpenFullMidiLog: () => void;
  onClose: () => void;
}

export const DockedMidiMonitor: React.FC<DockedMidiMonitorProps> = ({
  logs,
  config,
  selectedPairIndex,
  selectedPadPositional,
  livePedalPosition,
  midiConnected,
  onClearLogs,
  onTestHit,
  onSimulatePositionalHit,
  onSelectPair,
  onOpenFullMidiLog,
  onClose,
}) => {
  const { noteMapId, activePreset, customOverrides, openNoteMapModal } = useNoteMap();
  const [scope, setScope] = useState<'all' | 'selected'>('all');
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [pausedSnapshot, setPausedSnapshot] = useState<MidiEventLog[] | null>(null);

  const activeLogs = isPaused && pausedSnapshot ? pausedSnapshot : logs;
  const bufferedCount =
    isPaused && pausedSnapshot ? Math.max(0, logs.length - pausedSnapshot.length) : 0;

  const { rows: allVisualRows, positionalHistory } = useMemo(
    () =>
      buildVisualMidiRows(activeLogs, config, {
        includeCC: false,
        includeOut: true,
        noteMapId,
        customOverrides,
      }),
    [activeLogs, config, customOverrides, noteMapId]
  );

  const filteredRows = useMemo(() => {
    if (scope === 'all') return allVisualRows;
    return allVisualRows.filter((r) => r.resolved?.pairIndex === selectedPairIndex);
  }, [allVisualRows, scope, selectedPairIndex]);

  const stats = useMemo(() => {
    const noteRows = filteredRows.filter((r) => r.entry.type === 'note');
    let peak = 0;
    let sum = 0;
    let fastFlags = 0;
    for (const r of noteRows) {
      const v = r.entry.velocity ?? 0;
      if (v > peak) peak = v;
      sum += v;
      if (r.timingFlag) fastFlags++;
    }
    return {
      count: noteRows.length,
      peak,
      avg: noteRows.length > 0 ? Math.round(sum / noteRows.length) : 0,
      fastFlags,
      latestNote: noteRows[0] ?? null,
    };
  }, [filteredRows]);

  const latestPosValue = positionalHistory[0]?.value ?? null;
  const latestPedalCc = useMemo(
    () => activeLogs.find((l) => l.type === 'cc' && l.cc === config.pedal.cc)?.ccValue,
    [activeLogs, config.pedal.cc]
  );
  const pedalDisplay = latestPedalCc ?? livePedalPosition;
  const pedalState = getPedalStateLabel(pedalDisplay, config);

  const handleTogglePause = () => {
    if (!isPaused) {
      setPausedSnapshot(logs);
      setIsPaused(true);
    } else {
      setPausedSnapshot(null);
      setIsPaused(false);
    }
  };

  const handleClear = () => {
    setPausedSnapshot(isPaused ? [] : null);
    onClearLogs();
  };

  const latestNote = stats.latestNote;
  const latestVel = latestNote?.entry.velocity ?? 0;
  const latestTier = getVelocityTier(latestVel);

  return (
    <aside
      aria-label="Live MIDI Monitor"
      className="w-full lg:w-[348px] xl:w-[376px] border-t lg:border-t-0 lg:border-l border-[var(--md-border)] bg-[var(--md-panel)] flex flex-col shrink-0 h-full overflow-hidden"
    >
      {/* Header */}
      <div className="px-4 py-3 border-b border-[var(--md-border)] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Activity className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
          <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-white truncate">
            Live MIDI Monitor
          </h2>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={openNoteMapModal}
            title={`Active VST Drum Map: ${activePreset.name} — Click to switch or customize`}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)] whitespace-nowrap"
          >
            <Music className="w-3 h-3 text-blue-600 dark:text-blue-400 shrink-0" />
            <span className="max-w-[74px] truncate">{activePreset.shortName}</span>
          </button>
          <button
            type="button"
            onClick={onOpenFullMidiLog}
            title="Open full MIDI Log & Raw Hex Inspector tab"
            className="p-1.5 rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Live MIDI Monitor"
            title="Hide side-by-side Live MIDI Monitor"
            className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-[var(--md-hover)] transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Scope & Transport Controls */}
      <div className="px-4 py-2 border-b border-[var(--md-border)] bg-[var(--md-inset)] flex items-center justify-between gap-2 shrink-0">
        <div
          role="group"
          aria-label="Monitor scope"
          className="inline-flex items-center rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] p-0.5 text-[11px]"
        >
          <button
            type="button"
            onClick={() => setScope('all')}
            className={`px-2 py-0.5 rounded-xs font-medium transition-colors whitespace-nowrap ${
              scope === 'all'
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            All Pads
          </button>
          <button
            type="button"
            onClick={() => setScope('selected')}
            className={`px-2 py-0.5 rounded-xs font-medium transition-colors whitespace-nowrap ${
              scope === 'selected'
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Selected Pair
          </button>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleTogglePause}
            title={isPaused ? 'Resume live stream' : 'Pause live stream to inspect hits'}
            className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap ${
              isPaused
                ? 'border-amber-500/70 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200'
                : 'border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)]'
            }`}
          >
            {isPaused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
            <span>{isPaused ? (bufferedCount > 0 ? `+${bufferedCount}` : 'Resume') : 'Pause'}</span>
          </button>
          <button
            type="button"
            disabled={logs.length === 0}
            onClick={handleClear}
            title="Clear MIDI monitor buffer"
            className="p-1 rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 disabled:opacity-40 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Live Strike & Velocity Readout */}
      <div className="px-4 py-3 border-b border-[var(--md-border)] space-y-2 shrink-0">
        {latestNote ? (
          <>
            <div className="flex items-baseline justify-between gap-2">
              <div className="min-w-0">
                <div className="text-sm font-display font-semibold text-slate-900 dark:text-white truncate">
                  {latestNote.resolved?.padLabel || `Note #${latestNote.entry.note}`}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {latestNote.resolved?.zoneLabel} · #{latestNote.entry.note} (
                  {latestNote.resolved?.notePitch}) · {latestNote.resolved?.noteName}
                </div>
              </div>
              <div className="text-right font-mono tabular-nums shrink-0">
                <div className={`text-base font-bold leading-none ${latestTier.textClass}`}>
                  {latestVel}
                </div>
                <div className="text-[10px] text-slate-400 mt-0.5">{latestTier.label}</div>
              </div>
            </div>

            <div className="relative h-2.5 rounded-sm bg-[var(--md-inset)] border border-[var(--md-border)] overflow-hidden">
              <span className="absolute inset-y-0 left-1/4 w-px bg-slate-400/20" aria-hidden="true" />
              <span className="absolute inset-y-0 left-1/2 w-px bg-slate-400/20" aria-hidden="true" />
              <span className="absolute inset-y-0 left-3/4 w-px bg-slate-400/20" aria-hidden="true" />
              <div
                className={`h-full transition-all duration-100 ${latestTier.barClass}`}
                style={{ width: `${Math.max(3, Math.round((latestVel / 127) * 100))}%` }}
              />
            </div>

            {(latestNote.timingFlag || latestNote.positionalCc !== null) && (
              <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                {latestNote.positionalCc !== null ? (
                  <span className="text-blue-600 dark:text-blue-400">
                    Pos CC #16: {latestNote.positionalCc} ({getPositionalZoneLabel(latestNote.positionalCc)})
                  </span>
                ) : (
                  <span />
                )}
                {latestNote.timingFlag && (
                  <span className="text-amber-600 dark:text-amber-400 font-semibold">
                    +{latestNote.deltaMs}ms ·{' '}
                    {latestNote.timingFlag === 'double' ? 'Possible Double-Trigger' : 'Possible Crosstalk'}
                  </span>
                )}
              </div>
            )}
          </>
        ) : (
          <div className="flex items-center justify-between gap-2 py-1">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {midiConnected
                ? 'Strike a pad to monitor velocity & spacing live.'
                : 'Connect MegaDrum or click Test Hit to monitor.'}
            </div>
            <button
              type="button"
              onClick={onTestHit}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)] whitespace-nowrap shrink-0"
            >
              <Zap className="w-3 h-3 text-amber-500" />
              Test Hit
            </button>
          </div>
        )}
      </div>

      {/* Positional Sensing (CC #16) + Hi-Hat Pedal (CC #4) Telemetry */}
      <div className="px-4 py-3 border-b border-[var(--md-border)] space-y-3 shrink-0">
        <PositionalSensingMeter
          compact
          latestValue={latestPosValue}
          history={positionalHistory}
          activePadPositional={selectedPadPositional}
          onSimulatePositionalHit={onSimulatePositionalHit}
        />

        <div className="space-y-1 pt-2 border-t border-[var(--md-border)]">
          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <span>Hi-Hat Pedal (CC #{config.pedal.cc})</span>
            <span className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
              {pedalState} · {pedalDisplay}/127
            </span>
          </div>
          <div className="h-1.5 rounded-sm bg-[var(--md-inset)] overflow-hidden">
            <div
              className="h-full bg-indigo-500 transition-all duration-100"
              style={{ width: `${Math.round((pedalDisplay / 127) * 100)}%` }}
            />
          </div>
        </div>
      </div>

      {/* Live Hit Waterfall */}
      <div className="flex-1 overflow-y-auto divide-y divide-[var(--md-border)]">
        {filteredRows.length === 0 ? (
          <div className="p-6 text-center space-y-1.5">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {scope === 'selected'
                ? 'No hits recorded for this pad pair yet.'
                : 'Waiting for incoming drum hits...'}
            </p>
            <p className="text-[11px] text-slate-400 dark:text-slate-500">
              Adjust Threshold, Gain, HighLevel, or DynLevel on the left and watch live velocities here.
            </p>
          </div>
        ) : (
          filteredRows.slice(0, 80).map(({ entry, deltaMs, resolved, timingFlag, positionalCc }) => {
            const isAftertouch = entry.type === 'aftertouch';
            const vel = entry.velocity ?? 0;
            const tier = getVelocityTier(vel);
            const pct = Math.max(3, Math.round((vel / 127) * 100));
            const clickablePair = resolved?.pairIndex;

            return (
              <button
                key={entry.id}
                type="button"
                disabled={clickablePair === null || clickablePair === undefined}
                onClick={() => {
                  if (clickablePair !== null && clickablePair !== undefined) {
                    onSelectPair(clickablePair);
                  }
                }}
                className="w-full px-3.5 py-2 text-left hover:bg-[var(--md-hover)]/60 disabled:hover:bg-transparent transition-colors flex items-center gap-2.5"
              >
                {/* Timing */}
                <div className="w-[54px] shrink-0 font-mono tabular-nums">
                  <div
                    className={`text-[11px] ${
                      timingFlag
                        ? 'text-amber-600 dark:text-amber-400 font-semibold'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {deltaMs !== null ? `+${deltaMs}ms` : '—'}
                  </div>
                  <div className="text-[10px] text-slate-400 dark:text-slate-500">
                    {timingFlag === 'double'
                      ? 'Double?'
                      : timingFlag === 'xtalk'
                      ? 'Xtalk?'
                      : entry.timestamp.slice(3, 8)}
                  </div>
                </div>

                {/* Pad + Velocity Bar */}
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-center justify-between gap-1.5 text-[11px]">
                    <span className="font-medium text-slate-900 dark:text-slate-100 truncate">
                      {isAftertouch
                        ? `${resolved?.padLabel || 'Cymbal'} Choke`
                        : resolved?.padLabel || `Note #${entry.note}`}
                      {!isAftertouch && resolved?.zoneLabel && (
                        <span className="text-slate-400 dark:text-slate-500 font-normal">
                          {' '}
                          · {resolved.zoneLabel}
                        </span>
                      )}
                    </span>
                    {positionalCc !== null && (
                      <span className="font-mono tabular-nums text-[10px] text-blue-600 dark:text-blue-400 shrink-0">
                        P:{positionalCc}
                      </span>
                    )}
                  </div>
                  <div className="h-1.5 rounded-sm bg-[var(--md-inset)] overflow-hidden">
                    <div
                      className={`h-full ${isAftertouch ? 'bg-purple-500' : tier.barClass}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                {/* Velocity */}
                <div
                  className={`w-8 text-right font-mono tabular-nums text-xs font-semibold shrink-0 ${
                    isAftertouch ? 'text-purple-600 dark:text-purple-400' : tier.textClass
                  }`}
                >
                  {vel}
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* Quiet Unboxed Footer Metadata + Quick Test Hit */}
      <div className="px-4 py-2 border-t border-[var(--md-border)] bg-[var(--md-inset)] flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
        <div className="truncate">
          <span>{stats.count} hits</span>
          <span aria-hidden="true"> · </span>
          <span>Peak {stats.peak}</span>
          <span aria-hidden="true"> · </span>
          <span>Avg {stats.avg}</span>
          {stats.fastFlags > 0 && (
            <>
              <span aria-hidden="true"> · </span>
              <span className="text-amber-600 dark:text-amber-400">{stats.fastFlags} &lt;18ms</span>
            </>
          )}
        </div>
        <button
          type="button"
          onClick={onTestHit}
          className="text-blue-600 dark:text-blue-400 hover:underline font-sans font-medium shrink-0"
        >
          Test Hit
        </button>
      </div>
    </aside>
  );
};
