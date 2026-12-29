# evtasarla

A simulator for designing traditional Turkish houses in the browser. Pick a province and the house is built the local way; place the
rooms, the bay windows and the yard yourself, then send the link. No account. The interface is in Turkish and English.

[Türkçe](README.md)

![A Safranbolu house behind its courtyard wall](public/img/hero/wide.jpg)

> This project was made entirely with Claude: code, 3D parts, texts and tests.

## What it does

- Eleven regional building traditions: Aegean, Safranbolu, Marmara, eastern Black Sea, Konya, Cappadocia, Erzurum and Bayburt,
  Mardin, Diyarbakır, Akseki, Antep and Urfa. Each of the 81 provinces belongs to one of them.
- Start from a ready house, a random one or an empty plot. Draw rooms, pull walls, place doors and windows, furnish the inside.
- Walk around, take the roof off, watch the house being built step by step, download photos and short films.
- Four seasons and five times of day. In the yard the oven burns, the chimney smokes, hens and a dog wander about, and snow falls in
  winter.
- Publish a house, rate others in glasses of tea, continue from somebody else's house, compete in a league of provinces, take part
  in the theme of the week.
- Things that belong together: three trees and water bring birds, an oven and firewood bring the smell of bread.
- A "master's score" that measures how well a house follows its tradition, by rules with sources.
- "Is your village house missing?": visitors send photos of their own village house and new parts are modelled after them. The
  photos are not published and are deleted once they have been looked at.

It needs a current browser with WebGL2. Picture quality can be set to low, medium or high; otherwise it is chosen for the device.

The rules come from papers on DergiPark and two documentaries; the site lists them on its Sources page. We filled the gaps
ourselves: this is a simulator for fun, not a survey of real buildings.

## Quick start

With Docker:

```bash
docker compose up -d        # http://localhost:8787
```

No settings file, account or domain needed. For the admin page (`/yonetim`) add yourself; it asks for a password:

```bash
docker compose exec app node server/admin-user.ts add <name>
```

## Development

Node.js 22.18 or newer is all you need; there is no database to install.

```bash
npm install
npm run dev        # http://localhost:5180    admin: /yonetim (deneme / deneme-deneme)
```

| Command | What it does |
|---|---|
| `npm test` | unit tests |
| `npm run test:e2e` | builds the site, starts the server and walks through all of it (first `npx playwright install chromium`) |
| `npm run typecheck`, `npm run lint` | types and style |
| `npm run build` | production files in `dist/` |

## Folders

| Folder | Contents |
|---|---|
| `app/core` | the house itself: data model, regional rules, plan, geometry, score. Independent of the browser; the server uses it too |
| `app/render` | drawing with three.js: light, textures, camera, pictures and films |
| `app/pages`, `app/ui`, `app/share`, `app/state` | the interface (Preact) |
| `app/data` | traditions, provinces, ready houses, sources, lists of parts and textures |
| `server` | the Node server for the site and its API, and the admin page |
| `tools` | what makes the parts (Blender), the textures (Python) and the pictures. Not needed to run the site |
| `tests` | tests |

A house is a small JSON object (`app/core/model.ts`). The same object gives the same house on every device; it fits into a link and
is stored that way on the server. A worker builds the geometry, and parts that did not change are not built again.

## Optional settings

Your own domain, any S3 compatible store, Cloudflare (tunnel, Turnstile, Access) and an AI check of names are supported. None is
required; switch on what you want in `.env`. All of it is explained in [.env.example](.env.example).

## Updates and backups

```bash
git pull && docker compose up -d --build
```

The database moves to the new version by itself at the start. Make a backup first (the commands are for bash, PowerShell spoils the
files):

```bash
docker compose exec -T db pg_dump -U evtasarla evtasarla > db.sql
docker compose exec -T app tar -C ../data --exclude=./photos -c . > data.tar
```

The first file holds the houses, ratings and administrators, the second the pictures of the houses and the server's secret key; keep
both to yourself. Photos sent by visitors are left out on purpose, because a deleted photo should not live on in a backup. If your
pictures are in S3, back them up there. To restore into an empty installation:

```bash
docker compose up -d --wait db
docker compose exec -T db psql -U evtasarla evtasarla < db.sql
docker compose run --rm -T --no-deps app tar -C ../data -x < data.tar
docker compose up -d
```

## Contributing

Bug reports, knowledge about a region and code are all welcome; [CONTRIBUTING.md](CONTRIBUTING.md) says how. The tools that make the
parts, textures and pictures are explained in [tools/README.md](tools/README.md). For security problems see [SECURITY.md](SECURITY.md).

## Licence

- Code: [AGPL-3.0](LICENSE). If you publish a changed version, put the address of your own repository into `app/source.ts`
- 3D parts, pictures, ready houses and texts: [CC BY-SA 4.0](LICENSE-ASSETS)
- Textures come from CC0 scans by Poly Haven and ambientCG or are our own; each one's origin is in `app/data/layers.json`
- The name and logo of Orchesta are not covered by these licences; take the logo out of the footer when you publish a site of
  your own (`app/ui/Footer.tsx`), and put your own name and address on the privacy page (`app/pages/info/Privacy.tsx`)
- Typefaces Asap and Sansita: SIL Open Font License 1.1 (`public/fonts`)
