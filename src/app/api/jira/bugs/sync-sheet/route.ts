import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { createClient } from '@supabase/supabase-js'

const adminClient = () =>
  createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )

const JIRA_SHEET_ID  = '1NoYiwiIVjoJNBt-mqWthbcBZg2X3ToDf5WCoCPdiNsw'
const JIRA_SHEET_GID = '1295593616'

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

// ── POST /api/jira/bugs/sync-sheet ───────────────────────────
// Đọc Google Sheet và upsert vào bảng jira_bugs (chỉ các trường từ Sheet)
export async function POST(req: NextRequest) {
  let authed = false
  try {
    const supabase = createSupabaseServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (user) authed = true
  } catch { /* ignore */ }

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

  try {
    const url = `https://docs.google.com/spreadsheets/d/${JIRA_SHEET_ID}/gviz/tq?tqx=out:csv&gid=${JIRA_SHEET_GID}`
    const res = await fetch(url, { cache: 'no-store' })
    if (!res.ok) throw new Error(`Sheet fetch failed: ${res.status}`)
    const csv = await res.text()

    const rows: {
      issue_key: string; stt: number; ngay_tao: string; link: string
      customer_code: string | null; due_date_sheet: string | null
      done_date: string; bug_type: string; reporter: string
    }[] = []

    for (const line of csv.split('\n')) {
      const cols = parseCSVRow(line)
      const link = (cols[11] ?? '').replace(/\s+/g, '')
      // Chỉ lấy bug từ Jira EUP (euptw.atlassian.net), bỏ qua link Jira của customer
      if (!link.includes('euptw.atlassian.net/browse/')) continue
      const issueKey = link.match(/\/browse\/([A-Z]{2,10}-\d+)/i)?.[1]?.toUpperCase()
      if (!issueKey) continue
      const stt = parseInt(cols[9] ?? '0')
      if (!stt || isNaN(stt)) continue

      rows.push({
        issue_key:      issueKey,
        stt,
        ngay_tao:       (cols[10] ?? '').trim(),
        link,
        customer_code:  (cols[16] ?? '').trim() || null,
        due_date_sheet: (cols[12] ?? '').trim() || null,
        done_date:      (cols[13] ?? '').trim(),
        bug_type:       (cols[14] ?? '').trim(),
        reporter:       (cols[15] ?? '').trim(),
      })
    }

    if (rows.length === 0) return NextResponse.json({ error: 'No valid rows found in sheet' }, { status: 400 })

    // Dùng adminClient (service role) để bypass RLS
    const db = adminClient()
    const now = new Date().toISOString()

    // Upsert chỉ các cột từ Sheet (không đụng Jira fields đã có: summary, status, duedate, assignee...)
    // ON CONFLICT DO UPDATE chỉ SET các cột được liệt kê trong object → Jira fields an toàn
    const sheetRows = rows.map(r => ({
      issue_key:      r.issue_key,
      stt:            r.stt,
      ngay_tao:       r.ngay_tao || null,
      link:           r.link,
      customer_code:  r.customer_code,
      due_date_sheet: r.due_date_sheet,
      done_date:      r.done_date || null,
      bug_type:       r.bug_type || null,
      reporter:       r.reporter || null,
      updated_at:     now,
    }))
    const { error } = await db.from('jira_bugs_cache').upsert(sheetRows, {
      onConflict: 'issue_key',
      ignoreDuplicates: false,  // update sheet fields, Jira fields không bị đụng
    })
    if (error) throw new Error(error.message)

    console.log(`[sync-sheet] synced ${rows.length} bugs from Google Sheet`)
    return NextResponse.json({ synced: rows.length })
  } catch (e: unknown) {
    return NextResponse.json({ error: String(e) }, { status: 500 })
  }
}
