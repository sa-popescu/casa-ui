/**
 * Under which heading an entity is listed in the builder's pickers, by domain.
 */
import type { Translate } from '../automationTypes';

export function eventGroupByDomain(domain: string, t: Translate) {
  if (domain === 'sun') {
    return t('automations.group.schedule');
  }
  if (domain === 'binary_sensor' || domain === 'lock' || domain === 'cover') {
    return t('automations.group.entrances');
  }
  return t('automations.group.presence');
}

export function actionGroupByDomain(domain: string, t: Translate) {
  if (domain === 'light' || domain === 'switch') {
    return t('automations.group.lighting');
  }
  if (domain === 'climate' || domain === 'fan') {
    return t('automations.group.climate');
  }
  if (domain === 'lock' || domain === 'automation') {
    return t('automations.group.security');
  }
  if (domain === 'media_player') {
    return t('automations.group.media');
  }
  return t('automations.group.scene');
}
