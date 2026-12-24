import layers from '../../data/layers.json';
import { t } from '../../i18n/index.ts';
import { SOURCE } from '../../source.ts';

const TEXTURE_AUTHORS = [
  ...new Set(
    layers.layers.flatMap(l => l.src.flatMap(s => ('author' in s && s.author ? String(s.author).split(', ') : []))),
  ),
]
  .filter(a => !/kendi|this project|\.py/.test(a))
  .sort((a, b) => a.localeCompare(b));

const FONTS = [
  { name: 'Asap', by: 'Copyright 2018 The Asap Project Authors', file: '/fonts/OFL-Asap.txt' },
  { name: 'Sansita', by: 'Copyright 2016 The Sansita Project Authors', file: '/fonts/OFL-Sansita.txt' },
];
/** part of what visitors download: their licences ask for these lines */
const LIBRARIES = [
  {
    name: 'three.js',
    licence: 'MIT',
    by: 'Copyright © 2010-2026 three.js authors',
    link: 'https://github.com/mrdoob/three.js',
  },
  {
    name: 'Preact',
    licence: 'MIT',
    by: 'Copyright (c) 2015-present Jason Miller',
    link: 'https://github.com/preactjs/preact',
  },
  {
    name: 'Preact Signals',
    licence: 'MIT',
    by: 'Copyright (c) 2022-present Preact Team',
    link: 'https://github.com/preactjs/signals',
  },
  {
    name: 'fflate',
    licence: 'MIT',
    by: 'Copyright (c) 2026 Arjun Barrett',
    link: 'https://github.com/101arrowz/fflate',
  },
  { name: 'Mediabunny', licence: 'MPL-2.0', by: 'Vanilagy', link: 'https://github.com/Vanilagy/mediabunny' },
];
/** what it was made with */
const TOOLS = [
  ['Blender', 'https://www.blender.org'],
  ['Vite', 'https://vite.dev'],
  ['Node.js', 'https://nodejs.org'],
  ['PostgreSQL', 'https://www.postgresql.org'],
  ['sharp', 'https://sharp.pixelplumbing.com'],
  ['TypeScript', 'https://www.typescriptlang.org'],
  ['Vitest', 'https://vitest.dev'],
  ['Playwright', 'https://playwright.dev'],
  ['Claude', 'https://claude.com'],
];
/** the text the MIT licence asks to be passed on */
const MIT = `Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;

/** the software, typefaces and textures behind the site; closes the about page */
export function Software() {
  return (
    <>
      <h2>{t('about.openTitle')}</h2>
      <p>
        {t('about.openText')} <a href={SOURCE}>{t('nav.code')}</a>
      </p>
      <h2>{t('about.softwareTitle')}</h2>
      <h3>{t('about.libraries')}</h3>
      {LIBRARIES.map(l => (
        <div class="in-licence" key={l.name}>
          <p>
            <a href={l.link} rel="noopener">
              {l.name}
            </a>{' '}
            · {l.licence}
          </p>
          <p class="in-note">{l.by}</p>
        </div>
      ))}
      <details class="in-licence">
        <summary>MIT · {t('about.licenceText')}</summary>
        <pre lang="en">{MIT}</pre>
      </details>
      <h3>{t('about.tools')}</h3>
      <p>
        {TOOLS.map(([name, link], i) => (
          <>
            {i > 0 && ', '}
            <a key={name} href={link} rel="noopener">
              {name}
            </a>
          </>
        ))}
      </p>
      <h3>{t('about.fonts')}</h3>
      {FONTS.map(f => (
        <div class="in-licence" key={f.name}>
          <p>{f.name} · SIL Open Font License 1.1</p>
          <p class="in-note">
            {f.by}. <a href={f.file}>{t('about.licenceText')}</a>
          </p>
        </div>
      ))}
      <h3>{t('about.textures')}</h3>
      <p>
        {t('about.texturesText')}{' '}
        <a href="https://polyhaven.com/license" rel="noopener">
          Poly Haven
        </a>
        ,{' '}
        <a href="https://docs.ambientcg.com/license/" rel="noopener">
          ambientCG
        </a>
        .
      </p>
      <p class="in-note">{TEXTURE_AUTHORS.join(', ')}</p>
    </>
  );
}
