import { MONTHS } from '@bunora/shared';
import { localDateString } from '../../common/util/dates';

export interface PeriodPlan {
  name: string;
  start: string;
  end: string;
}

function ymd(y: number, m: number, d: number) {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toISOString().slice(0, 10);
}

/** Fiscal year (12 monthly periods) that contains `today` for a year starting in `startMonth`. */
export function planFiscalYear(today: Date, timeZone: string, startMonth: number) {
  const [y, m] = localDateString(today, timeZone).split('-').map(Number);
  const startYear = m >= startMonth ? y : y - 1;
  const periods: PeriodPlan[] = [];
  for (let i = 0; i < 12; i++) {
    const month = ((startMonth - 1 + i) % 12) + 1;
    const year = startYear + Math.floor((startMonth - 1 + i) / 12);
    periods.push({
      name: `${MONTHS[month - 1].slice(0, 3)} ${year}`,
      start: ymd(year, month, 1),
      end: ymd(year, month + 1, 0),
    });
  }
  const endYear = startMonth === 1 ? startYear : startYear + 1;
  return {
    name: startMonth === 1 ? `FY ${startYear}` : `FY ${startYear}/${String(endYear).slice(2)}`,
    start: periods[0].start,
    end: periods[11].end,
    periods,
  };
}
