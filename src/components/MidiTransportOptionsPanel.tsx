import React from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Cable,
  Clock,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import {
  AutoSyncOnConnectMode,
  MidiPortInfo,
  MidiTransportOptions,
} from '../hooks/useWebMidi';

export interface MidiTransportOptionsPanelProps {
  inputs: MidiPortInfo[];
  outputs: MidiPortInfo[];
  selectedInputId: string;
  selectedOutputId: string;
  onSelectInput: (id: string) => void;
  onSelectOutput: (id: string) => void;
  onScanPorts: () => void;
  midiConnected: boolean;
  canUseMidiControls: boolean;
  transportOptions: MidiTransportOptions;
  onUpdateTransportOptions: (patch: Partial<MidiTransportOptions>) => void;
  onResetTransportOptions: () => void;
  hardwareMidi2ForSysex: boolean;
  onToggleHardwareMidi2ForSysex?: (enabled: boolean) => void;
  compact?: boolean;
}

const DELAY_PRESETS: { label: string; delayMs: number; timeoutMs: number; retries: number }[] = [
  { label: 'Fast ARM (10ms)', delayMs: 10, timeoutMs: 650, retries: 2 },
  { label: 'Balanced (20ms)', delayMs: 20, timeoutMs: 800, retries: 3 },
  { label: 'Safe AVR / Slow USB (50ms)', delayMs: 50, timeoutMs: 1400, retries: 4 },
];

const AUTO_SYNC_MODES: {
  id: AutoSyncOnConnectMode;
  label: string;
  description: string;
}[] = [
  {
    id: 'off',
    label: 'Off',
    description: 'Manual Get All only — never overwrites local workspace on connect.',
  },
  {
    id: 'prompt',
    label: 'Prompt',
    description: 'Show a non-blocking banner after connect asking whether to run Get All.',
  },
  {
    id: 'auto',
    label: 'Auto Get All',
    description: 'Automatically pull full MegaDrum config immediately after hardware ID.',
  },
];

export const MidiTransportOptionsPanel: React.FC<MidiTransportOptionsPanelProps> = ({
  inputs,
  outputs,
  selectedInputId,
  selectedOutputId,
  onSelectInput,
  onSelectOutput,
  onScanPorts,
  midiConnected,
  canUseMidiControls,
  transportOptions,
  onUpdateTransportOptions,
  onResetTransportOptions,
  hardwareMidi2ForSysex,
  onToggleHardwareMidi2ForSysex,
  compact = false,
}) => {
  const effectiveSysexOutId =
    transportOptions.useSeparateMidi2Out && transportOptions.midi2OutputId
      ? transportOptions.midi2OutputId
      : selectedOutputId;

  const thruLoopbackBlocked =
    transportOptions.midiThruEnabled &&
    Boolean(transportOptions.midiThruOutputId) &&
    (transportOptions.midiThruOutputId === selectedOutputId ||
      transportOptions.midiThruOutputId === effectiveSysexOutId);

  const midi2InSameAsPrimary =
    transportOptions.useSeparateMidi2In &&
    Boolean(transportOptions.midi2InputId) &&
    transportOptions.midi2InputId === selectedInputId;

  const midi2OutSameAsPrimary =
    transportOptions.useSeparateMidi2Out &&
    Boolean(transportOptions.midi2OutputId) &&
    transportOptions.midi2OutputId === selectedOutputId;

  const thruPortName = outputs.find((o) => o.id === transportOptions.midiThruOutputId)?.name;
  const midi2InPortName = inputs.find((i) => i.id === transportOptions.midi2InputId)?.name;
  const midi2OutPortName = outputs.find((o) => o.id === transportOptions.midi2OutputId)?.name;

  const showHardwareMidi2Hint =
    (transportOptions.useSeparateMidi2In || transportOptions.useSeparateMidi2Out) &&
    !hardwareMidi2ForSysex;

  return (
    <div className={compact ? 'space-y-4' : 'space-y-5'}>
      {/* Section 1: Port Routing (Primary, MIDI2, Software MIDI Thru) */}
      <div className="border border-[var(--md-border)] rounded-lg bg-[var(--md-inset)] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--md-border)] pb-2.5">
          <div className="flex items-center gap-2">
            <Cable className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <div>
              <h3 className="text-xs font-display font-semibold text-slate-900 dark:text-white">
                MIDI Ports, Dedicated MIDI2 &amp; Software MIDI Thru
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Split MegaDrum USB MIDI1 (Notes) &amp; MIDI2 (SysEx), or forward performance MIDI to a virtual drum port
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={!canUseMidiControls}
            onClick={onScanPorts}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)] disabled:opacity-45"
          >
            <RefreshCw className="w-3 h-3 text-blue-600 dark:text-blue-400" />
            Rescan Ports
          </button>
        </div>

        {/* Primary Ports */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
              Primary MIDI Input (MegaDrum In)
            </label>
            <select
              disabled={!canUseMidiControls}
              value={selectedInputId}
              onChange={(e) => onSelectInput(e.target.value)}
              className="w-full bg-[var(--md-control)] border border-[var(--md-border-strong)] rounded px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-50"
            >
              {inputs.length === 0 ? (
                <option value="">No MIDI Inputs detected</option>
              ) : (
                inputs.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                  </option>
                ))
              )}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
              Primary MIDI Output (MegaDrum Out)
            </label>
            <select
              disabled={!canUseMidiControls}
              value={selectedOutputId}
              onChange={(e) => onSelectOutput(e.target.value)}
              className="w-full bg-[var(--md-control)] border border-[var(--md-border-strong)] rounded px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-50"
            >
              {outputs.length === 0 ? (
                <option value="">No MIDI Outputs detected</option>
              ) : (
                outputs.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))
              )}
            </select>
          </div>
        </div>

        {/* Dedicated MIDI2 Input & Output */}
        <div className="pt-3 border-t border-[var(--md-border)] space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* MIDI2 In */}
            <div className="space-y-2 p-3 rounded-md border border-[var(--md-border)] bg-[var(--md-panel)]">
              <label className="flex items-center justify-between gap-2 text-xs font-medium text-slate-800 dark:text-slate-100 cursor-pointer">
                <span>Use Separate MIDI2 Input</span>
                <input
                  type="checkbox"
                  checked={transportOptions.useSeparateMidi2In}
                  onChange={(e) =>
                    onUpdateTransportOptions({ useSeparateMidi2In: e.target.checked })
                  }
                  className="rounded border-slate-300 dark:border-slate-600 text-blue-600"
                />
              </label>
              <select
                disabled={!canUseMidiControls || !transportOptions.useSeparateMidi2In}
                value={transportOptions.midi2InputId}
                onChange={(e) => onUpdateTransportOptions({ midi2InputId: e.target.value })}
                className="w-full bg-[var(--md-control)] border border-[var(--md-border-strong)] rounded px-2 py-1.5 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-45"
              >
                <option value="">Select MIDI2 Input port...</option>
                {inputs.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                    {i.id === selectedInputId ? ' (Primary In)' : ''}
                  </option>
                ))}
              </select>
              <label className="flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400 cursor-pointer">
                <span>MIDI2 carries SysEx only (Notes on Primary)</span>
                <input
                  type="checkbox"
                  disabled={!transportOptions.useSeparateMidi2In}
                  checked={transportOptions.midi2SysexOnly}
                  onChange={(e) =>
                    onUpdateTransportOptions({ midi2SysexOnly: e.target.checked })
                  }
                  className="rounded border-slate-300 dark:border-slate-600 text-blue-600 disabled:opacity-45"
                />
              </label>
              {midi2InSameAsPrimary && (
                <p className="text-[11px] text-amber-700 dark:text-amber-400 flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3 shrink-0" />
                  Pick a different port than Primary In to split MIDI2.
                </p>
              )}
              {transportOptions.useSeparateMidi2In &&
                midi2InPortName &&
                !midi2InSameAsPrimary && (
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-400 truncate">
                    Listening on MIDI2: {midi2InPortName}
                  </p>
                )}
            </div>

            {/* MIDI2 SysEx Out */}
            <div className="space-y-2 p-3 rounded-md border border-[var(--md-border)] bg-[var(--md-panel)]">
              <label className="flex items-center justify-between gap-2 text-xs font-medium text-slate-800 dark:text-slate-100 cursor-pointer">
                <span>Dedicated MIDI2 SysEx Output</span>
                <input
                  type="checkbox"
                  checked={transportOptions.useSeparateMidi2Out}
                  onChange={(e) =>
                    onUpdateTransportOptions({ useSeparateMidi2Out: e.target.checked })
                  }
                  className="rounded border-slate-300 dark:border-slate-600 text-blue-600"
                />
              </label>
              <select
                disabled={!canUseMidiControls || !transportOptions.useSeparateMidi2Out}
                value={transportOptions.midi2OutputId}
                onChange={(e) => onUpdateTransportOptions({ midi2OutputId: e.target.value })}
                className="w-full bg-[var(--md-control)] border border-[var(--md-border-strong)] rounded px-2 py-1.5 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-45"
              >
                <option value="">Select MIDI2 SysEx Output port...</option>
                {outputs.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                    {o.id === selectedOutputId ? ' (Primary Out)' : ''}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                Routes outgoing MegaDrum SysEx packets to your module&apos;s second USB-MIDI endpoint.
              </p>
              {midi2OutSameAsPrimary && (
                <p className="text-[11px] text-amber-700 dark:text-amber-400 flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3 shrink-0" />
                  Same as Primary Out — choose MegaDrum Port 2 if available.
                </p>
              )}
              {transportOptions.useSeparateMidi2Out &&
                midi2OutPortName &&
                !midi2OutSameAsPrimary && (
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-400 truncate">
                    SysEx Out routed via: {midi2OutPortName}
                  </p>
                )}
            </div>
          </div>

          {showHardwareMidi2Hint && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded border border-amber-300/70 dark:border-amber-700/60 bg-amber-50/70 dark:bg-amber-950/25 text-[11px] text-amber-800 dark:text-amber-300">
              <span>
                Hardware flag <strong>MIDI2 For SysEx (0x09)</strong> is currently Off in your Global config.
              </span>
              {onToggleHardwareMidi2ForSysex && (
                <button
                  type="button"
                  onClick={() => onToggleHardwareMidi2ForSysex(true)}
                  className="px-2 py-0.5 rounded font-semibold bg-amber-600 text-white hover:bg-amber-700 transition-colors"
                >
                  Enable midi2ForSysex (0x09)
                </button>
              )}
            </div>
          )}

          {/* Software MIDI Thru Forwarding */}
          <div className="p-3 rounded-md border border-[var(--md-border)] bg-[var(--md-panel)] space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ArrowRightLeft className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="text-xs font-medium text-slate-900 dark:text-white">
                  Software MIDI Thru Forwarding
                </span>
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <span>{transportOptions.midiThruEnabled ? 'Enabled' : 'Disabled'}</span>
                <input
                  type="checkbox"
                  checked={transportOptions.midiThruEnabled}
                  onChange={(e) =>
                    onUpdateTransportOptions({ midiThruEnabled: e.target.checked })
                  }
                  className="rounded border-slate-300 dark:border-slate-600 text-blue-600"
                />
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2 items-center">
              <select
                disabled={!canUseMidiControls || !transportOptions.midiThruEnabled}
                value={transportOptions.midiThruOutputId}
                onChange={(e) => onUpdateTransportOptions({ midiThruOutputId: e.target.value })}
                className="w-full bg-[var(--md-control)] border border-[var(--md-border-strong)] rounded px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-45"
              >
                <option value="">Select Thru destination (e.g., loopMIDI / IAC / Drum VST)...</option>
                {outputs.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                    {o.id === selectedOutputId || o.id === effectiveSysexOutId
                      ? ' (MegaDrum Out — blocked)'
                      : ''}
                  </option>
                ))}
              </select>
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">
                Notes · CC · Choke · PC (No SysEx)
              </span>
            </div>
            {thruLoopbackBlocked ? (
              <p className="text-[11px] text-red-600 dark:text-red-400 flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                Loopback protection active: Thru destination cannot match MegaDrum Output port. Select a virtual MIDI or synth output.
              </p>
            ) : transportOptions.midiThruEnabled && thruPortName ? (
              <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                {midiConnected
                  ? `Active: forwarding live hits & pedal CC to "${thruPortName}".`
                  : `Armed: will forward live hits & pedal CC to "${thruPortName}" once connected.`}
              </p>
            ) : (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Forwards real-time pad hits, hi-hat CC, and choke aftertouch from MegaDrum to another MIDI output while blocking SysEx loops.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Section 2: SysEx Transport Timing & Verification */}
      <div className="border border-[var(--md-border)] rounded-lg bg-[var(--md-inset)] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--md-border)] pb-2.5">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <div>
              <h3 className="text-xs font-display font-semibold text-slate-900 dark:text-white">
                SysEx Transport Timing &amp; Retries
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Tune inter-packet pacing, reply timeout, and retry counts for ARM, AVR, or slower USB-MIDI adapters
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {DELAY_PRESETS.map((preset) => {
              const active =
                transportOptions.sysexDelayMs === preset.delayMs &&
                transportOptions.sysexTimeoutMs === preset.timeoutMs &&
                transportOptions.sysexRetries === preset.retries;
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() =>
                    onUpdateTransportOptions({
                      sysexDelayMs: preset.delayMs,
                      sysexTimeoutMs: preset.timeoutMs,
                      sysexRetries: preset.retries,
                    })
                  }
                  className={`px-2 py-1 text-[11px] font-medium rounded border transition-colors ${
                    active
                      ? 'border-blue-600 bg-blue-600 text-white'
                      : 'border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)]'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Inter-packet Delay */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                SysEx Delay
              </span>
              <span className="font-mono tabular-nums text-slate-900 dark:text-white">
                {transportOptions.sysexDelayMs} ms
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={200}
              step={2}
              value={transportOptions.sysexDelayMs}
              onChange={(e) =>
                onUpdateTransportOptions({ sysexDelayMs: Number(e.target.value) })
              }
              className="w-full accent-blue-600"
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Pause between queued SysEx packets (0–200 ms).
            </p>
          </div>

          {/* Reply Timeout */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                Reply Timeout
              </span>
              <span className="font-mono tabular-nums text-slate-900 dark:text-white">
                {transportOptions.sysexTimeoutMs} ms
              </span>
            </div>
            <input
              type="range"
              min={250}
              max={5000}
              step={50}
              value={transportOptions.sysexTimeoutMs}
              onChange={(e) =>
                onUpdateTransportOptions({ sysexTimeoutMs: Number(e.target.value) })
              }
              className="w-full accent-blue-600"
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Max wait per attempt before retrying (250–5000 ms).
            </p>
          </div>

          {/* Max Retries */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                Max Attempts
              </span>
              <span className="font-mono tabular-nums text-slate-900 dark:text-white">
                {transportOptions.sysexRetries}×
              </span>
            </div>
            <div className="grid grid-cols-5 gap-1 pt-0.5">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => onUpdateTransportOptions({ sysexRetries: n })}
                  className={`py-1 text-xs font-mono font-semibold rounded border transition-colors ${
                    transportOptions.sysexRetries === n
                      ? 'border-blue-600 bg-blue-600 text-white'
                      : 'border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)]'
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Total attempts per packet before reporting timeout.
            </p>
          </div>
        </div>

        <label className="flex items-center justify-between gap-3 pt-2 border-t border-[var(--md-border)] cursor-pointer">
          <div>
            <span className="block text-xs font-medium text-slate-800 dark:text-slate-100">
              Verify After Send (Read-Back Confirmation)
            </span>
            <span className="block text-[11px] text-slate-500 dark:text-slate-400">
              Requests each block back from MegaDrum after writing to update sync state and catch dropped frames. Disable only for faster one-way bulk transfers.
            </span>
          </div>
          <input
            type="checkbox"
            checked={transportOptions.verifyAfterSend}
            onChange={(e) =>
              onUpdateTransportOptions({ verifyAfterSend: e.target.checked })
            }
            className="rounded border-slate-300 dark:border-slate-600 text-blue-600 shrink-0"
          />
        </label>
      </div>

      {/* Section 3: Auto-Sync on Connect Preferences */}
      <div className="border border-[var(--md-border)] rounded-lg bg-[var(--md-inset)] p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--md-border)] pb-2.5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <div>
              <h3 className="text-xs font-display font-semibold text-slate-900 dark:text-white">
                Connection &amp; Auto-Sync Preferences
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Choose what happens automatically when MegaDrum MIDI ports connect
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onResetTransportOptions}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)]"
          >
            <RotateCcw className="w-3 h-3" />
            Reset Defaults
          </button>
        </div>

        <label className="flex items-center justify-between gap-3 cursor-pointer">
          <div>
            <span className="block text-xs font-medium text-slate-800 dark:text-slate-100">
              Auto-Query Hardware &amp; EEPROM Slots on Connect
            </span>
            <span className="block text-[11px] text-slate-500 dark:text-slate-400">
              Requests Firmware Version (0x05), MCU Type (0x0C), EEPROM Slot Count (0x0E), and Active Slot (0x10) on connect.
            </span>
          </div>
          <input
            type="checkbox"
            checked={transportOptions.autoQueryHardwareOnConnect}
            onChange={(e) =>
              onUpdateTransportOptions({ autoQueryHardwareOnConnect: e.target.checked })
            }
            className="rounded border-slate-300 dark:border-slate-600 text-blue-600 shrink-0"
          />
        </label>

        <div className="space-y-1.5 pt-1">
          <span className="block text-xs font-medium text-slate-800 dark:text-slate-100">
            Full Config Sync (Get All) on Connect
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {AUTO_SYNC_MODES.map((m) => {
              const selected = transportOptions.autoSyncOnConnect === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onUpdateTransportOptions({ autoSyncOnConnect: m.id })}
                  aria-pressed={selected}
                  className={`p-2.5 rounded-md border text-left transition-colors ${
                    selected
                      ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/35'
                      : 'border-[var(--md-border)] bg-[var(--md-panel)] hover:border-blue-400'
                  }`}
                >
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">
                    {m.label}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                    {m.description}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
