// Version 12 folded the separate weather section into the greeting: the first
// weather section is merged into the greeting, or becomes one when there is none.
import type { DashboardSection } from '../../types/dashboardModels';

export function mergeGreetingAndWeatherSections(sections: DashboardSection[]) {
  const greetingsNormalized = sections.map((section) =>
    section.kind === 'greeting' && section.showWeather === undefined
      ? { ...section, showWeather: false }
      : section,
  );
  const greeting = greetingsNormalized.find((section) => section.kind === 'greeting');
  const firstWeather = greetingsNormalized.find((section) => section.kind === 'weather');
  if (!firstWeather) {
    return greetingsNormalized;
  }

  if (greeting) {
    const left = Math.min(greeting.layout.x, firstWeather.layout.x);
    const top = Math.min(greeting.layout.y, firstWeather.layout.y);
    const right = Math.max(
      greeting.layout.x + greeting.layout.w,
      firstWeather.layout.x + firstWeather.layout.w,
    );
    const bottom = Math.max(
      greeting.layout.y + greeting.layout.h,
      firstWeather.layout.y + firstWeather.layout.h,
    );

    const mergedGreeting: DashboardSection = {
      ...greeting,
      layout: {
        ...greeting.layout,
        i: greeting.id,
        x: left,
        y: top,
        w: Math.max(1, right - left),
        h: Math.max(1, bottom - top),
      },
      showWeather: true,
      weatherLayout: firstWeather.weatherLayout ?? greeting.weatherLayout ?? 'auto',
      weatherUnit: firstWeather.weatherUnit ?? greeting.weatherUnit ?? 'C',
      weatherShowCondition:
        firstWeather.weatherShowCondition ?? greeting.weatherShowCondition ?? true,
      weatherShowPrecipitation:
        firstWeather.weatherShowPrecipitation ?? greeting.weatherShowPrecipitation ?? true,
      weatherShowWind: firstWeather.weatherShowWind ?? greeting.weatherShowWind ?? true,
      weatherForecastType:
        firstWeather.weatherForecastType ?? greeting.weatherForecastType ?? 'daily',
      weatherForecastDays: firstWeather.weatherForecastDays ?? greeting.weatherForecastDays ?? 4,
      weatherForecastDensity:
        firstWeather.weatherForecastDensity ?? greeting.weatherForecastDensity ?? 'comfortable',
      weatherSecondaryInfo:
        firstWeather.weatherSecondaryInfo ?? greeting.weatherSecondaryInfo ?? 'auto',
      weatherCondition: firstWeather.weatherCondition ?? greeting.weatherCondition,
      weatherEntityId: firstWeather.weatherEntityId ?? greeting.weatherEntityId,
    };

    let mergedInserted = false;
    return greetingsNormalized.reduce<DashboardSection[]>((acc, section) => {
      if (section.kind === 'weather') {
        return acc;
      }
      if (section.id === greeting.id && !mergedInserted) {
        acc.push(mergedGreeting);
        mergedInserted = true;
        return acc;
      }
      if (section.id !== greeting.id) {
        acc.push(section);
      }
      return acc;
    }, []);
  }

  const convertedGreeting: DashboardSection = {
    ...firstWeather,
    kind: 'greeting',
    showWeather: true,
    titleAuto: true,
    subtitleAuto: true,
    weatherLayout: firstWeather.weatherLayout ?? 'auto',
    weatherUnit: firstWeather.weatherUnit ?? 'C',
    weatherShowCondition: firstWeather.weatherShowCondition ?? true,
    weatherShowPrecipitation: firstWeather.weatherShowPrecipitation ?? true,
    weatherShowWind: firstWeather.weatherShowWind ?? true,
    weatherForecastType: firstWeather.weatherForecastType ?? 'daily',
    weatherForecastDays: firstWeather.weatherForecastDays ?? 4,
    weatherForecastDensity: firstWeather.weatherForecastDensity ?? 'comfortable',
    weatherSecondaryInfo: firstWeather.weatherSecondaryInfo ?? 'auto',
  };

  let convertedInserted = false;
  return greetingsNormalized.reduce<DashboardSection[]>((acc, section) => {
    if (section.kind === 'weather') {
      if (!convertedInserted && section.id === firstWeather.id) {
        acc.push(convertedGreeting);
        convertedInserted = true;
      }
      return acc;
    }
    acc.push(section);
    return acc;
  }, []);
}
