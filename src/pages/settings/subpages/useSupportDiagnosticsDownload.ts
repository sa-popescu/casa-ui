// The support diagnostics download on the Advanced page: an aggregate report
// of the installation saved as a JSON file, and whether it was downloaded.
// The flag lives with the page entry, so the confirmation outlasts a visit
// to another Settings page.

import { useState } from 'react';
import type { DeviceHealthSnapshot } from '../../../components/settings/deviceHealthModel';
import { useDashboardSecurity } from '../../../security/dashboardAccess';
import {
  buildSupportDiagnostics,
  createSupportDiagnosticsFilename,
  serializeSupportDiagnostics,
} from '../../../services/supportDiagnostics';
import type { DashboardSection, Widget } from '../../../types/dashboardModels';
import type { SettingsHouse } from '../settingsPageTypes';

export type SupportDiagnosticsDownload = {
  diagnosticsDownloaded: boolean;
  handleDownloadSupportDiagnostics: () => void;
};

export function useSupportDiagnosticsDownload({
  house,
  sections,
  widgets,
  deviceHealthSnapshots,
}: {
  house: SettingsHouse;
  sections: DashboardSection[];
  widgets: Widget[];
  deviceHealthSnapshots: DeviceHealthSnapshot[];
}): SupportDiagnosticsDownload {
  const security = useDashboardSecurity();
  // A flag of its own, so the confirmation shows in every language; it used to
  // be recognised by the Italian wording of actionFeedback.
  const [diagnosticsDownloaded, setDiagnosticsDownloaded] = useState(false);

  const handleDownloadSupportDiagnostics = () => {
    let embedded = false;
    try {
      embedded = window.self !== window.top;
    } catch {
      embedded = true;
    }
    const report = buildSupportDiagnostics({
      appVersion: __APP_VERSION__,
      haStatus: house.status,
      connectionErrorPresent: Boolean(house.error),
      identityAuthenticated: security.identityStatus === 'authenticated',
      isOwner: security.user?.isOwner,
      isAdmin: security.user?.isAdmin,
      embedded,
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight,
        pixelRatio: window.devicePixelRatio,
      },
      states: house.states,
      entityRegistry: house.entityRegistry,
      deviceRegistry: house.deviceRegistry,
      areaCount: house.areas.length,
      sections,
      widgets,
      deviceHealth: deviceHealthSnapshots,
    });
    const blob = new Blob([serializeSupportDiagnostics(report)], {
      type: 'application/json',
    });
    const objectUrl = URL.createObjectURL(blob);
    const revokeObjectUrl = URL.revokeObjectURL.bind(URL);
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = createSupportDiagnosticsFilename(report.generatedAt);
    anchor.click();
    window.setTimeout(() => revokeObjectUrl(objectUrl), 0);
    setDiagnosticsDownloaded(true);
  };

  return { diagnosticsDownloaded, handleDownloadSupportDiagnostics };
}
