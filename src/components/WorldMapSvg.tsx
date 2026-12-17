'use client';

import { useState } from 'react';
import type { ParticipantPublic } from '@shared/types';
import { Globe } from 'lucide-react';
import { useTheme } from './ThemeProvider';

interface CityCoord {
  lat: number;
  lon: number;
}

const CITY_COORDS: Record<string, CityCoord> = {
  seattle: { lat: 47.6, lon: -122.3 },
  austin: { lat: 30.26, lon: -97.74 },
  chicago: { lat: 41.88, lon: -87.63 },
  'new york': { lat: 40.71, lon: -74.0 },
  nyc: { lat: 40.71, lon: -74.0 },
  brooklyn: { lat: 40.68, lon: -73.94 },
  toronto: { lat: 43.65, lon: -79.38 },
  denver: { lat: 39.74, lon: -104.99 },
  boston: { lat: 42.36, lon: -71.06 },
  'san francisco': { lat: 37.77, lon: -122.42 },
  'los angeles': { lat: 34.05, lon: -118.24 },
  london: { lat: 51.51, lon: -0.13 },
  paris: { lat: 48.86, lon: 2.35 },
  berlin: { lat: 52.52, lon: 13.4 },
  amsterdam: { lat: 52.37, lon: 4.9 },
  dublin: { lat: 53.35, lon: -6.26 },
  madrid: { lat: 40.42, lon: -3.7 },
  tokyo: { lat: 35.68, lon: 139.69 },
  singapore: { lat: 1.35, lon: 103.82 },
  sydney: { lat: -33.87, lon: 151.21 },
  melbourne: { lat: -37.81, lon: 144.96 },
  mumbai: { lat: 19.08, lon: 72.88 },
  bengaluru: { lat: 12.97, lon: 77.59 },
  bangalore: { lat: 12.97, lon: 77.59 },
  delhi: { lat: 28.61, lon: 77.21 },
  vancouver: { lat: 49.28, lon: -123.12 },
  montreal: { lat: 45.5, lon: -73.57 },
  miami: { lat: 25.76, lon: -80.19 },
  atlanta: { lat: 33.75, lon: -84.39 },
};

function resolveCityCoords(city: string): CityCoord {
  const lower = city.toLowerCase();
  for (const [key, coords] of Object.entries(CITY_COORDS)) {
    if (lower.includes(key)) return coords;
  }
  // Deterministic fallback inside mid-latitude land bands for unknown city names
  let hash = 0;
  for (let i = 0; i < lower.length; i++) {
    hash = (hash * 31 + lower.charCodeAt(i)) | 0;
  }
  const lat = ((Math.abs(hash) % 70) - 25);
  const lon = ((Math.abs(hash >> 4) % 240) - 120);
  return { lat, lon };
}

function projectToSvg(lat: number, lon: number): { x: number; y: number } {
  const x = ((lon + 180) / 360) * 800;
  const y = ((90 - lat) / 180) * 380;
  return { x, y };
}

/**
 * Lightweight inline SVG World Map showing ONLY participant city pins & counts.
 * Zero-knowledge guarantee: never draws lines, arcs, or pairings between cities.
 */
export function WorldMapSvg({
  participants,
}: {
  participants: ParticipantPublic[];
}) {
  const { theme } = useTheme();
  const [hoveredCity, setHoveredCity] = useState<{
    city: string;
    count: number;
  } | null>(null);

  const cityGroups = new Map<string, { city: string; count: number }>();
  for (const p of participants) {
    if (p.status !== 'ACTIVE') continue;
    const label = p.city?.trim();
    if (!label) continue;
    const key = label.toLowerCase();
    const existing = cityGroups.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      cityGroups.set(key, { city: label, count: 1 });
    }
  }

  const pins = Array.from(cityGroups.values()).map((g) => {
    const coords = resolveCityCoords(g.city);
    const { x, y } = projectToSvg(coords.lat, coords.lon);
    return { ...g, x, y };
  });

  const landFill = theme === 'midnight' ? 'rgba(255,255,255,0.12)' : 'rgba(27,94,63,0.16)';
  const landStroke = theme === 'midnight' ? 'rgba(255,255,255,0.22)' : 'rgba(27,94,63,0.32)';
  const pinColor = theme === 'midnight' ? '#F5C451' : '#D62839';

  return (
    <div className="sss-card rounded-2xl p-5 shadow-lg">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <Globe className="w-4 h-4 text-[#F5C451]" />
          <h3 className="font-display text-base font-bold">
            Cross-City Friend Map
          </h3>
        </div>
        <span className="text-[11px] sss-muted">
          {pins.length} {pins.length === 1 ? 'city' : 'cities'} · Cities only (no match arcs)
        </span>
      </div>

      <div className="relative rounded-xl sss-subtle p-2 overflow-hidden">
        <svg
          viewBox="0 0 800 380"
          role="img"
          aria-label="World map showing participant cities without pairings"
          className="w-full h-auto block"
        >
          {/* Subtle graticule */}
          <g stroke={landStroke} strokeWidth="0.5" strokeDasharray="3 4" opacity="0.5">
            <line x1="0" y1="190" x2="800" y2="190" />
            <line x1="400" y1="0" x2="400" y2="380" />
            <line x1="0" y1="95" x2="800" y2="95" />
            <line x1="0" y1="285" x2="800" y2="285" />
          </g>

          {/* Lightweight stylized continent silhouettes */}
          <g fill={landFill} stroke={landStroke} strokeWidth="1">
            {/* North America */}
            <path d="M75,70 L185,55 L255,75 L270,125 L235,165 L195,180 L175,205 L145,190 L115,155 L80,125 Z" />
            {/* South America */}
            <path d="M210,210 L270,220 L295,265 L265,335 L230,350 L215,295 L200,245 Z" />
            {/* Europe */}
            <path d="M365,65 L445,55 L465,95 L435,125 L385,125 L360,100 Z" />
            {/* Africa */}
            <path d="M370,140 L450,135 L490,185 L465,285 L425,310 L395,260 L365,200 Z" />
            {/* Asia */}
            <path d="M460,60 L665,55 L710,115 L675,175 L615,200 L545,190 L485,150 L460,110 Z" />
            {/* Australia */}
            <path d="M625,245 L705,245 L720,295 L665,315 L620,285 Z" />
          </g>

          {/* Glowing City Pins (No connecting lines!) */}
          {pins.map((pin) => (
            <g
              key={pin.city}
              transform={`translate(${pin.x}, ${pin.y})`}
              className="cursor-pointer"
              tabIndex={0}
              role="button"
              aria-label={`${pin.city}: ${pin.count} participant(s)`}
              onMouseEnter={() => setHoveredCity({ city: pin.city, count: pin.count })}
              onMouseLeave={() => setHoveredCity(null)}
              onFocus={() => setHoveredCity({ city: pin.city, count: pin.count })}
              onBlur={() => setHoveredCity(null)}
            >
              <circle r="11" fill={pinColor} opacity="0.25" />
              <circle r="5" fill={pinColor} stroke="#FFFFFF" strokeWidth="1.5" />
            </g>
          ))}
        </svg>

        {hoveredCity && (
          <div className="mt-2 rounded-lg sss-card px-3 py-1.5 text-xs flex items-center justify-between">
            <span className="font-semibold">{hoveredCity.city}</span>
            <span className="sss-muted">
              {hoveredCity.count} {hoveredCity.count === 1 ? 'participant' : 'participants'}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
