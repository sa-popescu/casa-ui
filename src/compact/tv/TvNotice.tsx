import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

type TvNoticeProps = {
  icon: LucideIcon;
  text: string;
  tone?: 'neutral' | 'warning';
  action?: ReactNode;
};

// Why there are no channels to show, in one plain sentence, and what to do.
export function TvNotice({ icon: Icon, text, tone = 'neutral', action }: TvNoticeProps) {
  return (
    <div className="cx-tv-notice" data-tone={tone} role="status">
      <span className="cx-tv-notice__icon cx-tone" data-tone={tone === 'warning' ? 'warning' : 'media'} aria-hidden="true">
        <Icon size={20} strokeWidth={2} />
      </span>
      <p className="cx-tv-notice__text">{text}</p>
      {action ? <div className="cx-tv-notice__action">{action}</div> : null}
    </div>
  );
}
