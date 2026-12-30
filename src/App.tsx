import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TopBar, WorkspaceTab } from './components/TopBar';
import { WorkspaceToolbar } from './components/WorkspaceToolbar';
import { KitPadsView, LastTriggeredInputInfo } from './components/KitPadsView';
import { PedalView } from './components/PedalView';
import { CurvesView } from './components/CurvesView';
import { GlobalMiscView } from './components/GlobalMiscView';
import { MidiLogView } from './components/MidiLogView';
import { SysexMonitorView } from './components/SysexMonitorView';
import {
  ConnectionPopupData,
  ConnectionStatusPopup,
} from './components/ConnectionStatusPopup';
import { MidiAlertModal } from './components/MidiAlertModal';
import { CustomPadNamesModal } from './components/CustomPadNamesModal';
import { MidiOptionsModal } from './components/MidiOptionsModal';
import { NoteMapModal } from './components/NoteMapModal';
import {
  CrossPadCopyModal,
  CrossPadCopyMode,
  CrossPadCopyRequest,
} from './components/CrossPadCopyModal';
import {
  PartialConfigModal,
  PartialConfigModalMode,
} from './components/PartialConfigModal';
import { ConfigDiffModal } from './components/ConfigDiffModal';
import { ShortcutsModal } from './components/ShortcutsModal';
import { NoteMapProvider } from './contexts/NoteMapContext';
import { DiffSectionGroup } from './utils/configDiff';
import { cloneConfig, FACTORY_PRESETS } from './data/presets';
import {
  getPairPadIds,
  serializePadOrPairMdp,
} from './utils/partialConfig';
import { SysexBatchResult, SysexTaskItem, useWebMidi } from './hooks/useWebMidi';
import {
  ActiveHit,
  getMaxCustomPadNames,
  GlobalConfig,
  isLegacyPedalFormat,
  MD_MCU_TYPES,
  MegaDrumConfig,
  MiscConfig,
  ModuleSyncSnapshot,
  PadConfig,
  PedalConfig,
  PedalFormatCompatMode,
  PositionalConfig,
  ThirdZoneConfig,
  ZoneMode,
} from './types/megadrum';
import {
  createEmptySyncSnapshot,
  getTotalModifiedCount,
  pruneSnapshotToHardware,
  updateSnapshotFromDecodedSysex,
} from './utils/syncStatus';
import { playDrumSound } from './utils/drumAudio';
import {
  applyIncomingSysexPacket,
  buildFullConfigSyxFile,
  buildLoadSlotSysex,
  buildRequest3rdSysex,
  buildRequestConfigCountSysex,
  buildRequestConfigCurrentSysex,
  buildRequestConfigNameSysex,
  buildRequestCurveSysex,
  buildRequestCustomNameSysex,
  buildRequestGlobalMiscSysex,
  buildRequestMcuSysex,
  buildRequestMiscSysex,
  buildRequestPadSysex,
  buildRequestPedalRawSysex,
  buildRequestPedalSysex,
  buildRequestPosSysex,
  buildRequestVersionSysex,
  buildSaveConfigNameSysex,
  buildSaveCustomNameSysex,
  buildSaveSlotSysex,
  calculateMaxEEPROMSlots,
  encode3rdSysex,
  encodeCurveSysex,
  encodeGlobalMiscSysex,
  encodeMiscSysex,
  encodePadSysex,
  encodePedalSysex,
  encodePositionalSysex,
  formatBytesHex,
  getSysexPosIdForInput,
  MD_SYSEX_CMD,
  parseMds,
  serializeMds,
  splitSysexStream,
} from './utils/sysex';

import {
  AppThemeId,
  applyThemeToDocument,
  getSavedTheme,
  resolveEffectiveTheme,
} from './utils/theme';

const STORAGE_KEY = 'megadrum_studio_config_v2';
const LIVE_UPDATES_STORAGE_KEY = 'megadrum_studio_live_updates_v1';
const AUTO_SELECT_STORAGE_KEY = 'megadrum_studio_auto_select_hit_v1';
const DOCKED_MONITOR_STORAGE_KEY = 'megadrum_studio_docked_monitor_v1';
const AUDIO_ENABLED_STORAGE_KEY = 'megadrum_studio_audio_enabled_v1';

function downloadBlob(data: BlobPart, filename: string, mime: string) {
  const blob = new Blob([data], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function isValidConfigV2(obj: unknown): obj is MegaDrumConfig {
  if (!obj || typeof obj !== 'object') return false;
  const c = obj as Partial<MegaDrumConfig>;
  return (
    Array.isArray(c.pads) &&
    c.pads.length === 55 &&
    Array.isArray(c.thirdZones) &&
    c.thirdZones.length === 27 &&
    Array.isArray(c.positionals) &&
    c.positionals.length === 55 &&
    Array.isArray(c.curves) &&
    c.curves.length === 16 &&
    typeof c.global?.maxInputs === 'number' &&
    typeof c.pedal?.hhInput === 'number'
  );
}

function normalizeConfig(c: MegaDrumConfig): MegaDrumConfig {
  const customNames = Array.from({ length: 32 }, (_, i) =>
    typeof c.customNames?.[i] === 'string' ? c.customNames[i].slice(0, 8) : `Custom${i + 1}`
  );
  return {
    ...c,
    customNames,
  };
}

function buildTasksForLiveBlocks(
  keys: string[],
  cfg: MegaDrumConfig,
  overrideMcuTypeId?: number | null
): SysexTaskItem[] {
  const uniqueKeys = Array.from(new Set(keys));
  const ch = cfg.chainId;
  const effectiveMcu = overrideMcuTypeId ?? cfg.mcuTypeId;
  const tasks: SysexTaskItem[] = [];

  for (const key of uniqueKeys) {
    if (key === 'global') {
      tasks.push({
        kind: 'send',
        packet: encodeGlobalMiscSysex(cfg),
        verifyRequest: buildRequestGlobalMiscSysex(ch),
        expectedCmd: MD_SYSEX_CMD.GLOBAL_MISC,
        label: 'Global Misc',
      });
    } else if (key === 'misc') {
      tasks.push({
        kind: 'send',
        packet: encodeMiscSysex(cfg, effectiveMcu),
        verifyRequest: buildRequestMiscSysex(ch),
        expectedCmd: MD_SYSEX_CMD.MISC,
        label: 'Misc',
      });
    } else if (key === 'pedal') {
      tasks.push({
        kind: 'send',
        packet: encodePedalSysex(cfg),
        verifyRequest: buildRequestPedalSysex(ch),
        expectedCmd: MD_SYSEX_CMD.PEDAL,
        label: 'Hi-Hat Pedal',
      });
    } else if (key.startsWith('pad:')) {
      const idx = Number(key.slice(4));
      const pad = cfg.pads[idx];
      if (pad) {
        tasks.push({
          kind: 'send',
          packet: encodePadSysex(pad, ch),
          verifyRequest: buildRequestPadSysex(idx, ch),
          expectedCmd: MD_SYSEX_CMD.PAD,
          expectedId: idx + 1,
          label: `Input ${idx + 1}`,
        });
      }
    } else if (key.startsWith('third:')) {
      const zIdx = Number(key.slice(6));
      const zone = cfg.thirdZones[zIdx];
      if (zone) {
        tasks.push({
          kind: 'send',
          packet: encode3rdSysex(zone, ch),
          verifyRequest: buildRequest3rdSysex(zIdx, ch),
          expectedCmd: MD_SYSEX_CMD.THIRD_ZONE,
          expectedId: zIdx,
          label: `3rd Zone (Pair ${zIdx + 1})`,
        });
      }
    } else if (key.startsWith('pos:')) {
      const idx = Number(key.slice(4));
      const posId = getSysexPosIdForInput(idx, effectiveMcu);
      if (posId !== null && cfg.positionals[idx]) {
        tasks.push({
          kind: 'send',
          packet: encodePositionalSysex(cfg.positionals[idx], posId, ch),
          verifyRequest: buildRequestPosSysex(posId, ch),
          expectedCmd: MD_SYSEX_CMD.POS,
          expectedId: posId,
          label: `Positional ${idx + 1}`,
        });
      }
    } else if (key.startsWith('curve:')) {
      const cIdx = Number(key.slice(6));
      const curve = cfg.curves[cIdx];
      if (curve) {
        tasks.push({
          kind: 'send',
          packet: encodeCurveSysex(cIdx, curve.points, ch),
          verifyRequest: buildRequestCurveSysex(cIdx, ch),
          expectedCmd: MD_SYSEX_CMD.CURVE,
          expectedId: cIdx,
          label: `Curve ${cIdx + 1}`,
        });
      }
    } else if (key.startsWith('customName:')) {
      const nIdx = Number(key.slice(11));
      const name = cfg.customNames?.[nIdx];
      if (Number.isInteger(nIdx) && nIdx >= 0 && typeof name === 'string') {
        tasks.push({
          kind: 'send',
          packet: buildSaveCustomNameSysex(nIdx, name, ch),
          verifyRequest: buildRequestCustomNameSysex(nIdx, ch),
          expectedCmd: MD_SYSEX_CMD.CUSTOM_NAME,
          expectedId: nIdx,
          label: `Custom Pad Name ${nIdx + 1}`,
        });
      }
    }
  }

  return tasks;
}

export default function App() {
  const [theme, setTheme] = useState<AppThemeId>(() => getSavedTheme());
  const [effectiveTheme, setEffectiveTheme] = useState<Exclude<AppThemeId, 'system'>>(() =>
    resolveEffectiveTheme(getSavedTheme())
  );

  const [config, setConfig] = useState<MegaDrumConfig>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (isValidConfigV2(parsed)) return normalizeConfig(parsed);
      }
    } catch {
      // Ignore corrupt storage
    }
    return cloneConfig(FACTORY_PRESETS[0].config);
  });

  const [moduleSnapshot, setModuleSnapshot] = useState<ModuleSyncSnapshot>(() =>
    createEmptySyncSnapshot()
  );

  const configRef = useRef(config);
  configRef.current = config;

  const [selectedPresetId, setSelectedPresetId] = useState<string>(FACTORY_PRESETS[0].id);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('pads');
  const [selectedPairIndex, setSelectedPairIndex] = useState<number>(2); // Snare (In 4+5)
  const [audioEnabled, setAudioEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(AUDIO_ENABLED_STORAGE_KEY);
      if (saved === 'false') return false;
      if (saved === 'true') return true;
    } catch {
      // Ignore storage errors
    }
    return true;
  });
  const [activeHit, setActiveHit] = useState<ActiveHit | null>(null);
  const [livePedalPosition, setLivePedalPosition] = useState<number>(24);
  const [lastRawAdc, setLastRawAdc] = useState<number | null>(null);
  const [syncFlash, setSyncFlash] = useState<boolean>(false);
  const [notice, setNotice] = useState<{ text: string; isError?: boolean } | null>(null);
  const [connectionPopup, setConnectionPopup] = useState<ConnectionPopupData | null>(null);
  const [alertModalOpen, setAlertModalOpen] = useState<boolean>(false);
  const [customNamesModalOpen, setCustomNamesModalOpen] = useState<boolean>(false);
  const [midiOptionsModalOpen, setMidiOptionsModalOpen] = useState<boolean>(false);
  const [noteMapModalOpen, setNoteMapModalOpen] = useState<boolean>(false);
  const [diffModalOpen, setDiffModalOpen] = useState<boolean>(false);
  const [shortcutsModalOpen, setShortcutsModalOpen] = useState<boolean>(false);
  const [autoSyncPromptOpen, setAutoSyncPromptOpen] = useState<boolean>(false);

  // 40-step grouped Undo / Redo history stack
  const historyPastRef = useRef<MegaDrumConfig[]>([]);
  const historyFutureRef = useRef<MegaDrumConfig[]>([]);
  const lastRecordedConfigRef = useRef<MegaDrumConfig>(cloneConfig(config));
  const lastHistoryPushAtRef = useRef<number>(0);
  const skipHistoryRef = useRef<boolean>(false);
  const [historyState, setHistoryState] = useState<{ canUndo: boolean; canRedo: boolean }>({
    canUndo: false,
    canRedo: false,
  });
  const [showDockedMonitor, setShowDockedMonitor] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(DOCKED_MONITOR_STORAGE_KEY);
      if (saved === 'true') return true;
      if (saved === 'false') return false;
    } catch {
      // ignore storage errors
    }
    return typeof window !== 'undefined' ? window.innerWidth >= 1280 : false;
  });
  const [crossPadCopyModal, setCrossPadCopyModal] = useState<{
    open: boolean;
    mode: CrossPadCopyMode;
    pairIndex: number;
    padId?: number;
  }>({
    open: false,
    mode: 'pair',
    pairIndex: 2,
  });
  const [partialConfigModal, setPartialConfigModal] = useState<{
    open: boolean;
    mode: PartialConfigModalMode;
    initialFile: File | null;
  }>({
    open: false,
    mode: 'import',
    initialFile: null,
  });
  const [autoSelectOnHit, setAutoSelectOnHit] = useState<boolean>(() => {
    try {
      return localStorage.getItem(AUTO_SELECT_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const autoSelectOnHitRef = useRef<boolean>(autoSelectOnHit);
  autoSelectOnHitRef.current = autoSelectOnHit;
  const [lastTriggeredInput, setLastTriggeredInput] = useState<LastTriggeredInputInfo | null>(null);
  const lastHardwareTriggeredAtRef = useRef<number>(0);
  const lastAlertKeyRef = useRef<string>('');
  const [connectTriggerId, setConnectTriggerId] = useState<number>(0);
  const [detectedHardware, setDetectedHardware] = useState<{
    version: string | null;
    mcuTypeId: number | null;
  }>({ version: null, mcuTypeId: null });
  const [liveUpdates, setLiveUpdates] = useState<boolean>(() => {
    try {
      return localStorage.getItem(LIVE_UPDATES_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const inBatchRef = useRef<boolean>(false);
  const pendingIdentifyPopupRef = useRef<boolean>(false);
  const liveUpdatesRef = useRef<boolean>(liveUpdates);
  liveUpdatesRef.current = liveUpdates;
  const dirtyBlocksRef = useRef<Set<string>>(new Set());
  const liveFlushTimerRef = useRef<number | null>(null);
  const liveSendInFlightRef = useRef<boolean>(false);
  const connectionPhaseRef = useRef<string>('disconnected');
  const flushLiveUpdatesRef = useRef<() => void>(() => {});

  const showNotice = useCallback((text: string, isError = false) => {
    setNotice({ text, isError });
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 4200);
    return () => clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    setEffectiveTheme(applyThemeToDocument(theme));

    if (theme !== 'system' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = () => {
      setEffectiveTheme(applyThemeToDocument('system'));
    };
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    } catch {
      // Ignore quota errors
    }
  }, [config]);

  const isFirstConfigEffectRef = useRef<boolean>(true);

  useEffect(() => {
    if (isFirstConfigEffectRef.current) {
      isFirstConfigEffectRef.current = false;
      lastRecordedConfigRef.current = cloneConfig(config);
      return;
    }
    if (skipHistoryRef.current) {
      skipHistoryRef.current = false;
      lastRecordedConfigRef.current = cloneConfig(config);
      return;
    }
    const prevSnap = lastRecordedConfigRef.current;
    const now = Date.now();
    if (historyPastRef.current.length === 0 || now - lastHistoryPushAtRef.current > 650) {
      historyPastRef.current.push(cloneConfig(prevSnap));
      if (historyPastRef.current.length > 40) {
        historyPastRef.current.shift();
      }
    }
    lastHistoryPushAtRef.current = now;
    lastRecordedConfigRef.current = cloneConfig(config);
    historyFutureRef.current = [];
    setHistoryState({
      canUndo: historyPastRef.current.length > 0,
      canRedo: false,
    });
  }, [config]);

  const handleUndo = useCallback(() => {
    const prevSnap = historyPastRef.current.pop();
    if (!prevSnap) return;
    historyFutureRef.current.push(cloneConfig(configRef.current));
    if (historyFutureRef.current.length > 40) {
      historyFutureRef.current.shift();
    }
    skipHistoryRef.current = true;
    lastHistoryPushAtRef.current = 0;
    setConfig(prevSnap);
    setSelectedPresetId('custom');
    setHistoryState({
      canUndo: historyPastRef.current.length > 0,
      canRedo: historyFutureRef.current.length > 0,
    });
    showNotice('Undo applied');
  }, [showNotice]);

  const handleRedo = useCallback(() => {
    const nextSnap = historyFutureRef.current.pop();
    if (!nextSnap) return;
    historyPastRef.current.push(cloneConfig(configRef.current));
    if (historyPastRef.current.length > 40) {
      historyPastRef.current.shift();
    }
    skipHistoryRef.current = true;
    lastHistoryPushAtRef.current = 0;
    setConfig(nextSnap);
    setSelectedPresetId('custom');
    setHistoryState({
      canUndo: historyPastRef.current.length > 0,
      canRedo: historyFutureRef.current.length > 0,
    });
    showNotice('Redo applied');
  }, [showNotice]);

  useEffect(() => {
    try {
      localStorage.setItem(LIVE_UPDATES_STORAGE_KEY, liveUpdates ? 'true' : 'false');
    } catch {
      // Ignore quota errors
    }
  }, [liveUpdates]);

  useEffect(() => {
    try {
      localStorage.setItem(AUTO_SELECT_STORAGE_KEY, autoSelectOnHit ? 'true' : 'false');
    } catch {
      // Ignore quota errors
    }
  }, [autoSelectOnHit]);

  useEffect(() => {
    try {
      localStorage.setItem(DOCKED_MONITOR_STORAGE_KEY, showDockedMonitor ? 'true' : 'false');
    } catch {
      // Ignore quota errors
    }
  }, [showDockedMonitor]);

  useEffect(() => {
    try {
      localStorage.setItem(AUDIO_ENABLED_STORAGE_KEY, audioEnabled ? 'true' : 'false');
    } catch {
      // Ignore quota errors
    }
  }, [audioEnabled]);

  // Keep selectedPairIndex within valid range whenever active inputs count changes
  useEffect(() => {
    const maxPairIdx = Math.max(0, Math.floor(config.global.maxInputs / 2) - 1);
    setSelectedPairIndex((prev) => (prev > maxPairIdx ? maxPairIdx : prev));
  }, [config.global.maxInputs]);

  const selectInputByPadId = useCallback((padId: number, source: 'cc' | 'sysex' | 'note') => {
    const maxPadId = Math.min(55, Math.max(1, configRef.current.global.maxInputs - 1));
    const clampedPadId = Math.max(1, Math.min(maxPadId, padId));
    const pairIdx = clampedPadId <= 1 ? 0 : Math.floor(clampedPadId / 2);
    const zone: 'head' | 'rim' = clampedPadId > 1 && (clampedPadId & 1) === 1 ? 'rim' : 'head';
    const now = Date.now();

    if (source === 'cc' || source === 'sysex') {
      lastHardwareTriggeredAtRef.current = now;
      setActiveHit((prev) => ({
        padId: clampedPadId,
        zone,
        velocity: prev && prev.padId === clampedPadId && now - prev.timestamp < 80 ? prev.velocity : 100,
        timestamp: now,
      }));
    }

    setLastTriggeredInput({ padId: clampedPadId, source, timestamp: now });

    if (autoSelectOnHitRef.current) {
      setSelectedPairIndex(pairIdx);
    }
  }, []);

  const handleIncomingSysex = useCallback(
    (packet: Uint8Array) => {
      const current = configRef.current;
      const res = applyIncomingSysexPacket(packet, current);
      if (res) {
        if (res.triggeredInputId !== undefined) {
          selectInputByPadId(res.triggeredInputId, 'sysex');
          return;
        }
        if (res.pedalRawLevel !== undefined) {
          setLastRawAdc(res.pedalRawLevel);
        }
        if (res.cmd === MD_SYSEX_CMD.VERSION) {
          setDetectedHardware((prev) => ({ ...prev, version: res.updated.version }));
        } else if (res.cmd === MD_SYSEX_CMD.MCU_TYPE) {
          setDetectedHardware((prev) => ({ ...prev, mcuTypeId: res.updated.mcuTypeId }));
        }
        if (
          res.detectedLegacyPedal &&
          (!current.legacyPedalFormat || current.legacyPedalFormat === 'auto')
        ) {
          res.updated.legacyPedalFormat = 'legacy_79b';
        }
        if (!liveSendInFlightRef.current) {
          configRef.current = res.updated;
          skipHistoryRef.current = true;
          setConfig(res.updated);
        }
        setModuleSnapshot((prevSnap) => {
          const updatedSnap = updateSnapshotFromDecodedSysex(prevSnap, res, packet);
          if (res.cmd === MD_SYSEX_CMD.GLOBAL_MISC || res.cmd === MD_SYSEX_CMD.MCU_TYPE) {
            return pruneSnapshotToHardware(updatedSnap, res.updated, res.updated.mcuTypeId);
          }
          return updatedSnap;
        });
        if (!inBatchRef.current) {
          showNotice(res.description);
        }
      }
    },
    [selectInputByPadId, showNotice]
  );

  const handleIncomingNote = useCallback(
    (channel: number, note: number, velocity: number) => {
      const activePads = config.pads.slice(0, Math.min(55, config.global.maxInputs - 1));
      const matchingPad = activePads.find(
        (p) =>
          !p.disabled &&
          (p.note === note || p.altNote === note || p.pressrollNote === note) &&
          p.midiChannel === channel
      );
      if (matchingPad) {
        const zone = matchingPad.id > 1 && (matchingPad.id & 1) === 1 ? 'rim' : 'head';
        setActiveHit({ padId: matchingPad.id, zone, velocity, timestamp: Date.now() });
        if (autoSelectOnHitRef.current && Date.now() - lastHardwareTriggeredAtRef.current > 120) {
          selectInputByPadId(matchingPad.id, 'note');
        }
      } else {
        const matching3rdIdx = config.thirdZones.findIndex(
          (z) => !z.disabled && (z.note === note || z.dampenedNote === note)
        );
        if (matching3rdIdx >= 0) {
          const leftPadId = matching3rdIdx * 2 + 2;
          setActiveHit({ padId: leftPadId, zone: 'bell', velocity, timestamp: Date.now() });
          if (autoSelectOnHitRef.current && Date.now() - lastHardwareTriggeredAtRef.current > 120) {
            selectInputByPadId(leftPadId, 'note');
          }
        }
      }
      if (audioEnabled) {
        playDrumSound(note, velocity);
      }
    },
    [audioEnabled, config.global.maxInputs, config.pads, config.thirdZones, selectInputByPadId]
  );

  const handleIncomingCC = useCallback(
    (_channel: number, cc: number, value: number) => {
      if (cc === config.pedal.cc) {
        setLivePedalPosition(value);
      }
    },
    [config.pedal.cc]
  );

  const handleTriggeredInput = useCallback(
    (padId: number, source: 'cc' | 'sysex') => {
      selectInputByPadId(padId, source);
    },
    [selectInputByPadId]
  );

  const midi = useWebMidi({
    onIncomingSysex: handleIncomingSysex,
    onIncomingNote: handleIncomingNote,
    onIncomingCC: handleIncomingCC,
    onTriggeredInput: handleTriggeredInput,
  });

  connectionPhaseRef.current = midi.connectionPhase;

  const flushLiveUpdates = useCallback(async () => {
    if (liveFlushTimerRef.current !== null) {
      window.clearTimeout(liveFlushTimerRef.current);
      liveFlushTimerRef.current = null;
    }
    if (!liveUpdatesRef.current || connectionPhaseRef.current !== 'connected') {
      dirtyBlocksRef.current.clear();
      return;
    }
    if (inBatchRef.current || liveSendInFlightRef.current) {
      liveFlushTimerRef.current = window.setTimeout(() => {
        flushLiveUpdatesRef.current();
      }, 140);
      return;
    }
    if (dirtyBlocksRef.current.size === 0) return;

    const keys = Array.from(dirtyBlocksRef.current);
    dirtyBlocksRef.current.clear();

    const cfg = configRef.current;
    const tasks = buildTasksForLiveBlocks(keys, cfg);

    if (tasks.length === 0) return;

    liveSendInFlightRef.current = true;
    inBatchRef.current = true;
    const res = await midi.runSysexQueue(tasks, {
      abortOnFirstTimeout: true,
    });
    inBatchRef.current = false;
    liveSendInFlightRef.current = false;

    if (res.ok) {
      setSyncFlash(true);
      window.setTimeout(() => setSyncFlash(false), 900);
    } else {
      const errMsg =
        res.reason === 'midi_not_open'
          ? 'Live Update paused: MIDI ports are not open.'
          : res.reason === 'timeout'
          ? `Live Update timeout for "${res.failedLabel || 'parameter'}". Check USB cable, MIDI ports, and Chain ID.`
          : `Live Update stopped (${res.completed}/${res.total} sent).`;
      showNotice(errMsg, true);
    }

    if (
      dirtyBlocksRef.current.size > 0 &&
      liveUpdatesRef.current &&
      connectionPhaseRef.current === 'connected'
    ) {
      liveFlushTimerRef.current = window.setTimeout(() => {
        flushLiveUpdatesRef.current();
      }, 80);
    }
  }, [midi, showNotice]);

  flushLiveUpdatesRef.current = flushLiveUpdates;

  const enqueueLiveBlocks = useCallback((keys: string[]) => {
    if (!liveUpdatesRef.current || connectionPhaseRef.current !== 'connected') return;
    for (const key of keys) {
      dirtyBlocksRef.current.add(key);
    }
    if (liveFlushTimerRef.current !== null) {
      window.clearTimeout(liveFlushTimerRef.current);
    }
    liveFlushTimerRef.current = window.setTimeout(() => {
      flushLiveUpdatesRef.current();
    }, 140);
  }, []);

  const handleToggleLiveUpdates = useCallback(() => {
    setLiveUpdates((prev) => {
      const next = !prev;
      if (!next) {
        if (liveFlushTimerRef.current !== null) {
          window.clearTimeout(liveFlushTimerRef.current);
          liveFlushTimerRef.current = null;
        }
        dirtyBlocksRef.current.clear();
        showNotice('Live Updates disabled');
      } else if (midi.connectionPhase !== 'connected') {
        showNotice('Live Updates enabled — connect MegaDrum MIDI ports to auto-send changes');
      } else {
        showNotice('Live Updates enabled — parameter edits will auto-send to MegaDrum');
      }
      return next;
    });
  }, [midi.connectionPhase, showNotice]);

  useEffect(() => {
    if (!liveUpdates || midi.connectionPhase !== 'connected') {
      if (liveFlushTimerRef.current !== null) {
        window.clearTimeout(liveFlushTimerRef.current);
        liveFlushTimerRef.current = null;
      }
      dirtyBlocksRef.current.clear();
    }
  }, [liveUpdates, midi.connectionPhase]);

  useEffect(() => {
    return () => {
      if (liveFlushTimerRef.current !== null) {
        window.clearTimeout(liveFlushTimerRef.current);
      }
    };
  }, []);

  const executeQueue = useCallback(
    async (
      tasks: SysexTaskItem[],
      successMessage: (res: SysexBatchResult) => string,
      options?: {
        maxRetries?: number;
        timeoutMs?: number;
        delayMs?: number;
        verifyAfterSend?: boolean;
        abortOnFirstTimeout?: boolean;
      }
    ): Promise<SysexBatchResult> => {
      inBatchRef.current = true;
      const res = await midi.runSysexQueue(tasks, options);
      inBatchRef.current = false;

      if (res.ok) {
        setSyncFlash(true);
        setTimeout(() => setSyncFlash(false), 1600);
        showNotice(successMessage(res));
      } else {
        const errMsg =
          res.reason === 'midi_not_open'
            ? 'MIDI ports are NOT open. Click Connect MIDI and select your MegaDrum In/Out ports.'
            : res.reason === 'timeout'
            ? `No SysEx response from MegaDrum for "${res.failedLabel || 'request'}". Check USB cable, MIDI In/Out ports, and Chain ID.`
            : `SysEx operation stopped (${res.completed}/${res.total} completed).`;
        showNotice(errMsg, true);
      }
      return res;
    },
    [midi, showNotice]
  );

  const midiRef = useRef(midi);
  midiRef.current = midi;
  const handleGetAllRef = useRef<() => Promise<void>>(async () => {});

  const handleDismissConnectionPopup = useCallback(() => {
    setConnectionPopup(null);
  }, []);

  const handleDisconnectMidi = useCallback(() => {
    pendingIdentifyPopupRef.current = false;
    setConnectionPopup(null);
    setAutoSyncPromptOpen(false);
    setDetectedHardware({ version: null, mcuTypeId: null });
    setModuleSnapshot(createEmptySyncSnapshot());
    midiRef.current.disconnect();
  }, []);

  useEffect(() => {
    if (!midi.connected) {
      setAutoSyncPromptOpen(false);
      setDetectedHardware({ version: null, mcuTypeId: null });
      setModuleSnapshot(createEmptySyncSnapshot());
    }
  }, [midi.connected]);

  const handleConnectMidi = useCallback(async () => {
    setConnectionPopup(null);
    const result = await midi.connect();
    showNotice(result.message, !result.ok);
    if (!result.ok) {
      pendingIdentifyPopupRef.current = false;
      setConnectionPopup({
        id: Date.now(),
        status: 'error',
        title: 'Failed to Connect to MegaDrum',
        message: result.message,
        canRequestPermission: !midiRef.current.sysexAllowed || !midiRef.current.hasMidiAccess,
      });
    } else {
      pendingIdentifyPopupRef.current = true;
      setConnectTriggerId((c) => c + 1);
    }
    return result;
  }, [midi, showNotice]);

  const handleRequestMidiPermission = useCallback(async () => {
    const result = await midi.scanPorts({ userTriggered: true });
    showNotice(result.message, !result.ok);
    if (result.ok) {
      setConnectionPopup(null);
    }
    return result;
  }, [midi, showNotice]);

  useEffect(() => {
    if (!pendingIdentifyPopupRef.current || connectTriggerId === 0) return;

    if (midi.connectionPhase === 'connected') {
      pendingIdentifyPopupRef.current = false;

      const identifyConnectedMegaDrum = async () => {
        const currentMidi = midiRef.current;
        const transport = currentMidi.transportOptions;
        const ch = configRef.current.chainId;

        if (!transport.autoQueryHardwareOnConnect) {
          if (transport.autoSyncOnConnect === 'auto') {
            void handleGetAllRef.current();
          } else if (transport.autoSyncOnConnect === 'prompt') {
            setAutoSyncPromptOpen(true);
          }
          return;
        }

        inBatchRef.current = true;
        const res = await currentMidi.runSysexQueue(
          [
            {
              kind: 'request',
              packet: buildRequestVersionSysex(ch),
              expectedCmd: MD_SYSEX_CMD.VERSION,
              label: 'Firmware Version',
            },
            {
              kind: 'request',
              packet: buildRequestMcuSysex(ch),
              expectedCmd: MD_SYSEX_CMD.MCU_TYPE,
              label: 'MCU Type',
            },
            {
              kind: 'request',
              packet: buildRequestConfigCountSysex(ch),
              expectedCmd: MD_SYSEX_CMD.CONFIG_COUNT,
              label: 'EEPROM Config Count',
            },
            {
              kind: 'request',
              packet: buildRequestConfigCurrentSysex(ch),
              expectedCmd: MD_SYSEX_CMD.CONFIG_CURRENT,
              label: 'Active EEPROM Slot',
            },
          ],
          { abortOnFirstTimeout: true }
        );
        inBatchRef.current = false;

        if (midiRef.current.connectionPhase !== 'connected') return;

        if (res.ok) {
          let fwVersion = 'Unknown';
          let mcuId = 0;
          let updatedCfg = configRef.current;
          for (const pkt of res.responses) {
            const decoded = applyIncomingSysexPacket(pkt, updatedCfg);
            if (decoded?.cmd === MD_SYSEX_CMD.VERSION) {
              fwVersion = decoded.updated.version;
              updatedCfg = decoded.updated;
            } else if (decoded?.cmd === MD_SYSEX_CMD.MCU_TYPE) {
              mcuId = decoded.updated.mcuTypeId;
              updatedCfg = decoded.updated;
            } else if (
              decoded?.cmd === MD_SYSEX_CMD.CONFIG_COUNT ||
              decoded?.cmd === MD_SYSEX_CMD.CONFIG_CURRENT
            ) {
              updatedCfg = decoded.updated;
            }
          }
          configRef.current = updatedCfg;
          skipHistoryRef.current = true;
          setConfig(updatedCfg);
          const latestMidi = midiRef.current;
          const inName = latestMidi.inputs.find((i) => i.id === latestMidi.selectedInputId)?.name;
          const outName = latestMidi.outputs.find((o) => o.id === latestMidi.selectedOutputId)?.name;
          const portsLabel =
            inName && outName ? `${inName} / ${outName}` : inName || outName || undefined;

          setConnectionPopup({
            id: Date.now(),
            status: 'success',
            firmwareVersion: fwVersion,
            hardwareName: MD_MCU_TYPES[mcuId] || `Unknown (${mcuId})`,
            chainId: ch,
            portsLabel,
          });

          const latestSyncMode = latestMidi.transportOptions.autoSyncOnConnect;
          if (latestSyncMode === 'auto') {
            void handleGetAllRef.current();
          } else if (latestSyncMode === 'prompt') {
            setAutoSyncPromptOpen(true);
          }
        } else {
          const errMsg =
            res.reason === 'timeout'
              ? `MIDI ports opened, but MegaDrum did not respond to Firmware/Hardware identification (${res.failedLabel || 'Version'}). Check USB/MIDI ports, power, and Chain ID (${ch}).`
              : 'MIDI ports opened, but could not verify MegaDrum Firmware and Hardware version.';
          setConnectionPopup({
            id: Date.now(),
            status: 'error',
            title: 'MegaDrum Not Responding',
            message: errMsg,
          });
        }
      };

      void identifyConnectedMegaDrum();
      return;
    }

    if (
      midi.connectionPhase === 'partial' ||
      midi.connectionPhase === 'sysex_blocked' ||
      midi.connectionPhase === 'no_ports' ||
      midi.connectionPhase === 'error'
    ) {
      pendingIdentifyPopupRef.current = false;
      setConnectionPopup({
        id: Date.now(),
        status: 'error',
        title: 'Failed to Connect to MegaDrum',
        message: midiRef.current.connectionMessage,
        canRequestPermission:
          midi.connectionPhase === 'sysex_blocked' || midi.connectionPhase === 'error',
      });
    }
  }, [connectTriggerId, midi.connectionPhase]);

  // Trigger pad audition sound
  const handleTriggerPad = useCallback(
    (padId: number, zone: 'head' | 'rim' | 'bell' = 'head') => {
      const pad = config.pads[padId - 1];
      if (!pad) return;

      let note = pad.note;
      if (zone === 'bell' && padId >= 2) {
        const pairIdx = Math.floor(padId / 2);
        const z = config.thirdZones[pairIdx - 1];
        if (z && z.note > 0) note = z.note;
      }

      const velocity = 98 + Math.floor(Math.random() * 24);
      setActiveHit({ padId, zone, velocity, timestamp: Date.now() });
      if (audioEnabled && note > 0) {
        playDrumSound(note, velocity);
      }
      midi.logSimulatedEvent({
        direction: 'out',
        type: 'note',
        channel: pad.midiChannel,
        note,
        velocity,
        summary: `Audition ${pad.name} (${zone}) · Note #${note} Vel ${velocity}`,
        rawHex: formatBytesHex([0x90 | ((pad.midiChannel - 1) & 0x0f), note & 0x7f, velocity & 0x7f]),
      });
    },
    [audioEnabled, config.pads, config.thirdZones, midi]
  );

  // Simulate MegaDrum Positional Sensing (CC #16 immediately preceding Note On)
  const handleSimulatePositionalHit = useCallback(
    (cc16Value: number) => {
      const clampedCc = Math.max(0, Math.min(127, Math.round(cc16Value)));
      const targetPadId = selectedPairIndex === 0 ? 1 : selectedPairIndex * 2;
      const pad = config.pads[targetPadId - 1] || config.pads[3] || config.pads[0];
      if (!pad) return;
      const ch = pad.midiChannel;
      const zoneLabel = clampedCc < 43 ? 'Center' : clampedCc < 85 ? 'Mid' : 'Edge';
      midi.logSimulatedEvent({
        direction: 'out',
        type: 'cc',
        channel: ch,
        cc: 16,
        ccValue: clampedCc,
        summary: `Positional CC #16 (${zoneLabel}) = ${clampedCc}`,
        rawHex: formatBytesHex([0xb0 | ((ch - 1) & 0x0f), 16, clampedCc & 0x7f]),
      });
      handleTriggerPad(pad.id, 'head');
    },
    [config.pads, handleTriggerPad, midi, selectedPairIndex]
  );

  // Config mutators
  const handleUpdatePad = useCallback(
    (padId: number, patch: Partial<PadConfig>) => {
      const applyLinkedPatch = (p: PadConfig): PadConfig => {
        const merged: PadConfig = { ...p, ...patch };
        if (patch.altNoteLinked === true) {
          merged.altNote = merged.note;
        }
        if (patch.pressrollNoteLinked === true) {
          merged.pressrollNote = merged.note;
        }
        if (patch.note !== undefined) {
          if (merged.altNoteLinked && patch.altNote === undefined) {
            merged.altNote = merged.note;
          }
          if (merged.pressrollNoteLinked && patch.pressrollNote === undefined) {
            merged.pressrollNote = merged.note;
          }
        }
        return merged;
      };

      const prevPad = configRef.current.pads[padId - 1];
      const nextPad = prevPad ? applyLinkedPatch(prevPad) : null;

      setSelectedPresetId('custom');
      setConfig((prev) => ({
        ...prev,
        pads: prev.pads.map((p) => (p.id === padId ? applyLinkedPatch(p) : p)),
      }));

      const nonWireKeys = new Set(['name', 'altNoteLinked', 'pressrollNoteLinked']);
      const wireChanged =
        Object.keys(patch).some((k) => !nonWireKeys.has(k)) ||
        (prevPad !== undefined &&
          nextPad !== null &&
          (nextPad.altNote !== prevPad.altNote ||
            nextPad.pressrollNote !== prevPad.pressrollNote));
      if (wireChanged) {
        enqueueLiveBlocks([`pad:${padId - 1}`]);
      }
    },
    [enqueueLiveBlocks]
  );

  const handleBatchUpdatePads = useCallback(
    (padIds: number[], patch: Partial<PadConfig>) => {
      if (padIds.length === 0) return;
      const targetSet = new Set(padIds);
      const applyLinkedPatch = (p: PadConfig): PadConfig => {
        const merged: PadConfig = { ...p, ...patch };
        if (patch.altNoteLinked === true) merged.altNote = merged.note;
        if (patch.pressrollNoteLinked === true) merged.pressrollNote = merged.note;
        if (patch.note !== undefined) {
          if (merged.altNoteLinked && patch.altNote === undefined) merged.altNote = merged.note;
          if (merged.pressrollNoteLinked && patch.pressrollNote === undefined) {
            merged.pressrollNote = merged.note;
          }
        }
        return merged;
      };

      setSelectedPresetId('custom');
      setConfig((prev) => ({
        ...prev,
        pads: prev.pads.map((p) => (targetSet.has(p.id) ? applyLinkedPatch(p) : p)),
      }));
      enqueueLiveBlocks(padIds.map((id) => `pad:${id - 1}`));
      showNotice(`Updated ${padIds.length} input${padIds.length === 1 ? '' : 's'}`);
    },
    [enqueueLiveBlocks, showNotice]
  );

  const handleRevertSelectedInputs = useCallback(
    (padIds: number[]) => {
      if (padIds.length === 0) return;
      let revertedCount = 0;
      setConfig((prev) => {
        const next = cloneConfig(prev);
        for (const padId of padIds) {
          const idx = padId - 1;
          const snapPad = moduleSnapshot.pads[idx];
          const snapPos = moduleSnapshot.positionals[idx];
          let touched = false;
          if (snapPad && next.pads[idx]) {
            next.pads[idx] = { ...snapPad };
            touched = true;
          }
          if (snapPos && next.positionals[idx]) {
            next.positionals[idx] = { ...snapPos };
            touched = true;
          }
          if (touched) revertedCount++;
        }
        return next;
      });
      if (revertedCount > 0) {
        showNotice(
          `Reverted ${revertedCount} input${revertedCount === 1 ? '' : 's'} to MegaDrum module state`
        );
      } else {
        showNotice('No synced MegaDrum snapshot for the selected inputs — click Get All first', true);
      }
    },
    [moduleSnapshot.pads, moduleSnapshot.positionals, showNotice]
  );

  const handleSendSelectedInputs = useCallback(
    async (padIds: number[]) => {
      if (padIds.length === 0) return;
      const cfg = configRef.current;
      const effectiveMcu = detectedHardware.mcuTypeId ?? cfg.mcuTypeId;
      const keys: string[] = [];
      for (const padId of padIds) {
        const idx = padId - 1;
        if (idx < 0 || idx >= cfg.pads.length) continue;
        keys.push(`pad:${idx}`);
        if (getSysexPosIdForInput(idx, effectiveMcu) !== null) {
          keys.push(`pos:${idx}`);
        }
      }
      const tasks = buildTasksForLiveBlocks(keys, cfg, effectiveMcu);
      if (tasks.length === 0) return;
      await executeQueue(
        tasks,
        (r) =>
          `Sent & verified ${padIds.length} selected input${padIds.length === 1 ? '' : 's'} (${r.completed} blocks)`
      );
    },
    [detectedHardware.mcuTypeId, executeQueue]
  );

  const handleSendModifiedBlocks = useCallback(
    async (liveBlocks: string[]) => {
      const cfg = configRef.current;
      const effectiveMcu = detectedHardware.mcuTypeId ?? cfg.mcuTypeId;
      const tasks = buildTasksForLiveBlocks(liveBlocks, cfg, effectiveMcu);
      if (tasks.length === 0) {
        showNotice('No modified SysEx blocks to send');
        return;
      }
      await executeQueue(
        tasks,
        (r) =>
          `Sent & verified ${r.completed} modified block${r.completed === 1 ? '' : 's'} on MegaDrum`
      );
    },
    [detectedHardware.mcuTypeId, executeQueue, showNotice]
  );

  const handleJumpToDiffSection = useCallback((section: DiffSectionGroup) => {
    setDiffModalOpen(false);
    if (section.sectionKind === 'global' || section.sectionKind === 'misc') {
      setActiveTab('global');
    } else if (section.sectionKind === 'pedal') {
      setActiveTab('pedal');
    } else if (section.sectionKind === 'curve') {
      setActiveTab('curves');
    } else if (section.sectionKind === 'customNames') {
      setCustomNamesModalOpen(true);
    } else if (section.sectionKind === 'pair') {
      if (section.pairIndex !== undefined) {
        setSelectedPairIndex(section.pairIndex);
      }
      setActiveTab('pads');
    }
  }, []);

  const handleUpdate3rdZone = useCallback(
    (pairIndex: number, patch: Partial<ThirdZoneConfig>) => {
      const zIdx = pairIndex - 1;
      const applyLinkedThirdPatch = (z: ThirdZoneConfig): ThirdZoneConfig => {
        const merged: ThirdZoneConfig = { ...z, ...patch };
        if (patch.altNoteLinked === true) {
          merged.altNote = merged.note;
        }
        if (patch.pressrollNoteLinked === true) {
          merged.pressrollNote = merged.note;
        }
        if (patch.note !== undefined) {
          if (merged.altNoteLinked && patch.altNote === undefined) {
            merged.altNote = merged.note;
          }
          if (merged.pressrollNoteLinked && patch.pressrollNote === undefined) {
            merged.pressrollNote = merged.note;
          }
        }
        return merged;
      };

      const prevZone = configRef.current.thirdZones[zIdx];
      const nextZone = prevZone ? applyLinkedThirdPatch(prevZone) : null;

      setSelectedPresetId('custom');
      setConfig((prev) => ({
        ...prev,
        thirdZones: prev.thirdZones.map((z, idx) =>
          idx === zIdx ? applyLinkedThirdPatch(z) : z
        ),
      }));

      const nonWireKeys = new Set(['altNoteLinked', 'pressrollNoteLinked']);
      const wireChanged =
        Object.keys(patch).some((k) => !nonWireKeys.has(k)) ||
        (prevZone !== undefined &&
          nextZone !== null &&
          (nextZone.altNote !== prevZone.altNote ||
            nextZone.pressrollNote !== prevZone.pressrollNote));
      if (wireChanged) {
        enqueueLiveBlocks([`third:${zIdx}`]);
      }
    },
    [enqueueLiveBlocks]
  );

  const handleUpdatePositional = useCallback(
    (padId: number, patch: Partial<PositionalConfig>) => {
      const pIdx = padId - 1;
      setSelectedPresetId('custom');
      setConfig((prev) => ({
        ...prev,
        positionals: prev.positionals.map((pos, idx) => (idx === pIdx ? { ...pos, ...patch } : pos)),
      }));
      enqueueLiveBlocks([`pos:${pIdx}`]);
    },
    [enqueueLiveBlocks]
  );

  const handleCrossPadCopy = useCallback(
    (req: CrossPadCopyRequest) => {
      const isLeftInput = (id: number) => id >= 2 && id % 2 === 0;
      const isRightInput = (id: number) => id >= 3 && id % 2 === 1;

      const copyPadFields = (src: PadConfig, dst: PadConfig): PadConfig => {
        const next: PadConfig = { ...dst };
        if (req.includeDynamics) {
          next.disabled = src.disabled;
          next.curve = src.curve;
          next.threshold = src.threshold;
          next.retrigger = src.retrigger;
          next.levelMax = src.levelMax;
          next.minScan = src.minScan;
          next.autoLevel = src.autoLevel;
          next.gain = src.gain;
          next.dynTime = src.dynTime;
          next.dynLevel = src.dynLevel;
          next.compression = src.compression;
          next.shift = src.shift;
          next.rollSmoothLevel = src.rollSmoothLevel;
          next.extraFalseSupp = src.extraFalseSupp;
        }
        if (req.includeWiringAndXtalk) {
          next.midiChannel = src.midiChannel;
          next.padFunction = src.padFunction;
          next.xtalkLevel = src.xtalkLevel;
          next.xtalkGroup = src.xtalkGroup;
          if (isLeftInput(src.id) && isLeftInput(dst.id)) {
            next.dual = src.dual;
            next.threeWay = src.threeWay;
          }
          if (isRightInput(src.id) && isRightInput(dst.id)) {
            next.type = src.type;
          }
        }
        if (req.includeNotes) {
          next.note = src.note;
          next.altNote = src.altNote;
          next.pressrollNote = src.pressrollNote;
          next.altNoteLinked = src.altNoteLinked;
          next.pressrollNoteLinked = src.pressrollNoteLinked;
        }
        if (req.includeHardwareName) {
          next.customNameIndex = src.customNameIndex;
        }
        return next;
      };

      const copyThirdZoneFields = (
        src: ThirdZoneConfig,
        dst: ThirdZoneConfig
      ): ThirdZoneConfig => {
        const next: ThirdZoneConfig = { ...dst };
        if (req.includeDynamics || req.includeWiringAndXtalk) {
          next.disabled = src.disabled;
          next.threshold = src.threshold;
        }
        if (req.includeNotes) {
          next.note = src.note;
          next.altNote = src.altNote;
          next.pressrollNote = src.pressrollNote;
          next.dampenedNote = src.dampenedNote;
          next.altNoteLinked = src.altNoteLinked;
          next.pressrollNoteLinked = src.pressrollNoteLinked;
        }
        return next;
      };

      const copyPositionalFields = (
        src: PositionalConfig,
        dst: PositionalConfig
      ): PositionalConfig => ({
        ...dst,
        level: src.level,
        low: src.low,
        high: src.high,
      });

      const liveBlocks = new Set<string>();
      const copyAnyPadParam =
        req.includeDynamics ||
        req.includeWiringAndXtalk ||
        req.includeNotes ||
        req.includeHardwareName;

      if (req.mode === 'input') {
        if (req.targetPadIds.length === 0) return;
        const srcIdx = req.sourcePadId - 1;
        setSelectedPresetId('custom');
        setConfig((prev) => {
          const next = cloneConfig(prev);
          const srcPad = next.pads[srcIdx];
          const srcPos = next.positionals[srcIdx];
          if (!srcPad) return prev;

          for (const targetPadId of req.targetPadIds) {
            const dstIdx = targetPadId - 1;
            if (dstIdx === srcIdx || !next.pads[dstIdx]) continue;
            if (copyAnyPadParam) {
              next.pads[dstIdx] = copyPadFields(srcPad, next.pads[dstIdx]);
            }
            if (req.includePositional && srcPos && next.positionals[dstIdx]) {
              next.positionals[dstIdx] = copyPositionalFields(srcPos, next.positionals[dstIdx]);
            }
          }
          return next;
        });

        for (const targetPadId of req.targetPadIds) {
          const dstIdx = targetPadId - 1;
          if (dstIdx === srcIdx || dstIdx < 0 || dstIdx >= 55) continue;
          if (copyAnyPadParam) liveBlocks.add(`pad:${dstIdx}`);
          if (req.includePositional) liveBlocks.add(`pos:${dstIdx}`);
        }
        if (liveBlocks.size > 0) {
          enqueueLiveBlocks(Array.from(liveBlocks));
        }
        showNotice(
          `Copied settings from In ${String(req.sourcePadId).padStart(2, '0')} to ${req.targetPadIds.length} input${req.targetPadIds.length === 1 ? '' : 's'}`
        );
        return;
      }

      if (req.targetPairIndices.length === 0) return;
      const srcPair = req.sourcePairIndex;
      const srcHeadIdx = srcPair === 0 ? 0 : srcPair * 2 - 1;
      const srcRimIdx = srcPair === 0 ? -1 : srcPair * 2;
      const srcThirdIdx = srcPair === 0 ? -1 : srcPair - 1;

      setSelectedPresetId('custom');
      setConfig((prev) => {
        const next = cloneConfig(prev);
        const srcHead = next.pads[srcHeadIdx];
        const srcRim = srcRimIdx >= 0 ? next.pads[srcRimIdx] : undefined;
        const srcThird = srcThirdIdx >= 0 ? next.thirdZones[srcThirdIdx] : undefined;
        const srcPosHead = next.positionals[srcHeadIdx];
        const srcPosRim = srcRimIdx >= 0 ? next.positionals[srcRimIdx] : undefined;

        for (const targetPair of req.targetPairIndices) {
          if (targetPair === srcPair) continue;
          const dstHeadIdx = targetPair === 0 ? 0 : targetPair * 2 - 1;
          const dstRimIdx = targetPair === 0 ? -1 : targetPair * 2;
          const dstThirdIdx = targetPair === 0 ? -1 : targetPair - 1;

          if (req.includeHead && copyAnyPadParam && srcHead && next.pads[dstHeadIdx]) {
            next.pads[dstHeadIdx] = copyPadFields(srcHead, next.pads[dstHeadIdx]);
          }
          if (
            req.includeRim &&
            copyAnyPadParam &&
            srcRim &&
            dstRimIdx >= 0 &&
            next.pads[dstRimIdx]
          ) {
            next.pads[dstRimIdx] = copyPadFields(srcRim, next.pads[dstRimIdx]);
          }
          if (
            req.includeThirdZone &&
            (req.includeDynamics || req.includeWiringAndXtalk || req.includeNotes) &&
            srcThird &&
            dstThirdIdx >= 0 &&
            next.thirdZones[dstThirdIdx]
          ) {
            next.thirdZones[dstThirdIdx] = copyThirdZoneFields(
              srcThird,
              next.thirdZones[dstThirdIdx]
            );
          }
          if (req.includePositional) {
            if (srcPosHead && next.positionals[dstHeadIdx]) {
              next.positionals[dstHeadIdx] = copyPositionalFields(
                srcPosHead,
                next.positionals[dstHeadIdx]
              );
            }
            if (srcPosRim && dstRimIdx >= 0 && next.positionals[dstRimIdx]) {
              next.positionals[dstRimIdx] = copyPositionalFields(
                srcPosRim,
                next.positionals[dstRimIdx]
              );
            }
          }
        }
        return next;
      });

      for (const targetPair of req.targetPairIndices) {
        if (targetPair === srcPair) continue;
        const dstHeadIdx = targetPair === 0 ? 0 : targetPair * 2 - 1;
        const dstRimIdx = targetPair === 0 ? -1 : targetPair * 2;
        const dstThirdIdx = targetPair === 0 ? -1 : targetPair - 1;

        if (req.includeHead && copyAnyPadParam) liveBlocks.add(`pad:${dstHeadIdx}`);
        if (req.includeRim && copyAnyPadParam && srcRimIdx >= 0 && dstRimIdx >= 0) {
          liveBlocks.add(`pad:${dstRimIdx}`);
        }
        if (
          req.includeThirdZone &&
          (req.includeDynamics || req.includeWiringAndXtalk || req.includeNotes) &&
          srcThirdIdx >= 0 &&
          dstThirdIdx >= 0
        ) {
          liveBlocks.add(`third:${dstThirdIdx}`);
        }
        if (req.includePositional) {
          liveBlocks.add(`pos:${dstHeadIdx}`);
          if (srcRimIdx >= 0 && dstRimIdx >= 0) {
            liveBlocks.add(`pos:${dstRimIdx}`);
          }
        }
      }

      if (liveBlocks.size > 0) {
        enqueueLiveBlocks(Array.from(liveBlocks));
      }
      const srcLabel = srcPair === 0 ? 'Kick (In 01)' : `Pair ${srcPair}`;
      showNotice(
        `Copied settings from ${srcLabel} to ${req.targetPairIndices.length} pair${req.targetPairIndices.length === 1 ? '' : 's'}`
      );
    },
    [enqueueLiveBlocks, showNotice]
  );

  const handleApplyZoneTemplate = useCallback(
    (pairIndex: number, template: ZoneMode) => {
      if (pairIndex <= 0) return;
      const leftIdx = pairIndex * 2 - 1;
      const rightIdx = pairIndex * 2;
      const zIdx = pairIndex - 1;
      setSelectedPresetId('custom');

      setConfig((prev) => {
        const next = cloneConfig(prev);
        const left = next.pads[leftIdx];
        const right = next.pads[rightIdx];
        const third = next.thirdZones[zIdx];
        if (!left || !right || !third) return prev;

        if (template === 'single') {
          left.dual = false;
          left.threeWay = false;
          right.type = false;
          right.disabled = true;
          third.disabled = true;
        } else if (template === 'dual_piezo') {
          left.dual = true;
          left.threeWay = false;
          left.disabled = false;
          right.type = false; // Piezo
          right.disabled = false;
          third.disabled = false;
        } else if (template === 'piezo_switch') {
          left.dual = true;
          left.threeWay = false;
          left.disabled = false;
          right.type = true; // Switch
          right.disabled = false;
          third.disabled = true;
        } else if (template === 'three_way_roland') {
          left.dual = false;
          left.threeWay = true;
          left.disabled = false;
          right.type = true; // Switch
          right.disabled = false;
          third.disabled = false;
          if (third.note === 0) third.note = 53; // Ride Bell fallback
          if (third.dampenedNote === 0) third.dampenedNote = left.note;
        } else if (template === 'three_way_yamaha') {
          left.dual = true;
          left.threeWay = false;
          left.disabled = false;
          right.type = true; // Switch
          right.disabled = false;
          third.disabled = false;
          if (third.note === 0) third.note = 53;
          if (third.dampenedNote === 0) third.dampenedNote = left.note;
        }
        return next;
      });
      enqueueLiveBlocks([`pad:${leftIdx}`, `pad:${rightIdx}`, `third:${zIdx}`]);
      showNotice(`Applied ${template.replace(/_/g, ' ')} template to Pair ${pairIndex}`);
    },
    [enqueueLiveBlocks, showNotice]
  );

  const handleResetPair = useCallback(
    (pairIndex: number) => {
      const def = FACTORY_PRESETS[0].config;
      setConfig((prev) => {
        const next = cloneConfig(prev);
        if (pairIndex === 0) {
          next.pads[0] = { ...def.pads[0] };
          next.positionals[0] = { ...def.positionals[0] };
        } else {
          const lIdx = pairIndex * 2 - 1;
          const rIdx = pairIndex * 2;
          const zIdx = pairIndex - 1;
          if (def.pads[lIdx]) next.pads[lIdx] = { ...def.pads[lIdx] };
          if (def.pads[rIdx]) next.pads[rIdx] = { ...def.pads[rIdx] };
          if (def.thirdZones[zIdx]) next.thirdZones[zIdx] = { ...def.thirdZones[zIdx] };
          if (def.positionals[lIdx]) next.positionals[lIdx] = { ...def.positionals[lIdx] };
          if (def.positionals[rIdx]) next.positionals[rIdx] = { ...def.positionals[rIdx] };
        }
        return next;
      });
      if (pairIndex === 0) {
        enqueueLiveBlocks(['pad:0', 'pos:0']);
      } else {
        const lIdx = pairIndex * 2 - 1;
        const rIdx = pairIndex * 2;
        const zIdx = pairIndex - 1;
        enqueueLiveBlocks([`pad:${lIdx}`, `pad:${rIdx}`, `third:${zIdx}`, `pos:${lIdx}`, `pos:${rIdx}`]);
      }
      showNotice(
        pairIndex === 0
          ? 'Input 1 (Kick) reset to factory defaults'
          : `Pair ${pairIndex} reset to factory defaults`
      );
    },
    [enqueueLiveBlocks, showNotice]
  );

  const handleUpdatePedal = useCallback(
    (patch: Partial<PedalConfig>) => {
      setSelectedPresetId('custom');
      setConfig((prev) => ({ ...prev, pedal: { ...prev.pedal, ...patch } }));
      enqueueLiveBlocks(['pedal']);
    },
    [enqueueLiveBlocks]
  );

  const handleUpdateCurve = useCallback(
    (curveIdx: number, points: number[]) => {
      setSelectedPresetId('custom');
      setConfig((prev) => ({
        ...prev,
        curves: prev.curves.map((c, idx) => (idx === curveIdx ? { ...c, points } : c)),
      }));
      enqueueLiveBlocks([`curve:${curveIdx}`]);
    },
    [enqueueLiveBlocks]
  );

  const handleQueryConfigCount = useCallback(async () => {
    const ch = configRef.current.chainId;
    await executeQueue(
      [
        {
          kind: 'request',
          packet: buildRequestConfigCountSysex(ch),
          expectedCmd: MD_SYSEX_CMD.CONFIG_COUNT,
          label: 'EEPROM Config Count',
        },
      ],
      () => `Synced EEPROM Config Count from MegaDrum`
    );
  }, [executeQueue]);

  const handleUpdateGlobal = useCallback(
    (patch: Partial<GlobalConfig>) => {
      setSelectedPresetId('custom');
      setConfig((prev) => ({ ...prev, global: { ...prev.global, ...patch } }));
      enqueueLiveBlocks(['global']);

      if (
        (patch.maxInputs !== undefined ||
          patch.customPadNames !== undefined ||
          patch.customConfigNames !== undefined) &&
        midiRef.current.connectionPhase === 'connected'
      ) {
        setTimeout(() => {
          void handleQueryConfigCount();
        }, 300);
      }
    },
    [enqueueLiveBlocks, handleQueryConfigCount]
  );

  const handleUpdateMisc = useCallback(
    (patch: Partial<MiscConfig>) => {
      setSelectedPresetId('custom');
      setConfig((prev) => ({ ...prev, misc: { ...prev.misc, ...patch } }));
      enqueueLiveBlocks(['misc']);
    },
    [enqueueLiveBlocks]
  );

  const handleUpdateChainId = useCallback((chainId: number) => {
    setConfig((prev) => ({ ...prev, chainId: Math.max(0, Math.min(3, chainId)) }));
    setModuleSnapshot(createEmptySyncSnapshot());
    setDetectedHardware({ version: null, mcuTypeId: null });
  }, []);

  const handleRevertPairToModule = useCallback(
    (pairIdx: number) => {
      setConfig((prev) => {
        const next = cloneConfig(prev);
        if (pairIdx === 0) {
          if (moduleSnapshot.pads[0]) next.pads[0] = { ...moduleSnapshot.pads[0] };
          if (moduleSnapshot.positionals[0])
            next.positionals[0] = { ...moduleSnapshot.positionals[0] };
        } else {
          const lIdx = pairIdx * 2 - 1;
          const rIdx = pairIdx * 2;
          const zIdx = pairIdx - 1;
          if (moduleSnapshot.pads[lIdx]) next.pads[lIdx] = { ...moduleSnapshot.pads[lIdx]! };
          if (moduleSnapshot.pads[rIdx]) next.pads[rIdx] = { ...moduleSnapshot.pads[rIdx]! };
          if (moduleSnapshot.thirdZones[zIdx])
            next.thirdZones[zIdx] = { ...moduleSnapshot.thirdZones[zIdx]! };
          if (moduleSnapshot.positionals[lIdx])
            next.positionals[lIdx] = { ...moduleSnapshot.positionals[lIdx]! };
          if (moduleSnapshot.positionals[rIdx])
            next.positionals[rIdx] = { ...moduleSnapshot.positionals[rIdx]! };
        }
        return next;
      });
      showNotice(
        pairIdx === 0
          ? 'Reverted Input 1 (Kick) to MegaDrum module state'
          : `Reverted Pair ${pairIdx} to MegaDrum module state`
      );
    },
    [moduleSnapshot, showNotice]
  );

  const handleRevertPedalToModule = useCallback(() => {
    if (!moduleSnapshot.pedal) return;
    setConfig((prev) => ({ ...prev, pedal: { ...moduleSnapshot.pedal! } }));
    showNotice('Reverted Hi-Hat Pedal settings to MegaDrum module state');
  }, [moduleSnapshot.pedal, showNotice]);

  const handleRevertCurveToModule = useCallback(
    (curveIdx: number) => {
      const snapCurve = moduleSnapshot.curves[curveIdx];
      if (!snapCurve) return;
      setConfig((prev) => ({
        ...prev,
        curves: prev.curves.map((c, idx) =>
          idx === curveIdx ? { ...c, points: [...snapCurve.points] } : c
        ),
      }));
      showNotice(`Reverted Curve ${curveIdx + 1} to MegaDrum module state`);
    },
    [moduleSnapshot.curves, showNotice]
  );

  const handleRevertGlobalToModule = useCallback(() => {
    if (!moduleSnapshot.global) return;
    setConfig((prev) => ({ ...prev, global: { ...moduleSnapshot.global! } }));
    showNotice('Reverted Global settings to MegaDrum module state');
  }, [moduleSnapshot.global, showNotice]);

  const handleRevertMiscToModule = useCallback(() => {
    if (!moduleSnapshot.misc) return;
    setConfig((prev) => ({ ...prev, misc: { ...moduleSnapshot.misc! } }));
    showNotice('Reverted Misc settings to MegaDrum module state');
  }, [moduleSnapshot.misc, showNotice]);

  const handleSelectPreset = useCallback(
    (presetId: string) => {
      const found = FACTORY_PRESETS.find((p) => p.id === presetId);
      if (!found) return;
      setSelectedPresetId(found.id);
      setConfig(cloneConfig(found.config));
      showNotice(`Loaded preset: ${found.name}`);
    },
    [showNotice]
  );

  // =========================================================================
  // Real Queued SysEx Transactions (with response matching & timeout errors)
  // =========================================================================

  const handleGetAllFromModule = useCallback(async () => {
    const ch = configRef.current.chainId;
    setAutoSyncPromptOpen(false);

    // Phase 1: Discover real MegaDrum hardware capabilities & global settings FIRST
    // (Firmware version, MCU type, active maxInputs, custom pad/config names flags, EEPROM slots)
    const phase1Tasks: SysexTaskItem[] = [
      {
        kind: 'request',
        packet: buildRequestVersionSysex(ch),
        expectedCmd: MD_SYSEX_CMD.VERSION,
        label: 'Version',
      },
      {
        kind: 'request',
        packet: buildRequestMcuSysex(ch),
        expectedCmd: MD_SYSEX_CMD.MCU_TYPE,
        label: 'MCU Type',
      },
      {
        kind: 'request',
        packet: buildRequestGlobalMiscSysex(ch),
        expectedCmd: MD_SYSEX_CMD.GLOBAL_MISC,
        label: 'Global Misc',
      },
      {
        kind: 'request',
        packet: buildRequestConfigCountSysex(ch),
        expectedCmd: MD_SYSEX_CMD.CONFIG_COUNT,
        label: 'EEPROM Config Count',
      },
      {
        kind: 'request',
        packet: buildRequestConfigCurrentSysex(ch),
        expectedCmd: MD_SYSEX_CMD.CONFIG_CURRENT,
        label: 'Active EEPROM Slot',
      },
    ];

    inBatchRef.current = true;
    const phase1Res = await midi.runSysexQueue(phase1Tasks, {
      abortOnFirstTimeout: true,
      keepWorkingOnComplete: true,
    });
    inBatchRef.current = false;

    if (!phase1Res.ok) {
      const errMsg =
        phase1Res.reason === 'midi_not_open'
          ? 'MIDI ports are NOT open. Click Connect MIDI and select your MegaDrum In/Out ports.'
          : phase1Res.reason === 'timeout'
          ? `No SysEx response from MegaDrum for "${phase1Res.failedLabel || 'Global Misc'}". Check USB cable, MIDI In/Out ports, and Chain ID.`
          : `SysEx operation stopped (${phase1Res.completed}/${phase1Res.total} completed).`;
      showNotice(errMsg, true);
      return;
    }

    // Apply Phase 1 responses synchronously so Phase 2 uses MegaDrum's true hardware limits
    let discoveredCfg = configRef.current;
    for (const pkt of phase1Res.responses) {
      const decoded = applyIncomingSysexPacket(pkt, discoveredCfg);
      if (decoded) {
        discoveredCfg = decoded.updated;
      }
    }

    const effectiveMaxInputs = Math.max(
      18,
      Math.min(56, discoveredCfg.global.maxInputs - (discoveredCfg.global.maxInputs % 2))
    );
    discoveredCfg = {
      ...discoveredCfg,
      global: {
        ...discoveredCfg.global,
        maxInputs: effectiveMaxInputs,
      },
    };
    const effectiveMcu = discoveredCfg.mcuTypeId;
    const customPadNamesEnabled = discoveredCfg.global.customPadNames;
    const customConfigNamesEnabled = discoveredCfg.global.customConfigNames;

    configRef.current = discoveredCfg;
    skipHistoryRef.current = true;
    setConfig(discoveredCfg);
    setDetectedHardware((prev) => ({
      version: discoveredCfg.version || prev.version,
      mcuTypeId: effectiveMcu > 0 ? effectiveMcu : prev.mcuTypeId,
    }));
    setModuleSnapshot((prevSnap) =>
      pruneSnapshotToHardware(prevSnap, discoveredCfg, effectiveMcu)
    );
    const maxPairIdx = Math.max(0, Math.floor(effectiveMaxInputs / 2) - 1);
    setSelectedPairIndex((prev) => (prev > maxPairIdx ? maxPairIdx : prev));

    // Phase 2: Fetch ONLY blocks that actually exist on this MegaDrum configuration
    const phase2Tasks: SysexTaskItem[] = [
      {
        kind: 'request',
        packet: buildRequestMiscSysex(ch),
        expectedCmd: MD_SYSEX_CMD.MISC,
        label: 'Misc',
      },
      {
        kind: 'request',
        packet: buildRequestPedalSysex(ch),
        expectedCmd: MD_SYSEX_CMD.PEDAL,
        label: 'Hi-Hat Pedal',
      },
    ];

    const padCount = Math.min(discoveredCfg.pads.length, Math.max(17, effectiveMaxInputs - 1));
    for (let i = 0; i < padCount; i++) {
      phase2Tasks.push({
        kind: 'request',
        packet: buildRequestPadSysex(i, ch),
        expectedCmd: MD_SYSEX_CMD.PAD,
        expectedId: i + 1,
        label: `Input ${i + 1}`,
      });
      const posId = getSysexPosIdForInput(i, effectiveMcu);
      if (posId !== null) {
        phase2Tasks.push({
          kind: 'request',
          packet: buildRequestPosSysex(posId, ch),
          expectedCmd: MD_SYSEX_CMD.POS,
          expectedId: posId,
          label: `Positional ${i + 1}`,
        });
      }
      if ((i & 1) > 0) {
        const zIdx = (i - 1) / 2;
        phase2Tasks.push({
          kind: 'request',
          packet: buildRequest3rdSysex(zIdx, ch),
          expectedCmd: MD_SYSEX_CMD.THIRD_ZONE,
          expectedId: zIdx,
          label: `3rd Zone (Pair ${zIdx + 1})`,
        });
      }
    }

    for (let c = 0; c < 16; c++) {
      phase2Tasks.push({
        kind: 'request',
        packet: buildRequestCurveSysex(c, ch),
        expectedCmd: MD_SYSEX_CMD.CURVE,
        expectedId: c,
        label: `Curve ${c + 1}`,
      });
    }

    if (customPadNamesEnabled) {
      const customCount = getMaxCustomPadNames(effectiveMcu);
      for (let idx = 0; idx < customCount; idx++) {
        phase2Tasks.push({
          kind: 'request',
          packet: buildRequestCustomNameSysex(idx, ch),
          expectedCmd: MD_SYSEX_CMD.CUSTOM_NAME,
          expectedId: idx,
          label: `Custom Pad Name ${idx + 1}`,
        });
      }
    }

    if (customConfigNamesEnabled) {
      const slotCount =
        discoveredCfg.global.maxConfigCount ??
        calculateMaxEEPROMSlots(
          effectiveMaxInputs,
          customPadNamesEnabled,
          customConfigNamesEnabled
        );
      for (let slot = 0; slot < slotCount; slot++) {
        phase2Tasks.push({
          kind: 'request',
          packet: buildRequestConfigNameSysex(slot, ch),
          expectedCmd: MD_SYSEX_CMD.CONFIG_NAME,
          expectedId: slot,
          label: `EEPROM Slot ${slot + 1} Name`,
        });
      }
    }

    const phase2Res = await executeQueue(phase2Tasks, (r) => {
      const extras: string[] = [`${effectiveMaxInputs} inputs`];
      if (customPadNamesEnabled) extras.push('custom pad names');
      if (customConfigNamesEnabled) extras.push('slot names');
      return `Get All complete: synced ${phase1Res.completed + r.completed} blocks (${extras.join(', ')})`;
    });
    if (phase2Res.ok) setSelectedPresetId('custom');
  }, [executeQueue, midi, showNotice]);

  handleGetAllRef.current = handleGetAllFromModule;

  const handleSendAllToModule = useCallback(async () => {
    const cfg = configRef.current;
    const ch = cfg.chainId;
    const effectiveMcu = detectedHardware.mcuTypeId ?? cfg.mcuTypeId;
    const tasks: SysexTaskItem[] = [
      {
        kind: 'send',
        packet: encodeGlobalMiscSysex(cfg),
        verifyRequest: buildRequestGlobalMiscSysex(ch),
        expectedCmd: MD_SYSEX_CMD.GLOBAL_MISC,
        label: 'Global Misc',
      },
      {
        kind: 'send',
        packet: encodeMiscSysex(cfg, effectiveMcu),
        verifyRequest: buildRequestMiscSysex(ch),
        expectedCmd: MD_SYSEX_CMD.MISC,
        label: 'Misc',
      },
      {
        kind: 'send',
        packet: encodePedalSysex(cfg),
        verifyRequest: buildRequestPedalSysex(ch),
        expectedCmd: MD_SYSEX_CMD.PEDAL,
        label: 'Hi-Hat Pedal',
      },
    ];

    const count = Math.min(cfg.pads.length, Math.max(17, cfg.global.maxInputs - 1));
    for (let i = 0; i < count; i++) {
      tasks.push({
        kind: 'send',
        packet: encodePadSysex(cfg.pads[i], ch),
        verifyRequest: buildRequestPadSysex(i, ch),
        expectedCmd: MD_SYSEX_CMD.PAD,
        expectedId: i + 1,
        label: `Input ${i + 1}`,
      });
      const posId = getSysexPosIdForInput(i, effectiveMcu);
      if (posId !== null && cfg.positionals[i]) {
        tasks.push({
          kind: 'send',
          packet: encodePositionalSysex(cfg.positionals[i], posId, ch),
          verifyRequest: buildRequestPosSysex(posId, ch),
          expectedCmd: MD_SYSEX_CMD.POS,
          expectedId: posId,
          label: `Positional ${i + 1}`,
        });
      }
      if ((i & 1) > 0) {
        const zIdx = (i - 1) / 2;
        if (cfg.thirdZones[zIdx]) {
          tasks.push({
            kind: 'send',
            packet: encode3rdSysex(cfg.thirdZones[zIdx], ch),
            verifyRequest: buildRequest3rdSysex(zIdx, ch),
            expectedCmd: MD_SYSEX_CMD.THIRD_ZONE,
            expectedId: zIdx,
            label: `3rd Zone (Pair ${zIdx + 1})`,
          });
        }
      }
    }

    for (let c = 0; c < 16; c++) {
      tasks.push({
        kind: 'send',
        packet: encodeCurveSysex(c, cfg.curves[c].points, ch),
        verifyRequest: buildRequestCurveSysex(c, ch),
        expectedCmd: MD_SYSEX_CMD.CURVE,
        expectedId: c,
        label: `Curve ${c + 1}`,
      });
    }

    if (cfg.global.customPadNames && cfg.customNames) {
      const customCount = getMaxCustomPadNames(effectiveMcu);
      for (let idx = 0; idx < customCount; idx++) {
        const name = cfg.customNames[idx] || `Custom${idx + 1}`;
        tasks.push({
          kind: 'send',
          packet: buildSaveCustomNameSysex(idx, name, ch),
          verifyRequest: buildRequestCustomNameSysex(idx, ch),
          expectedCmd: MD_SYSEX_CMD.CUSTOM_NAME,
          expectedId: idx,
          label: `Custom Pad Name ${idx + 1}`,
        });
      }
    }

    tasks.push({
      kind: 'request',
      packet: buildRequestConfigCountSysex(ch),
      expectedCmd: MD_SYSEX_CMD.CONFIG_COUNT,
      label: 'EEPROM Config Count',
    });

    await executeQueue(
      tasks,
      (r) => `Send All complete: verified ${r.completed} blocks on MegaDrum (${cfg.global.maxInputs} inputs)`
    );
  }, [detectedHardware.mcuTypeId, executeQueue]);

  const handleRequestPairSysex = useCallback(
    async (pairIdx: number) => {
      const cfg = configRef.current;
      const ch = cfg.chainId;
      const effectiveMcu = detectedHardware.mcuTypeId ?? cfg.mcuTypeId;
      const tasks: SysexTaskItem[] = [];
      if (pairIdx === 0) {
        tasks.push({
          kind: 'request',
          packet: buildRequestPadSysex(0, ch),
          expectedCmd: MD_SYSEX_CMD.PAD,
          expectedId: 1,
          label: 'Input 1 (Kick)',
        });
      } else {
        const lIdx = pairIdx * 2 - 1;
        const rIdx = pairIdx * 2;
        const zIdx = pairIdx - 1;
        tasks.push({
          kind: 'request',
          packet: buildRequestPadSysex(lIdx, ch),
          expectedCmd: MD_SYSEX_CMD.PAD,
          expectedId: lIdx + 1,
          label: `Input ${lIdx + 1}`,
        });
        tasks.push({
          kind: 'request',
          packet: buildRequestPadSysex(rIdx, ch),
          expectedCmd: MD_SYSEX_CMD.PAD,
          expectedId: rIdx + 1,
          label: `Input ${rIdx + 1}`,
        });
        tasks.push({
          kind: 'request',
          packet: buildRequest3rdSysex(zIdx, ch),
          expectedCmd: MD_SYSEX_CMD.THIRD_ZONE,
          expectedId: zIdx,
          label: `3rd Zone (Pair ${pairIdx})`,
        });
        const posL = getSysexPosIdForInput(lIdx, effectiveMcu);
        if (posL !== null) {
          tasks.push({
            kind: 'request',
            packet: buildRequestPosSysex(posL, ch),
            expectedCmd: MD_SYSEX_CMD.POS,
            expectedId: posL,
            label: `Positional ${lIdx + 1}`,
          });
        }
      }
      await executeQueue(
        tasks,
        () =>
          pairIdx === 0
            ? 'Synced Input 1 (Kick) from MegaDrum'
            : `Synced Pair ${pairIdx} (Head, Rim, 3rd Zone) from MegaDrum`
      );
    },
    [detectedHardware.mcuTypeId, executeQueue]
  );

  const handleSendPairSysex = useCallback(
    async (pairIdx: number) => {
      const cfg = configRef.current;
      const ch = cfg.chainId;
      const effectiveMcu = detectedHardware.mcuTypeId ?? cfg.mcuTypeId;
      const tasks: SysexTaskItem[] = [];
      if (pairIdx === 0) {
        tasks.push({
          kind: 'send',
          packet: encodePadSysex(cfg.pads[0], ch),
          verifyRequest: buildRequestPadSysex(0, ch),
          expectedCmd: MD_SYSEX_CMD.PAD,
          expectedId: 1,
          label: 'Input 1 (Kick)',
        });
      } else {
        const lIdx = pairIdx * 2 - 1;
        const rIdx = pairIdx * 2;
        const zIdx = pairIdx - 1;
        tasks.push({
          kind: 'send',
          packet: encodePadSysex(cfg.pads[lIdx], ch),
          verifyRequest: buildRequestPadSysex(lIdx, ch),
          expectedCmd: MD_SYSEX_CMD.PAD,
          expectedId: lIdx + 1,
          label: `Input ${lIdx + 1}`,
        });
        tasks.push({
          kind: 'send',
          packet: encodePadSysex(cfg.pads[rIdx], ch),
          verifyRequest: buildRequestPadSysex(rIdx, ch),
          expectedCmd: MD_SYSEX_CMD.PAD,
          expectedId: rIdx + 1,
          label: `Input ${rIdx + 1}`,
        });
        tasks.push({
          kind: 'send',
          packet: encode3rdSysex(cfg.thirdZones[zIdx], ch),
          verifyRequest: buildRequest3rdSysex(zIdx, ch),
          expectedCmd: MD_SYSEX_CMD.THIRD_ZONE,
          expectedId: zIdx,
          label: `3rd Zone (Pair ${pairIdx})`,
        });
        const posL = getSysexPosIdForInput(lIdx, effectiveMcu);
        if (posL !== null && cfg.positionals[lIdx]) {
          tasks.push({
            kind: 'send',
            packet: encodePositionalSysex(cfg.positionals[lIdx], posL, ch),
            verifyRequest: buildRequestPosSysex(posL, ch),
            expectedCmd: MD_SYSEX_CMD.POS,
            expectedId: posL,
            label: `Positional ${lIdx + 1}`,
          });
        }
      }
      await executeQueue(
        tasks,
        () =>
          pairIdx === 0
            ? 'Sent & verified Input 1 (Kick) on MegaDrum'
            : `Sent & verified Pair ${pairIdx} (Head, Rim, 3rd Zone) on MegaDrum`
      );
    },
    [detectedHardware.mcuTypeId, executeQueue]
  );

  const handleGetAllPadsSysex = useCallback(async () => {
    const ch = configRef.current.chainId;

    // Phase 1: Query MCU Type & Global Misc FIRST to learn MegaDrum's true active input count & MCU
    const phase1Tasks: SysexTaskItem[] = [
      {
        kind: 'request',
        packet: buildRequestMcuSysex(ch),
        expectedCmd: MD_SYSEX_CMD.MCU_TYPE,
        label: 'MCU Type',
      },
      {
        kind: 'request',
        packet: buildRequestGlobalMiscSysex(ch),
        expectedCmd: MD_SYSEX_CMD.GLOBAL_MISC,
        label: 'Global Misc',
      },
    ];

    inBatchRef.current = true;
    const phase1Res = await midi.runSysexQueue(phase1Tasks, {
      abortOnFirstTimeout: true,
      keepWorkingOnComplete: true,
    });
    inBatchRef.current = false;

    if (!phase1Res.ok) {
      const errMsg =
        phase1Res.reason === 'midi_not_open'
          ? 'MIDI ports are NOT open. Click Connect MIDI and select your MegaDrum In/Out ports.'
          : phase1Res.reason === 'timeout'
          ? `No SysEx response from MegaDrum for "${phase1Res.failedLabel || 'Global Misc'}". Check USB cable, MIDI In/Out ports, and Chain ID.`
          : `SysEx operation stopped (${phase1Res.completed}/${phase1Res.total} completed).`;
      showNotice(errMsg, true);
      return;
    }

    let discoveredCfg = configRef.current;
    for (const pkt of phase1Res.responses) {
      const decoded = applyIncomingSysexPacket(pkt, discoveredCfg);
      if (decoded) {
        discoveredCfg = decoded.updated;
      }
    }

    const effectiveMaxInputs = Math.max(
      18,
      Math.min(56, discoveredCfg.global.maxInputs - (discoveredCfg.global.maxInputs % 2))
    );
    discoveredCfg = {
      ...discoveredCfg,
      global: {
        ...discoveredCfg.global,
        maxInputs: effectiveMaxInputs,
      },
    };
    const effectiveMcu = discoveredCfg.mcuTypeId;

    configRef.current = discoveredCfg;
    skipHistoryRef.current = true;
    setConfig(discoveredCfg);
    if (effectiveMcu > 0) {
      setDetectedHardware((prev) => ({ ...prev, mcuTypeId: effectiveMcu }));
    }
    setModuleSnapshot((prevSnap) =>
      pruneSnapshotToHardware(prevSnap, discoveredCfg, effectiveMcu)
    );
    const maxPairIdx = Math.max(0, Math.floor(effectiveMaxInputs / 2) - 1);
    setSelectedPairIndex((prev) => (prev > maxPairIdx ? maxPairIdx : prev));

    // Phase 2: Fetch ONLY existing pads/cymbals, supported positional channels, and 3rd zones
    const padCount = Math.min(discoveredCfg.pads.length, Math.max(17, effectiveMaxInputs - 1));
    const phase2Tasks: SysexTaskItem[] = [];
    for (let i = 0; i < padCount; i++) {
      phase2Tasks.push({
        kind: 'request',
        packet: buildRequestPadSysex(i, ch),
        expectedCmd: MD_SYSEX_CMD.PAD,
        expectedId: i + 1,
        label: `Input ${i + 1}`,
      });
      const posId = getSysexPosIdForInput(i, effectiveMcu);
      if (posId !== null) {
        phase2Tasks.push({
          kind: 'request',
          packet: buildRequestPosSysex(posId, ch),
          expectedCmd: MD_SYSEX_CMD.POS,
          expectedId: posId,
          label: `Positional ${i + 1}`,
        });
      }
      if ((i & 1) > 0) {
        const zIdx = (i - 1) / 2;
        phase2Tasks.push({
          kind: 'request',
          packet: buildRequest3rdSysex(zIdx, ch),
          expectedCmd: MD_SYSEX_CMD.THIRD_ZONE,
          expectedId: zIdx,
          label: `3rd Zone (Pair ${zIdx + 1})`,
        });
      }
    }

    const res = await executeQueue(
      phase2Tasks,
      (r) =>
        `Synced all ${padCount} pads & cymbals (${effectiveMaxInputs} inputs, ${phase1Res.completed + r.completed} blocks) from MegaDrum`
    );
    if (res.ok) setSelectedPresetId('custom');
  }, [executeQueue, midi, showNotice]);

  const handleSendAllPadsSysex = useCallback(async () => {
    const cfg = configRef.current;
    const ch = cfg.chainId;

    // Phase 1: Probe MegaDrum's current active input count & MCU (read-only, preserving local edits)
    // so we never send inputs or positional IDs that don't exist on the connected module
    const phase1Tasks: SysexTaskItem[] = [
      {
        kind: 'request',
        packet: buildRequestMcuSysex(ch),
        expectedCmd: MD_SYSEX_CMD.MCU_TYPE,
        label: 'Check MCU Type',
      },
      {
        kind: 'request',
        packet: buildRequestGlobalMiscSysex(ch),
        expectedCmd: MD_SYSEX_CMD.GLOBAL_MISC,
        label: 'Check Active Inputs',
      },
    ];

    liveSendInFlightRef.current = true;
    inBatchRef.current = true;
    const phase1Res = await midi.runSysexQueue(phase1Tasks, {
      abortOnFirstTimeout: true,
      keepWorkingOnComplete: true,
    });
    inBatchRef.current = false;
    liveSendInFlightRef.current = false;

    if (!phase1Res.ok) {
      const errMsg =
        phase1Res.reason === 'midi_not_open'
          ? 'MIDI ports are NOT open. Click Connect MIDI and select your MegaDrum In/Out ports.'
          : phase1Res.reason === 'timeout'
          ? `No SysEx response from MegaDrum for "${phase1Res.failedLabel || 'Global Misc'}". Check USB cable, MIDI In/Out ports, and Chain ID.`
          : `SysEx operation stopped (${phase1Res.completed}/${phase1Res.total} completed).`;
      showNotice(errMsg, true);
      return;
    }

    let hwProbe = cfg;
    for (const pkt of phase1Res.responses) {
      const decoded = applyIncomingSysexPacket(pkt, hwProbe);
      if (decoded) {
        hwProbe = decoded.updated;
      }
    }

    const hwMaxInputs = Math.max(
      18,
      Math.min(56, hwProbe.global.maxInputs - (hwProbe.global.maxInputs % 2))
    );
    const hwMcu = hwProbe.mcuTypeId > 0 ? hwProbe.mcuTypeId : detectedHardware.mcuTypeId ?? cfg.mcuTypeId;
    const sendMaxInputs = Math.min(cfg.global.maxInputs, hwMaxInputs);
    const padCount = Math.min(cfg.pads.length, Math.max(17, sendMaxInputs - 1));

    const tasks: SysexTaskItem[] = [];
    for (let i = 0; i < padCount; i++) {
      tasks.push({
        kind: 'send',
        packet: encodePadSysex(cfg.pads[i], ch),
        verifyRequest: buildRequestPadSysex(i, ch),
        expectedCmd: MD_SYSEX_CMD.PAD,
        expectedId: i + 1,
        label: `Input ${i + 1}`,
      });
      const posId = getSysexPosIdForInput(i, hwMcu);
      if (posId !== null && cfg.positionals[i]) {
        tasks.push({
          kind: 'send',
          packet: encodePositionalSysex(cfg.positionals[i], posId, ch),
          verifyRequest: buildRequestPosSysex(posId, ch),
          expectedCmd: MD_SYSEX_CMD.POS,
          expectedId: posId,
          label: `Positional ${i + 1}`,
        });
      }
      if ((i & 1) > 0) {
        const zIdx = (i - 1) / 2;
        if (cfg.thirdZones[zIdx]) {
          tasks.push({
            kind: 'send',
            packet: encode3rdSysex(cfg.thirdZones[zIdx], ch),
            verifyRequest: buildRequest3rdSysex(zIdx, ch),
            expectedCmd: MD_SYSEX_CMD.THIRD_ZONE,
            expectedId: zIdx,
            label: `3rd Zone (Pair ${zIdx + 1})`,
          });
        }
      }
    }

    await executeQueue(tasks, (r) =>
      hwMaxInputs < cfg.global.maxInputs
        ? `Sent & verified ${padCount} pads & cymbals (${r.completed} blocks; MegaDrum is set to ${hwMaxInputs} inputs — send Global Misc to change input count)`
        : `Sent & verified all ${padCount} pads & cymbals (${r.completed} blocks) on MegaDrum`
    );
  }, [detectedHardware.mcuTypeId, executeQueue, midi, showNotice]);

  const handleRequestPedalSysex = useCallback(async () => {
    const ch = configRef.current.chainId;
    await executeQueue(
      [
        {
          kind: 'request',
          packet: buildRequestPedalSysex(ch),
          expectedCmd: MD_SYSEX_CMD.PEDAL,
          label: 'Get Pedal',
        },
      ],
      () => 'Hi-Hat Pedal settings synced from MegaDrum'
    );
  }, [executeQueue]);

  const handleSendPedalSysex = useCallback(async () => {
    const cfg = configRef.current;
    await executeQueue(
      [
        {
          kind: 'send',
          packet: encodePedalSysex(cfg),
          verifyRequest: buildRequestPedalSysex(cfg.chainId),
          expectedCmd: MD_SYSEX_CMD.PEDAL,
          label: 'Send Pedal',
        },
      ],
      () => 'Sent & verified Hi-Hat Pedal settings on MegaDrum'
    );
  }, [executeQueue]);

  const handleUpdatePedalFormatMode = useCallback(
    (mode: PedalFormatCompatMode) => {
      setConfig((prev) => ({ ...prev, legacyPedalFormat: mode }));
      showNotice(
        mode === 'legacy_79b'
          ? 'Hi-Hat Pedal format set to Legacy 79-Byte (5-Zone / Pre-2017)'
          : mode === 'modern_95b'
          ? 'Hi-Hat Pedal format set to Modern 95-Byte (7-Zone)'
          : 'Hi-Hat Pedal format set to Auto-Detect from MCU / Firmware'
      );
    },
    [showNotice]
  );

  const handleUpdateMcuTypeId = useCallback(
    (nextMcuTypeId: number) => {
      setConfig((prev) => ({ ...prev, mcuTypeId: nextMcuTypeId }));
      const label = MD_MCU_TYPES[nextMcuTypeId] || `MCU #${nextMcuTypeId}`;
      showNotice(`Target MCU profile set to ${label}`);
    },
    [showNotice]
  );

  const handlePollPedalRawSilent = useCallback(async (): Promise<number | null> => {
    if (!midi.connected) return null;
    const ch = configRef.current.chainId;
    inBatchRef.current = true;
    try {
      const res = await midi.runSysexQueue(
        [
          {
            kind: 'request',
            packet: buildRequestPedalRawSysex(ch),
            expectedCmd: MD_SYSEX_CMD.PEDAL_LEVEL_RAW,
            label: 'Poll Pedal Raw ADC',
          },
        ],
        { maxRetries: 1, timeoutMs: 240, delayMs: 0, abortOnFirstTimeout: true }
      );
      if (res.ok && res.responses[0]) {
        const decoded = applyIncomingSysexPacket(res.responses[0], configRef.current);
        if (decoded?.pedalRawLevel !== undefined) {
          setLastRawAdc(decoded.pedalRawLevel);
          return decoded.pedalRawLevel;
        }
      }
      return null;
    } finally {
      inBatchRef.current = false;
    }
  }, [midi]);

  const handleRequestPedalRawLevel = useCallback(
    async (assignTo?: 'low' | 'high'): Promise<number | null> => {
      const ch = configRef.current.chainId;
      const res = await executeQueue(
        [
          {
            kind: 'request',
            packet: buildRequestPedalRawSysex(ch),
            expectedCmd: MD_SYSEX_CMD.PEDAL_LEVEL_RAW,
            label: 'Read Pedal Raw ADC',
          },
        ],
        () => 'Read Pedal Raw ADC from MegaDrum'
      );

      if (res.ok && res.responses[0]) {
        const decoded = applyIncomingSysexPacket(res.responses[0], configRef.current);
        if (decoded?.pedalRawLevel !== undefined) {
          const raw = decoded.pedalRawLevel;
          setLastRawAdc(raw);
          if (assignTo === 'low') {
            handleUpdatePedal({ lowLevel: raw });
            showNotice(`Captured Pedal Low Level = ${raw}`);
          } else if (assignTo === 'high') {
            handleUpdatePedal({ highLevel: raw });
            showNotice(`Captured Pedal High Level = ${raw}`);
          }
          return raw;
        }
      }
      return null;
    },
    [executeQueue, handleUpdatePedal, showNotice]
  );

  const handleGetCurveSysex = useCallback(
    async (curveIdx: number) => {
      const ch = configRef.current.chainId;
      await executeQueue(
        [
          {
            kind: 'request',
            packet: buildRequestCurveSysex(curveIdx, ch),
            expectedCmd: MD_SYSEX_CMD.CURVE,
            expectedId: curveIdx,
            label: `Get Curve ${curveIdx + 1}`,
          },
        ],
        () => `Synced Curve ${curveIdx + 1} from MegaDrum`
      );
    },
    [executeQueue]
  );

  const handleSendCurveSysex = useCallback(
    async (curveIdx: number, points: number[]) => {
      const ch = configRef.current.chainId;
      await executeQueue(
        [
          {
            kind: 'send',
            packet: encodeCurveSysex(curveIdx, points, ch),
            verifyRequest: buildRequestCurveSysex(curveIdx, ch),
            expectedCmd: MD_SYSEX_CMD.CURVE,
            expectedId: curveIdx,
            label: `Send Curve ${curveIdx + 1}`,
          },
        ],
        () => `Sent & verified Curve ${curveIdx + 1} on MegaDrum`
      );
    },
    [executeQueue]
  );

  const handleGetAllCurvesSysex = useCallback(async () => {
    const ch = configRef.current.chainId;
    const tasks: SysexTaskItem[] = Array.from({ length: 16 }, (_, idx) => ({
      kind: 'request',
      packet: buildRequestCurveSysex(idx, ch),
      expectedCmd: MD_SYSEX_CMD.CURVE,
      expectedId: idx,
      label: `Curve ${idx + 1}`,
    }));
    await executeQueue(tasks, () => 'Synced all 16 velocity curves from MegaDrum');
  }, [executeQueue]);

  const handleSendAllCurvesSysex = useCallback(async () => {
    const cfg = configRef.current;
    const ch = cfg.chainId;
    const tasks: SysexTaskItem[] = cfg.curves.map((c, idx) => ({
      kind: 'send',
      packet: encodeCurveSysex(idx, c.points, ch),
      verifyRequest: buildRequestCurveSysex(idx, ch),
      expectedCmd: MD_SYSEX_CMD.CURVE,
      expectedId: idx,
      label: `Curve ${idx + 1}`,
    }));
    await executeQueue(tasks, () => 'Sent & verified all 16 velocity curves on MegaDrum');
  }, [executeQueue]);

  const handleGetGlobal = useCallback(async () => {
    const ch = configRef.current.chainId;
    await executeQueue(
      [
        {
          kind: 'request',
          packet: buildRequestGlobalMiscSysex(ch),
          expectedCmd: MD_SYSEX_CMD.GLOBAL_MISC,
          label: 'Get Global Misc',
        },
      ],
      () => 'Global Misc settings synced from MegaDrum'
    );
  }, [executeQueue]);

  const handleSendGlobal = useCallback(async () => {
    const cfg = configRef.current;
    const ch = cfg.chainId;
    await executeQueue(
      [
        {
          kind: 'send',
          packet: encodeGlobalMiscSysex(cfg),
          verifyRequest: buildRequestGlobalMiscSysex(ch),
          expectedCmd: MD_SYSEX_CMD.GLOBAL_MISC,
          label: 'Send Global Misc',
        },
        {
          kind: 'request',
          packet: buildRequestConfigCountSysex(ch),
          expectedCmd: MD_SYSEX_CMD.CONFIG_COUNT,
          label: 'EEPROM Config Count',
        },
      ],
      () => 'Sent & verified Global Misc settings & synced EEPROM Config Count on MegaDrum'
    );
  }, [executeQueue]);

  const handleGetMisc = useCallback(async () => {
    const ch = configRef.current.chainId;
    await executeQueue(
      [
        {
          kind: 'request',
          packet: buildRequestMiscSysex(ch),
          expectedCmd: MD_SYSEX_CMD.MISC,
          label: 'Get Misc',
        },
      ],
      () => 'Misc trigger engine settings synced from MegaDrum'
    );
  }, [executeQueue]);

  const handleSendMisc = useCallback(async () => {
    const cfg = configRef.current;
    const effectiveMcu = detectedHardware.mcuTypeId ?? cfg.mcuTypeId;
    await executeQueue(
      [
        {
          kind: 'send',
          packet: encodeMiscSysex(cfg, effectiveMcu),
          verifyRequest: buildRequestMiscSysex(cfg.chainId),
          expectedCmd: MD_SYSEX_CMD.MISC,
          label: 'Send Misc',
        },
      ],
      () => 'Sent & verified Misc trigger settings on MegaDrum'
    );
  }, [detectedHardware.mcuTypeId, executeQueue]);

  const handleToggleAutoSelectOnHit = useCallback(() => {
    setAutoSelectOnHit((prev) => {
      const next = !prev;
      showNotice(next ? 'Auto-Select on Hit enabled' : 'Auto-Select on Hit disabled');
      return next;
    });
  }, [showNotice]);

  const handleEnableSendTriggeredIn = useCallback(async () => {
    setAutoSelectOnHit(true);
    const nextCfg: MegaDrumConfig = {
      ...configRef.current,
      misc: {
        ...configRef.current.misc,
        sendTriggeredIn: true,
      },
    };
    setSelectedPresetId('custom');
    setConfig(nextCfg);
    configRef.current = nextCfg;

    if (connectionPhaseRef.current === 'connected') {
      const effectiveMcu = detectedHardware.mcuTypeId ?? nextCfg.mcuTypeId;
      await executeQueue(
        [
          {
            kind: 'send',
            packet: encodeMiscSysex(nextCfg, effectiveMcu),
            verifyRequest: buildRequestMiscSysex(nextCfg.chainId),
            expectedCmd: MD_SYSEX_CMD.MISC,
            label: 'Enable Send TriggeredIn (0x01)',
          },
        ],
        () => 'Enabled Send TriggeredIn on MegaDrum (Auto-Select on Hit active)'
      );
    } else {
      showNotice('Enabled Send TriggeredIn in Misc config — send Misc (0x01) once connected');
    }
  }, [detectedHardware.mcuTypeId, executeQueue, showNotice]);

  const handleQueryHardware = useCallback(async () => {
    const ch = configRef.current.chainId;
    await executeQueue(
      [
        {
          kind: 'request',
          packet: buildRequestVersionSysex(ch),
          expectedCmd: MD_SYSEX_CMD.VERSION,
          label: 'Firmware Version',
        },
        {
          kind: 'request',
          packet: buildRequestMcuSysex(ch),
          expectedCmd: MD_SYSEX_CMD.MCU_TYPE,
          label: 'MCU Type',
        },
      ],
      () => 'Identified connected MegaDrum Firmware Version & MCU'
    );
  }, [executeQueue]);

  const handlePostUpgradeReconnectAndVerify = useCallback(
    async (options: {
      shouldAbort: () => boolean;
      onStatus: (msg: string) => void;
      initialWaitMs?: number;
    }): Promise<{
      ok: boolean;
      aborted?: boolean;
      version?: string;
      mcuTypeId?: number;
      mcuName?: string;
      message: string;
    }> => {
      const { shouldAbort, onStatus, initialWaitMs = 3000 } = options;

      const sleepAbortable = async (ms: number): Promise<boolean> => {
        const steps = Math.max(1, Math.ceil(ms / 100));
        for (let s = 0; s < steps; s++) {
          if (shouldAbort()) return false;
          await new Promise((r) => window.setTimeout(r, 100));
        }
        return !shouldAbort();
      };

      // Firmware just upgraded — clear previous sync snapshot & hardware identity until re-queried
      pendingIdentifyPopupRef.current = false;
      setConnectionPopup(null);
      setAutoSyncPromptOpen(false);
      setModuleSnapshot(createEmptySyncSnapshot());
      setDetectedHardware({ version: null, mcuTypeId: null });

      if (initialWaitMs > 0) {
        onStatus(
          `Firmware written — waiting ${(initialWaitMs / 1000).toFixed(1)}s for MegaDrum to reboot...`
        );
        if (midiRef.current.connected) {
          midiRef.current.disconnect();
        }
        const okWait = await sleepAbortable(initialWaitMs);
        if (!okWait) {
          return {
            ok: false,
            aborted: true,
            message: 'Post-upgrade reconnect cancelled.',
          };
        }
      }

      const maxAttempts = 4;
      const ch = configRef.current.chainId;

      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        if (shouldAbort()) {
          return {
            ok: false,
            aborted: true,
            message: 'Post-upgrade reconnect cancelled.',
          };
        }

        onStatus(
          `Reconnecting MIDI & querying new firmware version (attempt ${attempt}/${maxAttempts})...`
        );

        const connRes = await midiRef.current.connect();
        if (shouldAbort()) {
          return {
            ok: false,
            aborted: true,
            message: 'Post-upgrade reconnect cancelled.',
          };
        }

        if (connRes.ok) {
          const okStabilize = await sleepAbortable(500);
          if (!okStabilize) {
            return {
              ok: false,
              aborted: true,
              message: 'Post-upgrade reconnect cancelled.',
            };
          }

          if (midiRef.current.connectionPhase === 'connected') {
            inBatchRef.current = true;
            const res = await midiRef.current.runSysexQueue(
              [
                {
                  kind: 'request',
                  packet: buildRequestVersionSysex(ch),
                  expectedCmd: MD_SYSEX_CMD.VERSION,
                  label: 'Post-Upgrade Firmware Version',
                },
                {
                  kind: 'request',
                  packet: buildRequestMcuSysex(ch),
                  expectedCmd: MD_SYSEX_CMD.MCU_TYPE,
                  label: 'Post-Upgrade MCU Type',
                },
                {
                  kind: 'request',
                  packet: buildRequestConfigCountSysex(ch),
                  expectedCmd: MD_SYSEX_CMD.CONFIG_COUNT,
                  label: 'EEPROM Config Count',
                },
                {
                  kind: 'request',
                  packet: buildRequestConfigCurrentSysex(ch),
                  expectedCmd: MD_SYSEX_CMD.CONFIG_CURRENT,
                  label: 'Active EEPROM Slot',
                },
              ],
              { maxRetries: 2, timeoutMs: 1200, abortOnFirstTimeout: true }
            );
            inBatchRef.current = false;

            if (shouldAbort()) {
              return {
                ok: false,
                aborted: true,
                message: 'Post-upgrade reconnect cancelled.',
              };
            }

            if (res.ok) {
              let fwVersion = 'Unknown';
              let mcuId = 0;
              let updatedCfg = configRef.current;
              for (const pkt of res.responses) {
                const decoded = applyIncomingSysexPacket(pkt, updatedCfg);
                if (decoded?.cmd === MD_SYSEX_CMD.VERSION) {
                  fwVersion = decoded.updated.version;
                  updatedCfg = decoded.updated;
                } else if (decoded?.cmd === MD_SYSEX_CMD.MCU_TYPE) {
                  mcuId = decoded.updated.mcuTypeId;
                  updatedCfg = decoded.updated;
                } else if (
                  decoded?.cmd === MD_SYSEX_CMD.CONFIG_COUNT ||
                  decoded?.cmd === MD_SYSEX_CMD.CONFIG_CURRENT
                ) {
                  updatedCfg = decoded.updated;
                }
              }
              configRef.current = updatedCfg;
              skipHistoryRef.current = true;
              setConfig(updatedCfg);
              setDetectedHardware({
                version: fwVersion !== 'Unknown' ? fwVersion : null,
                mcuTypeId: mcuId > 0 ? mcuId : null,
              });
              const mcuName = MD_MCU_TYPES[mcuId] || `Unknown (${mcuId})`;
              return {
                ok: true,
                version: fwVersion,
                mcuTypeId: mcuId,
                mcuName,
                message: `Reconnected & verified: FW ${fwVersion} · ${mcuName}`,
              };
            }
          }
        }

        if (attempt < maxAttempts) {
          onStatus(
            `Waiting for MegaDrum reboot to finish (retry ${attempt + 1}/${maxAttempts})...`
          );
          const okRetryWait = await sleepAbortable(2000);
          if (!okRetryWait) {
            return {
              ok: false,
              aborted: true,
              message: 'Post-upgrade reconnect cancelled.',
            };
          }
        }
      }

      return {
        ok: false,
        message:
          'Firmware transfer finished, but MegaDrum has not responded yet. Wait a moment or power-cycle MegaDrum, then click Reconnect & Verify Version.',
      };
    },
    []
  );

  const handleQueryConfigCurrent = useCallback(async () => {
    const ch = configRef.current.chainId;
    await executeQueue(
      [
        {
          kind: 'request',
          packet: buildRequestConfigCurrentSysex(ch),
          expectedCmd: MD_SYSEX_CMD.CONFIG_CURRENT,
          label: 'Active EEPROM Slot',
        },
      ],
      () => `Synced Active EEPROM Slot from MegaDrum`
    );
  }, [executeQueue]);

  const handleReadConfigName = useCallback(async (slot: number) => {
    const ch = configRef.current.chainId;
    await executeQueue(
      [
        {
          kind: 'request',
          packet: buildRequestConfigNameSysex(slot - 1, ch),
          expectedCmd: MD_SYSEX_CMD.CONFIG_NAME,
          label: `Read Slot ${slot} Name`,
        },
      ],
      () => `Read Name for EEPROM Slot ${slot}`
    );
  }, [executeQueue]);

  const handleSaveConfigName = useCallback(async (slot: number, name: string) => {
    const ch = configRef.current.chainId;
    await executeQueue(
      [
        {
          kind: 'fire_and_forget',
          packet: buildSaveConfigNameSysex(slot - 1, name, ch),
          expectedCmd: MD_SYSEX_CMD.CONFIG_NAME,
          label: `Save Slot ${slot} Name`,
        },
      ],
      () => `Saved Name for EEPROM Slot ${slot}`
    );
  }, [executeQueue]);

  const handleUpdateCustomName = useCallback((index0Based: number, name: string) => {
    setSelectedPresetId('custom');
    setConfig((prev) => {
      const nextNames = [...(prev.customNames || Array.from({ length: 32 }, (_, i) => `Custom${i + 1}`))];
      nextNames[index0Based] = name.slice(0, 8);
      return { ...prev, customNames: nextNames };
    });
  }, []);

  const handleGetCustomName = useCallback(
    async (index0Based: number) => {
      const ch = configRef.current.chainId;
      await executeQueue(
        [
          {
            kind: 'request',
            packet: buildRequestCustomNameSysex(index0Based, ch),
            expectedCmd: MD_SYSEX_CMD.CUSTOM_NAME,
            expectedId: index0Based,
            label: `Read Custom Pad Name ${index0Based + 1}`,
          },
        ],
        () => `Read Custom Pad Name ${index0Based + 1} from MegaDrum EEPROM`
      );
    },
    [executeQueue]
  );

  const handleSendCustomName = useCallback(
    async (index0Based: number, name: string) => {
      const ch = configRef.current.chainId;
      await executeQueue(
        [
          {
            kind: 'send',
            packet: buildSaveCustomNameSysex(index0Based, name, ch),
            verifyRequest: buildRequestCustomNameSysex(index0Based, ch),
            expectedCmd: MD_SYSEX_CMD.CUSTOM_NAME,
            expectedId: index0Based,
            label: `Send Custom Pad Name ${index0Based + 1}`,
          },
        ],
        () => `Saved & verified Custom Pad Name ${index0Based + 1} in MegaDrum EEPROM`
      );
    },
    [executeQueue]
  );

  const handleGetAllCustomNames = useCallback(async () => {
    const cfg = configRef.current;
    const ch = cfg.chainId;
    const count = getMaxCustomPadNames(detectedHardware.mcuTypeId ?? cfg.mcuTypeId);
    const tasks: SysexTaskItem[] = Array.from({ length: count }, (_, idx) => ({
      kind: 'request',
      packet: buildRequestCustomNameSysex(idx, ch),
      expectedCmd: MD_SYSEX_CMD.CUSTOM_NAME,
      expectedId: idx,
      label: `Custom Pad Name ${idx + 1}`,
    }));
    await executeQueue(tasks, () => `Synced all ${count} custom pad names from MegaDrum EEPROM`);
  }, [detectedHardware.mcuTypeId, executeQueue]);

  const handleSendAllCustomNames = useCallback(async () => {
    const cfg = configRef.current;
    const ch = cfg.chainId;
    const count = getMaxCustomPadNames(detectedHardware.mcuTypeId ?? cfg.mcuTypeId);
    const tasks: SysexTaskItem[] = Array.from({ length: count }, (_, idx) => {
      const name = cfg.customNames?.[idx] || `Custom${idx + 1}`;
      return {
        kind: 'send',
        packet: buildSaveCustomNameSysex(idx, name, ch),
        verifyRequest: buildRequestCustomNameSysex(idx, ch),
        expectedCmd: MD_SYSEX_CMD.CUSTOM_NAME,
        expectedId: idx,
        label: `Custom Pad Name ${idx + 1}`,
      };
    });
    await executeQueue(tasks, () => `Saved & verified all ${count} custom pad names in MegaDrum EEPROM`);
  }, [detectedHardware.mcuTypeId, executeQueue]);

  const handlePrimaryTopBarAction = useCallback(async () => {
    if (midi.connectionPhase === 'connected') {
      handleDisconnectMidi();
      showNotice('MIDI disconnected');
    } else {
      await handleConnectMidi();
    }
  }, [handleConnectMidi, handleDisconnectMidi, midi.connectionPhase, showNotice]);

  const handleOpenPartialConfig = useCallback(
    (mode: PartialConfigModalMode, initialFile?: File) => {
      setPartialConfigModal({
        open: true,
        mode,
        initialFile: initialFile ?? null,
      });
    },
    []
  );

  const handleDownloadTextFile = useCallback(
    (content: string, filename: string, noticeMsg: string) => {
      downloadBlob(content, filename, 'text/plain;charset=utf-8');
      showNotice(noticeMsg);
    },
    [showNotice]
  );

  const handleApplyPartialImport = useCallback(
    (nextConfig: MegaDrumConfig, liveBlocks: string[], summary: string) => {
      setConfig(normalizeConfig(nextConfig));
      setSelectedPresetId('custom');
      if (liveBlocks.length > 0) {
        enqueueLiveBlocks(liveBlocks);
      }
      showNotice(summary);
    },
    [enqueueLiveBlocks, showNotice]
  );

  const handleCopyCurveToTargets = useCallback(
    (sourceCurveIdx: number, targetCurveIndices: number[]) => {
      const validTargets = targetCurveIndices.filter(
        (idx) => idx >= 0 && idx < 16 && idx !== sourceCurveIdx
      );
      if (validTargets.length === 0) return;

      const sourcePoints = [...configRef.current.curves[sourceCurveIdx].points];
      setConfig((prev) => {
        const nextCurves = prev.curves.map((curve, idx) =>
          validTargets.includes(idx) ? { ...curve, points: [...sourcePoints] } : curve
        );
        return { ...prev, curves: nextCurves };
      });
      setSelectedPresetId('custom');
      enqueueLiveBlocks(validTargets.map((idx) => `curve:${idx}`));
      showNotice(
        `Copied Curve #${sourceCurveIdx + 1} (${configRef.current.curves[sourceCurveIdx].name}) to ${
          validTargets.length
        } curve slot${validTargets.length === 1 ? '' : 's'}`
      );
    },
    [enqueueLiveBlocks, showNotice]
  );

  const handleSavePairMdp = useCallback(
    (pairIndex: number) => {
      const { leftIdx, rightIdx, thirdIdx } = getPairPadIds(pairIndex);
      const leftPad = config.pads[leftIdx];
      if (!leftPad) return;
      const rightPad = rightIdx !== null ? config.pads[rightIdx] : undefined;
      const thirdZone = thirdIdx !== null ? config.thirdZones[thirdIdx] : undefined;
      const leftPos = config.positionals[leftIdx];
      const rightPos = rightIdx !== null ? config.positionals[rightIdx] : undefined;

      const mdpText = serializePadOrPairMdp(leftPad, rightPad, thirdZone, leftPos, rightPos);
      const baseLabel = leftPad.name.replace(/\s+(Head|Bow)$/i, '').trim() || `pair-${pairIndex}`;
      const slug = baseLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'pad';
      const filename = `${slug}.mdp`;
      downloadBlob(mdpText, filename, 'text/plain;charset=utf-8');
      showNotice(
        pairIndex === 0
          ? `Saved Kick preset as ${filename}`
          : `Saved ${baseLabel} pair preset as ${filename}`
      );
    },
    [config.pads, config.positionals, config.thirdZones, showNotice]
  );

  const handleImportFile = useCallback(
    async (file: File) => {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.mdp') || lower.endsWith('.mdv')) {
        handleOpenPartialConfig('import', file);
        return;
      }

      if (lower.endsWith('.syx')) {
        const buf = new Uint8Array(await file.arrayBuffer());
        const packets = splitSysexStream(buf);
        let updated = cloneConfig(config);
        let appliedCount = 0;
        for (const pkt of packets) {
          const res = applyIncomingSysexPacket(pkt, updated);
          if (res) {
            updated = res.updated;
            appliedCount++;
          }
        }
        if (appliedCount > 0) {
          setConfig(updated);
          setSelectedPresetId('custom');
          showNotice(`Imported ${appliedCount} SysEx blocks from ${file.name}`);
        } else {
          showNotice(`No MegaDrum SysEx packets found in ${file.name}`, true);
        }
        return;
      }

      const text = await file.text();
      if (lower.endsWith('.json')) {
        try {
          const parsed = JSON.parse(text);
          if (isValidConfigV2(parsed)) {
            setConfig(normalizeConfig(parsed));
            setSelectedPresetId('custom');
            showNotice(`Imported JSON kit snapshot: ${file.name}`);
            return;
          }
        } catch {
          showNotice(`Invalid JSON file: ${file.name}`, true);
          return;
        }
      }

      const parsedMds = parseMds(text, config);
      setConfig(parsedMds);
      setSelectedPresetId('custom');
      showNotice(`Imported .mds configuration: ${file.name}`);
    },
    [config, handleOpenPartialConfig, showNotice]
  );

  const handleExportMds = useCallback(() => {
    const slug = (config.kitName || 'megadrum-kit').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    downloadBlob(serializeMds(config), `${slug}.mds`, 'text/plain;charset=utf-8');
    showNotice(`Exported ${slug}.mds`);
  }, [config, showNotice]);

  const handleExportSyx = useCallback(() => {
    const slug = (config.kitName || 'megadrum-kit').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const bytes = buildFullConfigSyxFile(config);
    downloadBlob(bytes.buffer as ArrayBuffer, `${slug}.syx`, 'application/octet-stream');
    showNotice(`Exported ${slug}.syx (${bytes.length} bytes)`);
  }, [config, showNotice]);

  const handleExportJson = useCallback(() => {
    const slug = (config.kitName || 'megadrum-kit').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    downloadBlob(JSON.stringify(config, null, 2), `${slug}.json`, 'application/json');
    showNotice(`Exported ${slug}.json`);
  }, [config, showNotice]);

  const testHitPadId = selectedPairIndex === 0 ? 1 : selectedPairIndex * 2;
  const syncTotals = useMemo(
    () =>
      getTotalModifiedCount(
        config,
        moduleSnapshot,
        midi.connected ? detectedHardware.mcuTypeId : null
      ),
    [config, moduleSnapshot, midi.connected, detectedHardware.mcuTypeId]
  );

  // Global keyboard shortcuts & editing ergonomics
  useEffect(() => {
    const isEditableElement = (el: EventTarget | null): boolean => {
      if (!(el instanceof HTMLElement)) return false;
      if (el.isContentEditable) return true;
      const tag = el.tagName;
      if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
      if (tag === 'INPUT') {
        const inputType = (el as HTMLInputElement).type;
        return (
          inputType !== 'range' &&
          inputType !== 'checkbox' &&
          inputType !== 'radio' &&
          inputType !== 'button'
        );
      }
      return false;
    };

    const isInteractiveElement = (el: EventTarget | null): boolean => {
      if (!(el instanceof HTMLElement)) return false;
      if (isEditableElement(el)) return true;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'BUTTON' || tag === 'A';
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();

      if (e.key === 'Escape') {
        if (shortcutsModalOpen) {
          setShortcutsModalOpen(false);
          return;
        }
        if (diffModalOpen) {
          setDiffModalOpen(false);
          return;
        }
        return;
      }

      if (mod && key === 'd') {
        e.preventDefault();
        setDiffModalOpen((v) => !v);
        return;
      }

      if (mod && key === 's') {
        e.preventDefault();
        handleExportMds();
        return;
      }

      if (mod && key === 'z' && !isEditableElement(e.target)) {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }

      if (e.ctrlKey && !e.metaKey && key === 'y' && !isEditableElement(e.target)) {
        e.preventDefault();
        handleRedo();
        return;
      }

      const anyModalOpen =
        diffModalOpen ||
        shortcutsModalOpen ||
        alertModalOpen ||
        customNamesModalOpen ||
        midiOptionsModalOpen ||
        noteMapModalOpen ||
        crossPadCopyModal.open ||
        partialConfigModal.open;

      if (!mod && !e.altKey && e.key === '?' && !isEditableElement(e.target)) {
        e.preventDefault();
        setShortcutsModalOpen((v) => !v);
        return;
      }

      if (anyModalOpen) return;

      const maxPairIdx = Math.max(0, Math.floor(config.global.maxInputs / 2) - 1);

      if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        setActiveTab('pads');
        setSelectedPairIndex((prev) =>
          e.key === 'ArrowUp' ? Math.max(0, prev - 1) : Math.min(maxPairIdx, prev + 1)
        );
        return;
      }

      if (!mod && !e.altKey && (e.key === '[' || e.key === ']') && !isEditableElement(e.target)) {
        e.preventDefault();
        setActiveTab('pads');
        setSelectedPairIndex((prev) =>
          e.key === '[' ? Math.max(0, prev - 1) : Math.min(maxPairIdx, prev + 1)
        );
        return;
      }

      if (!mod && !e.altKey && e.code === 'Space' && !isInteractiveElement(e.target)) {
        e.preventDefault();
        handleTriggerPad(testHitPadId, 'head');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    alertModalOpen,
    config.global.maxInputs,
    crossPadCopyModal.open,
    customNamesModalOpen,
    diffModalOpen,
    handleExportMds,
    handleRedo,
    handleTriggerPad,
    handleUndo,
    midiOptionsModalOpen,
    noteMapModalOpen,
    partialConfigModal.open,
    shortcutsModalOpen,
    testHitPadId,
  ]);

  const isPermissionAlert =
    (midi.connectionPhase === 'error' ||
      midi.connectionPhase === 'sysex_blocked' ||
      midi.permissionIssue !== 'none') &&
    midi.connectionPhase !== 'no_ports';

  const hasAlert =
    midi.sysexStatus.code === 'timeout' ||
    midi.sysexStatus.code === 'midi_not_open' ||
    midi.sysexStatus.code === 'error' ||
    midi.sysexStatus.code === 'mismatch' ||
    isPermissionAlert ||
    midi.connectionPhase === 'no_ports';

  const alertText =
    midi.connectionPhase === 'no_ports'
      ? 'WebMIDI permission was successfully granted, but 0 MIDI input or output devices were detected. Please ensure your MegaDrum module is powered on and connected via a working USB cable, then click Scan MIDI ports.'
      : midi.sysexStatus.code === 'timeout' ||
        midi.sysexStatus.code === 'midi_not_open' ||
        midi.sysexStatus.code === 'error' ||
        midi.sysexStatus.code === 'mismatch'
      ? midi.sysexStatus.message
      : midi.connectionMessage;

  const alertTitle =
    midi.connectionPhase === 'no_ports'
      ? 'WebMIDI Granted — No MIDI Devices Detected'
      : midi.permissionIssue === 'addon_required'
      ? 'WebMIDI Permission / Device Check'
      : midi.permissionIssue === 'prompt_required'
      ? 'WebMIDI Permission / Device Check'
      : midi.permissionIssue === 'sysex_blocked'
      ? 'WebMIDI SysEx Permission Required'
      : midi.permissionIssue === 'denied'
      ? 'WebMIDI Permission Blocked'
      : midi.permissionIssue === 'backend_error'
      ? 'No MIDI Devices or Access Error'
      : midi.permissionIssue === 'unsupported'
      ? 'WebMIDI Not Supported'
      : midi.sysexStatus.code === 'timeout'
      ? 'MegaDrum SysEx Timeout'
      : midi.sysexStatus.code === 'midi_not_open'
      ? 'MIDI Ports Not Open'
      : 'MIDI / SysEx Alert';

  const alertKey = hasAlert
    ? `${midi.permissionIssue}|${midi.connectionPhase}|${midi.sysexStatus.code}|${alertText}`
    : '';

  useEffect(() => {
    if (!hasAlert) {
      lastAlertKeyRef.current = '';
      setAlertModalOpen(false);
      return;
    }
    if (connectionPopup) {
      lastAlertKeyRef.current = alertKey;
      setAlertModalOpen(false);
      return;
    }
    if (alertKey && alertKey !== lastAlertKeyRef.current) {
      lastAlertKeyRef.current = alertKey;
      setAlertModalOpen(true);
    }
  }, [alertKey, connectionPopup, hasAlert]);

  const handleDismissAlertModal = useCallback(() => {
    setAlertModalOpen(false);
    if (!isPermissionAlert) {
      midi.clearSysexStatus();
    }
  }, [isPermissionAlert, midi]);

  return (
    <NoteMapProvider onOpenNoteMapModal={() => setNoteMapModalOpen(true)}>
      <div className="h-screen flex flex-col bg-[var(--md-canvas)] text-slate-900 dark:text-slate-100 overflow-hidden">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        connectionPhase={midi.connectionPhase}
        canConnectMidi={midi.midiPermissionGranted}
        permissionState={midi.permissionState}
        onPrimaryAction={handlePrimaryTopBarAction}
        syncFlash={syncFlash}
        isBusy={midi.sysexStatus.code === 'working'}
      />

      <WorkspaceToolbar
        midiSupported={midi.supported}
        midiConnected={midi.connected}
        hasMidiAccess={midi.hasMidiAccess}
        midiPermissionGranted={midi.midiPermissionGranted}
        permissionState={midi.permissionState}
        connectionPhase={midi.connectionPhase}
        connectionMessage={midi.connectionMessage}
        hasAlert={hasAlert}
        onOpenAlertModal={() => setAlertModalOpen(true)}
        sysexStatus={midi.sysexStatus}
        inputs={midi.inputs}
        outputs={midi.outputs}
        selectedInputId={midi.selectedInputId}
        selectedOutputId={midi.selectedOutputId}
        onSelectInput={midi.setSelectedInputId}
        onSelectOutput={midi.setSelectedOutputId}
        onScanPorts={() => void midi.scanPorts({ userTriggered: true })}
        onConnectMidi={handleConnectMidi}
        onDisconnectMidi={handleDisconnectMidi}
        onOpenMidiOptions={() => setMidiOptionsModalOpen(true)}
        midi2Active={
          (midi.transportOptions.useSeparateMidi2In && Boolean(midi.transportOptions.midi2InputId)) ||
          (midi.transportOptions.useSeparateMidi2Out && Boolean(midi.transportOptions.midi2OutputId))
        }
        midiThruActive={
          midi.transportOptions.midiThruEnabled &&
          Boolean(midi.transportOptions.midiThruOutputId) &&
          midi.transportOptions.midiThruOutputId !== midi.selectedOutputId
        }
        sysexDelayMs={midi.transportOptions.sysexDelayMs}
        onGetAll={handleGetAllFromModule}
        onSendAll={handleSendAllToModule}
        liveUpdates={liveUpdates}
        onToggleLiveUpdates={handleToggleLiveUpdates}
        unsyncedCount={syncTotals.modifiedFields}
        selectedPresetId={selectedPresetId}
        onSelectPreset={handleSelectPreset}
        onImportFile={handleImportFile}
        onExportMds={handleExportMds}
        onExportSyx={handleExportSyx}
        onOpenPartialConfig={handleOpenPartialConfig}
        onOpenDiffModal={() => setDiffModalOpen(true)}
        canUndo={historyState.canUndo}
        canRedo={historyState.canRedo}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onOpenShortcuts={() => setShortcutsModalOpen(true)}
        onTestHit={() => handleTriggerPad(testHitPadId, 'head')}
        audioEnabled={audioEnabled}
        onToggleAudio={() => setAudioEnabled((a) => !a)}
        theme={theme}
        effectiveTheme={effectiveTheme}
        onSelectTheme={setTheme}
      />

      {autoSyncPromptOpen && midi.connectionPhase === 'connected' && (
        <div
          role="region"
          aria-label="Auto-Sync on Connect prompt"
          className="px-6 py-2 border-b border-blue-200 dark:border-blue-900/70 bg-blue-50/90 dark:bg-blue-950/40 flex flex-wrap items-center justify-between gap-3 text-xs shrink-0"
        >
          <span className="text-blue-900 dark:text-blue-100">
            <strong>MegaDrum connected.</strong> Pull full configuration from the module now?
            {syncTotals.modifiedFields > 0 && (
              <span className="ml-1.5 text-amber-700 dark:text-amber-300">
                ({syncTotals.modifiedFields} local change{syncTotals.modifiedFields === 1 ? '' : 's'} will be replaced)
              </span>
            )}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setAutoSyncPromptOpen(false);
                void handleGetAllFromModule();
              }}
              className="px-2.5 py-1 rounded text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white transition-colors"
            >
              Get All Now
            </button>
            <button
              type="button"
              onClick={() => setAutoSyncPromptOpen(false)}
              className="px-2.5 py-1 rounded text-xs font-medium border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)] transition-colors"
            >
              Keep Local Edits
            </button>
          </div>
        </div>
      )}

      {activeTab === 'pads' && (
        <KitPadsView
          fullConfig={config}
          pads={config.pads}
          thirdZones={config.thirdZones}
          positionals={config.positionals}
          curves={config.curves}
          syncSnapshot={moduleSnapshot}
          maxInputs={config.global.maxInputs}
          mcuTypeId={
            midi.connected && detectedHardware.mcuTypeId !== null
              ? detectedHardware.mcuTypeId
              : config.mcuTypeId
          }
          customNames={config.customNames || []}
          customPadNamesEnabled={config.global.customPadNames}
          selectedPairIndex={selectedPairIndex}
          activeHit={activeHit}
          audioEnabled={audioEnabled}
          autoSelectOnHit={autoSelectOnHit}
          sendTriggeredIn={config.misc.sendTriggeredIn}
          midiConnected={midi.connected}
          midiLogs={midi.midiLogs}
          livePedalPosition={livePedalPosition}
          showDockedMonitor={showDockedMonitor}
          lastTriggeredInput={lastTriggeredInput}
          onSelectPair={setSelectedPairIndex}
          onUpdatePad={handleUpdatePad}
          onUpdate3rdZone={handleUpdate3rdZone}
          onUpdatePositional={handleUpdatePositional}
          onApplyZoneTemplate={handleApplyZoneTemplate}
          onResetPair={handleResetPair}
          onRevertPairToModule={handleRevertPairToModule}
          onTriggerPad={handleTriggerPad}
          onSendPairSysex={handleSendPairSysex}
          onRequestPairSysex={handleRequestPairSysex}
          onGetAllPadsSysex={handleGetAllPadsSysex}
          onSendAllPadsSysex={handleSendAllPadsSysex}
          onOpenCustomNamesManager={() => setCustomNamesModalOpen(true)}
          onOpenCrossPadCopy={(opts) =>
            setCrossPadCopyModal({
              open: true,
              mode: opts?.mode ?? (selectedPairIndex === 0 ? 'input' : 'pair'),
              pairIndex: opts?.pairIndex ?? selectedPairIndex,
              padId: opts?.padId,
            })
          }
          onToggleAutoSelectOnHit={handleToggleAutoSelectOnHit}
          onEnableSendTriggeredIn={handleEnableSendTriggeredIn}
          onToggleDockedMonitor={() => setShowDockedMonitor((v) => !v)}
          onClearMidiLogs={midi.clearLogs}
          onOpenFullMidiLog={() => setActiveTab('log')}
          onSimulatePositionalHit={handleSimulatePositionalHit}
          onSavePairMdp={handleSavePairMdp}
          onLoadPairMdpFile={(file) => handleOpenPartialConfig('import', file)}
          onOpenPartialConfig={handleOpenPartialConfig}
          onBatchUpdatePads={handleBatchUpdatePads}
          onSendSelectedInputs={handleSendSelectedInputs}
          onRevertSelectedInputs={handleRevertSelectedInputs}
          onDownloadTextFile={handleDownloadTextFile}
        />
      )}

      {activeTab === 'pedal' && (
        <PedalView
          pedal={config.pedal}
          pads={config.pads}
          thirdZones={config.thirdZones}
          curves={config.curves}
          syncSnapshot={moduleSnapshot}
          livePedalPosition={livePedalPosition}
          lastRawAdc={lastRawAdc}
          midiConnected={midi.connected}
          audioEnabled={audioEnabled}
          pedalFormatMode={config.legacyPedalFormat ?? 'auto'}
          isLegacyPedal={isLegacyPedalFormat(
            config,
            midi.connected ? detectedHardware.mcuTypeId : null,
            midi.connected ? detectedHardware.version : null
          )}
          onUpdatePedalFormatMode={handleUpdatePedalFormatMode}
          onUpdatePedal={handleUpdatePedal}
          onUpdatePad={handleUpdatePad}
          onUpdate3rdZone={handleUpdate3rdZone}
          onRevertPedalToModule={handleRevertPedalToModule}
          onSimulatePedalMove={(ccVal) => {
            setLivePedalPosition(ccVal);
            midi.logSimulatedEvent({
              direction: 'in',
              type: 'cc',
              channel: config.global.globalMidiChannel,
              cc: config.pedal.cc,
              ccValue: ccVal,
              summary: `CC #${config.pedal.cc} (Hi-Hat Pedal) = ${ccVal}`,
              rawHex: formatBytesHex([
                0xb0 | ((config.global.globalMidiChannel - 1) & 0x0f),
                config.pedal.cc & 0x7f,
                ccVal & 0x7f,
              ]),
            });
          }}
          onSendPedalSysex={handleSendPedalSysex}
          onRequestPedalSysex={handleRequestPedalSysex}
          onRequestPedalRawLevel={handleRequestPedalRawLevel}
          onPollPedalRawSilent={handlePollPedalRawSilent}
          onJumpToHiHatPair={(pairIdx) => {
            setSelectedPairIndex(pairIdx);
            setActiveTab('pads');
          }}
          onNotice={showNotice}
        />
      )}

      {activeTab === 'curves' && (
        <CurvesView
          curves={config.curves}
          pads={config.pads}
          pedal={config.pedal}
          maxInputs={config.global.maxInputs}
          activeHit={activeHit}
          syncSnapshot={moduleSnapshot}
          onUpdateCurve={handleUpdateCurve}
          onCopyCurveToTargets={handleCopyCurveToTargets}
          onRevertCurveToModule={handleRevertCurveToModule}
          onGetCurveSysex={handleGetCurveSysex}
          onSendCurveSysex={handleSendCurveSysex}
          onGetAllCurvesSysex={handleGetAllCurvesSysex}
          onSendAllCurvesSysex={handleSendAllCurvesSysex}
          onDownloadTextFile={handleDownloadTextFile}
          onOpenPartialConfig={handleOpenPartialConfig}
          onJumpToPadPair={(pairIdx) => {
            setSelectedPairIndex(pairIdx);
            setActiveTab('pads');
          }}
          onJumpToPedal={() => setActiveTab('pedal')}
          onNotice={showNotice}
        />
      )}

      {activeTab === 'global' && (
        <GlobalMiscView
          globalConfig={config.global}
          miscConfig={config.misc}
          syncSnapshot={moduleSnapshot}
          customNames={config.customNames || []}
          snapCustomNames={moduleSnapshot.customNames}
          midiConnected={midi.connected}
          canUseMidiControls={midi.supported && (midi.midiPermissionGranted || midi.connected)}
          inputs={midi.inputs}
          outputs={midi.outputs}
          selectedInputId={midi.selectedInputId}
          selectedOutputId={midi.selectedOutputId}
          onSelectInput={midi.setSelectedInputId}
          onSelectOutput={midi.setSelectedOutputId}
          onScanPorts={() => void midi.scanPorts({ userTriggered: true })}
          transportOptions={midi.transportOptions}
          onUpdateTransportOptions={midi.updateTransportOptions}
          onResetTransportOptions={midi.resetTransportOptions}
          chainId={config.chainId}
          version={
            midi.connected && detectedHardware.version
              ? detectedHardware.version
              : 'Unknown'
          }
          mcuTypeId={
            midi.connected && detectedHardware.mcuTypeId !== null
              ? detectedHardware.mcuTypeId
              : 0
          }
          configMcuTypeId={config.mcuTypeId}
          detectedMcuTypeId={midi.connected ? detectedHardware.mcuTypeId : null}
          pedalFormatMode={config.legacyPedalFormat ?? 'auto'}
          isLegacyPedal={isLegacyPedalFormat(
            config,
            midi.connected ? detectedHardware.mcuTypeId : null,
            midi.connected ? detectedHardware.version : null
          )}
          onUpdateMcuTypeId={handleUpdateMcuTypeId}
          onUpdatePedalFormatMode={handleUpdatePedalFormatMode}
          theme={theme}
          effectiveTheme={effectiveTheme}
          onSelectTheme={setTheme}
          onUpdateGlobal={handleUpdateGlobal}
          onUpdateMisc={handleUpdateMisc}
          onUpdateChainId={handleUpdateChainId}
          onUpdateCustomName={handleUpdateCustomName}
          onGetCustomName={handleGetCustomName}
          onSendCustomName={handleSendCustomName}
          onGetAllCustomNames={handleGetAllCustomNames}
          onSendAllCustomNames={handleSendAllCustomNames}
          onRevertGlobalToModule={handleRevertGlobalToModule}
          onRevertMiscToModule={handleRevertMiscToModule}
          onGetGlobal={handleGetGlobal}
          onSendGlobal={handleSendGlobal}
          onGetMisc={handleGetMisc}
          onSendMisc={handleSendMisc}
          onQueryHardware={handleQueryHardware}
        />
      )}

      {activeTab === 'log' && (
        <MidiLogView
          logs={midi.midiLogs}
          config={config}
          midiConnected={midi.connected}
          livePedalPosition={livePedalPosition}
          onClearLogs={midi.clearLogs}
          onTestHit={() => handleTriggerPad(testHitPadId, 'head')}
          onSimulatePositionalHit={handleSimulatePositionalHit}
          onJumpToPadPair={(pairIdx) => {
            setSelectedPairIndex(pairIdx);
            setActiveTab('pads');
          }}
        />
      )}

      {activeTab === 'sysex' && (
        <SysexMonitorView
          config={config}
          midiConnected={midi.connected}
          detectedVersion={detectedHardware.version}
          detectedMcuTypeId={detectedHardware.mcuTypeId}
          logs={midi.midiLogs}
          onClearLogs={midi.clearLogs}
          onOpenMidiLog={() => setActiveTab('log')}
          onGetAllFromModule={handleGetAllFromModule}
          onSendAllToModule={handleSendAllToModule}
          unsyncedCount={syncTotals.modifiedFields}
          onSaveToSlot={async (slot) => {
            await executeQueue(
              [
                {
                  kind: 'fire_and_forget',
                  packet: buildSaveSlotSysex(slot - 1, configRef.current.chainId),
                  expectedCmd: MD_SYSEX_CMD.CONFIG_SAVE,
                  label: `Save to Slot ${slot}`,
                },
              ],
              () => `Saved config to EEPROM Slot ${slot}`
            );
          }}
          onLoadFromSlot={async (slot) => {
            const res = await executeQueue(
              [
                {
                  kind: 'fire_and_forget',
                  packet: buildLoadSlotSysex(slot - 1, configRef.current.chainId),
                  expectedCmd: MD_SYSEX_CMD.CONFIG_LOAD,
                  label: `Load Slot ${slot}`,
                },
              ],
              () => `Loaded EEPROM Slot ${slot} on MegaDrum — click Get All to sync parameters`
            );
            if (res.ok) {
              setModuleSnapshot(createEmptySyncSnapshot());
            }
          }}
          onQueryConfigCount={handleQueryConfigCount}
          onQueryConfigCurrent={handleQueryConfigCurrent}
          onReadConfigName={handleReadConfigName}
          onSaveConfigName={handleSaveConfigName}
          onExportMds={handleExportMds}
          onExportSyx={handleExportSyx}
          onExportJson={handleExportJson}
          onOpenPartialConfig={handleOpenPartialConfig}
          onQueryHardware={handleQueryHardware}
          preselectedInputName={
            midi.inputs.find((i) => i.id === midi.selectedInputId)?.name ||
            midi.lastUsedInputName
          }
          preselectedOutputName={
            midi.outputs.find((o) => o.id === midi.selectedOutputId)?.name ||
            midi.lastUsedOutputName
          }
          onOpenMidiOptions={() => setMidiOptionsModalOpen(true)}
          onOpenPreselectedPortsForFirmware={midi.openPreselectedPortsForFirmware}
          onCloseTemporaryMidiPorts={midi.disconnect}
          onSendBootloaderEnter={midi.sendSysex}
          onSendFirmwareFrameWithAck={midi.sendFirmwareFrameWithAck}
          onPostUpgradeReconnectAndVerify={handlePostUpgradeReconnectAndVerify}
          onNotice={(msg) => showNotice(msg)}
        />
      )}

      <ConnectionStatusPopup
        popup={connectionPopup}
        onDismiss={handleDismissConnectionPopup}
        onRequestPermission={handleRequestMidiPermission}
        isInIframe={midi.isInIframe}
        isFirefox={midi.isFirefox}
        permissionRequesting={midi.permissionRequesting}
      />

      <MidiAlertModal
        open={alertModalOpen && !connectionPopup}
        title={alertTitle}
        alertText={alertText}
        isPermissionAlert={isPermissionAlert}
        isNoPortsAlert={midi.connectionPhase === 'no_ports'}
        permissionIssue={midi.permissionIssue}
        permissionRequesting={midi.permissionRequesting}
        permissionAttemptCount={midi.permissionAttemptCount}
        midiSupported={midi.supported}
        isInIframe={midi.isInIframe}
        isFirefox={midi.isFirefox}
        onRequestPermission={handleRequestMidiPermission}
        onScanPorts={() => void midi.scanPorts({ userTriggered: true })}
        onDismiss={handleDismissAlertModal}
      />

      <CustomPadNamesModal
        open={customNamesModalOpen}
        onDismiss={() => setCustomNamesModalOpen(false)}
        customNames={config.customNames || []}
        snapCustomNames={moduleSnapshot.customNames}
        mcuTypeId={
          midi.connected && detectedHardware.mcuTypeId !== null
            ? detectedHardware.mcuTypeId
            : config.mcuTypeId
        }
        customPadNamesEnabled={config.global.customPadNames}
        midiConnected={midi.connected}
        onUpdateCustomName={handleUpdateCustomName}
        onGetCustomName={handleGetCustomName}
        onSendCustomName={handleSendCustomName}
        onGetAllCustomNames={handleGetAllCustomNames}
        onSendAllCustomNames={handleSendAllCustomNames}
        onEnableCustomPadNames={() => handleUpdateGlobal({ customPadNames: true })}
        compact
      />

      <CrossPadCopyModal
        open={crossPadCopyModal.open}
        onDismiss={() => setCrossPadCopyModal((prev) => ({ ...prev, open: false }))}
        pads={config.pads}
        thirdZones={config.thirdZones}
        positionals={config.positionals}
        customNames={config.customNames || []}
        maxInputs={config.global.maxInputs}
        initialPairIndex={crossPadCopyModal.pairIndex}
        initialPadId={crossPadCopyModal.padId}
        initialMode={crossPadCopyModal.mode}
        onApplyCopy={handleCrossPadCopy}
      />

      <MidiOptionsModal
        open={midiOptionsModalOpen}
        onDismiss={() => setMidiOptionsModalOpen(false)}
        inputs={midi.inputs}
        outputs={midi.outputs}
        selectedInputId={midi.selectedInputId}
        selectedOutputId={midi.selectedOutputId}
        onSelectInput={midi.setSelectedInputId}
        onSelectOutput={midi.setSelectedOutputId}
        onScanPorts={() => void midi.scanPorts({ userTriggered: true })}
        midiConnected={midi.connected}
        canUseMidiControls={midi.supported && (midi.midiPermissionGranted || midi.connected)}
        transportOptions={midi.transportOptions}
        onUpdateTransportOptions={midi.updateTransportOptions}
        onResetTransportOptions={midi.resetTransportOptions}
        hardwareMidi2ForSysex={config.global.midi2ForSysex}
        onToggleHardwareMidi2ForSysex={(enabled) =>
          handleUpdateGlobal({ midi2ForSysex: enabled })
        }
      />

      <NoteMapModal
        open={noteMapModalOpen}
        onDismiss={() => setNoteMapModalOpen(false)}
        audioEnabled={audioEnabled}
      />

      <PartialConfigModal
        open={partialConfigModal.open}
        initialMode={partialConfigModal.mode}
        initialFile={partialConfigModal.initialFile}
        config={config}
        selectedPairIndex={selectedPairIndex}
        onDismiss={() =>
          setPartialConfigModal((prev) => ({ ...prev, open: false, initialFile: null }))
        }
        onApplyImport={handleApplyPartialImport}
        onDownloadTextFile={handleDownloadTextFile}
      />

      <ConfigDiffModal
        open={diffModalOpen}
        config={config}
        syncSnapshot={moduleSnapshot}
        midiConnected={midi.connected}
        detectedMcuTypeId={midi.connected ? detectedHardware.mcuTypeId : null}
        onDismiss={() => setDiffModalOpen(false)}
        onApplyConfigChange={handleApplyPartialImport}
        onSendModifiedBlocks={handleSendModifiedBlocks}
        onJumpToSection={handleJumpToDiffSection}
      />

      <ShortcutsModal
        open={shortcutsModalOpen}
        onDismiss={() => setShortcutsModalOpen(false)}
      />

      {notice && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-4 right-4 z-50 px-4 py-2.5 rounded-md text-xs font-medium shadow-lg border ${
            notice.isError
              ? 'bg-red-600 text-white border-red-500'
              : 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-700 dark:border-slate-300'
          }`}
        >
          {notice.text}
        </div>
      )}
      </div>
    </NoteMapProvider>
  );
}
