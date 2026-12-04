import { useState } from 'react';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useSuspenseQuery } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, CircleAlert, Copy, RefreshCw, ShieldCheck, Radio, KeyRound } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { diagnosticsQuery } from '@/features/productivity/diagnostics.functions';
import { detectorState } from '@/features/productivity/diagnostics';
export const Route = createFileRoute('/_authenticated/admin/diagnostico')({
  head: () => ({ meta: [
    { title: 'Diagnóstico de presença | VitrineRH' },
    { name: 'description', content: 'Verifique a configuração de ingestão e os últimos sinais recebidos dos detectores.' },
    { property: 'og:title', content: 'Diagnóstico de presença | VitrineRH' },
    { property: 'og:description', content: 'Diagnóstico protegido da integração de presença, sem exposição de segredos.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary_large_image' },
  ] }),
  loader: ({ context }) => context.queryClient.ensureQueryData(diagnosticsQuery),
  component: Diagnostics,
  errorComponent: ({ error, reset }) => <main className="auth-layout"><section className="auth-panel"><h1 className="text-xl font-semibold">Diagnóstico indisponível</h1><p className="my-5 text-sm text-muted-foreground">{error instanceof Error ? error.message : 'Não foi possível consultar a integração.'}</p><Button onClick={reset}>Tentar novamente</Button><Button asChild variant="link"><Link to="/auth">Voltar ao acesso</Link></Button></section></main>,
});
const formatTime = (value: string) => new Date(value).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
function Diagnostics() {
  const { data, refetch, isFetching, isRefetchError } = useSuspenseQuery(diagnosticsQuery);
  const [copied, setCopied] = useState(false);
  const stateNames = { receiving: 'Recebendo sinais', stale: 'Sem sinal recente', never: 'Sem amostras' };
  return <main className="main-content">
    <Button asChild variant="link" className="mb-5 px-0"><Link to="/admin/produtividade"><ArrowLeft/>Voltar à produtividade</Link></Button>
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4"><div><h1 className="text-[28px] font-semibold">Diagnóstico de presença</h1><p className="mt-2 text-sm text-muted-foreground">Configuração e recebimento do detector</p></div><Button variant="outline" disabled={isFetching} onClick={() => refetch()}><RefreshCw className={isFetching ? 'animate-spin' : ''}/>{isFetching ? 'Verificando…' : 'Atualizar'}</Button></div>
    <div className="compliance"><ShieldCheck className="shrink-0 text-primary" size={20}/><p className="text-xs leading-relaxed text-muted-foreground">Somente o estado de configuração é mostrado. Valores secretos e imagens nunca são exibidos.</p></div>
    {isRefetchError && <p role="alert" className="mt-5 text-sm text-destructive">Não foi possível atualizar. Os dados abaixo são da última consulta bem-sucedida.</p>}
    <div className="my-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <section className="stat-tile"><div className="flex items-center gap-2 text-sm text-muted-foreground"><KeyRound size={17}/>Segredo de ingestão</div><p className={`mt-4 flex items-center gap-2 text-lg font-semibold ${data.configured ? 'text-success' : 'text-warning'}`}>{data.configured ? <CheckCircle2 size={20}/> : <CircleAlert size={20}/>} {data.configured ? 'Configurado' : 'Não configurado'}</p><p className="mt-3 text-xs leading-relaxed text-muted-foreground">{data.configured ? 'Envios exigem autenticação pelo segredo compartilhado.' : 'Envios bloqueados (503). Configure PRESENCE_INGEST_SECRET no projeto e no detector.'}</p></section>
      <section className="stat-tile"><div className="flex items-center gap-2 text-sm text-muted-foreground"><ShieldCheck size={17}/>Assinatura HMAC</div><p className="mt-4 text-lg font-semibold">{data.hmacRequired ? 'Obrigatória' : 'Não configurada'}</p><p className="mt-3 text-xs leading-relaxed text-muted-foreground">{data.hmacRequired ? 'O detector deve enviar timestamp e assinatura válidos.' : 'Proteção opcional. A autenticação pelo segredo continua obrigatória.'}</p></section>
      <section className="stat-tile"><div className="flex items-center gap-2 text-sm text-muted-foreground"><Radio size={17}/>Detectores enviando</div><p className="mt-4 font-mono text-2xl font-semibold">{data.onlineCount} / {data.activeCount}</p><p className="mt-3 text-xs text-muted-foreground">Mesas ativas com amostra nos últimos 60 segundos.</p></section>
    </div>
    <section className="border-y border-border py-6"><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-base font-semibold">Endereço de envio</h2><Button variant="outline" size="sm" onClick={async () => { try { await navigator.clipboard.writeText(`${window.location.origin}/api/public/productivity-ingest`); setCopied(true); } catch { toast.error('Não foi possível copiar o endereço.'); } }}><Copy/>{copied ? 'Copiado' : 'Copiar endereço deste ambiente'}</Button></div><code className="mt-4 block break-all text-xs text-primary">POST /api/public/productivity-ingest</code><p className="mt-3 text-xs leading-relaxed text-muted-foreground">O diagnóstico confirma envios aceitos pelos registros abaixo, sem criar amostras artificiais. Uma consulta no navegador não comprova a conexão da rede onde o detector está instalado. Use o endereço publicado no detector; o endereço de prévia pode ter restrições de acesso.</p></section>
    <section className="py-6"><h2 className="text-base font-semibold">Últimos sinais por mesa</h2><p className="mb-4 mt-1 text-xs text-muted-foreground">Até 30 mesas com atualizações recentes. Amostras repetidas ou antigas não alteram o último sinal.</p>{data.live.length === 0 ? <div className="py-10 text-center"><Radio className="mx-auto mb-3 text-muted-foreground"/><p className="text-sm font-medium">Nenhum envio confirmado</p><p className="mt-2 text-xs text-muted-foreground">{data.configured ? 'Ainda não há amostras aceitas. Verifique o endereço, o segredo e o identificador da mesa no detector.' : 'Configure o segredo antes de conectar o detector.'}</p></div> : <div className="overflow-x-auto rounded-md border border-border bg-card"><table className="report-table"><thead><tr><th>Mesa / câmera</th><th>Conexão</th><th>Última amostra (São Paulo)</th><th>Presença</th></tr></thead><tbody>{data.live.map(live => { const state = detectorState(live.last_sample_at, data.checkedAt); return <tr key={live.workstation_id}><td><strong>{live.productivity_workstations?.label ?? 'Mesa'}</strong><span className="mt-1 block text-muted-foreground">{live.productivity_workstations?.camera_label || 'Sem câmera'}{live.productivity_workstations?.is_active === false ? ' · Inativa' : ''}</span></td><td><span className={`status-pill ${state === 'receiving' ? 'present' : 'offline'}`}><span className="status-dot"/>{stateNames[state]}</span></td><td>{live.last_sample_at ? formatTime(live.last_sample_at) : 'Nenhuma amostra'}</td><td>{live.present ? 'Na mesa' : 'Ausente'}</td></tr>; })}</tbody></table></div>}</section>
    <section className="border-t border-border py-6"><h2 className="text-base font-semibold">Transições recebidas</h2><p className="mb-4 mt-1 text-xs text-muted-foreground">Últimos 20 eventos de sentou ou levantou. Presença contínua atualiza o sinal sem criar uma nova transição.</p>{data.events.length === 0 ? <p className="py-5 text-sm text-muted-foreground">Nenhuma transição registrada.</p> : <div className="overflow-x-auto rounded-md border border-border bg-card"><table className="report-table"><thead><tr><th>Mesa</th><th>Evento</th><th>Horário (São Paulo)</th></tr></thead><tbody>{data.events.map(event => <tr key={event.id}><td>{event.productivity_workstations?.label ?? 'Mesa'}</td><td>{event.kind === 'sat' ? 'Sentou' : 'Levantou'}</td><td>{formatTime(event.at)}</td></tr>)}</tbody></table></div>}</section>
    <p className="mt-4 text-xs text-muted-foreground">Última verificação: {formatTime(data.checkedAt)}</p>
  </main>;
}
