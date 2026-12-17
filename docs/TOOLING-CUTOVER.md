# Tooling cutover: ODP-1739

This is an operator plan, not an executed migration. Do not delete the old installation before queue drain and delivery checks succeed.

## Prerequisites

- Set `CLOUDFLARE_ACCOUNT_ID` to Tooling outside the repo. Use locked Wrangler **4.133.0** (`pnpm exec wrangler`). Do not deploy this config to prod.
- Apply https://github.com/makespan/infra/pull/237 before cutover. Redirect rules run before Workers. The exception must include `ghoodoo.makespan.net`.
- Wrangler owns the custom domain and its DNS record. Do not add a competing record to the infra zone JSON. `cloudflare_dns_record.company` manages only enumerated records, not the whole zone. This follows the existing roadmap custom domain convention.
- The deploy token needs Tooling account Workers Scripts Edit, Queues Edit, Connectivity Directory Bind, and Workers Tail Read. Custom domain setup needs zone Workers Routes Edit and Zone Read on makespan.net. The current tools apply token lacks Queues permission; add it before deployment. No VPC Admin permission is needed.

## Configuration and credentials

Dashboard variables in Tooling (do not assume `keep_vars` copies prod values):

| Variable | Value/source |
| --- | --- |
| ODOO_URL | `https://odoo.makespan.net` |
| ODOO_DATABASE | `odoo_prod` |
| ODOO_USERNAME | `github-bot@makespan.com` |
| ODOO_STAGE_DONE | `Done` |
| ODOO_STAGE_CANCELED | `Canceled` |
| ODOO_STAGE_IN_PROGRESS | `In Progress` |
| ODOO_STAGE_REVIEW | `43` |
| ODOO_USER_MAPPING | Parent supplies the existing JSON map; never commit it |
| SENTRY_ENABLE_LOGS | `true` |
| SENTRY_ENVIRONMENT | `production` |

Set Tooling secrets through secure input, never command arguments or chat:

- `ODOO_API_KEY`: create a **new** Odoo API key for github-bot@makespan.com, with the same controlled process as the mail-bot key. Confirm its task/chatter permissions. Do not reuse the mail-bot key.
- `GITHUB_WEBHOOK_SECRET`: generate a new random secret. Set this same value on the new Worker and the GitHub webhook at cutover. Retain the old secret securely for rollback while prod remains live.
- `SENTRY_DSN`: obtain from the existing Sentry project. Prod secret values cannot be read back through Wrangler.
- `GITHUB_TOKEN` is optional and is not in the supplied prod secret inventory. Add it only if GitHub PR comments are required.

No Access credentials belong in the new Worker. Keep the old prod service token and secrets until rollback and queue drain are no longer needed.

## Read-only proof

Use the prepared ignored `wrangler.probe.local.jsonc` in this worktree. It has only the Tooling VPC binding and `tools/vpc-probe.ts`, without production queues or routes. For a fresh checkout, follow the README to create it.

Supply `ODOO_URL`, `ODOO_DATABASE`, `ODOO_USERNAME`, and the new `ODOO_API_KEY` through ignored `.dev.vars`. Remote dev does **not** inherit deployed secrets. It uploads these values to Cloudflare for the preview session. Do not share the remote preview URL.

```bash
pnpm exec wrangler dev --remote --config wrangler.probe.local.jsonc --ip 127.0.0.1 --inspector-ip 127.0.0.1 --port 8789
# Separate terminal:
curl --fail-with-body http://127.0.0.1:8789/probe
```

Expect `health: 200` and `authenticatedRead: "ok"`. The probe uses `/web/health` and an authenticated `res.users` read through the **same JSON-RPC adapter** as production. No records are changed. Stop dev after the proof. A successful JSON-2-only mail probe does not establish that this Worker's JSON-RPC authentication works; this probe must pass.

## Cutover order

1. Apply the redirect exception. Check the Tooling account and token permissions.
2. The operator creates the queues once; application code does not create queues:

   ```bash
   pnpm exec wrangler queues create ghoodoo-events
   pnpm exec wrangler queues create ghoodoo-events-dlq
   ```

3. Configure the Tooling vars and secrets. If the Worker does not yet exist, an initial `wrangler deploy` can create it with empty queues, before secret/variable setup. It must not receive production webhooks yet. No writes occur without queue events.
4. Run the read-only proof. Record prod's active Worker version, old webhook URL/secret, queue backlog and DLQ state. Keep prod running.
5. Deploy the new Worker with `pnpm exec wrangler deploy`. This registers the Tooling consumer and custom domain. Wait for TLS and routing. Confirm the new endpoint is live. Start `pnpm exec wrangler tail --format json`.
6. Change the **existing** repository webhook on `makespan/makespan`, id `594022340`: update URL to `https://ghoodoo.makespan.net/webhook` and the secret **together**. The parent can PATCH `repos/makespan/makespan/hooks/594022340/config` through `gh` with securely supplied JSON input. Preserve JSON content type, `push`/`pull_request`, and active state. Do not create a second active hook.
7. Verify GitHub delivery responses are 202, then `GitHub event processed` logs and expected Odoo effects. A 202 proves queue acceptance, not Odoo completion. Check retries and Tooling DLQ. Redeliver any failed or uncertain cutover deliveries after checking existing effects.
8. Allow the prod queue to drain while the old consumer remains active. Existing messages stay in prod; they do not move across accounts. Check prod DLQ and resolve/redrive it before retirement. Check old in-flight GitHub deliveries for late arrivals. Recheck queue emptiness after a quiet period. At-least-once delivery remains possible; stage-order/delivery markers limit duplicate effects.
9. Only after stable processing, no outstanding old GitHub deliveries, empty prod backlog, and resolved prod DLQ: delete prod Worker, then its queues, then its Access service token. This deletes recovery data, so it requires explicit operator approval. Do not revoke a token used by another integration.

The parent identified this as one repo webhook, not an org hook or GitHub App. Last known delivery was 202. Read-only checks here returned no hooks for julian-r/ghoodoo or makespan/infra. Org hook visibility requires `admin:org_hook`, which the local OAuth token lacks. The parent's confirmed makespan/makespan hook is the migration target. Multi-repository support is ODP-1886 and is outside this change.

## Rollback

For a later **same-account** release, first record `pnpm exec wrangler versions list`. Inspect a version with `pnpm exec wrangler versions view VERSION_ID`. Roll back with:

```bash
pnpm exec wrangler rollback PREVIOUS_VERSION_ID --message "Restore previous version"
```

For this **cross-account move**, Tooling has no old prod version. Before prod retirement, restore the webhook's old URL **and old secret together**, keep both consumers running, and drain Tooling's accepted messages. Restore prod's original vars/token if changed. Inspect and redeliver failed GitHub deliveries; do not discard either account's backlog. Odoo writes and queue acknowledgements do not roll back. After prod deletion, rollback requires recreating its resources and credentials; therefore defer deletion until the new path is stable.

## Validation performed

Unit tests, typecheck, Biome, and both Wrangler packaging dry runs pass. No authenticated probe, deployment, plan, Odoo change, or webhook change was run by this implementation task. The infra PR has static JSON/ownership and formatting checks; CI must verify the live Terraform plan.
