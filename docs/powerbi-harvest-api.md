# GetHarvest Power BI API

`GetHarvest` exposes posted Broiler Harvest & Delivery lines through a password-protected Supabase Edge Function.

## Dataset contract

The endpoint returns one row per active `br_delivery_lines` record from a Posted `BR-DR` document. `from` and `to` filter the saved Delivery Date, inclusively.

| Field | Source |
| --- | --- |
| `farm_description` | Saved harvest farm name, with the current farm name as fallback |
| `farm_code` | Saved harvest farm code, with the current farm code as fallback |
| `building_name` | Saved line building name, with the warehouse name as fallback |
| `date_log` | Delivery Date at midnight |
| `harvest_countnum` | Harvest quantity on the database line |
| `alw` | Allocation-group Net Live Weight divided by the allocation-group harvest quantity |
| `days` | Saved Harvest Age |
| `region` | Current farm Administrative Region |
| `placement_batch` | Linked Cycle Master number, returned as text |
| `batch_number` | Saved DOC inventory batch, returned as text |
| `id` | `br_delivery_lines.id`, used as the pagination cursor |

Missing optional values are returned as `null`. Draft, Cancelled, and voided lines are excluded.

## Manual deployment

Target the same Supabase project used by GetGrowth.

1. In **Supabase Dashboard → SQL Editor**, create a new query, paste the complete contents of `app/sql/new/powerbi_harvest_api.sql`, and run it.
2. In **Edge Functions**, create a function named `powerbi-harvest`.
3. Turn off JWT verification for this function because it uses its own Basic password authentication.
4. Replace the function file with the complete contents of `supabase/functions/powerbi-harvest/index.ts`, then deploy it.
5. Reuse the existing `POWERBI_API_PASSWORD` Edge Function secret used by GetGrowth. Do not put the password in source code.

Running step 1 executes SQL against the selected database. Confirm the target project before running it.

## Request

```text
GET https://<project-ref>.supabase.co/functions/v1/powerbi-harvest?from=2026-11-01&to=2026-11-30&limit=1000
Authorization: Basic <base64(powerbi-vitarich:POWERBI_API_PASSWORD)>
```

Optional pagination parameter:

```text
afterId=<nextAfterId from the previous response>
```

The maximum page size is 1,000. Continue requesting pages while `hasMore` is `true`.

## Response shape

```json
{
  "dataset": "GetHarvest",
  "from": "2026-11-01",
  "to": "2026-11-30",
  "data": [],
  "hasMore": false,
  "nextAfterId": null
}
```

The required Basic username is `powerbi-vitarich`. The password must equal the value stored in the `POWERBI_API_PASSWORD` Edge Function secret.
