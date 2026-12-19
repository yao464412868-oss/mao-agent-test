<script setup lang="ts">
/**
 * 面对面传备份面板（旧手机发送 / 新手机接收）
 *
 * 小白口径（81 号定稿）：
 *  · 顶部两枚角色按钮常驻可互切；预选由父页面按本机有没有数据决定，不隐藏另一枚；
 *  · 零输入：4 位数字由新手机显示、旧手机弹卡人工核对 → 点「一样，开始传」才放行；
 *  · 每个失败画面都有下一步（重试 / 改热点 / 改用备份文件），不留死胡同；
 *  · 打开期间屏幕常亮，关闭即释放；不用任何新权限。
 */
import { ref, computed, watch, onUnmounted } from 'vue'
import { t } from '../../locale'
import AppDialog from '../app-dialog/app-dialog.vue'
import {
  exportText, previewText, saveToPhone, saveFullZip, restoreFromText, downloadReady, requestTree,
  readDownloadPackage, readMainPackage, isFreshLocal, hydrateMedia, pruneRestoredMedia
} from '../../services/backup'
import { loadEngine } from '../../services/ai-engine'
import {
  nearbyAvailable, nearbyNetKind, nearbyDeviceName, nearbySetAwake, nearbyOn,
  nearbyStartSend, nearbyConfirmSend, nearbyRejectSend, nearbyCancelSend,
  nearbyStartScan, nearbyRequestReceive, nearbyCancelRequest, nearbyTakeReceived,
  nearbyStopAll, fmtBytes, type NearbyEvent
} from '../../services/nearby'

const props = defineProps<{ open: boolean; initialRole?: 'send' | 'recv' }>()
const emit = defineEmits<{
  (e: 'update:open', v: boolean): void
  (e: 'fallback', kind: 'export' | 'import'): void
}>()

const dlg = ref<any>(null)

const role = ref<'send' | 'recv'>('recv')
const stage = ref<string>('idle')
const netKind = ref<'wifi' | 'cell' | 'none'>('wifi')
const myName = ref('')

const note = ref('')            // 发送等待 / 接收搜索的临时提示（'denied' 等）
const errCode = ref('')         // 错误码（NOZIP / NOSPACE / badtag…）
const errExtra = ref('')        // 打包出错时的原始原因
const codeVal = ref('')         // 4 位数字
const peerName = ref('')
const devices = ref<any[]>([])

const packDone = ref(0)
const packTotal = ref(0)
const txDone = ref(0)
const txTotal = ref(0)
const txSpeed = ref(0)          // bytes / 秒
let txT0 = 0
let txB0 = 0

const sendBytes = ref(0)
let lastSummaryRef: { pets: string[]; count: number; moments: number } | null = null

const showHelp = ref(false)
const helpDue = ref(false)
const lastDeviceKey = ref('')
const lastDevice = ref<any>(null)

const recvText = ref('')
const recvPhotos = ref<string[]>([])
const recvName = ref('')
const recvPv = ref<any>(null)
const recvMedia = ref(0)
const doneInfo = ref<{ count: number; ids: number; hadPhotos: boolean; noKey: boolean } | null>(null)

let unsub: (() => void) | null = null
let netTimer: any = null
let helpTimer: any = null
let prepTimer: any = null

const locked = computed(() => ['packing', 'request', 'sending', 'code', 'receiving', 'prep', 'restoring'].includes(stage.value))
const isSend = computed(() => role.value === 'send')

const netText = computed(() => {
  if (netKind.value === 'wifi') return t('nb.netWifi')
  if (netKind.value === 'none') return t('nb.netNone')
  return isSend.value ? t('nb.netCellSend') : t('nb.netCellRecv')
})

const errText = computed(() => {
  switch (errCode.value) {
    case 'NOZIP': return t('nb.errNoZip')
    case 'EMPTY': return t('nb.errEmpty')
    case 'START': return t('nb.errStart')
    case 'NOSPACE': return t('nb.errNoSpace')
    case 'GONE': return t('nb.errGone')
    case 'connect': return t('nb.errConnect')
    case 'badtag': return t('nb.errBadTag')
    case 'PACK': return t('nb.errPack', [errExtra.value || '—'])
    default: return t('nb.errInterrupted')
  }
})

const sendNoteText = computed(() => {
  switch (note.value) {
    case 'denied': return t('nb.sNoteDenied')
    case 'cancelled': return t('nb.sNoteCancelled')
    case 'expired': return t('nb.sNoteExpired')
    case 'timeout': return t('nb.sNoteTimeout')
    case 'peerLost': return t('nb.sNotePeerLost')
    case 'interrupted': return t('nb.sNoteInterrupted')
    default: return ''
  }
})

const scanNoteText = computed(() => {
  switch (note.value) {
    case 'denied': return t('nb.noteDenied')
    case 'cancelled': return t('nb.noteCancelled')
    case 'timeout': return t('nb.noteTimeout')
    default: return ''
  }
})

const txPct = computed(() => {
  if (!txTotal.value) return 0
  return Math.max(0, Math.min(100, Math.round((txDone.value / txTotal.value) * 100)))
})

const txLine = computed(() => {
  let eta = ''
  if (txSpeed.value > 1000 && txTotal.value > txDone.value) {
    const sec = Math.ceil((txTotal.value - txDone.value) / txSpeed.value)
    if (sec > 0 && sec < 3600) eta = t('nb.eta', [String(sec)])
  }
  return t('nb.progress', [fmtBytes(txDone.value), fmtBytes(txTotal.value), String(txPct.value), eta])
})

function updateSpeed(done: number): void {
  const now = Date.now()
  if (!txT0) { txT0 = now; txB0 = done; return }
  const dt = now - txT0
  if (dt >= 400) {
    txSpeed.value = Math.max(0, ((done - txB0) * 1000) / dt)
    txT0 = now
    txB0 = done
  }
}

function fmtBkTime(ts: number): string {
  const d = new Date(ts)
  const p = (n: number) => (n < 10 ? '0' + n : String(n))
  return `${d.getMonth() + 1}月${d.getDate()}日 ${p(d.getHours())}:${p(d.getMinutes())}`
}

function summaryLine(p: any): string {
  if (!p) return ''
  return t('bk2.summary', [
    String(p.pets.length), p.pets.join('、') || '—',
    String(p.health), String(p.reminders), String(p.rx), String(p.expenses),
    String(p.memories), String(p.moments), String(p.chat)
  ])
}

function deviceLine(d: any): string {
  const pets: string[] = Array.isArray(d && d.pets) ? d.pets : []
  const bytes = fmtBytes(Number(d && d.bytes) || 0)
  const count = Number(d && d.count) || 0
  const moments = Number(d && d.moments) || 0
  if (pets.length > 0) return t('nb.deviceLine', [String(pets.length), pets.join('、'), String(count), bytes, String(moments)])
  return t('nb.deviceLineNoPet', [String(count), bytes, String(moments)])
}

function refreshNet(): void {
  netKind.value = nearbyNetKind()
  try { myName.value = nearbyDeviceName() } catch { /* 忽略 */ }
}

function clearHelpTimer(): void {
  if (helpTimer) { clearTimeout(helpTimer); helpTimer = null }
}
function ensureHelpTimer(): void {
  clearHelpTimer()
  helpDue.value = false
  helpTimer = setTimeout(() => {
    if (props.open && role.value === 'recv' && stage.value === 'scanning') {
      helpDue.value = true
      if (devices.value.length === 0) showHelp.value = true
    }
  }, 10000)
}

function resetState(): void {
  stage.value = 'idle'; note.value = ''; errCode.value = ''; errExtra.value = ''
  codeVal.value = ''; peerName.value = ''; devices.value = []
  packDone.value = 0; packTotal.value = 0; txDone.value = 0; txTotal.value = 0; txT0 = 0; txB0 = 0; txSpeed.value = 0
  sendBytes.value = 0
  showHelp.value = false; helpDue.value = false; lastDeviceKey.value = ''; lastDevice.value = null
  recvText.value = ''; recvPhotos.value = []; recvName.value = ''; recvPv.value = null; recvMedia.value = 0
  doneInfo.value = null
  clearHelpTimer()
  if (prepTimer) { clearTimeout(prepTimer); prepTimer = null }
}

function clearNetTimer(): void {
  if (netTimer) { clearInterval(netTimer); netTimer = null }
}

function cleanup(): void {
  clearNetTimer(); clearHelpTimer()
  if (prepTimer) { clearTimeout(prepTimer); prepTimer = null }
  if (unsub) { try { unsub() } catch { /* 忽略 */ } unsub = null }
  try { nearbyStopAll() } catch { /* 忽略 */ }
  try { nearbySetAwake(false) } catch { /* 忽略 */ }
  stage.value = 'idle'
}

function start(): void {
  resetState()
  if (!nearbyAvailable()) { emit('update:open', false); return }
  role.value = props.initialRole === 'send' ? 'send' : 'recv'
  if (unsub) { try { unsub() } catch { /* 忽略 */ } }
  unsub = nearbyOn(onEvent)
  try { nearbySetAwake(true) } catch { /* 忽略 */ }
  refreshNet()
  clearNetTimer()
  netTimer = setInterval(refreshNet, 4000)
  if (role.value === 'send') void beginSend()
  else beginRecv()
}

function closeNow(): void {
  emit('update:open', false)
}
function fallback(kind: 'export' | 'import'): void {
  emit('fallback', kind)
  emit('update:open', false)
}
function switchRole(r: 'send' | 'recv'): void {
  if (role.value === r || locked.value) return
  resetState()
  try { nearbyStopAll() } catch { /* 忽略 */ }
  try { nearbySetAwake(true) } catch { /* 忽略 */ }
  role.value = r
  refreshNet()
  if (r === 'send') void beginSend()
  else beginRecv()
}

/* ==================== 发送方 ==================== */

async function beginSend(): Promise<void> {
  if (!nearbyAvailable()) { fail('START'); return }
  resetState()
  // 全新空数据但「下载」/文档里有像样的旧备份：先问要不要先把旧备份找回来（与「导出备份」同一保护）
  try {
    if (isFreshLocal()) {
      const old = readDownloadPackage() || readMainPackage()
      if (old && old.text) {
        const op = previewText(old.text)
        if (op && (op.pets.length > 1 || (op.health + op.reminders + op.rx + op.expenses + op.moments) >= 3)) {
          const take = await dlg.value?.ask({
            en: t('eyebrow.fromBackup'),
            title: t('bk2.foundTitle'),
            content: t('bk2.foundBody', [summaryLine(op), fmtBkTime(op.at)]),
            confirmText: t('bk2.foundTake'),
            cancelText: t('bk2.foundOverwrite')
          })
          if (take) {
            const rr = restoreFromText(old.text)
            if (rr.ok) {
              stage.value = 'prep'
              try { await pruneRestoredMedia() } catch { /* 忽略 */ }
              try { if (old.photos && old.photos.length) await hydrateMedia(old.photos) } catch { /* 忽略 */ }
              try { saveToPhone(true) } catch { /* 忽略 */ }
              prepTimer = setTimeout(() => {
                try { (globalThis as any).location?.reload() } catch { /* 忽略 */ }
              }, 600)
              return
            }
          }
        }
      }
    }
  } catch { /* 检查失败就按正常发送继续 */ }

  stage.value = 'packing'
  try {
    let r = saveToPhone()
    if (!r.ok && r.needTree && !downloadReady()) {
      const ok = await requestTree()
      if (!ok) { failCode('PACK', t('bk2.cancelled')); return }
      r = saveToPhone()
    }
    if (!r.ok) { failCode('PACK', r.msg || ''); return }
    const zr = await saveFullZip((done, total) => { packDone.value = done; packTotal.value = total })
    if (!zr.ok) { failCode('PACK', zr.msg || ''); return }
    const pv = previewText(exportText())
    lastSummaryRef = { pets: pv ? pv.pets : [], count: pv ? pv.keys : 0, moments: zr.moments || 0 }
    if (!nearbyStartSend(lastSummaryRef)) { fail('START'); return }
    stage.value = 'waiting'
    note.value = ''
  } catch (e: any) {
    failCode('PACK', String((e && e.message) || e || ''))
  }
}

function retrySend(): void {
  errCode.value = ''; errExtra.value = ''
  if (nearbyAvailable() && lastSummaryRef) {
    note.value = ''
    stage.value = 'waiting'
    if (!nearbyStartSend(lastSummaryRef)) fail('START')
    return
  }
  void beginSend()
}

function onConfirmSend(): void {
  if (stage.value !== 'request') return
  nearbyConfirmSend()
}

function onRejectSend(): void {
  if (stage.value !== 'request') return
  nearbyRejectSend()
}

function onCancelSend(): void {
  nearbyCancelSend()
  note.value = 'cancelled'
}

/* ==================== 接收方 ==================== */

function beginRecv(): void {
  resetState()
  stage.value = 'scanning'
  if (!nearbyAvailable() || !nearbyStartScan()) { fail('START'); return }
  ensureHelpTimer()
}

function rescan(): void {
  resetState()
  stage.value = 'scanning'
  if (!nearbyAvailable() || !nearbyStartScan()) { fail('START'); return }
  ensureHelpTimer()
}

function pickDevice(d: any): void {
  if (!d || !d.id) return
  lastDeviceKey.value = String(d.id)
  lastDevice.value = d
  codeVal.value = ''
  peerName.value = String(d.name || '')
  note.value = ''
  stage.value = 'code'
  nearbyRequestReceive(String(d.id))
}

function cancelCode(): void {
  nearbyCancelRequest()
  txDone.value = 0; txTotal.value = 0
  stage.value = 'scanning'
  note.value = 'cancelled'
  ensureHelpTimer()
}

function cancelReceiving(): void {
  nearbyCancelRequest()
  txDone.value = 0; txTotal.value = 0
  stage.value = 'scanning'
  note.value = 'cancelled'
  ensureHelpTimer()
}

function retryRecv(): void {
  errCode.value = ''; errExtra.value = ''
  if (lastDeviceKey.value && devices.value.some((d: any) => d && d.id === lastDeviceKey.value)) {
    codeVal.value = ''
    stage.value = 'code'
    nearbyRequestReceive(lastDeviceKey.value)
    return
  }
  rescan()
}

function onReceived(): void {
  stage.value = 'prep'
  if (prepTimer) clearTimeout(prepTimer)
  prepTimer = setTimeout(() => {
    prepTimer = null
    if (!props.open) return
    const pk = nearbyTakeReceived()
    if (!pk || !pk.text) { fail('interrupted'); return }
    const pv = previewText(pk.text)
    if (!pv) { fail('interrupted'); return }
    recvText.value = pk.text
    recvPhotos.value = pk.photos || []
    recvName.value = pk.name || 'AI猫记备份.zip'
    recvPv.value = pv
    const set = new Set<string>()
    for (const n of recvPhotos.value) {
      const m = /^media\/([A-Za-z0-9_\-]+)__/.exec(String(n))
      if (m) set.add(m[1])
    }
    recvMedia.value = set.size
    stage.value = 'summary'
  }, 80)
}

async function doRecover(): Promise<void> {
  if (stage.value === 'restoring') return
  const pv = recvPv.value
  if (pv && !isFreshLocal()) {
    const ok = await dlg.value?.ask({
      en: t('eyebrow.fromBackup'),
      title: t('bk2.confirmTitle'),
      content: t('bk2.confirmBody', [summaryLine(pv)]),
      confirmText: t('engineFix.bkRestoreOk'),
      cancelText: t('common.cancel')
    })
    if (!ok) return
  }
  stage.value = 'restoring'
  try {
    const r = restoreFromText(recvText.value)
    if (!r.ok) { failCode('PACK', r.msg || ''); return }
    let ids = 0
    try { await pruneRestoredMedia() } catch { /* 忽略 */ }
    if (recvPhotos.value.length) {
      try { const res = await hydrateMedia(recvPhotos.value); ids = res.ids } catch { /* 单张失败不影响 */ }
    }
    try { saveToPhone(true) } catch { /* 忽略 */ }
    let noKey = false
    try { const ec = loadEngine(); noKey = ec.engine === 'cloud' && !ec.apiKey } catch { /* 忽略 */ }
    doneInfo.value = { count: r.count, ids, hadPhotos: recvPhotos.value.length > 0, noKey }
    stage.value = 'restored'
  } catch (e: any) {
    failCode('PACK', String((e && e.message) || e || ''))
  }
}

function reloadApp(): void {
  try { (globalThis as any).location?.reload() } catch { /* 忽略 */ }
}

/* ==================== 事件 ==================== */

function fail(code: string): void {
  errCode.value = code; errExtra.value = ''
  stage.value = 'error'
}
function failCode(code: string, extra: string): void {
  errCode.value = code; errExtra.value = extra || ''
  stage.value = 'error'
}

function onEvent(e: NearbyEvent): void {
  if (!props.open || !e || !e.dir) return
  if (e.dir === 'send' && role.value === 'send') {
    if (e.state === 'waiting') {
      stage.value = 'waiting'
      note.value = e.note ? String(e.note) : ''
      if (e.bytes) sendBytes.value = Number(e.bytes) || 0
    } else if (e.state === 'request') {
      stage.value = 'request'
      codeVal.value = String(e.code || '')
      peerName.value = String(e.peer || '')
      note.value = ''
    } else if (e.state === 'sending') {
      stage.value = 'sending'
      txDone.value = Number(e.done) || 0
      txTotal.value = Number(e.total) || 0
      updateSpeed(txDone.value)
      note.value = ''
    } else if (e.state === 'done') {
      stage.value = 'done'
      if (e.bytes) txDone.value = Number(e.bytes) || txDone.value
    } else if (e.state === 'error') {
      fail(String(e.code || 'START'))
    }
  } else if (e.dir === 'recv' && role.value === 'recv') {
    if (e.state === 'scanning') {
      stage.value = 'scanning'
      note.value = e.note ? String(e.note) : ''
      if (!helpTimer) ensureHelpTimer()
    } else if (e.state === 'devices') {
      devices.value = Array.isArray(e.devices) ? e.devices : []
      if (devices.value.length > 0) { showHelp.value = false }
    } else if (e.state === 'code') {
      clearHelpTimer()
      stage.value = 'code'
      codeVal.value = String(e.code || '')
      peerName.value = String(e.peer || '')
      note.value = ''
    } else if (e.state === 'receiving') {
      stage.value = 'receiving'
      txDone.value = Number(e.done) || 0
      txTotal.value = Number(e.total) || 0
      updateSpeed(txDone.value)
    } else if (e.state === 'received') {
      clearHelpTimer()
      onReceived()
    } else if (e.state === 'error') {
      fail(String(e.code || 'interrupted'))
    }
  }
}

watch(() => props.open, (v) => {
  if (v) start()
  else cleanup()
})

onUnmounted(() => { cleanup() })
</script>

<template>
  <view v-if="open" class="nb-mask" @tap="closeNow" role="dialog" aria-modal="true">
    <view class="nb-sheet" @tap.stop>
      <view class="nb-head">
        <view>
          <text class="nb-en">{{ $t('eyebrow.backup') }}</text>
          <text class="nb-title">{{ $t('nb.title') }}</text>
        </view>
        <view class="nb-x" @tap="closeNow" role="button" :aria-label="$t('nb.closeA11y')">✕</view>
      </view>

      <!-- 角色常驻两枚：按本机状态预选，但不隐藏另一枚（旧机找不到发送 / 二手机要接收都不再卡） -->
      <view class="nb-tabs">
        <view class="nb-tab" :class="{ on: role === 'send', off: locked && role !== 'send' }" @tap="switchRole('send')" role="button">{{ $t('nb.tabSend') }}</view>
        <view class="nb-tab" :class="{ on: role === 'recv', off: locked && role !== 'recv' }" @tap="switchRole('recv')" role="button">{{ $t('nb.tabRecv') }}</view>
      </view>

      <!-- 网络环境常驻条：wifi / 流量·发送 / 流量·接收 / 无网络 -->
      <view class="nb-net" :class="{ warn: netKind !== 'wifi' }">
        <text class="nb-net-t">{{ netText }}</text>
      </view>

      <!-- ==================== 发送方 ==================== -->
      <template v-if="isSend">
        <view v-if="stage === 'packing'" class="nb-state">
          <text class="nb-lead">{{ $t('nb.preparing') }}</text>
          <text v-if="packTotal > 0 && packDone < packTotal" class="nb-sub">{{ $t('nb.packingN', [String(packDone + 1), String(packTotal)]) }}</text>
        </view>

        <view v-else-if="stage === 'request'" class="nb-state">
          <text class="nb-lead">{{ $t('nb.requestTitle') }}</text>
          <text v-if="peerName" class="nb-sub">{{ $t('nb.requestPeer', [peerName]) }}</text>
          <text class="nb-code-label">{{ $t('nb.codeIs') }}</text>
          <view class="nb-code">{{ codeVal }}</view>
          <text class="nb-sub center">{{ $t('nb.codeCheck') }}</text>
          <view class="nb-btn primary" @tap="onConfirmSend" role="button">{{ $t('nb.allowSend') }}</view>
          <view class="nb-btn ghost" @tap="onRejectSend" role="button">{{ $t('nb.denySend') }}</view>
        </view>

        <view v-else-if="stage === 'sending'" class="nb-state">
          <text class="nb-lead">{{ $t('nb.sending') }}</text>
          <view class="nb-bar"><view class="nb-bar-fill" :style="{ width: txPct + '%' }"></view></view>
          <text class="nb-sub">{{ txLine }}</text>
          <text class="nb-sub">{{ $t('nb.receivingSub') }}</text>
          <view class="nb-btn ghost" @tap="onCancelSend" role="button">{{ $t('nb.cancel') }}</view>
        </view>

        <view v-else-if="stage === 'done'" class="nb-state">
          <view class="nb-ok" aria-hidden="true">✓</view>
          <text class="nb-lead">{{ $t('nb.doneTitle') }}</text>
          <text class="nb-sub center">{{ $t('nb.doneSub') }}</text>
          <view class="nb-btn primary" @tap="closeNow" role="button">{{ $t('nb.doneBtn') }}</view>
        </view>

        <!-- 等待新手机（含刚准备完 / 对方取消后的说明） -->
        <view v-else-if="stage === 'waiting'" class="nb-state">
          <text class="nb-lead">{{ $t('nb.waiting') }}</text>
          <text class="nb-sub">{{ $t('nb.waitingSub') }}</text>
          <view class="nb-meta">
            <text class="nb-meta-t">{{ $t('nb.thisPhone', [myName || '—']) }}</text>
            <text class="nb-meta-s" v-if="sendBytes > 0">{{ fmtBytes(sendBytes) }}</text>
          </view>
          <text class="nb-sub">{{ $t('nb.goNewPhone') }}</text>
          <text v-if="sendNoteText" class="nb-note">{{ sendNoteText }}</text>
          <view class="nb-btn ghost" @tap="closeNow" role="button">{{ $t('nb.cancel') }}</view>
          <view class="nb-link" @tap="fallback('export')" role="button">{{ $t('nb.fallbackExport') }}</view>
        </view>

        <view v-else-if="stage === 'error'" class="nb-state">
          <text class="nb-lead">{{ $t('nb.errTitle') }}</text>
          <text class="nb-sub center">{{ errText }}</text>
          <view class="nb-btn primary" @tap="retrySend" role="button">{{ $t('nb.retrySend') }}</view>
          <view class="nb-link" @tap="fallback('export')" role="button">{{ $t('nb.fallbackExport') }}</view>
        </view>
      </template>

      <!-- ==================== 接收方 ==================== -->
      <template v-else>
        <view v-if="stage === 'scanning'" class="nb-state">
          <text class="nb-lead">{{ $t('nb.scanning') }}</text>
          <text class="nb-sub">{{ $t('nb.scanningSub') }}</text>

          <view v-if="devices.length > 0" class="nb-devs">
            <view v-for="d in devices" :key="d.id" class="nb-dev">
              <view class="nb-dev-main">
                <text class="nb-dev-tag">{{ $t('nb.oldPhoneTag') }}</text>
                <text class="nb-dev-name">{{ d.name }}</text>
                <text class="nb-dev-sub">{{ deviceLine(d) }}</text>
              </view>
              <view class="nb-dev-btn" @tap="pickDevice(d)" role="button">{{ $t('nb.takeThis') }}</view>
            </view>
          </view>
          <text v-else class="nb-sub">{{ $t('nb.scanningHotspotTip') }}</text>

          <text v-if="scanNoteText" class="nb-note">{{ scanNoteText }}</text>

          <view v-if="(showHelp || (helpDue && devices.length === 0))" class="nb-help">
            <text class="nb-help-t">{{ $t('nb.helpTitle') }}</text>
            <text class="nb-sub">{{ $t('nb.helpIntro') }}</text>
            <view class="nb-step">
              <text class="nb-num">1</text>
              <view class="nb-step-b"><text class="nb-step-t">{{ $t('nb.help1') }}</text><text class="nb-sub">{{ $t('nb.help1s') }}</text></view>
            </view>
            <view class="nb-step">
              <text class="nb-num">2</text>
              <view class="nb-step-b"><text class="nb-step-t">{{ $t('nb.help2') }}</text><text class="nb-sub">{{ $t('nb.help2s') }}</text></view>
            </view>
            <view class="nb-step">
              <text class="nb-num">3</text>
              <view class="nb-step-b"><text class="nb-step-t">{{ $t('nb.help3') }}</text><text class="nb-sub">{{ $t('nb.help3s') }}</text></view>
            </view>
            <text class="nb-tip">{{ $t('nb.helpTip1') }}</text>
            <text class="nb-tip">{{ $t('nb.helpTip2') }}</text>
            <text class="nb-tip">{{ $t('nb.scanningHotspotTip') }}</text>
            <view class="nb-btn primary" @tap="rescan" role="button">{{ $t('nb.retry') }}</view>
            <view class="nb-btn ghost" @tap="fallback('import')" role="button">{{ $t('nb.fallbackImport') }}</view>
          </view>
          <template v-else>
            <view v-if="devices.length > 0 || helpDue" class="nb-link" @tap="showHelp = !showHelp" role="button">{{ $t('nb.helpLink') }}</view>
            <view class="nb-btn ghost" @tap="fallback('import')" role="button">{{ $t('nb.fallbackImport') }}</view>
          </template>
        </view>

        <view v-else-if="stage === 'code'" class="nb-state">
          <text class="nb-lead">{{ $t('nb.codeTitle') }}</text>
          <text v-if="peerName" class="nb-sub">{{ $t('nb.requestPeer', [peerName]) }}</text>
          <template v-if="codeVal">
            <text class="nb-code-label">{{ $t('nb.codeSub') }}</text>
            <view class="nb-code">{{ codeVal }}</view>
            <text class="nb-sub center">{{ $t('nb.codeWait') }}</text>
          </template>
          <text v-else class="nb-sub center">{{ $t('nb.codeAsking') }}</text>
          <view class="nb-btn ghost" @tap="cancelCode" role="button">{{ $t('nb.cancel') }}</view>
        </view>

        <view v-else-if="stage === 'receiving'" class="nb-state">
          <text class="nb-lead">{{ $t('nb.receiving') }}</text>
          <view class="nb-bar"><view class="nb-bar-fill" :style="{ width: txPct + '%' }"></view></view>
          <text class="nb-sub">{{ txLine }}</text>
          <text class="nb-sub">{{ $t('nb.receivingSub') }}</text>
          <view class="nb-btn ghost" @tap="cancelReceiving" role="button">{{ $t('nb.cancel') }}</view>
        </view>

        <view v-else-if="stage === 'prep'" class="nb-state">
          <text class="nb-lead">{{ $t('nb.prepReceived') }}</text>
        </view>

        <view v-else-if="stage === 'summary' && recvPv" class="nb-state">
          <text class="nb-lead">{{ $t('nb.summaryTitle', [recvName || 'AI猫记备份.zip']) }}</text>
          <text class="nb-sub">{{ $t('nb.summaryMeta', [fmtBkTime(recvPv.at)]) }}</text>
          <view class="nb-prev">
            <text class="nb-prev-t">{{ summaryLine(recvPv) }}</text>
            <text v-if="recvMedia > 0" class="nb-prev-ok">{{ $t('nb.withMedia', [String(recvMedia)]) }}</text>
            <text v-else class="nb-prev-warn">{{ $t('nb.noMedia') }}</text>
          </view>
          <view class="nb-btn primary" @tap="doRecover" role="button">{{ $t('nb.restoreBtn') }}</view>
          <view class="nb-btn ghost" @tap="closeNow" role="button">{{ $t('nb.cancel') }}</view>
        </view>

        <view v-else-if="stage === 'restoring'" class="nb-state">
          <text class="nb-lead">{{ $t('nb.restoring') }}</text>
        </view>

        <view v-else-if="stage === 'restored' && doneInfo" class="nb-state">
          <view class="nb-ok" aria-hidden="true">✓</view>
          <text class="nb-lead">{{ $t('nb.restoredTitle') }}</text>
          <text class="nb-sub center">{{ $t('nb.restoredCount', [String(doneInfo.count)]) }}</text>
          <text v-if="doneInfo.ids > 0" class="nb-sub center">{{ $t('nb.restoredMedia', [String(doneInfo.ids)]) }}</text>
          <text v-else-if="doneInfo.hadPhotos" class="nb-sub center warn">{{ $t('bk2.doneMediaFail') }}</text>
          <text v-else class="nb-sub center">{{ $t('nb.restoredNoMedia') }}</text>
          <text v-if="doneInfo.noKey" class="nb-sub center warn">{{ $t('bk2.doneNoKey') }}</text>
          <view class="nb-btn primary" @tap="reloadApp" role="button">{{ $t('nb.restoredReload') }}</view>
        </view>

        <view v-else-if="stage === 'error'" class="nb-state">
          <text class="nb-lead">{{ $t('nb.errTitle') }}</text>
          <text class="nb-sub center">{{ errText }}</text>
          <view v-if="errCode !== 'NOSPACE'" class="nb-btn primary" @tap="errCode === 'GONE' ? rescan() : retryRecv()" role="button">
            {{ errCode === 'GONE' ? $t('nb.retry') : $t('nb.retrySend') }}
          </view>
          <view class="nb-link" @tap="fallback('import')" role="button">{{ $t('nb.fallbackImport') }}</view>
        </view>
      </template>
    </view>
  </view>
  <AppDialog ref="dlg" />
</template>

<style scoped>
.nb-mask { position: fixed; left: 0; right: 0; top: 0; bottom: 0; z-index: 1200; display: flex; align-items: center; justify-content: center; padding: 18px; box-sizing: border-box; background: rgba(33, 30, 26, .44); }
.nb-sheet { width: 100%; max-width: 372px; max-height: 86vh; overflow-y: auto; overscroll-behavior: contain; box-sizing: border-box; background: var(--paper); color: var(--ink); border: 1px solid var(--line); border-radius: 22px; padding: 18px 16px 16px; font-family: var(--sans); }
.nb-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
.nb-en { display: block; font: 600 10px/1.4 var(--mono); letter-spacing: 2px; color: var(--rust); }
.nb-title { display: block; margin-top: 2px; font: 600 20px/1.3 var(--serif); color: var(--ink); }
.nb-x { flex: none; width: 44px; height: 44px; margin: -10px -8px 0 0; display: flex; align-items: center; justify-content: center; font-size: 15px; color: var(--muted); }
.nb-tabs { display: flex; gap: 8px; margin-top: 10px; }
.nb-tab { flex: 1; min-height: 42px; box-sizing: border-box; display: flex; align-items: center; justify-content: center; padding: 4px 6px; border-radius: 12px; border: 1px solid var(--line); background: rgba(255,255,255,.5); font: 500 13px/1.3 var(--sans); color: var(--muted); text-align: center; }
.nb-tab.on { background: var(--ink); border-color: var(--ink); color: var(--paper); }
.nb-tab.off { opacity: .45; }
.nb-net { margin-top: 10px; padding: 8px 11px; border-radius: 10px; background: rgba(74, 122, 61, .10); border: 1px solid rgba(74, 122, 61, .22); }
.nb-net.warn { background: rgba(190, 120, 30, .12); border-color: rgba(190, 120, 30, .32); }
.nb-net-t { font: 500 12px/1.5 var(--sans); color: var(--ink); }
.nb-net.warn .nb-net-t { color: var(--rust-deep); }
.nb-state { margin-top: 12px; display: flex; flex-direction: column; gap: 8px; }
.nb-lead { text-align: center; font: 600 17px/1.4 var(--serif); color: var(--ink); }
.nb-sub { font: 400 12px/1.55 var(--sans); color: var(--muted); }
.nb-sub.center { text-align: center; }
.nb-sub.warn { color: var(--rust-deep); font-weight: 500; }
.nb-note { text-align: center; font: 500 12px/1.5 var(--sans); color: var(--rust-deep); }
.nb-code { margin: 4px 0; padding: 10px 0; border-radius: 14px; background: rgba(33, 30, 26, .07); text-align: center; font: 500 42px/1.15 var(--mono); letter-spacing: 10px; color: var(--ink); }
.nb-code-label { text-align: center; font: 400 12px/1.5 var(--sans); color: var(--muted); }
.nb-meta { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 9px 12px; border-radius: 12px; background: rgba(33, 30, 26, .05); }
.nb-meta-t { font: 500 12px/1.4 var(--sans); color: var(--ink); overflow-wrap: anywhere; }
.nb-meta-s { flex: none; font: 500 12px/1.4 var(--mono); color: var(--muted); }
.nb-btn { display: flex; align-items: center; justify-content: center; min-height: 46px; box-sizing: border-box; padding: 10px 12px; border-radius: 12px; border: 1px solid var(--line); font: 500 14px/1.35 var(--sans); text-align: center; }
.nb-btn.primary { background: var(--ink); border-color: var(--ink); color: var(--paper); }
.nb-btn.ghost { background: rgba(255,255,255,.5); color: var(--ink); }
.nb-btn:active { opacity: .8; }
.nb-link { text-align: center; padding: 8px 4px; font: 500 13px/1.4 var(--sans); color: var(--rust-deep); text-decoration: underline; text-underline-offset: 3px; }
.nb-ok { width: 54px; height: 54px; line-height: 54px; margin: 2px auto 0; border-radius: 50%; background: var(--rust); color: var(--paper); text-align: center; font-size: 26px; font-weight: 700; }
.nb-bar { height: 8px; border-radius: 999px; background: rgba(33, 30, 26, .08); overflow: hidden; }
.nb-bar-fill { height: 100%; background: var(--rust); border-radius: 999px; transition: width .2s linear; }
.nb-devs { display: flex; flex-direction: column; gap: 8px; }
.nb-dev { display: flex; align-items: center; gap: 10px; padding: 10px 11px; border-radius: 14px; border: 1px solid var(--line); background: rgba(255,255,255,.55); }
.nb-dev-main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.nb-dev-tag { font: 500 11px/1.3 var(--sans); color: var(--rust-deep); }
.nb-dev-name { font: 500 13px/1.4 var(--sans); color: var(--ink); overflow-wrap: anywhere; }
.nb-dev-sub { font: 400 11px/1.45 var(--sans); color: var(--muted); overflow-wrap: anywhere; }
.nb-dev-btn { flex: none; min-height: 40px; display: flex; align-items: center; padding: 8px 12px; border-radius: 10px; background: var(--ink); color: var(--paper); font: 500 12px/1.3 var(--sans); }
.nb-help { display: flex; flex-direction: column; gap: 7px; padding: 12px; border-radius: 14px; background: rgba(255,255,255,.55); border: 1px solid var(--line); }
.nb-help-t { font: 600 14px/1.4 var(--serif); color: var(--ink); }
.nb-step { display: flex; align-items: flex-start; gap: 8px; }
.nb-num { flex: none; width: 18px; height: 18px; margin-top: 2px; border-radius: 50%; background: rgba(33, 30, 26, .08); color: var(--ink); font: 500 11px/18px var(--mono); text-align: center; }
.nb-step-b { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.nb-step-t { font: 500 13px/1.45 var(--sans); color: var(--ink); }
.nb-tip { font: 400 11px/1.5 var(--sans); color: var(--faint); }
.nb-prev { display: flex; flex-direction: column; gap: 4px; padding: 10px 12px; border-radius: 12px; background: rgba(169, 80, 47, .06); border: 1px solid rgba(169, 80, 47, .2); }
.nb-prev-t { font: 400 12px/1.6 var(--sans); color: var(--ink); }
.nb-prev-ok { font: 500 12px/1.5 var(--sans); color: var(--rust-deep); }
.nb-prev-warn { font: 400 12px/1.5 var(--sans); color: var(--muted); }
</style>
