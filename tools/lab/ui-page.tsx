// Every part of app/ui in its states, to be looked at: /tools/lab/ui.html (development only).
import '../../app/ui/base.css';
import './ui-page.css';
import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { Card } from '../../app/api/types.ts';
import { TABS, type TabId } from '../../app/core/contracts.ts';
import { initI18n, t } from '../../app/i18n/index.ts';
import { api } from '../../app/state/api.ts';
import { Button, btn, IconButton } from '../../app/ui/Button.tsx';
import { Chip, Field, Notice, Segment, Spinner, Stepper } from '../../app/ui/controls.tsx';
import { Footer } from '../../app/ui/Footer.tsx';
import { Header } from '../../app/ui/Header.tsx';
import { HouseCard } from '../../app/ui/HouseCard.tsx';
import { Icon } from '../../app/ui/Icon.tsx';
import { ICONS, type IconName } from '../../app/ui/icons.ts';
import { ProvincePicker } from '../../app/ui/ProvincePicker.tsx';
import { Sheet } from '../../app/ui/Sheet.tsx';
import { Tabs } from '../../app/ui/Tabs.tsx';
import { TeaGlass } from '../../app/ui/TeaGlass.tsx';
import { toast } from '../../app/ui/toast.ts';

const blank: Card = {
  id: '0000000000',
  name: 'Çınaraltı Konağı',
  author: 'Gülşen',
  province: 37,
  style: 'safranbolu',
  remixOf: null,
  usta: 82,
  rating: { count: 0, avg: null },
  views: 0,
  remixes: 0,
  created: 0,
  updated: 0,
  thumb: null,
  og: null,
};

function Lab() {
  const [tab, setTab] = useState<TabId>('cephe'),
    [size, setSize] = useState('m'),
    [on, setOn] = useState(true),
    [count, setCount] = useState(2);
  const [tea, setTea] = useState(3),
    [sheet, setSheet] = useState(0),
    [picker, setPicker] = useState(false),
    [plate, setPlate] = useState<number | null>(null);
  const [cards, setCards] = useState<Card[]>([]);
  useEffect(() => {
    api.list({ limit: 5 }).then(
      p => setCards(p.items),
      () => {},
    );
  }, []);
  return (
    <>
      <Header />
      <main id="main" class="lab-main">
        <section>
          <h1>Kendi evini kur. İyi şağlık Iğdır</h1>
          <h2>Ustaların elinden</h2>
          <h3>Çatı ve saçak</h3>
          <p class="muted">
            {t('home.subtitle')} <span class="dim">{t('home.startHint')}</span>
          </p>
          <p class="num">37 · 82/100 · 4,6 · 1.248</p>
        </section>
        <section>
          <h3>Buttons</h3>
          <div class="lab-row">
            <Button variant="primary" big>
              {t('home.start')}
            </Button>
            <Button big icon="dice">
              {t('editor.undo')}
            </Button>
            <Button variant="primary">{t('common.save')}</Button>
            <Button>{t('common.cancel')}</Button>
            <Button variant="quiet">{t('common.skip')}</Button>
            <Button variant="danger" icon="trash">
              {t('common.delete')}
            </Button>
            <Button disabled>{t('common.done')}</Button>
            <Button variant="primary" disabled>
              {t('common.done')}
            </Button>
            <a class={btn()} href="#main">
              <Icon name="share" size={20} />
              {t('common.more')}
            </a>
          </div>
          <div class="lab-row">
            <IconButton icon="undo" label={t('editor.undo')} />
            <IconButton icon="redo" label={t('editor.redo')} disabled />
            <IconButton icon="close" label={t('nav.close')} variant="quiet" />
            <Spinner />
            <Stepper value={count} min={0} max={5} onChange={setCount} label="Kuyu" />
          </div>
        </section>
        <section>
          <h3>Choices</h3>
          <Tabs
            tabs={TABS.map(id => ({ id, label: t(`cat.${id}` as 'cat.ev'), icon: id }))}
            value={tab}
            onChange={id => setTab(id)}
            label="Tabs"
          />
          <Segment
            label="Size"
            value={size}
            onChange={setSize}
            options={[
              { id: 's', label: 'Küçük' },
              { id: 'm', label: 'Orta' },
              { id: 'l', label: 'Büyük' },
            ]}
          />
          <div class="row-scroll">
            {['Alt kat duvarı', 'Üst kat', 'Renk', 'Pencere', 'Kepenk', 'Kapı'].map((x, i) => (
              <Chip key={x} pressed={i === 2 ? on : false} onClick={() => setOn(!on)}>
                {x}
              </Chip>
            ))}
          </div>
          <div class="lab-fields">
            <Field label="Evin adı" value="Çınaraltı Konağı" />
            <Field label="Takma adın" placeholder="İsimsiz" hint="Boş kalırsa adın görünmez." />
            <Field label="Evin adı" value="Ç" error="En az iki harf yaz." />
          </div>
        </section>
        <section>
          <h3>{t('rate.question')}</h3>
          <div class="lab-row" role="radiogroup" aria-label={t('rate.question')}>
            {[1, 2, 3, 4, 5].map(n => (
              <button
                type="button"
                role="radio"
                aria-checked={tea === n}
                class="btn btn-quiet btn-icon"
                style={{ width: '3.5rem', height: '3.5rem' }}
                aria-label={t(`rate.value.${n}` as 'rate.value.1')}
                key={n}
                onClick={() => setTea(n)}
              >
                <TeaGlass fill={n <= tea ? 1 : 0} />
              </button>
            ))}
          </div>
          <div class="lab-row">
            {[0, 0.25, 0.5, 0.75, 1].map(f => (
              <TeaGlass key={f} fill={f} size={88} />
            ))}
            <TeaGlass fill={0.8} size={22} />
          </div>
        </section>
        <section>
          <h3>Messages and sheets</h3>
          <Notice>{t('state.offline')}</Notice>
          <Notice action={{ label: t('state.reload'), run: () => {} }}>{t('state.newVersion')}</Notice>
          <Notice tone="error" action={{ label: t('common.retry'), run: () => {} }}>
            {t('state.loadError')}
          </Notice>
          <div class="lab-row">
            <Button
              onClick={() =>
                toast(t('undo.dice'), { action: { label: t('editor.undo'), run: () => toast(t('undo.done')) } })
              }
            >
              Toast
            </Button>
            <Button onClick={() => setSheet(1)}>Sheet</Button>
            <Button onClick={() => setPicker(true)}>
              {t('home.provinceButton')}
              {plate ? `: ${plate}` : ''}
            </Button>
          </div>
          <Sheet open={sheet === 1} onClose={() => setSheet(0)} title="Evini yayınla">
            <p class="muted" style={{ marginBottom: 'var(--s4)' }}>
              {t('home.subtitle')}
            </p>
            <Field label="Evin adı" value="Çınaraltı Konağı" />
            <div class="lab-row" style={{ marginTop: 'var(--s4)' }}>
              <Button variant="primary" onClick={() => setSheet(2)}>
                {t('common.next')}
              </Button>
              <Button onClick={() => toast(t('common.copied'))}>Toast</Button>
            </div>
          </Sheet>
          <Sheet open={sheet === 2} onClose={() => setSheet(0)} title="Hayırlı olsun">
            <Button variant="primary" big onClick={() => setSheet(0)}>
              {t('common.done')}
            </Button>
          </Sheet>
          <ProvincePicker
            open={picker}
            value={plate}
            onClose={() => setPicker(false)}
            onPick={p => {
              setPlate(p);
              setPicker(false);
            }}
          />
        </section>
        <section>
          <h3>House cards</h3>
          <div class="lab-cards">
            <HouseCard card={blank} />
            <HouseCard
              card={{
                ...blank,
                id: '0000000001',
                name: 'Uzun adlı mı uzun adlı bir köy evi',
                author: '',
                province: 63,
                rating: { count: 31, avg: 4.62 },
              }}
            />
            {cards.map(c => (
              <HouseCard key={c.id} card={c} />
            ))}
          </div>
        </section>
        <section>
          <h3>Icons</h3>
          <ul class="lab-icons">
            {(Object.keys(ICONS) as IconName[]).map(n => (
              <li key={n}>
                <Icon name={n} size={32} />
                {n}
              </li>
            ))}
          </ul>
        </section>
      </main>
      <Footer />
    </>
  );
}

await initI18n();
render(<Lab />, document.getElementById('app')!);
