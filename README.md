# evtasarla

Tarayıcıda Türk evi ve köy evi tasarlama simülatörü. İlini seç, ev o yörenin usulüyle kurulsun; odaları, cumbayı, avluyu kendin
yerleştir, sonra bağlantısını gönder. Üyelik yok. Arayüz Türkçe ve İngilizce.

[English](README.en.md)

![Avlu duvarlı bir Safranbolu evi](public/img/hero/wide.jpg)

> Bu proje tamamen Claude ile hazırlandı: kod, 3B parçalar, metinler ve testler.

## Neler var

- On bir yörenin yapı usulü: Ege, Safranbolu, Marmara, Doğu Karadeniz, Konya, Kapadokya, Erzurum ve Bayburt, Mardin,
  Diyarbakır, Akseki, Antep ve Urfa. 81 ilin her biri bunlardan birine bağlı.
- Hazır bir evden, rastgele bir evden ya da boş arsadan başlama. Oda çizme, duvar çekme, kapı ve pencere yerleştirme, içini döşeme.
- Yaya gezme, çatıyı kaldırma, evin kuruluşunu adım adım izleme, fotoğraf ve kısa film indirme.
- Dört mevsim ve günün beş vakti. Avluda ocak yanar, baca tüter, tavuklar ve köpek gezinir, kışın kar yağar.
- Yayınlama, çay puanı, başkasının evinden devam etme, iller ligi, her hafta yeni bir tema.
- Birbirini bulan eşyalar: üç ağaçla su kuşları, fırınla odun ekmek kokusunu getirir.
- Evin yöresine ne kadar uyduğunu kaynaklı kurallarla ölçen "usta puanı".
- "Sizin köy eviniz burada yok mu?": ziyaretçi kendi köy evinin fotoğraflarını gönderir, onlara bakılarak yeni parçalar modellenir.
  Fotoğraflar yayınlanmaz, bakıldıktan sonra silinir.

WebGL2 çalıştıran güncel bir tarayıcı ister. Görüntü kalitesi düşük, orta ve yüksek olarak ayarlanır; seçilmezse cihaza göre belirlenir.

Kurallar DergiPark'taki makalelerden ve iki belgeselden öğrenildi; listesi sitenin Kaynaklar sayfasında. Boşlukları biz doldurduk:
burası eğlencelik bir simülatör, rölöve değil.

| | | | |
|---|---|---|---|
| ![](public/img/ev/mugla_evi.jpg) | ![](public/img/ev/mardin_terasli.jpg) | ![](public/img/ev/erzurum_tandir.jpg) | ![](public/img/ev/rize_goz_dolma.jpg) |
| Muğla | Mardin | Erzurum | Rize |

## Hızlı başlangıç

Docker varsa:

```bash
docker compose up -d        # http://localhost:8787
```

Ayar dosyası, hesap ya da alan adı istemez. Yönetim sayfası (`/yonetim`) için kendine bir ad aç, parolayı sorar:

```bash
docker compose exec app node server/admin-user.ts add <ad>
```

## Geliştirme

Node.js 22.18 ya da yenisi yeter; veritabanı kurmak gerekmez.

```bash
npm install
npm run dev        # http://localhost:5180    yönetim: /yonetim (deneme / deneme-deneme)
```

| Komut | Ne yapar |
|---|---|
| `npm test` | birim testleri |
| `npm run test:e2e` | siteyi derler, sunucuyu açar, baştan sona dolaşır (önce `npx playwright install chromium`) |
| `npm run typecheck`, `npm run lint` | tip ve yazım denetimi |
| `npm run build` | yayınlık dosyalar, `dist/` |

## Klasörler

| Klasör | İçinde |
|---|---|
| `app/core` | evin kendisi: veri modeli, yöre kuralları, plan, geometri, puan. Tarayıcıya bağlı değildir, sunucu da kullanır |
| `app/render` | three.js ile çizim: ışık, kaplama, kamera, resim ve film |
| `app/pages`, `app/ui`, `app/share`, `app/state` | arayüz (Preact) |
| `app/data` | yöreler, iller, hazır evler, kaynaklar, parça ve kaplama listeleri |
| `server` | siteyi ve API'yi veren Node sunucusu, yönetim sayfası |
| `tools` | parçaları (Blender), kaplamaları (Python) ve resimleri üreten araçlar. Siteyi çalıştırmak için gerekmez |
| `tests` | testler |

Bir ev, küçük bir JSON nesnesidir (`app/core/model.ts`). Aynı nesne her cihazda aynı evi verir; bağlantıya sığar, sunucuda da
böyle saklanır. Geometri bir işçi iş parçacığında kurulur, değişmeyen bölümler yeniden kurulmaz.

## İsteğe bağlı ayarlar

Kendi alan adın, S3 uyumlu bir depo, Cloudflare (tünel, Turnstile, Access) ve adları denetleyen yapay zekâ desteklenir. Hiçbiri
şart değil; istediğini `.env` ile açarsın, hepsi [.env.example](.env.example) içinde anlatılıyor.

## Güncelleme ve yedek

```bash
git pull && docker compose up -d --build
```

Veritabanı yeni sürüme açılışta kendisi geçer. Güncellemeden önce yedek al (komutlar bash içindir, PowerShell dosyaları bozar):

```bash
docker compose exec -T db pg_dump -U evtasarla evtasarla > db.sql
docker compose exec -T app tar -C ../data --exclude=./photos -c . > data.tar
```

İlk dosyada evler, puanlar ve yöneticiler, ikincisinde evlerin resimleri ve sunucunun gizli anahtarı var; ikisini de kimseye verme.
Ziyaretçilerin gönderdiği fotoğraflar bilerek dışarıda kalır, çünkü silinen fotoğraf yedekte de kalmamalı. Resimleri S3'te
tutuyorsan onları orada yedekle. Boş bir kuruluma geri yüklemek için:

```bash
docker compose up -d --wait db
docker compose exec -T db psql -U evtasarla evtasarla < db.sql
docker compose run --rm -T --no-deps app tar -C ../data -x < data.tar
docker compose up -d
```

## Katkı

Hata bildirimi, yöre bilgisi ve kod katkısı beklenir; nasıl yapılacağı [CONTRIBUTING.md](CONTRIBUTING.md) içinde. Parça, kaplama ve
resim üreten araçlar [tools/README.md](tools/README.md) içinde anlatılıyor (İngilizce). Güvenlik açıkları için [SECURITY.md](SECURITY.md).

## Lisans

- Kod: [AGPL-3.0](LICENSE). Kodu değiştirip yayınlarsan `app/source.ts` içindeki adresi kendi deponla değiştir
- 3B parçalar, resimler, hazır evler ve metinler: [CC BY-SA 4.0](LICENSE-ASSETS)
- Kaplamalar Poly Haven ve ambientCG'nin CC0 taramalarından ya da kendi çizimimizden; kaynağı tek tek `app/data/layers.json` içinde
- Orchesta adı ve logosu bu lisansların dışındadır; kendi siteni yayınlarken alttaki logoyu kaldır (`app/ui/Footer.tsx`), gizlilik sayfasına kendi adını ve adresini yaz
  (`app/pages/info/Privacy.tsx`)
- Yazı tipleri Asap ve Sansita: SIL Open Font License 1.1 (`public/fonts`)
