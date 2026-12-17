import { useCallback, useMemo, useRef, useState } from 'react';
import { AircraftCard } from './components/AircraftCard';
import { ControlDock } from './components/ControlDock';
import { SimulatedFlightState } from './data/flightService';
import {
  AirportViewport,
  CameraPresetId,
  DioramaController,
  FlightDataSource,
  LiveProviderName,
} from './three/AirportViewport';

export default function App() {
  const controllerRef = useRef<DioramaController | null>(null);
  const [flights, setFlights] = useState<SimulatedFlightState[]>([]);
  const [dataSource, setDataSource] = useState<FlightDataSource>('mock');
  const [fallbackReason, setFallbackReason] = useState<string>('Connecting to live ADS-B feeds…');
  const [staleSeconds, setStaleSeconds] = useState<number>(0);
  const [liveProvider, setLiveProvider] = useState<LiveProviderName>('FlyItalyADSB');
  const [selectedFlightId, setSelectedFlightId] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [activePreset, setActivePreset] = useState<CameraPresetId>('overview');

  const handleFlightsUpdated = useCallback(
    (
      nextFlights: SimulatedFlightState[],
      source: FlightDataSource,
      reason: string,
      staleSec: number,
      provider: LiveProviderName,
    ) => {
      setFlights(nextFlights);
      setDataSource(source);
      setFallbackReason(reason);
      setStaleSeconds(staleSec);
      setLiveProvider(provider);
    },
    [],
  );

  const selectedFlight = useMemo(
    () => flights.find((f) => f.id === selectedFlightId) ?? null,
    [flights, selectedFlightId],
  );

  const handleControllerReady = useCallback((ctrl: DioramaController) => {
    controllerRef.current = ctrl;
  }, []);

  const handleSelectPreset = useCallback((preset: CameraPresetId) => {
    setActivePreset(preset);
    controllerRef.current?.setCameraPreset(preset);
  }, []);

  const handleFocusFlight = useCallback((id: string) => {
    setSelectedFlightId(id);
    controllerRef.current?.focusFlight(id);
  }, []);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#dce9f5]">
      {/* Full-bleed 3D Isometric Tilt-Shift Diorama */}
      <AirportViewport
        selectedFlightId={selectedFlightId}
        paused={paused}
        onFlightsUpdated={handleFlightsUpdated}
        onSelectFlight={setSelectedFlightId}
        onControllerReady={handleControllerReady}
      />

      {/* High-Contrast Top-Left Title Pill */}
      <header className="pointer-events-none fixed top-5 left-5 z-10 select-none">
        <div className="inline-flex items-baseline gap-2.5 rounded-full border border-slate-900/12 bg-[#fcfbf8]/92 px-4 py-2 shadow-md">
          <h1 className="font-display text-base font-bold tracking-tight text-[#0f172a]">
            Tiny MAA
          </h1>
          <span className="text-xs font-medium text-[#334155]">
            Chennai International · VOMM
          </span>
        </div>
      </header>

      {/* Bottom-Left Floating Card on Aircraft Selection */}
      {selectedFlight && (
        <AircraftCard
          flight={selectedFlight}
          onClose={() => setSelectedFlightId(null)}
          onFocus={handleFocusFlight}
        />
      )}

      {/* Bottom-Right Compact Camera & Traffic Controls */}
      <ControlDock
        activePreset={activePreset}
        paused={paused}
        flights={flights}
        dataSource={dataSource}
        fallbackReason={fallbackReason}
        staleSeconds={staleSeconds}
        liveProvider={liveProvider}
        selectedFlightId={selectedFlightId}
        onSelectPreset={handleSelectPreset}
        onTogglePause={() => setPaused((p) => !p)}
        onSelectFlight={handleFocusFlight}
      />
    </main>
  );
}
