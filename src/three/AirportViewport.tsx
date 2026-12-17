import { useEffect, useRef, useState } from 'react';
import { SimulatedFlightState } from '../data/flightService';
import { LiveProviderName } from '../data/flyItalyService';
import {
  CameraPresetId,
  DioramaController,
  FlightDataSource,
  initDioramaScene,
} from './dioramaScene';

interface AirportViewportProps {
  selectedFlightId: string | null;
  paused: boolean;
  onFlightsUpdated: (
    flights: SimulatedFlightState[],
    source: FlightDataSource,
    fallbackReason: string,
    staleSeconds: number,
    liveProvider: LiveProviderName,
  ) => void;
  onSelectFlight: (id: string | null) => void;
  onControllerReady: (ctrl: DioramaController) => void;
}

export function AirportViewport({
  selectedFlightId,
  paused,
  onFlightsUpdated,
  onSelectFlight,
  onControllerReady,
}: AirportViewportProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<DioramaController | null>(null);
  const [contextLost, setContextLost] = useState(false);

  const callbacksRef = useRef({ onFlightsUpdated, onSelectFlight, onControllerReady });
  callbacksRef.current = { onFlightsUpdated, onSelectFlight, onControllerReady };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const ctrl = initDioramaScene(container, {
      onFlightsUpdated: (flights, source, reason, staleSec, provider) =>
        callbacksRef.current.onFlightsUpdated(flights, source, reason, staleSec, provider),
      onSelectFlight: (id) => callbacksRef.current.onSelectFlight(id),
      onHoverFlight: () => {},
    });

    controllerRef.current = ctrl;
    callbacksRef.current.onControllerReady(ctrl);

    const canvas = container.querySelector('canvas');
    const onLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onRestored = () => setContextLost(false);
    canvas?.addEventListener('webglcontextlost', onLost);
    canvas?.addEventListener('webglcontextrestored', onRestored);

    return () => {
      canvas?.removeEventListener('webglcontextlost', onLost);
      canvas?.removeEventListener('webglcontextrestored', onRestored);
      ctrl.dispose();
      controllerRef.current = null;
    };
  }, []);

  useEffect(() => {
    controllerRef.current?.setSelectedFlight(selectedFlightId);
  }, [selectedFlightId]);

  useEffect(() => {
    controllerRef.current?.setPaused(paused);
  }, [paused]);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#dce9f5]">
      <div ref={mountRef} className="h-full w-full" />
      {contextLost && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#dce9f5] text-slate-800">
          <div className="rounded-xl border border-slate-300 bg-white px-6 py-4 shadow-sm">
            <p className="font-display text-sm font-semibold">3D Viewport Paused</p>
            <p className="mt-1 text-xs text-slate-500">WebGL context is restoring…</p>
          </div>
        </div>
      )}
    </div>
  );
}

export type { CameraPresetId, DioramaController, FlightDataSource, LiveProviderName };
