/**
 * 防汛装备检查记录助手 — 关键业务逻辑测试
 * 直接测试 domain 层纯函数和 local-service 工具函数
 */
import { describe, expect, it } from 'vitest'
import * as warn from '../src/domain/warn'
import * as draft from '../src/domain/draft'
import * as apply from '../src/domain/apply'
import * as giveback from '../src/domain/giveback'
import * as drill from '../src/domain/drill'
import * as exportMod from '../src/domain/export'
import * as supply from '../src/domain/supply'
import {
  confirmSupplyInbound,
  filterRows,
  importSupplyHandover,
  listEntries,
  packSupplyHandover,
  resetModule,
  submitSupplyReturn,
  supplyBagTrail,
  supplyPackDetail,
} from '../src/api/local-service'
import type { EntryRow } from '../src/data/types'

describe('气象预警 - 装备准备联动', () => {
  it('暴雨预警应建议检查沙袋和水泵', () => {
    const entry: EntryRow = {
      id: 1, status: '待确认', pending: true, abnormal: false,
      预警类型: '暴雨橙色预警', 预警等级: 'II级/严重',
      发布时间: '2026-08-21', 影响区域: '城区',
      预计降水量: '100mm', 接收时间: '2026-08-21 08:00',
      处置措施: '',
    }
    const recs = warn.equipmentRecommendations(entry)
    expect(recs.length).toBeGreaterThanOrEqual(2)
    expect(recs.some((r) => r.type === '沙袋')).toBe(true)
    expect(recs.some((r) => r.type === '水泵')).toBe(true)
  })

  it('台风红色预警应建议发电机组和车辆待命', () => {
    const entry: EntryRow = {
      id: 2, status: '待确认', pending: true, abnormal: false,
      预警类型: '台风红色预警', 预警等级: 'I级/特别严重',
      发布时间: '2026-09-01', 影响区域: '全市',
      预计降水量: '200mm', 接收时间: '2026-09-01', 处置措施: '',
    }
    const recs = warn.equipmentRecommendations(entry)
    expect(recs.some((r) => r.type === '发电机组')).toBe(true)
    expect(recs.some((r) => r.type === '车辆')).toBe(true)
  })

  it('洪水预警应为最高优先级', () => {
    const entry: EntryRow = {
      id: 3, status: '待确认', pending: true, abnormal: false,
      预警类型: '洪水红色预警', 预警等级: 'I级/特别严重',
      发布时间: '2026-09-01', 影响区域: '北江沿岸',
      预计降水量: '300mm', 接收时间: '2026-09-01', 处置措施: '',
    }
    const recs = warn.equipmentRecommendations(entry)
    expect(recs.some((r) => r.priority === '最高')).toBe(true)
  })
})

describe('离线草稿 - 同步功能', () => {
  it('未同步草稿应正确识别', () => {
    const drafts: EntryRow[] = [
      { id: 1, status: '草稿', pending: true, abnormal: false, 点位编号: 'PT-01', 创建时间: '2026-08-01', 数据内容: 'test', 是否同步: '否', 文件大小: '2KB', 最后修改: '', 备注: '' },
      { id: 2, status: '待确认', pending: true, abnormal: false, 点位编号: 'PT-02', 创建时间: '2026-08-01', 数据内容: 'test2', 是否同步: '否', 文件大小: '3KB', 最后修改: '', 备注: '' },
      { id: 3, status: '已确认', pending: false, abnormal: false, 点位编号: 'PT-03', 创建时间: '2026-08-01', 数据内容: 'test3', 是否同步: '是', 文件大小: '1KB', 最后修改: '', 备注: '' },
    ]
    const unsynced = draft.unsyncedDrafts(drafts)
    expect(unsynced.length).toBe(2)
  })

  it('已同步草稿不应重复同步', () => {
    const synced: EntryRow = {
      id: 3, status: '已确认', pending: false, abnormal: false,
      点位编号: 'PT-03', 创建时间: '2026-08-01',
      数据内容: 'test', 是否同步: '是', 文件大小: '1KB',
      最后修改: '', 备注: '',
    }
    const result = draft.syncToPatrol(synced)
    expect(result.ok).toBe(false)
  })

  it('草稿域快照应包含同步统计', () => {
    const rows: EntryRow[] = [
      { id: 1, status: '草稿', pending: true, abnormal: false, 点位编号: 'PT-01', 创建时间: '2026-08-01', 数据内容: 'test', 是否同步: '否', 文件大小: '5KB', 最后修改: '', 备注: '' },
      { id: 2, status: '待确认', pending: true, abnormal: false, 点位编号: 'PT-02', 创建时间: '2026-08-01', 数据内容: 'test', 是否同步: '是', 文件大小: '3KB', 最后修改: '', 备注: '' },
    ]
    const snap = draft.domainSnapshot(rows)
    expect(snap.unsynced).toBe(1)
    expect(snap.synced).toBe(1)
  })
})

describe('装备调用 - 归还流程', () => {
  it('调用归还完整流程应正确计算', () => {
    const applyRows: EntryRow[] = [
      { id: 1, status: '已确认', pending: false, abnormal: false, 调用装备: '编织沙袋50kg', 调用数量: 500, 调用目的: '大堤加固', 调用单位: '应急管理局', 申请人: '张主任', 审批人: '刘建国', 调用日期: '2026-06-15' },
    ]
    const givebackRows: EntryRow[] = [
      { id: 1, status: '已确认', pending: false, abnormal: false, 调用编号: '编织沙袋50kg', 归还数量: 480, 损耗数量: 20, 归还日期: '2026-07-01', 归还人: '张主任', 接收人: '王强', 备注: '' },
    ]
    const flow = giveback.applyGivebackFlow(applyRows, givebackRows)
    expect(flow.length).toBe(1)
    expect(flow[0].returned).toBe(480)
    expect(flow[0].lost).toBe(20)
    expect(flow[0].completed).toBe(true)
  })
})

describe('导出报告 - 统计数据生成', () => {
  it('应正确生成健康率统计', () => {
    const patrolRows: EntryRow[] = [
      { id: 1, status: '已确认', pending: false, abnormal: false, 点位编号: 'PT-01', 检查日期: '2026-08-20', 检查员: '何涛', 装备状态: '正常', 缺损登记: '', 现场照片: '', 备注: '' },
      { id: 2, status: '已确认', pending: false, abnormal: true, 点位编号: 'PT-02', 检查日期: '2026-08-19', 检查员: '陈水根', 装备状态: '异常', 缺损登记: '水泵停机', 现场照片: '', 备注: '' },
    ]
    const damageRows: EntryRow[] = [
      { id: 1, status: '已确认', pending: false, abnormal: true, 装备类型: '沙袋', 缺损数量: 900, 缺损原因: '消耗', 发现日期: '2026-06-20', 报告人: '王强', 补充需求: '补充1000条', 处理状态: '已报批' },
    ]
    const report = exportMod.generateReportData(patrolRows, damageRows, [])
    expect(report.equipmentHealth).toBe('50%')
    expect(report.patrol.total).toBe(2)
  })
})

describe('数据过滤', () => {
  it('filterRows 应支持按字段模糊过滤', () => {
    const rows: EntryRow[] = [
      { id: 1, status: '已确认', pending: false, abnormal: false, '仓库名称': '市防汛物资储备中心', '所在地址': '市区沿江路88号', '负责人': '刘建国' },
      { id: 2, status: '已确认', pending: false, abnormal: false, '仓库名称': '北片区防汛物资分库', '所在地址': '城北工业区', '负责人': '赵卫东' },
    ]
    const filtered = filterRows(rows, { '仓库名称': '市防汛' })
    expect(filtered.length).toBe(1)
    expect(filtered[0]['仓库名称']).toBe('市防汛物资储备中心')
  })
})

describe('装备调用验证', () => {
  it('调用数量为0应拒绝', () => {
    const missing = apply.validate({ 调用装备: '沙袋', 调用数量: '0', 调用目的: '测试' })
    expect(missing.length).toBeGreaterThan(0)
  })

  it('必填字段缺失应返回错误', () => {
    const missing = apply.validate({ 调用装备: '', 调用数量: '10', 调用目的: '' })
    expect(missing.length).toBeGreaterThanOrEqual(2)
  })
})

describe('演练记录', () => {
  it('演练记录快照应包含评估分布', () => {
    const rows: EntryRow[] = [
      { id: 1, status: '已确认', pending: false, abnormal: false, 演练日期: '2026-05-15', 演练地点: '北江大堤', 参与人员: '30人', 演练内容: '管涌处置', 演练评估: '良', 改进措施: '', 记录员: '钱秘书' },
      { id: 2, status: '已确认', pending: false, abnormal: false, 演练日期: '2026-06-10', 演练地点: '东湖站', 参与人员: '25人', 演练内容: '断电启动', 演练评估: '优', 改进措施: '', 记录员: '陈水根' },
    ]
    const snap = drill.domainSnapshot(rows)
    expect(snap.evaluation['优']).toBe(1)
    expect(snap.evaluation['良']).toBe(1)
  })
})
/* ---------- 封袋交接：离线打包、导入签认、退回入仓 ---------- */

function makeBag(overrides: Partial<supply.SupplyBag>): supply.SupplyBag {
  return {
    袋编号: 'BAG-1', 装备名称: '急救箱', 规格: '综合型30件套', 数量: 1,
    完好: true, 签收人: '', 签收时间: '', 实收签认: false,
    回仓状态: '在点', 退回号: '', 回仓时间: '', 库存已恢复: false,
    ...overrides,
  }
}

function makePack(bags: supply.SupplyBag[], overrides: Record<string, string | number | boolean> = {}): EntryRow {
  return {
    id: 1, status: '已签收', pending: false, abnormal: false,
    交接单号: 'JJ-T01', 补给包编号: 'SP-T01', 封袋总数: String(bags.length),
    发放仓库: 'WH-001', 接收安置点: '东湖安置点', 经办人: '王强', 备注: '',
    封袋明细: supply.serializeBags(bags),
    ...overrides,
  }
}

/** 场景种子：两袋已签认（周小军），一袋未确认签收单。 */
function scenarioPack(): EntryRow {
  return makePack([
    makeBag({ 袋编号: 'BAG-1', 签收人: '周小军', 签收时间: '2026-09-02 10:30', 实收签认: true }),
    makeBag({ 袋编号: 'BAG-2', 签收人: '周小军', 签收时间: '2026-09-02 10:30', 实收签认: true }),
    makeBag({ 袋编号: 'BAG-3' }),
  ])
}

const MEDICINE_ROWS: EntryRow[] = [
  { id: 1, status: '已确认', pending: false, abnormal: false, 装备名称: '急救箱', 规格: '综合型30件套', 现有数量: 20, 有效期: '2027-12-31', 存放仓库: 'WH-001', 上次检查: '2026-08-15', 检查员: '周护士' },
  { id: 2, status: '待确认', pending: true, abnormal: true, 装备名称: '担架', 规格: '折叠式铝合金', 现有数量: 5, 有效期: '/', 存放仓库: 'WH-001', 上次检查: '2026-05-10', 检查员: '周护士' },
]

describe('封袋交接 - 打包与导入签认', () => {
  it('仓库打包交接文件，接收人在另一部手机导入并签认完好袋', () => {
    const warehousePack = makePack([makeBag({ 袋编号: 'BAG-1' }), makeBag({ 袋编号: 'BAG-2' })], { status: '待签收' })
    const packed = supply.packHandoverFile(warehousePack)
    expect(packed.ok).toBe(true)
    expect(packed.filename).toContain('JJ-T01')
    const payload = JSON.parse(packed.content!)
    expect(payload['类型']).toBe('封袋补给交接文件')
    expect(payload['封袋'].length).toBe(2)

    // 另一部手机：本地没有该交接单，导入后签认
    const imported = supply.importHandover([], packed.content!, '李敏', '2026-09-03 09:00', 1)
    expect(imported.ok).toBe(true)
    expect(imported.新签认).toEqual(['BAG-1', 'BAG-2'])
    const row = imported.rows[0]
    expect(row.status).toBe('已签收')
    const bags = supply.parseBags(row)
    expect(bags.every((b) => b.实收签认 && b.签收人 === '李敏')).toBe(true)
  })

  it('签认完好袋后可导出交班凭据，未签认不能导出', () => {
    const signed = scenarioPack()
    const credential = supply.exportShiftCredential(signed, '2026-09-03 10:00')
    expect(credential.ok).toBe(true)
    const payload = JSON.parse(credential.content!)
    expect(payload['类型']).toBe('封袋交接班凭据')
    expect(payload['签认袋数']).toBe(2)

    const unsigned = makePack([makeBag({ 袋编号: 'BAG-1' })], { status: '待签收' })
    expect(supply.exportShiftCredential(unsigned, '2026-09-03 10:00').ok).toBe(false)
  })

  it('同袋重复导入不重复签认、不重写原签收人', () => {
    const warehousePack = makePack([makeBag({ 袋编号: 'BAG-1' })], { status: '待签收' })
    const packed = supply.packHandoverFile(warehousePack)
    const first = supply.importHandover([], packed.content!, '李敏', '2026-09-03 09:00', 1)
    const second = supply.importHandover(first.rows, packed.content!, '别人', '2026-09-04 09:00', 2)
    expect(second.ok).toBe(true)
    expect(second.新签认).toEqual([])
    expect(second.重复袋).toEqual(['BAG-1'])
    const bags = supply.parseBags(second.rows[0])
    expect(bags.length).toBe(1)
    expect(bags[0].签收人).toBe('李敏')
    expect(bags[0].签收时间).toBe('2026-09-03 09:00')
  })

  it('非交接文件与坏JSON不能导入', () => {
    expect(supply.importHandover([], 'not-json', '李敏', '2026-09-03 09:00', 1).ok).toBe(false)
    expect(supply.importHandover([], JSON.stringify({ 类型: '别的文件' }), '李敏', '2026-09-03 09:00', 1).ok).toBe(false)
  })
})

describe('封袋交接 - 归还登记与真实入仓', () => {
  it('归还登记凭回执提交已核两袋，未确认袋挂起，外袋不能混入', () => {
    const result = supply.registerReturn(scenarioPack(), ['BAG-1', 'BAG-2', 'BAG-3', 'BAG-9'], 'TH-01', '2026-09-04 08:00')
    expect(result.ok).toBe(true)
    expect(result.已登记.map((b) => b.袋编号)).toEqual(['BAG-1', 'BAG-2'])
    expect(result.归还数量).toBe(2)
    expect(result.挂起.map((item) => item.bag.袋编号)).toEqual(['BAG-3'])
    expect(result.混入).toEqual(['BAG-9'])
    const bags = supply.parseBags(result.row)
    // 已核两袋进入退回中，挂同一退回号
    expect(bags.find((b) => b.袋编号 === 'BAG-1')!.回仓状态).toBe('退回中')
    expect(bags.find((b) => b.袋编号 === 'BAG-1')!.退回号).toBe('TH-01')
    // 未确认袋只挂退回号，不计入归还计量
    expect(bags.find((b) => b.袋编号 === 'BAG-3')!.回仓状态).toBe('在点')
    expect(bags.find((b) => b.袋编号 === 'BAG-3')!.退回号).toBe('TH-01')
  })

  it('已实发封袋的原编号和签收人不随退回重写', () => {
    const result = supply.registerReturn(scenarioPack(), ['BAG-1', 'BAG-2'], 'TH-01', '2026-09-04 08:00')
    const bags = supply.parseBags(result.row)
    expect(bags.find((b) => b.袋编号 === 'BAG-1')!.签收人).toBe('周小军')
    expect(bags.find((b) => b.袋编号 === 'BAG-2')!.签收人).toBe('周小军')
    expect(bags.map((b) => b.袋编号)).toEqual(['BAG-1', 'BAG-2', 'BAG-3'])
  })

  it('临时签收单缺少正式实收签认时不能归还计量', () => {
    const result = supply.registerReturn(scenarioPack(), ['BAG-3'], 'TH-01', '2026-09-04 08:00')
    expect(result.ok).toBe(false)
    expect(result.归还数量).toBe(0)
    expect(result.挂起.length).toBe(1)
    expect(result.message).toContain('保留原退回申请')
  })

  it('真实入仓恢复可发量，同袋重复回仓不能恢复两次库存', () => {
    const returned = supply.registerReturn(scenarioPack(), ['BAG-1', 'BAG-2'], 'TH-01', '2026-09-04 08:00')
    const inbound = supply.confirmInbound(returned.row, MEDICINE_ROWS, ['BAG-1', 'BAG-2'], '2026-09-04 09:00')
    expect(inbound.ok).toBe(true)
    expect(inbound.已入仓.length).toBe(2)
    const stock = inbound.medicineRows.find((r) => r['装备名称'] === '急救箱')!
    expect(Number(stock['现有数量'])).toBe(22)

    // 重复入仓：库存不变
    const again = supply.confirmInbound(inbound.row, inbound.medicineRows, ['BAG-1', 'BAG-2'], '2026-09-04 10:00')
    expect(again.ok).toBe(false)
    expect(Number(again.medicineRows.find((r) => r['装备名称'] === '急救箱')!['现有数量'])).toBe(22)
  })

  it('药品计划或未签的临时记录不能恢复可发量', () => {
    const pack = makePack([
      makeBag({ 袋编号: 'BAG-4', 装备名称: '担架', 规格: '折叠式铝合金', 签收人: '李敏', 签收时间: '2026-09-03 09:00', 实收签认: true }),
    ])
    const returned = supply.registerReturn(pack, ['BAG-4'], 'TH-02', '2026-09-04 08:00')
    expect(returned.ok).toBe(true)
    // 担架库存记录仍是待确认（计划/未签临时记录），不能恢复可发量
    const inbound = supply.confirmInbound(returned.row, MEDICINE_ROWS, ['BAG-4'], '2026-09-04 09:00')
    expect(inbound.ok).toBe(false)
    expect(inbound.未入仓[0].原因).toContain('不能恢复可发量')
    expect(Number(inbound.medicineRows.find((r) => r['装备名称'] === '担架')!['现有数量'])).toBe(5)
  })

  it('挂起袋复核实收后可按同一退回号再办', () => {
    const first = supply.registerReturn(scenarioPack(), ['BAG-1', 'BAG-2', 'BAG-3'], 'TH-01', '2026-09-04 08:00')
    // 仓库恢复后复核实收：BAG-3 补上正式实收签认
    const bags = supply.parseBags(first.row).map((b) =>
      b.袋编号 === 'BAG-3' ? { ...b, 签收人: '周小军', 签收时间: '2026-09-05 08:00', 实收签认: true } : b,
    )
    const rechecked: EntryRow = { ...first.row, 封袋明细: supply.serializeBags(bags) }
    const second = supply.registerReturn(rechecked, ['BAG-1', 'BAG-2', 'BAG-3'], 'TH-01', '2026-09-05 09:00')
    expect(second.ok).toBe(true)
    expect(second.已登记.map((b) => b.袋编号)).toEqual(['BAG-3'])
    expect(second.重复).toEqual(['BAG-1', 'BAG-2'])
  })

  it('接班人重开补给包看余袋与已回仓实物', () => {
    const returned = supply.registerReturn(scenarioPack(), ['BAG-1', 'BAG-2'], 'TH-01', '2026-09-04 08:00')
    const inbound = supply.confirmInbound(returned.row, MEDICINE_ROWS, ['BAG-1', 'BAG-2'], '2026-09-04 09:00')
    expect(supply.remainingBags(inbound.row).map((b) => b.袋编号)).toEqual(['BAG-3'])
    expect(supply.returnedBags(inbound.row).map((b) => b.袋编号)).toEqual(['BAG-1', 'BAG-2'])
  })

  it('从归还记录查到封袋的原始实收和真实入库', () => {
    const pack = scenarioPack()
    const returned = supply.registerReturn(pack, ['BAG-1', 'BAG-2'], 'TH-01', '2026-09-04 08:00')
    const inbound = supply.confirmInbound(returned.row, MEDICINE_ROWS, ['BAG-1', 'BAG-2'], '2026-09-04 09:00')
    const record = supply.buildReturnRecord(inbound.row, returned.已登记, 'TH-01', '老黄', '李敏', '2026-09-04 09:00')
    const givebackRows: EntryRow[] = [
      { id: 9, status: '已确认', pending: false, abnormal: false, ...record },
    ]
    const trail = supply.bagReturnTrail([inbound.row], givebackRows, 'BAG-1')
    expect(trail.交接单号).toBe('JJ-T01')
    expect(trail.原始实收).toEqual({ 签收人: '周小军', 签收时间: '2026-09-02 10:30' })
    expect(trail.真实入库).toBeTruthy()
    expect(trail.真实入库!.退回号).toBe('TH-01')
    expect(trail.归还记录!.id).toBe(9)
    // 未确认袋没有原始实收，也没有真实入库
    const pending = supply.bagReturnTrail([inbound.row], givebackRows, 'BAG-3')
    expect(pending.原始实收).toBeNull()
    expect(pending.真实入库).toBeNull()
  })
})

describe('封袋交接 - 本地服务全链路', () => {
  it('归还登记→真实入仓→归还记录联动，数据落盘可重查', () => {
    resetModule('supply')
    resetModule('giveback')
    resetModule('medicine')

    // 接班库管凭封袋补给回执提交已核两袋（第三袋为未确认签收单）
    const ret = submitSupplyReturn(1, ['BAG-0901', 'BAG-0902', 'BAG-0903'], 'TH-2026-01', '搬运人老黄', '接班库管李敏')
    expect(ret.ok).toBe(true)
    const record = listEntries('giveback').items.find((r) => r['调用编号'] === 'JJ-2026-0901')
    expect(record).toBeTruthy()
    expect(record!['归还数量']).toBe('2')
    expect(record!.status).toBe('待确认')
    expect(String(record!['备注'])).toContain('封袋补给回执')

    // 真实入仓：库存恢复，归还记录转已确认
    const inbound = confirmSupplyInbound(1, ['BAG-0901', 'BAG-0902'])
    expect(inbound.ok).toBe(true)
    const stock = listEntries('medicine').items.find((r) => r['装备名称'] === '急救箱')
    expect(Number(stock!['现有数量'])).toBe(22)
    const confirmed = listEntries('giveback').items.find((r) => r['调用编号'] === 'JJ-2026-0901')
    expect(confirmed!.status).toBe('已确认')

    // 重复入仓不恢复两次
    expect(confirmSupplyInbound(1, ['BAG-0901', 'BAG-0902']).ok).toBe(false)
    expect(Number(listEntries('medicine').items.find((r) => r['装备名称'] === '急救箱')!['现有数量'])).toBe(22)

    // 重开补给包确认余袋，归还记录查原始实收与真实入库
    const detail = supplyPackDetail(1)!
    expect(detail.remaining.map((b) => b.袋编号)).toEqual(['BAG-0903'])
    expect(detail.returned.length).toBe(2)
    const trail = supplyBagTrail('BAG-0901')
    expect(trail.原始实收!.签收人).toBe('周小军')
    expect(trail.真实入库).toBeTruthy()
    expect(trail.归还记录).toBeTruthy()
  })

  it('打包的交接文件可在另一部手机导入生成新交接单', () => {
    resetModule('supply')
    const packed = packSupplyHandover(2)
    expect(packed.ok).toBe(true)
    // 模拟另一部手机：改掉交接单号视为新包导入
    const payload = JSON.parse(packed.content!)
    payload['交接单号'] = 'JJ-2026-0903'
    const imported = importSupplyHandover(JSON.stringify(payload), '李敏')
    expect(imported.ok).toBe(true)
    const created = listEntries('supply').items.find((r) => r['交接单号'] === 'JJ-2026-0903')
    expect(created).toBeTruthy()
    expect(created!.status).toBe('已签收')
    // 重复导入同一文件不产生新签认
    const again = importSupplyHandover(JSON.stringify(payload), '李敏')
    expect(again.ok).toBe(true)
    expect(listEntries('supply').items.filter((r) => r['交接单号'] === 'JJ-2026-0903').length).toBe(1)
  })
})
