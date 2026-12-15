// src/hooks/useClubSummaries.js — what each of the reader's clubs is doing.
//
// One call (get_dashboard_clubs_summary) for every club: member count, the
// session that matters now (active, else the last one, else the next), its
// book and a few faces. Used by the Dashboard's clubs widget and the Book
// Clubs page, over the club index already in shared state.

import { useEffect, useState } from 'react';
import { supabase } from '../lib/api/supabase';

/**
 * @param {{ id: string } | null} user
 * @param {object[]} clubs  the reader's club index (useClubs().clubs)
 * @returns {Map<string, object> | null}  by club id; null while loading, empty
 *   if the call failed, so a caller can always fall back to the club's name.
 */
export function useClubSummaries(user, clubs) {
  const [byId, setById] = useState(null);

  useEffect(() => {
    if (!user || !clubs?.length) { setById(new Map()); return undefined; }
    let cancelled = false;
    supabase.rpc('get_dashboard_clubs_summary').then(({ data, error }) => {
      if (cancelled) return;
      if (error) console.error('get_dashboard_clubs_summary failed', error);
      setById(new Map((error ? [] : data || []).map((s) => [s.id, s])));
    });
    return () => { cancelled = true; };
  }, [user, clubs]);

  return byId;
}
