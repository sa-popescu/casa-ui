import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Coffee,
  Droplet,
  Fan,
  Flame,
  Lightbulb,
  Minus,
  Plug,
  Plus,
  Power,
  Snowflake,
  Sun,
  Thermometer,
  Tv,
  Users,
  Video,
  Wind,
} from 'lucide-react';
import {
  DetailSheet,
  LinkButton,
  SectionHeader,
  SegmentedControl,
  StatusChip,
  Switch,
  Tile,
  TileGrid,
} from '../components/compact';

// Development-only page (see App.tsx): the compact components composed as on
// the redesign mockup, in either appearance, so they can be screenshotted and
// compared. Copy is fixed sample data on purpose and never ships.

type Appearance = 'dark' | 'light';
type AcMode = 'auto' | 'cool' | 'heat' | 'dry' | 'fan';

function readAppearance(): Appearance {
  return new URLSearchParams(window.location.search).get('appearance') === 'light' ? 'light' : 'dark';
}

export default function CompactPreview() {
  const [appearance] = useState<Appearance>(readAppearance);
  const [kitchenOn, setKitchenOn] = useState(true);
  const [sheetOpen, setSheetOpen] = useState(() => new URLSearchParams(window.location.search).has('sheet'));
  const [mode, setMode] = useState<AcMode>('auto');
  const [displayLights, setDisplayLights] = useState(true);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dashboard-theme-dark', appearance === 'dark');
    root.classList.toggle('dashboard-theme-light', appearance === 'light');
  }, [appearance]);

  const stepper = (
    <>
      <button type="button" className="cx-icon-button" style={{ width: 36, height: 36, borderRadius: 10 }} aria-label="Scade temperatura">
        <Minus size={16} aria-hidden="true" />
      </button>
      <span style={{ width: 40, textAlign: 'center' }}>25°</span>
      <button type="button" className="cx-icon-button" style={{ width: 36, height: 36, borderRadius: 10 }} aria-label="Crește temperatura">
        <Plus size={16} aria-hidden="true" />
      </button>
    </>
  );

  return (
    <main
      style={{ minHeight: '100vh', background: 'var(--ui-bg-canvas)', color: 'var(--ui-text-primary)', fontFamily: 'var(--ui-font-system)' }}
      className="flex flex-col gap-6 px-4 py-5 sm:px-7"
    >
      <header className="flex items-baseline gap-3">
        <h1 className="dashboard-page-title m-0">Acasă</h1>
        <span style={{ fontSize: 13, color: 'var(--ui-text-secondary)' }}>Luni, 28 septembrie</span>
      </header>

      <div className="flex gap-2 overflow-x-auto">
        <StatusChip icon={Sun} value="19°" label="Însorit afară" />
        <StatusChip icon={Thermometer} value="23,6° · 41%" label="în casă" />
        <StatusChip icon={Users} value="1 din 3" label="acasă" />
        <StatusChip icon={AlertTriangle} tone="warning" value="Umidificator: rezervor gol" onClick={() => undefined} />
      </div>

      <section className="flex flex-col gap-2.5">
        <SectionHeader title="Pornite acum" meta="2" />
        <TileGrid>
          <Tile
            name="Lumină ambientală"
            status={kitchenOn ? 'Bucătărie · Pornită' : 'Bucătărie · Stinsă'}
            icon={Lightbulb}
            tone={kitchenOn ? 'light' : 'off'}
            isOn={kitchenOn}
            onToggle={() => setKitchenOn((value) => !value)}
            toggleLabel="Comută lumina ambientală"
            onOpen={() => undefined}
          />
          <Tile name="Litiera Ákos" status="Debara · 0 W" icon={Plug} tone="power" isOn onToggle={() => undefined} onOpen={() => undefined} />
        </TileGrid>
      </section>

      <div className="grid gap-x-8 gap-y-6 lg:grid-cols-2">
        <section className="flex flex-col gap-2.5">
          <SectionHeader title="Sufragerie" meta="25° · 1 indisponibil" action={<LinkButton onClick={() => undefined}>Deschide</LinkButton>} />
          <TileGrid>
            <Tile name="Aer condiționat" status="Oprit · interior 25°" icon={Snowflake} wide onToggle={() => setSheetOpen(true)} onOpen={() => setSheetOpen(true)} trailing={stepper} />
            <Tile name="Sony Bravia" status="Se redă" icon={Tv} tone="media" isOn onToggle={() => undefined} onOpen={() => undefined} />
            <Tile name="TV sufragerie" status="Oprit · Chromecast" icon={Tv} onToggle={() => undefined} onOpen={() => undefined} />
          </TileGrid>
        </section>

        <section className="flex flex-col gap-2.5">
          <SectionHeader title="Dormitor" meta="23,6° · 41% · 3 indisponibile" action={<LinkButton onClick={() => undefined}>Deschide</LinkButton>} />
          <TileGrid>
            <Tile name="Ventilator tavan" status="Oprit · 16%" icon={Fan} onToggle={() => undefined} onOpen={() => undefined} />
            <Tile name="Încălzire" status="Căldură · setat 22°" icon={Flame} tone="heat" isOn onToggle={() => undefined} onOpen={() => undefined} />
            <Tile name="Bebe" status="Cameră · live cu sunet" icon={Video} onOpen={() => undefined} />
            <Tile name="Aparat lapte praf" status="Oprit" icon={Coffee} onToggle={() => undefined} onOpen={() => undefined} />
            <Tile name="Bedroom TV" status="Indisponibil" icon={Tv} tone="unavailable" />
          </TileGrid>
        </section>

        <section className="flex flex-col gap-2.5">
          <SectionHeader title="General" meta="35% umiditate" />
          <TileGrid>
            <Tile name="Umidificator LV600S" status="Rezervor gol · umple-l ca să pornească" icon={Droplet} tone="warning" wide onOpen={() => undefined} trailing={<span>35%</span>} />
          </TileGrid>
        </section>
      </div>

      <DetailSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="Aer condiționat"
        subtitle="Sufragerie · Oprit · interior 25°"
        icon={Snowflake}
        tone="cool"
        closeLabel="Închide"
      >
        <div className="flex items-center justify-between px-1">
          <button type="button" className="cx-icon-button" style={{ width: 56, height: 56 }} aria-label="Scade temperatura"><Minus size={22} aria-hidden="true" /></button>
          <div className="flex flex-col items-center">
            <span style={{ fontSize: 'var(--ui-type-value)', fontWeight: 600, lineHeight: 1, letterSpacing: '-0.02em' }}>25°</span>
            <span style={{ fontSize: 13, color: 'var(--ui-text-secondary)' }}>temperatura setată</span>
          </div>
          <button type="button" className="cx-icon-button" style={{ width: 56, height: 56 }} aria-label="Crește temperatura"><Plus size={22} aria-hidden="true" /></button>
        </div>
        <button type="button" className="flex h-12 items-center justify-center gap-2 rounded-xl font-semibold" style={{ background: 'var(--ui-accent-strong)', color: 'var(--ui-accent-contrast)' }}>
          <Power size={18} aria-hidden="true" />Pornește
        </button>
        <SegmentedControl<AcMode>
          label="Mod"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'auto', label: 'Auto', icon: Sun },
            { value: 'cool', label: 'Răcire', icon: Snowflake },
            { value: 'heat', label: 'Căldură', icon: Flame },
            { value: 'dry', label: 'Uscare', icon: Droplet },
            { value: 'fan', label: 'Ventilație', icon: Wind },
          ]}
        />
        <div className="flex items-center rounded-xl px-3.5" style={{ minHeight: 48, border: '1px solid var(--ui-border)' }}>
          <span className="flex-1" style={{ fontSize: 14 }}>Lumini afișaj</span>
          <Switch checked={displayLights} onChange={setDisplayLights} label="Lumini afișaj" />
        </div>
      </DetailSheet>
    </main>
  );
}
