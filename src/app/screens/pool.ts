import { call, useData } from '../core';
import type { Rank } from '../Ranks';

/** How many leads wait in the pool, by language and by state. */
export const usePool = () => useData(() => call<{ total: number; languages: Rank[]; states: Rank[] }>('lead_pool'), [], 'lead-pool');
