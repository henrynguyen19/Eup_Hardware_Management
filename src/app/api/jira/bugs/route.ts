import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'

const JIRA_SHEET_ID  = '1NoYiwiIVjoJNBt-mqWthbcBZg2X3ToDf5WCoCPdiNsw'
const JIRA_SHEET_GID = '1295593616'
const JIRA_BASE      = 'https://euptw.atlassian.net'

// ── CSV parser ────────────────────────────────────────────────
function parseCSVRow(line: string): string[] {
  const result: string[] = []
  let cur = '', inQuote = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (c === '"') {
      if (inQuote && line[i + 1] === '"') { cur += '"'; i++; continue }
      inQuote = !inQuote; continue
    }
    if (c === ',' && !inQuote) { result.push(cur.trim()); cur = ''; continue }
    cur += c
  }
  result.push(cur.trim())
  return result
}

export interface JiraBug {
  stt:            number
  ngay_tao:       string
  link:           string
  issue_key:      string
  customer_code:  string | null   // cột Q trong sheet — mã khách hàng
  due_date_sheet: string | null   // cột M trong sheet
  due_date_jira:  string | null   // lấy từ Jira API (parent hoặc linked)
  due_date_source:string          // 'parent' | 'linked:<key>' | 'none'
  done_date:      string
  bug_type:       string
  reporter:       string
  assignee:       string | null   // lấy từ Jira (parent hoặc linked)
  assignee_source:string          // 'parent' | 'linked:<key>' | 'none'
  linked_issues:  { key: string; summary: string; status: string; duedate: string | null; assignee: string | null }[]
  summary:        string
  status:         string
  status_color:   string
}

// ── Fetch sheet ───────────────────────────────────────────────
async function fetchSheetBugs(): Promise<Omit<JiraBug,
  'due_date_jira'|'due_date_source'|'assignee'|'assignee_source'|'linked_issues'|'summary'|'status'|'status_color'>[]> {
  const url = `https://docs.google.com/spreadsheets/d/${JIRA_SHEET_ID}/gviz/tq?tqx=out:csv&gid=${JIRA_SHEET_GID}`
  const res = await fetch(url, { cache: 'no-store' })
  if (!res.ok) throw new Error(`Sheet fetch failed: ${res.status}`)
  const csv = await res.text()

  const bugs = []
  for (const line of csv.split('\n')) {
    const cols = parseCSVRow(line)
    const link = (cols[11] ?? '').replace(/\s+/g, '')
    if (!link.includes('atlassian.net/browse/EPB-')) continue
    const issueKey = link.match(/EPB-\d+/)?.[0]
    if (!issueKey) continue
    const stt = parseInt(cols[9] ?? '0')
    if (!stt || isNaN(stt)) continue

    bugs.push({
      stt,
      ngay_tao:       (cols[10] ?? '').trim(),
      link,
      issue_key:      issueKey,
      customer_code:  (cols[16] ?? '').trim() || null,   // cột Q
      due_date_sheet: (cols[12] ?? '').trim() || null,
      done_date:      (cols[13] ?? '').trim(),
      bug_type:       (cols[14] ?? '').trim(),
      reporter:       (cols[15] ?? '').trim(),
    })
  }
  return bugs
}

function statusColor(name: string) {
  const n = name.toLowerCase()
  if (n.includes('done') || n.includes('closed') || n.includes('resolved')) return 'green'
  if (n.includes('progress')) return 'blue'
  return 'gray'
}

// ── Fetch tất cả Jira issues bằng POST search (tránh rate-limit & URL-length limit) ────────────
async function fetchAllJiraIssues(
  issueKeys: string[],
  auth: string
): Promise<Map<string, {
  summary: string; status: string; status_color: string
  duedate: string | null; assignee: string | null; issuelinks: unknown[]
}>> {
  const result = new Map()
  if (issueKeys.length === 0) return result

  const fields = ['summary', 'status', 'duedate', 'assignee', 'issuelinks']
  const pageSize = 50  // nhỏ hơn để tránh timeout

  for (let start = 0; start < issueKeys.length; start += pageSize) {
    const batch = issueKeys.slice(start, start + pageSize)
    const jql   = `issueKey in (${batch.join(',')}) ORDER BY created DESC`

    // Dùng POST để tránh URL-length limit với nhiều issue keys
    try {
      const res = await fetch(`${JIRA_BASE}/rest/api/3/search`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ jql, fields, maxResults: pageSize }),
        cache: 'no-store',
      })
      if (!res.ok) {
        const errText = await res.text().catch(() => '')
        console.error(`[fetchAllJiraIssues] batch[${start}] POST failed: ${res.status}`, errText.slice(0, 200))
        continue
      }
      const data = await res.json()
      console.log(`[fetchAllJiraIssues] batch[${start}] got ${data.issues?.length ?? 0}/${batch.length} issues`)
      for (const issue of (data.issues ?? [])) {
        result.set(issue.key, {
          summary:      issue.fields?.summary ?? '',
          status:       issue.fields?.status?.name ?? '',
          status_color: statusColor(issue.fields?.status?.name ?? ''),
          duedate:      issue.fields?.duedate ?? null,
          assignee:     issue.fields?.assignee?.displayName ?? null,
          issuelinks:   issue.fields?.issuelinks ?? [],
        })
      }
    } catch (err) {
      console.error(`[fetchAllJiraIssues] batch[${start}] error:`, err)
    }
  }
  console.log(`[fetchAllJiraIssues] total fetched: ${result.size}/${issueKeys.length}`)
  return result
}

// ── GET ───────────────────────────────────────────────────────
export async function GET(req: NextRequest) {
  // Auth: thử cookie-based trước, fallback sang Authorization header
  let authed = false
  try {
    const supabase = createSupabaseServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (user) authed = true
  } catch (e) {
    console.error('[jira/bugs] cookie auth error:', e)
  }

  // Fallback: Bearer token trong Authorization header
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
  console.log('[jira/bugs] JIRA_EMAIL:', email ? `"${email}"` : 'MISSING', '| TOKEN len:', token?.length ?? 'MISSING')
  console.log('[jira/bugs] env keys with JIRA:', Object.keys(process.env).filter(k => k.includes('JIRA')))

  if (!email || !token) {
    return NextResponse.json({
      error: 'JIRA_EMAIL / JIRA_API_TOKEN chưa được cấu hình trong Vercel',
      debug: {
        JIRA_EMAIL: email ?? null,
        JIRA_API_TOKEN_len: token?.length ?? null,
        env_keys_with_JIRA: Object.keys(process.env).filter(k => k.includes('JIRA')),
      }
    }, { status: 500 })
  }

  const auth = Buffer.from(`${email}:${token}`).toString('base64')


  type CacheRow = {
    issue_key: string; summary: string; status: string; status_color: string
    duedate: string | null; assignee: string | null
    linked_issues: JiraBug['linked_issues']; is_closed: boolean
  }

  function assembleBug(
    bug: Awaited<ReturnType<typeof fetchSheetBugs>>[number],
    cached: CacheRow,
  ): JiraBug {
    const linked_issues = cached.linked_issues ?? []
    let due_date_jira:   string | null = cached.duedate ?? null
    let due_date_source: string        = due_date_jira ? 'parent' : 'none'
    if (!due_date_jira) {
      const fb = linked_issues.find(l => l.duedate)
      if (fb) { due_date_jira = fb.duedate; due_date_source = `linked:${fb.key}` }
    }
    let assignee:        string | null = cached.assignee ?? null
    let assignee_source: string        = assignee ? 'parent' : 'none'
    if (!assignee) {
      const fb = linked_issues.find(l => l.assignee)
      if (fb) { assignee = fb.assignee; assignee_source = `linked:${fb.key}` }
    }
    return {
      ...bug,
      due_date_jira, due_date_source,
      assignee, assignee_source,
      summary:      cached.summary,
      status:       cached.status,
      status_color: cached.status_color,
      linked_issues,
    }
  }

  try {
    const supabase    = createSupabaseServerClient()
    const sheetBugs   = await fetchSheetBugs()
    const allKeys     = sheetBugs.map(b => b.issue_key)

    // ── Load cache từ Supabase (graceful: nếu bảng chưa tồn tại thì bỏ qua cache) ───────
    let cache = new Map<string, CacheRow>()
    let cacheEnabled = false
    try {
      const { data: cacheRows, error: cacheErr } = await supabase
        .from('jira_bugs_cache')
        .select('issue_key,summary,status,status_color,duedate,assignee,linked_issues,is_closed')
        .in('issue_key', allKeys)
      if (cacheErr) {
        console.warn('[jira/bugs] cache table not available:', cacheErr.message, '— fetching all from Jira')
      } else {
        cache = new Map<string, CacheRow>(
          (cacheRows ?? []).map(r => [r.issue_key, r as CacheRow])
        )
        cacheEnabled = true
      }
    } catch (cacheEx) {
      console.warn('[jira/bugs] cache load exception:', cacheEx, '— fetching all from Jira')
    }

    // ── Chỉ fetch Jira cho bugs CHƯA đóng (hoặc chưa có trong cache) ─────────
    const needFetch = sheetBugs.filter(b => {
      if (!cacheEnabled) return true          // cache không có → fetch tất cả
      const c = cache.get(b.issue_key)
      return !c || !c.is_closed               // chưa cache hoặc chưa closed → refresh
    })
    console.log(`[jira/bugs] cacheEnabled=${cacheEnabled} cache=${cache.size} total=${allKeys.length} needFetch=${needFetch.length}`)

    if (needFetch.length > 0) {
      const fetchKeys = needFetch.map(b => b.issue_key)

      // Batch fetch parent issues (POST để tránh URL-length limit)
      const jiraMap = await fetchAllJiraIssues(fetchKeys, auth)

      // Batch fetch linked issues
      const linkedKeysSet = new Set<string>()
      for (const info of jiraMap.values()) {
        for (const link of (info.issuelinks as { outwardIssue?: { key: string }; inwardIssue?: { key: string } }[])) {
          const key = link.outwardIssue?.key ?? link.inwardIssue?.key
          if (key) linkedKeysSet.add(key)
        }
      }
      const linkedMap = linkedKeysSet.size > 0 ? await fetchAllJiraIssues([...linkedKeysSet], auth) : new Map()

      // Cập nhật cache trong memory + upsert vào Supabase nếu bảng tồn tại
      const upsertRows: CacheRow[] = []
      for (const bug of needFetch) {
        const d = jiraMap.get(bug.issue_key)
        if (!d) continue

        const linked_issues: JiraBug['linked_issues'] = []
        for (const link of ((d.issuelinks ?? []) as { outwardIssue?: { key: string }; inwardIssue?: { key: string } }[])) {
          const key = link.outwardIssue?.key ?? link.inwardIssue?.key
          if (!key) continue
          const li = linkedMap.get(key)
          if (li) linked_issues.push({ key, summary: li.summary, status: li.status, duedate: li.duedate, assignee: li.assignee })
        }

        const is_closed = d.status_color === 'green'
        const row: CacheRow = {
          issue_key: bug.issue_key,
          summary:      d.summary,
          status:       d.status,
          status_color: d.status_color,
          duedate:      d.duedate,
          assignee:     d.assignee,
          linked_issues,
          is_closed,
        }
        cache.set(bug.issue_key, row)
        upsertRows.push(row)
      }

      if (cacheEnabled && upsertRows.length > 0) {
        try {
          const { error: upsertErr } = await supabase.from('jira_bugs_cache').upsert(
            upsertRows.map(r => ({ ...r, updated_at: new Date().toISOString() })),
            { onConflict: 'issue_key' }
          )
          if (upsertErr) console.error('[jira/bugs] upsert error:', upsertErr.message)
          else console.log(`[jira/bugs] upserted ${upsertRows.length} rows to cache`)
        } catch (upsertEx) {
          console.error('[jira/bugs] upsert exception:', upsertEx)
        }
      }
    }

    // ── Assemble kết quả ──────────────────────────────────────────────────────
    const empty: CacheRow = { issue_key: '', summary: '', status: '', status_color: 'gray', duedate: null, assignee: null, linked_issues: [], is_closed: false }
    const enriched: JiraBug[] = sheetBugs.map(bug =>
      assembleBug(bug, cache.get(bug.issue_key) ?? { ...empty, issue_key: bug.issue_key })
    )

    return NextResponse.json({ bugs: enriched })
  } catch (e: unknown) {
    return NextResponse.json({ error: String(e) }, { status: 500 })
  }
}
