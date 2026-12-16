/**
 * useToast —— 页内轻提示（不是系统 toast）
 *
 * 为什么收拢：首页/日程/档案/设置 各自抄了一份 showToast，行为已经不一致
 * （2100ms / 2000ms 两种），而且每个页面都要自己维护 ref + timer + 卸载清理。
 * 这类"到处都有、各写一遍"的小东西，是后面改一处漏三处的源头。
 *
 * 与 uni.showToast 的分工：
 *   · 这个组件 → 贴在页面底部的品牌化提示条，可带正文、不打断操作
 *   · uni.showToast → 系统浮层，用于"必须看见"的失败（权限、写盘失败等）
 *   两者不互相替代，页面上该用哪个仍由调用方决定。
 */
import { onUnmounted, ref } from 'vue'

export interface ToastApi {
  /** 绑到模板：<view class="toast" :class="{ on: !!text }">{{ text }}</view> */
  text: ReturnType<typeof ref<string>>
  show: (s: string, ms?: number) => void
  hide: () => void
}

/**
 * @param defaultMs 默认停留时长。首页 2100ms（文案偏长），其余 2000ms，
 *                  保持原有手感不变，避免"统一"变成"看起来变快了"。
 */
export function useToast(defaultMs = 2000): ToastApi {
  const text = ref('')
  let timer: any = null

  const hide = () => {
    if (timer) { clearTimeout(timer); timer = null }
    text.value = ''
  }

  const show = (s: string, ms?: number) => {
    // 空字符串等同于"收起"：调用方常常 `r ? say(...) : ''`
    if (!s) { hide(); return }
    text.value = s
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => { text.value = ''; timer = null }, ms ?? defaultMs)
  }

  // 页面卸载后还留着 timer，会把已经销毁的组件再 set 一次
  onUnmounted(() => { if (timer) clearTimeout(timer) })

  return { text, show, hide }
}
