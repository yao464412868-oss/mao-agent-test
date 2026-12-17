/**
 * health-report.ts —— 把观察记录画成一张"给医生看"的图
 *
 * 为什么不做成流水账：
 *   医生问诊有固定顺序（主诉 → 现病史 → 饮食 → 用药），按这个结构排，
 *   医生扫一眼就懂；堆一堆"10:20 拉稀"的时间戳，医生得自己重新整理。
 *
 * 保存走 NativeSave.savePng（真写 MediaStore），不是 uni.saveImageToPhotosAlbum——
 * 后者在这套自建 WebView 壳里是空实现，会"假成功"。这是踩过的坑。
 *
 * 画布 1000×1500（约 2:3），2 倍密度。米纸主题，和 App 一致。
 */

import { t } from '../locale'

export type ReportInput = {
  petName: string
  /** 品种 · 年龄，如「中华田园猫 · 8岁7个月」。兽医第一眼要看这个 */
  profileBrief?: string
  complaint: string
  days: number
  symptomLines: string[]      // 已按语言拼好的「呕吐 3 次」这类行
  stoolLines: string[]        // 「08-12 · 5/7」
  appetiteLine: string
  /** 日常状态汇总（饮水/排便/精神），有记录才显示 */
  dailyLines: string[]
  weightLines: string[]
  medLine: string
  /** 就诊记录（"12/05 某某医院"） */
  visitLines: string[]
  dangerLines: string[]
  date: string
  /** 免责文案，按语言传入 */
  disclaimer: string
  /** 落款品牌，便于传播 */
  brand: string
  /**
   * 照片（已加载成 HTMLImageElement 的数组，最多 2 张）。
   * 便便/精神面貌的照片对兽医的价值高于任何文字描述，所以摘要要带图。
   * 传 Image 而不是 URL：canvas 的 drawImage 必须等图加载完才能画，
   * 加载这一步由调用方 await，绘制函数保持同步。
   */
  photos?: HTMLImageElement[]
  /** 记录覆盖：「11/29–12/10（12 天），其中 9 天有记录」——汇总必须带分母 */
  coverageLine?: string
  /** 生命体征最新一次：体温/呼吸/心率 */
  vitalLine?: string
  /** 用药与依从：事实句，不出百分比 */
  medSummaryLines?: string[]
  /** 医嘱要求（观察 N 天等）：医生写的，不是我们生成的判断 */
  orderLines?: string[]
  /** 疫苗 / 驱虫最近一次 */
  vaccLine?: string
  /** 末尾留白给医生写查体与诊断（医生愿意在上面写字，这张纸才有用） */
  blankForDoctor?: boolean
}

const W = 1000
const DPR = 2
/** 高度按内容量动态算：内容少时不要留一大片空白（实测固定 1500 时半页是空的） */
const H_MIN = 900
const H_MAX = 1700

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const lines: string[] = []
  let cur = ''
  for (const ch of String(text || '')) {
    const test = cur + ch
    if (ctx.measureText(test).width > maxW && cur) { lines.push(cur); cur = ch }
    else cur = test
  }
  if (cur) lines.push(cur)
  return lines
}

/** 画一张摘要，返回 dataURL；失败返回空串 */
export function renderHealthReport(d: ReportInput): string {
  try {
    // 先用临时 canvas 精确测量：每个小节几行、主诉几行、免责几行。
    // 固定高度在内容少时半页空白、内容多时和免责重叠——两头都不对。
    const mctx = document.createElement('canvas').getContext('2d')
    if (!mctx) return ''
    const measureW = W - 136

    const countLines = (text: string, font: string, width = measureW) => {
      mctx.font = font
      return wrap(mctx, text, width).length
    }
    const FONT_BODY = '400 26px "Songti SC", "SimSun", serif'

    let bodyH = 0
    const sections: { title: string; items: string[] }[] = []
    if (d.symptomLines.length) sections.push({ title: t('healthReport.secSymptoms'), items: d.symptomLines })
    if (d.stoolLines.length) sections.push({ title: t('healthReport.secStool'), items: d.stoolLines })
    if (d.appetiteLine) sections.push({ title: t('healthReport.secAppetite'), items: [d.appetiteLine] })
    if (d.dailyLines.length) sections.push({ title: t('healthReport.secDaily'), items: d.dailyLines })
    if (d.weightLines.length) sections.push({ title: t('healthReport.secWeight'), items: d.weightLines })
    if (d.medLine) sections.push({ title: t('healthReport.secMed'), items: [d.medLine] })
    if (d.visitLines.length) sections.push({ title: t('healthReport.secVisit'), items: d.visitLines })
    if (d.dangerLines.length) sections.push({ title: t('healthReport.secWatch'), items: d.dangerLines })
    if (d.medSummaryLines && d.medSummaryLines.length) {
      sections.push({ title: t('healthReport.secMedSummary'), items: d.medSummaryLines })
    }
    if (d.orderLines && d.orderLines.length) {
      sections.push({ title: t('healthReport.secOrders'), items: d.orderLines })
    }

    for (const s of sections) {
      bodyH += 64  // 小节标题 + 分隔线 + 间距
      for (const it of s.items.slice(0, 6)) {
        bodyH += Math.max(1, countLines(it, FONT_BODY)) * 38
      }
      bodyH += 6
    }
    const complaintH = d.complaint ? Math.min(3, countLines(d.complaint, '500 30px "Songti SC", "SimSun", serif')) * 42 + 16 : 0
    const disclaimerH = Math.min(3, countLines(d.disclaimer, '400 20px "Songti SC", "SimSun", serif')) * 28
    // 照片行：两张并排，每张 300×300，占约 340（含标题和间距）
    const photoH = (d.photos && d.photos.length) ? 380 : 0
    // 覆盖行 / 体征行 / 疫苗行各算一行；留白块固定 200
    const extraLineH = (d.coverageLine ? 44 : 0) + (d.vitalLine ? 44 : 0) + (d.vaccLine ? 44 : 0)
    const blankH = d.blankForDoctor ? 158 : 0
    // 头部固定 340；底部免责 + 落款留 150
    const H = Math.min(2100, Math.max(H_MIN, 340 + complaintH + bodyH + photoH + extraLineH + blankH + disclaimerH + 150))

    const cv = document.createElement('canvas')
    cv.width = W * DPR
    cv.height = H * DPR
    const ctx = cv.getContext('2d')
    if (!ctx) return ''
    ctx.scale(DPR, DPR)

    const paper = '#f3eee4', ink = '#211e1a', faint = '#6b635a', rust = '#a9502f', line = '#d9d1c2'

    ctx.fillStyle = paper
    ctx.fillRect(0, 0, W, H)
    ctx.strokeStyle = line
    ctx.lineWidth = 2
    ctx.strokeRect(28, 28, W - 56, H - 56)

    let y = 96
    const L = 68          // 左边距
    const maxW = W - L * 2

    // 刊头
    ctx.fillStyle = rust
    ctx.font = '500 24px "Georgia", serif'
    ctx.fillText('H E A L T H   L O G', L, y)
    ctx.fillStyle = faint
    ctx.font = '400 22px "Georgia", serif'
    ctx.textAlign = 'right'
    ctx.fillText(d.date, W - L, y)
    ctx.textAlign = 'left'
    y += 26
    ctx.strokeStyle = line
    ctx.lineWidth = 1
    ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(W - L, y); ctx.stroke()
    y += 56

    // 猫名 + 观察天数
    ctx.fillStyle = ink
    ctx.font = '500 46px "Songti SC", "STSong", "SimSun", serif'
    ctx.fillText(d.petName, L, y)
    ctx.fillStyle = faint
    ctx.font = '400 24px "Songti SC", "SimSun", serif'
    ctx.textAlign = 'right'
    ctx.fillText(d.days > 0 ? t('healthReport.daysObserved', [d.days]) : '', W - L, y)
    ctx.textAlign = 'left'
    y += 34

    // 品种 · 年龄单独一行：兽医接手先问「多大了」，这是报告的必备背景
    if (d.profileBrief) {
      ctx.fillStyle = rust
      ctx.font = '500 26px "Songti SC", "STSong", "SimSun", serif'
      ctx.fillText(d.profileBrief, L, y)
      y += 8
    }

    y += 46

    // 主诉（大字号，医生第一眼看的）
    if (d.complaint) {
      ctx.fillStyle = rust
      ctx.font = '500 30px "Songti SC", "SimSun", serif'
      const cl = wrap(ctx, d.complaint, maxW)
      cl.slice(0, 3).forEach(l => { ctx.fillText(l, L, y); y += 42 })
      y += 16
    }

    // 记录覆盖：紧跟主诉。没有分母的「呕吐 3 次」医生无从判断
    if (d.coverageLine) {
      ctx.fillStyle = faint
      ctx.font = '400 24px "Songti SC", "SimSun", serif'
      const ls = wrap(ctx, d.coverageLine, maxW)
      ls.slice(0, 2).forEach(l => { ctx.fillText(l, L, y); y += 40 })
      y += 10
    }

    /** 小节标题 */
    const section = (title: string) => {
      y += 10
      ctx.fillStyle = faint
      ctx.font = '500 22px "Georgia", serif'
      ctx.fillText(title, L, y)
      y += 14
      ctx.strokeStyle = line
      ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(W - L, y); ctx.stroke()
      y += 34
    }
    /** 正文行 */
    const rows = (items: string[], max = 6) => {
      ctx.fillStyle = ink
      ctx.font = '400 26px "Songti SC", "SimSun", serif'
      for (const it of items.slice(0, max)) {
        const ls = wrap(ctx, it, maxW)
        for (const l of ls.slice(0, 2)) { ctx.fillText(l, L, y); y += 38 }
      }
      if (!items.length) {
        ctx.fillStyle = faint
        ctx.fillText('—', L, y); y += 38
      }
      y += 6
    }

    if (d.symptomLines.length) { section(t('healthReport.secSymptoms')); rows(d.symptomLines, 6) }
    if (d.stoolLines.length) { section(t('healthReport.secStool')); rows(d.stoolLines, 6) }
    if (d.appetiteLine) { section(t('healthReport.secAppetite')); rows([d.appetiteLine], 1) }
    if (d.dailyLines.length) { section(t('healthReport.secDaily')); rows(d.dailyLines, 4) }
    if (d.weightLines.length) { section(t('healthReport.secWeight')); rows(d.weightLines, 4) }
    if (d.medLine) { section(t('healthReport.secMed')); rows([d.medLine], 1) }
    if (d.visitLines.length) { section(t('healthReport.secVisit')); rows(d.visitLines, 4) }
    if (d.medSummaryLines && d.medSummaryLines.length) {
      section(t('healthReport.secMedSummary'))
      rows(d.medSummaryLines, 5)
    }
    if (d.orderLines && d.orderLines.length) {
      section(t('healthReport.secOrders'))
      rows(d.orderLines, 4)
    }
    if (d.vitalLine) { section(t('healthReport.secVitals')); rows([d.vitalLine], 1) }
    if (d.vaccLine) { section(t('healthReport.secVaccine')); rows([d.vaccLine], 1) }
    if (d.dangerLines.length) {
      section(t('healthReport.secWatch'))
      ctx.fillStyle = rust
      ctx.font = '400 26px "Songti SC", "SimSun", serif'
      for (const it of d.dangerLines.slice(0, 3)) {
        const ls = wrap(ctx, '· ' + it, maxW)
        for (const l of ls.slice(0, 2)) { ctx.fillText(l, L, y); y += 38 }
      }
      y += 6
    }

    // 留给医生的空白：查体、触诊、诊断、下次复查 —— 医生愿意在这张纸上写字，它才有用
    if (d.blankForDoctor) {
      section(t('healthReport.secForVet'))
      /* 一块大空白 + 三条实线，看起来像"该填的没填"，不像"请你填"。
         改成两条更浅的线，标题右侧写清这块是干什么的 —— 省 50px，观感也正了。 */
      ctx.fillStyle = faint
      ctx.font = '400 18px "Songti SC", "SimSun", serif'
      ctx.textAlign = 'right'
      ctx.fillText(t('healthReport.vetBlankHint'), W - L, y - 44)
      ctx.textAlign = 'left'
      ctx.strokeStyle = '#e2dbcc'
      ctx.lineWidth = 0.7
      for (let i = 0; i < 2; i++) {
        y += 40
        ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(L + maxW, y); ctx.stroke()
      }
      y += 22
    }

    // 照片：最多 2 张并排，裁成正方形，圆角
    const photos = (d.photos || []).slice(0, 2)
    if (photos.length) {
      section(t('healthReport.secPhoto'))
      const gap = 24
      const size = Math.min(300, Math.floor((maxW - gap) / 2))
      photos.forEach((img, idx) => {
        const x = L + idx * (size + gap)
        const iw = img.naturalWidth || img.width || 1
        const ih = img.naturalHeight || img.height || 1
        // 居中裁切，避免拉伸变形（便便照片变形就没法看了）
        const side = Math.min(iw, ih)
        const sx = (iw - side) / 2
        const sy = (ih - side) / 2
        try {
          ctx.save()
          ctx.beginPath()
          const r = 16
          ctx.moveTo(x + r, y)
          ctx.arcTo(x + size, y, x + size, y + size, r)
          ctx.arcTo(x + size, y + size, x, y + size, r)
          ctx.arcTo(x, y + size, x, y, r)
          ctx.arcTo(x, y, x + size, y, r)
          ctx.closePath()
          ctx.clip()
          ctx.drawImage(img, sx, sy, side, side, x, y, size, size)
          ctx.restore()
        } catch { /* 单张失败不影响整张图 */ }
      })
      y += size + 20
    }

    // 免责：必须留在画面上，跟着图一起传播
    ctx.fillStyle = faint
    ctx.font = '400 20px "Songti SC", "SimSun", serif'
    const dl = wrap(ctx, d.disclaimer, maxW)
    let dy = H - 118
    dl.slice(0, 3).forEach(l => { ctx.fillText(l, L, dy); dy += 28 })

    // 落款
    ctx.fillStyle = rust
    ctx.font = '500 22px "Songti SC", "SimSun", serif'
    ctx.fillText(d.brand, L, H - 58)

    return cv.toDataURL('image/png')
  } catch {
    return ''
  }
}

/**
 * 分享给医生：先存相册拿 content:// URI，再交给系统分享面板。
 * 顺序不能反——分享要的是 content URI，而 savePng 是唯一能拿到它的入口。
 */
export function shareHealthReport(dataURL: string, title: string, text: string): Promise<boolean> {
  const share = (globalThis as any).NativeShare
  const save = (globalThis as any).NativeSave
  if (!share || typeof share.shareUri !== 'function' || !save || typeof save.savePng !== 'function') {
    return Promise.resolve(false)
  }
  try {
    const uri = save.savePng(dataURL, 'maoyu-health-' + Date.now())
    if (!uri) return Promise.resolve(false)
    const r = share.shareUri(uri, title, text)
    return Promise.resolve(!!r)
  } catch { return Promise.resolve(false) }
}

/** 存相册。真成功返回 true；失败 false（不假装） */
export function saveHealthReport(dataURL: string): Promise<boolean> {
  if (!dataURL) return Promise.resolve(false)
  const bridge = (globalThis as any).NativeSave
  if (bridge && typeof bridge.savePng === 'function') {
    try {
      const uri = bridge.savePng(dataURL, 'maoyu-health-' + Date.now())
      return Promise.resolve(!!uri)
    } catch { return Promise.resolve(false) }
  }
  // H5 预览：下载
  try {
    const a = document.createElement('a')
    a.href = dataURL
    a.download = 'maoyu-health-' + Date.now() + '.png'
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    return Promise.resolve(true)
  } catch { return Promise.resolve(false) }
}
