import { useId } from 'react';
import './animatedWeatherIcon.css';

/**
 * Home Assistant's weather conditions drawn in colour, with a slow movement
 * of their own: the sun's rays turn, clouds drift, rain and snow fall, a
 * storm flashes. Still when the system asks for reduced motion (the CSS only
 * animates under prefers-reduced-motion: no-preference) or when `animated` is
 * false, as in the hourly strip. Decorative: the caller says the condition.
 */

export type WeatherIconVariant =
  | 'sun'
  | 'moon'
  | 'cloud-sun'
  | 'cloud-moon'
  | 'cloud'
  | 'rain'
  | 'pouring'
  | 'storm'
  | 'snow'
  | 'fog'
  | 'wind'
  | 'alert';

export function weatherIconVariant(condition: string | undefined, night = false): WeatherIconVariant {
  switch (condition) {
    case 'sunny':
      return night ? 'moon' : 'sun';
    case 'clear-night':
      return 'moon';
    case 'partlycloudy':
      return night ? 'cloud-moon' : 'cloud-sun';
    case 'cloudy':
      return 'cloud';
    case 'rainy':
      return 'rain';
    case 'pouring':
      return 'pouring';
    case 'lightning':
    case 'lightning-rainy':
      return 'storm';
    case 'snowy':
    case 'snowy-rainy':
    case 'hail':
      return 'snow';
    case 'fog':
      return 'fog';
    case 'windy':
    case 'windy-variant':
      return 'wind';
    case 'exceptional':
      return 'alert';
    default:
      return 'cloud';
  }
}

const RAY_ANGLES = [0, 45, 90, 135, 180, 225, 270, 315];

// A cloud whose bottom edge sits at `bottom`, spanning about 47 units wide.
function cloudPath(dx: number, bottom: number) {
  return `M${20 + dx} ${bottom}h26a10 10 0 0 0 0-20 14 14 0 0 0-27-4A10 10 0 0 0 ${20 + dx} ${bottom}z`;
}

function Sun({ cx, cy, r, rays }: { cx: number; cy: number; r: number; rays: [number, number] }) {
  return (
    <g className="cx-wxicon__sun">
      <g className="cx-wxicon__rays">
        {RAY_ANGLES.map((angle) => (
          <line
            key={angle}
            x1={cx}
            y1={cy - rays[0]}
            x2={cx}
            y2={cy - rays[1]}
            transform={`rotate(${angle} ${cx} ${cy})`}
          />
        ))}
      </g>
      <circle className="cx-wxicon__core" cx={cx} cy={cy} r={r} />
    </g>
  );
}

function Moon({ cx, cy, r, maskId }: { cx: number; cy: number; r: number; maskId: string }) {
  return (
    <g className="cx-wxicon__moon">
      <mask id={maskId}>
        <rect width="64" height="64" fill="white" />
        <circle cx={cx + r * 0.55} cy={cy - r * 0.45} r={r * 0.85} fill="black" />
      </mask>
      <circle className="cx-wxicon__moon-body" cx={cx} cy={cy} r={r} mask={`url(#${maskId})`} />
    </g>
  );
}

function Stars() {
  return (
    <g className="cx-wxicon__stars">
      <path className="cx-wxicon__star" d="M49 10l1.4 3.1 3.1 1.4-3.1 1.4L49 19l-1.4-3.1-3.1-1.4 3.1-1.4z" />
      <path className="cx-wxicon__star cx-wxicon__star--late" d="M54 25l1 2 2 1-2 1-1 2-1-2-2-1 2-1z" />
    </g>
  );
}

function Drops({ count }: { count: 3 | 5 }) {
  const xs = count === 3 ? [24, 34, 44] : [20, 27, 34, 41, 48];
  return (
    <g className="cx-wxicon__drops">
      {xs.map((x, index) => (
        <line key={x} className={`cx-wxicon__drop cx-wxicon__drop--${index % 3}`} x1={x} y1="42" x2={x - 3} y2="50" />
      ))}
    </g>
  );
}

export function AnimatedWeatherIcon({
  condition,
  night = false,
  size = 64,
  animated = true,
  className,
}: {
  condition: string | undefined;
  night?: boolean;
  size?: number;
  animated?: boolean;
  className?: string;
}) {
  const maskId = `cx-wx-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const variant = weatherIconVariant(condition, night);

  let art;
  switch (variant) {
    case 'sun':
      art = <Sun cx={32} cy={32} r={12} rays={[18, 26]} />;
      break;
    case 'moon':
      art = (
        <>
          <Stars />
          <Moon cx={28} cy={34} r={17} maskId={maskId} />
        </>
      );
      break;
    case 'cloud-sun':
      art = (
        <>
          <Sun cx={23} cy={22} r={9} rays={[13, 19]} />
          <path className="cx-wxicon__cloud cx-wxicon__drift" d={cloudPath(6, 52)} />
        </>
      );
      break;
    case 'cloud-moon':
      art = (
        <>
          <Moon cx={24} cy={22} r={12} maskId={maskId} />
          <path className="cx-wxicon__cloud cx-wxicon__drift" d={cloudPath(6, 52)} />
        </>
      );
      break;
    case 'rain':
    case 'pouring':
      art = (
        <>
          <path className="cx-wxicon__cloud cx-wxicon__cloud--rain" d={cloudPath(0, 38)} />
          <Drops count={variant === 'pouring' ? 5 : 3} />
        </>
      );
      break;
    case 'storm':
      art = (
        <>
          <path className="cx-wxicon__cloud cx-wxicon__cloud--storm" d={cloudPath(0, 36)} />
          <polygon className="cx-wxicon__bolt" points="31,36 25,49 32,49 28,61 42,43 34,43 38,36" />
        </>
      );
      break;
    case 'snow':
      art = (
        <>
          <path className="cx-wxicon__cloud" d={cloudPath(0, 38)} />
          <g className="cx-wxicon__flakes">
            <circle className="cx-wxicon__flake cx-wxicon__flake--0" cx="24" cy="46" r="2.6" />
            <circle className="cx-wxicon__flake cx-wxicon__flake--1" cx="34" cy="50" r="2.6" />
            <circle className="cx-wxicon__flake cx-wxicon__flake--2" cx="44" cy="46" r="2.6" />
          </g>
        </>
      );
      break;
    case 'fog':
      art = (
        <>
          <path className="cx-wxicon__cloud cx-wxicon__cloud--fog" d={cloudPath(0, 40)} />
          <g className="cx-wxicon__mist">
            <line className="cx-wxicon__mist-line" x1="14" y1="47" x2="46" y2="47" />
            <line className="cx-wxicon__mist-line cx-wxicon__mist-line--late" x1="20" y1="55" x2="52" y2="55" />
          </g>
        </>
      );
      break;
    case 'wind':
      art = (
        <g className="cx-wxicon__wind">
          <path className="cx-wxicon__gust" d="M10 25h28a6 6 0 1 0-6-6" />
          <path className="cx-wxicon__gust cx-wxicon__gust--1" d="M8 37h38a6 6 0 1 1-6 6" />
          <path className="cx-wxicon__gust cx-wxicon__gust--2" d="M16 49h20" />
        </g>
      );
      break;
    case 'alert':
      art = (
        <g className="cx-wxicon__alert">
          <path d="M32 10 56 52H8z" />
          <line x1="32" y1="26" x2="32" y2="38" />
          <circle cx="32" cy="45" r="1.8" />
        </g>
      );
      break;
    default:
      art = (
        <>
          <path className="cx-wxicon__cloud cx-wxicon__cloud--back cx-wxicon__drift-slow" d={cloudPath(-6, 36)} />
          <path className="cx-wxicon__cloud cx-wxicon__drift" d={cloudPath(4, 50)} />
        </>
      );
  }

  return (
    <span
      className={className ? `cx-wxicon ${className}` : 'cx-wxicon'}
      data-variant={variant}
      data-animated={animated || undefined}
      aria-hidden="true"
    >
      <svg width={size} height={size} viewBox="0 0 64 64" focusable="false">
        {art}
      </svg>
    </span>
  );
}
