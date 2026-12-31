import { saveEpisodeProgress, saveProgress } from '@cinewave/shared';
import { browserClient } from '@/lib/supabase/browser';

/**
 * Saves the viewer's place straight from the browser to the database (its
 * rules only let people write their own rows), the same way the Android app
 * does. Don't move this back to a server action: it runs every few seconds
 * for every viewer and used up the hosting plan's processing time.
 */
export async function saveWatchProgress(titleId: string, position: number, duration?: number, episodeId?: string) {
  const sb = browserClient();
  const { data, error } = await sb.auth.getSession();
  if (error) throw error;
  const userId = data.session?.user.id;
  if (!userId) return;
  if (episodeId) await saveEpisodeProgress(sb, userId, titleId, episodeId, position, duration);
  else await saveProgress(sb, userId, titleId, position, duration);
}
