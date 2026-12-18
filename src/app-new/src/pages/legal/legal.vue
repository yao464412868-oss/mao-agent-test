<template>
  <view class="page">
    <scroll-view scroll-y class="content">
      <view class="doc-head">
        <!-- 眉标走 eyebrow：简体保留设计感英文，繁体显示中文 -->
        <text class="doc-en" aria-hidden="true">{{ $t(kind === 'terms' ? 'eyebrow.termsOfService' : 'eyebrow.privacyPolicy') }}</text>
        <text class="doc-title" role="heading" aria-level="1">{{ doc.title }}</text>
        <text class="doc-meta">{{ $t('legal.t01', [doc.version, doc.effective]) }}</text>
      </view>

      <view v-if="doc.placeholder" class="pending">
        <text class="pending-t">{{ $t('legal.t02', [doc.placeholder]) }}</text>
        <text class="pending-h">{{ $t('legal.t03') }}</text>
      </view>

      <view v-for="(sec, i) in doc.sections" :key="i" class="sec">
        <text class="sec-h" role="heading" aria-level="2">{{ i + 1 }}. {{ sec.h }}</text>
        <text v-for="(p, j) in sec.p" :key="j" class="sec-p">{{ p }}</text>
        <view v-if="sec.list" class="sec-list">
          <text v-for="(li, k) in sec.list" :key="k" class="sec-li">· {{ li }}</text>
        </view>
      </view>

      <view class="doc-foot">
        <text class="foot-line">{{ $t('legal.t04') }}</text>
        <text class="foot-line">{{ $t('legal.t05', [doc.effective]) }}</text>
      </view>
    </scroll-view>
  </view>
</template>

<script setup lang="ts">
/**
 * 隐私政策 / 用户协议
 *
 * 为什么单独做一页而不是设置页里的弹层：
 *   1) 应用商店审核要求可独立访问、可离线查看
 *   2) 弹层放不下（隐私政策 10 节以上），而且用户要能复制、能截图
 *   3) 以后做多语言时，只要把这一个文件的内容换成字典即可
 *
 * 内容组织成结构化数组而不是一坨字符串：改一条不用动排版，也不会漏字号。
 */
import { computed } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { ref } from 'vue'
import { legalDoc } from '../../content/i18n'

const kind = ref<'privacy' | 'terms'>('privacy')
const doc = computed(() => legalDoc(kind.value))

onLoad((q: any) => {
  if (q && q.type === 'terms') kind.value = 'terms'
  uni.setNavigationBarTitle({ title: doc.value.title })
})
</script>

<style scoped>
.page {
  width: 100vw;
  height: 100vh;
  background: var(--paper);
}
.content {
  height: 100%;
  padding: 0 40rpx calc(60rpx + env(safe-area-inset-bottom));
  box-sizing: border-box;
}
.doc-head {
  padding: 36rpx 0 24rpx;
  border-bottom: 2rpx solid var(--line);
}
.doc-en {
  display: block;
  font: 600 max(20rpx, 11px)/1 var(--mono);
  letter-spacing: 3rpx;
  color: var(--rust);
}
.doc-title {
  display: block;
  margin-top: 14rpx;
  font: 700 42rpx/1.3 var(--serif);
  color: var(--ink);
}
.doc-meta {
  display: block;
  margin-top: 10rpx;
  font: 400 max(21rpx, 11px)/1.4 var(--sans);
  color: var(--faint);
}

/* 待填占位提示：不能让它看起来像正式条款 */
.pending {
  margin-top: 24rpx;
  padding: 20rpx 22rpx;
  border-radius: 14rpx;
  background: var(--rust-soft);
  border: 2rpx solid rgba(169, 80, 47, .18);
}
.pending-t {
  display: block;
  font: 600 max(24rpx, 11px)/1.4 var(--sans);
  color: var(--rust-deep);
}
.pending-h {
  display: block;
  margin-top: 8rpx;
  font: 400 max(21rpx, 11px)/1.6 var(--sans);
  color: rgba(33, 30, 26, .56);
}

.sec { margin-top: 34rpx; }
.sec-h {
  display: block;
  font: 600 max(29rpx, 12px)/1.45 var(--serif);
  color: var(--ink);
}
.sec-p {
  display: block;
  margin-top: 12rpx;
  font: 400 max(25rpx, 11px)/1.78 var(--sans);
  color: rgba(33, 30, 26, .78);
}
.sec-list { margin-top: 10rpx; }
.sec-li {
  display: block;
  margin-top: 8rpx;
  font: 400 max(24rpx, 11px)/1.72 var(--sans);
  color: rgba(33, 30, 26, .72);
}

.doc-foot {
  margin-top: 48rpx;
  padding-top: 24rpx;
  border-top: 2rpx solid var(--line);
}
.foot-line {
  display: block;
  font: 400 max(21rpx, 11px)/1.7 var(--sans);
  /* 0.42 在纸底上只有 2.5:1（11px 需 4.5）→ 用 --faint（≈5.4:1） */
  color: var(--faint);
}
</style>
