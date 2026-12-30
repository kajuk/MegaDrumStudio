import React from 'react';
import { ArrowDownToLine, ArrowUpFromLine, Check, Cpu, Monitor, Moon, ShieldAlert, Sun } from 'lucide-react';
import {
  getMcuCompatibilityInfo,
  getMiscFlagBit0Info,
  GlobalConfig,
  MD_MCU_TYPES,
  MiscConfig,
  ModuleSyncSnapshot,
  PedalFormatCompatMode,
} from '../types/megadrum';
import { getFieldSync, getGlobalSyncSummary, getMiscSyncSummary } from '../utils/syncStatus';
import { AppThemeId, THEME_OPTIONS } from '../utils/theme';
import { SliderParam } from './KitPadsView';
import { ParamLabelRow, SectionSyncBanner, syncInputClass, syncLabelClass } from './SyncIndicator';
import { CustomPadNamesManager } from './CustomPadNamesManager';
import { MidiTransportOptionsPanel } from './MidiTransportOptionsPanel';
import { MidiPortInfo, MidiTransportOptions } from '../hooks/useWebMidi';

interface GlobalMiscViewProps {
  globalConfig: GlobalConfig;
  miscConfig: MiscConfig;
  syncSnapshot: ModuleSyncSnapshot;
  customNames: string[];
  snapCustomNames?: (string | null)[];
  midiConnected: boolean;
  canUseMidiControls: boolean;
  inputs: MidiPortInfo[];
  outputs: MidiPortInfo[];
  selectedInputId: string;
  selectedOutputId: string;
  onSelectInput: (id: string) => void;
  onSelectOutput: (id: string) => void;
  onScanPorts: () => void;
  transportOptions: MidiTransportOptions;
  onUpdateTransportOptions: (patch: Partial<MidiTransportOptions>) => void;
  onResetTransportOptions: () => void;
  chainId: number;
  version: string;
  mcuTypeId: number;
  configMcuTypeId: number;
  detectedMcuTypeId: number | null;
  pedalFormatMode: PedalFormatCompatMode;
  isLegacyPedal: boolean;
  onUpdateMcuTypeId: (mcuTypeId: number) => void;
  onUpdatePedalFormatMode: (mode: PedalFormatCompatMode) => void;
  theme: AppThemeId;
  effectiveTheme: Exclude<AppThemeId, 'system'>;
  onSelectTheme: (theme: AppThemeId) => void;
  onUpdateGlobal: (patch: Partial<GlobalConfig>) => void;
  onUpdateMisc: (patch: Partial<MiscConfig>) => void;
  onUpdateChainId: (chainId: number) => void;
  onUpdateCustomName: (index0Based: number, name: string) => void;
  onGetCustomName: (index0Based: number) => void;
  onSendCustomName: (index0Based: number, name: string) => void;
  onGetAllCustomNames: () => void;
  onSendAllCustomNames: () => void;
  onRevertGlobalToModule: () => void;
  onRevertMiscToModule: () => void;
  onGetGlobal: () => void;
  onSendGlobal: () => void;
  onGetMisc: () => void;
  onSendMisc: () => void;
  onQueryHardware: () => void;
}

export const GlobalMiscView: React.FC<GlobalMiscViewProps> = ({
  globalConfig,
  miscConfig,
  syncSnapshot,
  customNames,
  snapCustomNames,
  midiConnected,
  canUseMidiControls,
  inputs,
  outputs,
  selectedInputId,
  selectedOutputId,
  onSelectInput,
  onSelectOutput,
  onScanPorts,
  transportOptions,
  onUpdateTransportOptions,
  onResetTransportOptions,
  chainId,
  version,
  mcuTypeId,
  configMcuTypeId,
  detectedMcuTypeId,
  pedalFormatMode,
  isLegacyPedal,
  onUpdateMcuTypeId,
  onUpdatePedalFormatMode,
  theme,
  effectiveTheme,
  onSelectTheme,
  onUpdateGlobal,
  onUpdateMisc,
  onUpdateChainId,
  onUpdateCustomName,
  onGetCustomName,
  onSendCustomName,
  onGetAllCustomNames,
  onSendAllCustomNames,
  onRevertGlobalToModule,
  onRevertMiscToModule,
  onGetGlobal,
  onSendGlobal,
  onGetMisc,
  onSendMisc,
  onQueryHardware,
}) => {
  const mcuName = MD_MCU_TYPES[mcuTypeId] || `Unknown (${mcuTypeId})`;
  const effectiveMcuId = detectedMcuTypeId !== null ? detectedMcuTypeId : configMcuTypeId;
  const mcuInfo = getMcuCompatibilityInfo(effectiveMcuId);
  const miscBit0Info = getMiscFlagBit0Info(midiConnected, detectedMcuTypeId);
  const snapGlobal = syncSnapshot.global;
  const snapMisc = syncSnapshot.misc;
  const globalSummary = getGlobalSyncSummary(globalConfig, snapGlobal);
  const miscSummary = getMiscSyncSummary(
    miscConfig,
    snapMisc,
    midiConnected ? detectedMcuTypeId : null
  );

  const fMaxInputs = getFieldSync(globalConfig, snapGlobal, 'maxInputs');
  const fLcdContrast = getFieldSync(globalConfig, snapGlobal, 'lcdContrast');

  const fLatency = getFieldSync(miscConfig, snapMisc, 'latency');
  const fNoteOff = getFieldSync(miscConfig, snapMisc, 'noteOff');
  const fPressroll = getFieldSync(miscConfig, snapMisc, 'pressroll');
  const fOctave = getFieldSync(miscConfig, snapMisc, 'octaveShift');
  const fNoise = getFieldSync(miscConfig, snapMisc, 'noiseFilter');

  return (
    <main className="flex-1 overflow-y-auto p-5 lg:p-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-lg font-display font-semibold text-slate-900 dark:text-white">
              Global Hardware &amp; Trigger Engine
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Configure input count, Chain ID, EEPROM naming, scan latency, and false trigger suppression
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="px-3 py-1.5 rounded border border-[var(--md-border)] bg-[var(--md-panel)] text-xs font-mono tabular-nums text-slate-700 dark:text-slate-300">
              FW: <strong className="text-slate-900 dark:text-white">{version}</strong> · MCU:{' '}
              <strong className="text-slate-900 dark:text-white">{mcuName}</strong>
            </div>
            <button
              type="button"
              onClick={onQueryHardware}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)] transition-colors"
            >
              <Cpu className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              Query Version &amp; MCU
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Global Misc (0x09) */}
          <section className="border border-[var(--md-border)] rounded-lg bg-[var(--md-panel)] p-5 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="space-y-1">
                <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-white">
                  Global Module Settings (SysEx 0x09)
                </h2>
                <SectionSyncBanner
                  state={globalSummary.state}
                  diffCount={globalSummary.diffCount}
                  unknownLabel="Not fetched · Click Get Global"
                  onRevert={snapGlobal ? onRevertGlobalToModule : undefined}
                />
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onGetGlobal}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#171D29] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <ArrowDownToLine className="w-3 h-3 text-blue-600 dark:text-blue-400" />
                  Get Global
                </button>
                <button
                  type="button"
                  onClick={onSendGlobal}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded border tabular-nums transition-colors ${
                    globalSummary.state === 'modified'
                      ? 'font-semibold border-amber-600 bg-amber-600 hover:bg-amber-700 text-white'
                      : 'font-medium border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#171D29] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <ArrowUpFromLine
                    className={`w-3 h-3 ${
                      globalSummary.state === 'modified'
                        ? 'text-white'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  />
                  {globalSummary.state === 'modified'
                    ? `Send Global (${globalSummary.diffCount})`
                    : 'Send Global'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1">
                <ParamLabelRow
                  label="Active Module Inputs"
                  sync={fMaxInputs}
                  onRevert={
                    snapGlobal
                      ? () => onUpdateGlobal({ maxInputs: snapGlobal.maxInputs })
                      : undefined
                  }
                />
                <select
                  value={globalConfig.maxInputs}
                  onChange={(e) => onUpdateGlobal({ maxInputs: Number(e.target.value) })}
                  className={`w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0E121A] border rounded ${syncInputClass(
                    fMaxInputs.state
                  )}`}
                >
                  {Array.from({ length: 20 }, (_, idx) => 18 + idx * 2).map((n) => (
                    <option key={n} value={n}>
                      {n} Inputs ({Math.floor(n / 2)} Kick/Pairs)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  MegaDrum Chain ID (0–3)
                </label>
                <select
                  value={chainId}
                  onChange={(e) => onUpdateChainId(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-[#0E121A] border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                >
                  {[0, 1, 2, 3].map((id) => (
                    <option key={id} value={id}>
                      Chain ID {id}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Config Name (Local Label)
                </label>
                <input
                  type="text"
                  maxLength={12}
                  value={globalConfig.configName}
                  onChange={(e) => onUpdateGlobal({ configName: e.target.value })}
                  className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0E121A] border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Active Hardware Slot (1–16)
                </label>
                <input
                  type="number"
                  min={1}
                  max={16}
                  value={globalConfig.activeSlot}
                  onChange={(e) =>
                    onUpdateGlobal({
                      activeSlot: Math.max(1, Math.min(16, Number(e.target.value) || 1)),
                    })
                  }
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-[#0E121A] border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <SliderParam
                label="LCD Contrast"
                value={globalConfig.lcdContrast}
                min={1}
                max={100}
                unit="%"
                sync={fLcdContrast}
                onRevert={
                  snapGlobal
                    ? () => onUpdateGlobal({ lcdContrast: snapGlobal.lcdContrast })
                    : undefined
                }
                onChange={(v) => onUpdateGlobal({ lcdContrast: v })}
              />
              <SliderParam
                label="Default MIDI Channel"
                value={globalConfig.globalMidiChannel}
                min={1}
                max={16}
                onChange={(v) => onUpdateGlobal({ globalMidiChannel: v })}
              />
            </div>

            <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
              {[
                { key: 'customPadNames', label: 'Enable Custom Pad Names in Module EEPROM' },
                { key: 'customConfigNames', label: 'Enable Custom Config Slot Names' },
                { key: 'midi2ForSysex', label: 'Route SysEx Traffic via Dedicated MIDI2 Port' },
              ].map((item) => {
                const fSync = getFieldSync(
                  globalConfig,
                  snapGlobal,
                  item.key as keyof GlobalConfig
                );
                return (
                  <label
                    key={item.key}
                    className="flex items-center justify-between text-xs cursor-pointer gap-2"
                  >
                    <span className={syncLabelClass(fSync.state)}>{item.label}</span>
                    <div className="flex items-center gap-2 shrink-0">
                      {fSync.state === 'modified' && (
                        <span className="text-[11px] font-mono text-amber-700 dark:text-amber-400">
                          MD:{fSync.moduleValue ? 'On' : 'Off'}
                        </span>
                      )}
                      <input
                        type="checkbox"
                        checked={Boolean(globalConfig[item.key as keyof GlobalConfig])}
                        onChange={(e) =>
                          onUpdateGlobal({
                            [item.key]: e.target.checked,
                          } as Partial<GlobalConfig>)
                        }
                        className="rounded border-slate-300 dark:border-slate-600 text-blue-600"
                      />
                    </div>
                  </label>
                );
              })}
            </div>
          </section>

          {/* Misc / Trigger Engine (0x01) */}
          <section className="border border-[var(--md-border)] rounded-lg bg-[var(--md-panel)] p-5 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="space-y-1">
                <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-white">
                  Trigger Engine &amp; Latency (SysEx 0x01)
                </h2>
                <SectionSyncBanner
                  state={miscSummary.state}
                  diffCount={miscSummary.diffCount}
                  unknownLabel="Not fetched · Click Get Misc"
                  onRevert={snapMisc ? onRevertMiscToModule : undefined}
                />
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onGetMisc}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#171D29] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <ArrowDownToLine className="w-3 h-3 text-blue-600 dark:text-blue-400" />
                  Get Misc
                </button>
                <button
                  type="button"
                  onClick={onSendMisc}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded border tabular-nums transition-colors ${
                    miscSummary.state === 'modified'
                      ? 'font-semibold border-amber-600 bg-amber-600 hover:bg-amber-700 text-white'
                      : 'font-medium border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#171D29] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <ArrowUpFromLine
                    className={`w-3 h-3 ${
                      miscSummary.state === 'modified'
                        ? 'text-white'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  />
                  {miscSummary.state === 'modified'
                    ? `Send Misc (${miscSummary.diffCount})`
                    : 'Send Misc'}
                </button>
              </div>
            </div>

            <div className="space-y-4">
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className={`text-xs font-medium ${syncLabelClass(fLatency.state)}`}>
                    Scan Latency
                  </span>
                  <div className="flex items-center gap-2">
                    {fLatency.state === 'modified' && fLatency.moduleValue !== undefined && (
                      <button
                        type="button"
                        onClick={() => onUpdateMisc({ latency: fLatency.moduleValue! })}
                        className="text-[11px] font-mono tabular-nums text-amber-700 dark:text-amber-400 hover:underline"
                      >
                        MD:{(fLatency.moduleValue / 10).toFixed(1)}ms
                      </button>
                    )}
                    <span className="text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {(miscConfig.latency / 10).toFixed(1)} ms
                    </span>
                  </div>
                </div>
                <input
                  type="range"
                  min={10}
                  max={100}
                  step={5}
                  value={miscConfig.latency}
                  onChange={(e) => onUpdateMisc({ latency: Number(e.target.value) })}
                  className="w-full h-1.5 bg-slate-200 dark:bg-slate-800 rounded-lg cursor-pointer"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Hardware value 10–100 (1.0–10.0 ms). Lower values tighten response; 2.0–3.0 ms gives balanced dynamic resolution.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <SliderParam
                  label="Note Off Delay"
                  value={miscConfig.noteOff}
                  min={2}
                  max={200}
                  unit="ms"
                  sync={fNoteOff}
                  onRevert={
                    snapMisc ? () => onUpdateMisc({ noteOff: snapMisc.noteOff }) : undefined
                  }
                  onChange={(v) =>
                    onUpdateMisc({
                      noteOff: v,
                      pressroll: Math.min(miscConfig.pressroll, v),
                    })
                  }
                />
                <SliderParam
                  label="Pressroll Timeout"
                  value={miscConfig.pressroll}
                  min={0}
                  max={miscConfig.noteOff}
                  unit="ms"
                  sync={fPressroll}
                  onRevert={
                    snapMisc ? () => onUpdateMisc({ pressroll: snapMisc.pressroll }) : undefined
                  }
                  onChange={(v) => onUpdateMisc({ pressroll: v })}
                />
                <SliderParam
                  label="Octave Shift"
                  value={miscConfig.octaveShift}
                  min={0}
                  max={4}
                  sync={fOctave}
                  onRevert={
                    snapMisc ? () => onUpdateMisc({ octaveShift: snapMisc.octaveShift }) : undefined
                  }
                  onChange={(v) => onUpdateMisc({ octaveShift: v })}
                />
                <SliderParam
                  label="Noise Filter Level"
                  value={miscConfig.noiseFilter}
                  min={0}
                  max={9}
                  sync={fNoise}
                  onRevert={
                    snapMisc ? () => onUpdateMisc({ noiseFilter: snapMisc.noiseFilter }) : undefined
                  }
                  onChange={(v) => onUpdateMisc({ noiseFilter: v })}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                {[
                  {
                    key: 'allGainsLow',
                    label: miscBit0Info.label,
                    title: miscBit0Info.description,
                    disabled: miscBit0Info.disabled,
                    isUnusedBit0: miscBit0Info.mode === 'unused',
                  },
                  { key: 'altFalseTrSupp', label: 'Alt False Trigger Supp' },
                  { key: 'inputsPriority', label: 'Inputs Priority' },
                  { key: 'altNoteChoking', label: 'Alt Note Choking' },
                  { key: 'midiThru', label: 'MIDI Thru Enabled' },
                  { key: 'sendTriggeredIn', label: 'Send Triggered Input (Auto-Select on Hit)' },
                  { key: 'bigVuMeter', label: 'Big VU Meter on LCD' },
                  { key: 'bigVuSplit', label: 'Split Big VU Meter' },
                  { key: 'quickAccess', label: 'Quick Access Navigation' },
                ].map((item) => {
                  const fSync = item.isUnusedBit0
                    ? { state: 'in_sync' as const }
                    : getFieldSync(miscConfig, snapMisc, item.key as keyof MiscConfig);
                  return (
                    <label
                      key={item.key}
                      title={item.title}
                      className={`flex items-center justify-between text-xs gap-2 ${
                        item.disabled ? 'cursor-not-allowed opacity-55' : 'cursor-pointer'
                      }`}
                    >
                      <span
                        className={
                          item.disabled
                            ? 'text-slate-400 dark:text-slate-500'
                            : syncLabelClass(fSync.state)
                        }
                      >
                        {item.label}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {!item.disabled && fSync.state === 'modified' && (
                          <span className="text-[11px] font-mono text-amber-700 dark:text-amber-400">
                            MD:{fSync.moduleValue ? 'On' : 'Off'}
                          </span>
                        )}
                        <input
                          type="checkbox"
                          disabled={item.disabled}
                          checked={
                            item.isUnusedBit0
                              ? false
                              : Boolean(miscConfig[item.key as keyof MiscConfig])
                          }
                          onChange={(e) => {
                            if (item.disabled) return;
                            onUpdateMisc({
                              [item.key]: e.target.checked,
                            } as Partial<MiscConfig>);
                          }}
                          className="rounded border-slate-300 dark:border-slate-600 text-blue-600 disabled:cursor-not-allowed"
                        />
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
          </section>
        </div>

        {/* Legacy Hardware & Firmware Compatibility */}
        <section className="border border-[var(--md-border)] rounded-lg bg-[var(--md-panel)] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--md-border)] pb-3">
            <div>
              <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                Legacy Hardware &amp; Firmware Compatibility
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Configure target MCU profile (Atmega644 / Atmega1284 / STM32) and 79-byte legacy vs. 95-byte modern Hi-Hat Pedal SysEx framing
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
              Active Packet: <strong>{isLegacyPedal ? '79B Legacy (5-Zone)' : '95B Modern (7-Zone)'}</strong>
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Target MCU Profile {detectedMcuTypeId !== null ? '(Hardware Detected)' : '(Offline / Export Target)'}
              </label>
              <select
                value={effectiveMcuId}
                disabled={midiConnected && detectedMcuTypeId !== null}
                onChange={(e) => onUpdateMcuTypeId(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0E121A] border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100 disabled:opacity-65"
              >
                {MD_MCU_TYPES.map((label, idx) => (
                  <option key={label} value={idx}>
                    {idx} — {label}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {mcuInfo.notes}
              </p>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Hi-Hat Pedal SysEx Format (Cmd 0x02)
              </label>
              <select
                value={pedalFormatMode}
                onChange={(e) => onUpdatePedalFormatMode(e.target.value as PedalFormatCompatMode)}
                className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0E121A] border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
              >
                <option value="auto">
                  Auto-Detect from MCU / Firmware ({isLegacyPedal ? 'Currently Legacy 79B' : 'Currently Modern 95B'})
                </option>
                <option value="modern_95b">Modern 95-Byte (7-Zone: Semi-Open 2 &amp; Half-Open 2)</option>
                <option value="legacy_79b">Legacy 79-Byte (Pre-2017 / STM32F205TEST1 / 5-Zone)</option>
              </select>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Incoming legacy shorter SysEx frames (Misc, Pad, 3rd Zone, and 79B Pedal) and legacy MDM .mds files are decoded automatically.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
            <div className="p-3 rounded-md border border-[var(--md-border)] bg-[var(--md-inset)] space-y-0.5">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Positional Sensing Map</div>
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                {mcuInfo.positionalInputsSummary}
              </div>
            </div>
            <div className="p-3 rounded-md border border-[var(--md-border)] bg-[var(--md-inset)] space-y-0.5">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Custom EEPROM Pad Names</div>
              <div className="text-xs font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                Up to {mcuInfo.maxCustomPadNames} names (8 chars each)
              </div>
            </div>
            <div className="p-3 rounded-md border border-[var(--md-border)] bg-[var(--md-inset)] space-y-0.5">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Pedal SysEx Frame Size</div>
              <div className="text-xs font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {isLegacyPedal ? '79 bytes (5 Hi-Hat Zones)' : '95 bytes (7 Hi-Hat Zones)'}
              </div>
            </div>
          </div>
        </section>

        {/* Dedicated MIDI2 / MIDI Thru Port Routing & SysEx Transport Options */}
        <section className="border border-[var(--md-border)] rounded-lg bg-[var(--md-panel)] p-5 space-y-4">
          <div className="border-b border-[var(--md-border)] pb-3">
            <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-white">
              MIDI2 / MIDI Thru Routing &amp; SysEx Transport Options
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Configure secondary MIDI2 ports, low-latency Software MIDI Thru forwarding, SysEx delay/timeout/retries, and Auto-Sync on Connect
            </p>
          </div>
          <MidiTransportOptionsPanel
            inputs={inputs}
            outputs={outputs}
            selectedInputId={selectedInputId}
            selectedOutputId={selectedOutputId}
            onSelectInput={onSelectInput}
            onSelectOutput={onSelectOutput}
            onScanPorts={onScanPorts}
            midiConnected={midiConnected}
            canUseMidiControls={canUseMidiControls}
            transportOptions={transportOptions}
            onUpdateTransportOptions={onUpdateTransportOptions}
            onResetTransportOptions={onResetTransportOptions}
            hardwareMidi2ForSysex={globalConfig.midi2ForSysex}
            onToggleHardwareMidi2ForSysex={(enabled) =>
              onUpdateGlobal({ midi2ForSysex: enabled })
            }
          />
        </section>

        {/* Custom EEPROM Pad Names (SysEx 0x08) */}
        <section className="border border-[var(--md-border)] rounded-lg bg-[var(--md-panel)] p-5">
          <CustomPadNamesManager
            customNames={customNames}
            snapCustomNames={snapCustomNames}
            mcuTypeId={mcuTypeId}
            customPadNamesEnabled={globalConfig.customPadNames}
            midiConnected={midiConnected}
            onUpdateCustomName={onUpdateCustomName}
            onGetCustomName={onGetCustomName}
            onSendCustomName={onSendCustomName}
            onGetAllCustomNames={onGetAllCustomNames}
            onSendAllCustomNames={onSendAllCustomNames}
            onEnableCustomPadNames={() => onUpdateGlobal({ customPadNames: true })}
          />
        </section>

        {/* UI Appearance & Theme */}
        <section className="border border-[var(--md-border)] rounded-lg bg-[var(--md-panel)] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--md-border)] pb-3">
            <div>
              <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-white">
                Interface Appearance &amp; Theme
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Choose Light, Warm Light, Dark, Midnight OLED, or follow your operating system setting automatically
              </p>
            </div>
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
              {theme === 'system' ? (
                <Monitor className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              ) : effectiveTheme === 'dark' || effectiveTheme === 'midnight' ? (
                <Moon className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              ) : (
                <Sun className="w-3.5 h-3.5 text-amber-600" />
              )}
              <span>
                Active: {THEME_OPTIONS.find((t) => t.id === theme)?.label}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {THEME_OPTIONS.map((opt) => {
              const selected = theme === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onSelectTheme(opt.id)}
                  aria-pressed={selected}
                  className={`p-3 rounded-lg border text-left transition-colors flex flex-col gap-2.5 ${
                    selected
                      ? 'border-blue-600 bg-blue-50/60 dark:bg-blue-950/35'
                      : 'border-[var(--md-border)] bg-[var(--md-inset)] hover:border-blue-400'
                  }`}
                >
                  {/* Visual Preview Bar */}
                  <div
                    className="h-12 w-full rounded border overflow-hidden grid grid-cols-[1fr_2fr]"
                    style={{ borderColor: opt.swatchBorder }}
                    aria-hidden="true"
                  >
                    {opt.id === 'system' ? (
                      <>
                        <div className="bg-slate-100 p-1.5 flex flex-col justify-between">
                          <span className="w-4 h-1 rounded-xs bg-slate-300" />
                          <span className="w-6 h-1.5 rounded-xs bg-blue-600" />
                        </div>
                        <div className="bg-[#0b0e14] p-1.5 flex flex-col justify-between">
                          <span className="w-10 h-1 rounded-xs bg-slate-700" />
                          <span className="w-8 h-1.5 rounded-xs bg-blue-500" />
                        </div>
                      </>
                    ) : (
                      <>
                        <div
                          className="p-1.5 flex flex-col gap-1 border-r"
                          style={{
                            backgroundColor: opt.swatchCanvas,
                            borderColor: opt.swatchBorder,
                          }}
                        >
                          <span
                            className="w-full h-1.5 rounded-xs opacity-60"
                            style={{ backgroundColor: opt.swatchBorder }}
                          />
                          <span
                            className="w-3/4 h-1.5 rounded-xs opacity-45"
                            style={{ backgroundColor: opt.swatchBorder }}
                          />
                        </div>
                        <div
                          className="p-1.5 flex flex-col justify-between"
                          style={{ backgroundColor: opt.swatchPanel }}
                        >
                          <span
                            className="w-10 h-1.5 rounded-xs opacity-60"
                            style={{ backgroundColor: opt.swatchBorder }}
                          />
                          <div className="flex items-center justify-end gap-1">
                            <span
                              className="w-5 h-2 rounded-xs"
                              style={{ backgroundColor: opt.swatchAccent }}
                            />
                          </div>
                        </div>
                      </>
                    )}
                  </div>

                  <div className="space-y-0.5">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-semibold text-slate-900 dark:text-white">
                        {opt.label}
                      </span>
                      {selected && (
                        <Check className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                      {opt.description}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </main>
  );
};
