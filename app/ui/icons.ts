// One icon set for this subject: 24 px grid, 1.75 stroke, round caps. Path data only, so plain DOM code can use it too.
export const ICONS = {
  back: 'M19 12H5M11 6l-6 6 6 6',
  close: 'M6 6l12 12M18 6 6 18',
  move: 'M12 3v18M3 12h18M9 5.500 12 3l3 2.500M9 18.500 12 21l3-2.500M5.500 9 3 12l2.500 3M18.500 9 21 12l-2.500 3',
  pull: 'M4 12h15M13 6l6 6-6 6',
  roofless: 'M5 12v8h14v-8M12 20v-8M5 16h7M3 9l5-5M9.500 9l5-5M16 9l5-5',
  walk: 'M13 3.500h.01M12 8l-3 2-1 3M12 8l1 5 3 3 .5 5M12.500 13 10 16l-2 5M12.500 8.500 15 11h2.500',
  'view-top': 'M4 4h16v16H4ZM4 12h16M12 4v16',
  'view-front': 'M3 20h18M5 20v-9l7-6 7 6v9M10 20v-5h4v5',
  bell: 'M6 16v-5a6 6 0 0 1 12 0v5l1.500 2h-15ZM10 21h4M12 5V3',
  menu: 'M4 7h16M4 12h16M4 17h10',
  undo: 'M9 5 4 10l5 5M4 10h10a6 6 0 0 1 0 12h-3',
  redo: 'M15 5l5 5-5 5M20 10H10a6 6 0 0 0 0 12h3',
  dice: 'M5 3.500h14a1.500 1.500 0 0 1 1.500 1.500v14a1.500 1.500 0 0 1-1.500 1.500H5A1.500 1.500 0 0 1 3.500 19V5A1.500 1.500 0 0 1 5 3.500ZM8 8h.01M16 8h.01M12 12h.01M8 16h.01M16 16h.01',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  check: 'M5 12.500 10 17.500 19 7',
  search: 'M10.500 4a6.500 6.500 0 1 1 0 13 6.500 6.500 0 0 1 0-13ZM15.500 15.500 20 20',
  share: 'M12 15V4M8 7.500 12 3.500l4 4M7 11H5v9h14v-9h-2',
  link: 'M10 14a4 4 0 0 0 5.700 0l3-3A4 4 0 0 0 13 5.300l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1',
  download: 'M12 4v11M7.500 10.500 12 15l4.500-4.500M5 20h14',
  film: 'M4 5h16v14H4ZM8 5v14M16 5v14M4 9.500h4M4 14.500h4M16 9.500h4M16 14.500h4',
  picture: 'M4 5h16v14H4ZM4 16l5-5 4 4 2.500-2.500L20 17M15.500 9h.01',
  pair: 'M4 5h16v14H4ZM12 3v18M6.500 15.500h3M14.500 9.500 16 8l1.500 1.500M14.500 15.500h3v-6',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  edit: 'M4 20l1-4.500L16 4.500a2.100 2.100 0 0 1 3 3L8 18.500 4 20ZM14 6.500l3 3',
  trash: 'M4 7h16M9 7V4.500h6V7M6.500 7l1 13h9l1-13M10 11v5M14 11v5',
  copy: 'M9 9h11v11H9ZM15 9V4H4v11h5',
  flag: 'M6 21V4M6 5h11l-2.500 3.500L17 12H6',
  'rotate-left': 'M5 5v5h5M5.500 10a7 7 0 1 1 .5 6',
  'rotate-right': 'M19 5v5h-5M18.500 10a7 7 0 1 0-.5 6',
  'home-view': 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M8 12.500 12 9l4 3.500M9.500 11.500V16h5v-4.500',
  play: 'M8 5.500 19 12 8 18.500Z',
  'chevron-down': 'M6 9.500l6 6 6-6',
  'chevron-right': 'M9.500 6l6 6-6 6',
  info: 'M12 3.500a8.500 8.500 0 1 1 0 17 8.500 8.500 0 0 1 0-17ZM12 11v5.500M12 7.500h.01',
  globe:
    'M12 3.500a8.500 8.500 0 1 1 0 17 8.500 8.500 0 0 1 0-17ZM3.500 12h17M12 3.500c3 3 3 14 0 17M12 3.500c-3 3-3 14 0 17',
  sun: 'M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8ZM12 2.500v2M12 19.500v2M2.500 12h2M19.500 12h2M5.300 5.300l1.400 1.400M17.300 17.300l1.400 1.400M18.700 5.300l-1.400 1.400M6.700 17.300l-1.400 1.400',
  moon: 'M19.500 14.500A8 8 0 0 1 9.500 4.500a8 8 0 1 0 10 10Z',
  // the editor tabs, drawn as parts of a building
  kur: 'M3 20h18M4.500 20v-6h6v6M13.500 20v-6h6v6M9 14V8h6v6M12 5V2.500M10.500 4h3',
  ev: 'M2 10.500 7.500 5h9L22 10.500ZM5 10.500V20h14v-9.500M10 20v-5h4v5M3 20h18',
  cephe:
    'M8.500 20V9.500a3.500 3.500 0 0 1 7 0V20M12 6v14M8.500 13h7M2.500 8.500h3.500V18H2.500ZM18 8.500h3.500V18H18ZM2 20.500h20',
  cumba:
    'M2.500 8 6 4h12l3.500 4ZM5 8v8h14V8M9.700 8v8M14.300 8v8M7 16c0 2.500 1.200 4 3.500 4M17 16c0 2.500-1.200 4-3.500 4',
  hayat: 'M2 7l3-3h14l3 3ZM5 7v13M12 7v13M19 7v13M5 14h14M8.500 14v6M15.500 14v6M3 20h18',
  cati: 'M2 17 7.500 8h9L22 17ZM4.500 17v3.500h15V17M13.500 8V4.500h3V8M5 13h14',
  avlu: 'M2 20h20M3 20v-9h6M15 11h6v9M9 20v-7a3 3 0 0 1 6 0v7M12 10v10M7.500 8 12 4.500 16.500 8',
  ortam:
    'M16.500 4a3 3 0 1 1 0 6 3 3 0 0 1 0-6ZM2 20h20M7 20v-5M7 15a4 4 0 0 1-2-7.500 2.500 2.500 0 0 1 4 0 4 4 0 0 1-2 7.500ZM12 20c2-3.500 5-4.500 9-3',
  // where to share: simple marks
  whatsapp:
    'M4 20.500 5.300 16A8.500 8.500 0 1 1 8.500 19.200ZM9 8.500c-.5 3.500 3 7 6.500 6.500l.5-1.500-2.200-1-1 1c-1.200-.5-2-1.300-2.500-2.500l1-1-1-2.200Z',
  x: 'M4.500 4.500h3.500l11.500 15H16ZM19 4.500 13.300 11M10.700 13.500 5 19.500',
  telegram: 'M3.500 11.500 20.500 4.500 17.500 19.500 11.500 15 8.500 18v-4.500l9-7.500-11 6.500Z',
} as const;
export type IconName = keyof typeof ICONS;
export const iconSvg = (name: IconName) =>
  `<svg class="ui-icon" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="${ICONS[name]}"/></svg>`;
