import { GM_DRUM_MAP } from '../types/megadrum';

export type DrumNoteMapId =
  | 'gm'
  | 'sd3'
  | 'ezd3'
  | 'ad2'
  | 'ssd5'
  | 'bfd3'
  | 'roland_td';

export interface DrumNoteMapPreset {
  id: DrumNoteMapId;
  name: string;
  shortName: string;
  vendor: string;
  description: string;
  notes: Record<number, string>;
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

const SD3_MAP: Record<number, string> = {
  0: 'Off / Disabled',
  7: 'Hi-Hat Pedal CC / Foot',
  21: 'Hi-Hat Closed Pedal',
  22: 'Hi-Hat Closed Edge',
  23: 'Hi-Hat Open Pedal (Splash)',
  24: 'Hi-Hat Open 1 Edge',
  25: 'Hi-Hat Open 2 Edge',
  26: 'Hi-Hat Open 3 Edge',
  33: 'Snare Left/Right Alt',
  35: 'Kick Sub / Open',
  36: 'Kick Center',
  37: 'Snare Sidestick',
  38: 'Snare Center',
  39: 'Snare Ruff / Flam',
  40: 'Snare Rimshot',
  41: 'Floor Tom 2 Center',
  42: 'Hi-Hat Closed Tip',
  43: 'Floor Tom 1 Center',
  44: 'Hi-Hat Pedal Chick',
  45: 'Rack Tom 3 Center',
  46: 'Hi-Hat Open Tip',
  47: 'Rack Tom 2 Center',
  48: 'Rack Tom 1 Center',
  49: 'Crash 1 Bow',
  50: 'Rack Tom 1 High / Alt',
  51: 'Ride Bow',
  52: 'China Crash',
  53: 'Ride Bell',
  54: 'Crash 1 Mute / Choke',
  55: 'Splash Cymbal',
  56: 'Cowbell',
  57: 'Crash 2 Bow',
  58: 'Crash 2 Mute / Choke',
  59: 'Ride Edge',
  60: 'Hi-Hat Open Max Edge',
  61: 'Hi-Hat Closed Tight Tip',
  62: 'Hi-Hat Closed Tight Edge',
  63: 'Hi-Hat Tight Tip',
  64: 'Hi-Hat Seq Hit',
  65: 'Hi-Hat Open 1 Tip',
  66: 'Snare Rim Only',
  68: 'Snare Sidestick Alt',
  69: 'Snare Off-Center',
  70: 'Snare Edge',
  71: 'Snare Rimshot Edge',
  72: 'Floor Tom 2 Rimshot',
  74: 'Floor Tom 1 Rimshot',
  75: 'Floor Tom 1 Rim Only',
  77: 'Rack Tom 3 Rimshot',
  79: 'Rack Tom 2 Rimshot',
  81: 'Rack Tom 1 Rimshot',
  82: 'Rack Tom 1 Rim Only',
  83: 'Ride Mute / Choke',
  118: 'Ride Bow Shank',
  119: 'Hi-Hat Closed Bell',
  120: 'Hi-Hat Open Bell',
  125: 'Snare Wires Off',
  126: 'Snare Rim Click',
  127: 'Snare Brush Swirl',
};

const EZD3_MAP: Record<number, string> = {
  0: 'Off / Disabled',
  21: 'Hi-Hat Closed Pedal',
  22: 'Hi-Hat Closed Edge',
  23: 'Hi-Hat Open Pedal',
  24: 'Hi-Hat Open 1',
  25: 'Hi-Hat Open 2',
  26: 'Hi-Hat Open 3',
  35: 'Kick Alt',
  36: 'Kick',
  37: 'Snare Sidestick',
  38: 'Snare Center',
  39: 'Clap / Flam',
  40: 'Snare Rimshot',
  41: 'Floor Tom 2',
  42: 'Hi-Hat Closed Tip',
  43: 'Floor Tom 1',
  44: 'Hi-Hat Pedal Chick',
  45: 'Rack Tom 3',
  46: 'Hi-Hat Open Tip',
  47: 'Rack Tom 2',
  48: 'Rack Tom 1',
  49: 'Crash 1',
  50: 'Rack Tom High',
  51: 'Ride Bow',
  52: 'China',
  53: 'Ride Bell',
  54: 'Crash 1 Choke',
  55: 'Splash',
  56: 'Cowbell',
  57: 'Crash 2',
  58: 'Crash 2 Choke',
  59: 'Ride Edge',
  60: 'Hi-Hat Open Max',
  61: 'Hi-Hat Tight Tip',
  62: 'Hi-Hat Tight Edge',
  65: 'Hi-Hat Open 1 Tip',
  72: 'Floor Tom 2 Rim',
  74: 'Floor Tom 1 Rim',
  77: 'Rack Tom 3 Rim',
  79: 'Rack Tom 2 Rim',
  81: 'Rack Tom 1 Rim',
  83: 'Ride Choke',
};

const AD2_MAP: Record<number, string> = {
  0: 'Off / Disabled',
  36: 'Kick',
  37: 'Snare Rimshot',
  38: 'Snare Open Hit',
  39: 'Snare Open Hit (Alt)',
  40: 'Snare Rimshot (Alt)',
  41: 'Snare Shallow Rimshot',
  42: 'Snare Sidestick',
  43: 'Snare Shallow Hit',
  44: 'Snare Rim Click',
  46: 'Flexi 1 Hit',
  47: 'Sticks',
  48: 'Hi-Hat Foot Close (Chick)',
  49: 'Hi-Hat Closed 1 Tip',
  50: 'Hi-Hat Closed 1 Shaft',
  51: 'Hi-Hat Closed 2 Tip',
  52: 'Hi-Hat Closed 2 Shaft',
  53: 'Hi-Hat Closed Bell',
  54: 'Hi-Hat Open A',
  55: 'Hi-Hat Open B',
  56: 'Hi-Hat Open C',
  57: 'Hi-Hat Open D',
  58: 'Hi-Hat Open Bell',
  59: 'Hi-Hat Foot Splash',
  60: 'Ride 1 Tip',
  61: 'Ride 1 Bell',
  62: 'Ride 1 Shaft',
  63: 'Ride 1 Choke',
  65: 'Tom 4 (Lowest) Open',
  66: 'Tom 4 Rimshot',
  67: 'Tom 3 Open',
  68: 'Tom 3 Rimshot',
  69: 'Tom 2 Open',
  70: 'Tom 2 Rimshot',
  71: 'Tom 1 (Highest) Open',
  72: 'Tom 1 Rimshot',
  75: 'Flexi 2 Hit',
  77: 'Cymbal 1 (Crash 1)',
  78: 'Cymbal 1 Choke',
  79: 'Cymbal 2 (Crash 2)',
  80: 'Cymbal 2 Choke',
  81: 'Cymbal 3 (Crash 3 / Splash)',
  82: 'Cymbal 3 Choke',
  84: 'Ride 2 Tip',
  85: 'Ride 2 Bell',
  86: 'Ride 2 Shaft',
  89: 'Cymbal 4 (China)',
  90: 'Cymbal 4 Choke',
};

const SSD5_MAP: Record<number, string> = {
  0: 'Off / Disabled',
  7: 'Hi-Hat Closed Tip (CC4)',
  8: 'Hi-Hat Closed Shank (CC4)',
  9: 'Hi-Hat Half Open Tip',
  10: 'Hi-Hat Half Open Shank',
  11: 'Hi-Hat Open Tip (CC4)',
  21: 'Hi-Hat Splash',
  22: 'Hi-Hat Closed Edge',
  26: 'Hi-Hat Open Edge',
  35: 'Kick Alt',
  36: 'Kick',
  37: 'Snare Sidestick',
  38: 'Snare Center',
  39: 'Snare Rim Click',
  40: 'Snare Rimshot',
  41: 'Tom 4 (Floor 2)',
  42: 'Hi-Hat Closed Tip',
  43: 'Tom 3 (Floor 1)',
  44: 'Hi-Hat Pedal Chick',
  45: 'Tom 2 (Mid)',
  46: 'Hi-Hat Open Tip',
  47: 'Tom 2 Alt',
  48: 'Tom 1 (High)',
  49: 'Crash Left',
  50: 'Tom 1 Alt',
  51: 'Ride Bow',
  52: 'China',
  53: 'Ride Bell',
  55: 'Splash',
  56: 'Cowbell',
  57: 'Crash Right',
  59: 'Ride Edge',
  60: 'Hi-Hat Tight Tip',
  62: 'Hi-Hat Loose Tip',
  64: 'Hi-Hat Semi-Open Tip',
  67: 'Snare Edge / Off-Center',
  69: 'Snare Rim Only',
  70: 'Snare Side Stick Alt',
  71: 'Tom 4 Rim',
  73: 'Tom 3 Rim',
  75: 'Tom 2 Rim',
  78: 'Tom 1 Rim',
  80: 'Crash Left Choke',
  82: 'Crash Right Choke',
  83: 'Ride Choke',
};

const BFD3_MAP: Record<number, string> = {
  0: 'Off / Disabled',
  24: 'Kick Hit',
  25: 'Snare Sidestick',
  26: 'Snare Hit',
  27: 'Snare Drag',
  28: 'Snare Rim',
  29: 'Snare Half Edge',
  30: 'Hi-Hat Closed Tip',
  31: 'Floor Tom Hit',
  32: 'Hi-Hat Pedal Chick',
  33: 'Mid Tom Hit',
  34: 'Hi-Hat Quarter Open Tip',
  35: 'High Tom Hit',
  36: 'Kick (GM)',
  37: 'Snare Sidestick (GM)',
  38: 'Snare Hit (GM)',
  39: 'Snare Flam',
  40: 'Snare Rimshot',
  41: 'Floor Tom 2',
  42: 'Hi-Hat Closed Tip (GM)',
  43: 'Floor Tom 1',
  44: 'Hi-Hat Pedal (GM)',
  45: 'Mid Tom',
  46: 'Hi-Hat Open Tip (GM)',
  47: 'Mid Tom Rim',
  48: 'High Tom',
  49: 'Crash 1 Hit',
  50: 'Hi-Hat Half Open Shank',
  51: 'Ride Bow',
  52: 'China Hit',
  53: 'Ride Bell',
  54: 'Hi-Hat Open Tip',
  55: 'Splash Hit',
  56: 'Hi-Hat Open Shank',
  57: 'Crash 2 Hit',
  58: 'Hi-Hat Pedal Splash',
  59: 'Ride Edge',
};

const ROLAND_TD_MAP: Record<number, string> = {
  0: 'Off / Disabled',
  22: 'Hi-Hat Closed Edge',
  23: 'Hi-Hat Pedal Splash',
  26: 'Hi-Hat Open Edge',
  27: 'Aux 1 Head',
  28: 'Aux 1 Rim',
  29: 'Aux 2 Head',
  30: 'Aux 2 Rim',
  31: 'Aux 3 Head',
  32: 'Aux 3 Rim',
  35: 'Kick Alt',
  36: 'Kick',
  37: 'Snare Cross-Stick',
  38: 'Snare Head',
  39: 'Tom 4 Rim',
  40: 'Snare Rim',
  41: 'Tom 4 Head',
  42: 'Hi-Hat Closed Bow',
  43: 'Tom 3 Head (Floor)',
  44: 'Hi-Hat Pedal Chick',
  45: 'Tom 2 Head',
  46: 'Hi-Hat Open Bow',
  47: 'Tom 2 Rim',
  48: 'Tom 1 Head',
  49: 'Crash 1 Bow',
  50: 'Tom 1 Rim',
  51: 'Ride Bow',
  52: 'Crash 2 Edge',
  53: 'Ride Bell',
  55: 'Crash 1 Edge',
  57: 'Crash 2 Bow',
  58: 'Tom 3 Rim (Floor)',
  59: 'Ride Edge',
};

export const DRUM_NOTE_MAP_PRESETS: DrumNoteMapPreset[] = [
  {
    id: 'gm',
    name: 'General MIDI (GM)',
    shortName: 'GM',
    vendor: 'Standard',
    description: 'Standard General MIDI percussion mapping used by MegaDrum defaults.',
    notes: GM_DRUM_MAP,
  },
  {
    id: 'sd3',
    name: 'Superior Drummer 3',
    shortName: 'SD3',
    vendor: 'Toontrack',
    description: 'Toontrack Superior Drummer 3 extended kit, rimshots, and hi-hat articulations.',
    notes: SD3_MAP,
  },
  {
    id: 'ezd3',
    name: 'EZdrummer 2 / 3',
    shortName: 'EZD3',
    vendor: 'Toontrack',
    description: 'Toontrack EZdrummer standard kit mapping with hi-hat levels and tom rims.',
    notes: EZD3_MAP,
  },
  {
    id: 'ad2',
    name: 'Addictive Drums 2',
    shortName: 'AD2',
    vendor: 'XLN Audio',
    description: 'XLN Audio AD2 mapping (Snare 37-44, Hi-Hat 48-59, Ride 60-63, Toms 65-72).',
    notes: AD2_MAP,
  },
  {
    id: 'ssd5',
    name: 'Steven Slate Drums 5',
    shortName: 'SSD5',
    vendor: 'Slate Digital',
    description: 'Steven Slate Drums 5 mapping including CC4 hi-hat zones and cymbal chokes.',
    notes: SSD5_MAP,
  },
  {
    id: 'bfd3',
    name: 'BFD3',
    shortName: 'BFD3',
    vendor: 'BFD Drums',
    description: 'BFD3 standard and GM-compatible drum articulation map.',
    notes: BFD3_MAP,
  },
  {
    id: 'roland_td',
    name: 'Roland V-Drums (TD)',
    shortName: 'TD',
    vendor: 'Roland',
    description: 'Roland TD-17 / TD-27 / TD-50 dual-zone head/rim and bow/edge/bell layout.',
    notes: ROLAND_TD_MAP,
  },
];

export const NOTE_MAP_ID_STORAGE_KEY = 'megadrum_studio_note_map_id_v1';
export const NOTE_MAP_OVERRIDES_STORAGE_KEY = 'megadrum_studio_note_map_overrides_v1';

export function getDrumNoteMapPreset(id: DrumNoteMapId): DrumNoteMapPreset {
  return DRUM_NOTE_MAP_PRESETS.find((p) => p.id === id) || DRUM_NOTE_MAP_PRESETS[0];
}

export function formatMidiPitch(note: number): string {
  const clamped = Math.max(0, Math.min(127, Math.round(note)));
  const octave = Math.floor(clamped / 12) - 1;
  return `${NOTE_NAMES[clamped % 12]}${octave}`;
}

export function resolveDrumNoteLabel(
  note: number,
  mapId: DrumNoteMapId = 'gm',
  customOverrides?: Record<number, string>
): { pitch: string; label: string; isMapped: boolean; isCustom: boolean } {
  const clamped = Math.max(0, Math.min(127, Math.round(note)));
  const pitch = formatMidiPitch(clamped);

  const customName = customOverrides?.[clamped]?.trim();
  if (customName) {
    return { pitch, label: customName, isMapped: true, isCustom: true };
  }

  const preset = getDrumNoteMapPreset(mapId);
  const presetName = preset.notes[clamped];
  if (presetName) {
    return { pitch, label: presetName, isMapped: true, isCustom: false };
  }

  return {
    pitch,
    label: clamped === 0 ? 'Off / Disabled' : 'Custom Note',
    isMapped: clamped === 0,
    isCustom: false,
  };
}

export function getMergedNoteMapEntries(
  mapId: DrumNoteMapId,
  customOverrides?: Record<number, string>
): { note: number; label: string; isCustom: boolean }[] {
  const preset = getDrumNoteMapPreset(mapId);
  const noteSet = new Set<number>([0]);
  for (const k of Object.keys(preset.notes)) noteSet.add(Number(k));
  if (customOverrides) {
    for (const [k, v] of Object.entries(customOverrides)) {
      if (v && v.trim()) noteSet.add(Number(k));
    }
  }
  return Array.from(noteSet)
    .filter((n) => Number.isFinite(n) && n >= 0 && n <= 127)
    .sort((a, b) => a - b)
    .map((n) => {
      const custom = customOverrides?.[n]?.trim();
      return {
        note: n,
        label: custom || preset.notes[n] || (n === 0 ? 'Off / Disabled' : `Note ${n}`),
        isCustom: Boolean(custom),
      };
    });
}
