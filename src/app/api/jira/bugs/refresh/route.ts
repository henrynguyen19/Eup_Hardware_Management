import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { createClient } from '@supabase/supabase-js'

const adminClient = () =>
  createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )

const JIRA_BASE = 'https://euptw.atlassian.net'

function statusColor(name: string) {
  const n = name.toLowerCase()
  if (n.includes('done') || n.includes('closed') || n.includes('resolved')) return 'green'
  if (n.includes('progress')) return 'blue'
  return 'gray'
}

async function fetchJiraIssue(issueKey: string, auth: string) {
  const fields = 'summary,status,duedate,assignee,issuelinks'
  const url = `${JIRA_BASE}/rest/api/3/issue/${issueKey}?fields=${fields}`
  const res = await fetch(url, {
    headers: { Authorization: `Basic ${auth}`, Accept: 'application/json' },
    cache: 'no-store',
  })
  if (!res.ok) throw new Error(`Jira fetch failed: ${res.status}`)
  return await res.json()
}

async function fetchLinkedIssues(
  links: { outwardIssue?: { key: string }; inwardIssue?: { key: string } }[],
  auth: string
) {
  const result: { key: string; summary: string; status: string; duedate: string | null; assignee: string | null }[] = []
  for (const link of links) {
    const key = link.outwardIssue?.key ?? link.inwardIssue?.key
    if (!key) continue
    try {
      const fields = 'summary,status,duedate,assignee'
      const res = await fetch(`${JIRA_BASE}/rest/api/3/issue/${key}?fields=${fields}`, {
        headers: { Authorization: `Basic ${auth}`, Accept: 'application/json' },
        cache: 'no-store',
      })
      if (!res.ok) continue
      const d = await res.json()
      result.push({
        key,
        summary:  d.fields?.summary ?? '',
        status:   d.fields?.status?.name ?? '',
        duedate:  d.fields?.duedate ?? null,
        assignee: d.fields?.assignee?.displayName ?? null,
      })
    } catch { /* skip failed linked issue */ }
  }
  return result
}

// ── POST /api/jira/bugs/refresh ───────────────────────────────
export async function POST(req: NextRequest) {
  // Auth
  let authed = false
  try {
    const supabase = createSupabaseServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (user) authed = true
  } catch (e) {
    console.error('[jira/bugs/refresh] cookie auth error:', e)
  }

  if (!authed) {
    const authHeader = req.headers.get('authorization') ?? ''
    if (authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7)
      try {
        const { createClient } = await import('@supabase/supabase-js')
        const sb2 = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!)
        const { data: { user } } = await sb2.auth.getUser(token)
        if (user) authed = true
      } catch { /* ignore */ }
    }
  }

  if (!authed) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const email = process.env.JIRA_EMAIL?.trim()
  const token = process.env.JIRA_API_TOKEN?.trim()
  if (!email || !token) {
    return NextResponse.json({ error: 'JIRA_EMAIL / JIRA_API_TOKEN chưa cấu hình' }, { status: 500 })
  }

  let body: { issue_key?: string }
  try { body = await req.json() } catch { return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 }) }

  const { issue_key } = body
  if (!issue_key) return NextResponse.json({ error: 'issue_key is required' }, { status: 400 })

  const auth = Buffer.from(`${email}:${token}`).toString('base64')

  try {
    // Dùng adminClient (service role) để upsert không bị RLS block
    const db = adminClient()

    // Force fetch từ Jira (bỏ qua is_closed cache)
    const issue = await fetchJiraIssue(issue_key, auth)
    const fields = issue.fields ?? {}

    const rawLinks = (fields.issuelinks ?? []) as { outwardIssue?: { key: string }; inwardIssue?: { key: string } }[]
    const linked_issues = await fetchLinkedIssues(rawLinks, auth)

    const status_color = statusColor(fields.status?.name ?? '')
    const is_closed    = status_color === 'green'

    const cacheRow = {
      issue_key,
      summary:      fields.summary ?? '',
      status:       fields.status?.name ?? '',
      status_color,
      duedate:      fields.duedate ?? null,
      assignee:     fields.assignee?.displayName ?? null,
      linked_issues,
      is_closed,
      updated_at:   new Date().toISOString(),
    }

    const { error: upsertErr } = await db.from('jira_bugs_cache').upsert({
      ...cacheRow,
      jira_updated_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }, { onConflict: 'issue_key' })
    if (upsertErr) console.error(`[jira/bugs/refresh] upsert error: ${upsertErr.message}`)
    else console.log(`[jira/bugs/refresh] refreshed ${issue_key} → status=${cacheRow.status} closed=${is_closed}`)

    return NextResponse.json({ ok: true, data: cacheRow })
  } catch (e: unknown) {
    return NextResponse.json({ error: String(e) }, { status: 500 })
  }
}
