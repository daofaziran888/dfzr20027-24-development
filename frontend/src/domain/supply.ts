import type { EntryRow } from '@/data/types'

export const MODULE = 'supply'
export const ENTITY = '交接单'
export const NAME = '封袋交接'
export const OPERATION_TERM = '提交签收'
export const FIELDS = ['交接单号', '补给包编号', '封袋总数', '发放仓库', '接收安置点', '经办人', '备注']
export const REQUIRED_FIELDS = ['交接单号', '补给包编号', '发放仓库', '接收安置点', '经办人']
export const STATUS_ORDER = ['草稿', '待签收', '已签收', '已撤回']
export const ACTION_RULES: Record<string, string> = { 提交签收: '待签收', 提交交接单: '已签收', 撤回记录: '已撤回' }

/** 封袋明细在记录行里的存放字段（JSON 字符串）。 */
export const BAG_FIELD = '封袋明细'

/** 封袋回仓状态：在点（安置点持有）→ 退回中（已挂退回号）→ 已回仓（真实入仓）。 */
export const BAG_ON_SITE = '在点'
export const BAG_RETURNING = '退回中'
export const BAG_INBOUND = '已回仓'

export const HANDOVER_FILE_TYPE = '封袋补给交接文件'
export const CREDENTIAL_FILE_TYPE = '封袋交接班凭据'
export const HANDOVER_VERSION = 1

/** 单只封袋。原编号与签收人一经实发签认，不随退回、回传或重复导入重写。 */
export type SupplyBag = {
  袋编号: string
  装备名称: string
  规格: string
  数量: number
  完好: boolean
  签收人: string
  签收时间: string
  /** 正式实收签认：临时签收单缺少它时不能归还计量。 */
  实收签认: boolean
  回仓状态: string
  退回号: string
  回仓时间: string
  /** 库存已恢复标记：同袋重复导入或回仓不能恢复两次库存。 */
  库存已恢复: boolean
}

export type HandoverPayload = {
  类型: string
  版本: number
  交接单号: string
  补给包编号: string
  发放仓库: string
  接收安置点: string
  经办人: string
  封袋: SupplyBag[]
}

function normalizeBag(raw: unknown): SupplyBag {
  const data = (raw ?? {}) as Record<string, unknown>
  return {
    袋编号: String(data['袋编号'] ?? '').trim(),
    装备名称: String(data['装备名称'] ?? '').trim(),
    规格: String(data['规格'] ?? '').trim(),
    数量: Number(data['数量']) || 0,
    完好: data['完好'] !== false,
    签收人: String(data['签收人'] ?? ''),
    签收时间: String(data['签收时间'] ?? ''),
    实收签认: data['实收签认'] === true,
    回仓状态: String(data['回仓状态'] ?? BAG_ON_SITE),
    退回号: String(data['退回号'] ?? ''),
    回仓时间: String(data['回仓时间'] ?? ''),
    库存已恢复: data['库存已恢复'] === true,
  }
}

export function serializeBags(bags: SupplyBag[]): string {
  return JSON.stringify(bags)
}

export function parseBags(row: EntryRow): SupplyBag[] {
  const raw = row[BAG_FIELD]
  if (!raw) return []
  try {
    const parsed = JSON.parse(String(raw)) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.map(normalizeBag).filter((bag) => bag.袋编号 !== '')
  } catch {
    return []
  }
}

/** 已正式签认的封袋。 */
export function signedBags(row: EntryRow): SupplyBag[] {
  return parseBags(row).filter((bag) => bag.实收签认)
}

/** 余袋：尚未回仓的封袋，接班人重开补给包时核对。 */
export function remainingBags(row: EntryRow): SupplyBag[] {
  return parseBags(row).filter((bag) => bag.回仓状态 !== BAG_INBOUND)
}

/** 已回仓的实物封袋。 */
export function returnedBags(row: EntryRow): SupplyBag[] {
  return parseBags(row).filter((bag) => bag.回仓状态 === BAG_INBOUND)
}

export function validate(values: Record<string, string>): string[] {
  const missing = REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
  const total = values['封袋总数']?.trim()
  if (total && (isNaN(Number(total)) || Number(total) < 0)) {
    missing.push('封袋总数必须是非负数字')
  }
  const detail = values[BAG_FIELD]?.trim()
  if (detail) {
    const badLine = detail
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .find((line) => parseBagLine(line) === null)
    if (badLine) missing.push(`封袋明细行格式错误：${badLine}`)
  }
  return missing
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

/** 解析一行封袋录入：袋编号,装备名称,规格,数量（支持中文逗号、顿号、竖线分隔）。 */
export function parseBagLine(line: string): SupplyBag | null {
  const parts = line.split(/[,，、|｜]/).map((part) => part.trim())
  if (parts.length < 4) return null
  const [袋编号, 装备名称, 规格, 数量文本] = parts
  const 数量 = Number(数量文本)
  if (!袋编号 || !装备名称 || isNaN(数量) || 数量 <= 0) return null
  return {
    袋编号,
    装备名称,
    规格,
    数量,
    完好: true,
    签收人: '',
    签收时间: '',
    实收签认: false,
    回仓状态: BAG_ON_SITE,
    退回号: '',
    回仓时间: '',
    库存已恢复: false,
  }
}

/** 登记交接单时初始化封袋明细（createEntry 的模块钩子）。 */
export function initializeEntry(entry: EntryRow, values: Record<string, string>): EntryRow {
  const bags = (values[BAG_FIELD] ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map(parseBagLine)
    .filter((bag): bag is SupplyBag => bag !== null)
  return {
    ...entry,
    [BAG_FIELD]: serializeBags(bags),
    封袋总数: bags.length ? String(bags.length) : values['封袋总数']?.trim() || '0',
  }
}

/** 仓库在手机端打包交接文件，断网时交给另一部手机办理。 */
export function packHandoverFile(row: EntryRow): { ok: boolean; message: string; filename?: string; content?: string } {
  if (row.status === '已撤回') {
    return { ok: false, message: '交接单已撤回，不能打包交接文件' }
  }
  const bags = parseBags(row)
  if (!bags.length) {
    return { ok: false, message: '交接单没有封袋明细，不能打包交接文件' }
  }
  const payload: HandoverPayload = {
    类型: HANDOVER_FILE_TYPE,
    版本: HANDOVER_VERSION,
    交接单号: String(row['交接单号'] ?? ''),
    补给包编号: String(row['补给包编号'] ?? ''),
    发放仓库: String(row['发放仓库'] ?? ''),
    接收安置点: String(row['接收安置点'] ?? ''),
    经办人: String(row['经办人'] ?? ''),
    封袋: bags,
  }
  return {
    ok: true,
    message: `交接文件已打包：${payload.交接单号}（${bags.length}袋）`,
    filename: `交接单-${payload.交接单号}.json`,
    content: JSON.stringify(payload, null, 2),
  }
}

export function parseHandoverFile(content: string): { ok: boolean; message: string; payload?: HandoverPayload } {
  let data: unknown
  try {
    data = JSON.parse(content)
  } catch {
    return { ok: false, message: '交接文件不是有效的JSON' }
  }
  const obj = (data ?? {}) as Record<string, unknown>
  if (obj['类型'] !== HANDOVER_FILE_TYPE) {
    return { ok: false, message: '文件类型不是封袋补给交接文件' }
  }
  if (!String(obj['交接单号'] ?? '').trim()) {
    return { ok: false, message: '交接文件缺少交接单号' }
  }
  if (!Array.isArray(obj['封袋']) || obj['封袋'].length === 0) {
    return { ok: false, message: '交接文件没有封袋明细' }
  }
  return {
    ok: true,
    message: '交接文件校验通过',
    payload: {
      类型: HANDOVER_FILE_TYPE,
      版本: Number(obj['版本']) || HANDOVER_VERSION,
      交接单号: String(obj['交接单号']),
      补给包编号: String(obj['补给包编号'] ?? ''),
      发放仓库: String(obj['发放仓库'] ?? ''),
      接收安置点: String(obj['接收安置点'] ?? ''),
      经办人: String(obj['经办人'] ?? ''),
      封袋: (obj['封袋'] as unknown[]).map(normalizeBag).filter((bag) => bag.袋编号 !== ''),
    },
  }
}

/** 完好袋由接收人签认；已签认的袋保留原签收人，不完好的袋留待核检。 */
function signBagOnImport(bag: SupplyBag, signer: string, now: string): { bag: SupplyBag; 新签: boolean } {
  if (bag.实收签认) return { bag, 新签: false }
  if (!bag.完好) return { bag, 新签: false }
  return {
    bag: {
      ...bag,
      签收人: bag.签收人 || signer,
      签收时间: bag.签收时间 || now,
      实收签认: true,
    },
    新签: true,
  }
}

export type ImportResult = {
  ok: boolean
  message: string
  rows: EntryRow[]
  交接单号: string
  新签认: string[]
  重复袋: string[]
  新增袋: string[]
}

/**
 * 接收人导入交接文件并签认完好袋。
 * 同袋重复导入不重复签认、不重写原签收人，也不会二次恢复库存。
 */
export function importHandover(
  rows: EntryRow[],
  content: string,
  signer: string,
  now: string,
  nextId: number,
): ImportResult {
  const empty = { rows, 交接单号: '', 新签认: [], 重复袋: [], 新增袋: [] }
  const parsed = parseHandoverFile(content)
  if (!parsed.ok || !parsed.payload) {
    return { ok: false, message: parsed.message, ...empty }
  }
  const payload = parsed.payload
  if (!payload.封袋.length) {
    return { ok: false, message: '交接文件没有可导入的封袋', ...empty }
  }
  const 新签认: string[] = []
  const 重复袋: string[] = []
  const 新增袋: string[] = []
  const index = rows.findIndex((row) => String(row['交接单号']) === payload.交接单号)

  if (index >= 0) {
    const row = rows[index]
    if (row.status === '已撤回') {
      return { ok: false, message: '交接单已撤回，不能导入签认', ...empty, 交接单号: payload.交接单号 }
    }
    const bags = parseBags(row)
    const known = new Set(bags.map((bag) => bag.袋编号))
    for (const incoming of payload.封袋) {
      if (known.has(incoming.袋编号)) {
        重复袋.push(incoming.袋编号)
        continue
      }
      const signed = signBagOnImport(incoming, signer, now)
      bags.push(signed.bag)
      known.add(incoming.袋编号)
      if (signed.新签) 新签认.push(incoming.袋编号)
      else 新增袋.push(incoming.袋编号)
    }
    const anySigned = bags.some((bag) => bag.实收签认)
    const status = anySigned && row.status !== '已签收' ? '已签收' : String(row.status)
    const updated: EntryRow = {
      ...row,
      [BAG_FIELD]: serializeBags(bags),
      封袋总数: String(bags.length),
      status,
      pending: status !== '已签收' && status !== '已撤回',
    }
    const next = [...rows]
    next[index] = updated
    const message = 新签认.length
      ? `交接文件已导入：新签认${新签认.length}袋${重复袋.length ? `，重复${重复袋.length}袋已跳过` : ''}`
      : `交接文件重复导入，未产生新签认（重复${重复袋.length}袋）`
    return { ok: true, message, rows: next, 交接单号: payload.交接单号, 新签认, 重复袋, 新增袋 }
  }

  const bags: SupplyBag[] = []
  const seen = new Set<string>()
  for (const incoming of payload.封袋) {
    if (seen.has(incoming.袋编号)) {
      重复袋.push(incoming.袋编号)
      continue
    }
    seen.add(incoming.袋编号)
    const signed = signBagOnImport(incoming, signer, now)
    bags.push(signed.bag)
    if (signed.新签) 新签认.push(incoming.袋编号)
    else 新增袋.push(incoming.袋编号)
  }
  const anySigned = bags.some((bag) => bag.实收签认)
  const row: EntryRow = {
    id: nextId,
    交接单号: payload.交接单号,
    补给包编号: payload.补给包编号,
    封袋总数: String(bags.length),
    发放仓库: payload.发放仓库,
    接收安置点: payload.接收安置点,
    经办人: payload.经办人,
    备注: '由交接文件导入',
    [BAG_FIELD]: serializeBags(bags),
    status: anySigned ? '已签收' : '待签收',
    pending: !anySigned,
    abnormal: false,
  }
  return {
    ok: true,
    message: `交接文件已导入：新签认${新签认.length}袋`,
    rows: [...rows, row],
    交接单号: payload.交接单号,
    新签认,
    重复袋,
    新增袋,
  }
}

/** 接收人签认完好袋后导出交班凭据，供接班库管核验。 */
export function exportShiftCredential(
  row: EntryRow,
  now: string,
): { ok: boolean; message: string; filename?: string; content?: string } {
  const signed = signedBags(row)
  if (!signed.length) {
    return { ok: false, message: '没有已签认的封袋，不能导出交班凭据' }
  }
  const payload = {
    类型: CREDENTIAL_FILE_TYPE,
    版本: HANDOVER_VERSION,
    交接单号: String(row['交接单号'] ?? ''),
    补给包编号: String(row['补给包编号'] ?? ''),
    接收安置点: String(row['接收安置点'] ?? ''),
    签认袋数: signed.length,
    袋清单: signed.map((bag) => ({
      袋编号: bag.袋编号,
      装备名称: bag.装备名称,
      规格: bag.规格,
      数量: bag.数量,
      签收人: bag.签收人,
      签收时间: bag.签收时间,
    })),
    生成时间: now,
  }
  return {
    ok: true,
    message: `交班凭据已导出：${payload.交接单号}（签认${signed.length}袋）`,
    filename: `交班凭据-${payload.交接单号}.json`,
    content: JSON.stringify(payload, null, 2),
  }
}

export type ReturnResult = {
  ok: boolean
  message: string
  row: EntryRow
  已登记: SupplyBag[]
  挂起: { bag: SupplyBag; 原因: string }[]
  混入: string[]
  重复: string[]
  归还数量: number
}

/**
 * 归还登记：凭封袋补给回执提交已核封袋。
 * 缺正式实收签认的临时签收单不能归还计量，只挂同一退回号保留退回申请；
 * 不属本交接单的封袋不能混入；原编号与签收人不随退回重写。
 */
export function registerReturn(row: EntryRow, bagNos: string[], returnNo: string, now: string): ReturnResult {
  const base: Omit<ReturnResult, 'ok' | 'message' | 'row'> = { 已登记: [], 挂起: [], 混入: [], 重复: [], 归还数量: 0 }
  const requested = [...new Set(bagNos.map((no) => no.trim()).filter(Boolean))]
  if (!requested.length) {
    return { ok: false, message: '未选择要归还的封袋', row, ...base }
  }
  if (!returnNo.trim()) {
    return { ok: false, message: '缺少退回号，不能提交归还登记', row, ...base }
  }
  const bags = parseBags(row)
  const 已登记: SupplyBag[] = []
  const 挂起: { bag: SupplyBag; 原因: string }[] = []
  const 重复: string[] = []
  const nextBags = bags.map((bag) => {
    if (!requested.includes(bag.袋编号)) return bag
    if (bag.回仓状态 === BAG_RETURNING || bag.回仓状态 === BAG_INBOUND) {
      重复.push(bag.袋编号)
      return bag
    }
    if (!bag.实收签认) {
      挂起.push({ bag, 原因: '临时签收单缺少正式实收签认，不能归还计量' })
      // 先挂同一退回号，等仓库恢复后复核实收再办；不计入归还数量。
      return { ...bag, 退回号: returnNo }
    }
    const updated: SupplyBag = { ...bag, 回仓状态: BAG_RETURNING, 退回号: returnNo }
    已登记.push(updated)
    return updated
  })
  const 混入 = requested.filter((no) => !bags.some((bag) => bag.袋编号 === no))
  const 归还数量 = 已登记.reduce((sum, bag) => sum + bag.数量, 0)
  const updatedRow: EntryRow = { ...row, [BAG_FIELD]: serializeBags(nextBags) }
  if (!已登记.length) {
    return {
      ok: false,
      message: '没有可归还计量的已核封袋，只能保留原退回申请',
      row: updatedRow,
      已登记,
      挂起,
      混入,
      重复,
      归还数量,
    }
  }
  const notes = [`归还登记已提交：已核${已登记.length}袋（${归还数量}件），退回号${returnNo}`]
  if (挂起.length) notes.push(`${挂起.length}袋缺实收签认，仅保留退回申请`)
  if (混入.length) notes.push(`${混入.length}袋不属本包，不能混入`)
  if (重复.length) notes.push(`${重复.length}袋已在退回流程，未重复登记`)
  void now
  return { ok: true, message: notes.join('；'), row: updatedRow, 已登记, 挂起, 混入, 重复, 归还数量 }
}

/** 生成归还登记记录（写入归还登记模块），凭封袋补给回执提交。 */
export function buildReturnRecord(
  pack: EntryRow,
  bags: SupplyBag[],
  returnNo: string,
  归还人: string,
  接收人: string,
  now: string,
): Record<string, string> {
  const qty = bags.reduce((sum, bag) => sum + bag.数量, 0)
  return {
    调用编号: String(pack['交接单号'] ?? ''),
    归还数量: String(qty),
    损耗数量: '0',
    归还日期: now.slice(0, 10),
    归还人,
    接收人,
    备注: `封袋补给回执（补给包${String(pack['补给包编号'] ?? '')}）；退回号${returnNo}；已核实收袋：${bags
      .map((bag) => bag.袋编号)
      .join('、')}`,
  }
}

/** 库存恢复目标：只有已确认的库存记录能恢复可发量，药品计划或未签的临时记录不能。 */
export function findStockTarget(medicineRows: EntryRow[], bag: SupplyBag): EntryRow | undefined {
  return medicineRows.find((row) => String(row['装备名称']) === bag.装备名称 && row.status === '已确认')
}

export type InboundCheck = {
  可入仓: { bag: SupplyBag; 目标记录: EntryRow }[]
  不可入仓: { 袋编号: string; 原因: string }[]
}

/** 查看当前库管可否办真实入仓，还是只能保留原退回申请。 */
export function inboundEligibility(row: EntryRow, medicineRows: EntryRow[], bagNos: string[]): InboundCheck {
  const bags = parseBags(row)
  const 可入仓: { bag: SupplyBag; 目标记录: EntryRow }[] = []
  const 不可入仓: { 袋编号: string; 原因: string }[] = []
  for (const no of [...new Set(bagNos.map((item) => item.trim()).filter(Boolean))]) {
    const bag = bags.find((item) => item.袋编号 === no)
    if (!bag) {
      不可入仓.push({ 袋编号: no, 原因: '不属本交接单，不能混入' })
      continue
    }
    if (bag.回仓状态 === BAG_INBOUND) {
      不可入仓.push({ 袋编号: no, 原因: '该袋已回仓，不能重复入仓' })
      continue
    }
    if (bag.回仓状态 !== BAG_RETURNING) {
      不可入仓.push({ 袋编号: no, 原因: '该袋未登记退回' })
      continue
    }
    if (!bag.实收签认) {
      不可入仓.push({ 袋编号: no, 原因: '缺少正式实收签认，只能保留原退回申请' })
      continue
    }
    const target = findStockTarget(medicineRows, bag)
    if (!target) {
      不可入仓.push({ 袋编号: no, 原因: '库存记录是药品计划或未签临时记录，不能恢复可发量' })
      continue
    }
    可入仓.push({ bag, 目标记录: target })
  }
  return { 可入仓, 不可入仓 }
}

export type InboundResult = {
  ok: boolean
  message: string
  row: EntryRow
  medicineRows: EntryRow[]
  已入仓: SupplyBag[]
  未入仓: { 袋编号: string; 原因: string }[]
}

/** 真实入仓：已核封袋回仓并恢复可发量；同袋重复回仓不能恢复两次库存。 */
export function confirmInbound(
  row: EntryRow,
  medicineRows: EntryRow[],
  bagNos: string[],
  now: string,
): InboundResult {
  const check = inboundEligibility(row, medicineRows, bagNos)
  const eligible = new Set(check.可入仓.map((item) => item.bag.袋编号))
  const 已入仓: SupplyBag[] = []
  const nextBags = parseBags(row).map((bag) => {
    if (!eligible.has(bag.袋编号)) return bag
    const updated: SupplyBag = { ...bag, 回仓状态: BAG_INBOUND, 回仓时间: now, 库存已恢复: true }
    已入仓.push(updated)
    return updated
  })
  let nextMedicine = medicineRows
  for (const bag of 已入仓) {
    const index = nextMedicine.findIndex(
      (item) => String(item['装备名称']) === bag.装备名称 && item.status === '已确认',
    )
    if (index < 0) continue
    nextMedicine = nextMedicine.map((item, i) =>
      i === index ? { ...item, 现有数量: (Number(item['现有数量']) || 0) + bag.数量 } : item,
    )
  }
  const updatedRow: EntryRow = { ...row, [BAG_FIELD]: serializeBags(nextBags) }
  if (!已入仓.length) {
    return {
      ok: false,
      message: '当前库管不能办真实入仓，只能保留原退回申请',
      row: updatedRow,
      medicineRows: nextMedicine,
      已入仓,
      未入仓: check.不可入仓,
    }
  }
  const notes = [`真实入仓完成：${已入仓.length}袋已回仓并恢复可发量`]
  if (check.不可入仓.length) notes.push(`${check.不可入仓.length}袋不能入仓，保留原退回申请`)
  return {
    ok: true,
    message: notes.join('；'),
    row: updatedRow,
    medicineRows: nextMedicine,
    已入仓,
    未入仓: check.不可入仓,
  }
}

export type BagTrail = {
  交接单号: string | null
  原始实收: { 签收人: string; 签收时间: string } | null
  真实入库: { 回仓时间: string; 退回号: string; 库存已恢复: boolean } | null
  归还记录: EntryRow | null
}

/** 从归还记录查到封袋的原始实收与真实入库，供接班人核对。 */
export function bagReturnTrail(supplyRows: EntryRow[], givebackRows: EntryRow[], bagNo: string): BagTrail {
  const no = bagNo.trim()
  let found: { pack: EntryRow; bag: SupplyBag } | null = null
  for (const pack of supplyRows) {
    const bag = parseBags(pack).find((item) => item.袋编号 === no)
    if (bag) {
      found = { pack, bag }
      break
    }
  }
  if (!found || !no) {
    return { 交接单号: null, 原始实收: null, 真实入库: null, 归还记录: null }
  }
  const 交接单号 = String(found.pack['交接单号'] ?? '')
  const records = givebackRows
    .filter((row) => String(row['调用编号']) === 交接单号 && String(row['备注'] ?? '').includes(no))
    .sort((a, b) => Number(b.id) - Number(a.id))
  return {
    交接单号,
    原始实收: found.bag.实收签认 ? { 签收人: found.bag.签收人, 签收时间: found.bag.签收时间 } : null,
    真实入库:
      found.bag.回仓状态 === BAG_INBOUND
        ? { 回仓时间: found.bag.回仓时间, 退回号: found.bag.退回号, 库存已恢复: found.bag.库存已恢复 }
        : null,
    归还记录: records[0] ?? null,
  }
}

export function domainSnapshot(rows: EntryRow[]) {
  const bags = rows.flatMap(parseBags)
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    封袋总数: bags.length,
    已签认: bags.filter((bag) => bag.实收签认).length,
    已回仓: bags.filter((bag) => bag.回仓状态 === BAG_INBOUND).length,
    余袋: bags.filter((bag) => bag.回仓状态 !== BAG_INBOUND).length,
    byStatus: Object.fromEntries(STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length])),
  }
}
