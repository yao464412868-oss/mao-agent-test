import { createI18n } from 'vue-i18n'
import zhHans from './zh-Hans'
import zhHant from './zh-Hant'

/*
 * 多语言内核。
 *
 * 三个决定，都是被 uni-app 的实际限制逼出来的：
 *
 * ① legacy: false + globalInjection: true
 *    模板里才能用 $t()，且 $t 是响应式的 —— 切语言后页面会自动重绘。
 *    如果自己包一个普通函数再在模板里调，切换语言页面不会刷新（没有依赖追踪）。
 *
 * ② 占位符统一用 {0} {1}，不用 {name}
 *    H5 下命名参数没问题，但小程序和 App 端 uni-app 的编译器处理不了，
 *    会原样输出 "{name}"。一开始就用数字索引，将来上小程序不用返工。
 *
 * ③ 缺 key 时不报警、回落到简体
 *    文案替换是渐进的（2.8 万字不可能一次抽完），未替换的地方还在源码里写着中文，
 *    不该让控制台刷满警告。fallbackLocale 保证繁体包缺条目时显示简体而不是 key。
 */

export type LocaleId = 'zh-Hans' | 'zh-Hant'

/*
 * 语言列表。
 *
 * name 用「各语言自己的写法」，不做翻译 —— 这是行业惯例：
 * 一个只看得懂繁体的用户，在简体界面里也应该能认出「繁體中文」四个字，
 * 而不是看到被翻成「繁体中文」的选项（那反而更难认）。
 */
export const LOCALES: { id: LocaleId; name: string }[] = [
  { id: 'zh-Hans', name: '简体中文' },
  { id: 'zh-Hant', name: '繁體中文' },
]

const STORE_KEY = 'cat_locale_v1'

/**
 * 系统语言 → 我们的 locale。
 *
 * 产品规则（用户 2026-12-07 明确）：
 *   · 系统是中文 → 按简繁自动选
 *   · 系统不是中文（英文/日文/任何）→ 一律简体
 *   · 用户自己在设置里选过 → 以他的选择为准（savedLocale 优先，本函数不参与）
 *
 * 为什么不能只读 navigator.language：
 *   ① 多语言设备的 navigator.languages 是一个数组（如 ["zh-TW","zh","en-US"]），
 *      首项才是最该用的；单取 language 在部分机型上会拿到 'en-US' 而语言列表里其实有中文。
 *   ② uni.getLocale() 在 H5 构建里根本不存在（实探），app-plus 下又可能返回
 *      应用自己的语言而不是系统语言 —— 所以只在拿不到 navigator 时才用它兜底。
 *   ③ 旧写法 /(hant|tw|hk|mo)/ 没有边界，'zh-MO' 没问题，但像 'en-MOT' 这类
 *      会误判；改成带边界的匹配。
 */
export function guessFromSystem(): LocaleId {
  const candidates: string[] = []
  // 第一候选：原生壳给出的系统语言。
  // WebView 的 navigator.language 不跟随系统 locale（真机实测：系统 zh-TW 时
  // navigator.languages 仍是 ["zh-CN","en-US"]），所以必须由壳层用桥传进来。
  // 浏览器预览里没有这个桥，会自然跳到 navigator.languages。
  try {
    const nativeLocale: any = typeof window !== 'undefined'
      ? (window as any).NativeLocale : null
    const tag = String(nativeLocale?.getSystemLocale?.() || '')
    if (tag) candidates.push(tag)
  } catch {
    /* 浏览器预览没有桥，忽略 */
  }
  try {
    const nav: any = typeof navigator !== 'undefined' ? navigator : null
    if (nav && Array.isArray(nav.languages)) candidates.push(...nav.languages.map(String))
    if (nav && nav.language) candidates.push(String(nav.language))
  } catch {
    /* 极少数 WebView 取不到 */
  }
  // uni 兜底恒加（不只是没候选时）：有些机型桥返回的 tag 只有 "zh"（无地区），
  // 单看它会误判成简体；多一个来源就能纠正。
  try {
    const u: any = uni as any
    const l = String(u.getLocale?.() || '')
    if (l) candidates.push(l)
    const sys = String(u.getSystemInfoSync?.().language || '')
    if (sys) candidates.push(sys)
  } catch {
    /* 忽略 */
  }

  // 关键：先看有没有「任一候选是繁体」，再决定简体。
  // 旧写法遇到第一个中文候选就 return，若桥先给出裸 "zh" / "zh-CN"，
  // 后面 navigator 里的 zh-Hant 根本没机会看 → 首次启动仍落简体（真机复现过）。
  let hasChinese = false
  for (const raw of candidates) {
    const s = raw.toLowerCase().replace(/_/g, '-')
    if (s !== 'zh' && !s.startsWith('zh-')) continue
    hasChinese = true
    // 繁体区：zh-Hant / zh-TW / zh-HK / zh-MO（含 zh-Hant-TW 这种组合）
    if (/(^|-)(hant|tw|hk|mo)(-|$)/.test(s)) return 'zh-Hant'
  }
  // 没有任何中文候选、或全是 zh / zh-CN / zh-Hans-* → 简体
  void hasChinese
  return 'zh-Hans'
}

export function savedLocale(): LocaleId | '' {
  // 全 App 的数据（含备份 snapshot / clearLocalData）都走 globalThis.localStorage，
  // 只有这里当初用了 uni.getStorageSync。H5 构建里两者未必同一份存储，
  // 结果就是「切换后重开仍简体」。改成优先读裸 localStorage，uni 只做兜底。
  let v = ''
  try {
    v = String((globalThis as any).localStorage?.getItem(STORE_KEY) || '')
  } catch { /* 隐私模式 */ }
  if (!v) {
    try { v = String(uni.getStorageSync(STORE_KEY) || '') } catch { /* 忽略 */ }
  }
  if (v === 'zh-Hans' || v === 'zh-Hant') return v
  return ''
}

export const i18n = createI18n({
  legacy: false,
  globalInjection: true,
  locale: savedLocale() || guessFromSystem(),
  fallbackLocale: 'zh-Hans',
  messages: { 'zh-Hans': zhHans, 'zh-Hant': zhHant },
  missingWarn: false,
  fallbackWarn: false,
})

/**
 * 列表插值：把 {0} {1} 换成实际值。
 * 自己实现是因为 uni-app 在小程序/App 端不支持 vue-i18n 的内置插值。
 */
export function fill(tpl: string, args: any[]): string {
  return tpl.replace(/\{(\d+)\}/g, (_, i) => {
    const v = args[Number(i)]
    return v === null || v === undefined ? '' : String(v)
  })
}

/**
 * 给 script 里用的 t。
 *
 * 模板请用 $t()（响应式）；这里返回的是当次取值的快照，
 * 在 computed 里用时要顺手碰一下 currentLocale() 建立依赖，否则切语言不会重算。
 */
/**
 * 取「原文」，不做插值。
 *
 * 为什么不直接用 i18n.global.t(key)：vue-i18n 9 在无参数调用时会把 {0} 直接替换成空串，
 * 于是 t('meow.r2', [a, b]) 拿到的原文里已经没有占位符了，fill() 无从下手，
 * 结果就是「先用「」——。」这种空引号。
 * 所以这里走 getLocaleMessage 自己按路径取字符串，占位符原样保留，
 * 再由 fill() 按数组填。
 */
function rawMessage(key: string): string {
  const g = i18n.global as any
  const chain = [currentLocale(), 'zh-Hans']
  for (const loc of chain) {
    let cur: any
    try {
      cur = g.getLocaleMessage ? g.getLocaleMessage(loc) : g.messages?.[loc]
    } catch {
      cur = null
    }
    for (const seg of key.split('.')) {
      if (cur == null) break
      cur = cur[seg]
    }
    if (typeof cur === 'string') return cur
  }
  // 兜底：交给 vue-i18n（缺键时它会回原 key，便于发现漏翻）
  const raw = g.t(key)
  return typeof raw === 'string' ? raw : String(raw ?? key)
}

export function t(key: string, args?: any[] | Record<string, any>): string {
  const raw = rawMessage(key)
  if (typeof raw !== 'string') return String(raw ?? key)
  if (!args) return raw
  if (Array.isArray(args)) return fill(raw, args)
  // 命名参数：H5 能用，App/小程序端靠这里兜底
  return raw.replace(/\{(\w+)\}/g, (m, k) =>
    Object.prototype.hasOwnProperty.call(args, k) ? String((args as any)[k]) : m
  )
}

/**
 * 提示条（toast）专用别名。
 *
 * 为什么要别名：页面里 `t` 是高频局部变量（touches[0]、text、timeout…），
 * 直接 import { t } 会在这些函数里被遮蔽，编译能过、运行时却调错对象。
 * 提示条统一走 say()，一眼能看出「这是一句给用户看的短提示」。
 */
export const say = t

export function currentLocale(): LocaleId {
  return ((i18n.global as any).locale.value as LocaleId) || 'zh-Hans'
}

/*
 * 页面路径 → 标题 key。
 *
 * pages.json 里的 navigationBarTitleText 是静态的，改不了；
 * 只能每次进页面用 uni.setNavigationBarTitle 覆盖。
 * legal 页有两种类型（隐私政策/用户协议），在它自己的 onLoad 里再覆盖一次。
 */
export const PAGE_TITLE: Record<string, string> = {
  'pages/index/index': 'nav.chat',
  'pages/gallery/gallery': 'nav.gallery',
  'pages/profile/profile': 'nav.profile',
  'pages/wiki/wiki': 'nav.wiki',
  'pages/wiki/detail': 'nav.wiki',
  'pages/settings/settings': 'nav.settings',
  'pages/legal/legal': 'nav.privacy',
  'pages/licenses/licenses': 'nav.licenses',
  'pages/profile/avatar-crop': 'nav.avatar',
  'pages/prescription/new': 'nav.newRx',
  'pages/health/health': 'nav.health',
  'pages/health/compare': 'nav.compare',
  'pages/diary/diary': 'nav.diary',
  'pages/cards/cards': 'nav.cards',
}

/** tabBar 的 5 项，顺序必须与 pages.json 的 list 一致 */
const TAB_KEYS = ['nav.tabChat', 'nav.tabGallery', 'nav.tabProfile', 'nav.tabWiki', 'nav.tabSettings']

export function currentRoute(): string {
  // H5（hash 路由）：location.hash 才是当前可见页；getCurrentPages() 在切页/直连后可能停在旧页（切语言会把页头改成旧页标题）
  try {
    const hash = String((globalThis as any).location?.hash || '')
    if (hash === '' || hash === '#' || hash === '#/') return '/pages/index/index'
    if (hash.indexOf('#/') === 0) {
      const m = hash.match(/^#\/?([^?]+)/)
      const p = m ? String(m[1] || '').replace(/^\/+/, '') : ''
      if (p) return '/' + p
    }
  } catch { /* 非 H5 环境 */ }
  try {
    const pages = getCurrentPages()
    const cur = pages[pages.length - 1] as any
    if (cur && cur.route) return '/' + cur.route
  } catch {
    /* 页面栈还没准备好 */
  }
  return ''
}


/**
 * 把「框架自己的文字」刷一遍。
 *
 * 页面里的文案靠 $t 自动重绘，但两处不行：
 *   · 导航栏标题（来自 pages.json）
 *   · 原生 tabBar 文字（同样来自 pages.json）
 * 所以每次切语言、以及每个页面 onShow，都要调它。
 */
/**
 * 把 pages.json 静态标题也换成本地化文案（H5 运行时路由表 window.__uniRoutes）。
 *
 * 二级页（记医嘱/病情观察…）的 chunk 是懒加载的：导航过去后、页面组件还没挂上时，
 * uni 先按路由表里的静态 titleText 画页头，1–2 秒后才被 applyChrome 覆盖 ——
 * 繁体用户每次进二级页都先看到简体标题（iOS 复验 major）。
 * 这里在启动/切语言时直接把路由表的 titleText 改成本地化文案，
 * 懒加载占位页头从第一帧就是正确语言。只改内存里的路由元数据，不动 pages.json 文件。
 */
function localizeRouteTitles() {
  try {
    const routes = (globalThis as any).__uniRoutes
    if (!Array.isArray(routes)) return
    for (const r of routes) {
      if (!r || !r.meta || !r.meta.navigationBar) continue
      let p = String(r.path || '')
      if (p === '/' || p === '') p = 'pages/index/index'
      else if (r.alias && p === '/') p = String(r.alias).replace(/^\//, '')
      p = p.replace(/^\//, '')
      const k = PAGE_TITLE[p]
      if (k) r.meta.navigationBar.titleText = t(k)
    }
  } catch { /* 忽略 */ }
}

/** 把 pages.json 静态 tabBar / 路由标题都换成本地化文案；main.ts 挂载前也调一次，
 *  否则冷启动头几帧 tabBar 还是「对话/日程/档案/百科/设置」简体（复验 major）。 */
export function localizeStaticChrome() {
  localizeRouteTitles()
  try {
    const cfg = (globalThis as any).__uniConfig
    const list = cfg && cfg.tabBar && cfg.tabBar.list
    if (Array.isArray(list)) {
      list.forEach((it: any, i: number) => { if (it && TAB_KEYS[i]) it.text = t(TAB_KEYS[i]) })
    }
  } catch { /* 忽略 */ }
  syncTabBarDom()
}

/**
 * 已渲染的 tabBar 文字不会因改 `__uniConfig.tabBar.list[].text` 而自动刷新：
 * 它的响应式数组包的是原对象（Vue3 浅层改写原对象不触发重渲染），
 * 且这台 WebView 上 `uni.setTabBarItem` 不存在（实测 typeof undefined，applyChrome 里静默跳过）。
 * 所以直接把已渲染的 `.uni-tabbar__label` 同步成配置里的文字。
 * 之后组件若重渲染会从同一份 list 读到新文字，不会被改回去（已实测）。
 */
function syncTabBarDom() {
  try {
    if (typeof document === 'undefined') return
    const cfg = (globalThis as any).__uniConfig
    const list = cfg && cfg.tabBar && cfg.tabBar.list
    if (!Array.isArray(list) || !list.length) return
    const nodes: any = document.querySelectorAll('.uni-tabbar__label')
    if (!nodes || !nodes.length) return
    list.forEach((it: any, i: number) => {
      const el: any = nodes[i]
      if (el && it && it.text && el.textContent !== it.text) el.textContent = it.text
    })
  } catch { /* 忽略 */ }
}

/**
 * 把当前可见页面的页头标题文字直接改掉（H5 兜底，只在 applyChrome 里调）。
 *
 * 为什么不用 uni.setNavigationBarTitle 就够：H5 下它只改 pageMeta.titleText，
 * 已挂载页面的页头组件不跟着重渲染 —— 实测在设置页切繁體中文后，正文/tabBar 全变了，
 * 页头还写着简体「设置」，等 3 秒不变；切到别的 tab 再回来才变「設定」（UX 走查 #5）。
 * 同 syncTabBarDom 的思路：DOM 里可见的那份文字自己同步一遍。
 */
function syncNavTitleDom(title: string) {
  try {
    if (typeof document === 'undefined' || !title) return
    const els = document.querySelectorAll('.uni-page-head__title')
    els.forEach((el: any) => {
      // tab 页都常驻 DOM：只改正在显示的那一页（隐藏页面 offsetParent 为 null）
      if (el && el.offsetParent !== null && el.textContent !== title) el.textContent = title
    })
  } catch { /* 忽略 */ }
}

export function applyChrome(route?: string) {
  localizeStaticChrome()
  const path = (route || currentRoute()).replace(/^\//, '')
  const key = PAGE_TITLE[path]
  if (key) {
    const title = t(key)
    try {
      const r = uni.setNavigationBarTitle({ title }) as any
      // H5/App 端这些 uni API 返回 Promise；try/catch 接不住异步拒绝
      if (r && typeof r.catch === 'function') r.catch(() => {})
    } catch {
      /* 页面还没挂载，下一次 onShow 会再来 */
    }
    // 页头 DOM 兜底（见 syncNavTitleDom）+ 浏览器标签标题（document.title 原来不随路由变）
    syncNavTitleDom(title)
    try { if (typeof document !== 'undefined') document.title = title } catch { /* 忽略 */ }
  }
  TAB_KEYS.forEach((k, i) => {
    try {
      const r = (uni as any).setTabBarItem({ index: i, text: t(k) })
      /* 非 tab 页、或页面隐藏了原生 tabBar（对话页会 hideTabBar），
         uni 会 reject「setTabBarItem:fail not TabBar page」。
         原来只有 try/catch，接不住 Promise，启动时会冒 5 个 unhandledrejection。 */
      if (r && typeof r.catch === 'function') r.catch(() => {})
    } catch {
      /* 同步失败也吞掉：切语言时某个页面可能正在卸载 */
    }
  })
}

/** 改语言：写存储 + 同步 uni 自身文案 + 刷框架文字 */
export function setLocale(id: LocaleId) {
  ;(i18n.global as any).locale.value = id
  // 和 savedLocale 对称：裸 localStorage 为主，uni 再写一次兜底。
  // 备份 snapshot（backup.ts 扫 cat_ 前缀）才会带到这台机器上。
  try {
    ;(globalThis as any).localStorage?.setItem(STORE_KEY, id)
  } catch { /* 隐私模式 */ }
  try {
    uni.setStorageSync(STORE_KEY, id)
  } catch {
    /* 隐私模式，下次启动会重新猜 */
  }
  // 让 uni 内置组件（如 picker、showModal 的按钮）也换语言。
  // H5 端没有这个 API，包在 try 里。
  try {
    ;(uni as any).setLocale?.(id)
  } catch {
    /* 忽略 */
  }
  applyChrome()
}

export default i18n
