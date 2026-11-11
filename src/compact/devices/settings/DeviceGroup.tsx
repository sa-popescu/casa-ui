// The "device" group of a device's page: its name, and forgetting it
// (administrators).
import { useEffect, useId, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import { DEVICE_MAX_NAME_LENGTH, type DeviceInfo } from '../../../services/deviceProtocol';
import { FIELD_CLASS, Group } from '../deviceSettingsUi';

export function DeviceGroup({
  device,
  isAdmin,
  onRename,
  onForget,
}: {
  device: DeviceInfo;
  isAdmin: boolean;
  onRename: (name: string) => void;
  onForget: () => void;
}) {
  const { t } = useI18n();
  const nameId = useId();
  const [draftName, setDraftName] = useState(device.name);
  const [confirmForget, setConfirmForget] = useState(false);
  // The name follows the device once it took the new one.
  useEffect(() => setDraftName(device.name), [device.name]);
  const name = draftName.trim();
  // Nothing to offer: it is away, and forgetting it is for administrators.
  if (!device.online && !isAdmin) return null;
  return (
    <Group title={t('devices.section.device')}>
      {/* A device keeps its own name, so it has to be there to take a new one. */}
      {device.online ? (
        <li className="px-4 py-3">
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (name && name !== device.name) onRename(name);
            }}
          >
            <label htmlFor={nameId} className="shrink-0 text-sm font-medium text-[color:var(--ui-text-primary)]">
              {t('devices.rename')}
            </label>
            <input
              id={nameId}
              className={`${FIELD_CLASS} min-w-[10rem] flex-1`}
              value={draftName}
              maxLength={DEVICE_MAX_NAME_LENGTH}
              autoComplete="off"
              onChange={(event) => setDraftName(event.target.value)}
            />
            <button type="submit" className="ui-button" disabled={!name || name === device.name}>
              {t('devices.rename.save')}
            </button>
          </form>
        </li>
      ) : null}
      {isAdmin ? (
        <li className="flex flex-wrap items-center gap-2 px-4 py-3">
          {isAdmin ? (
            confirmForget ? (
              <button type="button" className="ui-button ui-button-danger" onClick={onForget}>
                {t('devices.forget.confirm')}
              </button>
            ) : (
              <button type="button" className="ui-button" onClick={() => setConfirmForget(true)}>
                <Trash2 size={15} aria-hidden="true" />
                {t('devices.forget', { name: device.name })}
              </button>
            )
          ) : null}
        </li>
      ) : null}
    </Group>
  );
}
