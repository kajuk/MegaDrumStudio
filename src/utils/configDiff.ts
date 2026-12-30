import {
  CurveConfig,
  getMaxCustomPadNames,
  getMiscFlagBit0Info,
  getPadDisplayName,
  GlobalConfig,
  isLegacyPedalFormat,
  isStm32F1xxMcu,
  MD_CURVES_LIST,
  MegaDrumConfig,
  MiscConfig,
  ModuleSyncSnapshot,
  PadConfig,
  PedalConfig,
  PositionalConfig,
  ThirdZoneConfig,
} from '../types/megadrum';
import {
  GLOBAL_WIRE_KEYS,
  MISC_WIRE_KEYS,
  PAD_WIRE_KEYS,
  PEDAL_LEGACY_EXCLUDED_KEYS,
  PEDAL_WIRE_KEYS,
  POSITIONAL_WIRE_KEYS,
  THIRD_ZONE_WIRE_KEYS,
} from './syncStatus';

export type DiffSectionKind =
  | 'global'
  | 'misc'
  | 'pedal'
  | 'pair'
  | 'curve'
  | 'customNames';

export interface DiffFieldItem {
  id: string;
  sectionId: string;
  sectionTitle: string;
  sectionKind: DiffSectionKind;
  pairIndex?: number;
  padId?: number;
  curveIndex?: number;
  customNameIndex?: number;
  fieldLabel: string;
  fieldKey: string;
  targetKind: 'global' | 'misc' | 'pedal' | 'pad' | 'third' | 'pos' | 'curve' | 'customName';
  baselineValue: number | boolean | string;
  currentValue: number | boolean | string;
  baselineDisplay: string;
  currentDisplay: string;
  liveBlock: string;
}

export interface DiffSectionGroup {
  sectionId: string;
  sectionTitle: string;
  sectionKind: DiffSectionKind;
  pairIndex?: number;
  curveIndex?: number;
  liveBlocks: string[];
  items: DiffFieldItem[];
}

const HUMAN_LABELS: Record<string, string> = {
  // Global
  maxInputs: 'Active Inputs Count',
  lcdContrast: 'LCD Contrast',
  customPadNames: 'Custom Pad Names Enabled',
  customConfigNames: 'Custom Config Names Enabled',
  midi2ForSysex: 'MIDI2 for SysEx',
  // Misc
  noteOff: 'Note Off Delay',
  latency: 'Scan Latency',
  pressroll: 'Pressroll Timeout',
  octaveShift: 'Octave Shift',
  noiseFilter: 'Noise Filter',
  allGainsLow: 'All Gains Low',
  bigVuMeter: 'Big VU Meter',
  bigVuSplit: 'Split Big VU Meter',
  quickAccess: 'Quick Access',
  altFalseTrSupp: 'Alt False Trigger Supp',
  inputsPriority: 'Inputs Priority',
  midiThru: 'MIDI Thru',
  sendTriggeredIn: 'Send Triggered Input',
  altNoteChoking: 'Alt Note Choking',
  // Pad
  note: 'Main Note',
  altNote: 'Alt Note',
  pressrollNote: 'Pressroll Note',
  dampenedNote: 'Dampened Note',
  disabled: 'Disabled',
  midiChannel: 'MIDI Channel',
  curve: 'Velocity Curve',
  threshold: 'Threshold',
  retrigger: 'Retrigger',
  levelMax: 'High Level',
  minScan: 'MinScan',
  type: 'Type',
  autoLevel: 'HighLevel Auto',
  dual: 'Dual Zone',
  threeWay: '3-Way Roland',
  gain: 'Gain',
  xtalkLevel: 'XTalk Level',
  xtalkGroup: 'XTalk Group',
  dynTime: 'Dyn Time',
  dynLevel: 'Dyn Level',
  compression: 'Compression',
  shift: 'Level Shift',
  rollSmoothLevel: 'Roll Smooth',
  extraFalseSupp: 'Extra False Supp',
  padFunction: 'Pad Function',
  customNameIndex: 'LCD Pad Name',
  // Positional
  level: 'Positional Level',
  low: 'Positional Low',
  high: 'Positional High',
  // Pedal
  newAlgorithm: 'New Chick Algorithm',
  autoLevels: 'Auto Levels',
  altIn: 'Alt Input',
  reverseLevels: 'Reverse Levels',
  softChicks: 'Soft Chicks',
  chickDelay: 'Chick Delay',
  cc: 'MIDI CC #',
  ccRdcLvl: 'CC Reduction Level',
  lowLevel: 'Low Level (ADC)',
  highLevel: 'High Level (ADC)',
  openLevel: 'Open Level',
  semiOpenLevel: 'Semi-Open 1 Level',
  semiOpenLevel2: 'Semi-Open 2 Level',
  halfOpenLevel: 'Half-Open 1 Level',
  halfOpenLevel2: 'Half-Open 2 Level',
  closedLevel: 'Closed Level',
  shortThres: 'Short Chick Threshold',
  longThres: 'Long Chick Threshold',
  chickThres: 'Chick Threshold',
  hhInput: 'Hi-Hat Input',
  chickParam1: 'Chick Min Vel (Param 1)',
  chickParam2: 'Chick Max Vel (Param 2)',
  chickParam3: 'Chick Dead Time (Param 3)',
  chickCurve: 'Chick Curve',
};

function formatFieldLabel(key: string): string {
  if (HUMAN_LABELS[key]) return HUMAN_LABELS[key];
  return key
    .replace(/([A-Z])/g, ' $1')
    .replace(/^./, (s) => s.toUpperCase())
    .trim();
}

function formatDiffValue(
  key: string,
  val: number | boolean | string,
  targetKind: DiffFieldItem['targetKind']
): string {
  if (typeof val === 'boolean') return val ? 'On' : 'Off';
  if (typeof val === 'string') return val || '(empty)';
  if (key === 'curve' || key === 'chickCurve') {
    return MD_CURVES_LIST[val]?.name || `Curve ${val + 1}`;
  }
  if (key === 'latency' && targetKind === 'misc') {
    return `${(val / 10).toFixed(1)} ms`;
  }
  if (key === 'type' && targetKind === 'pad') {
    return val ? 'Switch' : 'Piezo';
  }
  if (key === 'type' && targetKind === 'pedal') {
    return String(val) === 'foot_controller' ? 'FootContr' : 'Pot';
  }
  return String(val);
}

function compareSectionObjects<T extends object>(
  current: T,
  baseline: T,
  keys: (keyof T)[],
  meta: {
    sectionId: string;
    sectionTitle: string;
    sectionKind: DiffSectionKind;
    targetKind: DiffFieldItem['targetKind'];
    liveBlock: string;
    labelPrefix?: string;
    labelOverrides?: Record<string, string>;
    pairIndex?: number;
    padId?: number;
  }
): DiffFieldItem[] {
  const items: DiffFieldItem[] = [];
  for (const key of keys) {
    const curVal = current[key] as unknown as number | boolean | string;
    const baseVal = baseline[key] as unknown as number | boolean | string;
    if (curVal !== baseVal) {
      const kStr = String(key);
      const baseLabel = meta.labelOverrides?.[kStr] ?? formatFieldLabel(kStr);
      const label = meta.labelPrefix
        ? `${meta.labelPrefix} · ${baseLabel}`
        : baseLabel;
      items.push({
        id: `${meta.sectionId}:${meta.targetKind}:${meta.padId ?? ''}:${kStr}`,
        sectionId: meta.sectionId,
        sectionTitle: meta.sectionTitle,
        sectionKind: meta.sectionKind,
        pairIndex: meta.pairIndex,
        padId: meta.padId,
        fieldLabel: label,
        fieldKey: kStr,
        targetKind: meta.targetKind,
        baselineValue: baseVal,
        currentValue: curVal,
        baselineDisplay: formatDiffValue(kStr, baseVal, meta.targetKind),
        currentDisplay: formatDiffValue(kStr, curVal, meta.targetKind),
        liveBlock: meta.liveBlock,
      });
    }
  }
  return items;
}

export function buildConfigDiffAgainstSnapshot(
  config: MegaDrumConfig,
  snapshot: ModuleSyncSnapshot,
  midiConnected = false,
  detectedMcuTypeId: number | null = null
): DiffSectionGroup[] {
  const groups: DiffSectionGroup[] = [];
  const legacyPedal = isLegacyPedalFormat(config);

  // 1. Global Misc
  if (snapshot.global) {
    const items = compareSectionObjects<GlobalConfig>(
      config.global,
      snapshot.global,
      GLOBAL_WIRE_KEYS,
      {
        sectionId: 'global',
        sectionTitle: 'Global Module Settings',
        sectionKind: 'global',
        targetKind: 'global',
        liveBlock: 'global',
      }
    );
    if (items.length > 0) {
      groups.push({
        sectionId: 'global',
        sectionTitle: 'Global Module Settings',
        sectionKind: 'global',
        liveBlocks: ['global'],
        items,
      });
    }
  }

  // 2. Misc
  if (snapshot.misc) {
    const miscBit0Info = getMiscFlagBit0Info(midiConnected, detectedMcuTypeId);
    const miscKeys =
      midiConnected && isStm32F1xxMcu(detectedMcuTypeId)
        ? MISC_WIRE_KEYS.filter((k) => k !== 'allGainsLow')
        : MISC_WIRE_KEYS;
    const items = compareSectionObjects<MiscConfig>(config.misc, snapshot.misc, miscKeys, {
      sectionId: 'misc',
      sectionTitle: 'Trigger Engine & Misc',
      sectionKind: 'misc',
      targetKind: 'misc',
      liveBlock: 'misc',
      labelOverrides: {
        allGainsLow: miscBit0Info.label,
      },
    });
    if (items.length > 0) {
      groups.push({
        sectionId: 'misc',
        sectionTitle: 'Trigger Engine & Misc',
        sectionKind: 'misc',
        liveBlocks: ['misc'],
        items,
      });
    }
  }

  // 3. Hi-Hat Pedal
  if (snapshot.pedal) {
    const pedalKeys = legacyPedal
      ? PEDAL_WIRE_KEYS.filter((k) => !PEDAL_LEGACY_EXCLUDED_KEYS.has(k))
      : PEDAL_WIRE_KEYS;
    const items = compareSectionObjects<PedalConfig>(config.pedal, snapshot.pedal, pedalKeys, {
      sectionId: 'pedal',
      sectionTitle: 'Hi-Hat Pedal',
      sectionKind: 'pedal',
      targetKind: 'pedal',
      liveBlock: 'pedal',
    });
    if (items.length > 0) {
      groups.push({
        sectionId: 'pedal',
        sectionTitle: 'Hi-Hat Pedal',
        sectionKind: 'pedal',
        liveBlocks: ['pedal'],
        items,
      });
    }
  }

  // 4. Kick & Stereo Pairs
  const pairCount = Math.floor(config.global.maxInputs / 2);
  for (let p = 0; p < pairCount; p++) {
    const isKick = p === 0;
    const leftIdx = isKick ? 0 : p * 2 - 1;
    const rightIdx = isKick ? null : p * 2;
    const thirdIdx = isKick ? null : p - 1;
    const leftPad = config.pads[leftIdx];
    if (!leftPad) continue;

    const cleanName = leftPad.name.replace(/\s+(Head|Bow)$/i, '');
    const sectionId = `pair:${p}`;
    const sectionTitle = isKick
      ? `Input 01 — ${cleanName}`
      : `Pair ${String(p).padStart(2, '0')} (In ${leftIdx + 1}+${(rightIdx ?? leftIdx) + 1}) — ${cleanName}`;

    const items: DiffFieldItem[] = [];
    const blockSet = new Set<string>();

    const snapLeft = snapshot.pads[leftIdx];
    if (snapLeft) {
      const leftDiffs = compareSectionObjects<PadConfig>(leftPad, snapLeft, PAD_WIRE_KEYS, {
        sectionId,
        sectionTitle,
        sectionKind: 'pair',
        targetKind: 'pad',
        liveBlock: `pad:${leftIdx}`,
        labelPrefix: isKick ? 'Kick' : 'Head/Bow',
        pairIndex: p,
        padId: leftPad.id,
      });
      if (leftDiffs.length > 0) {
        blockSet.add(`pad:${leftIdx}`);
        items.push(...leftDiffs);
      }
    }

    const snapLeftPos = snapshot.positionals[leftIdx];
    if (snapLeftPos && config.positionals[leftIdx]) {
      const posDiffs = compareSectionObjects<PositionalConfig>(
        config.positionals[leftIdx],
        snapLeftPos,
        POSITIONAL_WIRE_KEYS,
        {
          sectionId,
          sectionTitle,
          sectionKind: 'pair',
          targetKind: 'pos',
          liveBlock: `pos:${leftIdx}`,
          labelPrefix: isKick ? 'Positional' : 'Head/Bow Pos',
          pairIndex: p,
          padId: leftPad.id,
        }
      );
      if (posDiffs.length > 0) {
        blockSet.add(`pos:${leftIdx}`);
        items.push(...posDiffs);
      }
    }

    if (rightIdx !== null && config.pads[rightIdx]) {
      const rightPad = config.pads[rightIdx];
      const snapRight = snapshot.pads[rightIdx];
      if (snapRight) {
        const rightDiffs = compareSectionObjects<PadConfig>(rightPad, snapRight, PAD_WIRE_KEYS, {
          sectionId,
          sectionTitle,
          sectionKind: 'pair',
          targetKind: 'pad',
          liveBlock: `pad:${rightIdx}`,
          labelPrefix: 'Rim/Edge',
          pairIndex: p,
          padId: rightPad.id,
        });
        if (rightDiffs.length > 0) {
          blockSet.add(`pad:${rightIdx}`);
          items.push(...rightDiffs);
        }
      }

      const snapRightPos = snapshot.positionals[rightIdx];
      if (snapRightPos && config.positionals[rightIdx]) {
        const rPosDiffs = compareSectionObjects<PositionalConfig>(
          config.positionals[rightIdx],
          snapRightPos,
          POSITIONAL_WIRE_KEYS,
          {
            sectionId,
            sectionTitle,
            sectionKind: 'pair',
            targetKind: 'pos',
            liveBlock: `pos:${rightIdx}`,
            labelPrefix: 'Rim/Edge Pos',
            pairIndex: p,
            padId: rightPad.id,
          }
        );
        if (rPosDiffs.length > 0) {
          blockSet.add(`pos:${rightIdx}`);
          items.push(...rPosDiffs);
        }
      }
    }

    if (thirdIdx !== null && config.thirdZones[thirdIdx]) {
      const snapThird = snapshot.thirdZones[thirdIdx];
      if (snapThird) {
        const tDiffs = compareSectionObjects<ThirdZoneConfig>(
          config.thirdZones[thirdIdx],
          snapThird,
          THIRD_ZONE_WIRE_KEYS,
          {
            sectionId,
            sectionTitle,
            sectionKind: 'pair',
            targetKind: 'third',
            liveBlock: `third:${thirdIdx}`,
            labelPrefix: '3rd Zone',
            pairIndex: p,
          }
        );
        if (tDiffs.length > 0) {
          blockSet.add(`third:${thirdIdx}`);
          items.push(...tDiffs);
        }
      }
    }

    if (items.length > 0) {
      groups.push({
        sectionId,
        sectionTitle,
        sectionKind: 'pair',
        pairIndex: p,
        liveBlocks: Array.from(blockSet),
        items,
      });
    }
  }

  // 5. Velocity Curves
  for (let c = 0; c < config.curves.length; c++) {
    const snapCurve = snapshot.curves[c];
    if (!snapCurve) continue;
    const curCurve = config.curves[c];
    const items: DiffFieldItem[] = [];
    for (let pt = 0; pt < 9; pt++) {
      if (curCurve.points[pt] !== snapCurve.points[pt]) {
        items.push({
          id: `curve:${c}:P${pt + 1}`,
          sectionId: `curve:${c}`,
          sectionTitle: `Curve #${c + 1} (${curCurve.name})`,
          sectionKind: 'curve',
          curveIndex: c,
          fieldLabel: `Point P${pt + 1}`,
          fieldKey: `P${pt}`,
          targetKind: 'curve',
          baselineValue: snapCurve.points[pt],
          currentValue: curCurve.points[pt],
          baselineDisplay: String(snapCurve.points[pt]),
          currentDisplay: String(curCurve.points[pt]),
          liveBlock: `curve:${c}`,
        });
      }
    }
    if (items.length > 0) {
      groups.push({
        sectionId: `curve:${c}`,
        sectionTitle: `Curve #${c + 1} (${curCurve.name})`,
        sectionKind: 'curve',
        curveIndex: c,
        liveBlocks: [`curve:${c}`],
        items,
      });
    }
  }

  // 6. Custom Pad Names (only when enabled on MegaDrum)
  if (config.global.customPadNames && snapshot.customNames && config.customNames) {
    const items: DiffFieldItem[] = [];
    const maxCustom = Math.min(
      getMaxCustomPadNames(config.mcuTypeId),
      config.customNames.length,
      snapshot.customNames.length
    );
    for (let i = 0; i < maxCustom; i++) {
      const snapName = snapshot.customNames[i];
      if (snapName !== null && snapName !== undefined && snapName !== config.customNames[i]) {
        items.push({
          id: `customName:${i}`,
          sectionId: 'customNames',
          sectionTitle: 'Custom EEPROM Pad Names',
          sectionKind: 'customNames',
          customNameIndex: i,
          fieldLabel: `Custom Name #${i + 1}`,
          fieldKey: String(i),
          targetKind: 'customName',
          baselineValue: snapName,
          currentValue: config.customNames[i],
          baselineDisplay: snapName || '(empty)',
          currentDisplay: config.customNames[i] || '(empty)',
          liveBlock: `customName:${i}`,
        });
      }
    }
    if (items.length > 0) {
      groups.push({
        sectionId: 'customNames',
        sectionTitle: 'Custom EEPROM Pad Names',
        sectionKind: 'customNames',
        liveBlocks: items.map((item) => item.liveBlock),
        items,
      });
    }
  }

  return groups;
}

export function buildConfigDiffAgainstConfig(
  current: MegaDrumConfig,
  baseline: MegaDrumConfig,
  midiConnected = false,
  detectedMcuTypeId: number | null = null
): DiffSectionGroup[] {
  const syntheticSnapshot: ModuleSyncSnapshot = {
    global: baseline.global,
    misc: baseline.misc,
    pedal: baseline.pedal,
    pads: baseline.pads,
    thirdZones: baseline.thirdZones,
    positionals: baseline.positionals,
    curves: baseline.curves,
    customNames: baseline.customNames || [],
  };
  return buildConfigDiffAgainstSnapshot(
    current,
    syntheticSnapshot,
    midiConnected,
    detectedMcuTypeId
  );
}

export function applyRevertDiffItems(
  current: MegaDrumConfig,
  items: DiffFieldItem[]
): { nextConfig: MegaDrumConfig; liveBlocks: string[] } {
  const next: MegaDrumConfig = JSON.parse(JSON.stringify(current));
  const blocks = new Set<string>();

  for (const item of items) {
    if (item.targetKind === 'global') {
      (next.global as unknown as Record<string, unknown>)[item.fieldKey] = item.baselineValue;
      blocks.add('global');
    } else if (item.targetKind === 'misc') {
      (next.misc as unknown as Record<string, unknown>)[item.fieldKey] = item.baselineValue;
      blocks.add('misc');
    } else if (item.targetKind === 'pedal') {
      (next.pedal as unknown as Record<string, unknown>)[item.fieldKey] = item.baselineValue;
      blocks.add('pedal');
    } else if (item.targetKind === 'pad' && item.padId) {
      const pad = next.pads[item.padId - 1];
      if (pad) {
        (pad as unknown as Record<string, unknown>)[item.fieldKey] = item.baselineValue;
        blocks.add(`pad:${item.padId - 1}`);
      }
    } else if (item.targetKind === 'pos' && item.padId) {
      const pos = next.positionals[item.padId - 1];
      if (pos) {
        (pos as unknown as Record<string, unknown>)[item.fieldKey] = item.baselineValue;
        blocks.add(`pos:${item.padId - 1}`);
      }
    } else if (item.targetKind === 'third' && item.pairIndex && item.pairIndex >= 1) {
      const zIdx = item.pairIndex - 1;
      const z = next.thirdZones[zIdx];
      if (z) {
        (z as unknown as Record<string, unknown>)[item.fieldKey] = item.baselineValue;
        blocks.add(`third:${zIdx}`);
      }
    } else if (item.targetKind === 'curve' && item.curveIndex !== undefined) {
      const ptIdx = Number(item.fieldKey.slice(1));
      const curve: CurveConfig | undefined = next.curves[item.curveIndex];
      if (curve && Number.isInteger(ptIdx) && ptIdx >= 0 && ptIdx < 9) {
        curve.points[ptIdx] = Number(item.baselineValue);
        blocks.add(`curve:${item.curveIndex}`);
      }
    } else if (item.targetKind === 'customName' && item.customNameIndex !== undefined) {
      if (next.customNames) {
        next.customNames[item.customNameIndex] = String(item.baselineValue);
      }
    }
  }

  return { nextConfig: next, liveBlocks: Array.from(blocks) };
}

export interface DuplicateNoteGroup {
  key: string; // `${channel}:${note}`
  channel: number;
  note: number;
  padIds: number[];
  padNames: string[];
}

export function findDuplicateActiveNotes(
  pads: PadConfig[],
  maxInputs: number,
  customNames?: string[]
): Map<number, DuplicateNoteGroup> {
  const activeCount = Math.min(pads.length, Math.max(17, maxInputs - 1));
  const byKey = new Map<string, DuplicateNoteGroup>();

  for (let i = 0; i < activeCount; i++) {
    const p = pads[i];
    if (!p || p.disabled || p.note === 0) continue;
    const key = `${p.midiChannel}:${p.note}`;
    let grp = byKey.get(key);
    if (!grp) {
      grp = { key, channel: p.midiChannel, note: p.note, padIds: [], padNames: [] };
      byKey.set(key, grp);
    }
    grp.padIds.push(p.id);
    grp.padNames.push(`#${p.id} ${getPadDisplayName(p, customNames)}`);
  }

  const byPadId = new Map<number, DuplicateNoteGroup>();
  for (const grp of byKey.values()) {
    if (grp.padIds.length > 1) {
      for (const pid of grp.padIds) {
        byPadId.set(pid, grp);
      }
    }
  }
  return byPadId;
}
