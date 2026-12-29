// What the server returns. Used by the client, the server and the tests. Types only.
import type { House, StyleId } from '../core/model.ts';

export type Lang = 'tr' | 'en';
export interface Rating {
  count: number;
  avg: number | null;
}
export interface Card {
  id: string;
  name: string;
  author: string;
  province: number | null;
  style: StyleId;
  /** null also when the source is gone, hidden or known only to people with the link */
  remixOf: string | null;
  /** Usta score 0..100, null when the server could not compute it */
  usta: number | null;
  rating: Rating;
  views: number;
  remixes: number;
  /** unix seconds */
  created: number;
  updated: number;
  /** 4:5 poster; null = not uploaded (or waiting for review): draw a placeholder */
  thumb: string | null;
  /** 1200x630 */
  og: string | null;
}
/** one remix ancestor; all null when it was deleted or hidden */
export interface Ancestor {
  id: string | null;
  name: string | null;
  author: string | null;
}
export interface Design extends Card {
  lang: Lang;
  listed: boolean;
  /** nearest first, at most 5 */
  chain: Ancestor[];
  house: House;
}
/** the seven geographic regions, for people who name a region instead of a province */
export const REGIONS = ['marmara', 'ege', 'akdeniz', 'icanadolu', 'karadeniz', 'doguanadolu', 'guneydogu'] as const;
export type Region = (typeof REGIONS)[number];
/** how a visitor is shown next to the teas */
export interface TeaName {
  nick: string;
  /** plate number as text or a Region; null = not told */
  place: string | null;
}
export interface Tea extends TeaName {
  stars: number;
}
export interface Teas {
  /** newest first */
  items: Tea[];
  /** pass it as `before` for the next page */
  next: number | null;
  /** ratings without a name */
  guests: number;
}
export interface Rated {
  stars: number;
  rating: Rating;
  /** the name this tea is shown with; null = none */
  me: TeaName | null;
}
/** theme: the houses of the week that belong to its theme (app/core/theme.ts) */
export type Sort = 'trend' | 'new' | 'week' | 'theme' | 'top';
export interface ListParams {
  sort?: Sort;
  limit?: number;
  cursor?: string;
  /** at most one of the next three */
  province?: number;
  style?: StyleId;
  remixOf?: string;
  /** with sort=week and sort=theme: the week before */
  week?: 'prev';
}
export interface Page {
  items: Card[];
  next: string | null;
}
export interface LeagueRow {
  province: number;
  designs: number;
  score: number;
  best: { id: string; name: string; thumb: string | null } | null;
}
export interface LeagueMonth {
  month: string;
  rows: LeagueRow[];
}
export interface League extends LeagueMonth {
  /** unix seconds of the last recompute, null if never */
  updated: number | null;
  /** present when the month has fewer than 5 designs */
  previous?: LeagueMonth;
}
export interface Config {
  readOnly: boolean;
  /** photos of real village houses are taken */
  photos: boolean;
}

/** Limits of the photo section, the same for the form and the server. */
export const PHOTO_RULES = {
  /** version of the permission text (photos.may, photos.people); raise it when the text changes its meaning */
  consent: 1,
  photos: 6,
  bytes: 1_500_000,
  longSide: 2048,
  shortSide: 480,
  place: 60,
  story: 600,
  credit: 40,
  /** photos of one device that may wait for a person at the same time */
  waiting: 24,
  /** Promised in the privacy text: a photo is deleted once a person has looked at it, and after this many days if
   *  nobody has. The text of a set that was looked at stays for textDays. */
  keepDays: 15,
  textDays: 730,
} as const;
export interface PhotoSetInput {
  province: number | null;
  /** district or village */
  place: string;
  story: string;
  /** how the sender wants to be named; empty = not at all */
  credit: string;
  lang: 'tr' | 'en';
  consent: number;
}
export const REPORT_REASONS = ['insult', 'personal', 'obscene', 'spam', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
export const EVENT_NAMES = [
  'land',
  'land_home',
  'land_design',
  'editor_open',
  'first_change',
  'publish_open',
  'publish_ok',
  'publish_err',
  'share_tap',
  'remix_start',
  'rate',
  'photo_ok',
  'story_ok',
  'video_ok',
  'trio_pick',
  'theme_ok',
  'pair_ok',
  'webgl_fail',
] as const;
export type EventName = (typeof EVENT_NAMES)[number];
/** where somebody came from (utm_source of the address); whatever is not listed counts as "other" */
export const SOURCES = [
  'google',
  'instagram',
  'facebook',
  'youtube',
  'tiktok',
  'x',
  'linkedin',
  'whatsapp',
  'other',
] as const;
export type Source = (typeof SOURCES)[number];
/** the events that are also counted for each source */
export const SOURCED: readonly EventName[] = ['land', 'first_change', 'publish_ok'];
export interface PublishInput {
  house: House;
  author?: string;
  /** defaults to house.province */
  province?: number | null;
  lang?: Lang;
  /** false = only people with the link see it */
  listed?: boolean;
  /** publish only */
  remixOf?: string | null;
}
export interface Published {
  id: string;
  editKey: string;
  url: string;
  design: Design;
}
export interface MineItem {
  id: string;
  ok: boolean;
  hidden?: boolean;
  listed?: boolean;
  design?: Card;
}
