// One weather figure on the irrigation hero photo.

import type { LucideIcon } from 'lucide-react';

export function HeroMetric({ icon: Icon, label, value }: { icon: LucideIcon; label: string; value: string }) {
  return (
    <div className="rounded-xl border border-white/15 bg-black/50 px-2 py-2.5 text-center sm:px-3 sm:py-3">
      <Icon className="mx-auto h-4 w-4 text-lime-200" strokeWidth={1.8} />
      <p className="mt-1 truncate text-[9px] text-white/58 sm:text-[10px]">{label}</p>
      <p className="mt-0.5 truncate text-xs font-semibold text-white sm:text-sm">{value}</p>
    </div>
  );
}
