import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { queryOptions } from '@tanstack/react-query';
export const getDiagnostics = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: allowed, error: roleError } = await context.supabase.rpc('productivity_can_read');
    if (roleError || !allowed) throw new Error('Seu acesso ao diagnóstico ainda não foi autorizado.');
    const checkedAt = new Date().toISOString();
    const recentCutoff = new Date(Date.parse(checkedAt) - 60_000).toISOString();
    const [live, events, active, online] = await Promise.all([
      context.supabase.from('productivity_live').select('workstation_id,present,last_sample_at,updated_at,productivity_workstations(label,camera_label,is_active)').order('updated_at', { ascending: false }).limit(30),
      context.supabase.from('productivity_events').select('id,kind,at,productivity_workstations(label)').order('at', { ascending: false }).limit(20),
      context.supabase.from('productivity_workstations').select('id', { count: 'exact', head: true }).eq('is_active', true),
      context.supabase.from('productivity_live').select('workstation_id,productivity_workstations!inner(is_active)', { count: 'exact', head: true }).eq('productivity_workstations.is_active', true).gte('last_sample_at', recentCutoff),
    ]);
    if (live.error || events.error || active.error || online.error) throw new Error('Não foi possível consultar os registros de recebimento.');
    return {
      configured: !!process.env['PRESENCE_INGEST_SECRET'],
      hmacRequired: !!process.env['PRESENCE_HMAC_SECRET'],
      checkedAt,
      activeCount: active.count ?? 0,
      onlineCount: online.count ?? 0,
      live: live.data,
      events: events.data,
    };
  });
export const diagnosticsQuery = queryOptions({ queryKey: ['productivity-diagnostics'], queryFn: () => getDiagnostics(), staleTime: 5_000, refetchInterval: 10_000 });
