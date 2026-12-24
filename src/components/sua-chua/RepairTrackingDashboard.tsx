'use client'
import { useEffect, useState, useCallback, useRef } from 'react'
import dynamic from 'next/dynamic'
import {
  LineChart, Line, BarChart, Bar, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
} from 'recharts'

const CrmOverviewTab = dynamic(() => import('./CrmOverviewTab'), { ssr: false })

type Lang = 'vi' | 'en'
function useLang() {
  const [lang, setLang] = useState<Lang>('vi')
  useEffect(() => {
    try { const s = localStorage.getItem('repair_lang') as Lang; if (s==='en'||s==='vi') setLang(s) } catch {/**/}
  }, [])
  function toggle() {
    setLang(l => {
      const next = l === 'vi' ? 'en' : 'vi'
      try { localStorage.setItem('repair_lang', next) } catch { /**/ }
      return next
    })
  }
  const t = (vi: string, en: string) => lang === 'vi' ? vi : en
  return { lang, toggle, t }
}

type RepairStatus = 'cho_gui' | 'da_gui' | 'da_sua_xong'
type FinishReason = 'sua_xong' | 'khong_loi_bt' | 'loai_bo' | 'loai_bo_bo_mach' | 'send_supplier'
type Destination  = 'old_device' | 'scrap' | 'supplier'

interface RepairItem {
  id: string; imei: string; product_name: string; notes: string | null
  status: RepairStatus; repair_warehouse: string | null
  finish_reason: FinishReason | null; destination: Destination | null
  received_at: string; sent_at: string | null; completed_at: string | null
  receiver_name: string | null; sender_name: string | null; completer_name: string | null
  crm_repair_id: number | null
}
interface RepairHistoryEntry {
  id: string; received_at: string; sent_at: string | null; completed_at: string | null
  status: string; destination: string | null; finish_reason: string | null
  notes: string | null; repair_warehouse: string | null
  receiver_name: string | null; sender_name: string | null; completer_name: string | null
}
interface DupDevice { imei: string; product_name: string; count: number; last_received: string; repairs: RepairHistoryEntry[] }
interface DupProductGroup { product_name: string; deviceCount: number; totalRepairs: number; devices: DupDevice[] }
interface StatsData {
  total: number; completed: number; inRepair: number; waiting: number
  oldDevice: number; scrap: number; supplier: number
  repaired: number; noFault: number
  uniqueDevices: number; repeatedDeviceCount: number
  completionRate: number; successRate: number; scrapRate: number; supplierRate: number
  repairedRate: number; noFaultRate: number
  duplicatesByProduct: DupProductGroup[]
  allRepeatedDevices: DupDevice[]
  byProduct: { product_name: string; total: number; completed: number; oldDevice: number; scrap: number; supplier: number; repaired: number; noFault: number; inRepair: number; waiting: number; successRate: number; scrapRate: number; supplierRate: number; repairedRate: number; noFaultRate: number }[]
  byWarehouse: { warehouse: string; total: number; completed: number; scrap: number; supplier: number }[]
  faultTypeByCategory?: { repaired: {tag:string;count:number}[]; warranty: {tag:string;count:number}[]; noFault: {tag:string;count:number}[]; broken: {tag:string;count:number}[] }
}
interface InventoryStats {
  totalImported: number; totalUniqImei: number; totalRepaired: number; overallRepairRate: number
  byProduct: { product_name: string; total_imported: number; total_repaired: number; total_supplier: number; total_scrap: number; repair_rate: number; supplier_rate: number; scrap_rate: number }[]
  message?: string
}
interface HashtagEntry {
  tag: string; count: number; deviceCount: number
  statuses: Record<string, number>
  topProducts: { product_name: string; count: number }[]
}
interface HashtagData {
  tags: HashtagEntry[]
  totalWithNotes: number
  topTags: string[]
  topDevices: string[]
  weeklyTrends: Record<string, string | number>[]
  monthlyTrends: Record<string, string | number>[]
  weeklyDeviceTrends: Record<string, string | number>[]
  monthlyDeviceTrends: Record<string, string | number>[]
  deviceWeeklyTagTrends: Record<string, Array<Record<string, string | number>>>
  deviceMonthlyTagTrends: Record<string, Array<Record<string, string | number>>>
}

const TAG_PALETTE = [
  '#6366f1','#f59e0b','#10b981','#ef4444','#3b82f6',
  '#8b5cf6','#06b6d4','#f97316','#84cc16','#ec4899',
]
const DEV_PALETTE = [
  '#0ea5e9','#f43f5e','#a3e635','#fb923c','#818cf8','#34d399',
]
interface StatusCounts { cho_gui: number; da_gui: number; da_sua_xong: number; old_device: number; scrap: number; supplier: number }

const STATUS_LABEL_VI: Record<RepairStatus, string> = { cho_gui:'Chờ gửi sửa', da_gui:'Đã gửi sửa', da_sua_xong:'Đã sửa xong' }
const STATUS_LABEL_EN: Record<RepairStatus, string> = { cho_gui:'Pending Send', da_gui:'In Repair',   da_sua_xong:'Completed' }
const STATUS_COLOR: Record<RepairStatus, string> = {
  cho_gui:'bg-amber-100 text-amber-800 border-amber-300',
  da_gui:'bg-blue-100 text-blue-800 border-blue-300',
  da_sua_xong:'bg-emerald-100 text-emerald-800 border-emerald-300',
}
const FINISH_REASON_LABEL: Record<FinishReason, string> = {
  sua_xong:'Repaired', khong_loi_bt:'No fault found', loai_bo:'Disposed',
  loai_bo_bo_mach:'Board replaced', send_supplier:'Send to Supplier',
}
const DEST_COLOR: Record<Destination, string> = { old_device:'text-emerald-600', scrap:'text-red-600', supplier:'text-purple-600' }
const DEST_LABEL: Record<Destination, string>  = { old_device:'Old Device', scrap:'Scrap', supplier:'Supplier' }
const REPAIR_WAREHOUSES = ['Repair_Hardware','Repair_Streamax','Repair_Sunell','Repair_Vietmap']
const FINISH_REASON_DEST: Record<FinishReason, string> = {
  sua_xong:'→ Old Device', khong_loi_bt:'→ Old Device', loai_bo:'→ Scrap',
  loai_bo_bo_mach:'→ Scrap', send_supplier:'→ Supplier',
}
const HIDDEN_KEY = 'failure_hidden_products'

function fmtDate(iso: string | null) {
  if (!iso) return '—'
  const d = new Date(iso)
  return `${d.getDate().toString().padStart(2,'0')}/${(d.getMonth()+1).toString().padStart(2,'0')}/${d.getFullYear()}`
}
function daysBetween(a: string | null, b: string | null) {
  if (!a || !b) return null
  return Math.round(((new Date(b).getTime()-new Date(a).getTime())/86400000)*10)/10
}
function todayStr()    { const d=new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}` }
function monthAgoStr() { const d=new Date(); d.setDate(d.getDate()-30); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}` }

function RateBar({ rate, color }: { rate: number; color: string }) {
  return (
    <div className="flex items-center gap-2">
      <div className="flex-1 bg-gray-100 rounded-full h-1.5">
        <div className={`h-1.5 rounded-full ${color}`} style={{ width:`${Math.min(rate,100)}%` }} />
      </div>
      <span className="text-xs font-medium w-12 text-right">{rate}%</span>
    </div>
  )
}

interface SyncResult {
  ok: boolean
  total: number
  inserted?: number
  updated?: number
  skipped?: number
  upserted?: number
  imeiChecked?: number
  startTime?: string
  errors?: string[]
  message?: string
}

function SyncCRMPanel({ onSynced, t }: { onSynced: () => void; t: (vi:string,en:string)=>string }) {
  const [from, setFrom]       = useState(monthAgoStr())
  const [to, setTo]           = useState(todayStr())
  const [loading, setLoading] = useState<false | 'new' | 'stale' | 'date' | 'fix_imei' | 'history'>(false)
  const [result, setResult]   = useState<SyncResult | null>(null)
  const [err, setErr]         = useState('')
  const [staleLog, setStaleLog] = useState<string[]>([])

  // ── Sync lịch sử cũ theo tháng ──
  const [histFrom, setHistFrom] = useState(() => {
    const d = new Date(); d.setMonth(d.getMonth() - 1)
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`
  })
  const [histTo,   setHistTo]   = useState(() => {
    const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`
  })
  const [histLog,  setHistLog]  = useState<string[]>([])
  const [histStop, setHistStop] = useState(false)
  const histStopRef = useRef(false)

  function genMonths(from: string, to: string): string[] {
    const months: string[] = []
    let [y, m] = from.split('-').map(Number)
    const [ty, tm] = to.split('-').map(Number)
    while (y < ty || (y === ty && m <= tm)) {
      months.push(`${y}-${String(m).padStart(2,'0')}`)
      m++; if (m > 12) { m = 1; y++ }
    }
    return months
  }

  const MAX_HIST_MONTHS = 1

  async function doHistorySync() {
    if (!histFrom || !histTo || histFrom > histTo) {
      setErr(t('Vui lòng chọn khoảng tháng hợp lệ','Please select a valid month range')); return
    }
    const months = genMonths(histFrom, histTo)
    if (months.length === 0) return
    if (months.length > MAX_HIST_MONTHS) {
      setErr(t(
        `Tối đa ${MAX_HIST_MONTHS} tháng mỗi lần để tránh quá tải CRM. Hiện tại: ${months.length} tháng.`,
        `Max ${MAX_HIST_MONTHS} months per sync to avoid CRM overload. Currently: ${months.length} months.`
      ))
      return
    }

    histStopRef.current = false
    setHistStop(false)
    setLoading('history'); setErr(''); setResult(null)
    setHistLog([t(`Bắt đầu sync ${months.length} tháng (${histFrom} → ${histTo})…`, `Starting sync of ${months.length} months (${histFrom} → ${histTo})…`)])

    let totalInserted = 0, totalUpdated = 0, totalFetched = 0
    const errors: string[] = []

    for (let i = 0; i < months.length; i++) {
      if (histStopRef.current) {
        setHistLog(p => [...p, `⛔ ${t('Đã dừng bởi người dùng','Stopped by user')}`])
        break
      }
      const ym = months[i]
      const [y, mo] = ym.split('-').map(Number)
      const lastDay = new Date(y, mo, 0).getDate()
      const startTime = `${ym}-01 00:00:00`
      const endTime   = `${ym}-${String(lastDay).padStart(2,'0')} 23:59:59`
      const progress  = `[${i+1}/${months.length}]`

      try {
        const res = await fetch('/api/repair-tracking/sync-crm', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ startTime, endTime }),
        })
        const d = await res.json()
        if (!res.ok || d.error) {
          errors.push(`${ym}: ${d.error ?? 'Lỗi không xác định'}`)
          setHistLog(p => [...p, `${progress} ❌ ${ym}: ${d.error ?? 'Error'}`])
        } else {
          // API trả về `upserted` (gộp insert+update), không tách riêng
          const ups = d.upserted ?? d.inserted ?? 0
          totalInserted += ups; totalFetched += d.total ?? 0
          setHistLog(p => [...p,
            `${progress} ✅ ${ym}: ${d.total ?? 0} từ CRM → cập nhật ${ups} bản ghi`
          ])
        }
      } catch(e) {
        errors.push(`${ym}: ${String(e)}`)
        setHistLog(p => [...p, `${progress} ❌ ${ym}: ${String(e).substring(0,60)}`])
      }

      // Delay giữa các tháng để tránh quá tải CRM
      if (i < months.length - 1 && !histStopRef.current) {
        await new Promise(r => setTimeout(r, 800))
      }
    }

    setResult({
      ok: errors.length === 0,
      total: totalFetched,
      inserted: totalInserted,
      updated: totalUpdated,
      message: t(
        `Hoàn tất ${months.length} tháng — ${totalFetched} records từ CRM, cập nhật ${totalInserted} bản ghi${errors.length > 0 ? ` (${errors.length} lỗi)` : ''}`,
        `Done ${months.length} months — ${totalFetched} from CRM, updated ${totalInserted} records${errors.length > 0 ? ` (${errors.length} errors)` : ''}`,
      ),
      errors: errors.slice(0, 5),
    })
    if (totalInserted + totalUpdated > 0) onSynced()
    setLoading(false)
  }

  async function doSync(payload: object, kind: 'new' | 'date') {
    setLoading(kind); setErr(''); setResult(null); setStaleLog([])
    try {
      const res = await fetch('/api/repair-tracking/sync-crm', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload) })
      const txt = await res.text()
      if (!txt) { setErr(`Empty response (HTTP ${res.status})`); return }
      let d: Record<string,unknown>
      try { d = JSON.parse(txt) } catch { setErr(`Parse error: ${txt.substring(0,120)}`); return }
      if (!res.ok) { setErr((d.error as string)||'Sync error'); return }
      setResult(d as SyncResult)
      if (d.ok) onSynced()
    } catch(e) { setErr(String(e)) } finally { setLoading(false) }
  }

  // Chunked stale sync — tránh timeout khi có nhiều thiết bị
  // Sửa IMEI sai bằng date-range CRM sync + match theo crm_repair_id
  async function doFixBadImeis() {
    setLoading('fix_imei'); setErr(''); setResult(null)
    setStaleLog([t('Đang tìm và sửa IMEI sai từ CRM...','Scanning and fixing bad IMEIs from CRM...')])
    try {
      const res = await fetch('/api/repair-tracking/sync-crm', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'fix_bad_imeis' }),
      })
      const d = await res.json()
      if (!res.ok || d.error) { setErr(d.error ?? 'Lỗi sửa IMEI'); setLoading(false); return }
      if (d.fixed > 0) onSynced()
      setResult({
        ok: d.ok, total: d.total, upserted: d.fixed,
        message: t(
          `Đã sửa ${d.fixed}/${d.total} IMEI sai${d.notFound > 0 ? ` (${d.notFound} không tìm thấy trong CRM)` : ''}`,
          `Fixed ${d.fixed}/${d.total} bad IMEIs${d.notFound > 0 ? ` (${d.notFound} not found in CRM)` : ''}`,
        ),
      })
      setStaleLog(p => [...p, `✅ ${t('Hoàn tất. Khoảng ngày','Done. Date range')}: ${d.dateRange ?? ''}`])
    } catch(e) { setErr(String(e)) } finally { setLoading(false) }
  }

  async function doChunkedStaleSync(mode: 'stale') {
    setLoading(mode); setErr(''); setResult(null); setStaleLog([])
    try {
      // 1. Lấy danh sách IMEI cần sync
      const res0  = await fetch('/api/repair-tracking/stale-devices')
      const data0 = await res0.json()
      const imeis = [...new Set((data0.items as {imei:string}[] ?? []).map(i => i.imei).filter(Boolean))]
      if (imeis.length === 0) {
        setResult({ ok: true, total: 0, upserted: 0, message: t('Không có thiết bị nào quá 7 ngày','No stale devices') })
        setLoading(false); return
      }
      setStaleLog([t(`Tìm thấy ${imeis.length} thiết bị cần cập nhật...`, `Found ${imeis.length} devices to update...`)])

      // 2. Chunk 10 IMEIs mỗi lần, delay 600ms giữa các batch
      const CHUNK = 10
      let totalUpserted = 0, totalChecked = 0
      const allErrors: string[] = []

      for (let i = 0; i < imeis.length; i += CHUNK) {
        const chunk = imeis.slice(i, i + CHUNK)
        const batchNum = Math.floor(i / CHUNK) + 1
        const totalBatches = Math.ceil(imeis.length / CHUNK)
        try {
          const r = await fetch('/api/repair-tracking/sync-crm', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ mode: 'refresh_selected', imeis: chunk }),
          })
          const d = await r.json()
          totalUpserted += (d.upserted ?? 0)
          totalChecked += chunk.length
          if (d.errors?.length) allErrors.push(...d.errors)
          setStaleLog(p => [...p, `[${batchNum}/${totalBatches}] ✅ ${chunk.length} IMEI → cập nhật ${d.updated??0}, thêm ${d.inserted??0}`])
        } catch (e) {
          allErrors.push(String(e))
          setStaleLog(p => [...p, `[${batchNum}/${totalBatches}] ❌ ${String(e).substring(0,60)}`])
        }
        if (i + CHUNK < imeis.length) await new Promise(r => setTimeout(r, 600))
      }

      setResult({
        ok: allErrors.length === 0,
        total: imeis.length, upserted: totalUpserted, imeiChecked: totalChecked,
        errors: allErrors.length > 0 ? allErrors.slice(0, 5) : undefined,
        message: t(`Hoàn tất ${totalChecked}/${imeis.length} thiết bị`, `Done ${totalChecked}/${imeis.length} devices`),
      })
      onSynced()
    } catch(e) { setErr(String(e)) } finally { setLoading(false) }
  }

  function ResultBadge({ r }: { r: SyncResult }) {
    const inserted = r.inserted ?? 0
    const updated  = r.updated  ?? 0
    const skipped  = r.skipped  ?? 0
    const isStale  = r.imeiChecked != null
    return (
      <div className={`rounded-xl px-4 py-3 space-y-1 ${r.ok ? 'bg-emerald-50 border border-emerald-200' : 'bg-amber-50 border border-amber-200'}`}>
        <p className={`text-sm font-medium ${r.ok ? 'text-emerald-700' : 'text-amber-700'}`}>
          {r.ok ? '✅' : '⚠'} {isStale
            ? t(`Cập nhật ${r.imeiChecked} thiết bị từ CRM`, `Updated ${r.imeiChecked} devices from CRM`)
            : t(`Đã tải ${r.total} records từ CRM`, `Loaded ${r.total} records from CRM`)}
        </p>
        <div className="flex flex-wrap gap-3 text-xs">
          <span className="text-emerald-600">
            ➕ {t('Thêm mới','New')}: <strong>{inserted}</strong>
          </span>
          <span className="text-blue-600">
            🔄 {t('Cập nhật','Updated')}: <strong>{updated}</strong>
          </span>
          <span className="text-gray-400">
            ⏭ {t('Không đổi','Unchanged')}: <strong>{skipped}</strong>
          </span>
          {r.startTime && (
            <span className="text-gray-400">
              📅 {t('Từ','From')}: {r.startTime.substring(0, 10)}
            </span>
          )}
        </div>
        {r.message && <p className="text-xs text-gray-500">{r.message}</p>}
        {r.errors   && <p className="text-xs text-red-600 mt-1">⚠ {r.errors[0]}</p>}
      </div>
    )
  }

  return (
    <div className="bg-blue-50 border border-blue-200 rounded-2xl p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={() => doSync({}, 'new')} disabled={!!loading}
          className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white text-sm rounded-xl hover:bg-blue-700 disabled:opacity-50 shadow-sm">
          {loading === 'new' ? <><span className="animate-spin inline-block">⟳</span> {t('Đang tải...','Loading...')}</> : <>⚡ {t('Sync dữ liệu mới','Sync new data')}</>}
        </button>
        <button onClick={() => doChunkedStaleSync('stale')} disabled={!!loading}
          className="flex items-center gap-2 px-4 py-2 bg-amber-500 text-white text-sm rounded-xl hover:bg-amber-600 disabled:opacity-50 shadow-sm">
          {loading === 'stale' ? <><span className="animate-spin inline-block">⟳</span> {t('Đang cập nhật...','Updating...')}</> : <>🔄 {t('Cập nhật thiết bị >7 ngày','Refresh stale >7d')}</>}
        </button>
        <button onClick={() => doFixBadImeis()} disabled={!!loading}
          title={t('Sửa thiết bị có IMEI sai (số serial 9 chữ số, bắt đầu bằng 9999...)','Fix devices with bad IMEI (9-digit serials)')}
          className="flex items-center gap-2 px-4 py-2 bg-rose-500 text-white text-sm rounded-xl hover:bg-rose-600 disabled:opacity-50 shadow-sm">
          {loading === 'fix_imei' ? <><span className="animate-spin inline-block">⟳</span> {t('Đang sửa IMEI...','Fixing IMEIs...')}</> : <>🔧 {t('Sửa IMEI sai','Fix Bad IMEIs')}</>}
        </button>
        <p className="text-xs text-blue-500">{t('Sync mới: 14 ngày gần nhất • Cập nhật: thiết bị chờ/sửa quá 7 ngày','New: last 14 days • Refresh: stale devices >7 days')}</p>
      </div>
      {staleLog.length > 0 && (
        <div className="bg-white border border-blue-100 rounded-lg p-2 max-h-28 overflow-y-auto">
          {staleLog.map((line,i) => <p key={i} className="text-xs font-mono text-gray-600">{line}</p>)}
          {!!loading && <p className="text-xs font-mono text-blue-500 animate-pulse">⏳ {t('Đang xử lý...','Processing...')}</p>}
        </div>
      )}
      <details className="group">
        <summary className="text-xs text-blue-500 cursor-pointer hover:underline list-none">▸ {t('Sync theo khoảng thời gian cụ thể','Sync by date range')}</summary>
        <div className="flex flex-wrap items-end gap-3 mt-2">
          <div><label className="block text-xs font-medium text-blue-700 mb-1">{t('Từ ngày','From')}</label>
            <input type="date" value={from} onChange={e=>setFrom(e.target.value)} className="border border-blue-200 rounded-lg px-3 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-300" />
          </div>
          <div><label className="block text-xs font-medium text-blue-700 mb-1">{t('Đến ngày','To')}</label>
            <input type="date" value={to} onChange={e=>setTo(e.target.value)} className="border border-blue-200 rounded-lg px-3 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-300" />
          </div>
          <button onClick={() => doSync({ startTime:`${from} 00:00:00`, endTime:`${to} 23:59:59` }, 'date')} disabled={!!loading}
            className="px-4 py-1.5 bg-gray-600 text-white text-sm rounded-xl hover:bg-gray-700 disabled:opacity-50">
            {loading === 'date' ? <span className="animate-spin inline-block">⟳</span> : '🔄'} {t('Đồng bộ theo ngày','Sync by date')}
          </button>
          <p className="text-xs text-gray-500 mt-1">{t('💡 Sync theo ngày sẽ tự sửa IMEI sai trong khoảng đó','💡 Date-range sync also fixes bad IMEIs in that period')}</p>
        </div>
      </details>

      {/* ── Sync lịch sử cũ theo tháng ── */}
      <details className="group">
        <summary className="text-xs text-purple-600 cursor-pointer hover:underline list-none font-medium">
          🕐 {t('Sync lịch sử cũ (theo tháng — tự động)','Sync old history (monthly — auto)')}
        </summary>
        <div className="mt-3 bg-purple-50 border border-purple-200 rounded-xl p-4 space-y-3">
          <p className="text-xs text-purple-700">
            {t('Sync 1 tháng từ CRM mỗi lần để tránh quá tải server (~30–60s mỗi lần).',
               'Syncs 1 month from CRM per run to avoid server overload (~30–60s each).')}
          </p>
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-xs font-medium text-purple-700 mb-1">{t('Từ tháng','From month')}</label>
              <input type="month" value={histFrom} onChange={e => setHistFrom(e.target.value)}
                className="border border-purple-200 rounded-lg px-3 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-purple-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-purple-700 mb-1">{t('Đến tháng','To month')}</label>
              <input type="month" value={histTo} onChange={e => setHistTo(e.target.value)}
                className="border border-purple-200 rounded-lg px-3 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-purple-300" />
            </div>
            <div className="text-xs self-end pb-2">
              {histFrom && histTo && histFrom <= histTo
                ? (() => {
                    const n = genMonths(histFrom, histTo).length
                    return n > MAX_HIST_MONTHS
                      ? <span className="text-red-500 font-semibold">⚠ {n} {t('tháng — vượt giới hạn 2','months — exceeds limit of 2')}</span>
                      : <span className="text-purple-500">≈ {n} {t('tháng','months')}</span>
                  })()
                : ''}
            </div>
          </div>
          <div className="flex gap-2">
            <button
              onClick={doHistorySync}
              disabled={!!loading}
              className="flex items-center gap-2 px-4 py-2 bg-purple-600 text-white text-sm rounded-xl hover:bg-purple-700 disabled:opacity-50 shadow-sm"
            >
              {loading === 'history'
                ? <><span className="animate-spin inline-block">⟳</span> {t('Đang sync…','Syncing…')}</>
                : <>🕐 {t('Bắt đầu sync lịch sử','Start history sync')}</>}
            </button>
            {loading === 'history' && (
              <button
                onClick={() => { histStopRef.current = true; setHistStop(true) }}
                className="px-4 py-2 bg-red-500 text-white text-sm rounded-xl hover:bg-red-600 shadow-sm"
              >
                ⛔ {t('Dừng','Stop')}
              </button>
            )}
          </div>
          {histLog.length > 0 && (
            <div className="bg-white border border-purple-100 rounded-lg p-2 max-h-48 overflow-y-auto">
              {histLog.map((line, i) => (
                <p key={i} className="text-xs font-mono text-gray-700 leading-5">{line}</p>
              ))}
              {loading === 'history' && (
                <p className="text-xs font-mono text-purple-500 animate-pulse">⏳ {t('Đang xử lý tháng tiếp theo…','Processing next month…')}</p>
              )}
            </div>
          )}
        </div>
      </details>
      {err    && <p className="text-xs text-red-600">⚠ {err}</p>}
      {result && <ResultBadge r={result} />}
    </div>
  )
}

// ── Stale Devices Panel ──────────────────────────────────────
interface StaleDevice { id: string; imei: string; product_name: string; status: string; received_at: string|null; sent_at: string|null; repair_warehouse: string|null; notes: string|null }

function StaleDevicesPanel({ onRefreshed, t }: { onRefreshed: () => void; t: (vi:string,en:string)=>string }) {
  const [items, setItems]        = useState<StaleDevice[]>([])
  const [loading, setLoading]    = useState(false)
  const [refreshing, setRefresh] = useState<string|null>(null)
  const [loaded, setLoaded]      = useState(false)
  const [result, setResult]      = useState<string>('')
  const [err, setErr]            = useState('')
  const [exporting, setExporting]  = useState(false)
  const [detailImei, setDetailImei] = useState<string|null>(null)
  // Filters
  const [fStatus,    setFStatus]    = useState('')
  const [fProduct,   setFProduct]   = useState('')
  const [fWarehouse, setFWarehouse] = useState('')
  const [fRepairWh,  setFRepairWh]  = useState('')
  const [fMinDays,   setFMinDays]   = useState('')

  async function loadStale() {
    setLoading(true); setErr(''); setResult('')
    try {
      const res = await fetch('/api/repair-tracking/stale-devices')
      const d   = await res.json()
      if (!res.ok) { setErr(d.error||'Lỗi tải dữ liệu'); return }
      setItems(d.items ?? [])
      setLoaded(true)
    } catch(e) { setErr(String(e)) } finally { setLoading(false) }
  }

  async function refreshImeis(imeis: string[], label: string) {
    setRefresh(label); setErr(''); setResult('')
    try {
      const res = await fetch('/api/repair-tracking/sync-crm', {
        method: 'POST', headers: {'Content-Type':'application/json'},
        body: JSON.stringify({ mode: 'refresh_selected', imeis }),
      })
      const d = await res.json()
      if (!res.ok) { setErr(d.error||'Sync lỗi'); return }
      setResult(t(
        `✅ CRM: ${d.total} record → cập nhật ${d.updated ?? 0}, thêm mới ${d.inserted ?? 0}, bỏ qua ${d.skipped ?? 0}`,
        `✅ CRM: ${d.total} records → updated ${d.updated ?? 0}, new ${d.inserted ?? 0}, skip ${d.skipped ?? 0}`,
      ))
      await loadStale()
      onRefreshed()
    } catch(e) { setErr(String(e)) } finally { setRefresh(null) }
  }

  async function handleExport() {
    setExporting(true)
    try {
      const params = new URLSearchParams({ stale: 'true' })
      if (fProduct)   params.set('product', fProduct)
      if (fStatus)    params.set('status', fStatus)
      if (fMinDays)   params.set('minDays', fMinDays)
      const res  = await fetch('/api/repair-tracking/export?' + params.toString())
      if (!res.ok) { setErr(t('Lỗi xuất file','Export error')); return }
      const blob = await res.blob()
      const url  = URL.createObjectURL(blob)
      const a    = document.createElement('a')
      a.href = url
      a.download = `thiet-bi-cho-sua-tre-${new Date().toISOString().split('T')[0]}.xlsx`
      a.click()
      URL.revokeObjectURL(url)
    } catch(e) { setErr(String(e)) } finally { setExporting(false) }
  }

  const daysSince = (iso: string|null) => {
    if (!iso) return null
    return Math.floor((Date.now() - new Date(iso).getTime()) / 86400000)
  }

  // Derived filter options from loaded data
  const products   = [...new Set(items.map(i => i.product_name).filter(Boolean))].sort()
  const warehouses = [...new Set(items.map(i => i.repair_warehouse).filter(Boolean))].sort() as string[]

  // Apply filters
  const displayed = items.filter(item => {
    const refDate = item.status === 'da_gui' ? item.sent_at : item.received_at
    const days    = daysSince(refDate) ?? 0
    if (fStatus    && item.status !== fStatus)                              return false
    if (fProduct   && item.product_name !== fProduct)                       return false
    if (fWarehouse && (item.repair_warehouse ?? '') !== fWarehouse)         return false
    if (fRepairWh  && (item.repair_warehouse ?? '').toLowerCase().indexOf(fRepairWh.toLowerCase()) < 0) return false
    if (fMinDays   && days < Number(fMinDays))                              return false
    return true
  })

  const hasFilter = !!(fStatus || fProduct || fWarehouse || fRepairWh || fMinDays)

  return (
    <div className="bg-amber-50 border border-amber-200 rounded-2xl overflow-hidden">
      <button
        onClick={() => { if (!loaded) loadStale(); else setLoaded(l => !l as unknown as boolean) }}
        className="w-full px-4 py-3 flex items-center justify-between text-sm font-medium text-amber-800 hover:bg-amber-100 transition-colors"
      >
        <span>⚠️ {t('Thiết bị chờ/sửa quá 7 ngày','Devices pending/in-repair >7 days')}
          {loaded && items.length > 0 && (
            <span className="ml-2 bg-amber-200 text-amber-900 text-xs px-2 py-0.5 rounded-full">
              {hasFilter ? `${displayed.length}/${items.length}` : items.length}
            </span>
          )}
        </span>
        <span className="text-amber-500">{loading ? '⟳' : loaded ? '▾' : '▸'}</span>
      </button>

      {loaded && (
        <div className="px-4 pb-4 space-y-3">
          {/* Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={loadStale} disabled={loading}
              className="px-3 py-1.5 text-xs border border-amber-300 rounded-lg text-amber-700 hover:bg-amber-100 disabled:opacity-50">
              🔄 {t('Tải lại','Reload')}
            </button>
            {displayed.length > 0 && (
              <button
                onClick={() => refreshImeis(displayed.map(i => i.imei).filter(Boolean), 'all')}
                disabled={!!refreshing}
                className="px-3 py-1.5 text-xs bg-amber-600 text-white rounded-lg hover:bg-amber-700 disabled:opacity-50 flex items-center gap-1">
                {refreshing === 'all'
                  ? <><span className="animate-spin inline-block">⟳</span> {t('Đang cập nhật...','Updating...')}</>
                  : `⚡ ${t(`Cập nhật ${displayed.length} thiết bị từ CRM`, `Refresh ${displayed.length} devices from CRM`)}`}
              </button>
            )}
            {hasFilter && (
              <button onClick={() => { setFStatus(''); setFProduct(''); setFWarehouse(''); setFRepairWh(''); setFMinDays('') }}
                className="px-3 py-1.5 text-xs border border-gray-200 rounded-lg text-gray-500 hover:bg-gray-50">
                ✕ {t('Xoá lọc','Clear filters')}
              </button>
            )}
            <button onClick={handleExport} disabled={exporting || displayed.length === 0}
              className="ml-auto flex items-center gap-1.5 px-3 py-1.5 text-xs bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 disabled:opacity-50">
              {exporting
                ? <><span className="animate-spin inline-block">⟳</span> {t('Đang xuất...','Exporting...')}</>
                : <>⬇ {t(`Xuất Excel (${displayed.length})`, `Export Excel (${displayed.length})`)}</>}
            </button>
          </div>

          {/* Filters */}
          <div className="flex flex-wrap gap-2">
            {/* Trạng thái */}
            <select value={fStatus} onChange={e => setFStatus(e.target.value)}
              className="border border-amber-200 rounded-lg px-2 py-1.5 text-xs bg-white focus:outline-none focus:ring-1 focus:ring-amber-300">
              <option value="">{t('Tất cả trạng thái','All statuses')}</option>
              <option value="cho_gui">{t('Chờ gửi sửa','Pending Send')}</option>
              <option value="da_gui">{t('Đang sửa','In Repair')}</option>
            </select>
            {/* Loại thiết bị */}
            <select value={fProduct} onChange={e => setFProduct(e.target.value)}
              className="border border-amber-200 rounded-lg px-2 py-1.5 text-xs bg-white focus:outline-none focus:ring-1 focus:ring-amber-300 max-w-[160px]">
              <option value="">{t('Tất cả loại TB','All devices')}</option>
              {products.map(p => <option key={p} value={p}>{p}</option>)}
            </select>
            {/* Kho sửa */}
            <select value={fWarehouse} onChange={e => setFWarehouse(e.target.value)}
              className="border border-amber-200 rounded-lg px-2 py-1.5 text-xs bg-white focus:outline-none focus:ring-1 focus:ring-amber-300 max-w-[160px]">
              <option value="">{t('Tất cả kho sửa','All repair wh.')}</option>
              {warehouses.map(w => <option key={w} value={w}>{w}</option>)}
            </select>
            {/* Số ngày tối thiểu */}
            <select value={fMinDays} onChange={e => setFMinDays(e.target.value)}
              className="border border-amber-200 rounded-lg px-2 py-1.5 text-xs bg-white focus:outline-none focus:ring-1 focus:ring-amber-300">
              <option value="">{t('Mọi số ngày','Any days')}</option>
              <option value="7">{t('> 7 ngày','> 7 days')}</option>
              <option value="14">{t('> 14 ngày','> 14 days')}</option>
              <option value="30">{t('> 30 ngày','> 30 days')}</option>
              <option value="60">{t('> 60 ngày','> 60 days')}</option>
            </select>
          </div>

          {err    && <p className="text-xs text-red-600">⚠ {err}</p>}
          {result && <p className="text-xs text-emerald-700">{result}</p>}

          {displayed.length === 0 ? (
            <p className="text-xs text-amber-600 py-2">
              {hasFilter
                ? t('Không có thiết bị nào khớp bộ lọc','No devices match the filters')
                : t('Không có thiết bị nào chờ/sửa quá 7 ngày 👍','No devices pending/in-repair for over 7 days 👍')}
            </p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-amber-200 bg-white">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-amber-100 bg-amber-50 text-amber-700 uppercase tracking-wide">
                    <th className="px-3 py-2">{t('IMEI','IMEI')}</th>
                    <th className="px-3 py-2">{t('Thiết bị','Device')}</th>
                    <th className="px-3 py-2">{t('Trạng thái','Status')}</th>
                    <th className="px-3 py-2">{t('Ngày tham chiếu','Ref. Date')}</th>
                    <th className="px-3 py-2">{t('Số ngày','Days')}</th>
                    <th className="px-3 py-2">{t('Kho sửa','Repair Wh.')}</th>
                    <th className="px-3 py-2">{t('CRM','CRM')}</th>
                  </tr>
                </thead>
                <tbody>
                  {displayed.map(item => {
                    const refDate      = item.status === 'da_gui' ? item.sent_at : item.received_at
                    const days         = daysSince(refDate)
                    const isRefreshing = refreshing === item.imei
                    return (
                      <tr key={item.id} onClick={() => setDetailImei(item.imei)}
                        className="border-b border-amber-50 hover:bg-amber-100 cursor-pointer">
                        <td className="px-3 py-2 font-mono text-gray-700">{item.imei}</td>
                        <td className="px-3 py-2 text-gray-600">{item.product_name}</td>
                        <td className="px-3 py-2">
                          <span className={`px-2 py-0.5 rounded-full text-xs border ${
                            item.status === 'cho_gui'
                              ? 'bg-amber-100 text-amber-800 border-amber-300'
                              : 'bg-blue-100 text-blue-800 border-blue-300'
                          }`}>
                            {item.status === 'cho_gui' ? t('Chờ gửi','Pending') : t('Đang sửa','In Repair')}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-gray-500">
                          <span className="text-gray-400 text-xs mr-1">
                            {item.status === 'da_gui' ? t('Gửi:','Sent:') : t('Nhận:','Rcv:')}
                          </span>
                          {refDate ? new Date(refDate).toLocaleDateString('vi-VN') : '—'}
                        </td>
                        <td className="px-3 py-2">
                          <span className={`font-semibold ${(days??0) > 30 ? 'text-red-600' : (days??0) > 14 ? 'text-orange-500' : 'text-amber-700'}`}>
                            {days != null ? `${days}d` : '—'}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-gray-500">{item.repair_warehouse ?? '—'}</td>
                        <td className="px-3 py-2">
                          <button
                            onClick={e => { e.stopPropagation(); refreshImeis([item.imei], item.imei) }}
                            disabled={!!refreshing}
                            className="px-2 py-1 text-xs bg-blue-50 text-blue-700 rounded-lg hover:bg-blue-100 border border-blue-200 disabled:opacity-50 flex items-center gap-1">
                            {isRefreshing ? <span className="animate-spin inline-block">⟳</span> : '🔄'}
                            Sync
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
      {detailImei && (
        <StaleDeviceDetailModal imei={detailImei} onClose={() => setDetailImei(null)} t={t} />
      )}
    </div>
  )
}

function StaleDeviceDetailModal({ imei, onClose, t }: { imei: string; onClose: () => void; t: (vi:string,en:string)=>string }) {
  const [records, setRecords] = useState<RepairItem[]>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr]         = useState('')

  useEffect(() => {
    fetch(`/api/repair-tracking?imei=${encodeURIComponent(imei)}&limit=50`)
      .then(r => r.json())
      .then(d => { setRecords(d.items ?? []); setLoading(false) })
      .catch(e => { setErr(String(e)); setLoading(false) })
  }, [imei])

  const fmtDate = (iso: string|null) => {
    if (!iso) return '—'
    const d = new Date(iso)
    return `${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}/${d.getFullYear()}`
  }

  const STATUS_LABEL: Record<string,string> = {
    cho_gui: t('Chờ gửi','Pending'), da_gui: t('Đang sửa','In Repair'), da_sua_xong: t('Đã sửa xong','Completed')
  }
  const STATUS_COLOR: Record<string,string> = {
    cho_gui: 'bg-amber-100 text-amber-800 border-amber-300',
    da_gui: 'bg-blue-100 text-blue-800 border-blue-300',
    da_sua_xong: 'bg-emerald-100 text-emerald-800 border-emerald-300',
  }

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[85vh] flex flex-col" onClick={e => e.stopPropagation()}>
        {/* Header */}
        <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-base font-semibold text-gray-800">
              🔧 {t('Lịch sử sửa chữa','Repair History')}
            </h2>
            <p className="text-xs text-gray-400 font-mono mt-0.5">{imei}</p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-xl leading-none">✕</button>
        </div>

        {/* Body */}
        <div className="overflow-y-auto flex-1 px-6 py-4">
          {loading && <p className="text-sm text-gray-400 text-center py-8">{t('Đang tải...','Loading...')}</p>}
          {err     && <p className="text-sm text-red-500 text-center py-8">⚠ {err}</p>}
          {!loading && records.length === 0 && (
            <p className="text-sm text-gray-400 text-center py-8">{t('Không có lịch sử','No history found')}</p>
          )}
          {records.length > 0 && (
            <div className="space-y-3">
              {records.map((r, idx) => (
                <div key={r.id} className="border border-gray-100 rounded-xl p-4 space-y-2 hover:border-gray-200 transition-colors">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <span className="text-xs font-medium text-gray-500">
                      {t('Lần','Repair')} #{records.length - idx}
                    </span>
                    <span className={`px-2 py-0.5 rounded-full text-xs border ${STATUS_COLOR[r.status] ?? 'bg-gray-100 text-gray-600'}`}>
                      {STATUS_LABEL[r.status] ?? r.status}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-xs">
                    <div><span className="text-gray-400">{t('Nhận về kho','Received')}: </span><span className="text-gray-700">{fmtDate(r.received_at)}</span></div>
                    <div><span className="text-gray-400">{t('Gửi sửa','Sent')}: </span><span className="text-gray-700">{fmtDate(r.sent_at)}</span></div>
                    <div><span className="text-gray-400">{t('Hoàn thành','Completed')}: </span><span className="text-gray-700">{fmtDate(r.completed_at)}</span></div>
                    <div><span className="text-gray-400">{t('Kho sửa','Warehouse')}: </span><span className="text-gray-700">{r.repair_warehouse ?? '—'}</span></div>
                    {r.sender_name    && <div><span className="text-gray-400">{t('Người gửi','Sent by')}: </span><span className="text-gray-700">{r.sender_name}</span></div>}
                    {r.completer_name && <div><span className="text-gray-400">{t('Người hoàn thành','Completed by')}: </span><span className="text-gray-700">{r.completer_name}</span></div>}
                    {r.finish_reason  && <div className="col-span-2"><span className="text-gray-400">{t('Kết quả','Result')}: </span><span className="text-gray-700">{r.finish_reason}</span></div>}
                  </div>
                  {r.notes && (
                    <p className="text-xs text-gray-500 bg-gray-50 rounded-lg px-3 py-2 border border-gray-100">
                      📝 {r.notes}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function SendModal({ item, onClose, onSaved, t }: { item:RepairItem; onClose:()=>void; onSaved:()=>void; t:(vi:string,en:string)=>string }) {
  const [warehouse, setWarehouse] = useState(REPAIR_WAREHOUSES[0])
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState('')
  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault(); setLoading(true); setErr('')
    const res = await fetch(`/api/repair-tracking/${item.id}`, { method:'PATCH', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ action:'send', repair_warehouse:warehouse }) })
    const d = await res.json(); setLoading(false)
    if (!res.ok) { setErr(d.error||'Error'); return }
    onSaved()
  }
  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm">
        <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
          <h2 className="text-base font-semibold text-gray-800">{t('Gửi sửa chữa','Send for Repair')}</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-xl">✕</button>
        </div>
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="bg-gray-50 rounded-lg p-3 text-sm">
            <p className="font-medium text-gray-700">{item.product_name}</p>
            <p className="text-gray-500 font-mono text-xs mt-0.5">{item.imei}</p>
          </div>
          <div><label className="block text-xs font-medium text-gray-600 mb-1">{t('Kho sửa chữa *','Repair Warehouse *')}</label>
            <select value={warehouse} onChange={e=>setWarehouse(e.target.value)} className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-300">
              {REPAIR_WAREHOUSES.map(w=><option key={w} value={w}>{w}</option>)}
            </select>
          </div>
          {err && <p className="text-xs text-red-500">{err}</p>}
          <div className="flex gap-2 justify-end pt-2">
            <button type="button" onClick={onClose} className="px-4 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg">{t('Hủy','Cancel')}</button>
            <button type="submit" disabled={loading} className="px-5 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50">
              {loading ? t('Đang gửi...','Sending...') : t('Xác nhận gửi sửa','Confirm Send')}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

function CompleteModal({ item, onClose, onSaved, t }: { item:RepairItem; onClose:()=>void; onSaved:()=>void; t:(vi:string,en:string)=>string }) {
  const [reason, setReason] = useState<FinishReason>('sua_xong')
  const [notes, setNotes]   = useState(item.notes??'')
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState('')
  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault(); setLoading(true); setErr('')
    const res = await fetch(`/api/repair-tracking/${item.id}`, { method:'PATCH', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ action:'complete', finish_reason:reason, notes }) })
    const d = await res.json(); setLoading(false)
    if (!res.ok) { setErr(d.error||'Error'); return }
    onSaved()
  }
  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md">
        <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
          <h2 className="text-base font-semibold text-gray-800">{t('Đã sửa chữa & Nhận về','Repair Complete & Return')}</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-xl">✕</button>
        </div>
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="bg-gray-50 rounded-lg p-3 text-sm">
            <p className="font-medium text-gray-700">{item.product_name}</p>
            <p className="text-gray-500 font-mono text-xs mt-0.5">{item.imei}</p>
            {item.repair_warehouse && <p className="text-xs text-blue-600 mt-0.5">📦 {item.repair_warehouse}</p>}
          </div>
          <div><label className="block text-xs font-medium text-gray-600 mb-1">{t('Lý do hoàn thành *','Completion reason *')}</label>
            <select value={reason} onChange={e=>setReason(e.target.value as FinishReason)} className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-300">
              {(Object.keys(FINISH_REASON_LABEL) as FinishReason[]).map(r=><option key={r} value={r}>{FINISH_REASON_LABEL[r]}</option>)}
            </select>
            <p className="text-xs text-gray-400 mt-1">{FINISH_REASON_DEST[reason]}</p>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              {t('Ghi chú (dùng #hashtag để phân loại lỗi)','Notes (use #hashtag to categorize errors)')}
            </label>
            <textarea value={notes} onChange={e=>setNotes(e.target.value)} rows={3}
              placeholder="#gsm #power #config ..."
              className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-300 resize-none" />
          </div>
          {err && <p className="text-xs text-red-500">{err}</p>}
          <div className="flex gap-2 justify-end pt-2">
            <button type="button" onClick={onClose} className="px-4 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg">{t('Hủy','Cancel')}</button>
            <button type="submit" disabled={loading} className="px-5 py-2 text-sm bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 disabled:opacity-50">
              {loading ? t('Đang lưu...','Saving...') : t('Xác nhận hoàn thành','Confirm Complete')}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

function StatsBar({ counts, t }: { counts: StatusCounts; t:(vi:string,en:string)=>string }) {
  const stats = [
    { label: t('Chờ gửi sửa','Pending'),   value: counts.cho_gui,     color:'bg-amber-50 border-amber-200 text-amber-800' },
    { label: t('Đang sửa','In Repair'),     value: counts.da_gui,      color:'bg-blue-50 border-blue-200 text-blue-800' },
    { label: t('Hoàn thành','Completed'),   value: counts.da_sua_xong, color:'bg-emerald-50 border-emerald-200 text-emerald-800' },
    { label: 'Old Device',                  value: counts.old_device,  color:'bg-gray-50 border-gray-200 text-gray-700' },
    { label: 'Scrap',                       value: counts.scrap,       color:'bg-red-50 border-red-200 text-red-700' },
    { label: 'Supplier',                    value: counts.supplier,    color:'bg-purple-50 border-purple-200 text-purple-700' },
  ]
  return (
    <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
      {stats.map(s=>(
        <div key={s.label} className={`rounded-xl border px-3 py-2 text-center ${s.color}`}>
          <p className="text-xl font-bold">{s.value}</p>
          <p className="text-xs mt-0.5">{s.label}</p>
        </div>
      ))}
    </div>
  )
}

function RepairRow({ item, onAction, onSynced, t }: { item:RepairItem; onAction:(item:RepairItem,act:'send'|'complete')=>void; onSynced:()=>void; t:(vi:string,en:string)=>string }) {
  const repairDays = daysBetween(item.sent_at, item.completed_at)
  const waitDays   = daysBetween(item.received_at, item.sent_at)
  const statusLabel = t(STATUS_LABEL_VI[item.status], STATUS_LABEL_EN[item.status])
  const tags = item.notes?.match(/#([^\s#,;.!?()[\]{}"']+)/g) ?? []
  const [syncing, setSyncing]       = useState(false)
  const [syncMsg, setSyncMsg]       = useState('')
  const [editingImei, setEditingImei] = useState(false)
  const [imeiInput, setImeiInput]   = useState('')
  const [savingImei, setSavingImei] = useState(false)
  const [imeiMsg, setImeiMsg]       = useState('')
  const isBadImei = item.imei && /^9{5,}/.test(item.imei)

  async function handleSyncCRM() {
    setSyncing(true); setSyncMsg('')
    try {
      // Khi IMEI sai (999999xxx): tra CRM theo crm_repair_id để lấy đúng mã thiết bị
      const mode = /^9{5,}/.test(item.imei ?? '') ? 'fix_bad_imeis' : 'refresh_selected'
      const body = mode === 'fix_bad_imeis'
        ? { mode }
        : { mode, imeis: [item.imei] }
      const res = await fetch('/api/repair-tracking/sync-crm', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const d = await res.json()
      if (d.ok || d.fixed > 0) { setSyncMsg(t('✅ Đã cập nhật','✅ Updated')); onSynced() }
      else setSyncMsg(`⚠ ${d.error ?? t('Lỗi sync','Sync error')}`)
    } catch(e) { setSyncMsg(`❌ ${String(e)}`) } finally { setSyncing(false) }
    setTimeout(() => setSyncMsg(''), 3000)
  }

  async function handleSaveImei() {
    const v = imeiInput.trim()
    if (v.length < 4) { setImeiMsg(t('⚠ Mã thiết bị phải ít nhất 4 ký tự','⚠ Device code must be at least 4 chars')); return }
    setSavingImei(true); setImeiMsg('')
    try {
      const res = await fetch(`/api/repair-tracking/${item.id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imei: v }),
      })
      const d = await res.json()
      if (res.ok) { setImeiMsg('✅'); setEditingImei(false); onSynced() }
      else setImeiMsg(`⚠ ${d.error ?? 'Lỗi lưu'}`)
    } catch(e) { setImeiMsg(`❌ ${String(e)}`) } finally { setSavingImei(false) }
    setTimeout(() => setImeiMsg(''), 3000)
  }

  return (
    <tr className={`border-b border-gray-100 hover:bg-gray-50 transition-colors ${isBadImei ? 'bg-rose-50' : ''}`}>
      <td className="px-4 py-3">
        <p className="text-sm font-medium text-gray-800">{item.product_name}</p>
        {editingImei ? (
          <div className="flex flex-col gap-1 mt-1">
            <input autoFocus value={imeiInput} onChange={e=>setImeiInput(e.target.value)}
              onKeyDown={e=>{ if(e.key==='Enter') handleSaveImei(); if(e.key==='Escape') setEditingImei(false) }}
              placeholder="Nhập IMEI (14-16 số)" maxLength={16}
              className="text-xs font-mono border border-rose-300 rounded px-1 py-0.5 w-36 focus:outline-none focus:ring-1 focus:ring-rose-400" />
            <div className="flex gap-1">
              <button onClick={handleSaveImei} disabled={savingImei}
                className="px-1.5 py-0.5 text-xs bg-emerald-500 text-white rounded hover:bg-emerald-600 disabled:opacity-50">
                {savingImei ? '…' : '✓'}
              </button>
              <button onClick={()=>setEditingImei(false)}
                className="px-1.5 py-0.5 text-xs bg-gray-200 text-gray-600 rounded hover:bg-gray-300">✕</button>
            </div>
            {imeiMsg && <span className="text-xs text-rose-600">{imeiMsg}</span>}
          </div>
        ) : (
          <p className={`text-xs font-mono ${isBadImei ? 'text-rose-500 font-semibold' : 'text-gray-400'}`}>
            {item.imei}
            {isBadImei && (
              <button onClick={()=>{ setImeiInput(item.imei||''); setEditingImei(true) }}
                className="ml-1 text-rose-400 hover:text-rose-600" title={t('Sửa IMEI thủ công','Edit IMEI manually')}>✏️</button>
            )}
          </p>
        )}
        {item.crm_repair_id && <p className="text-xs text-blue-400">CRM#{item.crm_repair_id}</p>}
      </td>
      <td className="px-4 py-3">
        <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${STATUS_COLOR[item.status]}`}>{statusLabel}</span>
      </td>
      <td className="px-4 py-3 text-xs text-gray-600">
        <div>{fmtDate(item.received_at)}</div>
        {item.receiver_name && <div className="text-gray-400">{item.receiver_name}</div>}
      </td>
      <td className="px-4 py-3 text-xs text-gray-600">
        {item.sent_at ? (<><div>{fmtDate(item.sent_at)}</div>
          {item.sender_name && <div className="text-gray-400">{item.sender_name}</div>}
          {item.repair_warehouse && <div className="text-blue-500">{item.repair_warehouse}</div>}
          {waitDays!==null && <div className="text-amber-500">{waitDays}d {t('chờ','wait')}</div>}
        </>) : '—'}
      </td>
      <td className="px-4 py-3 text-xs text-gray-600">
        {item.completed_at ? (<><div>{fmtDate(item.completed_at)}</div>
          {item.completer_name && <div className="text-gray-400">{item.completer_name}</div>}
          {repairDays!==null && <div className="text-purple-500">{repairDays}d {t('sửa','repair')}</div>}
        </>) : '—'}
      </td>
      <td className="px-4 py-3 text-xs">
        {item.finish_reason && (<><p className="text-gray-700">{FINISH_REASON_LABEL[item.finish_reason]}</p>
          {item.destination && <p className={`font-medium ${DEST_COLOR[item.destination]}`}>{DEST_LABEL[item.destination]}</p>}
        </>)}
      </td>
      <td className="px-4 py-3 text-xs text-gray-500 max-w-[160px]">
        {tags.length > 0 ? (
          <div className="space-y-0.5">
            {tags.slice(0,3).map(tag=>(
              <span key={tag} className="inline-block bg-indigo-50 text-indigo-600 rounded px-1 mr-0.5 text-xs">{tag}</span>
            ))}
            {tags.length > 3 && <span className="text-gray-400">+{tags.length-3}</span>}
          </div>
        ) : <span className="text-gray-300 italic text-xs">{item.notes?.substring(0,40) || '—'}</span>}
      </td>
      <td className="px-4 py-3">
        <div className="flex flex-col gap-1 items-start">
          {item.status==='cho_gui' && <button onClick={()=>onAction(item,'send')} className="px-2 py-1 text-xs bg-blue-50 text-blue-700 rounded-lg hover:bg-blue-100 border border-blue-200 whitespace-nowrap">{t('Gửi sửa','Send')}</button>}
          {item.status==='da_gui'  && <button onClick={()=>onAction(item,'complete')} className="px-2 py-1 text-xs bg-emerald-50 text-emerald-700 rounded-lg hover:bg-emerald-100 border border-emerald-200 whitespace-nowrap">{t('Nhận về','Return')}</button>}
          {item.crm_repair_id && (
            <button onClick={handleSyncCRM} disabled={syncing}
              className="px-2 py-1 text-xs bg-indigo-50 text-indigo-700 rounded-lg hover:bg-indigo-100 border border-indigo-200 whitespace-nowrap disabled:opacity-50">
              {syncing ? <span className="animate-spin inline-block">⟳</span> : '🔄'} {t('Đồng bộ CRM','Sync CRM')}
            </button>
          )}
          {syncMsg && <span className="text-xs text-emerald-600">{syncMsg}</span>}
        </div>
      </td>
    </tr>
  )
}

type TrendView = 'cloud' | 'weekly_tag' | 'monthly_tag' | 'weekly_device' | 'monthly_device' | 'device_week' | 'device_month'

function HashtagSection({ t, onFilterByTag }: { t:(vi:string,en:string)=>string; onFilterByTag:(tag:string)=>void }) {
  const [data, setData]           = useState<HashtagData|null>(null)
  const [loading, setLoading]     = useState(true)
  const [selected, setSelected]   = useState<string|null>(null)
  const [view, setView]           = useState<TrendView>('cloud')
  const [selDevice, setSelDevice] = useState<string>('')

  useEffect(() => {
    fetch('/api/repair-tracking/hashtags').then(r=>r.json()).then(d=>{setData(d);setLoading(false)}).catch(()=>setLoading(false))
  }, [])

  if (loading) return <div className="py-6 text-center text-sm text-gray-400">{t('Đang tải hashtag...','Loading hashtags...')}</div>
  if (!data || data.tags.length === 0) return (
    <div className="bg-white border border-gray-200 rounded-2xl p-6 text-center text-sm text-gray-400">
      <p className="text-2xl mb-2">🏷</p>
      <p>{t('Chưa có hashtag nào','No hashtags found')}</p>
      <p className="text-xs mt-1 text-gray-300">{t('Kỹ thuật ghi #tag vào ghi chú khi sửa chữa','Technicians add #tags to notes when completing repairs')}</p>
    </div>
  )

  const maxCount = data.tags[0]?.count ?? 1
  const selectedEntry = selected ? data.tags.find(x=>x.tag===selected) : null

  const VIEWS: { key: TrendView; label: string }[] = [
    { key: 'cloud',          label: t('Tổng quan','Overview') },
    { key: 'weekly_tag',     label: t('Tuần / Lỗi','Week / Lỗi') },
    { key: 'monthly_tag',    label: t('Tháng / Lỗi','Month / Lỗi') },
    { key: 'device_week',    label: t('TB / Tuần','TB / Tuần') },
    { key: 'device_month',   label: t('TB / Tháng','TB / Tháng') },
    { key: 'weekly_device',  label: t('Tổng TB / Tuần','TB tổng / Tuần') },
    { key: 'monthly_device', label: t('Tổng TB / Tháng','TB tổng / Tháng') },
  ]

  // Device×tag views use a selected device
  const isDeviceTagView = view === 'device_week' || view === 'device_month'
  const activeDevice = selDevice || (data.topDevices[0] ?? '')

  const trendData = view === 'weekly_tag'     ? data.weeklyTrends
                  : view === 'monthly_tag'    ? data.monthlyTrends
                  : view === 'weekly_device'  ? data.weeklyDeviceTrends
                  : view === 'monthly_device' ? data.monthlyDeviceTrends
                  : view === 'device_week'    ? (data.deviceWeeklyTagTrends[activeDevice] ?? [])
                  : view === 'device_month'   ? (data.deviceMonthlyTagTrends[activeDevice] ?? [])
                  : null

  const trendKeys = (view === 'weekly_device' || view === 'monthly_device')
    ? data.topDevices
    : data.topTags
  const palette = (view === 'weekly_device' || view === 'monthly_device')
    ? DEV_PALETTE : TAG_PALETTE

  // Format X-axis label: "2026-W35" → "W35", "2026-08" → "T8"
  const fmtPeriod = (p: string) => {
    if (/W\d+$/.test(p)) return p.split('-')[1]          // W35
    const [, m] = p.split('-')
    return `T${parseInt(m)}`                              // T8
  }

  return (
    <div className="space-y-4">
      {/* Header + view tabs */}
      <div className="bg-white border border-indigo-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-gray-700">🏷 {t('Phân tích lỗi theo hashtag','Error Analysis by Hashtag')}</h3>
            <p className="text-xs text-gray-400 mt-0.5">
              {data.tags.length} {t('loại lỗi','error types')} · {data.totalWithNotes.toLocaleString()} {t('thiết bị có ghi chú','records with notes')}
            </p>
          </div>
          <div className="flex flex-wrap gap-1">
            {VIEWS.map(v => (
              <button key={v.key} onClick={() => { setView(v.key); setSelected(null) }}
                className={`text-xs px-3 py-1 rounded-lg border transition-all ${view===v.key?'bg-indigo-600 text-white border-indigo-600':'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'}`}>
                {v.label}
              </button>
            ))}
          </div>
        </div>

        {/* Tag cloud view */}
        {view === 'cloud' && (
          <>
            <div className="p-5">
              <div className="flex flex-wrap gap-2">
                {data.tags.map(entry => {
                  const size = 0.75 + (entry.count / maxCount) * 0.5
                  const isActive = selected === entry.tag
                  return (
                    <button key={entry.tag} onClick={() => { setSelected(isActive ? null : entry.tag) }}
                      style={{ fontSize: `${size}rem` }}
                      className={`px-2 py-0.5 rounded-lg border transition-all ${isActive?'bg-indigo-600 text-white border-indigo-600 shadow-md':'bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100'}`}>
                      #{entry.tag}<span className="ml-1 text-xs opacity-70">{entry.count}</span>
                    </button>
                  )
                })}
              </div>
            </div>
            {selectedEntry && (
              <div className="border-t border-gray-100 bg-indigo-50 p-5">
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <span className="text-sm font-bold text-indigo-800">#{selectedEntry.tag}</span>
                    <span className="text-xs text-indigo-600 ml-2">{selectedEntry.count} {t('lần','occurrences')} · {selectedEntry.deviceCount} {t('thiết bị','devices')}</span>
                  </div>
                  <button onClick={() => { onFilterByTag(selectedEntry.tag); setSelected(null) }}
                    className="text-xs px-3 py-1 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700">
                    🔍 {t('Lọc danh sách','Filter list')}
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <p className="text-xs font-medium text-gray-600 mb-2">{t('Thiết bị hay gặp','Devices most affected')}</p>
                    <div className="space-y-1">
                      {selectedEntry.topProducts.map(p=>(
                        <div key={p.product_name} className="flex justify-between text-xs">
                          <span className="text-gray-700 truncate">{p.product_name}</span>
                          <span className="text-indigo-600 font-medium ml-2">{p.count}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-gray-600 mb-2">{t('Trạng thái sửa chữa','Repair Status')}</p>
                    <div className="space-y-1">
                      {Object.entries(selectedEntry.statuses).map(([s, cnt])=>(
                        <div key={s} className="flex justify-between text-xs">
                          <span className="text-gray-700">{STATUS_LABEL_VI[s as RepairStatus] ?? s}</span>
                          <span className="text-gray-600 font-medium">{cnt}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {/* Trend chart views */}
        {trendData && trendData.length > 0 && (
          <div className="p-5">
            {/* Device selector for device×tag views */}
            {isDeviceTagView && (
              <div className="flex items-center gap-2 mb-3">
                <span className="text-xs text-gray-500">{t('Thiết bị:','Device:')}</span>
                <div className="flex flex-wrap gap-1">
                  {data.topDevices.map(dev => (
                    <button key={dev}
                      onClick={() => setSelDevice(dev)}
                      className={`text-[10px] px-2 py-0.5 rounded-full border transition-all truncate max-w-[160px] ${
                        (selDevice || data.topDevices[0]) === dev
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'
                      }`}>
                      {dev}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <p className="text-xs text-gray-400 mb-3">
              {isDeviceTagView
                ? <><strong className="text-indigo-600">{activeDevice}</strong>{' — '}{view === 'device_week' ? t('lỗi theo tuần','errors by week') : t('lỗi theo tháng','errors by month')}</>
                : <>
                    {(view === 'weekly_tag' || view === 'weekly_device') ? t('Theo tuần','By week') : t('Theo tháng','By month')}
                    {' — '}
                    {(view === 'weekly_tag' || view === 'monthly_tag') ? t('phân theo loại lỗi','by error tag') : t('phân theo thiết bị','by device')}
                  </>
              }
            </p>
            <ResponsiveContainer width="100%" height={280}>
              <LineChart data={trendData} margin={{ top: 4, right: 8, left: -10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                <XAxis dataKey="period" tickFormatter={fmtPeriod} tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip
                  formatter={(val: number, name: string) => [val, `#${name}`]}
                  labelFormatter={(l: string) => (view === 'weekly_tag' || view === 'weekly_device' || view === 'device_week') ? `Tuần ${l}` : `Tháng ${l}`}
                />
                <Legend formatter={(v: string) => `#${v}`} iconType="circle" wrapperStyle={{ fontSize: 11 }} />
                {trendKeys.map((key, i) => (
                  <Line key={key} type="monotone" dataKey={key}
                    stroke={palette[i % palette.length]}
                    dot={false} strokeWidth={2} />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
        {trendData && trendData.length === 0 && (
          <div className="p-5 text-center text-sm text-gray-400">{t('Chưa có dữ liệu xu hướng','No trend data yet')}</div>
        )}
      </div>

      {/* Top 10 bar chart (always shown) */}
      <div className="bg-white border border-gray-200 rounded-2xl p-5">
        <h4 className="text-xs font-semibold text-gray-600 mb-3 uppercase tracking-wide">{t('Top 10 lỗi phổ biến','Top 10 Common Errors')}</h4>
        <div className="space-y-2">
          {data.tags.slice(0,10).map(entry=>(
            <div key={entry.tag} className="flex items-center gap-3">
              <span className="text-xs text-indigo-600 font-mono w-36 truncate">#{entry.tag}</span>
              <div className="flex-1 bg-gray-100 rounded-full h-2">
                <div className="bg-indigo-500 h-2 rounded-full" style={{ width:`${entry.count/maxCount*100}%` }} />
              </div>
              <span className="text-xs text-gray-500 w-12 text-right">{entry.count} {t('lần','×')}</span>
              <span className="text-xs text-gray-400 w-20 text-right">{entry.deviceCount} {t('TB','devices')}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Monthly bar chart for top devices */}
      {data.monthlyDeviceTrends.length > 0 && (
        <div className="bg-white border border-gray-200 rounded-2xl p-5">
          <h4 className="text-xs font-semibold text-gray-600 mb-1 uppercase tracking-wide">{t('Lỗi theo thiết bị từng tháng','Errors by Device per Month')}</h4>
          <p className="text-xs text-gray-400 mb-3">{t('Top 6 thiết bị hay gặp lỗi nhất','Top 6 most error-prone devices')}</p>
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={data.monthlyDeviceTrends} margin={{ top: 4, right: 8, left: -10, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
              <XAxis dataKey="period" tickFormatter={fmtPeriod} tick={{ fontSize: 11 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
              <Tooltip labelFormatter={(l: string) => `Tháng ${l}`} />
              <Legend iconType="square" wrapperStyle={{ fontSize: 11 }} />
              {data.topDevices.map((dev, i) => (
                <Bar key={dev} dataKey={dev} stackId="a"
                  fill={DEV_PALETTE[i % DEV_PALETTE.length]} />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  )
}

function FailureProductTable({ products, t }: { products: InventoryStats['byProduct']; t:(vi:string,en:string)=>string }) {
  const [search, setSearch]       = useState('')
  const [minImport, setMinImport] = useState(0)
  const [hidden, setHidden]       = useState<Set<string>>(new Set())
  useEffect(() => {
    try { const s=localStorage.getItem(HIDDEN_KEY); if (s) setHidden(new Set(JSON.parse(s))) } catch {/**/}
  }, [])
  const [showHidden, setShowHidden] = useState(false)

  function toggleHide(name: string) {
    setHidden(prev=>{
      const next=new Set(prev); if(next.has(name)) next.delete(name); else next.add(name)
      try { localStorage.setItem(HIDDEN_KEY, JSON.stringify([...next])) } catch {/**/}
      return next
    })
  }
  function clearHidden() { setHidden(new Set()); try { localStorage.removeItem(HIDDEN_KEY) } catch {/**/} }

  const filtered = products.filter(p=>{
    if (!showHidden && hidden.has(p.product_name)) return false
    if (search && !p.product_name.toLowerCase().includes(search.toLowerCase())) return false
    if (minImport>0 && p.total_imported<minImport) return false
    return true
  })

  return (
    <div className="bg-white border border-gray-200 rounded-2xl overflow-hidden">
      <div className="px-5 py-4 border-b border-gray-100 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-gray-700">{t('Tỉ lệ lỗi theo loại thiết bị','Failure Rate by Device Type')}</h3>
            <p className="text-xs text-gray-400 mt-0.5">{t('hiển thị','showing')} {filtered.length}/{products.length} {t('loại','types')}</p>
          </div>
          {hidden.size>0 && (
            <div className="flex items-center gap-2">
              <button onClick={()=>setShowHidden(s=>!s)} className="text-xs text-gray-400 hover:text-gray-600 border border-gray-200 rounded-lg px-2 py-1">
                {showHidden ? t('Ẩn đã ẩn','Hide hidden') : `👁 ${t('Xem','View')} ${hidden.size} ${t('đã ẩn','hidden')}`}
              </button>
              <button onClick={clearHidden} className="text-xs text-red-400 hover:text-red-600 border border-red-200 rounded-lg px-2 py-1">{t('Bỏ ẩn tất cả','Show all')}</button>
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <input value={search} onChange={e=>setSearch(e.target.value)} placeholder={`🔍 ${t('Tìm loại thiết bị...','Search device type...')}`}
            className="border border-gray-200 rounded-lg px-3 py-1.5 text-xs w-52 focus:outline-none focus:ring-2 focus:ring-blue-200" />
          <div className="flex items-center gap-1.5 text-xs text-gray-600">
            <span>{t('Tổng nhập ≥','Min imported ≥')}</span>
            <input type="number" min={0} step={100} value={minImport||''} onChange={e=>setMinImport(Number(e.target.value)||0)} placeholder="0"
              className="border border-gray-200 rounded-lg px-2 py-1.5 text-xs w-24 focus:outline-none focus:ring-2 focus:ring-blue-200" />
          </div>
          {(search||minImport>0) && <button onClick={()=>{setSearch('');setMinImport(0)}} className="text-xs text-gray-400 hover:text-gray-600 px-2 py-1 border border-gray-200 rounded-lg">{t('Xóa lọc','Clear')}</button>}
          <div className="flex gap-1 ml-auto">
            {[500,1000,5000].map(n=>(
              <button key={n} onClick={()=>setMinImport(minImport===n?0:n)}
                className={`text-xs px-2 py-1 rounded-lg border transition-colors ${minImport===n?'bg-blue-600 text-white border-blue-600':'border-gray-200 text-gray-500 hover:bg-gray-50'}`}>
                &gt;{n>=1000?`${n/1000}k`:n}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="bg-gray-50 border-b border-gray-100 text-gray-500 uppercase tracking-wide">
              <th className="px-4 py-2.5 text-left">{t('Loại thiết bị','Device Type')}</th>
              <th className="px-4 py-2.5 text-right">{t('Tổng nhập','Imported')}</th>
              <th className="px-4 py-2.5 text-right">{t('Đã sửa','Repaired')}</th>
              <th className="px-4 py-2.5 text-right">{t('Gửi hãng','Supplier')}</th>
              <th className="px-4 py-2.5 text-right">{t('Báo phế','Scrap')}</th>
              <th className="px-4 py-2.5 text-left w-44">{t('Tỉ lệ lỗi','Failure Rate')}</th>
              <th className="px-4 py-2.5 text-left w-40">{t('Gửi hãng %','Supplier %')}</th>
              <th className="px-4 py-2.5 w-8"></th>
            </tr>
          </thead>
          <tbody>
            {filtered.length===0 ? <tr><td colSpan={8} className="px-4 py-8 text-center text-gray-400">{t('Không có kết quả','No results')}</td></tr>
            : filtered.map(p=>{
              const isHidden = hidden.has(p.product_name)
              return (
                <tr key={p.product_name} className={`border-b border-gray-50 hover:bg-gray-50 ${isHidden?'opacity-40':''}`}>
                  <td className="px-4 py-2.5 font-medium text-gray-700">{p.product_name}</td>
                  <td className="px-4 py-2.5 text-right text-gray-600">{p.total_imported.toLocaleString()}</td>
                  <td className="px-4 py-2.5 text-right">
                    <span className={p.repair_rate>20?'text-red-600 font-semibold':p.repair_rate>10?'text-amber-600':'text-gray-600'}>{p.total_repaired.toLocaleString()}</span>
                  </td>
                  <td className="px-4 py-2.5 text-right text-purple-600">{p.total_supplier.toLocaleString()}</td>
                  <td className="px-4 py-2.5 text-right text-red-500">{p.total_scrap.toLocaleString()}</td>
                  <td className="px-4 py-2.5"><RateBar rate={p.repair_rate} color={p.repair_rate>20?'bg-red-500':p.repair_rate>10?'bg-amber-400':'bg-emerald-500'} /></td>
                  <td className="px-4 py-2.5"><RateBar rate={p.supplier_rate} color="bg-purple-400" /></td>
                  <td className="px-4 py-2.5 text-right">
                    <button onClick={()=>toggleHide(p.product_name)} className="text-gray-300 hover:text-gray-500 text-base leading-none">{isHidden?'👁':'✕'}</button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// ── Repeat Devices Panel ──────────────────────────────────────
const DEST_LABEL_S: Record<string, string> = { old_device:'Old Device', scrap:'Scrap', supplier:'Supplier' }
const DEST_COLOR_S: Record<string, string> = { old_device:'text-emerald-600', scrap:'text-red-500', supplier:'text-purple-600' }
const FINISH_LABEL_S: Record<string, string> = {
  sua_xong:'Sửa xong', khong_loi_bt:'Không lỗi', loai_bo:'Loại bỏ',
  loai_bo_bo_mach:'Loại bỏ bo mạch', send_supplier:'Gửi hãng',
}

function toHashtag(name: string): string {
  const map: Record<string,string> = {
    'à':'a','á':'a','ả':'a','ã':'a','ạ':'a','ă':'a','ắ':'a','ằ':'a','ặ':'a','ẳ':'a','ẵ':'a',
    'â':'a','ấ':'a','ầ':'a','ậ':'a','ẩ':'a','ẫ':'a','è':'e','é':'e','ẻ':'e','ẽ':'e','ẹ':'e',
    'ê':'e','ế':'e','ề':'e','ệ':'e','ể':'e','ễ':'e','ì':'i','í':'i','ỉ':'i','ĩ':'i','ị':'i',
    'ò':'o','ó':'o','ỏ':'o','õ':'o','ọ':'o','ô':'o','ố':'o','ồ':'o','ộ':'o','ổ':'o','ỗ':'o',
    'ơ':'o','ớ':'o','ờ':'o','ợ':'o','ở':'o','ỡ':'o','ù':'u','ú':'u','ủ':'u','ũ':'u','ụ':'u',
    'ư':'u','ứ':'u','ừ':'u','ự':'u','ử':'u','ữ':'u','ỳ':'y','ý':'y','ỷ':'y','ỹ':'y','ỵ':'y',
    'đ':'d','Đ':'d',
  }
  return '#' + name.split('').map(c=>map[c.toLowerCase()]??c.toLowerCase()).join('')
    .replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,'')
}

function RepeatDevicesPanel({ devices, t }: { devices: DupDevice[]; t:(vi:string,en:string)=>string }) {
  const [search, setSearch]       = useState('')
  const [minCount, setMinCount]   = useState(2)
  const [expandedImei, setExpanded] = useState<string|null>(null)

  const filtered = devices.filter(d => {
    if (d.count < minCount) return false
    if (search) {
      const q = search.toLowerCase()
      return d.imei.toLowerCase().includes(q) || d.product_name.toLowerCase().includes(q)
    }
    return true
  })

  function exportCSV() {
    const header = 'IMEI,Loại thiết bị,Số lần sửa,Lần cuối,Lần,Nhận về,Gửi sửa,Hoàn thành,Kho sửa,Kết quả,Đích đến,Ghi chú'
    const rows: string[] = [header]
    for (const d of filtered) {
      for (const [i, r] of d.repairs.entries()) {
        rows.push([
          d.imei, d.product_name, d.count, fmtDate(d.last_received),
          i+1, fmtDate(r.received_at), fmtDate(r.sent_at), fmtDate(r.completed_at),
          r.repair_warehouse??'', FINISH_LABEL_S[r.finish_reason??'']??r.finish_reason??'',
          DEST_LABEL_S[r.destination??'']??r.destination??'',
          (r.notes??'').replace(/,/g,' ')
        ].map(v=>`"${v}"`).join(','))
      }
    }
    const blob = new Blob(['﻿'+rows.join('\n')], { type:'text/csv;charset=utf-8;' })
    const url  = URL.createObjectURL(blob)
    const a    = document.createElement('a'); a.href=url; a.download=`thiet-bi-sua-nhieu-lan-${new Date().toISOString().split('T')[0]}.csv`; a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="bg-white border border-orange-200 rounded-2xl overflow-hidden">
      <div className="px-5 py-4 border-b border-orange-100 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <h3 className="text-sm font-semibold text-gray-700">🔁 {t('Thiết bị sửa nhiều lần','Repeat Repair Devices')}</h3>
            <p className="text-xs text-gray-400 mt-0.5">{filtered.length}/{devices.length} {t('thiết bị','devices')}</p>
          </div>
          <button onClick={exportCSV}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-emerald-600 text-white rounded-lg hover:bg-emerald-700">
            ⬇ CSV
          </button>
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <input value={search} onChange={e=>setSearch(e.target.value)}
            placeholder={t('🔍 Tìm IMEI hoặc loại thiết bị...','🔍 Search IMEI or device type...')}
            className="border border-gray-200 rounded-lg px-3 py-1.5 text-xs w-60 focus:outline-none focus:ring-2 focus:ring-orange-200" />
          <div className="flex items-center gap-1 text-xs">
            <span className="text-gray-500">{t('Sửa ≥','Repairs ≥')}</span>
            {[2,3,4,5,10].map(n=>(
              <button key={n} onClick={()=>setMinCount(minCount===n?2:n)}
                className={`px-2 py-1 rounded-lg border transition-colors ${minCount===n?'bg-orange-500 text-white border-orange-500':'border-gray-200 text-gray-500 hover:bg-gray-50'}`}>
                {n}
              </button>
            ))}
          </div>
          {search && <button onClick={()=>setSearch('')} className="text-xs text-gray-400 hover:text-gray-600">✕</button>}
        </div>
      </div>
      <div className="max-h-96 overflow-y-auto divide-y divide-gray-50">
        {filtered.length===0
          ? <p className="text-xs text-gray-400 text-center py-8">{t('Không có kết quả','No results')}</p>
          : filtered.map(d=>(
            <div key={d.imei}>
              <button onClick={()=>setExpanded(expandedImei===d.imei?null:d.imei)}
                className="w-full flex items-center justify-between px-5 py-2.5 hover:bg-orange-50 text-left transition-colors">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="text-xs font-mono text-gray-700 truncate">{d.imei}</span>
                  <span className="text-xs text-gray-400 whitespace-nowrap">{d.product_name}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-xs text-gray-400">{t('Cuối','Last')}: {fmtDate(d.last_received)}</span>
                  <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${d.count>=5?'bg-red-100 text-red-700':d.count>=3?'bg-orange-100 text-orange-700':'bg-amber-100 text-amber-700'}`}>
                    {d.count}×
                  </span>
                  <span className="text-gray-400 text-xs">{expandedImei===d.imei?'▲':'▼'}</span>
                </div>
              </button>
              {expandedImei===d.imei && (
                <div className="bg-orange-50 border-t border-orange-100 px-5 py-3 space-y-2">
                  {d.repairs.map((r,i)=>{
                    const tags = r.notes?.match(/#([^\s#,;.!?()[\]{}"']+)/g)??[]
                    return (
                      <div key={r.id} className="bg-white rounded-xl border border-orange-100 p-3">
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-xs font-medium text-orange-700">#{d.repairs.length-i} · {fmtDate(r.received_at)}</span>
                          <div className="flex items-center gap-2">
                            {r.destination && <span className={`text-xs font-semibold ${DEST_COLOR_S[r.destination]??'text-gray-600'}`}>{DEST_LABEL_S[r.destination]??r.destination}</span>}
                            {r.repair_warehouse && <span className="text-xs text-blue-500">{r.repair_warehouse}</span>}
                          </div>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs text-gray-500 mb-2">
                          <div><span className="text-gray-400">Nhận: </span>{fmtDate(r.received_at)}{r.receiver_name && <span className="text-gray-400"> · {r.receiver_name}</span>}</div>
                          <div><span className="text-gray-400">Gửi: </span>{r.sent_at?fmtDate(r.sent_at):'—'}{r.sender_name && <span className="text-gray-400"> · {r.sender_name}</span>}</div>
                          <div><span className="text-gray-400">Xong: </span>{r.completed_at?fmtDate(r.completed_at):'—'}{r.completer_name && <span className="text-gray-400"> · {r.completer_name}</span>}</div>
                        </div>
                        {r.finish_reason && <p className="text-xs text-gray-500 mb-1">📋 {FINISH_LABEL_S[r.finish_reason]??r.finish_reason}</p>}
                        {r.notes && (
                          <div className="flex flex-wrap gap-1 mt-1">
                            {tags.length>0 ? tags.map(tag=>(
                              <span key={tag} className="bg-indigo-50 text-indigo-600 rounded px-1.5 py-0.5 text-xs">{tag}</span>
                            )) : <span className="text-xs text-gray-400 italic">{r.notes.substring(0,80)}</span>}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          ))
        }
      </div>
    </div>
  )
}

interface SyncStatus { totalMonths: number; syncedMonths: number; missing: string[]; latestSynced: string | null }

function InventorySyncPanel({ t, onDone }: { t:(vi:string,en:string)=>string; onDone:()=>void }) {
  const [syncing, setSyncing]       = useState(false)
  const [syncLog, setSyncLog]       = useState<string[]>([])
  const [syncDone, setSyncDone]     = useState(false)
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null)
  const abortRef = useRef(false)

  useEffect(() => {
    fetch('/api/device-inventory/sync-crm')
      .then(r => r.json())
      .then((d: Record<string, unknown>) => {
        const rows = (d.log as { month: string }[] | null) ?? []
        const sorted = rows.map(r => r.month).sort()
        setSyncStatus({
          totalMonths:  Number(d.totalMonths ?? 0),
          syncedMonths: Number(d.syncedMonths ?? 0),
          missing:      (d.missing as string[]) ?? [],
          latestSynced: sorted.length > 0 ? sorted[sorted.length - 1] : null,
        })
      })
      .catch(() => {})
  }, [syncDone])

  async function runSyncLoop(firstBody: Record<string, string> = {}) {
    setSyncing(true); setSyncDone(false); setSyncLog([]); abortRef.current = false
    let fromDate: string|null = null; let finalDone = false; let isFirst = true
    while (true) {
      if (abortRef.current) { setSyncLog(p=>[...p,'⛔ '+t('Đã dừng','Stopped')]); break }
      try {
        const body: Record<string,string> = isFirst ? { ...firstBody } : {}
        if (!isFirst && fromDate) body.fromDate = fromDate
        isFirst = false
        const res  = await fetch('/api/device-inventory/sync-crm', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body) })
        const txt = await res.text()
        let d: Record<string,unknown>
        try { d=JSON.parse(txt) } catch { setSyncLog(p=>[...p,`❌ ${txt.substring(0,80)}`]); break }
        if (!res.ok||d.error) { setSyncLog(p=>[...p,`❌ ${d.error}`]); break }
        if (d.done&&!d.month) { setSyncLog(p=>[...p,`✅ ${d.message??t('Hoàn thành','Done')}`]); finalDone=true; break }
        const progress = (d.syncedMonths&&d.totalMonths) ? ` [${d.syncedMonths}/${d.totalMonths}]` : ''
        setSyncLog(p=>[...p,`${d.ok?'✅':'⚠'} ${t('Tháng','Month')} ${d.month}: ${d.total} ${t('thiết bị → lưu','devices → saved')} ${d.upserted}${progress}`])
        if (d.done) { finalDone=true; break }
        fromDate = d.nextFromDate as string|null
        if (!fromDate) { finalDone=true; break }
        await new Promise(r=>setTimeout(r,300))
      } catch(e) { setSyncLog(p=>[...p,`❌ ${String(e)}`]); break }
    }
    setSyncing(false); setSyncDone(finalDone)
    if (finalDone) onDone()
  }

  async function startSync() { await runSyncLoop() }

  async function forceResync2026() {
    const year = new Date().getFullYear()
    setSyncLog([`🗑 ${t('Đang xóa log','Clearing log')} ${year}...`])
    await runSyncLoop({ forceFrom: `${year}-01` })
  }

  async function forceResyncAll() {
    if (!confirm(t(
      'Sẽ xóa toàn bộ sync log và chạy lại từ 2020-01. Có thể mất 20-40 phút. Tiếp tục?',
      'Will clear all sync logs and re-sync from 2020-01. May take 20-40 min. Continue?'
    ))) return
    setSyncLog([`🗑 ${t('Đang xóa toàn bộ sync log từ 2020-01…','Clearing all sync logs from 2020-01…')}`])
    await runSyncLoop({ forceFrom: '2020-01' })
  }

  const fmtMonth = (ym: string) => { const [y, m] = ym.split('-'); return `${m}/${y}` }

  return (
    <div className="bg-indigo-50 border border-indigo-200 rounded-2xl p-4 space-y-3">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-indigo-800">{t('Sync kho thiết bị từ CRM','Sync Device Inventory from CRM')}</p>
          {syncStatus ? (
            <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-1">
              <span className="text-xs text-indigo-700">
                ✅ {t('Đã sync','Synced')}: <strong>{syncStatus.syncedMonths}/{syncStatus.totalMonths}</strong> {t('tháng (01/2023 → hiện tại)','months (01/2023 → present)')}
                {syncStatus.latestSynced && <> · {t('mới nhất','latest')}: <strong>{fmtMonth(syncStatus.latestSynced)}</strong></>}
              </span>
              {syncStatus.missing.length > 0 && (
                <span className="text-xs text-amber-600">
                  ⚠ {t('Chưa sync','Missing')}: {syncStatus.missing.length} {t('tháng','months')}
                  {syncStatus.missing.length <= 4 && <> ({syncStatus.missing.map(fmtMonth).join(', ')})</>}
                </span>
              )}
            </div>
          ) : (
            <p className="text-xs text-indigo-500 mt-0.5">{t('Tải từng tháng từ 01/2023 → hiện tại','Load month by month from 01/2023 → present')}</p>
          )}
        </div>
        <div className="flex gap-2 shrink-0 flex-wrap justify-end">
          {syncing
            ? <button onClick={()=>{abortRef.current=true}} className="px-4 py-1.5 text-sm bg-red-500 text-white rounded-lg hover:bg-red-600">⛔ {t('Dừng','Stop')}</button>
            : <>
                <button onClick={startSync} className="px-4 py-1.5 text-sm bg-indigo-600 text-white rounded-lg hover:bg-indigo-700">🔄 {syncDone?t('Sync lại','Re-sync'):t('Bắt đầu Sync','Start Sync')}</button>
                <button onClick={forceResync2026} title={t(`Xóa log & sync lại toàn bộ năm ${new Date().getFullYear()}`,`Clear log & re-sync all of ${new Date().getFullYear()}`)} className="px-3 py-1.5 text-sm bg-amber-500 text-white rounded-lg hover:bg-amber-600">⚡ {t(`Sync lại ${new Date().getFullYear()}`,`Re-sync ${new Date().getFullYear()}`)}</button>
                <button onClick={forceResyncAll} title={t('Xóa toàn bộ log & sync lại từ 2020-01 (sửa ngày nhập kho)','Clear all logs & re-sync from 2020-01 (fix import dates)')} className="px-3 py-1.5 text-sm bg-rose-600 text-white rounded-lg hover:bg-rose-700">🔁 {t('Re-sync từ 2020','Re-sync from 2020')}</button>
              </>
          }
        </div>
      </div>
      {syncLog.length>0 && (
        <div className="bg-white border border-indigo-100 rounded-lg p-3 max-h-36 overflow-y-auto">
          {syncLog.map((line,i)=><p key={i} className="text-xs font-mono text-gray-600">{line}</p>)}
          {syncing && <p className="text-xs font-mono text-indigo-500 animate-pulse">⏳ {t('Đang xử lý...','Processing...')}</p>}
        </div>
      )}
    </div>
  )
}



// ─── Report Modal — full-screen clean view for screenshot ─────────────────────
function ReportModal({ stats, from, to, t, onClose }: {
  stats: StatsData
  from: string
  to: string
  t: (vi: string, en: string) => string
  onClose: () => void
}) {
  const today = new Date().toLocaleDateString('vi-VN')
  const dateRange = from && to
    ? `${new Date(from).toLocaleDateString('vi-VN')} – ${new Date(to).toLocaleDateString('vi-VN')}`
    : from ? `${t('Từ','From')} ${new Date(from).toLocaleDateString('vi-VN')}`
    : to   ? `${t('Đến','To')} ${new Date(to).toLocaleDateString('vi-VN')}`
    : t('Toàn bộ dữ liệu', 'All data')

  const completed = stats.repaired + stats.supplier + stats.noFault + stats.scrap
  const rate = (n: number) => completed > 0 ? Math.round(n / completed * 100) : 0

  const categories = [
    { label: t('Đã sửa', 'Repaired'),       count: stats.repaired, rate: rate(stats.repaired), color: '#10b981', bg: '#ecfdf5', border: '#a7f3d0' },
    { label: t('Gửi bảo hành', 'Warranty'), count: stats.supplier, rate: rate(stats.supplier), color: '#f59e0b', bg: '#fffbeb', border: '#fde68a' },
    { label: t('Không lỗi', 'No Fault'),    count: stats.noFault,  rate: rate(stats.noFault),  color: '#3b82f6', bg: '#eff6ff', border: '#bfdbfe' },
    { label: t('Báo phế', 'Written Off'),   count: stats.scrap,    rate: rate(stats.scrap),    color: '#ef4444', bg: '#fef2f2', border: '#fecaca' },
  ]

  // Top fault tags combined
  const allTags = new Map<string, number>()
  ;(['repaired','warranty','noFault','broken'] as const).forEach(k => {
    ;(stats.faultTypeByCategory?.[k] ?? []).forEach(({ tag, count }) => {
      allTags.set(tag, (allTags.get(tag) ?? 0) + count)
    })
  })
  const topTags = Array.from(allTags.entries()).sort((a,b)=>b[1]-a[1]).slice(0,8)

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-start justify-center overflow-y-auto py-6">
      <div className="bg-white w-full max-w-4xl rounded-2xl shadow-2xl mx-4" id="report-content">
        {/* Control bar — ẩn khi in */}
        <div className="flex items-center justify-between px-6 py-3 border-b border-gray-100 print:hidden">
          <span className="text-xs text-gray-400">{t('Chụp màn hình vùng bên dưới để lấy báo cáo', 'Screenshot the area below for the report')}</span>
          <div className="flex gap-2">
            <button onClick={() => window.print()}
              className="px-3 py-1.5 text-xs bg-gray-800 text-white rounded-lg hover:bg-gray-700">
              🖨 {t('In', 'Print')}
            </button>
            <button onClick={onClose}
              className="px-3 py-1.5 text-xs bg-gray-100 text-gray-600 rounded-lg hover:bg-gray-200">
              ✕ {t('Đóng', 'Close')}
            </button>
          </div>
        </div>

        {/* ── Report body ── */}
        <div className="p-8 space-y-6">

          {/* Header */}
          <div className="flex items-start justify-between border-b border-gray-200 pb-5">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="text-2xl">🔧</span>
                <h1 className="text-xl font-bold text-gray-900">
                  {t('BÁO CÁO SỬA CHỮA THIẾT BỊ', 'DEVICE REPAIR REPORT')}
                </h1>
              </div>
              <p className="text-sm text-gray-500">EUP Hardware — {dateRange}</p>
            </div>
            <div className="text-right text-xs text-gray-400">
              <p>{t('Xuất ngày', 'Generated')}: {today}</p>
              <p>{t('Tổng tiếp nhận', 'Total received')}: <strong className="text-gray-700">{stats.total}</strong></p>
              <p>{t('Thiết bị riêng', 'Unique devices')}: <strong className="text-gray-700">{stats.uniqueDevices}</strong></p>
            </div>
          </div>

          {/* Summary cards */}
          <div>
            <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-3">
              {t('KẾT QUẢ XỬ LÝ', 'OUTCOME SUMMARY')} — {completed} {t('hoàn thành', 'completed')} / {stats.total} {t('tiếp nhận', 'received')}
            </p>
            <div className="grid grid-cols-4 gap-3">
              {categories.map(c => (
                <div key={c.label} className="rounded-xl border p-4 text-center"
                  style={{ background: c.bg, borderColor: c.border }}>
                  <p className="text-3xl font-bold" style={{ color: c.color }}>{c.count}</p>
                  <p className="text-xs font-semibold text-gray-600 mt-1">{c.label}</p>
                  <p className="text-lg font-bold mt-1" style={{ color: c.color }}>{c.rate}%</p>
                </div>
              ))}
            </div>
            {/* Stacked bar */}
            <div className="mt-3 h-4 rounded-full overflow-hidden flex gap-px bg-gray-100">
              {categories.map(c => (
                <div key={c.label} className="h-full transition-all" title={`${c.label}: ${c.rate}%`}
                  style={{ width: `${c.rate}%`, background: c.color }} />
              ))}
            </div>
            <div className="flex gap-4 mt-1.5 text-[10px] text-gray-500">
              {categories.map(c => (
                <span key={c.label}>
                  <span className="inline-block w-2 h-2 rounded-full mr-1" style={{ background: c.color }} />
                  {c.label} {c.rate}%
                </span>
              ))}
            </div>
          </div>

          {/* By product table */}
          <div>
            <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-3">
              {t('THỐNG KÊ THEO LOẠI THIẾT BỊ', 'BY DEVICE TYPE')}
            </p>
            <div className="overflow-x-auto rounded-xl border border-gray-100">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-gray-50 text-gray-500 uppercase tracking-wide">
                    <th className="px-4 py-2.5 text-left font-semibold">{t('Loại thiết bị', 'Device Type')}</th>
                    <th className="px-3 py-2.5 text-right font-semibold">{t('Tổng', 'Total')}</th>
                    <th className="px-3 py-2.5 text-right font-semibold text-emerald-600">{t('Đã sửa', 'Repaired')}</th>
                    <th className="px-3 py-2.5 text-right font-semibold text-amber-600">{t('Bảo hành', 'Warranty')}</th>
                    <th className="px-3 py-2.5 text-right font-semibold text-blue-600">{t('Không lỗi', 'No Fault')}</th>
                    <th className="px-3 py-2.5 text-right font-semibold text-red-500">{t('Báo phế', 'Written Off')}</th>
                    <th className="px-4 py-2.5 text-left font-semibold w-32">{t('Phân bổ', 'Breakdown')}</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.byProduct.filter(p => p.total > 0).map((p, i) => {
                    const done = p.repaired + p.supplier + p.noFault + p.scrap
                    return (
                      <tr key={p.product_name} className={`border-t border-gray-50 ${i % 2 === 0 ? 'bg-white' : 'bg-gray-50/40'}`}>
                        <td className="px-4 py-2 font-medium text-gray-800">{p.product_name}</td>
                        <td className="px-3 py-2 text-right font-bold text-gray-700">{p.total}</td>
                        <td className="px-3 py-2 text-right text-emerald-700 font-medium">{p.repaired || '—'}</td>
                        <td className="px-3 py-2 text-right text-amber-600">{p.supplier || '—'}</td>
                        <td className="px-3 py-2 text-right text-blue-600">{p.noFault || '—'}</td>
                        <td className="px-3 py-2 text-right text-red-500">{p.scrap || '—'}</td>
                        <td className="px-4 py-2">
                          {done > 0 && (
                            <div className="flex h-2 rounded-full overflow-hidden gap-px bg-gray-100 w-28">
                              <div className="bg-emerald-500" style={{ width: `${p.repaired/done*100}%` }} />
                              <div className="bg-amber-400"   style={{ width: `${p.supplier/done*100}%` }} />
                              <div className="bg-blue-400"    style={{ width: `${p.noFault/done*100}%` }} />
                              <div className="bg-red-400"     style={{ width: `${p.scrap/done*100}%` }} />
                            </div>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-gray-200 bg-gray-50 font-bold">
                    <td className="px-4 py-2 text-gray-800">{t('Tổng cộng', 'Total')}</td>
                    <td className="px-3 py-2 text-right text-gray-800">{stats.total}</td>
                    <td className="px-3 py-2 text-right text-emerald-700">{stats.repaired}</td>
                    <td className="px-3 py-2 text-right text-amber-600">{stats.supplier}</td>
                    <td className="px-3 py-2 text-right text-blue-600">{stats.noFault}</td>
                    <td className="px-3 py-2 text-right text-red-500">{stats.scrap}</td>
                    <td className="px-4 py-2" />
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* Top fault tags */}
          {topTags.length > 0 && (
            <div>
              <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-3">
                {t('TOP LỖI HAY GẶP', 'TOP FAULT TAGS')}
              </p>
              <div className="grid grid-cols-2 gap-2">
                {topTags.map(([tag, count]) => {
                  const maxCount = topTags[0][1]
                  return (
                    <div key={tag} className="flex items-center gap-3 bg-gray-50 rounded-lg px-3 py-2">
                      <span className="text-xs font-mono font-bold text-blue-700 w-24 shrink-0">#{tag}</span>
                      <div className="flex-1 h-2 bg-gray-200 rounded-full overflow-hidden">
                        <div className="h-full bg-blue-500 rounded-full" style={{ width: `${count/maxCount*100}%` }} />
                      </div>
                      <span className="text-xs font-bold text-gray-700 w-6 text-right shrink-0">{count}</span>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {/* Footer */}
          <div className="border-t border-gray-100 pt-4 flex justify-between text-[10px] text-gray-300">
            <span>EUP Hardware Management System</span>
            <span>{today}</span>
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── Detailed Analysis Panel — 2 cột: theo thiết bị + theo loại lỗi ──────────
type CatKey2 = 'repaired'|'warranty'|'noFault'|'broken'

function DetailedAnalysisPanel({ stats, t }: { stats: StatsData; t:(vi:string,en:string)=>string }) {
  const [active, setActive] = useState<CatKey2>('repaired')

  const cats: { key: CatKey2; label: string; count: number; emerald?: boolean; amber?: boolean; blue?: boolean; red?: boolean; dotCls: string; tabActive: string; tabInactive: string }[] = [
    { key:'repaired', label:t('Đã sửa','Repaired'),         count:stats.repaired,  dotCls:'bg-emerald-500', tabActive:'border-b-2 border-emerald-500 text-emerald-700 font-bold', tabInactive:'text-gray-500 hover:text-gray-700' },
    { key:'warranty', label:t('Gửi bảo hành','Warranty'),   count:stats.supplier,  dotCls:'bg-amber-400',   tabActive:'border-b-2 border-amber-400   text-amber-700   font-bold', tabInactive:'text-gray-500 hover:text-gray-700' },
    { key:'noFault',  label:t('Không lỗi','No Fault'),      count:stats.noFault,   dotCls:'bg-blue-500',    tabActive:'border-b-2 border-blue-500    text-blue-700    font-bold', tabInactive:'text-gray-500 hover:text-gray-700' },
    { key:'broken',   label:t('Báo phế','Written Off'),     count:stats.scrap,     dotCls:'bg-red-400',     tabActive:'border-b-2 border-red-400     text-red-700     font-bold', tabInactive:'text-gray-500 hover:text-gray-700' },
  ]

  const completedTotal = stats.repaired + stats.supplier + stats.noFault + stats.scrap

  // Device rows for active category
  const fieldMap: Record<CatKey2, 'repaired'|'supplier'|'noFault'|'scrap'> = {
    repaired:'repaired', warranty:'supplier', noFault:'noFault', broken:'scrap',
  }
  const devField = fieldMap[active]
  const devRows = stats.byProduct
    .map(p => ({ name: p.product_name, val: p[devField] as number }))
    .filter(r => r.val > 0)
    .sort((a,b) => b.val-a.val)
  const devTotal = devRows.reduce((s,r) => s+r.val, 0)
  const maxDev   = devRows[0]?.val ?? 1

  // Fault rows for active category
  const faultRows = (stats.faultTypeByCategory?.[active] ?? [])
  const faultTotal = faultRows.reduce((s,r) => s+r.count, 0)
  const maxFault   = faultRows[0]?.count ?? 1

  const activeCat = cats.find(c=>c.key===active)!

  // bar color per category
  const barColor: Record<CatKey2, string> = {
    repaired:'bg-emerald-500', warranty:'bg-amber-400', noFault:'bg-blue-500', broken:'bg-red-400'
  }

  function HBar({ val, max, total, color, label }: { val:number; max:number; total:number; color:string; label:string }) {
    const pct = total>0 ? Math.round(val/total*100) : 0
    const w   = max>0   ? val/max*100               : 0
    return (
      <div className="flex items-center gap-3 group">
        <span className="text-xs text-gray-600 w-28 shrink-0 text-right truncate" title={label}>{label}</span>
        <div className="flex-1 bg-gray-100 rounded-full h-5 overflow-hidden relative">
          <div className={`absolute inset-y-0 left-0 ${color} rounded-full transition-all duration-300 flex items-center justify-end`}
               style={{width:`${Math.max(w,4)}%`}}>
            {pct >= 8 && <span className="text-white text-[10px] font-bold pr-1.5">{pct}%</span>}
          </div>
        </div>
        {pct < 8 && <span className="text-[10px] font-semibold text-gray-500 w-6">{pct}%</span>}
        <span className="text-xs font-bold text-gray-700 w-5 text-right">{val}</span>
      </div>
    )
  }

  return (
    <div className="bg-white border border-gray-200 rounded-2xl overflow-hidden">
      {/* Header */}
      <div className="px-5 pt-4 pb-0">
        <h3 className="text-sm font-bold text-gray-800 mb-3">{t('Phân tích chi tiết','Detailed Analysis')}</h3>
        {/* Tab row */}
        <div className="flex gap-1 border-b border-gray-100 overflow-x-auto">
          {cats.map(c=>{
            const pct = completedTotal>0 ? Math.round(c.count/completedTotal*100) : 0
            return (
              <button key={c.key} onClick={()=>setActive(c.key)}
                className={`flex items-center gap-1.5 px-4 py-2.5 text-sm whitespace-nowrap transition-colors -mb-px ${active===c.key ? c.tabActive : c.tabInactive}`}>
                <span className={`w-2.5 h-2.5 rounded-full ${c.dotCls} shrink-0`}/>
                {c.label}
                <span className="font-bold">{c.count}</span>
                <span className="text-xs opacity-60">· {pct}%</span>
              </button>
            )
          })}
        </div>
      </div>

      {/* Body — 2 columns */}
      <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-gray-100 p-5 gap-6">
        {/* Left: BY DEVICE TYPE */}
        <div>
          <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-3">
            {t('Theo loại thiết bị','By Device Type')} ({devTotal} {t('thiết bị','devices')})
          </p>
          {devRows.length === 0
            ? <p className="text-xs text-gray-400 py-6 text-center">{t('Chưa có dữ liệu','No data')}</p>
            : <div className="space-y-2">
                {devRows.map(r=>(
                  <HBar key={r.name} val={r.val} max={maxDev} total={devTotal}
                        color={barColor[active]} label={r.name} />
                ))}
              </div>
          }
        </div>

        {/* Right: BY FAULT TYPE */}
        <div>
          <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-3">
            {t('Theo loại lỗi','By Fault Type')} ({faultTotal} {t('trường hợp','cases')})
          </p>
          {faultRows.length === 0
            ? <p className="text-xs text-gray-400 py-6 text-center">
                {t('Chưa có dữ liệu — lỗi được ghi qua hashtag (#GSM, #RFID...) trong phần ghi chú','No data — log faults via hashtag (#GSM, #RFID...) in notes')}
              </p>
            : <div className="space-y-2">
                {faultRows.map(r=>(
                  <HBar key={r.tag} val={r.count} max={maxFault} total={faultTotal}
                        color="bg-emerald-500" label={r.tag} />
                ))}
              </div>
          }
        </div>
      </div>
    </div>
  )
}


function StatsTab({ t, onFilterByTag, active, initialSection }: { t:(vi:string,en:string)=>string; onFilterByTag:(tag:string)=>void; active: boolean; initialSection?: 'repair'|'failure'|'hashtag' }) {
  const [section, setSection] = useState<'repair'|'failure'|'hashtag'>(initialSection ?? 'repair')
  const [stats, setStats]     = useState<StatsData|null>(null)
  const [loadingS, setLoadingS] = useState(true)
  const [from, setFrom]       = useState('')
  const [to, setTo]           = useState('')
  const [statsLoaded, setStatsLoaded] = useState(false)
  const [showReport,  setShowReport]  = useState(false)
  const loadStats = useCallback(async()=>{
    setLoadingS(true)
    const params = new URLSearchParams()
    if (from) params.set('from',from)
    if (to)   params.set('to',to)
    const res = await fetch('/api/repair-tracking/stats?'+params.toString())
    const d   = await res.json()
    setStats(d); setLoadingS(false)
  },[from,to])
  // Lazy load: only fetch when tab becomes active for the first time
  useEffect(()=>{
    if (active && !statsLoaded) { setStatsLoaded(true); loadStats() }
  },[active, statsLoaded, loadStats])

  const [invStats, setInvStats]   = useState<InventoryStats|null>(null)
  const [loadingI, setLoadingI]   = useState(true)
  const [invErr, setInvErr]       = useState('')
  const [invLoaded, setInvLoaded] = useState(false)

  async function loadInv(forceRefresh = false) {
    setLoadingI(true); setInvErr('')
    try {
      const url  = forceRefresh ? '/api/device-inventory/stats?refresh=1' : '/api/device-inventory/stats'
      const res  = await fetch(url)
      const txt  = await res.text()
      let d: Record<string,unknown>
      try { d=JSON.parse(txt) } catch { setInvErr(`Parse error: ${txt.substring(0,120)}`); setLoadingI(false); return }
      if (!res.ok||d.error) { setInvErr(String(d.error??'Error')); setInvStats(null) }
      else { setInvStats(d as unknown as InventoryStats) }
    } catch(e) { setInvErr(String(e)) }
    setLoadingI(false)
  }

  useEffect(()=>{
    if (section==='failure'&&!invLoaded) { setInvLoaded(true); loadInv() }
  },[section])

  const sections = [
    { id:'repair',  label: t('📊 Sửa chữa','📊 Repairs') },
    { id:'failure', label: t('⚠️ Tỉ lệ lỗi','⚠️ Failure Rate') },
    { id:'hashtag', label: t('🏷 Phân tích lỗi','🏷 Error Tags') },
  ] as const

  return (
    <div className="space-y-5">
      {!initialSection && (
        <div className="flex gap-1 border-b border-gray-200">
          {sections.map(s=>(
            <button key={s.id} onClick={()=>setSection(s.id)}
              className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors -mb-px ${section===s.id?'border-blue-600 text-blue-700':'border-transparent text-gray-500 hover:text-gray-700'}`}>
              {s.label}
            </button>
          ))}
        </div>
      )}

      {section==='repair' && (
        loadingS ? <div className="py-12 text-center text-sm text-gray-400">{t('Đang tải...','Loading...')}</div>
        : !stats  ? <div className="py-12 text-center text-sm text-red-400">{t('Lỗi tải dữ liệu','Load error')}</div>
        : (
          <div className="space-y-5">
            {showReport && stats && (
              <ReportModal stats={stats} from={from} to={to} t={t} onClose={()=>setShowReport(false)} />
            )}
            <div className="flex flex-wrap gap-3 items-end bg-gray-50 border border-gray-200 rounded-xl p-3">
              <div><label className="block text-xs font-medium text-gray-600 mb-1">{t('Từ ngày nhận','From date')}</label>
                <input type="date" value={from} onChange={e=>setFrom(e.target.value)} className="border border-gray-200 rounded-lg px-3 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-200" /></div>
              <div><label className="block text-xs font-medium text-gray-600 mb-1">{t('Đến ngày','To date')}</label>
                <input type="date" value={to} onChange={e=>setTo(e.target.value)} className="border border-gray-200 rounded-lg px-3 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-200" /></div>
              <button onClick={loadStats} className="px-4 py-1.5 text-sm border border-gray-200 rounded-lg hover:bg-gray-100 bg-white">🔄 {t('Cập nhật','Update')}</button>
              {(from||to) && <button onClick={()=>{setFrom('');setTo('')}} className="px-3 py-1.5 text-xs text-gray-400">{t('Xoá lọc','Clear')}</button>}
              <button onClick={()=>setShowReport(true)}
                className="ml-auto px-4 py-1.5 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 font-medium shadow-sm">
                📊 {t('Báo cáo','Report')}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              {[
                { label:t('Tổng lượt sửa','Total repairs'), value:stats.total, sub:`${stats.uniqueDevices} ${t('thiết bị riêng','unique')}`, color:'text-gray-800', bg:'bg-gray-50 border-gray-200' },
                { label:t('Hoàn thành','Completed'), value:`${stats.completionRate}%`, sub:`${stats.completed}/${stats.total}`, color:'text-emerald-700', bg:'bg-emerald-50 border-emerald-200' },
                { label:t('TB lặp lại','Repeat devices'), value:stats.repeatedDeviceCount, sub:t('sửa ≥ 2 lần','repaired ≥2x'), color:'text-orange-700', bg:'bg-orange-50 border-orange-200' },
                { label:t('Gửi Supplier','Sent to Supplier'), value:`${stats.supplierRate}%`, sub:`${stats.supplier} ${t('thiết bị','devices')}`, color:'text-purple-700', bg:'bg-purple-50 border-purple-200' },
              ].map(s=>(
                <div key={s.label} className={`rounded-xl border p-4 ${s.bg}`}>
                  <p className={`text-2xl font-bold ${s.color}`}>{s.value}</p>
                  <p className="text-xs font-medium text-gray-600 mt-0.5">{s.label}</p>
                  <p className="text-xs text-gray-400 mt-0.5">{s.sub}</p>
                </div>
              ))}
            </div>
            {/* ── Kết quả 4 loại ── */}
            <div className="bg-white border border-gray-200 rounded-2xl p-5">
              <h3 className="text-sm font-semibold text-gray-700 mb-1">{t(`Kết quả sửa chữa (${stats.completed} hoàn thành)`,`Repair results (${stats.completed} completed)`)}</h3>
              <p className="text-xs text-gray-400 mb-4">{t('Tính trên tổng số lượt tiếp nhận','As % of total received')}: {stats.total}</p>
              <div className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4 mb-5">
                {[
                  { label:t('Đã sửa','Repaired'),       count:stats.repaired,  rate:stats.repairedRate,  color:'bg-emerald-500', tc:'text-emerald-600', bg:'bg-emerald-50 border-emerald-200' },
                  { label:t('Gửi bảo hành','Warranty'), count:stats.supplier,  rate:stats.supplierRate,  color:'bg-amber-400',   tc:'text-amber-700',   bg:'bg-amber-50 border-amber-200'   },
                  { label:t('Không lỗi','No Fault'),    count:stats.noFault,   rate:stats.noFaultRate,   color:'bg-blue-500',    tc:'text-blue-700',    bg:'bg-blue-50 border-blue-200'     },
                  { label:t('Báo phế','Written Off'),   count:stats.scrap,     rate:stats.scrapRate,     color:'bg-red-400',     tc:'text-red-600',     bg:'bg-red-50 border-red-200'       },
                ].map(r=>(
                  <div key={r.label} className={`rounded-xl border p-3 ${r.bg}`}>
                    <p className={`text-xl font-bold ${r.tc}`}>{r.count}</p>
                    <p className="text-xs font-semibold text-gray-600 mt-0.5">{r.label}</p>
                    <div className="mt-2"><RateBar rate={r.rate} color={r.color} /></div>
                  </div>
                ))}
              </div>
              {/* mini stacked bar */}
              <div className="h-3 rounded-full overflow-hidden flex gap-px bg-gray-100">
                <div className="bg-emerald-500 h-full transition-all" style={{width:`${stats.repairedRate}%`}} title={t('Đã sửa','Repaired')} />
                <div className="bg-amber-400 h-full transition-all"   style={{width:`${stats.supplierRate}%`}} title={t('Bảo hành','Warranty')} />
                <div className="bg-blue-500 h-full transition-all"    style={{width:`${stats.noFaultRate}%`}} title={t('Không lỗi','No Fault')} />
                <div className="bg-red-400 h-full transition-all"     style={{width:`${stats.scrapRate}%`}} title={t('Báo phế','Written Off')} />
              </div>
              <div className="flex flex-wrap gap-3 mt-2 text-[10px] text-gray-500">
                <span><span className="inline-block w-2 h-2 rounded-full bg-emerald-500 mr-1"/>Đã sửa</span>
                <span><span className="inline-block w-2 h-2 rounded-full bg-amber-400 mr-1"/>Bảo hành</span>
                <span><span className="inline-block w-2 h-2 rounded-full bg-blue-500 mr-1"/>Không lỗi</span>
                <span><span className="inline-block w-2 h-2 rounded-full bg-red-400 mr-1"/>Báo phế</span>
              </div>
            </div>
            {/* ── Phân tích chi tiết ── */}
            <DetailedAnalysisPanel stats={stats} t={t} />
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            </div>
            <RepeatDevicesPanel devices={stats.allRepeatedDevices??[]} t={t} />
            <div className="bg-white border border-gray-200 rounded-2xl p-5">
              <h3 className="text-sm font-semibold text-gray-700 mb-4">{t('Theo kho sửa chữa','By Repair Warehouse')}</h3>
              {stats.byWarehouse.length===0 ? <p className="text-xs text-gray-400 py-4 text-center">{t('Chưa có dữ liệu','No data')}</p>
              : <div className="space-y-3">
                  {stats.byWarehouse.map(w=>(
                    <div key={w.warehouse}>
                      <div className="flex justify-between text-xs mb-1"><span className="font-medium text-gray-700">{w.warehouse}</span><span className="text-gray-400">{w.total}</span></div>
                      <div className="flex gap-1 h-2">
                        <div className="bg-emerald-500 h-2 rounded-l" style={{width:`${w.total>0?w.completed/w.total*100:0}%`}} />
                        <div className="bg-red-400 h-2" style={{width:`${w.total>0?w.scrap/w.total*100:0}%`}} />
                        <div className="bg-purple-400 h-2 rounded-r" style={{width:`${w.total>0?w.supplier/w.total*100:0}%`}} />
                      </div>
                      <div className="flex gap-3 text-xs text-gray-400 mt-0.5">
                        <span className="text-emerald-600">{w.completed} {t('hoàn thành','done')}</span>
                        <span className="text-red-500">{w.scrap} scrap</span>
                        <span className="text-purple-500">{w.supplier} supplier</span>
                      </div>
                    </div>
                  ))}
                </div>}
            </div>
            <div className="bg-white border border-gray-200 rounded-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-gray-100">
                <h3 className="text-sm font-semibold text-gray-700">{t('Thống kê theo loại thiết bị','Statistics by Device Type')}</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead><tr className="bg-gray-50 border-b border-gray-100 text-gray-500 uppercase tracking-wide">
                    <th className="px-4 py-2.5 text-left sticky left-0 bg-gray-50">{t('Loại thiết bị','Device Type')}</th>
                    <th className="px-3 py-2.5 text-right text-gray-500">{t('Tổng','Total')}</th>
                    <th className="px-3 py-2.5 text-right text-blue-500">{t('Đang sửa','In Repair')}</th>
                    <th className="px-3 py-2.5 text-right text-emerald-600">{t('Đã sửa','Repaired')}</th>
                    <th className="px-3 py-2.5 text-right text-amber-600">{t('Bảo hành','Warranty')}</th>
                    <th className="px-3 py-2.5 text-right text-indigo-500">{t('Không lỗi','No Fault')}</th>
                    <th className="px-3 py-2.5 text-right text-red-500">{t('Báo phế','Written Off')}</th>
                    <th className="px-4 py-2.5 text-left w-32">{t('Phân bổ','Breakdown')}</th>
                  </tr></thead>
                  <tbody>
                    {stats.byProduct.filter(p=>p.total>0).map(p=>{
                      const done = p.repaired+p.supplier+p.noFault+p.scrap
                      return (
                      <tr key={p.product_name} className="border-b border-gray-50 hover:bg-gray-50">
                        <td className="px-4 py-2 font-medium text-gray-700 sticky left-0 bg-white">{p.product_name}</td>
                        <td className="px-3 py-2 text-right font-semibold text-gray-700">{p.total}</td>
                        <td className="px-3 py-2 text-right text-blue-600">{p.inRepair||'—'}</td>
                        <td className="px-3 py-2 text-right text-emerald-600 font-medium">{p.repaired||'—'}</td>
                        <td className="px-3 py-2 text-right text-amber-600">{p.supplier||'—'}</td>
                        <td className="px-3 py-2 text-right text-indigo-500">{p.noFault||'—'}</td>
                        <td className="px-3 py-2 text-right text-red-500">{p.scrap||'—'}</td>
                        <td className="px-3 py-2">
                          {done>0 && (
                            <div className="flex h-2 rounded-full overflow-hidden gap-px bg-gray-100 w-28">
                              <div className="bg-emerald-500" style={{width:`${p.repaired/done*100}%`}} title="Đã sửa" />
                              <div className="bg-amber-400"   style={{width:`${p.supplier/done*100}%`}} title="Bảo hành" />
                              <div className="bg-blue-400"    style={{width:`${p.noFault/done*100}%`}} title="Không lỗi" />
                              <div className="bg-red-400"     style={{width:`${p.scrap/done*100}%`}} title="Báo phế" />
                            </div>
                          )}
                        </td>
                      </tr>
                    )})}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )
      )}

      {section==='failure' && (
        <div className="space-y-5">
          <InventorySyncPanel t={t} onDone={() => loadInv(true)} />
          {loadingI ? <div className="py-8 text-center text-sm text-gray-400">{t('Đang tải...','Loading...')}</div>
          : invErr ? (
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
              <p className="font-semibold">⚠ {t('Lỗi tải thống kê','Stats load error')}</p>
              <p className="text-xs font-mono mt-1">{invErr}</p>
              {invErr.includes('RPC') && <p className="text-xs mt-2">👉 {t('Cần chạy migration','Run migration')} <strong>device_inventory_stats_fn.sql</strong></p>}
            </div>
          ) : !invStats||invStats.totalImported===0 ? (
            <div className="py-8 text-center text-sm text-gray-400">{invStats?.message??t('Chưa có dữ liệu. Nhấn Sync để tải từ CRM.','No data. Click Sync to load from CRM.')}</div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                {[
                  { label:t('Tổng thiết bị nhập','Total Imported'), value:invStats.totalImported.toLocaleString(), color:'text-gray-800', bg:'bg-gray-50 border-gray-200' },
                  { label:t('Mã thiết bị riêng','Unique Devices'), value:invStats.totalUniqImei.toLocaleString(), color:'text-blue-700', bg:'bg-blue-50 border-blue-200' },
                  { label:t('Đã có sửa chữa','Had Repairs'), value:invStats.totalRepaired.toLocaleString(), color:'text-orange-700', bg:'bg-orange-50 border-orange-200' },
                  { label:t('Tỉ lệ lỗi tổng','Overall Failure Rate'), value:`${invStats.overallRepairRate}%`,
                    color:invStats.overallRepairRate>20?'text-red-700':invStats.overallRepairRate>10?'text-amber-700':'text-emerald-700',
                    bg:invStats.overallRepairRate>20?'bg-red-50 border-red-200':invStats.overallRepairRate>10?'bg-amber-50 border-amber-200':'bg-emerald-50 border-emerald-200' },
                ].map(s=>(
                  <div key={s.label} className={`rounded-xl border p-4 ${s.bg}`}>
                    <p className={`text-2xl font-bold ${s.color}`}>{s.value}</p>
                    <p className="text-xs font-medium text-gray-600 mt-0.5">{s.label}</p>
                  </div>
                ))}
              </div>
              <FailureProductTable products={invStats.byProduct} t={t} />
            </>
          )}
        </div>
      )}

      {section==='hashtag' && <HashtagSection t={t} onFilterByTag={onFilterByTag} />}
    </div>
  )
}

// ── Customer Lookup Tab ──────────────────────────────────────────────────────
interface BackFactoryRepairHistory {
  status: string | null; status_label: string | null; status_color: string | null
  notes: string | null; finish_reason: string | null; finish_label: string | null
  destination: string | null; dest_label: string | null; dest_color: string | null
  warehouse: string | null
  received_at: string | null; sent_at: string | null; completed_at: string | null
  sender: string | null; completer: string | null; crm_id: string | null
}
interface BackFactoryResult {
  bf_id: string; imei: string; product_name: string; car_number: string
  zone: string; wh_name: string
  repair_status: string | null; repair_status_label: string | null; repair_status_color: string | null
  repair_notes: string | null; repair_finish: string | null; repair_finish_label: string | null
  repair_destination: string | null; repair_destination_label: string | null; repair_destination_color: string | null
  repair_warehouse: string | null
  received_at: string | null; sent_at: string | null; completed_at: string | null
  sender_name: string | null; completer_name: string | null; crm_repair_id: string | null
  repair_count: number; has_repair_record: boolean
  repair_history: BackFactoryRepairHistory[]
}

// ── Device Age Analysis Tab ────────────────────────────────────────────────
interface AgeDestCat  { device_category: string; destination: string; dest_label: string; count: number; avg_days: number; median_days: number; p25: number; p75: number }
interface AgeByProd   { device_category: string; product: string; destination: string; dest_label: string; count: number; avg_days: number; median_days: number }
interface AgeBucket   { device_category: string; label: string; bucket_order: number; total: number; old_device: number; supplier: number; scrap: number }
interface AgeAnalysis { ok: boolean; total_matched: number; categories: string[]; by_dest_category: AgeDestCat[]; by_product: AgeByProd[]; age_distribution: AgeBucket[] }

const DEST_COLOR_MAP: Record<string, string> = {
  old_device: '#10b981', supplier: '#8b5cf6', scrap: '#ef4444',
}
const DEST_BG_MAP: Record<string, string> = {
  old_device: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  supplier:   'bg-purple-50 text-purple-700 border-purple-200',
  scrap:      'bg-red-50 text-red-700 border-red-200',
}

function fmtDays(days: number) {
  if (days < 30)  return `${days} ngày`
  if (days < 365) return `${(days/30).toFixed(1)} tháng`
  return `${(days/365).toFixed(1)} năm`
}

function DeviceAgeTab({ t }: { t: (vi: string, en: string) => string }) {
  const [data,       setData]       = useState<AgeAnalysis | null>(null)
  const [loading,    setLoading]    = useState(true)
  const [err,        setErr]        = useState('')
  const [selCat,     setSelCat]     = useState<string>('') // '' = Tất cả
  const [prodFilter, setProdFilter] = useState('')
  const [sortCol,    setSortCol]    = useState<'product'|'avg_days'|'count'>('product')
  const [sortAsc,    setSortAsc]    = useState(true)
  const [exporting,  setExporting]  = useState(false)

  async function handleExportWarrantyScrap() {
    setExporting(true)
    try {
      const params = new URLSearchParams({ warranty_scrap: 'true' })
      if (selCat) params.set('product', selCat)
      const res  = await fetch(`/api/repair-tracking/export?${params}`)
      if (!res.ok) { alert('Lỗi xuất file: ' + await res.text()); return }
      const blob = await res.blob()
      const url  = URL.createObjectURL(blob)
      const a    = document.createElement('a')
      a.href     = url
      const prodSlug = selCat ? '-' + selCat.toLowerCase().replace(/[^a-z0-9]/g, '-') : ''
      a.download = `bao-hanh-bao-phe${prodSlug}-${new Date().toISOString().split('T')[0]}.xlsx`
      a.click()
      URL.revokeObjectURL(url)
    } finally {
      setExporting(false)
    }
  }

  useEffect(() => {
    setLoading(true)
    fetch('/api/repair-tracking/age-analysis')
      .then(r => r.json())
      .then(d => { if (d.ok) setData(d); else setErr(d.error ?? 'Lỗi') })
      .catch(e => setErr(String(e)))
      .finally(() => setLoading(false))
  }, [])

  if (loading) return <div className="py-16 text-center text-sm text-gray-400">⏳ {t('Đang phân tích tuổi thiết bị…','Analysing device age…')}</div>
  if (err)     return <div className="py-8 text-center text-sm text-red-500">❌ {err}</div>
  if (!data)   return null

  // ── Filter theo category ──
  const catFilter = (arr: { device_category: string }[]) =>
    selCat ? arr.filter(r => r.device_category === selCat) : arr

  // Summary cards: merge by destination across all (or filtered) categories
  const destMap = new Map<string, { dest_label: string; count: number; avg_sum: number; p25: number; p75: number; median: number }>()
  for (const r of catFilter(data.by_dest_category)) {
    const existing = destMap.get(r.destination)
    if (!existing) {
      destMap.set(r.destination, { dest_label: r.dest_label, count: r.count, avg_sum: r.avg_days * r.count, p25: r.p25, p75: r.p75, median: r.median_days })
    } else {
      existing.avg_sum += r.avg_days * r.count
      existing.count   += r.count
    }
  }
  const summaryCards = Array.from(destMap.entries()).map(([dest, v]) => ({
    destination: dest,
    dest_label:  v.dest_label,
    count:       v.count,
    avg_days:    Math.round(v.avg_sum / v.count),
    median_days: v.median,
    p25:         v.p25,
    p75:         v.p75,
  })).sort((a, b) => a.avg_days - b.avg_days)

  const maxAvgDays = Math.max(...summaryCards.map(d => d.avg_days), 1)

  // Distribution — filter + dedupe buckets by label
  const bucketMap = new Map<string, AgeBucket>()
  for (const b of catFilter(data.age_distribution).sort((a, b) => a.bucket_order - b.bucket_order)) {
    const existing = bucketMap.get(b.label)
    if (!existing) bucketMap.set(b.label, { ...b })
    else {
      existing.total      += b.total
      existing.old_device += b.old_device
      existing.supplier   += b.supplier
      existing.scrap      += b.scrap
    }
  }
  const buckets = [...bucketMap.values()]

  // Product detail
  const filteredProducts = catFilter(data.by_product)
    .filter(r => !prodFilter || r.product.toLowerCase().includes(prodFilter.toLowerCase()))
    .sort((a, b) => {
      const cmp = sortCol === 'product' ? a.product.localeCompare(b.product)
                : sortCol === 'avg_days' ? a.avg_days - b.avg_days
                : a.count - b.count
      return sortAsc ? cmp : -cmp
    })

  function thClick(col: typeof sortCol) {
    if (sortCol === col) setSortAsc(v => !v)
    else { setSortCol(col); setSortAsc(true) }
  }

  return (
    <div className="space-y-6">
      {/* Header + product filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-gray-800">{t('Phân tích tuổi thiết bị','Device Age Analysis')}</h2>
          <p className="text-xs text-gray-500 mt-0.5">{t(`${data.total_matched.toLocaleString()} bản ghi khớp (device_inventory ↔ repair_items)`,`${data.total_matched.toLocaleString()} matched records`)}</p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={selCat}
            onChange={e => setSelCat(e.target.value)}
            className="border border-gray-200 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200 min-w-[220px]"
          >
            <option value="">{t('— Tất cả thiết bị —','— All devices —')}</option>
            {data.categories.map(cat => (
              <option key={cat} value={cat}>{cat}</option>
            ))}
          </select>
          {selCat && (
            <button onClick={() => setSelCat('')} className="text-xs text-gray-400 hover:text-gray-600 px-2 py-1 border border-gray-200 rounded-lg">✕</button>
          )}
          <button
            onClick={handleExportWarrantyScrap}
            disabled={exporting}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium bg-green-600 hover:bg-green-700 text-white disabled:opacity-60 transition"
          >
            {exporting ? '⏳' : '⬇'}{' '}
            {selCat
              ? t(`Xuất ${selCat}`, `Export ${selCat}`)
              : t('Xuất Bảo hành & Phế', 'Export Warranty & Scrap')}
          </button>
        </div>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {summaryCards.map(d => (
          <div key={d.destination} className={`rounded-xl border p-4 ${DEST_BG_MAP[d.destination] ?? 'bg-gray-50 text-gray-700 border-gray-200'}`}>
            <div className="text-xs font-medium mb-1">{d.dest_label}</div>
            <div className="text-2xl font-bold">{fmtDays(d.avg_days)}</div>
            <div className="text-xs mt-1 opacity-70">{t('TB tuổi khi xử lý','Avg age at processing')} · {d.count.toLocaleString()} {t('máy','units')}</div>
            <div className="mt-2 text-xs opacity-60">{t(`P25: ${fmtDays(d.p25)} — Trung vị: ${fmtDays(d.median_days)} — P75: ${fmtDays(d.p75)}`, `P25: ${fmtDays(d.p25)} — Median: ${fmtDays(d.median_days)} — P75: ${fmtDays(d.p75)}`)}</div>
            <div className="mt-3 bg-white bg-opacity-50 rounded-full h-1.5">
              <div className="h-1.5 rounded-full" style={{ width: `${Math.round(d.avg_days / maxAvgDays * 100)}%`, background: DEST_COLOR_MAP[d.destination] ?? '#6b7280' }} />
            </div>
          </div>
        ))}
      </div>

      {/* Age distribution */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
        <div className="px-5 py-3 border-b border-gray-100">
          <h3 className="text-sm font-semibold text-gray-700">{t('Phân bố tuổi thiết bị theo kết quả xử lý','Age distribution by outcome')}</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-100 text-xs text-gray-500 uppercase">
                <th className="px-4 py-2">{t('Nhóm tuổi','Age Group')}</th>
                <th className="px-4 py-2 text-right">{t('Tổng','Total')}</th>
                <th className="px-4 py-2 text-right text-emerald-600">{t('Trả lại SD','Returned')}</th>
                <th className="px-4 py-2 text-right text-purple-600">{t('Gửi sửa chữa','Repair')}</th>
                <th className="px-4 py-2 text-right text-red-600">{t('Báo phế','Scrap')}</th>
              </tr>
            </thead>
            <tbody>
              {buckets.length === 0
                ? <tr><td colSpan={5} className="px-4 py-6 text-center text-sm text-gray-400">{t('Không có dữ liệu','No data')}</td></tr>
                : buckets.map(b => (
                  <tr key={b.label} className="border-b border-gray-50 hover:bg-gray-50">
                    <td className="px-4 py-2 font-medium text-gray-700">{b.label}</td>
                    <td className="px-4 py-2 text-right text-gray-600">{b.total.toLocaleString()}</td>
                    <td className="px-4 py-2 text-right text-emerald-600">{b.old_device.toLocaleString()}</td>
                    <td className="px-4 py-2 text-right text-purple-600">{b.supplier.toLocaleString()}</td>
                    <td className="px-4 py-2 text-right text-red-600">{b.scrap.toLocaleString()}</td>
                  </tr>
                ))
              }
            </tbody>
          </table>
        </div>
      </div>

      {/* Detail table */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
        <div className="px-5 py-3 border-b border-gray-100 flex items-center gap-3">
          <h3 className="text-sm font-semibold text-gray-700">{t('Chi tiết theo loại thiết bị','Detail by device type')}</h3>
          <input
            value={prodFilter}
            onChange={e => setProdFilter(e.target.value)}
            placeholder={t('Lọc tên thiết bị…','Filter device name…')}
            className="ml-auto border border-gray-200 rounded-lg px-3 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-blue-200 w-44"
          />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-100 text-xs text-gray-500 uppercase">
                <th className="px-4 py-2 cursor-pointer select-none hover:text-gray-700" onClick={() => thClick('product')}>
                  {t('Loại thiết bị','Device Type')} {sortCol==='product' ? (sortAsc ? '▲' : '▼') : ''}
                </th>
                <th className="px-4 py-2">{t('Kết quả','Outcome')}</th>
                <th className="px-4 py-2 text-right cursor-pointer select-none hover:text-gray-700" onClick={() => thClick('count')}>
                  {t('Số máy','Units')} {sortCol==='count' ? (sortAsc ? '▲' : '▼') : ''}
                </th>
                <th className="px-4 py-2 text-right cursor-pointer select-none hover:text-gray-700" onClick={() => thClick('avg_days')}>
                  {t('Tuổi TB','Avg Age')} {sortCol==='avg_days' ? (sortAsc ? '▲' : '▼') : ''}
                </th>
                <th className="px-4 py-2 text-right">{t('Trung vị','Median')}</th>
              </tr>
            </thead>
            <tbody>
              {filteredProducts.length === 0 ? (
                <tr><td colSpan={5} className="px-4 py-6 text-center text-sm text-gray-400">{t('Không có dữ liệu','No data')}</td></tr>
              ) : filteredProducts.map((r, i) => (
                <tr key={i} className="border-b border-gray-50 hover:bg-gray-50">
                  <td className="px-4 py-2 font-medium text-gray-800 text-xs">{r.product}</td>
                  <td className="px-4 py-2">
                    <span className={`text-xs px-2 py-0.5 rounded-full border ${DEST_BG_MAP[r.destination] ?? 'bg-gray-50 text-gray-600 border-gray-200'}`}>{r.dest_label}</span>
                  </td>
                  <td className="px-4 py-2 text-right text-gray-600 text-xs">{r.count.toLocaleString()}</td>
                  <td className="px-4 py-2 text-right font-semibold text-gray-800 text-xs">{fmtDays(r.avg_days)}</td>
                  <td className="px-4 py-2 text-right text-gray-500 text-xs">{fmtDays(r.median_days)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {filteredProducts.length > 0 && (
          <div className="px-5 py-2 text-xs text-gray-400 border-t border-gray-100">
            {t(`${filteredProducts.length} dòng (≥3 mẫu)`, `${filteredProducts.length} rows (≥3 samples)`)}
          </div>
        )}
      </div>
    </div>
  )
}

function CustomerLookupTab({ t }: { t: (vi: string, en: string) => string }) {
  const [custCode, setCustCode]     = useState('')
  const [inputCode, setInputCode]   = useState('')
  const [startDate, setStartDate]   = useState(() => {
    const d = new Date(); d.setDate(d.getDate() - 90)
    return d.toISOString().slice(0, 10)
  })
  const [endDate, setEndDate]       = useState(() => new Date().toISOString().slice(0, 10))
  const [loading, setLoading]       = useState(false)
  const [items, setItems]           = useState<BackFactoryResult[]>([])
  const [productNames, setProductNames] = useState<string[]>([])
  const [selProduct, setSelProduct] = useState<string>('')
  const [selStatus, setSelStatus]   = useState<string>('')
  const [error, setError]           = useState<string | null>(null)
  const [expanded, setExpanded]     = useState<Set<string>>(new Set())

  async function doSearch() {
    const code = inputCode.trim()
    if (!code) return
    setCustCode(code)
    setLoading(true); setError(null); setItems([]); setSelProduct(''); setSelStatus(''); setExpanded(new Set())
    try {
      const params = new URLSearchParams({ custCode: code, startDate, endDate })
      const res = await fetch('/api/crm/back-factory?' + params.toString())
      const json = await res.json()
      if (!res.ok) { setError(json.error ?? 'Lỗi không xác định'); return }
      setItems(json.items ?? [])
      setProductNames(json.productNames ?? [])
    } catch (e) {
      setError(String(e))
    } finally { setLoading(false) }
  }

  const filtered = items.filter(i => {
    if (selProduct && i.product_name !== selProduct) return false
    if (selStatus) {
      if (selStatus === '__no_record__') return !i.has_repair_record
      if (i.repair_status !== selStatus) return false
    }
    return true
  })

  // Collect statuses present in results for filter pills
  const statusOptions: { key: string; label: string; color: string; count: number }[] = []
  const statusMap = new Map<string, { label: string; color: string; count: number }>()
  for (const item of items) {
    const k = item.repair_status ?? '__no_record__'
    const existing = statusMap.get(k)
    if (existing) { existing.count++ }
    else statusMap.set(k, {
      label: item.repair_status_label ?? t('Chưa có hồ sơ', 'No record'),
      color: item.repair_status_color ?? 'bg-gray-100 text-gray-600',
      count: 1,
    })
  }
  for (const [key, v] of statusMap) statusOptions.push({ key, ...v })

  // ── Hashtag stats from repair_notes of filtered items ───────────────────
  const hashtagStats = (() => {
    const map = new Map<string, number>()
    for (const item of filtered) {
      const notes = item.repair_notes ?? ''
      const tags = notes.match(/#[\w]+/g) ?? []
      for (const tag of tags) {
        map.set(tag, (map.get(tag) ?? 0) + 1)
      }
      // Also check repair history
      for (const h of item.repair_history) {
        const htags = (h.notes ?? '').match(/#[\w]+/g) ?? []
        for (const tag of htags) {
          map.set(tag, (map.get(tag) ?? 0) + 1)
        }
      }
    }
    return [...map.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([tag, count]) => ({ tag, count }))
  })()

  const totalWithNotes  = filtered.filter(i => i.repair_notes).length
  const totalNoNotes    = filtered.filter(i => i.has_repair_record && !i.repair_notes).length

  // CRM dates come as "2026-08-20 11:18:00.0" — slice 10 chars for date only
  const fmtDate = (iso: string | null) => iso ? iso.slice(0, 10) : '—'

  return (
    <div className="space-y-4">
      {/* Search bar */}
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
        <p className="text-xs font-semibold text-gray-500 uppercase tracking-widest mb-3">
          {t('Tra cứu thiết bị theo mã khách hàng', 'Lookup devices by customer code')}
        </p>
        <div className="flex flex-wrap gap-2 items-end">
          <div>
            <p className="text-xs text-gray-400 mb-1">{t('Mã KH (CustID)', 'Customer Code')}</p>
            <div className="flex gap-1">
              <input value={inputCode} onChange={e => setInputCode(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && doSearch()}
                placeholder={t('Nhập mã KH...', 'Enter customer code...')}
                className="border border-blue-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-300 w-44 bg-blue-50" />
              <button onClick={doSearch} disabled={loading || !inputCode.trim()}
                className="px-4 py-1.5 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 font-medium">
                {loading ? '⏳' : '🔍'} {t('Tìm', 'Search')}
              </button>
            </div>
          </div>
          <div>
            <p className="text-xs text-gray-400 mb-1">{t('Từ ngày', 'From')}</p>
            <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)}
              className="border border-gray-200 rounded-lg px-2 py-1.5 text-sm focus:outline-none" />
          </div>
          <div>
            <p className="text-xs text-gray-400 mb-1">{t('Đến ngày', 'To')}</p>
            <input type="date" value={endDate} onChange={e => setEndDate(e.target.value)}
              className="border border-gray-200 rounded-lg px-2 py-1.5 text-sm focus:outline-none" />
          </div>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-sm text-red-700">{error}</div>
      )}

      {items.length > 0 && (
        <>
          {/* Summary */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-gray-500">
              {t('Mã KH', 'CustCode')}: <span className="font-bold text-gray-800">{custCode}</span>
              {' — '}{filtered.length}/{items.length} {t('thiết bị', 'devices')}
              {' — '}{items.filter(i => i.has_repair_record).length} {t('có hồ sơ CRM', 'with CRM record')}
              {' — '}{items.filter(i => i.repair_count > 1).length} {t('đã vào SC nhiều lần', 'repaired multiple times')}
            </span>
          </div>

          {/* Filter row: Product + Status */}
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            {/* ProductName pills */}
            {productNames.length > 1 && (
              <div className="flex flex-wrap gap-1.5 items-center">
                <span className="text-[10px] text-gray-400 uppercase tracking-wider mr-1">{t('Loại TB', 'Type')}</span>
                <button onClick={() => setSelProduct('')}
                  className={`px-3 py-1 text-xs rounded-full border font-medium transition-colors ${!selProduct ? 'bg-gray-800 text-white border-gray-800' : 'bg-white text-gray-600 border-gray-300 hover:border-gray-500'}`}>
                  {t('Tất cả', 'All')}
                </button>
                {productNames.map(p => (
                  <button key={p} onClick={() => setSelProduct(p === selProduct ? '' : p)}
                    className={`px-3 py-1 text-xs rounded-full border font-medium transition-colors ${selProduct === p ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-600 border-gray-300 hover:border-blue-400'}`}>
                    {p} ({items.filter(i => i.product_name === p).length})
                  </button>
                ))}
              </div>
            )}

            {/* Status pills */}
            {statusOptions.length > 0 && (
              <div className="flex flex-wrap gap-1.5 items-center">
                <span className="text-[10px] text-gray-400 uppercase tracking-wider mr-1">{t('Trạng thái', 'Status')}</span>
                <button onClick={() => setSelStatus('')}
                  className={`px-3 py-1 text-xs rounded-full border font-medium transition-colors ${!selStatus ? 'bg-gray-800 text-white border-gray-800' : 'bg-white text-gray-600 border-gray-300 hover:border-gray-500'}`}>
                  {t('Tất cả', 'All')} ({items.length})
                </button>
                {statusOptions.sort((a,b) => b.count - a.count).map(s => (
                  <button key={s.key} onClick={() => setSelStatus(s.key === selStatus ? '' : s.key)}
                    className={`px-3 py-1 text-xs rounded-full border font-medium transition-colors ${selStatus === s.key ? s.color + ' border-transparent' : 'bg-white text-gray-600 border-gray-300 hover:border-gray-500'}`}>
                    {s.label} ({s.count})
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Hashtag stats table */}
          {hashtagStats.length > 0 && (() => {
            const total = filtered.filter(i => i.has_repair_record).length
            const maxCount = hashtagStats[0]?.count ?? 1
            return (
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                <div className="px-4 pt-4 pb-2 flex items-center justify-between">
                  <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">
                    {t('Thống kê lỗi theo ghi chú', 'Fault stats by notes')}
                  </p>
                  <span className="text-[10px] text-gray-400">
                    {totalNoNotes > 0 && `${totalNoNotes} ${t('hồ sơ không ghi chú', 'records without notes')} · `}
                    {t('Tổng hồ sơ', 'Total records')}: <span className="font-bold text-gray-700">{total}</span>
                  </span>
                </div>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-gray-50 text-[10px] text-gray-500 uppercase tracking-wider">
                      <th className="px-4 py-2 text-left font-semibold w-8">#</th>
                      <th className="px-4 py-2 text-left font-semibold">{t('Loại lỗi (hashtag)', 'Fault type (hashtag)')}</th>
                      <th className="px-4 py-2 text-right font-semibold w-24">{t('Số lượng', 'Count')}</th>
                      <th className="px-4 py-2 text-right font-semibold w-20">{t('Tỉ lệ', 'Rate')}</th>
                      <th className="px-4 py-2 w-40"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {/* Tổng row */}
                    <tr className="bg-blue-50 font-semibold">
                      <td className="px-4 py-2.5 text-blue-400 text-xs">—</td>
                      <td className="px-4 py-2.5 text-blue-700 text-xs">{t('Tổng số hồ sơ sửa chữa', 'Total repair records')}</td>
                      <td className="px-4 py-2.5 text-right text-blue-800">{total}</td>
                      <td className="px-4 py-2.5 text-right text-blue-600">100%</td>
                      <td className="px-4 py-2.5">
                        <div className="h-2 bg-blue-200 rounded-full">
                          <div className="h-full bg-blue-500 rounded-full w-full" />
                        </div>
                      </td>
                    </tr>
                    {hashtagStats.map(({ tag, count }, i) => {
                      const pct  = total ? (count / total * 100).toFixed(1) : '0.0'
                      const barW = total ? Math.round(count / maxCount * 100) : 0
                      return (
                        <tr key={tag} className="hover:bg-gray-50">
                          <td className="px-4 py-2.5 text-gray-400 text-xs">{i + 1}</td>
                          <td className="px-4 py-2.5">
                            <span className="font-mono text-xs font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded">{tag}</span>
                          </td>
                          <td className="px-4 py-2.5 text-right font-bold text-gray-800">{count}</td>
                          <td className="px-4 py-2.5 text-right text-gray-500 tabular-nums">{pct}%</td>
                          <td className="px-4 py-2.5">
                            <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
                              <div className="h-full bg-blue-400 rounded-full transition-all" style={{ width: `${barW}%` }} />
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                    {/* Không ghi chú row */}
                    {totalNoNotes > 0 && (
                      <tr className="bg-gray-50 text-gray-400 italic">
                        <td className="px-4 py-2.5 text-xs">—</td>
                        <td className="px-4 py-2.5 text-xs">{t('Không có ghi chú', 'No notes')}</td>
                        <td className="px-4 py-2.5 text-right text-xs">{totalNoNotes}</td>
                        <td className="px-4 py-2.5 text-right text-xs">{total ? (totalNoNotes/total*100).toFixed(1) : 0}%</td>
                        <td className="px-4 py-2.5">
                          <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
                            <div className="h-full bg-gray-300 rounded-full" style={{ width: `${total ? Math.round(totalNoNotes/maxCount*100) : 0}%` }} />
                          </div>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )
          })()}

          {/* Results table */}
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-gray-50 text-gray-500 uppercase tracking-widest text-[10px]">
                    <th className="px-3 py-2.5 text-left font-semibold">#</th>
                    <th className="px-3 py-2.5 text-left font-semibold">{t('Thiết bị', 'Device')}</th>
                    <th className="px-3 py-2.5 text-left font-semibold">IMEI</th>
                    <th className="px-3 py-2.5 text-left font-semibold">{t('Biển số', 'Plate')}</th>
                    <th className="px-3 py-2.5 text-left font-semibold">{t('Kho về', 'WH')}</th>
                    <th className="px-3 py-2.5 text-left font-semibold">{t('Trạng thái SC', 'Repair Status')}</th>
                    <th className="px-3 py-2.5 text-left font-semibold">{t('Mô tả lỗi', 'Description')}</th>
                    <th className="px-3 py-2.5 text-left font-semibold">{t('KT sửa', 'Repaired by')}</th>
                    <th className="px-3 py-2.5 text-left font-semibold">{t('Vào SC', 'In')}</th>
                    <th className="px-3 py-2.5 text-left font-semibold">{t('Hoàn thành', 'Done')}</th>
                    <th className="px-3 py-2.5 text-left font-semibold">{t('Kết quả', 'Result')}</th>
                    <th className="px-3 py-2.5 text-left font-semibold">{t('Lần SC', 'SC#')}</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((item, idx) => {
                    const key    = item.bf_id || String(idx)
                    const isOpen = expanded.has(key)
                    const toggleExpand = () => setExpanded(prev => {
                      const next = new Set(prev)
                      isOpen ? next.delete(key) : next.add(key)
                      return next
                    })
                    return (
                      <>
                        <tr key={key}
                          onClick={item.repair_count > 1 ? toggleExpand : undefined}
                          className={`border-b border-gray-50 transition-colors ${!item.has_repair_record ? 'opacity-55' : ''} ${item.repair_count > 1 ? 'cursor-pointer hover:bg-blue-50' : 'hover:bg-gray-50'}`}>
                          <td className="px-3 py-2 text-gray-400">{idx + 1}</td>
                          <td className="px-3 py-2 font-medium text-gray-800">{item.product_name || '—'}</td>
                          <td className="px-3 py-2 font-mono text-gray-500 text-[11px]">{item.imei || '—'}</td>
                          <td className="px-3 py-2 text-gray-700 whitespace-nowrap">{item.car_number || '—'}</td>
                          <td className="px-3 py-2 text-gray-500 whitespace-nowrap">{item.repair_warehouse || item.wh_name || '—'}</td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            {item.repair_status ? (
                              <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${item.repair_status_color ?? 'bg-gray-100 text-gray-700'}`}>
                                {item.repair_status_label}
                              </span>
                            ) : (
                              <span className="text-gray-300 italic text-[10px]">{t('Chưa có hồ sơ', 'No record')}</span>
                            )}
                          </td>
                          <td className="px-3 py-2 max-w-[200px] text-gray-700">{item.repair_notes || '—'}</td>
                          <td className="px-3 py-2 text-gray-600 whitespace-nowrap">{item.sender_name || '—'}</td>
                          <td className="px-3 py-2 text-gray-500 whitespace-nowrap">{fmtDate(item.sent_at)}</td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            {item.completed_at ? (
                              <div>
                                <div className="text-gray-700">{fmtDate(item.completed_at)}</div>
                                {item.completer_name && <div className="text-[10px] text-gray-400">{item.completer_name}</div>}
                              </div>
                            ) : '—'}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            {item.repair_finish_label || item.repair_destination_label ? (
                              <div>
                                {item.repair_finish_label && <div className="text-[10px] text-gray-600">{item.repair_finish_label}</div>}
                                {item.repair_destination_label && <div className={`text-[10px] font-semibold ${item.repair_destination_color ?? ''}`}>{item.repair_destination_label}</div>}
                              </div>
                            ) : '—'}
                          </td>
                          <td className="px-3 py-2 text-center">
                            {item.repair_count > 0 ? (
                              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${item.repair_count > 1 ? 'bg-orange-100 text-orange-700' : 'bg-gray-100 text-gray-600'}`}>
                                {item.repair_count}{item.repair_count > 1 ? ` ${isOpen ? '▲' : '▼'}` : ''}
                              </span>
                            ) : '—'}
                          </td>
                        </tr>
                        {/* Expanded: all repair history */}
                        {isOpen && item.repair_history.slice(1).map((h, hi) => (
                          <tr key={`${key}-h${hi}`} className="bg-blue-50 border-b border-blue-100">
                            <td className="px-3 py-1.5 text-blue-300">{idx + 1}.{hi + 2}</td>
                            <td className="px-3 py-1.5 text-blue-400 italic" colSpan={2}>{t('Lần trước', 'Earlier')}</td>
                            <td className="px-3 py-1.5 text-gray-500">—</td>
                            <td className="px-3 py-1.5 text-gray-500 whitespace-nowrap">{h.warehouse || '—'}</td>
                            <td className="px-3 py-1.5">
                              {h.status_label && (
                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${h.status_color ?? 'bg-gray-100 text-gray-600'}`}>
                                  {h.status_label}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-1.5 text-gray-700 max-w-[200px]">{h.notes || '—'}</td>
                            <td className="px-3 py-1.5 text-gray-600 whitespace-nowrap">{h.sender || '—'}</td>
                            <td className="px-3 py-1.5 text-gray-500 whitespace-nowrap">{fmtDate(h.sent_at)}</td>
                            <td className="px-3 py-1.5 whitespace-nowrap">
                              {h.completed_at ? (
                                <div>
                                  <div className="text-gray-500">{fmtDate(h.completed_at)}</div>
                                  {h.completer && <div className="text-[10px] text-gray-400">{h.completer}</div>}
                                </div>
                              ) : '—'}
                            </td>
                            <td className="px-3 py-1.5 whitespace-nowrap">
                              {h.finish_label || h.dest_label ? (
                                <div>
                                  {h.finish_label && <div className="text-[10px] text-gray-600">{h.finish_label}</div>}
                                  {h.dest_label && <div className={`text-[10px] font-semibold ${h.dest_color ?? ''}`}>{h.dest_label}</div>}
                                </div>
                              ) : '—'}
                            </td>
                            <td />
                          </tr>
                        ))}
                      </>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {!loading && custCode && items.length === 0 && !error && (
        <div className="text-center py-10 text-gray-400">
          {t('Không tìm thấy thiết bị nào cho mã KH này trong khoảng thời gian đã chọn.', 'No devices found for this customer code in the selected date range.')}
        </div>
      )}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// WeeklyReportTab — Tổng hợp kết quả sửa chữa theo tuần + xuất báo cáo Word
// ─────────────────────────────────────────────────────────────────────────────
interface WeeklySummary {
  from: string; to: string; total: number
  repaired: number; repairedPct: number
  warranty: number; warrantyPct: number
  noFault:  number; noFaultPct:  number
  broken:   number; brokenPct:   number
  byProduct: { product: string; delivered: number; repaired: number; warranty: number; noFault: number; broken: number }[]
}

interface ErrorMatrix {
  errors: string[]; devices: string[]
  matrix: Record<string, Record<string, number>>
  totalByError: Record<string, number>; totalByDevice: Record<string, number>
}

interface HotroDetail {
  from: string; to: string
  days: { date: string; total: number; fast: number; normal: number; slow: number; scheduled: number; followup: number; staff: Record<string, number> }[]
  staffNames: string[]
  totals: { total: number; fast: number; fastPct: number; byStaff: Record<string, number> }
  errMatrix: ErrorMatrix
}

const OUTCOME_COLORS = ['#22c55e','#f59e0b','#3b82f6','#ef4444']

// Chụp một SVG element thành base64 PNG
async function svgToBase64(svgEl: SVGSVGElement): Promise<string> {
  return new Promise(resolve => {
    const w = svgEl.clientWidth || 800
    const h = svgEl.clientHeight || 300
    const clone = svgEl.cloneNode(true) as SVGSVGElement
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
    clone.setAttribute('width', String(w * 2))
    clone.setAttribute('height', String(h * 2))
    // Embed white background
    const rect = document.createElementNS('http://www.w3.org/2000/svg','rect')
    rect.setAttribute('width', '100%'); rect.setAttribute('height','100%'); rect.setAttribute('fill','white')
    clone.insertBefore(rect, clone.firstChild)
    const svgStr = new XMLSerializer().serializeToString(clone)
    const blob   = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' })
    const url    = URL.createObjectURL(blob)
    const img    = new Image()
    img.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = w * 2; canvas.height = h * 2
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = 'white'; ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      URL.revokeObjectURL(url)
      resolve(canvas.toDataURL('image/png'))
    }
    img.onerror = () => { URL.revokeObjectURL(url); resolve('') }
    img.src = url
  })
}

function WeeklyReportTab({ t }: { t: (vi: string, en: string) => string }) {
  function defaultWeek() {
    const now = new Date(); const day = now.getDay()
    const offset = day === 0 ? -6 : 1 - day
    const mon = new Date(now); mon.setDate(now.getDate() + offset)
    const fmt = (d: Date) => d.toISOString().split('T')[0]
    return { from: fmt(mon), to: fmt(now) }
  }
  const dw = defaultWeek()
  const [from, setFrom]           = useState(dw.from)
  const [to, setTo]               = useState(dw.to)
  const [repairData, setRepairData] = useState<WeeklySummary | null>(null)
  const [repairErr, setRepairErr] = useState<ErrorMatrix | null>(null)
  const [hotroData, setHotroData] = useState<HotroDetail | null>(null)
  const [loading, setLoading]     = useState(false)
  const [genLoading, setGenLoading] = useState(false)
  const [genStatus, setGenStatus]   = useState('')

  // Refs for chart capture
  const chartRepairRef  = useRef<HTMLDivElement>(null)
  const chartRepairRef2 = useRef<HTMLDivElement>(null)
  const chartHotroRef   = useRef<HTMLDivElement>(null)
  const chartHotroRef2  = useRef<HTMLDivElement>(null)

  async function load() {
    setLoading(true)
    const [r1, r2, r3] = await Promise.all([
      fetch(`/api/repair-tracking/weekly-summary?from=${from}&to=${to}`).then(r => r.json()),
      fetch(`/api/repair-tracking/weekly-error-matrix?from=${from}&to=${to}`).then(r => r.json()),
      fetch(`/api/ho-tro/weekly-detail?from=${from}&to=${to}`).then(r => r.json()),
    ])
    setRepairData(r1)
    setRepairErr(r2)
    setHotroData(r3)
    setLoading(false)
  }

  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  async function captureCharts() {
    const images: { id: string; base64: string }[] = []
    const refs = [
      { id: 'repair_outcome', ref: chartRepairRef },
      { id: 'repair_by_device', ref: chartRepairRef2 },
      { id: 'hotro_daily', ref: chartHotroRef },
      { id: 'hotro_staff', ref: chartHotroRef2 },
    ]
    for (const { id, ref } of refs) {
      const el = ref.current
      if (!el) continue
      const svg = el.querySelector('svg')
      if (!svg) continue
      const base64 = await svgToBase64(svg as SVGSVGElement)
      if (base64) images.push({ id, base64 })
    }
    return images
  }

  async function handleGenerateWord() {
    if (!repairData || !hotroData) return
    setGenLoading(true)
    setGenStatus(t('Đang chụp biểu đồ...', 'Capturing charts...'))
    try {
      const allChartImages = await captureCharts()
      const repairCharts = allChartImages.filter(i => i.id.startsWith('repair'))
      const hotroCharts  = allChartImages.filter(i => i.id.startsWith('hotro'))

      setGenStatus(t('Đang tạo file Word...', 'Generating Word file...'))

      const weekLabel = `${from.split('-').reverse().join('/')} – ${to.split('-').reverse().join('/')}`

      const res = await fetch('/api/reports/weekly-docx', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          weekLabel,
          hotro: {
            days:        hotroData.days,
            errMatrix:   hotroData.errMatrix,
            staffNames:  hotroData.staffNames,
            chartImages: hotroCharts,
          },
          repair: {
            summary: {
              total:       repairData.total,
              repaired:    repairData.repaired,    repairedPct: repairData.repairedPct,
              warranty:    repairData.warranty,    warrantyPct: repairData.warrantyPct,
              noFault:     repairData.noFault,     noFaultPct:  repairData.noFaultPct,
              broken:      repairData.broken,      brokenPct:   repairData.brokenPct,
            },
            byProduct:   repairData.byProduct,
            errorMatrix: repairErr ?? { errors:[], devices:[], matrix:{}, totalByError:{}, totalByDevice:{} },
            chartImages: repairCharts,
          },
        }),
      })

      if (!res.ok) { alert(t('Lỗi tạo file báo cáo', 'Error generating report')); return }
      const blob = await res.blob()
      const url  = URL.createObjectURL(blob)
      const a    = document.createElement('a')
      const slug = from.replace(/-/g, '') + '_' + to.replace(/-/g, '')
      a.href = url; a.download = `Bao_cao_tuan_${slug}.docx`; a.click()
      URL.revokeObjectURL(url)
      setGenStatus('')
    } catch (e) {
      console.error(e)
      alert(t('Lỗi khi tạo file', 'Error generating file'))
      setGenStatus('')
    } finally {
      setGenLoading(false)
    }
  }

  const outcomeData = repairData ? [
    { name: t('Đã sửa','Repaired'),  value: repairData.repaired, pct: repairData.repairedPct },
    { name: t('Bảo hành','Warranty'),value: repairData.warranty, pct: repairData.warrantyPct },
    { name: t('Không lỗi','No Fault'),value: repairData.noFault, pct: repairData.noFaultPct },
    { name: t('Báo phế','Broken'),   value: repairData.broken,  pct: repairData.brokenPct },
  ] : []

  const colorMap: Record<string, { bg: string; text: string; border: string }> = {
    emerald: { bg: 'bg-emerald-50', text: 'text-emerald-600', border: 'border-emerald-200' },
    amber:   { bg: 'bg-amber-50',   text: 'text-amber-600',   border: 'border-amber-200'   },
    blue:    { bg: 'bg-blue-50',    text: 'text-blue-600',    border: 'border-blue-200'    },
    red:     { bg: 'bg-red-50',     text: 'text-red-600',     border: 'border-red-200'     },
  }
  const outcomeCards = repairData ? [
    { label: t('Đã sửa xong','Repaired'), count: repairData.repaired, pct: repairData.repairedPct, color: 'emerald' },
    { label: t('Gửi bảo hành','Warranty'),count: repairData.warranty, pct: repairData.warrantyPct, color: 'amber'   },
    { label: t('Không lỗi','No Fault'),   count: repairData.noFault,  pct: repairData.noFaultPct,  color: 'blue'    },
    { label: t('Báo phế','Broken'),       count: repairData.broken,   pct: repairData.brokenPct,   color: 'red'     },
  ] : []

  return (
    <div className="space-y-6">
      {/* ── Controls ─────────────────────────────────────────────────────── */}
      <div className="flex flex-wrap gap-3 items-end">
        <div>
          <label className="block text-xs text-gray-500 mb-1">{t('Từ ngày','From')}</label>
          <input type="date" value={from} onChange={e => setFrom(e.target.value)}
            className="border border-gray-200 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400" />
        </div>
        <div>
          <label className="block text-xs text-gray-500 mb-1">{t('Đến ngày','To')}</label>
          <input type="date" value={to} onChange={e => setTo(e.target.value)}
            className="border border-gray-200 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400" />
        </div>
        <button onClick={load} disabled={loading}
          className="px-4 py-1.5 bg-blue-600 text-white text-sm rounded-lg hover:bg-blue-700 disabled:opacity-50 font-medium">
          {loading ? t('Đang tải...','Loading...') : t('Xem','View')}
        </button>
        <button onClick={handleGenerateWord} disabled={!repairData || !hotroData || genLoading}
          className="px-4 py-2 bg-indigo-600 text-white text-sm rounded-lg hover:bg-indigo-700 disabled:opacity-50 font-medium flex items-center gap-2 shadow-sm">
          📄 {genLoading ? (genStatus || t('Đang tạo...','Generating...')) : t('Tải báo cáo tuần (.docx)','Download Weekly Report (.docx)')}
        </button>
      </div>

      {loading && <div className="text-center py-12 text-gray-400">{t('Đang tải dữ liệu...','Loading...')}</div>}

      {repairData && !loading && (
        <>
          {/* ══ PHẦN SỬA CHỮA ══════════════════════════════════════════════ */}
          <div className="rounded-xl border border-gray-200 bg-white p-5 space-y-5">
            <h3 className="font-semibold text-gray-800 text-sm uppercase tracking-wide">
              🔧 {t('Tổng hợp sửa chữa','Repair Summary')}
            </h3>

            {/* Outcome Cards */}
            <div>
              <p className="text-xs text-gray-500 mb-2 uppercase tracking-wide">
                {t('OUTCOME SUMMARY','OUTCOME SUMMARY')} — {repairData.total.toLocaleString()} {t('HOÀN THÀNH','DELIVERED')}
              </p>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                {outcomeCards.map(c => {
                  const col = colorMap[c.color]
                  return (
                    <div key={c.color} className={`rounded-xl border p-4 ${col.bg} ${col.border}`}>
                      <div className={`text-3xl font-bold ${col.text}`}>{c.count}</div>
                      <div className="text-sm text-gray-600 mt-0.5">{c.label}</div>
                      <div className={`text-xl font-semibold ${col.text} mt-1`}>{c.pct}%</div>
                    </div>
                  )
                })}
              </div>
              {repairData.total > 0 && (
                <div className="mt-3 flex rounded-full overflow-hidden h-2 gap-px">
                  <div className="bg-emerald-500" style={{ width: `${repairData.repairedPct}%` }} />
                  <div className="bg-amber-500"   style={{ width: `${repairData.warrantyPct}%` }} />
                  <div className="bg-blue-500"    style={{ width: `${repairData.noFaultPct}%` }} />
                  <div className="bg-red-500"     style={{ width: `${repairData.brokenPct}%` }} />
                </div>
              )}
            </div>

            {/* Charts row */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Pie chart — Outcome */}
              <div ref={chartRepairRef} className="bg-gray-50 rounded-xl p-3">
                <p className="text-xs font-medium text-gray-500 mb-2 uppercase">{t('Kết quả','Outcome')}</p>
                <ResponsiveContainer width="100%" height={220}>
                  <PieChart>
                    <Pie data={outcomeData} dataKey="value" cx="50%" cy="50%" outerRadius={80}
                      label={({ name, pct }) => `${name} ${pct}%`} labelLine={false}>
                      {outcomeData.map((_, i) => <Cell key={i} fill={OUTCOME_COLORS[i]} />)}
                    </Pie>
                    <Tooltip formatter={(v: number, n: string) => [v, n]} />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              {/* Stacked bar — By device */}
              <div ref={chartRepairRef2} className="bg-gray-50 rounded-xl p-3">
                <p className="text-xs font-medium text-gray-500 mb-2 uppercase">{t('Theo thiết bị','By Device')}</p>
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart data={repairData.byProduct} margin={{ top: 5, right: 10, left: -20, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                    <XAxis dataKey="product" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="repaired" stackId="a" fill="#22c55e" name={t('Sửa xong','Repaired')} />
                    <Bar dataKey="warranty" stackId="a" fill="#f59e0b" name={t('Bảo hành','Warranty')} />
                    <Bar dataKey="noFault"  stackId="a" fill="#3b82f6" name={t('Không lỗi','No Fault')} />
                    <Bar dataKey="broken"   stackId="a" fill="#ef4444" name={t('Báo phế','Broken')} radius={[3,3,0,0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* By Device Table */}
            {repairData.byProduct.length > 0 && (
              <div>
                <p className="text-xs font-medium text-gray-500 mb-2 uppercase tracking-wide">{t('THEO LOẠI THIẾT BỊ','BY DEVICE TYPE')}</p>
                <div className="overflow-x-auto rounded-xl border border-gray-200">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-gray-50 border-b border-gray-200">
                        <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase">{t('Thiết bị','Device')}</th>
                        <th className="text-right px-4 py-3 text-xs font-semibold text-gray-500 uppercase">{t('Hoàn thành','Delivered')}</th>
                        <th className="text-right px-4 py-3 text-xs font-semibold text-emerald-600 uppercase">{t('Sửa xong','Repaired')}</th>
                        <th className="text-right px-4 py-3 text-xs font-semibold text-amber-600 uppercase">{t('Bảo hành','Warranty')}</th>
                        <th className="text-right px-4 py-3 text-xs font-semibold text-blue-600 uppercase">{t('Không lỗi','No Fault')}</th>
                        <th className="text-right px-4 py-3 text-xs font-semibold text-red-600 uppercase">{t('Báo phế','Broken')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {repairData.byProduct.map((row, i) => (
                        <tr key={row.product} className={`border-b border-gray-100 ${i % 2 === 0 ? 'bg-white' : 'bg-gray-50/50'}`}>
                          <td className="px-4 py-2.5 font-medium text-gray-700">{row.product}</td>
                          <td className="px-4 py-2.5 text-right font-semibold text-gray-800">{row.delivered}</td>
                          <td className="px-4 py-2.5 text-right text-emerald-600 font-medium">{row.repaired || '—'}</td>
                          <td className="px-4 py-2.5 text-right text-amber-600 font-medium">{row.warranty || '—'}</td>
                          <td className="px-4 py-2.5 text-right text-blue-600 font-medium">{row.noFault || '—'}</td>
                          <td className="px-4 py-2.5 text-right text-red-600 font-medium">{row.broken || '—'}</td>
                        </tr>
                      ))}
                      <tr className="bg-gray-100 font-semibold border-t-2 border-gray-200">
                        <td className="px-4 py-2.5 text-gray-800">{t('Tổng cộng','Total')}</td>
                        <td className="px-4 py-2.5 text-right text-gray-800">{repairData.total}</td>
                        <td className="px-4 py-2.5 text-right text-emerald-700">{repairData.repaired}</td>
                        <td className="px-4 py-2.5 text-right text-amber-700">{repairData.warranty}</td>
                        <td className="px-4 py-2.5 text-right text-blue-700">{repairData.noFault}</td>
                        <td className="px-4 py-2.5 text-right text-red-700">{repairData.broken}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Error × Device matrix (repair hashtags) */}
            {repairErr && repairErr.errors.length > 0 && (
              <div>
                <p className="text-xs font-medium text-gray-500 mb-2 uppercase tracking-wide">
                  {t('LỖI THEO THIẾT BỊ (từ ghi chú #hashtag)','ERRORS BY DEVICE (from #hashtag notes)')}
                </p>
                <div className="overflow-x-auto rounded-xl border border-gray-200 text-xs">
                  <table className="w-full">
                    <thead>
                      <tr className="bg-slate-800 text-white">
                        <th className="text-left px-3 py-2 font-semibold">{t('Lỗi','Error')}</th>
                        {repairErr.devices.map(d => <th key={d} className="px-3 py-2 font-semibold text-center">{d}</th>)}
                        <th className="px-3 py-2 font-semibold text-center">{t('Tổng','Total')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {repairErr.errors.map((err, ri) => (
                        <tr key={err} className={ri % 2 === 0 ? 'bg-white' : 'bg-gray-50'}>
                          <td className="px-3 py-2 font-medium text-gray-700">{err}</td>
                          {repairErr.devices.map(dev => (
                            <td key={dev} className="px-3 py-2 text-center text-gray-600">
                              {repairErr.matrix[err]?.[dev] || '—'}
                            </td>
                          ))}
                          <td className="px-3 py-2 text-center font-semibold text-gray-800">
                            {repairErr.totalByError[err] || '—'}
                          </td>
                        </tr>
                      ))}
                      <tr className="bg-blue-50 font-semibold border-t border-blue-200">
                        <td className="px-3 py-2 text-gray-800">{t('Tổng','Total')}</td>
                        {repairErr.devices.map(dev => (
                          <td key={dev} className="px-3 py-2 text-center text-gray-800">
                            {repairErr.totalByDevice[dev] || '—'}
                          </td>
                        ))}
                        <td className="px-3 py-2 text-center text-gray-800">
                          {Object.values(repairErr.totalByError).reduce((s,v) => s+v, 0)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {repairData.total === 0 && (
              <div className="text-center py-10 text-gray-400 text-sm">
                {t('Không có thiết bị nào hoàn thành trong khoảng thời gian này.','No completed devices in this date range.')}
              </div>
            )}
          </div>

          {/* ══ PHẦN HỖ TRỢ KỸ THUẬT ═════════════════════════════════════ */}
          {hotroData && (
            <div className="rounded-xl border border-gray-200 bg-white p-5 space-y-5">
              <h3 className="font-semibold text-gray-800 text-sm uppercase tracking-wide">
                🎧 {t('Tổng hợp Hỗ trợ kỹ thuật','Technical Support Summary')}
              </h3>

              {/* KPI row */}
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl bg-blue-50 border border-blue-200 p-3 text-center">
                  <div className="text-2xl font-bold text-blue-700">{hotroData.totals.total}</div>
                  <div className="text-xs text-blue-600 mt-0.5">{t('Tổng yêu cầu','Total Requests')}</div>
                </div>
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-center">
                  <div className="text-2xl font-bold text-emerald-700">{hotroData.totals.fastPct}%</div>
                  <div className="text-xs text-emerald-600 mt-0.5">{t('Tỉ lệ nhanh','Fast Rate')}</div>
                </div>
                <div className="rounded-xl bg-violet-50 border border-violet-200 p-3 text-center">
                  <div className="text-2xl font-bold text-violet-700">{hotroData.staffNames.length}</div>
                  <div className="text-xs text-violet-600 mt-0.5">{t('Nhân viên','Staff')}</div>
                </div>
              </div>

              {/* Charts row */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Daily bar chart */}
                <div ref={chartHotroRef} className="bg-gray-50 rounded-xl p-3">
                  <p className="text-xs font-medium text-gray-500 mb-2 uppercase">{t('Yêu cầu theo ngày','Daily Requests')}</p>
                  <ResponsiveContainer width="100%" height={220}>
                    <BarChart data={hotroData.days} margin={{ top: 5, right: 10, left: -20, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                      <XAxis dataKey="date" tickFormatter={d => d.slice(5).replace('-','/')} tick={{ fontSize: 10 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip labelFormatter={d => `Ngày ${d}`} />
                      <Bar dataKey="fast"      stackId="a" fill="#34d399" name={t('Nhanh','Fast')} />
                      <Bar dataKey="normal"    stackId="a" fill="#60a5fa" name={t('Thường','Normal')} />
                      <Bar dataKey="slow"      stackId="a" fill="#fb923c" name={t('Thấp','Slow')} />
                      <Bar dataKey="scheduled" stackId="a" fill="#c084fc" name={t('Hẹn','Scheduled')} radius={[3,3,0,0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                {/* Staff bar chart */}
                <div ref={chartHotroRef2} className="bg-gray-50 rounded-xl p-3">
                  <p className="text-xs font-medium text-gray-500 mb-2 uppercase">{t('Yêu cầu theo nhân viên','Requests by Staff')}</p>
                  <ResponsiveContainer width="100%" height={220}>
                    <BarChart
                      data={hotroData.staffNames.map(s => ({ name: s, count: hotroData.totals.byStaff[s] ?? 0 }))}
                      margin={{ top: 5, right: 10, left: -20, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                      <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar dataKey="count" name={t('Yêu cầu','Requests')} fill="#6366f1" radius={[4,4,0,0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Daily detail table */}
              {hotroData.days.length > 0 && (
                <div>
                  <p className="text-xs font-medium text-gray-500 mb-2 uppercase tracking-wide">{t('CHI TIẾT THEO NGÀY','DAILY DETAIL')}</p>
                  <div className="overflow-x-auto rounded-xl border border-gray-200 text-xs">
                    <table className="w-full">
                      <thead>
                        <tr className="bg-slate-800 text-white">
                          <th className="text-left px-3 py-2">{t('Ngày','Date')}</th>
                          <th className="px-3 py-2 text-center">{t('Tổng','Total')}</th>
                          <th className="px-3 py-2 text-center text-emerald-300">{t('Nhanh','Fast')}</th>
                          <th className="px-3 py-2 text-center text-blue-300">{t('Thường','Normal')}</th>
                          <th className="px-3 py-2 text-center text-orange-300">{t('Thấp','Slow')}</th>
                          {hotroData.staffNames.map(s => <th key={s} className="px-3 py-2 text-center">{s}</th>)}
                        </tr>
                      </thead>
                      <tbody>
                        {hotroData.days.map((d, i) => (
                          <tr key={d.date} className={i % 2 === 0 ? 'bg-white' : 'bg-gray-50'}>
                            <td className="px-3 py-2 font-medium text-gray-700">{d.date.slice(5).replace('-','/')}</td>
                            <td className="px-3 py-2 text-center font-semibold text-gray-800">{d.total}</td>
                            <td className="px-3 py-2 text-center text-emerald-600">{d.fast || '—'}</td>
                            <td className="px-3 py-2 text-center text-blue-600">{d.normal || '—'}</td>
                            <td className="px-3 py-2 text-center text-orange-600">{d.slow || '—'}</td>
                            {hotroData.staffNames.map(s => (
                              <td key={s} className="px-3 py-2 text-center text-gray-600">{d.staff[s] || '—'}</td>
                            ))}
                          </tr>
                        ))}
                        <tr className="bg-blue-50 font-semibold border-t-2 border-blue-200">
                          <td className="px-3 py-2 text-gray-800">{t('Tổng','Total')}</td>
                          <td className="px-3 py-2 text-center text-gray-800">{hotroData.totals.total}</td>
                          <td className="px-3 py-2 text-center text-emerald-700">{hotroData.totals.fast}</td>
                          <td className="px-3 py-2 text-center text-blue-700">{hotroData.days.reduce((s,d) => s+d.normal,0)}</td>
                          <td className="px-3 py-2 text-center text-orange-700">{hotroData.days.reduce((s,d) => s+d.slow,0)}</td>
                          {hotroData.staffNames.map(s => (
                            <td key={s} className="px-3 py-2 text-center text-gray-800">{hotroData.totals.byStaff[s] ?? '—'}</td>
                          ))}
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Error × Device matrix (ho tro) */}
              {hotroData.errMatrix.errors.length > 0 && (
                <div>
                  <p className="text-xs font-medium text-gray-500 mb-2 uppercase tracking-wide">{t('LỖI × THIẾT BỊ','ERROR × DEVICE')}</p>
                  <div className="overflow-x-auto rounded-xl border border-gray-200 text-xs">
                    <table className="w-full">
                      <thead>
                        <tr className="bg-slate-800 text-white">
                          <th className="text-left px-3 py-2">{t('Lỗi','Error')}</th>
                          {hotroData.errMatrix.devices.map(d => <th key={d} className="px-3 py-2 text-center">{d}</th>)}
                          <th className="px-3 py-2 text-center">{t('Tổng','Total')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {hotroData.errMatrix.errors.map((err, ri) => (
                          <tr key={err} className={ri % 2 === 0 ? 'bg-white' : 'bg-gray-50'}>
                            <td className="px-3 py-2 font-medium text-gray-700">{err}</td>
                            {hotroData.errMatrix.devices.map(dev => (
                              <td key={dev} className="px-3 py-2 text-center text-gray-600">
                                {hotroData.errMatrix.matrix[err]?.[dev] || '—'}
                              </td>
                            ))}
                            <td className="px-3 py-2 text-center font-semibold text-gray-800">
                              {hotroData.errMatrix.totalByError[err]}
                            </td>
                          </tr>
                        ))}
                        <tr className="bg-blue-50 font-semibold border-t border-blue-200">
                          <td className="px-3 py-2 text-gray-800">{t('Tổng','Total')}</td>
                          {hotroData.errMatrix.devices.map(dev => (
                            <td key={dev} className="px-3 py-2 text-center text-gray-800">
                              {hotroData.errMatrix.totalByDevice[dev] || '—'}
                            </td>
                          ))}
                          <td className="px-3 py-2 text-center text-gray-800">
                            {Object.values(hotroData.errMatrix.totalByError).reduce((s,v) => s+v,0)}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}

export default function RepairTrackingDashboard({ externalLang }: { externalLang?: 'vi' | 'en' }) {
  const internal = useLang()
  const lang  = externalLang ?? internal.lang
  const toggle = internal.toggle
  const t = (vi: string, en: string) => lang === 'vi' ? vi : en
  const PAGE_SIZE = 50
  const [activeTab, setActiveTab]   = useState<'list'|'repair'|'failure'|'hashtag'|'customer'|'age'|'weekly'|'crm-report'>('list')
  const [items, setItems]           = useState<RepairItem[]>([])
  const [total, setTotal]           = useState(0)
  const [page, setPage]             = useState(0)
  const [counts, setCounts]         = useState<StatusCounts>({ cho_gui:0, da_gui:0, da_sua_xong:0, old_device:0, scrap:0, supplier:0 })
  const [loading, setLoading]       = useState(true)
  const [filterStatus, setFilter]   = useState<string>('')
  const [filterProduct, setFilterP] = useState('')
  const [filterImei, setFilterImei] = useState('')
  const [imeiInput, setImeiInput]   = useState('')
  const [filterTag, setFilterTag]   = useState('')
  const [modal, setModal]           = useState<{ type:'send'|'complete'; item:RepairItem }|null>(null)
  const [exporting, setExporting]   = useState(false)

  const load = useCallback(async()=>{
    setLoading(true)
    const params = new URLSearchParams()
    if (filterStatus)  params.set('status',filterStatus)
    if (filterProduct) params.set('product',filterProduct)
    if (filterImei)    params.set('imei',filterImei)
    params.set('limit', String(PAGE_SIZE))
    params.set('offset', String(page * PAGE_SIZE))
    const res = await fetch('/api/repair-tracking?'+params.toString())
    const d   = await res.json()
    setItems(d.items??[]); setTotal(d.total??0)
    if (d.statusCounts) setCounts(d.statusCounts)
    setLoading(false)
  },[filterStatus,filterProduct,filterImei,page])

  // Reset page when filters change
  useEffect(()=>{ setPage(0) },[filterStatus,filterProduct,filterImei])
  useEffect(()=>{ load() },[load])

  const displayItems = filterTag
    ? items.filter(i => i.notes?.toLowerCase().includes(`#${filterTag.toLowerCase()}`))
    : items

  async function handleExport() {
    setExporting(true)
    try {
      const params = new URLSearchParams()
      if (filterImei)    params.set('imei',filterImei)
      if (filterProduct) params.set('product',filterProduct)
      if (filterStatus)  params.set('status',filterStatus)
      const res  = await fetch('/api/repair-tracking/export?'+params.toString())
      if (!res.ok) { alert(t('Lỗi xuất file','Export error')); return }
      const blob = await res.blob()
      const url  = URL.createObjectURL(blob)
      const a    = document.createElement('a')
      a.href=url; a.download=`repair-history-${new Date().toISOString().split('T')[0]}.xlsx`; a.click()
      URL.revokeObjectURL(url)
    } finally { setExporting(false) }
  }

  function handleFilterByTag(tag: string) { setFilterTag(tag); setActiveTab('list') }

  const isStatsTab = activeTab === 'repair' || activeTab === 'failure' || activeTab === 'hashtag'

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-semibold text-gray-800">{t('Theo dõi sửa chữa','Repair Tracking')}</h1>
          <p className="text-xs text-gray-500 mt-0.5">{total.toLocaleString()} {t('thiết bị','devices')}</p>
        </div>
        {!externalLang && (
          <button onClick={toggle} className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-gray-200 rounded-lg hover:bg-gray-50">
            🌐 {lang === 'vi' ? 'VI | EN' : 'EN | VI'}
          </button>
        )}
      </div>

      <div className="flex gap-1 bg-gray-100 rounded-xl p-1 w-fit flex-wrap">
        {([
          ['list',       t('📋 Danh sách','📋 List')],
          ['repair',     t('📊 Sửa chữa','📊 Repairs')],
          ['failure',    t('⚠️ Tỉ lệ lỗi','⚠️ Failure Rate')],
          ['hashtag',    t('🏷 Phân tích lỗi','🏷 Error Tags')],
          ['crm-report', t('🔄 Báo cáo CRM','🔄 CRM Report')],
          ['customer',   t('🔍 Tra cứu KH','🔍 Customer Lookup')],
          ['age',        t('📅 Tuổi thiết bị','📅 Device Age')],
          ['weekly',     t('📊 Báo cáo tuần','📊 Weekly Report')],
        ] as const).map(([tab,label])=>(
          <button key={tab} onClick={()=>setActiveTab(tab)}
            className={`px-4 py-1.5 text-sm rounded-lg font-medium transition-colors ${activeTab===tab?'bg-white text-gray-800 shadow-sm':'text-gray-500 hover:text-gray-700'}`}>
            {label}
          </button>
        ))}
      </div>

      {activeTab==='list' ? (
        <>
          <SyncCRMPanel onSynced={load} t={t} />
          <StaleDevicesPanel onRefreshed={load} t={t} />
          <StatsBar counts={counts} t={t} />
          <div className="flex flex-wrap gap-2 items-center">
            <div className="flex items-center gap-1">
              <input value={imeiInput} onChange={e=>setImeiInput(e.target.value)}
                onKeyDown={e=>{ if(e.key==='Enter') setFilterImei(imeiInput.trim()) }}
                placeholder={t('Tìm mã thiết bị (IMEI)...','Search IMEI...')}
                className="border border-blue-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-300 w-52 bg-blue-50" />
              <button onClick={()=>setFilterImei(imeiInput.trim())} className="px-3 py-1.5 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700">🔍</button>
              {filterImei && <button onClick={()=>{setImeiInput('');setFilterImei('')}} className="px-2 py-1.5 text-xs text-gray-400 hover:text-gray-600">✕</button>}
            </div>
            <select value={filterStatus} onChange={e=>setFilter(e.target.value)}
              className="border border-gray-200 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200">
              <option value="">{t('Tất cả trạng thái','All statuses')}</option>
              <option value="cho_gui">{t('Chờ gửi sửa','Pending Send')}</option>
              <option value="da_gui">{t('Đã gửi sửa','In Repair')}</option>
              <option value="da_sua_xong">{t('Đã sửa xong','Completed')}</option>
            </select>
            <input value={filterProduct} onChange={e=>setFilterP(e.target.value)}
              placeholder={t('Lọc loại thiết bị...','Filter device type...')}
              className="border border-gray-200 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200 w-44" />
            <button onClick={load} className="px-3 py-1.5 text-sm border border-gray-200 rounded-lg hover:bg-gray-50">🔄</button>
            <button onClick={handleExport} disabled={exporting}
              className="ml-auto flex items-center gap-2 px-4 py-1.5 text-sm bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 disabled:opacity-50">
              {exporting ? t('Đang xuất...','Exporting...') : `⬇ ${t('Xuất Excel','Export Excel')}`}
            </button>
          </div>
          {(filterImei || filterTag) && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {filterImei && <span className="bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full font-mono">🔍 IMEI: {filterImei}</span>}
              {filterTag  && (
                <span className="flex items-center gap-1 bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded-full">
                  🏷 #{filterTag}
                  <button onClick={()=>setFilterTag('')} className="text-indigo-400 hover:text-indigo-700 ml-0.5">✕</button>
                </span>
              )}
              <span className="text-gray-400">{displayItems.length} {t('kết quả','results')}</span>
            </div>
          )}
          <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-gray-100 bg-gray-50 text-xs text-gray-500 uppercase tracking-wide">
                    <th className="px-4 py-3">{t('Thiết bị / IMEI','Device / IMEI')}</th>
                    <th className="px-4 py-3">{t('Trạng thái','Status')}</th>
                    <th className="px-4 py-3">{t('Nhận về kho','Received')}</th>
                    <th className="px-4 py-3">{t('Gửi sửa','Sent')}</th>
                    <th className="px-4 py-3">{t('Hoàn thành','Completed')}</th>
                    <th className="px-4 py-3">{t('Kết quả','Result')}</th>
                    <th className="px-4 py-3">{t('Ghi chú / Tags','Notes / Tags')}</th>
                    <th className="px-4 py-3">{t('Thao tác','Action')}</th>
                  </tr>
                </thead>
                <tbody>
                  {loading
                    ? <tr><td colSpan={8} className="px-4 py-8 text-center text-sm text-gray-400">{t('Đang tải...','Loading...')}</td></tr>
                    : displayItems.length===0
                      ? <tr><td colSpan={8} className="px-4 py-8 text-center text-sm text-gray-400">
                          {filterImei ? t(`Không tìm thấy IMEI "${filterImei}"`,`No device with IMEI "${filterImei}"`)
                           : filterTag ? t(`Không có ghi chú chứa #${filterTag}`,`No notes with #${filterTag}`)
                           : t('Chưa có dữ liệu','No data')}
                        </td></tr>
                      : displayItems.map(item=>(
                          <RepairRow key={item.id} item={item} onAction={(i,a)=>setModal({type:a,item:i})} onSynced={load} t={t} />
                        ))}
                </tbody>
              </table>
            </div>
          </div>
          {/* Pagination */}
          {total > PAGE_SIZE && (
            <div className="flex items-center justify-between px-2 py-3">
              <p className="text-xs text-gray-500">
                {t(`Hiển thị ${page*PAGE_SIZE+1}–${Math.min((page+1)*PAGE_SIZE, total)} / ${total} thiết bị`,
                   `Showing ${page*PAGE_SIZE+1}–${Math.min((page+1)*PAGE_SIZE, total)} of ${total} devices`)}
              </p>
              <div className="flex items-center gap-1">
                <button onClick={()=>setPage(0)} disabled={page===0 || loading}
                  className="px-2 py-1 text-xs border border-gray-200 rounded hover:bg-gray-50 disabled:opacity-40">«</button>
                <button onClick={()=>setPage(p=>Math.max(0,p-1))} disabled={page===0 || loading}
                  className="px-3 py-1 text-xs border border-gray-200 rounded hover:bg-gray-50 disabled:opacity-40">‹ {t('Trước','Prev')}</button>
                <span className="px-3 py-1 text-xs text-gray-600 font-medium">
                  {t(`Trang ${page+1} / ${Math.ceil(total/PAGE_SIZE)}`, `Page ${page+1} / ${Math.ceil(total/PAGE_SIZE)}`)}
                </span>
                <button onClick={()=>setPage(p=>p+1)} disabled={(page+1)*PAGE_SIZE>=total || loading}
                  className="px-3 py-1 text-xs border border-gray-200 rounded hover:bg-gray-50 disabled:opacity-40">{t('Tiếp','Next')} ›</button>
                <button onClick={()=>setPage(Math.ceil(total/PAGE_SIZE)-1)} disabled={(page+1)*PAGE_SIZE>=total || loading}
                  className="px-2 py-1 text-xs border border-gray-200 rounded hover:bg-gray-50 disabled:opacity-40">»</button>
              </div>
            </div>
          )}
        </>
      ) : isStatsTab ? (
        <StatsTab key={activeTab} t={t} onFilterByTag={handleFilterByTag} active={true} initialSection={activeTab as 'repair'|'failure'|'hashtag'} />
      ) : activeTab === 'crm-report' ? (
        <CrmOverviewTab t={t} />
      ) : activeTab === 'age' ? (
        <DeviceAgeTab t={t} />
      ) : activeTab === 'weekly' ? (
        <WeeklyReportTab t={t} />
      ) : (
        <CustomerLookupTab t={t} />
      )}

      {modal?.type==='send'     && <SendModal    item={modal.item} onClose={()=>setModal(null)} onSaved={()=>{setModal(null);load()}} t={t} />}
      {modal?.type==='complete' && <CompleteModal item={modal.item} onClose={()=>setModal(null)} onSaved={()=>{setModal(null);load()}} t={t} />}
    </div>
  )
}
