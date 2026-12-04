# VitrineRH — Produtividade por câmera

Módulo administrativo de RH construído com React, TypeScript, Tailwind, shadcn/ui, TanStack Start e Lovable Cloud. Não recebe nem armazena imagens, URLs RTSP ou vídeos.

## Telas e acesso

- `/`: demonstração pública com nomes e tempos fictícios; alterações na demonstração não são persistidas.
- `/auth`: entrar, cadastrar, recuperar senha; email/senha, Google e Lovable.
- `/admin/produtividade`: painel real protegido, abas diárias, semanais e cadastro de mesas.
- `/redefinir-senha`: recuperação da senha.

O e-mail informado pelo proprietário está reservado em `productivity_admin_invitations`. Após cadastrar e confirmar esse e-mail, recebe `admin` por um gatilho protegido. Não existe promoção automática para o primeiro visitante. Outros usuários precisam de um papel atribuído por uma operação privilegiada em `user_roles`: `admin`, `rh` ou `gerente`. Colaboradores monitorados não têm conta: `assigned_name` é texto livre. O backend é único para preview e produção.

## Detecção externa e ingestão

O detector Python (RTSP + YOLO/OpenCV) **não faz parte do deploy deste projeto**. Roda on-premises, perto das câmeras. Seu protocolo e um exemplo de configuração estão em `services/presence-detector/`. A integração envia somente JSON:

```json
{"samples":[{"workstation_id":"UUID_DA_MESA","present":true,"ts":"2026-12-04T16:00:00Z"}]}
```

Endpoint TanStack equivalente à função HTTP solicitada: `POST /api/public/productivity-ingest`. Nesta arquitetura não se cria uma nova Supabase Edge Function. Após publicar, use o domínio publicado com esse caminho. O prefixo é acessível ao detector sem login de pessoa; o próprio endpoint exige segredo.

Cabeçalhos:
- `Content-Type: application/json`
- `x-presence-secret`: mesmo valor de `PRESENCE_INGEST_SECRET` configurado nos segredos do projeto e no detector.
- `apikey`: a chave pública é necessária somente ao acessar um gateway que a exige; a rota TanStack não depende desse cabeçalho e ele nunca substitui o segredo.

Segredos (Configurações → Segredos; jamais em arquivos versionados):
- **PRESENCE_INGEST_SECRET**: obrigatório, compartilhado com o detector. Sem ele o endpoint retorna 503 e não escreve dados.
- **PRESENCE_HMAC_SECRET**: opcional, também compartilhado. Quando configurado, a assinatura passa a ser obrigatória.
- **PRESENCE_RATELIMIT_PER_IP**: opcional, padrão 120 requisições por IP em 60 segundos.
- **PRESENCE_RATELIMIT_GLOBAL**: opcional, padrão 2000 requisições globais em 60 segundos.

HMAC: `x-presence-timestamp` é Unix time inteiro em segundos. `x-presence-signature` é hexadecimal de HMAC-SHA256 sobre `${timestamp}.${rawBody}`, com tolerância de 300 segundos. O detector deve assinar exatamente os bytes do JSON que envia. O segredo e a assinatura são comparados em tempo constante. Amostras repetidas e fora de ordem são ignoradas pelo RPC, impedindo dupla contagem; a assinatura tem janela temporal, não um registro global de nonces.

Máximo 500 amostras por requisição e 150 KB de corpo; UUID, booleano e timestamps ISO são validados, campos extras (inclusive imagens) são recusados. Amostras até 30 segundos no futuro são toleradas; acima disso são recusadas. O endpoint ordena amostras pelo tempo antes de aplicar. Retorna `accepted` e `failed_indices` (índices originais); status 207 indica falhas parciais. `accepted` inclui duplicatas ignoradas idempotentemente. Reenvio do lote é seguro quanto ao tempo; lotes antigos após amostras mais novas são ignorados e não reconstroem o histórico.

O limite de ingestão usa janelas fixas de 60 segundos no Postgres e é aplicado após validar `x-presence-secret`, antes de ler o corpo. O primeiro IP de `x-forwarded-for` (ou `x-real-ip`, com `unknown` como fallback) é reduzido a um hash SHA-256; o IP cru não é armazenado. O limite por IP é verificado antes do global. Ao estourar qualquer limite, a resposta é HTTP 429 com `Retry-After: 60` e `{ "error": "Rate limit exceeded" }`. Uma falha de infraestrutura no próprio controle de limite é registrada e não bloqueia a ingestão (fail-open).

## Acúmulo e segurança

`productivity_ingest_sample` bloqueia a mesa durante cada atualização. Soma apenas entre duas amostras presentes consecutivas, gap até 90 segundos. Uma amostra ausente ou gap acima desse limite não soma nada. Os intervalos atravessando meia-noite são divididos no fuso `America/Sao_Paulo`. Não há cronômetro extrapolando o último sinal no navegador: o valor é confirmado pelas amostras recebidas, atualizado a cada 15 segundos. Mais de 60 segundos sem sinal aparece offline.

Tabelas: `productivity_workstations`, `productivity_live`, `productivity_events`, `productivity_daily`. Há grants explícitos, RLS e helpers `is_admin`, `has_role` e `productivity_can_read`. Apenas admin cria, edita ou exclui mesas. Admin, RH e gerente leem dados. Telemetria e RPCs de ingestão/expurgo só recebem escrita por service role. A chave privilegiada nunca vai ao navegador.

Excluir uma mesa remove seu histórico por cascata e exige confirmação; para conservar histórico, desative a mesa. As estatísticas do dia consideram mesas ativas. CSV exporta os registros filtrados e neutraliza fórmulas em nomes.

## Retenção e LGPD

`productivity_purge(90,365,false)` remove eventos anteriores a 90 dias e totais diários anteriores a 365 dias, preservando `productivity_live`. `p_dry_run=true` informa as quantidades sem apagar. A programação `productivity-daily-retention` chama `/api/public/productivity-purge` diariamente às 06:00 UTC (03:00 São Paulo), autenticada pelo segredo gerenciado `LOVABLE_CRON_SECRET`. O horário pode variar cerca de 30 segundos. Publicar é necessário para a execução na URL de produção; nenhuma câmera é processada por esta rotina.

O aviso LGPD é informativo: não constitui certificação. A organização é responsável por base legal, aviso prévio, necessidade/proporcionalidade, transparência e atendimento de direitos.

## Entregáveis e testes

- Migrações em `drizzle/migrations/`, gerenciadas pelo Lovable.
- Recepção HTTP e expurgo em `src/routes/api/public/`.
- Consultas e módulos em `src/features/productivity/`.
- Testes: `bunx vitest run src/features/productivity/*.test.ts src/test/app-routing.test.tsx --maxWorkers=2`; verificação de tipos: `bun run typecheck`.
- Testes PostgreSQL transacionais em `db/tests/productivity.sql`; usam apenas uma mesa temporária e rollback.
- Verificação contínua: `.github/workflows/ci.yml` executa `bun run typecheck` e `bun run build` em todo pull request para `main`. Nenhum segredo é necessário: a build não usa as chaves do backend.

O serviço Python, as câmeras e o segredo compartilhado não estão configurados por este projeto. Antes de operação real, publicar, configurar segredos no projeto e no detector, cadastrar mesas e testar as amostras de ponta a ponta.
