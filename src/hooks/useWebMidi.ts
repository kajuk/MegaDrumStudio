import { useCallback, useEffect, useRef, useState } from 'react';
import { MidiEventLog, SysexStatusState } from '../types/megadrum';
import {
  formatBytesHex,
  FW_ERROR,
  MD_CC_TRIGGERED_IN,
  MD_SYSEX,
  MD_SYSEX_NAMES,
  splitSysexStream,
  SYSEX_END,
  SYSEX_START,
} from '../utils/sysex';

export interface MidiPortInfo {
  id: string;
  name: string;
  manufacturer: string;
}

export type MidiConnectionPhase =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'no_ports'
  | 'partial'
  | 'sysex_blocked'
  | 'error';

export type MidiPermissionIssue =
  | 'none'
  | 'prompt_required'
  | 'addon_required'
  | 'denied'
  | 'sysex_blocked'
  | 'backend_error'
  | 'unsupported';

export type MidiPermissionState =
  | 'checking'
  | 'granted'
  | 'prompt'
  | 'denied'
  | 'unknown'
  | 'unsupported';

export interface SysexTaskItem {
  kind: 'request' | 'send' | 'fire_and_forget';
  packet: Uint8Array;
  verifyRequest?: Uint8Array;
  expectedCmd: number;
  expectedId?: number;
  label: string;
}

export interface SysexBatchResult {
  ok: boolean;
  reason?: 'midi_not_open' | 'timeout' | 'aborted' | 'cancelled';
  completed: number;
  total: number;
  failedLabel?: string;
  responses: Uint8Array[];
}

interface PendingWaiter {
  matcher: (pkt: Uint8Array) => boolean;
  resolve: (pkt: Uint8Array | null) => void;
  timer: number;
}

export type AutoSyncOnConnectMode = 'off' | 'prompt' | 'auto';

export interface MidiTransportOptions {
  useSeparateMidi2In: boolean;
  midi2InputId: string;
  midi2SysexOnly: boolean;
  useSeparateMidi2Out: boolean;
  midi2OutputId: string;
  midiThruEnabled: boolean;
  midiThruOutputId: string;
  sysexDelayMs: number;
  sysexTimeoutMs: number;
  sysexRetries: number;
  verifyAfterSend: boolean;
  autoQueryHardwareOnConnect: boolean;
  autoSyncOnConnect: AutoSyncOnConnectMode;
}

export const DEFAULT_MIDI_TRANSPORT_OPTIONS: MidiTransportOptions = {
  useSeparateMidi2In: false,
  midi2InputId: '',
  midi2SysexOnly: false,
  useSeparateMidi2Out: false,
  midi2OutputId: '',
  midiThruEnabled: false,
  midiThruOutputId: '',
  sysexDelayMs: 20,
  sysexTimeoutMs: 800,
  sysexRetries: 3,
  verifyAfterSend: true,
  autoQueryHardwareOnConnect: true,
  autoSyncOnConnect: 'off',
};

interface UseWebMidiOptions {
  onIncomingSysex?: (packet: Uint8Array) => void;
  onIncomingNote?: (channel: number, note: number, velocity: number) => void;
  onIncomingCC?: (channel: number, cc: number, value: number) => void;
  onTriggeredInput?: (padId: number, source: 'cc' | 'sysex') => void;
}

const MIDI_IN_STORAGE_KEY = 'megadrum_studio_midi_in_v1';
const MIDI_OUT_STORAGE_KEY = 'megadrum_studio_midi_out_v1';
const MIDI_IN_NAME_STORAGE_KEY = 'megadrum_studio_midi_in_name_v1';
const MIDI_OUT_NAME_STORAGE_KEY = 'megadrum_studio_midi_out_name_v1';
const MIDI_TRANSPORT_STORAGE_KEY = 'megadrum_studio_midi_transport_v1';

function loadSavedTransportOptions(): MidiTransportOptions {
  try {
    const raw = localStorage.getItem(MIDI_TRANSPORT_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_MIDI_TRANSPORT_OPTIONS };
    const parsed = JSON.parse(raw) as Partial<MidiTransportOptions>;
    const autoSync: AutoSyncOnConnectMode =
      parsed.autoSyncOnConnect === 'auto' ||
      parsed.autoSyncOnConnect === 'prompt' ||
      parsed.autoSyncOnConnect === 'off'
        ? parsed.autoSyncOnConnect
        : DEFAULT_MIDI_TRANSPORT_OPTIONS.autoSyncOnConnect;
    return {
      useSeparateMidi2In: Boolean(parsed.useSeparateMidi2In),
      midi2InputId: typeof parsed.midi2InputId === 'string' ? parsed.midi2InputId : '',
      midi2SysexOnly: Boolean(parsed.midi2SysexOnly),
      useSeparateMidi2Out: Boolean(parsed.useSeparateMidi2Out),
      midi2OutputId: typeof parsed.midi2OutputId === 'string' ? parsed.midi2OutputId : '',
      midiThruEnabled: Boolean(parsed.midiThruEnabled),
      midiThruOutputId: typeof parsed.midiThruOutputId === 'string' ? parsed.midiThruOutputId : '',
      sysexDelayMs:
        typeof parsed.sysexDelayMs === 'number' && Number.isFinite(parsed.sysexDelayMs)
          ? Math.max(0, Math.min(200, Math.round(parsed.sysexDelayMs)))
          : DEFAULT_MIDI_TRANSPORT_OPTIONS.sysexDelayMs,
      sysexTimeoutMs:
        typeof parsed.sysexTimeoutMs === 'number' && Number.isFinite(parsed.sysexTimeoutMs)
          ? Math.max(250, Math.min(5000, Math.round(parsed.sysexTimeoutMs)))
          : DEFAULT_MIDI_TRANSPORT_OPTIONS.sysexTimeoutMs,
      sysexRetries:
        typeof parsed.sysexRetries === 'number' && Number.isFinite(parsed.sysexRetries)
          ? Math.max(1, Math.min(5, Math.round(parsed.sysexRetries)))
          : DEFAULT_MIDI_TRANSPORT_OPTIONS.sysexRetries,
      verifyAfterSend:
        typeof parsed.verifyAfterSend === 'boolean'
          ? parsed.verifyAfterSend
          : DEFAULT_MIDI_TRANSPORT_OPTIONS.verifyAfterSend,
      autoQueryHardwareOnConnect:
        typeof parsed.autoQueryHardwareOnConnect === 'boolean'
          ? parsed.autoQueryHardwareOnConnect
          : DEFAULT_MIDI_TRANSPORT_OPTIONS.autoQueryHardwareOnConnect,
      autoSyncOnConnect: autoSync,
    };
  } catch {
    return { ...DEFAULT_MIDI_TRANSPORT_OPTIONS };
  }
}

export function useWebMidi(options: UseWebMidiOptions = {}) {
  const [supported, setSupported] = useState<boolean>(false);
  const [connected, setConnected] = useState<boolean>(false);
  const [hasMidiAccess, setHasMidiAccess] = useState<boolean>(false);
  const [sysexAllowed, setSysexAllowed] = useState<boolean>(false);
  const [connectionMessage, setConnectionMessage] = useState<string>(
    'Not connected — select ports or click Connect MIDI to detect MegaDrum'
  );
  const [permissionError, setPermissionError] = useState<string | null>(null);
  const [permissionState, setPermissionState] = useState<MidiPermissionState>('checking');
  const [permissionIssue, setPermissionIssue] = useState<MidiPermissionIssue>('none');
  const [permissionRequesting, setPermissionRequesting] = useState<boolean>(false);
  const [permissionAttemptCount, setPermissionAttemptCount] = useState<number>(0);
  const [isInIframe] = useState<boolean>(() => {
    try {
      return typeof window !== 'undefined' && window.self !== window.top;
    } catch {
      return true;
    }
  });
  const [isFirefox] = useState<boolean>(() => {
    if (typeof navigator === 'undefined') return false;
    return /firefox/i.test(navigator.userAgent);
  });
  const [inputs, setInputs] = useState<MidiPortInfo[]>([]);
  const [outputs, setOutputs] = useState<MidiPortInfo[]>([]);
  const [selectedInputId, setSelectedInputId] = useState<string>(() => {
    try {
      return localStorage.getItem(MIDI_IN_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [selectedOutputId, setSelectedOutputId] = useState<string>(() => {
    try {
      return localStorage.getItem(MIDI_OUT_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [lastUsedInputName, setLastUsedInputName] = useState<string>(() => {
    try {
      return localStorage.getItem(MIDI_IN_NAME_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [lastUsedOutputName, setLastUsedOutputName] = useState<string>(() => {
    try {
      return localStorage.getItem(MIDI_OUT_NAME_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [transportOptions, setTransportOptions] = useState<MidiTransportOptions>(() =>
    loadSavedTransportOptions()
  );
  const [midiLogs, setMidiLogs] = useState<MidiEventLog[]>([]);
  const [sysexStatus, setSysexStatus] = useState<SysexStatusState>({
    code: 'idle',
    message: 'Idle',
  });

  const accessRef = useRef<MIDIAccess | null>(null);
  const waitersRef = useRef<PendingWaiter[]>([]);
  const busyRef = useRef<boolean>(false);
  const selectedInputIdRef = useRef<string>(selectedInputId);
  selectedInputIdRef.current = selectedInputId;
  const selectedOutputIdRef = useRef<string>(selectedOutputId);
  selectedOutputIdRef.current = selectedOutputId;
  const lastUsedInputIdRef = useRef<string>(selectedInputId);
  const lastUsedOutputIdRef = useRef<string>(selectedOutputId);
  const lastUsedInputNameRef = useRef<string>(lastUsedInputName);
  lastUsedInputNameRef.current = lastUsedInputName;
  const lastUsedOutputNameRef = useRef<string>(lastUsedOutputName);
  lastUsedOutputNameRef.current = lastUsedOutputName;
  const transportOptionsRef = useRef<MidiTransportOptions>(transportOptions);
  transportOptionsRef.current = transportOptions;
  const callbacksRef = useRef(options);
  callbacksRef.current = options;
  const inFlightAccessRef = useRef<Promise<{
    access: MIDIAccess;
    hasSysex: boolean;
    nextInputs: MidiPortInfo[];
    nextOutputs: MidiPortInfo[];
    chosenIn: string;
    chosenOut: string;
  }> | null>(null);
  const hadGrantedAccessRef = useRef<boolean>(false);
  const addonRetryOnFocusRef = useRef<boolean>(false);
  const connectedRef = useRef<boolean>(false);
  connectedRef.current = connected;
  const sysexAllowedRef = useRef<boolean>(false);
  sysexAllowedRef.current = sysexAllowed;
  const firmwarePortModeRef = useRef<boolean>(false);

  const updateTransportOptions = useCallback((patch: Partial<MidiTransportOptions>) => {
    setTransportOptions((prev) => {
      const next: MidiTransportOptions = {
        ...prev,
        ...patch,
      };
      next.sysexDelayMs = Math.max(0, Math.min(200, Math.round(next.sysexDelayMs)));
      next.sysexTimeoutMs = Math.max(250, Math.min(5000, Math.round(next.sysexTimeoutMs)));
      next.sysexRetries = Math.max(1, Math.min(5, Math.round(next.sysexRetries)));
      transportOptionsRef.current = next;
      return next;
    });
  }, []);

  const resetTransportOptions = useCallback(() => {
    setTransportOptions((prev) => {
      const next: MidiTransportOptions = {
        ...DEFAULT_MIDI_TRANSPORT_OPTIONS,
        midi2InputId: prev.midi2InputId,
        midi2OutputId: prev.midi2OutputId,
        midiThruOutputId: prev.midiThruOutputId,
      };
      transportOptionsRef.current = next;
      return next;
    });
  }, []);

  useEffect(() => {
    if (!selectedInputId) return;
    lastUsedInputIdRef.current = selectedInputId;
    const matched = inputs.find((i) => i.id === selectedInputId);
    if (matched?.name) {
      lastUsedInputNameRef.current = matched.name;
      setLastUsedInputName(matched.name);
    }
    try {
      localStorage.setItem(MIDI_IN_STORAGE_KEY, selectedInputId);
      if (matched?.name) {
        localStorage.setItem(MIDI_IN_NAME_STORAGE_KEY, matched.name);
      }
    } catch {
      // Ignore storage errors
    }
  }, [inputs, selectedInputId]);

  useEffect(() => {
    if (!selectedOutputId) return;
    lastUsedOutputIdRef.current = selectedOutputId;
    const matched = outputs.find((o) => o.id === selectedOutputId);
    if (matched?.name) {
      lastUsedOutputNameRef.current = matched.name;
      setLastUsedOutputName(matched.name);
    }
    try {
      localStorage.setItem(MIDI_OUT_STORAGE_KEY, selectedOutputId);
      if (matched?.name) {
        localStorage.setItem(MIDI_OUT_NAME_STORAGE_KEY, matched.name);
      }
    } catch {
      // Ignore storage errors
    }
  }, [outputs, selectedOutputId]);

  useEffect(() => {
    try {
      localStorage.setItem(MIDI_TRANSPORT_STORAGE_KEY, JSON.stringify(transportOptions));
    } catch {
      // Ignore storage errors
    }
  }, [transportOptions]);

  const appendLog = useCallback((entry: Omit<MidiEventLog, 'id' | 'timestamp' | 'timestampMs'>) => {
    const now = new Date();
    const timestamp =
      now.toTimeString().slice(0, 8) + '.' + String(now.getMilliseconds()).padStart(3, '0');
    const timestampMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    setMidiLogs((prev) => [
      {
        ...entry,
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp,
        timestampMs,
      },
      ...prev.slice(0, 499),
    ]);
  }, []);

  const cancelAllWaiters = useCallback(() => {
    waitersRef.current.forEach((w) => {
      window.clearTimeout(w.timer);
      w.resolve(null);
    });
    waitersRef.current = [];
  }, []);

  const waitForPacket = useCallback(
    (matcher: (pkt: Uint8Array) => boolean, timeoutMs: number): Promise<Uint8Array | null> => {
      return new Promise((resolve) => {
        const waiter: PendingWaiter = {
          matcher,
          resolve: (pkt) => {
            waitersRef.current = waitersRef.current.filter((w) => w !== waiter);
            resolve(pkt);
          },
          timer: window.setTimeout(() => {
            waitersRef.current = waitersRef.current.filter((w) => w !== waiter);
            resolve(null);
          }, timeoutMs),
        };
        waitersRef.current.push(waiter);
      });
    },
    []
  );

  const invalidateMidiAccess = useCallback(
    (
      reasonMessage?: string,
      issue: MidiPermissionIssue = 'none',
      nextPermState?: MidiPermissionState
    ) => {
      cancelAllWaiters();
      busyRef.current = false;
      if (accessRef.current) {
        accessRef.current.onstatechange = null;
        accessRef.current.inputs.forEach((input) => {
          input.onmidimessage = null;
        });
        accessRef.current = null;
      }
      setHasMidiAccess(false);
      setSysexAllowed(false);
      setInputs([]);
      setOutputs([]);
      if (connectedRef.current) {
        setConnected(false);
      }
      if (nextPermState) {
        setPermissionState(nextPermState);
      }
      if (reasonMessage) {
        setPermissionError(reasonMessage);
        setPermissionIssue(issue);
        setSysexStatus({ code: 'error', message: reasonMessage });
      }
    },
    [cancelAllWaiters]
  );

  const queryMidiPermissionStatus = useCallback(async (): Promise<PermissionStatus | null> => {
    if (typeof navigator === 'undefined' || !navigator.permissions?.query) return null;
    try {
      return await navigator.permissions.query({
        name: 'midi' as PermissionName,
        sysex: true,
      } as PermissionDescriptor);
    } catch {
      try {
        return await navigator.permissions.query({
          name: 'midi' as PermissionName,
        } as PermissionDescriptor);
      } catch {
        return null;
      }
    }
  }, []);

  const formatMidiAccessError = useCallback(
    (err: unknown): { message: string; isAddonError: boolean; issue: MidiPermissionIssue } => {
      const rawMsg = err instanceof Error ? err.message : '';
      const rawName = err instanceof Error ? err.name : '';
      const lower = rawMsg.toLowerCase();
      const isAddonError =
        lower.includes('add-on') || lower.includes('addon') || lower.includes('site permission');

      if (isAddonError) {
        return {
          isAddonError: true,
          issue: 'addon_required',
          message: isInIframe
            ? 'WebMIDI requires a site permission add-on to activate, and Firefox cannot install it inside an embedded frame. Open this app in a standalone tab and allow the WebMIDI add-on prompt.'
            : 'WebMIDI requires a site permission add-on to activate. Click Request WebMIDI Permission and accept the browser prompt in the address bar.',
        };
      }
      if (
        rawName === 'NotFoundError' ||
        rawName === 'AbortError' ||
        rawName === 'InvalidStateError' ||
        lower.includes('not found') ||
        lower.includes('no midi') ||
        lower.includes('device')
      ) {
        return {
          isAddonError: false,
          issue: 'backend_error',
          message: rawMsg
            ? `MIDI initialization failed (${rawMsg}). Check that MegaDrum is powered on and connected via USB MIDI.`
            : 'No accessible MIDI devices or MIDI backend found. Connect MegaDrum via USB and try again.',
        };
      }
      if (
        rawName === 'NotAllowedError' ||
        rawName === 'SecurityError' ||
        lower.includes('denied') ||
        lower.includes('permission')
      ) {
        return {
          isAddonError: false,
          issue: 'denied',
          message: rawMsg ? `MIDI access failed: ${rawMsg}` : 'MIDI permission was denied by the browser.',
        };
      }
      if (rawMsg) {
        return {
          isAddonError: false,
          issue: 'backend_error',
          message: `MIDI access failed: ${rawMsg}`,
        };
      }
      return {
        isAddonError: false,
        issue: 'denied',
        message: 'MIDI permission denied or no MIDI devices accessible. Open in a standalone tab, allow MIDI access, and verify MegaDrum is connected.',
      };
    },
    [isInIframe]
  );

  const refreshPorts = useCallback((access: MIDIAccess) => {
    const nextInputs: MidiPortInfo[] = [];
    const nextOutputs: MidiPortInfo[] = [];
    access.inputs.forEach((input) => {
      nextInputs.push({
        id: input.id,
        name: input.name || 'MIDI Input',
        manufacturer: input.manufacturer || 'Generic',
      });
    });
    access.outputs.forEach((output) => {
      nextOutputs.push({
        id: output.id,
        name: output.name || 'MIDI Output',
        manufacturer: output.manufacturer || 'Generic',
      });
    });
    setInputs(nextInputs);
    setOutputs(nextOutputs);

    const pickPreferredPort = (
      ports: MidiPortInfo[],
      currentId: string,
      savedId: string,
      savedName: string
    ): MidiPortInfo | undefined => {
      if (currentId) {
        const byCurrentId = ports.find((p) => p.id === currentId);
        if (byCurrentId) return byCurrentId;
      }
      if (savedId) {
        const bySavedId = ports.find((p) => p.id === savedId);
        if (bySavedId) return bySavedId;
      }
      if (savedName) {
        const byExactName = ports.find((p) => p.name === savedName);
        if (byExactName) return byExactName;
        const lowerSaved = savedName.toLowerCase();
        const byCiName = ports.find((p) => p.name.toLowerCase() === lowerSaved);
        if (byCiName) return byCiName;
      }
      return ports.find((p) => p.name.toLowerCase().includes('megadrum')) || ports[0];
    };

    const pickedIn = pickPreferredPort(
      nextInputs,
      selectedInputIdRef.current,
      lastUsedInputIdRef.current,
      lastUsedInputNameRef.current
    );
    const chosenIn = pickedIn?.id || '';

    const pickedOut = pickPreferredPort(
      nextOutputs,
      selectedOutputIdRef.current,
      lastUsedOutputIdRef.current,
      lastUsedOutputNameRef.current
    );
    const chosenOut = pickedOut?.id || '';

    selectedInputIdRef.current = chosenIn;
    selectedOutputIdRef.current = chosenOut;
    if (pickedIn) {
      lastUsedInputIdRef.current = pickedIn.id;
      lastUsedInputNameRef.current = pickedIn.name;
      setLastUsedInputName(pickedIn.name);
      try {
        localStorage.setItem(MIDI_IN_STORAGE_KEY, pickedIn.id);
        localStorage.setItem(MIDI_IN_NAME_STORAGE_KEY, pickedIn.name);
      } catch {
        // Ignore storage errors
      }
    }
    if (pickedOut) {
      lastUsedOutputIdRef.current = pickedOut.id;
      lastUsedOutputNameRef.current = pickedOut.name;
      setLastUsedOutputName(pickedOut.name);
      try {
        localStorage.setItem(MIDI_OUT_STORAGE_KEY, pickedOut.id);
        localStorage.setItem(MIDI_OUT_NAME_STORAGE_KEY, pickedOut.name);
      } catch {
        // Ignore storage errors
      }
    }
    setSelectedInputId(chosenIn);
    setSelectedOutputId(chosenOut);

    // Keep or auto-suggest secondary MegaDrum MIDI2 input/output ports if available
    const curOpts = transportOptionsRef.current;
    let nextMidi2In = curOpts.midi2InputId;
    if (!nextMidi2In || !nextInputs.some((i) => i.id === nextMidi2In)) {
      const secondaryMegaDrumIn = nextInputs.find(
        (i) =>
          i.id !== chosenIn &&
          (i.name.toLowerCase().includes('megadrum') || i.name.toLowerCase().includes('midi2'))
      );
      nextMidi2In = secondaryMegaDrumIn?.id || '';
    }
    let nextMidi2Out = curOpts.midi2OutputId;
    if (!nextMidi2Out || !nextOutputs.some((o) => o.id === nextMidi2Out)) {
      const secondaryMegaDrumOut = nextOutputs.find(
        (o) =>
          o.id !== chosenOut &&
          (o.name.toLowerCase().includes('megadrum') || o.name.toLowerCase().includes('midi2'))
      );
      nextMidi2Out = secondaryMegaDrumOut?.id || '';
    }
    let nextThruOut = curOpts.midiThruOutputId;
    if (nextThruOut && !nextOutputs.some((o) => o.id === nextThruOut)) {
      nextThruOut = '';
    }
    if (
      nextMidi2In !== curOpts.midi2InputId ||
      nextMidi2Out !== curOpts.midi2OutputId ||
      nextThruOut !== curOpts.midiThruOutputId
    ) {
      setTransportOptions((prev) => ({
        ...prev,
        midi2InputId: nextMidi2In,
        midi2OutputId: nextMidi2Out,
        midiThruOutputId: nextThruOut,
      }));
    }

    return { nextInputs, nextOutputs, chosenIn, chosenOut };
  }, []);

  const requestAccessAndRefresh = useCallback(async () => {
    if (accessRef.current && sysexAllowedRef.current) {
      const permStatus = await queryMidiPermissionStatus();
      if (!permStatus || permStatus.state === 'granted') {
        const ports = refreshPorts(accessRef.current);
        return { access: accessRef.current, hasSysex: true, ...ports };
      }
      // Cached MIDIAccess is stale because permission was revoked
      invalidateMidiAccess();
    }

    if (inFlightAccessRef.current) {
      return inFlightAccessRef.current;
    }

    const requestPromise = (async () => {
      let access: MIDIAccess;
      let hasSysex = true;
      try {
        access = await navigator.requestMIDIAccess({ sysex: true });
      } catch (sysexErr) {
        const errMsg = sysexErr instanceof Error ? sysexErr.message.toLowerCase() : '';
        // In Firefox, WebMIDI requires a site permission add-on for all MIDI access;
        // don't overwrite/cancel the add-on prompt with a second { sysex: false } call.
        if (errMsg.includes('add-on') || errMsg.includes('addon') || errMsg.includes('site permission')) {
          throw sysexErr;
        }
        access = await navigator.requestMIDIAccess({ sysex: false });
        hasSysex = false;
      }

      accessRef.current = access;
      hadGrantedAccessRef.current = true;
      addonRetryOnFocusRef.current = false;
      setHasMidiAccess(true);
      setSysexAllowed(hasSysex);
      if (hasSysex) {
        setPermissionState('granted');
      }

      const ports = refreshPorts(access);
      access.onstatechange = () => refreshPorts(access);

      return { access, hasSysex, ...ports };
    })();

    inFlightAccessRef.current = requestPromise;
    try {
      return await requestPromise;
    } finally {
      if (inFlightAccessRef.current === requestPromise) {
        inFlightAccessRef.current = null;
      }
    }
  }, [invalidateMidiAccess, queryMidiPermissionStatus, refreshPorts]);

  const scanPorts = useCallback(
    async (opts: { userTriggered?: boolean } = {}): Promise<{ ok: boolean; message: string }> => {
      if (!('requestMIDIAccess' in navigator)) {
        const msg =
          'Web MIDI is not supported in this browser. Use Firefox 108+, Chrome, or Edge to connect MegaDrum.';
        setPermissionError(msg);
        setPermissionState('unsupported');
        setPermissionIssue('unsupported');
        return { ok: false, message: msg };
      }

      setPermissionRequesting(true);
      try {
        setPermissionError(null);
        setPermissionIssue('none');
        const { hasSysex, nextInputs, nextOutputs } = await requestAccessAndRefresh();
        if (!hasSysex) {
          const msg = 'MIDI ports scanned without SysEx permission. Grant SysEx access to sync MegaDrum.';
          setPermissionState('denied');
          setPermissionIssue('sysex_blocked');
          return { ok: false, message: msg };
        }
        setPermissionState('granted');
        setPermissionIssue('none');
        return {
          ok: true,
          message: `Found ${nextInputs.length} MIDI In and ${nextOutputs.length} MIDI Out ports.`,
        };
      } catch (err) {
        const formatted = formatMidiAccessError(err);
        if (formatted.isAddonError) {
          addonRetryOnFocusRef.current = true;
        }
        setPermissionError(formatted.message);
        setPermissionIssue(formatted.issue);
        setPermissionState((prev) => (prev === 'granted' ? 'prompt' : prev === 'checking' ? 'prompt' : prev));
        if (opts.userTriggered) {
          setPermissionAttemptCount((c) => c + 1);
        }
        return { ok: false, message: formatted.message };
      } finally {
        setPermissionRequesting(false);
      }
    },
    [formatMidiAccessError, requestAccessAndRefresh]
  );

  useEffect(() => {
    const isSupported = typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator;
    setSupported(isSupported);
    if (!isSupported) {
      setPermissionState('unsupported');
      setPermissionIssue('unsupported');
      return () => cancelAllWaiters();
    }

    let cancelled = false;
    let watchedStatus: PermissionStatus | null = null;

    const applyPromptStateOnLoad = () => {
      setPermissionState('prompt');
      setPermissionIssue(isFirefox ? 'addon_required' : 'prompt_required');
      setPermissionError(
        isFirefox
          ? isInIframe
            ? 'WebMIDI site permission add-on is not granted yet. Open this app in a standalone Firefox tab and grant WebMIDI permission before connecting.'
            : 'WebMIDI site permission add-on is not granted yet. Click Request WebMIDI Permission to activate WebMIDI before connecting.'
          : 'WebMIDI permission is not granted yet. Click Request WebMIDI Permission to allow MIDI devices (SysEx) before connecting.'
      );
    };

    const handlePermissionChange = () => {
      if (cancelled || !watchedStatus) return;

      if (watchedStatus.state === 'granted') {
        addonRetryOnFocusRef.current = false;
        setPermissionState('granted');
        void scanPorts();
        return;
      }

      if (watchedStatus.state === 'prompt') {
        const wasGranted = hadGrantedAccessRef.current || Boolean(accessRef.current);
        hadGrantedAccessRef.current = false;
        invalidateMidiAccess(
          wasGranted
            ? 'WebMIDI permissions were revoked. Click Request WebMIDI Permission to grant access again.'
            : undefined,
          isFirefox ? 'addon_required' : 'prompt_required',
          'prompt'
        );
        if (wasGranted && !isFirefox) {
          void scanPorts();
        }
        return;
      }

      if (watchedStatus.state === 'denied') {
        hadGrantedAccessRef.current = false;
        addonRetryOnFocusRef.current = false;
        invalidateMidiAccess(
          'WebMIDI permission was denied or revoked. Re-enable MIDI / WebMIDI site permission in your browser and click Request WebMIDI Permission.',
          isFirefox ? 'addon_required' : 'denied',
          'denied'
        );
      }
    };

    const handleFocusOrVisible = () => {
      if (cancelled || document.visibilityState === 'hidden') return;
      void (async () => {
        const status = await queryMidiPermissionStatus();
        if (cancelled) return;

        if (status) {
          if (status.state === 'granted' && (!accessRef.current || !sysexAllowedRef.current)) {
            setPermissionState('granted');
            void scanPorts();
            return;
          }
          if (status.state !== 'granted' && (accessRef.current || hadGrantedAccessRef.current)) {
            hadGrantedAccessRef.current = false;
            invalidateMidiAccess(
              'WebMIDI permissions were revoked. Click Request WebMIDI Permission to reactivate.',
              isFirefox ? 'addon_required' : status.state === 'denied' ? 'denied' : 'prompt_required',
              status.state
            );
            if (status.state === 'prompt' && !isFirefox) {
              void scanPorts();
            }
          }
        } else if (addonRetryOnFocusRef.current && !accessRef.current) {
          addonRetryOnFocusRef.current = false;
          void scanPorts();
        }
      })();
    };

    void (async () => {
      const status = await queryMidiPermissionStatus();
      if (cancelled) return;

      if (status) {
        watchedStatus = status;
        status.onchange = handlePermissionChange;
        setPermissionState(status.state);

        if (status.state === 'granted') {
          await scanPorts();
          return;
        }

        if (status.state === 'denied') {
          setPermissionIssue(isFirefox ? 'addon_required' : 'denied');
          setPermissionError(
            isFirefox
              ? 'WebMIDI site permission add-on is blocked or not active for this site.'
              : 'WebMIDI permission is currently blocked for this site.'
          );
          return;
        }

        // status.state === 'prompt':
        // In Firefox, calling requestMIDIAccess without a user gesture rejects immediately without
        // showing the Site Permission Add-on prompt — gate Connect MIDI and present the prompt button.
        if (isFirefox) {
          applyPromptStateOnLoad();
          return;
        }

        await scanPorts();
        return;
      }

      // Permissions API for 'midi' unavailable in this browser
      setPermissionState('unknown');
      if (isFirefox) {
        applyPromptStateOnLoad();
      } else {
        await scanPorts();
      }
    })();

    window.addEventListener('focus', handleFocusOrVisible);
    document.addEventListener('visibilitychange', handleFocusOrVisible);

    return () => {
      cancelled = true;
      if (watchedStatus) {
        watchedStatus.onchange = null;
      }
      window.removeEventListener('focus', handleFocusOrVisible);
      document.removeEventListener('visibilitychange', handleFocusOrVisible);
      cancelAllWaiters();
    };
  }, [cancelAllWaiters, invalidateMidiAccess, isFirefox, isInIframe, queryMidiPermissionStatus, scanPorts]);

  const midiPermissionGranted =
    supported &&
    permissionIssue === 'none' &&
    ((hasMidiAccess && sysexAllowed) || permissionState === 'granted');

  const connectionPhase: MidiConnectionPhase = (() => {
    if (!connected) return permissionError ? 'error' : 'disconnected';
    if (!sysexAllowed) return 'sysex_blocked';
    if (inputs.length === 0 && outputs.length === 0) return 'no_ports';
    if (!selectedInputId || !selectedOutputId) return 'partial';
    return 'connected';
  })();

  useEffect(() => {
    if (!connected) {
      if (permissionError) {
        setConnectionMessage(permissionError);
      } else {
        setConnectionMessage('Not connected — click Connect MIDI to detect MegaDrum');
      }
      return;
    }
    const inName = inputs.find((i) => i.id === selectedInputId)?.name;
    const outName = outputs.find((o) => o.id === selectedOutputId)?.name;

    if (!sysexAllowed) {
      setConnectionMessage(
        'Connected without SysEx permission — SysEx Get/Send blocked by browser. Grant SysEx access to sync MegaDrum.'
      );
    } else if (inputs.length === 0 && outputs.length === 0) {
      setConnectionMessage(
        'Web MIDI opened, but 0 MIDI devices were found. Connect MegaDrum USB cable and check browser permissions.'
      );
    } else if (!inName || !outName) {
      setConnectionMessage(
        `Select both MIDI In and MIDI Out ports (${inputs.length} In / ${outputs.length} Out available).`
      );
    } else {
      const extras: string[] = [];
      if (
        transportOptions.useSeparateMidi2In &&
        transportOptions.midi2InputId &&
        transportOptions.midi2InputId !== selectedInputId
      ) {
        const midi2Name = inputs.find((i) => i.id === transportOptions.midi2InputId)?.name;
        if (midi2Name) extras.push(`MIDI2 In "${midi2Name}"`);
      }
      if (
        transportOptions.useSeparateMidi2Out &&
        transportOptions.midi2OutputId &&
        transportOptions.midi2OutputId !== selectedOutputId
      ) {
        const midi2OutName = outputs.find((o) => o.id === transportOptions.midi2OutputId)?.name;
        if (midi2OutName) extras.push(`SysEx Out "${midi2OutName}"`);
      }
      if (
        transportOptions.midiThruEnabled &&
        transportOptions.midiThruOutputId &&
        transportOptions.midiThruOutputId !== selectedOutputId
      ) {
        const thruName = outputs.find((o) => o.id === transportOptions.midiThruOutputId)?.name;
        if (thruName) extras.push(`Thru → "${thruName}"`);
      }
      setConnectionMessage(
        `Connected: In "${inName}" · Out "${outName}"${extras.length > 0 ? ` · ${extras.join(' · ')}` : ''}`
      );
    }
  }, [
    connected,
    inputs,
    outputs,
    permissionError,
    selectedInputId,
    selectedOutputId,
    sysexAllowed,
    transportOptions.midi2InputId,
    transportOptions.midi2OutputId,
    transportOptions.midiThruEnabled,
    transportOptions.midiThruOutputId,
    transportOptions.useSeparateMidi2In,
    transportOptions.useSeparateMidi2Out,
  ]);

  const connect = useCallback(async (): Promise<{ ok: boolean; message: string }> => {
    if (!('requestMIDIAccess' in navigator)) {
      const msg =
        'Web MIDI is not supported in this browser. Use Firefox 108+, Chrome, or Edge to connect MegaDrum.';
      setPermissionError(msg);
      setPermissionIssue('unsupported');
      setConnected(false);
      setSysexAllowed(false);
      setSysexStatus({ code: 'error', message: msg });
      return { ok: false, message: msg };
    }

    setPermissionRequesting(true);
    try {
      setPermissionError(null);
      setPermissionIssue('none');
      const { hasSysex, nextInputs, nextOutputs, chosenIn, chosenOut } =
        await requestAccessAndRefresh();

      firmwarePortModeRef.current = false;
      setConnected(true);

      let resultMsg = '';
      if (!hasSysex) {
        resultMsg =
          'MIDI connected WITHOUT SysEx permission. Reload or open in a standalone tab and allow SysEx to sync MegaDrum.';
        setPermissionError(resultMsg);
        setPermissionIssue('sysex_blocked');
        setSysexStatus({ code: 'error', message: resultMsg });
      } else if (nextInputs.length === 0 && nextOutputs.length === 0) {
        resultMsg =
          'Web MIDI enabled, but no MIDI ports were found. Connect your MegaDrum USB cable and try again.';
        setSysexStatus({ code: 'midi_not_open', message: resultMsg });
      } else {
        const activeIn = nextInputs.find((i) => i.id === chosenIn) || nextInputs[0];
        const activeOut = nextOutputs.find((o) => o.id === chosenOut) || nextOutputs[0];
        resultMsg = `MIDI Connected (${activeIn?.name || 'No In'} / ${activeOut?.name || 'No Out'})`;
        setSysexStatus({ code: 'ok', message: resultMsg });
      }

      appendLog({
        direction: 'in',
        type: hasSysex ? 'system' : 'error',
        summary: resultMsg,
        rawHex: '--',
      });

      return { ok: hasSysex && nextInputs.length > 0 && nextOutputs.length > 0, message: resultMsg };
    } catch (err) {
      const formatted = formatMidiAccessError(err);
      if (formatted.isAddonError) {
        addonRetryOnFocusRef.current = true;
      }
      setPermissionError(formatted.message);
      setPermissionIssue(formatted.issue);
      setPermissionAttemptCount((c) => c + 1);
      setConnected(false);
      setSysexAllowed(false);
      setSysexStatus({ code: 'error', message: formatted.message });
      appendLog({
        direction: 'in',
        type: 'error',
        summary: formatted.message,
        rawHex: '--',
      });
      return { ok: false, message: formatted.message };
    } finally {
      setPermissionRequesting(false);
    }
  }, [appendLog, formatMidiAccessError, requestAccessAndRefresh]);

  const disconnect = useCallback(() => {
    cancelAllWaiters();
    busyRef.current = false;
    connectedRef.current = false;
    firmwarePortModeRef.current = false;
    if (accessRef.current) {
      accessRef.current.inputs.forEach((input) => {
        input.onmidimessage = null;
      });
    }
    setConnected(false);
    setPermissionError(null);
    setSysexStatus({ code: 'idle', message: 'Disconnected' });
  }, [cancelAllWaiters]);

  const attachInputHandlers = useCallback(
    (access: MIDIAccess, primaryInputId: string, opts: MidiTransportOptions) => {
      const midi2Active =
        !firmwarePortModeRef.current &&
        opts.useSeparateMidi2In &&
        Boolean(opts.midi2InputId) &&
        opts.midi2InputId !== primaryInputId &&
        access.inputs.has(opts.midi2InputId);

      const buildInputHandler =
        (portRole: 'primary' | 'midi2') => (ev: MIDIMessageEvent) => {
          const data = ev.data;
          if (!data || data.length === 0) return;
          const curOpts = transportOptionsRef.current;

          if (data[0] === SYSEX_START) {
            // If separate MIDI2 is dedicated to SysEx, ignore SysEx arriving on Primary when MIDI2 is open
            if (portRole === 'primary' && midi2Active && curOpts.midi2SysexOnly) {
              return;
            }
            const packets = splitSysexStream(data);
            packets.forEach((pkt) => {
              const cmdName =
                pkt.length >= 4 && pkt[1] === MD_SYSEX
                  ? MD_SYSEX_NAMES[pkt[3]] || `Cmd 0x${pkt[3].toString(16)}`
                  : 'Bootloader/SysEx';
              appendLog({
                direction: 'in',
                type: 'sysex',
                byteLength: pkt.length,
                summary: `SysEx In${portRole === 'midi2' ? ' [MIDI2]' : ''}: ${cmdName} (${pkt.length}B)`,
                rawHex: formatBytesHex(pkt),
              });

              // Notify any waiting SysEx transaction first
              for (const waiter of [...waitersRef.current]) {
                if (waiter.matcher(pkt)) {
                  window.clearTimeout(waiter.timer);
                  waiter.resolve(pkt);
                  break;
                }
              }

              callbacksRef.current.onIncomingSysex?.(pkt);
            });
            return;
          }

          // If separate MIDI2 is dedicated to SysEx only, ignore performance messages on MIDI2
          if (portRole === 'midi2' && curOpts.midi2SysexOnly) {
            return;
          }

          // Low-latency software MIDI Thru forwarding (excludes SysEx & guards against Out loopback)
          const activeSysexOutId =
            curOpts.useSeparateMidi2Out && curOpts.midi2OutputId
              ? curOpts.midi2OutputId
              : selectedOutputIdRef.current;
          if (
            curOpts.midiThruEnabled &&
            curOpts.midiThruOutputId &&
            curOpts.midiThruOutputId !== selectedOutputIdRef.current &&
            curOpts.midiThruOutputId !== activeSysexOutId
          ) {
            const thruPort = access.outputs.get(curOpts.midiThruOutputId);
            if (thruPort) {
              try {
                thruPort.send(data);
              } catch {
                // Ignore transient thru send errors during hot-unplug
              }
            }
          }

          const status = data[0] & 0xf0;
          const channel = (data[0] & 0x0f) + 1;
          const d1 = data[1] ?? 0;
          const d2 = data[2] ?? 0;
          const portSuffix = portRole === 'midi2' ? ' [MIDI2]' : '';

          if (status === 0x90 && d2 > 0) {
            appendLog({
              direction: 'in',
              type: 'note',
              channel,
              note: d1,
              velocity: d2,
              byteLength: data.length,
              summary: `Note On #${d1} (vel ${d2})${portSuffix}`,
              rawHex: formatBytesHex(data),
            });
            callbacksRef.current.onIncomingNote?.(channel, d1, d2);
          } else if (status === 0x80 || (status === 0x90 && d2 === 0)) {
            appendLog({
              direction: 'in',
              type: 'note_off',
              channel,
              note: d1,
              velocity: d2,
              byteLength: data.length,
              summary: `Note Off #${d1}${portSuffix}`,
              rawHex: formatBytesHex(data),
            });
          } else if (status === 0xb0) {
            const isTriggeredInCc = d1 === MD_CC_TRIGGERED_IN && d2 <= 55;
            const triggeredPadId = d2 === 0 ? 1 : d2;
            appendLog({
              direction: 'in',
              type: 'cc',
              channel,
              cc: d1,
              ccValue: d2,
              byteLength: data.length,
              summary: isTriggeredInCc
                ? `Triggered Input #${triggeredPadId} (CC #${d1} = ${d2})${portSuffix}`
                : `CC #${d1} = ${d2}${portSuffix}`,
              rawHex: formatBytesHex(data),
            });
            if (isTriggeredInCc) {
              callbacksRef.current.onTriggeredInput?.(triggeredPadId, 'cc');
            }
            callbacksRef.current.onIncomingCC?.(channel, d1, d2);
          } else if (status === 0xa0) {
            appendLog({
              direction: 'in',
              type: 'aftertouch',
              channel,
              note: d1,
              velocity: d2,
              byteLength: data.length,
              summary:
                d2 > 0
                  ? `Choke / PolyAT #${d1} (pressure ${d2})${portSuffix}`
                  : `Choke Release #${d1}${portSuffix}`,
              rawHex: formatBytesHex(data),
            });
          } else if (status === 0xd0) {
            appendLog({
              direction: 'in',
              type: 'aftertouch',
              channel,
              velocity: d1,
              byteLength: data.length,
              summary: `Channel Pressure (${d1})${portSuffix}`,
              rawHex: formatBytesHex(data),
            });
          } else if (status === 0xc0) {
            appendLog({
              direction: 'in',
              type: 'program',
              channel,
              program: d1,
              byteLength: data.length,
              summary: `Program Change #${d1}${portSuffix}`,
              rawHex: formatBytesHex(data),
            });
          }
        };

      access.inputs.forEach((input) => {
        if (input.id === primaryInputId) {
          input.onmidimessage = buildInputHandler('primary');
        } else if (midi2Active && input.id === opts.midi2InputId) {
          input.onmidimessage = buildInputHandler('midi2');
        } else {
          input.onmidimessage = null;
        }
      });
    },
    [appendLog]
  );

  // Open preselected MIDI In/Out ports directly for unconnected firmware upgrade / recovery
  // (MDMFX behavior: opens preselected ports without running Version/MCU SysEx identification)
  const openPreselectedPortsForFirmware = useCallback(async (): Promise<{
    ok: boolean;
    message: string;
    inName?: string;
    outName?: string;
  }> => {
    if (!('requestMIDIAccess' in navigator)) {
      const msg =
        'Web MIDI is not supported in this browser. Use Firefox 108+, Chrome, or Edge to upgrade MegaDrum firmware.';
      setPermissionError(msg);
      setPermissionIssue('unsupported');
      return { ok: false, message: msg };
    }

    setPermissionRequesting(true);
    try {
      setPermissionError(null);
      setPermissionIssue('none');
      const { access, hasSysex, nextInputs, nextOutputs, chosenIn, chosenOut } =
        await requestAccessAndRefresh();

      if (!hasSysex) {
        const msg =
          'MIDI ports opened WITHOUT SysEx permission. Open in a standalone tab and allow SysEx access to upgrade firmware.';
        setPermissionError(msg);
        setPermissionIssue('sysex_blocked');
        setSysexStatus({ code: 'error', message: msg });
        return { ok: false, message: msg };
      }

      if (nextInputs.length === 0 || nextOutputs.length === 0 || !chosenIn || !chosenOut) {
        const msg =
          'No MIDI ports found. Power on MegaDrum in bootloader/recovery mode, connect USB MIDI, and click Start again.';
        setSysexStatus({ code: 'midi_not_open', message: msg });
        return { ok: false, message: msg };
      }

      const inPort = access.inputs.get(chosenIn);
      const outPort = access.outputs.get(chosenOut);
      if (!inPort || !outPort) {
        const msg =
          'Preselected MIDI Input/Output ports could not be opened. Check USB connection or select ports before starting.';
        setSysexStatus({ code: 'midi_not_open', message: msg });
        return { ok: false, message: msg };
      }

      try {
        await inPort.open();
        await outPort.open();
      } catch {
        // Browsers may implicitly open ports on send / onmidimessage
      }

      // Update live refs & attach listeners synchronously so frame 1 ACK is never missed
      firmwarePortModeRef.current = true;
      connectedRef.current = true;
      sysexAllowedRef.current = true;
      selectedInputIdRef.current = chosenIn;
      selectedOutputIdRef.current = chosenOut;
      attachInputHandlers(access, chosenIn, transportOptionsRef.current);
      setConnected(true);

      const inName = inPort.name || 'MIDI Input';
      const outName = outPort.name || 'MIDI Output';
      const okMsg = `Opened preselected MIDI ports for firmware upgrade (${inName} / ${outName})`;
      setSysexStatus({ code: 'working', message: okMsg });
      appendLog({
        direction: 'in',
        type: 'system',
        summary: okMsg,
        rawHex: '--',
      });
      return { ok: true, message: okMsg, inName, outName };
    } catch (err) {
      const formatted = formatMidiAccessError(err);
      if (formatted.isAddonError) {
        addonRetryOnFocusRef.current = true;
      }
      setPermissionError(formatted.message);
      setPermissionIssue(formatted.issue);
      setPermissionAttemptCount((c) => c + 1);
      setSysexStatus({ code: 'error', message: formatted.message });
      appendLog({
        direction: 'in',
        type: 'error',
        summary: formatted.message,
        rawHex: '--',
      });
      return { ok: false, message: formatted.message };
    } finally {
      setPermissionRequesting(false);
    }
  }, [appendLog, attachInputHandlers, formatMidiAccessError, requestAccessAndRefresh]);

  useEffect(() => {
    const access = accessRef.current;
    if (!access || !connected) return;
    attachInputHandlers(access, selectedInputId, transportOptions);
  }, [
    attachInputHandlers,
    connected,
    selectedInputId,
    transportOptions,
  ]);

  const sendRawSysex = useCallback(
    (
      packet: Uint8Array,
      label?: string,
      opts?: { forcePrimaryPort?: boolean }
    ): { sent: boolean; error?: string } => {
      const access = accessRef.current;
      if (!access || !connectedRef.current) {
        return {
          sent: false,
          error: 'MIDI is not open. Click Connect MIDI and select your MegaDrum ports.',
        };
      }
      if (!sysexAllowedRef.current) {
        return {
          sent: false,
          error: 'SysEx permission is disabled in this browser context.',
        };
      }
      const curOpts = transportOptionsRef.current;
      const activeInId = selectedInputIdRef.current;
      const activeOutId = selectedOutputIdRef.current;
      const forcePrimary = Boolean(opts?.forcePrimaryPort || firmwarePortModeRef.current);
      const useMidi2Out =
        !forcePrimary &&
        curOpts.useSeparateMidi2Out &&
        Boolean(curOpts.midi2OutputId) &&
        access.outputs.has(curOpts.midi2OutputId);
      const effectiveOutId = useMidi2Out ? curOpts.midi2OutputId : activeOutId;
      const outPort = access.outputs.get(effectiveOutId);
      const inPort =
        access.inputs.get(activeInId) ||
        (!forcePrimary && curOpts.useSeparateMidi2In && curOpts.midi2InputId
          ? access.inputs.get(curOpts.midi2InputId)
          : undefined);
      if (!outPort || !inPort) {
        return {
          sent: false,
          error: 'Select both a valid MIDI Input and MIDI Output port before sending SysEx.',
        };
      }

      try {
        outPort.send(packet);
        const portTag = useMidi2Out ? ' [MIDI2]' : '';
        appendLog({
          direction: 'out',
          type: 'sysex',
          byteLength: packet.length,
          summary: label
            ? `${label}${portTag} (${packet.length}B)`
            : `SysEx Out${portTag} (${packet.length}B)`,
          rawHex: formatBytesHex(packet),
        });
        return { sent: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to send SysEx message';
        appendLog({
          direction: 'out',
          type: 'error',
          summary: `Send error (${label || 'SysEx'}): ${msg}`,
          rawHex: formatBytesHex(packet.slice(0, 16)),
        });
        return { sent: false, error: msg };
      }
    },
    [appendLog]
  );

  // Sequential queued SysEx transaction runner with retries, configurable delay & clear timeout detection
  const runSysexQueue = useCallback(
    async (
      tasks: SysexTaskItem[],
      options: {
        maxRetries?: number;
        timeoutMs?: number;
        delayMs?: number;
        verifyAfterSend?: boolean;
        abortOnFirstTimeout?: boolean;
        keepWorkingOnComplete?: boolean;
      } = {}
    ): Promise<SysexBatchResult> => {
      const transport = transportOptionsRef.current;
      const maxRetries = options.maxRetries ?? transport.sysexRetries;
      const timeoutMs = options.timeoutMs ?? transport.sysexTimeoutMs;
      const delayMs = options.delayMs ?? transport.sysexDelayMs;
      const verifyAfterSend = options.verifyAfterSend ?? transport.verifyAfterSend;
      const abortOnFirstTimeout = options.abortOnFirstTimeout ?? true;

      if (!connected || !accessRef.current) {
        const msg = 'MIDI ports are NOT open. Click Connect MIDI and select your MegaDrum In/Out ports.';
        setSysexStatus({ code: 'midi_not_open', message: msg });
        appendLog({ direction: 'out', type: 'error', summary: msg, rawHex: '--' });
        return { ok: false, reason: 'midi_not_open', completed: 0, total: tasks.length, responses: [] };
      }
      if (!sysexAllowed) {
        const msg = 'Browser blocked Web MIDI SysEx access. Reconnect with SysEx enabled in a standalone tab.';
        setSysexStatus({ code: 'error', message: msg });
        return { ok: false, reason: 'midi_not_open', completed: 0, total: tasks.length, responses: [] };
      }
      if (!selectedInputId || !selectedOutputId) {
        const msg = 'Select both MIDI Input and MIDI Output ports to communicate with MegaDrum.';
        setSysexStatus({ code: 'midi_not_open', message: msg });
        return { ok: false, reason: 'midi_not_open', completed: 0, total: tasks.length, responses: [] };
      }

      busyRef.current = true;
      const responses: Uint8Array[] = [];
      let completed = 0;

      setSysexStatus({
        code: 'working',
        message: `SysEx Working (0/${tasks.length})...`,
        completed: 0,
        total: tasks.length,
      });

      for (let tIdx = 0; tIdx < tasks.length; tIdx++) {
        const task = tasks[tIdx];
        if (!busyRef.current) {
          return {
            ok: false,
            reason: 'cancelled',
            completed,
            total: tasks.length,
            responses,
          };
        }

        const shouldFireWithoutReply =
          task.kind === 'fire_and_forget' || (task.kind === 'send' && !verifyAfterSend);

        if (shouldFireWithoutReply) {
          const res = sendRawSysex(task.packet, task.label);
          if (!res.sent) {
            busyRef.current = false;
            setSysexStatus({ code: 'midi_not_open', message: res.error || 'MIDI send failed' });
            return {
              ok: false,
              reason: 'midi_not_open',
              completed,
              total: tasks.length,
              failedLabel: task.label,
              responses,
            };
          }
          completed++;
          setSysexStatus({
            code: 'working',
            message: `${task.label} (${completed}/${tasks.length})`,
            completed,
            total: tasks.length,
          });
          const postWait = Math.max(delayMs, task.kind === 'fire_and_forget' ? 40 : 12);
          if (postWait > 0) {
            await new Promise((r) => window.setTimeout(r, postWait));
          }
          continue;
        }

        let gotReply: Uint8Array | null = null;

        for (let attempt = 0; attempt < maxRetries; attempt++) {
          const waitPromise = waitForPacket((pkt) => {
            if (pkt.length < 5 || pkt[0] !== SYSEX_START || pkt[1] !== MD_SYSEX) return false;
            if (pkt[3] !== task.expectedCmd) return false;
            if (task.expectedId !== undefined && pkt[4] !== (task.expectedId & 0x7f)) return false;
            return true;
          }, timeoutMs);

          const sendRes = sendRawSysex(
            task.packet,
            attempt === 0 ? task.label : `${task.label} (Retry ${attempt})`
          );
          if (!sendRes.sent) {
            busyRef.current = false;
            const errMsg = sendRes.error || 'MIDI port write failed';
            setSysexStatus({ code: 'midi_not_open', message: errMsg });
            return {
              ok: false,
              reason: 'midi_not_open',
              completed,
              total: tasks.length,
              failedLabel: task.label,
              responses,
            };
          }

          if (task.kind === 'send' && task.verifyRequest) {
            await new Promise((r) =>
              window.setTimeout(r, Math.max(delayMs, 12, Math.round(task.packet.length / 4)))
            );
            sendRawSysex(task.verifyRequest, `Verify ${task.label}`);
          }

          gotReply = await waitPromise;
          if (gotReply) break;
        }

        if (!gotReply) {
          const timeoutMsg = `Timeout: No SysEx response from MegaDrum for "${task.label}". Check MIDI In/Out ports, USB cable, and Chain ID.`;
          appendLog({
            direction: 'in',
            type: 'error',
            summary: timeoutMsg,
            rawHex: '--',
          });
          if (abortOnFirstTimeout) {
            busyRef.current = false;
            setSysexStatus({
              code: 'timeout',
              message: timeoutMsg,
              completed,
              total: tasks.length,
            });
            return {
              ok: false,
              reason: 'timeout',
              completed,
              total: tasks.length,
              failedLabel: task.label,
              responses,
            };
          }
        } else {
          responses.push(gotReply);
        }

        completed++;
        setSysexStatus({
          code: 'working',
          message: `Synced ${task.label} (${completed}/${tasks.length})`,
          completed,
          total: tasks.length,
        });

        if (delayMs > 0 && tIdx < tasks.length - 1) {
          await new Promise((r) => window.setTimeout(r, delayMs));
        }
      }

      busyRef.current = false;
      if (!options.keepWorkingOnComplete) {
        const doneMsg =
          tasks.length === 1
            ? `Sysex OK: ${tasks[0].label}`
            : `Sysex OK: Completed ${completed}/${tasks.length} packets`;
        setSysexStatus({ code: 'ok', message: doneMsg, completed, total: tasks.length });
      }

      return { ok: true, completed, total: tasks.length, responses };
    },
    [appendLog, connected, selectedInputId, selectedOutputId, sendRawSysex, sysexAllowed, waitForPacket]
  );

  // Firmware frame transfer waiting for MegaDrum bootloader ACK (0x11 OK / 0x22 CRC / 0x23 Read)
  const sendFirmwareFrameWithAck = useCallback(
    async (
      packet: Uint8Array,
      label: string,
      timeoutMs = 1500
    ): Promise<'ok' | 'crc' | 'read' | 'timeout' | 'midi_not_open'> => {
      const waitPromise = waitForPacket((pkt) => {
        // Bootloader reply is F0 <hi> <lo> F7 (or >=3 bytes) without MD_SYSEX header
        return pkt.length >= 3 && pkt[0] === SYSEX_START && pkt[pkt.length - 1] === SYSEX_END;
      }, timeoutMs);

      const sendRes = sendRawSysex(packet, label, { forcePrimaryPort: true });
      if (!sendRes.sent) {
        return 'midi_not_open';
      }

      const reply = await waitPromise;
      if (!reply) return 'timeout';
      if (reply.length >= 3) {
        const status = ((reply[1] & 0x0f) << 4) | (reply[2] & 0x0f);
        if (status === FW_ERROR.OK) return 'ok';
        if (status === FW_ERROR.CRC) return 'crc';
        if (status === FW_ERROR.READ) return 'read';
      }
      return 'read';
    },
    [sendRawSysex, waitForPacket]
  );

  const sendSysex = useCallback(
    (packet: Uint8Array, label?: string) => {
      const res = sendRawSysex(packet, label);
      if (!res.sent && res.error) {
        setSysexStatus({ code: 'midi_not_open', message: res.error });
      }
      return res.sent;
    },
    [sendRawSysex]
  );

  const logSimulatedEvent = useCallback(
    (entry: Omit<MidiEventLog, 'id' | 'timestamp' | 'timestampMs'>) => {
      appendLog(entry);
    },
    [appendLog]
  );

  const clearLogs = useCallback(() => setMidiLogs([]), []);
  const clearSysexStatus = useCallback(() => {
    setPermissionError(null);
    setPermissionIssue('none');
    setSysexStatus({ code: 'idle', message: 'Idle' });
  }, []);

  return {
    supported,
    connected,
    hasMidiAccess,
    sysexAllowed,
    midiPermissionGranted,
    permissionState,
    connectionPhase,
    connectionMessage,
    permissionError,
    permissionIssue,
    permissionRequesting,
    permissionAttemptCount,
    isInIframe,
    isFirefox,
    inputs,
    outputs,
    selectedInputId,
    setSelectedInputId,
    selectedOutputId,
    setSelectedOutputId,
    lastUsedInputName,
    lastUsedOutputName,
    transportOptions,
    updateTransportOptions,
    resetTransportOptions,
    midiLogs,
    sysexStatus,
    setSysexStatus,
    clearSysexStatus,
    scanPorts,
    connect,
    disconnect,
    openPreselectedPortsForFirmware,
    sendSysex,
    runSysexQueue,
    sendFirmwareFrameWithAck,
    logSimulatedEvent,
    clearLogs,
  };
}
