/**
 * diary-card.ts —— 把「这周的小结」画成一张能存相册 / 分享的图（B2 周记卡）
 *
 * 保存走 NativeSave.savePng（真写 MediaStore 相册），和健康报告同一套路；
 * 没有桥的纯 H5 退回浏览器下载；失败如实返回 false（不假装成功）。
 * 画布 1000 宽、2 倍密度（2000px 输出），米纸 + 锈红，和 App / 健康报告同一视觉。
 */
import { currentLocale } from '../locale'

export type DiaryCardDay = { date: string; text: string }
export type DiaryCardInput = {
  title: string
  subtitle: string
  lines: string[]
  days: DiaryCardDay[]
  brand: string
  foot: string
}

const W = 1000
const DPR = 2

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const out: string[] = []
  let cur = ''
  for (const ch of String(text || '')) {
    if (ch === '\n') { out.push(cur); cur = ''; continue }
    const next = cur + ch
    if (ctx.measureText(next).width > maxW && cur) { out.push(cur); cur = ch } else cur = next
  }
  if (cur) out.push(cur)
  return out.length ? out : ['']
}

export function renderDiaryCard(input: DiaryCardInput): string {
  try {
    const cv = document.createElement('canvas')
    const ctx0 = cv.getContext('2d')
    if (!ctx0) return ''
    const paper = '#f6f1e7'
    const ink = '#211e1a'
    const muted = '#6f665b'
    const rust = '#a9502f'
    const line = '#e2d9c8'
    const L = 84
    const maxW = W - L * 2
    const days = (input.days || []).slice(0, 3)
    const hant = currentLocale() === 'zh-Hant'
    const SANS = hant ? '"PingFang TC","Microsoft JhengHei",sans-serif' : '"PingFang SC","Microsoft YaHei",sans-serif'
    const SERIF = hant ? '"Songti TC","MingLiU",serif' : '"Songti SC","SimSun",serif'

    // 先量一遍高度
    const measure = (ctx: CanvasRenderingContext2D) => {
      let y = 110
      y += 78 // title
      ctx.font = '400 26px ' + SANS
      y += wrap(ctx, input.subtitle, maxW).length * 38 + 22
      y += 2 // divider
      y += 40
      ctx.font = '500 31px ' + SANS
      for (const ln of input.lines || []) y += wrap(ctx, '· ' + ln, maxW).length * 48 + 10
      if (days.length) {
        y += 22
        y += 44
        for (const d of days) {
          ctx.font = '600 25px ' + SANS
          y += 40
          ctx.font = '400 31px ' + SERIF
          y += wrap(ctx, d.text, maxW - 24).length * 46 + 20
        }
      }
      y += 26
      ctx.font = '400 22px ' + SANS
      y += wrap(ctx, input.foot, maxW).length * 32 + 34
      y += 52
      return Math.round(y)
    }

    let H = measure(ctx0)
    if (H < 900) H = 900
    cv.width = W * DPR
    cv.height = H * DPR
    const ctx = cv.getContext('2d')!
    ctx.scale(DPR, DPR)

    // 纸底 + 细边框
    ctx.fillStyle = paper
    ctx.fillRect(0, 0, W, H)
    ctx.strokeStyle = 'rgba(169,80,47,.26)'
    ctx.lineWidth = 2
    rr(ctx, 26, 26, W - 52, H - 52, 22)
    ctx.stroke()

    let y = 110
    ctx.fillStyle = rust
    ctx.font = '600 22px "Courier New",monospace'
    ctx.fillText('WEEKLY · DIARY', L, y - 46)
    ctx.fillStyle = ink
    ctx.font = '700 54px ' + SERIF
    ctx.fillText(input.title, L, y + 18)
    y += 78
    ctx.fillStyle = muted
    ctx.font = '400 26px ' + SANS
    for (const l of wrap(ctx, input.subtitle, maxW)) { ctx.fillText(l, L, y); y += 38 }
    y += 22
    ctx.strokeStyle = line
    ctx.lineWidth = 2
    ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(W - L, y); ctx.stroke()
    y += 40

    ctx.fillStyle = ink
    ctx.font = '500 31px ' + SANS
    for (const ln of input.lines || []) {
      const ls = wrap(ctx, '· ' + ln, maxW)
      for (const s of ls) { ctx.fillText(s, L, y); y += 48 }
      y += 10
    }

    if (days.length) {
      y += 22
      ctx.fillStyle = rust
      ctx.font = '600 22px "Courier New",monospace'
      ctx.fillText('LAST DAYS', L, y)
      y += 44
      for (const d of days) {
        ctx.fillStyle = rust
        ctx.font = '600 25px ' + SANS
        y += 26
        ctx.fillText(d.date, L, y)
        y += 14
        ctx.fillStyle = ink
        ctx.font = '400 31px ' + SERIF
        for (const s of wrap(ctx, d.text, maxW - 24)) { y += 40; ctx.fillText(s, L + 14, y) }
        y += 20
      }
    }

    y += 26
    ctx.fillStyle = muted
    ctx.font = '400 22px ' + SANS
    for (const l of wrap(ctx, input.foot, maxW)) { ctx.fillText(l, L, y); y += 32 }
    y += 34
    ctx.fillStyle = rust
    ctx.font = '500 26px ' + SERIF
    ctx.fillText(input.brand, L, Math.min(y, H - 54))

    return cv.toDataURL('image/png')
  } catch { return '' }
}

/* ==================== 通用「小结卡」（月账单 / 7 天对比）：标题 + 副标 + 条目 + 两列行 ==================== */
export type InfoCardInput = {
  title: string
  subtitle: string
  lines: string[]
  rows?: { l: string; r: string }[]
  brand: string
  foot: string
}
export function renderInfoCard(input: InfoCardInput): string {
  try {
    const cv = document.createElement('canvas')
    const ctx0 = cv.getContext('2d')
    if (!ctx0) return ''
    const paper = '#f6f1e7', ink = '#211e1a', muted = '#6f665b', rust = '#a9502f', line = '#e2d9c8'
    const L = 84, maxW = W - L * 2
    const hant = currentLocale() === 'zh-Hant'
    const SANS = hant ? '"PingFang TC","Microsoft JhengHei",sans-serif' : '"PingFang SC","Microsoft YaHei",sans-serif'
    const SERIF = hant ? '"Songti TC","MingLiU",serif' : '"Songti SC","SimSun",serif'
    const rows = (input.rows || []).slice(0, 6)
    const measure = (ctx: CanvasRenderingContext2D) => {
      let y = 110 + 78
      ctx.font = '400 26px ' + SANS
      y += wrap(ctx, input.subtitle, maxW).length * 38 + 22 + 2 + 40
      ctx.font = '500 31px ' + SANS
      for (const ln of input.lines || []) y += wrap(ctx, '· ' + ln, maxW).length * 48 + 10
      if (rows.length) {
        y += 18
        for (const r of rows) {
          ctx.font = '500 29px ' + SERIF
          const rr = wrap(ctx, r.r, maxW * 0.52)
          y += Math.max(58, rr.length * 42 + 18)
        }
      }
      y += 26
      ctx.font = '400 22px ' + SANS
      y += wrap(ctx, input.foot, maxW).length * 32 + 34 + 52
      return Math.round(y)
    }
    let H = measure(ctx0)
    if (H < 860) H = 860
    cv.width = W * DPR; cv.height = H * DPR
    const ctx = cv.getContext('2d')!
    ctx.scale(DPR, DPR)
    ctx.fillStyle = paper; ctx.fillRect(0, 0, W, H)
    ctx.strokeStyle = 'rgba(169,80,47,.26)'; ctx.lineWidth = 2
    rr(ctx, 26, 26, W - 52, H - 52, 22); ctx.stroke()

    let y = 110
    ctx.fillStyle = rust; ctx.font = '600 22px "Courier New",monospace'
    ctx.fillText('AI MAOJI · CARD', L, y - 46)
    ctx.fillStyle = ink; ctx.font = '700 54px ' + SERIF
    ctx.fillText(input.title, L, y + 18)
    y += 78
    ctx.fillStyle = muted; ctx.font = '400 26px ' + SANS
    for (const l of wrap(ctx, input.subtitle, maxW)) { ctx.fillText(l, L, y); y += 38 }
    y += 22
    ctx.strokeStyle = line; ctx.lineWidth = 2
    ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(W - L, y); ctx.stroke()
    y += 40

    ctx.fillStyle = ink; ctx.font = '500 31px ' + SANS
    for (const ln of input.lines || []) {
      for (const s of wrap(ctx, '· ' + ln, maxW)) { ctx.fillText(s, L, y); y += 48 }
      y += 10
    }
    if (rows.length) {
      y += 18
      for (const r of rows) {
        ctx.strokeStyle = line; ctx.lineWidth = 1
        ctx.beginPath(); ctx.moveTo(L, y - 34); ctx.lineTo(W - L, y - 34); ctx.stroke()
        ctx.fillStyle = muted; ctx.font = '400 27px ' + SANS
        ctx.fillText(r.l, L, y)
        ctx.fillStyle = ink; ctx.font = '600 29px ' + SERIF
        const ls = wrap(ctx, r.r, maxW * 0.52)
        let ry = y
        for (const s of ls) {
          const w = ctx.measureText(s).width
          ctx.fillText(s, W - L - w, ry)
          ry += 42
        }
        y = Math.max(y + 30, ry)
      }
    }
    y += 26
    ctx.fillStyle = muted; ctx.font = '400 22px ' + SANS
    for (const l of wrap(ctx, input.foot, maxW)) { ctx.fillText(l, L, y); y += 32 }
    y += 34
    ctx.fillStyle = rust; ctx.font = '500 26px ' + SERIF
    ctx.fillText(input.brand, L, Math.min(y, H - 54))
    return cv.toDataURL('image/png')
  } catch { return '' }
}

/** 存相册：真写成功才 true */
export function saveDiaryCard(dataURL: string): Promise<boolean> {
  if (!dataURL) return Promise.resolve(false)
  const bridge = (globalThis as any).NativeSave
  if (bridge && typeof bridge.savePng === 'function') {
    try {
      const uri = bridge.savePng(dataURL, 'maoyu-diary-' + Date.now())
      return Promise.resolve(!!uri)
    } catch { return Promise.resolve(false) }
  }
  try {
    const a = document.createElement('a')
    a.href = dataURL
    a.download = 'AI猫记-周记-' + Date.now() + '.png'
    document.body.appendChild(a); a.click(); document.body.removeChild(a)
    return Promise.resolve(true)
  } catch { return Promise.resolve(false) }
}

/** 分享：先存相册拿 content:// URI，再交系统分享面板（顺序不能反） */
export function shareDiaryCard(dataURL: string, title: string, text: string): Promise<boolean> {
  const share = (globalThis as any).NativeShare
  const save = (globalThis as any).NativeSave
  if (!dataURL || !share || typeof share.shareUri !== 'function' || !save || typeof save.savePng !== 'function') {
    return Promise.resolve(false)
  }
  try {
    const uri = save.savePng(dataURL, 'maoyu-diary-' + Date.now())
    if (!uri) return Promise.resolve(false)
    return Promise.resolve(!!share.shareUri(uri, title, text))
  } catch { return Promise.resolve(false) }
}
