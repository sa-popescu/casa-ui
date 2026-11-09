// The full-width action button at the foot of a System page card.

import type React from 'react';

export function LiquidButton({
  children,
  onClick,
  disabled,
  tone = 'primary',
  className = '',
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  tone?: 'primary' | 'neutral';
  className?: string;
}) {
  const toneClass =
    tone === 'primary'
      ? 'border-[color:rgb(var(--ui-accent-rgb)/0.3)] bg-[color:rgb(var(--ui-accent-rgb)/0.16)] text-[color:var(--ui-text-primary)] hover:bg-[color:rgb(var(--ui-accent-rgb)/0.22)]'
      : 'border-[color:var(--ui-border)] bg-[color:var(--ui-surface-glass)] text-[color:var(--ui-text-primary)] hover:bg-[color:var(--ui-surface-glass-strong)]';
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-semibold transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-45 ${toneClass} ${className}`}
    >
      {children}
    </button>
  );
}
