import { ACK, ECHO_TPL, TOPIC_WORDS, POOL } from './lines-pool'
import * as hant from './lines-pool.hant'
import { currentLocale } from '../locale'

/*
 * 台词池的多语言入口。
 *
 * 为什么台词不做成 i18n 的 key：
 *   560 条台词，一人格一场景一池，是结构化数据不是界面文案。
 *   逐条抽成 `line.p001.hungry.3` 这种 key 会让 777 行的数据文件膨胀成
 *   2000 行，而且每加一句都要同步改语言包 —— 改台词本该改一处。
 *
 * 为什么不用运行时转换（opencc-js）：
 *   那要往包里塞 6MB 词典，只为转 560 句短句。改成构建时预生成
 *   lines-pool.hant.ts，运行时零开销、零依赖。
 *
 * 代价：改了 lines-pool.ts 的台词，必须重跑生成脚本，否则繁体版是旧的。
 * 生成命令见 docs/多语言-台词繁体生成.md。
 */

export function ACKOf(): Record<string, string[]> {
  return currentLocale() === 'zh-Hant' ? hant.ACK : ACK
}

export function ECHOOf(): Record<string, string[]> {
  return currentLocale() === 'zh-Hant' ? hant.ECHO_TPL : ECHO_TPL
}

export function TopicWordsOf(): string[] {
  return currentLocale() === 'zh-Hant' ? hant.TOPIC_WORDS : TOPIC_WORDS
}

export function PoolOf(): Record<string, Record<string, string[]>> {
  return currentLocale() === 'zh-Hant'
    ? (hant.POOL as unknown as Record<string, Record<string, string[]>>)
    : (POOL as unknown as Record<string, Record<string, string[]>>)
}
