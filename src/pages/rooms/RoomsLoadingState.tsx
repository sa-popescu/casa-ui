// What the Rooms page shows until Home Assistant's registries have arrived.
import GlassLoader from '../../components/ui/GlassLoader';
import { useRoomsTranslations } from '../../i18n/roomsTranslations';

export function RoomsLoadingState() {
  const rt = useRoomsTranslations();
  return (
    <div className="rooms-dashboard dashboard-page-scroll" aria-busy="true">
      <div className="dashboard-page-content dashboard-page-content-wide flex min-h-[calc(100dvh-5rem)] items-center justify-center">
        <GlassLoader
          size="lg"
          label={rt('loadingRooms')}
          description={rt('syncingRooms')}
        />
      </div>
    </div>
  );
}
