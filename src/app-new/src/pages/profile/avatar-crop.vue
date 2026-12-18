<template>
  <view class="crop">
    <view class="crop-nav">
      <text role="button" class="nav-btn" @tap="cancel">{{ $t('common.cancel') }}</text>
      <text class="nav-title">{{ $t('nav.avatar') }}</text>
      <text class="nav-btn done" :class="{ busy: busy }" @tap="confirm" role="button" :aria-busy="busy">{{ busy ? $t('profile.t64') : $t('profile.t65') }}</text>
    </view>

    <view class="crop-body">
      <view v-if="loading" class="crop-loading" role="status" aria-live="polite"><text>{{ $t('profile.t66') }}</text></view>
      <template v-else>
      <view
        class="crop-hole" :style="holeStyle"
        role="application" :aria-label="$t('a11y.cropHint')"
        @touchstart.stop.prevent="onStart"
        @touchmove.stop.prevent="onMove"
        @touchend.stop.prevent="onEnd"
        @touchcancel.stop.prevent="onEnd"
      >
        <image v-if="src" class="crop-img" :src="src" :style="imgStyle" mode="scaleToFill" aria-hidden="true" />
        <view class="crop-ring" aria-hidden="true"></view>
      </view>
      <text class="crop-tip">{{ $t('profile.t67') }}</text>
      <!-- 实际显示尺寸的预览：头像在档案页只有 96rpx，缩太狠在预览里立刻看得出来 -->
      <view class="crop-real">
        <view class="crop-preview">
          <image v-if="src" class="crop-preview-img" :src="src" :style="previewImgStyle" mode="scaleToFill" :aria-label="$t('a11y.avatarPreview')" />
        </view>
        <text class="crop-real-txt">{{ $t('profile.t68') }}</text>
      </view>
      <view class="crop-repick" @tap="repick">{{ $t('profile.t69') }}</view>
      </template>
    </view>

    <!-- 导出用画布：挪到屏幕外，不能用 display:none，否则 App 端绘制全黑 -->
    <canvas
      canvas-id="crop-out" id="crop-out" class="crop-canvas"
      :style="{ width: AVATAR_SIZE + 'px', height: AVATAR_SIZE + 'px' }"
    ></canvas>
    <!-- 归一化用画布：把 4000×3000 的原图先降到 1600，再进裁剪 -->
    <canvas
      canvas-id="crop-pre" id="crop-pre" class="crop-canvas"
      :style="{ width: preW + 'px', height: preH + 'px' }"
    ></canvas>
  </view>
</template>

<script setup lang="ts">
import { say } from '../../locale'
/**
 * avatar-crop.vue —— 1:1 头像裁剪
 *
 * 为什么自己写手势不用 movable-view：
 *   movable-view 的 scale 以元素中心为原点，锚点缩放（双指中间那个点保持不动）
 *   做不出来，用户会觉得「一放大图就跑了」。自己算矩阵只多 40 行，但行为可控，
 *   而且 canvas 导出能直接复用同一套变换，做到「所见即所得」。
 *
 * 坐标模型（全程只有一个）：
 *   D      = 取景圆直径（CSS px）
 *   bw,bh  = 图片短边正好等于 D 时的尺寸（基准尺寸）
 *   s      = 用户缩放倍数，下限 1（再小就露白），上限 4
 *   tx,ty  = 图片中心相对取景圆中心的偏移
 *   CSS：  translate(-50%,-50%) translate(tx,ty) scale(s)
 *   canvas：drawImage(img, (D-bw*s)/2+tx, (D-bh*s)/2+ty, bw*s, bh*s) 再整体乘 640/D
 */
import { ref, computed, getCurrentInstance, onMounted, nextTick } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { AVATAR_SIZE, AVATAR_QUALITY, commitAvatar, isH5, needRotate } from '../../services/avatar'

const inst = getCurrentInstance()
const src = ref('')
const petId = ref('')
const busy = ref(false)
const loading = ref(false)
/** 归一化画布的瞬时尺寸（绘制前必须先把 canvas 设成目标尺寸，否则 App 端画不上） */
const preW = ref(1)
const preH = ref(1)

/**
 * 进裁剪前的长边上限。
 * 为什么不直接拿原图裁：手机直拍 4000×3000 = 12MP，单张 RGBA 就 48MB，
 * 加解码缓冲在低端安卓和 iOS 的 canvas 上会直接出白图（不是报错，是静默白）。
 * 640 输出留 1600 输入 = 2.5 倍余量，视觉上看不出差别。
 */
const MAX_CROP_INPUT = 1600

/* ---------- 尺寸 ---------- */
const winW = ref(375)
const D = computed(() => Math.min(winW.value - 72, 400))
const holeStyle = computed(() => ({ width: D.value + 'px', height: D.value + 'px' }))

/* ---------- 变换状态 ---------- */
const ow = ref(0)
const oh = ref(0)
const s = ref(1)
const tx = ref(0)
const ty = ref(0)
const dragging = ref(false)

/** 短边贴满 D 的基准尺寸 */
const bw = computed(() => (ow.value && oh.value ? ow.value * (D.value / Math.min(ow.value, oh.value)) : 0))
const bh = computed(() => (ow.value && oh.value ? oh.value * (D.value / Math.min(ow.value, oh.value)) : 0))

const imgStyle = computed(() => ({
  width: bw.value + 'px',
  height: bh.value + 'px',
  transform: `translate(-50%,-50%) translate(${tx.value}px,${ty.value}px) scale(${s.value})`,
  transition: dragging.value ? 'none' : 'transform .18s cubic-bezier(.22,.7,.3,1)'
}))

/** 预览圆直径：等于档案页里那个 96rpx 头像（390 屏下 48px） */
const PREVIEW_PX = 48
const previewImgStyle = computed(() => {
  const k = PREVIEW_PX / D.value
  return {
    width: bw.value * k + 'px',
    height: bh.value * k + 'px',
    transform: `translate(-50%,-50%) translate(${tx.value * k}px,${ty.value * k}px) scale(${s.value})`
  }
})

/** 图片必须完全盖住取景圆，否则角落会露白 */
function clamp(): void {
  const maxTx = Math.max(0, (bw.value * s.value - D.value) / 2)
  const maxTy = Math.max(0, (bh.value * s.value - D.value) / 2)
  tx.value = Math.max(-maxTx, Math.min(maxTx, tx.value))
  ty.value = Math.max(-maxTy, Math.min(maxTy, ty.value))
}

/* ---------- 手势 ---------- */
let mode: 'none' | 'drag' | 'pinch' = 'none'
let startX = 0, startY = 0, startTx = 0, startTy = 0
let startDist = 0, startS = 1
let cx = 0, cy = 0          // 取景圆中心的屏幕坐标
let lastTap = 0, tapX = 0, tapY = 0

function dist(a: any, b: any): number {
  const dx = a.clientX - b.clientX
  const dy = a.clientY - b.clientY
  return Math.sqrt(dx * dx + dy * dy) || 1
}

function measure(): void {
  uni.createSelectorQuery().in(inst?.proxy as any)
    .select('.crop-hole').boundingClientRect((r: any) => {
      if (r) { cx = r.left + r.width / 2; cy = r.top + r.height / 2 }
    }).exec()
}

function onStart(e: any): void {
  const t = e.touches || []
  if (t.length === 1) {
    mode = 'drag'
    startX = t[0].clientX; startY = t[0].clientY
    startTx = tx.value; startTy = ty.value
    dragging.value = true
  } else if (t.length >= 2) {
    mode = 'pinch'
    startDist = dist(t[0], t[1])
    startS = s.value
    startTx = tx.value; startTy = ty.value
    dragging.value = true
  }
}

function onMove(e: any): void {
  const t = e.touches || []
  if (mode === 'drag' && t.length === 1) {
    tx.value = startTx + (t[0].clientX - startX)
    ty.value = startTy + (t[0].clientY - startY)
    clamp()
  } else if (mode === 'pinch' && t.length >= 2) {
    const ns = Math.max(1, Math.min(4, startS * (dist(t[0], t[1]) / startDist)))
    // 锚点 = 两指中点；让它下面的那一点在缩放前后保持不动
    const mx = (t[0].clientX + t[1].clientX) / 2 - cx
    const my = (t[0].clientY + t[1].clientY) / 2 - cy
    const k = ns / startS
    tx.value = mx - (mx - startTx) * k
    ty.value = my - (my - startTy) * k
    s.value = ns
    clamp()
  }
}

function onEnd(e: any): void {
  const t = (e.changedTouches || [])[0]
  if (mode === 'drag' && t) {
    const now = Date.now()
    const moved = Math.abs(t.clientX - tapX) + Math.abs(t.clientY - tapY)
    if (now - lastTap < 300 && moved < 12) {
      // 双击在「看全图」和「放大 2x」之间切，给单手用户一个不用双指的入口
      if (s.value > 1.05) reset()
      else { s.value = 2; clamp() }
      lastTap = 0
    }
    else { lastTap = now; tapX = t.clientX; tapY = t.clientY }
  }
  mode = 'none'
  dragging.value = false
}

function reset(): void {
  s.value = 1; tx.value = 0; ty.value = 0
}

/* ---------- 载入 ---------- */
async function loadInfo(path: string): Promise<{ w: number; h: number } | null> {
  if (isH5()) {
    return new Promise(resolve => {
      const img = new Image()
      img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight })
      img.onerror = () => resolve(null)
      img.src = path
    })
  }
  return new Promise(resolve => {
    ;(uni as any).getImageInfo({
      src: path,
      success: (r: any) => resolve({ w: Number(r.width) || 0, h: Number(r.height) || 0 }),
      fail: () => resolve(null)
    })
  })
}

/**
 * 归一化：把超尺寸原图降到长边 1600，并顺手把「解码器没转的 90°」转正。
 *
 * 为什么必须重绘：手机直拍 4000×3000 = 12MP，单张 RGBA 就 48MB，低端安卓和 iOS
 * 的 canvas 会直接静默出白图（不报错）。640 输出留 1600 输入 = 2.5 倍余量。
 *
 * 为什么要在这里转 EXIF 方向：见 avatar.ts 的 needRotate 注释。转完输出的是
 * 「像素已经正」的新图，后续 <image> 显示与 canvas 导出都不可能再分歧。
 */
async function normalize(path: string, w: number, h: number, o: number): Promise<string | null> {
  const k = Math.min(1, MAX_CROP_INPUT / Math.max(w, h))
  const sw = Math.max(1, Math.round(w * k))
  const sh = Math.max(1, Math.round(h * k))
  // 转了 90° 的画布要交换宽高
  const rot = o === 6 || o === 8
  const tw = rot ? sh : sw
  const th = rot ? sw : sh

  preW.value = tw
  preH.value = th
  await nextTick()

  // 旋转逻辑两端共用。注意 source 类型不同：H5 的 drawImage 只认 Image/Canvas 对象，
  // 传字符串会抛 TypeError，而且异常发生在 onload 回调里、Promise 捕不到 —— 页面会永久 loading。
  const place = (ctx: any, source: any) => {
    ctx.save()
    if (o === 6) { ctx.translate(tw, 0); ctx.rotate(Math.PI / 2) }
    else if (o === 8) { ctx.translate(0, th); ctx.rotate(-Math.PI / 2) }
    ctx.drawImage(source, 0, 0, w, h, 0, 0, sw, sh)
    ctx.restore()
  }

  if (isH5()) {
    return new Promise(resolve => {
      const img = new Image()
      img.onload = () => {
        try {
          const c = document.createElement('canvas')
          c.width = tw; c.height = th
          const ctx = c.getContext('2d')
          if (!ctx) { resolve(null); return }
          ctx.fillStyle = '#ffffff'
          ctx.fillRect(0, 0, tw, th)
          place(ctx, img)
          resolve(c.toDataURL('image/jpeg', 0.9))
        } catch { resolve(null) }
      }
      img.onerror = () => resolve(null)
      img.src = path
    })
  }

  return new Promise(resolve => {
    try {
      const ctx: any = (uni as any).createCanvasContext('crop-pre', inst?.proxy)
      ctx.setFillStyle('#ffffff')
      ctx.fillRect(0, 0, tw, th)
      place(ctx, path)
      ctx.draw(false, () => {
        setTimeout(() => {
          ;(uni as any).canvasToTempFilePath({
            canvasId: 'crop-pre',
            x: 0, y: 0, width: tw, height: th,
            destWidth: tw, destHeight: th,
            fileType: 'jpg', quality: 0.9,
            success: (r: any) => resolve(r.tempFilePath),
            fail: () => resolve(null)
          }, inst?.proxy)
        }, 120)
      })
    } catch { resolve(null) }
  })
}

async function useSource(path: string): Promise<void> {
  loading.value = true
  try {
    let p = path
    const info = await loadInfo(p)
    if (!info || !info.w) {
      uni.showToast({ title: say('toast.t096'), icon: 'none' })
      return
    }
    let fw = info.w, fh = info.h
    // 需要降采样、或这张图需要在画布里转方向——任一成立就归一化一次
    const turn = await needRotate(p, info.w, info.h)
    if (Math.max(info.w, info.h) > MAX_CROP_INPUT || turn) {
      const small = await normalize(p, info.w, info.h, turn)
      if (small) {
        const i2 = await loadInfo(small)
        if (i2 && i2.w) {
          p = small
          fw = i2.w; fh = i2.h
        }
      }
      // 归一化失败也不阻断：原尺寸直接裁，风险是低端机白图，但总比进不去强
    }
    src.value = p
    ow.value = fw
    oh.value = fh
    reset()
    await nextTick()
    measure()
  } finally {
    loading.value = false
  }
}

onLoad((q: any) => {
  petId.value = decodeURIComponent(q?.petId || '')
  const p = decodeURIComponent(q?.src || '')
  if (p) void useSource(p)
})

onMounted(() => {
  try {
    winW.value = uni.getSystemInfoSync().windowWidth || 375
  } catch { /* 保底 375 */ }
})

/* ---------- 导出 ---------- */

/** H5：裸 DOM canvas，一次绘制出 dataURL */
function exportH5(): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      try {
        const c = document.createElement('canvas')
        c.width = AVATAR_SIZE; c.height = AVATAR_SIZE
        const ctx = c.getContext('2d')
        if (!ctx) { reject(new Error('no ctx')); return }
        // 先铺白：原图若带透明通道，JPEG 会把透明处变黑
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE)
        const k = AVATAR_SIZE / D.value
        const dw = bw.value * s.value
        const dh = bh.value * s.value
        ctx.drawImage(img, (D.value - dw) / 2 * k + tx.value * k, (D.value - dh) / 2 * k + ty.value * k, dw * k, dh * k)
        resolve(c.toDataURL('image/jpeg', AVATAR_QUALITY))
      } catch (e) { reject(e) }
    }
    img.onerror = () => reject(new Error('load fail'))
    img.src = src.value
  })
}

/** App：canvas-id 绘制 + canvasToTempFilePath */
function exportApp(): Promise<string> {
  return new Promise((resolve, reject) => {
    const ctx = (uni as any).createCanvasContext('crop-out', inst?.proxy)
    const k = AVATAR_SIZE / D.value
    const dw = bw.value * s.value
    const dh = bh.value * s.value
    ctx.setFillStyle('#ffffff')
    ctx.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE)
    ctx.drawImage(src.value, (D.value - dw) / 2 * k + tx.value * k, (D.value - dh) / 2 * k + ty.value * k, dw * k, dh * k)
    ctx.draw(false, () => {
      setTimeout(() => {
        ;(uni as any).canvasToTempFilePath({
          canvasId: 'crop-out',
          x: 0, y: 0, width: AVATAR_SIZE, height: AVATAR_SIZE,
          destWidth: AVATAR_SIZE, destHeight: AVATAR_SIZE,
          fileType: 'jpg', quality: AVATAR_QUALITY,
          success: (r: any) => resolve(r.tempFilePath),
          fail: () => reject(new Error('canvas fail'))
        }, inst?.proxy)
      }, 120)
    })
  })
}

/** 正常是从档案页跳进来的，返回一定有栈；万一被直接打开（调试/深链），回 tabBar 而不是卡死 */
function goBack(): void {
  const stack = getCurrentPages()
  if (stack.length > 1) uni.navigateBack()
  else uni.switchTab({ url: '/pages/profile/profile' })
}

async function confirm(): Promise<void> {
  if (busy.value || !src.value) return
  busy.value = true
  try {
    const out = isH5() ? await exportH5() : await exportApp()
    const meta = await commitAvatar(petId.value, out, ow.value, oh.value)
    if (!meta) { uni.showToast({ title: say('toast.t006'), icon: 'none' }); return }
    uni.$emit('avatar:changed', petId.value)
    goBack()
  } catch {
    uni.showToast({ title: say('toast.t024'), icon: 'none' })
  } finally {
    busy.value = false
  }
}

function cancel(): void { goBack() }

async function repick(): Promise<void> {
  const p = await new Promise<string | null>(resolve => {
    ;(uni as any).chooseImage({
      count: 1, sizeType: ['original'], sourceType: ['camera', 'album'],
      success: (r: any) => resolve(r?.tempFilePaths?.[0] || null),
      fail: () => resolve(null)
    })
  })
  if (p) void useSource(p)
}
</script>

<style scoped>
.crop {
  position: fixed;
  inset: 0;
  display: flex;
  flex-direction: column;
  background: #1d1a16;
  color: #f3eee4;
}
.crop-nav {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: calc(env(safe-area-inset-top) + 20rpx) 32rpx 16rpx;
}
.nav-btn {
  min-height: 88rpx;
  display: flex;
  align-items: center;
  padding: 0 8rpx;
  font: 400 max(28rpx, 12px)/1 var(--sans, sans-serif);
  color: rgba(243, 238, 228, .72);
}
.nav-btn.done { color: #e8a87c; font-weight: 600; }
.nav-btn.busy { opacity: .5; }
.nav-title { font: 600 max(30rpx, 12px)/1 var(--serif, serif); letter-spacing: 2rpx; }

.crop-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 36rpx;
  padding-bottom: 60rpx;
}
.crop-hole {
  position: relative;
  overflow: hidden;
  border-radius: 50%;
  background: #2a251f;
  /* 圆外压暗：用超大阴影而不是再叠一层遮罩，少一个 DOM */
  box-shadow: 0 0 0 100vmax rgba(0, 0, 0, .55);
}
.crop-img {
  position: absolute;
  left: 50%;
  top: 50%;
  will-change: transform;
}
.crop-ring {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  border: 2rpx solid rgba(243, 238, 228, .38);
  pointer-events: none;
}
.crop-tip { font: 400 max(24rpx, 11px)/1.4 var(--sans, sans-serif); color: rgba(243, 238, 228, .75); }
/* 实际显示尺寸预览 */
.crop-real { display: flex; align-items: center; gap: 16rpx; }
.crop-preview {
  position: relative;
  width: 96rpx; height: 96rpx;
  border-radius: 50%;
  overflow: hidden;
  background: #2a251f;
  border: 2rpx solid rgba(243, 238, 228, .28);
}
.crop-preview-img { position: absolute; left: 50%; top: 50%; }
.crop-real-txt { font: 400 max(22rpx, 11px)/1.3 var(--sans, sans-serif); color: rgba(243, 238, 228, .48); }
.crop-loading {
  display: flex; align-items: center; justify-content: center;
  min-height: 400rpx;
}
.crop-loading text { font: 400 max(26rpx, 11px)/1 var(--sans, sans-serif); color: rgba(243, 238, 228, .55); }
.crop-repick {
  min-height: 88rpx;
  display: flex;
  align-items: center;
  padding: 0 40rpx;
  border-radius: 999rpx;
  border: 2rpx solid rgba(243, 238, 228, .25);
  font: 400 max(26rpx, 11px)/1 var(--sans, sans-serif);
  color: rgba(243, 238, 228, .82);
}
.crop-canvas {
  position: fixed;
  left: -4000px;
  top: -4000px;
  opacity: 0;
}
</style>
