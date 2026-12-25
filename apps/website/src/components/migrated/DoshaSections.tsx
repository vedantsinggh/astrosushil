'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { useState, type ReactNode } from 'react';
import { useAstrologyStore } from '../../store/useAstrologyStore';

type Json = Record<string, unknown>;
type DoshaProps = { data?: Json | null };
const text = (value: unknown, fallback = '—'): string =>
  typeof value === 'string' || typeof value === 'number' ? String(value) : fallback;
const bool = (value: unknown): boolean => value === true;

function EmptyState() {
  return (
    <div className="flex items-center justify-center py-12">
      <p className="text-xs text-black/30">No data available</p>
    </div>
  );
}
function InfoRow({ label, value, highlight = false }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div className="flex items-stretch border-b border-[#f3f0fb] last:border-0 rounded-lg overflow-hidden">
      <span className="text-xs text-black/50 w-36 shrink-0 px-4 py-2.5 bg-[#F4EEFF]">{label}</span>
      <span
        className={`text-xs font-semibold px-4 py-2.5 flex-1 text-right ${highlight ? 'text-red-500' : 'text-black'}`}
      >
        {value}
      </span>
    </div>
  );
}
function Table({ data, rows }: { data: Json | null; rows: Array<[string, unknown, boolean?]> }) {
  if (!data) return <EmptyState />;
  return (
    <div className="p-5 space-y-3">
      {rows.map(([label, value, highlight]) => (
        <InfoRow key={label} label={label} value={text(value)} highlight={highlight} />
      ))}
    </div>
  );
}
function Sadhesati({ data }: { data: Json | null }) {
  if (!data) return <EmptyState />;
  const phases = Array.isArray(data.sadhesati_phases)
    ? data.sadhesati_phases
    : Array.isArray(data.phases)
      ? data.phases
      : [];
  return (
    <div className="p-5 space-y-3">
      <InfoRow
        label="Is Sadhesati"
        value={data.sadhesati_phase ? 'Yes' : 'No'}
        highlight={bool(data.is_sadhesati)}
      />
      <InfoRow label="Phase" value={text(data.sadhesati_phase)} />
      <InfoRow label="Report" value={text(data.report)} />
      <InfoRow
        label="Current Phase"
        value={data.is_undergoing_sadhesati == null ? '—' : bool(data.is_undergoing_sadhesati) ? 'Yes' : 'No'}
      />
      <InfoRow label="Moon Sign" value={text(data.moon_sign)} />
      <InfoRow label="Saturn Sign" value={text(data.saturn_sign)} />
      {phases.length > 0 && (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-xs" style={{ minWidth: 380 }}>
            <thead>
              <tr className="bg-[#faf8ff] border-b border-[#ede8f8]">
                {['Phase', 'Start', 'End', 'Type'].map((head) => (
                  <th
                    key={head}
                    className="text-left px-3 py-2.5 text-[10px] font-bold text-black/30 uppercase tracking-wider"
                  >
                    {head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {phases.map((phase, index) => {
                const row = typeof phase === 'object' && phase !== null ? (phase as Json) : {};
                return (
                  <tr key={index} className={`border-b border-[#f3f0fb] ${index % 2 ? 'bg-[#fdf9ff]' : ''}`}>
                    <td className="px-3 py-2.5 font-semibold text-black">{text(row.phase ?? row.name)}</td>
                    <td className="px-3 py-2.5 font-mono text-black/60">
                      {text(row.start ?? row.start_date)}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-black/60">{text(row.end ?? row.end_date)}</td>
                    <td className="px-3 py-2.5 text-black/50">{text(row.type)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const tabs = [
  { id: 'mangal', label: 'Mangal Dosha' },
  { id: 'sadhesati', label: 'Sadhesati' },
] as const;
type TabId = (typeof tabs)[number]['id'];
export default function DoshaSection({ data }: DoshaProps) {
  const [activeTab, setActiveTab] = useState<TabId>('mangal');
  useAstrologyStore();
  const root = data ?? {};
  const mangal = asJson(root.manglik);
  const sadhesati = asJson(root.sadhesati_current_status);
  const content: Record<TabId, ReactNode> = {
    mangal: (
      <Table
        data={mangal}
        rows={[
          ['Is Manglik', bool(mangal?.is_present) ? 'Yes' : 'No', bool(mangal?.is_present)],
          ['Manglik Percentage', mangal?.percentage_manglik_present],
          ['Manglik Status', mangal?.manglik_status],
          ['Manglik Reason', mangal?.manglik_reason],
          ['Report', mangal?.manglik_report],
          ['Consideration', mangal?.consideration],
        ]}
      />
    ),
    sadhesati: <Sadhesati data={sadhesati} />,
  };
  const present =
    activeTab === 'mangal' ? bool(mangal?.is_present) : bool(sadhesati?.is_undergoing_sadhesati);
  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
      <div className="flex gap-2 flex-wrap mb-4">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`px-4 py-2 rounded-full text-xs font-semibold border ${activeTab === tab.id ? 'bg-primary text-white border-primary' : 'bg-white text-black/50 border-[#d4cdf5]'}`}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div className="bg-white border border-[#e0d9f5] rounded-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#ede8f8]">
          <span className="text-sm font-bold text-black">
            {tabs.find((tab) => tab.id === activeTab)?.label}
          </span>
          <span className="text-[10px] text-black/30 font-medium">
            {present ? 'Dosha Present' : 'No Dosha'}
          </span>
        </div>
        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, x: 12 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -12 }}
          >
            {content[activeTab]}
          </motion.div>
        </AnimatePresence>
      </div>
    </motion.div>
  );
}
function asJson(value: unknown): Json | null {
  return typeof value === 'object' && value !== null ? (value as Json) : null;
}
