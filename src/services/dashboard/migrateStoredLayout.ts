// Brings a stored layout of any earlier version up to the current one, one
// version at a time. A layout from an unknown version comes back unchanged, and
// the caller decides what to do with it.
import {
  migrateStoredLayoutV1ToV2,
  migrateStoredLayoutV2ToV3,
  migrateStoredLayoutV3ToV4,
} from './layoutMigrationsToV4';
import {
  migrateStoredLayoutV4ToV5,
  migrateStoredLayoutV5ToV6,
  migrateStoredLayoutV6ToV7,
  migrateStoredLayoutV7ToV8,
  migrateStoredLayoutV8ToV9,
} from './layoutMigrationsToV9';
import { migrateStoredLayoutV9ToV10, migrateStoredLayoutV10ToV11 } from './layoutMigrationsToV11';
import {
  migrateStoredLayoutV11ToV12,
  migrateStoredLayoutV12ToV13,
  migrateStoredLayoutV13ToV14,
} from './layoutMigrationsToV14';
import type { StoredLayout } from './storedLayout';

export function migrateStoredLayoutToCurrent(parsed: StoredLayout): StoredLayout {
  const migratedV2 = parsed.version === 1 ? migrateStoredLayoutV1ToV2(parsed) : parsed;
  const migratedV3 = migratedV2.version === 2 ? migrateStoredLayoutV2ToV3(migratedV2) : migratedV2;
  const migratedV4 = migratedV3.version === 3 ? migrateStoredLayoutV3ToV4(migratedV3) : migratedV3;
  const migratedV5 = migratedV4.version === 4 ? migrateStoredLayoutV4ToV5(migratedV4) : migratedV4;
  const migratedV6 = migratedV5.version === 5 ? migrateStoredLayoutV5ToV6(migratedV5) : migratedV5;
  const migratedV7 = migratedV6.version === 6 ? migrateStoredLayoutV6ToV7(migratedV6) : migratedV6;
  const migratedV8 = migratedV7.version === 7 ? migrateStoredLayoutV7ToV8(migratedV7) : migratedV7;
  const migratedV9 = migratedV8.version === 8 ? migrateStoredLayoutV8ToV9(migratedV8) : migratedV8;
  const migratedV10 = migratedV9.version === 9 ? migrateStoredLayoutV9ToV10(migratedV9) : migratedV9;
  const migratedV11 = migratedV10.version === 10 ? migrateStoredLayoutV10ToV11(migratedV10) : migratedV10;
  const migratedV12 = migratedV11.version === 11 ? migrateStoredLayoutV11ToV12(migratedV11) : migratedV11;
  const migratedV13 = migratedV12.version === 12 ? migrateStoredLayoutV12ToV13(migratedV12) : migratedV12;
  const hydrated = migratedV13.version === 13 ? migrateStoredLayoutV13ToV14(migratedV13) : migratedV13;
  return hydrated;
}
