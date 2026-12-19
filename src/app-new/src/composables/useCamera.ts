/**
 * useCamera —— 拍主子 / 录一段
 *
 * 从 index.vue 抽出的第二块。边界很干净：输入是「最近一条猫说的话」（当字幕），
 * 输出是「取景框里那张刚拍的照片」和「已写入美好瞬间」。
 *
 * 为什么不放在 services 里：它持有 UI 状态（shotPhoto），
 * 而且拍照失败要说人话（用页面的 toast），属于页面级能力，不是纯服务。
 *
 * 几个历史决定保留原样，别顺手"优化"掉：
 *   · 拍完不自动收回取景框：原来 3 秒自动变回画的猫，用户以为没拍上
 *   · 先写 PHOTO_KEY 再入库：档案页头像立刻能变，入库失败也不至于白拍
 *   · 取消拍照不算错误：系统相机返回空路径不能弹「失败」
 */
import { onUnmounted, ref, type Ref } from 'vue'
import { say } from '../locale'
import { addMoment, captureSelfie, captureVideoWithCamera, isPickCancel, camLpTipDue, markCamLpUsed } from '../services/moments'
import { rawSet } from '../services/store'
import type { Msg } from '../types/chat'

const PHOTO_KEY = 'cat_last_photo_v1'   // 档案页身份卡读取最近一张

export interface CameraDeps {
  messages: Ref<Msg[]>
  showToast: (s: string) => void
  /** 拍照前先收起工具面板——页面自己知道怎么关，别在这里碰 activePanel */
  closePanel: () => void
  /** 进相机前的统一前置（85 号方案：首次用系统相机弹一次性说明卡）；返回 false 则这次不拍 */
  beforeCamera?: (kind: 'photo' | 'video') => Promise<boolean>
}

export function useCamera(deps: CameraDeps) {
  /** 刚拍的主子：占据取景框，直到用户点掉 */
  const shotPhoto = ref('')

  let shotTimer: any = null

  /**
   * 关掉取景框里的照片，回到画的猫。
   * 以前是拍完 3 秒自动变回去 —— 用户刚按下快门、还没看清就没了，
   * 会以为没拍上。改成留住，点一下才退场。
   */
  function closeShot(): void {
    const p = shotPhoto.value
    shotPhoto.value = ''
    // H5 的预览用的是 blob URL，退场后释放，避免一晚上攒一堆
    if (p && p.indexOf('blob:') === 0) {
      try { URL.revokeObjectURL(p) } catch { /* 忽略 */ }
    }
  }

  /** 最近一条猫说的话：拍照时作为「美好瞬间」的字幕 */
  function lastCatLine(): string {
    const list = deps.messages.value
    for (let i = list.length - 1; i >= 0; i--) {
      const m = list[i]
      if (m.type === 'cat' && m.text && String(m.text).trim()) return String(m.text).trim()
    }
    return ''
  }

  /**
   * 拍照：壳里走原生前置相机（客户和猫同框），浏览器预览 / 没摄像头时回退系统相机。
   * 以前这里一律走系统相机，默认后置，想拍自己和猫得先翻一次镜头。
   */
  async function takePhoto(): Promise<void> {
    deps.closePanel()
    if (deps.beforeCamera && !(await deps.beforeCamera('photo'))) return
    captureSelfie()
      .then(async (path) => {
        if (!path) return
        shotPhoto.value = path
        clearTimeout(shotTimer)
        rawSet(PHOTO_KEY, path)
        try {
          await addMoment(path, { line: lastCatLine(), keepSource: true })
          deps.showToast(say('toast.t107'))
          // 首次拍照成功后再教一次长按录像（只出一次；不和上一条 toast 抢，2.3 秒后接上）
          if (camLpTipDue()) {
            markCamLpUsed()
            setTimeout(() => { try { deps.showToast(say('cam.lpTip')) } catch { /* 忽略 */ } }, 2300)
          }
        } catch {
          deps.showToast(say('toast.t106'))
        }
      })
      .catch((err) => {
        if (isPickCancel(err)) return
        // 全部不可用（如某些 H5 预览环境）：友好提示，绝不崩溃
        deps.showToast(say('toast.t073'))
      })
  }

  /** ＋号里的「录一段」：拍视频同样进「美好瞬间」，带上此刻的台词 */
  async function takeVideo(): Promise<void> {
    deps.closePanel()
    if (deps.beforeCamera && !(await deps.beforeCamera('video'))) return
    try {
      // 必须走 captureVideoWithCamera（壳里 NativeCam.openVideo → App 内录像页 VideoRecordActivity）。
      // 原来调 captureVideo()：这套壳里 isH5() 恒真 → pickFileH5('video/*') → 弹系统「文档」选择器
      // （用户截图反馈：点「录一段」跳到文档页面）。美好瞬间的拍视频早就换成 WithCamera 了，这里漏了。
      const cap = await captureVideoWithCamera()
      if (!cap) return
      try {
        await addMoment(cap.path, { kind: 'video', duration: cap.duration, line: lastCatLine() })
        deps.showToast(say('toast.t105'))
      } catch (e: any) {
        const msg = String((e && e.message) || '')
        if (msg.indexOf('too-long') >= 0) deps.showToast(say('toast.t079'))
        else if (msg.indexOf('too-large') >= 0) deps.showToast(say('toast.t080'))
        else if (msg.indexOf('broken') >= 0) deps.showToast(say('cam.videoBroken'))
        else if (msg.indexOf('out-of-space') >= 0) deps.showToast(say('toast.t031'))
        else deps.showToast(say('toast.t100'))
      }
    } catch (err: any) {
      // 系统相机回来的视频被原生拦下（超 60 秒 / 超 80MB，原片仍在相册）：弹明确提示，不静默
      const emsg = String((err && err.message) || '')
      if (emsg.indexOf('too-long') >= 0) { deps.showToast(say('toast.t079')); return }
      if (emsg.indexOf('too-large') >= 0) { deps.showToast(say('toast.t080')); return }
      if (emsg.indexOf('broken') >= 0) { deps.showToast(say('cam.videoBroken')); return }
      if (isPickCancel(err)) return
      deps.showToast(say('toast.t091'))
    }
  }

  onUnmounted(() => { clearTimeout(shotTimer) })

  return { shotPhoto, closeShot, lastCatLine, takePhoto, takeVideo }
}
