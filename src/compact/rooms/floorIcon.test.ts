import { Building2, Car, House, HousePlus, Layers, MapPinHouse, Rows2, Rows3, Warehouse } from 'lucide-react';
import { describe, expect, it } from 'vitest';
import { getFloorIcon } from './floorIcon';

describe('getFloorIcon', () => {
  it('stands for every floor when there is none', () => {
    expect(getFloorIcon(undefined)).toBe(Layers);
  });

  it('reads Romanian floor names, with or without diacritics', () => {
    expect(getFloorIcon({ name: 'Parter' })).toBe(House);
    expect(getFloorIcon({ name: 'Etajul 1' })).toBe(Rows2);
    expect(getFloorIcon({ name: 'Etaj 2' })).toBe(Rows3);
    expect(getFloorIcon({ name: 'Etaj 9' })).toBe(Building2);
    expect(getFloorIcon({ name: 'Mansardă' })).toBe(HousePlus);
    expect(getFloorIcon({ name: 'Pod' })).toBe(HousePlus);
    expect(getFloorIcon({ name: 'Subsol' })).toBe(Warehouse);
    expect(getFloorIcon({ name: 'Demisol' })).toBe(Warehouse);
    expect(getFloorIcon({ name: 'Beci' })).toBe(Warehouse);
    expect(getFloorIcon({ name: 'Garaj' })).toBe(Car);
    expect(getFloorIcon({ name: 'Grădină' })).toBe(MapPinHouse);
    expect(getFloorIcon({ name: 'Primul etaj' })).toBe(Rows2);
  });

  it('keeps the Italian and English names it knew', () => {
    expect(getFloorIcon({ name: 'Piano terra' })).toBe(House);
    expect(getFloorIcon({ name: 'Primo piano' })).toBe(Rows2);
    expect(getFloorIcon({ name: 'Seminterrato' })).toBe(Warehouse);
    expect(getFloorIcon({ name: 'Ground floor' })).toBe(House);
  });

  it('prefers what the name says the floor is over its level', () => {
    expect(getFloorIcon({ name: 'Garaj', level: -1 })).toBe(Car);
    expect(getFloorIcon({ name: 'Casa', level: 0 })).toBe(House);
    expect(getFloorIcon({ name: 'Casa', level: -1 })).toBe(Warehouse);
  });

  it('matches short words only as words of their own', () => {
    // "pod" inside another word is not an attic.
    expect(getFloorIcon({ name: 'Podium' })).toBe(House);
  });
});
