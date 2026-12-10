import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { createSupabaseServerClient } from '@/lib/supabase-server'

const sb = () => createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

// Status type → outcome mapping
const STATUS_MAP: Record<string, 'repaired' | 'warranty' | 'noFault' | 'broken' | 'pending'> = {
  da_sua:        'repaired',
  gui_bao_hanh:  'warranty',
  khong_loi:     'noFault',
  hong_han:      'broken',
  cho_sua:       'pending',
}

/**
 * GET /api/sua-chua/weekly-summary?from=YYYY-MM-DD&to=YYYY-MM-DD
 *
 * Trả về tóm tắt sửa chữa từ dữ liệu Nhập liệu (repair_stats + repair_totals)
 * cho các tuần chứa trong khoảng date range.
 *
 * Response tương thích với WeeklySummary interface của WeeklyReportTab.
 */
export async function GET(req: NextRequest) {
  // Auth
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
        const { createClient: cc } = await import('@supabase/supabase-js')
        const sb2 = cc(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!)
        const { data: { user } } = await sb2.auth.getUser(authHeader.slice(7))
        if (user) authed = true
      } catch { /* ignore */ }
    }
  }
  if (!authed) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { searchParams } = req.nextUrl
  const from = searchParams.get('from')
  const to   = searchParams.get('to')
  if (!from || !to) return NextResponse.json({ error: 'Cần truyền from và to' }, { status: 400 })

  const client = sb()

  // ── 1. Tìm các tuần overlap với date range ──────────────────────────────────
  // Lấy tất cả weeks, filter ở JS để handle null date_start/date_end
  const { data: allWeeks, error: weeksErr } = await client
    .from('repair_weeks')
    .select('id, year, week_number, week_label, date_start, date_end')
    .order('year').order('week_number')

  if (weeksErr) return NextResponse.json({ error: weeksErr.message }, { status: 500 })

  // Tìm tuần phù hợp: date_start hoặc date_end nằm trong [from, to]
  // hoặc tuần bao phủ toàn bộ range
  const matchWeeks = (allWeeks ?? []).filter(w => {
    if (!w.date_start && !w.date_end) return false
    const wStart = w.date_start ?? w.date_end
    const wEnd   = w.date_end   ?? w.date_start
    // Overlap check: wStart <= to AND wEnd >= from
    return wStart <= to && wEnd >= from
  })

  if (matchWeeks.length === 0) {
    return NextResponse.json({
      from, to,
      weeks: [],
      total: 0,
      repaired: 0, repairedPct: 0,
      warranty: 0, warrantyPct: 0,
      noFault:  0, noFaultPct:  0,
      broken:   0, brokenPct:   0,
      pending:  0,
      byProduct: [],
      byFault: [],
      hint: 'Không tìm thấy tuần nào khớp với khoảng ngày đã chọn. Hãy kiểm tra lại dữ liệu Nhập liệu.'
    })
  }

  const weekIds = matchWeeks.map(w => w.id)

  // ── 2. Lấy repair_stats + repair_totals cho các tuần ─────────────────────────
  const [statsRes, totalsRes] = await Promise.all([
    client.from('repair_stats').select('*').in('week_id', weekIds).limit(50000),
    client.from('repair_totals').select('*').in('week_id', weekIds).limit(5000),
  ])

  const stats  = statsRes.data  ?? []
  const totals = totalsRes.data ?? []

  // ── 3. Aggregate tổng theo status_type ──────────────────────────────────────
  const outcomeSum: Record<string, number> = {
    repaired: 0, warranty: 0, noFault: 0, broken: 0, pending: 0
  }
  for (const s of stats) {
    const outcome = STATUS_MAP[s.status_type]
    if (outcome) outcomeSum[outcome] = (outcomeSum[outcome] ?? 0) + (s.quantity ?? 0)
  }

  // Total = sum of all outcomes (trừ pending) hoặc từ repair_totals
  const totalFromOutcome = outcomeSum.repaired + outcomeSum.warranty + outcomeSum.noFault + outcomeSum.broken
  const totalReceived    = totals.reduce((sum, t) => sum + (t.total_received ?? 0), 0)
  const total            = totalReceived > 0 ? totalReceived : totalFromOutcome

  const pct = (n: number) => total > 0 ? Math.round((n / total) * 100) : 0

  // ── 4. Aggregate theo device_type (byProduct) ────────────────────────────────
  const deviceMap: Record<string, { delivered: number; repaired: number; warranty: number; noFault: number; broken: number; pending: number }> = {}

  // Totals → delivered
  for (const t of totals) {
    const dev = t.device_type ?? 'Unknown'
    if (!deviceMap[dev]) deviceMap[dev] = { delivered: 0, repaired: 0, warranty: 0, noFault: 0, broken: 0, pending: 0 }
    deviceMap[dev].delivered += t.total_received ?? 0
  }

  // Stats → outcomes per device
  for (const s of stats) {
    const dev     = s.device_type ?? 'Unknown'
    const outcome = STATUS_MAP[s.status_type]
    if (!outcome) continue
    if (!deviceMap[dev]) deviceMap[dev] = { delivered: 0, repaired: 0, warranty: 0, noFault: 0, broken: 0, pending: 0 }
    deviceMap[dev][outcome] = (deviceMap[dev][outcome] ?? 0) + (s.quantity ?? 0)
  }

  const byProduct = Object.entries(deviceMap)
    .map(([product, v]) => ({ product, ...v }))
    .filter(r => r.delivered > 0 || r.repaired > 0 || r.warranty > 0 || r.noFault > 0 || r.broken > 0)
    .sort((a, b) => (b.delivered + b.repaired + b.warranty + b.noFault + b.broken) - (a.delivered + a.repaired + a.warranty + a.noFault + a.broken))

  // ── 5. Aggregate theo fault_type (byFault) — thay thế error matrix ───────────
  const faultMap: Record<string, { total: number; byDevice: Record<string, number> }> = {}
  for (const s of stats) {
    if (!s.fault_type) continue
    const ft = s.fault_type
    if (!faultMap[ft]) faultMap[ft] = { total: 0, byDevice: {} }
    faultMap[ft].total += s.quantity ?? 0
    const dev = s.device_type ?? 'Unknown'
    faultMap[ft].byDevice[dev] = (faultMap[ft].byDevice[dev] ?? 0) + (s.quantity ?? 0)
  }

  const byFault = Object.entries(faultMap)
    .map(([fault, v]) => ({ fault, total: v.total, byDevice: v.byDevice }))
    .filter(r => r.total > 0)
    .sort((a, b) => b.total - a.total)

  // All device types seen in data
  const allDevices = [...new Set(stats.map(s => s.device_type).filter(Boolean))]

  return NextResponse.json({
    from, to,
    weeks:        matchWeeks.map(w => ({ id: w.id, week_label: w.week_label, date_start: w.date_start, date_end: w.date_end })),
    total,
    repaired:     outcomeSum.repaired,  repairedPct: pct(outcomeSum.repaired),
    warranty:     outcomeSum.warranty,  warrantyPct: pct(outcomeSum.warranty),
    noFault:      outcomeSum.noFault,   noFaultPct:  pct(outcomeSum.noFault),
    broken:       outcomeSum.broken,    brokenPct:   pct(outcomeSum.broken),
    pending:      outcomeSum.pending,
    byProduct,
    byFault,
    allDevices,
  })
}
