import type { SupabaseClient } from '@supabase/supabase-js';

/** Public holiday greetings (Uganda time). Set up in Admin → Holidays. */
export interface Holiday {
  id: number;
  name: string;
  month: number | null;
  day: number | null;
  on_date: string | null;
  title: string;
  message: string;
  icon: string;
  active: boolean;
  /** Optional picture for the pop-up (portrait, with space at the top for the words). */
  image_url?: string | null;
}

export async function getTodayHoliday(sb: SupabaseClient): Promise<Holiday | null> {
  const { data, error } = await sb.rpc('today_holiday');
  if (error || !data || !(data as Holiday).id) return null;
  return data as Holiday;
}

/** Emoji for each greeting icon (works on web and in the app). */
export const HOLIDAY_EMOJI: Record<string, string> = {
  tree: '🎄', sparkles: '🎉', flag: '🇺🇬', heart: '🕊️', flower: '🌸', hammer: '🛠️',
  star: '⭐', gift: '🎁', egg: '🐣', moon: '🌙', cake: '🎂',
};
export const holidayEmoji = (icon: string) => HOLIDAY_EMOJI[icon] ?? '🎉';

/** Today's date in Uganda (YYYY-MM-DD), so each greeting shows once per day. */
export const ugandaDay = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
