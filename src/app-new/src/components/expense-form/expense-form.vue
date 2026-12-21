<template>
  <view v-if="open" class="exp-mask" @tap="onMaskTap" role="dialog" aria-modal="true">
    <view
      class="exp-sheet" :class="{ dragging, receded: pickDateOpen }"
      :style="sheetStyle" @tap.stop
    >
      <!-- 明确的放弃入口。点遮罩只在"什么都没填"时才关 -->
      <text class="exp-close" @tap="onAbandon" role="button" :aria-label="$t('a11y.close')" aria-hidden="false">✕</text>
      <!-- 拖拽把手区：下滑关闭。只这段接手势，避免和内部滚动冲突 -->
      <view
        class="exp-drag"
        @touchstart="onDragStart" @touchmove.stop="onDragMove"
        @touchend="onDragEnd" @touchcancel="onDragEnd"
      >
        <view class="grab" aria-hidden="true"></view>
        <text class="exp-en">{{ $t('eyebrow.cost') }}</text>
        <text class="exp-title">{{ titleText }}</text>
      </view>

      <!-- 记给谁：只有多猫的全家视图才出现。默认当前猫，可改；编辑时固定（不搬猫） -->
      <view v-if="showPetPick && (pets ? pets.length : 0) > 1" class="exp-pets">
        <text class="exp-pets-l">{{ $t('expense.recordFor') }}</text>
        <text v-if="editItem" class="exp-pet on">{{ editPetName }}</text>
        <template v-else>
          <view
            v-for="p in pets" :key="p.id"
            class="exp-pet" :class="{ on: targetPet === p.id }"
            @tap="targetPet = p.id" role="radio" :aria-checked="targetPet === p.id"
          >{{ p.name }}</view>
        </template>
      </view>

      <!-- 金额：直接用手机数字键盘（type="digit" 带小数点）。
           原来是自己画了个 12 键键盘，问题是：
             · 占掉屏幕下半截，备注和保存都被挤到下面
             · 备注框一聚焦就得把它藏起来，用户会以为"键盘没了"
             · 中老年用户不熟悉这个自绘键盘，会犹豫要不要点
           手机键盘是用户最熟的东西，交给它。 -->
      <view class="exp-amount">
        <text class="exp-cur">{{ $t('expense.cur') }}</text>
        <input
          v-model="amountText"
          class="exp-num"
          :class="{ zero: !cents }"
          type="digit"
          placeholder="0"
          placeholder-class="exp-num-ph"
          :focus="autoFocus"
          @input="onAmountInput"
        />
      </view>

      <!-- 日期：只在新增时出现。改一笔保留原日期——改日期是罕见操作，
           给它一个选择器只会增加误改风险。 -->
      <view v-if="true" class="exp-days">
        <view
          v-for="d in DAYS" :key="d.v"
          class="exp-day" :class="{ on: dayOffset === d.v }"
          @tap="dayOffset = d.v" role="radio" :aria-checked="dayOffset === d.v"
        >{{ $t(d.lk) }}</view>
        <!-- 更早的日期：翻信用卡账单补记、上周买的猫粮忘了记。
             用项目自绘的 WheelPicker —— uni 的 <picker> 在 H5 下会退化成
             系统选择器（灰白底 + 系统蓝按钮 + 跟系统语言走），和纸感完全不搭。 -->
        <view class="exp-day" :class="{ on: dayOffset === -1 }" @tap="pickDateOpen = true" role="button">
          {{ dayOffset === -1 && customDate ? shortDate(customDate) : $t('expense.pickDate') }}
        </view>
      </view>

      <!-- 数字键盘已移除：改用手机自带键盘（见上方金额输入框） -->

      <!-- 分类：单选胶囊。默认不选中，避免静默记成猫粮。
           每个分类带自己的色点 —— 和账单占比条用的是同一套颜色，
           用户看久了会把「猫粮=深锈」「医疗=橙锈」对上号。 -->
      <view class="exp-cats">
        <view
          v-for="c in cats" :key="c.key"
          class="exp-cat" :class="['ec-' + c.key, { on: cat === c.key }]"
          @tap="cat = c.key" role="radio" :aria-checked="cat === c.key"
        >
          <view class="exp-cat-dot" aria-hidden="true"></view>
          <text class="exp-cat-t">{{ $t(c.lk) }}</text>
        </view>
      </view>

      <!-- 备注放在分类【之后】：必填项（分类）必须排在可选项（备注）前面。
           原来备注是个 44dp 大框压在分类上方，视觉权重比必选项还高。 -->
      <input
        v-model="note"
        class="exp-note"
        :placeholder="$t('expense.notePh')"
        maxlength="40"
        :aria-label="$t('expense.notePh')"
      />

      <!-- 禁用态必须说明原因，否则用户只看到按钮灰着，不知道差什么 -->
      <text v-if="!canSave" class="exp-why">{{ saveHint }}</text>

      <view
        class="exp-save" :class="{ off: !canSave }"
        @tap="save" role="button" :aria-disabled="!canSave"
      >{{ $t(editItem ? 'expense.saveEdit' : 'expense.save') }}<text v-if="canSave" class="exp-save-amt"> · {{ money }}</text></view>

      <!-- 编辑模式下的删除：放在保存按钮下方，压低对比，不抢主操作 -->
      <view v-if="editItem" class="exp-del" @tap="deleteThis" role="button">{{ $t('expense.deleteThis') }}</view>
    </view>

    <!-- 日期滚轮必须放在 .exp-sheet **外面**。
         放在里面时，弹层一设 opacity 就会连滚轮一起变透明 ——
         表现是"滚轮半透明、底下的账单页透出来"，看着像渲染 bug。
         @tap.stop 阻止点击冒泡到遮罩，否则点滚轮会触发关闭。 -->
    <view class="exp-wheel-layer" @tap.stop>
      <WheelPicker
        :visible="pickDateOpen"
        type="date"
        :title="$t('expense.pickDate')"
        :value="customDate || todayStr"
        @cancel="pickDateOpen = false"
        @confirm="onPickDate"
      />
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * 记一笔 —— 底部弹层
 *
 * 三步：输金额 → 点分类 → 记下。日期默认今天、备注可留空。
 *
 * 几个刻意的选择：
 *   · 自绘键盘而不是 <input type="number">：系统键盘高度随输入法跳，
 *     而且数字键盘没有小数点，补记两笔时很难用。
 *   · 金额只存整数分（parseYuan 内部用字符串运算），全程不经过浮点。
 *   · 保存失败**不能假装成功**：writeScopedSafe 回读校验失败时 emit('error')，
 *     由父页面提示用户重试。账目是全 App 最不可重建的数据。
 *   · 弹层动画用 backwards 而不是 both —— both 会把 transform 锁在终值，
 *     手势层的跟手位移会静默失效（这个坑踩过一次）。
 */
import { computed, ref, watch } from 'vue'
import { EXPENSE_CATS, parseYuan, formatMoney, formatCents, addExpense, updateExpense, monthKeyOf, type Expense, type ExpenseCat } from '../../services/expense'
import { activePetId } from '../../services/store'
import { say } from '../../locale'
import WheelPicker from '../wheel-picker/wheel-picker.vue'

const props = defineProps<{
  open: boolean
  /** 从对话里识别出的金额与分类，一次性预填 */
  prefill?: { cents: number; cat: ExpenseCat } | null
  /** 有值即为「改一笔」模式 */
  editItem?: Expense | null
  /**
   * 指定日期（'YYYY-MM-DD'）。点日历空白日进来时用 ——
   * 用户点 1 号就是想给 1 号记一笔，不该让他再走一遍「选日期 → 滚轮」。
   */
  prefillDate?: string
  /** 记到哪只猫（默认当前猫）。全家视图里由「记给」选择 */
  petId?: string
  /** 多猫时显示「记给」选择器 */
  pets?: { id: string; name: string }[]
  showPetPick?: boolean
}>()
const emit = defineEmits<{
  (e: 'update:open', v: boolean): void
  /** 带上刚保存的条目：父页据此判断要不要切月份。
   *  不带的话父页只能拿 listExpenses()[0] 猜，补记较早日期时会切错月。 */
  (e: 'saved', item?: Expense, petId?: string): void
  (e: 'deleted'): void
  (e: 'confirm-discard'): void
  (e: 'error', msg: string): void
}>()


const DAYS = [
  { v: 0, lk: 'expense.today' },
  { v: 1, lk: 'expense.yesterday' },
  { v: 2, lk: 'expense.beforeYesterday' },
]

const todayStr = computed(() => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
})
/** 'YYYY-MM-DD' → '12月5日' */
function shortDate(s: string): string {
  const m = s.match(/\d{4}-(\d{2})-(\d{2})/)
  return m ? `${Number(m[1])}月${Number(m[2])}日` : s
}
/** 时间戳 → 'YYYY-MM-DD'（本地时区） */
function dateStrOf(ts: number): string {
  const d = new Date(ts)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
/** 把当前日期选择解析成时间戳。自定义日期取当天中午，避开 UTC 边界 */
function resolveAt(): number {
  if (dayOffset.value === -1 && customDate.value) {
    const [yy, mm, dd] = customDate.value.split('-').map(Number)
    return new Date(yy, mm - 1, dd, 12, 0, 0).getTime()
  }
  return dayOffset.value === 0 ? Date.now() : Date.now() - dayOffset.value * 86400000
}
function onPickDate(v: string) {
  pickDateOpen.value = false
  if (!v) return
  customDate.value = v
  dayOffset.value = -1
}

const cats: { key: ExpenseCat; lk: string }[] = [
  { key: 'food', lk: 'expense.catFood' },
  { key: 'medical', lk: 'expense.catMedical' },
  { key: 'supply', lk: 'expense.catSupply' },
  { key: 'vaccine', lk: 'expense.catVaccine' },
  { key: 'grooming', lk: 'expense.catGrooming' },
  { key: 'other', lk: 'expense.catOther' },
]

/** 记给谁（多猫全家视图可选；缺省 = 父页传入或当前猫） */
const targetPet = ref('')
const editPetName = computed(() => {
  const id = props.petId || targetPet.value
  const p = (props.pets || []).find(x => x.id === id)
  return p ? p.name : ''
})

const amountText = ref('')
/**
 * 分类**默认不选中**。
 * 原来默认选中「猫粮」：用户忘了选，这笔就静默记成猫粮，
 * 到月底看占比才发现猫粮高得离谱。宁可让「记下」置灰，
 * 也不要替用户做决定。
 * 但同一会话内连续记两笔猫粮很常见，所以记住「上一次选的」。
 */
const cat = ref<ExpenseCat | null>(null)
const lastCat = ref<ExpenseCat | null>(null)
const note = ref('')
/** 打开即聚焦金额：少一次点击，且金额是唯一的必填项 */
const autoFocus = ref(false)
/** 日期滚轮是否打开 */
const pickDateOpen = ref(false)
/** 0=今天 1=昨天 2=前天 -1=自定义日期。补记时用 */
const dayOffset = ref(0)
/** 自定义日期 'YYYY-MM-DD'，只有 dayOffset === -1 时才生效 */
const customDate = ref('')

const cents = computed(() => parseYuan(amountText.value) || 0)
const money = computed(() => formatMoney(cents.value))
/** 金额和分类都齐了才允许保存 */
const canSave = computed(() => cents.value > 0 && !!cat.value)
/** 按钮为什么不能点。缺什么说什么，别让用户猜 */
const saveHint = computed(() => {
  if (cents.value <= 0 && !cat.value) return say('expense.needBoth')
  if (cents.value <= 0) return say('expense.needAmount')
  return say('expense.needCat')
})
/** 标题：点日历某天进来时把日期写进标题，用户一眼知道记的是哪天 */
const titleText = computed(() => {
  if (props.editItem) return say('expense.editTitle')
  if (props.prefillDate) return say('expense.titleDay', [shortDate(props.prefillDate)])
  return say('expense.title')
})

// 每次打开重置金额与备注。分类保留上次的选择——连续记两笔猫粮是常见操作。
// 有预填（从对话里识别来的）时，金额和分类都用预填值。
watch(() => props.open, (v) => {
  autoFocus.value = false
  if (!v) return
  targetPet.value = props.petId || activePetId() || ''
  setTimeout(() => { autoFocus.value = true }, 320)
  // 改一笔：把原值全部填回去
  if (props.editItem) {
    amountText.value = formatCents(props.editItem.cents)
    cat.value = props.editItem.cat
    note.value = props.editItem.note || ''
    // 按原日期还原选择：3 天内落到快捷胶囊，更早的落到自定义日期
    const diff = Math.floor((Date.now() - props.editItem.at) / 86400000)
    if (diff >= 0 && diff <= 2) {
      dayOffset.value = diff
      customDate.value = ''
    } else {
      dayOffset.value = -1
      customDate.value = dateStrOf(props.editItem.at)
    }
    return
  }
  if (props.prefill) {
    amountText.value = formatCents(props.prefill.cents)
    cat.value = props.prefill.cat
  } else {
    amountText.value = ''
    // 首次不预选；同一会话连记时沿用上次，省一次点击
    cat.value = lastCat.value
  }
  note.value = ''
  dayOffset.value = 0
  customDate.value = ''
  // 指定日期（点日历空白日进来）：3 天内仍落到快捷胶囊，否则进自定义日期
  if (props.prefillDate) {
    const [yy, mm, dd] = props.prefillDate.split('-').map(Number)
    const target = new Date(yy, mm - 1, dd, 12).getTime()
    const now = new Date()
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12).getTime()
    const diff = Math.round((today - target) / 86400000)
    if (diff >= 0 && diff <= 2) {
      dayOffset.value = diff
      customDate.value = ''
    } else {
      dayOffset.value = -1
      customDate.value = props.prefillDate
    }
  }
})

/** 输入过滤：只允许数字 + 一个小数点，最多两位小数、整数 8 位 */
function onAmountInput(e: any) {
  let v = String(e?.detail?.value ?? '')
  v = v.replace(/[^0-9.]/g, '')
  const seg = v.split('.')
  if (seg.length > 2) v = seg[0] + '.' + seg.slice(1).join('')
  const [ip, dp] = v.split('.')
  let i = (ip || '').slice(0, 8)
  let d = dp !== undefined ? dp.slice(0, 2) : undefined
  v = d !== undefined ? i + '.' + d : i
  amountText.value = v
}

function close() { emit('update:open', false) }

/* ---------- 下滑关闭 ----------
 * 原来弹层只能点 × 或点遮罩关。手指下滑是最直觉的关闭动作，
 * 没有它，弹层摸起来像张静态图。
 * 只有顶部「把手 + 标题」这一段接手势：整块都接会和内部滚动打架。 */
const dragY = ref(0)
const dragging = ref(false)
let dragStartY = 0
let dragStartT = 0
function onDragStart(e: any) {
  const t = e.touches?.[0]
  if (!t) return
  dragStartY = t.clientY
  dragStartT = Date.now()
  dragging.value = true
  dragY.value = 0
}
function onDragMove(e: any) {
  if (!dragging.value) return
  const t = e.touches?.[0]
  if (!t) return
  // 只跟手向下；往上拉不放大，避免出现"弹层被拉长"的怪相
  dragY.value = Math.max(0, t.clientY - dragStartY)
}
function onDragEnd() {
  if (!dragging.value) return
  dragging.value = false
  const dt = Math.max(Date.now() - dragStartT, 1)
  const fast = dragY.value / dt > 0.45          // px/ms，快速轻扫也算关闭
  if (dragY.value > 96 || fast) {
    // 先滑出屏幕再收，别"啪"地消失
    dragY.value = 900
    setTimeout(() => { dragY.value = 0; onMaskTap() }, 170)
    return
  }
  dragY.value = 0
}
const sheetStyle = computed(() => (dragY.value ? { transform: `translateY(${dragY.value}px)` } : {}))

/**
 * 点遮罩：**有内容就不关**。
 * 原来点了直接关，已输的金额和备注全丢，用户得重输一遍。
 * 现在只有「什么都没填」时才关；想放弃请点右上角的 ×。
 */
function onMaskTap() {
  // 有内容时走放弃确认，而不是"什么都不发生"。
  // 原来点了没反应，用户会以为遮罩点坏了；弹一句确认既安全又有回应。
  if (amountText.value || note.value) { emit('confirm-discard'); return }
  close()
}

/** 明确的放弃入口（右上角 ×）。有内容时交给父页弹自绘确认框 ——
 *  不用 uni.showModal：系统弹窗是灰白底 + 系统蓝按钮，和这套米纸锈红完全不搭。 */
function onAbandon() {
  if (amountText.value || note.value) {
    emit('confirm-discard')
    return
  }
  close()
}

function save() {
  // 按钮置灰时点了没反应，用户不知道缺什么。明确说要补哪一项。
  if (!cents.value) { emit('error', 'expense.needAmount'); return }
  if (!cat.value) { emit('error', 'expense.needCat'); return }
  const c = cat.value
  lastCat.value = c

  // 记到哪只猫：全家视图里由「记给」选；其余情况 = 父页指定的猫 / 当前猫
  const pid = targetPet.value || props.petId || activePetId() || undefined

  // 改一笔：走 updateExpense，改完就关。日期也能改 —— 记错日子是常见手误
  if (props.editItem) {
    const at = resolveAt()
    const ok = updateExpense(props.editItem.id, { cents: cents.value, cat: c, at, note: note.value }, pid)
    if (ok) {
      emit('saved', { ...props.editItem, at, cents: cents.value, cat: c, monthKey: monthKeyOf(at) }, pid)
      close()
    } else emit('error', 'expense.storageFail')
    return
  }

  // 按所选日期落库：at 决定 monthKey，补记上月账会正确归到上月
  const at = resolveAt()
  const r = addExpense({ cents: cents.value, cat: c, at, note: note.value }, pid)
  if (r.ok) {
    emit('saved', r.item, pid)
    // **保存后不关闭**：清空金额和备注、保留分类，方便连续记两三笔。
    // 想退出点右上角 ×。原来记一笔就关一次，连记三笔要开三次弹层。
    amountText.value = ''
    note.value = ''
    dayOffset.value = 0
    customDate.value = ''
  } else {
    emit('error', 'expense.storageFail')
  }
}

/** 编辑模式下的删除 */
function deleteThis() {
  uni.showModal({
    title: say('expense.deleteConfirm'),
    content: '',
    confirmText: say('expense.deleteThis'),
    cancelText: say('common.cancel'),
    success: (r) => {
      if (!r.confirm) return
      emit('deleted')
      close()
    },
  } as any)
}
</script>

<style scoped>
.exp-mask {
  position: fixed; inset: 0; z-index: 1200;
  display: flex; align-items: flex-end;
  background: rgba(33, 30, 26, .42);
}
.exp-sheet {
  position: relative;
  width: 100%; box-sizing: border-box;
  max-height: 94%;
  /* 键盘兜底：系统键盘弹起后可视高度骤降，
     没有滚动容器的话「分类」和「记下」会被顶出屏幕。
     加上 overflow-y 后至少能滑到按钮。 */
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  /* 底部留 44rpx(≈24dp) 缓冲：实测保存按钮与键盘顶只差 22dp，
     部分输入法带候选栏时会直接盖住按钮。 */
  padding: 20rpx 36rpx calc(44rpx + env(safe-area-inset-bottom));
  border-radius: 32rpx 32rpx 0 0;
  background: var(--paper);
  /* backwards：保留进场防闪，结束后不锁 transform */
  animation: exp-up .26s ease backwards;
  /* 下滑关闭的跟手动画；拖拽中关掉过渡才跟手 */
  transition: transform .22s cubic-bezier(.22, 1, .36, 1), opacity .22s ease;
}
.exp-sheet.dragging { transition: none; }
/* 滚轮打开时把记账弹层压暗：现在滚轮是独立图层，压暗后
   上层是滚轮、下层是淡出的表单，层次一眼能看出来。 */
.exp-sheet.receded {
  opacity: .3;
  pointer-events: none;
}
.exp-drag { display: block; }
/* 放弃入口：右上角，热区 64rpx（视觉小、可点区够大） */
.exp-close {
  position: absolute;
  right: 20rpx; top: 14rpx;
  width: 64rpx; height: 64rpx;
  display: flex; align-items: center; justify-content: center;
  font: 400 32rpx/1 var(--sans);
  color: var(--faint);
  z-index: 2;
}
.exp-close:active { opacity: .55; }
@keyframes exp-up { from { transform: translateY(100%); } to { transform: translateY(0); } }

.grab {
  width: 72rpx; height: 8rpx; margin: 0 auto 16rpx;
  border-radius: var(--r-pill); background: rgba(33, 30, 26, .18);
}
.exp-en {
  display: block;
  font: 600 max(20rpx,11px)/1 var(--mono);
  letter-spacing: 4rpx; color: var(--rust);
}
.exp-title {
  display: block;
  font: 700 var(--fs-card)/1.2 var(--serif);
  letter-spacing: 4rpx; color: var(--ink); margin-top: 8rpx;
}
/* 记给谁（多猫全家视图） */
.exp-pets { display: flex; align-items: center; flex-wrap: wrap; gap: 10rpx; margin-top: 16rpx; }
.exp-pets-l { font: 500 max(22rpx,11px)/1 var(--sans); color: var(--faint); }
.exp-pet {
  min-height: 38px; padding: 0 22rpx; display: inline-flex; align-items: center;
  border-radius: var(--r-pill); border: 2rpx solid var(--line); background: rgba(255, 255, 255, .6);
  font: 500 max(24rpx,11px)/1 var(--sans); color: var(--muted); box-sizing: border-box;
}
.exp-pet.on { border-color: var(--rust); background: var(--rust-soft); color: var(--rust-deep); font-weight: 600; }

.exp-amount {
  display: flex; align-items: baseline; gap: 8rpx;
  margin: 22rpx 0 18rpx;
  padding-bottom: 18rpx;
  /* 原来 2rpx 的 --line 在纸底上几乎看不见，金额区看着像纯文字，
     用户不知道这里能点。加深到 16% 墨色，形成明确的可输入下划线。 */
  border-bottom: 2rpx solid rgba(33, 30, 26, .16);
}
.exp-cur { font: 600 var(--fs-sub)/1 var(--mono); color: var(--rust); }
.exp-num{
  flex: 1;
  font: 700 68rpx/1 var(--mono);
  letter-spacing: 2rpx; color: var(--ink);
    white-space: normal; overflow-wrap: anywhere;
}
.exp-num.zero { color: var(--faint); }

/* 日期快捷：三个胶囊，横排 */
.exp-days {
  display: flex; gap: 10rpx;
  margin: -6rpx 0 16rpx;
}
.exp-day {
  padding: 12rpx 22rpx;
  border-radius: var(--r-pill);
  border: 2rpx solid var(--line);
  background: rgba(255, 255, 255, .55);
  font: 500 max(24rpx,11px)/1 var(--sans);
  color: var(--muted);
}
.exp-day.on {
  border-color: var(--rust);
  background: var(--rust-soft);
  color: var(--rust-deep);
  font-weight: 600;
}


.exp-cats {
  display: flex; flex-wrap: wrap; gap: 12rpx;
  margin-bottom: 18rpx;
}
.exp-cat {
  display: flex; align-items: center; gap: 8rpx;
  padding: 14rpx 22rpx;
  border-radius: var(--r-pill);
  border: 2rpx solid var(--line);
  background: rgba(255, 255, 255, .6);
  font: 500 max(26rpx,11px)/1 var(--sans);
  color: var(--muted);
}
/* 每个分类一个色点。色值取自锈红系的明度阶，和账单占比条完全一致 ——
   两处用同一套色，用户才能建立「颜色=分类」的联想。 */
/* 色点 20rpx(11dp)、常驻全不透明。
   原来 14rpx + opacity .55，六个点看起来都是同一块淡棕，
   等于没区分 —— 用户直接问了"能不能用颜色分开"。 */
.exp-cat-dot {
  width: 20rpx; height: 20rpx; border-radius: 50%; flex: none;
}
.ec-food .exp-cat-dot { background: #a9502f; }
.ec-medical .exp-cat-dot { background: #c1673f; }
.ec-supply .exp-cat-dot { background: #d08a5c; }
.ec-vaccine .exp-cat-dot { background: #b0761f; }
.ec-grooming .exp-cat-dot { background: #8a4022; }
.ec-other .exp-cat-dot { background: #b9a894; }
/* 选中态：底色和描边都用该分类自己的色，而不是统一锈红 ——
   否则选中后颜色信息就丢了，只剩"选了一个"。 */
.exp-cat.on { color: var(--rust-deep); font-weight: 600; }
.ec-food.on { border-color: rgba(169, 80, 47, .62); background: rgba(169, 80, 47, .12); }
.ec-medical.on { border-color: rgba(193, 103, 63, .62); background: rgba(193, 103, 63, .13); }
.ec-supply.on { border-color: rgba(208, 138, 92, .66); background: rgba(208, 138, 92, .15); }
.ec-vaccine.on { border-color: rgba(176, 118, 31, .62); background: rgba(176, 118, 31, .13); }
.ec-grooming.on { border-color: rgba(138, 64, 34, .62); background: rgba(138, 64, 34, .12); }
.ec-other.on { border-color: rgba(185, 168, 148, .78); background: rgba(185, 168, 148, .22); }

.exp-note {
  width: 100%; box-sizing: border-box;
  height: 84rpx; padding: 0 22rpx;
  border-radius: var(--r-input);
  border: 2rpx solid var(--line);
  background: rgba(255, 255, 255, .6);
  font: 400 max(26rpx,11px)/1 var(--sans);
  color: var(--ink);
  margin-bottom: 20rpx;
}

.exp-save {
  height: 96rpx;
  display: flex; align-items: center; justify-content: center;
  border-radius: var(--r-pill);
  background: linear-gradient(155deg, #b45a37, #a9502f);
  color: #fff5ec;
  font: 600 var(--fs-sub)/1 var(--serif);
  letter-spacing: 3rpx;
}
.exp-save.off { opacity: .38; }
/* 禁用原因：贴着按钮上方，11px 灰字，不抢眼但能看见 */
.exp-why {
  display: block;
  margin: -4rpx 0 10rpx;
  font: 400 max(22rpx,11px)/1.3 var(--sans);
  color: var(--faint);
  text-align: center;
}
.exp-save-amt { font-family: var(--mono); letter-spacing: 1rpx; }
.exp-save:active { opacity: .86; }

/* 编辑模式的删除：文字按钮，压到最下面 */
.exp-del {
  margin-top: 18rpx;
  height: 72rpx;
  display: flex; align-items: center; justify-content: center;
  font: 500 max(26rpx,11px)/1 var(--sans);
  color: #b04a2a;
}
.exp-del:active { opacity: .6; }
</style>
