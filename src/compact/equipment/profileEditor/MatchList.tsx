import { X } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { CandidateDevice } from '../appliances/applianceModel';
import type { CompiledProfile } from '../profiles/compileProfile';
import { useConditionText } from './ConditionEditor';

/**
 * Which devices of the house the profile being edited recognises, redone on
 * every change, and why: which condition met each requirement, which hints
 * added to the score, and which profile each device ends up with (another
 * profile may fit better). The devices it does not recognise say what is
 * missing.
 */

type Props = {
  devices: readonly CandidateDevice[];
  profile: CompiledProfile;
  // The profile each device gets with the draft in place.
  winners: ReadonlyMap<string, string>;
  profileName: (id: string) => string;
};

export function MatchList({ devices, profile, winners, profileName }: Props) {
  const { t } = useI18n();
  const says = useConditionText();
  const match = profile.match;
  const explain = profile.explain;
  if (!match || !explain) return <p className="cx-pe-hint">{t('equipment.types.matches.generic')}</p>;

  const rows = devices.map((device) => ({ device, result: explain(device.facts), winner: winners.get(device.id) ?? null }));
  const matched = rows.filter((row) => row.result.score !== null).sort((left, right) => (right.result.score ?? 0) - (left.result.score ?? 0));
  const others = rows.filter((row) => row.result.score === null);
  const taken = matched.filter((row) => row.winner === profile.id).length;

  return (
    <div className="cx-pe-matches">
      <p className="cx-pe-status" role="status">
        {t('equipment.types.matches.count', { count: matched.length, total: devices.length })}
        {matched.length !== taken ? ` ${t('equipment.types.matches.taken', { count: taken })}` : ''}
      </p>
      <ul className="cx-eq-rows">
        {matched.map(({ device, result, winner }) => (
          <li key={device.id} className="cx-eq-row cx-eq-row--stacked">
            <span className="cx-eq-row__text">
              <span>
                {device.name}
                <span className="cx-eq-badge" data-tone={winner === profile.id ? 'ok' : undefined}>
                  {winner === profile.id
                    ? t('equipment.types.matches.gets')
                    : winner
                      ? t('equipment.types.matches.loses', { name: profileName(winner) })
                      : t('equipment.types.matches.notAppliance')}
                </span>
              </span>
              <span className="cx-eq-muted">
                {[
                  ...match.require.map((group, index) => {
                    const held = group.findIndex((_, position) => result.groups[index]?.[position]);
                    return held >= 0 ? says(group[held]!) : '';
                  }),
                  ...(match.signals ?? []).filter((_, index) => result.signals[index]).map((signal) => `+ ${says(signal.when)}`),
                ]
                  .filter(Boolean)
                  .join(' · ')}
                {` · ${t('equipment.types.matches.score', { score: result.score ?? 0 })}`}
              </span>
            </span>
          </li>
        ))}
      </ul>
      {matched.length === 0 ? <p className="cx-pe-hint">{t('equipment.types.matches.none')}</p> : null}
      {others.length > 0 ? (
        <details className="cx-eq-details">
          <summary>{t('equipment.types.matches.others', { count: others.length })}</summary>
          <ul className="cx-pe-reasons">
            {others.map(({ device, result }) => {
              const excluded = (match.exclude ?? []).find((_, index) => result.excludes[index]);
              const missing = match.require.find((_, index) => !result.groups[index]?.some(Boolean));
              return (
                <li key={device.id}>
                  <X size={14} aria-hidden="true" />
                  <span>
                    <strong>{device.name}</strong>
                    {': '}
                    {excluded
                      ? t('equipment.types.matches.excluded', { what: says(excluded) })
                      : missing
                        ? t('equipment.types.matches.missing', { what: missing.map(says).join(t('equipment.types.says.or')) })
                        : ''}
                  </span>
                </li>
              );
            })}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
