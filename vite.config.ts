import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig, loadEnv, Plugin} from 'vite';

const FLYITALY_TRAFFIC_URL =
  'https://api.flyitalyadsb.com/v2/lat/12.9941/lon/80.1709/dist/50';
const ADSBLOL_TRAFFIC_URL =
  'https://api.adsb.lol/v2/lat/12.9941/lon/80.1709/dist/50';
const OPENSKY_ANON_URL =
  'https://opensky-network.org/api/states/all?lamin=12.5&lomin=79.5&lamax=13.5&lomax=80.8';

interface ReadsbResponse {
  ac?: unknown[];
}

function normalizeOpenSkyStates(states: unknown[][]): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  for (const sv of states) {
    const hex = typeof sv[0] === 'string' ? sv[0].trim() : '';
    const lon = typeof sv[5] === 'number' ? sv[5] : null;
    const lat = typeof sv[6] === 'number' ? sv[6] : null;
    if (!hex || lat === null || lon === null) continue;

    const onGround = Boolean(sv[8]);
    const baroAltM = typeof sv[7] === 'number' ? sv[7] : null;
    const geoAltM = typeof sv[13] === 'number' ? sv[13] : null;
    const velocityMs = typeof sv[9] === 'number' ? sv[9] : 0;
    const trueTrack = typeof sv[10] === 'number' ? sv[10] : 0;
    const vertRateMs = typeof sv[11] === 'number' ? sv[11] : 0;

    out.push({
      hex,
      flight: typeof sv[1] === 'string' ? sv[1].trim() : '',
      lat,
      lon,
      alt_baro: onGround
        ? 'ground'
        : baroAltM !== null
          ? Math.round(baroAltM * 3.28084)
          : undefined,
      alt_geom: geoAltM !== null ? Math.round(geoAltM * 3.28084) : undefined,
      gs: Math.round(velocityMs * 1.94384),
      track: trueTrack,
      baro_rate: Math.round(vertRateMs * 196.85),
      squawk: typeof sv[14] === 'string' ? sv[14] : undefined,
    });
  }
  return out;
}

function flyItalyProxyPlugin(apiKey: string): Plugin {
  return {
    name: 'flyitaly-proxy',
    configureServer(server) {
      server.middlewares.use('/api/flyitaly/traffic', async (req, res) => {
        if (req.method !== 'GET') {
          res.statusCode = 405;
          res.end(JSON.stringify({error: 'Method not allowed'}));
          return;
        }

        const errors: string[] = [];

        // Tier 1: FlyItalyADSB (requires X-Api-Key)
        if (apiKey) {
          try {
            const r1 = await fetch(FLYITALY_TRAFFIC_URL, {
              headers: {'X-Api-Key': apiKey, Accept: 'application/json'},
            });
            if (r1.ok) {
              const j1 = (await r1.json()) as ReadsbResponse;
              if (Array.isArray(j1.ac) && j1.ac.length > 0) {
                res.statusCode = 200;
                res.setHeader('Content-Type', 'application/json');
                res.setHeader('Cache-Control', 'no-store');
                res.end(JSON.stringify({provider: 'FlyItalyADSB', ac: j1.ac}));
                return;
              }
            } else {
              const body = await r1.text().catch(() => '');
              const msg = `FlyItalyADSB HTTP ${r1.status}: ${body || r1.statusText}`;
              console.warn(`[ADS-B Proxy] ${msg}`);
              errors.push(msg);
            }
          } catch (err) {
            const msg = `FlyItalyADSB: ${err instanceof Error ? err.message : 'fetch failed'}`;
            console.warn(`[ADS-B Proxy] ${msg}`);
            errors.push(msg);
          }
        }

        // Tier 2: adsb.lol (readsb v2 format, no API key needed)
        try {
          const r2 = await fetch(ADSBLOL_TRAFFIC_URL, {
            headers: {Accept: 'application/json'},
          });
          if (r2.ok) {
            const j2 = (await r2.json()) as ReadsbResponse;
            if (Array.isArray(j2.ac) && j2.ac.length > 0) {
              console.info(`[ADS-B Proxy] Tier 2 adsb.lol returned ${j2.ac.length} aircraft`);
              res.statusCode = 200;
              res.setHeader('Content-Type', 'application/json');
              res.setHeader('Cache-Control', 'no-store');
              res.end(JSON.stringify({provider: 'adsb.lol', ac: j2.ac}));
              return;
            }
          } else {
            const body = await r2.text().catch(() => '');
            const msg = `adsb.lol HTTP ${r2.status}: ${body || r2.statusText}`;
            console.warn(`[ADS-B Proxy] ${msg}`);
            errors.push(msg);
          }
        } catch (err) {
          const msg = `adsb.lol: ${err instanceof Error ? err.message : 'fetch failed'}`;
          console.warn(`[ADS-B Proxy] ${msg}`);
          errors.push(msg);
        }

        // Tier 3: Anonymous OpenSky Network
        try {
          const r3 = await fetch(OPENSKY_ANON_URL, {
            headers: {Accept: 'application/json'},
          });
          if (r3.ok) {
            const j3 = (await r3.json()) as {states?: unknown[][] | null};
            if (Array.isArray(j3.states) && j3.states.length > 0) {
              const ac = normalizeOpenSkyStates(j3.states);
              if (ac.length > 0) {
                console.info(`[ADS-B Proxy] Tier 3 OpenSky returned ${ac.length} aircraft`);
                res.statusCode = 200;
                res.setHeader('Content-Type', 'application/json');
                res.setHeader('Cache-Control', 'no-store');
                res.end(JSON.stringify({provider: 'OpenSky', ac}));
                return;
              }
            }
          } else {
            const body = await r3.text().catch(() => '');
            const msg = `OpenSky HTTP ${r3.status}: ${body || r3.statusText}`;
            console.warn(`[ADS-B Proxy] ${msg}`);
            errors.push(msg);
          }
        } catch (err) {
          const msg = `OpenSky: ${err instanceof Error ? err.message : 'fetch failed'}`;
          console.warn(`[ADS-B Proxy] ${msg}`);
          errors.push(msg);
        }

        // All three live feeds returned 0 aircraft or failed
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        res.end(
          JSON.stringify({
            provider: null,
            ac: [],
            error: errors.length > 0 ? errors.join(' | ') : '0 aircraft across all 3 live feeds',
          }),
        );
      });
    },
  };
}

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, __dirname, '');
  const flyItalyApiKey = env.FLYITALY_API_KEY || '';

  return {
    plugins: [
      react(),
      tailwindcss(),
      flyItalyProxyPlugin(flyItalyApiKey),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
