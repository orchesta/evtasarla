// Moderation page. All text from users goes through textContent, never through HTML.
const $ = id => document.getElementById(id);
const REASONS = {
  insult: 'Hakaret / nefret',
  personal: 'Kişisel bilgi',
  obscene: 'Uygunsuz',
  spam: 'Reklam / spam',
  other: 'Başka',
};
const ACTS = { o: 'approve', g: 'hide', a: 'unhide', r: 'drop_images', s: 'delete', e: 'ban' };
const REGIONS = {
  marmara: 'Marmara',
  ege: 'Ege',
  akdeniz: 'Akdeniz',
  icanadolu: 'İç Anadolu',
  karadeniz: 'Karadeniz',
  doguanadolu: 'Doğu Anadolu',
  guneydogu: 'Güneydoğu Anadolu',
};
const EVENTS = {
  land: 'Siteye gelen',
  land_home: 'Ana sayfaya gelen',
  land_design: 'Bir eve gelen',
  editor_open: 'Tasarımı açan',
  first_change: 'İlk değişiklik',
  publish_open: 'Yayınlaya basan',
  publish_ok: 'Yayınlanan',
  publish_err: 'Yayın hatası',
  share_tap: 'Paylaşa basan',
  remix_start: 'Başkasının evinden başlayan',
  rate: 'Çay',
  photo_ok: 'İndirilen resim',
  story_ok: 'Hikâye resmi',
  video_ok: 'Video',
  trio_pick: 'Üç evden seçilen',
  theme_ok: 'Haftanın temasına katılan',
  pair_ok: 'Önce / sonra resmi',
  webgl_fail: '3B açılmadı',
};
const SOURCES = {
  google: 'Google',
  instagram: 'Instagram',
  facebook: 'Facebook',
  youtube: 'YouTube',
  tiktok: 'TikTok',
  x: 'X',
  linkedin: 'LinkedIn',
  whatsapp: 'WhatsApp',
  other: 'Diğer',
};
const LOGGED = {
  login: 'Giriş yaptı',
  approve: 'Evi onayladı',
  hide: 'Evi gizledi',
  unhide: 'Evi açtı',
  drop_images: 'Resimleri kaldırdı',
  delete: 'Evi sildi',
  ban: 'Evin cihazını engelledi',
  unban: 'Engeli kaldırdı',
  'name approve': 'Adı onayladı',
  'name remove': 'Adı sildi',
  'name ban': 'Adın cihazını engelledi',
  'photos done': 'Fotoğrafları inceledi',
  'photos delete': 'Fotoğraf gönderimini sildi',
  'photos ban': 'Gönderimi sildi, cihazı engelledi',
  'read only on': 'Salt okunur modu açtı',
  'read only off': 'Salt okunur modu kapattı',
};
const EMPTY = {
  new: 'Onay bekleyen ev yok. Onayladıkların Hepsi sekmesinde.',
  search: 'Böyle bir ev bulunamadı.',
};
/** the log lines whose target is a house that may still be there */
const ABOUT_HOUSE = ['approve', 'hide', 'unhide', 'drop_images', 'ban', 'unban'];
let tab = 'new',
  asked = '', // the text or the device behind the lists "search" and "device"
  next = null,
  view = 0;

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k in node) node[k] = v;
    else node.setAttribute(k, v);
  }
  node.append(...children.filter(c => c !== null && c !== ''));
  return node;
}
const say = text => {
  $('msg').textContent = text;
};
const day = s => new Date(s * 1000).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' });

async function api(path, body, person) {
  const headers = {};
  if (body) headers['content-type'] = 'application/json';
  if (person) headers['x-turnstile'] = person;
  const res = await fetch('/api/admin/' + path, {
    method: body ? 'POST' : 'GET',
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = res.status === 204 ? {} : await res.json().catch(() => ({}));
  if (res.ok) return data;
  const error = Object.assign(new Error(data.error?.code ?? String(res.status)), {
    status: res.status,
    siteKey: data.error?.siteKey,
  });
  if (res.status === 401 && path !== 'login') leave('Oturum bitti, yeniden gir.');
  else say('Hata: ' + error.message);
  throw error;
}

/** Cloudflare Turnstile inside the login form */
async function person(sitekey) {
  if (!window.turnstile)
    await new Promise((done, failed) => {
      const script = el('script', { src: 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit' });
      script.onload = done;
      script.onerror = () => failed(new Error('challenge_unavailable'));
      document.head.append(script);
    });
  let id;
  try {
    return await new Promise((done, failed) => {
      id = window.turnstile.render($('person'), {
        sitekey,
        theme: 'dark',
        language: 'tr',
        callback: done,
        'error-callback': () => failed(new Error('challenge_unavailable')),
      });
    });
  } finally {
    if (id) window.turnstile.remove(id);
  }
}
const LOGIN_ERRORS = {
  unauthorized: 'Ad ya da parola yanlış.',
  rate_limited: 'Çok fazla deneme oldu. Biraz bekleyip yeniden dene.',
  challenge_required: 'Doğrulama tamamlanmadı, yeniden dene.',
  challenge_unavailable: 'Doğrulama açılamadı. Bağlantını denetle.',
};
async function login() {
  const body = { name: $('name').value.trim(), password: $('password').value };
  $('login-msg').textContent = '';
  try {
    try {
      await api('login', body);
    } catch (e) {
      if (e.message !== 'challenge_required') throw e;
      await api('login', body, await person(e.siteKey));
    }
    $('password').value = '';
    await enter();
  } catch (e) {
    $('login-msg').textContent = LOGIN_ERRORS[e.message] ?? 'Hata: ' + e.message;
  }
}
function leave(message = '') {
  $('panel').hidden = true;
  $('login').hidden = false;
  $('login-msg').textContent = message;
  $('list').replaceChildren();
}
async function enter() {
  const r = await api('readonly');
  $('login').hidden = true;
  $('panel').hidden = false;
  $('who').textContent = r.admin;
  $('readonly').checked = r.on;
  $('readonly').disabled = r.forced;
  await open('new');
}
/** the number of things that wait, on their tabs */
async function waiting() {
  const counts = await api('waiting');
  for (const b of $('tabs').children) {
    b.dataset.label ??= b.textContent;
    const n = counts[b.dataset.tab];
    b.textContent = n ? `${b.dataset.label} (${n})` : b.dataset.label;
  }
}
const link = (text, onclick) => el('button', { className: 'link', type: 'button', textContent: text, onclick });

/** the pictures of a hidden house come from the admin API */
function picture(item, url, cls, label) {
  const [id, file] = url.split('/').slice(-2);
  const src = item.status === 0 && item.reviewed ? url : `/api/admin/img/${id}/${file}`;
  return el('img', { className: cls, alt: label, loading: 'lazy', src });
}

function cardNode(item) {
  const badges = [
    item.status === 1 ? 'kendiliğinden gizlendi' : item.status === 2 ? 'gizli' : null,
    item.banned ? 'cihaz engelli' : null,
    item.reviewed ? 'onaylı' : item.ai === 2 ? 'yapay zekâ: ada bak' : null,
    item.listed ? null : 'yalnız bağlantı',
  ]
    .filter(Boolean)
    .map(t => el('span', { className: 'badge', textContent: t }));
  return el(
    'article',
    { className: 'card', tabIndex: 0, 'aria-selected': 'false', 'data-id': item.id, 'data-content': item.content },
    item.thumb
      ? picture(item, item.thumb, 'pic', item.name)
      : el('div', { className: 'pic', textContent: 'resim yok' }),
    item.og ? picture(item, item.og, 'pic og', item.name + ' (bağlantı resmi)') : null,
    el('h2', { textContent: item.name }),
    el('p', { textContent: `Yapan: ${item.author || '(yok)'} · ${item.provinceName ?? 'il yok'}` }),
    el(
      'p',
      {},
      el('a', { href: '/e/' + item.id, target: '_blank', rel: 'noopener', textContent: item.id }),
      ' · ' + day(item.created),
    ),
    el(
      'p',
      {},
      `Çay ${item.rating.count} (${item.rating.avg ?? '-'}) · `,
      item.device === 'seed'
        ? 'sitenin örnek evi'
        : item.byDevice > 1
          ? link(`cihazın ${item.byDevice} evi`, () => ask('device', item.device))
          : 'cihazın tek evi',
    ),
    el('p', {}, ...badges),
    item.reportCount
      ? el(
          'ul',
          { className: 'reports' },
          ...item.reports.map(r =>
            el('li', { textContent: (REASONS[r.reason] ?? r.reason) + (r.note ? ': ' + r.note : '') }),
          ),
        )
      : null,
  );
}

const cards = () => [...$('list').querySelectorAll('.card')];
const selected = () => cards().filter(c => c.getAttribute('aria-selected') === 'true');
function count() {
  $('count').textContent = `${cards().length} ev, ${selected().length} seçili`;
}

async function loadQueue(more) {
  const q = new URLSearchParams({ kind: tab });
  if (asked) q.set('q', asked);
  if (more && next) q.set('cursor', next);
  const mine = view;
  const data = await api('queue?' + q);
  if (mine === view) show(data, more); // a slower answer for another tab is dropped
}
// old cards leave the screen at once, so a key press can never act on the previous list
function clear() {
  view++;
  $('list').replaceChildren();
}
function show(data, append) {
  if (!append) clear();
  for (const item of data.items) $('list').append(cardNode(item));
  next = data.next;
  $('more').hidden = !next;
  if (!cards().length) say(EMPTY[tab] ?? 'Bu listede ev yok.');
  count();
  if (!append) cards()[0]?.focus();
}

// ---------- photos of real houses ----------
function photoNode(set) {
  const button = (label, action, question) => {
    const b = el('button', { textContent: label });
    b.onclick = async () => {
      if (question && !confirm(question)) return;
      await api('photos', { action, id: set.id });
      await Promise.all([loadPhotos(false), waiting()]);
      say('Tamam.');
    };
    return b;
  };
  const seen = tab === 'photos-seen';
  const pictures = set.photos.map(n => {
    const src = `/api/admin/photo/${set.id}/${n}`;
    return el(
      'a',
      { href: src, download: `koy-evi-${set.id}-${n}.jpg`, title: 'İndir' },
      el('img', { className: 'photo', alt: `${n}. fotoğraf`, src }),
    );
  });
  return el(
    'article',
    { className: 'photo-set' },
    el('h2', {
      textContent: [set.place, set.provinceName].filter(Boolean).join(' · ') || 'Yeri yazılmamış',
    }),
    el('p', {
      textContent: `${day(set.created)} · teşekkür adı: ${set.credit || '(yok)'}${set.banned ? ' · cihaz engelli' : ''}`,
    }),
    set.story ? el('p', { className: 'story', textContent: set.story }) : null,
    el('div', { className: 'photos' }, ...pictures),
    el(
      'p',
      {},
      seen
        ? null
        : button(
            'İncelendi: fotoğrafları sil',
            'done',
            'Fotoğraflar kalıcı olarak silinecek, yalnız yazılar kalacak. Gerekenleri indirdin mi?',
          ),
      ' ',
      button('Hepsini sil', 'delete', 'Bu gönderim yazılarıyla birlikte kalıcı olarak silinsin mi?'),
      ' ',
      button('Sil ve cihazı engelle', 'ban', 'Gönderim silinsin ve bu cihaz engellensin mi?'),
    ),
  );
}
async function loadPhotos(more) {
  const q = new URLSearchParams({ kind: tab === 'photos-seen' ? 'seen' : 'new' });
  if (more && next) q.set('cursor', next);
  if (!more) clear();
  const mine = view;
  const data = await api('photos?' + q);
  if (mine !== view) return;
  $('list').append(...data.items.map(photoNode));
  next = data.next;
  $('more').hidden = !next;
  if (!$('list').children.length) say('Bu listede gönderim yok.');
}

// ---------- nicknames next to the teas ----------
async function names() {
  const mine = view;
  const { items } = await api('names');
  if (mine !== view) return;
  const button = (label, action, list, question) => {
    const b = el('button', { textContent: label });
    b.onclick = async () => {
      if (question && !confirm(question)) return;
      const { done } = await api('names', { action, items: list.map(({ device, nick }) => ({ device, nick })) });
      await Promise.all([names(), waiting()]);
      say(done.length ? `Tamam: ${done.length} ad.` : 'Ad bu arada değişmiş, listeye yeniden bak.');
    };
    return b;
  };
  if (!items.length) {
    clear();
    say('Bakılacak ad yok.');
    return;
  }
  const rows = items.map(r =>
    el(
      'tr',
      {},
      el('td', { textContent: r.nick }),
      el('td', { textContent: r.provinceName ?? REGIONS[r.place] ?? '-' }),
      el('td', { textContent: String(r.teas) }),
      el(
        'td',
        {},
        r.design ? el('a', { href: '/e/' + r.design, target: '_blank', rel: 'noopener', textContent: r.design }) : '-',
      ),
      el('td', { textContent: r.ai === 2 ? 'yapay zekâ: bak' : '' }),
      el('td', { textContent: day(r.updated) }),
      el(
        'td',
        {},
        button('Tamam', 'approve', [r]),
        ' ',
        button('Adı sil', 'remove', [r]),
        ' ',
        button('Cihazı engelle', 'ban', [r], `"${r.nick}" silinsin ve cihazı engellensin mi?`),
      ),
    ),
  );
  $('list').replaceChildren(
    el('p', {}, button('Bu listedekilerin hepsi tamam', 'approve', items, `${items.length} ad onaylansın mı?`)),
    el(
      'table',
      {},
      el(
        'tr',
        {},
        ...['Takma ad', 'İl / bölge', 'Çay', 'Son ev', '', 'Zaman', ''].map(t => el('th', { textContent: t })),
      ),
      ...rows,
    ),
  );
}

async function banned() {
  const mine = view;
  const data = await api('banned');
  if (mine !== view) return;
  const rows = data.items.map(b => {
    const button = el('button', { textContent: 'Engeli kaldır' });
    button.onclick = async () => {
      await api('act', { action: 'unban', devices: [b.device] });
      await banned();
      say('Engel kaldırıldı.');
    };
    return el(
      'tr',
      {},
      el('td', { textContent: b.device.slice(0, 12) }),
      el('td', { textContent: day(b.at) }),
      el('td', { textContent: String(b.designs) }),
      el('td', {}, button),
    );
  });
  $('list').replaceChildren(
    el(
      'table',
      {},
      el('tr', {}, ...['Cihaz', 'Engellenme', 'Ev sayısı', ''].map(t => el('th', { textContent: t }))),
      ...rows,
    ),
  );
}
async function stats() {
  const mine = view;
  const data = await api('stats');
  if (mine !== view) return;
  const head = (events, ...first) =>
    el('tr', {}, ...[...first, ...events.map(e => EVENTS[e] ?? e)].map(t => el('th', { textContent: t })));
  const row = (events, counts, ...first) =>
    el('tr', {}, ...[...first, ...events.map(e => String(counts[e] ?? 0))].map(t => el('td', { textContent: t })));
  const from = data.days.flatMap(d =>
    d.from.map(f => row(data.sourced, f.counts, d.day, SOURCES[f.source] ?? f.source)),
  );
  $('list').replaceChildren(
    ...(from.length
      ? [
          el('h2', { textContent: 'Reklam ve etiketli linklerden gelenler' }),
          el('table', {}, head(data.sourced, 'Gün', 'Kaynak'), ...from),
          el('h2', { textContent: 'Herkes' }),
        ]
      : []),
    el('table', {}, head(data.events, 'Gün'), ...data.days.map(d => row(data.events, d.counts, d.day))),
  );
}

async function log() {
  const mine = view;
  const data = await api('log');
  if (mine !== view) return;
  const rows = data.items.map(r =>
    el(
      'tr',
      {},
      ...[day(r.at), r.admin, LOGGED[r.action] ?? r.action].map(t => el('td', { textContent: t })),
      el(
        'td',
        {},
        ABOUT_HOUSE.includes(r.action) && /^[0-9a-z]{10}$/.test(r.target)
          ? link(r.target, () => ask('search', r.target))
          : r.target,
      ),
    ),
  );
  $('list').replaceChildren(
    el('table', {}, el('tr', {}, ...['Zaman', 'Kim', 'İşlem', 'Neye'].map(t => el('th', { textContent: t }))), ...rows),
  );
}

async function open(name) {
  clear();
  tab = name;
  asked = $('search-id').value = '';
  say('');
  for (const b of $('tabs').children) b.setAttribute('aria-current', b.dataset.tab === name ? 'page' : 'false');
  const photos = name === 'photos' || name === 'photos-seen',
    table = photos || ['names', 'banned', 'stats', 'log'].includes(name);
  $('bar').hidden = table;
  $('help').hidden = table;
  $('list').className = table ? 'wide' : '';
  $('more').hidden = true;
  void waiting().catch(() => {}); // api() has said what went wrong
  if (name === 'names') await names();
  else if (name === 'banned') await banned();
  else if (name === 'stats') await stats();
  else if (name === 'log') await log();
  else if (photos) await loadPhotos(false);
  else await loadQueue(false);
}

async function act(action) {
  let targets = selected();
  if (!targets.length && document.activeElement?.classList.contains('card')) targets = [document.activeElement];
  if (!targets.length) {
    say('Önce bir ev seç.');
    return;
  }
  const ids = targets.map(c => c.dataset.id).slice(0, 30);
  // what was on the screen: a house that has changed since is not approved
  const content = Object.fromEntries(targets.map(c => [c.dataset.id, c.dataset.content]));
  const body = { action, ids, content };
  if (action === 'delete' && !confirm(`${ids.length} ev silinsin mi? Geri alınamaz.`)) return;
  if (action === 'ban') {
    if (!confirm(`${ids.length} evin cihazı engellensin mi?`)) return;
    body.hide = confirm('Bu cihazların bütün evleri de gizlensin mi?\nTamam: gizle. İptal: yalnız engelle.');
  }
  const { done } = await api('act', body);
  const at = cards().indexOf(targets[0]);
  await Promise.all([loadQueue(false), waiting()]);
  cards()[Math.min(at, cards().length - 1)]?.focus();
  say(
    `Tamam: ${done.length} ev.` +
      (done.length < ids.length
        ? ` ${ids.length - done.length} ev atlandı, bu arada değişmiş olabilir: yeniden bak.`
        : '') +
      (targets.length > 30 ? ' Bir seferde en çok 30 ev işlenir.' : ''),
  );
}

/** the houses that match a text, or those of one device */
async function ask(kind, text) {
  tab = kind;
  asked = text;
  for (const b of $('tabs').children) b.setAttribute('aria-current', 'false');
  $('bar').hidden = false;
  $('help').hidden = false;
  $('list').className = '';
  clear();
  say(kind === 'device' ? 'Aynı cihazdan yayınlanan evler.' : '');
  await loadQueue(false);
}

function toggle(card) {
  card.setAttribute('aria-selected', card.getAttribute('aria-selected') === 'true' ? 'false' : 'true');
  count();
}

$('login').addEventListener('submit', ev => {
  ev.preventDefault();
  void login();
});
$('logout').onclick = async () => {
  await api('logout', {});
  leave();
};
$('tabs').addEventListener('click', ev => {
  if (ev.target.dataset.tab) open(ev.target.dataset.tab);
});
$('search').addEventListener('submit', ev => {
  ev.preventDefault();
  const text = $('search-id').value.trim();
  if (text) void ask('search', text);
});
$('bar').addEventListener('click', ev => {
  if (ev.target.dataset.act) act(ev.target.dataset.act);
});
$('more').onclick = () => (tab.startsWith('photos') ? loadPhotos(true) : loadQueue(true));
$('readonly').onchange = async () => {
  const r = await api('readonly', { on: $('readonly').checked });
  say(r.on ? 'Salt okunur mod açık: yayın, çay ve bildirim kapalı.' : 'Salt okunur mod kapalı.');
};
$('list').addEventListener('click', ev => {
  const card = ev.target.closest('.card');
  if (card && !ev.target.closest('a, button')) {
    toggle(card);
    card.focus();
  }
});
document.addEventListener('keydown', ev => {
  const card = document.activeElement;
  if ($('panel').hidden || !card?.classList.contains('card') || ev.ctrlKey || ev.metaKey || ev.altKey) return;
  const all = cards(),
    i = all.indexOf(card);
  const perRow = all.filter(c => c.offsetTop === all[0].offsetTop).length;
  const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: perRow, ArrowUp: -perRow }[ev.key];
  if (step) {
    ev.preventDefault();
    all[Math.max(0, Math.min(all.length - 1, i + step))].focus();
    return;
  }
  if (ev.key === ' ') {
    ev.preventDefault();
    toggle(card);
    return;
  }
  if (ev.key === 'Enter') {
    window.open('/e/' + card.dataset.id, '_blank', 'noopener');
    return;
  }
  const action = ACTS[ev.key.toLowerCase()];
  if (action) {
    ev.preventDefault();
    act(action);
  }
});

enter().catch(() => leave());
