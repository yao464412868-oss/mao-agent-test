/**
 * phone.ts —— 一键拨打医院电话
 *
 * 为什么走原生：这套壳是自建 WebView，`window.location = 'tel:xxx'` 在
 * http://app.local 下不会唤起拨号盘（WebViewClient 没配 shouldOverrideUrlLoading）。
 * uni.makePhoneCall 的 H5 实现也是同一个 href 跳转，实测静默失败。
 *
 * 为什么用 ACTION_DIAL 而不是 ACTION_CALL：
 *   只填号码、不直接拨。零权限，用户按绿键才算数——少一个敏感权限，
 *   上架审核就少一处解释，用户也不怕"点一下就拨出去了"。
 */

/** 号码是否像真的：至少 5 位数字，允许 +、空格、横线、括号 */
export function looksLikePhone(raw: string): boolean {
  const digits = String(raw || '').replace(/[^\d]/g, '')
  return digits.length >= 5 && digits.length <= 20
}

/** 展示用：把号码排得好看点（手机号 3-4-4，座机保持原样） */
export function prettyPhone(raw: string): string {
  const s = String(raw || '').trim()
  const digits = s.replace(/[^\d]/g, '')
  if (/^1\d{10}$/.test(digits)) return digits.replace(/(\d{3})(\d{4})(\d{4})/, '$1 $2 $3')
  return s
}

/** 拨号。成功返回 true；失败返回 false（调用方据此提示，不假装成功） */
export function dialPhone(raw: string): boolean {
  if (!looksLikePhone(raw)) return false
  const bridge = (globalThis as any).NativePhone
  if (bridge && typeof bridge.dial === 'function') {
    try { return !!bridge.dial(String(raw)) } catch { return false }
  }
  // H5 预览：tel: 链接浏览器能唤起
  try {
    window.location.href = 'tel:' + String(raw).replace(/[^\d+]/g, '')
    return true
  } catch { return false }
}
