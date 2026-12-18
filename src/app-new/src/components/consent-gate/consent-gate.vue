<template>
  <!-- 整体改成纵向 flex：上方「可滚区」+ 下方「吸底操作区」两段。
       200% 字号时正文变高，滚动区自己滚；按钮独立成 flex:none 的一段永远贴底可见。
       绝不把可滚内容放进 align-items:center 的 flex 容器——内容一超高，
       顶部标题就被顶到视口外裁掉、底部按钮掉出屏幕，且无法滚动（真机踩过）。 -->
  <view class="gate">
    <!-- 不用 <scroll-view>（uni 的嵌套 height:100% 壳在部分 WebView 上把内容裁在中途：
         小屏繁「第3条截到『選徹底』」、200%「第2条截断/第3条压按钮下」）。
         普通块 + overflow-y:auto，滚动容器就是它自己。 -->
    <view class="gate-scroll">
      <view class="gate-inner">
        <text class="gate-en">{{ $t('eyebrow.beforeYouStart') }}</text>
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
      </view>
    </view>

    <view class="gate-acts">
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
  /* 关键：纵向两段式，不再 align-items:center 居中整块内容。
     居中容器一旦内容超高，顶/底都会被裁进视口外且滚不到（200% 字号踩过）。 */
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  background: var(--paper);
}
/* 可滚区：flex:1 + min-height:0 拿到确定高度，scroll-view 才能滚。
   左右内边距放这里而不是 .gate，避免压缩底部按钮区。 */
.gate-scroll {
  flex: 1 1 auto;
  min-height: 0;
  width: 100%;
  box-sizing: border-box;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  padding: 48rpx 44rpx 40rpx;
}
.gate-inner {
  width: 100%;
  max-width: 620rpx;
  margin: 0 auto;
}
.gate-en {
  display: block;
  font: 600 max(20rpx, 11px)/1 var(--mono);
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
  font: 600 max(21rpx, 11px)/34rpx var(--mono);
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
  /* 隐私政策/用户协议链接：视觉字号不变，热区撑到 48px 高（iPad 实测 59×28 偏小） */
  display: inline-flex;
  align-items: center;
  min-height: 48px;
  padding: 10rpx 4rpx;
}
.doc-dot { font: 400 max(22rpx, 11px)/1 var(--sans); color: var(--faint); }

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
  font: 400 max(22rpx, 11px)/1.6 var(--sans);
  color: rgba(33, 30, 26, .55);
}

/* 吸底操作区：flex:none 固定在两段布局底部，不随正文滚动。
   顶部描边 + 不透明纸底，滚到内容末尾时按钮区始终清晰可见、点得到。 */
.gate-acts {
  position: relative;
  flex: 0 0 auto;
  width: 100%;
  box-sizing: border-box;
  padding: 20rpx 44rpx calc(20rpx + env(safe-area-inset-bottom));
  background: var(--paper);
  border-top: 2rpx solid var(--line);
}
/* 按钮栏上方的渐隐：200% 字号时正文第一屏只露到第 2 条，底行被容器边缘切一半，
   看着像"被按钮栏盖住"。加一条纸色渐隐提示"下面还有内容，可上滑"。 */
.gate-acts::before {
  content: ''; position: absolute; left: 0; right: 0; top: -36px; height: 36px;
  background: linear-gradient(to bottom, rgba(243, 238, 228, 0), var(--paper));
  pointer-events: none;
}
.acts {
  display: flex;
  gap: 16rpx;
  width: 100%;
  max-width: 620rpx;
  margin: 0 auto;
}
.btn {
  flex: 1;
  min-height: 92rpx;
  border-radius: 999rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  font: 600 max(28rpx, 12px)/1.3 var(--serif);
  /* 200% 字号下按钮文字会换行/变高，允许纵向长高，别把文字裁在固定高度里 */
  box-sizing: border-box;
  padding: 12rpx 8rpx;
  text-align: center;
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

/* 大屏/平板/折叠展开：首启闸门卡片别再卡在 620rpx(≈310px)。
   跟 App.vue 的内容列约定一致，宽度随屏放宽但留可读上限，居中不贴边。 */
@media (min-width: 600px) {
  html:not(.pc-h5-frame) .gate-inner,
  html:not(.pc-h5-frame) .acts { max-width: 720px; }
  html:not(.pc-h5-frame) .gate-scroll { padding-left: 0; padding-right: 0; }
  html:not(.pc-h5-frame) .gate-acts { padding-left: 0; padding-right: 0; }
}
@media (min-width: 900px) {
  html:not(.pc-h5-frame) .gate-inner,
  html:not(.pc-h5-frame) .acts { max-width: 820px; }
}
</style>
