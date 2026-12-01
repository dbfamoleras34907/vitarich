// @ts-expect-error The Supabase Deno runtime resolves npm: specifiers.
import { createClient } from 'npm:@supabase/supabase-js@2.94.0'

declare const Deno: {
  env: { get(name: string): string | undefined }
  serve(handler: (request: Request) => Response | Promise<Response>): void
}

const DATASET = 'GetHarvest'
const API_USERNAME = 'powerbi-vitarich'
const DEFAULT_LIMIT = 1000
const MAX_LIMIT = 1000

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
}

type HarvestRow = {
  farm_description: string | null
  farm_code: string | null
  building_name: string | null
  date_log: string
  harvest_countnum: number
  alw: number | null
  days: number | null
  region: string | null
  placement_batch: string | null
  batch_number: string | null
  id: number
}

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return Response.json(body, {
    status,
    headers: { ...corsHeaders, ...headers },
  })
}

function readSecretKey() {
  const keyMap = Deno.env.get('SUPABASE_SECRET_KEYS')
  if (keyMap) {
    try {
      const parsed = JSON.parse(keyMap) as Record<string, unknown>
      if (typeof parsed.default === 'string' && parsed.default.trim()) return parsed.default
    } catch {
      // Fall through to the singular/current and legacy environment variables.
    }
  }

  return Deno.env.get('SUPABASE_SECRET_KEY')
    ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    ?? ''
}

function basicCredentials(request: Request) {
  const authorization = request.headers.get('authorization') ?? ''
  if (!authorization.startsWith('Basic ')) return null

  try {
    const bytes = Uint8Array.from(atob(authorization.slice(6).trim()), character => character.charCodeAt(0))
    const credentials = new TextDecoder().decode(bytes)
    const separator = credentials.indexOf(':')
    return separator >= 0
      ? { username: credentials.slice(0, separator), password: credentials.slice(separator + 1) }
      : null
  } catch {
    return null
  }
}

function constantTimeEqual(actual: string, expected: string) {
  const actualBytes = new TextEncoder().encode(actual)
  const expectedBytes = new TextEncoder().encode(expected)
  const length = Math.max(actualBytes.length, expectedBytes.length)
  let difference = actualBytes.length ^ expectedBytes.length

  for (let index = 0; index < length; index += 1) {
    difference |= (actualBytes[index] ?? 0) ^ (expectedBytes[index] ?? 0)
  }

  return difference === 0
}

function validDate(value: string | null): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T00:00:00.000Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

function positiveInteger(value: string | null, fallback: number, maximum?: number) {
  if (value == null || value.trim() === '') return fallback
  if (!/^\d+$/.test(value)) return null
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed) || parsed < 1 || (maximum != null && parsed > maximum)) return null
  return parsed
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders })
  if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405, { Allow: 'GET, OPTIONS' })

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
  const secretKey = readSecretKey()
  const apiPassword = Deno.env.get('POWERBI_API_PASSWORD') ?? ''
  const missing = [
    !supabaseUrl && 'SUPABASE_URL',
    !secretKey && 'SUPABASE_SECRET_KEYS or SUPABASE_SERVICE_ROLE_KEY',
    !apiPassword && 'POWERBI_API_PASSWORD',
  ].filter(Boolean)

  if (missing.length > 0) {
    return json({ error: `${DATASET} is not configured.`, missing }, 503)
  }

  const suppliedCredentials = basicCredentials(request)
  if (
    suppliedCredentials == null
    || !constantTimeEqual(suppliedCredentials.username, API_USERNAME)
    || !constantTimeEqual(suppliedCredentials.password, apiPassword)
  ) {
    return json(
      { error: 'Unauthorized.' },
      401,
      { 'WWW-Authenticate': `Basic realm="${DATASET}", charset="UTF-8"` },
    )
  }

  const url = new URL(request.url)
  const dateFrom = url.searchParams.get('from')
  const dateTo = url.searchParams.get('to')
  const limit = positiveInteger(url.searchParams.get('limit'), DEFAULT_LIMIT, MAX_LIMIT)
  const afterId = positiveInteger(url.searchParams.get('afterId'), 0)

  if (!validDate(dateFrom) || !validDate(dateTo) || dateFrom > dateTo) {
    return json({ error: 'Use a valid date range with from and to in YYYY-MM-DD format.' }, 400)
  }
  if (limit == null) return json({ error: `limit must be a whole number from 1 to ${MAX_LIMIT}.` }, 400)
  if (afterId == null) return json({ error: 'afterId must be a positive whole number.' }, 400)

  const supabaseAdmin = createClient(supabaseUrl, secretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { data, error } = await supabaseAdmin.rpc('get_powerbi_harvest', {
    p_date_from: dateFrom,
    p_date_to: dateTo,
    p_after_id: afterId || null,
    p_limit: limit + 1,
  })

  if (error) {
    console.error('GetHarvest RPC failed', { code: error.code, message: error.message, details: error.details })
    return json({ error: 'The GetHarvest database request failed.', code: error.code ?? null }, 500)
  }

  const rows = (data ?? []) as HarvestRow[]
  const hasMore = rows.length > limit
  const page = hasMore ? rows.slice(0, limit) : rows
  const nextAfterId = hasMore && page.length > 0 ? page[page.length - 1].id : null

  return json({
    dataset: DATASET,
    from: dateFrom,
    to: dateTo,
    data: page,
    hasMore,
    nextAfterId,
  })
})
