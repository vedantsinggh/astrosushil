/* eslint-disable no-unused-vars */
// KundliReport.jsx
import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import BasicDetails from './BasicDetails';
import BirthChart from './BirthCharts';
import DoshaSection from './DoshaSections';
import { useAstrologyStore } from '../../store/useAstrologyStore';
import { useRouter } from 'next/navigation';
import { Telescope } from 'lucide-react';
const TABS = ['Basic Details', 'Birth Chart', 'Dosha'];

function Tabs({ step, setStep }: { step: number; setStep: (step: number) => void }): React.JSX.Element {
  return (
    <div className="flex items-center gap-2 mb-6">
      {TABS.map((label, i) => (
        <button
          key={label}
          onClick={() => setStep(i)}
          className={`px-12 py-2.5 rounded-xl cursor-pointer text-sm font-semibold transition-all duration-200
            ${step === i ? 'bg-gold text-white shadow-md' : 'bg-secondary text-primary hover:bg-[#d4cdf5]'}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export default function KundliReport(): React.JSX.Element {
  const { kundli, formData } = useAstrologyStore();
  const [step, setStep] = useState(0);
  const router = useRouter();
  if (!kundli) {
    return (
      <div className="min-h-screen bg-[#f5f3ff] flex items-center justify-center px-4">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="text-center max-w-sm"
        >
          {/* Decorative */}
          <div className="w-20 h-20 rounded-full bg-secondary flex items-center justify-center mx-auto mb-5">
            <span className="text-4xl">Ã¢Å“Â¦</span>
          </div>
          <h3 className="font-heading text-2xl font-bold text-black mb-2">No Kundli Found</h3>
          <p className="text-sm text-black/45 mb-6 leading-relaxed">
            It seems like your kundli data has expired or hasn't been generated yet. Please fill in your birth
            details to generate your personalised Kundli.
          </p>
          <button
            onClick={() => router.push('/free-online-kundli/')}
            className="px-6 py-2.5 bg-primary text-white text-sm font-semibold rounded-xl hover:bg-primary/90 transition-colors shadow-md shadow-primary/20"
          >
            Generate Kundli
          </button>
        </motion.div>
      </div>
    );
  }

  const chart = kundli as Record<string, unknown>;
  const birth = (formData || {}) as Record<string, unknown>;
  const mergedData = {
    user: {
      name: birth.name || 'Ã¢â‚¬â€',
      dob: birth.dob || 'Ã¢â‚¬â€',
      birthTime:
        birth.hour != null && birth.min != null
          ? `${String(birth.hour).padStart(2, '0')}:${String(birth.min).padStart(2, '0')}`
          : 'Ã¢â‚¬â€',
      birthPlace: birth.place || 'Ã¢â‚¬â€',
      latitude: birth.latitude || 'Ã¢â‚¬â€',
      longitude: birth.longitude || 'Ã¢â‚¬â€',
    },
    astro_details: chart.astro_details,
    basic_panchang: chart.basic_panchang,
    planets: chart.planets,
    manglik: chart.manglik,
    kalsarpa_details: chart.kalsarpa_details,
    pitra_dosha_report: chart.pitra_dosha_report,
    sadhesati_current_status: chart.sadhesati_current_status,
    vimshottri_antar_vdasha: chart.vimshottri_antar_vdasha,
  };

  const sections: React.JSX.Element[] = [
    <BasicDetails key="basic" data={mergedData} />,
    <BirthChart key="chart" planets={Array.isArray(chart.planets) ? chart.planets : []} />,
    <DoshaSection key="dosha" data={mergedData} />,
  ];

  return (
    <div className="min-h-screen bg-[#f5f3ff] px-4 py-6 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto">
        <Tabs step={step} setStep={setStep} />

        <AnimatePresence mode="wait">
          <motion.div
            key={step}
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
          >
            {sections[step]}
          </motion.div>
        </AnimatePresence>

        {/* Footer nav */}
        <div className="flex items-center justify-between mt-12">
          {/* <button
            onClick={() => setStep(0)}
            className="flex items-center gap-2 px-5 py-2.5 rounded-xl border border-[#d4cdf5] bg-primary text-white text-sm font-semibold  cursor-pointer transition-colors"
          >
            See Paid Reports
          </button> */}
        </div>
      </div>
    </div>
  );
}
