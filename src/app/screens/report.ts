import { call, useData, type Range } from '../core';

export interface Person { id: string; name: string; role: string; team: string; calls: number; interested: number; orders: number; paid: number; sales: number }
export interface Report { people: Person[]; days: { day: string; calls: number; sales: number }[] }
export const useReport = (r: Range) => useData(() => call<Report>('performance', { p_from: r.from, p_to: r.to }), [r.from, r.to], 'performance');
export const sum = (rows: Person[], k: 'calls' | 'interested' | 'orders' | 'paid' | 'sales') => rows.reduce((n, p) => n + Number(p[k]), 0);
export const byTeam = (people: Person[]): Person[] => [...new Set(people.map(p => p.team))].map(team => { const rows = people.filter(p => p.team === team); return { id: team, name: team, role: '', team, calls: sum(rows, 'calls'), interested: sum(rows, 'interested'), orders: sum(rows, 'orders'), paid: sum(rows, 'paid'), sales: sum(rows, 'sales') }; });
