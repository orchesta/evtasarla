# Tools

What makes the 3D parts, the textures, the ready houses and the pictures. The results are in the repository, so none of this is
needed to run or change the site itself. Run everything from the root of the repository unless a line says otherwise. Each file
begins with a note on all its options.

| Folder     | What it makes                                               | Needs                                                 |
| ---------- | ----------------------------------------------------------- | ----------------------------------------------------- |
| `kit`      | 3D parts: `public/kit`, `app/data/kit.json`                 | Blender (made with 5.3), Node, Python                 |
| `tex`      | textures: `public/tex`, `app/data/layers.json`              | Python 3.12, numpy, Pillow, SciPy, ffmpeg with libaom |
| `content`  | part sizes in `app/data/styles.json`                        | Node                                                  |
| `houses`   | ready houses: `app/data/houses.json`                        | Node                                                  |
| `pictures` | pictures of the site: `public/img`, `public/og-default.jpg` | Node, `npx playwright install chromium`               |
| `i18n`     | interface texts in both languages                           | Node                                                  |
| `lab`      | test pages for one part, texture or house                   | Node, Playwright for pictures                         |
| `dev.ts`   | the site and its server for development, `npm run dev`      | Node                                                  |

## A new or changed 3D part

1. A new part first gets a line in `kit/gen_parts.py`: id, names, size, where it hangs, how it may stretch. Then
   `python tools/kit/gen_parts.py`, and `npm run format` for the style of the written `parts.json`. An id is for ever, because
   saved houses refer to it.
2. Model it as a function in the `kit/parts_*.py` file it belongs to. `kit/kitlib.py` has the building blocks.
3. Build it, pack it and pass its size on. Only the parts you name are built, all of them without a name:

   ```bash
   cd tools/kit
   blender --background --factory-startup --python build.py -- crt_well
   cd ../..
   node tools/kit/pack.ts
   node tools/content/parts.ts
   ```

4. Look at it: `node tools/lab/shot.ts "parts=crt_well&az=30&el=15" well.png 900 700`

`build.py` prints the size and the number of triangles of each part and says when a part is over its budget.

## A new or changed texture

Textures are described in `tex/layers.py`. Scans are downloaded from Poly Haven and ambientCG (both CC0) into a cache outside the
repository; `TEX_CACHE` moves it, `FFMPEG` names another ffmpeg.

```bash
cd tools/tex
python build.py rubble     # only this one; without a name all of them
python check.py            # size, seams and the table
```

`tex/preview.py` draws lit sheets for checking by eye.

## Ready houses

They are written in `houses/build_houses.ts`. `node tools/houses/build_houses.ts <id>` makes one anew and leaves the others alone.
Its yard may come out differently, so look at it and take its pictures again.

## Pictures

They come from the real renderer, so they go out of date when a part, a texture or the light changes. With `npm run dev` running:

```bash
node tools/pictures/make.ts houses --only mugla_evi --base http://localhost:5180
```

The kinds are `cards`, `houses`, `styles`, `hero` and `og`; without one everything is made again, which takes a while and changes
several hundred files.

## Interface texts

`node tools/i18n/add.ts texts.json` with `{ "home.newKey": { "tr": "…", "en": "…" } }`; `--remove home.newKey` takes a key out.
