/**
 * health-pdf.ts —— 把观察记录导成 A4 PDF（多页）
 *
 * 为什么还要 PDF：图片方便发微信，但医生归档、打印、转给同事时 PDF 更合适
 * （一页页翻、能打印、文件名能带猫名和日期）。两个出口不冲突。
 *
 * 分工：
 *   前端负责"画"（canvas，视觉和 App 一致，已有摘要页的绘制能力），
 *   原生负责"排版"（PdfBridge 把每张图按 A4 塞好，不引 jsPDF、不嵌字体）。
 *
 * 页面顺序（就是医生翻病历的顺序）：
 *   1 概览（复用摘要页）→ 2..n 明细（按天，自动分页）→ 末页 照片
 *
 * 打印友好：纸色用近白（#faf7f0），双线框保留品牌感但不吃墨。
 */

import { t } from '../locale'

export type PdfGroup = {
  dayLabel: string
  items: { time: string; text: string; note?: string }[]
}

export type PdfPhoto = {
  img: HTMLImageElement
  tag: string
  day: string
}

export type PdfInput = {
  petName: string
  /** 概览页（已画好的 dataURL） */
  overview: string
  groups: PdfGroup[]
  photos: PdfPhoto[]
  disclaimer: string
  brand: string
  dateText: string
  /** 品种 · 年龄，如「中华田园猫 · 8岁7个月」。兽医最想先知道这个 */
  profileBrief?: string
  /** 化验数值页。有数据就多印一页——兽医拿到报告第一眼看的就是这页 */
  lab?: PdfLab
  /** 用药记录页。有在吃的药就多印一页：兽医会问"按时喂了吗" */
  meds?: PdfMeds
  /** 疫苗与驱虫页。兽医问诊第二句就是"疫苗打了吗、什么时候驱的虫" */
  vacc?: PdfVacc
}

export type PdfLabRow = {
  name: string
  value: string
  unit: string
  ref: string
  /** 上一次的值，没有就显示「—」 */
  prev?: string
  /** 短提示：偏高 / 偏低 / 连续上升 / 较上次升高 */
  flag?: string
  /** high 用锈色重标，warn 用锈色，none 灰 */
  flagLevel?: 'high' | 'warn' | 'none'
}

export type PdfLab = {
  /** 采样日期 */
  dateText: string
  clinic?: string
  rows: PdfLabRow[]
  /** 趋势说明，一行一条 */
  notes?: string[]
}

/* ===== 用药记录页 ===== */
export type PdfMedRow = {
  /** 药名（已截断到 12 字） */
  drug: string
  /** 频次原文，如「每天 3 次」 */
  freq: string
  /** 疗程天数，0 表示没写 */
  days: number
  /** 开始日期 MM/DD */
  startText?: string
  /** 按频次算的今天应喂次数 */
  need: number
  /** 今天的打卡次数 */
  given: number
}

export type PdfMedDay = {
  /** 今天 / 昨天 / 12-04 */
  label: string
  /** 当天打卡时刻，用两个空格连起来 */
  times: string
  /** 那天该喂几次（0 = 不按天算） */
  need: number
  /** 当天记了几次 */
  given: number
}

export type PdfMeds = {
  rows: PdfMedRow[]
  /** 近 7 天，新→旧 */
  days: PdfMedDay[]
  /** 一句话说明，通常为空 */
  notes?: string[]
}

/* ===== 疫苗与驱虫页 ===== */
export type PdfVacc = {
  /** 疫苗：猫三联 / 狂犬，针数与最近一次 */
  shots: Array<{ name: string; count: number; lastText: string }>
  /** 驱虫与日常护理：体内外驱虫等，只给最近一次 */
  care: Array<{ name: string; lastText: string }>
}

const PW = 1000
const PH = 1414          // A4 比例 1:1.414
const DPR = 2
const PAPER = '#faf7f0'
const INK = '#211e1a'
const FAINT = '#6b635a'
const RUST = '#a9502f'
const LINE = '#ddd5c6'

const FONT_T = '500 30px "Songti SC", "SimSun", serif'
const FONT_DAY = '600 26px "Songti SC", "SimSun", serif'
const FONT_BODY = '400 24px "Songti SC", "SimSun", serif'
const FONT_SM = '400 20px "Songti SC", "SimSun", serif'

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const out: string[] = []
  let cur = ''
  for (const ch of String(text || '')) {
    const test = cur + ch
    if (ctx.measureText(test).width > maxW && cur) { out.push(cur); cur = ch }
    else cur = test
  }
  if (cur) out.push(cur)
  return out
}

function newCanvas(): { cv: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  const cv = document.createElement('canvas')
  cv.width = PW * DPR
  cv.height = PH * DPR
  const ctx = cv.getContext('2d')
  if (!ctx) return null
  ctx.scale(DPR, DPR)
  ctx.fillStyle = PAPER
  ctx.fillRect(0, 0, PW, PH)
  ctx.strokeStyle = LINE
  ctx.lineWidth = 2
  ctx.strokeRect(28, 28, PW - 56, PH - 56)
  return { cv, ctx }
}

/** 页眉 + 页码，返回正文起始 y */
function header(
  ctx: CanvasRenderingContext2D,
  petName: string,
  subtitle: string,
  page: number,
  total: number,
  profileBrief = ''
): number {
  const L = 68
  ctx.fillStyle = RUST
  ctx.font = '500 20px "Georgia", serif'
  ctx.fillText('H E A L T H   L O G', L, 96)

  ctx.fillStyle = INK
  ctx.font = '700 46px "Songti SC", "SimSun", serif'
  ctx.fillText(petName, L, 148)

  // 品种和年龄单独一行：兽医接手第一件事就是问"多大了"，
  // 埋在副标题里会被跳过，所以给它独立的视觉位置。
  if (profileBrief) {
    ctx.fillStyle = RUST
    ctx.font = '600 22px "Songti SC", "SimSun", serif'
    ctx.fillText(profileBrief, L, 178)
  }

  ctx.fillStyle = FAINT
  ctx.font = FONT_SM
  ctx.fillText(subtitle, L, 206)

  ctx.fillStyle = FAINT
  ctx.textAlign = 'right'
  ctx.fillText(page + ' / ' + total, PW - 68, 148)
  ctx.textAlign = 'left'

  ctx.strokeStyle = LINE
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(L, 226)
  ctx.lineTo(PW - 68, 226)
  ctx.stroke()
  return 260
}

/** 页脚：免责 + 落款，必须在每一页——单页流出去也要带着 */
function footer(ctx: CanvasRenderingContext2D, disclaimer: string, brand: string) {
  const L = 68
  const maxW = PW - L * 2
  ctx.strokeStyle = LINE
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(L, PH - 108)
  ctx.lineTo(PW - 68, PH - 108)
  ctx.stroke()

  ctx.fillStyle = FAINT
  ctx.font = FONT_SM
  const dl = wrap(ctx, disclaimer, maxW)
  let dy = PH - 84
  dl.slice(0, 2).forEach(l => { ctx.fillText(l, L, dy); dy += 26 })

  ctx.fillStyle = RUST
  ctx.font = '500 20px "Songti SC", "SimSun", serif'
  ctx.textAlign = 'right'
  ctx.fillText(brand, PW - 68 - ctx.measureText(brand).width, PH - 46)
  ctx.textAlign = 'left'
}

/**
 * 化验数值页。
 *
 * 列：指标 / 本次 / 上次 / 参考区间 / 提示
 *
 * 为什么把「上次」也印上：
 *   兽医看单次值只能判断「现在正常不正常」；两列并排才能看出
 *   「在往上走还是往下走」。这正是递报告给他最有价值的地方。
 */
function renderLabPage(lab: PdfLab, petName: string, dateText: string, profileBrief: string,
                       disclaimer: string, brand: string, pageNo: number, total: number): string {
  const c = newCanvas()
  if (!c) return ''
  const ctx = c.ctx
  let y = header(ctx, petName, dateText + ' · ' + t('healthReport.subLab'), pageNo, total, profileBrief)
  const L = 68
  const R = PW - 68

  // 采集日期 · 医院
  ctx.fillStyle = FAINT
  ctx.font = FONT_SM
  ctx.fillText(lab.clinic ? lab.dateText + ' · ' + lab.clinic : lab.dateText, L, y)
  y += 42

  // 表头
  const C_NAME = L, C_VAL = L + 200, C_UNIT = L + 310, C_PREV = L + 400, C_REF = L + 500, C_FLAG = L + 682
  ctx.fillStyle = RUST
  ctx.font = FONT_SM
  ctx.fillText(t('healthReport.labColItem'), C_NAME, y)
  ctx.fillText(t('healthReport.labColThis'), C_VAL, y)
  ctx.fillText(t('healthReport.labColPrev'), C_PREV, y)
  ctx.fillText(t('healthReport.labColRef'), C_REF, y)
  ctx.fillText(t('healthReport.labColFlag'), C_FLAG, y)
  y += 12
  ctx.strokeStyle = LINE
  ctx.lineWidth = 1
  ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(R, y); ctx.stroke()
  y += 36

  // 数据行
  for (const r of lab.rows) {
    ctx.fillStyle = INK
    ctx.font = FONT_BODY
    ctx.fillText(r.name, C_NAME, y)

    // 本次值：超范围用锈色，正常用墨色
    ctx.fillStyle = r.flagLevel === 'high' ? RUST : INK
    ctx.font = FONT_DAY
    ctx.fillText(r.value, C_VAL, y)

    if (r.unit) {
      ctx.fillStyle = FAINT
      ctx.font = FONT_SM
      ctx.fillText(r.unit, C_UNIT, y)
    }

    ctx.fillStyle = FAINT
    ctx.font = FONT_BODY
    ctx.fillText(r.prev || '—', C_PREV, y)

    ctx.font = FONT_SM
    ctx.fillText(r.ref, C_REF, y)

    if (r.flag) {
      ctx.fillStyle = r.flagLevel === 'high' ? RUST : (r.flagLevel === 'warn' ? RUST : FAINT)
      ctx.font = FONT_SM
      ctx.fillText(r.flag, C_FLAG, y)
    }
    y += 40
    if (y > PH - 220) break   // 12 项刚好一页，防御性截断
  }

  // 趋势说明
  if (lab.notes && lab.notes.length) {
    y += 6
    ctx.strokeStyle = LINE
    ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(R, y); ctx.stroke()
    y += 32
    ctx.fillStyle = FAINT
    ctx.font = FONT_SM
    for (const n of lab.notes) {
      for (const ln of wrap(ctx, n, R - L)) { ctx.fillText(ln, L, y); y += 28 }
      y += 6
    }
  }

  // 参考区间来源声明：内置区间是"常用值"，不写这句会被当成医院的参考范围
  ctx.fillStyle = FAINT
  ctx.font = FONT_SM
  wrap(ctx, t('healthReport.labRefNote'), R - L)
    .slice(0, 2).forEach(l => { ctx.fillText(l, L, y); y += 28 })
  y += 8

  // 免责
  ctx.fillStyle = FAINT
  ctx.font = FONT_SM
  let dy = PH - 130
  wrap(ctx, disclaimer, R - L).slice(0, 3).forEach(l => { ctx.fillText(l, L, dy); dy += 26 })

  ctx.fillStyle = FAINT
  ctx.font = FONT_SM
  ctx.fillText(brand, R - ctx.measureText(brand).width, PH - 46)

  return c.cv.toDataURL('image/jpeg', 0.86)
}

/**
 * 用药记录页：现在在吃什么药、每天该喂几次、这几天记了几次。
 *
 * 为什么医生要这一页：他开的药，他想知道「有没有按时吃」。
 * 但我们只有用户主动打卡的记录——「喂了没记」是常事。
 * 所以全文只说「记了几次」，**绝不出现「漏服」「未遵医嘱」**：
 * App 没有资格认定主人没喂，只能如实说自己记了几笔。
 */
function renderMedsPage(meds: PdfMeds, petName: string, dateText: string, profileBrief: string,
                        disclaimer: string, brand: string, pageNo: number, total: number): string {
  const c = newCanvas()
  if (!c) return ''
  const ctx = c.ctx
  let y = header(ctx, petName, dateText + ' · ' + t('healthReport.subMeds'), pageNo, total, profileBrief)
  const L = 68
  const R = PW - 68

  // 表头
  const C_DRUG = L, C_FREQ = L + 268, C_COURSE = L + 424, C_START = L + 548, C_TODAY = L + 660
  ctx.fillStyle = RUST
  ctx.font = FONT_SM
  ctx.fillText(t('healthReport.medColDrug'), C_DRUG, y)
  ctx.fillText(t('healthReport.medColFreq'), C_FREQ, y)
  ctx.fillText(t('healthReport.medColCourse'), C_COURSE, y)
  ctx.fillText(t('healthReport.medColStart'), C_START, y)
  ctx.fillText(t('healthReport.medColToday'), C_TODAY, y)
  y += 12
  ctx.strokeStyle = LINE
  ctx.lineWidth = 1
  ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(R, y); ctx.stroke()
  y += 36

  // 每种药一行
  for (const r of meds.rows) {
    ctx.fillStyle = INK
    ctx.font = FONT_BODY
    ctx.fillText(r.drug, C_DRUG, y)

    ctx.fillStyle = FAINT
    ctx.font = FONT_SM
    ctx.fillText(r.freq || '—', C_FREQ, y)
    ctx.fillText(r.days ? t('healthReport.daysN', [r.days]) : '—', C_COURSE, y)
    ctx.fillText(r.startText || '—', C_START, y)

    // 今天记录：没记过用灰，记了用墨色。不出现"差几次"这种判断
    ctx.fillStyle = r.given > 0 ? INK : FAINT
    ctx.font = FONT_BODY
    const today = r.need ? t('healthReport.timesOfNeed', [r.given, r.need]) : t('healthReport.timesCount', [r.given])
    ctx.fillText(today, C_TODAY, y)
    y += 40
  }

  // 近 7 天逐日
  if (meds.days.length) {
    y += 16
    ctx.strokeStyle = LINE
    ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(R, y); ctx.stroke()
    y += 34

    ctx.fillStyle = RUST
    ctx.font = FONT_SM
    ctx.fillText(t('healthReport.medRecentTitle'), L, y)
    y += 34

    const C_DAY = L, C_TIMES = L + 150, C_N = L + 660
    for (const d of meds.days) {
      if (y > PH - 220) break      // 防御性截断：一页放不下就停
      ctx.fillStyle = INK
      ctx.font = FONT_BODY
      ctx.fillText(d.label, C_DAY, y)

      ctx.fillStyle = d.given ? INK : FAINT
      ctx.font = FONT_SM
      ctx.fillText(d.times || '—', C_TIMES, y)

      ctx.fillStyle = d.given ? FAINT : FAINT
      ctx.font = FONT_SM
      ctx.fillText(d.need ? t('healthReport.timesOfNeed', [d.given, d.need]) : t('healthReport.timesCount', [d.given]), C_N, y)
      y += 34
    }

    // 口径说明：这句话必须留着，否则医生会把空白读成"没喂"
    y += 8
    ctx.fillStyle = FAINT
    ctx.font = FONT_SM
    for (const ln of wrap(ctx, t('healthReport.medBlankNote'), R - L)) {
      ctx.fillText(ln, L, y); y += 26
    }
  }

  if (meds.notes && meds.notes.length) {
    y += 10
    ctx.fillStyle = FAINT
    ctx.font = FONT_SM
    for (const n of meds.notes) {
      for (const ln of wrap(ctx, n, R - L)) { ctx.fillText(ln, L, y); y += 28 }
      y += 6
    }
  }

  // 免责
  ctx.fillStyle = FAINT
  ctx.font = FONT_SM
  let dy = PH - 130
  wrap(ctx, disclaimer, R - L).slice(0, 3).forEach(l => { ctx.fillText(l, L, dy); dy += 26 })

  ctx.fillStyle = FAINT
  ctx.font = FONT_SM
  ctx.fillText(brand, R - ctx.measureText(brand).width, PH - 46)

  return c.cv.toDataURL('image/jpeg', 0.86)
}

/**
 * 疫苗与驱虫页。
 *
 * 兽医问诊的前两句通常是「疫苗打了吗」「什么时候驱的虫」——比化验还早。
 * 只印最近一次和针数：一长串历史对医生没用，他要的是"现在处于什么状态"。
 * 没有记录时整页不生成（没打过 ≠ 打没打不知道，不印比印一堆破折号诚实）。
 */
function renderVaccPage(v: PdfVacc, petName: string, dateText: string, profileBrief: string,
                        disclaimer: string, brand: string, pageNo: number, total: number): string {
  const c = newCanvas()
  if (!c) return ''
  const ctx = c.ctx
  let y = header(ctx, petName, dateText + ' · ' + t('healthReport.subVacc'), pageNo, total, profileBrief)
  const L = 68
  const R = PW - 68

  if (v.shots.length) {
    ctx.fillStyle = RUST
    ctx.font = FONT_SM
    ctx.fillText(t('healthReport.vaccSection'), L, y)
    y += 34

    const C_NAME = L, C_TOTAL = L + 240, C_LAST = L + 380
    ctx.fillStyle = FAINT
    ctx.font = FONT_SM
    ctx.fillText(t('healthReport.vaccSection'), C_NAME, y)
    ctx.fillText(t('healthReport.vaccColTotal'), C_TOTAL, y)
    ctx.fillText(t('healthReport.vaccColLast'), C_LAST, y)
    y += 12
    ctx.strokeStyle = LINE
    ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(R, y); ctx.stroke()
    y += 34

    for (const s of v.shots) {
      ctx.fillStyle = INK
      ctx.font = FONT_BODY
      ctx.fillText(s.name, C_NAME, y)
      ctx.fillStyle = FAINT
      ctx.font = FONT_SM
      ctx.fillText(t('healthReport.vaccShotsUnit', [s.count]), C_TOTAL, y)
      ctx.fillStyle = INK
      ctx.font = FONT_BODY
      ctx.fillText(s.lastText, C_LAST, y)
      y += 40
    }
    y += 18
  }

  if (v.care.length) {
    ctx.fillStyle = RUST
    ctx.font = FONT_SM
    ctx.fillText(t('healthReport.vaccCareTitle'), L, y)
    y += 34

    const C_NAME = L, C_LAST = L + 380
    ctx.fillStyle = FAINT
    ctx.font = FONT_SM
    ctx.fillText(t('healthReport.vaccCareCol'), C_NAME, y)
    ctx.fillText(t('healthReport.vaccColLast'), C_LAST, y)
    y += 12
    ctx.strokeStyle = LINE
    ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(R, y); ctx.stroke()
    y += 34

    for (const r of v.care) {
      if (y > PH - 220) break
      ctx.fillStyle = INK
      ctx.font = FONT_BODY
      ctx.fillText(r.name, C_NAME, y)
      ctx.fillStyle = FAINT
      ctx.font = FONT_SM
      ctx.fillText(r.lastText, C_LAST, y)
      y += 40
    }
  }

  // 口径说明：空白不代表没做，只是没记进 App
  y += 14
  ctx.fillStyle = FAINT
  ctx.font = FONT_SM
  for (const ln of wrap(ctx, t('healthReport.vaccBlankNote'), R - L)) {
    ctx.fillText(ln, L, y); y += 26
  }

  ctx.fillStyle = FAINT
  ctx.font = FONT_SM
  let dy = PH - 130
  wrap(ctx, disclaimer, R - L).slice(0, 3).forEach(l => { ctx.fillText(l, L, dy); dy += 26 })

  ctx.fillStyle = FAINT
  ctx.font = FONT_SM
  ctx.fillText(brand, R - ctx.measureText(brand).width, PH - 46)

  return c.cv.toDataURL('image/jpeg', 0.86)
}
function renderTimelinePages(groups: PdfGroup[], petName: string, dateText: string, profileBrief: string,
                              disclaimer: string, brand: string, startPage: number): string[] {
  // 先把所有"行"摊平，行类型决定高度：day 标题 / 条目 / 备注行
  type Row = { type: 'day' | 'item'; h: number; day?: string; time?: string; text?: string; note?: string }
  const rows: Row[] = []
  const mctx = document.createElement('canvas').getContext('2d')
  if (!mctx) return []
  mctx.font = FONT_BODY
  // 时间列固定占 80：20px 字号下 "11:02" 约 46 宽，34 的缩进会被正文压住（实测踩过）
  const TIME_COL = 80
  const bodyW = PW - 68 * 2 - TIME_COL

  for (const g of groups) {
    rows.push({ type: 'day', h: 52, day: g.dayLabel })
    for (const it of g.items) {
      const lines = wrap(mctx, it.text, bodyW)
      let h = Math.max(1, lines.length) * 34 + 10
      if (it.note) {
        mctx.font = FONT_SM
        h += Math.min(2, wrap(mctx, it.note, bodyW).length) * 28
        mctx.font = FONT_BODY
      }
      rows.push({ type: 'item', h, time: it.time, text: it.text, note: it.note })
    }
  }
  if (!rows.length) return []

  // 分页：正文可用高度 = 页底免责线 - 页眉
  const TOP = 236
  const BOTTOM = PH - 130
  const pages: Row[][] = []
  let cur: Row[] = []
  let used = 0
  for (const r of rows) {
    // 一天标题不能孤零零留在页尾
    const need = r.h + (r.type === 'day' ? 40 : 0)
    if (cur.length && used + need > BOTTOM - TOP) {
      pages.push(cur); cur = []; used = 0
    }
    cur.push(r); used += r.h
  }
  if (cur.length) pages.push(cur)

  const total = startPage + pages.length - 1
  const out: string[] = []
  pages.forEach((pageRows, i) => {
    const c = newCanvas()
    if (!c) return
    let y = header(c.ctx, petName, dateText + ' · ' + t('healthReport.subTimeline'), startPage + i, total, profileBrief)
    const L = 68
    for (const r of pageRows) {
      if (r.type === 'day') {
        c.ctx.fillStyle = RUST
        c.ctx.font = FONT_DAY
        c.ctx.fillText(r.day || '', L, y + 26)
        y += 52
      } else {
        c.ctx.fillStyle = FAINT
        c.ctx.font = FONT_SM
        c.ctx.fillText(r.time || '', L, y + 20)

        c.ctx.fillStyle = INK
        c.ctx.font = FONT_BODY
        const lines = wrap(c.ctx, r.text || '', bodyW)
        lines.forEach(l => { c.ctx.fillText(l, L + TIME_COL, y + 20); y += 34 })
        y += 10

        if (r.note) {
          c.ctx.fillStyle = FAINT
          c.ctx.font = FONT_SM
          wrap(c.ctx, r.note, bodyW).slice(0, 2).forEach(l => {
            c.ctx.fillText(l, L + TIME_COL, y + 16); y += 28
          })
        }
      }
    }
    footer(c.ctx, disclaimer, brand)
    out.push(c.cv.toDataURL('image/png'))
  })
  return out
}

/** 照片页：3 列网格，每张带标签和日期——医生看图要知道这是什么 */
function renderPhotoPages(photos: PdfPhoto[], petName: string, dateText: string, profileBrief: string,
                          disclaimer: string, brand: string, startPage: number): string[] {
  if (!photos.length) return []
  const PER_PAGE = 6
  const totalPages = Math.ceil(photos.length / PER_PAGE)
  const out: string[] = []
  for (let p = 0; p < totalPages; p++) {
    const c = newCanvas()
    if (!c) return out
    let y = header(c.ctx, petName, dateText + ' · ' + t('healthReport.subPhoto'), startPage + p, startPage + totalPages - 1, profileBrief)
    const L = 68
    const cellW = (PW - L * 2 - 24 * 2) / 3
    const cellH = cellW
    const slice = photos.slice(p * PER_PAGE, p * PER_PAGE + PER_PAGE)
    slice.forEach((ph, i) => {
      const col = i % 3
      const row = Math.floor(i / 3)
      const x = L + col * (cellW + 24)
      const top = y + row * (cellH + 74)
      try {
        // 居中裁切填满方形，避免变形
        const s = Math.min(ph.img.width, ph.img.height)
        const sx = (ph.img.width - s) / 2
        const sy = (ph.img.height - s) / 2
        c.ctx.drawImage(ph.img, sx, sy, s, s, x, top, cellW, cellH)
        c.ctx.strokeStyle = LINE
        c.ctx.lineWidth = 1.5
        c.ctx.strokeRect(x, top, cellW, cellH)
      } catch { /* 单张画失败不影响整页 */ }

      c.ctx.fillStyle = INK
      c.ctx.font = FONT_SM
      c.ctx.fillText(ph.tag, x, top + cellH + 26)
      c.ctx.fillStyle = FAINT
      c.ctx.fillText(ph.day, x, top + cellH + 52)
    })
    footer(c.ctx, disclaimer, brand)
    out.push(c.cv.toDataURL('image/png'))
  }
  return out
}

/**
 * 组装并导出。返回 content:// URI（成功）或空串。
 * 没装原生桥（H5 预览）时返回空串——调用方提示"仅 App 内可导出"。
 */
export function exportHealthPdf(input: PdfInput): Promise<{ ok: boolean; uri: string }> {
  const fail = { ok: false, uri: '' }
  try {
    const pages: string[] = []
    if (input.overview) pages.push(input.overview)

    // 附加页次序：概览 → 化验 → 用药 → 时间线 → 照片。
    // 页码不能再用三元硬编码了，多加一页就会连环错位。
    const hasLab = !!(input.lab && input.lab.rows.length)
    const hasMeds = !!(input.meds && input.meds.rows.length)
    const hasVacc = !!(input.vacc && (input.vacc.shots.length || input.vacc.care.length))
    const extra = (hasLab ? 1 : 0) + (hasMeds ? 1 : 0) + (hasVacc ? 1 : 0)
    const timelineStart = 2 + extra

    const timeline = renderTimelinePages(
      input.groups, input.petName, input.dateText, input.profileBrief || '',
      input.disclaimer, input.brand, timelineStart
    )

    // 化验页紧跟概览：兽医翻到第二页就该看到数值，不该翻到最后
    if (hasLab) {
      let labPage = ''
      try {
        labPage = renderLabPage(
          input.lab!, input.petName, input.dateText, input.profileBrief || '',
          input.disclaimer, input.brand, 2, timelineStart + timeline.length - 1
        )
      } catch { labPage = '' }
      if (labPage) pages.push(labPage)
    }
    // 用药页排在化验后：先看"查出了什么"，再看"这几天吃了什么"
    if (hasMeds) {
      let medsPage = ''
      try {
        medsPage = renderMedsPage(
          input.meds!, input.petName, input.dateText, input.profileBrief || '',
          input.disclaimer, input.brand, hasLab ? 3 : 2, timelineStart + timeline.length - 1
        )
      } catch { medsPage = '' }
      if (medsPage) pages.push(medsPage)
    }
    // 疫苗与驱虫排在用药后：翻完"查了什么、吃了什么"，再看"打过什么针"。
    // 每张附加页**单独兜住异常**：一页画失败不该让整份病历导不出来。
    // （实测过：疫苗页里一个错就把整份 PDF 变成"导出失败"，用户什么也拿不到。）
    if (hasVacc) {
      let vaccPage = ''
      try {
        vaccPage = renderVaccPage(
          input.vacc!, input.petName, input.dateText, input.profileBrief || '',
          input.disclaimer, input.brand, 2 + (hasLab ? 1 : 0) + (hasMeds ? 1 : 0),
          timelineStart + timeline.length - 1
        )
      } catch { vaccPage = '' }
      if (vaccPage) pages.push(vaccPage)
    }
    pages.push(...timeline)

    const photoPages = renderPhotoPages(
      input.photos, input.petName, input.dateText, input.profileBrief || '',
      input.disclaimer, input.brand, timelineStart + timeline.length
    )
    pages.push(...photoPages)

    if (!pages.length) return Promise.resolve(fail)

    const bridge = (globalThis as any).NativePdf
    if (!bridge || typeof bridge.savePdf !== 'function') return Promise.resolve(fail)

    // 文件名给医生看的：中文 + 日期，别用 maoyu-health-xxx 这种内部命名。
    // 同一天重复导出会覆盖同一份（原生侧按名字查重），不会堆一串 (1)(2)(3)
    const d = new Date()
    const stamp = d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0')
    const safeName = t('healthReport.filePrefix') + (input.petName || t('healthReport.petFallback')).replace(/[\\/:*?"<>|]/g, '') + '-' + stamp
    const uri = bridge.savePdf(JSON.stringify(pages), safeName)
    if (!uri) return Promise.resolve(fail)
    return Promise.resolve({ ok: true, uri })
  } catch {
    return Promise.resolve(fail)
  }
}

/** 分享已导出的 PDF */
export function shareHealthPdf(uri: string, title: string, text: string): boolean {
  const bridge = (globalThis as any).NativePdf
  if (!bridge || typeof bridge.sharePdf !== 'function' || !uri) return false
  try { return !!bridge.sharePdf(uri, title, text) } catch { return false }
}
