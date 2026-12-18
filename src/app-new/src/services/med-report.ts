/**
 * med-report.ts —— 把「这一周喂得怎么样」导出去
 *
 * 两个出口，用的是同一份 WeekRow 数据：
 *   weekReportText()  给微信/短信：纯文字，按药分组，直接说哪天没记
 *   drawWeekReport()  给医生看：750 宽的 PNG，版式跟 App 一致
 *
 * 为什么两条都要：文字能直接粘进微信（医生收得到），图片能当面出示（看得懂）。
 * 截图也能用，但截出来带状态栏和底部 tab，发给医生不体面。
 *
 * 合规不放松：图/文字都带来源声明。这是主人手动记的，不是仪器采的，
 * 不能让它看起来像一份客观的用药依从性报告。
 */

import type { WeekRow } from './prescription'
import { currentLocale, t } from '../locale'

/** 12/05 */
function md(ymd: string): string {
  const p = ymd.split('-')
  return p[1] + '/' + p[2]
}

/** 2026-12-05 → 12/05 */
function rangeLabel(rows: WeekRow[]): string {
  const first = rows[0]?.cells[0]?.ymd
  const last = rows[0]?.cells[rows[0].cells.length - 1]?.ymd
  if (!first || !last) return ''
  return md(first) + '–' + md(last)
}

/* ==================== 一、纯文字（微信 / 短信） ==================== */

/**
 * 微信里等宽字体不保证，所以不画表格，改成「按药分组 + 点名哪天没记」。
 * 医生扫一眼就知道：这药吃了几天、断在哪几天。
 */
export function weekReportText(rows: WeekRow[], petName: string): string {
  if (!rows.length) return ''
  const lines: string[] = []
  lines.push(t('med.m01', [petName || t('med.m02'), rangeLabel(rows)]))
  lines.push('')

  for (const r of rows) {
    const name = r.drug || t('med.m03')
    lines.push(t('med.m04', [name, r.need, r.givenTotal, r.targetTotal]))
    // 只列"没记满"的天。记满的天不占行，医生关心的是缺口
    const gaps = r.cells.filter(c => c.state === 'none' || c.state === 'part')
    if (gaps.length) {
      const none = gaps.filter(c => c.state === 'none')
      const part = gaps.filter(c => c.state === 'part')
      if (none.length) lines.push(t('med.m05', [none.map(c => md(c.ymd)).join('、')]))
      if (part.length) {
        lines.push(t('med.m06', [part.map(c => md(c.ymd) + '(' + c.given + '/' + c.need + ')').join('、')]))
      }
    } else {
      lines.push(t('med.m07'))
    }
    lines.push('')
  }

  const given = rows.reduce((s, r) => s + r.givenTotal, 0)
  const target = rows.reduce((s, r) => s + r.targetTotal, 0)
  lines.push(t('med.m08', [given, target]))
  lines.push('')
  lines.push(t('med.m09'))
  lines.push(t('med.m10'))
  return lines.join('\n')
}

/* ==================== 二、PNG（当面出示） ==================== */

const C = {
  paper: '#f3eee4',
  ink: '#211e1a',
  rust: '#a9502f',
  muted: 'rgba(33,30,26,.62)',
  faint: 'rgba(33,30,26,.40)',
  line: 'rgba(33,30,26,.12)',
  empty: 'rgba(33,30,26,.055)'
}

function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2)
  c.beginPath()
  c.moveTo(x + rr, y)
  c.arcTo(x + w, y, x + w, y + h, rr)
  c.arcTo(x + w, y + h, x, y + h, rr)
  c.arcTo(x, y + h, x, y, rr)
  c.arcTo(x, y, x + w, y, rr)
  c.closePath()
}

/**
 * 画一张 750 宽的 PNG，返回 dataURL。
 *
 * 用原生 DOM canvas（运行时是 WebView，document.createElement('canvas') 直接可用），
 * 不走 uni 的 canvas 兼容层——那层要等组件挂载，导出时容易拿到空画布。
 * 环境不支持时返回 null，调用方降级到「复制文字」。
 */
export function drawWeekReport(rows: WeekRow[], petName: string, now = Date.now()): string | null {
  if (!rows.length) return null
  try {
    const S = 2                    // 导出 2 倍，文字在纸上才不发虚
    const W = 750
    const pad = 56
    const labelW = 112
    const gap = 10
    const cellH = 44
    const rowH = 68
    // 列数跟着区间走：近 7 天是 7 列，整个疗程可能是 14 列
    const cols = rows[0]?.cells.length || 7
    const gridX = pad + labelW + gap
    const cellW = (W - pad - gridX - gap * cols) / cols
    const colX = (i: number) => gridX + i * (cellW + gap)

    const headH = 252
    // 高度按实际内容算，不拍脑袋给固定值——
    // 第一版给了 300，结果底部空出一大截，图看起来像没画完
    const legendH = 76
    const noteH = 120
    const footPad = 44
    const H = headH + rows.length * rowH + legendH + noteH + footPad

    const cv = document.createElement('canvas')
    cv.width = W * S
    cv.height = H * S
    const c = cv.getContext('2d')
    if (!c) return null
    c.scale(S, S)

    // 底：和 App 同一个纸色，不是纯白
    c.fillStyle = C.paper
    c.fillRect(0, 0, W, H)

    // Android 上没有「Songti SC」，补 Noto Serif CJK —— 不然中文标题会掉到无衬线，
    // 整张图跟 App 里的排版不是一家人
    // 繁体模式换 TC 字族：字重和字形都跟着台湾排版走，不然「體」「過」这类字
    // 在 SC 字族里笔画是大陆写法，跟 App 内不一致
    const hant = currentLocale() === 'zh-Hant'
    const serif = hant
      ? '"Songti TC", "PingFang TC", "Noto Serif CJK TC", "Noto Serif TC", "Source Han Serif TC", Georgia, serif'
      : '"Songti SC", "STSong", "Noto Serif CJK SC", "Noto Serif SC", "Source Han Serif SC", "SimSun", Georgia, serif'
    const sans = hant
      ? '-apple-system, "PingFang TC", "Noto Sans CJK TC", "Microsoft JhengHei", sans-serif'
      : '-apple-system, "Segoe UI", "Microsoft YaHei", sans-serif'
    const mono = '"SFMono-Regular", Consolas, "Liberation Mono", monospace'

    // 眉标
    c.fillStyle = C.rust
    c.font = '600 22px ' + mono
    c.textBaseline = 'alphabetic'
    c.fillText(cols > 7 ? 'MEDS · BY RANGE' : 'MEDS · THIS WEEK', pad, 92)

    // 主标题
    c.fillStyle = C.ink
    c.font = '700 58px ' + serif
    c.fillText(t('med.m11', [petName || t('med.m02')]), pad, 156)

    // 日期范围 + 合计
    c.fillStyle = C.muted
    c.font = '400 26px ' + sans
    c.fillText(rangeLabel(rows), pad, 198)

    const given = rows.reduce((s, r) => s + r.givenTotal, 0)
    const target = rows.reduce((s, r) => s + r.targetTotal, 0)
    c.fillStyle = C.ink
    c.font = '600 26px ' + mono
    c.textAlign = 'right'
    c.fillText(t('med.m12', [given, target]), W - pad, 198)
    c.textAlign = 'left'

    // 分隔线。注意别压在周表头上——第一版线在 224、表头基线 226，
    // 结果「一二三四五六日」被一条横线穿过去，整张图像印刷错位
    c.strokeStyle = C.line
    c.lineWidth = 2
    c.beginPath()
    c.moveTo(pad, 200)
    c.lineTo(W - pad, 200)
    c.stroke()

    // 表头：列少的时候标周几（看得懂"哪一天"），列多的时候标日期数字，
    // 否则 14 列会排出两个"一二三四五六日"，分不清是哪一周
    const WD = ['一', '二', '三', '四', '五', '六', '日']
    const gridTop = headH
    c.fillStyle = C.faint
    c.font = (cols > 7 ? '500 18px ' : '500 20px ') + mono
    c.textAlign = 'center'
    for (let i = 0; i < cols; i++) {
      const cell = rows[0].cells[i]
      const label = cols <= 7
        ? WD[((cell?.dow ?? i) + 6) % 7]
        : String(Number(cell?.ymd.slice(8) || 0))
      c.fillText(label, colX(i) + cellW / 2, gridTop - 16)
    }
    c.textAlign = 'left'

    // 每味药一行
    rows.forEach((r, ri) => {
      const y = gridTop + ri * rowH
      c.fillStyle = C.ink
      c.font = '500 27px ' + sans
      // 药名过长时截断，不能糊到格子上
      let name = r.drug || t('med.m03')
      while (c.measureText(name).width > labelW - 12 && name.length > 1) name = name.slice(0, -1)
      c.fillText(name, pad, y + cellH / 2 + 9)

      r.cells.forEach((cell, ci) => {
        const x = colX(ci)
        if (cell.state === 'na') {
          // 疗程外：虚线框，别让它看起来像"漏了"
          c.strokeStyle = 'rgba(33,30,26,.16)'
          c.setLineDash([5, 5])
          c.lineWidth = 2
          roundRect(c, x, y, cellW, cellH, 8)
          c.stroke()
          c.setLineDash([])
          return
        }
        c.fillStyle = C.empty
        roundRect(c, x, y, cellW, cellH, 8)
        c.fill()

        if (cell.state === 'full') {
          c.fillStyle = C.rust
          roundRect(c, x, y, cellW, cellH, 8)
          c.fill()
        } else if (cell.state === 'part') {
          // 按比例从下往上填。用 clip 保证圆角
          c.save()
          roundRect(c, x, y, cellW, cellH, 8)
          c.clip()
          const fh = cellH * cell.ratio
          c.fillStyle = 'rgba(169,80,47,.88)'
          c.fillRect(x, y + cellH - fh, cellW, fh)
          c.restore()
        }

        // 今天：加一圈描边，和 App 里一致
        if (cell.isToday) {
          c.strokeStyle = 'rgba(169,80,47,.55)'
          c.lineWidth = 2
          roundRect(c, x + 1, y + 1, cellW - 2, cellH - 2, 8)
          c.stroke()
        }
      })
    })

    /**
     * 跨月分隔线。
     * 12 列时表头是日期数字，「30」后面直接跟「1」——不画一条线，
     * 读的人会以为中间没断。日期范围那行虽然写了 11/24–12/05，但一眼扫不到。
     */
    {
      const head = rows[0].cells
      for (let i = 1; i < cols; i++) {
        if (head[i].ymd.slice(5, 7) === head[i - 1].ymd.slice(5, 7)) continue
        const gx = colX(i) - gap / 2
        c.strokeStyle = 'rgba(33,30,26,.22)'
        c.lineWidth = 1
        c.beginPath()
        c.moveTo(gx, gridTop - 14)
        c.lineTo(gx, gridTop + rows.length * rowH - 14)
        c.stroke()
      }
    }

    // 图例
    const ly = gridTop + rows.length * rowH + 18
    const legend: [string, 'full' | 'part' | 'none' | 'na'][] = [
      [t('med.m13'), 'full'], [t('med.m14'), 'part'], [t('med.m15'), 'none'], [t('med.m16'), 'na']
    ]
    let lx = pad
    c.font = '400 21px ' + sans
    for (const [text, kind] of legend) {
      if (kind === 'na') {
        c.strokeStyle = 'rgba(33,30,26,.16)'
        c.setLineDash([4, 4])
        c.lineWidth = 2
        roundRect(c, lx, ly + 5, 24, 24, 5)
        c.stroke()
        c.setLineDash([])
      } else {
        c.fillStyle = kind === 'full' ? C.rust : kind === 'part' ? 'rgba(169,80,47,.88)' : C.empty
        roundRect(c, lx, ly + 5, 24, 24, 5)
        c.fill()
        if (kind === 'part') {
          c.save()
          roundRect(c, lx, ly + 5, 24, 24, 5)
          c.clip()
          c.fillStyle = C.paper
          c.fillRect(lx, ly + 5, 24, 9)
          c.restore()
        }
      }
      c.fillStyle = C.faint
      c.fillText(text, lx + 33, ly + 23)
      lx += 33 + c.measureText(text).width + 26
    }

    // 合规声明：字号小、颜色淡，但必须在
    const ny = ly + 76
    c.fillStyle = C.faint
    c.font = '400 22px ' + sans
    const notes = [t('med.m17'), t('med.m10')]
    notes.forEach((t, i) => c.fillText(t, pad, ny + i * 34))

    // 右下角打一个来源，避免这张图被当成医院的记录
    c.fillStyle = 'rgba(33,30,26,.22)'
    c.font = '400 20px ' + mono
    c.textAlign = 'right'
    c.fillText(t('med.m18'), W - pad, H - 34)
    c.textAlign = 'left'

    return cv.toDataURL('image/png')
  } catch {
    return null
  }
}

/* ==================== 四、复制到剪贴板 ==================== */

/**
 * 三级降级，从最可靠的往下试：
 *
 *   1) NativeSave.copyText —— 壳里的 ClipData，唯一 100% 可靠的
 *   2) uni.setClipboardData —— App 端可用；H5 下依赖 navigator.clipboard
 *   3) execCommand('copy') —— 老办法，部分 WebView 还能用
 *
 * 为什么不能只用 uni：页面在 http://app.local，isSecureContext=false，
 * navigator.clipboard 被浏览器禁用，实测点「复制成文字」弹的是"复制失败"。
 */
export function copyReportText(text: string): Promise<boolean> {
  if (!text) return Promise.resolve(false)

  const ns = (globalThis as any).NativeSave
  if (ns && typeof ns.copyText === 'function') {
    try {
      if (String(ns.copyText(text) || '') === 'ok') return Promise.resolve(true)
    } catch { /* 落到下一级 */ }
  }

  // execCommand 放前面：它同步返回，能立刻知道成不成，不用等 uni 的异步回调超时
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.left = '-9999px'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    ta.setSelectionRange(0, text.length)
    const ok = document.execCommand('copy')
    document.body.removeChild(ta)
    if (ok) return Promise.resolve(true)
  } catch { /* 落到下一级 */ }

  return new Promise<boolean>(resolve => {
    try {
      uni.setClipboardData({
        data: text,
        success: () => resolve(true),
        fail: () => resolve(false)
      })
    } catch { resolve(false) }
  })
}

/* ==================== 三、落到相册 ==================== */

/**
 * 把 dataURL 存成图片。
 *
 * 壳里走 NativeSave（MediaStore 写入 Pictures/AI猫记）；
 * 浏览器预览没有这个桥，退到 <a download>，至少能存下来。
 *
 * 返回 'album' | 'download' | 'fail'，调用方按结果说不同的话——
 * 不能一律弹"已保存"，那会在真失败时骗人。
 */
export function saveReportImage(dataUrl: string, name: string): Promise<'album' | 'download' | 'fail'> {
  const ns = (globalThis as any).NativeSave
  if (ns && typeof ns.savePng === 'function') {
    try {
      const uri = String(ns.savePng(dataUrl, name) || '')
      return Promise.resolve(uri ? 'album' : 'fail')
    } catch {
      return Promise.resolve('fail')
    }
  }
  try {
    const a = document.createElement('a')
    a.href = dataUrl
    a.download = name + '.png'
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    return Promise.resolve('download')
  } catch {
    return Promise.resolve('fail')
  }
}
