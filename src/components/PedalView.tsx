import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Compass,
  Play,
  RotateCcw,
  Sliders,
  Square,
  Volume2,
  Wrench,
} from 'lucide-react';
import {
  CurveConfig,
  ModuleSyncSnapshot,
  PadConfig,
  PedalConfig,
  PedalFormatCompatMode,
  PedalType,
  ThirdZoneConfig,
} from '../types/megadrum';
import { useNoteMap } from '../contexts/NoteMapContext';
import { playDrumSound } from '../utils/drumAudio';
import { getFieldSync, getPedalSyncSummary } from '../utils/syncStatus';
import { SliderParam } from './KitPadsView';
import { MidiNoteSelect } from './MidiNoteSelect';
import {
  ParamLabelRow,
  SectionSyncBanner,
  syncInputClass,
  syncLabelClass,
} from './SyncIndicator';

interface PedalViewProps {
  pedal: PedalConfig;
  pads: PadConfig[];
  thirdZones: ThirdZoneConfig[];
  curves: CurveConfig[];
  syncSnapshot: ModuleSyncSnapshot;
  livePedalPosition: number; // 0..127 CC
  lastRawAdc: number | null;
  midiConnected: boolean;
  audioEnabled: boolean;
  pedalFormatMode: PedalFormatCompatMode;
  isLegacyPedal: boolean;
  onUpdatePedalFormatMode: (mode: PedalFormatCompatMode) => void;
  onUpdatePedal: (patch: Partial<PedalConfig>) => void;
  onUpdatePad: (padId: number, patch: Partial<PadConfig>) => void;
  onUpdate3rdZone: (pairIndex: number, patch: Partial<ThirdZoneConfig>) => void;
  onRevertPedalToModule: () => void;
  onSimulatePedalMove: (ccValue: number) => void;
  onSendPedalSysex: () => void;
  onRequestPedalSysex: () => void;
  onRequestPedalRawLevel: (assignTo?: 'low' | 'high') => Promise<number | null> | void;
  onPollPedalRawSilent: () => Promise<number | null>;
  onJumpToHiHatPair?: (pairIndex: number) => void;
  onNotice?: (text: string, isError?: boolean) => void;
}

type ActivePedalZoneKey =
  | 'open'
  | 'semi1'
  | 'semi2'
  | 'half1'
  | 'half2'
  | 'semiClosed'
  | 'closed';

interface HardwarePedalPreset {
  id: string;
  label: string;
  description: string;
  patch: Partial<PedalConfig>;
}

const HARDWARE_PEDAL_PRESETS: HardwarePedalPreset[] = [
  {
    id: 'roland-vh11',
    label: 'Roland VH-11 / FD-8 / FD-9',
    description: 'Foot controller mode, reversed polarity, New Chick Algorithm, soft chicks',
    patch: {
      type: 'foot_controller',
      reverseLevels: true,
      altIn: false,
      autoLevels: false,
      newAlgorithm: true,
      softChicks: true,
      cc: 4,
      ccRdcLvl: 2,
      lowLevel: 110,
      highLevel: 860,
      openLevel: 14,
      semiOpenLevel: 32,
      semiOpenLevel2: 50,
      halfOpenLevel: 68,
      halfOpenLevel2: 86,
      closedLevel: 108,
      chickParam1: 380,
      chickParam2: 210,
      chickParam3: 590,
    },
  },
  {
    id: 'yamaha-rhh135',
    label: 'Yamaha RHH-135 / HH65',
    description: 'Potentiometer mode, Alt Input enabled, reversed resistance curve',
    patch: {
      type: 'potentiometer',
      reverseLevels: true,
      altIn: true,
      autoLevels: false,
      newAlgorithm: true,
      softChicks: true,
      cc: 4,
      ccRdcLvl: 2,
      lowLevel: 95,
      highLevel: 780,
      openLevel: 15,
      semiOpenLevel: 33,
      semiOpenLevel2: 51,
      halfOpenLevel: 69,
      halfOpenLevel2: 87,
      closedLevel: 110,
      chickParam1: 360,
      chickParam2: 200,
      chickParam3: 560,
    },
  },
  {
    id: 'optical-hall',
    label: 'Optical / Hall Sensor (GoEdrum / DIY)',
    description: 'Potentiometer mode, direct polarity (Low=Open, High=Closed), wide travel',
    patch: {
      type: 'potentiometer',
      reverseLevels: false,
      altIn: false,
      autoLevels: false,
      newAlgorithm: true,
      softChicks: true,
      cc: 4,
      ccRdcLvl: 1,
      lowLevel: 80,
      highLevel: 910,
      openLevel: 14,
      semiOpenLevel: 32,
      semiOpenLevel2: 50,
      halfOpenLevel: 68,
      halfOpenLevel2: 86,
      closedLevel: 108,
      chickParam1: 390,
      chickParam2: 215,
      chickParam3: 600,
    },
  },
  {
    id: 'legacy-pot',
    label: 'Legacy Pot / Classic Chick Algorithm',
    description: 'Classic Chick Threshold / Short / Long timing with Auto Levels enabled',
    patch: {
      type: 'potentiometer',
      reverseLevels: false,
      altIn: false,
      autoLevels: true,
      newAlgorithm: false,
      softChicks: false,
      cc: 4,
      ccRdcLvl: 2,
      chickThres: 55,
      shortThres: 35,
      longThres: 85,
      chickDelay: 25,
    },
  },
];

const HH_INPUT_OPTIONS = Array.from({ length: 27 }, (_, i) => (i + 1) * 2); // 2, 4 .. 54

function getEvenZoneLevels(isLegacy: boolean): Partial<PedalConfig> {
  if (isLegacy) {
    return {
      openLevel: 16,
      semiOpenLevel: 44,
      semiOpenLevel2: 58,
      halfOpenLevel: 76,
      halfOpenLevel2: 92,
      closedLevel: 108,
    };
  }
  return {
    openLevel: 14,
    semiOpenLevel: 32,
    semiOpenLevel2: 50,
    halfOpenLevel: 68,
    halfOpenLevel2: 86,
    closedLevel: 108,
  };
}

export const PedalView: React.FC<PedalViewProps> = ({
  pedal,
  pads,
  thirdZones,
  curves,
  syncSnapshot,
  livePedalPosition,
  lastRawAdc,
  midiConnected,
  audioEnabled,
  pedalFormatMode,
  isLegacyPedal,
  onUpdatePedalFormatMode,
  onUpdatePedal,
  onUpdatePad,
  onUpdate3rdZone,
  onRevertPedalToModule,
  onSimulatePedalMove,
  onSendPedalSysex,
  onRequestPedalSysex,
  onRequestPedalRawLevel,
  onPollPedalRawSilent,
  onJumpToHiHatPair,
  onNotice,
}) => {
  const { formatNote } = useNoteMap();

  // Live Raw ADC Polling & Session Min/Max tracker
  const [livePolling, setLivePolling] = useState(false);
  const [observedMinAdc, setObservedMinAdc] = useState<number | null>(null);
  const [observedMaxAdc, setObservedMaxAdc] = useState<number | null>(null);
  const pollInFlightRef = useRef(false);

  // Guided 3-Step Calibration Wizard
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardOpenAdc, setWizardOpenAdc] = useState<number | null>(null);
  const [wizardClosedAdc, setWizardClosedAdc] = useState<number | null>(null);
  const [wizardMarginPct, setWizardMarginPct] = useState<number>(3);
  const [wizardDisableAuto, setWizardDisableAuto] = useState<boolean>(true);
  const [wizardSpaceZones, setWizardSpaceZones] = useState<boolean>(true);
  const [wizardCapturing, setWizardCapturing] = useState<'open' | 'closed' | null>(null);

  const snapPedal = syncSnapshot.pedal;
  const pedalSummary = getPedalSyncSummary(pedal, snapPedal, isLegacyPedal);

  const fType = getFieldSync(pedal, snapPedal, 'type');
  const fHhInput = getFieldSync(pedal, snapPedal, 'hhInput');
  const fCurve = getFieldSync(pedal, snapPedal, 'curve');
  const fChickCurve = getFieldSync(pedal, snapPedal, 'chickCurve');

  // Linked Hi-Hat Input Pair (for Open notes in the matrix!)
  const hhPairIndex = Math.max(1, Math.min(27, Math.floor(pedal.hhInput / 2)));
  const hhBowPad = pads[pedal.hhInput - 1];
  const hhEdgePad = pads[pedal.hhInput];
  const hhThirdZone = thirdZones[hhPairIndex - 1];

  const openBowNote = hhBowPad ? hhBowPad.note : pedal.bowOpenNote;
  const openEdgeNote = hhEdgePad ? hhEdgePad.note : pedal.edgeOpenNote;
  const openBellNote = hhThirdZone ? hhThirdZone.note : pedal.bellOpenNote;

  // Derived simulated raw ADC if hardware hasn't reported one yet
  const rawAdcDisplay = useMemo(() => {
    if (lastRawAdc !== null) return lastRawAdc;
    const span = Math.max(1, pedal.highLevel - pedal.lowLevel);
    const ratio = pedal.reverseLevels
      ? (127 - livePedalPosition) / 127
      : livePedalPosition / 127;
    return Math.max(0, Math.min(1023, Math.round(pedal.lowLevel + ratio * span)));
  }, [lastRawAdc, livePedalPosition, pedal.highLevel, pedal.lowLevel, pedal.reverseLevels]);

  // Track observed min/max raw ADC while live polling or receiving samples
  useEffect(() => {
    if (lastRawAdc === null) return;
    setObservedMinAdc((prev) => (prev === null ? lastRawAdc : Math.min(prev, lastRawAdc)));
    setObservedMaxAdc((prev) => (prev === null ? lastRawAdc : Math.max(prev, lastRawAdc)));
  }, [lastRawAdc]);

  // Live 0x12 Raw ADC polling loop when toggled ON & connected
  useEffect(() => {
    if (!livePolling || !midiConnected) {
      if (!midiConnected && livePolling) setLivePolling(false);
      return;
    }
    let cancelled = false;
    const tick = async () => {
      if (cancelled || pollInFlightRef.current) return;
      pollInFlightRef.current = true;
      try {
        await onPollPedalRawSilent();
      } finally {
        pollInFlightRef.current = false;
      }
    };
    void tick();
    const timer = window.setInterval(() => {
      void tick();
    }, 280);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [livePolling, midiConnected, onPollPedalRawSilent]);

  // Active zone calculation (0 = Open -> 127 = Closed)
  const { activeZoneKey, activeZoneLabel, hasLevelOrderIssue, zoneSegments } = useMemo(() => {
    const pos = livePedalPosition;
    const levels = isLegacyPedal
      ? [pedal.openLevel, pedal.semiOpenLevel, pedal.halfOpenLevel, pedal.closedLevel]
      : [
          pedal.openLevel,
          pedal.semiOpenLevel,
          pedal.semiOpenLevel2,
          pedal.halfOpenLevel,
          pedal.halfOpenLevel2,
          pedal.closedLevel,
        ];

    let outOfOrder = false;
    for (let i = 1; i < levels.length; i++) {
      if (levels[i] < levels[i - 1]) {
        outOfOrder = true;
        break;
      }
    }

    let zKey: ActivePedalZoneKey = 'open';
    let zLabel = 'Open';
    if (pos >= pedal.closedLevel) {
      zKey = 'closed';
      zLabel = 'Closed';
    } else if (isLegacyPedal) {
      if (pos > pedal.halfOpenLevel) {
        zKey = 'semiClosed';
        zLabel = 'Semi-Closed';
      } else if (pos > pedal.semiOpenLevel) {
        zKey = 'half1';
        zLabel = 'Half-Open';
      } else if (pos > pedal.openLevel) {
        zKey = 'semi1';
        zLabel = 'Semi-Open';
      }
    } else {
      if (pos > pedal.halfOpenLevel2) {
        zKey = 'semiClosed';
        zLabel = 'Semi-Closed';
      } else if (pos > pedal.halfOpenLevel) {
        zKey = 'half2';
        zLabel = 'Half-Open 2';
      } else if (pos > pedal.semiOpenLevel2) {
        zKey = 'half1';
        zLabel = 'Half-Open 1';
      } else if (pos > pedal.semiOpenLevel) {
        zKey = 'semi2';
        zLabel = 'Semi-Open 2';
      } else if (pos > pedal.openLevel) {
        zKey = 'semi1';
        zLabel = 'Semi-Open 1';
      }
    }

    // Build safe clamped non-overlapping visual segments from 0..127
    const clamp127 = (n: number) => Math.max(0, Math.min(127, n));
    const tOpen = clamp127(pedal.openLevel);
    const tSemi1 = Math.max(tOpen, clamp127(pedal.semiOpenLevel));
    const tSemi2 = isLegacyPedal ? tSemi1 : Math.max(tSemi1, clamp127(pedal.semiOpenLevel2));
    const tHalf1 = Math.max(tSemi2, clamp127(pedal.halfOpenLevel));
    const tHalf2 = isLegacyPedal ? tHalf1 : Math.max(tHalf1, clamp127(pedal.halfOpenLevel2));
    const tClosed = Math.max(tHalf2, clamp127(pedal.closedLevel));

    const segs: {
      key: ActivePedalZoneKey;
      label: string;
      start: number;
      end: number;
      cls: string;
    }[] = isLegacyPedal
      ? [
          {
            key: 'open',
            label: 'Open',
            start: 0,
            end: tOpen,
            cls: 'bg-slate-200/70 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300',
          },
          {
            key: 'semi1',
            label: 'Semi-Open',
            start: tOpen,
            end: tSemi1,
            cls: 'bg-sky-500/15 text-sky-800 dark:text-sky-300',
          },
          {
            key: 'half1',
            label: 'Half-Open',
            start: tSemi1,
            end: tHalf1,
            cls: 'bg-blue-500/15 text-blue-800 dark:text-blue-300',
          },
          {
            key: 'semiClosed',
            label: 'Semi-Closed',
            start: tHalf1,
            end: tClosed,
            cls: 'bg-amber-500/15 text-amber-800 dark:text-amber-300',
          },
          {
            key: 'closed',
            label: 'Closed',
            start: tClosed,
            end: 127,
            cls: 'bg-emerald-500/20 text-emerald-800 dark:text-emerald-300',
          },
        ]
      : [
          {
            key: 'open',
            label: 'Open',
            start: 0,
            end: tOpen,
            cls: 'bg-slate-200/70 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300',
          },
          {
            key: 'semi1',
            label: 'SO1',
            start: tOpen,
            end: tSemi1,
            cls: 'bg-sky-500/15 text-sky-800 dark:text-sky-300',
          },
          {
            key: 'semi2',
            label: 'SO2',
            start: tSemi1,
            end: tSemi2,
            cls: 'bg-cyan-500/15 text-cyan-800 dark:text-cyan-300',
          },
          {
            key: 'half1',
            label: 'HO1',
            start: tSemi2,
            end: tHalf1,
            cls: 'bg-blue-500/15 text-blue-800 dark:text-blue-300',
          },
          {
            key: 'half2',
            label: 'HO2',
            start: tHalf1,
            end: tHalf2,
            cls: 'bg-indigo-500/15 text-indigo-800 dark:text-indigo-300',
          },
          {
            key: 'semiClosed',
            label: 'SC',
            start: tHalf2,
            end: tClosed,
            cls: 'bg-amber-500/15 text-amber-800 dark:text-amber-300',
          },
          {
            key: 'closed',
            label: 'Closed',
            start: tClosed,
            end: 127,
            cls: 'bg-emerald-500/20 text-emerald-800 dark:text-emerald-300',
          },
        ];

    return {
      activeZoneKey: zKey,
      activeZoneLabel: zLabel,
      hasLevelOrderIssue: outOfOrder,
      zoneSegments: segs,
    };
  }, [isLegacyPedal, livePedalPosition, pedal]);

  // Calibration health diagnostics
  const adcSpan = pedal.highLevel - pedal.lowLevel;
  const calibrationWarnings = useMemo(() => {
    const list: string[] = [];
    if (pedal.lowLevel >= pedal.highLevel) {
      list.push(
        'Low Level must be strictly smaller than High Level. Use Reverse Levels if your pedal voltage decreases when pressed.'
      );
    } else if (adcSpan < 80) {
      list.push(
        `Calibrated ADC span is very narrow (${adcSpan}). Check cabling, Pedal Type (Pot vs FootContr), or try toggling Alt Input.`
      );
    }
    if (pedal.autoLevels) {
      list.push(
        'Auto Levels is ON — MegaDrum will dynamically widen Low/High bounds as you press the pedal.'
      );
    }
    return list;
  }, [adcSpan, pedal.autoLevels, pedal.highLevel, pedal.lowLevel]);

  // Wizard computed preview
  const wizardPreview = useMemo(() => {
    if (wizardOpenAdc === null || wizardClosedAdc === null) return null;
    const rawMin = Math.min(wizardOpenAdc, wizardClosedAdc);
    const rawMax = Math.max(wizardOpenAdc, wizardClosedAdc);
    const rawSpan = rawMax - rawMin;
    const margin = Math.round((rawSpan * wizardMarginPct) / 100);
    const computedLow = Math.max(0, Math.min(1022, rawMin + margin));
    const computedHigh = Math.max(computedLow + 1, Math.min(1023, rawMax - margin));
    const reverseDetected = wizardClosedAdc < wizardOpenAdc;
    return {
      rawSpan,
      computedLow,
      computedHigh,
      reverseDetected,
      tooClose: rawSpan < 25,
    };
  }, [wizardClosedAdc, wizardMarginPct, wizardOpenAdc]);

  const handleCaptureWizardStep = async (step: 'open' | 'closed') => {
    setWizardCapturing(step);
    try {
      let captured: number | null = null;
      if (midiConnected) {
        captured = await onPollPedalRawSilent();
      }
      if (captured === null) {
        captured = rawAdcDisplay;
      }
      if (step === 'open') {
        setWizardOpenAdc(captured);
      } else {
        setWizardClosedAdc(captured);
      }
    } finally {
      setWizardCapturing(null);
    }
  };

  const handleApplyWizard = (alsoSend: boolean) => {
    if (!wizardPreview || wizardPreview.tooClose) return;
    const patch: Partial<PedalConfig> = {
      lowLevel: wizardPreview.computedLow,
      highLevel: wizardPreview.computedHigh,
      reverseLevels: wizardPreview.reverseDetected,
      ...(wizardDisableAuto ? { autoLevels: false } : {}),
      ...(wizardSpaceZones ? getEvenZoneLevels(isLegacyPedal) : {}),
    };
    onUpdatePedal(patch);
    onNotice?.(
      `Applied pedal calibration: Low ${wizardPreview.computedLow}, High ${wizardPreview.computedHigh}, Reverse ${
        wizardPreview.reverseDetected ? 'ON' : 'OFF'
      }`
    );
    if (alsoSend && midiConnected) {
      window.setTimeout(() => {
        onSendPedalSysex();
      }, 60);
    }
    setWizardOpen(false);
  };

  const handleApplyHardwarePreset = (presetId: string) => {
    const preset = HARDWARE_PEDAL_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    onUpdatePedal(preset.patch);
    onNotice?.(`Applied "${preset.label}" pedal calibration preset (MIDI notes preserved)`);
  };

  const handleAutoSpaceZones = () => {
    onUpdatePedal(getEvenZoneLevels(isLegacyPedal));
    onNotice?.(
      isLegacyPedal
        ? 'Distributed 5-zone Legacy pedal levels evenly across CC 0–127'
        : 'Distributed 7-zone pedal levels evenly across CC 0–127'
    );
  };

  const handleAuditionState = (note: number) => {
    if (audioEnabled && note > 0) {
      playDrumSound(note, 106);
    }
  };

  const handleUpdateOpenMatrixNote = (zone: 'Bow' | 'Edge' | 'Bell', nextNote: number) => {
    const clamped = Math.max(0, Math.min(127, nextNote));
    if (zone === 'Bow') {
      if (hhBowPad) {
        onUpdatePad(hhBowPad.id, { note: clamped });
      }
      onUpdatePedal({ bowOpenNote: clamped });
    } else if (zone === 'Edge') {
      if (hhEdgePad) {
        onUpdatePad(hhEdgePad.id, { note: clamped });
      }
      onUpdatePedal({ edgeOpenNote: clamped });
    } else {
      if (hhThirdZone) {
        onUpdate3rdZone(hhPairIndex, { note: clamped });
      }
      onUpdatePedal({ bellOpenNote: clamped });
    }
  };

  // Matrix columns (dynamic based on Modern 95B vs Legacy 79B)
  const matrixColumns = useMemo(() => {
    type MatrixCol = {
      id: ActivePedalZoneKey;
      label: string;
      subLabel?: string;
      isOpenInput?: boolean;
      bowKey?: keyof PedalConfig;
      edgeKey?: keyof PedalConfig;
      bellKey?: keyof PedalConfig;
    };
    const cols: MatrixCol[] = [
      {
        id: 'open',
        label: 'Open',
        subLabel: `In ${pedal.hhInput}/${pedal.hhInput + 1}`,
        isOpenInput: true,
      },
      {
        id: 'semi1',
        label: isLegacyPedal ? 'Semi-Open' : 'Semi-Open 1',
        bowKey: 'bowSemiOpenNote',
        edgeKey: 'edgeSemiOpenNote',
        bellKey: 'bellSemiOpenNote',
      },
    ];
    if (!isLegacyPedal) {
      cols.push({
        id: 'semi2',
        label: 'Semi-Open 2',
        bowKey: 'bowSemiOpen2Note',
        edgeKey: 'edgeSemiOpen2Note',
        bellKey: 'bellSemiOpen2Note',
      });
    }
    cols.push({
      id: 'half1',
      label: isLegacyPedal ? 'Half-Open' : 'Half-Open 1',
      bowKey: 'bowHalfOpenNote',
      edgeKey: 'edgeHalfOpenNote',
      bellKey: 'bellHalfOpenNote',
    });
    if (!isLegacyPedal) {
      cols.push({
        id: 'half2',
        label: 'Half-Open 2',
        bowKey: 'bowHalfOpen2Note',
        edgeKey: 'edgeHalfOpen2Note',
        bellKey: 'bellHalfOpen2Note',
      });
    }
    cols.push(
      {
        id: 'semiClosed',
        label: 'Semi-Closed',
        bowKey: 'bowSemiClosedNote',
        edgeKey: 'edgeSemiClosedNote',
        bellKey: 'bellSemiClosedNote',
      },
      {
        id: 'closed',
        label: 'Closed',
        bowKey: 'bowClosedNote',
        edgeKey: 'edgeClosedNote',
        bellKey: 'bellClosedNote',
      }
    );
    return cols;
  }, [isLegacyPedal, pedal.hhInput]);

  return (
    <main className="flex-1 overflow-y-auto p-5 lg:p-6">
      <div className="max-w-6xl mx-auto space-y-5">
        {/* Header with Firmware Format Selector + Get/Send/Read Raw ADC */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-lg font-display font-semibold text-slate-900 dark:text-white">
                Hi-Hat Pedal Calibration &amp; Zones
              </h1>
              <SectionSyncBanner
                state={pedalSummary.state}
                diffCount={pedalSummary.diffCount}
                unknownLabel="Sync unknown · Click Get Pedal to read from MegaDrum"
                onRevert={snapPedal ? onRevertPedalToModule : undefined}
              />
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Calibrate raw ADC travel bounds, chick/splash algorithm, and Bow/Edge/Bell zone notes (SysEx 0x02{' '}
              {isLegacyPedal ? '· Legacy 79B 5-Zone' : '· Modern 95B 7-Zone'} / Raw 0x12)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
              <span className="sr-only">Pedal SysEx Format</span>
              <select
                value={pedalFormatMode}
                onChange={(e) => onUpdatePedalFormatMode(e.target.value as PedalFormatCompatMode)}
                title="Choose Modern 95-byte (7-Zone) or Legacy 79-byte (Pre-2017 / STM32F205TEST1 5-Zone) Pedal SysEx packet format"
                className="px-2.5 py-1.5 text-xs font-medium rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200"
              >
                <option value="auto">
                  Format: Auto ({isLegacyPedal ? 'Legacy 79B' : 'Modern 95B'})
                </option>
                <option value="modern_95b">Modern 95B (7-Zone)</option>
                <option value="legacy_79b">Legacy 79B (Pre-2017 / 5-Zone)</option>
              </select>
            </label>
            <button
              type="button"
              onClick={() => void onRequestPedalRawLevel()}
              className="px-3 py-1.5 text-xs font-medium rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)] transition-colors"
            >
              Read Raw ADC
            </button>
            <button
              type="button"
              onClick={onRequestPedalSysex}
              className="px-3 py-1.5 text-xs font-medium rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)] transition-colors"
            >
              Get Pedal
            </button>
            <button
              type="button"
              onClick={onSendPedalSysex}
              className={`px-3 py-1.5 text-xs rounded border transition-colors tabular-nums ${
                pedalSummary.state === 'modified'
                  ? 'font-semibold border-amber-600 bg-amber-600 hover:bg-amber-700 text-white'
                  : 'font-medium border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)]'
              }`}
            >
              {pedalSummary.state === 'modified'
                ? `Send Pedal (${pedalSummary.diffCount})`
                : 'Send Pedal'}
            </button>
          </div>
        </div>

        {/* Calibration Workbench Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-lg border border-[var(--md-border)] bg-[var(--md-panel)]">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setWizardOpen((v) => !v)}
              aria-expanded={wizardOpen}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded border transition-colors ${
                wizardOpen
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300 hover:bg-blue-500/15'
              }`}
            >
              <Compass className="w-3.5 h-3.5" />
              {wizardOpen ? 'Close Calibration Wizard' : 'Guided Calibration Wizard'}
            </button>

            <div className="flex items-center gap-1.5">
              <Wrench className="w-3.5 h-3.5 text-slate-400" />
              <select
                aria-label="Apply Hardware Pedal Preset"
                defaultValue=""
                onChange={(e) => {
                  if (e.target.value) {
                    handleApplyHardwarePreset(e.target.value);
                    e.target.value = '';
                  }
                }}
                className="px-2.5 py-1.5 text-xs rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200"
              >
                <option value="" disabled>
                  Hardware Pedal Presets…
                </option>
                {HARDWARE_PEDAL_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={handleAutoSpaceZones}
              title="Evenly space Open, Semi-Open, Half-Open, and Closed CC thresholds from 0 to 127"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)] transition-colors"
            >
              <Sliders className="w-3.5 h-3.5 text-slate-500" />
              Auto-Space Levels
            </button>
          </div>

          <div className="flex items-center gap-3 text-xs">
            <span className="text-slate-500 dark:text-slate-400">
              Hi-Hat Pair:{' '}
              <strong className="font-mono text-slate-800 dark:text-slate-200">
                In {pedal.hhInput} + {pedal.hhInput + 1}
              </strong>
            </span>
            {onJumpToHiHatPair && (
              <button
                type="button"
                onClick={() => onJumpToHiHatPair(hhPairIndex)}
                className="inline-flex items-center gap-1 font-medium text-blue-600 dark:text-blue-400 hover:underline"
              >
                Edit Hi-Hat Pad
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Legacy 79-Byte Compatibility Notice */}
        {isLegacyPedal && (
          <div className="px-4 py-2.5 rounded-lg border border-amber-500/35 bg-amber-500/10 text-xs text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>
                <strong>Legacy 79-Byte Pedal Format Active (5-Zone):</strong>{' '}
                Compatible with pre-2017 MegaDrum firmware and STM32F205TEST1. Semi-Open 2 and Half-Open 2 levels &amp; notes are omitted from SysEx 0x02 packets.
              </span>
            </div>
            <button
              type="button"
              onClick={() => onUpdatePedalFormatMode('modern_95b')}
              className="px-2.5 py-1 text-[11px] font-medium rounded border border-amber-600/40 bg-amber-500/15 hover:bg-amber-500/25 text-amber-900 dark:text-amber-100 whitespace-nowrap"
            >
              Switch to Modern 95B
            </button>
          </div>
        )}

        {/* Guided 3-Step Pedal Calibration Wizard */}
        {wizardOpen && (
          <section className="border border-blue-500/40 rounded-lg bg-[var(--md-panel)] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--md-border)] pb-3">
              <div>
                <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-white">
                  Guided 3-Step Hi-Hat Pedal Calibration
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Capture your pedal&apos;s raw open and closed ADC endpoints to auto-detect polarity and lock exact travel margins.
                  {!midiConnected && ' (Offline mode: move the test slider below before capturing each step.)'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setWizardOpenAdc(null);
                  setWizardClosedAdc(null);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-600 dark:text-slate-300 hover:bg-[var(--md-hover)]"
              >
                <RotateCcw className="w-3 h-3" />
                Reset Steps
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Step 1: Open */}
              <div className="p-3.5 rounded-md border border-[var(--md-border)] bg-[var(--md-inset)] space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900 dark:text-white">
                    1. Fully Open (Foot Off)
                  </span>
                  {wizardOpenAdc !== null && (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                  )}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  Lift your foot completely off the hi-hat pedal so the top cymbal rests at full open height, then capture.
                </p>
                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-xs font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    Open ADC:{' '}
                    <strong>{wizardOpenAdc !== null ? wizardOpenAdc : '—'}</strong>
                  </span>
                  <button
                    type="button"
                    disabled={wizardCapturing !== null}
                    onClick={() => void handleCaptureWizardStep('open')}
                    className="px-2.5 py-1.5 text-xs font-semibold rounded bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white transition-colors"
                  >
                    {wizardCapturing === 'open' ? 'Reading…' : 'Capture Open'}
                  </button>
                </div>
              </div>

              {/* Step 2: Closed */}
              <div className="p-3.5 rounded-md border border-[var(--md-border)] bg-[var(--md-inset)] space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900 dark:text-white">
                    2. Fully Closed (Pressed Down)
                  </span>
                  {wizardClosedAdc !== null && (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                  )}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  Press the hi-hat pedal down firmly with normal playing pressure and hold steady while capturing.
                </p>
                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-xs font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    Closed ADC:{' '}
                    <strong>{wizardClosedAdc !== null ? wizardClosedAdc : '—'}</strong>
                  </span>
                  <button
                    type="button"
                    disabled={wizardCapturing !== null}
                    onClick={() => void handleCaptureWizardStep('closed')}
                    className="px-2.5 py-1.5 text-xs font-semibold rounded bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white transition-colors"
                  >
                    {wizardCapturing === 'closed' ? 'Reading…' : 'Capture Closed'}
                  </button>
                </div>
              </div>

              {/* Step 3: Review & Apply */}
              <div className="p-3.5 rounded-md border border-[var(--md-border)] bg-[var(--md-inset)] space-y-2.5">
                <span className="block text-xs font-semibold text-slate-900 dark:text-white">
                  3. Computed Calibration
                </span>

                {!wizardPreview ? (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    Capture both Open and Closed positions to compute exact Low/High levels and polarity automatically.
                  </p>
                ) : wizardPreview.tooClose ? (
                  <p className="text-[11px] text-red-600 dark:text-red-400 leading-relaxed">
                    Open ({wizardOpenAdc}) and Closed ({wizardClosedAdc}) readings are too close (span {wizardPreview.rawSpan}). Verify pedal cable, Pedal Type, or Alt Input.
                  </p>
                ) : (
                  <div className="space-y-2 text-[11px]">
                    <div className="grid grid-cols-2 gap-1.5 font-mono tabular-nums text-slate-700 dark:text-slate-200">
                      <div>
                        Low: <strong>{wizardPreview.computedLow}</strong>
                      </div>
                      <div>
                        High: <strong>{wizardPreview.computedHigh}</strong>
                      </div>
                      <div>
                        Span: <strong>{wizardPreview.rawSpan}</strong>
                      </div>
                      <div>
                        Reverse:{' '}
                        <strong className={wizardPreview.reverseDetected ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}>
                          {wizardPreview.reverseDetected ? 'ON' : 'OFF'}
                        </strong>
                      </div>
                    </div>

                    <label className="flex items-center justify-between gap-2 text-slate-600 dark:text-slate-300">
                      <span>Endpoint Margin</span>
                      <select
                        value={wizardMarginPct}
                        onChange={(e) => setWizardMarginPct(Number(e.target.value))}
                        className="px-1.5 py-0.5 text-[11px] font-mono rounded border border-[var(--md-border-strong)] bg-[var(--md-control)]"
                      >
                        <option value={0}>0% (Exact)</option>
                        <option value={3}>3% (Recommended)</option>
                        <option value={5}>5% (Soft)</option>
                        <option value={8}>8% (Wide Deadzone)</option>
                      </select>
                    </label>

                    <label className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={wizardDisableAuto}
                        onChange={(e) => setWizardDisableAuto(e.target.checked)}
                        className="rounded border-slate-300 dark:border-slate-600 text-blue-600"
                      />
                      <span>Turn off Auto Levels (lock range)</span>
                    </label>

                    <label className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={wizardSpaceZones}
                        onChange={(e) => setWizardSpaceZones(e.target.checked)}
                        className="rounded border-slate-300 dark:border-slate-600 text-blue-600"
                      />
                      <span>Auto-space Open → Closed levels</span>
                    </label>

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handleApplyWizard(false)}
                        className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded bg-emerald-600 hover:bg-emerald-700 text-white"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Apply
                      </button>
                      {midiConnected && (
                        <button
                          type="button"
                          onClick={() => handleApplyWizard(true)}
                          className="flex-1 px-2.5 py-1.5 text-xs font-semibold rounded bg-blue-600 hover:bg-blue-700 text-white"
                        >
                          Apply &amp; Send
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        {/* Live Pedal Travel, Raw ADC Gauge & Zone Visualizer */}
        <section className="border border-[var(--md-border)] rounded-lg bg-[var(--md-panel)] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-white">
                Live Pedal Travel &amp; Raw ADC Monitor
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Inspect hardware ADC (0–1023), poll live raw levels, or scrub CC #{pedal.cc} (0 = Open → 127 = Closed)
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums">
              <span className="text-slate-500 dark:text-slate-400">
                Raw ADC: <strong className="text-slate-900 dark:text-white">{rawAdcDisplay}</strong>
              </span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                |
              </span>
              <span className="text-slate-500 dark:text-slate-400">
                CC #{pedal.cc}: <strong className="text-slate-900 dark:text-white">{livePedalPosition}</strong>
              </span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                |
              </span>
              <span className="font-sans font-semibold text-blue-600 dark:text-blue-400">
                {activeZoneLabel}
              </span>
            </div>
          </div>

          {/* Raw ADC Hardware Scale (0..1023) */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex items-center gap-3 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                <span>
                  ADC Window:{' '}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {pedal.lowLevel} – {pedal.highLevel}
                  </strong>{' '}
                  (span {Math.max(0, adcSpan)})
                </span>
                {observedMinAdc !== null && observedMaxAdc !== null && (
                  <span>
                    Observed:{' '}
                    <strong className="text-blue-600 dark:text-blue-400">
                      {observedMinAdc} – {observedMaxAdc}
                    </strong>
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                {observedMinAdc !== null && (
                  <button
                    type="button"
                    onClick={() => {
                      setObservedMinAdc(null);
                      setObservedMaxAdc(null);
                    }}
                    className="text-[11px] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 underline"
                  >
                    Reset Min/Max
                  </button>
                )}
                <button
                  type="button"
                  disabled={!midiConnected}
                  onClick={() => setLivePolling((v) => !v)}
                  title={
                    midiConnected
                      ? 'Continuously poll MegaDrum Raw ADC (SysEx 0x12) while calibrating'
                      : 'Connect MegaDrum via WebMIDI to poll live Raw ADC'
                  }
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold rounded border transition-colors disabled:opacity-45 ${
                    livePolling
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)]'
                  }`}
                >
                  {livePolling ? (
                    <>
                      <Square className="w-3 h-3 fill-current" />
                      Stop ADC Poll
                    </>
                  ) : (
                    <>
                      <Activity className="w-3 h-3 text-blue-600 dark:text-blue-400" />
                      Live Poll ADC
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="relative h-5 rounded border border-[var(--md-border)] bg-[var(--md-inset)] overflow-hidden">
              {/* Calibrated active window */}
              {pedal.highLevel > pedal.lowLevel && (
                <div
                  style={{
                    left: `${(pedal.lowLevel / 1023) * 100}%`,
                    width: `${((pedal.highLevel - pedal.lowLevel) / 1023) * 100}%`,
                  }}
                  className="absolute top-0 bottom-0 bg-blue-500/20 border-x border-blue-500/60"
                />
              )}
              {/* Observed session min/max markers */}
              {observedMinAdc !== null && observedMaxAdc !== null && (
                <div
                  style={{
                    left: `${(observedMinAdc / 1023) * 100}%`,
                    width: `${Math.max(0.4, ((observedMaxAdc - observedMinAdc) / 1023) * 100)}%`,
                  }}
                  className="absolute bottom-0 h-1 bg-emerald-500/80"
                />
              )}
              {/* Live raw ADC needle */}
              <div
                style={{ left: `${(Math.max(0, Math.min(1023, rawAdcDisplay)) / 1023) * 100}%` }}
                className="absolute top-0 bottom-0 w-0.5 bg-slate-900 dark:bg-white transition-[left] duration-75"
              />
              <div className="absolute inset-0 px-2 flex items-center justify-between text-[10px] font-mono tabular-nums text-slate-400 pointer-events-none">
                <span>0</span>
                <span>{pedal.reverseLevels ? 'Reverse: High=Open · Low=Closed' : 'Direct: Low=Open · High=Closed'}</span>
                <span>1023</span>
              </div>
            </div>
          </div>

          {/* CC Zone Bar (0 = Open -> 127 = Closed) */}
          <div className="space-y-2">
            <div className="relative h-8 rounded-md overflow-hidden border border-[var(--md-border)] bg-[var(--md-inset)] flex text-[11px] font-medium">
              {zoneSegments.map((seg) => {
                const widthPct = ((seg.end - seg.start) / 127) * 100;
                if (widthPct <= 0) return null;
                const isActive = seg.key === activeZoneKey;
                return (
                  <div
                    key={seg.key}
                    style={{ width: `${widthPct}%` }}
                    className={`h-full border-r last:border-r-0 border-slate-300/60 dark:border-slate-700/70 flex items-center justify-center truncate px-1 transition-opacity ${
                      seg.cls
                    } ${isActive ? 'ring-1 ring-inset ring-blue-500 font-semibold' : ''}`}
                    title={`${seg.label}: CC ${seg.start}–${seg.end}`}
                  >
                    {widthPct >= 7 ? seg.label : ''}
                  </div>
                );
              })}

              <div
                style={{ left: `${(livePedalPosition / 127) * 100}%` }}
                className="absolute top-0 bottom-0 w-0.5 bg-slate-900 dark:bg-white shadow-sm transition-[left] duration-75"
              />
            </div>

            {hasLevelOrderIssue && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded border border-amber-500/40 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-200">
                <span>
                  Zone thresholds are out of ascending order (Open should be lowest CC, Closed highest CC).
                </span>
                <button
                  type="button"
                  onClick={handleAutoSpaceZones}
                  className="px-2 py-0.5 text-[11px] font-semibold rounded bg-amber-600 hover:bg-amber-700 text-white"
                >
                  Fix Zone Order
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">Open (0)</span>
              <input
                type="range"
                aria-label="Test Pedal Position"
                min={0}
                max={127}
                value={livePedalPosition}
                onChange={(e) => onSimulatePedalMove(Number(e.target.value))}
                className="flex-1 min-w-[180px] h-1.5 bg-slate-200 dark:bg-slate-800 rounded-lg cursor-pointer"
              />
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">Closed (127)</span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void onRequestPedalRawLevel('low')}
                  title="Request current pedal raw ADC from MegaDrum and assign to Low Level"
                  className="px-2.5 py-1 text-xs font-medium rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)] whitespace-nowrap"
                >
                  Set Low from Pedal
                </button>
                <button
                  type="button"
                  onClick={() => void onRequestPedalRawLevel('high')}
                  title="Request current pedal raw ADC from MegaDrum and assign to High Level"
                  className="px-2.5 py-1 text-xs font-medium rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)] whitespace-nowrap"
                >
                  Set High from Pedal
                </button>
              </div>
            </div>

            {calibrationWarnings.length > 0 && (
              <div className="space-y-1 pt-1">
                {calibrationWarnings.map((w, i) => (
                  <div
                    key={i}
                    className="flex items-start gap-1.5 text-[11px] text-amber-700 dark:text-amber-300"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Parameters Split */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Hardware & Chick Calibration */}
          <section className="border border-[var(--md-border)] rounded-lg bg-[var(--md-panel)] p-5 space-y-4">
            <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-white border-b border-[var(--md-border)] pb-3">
              Hardware &amp; Chick Calibration
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <ParamLabelRow
                  label="Pedal Type"
                  sync={fType}
                  formatModuleValue={(v) => (v === 'foot_controller' ? 'FootContr' : 'Pot')}
                  onRevert={snapPedal ? () => onUpdatePedal({ type: snapPedal.type }) : undefined}
                />
                <select
                  value={pedal.type}
                  onChange={(e) => onUpdatePedal({ type: e.target.value as PedalType })}
                  className={`w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0E121A] border rounded ${syncInputClass(
                    fType.state
                  )}`}
                >
                  <option value="potentiometer">Pot (Variable)</option>
                  <option value="foot_controller">FootContr (VH-11)</option>
                </select>
              </div>

              <div className="space-y-1">
                <ParamLabelRow
                  label="Hi-Hat Input"
                  sync={fHhInput}
                  onRevert={
                    snapPedal ? () => onUpdatePedal({ hhInput: snapPedal.hhInput }) : undefined
                  }
                />
                <select
                  value={pedal.hhInput}
                  onChange={(e) => onUpdatePedal({ hhInput: Number(e.target.value) })}
                  className={`w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-[#0E121A] border rounded ${syncInputClass(
                    fHhInput.state
                  )}`}
                >
                  {HH_INPUT_OPTIONS.map((inNum) => (
                    <option key={inNum} value={inNum}>
                      Input {inNum}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <ParamLabelRow
                  label="CC Curve"
                  sync={fCurve}
                  formatModuleValue={(v) => curves[Number(v)]?.name || `#${Number(v) + 1}`}
                  onRevert={
                    snapPedal ? () => onUpdatePedal({ curve: snapPedal.curve }) : undefined
                  }
                />
                <select
                  value={pedal.curve}
                  onChange={(e) => onUpdatePedal({ curve: Number(e.target.value) })}
                  className={`w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0E121A] border rounded ${syncInputClass(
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
            </div>

            <div className="flex flex-wrap gap-x-5 gap-y-2 py-1">
              {[
                { key: 'newAlgorithm', label: 'New Algorithm' },
                { key: 'autoLevels', label: 'Auto Levels' },
                { key: 'reverseLevels', label: 'Reverse Levels' },
                { key: 'softChicks', label: 'Soft Chicks' },
                { key: 'altIn', label: 'Alt Input' },
              ].map((item) => {
                const fSync = getFieldSync(pedal, snapPedal, item.key as keyof PedalConfig);
                return (
                  <label
                    key={item.key}
                    className="inline-flex items-center gap-1.5 text-xs cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(pedal[item.key as keyof PedalConfig])}
                      onChange={(e) =>
                        onUpdatePedal({ [item.key]: e.target.checked } as Partial<PedalConfig>)
                      }
                      className="rounded border-slate-300 dark:border-slate-600 text-blue-600"
                    />
                    <span className={syncLabelClass(fSync.state)}>{item.label}</span>
                    {fSync.state === 'modified' && (
                      <span className="text-[10px] font-mono text-amber-700 dark:text-amber-400">
                        ({fSync.moduleValue ? 'On' : 'Off'})
                      </span>
                    )}
                  </label>
                );
              })}
            </div>

            {/* ADC Bounds & CC */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-3">
              <SliderParam
                label="Low Level (ADC Min)"
                value={pedal.lowLevel}
                min={0}
                max={1023}
                sync={getFieldSync(pedal, snapPedal, 'lowLevel')}
                onRevert={
                  snapPedal ? () => onUpdatePedal({ lowLevel: snapPedal.lowLevel }) : undefined
                }
                onChange={(v) => onUpdatePedal({ lowLevel: v })}
              />
              <SliderParam
                label="High Level (ADC Max)"
                value={pedal.highLevel}
                min={0}
                max={1023}
                sync={getFieldSync(pedal, snapPedal, 'highLevel')}
                onRevert={
                  snapPedal ? () => onUpdatePedal({ highLevel: snapPedal.highLevel }) : undefined
                }
                onChange={(v) => onUpdatePedal({ highLevel: v })}
              />
              <SliderParam
                label="MIDI CC Number"
                value={pedal.cc}
                min={0}
                max={127}
                sync={getFieldSync(pedal, snapPedal, 'cc')}
                onRevert={snapPedal ? () => onUpdatePedal({ cc: snapPedal.cc }) : undefined}
                onChange={(v) => onUpdatePedal({ cc: v })}
              />
              <SliderParam
                label="CC Reduction Level"
                value={pedal.ccRdcLvl}
                min={0}
                max={3}
                sync={getFieldSync(pedal, snapPedal, 'ccRdcLvl')}
                onRevert={
                  snapPedal ? () => onUpdatePedal({ ccRdcLvl: snapPedal.ccRdcLvl }) : undefined
                }
                onChange={(v) => onUpdatePedal({ ccRdcLvl: v })}
              />
            </div>

            {/* Algorithm-Aware Chick & Splash Parameters */}
            <div className="space-y-3 pt-2 border-t border-[var(--md-border)]">
              {/* New Chick Algorithm block */}
              <div
                className={`p-3 rounded-md border transition-opacity ${
                  pedal.newAlgorithm
                    ? 'border-blue-500/35 bg-blue-500/5'
                    : 'border-[var(--md-border)] bg-[var(--md-inset)] opacity-65'
                }`}
              >
                <div className="flex items-center justify-between mb-2.5">
                  <span className="text-xs font-semibold text-slate-900 dark:text-white">
                    New Chick Algorithm Parameters
                  </span>
                  <span
                    className={`text-[11px] font-medium ${
                      pedal.newAlgorithm
                        ? 'text-blue-600 dark:text-blue-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {pedal.newAlgorithm ? 'Active' : 'Inactive (New Algorithm OFF)'}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-3">
                  <SliderParam
                    label="Chick Min Velocity (Param 1)"
                    value={pedal.chickParam1}
                    min={0}
                    max={1023}
                    sync={getFieldSync(pedal, snapPedal, 'chickParam1')}
                    onRevert={
                      snapPedal
                        ? () => onUpdatePedal({ chickParam1: snapPedal.chickParam1 })
                        : undefined
                    }
                    onChange={(v) => onUpdatePedal({ chickParam1: v })}
                  />
                  <SliderParam
                    label="Chick Max Velocity (Param 2)"
                    value={pedal.chickParam2}
                    min={0}
                    max={1023}
                    sync={getFieldSync(pedal, snapPedal, 'chickParam2')}
                    onRevert={
                      snapPedal
                        ? () => onUpdatePedal({ chickParam2: snapPedal.chickParam2 })
                        : undefined
                    }
                    onChange={(v) => onUpdatePedal({ chickParam2: v })}
                  />
                  <SliderParam
                    label="Chick Dead Time (Param 3)"
                    value={pedal.chickParam3}
                    min={0}
                    max={1023}
                    sync={getFieldSync(pedal, snapPedal, 'chickParam3')}
                    onRevert={
                      snapPedal
                        ? () => onUpdatePedal({ chickParam3: snapPedal.chickParam3 })
                        : undefined
                    }
                    onChange={(v) => onUpdatePedal({ chickParam3: v })}
                  />
                  <div className="space-y-1">
                    <ParamLabelRow
                      label="Chick Curve"
                      sync={fChickCurve}
                      formatModuleValue={(v) => curves[Number(v)]?.name || `#${Number(v) + 1}`}
                      onRevert={
                        snapPedal
                          ? () => onUpdatePedal({ chickCurve: snapPedal.chickCurve })
                          : undefined
                      }
                    />
                    <select
                      value={pedal.chickCurve}
                      onChange={(e) => onUpdatePedal({ chickCurve: Number(e.target.value) })}
                      className={`w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0E121A] border rounded ${syncInputClass(
                        fChickCurve.state
                      )}`}
                    >
                      {curves.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Legacy Chick Algorithm block */}
              <div
                className={`p-3 rounded-md border transition-opacity ${
                  !pedal.newAlgorithm
                    ? 'border-blue-500/35 bg-blue-500/5'
                    : 'border-[var(--md-border)] bg-[var(--md-inset)] opacity-65'
                }`}
              >
                <div className="flex items-center justify-between mb-2.5">
                  <span className="text-xs font-semibold text-slate-900 dark:text-white">
                    Legacy Chick &amp; Splash Timing
                  </span>
                  <span
                    className={`text-[11px] font-medium ${
                      !pedal.newAlgorithm
                        ? 'text-blue-600 dark:text-blue-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {!pedal.newAlgorithm ? 'Active' : 'Legacy mode (New Algorithm ON)'}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-3">
                  <SliderParam
                    label="Chick Threshold"
                    value={pedal.chickThres}
                    min={0}
                    max={127}
                    sync={getFieldSync(pedal, snapPedal, 'chickThres')}
                    onRevert={
                      snapPedal
                        ? () => onUpdatePedal({ chickThres: snapPedal.chickThres })
                        : undefined
                    }
                    onChange={(v) => onUpdatePedal({ chickThres: v })}
                  />
                  <SliderParam
                    label="Chick Delay"
                    value={pedal.chickDelay}
                    min={0}
                    max={127}
                    unit="ms"
                    sync={getFieldSync(pedal, snapPedal, 'chickDelay')}
                    onRevert={
                      snapPedal
                        ? () => onUpdatePedal({ chickDelay: snapPedal.chickDelay })
                        : undefined
                    }
                    onChange={(v) => onUpdatePedal({ chickDelay: v })}
                  />
                  <SliderParam
                    label="Short Chick Threshold"
                    value={pedal.shortThres}
                    min={0}
                    max={127}
                    sync={getFieldSync(pedal, snapPedal, 'shortThres')}
                    onRevert={
                      snapPedal
                        ? () => onUpdatePedal({ shortThres: snapPedal.shortThres })
                        : undefined
                    }
                    onChange={(v) => onUpdatePedal({ shortThres: v })}
                  />
                  <SliderParam
                    label="Long Chick Threshold"
                    value={pedal.longThres}
                    min={0}
                    max={127}
                    sync={getFieldSync(pedal, snapPedal, 'longThres')}
                    onRevert={
                      snapPedal
                        ? () => onUpdatePedal({ longThres: snapPedal.longThres })
                        : undefined
                    }
                    onChange={(v) => onUpdatePedal({ longThres: v })}
                  />
                </div>
              </div>
            </div>
          </section>

          {/* Zone Thresholds & Foot Notes */}
          <section className="border border-[var(--md-border)] rounded-lg bg-[var(--md-panel)] p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--md-border)] pb-3">
              <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-white">
                Zone Boundaries &amp; Foot Articulations
              </h2>
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                0 (Open) → 127 (Closed)
              </span>
            </div>

            <div className="space-y-3">
              <div className="pl-2.5 border-l-2 border-slate-400/70">
                <SliderParam
                  label="1. Open Level"
                  value={pedal.openLevel}
                  min={0}
                  max={127}
                  sync={getFieldSync(pedal, snapPedal, 'openLevel')}
                  onRevert={
                    snapPedal ? () => onUpdatePedal({ openLevel: snapPedal.openLevel }) : undefined
                  }
                  onChange={(v) => onUpdatePedal({ openLevel: v })}
                />
              </div>
              <div className="pl-2.5 border-l-2 border-sky-500/70">
                <SliderParam
                  label={isLegacyPedal ? '2. Semi-Open Level' : '2. Semi-Open 1 Level'}
                  value={pedal.semiOpenLevel}
                  min={0}
                  max={127}
                  sync={getFieldSync(pedal, snapPedal, 'semiOpenLevel')}
                  onRevert={
                    snapPedal
                      ? () => onUpdatePedal({ semiOpenLevel: snapPedal.semiOpenLevel })
                      : undefined
                  }
                  onChange={(v) => onUpdatePedal({ semiOpenLevel: v })}
                />
              </div>
              {!isLegacyPedal && (
                <div className="pl-2.5 border-l-2 border-cyan-500/70">
                  <SliderParam
                    label="3. Semi-Open 2 Level"
                    value={pedal.semiOpenLevel2}
                    min={0}
                    max={127}
                    sync={getFieldSync(pedal, snapPedal, 'semiOpenLevel2')}
                    onRevert={
                      snapPedal
                        ? () => onUpdatePedal({ semiOpenLevel2: snapPedal.semiOpenLevel2 })
                        : undefined
                    }
                    onChange={(v) => onUpdatePedal({ semiOpenLevel2: v })}
                  />
                </div>
              )}
              <div className="pl-2.5 border-l-2 border-blue-500/70">
                <SliderParam
                  label={isLegacyPedal ? '3. Half-Open Level' : '4. Half-Open 1 Level'}
                  value={pedal.halfOpenLevel}
                  min={0}
                  max={127}
                  sync={getFieldSync(pedal, snapPedal, 'halfOpenLevel')}
                  onRevert={
                    snapPedal
                      ? () => onUpdatePedal({ halfOpenLevel: snapPedal.halfOpenLevel })
                      : undefined
                  }
                  onChange={(v) => onUpdatePedal({ halfOpenLevel: v })}
                />
              </div>
              {!isLegacyPedal && (
                <div className="pl-2.5 border-l-2 border-indigo-500/70">
                  <SliderParam
                    label="5. Half-Open 2 Level"
                    value={pedal.halfOpenLevel2}
                    min={0}
                    max={127}
                    sync={getFieldSync(pedal, snapPedal, 'halfOpenLevel2')}
                    onRevert={
                      snapPedal
                        ? () => onUpdatePedal({ halfOpenLevel2: snapPedal.halfOpenLevel2 })
                        : undefined
                    }
                    onChange={(v) => onUpdatePedal({ halfOpenLevel2: v })}
                  />
                </div>
              )}
              <div className="pl-2.5 border-l-2 border-emerald-500/80">
                <SliderParam
                  label={isLegacyPedal ? '4. Closed Level' : '6. Closed Level'}
                  value={pedal.closedLevel}
                  min={0}
                  max={127}
                  sync={getFieldSync(pedal, snapPedal, 'closedLevel')}
                  onRevert={
                    snapPedal
                      ? () => onUpdatePedal({ closedLevel: snapPedal.closedLevel })
                      : undefined
                  }
                  onChange={(v) => onUpdatePedal({ closedLevel: v })}
                />
              </div>
            </div>

            <div className="pt-2 border-t border-[var(--md-border)] grid grid-cols-1 sm:grid-cols-2 gap-4">
              <MidiNoteSelect
                label="Pedal Chick Note"
                value={pedal.chickNote}
                sync={getFieldSync(pedal, snapPedal, 'chickNote')}
                onRevert={
                  snapPedal ? () => onUpdatePedal({ chickNote: snapPedal.chickNote }) : undefined
                }
                onChange={(chickNote) => onUpdatePedal({ chickNote })}
                audioEnabled={audioEnabled}
              />
              <MidiNoteSelect
                label="Pedal Splash Note"
                value={pedal.splashNote}
                sync={getFieldSync(pedal, snapPedal, 'splashNote')}
                onRevert={
                  snapPedal
                    ? () => onUpdatePedal({ splashNote: snapPedal.splashNote })
                    : undefined
                }
                onChange={(splashNote) => onUpdatePedal({ splashNote })}
                audioEnabled={audioEnabled}
              />
            </div>

            <div className="pt-1 flex flex-wrap gap-2">
              {[
                { label: 'Audition Open', note: openBowNote },
                { label: 'Audition Semi-Open', note: pedal.bowSemiOpenNote },
                { label: 'Audition Half', note: pedal.bowHalfOpenNote },
                { label: 'Audition Semi-Closed', note: pedal.bowSemiClosedNote },
                { label: 'Audition Closed', note: pedal.bowClosedNote },
                { label: 'Audition Chick', note: pedal.chickNote },
                { label: 'Audition Splash', note: pedal.splashNote },
              ].map((btn) => (
                <button
                  key={btn.label}
                  type="button"
                  onClick={() => handleAuditionState(btn.note)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-700 dark:text-slate-200 hover:bg-[var(--md-hover)] transition-colors whitespace-nowrap"
                >
                  <Play className="w-3 h-3 text-blue-500 fill-current" />
                  {btn.label}
                </button>
              ))}
            </div>
          </section>
        </div>

        {/* Hi-Hat Note Matrix Table (Open synced with HH Input + Pedal Zones) */}
        <section className="border border-[var(--md-border)] rounded-lg bg-[var(--md-panel)] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[var(--md-border)] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-white">
                Hi-Hat Articulation Note Matrix
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Open column edits Hi-Hat Input {pedal.hhInput} (Bow), Input {pedal.hhInput + 1} (Edge), and Pair {hhPairIndex} 3rd Zone (Bell) directly. Active pedal zone is highlighted.
              </p>
            </div>
            <span className="text-xs font-medium text-blue-600 dark:text-blue-400">
              Active Zone: {activeZoneLabel}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--md-control-alt)] text-slate-500 dark:text-slate-400 border-b border-[var(--md-border)]">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Zone</th>
                  {matrixColumns.map((col) => {
                    const isActive = col.id === activeZoneKey;
                    return (
                      <th
                        key={col.id}
                        className={`px-3 py-2.5 font-medium whitespace-nowrap ${
                          isActive
                            ? 'bg-blue-500/12 text-blue-700 dark:text-blue-300 font-semibold'
                            : ''
                        }`}
                      >
                        <div>{col.label}</div>
                        {col.subLabel && (
                          <div className="text-[10px] font-mono font-normal opacity-75">
                            {col.subLabel}
                          </div>
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--md-border)]">
                {(['Bow', 'Edge', 'Bell'] as const).map((zone) => (
                  <tr key={zone} className="hover:bg-[var(--md-hover)]/40">
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {zone}
                    </td>
                    {matrixColumns.map((col) => {
                      const isActive = col.id === activeZoneKey;
                      const noteKey =
                        zone === 'Bow'
                          ? col.bowKey
                          : zone === 'Edge'
                          ? col.edgeKey
                          : col.bellKey;

                      const noteValue = col.isOpenInput
                        ? zone === 'Bow'
                          ? openBowNote
                          : zone === 'Edge'
                          ? openEdgeNote
                          : openBellNote
                        : noteKey
                        ? Number(pedal[noteKey])
                        : 0;

                      const fSync =
                        !col.isOpenInput && noteKey
                          ? getFieldSync(pedal, snapPedal, noteKey)
                          : null;
                      const mapped = formatNote(noteValue);

                      return (
                        <td
                          key={col.id}
                          className={`px-3 py-2.5 align-top ${
                            isActive ? 'bg-blue-500/8' : ''
                          }`}
                        >
                          <div className="space-y-1">
                            <div className="flex items-center gap-1">
                              <input
                                type="number"
                                min={0}
                                max={127}
                                title={
                                  col.isOpenInput
                                    ? `Synced directly with Hi-Hat ${zone} input note (${mapped.pitch} · ${mapped.label})`
                                    : fSync?.state === 'modified'
                                    ? `Modified — MegaDrum note #${fSync.moduleValue}`
                                    : `${mapped.pitch} · ${mapped.label}`
                                }
                                value={noteValue}
                                onChange={(e) => {
                                  const nextVal = Math.max(
                                    0,
                                    Math.min(127, Number(e.target.value) || 0)
                                  );
                                  if (col.isOpenInput) {
                                    handleUpdateOpenMatrixNote(zone, nextVal);
                                  } else if (noteKey) {
                                    onUpdatePedal({ [noteKey]: nextVal } as Partial<PedalConfig>);
                                  }
                                }}
                                className={`w-14 px-1.5 py-1 text-xs font-mono tabular-nums bg-white dark:bg-[#0B0E14] border rounded ${
                                  fSync ? syncInputClass(fSync.state) : 'border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100'
                                }`}
                              />
                              <button
                                type="button"
                                onClick={() => handleAuditionState(noteValue)}
                                title={`Play ${mapped.pitch} (${mapped.label})`}
                                className="p-1 text-slate-400 hover:text-blue-500 transition-colors"
                              >
                                <Volume2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <div
                              className="text-[10px] text-slate-500 dark:text-slate-400 truncate max-w-[96px]"
                              title={`${mapped.pitch} · ${mapped.label}`}
                            >
                              <span className="font-mono">{mapped.pitch}</span>{' '}
                              <span>{noteValue === 0 ? 'Off' : mapped.label}</span>
                            </div>
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </main>
  );
};
