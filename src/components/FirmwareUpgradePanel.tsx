import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Download,
  FileCode2,
  Play,
  SlidersHorizontal,
  Square,
  Upload,
} from 'lucide-react';
import { MD_MCU_TYPES } from '../types/megadrum';
import {
  buildBootloaderEnterPacket,
  decodeMegaDrumBinBuffer,
  FirmwareMetadata,
  MCU_TARGETS,
  MegaDrumMcuId,
  parseFirmwareFilename,
} from '../utils/sysex';

interface FirmwareUpgradePanelProps {
  midiConnected: boolean;
  preselectedInputName: string;
  preselectedOutputName: string;
  chainId: number;
  mcuTypeId: number;
  configuredInputs: number;
  currentVersion: string;
  onQueryHardware: () => void;
  onOpenMidiOptions?: () => void;
  onOpenPreselectedPortsForFirmware: () => Promise<{
    ok: boolean;
    message: string;
    inName?: string;
    outName?: string;
  }>;
  onCloseTemporaryMidiPorts: () => void;
  onSendBootloaderEnter: (packet: Uint8Array, label: string) => boolean;
  onSendFirmwareFrameWithAck: (
    packet: Uint8Array,
    label: string,
    timeoutMs?: number
  ) => Promise<'ok' | 'crc' | 'read' | 'timeout' | 'midi_not_open'>;
  onBackupMds: () => void;
  onNotice: (msg: string) => void;
}

type FlashStage =
  | 'idle'
  | 'opening_midi'
  | 'bootloader'
  | 'flashing'
  | 'completed'
  | 'aborted'
  | 'error';

type InstructionTab = 'recovery' | 'arm_connected';

export const FirmwareUpgradePanel: React.FC<FirmwareUpgradePanelProps> = ({
  midiConnected,
  preselectedInputName,
  preselectedOutputName,
  chainId,
  mcuTypeId,
  configuredInputs,
  currentVersion,
  onQueryHardware,
  onOpenMidiOptions,
  onOpenPreselectedPortsForFirmware,
  onCloseTemporaryMidiPorts,
  onSendBootloaderEnter,
  onSendFirmwareFrameWithAck,
  onBackupMds,
  onNotice,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<boolean>(false);

  const [targetMcu, setTargetMcu] = useState<MegaDrumMcuId>('STM32f');
  const [firmwareBytes, setFirmwareBytes] = useState<Uint8Array | null>(null);
  const [frames, setFrames] = useState<Uint8Array[]>([]);
  const [metadata, setMetadata] = useState<FirmwareMetadata | null>(null);
  const [backedUp, setBackedUp] = useState<boolean>(false);
  const [stage, setStage] = useState<FlashStage>('idle');
  const [statusMessage, setStatusMessage] = useState<string>('Ready');
  const [progressIdx, setProgressIdx] = useState<number>(0);
  const [totalBlocks, setTotalBlocks] = useState<number>(0);

  const selectedMcuInfo = MCU_TARGETS.find((m) => m.id === targetMcu) || MCU_TARGETS[0];
  const isAvr = selectedMcuInfo.arch === 'AVR';
  const isRecoveryOrManual = !midiConnected || isAvr;
  const detectedMcuName = MD_MCU_TYPES[mcuTypeId] || `Unknown (${mcuTypeId})`;

  const [instructionTab, setInstructionTab] = useState<InstructionTab>(() =>
    isRecoveryOrManual ? 'recovery' : 'arm_connected'
  );

  // Keep instruction view automatically aligned with connection / MCU mode
  useEffect(() => {
    setInstructionTab(isRecoveryOrManual ? 'recovery' : 'arm_connected');
  }, [isRecoveryOrManual]);

  const isRunning =
    stage === 'opening_midi' || stage === 'bootloader' || stage === 'flashing';

  const handleLoadFirmware = async (file: File) => {
    if (!file.name.toLowerCase().endsWith('.bin')) {
      onNotice(
        'Unsupported firmware format. MegaDrum firmware upgrade accepts only encrypted *.bin files.'
      );
      return;
    }
    const buf = new Uint8Array(await file.arrayBuffer());
    if (buf.length < 256) {
      onNotice(
        'Selected .bin file is too small to be a valid encrypted MegaDrum firmware image.'
      );
      return;
    }
    const decoded = decodeMegaDrumBinBuffer(buf);
    const meta = parseFirmwareFilename(file.name, buf);
    setFirmwareBytes(buf);
    setFrames(decoded.frames);
    setMetadata(meta);
    if (meta.mcu !== 'Unknown') {
      setTargetMcu(meta.mcu);
    }
    setStage('idle');
    setProgressIdx(0);
    setTotalBlocks(decoded.frames.length);
    setStatusMessage(
      `Loaded ${file.name} (${decoded.frames.length} ${
        meta.isAsciiHex ? 'ASCII-hex' : 'binary'
      } SysEx frames)`
    );
    onNotice(`Loaded encrypted firmware image: ${file.name} (${decoded.frames.length} frames)`);
  };

  const handleStartFlash = async (dryRunOnly: boolean) => {
    if (!firmwareBytes || !metadata || frames.length === 0) return;

    abortRef.current = false;
    setTotalBlocks(frames.length);
    setProgressIdx(0);

    const wasConnected = midiConnected;
    // Match MDMFX: only send 0x0B bootloader reboot SysEx when already connected to an ARM MegaDrum.
    // When NOT connected (unconnected upgrade / recovery mode) or on ATmega, skip bootloader reboot SysEx.
    const shouldSendBootloaderReboot = wasConnected && !isAvr;
    let openedTemporarily = false;

    if (!dryRunOnly && !wasConnected) {
      setStage('opening_midi');
      setStatusMessage('Opening preselected MIDI In/Out ports...');
      const openRes = await onOpenPreselectedPortsForFirmware();
      if (abortRef.current) {
        if (openRes.ok) {
          onCloseTemporaryMidiPorts();
        }
        setStage('aborted');
        setStatusMessage('Aborted while opening MIDI ports.');
        return;
      }
      if (!openRes.ok) {
        setStage('error');
        setStatusMessage(openRes.message);
        onNotice(openRes.message);
        return;
      }
      openedTemporarily = true;
      setStatusMessage(
        `Opened ${openRes.inName} / ${openRes.outName} — starting direct bootloader transfer...`
      );
    }

    try {
      // Step 1: Enter Bootloader (only for connected ARM MegaDrum: 21-byte 0x0B magic sequence + ~4s wait)
      if (shouldSendBootloaderReboot) {
        setStage('bootloader');
        setStatusMessage(
          dryRunOnly
            ? 'Sending ARM bootloader entry SysEx (Offline Dry-Run)...'
            : 'Entering MegaDrum ARM bootloader (waiting 4s for reboot)...'
        );
        const bootPkt = buildBootloaderEnterPacket(chainId);
        if (!dryRunOnly) {
          const sent = onSendBootloaderEnter(
            bootPkt,
            `Enter ARM Bootloader (Chain ${chainId})`
          );
          if (!sent) {
            setStage('error');
            setStatusMessage('Failed to send bootloader entry packet — MIDI port closed.');
            return;
          }
        }
        const waitSteps = dryRunOnly ? 3 : 40; // 300ms dry-run, 4000ms live hardware
        for (let s = 0; s < waitSteps; s++) {
          if (abortRef.current) {
            setStage('aborted');
            setStatusMessage('Aborted during bootloader entry.');
            return;
          }
          await new Promise((r) => window.setTimeout(r, 100));
        }
      }

      // Step 2: Stream framed SysEx blocks with MDMFX ACK (0x11 OK / 0x22 CRC / 0x23 Read)
      setStage('flashing');

      for (let i = 0; i < frames.length; i++) {
        if (abortRef.current) {
          setStage('aborted');
          setStatusMessage(`Aborted at frame ${i} / ${frames.length}`);
          onNotice('Firmware transfer aborted by user.');
          return;
        }

        const label = `FW Frame ${i + 1}/${frames.length}`;
        setStatusMessage(`Streaming ${label}...`);

        if (dryRunOnly) {
          setProgressIdx(i + 1);
          await new Promise((r) => window.setTimeout(r, 6));
          continue;
        }

        let frameAcked = false;
        let lastResult: 'ok' | 'crc' | 'read' | 'timeout' | 'midi_not_open' = 'timeout';

        for (let retry = 0; retry < 4; retry++) {
          if (abortRef.current) break;
          const res = await onSendFirmwareFrameWithAck(
            frames[i],
            retry === 0 ? label : `${label} (Retry ${retry})`,
            1800
          );
          lastResult = res;
          if (res === 'ok') {
            frameAcked = true;
            break;
          }
          if (res === 'midi_not_open') {
            break;
          }
          if (res === 'crc' || res === 'read') {
            setStatusMessage(
              `${label}: Bootloader reported ${res.toUpperCase()} error — retrying...`
            );
            await new Promise((r) => window.setTimeout(r, 60));
          }
        }

        if (abortRef.current) {
          setStage('aborted');
          setStatusMessage(`Aborted at frame ${i} / ${frames.length}`);
          onNotice('Firmware transfer aborted by user.');
          return;
        }

        if (!frameAcked) {
          setStage('error');
          const errMsg =
            lastResult === 'midi_not_open'
              ? 'MIDI ports closed during firmware transfer.'
              : `Bootloader did not acknowledge frame ${i + 1}/${frames.length} (${lastResult.toUpperCase()}). Verify MegaDrum is in bootloader/recovery mode and retry.`;
          setStatusMessage(errMsg);
          onNotice(errMsg);
          return;
        }

        setProgressIdx(i + 1);
      }

      setStage('completed');
      const doneMsg = dryRunOnly
        ? `Offline dry-run complete (${frames.length} SysEx frames verified, 0 sent to hardware).`
        : openedTemporarily
        ? `Firmware upgrade complete (${frames.length} SysEx frames acknowledged). MegaDrum will reboot — click Connect MIDI once ready.`
        : `Firmware upgrade complete (${frames.length} SysEx frames acknowledged). MegaDrum will reboot.`;
      setStatusMessage(doneMsg);
      onNotice(doneMsg);
    } finally {
      if (openedTemporarily) {
        onCloseTemporaryMidiPorts();
      }
    }
  };

  const mcuMismatch =
    metadata && metadata.mcu !== 'Unknown' && metadata.mcu !== targetMcu;
  const inputsMismatch =
    metadata && metadata.inputs !== null && metadata.inputs !== configuredInputs;
  const pct = totalBlocks > 0 ? Math.round((progressIdx / totalBlocks) * 100) : 0;

  const portsSummary =
    preselectedInputName && preselectedOutputName
      ? `In: ${preselectedInputName} · Out: ${preselectedOutputName}`
      : preselectedInputName || preselectedOutputName
      ? `In: ${preselectedInputName || 'Auto'} · Out: ${preselectedOutputName || 'Auto'}`
      : 'Auto-detect MegaDrum ports on Start';

  return (
    <div className="space-y-6">
      {/* Step-by-Step Upgrade Instructions (Matches MDMFX Atmega / ARM Recovery & Connected ARM flows) */}
      <section className="border border-[var(--md-border)] rounded-lg bg-[var(--md-panel)] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div>
            <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-white">
              Upgrade Instructions
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {!midiConnected
                ? 'MIDI is not connected — MegaDrum Studio will open your preselected MIDI In/Out ports and flash without sending a bootloader reboot SysEx.'
                : isAvr
                ? 'ATmega target selected — MegaDrum must be started manually in bootloader mode before clicking Start.'
                : 'Connected to ARM MegaDrum — MegaDrum Studio will automatically send the bootloader reboot SysEx before flashing.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-[#0E121A] rounded-md">
              <button
                type="button"
                onClick={() => setInstructionTab('recovery')}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  instructionTab === 'recovery'
                    ? 'bg-white dark:bg-[#1E2533] text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Atmega &amp; ARM Recovery
              </button>
              <button
                type="button"
                onClick={() => setInstructionTab('arm_connected')}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  instructionTab === 'arm_connected'
                    ? 'bg-white dark:bg-[#1E2533] text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Connected ARM Upgrade
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                onBackupMds();
                setBackedUp(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141923] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              {backedUp ? 'Config Backed Up (.mds)' : 'Backup Config (.mds)'}
            </button>
          </div>
        </div>

        {instructionTab === 'recovery' ? (
          <div className="space-y-3 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
            <div className="text-slate-800 dark:text-slate-100">
              <div className="font-semibold">Upgrade instruction for:</div>
              <div className="pl-3 mt-0.5 text-slate-600 dark:text-slate-300">
                <div>Atmega based MegaDrum</div>
                <div>ARM based MegaDrum in &apos;recovery&apos; mode</div>
              </div>
            </div>

            <ol className="space-y-1.5 pl-1 tabular-nums">
              <li className="flex gap-2">
                <span className="font-mono text-slate-500 dark:text-slate-400 w-4 shrink-0">1.</span>
                <span>Make sure you have a backup copy of your MegaDrum config.</span>
              </li>
              <li className="flex gap-2">
                <span className="font-mono text-slate-500 dark:text-slate-400 w-4 shrink-0">2.</span>
                <span>
                  Select the MegaDrum firmware file (<span className="font-mono">*.bin</span>) and verify your preselected MIDI In/Out ports pair.
                </span>
              </li>
              <li className="flex gap-2">
                <span className="font-mono text-slate-500 dark:text-slate-400 w-4 shrink-0">3.</span>
                <span>Disconnect (power off) MegaDrum.</span>
              </li>
              <li className="flex gap-2">
                <span className="font-mono text-slate-500 dark:text-slate-400 w-4 shrink-0">4.</span>
                <span>
                  While holding MegaDrum&apos;s button <strong className="font-semibold text-slate-900 dark:text-white">LEFT</strong> connect (power on) MegaDrum.
                </span>
              </li>
              <li className="flex gap-2">
                <span className="font-mono text-slate-500 dark:text-slate-400 w-4 shrink-0">5.</span>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">
                    Skip this step on an ARM based MegaDrum.
                  </div>
                  <div>
                    By pressing MegaDrum&apos;s button <strong className="font-semibold text-slate-900 dark:text-white">UP</strong> select a correct MegaDrum crystal frequency.
                  </div>
                </div>
              </li>
              <li className="flex gap-2">
                <span className="font-mono text-slate-500 dark:text-slate-400 w-4 shrink-0">6.</span>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">
                    Skip this step on an ARM based MegaDrum.
                  </div>
                  <div>
                    Press MegaDrum&apos;s button <strong className="font-semibold text-slate-900 dark:text-white">DOWN</strong>. MegaDrum LCD will show <span className="font-mono text-slate-900 dark:text-slate-100">&apos;StartUpdateOnPC&apos;</span>.
                  </div>
                </div>
              </li>
              <li className="flex gap-2">
                <span className="font-mono text-slate-500 dark:text-slate-400 w-4 shrink-0">7.</span>
                <span>
                  Click button <strong className="font-semibold text-slate-900 dark:text-white">Start</strong>.
                </span>
              </li>
              <li className="flex gap-2">
                <span className="font-mono text-slate-500 dark:text-slate-400 w-4 shrink-0">8.</span>
                <span>Wait for the upgrade to finish.</span>
              </li>
              <li className="flex gap-2">
                <span className="font-mono text-slate-500 dark:text-slate-400 w-4 shrink-0">9.</span>
                <span>
                  Once MegaDrum reboots with the new firmware, click <strong className="font-semibold text-slate-900 dark:text-white">Connect MIDI</strong> to resume normal editing.
                </span>
              </li>
            </ol>
          </div>
        ) : (
          <div className="space-y-3 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
            <div className="text-slate-800 dark:text-slate-100">
              <div className="font-semibold">Upgrade instruction for:</div>
              <div className="pl-3 mt-0.5 text-slate-600 dark:text-slate-300">
                ARM based MegaDrum (STM32 / GD32) with active MIDI connection
              </div>
            </div>

            <ol className="space-y-1.5 pl-1 tabular-nums">
              <li className="flex gap-2">
                <span className="font-mono text-slate-500 dark:text-slate-400 w-4 shrink-0">1.</span>
                <span>Make sure you have a backup copy of your MegaDrum config.</span>
              </li>
              <li className="flex gap-2">
                <span className="font-mono text-slate-500 dark:text-slate-400 w-4 shrink-0">2.</span>
                <span>
                  Select the matching encrypted MegaDrum firmware file (<span className="font-mono">*.bin</span>).
                </span>
              </li>
              <li className="flex gap-2">
                <span className="font-mono text-slate-500 dark:text-slate-400 w-4 shrink-0">3.</span>
                <span>
                  Click button <strong className="font-semibold text-slate-900 dark:text-white">Start</strong> — MegaDrum Studio sends the <span className="font-mono">0x0B</span> SysEx command to reboot into the ARM bootloader, waits 4 seconds, and transfers the firmware with per-frame ACK/CRC verification.
                </span>
              </li>
              <li className="flex gap-2">
                <span className="font-mono text-slate-500 dark:text-slate-400 w-4 shrink-0">4.</span>
                <span>Wait for the upgrade to finish without disconnecting USB or power.</span>
              </li>
              <li className="flex gap-2">
                <span className="font-mono text-slate-500 dark:text-slate-400 w-4 shrink-0">5.</span>
                <span>
                  If your ARM module does not respond or failed a previous flash, disconnect MIDI and follow the <strong className="font-semibold text-slate-900 dark:text-white">Atmega &amp; ARM Recovery</strong> instructions.
                </span>
              </li>
            </ol>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Hardware Target & Bootloader */}
        <section className="border border-[var(--md-border)] rounded-lg bg-[var(--md-panel)] p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <Cpu className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-white">
                Target MCU &amp; MIDI Ports
              </h2>
            </div>
            <button
              type="button"
              disabled={!midiConnected || isRunning}
              onClick={onQueryHardware}
              title={
                midiConnected
                  ? 'Query connected MegaDrum MCU & Firmware Version via SysEx'
                  : 'Connect MIDI in normal mode to query hardware MCU & Version'
              }
              className="px-2.5 py-1 text-xs font-medium rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161C28] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
            >
              Query MCU &amp; Version
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Firmware Image MCU Target
              </label>
              <select
                value={targetMcu}
                disabled={isRunning}
                onChange={(e) => setTargetMcu(e.target.value as MegaDrumMcuId)}
                className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0E121A] border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100 disabled:opacity-55"
              >
                {MCU_TARGETS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Detected Module Hardware
              </label>
              <div className="px-2.5 py-1.5 text-xs font-mono tabular-nums bg-slate-50 dark:bg-[#0E121A] border border-slate-200 dark:border-slate-800 rounded text-slate-700 dark:text-slate-300 truncate">
                {detectedMcuName} · FW {currentVersion}
              </div>
            </div>
          </div>

          <div className="p-3 rounded bg-[var(--md-inset)] border border-[var(--md-border)] text-xs text-slate-600 dark:text-slate-400 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-slate-800 dark:text-slate-200">
                {midiConnected ? 'Open MIDI Ports' : 'Preselected MIDI In/Out Ports'}
              </span>
              {onOpenMidiOptions && (
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={onOpenMidiOptions}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-45 whitespace-nowrap"
                >
                  <SlidersHorizontal className="w-3 h-3" />
                  Change Ports
                </button>
              )}
            </div>
            <div className="font-mono text-[11px] text-slate-700 dark:text-slate-300 truncate" title={portsSummary}>
              {portsSummary}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {!midiConnected
                ? 'Unconnected / recovery mode: clicking Start opens this preselected In/Out pair automatically and streams frames directly without sending a bootloader reboot SysEx.'
                : isAvr
                ? 'ATmega mode: frames stream directly to the ATmega bootloader over the open MIDI ports (no 0x0B ARM reboot command sent).'
                : 'Connected ARM mode: sends the 21-byte 0x0B bootloader entry command, waits 4 seconds, then verifies every frame against 0x11 ACK.'}
            </p>
          </div>
        </section>

        {/* Encrypted Firmware Image (*.bin) */}
        <section className="border border-[var(--md-border)] rounded-lg bg-[var(--md-panel)] p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <FileCode2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-white">
                MegaDrum Firmware File (*.bin)
              </h2>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".bin"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  handleLoadFirmware(file);
                  e.target.value = '';
                }
              }}
            />
            <button
              type="button"
              disabled={isRunning}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-45 whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              Open .bin File
            </button>
          </div>

          {!metadata ? (
            <button
              type="button"
              disabled={isRunning}
              onClick={() => fileInputRef.current?.click()}
              className="w-full py-10 px-4 border border-dashed border-slate-300 dark:border-slate-700 rounded-md bg-slate-50/70 dark:bg-[#0B0E14] text-center hover:border-blue-500 transition-colors"
            >
              <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
                Select an encrypted MegaDrum firmware file (e.g. megadrumSTM32f_56_20261115.bin)
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                Accepts encrypted *.bin images only · Decodes ASCII-hex framing, CRC-32, MCU &amp; input count
              </p>
            </button>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                <div className="p-2.5 rounded bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">File</div>
                  <div
                    className="font-mono font-medium text-slate-900 dark:text-white truncate mt-0.5"
                    title={metadata.filename}
                  >
                    {metadata.filename}
                  </div>
                </div>
                <div className="p-2.5 rounded bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Detected MCU</div>
                  <div className="font-mono font-medium text-slate-900 dark:text-white mt-0.5">
                    {metadata.mcu} {metadata.inputs ? `· ${metadata.inputs}ch` : ''}
                  </div>
                </div>
                <div className="p-2.5 rounded bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Payload &amp; Frames
                  </div>
                  <div className="font-mono tabular-nums font-medium text-slate-900 dark:text-white mt-0.5">
                    {(metadata.sizeBytes / 1024).toFixed(1)} KB · {metadata.frameCount} frms
                  </div>
                </div>
                <div className="p-2.5 rounded bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">CRC-32</div>
                  <div className="font-mono tabular-nums font-medium text-slate-900 dark:text-white mt-0.5">
                    0x{metadata.crc32}
                  </div>
                </div>
                <div className="p-2.5 rounded bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Build Date</div>
                  <div className="font-mono tabular-nums font-medium text-slate-900 dark:text-white mt-0.5">
                    {metadata.buildDate || 'Unspecified'}
                  </div>
                </div>
                <div className="p-2.5 rounded bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Encoding</div>
                  <div className="font-mono font-medium text-slate-900 dark:text-white mt-0.5">
                    {metadata.isAsciiHex ? 'ASCII-Hex .bin' : 'Binary .bin'}
                  </div>
                </div>
              </div>

              {(mcuMismatch || inputsMismatch) && (
                <div className="flex items-start gap-2 p-2.5 rounded bg-amber-500/10 border border-amber-500/30 text-xs text-amber-700 dark:text-amber-300">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    {mcuMismatch &&
                      `Image MCU (${metadata.mcu}) differs from selected target (${targetMcu}). `}
                    {inputsMismatch &&
                      `Image input count (${metadata.inputs}) differs from current Global Max Inputs (${configuredInputs}).`}
                  </span>
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Flash Execution & Progress */}
      <section className="border border-[var(--md-border)] rounded-lg bg-[var(--md-panel)] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div>
            <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-white">
              Firmware Transfer
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {midiConnected
                ? isAvr
                  ? 'ATmega bootloader transport ready — streams frames directly over open MIDI ports'
                  : 'Connected ARM transport ready — sends 0x0B bootloader reboot SysEx, waits 4s, then flashes with ACK/CRC verification'
                : 'Unconnected / recovery transport ready — Start opens preselected MIDI In/Out ports and flashes without sending a bootloader reboot SysEx'}
            </p>
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {midiConnected
              ? isAvr
                ? 'Mode: ATmega Direct'
                : 'Mode: ARM Live (0x0B Reboot)'
              : 'Mode: Recovery / Direct (No 0x0B Reboot)'}
          </div>
        </div>

        {/* Progress Bar */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300 gap-4">
            <span
              className={
                stage === 'error'
                  ? 'text-red-600 dark:text-red-400 font-semibold'
                  : stage === 'completed'
                  ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                  : ''
              }
            >
              {statusMessage}
            </span>
            <span className="shrink-0">
              {progressIdx}/{totalBlocks} ({pct}%)
            </span>
          </div>
          <div className="h-2.5 w-full rounded bg-slate-100 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div
              style={{ width: `${pct}%` }}
              className={`h-full transition-[width] duration-100 ${
                stage === 'completed'
                  ? 'bg-emerald-600'
                  : stage === 'error'
                  ? 'bg-red-600'
                  : stage === 'aborted'
                  ? 'bg-amber-600'
                  : 'bg-blue-600'
              }`}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {stage === 'completed' && (
              <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-medium">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                Upgrade complete
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!midiConnected && (
              <button
                type="button"
                disabled={!firmwareBytes || isRunning}
                onClick={() => handleStartFlash(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#171D29] text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
              >
                <Play className="w-3 h-3" />
                Offline Dry-Run
              </button>
            )}

            <button
              type="button"
              disabled={!isRunning}
              onClick={() => {
                abortRef.current = true;
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 hover:bg-red-100 dark:hover:bg-red-950/60 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
            >
              <Square className="w-3 h-3 fill-current" />
              Cancel
            </button>

            <button
              type="button"
              disabled={!firmwareBytes || isRunning}
              onClick={() => handleStartFlash(false)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              Start
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};
