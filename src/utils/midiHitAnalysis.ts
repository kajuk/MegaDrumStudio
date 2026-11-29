import { MegaDrumConfig, MidiEventLog } from '../types/megadrum';
import { DrumNoteMapId, resolveDrumNoteLabel } from './drumNoteMaps';

export interface ResolvedPadContext {
  padLabel: string;
  zoneLabel: string;
  pairIndex: number | null;
  notePitch: string;
  noteName: string;
}

export interface VisualMidiRow {
  entry: MidiEventLog;
  deltaMs: number | null;
  resolved: ResolvedPadContext | null;
  timingFlag: 'double' | 'xtalk' | null;
  positionalCc: number | null;
}

export interface PositionalSample {
  id: string;
  value: number; // 0..127 (0 = center, 127 = edge)
  velocity: number;
  timestamp: string;
  padLabel?: string;
}

export function getPairIndexForPadId(padId: number): number {
  if (padId <= 1) return 0;
  return Math.floor(padId / 2);
}

export function getPositionalZoneLabel(ccValue: number): 'Center' | 'Mid' | 'Edge' {
  if (ccValue < 43) return 'Center';
  if (ccValue < 85) return 'Mid';
  return 'Edge';
}

export function getVelocityTier(vel: number): {
  label: string;
  barClass: string;
  textClass: string;
} {
  if (vel >= 120) {
    return {
      label: vel === 127 ? 'Peak 127' : 'Peak',
      barClass: 'bg-red-500',
      textClass: 'text-red-600 dark:text-red-400',
    };
  }
  if (vel >= 95) {
    return {
      label: 'Strong',
      barClass: 'bg-amber-500',
      textClass: 'text-amber-600 dark:text-amber-400',
    };
  }
  if (vel >= 45) {
    return {
      label: 'Medium',
      barClass: 'bg-emerald-500',
      textClass: 'text-emerald-600 dark:text-emerald-400',
    };
  }
  return {
    label: 'Soft',
    barClass: 'bg-sky-500',
    textClass: 'text-sky-600 dark:text-sky-400',
  };
}

export function getPedalStateLabel(pedalCcValue: number, config: MegaDrumConfig): string {
  const p = config.pedal;
  const legacy =
    config.legacyPedalFormat === 'legacy_79b' ||
    (config.legacyPedalFormat !== 'modern_95b' && config.mcuTypeId === 9);

  if (pedalCcValue >= p.closedLevel) return 'Closed';
  if (legacy) {
    if (pedalCcValue > p.halfOpenLevel) return 'Semi-Closed';
    if (pedalCcValue > p.semiOpenLevel) return 'Half-Open';
    if (pedalCcValue > p.openLevel) return 'Semi-Open';
    return 'Open';
  }
  if (pedalCcValue > p.halfOpenLevel2) return 'Semi-Closed';
  if (pedalCcValue > p.halfOpenLevel) return 'Half-Open 2';
  if (pedalCcValue > p.semiOpenLevel2) return 'Half-Open 1';
  if (pedalCcValue > p.semiOpenLevel) return 'Semi-Open 2';
  if (pedalCcValue > p.openLevel) return 'Semi-Open 1';
  return 'Open';
}

export function resolveMidiNoteContext(
  note: number,
  channel: number | undefined,
  config: MegaDrumConfig,
  noteMapId: DrumNoteMapId = 'gm',
  customOverrides?: Record<number, string>
): ResolvedPadContext {
  const { pitch, label: noteName } = resolveDrumNoteLabel(note, noteMapId, customOverrides);
  const activeCount = Math.min(config.pads.length, Math.max(17, config.global.maxInputs - 1));
  const activePads = config.pads.slice(0, activeCount);

  const p = config.pedal;
  const hhPair = Math.max(1, Math.floor(p.hhInput / 2));
  if (note > 0) {
    if (p.chickNote === note) {
      return { padLabel: 'Hi-Hat Pedal', zoneLabel: 'Chick', pairIndex: hhPair, notePitch: pitch, noteName };
    }
    if (p.splashNote === note) {
      return { padLabel: 'Hi-Hat Pedal', zoneLabel: 'Splash', pairIndex: hhPair, notePitch: pitch, noteName };
    }
    if (p.bowClosedNote === note) {
      return { padLabel: 'HiHat', zoneLabel: 'Closed Bow', pairIndex: hhPair, notePitch: pitch, noteName };
    }
    if (p.edgeClosedNote === note) {
      return { padLabel: 'HiHat', zoneLabel: 'Closed Edge', pairIndex: hhPair, notePitch: pitch, noteName };
    }
    if (p.bellClosedNote === note) {
      return { padLabel: 'HiHat', zoneLabel: 'Closed Bell', pairIndex: hhPair, notePitch: pitch, noteName };
    }
    if (p.bowHalfOpenNote === note || p.bowHalfOpen2Note === note) {
      return { padLabel: 'HiHat', zoneLabel: 'Half-Open Bow', pairIndex: hhPair, notePitch: pitch, noteName };
    }
    if (p.edgeHalfOpenNote === note || p.edgeHalfOpen2Note === note) {
      return { padLabel: 'HiHat', zoneLabel: 'Half-Open Edge', pairIndex: hhPair, notePitch: pitch, noteName };
    }
    if (p.bowSemiOpenNote === note || p.bowSemiOpen2Note === note) {
      return { padLabel: 'HiHat', zoneLabel: 'Semi-Open Bow', pairIndex: hhPair, notePitch: pitch, noteName };
    }
    if (p.edgeSemiOpenNote === note || p.edgeSemiOpen2Note === note) {
      return { padLabel: 'HiHat', zoneLabel: 'Semi-Open Edge', pairIndex: hhPair, notePitch: pitch, noteName };
    }
    if (p.bowSemiClosedNote === note) {
      return { padLabel: 'HiHat', zoneLabel: 'Semi-Closed Bow', pairIndex: hhPair, notePitch: pitch, noteName };
    }
    if (p.edgeSemiClosedNote === note) {
      return { padLabel: 'HiHat', zoneLabel: 'Semi-Closed Edge', pairIndex: hhPair, notePitch: pitch, noteName };
    }
  }

  const findPad = (matchChannel: boolean) =>
    activePads.find(
      (pad) =>
        !pad.disabled &&
        (!matchChannel || channel === undefined || pad.midiChannel === channel) &&
        (pad.note === note || pad.altNote === note || pad.pressrollNote === note)
    );

  const matchedPad = findPad(true) || findPad(false);
  if (matchedPad) {
    const isRim = matchedPad.id > 1 && (matchedPad.id & 1) === 1;
    const isAlt = matchedPad.note !== note && matchedPad.altNote === note;
    const isPressroll = matchedPad.note !== note && matchedPad.pressrollNote === note;
    const zoneBase = matchedPad.id === 1 ? 'Head' : isRim ? 'Rim/Edge' : 'Head/Bow';
    const zoneLabel = isPressroll ? `${zoneBase} · Roll` : isAlt ? `${zoneBase} · Alt` : zoneBase;
    return {
      padLabel: matchedPad.name,
      zoneLabel,
      pairIndex: getPairIndexForPadId(matchedPad.id),
      notePitch: pitch,
      noteName,
    };
  }

  const thirdIdx = config.thirdZones.findIndex(
    (z) => !z.disabled && (z.note === note || z.dampenedNote === note)
  );
  if (thirdIdx >= 0) {
    const pairIdx = thirdIdx + 1;
    const leftPad = config.pads[pairIdx * 2 - 1];
    const z = config.thirdZones[thirdIdx];
    return {
      padLabel: leftPad?.name || `Pair ${pairIdx}`,
      zoneLabel: z.dampenedNote === note && z.note !== note ? 'Bell (Dampened)' : 'Bell (3rd)',
      pairIndex: pairIdx,
      notePitch: pitch,
      noteName,
    };
  }

  return {
    padLabel: noteName,
    zoneLabel: `Note #${note}`,
    pairIndex: null,
    notePitch: pitch,
    noteName,
  };
}

/**
 * Builds visual MIDI rows with delta-ms timing, <18ms double/crosstalk flags,
 * and automatic MegaDrum Positional Sensing (CC #16) pairing to the immediately following Note On.
 */
export function buildVisualMidiRows(
  logs: MidiEventLog[],
  config: MegaDrumConfig,
  options: {
    includeCC: boolean;
    includeOut: boolean;
    noteMapId: DrumNoteMapId;
    customOverrides?: Record<number, string>;
  }
): {
  rows: VisualMidiRow[];
  positionalHistory: PositionalSample[];
} {
  // First collect recent CC #16 entries with timestamps to correlate with Note On hits
  // logs are newest-first, so an earlier CC #16 appears at index > noteIndex
  const candidates = logs.filter((l) => {
    if (!options.includeOut && l.direction === 'out') return false;
    if (l.type === 'note' || l.type === 'aftertouch') return true;
    if (l.type === 'cc' && options.includeCC) return true;
    return false;
  });

  // Correlate CC #16 arriving within 28ms prior to each Note On on the full log stream
  const positionalByNoteId = new Map<string, number>();
  const positionalHistory: PositionalSample[] = [];

  for (let i = 0; i < logs.length; i++) {
    const ev = logs[i];
    if (ev.type === 'note' && typeof ev.timestampMs === 'number') {
      for (let j = i + 1; j < Math.min(logs.length, i + 6); j++) {
        const older = logs[j];
        if (typeof older.timestampMs !== 'number') break;
        const dt = ev.timestampMs - older.timestampMs;
        if (dt > 28) break;
        if (
          older.type === 'cc' &&
          older.cc === 16 &&
          older.ccValue !== undefined &&
          (older.channel === undefined || ev.channel === undefined || older.channel === ev.channel)
        ) {
          positionalByNoteId.set(ev.id, older.ccValue);
          if (positionalHistory.length < 12) {
            const ctx =
              ev.note !== undefined
                ? resolveMidiNoteContext(
                    ev.note,
                    ev.channel,
                    config,
                    options.noteMapId,
                    options.customOverrides
                  )
                : null;
            positionalHistory.push({
              id: ev.id,
              value: older.ccValue,
              velocity: ev.velocity ?? 100,
              timestamp: ev.timestamp,
              padLabel: ctx?.padLabel,
            });
          }
          break;
        }
      }
    }
  }

  // Fallback: if CC #16 events arrived without a paired note (e.g. standalone CC stream), include them in history
  if (positionalHistory.length === 0) {
    for (const ev of logs) {
      if (ev.type === 'cc' && ev.cc === 16 && ev.ccValue !== undefined) {
        positionalHistory.push({
          id: ev.id,
          value: ev.ccValue,
          velocity: 96,
          timestamp: ev.timestamp,
        });
        if (positionalHistory.length >= 12) break;
      }
    }
  }

  const rows: VisualMidiRow[] = candidates.map((entry, idx) => {
    const older = candidates[idx + 1];
    const deltaMs =
      older && typeof entry.timestampMs === 'number' && typeof older.timestampMs === 'number'
        ? Math.max(0, Math.round(entry.timestampMs - older.timestampMs))
        : null;

    const resolved =
      entry.note !== undefined
        ? resolveMidiNoteContext(
            entry.note,
            entry.channel,
            config,
            options.noteMapId,
            options.customOverrides
          )
        : null;

    let timingFlag: 'double' | 'xtalk' | null = null;
    if (entry.type === 'note' && older?.type === 'note' && deltaMs !== null && deltaMs < 18) {
      timingFlag = older.note === entry.note ? 'double' : 'xtalk';
    }

    const positionalCc =
      entry.type === 'note'
        ? (positionalByNoteId.get(entry.id) ?? null)
        : entry.type === 'cc' && entry.cc === 16 && entry.ccValue !== undefined
        ? entry.ccValue
        : null;

    return {
      entry,
      deltaMs,
      resolved,
      timingFlag,
      positionalCc,
    };
  });

  return { rows, positionalHistory };
}
