'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import { useLanguage } from '@/contexts/LanguageContext'
import dynamic from 'next/dynamic'
import {
  ResponsiveContainer,
  ComposedChart,
  BarChart,
  LineChart,
  PieChart,
  Bar,
  Line,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  LabelList,
} from 'recharts'
import { createSupabaseBrowserClient } from '@/lib/supabase-browser'
import { SUMMARY_SHEET_ID, getAvailableMonths } from '@/lib/staff-sheets'
import type { StaffConfig } from '@/lib/staff-sheets'
import type { DailyRecord } from '@/types/ho-tro'

const AddTicketForm  = dynamic(() => import('./AddTicketForm'),  { ssr: false })
const JiraBugsTab    = dynamic(() => import('@/components/jira/JiraBugsTab'), { ssr: false })
const HashtagTab     = dynamic(() => import('./HashtagTab'), { ssr: false })
const TicketTable    = dynamic(() => import('./TicketTable'), { ssr: false })
const CarListTab          = dynamic(() => import('./CarListTab'), { ssr: false })


interface Props {
  userEmail: string
  isAdmin: boolean
  canWrite: boolean
  staffConfig: StaffConfig | null
  allStaff: StaffConfig[]
}

const MONTHS = getAvailableMonths()

// ── Colours ──────────────────────────────────────────────────────
const STAFF_COLORS: Record<string, string> = {
  Kane:   '#3b82f6',
  Stefan: '#a855f7',
  Shiro:  '#22c55e',
  Irene:  '#ec4899',
  Blue:   '#f97316',
}
const DEVICE_COLORS = ['#3b82f6','#22c55e','#f59e0b','#ef4444','#8b5cf6','#06b6d4','#ec4899','#10b981','#f97316','#6366f1','#14b8a6']
const ERROR_COLORS  = ['#3b82f6','#ef4444','#22c55e','#f59e0b','#8b5cf6','#06b6d4','#ec4899','#10b981','#f97316','#6366f1','#14b8a6','#e11d48','#84cc16']

// ── Helpers ───────────────────────────────────────────────────────
function pct(part: number, total: number) {
  return total ? Math.round((part / total) * 100) : 0
}

function sumObj(records: DailyRecord[], key: keyof DailyRecord) {
  const result: Record<string, number> = {}
  for (const r of records) {
    const obj = r[key] as Record<string, number>
    for (const [k, v] of Object.entries(obj)) result[k] = (result[k] ?? 0) + v
  }
  return result
}

/** "01/06/2026" → "01/6" for axis labels */
function shortDate(d: string) {
  const [dd, mm] = d.split('/')
  return `${dd}/${parseInt(mm)}`
}

/** Merge per-staff DailyRecord[] into one combined record per date */
function mergeStaffRecords(staffMap: Record<string, DailyRecord[]>): DailyRecord[] {
  const byDate = new Map<string, DailyRecord>()
  for (const records of Object.values(staffMap)) {
    for (const r of records) {
      if (!byDate.has(r.sortKey)) {
        byDate.set(r.sortKey, {
          ...r,
          devices:    { ...r.devices },
          resolution: { ...r.resolution },
          locations:  { ...r.locations },
          channels:   { ...r.channels },
          errors:     { ...r.errors },
          pm_types:          { ...(r.pm_types ?? {}) },
          device_error_pairs: { ...(r.device_error_pairs ?? {}) },
        })
      } else {
        const ex = byDate.get(r.sortKey)!
        ex.total_requests += r.total_requests
        ex.avg_time = Math.round((ex.avg_time + r.avg_time) / 2)
        ex.max_time = Math.max(ex.max_time, r.max_time)
        for (const [k, v] of Object.entries(r.devices))    ex.devices[k]    = (ex.devices[k] ?? 0) + v
        for (const [k, v] of Object.entries(r.resolution)) ex.resolution[k] = (ex.resolution[k] ?? 0) + v
        for (const [k, v] of Object.entries(r.locations))  ex.locations[k]  = (ex.locations[k] ?? 0) + v
        for (const [k, v] of Object.entries(r.channels))   ex.channels[k]   = (ex.channels[k] ?? 0) + v
        for (const [k, v] of Object.entries(r.errors))     ex.errors[k]     = (ex.errors[k] ?? 0) + v
        for (const [k, v] of Object.entries(r.pm_types ?? {}))            ex.pm_types[k]            = (ex.pm_types[k] ?? 0) + v
        for (const [k, v] of Object.entries(r.device_error_pairs ?? {})) ex.device_error_pairs[k]  = (ex.device_error_pairs[k] ?? 0) + v
      }
    }
  }
  return Array.from(byDate.values()).sort((a, b) => a.sortKey.localeCompare(b.sortKey))
}

/** Group each staff's records into weekly buckets */
function buildWeeklyStaff(staffMap: Record<string, DailyRecord[]>, names: string[]) {
  const weekMap = new Map<string, Record<string, number>>()
  for (const name of names) {
    for (const r of staffMap[name] ?? []) {
      if (!r.total_requests) continue
      const [d] = r.date.split('/').map(Number)
      const week = `T${Math.ceil(d / 7)}`
      if (!weekMap.has(week)) weekMap.set(week, {})
      const wk = weekMap.get(week)!
      wk[name] = (wk[name] ?? 0) + r.total_requests
    }
  }
  return Array.from(weekMap.entries())
    .sort(([a], [b]) => parseInt(a.slice(1)) - parseInt(b.slice(1)))
    .map(([week, vals]) => ({ week, ...vals }))
}

// ── Shared UI components ──────────────────────────────────────────
function StatCard({ icon, label, value, sub, color = 'blue', onClick }: {
  icon: string; label: string; value: string | number; sub?: string; color?: string; onClick?: () => void
}) {
  const bg: Record<string, string> = {
    blue:   'bg-blue-50 border-blue-200',   green: 'bg-green-50 border-green-200',
    orange: 'bg-orange-50 border-orange-200', purple: 'bg-purple-50 border-purple-200',
    red:    'bg-red-50 border-red-200',     teal: 'bg-teal-50 border-teal-200',
  }
  const tx: Record<string, string> = {
    blue: 'text-blue-700', green: 'text-green-700', orange: 'text-orange-700',
    purple: 'text-purple-700', red: 'text-red-700', teal: 'text-teal-700',
  }
  const cls = `rounded-xl border p-4 ${bg[color] ?? bg.blue}${onClick ? ' cursor-pointer hover:shadow-md transition-shadow' : ''}`
  return (
    <div className={cls} onClick={onClick} role={onClick ? 'button' : undefined}>
      <div className="flex items-start justify-between">
        <div>
          <p className="text-xs text-gray-500 font-medium mb-1">{label}</p>
          <p className={`text-2xl font-bold ${tx[color] ?? tx.blue}`}>{value}</p>
          {sub && <p className="text-xs text-gray-400 mt-1">{sub}</p>}
          {onClick && <p className="text-xs text-red-400 mt-1">Bam de xem chi tiet</p>}
        </div>
        <span className="text-2xl">{icon}</span>
      </div>
    </div>
  )
}

function HorizBar({ data, total, color = 'bg-blue-500', maxBars = 6 }: {
  data: Record<string, number>; total: number; color?: string; maxBars?: number
}) {
  const sorted = Object.entries(data).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, maxBars)
  if (!sorted.length) return <p className="text-xs text-gray-400">Không có dữ liệu</p>
  const max = sorted[0][1]
  return (
    <div className="space-y-2">
      {sorted.map(([label, val]) => (
        <div key={label} className="flex items-center gap-2 text-xs">
          <span className="w-20 text-gray-600 truncate flex-shrink-0">{label}</span>
          <div className="flex-1 bg-gray-100 rounded-full h-4 overflow-hidden">
            <div className={`h-4 rounded-full ${color} transition-all`} style={{ width: `${(val / max) * 100}%` }} />
          </div>
          <span className="w-16 text-right text-gray-700 font-medium">
            {val} <span className="text-gray-400 font-normal">({pct(val, total)}%)</span>
          </span>
        </div>
      ))}
    </div>
  )
}

// ── Summary Dashboard (Tổng quan) ─────────────────────────────────
function SummaryView({
  staffMap, allStaff, month, yearShort, loading,
}: {
  staffMap: Record<string, DailyRecord[]>
  allStaff: StaffConfig[]
  month: number
  yearShort: string
  loading: boolean
}) {
  const staffNames = allStaff.map(s => s.name)
  const combined = useMemo(() => mergeStaffRecords(staffMap), [staffMap])

  const [showPendingPanel, setShowPendingPanel] = useState(false)
  const [pendingTickets, setPendingTickets] = useState<Record<string, unknown>[]>([])
  const [pendingLoading, setPendingLoading] = useState(false)
  // Chi tiết inline khi click biểu đồ
  const [selectedDevice, setSelectedDevice]   = useState<string | null>(null)
  const [selectedLocation, setSelectedLocation] = useState<string | null>(null)
  const [selectedError, setSelectedError]     = useState<string | null>(null)

  async function fetchPendingTickets() {
    setPendingLoading(true)
    try {
      const res = await fetch(`/api/ho-tro/tickets?pendingOnly=true&month=${month}&year=${yearShort}&limit=200`)
      const json = await res.json()
      setPendingTickets(json.tickets ?? [])
    } catch (_e) { /* ignore */ }
    finally { setPendingLoading(false) }
  }

  function handlePendingClick() { setShowPendingPanel(true); fetchPendingTickets() }

  const dataRows = combined.filter(r => r.total_requests > 0)

  if (loading) return (
    <div className="flex items-center justify-center py-20 gap-2 text-teal-600">
      <div className="w-5 h-5 border-2 border-teal-600 border-t-transparent rounded-full animate-spin" />
      <span className="text-sm">Đang tải dữ liệu tất cả nhân viên...</span>
    </div>
  )

  if (!dataRows.length) return (
    <div className="text-center py-20 text-gray-400">
      <div className="text-5xl mb-4">📊</div>
      <p>Không có dữ liệu tổng quan cho tháng {month}/{yearShort}</p>
    </div>
  )

  const totalRequests = dataRows.reduce((s, r) => s + r.total_requests, 0)
  const deviceSum    = sumObj(dataRows, 'devices')
  const locationSum  = sumObj(dataRows, 'locations')
  const channelSum   = sumObj(dataRows, 'channels')
  const errorSum     = sumObj(dataRows, 'errors')
  const pmTypeSum    = sumObj(dataRows, 'pm_types')
  const pairSum      = sumObj(dataRows, 'device_error_pairs')
  const avgResolution = Math.round(dataRows.reduce((s, r) => s + r.avg_time, 0) / dataRows.length) || 0
  const totalPending  = dataRows.reduce((s, r) => s + (r.resolution['Hen'] ?? 0) + (r.resolution['Mai bao lai'] ?? 0), 0)
  const resolveFast   = dataRows.reduce((s, r) => s + (r.resolution['Fast'] ?? 0), 0)
  const activeStaff   = staffNames.filter(n => (staffMap[n] ?? []).some(r => r.total_requests > 0)).length

  // Chart data
  const dailyData = dataRows.map(r => ({
    date:            shortDate(r.date),
    'Tổng YC':       r.total_requests,
    'Hẹn & MB lại':  (r.resolution['Hen'] ?? 0) + (r.resolution['Mai bao lai'] ?? 0),
  }))

  const resolutionData = dataRows.map(r => ({
    date:           shortDate(r.date),
    '#f Fast':      r.resolution['Fast'] ?? 0,
    '#n Normal':    r.resolution['Normal'] ?? 0,
    '#l Low':       r.resolution['Low'] ?? 0,
    'Hẹn':         r.resolution['Hen'] ?? 0,
    'Mai báo lại':  r.resolution['Mai bao lai'] ?? 0,
  }))

  const pendingPctData = dataRows.map(r => ({
    date: shortDate(r.date),
    'Cần theo dõi (%)': r.total_requests
      ? Math.round((((r.resolution['Hen'] ?? 0) + (r.resolution['Mai bao lai'] ?? 0)) / r.total_requests) * 100)
      : 0,
  }))

  const weeklyStaffData = buildWeeklyStaff(staffMap, staffNames)

  const devicePie   = Object.entries(deviceSum).filter(([, v]) => v > 0).map(([name, value]) => ({ name, value }))
  const locationData = Object.entries(locationSum).filter(([, v]) => v > 0).map(([name, value]) => ({ name, value }))
  const errorPie    = Object.entries(errorSum).filter(([, v]) => v > 0).map(([name, value]) => ({ name, value }))

  const channelData = dataRows.map(r => {
    const zalo    = r.channels['Zalo']    ?? 0
    const hotline = r.channels['Hotline'] ?? 0
    const troLy   = Math.max(0, r.total_requests - zalo - hotline)
    return {
      date:          shortDate(r.date),
      'Trợ lý (%)': r.total_requests ? Math.round((troLy   / r.total_requests) * 100) : 0,
      'Zalo (%)':    r.total_requests ? Math.round((zalo    / r.total_requests) * 100) : 0,
      'Hotline (%)': r.total_requests ? Math.round((hotline / r.total_requests) * 100) : 0,
    }
  })

  const C = 'bg-white rounded-xl border border-gray-200 p-4'
  const xProps = { tick: { fontSize: 9 }, interval: 'preserveStartEnd' as const }
  const yProps = { tick: { fontSize: 9 } }

  return (
    <div>
      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-5">
        <StatCard icon="📞" label="Tổng yêu cầu"        value={totalRequests.toLocaleString()} color="blue" />
        <StatCard icon="⏱️" label="TG xử lý TB"         value={`${avgResolution} ph`} color="purple" />
        <StatCard icon="⚡" label="Xử lý nhanh (#f)"    value={`${pct(resolveFast, totalRequests)}%`} color="green" />
        <StatCard icon="🔴" label="Cần theo dõi (hẹn)"  value={totalPending} color="red" onClick={handlePendingClick} />
        <StatCard icon="👥" label="Nhân viên hoạt động" value={activeStaff} color="teal" />
      </div>

      {showPendingPanel && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-start justify-end" onClick={() => setShowPendingPanel(false)}>
          <div className="bg-white w-full max-w-2xl h-full overflow-y-auto shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="sticky top-14 md:top-0 bg-white border-b border-gray-200 px-5 py-4 flex items-center justify-between">
              <div>
                <h2 className="font-bold text-gray-800 text-lg">Yeu cau can theo doi</h2>
                <p className="text-xs text-gray-400">Hen / mai bao lai - thang {month}/{yearShort}</p>
              </div>
              <button onClick={() => setShowPendingPanel(false)} className="text-gray-400 hover:text-gray-700 text-2xl leading-none">&times;</button>
            </div>
            <div className="p-5">
              {pendingLoading ? (
                <div className="flex justify-center py-12"><div className="w-6 h-6 border-2 border-red-400 border-t-transparent rounded-full animate-spin" /></div>
              ) : !pendingTickets.length ? (
                <div className="text-center py-12 text-gray-400">
                  <p className="text-2xl mb-2">OK</p>
                  <p className="text-sm">Khong co yeu cau can theo doi</p>
                  <p className="text-xs mt-1">Bam Lam moi truoc de dong bo du lieu</p>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-xs text-gray-500 mb-3">{pendingTickets.length} yeu cau</p>
                  {pendingTickets.map((t, i) => (
                    <div key={String(t.id ?? i)} className="bg-red-50 border border-red-100 rounded-xl p-4">
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs bg-red-100 text-red-700 px-2 py-0.5 rounded">{String(t.code || '-')}</span>
                          <span className={`text-xs px-2 py-0.5 rounded font-medium ${t.speed_tag === 'mai_bao_lai' ? 'bg-pink-100 text-pink-700' : 'bg-purple-100 text-purple-700'}`}>
                            {t.speed_tag === 'mai_bao_lai' ? 'Mai bao lai' : 'Hen'}
                          </span>
                        </div>
                        <span className="text-xs text-gray-400 whitespace-nowrap">{String(t.ticket_date ?? '')}</span>
                      </div>
                      <p className="text-sm font-medium text-gray-700 mb-1">{String(t.company || 'KH khong ro')}</p>
                      {!!t.content && <p className="text-xs text-gray-600 mb-1 line-clamp-2">{String(t.content)}</p>}
                      {!!t.reply && <p className="text-xs text-gray-500 italic line-clamp-2">{String(t.reply)}</p>}
                      {!!t.staff_name && <p className="text-xs text-teal-600 mt-1">{String(t.staff_name)}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Row 1 — 4 small charts */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
        {/* 1. Daily total + over-3-days line */}
        <div className={C}>
          <h3 className="text-xs font-semibold text-gray-600 mb-2">Tổng số yêu cầu theo ngày</h3>
          <ResponsiveContainer width="100%" height={170}>
            <ComposedChart data={dailyData} margin={{ top: 4, right: 4, bottom: 0, left: -20 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
              <XAxis dataKey="date" {...xProps} />
              <YAxis {...yProps} />
              <Tooltip />
              <Bar dataKey="Tổng YC" fill="#3b82f6" />
              <Line type="monotone" dataKey="Hẹn & MB lại" stroke="#ef4444" dot={false} strokeWidth={2} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>

        {/* 2. Resolution speed stacked bars */}
        <div className={C}>
          <h3 className="text-xs font-semibold text-gray-600 mb-2">Thời gian xử lý theo ngày</h3>
          <ResponsiveContainer width="100%" height={170}>
            <BarChart data={resolutionData} margin={{ top: 4, right: 4, bottom: 0, left: -20 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
              <XAxis dataKey="date" {...xProps} />
              <YAxis {...yProps} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 9 }} />
              <Bar dataKey="#f Fast"     stackId="a" fill="#22c55e" />
              <Bar dataKey="#n Normal"   stackId="a" fill="#f59e0b" />
              <Bar dataKey="#l Low"      stackId="a" fill="#ef4444" />
              <Bar dataKey="Hẹn"        stackId="a" fill="#8b5cf6" />
              <Bar dataKey="Mai báo lại" stackId="a" fill="#ec4899" />
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* 3. % Pending per day */}
        <div className={C}>
          <h3 className="text-xs font-semibold text-gray-600 mb-2">% Cần theo dõi (hẹn/mai báo lại) theo ngày</h3>
          <ResponsiveContainer width="100%" height={170}>
            <LineChart data={pendingPctData} margin={{ top: 4, right: 4, bottom: 0, left: -20 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
              <XAxis dataKey="date" {...xProps} />
              <YAxis {...yProps} unit="%" />
              <Tooltip />
              <Line type="monotone" dataKey="Cần theo dõi (%)" stroke="#ef4444" dot={{ r: 2 }} strokeWidth={2} />
            </LineChart>
          </ResponsiveContainer>
        </div>

        {/* 4. Weekly per-staff comparison */}
        <div className={C}>
          <h3 className="text-xs font-semibold text-gray-600 mb-2">Tiến độ theo tuần — từng người</h3>
          <ResponsiveContainer width="100%" height={170}>
            <LineChart data={weeklyStaffData} margin={{ top: 4, right: 4, bottom: 0, left: -20 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
              <XAxis dataKey="week" tick={{ fontSize: 9 }} />
              <YAxis {...yProps} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 9 }} />
              {staffNames.map(name => (
                <Line
                  key={name}
                  type="monotone"
                  dataKey={name}
                  stroke={STAFF_COLORS[name] ?? '#999'}
                  dot={{ r: 3 }}
                  strokeWidth={2}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Row 2 — Phân tích yêu cầu: pie thiết bị + bar văn phòng (full width, prominent) */}
      <div className="bg-white rounded-xl border border-gray-200 p-5 mb-4">
        <h3 className="text-sm font-bold text-gray-700 mb-4">Phân tích yêu cầu hỗ trợ kỹ thuật</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Device pie */}
          <div>
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">
              Tỷ lệ lỗi theo thiết bị
              {selectedDevice && (
                <button onClick={() => setSelectedDevice(null)}
                  className="ml-2 text-[10px] font-normal text-gray-400 hover:text-red-500 normal-case">
                  ✕ bỏ chọn
                </button>
              )}
            </p>
            <ResponsiveContainer width="100%" height={220}>
              <PieChart>
                <Pie
                  data={devicePie}
                  cx="50%" cy="50%"
                  outerRadius={90}
                  dataKey="value"
                  label={({ percent }) => percent > 0.04 ? `${(percent * 100).toFixed(0)}%` : ''}
                  labelLine
                >
                  {devicePie.map((entry, i) => (
                    <Cell key={i} fill={DEVICE_COLORS[i % DEVICE_COLORS.length]}
                      fillOpacity={selectedDevice && selectedDevice !== entry.name ? 0.25 : 1}
                      stroke={selectedDevice === entry.name ? '#1e293b' : 'none'}
                      strokeWidth={selectedDevice === entry.name ? 2 : 0}
                    />
                  ))}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
            {/* Clickable legend buttons */}
            <div className="flex flex-wrap gap-1.5 mt-2 mb-1">
              {devicePie.map((entry, i) => {
                const total = devicePie.reduce((s, d) => s + d.value, 0)
                const p = total > 0 ? Math.round(entry.value / total * 100) : 0
                const active = selectedDevice === entry.name
                return (
                  <button key={i}
                    onClick={() => setSelectedDevice(prev => prev === entry.name ? null : entry.name)}
                    className={`flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium border transition-all ${active ? 'ring-2 ring-offset-1 shadow-sm' : 'opacity-70 hover:opacity-100'}`}
                    style={{ borderColor: DEVICE_COLORS[i % DEVICE_COLORS.length], background: active ? DEVICE_COLORS[i % DEVICE_COLORS.length] + '22' : 'white', color: '#374151' }}>
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ background: DEVICE_COLORS[i % DEVICE_COLORS.length] }} />
                    {entry.name} <span className="text-gray-400 font-normal">({p}%)</span>
                  </button>
                )
              })}
            </div>

            {/* Inline detail: lỗi của thiết bị được chọn */}
            {selectedDevice && (() => {
              const prefix = selectedDevice + '×'
              const errors = Object.entries(pairSum)
                .filter(([k]) => k.startsWith(prefix))
                .map(([k, v]) => ({ name: k.slice(prefix.length), value: v }))
                .sort((a, b) => b.value - a.value)
              const total = errors.reduce((s, e) => s + e.value, 0)
              const max = errors[0]?.value ?? 1
              const ECOLS = ['#3b82f6','#ef4444','#22c55e','#f59e0b','#8b5cf6','#06b6d4','#ec4899','#10b981','#f97316','#6366f1']
              return (
                <div className="mt-3 bg-blue-50 border border-blue-100 rounded-xl p-4">
                  <p className="text-xs font-bold text-blue-700 mb-3">
                    🔧 Loại lỗi của <span className="underline">{selectedDevice}</span> ({total} yêu cầu)
                  </p>
                  {errors.length === 0
                    ? <p className="text-xs text-gray-400">Chưa có dữ liệu lỗi chi tiết cho thiết bị này (tổng: {deviceSum[selectedDevice] ?? 0} yêu cầu)</p>
                    : <div className="space-y-2">
                        {errors.map((e, i) => {
                          const p = total > 0 ? Math.round(e.value / total * 100) : 0
                          return (
                            <div key={i} className="flex items-center gap-2">
                              <span className="text-xs text-gray-700 w-24 shrink-0 text-right font-medium truncate" title={e.name}>{e.name}</span>
                              <div className="flex-1 bg-white rounded-full h-5 overflow-hidden relative">
                                <div className="absolute inset-y-0 left-0 rounded-full flex items-center justify-end"
                                  style={{ width: `${Math.max(e.value / max * 100, 4)}%`, background: ECOLS[i % ECOLS.length] }}>
                                  {p >= 12 && <span className="text-white text-[10px] font-bold pr-1.5">{p}%</span>}
                                </div>
                              </div>
                              {p < 12 && <span className="text-[10px] text-gray-500 w-6">{p}%</span>}
                              <span className="text-xs font-bold text-gray-700 w-5 text-right">{e.value}</span>
                            </div>
                          )
                        })}
                      </div>
                  }
                </div>
              )
            })()}
          </div>

          {/* Location bar */}
          <div>
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">
              Yêu cầu theo văn phòng
              {selectedLocation && (
                <button onClick={() => setSelectedLocation(null)}
                  className="ml-2 text-[10px] font-normal text-gray-400 hover:text-red-500 normal-case">
                  ✕ bỏ chọn
                </button>
              )}
            </p>
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={locationData} margin={{ top: 20, right: 20, bottom: 10, left: -10 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                <XAxis dataKey="name" tick={{ fontSize: 13 }} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="value" name="Số yêu cầu" radius={[5, 5, 0, 0]}>
                  {locationData.map((entry, i) => (
                    <Cell key={i}
                      fill={selectedLocation && selectedLocation !== entry.name ? '#cbd5e1' : '#0891b2'}
                      fillOpacity={selectedLocation && selectedLocation !== entry.name ? 0.5 : 1}
                    />
                  ))}
                  <LabelList dataKey="value" position="top" style={{ fontSize: 13, fill: '#1e293b', fontWeight: 700 }} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
            {/* Clickable legend buttons */}
            <div className="flex flex-wrap gap-1.5 mt-2 mb-1">
              {locationData.map((entry, i) => {
                const active = selectedLocation === entry.name
                return (
                  <button key={i}
                    onClick={() => setSelectedLocation(prev => prev === entry.name ? null : entry.name)}
                    className={`flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium border transition-all ${active ? 'ring-2 ring-offset-1 shadow-sm' : 'opacity-70 hover:opacity-100'}`}
                    style={{ borderColor: '#0891b2', background: active ? '#0891b222' : 'white', color: '#374151' }}>
                    <span className="w-2 h-2 rounded-full shrink-0 bg-cyan-600" />
                    {entry.name} <span className="text-gray-400 font-normal">({entry.value})</span>
                  </button>
                )
              })}
            </div>

            {/* Inline detail: từng ngày của văn phòng được chọn */}
            {selectedLocation && (() => {
              const daily = dataRows
                .map(r => ({ date: r.date.slice(0, 5), value: r.locations[selectedLocation] ?? 0 }))
                .filter(d => d.value > 0)
              const locTotal = daily.reduce((s, d) => s + d.value, 0)
              const locMax = Math.max(...daily.map(d => d.value), 1)
              return (
                <div className="mt-3 bg-cyan-50 border border-cyan-100 rounded-xl p-4">
                  <p className="text-xs font-bold text-cyan-700 mb-3">
                    🏢 <span className="underline">{selectedLocation}</span> — {locTotal} yêu cầu theo ngày
                  </p>
                  {daily.length === 0
                    ? <p className="text-xs text-gray-400">Không có dữ liệu</p>
                    : <div className="space-y-1.5">
                        {daily.map((d, i) => (
                          <div key={i} className="flex items-center gap-2">
                            <span className="text-xs text-gray-600 w-12 shrink-0 text-right">{d.date}</span>
                            <div className="flex-1 bg-white rounded-full h-4 overflow-hidden">
                              <div className="h-4 rounded-full bg-cyan-500 transition-all"
                                style={{ width: `${d.value / locMax * 100}%` }} />
                            </div>
                            <span className="text-xs font-bold text-cyan-700 w-4 text-right">{d.value}</span>
                          </div>
                        ))}
                      </div>
                  }
                </div>
              )
            })()}
          </div>
        </div>
      </div>

      {/* Row 3 — 2 small charts: kênh + loại lỗi */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
        {/* 7. Channel % per day */}
        <div className={C}>
          <h3 className="text-xs font-semibold text-gray-600 mb-2">% Kênh tiếp nhận theo ngày</h3>
          <ResponsiveContainer width="100%" height={180}>
            <LineChart data={channelData} margin={{ top: 4, right: 4, bottom: 0, left: -20 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
              <XAxis dataKey="date" {...xProps} />
              <YAxis {...yProps} unit="%" />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 9 }} />
              <Line type="monotone" dataKey="Trợ lý (%)" stroke="#6366f1" dot={false} strokeWidth={2} />
              <Line type="monotone" dataKey="Zalo (%)"   stroke="#22c55e" dot={false} strokeWidth={2} />
              <Line type="monotone" dataKey="Hotline (%)" stroke="#f97316" dot={false} strokeWidth={2} />
            </LineChart>
          </ResponsiveContainer>
        </div>

        {/* 8. Error donut */}
        <div className={C}>
          <h3 className="text-xs font-semibold text-gray-600 mb-2">
            Tỷ lệ loại lỗi trong tuần
            {selectedError && (
              <button onClick={() => setSelectedError(null)}
                className="ml-2 text-[10px] font-normal text-gray-400 hover:text-red-500 normal-case">
                ✕ bỏ chọn
              </button>
            )}
          </h3>
          <ResponsiveContainer width="100%" height={160}>
            <PieChart>
              <Pie
                data={errorPie}
                cx="50%" cy="50%"
                innerRadius={36}
                outerRadius={64}
                dataKey="value"
                label={({ name, percent }) => percent > 0.06 ? `${(percent * 100).toFixed(0)}%` : ''}
                labelLine={false}
                fontSize={8}
              >
                {errorPie.map((entry, i) => (
                  <Cell key={i} fill={ERROR_COLORS[i % ERROR_COLORS.length]}
                    fillOpacity={selectedError && selectedError !== entry.name ? 0.25 : 1}
                    stroke={selectedError === entry.name ? '#1e293b' : 'none'}
                    strokeWidth={selectedError === entry.name ? 2 : 0}
                  />
                ))}
              </Pie>
              <Tooltip />
            </PieChart>
          </ResponsiveContainer>
          {/* Clickable legend buttons */}
          <div className="flex flex-wrap gap-1.5 mt-1 mb-1">
            {errorPie.map((entry, i) => {
              const total = errorPie.reduce((s, d) => s + d.value, 0)
              const p = total > 0 ? Math.round(entry.value / total * 100) : 0
              const active = selectedError === entry.name
              return (
                <button key={i}
                  onClick={() => setSelectedError(prev => prev === entry.name ? null : entry.name)}
                  className={`flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium border transition-all ${active ? 'ring-2 ring-offset-1 shadow-sm' : 'opacity-70 hover:opacity-100'}`}
                  style={{ borderColor: ERROR_COLORS[i % ERROR_COLORS.length], background: active ? ERROR_COLORS[i % ERROR_COLORS.length] + '22' : 'white', color: '#374151' }}>
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ background: ERROR_COLORS[i % ERROR_COLORS.length] }} />
                  {entry.name} <span className="text-gray-400 font-normal">({p}%)</span>
                </button>
              )
            })}
          </div>

          {/* Inline detail: thiết bị gặp loại lỗi này */}
          {selectedError && (() => {
            const suffix = '×' + selectedError
            const devices = Object.entries(pairSum)
              .filter(([k]) => k.endsWith(suffix))
              .map(([k, v]) => ({ name: k.slice(0, k.length - suffix.length), value: v }))
              .sort((a, b) => b.value - a.value)
            const total = devices.reduce((s, d) => s + d.value, 0)
            const maxVal = devices[0]?.value ?? 1
            const DCOLS = ['#3b82f6','#22c55e','#f59e0b','#ef4444','#8b5cf6','#06b6d4','#ec4899','#10b981']
            return (
              <div className="mt-3 bg-orange-50 border border-orange-100 rounded-xl p-4">
                <p className="text-xs font-bold text-orange-700 mb-3">
                  🚨 Thiết bị gặp lỗi <span className="underline">{selectedError}</span> ({total} yêu cầu)
                </p>
                {devices.length === 0
                  ? <p className="text-xs text-gray-400">Không có dữ liệu</p>
                  : <div className="space-y-1.5">
                      {devices.map((d, i) => {
                        const p = total > 0 ? Math.round(d.value / total * 100) : 0
                        return (
                          <div key={i} className="flex items-center gap-2">
                            <span className="text-xs text-gray-700 w-20 shrink-0 text-right font-medium">{d.name}</span>
                            <div className="flex-1 bg-white rounded-full h-4 overflow-hidden">
                              <div className="h-4 rounded-full transition-all"
                                style={{ width: `${d.value / maxVal * 100}%`, background: DCOLS[i % DCOLS.length] }} />
                            </div>
                            <span className="text-[10px] text-gray-500 w-6">{p}%</span>
                            <span className="text-xs font-bold text-gray-700 w-4 text-right">{d.value}</span>
                          </div>
                        )
                      })}
                    </div>
                }
              </div>
            )
          })()}
        </div>
      </div>

      {/* Row 3 — full-width line chart */}
      <div className={C}>
        <h3 className="text-xs font-semibold text-gray-600 mb-2">
          Số yêu cầu cần theo dõi (hẹn/mai báo lại) — toàn tháng {month}/{yearShort}
        </h3>
        <ResponsiveContainer width="100%" height={240}>
          <ComposedChart data={dailyData} margin={{ top: 5, right: 20, bottom: 10, left: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
            <XAxis dataKey="date" tick={{ fontSize: 9 }} interval={1} />
            <YAxis tick={{ fontSize: 10 }} />
            <Tooltip />
            <Legend />
            <Line type="monotone" dataKey="Tổng YC"      stroke="#3b82f6" dot={{ r: 3 }} strokeWidth={2} />
            <Line type="monotone" dataKey="Hẹn & MB lại" stroke="#ef4444" dot={{ r: 3 }} strokeWidth={2} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {/* Row 4 — Error trend + HW vs SW */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
        {/* Error trend over days */}
        <div className={C}>
          <h3 className="text-xs font-semibold text-gray-600 mb-2">Xu hướng lỗi theo ngày (top 5)</h3>
          {(() => {
            const topErrors = Object.entries(errorSum).filter(([,v]) => v > 0).sort((a,b) => b[1]-a[1]).slice(0,5).map(([k]) => k)
            const errTrendData = dataRows.map(r => {
              const pt: Record<string, string | number> = { date: shortDate(r.date) }
              for (const e of topErrors) pt[e] = r.errors[e] ?? 0
              return pt
            })
            const ERR_COLORS = ['#ef4444','#f97316','#f59e0b','#8b5cf6','#06b6d4']
            return (
              <ResponsiveContainer width="100%" height={200}>
                <LineChart data={errTrendData} margin={{ top: 4, right: 4, bottom: 0, left: -20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                  <XAxis dataKey="date" tick={{ fontSize: 9 }} interval="preserveStartEnd" />
                  <YAxis tick={{ fontSize: 9 }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 9 }} />
                  {topErrors.map((e, i) => (
                    <Line key={e} type="monotone" dataKey={e} stroke={ERR_COLORS[i % ERR_COLORS.length]} dot={false} strokeWidth={2} />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            )
          })()}
        </div>

        {/* HW vs SW breakdown */}
        <div className={C}>
          <h3 className="text-xs font-semibold text-gray-600 mb-3">Phần cứng vs Phần mềm</h3>
          {(() => {
            const swCount  = deviceSum['PM'] ?? 0
            const hwCount  = Object.entries(deviceSum).filter(([k]) => k !== 'PM').reduce((s,[,v]) => s+v, 0)
            const total    = hwCount + swCount
            const hwPct    = total ? Math.round((hwCount/total)*100) : 0
            const swPct    = total ? Math.round((swCount/total)*100) : 0
            const pmEntries = Object.entries(pmTypeSum).filter(([,v]) => v > 0)
            return (
              <div className="space-y-3">
                {/* HW/SW bar */}
                <div className="flex items-center gap-2 text-xs">
                  <div className="flex-1 h-6 rounded-lg overflow-hidden flex">
                    <div className="bg-blue-500 flex items-center justify-center text-white text-xs font-medium transition-all" style={{ width: `${hwPct}%` }}>
                      {hwPct > 15 ? `HW ${hwPct}%` : ''}
                    </div>
                    <div className="bg-purple-500 flex items-center justify-center text-white text-xs font-medium transition-all" style={{ width: `${swPct}%` }}>
                      {swPct > 8 ? `SW ${swPct}%` : ''}
                    </div>
                  </div>
                </div>
                <div className="flex gap-4 text-xs text-gray-600">
                  <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-blue-500 inline-block"/>Phần cứng: <b>{hwCount}</b></span>
                  <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-purple-500 inline-block"/>Phần mềm: <b>{swCount}</b></span>
                </div>
                {pmEntries.length > 0 && (
                  <div className="mt-3">
                    <p className="text-xs text-gray-400 mb-2">PM breakdown:</p>
                    <div className="space-y-1.5">
                      {pmEntries.map(([label, val]) => (
                        <div key={label} className="flex items-center gap-2 text-xs">
                          <span className="w-16 text-gray-600">{label}</span>
                          <div className="flex-1 bg-gray-100 rounded h-3 overflow-hidden">
                            <div className="bg-purple-400 h-3 rounded" style={{ width: `${(val/swCount)*100}%` }} />
                          </div>
                          <span className="w-10 text-right text-gray-700">{val} <span className="text-gray-400">({Math.round((val/swCount)*100)}%)</span></span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )
          })()}
        </div>
      </div>

      {/* Row 5 — Device × Error matrix */}
      {Object.keys(pairSum).length > 0 && (() => {
        // Get top devices and errors from pair data
        const devSet = new Set<string>()
        const errSet = new Set<string>()
        Object.keys(pairSum).forEach(k => { const [d,e] = k.split('×'); devSet.add(d); errSet.add(e) })
        // Sort by total count
        const devs = Array.from(devSet).sort((a,b) =>
          Object.entries(pairSum).filter(([k]) => k.startsWith(b+'×')).reduce((s,[,v])=>s+v,0) -
          Object.entries(pairSum).filter(([k]) => k.startsWith(a+'×')).reduce((s,[,v])=>s+v,0)
        ).slice(0, 8)
        const errs = Array.from(errSet).sort((a,b) =>
          Object.entries(pairSum).filter(([k]) => k.endsWith('×'+b)).reduce((s,[,v])=>s+v,0) -
          Object.entries(pairSum).filter(([k]) => k.endsWith('×'+a)).reduce((s,[,v])=>s+v,0)
        ).slice(0, 8)
        const maxVal = Math.max(...Object.values(pairSum), 1)
        return (
          <div className={C}>
            <h3 className="text-xs font-semibold text-gray-600 mb-3">Ma trận Thiết bị × Lỗi</h3>
            <div className="overflow-x-auto">
              <table className="text-xs w-full">
                <thead>
                  <tr>
                    <th className="text-left px-2 py-1 text-gray-400 w-20">Thiết bị</th>
                    {errs.map(e => <th key={e} className="text-center px-1 py-1 text-gray-500 font-medium w-10">{e}</th>)}
                    <th className="text-right px-2 py-1 text-gray-400">Tổng</th>
                  </tr>
                </thead>
                <tbody>
                  {devs.map(d => {
                    const rowTotal = Object.entries(pairSum).filter(([k]) => k.startsWith(d+'×')).reduce((s,[,v])=>s+v,0)
                    return (
                      <tr key={d} className="border-t border-gray-50">
                        <td className="px-2 py-1 text-gray-700 font-medium whitespace-nowrap">{d}</td>
                        {errs.map(e => {
                          const v = pairSum[`${d}×${e}`] ?? 0
                          const intensity = Math.round((v / maxVal) * 100)
                          return (
                            <td key={e} className="text-center px-1 py-1">
                              {v > 0 ? (
                                <span
                                  className="inline-block rounded px-1 font-medium"
                                  style={{ backgroundColor: `rgba(239,68,68,${intensity/100*0.7+0.05})`, color: intensity > 50 ? '#fff' : '#991b1b' }}
                                >{v}</span>
                              ) : <span className="text-gray-200">·</span>}
                            </td>
                          )
                        })}
                        <td className="px-2 py-1 text-right font-bold text-gray-600">{rowTotal}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-gray-300 mt-2">Màu đậm = xuất hiện nhiều hơn. Dữ liệu mới sau khi làm mới.</p>
          </div>
        )
      })()}
    </div>
  )
}

// ── HoTro Report Modal ─────────────────────────────────────────────
function HoTroReportModal({
  periodLabel, totalReq, totalFastC, fastPct, totalPendC,
  byStaffTotal, byDeviceTotal, byErrorTotal, byLocTotal,
  errDevMatrix, locDevMatrix,
  chartTotal, chartResolution, chartPendPct, chartStaff, staffNames,
  chartStaffBar, monthTrendData, weekErrData, weekTotalData, weekDataLoading,
  chartChannel, channelNames, matrixDevices,
  onClose,
}: {
  periodLabel:   string
  totalReq:      number
  totalFastC:    number
  fastPct:       number
  totalPendC:    number
  byStaffTotal:  Record<string,number>
  byDeviceTotal: Record<string,number>
  byErrorTotal:  Record<string,number>
  byLocTotal:    Record<string,number>
  errDevMatrix:  Record<string, Record<string,number>>
  locDevMatrix:  Record<string, Record<string,number>>
  chartTotal:    Record<string,string|number>[]
  chartResolution: Record<string,string|number>[]
  chartPendPct:  Record<string,string|number>[]
  chartStaff:    Record<string,string|number>[]
  staffNames:    string[]
  chartStaffBar: {name:string;value:number}[]
  monthTrendData:{label:string;total:number;pct:number|null;pctLabel:string}[]
  weekErrData:      Record<string,string|number>[]
  weekTotalData:    {weekLabel:string;total:number}[]
  weekDataLoading?: boolean
  chartChannel:     Record<string,string|number>[]
  channelNames:     string[]
  matrixDevices:    string[]
  onClose:       () => void
  onExportExcel?: () => void
  exportingExcel?: boolean
}) {
  const today    = new Date().toLocaleDateString('vi-VN')
  const [xlsLoading, setXlsLoading] = useState(false)
  const staffList = Object.entries(byStaffTotal).sort((a,b)=>b[1]-a[1])
  const devList   = Object.entries(byDeviceTotal).sort((a,b)=>b[1]-a[1])
  const errList   = Object.entries(byErrorTotal).sort((a,b)=>b[1]-a[1])
  const locList   = Object.entries(byLocTotal).sort((a,b)=>b[1]-a[1])
  const devTotal  = devList.reduce((s,[,v])=>s+v,0) || 1
  const errTotal  = errList.reduce((s,[,v])=>s+v,0) || 1
  const locTotal  = locList.reduce((s,[,v])=>s+v,0) || 1
  const staffTot  = staffList.reduce((s,[,v])=>s+v,0) || 1

  const KEY_ERRORS = ['No Connect','RFID','ACC','PW','Support','GPS','GSM']
  const ERR_C: Record<string,string> = {
    'No Connect':'#ef4444','RFID':'#8b5cf6','ACC':'#f59e0b',
    'PW':'#f97316','Support':'#3b82f6','GPS':'#10b981','GSM':'#06b6d4',
  }
  const PIE_C = ['#3b82f6','#10b981','#f59e0b','#ef4444','#8b5cf6','#ec4899','#06b6d4','#f97316']
  const STAFF_C: Record<string,string> = {
    Kane:'#3b82f6',Stefan:'#10b981',Shiro:'#f59e0b',Irene:'#8b5cf6',Blue:'#ec4899'
  }
  const SPEED_C = ['#34d399','#60a5fa','#fb923c','#c084fc','#f472b6']
  const xP = { tick:{fontSize:8}, interval:'preserveStartEnd' as const }
  const yP = { tick:{fontSize:8} }
  const S  = 'bg-white rounded-xl border border-gray-100 p-4'

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-start justify-center overflow-y-auto py-6 px-4">
      <div className="bg-white w-full max-w-5xl rounded-2xl shadow-2xl">
        {/* Control bar */}
        <div className="flex items-center justify-between px-6 py-3 border-b border-gray-100 print:hidden">
          <span className="text-xs text-gray-400">Nhấn In để lưu PDF hoặc in báo cáo</span>
          <div className="flex gap-2">
            {onExportExcel && (
              <button
                onClick={async () => {
                  setXlsLoading(true)
                  try { await onExportExcel() } finally { setXlsLoading(false) }
                }}
                disabled={xlsLoading || exportingExcel}
                className="px-3 py-1.5 text-xs bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 disabled:opacity-50 flex items-center gap-1">
                📥 {xlsLoading ? 'Đang xuất...' : 'Xuất Excel'}
              </button>
            )}
            <button onClick={() => window.print()}
              className="px-3 py-1.5 text-xs bg-gray-800 text-white rounded-lg hover:bg-gray-700">
              🖨 In / Lưu PDF
            </button>
            <button onClick={onClose}
              className="px-3 py-1.5 text-xs bg-gray-100 text-gray-600 rounded-lg hover:bg-gray-200">
              ✕ Đóng
            </button>
          </div>
        </div>

        <div className="p-8 space-y-8">
          {/* ── 1. Header ── */}
          <div className="flex items-start justify-between border-b border-gray-200 pb-5">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="text-2xl">📞</span>
                <h1 className="text-xl font-bold text-gray-900">BÁO CÁO HỖ TRỢ KỸ THUẬT</h1>
              </div>
              <p className="text-sm text-gray-500">EUP Hardware — {periodLabel}</p>
            </div>
            <div className="text-right text-xs text-gray-400">
              <p>Xuất ngày: {today}</p>
              <p>Tổng yêu cầu: <strong className="text-gray-700">{totalReq}</strong></p>
              <p>Xử lý nhanh: <strong className="text-teal-600">{fastPct}%</strong></p>
            </div>
          </div>

          {/* ── 2. KPI ── */}
          <div className="grid grid-cols-3 gap-4">
            {[
              { label:'Tổng yêu cầu',  value:totalReq,    color:'#3b82f6', bg:'#eff6ff', border:'#bfdbfe' },
              { label:'Xử lý nhanh',   value:`${fastPct}% (${totalFastC})`, color:'#10b981', bg:'#f0fdf4', border:'#bbf7d0' },
              { label:'Cần theo dõi',  value:totalPendC,  color:'#ef4444', bg:'#fef2f2', border:'#fecaca' },
            ].map(c=>(
              <div key={c.label} className="rounded-xl border p-4 text-center" style={{background:c.bg,borderColor:c.border}}>
                <p className="text-3xl font-bold" style={{color:c.color}}>{c.value}</p>
                <p className="text-xs font-semibold text-gray-600 mt-1">{c.label}</p>
              </div>
            ))}
          </div>

          {/* ── 3. Biểu đồ tổng YC + Speed tag (2 cột) ── */}
          <div>
            <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-3">BIỂU ĐỒ YÊU CẦU THEO NGÀY</p>
            <div className="grid grid-cols-2 gap-4">
              <div className={S}>
                <p className="text-xs font-semibold text-gray-600 mb-2">Tổng YC / Nhanh / Cần XĐ</p>
                <ResponsiveContainer width="100%" height={160}>
                  <ComposedChart data={chartTotal} margin={{top:4,right:4,bottom:0,left:-20}}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0"/>
                    <XAxis dataKey="date" {...xP}/>
                    <YAxis {...yP}/>
                    <Tooltip/>
                    <Legend wrapperStyle={{fontSize:8}}/>
                    <Bar dataKey="Tổng YC" fill="#60a5fa" radius={[2,2,0,0]}/>
                    <Bar dataKey="#f Nhanh" fill="#34d399" radius={[2,2,0,0]}/>
                    <Line type="monotone" dataKey="Cần XĐ" stroke="#f87171" strokeWidth={1.5} dot={{r:2}}/>
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
              <div className={S}>
                <p className="text-xs font-semibold text-gray-600 mb-2">Phân loại tốc độ xử lý</p>
                <ResponsiveContainer width="100%" height={160}>
                  <BarChart data={chartResolution} margin={{top:4,right:4,bottom:0,left:-20}}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0"/>
                    <XAxis dataKey="date" {...xP}/>
                    <YAxis {...yP}/>
                    <Tooltip/>
                    <Legend wrapperStyle={{fontSize:8}}/>
                    {['#f Nhanh','#n Thường','#l Thấp','Hẹn','MBL'].map((k,i)=>(
                      <Bar key={k} dataKey={k} stackId="a" fill={SPEED_C[i]} radius={i===4?[2,2,0,0]:undefined}/>
                    ))}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* ── 4. Pending % + Staff % (2 cột) ── */}
          <div className="grid grid-cols-2 gap-4">
            <div className={S}>
              <p className="text-xs font-semibold text-gray-600 mb-2">% Cần theo dõi theo ngày</p>
              <ResponsiveContainer width="100%" height={150}>
                <LineChart data={chartPendPct} margin={{top:4,right:4,bottom:0,left:-20}}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0"/>
                  <XAxis dataKey="date" {...xP}/>
                  <YAxis unit="%" {...yP}/>
                  <Tooltip formatter={(v:number)=>`${v}%`}/>
                  <Line type="monotone" dataKey="Cần theo dõi (%)" stroke="#3b82f6" strokeWidth={2} dot={{r:2}}/>
                </LineChart>
              </ResponsiveContainer>
            </div>
            <div className={S}>
              <p className="text-xs font-semibold text-gray-600 mb-2">Tỉ lệ xử lý theo nhân viên</p>
              <ResponsiveContainer width="100%" height={150}>
                <LineChart data={chartStaff} margin={{top:4,right:4,bottom:0,left:-20}}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0"/>
                  <XAxis dataKey="date" {...xP}/>
                  <YAxis unit="%" {...yP}/>
                  <Tooltip/>
                  <Legend wrapperStyle={{fontSize:8}}/>
                  {staffNames.map(n=>(
                    <Line key={n} type="monotone" dataKey={n} stroke={STAFF_C[n]??'#94a3b8'} strokeWidth={1.5} dot={{r:2}}/>
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* ── 5. Nhân viên (bar) + Xu hướng tháng (2 cột) ── */}
          <div className="grid grid-cols-2 gap-4">
            <div className={S}>
              <p className="text-xs font-semibold text-gray-600 mb-2">Tổng YC theo nhân viên</p>
              <ResponsiveContainer width="100%" height={150}>
                <BarChart data={chartStaffBar} layout="vertical" margin={{top:4,right:20,bottom:4,left:40}}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0"/>
                  <XAxis type="number" {...yP}/>
                  <YAxis type="category" dataKey="name" tick={{fontSize:9}} width={50}/>
                  <Tooltip/>
                  <Bar dataKey="value" name="YC" radius={[0,3,3,0]}>
                    {chartStaffBar.map((e,i)=><Cell key={i} fill={STAFF_C[e.name]??PIE_C[i%PIE_C.length]}/>)}
                    <LabelList dataKey="value" position="right" style={{fontSize:9,fill:'#374151'}}/>
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            {monthTrendData.length > 1 && (
              <div className={S}>
                <p className="text-xs font-semibold text-gray-600 mb-2">Xu hướng theo tháng</p>
                <ResponsiveContainer width="100%" height={150}>
                  <ComposedChart data={monthTrendData} margin={{top:4,right:4,bottom:0,left:-20}}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0"/>
                    <XAxis dataKey="label" {...xP}/>
                    <YAxis {...yP}/>
                    <Tooltip/>
                    <Bar dataKey="total" name="YC" fill="#60a5fa" radius={[3,3,0,0]}>
                      <LabelList dataKey="pctLabel" position="top" style={{fontSize:8,fill:'#64748b'}}/>
                    </Bar>
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* ── 6. Thiết bị pie | Lỗi pie | Kênh % | Văn phòng bar (4 chart, giống dashboard Row 2) ── */}
          <div>
            <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-3">PHÂN BỔ THIẾT BỊ · LỖI · KÊNH · VĂN PHÒNG</p>
            <div className="grid grid-cols-2 gap-4">
              {/* 6a. Device pie */}
              {devList.length > 0 && (
                <div className={S}>
                  <p className="text-xs font-semibold text-gray-600 mb-2">Thiết bị có yêu cầu</p>
                  <ResponsiveContainer width="100%" height={160}>
                    <PieChart>
                      <Pie data={devList.map(([name,value])=>({name,value}))}
                        cx="50%" cy="50%" outerRadius={65} dataKey="value"
                        label={({name,percent})=>percent>0.06?`${name} ${(percent*100).toFixed(0)}%`:''} labelLine={false} fontSize={8}>
                        {devList.map((_,i)=><Cell key={i} fill={PIE_C[i%PIE_C.length]}/>)}
                      </Pie>
                      <Tooltip/>
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="flex flex-wrap gap-1 mt-1">
                    {devList.map(([name,val],i)=>{
                      const tot = devList.reduce((s,[,v])=>s+v,0)
                      return <span key={i} className="flex items-center gap-1 text-[9px] text-gray-500">
                        <span className="w-2 h-2 rounded-full inline-block" style={{background:PIE_C[i%PIE_C.length]}}/>
                        {name} {tot>0?Math.round(val/tot*100):0}%
                      </span>
                    })}
                  </div>
                </div>
              )}

              {/* 6b. Error pie */}
              {errList.length > 0 && (
                <div className={S}>
                  <p className="text-xs font-semibold text-gray-600 mb-2">Loại lỗi phổ biến</p>
                  <ResponsiveContainer width="100%" height={160}>
                    <PieChart>
                      <Pie data={errList.slice(0,8).map(([name,value])=>({name,value}))}
                        cx="50%" cy="50%" innerRadius={28} outerRadius={65} dataKey="value"
                        label={({name,percent})=>percent>0.07?`${name} ${(percent*100).toFixed(0)}%`:''} labelLine={false} fontSize={8}>
                        {errList.slice(0,8).map(([err],i)=><Cell key={i} fill={ERR_C[err]??PIE_C[i%PIE_C.length]}/>)}
                      </Pie>
                      <Tooltip/>
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="flex flex-wrap gap-1 mt-1">
                    {errList.slice(0,8).map(([name,val],i)=>{
                      const tot = errList.reduce((s,[,v])=>s+v,0)
                      return <span key={i} className="flex items-center gap-1 text-[9px] text-gray-500">
                        <span className="w-2 h-2 rounded-full inline-block" style={{background:ERR_C[name]??PIE_C[i%PIE_C.length]}}/>
                        {name} {tot>0?Math.round(val/tot*100):0}%
                      </span>
                    })}
                  </div>
                </div>
              )}

              {/* 6c. Channel % line chart */}
              {channelNames.length > 0 && chartChannel.length > 0 && (
                <div className={S}>
                  <p className="text-xs font-semibold text-gray-600 mb-2">Kênh tiếp nhận (%)</p>
                  <ResponsiveContainer width="100%" height={160}>
                    <LineChart data={chartChannel} margin={{top:4,right:4,bottom:0,left:-20}}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0"/>
                      <XAxis dataKey="date" {...xP}/>
                      <YAxis unit="%" {...yP}/>
                      <Tooltip formatter={(v:number)=>`${v}%`}/>
                      <Legend wrapperStyle={{fontSize:8}}/>
                      {channelNames.map((ch,i)=>(
                        <Line key={ch} type="monotone" dataKey={`${ch} (%)`}
                          stroke={PIE_C[i%PIE_C.length]} strokeWidth={1.5} dot={{r:2}}/>
                      ))}
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}

              {/* 6d. Office bar */}
              {locList.length > 0 && (
                <div className={S}>
                  <p className="text-xs font-semibold text-gray-600 mb-2">Số YC theo văn phòng</p>
                  <ResponsiveContainer width="100%" height={160}>
                    <BarChart data={locList.map(([name,value])=>({name,value}))} margin={{top:4,right:8,bottom:20,left:-20}}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0"/>
                      <XAxis dataKey="name" tick={{fontSize:8}} angle={-15} textAnchor="end"/>
                      <YAxis {...yP}/>
                      <Tooltip/>
                      <Bar dataKey="value" name="YC" radius={[3,3,0,0]}>
                        {locList.map((_,i)=><Cell key={i} fill={PIE_C[i%PIE_C.length]}/>)}
                        <LabelList dataKey="value" position="top" style={{fontSize:8,fill:'#374151'}}/>
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>

          {/* ── 7. Xu hướng theo tuần — toàn năm 2026, độc lập với filter ── */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">XU HƯỚNG THEO TUẦN</p>
              <span className="text-[9px] px-2 py-0.5 rounded-full bg-blue-50 text-blue-600 font-medium border border-blue-100">
                {weekDataLoading ? '⏳ Đang tải dữ liệu cả năm...' : `Toàn năm ${new Date().getFullYear()} — W01 → W${weekTotalData.length > 0 ? weekTotalData[weekTotalData.length-1].weekLabel : '??'}`}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-4">
              {/* 7a. Tổng YC theo tuần */}
              <div className={S}>
                <p className="text-xs font-semibold text-gray-600 mb-1">Tổng yêu cầu theo tuần</p>
                <p className="text-[9px] text-gray-400 mb-2">Số YC mỗi tuần từ tháng 1/{new Date().getFullYear()} đến nay</p>
                {weekDataLoading ? (
                  <div className="flex items-center justify-center h-[160px]">
                    <p className="text-xs text-gray-400 animate-pulse">⏳ Đang tải...</p>
                  </div>
                ) : weekTotalData.length > 0 ? (
                  <ResponsiveContainer width="100%" height={160}>
                    <LineChart data={weekTotalData} margin={{top:4,right:4,bottom:0,left:-20}}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0"/>
                      <XAxis dataKey="weekLabel" {...xP}/>
                      <YAxis {...yP}/>
                      <Tooltip formatter={(v:number)=>[`${v} YC`,'Tổng']}/>
                      <Line type="monotone" dataKey="total" name="Tổng YC"
                        stroke="#3b82f6" strokeWidth={2} dot={{r:3, fill:'#3b82f6'}}
                        label={{position:'top',fontSize:8,fill:'#1d4ed8',fontWeight:600}}/>
                    </LineChart>
                  </ResponsiveContainer>
                ) : (
                  <p className="text-xs text-gray-400 text-center py-10">Chưa có dữ liệu</p>
                )}
              </div>
              {/* 7b. Xu hướng lỗi theo tuần */}
              <div className={S}>
                <p className="text-xs font-semibold text-gray-600 mb-1">Xu hướng lỗi nổi bật theo tuần</p>
                <p className="text-[9px] text-gray-400 mb-2">Theo dõi bất thường từng loại lỗi qua từng tuần</p>
                {weekDataLoading ? (
                  <div className="flex items-center justify-center h-[160px]">
                    <p className="text-xs text-gray-400 animate-pulse">⏳ Đang tải...</p>
                  </div>
                ) : weekErrData.length > 0 ? (
                  <ResponsiveContainer width="100%" height={160}>
                    <LineChart data={weekErrData} margin={{top:4,right:4,bottom:0,left:-20}}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0"/>
                      <XAxis dataKey="weekLabel" {...xP}/>
                      <YAxis {...yP}/>
                      <Tooltip/>
                      <Legend wrapperStyle={{fontSize:8}}/>
                      {KEY_ERRORS.map(e=>(
                        <Line key={e} type="monotone" dataKey={e} stroke={ERR_C[e]??'#94a3b8'} strokeWidth={1.5} dot={{r:2}}/>
                      ))}
                    </LineChart>
                  </ResponsiveContainer>
                ) : (
                  <p className="text-xs text-gray-400 text-center py-10">Chưa có dữ liệu lỗi</p>
                )}
              </div>
            </div>
          </div>

          {/* ── 8. Thiết bị theo văn phòng ── */}
          {locList.length > 0 && (
            <div>
              <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-3">THIẾT BỊ THEO VĂN PHÒNG</p>
              <div className={S}>
                <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                  {locList.map(([loc],li)=>{
                    const devs = Object.entries(locDevMatrix[loc]??{}).sort((a,b)=>b[1]-a[1]).slice(0,6)
                    if (!devs.length) return null
                    return (
                      <div key={loc}>
                        <p className="text-[9px] font-bold text-gray-500 mb-0.5">{loc}</p>
                        <div className="flex flex-wrap gap-1">
                          {devs.map(([dev,cnt],di)=>(
                            <span key={di} className="text-[9px] px-1.5 py-0.5 rounded-full border"
                              style={{borderColor:PIE_C[(li+di)%PIE_C.length],background:PIE_C[(li+di)%PIE_C.length]+'22',color:PIE_C[(li+di)%PIE_C.length]}}>
                              {dev} ×{cnt}
                            </span>
                          ))}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            </div>
          )}

          {/* ── 9. Ma trận lỗi × thiết bị ── */}
          {matrixDevices.length > 0 && (
            <div>
              <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-3">MA TRẬN LỖI × THIẾT BỊ</p>
              <div className="overflow-x-auto rounded-xl border border-gray-100">
                <table className="text-[10px] border-collapse w-full">
                  <thead>
                    <tr className="bg-gray-50">
                      <th className="px-3 py-2 text-left font-semibold text-gray-500 border-b border-gray-100">Lỗi</th>
                      {matrixDevices.map(d=>(
                        <th key={d} className="px-2 py-2 text-center font-semibold text-gray-500 border-b border-gray-100">{d}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(errDevMatrix).sort((a,b)=>
                      Object.values(b[1]).reduce((s,v)=>s+v,0)-Object.values(a[1]).reduce((s,v)=>s+v,0)
                    ).map(([err,dm],i)=>(
                      <tr key={err} className={i%2===0?'bg-white':'bg-gray-50/40'}>
                        <td className="px-3 py-1.5 font-medium border-r border-gray-50" style={{color:ERR_C[err]??'#374151'}}>{err}</td>
                        {matrixDevices.map(dev=>{
                          const v=dm[dev]??0
                          const mx=Math.max(...matrixDevices.map(d=>dm[d]??0),1)
                          return (
                            <td key={dev} className="px-2 py-1.5 text-center">
                              {v>0?(
                                <span className="inline-block min-w-[28px] px-1.5 py-0.5 rounded-md text-white text-[9px] font-bold"
                                  style={{background:ERR_C[err]??'#94a3b8',opacity:0.4+0.6*(v/mx)}}>
                                  {v}
                                </span>
                              ):<span className="text-gray-200">—</span>}
                            </td>
                          )
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ── 10. Bảng nhân viên + thiết bị ── */}
          <div className="grid grid-cols-2 gap-6">
            {staffList.length > 0 && (
              <div>
                <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-3">NHÂN VIÊN XỬ LÝ</p>
                <div className="rounded-xl border border-gray-100 overflow-hidden">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-gray-50 text-gray-500">
                        <th className="px-4 py-2 text-left font-semibold">Nhân viên</th>
                        <th className="px-3 py-2 text-right font-semibold">YC</th>
                        <th className="px-3 py-2 text-right font-semibold">%</th>
                      </tr>
                    </thead>
                    <tbody>
                      {staffList.map(([name,cnt],i)=>(
                        <tr key={name} className={`border-t border-gray-50 ${i%2===0?'bg-white':'bg-gray-50/40'}`}>
                          <td className="px-4 py-1.5 font-medium text-gray-800">{name}</td>
                          <td className="px-3 py-1.5 text-right font-bold text-gray-700">{cnt}</td>
                          <td className="px-3 py-1.5 text-right text-gray-500">{Math.round(cnt/staffTot*100)}%</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-gray-200 bg-gray-50 font-bold">
                        <td className="px-4 py-1.5 text-gray-800">Tổng</td>
                        <td className="px-3 py-1.5 text-right text-gray-800">{totalReq}</td>
                        <td className="px-3 py-1.5 text-right text-gray-500">100%</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            )}
            {devList.length > 0 && (
              <div>
                <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-3">THIẾT BỊ + LỖI CHÍNH</p>
                <div className="rounded-xl border border-gray-100 overflow-hidden">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-gray-50 text-gray-500">
                        <th className="px-3 py-2 text-left font-semibold">Thiết bị</th>
                        <th className="px-2 py-2 text-right font-semibold">YC</th>
                        <th className="px-3 py-2 text-left font-semibold">Lỗi chính</th>
                      </tr>
                    </thead>
                    <tbody>
                      {devList.map(([dev,cnt],i)=>{
                        const topErr=Object.entries(errDevMatrix)
                          .filter(([,dm])=>dm[dev]).map(([e,dm])=>({e,c:dm[dev]}))
                          .sort((a,b)=>b.c-a.c)[0]
                        return (
                          <tr key={dev} className={`border-t border-gray-50 ${i%2===0?'bg-white':'bg-gray-50/40'}`}>
                            <td className="px-3 py-1.5 font-medium text-gray-800">{dev}</td>
                            <td className="px-2 py-1.5 text-right font-bold text-gray-700">{cnt}<span className="text-gray-400 font-normal ml-1 text-[10px]">{Math.round(cnt/devTotal*100)}%</span></td>
                            <td className="px-3 py-1.5">
                              {topErr&&<span className="text-[9px] px-1.5 py-0.5 rounded-full border font-medium"
                                style={{borderColor:ERR_C[topErr.e]??'#94a3b8',background:(ERR_C[topErr.e]??'#94a3b8')+'22',color:ERR_C[topErr.e]??'#64748b'}}>
                                {topErr.e} ×{topErr.c}
                              </span>}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          {/* ── Footer ── */}
          <div className="border-t border-gray-100 pt-4 flex justify-between text-[10px] text-gray-300">
            <span>EUP Hardware Management System</span>
            <span>{today}</span>
          </div>
        </div>
      </div>
    </div>
  )
}

// ── Main Dashboard ─────────────────────────────────────────────────
export default function HoTroDashboard({ userEmail, isAdmin, canWrite, staffConfig, allStaff }: Props) {
  const { t } = useLanguage()
  const [selectedMonthIdx, setSelectedMonthIdx] = useState(0)
  const [activeTab, setActiveTab] = useState<'tickets' | 'stats' | 'team' | 'jira' | 'hashtag' | 'carlist'>('tickets')
  // Legacy — kept for stats tab internals
  const [isSummaryMode, setIsSummaryMode]   = useState(false)
  const [isJiraBugsMode, setIsJiraBugsMode] = useState(false)
  const [isTicketMode, setIsTicketMode]     = useState(false)
  const [showAddForm, setShowAddForm] = useState(false)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)
  const [selectedSheetId, setSelectedSheetId] = useState<string>(
    staffConfig?.sheetId ?? (allStaff[0]?.sheetId ?? '')
  )

  // Individual staff view state
  const [records, setRecords]     = useState<DailyRecord[]>([])
  const [loading, setLoading]     = useState(false)
  const [error, setError]         = useState<string | null>(null)
  const [sheetName, setSheetName] = useState('')

  // Summary view state
  const [staffDataMap, setStaffDataMap]       = useState<Record<string, DailyRecord[]>>({})
  const [summaryLoading, setSummaryLoading]   = useState(false)

  // Week mode state
  const [periodMode, setPeriodMode]           = useState<'thang' | 'tuan' | 'ngay' | 'khoang'>('tuan')
  const [selectedDay, setSelectedDay]         = useState<string>(() => {
    const now = new Date()
    return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`
  })
  const [selectedWeekKey, setSelectedWeekKey] = useState<string | null>(() => {
    // Khởi tạo bằng tuần hiện tại ngay khi mount
    const now = new Date()
    const d = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()))
    const day = d.getUTCDay() || 7
    d.setUTCDate(d.getUTCDate() + 4 - day)
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1))
    const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7)
    return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`
  }) // "YYYY-Www"

  // Khoảng thời gian tùy chọn (mode 'khoang')
  const [rangeFrom, setRangeFrom] = useState<string>(() => {
    const d = new Date(); d.setDate(d.getDate() - 30)
    return d.toISOString().slice(0, 10)
  })
  const [rangeTo, setRangeTo] = useState<string>(() => new Date().toISOString().slice(0, 10))

  const selectedMonth = MONTHS[selectedMonthIdx]

  // ── ISO week helpers ──
  function getISOWeekKey(sortKey: string): string {
    const [y, m, d] = sortKey.split('-').map(Number)
    const date = new Date(Date.UTC(y, m - 1, d))
    const day = date.getUTCDay() || 7
    date.setUTCDate(date.getUTCDate() + 4 - day)
    const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1))
    const week = Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7)
    return `${date.getUTCFullYear()}-W${String(week).padStart(2, '0')}`
  }

  function isoWeekBounds(key: string): { mon: Date; sun: Date; label: string } {
    const [yearStr, wStr] = key.split('-W')
    const year = parseInt(yearStr), week = parseInt(wStr)
    const jan4 = new Date(Date.UTC(year, 0, 4))
    const w1mon = new Date(jan4)
    w1mon.setUTCDate(jan4.getUTCDate() - (jan4.getUTCDay() || 7) + 1)
    const mon = new Date(w1mon)
    mon.setUTCDate(w1mon.getUTCDate() + (week - 1) * 7)
    const sun = new Date(mon)
    sun.setUTCDate(mon.getUTCDate() + 6)
    const fmt = (d: Date) => `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`
    return { mon, sun, label: `${fmt(mon)} – ${fmt(sun)}` }
  }

  /** Tính dateFrom/dateTo từ periodMode + selectedWeekKey/selectedMonth/selectedDay/rangeFrom/rangeTo */
  function getTicketDateRange(): { dateFrom: string; dateTo: string } | null {
    const toISO = (d: Date) =>
      `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
    if (periodMode === 'ngay' && selectedDay) {
      return { dateFrom: selectedDay, dateTo: selectedDay }
    } else if (periodMode === 'tuan' && selectedWeekKey) {
      const { mon, sun } = isoWeekBounds(selectedWeekKey)
      return { dateFrom: toISO(mon), dateTo: toISO(sun) }
    } else if (periodMode === 'thang') {
      const y = `20${selectedMonth.yearShort}`
      const m = selectedMonth.month
      const lastDay = new Date(parseInt(y), m, 0).getDate()
      const mStr = String(m).padStart(2, '0')
      return {
        dateFrom: `${y}-${mStr}-01`,
        dateTo:   `${y}-${mStr}-${String(lastDay).padStart(2, '0')}`,
      }
    } else if (periodMode === 'khoang' && rangeFrom && rangeTo) {
      return { dateFrom: rangeFrom, dateTo: rangeTo }
    }
    return null
  }

  // Generate week keys: past 24 weeks + current (navigation khong phu thuoc vao data)
  const allWeekKeys = useMemo(() => {
    const keys = new Set<string>()
    const now = new Date()
    for (let i = 24; i >= 0; i--) {
      const d = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()))
      d.setUTCDate(d.getUTCDate() - i * 7)
      const day = d.getUTCDay() || 7
      d.setUTCDate(d.getUTCDate() + 4 - day)
      const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1))
      const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7)
      keys.add(`${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`)
    }
    return Array.from(keys).sort()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Auto-select latest week when entering week mode or data changes
  useEffect(() => {
    if (periodMode === 'tuan' && allWeekKeys.length > 0) {
      if (!selectedWeekKey || !allWeekKeys.includes(selectedWeekKey)) {
        setSelectedWeekKey(allWeekKeys[allWeekKeys.length - 1])
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [periodMode, allWeekKeys])

  function navWeek(delta: -1 | 1) {
    const idx = allWeekKeys.indexOf(selectedWeekKey ?? '')
    const next = Math.max(0, Math.min(allWeekKeys.length - 1, idx + delta))
    setSelectedWeekKey(allWeekKeys[next])
  }

  // Filter records to selected week
  const filterByWeek = useCallback((recs: DailyRecord[]): DailyRecord[] => {
    if (periodMode !== 'tuan' || !selectedWeekKey) return recs
    return recs.filter(r => getISOWeekKey(r.sortKey) === selectedWeekKey)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [periodMode, selectedWeekKey])

  const filteredStaffMap: Record<string, DailyRecord[]> = useMemo(() => {
    if (periodMode !== 'tuan') return staffDataMap
    return Object.fromEntries(
      Object.entries(staffDataMap).map(([k, v]) => [k, filterByWeek(v)])
    )
  }, [staffDataMap, periodMode, filterByWeek])

  // Cache info state
  const [isCached, setIsCached]       = useState(false)
  const [fetchedAt, setFetchedAt]     = useState<string | null>(null)

  // ── Fetch single staff ──
  const fetchData = useCallback(async (sheetId: string, month: number, year: number, forceRefresh = false) => {
    if (!sheetId) return
    setLoading(true)
    setError(null)
    const staffName = allStaff.find(s => s.sheetId === sheetId)?.name ?? null
    try {
      const params = new URLSearchParams({ sheetId, month: String(month), year: String(year) })
      if (staffName) params.set('staffName', staffName)
      if (forceRefresh) params.set('refresh', 'true')
      const res  = await fetch(`/api/ho-tro/sheets?${params}`)
      const json = await res.json()
      setSheetName(json.sheetName ?? '')
      setIsCached(json.cached === true)
      setFetchedAt(json.fetched_at ?? null)
      if (json.error) {
        setError(json.error); setRecords([])
      } else if (!json.rows?.length) {
        setError(`Chưa có dữ liệu cho "${json.sheetName}"`); setRecords([])
      } else {
        setRecords(json.rows); setError(null)
        // Debug: log ticket save result to browser console
        if (json.debug) {
          if (json.debug.ticketSaveError) {
            console.error('[ho-tro] ticket save FAILED:', json.debug.ticketSaveError)
          } else {
            console.log(`[ho-tro] parsed=${json.debug.ticketsParsed} saved=${json.debug.ticketsSaved} pending=${json.debug.pendingCount} cacheErr=${json.debug.cacheError}`)
          }
        }
      }
    } catch (e) {
      setError(String(e)); setRecords([])
    } finally {
      setLoading(false)
    }
  }, [allStaff])

  // ── Fetch all staff in parallel (summary) ──
  const fetchAllStaff = useCallback(async (month: number, year: number, forceRefresh = false) => {
    setSummaryLoading(true)
    try {
      const results = await Promise.all(
        allStaff.map(async s => {
          const params = new URLSearchParams({
            sheetId: s.sheetId, month: String(month), year: String(year), staffName: s.name,
          })
          if (forceRefresh) params.set('refresh', 'true')
          const res  = await fetch(`/api/ho-tro/sheets?${params}`)
          const json = await res.json()
          return [s.name, json.rows ?? []] as [string, DailyRecord[]]
        })
      )
      setStaffDataMap(Object.fromEntries(results))
    } catch (e) {
      console.error('[summary fetch]', e)
      setStaffDataMap({})
    } finally {
      setSummaryLoading(false)
    }
  }, [allStaff])

  // Dùng activeTab + isAdmin thay vì isSummaryMode để quyết định fetch gì
  const needsSummary = activeTab === 'stats' && isAdmin

  useEffect(() => {
    if (needsSummary) {
      fetchAllStaff(selectedMonth.month, selectedMonth.year)
    } else {
      fetchData(selectedSheetId, selectedMonth.month, selectedMonth.year)
    }
  }, [needsSummary, selectedSheetId, selectedMonthIdx, fetchData, fetchAllStaff,
      selectedMonth.month, selectedMonth.year])

  // ── Force refresh from Google Sheets ──
  function handleRefresh() {
    if (needsSummary) {
      fetchAllStaff(selectedMonth.month, selectedMonth.year, true)
    } else {
      fetchData(selectedSheetId, selectedMonth.month, selectedMonth.year, true)
    }
  }

  // ── Sync from CRM ──
  // Mỗi staff có loading state riêng — tránh block toàn bộ UI khi sync 1 người
  const [crmSyncingStaff, setCrmSyncingStaff] = useState<Set<string>>(new Set())
  const [crmResult, setCrmResult] = useState<string | null>(null)
  const crmSyncing = crmSyncingStaff.size > 0
  const isSyncingStaff = (name: string) => crmSyncingStaff.has(name)

  function setSyncLoading(name: string, loading: boolean) {
    setCrmSyncingStaff(prev => { const n = new Set(prev); if (loading) n.add(name); else n.delete(name); return n })
  }

  // Sync đúng 1 nhân viên theo tên (admin: mode='one', non-admin: mode='self')
  async function handleSyncStaff(staffName: string) {
    setSyncLoading(staffName, true)
    setCrmResult(null)
    try {
      const mode = isAdmin ? 'one' : 'self'
      const res = await fetch('/api/crm/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(isAdmin ? { mode, staffName } : { mode }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Lỗi sync CRM')
      setCrmResult(`✅ ${staffName}: +${json.newCount ?? 0} mới, ↑${json.updatedCount ?? 0} cập nhật`)
      fetchCRMTickets(1)
      fetchUnreadUpdates()
    } catch (err) {
      setCrmResult(`❌ ${staffName}: ${err instanceof Error ? err.message : String(err)}`)
    } finally { setSyncLoading(staffName, false) }
  }

  async function handleSyncAll() {
    setSyncLoading('__all__', true); setCrmResult('')
    try {
      const r = await fetch('/api/crm/sync-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fromYear: 2024 }),
      })
      const d = await r.json() as { ok?: boolean; totalNew?: number; totalUpdated?: number; months?: number; errors?: string[]; error?: string }
      if (!r.ok) { setCrmResult(`❌ ${d.error ?? 'Lỗi sync-all'}`); return }
      setCrmResult(`✅ Sync-all xong — mới: ${d.totalNew ?? 0}, cập nhật: ${d.totalUpdated ?? 0}`)
      fetchCRMTickets(1)
    } catch (err) {
      setCrmResult(`❌ ${err instanceof Error ? err.message : String(err)}`)
    } finally { setSyncLoading('__all__', false) }
  }

  // Sync GetCustService — 6 ngày gần nhất, filter #hardware (admin dùng)
  async function handleSyncRecent() {
    setSyncLoading('__recent__', true)
    setCrmResult(null)
    try {
      const res = await fetch('/api/crm/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'recent', days: 6 }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Lỗi sync recent')
      setCrmResult(`✅ Sync 6 ngày: +${json.newCount ?? 0} mới, ↑${json.updatedCount ?? 0} cập nhật (${json.total ?? 0} ticket #hardware)`)
      fetchCRMTickets(1)
      fetchUnreadUpdates()
    } catch (err) {
      setCrmResult(`❌ Sync 6 ngày: ${err instanceof Error ? err.message : String(err)}`)
    } finally { setSyncLoading('__recent__', false) }
  }

  // Sync AiCRM — 7 ngày, 1 lần call tất cả nhân viên, filter #hardware
  async function handleSyncAiCRM() {
    setSyncLoading('__aicrm__', true)
    setCrmResult(null)
    try {
      const res = await fetch('/api/crm/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'aicrm', days: 7 }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Lỗi sync AiCRM')
      setCrmResult(`✅ AiCRM 7 ngày: +${json.newCount ?? 0} mới, ↑${json.updatedCount ?? 0} cập nhật (${json.hardwareCount ?? 0} ticket #hardware / ${json.total ?? 0} tổng)`)
      fetchCRMTickets(1)
      fetchUnreadUpdates()
    } catch (err) {
      setCrmResult(`❌ AiCRM: ${err instanceof Error ? err.message : String(err)}`)
    } finally { setSyncLoading('__aicrm__', false) }
  }

  // Giữ lại để tương thích (không dùng trong UI mới)
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  function handleSyncCRM(_mode: 'self' | 'full' = 'self') { /* deprecated */ }

  // ── Backfill dữ liệu còn thiếu (speed_tag từ reply) ──
  const [backfilling, setBackfilling] = useState(false)
  const [backfillResult, setBackfillResult] = useState<string | null>(null)

  async function handleBackfill() {
    setBackfilling(true); setBackfillResult(null)
    try {
      const res  = await fetch('/api/crm/backfill', { method: 'POST' })
      const json = await res.json() as { ok?: boolean; scanned?: number; speedTagFound?: number; speedTagUpdated?: number; error?: string }
      if (!res.ok) { setBackfillResult(`❌ ${json.error ?? 'Lỗi'}`); return }
      setBackfillResult(`✅ Quét ${json.scanned} hàng → cập nhật ${json.speedTagUpdated} speed_tag`)
      fetchCRMTickets(crmPage)
    } catch (err) {
      setBackfillResult(`❌ ${err instanceof Error ? err.message : String(err)}`)
    } finally { setBackfilling(false) }
  }

  // ── Unread CRM updates ──
  interface UnreadTicket {
    id: number; code: string; ticket_date: string; company: string | null
    customer_id: string | null; zone: string | null
    content: string | null; reply: string | null; staff_name: string
    speed_tag: string | null; cs_update_time: string | null
  }
  const [showGroupPending, setShowGroupPending] = useState(false)
  const [groupPendingFilter, setGroupPendingFilter] = useState<'all'|'hen'|'mai_bao_lai'>('all')
  // State cho chart drill-down trong tab Thống kê
  const [statsSelDevice, setStatsSelDevice] = useState<string | null>(null)
  const [statsSelError, setStatsSelError]   = useState<string | null>(null)
  const [statsSelLoc, setStatsSelLoc]       = useState<string | null>(null)
  const [showStatsReport, setShowStatsReport] = useState(false)

  // ── Year-wide weekly stats (toàn năm 2026, độc lập với filter) ──
  const [yearWeekStats, setYearWeekStats] = useState<{
    weekTotalData: { weekLabel: string; total: number }[]
    weekErrData:   Record<string, string | number>[]
  } | null>(null)
  const [yearWeekLoading, setYearWeekLoading] = useState(false)

  async function fetchYearWeekStats() {
    const cacheKey = `hotro-weekly-stats-${new Date().toISOString().slice(0, 10)}`
    try {
      const cached = localStorage.getItem(cacheKey)
      if (cached) {
        const parsed = JSON.parse(cached)
        // Chỉ dùng cache nếu có đủ dữ liệu (≥ 5 tuần)
        if ((parsed?.weekTotalData?.length ?? 0) >= 5) {
          setYearWeekStats(parsed); return
        }
        // Cache cũ có ít tuần → xóa và fetch lại
        localStorage.removeItem(cacheKey)
      }
    } catch { /* ignore localStorage error */ }

    setYearWeekLoading(true)
    try {
      const res  = await fetch('/api/ho-tro/weekly-stats')
      const json = await res.json()
      if (res.ok && json.weekTotalData) {
        setYearWeekStats({ weekTotalData: json.weekTotalData, weekErrData: json.weekErrData })
        try { localStorage.setItem(cacheKey, JSON.stringify({ weekTotalData: json.weekTotalData, weekErrData: json.weekErrData })) } catch { /* ignore */ }
      }
    } catch { /* ignore */ } finally { setYearWeekLoading(false) }
  }
  const [showUnread, setShowUnread] = useState(false)
  const [unreadTickets, setUnreadTickets] = useState<UnreadTicket[]>([])
  const [unreadLoading, setUnreadLoading] = useState(false)
  const [markingIds, setMarkingIds] = useState<Set<number>>(new Set())

  async function fetchUnreadUpdates() {
    setUnreadLoading(true)
    try {
      const params = new URLSearchParams({ limit: '100' })
      // Lọc theo staff của user hiện tại — không hiện thông báo của người khác
      if (staffConfig?.name) params.set('staffName', staffConfig.name)
      const res = await fetch(`/api/ho-tro/mark-read?${params}`)
      const json = await res.json()
      setUnreadTickets(json.tickets ?? [])
    } catch (_e) { /* ignore */ }
    finally { setUnreadLoading(false) }
  }

  // Chỉ load unread khi mở trang — KHÔNG auto-sync CRM nữa (manual per-staff)
  useEffect(() => {
    fetchUnreadUpdates()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Re-fetch ticket list khi thay đổi kỳ lọc — chạy cả lần đầu
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { fetchCRMTickets(1) }, [periodMode, selectedWeekKey, selectedMonthIdx, selectedDay, rangeFrom, rangeTo])

  // Re-fetch stats khi tab Thống kê được mở hoặc kỳ thay đổi
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (activeTab === 'stats' || activeTab === 'team') fetchStatsData() }, [activeTab, periodMode, selectedWeekKey, selectedMonthIdx, selectedDay, rangeFrom, rangeTo])

  // Auto-load weekly trend (26 tuần) khi vào tab stats — dùng cho Chart 1
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (activeTab === 'stats' && !yearWeekStats && !yearWeekLoading) fetchYearWeekStats() }, [activeTab])

  // ── CRM Ticket List (Tab Yêu cầu) ────────────────────────────
  interface CRMTicketRow {
    id: number; code: string; ticket_date: string; cs_update_time: string | null
    company: string | null; contact: string | null; ticket_type: string | null
    content: string | null; reply: string | null; staff_name: string
    speed_tag: string | null; has_unread_update: boolean; direction: string | null
    customer_id: string | null; zone: string | null
  }
  const [crmTickets, setCrmTickets]         = useState<CRMTicketRow[]>([])
  const [crmTicketsLoading, setCrmTicketsLoading] = useState(false)
  const [crmTotal, setCrmTotal]             = useState(0)
  const [crmPage, setCrmPage]               = useState(1)
  const [crmStaffFilter, setCrmStaffFilter] = useState('')
  const [crmSearch, setCrmSearch]           = useState('')
  const [crmPendingOnly, setCrmPendingOnly] = useState(false)
  const [hashtagFilter, setHashtagFilter]     = useState('')
  const [expandedTicket, setExpandedTicket] = useState<number | null>(null)
  const CRM_PAGE_SIZE = 50

  function handleFilterByHashtag(tag: string) {
    setActiveTab('tickets')
    setCrmSearch(tag)
    fetchCRMTickets(1, crmStaffFilter, tag, crmPendingOnly)
  }

  async function fetchCRMTickets(page = 1, staffF = crmStaffFilter, searchF = crmSearch, pendingF = crmPendingOnly) {
    setCrmTicketsLoading(true)
    try {
      const dateRange = getTicketDateRange()
      const p = new URLSearchParams({
        page: String(page), limit: String(CRM_PAGE_SIZE),
        sortBy: 'cs_update_time', crmOnly: 'true',
      })
      if (staffF)        p.set('staffName', staffF)
      if (searchF)       p.set('search', searchF)
      if (pendingF)      p.set('pendingOnly', 'true')
      if (dateRange) {
        p.set('dateFrom', dateRange.dateFrom)
        p.set('dateTo',   dateRange.dateTo)
      }
      const res  = await fetch(`/api/ho-tro/tickets?${p}`)
      const json = await res.json()
      setCrmTickets(json.tickets ?? [])
      setCrmTotal(json.total ?? 0)
      setCrmPage(page)
    } catch (_e) { /* ignore */ }
    finally { setCrmTicketsLoading(false) }
  }

  // ── Stats from CRM ──
  const [statsTickets, setStatsTickets] = useState<CRMTicketRow[]>([])
  const [statsLoading, setStatsLoading] = useState(false)
  const [statsError, setStatsError]     = useState<string | null>(null)

  async function fetchStatsData() {
    setStatsLoading(true)
    setStatsError(null)
    try {
      const dateRange = getTicketDateRange()

      // Supabase max-rows=1000 khiến offset pagination không hoạt động với page>1.
      // Giải pháp: chia nhỏ range thành từng chunk 5 ngày, fetch song song.
      function buildChunks(from: string, to: string, chunkDays = 5) {
        const chunks: { from: string; to: string }[] = []
        const end = new Date(to)
        const cur = new Date(from)
        while (cur <= end) {
          const chunkFrom = cur.toISOString().slice(0, 10)
          const chunkEnd  = new Date(cur)
          chunkEnd.setDate(chunkEnd.getDate() + chunkDays - 1)
          const chunkTo = (chunkEnd > end ? end : chunkEnd).toISOString().slice(0, 10)
          chunks.push({ from: chunkFrom, to: chunkTo })
          cur.setDate(cur.getDate() + chunkDays)
        }
        return chunks
      }

      let all: CRMTicketRow[] = []

      if (!dateRange) {
        // Không có filter date → fetch 1 lần (danh sách hẹn ngắn)
        const res  = await fetch('/api/ho-tro/tickets?limit=1000&page=1&crmOnly=true&sortBy=ticket_date')
        const json = await res.json()
        all = json.tickets ?? []
      } else {
        // Chia range thành chunk 5 ngày, fetch song song để vượt giới hạn 1000 rows
        const chunks = buildChunks(dateRange.dateFrom, dateRange.dateTo, 5)
        const results = await Promise.all(
          chunks.map(async chunk => {
            const p = new URLSearchParams({
              limit: '1000', page: '1',
              crmOnly: 'true', sortBy: 'ticket_date',
              dateFrom: chunk.from, dateTo: chunk.to,
            })
            const res  = await fetch(`/api/ho-tro/tickets?${p}`)
            const json = await res.json()
            return (json.tickets ?? []) as CRMTicketRow[]
          })
        )
        all = results.flat()
      }

      setStatsTickets(all)
    } catch (e) {
      setStatsError(String(e))
    } finally { setStatsLoading(false) }
  }

  // Helpers
  function fmtDate(iso: string | null) {
    if (!iso) return ''
    const d = new Date(iso)
    return `${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`
  }
  const STAFF_COLORS: Record<string, string> = {
    Kane: 'bg-blue-100 text-blue-700', Stefan: 'bg-purple-100 text-purple-700',
    Shiro: 'bg-teal-100 text-teal-700', Irene: 'bg-pink-100 text-pink-700',
    Blue: 'bg-indigo-100 text-indigo-700',
  }
  const SPEED_LABELS: Record<string, string> = {
    fast: '⚡ Nhanh', normal: '• Thường', low: '↓ Thấp',
    hen: '📅 Hẹn', mai_bao_lai: '🔁 Mai báo lại',
  }
  const SPEED_COLORS: Record<string, string> = {
    fast: 'bg-green-100 text-green-700', normal: 'bg-gray-100 text-gray-600',
    low: 'bg-gray-100 text-gray-500', hen: 'bg-purple-100 text-purple-700',
    mai_bao_lai: 'bg-pink-100 text-pink-700',
  }

  async function markAsRead(ids: number[]) {
    setMarkingIds(prev => new Set([...Array.from(prev), ...ids]))
    try {
      await fetch('/api/ho-tro/mark-read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
      })
      setUnreadTickets(prev => prev.filter(t => !ids.includes(t.id)))
    } catch (_e) { /* ignore */ }
    finally {
      setMarkingIds(prev => {
        const next = new Set(prev)
        ids.forEach(id => next.delete(id))
        return next
      })
    }
  }

  // Format fetched_at thành "HH:mm DD/MM"
  function fmtFetchedAt(iso: string | null): string {
    if (!iso) return ''
    const d = new Date(iso)
    const hh = String(d.getHours()).padStart(2, '0')
    const mm = String(d.getMinutes()).padStart(2, '0')
    const dd = String(d.getDate()).padStart(2, '0')
    const mo = String(d.getMonth() + 1).padStart(2, '0')
    return `${hh}:${mm} ${dd}/${mo}`
  }

  async function handleLogout() {
    const supabase = createSupabaseBrowserClient()
    await supabase.auth.signOut()
    window.location.href = '/login'
  }

  const [showStaffPending, setShowStaffPending] = useState(false)
  const [staffPendingTickets, setStaffPendingTickets] = useState<Record<string, unknown>[]>([])
  const [staffPendingLoading, setStaffPendingLoading] = useState(false)

  async function fetchStaffPending(staffName: string | undefined) {
    setStaffPendingLoading(true)
    try {
      const params = new URLSearchParams({ pendingOnly: 'true', month: String(selectedMonth.month), year: String(selectedMonth.yearShort), limit: '200' })
      if (staffName) params.set('staffName', staffName)
      const res = await fetch(`/api/ho-tro/tickets?${params}`)
      const json = await res.json()
      setStaffPendingTickets(json.tickets ?? [])
    } catch (_e) { /* ignore */ }
    finally { setStaffPendingLoading(false) }
  }

  // Individual view aggregates
  const dataRows       = filterByWeek(records).filter(r => r.total_requests > 0)
  const totalRequests  = dataRows.reduce((s, r) => s + r.total_requests, 0)
  const totalDays      = dataRows.length
  const avgTime        = totalDays ? Math.round(dataRows.reduce((s, r) => s + r.avg_time, 0) / totalDays) : 0
  const totalFast      = dataRows.reduce((s, r) => s + (r.resolution['Fast'] ?? 0), 0)
  const totalPending   = dataRows.reduce((s, r) => s + (r.resolution['Hen'] ?? 0) + (r.resolution['Mai bao lai'] ?? 0), 0)
  const deviceSum      = sumObj(dataRows, 'devices')
  const locationSum    = sumObj(dataRows, 'locations')
  const channelSumRaw  = sumObj(dataRows, 'channels')
  const errorSum       = sumObj(dataRows, 'errors')
  const resolveRate    = pct(totalFast, totalRequests)
  // "Trợ lý" = requests without #zalo or #hotline hashtag
  const channelSum = {
    'Trợ lý':  Math.max(0, totalRequests - (channelSumRaw['Zalo'] ?? 0) - (channelSumRaw['Hotline'] ?? 0)),
    'Zalo':    channelSumRaw['Zalo'] ?? 0,
    'Hotline': channelSumRaw['Hotline'] ?? 0,
  }

  const viewingStaff = isAdmin
    ? allStaff.find(s => s.sheetId === selectedSheetId) ?? null
    : staffConfig

  return (
    <div className="flex flex-col min-h-screen">
      {/* ── Header ── */}
      <header className="bg-white border-b border-gray-200 shadow-sm sticky top-14 md:top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <a href="/kho" className="text-sm text-gray-500 hover:text-blue-600 px-3 py-1.5 rounded-lg hover:bg-blue-50 transition">
              &larr; Kho
            </a>
            <span className="text-gray-200">|</span>
            <div className="flex items-center gap-2">
              <div className="w-9 h-9 bg-teal-600 rounded-xl flex items-center justify-center text-lg">📋</div>
              <div>
                <h1 className="text-lg font-bold text-gray-900 leading-none">{t.hoTro.title}</h1>
                <p className="text-xs text-gray-400">{userEmail}</p>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {/* Period mode toggle */}
            <div className="flex rounded-lg border border-gray-200 overflow-hidden text-xs">
              {([
                { key: 'ngay',   label: t.common.day    },
                { key: 'tuan',   label: t.common.week   },
                { key: 'thang',  label: t.common.month  },
                { key: 'khoang', label: t.common.range  },
              ] as const).map(({ key, label }) => (
                <button
                  key={key}
                  onClick={() => setPeriodMode(key)}
                  className={`px-3 py-2 font-medium transition ${periodMode === key ? 'bg-teal-600 text-white' : 'text-gray-600 hover:bg-gray-100'}`}
                >{label}</button>
              ))}
            </div>

            {/* Day picker (ngày mode) */}
            {periodMode === 'ngay' && (
              <input
                type="date"
                value={selectedDay}
                onChange={e => setSelectedDay(e.target.value)}
                className="border border-gray-300 rounded-lg px-3 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            )}

            {/* Month selector (tháng mode) */}
            {periodMode === 'thang' && (
              <select
                value={selectedMonthIdx}
                onChange={e => setSelectedMonthIdx(Number(e.target.value))}
                className="border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
              >
                {MONTHS.map((m, i) => (
                  <option key={i} value={i}>{m.label}</option>
                ))}
              </select>
            )}

            {/* Week navigator (tuần mode) */}
            {periodMode === 'tuan' && (
              <div className="flex items-center gap-1">
                <button
                  onClick={() => navWeek(-1)}
                  disabled={!selectedWeekKey || allWeekKeys.indexOf(selectedWeekKey) <= 0}
                  className="w-7 h-7 flex items-center justify-center rounded border border-gray-300 text-gray-600 hover:bg-gray-100 disabled:opacity-30 text-sm"
                >‹</button>
                <span className="text-sm font-semibold text-gray-800 min-w-[110px] text-center">
                  {selectedWeekKey ? isoWeekBounds(selectedWeekKey).label : '—'}
                </span>
                <button
                  onClick={() => navWeek(1)}
                  disabled={!selectedWeekKey || allWeekKeys.indexOf(selectedWeekKey) >= allWeekKeys.length - 1}
                  className="w-7 h-7 flex items-center justify-center rounded border border-gray-300 text-gray-600 hover:bg-gray-100 disabled:opacity-30 text-sm"
                >›</button>
              </div>
            )}

            {/* Custom date range (khoảng mode) */}
            {periodMode === 'khoang' && (
              <div className="flex items-center gap-1.5">
                <input
                  type="date"
                  value={rangeFrom}
                  max={rangeTo}
                  onChange={e => setRangeFrom(e.target.value)}
                  className="border border-gray-300 rounded-lg px-2 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
                <span className="text-xs text-gray-400">→</span>
                <input
                  type="date"
                  value={rangeTo}
                  min={rangeFrom}
                  onChange={e => setRangeTo(e.target.value)}
                  className="border border-gray-300 rounded-lg px-2 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>
            )}
            {/* Sync buttons + notifications (ẩn với tài khoản chỉ đọc) */}
            <div className="flex items-center gap-1.5 flex-wrap">
              {crmResult && (
                <span className="text-[10px] text-gray-500 whitespace-nowrap max-w-[180px] truncate" title={crmResult}>
                  {crmResult}
                </span>
              )}
              {unreadTickets.length > 0 && (
                <button
                  onClick={() => setShowUnread(true)}
                  className="relative px-2.5 py-2 text-sm text-orange-600 hover:text-orange-800 hover:bg-orange-50 rounded-lg border border-orange-200 transition whitespace-nowrap"
                  title="Xem các yêu cầu có cập nhật mới từ CRM"
                >
                  🔔 {unreadTickets.length}
                </button>
              )}

              {/* Per-staff sync buttons — chỉ hiện với tài khoản có quyền write */}
              {canWrite && (isAdmin ? (
                <>
                  {([
                    { name: 'Kane',   cls: 'border-blue-200   text-blue-600   hover:bg-blue-50'   },
                    { name: 'Stefan', cls: 'border-purple-200 text-purple-600 hover:bg-purple-50' },
                    { name: 'Shiro',  cls: 'border-teal-200   text-teal-600   hover:bg-teal-50'   },
                    { name: 'Irene',  cls: 'border-pink-200   text-pink-600   hover:bg-pink-50'   },
                    { name: 'Blue',   cls: 'border-orange-200 text-orange-600 hover:bg-orange-50' },
                  ] as const).map(({ name, cls }) => (
                    <button
                      key={name}
                      onClick={() => handleSyncStaff(name)}
                      disabled={isSyncingStaff(name)}
                      title={`Sync dữ liệu CRM của ${name}`}
                      className={`px-2.5 py-2 text-xs font-medium rounded-lg border transition disabled:opacity-40 whitespace-nowrap ${cls}`}
                    >
                      {isSyncingStaff(name) ? '⏳' : '🔄'} {name}
                    </button>
                  ))}
                  <button
                    onClick={handleSyncAll}
                    disabled={crmSyncing}
                    title="Sync toàn bộ lịch sử CRM từ 2024 (chạy lâu ~3-5 phút)"
                    className="px-2.5 py-2 text-xs font-medium rounded-lg border border-gray-300 text-gray-500 hover:bg-gray-50 transition disabled:opacity-40 whitespace-nowrap"
                  >
                    {isSyncingStaff('__all__') ? '⏳' : '📦'} All
                  </button>
                  <button
                    onClick={handleSyncRecent}
                    disabled={crmSyncing}
                    title="Sync GetCustService 6 ngày gần nhất — chỉ lấy ticket có #hardware"
                    className="px-2.5 py-2 text-xs font-medium rounded-lg border border-green-300 text-green-700 hover:bg-green-50 transition disabled:opacity-40 whitespace-nowrap"
                  >
                    {isSyncingStaff('__recent__') ? '⏳' : '🕐'} 6 ngày
                  </button>
                  <button
                    onClick={handleSyncAiCRM}
                    disabled={crmSyncing}
                    title="Sync AiCRM 7 ngày — 1 lần lấy tất cả nhân viên, filter #hardware"
                    className="px-2.5 py-2 text-xs font-medium rounded-lg border border-purple-300 text-purple-700 hover:bg-purple-50 transition disabled:opacity-40 whitespace-nowrap"
                  >
                    {isSyncingStaff('__aicrm__') ? '⏳' : '🤖'} AiCRM
                  </button>
                </>
              ) : (
                <button
                  onClick={handleSyncAiCRM}
                  disabled={crmSyncing}
                  title="Sync AiCRM 7 ngày — tất cả nhân viên, filter #hardware"
                  className="px-2.5 py-2 text-sm text-purple-600 hover:text-purple-800 hover:bg-purple-50 rounded-lg border border-purple-200 transition disabled:opacity-40 whitespace-nowrap"
                >
                  {isSyncingStaff('__aicrm__') ? '⏳' : '🤖'} Sync AiCRM
                </button>
              ))}
            </div>

            {/* Nhập liệu thủ công đã bỏ — dữ liệu lấy từ CRM */}
            {isAdmin && (
              <a href="/admin/users" className="flex items-center gap-1.5 px-3 py-2 text-sm border border-orange-300 text-orange-700 bg-orange-50 hover:bg-orange-100 rounded-xl transition">
                Admin
              </a>
            )}
            <button
              onClick={handleLogout}
              className="px-3 py-2 text-sm text-gray-500 hover:text-red-600 hover:bg-red-50 rounded-xl transition"
              title="Đăng xuất"
            >
              🚪
            </button>
          </div>
        </div>
      </header>

      {/* ── Main tabs ── */}
      <div className="bg-white border-b border-gray-200">
        <div className="max-w-7xl mx-auto px-4">
          <div className="flex gap-1 py-2 overflow-x-auto scrollbar-hide">
            {[
              { key: 'tickets', label: `📋 ${t.hoTro.tabRequests}` },
              { key: 'stats',   label: `📊 ${t.hoTro.tabStats}` },
              ...(isAdmin ? [{ key: 'team', label: '👥 Thống kê nhóm' }] : []),
              { key: 'jira',    label: `🐛 ${t.jira.title}` },
              { key: 'hashtag', label: `🏷️ ${t.hoTro.tabHashtag}` },
              { key: 'carlist', label: '🚗 DS Xe' },
            ].map(({ key, label }) => (
              <button
                key={key}
                onClick={() => setActiveTab(key as 'tickets' | 'stats' | 'team' | 'jira' | 'hashtag' | 'carlist')}
                className={`px-4 py-2 rounded-lg text-sm font-medium whitespace-nowrap transition ${
                  activeTab === key
                    ? key === 'tickets' ? 'bg-blue-600 text-white'
                    : key === 'stats'   ? 'bg-gray-800 text-white'
                    : key === 'team'    ? 'bg-indigo-600 text-white'
                    : key === 'jira'    ? 'bg-red-600 text-white'
                    : key === 'carlist' ? 'bg-orange-500 text-white'
                    :                    'bg-teal-600 text-white'
                    : 'text-gray-600 hover:bg-gray-100'
                }`}
              >
                {label}
                {key === 'tickets' && unreadTickets.length > 0 && (
                  <span className="ml-1.5 bg-orange-500 text-white text-[10px] px-1.5 py-0.5 rounded-full">
                    {unreadTickets.length}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* ── Content ── */}
      <div className="flex-1 max-w-7xl mx-auto w-full px-4 py-6">

        {/* ── Tab: Jira Bugs ── */}
        {activeTab === 'carlist' ? (
          <CarListTab />

        ) : activeTab === 'hashtag' ? (
          <HashtagTab isAdmin={isAdmin} onFilterByHashtag={handleFilterByHashtag} />

        ) : activeTab === 'jira' ? (
          <JiraBugsTab />

        ) : activeTab === 'tickets' ? (
          /* ── Tab: Yêu cầu (CRM) ── */
          <div>
            {/* Toolbar */}
            <div className="flex flex-wrap items-center gap-2 mb-4">
                {isAdmin && (
                <select
                  value={crmStaffFilter}
                  onChange={e => { setCrmStaffFilter(e.target.value); fetchCRMTickets(1, e.target.value, crmSearch, crmPendingOnly) }}
                  className="text-sm border border-gray-200 rounded-lg px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-blue-300"
                >
                  <option value="">Tất cả nhân viên</option>
                  {['Kane','Stefan','Shiro','Irene','Blue'].map(n => (
                    <option key={n} value={n}>{n}</option>
                  ))}
                </select>
              )}
              <input
                type="text"
                placeholder="Tìm kiếm..."
                value={crmSearch}
                onChange={e => setCrmSearch(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') fetchCRMTickets(1, crmStaffFilter, crmSearch, crmPendingOnly) }}
                className="text-sm border border-gray-200 rounded-lg px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-blue-300 w-48"
              />
              <label className="flex items-center gap-1.5 text-sm text-gray-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={crmPendingOnly}
                  onChange={e => { setCrmPendingOnly(e.target.checked); fetchCRMTickets(1, crmStaffFilter, crmSearch, e.target.checked) }}
                  className="rounded"
                />
                Cần theo dõi
              </label>
              <button
                onClick={() => fetchCRMTickets(1, crmStaffFilter, crmSearch, crmPendingOnly)}
                className="text-sm text-blue-500 hover:text-blue-700 px-3 py-2 border border-gray-200 rounded-lg hover:bg-blue-50 transition"
              >
                🔍 Tìm
              </button>
              {isAdmin && (
                <div className="flex items-center gap-1.5 ml-auto">
                  {backfillResult && (
                    <span className="text-[10px] text-gray-400 whitespace-nowrap max-w-[220px] truncate" title={backfillResult}>
                      {backfillResult}
                    </span>
                  )}
                  <button
                    onClick={handleBackfill}
                    disabled={backfilling}
                    title="Cập nhật speed_tag (hẹn/mai báo lại) còn thiếu từ dữ liệu memo đã có"
                    className="text-xs px-2.5 py-1.5 border border-gray-200 text-gray-500 hover:text-teal-600 hover:border-teal-300 hover:bg-teal-50 rounded-lg transition disabled:opacity-40 whitespace-nowrap"
                  >
                    {backfilling ? '⏳' : '🔧'} Bổ sung còn thiếu
                  </button>
                </div>
              )}
              {!isAdmin && (
                <span className="ml-auto text-xs text-gray-400">
                  {crmTotal > 0 && `${crmTotal} yêu cầu`}
                </span>
              )}
            </div>

            {/* Ticket list */}
            {crmTicketsLoading ? (
              <div className="flex justify-center py-20">
                <div className="w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
              </div>
            ) : crmTickets.length === 0 ? (
              <div className="text-center py-20 text-gray-400">
                <div className="text-5xl mb-4">📭</div>
                <p className="text-lg font-medium text-gray-500">Chưa có yêu cầu nào</p>
                <p className="text-sm mt-1">Nhấn &ldquo;Đồng bộ&rdquo; để tải dữ liệu từ CRM</p>
              </div>
            ) : (
              <div className="space-y-2">
                {crmTickets.map(t => (
                  <div
                    key={t.id}
                    className={`bg-white border rounded-xl overflow-hidden transition-all ${
                      t.has_unread_update ? 'border-orange-200 shadow-sm shadow-orange-100' : 'border-gray-200'
                    }`}
                  >
                    {/* Card header — always visible */}
                    <button
                      className="w-full text-left px-4 py-3 flex items-center gap-3 hover:bg-gray-50 transition"
                      onClick={() => setExpandedTicket(expandedTicket === t.id ? null : t.id)}
                    >
                      {t.has_unread_update && (
                        <span className="w-2 h-2 rounded-full bg-orange-400 shrink-0" title="Có cập nhật mới" />
                      )}
                      <span className="font-mono text-xs bg-gray-100 text-gray-600 px-2 py-0.5 rounded shrink-0">
                        {t.customer_id ?? '—'}
                      </span>
                      {isAdmin && (
                        <span className={`text-xs px-2 py-0.5 rounded font-medium shrink-0 ${STAFF_COLORS[t.staff_name] ?? 'bg-gray-100 text-gray-600'}`}>
                          {t.staff_name}
                        </span>
                      )}
                      {t.speed_tag && (
                        <span className={`text-xs px-2 py-0.5 rounded shrink-0 ${SPEED_COLORS[t.speed_tag] ?? 'bg-gray-100 text-gray-500'}`}>
                          {SPEED_LABELS[t.speed_tag] ?? t.speed_tag}
                        </span>
                      )}
                      <span className="text-sm font-medium text-gray-800 truncate flex-1">
                        {t.company || 'KH không rõ'}
                      </span>
                      <span className="text-xs text-gray-400 shrink-0">
                        {t.cs_update_time ? fmtDate(t.cs_update_time) : t.ticket_date}
                      </span>
                      <span className="text-gray-400 text-xs shrink-0">{expandedTicket === t.id ? '▲' : '▼'}</span>
                    </button>

                    {/* Expanded detail */}
                    {expandedTicket === t.id && (
                      <div className="px-4 pb-4 border-t border-gray-100 pt-3 text-sm space-y-2">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-xs text-gray-500">
                          {t.ticket_type && <div><span className="font-medium">Loại:</span> {t.ticket_type}</div>}
                          {t.contact     && <div><span className="font-medium">Liên hệ:</span> {t.contact}</div>}
                          {t.direction   && <div><span className="font-medium">Chiều:</span> {t.direction}</div>}
                          <div><span className="font-medium">Ngày tạo:</span> {t.ticket_date}</div>
                        </div>
                        {!!t.content && (
                          <div>
                            <p className="text-xs text-gray-400 mb-1 font-medium">Nội dung:</p>
                            <p className="text-sm text-gray-700 whitespace-pre-wrap bg-gray-50 rounded-lg p-3">{t.content}</p>
                          </div>
                        )}
                        {!!t.reply && (
                          <div>
                            <p className="text-xs text-gray-400 mb-1 font-medium">Memo / Reply:</p>
                            <p className="text-sm text-gray-600 italic whitespace-pre-wrap bg-blue-50 rounded-lg p-3">{t.reply}</p>
                          </div>
                        )}
                        {t.has_unread_update && (
                          <div className="flex items-center justify-between pt-1">
                            <span className="text-xs text-orange-500">
                              🔔 Có cập nhật mới · {t.cs_update_time ? new Date(t.cs_update_time).toLocaleString('vi-VN') : ''}
                            </span>
                            <button
                              onClick={() => markAsRead([t.id]).then(() => fetchCRMTickets(crmPage))}
                              className="text-xs px-3 py-1 bg-orange-50 border border-orange-200 text-orange-600 rounded-lg hover:bg-orange-100 transition"
                            >
                              ✓ Đã đọc
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Pagination */}
            {crmTotal > CRM_PAGE_SIZE && (
              <div className="flex items-center justify-center gap-2 mt-6">
                <button
                  onClick={() => fetchCRMTickets(crmPage - 1)}
                  disabled={crmPage <= 1 || crmTicketsLoading}
                  className="px-3 py-1.5 text-sm border rounded-lg disabled:opacity-40 hover:bg-gray-50"
                >‹</button>
                <span className="text-sm text-gray-600">
                  Trang {crmPage} / {Math.ceil(crmTotal / CRM_PAGE_SIZE)}
                </span>
                <button
                  onClick={() => fetchCRMTickets(crmPage + 1)}
                  disabled={crmPage >= Math.ceil(crmTotal / CRM_PAGE_SIZE) || crmTicketsLoading}
                  className="px-3 py-1.5 text-sm border rounded-lg disabled:opacity-40 hover:bg-gray-50"
                >›</button>
              </div>
            )}
          </div>

        ) : activeTab === 'team' ? (
          /* ── Tab: Thống kê nhóm — tổng hợp toàn team ── */
          (() => {
            const tickets = statsTickets
            const dateRange = getTicketDateRange()

            type StaffStat = {
              name: string; total: number; fast: number; normal: number; low: number
              hen: number; maiBoLai: number
            }
            const staffMap: Record<string, StaffStat> = {}
            for (const tk of tickets) {
              const name = tk.staff_name || 'Không rõ'
              if (!staffMap[name]) staffMap[name] = { name, total: 0, fast: 0, normal: 0, low: 0, hen: 0, maiBoLai: 0 }
              const s = staffMap[name]
              s.total++
              const speed = tk.speed_tag ?? ''
              if (speed === 'fast') s.fast++
              else if (speed === 'low') s.low++
              else s.normal++
              const reply = (tk.reply ?? '').toLowerCase()
              const content2 = (tk.content ?? '').toLowerCase()
              if (reply.includes('hẹn') || content2.includes('hẹn')) s.hen++
              if (reply.includes('mai báo lại') || reply.includes('mai bao lai')) s.maiBoLai++
            }
            const staffList = Object.values(staffMap).sort((a, b) => b.total - a.total)
            const grandTotal = staffList.reduce((s, x) => s + x.total, 0)
            const grandFast  = staffList.reduce((s, x) => s + x.fast,  0)
            const grandHen   = staffList.reduce((s, x) => s + x.hen,   0)
            const grandMai   = staffList.reduce((s, x) => s + x.maiBoLai, 0)
            const COLORS = ['#6366f1','#22d3ee','#f59e0b','#10b981','#f43f5e','#a78bfa','#34d399','#fb923c']

            return (
              <div>
                {/* Period picker */}
                <div className="flex flex-wrap items-center gap-2 mb-5">
                  {(['tuan','thang','ngay','khoang'] as const).map(m => (
                    <button key={m} onClick={() => setPeriodMode(m)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${periodMode === m ? 'bg-indigo-600 text-white' : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'}`}>
                      {m === 'tuan' ? '📅 Tuần' : m === 'thang' ? '🗓️ Tháng' : m === 'ngay' ? '📆 Ngày' : '📊 Khoảng'}
                    </button>
                  ))}
                  {periodMode === 'tuan' && (
                    <div className="flex items-center gap-1">
                      <button onClick={() => navWeek(-1)} className="px-2 py-1 rounded border text-xs">‹</button>
                      <span className="text-xs text-gray-600 px-2">{selectedWeekKey ? isoWeekBounds(selectedWeekKey).label : '—'}</span>
                      <button onClick={() => navWeek(1)} className="px-2 py-1 rounded border text-xs">›</button>
                    </div>
                  )}
                  {periodMode === 'thang' && (
                    <select value={selectedMonthIdx} onChange={e => setSelectedMonthIdx(Number(e.target.value))}
                      className="text-xs border border-gray-200 rounded-lg px-2 py-1.5 bg-white">
                      {MONTHS.map((m, i) => <option key={i} value={i}>{m.label}</option>)}
                    </select>
                  )}
                  {periodMode === 'ngay' && (
                    <input type="date" value={selectedDay} onChange={e => setSelectedDay(e.target.value)}
                      className="text-xs border border-gray-200 rounded-lg px-2 py-1.5 bg-white" />
                  )}
                  {periodMode === 'khoang' && (
                    <div className="flex items-center gap-1">
                      <input type="date" value={rangeFrom} onChange={e => setRangeFrom(e.target.value)}
                        className="text-xs border border-gray-200 rounded-lg px-2 py-1.5 bg-white" />
                      <span className="text-xs text-gray-400">→</span>
                      <input type="date" value={rangeTo} onChange={e => setRangeTo(e.target.value)}
                        className="text-xs border border-gray-200 rounded-lg px-2 py-1.5 bg-white" />
                    </div>
                  )}
                  <button onClick={fetchStatsData} disabled={statsLoading}
                    className="ml-auto px-3 py-1.5 bg-indigo-50 border border-indigo-200 text-indigo-700 rounded-lg text-xs hover:bg-indigo-100 transition disabled:opacity-50">
                    {statsLoading ? '⏳ Đang tải...' : '🔄 Làm mới'}
                  </button>
                </div>

                {statsLoading ? (
                  <div className="text-center py-16 text-gray-400">⏳ Đang tải dữ liệu nhóm...</div>
                ) : statsError ? (
                  <div className="text-center py-16">
                    <p className="text-red-500 text-sm font-medium mb-1">⚠️ Lỗi tải dữ liệu</p>
                    <p className="text-xs text-gray-400 mb-3">{statsError}</p>
                    <button onClick={fetchStatsData}
                      className="text-xs px-3 py-1.5 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700">
                      Thử lại
                    </button>
                  </div>
                ) : grandTotal === 0 ? (
                  <div className="text-center py-16 text-gray-400">
                    <p className="text-base mb-1">Chưa có dữ liệu cho kỳ này</p>
                    {dateRange && <p className="text-xs mb-3">{dateRange.dateFrom} → {dateRange.dateTo}</p>}
                    {periodMode === 'tuan' && (
                      <div className="flex flex-col items-center gap-2">
                        <p className="text-xs text-gray-300">Tuần mới bắt đầu hoặc chưa đồng bộ CRM?</p>
                        <button
                          onClick={() => { const idx = allWeekKeys.indexOf(selectedWeekKey ?? ''); if (idx > 0) setSelectedWeekKey(allWeekKeys[idx - 1]) }}
                          disabled={allWeekKeys.indexOf(selectedWeekKey ?? '') <= 0}
                          className="text-xs px-3 py-1.5 bg-white border border-gray-200 text-gray-600 rounded-lg hover:bg-gray-50 disabled:opacity-40">
                          ‹ Xem tuần trước
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                    {/* KPI cards */}
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
                      <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                        <p className="text-xs text-gray-500 mb-1">📞 Tổng yêu cầu</p>
                        <p className="text-2xl font-bold text-gray-800">{grandTotal}</p>
                        <p className="text-xs text-gray-400">{staffList.length} nhân viên</p>
                      </div>
                      <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                        <p className="text-xs text-gray-500 mb-1">⚡ Xử lý nhanh (#f)</p>
                        <p className="text-2xl font-bold text-green-600">{grandTotal > 0 ? Math.round(grandFast * 100 / grandTotal) : 0}%</p>
                        <p className="text-xs text-gray-400">{grandFast} yêu cầu</p>
                      </div>
                      <div className="bg-orange-50 border border-orange-200 rounded-xl shadow-sm p-4 cursor-pointer hover:shadow-md transition-shadow"
                        onClick={() => { setGroupPendingFilter('hen'); setShowGroupPending(true) }}>
                        <p className="text-xs text-gray-500 mb-1">📅 Hẹn lại</p>
                        <p className="text-2xl font-bold text-orange-500">{grandHen}</p>
                        <p className="text-xs text-gray-400">{grandTotal > 0 ? Math.round(grandHen * 100 / grandTotal) : 0}% tổng</p>
                        <p className="text-xs text-orange-400 mt-1">Bấm để xem chi tiết</p>
                      </div>
                      <div className="bg-pink-50 border border-pink-200 rounded-xl shadow-sm p-4 cursor-pointer hover:shadow-md transition-shadow"
                        onClick={() => { setGroupPendingFilter('mai_bao_lai'); setShowGroupPending(true) }}>
                        <p className="text-xs text-gray-500 mb-1">🔁 Mai báo lại</p>
                        <p className="text-2xl font-bold text-pink-500">{grandMai}</p>
                        <p className="text-xs text-gray-400">{grandTotal > 0 ? Math.round(grandMai * 100 / grandTotal) : 0}% tổng</p>
                        <p className="text-xs text-pink-400 mt-1">Bấm để xem chi tiết</p>
                      </div>
                    </div>

                    {/* Bar chart so sánh */}
                    <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-5 mb-5">
                      <h3 className="text-sm font-semibold text-gray-700 mb-4">📊 So sánh nhân viên</h3>
                      <div className="space-y-3">
                        {staffList.map((s, i) => {
                          const pct     = grandTotal > 0 ? Math.round(s.total * 100 / grandTotal) : 0
                          const fastPct = s.total > 0 ? Math.round(s.fast * 100 / s.total) : 0
                          return (
                            <div key={s.name}>
                              <div className="flex items-center justify-between text-xs mb-1">
                                <span className="font-medium" style={{ color: COLORS[i % COLORS.length] }}>● {s.name}</span>
                                <span className="text-gray-500">{s.total} YC &nbsp;|&nbsp; ⚡ {fastPct}% nhanh</span>
                              </div>
                              <div className="h-5 bg-gray-100 rounded-full overflow-hidden">
                                <div className="h-full rounded-full transition-all"
                                  style={{ width: `${pct}%`, backgroundColor: COLORS[i % COLORS.length], minWidth: s.total > 0 ? '2px' : '0' }} />
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    </div>

                    {/* Bảng chi tiết */}
                    <div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden">
                      <div className="px-5 py-3 border-b border-gray-100">
                        <h3 className="text-sm font-semibold text-gray-700">📋 Chi tiết từng nhân viên</h3>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="bg-gray-50 text-xs text-gray-500">
                              <th className="text-left px-4 py-2.5">Nhân viên</th>
                              <th className="text-center px-3 py-2.5">Tổng</th>
                              <th className="text-center px-3 py-2.5 text-green-600">⚡ Nhanh</th>
                              <th className="text-center px-3 py-2.5 text-blue-600">• Thường</th>
                              <th className="text-center px-3 py-2.5 text-gray-400">↓ Thấp</th>
                              <th className="text-center px-3 py-2.5 text-orange-500">Hẹn</th>
                              <th className="text-center px-3 py-2.5 text-pink-500">Mai báo lại</th>
                              <th className="text-center px-3 py-2.5 text-indigo-600">% Nhanh</th>
                              <th className="text-center px-3 py-2.5 text-gray-400">% Tổng</th>
                            </tr>
                          </thead>
                          <tbody>
                            {staffList.map((s, i) => {
                              const fastPct  = s.total > 0 ? Math.round(s.fast * 100 / s.total) : 0
                              const sharePct = grandTotal > 0 ? Math.round(s.total * 100 / grandTotal) : 0
                              return (
                                <tr key={s.name} className={i % 2 === 0 ? 'bg-white' : 'bg-gray-50/50'}>
                                  <td className="px-4 py-2.5 font-medium" style={{ color: COLORS[i % COLORS.length] }}>● {s.name}</td>
                                  <td className="text-center px-3 py-2.5 font-bold text-gray-800">{s.total}</td>
                                  <td className="text-center px-3 py-2.5 text-green-600">{s.fast}</td>
                                  <td className="text-center px-3 py-2.5 text-blue-600">{s.normal}</td>
                                  <td className="text-center px-3 py-2.5 text-gray-400">{s.low}</td>
                                  <td className="text-center px-3 py-2.5 text-orange-500">{s.hen}</td>
                                  <td className="text-center px-3 py-2.5 text-pink-500">{s.maiBoLai}</td>
                                  <td className="text-center px-3 py-2.5">
                                    <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-semibold ${
                                      fastPct >= 80 ? 'bg-green-100 text-green-700' :
                                      fastPct >= 60 ? 'bg-yellow-100 text-yellow-700' :
                                      'bg-red-100 text-red-600'
                                    }`}>{fastPct}%</span>
                                  </td>
                                  <td className="text-center px-3 py-2.5 text-gray-400 text-xs">{sharePct}%</td>
                                </tr>
                              )
                            })}
                            <tr className="bg-indigo-50 border-t-2 border-indigo-100 font-bold">
                              <td className="px-4 py-2.5 text-indigo-700">Tổng cộng</td>
                              <td className="text-center px-3 py-2.5 text-indigo-700">{grandTotal}</td>
                              <td className="text-center px-3 py-2.5 text-green-600">{grandFast}</td>
                              <td className="text-center px-3 py-2.5 text-blue-600">{staffList.reduce((s,x)=>s+x.normal,0)}</td>
                              <td className="text-center px-3 py-2.5 text-gray-400">{staffList.reduce((s,x)=>s+x.low,0)}</td>
                              <td className="text-center px-3 py-2.5 text-orange-500">{grandHen}</td>
                              <td className="text-center px-3 py-2.5 text-pink-500">{grandMai}</td>
                              <td className="text-center px-3 py-2.5">
                                <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-semibold ${
                                  grandTotal > 0 && Math.round(grandFast*100/grandTotal) >= 80 ? 'bg-green-100 text-green-700' :
                                  grandTotal > 0 && Math.round(grandFast*100/grandTotal) >= 60 ? 'bg-yellow-100 text-yellow-700' :
                                  'bg-red-100 text-red-600'
                                }`}>{grandTotal > 0 ? Math.round(grandFast * 100 / grandTotal) : 0}%</span>
                              </td>
                              <td className="text-center px-3 py-2.5 text-indigo-400 text-xs">100%</td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )
          })()

        ) : /* activeTab === 'stats' */ (
          /* ── Tab: Thống kê — CRM data, UI cũ ── */
          (() => {
            // ── Tổng hợp CRM tickets thành daily records giả ──
            // Group theo ngày để dùng lại UI bảng + biểu đồ cũ
            type CRMDay = {
              date: string; sortKey: string; total: number
              fast: number; normal: number; low: number; hen: number; maiBoLai: number
              byStaff: Record<string, number>; byType: Record<string, number>
              byDevice: Record<string, number>; byError: Record<string, number>
              byLocation: Record<string, number>; byChannel: Record<string, number>
            }

            // ── Parse hashtags từ CS_Memo (reply) ──
            function parseMemoDevice(memo: string): string | null {
              const t = (memo ?? '').toLowerCase()
              if (/#vn88 4gh\b/.test(t))     return 'VN88 4GH'
              if (/#vn88 4g\b/.test(t))      return 'VN88 4G'
              if (/#vn88\b/.test(t))         return 'VN88'
              if (/#go168\b/.test(t))        return 'Go168'
              if (/#gotrack\b/.test(t))      return 'Gotrack'
              if (/#mt99\b/.test(t))         return 'MT99'
              if (/#dvr\b/.test(t))          return 'DVR'
              if (/#bw\b/.test(t))           return 'BW'
              if (/#c43\b/.test(t))          return 'C43'
              if (/#h5\b/.test(t))           return 'H5'
              if (/#soji\b/.test(t))         return 'Soji'
              if (/#fs\b/.test(t))           return 'FS100'
              if (/#fuelsensor\b/.test(t))   return 'FuelSensor'
              if (/#pm\b/.test(t))           return 'PM'
              return null
            }
            function parseMemoErrors(memo: string): string[] {
              const t = (memo ?? '').toLowerCase(); const r: string[] = []
              if (/#nc\b/.test(t))      r.push('No Connect')
              if (/#gsm\b/.test(t))     r.push('GSM')
              if (/#gps\b/.test(t))     r.push('GPS')
              if (/#sd\b/.test(t))      r.push('SD')
              if (/#roaming\b/.test(t)) r.push('Roaming')
              if (/#acc\b/.test(t))     r.push('ACC')
              if (/#rfid\b/.test(t))    r.push('RFID')
              if (/#pw\b/.test(t))      r.push('PW')
              if (/#ss\b/.test(t))      r.push('SS')
              if (/#dms\b/.test(t))     r.push('DMS')
              if (/#adas\b/.test(t))    r.push('ADAS')
              if (/#sp\b/.test(t))      r.push('Support')
              if (/#io\b/.test(t))      r.push('IO')
              return r
            }
            function parseMemoLocation(memo: string): string | null {
              const t = (memo ?? '').toLowerCase()
              if (/#hn\b/.test(t))  return 'Hà Nội'
              if (/#hp\b/.test(t))  return 'Hải Phòng'
              if (/#dn\b/.test(t))  return 'Đà Nẵng'
              if (/#hcm\b/.test(t)) return 'HCM'
              if (/#bd\b/.test(t))  return 'Bình Dương'
              return null
            }
            function parseMemoChannel(memo: string, direction: string | null): string {
              const t = (memo ?? '').toLowerCase()
              const d = (direction ?? '').toLowerCase()
              if (t.includes('zalo') || d.includes('zalo'))           return 'Zalo'
              if (t.includes('hotline') || d.includes('hotline'))     return 'Hotline'
              if (t.includes('ngày nghỉ') || t.includes('ngay nghi')) return 'Ngày nghỉ'
              return 'Trợ lý'  // mặc định: trợ lý ghi lục
            }

            const dayMap = new Map<string, CRMDay>()
            for (const t of statsTickets) {
              const sk = t.ticket_date?.slice(0, 10) ?? ''
              if (!sk) continue
              const [y, m, d] = sk.split('-')
              const dateLabel = `${d}/${m}/${y}`
              if (!dayMap.has(sk)) dayMap.set(sk, {
                date: dateLabel, sortKey: sk,
                total: 0, fast: 0, normal: 0, low: 0, hen: 0, maiBoLai: 0,
                byStaff: {}, byType: {}, byDevice: {}, byError: {}, byLocation: {}, byChannel: {},
              })
              const day = dayMap.get(sk)!
              day.total++
              if      (t.speed_tag === 'fast')        day.fast++
              else if (t.speed_tag === 'normal')      day.normal++
              else if (t.speed_tag === 'low')         day.low++
              else if (t.speed_tag === 'hen')         day.hen++
              else if (t.speed_tag === 'mai_bao_lai') day.maiBoLai++
              day.byStaff[t.staff_name] = (day.byStaff[t.staff_name] ?? 0) + 1
              if (t.ticket_type) day.byType[t.ticket_type] = (day.byType[t.ticket_type] ?? 0) + 1
              const memo = (t.reply ?? '') as string
              const dev = parseMemoDevice(memo)
              if (dev) day.byDevice[dev] = (day.byDevice[dev] ?? 0) + 1
              for (const e of parseMemoErrors(memo)) day.byError[e] = (day.byError[e] ?? 0) + 1
              const loc = parseMemoLocation(memo)
              if (loc) day.byLocation[loc] = (day.byLocation[loc] ?? 0) + 1
              // Zone từ CRM field Cust_SaleManAssistant_Zone
              const zone = (t as {zone?: string|null}).zone
              if (zone) day.byLocation[zone] = (day.byLocation[zone] ?? 0) + 1
              const ch = parseMemoChannel(memo, t.direction as string | null)
              day.byChannel[ch] = (day.byChannel[ch] ?? 0) + 1
            }
            const days = Array.from(dayMap.values()).sort((a, b) => a.sortKey.localeCompare(b.sortKey))

            const totalReq  = days.reduce((s, d) => s + d.total, 0)
            const totalFastC  = days.reduce((s, d) => s + d.fast, 0)
            const totalPendC  = days.reduce((s, d) => s + d.hen + d.maiBoLai, 0)
            const fastPct   = totalReq ? Math.round((totalFastC / totalReq) * 100) : 0

            // Tổng theo nhân viên
            const byStaffTotal: Record<string, number> = {}
            for (const t of statsTickets)
              byStaffTotal[t.staff_name] = (byStaffTotal[t.staff_name] ?? 0) + 1

            // Tổng loại yêu cầu
            const byTypeTotal: Record<string, number> = {}
            for (const t of statsTickets)
              if (t.ticket_type) byTypeTotal[t.ticket_type] = (byTypeTotal[t.ticket_type] ?? 0) + 1

            // Aggregate device / error / location / channel từ tất cả days
            const byDeviceTotal: Record<string,number> = {}
            const byErrorTotal:  Record<string,number> = {}
            const byLocTotal:    Record<string,number> = {}
            const byChTotal:     Record<string,number> = {}
            for (const d of days) {
              for (const [k,v] of Object.entries(d.byDevice))   byDeviceTotal[k] = (byDeviceTotal[k]??0)+v
              for (const [k,v] of Object.entries(d.byError))    byErrorTotal[k]  = (byErrorTotal[k]??0)+v
              for (const [k,v] of Object.entries(d.byLocation)) byLocTotal[k]    = (byLocTotal[k]??0)+v
              for (const [k,v] of Object.entries(d.byChannel))  byChTotal[k]     = (byChTotal[k]??0)+v
            }

            // ── Monthly trend data với MoM % change ──────────────────────────
            const monthMap = new Map<string, { label: string; total: number }>()
            for (const d of days) {
              const mk = d.sortKey.slice(0, 7)
              const [, mm] = mk.split('-')
              const label = `T${parseInt(mm)}/${d.sortKey.slice(2, 4)}`
              if (!monthMap.has(mk)) monthMap.set(mk, { label, total: 0 })
              monthMap.get(mk)!.total += d.total
            }
            const monthTrendData = Array.from(monthMap.entries())
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([, v], i, arr) => {
                const prev = i > 0 ? arr[i - 1][1].total : null
                const pct  = prev ? +((v.total - prev) / prev * 100).toFixed(1) : null
                return { label: v.label, total: v.total, pct, pctLabel: pct === null ? '' : pct >= 0 ? `+${pct}%` : `${pct}%` }
              })

            // ── Weekly total requests trend ───────────────────────────────────
            const weekTotalMap = new Map<string, { weekLabel: string; total: number }>()
            for (const d of days) {
              const wk = getISOWeekKey(d.sortKey)
              const wNum = wk.split('-W')[1]
              if (!weekTotalMap.has(wk)) weekTotalMap.set(wk, { weekLabel: `W${wNum}`, total: 0 })
              weekTotalMap.get(wk)!.total += d.total
            }
            const weekTotalData = Array.from(weekTotalMap.entries())
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([, v]) => v)

            // ── Weekly error type trend (key errors) ──────────────────────────
            const KEY_ERRORS = ['No Connect', 'RFID', 'ACC', 'PW', 'Support', 'GPS', 'GSM']
            const weekErrMap = new Map<string, Record<string, number> & { weekLabel: string }>()
            for (const d of days) {
              const wk = getISOWeekKey(d.sortKey)
              const wNum = wk.split('-W')[1]
              if (!weekErrMap.has(wk)) weekErrMap.set(wk, { weekLabel: `W${wNum}` } as Record<string, number> & { weekLabel: string })
              const row = weekErrMap.get(wk)!
              for (const e of KEY_ERRORS) {
                (row as Record<string, number>)[e] = ((row as Record<string, number>)[e] ?? 0) + (d.byError[e] ?? 0)
              }
            }
            const weekErrData = Array.from(weekErrMap.entries())
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([, v]) => v)

            // ── Error × Device matrix ─────────────────────────────────────────
            const errDevMatrix: Record<string, Record<string, number>> = {}
            for (const tk of statsTickets) {
              const memo = (tk.reply ?? '') as string
              const errors = parseMemoErrors(memo)
              const device = parseMemoDevice(memo)
              if (!device || errors.length === 0) continue
              for (const e of errors) {
                if (!errDevMatrix[e]) errDevMatrix[e] = {}
                errDevMatrix[e][device] = (errDevMatrix[e][device] ?? 0) + 1
              }
            }
            // ── Location × Device matrix + Location × Device × Error ────────
            const locDevMatrix: Record<string, Record<string, number>> = {}
            const locDevErrMatrix: Record<string, Record<string, Record<string, number>>> = {}
            for (const tk of statsTickets) {
              const memo2 = (tk.reply ?? '') as string
              const loc2  = parseMemoLocation(memo2) ?? ((tk as {zone?: string|null}).zone ?? null)
              const dev2  = parseMemoDevice(memo2)
              if (!loc2) continue
              if (!locDevMatrix[loc2]) locDevMatrix[loc2] = {}
              if (dev2) locDevMatrix[loc2][dev2] = (locDevMatrix[loc2][dev2] ?? 0) + 1
              const errs2 = parseMemoErrors(memo2)
              if (dev2 && errs2.length > 0) {
                if (!locDevErrMatrix[loc2]) locDevErrMatrix[loc2] = {}
                if (!locDevErrMatrix[loc2][dev2]) locDevErrMatrix[loc2][dev2] = {}
                for (const e2 of errs2) locDevErrMatrix[loc2][dev2][e2] = (locDevErrMatrix[loc2][dev2][e2] ?? 0) + 1
              }
            }

            // Lấy top devices xuất hiện trong ma trận
            const matrixDevices = Array.from(
              new Set(Object.values(errDevMatrix).flatMap(m => Object.keys(m)))
            ).slice(0, 6)

            const ERR_COLORS: Record<string, string> = {
              'No Connect': '#ef4444', 'RFID': '#8b5cf6', 'ACC': '#f59e0b',
              'PW': '#f97316', 'Support': '#3b82f6', 'GPS': '#10b981', 'GSM': '#06b6d4',
            }

            const activeStaffCount = Object.keys(byStaffTotal).length
            const periodLabel = periodMode === 'ngay'
              ? `Ngày ${selectedDay.split('-').reverse().join('/')}`
              : periodMode === 'tuan' && selectedWeekKey
              ? `Tuần ${isoWeekBounds(selectedWeekKey).label}`
              : `Tháng ${selectedMonth.month}/${selectedMonth.yearShort}`

            if (statsLoading) return (
              <div className="flex items-center justify-center py-20 gap-2 text-teal-600">
                <div className="w-5 h-5 border-2 border-teal-600 border-t-transparent rounded-full animate-spin" />
                <span className="text-sm">{t.hoTro.loadingStats}</span>
              </div>
            )
            if (!totalReq) return (
              <div className="text-center py-20 text-gray-400">
                <div className="text-5xl mb-4">📊</div>
                <p className="text-lg font-medium text-gray-500">{t.common.noData}</p>
                <p className="text-sm mt-1">{t.hoTro.noDataPeriod} {periodLabel}. {t.hoTro.syncFirst}</p>
              </div>
            )

            // ── Build chart data từ CRM days ──
            const STAFF_COLORS: Record<string,string> = {
              Kane:'#3b82f6', Stefan:'#10b981', Shiro:'#f59e0b', Irene:'#8b5cf6', Blue:'#ec4899'
            }
            const SPEED_COLORS = ['#34d399','#60a5fa','#fb923c','#c084fc','#f472b6']
            const PIE_COLORS   = ['#3b82f6','#10b981','#f59e0b','#ef4444','#8b5cf6','#ec4899','#06b6d4','#f97316']

            // Chart 1 — Total request
            const chartTotal = days.map(d => ({
              date: d.date.slice(0,5),
              'Tổng YC': d.total,
              '#f Nhanh': d.fast,
              'Cần XĐ':  d.hen + d.maiBoLai,
            }))

            // Chart 2 — Response time (resolution breakdown)
            const chartResolution = days.map(d => ({
              date: d.date.slice(0,5),
              '#f Nhanh':  d.fast,
              '#n Thường': d.normal,
              '#l Thấp':   d.low,
              'Hẹn':       d.hen,
              'MBL':        d.maiBoLai,
            }))

            // Chart 3 — Pending %
            const chartPendPct = days.map(d => ({
              date: d.date.slice(0,5),
              'Cần theo dõi (%)': d.total ? +((( d.hen + d.maiBoLai) / d.total) * 100).toFixed(1) : 0,
            }))

            // Chart 4 — Staff weekly (% của mỗi người mỗi ngày)
            const staffNames4 = Object.keys(byStaffTotal).sort()
            const chartStaff = days.map(d => {
              const row: Record<string,string|number> = { date: d.date.slice(0,5) }
              staffNames4.forEach(n => {
                row[n] = d.total ? +((( d.byStaff[n] ?? 0) / d.total) * 100).toFixed(1) : 0
              })
              return row
            })

            // Chart 6 — Staff bar tổng
            const chartStaffBar = Object.entries(byStaffTotal)
              .sort((a,b) => b[1]-a[1])
              .map(([name,value]) => ({ name, value }))

            // Chart 7 — Channel % theo ngày (Zalo/Hotline/...)
            const channelNames = Object.keys(byChTotal)
            const chartChannel = days.map(d => {
              const tot = Object.values(d.byChannel).reduce((s,v)=>s+v,0) || 1
              const row: Record<string,string|number> = { date: d.date.slice(0,5) }
              channelNames.forEach(ch => { row[`${ch} (%)`] = +((( d.byChannel[ch]??0)/tot)*100).toFixed(1) })
              return row
            })

            const xP  = { tick: { fontSize: 9 }, interval: 'preserveStartEnd' as const }
            const yP  = { tick: { fontSize: 9 } }
            const C8  = 'bg-white rounded-xl border border-gray-200 p-4'

            return (
              <div>
                {/* Header */}
                <div className="mb-4 flex items-center justify-between">
                  <div>
                    <h2 className="font-bold text-gray-800 text-lg">
                      {isAdmin ? t.hoTro.statsGroupTitle : t.hoTro.statsMyTitle}
                    </h2>
                    <p className="text-sm text-gray-400">{periodLabel} · {totalReq} {t.hoTro.statsFromCRM}</p>
                  </div>
                  <button
                    onClick={() => { setShowStatsReport(true); if (!yearWeekStats && !yearWeekLoading) fetchYearWeekStats() }}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-teal-600 hover:bg-teal-700 border border-teal-600 rounded-lg transition"
                    title="Xuất báo cáo thống kê"
                  >
                    📊 Xuất báo cáo
                  </button>
                </div>
                {showStatsReport && (
                  <HoTroReportModal
                    periodLabel={periodLabel}
                    totalReq={totalReq}
                    totalFastC={totalFastC}
                    fastPct={fastPct}
                    totalPendC={totalPendC}
                    byStaffTotal={byStaffTotal}
                    byDeviceTotal={byDeviceTotal}
                    byErrorTotal={byErrorTotal}
                    byLocTotal={byLocTotal}
                    errDevMatrix={errDevMatrix}
                    locDevMatrix={locDevMatrix}
                    chartTotal={chartTotal}
                    chartResolution={chartResolution}
                    chartPendPct={chartPendPct}
                    chartStaff={chartStaff}
                    staffNames={staffNames4}
                    chartStaffBar={chartStaffBar}
                    monthTrendData={monthTrendData}
                    weekErrData={yearWeekStats?.weekErrData ?? weekErrData}
                    weekTotalData={yearWeekStats?.weekTotalData ?? weekTotalData}
                    weekDataLoading={yearWeekLoading}
                    chartChannel={chartChannel}
                    channelNames={channelNames}
                    matrixDevices={matrixDevices}
                    onClose={() => setShowStatsReport(false)}
                    onExportExcel={async () => {
                      const res = await fetch('/api/ho-tro/weekly-export', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          periodLabel, totalReq, fastPct,
                          chartTotal, chartResolution, chartStaff,
                          staffNames: staffNames4,
                          errDevMatrix, matrixDevices,
                          byStaffTotal, byDeviceTotal, byLocTotal,
                        }),
                      })
                      if (!res.ok) { alert('Lỗi xuất Excel'); return }
                      const blob = await res.blob()
                      const url  = URL.createObjectURL(blob)
                      const a    = document.createElement('a')
                      a.href = url; a.download = `hotro-weekly-${new Date().toISOString().split('T')[0]}.xlsx`; a.click()
                      URL.revokeObjectURL(url)
                    }}
                  />
                )}

                {/* KPI row */}
                <div className={`grid gap-3 mb-5 ${isAdmin ? 'grid-cols-2 md:grid-cols-4' : 'grid-cols-2 md:grid-cols-3'}`}>
                  <StatCard icon="📞" label={t.hoTro.kpiTotal}   value={totalReq.toLocaleString()} sub={`${days.length} ${t.hoTro.kpiDays}`} color="blue" />
                  <StatCard icon="⚡" label={t.hoTro.kpiFast}    value={`${fastPct}%`} sub={`${totalFastC} ${t.hoTro.kpiRequests}`} color="green" />
                  <StatCard icon="📅" label={t.hoTro.kpiPending} value={totalPendC} sub={t.hoTro.kpiPendingSub} color="red" onClick={() => { setGroupPendingFilter('all'); setShowGroupPending(true) }} />
                  {isAdmin && <StatCard icon="👥" label={t.hoTro.kpiStaff} value={activeStaffCount} color="teal" />}
                </div>

                {/* Row 1 — 4 charts */}
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 mb-4">
                  {/* Chart 1: Weekly total trend (26 tuần / 6 tháng) */}
                  <div className={C8}>
                    <p className="text-xs font-semibold text-gray-600 mb-1">Total Requests — 26 weeks</p>
                    <p className="text-[10px] text-gray-400 mb-2">Weekly trend · last 6 months</p>
                    {yearWeekLoading ? (
                      <div className="flex items-center justify-center h-[140px] text-gray-400 text-xs">⏳ Loading…</div>
                    ) : (yearWeekStats?.weekTotalData ?? []).length > 0 ? (
                      <ResponsiveContainer width="100%" height={150}>
                        <LineChart data={yearWeekStats!.weekTotalData} margin={{top:16,right:8,bottom:0,left:-20}}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                          <XAxis dataKey="weekLabel" {...xP} interval="preserveStartEnd" />
                          <YAxis {...yP} />
                          <Tooltip formatter={(v: number) => [v, 'Total']} />
                          <Line
                            type="monotone"
                            dataKey="total"
                            name="Total"
                            stroke="#3b82f6"
                            strokeWidth={2}
                            dot={{ r: 3, fill: '#3b82f6' }}
                            activeDot={{ r: 5 }}
                            label={{ position: 'top', fontSize: 9, fill: '#374151', formatter: (v: number) => v }}
                          />
                        </LineChart>
                      </ResponsiveContainer>
                    ) : (
                      <div className="flex items-center justify-center h-[140px] text-gray-400 text-xs">No data</div>
                    )}
                  </div>

                  {/* Chart 2: Response time breakdown */}
                  <div className={C8}>
                    <p className="text-xs font-semibold text-gray-600 mb-2">{t.hoTro.chartResponseTitle}</p>
                    <ResponsiveContainer width="100%" height={160}>
                      <BarChart data={chartResolution} margin={{top:4,right:4,bottom:0,left:-20}}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                        <XAxis dataKey="date" {...xP} />
                        <YAxis {...yP} />
                        <Tooltip />
                        <Legend wrapperStyle={{fontSize:9}} />
                        {['#f Nhanh','#n Thường','#l Thấp','Hẹn','MBL'].map((k,i) => (
                          <Bar key={k} dataKey={k} stackId="a" fill={SPEED_COLORS[i]} radius={i===4?[2,2,0,0]:undefined} />
                        ))}
                      </BarChart>
                    </ResponsiveContainer>
                  </div>

                  {/* Chart 3: Pending % */}
                  <div className={C8}>
                    <p className="text-xs font-semibold text-gray-600 mb-2">{t.hoTro.chartPendingTitle}</p>
                    <ResponsiveContainer width="100%" height={160}>
                      <LineChart data={chartPendPct} margin={{top:4,right:4,bottom:0,left:-20}}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                        <XAxis dataKey="date" {...xP} />
                        <YAxis unit="%" {...yP} />
                        <Tooltip formatter={(v: number) => `${v}%`} />
                        <Line type="monotone" dataKey="Cần theo dõi (%)" stroke="#3b82f6" strokeWidth={2} dot={{r:3}} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>

                  {/* Chart 4: Staff weekly progress */}
                  <div className={C8}>
                    <p className="text-xs font-semibold text-gray-600 mb-2">{t.hoTro.chartStaffTitle}</p>
                    <ResponsiveContainer width="100%" height={160}>
                      <LineChart data={chartStaff} margin={{top:4,right:4,bottom:0,left:-20}}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                        <XAxis dataKey="date" {...xP} />
                        <YAxis unit="%" {...yP} />
                        <Tooltip formatter={(v: number) => `${v}%`} />
                        <Legend wrapperStyle={{fontSize:9}} />
                        {staffNames4.map(n => (
                          <Line key={n} type="monotone" dataKey={n} stroke={STAFF_COLORS[n] ?? '#6b7280'}
                            strokeWidth={1.5} dot={{r:2}} />
                        ))}
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Row 2 — 4 charts */}
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 mb-5">
                  {/* Chart 5: Device pie — Rate devices getting errors */}
                  <div className={C8}>
                    <p className="text-xs font-semibold text-gray-600 mb-2">
                      {t.hoTro.chartDeviceTitle}
                      {statsSelDevice && <button onClick={() => setStatsSelDevice(null)} className="ml-2 text-[10px] text-red-400 hover:text-red-600 font-normal">✕ bỏ chọn</button>}
                    </p>
                    {Object.keys(byDeviceTotal).length ? (() => {
                      const devPieData = Object.entries(byDeviceTotal).sort((a,b)=>b[1]-a[1]).map(([name,value])=>({name,value}))
                      const devTotal = devPieData.reduce((s,d)=>s+d.value,0)
                      return (<>
                        <ResponsiveContainer width="100%" height={140}>
                          <PieChart>
                            <Pie data={devPieData} cx="50%" cy="50%" outerRadius={60}
                              dataKey="value" label={({percent}) => percent>0.06?`${(percent*100).toFixed(0)}%`:''} labelLine={false} fontSize={8}>
                              {devPieData.map((e,i) => <Cell key={i} fill={PIE_COLORS[i%PIE_COLORS.length]}
                                fillOpacity={statsSelDevice && statsSelDevice !== e.name ? 0.25 : 1}
                                stroke={statsSelDevice === e.name ? '#1e293b' : 'none'} strokeWidth={statsSelDevice === e.name ? 2 : 0} />)}
                            </Pie>
                            <Tooltip />
                          </PieChart>
                        </ResponsiveContainer>
                        <div className="flex flex-wrap gap-1 mt-1">
                          {devPieData.map((e,i) => {
                            const p = devTotal > 0 ? Math.round(e.value/devTotal*100) : 0
                            const act = statsSelDevice === e.name
                            return <button key={i} onClick={() => setStatsSelDevice(prev => prev===e.name?null:e.name)}
                              className={`flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] border transition-all ${act?'ring-1 ring-offset-1':'opacity-60 hover:opacity-100'}`}
                              style={{borderColor:PIE_COLORS[i%PIE_COLORS.length], background: act?PIE_COLORS[i%PIE_COLORS.length]+'22':'white'}}>
                              <span className="w-1.5 h-1.5 rounded-full" style={{background:PIE_COLORS[i%PIE_COLORS.length]}}/>
                              {e.name} ({p}%)
                            </button>
                          })}
                        </div>
                        {statsSelDevice && (() => {
                          const errs = Object.entries(errDevMatrix)
                            .filter(([,dm]) => dm[statsSelDevice])
                            .map(([err,dm]) => ({name:err, value:dm[statsSelDevice]}))
                            .sort((a,b)=>b.value-a.value)
                          const tot = errs.reduce((s,e)=>s+e.value,0)
                          return errs.length > 0 ? (
                            <div className="mt-2 bg-blue-50 border border-blue-100 rounded-lg p-3">
                              <p className="text-[10px] font-bold text-blue-700 mb-2">🔧 Lỗi của {statsSelDevice} ({tot} YC)</p>
                              {errs.map((e,i) => {
                                const p2 = tot>0?Math.round(e.value/tot*100):0
                                return <div key={i} className="flex items-center gap-1 mb-1">
                                  <span className="text-[10px] text-gray-600 w-16 text-right shrink-0">{e.name}</span>
                                  <div className="flex-1 bg-white rounded-full h-3 overflow-hidden">
                                    <div className="h-3 rounded-full bg-blue-400" style={{width:`${Math.max(e.value/errs[0].value*100,4)}%`}}/>
                                  </div>
                                  <span className="text-[10px] text-gray-500 w-8 text-right">{p2}% ({e.value})</span>
                                </div>
                              })}
                            </div>
                          ) : <p className="text-[10px] text-gray-400 mt-2">Không có dữ liệu lỗi chi tiết</p>
                        })()}
                      </>)
                    })() : <p className="text-xs text-gray-400 mt-8 text-center whitespace-pre-line">{t.hoTro.noHashtagDevice}</p>}
                  </div>

                  {/* Chart 6: Office bar — number of requests by location */}
                  <div className={C8}>
                    <p className="text-xs font-semibold text-gray-600 mb-2">
                      {t.hoTro.chartOfficeTitle}
                      {statsSelLoc && <button onClick={() => setStatsSelLoc(null)} className="ml-2 text-[10px] text-red-400 hover:text-red-600 font-normal">✕ bỏ chọn</button>}
                    </p>
                    {Object.keys(byLocTotal).length ? (() => {
                      const locData = Object.entries(byLocTotal).sort((a,b)=>b[1]-a[1]).map(([name,value])=>({name,value}))
                      return (<>
                        <ResponsiveContainer width="100%" height={140}>
                          <BarChart data={locData} margin={{top:4,right:8,bottom:20,left:-20}}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                            <XAxis dataKey="name" tick={{fontSize:9}} angle={-20} textAnchor="end" />
                            <YAxis {...yP} />
                            <Tooltip />
                            <Bar dataKey="value" name="YC" radius={[3,3,0,0]}>
                              {locData.map((e,i) => <Cell key={i}
                                fill={statsSelLoc && statsSelLoc!==e.name ? '#cbd5e1' : PIE_COLORS[i%PIE_COLORS.length]}
                                fillOpacity={statsSelLoc && statsSelLoc!==e.name ? 0.4 : 1} />)}
                            </Bar>
                          </BarChart>
                        </ResponsiveContainer>
                        <div className="flex flex-wrap gap-1 mt-1">
                          {locData.map((e,i) => {
                            const act = statsSelLoc === e.name
                            return <button key={i} onClick={() => setStatsSelLoc(prev => prev===e.name?null:e.name)}
                              className={`flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] border transition-all ${act?'ring-1 ring-offset-1':'opacity-60 hover:opacity-100'}`}
                              style={{borderColor:PIE_COLORS[i%PIE_COLORS.length], background: act?PIE_COLORS[i%PIE_COLORS.length]+'22':'white'}}>
                              <span className="w-1.5 h-1.5 rounded-full" style={{background:PIE_COLORS[i%PIE_COLORS.length]}}/>
                              {e.name} ({e.value})
                            </button>
                          })}
                        </div>
                        {statsSelLoc && (() => {
                          const devMap  = locDevMatrix[statsSelLoc] ?? {}
                          const devList = Object.entries(devMap).sort((a,b)=>b[1]-a[1])
                          const devTot  = devList.reduce((s,[,v])=>s+v,0)
                          if (devList.length === 0) return (
                            <div className="mt-2 bg-cyan-50 border border-cyan-100 rounded-lg p-3">
                              <p className="text-[10px] text-cyan-600">Không có tag thiết bị từ {statsSelLoc}</p>
                            </div>
                          )
                          return (
                            <div className="mt-2 bg-cyan-50 border border-cyan-100 rounded-lg p-3">
                              <p className="text-[10px] font-bold text-cyan-700 mb-2">🏢 {statsSelLoc} — thiết bị ({devTot} YC)</p>
                              {devList.map(([dev,cnt],i) => {
                                const pct  = devTot > 0 ? Math.round(cnt/devTot*100) : 0
                                const errs = Object.entries(locDevErrMatrix[statsSelLoc]?.[dev] ?? {})
                                  .sort((a,b)=>b[1]-a[1]).slice(0,5)
                                return (
                                  <div key={i} className="mb-2">
                                    <div className="flex items-center gap-1 mb-0.5">
                                      <span className="text-[10px] font-semibold text-gray-700 w-16 shrink-0 truncate">{dev}</span>
                                      <div className="flex-1 bg-white rounded-full h-3 overflow-hidden">
                                        <div className="h-3 rounded-full bg-cyan-400"
                                          style={{width:`${Math.max(cnt/devList[0][1]*100,4)}%`}}/>
                                      </div>
                                      <span className="text-[10px] font-bold text-cyan-700 w-14 text-right shrink-0">{pct}% ({cnt})</span>
                                    </div>
                                    {errs.length > 0 && (
                                      <div className="flex flex-wrap gap-0.5 ml-[68px] mt-0.5">
                                        {errs.map(([e,c],j) => (
                                          <span key={j} className="text-[9px] px-1 py-0.5 rounded-full border" style={{
                                            borderColor: ERR_COLORS[e] ?? '#94a3b8',
                                            background:  (ERR_COLORS[e] ?? '#94a3b8') + '22',
                                            color:       ERR_COLORS[e] ?? '#64748b',
                                          }}>{e} ×{c}</span>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                )
                              })}
                            </div>
                          )
                        })()}
                      </>)
                    })() : <p className="text-xs text-gray-400 mt-8 text-center whitespace-pre-line">{t.hoTro.noHashtagOffice}</p>}
                  </div>

                  {/* Chart 7: Channel % — Zalo / Hotline / Ngày nghỉ */}
                  <div className={C8}>
                    <p className="text-xs font-semibold text-gray-600 mb-2">{t.hoTro.chartChannelTitle}</p>
                    {Object.keys(byChTotal).length ? (
                      <ResponsiveContainer width="100%" height={170}>
                        <LineChart data={days.map(d => {
                          const tot = Object.values(d.byChannel).reduce((s,v)=>s+v,0) || 1
                          const row: Record<string,string|number> = { date: d.date.slice(0,5) }
                          Object.keys(byChTotal).forEach(ch => {
                            row[`${ch} (%)`] = +((( d.byChannel[ch]??0)/tot)*100).toFixed(1)
                          })
                          return row
                        })} margin={{top:4,right:4,bottom:0,left:-20}}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                          <XAxis dataKey="date" {...xP} />
                          <YAxis unit="%" {...yP} />
                          <Tooltip formatter={(v:number) => `${v}%`} />
                          <Legend wrapperStyle={{fontSize:9}} />
                          {Object.keys(byChTotal).map((ch,i) => (
                            <Line key={ch} type="monotone" dataKey={`${ch} (%)`} stroke={PIE_COLORS[i]} strokeWidth={1.5} dot={{r:2}} />
                          ))}
                        </LineChart>
                      </ResponsiveContainer>
                    ) : <p className="text-xs text-gray-400 mt-8 text-center whitespace-pre-line">{t.hoTro.noHashtagChannel}</p>}
                  </div>

                  {/* Chart 8: Error rate pie */}
                  <div className={C8}>
                    <p className="text-xs font-semibold text-gray-600 mb-2">
                      {t.hoTro.chartErrorTitle}
                      {statsSelError && <button onClick={() => setStatsSelError(null)} className="ml-2 text-[10px] text-red-400 hover:text-red-600 font-normal">✕ bỏ chọn</button>}
                    </p>
                    {Object.keys(byErrorTotal).length ? (() => {
                      const errPieData = Object.entries(byErrorTotal).sort((a,b)=>b[1]-a[1]).map(([name,value])=>({name,value}))
                      const errTotal = errPieData.reduce((s,d)=>s+d.value,0)
                      return (<>
                        <ResponsiveContainer width="100%" height={140}>
                          <PieChart>
                            <Pie data={errPieData} cx="50%" cy="50%" innerRadius={30} outerRadius={60}
                              dataKey="value" label={({percent}) => percent>0.08?`${(percent*100).toFixed(0)}%`:''} labelLine={false} fontSize={8}>
                              {errPieData.map((e,i) => <Cell key={i} fill={PIE_COLORS[i%PIE_COLORS.length]}
                                fillOpacity={statsSelError && statsSelError!==e.name ? 0.25 : 1}
                                stroke={statsSelError===e.name ? '#1e293b' : 'none'} strokeWidth={statsSelError===e.name ? 2 : 0} />)}
                            </Pie>
                            <Tooltip />
                          </PieChart>
                        </ResponsiveContainer>
                        <div className="flex flex-wrap gap-1 mt-1">
                          {errPieData.map((e,i) => {
                            const p = errTotal>0?Math.round(e.value/errTotal*100):0
                            const act = statsSelError === e.name
                            return <button key={i} onClick={() => setStatsSelError(prev => prev===e.name?null:e.name)}
                              className={`flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] border transition-all ${act?'ring-1 ring-offset-1':'opacity-60 hover:opacity-100'}`}
                              style={{borderColor:PIE_COLORS[i%PIE_COLORS.length], background: act?PIE_COLORS[i%PIE_COLORS.length]+'22':'white'}}>
                              <span className="w-1.5 h-1.5 rounded-full" style={{background:PIE_COLORS[i%PIE_COLORS.length]}}/>
                              {e.name} ({p}%)
                            </button>
                          })}
                        </div>
                        {statsSelError && (() => {
                          const devs = Object.entries(errDevMatrix[statsSelError] ?? {}).sort((a,b)=>b[1]-a[1])
                          const tot = devs.reduce((s,[,v])=>s+v,0)
                          return devs.length > 0 ? (
                            <div className="mt-2 bg-orange-50 border border-orange-100 rounded-lg p-3">
                              <p className="text-[10px] font-bold text-orange-700 mb-2">🚨 Thiết bị gặp {statsSelError} ({tot} YC)</p>
                              {devs.map(([dev,val],i) => {
                                const p2=tot>0?Math.round(val/tot*100):0
                                return <div key={i} className="flex items-center gap-1 mb-0.5">
                                  <span className="text-[10px] text-gray-600 w-16 text-right shrink-0">{dev}</span>
                                  <div className="flex-1 bg-white rounded-full h-3 overflow-hidden">
                                    <div className="h-3 rounded-full bg-orange-400" style={{width:`${Math.max(val/devs[0][1]*100,4)}%`}}/>
                                  </div>
                                  <span className="text-[10px] text-gray-500 w-8 text-right">{p2}% ({val})</span>
                                </div>
                              })}
                            </div>
                          ) : <p className="text-[10px] text-gray-400 mt-2">Không có dữ liệu thiết bị</p>
                        })()}
                      </>)
                    })() : <p className="text-xs text-gray-400 mt-8 text-center whitespace-pre-line">{t.hoTro.noHashtagError}</p>}
                  </div>
                </div>

                {/* Row 3 — Monthly trend + Error trend */}
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 mb-4">

                  {/* Chart A: Monthly trend với MoM % change */}
                  <div className={C8}>
                    <p className="text-xs font-semibold text-gray-600 mb-1">Xu hướng tổng yêu cầu theo tháng</p>
                    <p className="text-xs text-gray-400 mb-2">Cột = tổng YC · nhãn = tăng/giảm so với tháng trước</p>
                    {monthTrendData.length >= 2 ? (
                      <ResponsiveContainer width="100%" height={200}>
                        <ComposedChart data={monthTrendData} margin={{ top: 20, right: 16, bottom: 0, left: -10 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                          <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                          <YAxis yAxisId="left" tick={{ fontSize: 9 }} />
                          <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 9 }} unit="%" hide />
                          <Tooltip
                            formatter={(v: number, name: string) =>
                              name === 'total' ? [`${v} yêu cầu`, 'Tổng YC'] : [`${v}%`, 'So tháng trước']
                            }
                          />
                          <Legend wrapperStyle={{ fontSize: 9 }} formatter={(v) => v === 'total' ? 'Tổng YC' : 'So tháng trước (%)'} />
                          <Bar yAxisId="left" dataKey="total" fill="#60a5fa" radius={[4, 4, 0, 0]} name="total">
                            {monthTrendData.map((entry, i) => (
                              <Cell key={i} fill={
                                entry.pct === null ? '#60a5fa'
                                : entry.pct > 0 ? '#34d399'
                                : entry.pct < 0 ? '#f87171'
                                : '#60a5fa'
                              } />
                            ))}
                          </Bar>
                          <Line yAxisId="right" type="monotone" dataKey="pct" stroke="#f59e0b"
                            strokeWidth={2} dot={{ r: 4, fill: '#f59e0b' }}
                            name="pct"
                            label={{ position: 'top', fontSize: 10, fontWeight: 600, fill: '#92400e',
                              formatter: (v: number | null) => v === null ? '' : v >= 0 ? `+${v}%` : `${v}%` }} />
                        </ComposedChart>
                      </ResponsiveContainer>
                    ) : (
                      <p className="text-xs text-gray-400 text-center py-16">Cần ít nhất 2 tháng dữ liệu để so sánh</p>
                    )}
                  </div>

                  {/* Chart B: Error type trend — 26 tuần từ yearWeekStats */}
                  <div className={C8}>
                    <p className="text-xs font-semibold text-gray-600 mb-1">Xu hướng lỗi nổi bật theo tuần</p>
                    <p className="text-xs text-gray-400 mb-2">Theo dõi sự bất thường của từng loại lỗi qua từng tuần · 6 tháng</p>
                    {yearWeekLoading ? (
                      <div className="flex items-center justify-center h-[200px] text-gray-400 text-xs">⏳ Loading…</div>
                    ) : (yearWeekStats?.weekErrData ?? []).length > 0 ? (
                      <ResponsiveContainer width="100%" height={200}>
                        <LineChart data={yearWeekStats!.weekErrData} margin={{ top: 4, right: 8, bottom: 0, left: -20 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                          <XAxis dataKey="weekLabel" tick={{ fontSize: 9 }} interval="preserveStartEnd" />
                          <YAxis tick={{ fontSize: 9 }} />
                          <Tooltip />
                          <Legend wrapperStyle={{ fontSize: 9 }} />
                          {KEY_ERRORS.map(e => (
                            <Line key={e} type="monotone" dataKey={e}
                              stroke={ERR_COLORS[e] ?? '#6b7280'}
                              strokeWidth={2} dot={{ r: 3 }}
                              connectNulls />
                          ))}
                        </LineChart>
                      </ResponsiveContainer>
                    ) : (
                      <p className="text-xs text-gray-400 text-center py-16">Chưa có dữ liệu lỗi (#nc, #rfid, #acc...)</p>
                    )}
                  </div>
                </div>

                {/* Row 4 — Error × Device matrix */}
                {Object.keys(errDevMatrix).length > 0 && matrixDevices.length > 0 && (
                  <div className={`${C8} mb-4`}>
                    <p className="text-xs font-semibold text-gray-600 mb-1">Phân bổ lỗi theo thiết bị</p>
                    <p className="text-xs text-gray-400 mb-3">Số yêu cầu theo từng loại lỗi × thiết bị — phát hiện bất thường sớm</p>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs border-collapse">
                        <thead>
                          <tr>
                            <th className="text-left py-2 px-3 bg-gray-50 border border-gray-200 font-semibold text-gray-600 w-28">Lỗi \ Thiết bị</th>
                            {matrixDevices.map(dev => (
                              <th key={dev} className="py-2 px-3 bg-gray-50 border border-gray-200 font-semibold text-gray-600 text-center whitespace-nowrap">{dev}</th>
                            ))}
                            <th className="py-2 px-3 bg-gray-50 border border-gray-200 font-semibold text-gray-700 text-center">Tổng</th>
                          </tr>
                        </thead>
                        <tbody>
                          {KEY_ERRORS.filter(e => errDevMatrix[e]).map(errType => {
                            const devMap = errDevMatrix[errType] ?? {}
                            const rowTotal = Object.values(devMap).reduce((s, v) => s + v, 0)
                            const maxVal   = Math.max(...matrixDevices.map(d => devMap[d] ?? 0), 1)
                            return (
                              <tr key={errType} className="hover:bg-gray-50">
                                <td className="py-2 px-3 border border-gray-200 font-semibold whitespace-nowrap" style={{ color: ERR_COLORS[errType] ?? '#374151' }}>
                                  {errType}
                                </td>
                                {matrixDevices.map(dev => {
                                  const val = devMap[dev] ?? 0
                                  const intensity = maxVal > 0 ? val / maxVal : 0
                                  const bg = val === 0 ? '' : `rgba(${errType === 'No Connect' ? '239,68,68' : errType === 'RFID' ? '139,92,246' : errType === 'ACC' ? '245,158,11' : '59,130,246'},${0.08 + intensity * 0.42})`
                                  return (
                                    <td key={dev} className="py-2 px-3 border border-gray-200 text-center font-medium"
                                      style={{ background: bg, color: val > 0 ? '#111' : '#d1d5db' }}>
                                      {val > 0 ? val : '—'}
                                    </td>
                                  )
                                })}
                                <td className="py-2 px-3 border border-gray-200 text-center font-bold text-gray-700">{rowTotal}</td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Daily table */}
                <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
                  <div className="px-5 py-4 border-b border-gray-100 bg-gray-50 flex items-center justify-between">
                    <h3 className="font-semibold text-gray-700">{t.hoTro.dailyDetail}</h3>
                    <span className="text-xs text-gray-400">{days.length} ngày</span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-gray-50 border-b border-gray-200">
                        <tr>
                          <th className="text-left px-4 py-3 text-gray-500 font-medium whitespace-nowrap">{t.hoTro.colDate}</th>
                          <th className="text-right px-3 py-3 text-gray-500 font-medium">{t.hoTro.colTotal}</th>
                          <th className="text-right px-3 py-3 text-gray-500 font-medium text-green-600" title="Fast">{t.hoTro.colFast}</th>
                          <th className="text-right px-3 py-3 text-gray-500 font-medium text-amber-600" title="Normal">{t.hoTro.colNormal}</th>
                          <th className="text-right px-3 py-3 text-gray-500 font-medium text-red-500" title="Low">{t.hoTro.colSlow}</th>
                          <th className="text-right px-3 py-3 text-gray-500 font-medium text-purple-600">{t.hoTro.colScheduled}</th>
                          <th className="text-right px-3 py-3 text-gray-500 font-medium text-pink-500">{t.hoTro.colTomorrow}</th>
                          {isAdmin && Object.keys(byStaffTotal).sort().map(n => (
                            <th key={n} className="text-right px-3 py-3 text-gray-500 font-medium">{n}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {days.map((d, i) => (
                          <tr key={d.sortKey} className={`border-b border-gray-100 last:border-0 hover:bg-gray-50/70 ${i % 2 === 1 ? 'bg-gray-50/30' : ''}`}>
                            <td className="px-4 py-2.5 font-medium text-gray-800 whitespace-nowrap">{d.date}</td>
                            <td className="px-3 py-2.5 text-right font-bold text-blue-700">{d.total}</td>
                            <td className="px-3 py-2.5 text-right text-green-600">{d.fast || <span className="text-gray-300">-</span>}</td>
                            <td className="px-3 py-2.5 text-right text-amber-600">{d.normal || <span className="text-gray-300">-</span>}</td>
                            <td className="px-3 py-2.5 text-right text-red-500">{d.low || <span className="text-gray-300">-</span>}</td>
                            <td className="px-3 py-2.5 text-right">
                              {d.hen > 0 ? <span className="text-purple-600 font-medium">{d.hen}</span> : <span className="text-gray-300">-</span>}
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              {d.maiBoLai > 0 ? <span className="text-pink-600 font-medium">{d.maiBoLai}</span> : <span className="text-gray-300">-</span>}
                            </td>
                            {isAdmin && Object.keys(byStaffTotal).sort().map(n => (
                              <td key={n} className="px-3 py-2.5 text-right text-gray-600">
                                {d.byStaff[n] || <span className="text-gray-300">-</span>}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className="border-t-2 border-gray-300 bg-blue-50">
                        <tr>
                          <td className="px-4 py-3 font-bold text-gray-800">
                            {periodMode === 'tuan' ? t.hoTro.totalWeek : t.hoTro.totalMonth}
                          </td>
                          <td className="px-3 py-3 text-right font-bold text-blue-800">{totalReq}</td>
                          <td className="px-3 py-3 text-right font-bold text-green-700">{totalFastC || '-'}</td>
                          <td className="px-3 py-3 text-right font-medium text-amber-600">{days.reduce((s,d)=>s+d.normal,0) || '-'}</td>
                          <td className="px-3 py-3 text-right font-medium text-red-500">{days.reduce((s,d)=>s+d.low,0) || '-'}</td>
                          <td className="px-3 py-3 text-right">
                            {totalPendC > 0 ? <span className="text-purple-700 font-bold">{days.reduce((s,d)=>s+d.hen,0)}</span> : '-'}
                          </td>
                          <td className="px-3 py-3 text-right">
                            {days.reduce((s,d)=>s+d.maiBoLai,0) > 0 ? <span className="text-pink-700 font-bold">{days.reduce((s,d)=>s+d.maiBoLai,0)}</span> : '-'}
                          </td>
                          {isAdmin && Object.keys(byStaffTotal).sort().map(n => (
                            <td key={n} className="px-3 py-3 text-right font-medium">{byStaffTotal[n] || '-'}</td>
                          ))}
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              </div>
            )
          })()
        )}
      </div>
      {/* ── Success toast ── */}
      {successMsg && (
        <div className="fixed bottom-6 right-6 z-50 bg-teal-600 text-white px-5 py-3 rounded-xl shadow-lg text-sm font-medium flex items-center gap-2">
          ✅ {successMsg}
        </div>
      )}

      {/* ── Panel: Cần theo dõi ── */}
      {showStaffPending && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-start justify-end" onClick={() => setShowStaffPending(false)}>
          <div className="bg-white w-full max-w-2xl h-full overflow-y-auto shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="sticky top-14 md:top-0 bg-white border-b border-gray-200 px-5 py-4 flex items-center justify-between">
              <div>
                <h2 className="font-bold text-gray-800 text-lg">{t.hoTro.pendingPanelTitle}</h2>
                <p className="text-xs text-gray-400">{viewingStaff?.name}</p>
              </div>
              <button onClick={() => setShowStaffPending(false)} className="text-gray-400 hover:text-gray-700 text-2xl leading-none">&times;</button>
            </div>
            <div className="p-5">
              {staffPendingLoading ? (
                <div className="flex justify-center py-12"><div className="w-6 h-6 border-2 border-red-400 border-t-transparent rounded-full animate-spin" /></div>
              ) : !staffPendingTickets.length ? (
                <div className="text-center py-12 text-gray-400">
                  <p className="text-2xl mb-2">✅</p>
                  <p className="text-sm">{t.hoTro.noPendingTickets}</p>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-xs text-gray-500 mb-3">{staffPendingTickets.length} yêu cầu</p>
                  {staffPendingTickets.map((t, i) => (
                    <div key={String(t.id ?? i)} className="bg-red-50 border border-red-100 rounded-xl p-4">
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs bg-red-100 text-red-700 px-2 py-0.5 rounded">{String(t.code || '-')}</span>
                          <span className={`text-xs px-2 py-0.5 rounded font-medium ${t.speed_tag === 'mai_bao_lai' ? 'bg-pink-100 text-pink-700' : 'bg-purple-100 text-purple-700'}`}>
                            {t.speed_tag === 'mai_bao_lai' ? 'Mai báo lại' : 'Hẹn'}
                          </span>
                        </div>
                        <span className="text-xs text-gray-400 whitespace-nowrap">{String(t.ticket_date ?? '')}</span>
                      </div>
                      <p className="text-sm font-medium text-gray-700 mb-1">{String(t.company || 'KH không rõ')}</p>
                      {!!t.content && <p className="text-xs text-gray-600 mb-1 line-clamp-2">{String(t.content)}</p>}
                      {!!t.reply   && <p className="text-xs text-gray-500 italic line-clamp-2">{String(t.reply)}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── Panel: Cập nhật mới từ CRM ── */}
      {showUnread && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-start justify-end" onClick={() => setShowUnread(false)}>
          <div className="bg-white w-full max-w-2xl h-full overflow-y-auto shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="sticky top-14 md:top-0 bg-orange-50 border-b border-orange-200 px-5 py-4 flex items-center justify-between">
              <div>
                <h2 className="font-bold text-orange-800 text-lg">🔔 Cập nhật mới từ CRM</h2>
                <p className="text-xs text-orange-600">{unreadTickets.length} yêu cầu có thay đổi</p>
              </div>
              <div className="flex items-center gap-2">
                {unreadTickets.length > 0 && (
                  <button
                    onClick={() => markAsRead(unreadTickets.map(t => t.id))}
                    className="px-3 py-1.5 text-xs bg-orange-500 text-white rounded-lg hover:bg-orange-600 transition font-medium"
                  >
                    Đánh dấu tất cả đã đọc
                  </button>
                )}
                <button onClick={() => setShowUnread(false)} className="text-gray-400 hover:text-gray-700 text-2xl leading-none">&times;</button>
              </div>
            </div>
            <div className="p-5">
              {unreadLoading ? (
                <div className="flex justify-center py-12">
                  <div className="w-6 h-6 border-2 border-orange-400 border-t-transparent rounded-full animate-spin" />
                </div>
              ) : !unreadTickets.length ? (
                <div className="text-center py-12 text-gray-400">
                  <p className="text-2xl mb-2">✅</p>
                  <p className="text-sm">Tất cả đã đọc</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {unreadTickets.map(t => (
                    <div key={t.id} className="bg-orange-50 border border-orange-100 rounded-xl p-4">
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`font-mono text-xs bg-gray-100 text-gray-600 px-2 py-0.5 rounded`}>
                            {t.customer_id ?? '—'}
                          </span>
                          {isAdmin && (
                            <span className={`text-xs px-2 py-0.5 rounded font-medium ${STAFF_COLORS[t.staff_name] ?? 'bg-gray-100 text-gray-600'}`}>
                              {t.staff_name}
                            </span>
                          )}
                          <span className="text-sm font-medium text-gray-800">{t.company || 'KH không rõ'}</span>
                        </div>
                        <button
                          onClick={() => markAsRead([t.id])}
                          disabled={markingIds.has(t.id)}
                          className="shrink-0 text-xs px-3 py-1 bg-orange-100 border border-orange-200 text-orange-700 rounded-lg hover:bg-orange-200 transition disabled:opacity-40"
                        >
                          {markingIds.has(t.id) ? '...' : '✓ Đã đọc'}
                        </button>
                      </div>
                      {!!t.content && (
                        <p className="text-xs text-gray-600 bg-white rounded-lg p-2 mb-2 line-clamp-2">{t.content}</p>
                      )}
                      <p className="text-xs text-orange-500">
                        🕐 Cập nhật: {t.cs_update_time ? new Date(t.cs_update_time).toLocaleString('vi-VN') : '—'}
                      </p>
                          </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      {showGroupPending && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={() => setShowGroupPending(false)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[85vh] flex flex-col" onClick={e => e.stopPropagation()}>
            <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between shrink-0">
              <div>
                <h2 className="font-bold text-gray-800 text-base">
                  {groupPendingFilter === 'hen' ? '📅 Danh sách Hẹn lại' : groupPendingFilter === 'mai_bao_lai' ? '🔁 Danh sách Mai báo lại' : '📅 Yêu cầu cần theo dõi'}
                </h2>
                <p className="text-xs text-gray-400 mt-0.5">
                  {statsTickets.filter(tk =>
                    groupPendingFilter === 'all'
                      ? (tk.speed_tag === 'hen' || tk.speed_tag === 'mai_bao_lai')
                      : tk.speed_tag === groupPendingFilter
                  ).length} yêu cầu
                  {groupPendingFilter === 'all' && ' · Hẹn lại & Mai báo lại'}
                </p>
              </div>
              <button onClick={() => setShowGroupPending(false)} className="text-gray-400 hover:text-gray-600 text-2xl leading-none">&times;</button>
            </div>
            <div className="overflow-y-auto flex-1 p-5">
              {(() => {
                const pendList = statsTickets
                  .filter(tk =>
                    groupPendingFilter === 'all'
                      ? (tk.speed_tag === 'hen' || tk.speed_tag === 'mai_bao_lai')
                      : tk.speed_tag === groupPendingFilter
                  )
                  .sort((a, b) => (b.ticket_date ?? '').localeCompare(a.ticket_date ?? ''))
                if (!pendList.length) return (
                  <div className="text-center py-12 text-gray-400">
                    <p className="text-3xl mb-2">✅</p>
                    <p className="text-sm">Không có yêu cầu nào cần theo dõi</p>
                  </div>
                )
                return (
                  <div className="space-y-2">
                    {pendList.map((tk, i) => {
                      const isHen = tk.speed_tag === 'hen'
                      return (
                        <div key={String(tk.id ?? i)} className={`border rounded-xl p-4 ${isHen ? 'bg-purple-50 border-purple-100' : 'bg-pink-50 border-pink-100'}`}>
                          <div className="flex items-center justify-between gap-2 mb-1.5 flex-wrap">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs bg-white border border-gray-200 text-gray-600 px-2 py-0.5 rounded">
                                {String((tk as {code?:unknown}).code || tk.id || '-')}
                              </span>
                              <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${isHen ? 'bg-purple-100 text-purple-700' : 'bg-pink-100 text-pink-700'}`}>
                                {isHen ? '📅 Hẹn lại' : '🔁 Mai báo lại'}
                              </span>
                              {(tk as {staff_name?:string}).staff_name && (
                                <span className="text-xs text-teal-600">{(tk as {staff_name?:string}).staff_name}</span>
                              )}
                            </div>
                            <span className="text-xs text-gray-400">
                              {(tk as {ticket_date?:string}).ticket_date
                                ? new Date((tk as {ticket_date:string}).ticket_date).toLocaleDateString('vi-VN')
                                : ''}
                            </span>
                          </div>
                          {(tk as {company?:string}).company && (
                            <p className="text-sm font-medium text-gray-700 mb-1">{(tk as {company?:string}).company}</p>
                          )}
                          {(tk as {content?:string}).content && (
                            <p className="text-xs text-gray-600 line-clamp-2 mb-1">{(tk as {content?:string}).content}</p>
                          )}
                          {(tk as {reply?:string}).reply && (
                            <p className="text-xs text-gray-500 italic line-clamp-2 bg-white/60 rounded px-2 py-1">{(tk as {reply?:string}).reply}</p>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )
              })()}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}