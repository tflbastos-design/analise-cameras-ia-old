import { describe,it,expect } from 'vitest';
import { ingestSchema, statusOf, weekDays, saoDay, MAX_GAP_SECONDS, RETENTION, csvCell } from './domain';
import { equalSecret,verifyHmac } from './security.server';
import { createHmac } from 'node:crypto';
const sample={workstation_id:'00000000-0000-4000-8000-000000000001',present:true,ts:'2026-12-04T12:00:00Z'};
describe('Regras de presença',()=>{
 it('considera online até 60 segundos e offline depois',()=>{const live={workstation_id:sample.workstation_id,present:true,last_sample_at:sample.ts,present_since:sample.ts,last_event_at:sample.ts};const start=Date.parse(sample.ts);expect(statusOf(live,start+60000)).toBe('present');expect(statusOf(live,start+60001)).toBe('offline');});
 it('uma amostra ausente pausa o estado produtivo',()=>expect(statusOf({workstation_id:sample.workstation_id,present:false,last_sample_at:sample.ts,present_since:null,last_event_at:sample.ts},Date.parse(sample.ts))).toBe('absent'));
 it('aceita 500 amostras e recusa 501',()=>{expect(ingestSchema.safeParse({samples:Array(500).fill(sample)}).success).toBe(true);expect(ingestSchema.safeParse({samples:Array(501).fill(sample)}).success).toBe(false);});
 it('exige UUID, booleano e data ISO',()=>{expect(ingestSchema.safeParse({samples:[{...sample,workstation_id:'mesa-1'}]}).success).toBe(false);expect(ingestSchema.safeParse({samples:[{...sample,present:'true'}]}).success).toBe(false);});
 it('proíbe qualquer campo de imagem',()=>expect(ingestSchema.safeParse({samples:[{...sample,image:'binary'}]}).success).toBe(false));
 it('usa segunda a domingo mesmo quando a data é domingo',()=>expect(weekDays('2026-12-06')).toEqual(['2026-11-30','2026-12-01','2026-12-02','2026-12-03','2026-12-04','2026-12-05','2026-12-06']));
 it('o dia muda em São Paulo, não em UTC',()=>{expect(saoDay(new Date('2026-12-04T02:59:59Z'))).toBe('2026-12-03');expect(saoDay(new Date('2026-12-04T03:00:00Z'))).toBe('2026-12-04');});
 it('mantém gap máximo de 90 segundos',()=>expect(MAX_GAP_SECONDS).toBe(90));
 it('retém eventos por 90 e totais por 365 dias',()=>expect(RETENTION).toEqual({events:90,daily:365}));
 it('neutraliza fórmulas na exportação CSV',()=>expect(csvCell('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"'));
});
describe('Segurança da ingestão',()=>{
 it('compara segredos inclusive comprimentos distintos',()=>{expect(equalSecret('abc','abc')).toBe(true);expect(equalSecret('abc','abcd')).toBe(false);});
 it('HMAC aceita 300 segundos e recusa além disso',()=>{const ts='1796385600';const body=JSON.stringify({samples:[sample]});const signature=createHmac('sha256','test-only').update(`${ts}.${body}`).digest('hex');expect(verifyHmac('test-only',ts,signature,body,(Number(ts)+300)*1000)).toBe(true);expect(verifyHmac('test-only',ts,signature,body,(Number(ts)+301)*1000)).toBe(false);});
 it('alteração no corpo invalida a assinatura',()=>{const ts='1796385600';const signature=createHmac('sha256','test-only').update(`${ts}.original`).digest('hex');expect(verifyHmac('test-only',ts,signature,'alterado',Number(ts)*1000)).toBe(false);});
});
