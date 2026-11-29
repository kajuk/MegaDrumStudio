import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  DRUM_NOTE_MAP_PRESETS,
  DrumNoteMapId,
  DrumNoteMapPreset,
  getDrumNoteMapPreset,
  getMergedNoteMapEntries,
  NOTE_MAP_ID_STORAGE_KEY,
  NOTE_MAP_OVERRIDES_STORAGE_KEY,
  resolveDrumNoteLabel,
} from '../utils/drumNoteMaps';

interface NoteMapContextValue {
  noteMapId: DrumNoteMapId;
  activePreset: DrumNoteMapPreset;
  customOverrides: Record<number, string>;
  customOverrideCount: number;
  entries: { note: number; label: string; isCustom: boolean }[];
  setNoteMapId: (id: DrumNoteMapId) => void;
  setCustomNoteLabel: (note: number, label: string) => void;
  clearCustomNoteLabel: (note: number) => void;
  resetCustomOverrides: () => void;
  formatNote: (note: number) => {
    pitch: string;
    label: string;
    isMapped: boolean;
    isCustom: boolean;
  };
  openNoteMapModal: () => void;
}

const NoteMapContext = createContext<NoteMapContextValue | null>(null);

function loadSavedNoteMapId(): DrumNoteMapId {
  try {
    const saved = localStorage.getItem(NOTE_MAP_ID_STORAGE_KEY) as DrumNoteMapId | null;
    if (saved && DRUM_NOTE_MAP_PRESETS.some((p) => p.id === saved)) {
      return saved;
    }
  } catch {
    // ignore
  }
  return 'gm';
}

function loadSavedOverrides(): Record<number, string> {
  try {
    const raw = localStorage.getItem(NOTE_MAP_OVERRIDES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clean: Record<number, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      const n = Number(k);
      if (Number.isInteger(n) && n >= 0 && n <= 127 && typeof v === 'string' && v.trim()) {
        clean[n] = v.trim().slice(0, 48);
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export const NoteMapProvider: React.FC<{
  children: React.ReactNode;
  onOpenNoteMapModal: () => void;
}> = ({ children, onOpenNoteMapModal }) => {
  const [noteMapId, setNoteMapIdState] = useState<DrumNoteMapId>(() => loadSavedNoteMapId());
  const [customOverrides, setCustomOverrides] = useState<Record<number, string>>(() =>
    loadSavedOverrides()
  );

  useEffect(() => {
    try {
      localStorage.setItem(NOTE_MAP_ID_STORAGE_KEY, noteMapId);
    } catch {
      // ignore
    }
  }, [noteMapId]);

  useEffect(() => {
    try {
      localStorage.setItem(NOTE_MAP_OVERRIDES_STORAGE_KEY, JSON.stringify(customOverrides));
    } catch {
      // ignore
    }
  }, [customOverrides]);

  const setNoteMapId = useCallback((id: DrumNoteMapId) => {
    setNoteMapIdState(id);
  }, []);

  const setCustomNoteLabel = useCallback((note: number, label: string) => {
    const clamped = Math.max(0, Math.min(127, Math.round(note)));
    const trimmed = label.trim().slice(0, 48);
    setCustomOverrides((prev) => {
      const next = { ...prev };
      if (!trimmed) {
        delete next[clamped];
      } else {
        next[clamped] = trimmed;
      }
      return next;
    });
  }, []);

  const clearCustomNoteLabel = useCallback((note: number) => {
    setCustomOverrides((prev) => {
      if (!(note in prev)) return prev;
      const next = { ...prev };
      delete next[note];
      return next;
    });
  }, []);

  const resetCustomOverrides = useCallback(() => {
    setCustomOverrides({});
  }, []);

  const activePreset = useMemo(() => getDrumNoteMapPreset(noteMapId), [noteMapId]);

  const entries = useMemo(
    () => getMergedNoteMapEntries(noteMapId, customOverrides),
    [noteMapId, customOverrides]
  );

  const customOverrideCount = useMemo(
    () => Object.keys(customOverrides).length,
    [customOverrides]
  );

  const formatNote = useCallback(
    (note: number) => resolveDrumNoteLabel(note, noteMapId, customOverrides),
    [noteMapId, customOverrides]
  );

  const value = useMemo<NoteMapContextValue>(
    () => ({
      noteMapId,
      activePreset,
      customOverrides,
      customOverrideCount,
      entries,
      setNoteMapId,
      setCustomNoteLabel,
      clearCustomNoteLabel,
      resetCustomOverrides,
      formatNote,
      openNoteMapModal: onOpenNoteMapModal,
    }),
    [
      activePreset,
      clearCustomNoteLabel,
      customOverrideCount,
      customOverrides,
      entries,
      formatNote,
      noteMapId,
      onOpenNoteMapModal,
      resetCustomOverrides,
      setCustomNoteLabel,
      setNoteMapId,
    ]
  );

  return <NoteMapContext.Provider value={value}>{children}</NoteMapContext.Provider>;
};

export function useNoteMap(): NoteMapContextValue {
  const ctx = useContext(NoteMapContext);
  if (!ctx) {
    return {
      noteMapId: 'gm',
      activePreset: getDrumNoteMapPreset('gm'),
      customOverrides: {},
      customOverrideCount: 0,
      entries: getMergedNoteMapEntries('gm'),
      setNoteMapId: () => {},
      setCustomNoteLabel: () => {},
      clearCustomNoteLabel: () => {},
      resetCustomOverrides: () => {},
      formatNote: (note: number) => resolveDrumNoteLabel(note, 'gm'),
      openNoteMapModal: () => {},
    };
  }
  return ctx;
}
