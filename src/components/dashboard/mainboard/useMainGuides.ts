import { useMemo, useState } from 'react';
import { LayoutDashboard, Lightbulb, MousePointerClick, PanelRightOpen, PencilRuler, Plus, Settings2 } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import { isOnboardingCompleted, markOnboardingCompleted } from '../../../services/onboardingStorage';
import type { GuidedSetupStep } from '../../settings/GuidedSetupOverlay';

/** The welcome tour and the first-detail tour, each shown until dismissed. */

const MAIN_GUIDED_SETUP_STORAGE_KEYS = {
  welcome: 'ha.dashboard.onboarding.welcome.v1',
  context: 'ha.dashboard.onboarding.context.v1',
} as const;

type MainGuidedSetupKind = keyof typeof MAIN_GUIDED_SETUP_STORAGE_KEYS;

type GuideContent = {
  tag: string;
  heading: string;
  description: string;
  steps: GuidedSetupStep[];
  completeLabel?: string;
  skipLabel?: string;
};

function createMainGuidedSetupContent(t: ReturnType<typeof useI18n>['t']): Record<MainGuidedSetupKind, GuideContent> {
  return {
    welcome: {
      tag: t('home.guide.welcome.tag'), heading: t('home.guide.welcome.heading'), description: t('home.guide.welcome.description'),
      steps: [
        {
          id: 'overview',
          title: t('home.guide.overview.title'), description: t('home.guide.overview.description'), hint: t('home.guide.overview.hint'),
          icon: LayoutDashboard,
        },
        {
          id: 'edit-mode',
          title: t('home.guide.edit.title'), description: t('home.guide.edit.description'), hint: t('home.guide.edit.hint'),
          icon: PencilRuler,
          target: '[data-tour-target="edit-mode"]',
          actionLabel: t('home.guide.edit.action'),
        },
        {
          id: 'widget-catalog',
          title: t('home.guide.catalog.title'), description: t('home.guide.catalog.description'), hint: t('home.guide.catalog.hint'),
          icon: Plus,
          target: '[data-tour-target="widget-catalog"]',
          actionLabel: t('home.guide.catalog.action'),
          advanceOnTargetClick: true,
        },
        {
          id: 'catalog-light',
          title: t('home.guide.light.title'), description: t('home.guide.light.description'), hint: t('home.guide.light.hint'),
          icon: Lightbulb,
          target: '[data-tour-target="catalog-light"]',
          actionLabel: t('home.guide.light.action'),
          advanceOnTargetClick: true,
        },
        {
          id: 'catalog-add-light',
          title: t('home.guide.add.title'), description: t('home.guide.add.description'), hint: t('home.guide.add.hint'),
          icon: Plus,
          target: '[data-tour-target="catalog-confirm"]',
          actionLabel: t('home.guide.add.action'),
          advanceOnTargetClick: true,
        },
        {
          id: 'catalog-finish',
          title: t('home.guide.finish.title'), description: t('home.guide.finish.description'),
          icon: PanelRightOpen,
          target: '[data-tour-target="catalog-finish"]',
          actionLabel: t('home.guide.finish.action'),
          advanceOnTargetClick: true,
        },
        {
          id: 'builder-entity',
          title: t('home.guide.entity.title'), description: t('home.guide.entity.description'), hint: t('home.guide.entity.hint'),
          icon: Settings2,
          target: '[data-tour-target="builder-entity"]',
          actionLabel: t('home.guide.entity.action'),
          actionBehavior: 'continue',
        },
      ],
      completeLabel: t('home.guide.welcome.complete'), skipLabel: t('home.guide.closeGuide'),
    },
    context: {
      tag: t('home.guide.context.tag'), heading: t('home.guide.context.heading'), description: t('home.guide.context.description'),
      steps: [
        {
          title: t('home.guide.context.select.title'), description: t('home.guide.context.select.description'),
          icon: MousePointerClick,
        },
        {
          title: t('home.guide.context.info.title'), description: t('home.guide.context.info.description'), hint: t('home.guide.context.info.hint'),
          icon: PanelRightOpen,
        },
        {
          title: t('home.guide.context.change.title'), description: t('home.guide.context.change.description'),
          icon: LayoutDashboard,
        },
      ],
      completeLabel: t('home.guide.context.complete'), skipLabel: t('home.guide.close'),
    },
  };
}

export function useMainGuides({
  isEditMode,
  isToolPageOpen,
  isDeviceDetailOpen,
}: {
  isEditMode: boolean;
  // Consumption, automations or the app gallery: no detail tour there.
  isToolPageOpen: boolean;
  isDeviceDetailOpen: boolean;
}) {
  const { t } = useI18n();
  const [completedMainGuides, setCompletedMainGuides] = useState<Record<MainGuidedSetupKind, boolean>>(() => ({
    welcome: isOnboardingCompleted(MAIN_GUIDED_SETUP_STORAGE_KEYS.welcome),
    context: isOnboardingCompleted(MAIN_GUIDED_SETUP_STORAGE_KEYS.context),
  }));
  const mainGuidedSetupContent = useMemo(() => createMainGuidedSetupContent(t), [t]);
  const shouldShowContextGuide = !completedMainGuides.context && !isEditMode && !isToolPageOpen && isDeviceDetailOpen;
  const activeMainGuideKind: MainGuidedSetupKind | null = !completedMainGuides.welcome
    ? 'welcome'
    : shouldShowContextGuide
      ? 'context'
      : null;
  const activeMainGuide = activeMainGuideKind ? mainGuidedSetupContent[activeMainGuideKind] : null;
  // The welcome tour pointed at the freeform canvas builder, which the compact
  // Home replaced; only its steps that point at nothing still make sense.
  const activeMainGuideSteps = activeMainGuideKind === 'welcome'
    ? activeMainGuide?.steps.filter((step) => !step.target) ?? []
    : activeMainGuide?.steps ?? [];

  const dismissActiveMainGuide = () => {
    if (!activeMainGuideKind) {
      return;
    }
    markOnboardingCompleted(MAIN_GUIDED_SETUP_STORAGE_KEYS[activeMainGuideKind]);
    setCompletedMainGuides((current) => ({ ...current, [activeMainGuideKind]: true }));
  };

  return { activeMainGuide, activeMainGuideSteps, dismissActiveMainGuide };
}
