import type { DateOption, Event } from './event.js';

export interface OptionTally {
  dateOption: Readonly<DateOption>;
  yes: number;
  ifNeeded: number;
  no: number;
  noResponse: number;
}

export interface DatePollTally {
  /** Sorted by start time. */
  options: OptionTally[];
  /** Advisory pick (feature doc §4.5.3); the host always confirms manually. */
  bestDateOptionId: string | null;
}

/** Totals per date option across the event's current invitees. */
export function tallyDatePoll(event: Event): DatePollTally {
  const invitees = new Set(event.invitees.map((i) => i.userId));
  const options = event.dateOptions.map((dateOption): OptionTally => {
    const answers = event.availability.filter(
      (a) => a.dateOptionId === dateOption.id && invitees.has(a.userId),
    );
    const count = (v: string) => answers.filter((a) => a.availability === v).length;
    return {
      dateOption,
      yes: count('yes'),
      ifNeeded: count('if_needed'),
      no: count('no'),
      noResponse: invitees.size - answers.length,
    };
  });

  // Most yes, then fewest no, then most if-needed; options are already earliest-first,
  // so a stable sort keeps the earliest among full ties.
  const best = [...options].sort(
    (a, b) => b.yes - a.yes || a.no - b.no || b.ifNeeded - a.ifNeeded,
  )[0];
  return { options, bestDateOptionId: best?.dateOption.id ?? null };
}
