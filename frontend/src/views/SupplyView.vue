<template>
  <section class="page" data-module="supply">
    <header class="page-head">
      <div>
        <h2>{{ meta.name }}</h2>
        <p class="page-desc">{{ meta.desc }}</p>
      </div>
      <div class="page-actions">
        <button class="btn primary" data-testid="open-create" type="button" @click="openCreate">
          登记{{ meta.entity }}
        </button>
        <label class="btn" data-testid="import-label">
          导入交接文件
          <input data-testid="import-file" type="file" accept="application/json,.json" hidden @change="onImportFile" />
        </label>
      </div>
    </header>

    <div class="stat-row">
      <article v-for="item in stats" :key="item.label" class="stat-card">
        <span class="stat-label">{{ item.label }}</span>
        <strong class="stat-value">{{ item.value }}</strong>
      </article>
    </div>

    <p class="status-legend">
      <span v-for="item in statusSummary" :key="item.status" class="legend-item">
        {{ item.status }}：{{ item.count }}
      </span>
    </p>

    <form class="filter-bar" @submit.prevent="reload">
      <label class="filter-item">
        <span>签收人（导入签认用）</span>
        <input v-model="signer" data-testid="signer" placeholder="接收人姓名" />
      </label>
      <label class="filter-item">
        <span>交接单号</span>
        <input v-model="filters['交接单号']" data-testid="filter-交接单号" placeholder="按交接单号检索" />
      </label>
      <label class="filter-item">
        <span>接收安置点</span>
        <input v-model="filters['接收安置点']" data-testid="filter-接收安置点" placeholder="按安置点检索" />
      </label>
      <button class="btn" data-testid="query" type="submit">查询</button>
      <button class="btn ghost" data-testid="reset" type="button" @click="resetFilters">重置条件</button>
    </form>

    <div class="table-scroll"><table class="data-table">
      <thead>
        <tr>
          <th v-for="column in meta.fields" :key="column">{{ column }}</th>
          <th>当前状态</th>
          <th>余袋/已回仓</th>
          <th>可执行动作</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="String(row.id)" :data-testid="`row-${row.id}`" :data-status="String(row.status)">
          <td v-for="column in meta.fields" :key="column">{{ row[column] ?? '—' }}</td>
          <td>{{ row.status }}</td>
          <td>{{ remainingOf(row).length }}/{{ returnedOf(row).length }}</td>
          <td class="row-actions">
            <button
              v-for="action in meta.actions"
              :key="action"
              class="link"
              type="button"
              :data-testid="`action-${row.id}-${action}`"
              @click="runAction(action, row)"
            >
              {{ action }}
            </button>
            <button class="link" type="button" :data-testid="`pack-${row.id}`" @click="packFile(row)">打包交接文件</button>
            <button class="link" type="button" :data-testid="`credential-${row.id}`" @click="credentialFile(row)">交班凭据</button>
            <button class="link" type="button" :data-testid="`bags-${row.id}`" @click="selectPack(row)">封袋明细</button>
          </td>
        </tr>
        <tr v-if="!rows.length">
          <td :colspan="meta.fields.length + 3" class="empty-state">
            暂无{{ meta.name }}数据，可先登记{{ meta.entity }}或导入交接文件
          </td>
        </tr>
      </tbody>
    </table></div>

    <section v-if="selected" class="bag-panel" data-testid="bag-panel">
      <h3>封袋明细：{{ selected['交接单号'] }}（{{ selected['接收安置点'] }}）</h3>
      <p class="page-desc">
        余袋 {{ remainingOf(selected).length }} 袋，已回仓 {{ returnedOf(selected).length }} 袋。
        已实发封袋的原编号与签收人不随退回重写。
      </p>
      <div class="table-scroll"><table class="data-table">
        <thead>
          <tr>
            <th>选择</th><th>袋编号</th><th>装备名称</th><th>规格</th><th>数量</th>
            <th>签收人</th><th>实收签认</th><th>回仓状态</th><th>退回号</th><th>入仓资格</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="bag in bagsOf(selected)" :key="bag.袋编号" :data-testid="`bag-${bag.袋编号}`">
            <td>
              <input
                v-model="selectedBags"
                type="checkbox"
                :value="bag.袋编号"
                :disabled="bag.回仓状态 === '已回仓'"
                :data-testid="`pick-${bag.袋编号}`"
              />
            </td>
            <td>{{ bag.袋编号 }}</td>
            <td>{{ bag.装备名称 }}</td>
            <td>{{ bag.规格 }}</td>
            <td>{{ bag.数量 }}</td>
            <td>{{ bag.签收人 || '—' }}</td>
            <td>{{ bag.实收签认 ? '已签认' : '未签认' }}</td>
            <td>{{ bag.回仓状态 }}</td>
            <td>{{ bag.退回号 || '—' }}</td>
            <td>{{ eligibilityText(bag) }}</td>
          </tr>
        </tbody>
      </table></div>
      <form class="filter-bar" @submit.prevent="submitReturn">
        <label class="filter-item">
          <span>退回号</span>
          <input v-model="returnNo" data-testid="return-no" placeholder="同一退回号" />
        </label>
        <label class="filter-item">
          <span>归还人</span>
          <input v-model="returner" data-testid="returner" placeholder="安置点交出人" />
        </label>
        <label class="filter-item">
          <span>接收人</span>
          <input v-model="receiver" data-testid="receiver" placeholder="接班库管" />
        </label>
        <button class="btn primary" data-testid="submit-return" type="submit">提交归还登记</button>
        <button class="btn" data-testid="submit-inbound" type="button" @click="submitInbound">办理真实入仓</button>
      </form>
      <p class="page-desc">
        缺正式实收签认的临时签收单不能归还计量，只能保留原退回申请；不属本包的封袋不能混入；
        同袋重复回仓不会恢复两次库存。
      </p>
    </section>

    <section class="bag-panel">
      <h3>归还轨迹查询</h3>
      <form class="filter-bar" @submit.prevent="lookupTrail">
        <label class="filter-item">
          <span>袋编号</span>
          <input v-model="trailBagNo" data-testid="trail-bag" placeholder="如 BAG-0901" />
        </label>
        <button class="btn" data-testid="trail-query" type="submit">查询</button>
      </form>
      <div v-if="trail" class="trail-result" data-testid="trail-result">
        <p>交接单号：{{ trail.交接单号 ?? '—' }}</p>
        <p>原始实收：{{ trail.原始实收 ? `${trail.原始实收.签收人}（${trail.原始实收.签收时间}）` : '无正式实收签认' }}</p>
        <p>真实入库：{{ trail.真实入库 ? `${trail.真实入库.回仓时间}，退回号${trail.真实入库.退回号}` : '未入仓' }}</p>
        <p>
          归还记录：{{ trail.归还记录 ? `#${trail.归还记录.id}（${trail.归还记录.status}，归还数量${trail.归还记录['归还数量']}）` : '未找到' }}
        </p>
      </div>
    </section>

    <div v-if="showCreate" class="modal-backdrop" data-testid="create-modal">
      <form class="modal" @submit.prevent="submitCreate">
        <h3>登记{{ meta.entity }}</h3>
        <label v-for="field in meta.fields" :key="field" class="create-field">
          <span>{{ field }}</span>
          <input v-model="createValues[field]" :data-testid="`create-${field}`" />
        </label>
        <label class="create-field">
          <span>封袋明细（每行一袋：袋编号,装备名称,规格,数量）</span>
          <textarea
            v-model="createBagText"
            data-testid="create-封袋明细"
            rows="4"
            placeholder="BAG-1001,急救箱,综合型30件套,1"
          ></textarea>
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="showCreate = false">取消</button>
          <button class="btn primary" data-testid="submit-create" type="submit">确认登记</button>
        </div>
      </form>
    </div>

    <footer class="page-foot">
      <span>共 {{ total }} 条{{ meta.name }}记录</span>
      <span v-if="message" class="ok-text">{{ message }}</span>
      <span v-if="errorMessage" class="error-text">{{ errorMessage }}</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import {
  confirmSupplyInbound,
  createEntry,
  downloadTextFile,
  exportSupplyCredential,
  importSupplyHandover,
  listEntries,
  moduleMeta,
  packSupplyHandover,
  runAction as applyAction,
  submitSupplyReturn,
  supplyBagTrail,
  supplyPackDetail,
} from '@/api/local-service'
import type { EntryRow } from '@/data/types'
import { parseBags, remainingBags, returnedBags, type SupplyBag } from '@/domain/supply'

const meta = moduleMeta('supply')
const rows = ref<EntryRow[]>([])
const total = ref(0)
const message = ref('')
const errorMessage = ref('')
const filters = ref<Record<string, string>>({})
const signer = ref('')
const showCreate = ref(false)
const createValues = ref<Record<string, string>>({})
const createBagText = ref('')
const selectedId = ref<number | null>(null)
const selectedBags = ref<string[]>([])
const returnNo = ref('')
const returner = ref('')
const receiver = ref('')
const trailBagNo = ref('')
const trail = ref<ReturnType<typeof supplyBagTrail> | null>(null)

const selected = computed(() => rows.value.find((row) => Number(row.id) === selectedId.value) ?? null)
const detail = computed(() => {
  // 依赖 rows：归还/入仓刷新列表后重新计算入仓资格
  void rows.value
  return selectedId.value === null ? null : supplyPackDetail(selectedId.value)
})

const stats = computed(() => [
  { label: meta.metrics[0], value: total.value },
  { label: meta.metrics[1], value: rows.value.filter((row) => row.status === meta.statuses[1]).length },
  { label: meta.metrics[2], value: rows.value.filter((row) => row.status === meta.statuses[2]).length },
  { label: '余袋合计', value: rows.value.reduce((sum, row) => sum + remainingOf(row).length, 0) },
])
const statusSummary = computed(() =>
  meta.statuses.map((status) => ({
    status,
    count: rows.value.filter((row) => String(row.status) === status).length,
  })),
)

function bagsOf(row: EntryRow): SupplyBag[] {
  return parseBags(row)
}
function remainingOf(row: EntryRow): SupplyBag[] {
  return remainingBags(row)
}
function returnedOf(row: EntryRow): SupplyBag[] {
  return returnedBags(row)
}

function eligibilityText(bag: SupplyBag): string {
  if (bag.回仓状态 === '已回仓') return '已真实入仓'
  if (!bag.实收签认) return '缺实收签认，只能保留退回申请'
  const check = detail.value?.eligibility
  if (!check) return '—'
  if (check.可入仓.some((item) => item.bag.袋编号 === bag.袋编号)) {
    return bag.回仓状态 === '退回中' ? '可真实入仓' : '已核可归还'
  }
  return check.不可入仓.find((item) => item.袋编号 === bag.袋编号)?.原因 ?? '—'
}

function resetFilters() {
  filters.value = {}
  void reload()
}

function openCreate() {
  createValues.value = Object.fromEntries(meta.fields.map((field) => [field, '']))
  createBagText.value = ''
  errorMessage.value = ''
  message.value = ''
  showCreate.value = true
}

async function submitCreate() {
  errorMessage.value = ''
  message.value = ''
  try {
    const result = await createEntry(meta.key, { ...createValues.value, 封袋明细: createBagText.value })
    if (!result.ok) throw new Error(result.message)
    showCreate.value = false
    message.value = result.message
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '登记失败'
  }
}

async function runAction(action: string, row: EntryRow) {
  errorMessage.value = ''
  message.value = ''
  try {
    const result = await applyAction(meta.key, Number(row.id), action)
    if (!result.ok) throw new Error(result.message)
    message.value = result.message
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '操作失败'
  }
}

function packFile(row: EntryRow) {
  errorMessage.value = ''
  message.value = ''
  const result = packSupplyHandover(Number(row.id))
  if (!result.ok || !result.filename || !result.content) {
    errorMessage.value = result.message
    return
  }
  downloadTextFile(result.filename, result.content)
  message.value = result.message
}

function credentialFile(row: EntryRow) {
  errorMessage.value = ''
  message.value = ''
  const result = exportSupplyCredential(Number(row.id))
  if (!result.ok || !result.filename || !result.content) {
    errorMessage.value = result.message
    return
  }
  downloadTextFile(result.filename, result.content)
  message.value = result.message
}

async function onImportFile(event: Event) {
  errorMessage.value = ''
  message.value = ''
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  try {
    const text = await file.text()
    const result = importSupplyHandover(text, signer.value)
    if (!result.ok) throw new Error(result.message)
    message.value = result.message
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '导入失败'
  } finally {
    input.value = ''
  }
}

function selectPack(row: EntryRow) {
  selectedId.value = Number(row.id)
  selectedBags.value = []
  errorMessage.value = ''
  message.value = ''
}

async function submitReturn() {
  errorMessage.value = ''
  message.value = ''
  if (!selected.value) return
  const result = submitSupplyReturn(
    Number(selected.value.id),
    selectedBags.value,
    returnNo.value,
    returner.value,
    receiver.value,
  )
  if (!result.ok) {
    errorMessage.value = result.message
  } else {
    message.value = result.message
    selectedBags.value = []
  }
  await reload()
}

async function submitInbound() {
  errorMessage.value = ''
  message.value = ''
  if (!selected.value) return
  const result = confirmSupplyInbound(Number(selected.value.id), selectedBags.value)
  if (!result.ok) {
    errorMessage.value = result.message
  } else {
    message.value = result.message
    selectedBags.value = []
  }
  await reload()
}

function lookupTrail() {
  errorMessage.value = ''
  trail.value = supplyBagTrail(trailBagNo.value)
  if (!trail.value.交接单号) {
    errorMessage.value = `没有找到袋编号 ${trailBagNo.value} 的封袋`
  }
}

let requestNumber = 0
async function reload() {
  const current = ++requestNumber
  try {
    const payload = await listEntries(meta.key, filters.value)
    if (current !== requestNumber) return
    rows.value = payload.items
    total.value = payload.total
  } catch (error) {
    if (current === requestNumber) errorMessage.value = error instanceof Error ? error.message : '业务列表读取失败'
  }
}

onMounted(reload)
</script>

<style scoped>
.bag-panel {
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 14px;
  margin-top: 14px;
}
.bag-panel h3 {
  margin: 0 0 8px;
  font-size: 16px;
}
.trail-result {
  background: #f8faf9;
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 10px 14px;
  font-size: 13px;
}
.trail-result p {
  margin: 4px 0;
}
.ok-text {
  color: #166534;
}
.create-field textarea {
  width: 100%;
  box-sizing: border-box;
  border: 1px solid #9eafa4;
  border-radius: 6px;
  padding: 8px;
  font: inherit;
}
</style>
