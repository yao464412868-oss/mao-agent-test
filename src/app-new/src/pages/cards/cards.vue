<template>
  <view class="page">
    <scroll-view scroll-y class="content">
      <view class="cd-hd">
        <text class="cd-pet">{{ petName }}</text>
        <text class="cd-sub">{{ $t('cards.sub') }}</text>
      </view>

      <view v-for="c in cards" :key="c.key" class="cd-card">
        <view class="cd-head">
          <text class="cd-title">{{ c.title }}</text>
          <text class="cd-range">{{ c.subtitle }}</text>
        </view>
        <template v-if="c.available">
          <image v-if="urls[c.key]" class="cd-img" :src="urls[c.key]" mode="widthFix" />
          <view v-else class="cd-ph"><text>{{ $t('common.loading') }}</text></view>
          <!-- 卡片里不方便直接看图的地方，也把关键数字写成文字（读屏/低端机也读得到） -->
          <view class="cd-lines">
            <text v-for="(l, i) in c.lines" :key="i" class="cd-line">· {{ l }}</text>
            <text v-for="(r, i) in c.rows" :key="'r' + i" class="cd-line">· {{ r.l }}：{{ r.r }}</text>
          </view>
          <view class="cd-acts">
            <view class="cd-btn primary" @tap="saveCard(c)" role="button"><text>{{ savingKey === c.key ? $t('common.loading') : $t('diary.saveImg') }}</text></view>
            <view class="cd-btn" @tap="shareCard(c)" role="button"><text>{{ $t('diary.shareImg') }}</text></view>
            <view class="cd-btn ghost" @tap="copyCard(c)" role="button"><text>{{ $t('diary.copyText') }}</text></view>
          </view>
        </template>
        <view v-else class="cd-none"><text>{{ c.why }}</text></view>
      </view>
    </scroll-view>
    <view class="toast" :class="{ on: !!toastText }" role="status" aria-live="polite"><text>{{ toastText }}</text></view>
  </view>
</template>

<script setup lang="ts">
/**
 * 分享卡（B2）：周记卡 / 本月账单卡 / 近 7 天对比卡 三张图。
 * 数据全是本机真实记录（无数据→实话说明，不给图）；存相册走 NativeSave.savePng，分享走 NativeShare.shareUri，
 * 没有分享桥（H5 / 鸿蒙当前壳）退复制文字；复制走 copyReportText 的可信返回。
 */
import { ref } from 'vue'
import { onLoad, onShow } from '@dcloudio/uni-app'
import { applyChrome, t, say } from '../../locale'
import { activePetId, listPets } from '../../services/store'
import { readFamilyExpenses } from '../../services/expense'
import { useToast } from '../../composables/useToast'
import { buildShareCards, cardPlainText, type ShareCard } from '../../services/share-cards'
import { renderInfoCard, saveDiaryCard, shareDiaryCard } from '../../services/diary-card'
import { copyReportText } from '../../services/med-report'

const { text: toastText, show: showToast } = useToast(2000)
const petName = ref('')
const cards = ref<ShareCard[]>([])
const urls = ref<Record<string, string>>({})
const savingKey = ref('')
/** 从账单「全家」视图进来时带 ?scope=all：只有月账单卡切到全家口径，周记/对比仍是当前猫 */
const scopeAll = ref(false)

function refresh(): void {
  const pid = activePetId() || 'legacy'
  let pets: { id: string; name: string }[] = []
  try { pets = listPets().map(p => ({ id: p.id, name: p.name })) } catch { pets = [] }
  const cur = pets.find(p => p.id === pid)
  const curName = (cur && cur.name) || t('engineFix.defaultPetName')
  const fam = scopeAll.value && pets.length > 1
  try { petName.value = fam ? say('cards.familyHead', [String(pets.length)]) : curName } catch { petName.value = curName }
  const now = Date.now()
  let list: ShareCard[] = []
  try {
    if (fam) {
      const fe = readFamilyExpenses(pets)
      list = buildShareCards(pid, curName, now, { family: { pets, byPet: fe.byPet } })
    } else {
      list = buildShareCards(pid, curName, now)
    }
  } catch { list = [] }
  cards.value = list
  const u: Record<string, string> = {}
  for (const c of list) {
    if (!c.available) continue
    try {
      u[c.key] = renderInfoCard({
        title: c.title, subtitle: c.subtitle, lines: c.lines, rows: c.rows, days: c.days,
        brand: c.brand, foot: c.foot,
      })
    } catch { /* 单张失败不影响其它 */ }
  }
  urls.value = u
  try { applyChrome('/pages/cards/cards') } catch { /* 忽略 */ }
}

onLoad((opts: any) => {
  scopeAll.value = !!(opts && opts.scope === 'all')
  refresh()
})
onShow(() => { refresh() })

async function saveCard(c: ShareCard): Promise<void> {
  if (savingKey.value) return
  const url = urls.value[c.key]
  if (!url) { showToast(say('diary.savedFail')); return }
  savingKey.value = c.key
  try {
    const ok = await saveDiaryCard(url)
    showToast(say(ok ? 'diary.savedOk' : 'diary.savedFail'))
  } catch { showToast(say('diary.savedFail')) }
  savingKey.value = ''
}

async function copyCard(c: ShareCard): Promise<void> {
  let ok = false
  try { ok = await copyReportText(cardPlainText(c)) } catch { ok = false }
  showToast(say(ok ? 'diary.copied' : 'diary.savedFail'))
}

async function shareCard(c: ShareCard): Promise<void> {
  if (savingKey.value) return
  const url = urls.value[c.key]
  if (!url) { await copyCard(c); return }
  savingKey.value = c.key
  try {
    const ok = await shareDiaryCard(url, c.title, cardPlainText(c))
    if (!ok) {
      // 没有分享桥：退成复制文字并如实提示
      let cp = false
      try { cp = await copyReportText(cardPlainText(c)) } catch { cp = false }
      showToast(say(cp ? 'diary.copied' : 'diary.savedFail'))
    }
  } catch { showToast(say('diary.savedFail')) }
  savingKey.value = ''
}
</script>

<style scoped>
.page { min-height: 0; height: 100%; background: var(--paper); overflow: hidden; }
.content { height: 100%; padding: 0 32rpx 48rpx; box-sizing: border-box; }
.cd-hd { padding: 26rpx 0 8rpx; }
.cd-pet { display: block; font: 700 36rpx/1.3 var(--serif); color: var(--ink); }
.cd-sub { display: block; margin-top: 6rpx; font: 400 max(23rpx, 11px)/1.5 var(--sans); color: var(--muted); }

.cd-card { margin-top: 22rpx; padding: 26rpx 24rpx 22rpx; border-radius: 24rpx; background: #fff; border: 2rpx solid var(--line); box-shadow: 0 10rpx 30rpx rgba(120, 84, 48, .07); }
.cd-head { display: flex; flex-direction: column; }
.cd-title { font: 700 32rpx/1.35 var(--serif); color: var(--ink); }
.cd-range { margin-top: 6rpx; font: 400 max(22rpx, 11px)/1.5 var(--sans); color: var(--muted); }
.cd-img { display: block; width: 100%; margin-top: 18rpx; border-radius: 18rpx; border: 2rpx solid var(--line); background: var(--paper); }
.cd-ph { margin-top: 18rpx; height: 360rpx; border-radius: 18rpx; display: flex; align-items: center; justify-content: center; background: var(--paper); border: 2rpx dashed var(--line); font: 400 24rpx/1 var(--sans); color: var(--muted); }
.cd-lines { margin-top: 14rpx; display: flex; flex-direction: column; gap: 4rpx; }
.cd-line { font: 400 max(22rpx, 11px)/1.6 var(--sans); color: var(--muted); }
.cd-acts { display: flex; gap: 12rpx; margin-top: 18rpx; }
.cd-btn { flex: 1 1 0; min-height: 76rpx; box-sizing: border-box; padding: 10rpx 8rpx; border-radius: var(--r-pill); display: flex; align-items: center; justify-content: center; text-align: center; background: rgba(169, 80, 47, .06); border: 2rpx solid rgba(169, 80, 47, .26); }
.cd-btn text { font: 600 max(24rpx, 12px)/1.25 var(--sans); color: var(--rust-deep); }
.cd-btn.primary { background: linear-gradient(180deg, #b45a37, var(--rust-deep)); border-color: transparent; }
.cd-btn.primary text { color: var(--paper); }
.cd-btn.ghost { background: transparent; border-color: var(--line); }
.cd-btn.ghost text { color: var(--muted); }
.cd-btn:active { opacity: .78; }
.cd-none { margin-top: 14rpx; font: 400 max(25rpx, 12px)/1.7 var(--sans); color: var(--muted); }
</style>
