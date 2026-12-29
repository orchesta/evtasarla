import type { Rating } from '../api/types.ts';
import { t } from '../i18n/index.ts';

/** two glasses are not an average yet */
export const hasAverage = (r: Rating): r is Rating & { avg: number } => r.avg !== null && r.count >= 3;
export function averageText(r: Rating): string {
  if (hasAverage(r)) return t('rate.average', { avg: r.avg, n: r.count });
  return r.count ? t('rate.few', { n: r.count }) : t('rate.fresh');
}
