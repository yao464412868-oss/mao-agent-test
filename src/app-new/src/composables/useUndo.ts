import { ref, onUnmounted } from 'vue'

/**
 * 统一的「撤销条」状态机：把散落各页的撤销栈收到一处。
 *
 * 之前打卡撤销（gallery 8 秒）、记账撤销（profile 6 秒、自己一套 timer）各写一套，
 * 时长和清定时器的时机不一致，卸载/切换时容易漏清。现在统一：
 *   · 默认 8 秒后悔期（给用户看清文字的反应时间）
 *   · offer(v) 覆盖上一条并从此刻重新计时
 *   · take() 取走并清空（撤销时用）
 *   · clear() 立即收掉
 *   · onUnmounted 自动清定时器
 */
export const UNDO_MS = 8000

export function useUndo<T>(ms = UNDO_MS) {
  const item = ref<T | null>(null)
  let timer: ReturnType<typeof setTimeout> | null = null

  function clear() {
    if (timer) { clearTimeout(timer); timer = null }
    item.value = null
  }

  function offer(v: T) {
    item.value = v
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => { item.value = null; timer = null }, ms)
  }

  function take(): T | null {
    const v = item.value
    clear()
    return v
  }

  onUnmounted(clear)

  return { item, offer, take, clear }
}
