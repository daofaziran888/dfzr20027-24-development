import type { EntryRow } from '@/data/types'
import * as warehouse from './warehouse'
import * as sandbag from './sandbag'
import * as pump from './pump'
import * as lifejacket from './lifejacket'
import * as generator from './generator'
import * as light from './light'
import * as tent from './tent'
import * as point from './point'
import * as patrol from './patrol'
import * as damage from './damage'
import * as apply from './apply'
import * as giveback from './giveback'
import * as warn from './warn'
import * as drill from './drill'
import * as contact from './contact'
import * as vehicle from './vehicle'
import * as medicine from './medicine'
import * as duty from './duty'
import * as draft from './draft'
import * as exportMod from './export'
import * as supply from './supply'

// 模块领域接口：必填校验与动作规则；登记时可挂初始化钩子（如封袋明细）。
export interface DomainModule {
  validate(values: Record<string, string>): string[]
  actionTarget(action: string): string | undefined
  initializeEntry?(entry: EntryRow, values: Record<string, string>): EntryRow
}

const DOMAINS: Record<string, DomainModule> = {
  warehouse,
  sandbag,
  pump,
  lifejacket,
  generator,
  light,
  tent,
  point,
  patrol,
  damage,
  apply,
  giveback,
  warn,
  drill,
  contact,
  vehicle,
  medicine,
  duty,
  draft,
  exportMod,
  supply,
}

export function domainFor(key: string): DomainModule {
  const domain = DOMAINS[key]
  if (!domain) throw new Error(`没有登记名为 ${key} 的本地领域模块`)
  return domain
}
