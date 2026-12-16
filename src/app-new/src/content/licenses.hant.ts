/**
 * 第三方組件與授權清單 · 繁體中文（台灣用語）
 *
 * 由 gen-hant-content.cjs 從 licenses.ts 機轉 ＋ 人工校訂產生。
 * 組件名、授權名、著作權人為專有名詞，不做轉換。
 */
import type { LicenseEntry } from './licenses'

export const MODEL_ENTRIES: LicenseEntry[] = [
  {
    name: 'Qwen3-0.6B',
    version: 'Q4_K_M · GGUF',
    license: 'Apache-2.0',
    holder: 'Qwen Team, Alibaba Cloud',
    role: '端側對話模型（可選，隨安裝包內建）'
  },
  {
    name: 'Qwen2.5-1.5B-Instruct',
    version: 'Q4 · GGUF',
    license: 'Apache-2.0',
    holder: 'Qwen Team, Alibaba Cloud',
    role: '端側對話模型（可選）'
  },
  {
    name: 'Qwen3-1.7B',
    version: 'Q4 · GGUF',
    license: 'Apache-2.0',
    holder: 'Qwen Team, Alibaba Cloud',
    role: '端側對話模型（可選）'
  },
  {
    name: 'MiniCPM5-1B',
    version: 'Q4_K_M · GGUF',
    license: 'Apache-2.0',
    holder: 'OpenBMB（面壁智能）',
    role: '端側對話模型（可選）'
  }
]

export const LIB_ENTRIES: LicenseEntry[] = [
  {
    name: 'llama.cpp',
    license: 'MIT',
    holder: 'The ggml authors',
    role: '端側模型推理引擎（libmaollm.so）'
  },
  {
    name: 'uni-app',
    license: 'Apache-2.0',
    holder: 'DCloud（数字天堂）',
    role: '跨端應用框架'
  },
  {
    name: 'Vue.js',
    version: '3.x',
    license: 'MIT',
    holder: 'Evan You 及 Vue 贡献者',
    role: '介面框架'
  },
  {
    name: 'vue-i18n',
    license: 'MIT',
    holder: 'Vue I18n 贡献者',
    role: '多語言支援'
  }
]

export const LICENSE_ABSTRACT: Record<'Apache-2.0' | 'MIT', string[]> = {
  'Apache-2.0': [
    '允許商用、修改與再分發，包括閉源分發。',
    '再分發時必須隨附本許可證副本，並保留版權、專利、商標與署名宣告。',
    '若上游提供 NOTICE 檔案，須一併包含。',
    '不提供任何擔保；許可人不承擔因使用產生的責任。',
    '不含商標授權：不得使用上游名稱或標識暗示背書。'
  ],
  MIT: [
    '允許使用、複製、修改、合併、出版、分發、再授權與銷售。',
    '唯一條件：在所有副本或實質部分中保留版權宣告與本許可宣告。',
    '不提供任何擔保；作者不承擔因使用產生的責任。'
  ]
}
