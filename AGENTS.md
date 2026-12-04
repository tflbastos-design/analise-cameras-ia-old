<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Productivity architecture
- External detector ingestion uses the authenticated `/api/public/productivity-ingest` TanStack route; this stack does not create new Supabase Edge Functions.
- Presence accumulation is transactional in a service-role-only Postgres RPC with workstation locking and São Paulo midnight splitting; stale, duplicate and out-of-order samples cannot inflate totals.
- Real HR data lives only under the authenticated admin route and role-scoped RLS; the public index is a clearly labeled fictional demonstration to avoid exposing employee data.
- Shared pure domain rules and server-only signature verification are separately testable; demo changes stay in React state and are never saved as real records.

- Diagnostics are authenticated and role-scoped, expose only boolean secret configuration, and infer detector delivery from persisted telemetry without synthetic ingestion or returning secret-derived details.
- Fixed-window ingestion throttles use the service-role-only Postgres RPC before body parsing, hash client IPs, and fail open on limiter infrastructure errors; `services/presence-detector/` only documents the external on-premises service and is never deployed with the app.

## Continuous integration
- Every pull request to `main` runs `bun run typecheck` and `bun run build` through `.github/workflows/ci.yml`; keep both passing and keep `bun.lock` in sync with `package.json`.
