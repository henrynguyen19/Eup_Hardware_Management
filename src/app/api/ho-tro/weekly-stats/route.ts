import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { createClient } from '@supabase/supabase-js'
import { isAdminUser, hasSubPagePerm } from '@/lib/auth-helpers'
import { rebuildWeeklyStats, formatWeeklyStatsForChart, WeeklyStatsRow } from '@/lib/hotro-weekly-stats'

const adminClient = () =>
  createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )

// GET /api/ho-tro/weekly-stats
// Đọc từ bảng hotro_weekly_stats (nhanh, đã pre-aggregate).
// Nếu bảng rỗng (lần đầu), tự rebuild rồi trả kết quả.
// Query param ?rebuild=1 → force rebuild (dành cho admin).
export async function GET(req: NextRequest) {
  const supabase = createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const [isAdmin, hasPerm] = await Promise.all([
    isAdminUser(user.id),
    hasSubPagePerm(user.id, 'hotro_bang_thong_ke', 'can_read'),
  ])
  if (!isAdmin && !hasPerm) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const db           = adminClient()
  const params       = new URL(req.url).searchParams
  const forceRebuild = params.get('rebuild') === '1'
  const rebuildHistory = params.get('rebuild') === 'history'
  const WEEKS_WINDOW = 26  // 6 tháng

  // ── Tính date range: 26 tuần gần nhất ──
  const now      = new Date()
  const dateTo   = now.toISOString().slice(0, 10)
  const dateFrom = new Date(now.getTime() - WEEKS_WINDOW * 7 * 86400000).toISOString().slice(0, 10)

  // ── Force rebuild tuần hiện tại ──
  if (forceRebuild && isAdmin) {
    const year = now.getFullYear()
    const result = await rebuildWeeklyStats(db, { year })
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 500 })
  }

  // ── Rebuild toàn bộ 6 tháng lịch sử (admin only) ──
  if (rebuildHistory && isAdmin) {
    const result = await rebuildWeeklyStats(db, { dateFrom, dateTo })
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 500 })
  }

  // ── Đọc 26 tuần gần nhất từ bảng cache (không giới hạn theo năm) ──
  const { data: rawData, error } = await db
    .from('hotro_weekly_stats')
    .select('*')
    .order('week_key', { ascending: false })
    .limit(WEEKS_WINDOW)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // Nếu bảng rỗng → rebuild toàn bộ 6 tháng lịch sử lần đầu
  if (!rawData || rawData.length === 0) {
    const result = await rebuildWeeklyStats(db, { dateFrom, dateTo })
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 500 })

    const { data: data2, error: err2 } = await db
      .from('hotro_weekly_stats')
      .select('*')
      .order('week_key', { ascending: false })
      .limit(WEEKS_WINDOW)
    if (err2) return NextResponse.json({ error: err2.message }, { status: 500 })

    // Sort ascending để chart hiển thị đúng chiều
    const sorted = ([...(data2 ?? [])] as WeeklyStatsRow[]).sort((a, b) => a.week_key.localeCompare(b.week_key))
    const { weekTotalData, weekErrData } = formatWeeklyStatsForChart(sorted)
    const res = NextResponse.json({ weekTotalData, weekErrData, source: 'fresh_rebuild', totalWeeks: sorted.length })
    res.headers.set('Cache-Control', 'private, max-age=3600, stale-while-revalidate=7200')
    return res
  }

  // Sort ascending (đã lấy desc từ DB để limit đúng, giờ đảo lại)
  const sorted = ([...rawData] as WeeklyStatsRow[]).sort((a, b) => a.week_key.localeCompare(b.week_key))
  const { weekTotalData, weekErrData } = formatWeeklyStatsForChart(sorted)
  const res = NextResponse.json({
    weekTotalData,
    weekErrData,
    source: 'cache',
    totalWeeks: sorted.length,
    updatedAt: (rawData[0] as WeeklyStatsRow & { updated_at?: string }).updated_at,
  })
  res.headers.set('Cache-Control', 'private, max-age=3600, stale-while-revalidate=7200')
  return res
}
