import { call, useData } from '../core';
import type { Rank } from '../Ranks';

/** Clients won in one language: first payment done, done this month, and agreed but not paid yet. */
export interface Won extends Rank { month: number; waiting: number }
/** Follow-ups in one language with one response. Ready ones can be given out again. */
export interface Follow { language: string; status: string; n: number; ready: number }
/** Clients by where they are: agreed but unpaid, active, or with an ended subscription. Ready ones can be given out again. */
export interface WonStock { language: string; kind: 'Unpaid' | 'Checking' | 'Starting' | 'Active' | 'Ended'; n: number; ready: number }
/** The pools that fill from the responses callers save. */
export const useResponsePools = () => useData(() => call<{ won: Won[]; follow: Follow[]; renew: Rank[]; clients: WonStock[]; auto: { enabled: boolean; days: number; tries: number; miss_days: number; refuse_days: number } }>('response_pools'), [], 'response-pools');
/** How many leads wait in the pool, by language and by state. */
export const usePool = () => useData(() => call<{ total: number; languages: Rank[]; states: Rank[] }>('lead_pool'), [], 'lead-pool');
