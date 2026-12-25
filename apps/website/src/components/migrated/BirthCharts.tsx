'use client';

import { motion } from 'framer-motion';
import { Loader2 } from 'lucide-react';
import { useEffect } from 'react';
import { useAstrologyStore } from '../../store/useAstrologyStore';

type Planet = { house?: number; name?: string; sign?: string };
type BirthChartProps = { planets?: Planet[] };
type Point = { x: number; y: number };
type ChartResponse = { birth_chart?: { chart_url?: string } };

const HOUSE_POLYGONS = [
  [1, '200,0 400,0 300,100'],
  [2, '400,0 500,100 400,200 300,100'],
  [3, '400,0 600,0 500,100'],
  [4, '500,100 600,0 600,200'],
  [5, '500,100 600,200 500,300'],
  [6, '500,300 600,200 600,400'],
  [7, '500,300 600,400 400,400 300,300'],
  [8, '300,300 400,400 200,400'],
  [9, '100,300 200,400 0,400'],
  [10, '0,200 100,300 0,400'],
  [11, '0,0 100,100 0,200'],
  [12, '0,0 200,0 100,100'],
] as const;
const HOUSE_LABELS: Record<number, Point> = {
  1: { x: 300, y: 65 },
  2: { x: 400, y: 155 },
  3: { x: 520, y: 65 },
  4: { x: 555, y: 190 },
  5: { x: 520, y: 295 },
  6: { x: 555, y: 390 },
  7: { x: 300, y: 390 },
  8: { x: 200, y: 390 },
  9: { x: 70, y: 390 },
  10: { x: 28, y: 295 },
  11: { x: 28, y: 145 },
  12: { x: 100, y: 65 },
};

function buildHouseMap(planets: Planet[]): Record<number, string[]> {
  return planets.reduce<Record<number, string[]>>((map, planet) => {
    if (typeof planet.house !== 'number') return map;
    const names = map[planet.house] ?? [];
    map[planet.house] = [...names, (planet.name ?? '').slice(0, 2).toUpperCase()];
    return map;
  }, {});
}

export default function BirthChart({ planets = [] }: BirthChartProps) {
  const { formData, birthChart, generateBirthChart, loading } = useAstrologyStore();
  useEffect(() => {
    void generateBirthChart({
      latitude: formData?.latitude,
      longitude: formData?.longitude,
      dob: formData?.dob,
      hour: Number.parseInt(String(formData?.hour ?? ''), 10),
      min: Number.parseInt(String(formData?.min ?? ''), 10),
      ...(formData?.timezone ? { timezone: formData.timezone } : {}),
      label: 'birth_chart',
    });
  }, []);
  const response = birthChart as ChartResponse | null | undefined;
  const chartUrl = response?.birth_chart?.chart_url;
  const houseMap = buildHouseMap(planets);
  const ascendant = planets.find((planet) => planet.name === 'Ascendant');
  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
      <div className="bg-white border border-[#e0d9f5] rounded-2xl overflow-hidden mb-4">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#ede8f8]">
          <div className="flex items-center gap-2.5">
            <span className="w-0.75 h-3.5 rounded-full bg-primary inline-block" />
            <span className="text-sm font-bold text-black">North Indian Birth Chart</span>
          </div>
          {ascendant && (
            <span className="text-xs text-black/40">
              Ascendant: <span className="font-semibold text-primary">{ascendant.sign}</span>
            </span>
          )}
        </div>
        <div className="flex items-center justify-center p-8 bg-[#faf8ff] min-h-64">
          {loading && !chartUrl ? (
            <div className="flex flex-col items-center gap-3">
              <Loader2 className="w-8 h-8 text-primary animate-spin" />
              <p className="text-xs text-black/40">Generating your birth chart...</p>
            </div>
          ) : chartUrl ? (
            <motion.img
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.4 }}
              src={chartUrl}
              alt="Birth Chart"
              className="w-full max-w-lg rounded-xl border border-[#e0d9f5] shadow-sm"
            />
          ) : (
            <svg viewBox="0 0 600 400" className="w-full max-w-lg" style={{ maxHeight: 420 }}>
              <rect width="600" height="400" fill="white" stroke="#c4b8f0" strokeWidth="1.5" />
              {HOUSE_POLYGONS.map(([house, points]) => (
                <polygon
                  key={house}
                  points={points}
                  fill={houseMap[house]?.length ? '#f5f0ff' : 'white'}
                  stroke="#c4b8f0"
                  strokeWidth="1"
                />
              ))}
              <polygon
                points="100,100 300,0 500,100 500,300 300,400 100,300"
                fill="#f0ecfc"
                stroke="#c4b8f0"
                strokeWidth="1"
              />
              <polygon
                points="200,100 400,100 500,200 400,300 200,300 100,200"
                fill="#e8e0fc"
                stroke="#a99fd4"
                strokeWidth="1"
              />
              <text x="300" y="192" textAnchor="middle" fontSize="11" fill="#534AB7" fontWeight="600">
                {ascendant?.sign ?? '—'}
              </text>
              <text x="300" y="208" textAnchor="middle" fontSize="9" fill="#a99fd4">
                Ascendant
              </text>
              {Object.entries(HOUSE_LABELS).map(([house, point]) => (
                <text
                  key={house}
                  x={point.x}
                  y={point.y}
                  textAnchor="middle"
                  fontSize="9"
                  fill="#c4b8f0"
                  fontWeight="500"
                >
                  {house}
                </text>
              ))}
              {Object.entries(houseMap).map(([house, names]) => {
                const point = HOUSE_LABELS[Number(house)];
                return point
                  ? names.map((name, index) => (
                      <text
                        key={`${house}-${name}`}
                        x={point.x}
                        y={point.y + 14 + index * 13}
                        textAnchor="middle"
                        fontSize="10"
                        fill="#100D42"
                        fontWeight="600"
                      >
                        {name}
                      </text>
                    ))
                  : null;
              })}
            </svg>
          )}
        </div>
      </div>
    </motion.div>
  );
}
