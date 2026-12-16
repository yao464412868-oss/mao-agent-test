/**
 * 内容层多语言选择器（法务文本 / 授权清单）。
 *
 * 为什么要单独一层：这两份内容不是"界面文案"，而是长文本数据对象，
 * 走 i18n 键值表会把它们拆成几百个 tNN 键，排版一改就全乱。
 * 所以保持"一份语言一份数据文件"：legal.ts / legal.hant.ts。
 *
 * 调用点一律用这里的函数，不直接 import 具体文件 —— 否则切语言时
 * 长文本仍停在原来的语种（它是模块加载时求值的，不响应语言变化）。
 *
 * 注意：函数内部要读 currentLocale()，才能让外面的 computed 建立依赖；
 * 只在模块顶部求值一次是不行的。
 */
import { currentLocale } from '../locale'
import { PRIVACY, TERMS, type LegalDoc } from './legal'
import { PRIVACY as PRIVACY_HANT, TERMS as TERMS_HANT } from './legal.hant'
import {
  MODEL_ENTRIES,
  LIB_ENTRIES,
  LICENSE_ABSTRACT,
  type LicenseEntry,
} from './licenses'
import {
  MODEL_ENTRIES as MODEL_ENTRIES_HANT,
  LIB_ENTRIES as LIB_ENTRIES_HANT,
  LICENSE_ABSTRACT as LICENSE_ABSTRACT_HANT,
} from './licenses.hant'

function isHant(): boolean {
  return currentLocale() === 'zh-Hant'
}

/** 隐私政策 / 用户协议：按当前语言取整份文档 */
export function legalDoc(kind: 'privacy' | 'terms'): LegalDoc {
  if (kind === 'terms') return isHant() ? TERMS_HANT : TERMS
  return isHant() ? PRIVACY_HANT : PRIVACY
}

/** 授权清单：模型权重 */
export function licenseModels(): LicenseEntry[] {
  return isHant() ? MODEL_ENTRIES_HANT : MODEL_ENTRIES
}

/** 授权清单：开源软件 */
export function licenseLibs(): LicenseEntry[] {
  return isHant() ? LIB_ENTRIES_HANT : LIB_ENTRIES
}

/** 许可摘要（点开许可类型时显示的那几条） */
export function licenseAbstract(): Record<'Apache-2.0' | 'MIT', string[]> {
  return isHant() ? LICENSE_ABSTRACT_HANT : LICENSE_ABSTRACT
}
