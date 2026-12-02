import React from 'react';
import { X, Sparkles, Compass, MousePointerClick, ShieldCheck, Layers, ArrowRight } from 'lucide-react';

export const DEMO_TUTORIAL_STEPS = [
  {
    icon: Compass,
    title: '1. Switch Between Departments',
    description:
      'Use the Department Switcher in the top amber bar or the left sidebar to jump between Front Office, Housekeeping, F&B, Finance, Inventory, HR, Spa, Concierge, Engineering, and Executive BI.',
  },
  {
    icon: MousePointerClick,
    title: '2. Test Real Hotel Workflows',
    description:
      'Create a reservation, check a guest in or out, update room statuses, post folio charges, or explore reports. Every module is interactive.',
  },
  {
    icon: Layers,
    title: '3. Pre-Loaded Sample Data',
    description:
      'You are signed in as Demo Manager (General Manager) with sample rooms, guests, reservations, rate plans, and packages ready to explore.',
  },
  {
    icon: ShieldCheck,
    title: '4. Safe Client-Side Sandbox',
    description:
      'Everything runs in your browser. Nothing is saved to any live database — refreshing or clicking "Exit demo" resets the sandbox.',
  },
] as const;

interface DemoTutorialModalProps {
  open: boolean;
  onClose: () => void;
}

export function DemoTutorialModal({ open, onClose }: DemoTutorialModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="demo-tutorial-title"
    >
      <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl overflow-hidden">
        <div className="px-6 py-5 bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Sparkles size={18} />
            <h2 id="demo-tutorial-title" className="font-serif font-bold text-lg">
              How to Use the SELEDA Demo
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close tutorial"
            className="p-1.5 rounded-xl bg-slate-950/10 hover:bg-slate-950/20 transition cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        <div className="p-6 space-y-4">
          {DEMO_TUTORIAL_STEPS.map((step) => {
            const Icon = step.icon;
            return (
              <div
                key={step.title}
                className="flex items-start gap-3.5 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/60"
              >
                <div className="p-2 rounded-xl bg-amber-400/15 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5">
                  <Icon size={16} />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    {step.title}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    {step.description}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        <div className="px-6 py-4 bg-slate-50 dark:bg-slate-900/80 border-t border-slate-200 dark:border-slate-800 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 rounded-xl bg-slate-900 dark:bg-amber-400 text-white dark:text-slate-950 text-xs font-bold hover:opacity-90 transition flex items-center gap-2 cursor-pointer"
          >
            <span>Start Exploring</span>
            <ArrowRight size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}
