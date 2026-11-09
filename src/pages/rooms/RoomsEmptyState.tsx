// What the Rooms page shows when Home Assistant reports no areas: rooms are
// never invented, so the page says how to make one.
import { House } from 'lucide-react';
import { useRoomsTranslations } from '../../i18n/roomsTranslations';

export function RoomsEmptyState() {
  const rt = useRoomsTranslations();
  return (
    <div className="rooms-dashboard dashboard-page-scroll">
      <div className="dashboard-page-content dashboard-page-content-wide flex min-h-[calc(100dvh-5rem)] items-center justify-center px-4">
        <section className="dashboard-content-surface flex w-full max-w-xl flex-col items-center rounded-xl px-6 py-10 text-center sm:px-10 sm:py-12">
          <span className="inline-flex h-14 w-14 items-center justify-center rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-text-secondary)]">
            <House size={24} />
          </span>
          <h1 className="mt-5 text-2xl font-semibold tracking-tight text-[color:var(--ui-text-primary)]">
              {rt('noRooms')}
          </h1>
          <p className="mt-2 max-w-md text-sm leading-relaxed text-[color:var(--ui-text-secondary)]">
              {rt('noRoomsDescription')}
          </p>
          <p className="mt-5 text-xs font-medium text-[color:var(--ui-text-tertiary)]">
            {rt('noRoomsHint')}
          </p>
        </section>
      </div>
    </div>
  );
}
