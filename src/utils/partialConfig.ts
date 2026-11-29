import { cloneConfig } from '../data/presets';
import {
  CurveConfig,
  MegaDrumConfig,
  PadConfig,
  PositionalConfig,
  ThirdZoneConfig,
} from '../types/megadrum';
import { applyIncomingSysexPacket, parseMds, splitSysexStream } from './sysex';

export type PartialSectionId =
  | 'global'
  | 'misc'
  | 'pedal'
  | 'pads'
  | 'curves'
  | 'customNames';

export interface PartialConfigSelection {
  global: boolean;
  misc: boolean;
  pedal: boolean;
  pads: boolean;
  selectedPairIndices: number[];
  curves: boolean;
  selectedCurveIndices: number[];
  customNames: boolean;
}

export interface ParsedMdpFile {
  kind: 'single' | 'pair';
  sourceName: string | null;
  leftPadPatch: Partial<PadConfig>;
  rightPadPatch: Partial<PadConfig> | null;
  thirdZonePatch: Partial<ThirdZoneConfig> | null;
  leftPosPatch: Partial<PositionalConfig> | null;
  rightPosPatch: Partial<PositionalConfig> | null;
  paramCount: number;
}

export interface ParsedMdvFile {
  points: number[];
  sourceName: string | null;
  sourceCurveIndex: number | null;
}

export interface InspectedConfigFile {
  fileName: string;
  format: 'mds' | 'syx' | 'json' | 'mdp' | 'mdv';
  incomingConfig: MegaDrumConfig;
  detectedSections: Record<PartialSectionId, boolean>;
  detectedPairIndices: number[];
  detectedCurveIndices: number[];
  diffCounts: {
    global: number;
    misc: number;
    pedal: number;
    pads: number;
    pairDiffs: Record<number, number>;
    curves: number;
    curveDiffs: Record<number, number>;
    customNames: number;
  };
  mdpParsed?: ParsedMdpFile;
  mdvParsed?: ParsedMdvFile;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function getActivePairCount(config: MegaDrumConfig): number {
  return Math.max(1, Math.floor(config.global.maxInputs / 2));
}

export function getPairPadIds(pairIndex: number): {
  leftIdx: number;
  rightIdx: number | null;
  thirdIdx: number | null;
} {
  if (pairIndex <= 0) {
    return { leftIdx: 0, rightIdx: null, thirdIdx: null };
  }
  return {
    leftIdx: pairIndex * 2 - 1,
    rightIdx: pairIndex * 2,
    thirdIdx: pairIndex - 1,
  };
}

// =========================================================================
// 1. Curve (.mdv) Serializer & Parser (MDMFX compatible)
// =========================================================================

export function serializeCurveMdv(curve: CurveConfig): string {
  const lines: string[] = [
    `# MegaDrum Velocity Curve`,
    `# Curve: ${curve.name} (#${curve.id + 1})`,
    `# Exported by MegaDrum Studio (MDMFX .mdv compatible)`,
    ``,
  ];
  curve.points.slice(0, 9).forEach((pt, idx) => {
    lines.push(`curve.P${idx + 1}=${clamp(Math.round(pt), 2, 255)}`);
  });
  lines.push('');
  return lines.join('\n');
}

export function parseCurveMdv(
  text: string,
  preferredCurveIndex?: number
): ParsedMdvFile | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  // Support JSON curve array or { points: [...] }
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed) && parsed.length === 9 && parsed.every((n) => typeof n === 'number')) {
        return {
          points: parsed.map((n) => clamp(Math.round(n), 2, 255)),
          sourceName: null,
          sourceCurveIndex: null,
        };
      }
      if (parsed && Array.isArray(parsed.points) && parsed.points.length === 9) {
        return {
          points: parsed.points.map((n: unknown) => clamp(Math.round(Number(n) || 2), 2, 255)),
          sourceName: typeof parsed.name === 'string' ? parsed.name : null,
          sourceCurveIndex: typeof parsed.id === 'number' ? parsed.id : null,
        };
      }
    } catch {
      // fall through to INI parser
    }
  }

  let sourceName: string | null = null;
  const directPts: (number | null)[] = Array(9).fill(null);
  const indexedCurves = new Map<number, (number | null)[]>();

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('#')) {
      const mName = line.match(/^#\s*Curve:\s*(.+?)(?:\s*\(#\d+\))?$/i);
      if (mName && !sourceName) sourceName = mName[1].trim();
      continue;
    }
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    const val = Number(line.slice(eqIdx + 1).trim());
    if (Number.isNaN(val)) continue;

    // MDMFX .mdv format: curve.P1=..curve.P9= or P1=..P9=
    const directMatch = key.match(/^(?:curve\.)?P(\d+)$/i);
    if (directMatch) {
      const pIdx = Number(directMatch[1]) - 1;
      if (pIdx >= 0 && pIdx < 9) {
        directPts[pIdx] = clamp(Math.round(val), 2, 255);
      }
      continue;
    }

    // Full .mds format: curve[n].P1=..P9=
    const idxMatch = key.match(/^curve\[(\d+)\]\.P(\d+)$/i);
    if (idxMatch) {
      const cIdx = Number(idxMatch[1]) - 1;
      const pIdx = Number(idxMatch[2]) - 1;
      if (cIdx >= 0 && cIdx < 16 && pIdx >= 0 && pIdx < 9) {
        if (!indexedCurves.has(cIdx)) indexedCurves.set(cIdx, Array(9).fill(null));
        indexedCurves.get(cIdx)![pIdx] = clamp(Math.round(val), 2, 255);
      }
    }
  }

  const directCount = directPts.filter((v) => v !== null).length;
  if (directCount >= 2) {
    return {
      points: directPts.map((v, i) => v ?? clamp(Math.round((i / 8) * 253 + 2), 2, 255)),
      sourceName,
      sourceCurveIndex: null,
    };
  }

  if (indexedCurves.size > 0) {
    const chosenIdx =
      preferredCurveIndex !== undefined && indexedCurves.has(preferredCurveIndex)
        ? preferredCurveIndex
        : Array.from(indexedCurves.keys()).sort((a, b) => a - b)[0];
    const pts = indexedCurves.get(chosenIdx)!;
    if (pts.filter((v) => v !== null).length >= 2) {
      return {
        points: pts.map((v, i) => v ?? clamp(Math.round((i / 8) * 253 + 2), 2, 255)),
        sourceName: sourceName || `Curve #${chosenIdx + 1}`,
        sourceCurveIndex: chosenIdx,
      };
    }
  }

  return null;
}

// =========================================================================
// 2. Pad / Pair Preset (.mdp) Serializer & Parser (MDMFX compatible)
// =========================================================================

function serializePadKeyLines(prefix: string, pad: PadConfig): string[] {
  return [
    `${prefix}.disabled=${pad.disabled}`,
    `${prefix}.note=${pad.note}`,
    `${prefix}.channel=${pad.midiChannel - 1}`,
    `${prefix}.curve=${pad.curve}`,
    `${prefix}.threshold=${pad.threshold}`,
    `${prefix}.retrigger=${pad.retrigger}`,
    `${prefix}.levelMax=${pad.levelMax}`,
    `${prefix}.minScan=${pad.minScan}`,
    `${prefix}.type=${pad.type}`,
    `${prefix}.autoLevel=${pad.autoLevel}`,
    `${prefix}.dual=${pad.dual}`,
    `${prefix}.threeWay=${pad.threeWay}`,
    `${prefix}.function=${pad.padFunction}`,
    `${prefix}.gain=${pad.gain}`,
    `${prefix}.xtalkLevel=${pad.xtalkLevel}`,
    `${prefix}.xtalkGroup=${pad.xtalkGroup}`,
    `${prefix}.dynTime=${pad.dynTime}`,
    `${prefix}.dynLevel=${pad.dynLevel}`,
    `${prefix}.compression=${pad.compression}`,
    `${prefix}.shift=${pad.shift}`,
    `${prefix}.name=${pad.customNameIndex}`,
    `${prefix}.altNote=${pad.altNote}`,
    `${prefix}.pressrollNote=${pad.pressrollNote}`,
    `${prefix}.rollSmoothLevel=${pad.rollSmoothLevel}`,
    `${prefix}.extraFalseSupp=${pad.extraFalseSupp}`,
    `${prefix}.altNote_linked=${pad.altNoteLinked}`,
    `${prefix}.pressrollNote_linked=${pad.pressrollNoteLinked}`,
  ];
}

function serializePosKeyLines(prefix: string, pos: PositionalConfig): string[] {
  return [
    `${prefix}.level=${pos.level}`,
    `${prefix}.low=${pos.low}`,
    `${prefix}.high=${pos.high}`,
  ];
}

function serializeThirdZoneKeyLines(prefix: string, z: ThirdZoneConfig): string[] {
  return [
    `${prefix}.disabled=${z.disabled}`,
    `${prefix}.note=${z.note}`,
    `${prefix}.threshold=${z.threshold}`,
    `${prefix}.altNote=${z.altNote}`,
    `${prefix}.pressrollNote=${z.pressrollNote}`,
    `${prefix}.dampenedNote=${z.dampenedNote}`,
    `${prefix}.altNote_linked=${z.altNoteLinked}`,
    `${prefix}.pressrollNote_linked=${z.pressrollNoteLinked}`,
  ];
}

export function serializePadOrPairMdp(
  leftPad: PadConfig,
  rightPad?: PadConfig,
  thirdZone?: ThirdZoneConfig,
  leftPos?: PositionalConfig,
  rightPos?: PositionalConfig
): string {
  const cleanTitle = leftPad.name.replace(/\s+(Head|Bow)$/i, '');
  const lines: string[] = [
    `# MegaDrum Pad Preset`,
    `# Pad: ${cleanTitle}`,
    `# Mode: ${rightPad ? 'Stereo Pair (Head/Bow + Rim/Edge + 3rd Zone)' : 'Single Input'}`,
    `# Exported by MegaDrum Studio (MDMFX .mdp compatible)`,
    ``,
    `# Head / Bow Input`,
    ...serializePadKeyLines('input', leftPad),
  ];

  if (leftPos) {
    lines.push(...serializePosKeyLines('pos', leftPos));
  }

  if (rightPad) {
    lines.push('', '# Rim / Edge Input', ...serializePadKeyLines('input2', rightPad));
    if (rightPos) {
      lines.push(...serializePosKeyLines('pos2', rightPos));
    }
  }

  if (thirdZone) {
    lines.push('', '# 3rd Zone (Bell / Mid / Dampened)', ...serializeThirdZoneKeyLines('input3rd', thirdZone));
  }

  lines.push('');
  return lines.join('\n');
}

function applyPadFieldToPatch(
  patch: Partial<PadConfig>,
  sub: string,
  val: string
): boolean {
  const asBool = val.toLowerCase() === 'true' || val === '1';
  const asNum = Number(val);

  if (sub === 'channel' && !Number.isNaN(asNum)) {
    patch.midiChannel = clamp(asNum + 1, 1, 16);
    return true;
  }
  if (sub === 'function' && !Number.isNaN(asNum)) {
    patch.padFunction = asNum;
    return true;
  }
  if (sub === 'name' && !Number.isNaN(asNum)) {
    patch.customNameIndex = asNum;
    return true;
  }
  if (sub === 'altNote_linked') {
    patch.altNoteLinked = asBool;
    return true;
  }
  if (sub === 'pressrollNote_linked') {
    patch.pressrollNoteLinked = asBool;
    return true;
  }

  const boolKeys = new Set([
    'disabled',
    'type',
    'autoLevel',
    'dual',
    'threeWay',
    'extraFalseSupp',
  ]);
  if (boolKeys.has(sub)) {
    (patch as Record<string, unknown>)[sub] = asBool;
    return true;
  }

  const numKeys = new Set([
    'note',
    'curve',
    'threshold',
    'retrigger',
    'levelMax',
    'minScan',
    'gain',
    'xtalkLevel',
    'xtalkGroup',
    'dynTime',
    'dynLevel',
    'compression',
    'shift',
    'altNote',
    'pressrollNote',
    'rollSmoothLevel',
  ]);
  if (numKeys.has(sub) && !Number.isNaN(asNum)) {
    (patch as Record<string, unknown>)[sub] = asNum;
    return true;
  }

  return false;
}

function applyThirdZoneFieldToPatch(
  patch: Partial<ThirdZoneConfig>,
  sub: string,
  val: string
): boolean {
  const asBool = val.toLowerCase() === 'true' || val === '1';
  const asNum = Number(val);
  if (sub === 'disabled') {
    patch.disabled = asBool;
    return true;
  }
  if (sub === 'altNote_linked') {
    patch.altNoteLinked = asBool;
    return true;
  }
  if (sub === 'pressrollNote_linked') {
    patch.pressrollNoteLinked = asBool;
    return true;
  }
  const numKeys = new Set(['note', 'threshold', 'altNote', 'pressrollNote', 'dampenedNote']);
  if (numKeys.has(sub) && !Number.isNaN(asNum)) {
    (patch as Record<string, unknown>)[sub] = asNum;
    return true;
  }
  return false;
}

function applyPosFieldToPatch(
  patch: Partial<PositionalConfig>,
  sub: string,
  val: string
): boolean {
  const asNum = Number(val);
  if (Number.isNaN(asNum)) return false;
  if (sub === 'level' || sub === 'low' || sub === 'high') {
    patch[sub] = asNum;
    return true;
  }
  return false;
}

export function parsePadOrPairMdp(text: string): ParsedMdpFile | null {
  let sourceName: string | null = null;
  const leftPadPatch: Partial<PadConfig> = {};
  const rightPadPatch: Partial<PadConfig> = {};
  const thirdZonePatch: Partial<ThirdZoneConfig> = {};
  const leftPosPatch: Partial<PositionalConfig> = {};
  const rightPosPatch: Partial<PositionalConfig> = {};
  let paramCount = 0;

  // Fallback support if someone loads a 1-pair partial .mds as .mdp
  const indexedPads = new Map<number, Partial<PadConfig>>();
  const indexedPos = new Map<number, Partial<PositionalConfig>>();
  const indexedThird = new Map<number, Partial<ThirdZoneConfig>>();

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('#')) {
      const mName = line.match(/^#\s*Pad:\s*(.+)$/i);
      if (mName && !sourceName) sourceName = mName[1].trim();
      continue;
    }
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    const val = line.slice(eqIdx + 1).trim();

    if (key.startsWith('input.')) {
      if (applyPadFieldToPatch(leftPadPatch, key.slice('input.'.length), val)) paramCount++;
    } else if (key.startsWith('input2.')) {
      if (applyPadFieldToPatch(rightPadPatch, key.slice('input2.'.length), val)) paramCount++;
    } else if (key.startsWith('input3rd.')) {
      if (applyThirdZoneFieldToPatch(thirdZonePatch, key.slice('input3rd.'.length), val)) paramCount++;
    } else if (key.startsWith('pos.')) {
      if (applyPosFieldToPatch(leftPosPatch, key.slice('pos.'.length), val)) paramCount++;
    } else if (key.startsWith('pos2.')) {
      if (applyPosFieldToPatch(rightPosPatch, key.slice('pos2.'.length), val)) paramCount++;
    } else {
      const mIn = key.match(/^input\[(\d+)\]\.(.+)$/);
      if (mIn) {
        const id1 = Number(mIn[1]);
        if (!indexedPads.has(id1)) indexedPads.set(id1, {});
        if (applyPadFieldToPatch(indexedPads.get(id1)!, mIn[2], val)) paramCount++;
        continue;
      }
      const mPos = key.match(/^pos\[(\d+)\]\.(.+)$/);
      if (mPos) {
        const id1 = Number(mPos[1]);
        if (!indexedPos.has(id1)) indexedPos.set(id1, {});
        if (applyPosFieldToPatch(indexedPos.get(id1)!, mPos[2], val)) paramCount++;
        continue;
      }
      const m3 = key.match(/^input3rd\[(\d+)\+\d+\]\.(.+)$/);
      if (m3) {
        const leftId = Number(m3[1]);
        if (!indexedThird.has(leftId)) indexedThird.set(leftId, {});
        if (applyThirdZoneFieldToPatch(indexedThird.get(leftId)!, m3[2], val)) paramCount++;
      }
    }
  }

  // If only indexed keys were present (e.g. partial .mds with 1 pair), map them cleanly
  if (Object.keys(leftPadPatch).length === 0 && indexedPads.size > 0) {
    const sortedIds = Array.from(indexedPads.keys()).sort((a, b) => a - b);
    const firstId = sortedIds[0];
    Object.assign(leftPadPatch, indexedPads.get(firstId));
    if (indexedPos.has(firstId)) Object.assign(leftPosPatch, indexedPos.get(firstId));

    const secondId = sortedIds.find((id) => id === firstId + 1 && firstId >= 2 && firstId % 2 === 0);
    if (secondId !== undefined) {
      Object.assign(rightPadPatch, indexedPads.get(secondId));
      if (indexedPos.has(secondId)) Object.assign(rightPosPatch, indexedPos.get(secondId));
    }
    if (indexedThird.has(firstId)) {
      Object.assign(thirdZonePatch, indexedThird.get(firstId));
    }
  }

  if (paramCount === 0) return null;

  const hasRight = Object.keys(rightPadPatch).length > 0;
  const hasThird = Object.keys(thirdZonePatch).length > 0;
  const hasLeftPos = Object.keys(leftPosPatch).length > 0;
  const hasRightPos = Object.keys(rightPosPatch).length > 0;

  return {
    kind: hasRight || hasThird ? 'pair' : 'single',
    sourceName,
    leftPadPatch,
    rightPadPatch: hasRight ? rightPadPatch : null,
    thirdZonePatch: hasThird ? thirdZonePatch : null,
    leftPosPatch: hasLeftPos ? leftPosPatch : null,
    rightPosPatch: hasRightPos ? rightPosPatch : null,
    paramCount,
  };
}

export function applyMdpToPair(
  currentConfig: MegaDrumConfig,
  pairIndex: number,
  mdp: ParsedMdpFile,
  options: {
    preserveNotesAndChannel: boolean;
    includePositional: boolean;
    includeThirdZone: boolean;
  }
): {
  nextConfig: MegaDrumConfig;
  liveBlocks: string[];
  summary: string;
} {
  const next = cloneConfig(currentConfig);
  const { leftIdx, rightIdx, thirdIdx } = getPairPadIds(pairIndex);
  const liveBlocks: string[] = [];

  const stripNoteFields = (patch: Partial<PadConfig>): Partial<PadConfig> => {
    if (!options.preserveNotesAndChannel) return patch;
    const copy = { ...patch };
    delete copy.note;
    delete copy.altNote;
    delete copy.pressrollNote;
    delete copy.altNoteLinked;
    delete copy.pressrollNoteLinked;
    delete copy.midiChannel;
    delete copy.customNameIndex;
    return copy;
  };

  if (next.pads[leftIdx] && Object.keys(mdp.leftPadPatch).length > 0) {
    next.pads[leftIdx] = {
      ...next.pads[leftIdx],
      ...stripNoteFields(mdp.leftPadPatch),
    };
    liveBlocks.push(`pad:${leftIdx}`);
  }

  if (rightIdx !== null && next.pads[rightIdx] && mdp.rightPadPatch) {
    next.pads[rightIdx] = {
      ...next.pads[rightIdx],
      ...stripNoteFields(mdp.rightPadPatch),
    };
    liveBlocks.push(`pad:${rightIdx}`);
  }

  if (options.includeThirdZone && thirdIdx !== null && next.thirdZones[thirdIdx] && mdp.thirdZonePatch) {
    const tPatch = { ...mdp.thirdZonePatch };
    if (options.preserveNotesAndChannel) {
      delete tPatch.note;
      delete tPatch.altNote;
      delete tPatch.pressrollNote;
      delete tPatch.dampenedNote;
      delete tPatch.altNoteLinked;
      delete tPatch.pressrollNoteLinked;
    }
    next.thirdZones[thirdIdx] = {
      ...next.thirdZones[thirdIdx],
      ...tPatch,
    };
    liveBlocks.push(`third:${thirdIdx}`);
  }

  if (options.includePositional) {
    if (next.positionals[leftIdx] && mdp.leftPosPatch) {
      next.positionals[leftIdx] = { ...next.positionals[leftIdx], ...mdp.leftPosPatch };
      liveBlocks.push(`pos:${leftIdx}`);
    }
    if (rightIdx !== null && next.positionals[rightIdx] && mdp.rightPosPatch) {
      next.positionals[rightIdx] = { ...next.positionals[rightIdx], ...mdp.rightPosPatch };
      liveBlocks.push(`pos:${rightIdx}`);
    }
  }

  const targetName =
    pairIndex === 0
      ? 'Input 01 (Kick)'
      : `Pair ${String(pairIndex).padStart(2, '0')} (${next.pads[leftIdx]?.name.replace(/\s+(Head|Bow)$/i, '') || `In ${leftIdx + 1}`})`;

  return {
    nextConfig: next,
    liveBlocks,
    summary: `Loaded ${mdp.sourceName || 'pad preset'} into ${targetName}${
      options.preserveNotesAndChannel ? ' (notes & channel kept)' : ''
    }`,
  };
}

// =========================================================================
// 3. Partial .mds Serializer (Selective Export)
// =========================================================================

export function serializePartialMds(
  config: MegaDrumConfig,
  selection: PartialConfigSelection
): { text: string; sectionLabels: string[] } {
  const lines: string[] = [
    `# MegaDrum Partial Config`,
    `# Exported by MegaDrum Studio (MegaDrum Manager FX compatible)`,
    ``,
  ];
  const sectionLabels: string[] = [];

  if (selection.global) {
    sectionLabels.push('Global Misc');
    lines.push(
      `# Global Misc settings`,
      `global_misc.lcd_contrast=${config.global.lcdContrast}`,
      `global_misc.inputs_count=${config.global.maxInputs}`,
      `global_misc.custom_names_en=${config.global.customPadNames}`,
      `global_misc.config_names_en=${config.global.customConfigNames}`,
      `global_misc.midi2_for_sysex=${config.global.midi2ForSysex}`,
      ``
    );
  }

  if (selection.misc) {
    sectionLabels.push('Misc');
    lines.push(
      `# Misc settings`,
      `misc.note_off=${config.misc.noteOff}`,
      `misc.latency=${config.misc.latency}`,
      `misc.pressroll=${config.misc.pressroll}`,
      `misc.octave_shift=${config.misc.octaveShift}`,
      `misc.noise_filter=${config.misc.noiseFilter}`,
      `misc.all_gains_low=${config.misc.allGainsLow}`,
      `misc.big_vu_meter=${config.misc.bigVuMeter}`,
      `misc.big_vu_split=${config.misc.bigVuSplit}`,
      `misc.quick_access=${config.misc.quickAccess}`,
      `misc.alt_false_tr_supp=${config.misc.altFalseTrSupp}`,
      `misc.inputs_priority=${config.misc.inputsPriority}`,
      `misc.midi_thru=${config.misc.midiThru}`,
      `misc.send_triggered_in=${config.misc.sendTriggeredIn}`,
      `misc.alt_note_choking=${config.misc.altNoteChoking}`,
      ``
    );
  }

  if (selection.pedal) {
    sectionLabels.push('Hi-Hat Pedal');
    lines.push(
      `# Pedal settings`,
      `pedal.type=${config.pedal.type === 'foot_controller'}`,
      `pedal.new_algorithm=${config.pedal.newAlgorithm}`,
      `pedal.autoLevels=${config.pedal.autoLevels}`,
      `pedal.altIn=${config.pedal.altIn}`,
      `pedal.reverseLevels=${config.pedal.reverseLevels}`,
      `pedal.curve=${config.pedal.curve}`,
      `pedal.chickDelay=${config.pedal.chickDelay}`,
      `pedal.cc=${config.pedal.cc}`,
      `pedal.ccRdcLvl=${config.pedal.ccRdcLvl}`,
      `pedal.lowLevel=${config.pedal.lowLevel}`,
      `pedal.highLevel=${config.pedal.highLevel}`,
      `pedal.openLevel=${config.pedal.openLevel}`,
      `pedal.closedLevel=${config.pedal.closedLevel}`,
      `pedal.shortThres=${config.pedal.shortThres}`,
      `pedal.longThres=${config.pedal.longThres}`,
      `pedal.chickThres=${config.pedal.chickThres}`,
      `pedal.hhInput=${config.pedal.hhInput}`,
      `pedal.softChicks=${config.pedal.softChicks}`,
      `pedal.semiOpenLevel=${config.pedal.semiOpenLevel}`,
      `pedal.semiOpenLevel2=${config.pedal.semiOpenLevel2}`,
      `pedal.halfOpenLevel=${config.pedal.halfOpenLevel}`,
      `pedal.halfOpenLevel2=${config.pedal.halfOpenLevel2}`,
      `pedal.chickParam1=${config.pedal.chickParam1}`,
      `pedal.chickParam2=${config.pedal.chickParam2}`,
      `pedal.chickParam3=${config.pedal.chickParam3}`,
      `pedal.chickCurve=${config.pedal.chickCurve}`,
      `pedal.bowSemiOpenNote=${config.pedal.bowSemiOpenNote}`,
      `pedal.edgeSemiOpenNote=${config.pedal.edgeSemiOpenNote}`,
      `pedal.bellSemiOpenNote=${config.pedal.bellSemiOpenNote}`,
      `pedal.bowSemiOpen2Note=${config.pedal.bowSemiOpen2Note}`,
      `pedal.edgeSemiOpen2Note=${config.pedal.edgeSemiOpen2Note}`,
      `pedal.bellSemiOpen2Note=${config.pedal.bellSemiOpen2Note}`,
      `pedal.bowHalfOpenNote=${config.pedal.bowHalfOpenNote}`,
      `pedal.edgeHalfOpenNote=${config.pedal.edgeHalfOpenNote}`,
      `pedal.bellHalfOpenNote=${config.pedal.bellHalfOpenNote}`,
      `pedal.bowHalfOpen2Note=${config.pedal.bowHalfOpen2Note}`,
      `pedal.edgeHalfOpen2Note=${config.pedal.edgeHalfOpen2Note}`,
      `pedal.bellHalfOpen2Note=${config.pedal.bellHalfOpen2Note}`,
      `pedal.bowSemiClosedNote=${config.pedal.bowSemiClosedNote}`,
      `pedal.edgeSemiClosedNote=${config.pedal.edgeSemiClosedNote}`,
      `pedal.bellSemiClosedNote=${config.pedal.bellSemiClosedNote}`,
      `pedal.bowClosedNote=${config.pedal.bowClosedNote}`,
      `pedal.edgeClosedNote=${config.pedal.edgeClosedNote}`,
      `pedal.bellClosedNote=${config.pedal.bellClosedNote}`,
      `pedal.chickNote=${config.pedal.chickNote}`,
      `pedal.splashNote=${config.pedal.splashNote}`,
      ``
    );
  }

  if (selection.pads && selection.selectedPairIndices.length > 0) {
    const sortedPairs = [...new Set(selection.selectedPairIndices)].sort((a, b) => a - b);
    sectionLabels.push(`${sortedPairs.length} Pad Pair${sortedPairs.length === 1 ? '' : 's'}`);
    for (const pairIdx of sortedPairs) {
      const { leftIdx, rightIdx, thirdIdx } = getPairPadIds(pairIdx);
      const leftPad = config.pads[leftIdx];
      if (leftPad) {
        const id1 = leftIdx + 1;
        lines.push(`# Input ${id1} (${leftPad.name}) settings`);
        lines.push(...serializePadKeyLines(`input[${id1}]`, leftPad));
        if (config.positionals[leftIdx]) {
          lines.push(...serializePosKeyLines(`pos[${id1}]`, config.positionals[leftIdx]));
        }
        lines.push(``);
      }
      if (rightIdx !== null && config.pads[rightIdx]) {
        const rightPad = config.pads[rightIdx];
        const id2 = rightIdx + 1;
        lines.push(`# Input ${id2} (${rightPad.name}) settings`);
        lines.push(...serializePadKeyLines(`input[${id2}]`, rightPad));
        if (config.positionals[rightIdx]) {
          lines.push(...serializePosKeyLines(`pos[${id2}]`, config.positionals[rightIdx]));
        }
        lines.push(``);
      }
      if (thirdIdx !== null && config.thirdZones[thirdIdx]) {
        const leftId = thirdIdx * 2 + 2;
        const rightId = leftId + 1;
        lines.push(`# Input[${leftId}+${rightId}] 3rd zone settings`);
        lines.push(
          ...serializeThirdZoneKeyLines(`input3rd[${leftId}+${rightId}]`, config.thirdZones[thirdIdx])
        );
        lines.push(``);
      }
    }
  }

  if (selection.curves && selection.selectedCurveIndices.length > 0) {
    const sortedCurves = [...new Set(selection.selectedCurveIndices)].sort((a, b) => a - b);
    sectionLabels.push(`${sortedCurves.length} Curve${sortedCurves.length === 1 ? '' : 's'}`);
    for (const cIdx of sortedCurves) {
      const c = config.curves[cIdx];
      if (!c) continue;
      lines.push(`# Curve ${cIdx + 1} (${c.name}) settings`);
      c.points.forEach((pt, pi) => {
        lines.push(`curve[${cIdx + 1}].P${pi + 1}=${pt}`);
      });
      lines.push(``);
    }
  }

  if (selection.customNames && config.customNames && config.customNames.length > 0) {
    sectionLabels.push('Custom Pad Names');
    lines.push(`# Custom Pad Names`);
    config.customNames.forEach((cName, idx) => {
      lines.push(`custom_name[${idx + 1}]=${cName}`);
    });
    lines.push(``);
  }

  return { text: lines.join('\n'), sectionLabels };
}

// =========================================================================
// 4. Config File Inspector & Selective Merge Engine
// =========================================================================

function countObjectDiffs<T extends object>(a: T, b: T, ignoreKeys?: Set<string>): number {
  let diffs = 0;
  for (const key of Object.keys(a) as (keyof T)[]) {
    if (ignoreKeys?.has(String(key))) continue;
    const va = a[key];
    const vb = b[key];
    if (typeof va === 'object' || typeof vb === 'object') continue;
    if (va !== vb) diffs++;
  }
  return diffs;
}

function computeConfigDiffs(current: MegaDrumConfig, incoming: MegaDrumConfig) {
  const globalIgnore = new Set(['configName', 'activeSlot', 'maxConfigCount', 'globalMidiChannel']);
  const padIgnore = new Set(['id', 'name', 'category']);

  const globalDiffs = countObjectDiffs(current.global, incoming.global, globalIgnore);
  const miscDiffs = countObjectDiffs(current.misc, incoming.misc);
  const pedalDiffs = countObjectDiffs(current.pedal, incoming.pedal);

  const pairCount = Math.max(getActivePairCount(current), getActivePairCount(incoming));
  const pairDiffs: Record<number, number> = {};
  let totalPadDiffs = 0;

  for (let p = 0; p < pairCount; p++) {
    const { leftIdx, rightIdx, thirdIdx } = getPairPadIds(p);
    let d = 0;
    if (current.pads[leftIdx] && incoming.pads[leftIdx]) {
      d += countObjectDiffs(current.pads[leftIdx], incoming.pads[leftIdx], padIgnore);
    }
    if (current.positionals[leftIdx] && incoming.positionals[leftIdx]) {
      d += countObjectDiffs(current.positionals[leftIdx], incoming.positionals[leftIdx]);
    }
    if (rightIdx !== null && current.pads[rightIdx] && incoming.pads[rightIdx]) {
      d += countObjectDiffs(current.pads[rightIdx], incoming.pads[rightIdx], padIgnore);
    }
    if (rightIdx !== null && current.positionals[rightIdx] && incoming.positionals[rightIdx]) {
      d += countObjectDiffs(current.positionals[rightIdx], incoming.positionals[rightIdx]);
    }
    if (thirdIdx !== null && current.thirdZones[thirdIdx] && incoming.thirdZones[thirdIdx]) {
      d += countObjectDiffs(
        current.thirdZones[thirdIdx],
        incoming.thirdZones[thirdIdx],
        new Set(['id'])
      );
    }
    pairDiffs[p] = d;
    totalPadDiffs += d;
  }

  const curveDiffs: Record<number, number> = {};
  let totalCurveDiffs = 0;
  for (let c = 0; c < 16; c++) {
    let d = 0;
    const ptsA = current.curves[c]?.points || [];
    const ptsB = incoming.curves[c]?.points || [];
    for (let i = 0; i < 9; i++) {
      if (ptsA[i] !== ptsB[i]) d++;
    }
    curveDiffs[c] = d;
    totalCurveDiffs += d;
  }

  let customNameDiffs = 0;
  const curNames = current.customNames || [];
  const incNames = incoming.customNames || [];
  for (let i = 0; i < 32; i++) {
    if ((curNames[i] || '') !== (incNames[i] || '')) customNameDiffs++;
  }

  return {
    global: globalDiffs,
    misc: miscDiffs,
    pedal: pedalDiffs,
    pads: totalPadDiffs,
    pairDiffs,
    curves: totalCurveDiffs,
    curveDiffs,
    customNames: customNameDiffs,
  };
}

export async function inspectUploadedConfigFile(
  file: File,
  currentConfig: MegaDrumConfig
): Promise<InspectedConfigFile> {
  const lower = file.name.toLowerCase();
  const emptyDetected: Record<PartialSectionId, boolean> = {
    global: false,
    misc: false,
    pedal: false,
    pads: false,
    curves: false,
    customNames: false,
  };

  // 1. Binary SysEx (.syx)
  if (lower.endsWith('.syx')) {
    const buf = new Uint8Array(await file.arrayBuffer());
    const packets = splitSysexStream(buf);
    let incoming = cloneConfig(currentConfig);
    const pairSet = new Set<number>();
    const curveSet = new Set<number>();

    for (const pkt of packets) {
      const res = applyIncomingSysexPacket(pkt, incoming);
      if (!res) continue;
      incoming = res.updated;
      if (res.cmd === 0x09) emptyDetected.global = true;
      else if (res.cmd === 0x01) emptyDetected.misc = true;
      else if (res.cmd === 0x02) emptyDetected.pedal = true;
      else if (res.cmd === 0x03 && res.id !== undefined) {
        emptyDetected.pads = true;
        pairSet.add(res.id <= 1 ? 0 : Math.floor(res.id / 2));
      } else if (res.cmd === 0x0b && res.id !== undefined) {
        emptyDetected.pads = true;
        pairSet.add(res.id + 1);
      } else if (res.cmd === 0x0c) {
        emptyDetected.pads = true;
      } else if (res.cmd === 0x04 && res.id !== undefined) {
        emptyDetected.curves = true;
        curveSet.add(res.id);
      } else if (res.cmd === 0x08) {
        emptyDetected.customNames = true;
      }
    }

    return {
      fileName: file.name,
      format: 'syx',
      incomingConfig: incoming,
      detectedSections: emptyDetected,
      detectedPairIndices: Array.from(pairSet).sort((a, b) => a - b),
      detectedCurveIndices: Array.from(curveSet).sort((a, b) => a - b),
      diffCounts: computeConfigDiffs(currentConfig, incoming),
    };
  }

  const text = await file.text();

  // 2. Curve preset (.mdv)
  if (lower.endsWith('.mdv')) {
    const mdv = parseCurveMdv(text);
    const incoming = cloneConfig(currentConfig);
    if (mdv) {
      emptyDetected.curves = true;
    }
    return {
      fileName: file.name,
      format: 'mdv',
      incomingConfig: incoming,
      detectedSections: emptyDetected,
      detectedPairIndices: [],
      detectedCurveIndices: mdv ? [0] : [],
      diffCounts: computeConfigDiffs(currentConfig, incoming),
      mdvParsed: mdv ?? undefined,
    };
  }

  // 3. Pad / Pair preset (.mdp)
  if (lower.endsWith('.mdp')) {
    const mdp = parsePadOrPairMdp(text);
    const incoming = cloneConfig(currentConfig);
    if (mdp) {
      emptyDetected.pads = true;
    }
    return {
      fileName: file.name,
      format: 'mdp',
      incomingConfig: incoming,
      detectedSections: emptyDetected,
      detectedPairIndices: [],
      detectedCurveIndices: [],
      diffCounts: computeConfigDiffs(currentConfig, incoming),
      mdpParsed: mdp ?? undefined,
    };
  }

  // 4. JSON snapshot (.json)
  if (lower.endsWith('.json')) {
    const parsed = JSON.parse(text) as Partial<MegaDrumConfig>;
    const incoming = cloneConfig(currentConfig);
    const pairCount = getActivePairCount(currentConfig);
    const pairIndices: number[] = [];
    const curveIndices: number[] = [];

    if (parsed.global) {
      incoming.global = { ...incoming.global, ...parsed.global };
      emptyDetected.global = true;
    }
    if (parsed.misc) {
      incoming.misc = { ...incoming.misc, ...parsed.misc };
      emptyDetected.misc = true;
    }
    if (parsed.pedal) {
      incoming.pedal = { ...incoming.pedal, ...parsed.pedal };
      emptyDetected.pedal = true;
    }
    if (Array.isArray(parsed.pads) && parsed.pads.length === 55) {
      incoming.pads = parsed.pads;
      if (Array.isArray(parsed.thirdZones) && parsed.thirdZones.length === 27) {
        incoming.thirdZones = parsed.thirdZones;
      }
      if (Array.isArray(parsed.positionals) && parsed.positionals.length === 55) {
        incoming.positionals = parsed.positionals;
      }
      emptyDetected.pads = true;
      for (let p = 0; p < Math.max(pairCount, getActivePairCount(incoming)); p++) {
        pairIndices.push(p);
      }
    }
    if (Array.isArray(parsed.curves) && parsed.curves.length === 16) {
      incoming.curves = parsed.curves;
      emptyDetected.curves = true;
      for (let c = 0; c < 16; c++) curveIndices.push(c);
    }
    if (Array.isArray(parsed.customNames) && parsed.customNames.length > 0) {
      incoming.customNames = Array.from({ length: 32 }, (_, i) =>
        typeof parsed.customNames?.[i] === 'string'
          ? parsed.customNames[i].slice(0, 8)
          : `Custom${i + 1}`
      );
      emptyDetected.customNames = true;
    }

    return {
      fileName: file.name,
      format: 'json',
      incomingConfig: incoming,
      detectedSections: emptyDetected,
      detectedPairIndices: pairIndices,
      detectedCurveIndices: curveIndices,
      diffCounts: computeConfigDiffs(currentConfig, incoming),
    };
  }

  // 5. INI .mds (also detect if it's actually an unindexed .mdp or .mdv saved as .txt/.mds)
  const detectedPairs = new Set<number>();
  const detectedCurves = new Set<number>();
  let hasUnindexedPad = false;
  let hasUnindexedCurve = false;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();

    if (key.startsWith('global_misc.')) emptyDetected.global = true;
    else if (key.startsWith('misc.')) emptyDetected.misc = true;
    else if (key.startsWith('pedal.')) emptyDetected.pedal = true;
    else if (key.startsWith('custom_name[')) emptyDetected.customNames = true;
    else if (key.startsWith('input.') || key.startsWith('input2.') || key.startsWith('input3rd.')) {
      hasUnindexedPad = true;
    } else if (/^(?:curve\.)?P\d+$/i.test(key)) {
      hasUnindexedCurve = true;
    } else {
      const mIn = key.match(/^input\[(\d+)\]\./);
      if (mIn) {
        const id1 = Number(mIn[1]);
        emptyDetected.pads = true;
        detectedPairs.add(id1 <= 1 ? 0 : Math.floor(id1 / 2));
        continue;
      }
      const mPos = key.match(/^pos\[(\d+)\]\./);
      if (mPos) {
        const id1 = Number(mPos[1]);
        emptyDetected.pads = true;
        detectedPairs.add(id1 <= 1 ? 0 : Math.floor(id1 / 2));
        continue;
      }
      const m3 = key.match(/^input3rd\[(\d+)\+\d+\]\./);
      if (m3) {
        const leftId = Number(m3[1]);
        emptyDetected.pads = true;
        detectedPairs.add(Math.floor(leftId / 2));
        continue;
      }
      const mC = key.match(/^curve\[(\d+)\]\.P\d+$/);
      if (mC) {
        emptyDetected.curves = true;
        detectedCurves.add(Number(mC[1]) - 1);
      }
    }
  }

  if (hasUnindexedPad && !emptyDetected.pads && !emptyDetected.global && !emptyDetected.pedal) {
    const mdp = parsePadOrPairMdp(text);
    return {
      fileName: file.name,
      format: 'mdp',
      incomingConfig: cloneConfig(currentConfig),
      detectedSections: { ...emptyDetected, pads: Boolean(mdp) },
      detectedPairIndices: [],
      detectedCurveIndices: [],
      diffCounts: computeConfigDiffs(currentConfig, currentConfig),
      mdpParsed: mdp ?? undefined,
    };
  }

  if (hasUnindexedCurve && !emptyDetected.curves && !emptyDetected.pads) {
    const mdv = parseCurveMdv(text);
    return {
      fileName: file.name,
      format: 'mdv',
      incomingConfig: cloneConfig(currentConfig),
      detectedSections: { ...emptyDetected, curves: Boolean(mdv) },
      detectedPairIndices: [],
      detectedCurveIndices: mdv ? [0] : [],
      diffCounts: computeConfigDiffs(currentConfig, currentConfig),
      mdvParsed: mdv ?? undefined,
    };
  }

  const incoming = parseMds(text, currentConfig);
  return {
    fileName: file.name,
    format: 'mds',
    incomingConfig: incoming,
    detectedSections: emptyDetected,
    detectedPairIndices: Array.from(detectedPairs).sort((a, b) => a - b),
    detectedCurveIndices: Array.from(detectedCurves).sort((a, b) => a - b),
    diffCounts: computeConfigDiffs(currentConfig, incoming),
  };
}

export function applySelectiveConfigMerge(
  currentConfig: MegaDrumConfig,
  inspected: InspectedConfigFile,
  selection: PartialConfigSelection,
  options: {
    preservePadNotesAndChannel: boolean;
    targetPairIndex?: number;
    targetCurveIndex?: number;
    mdpIncludePositional?: boolean;
    mdpIncludeThirdZone?: boolean;
  }
): {
  nextConfig: MegaDrumConfig;
  liveBlocks: string[];
  summary: string;
} {
  // Handle single-pad .mdp import
  if (inspected.format === 'mdp' && inspected.mdpParsed) {
    return applyMdpToPair(currentConfig, options.targetPairIndex ?? 0, inspected.mdpParsed, {
      preserveNotesAndChannel: options.preservePadNotesAndChannel,
      includePositional: options.mdpIncludePositional ?? true,
      includeThirdZone: options.mdpIncludeThirdZone ?? true,
    });
  }

  // Handle single-curve .mdv import
  if (inspected.format === 'mdv' && inspected.mdvParsed) {
    const targetIdx = clamp(options.targetCurveIndex ?? 0, 0, 15);
    const next = cloneConfig(currentConfig);
    next.curves[targetIdx] = {
      ...next.curves[targetIdx],
      points: [...inspected.mdvParsed.points],
    };
    return {
      nextConfig: next,
      liveBlocks: [`curve:${targetIdx}`],
      summary: `Loaded curve from ${inspected.fileName} into Curve ${targetIdx + 1} (${next.curves[targetIdx].name})`,
    };
  }

  const next = cloneConfig(currentConfig);
  const inc = inspected.incomingConfig;
  const liveBlocks = new Set<string>();
  const mergedParts: string[] = [];

  if (selection.global && inspected.detectedSections.global) {
    next.global = { ...inc.global };
    liveBlocks.add('global');
    mergedParts.push('Global Misc');
  }

  if (selection.misc && inspected.detectedSections.misc) {
    next.misc = { ...inc.misc };
    liveBlocks.add('misc');
    mergedParts.push('Misc');
  }

  if (selection.pedal && inspected.detectedSections.pedal) {
    next.pedal = { ...inc.pedal };
    liveBlocks.add('pedal');
    mergedParts.push('Hi-Hat Pedal');
  }

  if (selection.pads && inspected.detectedSections.pads && selection.selectedPairIndices.length > 0) {
    const mergePad = (cur: PadConfig, incomingPad: PadConfig): PadConfig => {
      if (!options.preservePadNotesAndChannel) {
        return { ...incomingPad, id: cur.id, name: cur.name, category: cur.category };
      }
      return {
        ...incomingPad,
        id: cur.id,
        name: cur.name,
        category: cur.category,
        note: cur.note,
        altNote: cur.altNote,
        pressrollNote: cur.pressrollNote,
        altNoteLinked: cur.altNoteLinked,
        pressrollNoteLinked: cur.pressrollNoteLinked,
        midiChannel: cur.midiChannel,
        customNameIndex: cur.customNameIndex,
      };
    };

    const mergeThird = (cur: ThirdZoneConfig, incomingZ: ThirdZoneConfig): ThirdZoneConfig => {
      if (!options.preservePadNotesAndChannel) return { ...incomingZ, id: cur.id };
      return {
        ...incomingZ,
        id: cur.id,
        note: cur.note,
        altNote: cur.altNote,
        pressrollNote: cur.pressrollNote,
        dampenedNote: cur.dampenedNote,
        altNoteLinked: cur.altNoteLinked,
        pressrollNoteLinked: cur.pressrollNoteLinked,
      };
    };

    const sortedPairs = [...new Set(selection.selectedPairIndices)].sort((a, b) => a - b);
    for (const pairIdx of sortedPairs) {
      const { leftIdx, rightIdx, thirdIdx } = getPairPadIds(pairIdx);
      if (next.pads[leftIdx] && inc.pads[leftIdx]) {
        next.pads[leftIdx] = mergePad(next.pads[leftIdx], inc.pads[leftIdx]);
        liveBlocks.add(`pad:${leftIdx}`);
      }
      if (next.positionals[leftIdx] && inc.positionals[leftIdx]) {
        next.positionals[leftIdx] = { ...inc.positionals[leftIdx] };
        liveBlocks.add(`pos:${leftIdx}`);
      }
      if (rightIdx !== null && next.pads[rightIdx] && inc.pads[rightIdx]) {
        next.pads[rightIdx] = mergePad(next.pads[rightIdx], inc.pads[rightIdx]);
        liveBlocks.add(`pad:${rightIdx}`);
      }
      if (rightIdx !== null && next.positionals[rightIdx] && inc.positionals[rightIdx]) {
        next.positionals[rightIdx] = { ...inc.positionals[rightIdx] };
        liveBlocks.add(`pos:${rightIdx}`);
      }
      if (thirdIdx !== null && next.thirdZones[thirdIdx] && inc.thirdZones[thirdIdx]) {
        next.thirdZones[thirdIdx] = mergeThird(next.thirdZones[thirdIdx], inc.thirdZones[thirdIdx]);
        liveBlocks.add(`third:${thirdIdx}`);
      }
    }
    mergedParts.push(`${sortedPairs.length} Pad Pair${sortedPairs.length === 1 ? '' : 's'}`);
  }

  if (
    selection.curves &&
    inspected.detectedSections.curves &&
    selection.selectedCurveIndices.length > 0
  ) {
    const sortedCurves = [...new Set(selection.selectedCurveIndices)].sort((a, b) => a - b);
    for (const cIdx of sortedCurves) {
      if (next.curves[cIdx] && inc.curves[cIdx]) {
        next.curves[cIdx] = {
          ...next.curves[cIdx],
          points: [...inc.curves[cIdx].points],
        };
        liveBlocks.add(`curve:${cIdx}`);
      }
    }
    mergedParts.push(`${sortedCurves.length} Curve${sortedCurves.length === 1 ? '' : 's'}`);
  }

  if (selection.customNames && inspected.detectedSections.customNames && inc.customNames) {
    next.customNames = [...inc.customNames];
    mergedParts.push('Custom Names');
  }

  return {
    nextConfig: next,
    liveBlocks: Array.from(liveBlocks),
    summary:
      mergedParts.length > 0
        ? `Imported ${mergedParts.join(', ')} from ${inspected.fileName}`
        : `No sections selected from ${inspected.fileName}`,
  };
}
