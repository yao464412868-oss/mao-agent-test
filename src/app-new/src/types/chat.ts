/**
 * 聊天消息类型。
 *
 * 从 index.vue 里搬出来的：气泡菜单、金句卡这些被抽成 composable 后
 * 也要用同一个 Msg，而 composable 不能反过来 import 页面。
 * 放在 types/ 下是单向依赖：页面和 composable 都依赖它，它不依赖任何人。
 */
export type Msg = {
  id: number
  type: 'divider' | 'me' | 'cat'
  text?: string
  /** 去掉动作描写后、可以念出来的台词。没有动作时等于 text。 */
  speech?: string
  time?: string
  col?: number
  emo?: string
  voice?: boolean
  dur?: number
  reminderId?: string      // 到点提醒：关联的提醒 id
  actions?: boolean        // 到点提醒：是否显示操作胶囊
  memoryHint?: string      // 记忆锚点：这条台词引用了哪条记忆
  engine?: 'ai' | 'local'  // 回复引擎：真 AI / 本地预设（仅展示标记）
  speakerId?: string       // 群聊：哪只猫说的
  speakerName?: string     // 群聊：说话人名字（气泡署名用）
  speakerTone?: number     // 群聊：头像色标 0-7，区分不同猫
  entryId?: string         // 百科待办到点：点气泡可回词条核对
  wikiCite?: string        // 百科 2.0 直答：气泡尾部标来源（机构/词条）
  wikiCard?: string        // 百科 2.0 直答：点气泡回原词条的分诊卡
  fromCard?: boolean       // 医嘱卡片引用：气泡标注来源
  pending?: boolean        // 应声阶段：先出一句短的，模型回来替换掉
  degraded?: boolean       // 模型失败后由规则台词兜底的降级气泡（要可见标识）
  justUpdated?: boolean    // 应声气泡刚被真话替换：给一个淡入过渡，别硬切
  todoId?: string          // 本轮创建的提醒 id：气泡下方给「记错了？撤销」胶囊
  todoUndone?: boolean     // 已撤销该提醒
  rxAt?: number            // 医嘱引导：可「只记个提醒（不记剂量）」的时间戳
  rxTimeText?: string      // 医嘱引导：解析出的时间文案
  rxReminded?: boolean     // 已点过「只记个提醒」
}
