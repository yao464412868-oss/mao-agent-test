/**
 * oem-power.ts —— 国产 ROM「让提醒能准时响」的引导
 *
 * 背景（实测出来的，不是猜的）：
 *   华为 Mate 50 Pro 上用 setExactAndAllowWhileIdle 排的闹钟，
 *   息屏后被推迟到 **5 天后**（dumpsys alarm: requester=+5d23h…）。
 *   换成 setAlarmClock 后延迟降到 5 秒 —— 但各家 ROM 还有自己的
 *   "自启动 / 后台运行 / 省电策略"三件套，默认值普遍对我们不利。
 *
 * 所以做两件事：
 *   ① 检测：当前是否已被电池优化限制（标准 API，所有 ROM 都认）
 *   ② 引导：按品牌给出**具体的三步操作**，并尽量一键跳到那一页
 *
 * 为什么不能全自动：国产 ROM 都没有开放 API 能改自启动开关，
 * 只能把用户送到正确的页面。所有主流 App（微信/支付宝/钉钉）都是这么做的。
 */

export type OemBrand =
  | 'xiaomi' | 'huawei' | 'honor' | 'oppo' | 'realme' | 'oneplus'
  | 'vivo' | 'iqoo' | 'samsung' | 'meizu' | 'asus' | 'other'

function power(): any {
  const p = (globalThis as any).NativePower
  return p && typeof p.brand === 'function' ? p : null
}

export function hasPowerBridge(): boolean {
  return !!power()
}

export function oemBrand(): OemBrand {
  const p = power()
  if (!p) return 'other'
  try {
    const b = String(p.brand() || 'other')
    return (b as OemBrand) || 'other'
  } catch {
    return 'other'
  }
}

/** 'ignoring'（已放行）| 'optimized'（受限）| 'unknown' */
export function batteryState(): 'ignoring' | 'optimized' | 'unknown' {
  const p = power()
  if (!p) return 'unknown'
  try {
    const s = String(p.batteryState() || 'unknown')
    if (s === 'ignoring' || s === 'optimized') return s
    return 'unknown'
  } catch {
    return 'unknown'
  }
}

/** 跳到本品牌"自启动/后台运行"页；返回命中的方案名，失败会自动逐级兜底 */
export function openOemAutoStart(): string {
  const p = power()
  if (!p) return 'absent'
  try { return String(p.openAutoStart() || 'fail') } catch { return 'fail' }
}

/** 标准"忽略电池优化"授权（会弹系统确认框） */
export function openBatteryOptimizations(): string {
  const p = power()
  if (!p) return 'absent'
  try { return String(p.openBatteryOptimizations() || 'fail') } catch { return 'fail' }
}

export function openAppDetails(): void {
  const p = power()
  if (!p) return
  try { p.openAppDetails() } catch { /* 忽略 */ }
}

export function oemInfo(): string {
  const p = power()
  if (!p) return 'absent'
  try { return String(p.info() || '') } catch { return 'error' }
}

/**
 * 每个品牌的三步文字（键名），UI 用 t(key) 取。
 *
 * 文案原则：写"在哪、点什么"，不写"请允许后台运行"这种正确但没用的话。
 * 用户按着这三步能真的点完。
 */
export const OEM_STEPS: Record<OemBrand, { nameKey: string; steps: string[] }> = {
  xiaomi: {
    nameKey: 'oem.nameXiaomi',
    steps: ['oem.mi1', 'oem.mi2', 'oem.mi3'],
  },
  huawei: {
    nameKey: 'oem.nameHuawei',
    steps: ['oem.hw1', 'oem.hw2', 'oem.hw3'],
  },
  honor: {
    nameKey: 'oem.nameHonor',
    steps: ['oem.hw1', 'oem.hw2', 'oem.hw3'],
  },
  oppo: {
    nameKey: 'oem.nameOppo',
    steps: ['oem.oppo1', 'oem.oppo2', 'oem.oppo3'],
  },
  realme: {
    nameKey: 'oem.nameRealme',
    steps: ['oem.oppo1', 'oem.oppo2', 'oem.oppo3'],
  },
  oneplus: {
    nameKey: 'oem.nameOneplus',
    steps: ['oem.one1', 'oem.one2', 'oem.one3'],
  },
  vivo: {
    nameKey: 'oem.nameVivo',
    steps: ['oem.vivo1', 'oem.vivo2', 'oem.vivo3'],
  },
  iqoo: {
    nameKey: 'oem.nameIqoo',
    steps: ['oem.vivo1', 'oem.vivo2', 'oem.vivo3'],
  },
  samsung: {
    nameKey: 'oem.nameSamsung',
    steps: ['oem.ss1', 'oem.ss2', 'oem.ss3'],
  },
  meizu: {
    nameKey: 'oem.nameMeizu',
    steps: ['oem.mz1', 'oem.mz2', 'oem.mz3'],
  },
  asus: {
    nameKey: 'oem.nameAsus',
    steps: ['oem.as1', 'oem.as2', 'oem.as3'],
  },
  other: {
    nameKey: 'oem.nameOther',
    steps: ['oem.ot1', 'oem.ot2', 'oem.ot3'],
  },
}
