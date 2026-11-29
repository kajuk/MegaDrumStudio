import React from 'react';
import { PositionalConfig } from '../types/megadrum';
import { getPositionalZoneLabel, PositionalSample } from '../utils/midiHitAnalysis';

interface PositionalSensingMeterProps {
  latestValue: number | null; // 0..127 CC #16
  history: PositionalSample[];
  activePadPositional?: PositionalConfig | null;
  compact?: boolean;
  onSimulatePositionalHit?: (cc16Value: number) => void;
}

export const PositionalSensingMeter: React.FC<PositionalSensingMeterProps> = ({
  latestValue,
  history,
  activePadPositional,
  compact = false,
  onSimulatePositionalHit,
}) => {
  const hasValue = latestValue !== null;
  const val = latestValue ?? 0;
  const zoneLabel = hasValue ? getPositionalZoneLabel(val) : 'Waiting';
  const pct = hasValue ? Math.round((val / 127) * 100) : 0;

  const size = compact ? 84 : 104;
  const cx = size / 2;
  const cy = size / 2;
  const maxR = size / 2 - 7;

  // Deterministic angle spread for ghost trail so successive hits remain visually distinguishable
  const pointForSample = (ccVal: number, idx: number) => {
    const r = (Math.max(0, Math.min(127, ccVal)) / 127) * maxR;
    const angleDeg = idx === 0 ? -28 : -28 + ((idx * 47) % 140) - 70;
    const rad = (angleDeg * Math.PI) / 180;
    return {
      x: cx + Math.cos(rad) * r,
      y: cy + Math.sin(rad) * r,
    };
  };

  const handleDrumheadClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!onSimulatePositionalHit) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * size;
    const y = ((e.clientY - rect.top) / rect.height) * size;
    const dist = Math.hypot(x - cx, y - cy);
    const norm = Math.max(0, Math.min(1, dist / maxR));
    onSimulatePositionalHit(Math.round(norm * 127));
  };

  const latestPoint = hasValue ? pointForSample(val, 0) : null;
  const zoneColorClass = !hasValue
    ? 'text-slate-400 dark:text-slate-500'
    : val < 43
    ? 'text-emerald-600 dark:text-emerald-400'
    : val < 85
    ? 'text-blue-600 dark:text-blue-400'
    : 'text-amber-600 dark:text-amber-400';

  const markerFill = !hasValue
    ? '#64748b'
    : val < 43
    ? '#10b981'
    : val < 85
    ? '#3b82f6'
    : '#f59e0b';

  return (
    <div className="flex items-center gap-3.5">
      {/* Radial Drumhead Target SVG */}
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        onClick={handleDrumheadClick}
        role={onSimulatePositionalHit ? 'button' : 'img'}
        tabIndex={onSimulatePositionalHit ? 0 : undefined}
        onKeyDown={(e) => {
          if (onSimulatePositionalHit && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            onSimulatePositionalHit(hasValue ? (val + 38) % 128 : 24);
          }
        }}
        aria-label={
          hasValue
            ? `Positional Sensing CC 16 at ${val} of 127 (${zoneLabel})`
            : 'Positional Sensing drumhead target, waiting for CC 16'
        }
        className={`shrink-0 select-none ${
          onSimulatePositionalHit
            ? 'cursor-crosshair focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-full'
            : ''
        }`}
      >
        <title>
          {onSimulatePositionalHit
            ? 'Click center, mid, or edge to test Positional Sensing (CC #16)'
            : 'Positional Sensing strike map (CC #16)'}
        </title>
        {/* Outer rim */}
        <circle
          cx={cx}
          cy={cy}
          r={maxR + 3}
          className="fill-[var(--md-inset)] stroke-slate-300 dark:stroke-slate-700"
          strokeWidth={1.5}
        />
        {/* Edge / Mid / Center acoustic rings */}
        <circle
          cx={cx}
          cy={cy}
          r={maxR}
          fill="none"
          className="stroke-amber-500/35"
          strokeWidth={1}
        />
        <circle
          cx={cx}
          cy={cy}
          r={maxR * 0.66}
          fill="none"
          className="stroke-blue-500/35"
          strokeWidth={1}
          strokeDasharray="2 2"
        />
        <circle
          cx={cx}
          cy={cy}
          r={maxR * 0.33}
          fill="none"
          className="stroke-emerald-500/45"
          strokeWidth={1}
        />

        {/* Subtle center crosshairs */}
        <line
          x1={cx - maxR}
          y1={cy}
          x2={cx + maxR}
          y2={cy}
          className="stroke-slate-300/60 dark:stroke-slate-700/70"
          strokeWidth={0.75}
        />
        <line
          x1={cx}
          y1={cy - maxR}
          x2={cx}
          y2={cy + maxR}
          className="stroke-slate-300/60 dark:stroke-slate-700/70"
          strokeWidth={0.75}
        />

        {/* Recent strike trail (older samples fade out) */}
        {history.slice(1, 8).map((sample, i) => {
          const pt = pointForSample(sample.value, i + 1);
          const opacity = Math.max(0.14, 0.55 - i * 0.065);
          return (
            <circle
              key={sample.id}
              cx={pt.x}
              cy={pt.y}
              r={2.5}
              fill={markerFill}
              fillOpacity={opacity}
            />
          );
        })}

        {/* Active / latest strike dot */}
        {latestPoint ? (
          <>
            <circle
              cx={latestPoint.x}
              cy={latestPoint.y}
              r={6.5}
              fill={markerFill}
              fillOpacity={0.22}
            />
            <circle
              cx={latestPoint.x}
              cy={latestPoint.y}
              r={3.5}
              fill={markerFill}
              stroke="#ffffff"
              strokeWidth={1}
            />
          </>
        ) : (
          <circle
            cx={cx}
            cy={cy}
            r={2}
            className="fill-slate-400 dark:fill-slate-600"
          />
        )}
      </svg>

      {/* Right Readout & Center↔Edge Scale */}
      <div className="flex-1 min-w-0 space-y-1.5">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300 truncate">
            Positional (CC #16)
          </span>
          <span className={`text-xs font-mono font-semibold tabular-nums shrink-0 ${zoneColorClass}`}>
            {hasValue ? `${val}/127 · ${zoneLabel}` : 'No CC #16'}
          </span>
        </div>

        {/* Center -> Mid -> Edge linear track */}
        <div className="space-y-1">
          <div className="relative h-2.5 rounded-sm bg-[var(--md-inset)] border border-[var(--md-border)] overflow-hidden">
            {/* Zone division markers (33% and 66%) */}
            <span
              className="absolute inset-y-0 left-1/3 w-px bg-slate-400/30 pointer-events-none"
              aria-hidden="true"
            />
            <span
              className="absolute inset-y-0 left-2/3 w-px bg-slate-400/30 pointer-events-none"
              aria-hidden="true"
            />
            {hasValue && (
              <>
                <div
                  className="h-full bg-gradient-to-r from-emerald-500/35 via-blue-500/35 to-amber-500/45 transition-all duration-100"
                  style={{ width: `${Math.max(4, pct)}%` }}
                />
                <span
                  className="absolute top-0 bottom-0 w-1 -ml-0.5 rounded-xs transition-all duration-100"
                  style={{
                    left: `${Math.max(2, Math.min(98, pct))}%`,
                    backgroundColor: markerFill,
                  }}
                />
              </>
            )}
          </div>
          <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 dark:text-slate-500">
            <span>0 Center</span>
            <span>64 Mid</span>
            <span>127 Edge</span>
          </div>
        </div>

        {/* Optional active pad calibration bounds or test prompt */}
        {activePadPositional ? (
          <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
            {activePadPositional.level > 0
              ? `Pad Lvl ${activePadPositional.level} · Low ${activePadPositional.low} · High ${activePadPositional.high}`
              : 'Pad Positional Sensing is Off (Level 0)'}
          </div>
        ) : (
          <div className="text-[11px] text-slate-400 dark:text-slate-500 truncate">
            {onSimulatePositionalHit
              ? 'Click drumhead target to test Center/Mid/Edge'
              : 'Strike a Positional-enabled pad (Snare / Ride)'}
          </div>
        )}
      </div>
    </div>
  );
};
