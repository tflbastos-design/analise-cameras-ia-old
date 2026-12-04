import { z } from 'zod';
export const TIME_ZONE = 'America/Sao_Paulo';
export const ONLINE_SECONDS = 60;
export const MAX_GAP_SECONDS = 90;
export const RETENTION = { events: 90, daily: 365 };
export const sampleSchema = z.object({ workstation_id: z.uuid(), present: z.boolean(), ts: z.iso.datetime({ offset: true }) }).strict();
export const ingestSchema = z.object({ samples: z.array(sampleSchema).min(1).max(500) }).strict();
export const workstationSchema = z.object({ id: z.uuid().optional(), label: z.string().trim().min(1).max(120), camera_label: z.string().trim().max(120), assigned_name: z.string().trim().max(120), notes: z.string().trim().max(2000), is_active: z.boolean() });
export type WorkstationInput = z.infer<typeof workstationSchema>;
export type Workstation = WorkstationInput & { id: string };
export type Live = { workstation_id: string; present: boolean; last_sample_at: string | null; present_since: string | null; last_event_at: string | null };
export type Daily = { workstation_id: string; day: string; productive_seconds: number; first_present_at: string | null; last_present_at: string | null };
export type DashboardData = { workstations: Workstation[]; live: Live[]; daily: Daily[]; isAdmin: boolean };
export function saoDay(date = new Date()) { return new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date); }
export function statusOf(live: Live | undefined, now: number) { if (!live?.last_sample_at || now - Date.parse(live.last_sample_at) > ONLINE_SECONDS * 1000) return 'offline'; return live.present ? 'present' : 'absent'; }
export function duration(seconds: number, withSeconds = false) { const h = Math.floor(seconds / 3600); const m = Math.floor(seconds % 3600 / 60); const s = Math.floor(seconds % 60); return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}${withSeconds ? `:${String(s).padStart(2,'0')}` : ''}`; }
export function shiftDay(day: string, amount: number) { const date = new Date(`${day}T12:00:00Z`); date.setUTCDate(date.getUTCDate() + amount); return date.toISOString().slice(0,10); }
export function weekDays(day: string) { const weekday = new Date(`${day}T12:00:00Z`).getUTCDay(); const monday = shiftDay(day, -(weekday === 0 ? 6 : weekday - 1)); return Array.from({ length: 7 }, (_, i) => shiftDay(monday, i)); }
export function csvCell(value: string) { return `"${value.replace(/^[=+@\-\t\r]/, "'$&").replaceAll('"','""')}"`; }
