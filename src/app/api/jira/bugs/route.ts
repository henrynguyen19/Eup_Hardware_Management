import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'

const JIRA_BASE = 'https://euptw.atlassian.net'

export interface JiraBug {
  stt:            number
  ngay_tao:       string
  link:           string
  issue_key:      string
  customer_code:  string | null
  due_date_sheet: string | null
  due_date_jira:  string | null       // từ Jira (parent hoặc linked)
  due_date_source:string              // 'parent' | 'linked:<key>' | 'none'
  done_date:      string
  bug_type:       string
  reporter:       string
  assignee:       string | null
  assignee_source:string
  linked_issues:  { key: string; summary: string; status: string; duedate: string | null; assignee: string | null }[]
  summary:        string
  status:         string
  status_color:   string
}

// Kiểu dữ liệu row trong bảng jira_bugs
type DbBug = {
  issue_key:       string
  stt:             number | null
  ngay_tao:        string | null
  link:            string
  customer_code:   string | null
  due_date_sheet:  string | null
  done_date:       string | null
  bug_type:        string | null
  reporter:        string | null
  summary:         string
  status:          string
  status_color:    string
  duedate:         string | null
  assignee:        string | null
  linked_issues:   JiraBug['linked_issues']
  is_closed:       boolean
  jira_updated_at: string | null
}

function statusColor(name: string) {
  const n = name.toLowerCase()
  if (n.includes('done') || n.includes('closed') || n.includes('resolved')) return 'green'
  if (n.includes('progress')) return 'blue'
  return 'gray'
}

// ── Fetch Jira per-issue với concurrency giới hạn (tránh rate-limit) ────────
async function fetchJiraIssues(
  issueKeys: string[],
  auth: string,
  fields = 'summary,status,duedate,assignee,issuelinks'
): Promise<Map<string, {
  summary: string; status: string; status_color: string
  duedate: string | null; assignee: string | null; issuelinks: unknown[]
}>> {
  const result = new Map()
  if (issueKeys.length === 0) return result
  const CONCURRENCY = 8

  async function fetchOne(key: string) {
    try {
      const res = await fetch(
        `${JIRA_BASE}/rest/api/3/issue/${encodeURIComponent(key)}?fields=${fields}`,
        { headers: { Authorization: `Basic ${auth}`, Accept: 'application/json' }, cache: 'no-store' }
      )
      if (!res.ok) { console.error(`[jira] ${key} → ${res.status}`); return }
      const d = await res.json()
      result.set(key, {
        summary:      d.fields?.summary      ?? '',
        status:       d.fields?.status?.name ?? '',
        status_color: statusColor(d.fields?.status?.name ?? ''),
        duedate:      d.fields?.duedate      ?? null,
        assignee:     d.fields?.assignee?.displayName ?? null,
        issuelinks:   d.fields?.issuelinks   ?? [],
      })
    } catch (err) { console.error(`[jira] ${key} error:`, err) }
  }

  for (let i = 0; i < issueKeys.length; i += CONCURRENCY) {
    await Promise.all(issueKeys.slice(i, i + CONCURRENCY).map(fetchOne))
  }
  console.log(`[fetchJiraIssues] fetched ${result.size}/${issueKeys.length}`)
  return result
}

function assembleFromDb(row: DbBug): JiraBug {
  const linked_issues = row.linked_issues ?? []
  let due_date_jira:   string | null = row.duedate ?? null
  let due_date_source: string        = due_date_jira ? 'parent' : 'none'
  if (!due_date_jira) {
    const fb = linked_issues.find(l => l.duedate)
    if (fb) { due_date_jira = fb.duedate; due_date_source = `linked:${fb.key}` }
  }
  let assignee:        string | null = row.assignee ?? null
  let assignee_source: string        = assignee ? 'parent' : 'none'
  if (!assignee) {
    const fb = linked_issues.find(l => l.assignee)
    if (fb) { assignee = fb.assignee; assignee_source = `linked:${fb.key}` }
  }
  return {
    stt:            row.stt    ?? 0,
    ngay_tao:       row.ngay_tao    ?? '',
    link:           row.link,
    issue_key:      row.issue_key,
    customer_code:  row.customer_code ?? null,
    due_date_sheet: row.due_date_sheet ?? null,
    due_date_jira, due_date_source,
    done_date:      row.done_date   ?? '',
    bug_type:       row.bug_type    ?? '',
    reporter:       row.reporter    ?? '',
    assignee, assignee_source,
    linked_issues,
    summary:        row.summary,
    status:         row.status,
    status_color:   row.status_color,
  }
}

// ── GET ───────────────────────────────────────────────────────
export async function GET(req: NextRequest) {
  let authed = false
  try {
    const supabase = createSupabaseServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (user) authed = true
  } catch (e) { console.error('[jira/bugs] cookie auth error:', e) }

  if (!authed) {
    const authHeader = req.headers.get('authorization') ?? ''
    if (authHeader.startsWith('Bearer ')) {
      try {
        const { createClient } = await import('@supabase/supabase-js')
        const sb2 = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!)
        const { data: { user } } = await sb2.auth.getUser(authHeader.slice(7))
        if (user) authed = true
      } catch { /* ignore */ }
    }
  }
  if (!authed) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const email = process.env.JIRA_EMAIL?.trim()
  const token = process.env.JIRA_API_TOKEN?.trim()
  if (!email || !token) {
    return NextResponse.json({ error: 'JIRA_EMAIL / JIRA_API_TOKEN chưa cấu hình trong Vercel' }, { status: 500 })
  }
  const auth = Buffer.from(`${email}:${token}`).toString('base64')

  try {
    const supabase = createSupabaseServerClient()

    // ── 1. Đọc tất cả bugs từ DB ─────────────────────────────────────────────
    const { data: dbRows, error: dbErr } = await supabase
      .from('jira_bugs')
      .select('*')
      .order('stt', { ascending: true })

    // Nếu bảng chưa tồn tại (dbErr) → thử tạo từ jira_bugs_cache
    // Nếu bảng trống → thử migrate từ jira_bugs_cache
    if (dbErr || !dbRows || dbRows.length === 0) {
      if (dbErr) console.warn('[jira/bugs] jira_bugs error:', dbErr.message)
      else console.log('[jira/bugs] jira_bugs trống → thử migrate từ jira_bugs_cache')

      // Thử đọc jira_bugs_cache
      const { data: cacheRows, error: cacheErr } = await supabase
        .from('jira_bugs_cache')
        .select('issue_key, summary, status, status_color, duedate, assignee, linked_issues, is_closed, updated_at')
        .order('issue_key')

      if (cacheErr || !cacheRows || cacheRows.length === 0) {
        return NextResponse.json({
          bugs: [],
          hint: 'Chưa có dữ liệu Jira bugs. Vui lòng bấm "Sync Sheet" để import danh sách bugs.'
        })
      }

      // Migrate cache → jira_bugs (chỉ upsert các fields cơ bản)
      console.log(`[jira/bugs] migrate ${cacheRows.length} rows từ jira_bugs_cache → jira_bugs`)
      const migrateRows = cacheRows.map((r: Record<string, unknown>) => ({
        issue_key:       r.issue_key,
        summary:         r.summary ?? '',
        status:          r.status  ?? '',
        status_color:    r.status_color ?? 'gray',
        duedate:         r.duedate ?? null,
        assignee:        r.assignee ?? null,
        linked_issues:   r.linked_issues ?? [],
        is_closed:       r.is_closed ?? false,
        jira_updated_at: r.updated_at ?? null,
        updated_at:      new Date().toISOString(),
      }))
      const { error: migrateErr } = await supabase.from('jira_bugs').upsert(migrateRows, { onConflict: 'issue_key' })
      if (migrateErr) {
        // jira_bugs table chưa tồn tại → trả luôn từ cache
        console.warn('[jira/bugs] migrate failed (table missing?):', migrateErr.message)
        const bugs = cacheRows.map((r: Record<string, unknown>) => assembleFromDb(r as unknown as DbBug))
        return NextResponse.json({ bugs })
      }

      // Re-fetch từ jira_bugs sau migrate
      const { data: freshRows } = await supabase.from('jira_bugs').select('*').order('stt', { ascending: true })
      if (!freshRows || freshRows.length === 0) {
        const bugs = cacheRows.map((r: Record<string, unknown>) => assembleFromDb(r as unknown as DbBug))
        return NextResponse.json({ bugs })
      }
      // Tiếp tục với freshRows như dbRows bình thường
      const rows2 = freshRows as DbBug[]
      const bugs2: JiraBug[] = rows2.map(assembleFromDb)
      return NextResponse.json({ bugs: bugs2 })
    }

    const rows = dbRows as DbBug[]

    // ── 2. Bugs nào cần fetch Jira (chưa closed hoặc chưa có jira data) ─────
    const needFetch = rows.filter(r => !r.is_closed || !r.jira_updated_at)
    console.log(`[jira/bugs] db=${rows.length} needFetch=${needFetch.length}`)

    if (needFetch.length > 0) {
      const fetchKeys = needFetch.map(r => r.issue_key)

      // Fetch parent issues
      const jiraMap = await fetchJiraIssues(fetchKeys, auth)

      // Collect linked issue keys
      const linkedKeysSet = new Set<string>()
      for (const info of jiraMap.values()) {
        for (const link of (info.issuelinks as { outwardIssue?: { key: string }; inwardIssue?: { key: string } }[])) {
          const key = link.outwardIssue?.key ?? link.inwardIssue?.key
          if (key) linkedKeysSet.add(key)
        }
      }
      const linkedMap = linkedKeysSet.size > 0
        ? await fetchJiraIssues([...linkedKeysSet], auth, 'summary,status,duedate,assignee')
        : new Map()

      // Upsert Jira fields vào DB
      const upsertRows = []
      for (const row of needFetch) {
        const d = jiraMap.get(row.issue_key)
        if (!d) continue
        const linked_issues: JiraBug['linked_issues'] = []
        for (const link of ((d.issuelinks ?? []) as { outwardIssue?: { key: string }; inwardIssue?: { key: string } }[])) {
          const key = link.outwardIssue?.key ?? link.inwardIssue?.key
          if (!key) continue
          const li = linkedMap.get(key)
          if (li) linked_issues.push({ key, summary: li.summary, status: li.status, duedate: li.duedate, assignee: li.assignee })
        }
        upsertRows.push({
          issue_key:       row.issue_key,
          summary:         d.summary,
          status:          d.status,
          status_color:    d.status_color,
          duedate:         d.duedate,
          assignee:        d.assignee,
          linked_issues,
          is_closed:       d.status_color === 'green',
          jira_updated_at: new Date().toISOString(),
          updated_at:      new Date().toISOString(),
        })
        // Cập nhật in-memory để assemble đúng ngay lần này
        Object.assign(row, upsertRows[upsertRows.length - 1])
      }

      if (upsertRows.length > 0) {
        const { error: upsertErr } = await supabase.from('jira_bugs').upsert(
          upsertRows, { onConflict: 'issue_key' }
        )
        if (upsertErr) console.error('[jira/bugs] upsert error:', upsertErr.message)
        else console.log(`[jira/bugs] upserted ${upsertRows.length} Jira rows`)
      }
    }

    const bugs: JiraBug[] = rows.map(assembleFromDb)
    return NextResponse.json({ bugs })
  } catch (e: unknown) {
    return NextResponse.json({ error: String(e) }, { status: 500 })
  }
}
