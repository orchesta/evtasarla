// Addresses of the models and textures. The version in them changes with their contents, so browsers may keep them for good.
const VERSION = { kit: import.meta.env.KIT_VERSION, tex: import.meta.env.TEX_VERSION };

export const fileUrl = (base: string, folder: keyof typeof VERSION, name: string): string =>
  `${base}${folder}/${name}?v=${VERSION[folder]}`;
