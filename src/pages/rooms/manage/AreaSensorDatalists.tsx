// The suggestions the area form's temperature and humidity fields offer: the
// sensors that look like one, by name.
type SensorOption = { entityId: string; name: string };

export function AreaSensorDatalists({
  temperatureOptions,
  humidityOptions,
}: {
  temperatureOptions: SensorOption[];
  humidityOptions: SensorOption[];
}) {
  return (
    <>
      <datalist id="room-temperature-entities">
        {temperatureOptions.map((entity) => (
          <option key={entity.entityId} value={entity.entityId}>
            {entity.name}
          </option>
        ))}
      </datalist>
      <datalist id="room-humidity-entities">
        {humidityOptions.map((entity) => (
          <option key={entity.entityId} value={entity.entityId}>
            {entity.name}
          </option>
        ))}
      </datalist>
    </>
  );
}
