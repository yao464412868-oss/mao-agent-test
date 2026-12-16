<template>
  <view class="page">
    <scroll-view scroll-y class="content">
      <view class="doc-head">
        <text class="doc-en">{{ $t('eyebrow.openSource') }}</text>
        <text class="doc-title">{{$t('licenses.t01')}}</text>
        <text class="doc-meta">{{$t('licenses.t02')}}</text>
      </view>

      <text class="lead">{{$t('licenses.t03')}}</text>

      <view class="group">
        <text class="group-h">{{$t('licenses.t04')}}</text>
        <view v-for="e in MODEL_ENTRIES" :key="e.name" class="row">
          <view class="row-main">
            <view class="row-top">
              <text class="row-name">{{ e.name }}</text>
              <text class="row-ver">{{ e.version }}</text>
            </view>
            <text v-if="e.role" class="row-role">{{ e.role }}</text>
            <text class="row-holder">{{ e.holder }}</text>
          </view>
          <text class="lic" :class="e.license === 'MIT' ? 'mit' : 'apache'" @tap="openLic(e.license)" role="button" :aria-label="$t('a11y.licenseDetail', [e.license])">{{ e.license }}</text>
        </view>
      </view>

      <view class="group">
        <text class="group-h">{{$t('licenses.t05')}}</text>
        <view v-for="e in LIB_ENTRIES" :key="e.name" class="row">
          <view class="row-main">
            <view class="row-top">
              <text class="row-name">{{ e.name }}</text>
              <text v-if="e.version" class="row-ver">{{ e.version }}</text>
            </view>
            <text v-if="e.role" class="row-role">{{ e.role }}</text>
            <text class="row-holder">{{ e.holder }}</text>
          </view>
          <text class="lic" :class="e.license === 'MIT' ? 'mit' : 'apache'" @tap="openLic(e.license)" role="button" :aria-label="$t('a11y.licenseDetail', [e.license])">{{ e.license }}</text>
        </view>
      </view>

      <view class="group">
        <text class="group-h">{{$t('licenses.t06')}}</text>
        <text class="own">{{$t('licenses.t07')}}</text>
      </view>

      <view class="doc-foot">
        <text class="foot-line">{{$t('licenses.t08')}}</text>
        <text class="foot-line">{{$t('licenses.t09')}}</text>
      </view>
    </scroll-view>

    <!-- 许可摘要：不做全文，全文太长且用户读不完；摘要说清"能做什么、必须做什么" -->
    <view v-if="licOpen" class="lic-mask" @tap="licOpen = ''" role="dialog" aria-modal="true" :aria-label="licOpen === 'MIT' ? $t('licenses.t12') : $t('licenses.t13')">
      <view class="lic-card" :class="{ dragging: licDrag.dragging }" :style="licDrag.style" @tap.stop>
        <view class="lic-grab" @touchstart="licDrag.start" @touchmove.stop="licDrag.move" @touchend="licDrag.end" @touchcancel="licDrag.end"></view>
        <text class="lic-en">{{ licOpen }}</text>
        <text class="lic-title">{{ licOpen === 'MIT' ? $t('licenses.t12') : $t('licenses.t13') }}</text>
        <view class="lic-list">
          <text v-for="(line, i) in LICENSE_ABSTRACT[licOpen]" :key="i" class="lic-li">· {{ line }}</text>
        </view>
        <text class="lic-note">{{$t('licenses.t10')}}</text>
        <view class="lic-btn" @tap="licOpen = ''" role="button"><text>{{$t('licenses.t11')}}</text></view>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * 开源许可页
 *
 * 这一页解决的问题很具体：Apache-2.0 第 4 条要求再分发时"随附许可副本并保留署名"。
 * 把模型打进 APK 就是再分发。所以用户和审核都应该能在产品内查到"用了谁的、什么许可"。
 *
 * 设计取舍：不把 200 行 Apache 全文塞进 App —— 用户读不完，审核也不会逐字看。
 * 列表把"组件 / 许可 / 版权方"三件事列清，许可类型点开给摘要（能做什么、必须做什么）。
 * 全文放发行包内，符合"随附副本"的要求。
 */
import { computed, ref } from 'vue'
import { useSheetDrag } from '../../composables/useSheetDrag'
import { onLoad } from '@dcloudio/uni-app'
import { t } from '../../locale'
import {
  licenseModels, licenseLibs, licenseAbstract,
} from '../../content/i18n'

// 用 computed 包一层：切语言时列表跟着换（直接 import 数据文件不会响映）
const MODEL_ENTRIES = computed(() => licenseModels())
const LIB_ENTRIES = computed(() => licenseLibs())
const LICENSE_ABSTRACT = computed(() => licenseAbstract())

const licOpen = ref<'' | 'Apache-2.0' | 'MIT'>('')
const licDrag = useSheetDrag({ onDismiss: () => { licOpen.value = '' } })
function openLic(k: 'Apache-2.0' | 'MIT') { licOpen.value = k }

onLoad(() => {
  uni.setNavigationBarTitle({ title: t('nav.licenses') })
})
</script>

<style scoped>
.page { width: 100vw; height: 100vh; background: var(--paper); }
.content {
  height: 100%;
  padding: 0 40rpx calc(60rpx + env(safe-area-inset-bottom));
  box-sizing: border-box;
}
.doc-head { padding: 36rpx 0 24rpx; border-bottom: 2rpx solid var(--line); }
.doc-en {
  display: block;
  font: 600 max(20rpx, 10px)/1 var(--mono);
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
  font: 400 max(21rpx, 10px)/1.4 var(--sans);
  color: var(--faint);
}
.lead {
  display: block;
  margin-top: 24rpx;
  font: 400 max(24rpx, 11px)/1.72 var(--sans);
  color: rgba(33, 30, 26, .68);
}

.group { margin-top: 36rpx; }
.group-h {
  display: block;
  font: 600 max(26rpx, 11px)/1.4 var(--serif);
  color: var(--ink);
  padding-bottom: 12rpx;
  border-bottom: 2rpx solid var(--line);
}
.row {
  display: flex;
  align-items: flex-start;
  gap: 16rpx;
  padding: 20rpx 0;
  border-bottom: 2rpx solid rgba(33, 30, 26, .06);
}
.row:last-child { border-bottom: none; }
.row-main { flex: 1; min-width: 0; }
.row-top { display: flex; align-items: baseline; gap: 10rpx; flex-wrap: wrap; }
.row-name { font: 600 max(26rpx, 11px)/1.3 var(--sans); color: var(--ink); }
.row-ver { font: 400 max(20rpx, 10px)/1.3 var(--mono); color: var(--faint); }
.row-role {
  display: block;
  margin-top: 6rpx;
  font: 400 max(22rpx, 10px)/1.5 var(--sans);
  color: rgba(33, 30, 26, .6);
}
.row-holder {
  display: block;
  margin-top: 4rpx;
  font: 400 max(21rpx, 10px)/1.4 var(--sans);
  color: rgba(33, 30, 26, .42);
}
/* 许可类型做成可点的胶囊：用户会想"Apache-2.0 到底是什么意思" */
/* 可点胶囊：原来 8rpx 内边距只有 19dp 高，点不准。
   min-height 用 46px：2rpx 边框在 WebView 里会把 44 量成 43。 */
.lic {
  flex: none;
  display: inline-flex; align-items: center;
  /* MIT 这种短标签宽度不够：padding 从 16rpx 加大到 32rpx */
  min-width: 44px;
  min-height: 50px; box-sizing: border-box;
  margin-top: 2rpx;
  padding: 0 32rpx;
  border-radius: 999rpx;
  font: 600 max(22rpx, 11px)/1 var(--mono);
  letter-spacing: .5rpx;
}
.lic.apache { color: var(--rust-deep); background: rgba(169, 80, 47, .1); }
.lic.mit { color: #2f6b4f; background: rgba(47, 107, 79, .1); }
.lic:active { opacity: .7; }

.own {
  display: block;
  margin-top: 14rpx;
  font: 400 max(23rpx, 11px)/1.7 var(--sans);
  color: rgba(33, 30, 26, .66);
}

.doc-foot { margin-top: 44rpx; padding-top: 24rpx; border-top: 2rpx solid var(--line); }
.foot-line {
  display: block;
  font: 400 max(21rpx, 10px)/1.7 var(--sans);
  color: rgba(33, 30, 26, .42);
}

/* 摘要弹层：和 App 其他弹层同一套纸感 */
.lic-mask {
  position: fixed;
  top: 0; left: 0; right: 0; bottom: 0;
  z-index: 9999;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 48rpx;
  box-sizing: border-box;
  background: rgba(20, 18, 16, .42);
}
/* 下滑关闭许可详情 */
.lic-grab { display: block; padding: 12rpx 0 0; touch-action: none; }
.lic-grab::after { content: ''; display: block; width: 72rpx; height: 8rpx; border-radius: 4rpx; margin: 0 auto; background: rgba(33,30,26,.16); }
.lic-card { transition: transform .22s cubic-bezier(.22, 1, .36, 1); }
.lic-card.dragging { transition: none; }
.lic-card {
  width: 100%;
  max-width: 620rpx;
  padding: 36rpx 36rpx 28rpx;
  box-sizing: border-box;
  border-radius: 26rpx;
  background: var(--paper);
  box-shadow: 0 24rpx 70rpx rgba(20, 18, 16, .22);
}
.lic-en {
  display: block;
  font: 600 max(19rpx, 10px)/1 var(--mono);
  letter-spacing: 3rpx;
  color: var(--rust);
}
.lic-title {
  display: block;
  margin-top: 12rpx;
  font: 700 34rpx/1.4 var(--serif);
  color: var(--ink);
}
.lic-list { margin-top: 16rpx; }
.lic-li {
  display: block;
  margin-top: 10rpx;
  font: 400 max(24rpx, 11px)/1.7 var(--sans);
  color: rgba(33, 30, 26, .74);
}
.lic-note {
  display: block;
  margin-top: 18rpx;
  font: 400 max(20rpx, 10px)/1.5 var(--sans);
  color: rgba(33, 30, 26, .42);
}
.lic-btn {
  margin-top: 22rpx;
  min-height: 88rpx;
  border-radius: 999rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--paper);
  background: var(--rust);
  font: 600 max(27rpx, 12px)/1 var(--serif);
}
</style>
