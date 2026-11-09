// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { formatNumberForLocale, translateForLocale } from '../../../i18n/I18nProvider';
import type { BuildingAccountData } from '../../../services/consumptionTypes';
import type { NumberFormatter, Translate } from '../consumptionFormat';
import { listBuildingIdentityFigures } from './buildingIdentityModel';

const t: Translate = (key, parameters) => translateForLocale('en', key, parameters);
const formatNumber: NumberFormatter = (value, options) => formatNumberForLocale('en', value, options);

const EMPTY_ACCOUNT: BuildingAccountData = {
  clientCode: null,
  apartment: null,
  declaredPeople: null,
  outstandingAmount: null,
  paymentDueDate: null,
  billedMonth: null,
  oldestUnpaidMonth: null,
  meterReadingSubmitted: null,
  meterReadingOpensOn: null,
  meterReadingClosesOn: null,
  previousMeterIndex: null,
  newMeterIndex: null,
  payments: [],
};

describe('the building account identity line', () => {
  it('lists the client code, the apartment and the people declared, in that order', () => {
    const figures = listBuildingIdentityFigures(
      { ...EMPTY_ACCOUNT, clientCode: 'AF97665', apartment: '12', declaredPeople: 3 },
      t,
      formatNumber,
    );
    expect(figures).toEqual([
      { key: 'clientCode', label: t('consumption.building.clientCode'), value: 'AF97665' },
      { key: 'apartment', label: t('consumption.building.apartment'), value: '12' },
      { key: 'declaredPeople', label: t('consumption.building.declaredPeople'), value: '3' },
    ]);
  });

  it('leaves out what the portal did not report', () => {
    expect(listBuildingIdentityFigures({ ...EMPTY_ACCOUNT, apartment: '12' }, t, formatNumber).map((figure) => figure.key)).toEqual([
      'apartment',
    ]);
    expect(listBuildingIdentityFigures(EMPTY_ACCOUNT, t, formatNumber)).toEqual([]);
  });

  it('keeps a declared zero, which is a value and not a gap', () => {
    expect(listBuildingIdentityFigures({ ...EMPTY_ACCOUNT, declaredPeople: 0 }, t, formatNumber)).toEqual([
      { key: 'declaredPeople', label: t('consumption.building.declaredPeople'), value: '0' },
    ]);
  });
});
