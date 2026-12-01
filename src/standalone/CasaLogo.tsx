// Casa UI's mark (brand/icon.svg): a roof over four dashboard tiles.
export function CasaLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 256 256" className={className} aria-hidden focusable="false">
      <rect x="8" y="8" width="240" height="240" rx="56" fill="#2563eb" />
      <path
        d="M50 120 128 54l78 66"
        fill="none"
        stroke="#ffffff"
        strokeWidth="18"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect x="80" y="126" width="42" height="42" rx="10" fill="#ffffff" />
      <rect x="134" y="126" width="42" height="42" rx="10" fill="#ffffff" fillOpacity="0.7" />
      <rect x="80" y="180" width="42" height="42" rx="10" fill="#ffffff" fillOpacity="0.7" />
      <rect x="134" y="180" width="42" height="42" rx="10" fill="#ffffff" />
    </svg>
  );
}
