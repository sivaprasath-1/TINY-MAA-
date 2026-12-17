import { ChevronDown, ChevronUp, Pause, Plane, Play, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { SimulatedFlightState } from '../data/flightService';
import { CameraPresetId, FlightDataSource, LiveProviderName } from '../three/AirportViewport';

interface ControlDockProps {
  activePreset: CameraPresetId;
  paused: boolean;
  flights: SimulatedFlightState[];
  dataSource: FlightDataSource;
  fallbackReason: string;
  staleSeconds: number;
  liveProvider: LiveProviderName;
  selectedFlightId: string | null;
  onSelectPreset: (preset: CameraPresetId) => void;
  onTogglePause: () => void;
  onSelectFlight: (id: string) => void;
}

const PRESET_OPTIONS: Array<{ id: CameraPresetId; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'runways', label: 'Runways' },
  { id: 'terminals', label: 'Terminals' },
  { id: 'tower', label: 'ATC Tower' },
];

export function ControlDock({
  activePreset,
  paused,
  flights,
  dataSource,
  fallbackReason,
  staleSeconds,
  liveProvider,
  selectedFlightId,
  onSelectPreset,
  onTogglePause,
  onSelectFlight,
}: ControlDockProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [showTrafficList, setShowTrafficList] = useState(false);

  return (
    <div className="pointer-events-auto fixed bottom-5 right-5 z-20 flex flex-col items-end gap-2">
      {/* Expandable Flight Directory Popover */}
      {!collapsed && showTrafficList && (
        <div className="w-[290px] max-h-[300px] overflow-y-auto rounded-xl border border-slate-900/10 bg-[#fcfbf8]/96 p-2 text-slate-900 shadow-lg">
          <div className="flex items-center justify-between px-2 py-1.5 text-xs font-medium text-slate-500">
            <span>Active MAA Traffic ({flights.length})</span>
            <span className="font-mono-tabular">VOMM</span>
          </div>
          <div className="mt-1 flex flex-col gap-0.5">
            {flights.map((f) => {
              const isSelected = f.id === selectedFlightId;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    onSelectFlight(f.id);
                    setShowTrafficList(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                    isSelected
                      ? 'bg-amber-100/90 text-slate-950 font-semibold'
                      : 'text-slate-700 hover:bg-slate-200/60'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-mono-tabular font-semibold text-slate-900">
                      {f.fr24.callsign}{' '}
                      <span className="font-sans font-normal text-slate-500">
                        · {f.airlineName}
                      </span>
                    </div>
                    <div className="truncate text-[11px] text-slate-500">
                      {f.fr24.type} · {f.standLabel ? `Stand ${f.standLabel}` : f.status}
                    </div>
                  </div>
                  <span className="font-mono-tabular ml-2 shrink-0 text-[11px] text-slate-500">
                    {f.fr24.reg}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Data Source Pill + Collapse/Expand Toggle Tab */}
      <div className="flex items-center gap-2">
        <div
          title={dataSource === 'live' ? `Connected to ${liveProvider}` : fallbackReason}
          className={`flex max-w-[280px] items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold tracking-wide shadow-sm shrink-0 cursor-help ${
            dataSource === 'live'
              ? 'border-emerald-600/25 bg-emerald-50/95 text-emerald-800'
              : 'border-amber-600/25 bg-amber-50/95 text-amber-800'
          }`}
        >
          <span
            aria-hidden="true"
            className={`h-2 w-2 shrink-0 rounded-full ${
              dataSource === 'live' ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'
            }`}
          />
          <span className="truncate">
            {dataSource === 'live'
              ? staleSeconds > 0
                ? `LIVE (${liveProvider} · ${staleSeconds}s)`
                : `LIVE (${liveProvider})`
              : `MOCK FALLBACK: ${fallbackReason}`}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          className="flex items-center gap-1.5 rounded-lg border border-slate-900/10 bg-[#fcfbf8]/95 px-3 py-1.5 text-xs font-medium text-slate-700 shadow-sm transition-colors hover:bg-white hover:text-slate-950 whitespace-nowrap shrink-0"
        >
          {collapsed ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          <span>{collapsed ? 'Controls' : 'Hide'}</span>
        </button>
      </div>

      {/* Main Compact Dock */}
      {!collapsed && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-900/10 bg-[#fcfbf8]/96 p-1.5 shadow-lg">
          {/* Camera Presets */}
          <div className="flex items-center gap-1 rounded-lg bg-slate-200/60 p-0.5">
            {PRESET_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onSelectPreset(opt.id)}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  activePreset === opt.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Flight Selector Popover Toggle */}
          <button
            type="button"
            onClick={() => setShowTrafficList((v) => !v)}
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              showTrafficList
                ? 'bg-slate-900 text-white'
                : 'text-slate-700 hover:bg-slate-200/60'
            }`}
          >
            <Plane className="h-3.5 w-3.5" />
            <span>Flights</span>
          </button>

          {/* Reset Overview */}
          <button
            type="button"
            onClick={() => onSelectPreset('overview')}
            title="Reset isometric camera"
            aria-label="Reset camera"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-700 transition-colors hover:bg-slate-200/60 hover:text-slate-950 shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>

          {/* Pause / Play Traffic */}
          <button
            type="button"
            onClick={onTogglePause}
            title={paused ? 'Resume traffic simulation' : 'Pause traffic simulation'}
            aria-label={paused ? 'Resume simulation' : 'Pause simulation'}
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-white transition-colors hover:bg-slate-800 shrink-0"
          >
            {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
          </button>
        </div>
      )}
    </div>
  );
}
