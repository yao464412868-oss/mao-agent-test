<template>
  <view class="gate">
    <view class="gate-inner">
      <text class="gate-en">BEFORE YOU START</text>
      <text class="gate-title">{{$t('consent.t01')}}</text>

      <view class="pt">
        <text class="pt-n">1</text>
        <view class="pt-b">
          <text class="pt-h">{{$t('consent.t02')}}</text>
          <text class="pt-p">{{$t('consent.t03')}}</text>
        </view>
      </view>

      <view class="pt">
        <text class="pt-n">2</text>
        <view class="pt-b">
          <text class="pt-h">{{$t('consent.t04')}}</text>
          <text class="pt-p">{{$t('consent.t05')}}</text>
        </view>
      </view>

      <view class="pt">
        <text class="pt-n">3</text>
        <view class="pt-b">
          <text class="pt-h">{{$t('consent.t06')}}</text>
          <text class="pt-p">{{$t('consent.t07')}}</text>
        </view>
      </view>

      <view class="docs">
        <text role="button" class="doc-link" @tap="openDoc('privacy')">{{$t('consent.t08')}}</text>
        <text class="doc-dot">·</text>
        <text role="button" class="doc-link" @tap="openDoc('terms')">{{$t('consent.t09')}}</text>
      </view>

      <!-- 拒绝之后不能只是"没反应"：要说明后果，并保留再次同意的入口 -->
      <view v-if="refused" class="refused">
        <text class="refused-t">{{$t('consent.t10')}}</text>
        <text class="refused-p">{{$t('consent.t11')}}</text>
      </view>

      <view class="acts">
        <view v-if="!refused" class="btn ghost" @tap="refused = true"><text>{{$t('consent.t12')}}</text></view>
        <view class="btn primary" @tap="$emit('agree')"><text>{{$t('consent.t13')}}</text></view>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * 首启同意闸门。
 *
 * 为什么必须有：原来启动即进入对话、即开始写本地数据，属于"未告知即处理"。
 * 《个人信息保护法》要求在处理前告知并取得同意，各应用商店也都把这作为必检项。
 *
 * 三个刻意的设计：
 *   1) 讲事实不讲套话——用户读得完，才可能真的知情
 *   2) 拒绝不是静默失败：说明后果，并保留"从头再来"的入口
 *   3) 不预勾选、不默认同意，必须主动点
 */
import { ref } from 'vue'

const emit = defineEmits<{ (e: 'agree'): void }>()
const refused = ref(false)

function openDoc(type: 'privacy' | 'terms') {
  uni.navigateTo({ url: '/pages/legal/legal?type=' + type })
}
</script>

<style scoped>
.gate {
  position: fixed;
  top: 0; left: 0; right: 0; bottom: 0;
  /* 压过 tabbar 与所有弹层：这一屏不能绕过 */
  z-index: 10000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 40rpx 44rpx calc(40rpx + env(safe-area-inset-bottom));
  box-sizing: border-box;
  background: var(--paper);
}
.gate-inner {
  width: 100%;
  max-width: 620rpx;
}
.gate-en {
  display: block;
  font: 600 max(20rpx, 10px)/1 var(--mono);
  letter-spacing: 3rpx;
  color: var(--rust);
}
.gate-title {
  display: block;
  margin-top: 16rpx;
  font: 700 44rpx/1.3 var(--serif);
  color: var(--ink);
}

.pt {
  display: flex;
  gap: 18rpx;
  margin-top: 30rpx;
}
.pt-n {
  flex: none;
  width: 34rpx;
  height: 34rpx;
  margin-top: 4rpx;
  border-radius: 50%;
  text-align: center;
  font: 600 max(21rpx, 10px)/34rpx var(--mono);
  color: var(--paper);
  background: var(--rust);
}
.pt-b { flex: 1; min-width: 0; }
.pt-h {
  display: block;
  font: 600 max(27rpx, 12px)/1.4 var(--serif);
  color: var(--ink);
}
.pt-p {
  display: block;
  margin-top: 8rpx;
  font: 400 max(24rpx, 11px)/1.72 var(--sans);
  color: rgba(33, 30, 26, .68);
}

.docs {
  display: flex;
  align-items: center;
  gap: 12rpx;
  margin-top: 34rpx;
  padding-top: 22rpx;
  border-top: 2rpx solid var(--line);
}
.doc-link {
  font: 500 max(24rpx, 11px)/1 var(--sans);
  color: var(--rust);
  padding: 10rpx 0;
}
.doc-dot { font: 400 max(22rpx, 10px)/1 var(--sans); color: var(--faint); }

.refused {
  margin-top: 24rpx;
  padding: 18rpx 20rpx;
  border-radius: 14rpx;
  background: rgba(33, 30, 26, .04);
}
.refused-t {
  display: block;
  font: 600 max(24rpx, 11px)/1.4 var(--sans);
  color: var(--ink);
}
.refused-p {
  display: block;
  margin-top: 6rpx;
  font: 400 max(22rpx, 10px)/1.6 var(--sans);
  color: rgba(33, 30, 26, .55);
}

.acts {
  display: flex;
  gap: 16rpx;
  margin-top: 32rpx;
}
.btn {
  flex: 1;
  min-height: 92rpx;
  border-radius: 999rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  font: 600 max(28rpx, 12px)/1 var(--serif);
}
.btn.ghost {
  flex: 0 0 200rpx;
  color: var(--muted);
  border: 2rpx solid var(--line);
}
.btn.primary {
  color: var(--paper);
  background: var(--rust);
}
.btn:active { opacity: .82; }
</style>
