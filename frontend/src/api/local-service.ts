import { MODULE_BY_KEY } from '@/data/modules'
import { allRows, listRows, resetRows, saveRows } from '@/data/local-store'
import type { ActionResult, EntryRow, ModuleMeta, OverviewResult, PageResult } from '@/data/types'
import { domainFor } from '@/domain'
import * as supplyDomain from '@/domain/supply'

// 会写进数据的「往回走」动作：命中就把这条记录标成异常态，看板上能一眼看出来。
const NEGATIVE_ACTIONS = ['撤回', '撤销', '作废', '拒绝', '驳回', '停用', '忽略', '下线', '回滚']

export function moduleMeta(key: string): ModuleMeta {
  const meta = MODULE_BY_KEY.get(key)
  if (!meta) {
    throw new Error(`没有登记名为 ${key} 的业务模块`)
  }
  return meta
}

export function filterRows(rows: EntryRow[], filters: Record<string, string>): EntryRow[] {
  const pairs = Object.entries(filters).filter(([, value]) => value.trim() !== '')
  if (pairs.length === 0) {
    return rows
  }
  return rows.filter((row) =>
    pairs.every(([field, value]) => String(row[field] ?? '').includes(value.trim())),
  )
}

export function listEntries(key: string, filters: Record<string, string> = {}): PageResult {
  const matched = filterRows(listRows(key), filters)
  return { items: matched, total: matched.length, page: 1, size: matched.length }
}

export function createEntry(key: string, values: Record<string, string>): ActionResult {
  const meta = moduleMeta(key)
  const domain = domainFor(key)
  const missing = domain.validate(values)
  if (missing.length) {
    return { ok: false, message: `缺少必填字段：${missing.join('、')}` }
  }
  const rows = listRows(key)
  const id = Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
  let entry: EntryRow = {
    id,
    ...Object.fromEntries(meta.fields.map((field) => [field, values[field]?.trim() ?? ''])),
    status: meta.statuses[0],
    pending: true,
    abnormal: false,
  }
  if (domain.initializeEntry) {
    entry = domain.initializeEntry(entry, values)
  }
  saveRows(key, [...rows, entry])
  return { ok: true, message: `${meta.entity}已登记` }
}

export function runAction(key: string, id: number, action: string): ActionResult {
  const meta = moduleMeta(key)
  const target = domainFor(key).actionTarget(action)
  if (!target) {
    return { ok: false, message: `${meta.entity}没有登记「${action}」这个动作` }
  }
  const rows = listRows(key)
  const index = rows.findIndex((row) => Number(row.id) === id)
  if (index < 0) {
    return { ok: false, message: `没有找到编号为 ${id} 的${meta.entity}` }
  }
  const hold = meta.hold
  if (hold && action === hold.action) {
    const link = rows[index][hold.match_field]
    if (!link || listRows(hold.source).some(row => row[hold.match_field] === link && row.status === hold.source_status)) {
      return { ok: false, message: hold.message }
    }
  }
  const lastStatus = meta.statuses[meta.statuses.length - 1]
  // 第三顺位为确认态（多数模块是「已确认」，封袋交接是「已签收」），末位为终止态。
  const confirmedStatus = meta.statuses[2] ?? lastStatus
  const updated: EntryRow = {
    ...rows[index],
    status: target,
    pending: target !== lastStatus && target !== confirmedStatus,
    abnormal: NEGATIVE_ACTIONS.some((verb) => action.startsWith(verb)),
  }
  const next = [...rows]
  next[index] = updated
  saveRows(key, next)
  return { ok: true, message: `${meta.entity}已${action}，当前状态「${target}」` }
}

export function resetModule(key: string): PageResult {
  resetRows(key)
  return listEntries(key)
}

function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value)
  if (/^[=+@-]/.test(text)) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

export function exportEntries(
  key: string,
  filters: Record<string, string> = {},
): { filename: string; content: string } {
  const meta = moduleMeta(key)
  const header = ['id', ...meta.fields, 'status']
  const lines = [header.map(csvCell).join(',')]
  for (const row of filterRows(listRows(key), filters)) {
    lines.push([row.id, ...meta.fields.map((field) => row[field] ?? ''), row.status].map(csvCell).join(','))
  }
  return { filename: `${meta.key}.csv`, content: `\uFEFF${lines.join('\n')}` }
}

export function downloadEntries(key: string, filters: Record<string, string> = {}): void {
  const { filename, content } = exportEntries(key, filters)
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}

/* ---------- 封袋补给交接：打包、导入签认、交班凭据、归还登记、真实入仓 ---------- */

function now(): string {
  const date = new Date()
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function nextId(rows: EntryRow[]): number {
  return Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
}

function findSupplyRow(id: number): { rows: EntryRow[]; row: EntryRow | undefined } {
  const rows = listRows(supplyDomain.MODULE)
  return { rows, row: rows.find((item) => Number(item.id) === id) }
}

/** 仓库在手机端打包交接文件，断网时交给另一部手机办理。 */
export function packSupplyHandover(id: number): { ok: boolean; message: string; filename?: string; content?: string } {
  const { row } = findSupplyRow(id)
  if (!row) {
    return { ok: false, message: `没有找到编号为 ${id} 的交接单` }
  }
  return supplyDomain.packHandoverFile(row)
}

/** 接收人导入交接文件并签认完好袋；同袋重复导入不会重复签认。 */
export function importSupplyHandover(content: string, signer: string): ActionResult {
  const name = signer.trim()
  if (!name) {
    return { ok: false, message: '请先填写签收人再导入交接文件' }
  }
  const rows = listRows(supplyDomain.MODULE)
  const result = supplyDomain.importHandover(rows, content, name, now(), nextId(rows))
  if (!result.ok) {
    return { ok: false, message: result.message }
  }
  saveRows(supplyDomain.MODULE, result.rows)
  return { ok: true, message: result.message }
}

/** 签认完好袋后导出交班凭据。 */
export function exportSupplyCredential(id: number): { ok: boolean; message: string; filename?: string; content?: string } {
  const { row } = findSupplyRow(id)
  if (!row) {
    return { ok: false, message: `没有找到编号为 ${id} 的交接单` }
  }
  return supplyDomain.exportShiftCredential(row, now())
}

/**
 * 归还登记：凭封袋补给回执提交已核封袋，生成归还记录（退回申请）。
 * 缺实收签认的临时签收单只挂同一退回号，不混入归还计量。
 */
export function submitSupplyReturn(
  id: number,
  bagNos: string[],
  returnNo: string,
  returner: string,
  receiver: string,
): ActionResult {
  const { rows, row } = findSupplyRow(id)
  if (!row) {
    return { ok: false, message: `没有找到编号为 ${id} 的交接单` }
  }
  if (row.status === '已撤回') {
    return { ok: false, message: '交接单已撤回，不能提交归还登记' }
  }
  const result = supplyDomain.registerReturn(row, bagNos, returnNo, now())
  const nextRows = rows.map((item) => (Number(item.id) === id ? result.row : item))
  saveRows(supplyDomain.MODULE, nextRows)
  if (!result.ok) {
    return { ok: false, message: result.message }
  }
  const record = supplyDomain.buildReturnRecord(
    result.row,
    result.已登记,
    returnNo,
    returner.trim() || '安置点经办人',
    receiver.trim() || '接班库管',
    now(),
  )
  const givebackRows = listRows('giveback')
  const entry: EntryRow = { id: nextId(givebackRows), ...record, status: '待确认', pending: true, abnormal: false }
  saveRows('giveback', [...givebackRows, entry])
  return { ok: true, message: `${result.message}；归还记录#${entry.id}已登记` }
}

/** 真实入仓：已核封袋回仓并恢复可发量，联动归还记录转为已确认。 */
export function confirmSupplyInbound(id: number, bagNos: string[]): ActionResult {
  const { rows, row } = findSupplyRow(id)
  if (!row) {
    return { ok: false, message: `没有找到编号为 ${id} 的交接单` }
  }
  const medicineRows = listRows('medicine')
  const result = supplyDomain.confirmInbound(row, medicineRows, bagNos, now())
  saveRows(supplyDomain.MODULE, rows.map((item) => (Number(item.id) === id ? result.row : item)))
  if (!result.ok) {
    return { ok: false, message: result.message }
  }
  saveRows('medicine', result.medicineRows)
  const 交接单号 = String(result.row['交接单号'] ?? '')
  const inboundSet = new Set(result.已入仓.map((bag) => bag.袋编号))
  const givebackRows = listRows('giveback').map((item) => {
    if (String(item['调用编号']) !== 交接单号 || item.status !== '待确认') return item
    const bags = String(item['备注'] ?? '')
    if (![...inboundSet].some((no) => bags.includes(no))) return item
    return { ...item, status: '已确认', pending: false }
  })
  saveRows('giveback', givebackRows)
  return { ok: true, message: result.message }
}

/** 接班人重开补给包：余袋、已回仓与入仓资格一览。 */
export function supplyPackDetail(id: number) {
  const { row } = findSupplyRow(id)
  if (!row) return null
  const bags = supplyDomain.parseBags(row)
  return {
    row,
    bags,
    remaining: supplyDomain.remainingBags(row),
    returned: supplyDomain.returnedBags(row),
    eligibility: supplyDomain.inboundEligibility(row, listRows('medicine'), bags.map((bag) => bag.袋编号)),
  }
}

/** 从归还记录查到封袋的原始实收与真实入库。 */
export function supplyBagTrail(bagNo: string): supplyDomain.BagTrail {
  return supplyDomain.bagReturnTrail(listRows(supplyDomain.MODULE), listRows('giveback'), bagNo)
}

/** 手机端导出文本文件（交接文件、交班凭据）。 */
export function downloadTextFile(filename: string, content: string, mime = 'application/json;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}

export function loadOverview(): OverviewResult {
  const rows = allRows()
  const modules = [...MODULE_BY_KEY.values()].map((meta) => {
    const entries = rows[meta.key] ?? []
    return {
      name: meta.name,
      created: entries.length,
      pending: entries.filter((row) => row.pending).length,
      abnormal: entries.filter((row) => row.abnormal).length,
    }
  })
  const cards = [
    { label: '业务模块', value: modules.length },
    { label: '登记总量', value: modules.reduce((sum, item) => sum + item.created, 0) },
    { label: '待处理', value: modules.reduce((sum, item) => sum + item.pending, 0) },
    { label: '异常量', value: modules.reduce((sum, item) => sum + item.abnormal, 0) },
  ]
  return { cards, modules }
}
