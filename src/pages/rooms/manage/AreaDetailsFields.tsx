// The details of a Home Assistant area under the room form's disclosure: its
// floor, icon, voice aliases, picture, and the sensors that give its
// temperature and humidity.
import type { Dispatch, SetStateAction } from 'react';
import GlassDropdown, { type GlassDropdownOption } from '../../../components/ui/GlassDropdown';
import { useRoomsTranslations } from '../../../i18n/roomsTranslations';
import type { HaFloorEntry } from '../haRegistryModel';
import { ROOM_FORM_INPUT_CLASS } from '../roomFormClasses';
import type { AreaCreationDraft } from '../roomFormsModel';

export function AreaDetailsFields({
  draft,
  setDraft,
  floors,
}: {
  draft: AreaCreationDraft;
  setDraft: Dispatch<SetStateAction<AreaCreationDraft>>;
  floors: HaFloorEntry[];
}) {
  const rt = useRoomsTranslations();
  return (
    <div className="cx-rooms-fields">
      <div className="cx-rooms-field">
        <span>{rt('floor')}</span>
        <GlassDropdown
          ariaLabel={rt('floor')}
          portalZIndex={280}
          options={[
            { id: '', name: rt('noFloor') },
            ...floors.map<GlassDropdownOption>((floor) => ({ id: floor.floor_id, name: floor.name })),
          ]}
          selected={
            draft.floorId
              ? { id: draft.floorId, name: floors.find((floor) => floor.floor_id === draft.floorId)?.name ?? draft.floorId }
              : { id: '', name: rt('noFloor') }
          }
          onChange={(option) =>
            setDraft((current) => ({ ...current, floorId: option.id }))
          }
        />
      </div>
      <label className="cx-rooms-field">
        {rt('icon')}
        <input
          value={draft.icon}
          onChange={(event) =>
            setDraft((current) => ({ ...current, icon: event.target.value }))
          }
          placeholder="mdi:sofa"
          className={ROOM_FORM_INPUT_CLASS}
        />
      </label>
      <label className="cx-rooms-field">
        {rt('aliases')}
        <input
          value={draft.aliases}
          onChange={(event) =>
            setDraft((current) => ({ ...current, aliases: event.target.value }))
          }
          placeholder={rt('aliasesExample')}
          className={ROOM_FORM_INPUT_CLASS}
        />
        <span className="cx-rooms-hint">{rt('aliasesDescription')}</span>
      </label>
      <label className="cx-rooms-field">
        {rt('image')}
        <input
          value={draft.picture}
          onChange={(event) =>
            setDraft((current) => ({ ...current, picture: event.target.value }))
          }
          placeholder="/local/rooms/studio.jpg"
          className={ROOM_FORM_INPUT_CLASS}
        />
      </label>
      <label className="cx-rooms-field">
        {rt('temperatureEntity')}
        <input
          list="room-temperature-entities"
          value={draft.temperatureEntityId}
          onChange={(event) =>
            setDraft((current) => ({
              ...current,
              temperatureEntityId: event.target.value,
            }))
          }
          placeholder="sensor.studio_temperature"
          className={ROOM_FORM_INPUT_CLASS}
        />
      </label>
      <label className="cx-rooms-field">
        {rt('humidityEntity')}
        <input
          list="room-humidity-entities"
          value={draft.humidityEntityId}
          onChange={(event) =>
            setDraft((current) => ({
              ...current,
              humidityEntityId: event.target.value,
            }))
          }
          placeholder="sensor.studio_humidity"
          className={ROOM_FORM_INPUT_CLASS}
        />
      </label>
    </div>
  );
}
