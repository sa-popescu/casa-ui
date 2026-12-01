/**
 * An automation Home Assistant keeps outside automations.yaml (a package, an
 * !include, another YAML file) cannot be edited from any interface. This
 * says where it is and, for an administrator, moves it into automations.yaml
 * through the Casa UI integration (automation_move.py), which copies both
 * files first and puts them back if the automation does not run afterwards.
 * Once moved, the editor opens it like any other.
 */
import { useEffect, useState } from 'react';
import { MoveRight } from 'lucide-react';
import type { HaApiCaller } from '../../../components/dashboard/mainboard/useAdminGuards';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import {
  HA_ADMIN_AUTOMATION_MOVE_TYPE,
  HA_ADMIN_AUTOMATION_SOURCE_TYPE,
  parseAutomationSource,
  parseMovedAutomation,
  type AutomationSource,
} from '../../../services/haAdminProtocol';

const REASONS: Record<string, TranslationKey> = {
  not_found: 'automations.haMove.reason.not_found',
  ambiguous: 'automations.haMove.reason.ambiguous',
  outside_config: 'automations.haMove.reason.outside_config',
  uses_tags: 'automations.haMove.reason.uses_tags',
  layout: 'automations.haMove.reason.layout',
  id_taken: 'automations.haMove.reason.id_taken',
  rolled_back: 'automations.haMove.reason.rolled_back',
  already_editable: 'automations.haMove.reason.already_editable',
};

function reasonText(reason: string | null, t: (key: TranslationKey) => string) {
  const key = reason ? REASONS[reason] : undefined;
  return key ? t(key) : null;
}

function errorText(error: unknown) {
  return error instanceof Error && error.message.trim() ? error.message.trim() : String(error);
}

type Checked = { status: 'checking' } | { status: 'unknown' } | { status: 'known'; source: AutomationSource };

type HaAutomationMoveProps = {
  entityId: string | null;
  canWrite: boolean;
  onCallApi?: HaApiCaller;
  onMoved: (configId: string) => void;
};

export function HaAutomationMove({ entityId, canWrite, onCallApi, onMoved }: HaAutomationMoveProps) {
  const { t } = useI18n();
  const [checked, setChecked] = useState<Checked>({ status: 'checking' });
  const [moving, setMoving] = useState(false);
  const [moveError, setMoveError] = useState<string | null>(null);
  const canAsk = Boolean(entityId && canWrite && onCallApi);

  useEffect(() => {
    if (!canAsk || !entityId || !onCallApi) {
      setChecked({ status: 'unknown' });
      return undefined;
    }
    let cancelled = false;
    setChecked({ status: 'checking' });
    onCallApi<unknown>({ type: HA_ADMIN_AUTOMATION_SOURCE_TYPE, entity_id: entityId }, { reportError: false, throwOnError: true }).then(
      (answer) => {
        if (cancelled) return;
        const source = parseAutomationSource(answer);
        setChecked(source ? { status: 'known', source } : { status: 'unknown' });
      },
      () => {
        // An integration older than this command: say what is known.
        if (!cancelled) setChecked({ status: 'unknown' });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [canAsk, entityId, onCallApi]);

  const move = async () => {
    if (!entityId || !onCallApi) return;
    setMoving(true);
    setMoveError(null);
    try {
      const answer = await onCallApi<unknown>(
        { type: HA_ADMIN_AUTOMATION_MOVE_TYPE, entity_id: entityId },
        { reportError: false, throwOnError: true },
      );
      const moved = parseMovedAutomation(answer);
      if (!moved) throw new Error(t('automations.haMove.failed'));
      onMoved(moved.id);
    } catch (error) {
      const message = errorText(error);
      setMoveError(reasonText(message, t) ?? t('automations.haMove.error', { message }));
    } finally {
      setMoving(false);
    }
  };

  const source = checked.status === 'known' ? checked.source : null;
  const why = source && !source.movable ? reasonText(source.reason, t) : null;

  return (
    <div className="cx-ha-automation__move" data-testid="ha-automation-yaml-only">
      <p className="cx-automations-notice">
        {source?.file
          ? t('automations.haMove.where', { file: source.file, line: String(source.line ?? '?') })
          : t('automations.haEdit.yamlOnly')}
      </p>
      {checked.status === 'checking' ? <p className="cx-ha-automation__hint">{t('automations.haMove.checking')}</p> : null}
      {source?.movable ? (
        <>
          <p className="cx-ha-automation__hint">{t('automations.haMove.explain')}</p>
          <button type="button" className="ui-button ui-button-primary" onClick={() => void move()} disabled={moving}>
            <MoveRight size={16} aria-hidden="true" />
            {moving ? t('automations.haMove.moving') : t('automations.haMove.action')}
          </button>
        </>
      ) : null}
      {why ? <p className="cx-ha-automation__hint">{why}</p> : null}
      {!canWrite && entityId ? <p className="cx-ha-automation__hint">{t('automations.haMove.adminOnly')}</p> : null}
      {moveError ? (
        <p className="cx-automations-notice" data-tone="danger" role="alert">
          {moveError}
        </p>
      ) : null}
    </div>
  );
}
