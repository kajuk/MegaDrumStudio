import React from 'react';
import { MidiConnectionPhase, MidiPermissionState } from '../hooks/useWebMidi';

export type WorkspaceTab = 'pads' | 'pedal' | 'curves' | 'global' | 'log' | 'sysex';

interface TopBarProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  connectionPhase: MidiConnectionPhase;
  canConnectMidi: boolean;
  permissionState: MidiPermissionState;
  onPrimaryAction: () => void;
  syncFlash: boolean;
  isBusy: boolean;
}

const NAV_ITEMS: { id: WorkspaceTab; label: string }[] = [
  { id: 'pads', label: 'Kit & Pads' },
  { id: 'pedal', label: 'Hi-Hat Pedal' },
  { id: 'curves', label: 'Curves' },
  { id: 'global', label: 'Global & Misc' },
  { id: 'log', label: 'MIDI Log' },
  { id: 'sysex', label: 'SysEx & Firmware' },
];

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  onSelectTab,
  connectionPhase,
  canConnectMidi,
  permissionState,
  onPrimaryAction,
  syncFlash,
  isBusy,
}) => {
  const isReady = connectionPhase === 'connected';
  const connectBlockedByPermission = !isReady && !canConnectMidi;

  const ctaLabel = isBusy
    ? 'Syncing...'
    : isReady
    ? 'Disconnect MIDI'
    : permissionState === 'checking'
    ? 'Checking MIDI...'
    : connectionPhase === 'no_ports' || connectionPhase === 'partial'
    ? 'Retry MIDI Ports'
    : 'Connect MIDI';

  const ctaClass = isReady
    ? 'border border-[var(--md-border-strong)] bg-[var(--md-control)] text-slate-800 dark:text-slate-100 hover:bg-[var(--md-hover)]'
    : connectBlockedByPermission
    ? 'bg-slate-400 dark:bg-slate-700 text-white cursor-not-allowed'
    : connectionPhase === 'error' || connectionPhase === 'sysex_blocked'
    ? 'bg-red-600 hover:bg-red-700 text-white'
    : 'bg-blue-600 hover:bg-blue-700 text-white';

  return (
    <header className="h-14 px-6 border-b border-[var(--md-border)] bg-[var(--md-header)] flex items-center justify-between gap-8 shrink-0">
      {/* Zone 1: Brand wordmark + version */}
      <button
        type="button"
        onClick={() => onSelectTab('pads')}
        title={`MegaDrum Studio build ${__APP_VERSION__} (UTC)`}
        className="inline-flex items-baseline gap-2 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded"
      >
        <span className="text-base font-display font-bold tracking-tight text-slate-900 dark:text-slate-100">
          MegaDrum Studio
        </span>
        <span className="text-[11px] font-mono font-normal text-slate-400 dark:text-slate-500 tabular-nums">
          {__APP_VERSION__}
        </span>
      </button>

      {/* Zone 2: Primary navigation links */}
      <nav aria-label="Primary Workspace" className="hidden md:flex items-center gap-6 h-full">
        {NAV_ITEMS.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`relative h-full px-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                active
                  ? 'text-slate-900 dark:text-white'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {item.label}
              {active && (
                <span className="absolute inset-x-0 bottom-0 h-0.5 bg-blue-600 dark:bg-blue-500" />
              )}
            </button>
          );
        })}
      </nav>

      {/* Mobile compact nav */}
      <div className="flex md:hidden items-center overflow-x-auto gap-3">
        {NAV_ITEMS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelectTab(item.id)}
            className={`text-xs font-medium whitespace-nowrap shrink-0 px-2 py-1 rounded ${
              activeTab === item.id
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Zone 3: Primary Action */}
      <div className="shrink-0">
        <button
          type="button"
          disabled={isBusy || connectBlockedByPermission}
          title={
            connectBlockedByPermission
              ? permissionState === 'checking'
                ? 'Checking WebMIDI permissions...'
                : 'Grant WebMIDI permission first before connecting'
              : isReady
              ? 'Disconnect MIDI ports'
              : 'Connect to MegaDrum via WebMIDI'
          }
          onClick={onPrimaryAction}
          className={`w-[152px] inline-flex items-center justify-center px-3 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 disabled:opacity-55 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${ctaClass}`}
        >
          {ctaLabel}
        </button>
      </div>
    </header>
  );
};
