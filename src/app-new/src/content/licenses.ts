/**
 * 第三方组件与许可清单（App 内可查）
 *
 * 为什么 App 里也要有一份：Apache-2.0 第 4 条要求再分发时随附许可并保留署名，
 * 用户和审核都应该能在产品内看到"用了谁的东西、什么许可"。
 * 仓库里的 THIRD_PARTY_NOTICES.md 是给开发看的，这份是给用户看的。
 *
 * 排版不追求法律文本的完整度，追求"能查到"：
 * 组件名、许可类型、版权方三件事列清，许可类型点开有摘要。
 */

export type LicenseEntry = {
  name: string
  version?: string
  license: 'Apache-2.0' | 'MIT'
  holder: string
  /** 一句话说明它在这个 App 里干什么 */
  role?: string
}

export const MODEL_ENTRIES: LicenseEntry[] = [
  {
    name: 'Qwen3-0.6B',
    version: 'Q4_K_M · GGUF',
    license: 'Apache-2.0',
    holder: 'Qwen Team, Alibaba Cloud',
    role: '端侧对话模型（可选，随安装包内置）'
  },
  {
    name: 'Qwen2.5-1.5B-Instruct',
    version: 'Q4 · GGUF',
    license: 'Apache-2.0',
    holder: 'Qwen Team, Alibaba Cloud',
    role: '端侧对话模型（可选）'
  },
  {
    name: 'Qwen3-1.7B',
    version: 'Q4 · GGUF',
    license: 'Apache-2.0',
    holder: 'Qwen Team, Alibaba Cloud',
    role: '端侧对话模型（可选）'
  },
  {
    name: 'MiniCPM5-1B',
    version: 'Q4_K_M · GGUF',
    license: 'Apache-2.0',
    holder: 'OpenBMB（面壁智能）',
    role: '端侧对话模型（可选）'
  }
]

export const LIB_ENTRIES: LicenseEntry[] = [
  {
    name: 'llama.cpp',
    license: 'MIT',
    holder: 'The ggml authors',
    role: '端侧模型推理引擎（libmaollm.so）'
  },
  {
    name: 'uni-app',
    license: 'Apache-2.0',
    holder: 'DCloud（数字天堂）',
    role: '跨端应用框架'
  },
  {
    name: 'Vue.js',
    version: '3.x',
    license: 'MIT',
    holder: 'Evan You 及 Vue 贡献者',
    role: '界面框架'
  },
  {
    name: 'vue-i18n',
    license: 'MIT',
    holder: 'Vue I18n 贡献者',
    role: '多语言支持'
  }
]

/** 许可摘要：给用户看的，不是法律全文。全文随安装包提供。 */
export const LICENSE_ABSTRACT: Record<'Apache-2.0' | 'MIT', string[]> = {
  'Apache-2.0': [
    '允许商用、修改与再分发，包括闭源分发。',
    '再分发时必须随附本许可证副本，并保留版权、专利、商标与署名声明。',
    '若上游提供 NOTICE 文件，须一并包含。',
    '不提供任何担保；许可人不承担因使用产生的责任。',
    '不含商标授权：不得使用上游名称或标识暗示背书。'
  ],
  MIT: [
    '允许使用、复制、修改、合并、出版、分发、再授权与销售。',
    '唯一条件：在所有副本或实质部分中保留版权声明与本许可声明。',
    '不提供任何担保；作者不承担因使用产生的责任。'
  ]
}
