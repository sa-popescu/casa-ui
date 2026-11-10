// The name an integration is shown under, from its domain.

/**
 * The integration's name from its domain: "music_assistant" reads "Music
 * Assistant". Home Assistant keeps the real names in manifests the panel
 * cannot read; a few acronyms are spelled the way people know them.
 */
const INTEGRATION_NAMES: Readonly<Record<string, string>> = {
  zha: 'Zigbee (ZHA)',
  mqtt: 'MQTT',
  hacs: 'HACS',
  upnp: 'UPnP',
  tplink: 'TP-Link',
  esphome: 'ESPHome',
  homekit: 'HomeKit',
  homekit_controller: 'HomeKit',
  zwave_js: 'Z-Wave',
  hassio: 'Supervisor',
  lg_thinq: 'LG ThinQ',
};

export function integrationLabel(domain: string) {
  return (
    INTEGRATION_NAMES[domain] ??
    domain
      .split('_')
      .filter(Boolean)
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' ')
  );
}
