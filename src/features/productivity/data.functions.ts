import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { workstationSchema } from './domain';
const rangeSchema = z.object({ from:z.iso.date(),to:z.iso.date() }).refine(v=>v.from<=v.to && (Date.parse(v.to)-Date.parse(v.from))/86400000<=7);
export const getProductivity = createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator(rangeSchema).handler(async({data,context})=>{
 const {data:allowed,error:roleError}=await context.supabase.rpc('productivity_can_read');
 if(roleError || !allowed) throw new Error('Seu acesso ainda não foi autorizado pelo administrador.');
 const {data:isAdmin}=await context.supabase.rpc('is_admin');
 const workstations=[]; const live=[]; const daily=[];
 for(let from=0;;from+=500){ const result=await context.supabase.from('productivity_workstations').select('id,label,camera_label,assigned_name,notes,is_active').order('label').range(from,from+499); if(result.error) throw new Error('Não foi possível carregar as mesas.'); workstations.push(...result.data); if(result.data.length<500) break; }
 for(let from=0;;from+=500){ const result=await context.supabase.from('productivity_live').select('workstation_id,present,last_sample_at,present_since,last_event_at').order('workstation_id').range(from,from+499); if(result.error) throw new Error('Não foi possível carregar a presença.'); live.push(...result.data); if(result.data.length<500) break; }
 for(let from=0;;from+=500){ const result=await context.supabase.from('productivity_daily').select('workstation_id,day,productive_seconds,first_present_at,last_present_at').gte('day',data.from).lte('day',data.to).order('day').order('workstation_id').range(from,from+499); if(result.error) throw new Error('Não foi possível carregar os tempos.'); daily.push(...result.data); if(result.data.length<500) break; }
 return {workstations,live,daily,isAdmin:!!isAdmin};
});
export const saveWorkstation=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator(workstationSchema).handler(async({data,context})=>{
 const {data:admin}=await context.supabase.rpc('is_admin'); if(!admin) throw new Error('Somente administradores podem cadastrar mesas.');
 const {id,...fields}=data;
 const result=id?await context.supabase.from('productivity_workstations').update(fields).eq('id',id).select('id').single():await context.supabase.from('productivity_workstations').insert(fields).select('id').single();
 if(result.error) throw new Error('Não foi possível salvar a mesa.'); return result.data;
});
export const deleteWorkstation=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator(z.object({id:z.uuid()})).handler(async({data,context})=>{
 const {data:admin}=await context.supabase.rpc('is_admin'); if(!admin) throw new Error('Somente administradores podem excluir mesas.');
 const result=await context.supabase.from('productivity_workstations').delete().eq('id',data.id); if(result.error) throw new Error('Não foi possível excluir a mesa.'); return {ok:true};
});
