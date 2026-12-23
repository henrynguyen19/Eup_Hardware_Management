/**
 * POST /api/crm/customer-lookup
 * Body: { plates: string[] }
 *
 * Flow:
 *  1. Gọi GetCustomerByInfo cho từng biển số (batch 5) → lấy Cust_ID
 *  2. Gom nhóm biển số theo Cust_ID
 *  3. Với từng Cust_ID → gọi GetCarInfo → lấy Car_Unicode, Car_Tel, Car_Number, Car_IsCheck
 *  4. Trả về danh sách kết quả theo biển số gốc
 */
import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { getCRMSessionForUser, invalidateCRMSession } from '@/lib/crm-session'
import { callCrmSoap } from '@/lib/crm-utils'

export const runtime     = 'nodejs'
export const maxDuration = 60

// ── CRM types ────────────────────────────────────────────────────────────────

interface CustomerByInfoRow {
  Cust_ID:    string | number
  Cust_IMID?: string | number
  CustName?:  string
  Cust_Name?: string
  // ... other fields we ignore
  [key: string]: unknown
}

interface CarInfoRow {
  Car_Name?:        string   // biển số xe — CRM trả về "Car_Name" không phải "Car_Number"
  Car_Number?:      string   // giữ lại phòng khi một số record dùng field này
  Car_Unicode?:     string
  Car_Tel?:         string
  Car_IsCheck?:     number | boolean | string
  CHKTime?:         string
  MachineBarCode?:  string
  // ... other fields
  [key: string]: unknown
}

// ── Batch helper ──────────────────────────────────────────────────────────────

async function batchAll<T, R>(
  items: T[],
  batchSize: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = []
  for (let i = 0; i < items.length; i += batchSize) {
    const batch = items.slice(i, i + batchSize)
    const batchResults = await Promise.all(batch.map(fn))
    results.push(...batchResults)
  }
  return results
}

// ── Handler ───────────────────────────────────────────────────────────────────

export async function POST(req: NextRequest) {
  try {
    const supabase = createSupabaseServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 })

    const body = await req.json().catch(() => ({})) as { plates?: string[] }
    const rawPlates = body.plates ?? []
    if (!Array.isArray(rawPlates) || rawPlates.length === 0) {
      return NextResponse.json({ error: 'Thiếu danh sách biển số' }, { status: 400 })
    }

    // Normalize + deduplicate
    const plates = [...new Set(rawPlates.map(p => p.trim().toUpperCase()).filter(Boolean))]
    if (plates.length > 500) {
      return NextResponse.json({ error: 'Tối đa 500 biển số mỗi lần' }, { status: 400 })
    }

    const { sessionId, identity } = await getCRMSessionForUser(user.id)

    // ── Step 1: GetCustomerByInfo cho từng biển số ────────────────────────────
    // Map: plate → [{ cust_id, cust_imid, cust_name }, ...] — CÓ THỂ NHIỀU KH trên cùng biển số
    type CustomerInfo = { cust_id: string; cust_imid: string; cust_name: string }
    const plateToCustomers = new Map<string, CustomerInfo[]>()
    await batchAll(plates, 5, async (plate) => {
      try {
        const rows = await callCrmSoap<CustomerByInfoRow>(
          'GetCustomerByInfo',
          { QueryStr: plate, QueryType: 'CarNumber', Cust_HaveTax: null },
          sessionId,
          identity,
          15_000
        )
        const customers: CustomerInfo[] = (rows ?? []).map(r => ({
          cust_id:   String(r.Cust_ID   ?? ''),
          cust_imid: String(r.Cust_IMID ?? r.Cust_ID ?? ''),
          cust_name: String(r.Cust_Name ?? r.CustName ?? ''),
        })).filter(c => c.cust_id)
        plateToCustomers.set(plate, customers.length > 0 ? customers : [])
      } catch {
        plateToCustomers.set(plate, [])
      }
    })

    // ── Step 2: Gom nhóm biển số theo Cust_IMID ──────────────────────────────
    // Mỗi biển có thể thuộc nhiều KH → tạo key (plate, custImid) riêng biệt
    const custImidToPlates = new Map<string, string[]>()
    for (const [plate, customers] of plateToCustomers.entries()) {
      for (const info of customers) {
        if (!info.cust_imid) continue
        if (!custImidToPlates.has(info.cust_imid)) custImidToPlates.set(info.cust_imid, [])
        // Thêm plate vào list của custImid nếu chưa có
        if (!custImidToPlates.get(info.cust_imid)!.includes(plate)) {
          custImidToPlates.get(info.cust_imid)!.push(plate)
        }
      }
    }

    // ── Fuzzy plate normalize: strip non-alphanumeric, uppercase ─────────────
    const normPlate = (s: string) => s.replace(/[^a-zA-Z0-9]/g, '').toUpperCase()

    // ── Step 3: GetCarInfo cho từng Cust_IMID ────────────────────────────────
    // Map: "plate|||custImid" → car info (key kép để hỗ trợ 1 biển nhiều KH)
    type CarInfoEntry = Pick<CarInfoRow, 'Car_Unicode' | 'Car_Tel' | 'Car_Number' | 'Car_IsCheck' | 'CHKTime' | 'MachineBarCode'> & { matchType: 'exact' | 'fuzzy' }
    const plateCustToCarInfo = new Map<string, CarInfoEntry>()
    const makeKey = (plate: string, custImid: string) => `${plate}|||${custImid}`

    const custImids = [...custImidToPlates.keys()]
    await batchAll(custImids, 3, async (custImid) => {
      try {
        const t0 = Date.now()
        const cars = await callCrmSoap<CarInfoRow>(
          'GetCarInfo',
          { Cust_IMID: custImid, teamId: -1 },
          sessionId,
          identity,
          15_000
        )
        const elapsed = Date.now() - t0
        const searchPlates = custImidToPlates.get(custImid) ?? []
        const returnedPlates = (cars ?? []).map(c => c.Car_Name ?? c.Car_Number ?? '?')
        console.log(
          `[GetCarInfo] imid=${custImid} search=[${searchPlates.join(',')}]` +
          ` returned=${cars?.length ?? 0} [${returnedPlates.join(',')}] ${elapsed}ms`
        )
        for (const car of (cars ?? [])) {
          const crmNorm = normPlate(car.Car_Number ?? '')
          if (crmNorm.length < 3) continue
          const matched = searchPlates.find(sp => {
            const spNorm = normPlate(sp)
            if (spNorm.length < 3) return false
            return crmNorm === spNorm || crmNorm.includes(spNorm) || spNorm.includes(crmNorm)
          })
          if (matched) {
            const key = makeKey(matched, custImid)
            if (!plateCustToCarInfo.has(key)) {
              const spNorm2 = normPlate(matched)
              plateCustToCarInfo.set(key, {
                Car_Unicode:    car.Car_Unicode    ?? '',
                Car_Tel:        car.Car_Tel        ?? '',
                Car_Number:     car.Car_Number     ?? '',
                Car_IsCheck:    car.Car_IsCheck,
                CHKTime:        car.CHKTime        ?? '',
                MachineBarCode: car.MachineBarCode ?? '',
                matchType:      crmNorm === spNorm2 ? 'exact' : 'fuzzy',
              })
            }
          }
        }
      } catch {
        // ignore per-customer errors
      }
    })

    // ── Step 3b: Fallback — gọi riêng từng (plate, custImid) chưa có thông tin xe ──
    type PlateCust = { plate: string; custImid: string }
    const missingPairs: PlateCust[] = []
    for (const [plate, customers] of plateToCustomers.entries()) {
      for (const c of customers) {
        if (c.cust_imid && !plateCustToCarInfo.has(makeKey(plate, c.cust_imid))) {
          missingPairs.push({ plate, custImid: c.cust_imid })
        }
      }
    }
    if (missingPairs.length > 0) {
      await batchAll(missingPairs, 3, async ({ plate, custImid }) => {
        try {
          const cars = await callCrmSoap<CarInfoRow>(
            'GetCarInfo',
            { Cust_IMID: custImid, teamId: -1 },
            sessionId, identity, 15_000
          )
          const spNorm = normPlate(plate)
          for (const car of (cars ?? [])) {
            const crmNorm = normPlate(car.Car_Number ?? '')
            if (crmNorm.length < 3 || spNorm.length < 3) continue
            if (crmNorm === spNorm || crmNorm.includes(spNorm) || spNorm.includes(crmNorm)) {
              const key = makeKey(plate, custImid)
              if (!plateCustToCarInfo.has(key)) {
                plateCustToCarInfo.set(key, {
                  Car_Unicode:    car.Car_Unicode    ?? '',
                  Car_Tel:        car.Car_Tel        ?? '',
                  Car_Number:     car.Car_Number     ?? '',
                  Car_IsCheck:    car.Car_IsCheck,
                  CHKTime:        car.CHKTime        ?? '',
                  MachineBarCode: car.MachineBarCode ?? '',
                  matchType:      crmNorm === spNorm ? 'exact' : 'fuzzy',
                })
              }
              break
            }
          }
        } catch { /* ignore */ }
      })
    }

    // ── Step 4: Assemble results — 1 entry per (plate × customer) ────────────
    const makeResult = (plate: string, customer: CustomerInfo | null, car: CarInfoEntry | null) => ({
      plate,
      found:            !!customer,
      cust_id:          customer?.cust_id   ?? null,
      cust_imid:        customer?.cust_imid ?? null,
      cust_name:        customer?.cust_name ?? null,
      machine_bar_code: car?.MachineBarCode ?? null,
      car_number:       car?.Car_Number    ?? null,
      car_unicode:      car?.Car_Unicode   ?? null,
      car_tel:          car?.Car_Tel       ?? null,
      chk_time:         car?.CHKTime       ?? null,
      car_is_check:     car?.Car_IsCheck != null
        ? Boolean(Number(car.Car_IsCheck))
        : null,
      match_type:       car?.matchType ?? null,
    })

    const results: ReturnType<typeof makeResult>[] = []
    for (const plate of plates) {
      const customers = plateToCustomers.get(plate) ?? []
      if (customers.length === 0) {
        // Không tìm thấy khách hàng nào
        results.push(makeResult(plate, null, null))
      } else {
        // Mỗi khách hàng → 1 dòng kết quả
        for (const customer of customers) {
          const car = plateCustToCarInfo.get(makeKey(plate, customer.cust_imid)) ?? null
          results.push(makeResult(plate, customer, car))
        }
      }
    }

    return NextResponse.json({ ok: true, results, total: results.length })

  } catch (err) {
    const msg = String(err)
    console.error('[crm/customer-lookup]', msg)
    if (msg.includes('403') || msg.includes('401') || msg.toLowerCase().includes('session') || msg.toLowerCase().includes('login')) {
      const supabase = createSupabaseServerClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (user) await invalidateCRMSession(user.id)
    }
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
