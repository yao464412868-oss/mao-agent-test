/**
 * platform.ts —— 平台判断的唯一权威来源
 *
 * 为什么需要它：
 *   之前 moments.ts 用 `typeof document !== 'undefined'` 判断是不是 H5。
 *   但 uni-app 的 App 端页面跑在 webview 里，document 同样存在 —— 真机上会
 *   误判为 H5，于是走进 IndexedDB + <input type=file> 分支，
 *   相机（uni.chooseMedia）和 uni.saveFile 全都不走，照片功能直接失效。
 *
 * 正确做法：用 uni-app 的条件编译。它是在**编译期**按目标平台裁剪代码的，
 * H5 分支在 App 打包时会被整个删掉，不存在运行时误判的可能。
 *
 * 本文件对三处服务统一出口：
 *   - moments.ts：照片/视频存储（之前是真 bug）
 *   - ai-engine.ts：引擎默认选择 + 本地服务限制
 *   - tts.ts / voice.ts：保持各自的条件编译实现，语义一致
 *
 * 注意：条件编译必须在**函数体内部**写 return 分支，
 *       且给非 H5 留一个兜底 return，避免某些编译目标下函数无返回值。
 */

/** 是否为 H5 预览环境（编译期决定，运行时零成本） */
export function isH5(): boolean {
  // #ifdef H5
  return true
  // #endif
  // #ifndef H5
  return false
  // #endif
  // 兜底：某些工具链下两个条件块都不生效时，宁可判为非 H5（走更保守的 App 分支）
  return false
}

/** 是否为 App（含 Android / iOS） */
export function isApp(): boolean {
  // #ifdef APP-PLUS
  return true
  // #endif
  // #ifndef APP-PLUS
  return false
  // #endif
  return false
}

/** 是否为小程序（用户已押后，这里只提供判断，不启用任何能力） */
export function isMiniProgram(): boolean {
  // #ifdef MP
  return true
  // #endif
  // #ifndef MP
  return false
  // #endif
  return false
}

/**
 * 运行时二次校验：仅用于开发期自检，不参与业务逻辑。
 * 若条件编译判 App、但运行时发现 uni.getSystemInfoSync 明确是 h5，返回 true 表示异常。
 * 正常不发版；留在这里方便真机调试时一眼看出环境判断错没错。
 */
export function debugPlatformMismatch(): boolean {
  try {
    const p: any = (uni as any).getSystemInfoSync?.()
    const runtime = p && p.platform ? String(p.platform).toLowerCase() : ''
    if (!runtime) return false
    if (isH5() && runtime !== 'h5' && runtime !== 'devtools') return true
    if (!isH5() && runtime === 'h5') return true
    return false
  } catch { return false }
}
