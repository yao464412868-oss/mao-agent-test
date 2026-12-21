import { t } from '../locale'
import {
  hasNativeReminder, reminderPermission, requestReminderPermission,
  scheduleNativeReminder, cancelNativeReminder, syncNativeReminders,
} from './native-reminder'
import { activePetId, listPets } from './store'
import { syncHeartbeat } from './heartbeat'

/**
 * reminder-scheduler.ts —— 本地提醒调度封装（P0）
 *
 * 设计依据：方案文档 2B.3 / 2B.6 / 2B.9。
 * 存储 key 与 profile.vue 完全一致：cat_reminders_v1。
 *
 * 插件 hans-local-notify（DCloud UTS）本机未安装，切勿安装（会导致编译失败）。
 * 本模块用 uni.requireNativePlugin 动态探测：
 *   插件存在 → 走插件精确调度；
 *   插件不存在 → 降级 uni.showLocalNotification（H5 无效果但不报错）；
 *   再不行 → console.warn + 页面内提醒（index.vue 的到点检测）
 * 全程 try-catch，任何一环失败都不抛错、不影响编译和主流程。
 */

export type ReminderCategory = 'medicine' | 'deworm' | 'bath' | 'visit' | 'urgent' | 'checkup' | 'vaccine' | 'watch' | 'other';

export type Reminder = {
  id: string;
  title: string;
  originalText: string;
  timeText: string;
  remindAt: number;
  createdAt: number;
  status: 'pending' | 'fired' | 'done' | 'snoozed' | 'cancelled';
  repeat: 'none' | 'daily' | 'weekly';
  /**
   * 重复间隔（天）。1/2/7/14/30 → 每天 / 隔天 / 每周 / 每两周 / 每月。
   *
   * 为什么不是再加一个 repeat 枚举值：repeat 的语义是"要不要重复"，步长是另一维。
   * 加 'monthly' 会波及所有 `r.repeat === 'daily'` 的判断点（标签、续排、编辑面板），
   * 用可选字段则老数据一个字节都不用改。
   */
  intervalDays?: number;
  notifyId?: string;
  /** 分类：用药 / 驱虫 / 洗澡 / 复诊 / 其它（档案页新增待办时写入） */
  category?: ReminderCategory;
  /** 重要标记：列表置顶并强调，提醒语气更郑重 */
  important?: boolean;
  /** 提前提醒分钟数，0 或省略表示到点才提醒 */
  advance?: number;

  /* ===== 阶段 1 追加：全部可选，向后兼容老数据 ===== */
  /** 来源：对话抽取 / 百科记一笔 / 手填 / 医嘱卡片 */
  source?: 'chat' | 'wiki' | 'manual' | 'rx';
  /** 百科词条 id，用于回看依据 */
  entryId?: string;
  /** 医嘱卡片 id，删卡片时级联取消 */
  rxId?: string;
  /** 多猫：属于哪只猫 */
  petId?: string;
  /** 清单型待办的子项 */
  items?: string[];
  /**
   * 一天内的多个钟点（HH:mm），如 ["09:00","21:00"]。
   * 有它时 `remindAt` 只代表"下一次"，实际排程按 times 展开成多条一次性闹钟
   * （原生只支持单次闹钟，展开后开机重排也能全排上）。
   */
  times?: string[];
  /** 每天几次（times 的冗余，便于显示"一天 2 次"） */
  perDay?: number;
  /**
   * 重复型提醒的截止时间戳：过了这个点就不再算待办。
   * 医嘱「吃 7 天药」就靠这个收尾 —— 没有它，daily 会一直响到用户手动删。
   * 不写 = 长期重复（自己定的每日提醒）。
   */
  until?: number;
};

/**
 * 旧数据规范化：补默认值但不放宽 canonical 类型。
 * 所有读取入口都过这一层，写入口保持单一（saveReminders）。
 */
export function normalizeReminder(r: Reminder): Reminder {
  return {
    ...r,
    originalText: r.originalText || r.title || '',
    timeText: r.timeText || '',
    createdAt: typeof r.createdAt === 'number' ? r.createdAt : 0,
    perDay: typeof r.perDay === 'number' ? r.perDay : (Array.isArray(r.times) && r.times.length ? r.times.length : 1),
    status: r.status || 'pending',
    repeat: r.repeat || 'none',
    intervalDays: typeof r.intervalDays === 'number' && r.intervalDays > 1 ? r.intervalDays : undefined,
    category: r.category || 'other',
    important: !!r.important,
    advance: typeof r.advance === 'number' ? r.advance : 0,
    until: typeof r.until === 'number' && r.until > 0 ? r.until : undefined
  };
}

/** 待办口径：只有 pending / snoozed 算待办；fired / done / cancelled 都不算 */
export function isPendingReminder(r: Reminder): boolean {
  return r.status === 'pending' || r.status === 'snoozed';
}

/** 疗程结束：daily 提醒越过 until 之后就不再算待办，也不必再弹 */
export function isExpiredReminder(r: Reminder, now = Date.now()): boolean {
  return typeof r.until === 'number' && r.until > 0 && now > r.until;
}

/** 列表/到点检测统一口径：算待办且没结束疗程 */
export function isLiveReminder(r: Reminder, now = Date.now()): boolean {
  return isPendingReminder(r) && !isExpiredReminder(r, now);
}

const STORAGE_KEY = 'cat_reminders_v1';
const PENDING_KEY = 'cat_pending_reminder';
const PLUGIN_ID = 'hans-local-notify';

/* ==================== 本地存储 ==================== */

function store(): any {
  try {
    return (globalThis as any).localStorage || null;
  } catch {
    return null;
  }
}

/**
 * 提醒的存储：统一到 v2 分域 cat_reminders_v2（{v:2, byPet:{...}}）。
 *
 * 原来 loadReminders 读的是 v1 平铺数组，而多猫迁移早把数据搬进了 v2 —— 结果
 * v2 那份没有任何代码读，成了冻结的死数据；真正生效的仍是 v1 + 每条记录的
 * petId 过滤。两个 key 并存，删猫时 purgePetScoped 只清 v2，v1 里的提醒清不掉。
 *
 * 现在全部收敛到 v2：
 *   - loadReminders 读全部 byPet 合并（不能只读当前猫：syncNative / rollRepeats
 *     和所有 saveReminders 调用点都依赖"全量"这个口径）
 *   - saveReminders 按 petId 分组写回
 *   - 删猫由 store.ts 的 purgePetScoped 清 v2 的 byPet[id]，自动生效
 */
const V2_KEY = 'cat_reminders_v2'
const MIGRATED_KEY = 'cat_reminders_v2_migrated'

type ReminderScope = { v: 2; byPet: Record<string, Reminder[]> }

function readV2(s: any): ReminderScope | null {
  if (!s) return null
  try {
    const raw = s.getItem(V2_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (parsed && parsed.v === 2 && parsed.byPet && typeof parsed.byPet === 'object') return parsed
  } catch { /* 损坏按不存在处理 */ }
  return null
}

/** 把全部 byPet 合并成一个数组 —— 保持和旧版 v1 平铺数组完全一致的口径 */
function allFromScope(scope: ReminderScope | null): Reminder[] {
  if (!scope) return []
  const all: Reminder[] = []
  for (const pid of Object.keys(scope.byPet)) {
    const list = scope.byPet[pid]
    if (!Array.isArray(list)) continue
    for (const r of list) {
      // 老记录可能没有 petId，用所属分组的 key 补上（否则切猫过滤会丢）
      all.push(normalizeReminder(r.petId ? r : { ...r, petId: pid } as Reminder))
    }
  }
  return dedupe(all)
}

/**
 * 一次性搬迁：v1 → v2。
 *
 * 目前没有老用户、全是测试数据，所以搬完直接删 v1，不留两份并存。
 * 有 petId 的按 petId 分组；没 petId 的归到当前猫（迁移期的 legacy 记录）。
 */
function migrateV1Once(s: any): void {
  if (!s || s.getItem(MIGRATED_KEY)) return
  let old: Reminder[] = []
  try {
    const raw = s.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) old = parsed as Reminder[]
    }
  } catch { /* 读坏就当没有 */ }

  const scope = readV2(s) || { v: 2, byPet: {} as Record<string, Reminder[]> }
  const fallback = activePetId() || 'legacy'

  // 先把现有 v2 按 id 铺平，再用 v1 覆盖同 id 的项。
  // 为什么不是直接 push：测试设备上 v2 是迁移时的旧快照、v1 是后来一直在写的那份，
  // 同 id 两条并存时前端 find 取到旧的，用户看到的是回档数据。v1 才是"实际生效"
  // 的那份（createdAt 也更新），必须让它胜出。
  const byId = new Map<string, Reminder>()
  for (const pid of Object.keys(scope.byPet)) {
    for (const r of (scope.byPet[pid] || [])) if (r && r.id) byId.set(r.id, r)
  }
  for (const r of old) if (r && r.id) byId.set(r.id, r)

  const grouped: Record<string, Reminder[]> = {}
  for (const r of byId.values()) {
    const pid = r.petId || fallback
    if (!grouped[pid]) grouped[pid] = []
    grouped[pid].push(r)
  }
  scope.byPet = grouped
  try {
    s.setItem(V2_KEY, JSON.stringify(scope))
    s.removeItem(STORAGE_KEY)      // 不留第二份，避免以后又读错源
    s.setItem(MIGRATED_KEY, '1')
    if (old.length) console.warn('[reminder] 已把 ' + old.length + ' 条提醒从 v1 搬到 v2')
  } catch (e) {
    console.warn('[reminder] v1→v2 搬迁失败，本轮仍用 v1 读', e)
  }
}

/** 分组写回 v2。传进来的 list 是全量，按每条的 petId 归位。 */
function writeV2(s: any, list: Reminder[]): void {
  const scope = readV2(s) || { v: 2, byPet: {} as Record<string, Reminder[]> }
  scope.byPet = {}
  const fallback = activePetId() || 'legacy'
  for (const r of list) {
    const pid = r.petId || fallback
    if (!scope.byPet[pid]) scope.byPet[pid] = []
    scope.byPet[pid].push(r)
  }
  s.setItem(V2_KEY, JSON.stringify(scope))
}

export function loadReminders(): Reminder[] {
  try {
    const s = store();
    migrateV1Once(s)
    // 每次读都自愈：v1 只要还有残留（标记键被清掉、备份恢复带回来等），
    // 就并进 v2 并按 id 去重。避免"标记没写成功 → 两份长期并存 → 读到旧快照"。
    sweepV1Residue(s)
    sweepOrphans(s)
    const scope = readV2(s)
    if (scope) return allFromScope(scope)
    // 兜底：还能从 v1 平铺读到，不让用户数据凭空消失
    if (s) {
      const raw = s.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        // v1 平铺里可能没有 petId：补成当前猫，否则切猫的严格过滤会把它藏起来
        if (Array.isArray(parsed)) {
          const pid = activePetId() || 'legacy'
          return dedupe(parsed as Reminder[]).map(r => normalizeReminder({ ...r, petId: r.petId || pid } as Reminder))
        }
      }
    }
  } catch (e) {
    console.warn('[reminder] 读取提醒失败，按空列表处理', e);
  }
  return [];
}

/**
 * 孤儿清扫：v2 里可能留着已经删掉的猫的提醒（老 bug：提醒在 v1、删猫只清 v2）。
 * 这些条目永远看不到，只会占地方。每次 load 跑一次，成本就是遍历几个 key。
 */
function sweepOrphans(s: any): void {
  if (!s) return
  const scope = readV2(s)
  if (!scope) return
  const validIds = new Set(listPets().map(p => p.id))
  if (!validIds.size) return          // 索引没初始化，不动
  let changed = false
  for (const pid of Object.keys(scope.byPet)) {
    if (!validIds.has(pid)) {
      delete scope.byPet[pid]
      changed = true
    }
  }
  if (changed) {
    try { s.setItem(V2_KEY, JSON.stringify(scope)) } catch { /* 下次再扫 */ }
  }
}

/** 同一 id 只留一条，靠后的覆盖靠前的（v1 在最后并进来，所以 v1 胜出） */
function dedupe(list: Reminder[]): Reminder[] {
  const m = new Map<string, Reminder>()
  for (const r of list) if (r && r.id) m.set(r.id, r)
  return [...m.values()]
}

/**
 * v1 残留清扫：只要 v1 还有内容，就并进 v2 并删除 v1。
 * 和 migrateV1Once 的区别：这个不看标记键，每次 load 都跑，用来兜住标记丢失的情况。
 */
function sweepV1Residue(s: any): void {
  if (!s) return
  let old: Reminder[] = []
  try {
    const raw = s.getItem(STORAGE_KEY)
    if (!raw) return
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed) || !parsed.length) return
    old = parsed as Reminder[]
  } catch { return }

  const scope = readV2(s) || { v: 2, byPet: {} as Record<string, Reminder[]> }
  // 先把所有 byPet 按 id 铺平（v1 覆盖 v2 的同 id）
  const byId = new Map<string, Reminder>()
  for (const pid of Object.keys(scope.byPet)) {
    for (const r of (scope.byPet[pid] || [])) if (r && r.id) byId.set(r.id, r)
  }
  for (const r of old) if (r && r.id) byId.set(r.id, r)   // v1 胜出

  // 清孤儿：宠物列表里已经没有的猫，它的提醒永远看不到，留着只是垃圾。
  // 这是老 bug 的残留（提醒在 v1、删猫只清了 v2），切到 v2 后正好一起扫掉。
  // listPets() 为空说明索引还没初始化，这时不清，避免误伤。
  const validIds = new Set(listPets().map(p => p.id))
  const fallback = activePetId() || 'legacy'
  const grouped: Record<string, Reminder[]> = {}
  for (const r of byId.values()) {
    const pid = r.petId || fallback
    if (validIds.size && !validIds.has(pid)) continue
    if (!grouped[pid]) grouped[pid] = []
    grouped[pid].push(r)
  }
  try {
    s.setItem(V2_KEY, JSON.stringify({ v: 2, byPet: grouped }))
    s.removeItem(STORAGE_KEY)
    s.setItem(MIGRATED_KEY, '1')
    console.warn('[reminder] 清扫 v1 残留 ' + old.length + ' 条 → v2')
  } catch { /* 失败下次再扫 */ }
}

export function saveReminders(list: Reminder[]): void {
  try {
    const s = store();
    if (s) {
      migrateV1Once(s)
      writeV2(s, list)
    }
  } catch (e) {
    console.warn('[reminder] 保存提醒失败（隐私模式？）', e);
  }
  // 落盘后立刻与原生闹钟对账：这是"新增/删除/完成一条"的唯一收口，
  // 放在这里就不会漏（放在 5 个调用点早晚会漏一个，漏了就留幽灵闹钟）。
  try { syncNative() } catch { /* 忽略 */ }
}

/**
 * 一条重复提醒的下一个时刻（列表滚动 / 点 ✓ 标记完成共用同一套，别再各写一份）。
 *
 * 多钟点（09:00 / 21:00）：按本地钟点表取「下一个还没到的钟点」—— 上午把早顿核销，
 * 下一顿是今天 21:00，而不是跳过它直接给明天 09:00（iOS 复验：「标记完成」跳过当天晚顿）。
 * 其余按 intervalDays（没有就 daily=1 天 / weekly=7 天）往后加。
 */
export function nextRepeatAt(
  r: Pick<Reminder, 'repeat' | 'intervalDays' | 'times' | 'remindAt'>,
  now = Date.now()
): number {
  if (Array.isArray(r.times) && r.times.length && !(r.intervalDays && r.intervalDays > 1)) {
    return nextTimeFrom(r.times, now)
  }
  /* 步长按 intervalDays：驱虫「每月一次」原来被当成每天，滚一次就推进一天，
     于是天天弹。没有 intervalDays 的老数据仍然是 1 / 7 天，行为不变。 */
  const days = (r.intervalDays && r.intervalDays > 0)
    ? r.intervalDays
    : (r.repeat === 'daily' ? 1 : 7)
  const step = days * 86400000
  let next = (r.remindAt || now) + step
  // 上限 500 次：一年多没打开也不会在这里转圈，脏数据更不会死循环
  let guard = 0
  while (next <= now && guard++ < 500) next += step
  return next
}

/**
 * 重复提醒：把已经过去的项滚到下一个周期。
 *
 * 为什么需要这个函数：`repeat` 字段原来只被存下来、只被显示成一个小标签，
 * **从来没有被用来重排**。用户设「每天 8:00 喂药」，响过一次之后这条就永远
 * 停在过去，第二天、第三天都不会再响 —— 这种"看起来有、实际没有"的功能
 * 比干脆不提供更伤，用户只会认为提醒坏了。
 *
 * 在冷启动和回前台各跑一次：用户点没点「完成」都能续上。
 */
export function rollRepeats(now = Date.now()): number {
  const list = loadReminders()
  let n = 0
  for (const r of list) {
    if (!r.repeat || r.repeat === 'none') continue
    if (r.status === 'done') continue
    if (!r.remindAt || r.remindAt > now) continue
    const next = nextRepeatAt(r, now)
    if (next <= now) continue
    r.remindAt = next
    r.timeText = formatAt(next)
    n++
  }
  if (n) saveReminders(list)   // 内部会顺带 syncNative，新时间立刻排进系统闹钟
  return n
}

/** 列表里的时间文案：固定「M月D日 HH:mm」，不用"今天/明天"（跨天后就不对了） */
export function formatAt(ts: number): string {
  const d = new Date(ts)
  const p = (x: number) => (x < 10 ? '0' + x : String(x))
  return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + p(d.getHours()) + ':' + p(d.getMinutes())
}

/* ==================== 插件探测（安全，不 import） ==================== */

let plugin: any = null;
let pluginTried = false;

function getPlugin(): any {
  if (pluginTried) return plugin;
  pluginTried = true;
  try {
    const uniAny: any = uni;
    if (typeof uniAny.requireNativePlugin === 'function') {
      plugin = uniAny.requireNativePlugin(PLUGIN_ID) || null;
    }
  } catch (e) {
    // 插件未安装时 requireNativePlugin 可能抛错或返回 null，这里全部吞掉
    console.warn('[reminder] 本地通知插件未安装，启用降级方案', e);
    plugin = null;
  }
  return plugin;
}

function pickFn(p: any, names: string[]): ((...args: any[]) => any) | null {
  for (const name of names) {
    if (p && typeof p[name] === 'function') return p[name].bind(p);
  }
  return null;
}

/** 猫味通知文案：只用标题，不放任何对话原文（方案 2B.6 / 2B.10） */
function buildNoticeText(r: Reminder): string {
  return t('notify.n01', [r.title])
}

/* ==================== 调度 / 取消 ==================== */

export async function scheduleReminder(r: Reminder): Promise<string> {
  const notifyId = r.notifyId || ('n_' + Date.now() + '_' + Math.floor(Math.random() * 10000));
  const delaySec = Math.max(0, Math.ceil((r.remindAt - Date.now()) / 1000));
  const payload = { reminderId: r.id, title: r.title };
  const p = getPlugin();

  // 0) 壳里的原生闹钟（AlarmManager + 通知）—— 唯一能在锁屏/后台响的路径。
  //    插件和 uni API 在 H5 都是空转，所以这条必须排在最前。
  if (hasNativeReminder()) {
    try {
      const res = scheduleNativeReminder(r.id, '🐈 ' + r.title, buildNoticeText(r), r.remindAt);
      if (res === 'ok') {
        r.notifyId = r.notifyId || String(r.id);
        return r.notifyId;
      }
      if (res === 'noPermission') {
        // 没给通知权限：先问一次（Android 13+ 才会真弹框），本轮仍返回 id，
        // 让业务侧照常记"已安排"，但 UI 会提示去开权限
        requestReminderPermission();
        r.notifyId = r.notifyId || String(r.id);
        return r.notifyId;
      }
    } catch { /* 落到插件路径 */ }
  }

  // 1) 插件精确调度
  try {
    const schedule = pickFn(p, ['schedule', 'add', 'set', 'scheduleNotification']);
    if (schedule) {
      const res = await schedule({
        id: notifyId,
        at: r.remindAt,
        delay: delaySec,
        title: '🐈 ' + r.title,
        content: buildNoticeText(r),
        payload
      });
      const realId = (res && (res.id || res.notifyId)) || notifyId;
      r.notifyId = String(realId);
      return r.notifyId;
    }
  } catch (e) {
    console.warn('[reminder] 插件调度失败，降级到 uni.showLocalNotification', e);
  }

  // 2) uni-app 原生 API 降级（H5 端口无效果但不报错）
  try {
    const uniAny: any = uni;
    if (typeof uniAny.showLocalNotification === 'function') {
      uniAny.showLocalNotification({
        title: '🐈 ' + r.title,
        content: buildNoticeText(r),
        delay: delaySec,
        coverable: true
      });
      r.notifyId = notifyId;
      return notifyId;
    }
  } catch (e) {
    console.warn('[reminder] showLocalNotification 不可用，使用页面内提醒降级', e);
  }

  // 3) 最终降级：页面内到点检测（index.vue onLoad/onShow 扫描 cat_reminders_v1）
  console.warn('[reminder] 当前环境无系统通知能力，已启用页面内提醒：' + r.title);
  r.notifyId = notifyId;
  return notifyId;
}

export async function cancelReminder(notifyId: string): Promise<void> {
  if (!notifyId) return;
  if (hasNativeReminder()) {
    try { cancelNativeReminder(notifyId) } catch { /* 忽略 */ }
  }
  const p = getPlugin();

  // 1) 插件取消
  try {
    const cancel = pickFn(p, ['cancel', 'remove', 'clear', 'cancelNotification']);
    if (cancel) {
      await cancel(notifyId);
      return;
    }
  } catch (e) {
    console.warn('[reminder] 插件取消失败', e);
  }

  // 2) uni-app 原生 API 降级
  try {
    const uniAny: any = uni;
    if (typeof uniAny.clearLocalNotification === 'function') {
      uniAny.clearLocalNotification({ id: notifyId });
      return;
    }
  } catch (e) {
    console.warn('[reminder] clearLocalNotification 不可用', e);
  }

  // 3) 无插件时只需移除本地记录，不抛错
  console.warn('[reminder] 已移除本地调度记录（插件缺失，降级）：' + notifyId);
}

export async function getReadiness(): Promise<{ canScheduleExact: boolean; hints: string[] }> {
  const p = getPlugin();
  if (p) {
    try {
      const readiness = pickFn(p, ['getReadiness']);
      if (readiness) {
        const res = await readiness();
        return {
          canScheduleExact: !!(res && res.canScheduleExact),
          hints: Array.isArray(res && res.hints) ? res.hints.map(String) : []
        };
      }
    } catch (e) {
      console.warn('[reminder] getReadiness 调用失败', e);
    }
  }
  return {
    canScheduleExact: false,
    hints: ['本地通知插件未安装，已启用页面内提醒降级（记录照常本地保存）']
  };
}

/* ==================== 通知点击回调 ==================== */

let clickHandler: ((payload: { reminderId: string }) => void) | null = null;

function normalizeId(payload: any): string {
  if (!payload) return '';
  if (typeof payload === 'string') return payload;
  return String(payload.reminderId || payload.id || payload.reminderID || '');
}

/** 供 App.vue 全局注册：点击通知 → 把 reminderId 写入 cat_pending_reminder 并进对话页 */
export function onNotificationClick(handler: (payload: { reminderId: string }) => void): void {
  clickHandler = handler;
  const p = getPlugin();
  try {
    const onClick = pickFn(p, ['onNotificationClick', 'onClick', 'addClickListener']);
    if (onClick) {
      onClick((payload: any) => {
        const reminderId = normalizeId(payload);
        if (reminderId) handler({ reminderId });
      });
    }
  } catch (e) {
    console.warn('[reminder] 注册通知点击回调失败（插件缺失？）', e);
  }
}

/** 兼容外部（如 plus.push / 原生回调）转发通知 payload */
export function handleNotificationPayload(payload: any): void {
  try {
    const reminderId = normalizeId(payload);
    if (reminderId && clickHandler) clickHandler({ reminderId });
  } catch (e) {
    console.warn('[reminder] 转发通知 payload 失败', e);
  }
}

/**
 * 降级：页面内模拟触发。
 * 扫描 cat_reminders_v1 中 pending 且到点的提醒，把第一条 id 写入
 * cat_pending_reminder，供 index.vue 的 onLoad/onShow 消费并弹猫味气泡。
 */
export function fireReminderInteractive(): void {
  try {
    const now = Date.now();
    const due = loadReminders().find(r =>
      r && r.status === 'pending' &&
      typeof r.remindAt === 'number' && r.remindAt > 0 && r.remindAt <= now
    );
    if (!due) return;
    const s = store();
    if (s) s.setItem(PENDING_KEY, due.id);
    console.warn('[reminder] 页面内模拟到点提醒：' + due.title);
  } catch (e) {
    console.warn('[reminder] 页面内模拟触发失败', e);
  }
}

/** 供 index.vue 读取并消费一次性通知 id（读后即删，避免重复弹气泡） */
export function consumePendingReminderId(): string | null {
  try {
    const s = store();
    if (!s) return null;
    const id = s.getItem(PENDING_KEY);
    if (id) {
      s.removeItem(PENDING_KEY);
      return id;
    }
  } catch (e) {
    console.warn('[reminder] 读取待处理提醒失败', e);
  }
  return null;
}

/**
 * 全量对账：把当前所有「未到期且未完成」的提醒推给原生侧。
 *
 * 什么时候调：App 启动、增删提醒、完成一条之后。
 * 为什么全量：增量漏一条就会留下幽灵闹钟（到点弹出已删的提醒）。
 */
/** 找不到就返回 now + 1 天，调用方会据此跳过（不会排一个过去的闹钟） */
function nextTimeFrom(times: string[], now: number): number {
  const pts = times.map(t => {
    const [h, m] = t.split(':').map(Number)
    return { h: h || 0, m: m || 0 }
  }).sort((a, b) => a.h - b.h || a.m - b.m)
  const base = new Date(now)
  for (let d = 0; d < 8; d++) {
    for (const t of pts) {
      const at = new Date(base)
      at.setDate(at.getDate() + d)
      at.setHours(t.h, t.m, 0, 0)
      if (at.getTime() > now) return at.getTime()
    }
  }
  return now + 86400000
}

function ymdhm(ts: number): string {
  const d = new Date(ts)
  const p = (n: number) => String(n).padStart(2, '0')
  return '' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + p(d.getHours()) + p(d.getMinutes())
}

/** 向后展开多少天。7 天足够覆盖"一周没打开 App"的常见情况；开一次就再续 7 天 */
const NATIVE_WINDOW_DAYS = 7

/**
 * 全量对账：把当前所有「未到期且未完成」的提醒推给原生侧。
 *
 * 多钟点（times）的提醒会**按 7 天窗口展开成多条一次性闹钟**：
 * 原生只支持单次 AlarmManager，而 App 不打开时我们没法续排 ——
 * 展开后连"一周没打开"也照样响，开机重排时也能拿到全量（SharedPreferences 副本）。
 */
export function syncNative(now = Date.now()): number {
  if (!hasNativeReminder()) return 0
  try {
    const out: Array<{ id: string; title: string; content: string; at: number; kind?: string }> = []
    const horizon = now + NATIVE_WINDOW_DAYS * 86400000
    for (const r of loadReminders()) {
      if (!r || r.status === 'done') continue
      /* 间隔 ≥2 天（隔天/每周/每两周/每月）：只排"下一个未到期的那一次"。
         7 天窗口对它们没有意义 —— 30 天一次的药在窗口里最多命中一次，
         按窗口逐天展开反而会把它铺成每天。 */
      if (r.intervalDays && r.intervalDays > 1) {
        const step = r.intervalDays * 86400000
        let ts = r.remindAt || 0
        if (!ts) continue
        let guard = 0
        while (ts <= now && guard++ < 500) ts += step
        if (r.until && ts > r.until) continue
        out.push({ id: r.id + '@' + ymdhm(ts), title: '🐈 ' + r.title, content: buildNoticeText(r), at: ts })
        continue
      }
      if (!Array.isArray(r.times) || !r.times.length) {
        if (!r.remindAt || r.remindAt <= now) continue
        out.push({ id: r.id, title: '🐈 ' + r.title, content: buildNoticeText(r), at: r.remindAt })
        continue
      }
      const pts = r.times.map(t => {
        const [h, m] = t.split(':').map(Number)
        return { h: h || 0, m: m || 0 }
      })
      for (let d = 0; d < NATIVE_WINDOW_DAYS; d++) {
        for (const t of pts) {
          const at = new Date(now)
          at.setDate(at.getDate() + d)
          at.setHours(t.h, t.m, 0, 0)
          const ts = at.getTime()
          if (ts <= now || ts > horizon) continue
          if (r.until && ts > r.until) continue
          // 稳定 id：条目 + 日期钟点。同一时刻不同条目不会互相覆盖（旧实现用 hashCode 会撞）
          out.push({ id: r.id + '@' + ymdhm(ts), title: '🐈 ' + r.title, content: buildNoticeText(r), at: ts })
        }
      }
    }
    // 系统通知心跳（独立命名空间 h_，但并入同一个全量对账列表：
    // sync 按整份列表对账，心跳必须在这里出现，否则会被当成"不在名单里"清掉）
    try {
      for (const h of syncHeartbeat(now)) out.push({ id: h.id, title: h.title, content: h.content, at: h.at, kind: 'heartbeat' })
    } catch { /* 心跳失败不影响提醒本身 */ }
    syncNativeReminders(out)
    return out.length
  } catch {
    return 0
  }
}
