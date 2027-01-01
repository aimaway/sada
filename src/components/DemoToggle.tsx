import React, { useEffect } from 'react';
import { useDemo } from '../shared/DemoContext';
import { Play, Pause } from 'lucide-react';

export const DemoToggle: React.FC = () => {
  const { isDemoMode, toggleDemoMode } = useDemo();

  // Persistance du choix : le backend mock (shared/demoFallback) lit cette clé.
  useEffect(() => {
    try { localStorage.setItem('tombily_demo_mode', isDemoMode ? 'on' : 'off'); } catch {}
  }, [isDemoMode]);

  return (
    <button
      onClick={toggleDemoMode}
      className={`fixed right-0 top-1/2 z-50 flex items-center gap-1.5 rounded-l-full py-1.5 pl-3 pr-2 opacity-80 shadow-lg transition-all hover:opacity-100 ${
        isDemoMode
          ? 'bg-emerald-600 text-white hover:bg-emerald-700'
          : 'bg-slate-700 text-white hover:bg-slate-800'
      }`}
      title={isDemoMode ? 'Mode Démo Activé — cliquez pour passer en Live (API réelle)' : 'Mode Production — cliquez pour repasser en Démo'}
    >
      {isDemoMode ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
      <span className="font-medium text-xs">
        {isDemoMode ? 'Démo' : 'Live'}
      </span>
    </button>
  );
};
