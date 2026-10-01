import { useEffect, useRef, useState } from 'react';

// After the slider is let go a player takes a moment to report its new
// volume; until it does (or for this long) the slider stays where it was left.
const PENDING_VOLUME_MS = 3_000;

type RadioVolumeSliderProps = {
  // 0..1, as the device or the player has it now.
  value: number;
  // This device follows the slider as it moves; a player is sent the level
  // once, when the slider is let go.
  live: boolean;
  label: string;
  className?: string;
  onChange: (value: number, options?: { final?: boolean }) => void;
};

export function RadioVolumeSlider({ value, live, label, className, onChange }: RadioVolumeSliderProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<number | null>(null);
  const [pending, setPending] = useState<number | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const liveRef = useRef(live);
  liveRef.current = live;

  useEffect(() => {
    if (pending === null) return undefined;
    if (Math.abs(pending - value) < 0.015) {
      setPending(null);
      return undefined;
    }
    const timer = window.setTimeout(() => setPending(null), PENDING_VOLUME_MS);
    return () => window.clearTimeout(timer);
  }, [pending, value]);

  // The native change event (React's onChange is the input event) comes when
  // the slider is let go, or at each arrow key press.
  useEffect(() => {
    const input = inputRef.current;
    if (!input) return undefined;
    const commit = () => {
      const next = Number(input.value) / 100;
      setDraft(null);
      if (!liveRef.current) setPending(next);
      onChangeRef.current(next, { final: true });
    };
    input.addEventListener('change', commit);
    return () => input.removeEventListener('change', commit);
  }, []);

  const percent = Math.round((draft ?? pending ?? value) * 100);
  return (
    <input
      ref={inputRef}
      type="range"
      className={className}
      min={0}
      max={100}
      step={1}
      value={percent}
      aria-label={label}
      aria-valuetext={`${percent}%`}
      onChange={(event) => {
        const next = Number(event.target.value) / 100;
        setDraft(next);
        if (liveRef.current) onChangeRef.current(next);
      }}
    />
  );
}
