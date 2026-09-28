import type { ReactNode } from 'react';
import './compact.css';

type HeadingLevel = 'h2' | 'h3';

type SectionHeaderProps = {
  title: string;
  // One short line next to the title: "23,6° · 41%", "2 on".
  meta?: ReactNode;
  // Usually a LinkButton, e.g. "Open".
  action?: ReactNode;
  as?: HeadingLevel;
  id?: string;
};

export function SectionHeader({ title, meta, action, as: Heading = 'h2', id }: SectionHeaderProps) {
  return (
    <div className="cx-section-header">
      <Heading id={id} className="cx-section-header__title">
        {title}
      </Heading>
      {meta ? <span className="cx-section-header__meta">{meta}</span> : null}
      {action ? <span className="cx-section-header__action">{action}</span> : null}
    </div>
  );
}

type LinkButtonProps = {
  children: ReactNode;
  onClick: () => void;
  ariaLabel?: string;
};

// A quiet text button in the accent colour, for "Open", "See all".
export function LinkButton({ children, onClick, ariaLabel }: LinkButtonProps) {
  return (
    <button type="button" className="cx-link-button" onClick={onClick} aria-label={ariaLabel}>
      {children}
    </button>
  );
}
