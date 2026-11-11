import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, m } from 'framer-motion';
import { ArrowLeft, Check, MapPin, ShieldAlert } from 'lucide-react';
import type { HaArea } from '../../services/haAreas';
import { useI18n } from '../../i18n/I18nProvider';
import type {
  HaDeviceRegistryEntry,
  HaEntityRegistryEntry,
} from '../../services/haRegistryPresentation';
import type { AccessDecision } from '../../security/dashboardAccess';
import type { GlassDropdownOption } from '../ui/GlassDropdown';
import {
  buildDeviceAreaCandidates,
  type DeviceAreaCandidate,
} from './deviceAreaAssignmentModel';
import { CandidateRow } from './deviceAreaAssistant/CandidateRow';

/**
 * What Home Assistant said about one write. The assistant never guesses: a
 * refused write keeps the row exactly as it was and shows why.
 */
export type DeviceAreaAssignmentResult =
  | { status: 'saved' }
  /** The account is not an administrator, so the registry write was refused. */
  | { status: 'unauthorized' }
  /** No live connection to write through. */
  | { status: 'offline' }
  | { status: 'failed' };

type SettingsDeviceAreaAssistantProps = {
  isOpen: boolean;
  onClose: () => void;
  deviceRegistry: HaDeviceRegistryEntry[];
  entityRegistry: HaEntityRegistryEntry[];
  areas: HaArea[];
  /** The `manage_rooms` decision, so the reason can be shown before the form. */
  access: AccessDecision;
  connected: boolean;
  onAssignArea: (deviceId: string, areaId: string) => Promise<DeviceAreaAssignmentResult>;
};

type PlacedRecord = { deviceId: string; deviceName: string; areaName: string };

/**
 * Counts how many candidates the assistant would offer, so a caller can label
 * its entry point without rendering the panel.
 */
export function countDeviceAreaCandidates({
  deviceRegistry,
  entityRegistry,
  areas,
}: {
  deviceRegistry: HaDeviceRegistryEntry[];
  entityRegistry: HaEntityRegistryEntry[];
  areas: HaArea[];
}): number {
  return buildDeviceAreaCandidates({
    devices: deviceRegistry,
    entities: entityRegistry,
    areas,
    unnamedLabel: '',
  }).candidates.length;
}

/**
 * Places devices in rooms, one confirmed write at a time.
 *
 * This is the only surface in Casa UI that writes to the Home Assistant device
 * registry. Three rules follow from that and are load bearing:
 *
 * - nothing is written on open, and nothing is written without a confirmation
 *   that names the device and the room;
 * - an area goes on the device, never on its entities, because entities inherit
 *   their device's area and one write beats nine;
 * - a refused write leaves the row untouched and says why.
 */
export function SettingsDeviceAreaAssistant({
  isOpen,
  onClose,
  deviceRegistry,
  entityRegistry,
  areas,
  access,
  connected,
  onAssignArea,
}: SettingsDeviceAreaAssistantProps) {
  const { locale, t } = useI18n();
  const [selectedAreaByDevice, setSelectedAreaByDevice] = useState<Record<string, string>>({});
  const [confirmingDeviceId, setConfirmingDeviceId] = useState<string | null>(null);
  const [savingDeviceId, setSavingDeviceId] = useState<string | null>(null);
  const [errorByDevice, setErrorByDevice] = useState<Record<string, string>>({});
  const [placed, setPlaced] = useState<PlacedRecord[]>([]);

  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [isOpen, onClose]);

  useEffect(() => {
    if (isOpen) return;
    setSelectedAreaByDevice({});
    setConfirmingDeviceId(null);
    setSavingDeviceId(null);
    setErrorByDevice({});
    setPlaced([]);
  }, [isOpen]);

  const report = useMemo(
    () =>
      buildDeviceAreaCandidates({
        devices: deviceRegistry,
        entities: entityRegistry,
        areas,
        unnamedLabel: t('settings.devices.unnamed'),
      }),
    [areas, deviceRegistry, entityRegistry, t],
  );

  const areaOptions = useMemo<GlassDropdownOption[]>(
    () =>
      areas
        .filter((area) => area.area_id && area.name)
        .map((area) => ({ id: area.area_id, name: area.name }))
        .sort((left, right) => left.name.localeCompare(right.name, locale)),
    [areas, locale],
  );

  if (typeof document === 'undefined') return null;

  const canAssign = access.allowed && connected;
  const permissionNotice = !access.allowed
    ? access.reason === 'identity_resolving'
      ? t('settings.deviceAreas.permission.resolving')
      : access.reason === 'admin_required'
        ? t('settings.deviceAreas.permission.adminRequired')
        : t('settings.deviceAreas.permission.unavailable')
    : !connected
      ? t('settings.deviceAreas.permission.offline')
      : null;

  const excludedCount = report.unplacedCount - report.candidates.length;

  const runAssignment = async (candidate: DeviceAreaCandidate, areaId: string) => {
    const areaName = areaOptions.find((option) => option.id === areaId)?.name ?? areaId;
    setSavingDeviceId(candidate.deviceId);
    setErrorByDevice((current) => {
      const { [candidate.deviceId]: _removed, ...rest } = current;
      return rest;
    });

    let result: DeviceAreaAssignmentResult;
    try {
      result = await onAssignArea(candidate.deviceId, areaId);
    } catch {
      result = { status: 'failed' };
    }

    setSavingDeviceId(null);
    if (result.status === 'saved') {
      setConfirmingDeviceId(null);
      setPlaced((current) => [
        { deviceId: candidate.deviceId, deviceName: candidate.name, areaName },
        ...current.filter((entry) => entry.deviceId !== candidate.deviceId),
      ]);
      return;
    }

    // Nothing changed in Home Assistant, so nothing changes in the list either.
    const message =
      result.status === 'unauthorized'
        ? t('settings.deviceAreas.error.unauthorized')
        : result.status === 'offline'
          ? t('settings.deviceAreas.error.offline')
          : t('settings.deviceAreas.error.failed');
    setErrorByDevice((current) => ({ ...current, [candidate.deviceId]: message }));
  };

  return createPortal(
    <AnimatePresence>
      {isOpen ? (
        <m.div
          className="fixed inset-0 z-[200] flex items-stretch justify-stretch p-0 md:items-center md:justify-center md:p-8"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
        >
          <div
            aria-hidden="true"
            onClick={onClose}
            className="absolute inset-0 bg-[color:var(--ui-scrim)]"
          />

          <m.div
            role="dialog"
            aria-modal="true"
            aria-label={t('settings.deviceAreas.title')}
            initial={{ opacity: 0, y: 18, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.985 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            className="ui-panel relative z-10 flex h-[100dvh] w-full min-h-0 max-w-none flex-col overflow-hidden rounded-none border-0 md:h-auto md:max-h-[calc(100dvh-4rem)] md:w-full md:max-w-xl md:rounded-[var(--ui-radius-sheet)] md:border"
          >
            <div className="shrink-0 border-b border-[color:var(--ui-border)] px-5 pb-4 pt-[calc(var(--app-safe-top)+1.25rem)] sm:px-6 md:pt-6">
              <button
                type="button"
                onClick={onClose}
                className="ui-button min-h-10 w-fit px-3 text-xs font-semibold"
              >
                <ArrowLeft size={15} />
                <span className="truncate">{t('settings.deviceAreas.back')}</span>
              </button>

              <div className="mt-4 flex items-center gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-[color:var(--ui-border)] bg-[color:rgb(var(--ui-accent-rgb)/0.12)] text-[color:rgb(var(--ui-accent-rgb)/0.9)]">
                  <MapPin size={18} />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-base font-semibold">{t('settings.deviceAreas.title')}</p>
                  <p className="mt-0.5 text-xs text-[color:var(--ui-text-secondary)]">
                    {t('settings.deviceAreas.count', { count: report.candidates.length })}
                  </p>
                </div>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-[calc(var(--app-safe-bottom)+1.5rem)] pt-4 sm:px-6">
              <p className="text-xs leading-relaxed text-[color:var(--ui-text-secondary)]">
                {t('settings.deviceAreas.intro')}
              </p>
              {excludedCount > 0 ? (
                <p className="mt-2 text-[11px] leading-relaxed text-[color:var(--ui-text-tertiary)]">
                  {t('settings.deviceAreas.excluded', {
                    count: excludedCount,
                    total: report.unplacedCount,
                  })}
                </p>
              ) : null}

              {permissionNotice ? (
                <div
                  role="status"
                  className="mt-3 flex items-start gap-2.5 rounded-xl border border-[color:color-mix(in_srgb,var(--ui-warning)_30%,transparent)] bg-[color:color-mix(in_srgb,var(--ui-warning)_10%,transparent)] px-3.5 py-3"
                >
                  <ShieldAlert size={15} className="mt-px shrink-0 text-[color:var(--ui-warning)]" aria-hidden />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[color:var(--ui-text-primary)]">
                      {t('settings.deviceAreas.permission.title')}
                    </p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-[color:var(--ui-text-secondary)]">
                      {permissionNotice}
                    </p>
                  </div>
                </div>
              ) : null}

              {placed.length > 0 ? (
                <ul className="mt-3 space-y-1.5">
                  {placed.map((entry) => (
                    <li
                      key={entry.deviceId}
                      className="flex items-center gap-2 rounded-xl border border-[color:color-mix(in_srgb,var(--ui-success)_28%,transparent)] bg-[color:color-mix(in_srgb,var(--ui-success)_10%,transparent)] px-3.5 py-2.5 text-xs text-[color:var(--ui-text-primary)]"
                    >
                      <Check size={14} className="shrink-0 text-[color:var(--ui-success)]" aria-hidden />
                      <span className="min-w-0 truncate">
                        {t('settings.deviceAreas.placed', {
                          device: entry.deviceName,
                          room: entry.areaName,
                        })}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}

              {areaOptions.length === 0 ? (
                <p className="mt-6 rounded-xl border border-[color:var(--ui-border)] px-4 py-6 text-center text-xs text-[color:var(--ui-text-secondary)]">
                  {t('settings.deviceAreas.noRooms')}
                </p>
              ) : report.candidates.length === 0 ? (
                <p className="mt-6 rounded-xl border border-[color:var(--ui-border)] px-4 py-6 text-center text-xs text-[color:var(--ui-text-secondary)]">
                  {t('settings.deviceAreas.empty')}
                </p>
              ) : (
                <ul
                  aria-label={t('settings.deviceAreas.listAria')}
                  className="dashboard-content-surface mt-3 overflow-hidden rounded-xl"
                >
                  {report.candidates.map((candidate) => (
                    <CandidateRow
                      key={candidate.deviceId}
                      candidate={candidate}
                      areaOptions={areaOptions}
                      selectedAreaId={
                        selectedAreaByDevice[candidate.deviceId] ??
                        candidate.suggestion?.areaId ??
                        ''
                      }
                      onSelectArea={(areaId) => {
                        setConfirmingDeviceId(null);
                        setSelectedAreaByDevice((current) => ({
                          ...current,
                          [candidate.deviceId]: areaId,
                        }));
                      }}
                      busy={savingDeviceId === candidate.deviceId}
                      disabled={!canAssign}
                      confirming={confirmingDeviceId === candidate.deviceId}
                      onRequestConfirm={() => setConfirmingDeviceId(candidate.deviceId)}
                      onCancelConfirm={() => setConfirmingDeviceId(null)}
                      onConfirm={() => {
                        const areaId =
                          selectedAreaByDevice[candidate.deviceId] ??
                          candidate.suggestion?.areaId ??
                          '';
                        if (areaId) void runAssignment(candidate, areaId);
                      }}
                      error={errorByDevice[candidate.deviceId] ?? null}
                    />
                  ))}
                </ul>
              )}
            </div>
          </m.div>
        </m.div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}

export default SettingsDeviceAreaAssistant;
