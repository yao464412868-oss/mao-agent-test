<template>
  <view v-if="visible" class="dl-mask" :class="{ on: shown }" @tap="onMaskTap" @touchmove.stop.prevent>
    <view class="dl-card" :class="{ on: shown }" @tap.stop>
      <text v-if="en" class="dl-en">{{ en }}</text>
      <text class="dl-title">{{ title }}</text>
      <text v-if="content" class="dl-body">{{ content }}</text>

      <!-- 不自动聚焦：focus 弹起的键盘会把卡片下半截和按钮顶出可视区，
           而且挡住的正好是"改好了"。让用户先看见当前值，再自己点进去改。 -->
      <view v-if="mode === 'prompt'" class="dl-field">
        <text v-if="prefix" class="dl-prefix">{{ prefix }}</text>
        <input
          v-model="inputVal"
          class="dl-input"
          :class="{ 'has-prefix': prefix }"
          :placeholder="placeholder"
          :maxlength="maxlength"
          confirm-type="done"
          @confirm="onOk"
        />
      </view>
      <!-- 常驻说明：placeholder 一输入就消失，不能拿它承载必要信息 -->
      <text v-if="hint" class="dl-hint">{{ hint }}</text>

      <!-- 危险操作（删除/清空）：安全项「取消」占主位（实心），确认删除降为描边红字。
           原来「删掉」是实心主按钮，视觉上在诱导点高危项（UX 走查 #4）。 -->
      <view class="dl-acts">
        <view class="dl-btn" :class="danger ? 'safe' : 'ghost'" @tap="onCancel"><text>{{ cancelText }}</text></view>
        <view class="dl-btn" :class="danger ? 'danger' : 'primary'" @tap="onOk"><text>{{ confirmText }}</text></view>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * 自绘确认框（替代 uni.showModal）
 *
 * 为什么不用 showModal：H5 下它渲染成系统白底弹窗 + 系统蓝按钮，
 * 在米纸 + 衬线 + 锈红这套界面里像贴上去的。而且正文会被系统样式压得
 * 行距紧凑，像一段法律免责声明，不像在跟你说话。
 *
 * 两种用法：
 *   await dlg.ask({ title, content, confirmText, cancelText })  → boolean
 *   await dlg.prompt({ title, value, placeholder })             → string | null
 */
import { ref, nextTick } from 'vue'

const visible = ref(false)
const shown = ref(false)
const mode = ref<'ask' | 'prompt'>('ask')
const en = ref('')
const title = ref('')
const content = ref('')
const confirmText = ref('确定')
const cancelText = ref('取消')
const placeholder = ref('')
const maxlength = ref(40)
const inputVal = ref('')
/** 输入框左侧固定前缀（如 ¥）。非空时输入框变右侧圆角 */
const prefix = ref('')
/** 输入框下方常驻说明（如"从 12 月起生效"） */
const hint = ref('')
/** 危险操作确认（删除/清空）：把视觉主位留给「取消」，确认项降为描边红字 */
const danger = ref(false)
/** 锁定弹窗：点遮罩不关闭（只能点按钮；用于首次说明卡与相机保存保护，防松手/连滑误触） */
const locked = ref(false)

let resolveFn: ((v: any) => void) | null = null

function settle(v: any) {
  const r = resolveFn
  resolveFn = null
  // 先收起动画再置 false，避免"啪"地消失
  shown.value = false
  setTimeout(() => { visible.value = false }, 180)
  if (r) r(v)
}

function ask(opts: {
  title: string
  content?: string
  en?: string
  confirmText?: string
  cancelText?: string
  danger?: boolean
  locked?: boolean
}) {
  mode.value = 'ask'
  danger.value = !!opts.danger
  locked.value = !!opts.locked
  en.value = opts.en || ''
  title.value = opts.title
  content.value = opts.content || ''
  confirmText.value = opts.confirmText || '确定'
  cancelText.value = opts.cancelText || '取消'
  visible.value = true
  nextTick(() => { setTimeout(() => { shown.value = true }, 16) })
  return new Promise<boolean>(resolve => { resolveFn = resolve })
}

function prompt(opts: {
  title: string
  value?: string
  placeholder?: string
  en?: string
  confirmText?: string
  cancelText?: string
  maxlength?: number
  prefix?: string
  hint?: string
}) {
  mode.value = 'prompt'
  locked.value = false
  en.value = opts.en || ''
  title.value = opts.title
  content.value = ''
  inputVal.value = opts.value || ''
  placeholder.value = opts.placeholder || ''
  prefix.value = opts.prefix || ''
  hint.value = opts.hint || ''
  confirmText.value = opts.confirmText || '保存'
  cancelText.value = opts.cancelText || '取消'
  maxlength.value = opts.maxlength || 40
  visible.value = true
  nextTick(() => { setTimeout(() => { shown.value = true }, 16) })
  return new Promise<string | null>(resolve => {
    resolveFn = (ok: boolean) => resolve(ok ? inputVal.value : null)
  })
}

function onOk() { settle(true) }
function onCancel() { settle(false) }
/** 点遮罩：输入框（prompt）里有字时不当成取消 —— 手滑点歪就丢刚打的字太亏 */
function onMaskTap() {
  if (locked.value) return
  if (mode.value === 'prompt' && inputVal.value.trim()) return
  onCancel()
}

defineExpose({ ask, prompt })
</script>

<style scoped>
.dl-mask {
  position: fixed;
  top: 0; left: 0; right: 0; bottom: 0;
  z-index: 10001;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 48rpx;
  box-sizing: border-box;
  background: rgba(20, 18, 16, 0);
  transition: background .2s ease;
}
.dl-mask.on { background: rgba(20, 18, 16, .42); }

.dl-card {
  width: 100%;
  max-height: 82vh;
  overflow-y: auto;
  max-width: 600rpx;
  padding: 36rpx 36rpx 28rpx;
  box-sizing: border-box;
  border-radius: 26rpx;
  background: var(--paper);
  border: 2rpx solid rgba(255, 255, 255, .6);
  box-shadow: 0 24rpx 70rpx rgba(20, 18, 16, .22), 0 2rpx 0 rgba(255, 255, 255, .5) inset;
  /* 起手低一点再上浮，比直接出现更像"递过来一张纸" */
  opacity: 0;
  transform: translateY(16rpx) scale(.985);
  transition: opacity .2s ease, transform .22s cubic-bezier(.2, .8, .3, 1);
}
.dl-card.on { opacity: 1; transform: translateY(0) scale(1); }

.dl-en {
  display: block;
  font: 600 max(19rpx, 11px)/1 var(--mono);
  letter-spacing: 3rpx;
  color: var(--rust);
}
.dl-title {
  display: block;
  margin-top: 12rpx;
  font: 700 34rpx/1.4 var(--serif);
  color: var(--ink);
}
.dl-body {
  display: block;
  margin-top: 14rpx;
  font: 400 max(25rpx, 11px)/1.78 var(--sans);
  color: rgba(33, 30, 26, .74);
  white-space: pre-wrap;
}

.dl-field {
  display: flex; align-items: center;
  margin-top: 22rpx;
  border-radius: 14rpx;
  border: 2rpx solid var(--line);
  background: rgba(255, 255, 255, .72);
  overflow: hidden;
}
.dl-prefix {
  flex: none;
  padding: 0 0 0 22rpx;
  font: 700 32rpx/1 var(--mono);
  color: var(--muted);
}
.dl-field .dl-input {
  flex: 1;
  margin-top: 0;
  border: none;
  background: transparent;
  min-width: 0;
}
.dl-hint {
  display: block;
  margin-top: 12rpx;
  font: 400 max(22rpx, 11px)/1.5 var(--sans);
  color: var(--faint);
}

.dl-input {
  width: 100%;
  min-height: 88rpx;
  margin-top: 22rpx;
  padding: 0 22rpx;
  box-sizing: border-box;
  border-radius: 14rpx;
  border: 2rpx solid var(--line);
  background: rgba(255, 255, 255, .72);
  font: 400 max(28rpx, 12px)/1.4 var(--sans);
  color: var(--ink);
  /* uni 的 input 会继承 text-align，不给 left 时内容看起来是居中的。
     注意要穿透到内部的 .uni-input-input —— 写在外层 uni-input 上无效（实测）。 */
  text-align: left;
}
.dl-input :deep(input) { text-align: left; }

.dl-acts {
  display: flex;
  gap: 16rpx;
  margin-top: 30rpx;
}
.dl-btn {
  box-sizing: border-box;
  flex: 1 1 0; min-width: 0; padding: 8rpx 12rpx; line-height: 1.15;
  min-height: 88rpx;
  border-radius: 999rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  font: 600 max(27rpx, 12px)/1 var(--serif);
  letter-spacing: 1rpx;
}
.dl-btn.ghost {
  flex: 1 1 0; min-width: 0;
  color: var(--muted);
  box-shadow: inset 0 0 0 2rpx var(--line);
  background: rgba(255, 255, 255, .5);
}
.dl-btn.primary,
.dl-btn.safe {
  color: var(--paper);
  background: var(--rust);
}
/* 危险确认：确认项降为描边红字，取消项（.safe）占主位 */
.dl-btn.danger {
  flex: 1 1 0; min-width: 0;
  color: var(--rust-deep);
  box-shadow: inset 0 0 0 2rpx rgba(169, 80, 47, .45);
  background: rgba(255, 255, 255, .5);
}
.dl-btn:active { opacity: .82; }
</style>
