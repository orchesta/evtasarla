# Katkı / Contributing

[Türkçe](#türkçe) · [English](#english)

## Türkçe

### Yöre bilgisi

Kod bilmen gerekmez. "Bizim orada kapı öyle olmaz" diyorsan **Issues** sekmesinden **Yöre bilgisi** formunu aç; hangi yöre olduğunu,
doğrusunu ve bunu nereden bildiğini yaz. Kendi köy evinin fotoğraflarını buraya koyma, siteden gönder: orada yayınlanmaz ve bakıldıktan
sonra silinir.

### Kaynak ve lisans

- Yöre kuralını değiştiriyorsan dayandığın kaynağı yaz. Yeni kaynak `app/data/sources.json` listesine de girer.
- Makalelerden ve videolardan çizim, plan, fotoğraf ya da kare ekleme; onlar yalnızca bilgi kaynağıdır.
- Yeni kaplama CC0 olmalı ya da onu sen çizmiş olmalısın.
- Gönderdiğin kod AGPL-3.0, 3B parça, resim ve metin CC BY-SA 4.0 ile yayınlanır.

### Kod

Kurulum [README](README.md#geliştirme) içinde. Büyük bir değişikliğe başlamadan önce bir konu (issue) açıp ne yapacağını yaz.
Göndermeden önce:

```bash
npm run lint && npm run typecheck && npm test
```

Sunucuya, yayınlamaya ya da sayfalar arası geçişe dokunduysan `npm run test:e2e` de çalıştır. `npm run format` yazımı kendisi düzeltir.

- `app/core` tarayıcıya bağlı kalmaz; sunucu da kullanır.
- Kayıtlı evler yıllar sonra da açılmalı. Parça, yöre ve renk adları (`id`) değişmez ve silinmez, yalnızca yenisi eklenir.
- Veritabanı değişikliği `server/migrations` içinde yeni bir dosyadır; eskileri değiştirme.
- Arayüz metinleri iki dilde durur. `node tools/i18n/add.ts metinler.json` ikisine birden ekler.
- Şu dosyaları elle değiştirme, onları üreten aracı değiştir. Nasıl çalıştıkları [tools/README.md](tools/README.md) içinde (İngilizce):

  | Dosya | Üreten |
  |---|---|
  | `app/data/houses.json` | `tools/houses/build_houses.ts` |
  | `app/data/styles.json` içindeki `parts` | `tools/content/parts.ts` |
  | `app/data/layers.json`, `public/tex` | `tools/tex/build.py` |
  | `app/data/kit.json`, `public/kit` | `tools/kit/build.py` (Blender), sonra `tools/kit/pack.ts` |
  | `public/img`, `public/og-default.jpg` | `tools/pictures/make.ts` |

## English

### Knowledge about a region

You do not need to know any code. If something looks wrong for a region, open the **Yöre bilgisi / Regional knowledge** form under
**Issues** and tell us which region, what is right and how you know. Do not put photos of your own village house there; send them
through the site, where they are not published and are deleted once they have been looked at.

### Sources and licences

- If you change a rule of a tradition, name the source it rests on. A new source also goes into `app/data/sources.json`.
- Do not add drawings, plans, photos or frames from papers or videos; they are sources of knowledge only.
- A new texture must be CC0 or drawn by you.
- Code you send is published under AGPL-3.0; 3D parts, pictures and texts under CC BY-SA 4.0.

### Code

The [README](README.en.md#development) says how to set it up. Before you start on something big, open an issue and say what you plan.
Before sending:

```bash
npm run lint && npm run typecheck && npm test
```

If you touched the server, publishing or the way between pages, run `npm run test:e2e` as well. `npm run format` corrects the style.

- `app/core` stays independent of the browser; the server uses it too.
- Saved houses must still open years from now. The ids of parts, traditions and colours are never changed or removed, only added to.
- A change of the database is a new file in `server/migrations`; leave the old ones as they are.
- Interface texts exist in two languages. `node tools/i18n/add.ts texts.json` adds to both.
- Do not edit these files by hand; change the tool that makes them. [tools/README.md](tools/README.md) explains how to run each:

  | File | Made by |
  |---|---|
  | `app/data/houses.json` | `tools/houses/build_houses.ts` |
  | `parts` in `app/data/styles.json` | `tools/content/parts.ts` |
  | `app/data/layers.json`, `public/tex` | `tools/tex/build.py` |
  | `app/data/kit.json`, `public/kit` | `tools/kit/build.py` (Blender), then `tools/kit/pack.ts` |
  | `public/img`, `public/og-default.jpg` | `tools/pictures/make.ts` |
