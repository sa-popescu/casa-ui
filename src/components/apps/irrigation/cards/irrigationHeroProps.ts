// What the irrigation hero and its phone overview are given: the same props.

export type IrrigationHeroProps = {
  masterTitle: string;
  /** True only while a zone entity reports on. */
  masterIsRunning: boolean;
  /** False while no zone points at an entity: then there is nothing to command. */
  masterControlAvailable: boolean;
  /** Null until an outdoor temperature sensor is configured and reporting. */
  temperature: number | null;
  /** Null until an outdoor humidity sensor is configured and reporting. */
  humidity: number | null;
  rainProbability?: number;
  rainStatusLabel: string;
  rainSummaryTitle: string;
  rainSummaryDescription: string;
  rainSensorEnabled: boolean;
  rainSensorSyncing: boolean;
  onRainSensorToggle: () => void;
  /**
   * Stops every zone that is running. There is deliberately no "start all":
   * opening every valve at once can ask for more water than the supply gives,
   * so starting stays on the zones themselves.
   */
  onPrimaryAction: () => void;
};
