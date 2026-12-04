import { saoDay, weekDays, type DashboardData } from './domain';
export function demoData(now: number): DashboardData {
 const names = ['Ana Carolina Souza','Lucas Ferreira','Mariana Oliveira','Pedro Henrique','Juliana Santos','Rafael Costa','Camila Rodrigues','Bruno Almeida'];
 const seconds = [19254,17382,15810,18032,14256,16520,12578,11022];
 const states = [true,true,false,true,false,true,false,true];
 const today = saoDay(new Date(now));
 const workstations = names.map((assigned_name,i) => ({ id:`00000000-0000-4000-8000-${String(i+1).padStart(12,'0')}`, assigned_name,label:`Mesa ${String(i+1).padStart(2,'0')}`,camera_label:`Câmera ${String(i+1).padStart(2,'0')}`,notes:i<4?'Escritório · Ala A':'Escritório · Ala B',is_active:true }));
 return { workstations, isAdmin:true, live:workstations.map((w,i)=>({workstation_id:w.id,present:states[i]??false,last_sample_at:new Date(now-(i===6?240000:10000)).toISOString(),present_since:new Date(now-3600000).toISOString(),last_event_at:new Date(now-3600000).toISOString()})),daily:workstations.flatMap((w,i)=>weekDays(today).filter(d=>d<=today).map((day,j)=>({workstation_id:w.id,day,productive_seconds:day===today?(seconds[i]??0):24000+i*241-j*520,first_present_at:`${day}T11:00:00Z`,last_present_at:new Date(now-10000).toISOString()}))) };
}
