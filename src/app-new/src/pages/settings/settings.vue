<template>
  <view class="page">
    <!-- 原刊头已删；这里原本写死的「本期主笔 · 橘座」还是错数据 -->

    <!-- ============ 栏目头：只留一句定位，标题交给导航栏 ============ -->
    <view class="section-head">
      <text class="section-desc">{{$t('settings.t01')}}</text>
    </view>

    <!-- ============ 内容 ============ -->
    <scroll-view scroll-y class="content" :scroll-into-view="scrollInto" scroll-with-animation>
      <!-- 吸顶区块导航：整页 3 屏出头，靠它直达，不让用户从上拉到下。
           只在设置页出现——这一页区块多且互相独立，跳比滚有效。 -->
      <view class="secnav">
        <!-- 200% 字号 / 窄屏：8 个标签一排放不下，不能靠箭头横滑（箭头会压住
             「存储/关于」、最后一项永远点不到）→ 改成 flex-wrap 换行，
             所有标签始终完整可见、可点。100% 下仍是一行。 -->
        <view class="secnav-inner">
          <view
            v-for="n in NAVS" :key="n.id"
            class="navchip" :class="{ on: activeNav === n.id }"
            @tap="jumpTo(n.id)"
            role="tab" :aria-selected="activeNav === n.id"
          ><text>{{ $t(n.key) }}</text></view>
        </view>
      </view>

      <!-- 换机 / 备份（B0 前置到顶部）：导出 / 从备份导入 / 面对面传 三个动作直接摆出来，
           状态只认「真的主动备份成功过」—— 没备过就直说没备过，不拿自动落盘时间充数 -->
      <view id="card-quickbk" class="card glass qbk">
        <view class="qbk-head">
          <text class="qbk-title">{{ $t('bk2.quickTitle') }}</text>
          <text class="qbk-sub" :class="{ warn: !bkEver }">{{ bkQuickSub }}</text>
        </view>
        <view class="qbk-acts">
          <view class="qbk-btn primary" @tap="doBackupNow()" role="button"><text>{{ $t('bk2.expBtn') }}</text></view>
          <view class="qbk-btn" @tap="importFromFile" role="button"><text>{{ $t('bk2.impBtn') }}</text></view>
          <view class="qbk-btn" :class="{ dis: !quickNearbyOk }" @tap="quickNearby" role="button"><text>{{ $t('bk2.nearbyBtn') }}</text></view>
        </view>
        <text v-if="!quickNearbyOk" class="qbk-note">{{ $t('bk2.nearbyOff') }}</text>
      </view>

      <!-- 0 离线锁（默认开）。老用户已配云端+Key 的迁移为关；开了就不发任何云端请求 -->
      <view id="card-offline" class="card glass offline-card">
        <view class="offline-row">
          <view class="offline-texts">
            <text class="offline-title">{{ $t('settings.offTitle') }}</text>
            <text class="offline-sub">{{ offlineLocked ? $t('settings.offOn') : $t('settings.offOff') }}</text>
          </view>
          <view class="switch" :class="{ on: offlineLocked }" @tap="toggleOfflineLock" role="switch" :aria-checked="offlineLocked" :aria-label="$t('settings.offTitle')">
            <view class="switch-dot"></view>
          </view>
        </view>
      </view>

      <!-- ① 对话引擎（本页主操作） -->
      <view id="card-engine" class="card glass">
        <view class="section-head-inner head-tap" @tap="engineOpen = !engineOpen" :aria-expanded="engineOpen">
          <view>
            <text class="section-en">{{ $t('eyebrow.engine') }}</text>
            <text class="card-title">{{$t('settings.t02')}}</text>
          </view>
          <view class="head-right">
            <text class="card-rule">{{ curEngineName }}</text>
            <view class="chev fold-caret" :class="{ on: engineOpen }" aria-hidden="true" />
          </view>
        </view>
        <text v-if="!engineOpen" class="fold-hint">{{ engineHint }}</text>

        <block v-if="engineOpen">

        <view
          v-for="e in engines"
          :key="e.id"
          class="engine-item"
          :class="{ active: engine === e.id }"
          @tap="chooseEngine(e.id)"
          role="radio" :aria-checked="engine === e.id"
        >
          <view class="engine-icon" :class="e.tone" aria-hidden="true"><text>{{ e.icon }}</text></view>
          <view class="engine-info">
            <view class="ename-row">
              <text class="ename">{{ $t(e.name) }}</text>
              <text v-if="e.recommend" class="rec">{{$t('settings.t03')}}</text>
            </view>
            <text class="edesc">{{ $t(e.desc) }}</text>
          </view>
          <view class="radio" :class="{ on: engine === e.id }" aria-hidden="true"><view class="radio-dot"></view></view>
        </view>

        <!-- 选中端侧才展开模型管理（模型随安装包内置，首次解压后长期离线） -->
        <view v-if="engine === 'preset'" class="api-box">
          <text class="api-label">{{ $t('settings.t89', [deviceInfo.stateLabel]) }}</text>
          <text class="note" v-if="hasNative">{{$t('settings.t04')}}</text>
          <text class="note" v-else>{{$t('settings.t05')}}</text>
          <text class="note" v-if="deviceInfo.detail">{{ deviceInfo.detail }}</text>
          <view v-if="deviceInfo.state === 'downloading' || deviceInfo.state === 'preparing'" class="dl-bar" role="progressbar" :aria-label="$t('a11y.modelProgress')">
            <view class="dl-fill" :style="{ width: deviceInfo.progress + '%' }"></view>
          </view>
          <view v-if="hasNative" class="dev-actions">
            <view v-if="deviceInfo.state === 'preparing'" class="dev-btn ghost">{{ $t('settings.t90', [deviceInfo.progress]) }}</view>
            <view v-else-if="deviceInfo.state === 'loading'" class="dev-btn ghost">{{ $t('common.loading') }}</view>
            <view v-else-if="deviceInfo.state === 'downloading'" class="dev-btn ghost">{{ $t('settings.t90', [deviceInfo.progress]) }}</view>
            <view v-else-if="deviceInfo.state === 'ready'" class="dev-btn ghost" @tap="tryLoadDevice">{{ $t('settings.t91') }}</view>
            <view v-else-if="deviceInfo.state === 'loaded' && deviceInfo.woken" class="dev-btn ghost">{{ $t('settings.t92') }}</view>
            <view v-else-if="deviceInfo.state === 'loaded'" class="dev-btn ghost" @tap="tryLoadDevice">{{ $t('settings.t91') }}</view>
            <view v-else class="dev-btn" @tap="tryLoadDevice">{{ $t('common.retry') }}</view>
          </view>
          <text v-if="deviceInfo.state === 'unsupported'" class="note warn">{{ deviceInfo.detail }}</text>
          <text v-if="!hasNative" class="note">{{$t('settings.t06')}}</text>
          <text v-else class="note">{{$t('settings.t07')}}</text>
        </view>

        <!-- ② 陪伴：主动行为的出口。轻打扰的前提是用户能关掉 -->
        <view class="presence-box">
          <!-- 关系阶段：用户应该一眼看到「我跟它到哪一步了」 -->
          <view class="relation-row">
            <text class="relation-day">{{ $t('settings.t93', [relation.dayN]) }}</text>
            <text class="relation-label">{{ relation.label }}</text>
            <text class="relation-hint">{{ relation.hint }}</text>
          </view>

          <view class="presence-head">
            <view class="presence-texts">
              <text class="presence-title">{{$t('settings.t08')}}</text>
              <text class="presence-sub">{{ presenceCfg.enabled ? activeLevelText : $t('settings.t94') }}</text>
            </view>
            <switch
              :checked="presenceCfg.enabled"
              color="#b5643c"
              @change="onPresenceToggle"
              :aria-label="$t('settings.t08')"
            />
          </view>

          <view v-if="presenceCfg.enabled" class="presence-levels">
            <!-- 这行是必要的：三档是上面那个开关的"细分"，不是并列的另一件事。
                 没有它，用户看到的是"一个开关 + 三个按钮"，会以为要各设一次。 -->
            <text class="levels-cap">{{$t('settings.t09')}}</text>
            <view
              v-for="lv in presenceLevels"
              :key="lv.id"
              class="pl-item"
              :class="{ on: presenceCfg.level === lv.id }"
              @tap="setPresenceLevel(lv.id)"
              role="radio" :aria-checked="presenceCfg.level === lv.id"
            >
              <text class="pl-name">{{ $t('level.' + lv.id) }}</text>
              <text class="pl-desc">{{ $t('level.' + lv.id + '_d') }}</text>
            </view>
          </view>

          <!-- 免打扰必须写明时段（专家约束），而不是让用户猜 -->
          <view v-if="presenceCfg.enabled" class="quiet-row" @tap="toggleQuiet" role="switch" :aria-checked="presenceCfg.quiet" :aria-label="$t('settings.t10')">
            <view class="quiet-info">
              <text class="quiet-title">{{$t('settings.t10')}}</text>
              <text class="quiet-sub">{{$t('settings.t11')}}</text>
            </view>
            <view class="quiet-check" :class="{ on: presenceCfg.quiet }" aria-hidden="true"><view class="quiet-dot"></view></view>
          </view>

          <!-- 系统通知心跳（B0 打底）：App 没开时也能收到「真事」通知。
               独立命名空间（h_）与提醒共用同一个原生对账列表；只发昨天症状的次日跟进，
               静音 22:30–7:00、一天最多 1 条、可暂停 7 天；没有记录就不发 -->
          <view class="heart-box">
            <view class="quiet-row heart-head" @tap="toggleHeart" role="switch" :aria-checked="heartOn" :aria-label="$t('settings.hbTitle')">
              <view class="quiet-info">
                <text class="quiet-title">{{ $t('settings.hbTitle') }}</text>
                <text class="quiet-sub">{{ heartSub }}</text>
              </view>
              <view class="switch" :class="{ on: heartOn }" @tap.stop="toggleHeart" role="switch" :aria-checked="heartOn" :aria-label="$t('settings.hbTitle')"><view class="switch-dot"></view></view>
            </view>
            <view v-if="heartOn" class="heart-pause-row" @tap="toggleHeartPause" role="button">
              <view class="quiet-info">
                <text class="heart-pause-t">{{ heartPaused ? $t('settings.hbResume') : $t('settings.hbPause') }}</text>
                <text class="quiet-sub">{{ heartPaused ? $t('settings.hbPausedSub', [heartPauseDate]) : $t('settings.hbPauseSub') }}</text>
              </view>
              <text class="row-arrow">›</text>
            </view>
          </view>
        </view>

        <!-- 进阶：默认收起。普通用户看不到 API，也就不会被"必须配 Key"绑住 -->
        <view v-if="!advanced" class="adv-row" @tap="enableAdvanced">
          <view class="adv-info">
            <text class="adv-title">{{$t('settings.t12')}}</text>
            <text class="adv-sub">{{$t('settings.t13')}}</text>
          </view>
          <text class="adv-arrow">›</text>
        </view>

        <view v-else id="api-key-box" class="api-box">
          <view class="adv-head">
            <text class="api-label">{{$t('settings.t14')}}</text>
            <text class="adv-close" @tap="disableAdvanced">{{$t('settings.t15')}}</text>
          </view>
          <text class="note">{{$t('settings.t16')}}</text>

          <!-- 攻略入口：会配 API 的人不需要，不会配的人必须看到 -->
          <view class="guide-entry" @tap="openApiGuide">
            <text class="guide-entry-mark">?</text>
            <view class="guide-entry-info">
              <text class="guide-entry-title">{{$t('settings.t17')}}</text>
              <text class="guide-entry-sub">{{$t('settings.t18')}}</text>
            </view>
            <text class="adv-arrow">›</text>
          </view>

          <input id="api-key-input" v-model="apiKey" class="input" :class="{ arrive: apiArrive }" type="password" :focus="apiFocus" :placeholder="$t('settings.t95')" @blur="onApiKeyBlur" />
          <!-- 原来只写"Key 不上传"，读起来像整个功能都不联网。
               事实是：开启后对话正文会发给这个服务商，选 OpenAI 就是发到境外。
               隐私政策里也写了同一条，两处必须一致。 -->
          <text class="note">{{$t('settings.t19')}}</text>
          <input v-model="cloudBase" class="input" placeholder="https://api.openai.com/v1" @blur="onCfgBlur" />
          <input v-model="cloudModel" class="input" placeholder="gpt-4o-mini" @blur="onCfgBlur" />

          <!-- 连接状态条：填完 Key 之后，用户唯一还想知道的就是"到底通没通"。
               连接中 / 成功 / 失败 三种状态共用一个位置——不弹窗、不打断输入，
               点条子本身可以重测。原来这块只能靠"发一句话看看它答不答"来猜。 -->
          <view class="conn" :class="connState" @tap="testCloud" role="status" aria-live="polite" :aria-label="$t('a11y.connStatus')">
            <view class="conn-dot"></view>
            <view class="conn-info">
              <text class="conn-title">{{ connTitle }}</text>
              <text class="conn-sub">{{ connSub }}</text>
            </view>
            <text v-if="connState !== 'testing'" class="conn-act">{{ connAct }}</text>
          </view>

          <!-- 总开关：把「用哪颗大脑」这件事从上面的引擎三选里提出来，
               做成一个能一眼看懂开/关的开关。 -->
          <view class="set-row tight">
            <view class="set-info">
              <text class="set-name">{{$t('settings.t20')}}</text>
              <text class="set-sub">{{ cloudOn ? $t('settings.t96') : $t('settings.t97') }}</text>
            </view>
            <view class="switch" :class="{ on: cloudOn }" @tap="toggleCloudBrain" role="switch" :aria-checked="cloudOn" :aria-label="$t('settings.t20')">
              <view class="switch-dot"></view>
            </view>
          </view>

          <view class="set-row tight">
            <view class="set-info">
              <text class="set-name">{{$t('settings.t21')}}</text>
              <text class="set-sub">{{$t('settings.t22')}}</text>
            </view>
            <view class="switch" :class="{ on: allowCloudFallback }" @tap="toggleCloudFallback" role="switch" :aria-checked="allowCloudFallback" :aria-label="$t('settings.t21')">
              <view class="switch-dot"></view>
            </view>
          </view>

          <!-- 上下文长度：三档预设（改 chat-limits.ts 的口径，下一次聊天立即生效） -->
          <view class="ctx-box">
            <text class="api-label">{{$t('settings.ctxTitle')}}</text>
            <view class="ctx-opts">
              <view v-for="op in CTX_OPTS" :key="op.id" class="ctx-opt" :class="{ on: ctxPreset === op.id }" @tap="chooseCtx(op.id)" role="radio" :aria-checked="ctxPreset === op.id">
                <text class="ctx-name">{{$t(op.lk)}}</text>
                <text class="ctx-sub">{{$t(op.sk)}}</text>
              </view>
            </view>
            <text class="note">{{$t('settings.ctxNote')}}</text>
          </view>
        </view>
        </block>
      </view>

      <!-- ② 语言：放在第二张，首屏可见又不会挤掉主操作（对话引擎）。
           只有两档时不值得做子页面，用滚轮就地选 -->
      <view id="card-lang" class="card glass">
        <view class="section-head-inner">
          <view>
            <text class="section-en">{{ $t('eyebrow.language') }}</text>
            <text class="card-title">{{$t('settings.t23')}}</text>
          </view>
          <text class="card-rule">02</text>
        </view>

        <view class="set-row link" @tap="langOpen = true">
          <view class="set-info">
            <text class="set-name">{{$t('settings.t24')}}</text>
            <text class="set-sub">{{$t('settings.t25')}}</text>
          </view>
          <text class="row-value">{{ localeName }}</text>
          <text class="row-arrow">›</text>
        </view>
      </view>

      <!-- ③ 声音与通知 -->
      <!-- ② 声音与通知：原来这一张卡里还塞着"我的猫""换性格""两份法律文本""清空数据"，
           五件不相干的事挤在 901px 里。现在只留"听"和"响"，其余各自独立成卡 -->
      <view id="card-voice" class="card glass">
        <view class="section-head-inner">
          <view>
            <text class="section-en">{{ $t('eyebrow.voiceNotice') }}</text>
            <text class="card-title">{{$t('settings.t26')}}</text>
          </view>
          <text class="card-rule">03</text>
        </view>

        <view class="set-row">
          <view class="set-info">
            <text class="set-name">{{$t('settings.t27')}}</text>
            <text class="set-sub">{{$t('settings.t28')}}</text>
          </view>
          <view class="switch" :class="{ on: voiceOn }" @tap="toggleVoice" role="switch" :aria-checked="voiceOn" :aria-label="$t('settings.t27')">
            <view class="switch-dot"></view>
          </view>
        </view>

        <!-- 音色：换的是"谁在说话"，不是开关。点一下当场试听。
             默认收起——9 个音色块铺开要 120px，而配好之后基本不会再动 -->
        <view class="voice-block">
          <view class="voice-head head-tap" @tap="voiceOpen = !voiceOpen" :aria-expanded="voiceOpen">
            <text class="voice-title">{{$t('settings.t29')}}</text>
            <text class="voice-hint">{{ $t('voice.' + curVoice.id) }}{{ voiceOpen ? '' : ' · ' + $t('settings.voiceSwap') }}</text>
            <view class="chev fold-caret" :class="{ on: voiceOpen }" aria-hidden="true" />
          </view>
          <block v-if="voiceOpen">
            <view class="voice-grid">
            <view
              v-for="v in voices"
              :key="v.id"
              class="voice-chip" role="radio" :aria-checked="v.id === voiceId"
              :class="{ on: v.id === voiceId }"
              @tap="pickVoice(v.id)"
            >
              <text class="vc-name">{{ $t('voice.' + v.id) }}</text>
              <text class="vc-sex">{{ v.gender === 'female' ? $t('settings.t98') : $t('settings.t99') }}</text>
            </view>
          </view>
          <text class="voice-desc">{{ $t('voice.' + curVoice.id + '_d') }}</text>
          <!-- 没连 tts-server 不等于没声音：系统朗读一直能用。
               原来这里只写「连不上 xx」，用户会以为朗读坏了 -->
          <text v-if="ttsDown" class="voice-warn" @tap="editTtsBase">{{ nativeVoice ? $t('settings.t134') : $t('settings.t100', [ttsBaseUrl]) }}</text>
          </block>
        </view>

        <view class="set-row">
          <view class="set-info">
            <text class="set-name">{{$t('settings.t30')}}</text>
            <text class="set-sub">{{$t('settings.t31')}}</text>
          </view>
          <view class="switch" :class="{ on: notifyEnabled }" @tap="toggleNotify" role="switch" :aria-checked="notifyEnabled" :aria-label="$t('settings.t30')">
            <view class="switch-dot"></view>
          </view>
        </view>

        <!-- 提醒准时响：国产 ROM 的"自启动/后台运行/省电策略"默认对我们不利，
             实测华为息屏后会把闹钟推到 5 天后。这里给按品牌定制的三步引导。 -->
        <view class="set-row link" @tap="openOem">
          <view class="set-info">
            <text class="set-name">{{ $t('oem.title') }}</text>
            <text class="set-sub">{{ batteryOk ? $t('oem.stateOn') : $t('oem.stateOff') }}</text>
          </view>
          <text class="row-arrow">›</text>
        </view>
      </view>

      <!-- ③ 我的猫：从「通知与隐私」里拆出来。切猫和换性格跟"声音/通知"没关系 -->
      <view id="card-cats" class="card glass">
        <view class="section-head-inner">
          <view>
            <text class="section-en">{{ $t('eyebrow.myCats') }}</text>
            <text class="card-title">{{$t('settings.t32')}}</text>
          </view>
          <text class="card-rule">04</text>
        </view>

        <view class="set-row link" @tap="openPets">
          <view class="set-info">
            <text class="set-name">{{$t('settings.t33')}}</text>
            <text class="set-sub">{{$t('settings.t34')}}</text>
          </view>
          <text class="row-arrow">›</text>
        </view>

        <view class="set-row link" @tap="changeCat">
          <view class="set-info">
            <text class="set-name">{{$t('settings.t35')}}</text>
            <text class="set-sub">{{$t('settings.t36')}}</text>
          </view>
          <text class="row-arrow">›</text>
        </view>
      </view>

      <!-- ④ 声明与数据：法律文本 + 危险操作收在一处。
           原来"隐私政策/用户协议/清空数据"混在声音卡里，而这张卡又链了一次隐私政策，
           同一件事在两处出现，用户不知道该点哪个。 -->
      <view id="card-notice" class="card glass">
        <view class="section-head-inner">
          <view>
            <text class="section-en">{{ $t('eyebrow.noticeData') }}</text>
            <text class="card-title">{{$t('settings.t37')}}</text>
          </view>
          <text class="card-rule">05</text>
        </view>

        <view class="set-row link" @tap="openSheet('compliance')">
          <view class="set-info">
            <text class="set-name">{{$t('settings.t38')}}</text>
            <text class="set-sub">{{$t('settings.t39')}}</text>
          </view>
          <text class="row-arrow">›</text>
        </view>

        <view class="set-row link" @tap="goLegal('privacy')">
          <view class="set-info">
            <text class="set-name">{{$t('settings.t40')}}</text>
            <text class="set-sub">{{$t('settings.t41')}}</text>
          </view>
          <text class="row-arrow">›</text>
        </view>

        <view class="set-row link" @tap="goLegal('terms')">
          <view class="set-info">
            <text class="set-name">{{$t('settings.t42')}}</text>
            <text class="set-sub">{{$t('settings.t43')}}</text>
          </view>
          <text class="row-arrow">›</text>
        </view>

        <view class="set-row link danger" @tap="openSheet('clear')">
          <view class="set-info">
            <text class="set-name">{{$t('settings.t44')}}</text>
            <text class="set-sub">{{$t('settings.t45')}}</text>
          </view>
          <text class="row-arrow">›</text>
        </view>
      </view>

      <!-- ⑤ 存储管理：不设条数上限，让用户看见占用、自己决定删什么 -->
      <view id="card-storage" class="card glass">
        <view class="section-head-inner">
          <view>
            <text class="section-en">{{ $t('eyebrow.storage') }}</text>
            <text class="card-title">{{$t('settings.t46')}}</text>
          </view>
          <text class="card-rule">06</text>
        </view>

        <view class="storage-stat">
          <view>
            <text class="storage-num">{{ momentN }}</text>
            <text class="storage-unit">{{$t('settings.t47')}}</text>
          </view>
          <view class="storage-size">
            <text class="storage-num">{{ storageText }}</text>
            <text class="storage-unit">{{$t('settings.t48')}}</text>
          </view>
        </view>

        <view class="set-row link" @tap="onReleaseFull">
          <view class="set-info">
            <text class="set-name">{{$t('settings.t49')}}</text>
            <text class="set-sub">{{$t('settings.t50')}}</text>
          </view>
          <text class="row-arrow">›</text>
        </view>
        <view class="storage-note">{{ $t('settings.t101') }}</view>

        <!-- 拍摄来源（85 号）：系统相机画质最好，但华为等会多一步 ✓ 确认、录像 4K 体积大 —— 给两个独立开关，随时可退回 App 内相机 -->
        <view class="camset">
          <text class="camset-title">{{ $t('cam.setTitle') }}</text>
          <view class="set-row">
            <view class="set-info">
              <text class="set-name">{{ $t('cam.photoSys') }}</text>
              <text class="set-sub">{{ $t('cam.photoSysSub') }}</text>
            </view>
            <view class="switch" :class="{ on: sysPhotoOn && sysCamOk, dis: !sysCamOk }" @tap="toggleSysPhoto" role="switch" :aria-checked="sysPhotoOn" :aria-label="$t('cam.photoSys')">
              <view class="switch-dot"></view>
            </view>
          </view>
          <view class="set-row">
            <view class="set-info">
              <text class="set-name">{{ $t('cam.videoSys') }}</text>
              <text class="set-sub">{{ $t('cam.videoSysSub') }}</text>
            </view>
            <view class="switch" :class="{ on: sysVideoOn && sysCamOk, dis: !sysCamOk }" @tap="toggleSysVideo" role="switch" :aria-checked="sysVideoOn" :aria-label="$t('cam.videoSys')">
              <view class="switch-dot"></view>
            </view>
          </view>
          <text v-if="!sysCamOk" class="storage-note">{{ $t('cam.sysUnsupported') }}</text>
        </view>
      </view>

      <!-- ⑤ 备份：卸载会把数据一起清掉，这里给一条回来的路 -->
      <view id="card-backup" class="card glass bk-flex">
        <!-- 主卡片「换一台手机」：旧手机=状态卡之后；新手机（freshLocal）=排最上面 -->
        <view class="bk-move" :style="{ order: bkFresh ? 0 : 1 }">
          <view class="bk-move-head">
            <text class="bk-move-en">{{ bkFresh ? $t('bk2.newEyebrow') : $t('bk2.moveEyebrow') }}</text>
            <text class="bk-move-new">{{ $t('nb.tagNew') }}</text>
          </view>
          <text class="bk-move-title">{{ bkFresh ? $t('bk2.newTitle') : $t('bk2.moveTitle') }}</text>
          <view class="bk-move-primary" @tap="onNearbyPrimary" role="button">{{ bkFresh ? $t('bk2.newPrimary') : $t('bk2.movePrimary') }}</view>
          <text class="bk-move-sub">{{ $t('bk2.moveSub') }}</text>
          <view v-if="!bkFresh" class="bk-recv-link" @tap="openNearby('recv')" role="button">{{ $t('bk2.recvLink') }}</view>
          <view class="bk-move-row">
            <view v-if="!bkFresh" class="bk-move-btn" @tap="doBackupNow()" role="button">{{ $t('bk2.expBtn') }}</view>
            <view class="bk-move-btn" @tap="importFromFile" role="button">{{ $t('bk2.impBtn') }}</view>
          </view>
          <text class="bk-move-note">{{ $t('bk2.moveNote') }}</text>
        </view>

        <view class="bk-top" :style="{ order: bkFresh ? 1 : 0 }">
          <view class="section-head-inner">
            <view>
              <text class="section-en">{{ $t('eyebrow.backup') }}</text>
              <text class="card-title">{{$t('settings.t51')}}</text>
            </view>
            <text class="card-rule">07</text>
          </view>

          <text class="bk-lead">{{$t('settings.t52')}}</text>

          <view class="bk-stat">
            <view>
              <text class="bk-num">{{ bkTimeText }}</text>
              <text class="bk-unit">{{$t('settings.t53')}}</text>
            </view>
            <view>
              <text class="bk-num">{{ bkCount }}</text>
              <text class="bk-unit">{{$t('settings.t54')}}</text>
            </view>
          </view>
          <!-- 手动备份入口：81 号把它藏进「换一台手机」卡的「导出备份文件」里，状态区只写「上次备份」
               却不给按钮 → 用户找不到手动备份。这里明牌摆一个（和导出备份是同一动作：zip 存到 下载） -->
          <view v-if="!bkFresh" class="bk-now-btn" @tap="doBackupNow()" role="button">{{ $t('bk2.manualBtn') }}</view>
        </view>

        <view class="bk-bottom" :style="{ order: 2 }">
          <view class="set-row link" @tap="bkMoreOpen = !bkMoreOpen" role="button" :aria-expanded="bkMoreOpen">
            <view class="set-info">
              <text class="set-name">{{ $t('bk2.autoRow') }}</text>
              <text class="set-sub">{{ $t('bk2.autoRowSub', [bkAutoText]) }}</text>
            </view>
            <text class="row-arrow">{{ bkMoreOpen ? '⌄' : '›' }}</text>
          </view>
          <view v-if="bkMoreOpen" class="bk-more">
            <view class="bk-note">{{ $t('settings.t102', [bkAutoText]) }}</view>
            <view class="bk-note">{{ $t('settings.t103', [bkArchiveText]) }}</view>
          </view>

          <!-- 卸载前处理：系统不给"卸载时"的机会，只能把选择权提前摆出来 -->
          <view class="set-row link" @tap="openLeave">
            <view class="set-info">
              <text class="set-name">{{ $t('settings.t136') }}</text>
              <text class="set-sub">{{ $t('settings.t137') }}</text>
            </view>
            <text class="row-arrow">›</text>
          </view>

          <view class="bk-note">{{ $t('settings.t105') }}</view>
        </view>
      </view>

      <!-- ⑥ 反馈：底部留一个真人邮箱，客户有话说能直接落到作者手里 -->
      <view id="card-feedback" class="card glass">
        <view class="section-head-inner">
          <view>
            <text class="section-en">{{ $t('eyebrow.feedback') }}</text>
            <text class="card-title">{{$t('settings.t58')}}</text>
          </view>
          <text class="card-rule">08</text>
        </view>

        <text class="fb-lead">{{$t('settings.t59')}}</text>

        <view class="fb-mail" @tap="openFeedback">
          <view class="fb-mail-info">
            <text class="fb-mail-label">{{$t('settings.t60')}}</text>
            <text class="fb-mail-addr">{{ SUPPORT_EMAIL || $t('settings.t106') }}</text>
          </view>
          <text class="fb-mail-go">{{$t('settings.t61')}}</text>
        </view>

        <text class="fb-note">{{$t('settings.t62')}}</text>
      </view>

      <!-- ⑦ 关于：版本 + 数据承诺。上架审核要找得到这些，用户也该找得到 -->
      <view id="card-about" class="card glass">
        <view class="section-head-inner">
          <view>
            <text class="section-en">{{ $t('eyebrow.about') }}</text>
            <text class="card-title">{{$t('settings.t63')}}</text>
          </view>
          <text class="card-rule">09</text>
        </view>
        <view class="set-row link" @tap="aboutOpen = true">
          <view class="set-info">
            <text class="set-name">{{$t('settings.t64')}}</text>
            <text class="set-sub">{{ $t('settings.t107', [APP_VERSION]) }}</text>
          </view>
          <text class="row-arrow">›</text>
        </view>

        <!-- 备案号：工信部要求应用内可查，小米等商店会逐项核对。
             APP_ICP 为空时整行不渲染，避免出现"陕ICP备"这种半截文案。 -->
        <view v-if="APP_ICP" class="set-row">
          <view class="set-info">
            <text class="set-name">{{$t('settings.t135')}}</text>
            <text class="set-sub">{{ APP_ICP }}</text>
          </view>
        </view>

        <!-- 开源许可：Apache-2.0 要求再分发时保留署名，用户和审核都要能找到 -->
        <view class="set-row link" @tap="goLicenses">
          <view class="set-info">
            <text class="set-name">{{$t('settings.t65')}}</text>
            <text class="set-sub">{{$t('settings.t66')}}</text>
          </view>
          <text class="row-arrow">›</text>
        </view>
      </view>
    </scroll-view>

    <!-- 关于弹层：不用外链、不写法律套话，直接说清"数据在哪" -->
    <!-- ============ 让提醒准时响：按品牌给三步，并给一键跳转 ============ -->
    <view v-if="oemOpen" class="sheet-mask" @tap="oemOpen = false" role="dialog" aria-modal="true">
      <view class="sheet glass" :class="{ dragging: oemDrag.dragging }" :style="oemDrag.style" @tap.stop>
        <view class="drag-handle" @touchstart="oemDrag.start" @touchmove.stop="oemDrag.move" @touchend="oemDrag.end" @touchcancel="oemDrag.end"></view>
        <text class="sheet-en">{{ $t('eyebrow.background') }}</text>
        <text class="sheet-title">{{ $t('oem.title') }}</text>
        <text class="sheet-body">{{ $t('oem.intro') }}</text>
        <text class="oem-state" :class="{ on: batteryOk }">{{ batteryOk ? $t('oem.stateOn') : $t('oem.stateOff') }}</text>
        <text class="oem-brand">{{ $t(oemStep.nameKey) }}</text>
        <view class="oem-steps">
          <view v-for="(k, i) in oemStep.steps" :key="k" class="oem-step">
            <text class="oem-num">{{ i + 1 }}</text>
            <text class="oem-txt">{{ $t(k) }}</text>
          </view>
        </view>
        <!-- 诚实的兜底说明：华为/部分 ROM 会拒绝第三方拉起系统管理页（实测报
             SecurityException: requires com.huawei.permission.external_app_settings.USE_COMPONENT），
             按钮点了可能没反应。与其让用户以为坏了，不如直说可以手动按上面三步设。 -->
        <text class="oem-tip">{{ $t('oem.tipManual') }}</text>
        <view class="sheet-actions">
          <view class="sheet-btn" @tap="goAutoStart"><text>{{ $t('oem.goAutoStart') }}</text></view>
          <view class="sheet-btn ghost" @tap="goBatteryOpt"><text>{{ $t('oem.goBattery') }}</text></view>
          <view class="sheet-btn ghost" @tap="recheckOem"><text>{{ $t('oem.recheck') }}</text></view>
        </view>
      </view>
    </view>

    <view v-if="aboutOpen" class="sheet-mask" @tap="aboutOpen = false" role="dialog" aria-modal="true">
      <view class="sheet glass" :class="{ dragging: aboutDrag.dragging }" :style="aboutDrag.style" @tap.stop>
        <view class="drag-handle" @touchstart="aboutDrag.start" @touchmove.stop="aboutDrag.move" @touchend="aboutDrag.end" @touchcancel="aboutDrag.end"></view>
        <text class="sheet-en">{{ $t('eyebrow.about') }}</text>
        <text class="sheet-title">{{ $t('settings.t108', [APP_VERSION]) }}</text>
        <text class="sheet-body">{{$t('settings.t67')}}</text>
        <text class="sheet-body">{{$t('settings.t68')}}</text>
        <text class="sheet-body">{{$t('settings.t69')}}</text>
        <view class="sheet-actions">
          <view class="sheet-btn ghost" @tap="aboutOpen = false">{{ $t('common.gotit') }}</view>
        </view>
      </view>
    </view>

    <!-- ============ 反馈弹层：写内容 → 复制 → 发邮件 ============ -->
    <view v-if="fbOpen" class="sheet-mask" @tap="closeFeedback" role="dialog" aria-modal="true">
      <view class="sheet glass" :class="{ dragging: fbDrag.dragging }" :style="fbDrag.style" @tap.stop>
        <view class="drag-handle" @touchstart="fbDrag.start" @touchmove.stop="fbDrag.move" @touchend="fbDrag.end" @touchcancel="fbDrag.end"></view>
        <text class="sheet-en">{{ $t('eyebrow.feedback') }}</text>
        <text class="sheet-title">{{$t('settings.t70')}}</text>
        <text class="sheet-body">{{$t('settings.t71')}}</text>

        <view class="fb-mail-line">
          <text class="fb-mail-addr">{{ SUPPORT_EMAIL || $t('settings.t106') }}</text>
          <text class="fb-copy" @tap="copyEmail">{{$t('settings.t72')}}</text>
        </view>

        <textarea
          v-model="fbText"
          class="fb-input"
          maxlength="600"
          :placeholder="$t('settings.t151')"
          placeholder-style="color:rgba(33,30,26,.32)"
        />

        <view class="sheet-actions">
          <view class="sheet-btn ghost" @tap="closeFeedback">{{ $t('settings.t109') }}</view>
          <view class="sheet-btn primary" @tap="sendFeedback">{{ $t('settings.t110') }}</view>
        </view>
      </view>
    </view>

    <!-- ============ 备份弹层：完整备份（含照片视频）/ 从文件找回 / 恢复完成 ============ -->
    <view v-if="bkOpen" class="sheet-mask" @tap="closeBackup" role="dialog" aria-modal="true">
      <view class="sheet glass bk-sheet" :class="{ dragging: bkDrag.dragging }" :style="bkDrag.style" @tap.stop>
        <view class="drag-handle" @touchstart="bkDrag.start" @touchmove.stop="bkDrag.move" @touchend="bkDrag.end" @touchcancel="bkDrag.end"></view>

        <!-- 恢复完成：停在这里等用户点「确定并重开」，不再 0.9 秒 reload 把提示冲掉 -->
        <view v-if="bkDone" class="bk-done">
          <text class="bk-done-ico" aria-hidden="true">✓</text>
          <text class="bk-done-t">{{ $t('bk2.doneTitle') }}</text>
          <text class="bk-done-s">{{ $t('bk2.doneSummary', [String(bkDone.count)]) }}</text>
          <text v-if="bkDone.ids > 0" class="bk-done-s">{{ $t('bk2.doneMedia', [String(bkDone.ids)]) }}</text>
          <text v-else-if="bkDone.hadPhotos" class="bk-done-s warn">{{ $t('bk2.doneMediaFail') }}</text>
          <text v-else class="bk-done-s">{{ $t('bk2.doneNoMedia') }}</text>
          <text v-if="bkDone.noKey" class="bk-done-s warn">{{ $t('bk2.doneNoKey') }}</text>
          <text v-if="bkDoneSummary" class="bk-done-sum">{{ bkDoneSummary }}</text>
          <view class="sheet-btn primary" @tap="finishRestore">{{ $t('bk2.doneReload') }}</view>
        </view>

        <template v-else>
          <text class="sheet-en">{{ $t('eyebrow.backup') }}</text>
          <text class="sheet-title">{{$t('settings.t73')}}</text>
          <text class="sheet-body">{{$t('bk2.sheetBody')}}</text>
          <text class="sheet-note warn">{{$t('settings.backupPhotoNote')}}</text>

          <!-- 选了文件 / 粘了文本：先给人看的摘要（几只猫、多少条记录、是否有照片），
               不把 80KB 原始 JSON 灌满输入框 -->
          <view v-if="bkPreview" class="bk-prev">
            <view class="bk-prev-head">
              <text class="bk-prev-name">{{ bkPickedName }}</text>
              <text class="bk-prev-at">{{ $t('bk2.backupAt', [bkPrevTime]) }}</text>
            </view>
            <text class="bk-prev-sum">{{ bkSummary }}</text>
            <text v-if="bkMediaCount > 0" class="bk-prev-ok">{{ $t('bk2.withMedia', [String(bkMediaCount)]) }}</text>
            <text v-else class="bk-prev-warn">{{ $t('bk2.noMedia') }}</text>
          </view>

          <!-- 导出是否带 API Key：默认关。备份文件要发给别人，Key 等于钱包，不能默认跟着出门 -->
          <view v-if="bkHasKey" class="bk-key-row" @tap="bkWithKey = !bkWithKey" role="switch" :aria-checked="bkWithKey" :aria-label="$t('bk2.withKey')">
            <view class="bk-key-info">
              <text class="bk-key-t">{{ $t('bk2.withKey') }}</text>
              <text class="bk-key-s" :class="{ warn: bkWithKey }">{{ bkWithKey ? $t('bk2.withKeyOn') : $t('bk2.withKeyOff') }}</text>
            </view>
            <view class="switch" :class="{ on: bkWithKey }"><view class="switch-dot"></view></view>
          </view>

          <!-- 存一份：存到手机=完整 zip（文字+照片视频）；复制/分享=文字版 -->
          <view class="bk-actions bk-actions-3">
            <view class="sheet-btn ghost" :class="{ dis: bkBusy }" @tap="saveBackupFile">{{ bkBusy ? $t('bk2.working') : $t('settings.t154') }}</view>
            <view class="sheet-btn ghost" @tap="copyBackup">{{ $t('settings.t111') }}</view>
            <view class="sheet-btn ghost" @tap="shareBackup">{{ $t('settings.t156') }}</view>
          </view>
          <text class="bk-hint">{{ $t('bk2.exportHint') }}</text>

          <!-- 手动粘贴文本折叠起来，平时不占屏 -->
          <view class="bk-manual-row">
            <text class="bk-manual-link" @tap="toggleBkManual" role="button">{{ bkManualOpen ? $t('bk2.hideText') : $t('bk2.pasteManual') }}</text>
          </view>
          <textarea
            v-if="bkManualOpen || !bkText"
            v-model="bkText"
            class="bk-input"
            :maxlength="-1"
            :placeholder="$t('settings.t152')"
            placeholder-style="color:rgba(33,30,26,.32)"
            @input="onBkManualInput"
          />

          <text v-if="bkTip" class="bk-tip">{{ bkTip }}</text>

          <!-- 找回：选一个文件（zip 完整包或 json 文字备份），或手动粘贴 -->
          <view class="bk-actions">
            <view class="sheet-btn ghost" @tap="pullFromPhone">{{ $t('settings.t112') }}</view>
            <view class="sheet-btn primary" :class="{ dis: bkBusy }" @tap="restoreBackup">{{ bkBusy ? $t('bk2.working') : $t('settings.t114') }}</view>
          </view>
          <view class="sheet-actions">
            <view class="sheet-btn ghost" @tap="closeBackup">{{ $t('settings.t113') }}</view>
          </view>
        </template>
      </view>
    </view>

    <!-- 面对面传备份：旧手机点「传」/ 新手机点「收」，4 位数字双屏核对，零输入 -->
    <NearbySheet v-model:open="nearbyOpen" :initial-role="nearbyRole" @fallback="onNearbyFallback" />

    <!-- ============ 接 API 教学：三步 + 常见厂商一键填 ============ -->
    <view v-if="apiGuideOpen" class="sheet-mask" @tap="apiGuideOpen = false" role="dialog" aria-modal="true">
      <view class="sheet glass guide-sheet" :class="{ dragging: apiGuideDrag.dragging }" :style="apiGuideDrag.style" @tap.stop>
        <view class="drag-handle" @touchstart="apiGuideDrag.start" @touchmove.stop="apiGuideDrag.move" @touchend="apiGuideDrag.end" @touchcancel="apiGuideDrag.end"></view>
        <view class="guide-scroll">
          <text class="sheet-en">{{ $t('eyebrow.setupGuide') }}</text>
          <text class="sheet-title">{{$t('settings.t75')}}</text>
          <text class="sheet-body">{{$t('settings.t76')}}</text>

          <view class="guide-steps">
            <view class="guide-step">
              <text class="guide-num">1</text>
              <view class="guide-text">
                <text class="guide-h">{{$t('settings.t77')}}</text>
                <text class="guide-p">{{$t('settings.t78')}}</text>
              </view>
            </view>
            <view class="guide-step">
              <text class="guide-num">2</text>
              <view class="guide-text">
                <text class="guide-h">{{$t('settings.t79')}}</text>
                <text class="guide-p">{{$t('settings.t80')}}</text>
              </view>
            </view>
            <view class="guide-step">
              <text class="guide-num">3</text>
              <view class="guide-text">
                <text class="guide-h">{{$t('settings.t81')}}</text>
                <text class="guide-p">{{$t('settings.t82')}}</text>
              </view>
            </view>
          </view>

          <text class="guide-h2">{{$t('settings.t83')}}</text>
          <view class="provider-list">
            <view
              v-for="p in API_PROVIDERS" :key="p.id"
              class="provider-row"
              :class="{ on: cloudBase === p.base }"
              @tap="applyProvider(p)"
            >
              <view class="provider-main">
                <view class="provider-title-row">
                  <text class="provider-name">{{ p.name }}</text>
                  <text v-if="cloudBase === p.base" class="provider-tag">{{$t('settings.t84')}}</text>
                </view>
                <text class="provider-model">{{ p.model }}</text>
              </view>
              <text class="provider-site" @tap.stop="copyProviderSite(p)">{{$t('settings.t85')}}</text>
            </view>
          </view>

          <text class="guide-foot">{{$t('settings.t86')}}</text>
        </view>

        <!-- 反馈条放在滚动区外，永远贴着按钮，滚到哪儿都看得见 -->
        <text v-if="guideTip" class="guide-tip">{{ guideTip }}</text>

        <view class="sheet-actions">
          <view class="sheet-btn primary" @tap="apiGuideOpen = false">{{ $t('common.gotit') }}</view>
        </view>
      </view>
    </view>

    <!-- ============ 页面内玻璃弹层：隐私 / 合规 / 清空 ============ -->
    <view v-if="sheet" class="sheet-mask" @tap="closeSheet" role="dialog" aria-modal="true">
      <view class="sheet glass" :class="{ dragging: sheetDrag.dragging }" :style="sheetDrag.style" @tap.stop>
        <view class="drag-handle" @touchstart="sheetDrag.start" @touchmove.stop="sheetDrag.move" @touchend="sheetDrag.end" @touchcancel="sheetDrag.end"></view>
        <text class="sheet-en">{{ sheet.en }}</text>
        <text class="sheet-title">{{ sheet.title }}</text>
        <text class="sheet-body">{{ sheet.body }}</text>
        <view v-if="sheet.lines" class="sheet-lines">
          <view v-for="(line, i) in sheet.lines" :key="i" class="sheet-line"><text>{{ line }}</text></view>
        </view>

        <view class="sheet-actions">
          <view v-if="sheet.kind === 'clear'" class="sheet-btn ghost" @tap="closeSheet">{{ $t('settings.t115') }}</view>
          <view class="sheet-btn primary" @tap="onSheetPrimary">{{ sheet.primary }}</view>
        </view>
      </view>
    </view>

    <!-- ============ 卸载前处理：三选一，把"数据留在哪"讲清楚 ============ -->
    <view v-if="leaveOpen" class="sheet-mask" @tap="leaveOpen = false" role="dialog" aria-modal="true">
      <view class="sheet glass" :class="{ dragging: leaveDrag.dragging }" :style="leaveDrag.style" @tap.stop>
        <view class="drag-handle" @touchstart="leaveDrag.start" @touchmove.stop="leaveDrag.move" @touchend="leaveDrag.end" @touchcancel="leaveDrag.end"></view>
        <text class="sheet-en">{{ $t('eyebrow.beforeUninstall') }}</text>
        <text class="sheet-title">{{ $t('settings.t138') }}</text>
        <text class="sheet-body">{{ $t('settings.t139') }}</text>

        <view class="leave-opts">
          <view class="leave-opt" @tap="leaveKeepBackup">
            <view class="leave-head">
              <text class="leave-name">{{ $t('settings.t140') }}</text>
              <text class="leave-tag">{{ $t('settings.t141') }}</text>
            </view>
            <text class="leave-sub">{{ $t('settings.t142') }}</text>
          </view>

          <view class="leave-opt danger" @tap="leaveWipe">
            <view class="leave-head">
              <text class="leave-name">{{ $t('settings.t143') }}</text>
            </view>
            <text class="leave-sub">{{ $t('settings.t144') }}</text>
          </view>

          <view class="leave-opt" @tap="leaveOpen = false">
            <view class="leave-head">
              <text class="leave-name">{{ $t('settings.t145') }}</text>
            </view>
            <text class="leave-sub">{{ $t('settings.t146') }}</text>
          </view>
        </view>

        <view class="leave-foot" @tap="leaveUninstall">
          <text>{{ $t('settings.t147') }}</text>
        </view>

        <view class="sheet-actions">
          <view class="sheet-btn primary" @tap="leaveOpen = false">{{ $t('common.done') }}</view>
        </view>
      </view>
    </view>

    <!-- ============ 我的猫：真多猫列表（切换 / 新增 / 改名 / 归档） ============ -->
    <view v-if="petsOpen" class="sheet-mask" @tap="petsOpen = false" role="dialog" aria-modal="true">
      <view class="sheet glass pet-sheet" :class="{ dragging: petsDrag.dragging }" :style="petsDrag.style" @tap.stop>
        <view class="drag-handle" @touchstart="petsDrag.start" @touchmove.stop="petsDrag.move" @touchend="petsDrag.end" @touchcancel="petsDrag.end"></view>
        <text class="sheet-en">{{ $t('eyebrow.myCats') }}</text>
        <text class="sheet-title">{{$t('settings.t32')}}</text>
        <text class="sheet-body">{{$t('settings.t87')}}</text>

        <view class="pet-list">
          <view
            v-for="p in cats" :key="p.id"
            class="pet-item" :class="{ on: p.id === activeId }"
            @tap="pickCat(p.id)"
          >
            <view class="pet-dot"></view>
            <view class="pet-meta">
              <text class="pet-name">{{ p.name }}</text>
              <text class="pet-sub">{{ p.id === activeId ? $t('settings.t116') : (p.isLegacy ? $t('settings.t117') : $t('settings.t118')) }}</text>
            </view>
            <text v-if="p.id === activeId" class="pet-check">✓</text>
            <text v-else class="pet-go">›</text>
          </view>
          <view v-if="!cats.length" class="pet-empty"><text>{{$t('settings.t88')}}</text></view>
        </view>

        <view class="pet-add-row">
          <input
            v-model="newCatName" class="pet-input" maxlength="12"
            :placeholder="$t('settings.t153')" placeholder-style="color:rgba(33,30,26,.35)"
            @confirm="addCat"
          />
          <view class="pet-add-btn" @tap="addCat">{{ $t('settings.t119') }}</view>
        </view>
        <view v-if="cats.length > 1" class="pet-foot" @tap="archiveCurrent">{{ $t('settings.t120') }}</view>

        <view class="sheet-actions">
          <view class="sheet-btn primary" @tap="petsOpen = false">{{ $t('settings.t121') }}</view>
        </view>
      </view>
    </view>

    <!-- 浮层提示（全局 .toast 样式，调用逻辑本页独立） -->
    <view class="toast" :class="{ on: !!toastText }" role="status" aria-live="polite"><text>{{ toastText }}</text></view>

    <!-- 自绘确认/输入框：替代 uni.showModal 的系统白底弹窗 -->
    <AppDialog ref="dlg" />

    <!-- 语言选择：复用医嘱页那个滚轮，视觉和其他弹层一致 -->
    <WheelPicker
      :visible="langOpen"
      type="range"
      :title="$t('lang.picker')"
      :items="langItems"
      :value="localeName"
      @cancel="langOpen = false"
      @confirm="onLangConfirm"
    />
  </view>
</template>

<script setup lang="ts">
import { useToast } from '../../composables/useToast'
import { useSheetDrag } from '../../composables/useSheetDrag'
import { applyChrome, say } from '../../locale'
import { hasNativeVoice } from '../../services/native-voice'
import { hasNativeReminder, reminderPermission } from '../../services/native-reminder'
import { syncNative } from '../../services/reminder-scheduler'
import { readHeartCfg, setHeartOn, pauseHeartDays, resumeHeart } from '../../services/heartbeat'
import {
  OEM_STEPS, hasPowerBridge, oemBrand, batteryState,
  openOemAutoStart, openBatteryOptimizations,
} from '../../services/oem-power'
import { ref, computed, onMounted, onUnmounted, nextTick } from 'vue'
// 自绘确认框：系统 showModal 的白底 + 系统蓝按钮和这套米纸界面不搭
import AppDialog from '../../components/app-dialog/app-dialog.vue'
import NearbySheet from '../../components/nearby-sheet/nearby-sheet.vue'
import WheelPicker from '../../components/wheel-picker/wheel-picker.vue'
import { LOCALES, currentLocale, setLocale, t, type LocaleId } from '../../locale'
import { onLoad, onShow } from '@dcloudio/uni-app'
import {
  clearMoments, momentCount, storageInfo, releaseFullImages,
  camSysPref, setCamSysPref, sysCameraOk
} from '../../services/moments'
import { loadPersonaId, rotatePersonaId } from '../../domain/persona'
import { clearAvatar } from '../../services/avatar'
import { isVoiceOn, setVoiceOn, previewVoice } from '../../services/voice'
import { nearbyAvailable } from '../../services/nearby'
import {
  readPresenceCfg, writePresenceCfg, LEVEL_LIMIT, relationStage,
  type PresenceLevel
} from '../../services/presence'

/** 主动行为的开关与打扰程度。轻打扰的前提是用户随时能关 */
const presenceCfg = ref(readPresenceCfg())

/** 85 号：拍照 / 录像是否用手机自带相机（默认都开）；Android 10 以下或浏览器预览开关置灰 */
const sysCamOk = ref(sysCameraOk())
const sysPhotoOn = ref(camSysPref('photo'))
const sysVideoOn = ref(camSysPref('video'))
function toggleSysPhoto(): void {
  if (!sysCamOk.value) return
  sysPhotoOn.value = !sysPhotoOn.value
  setCamSysPref('photo', sysPhotoOn.value)
}
function toggleSysVideo(): void {
  if (!sysCamOk.value) return
  sysVideoOn.value = !sysVideoOn.value
  setCamSysPref('video', sysVideoOn.value)
}
const presenceLevels = computed<{ id: PresenceLevel; name: string; desc: string }[]>(() => [
  { id: 'rare', name: t('level.rare'), desc: t('level.rare_d') },
  { id: 'normal', name: t('level.normal'), desc: t('level.normal_d') },
  { id: 'clingy', name: t('level.clingy'), desc: t('level.clingy_d') }
])
/** 关系阶段：第几天、到哪一步了。要跟档案页用同一套（时间 ∩ 亲密度） */
const relation = computed(() => relationStage(undefined, readIntimacyFor(activePetId())))

/**
 * 读某只猫的亲密度（与档案页、对话页同一套 key 规则）。
 * 设置页只是展示关系阶段，不需要写，所以这里只读不写。
 */
function readIntimacyFor(petId: string | undefined): number {
  if (!petId) return 0
  try {
    const store = (globalThis as any).localStorage
    // legacy 猫用裸 key，其余带 id 后缀（与 index.vue 的 petKey 规则一致）
    const raw = store && (store.getItem('cat_intimacy_v1_' + petId) ?? store.getItem('cat_intimacy_v1'))
    const n = Number(raw)
    if (Number.isFinite(n)) return Math.max(0, Math.min(100, n))
  } catch { /* 隐私模式 */ }
  return 0
}
/** 开关下方那行字要随档位变化，让用户知道选了会发生什么 */
const activeLevelText = computed(() => {
  const n = LEVEL_LIMIT[presenceCfg.value.level]
  const scene = presenceCfg.value.level === 'rare' ? t('engineFix.sceneRare')
    : presenceCfg.value.level === 'clingy' ? t('engineFix.sceneClingy')
      : t('engineFix.sceneNormal')
  return t('engineFix.sceneMax', [scene, String(n)])
})
function toggleQuiet() {
  presenceCfg.value = { ...presenceCfg.value, quiet: !presenceCfg.value.quiet }
  writePresenceCfg(presenceCfg.value)
}
function onPresenceToggle(e: any) {
  presenceCfg.value = { ...presenceCfg.value, enabled: !!e?.detail?.value }
  writePresenceCfg(presenceCfg.value)
}
function setPresenceLevel(id: PresenceLevel) {
  presenceCfg.value = { ...presenceCfg.value, level: id }
  writePresenceCfg(presenceCfg.value)
}

/* ===== 系统通知心跳（陪伴提醒）：只发真事；静音 22:30–7:00；一天 ≤1 条；可暂停 7 天 ===== */
const heartCfg = ref(readHeartCfg())
const heartNative = ref(hasNativeReminder())
const heartOn = computed(() => heartCfg.value.enabled)
const heartPaused = computed(() => heartCfg.value.paused)
const heartPauseDate = computed(() => {
  try {
    const d = new Date(heartCfg.value.pausedUntil)
    return (d.getMonth() + 1) + '-' + d.getDate()
  } catch { return '' }
})
const heartSub = computed(() => {
  if (!heartNative.value) return say('settings.hbNoNative')
  if (!heartCfg.value.enabled) return say('settings.hbOff')
  if (heartCfg.value.paused) return say('settings.hbPausedShort', [heartPauseDate.value])
  return say('settings.hbOn')
})
function refreshHeart() {
  heartCfg.value = readHeartCfg()
  heartNative.value = hasNativeReminder()
}
function resyncHeart() {
  try { syncNative() } catch { /* 忽略 */ }
}
function toggleHeart() {
  const next = !heartCfg.value.enabled
  setHeartOn(next)
  refreshHeart()
  resyncHeart()
  showToast(say(next ? 'settings.hbOnToast' : 'settings.hbOffToast'))
}
function toggleHeartPause() {
  if (heartCfg.value.paused) {
    resumeHeart()
    showToast(say('settings.hbResumeToast'))
  } else {
    pauseHeartDays(7)
    showToast(say('settings.hbPauseToast'))
  }
  refreshHeart()
  resyncHeart()
}
import { VOICES, getVoiceId, setVoiceId, ttsBase, setTtsBase, ttsReady, hasCustomTtsBase } from '../../services/tts'
import {
  listPets, addPet, archivePet, activePetId, setActivePet, type Pet
} from '../../services/store'
import { rawGet as readStore, rawSet as writeStore } from '../../services/store'
import { SUPPORT_EMAIL, APP_VERSION, APP_ICP } from '../../config/support'
import {
  backupStat, exportText, restoreFromText, saveToPhone, pickFromPhone, previewText, readMainPackage,
  readDownloadPackage, downloadReady, shareZipFile, hasApiKey, isFreshLocal,
  saveFullZip, hydrateMedia, pruneRestoredMedia,
  markManualBackup, requestTree
} from '../../services/backup'

/* ===== 数据备份：本机自动快照 + 一段文本带走 ===== */
const bkOpen = ref(false)
/** 关于弹层：版本 + 数据承诺 */
const aboutOpen = ref(false)
/* ===== 让提醒准时响：品牌检测 + 三步引导 + 跳转 ===== */
const oemOpen = ref(false)
const batteryOk = ref(true)
const oemStep = computed(() => OEM_STEPS[oemBrand()] || OEM_STEPS.other)
function refreshBattery() {
  const st = batteryState()
  batteryOk.value = st === 'ignoring'
}
function openOem() {
  refreshBattery()
  oemOpen.value = true
}
function goAutoStart() {
  // 逐级兜底在原生里做：品牌页 → 标准后台优化 action → 电池优化页 → 应用详情
  openOemAutoStart()
}
function goBatteryOpt() { openBatteryOptimizations() }
function recheckOem() {
  refreshBattery()
  showToast(batteryOk.value ? say('oem.stateOn') : say('oem.stateOff'))
}
onShow(() => { if (hasPowerBridge()) refreshBattery() })

const oemDrag = useSheetDrag({ onDismiss: () => { oemOpen.value = false } })
const aboutDrag = useSheetDrag({ onDismiss: () => { aboutOpen.value = false } })
// 反馈弹层有 textarea：填了内容时拦下滑，避免一滑丢字（和提醒表单同一原则）
const fbDrag = useSheetDrag({ onDismiss: () => { if (fbText.value) return false; closeFeedback() } })
const bkDrag = useSheetDrag({ onDismiss: () => { bkOpen.value = false } })
const apiGuideDrag = useSheetDrag({ onDismiss: () => { apiGuideOpen.value = false } })
const sheetDrag = useSheetDrag({ onDismiss: closeSheet })
const leaveDrag = useSheetDrag({ onDismiss: () => { leaveOpen.value = false } })
const petsDrag = useSheetDrag({ onDismiss: () => { petsOpen.value = false } })

const bkText = ref('')
const bkTip = ref('')
/** 正在打包 / 恢复：按钮置灰防连点，同时显示进度文案 */
const bkBusy = ref(false)
/**
 * 导出时是否带上 API Key：**默认不带**。
 * 备份文件会发微信/蓝牙/网盘，Key 等于钱包，不能默认跟着出门；要带必须自己打开。
 */
const bkWithKey = ref(false)
/** 本机是否填过 API Key：有才显示开关与「没带 Key」的提醒 */
const bkHasKey = ref(false)
/** 本机是不是全新空数据：决定「换一台手机」卡排最上（新手机）还是状态卡之后（旧手机） */
const bkFresh = ref(false)
/** 「自动备份与历史版本」折叠详情 */
const bkMoreOpen = ref(false)
/** 面对面传备份面板 */
const nearbyOpen = ref(false)
const nearbyRole = ref<'send' | 'recv'>('send')
/** 手动粘贴框默认折叠（选文件读到的文本不再灌满屏） */
const bkManualOpen = ref(false)
/** 当前 bkText 来自哪份文件（选的文件带媒体清单）；手动改字后清掉 */
const bkLoaded = ref<{ name: string; kind: string; photos: string[] } | null>(null)
/** 恢复完成结果面板 */
const bkDone = ref<{ count: number; ids: number; hadPhotos: boolean; preview: any; name: string; noKey?: boolean } | null>(null)
const bkCount = ref(0)
const bkAt = ref(0)
const bkManualAt = ref(0)
const bkOkAt = ref(0)
const bkEver = ref(false)
const bkArchiveAt = ref(0)
const bkNative = ref(false)
/** 面对面传是否可用（壳里有 NativeNearby 桥）；不可用时按钮置灰并说明 */
const quickNearbyOk = ref(true)

function refreshBackup(): void {
  try {
    const s = backupStat()
    bkCount.value = s.count
    bkAt.value = s.at
    bkManualAt.value = s.manualAt
    bkOkAt.value = s.okAt
    bkEver.value = s.everBackedUp
    bkArchiveAt.value = s.archiveAt
    bkNative.value = s.native
    bkHasKey.value = hasApiKey()
    bkFresh.value = isFreshLocal()
    try { quickNearbyOk.value = nearbyAvailable() } catch { quickNearbyOk.value = false }
  } catch { /* 隐私模式读不到就算了 */ }
}

/** 主卡主按钮：旧手机 → 发送；新手机（无数据）→ 接收 */
function onNearbyPrimary(): void {
  openNearby(bkFresh.value ? 'recv' : 'send')
}
function openNearby(role: 'send' | 'recv'): void {
  nearbyRole.value = role
  nearbyOpen.value = true
}
/** 面板里的兜底出口：改用文件导出 / 改用备份文件导入（走现有的老弹层，能力完全保留） */
function onNearbyFallback(kind: 'export' | 'import'): void {
  if (kind === 'import') importFromFile()
  else doBackupNow()
}
/** 直接弹文件选择器导入：和老弹层里的「从文件找回」同一动作 */
function importFromFile(): void {
  openBackup()
  setTimeout(() => { try { void pullFromPhone() } catch { /* 忽略 */ } }, 40)
}

const bkTimeText = computed(() => {
  // 这里显示"你上次主动备份"的时间，不显示自动落盘的时间：
  // 自动备份每次聊天都跑，用它算出来永远是"刚刚"，既看不出问题，
  // 也跟首页那条"七天没备份"的提醒对不上。
  // 别再看备份目录授权（treeReady）：79 号起手动备份直接写「下载」，不需要授权，
  // 之前拿它当门槛 → 没授权过的手机永远显示「还没选位置」，把真实的上次备份时间藏了。
  void localeNow.value // 建立语言依赖
  if (!bkOkAt.value) return t('l10nFix.bkNoBackupTime')
  const d = new Date(bkOkAt.value)
  const p = (n: number) => (n < 10 ? '0' + n : String(n))
  return `${d.getMonth() + 1}月${d.getDate()}日 ${p(d.getHours())}:${p(d.getMinutes())}`
})

/** 顶部「换机 / 备份」卡的状态行：从没成功备份过就直说，不显示首启时间 */
const bkQuickSub = computed(() => {
  void localeNow.value
  if (!bkOkAt.value) return t('bk2.quickNever')
  const d = new Date(bkOkAt.value)
  const p = (n: number) => (n < 10 ? '0' + n : String(n))
  return t('bk2.quickLast', [`${d.getMonth() + 1}月${d.getDate()}日 ${p(d.getHours())}:${p(d.getMinutes())}`])
})
/** 顶部卡「面对面传」：桥不可用就置灰并提示，不弹空面板 */
function quickNearby(): void {
  if (!quickNearbyOk.value) { showToast(say('bk2.nearbyOffToast')); return }
  openNearby(bkFresh.value ? 'recv' : 'send')
}

/** 自动备份（每次聊天后落盘）的最近时间，只用来告诉用户"自动那套还活着" */
const bkAutoText = computed(() => {
  void localeNow.value // 建立语言依赖
  if (!bkAt.value) return t('l10nFix.bkNoRun')
  const d = new Date(bkAt.value)
  const p = (n: number) => (n < 10 ? '0' + n : String(n))
  return `${p(d.getHours())}:${p(d.getMinutes())}`
})

/** 最近一次周归档的时间，没有就直说，别拿"已开启"糊弄用户 */
const bkArchiveText = computed(() => {
  void localeNow.value // 建立语言依赖
  if (!bkArchiveAt.value) return t('l10nFix.bkNoWeek')
  const d = new Date(bkArchiveAt.value)
  return `${d.getMonth() + 1}月${d.getDate()}日`
})

/** 备份预览：选文件 / 粘文本后显示的摘要（null = 不是合法备份文本） */
const bkPreview = computed(() => previewText(bkText.value))
const bkPickedName = computed(() => (bkLoaded.value && bkLoaded.value.name) || t('bk2.pastedName'))
const bkMediaCount = computed(() => {
  const set = new Set<string>()
  const ph = bkLoaded.value && bkLoaded.value.photos
  if (ph) for (const n of ph) { const m = /^media\/([A-Za-z0-9_\-]+)__/.exec(String(n)); if (m) set.add(m[1]) }
  return set.size
})
const bkPrevTime = computed(() => {
  const pv = bkPreview.value
  return pv && pv.at ? fmtBkTime(pv.at) : ''
})
function fmtBkTime(ts: number): string {
  const d = new Date(ts)
  const p = (n: number) => (n < 10 ? '0' + n : String(n))
  return `${d.getMonth() + 1}月${d.getDate()}日 ${p(d.getHours())}:${p(d.getMinutes())}`
}
function fmtHm(d: Date): string {
  const p = (n: number) => (n < 10 ? '0' + n : String(n))
  return `${p(d.getHours())}:${p(d.getMinutes())}`
}
function summaryLine(p: any): string {
  if (!p) return ''
  return t('bk2.summary', [
    String(p.pets.length), p.pets.join('、') || '—',
    String(p.health), String(p.reminders), String(p.rx), String(p.expenses),
    String(p.memories), String(p.moments), String(p.chat)
  ])
}
const bkSummary = computed(() => summaryLine(bkPreview.value))
const bkDoneSummary = computed(() => {
  const d = bkDone.value
  return d && d.preview ? summaryLine(d.preview) : ''
})
/** 本机是不是全新空数据（刚装/刚清空）：用来避免一授权就把文档里的旧备份覆盖成空壳 */
function freshLocal(): boolean {
  const p = previewText(exportText())
  if (!p) return false
  return p.pets.length <= 1 && p.health === 0 && p.reminders === 0 && p.rx === 0 && p.expenses === 0 && p.moments === 0 && p.chat <= 4
}
function richBackup(p: any): boolean {
  return !!p && (p.pets.length > 1 || (p.health + p.reminders + p.rx + p.expenses + p.moments) >= 3)
}

function setPickedBackup(text: string, kind: string, name: string, photos: string[]): void {
  bkText.value = text || ''
  bkLoaded.value = { name: name || '', kind, photos: photos || [] }
  bkManualOpen.value = false
  bkDone.value = null
}

function toggleBkManual(): void {
  bkManualOpen.value = !bkManualOpen.value
}
function onBkManualInput(): void {
  bkDone.value = null
  // 手动改过字就当作纯文本备份：不能再拿之前选的文件里的照片来还原
  if (bkLoaded.value) bkLoaded.value = null
}

/** 导出后的提醒尾巴：没带 Key 且用户确实有一把 → 说清新手机要重填 */
function keyLeftOut(): boolean {
  return !bkWithKey.value && bkHasKey.value
}
function keyLeftNote(): string {
  return keyLeftOut() ? ' ' + t('bk2.noKeyTip') : ''
}

async function doBackupNow(fromSheet = false): Promise<void> {
  if (bkBusy.value) return
  if (!fromSheet) {
    bkTip.value = ''; bkDone.value = null; bkOpen.value = true; refreshBackup()
    bkWithKey.value = false // 每次打开都回到默认：不带 Key
  }
  bkBusy.value = true
  try {
    // 本机还是全新空数据、而「下载」/文档里已经有像样的旧备份：先问要不要找回，
    // 免得一上来导出就把旧备份覆盖成一只默认猫
    if (freshLocal()) {
      try {
        const old = readDownloadPackage() || readMainPackage()
        if (old && old.text) {
          const op = previewText(old.text)
          if (richBackup(op) && op) {
            const take = await dlg.value?.ask({
              en: t('eyebrow.fromBackup'),
              title: t('bk2.foundTitle'),
              content: t('bk2.foundBody', [summaryLine(op), fmtBkTime(op.at)]),
              confirmText: t('bk2.foundTake'),
              cancelText: t('bk2.foundOverwrite')
            })
            if (take) {
              bkBusy.value = false
              setPickedBackup(old.text, old.kind, old.name, old.photos || [])
              await doRestore(old.text, old.photos || [])
              return
            }
          }
        }
      } catch { /* 检查失败就按正常导出继续 */ }
    }
    let r = saveToPhone()
    // 老壳（Android 9 及以下，没有免授权「下载」能力）：退回旧流程，先让用户选一次备份文件夹
    if (!r.ok && r.needTree && !downloadReady()) {
      const ok = await requestTree()
      if (!ok) { showToast(say('toast.t127')); bkTip.value = t('bk2.cancelled'); return }
      r = saveToPhone()
    }
    if (!r.ok) {
      bkTip.value = r.msg
      bkOpen.value = true
      showToast(r.msg)
      return
    }
    // 文字版已落盘（记账/自动备份就位）；接着把照片/视频+文字打成完整 zip：
    // 新流程直接存进 手机「下载」根目录 /AI猫记备份.zip，不弹文件夹选择、不用授权
    bkTip.value = t('bk2.packing')
    const zr = await saveFullZip((done, total) => {
      if (total > 0 && done < total) bkTip.value = t('bk2.packingN', [String(done + 1), String(total)])
    }, bkWithKey.value)
    refreshBackup()
    if (zr.ok) {
      const time = fmtHm(new Date())
      // 重装后旧备份占着同名文件时系统会改名成「AI猫记备份 (1).zip」：提示里说真实文件名
      let fileName = 'AI猫记备份.zip'
      try {
        const nb: any = (globalThis as any).NativeBackup
        if (nb && typeof nb.zipName === 'function') { const nm = String(nb.zipName() || ''); if (nm) fileName = nm }
      } catch { /* 忽略 */ }
      const nbNow: any = (globalThis as any).NativeBackup
      const sandboxZip = !!(nbNow && typeof nbNow.isSandbox === 'function' && nbNow.isSandbox())
      bkTip.value = downloadReady()
        ? t('bk2.savedOk', [fileName, time, String(bkCount.value), String(zr.moments)]) + keyLeftNote()
        : sandboxZip
          ? t('bk2.savedOkSandbox', [fileName, time, String(bkCount.value), String(zr.moments)]) + keyLeftNote()
          : t('bk2.savedOkDoc', [time, String(bkCount.value), String(zr.moments)]) + keyLeftNote()
      showToast(say('toast.t114', [bkCount.value]))
    } else if (zr.msg === 'NEED_TREE') {
      // 老壳 zip 写文档目录时授权失效：让用户补一次授权再重试
      const ok = await requestTree()
      if (!ok) { bkTip.value = t('bk2.cancelled'); return }
      const retry = await saveFullZip(undefined, bkWithKey.value)
      refreshBackup()
      if (retry.ok) {
        bkTip.value = t('bk2.savedOkDoc', [fmtHm(new Date()), String(bkCount.value), String(retry.moments)]) + keyLeftNote()
        showToast(say('toast.t114', [bkCount.value]))
      } else {
        bkTip.value = t('bk2.zipFail', [retry.msg || ''])
      }
    } else if (zr.msg === 'NO_ZIP') {
      bkTip.value = t('bk2.savedTextOnly', [String(bkCount.value)]) + keyLeftNote()
      showToast(say('toast.t114', [bkCount.value]))
    } else {
      bkTip.value = t('bk2.zipFail', [zr.msg || ''])
      showToast(say('toast.t114', [bkCount.value]))
    }
  } finally {
    bkBusy.value = false
  }
}

function openBackup(): void {
  bkTip.value = ''
  bkDone.value = null
  bkManualOpen.value = false
  bkLoaded.value = null
  bkText.value = ''
  bkWithKey.value = false // 默认：不带 API Key
  bkMoreOpen.value = false
  refreshBackup()
  bkOpen.value = true
}
function closeBackup(): void {
  if (bkBusy.value) return
  bkOpen.value = false
}

/** 弹层里的「存到手机」：和设置页那个按钮同一个动作，只是不关弹层 */
async function saveBackupFile(): Promise<void> {
  bkTip.value = ''
  bkDone.value = null
  await doBackupNow(true)
}

/**
 * 分享备份文件：直接把「下载」里的 AI猫记备份.zip 交给系统分享面板（微信 / QQ / 邮件 / 文件传输助手都行）。
 * 还没导出过就先自动导出再分享；老壳不支持文件分享时退回文字版。
 */
async function shareBackup(): Promise<void> {
  if (bkBusy.value) return
  let r = shareZipFile()
  if (r === 'none') {
    // 还没导出过 / 被清理了：先导出（含照片视频），成功后立刻拉起分享
    await doBackupNow(true)
    r = shareZipFile()
  }
  if (r === 'unsupported') {
    // 老壳：退回文字版分享
    const text = exportText(bkWithKey.value)
    if (!text) { showToast(say('toast.t132')); return }
    const s = (globalThis as any).NativeShare
    if (!s || typeof s.shareText !== 'function') { showToast(say('toast.t131')); return }
    let rr = ''
    try { rr = String(s.shareText(text, t('settings.t157')) || '') } catch { rr = '' }
    if (rr !== 'ok') showToast(say('toast.t132'))
    return
  }
  if (r !== 'ok') showToast(say('toast.t132'))
}

async function copyBackup(): Promise<void> {
  bkDone.value = null
  bkLoaded.value = null
  bkText.value = exportText(bkWithKey.value)
  bkManualOpen.value = false
  const ok = await copyText(bkText.value)
  if (ok) {
    // 复制出去=用户手上真有一份了，七天提醒的计时从这里重新开始
    markManualBackup()
    refreshBackup()
  }
  bkTip.value = ok
    ? t('engineFix.bkCopied', [String(bkText.value.length)]) + keyLeftNote()
    : t('engineFix.bkCopyFail')
}

async function pullFromPhone(): Promise<void> {
  if (bkBusy.value) return
  // 这个按钮的语义就是"去文件里挑一份"，所以先开选择器：
  // 直接读 MediaStore 只会读到当前这次安装自己写的那份（重装后往往还是空的），
  // 真正要找回的是上一次安装留下的、只有用户点得开的那份。
  bkTip.value = t('engineFix.bkOpening')
  bkDone.value = null
  const pk = await pickFromPhone()
  if (pk && pk.err) { bkTip.value = t('bk2.zipBad'); return }
  if (pk && pk.text) {
    setPickedBackup(pk.text, pk.kind, pk.name || t('bk2.pastedName'), pk.photos || [])
    bkTip.value = t('bk2.loaded', [bkPickedName.value, String((bkPreview.value && bkPreview.value.keys) || 0)])
    return
  }
  // 取消选择 / 空文件：如果能读到文档里的主备份就带回摘要，读不到就直说没找到
  const pkg = readMainPackage()
  if (pkg && pkg.text) {
    setPickedBackup(pkg.text, pkg.kind, pkg.name || t('l10nFix.bkWhereReady'), pkg.photos || [])
    bkTip.value = t('bk2.loaded', [bkPickedName.value, String((bkPreview.value && bkPreview.value.keys) || 0)])
    return
  }
  bkTip.value = t('engineFix.bkNotFound')
}

async function restoreBackup(): Promise<void> {
  if (bkBusy.value) return
  const text = String(bkText.value || '').trim()
  if (!text) { bkTip.value = t('engineFix.bkPasteFirst'); return }
  const pv = bkPreview.value
  if (!pv) { bkTip.value = t('backup.b01'); return }
  const ok = await dlg.value?.ask({
    en: t('eyebrow.fromBackup'),
    title: t('bk2.confirmTitle'),
    content: t('bk2.confirmBody', [summaryLine(pv)]),
    confirmText: t('engineFix.bkRestoreOk'),
    cancelText: t('common.cancel')
  })
  if (!ok) return
  await doRestore(text, (bkLoaded.value && bkLoaded.value.photos) || [])
}

/** 真正执行恢复：文字写回 → 清旧媒体 → 还原 zip 里的照片视频 → 显示完成面板等用户点重开 */
async function doRestore(text: string, photos: string[]): Promise<void> {
  if (bkBusy.value) return
  bkBusy.value = true
  bkDone.value = null
  bkTip.value = t('bk2.restoring')
  try {
    const pv = previewText(text)
    const r = restoreFromText(text)
    if (!r.ok) { bkTip.value = r.msg; return }
    let ids = 0
    try { await pruneRestoredMedia() } catch { /* 忽略 */ }
    if (photos && photos.length) {
      try { const res = await hydrateMedia(photos); ids = res.ids } catch { /* 单张失败不影响文字恢复 */ }
    }
    try { saveToPhone(true) } catch { /* 忽略 */ }
    // 恢复后发现「选了云端引擎但没有 Key」：在完成面板提醒去重填（备份默认不带 Key）
    let noKey = false
    try { const ec = loadEngine(); noKey = ec.engine === 'cloud' && !ec.apiKey } catch { /* 忽略 */ }
    bkDone.value = { count: r.count, ids, hadPhotos: !!(photos && photos.length), preview: pv, name: (bkLoaded.value && bkLoaded.value.name) || '', noKey }
    bkTip.value = ''
    refreshBackup()
  } finally {
    bkBusy.value = false
  }
}

/** 完成面板：用户点「确定并重开」再重载（页面本身是旧数据渲染的，必须重开才对得上） */
function finishRestore(): void {
  try { (globalThis as any).location?.reload() } catch { /* 忽略 */ }
}

/* ===== 群成员：多猫共用一个聊天室，每只猫有自己的名字和性格 ===== */
const petsOpen = ref(false)
const cats = ref<Pet[]>([])
const activeId = ref('')
const newCatName = ref('')
function refreshPets() {
  cats.value = listPets()
  activeId.value = activePetId()
}
function openPets() { refreshPets(); petsOpen.value = true }
// 群聊里「当前猫」只决定档案页默认显示谁，不再切换对话流（所有人都在一个群里）
/**
 * 点列表里的一只猫 = 把它切成年档案猫（全 App 的 activePetId 跟着走）。
 *
 * 之前这里误写成 `renamePet(id, p.name)`（原地改名）再提示「已设为档案猫」：
 * 第 7 轮 iOS iPad 复验 major —— 点另一只只弹 toast，当前标记、
 * 档案页、日程页全是旧猫。改名走档案页猫卡「⋯」，这里只负责切换。
 * 用与首页/档案页一致的 setActivePet + toast.t109（已切换到 X），
 * 设置页自己的 activeId 立刻刷新，标记立即跟着变；档案页 onShow 会 reloadForCurrentPet。
 */
function pickCat(id: string) {
  const p = cats.value.find(x => x.id === id)
  if (!p) return
  if (id === activeId.value) { showToast(say('toast.t098')); return }
  if (!setActivePet(id)) { showToast(say('toast.t011')); return }
  refreshPets()
  showToast(say('toast.t109', [p.name]))
}
function addCat() {
  const name = newCatName.value.trim()
  if (!name) { showToast(say('toast.t008')); return }
  addPet(name)
  newCatName.value = ''
  refreshPets()
  showToast(say('toast.t115', [name]))
}
function archiveCurrent() {
  if (cats.value.length <= 1) { showToast(say('toast.t076')); return }
  const cur = cats.value.find(x => x.id === activeId.value)
  archivePet(activeId.value)
  refreshPets()
  showToast(say('toast.t118', [cur ? cur.name : say('toast.t119')]))
}

/* ===== ① 对话引擎 ===== */
import { loadEngine, saveEngine, type EngineId } from '../../services/ai-engine'
import { isOfflineLocked, setOfflineLocked } from '../../services/offline-lock'
import { getContextPreset, setContextPreset, type ContextPreset } from '../../services/chat-limits'
import { isH5 } from '../../services/platform'
import { WIKI2_VERSION } from '../../services/wiki2/repo'

const initialEngine = loadEngine()
const engine = ref<EngineId>(initialEngine.engine)
const apiKey = ref(initialEngine.apiKey)
const cloudBase = ref(initialEngine.cloudBase)
const cloudModel = ref(initialEngine.model)
const allowCloudFallback = ref(initialEngine.allowCloudFallback)
/** 聊天上下文长度档位（services/chat-limits.ts）：标准 / 深聊 / 极致 */
const ctxPreset = ref<ContextPreset>(getContextPreset())
const CTX_OPTS: { id: ContextPreset; lk: string; sk: string }[] = [
  { id: 'standard', lk: 'settings.ctxStd', sk: 'settings.ctxStdSub' },
  { id: 'deep', lk: 'settings.ctxDeep', sk: 'settings.ctxDeepSub' },
  { id: 'extreme', lk: 'settings.ctxExtreme', sk: 'settings.ctxExtremeSub' }
]
function chooseCtx(id: ContextPreset) {
  ctxPreset.value = id
  setContextPreset(id)
  showToast(say('toast.t036'))
}
/** 进阶设置默认收起：默认版只给"本机模型"，不逼用户配 Key */
const advanced = ref(initialEngine.engine === 'cloud' || initialEngine.engine === 'preset' || !!initialEngine.apiKey)

/* 「完全不联网」总开关（默认开，老云端用户迁移为关）。
   打开时：中止连接测试、云端引擎退回本机台词；引擎层 generate() 也会拒发云端请求（双保险）。 */
const offlineLocked = ref(isOfflineLocked())
function toggleOfflineLock() {
  const next = !offlineLocked.value
  offlineLocked.value = next
  setOfflineLocked(next)
  if (next) {
    try { connAbort?.abort() } catch { /* 忽略 */ }
    connState.value = 'idle'
    connMsg.value = ''
    if (engine.value === 'cloud' || cloudOn.value) {
      engine.value = 'preset'
      saveEngineCfg()
    }
    showToast(say('toast.t135'))
  } else {
    advanced.value = true
    showToast(say('toast.t136'))
  }
}

/**
 * 选择「云端 AI」要二次确认。
 *
 * 这是《个人信息保护法》要求的"单独同意"：默认不联网，一旦开启就是新的
 * 数据外发场景，必须单独告知接收方、数据类型、是否出境，并取得明确同意，
 * 不能混在通用隐私政策里一带而过。
 */
const CLOUD_ACK_KEY = 'cat_cloud_ack_v1'
function cloudAcked(): boolean {
  try { return localStorage.getItem(CLOUD_ACK_KEY) === '1' } catch { return false }
}

async function confirmCloudUse(onOk: () => void) {
  if (cloudAcked()) { onOk(); return }
  const host = (() => {
    try { return new URL(cloudBase.value.trim() || 'https://api.openai.com/v1').host } catch { return t('engineFix.hostFallback') }
  })()
  const abroad = /openai\.com|anthropic|googleapis/.test(host)
  const detail = [
    t('engineFix.cloudAskL1', [host]),
    abroad ? t('engineFix.cloudAskAbroad') : t('engineFix.cloudAskDomestic'),
    t('engineFix.cloudAskL3')
  ].join('\n')
  const ok = await dlg.value?.ask({
    en: t('eyebrow.cloudAi'),
    title: t('engineFix.cloudAskTitle'),
    content: detail,
    confirmText: t('engineFix.cloudAskOk'),
    cancelText: t('engineFix.cloudAskCancel')
  })
  if (!ok) return
  try { localStorage.setItem(CLOUD_ACK_KEY, '1') } catch { /* 隐私模式 */ }
  onOk()
}

function applyEngine() {
  saveEngine({
    engine: engine.value,
    apiKey: apiKey.value.trim(),
    cloudBase: cloudBase.value.trim() || 'https://api.openai.com/v1',
    model: cloudModel.value.trim() || 'gpt-4o-mini',
    allowCloudFallback: allowCloudFallback.value
  })
}

function saveEngineCfg() { applyEngine() }
/** Key 输入框失焦：保存 + 复位 focus（否则再次从百科跳来 focus 属性一直是 true 不再触发） */
function onApiKeyBlur() {
  apiFocus.value = false
  saveEngineCfg()
}
function chooseEngine(id: string) {
  if (id === 'cloud' && offlineLocked.value) { showToast(t('settings.offNeedOff')); return }
  engine.value = id as EngineId
  applyEngine()
  refreshDeviceInfo()
  if (id !== 'cloud') return
  // 选了云端必须让他看到输入框，否则攻略教他"粘到设置页那两栏"却找不到那两栏
  advanced.value = true
  // 还没 Key：直接把攻略推到面前，省得盯着空输入框发呆。
  // 只在本次进页面第一次弹，关掉再点不会反复糊脸。
  // 注意这里**不弹同意**：选引擎不等于开始外发，同意在打开「用云端大脑」时取（见 toggleCloudBrain）
  if (!apiKey.value.trim() && !guideShownForCloud) {
    guideShownForCloud = true
    openApiGuide()
  }
}
function enableAdvanced() {
  advanced.value = true
}
function disableAdvanced() {
  advanced.value = false
  // 收起重进阶时不能把用户留在"云端"却没有入口，退回本机模型
  if (engine.value === 'cloud' || engine.value === 'preset') {
    engine.value = 'local-device'
    saveEngineCfg()
  }
}
function toggleCloudFallback() {
  allowCloudFallback.value = !allowCloudFallback.value
  saveEngineCfg()
  showToast(allowCloudFallback.value ? say('toast.t061') : say('toast.t018'))
}

/* ===== 云端连接：总开关 + 状态条 ===== */
type ConnState = 'idle' | 'testing' | 'ok' | 'fail'
const connState = ref<ConnState>('idle')
const connMsg = ref('')
const connDetail = ref('')
/** 总开关 = 引擎是不是 cloud。用一个 computed 顶着，免得两处状态各说各话 */
const cloudOn = computed(() => engine.value === 'cloud')

const connTitle = computed(() => {
  void localeNow.value // 建立语言依赖
  if (connState.value === 'testing') return t('engineFix.connTesting')
  if (connState.value === 'ok') return t('engineFix.connOk')
  if (connState.value === 'fail') return t('engineFix.connFail')
  return t('engineFix.connIdle')
})
const connSub = computed(() => {
  void localeNow.value // 建立语言依赖
  if (connState.value === 'ok') return connDetail.value
  if (connState.value === 'fail') return connMsg.value
  if (connState.value === 'testing') return t('engineFix.connTestingSub', [hostOf(cloudBase.value)])
  return apiKey.value.trim()
    ? t('engineFix.connIdleSubKey', [hostOf(cloudBase.value)])
    : t('engineFix.connIdleSubNoKey')
})
const connAct = computed(() => {
  void localeNow.value
  return connState.value === 'idle' ? t('engineFix.connActIdle') : t('engineFix.connActAgain')
})

/** 补协议、去尾斜杠：用户常把 https:// 漏掉，或者从文档里带着 / 一起粘进来 */
function normalizeBase(b: string): string {
  let s = (b || '').trim().replace(/\/+$/, '')
  if (!s) s = 'https://api.openai.com/v1'
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s
  return s
}
function hostOf(b: string): string {
  try { return normalizeBase(b).replace(/^https?:\/\//, '').split('/')[0] || t('engineFix.thisAddr') } catch { return t('engineFix.thisAddr') }
}

let connAbort: AbortController | null = null
let connSeq = 0

/**
 * 用一次 max_tokens=1 的最小对话确认"这个名字真能用"。
 * 存在的意义只有一个：/models 列表里没有，不代表不能用——
 * DeepSeek 的 deepseek-chat 就是老别名，列表里只给 deepseek-flash / deepseek-v4-pro，
 * 真发一句它照样答。拿列表当唯一证据会给出假警报。
 */
async function probeChat(base: string, key: string, model: string, signal: AbortSignal): Promise<'ok' | 'nomodel' | 'auth' | number> {
  try {
    const r = await fetch(base + '/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify({ model, messages: [{ role: 'user', content: 'hi' }], max_tokens: 1 }),
      signal
    })
    if (r.ok) return 'ok'
    if (r.status === 401 || r.status === 403) return 'auth'
    if (r.status === 404 || r.status === 400) return 'nomodel'
    return r.status
  } catch { return 'nomodel' }
}

/**
 * DeepSeek 特有：余额 ≤ 0 时 GET /models 仍返回 200（Key 合法、模型列表照常），
 * 只看 /models 会显示「连接成功」，真正提问才 402。这里补一次免费的 /user/balance 探测。
 * 返回非空 = 余额不足提示；空串 = 正常 / 查不到 / 非 DeepSeek（都按原逻辑继续）。
 */
async function deepseekBalanceIssue(base: string, key: string, signal: AbortSignal): Promise<string> {
  let origin = ''
  try {
    const u = new URL(base)
    if (!/(^|\.)deepseek\.com$/i.test(u.hostname)) return ''
    origin = u.origin
  } catch { return '' }
  try {
    const r = await fetch(origin + '/user/balance', { headers: { Authorization: 'Bearer ' + key }, signal })
    if (!r.ok) return ''
    const d: any = await r.json()
    if (d && d.is_available === false) {
      const b = Array.isArray(d.balance_infos) && d.balance_infos[0] ? d.balance_infos[0] : null
      const amt = b ? String(b.total_balance) + ' ' + String(b.currency || 'CNY') : ''
      return t('engineFix.connNoBalance', [amt || '—'])
    }
  } catch (e: any) {
    if (e && e.name === 'AbortError') throw e
    /* 查不到余额（接口变动/网络抖动）不拦，按原逻辑继续 */
  }
  return ''
}

/**
 * 真的发一次请求，而不是"看起来在测"。
 *
 * 先打 GET /models：不计费、不产生聊天记录，Key 对就 200。
 * 有些兼容端点不给 /models（404/405），或者列表里没有用户填的模型名，
 * 这时退一步发一次最小对话——花几十个 token 换一个确定的答案，
 * 比让用户对着一个"可能通可能不通"的条子猜要好。
 */
async function testCloud() {
  if (offlineLocked.value) return
  if (connState.value === 'testing') return
  const key = apiKey.value.trim()
  const base = normalizeBase(cloudBase.value)
  const model = cloudModel.value.trim() || 'gpt-4o-mini'
  if (!key) {
    connState.value = 'fail'
    connMsg.value = t('engineFix.connNoKey')
    return
  }
  if (connAbort) { try { connAbort.abort() } catch { /* 忽略 */ } }
  const ctrl = new AbortController()
  connAbort = ctrl
  const seq = ++connSeq
  const timer = setTimeout(() => { try { ctrl.abort() } catch { /* 忽略 */ } }, 12000)

  connState.value = 'testing'
  connMsg.value = ''
  connDetail.value = ''

  const done = (s: ConnState, detail: string) => {
    // 12 秒里连点几次时，只认最后一次的结果
    if (seq !== connSeq) return
    clearTimeout(timer)
    connState.value = s
    if (s === 'ok') connDetail.value = detail
    else connMsg.value = detail
  }
  try {
    // DeepSeek 余额 ≤ 0 时 /models 也可能 200、只有真正提问才 402；先做一次免费余额探测，
    // 不足就直接说清楚，别让用户看到「对方返回 HTTP 402 · 稍后再试」这种误以为网络抖动的提示。
    const low = await deepseekBalanceIssue(base, key, ctrl.signal)
    if (low) { done('fail', low); return }
    const resp = await fetch(base + '/models', {
      method: 'GET',
      headers: { Authorization: 'Bearer ' + key },
      signal: ctrl.signal
    })
    if (resp.status === 401 || resp.status === 403) {
      done('fail', t('engineFix.connKeyBad', [String(resp.status)]))
      return
    }
    if (resp.ok) {
      let ids: string[] = []
      try {
        const d = await resp.json()
        ids = Array.isArray(d?.data) ? d.data.map((x: any) => String(x?.id || '')) : []
      } catch { /* 有些端点返回空体，也算通 */ }
      if (!ids.length || ids.includes(model)) {
        done('ok', t('engineFix.connModelOk', [model]))
        return
      }
      // 名字不在列表里：先当成别名，实测一次再下结论
      const p = await probeChat(base, key, model, ctrl.signal)
      if (p === 'ok') { done('ok', t('engineFix.connModelOk', [model])); return }
      if (p === 'auth') { done('fail', t('engineFix.connKeyNoPerm')); return }
      if (p === 'nomodel') {
        done('fail', t('engineFix.connNoSuchModel', [model, ids.slice(0, 2).join(' / ')]))
        return
      }
      done('fail', t('engineFix.connHttpRetry', [String(p)]))
      return
    }
    if (resp.status === 404 || resp.status === 405) {
      // 不提供 /models 的端点：同样用一次最小对话确认
      const p = await probeChat(base, key, model, ctrl.signal)
      if (p === 'ok') { done('ok', t('engineFix.connModelOk', [model])); return }
      if (p === 'auth') { done('fail', t('engineFix.connKeyNoPerm')); return }
      if (p === 'nomodel') { done('fail', t('engineFix.connNoModel', [model])); return }
      done('fail', t('engineFix.connHttpRetry', [String(p)]))
      return
    }
    if (resp.status === 429) { done('fail', t('engineFix.connRateLimited')); return }
    if (resp.status >= 500) { done('fail', t('engineFix.connServerErr', [String(resp.status)])); return }
    done('fail', t('engineFix.connHttpCheck', [String(resp.status)]))
  } catch (e: any) {
    clearTimeout(timer)
    const aborted = e && (e.name === 'AbortError' || String(e).indexOf('abort') >= 0)
    done('fail', aborted
      ? t('engineFix.connTimeout')
      : t('engineFix.connUnreach', [hostOf(base)]))
  }
}

function onCfgBlur() {
  saveEngineCfg()
  // 改完地址/模型顺手重测：用户改它就是为了"让它通"
  if (apiKey.value.trim()) void testCloud()
  else { connState.value = 'idle' }
}

function toggleCloudBrain() {
  if (!cloudOn.value && offlineLocked.value) { showToast(t('settings.offNeedOff')); return }
  if (cloudOn.value) {
    engine.value = 'local-device'
    saveEngineCfg()
    connState.value = 'idle'
    showToast(say('toast.t034'))
    return
  }
  if (!apiKey.value.trim()) {
    showToast(say('toast.t009'))
    return
  }
  // 这一次点击才是真正的"开始外发"，单独同意就挂在这儿：
  // 挂在前面的"选引擎"上是错的——选了引擎但开关没开，一个字节都没出去，
  // 那时候弹同意反而像在吓人。
  confirmCloudUse(() => {
    engine.value = 'cloud'
    saveEngineCfg()
    showToast(say('toast.t040'))
    void testCloud()
  })
}

/* ===== 接 API 教学 ===== */
const apiGuideOpen = ref(false)
/** 本次进页面是否已经因为"选云端没 Key"弹过一次 */
let guideShownForCloud = false
/** 弹层内的行内反馈：不依赖 toast，弹层开着也一定看得见 */
const guideTip = ref('')

function openApiGuide() {
  guideTip.value = ''
  apiGuideOpen.value = true
}

/**
 * 常见的 OpenAI 兼容服务商。
 * 只填地址和模型名，不碰 Key——Key 必须用户自己去官网领，
 * 我们不代注册、不代传，也不做任何账号跳转（WebView 里跳外部链接会白屏）。
 */
type ApiProvider = { id: string; name: string; base: string; model: string; site: string }
// computed：切语言要重算（「通义千问」繁体显示「通義千問」）
const API_PROVIDERS = computed<ApiProvider[]>(() => [
  { id: 'deepseek', name: 'DeepSeek', base: 'https://api.deepseek.com/v1', model: 'deepseek-chat', site: 'https://platform.deepseek.com' },
  { id: 'qwen', name: t('engineFix.providerQwen'), base: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus', site: 'https://bailian.console.aliyun.com' },
  { id: 'kimi', name: 'Kimi', base: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-32k', site: 'https://platform.moonshot.cn' },
  { id: 'openai', name: 'OpenAI', base: 'https://api.openai.com/v1', model: 'gpt-4o-mini', site: 'https://platform.openai.com' }
])

function applyProvider(p: ApiProvider) {
  cloudBase.value = p.base
  cloudModel.value = p.model
  saveEngineCfg()
  guideTip.value = t('engineFix.guideFilled', [p.name])
  showToast(say('toast.t116', [p.name]))
}

/**
 * 官网：优先走原生桥（NativeApp.openUrl）调系统浏览器直达官网；
 * 没有桥（H5 预览/旧壳）或拉起失败才退回复制地址。
 * （WebView 里直接 location.href 跳外部站会把页面顶白，所以必须交给系统浏览器）
 */
async function copyProviderSite(p: ApiProvider) {
  const app = (globalThis as any).NativeApp
  if (app && typeof app.openUrl === 'function') {
    let opened = false
    try { opened = !!app.openUrl(p.site) } catch { opened = false }
    if (opened) {
      guideTip.value = t('engineFix.guideOpened', [p.site])
      showToast(say('toast.t134'))
      return
    }
  }
  const ok = await copyText(p.site)
  guideTip.value = ok
    ? t('engineFix.guideCopied', [p.site])
    : t('engineFix.guideCopyFail', [p.site])
  showToast(ok ? say('toast.t032') : say('toast.t025'))
}

/* ===== 端侧模型状态 ===== */
import {
  getDeviceModelState, checkDeviceSupport, hasNativeRuntime, isModelLoaded, isDeviceWoken,
  downloadModel, loadDeviceModel, findInstalledModel, BUNDLED_MODEL_FLAG, DEVICE_MODEL
} from '../../services/device-llm'

/** 设备上已经放好模型时，状态直接算"就绪"，不用再走一遍 1GB 下载 */
let installedProbe = ''
try { installedProbe = findInstalledModel() } catch { installedProbe = '' }

/** localStorage 不是响应式的，靠这个 tick 手动触发重算（准备/加载时轮询刷新进度） */
const deviceTick = ref(0)

const deviceInfo = computed(() => {
  void deviceTick.value
  // 每次重算都实地问一次原生层：准备完成后能从 '@asset' 变成真实路径，界面才跟得上
  let probe = installedProbe
  try { probe = findInstalledModel() } catch { /* 保持旧值 */ }
  const bundled = probe === BUNDLED_MODEL_FLAG

  let st: any = getDeviceModelState()
  // 进程重启后原生内存里其实没有模型，localStorage 里的 "loaded" 不可信
  if (st.state === 'loaded' && !isModelLoaded()) {
    st = { state: 'ready', path: st.path, progress: 100 }
  }
  // 有可用文件就至少是"就绪"；正在准备/加载/已加载时以真实状态为准
  if (probe && st.state !== 'preparing' && st.state !== 'loading'
      && st.state !== 'loaded' && st.state !== 'unsupported') {
    st = { state: 'ready', path: bundled ? BUNDLED_MODEL_FLAG : probe, progress: 100 }
  }

  // "文件已内置"和"模型已唤醒"是两回事：进程重启后文件还在，但原生内存里没有。
  // 用原生真实状态分开表述，别再说一句"已就绪"却配一个"立即加载"按钮。
  const woken = isDeviceWoken()
  const labels: Record<string, string> = {
    not_downloaded: t('engineFix.localNotCfg'), downloading: t('engineFix.localPreparing'), preparing: t('engineFix.localPreparing'),
    ready: bundled ? t('engineFix.localBundledIdle') : t('engineFix.localReadyIdle'),
    loading: t('engineFix.localWaking'), loaded: woken ? t('engineFix.localAwake') : t('engineFix.localReadyIdle'),
    unsupported: t('engineFix.localUnsupported'), error: t('engineFix.localUnavailable')
  }
  let detail = ''
  if (st.state === 'not_downloaded') detail = ''
  else if (st.state === 'downloading') detail = t('engineFix.localKeepFg')
  else if (st.state === 'preparing') detail = t('engineFix.localUnzip')
  else if (st.state === 'ready') detail = bundled
    ? t('engineFix.localBundledDesc')
    : t('engineFix.localSavedDesc')
  else if (st.state === 'loading') detail = t('engineFix.localWakingDesc')
  else if (st.state === 'loaded') detail = woken
    ? t('engineFix.localAwakeDesc')
    : t('engineFix.localReadyDesc')
  else if (st.state === 'unsupported') detail = st.reason || t('engineFix.localUnsupportedDesc')
  else if (st.state === 'error') detail = st.error || t('engineFix.modelLocalErr')
  return {
    state: st.state,
    stateLabel: labels[st.state] || st.state,
    detail,
    progress: st.progress || 0,
    bundled,
    woken
  }
})
function refreshDeviceInfo() { deviceTick.value++ }
/** 打包时是否带上了 DeviceLLM 原生插件；没有就不显示"下载模型"，免得点了必然失败 */
const hasNative = hasNativeRuntime()

async function downloadDeviceModel() {
  if (!hasNativeRuntime()) {
    showToast(say('toast.t057'))
    return
  }
  const unsupported = checkDeviceSupport()
  if (unsupported) { showToast(unsupported); return }
  showToast(say('toast.t048'))
  const st = await downloadModel()
  showToast(st.state === 'ready' ? say('toast.t062') : say('toast.t001'))
}

async function tryLoadDevice() {
  const first = deviceInfo.value.bundled
  showToast(first ? say('toast.t063') : say('toast.t015'))
  // 准备/加载都在原生线程跑，靠轮询把进度刷到界面上
  const timer = setInterval(refreshDeviceInfo, 400)
  try {
    await loadDeviceModel()
    showToast(say('toast.t074'))
  } catch {
    showToast(say('toast.t016'))
  } finally {
    clearInterval(timer)
    refreshDeviceInfo()
  }
}
// 「AI 深度对话」(local-device) 已下线：端侧 0.6B 跑不动完整 prompt，
// 实测只会回「哼。」「然后。」，延迟 1.2-3.3 秒。要更聪明就用云端。
const ALL_ENGINES = [
  { id: 'preset', name: 'engineFix.engPresetName', desc: 'engineFix.engPresetDesc', icon: '⚡', tone: 'amber', recommend: true },
  { id: 'cloud', name: 'engineFix.engCloudName', desc: 'engineFix.engCloudDesc', icon: '☁️', tone: 'pink', recommend: false },
  { id: 'local', name: 'engineFix.engLocalName', desc: 'engineFix.engLocalDesc', icon: '🧠', tone: 'amber', recommend: false }
]
// 默认只露出"本机"；云端/纯预设藏在进阶里，避免用户以为不填 Key 就不能用。
// 开发机小模型只在 H5 有地址可连，放给真机用户点，点了一定失败。
const engines = computed(() => ALL_ENGINES.filter(e => {
  // 开发机小模型只在浏览器预览里有用；WebView 壳（真机/模拟器）里连不到 localhost，
  // 平铺给用户只会让人误以为要自己去连 8788 —— 收到「进阶」里，默认不露。
  if (e.id === 'local') return isH5() && !isEmbeddedWebView() && advanced.value
  if (e.id === 'cloud' || e.id === 'preset') return advanced.value
  return true
}))

/* ===== 本地存储小工具（与档案页同一套 localStorage） ===== */

/* ===== ③ 通知与隐私 ===== */
const voiceOn = ref(isVoiceOn())
function toggleVoice() {
  voiceOn.value = !voiceOn.value
  setVoiceOn(voiceOn.value)
  if (voiceOn.value) void probeTts()
  showToast(voiceOn.value ? say('toast.t072') : say('toast.t104'))
}

/* ===== 音色 ===== */
const voices = VOICES
const voiceId = ref(getVoiceId(loadPersonaId()))
const ttsDown = ref(false)
/** 系统朗读是否可用：可用时不必把「没连服务」当故障报 */
const nativeVoice = hasNativeVoice()
const ttsBaseUrl = ref(ttsBase())
const curVoice = computed(() => VOICES.find(v => v.id === voiceId.value) || VOICES[0])

/**
 * 折叠状态。
 *
 * 设置页原来 5 屏，用户得从上拉到下。量出来的原因不是卡片多，是两张卡太长：
 * 对话引擎 1193px（含模型状态、按钮、四段说明）、通知与隐私 901px
 * （声音网格 + 三个开关 + 我的猫 + 两份法律文本 + 清空数据）。
 *
 * 这两块都是"配好一次就不动"的东西，没理由默认铺开。
 * 折叠后首屏能看到全部区块标题。
 */
const engineOpen = ref(false)
/* 从百科「去设置云端 AI」一步跳到 API Key 输入框：到达时输入框脉冲高亮 + 自动聚焦弹键盘 */
const apiArrive = ref(false)
const apiFocus = ref(false)
let apiArriveTimer: any = null
const voiceOpen = ref(false)
const curEngineName = computed(() => {
  const e = engines.value.find(x => x.id === engine.value)
  void localeNow.value
  return e ? t(e.name) : t('engineFix.engFallback')
})
const engineHint = computed(() => {
  localeNow.value // 建立语言依赖，否则切语言不会重算
  if (engine.value === 'cloud') return t('settings.hintCloud')
  if (engine.value === 'local-device') return t('settings.hintLocal')
  return t('settings.hintPreset')
})
const voiceHint = computed(() => {
  localeNow.value
  if (ttsDown.value) return t('settings.voiceOffline')
  return voiceOn.value ? t('settings.voiceTap') : t('settings.voiceMute')
})

/** 固定一句试听词：每次一样才听得出音色差别，别用随机台词 */
const TRIAL_LINE = '就这？本喵三天没吃饭都比你精神。'

async function pickVoice(id: string) {
  voiceId.value = id
  setVoiceId(id)
  const ok = await previewVoice(TRIAL_LINE, id)
  ttsDown.value = !ok
  if (!ok) showToast(say('toast.t070'))
  else if (!voiceOn.value) showToast(say('toast.t047'))
}

async function probeTts() {
  /* 朗读没开就不探测：默认内置引擎时根本没有 8789 服务，每次打开设置都会在控制台报
     localhost:8789 连接失败（第 14 轮 iOS 复验 minor）。开了朗读才需要知道服务通没通。 */
  // 只有用户自己配过 TTS 服务地址才去探活；默认 localhost:8789 在真机上必然失败，别再每次进设置都打一遍（控制台 CORS 报错）
  if (!voiceOn.value || !nativeVoice || !hasCustomTtsBase()) { ttsDown.value = false; return }
  ttsDown.value = !(await ttsReady())
}

/** 真机上 localhost 不通，要能改成局域网/公网地址 */
async function editTtsBase() {
  const v = await dlg.value?.prompt({
    en: t('eyebrow.ttsEndpoint'),
    title: t('settings.t132'),
    value: ttsBaseUrl.value,
    placeholder: 'http://192.168.1.100:8000',
    confirmText: t('common.save')
  })
  if (v == null) return
  setTtsBase(String(v).trim())
  ttsBaseUrl.value = ttsBase()
  probeTts()
}
const ECHO_NOTIFY_KEY = 'cat_echo_notify_v1'
function readEchoNotify(): boolean {
  const raw = readStore(ECHO_NOTIFY_KEY)
  return raw == null ? true : raw === 'true'
}
const notifyEnabled = ref(readEchoNotify())
function toggleNotify() {
  notifyEnabled.value = !notifyEnabled.value
  writeStore(ECHO_NOTIFY_KEY, String(notifyEnabled.value))
  if (!notifyEnabled.value) { showToast(say('toast.t086')); return }
  // 打开时先看系统通知权限：被系统关着却只说「已开」是假状态（UX 评审 W2）
  if (hasNativeReminder() && reminderPermission() === 'denied') {
    showToast(say('settings.notifyDenied'))
    return
  }
  showToast(say('toast.t087'))
}

/** 换一只猫：只换人格 id，记忆/照片/提醒都不动。原来藏在"连点猫头 5 次"里，会误触 */
function changeCat() {
  rotatePersonaId(loadPersonaId())
  showToast(say('toast.t054'))
}

/* ===== ④ 合规说明 ===== */
/* 付费下载版：上架时一次买断，应用内不设会员、不设解锁、不弹价格。
   旧版本存在本地的 cat_unlocked_v1 只参与「清空本地数据」，不再控制任何功能。 */

/* 清空时唯一保留的两项：
     cat_locale_v1  —— 用户选的语言，清完还按他选的显示，否则像被重置了
     cat_consent_v1 —— 隐私同意的留证，合规上需要保留"用户同意过"这件事
   其余 cat_ 前缀一律清掉。
   为什么用黑名单而不是白名单：多猫迁移把主数据搬到了 cat_xxx_v2，
   白名单还停在 v1，结果"清空"只清掉了没人读的旧副本——这是 1.0.1 的真问题。
   黑名单以后新增任何键都不用回来改。 */
const KEEP_KEYS = new Set(['cat_locale_v1', 'cat_consent_v1'])

async function clearLocalData() {
  // 头像图片不在 localStorage 里（是 _doc 下的文件），得先按猫删掉再清存储，
  // 否则清完存储那些文件就成了用户看不见、也删不掉的孤儿
  try { listPets(true).forEach(p => clearAvatar(p.id)) } catch { /* 忽略 */ }

  try {
    const store = (globalThis as any).localStorage
    if (store) {
      const doomed: string[] = []
      for (let i = 0; i < store.length; i++) {
        const k = store.key(i)
        if (!k || k.indexOf('cat_') !== 0) continue
        if (KEEP_KEYS.has(k)) continue
        doomed.push(k)
      }
      doomed.forEach(k => store.removeItem(k))
    }
  } catch { /* 隐私模式忽略 */ }

  // 文档目录里的备份文件必须一起删。
  // 只清 localStorage 的话，用户点完"清空"再卸载重装，点「从手机文件找回」
  // 就能把刚删掉的数据原样捞回来——"删了"就成了空话。
  let files = 0
  try {
    const nb = (globalThis as any).NativeBackup
    if (nb && typeof nb.clearAll === 'function') files = Number(nb.clearAll()) || 0
  } catch { /* 没有桥、或本来就没有文件，都不影响主流程 */ }

  await clearMoments()
  // 给自动备份留个"刚清空"的标记：否则 reload 后重建默认猫，立刻又写回一份空备份，
  // 用户会以为"彻底清除"没生效（实测就是这么发生的）
  try { (globalThis as any).localStorage?.setItem('cat_cleared_at', String(Date.now())) } catch { /* 忽略 */ }
  notifyEnabled.value = true
  closeSheet()
  showToast(say(files > 0 ? 'toast.t124' : 'toast.t043'))
  // 各页面的数据是 onShow 时读的快照，不重载会一直显示旧内容。
  // 等提示露个脸再刷，别让用户点完什么都没看见就白屏一下。
  setTimeout(() => {
    try { (globalThis as any).location.reload() } catch { /* 忽略 */ }
  }, 620)
}

/* ===== 卸载前处理 =====
   Android 和 iOS 都没有"即将卸载"的回调，系统不给 App 插话的机会。
   所以能做的只有一件：在用户点卸载之前，把三个选择摆到面前，
   并明确告诉他"卸载不会删除文档目录里的备份"——这句是整件事的核心。 */
const leaveOpen = ref(false)

function openLeave() { leaveOpen.value = true }

/** 留一份备份：立刻写一份到授权目录（没授权会先弹选择器） */
async function leaveKeepBackup() {
  leaveOpen.value = false
  // 卸载前留一份：静默写，不弹备份弹层
  await doBackupNow(true)
}

/** 彻底清除：二次确认后走 clearLocalData —— 它已经包含"删文档目录备份"这一步 */
async function leaveWipe() {
  leaveOpen.value = false
  const ok = await dlg.value?.ask({
    en: t('eyebrow.wipe'),
    title: t('settings.t148'),
    content: t('settings.t149'),
    confirmText: t('settings.t150'),
    cancelText: t('common.cancel')
  })
  if (!ok) return
  await clearLocalData()
}

/** 去系统卸载确认框；没有桥（H5 预览）时如实说明 */
function leaveUninstall() {
  leaveOpen.value = false
  const app = (globalThis as any).NativeApp
  if (app && typeof app.uninstallSelf === 'function') {
    let ok = false
    try { ok = !!app.uninstallSelf() } catch { ok = false }
    if (!ok) showToast(say('toast.t125'))
  } else {
    showToast(say('toast.t125'))
  }
}

/* ===== 页面内玻璃弹层（不用系统弹窗） ===== */
type SheetKind = 'compliance' | 'clear'
type SheetData = { kind: SheetKind; en: string; title: string; body: string; lines?: string[]; primary: string }
/* 弹层文案存语言键：这一层是 script 数据，切语言时不会自动重绘，
   所以在 openSheet() 里按当前语言展开一次 */
type SheetDef = { en: string; tk: string; bk: string; lks?: string[]; pk: string }
const SHEETS: Record<SheetKind, SheetDef> = {
  compliance: {
    en: t('eyebrow.notice'), tk: 'settings.t123', bk: 'settings.t124',
    lks: ['settings.t125', 'settings.t126', 'settings.t127'],
    pk: 'settings.t129'
  },
  clear: {
    en: t('eyebrow.reset'), tk: 'settings.t130', bk: 'settings.t122',
    pk: 'settings.t131'
  }
}
const sheet = ref<SheetData | null>(null)
function openSheet(kind: SheetKind) {
  const d: SheetDef = SHEETS[kind]
  sheet.value = {
    kind, en: d.en,
    title: t(d.tk), body: t(d.bk), primary: t(d.pk),
    ...(d.lks ? { lines: d.lks.map(k => t(k)) } : {})
  }
}
function closeSheet() { sheet.value = null }
/** 法律文本走独立页：审核要求可独立访问，弹层放不下也复制不了 */
function goLegal(type: 'privacy' | 'terms') {
  uni.navigateTo({ url: '/pages/legal/legal?type=' + type })
}
function goLicenses() {
  uni.navigateTo({ url: '/pages/licenses/licenses' })
}
function onSheetPrimary() {
  const kind = sheet.value?.kind
  if (kind === 'clear') { clearLocalData(); return }
  closeSheet()
}

/* ===== 存储管理：完全不限制条数，只让用户看见占用、自己决定删什么 ===== */
const momentN = ref(0)
const storageBytes = ref(0)
const storageText = computed(() => {
  const b = storageBytes.value
  if (!b) return '0 MB'
  return b >= 1024 * 1024 ? (b / 1024 / 1024).toFixed(1) + ' MB' : Math.ceil(b / 1024) + ' KB'
})
async function refreshStorage() {
  momentN.value = momentCount()
  storageBytes.value = (await storageInfo()).bytes
}
/** 微信式：删原图、留缩略图，卡片还能看。H5 端不支持（原图和缩略图同一条记录），如实说明 */
async function onReleaseFull() {
  if (isH5()) { showToast(say('toast.t075')); return }
  const freed = await releaseFullImages()
  await refreshStorage()
  showToast(freed ? say('toast.t117', [storageText.value]) : say('toast.t067'))
}

/* ===== ⑤ 反馈：邮箱直连作者 =====
   不做表单提交（没有后端，也不该为一句意见要求联网），
   统一走「复制正文 + 拉起邮件 App」，微信里打不开也有剪贴板兜底。 */
const fbOpen = ref(false)
const fbText = ref('')

function openFeedback() {
  if (!SUPPORT_EMAIL) { showToast(say('toast.t003')); return }
  fbOpen.value = true
}
function closeFeedback() {
  fbOpen.value = false
}

/** 正文带版本与设备，作者不用追问「你哪台机器」 */
/** 百科 2.0 诊断信息：最近缺口词 + 最近「没用」记录 + 词库版本（只读本机，自动附带） */
function wikiDiag(): string {
  try {
    const gaps: any[] = JSON.parse(localStorage.getItem('cat_wiki_gap_v1') || '[]')
    const fbs: any[] = JSON.parse(localStorage.getItem('cat_wiki_feedback_v1') || '[]')
    const gapQs = (Array.isArray(gaps) ? gaps : []).slice(-10)
      .map((x: any) => String(x && x.q || '')).filter(Boolean)
    const bad = (Array.isArray(fbs) ? fbs : []).filter((x: any) => x && x.helpful === false).slice(-5)
      .map((x: any) => String(x.q || '') + (x.cardId ? ' [' + x.cardId + ']' : ''))
    const out: string[] = []
    if (gapQs.length) out.push('百科缺口：' + gapQs.join(' / '))
    if (bad.length) out.push('百科没用：' + bad.join(' / '))
    out.push('百科：v' + WIKI2_VERSION)
    return out.join('\n')
  } catch { return '' }
}
function feedbackBody() {
  let device = ''
  try {
    const info = uni.getSystemInfoSync() as any
    device = [info.platform, info.system, info.model].filter(Boolean).join(' · ')
  } catch { /* 取不到就不带，不影响发送 */ }
  const text = fbText.value.trim()
  const diag = wikiDiag()
  // 正文里附带收件地址：粘到邮件里不用再回来抄一遍
  return [
    text || t('engineFix.fbPlaceholder'),
    '',
    '——',
    ...(diag ? [diag] : []),
    t('settings.t108', [APP_VERSION]) + (device ? ' · ' + device : ''),
    t('engineFix.fbTo', [SUPPORT_EMAIL])
  ].join('\n')
}

/**
 * 自己写剪贴板，不走 uni.setClipboardData。
 *
 * uni 的 H5 实现会在复制后自己弹一个英文「Content copied」，
 * 和页面里的中文提示叠在一起，两条同时出现很难看。
 * 而且 http://app.local 不是安全上下文，navigator.clipboard 用不了，
 * 得退到 textarea + execCommand 这条老路。
 */
function legacyCopy(data: string): boolean {
  try {
    const doc: any = (globalThis as any).document
    const win: any = globalThis
    if (!doc) return false
    const ta = doc.createElement('textarea')
    ta.value = data
    ta.setAttribute('readonly', '')
    // 不能扔到视口外、也不能真透明：WebView 会认定"没选中东西"而拒绝复制。
    // 贴在左上角 1px 大小、几乎透明，才能被 execCommand 认下来。
    ta.style.cssText =
      'position:fixed;top:0;left:0;width:1px;height:1px;padding:0;border:0;' +
      'outline:none;box-shadow:none;background:transparent;opacity:0.01;font-size:16px;'
    doc.body.appendChild(ta)
    if (typeof ta.focus === 'function') ta.focus()
    ta.select()
    try { ta.setSelectionRange(0, data.length) } catch { /* 部分内核不支持 */ }
    const ok = doc.execCommand('copy')
    doc.body.removeChild(ta)
    if (ok && typeof win.getSelection === 'function') {
      try { win.getSelection()?.removeAllRanges() } catch { /* 忽略 */ }
    }
    return ok
  } catch { return false }
}

function copyText(data: string): Promise<boolean> {
  return new Promise(resolve => {
    // ⓪ 自建壳：先走原生剪贴板 NativeSave.copyText。
    //   页面在 http://app.local（非安全上下文）→ navigator.clipboard 被禁；
    //   execCommand('copy') 在这台 WebView 上实测返回 false（「复制文字」弹失败）。
    //   壳里明明有真剪贴板桥（健康页复制病历一直在用），原先这里没接。
    try {
      const ns: any = (globalThis as any).NativeSave
      if (ns && typeof ns.copyText === 'function') {
        const r = String(ns.copyText(data) || '')
        if (r === 'ok') { resolve(true); return }
      }
    } catch { /* 落到下面 */ }
    // 原生端有真剪贴板，交给 uni 就好（showToast:false 关掉它自带的那条）
    if (!isH5()) {
      uni.setClipboardData({
        data,
        showToast: false,
        success: () => resolve(true),
        fail: () => resolve(false)
      } as any)
      return
    }
    try {
      const nav: any = (globalThis as any).navigator
      if (nav?.clipboard?.writeText && (globalThis as any).isSecureContext) {
        nav.clipboard.writeText(data)
          .then(() => resolve(true))
          .catch(() => resolve(legacyCopy(data)))
        return
      }
    } catch { /* 落到 legacy */ }
    resolve(legacyCopy(data))
  })
}

async function copyEmail() {
  if (!SUPPORT_EMAIL) { showToast(say('toast.t003')); return }
  const ok = await copyText(SUPPORT_EMAIL)
  showToast(ok ? say('toast.t120', [SUPPORT_EMAIL]) : say('toast.t026'))
}

/**
 * 只复制，不在页面里跳 mailto。
 *
 * WebView 里 location.href = 'mailto:…' 没有系统接手，表现为整页变白，
 * 且回不来——壳里、App-Plus 里都是这个结果。真正的浏览器才会拉起邮件客户端，
 * 所以只在非 WebView 环境下顺手跳一下，其余一律靠剪贴板。
 */
function isEmbeddedWebView() {
  const ua = String((globalThis as any).navigator?.userAgent || '')
  return /; wv\)/.test(ua)
}

async function sendFeedback() {
  if (!SUPPORT_EMAIL) { showToast(say('toast.t003')); return }
  const body = feedbackBody()
  const ok = await copyText(body)
  if (isH5() && !isEmbeddedWebView()) {
    try {
      (globalThis as any).location.href =
        'mailto:' + SUPPORT_EMAIL +
        '?subject=' + encodeURIComponent(t('settings.t133')) +
        '&body=' + encodeURIComponent(body)
    } catch { /* 拉不起来就只靠剪贴板 */ }
  }
  showToast(ok ? say('toast.t037', [SUPPORT_EMAIL]) : say('toast.t026'))
  fbOpen.value = false
  fbText.value = ''
}

/* ===== toast ===== */

/* ===== 语言 =====
 * 只有两档，用滚轮就地选，不另开子页面。
 *
 * localeNow 是给「script 里算出来的文案」用的响应式锚点：
 * 模板里的 $t() 会自动跟随 locale 重绘，但 computed 里调 t() 不会，
 * 必须显式引用 localeNow 才能建立依赖。以后把各页文案搬进语言包时，
 * 那些 computed 都要看一眼有没有漏了它。
 */
const langOpen = ref(false)
const localeNow = ref<LocaleId>(currentLocale())
const langItems = LOCALES.map(l => l.name)
const localeName = computed(
  () => LOCALES.find(l => l.id === localeNow.value)?.name || '简体中文'
)

function onLangConfirm(v: string) {
  langOpen.value = false
  const hit = LOCALES.find(l => l.name === v)
  if (!hit || hit.id === localeNow.value) return
  setLocale(hit.id)
  localeNow.value = hit.id
  // tabBar / 标题是静态配置，切语言后立刻同步（否则要重载才变，UX 评审实测 WARN）
  applyChrome()
  // 切换语言后胶囊文字宽窄全变：重算分页条还能不能横滑 / 该不该出箭头
  refreshNavMoreSoon()
  // 给一句确认：语言这种东西切完没有明显反馈，用户会怀疑没生效
  showToast(t('lang.switched', [hit.name]))
}
/** 页面内唯一的确认/输入弹窗实例，见 AppDialog */
const dlg = ref<InstanceType<typeof AppDialog> | null>(null)
const { text: toastText, show: showToast } = useToast(2000)

onLoad(() => {
  uni.setNavigationBarColor({ frontColor: '#000000', backgroundColor: '#f3eee4' })
})
/** 滚动定位：从对话页的"备份过期"条跳过来时，直接落在备份卡上 */
const scrollInto = ref('')
const BK_FOCUS = 'cat_bk_focus_v1'

/** 吸顶导航：8 个区块的锚点。顺序与页面一致，用户点哪跳哪 */
// 用 key 而不是中文：chip 文字要随语言切换，常量数组不会自己重算，
// 所以模板里必须走 $t(n.key)
const NAVS = [
  { id: 'card-engine', key: 'settings.navEngine' },
  { id: 'card-voice', key: 'settings.navVoice' },
  { id: 'card-cats', key: 'settings.navCats' },
  { id: 'card-notice', key: 'settings.navNotice' },
  { id: 'card-storage', key: 'settings.navStorage' },
  { id: 'card-backup', key: 'settings.navBackup' },
  { id: 'card-feedback', key: 'settings.navFeedback' },
  { id: 'card-about', key: 'settings.navAbout' }
]
const activeNav = ref('')
function jumpTo(id: string) {
  // 点谁亮一下：告诉用户"跳到这儿了"，滚动到位后自己退掉
  activeNav.value = id
  setTimeout(() => { if (activeNav.value === id) activeNav.value = '' }, 900)
  // 先清空再赋 id：同一个值重复赋值不会触发滚动，连点第二次就失效（踩过）
  scrollInto.value = ''
  nextTick(() => { scrollInto.value = id })
}

/* ===== 分页条横滑：有没有被藏在左/右，给箭头 + 渐隐 =====
 * 窄屏 / 繁体 / 200% 字号下 8 个胶囊一排放不下，只露一半会让人以为只有这几个。
 * 用最里层真正滚动的那层（overflow-x auto）的 scrollLeft / scrollWidth 判方向；
 * 原生 scroll 用捕获阶段挂在 window 上（这套 WebView 里 scroll-view 的 @scroll 不一定触发）。 */
const navMore = ref({ left: false, right: false })
let navSc: HTMLElement | null = null
function findNavScroller(): HTMLElement | null {
  try {
    const host = document.querySelector('.secnav-scroll')
    if (!host) return null
    const cands = Array.from(host.querySelectorAll('.uni-scroll-view')) as HTMLElement[]
    return cands.find(e => {
      const ox = getComputedStyle(e).overflowX
      return ox === 'auto' || ox === 'scroll'
    }) || null
  } catch { return null }
}
function updateNavMore() {
  try {
    if (!navSc || !navSc.isConnected) navSc = findNavScroller()
    const el = navSc
    if (!el) return
    const max = el.scrollWidth - el.clientWidth
    const l = el.scrollLeft > 2
    const rgt = max - el.scrollLeft > 2
    if (navMore.value.left !== l || navMore.value.right !== rgt) navMore.value = { left: l, right: rgt }
  } catch { /* 量不到就不显示箭头，不影响滑动 */ }
}
function navScroll(dir: number) {
  try {
    if (!navSc || !navSc.isConnected) navSc = findNavScroller()
    const el = navSc
    if (!el) return
    const step = Math.max(96, Math.round(el.clientWidth * 0.72))
    try { el.scrollBy({ left: dir * step, behavior: 'smooth' }) } catch { el.scrollLeft = el.scrollLeft + dir * step }
    // 平滑滚动结束（或被 WebView 吞掉 scroll 事件）后补两次状态，箭头不会卡住
    setTimeout(updateNavMore, 140)
    setTimeout(updateNavMore, 460)
  } catch { /* 忽略 */ }
}
function refreshNavMoreSoon() {
  nextTick(() => {
    updateNavMore()
    setTimeout(updateNavMore, 120)
    setTimeout(updateNavMore, 420)
  })
}
let navRO: any = null
onMounted(() => {
  refreshNavMoreSoon()
  window.addEventListener('scroll', updateNavMore, true)
  window.addEventListener('resize', updateNavMore)
  // 系统字号 / 字体缩放 / 语言切换后胶囊宽度会变：ResizeObserver 补一次重算，
  // 不依赖 resize 事件（改根字号不一定触发 window resize）。
  try {
    if (typeof ResizeObserver !== 'undefined') {
      navRO = new ResizeObserver(() => updateNavMore())
      const host = document.querySelector('.secnav-scroll')
      const inner = document.querySelector('.secnav-inner')
      if (host) navRO.observe(host)
      if (inner) navRO.observe(inner)
    }
  } catch { /* 忽略 */ }
})
onUnmounted(() => {
  window.removeEventListener('scroll', updateNavMore, true)
  window.removeEventListener('resize', updateNavMore)
  try { navRO?.disconnect() } catch { /* 忽略 */ }
})

onShow(() => {
  // 导航栏标题 / tabBar 文字来自静态配置，按当前语言重设一遍
  applyChrome()
  // 回到本页 / 旋转 / 系统字号变化后，分页条是否溢出要重算（箭头跟着出现或消失）
  refreshNavMoreSoon()
  // 在档案页切过猫再回来：列表里的「当前」标记要跟 activePetId 对齐（本来只在打开浮层时读）
  refreshPets()
  probeTts(); void refreshStorage(); refreshBackup(); refreshHeart()
  // 一进来就先看一眼通没通：只在「进阶展开 + 有 Key + 还没测过」时自动测，
  // 免得用户以为配好了，其实是 Key 填错了。测过就保留结果，不反复打扰。
  if (advanced.value && apiKey.value.trim() && connState.value === 'idle') void testCloud()
  try {
    if (localStorage.getItem(BK_FOCUS)) {
      localStorage.removeItem(BK_FOCUS)
      // 先清空再赋 id：同一个值重复赋值不会触发滚动，第二次就失效了
      scrollInto.value = ''
      nextTick(() => { scrollInto.value = 'card-backup' })
    }
    // 从百科「去设置云端 AI」跳来：一步到位——
    // 展开引擎卡 + 进阶 → 自动选「云端」（没 Key 时不再弹教学弹层挡路）→
    // 滚到 API Key 输入框并聚焦弹键盘，让用户直接粘贴 Key。
    if (localStorage.getItem('cat_open_engine_v1')) {
      localStorage.removeItem('cat_open_engine_v1')
      engineOpen.value = true
      advanced.value = true
      guideShownForCloud = true
      if (engine.value !== 'cloud') chooseEngine('cloud')
      apiArrive.value = true
      if (apiArriveTimer) clearTimeout(apiArriveTimer)
      apiArriveTimer = setTimeout(() => { apiArrive.value = false }, 2400)
      scrollInto.value = ''
      nextTick(() => {
        // 等 tab 切换的过渡与展开后的 DOM 落定，再滚（否则 scroll-into-view 可能被忽略）
        setTimeout(() => {
          scrollInto.value = 'api-key-box'
          setTimeout(() => { apiFocus.value = true }, 520)
          if (apiKey.value.trim() && connState.value === 'idle') void testCloud()
        }, 80)
      })
    }
  } catch { /* 忽略 */ }
})
</script>

<style scoped>
/* ============ 纸张舞台 ============ */
.page {
  position: relative;
  width: 100vw;
  height: 100vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--paper);
  color: var(--ink);
  font-family: var(--sans);
}

/* ---------- 刊头：一行品牌 · 主笔 · 期号 ---------- */
/* ---------- 栏目头：只剩一句定位 ---------- */
.section-head { flex: none; padding: 14rpx 32rpx 12rpx; }
.section-desc {
  display: block;
  font-size: var(--fs-caption);
  line-height: 1.5;
  color: var(--muted);
}

/* ---------- 内容 ---------- */
/* 底部不再垫 140rpx：App.vue 已让 .page 只占 uni 页面容器（容器本身就在 tabBar 上沿结束），
   这层 rpx 内边距会被字号放大——200% 时变成 153px 的死白带，把滚动区压矮一截。
   改成 24rpx + 安全区，常规字号/200% 都只留一点点呼吸空间。 */
.content { flex: 1; min-height: 0; width: 100%; box-sizing: border-box; padding: 0 32rpx calc(24rpx + env(safe-area-inset-bottom)); }

/* 吸顶导航：胶囊自动换行。原先是横向 scroll-view + 左右箭头：
   200% 字号下箭头压住最后一项、scroll-view 也不裁剪内容（实测「存储」「关于」点不到），
   所以不再横滑 —— 直接 flex-wrap，任何字号/屏宽下所有标签都完整可见。 */
.secnav {
  position: sticky;
  top: 0;
  z-index: 8;
  margin: 0 -32rpx;
  padding: 10rpx 32rpx 12rpx;
  background: var(--paper);
  box-shadow: 0 2rpx 0 rgba(33, 30, 26, .05);
}
.secnav-inner { display: flex; flex-wrap: wrap; gap: 8rpx; padding: 2rpx 0; }
.navchip {
  flex: none;
  /* 原 64rpx(35dp) 点不准。设 46px 而不是 44：
     2rpx 边框 + box-sizing 在 WebView 里实测会把 44 量成 43，留 2px 余量。
     min-height 而不是死 height：200% 字号下文字比 46px 高时胶囊跟着长高，不被压扁/压穿。 */
  min-height: 46px;
  box-sizing: border-box;
  /* 8 个二级标签要在 360 宽繁体（5.2 吋）也一排放得下：24rpx→16rpx、横向内边距 16rpx→12rpx，
     配合 8rpx 间隙刚好收进一屏（放不下时就换行，下面一行完整显示）。 */
  padding: 6rpx 12rpx;
  border-radius: 999rpx;
  display: flex;
  align-items: center;
  white-space: nowrap;
  border: 2rpx solid var(--line);
  background: rgba(255, 255, 255, .62);
  font: 500 max(22rpx, 11px)/1.2 var(--sans);
  color: var(--muted);
}
.navchip { position: relative; }
/* 胶囊宽 37px（2 字）略低于 44 建议值，但硬加 min-width 会把 8 个挤成两行 → 用伪元素向左右各扩 3px（热区≈43×46） */
.navchip::after { content: ''; position: absolute; top: 0; bottom: 0; left: -3px; right: -3px; }
.navchip:active { background: var(--rust-soft); color: var(--rust-deep); border-color: rgba(169, 80, 47, .3); }
.navchip.on {
  color: var(--paper);
  background: var(--rust);
  border-color: var(--rust);
}
.card {
  position: relative;
  margin-bottom: 24rpx;
  padding: 32rpx;
  border-radius: var(--r-card);
}
.section-head-inner {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  margin-bottom: 24rpx;
}
/* 可折叠的卡头：整行都能点，热区跟着卡片头走，不用再加一个小按钮 */
.head-tap { cursor: pointer; }
.head-tap:active { opacity: .7; }
.head-right { display: flex; align-items: center; gap: 12rpx; }
/* 折叠箭头用全局 .chev：默认向下 = "下面有内容"，
   原来收起画 ›、展开画 ˅，两个语义都反了。 */
.fold-caret { margin-left: 6rpx; }
/* 收起后的一行说明：说清"现在是什么状态"，否则用户不知道为什么要点开 */
.fold-hint {
  display: block;
  margin-top: -6rpx;
  font: 400 max(22rpx, 11px)/1.55 var(--sans);
  color: rgba(33, 30, 26, .5);
}
.section-en {
  display: block;
  font-family: var(--mono);
  font-size: var(--fs-micro);
  font-weight: 600;
  letter-spacing: 4rpx;
  color: var(--rust);
}
.card-title {
  display: block;
  font-family: var(--serif);
  font-size: var(--fs-card);
  font-weight: 700;
  letter-spacing: 4rpx;
  color: var(--ink);
  margin-top: 8rpx;
}
.card-rule {
  font-family: var(--mono);
  font-size: var(--fs-caption);
  font-weight: 600;
  color: var(--muted);
}

/* 引擎项 */
.engine-item {
  position: relative;
  display: flex;
  align-items: center;
  gap: 18rpx;
  min-height: var(--tap-primary);
  padding: 24rpx 22rpx;
  border-radius: var(--r-card-in);
  border: 2rpx solid var(--line);
  background: rgba(255, 255, 255, .38);
  margin-bottom: 16rpx;
  overflow: hidden;
  transition: border-color .25s ease, background .25s ease, transform .2s ease;
}
.engine-item:last-child { margin-bottom: 0; }
.engine-item:active { transform: scale(.985); }
.engine-item.active {
  border-color: var(--rust);
  background: linear-gradient(135deg, rgba(169, 80, 47, .14), rgba(169, 80, 47, .04));
  box-shadow: 0 12rpx 28rpx rgba(169, 80, 47, .16), inset 0 2rpx 0 rgba(255, 255, 255, .9);
}
.engine-item.active::before {
  content: '';
  position: absolute;
  left: 0;
  top: 24rpx;
  bottom: 24rpx;
  width: 6rpx;
  border-radius: 0 6rpx 6rpx 0;
  background: var(--rust);
}
.engine-icon {
  flex-shrink: 0;
  width: 80rpx;
  height: 80rpx;
  border-radius: 20rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: var(--fs-card);
  background: rgba(33, 30, 26, .05);
  border: 2rpx solid var(--line);
}
.engine-icon.purple { background: var(--rust-soft); border-color: rgba(169, 80, 47, .28); }
.engine-icon.pink { background: rgba(169, 80, 47, .12); border-color: rgba(169, 80, 47, .3); }
.engine-icon.amber { background: rgba(169, 80, 47, .08); border-color: rgba(169, 80, 47, .22); }
.engine-info { flex: 1; min-width: 0; }
.ename-row { display: flex; align-items: center; gap: 12rpx; }
.ename {
  display: block;
  font-family: var(--serif);
  font-size: var(--fs-body);
  font-weight: 700;
  line-height: 1.4;
  color: var(--ink);
}
.rec {
  font-family: var(--mono);
  font-size: var(--fs-micro);
  font-weight: 700;
  color: var(--paper);
  background: var(--rust);
  padding: 4rpx 14rpx;
  border-radius: var(--r-pill);
}
.edesc {
  display: block;
  font-size: var(--fs-micro);
  line-height: 1.6;
  color: var(--muted);
  margin-top: 10rpx;
}
.radio {
  flex-shrink: 0;
  width: 36rpx;
  height: 36rpx;
  border-radius: 50%;
  border: 3rpx solid rgba(33, 30, 26, .35);
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all .25s ease;
}
.radio.on { border-color: var(--rust); box-shadow: 0 0 0 6rpx rgba(169, 80, 47, .12); }
.radio-dot { width: 18rpx; height: 18rpx; border-radius: 50%; background: transparent; transition: all .25s ease; }
.radio.on .radio-dot { background: var(--rust); }

/* 进阶入口（默认收起，点开才显示 API 相关） */
.adv-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16rpx;
  margin-top: 24rpx;
  padding-top: 24rpx;
  border-top: 2rpx solid var(--line);
}
.adv-row:active { opacity: .7; }
.adv-info { flex: 1; min-width: 0; }
.adv-title {
  display: block;
  font-size: var(--fs-body);
  color: var(--ink-soft);
}
.adv-sub {
  display: block;
  margin-top: 6rpx;
  font-size: var(--fs-micro);
  color: var(--faint);
  line-height: 1.5;
}
.adv-arrow {
  font-size: 40rpx;
  color: var(--caret);
  line-height: 1;
}
.adv-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.adv-close {
  font-size: var(--fs-micro);
  color: var(--faint);
  min-height: 44px; min-width: 44px;
  display: inline-flex; align-items: center; justify-content: center;
  padding: 4rpx 8rpx;
}

/* 攻略入口：虚线框，一眼看出"点我" */
.guide-entry {
  display: flex;
  align-items: center;
  gap: 16rpx;
  margin-top: 20rpx;
  padding: 20rpx 22rpx;
  border-radius: var(--r-card);
  background: rgba(169, 80, 47, .06);
  border: 2rpx dashed rgba(169, 80, 47, .30);
}
.guide-entry:active { opacity: .72; }
.guide-entry-mark {
  flex: 0 0 auto;
  width: 40rpx;
  height: 40rpx;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: var(--rust);
  color: var(--paper);
  font: 700 max(26rpx, 11px)/1 var(--serif);
}
.guide-entry-info { flex: 1; min-width: 0; }
.guide-entry-title { display: block; font-size: var(--fs-body); color: var(--ink); }
.guide-entry-sub {
  display: block;
  margin-top: 4rpx;
  font-size: var(--fs-micro);
  color: var(--faint);
}

/* 攻略弹层：正文内部滚动，按钮固定在底部，小屏也不会把「知道了」挤出屏幕 */
.guide-sheet {
  display: flex;
  flex-direction: column;
  max-height: 82vh;
}
.guide-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
}
.guide-sheet .sheet-actions { flex: 0 0 auto; }
.guide-steps { display: flex; flex-direction: column; gap: 20rpx; margin-top: 24rpx; }
.guide-step { display: flex; gap: 16rpx; }
.guide-num {
  flex: 0 0 auto;
  width: 40rpx;
  height: 40rpx;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  border: 2rpx solid var(--rust);
  color: var(--rust);
  font: 700 max(22rpx, 11px)/1 var(--mono);
}
.guide-text { flex: 1; min-width: 0; }
.guide-h { display: block; font: 600 var(--fs-body)/1.4 var(--serif); color: var(--ink); }
.guide-p {
  display: block;
  margin-top: 4rpx;
  font-size: var(--fs-micro);
  line-height: 1.65;
  color: var(--muted);
}
.guide-h2 {
  display: block;
  margin-top: 28rpx;
  font: 600 var(--fs-micro)/1 var(--mono);
  letter-spacing: 2rpx;
  color: var(--faint);
}
.provider-list { display: flex; flex-direction: column; gap: 12rpx; margin-top: 14rpx; }
.provider-row {
  display: flex;
  align-items: center;
  gap: 12rpx;
  padding: 18rpx 20rpx;
  border-radius: var(--r-card);
  background: rgba(255, 255, 255, .62);
  border: 2rpx solid var(--line);
}
.provider-row.on { border-color: var(--rust); background: rgba(169, 80, 47, .08); }
.provider-row:active { transform: scale(.985); }
.provider-main { flex: 1; min-width: 0; }
.provider-title-row { display: flex; align-items: center; gap: 10rpx; }
.provider-tag {
  font-size: max(20rpx, 11px);
  line-height: 1;
  padding: 4rpx 10rpx;
  border-radius: 6rpx;
  color: var(--rust);
  background: rgba(169, 80, 47, .12);
}
.provider-name { display: block; font-size: var(--fs-body); color: var(--ink); }
.provider-model {
  display: block;
  margin-top: 2rpx;
  font: 500 var(--fs-micro)/1.4 var(--mono);
  color: var(--faint);
}
.provider-site {
  flex: 0 0 auto;
  padding: 8rpx 18rpx;
  border-radius: var(--r-pill);
  border: 2rpx solid var(--line);
  font-size: var(--fs-micro);
  color: var(--muted);
}
.guide-foot {
  display: block;
  margin-top: 20rpx;
  font-size: var(--fs-micro);
  line-height: 1.6;
  color: var(--faint);
}
.guide-tip {
  display: block;
  margin-top: 18rpx;
  padding: 14rpx 18rpx;
  border-radius: var(--r-card);
  background: rgba(74, 124, 89, .10);
  font-size: var(--fs-micro);
  line-height: 1.55;
  color: #3f6b4c;
}

/* 云端 API Key（同一组内展开） */
.api-box {
  margin-top: 24rpx;
  padding-top: 24rpx;
  border-top: 2rpx solid var(--line);
}
/* 上下文长度三档 */
.ctx-box { margin-top: 16rpx; padding-top: 14rpx; border-top: 2rpx solid var(--line-soft); }
.ctx-opts { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10rpx; margin: 12rpx 0 10rpx; }
.ctx-opt {
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  min-height: 84rpx; padding: 10rpx 6rpx; box-sizing: border-box; text-align: center;
  border-radius: 18rpx; border: 2rpx solid var(--line); background: rgba(255,255,255,.55);
}
.ctx-opt.on { border-color: var(--rust); background: var(--rust-soft); }
.ctx-name { font: 600 max(24rpx, 12px)/1.2 var(--sans); color: var(--ink); }
.ctx-opt.on .ctx-name { color: var(--rust-deep); }
.ctx-sub { margin-top: 4rpx; font: 400 max(20rpx, 11px)/1.25 var(--mono); color: var(--faint); white-space: nowrap; }

.api-label {
  display: block;
  font: 600 var(--fs-micro)/1 var(--mono);
  letter-spacing: 3rpx;
  color: var(--rust);
  margin-bottom: 16rpx;
}
.input {
  width: 100%;
  box-sizing: border-box;
  height: 80rpx;
  padding: 0 24rpx;
  font-size: var(--fs-body);
  color: var(--ink);
  border-radius: var(--r-input);
  background: rgba(255, 255, 255, .66);
  border: 2rpx solid var(--line);
  box-shadow: inset 0 2rpx 0 rgba(255, 255, 255, .9);
}
/* 聚焦态：一眼看出「就填这里」（H5 的 uni-input 是外壳，真正聚焦的是里面的 input，用 :focus-within 才命中） */
.input:focus,
.input:focus-within {
  border-color: var(--rust);
  background: #fff;
  box-shadow: inset 0 2rpx 0 rgba(255, 255, 255, .9), 0 0 0 4rpx rgba(181, 100, 60, .14);
}
/* 从百科「去设置云端 AI」到达：输入框外扩两圈脉冲，随后自然消退 */
.input.arrive { border-color: var(--rust); animation: keyPulse 1.1s ease-out 2; }
@keyframes keyPulse {
  0% { box-shadow: 0 0 0 0 rgba(181, 100, 60, .5), inset 0 2rpx 0 rgba(255, 255, 255, .9); }
  100% { box-shadow: 0 0 0 18rpx rgba(181, 100, 60, 0), inset 0 2rpx 0 rgba(255, 255, 255, .9); }
}
.note {
  display: block;
  font-size: var(--fs-micro);
  line-height: 1.6;
  color: var(--muted);
  margin-top: 18rpx;
}

/* ---------- 云端连接状态条 ----------
   一个条子三种状态，颜色只用来报信，不用来装饰：
   灰=没测/不知道，琥珀=正在等，鼠尾草绿=通了，铁锈红=不通。 */
.conn {
  display: flex;
  align-items: center;
  gap: 16rpx;
  margin-top: 20rpx;
  padding: 18rpx 20rpx;
  border-radius: var(--r-card-in);
  border: 2rpx solid var(--line);
  background: rgba(255, 255, 255, .5);
  transition: border-color .2s ease, background .2s ease;
}
.conn-dot {
  flex: none;
  width: 14rpx;
  height: 14rpx;
  border-radius: 50%;
  background: var(--faint);
  box-shadow: 0 0 0 6rpx rgba(107, 99, 90, .10);
}
.conn-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6rpx; }
.conn-title { font: 600 var(--fs-micro)/1.3 var(--sans); color: var(--ink); }
.conn-sub { font: 500 var(--fs-micro)/1.4 var(--sans); color: var(--muted); word-break: break-all; }
.conn-act {
  flex: none;
  padding: 10rpx 6rpx;
  font: 600 var(--fs-micro)/1 var(--sans);
  color: var(--rust);
  letter-spacing: 1rpx;
}
.conn-act:active { opacity: .55; }

.conn.testing { border-color: rgba(176, 118, 31, .34); background: rgba(176, 118, 31, .07); }
.conn.testing .conn-dot { background: #b0761f; animation: connPulse 1.1s ease-in-out infinite; }
.conn.testing .conn-title { color: #7d5314; }
.conn.testing .conn-sub { color: #8a5c19; }

.conn.ok { border-color: rgba(74, 122, 79, .34); background: rgba(74, 122, 79, .07); }
.conn.ok .conn-dot { background: #4a7a4f; box-shadow: 0 0 0 6rpx rgba(74, 122, 79, .12); }
.conn.ok .conn-title { color: #3d6641; }
.conn.ok .conn-sub { color: #456b48; }

.conn.fail { border-color: rgba(169, 80, 47, .38); background: rgba(169, 80, 47, .07); }
.conn.fail .conn-dot { background: var(--rust); box-shadow: 0 0 0 6rpx rgba(169, 80, 47, .12); }
.conn.fail .conn-title { color: var(--rust-deep); }
.conn.fail .conn-sub { color: var(--rust-deep); }

@keyframes connPulse {
  0%, 100% { transform: scale(1); opacity: 1; }
  50% { transform: scale(1.55); opacity: .5; }
}

/* 通知与隐私 */
.set-row {
  display: flex;
  align-items: center;
  /* 小屏 / 200% 字号下右侧取值放不下时整行折到下一行，不压到左侧说明上 */
  flex-wrap: wrap;
  gap: 8rpx 20rpx;
  min-height: var(--tap-primary);
  padding: 16rpx 0;
  border-bottom: 2rpx solid var(--line);
}
.set-row:last-of-type { border-bottom: none; }
.set-row.tight { min-height: 0; padding: 20rpx 0 0; border-bottom: none; }
.set-info { flex: 1 1 200rpx; min-width: 0; display: flex; flex-direction: column; gap: 8rpx; padding-right: 14rpx; }
.set-name { display: block; min-width: 0; font: 600 var(--fs-body)/1.3 var(--serif); color: var(--ink); overflow-wrap: anywhere; word-break: break-word; }
.set-sub { display: block; min-width: 0; font: 500 var(--fs-micro)/1.4 var(--sans); color: var(--muted); overflow-wrap: anywhere; word-break: break-word; }
.set-row.danger .set-name { color: var(--rust); }
/* 15 处行尾箭头统一用 caret 色：和档案页、日程页的箭头同一个色，不再分两套 */
.row-arrow { flex: none; font: 600 var(--caret-size)/1 var(--sans); color: var(--caret); }
/* 行尾显示当前值（如「繁體中文」）：比纯箭头多一层信息，少一次点击。
   右侧值可收缩换行（上限 46%），保证左侧说明至少有地方折行说明，不会互相压字。 */
.row-value {
  flex: 0 1 auto;
  min-width: 0;
  max-width: 46%;
  margin-left: auto;
  margin-right: 4rpx;
  text-align: right;
  white-space: normal;
  overflow-wrap: anywhere;
  word-break: break-word;
  font: 500 max(24rpx, 11px)/1.3 var(--sans);
  color: var(--rust-deep);
}
.set-row.link:active { opacity: .7; }
.switch {
  flex: none;
  position: relative;
  width: 88rpx;
  height: 52rpx;
  border-radius: var(--r-pill);
  padding: 4rpx;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  background: rgba(33, 30, 26, .16);
  transition: background .25s ease;
}
/* 开关只有 45.8×27，热区上下补到 88rpx（45.8px）；同一条横排右侧只有它可点，不会误触 */
.switch::after { content: ''; position: absolute; left: 0; right: 0; top: -18rpx; bottom: -18rpx; }
.switch.on { justify-content: flex-end; background: var(--rust); }
.switch-dot {
  width: 44rpx;
  height: 44rpx;
  border-radius: 50%;
  background: var(--paper);
  box-shadow: 0 2rpx 8rpx rgba(33, 30, 26, .18);
}

/* 音色选择 */
.voice-block {
  padding: 20rpx 0 4rpx;
  border-bottom: 2rpx solid var(--line);
}
.voice-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 16rpx;
}
.voice-title { font: 600 var(--fs-body)/1.3 var(--serif); color: var(--ink); }
.voice-hint { font: 500 var(--fs-micro)/1.4 var(--sans); color: var(--muted); }
.voice-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 12rpx;
}
.voice-chip {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6rpx;
  min-height: 88rpx;
  padding: 8rpx 8rpx;
  border-radius: var(--r-pill);
  background: rgba(255, 255, 255, .62);
  border: 2rpx solid var(--line);
  transition: background .2s ease, border-color .2s ease;
}
.voice-chip:active { opacity: .72; }
.voice-chip.on {
  background: var(--ink);
  border-color: var(--ink);
}
.voice-chip.on .vc-name { color: var(--paper); }
.voice-chip.on .vc-sex { color: rgba(255, 255, 255, .6); border-color: rgba(255, 255, 255, .28); }
.vc-name { font: 600 var(--fs-micro)/1 var(--sans); color: var(--ink); }
.vc-sex {
  font: 500 max(18rpx, 11px)/1 var(--sans);
  color: var(--muted);
  padding: 3rpx 6rpx;
  border-radius: 6rpx;
  border: 2rpx solid var(--line);
}
.voice-desc {
  display: block;
  margin-top: 14rpx;
  font: 500 var(--fs-micro)/1.5 var(--sans);
  color: var(--muted);
}
.voice-warn {
  display: flex;
  align-items: center;
  min-height: 88rpx;
  margin-top: 4rpx;
  font: 500 var(--fs-micro)/1.5 var(--sans);
  color: var(--rust-deep);
}

/* 存储管理：占用可视化 */
.storage-stat {
  display: flex; align-items: center; justify-content: space-between;
  padding: 18rpx 0 24rpx;
}
.storage-stat > view { display: flex; flex-direction: column; gap: 8rpx; }
.storage-size { text-align: right; }
.storage-num { font: 600 44rpx/1 var(--serif); color: var(--rust-deep); }
.storage-unit { font: 400 max(22rpx, 11px)/1 var(--sans); color: var(--faint); }
.storage-note {
  padding: 16rpx 0 4rpx; font: 400 max(22rpx, 11px)/1.5 var(--sans); color: var(--faint);
}
/* 拍摄来源（85 号）：存储管理卡底部两行开关，上面一道细线把它和存储统计分开 */
.camset { margin-top: 10rpx; padding-top: 14rpx; border-top: 2rpx solid var(--line); }
.camset-title { display: block; padding: 4rpx 0 2rpx; font: 600 max(22rpx, 11px)/1.4 var(--mono); letter-spacing: 2rpx; color: var(--muted); }
.switch.dis { opacity: .38; }
.compliance-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: var(--tap-secondary);
  margin-top: 16rpx;
  padding-top: 16rpx;
  border-top: 2rpx solid var(--line);
  font: 500 var(--fs-caption)/1.4 var(--mono);
  letter-spacing: 1rpx;
  color: var(--muted);
}
.compliance-line:active { opacity: .7; }

/* ---------- 页面内玻璃弹层 ---------- */
/* 下滑关闭的拖拽把手：只这段接手势，避免和 sheet 内部滚动打架 */
.drag-handle { display: block; padding-top: 6rpx; }
.drag-handle::after {
  content: ''; display: block;
  width: 72rpx; height: 8rpx; border-radius: 4rpx;
  margin: 0 auto;
  background: rgba(33, 30, 26, .16);
}
.sheet { transition: transform .22s cubic-bezier(.22, 1, .36, 1); }
.sheet.dragging { transition: none; }
.sheet-mask {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  /* 原来是 100，低于 uni tabbar 的 998 —— 弹层会被底部导航栏盖住。
     与 gallery / profile 的 .sheet-mask 统一到 1000。 */
  z-index: 1000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 32rpx;
  background: rgba(33, 30, 26, .42);
}
.sheet {
  width: 100%;
  max-width: 620rpx;
  padding: 40rpx 32rpx 32rpx;
  border-radius: var(--r-card);
  /* backwards 而非 both：见 gallery.vue 同处说明，both 会锁死 transform 让手势失效 */
  animation: sheet-in .24s ease backwards;
}
.sheet-en {
  display: block;
  font: 600 var(--fs-micro)/1 var(--mono);
  letter-spacing: 4rpx;
  color: var(--rust);
}
.sheet-actions { flex-wrap: wrap; }
.sheet-actions { flex-wrap: wrap; }
.oem-state { display: block; font: 600 max(22rpx, 11px)/1.6 var(--mono); color: var(--rust-deep); margin: 4rpx 0 2rpx; }
.oem-state.on { color: var(--ink); }
.oem-tip { display: block; font: 400 max(20rpx, 11px)/1.6 var(--sans); color: var(--faint); margin: 2rpx 0 8rpx; }
.oem-brand { font: 600 max(24rpx, 11px)/1.6 var(--sans); color: var(--rust-deep); margin: 10rpx 0 14rpx; }
.oem-steps { display: flex; flex-direction: column; gap: 14rpx; margin: 6rpx 0 18rpx; }
.oem-step { display: flex; gap: 14rpx; align-items: flex-start; }
.oem-num {
  flex: none; width: 34rpx; height: 34rpx; border-radius: 50%;
  border: 2rpx solid var(--rust); color: var(--rust);
  font: 600 max(20rpx, 11px)/30rpx var(--mono); text-align: center; margin-top: 4rpx;
}
.oem-txt { flex: 1; font: 400 max(24rpx, 11px)/1.6 var(--sans); color: var(--ink); }
.sheet-title {
  display: block;
  font: 700 var(--fs-card)/1.2 var(--serif);
  letter-spacing: 4rpx;
  color: var(--ink);
  margin-top: 10rpx;
}
.sheet-body {
  display: block;
  font: 500 var(--fs-body)/1.7 var(--serif);
  color: var(--muted);
  margin-top: 20rpx;
}
/* 照片不进备份的提示：要看得见，但别抢正文 */
.sheet-note.warn {
  display: block;
  margin-top: 16rpx;
  padding: 14rpx 18rpx;
  border-radius: 10rpx;
  background: rgba(214,158,46,.12);
  color: #8A5E13;
  font: 500 max(21rpx, 11px)/1.6 var(--sans);
}
.sheet-lines { display: flex; flex-direction: column; gap: 12rpx; margin-top: 20rpx; }
.sheet-line { font: 500 var(--fs-caption)/1.6 var(--serif); color: var(--ink); }
.sheet-actions { display: flex; gap: 16rpx; margin-top: 32rpx; }
.sheet-btn {
  box-sizing: border-box;
  flex: 1;
  min-height: var(--tap-primary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-pill);
  font: 600 var(--fs-body)/1 var(--serif);
  letter-spacing: 2rpx;
}
.sheet-btn.ghost {
  color: var(--muted);
  background: rgba(255, 255, 255, .6);
  box-shadow: inset 0 0 0 2rpx var(--line);
}
.sheet-btn.primary { color: var(--paper); background: var(--rust); }
.sheet-btn:active { transform: scale(.97); }

/* ===== 群成员弹层 ===== */
/* 卸载前处理：三张卡片，危险项用锈红区分；脚注放"去卸载"，层级低于三个选项 */
.leave-opts { display: flex; flex-direction: column; gap: 14rpx; margin-top: 24rpx; }
.leave-opt {
  padding: 20rpx 22rpx; border-radius: 18rpx;
  border: 2rpx solid var(--line); background: rgba(255,255,255,.56);
}
.leave-opt:active { background: rgba(33,30,26,.04); }
.leave-head { display: flex; align-items: center; gap: 12rpx; }
.leave-name { font: 600 max(28rpx, 12px)/1.3 var(--serif); color: var(--ink); }
.leave-tag {
  font: 400 max(20rpx, 11px)/1 var(--sans); color: #35706a;
  background: rgba(126,200,184,.18); padding: 5rpx 12rpx; border-radius: 6rpx;
}
.leave-sub { display: block; margin-top: 8rpx; font: 400 max(23rpx, 11px)/1.55 var(--sans); color: var(--faint); }
.leave-opt.danger { border-color: rgba(176,74,42,.34); background: rgba(176,74,42,.05); }
.leave-opt.danger .leave-name { color: #b04a2a; }
.leave-foot {
  margin-top: 22rpx; text-align: center;
  font: 400 max(23rpx, 11px)/1.6 var(--sans); color: var(--faint); text-decoration: underline;
}

.pet-sheet { max-height: 76vh; }.pet-list { display: flex; flex-direction: column; gap: 10rpx; margin-top: 24rpx; }
.pet-item {
  display: flex; align-items: center; gap: 16rpx;
  min-height: 92rpx; padding: 14rpx 20rpx; border-radius: 18rpx;
  border: 2rpx solid var(--line); background: rgba(255,255,255,.56);
}
.pet-item.on { border-color: rgba(169,80,47,.45); background: rgba(169,80,47,.07); }
.pet-dot { width: 16rpx; height: 16rpx; border-radius: 50%; background: rgba(33,30,26,.22); flex: none; }
.pet-item.on .pet-dot { background: var(--rust); }
.pet-meta { flex: 1; display: flex; flex-direction: column; gap: 4rpx; }
.pet-name { font: 600 max(28rpx, 12px)/1.3 var(--serif); color: var(--ink); }
.pet-sub { font: 400 max(20rpx, 11px)/1.3 var(--sans); color: var(--faint); }
.pet-check { color: var(--rust); font-size: max(30rpx, 12px); }
.pet-go { color: var(--caret); font-size: 32rpx; }
.pet-empty { padding: 28rpx; text-align: center; font: 400 max(24rpx, 11px)/1.5 var(--sans); color: var(--faint); }
.pet-add-row { display: flex; gap: 12rpx; margin-top: 20rpx; }
.pet-input {
  box-sizing: border-box;
  flex: 1; min-height: 80rpx; padding: 0 20rpx; border-radius: 999rpx;
  border: 2rpx solid var(--line); background: rgba(255,255,255,.7);
  font: 400 max(26rpx, 11px)/1 var(--sans); color: var(--ink);
}
.pet-add-btn {
  padding: 0 30rpx; min-height: 80rpx; border-radius: 999rpx;
  display: inline-flex; align-items: center; justify-content: center;
  background: var(--rust); color: var(--paper); font: 600 max(26rpx, 11px)/1 var(--serif);
}
.pet-foot { margin-top: 18rpx; text-align: center; font: 400 max(22rpx, 11px)/1.4 var(--sans); color: var(--faint); }

/* ===== 端侧模型管理 ===== */
/* 页内 toast 默认是 absolute（挂在页面容器上），打开 .sheet-mask 后
   层级上下文不同，会被弹层压在下面——表现就是"点了没反应"。
   改成 fixed 直接挂视口，弹层开着也能看见。 */
.toast { position: fixed; }

.dl-bar { height: 10rpx; border-radius: 999rpx; background: rgba(33,30,26,.1); margin: 16rpx 0; overflow: hidden; }
.dl-fill { height: 100%; background: var(--rust); border-radius: 999rpx; transition: width .2s; }
.dev-actions { display: flex; gap: 12rpx; margin-top: 16rpx; }
.dev-btn {
  padding: 12rpx 28rpx; border-radius: 999rpx; background: var(--rust);
  color: var(--paper); font: 600 max(24rpx, 11px)/1 var(--serif);
}
.dev-btn.ghost { background: rgba(255,255,255,.6); color: var(--muted); border: 2rpx solid var(--line); }
.note.warn { color: var(--rust-deep); }

/* 反馈：底部人味出口。邮箱用等宽字体，像印在页脚的联系方式 */
.fb-lead { display: block; font: 500 var(--fs-caption)/1.7 var(--serif); color: var(--muted); }
.fb-mail {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16rpx;
  margin-top: 24rpx;
  padding: 22rpx 24rpx;
  border-radius: var(--r-card-in);
  border: 2rpx solid var(--line);
  background: linear-gradient(135deg, rgba(169, 80, 47, .10), rgba(255, 255, 255, .52));
  box-shadow: inset 0 2rpx 0 rgba(255, 255, 255, .9);
  transition: transform .2s ease;
}
.fb-mail:active { transform: scale(.985); }
.fb-mail-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 8rpx; }
.fb-mail-label { font: 600 var(--fs-micro)/1 var(--mono); letter-spacing: 3rpx; color: var(--rust); }
.fb-mail-addr {
  font: 600 var(--fs-body)/1.3 var(--mono);
  color: var(--ink);
  word-break: break-all;
}
.fb-mail-go { flex: none; font: 600 var(--fs-sub)/1 var(--sans); color: var(--rust); }
.fb-note { display: block; margin-top: 16rpx; font: 400 max(22rpx, 11px)/1.5 var(--sans); color: var(--faint); }

/* 反馈弹层里的邮箱条与输入框 */
.fb-mail-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16rpx;
  margin-top: 24rpx;
  padding: 18rpx 22rpx;
  border-radius: 16rpx;
  border: 2rpx dashed rgba(169, 80, 47, .38);
  background: rgba(255, 255, 255, .5);
}
.fb-copy {
  flex: none;
  min-height: 44px;
  display: inline-flex; align-items: center; justify-content: center;
  padding: 0 22rpx;
  border-radius: var(--r-pill);
  background: rgba(169, 80, 47, .12);
  font: 600 var(--fs-micro)/1 var(--serif);
  color: var(--rust-deep);
}
.fb-copy:active { opacity: .7; }
.fb-input {
  width: 100%;
  box-sizing: border-box;
  height: 200rpx;
  margin-top: 20rpx;
  padding: 20rpx 24rpx;
  border-radius: 18rpx;
  border: 2rpx solid var(--line);
  background: rgba(255, 255, 255, .74);
  font: 400 var(--fs-body)/1.6 var(--sans);
  color: var(--ink);
}

/* ---------- 备份卡 ---------- */
.bk-lead { display: block; font: 500 var(--fs-caption)/1.75 var(--serif); color: var(--muted); }
.bk-stat {
  display: flex;
  gap: 56rpx;
  margin: 22rpx 0 6rpx;
  padding: 20rpx 24rpx;
  border-radius: 18rpx;
  background: rgba(255, 255, 255, .52);
  border: 2rpx solid rgba(255, 255, 255, .78);
}
/* 小屏繁体实测：「還沒選位置，點一下選」和右列「11 項資料」重叠。
   两列是 flex 子项但没设 flex/min-width:0 —— 长文字按内容宽撑开、不收缩，
   直接压到隔壁列。等分并允许缩，文字才会在列内折行。 */
.bk-stat > view { flex: 1 1 0; min-width: 0; }
.bk-num { display: block; font: 600 max(30rpx, 12px)/1.2 var(--serif); color: var(--ink); overflow-wrap: anywhere; word-break: break-word; }
.bk-unit { display: block; margin-top: 8rpx; font: 400 max(22rpx, 11px)/1 var(--sans); color: var(--faint); letter-spacing: 1rpx; }
.bk-note { display: block; margin-top: 14rpx; font: 400 max(22rpx, 11px)/1.5 var(--sans); color: var(--faint); }
/* 状态区里的手动备份按钮：和换机卡里的「导出备份文件」同一动作，明牌摆出来 */
.bk-now-btn { margin-top: 8rpx; min-height: 44px; box-sizing: border-box; display: flex; align-items: center; justify-content: center; padding: 12rpx 12rpx; border-radius: 16rpx; border: 2rpx solid var(--line); background: rgba(255, 255, 255, .55); font: 500 max(24rpx, 12px)/1.35 var(--sans); color: var(--ink); text-align: center; }
.bk-now-btn:active { opacity: .78; }

/* 备份弹层：文本框要能装下一大段 JSON，但按钮必须留在屏幕内 */
/* 内容比屏高时（有 Key 多出一行开关 / 选了备份出现摘要卡 / 小屏矮屏）自己滚，不能把恢复按钮裁到屏外 */
.bk-sheet { max-height: 82vh; display: flex; flex-direction: column; overflow-y: auto; overscroll-behavior: contain; }
.bk-input {
  width: 100%;
  box-sizing: border-box;
  flex: 1 1 auto;
  min-height: 200rpx;
  margin-top: 18rpx;
  padding: 18rpx 22rpx;
  border-radius: 18rpx;
  border: 2rpx solid var(--line);
  background: rgba(255, 255, 255, .74);
  font: 400 max(24rpx, 11px)/1.5 var(--mono);
  color: var(--ink);
}
.bk-tip {
  display: block;
  margin-top: 14rpx;
  font: 500 max(24rpx, 11px)/1.5 var(--sans);
  color: #4a7a3d;
}
.bk-actions { display: flex; gap: 16rpx; margin-top: 16rpx; }
.bk-actions .sheet-btn { flex: 1; }
.bk-actions .sheet-btn + .sheet-btn { margin-left: 0; }
/* 三个按钮一行：间距收紧一点，中文两字也不至于挤成竖排 */
 .bk-actions-3 { gap: 12rpx; }
.bk-actions-3 .sheet-btn { padding-left: 8rpx; padding-right: 8rpx; font-size: var(--fs-caption); }
/* 已选备份摘要卡 */
.bk-prev { margin: 14rpx 0 0; padding: 16rpx 20rpx; border-radius: 16rpx; background: rgba(169, 80, 47, .06); border: 2rpx solid rgba(169, 80, 47, .18); display: flex; flex-direction: column; }
.bk-prev-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12rpx; }
.bk-prev-name { font: 600 var(--fs-caption)/1.4 var(--sans); color: var(--ink); word-break: break-all; }
.bk-prev-at { flex: none; font: 400 max(21rpx, 11px)/1.4 var(--sans); color: var(--muted); }
.bk-prev-sum { margin-top: 6rpx; font: 400 max(22rpx, 11.5px)/1.6 var(--sans); color: var(--ink); }
.bk-prev-ok { margin-top: 6rpx; font: 500 max(22rpx, 11.5px)/1.5 var(--sans); color: var(--rust-deep); }
.bk-prev-warn { margin-top: 6rpx; font: 400 max(22rpx, 11.5px)/1.5 var(--sans); color: var(--muted); }
.bk-hint { display: block; margin-top: 10rpx; font: 400 max(21rpx, 11px)/1.55 var(--sans); color: var(--muted); }
/* 导出「同时带上 API Key」开关：默认关，打开时说明变警示色 */
.bk-key-row { margin-top: 16rpx; padding: 14rpx 18rpx; border-radius: 16rpx; background: rgba(255, 255, 255, .55); border: 2rpx solid var(--line); display: flex; align-items: center; justify-content: space-between; gap: 20rpx; }
.bk-key-info { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.bk-key-t { font: 500 var(--fs-caption)/1.4 var(--sans); color: var(--ink); }
.bk-key-s { margin-top: 4rpx; font: 400 max(21rpx, 11px)/1.5 var(--sans); color: var(--muted); }
.bk-key-s.warn { color: var(--rust-deep); font-weight: 500; }
/* 数据备份卡：「换一台手机」主卡；用 flex order 让新手机（freshLocal）把它排到最上面，同一份 DOM 不写两遍 */
.bk-flex { display: flex; flex-direction: column; }
.bk-top { display: block; }
.bk-bottom { display: block; }
.bk-move { margin: 8rpx 0; padding: 22rpx 22rpx 20rpx; border-radius: 20rpx; background: rgba(255, 255, 255, .58); border: 2rpx solid var(--line); display: flex; flex-direction: column; }
.bk-move-head { display: flex; align-items: center; gap: 12rpx; }
.bk-move-en { font: 600 max(21rpx, 11px)/1 var(--mono); letter-spacing: 2rpx; color: var(--muted); }
.bk-move-new { font: 500 max(20rpx, 11px)/1 var(--sans); color: var(--rust-deep); padding: 4rpx 12rpx; border-radius: var(--r-pill); background: rgba(169, 80, 47, .10); }
.bk-move-title { margin-top: 10rpx; font: 600 max(34rpx, 17px)/1.35 var(--serif); color: var(--ink); }
.bk-move-primary { margin-top: 20rpx; min-height: 46px; box-sizing: border-box; display: flex; align-items: center; justify-content: center; padding: 16rpx 16rpx; border-radius: 18rpx; background: var(--ink); color: var(--paper); font: 500 max(30rpx, 14px)/1.3 var(--sans); text-align: center; }
.bk-move-primary:active { opacity: .86; }
.bk-move-sub { display: block; margin-top: 12rpx; text-align: center; font: 400 max(22rpx, 11px)/1.5 var(--sans); color: var(--muted); }
.bk-recv-link { margin-top: 2rpx; padding: 14rpx 8rpx; text-align: center; font: 500 max(23rpx, 12px)/1.4 var(--sans); color: var(--ink); text-decoration: underline; text-underline-offset: 4rpx; }
.bk-recv-link:active { opacity: .7; }
.bk-move-row { display: flex; gap: 14rpx; margin-top: 8rpx; }
.bk-move-btn { flex: 1; min-height: 44px; box-sizing: border-box; display: flex; align-items: center; justify-content: center; padding: 12rpx 8rpx; border-radius: 16rpx; border: 2rpx solid var(--line); background: rgba(255, 255, 255, .55); font: 500 max(24rpx, 12px)/1.3 var(--sans); color: var(--ink); text-align: center; }
.bk-move-btn:active { opacity: .78; }
.bk-move-note { display: block; margin-top: 14rpx; font: 400 max(21rpx, 11px)/1.55 var(--sans); color: var(--muted); }
.bk-more { margin: 0 0 6rpx; }
/* 换机 / 备份（顶部卡） */
.qbk { margin: 6rpx 0 18rpx; padding: 22rpx 24rpx; }
.qbk-head { display: flex; flex-direction: column; gap: 6rpx; }
.qbk-title { font: 600 15px/1.35 var(--serif); color: var(--ink); }
.qbk-sub { font: 400 max(22rpx, 11px)/1.5 var(--sans); color: var(--muted); }
.qbk-sub.warn { color: var(--rust-deep); }
.qbk-acts { display: flex; flex-wrap: wrap; gap: 12rpx; margin-top: 16rpx; }
.qbk-btn { flex: 1 1 auto; min-height: 76rpx; box-sizing: border-box; padding: 10rpx 14rpx; border-radius: var(--r-pill); display: flex; align-items: center; justify-content: center; text-align: center; background: rgba(169, 80, 47, .06); border: 2rpx solid rgba(169, 80, 47, .26); white-space: nowrap; }
.qbk-btn text { font: 600 max(24rpx, 12px)/1.25 var(--sans); color: var(--rust-deep); white-space: nowrap; }
.qbk-btn.primary { background: linear-gradient(180deg, #b45a37, var(--rust-deep)); border-color: transparent; }
.qbk-btn.primary text { color: var(--paper); }
.qbk-btn.dis { opacity: .5; }
.qbk-btn:active { opacity: .78; }
.qbk-note { display: block; margin-top: 10rpx; font: 400 max(21rpx, 11px)/1.5 var(--sans); color: var(--muted); }
/* 0 离线锁卡 */
.offline-card { margin: 0 0 18rpx; padding: 20rpx 24rpx; }
.offline-row { display: flex; align-items: center; gap: 16rpx; }
.offline-texts { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.offline-title { font: 600 15px/1.3 var(--serif); color: var(--ink); }
.offline-sub { margin-top: 4rpx; font: 400 max(22rpx, 11px)/1.45 var(--sans); color: var(--muted); }
.bk-manual-row { margin-top: 14rpx; display: flex; justify-content: flex-end; }
.bk-manual-link { font: 500 max(22rpx, 12px)/1.4 var(--sans); color: var(--rust-deep); text-decoration: underline; text-underline-offset: 3px; padding: 8rpx 4rpx; }
.bk-manual-link:active { opacity: .7; }
.bk-actions .sheet-btn.dis { opacity: .55; }
/* 恢复完成面板 */
.bk-done { padding: 26rpx 8rpx 8rpx; display: flex; flex-direction: column; align-items: center; }
.bk-done-ico { width: 84rpx; height: 84rpx; line-height: 84rpx; text-align: center; border-radius: 50%; background: var(--rust); color: var(--paper); font-size: 44rpx; font-weight: 700; }
.bk-done-t { margin-top: 18rpx; font: 600 var(--fs-title)/1.3 var(--serif); color: var(--ink); }
.bk-done-s { margin-top: 10rpx; text-align: center; font: 400 var(--fs-caption)/1.6 var(--sans); color: var(--muted); }
.bk-done-s.warn { color: var(--rust-deep); }
.bk-done-sum { margin: 18rpx 0 8rpx; text-align: center; font: 400 max(22rpx, 11.5px)/1.6 var(--sans); color: var(--faint); }
.bk-done .sheet-btn { margin-top: 18rpx; width: 100%; }

@keyframes sheet-in {
  from { opacity: 0; transform: translateY(32rpx) scale(.97); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}

/* ===== 陪伴：主动行为开关 ===== */
.presence-box {
  margin-top: 22rpx;
  padding: 26rpx 28rpx;
  border-radius: 20rpx;
  background: rgba(255, 255, 255, .55);
  border: 2rpx solid var(--line);
}
.presence-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20rpx;
}
.presence-title {
  display: block;
  font: 600 max(30rpx, 12px)/1.4 var(--sans);
  color: var(--ink);
}
.presence-sub {
  display: block;
  margin-top: 8rpx;
  font: 400 max(23rpx, 11px)/1.5 var(--sans);
  color: var(--muted);
}
.presence-levels {
  display: flex;
  flex-wrap: wrap;
  gap: 12rpx;
  margin-top: 22rpx;
}
.levels-cap {
  flex: 0 0 100%;
  font: 400 max(24rpx, 11px)/1.2 var(--sans);
  color: rgba(33, 30, 26, .5);
  margin-bottom: 2rpx;
}
.pl-item {
  flex: 1;
  padding: 16rpx 8rpx;
  border-radius: 14rpx;
  border: 2rpx solid var(--line);
  text-align: center;
}
.pl-item.on {
  border-color: var(--rust);
  background: rgba(181, 100, 60, .08);
}
.pl-name {
  display: block;
  font: 600 max(26rpx, 11px)/1.3 var(--sans);
  color: var(--ink);
}
.pl-item.on .pl-name { color: var(--rust); }
.pl-desc {
  display: block;
  margin-top: 4rpx;
  font: 400 max(20rpx, 11px)/1.4 var(--sans);
  color: var(--muted);
}

.relation-row {
  display: flex;
  align-items: baseline;
  gap: 14rpx;
  padding-bottom: 18rpx;
  margin-bottom: 18rpx;
  border-bottom: 2rpx solid var(--line);
}
.relation-day { font: 600 max(24rpx, 11px)/1.4 var(--sans); color: var(--rust); }
.relation-label { font: 700 max(28rpx, 12px)/1.4 var(--serif); color: var(--ink); }
.relation-hint { font: 400 max(22rpx, 11px)/1.4 var(--sans); color: var(--muted); }
.presence-texts { flex: 1; min-width: 0; }
.quiet-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20rpx;
  margin-top: 20rpx;
  padding-top: 18rpx;
  border-top: 2rpx solid var(--line);
}
.quiet-title { display: block; font: 500 max(26rpx, 11px)/1.4 var(--sans); color: var(--ink); }
.quiet-sub { display: block; margin-top: 4rpx; font: 400 max(21rpx, 11px)/1.5 var(--sans); color: var(--muted); }
.quiet-check {
  width: 44rpx; height: 44rpx; border-radius: 50%;
  border: 2rpx solid var(--line); display: flex; align-items: center; justify-content: center;
}
.quiet-check.on { border-color: var(--rust); }
.quiet-dot { width: 22rpx; height: 22rpx; border-radius: 50%; background: transparent; }
.quiet-check.on .quiet-dot { background: var(--rust); }
/* 系统通知心跳 */
.heart-box { margin-top: 22rpx; }
.heart-head { cursor: pointer; }
.heart-head .quiet-info { flex: 1; min-width: 0; }
.heart-pause-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20rpx;
  margin-top: 14rpx;
  padding-top: 16rpx;
  border-top: 2rpx solid var(--line);
}
.heart-pause-t { display: block; font: 600 max(25rpx, 11px)/1.5 var(--sans); color: var(--rust-deep); }
.heart-pause-row:active { opacity: .74; }
</style>