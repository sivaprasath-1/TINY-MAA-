import { Crosshair, X } from 'lucide-react';
import { AirlineCode, SimulatedFlightState } from '../data/flightService';

interface AircraftCardProps {
  flight: SimulatedFlightState;
  onClose: () => void;
  onFocus: (id: string) => void;
}

const AIRLINE_SWATCH: Record<AirlineCode, string> = {
  IGO: '#172b6c',
  AIC: '#b91c1c',
  BDA: '#0284c7',
  UAE: '#d97706',
  LLR: '#ea580c',
};

export function AircraftCard({ flight, onClose, onFocus }: AircraftCardProps) {
  const { fr24 } = flight;
  const swatchColor = AIRLINE_SWATCH[fr24.painted_as];
  const statusDetail = flight.standLabel
    ? `${flight.status} · Stand ${flight.standLabel}`
    : flight.status;

  return (
    <aside
      aria-label="Selected aircraft details"
      className="pointer-events-auto fixed bottom-20 left-4 md:bottom-5 md:left-5 z-20 w-[340px] max-w-[calc(100vw-2rem)] rounded-xl border border-slate-900/10 bg-[#fcfbf8]/96 p-4 text-slate-900 shadow-lg"
    >
      {/* Header Row: Airline & Callsign */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm"
              style={{ backgroundColor: swatchColor }}
            />
            <span className="truncate text-xs font-medium text-slate-600">
              {flight.airlineName}
            </span>
          </div>
          <h2 className="font-display mt-0.5 truncate text-lg font-bold tracking-tight text-slate-900">
            {fr24.callsign}
            <span className="ml-2 text-sm font-medium text-slate-500">
              {fr24.flight}
            </span>
          </h2>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onFocus(flight.id)}
            title="Center camera on aircraft"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-slate-200/70 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-amber-600"
          >
            <Crosshair className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close aircraft card"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-amber-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Primary Status Line (unboxed clean typography) */}
      <div className="mt-2.5 border-y border-slate-900/8 py-2">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-slate-500">Status</span>
          <span className="font-medium text-slate-900">{statusDetail}</span>
        </div>
      </div>

      {/* Structured Aviation Telemetry Grid */}
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs">
        <div>
          <dt className="text-slate-500">Registration</dt>
          <dd className="font-mono-tabular mt-0.5 font-semibold text-slate-900">
            {fr24.reg}
          </dd>
        </div>

        <div>
          <dt className="text-slate-500">Squawk / Hex</dt>
          <dd className="font-mono-tabular mt-0.5 font-semibold text-slate-900">
            {fr24.squawk} <span className="font-normal text-slate-500">/ {fr24.hex}</span>
          </dd>
        </div>

        <div className="col-span-2">
          <dt className="text-slate-500">Aircraft Type</dt>
          <dd className="mt-0.5 font-medium text-slate-900">
            {flight.aircraftLabel}{' '}
            <span className="font-mono-tabular text-slate-500">({fr24.type})</span>
          </dd>
        </div>

        <div>
          <dt className="text-slate-500">Route</dt>
          <dd className="font-mono-tabular mt-0.5 font-medium text-slate-900">
            {fr24.orig_iata} → {fr24.dest_iata}
          </dd>
        </div>

        <div>
          <dt className="text-slate-500">Alt · Speed</dt>
          <dd className="font-mono-tabular mt-0.5 font-medium text-slate-900">
            {fr24.alt.toLocaleString()} ft · {fr24.gspeed} kt
          </dd>
        </div>
      </dl>
    </aside>
  );
}
