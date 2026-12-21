<template>
  <view class="page" :style="kbStyle" :class="{ 'kb-on': kbOpen }">
    <!-- 首启闸门：不先同意就不进入。盖在所有内容之上，且不参与后面的布局 -->
    <ConsentGate v-if="needConsent" @agree="onAgree" />
    <!-- P0-2：同意之后、进入聊天之前，30 秒认猫向导（只写本地；不想填可整步跳过） -->
    <PetWizard v-if="needWizard" :pet-id="wizardPetId" :initial-name="wizardPetName" @done="onWizardDone" />
    <!-- 自绘确认/输入框：替代 uni.showModal 的系统白底弹窗 -->
    <AppDialog ref="dlg" />
    <CamUnsavedDialog page="index" />
    <!-- 面对面传备份面板（新手机从旧手机接过来） -->
    <NearbySheet v-model:open="nearbyOpen" initial-role="recv" @fallback="onNearbyFallbackHome" />
    <!-- ============ ① 取景画面：铺满整屏，全程静止 ============
         这里是"全屏取景"，不是"屏幕中间开一个取景窗"。
         画面里不再放那只画的猫：它占掉近半屏、把气泡挤到下半区，
         界面看着很挤。现在画面上只剩窗光/植物这几层极淡的环境，
         聊天气泡直接浮在上面 —— 干净，且玻璃仍然有东西可透。
         拍照后的照片仍然显示在这里（那是用户自己拍的，不是装饰）。 -->
    <view class="cam">
      <view class="cam-plant"></view>

      <!-- 取景层：照片已移到最上层（见 .shot-layer），
           这一层留着给以后的取景元素用，不再放图 -->
      <view class="cam-stage"></view>

      <view class="cam-shade"></view>
    </view>

    <!-- ============ 页眉底衬 ============
         聊天流现在从屏幕最顶边往下滚（见 .chat-area 的负 margin）。
         这条米色底衬压在聊天流上面（低于猫名胶囊、高于气泡），
         滚上去的气泡从它下面滑过去就看不见了——切边因此永远发生在页眉里，
         而不是悬在屏幕中间一截空白上。 -->
    <view class="head-veil"></view>

    <!-- ============ 顶部：只留「谁在说话」 ============
         原来这里还有一行 SUBJECT · 猫名 的场记字幕，和胶囊说的是同一件事；
         也把「改名」这种半年一次的操作摆在页面最贵的位置。
         现在胶囊只显示名字（群聊时带一个 +N），点开才进改名/换猫/档案。 -->
    <view class="topbar">
      <view class="persona-pill" @tap="openPetSheet" role="button" :aria-label="$t('a11y.catPill', [groupCats.length > 1 ? $t('chat.groupChat') : petName])">
        <view class="live-dot" aria-hidden="true"></view>
        <!-- 群聊时不能写某一只的名字：5 只猫是轮值发言的，
             写「奶糖」而实际是汤圆在说话，用户会以为认错猫。 -->
        <text class="pp-name">{{ groupCats.length > 1 ? $t('chat.groupChat') : petName }}</text>
        <text v-if="groupCats.length > 1" class="pp-more">{{ groupCats.length }}{{ $t('chat.unitCats') }}</text>
      </view>
    </view>

    <!-- ============ 备份过期：一周只说一次 ============
         比的是"上次用户主动备份"的时间。自动备份每次聊天都在跑，拿它算永远算不出天数；
         而手机丢了、坏了、进水了，手机里那份自动备份也跟着一起没了，所以这条值得提一次。 -->
    <view v-if="backupNagDays > 0 && !kbTyping" class="bk-nag" @tap="openBackupCard" role="button">
      <text class="bk-nag-txt">{{ backupNagFirst ? $t('chatIn.bkNagFirst') : $t('chatIn.t101', [backupNagDays]) }}</text>
      <text class="bk-nag-go">{{$t('chat.t01')}}</text>
      <text class="bk-nag-x" @tap.stop="dismissBackupNag" role="button" :aria-label="$t('a11y.dismissNag')">✕</text>
    </view>

    <!-- P0-6：原来这里还有一条悬浮的「换了新手机？…」提示条，聊起来之后会压在第一条回复上面。
         空态里已经有同一个入口（.eh-xfer），这里不再重复、也不再遮挡消息。 -->

    <!-- ============ 首次启动提示：一句话，不再压一整张卡在猫身上 ============ -->
    <!-- 面板展开时让位：否则「＋」九宫格会把这两行提示压掉一半 -->
    <!-- 空态整组（说明 + 动作按钮）放进同一个流式容器，纵向排布：
         原来文字和按钮各自 absolute 锚在不同百分比上，小屏 / 200% 字号下
         文字一长就压到按钮上。文字层仍是 pointer-events:none，
         按钮是它的兄弟节点（不是子节点），触摸事件照常收到。 -->
    <view v-if="isEmpty && !kbTyping && !activePanel" class="empty-wrap">
      <view class="empty-hint">
        <text class="eh-line">{{$t('chat.t02')}}</text>
        <!-- P0-3：原来这里固定写着「它正在想怎么回你…」——没在回也一直挂着，像卡在加载；删掉 -->
        <text v-if="knownSummary" class="eh-known">{{ $t('wizard.known', [knownSummary]) }}</text>
        <text class="eh-promise">{{$t('chat.t28')}}</text>
        <text v-if="groupCats.length > 1" class="eh-group">{{ $t('chatIn.t102', [groupCats[0].name, groupCats.length - 1]) }}</text>
      </view>
      <!-- P0-3：原来的「先说一句」大按钮和下面的输入框是同一件事，去掉；专注输入框 + 示例即可 -->
      <!-- 空态给 4 条可点的领域示例：首句门槛高，光一个"先说一句"用户不知道能说什么 -->
      <view class="eh-egs">
        <text class="eh-egs-t">{{ $t('chat.egTitle') }}</text>
        <view class="eh-egs-row">
          <view v-for="(eg, i) in emptyExamples" :key="i" class="eh-eg" @tap="useEmptyExample(eg)" role="button"><text>{{ eg }}</text></view>
        </view>
      </view>
      <!-- 重装过的机器：系统不让 App 静默读回卸载前的数据，这里给一个一次点击的入口，
           省得用户翻到设置页最底下才知道能找回。
           注意它必须放在 .empty-hint 外面 —— 那个容器是 pointer-events:none 的纯文字层，
           里面的可点元素在 WebView 里收不到真实触摸。 -->
      <!-- 新手机（全新空数据）：直接开「面对面接收」；旧机传过来就是一步，不再藏在设置里 -->
      <view
        v-if="showTransferHint"
        class="eh-restore eh-xfer"
        @tap="openNearbyRecv"
        role="button"
      >
        <text class="eh-restore-txt">{{ $t('nb.homeHint') }}</text>
      </view>
      <view
        v-else-if="canRestoreFromPhone"
        class="eh-restore"
        @tap="restoreFromPhoneBackup"
      >
        <text class="eh-restore-txt">{{$t('chat.t05')}}</text>
      </view>
    </view>

    <!-- ============ ② 微信式聊天流：全屏可滚，猫作固定背景 ============
         T0：外面加一层 .chat-area，用 padding-top 把可视区推到舞台下缘。
         这样气泡根本进不了猫的区域，不需要再给气泡做渐隐或压脸淡化。 -->
    <view class="chat-area">
    <scroll-view
      scroll-y
      class="chat"
      aria-live="polite" aria-relevant="additions"
      :class="{ 'history-mode': historyMode }"
      :scroll-top="scrollTop"
      @scroll="onScroll"
    >
      <view class="chat-inner">
        <block v-for="m in messages" :key="m.id">
          <!-- 微信式时间分隔 -->
          <view v-if="m.type === 'divider'" class="divider hist-div"><text>{{ m.text }}</text></view>

          <!-- 猫：左 · 头像 + 气泡 -->
          <view
            v-else-if="m.type === 'cat'"
            class="row cat"
            :class="[{ 'hist-row': isHist(m) }, 'tone-' + (m.speakerTone || 0)]"
          >
            <view class="avatar">
              <image v-if="catAvatarOf(m)" class="avatar-img" :src="catAvatarOf(m)" mode="aspectFill" aria-hidden="true"></image>
              <image v-else class="avatar-art" src="/static/cat/calm.svg" mode="aspectFit" aria-hidden="true"></image>
            </view>
            <view
              class="bubble cat"
              :class="[bubbleClasses(m), { 'is-pressing': pressingId === m.id, 'just-updated': m.justUpdated }]"
              @tap="onBubbleTap(m)"
              @touchstart="onBubbleTouchStart(m, $event)"
              @touchmove="onBubbleTouchMove($event)"
              @touchend="onBubbleTouchEnd"
              @touchcancel="onBubbleTouchEnd"
            >
              <!-- 气泡只留三样：台词、波形（它在说话的视觉锚点）、时间+情绪。
                   删掉的两行：
                   - 「N · 专栏 / COLUMN 03」：期号是假的、永远 03/04 递增，读者把它当页码；
                   - 「● 它记得：金枪鱼罐头」：命中的记忆用户根本无从核对，只是噪音。 -->
              <text class="quote"><text v-for="(seg, si) in splitSegs(m.text)" :key="si" :class="{ 'q-act': seg.act }">{{ seg.text }}</text></text>
              <view class="wave" :class="{ playing: wavePlaying === m.id }" aria-hidden="true">
                <text class="wave-play"></text>
                <view v-for="n in 7" :key="n" class="wave-bar" :class="'w' + n"></view>
              </view>
              <view class="byline">
                <text class="byline-l">{{ m.speakerName || petName }} · {{ m.time }}</text>
                <!-- 降级可见：只有「模型失败被规则台词兜底」的气泡才标，普通预设/安全话术不标 -->
                <text v-if="m.degraded && !m.pending" class="byline-tag">{{ $t('chat.localTag') }}</text>
              </view>
              <!-- 医嘱引用：每次引用都带来源，不让模型自由发挥 -->
              <view v-if="m.fromCard" class="card-src"><text>{{$t('chat.t06')}}</text></view>
              <!-- 百科 2.0 直答：标来源，点回原词条核对（不做「AI 说啥你信啥」） -->
              <view v-if="m.wikiCite" class="memo-src" @tap.stop="openEntry(m.entryId)">
                <text>{{ m.wikiCite }}</text>
              </view>
              <!-- 百科待办到点：点这条回原词条核对依据 -->
              <view v-if="m.entryId" class="memo-src" @tap.stop="openEntry(m.entryId)">
                <text>{{$t('chat.t07')}}</text>
              </view>
              <!-- 误建待办可一键撤销（删提醒 + 取消系统闹钟） -->
              <view v-if="m.todoId" class="exp-hint" :class="{ undone: m.todoUndone }" @tap.stop="undoTodo(m)" role="button">
                <text class="exp-hint-t">{{ m.todoUndone ? $t('toast.t050') : $t('chat.todoUndo') }}</text>
              </view>
              <!-- 医嘱引导的次级出口：只记个喂药提醒（不记剂量、不入处方卡） -->
              <view v-if="m.rxAt && !m.rxReminded && !hasDrafted(m.id) && !rxDraftedFor(m)" class="exp-hint" @tap.stop="makeRxOnlyReminder(m)" role="button">
                <text class="exp-hint-t">{{ $t('chat.rxOnlyDo') }}</text>
              </view>
              <!-- 到点提醒：三个玻璃操作胶囊（好了 / 明天吧 / 知道了） -->
              <view v-if="m.actions" class="rem-actions">
                <view class="rem-pill" @tap.stop="onReminderAction(m, 'done')"><text>{{$t('chat.t08')}}</text></view>
                <view class="rem-pill" @tap.stop="onReminderAction(m, 'snooze')"><text>{{$t('chat.t09')}}</text></view>
                <view class="rem-pill" @tap.stop="onReminderAction(m, 'known')"><text>{{$t('chat.t10')}}</text></view>
              </view>
            </view>
          </view>

          <!-- 我：右 · 气泡 + 头像 -->
          <view v-else class="row me" :class="{ 'hist-row': isHist(m) }">
            <view class="stack">
              <view
                class="bubble me"
                :class="bubbleClasses(m)"
                @tap="onBubbleTap(m)"
              >
                <!-- 旧版本留下的语音条（「按住说话」已移除）没有音频，只如实标一下，不再画会动的波形骗人。 -->
                <text v-if="m.text">{{ m.text }}</text>
                <text v-else-if="m.voice" class="voice-note">{{ $t('chatIn.t103', [m.dur || 0]) }}</text>
              </view>
              <!-- B1 草稿卡：一句话 → 写好字段的卡 → 点「记下」才落库（可撤销）。
                   旧消息（内存里没有草稿）仍走原来的 💰 胶囊，不破坏历史。 -->
              <view v-for="d in draftsOfMsg(m.id)" :key="d.id" class="draft-card">
                <text class="draft-t">{{ draftTitle(d) }}</text>
                <!-- 多猫：卡上明确显示归属猫，可点一下重选（单猫保持原样不显示）；QA D1 -->
                <view v-if="groupCats.length > 1 && d.petId && draftPetName(d)" class="draft-target" @tap.stop="reopenDraftPet(d)" role="button">
                  <text class="draft-target-t">{{ $t('chat.draftTarget', [draftPetName(d)]) }}</text>
                  <text v-if="d.state !== 'saved'" class="draft-target-x">{{ $t('chat.draftSwitch') }}</text>
                </view>
                <!-- 多猫未点名/轮内无主题：不猜「它」是哪只，先在卡里选猫（选中后下方按钮才出现） -->
                <view v-if="!d.petId" class="draft-pick">
                  <text class="draft-pick-t">{{ $t('chat.draftPickPet') }}</text>
                  <view class="draft-pick-row">
                    <view v-for="c in groupCats" :key="c.id" class="draft-cat" @tap.stop="pickDraftPet(d, c.id)" role="button"><text>{{ c.name }}</text></view>
                  </view>
                  <view class="draft-acts">
                    <view class="draft-btn ghost" @tap.stop="skipDraft(d)" role="button"><text>{{ $t('chat.draftSkip') }}</text></view>
                  </view>
                </view>
                <view v-else class="draft-acts">
                  <template v-if="d.state !== 'saved'">
                    <view class="draft-btn primary" @tap.stop="confirmDraft(d)" role="button"><text>{{ $t('chat.draftSave') }}</text></view>
                    <view v-if="d.kind === 'expense' || d.kind === 'health'" class="draft-btn" @tap.stop="editDraft(d)" role="button"><text>{{ $t('chat.draftEdit') }}</text></view>
                    <view class="draft-btn ghost" @tap.stop="skipDraft(d)" role="button"><text>{{ $t('chat.draftSkip') }}</text></view>
                  </template>
                  <template v-else>
                    <text class="draft-saved">{{ $t('chat.draftSaved') }}</text>
                    <view v-if="d.kind !== 'facts' || (d.savedFactIds && d.savedFactIds.length)" class="draft-btn ghost" @tap.stop="undoDraft(d)" role="button"><text>{{ $t('chat.draftUndo') }}</text></view>
                  </template>
                </view>
              </view>
              <!-- 旧入口：这句话带了金额（有"元/块/¥"）且没有为新消息出过草稿 → 直达记账页预填 -->
              <view
                v-if="!hasDrafted(m.id) && suggestOf(m)" class="exp-hint"
                @tap="useExpenseHint(m)" role="button"
                :aria-label="$t('expense.title') + ' ' + suggestText(m)"
              >
                <text class="exp-hint-t">💰 {{ $t('expense.title') }} {{ suggestText(m) }}</text>
              </view>
              <text class="meta">{{ m.voice ? $t('chatIn.t01') : '' }}{{ m.voice ? ' · ' : '' }}{{ m.time }}</text>
            </view>
            <view class="avatar me-avatar"><text>{{$t('chat.t11')}}</text></view>
          </view>
        </block>

        <!-- 它在想：随聊天流底部出现，回复气泡一出即消失 -->
        <view v-if="thinking" class="think glass" :class="{ wake: firstWake }">
          <view class="dots" aria-hidden="true">
            <view v-for="n in 3" :key="n" class="dot" :class="'d' + n"></view>
          </view>
          <view class="think-txt" role="status" aria-live="polite">
            <text>{{ firstWake ? $t('chatIn.t02') : $t('chatIn.t03') }}</text>
            <text v-if="firstWake" class="think-sub">{{ $t('chatIn.t104', [waitSeconds]) }}</text>
          </view>
          <view v-if="firstWake" class="wake-bar"><view class="wake-fill"></view></view>
          <!-- 生成中可停止：不等 15/20 秒超时（UX 评审阻断项） -->
          <view class="think-stop" @tap.stop="stopGenerate" role="button" :aria-label="$t('chat.stop')"><text>{{ $t('chat.stop') }}</text></view>
        </view>

        <!-- 群聊接话结束：明确告诉用户这一轮说完了，别干等下一只 -->
        <view v-if="roundDone && !thinking" class="round-done" role="status" aria-live="polite">
          <text>{{$t('chat.t12')}}</text>
        </view>
        <!-- 用户点了停止：留一行痕，不是一直在「想」 -->
        <view v-if="stoppedNote && !thinking" class="round-done" role="status" aria-live="polite">
          <text>{{ $t('chat.stopped') }}</text>
        </view>

        <!-- 召唤反馈：贴在回复气泡下方的一行，8 秒后消失 -->
        <view v-if="feedbackOn" class="meofb glass on">
          <text class="meofb-q">{{ feedbackReason }}</text>
          <view class="meofb-acts">
            <view class="meofb-yes" @tap="onFeedback(true)"><text>{{$t('chat.t13')}}</text></view>
            <view class="meofb-no" @tap="onFeedback(false)"><text>{{$t('chat.t14')}}</text></view>
          </view>
        </view>
        <!-- 滚动锚点：贴底用 scroll-into-view，不用 scroll-top。
             scroll-top 会被内部 clamp（加到 10000 之后再加就"没变化"，不再触发），
             结果是停在中间、最后一条气泡被输入条切一半。 -->
        <view id="chat-end" class="chat-end"></view>
      </view>
    </scroll-view>
    </view>

    <!-- 换人格的入口已挪到「设置」页里的一行，不再用盖在猫头上的透明热区（会误触） -->

    <!-- 上翻历史提示 / 回到最新（仅在历史模式出现） -->
    <view class="hismode glass" :class="{ on: historyMode }" aria-live="polite"><text>{{$t('chat.t15')}}</text></view>
    <view class="jump glass" :class="{ on: historyMode }" @tap="scrollToBottom"><text>{{$t('chat.t16')}}</text></view>

    <!-- B1 跟进闭环：昨天说过症状，今天在这里问一句。不写进消息流、不占提醒/主动配额 -->
    <view v-if="followUp && !kbOpen && !needConsent && !needWizard" class="follow-card">
      <view v-if="followUpWorse" class="follow-head">
        <text class="follow-t">{{ $t('chat.followWorseTip') }}</text>
        <text class="follow-x" @tap.stop="dismissFollowWorse" role="button" :aria-label="$t('chat.followKnow')">✓</text>
      </view>
      <template v-else>
        <view class="follow-head">
          <text class="follow-t">{{ $t('chat.followQ', [followDayWord(followUp.at), symptomShort(followUp.symptom)]) }}</text>
          <text class="follow-x" @tap.stop="closeFollowUp" role="button" :aria-label="$t('chat.followClose')">✕</text>
        </view>
        <view class="follow-acts">
          <view class="f-btn" @tap.stop="answerFollowUp('better')" role="button"><text>{{ $t('chat.followBetter') }}</text></view>
          <view class="f-btn" @tap.stop="answerFollowUp('same')" role="button"><text>{{ $t('chat.followSame') }}</text></view>
          <view class="f-btn warn" @tap.stop="answerFollowUp('worse')" role="button"><text>{{ $t('chat.followWorse') }}</text></view>
        </view>
      </template>
    </view>

    <!-- ============ 输入区（「按住说话」已整体移除：系统识别在华为/国产安卓上只有空壳，统一走打字） ============ -->
    <view class="composer">
      <!-- 状态镜（B2）：精力 / 肚子（有喂食记录才显示）/ 心情 + 一句为什么。只读真实数据，点进它的日记。
           放在输入区上方（composer 自带 relative z14，不会被 .cam 装饰层盖住）；键盘弹起 / 跟进卡在场时让位 -->
      <view v-if="mirror && !kbOpen && !followUp" class="mirror-row" @tap="goDiary" role="button" :aria-label="$t('mirror.cardTitle') + ' ' + mirrorFullText">
        <view class="mirror-line">
          <text class="ml-k">{{ $t('mirror.energy') }}</text><text class="ml-v">{{ mirrorEnergyText(mirror) }}</text>
          <template v-if="mirror.hunger !== 'none'">
            <text class="ml-sep">·</text><text class="ml-k">{{ $t('mirror.hungry') }}</text><text class="ml-v">{{ mirrorHungerText(mirror) }}</text>
          </template>
          <template v-if="mirror.mood !== 'none'">
            <text class="ml-sep">·</text><text class="ml-k">{{ $t('mirror.mood') }}</text><text class="ml-v">{{ mirrorMoodText(mirror) }}</text>
          </template>
          <text class="ml-why">— {{ mirrorWhyText(mirror) }}</text>
          <text class="ml-go">{{ $t('mirror.diaryLink') }} ›</text>
        </view>
      </view>
      <!-- 记喂食：唯一写真实喂食时间的入口；有记录后猫的「饿」才跟真实数据走，没记录不显示饿 -->
      <view v-if="!kbOpen" class="fed-row">
        <view class="fed-chip" @tap="onFeedTap" role="button" :aria-label="$t('chat.feedA11y')">
          <text class="fed-ic" aria-hidden="true">🍚</text>
          <text class="fed-t">{{ fedChipText }}</text>
        </view>
      </view>
      <view class="inputrow">
        <view class="field-wrap">
          <input
            v-model="inputText"
            class="field"
            :placeholder="groupCats.length > 1 ? $t('chat.phGroup') : $t('chat.phSingle')"
            confirm-type="send"
            :maxlength="200"
            cursor-spacing="24"
            :focus="inputFocus"
            @focus="onFieldFocus"
            @blur="onFieldBlur"
            @confirm="sendText"
          />
        </view>
        <!-- 有文字时「发送」独占最右，相机与＋让位。
             原来发送按钮内嵌在输入框里、常驻半透明、只有箭头：
             看起来像输入框的一部分，且被 📷/＋ 挤在中间，拇指够不到。
             现在发送在最右——那是右手拇指最省力的位置。 -->
        <!-- 键盘开着时第一次点发送：只触发 input blur → 键盘收起 → 输入条整体下移，
             手指抬起时已经不在按钮上了，tap 永远不触发（真机实测 major）。
             在 touchstart 里 prevent 掉默认动作（不让 input 先失焦/版面上移）并直接发送。 -->
        <view v-if="hasText" class="send-btn" @touchstart.stop.prevent="sendText" @touchend.stop.prevent="sendText" @tap="sendText"><text>{{$t('chat.t17')}}</text></view>
        <block v-else>
          <!-- 召唤已收进 ＋ 面板：一排 5 个圆钮会把输入框压到 94px，placeholder 都显示不全 -->
          <!-- P1-3：拍主子 1 击可达，96rpx 热区；85 号起支持轻点拍照 / 长按录像 -->
          <view class="iconbtn" @touchstart="onCamPressStart" @touchmove="onCamPressMove" @touchend="onCamPressEnd" @touchcancel="onCamPressEnd" @tap="onCamTap" role="button" :aria-label="$t('a11y.photoTake')"><text aria-hidden="true">📷</text></view>
          <view class="iconbtn" :class="{ hot: activePanel === 'tools', spin: activePanel === 'tools' }" @tap="togglePanel('tools')" role="button" :aria-label="$t('a11y.moreTools')" :aria-expanded="activePanel === 'tools'"><text aria-hidden="true">＋</text></view>
        </block>
      </view>

      <!-- ＋号面板：6 个工具，横向滚动（窄屏放不下 6 个时滑动查看） -->
      <view v-if="activePanel === 'tools'" class="panel">
        <view class="tools-grid">
          <view
            v-for="t in tools" :key="t.key"
            class="tool" :class="{ sep: t.sep }"
            @tap="onTool(t.key)" role="button" :aria-label="$t(t.lk)"
          >
            <view class="tool-i"><text>{{ t.icon }}</text></view>
            <text class="tool-s">{{ $t(t.lk) }}</text>
          </view>
        </view>
        <!-- 「清空这段对话」已移到猫名胶囊的 ⋯ 菜单里：
             它是没有防护的破坏性操作，原来就贴在输入框正下方，
             误触一次整段对话就没了。现在和改名 / 删猫放在一起。 -->
      </view>
    </view>

    <!-- 刚拍下的那张：浮在最上层，点一下收起。
         前置自拍是为了人猫同框，拍完得让人先看清这张。 -->
    <view v-if="shotPhoto" class="shot-layer" @tap="closeShot">
      <image class="shot-img" :src="shotPhoto" mode="aspectFill" role="button" :aria-label="$t('a11y.photoThumb')"></image>
      <text class="shot-tip">{{$t('chat.t19')}}</text>
    </view>

    <!-- 浮层提示 -->
    <view class="phase" :class="{ on: !!phaseText }" role="status" aria-live="polite"><text>{{ phaseText }}</text></view>
    <view class="toast" :class="{ on: !!toastText }" role="status" aria-live="polite"><text>{{ toastText }}</text></view>

    <!-- 气泡长按：玻璃操作菜单（点空白关闭） -->
    <view v-if="menuBubble" class="menu-mask" @tap="onMaskTap" role="dialog" aria-modal="true">
      <view
        class="bubble-menu glass"
        :style="{ left: menuPos.left + 'px', top: menuPos.top + 'px' }"
        @tap.stop
      >
        <view class="bm-item" @tap="copyQuote"><text>{{$t('chat.t20')}}</text></view>
        <!-- 回复质量反馈（只对本机可见，落本地）：补上 AI 对话的赞/踩入口 -->
        <view class="bm-item" @tap="rateBubble(true)"><text>👍 {{ $t('chat.fbGood') }}</text></view>
        <view class="bm-item" @tap="rateBubble(false)"><text>👎 {{ $t('chat.fbBad') }}</text></view>
        <!-- 显式关闭键：原来只能点空白退出 -->
        <view class="bm-item bm-cancel" @tap="closeMenu"><text>{{ $t('common.cancel') }}</text></view>
      </view>
    </view>

    <!-- 猫名胶囊点开：改名 / 档案 / 换猫。
         原来点一下直接弹输入框，误触就打断对话；现在先给一层选择。 -->
    <view v-if="petSheet" class="ps-mask" @tap="petSheet = false" role="dialog" aria-modal="true">
      <view class="ps-card glass" :class="{ dragging: psDragging }" :style="psStyle" @tap.stop>
        <view
          class="ps-drag"
          @touchstart="onPsDragStart" @touchmove.stop="onPsDragMove"
          @touchend="onPsDragEnd" @touchcancel="onPsDragEnd"
        >
          <view class="grab" aria-hidden="true"></view>
        </view>
        <view class="ps-head">
          <text class="ps-name">{{ petName }}</text>
          <text class="ps-sub">{{ groupCats.length > 1 ? $t('chatIn.t06') + groupCats.length + $t('chatIn.t07') : $t('chatIn.t08') }}</text>
        </view>
        <view class="ps-item" @tap="sheetRename"><text>{{$t('chat.t23')}}</text></view>
        <view class="ps-item" @tap="sheetProfile"><text>{{$t('chat.t24')}}</text></view>
        <view class="ps-item" @tap="sheetSwitch"><text>{{$t('chat.t25')}}</text></view>
        <view class="ps-item danger" @tap="sheetClearChat"><text>{{$t('chat.t18')}}</text></view>
        <view class="ps-cancel" @tap="petSheet = false"><text>{{$t('chat.t26')}}</text></view>
      </view>
    </view>

    <!-- 换一只说话：直接列家里的猫，点一只就切过去。
         原来 sheetSwitch 跳到设置页（停在备份/反馈中间），根本没有猫选择器（实测 major）。 -->
    <view v-if="switchSheet" class="ps-mask" @tap="switchSheet = false" role="dialog" aria-modal="true">
      <view class="ps-card glass" @tap.stop>
        <view class="ps-head">
          <text class="ps-name">{{ $t('chat.t25') }}</text>
          <text class="ps-sub">{{ $t('chat.t27') }}</text>
        </view>
        <view
          v-for="p in switchPets"
          :key="p.id"
          class="ps-item"
          @tap="doSwitchPet(p.id)"
        ><text>{{ p.id === activePetId() ? '✓ ' + p.name : p.name }}</text></view>
        <view class="ps-cancel" @tap="switchSheet = false"><text>{{ $t('chat.t26') }}</text></view>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { applyChrome, currentLocale, say, t } from '../../locale'
import { guessExpense, guessExpenseLoose, formatMoney, addExpense, removeExpense, type ExpenseCat } from '../../services/expense'
import { useToast } from '../../composables/useToast'
import { useBubbleMenu } from '../../composables/useBubbleMenu'
import { useCamera } from '../../composables/useCamera'
import type { Msg } from '../../types/chat'
import { ref, computed, watch, nextTick, getCurrentInstance, onMounted, onUnmounted } from 'vue'
import { onLoad, onReady, onShow, onHide } from '@dcloudio/uni-app'
import { loadPersonaId, type HiddenPersonaId } from '../../domain/persona'
import { isVoiceOn, speakOnDemand, stopSpeak } from '../../services/voice'
import { unlockAudio } from '../../services/tts'
import {
  prepareBundledModel, hasNativeRuntime, findInstalledModel, isDeviceWoken, BUNDLED_MODEL_FLAG
} from '../../services/device-llm'
import {
  captureSelfie, captureVideo, isPickCancel, addMoment, takeLateCamResult,
  checkCamRecoverOnce, markCamLpUsed
} from '../../services/moments'
import { extractTodoByRules, matchChineseColloquial, looksLikeHealthReport } from '../../services/todo-engine'
import {
  loadReminders, saveReminders, scheduleReminder, cancelReminder, formatAt, consumePendingReminderId,
  isExpiredReminder, syncNative,
  type Reminder
} from '../../services/reminder-scheduler'
import {
  readPresence, planProactive, PROACTIVE, SLEEP_HABIT, readPresenceCfg, LEVEL_LIMIT,
  daysSinceFirstDay, type ProactiveKind
} from '../../services/presence'
import { PROACTIVE_HANT } from '../../services/presence-proactive.hant'
import { readLastFedAt, logFeeding, lastFeedClock } from '../../services/feeding'
import { isLocalQuery, answerLocalQuery } from '../../services/local-query'
import {
  observe, impressionBrief, isSulking, isOvertimeHabit, isLateNight,
  readImpression as readImpressionRaw
} from '../../services/impression'
import {
  activePetId, setActivePet, listPets, PET_PERSONAS, renamePet as renamePetInStore,
  rawGet as readStore, rawSet as writeStore,
  type Pet, type PetPersonaId
} from '../../services/store'
import {
  nativeReady, pickFromPhone, restoreFromText, readMainPackage, readDownloadPackage, hydrateMedia, pruneRestoredMedia,
  backupNag, markNagShown, isFreshLocal
} from '../../services/backup'
import { nearbyAvailable } from '../../services/nearby'
import {
  searchMemories, searchOwnerMemories, readOwnerMemories, housematesOf, learnFromText,
  extractFacts, probePreference, readMemories, isLegacyPet,
  rememberWatching, resolveWatching, detectPetInText, petNameOf,
  writeMemories, normalizeFact, learnFacts, removeMemories
} from '../../services/cat-memory'
import { resolveSubject } from '../../services/subject-resolve'
import { readStatusMirror, mirrorWhyText, mirrorEnergyText, mirrorMoodText, mirrorHungerText } from '../../services/status-mirror-live'
import { refreshDiary } from '../../services/cat-diary'
import { watchingText, mateWatchingText } from '../../services/watching-language'
import { isHealthTopic, healthAnswerText } from '../../services/health-language'
import { healthBriefForCat, listEvents, addEvent, removeEvent, type SymptomKind } from '../../services/health-event'
import { draftHealthOf } from '../../services/draft-rules'
import {
  detectIntent, fallbackLine, pickLine, PREF_ANSWER, fillPref, KEEP_ACK, KNOWN_ACK, softenLine
} from '../../domain/lines'
import { ACKOf, ECHOOf, TopicWordsOf } from '../../domain/lines-i18n'
import {
  detectScene, groupLine, pickChimer, pickMediator, pickRival, planFollowUps,
  type Scene, type SceneInfo
} from '../../domain/group-dynamics'
import { readAvatar, type AvatarMeta } from '../../services/avatar'
import { pickQuirk, quirksOf, quirkByTopic, quirkTpls, quirkReplys } from '../../services/quirks'
// 首启同意闸门：未同意前挡住整个界面，也不做任何写数据的初始化
import ConsentGate from '../../components/consent-gate/consent-gate.vue'
// P0-2：首启认猫向导（名字/性别/年龄/品种/绝育，只写本地）
import PetWizard from '../../components/pet-wizard/pet-wizard.vue'
// 自绘确认框：系统 showModal 的白底 + 系统蓝按钮和这套米纸界面不搭
import AppDialog from '../../components/app-dialog/app-dialog.vue'
import CamUnsavedDialog from '../../components/cam-unsaved-dialog/cam-unsaved-dialog.vue'
// 面对面传备份（新手机首页提示点进来 → 接收态）
import NearbySheet from '../../components/nearby-sheet/nearby-sheet.vue'
// 只读判定：查今天有没有该喂没喂的药。写入口（打卡）仍在医嘱卡片里，聊天页不碰处方数据
import { dueDose } from '../../services/prescription'
import { generate, loadEngine, cancelGenerate } from '../../services/ai-engine'
import {
  REPLY_TARGET_MIN, REPLY_TARGET_MAX, REPLY_LONG_MAX, REPLY_MAX_TOKENS, REPLY_HARD_CHARS, REPLY_MAX_PARAS,
  getContextLimits, estimateTokens
} from '../../services/chat-limits'
import { buildCloudSystemPrompt, detectOwnerMood, personaBrief } from '../../domain/persona-brief'
import { generateOnDevice } from '../../services/device-llm'

/**
 * 本轮主人情绪：在 triggerReply 开头判定一次，主回复和所有群聊接话共用。
 * 不能放在 generateLineWithAI 里按 promptText 判——接话时传的是"上一只猫的话"，
 * 判不出主人情绪，就出现"主人倾诉被骂，第一只猫共情了、第二只猫还在毒舌"。
 */
let turnOwnerMood: 'down' | 'tired' | null = null
import { classifyRxIntent, answerFromCard } from '../../services/rx-intent'
import {
  loadCatProfile, loadCatProfileOf, selectMeow, recordFeedback, ageBriefOf, ageShortOf, identityBriefOf,
  saveCatProfile, type MeowChoice
} from '../../services/meow-selector'


/* ===== 视觉红线：方案 B 配色 / 字体，一个色都不改（见 style 变量） ===== */

/* ===== 聊天历史：与 cat_*_v1 同一套本地 key；没有任何历史 = 首次启动空状态 ===== */
const CHAT_KEY = 'cat_chat_v1'
/** 剥除模型可能泄漏的内部标记（|USED:m001 / USED:{memory_id}），保留其余格式与引号 */
function stripInternalMarks(s: string): string {
  return s
    .replace(/\s*[|｜]?\s*USED\s*[:：]\s*\{?\s*[A-Za-z0-9_-]*\s*\}?/gi, '')
    .replace(/\s+(?=[」』"'“”])/g, '')
    .replace(/[|｜\s]+$/, '')
    .trim()
}

function loadHistory(): Msg[] {
  try {
    const store = (globalThis as any).localStorage
    const raw = store && store.getItem(CHAT_KEY)
    if (!raw) return []
    const arr = JSON.parse(raw)
    if (!Array.isArray(arr)) return []
    // 洗掉旧历史里已落库的内部标记（如「… |USED:{memory_id}」），避免旧气泡继续露馅
    return (arr as Msg[]).map(m => {
      if (m && typeof m.text === 'string' && /USED|memory_id/i.test(m.text)) {
        return { ...m, text: stripInternalMarks(m.text) }
      }
      return m
    })
  } catch { return [] }
}
/** 本地最多保留的聊天条数：防止长期聊天把 localStorage 5–10MB 配额撑爆（超出丢最旧） */
const MAX_STORED_MSGS = 2000
function saveHistory(list: Msg[]) {
  try {
    const store = (globalThis as any).localStorage
    if (store) {
      const arr = list.length > MAX_STORED_MSGS ? list.slice(-MAX_STORED_MSGS) : list
      store.setItem(CHAT_KEY, JSON.stringify(arr))
    }
  } catch { /* 隐私模式忽略 */ }
}

/* ＋号只放真正会做事的三项（1 行 3 列）。
   「清空对话」是破坏性操作，从九宫格里挪出来，单独一行压低对比（见 .panel-danger）。
   「换只猫说」替代它：多猫家庭真会用，且不毁数据。 */
/** 从对话页跳到档案页账单段的一次性标记 */
const EXPENSE_GOTO_KEY = 'cat_goto_expense_v1'

/* 对话里识别金额 → 建议记账（**只建议，不自动入账**）
 *
 * 为什么只建议：自动入账一旦金额或分类识别错，用户要回头改，
 * 比手动记一次还麻烦。控制权必须在用户手上。
 * 为什么不做成全屏弹窗：用户正聊着，被问"要记一笔吗"很打断。
 * 挂在气泡下方的小胶囊，不遮挡、不打断，点一下直达预填好的记账页。 */
const hintCache = new Map<string, { cents: number; cat: ExpenseCat } | null>()
function suggestOf(m: Msg): { cents: number; cat: ExpenseCat } | null {
  if (hintCache.has(m.id)) return hintCache.get(m.id)!
  // 只对"我"说的话识别：猫的话里出现金额是台词，不是消费
  const r = m.type === 'cat' ? null : guessExpense(m.text || '')
  hintCache.set(m.id, r)
  return r
}
function suggestText(m: Msg): string {
  const s = suggestOf(m)
  return s ? formatMoney(s.cents) : ''
}
function useExpenseHint(m: Msg) {
  const s = suggestOf(m)
  if (!s) return
  try {
    uni.setStorageSync('cat_expense_prefill_v1', JSON.stringify(s))
    uni.setStorageSync(EXPENSE_GOTO_KEY, '1')
  } catch { /* 忽略 */ }
  uni.switchTab({ url: '/pages/profile/profile' })
}

/* ===== B1 草稿卡：一句话 → 写好字段的卡 → 点「记下」才落库（可撤销） ===== */
type DraftFact = { text: string; kind: string; explicit?: boolean }
type Draft = {
  id: string
  msgId: number
  kind: 'expense' | 'health' | 'rx' | 'facts'
  /** 空串 = 待选猫（多猫未点名）：卡里先让用户点一只，点「记下」前必须有归属 */
  petId: string
  at: number
  state: 'open' | 'busy' | 'saved' | 'skip'
  cents?: number
  cat?: ExpenseCat
  symptom?: SymptomKind
  savedId?: string
  /** 医嘱草稿卡：解析到的提醒时间（只记提醒，不记剂量、不挂 rxId） */
  rxAt?: number
  rxTimeText?: string
  savedReminderId?: string
  /** 记忆草稿卡：待入库的事实（多猫待选/或用户主动记） */
  facts?: DraftFact[]
  savedFactIds?: string[]
  raw: string
}
const drafts = ref<Draft[]>([])

/* ===== B1 指代与澄清：多猫家庭不猜「它」是哪只；轮内主题继承只认上一句点名/选卡 ===== */
const topicPetId = ref('')
const topicTurn = ref(-99)
const userTurn = ref(0)
function setTopic(petId: string): void {
  if (!petId) return
  topicPetId.value = petId
  topicTurn.value = userTurn.value
}
function resetTopic(): void {
  topicPetId.value = ''
  topicTurn.value = -99
}
function subjectOf(text: string, recordLike = true) {
  return resolveSubject(text, {
    pets: groupCats.value.map(c => ({ id: c.id, name: c.name })),
    activeId: activePetId() || '',
    focusPetId: topicPetId.value,
    focusTurn: topicTurn.value,
    turn: userTurn.value,
    recordLike
  })
}
const draftedIds = ref<number[]>([])
const EXP_CAT_KEY: Record<ExpenseCat, string> = {
  food: 'expense.catFood', medical: 'expense.catMedical', supply: 'expense.catSupply',
  vaccine: 'expense.catVaccine', grooming: 'expense.catGrooming', other: 'expense.catOther'
}
const SYM_LABEL_KEY: Record<string, string> = {
  vomit: 'health.sym.vomit', diarrhea: 'health.sym.diarrhea', not_eating: 'health.sym.notEating',
  lethargy: 'health.sym.lethargy', urine: 'health.sym.urine', scratch: 'health.sym.scratch',
  hairball: 'health.sym.hairball', sneeze: 'health.sym.sneeze'
}
function expCatLabel(cat?: ExpenseCat): string { return t(EXP_CAT_KEY[(cat || 'other') as ExpenseCat] || 'expense.catOther') }
function symptomLabel(sym?: string): string { return t(SYM_LABEL_KEY[String(sym || '')] || 'health.sym.vomit') }
/* 跟进卡问句要短：「昨天说软便」不是「昨天说软便腹泻」 */
const SYM_SHORT: Record<string, [string, string]> = {
  vomit: ['吐', '吐'], diarrhea: ['软便', '軟便'], not_eating: ['不吃东西', '不吃東西'],
  lethargy: ['没精神', '沒精神'], urine: ['排尿不对', '排尿不對'], scratch: ['抓挠', '抓癢'],
  hairball: ['吐毛球', '吐毛球'], sneeze: ['打喷嚏', '打噴嚏']
}
function symptomShort(sym?: string): string {
  const p = SYM_SHORT[String(sym || '')]
  if (!p) return symptomLabel(sym)
  return currentLocale() === 'zh-Hant' ? p[1] : p[0]
}
/* ===== 状态镜（B2）：每次回到前台 / 记了喂食 / 记了健康或跟进后刷新（mirrorRev 触发重算） ===== */
const mirrorRev = ref(0)
const mirror = computed(() => {
  void mirrorRev.value
  try { return readStatusMirror(activePetId() || 'legacy') } catch { return null }
})
const mirrorFullText = computed(() => {
  const m = mirror.value
  if (!m) return ''
  const parts = [t('mirror.energy') + mirrorEnergyText(m)]
  if (m.hunger !== 'none') parts.push(t('mirror.hungry') + mirrorHungerText(m))
  if (m.mood !== 'none') parts.push(t('mirror.mood') + mirrorMoodText(m))
  return parts.join(' ') + ' ' + mirrorWhyText(m)
})
function refreshMirror(): void {
  mirrorRev.value++
  try { refreshDiary(activePetId() || 'legacy') } catch { /* 日记补写失败不影响首页 */ }
}
function goDiary(): void {
  try { refreshDiary(activePetId() || 'legacy') } catch { /* 忽略 */ }
  uni.navigateTo({ url: '/pages/diary/diary' })
}

function draftTitle(d: Draft): string {
  if (d.kind === 'expense') return t('chat.draftExp', [formatMoney(d.cents || 0), expCatLabel(d.cat)])
  if (d.kind === 'health') return t('chat.draftHealth', [symptomLabel(d.symptom)])
  if (d.kind === 'rx') return t('chat.draftRx', [d.rxTimeText || formatAt(d.rxAt || d.at)])
  return t('chat.draftFact', [(d.facts || []).map(f => f.text).join('、')])
}
function draftsOfMsg(msgId: number): Draft[] { return drafts.value.filter(d => d.msgId === msgId && d.state !== 'skip') }
function hasDrafted(msgId: number): boolean { return draftedIds.value.includes(msgId) }
/** 这条猫气泡对应的医嘱句是否已有草稿卡（卡挂在前面那条用户消息上）→ 压掉旧的「只记个提醒」胶囊，避免双出口 */
function rxDraftedFor(m: Msg): boolean {
  return drafts.value.some(d => d.kind === 'rx' && d.rxAt === m.rxAt && d.msgId < m.id)
}
/** 发送一句话后调用：只生成卡片（写内存），不动回复链路；急症/医嘱指令在调用前已排除 */
function attachDrafts(msgId: number, text: string, _petId?: string): void {
  try {
    let added = false
    const now = Date.now()
    // B1：归属由 resolveSubject 决定（单猫原行为 / 多猫点名 / 轮内继承 / 否则待选猫），不再用轮值发言猫
    const subj = subjectOf(text, true)
    const pid = subj.mode === 'pet' && subj.petId ? subj.petId : ''
    if (subj.by === 'named' && pid) setTopic(pid)
    const exp = guessExpenseLoose(text)
    if (exp) {
      drafts.value.push({ id: 'd_' + now.toString(36) + Math.random().toString(36).slice(2, 5), msgId, kind: 'expense', petId: pid, at: now, state: 'open', cents: exp.cents, cat: exp.cat, raw: text })
      added = true
    }
    const sym = draftHealthOf(text, groupCats.value.map(c => c.name))
    if (sym) {
      drafts.value.push({ id: 'd_' + now.toString(36) + Math.random().toString(36).slice(2, 5), msgId, kind: 'health', petId: pid, at: now, state: 'open', symptom: sym, raw: text })
      added = true
    }
    if (added) {
      if (!draftedIds.value.includes(msgId)) draftedIds.value = draftedIds.value.concat(msgId)
      nextTick(() => { try { scrollToBottom() } catch { /* 忽略 */ } })
    }
  } catch { /* 识别失败不出卡，不影响聊天 */ }
}
/** 医嘱草稿卡：只记提醒，不记剂量、不挂 rxId；无未来时间不出卡（不猜时间） */
function attachRxDraft(msgId: number, rxAt: number, rxTimeText: string, raw: string): void {
  try {
    if (!rxAt || rxAt <= Date.now()) return
    const subj = subjectOf(raw, true)
    const pid = subj.mode === 'pet' && subj.petId ? subj.petId : ''
    if (subj.by === 'named' && pid) setTopic(pid)
    drafts.value.push({ id: 'd_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), msgId, kind: 'rx', petId: pid, at: Date.now(), state: 'open', rxAt, rxTimeText: rxTimeText || formatAt(rxAt), raw })
    if (!draftedIds.value.includes(msgId)) draftedIds.value = draftedIds.value.concat(msgId)
    nextTick(() => { try { scrollToBottom() } catch { /* 忽略 */ } })
  } catch { /* 忽略 */ }
}
/** 记忆草稿卡：多猫未点名时不出正文「记着了」，让用户先在卡里选猫 */
function attachFactsDraft(msgId: number, facts: DraftFact[], raw: string): void {
  try {
    if (!msgId || !facts.length) return
    drafts.value.push({ id: 'd_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), msgId, kind: 'facts', petId: '', at: Date.now(), state: 'open', facts, raw })
    if (!draftedIds.value.includes(msgId)) draftedIds.value = draftedIds.value.concat(msgId)
    nextTick(() => { try { scrollToBottom() } catch { /* 忽略 */ } })
  } catch { /* 忽略 */ }
}
/** 卡上选猫：写归属 + 记为轮内主题（下一句「它…」可继承） */
function pickDraftPet(d: Draft, petId: string): void {
  if (!petId || d.state === 'saved') return
  d.petId = petId
  setTopic(petId)
}
/** 卡面显示归属猫名（多猫）；找不到就不显示，不硬编 */
function draftPetName(d: Draft): string {
  try { return (groupCats.value.find(c => c.id === d.petId) || ({} as any)).name || '' } catch { return '' }
}
/** 已选猫的卡点一下可重选（保存后不可改） */
function reopenDraftPet(d: Draft): void {
  if (d.state === 'saved' || d.state === 'busy') return
  d.petId = ''
}
function confirmDraft(d: Draft): void {
  if (d.state !== 'open') return
  // 待选猫：点「记下」不生效，先在卡里点一只
  if (!d.petId) return
  d.state = 'busy'
  try {
    if (d.kind === 'expense') {
      const r = addExpense({ cents: d.cents || 0, cat: d.cat || 'other', at: d.at }, d.petId)
      if (r.ok) { d.savedId = r.item.id; d.state = 'saved' } else { d.state = 'open'; showToast(t('chat.saveErr')) }
    } else if (d.kind === 'health') {
      const ev = addEvent({ kind: 'symptom', symptom: d.symptom!, count: 1, at: d.at }, d.petId)
      // 写盘可能静默失败：回读确认真的进去了才算 saved
      if (listEvents(d.petId).some(e => e.id === ev.id)) { d.savedId = ev.id; d.state = 'saved'; try { syncNative() } catch { /* 忽略 */ } ; mirrorRev.value++ } else { d.state = 'open'; showToast(t('chat.saveErr')) }
    } else if (d.kind === 'rx') {
      const when = d.rxAt || 0
      const title = say('chat.rxOnlyTitle')
      const list = loadReminders()
      let r = list.find(x => x.title === title && x.status === 'pending' && Math.abs((x.remindAt || 0) - when) < 60000 && (x.petId || '') === d.petId)
      if (!r) {
        r = {
          id: 'r_' + Date.now() + '_' + Math.floor(Math.random() * 10000),
          title, originalText: '', timeText: formatAt(when), remindAt: when, createdAt: Date.now(),
          status: 'pending', repeat: 'none', category: 'medicine', important: false, source: 'manual', petId: d.petId
        }
        list.push(r)
        saveReminders(list)
        scheduleReminder(r).catch(() => {})
      }
      // 回读确认提醒真的在库才 saved（写盘可能静默失败）
      if (loadReminders().some(x => x.id === r!.id)) {
        d.savedReminderId = r.id
        d.state = 'saved'
        const mm = messages.value.find(x => x.id === d.msgId)
        if (mm) mm.rxReminded = true
      } else { d.state = 'open'; showToast(t('chat.saveErr')) }
    } else if (d.kind === 'facts') {
      const list = (d.facts || []).map(f => ({ owner: false, petId: d.petId, text: f.text, kind: f.kind as any, explicit: !!f.explicit }))
      const r = learnFacts(list, d.raw)
      if (r.ids.length) {
        const have = new Set(readMemories(d.petId).map(m => m.id))
        if (r.ids.every(id => have.has(id))) { d.savedFactIds = r.ids; d.state = 'saved' } else { d.state = 'open'; showToast(t('chat.saveErr')) }
      } else {
        // 已经记过同一件事：视作已记下（不重复写，也不给撤销）
        d.savedFactIds = []
        d.state = 'saved'
      }
    }
  } catch { d.state = 'open'; showToast(t('chat.saveErr')) }
}
function undoDraft(d: Draft): void {
  if (d.state !== 'saved') return
  try {
    if (d.kind === 'expense') {
      if (!d.savedId) return
      if (removeExpense(d.savedId, d.petId)) { d.state = 'open'; d.savedId = '' } else showToast(t('chat.saveErr'))
    } else if (d.kind === 'health') {
      if (!d.savedId) return
      removeEvent(d.savedId)
      if (!listEvents(d.petId).some(e => e.id === d.savedId)) { d.state = 'open'; d.savedId = ''; try { syncNative() } catch { /* 忽略 */ } ; mirrorRev.value++ } else showToast(t('chat.saveErr'))
    } else if (d.kind === 'rx') {
      const rid = d.savedReminderId || ''
      if (!rid) return
      const list = loadReminders()
      const hit = list.find(x => x.id === rid)
      if (hit && hit.notifyId) cancelReminder(hit.notifyId).catch(() => {})
      saveReminders(list.filter(x => x.id !== rid))
      if (loadReminders().some(x => x.id === rid)) { showToast(t('chat.saveErr')); return }
      d.savedReminderId = ''
      d.state = 'open'
      const mm = messages.value.find(x => x.id === d.msgId)
      if (mm) mm.rxReminded = false
    } else if (d.kind === 'facts') {
      const ids = d.savedFactIds || []
      if (!ids.length) { d.state = 'skip'; return }
      removeMemories(d.petId, ids)
      if (readMemories(d.petId).some(m => ids.includes(m.id))) { showToast(t('chat.saveErr')); return }
      d.savedFactIds = []
      d.state = 'open'
    }
  } catch { showToast(t('chat.saveErr')) }
}
function editDraft(d: Draft): void {
  try {
    if (d.kind === 'expense') {
      uni.setStorageSync('cat_expense_prefill_v1', JSON.stringify({ cents: d.cents, cat: d.cat }))
      uni.setStorageSync(EXPENSE_GOTO_KEY, '1')
      d.state = 'skip'
      uni.switchTab({ url: '/pages/profile/profile' })
    } else if (d.kind === 'health') {
      uni.setStorageSync('cat_health_prefill_v1', String(d.raw || '').slice(0, 180))
      d.state = 'skip'
      uni.navigateTo({ url: '/pages/health/health' })
    }
  } catch { /* 忽略 */ }
}
function skipDraft(d: Draft): void { d.state = 'skip' }

/* ===== B1 跟进闭环（v1）：昨天说过症状 → 今天问一句，点了回写一条备注事件 ===== */
const FOLLOWUP_KEY = 'cat_health_followup_v1'
type FollowUpInfo = { eventId: string; petId: string; petName: string; symptom: SymptomKind; at: number }
const followUp = ref<FollowUpInfo | null>(null)
const followUpWorse = ref(false)
function readFollowDone(): Record<string, { a: string; at: number }> {
  try { const j = JSON.parse(readStore(FOLLOWUP_KEY) || '{}'); return (j && j.done) || {} } catch { return {} }
}
function writeFollowDone(done: Record<string, { a: string; at: number }>): void {
  try { writeStore(FOLLOWUP_KEY, JSON.stringify({ v: 1, done })) } catch { /* 忽略 */ }
}
/** 12–48 小时内的最近一条症状事件、且没跟进过 → 出卡；按当前猫，切猫/回页时重算 */
function refreshFollowUp(): void {
  // 顺带重算一次系统通知心跳（健康跟进通知与这里的跟进卡同源；App 每次回到前台/切猫都会走到这）
  try { syncNative() } catch { /* 忽略 */ }
  // 状态镜与今天的日记也跟着真实数据重算（回到前台 / 切猫 / 跟进回答后）
  refreshMirror()
  try {
    followUpWorse.value = false
    const pid = activePetId() || 'legacy'
    const list = listEvents(pid)
      .filter(e => e.kind === 'symptom' && !!e.symptom)
      .filter(e => { const age = Date.now() - e.at; return age >= 12 * 3600000 && age <= 48 * 3600000 })
      .sort((a, b) => b.at - a.at)
    if (!list.length) { followUp.value = null; return }
    const done = readFollowDone()
    const ev = list.find(e => !done[e.id])
    if (!ev) { followUp.value = null; return }
    followUp.value = { eventId: ev.id, petId: pid, petName: petName.value || '', symptom: ev.symptom!, at: ev.at }
  } catch { followUp.value = null }
}
function followDayWord(at: number): string {
  const d = new Date(at)
  const day0 = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const nw = new Date()
  const now0 = new Date(nw.getFullYear(), nw.getMonth(), nw.getDate()).getTime()
  const n = Math.round((now0 - day0) / 86400000)
  if (n <= 0) return t('chat.followToday')
  if (n === 1) return t('chat.followYesterday')
  return t('chat.followDayBefore')
}
function answerFollowUp(a: 'better' | 'same' | 'worse'): void {
  const f = followUp.value
  if (!f) return
  try {
    // 写 note 而不是 symptom：不进 detectDanger 的 24 小时计数，只当一条随访备注
    const note = t(a === 'better' ? 'chat.followNoteBetter' : a === 'same' ? 'chat.followNoteSame' : 'chat.followNoteWorse', [symptomShort(f.symptom)])
    addEvent({ kind: 'note', note, at: Date.now() }, f.petId)
    const done = readFollowDone()
    done[f.eventId] = { a, at: Date.now() }
    writeFollowDone(done)
    try { syncNative() } catch { /* 忽略 */ }
    if (a === 'worse') { followUpWorse.value = true; return }
    followUp.value = null
    showToast(t('chat.followSaved'))
  } catch { showToast(t('chat.saveErr')) }
}
function closeFollowUp(): void {
  const f = followUp.value
  if (f) { try { const done = readFollowDone(); done[f.eventId] = { a: 'closed', at: Date.now() }; writeFollowDone(done); try { syncNative() } catch { /* 忽略 */ } } catch { /* 忽略 */ } }
  followUp.value = null
  followUpWorse.value = false
}
function dismissFollowWorse(): void { followUp.value = null; followUpWorse.value = false }

/* 6 个工具，分两组：
 *   前 3 个「对猫」—— 召唤、录音、换猫，只在对话场景有意义
 *   后 3 个「记录」—— 支出、医嘱、观察，属于日程/档案域，但用户正在聊着
 *                     想起"刚买了猫粮"时，不该为了记一笔跳三次页面
 * 两组之间留更大的间距做分隔，不加文字标题（避免文案膨胀）。 */
const tools = [
  { key: 'summon', icon: '🐾', lk: 'tool.summon', sep: false },
  { key: 'record', icon: '📹', lk: 'tool.record', sep: false },
  { key: 'switch', icon: '🐈', lk: 'tool.switchCat', sep: false },
  { key: 'expense', icon: '💰', lk: 'tool.expense', sep: true },
  { key: 'rx', icon: '📋', lk: 'tool.rx', sep: false },
  { key: 'health', icon: '🩺', lk: 'tool.health', sep: false },
]

/* ===== 键盘跟随 =====
 * 真问题：页面是 height:100vh + overflow:hidden，键盘弹起时 100vh 不变，
 * composer 被压在键盘下面，用户以为「键盘没弹出来」。
 * 用 visualViewport 的差值把整页底部垫高，输入区就停在键盘上沿。
 * App/H5 都是 webview，同一套逻辑；小程序走 adjust-position，不进来。 */
const kbPx = ref(0)
const kbTyping = ref(false)
/** 键盘是否真的弹起：iOS/Safari 看 visualViewport 变矮；Android WebView(adjustResize) 是 innerHeight 自己变矮 */
const kbOpen = ref(false)
const kbStyle = computed(() => (kbPx.value > 0 ? `padding-bottom:${kbPx.value}px` : ''))
let vvSync: any = null
let kbBaseH = 0
let kbBaseW = 0

// #ifdef H5 || APP-PLUS
onMounted(() => {
  const vv: any = (window as any).visualViewport
  kbBaseH = Math.round(window.innerHeight)
  kbBaseW = Math.round(window.innerWidth)
  vvSync = () => {
    const ih = Math.round(window.innerHeight)
    const iw = Math.round(window.innerWidth)
    // ① iOS / 桌面浏览器：innerHeight 不变、visualViewport 变矮 → 差值就是要给页面垫的高度
    const vvd = vv ? Math.round(ih - vv.height) : 0
    // 120px 以下视为地址栏伸缩，不跟随，避免输入时页面抖
    kbPx.value = vvd > 120 ? vvd : 0
    // ② Android WebView（adjustResize）：innerHeight 和 visualViewport 一起变矮，差值恒 0 ——
    //    原来只看 ①，kbPx 永远是 0，键盘弹起后 tabBar 没收起，夹在输入条和键盘中间（真机实测）。
    //    这里再和「无键盘基准高」比：矮了 >120 就是键盘。
    if (iw !== kbBaseW || ih > kbBaseH) { kbBaseW = iw; kbBaseH = ih }
    const dd = kbBaseH - ih
    const open = kbPx.value > 0 || dd > 120
    // 收起后把基准拉回当前高度（横竖屏 / 地址栏伸缩都不会留下假基准）
    if (!open) kbBaseH = ih
    kbOpen.value = open
  }
  if (vv) {
    vv.addEventListener('resize', vvSync)
    vv.addEventListener('scroll', vvSync)
  }
  window.addEventListener('resize', vvSync)
  vvSync()
})
onUnmounted(() => {
  const vv: any = (window as any).visualViewport
  if (vv && vvSync) {
    vv.removeEventListener('resize', vvSync)
    vv.removeEventListener('scroll', vvSync)
  }
  window.removeEventListener('resize', vvSync)
  showTabbarForKb()
})
// #endif

// 键盘弹出时收起、收起后还原。uni 在 H5 上这些 API 返回 Promise，失败会异步 reject；
// 同步 try/catch 接不住，必须加 fail 回调并吞掉 Promise 拒绝（否则控制台冒 [object Object]）。
let tabbarHiddenByKb = false
function hideTabbarForKb() {
  if (tabbarHiddenByKb) return
  tabbarHiddenByKb = true
  try {
    const r: any = (uni as any).hideTabBar({ animation: false, fail: () => {} })
    if (r && typeof r.catch === 'function') r.catch(() => {})
  } catch { /* 忽略 */ }
}
function showTabbarForKb() {
  if (!tabbarHiddenByKb) return
  tabbarHiddenByKb = false
  try {
    const r: any = (uni as any).showTabBar({ animation: false, fail: () => {} })
    if (r && typeof r.catch === 'function') r.catch(() => {})
  } catch { /* 忽略 */ }
}

// #ifdef H5
// H5 / iOS Safari：input 聚焦不等于键盘弹起（没有真实键盘时 focus 之后也不会再 blur）。
// 只有真检测到键盘（iOS 看 visualViewport 差值 / Android adjustResize 看 innerHeight 跌幅）
// 才收起空态和 tabBar；键盘收起自动恢复。点「先说一句」键盘没弹出来时，空态和底部导航都还在。
watch(kbOpen, v => {
  kbTyping.value = v
  if (v) hideTabbarForKb()
  else showTabbarForKb()
})
// #endif

function onFieldFocus() {
  // #ifndef H5
  // APP-PLUS 原生壳：原生键盘随 focus 弹起，保持"聚焦即让位、失焦即恢复"。
  kbTyping.value = true
  // 键盘已经占掉半屏，底部那排 tab 再压在上面就只剩两行可视区了。
  // 打字时先收起，失焦再放回来。
  hideTabbarForKb()
  // #endif
  // H5 不把 focus 当"键盘已弹"：kbTyping / tabBar 交给上面的 kbPx 监听。
  // 这里只滚到底，保证输入条和最新消息在可视区。
  setTimeout(() => scrollToBottom(), 60)
}
function onFieldBlur() {
  // #ifndef H5
  kbTyping.value = false
  // #endif
  inputFocus.value = false
  // #ifndef H5
  showTabbarForKb()
  // #endif
}

// 人格在首次启动时随机抽取并永久固定，UI 全程不可见
let personaId: HiddenPersonaId = loadPersonaId()
type Mood = { key: 'calm' | 'happy' | 'grumpy'; label: string; emoji: string }
const moods: Mood[] = [
  { key: 'calm', label: '淡定', emoji: '😌' },
  { key: 'happy', label: '开心', emoji: '😸' },
  { key: 'grumpy', label: '有点烦', emoji: '😾' }
]
/**
 * 模型没启动时的上下文接话（每条都按"说话的那只猫"的人格挑）。
 *
 * 原来的三个问题：
 *   ① 八只猫共用 3-4 句通用台词，遮住名字根本分不出谁在说；
 *   ② 隔两句就循环，听三句就腻（客户测评 P2）；
 *   ③ 检索记忆时永远读"当前选中的猫"，A 猫会用 B 猫的喜好回答。
 * 现在：先判意图 → 按这只猫的人格抽一句 → 抽过的进队列不再重复；
 * 口味类问题单独走"只用自己的记忆"分支。
 */
/** 问「我有什么安排」时，台词库路径下把正在盯着的事说出来 */
function watchingAnswer(userText: string, speaker?: CatSpeaker): string {
  const q = String(userText || '')
  if (!/(安排|计划|待办|那件事|什么事|下午|明天|今天要|得做|要做|提醒我)/.test(q)) return ''
  if (!/[？?吗呢吧]|安排|计划|待办|那件事/.test(q)) return ''
  try {
    const catId = speaker?.id || activePetId() || 'legacy'
    const persona = speaker?.persona || (personaId as string)
    const watching = readMemories(catId).filter(m => m.kind === 'watching')
    const own = watching[0]
    // 别人盯的事：只在"问全家安排"时带一句，且主语是它的名字，绝不认领
    const askAll = /我们家|家里|大家|谁|都有什么|都有啥/.test(q)
    const mates = askAll
      ? housematesOf(catId).filter(h => h.watching.length).slice(0, 2)
      : []

    // 统一收标点：模板自带句号的别再拼一遍（"我盯着呢。。"很出戏）
    const endDot = (s: string) => /[。！？!?]$/.test(s) ? s : s + '。'
    if (!own && !mates.length) return ''
    if (!own && mates.length) {
      const m = mates[0]
      return endDot(mateWatchingText(m.name, m.watching[0], persona))
    }
    if (!own) return ''
    const clean = own.text.replace(/^(主人说)?/, '').replace(/[。！？!?？?]+$/, '')
    // 问全家安排：先答自己那份，再补一句别人在盯什么
    if (mates.length) {
      const m = mates[0]
      return endDot(clean) + endDot(mateWatchingText(m.name, m.watching[0], persona))
    }
    return pickLine([
      clean + '。',
      clean + '，我说过了吧。',
      '哼，' + clean + '——别装忘。'
    ], 'watch:' + persona + ':' + clean)
  } catch { return '' }
}

function pickupLine(userText: string, speaker?: CatSpeaker): string {
  const q = String(userText || '')
  const persona = speaker?.persona || (personaId as string)
  const catId = speaker?.id || activePetId() || 'legacy'

  // ① 主人在问"你爱吃X吗 / 喜欢X吗"：只答自己的，绝不顶替别的猫
  const probe = probePreference(catId, q)
  if (probe) {
    const pref = PREF_ANSWER[persona] || PREF_ANSWER.p001
    const ownRaw = probe.own || ''
    const ownFood = ownRaw.replace(/^(最爱吃|爱吃|喜欢吃|爱喝|喜欢喝|吃)/, '')
    const neg = /不吃|讨厌/.test(ownRaw)
    const tpl = neg ? pickLine(pref.no, 'pref:no:' + persona + ':' + probe.food)
      : pickLine(pref.yes, 'pref:yes:' + persona + ':' + probe.food)
    if (ownRaw) return fillPref(tpl, probe.food, ownFood)

    // 自己没有这条记忆：如果这是别的猫的口味，点明是它的，别认领
    const mate = housematesOf(catId).find(h => h.facts.some(f => f.includes(probe.food)))
    if (mate) {
      const tpl2 = pickLine(pref.mate, 'pref:mate:' + persona + ':' + probe.food)
      return fillPref(tpl2, probe.food, ownFood, mate.name)
    }
    // 完全没有记忆：如实承认，不编
    return fillPref(pickLine(pref.no, 'pref:none:' + persona), probe.food, ownFood)
  }

  // ② 问"还记得吗"：有记忆就把事实说出口（带自己的，不借别人的）
  if (/记得|说过|之前|刚才|上次/.test(q)) {
    const mems = searchMemories(catId, q, 1)
    if (mems.length) {
      const tpl = pickLine(RECALL_TPL[persona] || RECALL_TPL.p001, 'recall:' + persona)
      return tpl.replace(/\{m\}/g, mems[0].slice(0, 24))
    }
  }

  // ③ 其余按意图 + 人格抽
  const intent = detectIntent(q)
  return fallbackLine(persona, intent)
}

/** 年龄类台词：{a} 填「9岁」。按人格挑口气，不说教、不报健康建议 */
const AGE_TPL: Record<string, string[]> = {
  p001: ['{a}了。怎么，本喵看着不像？', '呵，{a}。你问这个是想干嘛。'],
  p002: ['（昂首）本宫{a}了，风华正茂。', '{a}的猫，能有本宫这般气度？'],
  p003: ['……{a}了。', '嗯，{a}。问这个做什么。'],
  p004: ['本喵{a}啦~ 还是很黏你的哦。', '{a}了，你要一直陪着本喵呀。'],
  p005: ['{a}。', '{a}了，谢谢关心。'],
  p006: ['{a}了！按猫龄算…那能开两个罐头吗？', '{a}，正是最能吃的年纪。'],
  p007: ['{a}啦，这题我会！', '{a}，我算得可清楚了。'],
  p008: ['{a}了呀。', '{a}，还好好的呢。'],
}


/* ===== P0-1 本地秒回补位：花费确认 / 问猫近况 / 症状规范问法 =====
   原来「今天花了 89 块买猫粮」「你今天心情怎么样」全掉进 default 冷句池
   （"你今天话挺多。""说重点。"）。这里按内容给有来有回的回应，简繁各一份。 */
const EXPENSE_ACK: Record<string, string[]> = {
  p001: [
    "{x}？行，记下了。月底别又喊穷。",
    "又花 {x}。本喵记着呢，省得你装失忆。"
  ],
  p002: [
    "{x}……本宫记下了。为它花的，算你有心。",
    "（颔首）{x}，这本账本宫替你盯着。"
  ],
  p003: [
    "{x}……记下了。才不是替你心疼钱。",
    "哼，{x}。花都花了。"
  ],
  p004: [
    "{x}呀，记好啦~ 你对它真好！",
    "{x}！我记住啦，谢谢你给它买好吃的~"
  ],
  p005: [
    "{x}。记下了。",
    "嗯，{x}。为它花的，值得。"
  ],
  p006: [
    "{x}？！买猫粮了？本喵先记一笔，再问啥时候开饭。",
    "{x}——记下了，最好有一半是进本喵肚子的。"
  ],
  p007: [
    "{x}，行啊，这账我给你记着，月底帮你对。",
    "哟，{x}。花得挺痛快，我记下了。"
  ],
  p008: [
    "{x}，记下了。你为它花的每一笔，它都记得。",
    "嗯，{x}。辛苦了，我记着。"
  ]
}
const EXPENSE_ACK_HANT: Record<string, string[]> = {
  p001: [
    "{x}？行，記下了。月底別又喊窮。",
    "又花 {x}。本喵記著呢，省得你裝失憶。"
  ],
  p002: [
    "{x}……本宮記下了。為牠花的，算你有心。",
    "（頷首）{x}，這本賬本宮替你盯著。"
  ],
  p003: [
    "{x}……記下了。才不是替你心疼錢。",
    "哼，{x}。花都花了。"
  ],
  p004: [
    "{x}呀，記好啦~ 你對牠真好！",
    "{x}！我記住啦，謝謝你給牠買好吃的~"
  ],
  p005: [
    "{x}。記下了。",
    "嗯，{x}。為牠花的，值得。"
  ],
  p006: [
    "{x}？！買貓糧了？本喵先記一筆，再問啥時候開飯。",
    "{x}——記下了，最好有一半是進本喵肚子的。"
  ],
  p007: [
    "{x}，行啊，這賬我給你記著，月底幫你對。",
    "喲，{x}。花得挺痛快，我記下了。"
  ],
  p008: [
    "{x}，記下了。你為牠花的每一筆，牠都記得。",
    "嗯，{x}。辛苦了，我記著。"
  ]
}
const CAT_STATE: Record<string, Record<string, string[]>> = {
  p001: {
    mood: [
      "心情？还行，前提是你今天没忘了添粮。",
      "本喵心情好不好，全看你手里有没有罐头。"
    ],
    doing: [
      "刚巡完领地，顺便盯着你。",
      "在窗台上看鸟，有事说事。"
    ],
    miss: [
      "想你？……少自作多情，顶多有点想你开罐头的手。",
      "想没想你，看本喵今天让不让你摸。"
    ]
  },
  p002: {
    mood: [
      "（理了理毛）本宫今日心绪尚佳。",
      "（轻哼）还行，除非你又做了什么失礼的事。"
    ],
    doing: [
      "（斜倚软垫）本宫在听风。",
      "（翻了一页册子）在核账——今早少开了一罐。"
    ],
    miss: [
      "（掩面）想不想的，本宫不说。",
      "（微抬下巴）你若不在，这殿里倒确实清静得过了头。"
    ]
  },
  p003: {
    mood: [
      "……还行吧。问这个干嘛。",
      "哼，好不好都跟你没关系。……也不是很差。"
    ],
    doing: [
      "……发呆。不行吗。",
      "在窗边等你——等你开饭，别误会。"
    ],
    miss: [
      "才没有想你。……就一点点。",
      "唔……你不在的时候，家里太安静了。"
    ]
  },
  p004: {
    mood: [
      "开心呀！你回来我就开心~",
      "心情超好！因为你今天跟我说话了~"
    ],
    doing: [
      "在等你呀，一直在等你~",
      "在数你什么时候会来找我！"
    ],
    miss: [
      "想你想你！超级想你的！",
      "当然想呀，一分一秒都在想~"
    ]
  },
  p005: {
    mood: [
      "……还行。",
      "还好。你呢。"
    ],
    doing: [
      "……趴着。",
      "在看窗外。"
    ],
    miss: [
      "……想。别问了。",
      "（尾巴轻轻绕过来）……有一点。"
    ]
  },
  p006: {
    mood: [
      "心情不错，只要饭点准时。",
      "还行，就是有点饿——顺便说一句。"
    ],
    doing: [
      "在等饭。还能干嘛。",
      "在检查碗底还有没有一粒粮。"
    ],
    miss: [
      "想你？你要是带着罐头回来，就有一点点。",
      "想，想你怎么还不开饭。"
    ]
  },
  p007: {
    mood: [
      "哟，心情相当不错，刚在窗台跟隔壁猫吵了一架，赢了。",
      "心情嘛，七分饱八分爽，就看你接下来请不请我吃罐头。"
    ],
    doing: [
      "正忙着呢——忙着观察人类，你就是我的头号样本。",
      "在窗台上晒太阳，顺便盘点一下楼下的猫。"
    ],
    miss: [
      "想啊，想你怎么还不回来给我讲八卦。",
      "想得不得了，你看我尾巴都诚实地翘起来了。"
    ]
  },
  p008: {
    mood: [
      "我很好，看到你就更好了。",
      "心情很平静，有你在就安心。"
    ],
    doing: [
      "在等你回来。现在等到了。",
      "在晒太阳，顺便想你会不会早点回来。"
    ],
    miss: [
      "嗯，会想你。你不在的时候，时间会慢一点。",
      "想你，不过知道你会回来，就不着急。"
    ]
  }
}
const CAT_STATE_HANT: Record<string, Record<string, string[]>> = {
  p001: {
    mood: [
      "心情？還行，前提是你今天沒忘了添糧。",
      "本喵心情好不好，全看你手裡有沒有罐頭。"
    ],
    doing: [
      "剛巡完領地，順便盯著你。",
      "在窗臺上看鳥，有事說事。"
    ],
    miss: [
      "想你？……少自作多情，頂多有點想你開罐頭的手。",
      "想沒想你，看本喵今天讓不讓你摸。"
    ]
  },
  p002: {
    mood: [
      "（理了理毛）本宮今日心緒尚佳。",
      "（輕哼）還行，除非你又做了什麼失禮的事。"
    ],
    doing: [
      "（斜倚軟墊）本宮在聽風。",
      "（翻了一頁冊子）在核賬——今早少開了一罐。"
    ],
    miss: [
      "（掩面）想不想的，本宮不說。",
      "（微抬下巴）你若不在，這殿裡倒確實清靜得過了頭。"
    ]
  },
  p003: {
    mood: [
      "……還行吧。問這個幹嘛。",
      "哼，好不好都跟你沒關係。……也不是很差。"
    ],
    doing: [
      "……發呆。不行嗎。",
      "在窗邊等你——等你開飯，別誤會。"
    ],
    miss: [
      "才沒有想你。……就一點點。",
      "唔……你不在的時候，家裡太安靜了。"
    ]
  },
  p004: {
    mood: [
      "開心呀！你回來我就開心~",
      "心情超好！因為你今天跟我說話了~"
    ],
    doing: [
      "在等你呀，一直在等你~",
      "在數你什麼時候會來找我！"
    ],
    miss: [
      "想你想你！超級想你的！",
      "當然想呀，一分一秒都在想~"
    ]
  },
  p005: {
    mood: [
      "……還行。",
      "還好。你呢。"
    ],
    doing: [
      "……趴著。",
      "在看窗外。"
    ],
    miss: [
      "……想。別問了。",
      "（尾巴輕輕繞過來）……有一點。"
    ]
  },
  p006: {
    mood: [
      "心情不錯，只要飯點準時。",
      "還行，就是有點餓——順便說一句。"
    ],
    doing: [
      "在等飯。還能幹嘛。",
      "在檢查碗底還有沒有一粒糧。"
    ],
    miss: [
      "想你？你要是帶著罐頭回來，就有一點點。",
      "想，想你怎麼還不開飯。"
    ]
  },
  p007: {
    mood: [
      "喲，心情相當不錯，剛在窗臺跟隔壁貓吵了一架，贏了。",
      "心情嘛，七分飽八分爽，就看你接下來請不請我吃罐頭。"
    ],
    doing: [
      "正忙著呢——忙著觀察人類，你就是我的頭號樣本。",
      "在窗臺上曬太陽，順便盤點一下樓下的貓。"
    ],
    miss: [
      "想啊，想你怎麼還不回來給我講八卦。",
      "想得不得了，你看我尾巴都誠實地翹起來了。"
    ]
  },
  p008: {
    mood: [
      "我很好，看到你就更好了。",
      "心情很平靜，有你在就安心。"
    ],
    doing: [
      "在等你回來。現在等到了。",
      "在曬太陽，順便想你會不會早點回來。"
    ],
    miss: [
      "嗯，會想你。你不在的時候，時間會慢一點。",
      "想你，不過知道你會回來，就不著急。"
    ]
  }
}

/** 主人自己说身体不舒服（"我今天吐了/有点难受"）—— 别再用通用台词"有意思，继续。"接 */
const OWNER_SICK: Record<string, string[]> = {
  p001: [
    "病了？先去看医生，别硬扛。本喵准你今天躺着。",
    "不舒服就歇着，别逞强。"
  ],
  p002: [
    "（蹙眉）身子不适就别撑着，快歇下。",
    "（正色）先顾好自己，别的事都往后放。"
  ],
  p003: [
    "……不舒服就躺着。别逞强。",
    "……要不要紧。去休息。"
  ],
  p004: [
    "你怎么啦？要不要紧呀，快躺好！",
    "不舒服吗？我陪着你，别硬撑哦~"
  ],
  p005: [
    "……去躺着。",
    "嗯。先休息。"
  ],
  p006: [
    "病了？那得先吃点清淡的……本喵分你半碗。",
    "不舒服就躺着，饭点到了我叫你。"
  ],
  p007: [
    "咋了这是？先歇着，别的事都靠边。",
    "身体要紧，快去休息，我替你看着猫粮。"
  ],
  p008: [
    "不舒服就歇着吧，我在这儿陪你。",
    "先顾好自己，别硬撑。"
  ]
}
const OWNER_SICK_HANT: Record<string, string[]> = {
  p001: [
    "病了？先去看醫生，別硬扛。本喵準你今天躺著。",
    "不舒服就歇著，別逞強。"
  ],
  p002: [
    "（蹙眉）身子不適就別撐著，快歇下。",
    "（正色）先顧好自己，別的事都往後放。"
  ],
  p003: [
    "……不舒服就躺著。別逞強。",
    "……要不要緊。去休息。"
  ],
  p004: [
    "你怎麼啦？要不要緊呀，快躺好！",
    "不舒服嗎？我陪著你，別硬撐哦~"
  ],
  p005: [
    "……去躺著。",
    "嗯。先休息。"
  ],
  p006: [
    "病了？那得先吃點清淡的……本喵分你半碗。",
    "不舒服就躺著，飯點到了我叫你。"
  ],
  p007: [
    "咋了這是？先歇著，別的事都靠邊。",
    "身體要緊，快去休息，我替你看著貓糧。"
  ],
  p008: [
    "不舒服就歇著吧，我在這兒陪你。",
    "先顧好自己，別硬撐。"
  ]
}

const UNKNOWN_Q: Record<string, string[]> = {
  p001: ['这个本喵不知道。你去「百科」搜搜看？', '问倒本喵了。要不换个说法，或者去「百科」查一下？'],
  p002: ['（蹙眉）此事本宫也不知晓。去「百科」翻翻？', '这问题超出了本宫的范围，去「百科」问问吧。'],
  p003: ['……不知道。去「百科」搜搜吧。', '……这个我不会。你查查「百科」。'],
  p004: ['唔……这个我不知道耶，去「百科」搜搜好不好？', '这题我不会呀，我们一起查「百科」吧~'],
  p005: ['……不知道。', '这个我不懂。你查百科吧。'],
  p006: ['这个本喵真不知道……跟吃的有关吗？', '不知道。不过你可以去「百科」找找。'],
  p007: ['哟，这问题把我问住了。去「百科」搜搜？', '这个我是真不懂，去「百科」翻翻吧。'],
  p008: ['这个我不太清楚，去「百科」搜搜看？', '我不知道，不过可以陪你去「百科」查。']
}
const UNKNOWN_Q_HANT: Record<string, string[]> = {
  p001: ['這個本喵不知道。你去「百科」搜搜看？', '問倒本喵了。要不換個說法，或者去「百科」查一下？'],
  p002: ['（蹙眉）此事本宮也不知曉。去「百科」翻翻？', '這問題超出了本宮的範圍，去「百科」問問吧。'],
  p003: ['……不知道。去「百科」搜搜吧。', '……這個我不會。你查查「百科」。'],
  p004: ['唔……這個我不知道耶，去「百科」搜搜好不好？', '這題我不會呀，我們一起查「百科」吧~'],
  p005: ['……不知道。', '這個我不懂。你查百科吧。'],
  p006: ['這個本喵真不知道……跟吃的有關嗎？', '不知道。不過你可以去「百科」找找。'],
  p007: ['喲，這問題把我問住了。去「百科」搜搜？', '這個我是真不懂，去「百科」翻翻吧。'],
  p008: ['這個我不太清楚，去「百科」搜搜看？', '我不知道，不過可以陪你去「百科」查。']
}

/** 只填了年龄阶段（向导选 1–6 岁）时的说法：年龄模板里的 {a} 用它，别因为没精确岁数就答不上来 */
function ageStageWord(stage: any): string {
  if (stage === 'kitten') return currentLocale() === 'zh-Hant' ? '不到一歲' : '不到一岁'
  if (stage === 'adult') return currentLocale() === 'zh-Hant' ? '成年' : '成年'
  if (stage === 'senior') return currentLocale() === 'zh-Hant' ? '上了年紀' : '上了年纪'
  return ''
}

/** 问猫自己的近况：「你今天心情怎么样 / 在干嘛 / 想我没」→ 按人格回一句（不进模型也有活人感） */
function catStateReply(text: string, persona: string): string {
  const s = String(text || '')
  let sub = ''
  if (/在干嘛|在干什么|干嘛呢|在做什么|做什么呢|忙什么|忙啥/.test(s)) sub = 'doing'
  else if (/想我没|想我吗|想不想我|喜欢我吗|爱我吗|喜欢我|爱我|想我么/.test(s)) sub = 'miss'
  else if (/心情|开心吗|高兴吗|过得好|今天过得|过得好吗|心情好|心情不好/.test(s)) sub = 'mood'
  if (!sub) return ''
  // 「心情不好」是在倾诉，交给 down 分支；这里只接“问猫”
  if (sub === 'mood' && /心情不好|不开心|难过/.test(s)) return ''
  const T = currentLocale() === 'zh-Hant' ? CAT_STATE_HANT : CAT_STATE
  const pool = (T[persona] || T.p001)[sub]
  if (!pool || !pool.length) return ''
  return pickLine(pool, 'cst:' + persona + ':' + sub)
}

/** 症状口语 → 百科里能被高置信命中的规范问法（如「它最近不太爱吃饭」→「猫不吃饭」） */
const SYMPTOM_CANON: Array<[RegExp, string]> = [
  [/尿不出|尿不出來|尿闭|尿閉|尿血|尿频|尿頻|蹲.{0,4}(?:猫砂|貓砂)|排尿/, '猫尿不出'],
  [/拉稀|拉肚子|腹泻|腹瀉|软便|軟便|便血|拉血/, '猫拉稀'],
  [/便秘|拉不出|几天没拉|好幾天沒拉/, '猫便秘'],
  [/不太爱.{0,2}(?:吃|喝)|不太愛.{0,2}(?:吃|喝)|不爱.{0,2}(?:吃|喝)|不愛.{0,2}(?:吃|喝)|不吃饭|不吃飯|不吃东西|不吃東西|不肯吃|不想吃|拒食|食欲|食慾|胃口|吃得少|吃的少|吃不下|没怎么吃|沒怎麼吃|没吃饭|沒吃飯/, '猫不吃饭'],
  [/呕吐|嘔吐|吐了|吐黄水|吐黃水|干呕|乾嘔|吐毛球|吐白沫|一直吐/, '猫吐了'],
  [/没精神|沒精神|蔫|精神差|不爱动|不愛動|不想动|不想動|一直趴|嗜睡|躲起来|躲起來|躲着|躲著|发抖|發抖/, '它今天没精神'],
  [/打喷嚏|打噴嚏|流鼻涕|咳嗽|鼻塞|流鼻水/, '猫一直打喷嚏'],
  [/不喝水|喝水少|喝水变少|喝水變少/, '猫不喝水'],
  [/流口水|口臭|口炎/, '猫流口水'],
  [/走路.{0,2}(?:不稳|不穩)|一瘸一拐|瘸了|腿.{0,2}不敢着地/, '猫走路不稳']
]
function symptomCanonical(text: string, petNames: string[] = []): string {
  const s = String(text || '').trim()
  if (!s || s.length > 60) return ''
  // 「我」说的、且没有任何猫的线索 → 主人在说自己，不能导到猫的症状上
  const petCue = /猫|貓|它|牠|主子|毛孩子/.test(s) || (petNames || []).some(n => !!n && s.includes(n))
  if (/我|俺/.test(s) && !petCue) return ''
  // 吃药/喂药语境交给医嘱链路
  if (/药|藥/.test(s) && /吃|服|喂|餵|滴/.test(s)) return ''
  for (const [re, q] of SYMPTOM_CANON) if (re.test(s)) return q
  return ''
}

/** 问性别 / 绝育 / 品种（可能和年龄一起问）：{x} 填档案里有的「母猫，已绝育，布偶猫，8岁」 */
const IDENTITY_TPL: Record<string, string[]> = {
  p001: ['{x}。查户口呢？', '（抬下巴）本喵{x}，记好了。'],
  p002: ['{x}。怎么，要对本宫验明正身？', '本宫{x}，有意见？'],
  p003: ['……{x}。', '{x}。问这个做什么。'],
  p004: ['本喵{x}呀~ 你要一直记得哦。', '{x}，你都记住啦？'],
  p005: ['{x}。谢谢你愿意了解我。', '{x}，档案里都写着呢。'],
  p006: ['{x}。记这么清楚干嘛，又不加餐。', '{x}，本喵可没记错。'],
  p007: ['{x}，这题我会！', '{x}——本喵记得清清楚楚。'],
  p008: ['{x}呀，怎么啦？', '{x}，嘿嘿。'],
}

/** 回忆类台词的三种口气，{m} 填这只猫自己记得的事 */
const RECALL_TPL: Record<string, string[]> = {
  p001: ['记得，{m}。你当本喵跟你一样健忘？', '{m}，这事我记着。'],
  p002: ['（抚胸）{m}，本宫日日回味。', '（甩袖）{m}，本宫怎会忘。'],
  p003: ['……记得，{m}。', '哼，{m}，才不是特意记的。'],
  p004: ['记得记得！{m}，我怎么会忘~', '当然记得呀，{m}。'],
  p005: ['{m}。记得。', '嗯，{m}。'],
  p006: ['{m}，记着呢——罐头也记着。', '记得，{m}，那天还开了罐头。'],
  p007: ['记得啊，{m}，我还能背呢。', '{m}？这题我会。'],
  p008: ['记得的，{m}。', '嗯，{m}，我一直记着。']
}

/** 问「还记得…吗」但记忆里确实没有：坦白没听过 + 邀请再说一遍（不嘲讽、不编造） */
const RECALL_UNKNOWN: Record<string, string[]> = {
  p001: ['你没跟我说过这个。现在说了，本喵记着。', '不记得，你又没提过。'],
  p002: ['（歪头）这桩事你没跟本宫说过呀。', '本宫没听过这个，说来听听？'],
  p003: ['……你没说过这个。', '唔，不记得了。你告诉我嘛。'],
  p004: ['你没跟我说过这个呀，现在告诉我，我会记住的！', '这个我真不记得了，你再讲一遍好不好？'],
  p005: ['你没说过。', '不记得。'],
  p006: ['没听你说过这个。说来听听？', '不记得了，你再说一遍。'],
  p007: ['这题超纲了，你没跟我说过呀。', '没说过吧？你再讲讲。'],
  p008: ['你没跟我说过这个呀，现在告诉我，我记着。', '这个我不记得了，你再慢慢说一遍？']
}

/**
 * 主人问"我爱吃什么 / 你还记得我吗"：用自己的记忆直接答，不交给模型。
 *
 * 为什么不让模型答：实测 1.7B 端侧模型会把"猫自己爱吃鱼"说成"主人爱吃鱼"——
 * 两个主体在它脑子里是糊的。这类问题答案就在本地手上，确定性回答比"更聪明"重要。
 * 没有记过就如实说没说过，绝不编一个。
 */
const OWNER_TPL: Record<string, string[]> = {
  p001: ['记得，{m}。你当本喵老年痴呆？', '{m}，这还用问。'],
  p002: ['（抚胸）{m}，本宫记得清清楚楚。', '（甩袖）{m}，本宫怎会忘。'],
  p003: ['……{m}。', '哼，{m}，我记得。'],
  p004: ['记得呀，{m}~', '当然记得，{m}，我记性好着呢。'],
  p005: ['{m}。', '嗯，{m}。'],
  p006: ['记得，{m}——不过那不顶饿。', '{m}，说完能开饭吗。'],
  p007: ['{m}啊，这题我会。', '记得，{m}，我还给你记着账呢。'],
  p008: ['记得的，{m}。', '嗯，{m}，你说过。']
}
const OWNER_UNKNOWN: Record<string, string[]> = {
  p001: ['你自己没说过，本喵怎么知道。', '不知道，你压根没提过。'],
  p002: ['（摇头）你从未告知本宫。', '（叹气）此事本宫无从知晓。'],
  p003: ['……你没说过。', '不知道。'],
  p004: ['你还没告诉我呀~', '唔，我不知道，你告诉我嘛。'],
  p005: ['不知道。', '……没说过。'],
  p006: ['不知道，先说你爱吃什么，我记着。', '这题得你报菜名。'],
  p007: ['这题超纲了，你没说过。', '不知道啊，你也没给过参考答案。'],
  p008: ['你还没跟我说过呢。', '嗯……这个我还不知道。']
}

function answerOwnerFact(userText: string, speaker?: CatSpeaker): string | null {
  const q = String(userText || '')
  // 只接"关于主人自己"的问法，别把普通聊天抢走
  // 必须是"关于主人某件事"的问法：光问「你还记得我吗」不该走这条，那是寒暄
  const prefAsk = /记得我.*(爱|喜欢|怕|讨厌|吃|喝)|我(最|平时|平常)?(爱|喜欢|怕|讨厌)(吃|喝)?(什么|啥)|我爱吃啥|我喜欢啥/.test(q)
  // 否定的偏好问法：「我不喜欢吃什么」「我讨厌吃什么」。
  // 上面那条只认肯定式，真机实测这句会直接掉到通用台词「所以呢？」——
  // 明明记忆里存着"主人不吃香菜"，却答不上来，等于白记。
  const negPrefAsk = /我(?:最|平时|平常)?(?:不爱|不喜欢|讨厌|怕|不吃|不喝)(?:吃|喝)?(?:什么|啥)/.test(q)
  // 事件类问法："我昨天做什么了 / 我最近怎么了"——关键词检索对不上事件词，
  // 改成取最近一条主人记忆（诊断实证：记了"去打疫苗"却答"啥时候啊"）
  const eventAsk = /(我|自己)(昨天|今天|上周|前几天|最近).*(做|干|发生|怎么)|还记得我.*(做|干|去|发生)|记得我.{0,4}(的事|事情|啥事|什么)/.test(q)
  if (!prefAsk && !negPrefAsk && !eventAsk) return null
  const persona = (speaker?.persona || personaId) as string
  // 偏好问法按关键词检索；事件问法取最新一条（时间近的更可能是用户想问的）
  const facts = negPrefAsk
    // 否定问法定向取「不吃/不喜欢/讨厌/怕」开头的记忆：
    // 关键词检索会把「爱吃火锅」也捞上来（都含"吃"），问"不喜欢吃什么"却答火锅，更糟。
    ? readOwnerMemories()
      .filter(m => /^(?:主人)?(?:不吃|不喝|不喜欢|讨厌|怕)/.test(m.text))
      .slice(-1).map(m => m.text.slice(0, 80))
    : prefAsk
      ? searchOwnerMemories(q, 1)
      : (readOwnerMemories().slice(-1).map(m => m.text.slice(0, 80)))
  const pool = facts.length ? (OWNER_TPL[persona] || OWNER_TPL.p001) : (OWNER_UNKNOWN[persona] || OWNER_UNKNOWN.p001)
  const line = pickLine(pool, (facts.length ? 'own:' : 'own0:') + persona)
  // 记忆里存的是「主人爱吃辣」，填进台词要变成对主人说的「你爱吃辣」
  const said = facts.length ? '你' + facts[0].replace(/^主人/, '').slice(0, 20) : ''
  return line.replace('{m}', said)
}

/* ===== 群聊接话台词池 =====
   已挪到 domain/group-dynamics.ts：按「场景 × 人格」分池（接话/劝架/争宠/互怼），
   并带 talkativeness 权重与抽过不再重复的队列。这里不再保留重复的一份。 */

/* ===== 记忆锚点：只挂"这只猫真的有这条记忆"，不再随机编 =====
   原来这里是 4 条写死的假记忆 + 22% 随机挂载，猫从没聊过罐头也会标「金枪鱼罐头」。
   现在改成检索真实记忆：查得到就挂，查不到就不挂 —— 宁可没有，也不编。 */
function pickMemoryHint(text: string, catId?: string): string | undefined {
  const id = catId || activePetId() || 'legacy'
  const hit = searchMemories(id, text, 1)[0]
  return hit ? hit.slice(0, 14) : undefined
}

/** 隔天回响台词：猫味、带梗、无真脏字，对应 cat_memories_v1 的几类记忆 */
const ECHO_PRESETS: { hint: string; text: string }[] = [
  { hint: '周末给它洗澡', text: '你上次说周末给我洗澡，我还记着呢。别瞪我，本喵记仇守恒。' },
  { hint: '金枪鱼罐头', text: '你念叨过的金枪鱼罐头，我一字没忘。欠的债，迟早连本带利还我。' },
  { hint: '怕黑', text: '上次你怕黑不敢关灯，我陪你熬到天亮——这事我不说，没人知道。' },
  { hint: '夸它可爱', text: '你那句「我家猫真可爱」，我翻出来回味三遍了。哼，很有分寸地回味。' }
]

import { readPetName, writePetName, readAddressName, syncLegacyName } from '../../services/pet-identity'

/**
 * 亲密度按"每一只猫"各存一份。
 *
 * 原来这里读写裸 key `cat_intimacy_v1`，而档案页读的是 `cat_intimacy_v1_<petId>`，
 * 两个键根本不通 —— 聊多少轮，档案页都显示 0。现在统一走档案页那套 pk 规则：
 * legacy 猫沿用老 key，其余猫带 id 后缀。
 */
function petKey(base: string, petId: string): string {
  return isLegacyPet(petId) ? base : base + '_' + petId
}

function readIntimacy(petId = activePetId()): number {
  if (!petId) return 0
  try {
    const store = (globalThis as any).localStorage
    const raw = store && store.getItem(petKey('cat_intimacy_v1', petId))
    if (raw != null) {
      const n = Number(raw)
      if (Number.isFinite(n)) return Math.max(0, Math.min(100, n))
    }
  } catch { /* 隐私模式忽略 */ }
  return 0
}

/**
 * 老版本把亲密度攒在裸 key 上（所有猫共用一份）。改成按猫存之后，
 * 那份旧数据会没人读 —— 迁给当前这只猫，别让用户聊过的分凭空消失。
 *
 * 但有个前提必须守住：最老的那只猫本身是 legacy，它读写的就是裸 key
 * （档案页 pk() 对 legacy 返回 base）。只要家里还有 legacy 猫，
 * 裸 key 就是它的私有数据，绝不能当"全局混算值"迁走或删掉。
 */
function migrateIntimacy() {
  try {
    const store = (globalThis as any).localStorage
    if (!store) return
    const pid = activePetId()
    if (!pid || isLegacyPet(pid)) return
    if (listPets().some(p => isLegacyPet(p.id))) return
    const legacy = store.getItem('cat_intimacy_v1')
    if (legacy == null) return
    const target = petKey('cat_intimacy_v1', pid)
    const cur = store.getItem(target)
    const curN = cur == null ? null : Number(cur)
    const legacyN = Number(legacy)
    // 目标已有真实进度就不动；只补 0 / 空的情况
    if (curN == null || (curN === 0 && Number.isFinite(legacyN) && legacyN > 0)) {
      store.setItem(target, legacy)
    }
    store.removeItem('cat_intimacy_v1')
  } catch { /* 隐私模式忽略 */ }
}


async function renamePet() {
  const v = await dlg.value?.prompt({
    en: t('eyebrow.itsName'),
    title: t('engineFix.dlgRenameTitle'),
    value: petName.value,
    placeholder: t('profile.t57'),
    confirmText: t('engineFix.dlgRenameConfirm'),
    maxlength: 12
  })
  // null = 用户取消；空字符串 = 用户清空了，两种情况都不改名
  if (v == null) return
  // 按字符截：slice(0,12) 会把 8 个 emoji 切成 6 个，还可能劈开代理对
  const n = Array.from(String(v).trim()).slice(0, 12).join('')
  if (!n) return
  petName.value = n
  writePetName(n)
  syncLegacyName()
  // 猫档案索引里的名字也得改：健康页/档案页的猫名以索引为准，
  // 只写这一处会出现"对话页改了名，别的页面还是旧名"
  try { renamePetInStore(activePetId(), n) } catch { /* 索引改名失败不影响对话页显示 */ }
  // 群聊：同步改掉当前这只猫的成员名，气泡署名立刻生效
  const cur = groupCats.value.find(c => c.id === activePetId())
  if (cur) cur.name = n
  else if (groupCats.value.length) groupCats.value[0].name = n
}

let seq = 0
let column = 0
// 老用户：加载全部真实历史，聊天流底部锚定，首屏只显最近 2–3 条，其余上翻查看
const messages = ref<Msg[]>(loadHistory())
// 续接老用户的 id / 栏目序号，避免与历史消息 key 冲突
seq = messages.value.reduce((mx, m) => Math.max(mx, m.id), 0)
column = messages.value.reduce((mx, m) => Math.max(mx, m.col || 0), 0)
const isEmpty = computed(() => messages.value.length === 0)

/* ===== 重装后的找回入口 =====
   卸载会清掉 localStorage，也会收回备份目录的授权。
   所以这里分两步：先请用户点一次「使用此文件夹」（授权），App 再自己找最新那份。
   用户不需要在文件列表里挑 —— 目录里只有一份主备份。 */
const canRestoreFromPhone = ref(false)
onMounted(() => { try { canRestoreFromPhone.value = nativeReady() } catch { /* 忽略 */ } })

async function restoreFromPhoneBackup(): Promise<void> {
  // 小白友好：不再先弹「选文件夹 → 使用此文件夹 → 允许」那套授权，按这个顺序找：
  //   ① 手机「下载」里自己导出的 AI猫记备份.zip（同一次安装直接可读，零弹窗）
  //   ② 文档目录里的旧版备份（老用户授权还在时能读到）
  //   ③ 让用户从文件里挑一个（重装后 / 微信发来的 zip 在「下载」或微信文件夹里，只弹这一次选择器）
  let text = ''
  let photos: string[] = []
  try {
    const dl = readDownloadPackage()
    if (dl && dl.text) { text = dl.text; photos = dl.photos }
  } catch { /* 忽略 */ }
  if (!text) {
    try {
      const pkg = readMainPackage()
      if (pkg && pkg.text && pkg.where !== 'downloads') { text = pkg.text; photos = pkg.photos }
    } catch { /* 忽略 */ }
  }
  if (!text) {
    const pk = await pickFromPhone()
    if (pk && pk.err) { showToast(say('bk2.zipBad')); return }
    if (pk && pk.text) { text = pk.text; photos = pk.photos || [] }
  }
  if (!text) { showToast(say('toast.t069')); return }
  const r = restoreFromText(text)
  if (!r.ok) { showToast(r.msg); return }
  // 媒体：先清旧照片，再把完整包里的写回 IndexedDB（失败不影响文字恢复）
  try { await pruneRestoredMedia() } catch { /* 忽略 */ }
  if (photos.length) { try { await hydrateMedia(photos) } catch { /* 忽略 */ } }
  showToast(say('toast.t108', [r.count]))
  // 1.6 秒：原来的 0.9 秒刚够 toast 淡入就被 reload 冲掉，用户会以为"点了没反应"
  setTimeout(() => { try { (globalThis as any).location?.reload() } catch { /* 忽略 */ } }, 1600)
}

/* ===== 备份过期提醒（7 天一次） =====
   口径见 services/backup.ts：比的是"手机里那份文件最后一次写成功的时间"。
   自动备份还在跑的时候永远是新鲜的，所以这条基本只会在写不出去时露头，
   不会变成天天挂在屏幕上的废话。 */

/* 这一次启动里已经露过面的天数。
   为什么存在模块里而不是组件里：markNagShown() 一写盘，下次再算就 need=false，
   而 uni-app 的 H5 页面在冷启动时可能先 onShow 再重建组件 —— 存组件里会被清零，
   条子闪一下就没了。存模块里，重建后 ref 用它的初值，条子就一直在，直到用户处理。
   0 = 这次启动没露过面。 */
let nagShownDays = 0
let nagShownFirst = false
const backupNagDays = ref(nagShownDays)
/** 从没成功备份过 → 文案换「还没备份过…」，不说"N 天没备份"（首启时间不能当上次备份） */
const backupNagFirst = ref(false)

function checkBackupNag(): void {
  if (nagShownDays > 0) { backupNagDays.value = nagShownDays; backupNagFirst.value = nagShownFirst; return }
  try {
    const n = backupNag()
    if (!n.need) { backupNagDays.value = 0; backupNagFirst.value = false; return }
    backupNagDays.value = n.days
    backupNagFirst.value = !!n.firstTime
    nagShownDays = n.days
    nagShownFirst = !!n.firstTime
    // 记在"已经说过"，七天内不再提；真的备份成功时 AT_KEY 会被刷新，这条自然消失
    markNagShown()
  } catch { /* 忽略 */ }
}

function hideBackupNag(): void {
  nagShownDays = 0
  backupNagDays.value = 0
}

function dismissBackupNag(): void { hideBackupNag() }

/** 跳设置页的备份卡：留个标记，那边 onShow 自己滚过去 */
function openBackupCard(): void {
  hideBackupNag()
  try { localStorage.setItem('cat_bk_focus_v1', '1') } catch { /* 忽略 */ }
  uni.switchTab({ url: '/pages/settings/settings' })
}

/* ===== 新手机提示 =====
   全新安装会先建好一只默认猫「汤圆」——画面看起来像"已经在用了"，不提示就没人知道能把旧手机的数据接过来。
   只在 freshLocal（≤1 只猫、没有任何记录）且原生传输桥可用时出现；点「✕」永不再提示；有真实数据后自动消失。 */
const XFER_HINT_KEY = 'cat_transfer_hint_hidden_v1'
const nearbyOpen = ref(false)
const xferHintHidden = ref(false)
const xferHintOk = ref(false)
const showTransferHint = computed(() => xferHintOk.value && !xferHintHidden.value)
function refreshTransferHint(): void {
  try {
    xferHintHidden.value = localStorage.getItem(XFER_HINT_KEY) === '1'
    xferHintOk.value = nearbyAvailable() && isFreshLocal()
  } catch { /* 忽略 */ }
}
function openNearbyRecv(): void {
  refreshTransferHint()
  nearbyOpen.value = true
}
function dismissTransferHint(): void {
  xferHintHidden.value = true
  try { localStorage.setItem(XFER_HINT_KEY, '1') } catch { /* 忽略 */ }
}
/** 面板里的兜底出口（改用备份文件）→ 去设置页的数据备份卡 */
function onNearbyFallbackHome(): void {
  openBackupCard()
}
// 新消息落库：历史与空状态判断共用 cat_chat_v1，不改任何业务生成逻辑
watch(messages, v => saveHistory(v), { deep: true })
// 老历史气泡补一次记忆锚点（写回本地后固定，不会每次打开乱跳）
ensureMemoryHints()
const petName = ref(readPetName())
const mood = ref(moods[0])

/* ===== 多猫群聊：所有猫在同一个聊天室，各自用自己的名字和人格说话 ===== */
/* ===== 气泡头像：有照片用照片，没有就用画的猫 =====
   原来这里是 8 个 emoji（🐈🐈‍⬛🐅🦊🐆…）按 tone 轮换，用来区分多猫。
   emoji 和全站的墨线纸感是两套语言，而且用户明明传了自家猫的照片却看不到。
   现在：照片 > 画的猫；多猫仍靠 tone 的边框色区分。 */
const avatarMap = ref<Record<string, AvatarMeta>>({})

function refreshAvatars(): void {
  const m: Record<string, AvatarMeta> = {}
  for (const p of listPets()) {
    const a = readAvatar(p.id)
    if (a) m[p.id] = a
  }
  avatarMap.value = m
}

/** 消息里记了 speakerId，能精确对上群聊里是哪只猫；单猫消息没有就是当前猫 */
function catAvatarOf(m: Msg): string {
  const id = m.speakerId || activePetId()
  if (!id) return ''
  const a = avatarMap.value[id]
  return a ? a.src : ''
}

type CatSpeaker = { id: string; name: string; persona: PetPersonaId; tone: number }
const groupCats = ref<CatSpeaker[]>([])

function refreshGroup() {
  const pets: Pet[] = listPets()
  groupCats.value = pets.map((p, i) => ({
    id: p.id,
    name: p.name,
    persona: (p.personaId || PET_PERSONAS[i % PET_PERSONAS.length]) as PetPersonaId,
    tone: i % PET_PERSONAS.length
  }))
  // 群聊里 petName 只是默认署名，气泡按每条消息的 speakerName 显示
  if (!groupCats.value.length) {
    groupCats.value = [{
      id: 'legacy', name: petName.value,
      persona: personaId as PetPersonaId, tone: 0
    }]
  }
}
refreshGroup()

/**
 * 挑一只猫回应。优先级：
 *   1) 显式 @名字 —— 一定派给它；
 *   2) 口头点名 —— 说着某只猫、又在对它说话（「黑豆你怎么这么烦人」）。
 *      原来只认 @，于是骂黑豆时轮值派给了橘子，橘子以为在骂自己，
 *      后面「有人劝架」的判定也跟着错位，被骂的那只全程闭麦。
 *   3) 都不满足才轮值，比随机公平：用户能感到"这只刚说完，那只接过来"。
 */
let lastSpeakerIdx = -1
function pickSpeaker(text: string): CatSpeaker {
  const cats = groupCats.value
  if (!cats.length) return { id: 'legacy', name: petName.value, persona: personaId as PetPersonaId, tone: 0 }
  for (let i = 0; i < cats.length; i++) {
    if (text.includes('@' + cats[i].name)) {
      lastSpeakerIdx = i
      return cats[i]
    }
  }
  // 口头点名：只在"说的就是这只"时才派，避免「汤圆刚才吃了什么」被误派给汤圆。
  // 判据是名字在句首，或这句里出现了「你」——即第二人称指向它。
  const named = cats
    .map((c, i) => ({ c, i }))
    .filter(x => text.includes(x.c.name))
  if (named.length === 1) {
    const { c, i } = named[0]
    const atHead = text.trim().indexOf(c.name) <= 1
    if (atHead || text.includes('你')) {
      lastSpeakerIdx = i
      return c
    }
  }
  // 问的是"你"、又没点名 → 就是当前选中的这只猫，别轮给别人。
  // 原来「你有什么癖好」「你饿不饿」会被轮到另一只猫，用户会觉得"我在问它，它答的谁".
  // 「你们」是复数，不在此列（那是争宠场景，由一只先表态）。
  if (!named.length && /你(?!们)/.test(text)) {
    const act = cats.findIndex(c => c.id === activePetId())
    if (act >= 0) { lastSpeakerIdx = act; return cats[act] }
  }

  const idx = (lastSpeakerIdx + 1) % cats.length
  lastSpeakerIdx = idx
  return cats[idx]
}
const thinking = ref(false)
/* 生成中可停止：代数号每次 triggerReply 开始 +1、点停止/切页也 +1。
   在途 await 回来发现号变了就丢弃（不 push、不弹错、不置 aiDown）。 */
let genSeq = 0
let wakeTimerRef: any = null
const stoppedNote = ref(false)
let stoppedNoteTimer: any = null
/** 把残留的 pending 归零：应声气泡永远等不到替换时（模型失败兜底为空 / 被停止）不能一直 pending */
function settlePending() {
  for (const m of messages.value) { if ((m as any).pending) (m as any).pending = false }
}
// 首次唤醒：原生层还没 ready 时，第一句要等模型冷启动 + 全量 prefill，明显更慢。
// 给用户一个明确预期，而不是一句轻飘飘的"斟酌措辞"。
const firstWake = ref(false)
const waitSeconds = ref(0)
// 群聊接话收尾提示：几只猫陆续说完，给个明确"都说完了"的信号，
// 用户才知道不用继续等、可以接着说话了。
const roundDone = ref(false)
let roundDoneTimer: ReturnType<typeof setTimeout> | null = null
function markRoundDone() {
  roundDone.value = true
  if (roundDoneTimer) clearTimeout(roundDoneTimer)
  roundDoneTimer = setTimeout(() => { roundDone.value = false }, 2600)
}
const inputText = ref('')

/* ===== 记喂食（v1）：只写本地时间，喂食记录是「饿不饿」的唯一真实来源 ===== */
const fedTick = ref(0)
const fedChipText = computed(() => {
  void fedTick.value
  void groupCats.value.length
  void petName.value
  try {
    const pid = activePetId() || 'legacy'
    const at = readLastFedAt(pid)
    if (!at) return t('chat.feedLog')
    const d = new Date(at)
    const now = new Date()
    const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()
    if (sameDay) return t('chat.feedToday', [lastFeedClock(pid)])
    return t('chat.feedBefore', [lastFeedClock(pid), String(d.getMonth() + 1), String(d.getDate())])
  } catch { return t('chat.feedLog') }
})
function onFeedTap() {
  try {
    const pid = activePetId() || 'legacy'
    logFeeding(pid)
    fedTick.value++
    mirrorRev.value++
    showToast(t('chat.feedToast', [lastFeedClock(pid)]))
  } catch { /* 写盘失败静默 */ }
}
const scrollTop = ref(0)
const activePanel = ref<'tools' | null>(null)
const historyMode = ref(false)
const phaseText = ref('')

const hasText = computed(() => inputText.value.trim().length > 0)

/* ===== 历史气泡幽灵化：仅最新 1 条保持正常玻璃 ===== */
const bubbleMsgs = computed(() => messages.value.filter(m => m.type !== 'divider'))
const latestBubbleId = computed(() => {
  const b = bubbleMsgs.value
  return b.length ? b[b.length - 1].id : -1
})
/** 「历史」只在上翻历史时才成立。
 *  原来的写法是 id !== 最新一条，等于说「除了最后一句，其余全是历史」——
 *  每发一条新消息，前面所有对话就集体褪色，聊天记录看上去像坏了。
 *  现在只有用户主动上翻（historyMode）才退一档。 */
function isHist(m: Msg) {
  if (!historyMode.value || m.type === 'divider') return false
  // 只把「更早的猫消息」当历史。用户刚发的那条不该把上一句猫回复挤成历史——
  // 客户实测里，等 AI 思考的那几秒，上一条猫消息会莫名褪色，像坏了。
  const catIds = bubbleMsgs.value.filter(x => x.type === 'cat').map(x => x.id)
  const lastCatId = catIds.length ? catIds[catIds.length - 1] : -1
  return m.type === 'cat' && m.id !== lastCatId
}

/* 气泡生命周期 / 波形反馈：按 id 记录状态 */
const lifeState = ref<Record<number, 'in' | 'out' | null>>({})
const wavePlaying = ref<number | null>(null)
function setLife(id: number, s: 'in' | 'out' | null) {
  // 猫一说上屏就记时间：下一条的节奏据此判断"刚聊过"（熟人越聊越快）
  if (s === 'in') {
    const m = messages.value.find(x => x.id === id)
    if (m && m.type === 'cat') lastCatAt = Date.now()
  }
  lifeState.value[id] = s
}
/**
 * 老消息存的是「台词」，新消息不再包引号 —— 气泡本身已经是"这是谁说的话"的容器，
 * 再加一层书名号，读起来像引文，不像聊天。
 * 渲染时统一剥掉，历史记录也跟着干净。
 */
function stripQuote(t?: string): string {
  const s = String(t || '')
  const m = s.match(/^「([\s\S]*)」$/)
  return m ? m[1] : s
}

/**
 * 把台词切成「动作」和「话」两类片段，渲染时给动作降一级。
 * 现在"（抬眼）行，我记着了。"里动作和正文同字号同色，读起来是括号注释混进了台词。
 * 舞台提示应该退到背景 —— 小一号、淡一档，眼睛自动跳过去。
 */
function splitSegs(t?: string): { text: string; act: boolean }[] {
  const s = stripQuote(t)
  const out: { text: string; act: boolean }[] = []
  const re = /（[^）]*）/g
  let last = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(s))) {
    if (m.index > last) out.push({ text: s.slice(last, m.index), act: false })
    out.push({ text: m[0], act: true })
    last = m.index + m[0].length
  }
  if (last < s.length) out.push({ text: s.slice(last), act: false })
  return out.length ? out : [{ text: s, act: false }]
}

function bubbleClasses(m: Msg) {
  // over-face 不再参与：相交检测在 scroll-view 里拿到的坐标不可靠，
  // 明明在屏幕下方也会被判定「压住猫脸」，结果是消息莫名变淡。
  // 可读性优先，这个装饰性效果先下线。
  return [
    isHist(m) ? 'hist' : '',
    lifeState.value[m.id] === 'in' ? 'life-in' : '',
    lifeState.value[m.id] === 'out' ? 'life-out' : ''
  ]
}

/* =====【改进②-C】猫脸相交检测：滑过正中猫脸核心区（半径 76px）最透 ===== */
const instance = getCurrentInstance()
const faceIds = ref<Set<number>>(new Set())
let faceTick = false
function requestFacePass() {
  if (faceTick) return
  faceTick = true
  setTimeout(updateFacePass, 30)
}
function updateFacePass() {
  faceTick = false
  if (!instance) return
  uni.createSelectorQuery().in(instance).selectAll('.bubble').boundingClientRect((raw: any) => {
    const rects: any[] = Array.isArray(raw) ? raw : (raw ? [raw] : [])
    const info: any = (uni as any).getWindowInfo ? (uni as any).getWindowInfo() : uni.getSystemInfoSync()
    const fx = info.windowWidth / 2
    const fy = info.windowHeight / 2
    const R = 76
    const ids = bubbleMsgs.value.map(m => m.id)
    const next = new Set<number>()
    ;(rects || []).forEach((r: any, i: number) => {
      const hit = !(r.left + r.width < fx - R || r.left > fx + R || r.top + r.height < fy - R || r.top > fy + R)
      if (hit && ids[i] != null) next.add(ids[i])
    })
    faceIds.value = next
  }).exec()
}

/* ===== 滚动反馈：只有「用户真的往上翻」才算历史模式 =====
 * 客户实测踩到的坑：原来用「距底部 >140px」判断，结果新气泡一撑高、
 * scrollToBottom 还没跟上，就被误判成在看历史，前面所有消息集体褪色，
 * 看起来像 App 坏了。现在加两道保险：
 *   1. 阈值提到 220px，给滚动留余量
 *   2. 正在自动滚到底时不判历史（scrollToBottom 期间置位）
 */
let autoScrolling = false
function onScroll(e: any) {
  if (autoScrolling) return
  const d = e.detail || {}
  const far = (d.scrollHeight - d.scrollTop - d.clientHeight) > 220
  if (historyMode.value !== far) historyMode.value = far
  requestFacePass()
}
/** 每次调用都要让 scroll-top 真的"变"：uni 内部会和上次的值比较，值相同就不滚 */
let scrollSeq = 0
function scrollToBottom() {
  autoScrolling = true
  nextTick(() => {
    // 客户实测：原来这里还套了 40ms setTimeout，消息撑高后这段空窗里
    // 用户看到最新消息是灰的、位置也不对。改成取到高度就立刻滚。
    const q = uni.createSelectorQuery().in(instance)
    q.select('.chat-inner').boundingClientRect()
    q.exec((res: any[]) => {
      const inner = res && res[0]
      if (!inner || !inner.height) return
      // 直接给内容高度，scroll-view 自己会 clamp 到底部
      scrollTop.value = Math.round(inner.height) + (++scrollSeq)
    })
    setTimeout(() => {
      historyMode.value = false
      autoScrolling = false   // 即使上面 q.exec 提前 return，这里也一定复位
      requestFacePass()
    }, 260)
  })
}

/* ===== 浮层 ===== */
// 页内轻提示统一走 useToast（原来四个页面各写一份，时长还不一致）
const { text: toastText, show: showToast, hide: hideToast } = useToast(2100)
let phaseTimer: any
function showPhase(s: string, ms = 1200) {
  // 瞬时状态互斥：召唤提示亮起时，先收起反馈条与“它在想”，一次只亮一个
  feedbackOn.value = false
  phaseText.value = s
  clearTimeout(phaseTimer)
  phaseTimer = setTimeout(() => { phaseText.value = '' }, ms)
}

/* 气泡里的"点一下听"原来每条都写一遍，9px 小字，滚一屏出现十几次。
   改成：这辈子只提示一次，说完就收。 */
let hintedListen = false
function hintListenOnce() {
  if (hintedListen) return
  hintedListen = true
  try {
    if (localStorage.getItem('cat_hint_listen_v1')) return
    localStorage.setItem('cat_hint_listen_v1', '1')
  } catch { /* 隐私模式忽略 */ }
  setTimeout(() => showToast(say('toast.t071')), 700)
}

function now() {
  const d = new Date()
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0')
}
function pad(n?: number) { return String(n || 0).padStart(2, '0') }

/* ===== 气泡点击：放大弹出 → 停留 → 收缩；同时播放波形 ===== */
function openEntry(id?: string) {
  if (!id) return
  uni.navigateTo({ url: '/pages/wiki/detail?id=' + encodeURIComponent(id), fail: () => {} })
}

function onBubbleTap(m: Msg) {
  // 长按刚结束：吞掉浏览器补发的这一次 tap（时间戳由 useBubbleMenu 维护）
  if (wasLongPressRecently()) return
  if (lifeState.value[m.id]) return
  setLife(m.id, 'in')
  setTimeout(() => {
    setLife(m.id, 'out')
    setTimeout(() => setLife(m.id, null), 420)
  }, 900)

  // 只有猫的话会被念出来。自己的气泡点了只做缩放——
  // 原来这里不分类型一律提示"在听它说话"，点自己发的消息也在"听"，很怪。
  if (m.type !== 'cat') return
  if (!isVoiceOn()) {
    // 朗读默认关着：点猫气泡先明确说清怎么开，不装出「在听」的样子（D3）
    wavePlaying.value = null
    showToast(say('voice.mutedTap'))
    return
  }
  showPhase('在听它说话')
  if (wavePlaying.value === m.id) {
    stopSpeak()
    wavePlaying.value = null
    return
  }
  wavePlaying.value = m.id
  // 只念台词，不念括号里的动作描写——动作是给人看的，不是给人听的
  // 音色跟着"说这句话的猫"走：群聊里每只猫的嗓子不一样，不能用全局人格顶替
  const voiceOwner = groupCats.value.find(c => c.id === m.speakerId)
  void speakOnDemand(m.speech || speechOnly(m.text) || '', voiceOwner?.persona).then(r => {
    if (wavePlaying.value === m.id) wavePlaying.value = null
    // 三种声源都没有（没接声音服务 + 这台设备没有朗读引擎）时，
    // 不能让用户对着无声的波形反复点 —— 直接说清楚缺什么。
    // 'muted'（自己关的）和 'empty'（只有动作描写）不提示，那是预期行为。
    // 只要三种声源都没有就如实提示（不能因为这条没带 speech 字段就沉默；muted/empty 在上面已提前返回）
    if (r === 'unavailable') showToast(say('voice.noengine'))
  })
}

/* ===== P1-1：气泡长按 → 玻璃操作菜单 → 金句卡 ===== */
/* ===== 气泡长按菜单：已抽到 composables/useBubbleMenu.ts =====
   抽走的是定位、延后挂载、复制台词三件事，页面只留注入。
   金句卡已删（2026-12-08，产品判断没人会发）。 */
const {
  menuBubble, menuPos, pressingId,
  onBubbleTouchStart, onBubbleTouchMove, onBubbleTouchEnd,
  closeMenu, onMaskTap, copyQuote,
  wasLongPressRecently,
} = useBubbleMenu({ showToast })

/* ---- 猫名胶囊：改名 / 档案 / 换猫 ---- */
const petSheet = ref(false)
function openPetSheet() { petSheet.value = true }

/* ---------- 菜单弹层的下滑关闭 ----------
 * 底部菜单没有下滑手势，摸起来像张静态图。只接在顶部把手上，
 * 因为下面每一项都要接点击，整块接手势会吞掉 tap。 */
const psDragY = ref(0)
const psDragging = ref(false)
let psStartY = 0
let psStartT = 0
function onPsDragStart(e: any) {
  const t = e.touches?.[0]
  if (!t) return
  psStartY = t.clientY
  psStartT = Date.now()
  psDragging.value = true
  psDragY.value = 0
}
function onPsDragMove(e: any) {
  if (!psDragging.value) return
  const t = e.touches?.[0]
  if (!t) return
  psDragY.value = Math.max(0, t.clientY - psStartY)
}
function onPsDragEnd() {
  if (!psDragging.value) return
  psDragging.value = false
  const dt = Math.max(Date.now() - psStartT, 1)
  if (psDragY.value > 80 || psDragY.value / dt > 0.45) {
    psDragY.value = 900
    setTimeout(() => { psDragY.value = 0; petSheet.value = false }, 160)
    return
  }
  psDragY.value = 0
}
const psStyle = computed(() => (psDragY.value ? { transform: `translateY(${psDragY.value}px)` } : {}))
function sheetRename() {
  petSheet.value = false
  setTimeout(() => renamePet(), 200)
}
/** 从猫名菜单里清空对话：先收起弹层，避免两个浮层叠在一起 */
function sheetClearChat() {
  petSheet.value = false
  setTimeout(() => clearChat(), 220)
}
function sheetProfile() {
  petSheet.value = false
  uni.switchTab({ url: '/pages/profile/profile', fail: () => {} })
}
/** 换猫面板：只列家里的猫，点一只切过去（不再跳到设置页） */
const switchSheet = ref(false)
const switchPets = ref<{ id: string; name: string }[]>([])
function openSwitchSheet() {
  petSheet.value = false
  switchPets.value = listPets().map(p => ({ id: p.id, name: p.name }))
  setTimeout(() => { switchSheet.value = true }, 180)
}
function sheetSwitch() { openSwitchSheet() }
function doSwitchPet(id: string) {
  switchSheet.value = false
  if (!id || id === activePetId()) return
  if (!setActivePet(id)) { showToast(say('toast.t011')); return }
  const p = switchPets.value.find(x => x.id === id)
  petName.value = readPetName()
  refreshGroup()
  refreshFollowUp()
  try { refreshAvatars() } catch { /* 忽略 */ }
  showToast(say('toast.t109', [p ? p.name : petName.value]))
}

/* ---- 空状态唯一动作：把光标送进输入框 ---- */
const inputFocus = ref(false)
/** 生成中「停止」：中止在途请求 + 清正在想 + 丢弃过期结果 */
function stopGenerate() {
  genSeq++
  try { cancelGenerate() } catch { /* 忽略 */ }
  if (wakeTimerRef) { clearInterval(wakeTimerRef); wakeTimerRef = null }
  thinking.value = false
  firstWake.value = false
  waitSeconds.value = 0
  settlePending()
  stoppedNote.value = true
  if (stoppedNoteTimer) clearTimeout(stoppedNoteTimer)
  stoppedNoteTimer = setTimeout(() => { stoppedNote.value = false; stoppedNoteTimer = null }, 2600)
}

/** 气泡长按菜单里的回复质量反馈（本机落盘，不影响台词选择） */
function rateBubble(good: boolean) {
  const m = menuBubble.value
  closeMenu()
  if (!m) return
  try {
    const raw = localStorage.getItem('cat_msg_feedback_v1')
    const map: Record<string, string> = raw ? JSON.parse(raw) : {}
    map[String(m.id)] = good ? 'good' : 'bad'
    localStorage.setItem('cat_msg_feedback_v1', JSON.stringify(map))
  } catch { /* 忽略 */ }
  showToast(say(good ? 'chat.fbThanksGood' : 'chat.fbThanksBad'))
}

/** 空态的可点示例（P0-3）：只留必有有效回应的 3–4 条；认过猫之后补一条「你多大了？」 */
const emptyExamples = computed(() => {
  const arr: string[] = []
  // 依赖响应式信号：localStorage 不是响应式的，认猫完成 / 群聊刷新后必须重算（否则示例永远是旧的一套）
  void knownSummary.value
  void groupCats.value.length
  try {
    const pid = activePetId() || 'legacy'
    const prof = loadCatProfileOf(pid)
    const hasId = (prof.gender && prof.gender !== 'unknown') || (prof.age && prof.age !== 'unknown')
    if (hasId) arr.push(t('chat.egAsk'))
  } catch { /* 忽略 */ }
  arr.push(t('chat.eg2'), t('chat.eg1'), t('chat.eg4'))
  return arr
})
/** 点示例 = 直接发出去（原来只填进输入框还要再点发送，等于点两次） */
function useEmptyExample(text: string) {
  inputText.value = text
  nextTick(() => {
    try {
      const el = document.querySelector('.field input, .field .uni-input-input') as HTMLInputElement | null
      if (el) {
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
        set?.call(el, text)
        el.dispatchEvent(new Event('input', { bubbles: true }))
      }
    } catch { /* 忽略 */ }
    nextTick(() => sendText())
  })
}

function focusInput() {
  inputFocus.value = true
  // uni 的 :focus 在 H5 上只在首次挂载时认一次，运行中改它不会真的聚焦；
  // 这里直接抓底下的原生 input —— 必须在点击的同一个事件里调，晚了手势上下文就丢了。
  // #ifdef H5
  try {
    const el = document.querySelector('.field input, .field .uni-input-input') as HTMLInputElement | null
    el?.focus()
  } catch { /* 忽略 */ }
  // #endif
  // 不要用定时器把 focus 置回 false：uni 会把它当成"取消聚焦"，键盘随即收起。
  // 归位交给 onFieldBlur。
}

function togglePanel(w: 'tools') {
  activePanel.value = activePanel.value === w ? null : w
}

/* ===== 召唤主子：一击播放猫叫 + 猫头唤醒反馈 ===== */
const summoning = ref(false)

/* 主视觉的表情 = 当前情绪；召唤/思考时临时换成"警觉"那张（竖尾+张嘴），
   一眼能看出"它有反应了"。四个成品图由 docs/画风A/build.mjs 预拼好，
   运行时只换 src，不做图层组合。 */
const catArt = computed(() => {
  if (summoning.value || thinking.value) return '/static/cat/alert.svg'
  return `/static/cat/${mood.value.key || 'calm'}.svg`
})
let summonTimer: any = null
let summonReplyTimer: any = null
let currentChoice: MeowChoice | null = null
let lastSummonAt = 0
const feedbackOn = ref(false)
const feedbackReason = ref('')
let feedbackTimer: any = null
let feedbackShowTimer: any = null

/** H5 兜底：Web Audio 合成短促“喵”——600→400→560Hz 滑音 + 颤音，音量小、0.5 秒 */
function synthMeow() {
  try {
    const w = globalThis as any
    const AC = w.AudioContext || w.webkitAudioContext
    if (!AC) return
    const ctx = new AC()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    const lfo = ctx.createOscillator()
    const lfoGain = ctx.createGain()
    lfo.frequency.value = 18          // 颤音频率
    lfoGain.gain.value = 16           // 颤音深度(Hz)
    lfo.connect(lfoGain)
    lfoGain.connect(osc.frequency)
    osc.type = 'sine'
    const t = ctx.currentTime
    osc.frequency.setValueAtTime(600, t)
    osc.frequency.exponentialRampToValueAtTime(400, t + 0.25)
    osc.frequency.exponentialRampToValueAtTime(560, t + 0.5)
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.exponentialRampToValueAtTime(0.12, t + 0.05)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.5)
    osc.connect(gain)
    gain.connect(ctx.destination)
    lfo.start(t)
    osc.start(t)
    osc.stop(t + 0.52)
    lfo.stop(t + 0.52)
    setTimeout(() => { try { ctx.close() } catch { /* 忽略 */ } }, 800)
  } catch { /* 无音频能力时静默降级，绝不影响召唤功能 */ }
}

/** H5 子路径部署也能取到静态音频；uni-app 各端统一用 /static/ */
function resolveAudioSrc(file: string): string {
  const name = file.replace(/^\/+/, '')
  try {
    const env = (import.meta as any).env
    const base = (env && env.BASE_URL) || '/'
    return (base.endsWith('/') ? base : base + '/') + 'static/audio/' + name
  } catch {
    return '/static/audio/' + name
  }
}

/** 播放选中真实 WAV；加载失败降级 Web Audio 合成，绝不影响召唤功能 */
function playMeow(choice: MeowChoice) {
  let fellBack = false
  const fallback = () => {
    if (fellBack) return
    fellBack = true
    synthMeow()
  }
  try {
    const inner = (uni as any).createInnerAudioContext ? (uni as any).createInnerAudioContext() : null
    if (inner) {
      inner.onError(fallback)
      inner.src = resolveAudioSrc(choice.asset.file)
      inner.play()
      return
    }
  } catch { /* 继续走合成兜底 */ }
  fallback()
}

/** 召唤主子：按猫资料自动选声 → 播放 → 轻反馈学习 */
function summonCat() {
  activePanel.value = null

  // 使用建议：一次只放一次，间隔 60~90 秒，别循环、别“狼来了”
  const nowMs = Date.now()
  if (nowMs - lastSummonAt < 60000) {
    showToast(say('toast.t012'))
  }
  lastSummonAt = nowMs

  // 核心：资料 + 当前时段 → 选最合适的真实叫声
  const choice = selectMeow(loadCatProfile(), { hour: new Date().getHours() })
  currentChoice = choice
  playMeow(choice)

  // 猫头被唤醒：轻微跳动 + 光晕增强
  summoning.value = false
  setTimeout(() => { summoning.value = true }, 20)
  clearTimeout(summonTimer)
  summonTimer = setTimeout(() => { summoning.value = false }, 900)
  showPhase(t('meow.phaseCall', [t(choice.asset.lk)]))

  // 轻反馈：稍后浮出，用户点一下形成学习闭环
  clearTimeout(feedbackTimer)
  clearTimeout(feedbackShowTimer)
  feedbackOn.value = false
  feedbackReason.value = choice.reason
  feedbackShowTimer = setTimeout(() => {
    // 反馈条贴在回复气泡下方出现时，确保上方的瞬时提示已收起
    phaseText.value = ''
    feedbackOn.value = true
    feedbackTimer = setTimeout(() => { feedbackOn.value = false }, 8000)
  }, 3800)

  // 猫听见了，稍后回一句（复用现有气泡链路）
  clearTimeout(summonReplyTimer)
  summonReplyTimer = setTimeout(() => {
    pushCatLine(t('meow.summonReply'))
  }, 3000)
}

/** 用户标记“来了 / 没理我”：写入本地反馈，影响下次选择权重 */
function onFeedback(came: boolean) {
  feedbackOn.value = false
  clearTimeout(feedbackTimer)
  clearTimeout(feedbackShowTimer)
  if (!currentChoice) return
  const used = currentChoice
  recordFeedback(used.asset.key, came ? 'came' : 'ignored')
  showToast(came
    ? t('meow.phaseLearn', [t(used.asset.lk)])
    : t('meow.phaseLearn2'))
  currentChoice = null
}

/** ＋号实用项：清空当前对话（低频、不依赖 AI，保留图标即可真做） */
async function clearChat() {
  if (!messages.value.length) { showToast(say('toast.t049')); return }
  const ok = await dlg.value?.ask({
    en: t('eyebrow.clearChat'),
    title: t('chat.clearTitle'),
    content: t('chat.clearBody'),
    confirmText: t('chat.clearOk'),
    cancelText: t('chat.t26'),
    danger: true
  })
  if (!ok) return
  messages.value = []
  seq = 0
  column = 0
  try { localStorage.removeItem('cat_chat_summary_v1') } catch { /* 忽略 */ }
  drafts.value = []
  draftedIds.value = []
  resetTopic()
  showToast(say('toast.t042'))
}

function onTool(key: string) {
  activePanel.value = null
  // 「换只猫说」直接弹猫列表，别先绕一层猫名菜单
  if (key === 'switch') { openSwitchSheet(); return }
  if (key === 'record') { takeVideo(); return }
  if (key === 'summon') { summonCat(); return }
  // 记录类：跳过去并「直接打开记录界面」，不让用户到了再找按钮
  if (key === 'expense') { gotoExpense(); return }
  if (key === 'rx') { uni.navigateTo({ url: '/pages/prescription/new' }); return }
  if (key === 'health') { uni.navigateTo({ url: '/pages/health/health' }); return }
}

/** 去档案页的账单段并直接抬起记账弹层。
 *  switchTab 不能带参数，用 storage 传一个一次性标记，档案页 onShow 消费。 */
function gotoExpense() {
  try { uni.setStorageSync(EXPENSE_GOTO_KEY, '1') } catch { /* 忽略 */ }
  uni.switchTab({ url: '/pages/profile/profile' })
}

/* ===== 拍主子 / 录一段：已抽到 composables/useCamera.ts ===== */
const { shotPhoto, closeShot, lastCatLine, takePhoto, takeVideo } = useCamera({
  messages,
  showToast,
  closePanel: () => { activePanel.value = null },
  beforeCamera: camBefore,
})

/* ===== 相机入口手势（85 号）：轻点拍照、长按 ≥0.45 秒录像；首次进系统相机弹一次说明卡 ===== */
const CAM_TIP_KEY = 'cat_cam_tip_v1'
let camPressTimer: ReturnType<typeof setTimeout> | null = null
let camPressX = 0
let camPressY = 0
let camLongFired = false
let camSuppressTap = false
let camTipBusy = false

async function camBefore(kind: 'photo' | 'video'): Promise<boolean> {
  try { if (localStorage.getItem(CAM_TIP_KEY) === '1') return true } catch { /* 忽略 */ }
  if (camTipBusy) return false
  camTipBusy = true
  let ok = true
  try {
    ok = !!(await dlg.value?.ask({
      title: t('cam.tipTitle'),
      content: kind === 'photo' ? t('cam.tipPhoto') : t('cam.tipVideo'),
      confirmText: t('cam.tipGo'),
      cancelText: t('cam.tipCancel'),
      locked: true
    }))
  } finally { camTipBusy = false }
  if (!ok) return false
  try { localStorage.setItem(CAM_TIP_KEY, '1') } catch { /* 忽略 */ }
  return true
}

function clearCamPress(): void {
  if (camPressTimer) { clearTimeout(camPressTimer); camPressTimer = null }
}

function onCamPressStart(e: any): void {
  const p = e && e.touches && e.touches[0]
  if (!p) return
  camPressX = Number(p.clientX) || 0
  camPressY = Number(p.clientY) || 0
  camLongFired = false
  clearCamPress()
  camPressTimer = setTimeout(() => {
    camPressTimer = null
    camLongFired = true
    camSuppressTap = true
    setTimeout(() => { camSuppressTap = false }, 600)
    void takeVideo()
  }, 450)
}

function onCamPressMove(e: any): void {
  const p = e && e.touches && e.touches[0]
  if (!p) return
  const dx = (Number(p.clientX) || 0) - camPressX
  const dy = (Number(p.clientY) || 0) - camPressY
  if (dx * dx + dy * dy > 144) clearCamPress()   // 手指移开 12px：当滑动，不算长按
}

function onCamPressEnd(): void {
  clearCamPress()
}

function onCamTap(): void {
  if (camLongFired) { camLongFired = false; return }
  if (camSuppressTap) { camSuppressTap = false; return }
  void takePhoto()
}

/**
 * 系统相机期间进程被系统回收（华为 4K 录像实测）：回来是全新页面，旧回调已不在。
 * 原生把结果暂存了，这里取走补录进瞬间 / 弹超限提示，避免"录完回来啥也没发生"。
 */
async function applyLateCamResult(): Promise<void> {
  const r = takeLateCamResult()
  if (!r) return
  if (r.k === 'err') {
    if (r.c === 'too-long') showToast(say('toast.t079'))
    else if (r.c === 'broken') showToast(say('cam.videoBroken'))
    else showToast(say('toast.t080'))
    return
  }
  const path = String(r.p || '')
  if (!path) return
  try {
    if (r.k === 'video') {
      markCamLpUsed()
      await addMoment(path, { kind: 'video', duration: Number(r.d) || 0, line: lastCatLine() })
      showToast(say('toast.t105'))
    } else {
      shotPhoto.value = path
      try { localStorage.setItem('cat_last_photo_v1', path) } catch { /* 忽略 */ }
      await addMoment(path, { line: lastCatLine(), keepSource: true })
      showToast(say('toast.t107'))
    }
  } catch (e: any) {
    const msg = String((e && e.message) || '')
    if (msg.indexOf('too-long') >= 0) showToast(say('toast.t079'))
    else if (msg.indexOf('too-large') >= 0) showToast(say('toast.t080'))
    else if (msg.indexOf('out-of-space') >= 0) showToast(say('toast.t031'))
    else showToast(say('toast.t100'))
  }
}

/* 88 号：进程被回收后回来的「保存/不要了」恢复；late 保存完成由原生通知后消费 cam_result。
   每次 JS 上下文只查一次（防止页面还活着时与 live 弹窗重复）。 */
onMounted(() => {
  ;(globalThis as any).__onCamRecoverReady = () => { void applyLateCamResult() }
  checkCamRecoverOnce()
})

/* ---- 文字输入与发送 ---- */
/**
 * 发送前取「输入框里肉眼真正看得见的文字」。
 *
 * 第 7 轮 Android 小屏复验 major：输入 `hello kitty how are you today` 不按空格
 * 直接点「发送」，气泡少了 `today`。原因在 uni-h5 的 input 实现（不是业务代码）：
 *   ① compositionstart → compositionend 组合期间只同步内部 state.value，
 *      压根不发 update:modelValue（v-model 停在组合前的旧值）；
 *   ② @input 还套了 100ms throttle，连打时最后一次 emit 也会滞后。
 * 点发送时未上屏的最后一个词还在原生 input 的 value 里（组合中的可见文本也算），
 * 但 inputText 里没有。所以发送以 DOM 的 value 为准，不以 v-model 为准。
 * 取完顺手把 DOM 也清掉；发送按钮绑了 touchstart/touchend/tap 三重回调，
 * 靠 sendText 开头的时间护栏防重复发送（见下方）。
 */
function readComposerValue(): string {
  try {
    if (typeof document !== 'undefined') {
      const el = document.querySelector('.field input, .field textarea') as HTMLInputElement | null
      if (el) {
        const domVal = String(el.value || '')
        if (domVal.trim()) {
          el.value = ''
          // 组合态下发空会被输入法写回，且 uni-input 的内部 composing 标志要等
          // compositionend 才复位；不补这一下，发完第一条后继续打字时 @input
          // 仍被当成"组合中"而吞掉（发送键不出现）。补一个 compositionend 让
          // uni 复位内部状态（没在组合时它的 handler 是空操作，无副作用）。
          try {
            el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '' }))
          } catch { /* 老内核没有 CompositionEvent 构造器：维持原有行为 */ }
          return domVal
        }
      }
    }
  } catch { /* 取不到 DOM（非 H5 宿主）就退回 v-model */ }
  return String(inputText.value || '')
}

let lastSendAt = 0
let lastSendRaw = ''

function sendText() {
  // 发送按钮同时绑了 touchstart / touchend / tap（防第一次点击只收起键盘不触发，
  // 见模板注释），一次点按会进来 2~3 次。第一次已经读走文本并 respond；
  // 且输入法组合态下给 input.value 赋空会被浏览器立刻写回组合文本（实测），
  // 后两次读 DOM 仍能读到同一句 → 会连发两条。
  // 只忽略「350ms 内且内容相同」的重复；350ms 内真发的第二句（新文字）照发，不再静默吞消息。
  const raw = readComposerValue()
  const t = raw.trim()
  if (!t) return
  if (Date.now() - lastSendAt < 350 && t === lastSendRaw) return
  // 这里只收文字：图片/视频 URL 当文字发出去模型也看不懂，先提示去对的地方
  if (/^https?:\/\/\S+$/i.test(t) && /\.(png|jpe?g|gif|webp|bmp|mp4|mov)(\?|$)/i.test(t)) {
    showToast(say('chat.imageUrlTip'))
    return
  }
  lastSendAt = Date.now()
  lastSendRaw = t
  inputText.value = ''
  // uni input 的 100ms throttle 可能在发送后把「上一键的全文」尾随 emit 回来，
  // 把刚清空的输入框又填回原文（还会让发送键重新出现）。160ms 内若 v-model
  // 原样变回刚发出去的这句，说明是回声，再清一次；用户自己重打同一句的概率可忽略。
  setTimeout(() => {
    if (inputText.value.trim() === t) inputText.value = ''
  }, 160)
  activePanel.value = null
  // 强制记忆优先：用户明确说「你记住X」，就别等 AI 从对话里猜
  const forced = extractForceMemory(t)
  if (forced) saveForcedMemory(forced, t)
  respond(t)
}

/* ---- 强制记忆（安全词）----
   平时记忆靠 AI 从对话里提取，但用户想主动交代一件事时，
   「记住它怕吹风机」是命令句、没有事实上下文，提取器拿不准。
   这里给一个明确开关：说到「你记住 / 你记下 / 记得」就直接落库，不问 AI。

   防误触发三条：
     1. 关键词后必须跟内容（≥4 字）
     2. 内容是问句（以吗/呢/？结尾）不算 —— 「你还记得它怕吹风机吗」是提问
     3. 已经记过的同一句不重复写，只提示
   宁可漏判，也不要误伤正常对话。 */
const FORCE_MEM_RE = /(?:你)?(?:记住|记下|记得)[：:,，]?\s*(.+)$/
function extractForceMemory(text: string): string | null {
  const m = text.match(FORCE_MEM_RE)
  if (!m) return null
  const body = (m[1] || '').trim()
  if (body.length < 4) return null
  if (/[吗呢？?]$/.test(body)) return null
  return body
}
function saveForcedMemory(body: string, rawText?: string) {
  try {
    const full = rawText || body
    // 急症/剂量指令不是记忆；多猫未点名不猜归属（本轮草稿卡会让用户选猫后再记）
    if (classifyRxIntent(full).intercepted) return
    const subj = subjectOf(full, true)
    if (subj.mode !== 'pet' || !subj.petId) return
    const pid = subj.petId
    if (subj.by === 'named') setTopic(pid)
    const list = readMemories(pid)
    const key = normalizeFact(body)
    if (list.some(f => normalizeFact(f.text) === key)) {
      showToast(say('memory.alreadyKnown'))
      return
    }
    list.unshift({
      id: 'm_force_' + Date.now(),
      text: body,
      kind: 'preference',
      at: Date.now(),
      subject: 'user',
      src: String(full || '').replace(/\s+/g, ' ').trim().slice(0, 80),
    })
    writeMemories(pid, list)
    showToast(say('memory.saved'))
  } catch { /* 忽略 */ }
}

/* 隐私模式（localStorage 被禁）：所有存储写入都会静默失败，用户以为聊过就有记录 —— 明说一次 */
let privacyWarned = false
function warnIfStorageBlocked() {
  if (privacyWarned) return
  try {
    localStorage.setItem('__cat_priv_test', '1')
    localStorage.removeItem('__cat_priv_test')
  } catch {
    privacyWarned = true
    showToast(say('chat.privacyNoSave'))
  }
}

/* ---- 消息生成：全部 append 到同一条连续聊天流 ---- */
function respond(userText: string) {
  const id = ++seq
  messages.value.push({ id, type: 'me', text: userText, time: now() })
  setLife(id, 'in')
  setTimeout(() => setLife(id, null), 700)
  // 轮次 +1：轮内主题继承只认上一句点名/选卡（见 subject-resolve）
  userTurn.value++
  // 情绪要在待办识别之前算好：detectTodo 要靠它跳过"倾诉被当待办"的误判
  turnOwnerMood = detectOwnerMood(userText)
  markMsgAt()   // 主动层靠它判断"多久没说话了"
  const turn = detectTodo(userText)
      // 草稿卡：本地识别要记的（花费/健康/医嘱提醒），写在聊天里点「记下」才落库；急症指令不出任何卡
  // 医嘱草稿卡挂在用户那条消息上；猫气泡下的旧「只记个提醒」胶囊由 rxDraftedFor 压掉
  try {
    if (!classifyRxIntent(userText).intercepted) {
      if (turn.rxGuide) {
        if (turn.rxAt && turn.rxAt > Date.now()) attachRxDraft(id, turn.rxAt, turn.rxTimeText || '', userText)
      } else {
        attachDrafts(id, userText)
      }
    }
  } catch { /* 忽略 */ }
  triggerReply(userText, turn, id)
}

/* ============ P0：待办识别 → 本地调度 → 到点主动气泡 ============ */

let awaitingTimeFor: string | null = null  // 反问后等待用户补时间的待办标题
/** 每轮 detectTodo 的返回值：不再用模块级变量（连发两条时会被下一轮覆盖，评审 P1-4） */
type TodoTurn = { rxGuide?: string; healthGuide?: string; confirmLine?: string; askTime?: boolean; todoId?: string; rxAt?: number; rxTimeText?: string }

function createReminder(title: string, originalText: string, timeText: string, remindAt: number) {
  const clean = (title || originalText || '').trim().slice(0, 12)
  // 多猫归属：「黑豆要洗澡」归黑豆，「汤圆要吃药」归汤圆，没点名才归当前猫。
  // 用原文判（标题被截到 12 字，猫名可能刚好被切掉）。
  const ownerCats = groupCats.value.map(c => ({ id: c.id, name: c.name }))
  const ownerId = detectPetInText(originalText || clean, ownerCats, activePetId() || 'legacy')
  const r: Reminder = {
    id: 'r_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
    title: clean,
    originalText,
    timeText,
    remindAt,
    createdAt: Date.now(),
    status: 'pending',
    repeat: 'none',
    petId: ownerId
  }
  const list = loadReminders()
  // ===== 去重：同一件事说多次，不该建多条 =====
  // 记忆入库那边有 isSameFact 去重，待办这条链路原来漏了。
  // 实测：随口说 4 次「想去爬山」，记录页就出现 4 条一模一样；「我要出差」和
  // 「我要出差三天」也各建一条。真实用户重复说是常态，一天下来列表直接烂掉。
  // 判据两条：标题相同或互为子串（「我要出差」⊂「我要出差三天」），
  // 且时间相同或都空 / 相差 5 分钟内 —— 才算同一件事。
  const nearTitle = (a: string, b: string) =>
    a === b || (a.length > 1 && b.includes(a)) || (b.length > 1 && a.includes(b))
  const dup = list.find(x => {
    if (x.status !== 'pending') return false
    const t = String(x.title || '').trim()
    if (!t || !nearTitle(t, clean)) return false
    if (remindAt && x.remindAt) return Math.abs(x.remindAt - remindAt) < 5 * 60 * 1000
    return !remindAt && !x.remindAt
  })
  if (dup) return dup

  list.push(r)
  saveReminders(list)
  // 让它「替你盯着」：写一条猫口吻的记忆，之后聊天能自然提起。
  // 失败不影响建待办本身。
  try {
    // 口吻按"归属那只猫"的人格走，不是全局人格——多猫家庭每只猫性格不同
    const owner = groupCats.value.find(c => c.id === ownerId)
    const ownerPersona = owner?.persona || personaId
    rememberWatching(ownerId, watchingText(clean, ownerPersona), r.id, clean)
  } catch { /* 记忆写入失败不影响待办 */ }
  // 调度失败不影响对话主流程（插件缺失时内部已自动降级）
  scheduleReminder(r).catch(() => {})
  return r
}

/** 误建待办的一键撤销：删掉那条提醒 + 取消系统闹钟（气泡下「记错了？撤销」） */
function undoTodo(m: Msg) {
  if (!m.todoId || m.todoUndone) return
  try {
    const list = loadReminders()
    const hit = list.find(r => r.id === m.todoId)
    if (hit) {
      if (hit.notifyId) cancelReminder(hit.notifyId).catch(() => {})
      saveReminders(list.filter(r => r.id !== m.todoId))
    }
  } catch { /* 忽略 */ }
  m.todoUndone = true
  showToast(say('toast.t050'))
}

/** 医嘱引导的次级出口：只建一条普通用药提醒（不记剂量、不挂处方卡） */
function makeRxOnlyReminder(m: Msg) {
  if (!m.rxAt || m.rxReminded) return
  try {
    const title = say('chat.rxOnlyTitle')
    const petId = m.speakerId || activePetId() || undefined
    const list = loadReminders()
    const dup = list.find(r => r.title === title && r.status === 'pending' && Math.abs((r.remindAt || 0) - (m.rxAt as number)) < 60000 && (r.petId || '') === (petId || ''))
    if (!dup) {
      const r: Reminder = {
        id: 'r_' + Date.now() + '_' + Math.floor(Math.random() * 10000),
        title,
        originalText: '',
        timeText: formatAt(m.rxAt),
        remindAt: m.rxAt,
        createdAt: Date.now(),
        status: 'pending',
        repeat: 'none',
        category: 'medicine',
        important: false,
        source: 'manual',
        petId
      }
      list.push(r)
      saveReminders(list)
      scheduleReminder(r).catch(() => {})
    }
  } catch { /* 忽略 */ }
  m.rxReminded = true
  showToast(say('toast.t044'))
}

/** 这句是不是「医嘱 / 用药 / 复诊」类指令（而不是普通待办或闲聊）。
 *  第 7 轮 iOS 简体复验 major：「每天早晚各喂一次速诺 50mg，两周后复查」被
 *  extractTodoByRules 抽成一条「就这一次 / 其它」的待办，和「记医嘱」自动排的
 *  吃药、复查提醒重复还互相矛盾。根因在 todo-engine 把句里的时间片段当成了
 *  一次性安排；这里在下单前加护栏，这类句子不再进待办（也不反问"啥时候"）。
 *  判据：必须有医疗语义（药名/剂型/复查）+ 剂量/频次/复诊等 regimen 信号；
 *  问句和已完成陈述放过；提到猫粮/罐头/零食等食物的不进（避免「每天喂三粒冻干」
 *  被「几粒」误伤）。纯字符串规则，简繁都覆盖，不依赖网络。 */
function looksLikeRxInstruction(text: string): boolean {
  const s = String(text || '').trim()
  if (!s) return false
  // 问句（怎么吃/能吃多少/要不要复查）是在问用法，不是在下医嘱，交回原链路
  if (/[?？]\s*$/.test(s) || /(吗|嗎|呢)$/.test(s)) return false
  if (/怎么|怎麼|怎样|怎樣|如何|多少|能不能|可不可以|要不要|是否|多久|几天|幾天|几点|幾點/.test(s)) return false
  // 已经做完的事（喂过了 / 昨天吃了）不是新安排
  if (/(刚才|剛剛|刚刚|昨天|前天|已经|已經|刚|剛).*(了|过|過)[。.!！~～]*$/.test(s)) return false

  const med = /药|藥|速诺|速諾|阿莫西林|抗生素|消炎|止痛|驱虫|驅蟲|益生菌|处方|處方|医嘱|醫囑|剂量|劑量|疗程|療程|胶囊|膠囊/.test(s)
  const food = /猫粮|貓糧|罐头|罐頭|零食|冻干|凍乾|猫条|貓條|主食|狗粮|狗糧|湿粮|濕糧|肉|鱼|魚|饭|飯/.test(s)
  if (!med && food) return false
  const hardDose = /\d+(?:\.\d+)?\s*(?:mg|毫克|mcg|μg|ug|iu|单位|單位|万单位|萬單位)/i.test(s)
  const pill = /(?:半|[一二两兩三四五六\d])\s*(?:片|顆|颗|粒|滴)/.test(s)
  const liquid = /\d+(?:\.\d+)?\s*(?:ml|毫升|g(?![a-z])|克)/i.test(s)
  const dose = hardDose || pill || liquid
  const schedule = /每天|每日|早晚|一天|一日|每\s*[0-9一二两兩三]\s*(?:个?小时|個?小時|天|日|次)|隔天|隔日|每周|每週|一周|一週|两周|兩周|两週|兩週|[0-9一二两兩三四五六]\s*(?:天|日|周|週|个?月|個月)/.test(s)
  const recheck = /复查|復查|复诊|複診|回诊|回診/.test(s)
  const take = /喂|餵|吃|服|滴|涂|塗|抹|外用|注射|打针|打針/.test(s)
  const directive = /记得|記得|提醒|别忘了|別忘了|别忘|別忘|按时|按時|按医嘱|按醫囑|遵医嘱|遵醫囑|每次|应该|應該|需要|要|得/.test(s)

  if (med && (dose || schedule || recheck)) return true
  if (med && take && directive) return true
  if (dose && (take || schedule)) return true
  if (recheck && schedule) return true
  return false
}

/** 医嘱引导话术：简繁各一份（写在页内，不动 locale 文件）。 */
const RX_GUIDE_HANS = '这像是用药/复诊的医嘱，我先不把它当普通待办记。点「＋ → 记医嘱」，拍一下医嘱单，吃药和复查会自动排进提醒。'
const RX_GUIDE_HANT = '這像是用藥／複診的醫囑，我先不把它當一般待辦記。點「＋ → 記醫囑」，拍一下醫囑單，吃藥和複診會自動排進提醒。'
function rxGuideText(): string {
  return currentLocale() === 'zh-Hant' ? RX_GUIDE_HANT : RX_GUIDE_HANS
}

/** 健康观察引导话术：简繁各一份（照 rxGuide 的写法放页内）。 */
const HEALTH_GUIDE_HANS = '听着不太对劲，别只记在聊天里。点「＋ → 健康记录」，我把刚才那句带过去，点几下就能记下来；出现尿不出、张嘴呼吸这类情况，页面会直接标红。'
const HEALTH_GUIDE_HANT = '聽著不太對勁，別只記在聊天裡。點「＋ → 健康記錄」，我把剛才那句帶過去，點幾下就能記下來；出現尿不出、張嘴呼吸這類情況，頁面會直接標紅。'
function healthGuideText(): string {
  return currentLocale() === 'zh-Hant' ? HEALTH_GUIDE_HANT : HEALTH_GUIDE_HANS
}

/** 发消息后调用：规则识别 → 有时间就入库调度，没时间就反问补全 */
function detectTodo(userText: string): TodoTurn {
  // 客户实测踩到的坑：问「你还记得我家猫怕打雷吗」被当成待办，
  // 猫回「啥时候啊？给个准话。」——完全答非所问。
  // 回忆类问句一律不进待办识别，先让对话正常走。
  const q = String(userText || '')
  // 本地数据查询（这个月花了多少 / 上次吐是什么时候 / 明天有什么提醒…）不是待办，交给回复链路的本地查询分支
  if (isLocalQuery(q)) return {}
  if (/记得|说过|之前|刚才|上次/.test(q) && /吗[？?]?$|呢[？?]?$|[？?]$/.test(q)) return {}
  // 医嘱类指令：不建普通待办，改为引导去「记医嘱」（避免与医嘱提醒重复/矛盾）
  // 先于「症状」判：带药名/剂量的句子（「不吃药，每天半片」）不该被「不吃」抢走。
  if (looksLikeRxInstruction(q)) {
    awaitingTimeFor = null
    // 原句存一下：医嘱页 onLoad 时预填到原文框，用户不用重新敲一遍
    try { uni.setStorageSync('cat_rx_prefill_v1', q) } catch { /* 忽略 */ }
    // 句子里解析得出未来时间 → 气泡下给次级出口「只记个提醒（不记剂量）」，尊重只想被提醒的人
    const when = matchChineseColloquial(q, new Date())
    const future = when && when.date.getTime() > Date.now() ? when : null
    return { rxGuide: rxGuideText(), ...(future ? { rxAt: future.date.getTime(), rxTimeText: future.text } : {}) }
  }

  // 猫状态不对（蔫 / 只吃几口 / 吐 / 拉稀…）：不建待办，改引导去「记观察」，原句带过去。
  // 实测「汤圆今天有点蔫，罐头只吃了几口」原来被动作表里的名词「罐头」+「今天」判成待办，
  // 抽出「罐头只吃了几口」；该去的是「记观察」。放在「过去时」之前：「汤圆今天吐了」也算。
  if (looksLikeHealthReport(q, groupCats.value.map(c => c.name))) {
    awaitingTimeFor = null
    try { uni.setStorageSync('cat_health_prefill_v1', q.slice(0, 180)) } catch { /* 忽略 */ }
    return { healthGuide: healthGuideText() }
  }

  // 情绪倾诉不是待办：「被老板骂了心里堵得慌」被当成"记住这事"→ 尾巴冒出"行我记着了"，
  // 打断共情。这类句子交给共情链路，不进提醒识别。
  if (turnOwnerMood === 'down') return {}
  // 已经发生的事不是待办：「我昨天带它去打疫苗了」被当成待办→ 反问"啥时候"，
  // 完全答非所问。带明确过去时间 + 句尾"了"的，是陈述不是安排。
  if (/(昨天|上周|前几天|今天).*了$/.test(q)) return {}

  // 上一轮反问补全：用户这句只给了时间 → 直接补齐，不重复走识别
  if (awaitingTimeFor) {
    const t = matchChineseColloquial(userText, new Date())
    if (t) {
      const r = createReminder(awaitingTimeFor, userText, t.text, t.date.getTime())
      awaitingTimeFor = null
      return { confirmLine: '行，我记着了。', todoId: r.id }
    }
    awaitingTimeFor = null
  }

  const ex = extractTodoByRules(userText)
  if (!ex || !ex.is_todo) return {}

  if (ex.remind_at == null || ex.remind_at <= 0) {
    awaitingTimeFor = ex.title
    return { askTime: true }
  }
  const r = createReminder(ex.title, userText, ex.time_text, ex.remind_at)
  return { confirmLine: '行，我记着了。', todoId: r.id }
}

/** 猫味提醒台词：按隐藏人格选一句，复用猫的语气，不做系统冷通知 */
const REMINDER_LINES: Record<string, string[]> = {
  p001: ['说好的{title}呢？我可没耐心催第二遍。', '哼，{title}这事你倒是记得挺随便。'],
  p002: ['{title}！本喵的戏都演到第三幕了。', '观众都散了，你的{title}还没影。'],
  p003: ['才不是等你呢……{title}你自己看着办。', '{title}？我提醒你一下，顺便而已。'],
  p004: ['{title}还来得及，慢慢来，我陪着你。', '别忘了{title}哦，我知道你最近挺累的。'],
  p005: ['那个……{title}，是不是、是不是该做了……', '我、我只是顺便提一句{title}。'],
  p006: ['{title}，准了，立刻去办。', '本喵罩着你，但{title}不许拖。'],
  p007: ['{title}？对了顺便说，昨天那条鱼也不见了。', '说回{title}——哎呀我又跑题了。'],
  p008: ['{title}像月光一样，落在我没等到你的窗台。', '影子都替我记着{title}。']
}

function pickReminderLine(r: Reminder): string {
  const pool = REMINDER_LINES[personaId] || REMINDER_LINES.p001
  const base = pool[Math.floor(Math.random() * pool.length)]
  return '「' + base.replace(/\{title\}/g, r.title || '那件事') + '」'
}

function isDue(r: Reminder, nowMs: number): boolean {
  // snoozed 也要能到点（「明天吧」改了 remindAt 后状态是 snoozed）；
  // 已 fired / done / cancelled 不再弹。
  // 疗程结束的（吃满 7 天的药）也不再弹，否则药停了还会突然冒一句
  if (isExpiredReminder(r, nowMs)) return false
  return !!r && (r.status === 'pending' || r.status === 'snoozed') &&
    typeof r.remindAt === 'number' && r.remindAt > 0 && r.remindAt <= nowMs
}

/** onLoad/onShow：检查到点提醒；notifyId 来自通知点击，优先匹配它 */
function checkDueReminders(notifyId: string | null) {
  const nowMs = Date.now()
  const list = loadReminders()
  // 多猫：只弹当前猫的提醒。以前带 `!r.petId ||` 兜底，缺 petId 的提醒会在所有猫的页面响。
  const petId = activePetId()
  const pool = petId ? list.filter(r => r.petId === petId) : list
  let due: Reminder | null = null
  if (notifyId) {
    // 通知可能属于另一只猫：先在**全量**里按 id 找，找到就切过去，
    // 否则用户点 A 猫的喂药提醒，进来看到的是 B 猫，弹层还静默不出现。
    const anyHit = list.find(r => r.id === notifyId)
    if (anyHit && anyHit.petId && anyHit.petId !== petId) {
      try {
        setActivePet(anyHit.petId)
        location.reload()
        return
      } catch (e) { console.warn('[reminder] 切猫失败', e) }
    }
    const hit = pool.find(r => r.id === notifyId && isDue(r, nowMs))
    if (hit) due = hit
  }
  if (!due) {
    const hit = pool.find(r => isDue(r, nowMs))
    if (hit) due = hit
  }
  if (!due) return

  // 先标记 fired 再写回，避免 onLoad/onShow 重复弹同一条
  due.status = 'fired'
  saveReminders(list)
  showDueBubble(due)
}

function showDueBubble(r: Reminder) {
  messages.value.push({ id: ++seq, type: 'divider', text: '今天 · 它想起了一件事' })
  const id = ++seq
  messages.value.push({
    id,
    type: 'cat',
    text: pickReminderLine(r),
    time: now(),
    col: ++column,
    emo: '记仇',
    reminderId: r.id,
    entryId: r.entryId,
    actions: true,
    memoryHint: pickMemoryHint(r.title || '')
  })
  setLife(id, 'in')
  setTimeout(() => setLife(id, null), 700)
  scrollToBottom()
}

function pushCatLine(line: string) {
  const who = pickSpeaker('')
  const id = ++seq
  // {n} 是"我是谁"那类台词的名字占位：所有猫台词都从这一个出口上屏，
  // 在这里统一填成说话那只猫的名字，其他地方就不用各自记得替换。
  const txt = String(line || '').replace(/\{n\}/g, who.name || petName.value || '')
  messages.value.push({
    id, type: 'cat', text: txt, time: now(),
    col: ++column, emo: mood.value.label,
    memoryHint: pickMemoryHint(line, who.id),
    speakerId: who.id, speakerName: who.name, speakerTone: who.tone
  })
  setLife(id, 'in')
  setTimeout(() => setLife(id, null), 700)
  scrollToBottom()
}

/* ===== P1-2：记忆锚点 + 隔天回响 ===== */

/** 老用户的历史气泡：缺锚点的按台词补一次（写回后固定，不再跳动） */
function ensureMemoryHints() {
  messages.value.forEach(m => {
    if (m.type === 'cat' && !m.memoryHint) m.memoryHint = pickMemoryHint(m.text || '')
  })
}

const LAST_OPEN_KEY = 'cat_last_open_v1'
function dateStamp(d = new Date()): string {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
}

/** 隔天回响只读"这一只"的记忆（用统一入口，不再直接读老 key 串味） */
function readMemoryTexts(): string[] {
  return readMemories(activePetId() || 'legacy').map(m => String(m.text || '')).filter(Boolean)
}

/** 从记忆里挑一条最贴近的回响；没有任何真实记忆就返回 null（不编旧账） */
function pickEcho(): { hint: string; text: string } | null {
  const mems = readMemoryTexts()
  if (!mems.length) return null
  const t = mems[Math.floor(Math.random() * mems.length)]
  if (/洗|澡|周末|答应/.test(t)) return ECHO_PRESETS[0]
  if (/罐|鱼|吃|食/.test(t)) return ECHO_PRESETS[1]
  if (/黑|夜|灯/.test(t)) return ECHO_PRESETS[2]
  if (/夸|可爱|好看|漂亮/.test(t)) return ECHO_PRESETS[3]
  return null
}

/** onLoad/onShow：隔天（上次日期 < 今天）自动插一条带记忆锚点的回响气泡 */
function checkNextDayEcho() {
  try {
    const store = (globalThis as any).localStorage
    if (!store) return
    const today = dateStamp()
    const last = store.getItem(LAST_OPEN_KEY)
    if (!last) { store.setItem(LAST_OPEN_KEY, today); return }  // 首次打开：只写今天
    if (last >= today) return                                  // 同一天 / 时钟回拨：不插
    store.setItem(LAST_OPEN_KEY, today)

    const echo = pickEcho()
    if (!echo) return
    messages.value.push({ id: ++seq, type: 'divider', text: '隔天 · 它翻出了旧账' })
    const id = ++seq
    messages.value.push({
      id,
      type: 'cat',
      text: echo.text,
      time: now(),
      col: ++column,
      emo: '记仇',
      memoryHint: echo.hint
    })
    setLife(id, 'in')
    setTimeout(() => setLife(id, null), 700)
    scrollToBottom()
  } catch { /* 隐私模式：跳过回响，不影响主流程 */ }
}

type ReminderAction = 'done' | 'snooze' | 'known'

/** 操作胶囊：好了 / 明天吧 / 知道了 */
function onReminderAction(m: Msg, action: ReminderAction) {
  const list = loadReminders()
  const r = list.find(x => x && x.id === m.reminderId)
  if (!r) return
  m.actions = false

  if (action === 'done') {
    r.status = 'done'
    saveReminders(list)
    try {
      // 按待办归属猫清理，不是当前猫——否则 A 猫盯的事办完了，B 猫还在催
      const pid = r.petId || activePetId() || 'legacy'
      const owner = groupCats.value.find(c => c.id === pid)
      resolveWatching(pid, r.id, watchingText(r.title, owner?.persona || personaId, true))
    } catch { /* 记忆清理失败不影响待办 */ }
    pushCatLine('哼，这才对。')
  } else if (action === 'snooze') {
    const base = Math.max(typeof r.remindAt === 'number' && r.remindAt > 0 ? r.remindAt : 0, Date.now())
    r.remindAt = base + 24 * 60 * 60 * 1000
    r.timeText = '明天'
    r.status = 'pending'
    saveReminders(list)
    scheduleReminder(r).catch(() => {})
    pushCatLine('又放我鸽子……')
  } else {
    r.status = 'fired'
    saveReminders(list)
  }
}

/* ============ 真 AI：按设置页选择的引擎路由，失败静默降级到上下文接话 ============ */

/**
 * 读最近 5 轮对话。关键改动：每条猫消息都带上说话人。
 *
 * 群聊共享聊天记录（SillyTavern 也是这样），但每只猫必须能分清
 * "哪句是我说的、哪句是别的猫说的" —— 否则它会把自己当成 B，
 * 接着 B 的话往下说，这正是"串味"的另一半原因。
 */
/** 超出上下文窗口的旧对话：滚动压缩摘要（localStorage 持久化；只存最近 20 短句 ≤1000 字） */
const CHAT_SUMMARY_KEY = 'cat_chat_summary_v1'
type RollingSummary = { lines: string[]; uptoId: number; blob?: string }
function readRollingSummary(): RollingSummary {
  try {
    const raw = localStorage.getItem(CHAT_SUMMARY_KEY)
    if (!raw) return { lines: [], uptoId: 0, blob: '' }
    const j = JSON.parse(raw)
    return {
      lines: Array.isArray(j?.lines) ? j.lines.map((x: any) => String(x)).filter(Boolean) : [],
      uptoId: Number(j?.uptoId) || 0,
      blob: typeof j?.blob === 'string' ? j.blob : ''
    }
  } catch { return { lines: [], uptoId: 0, blob: '' } }
}
function writeRollingSummary(v: RollingSummary) {
  try { localStorage.setItem(CHAT_SUMMARY_KEY, JSON.stringify({ lines: v.lines, uptoId: v.uptoId, blob: v.blob || '' })) } catch { /* 隐私模式忽略 */ }
}
/** 拼成进 prompt 的旧摘要文本：更早的 blob 在前，最近 8 行细节在后；总长 ≤1000 字（先裁 blob，保最新） */
function rollingSummaryText(st: RollingSummary): string {
  const lines = st.lines || []
  const l = lines.join('；')
  const b0 = String(st.blob || '').trim()
  let out = b0 ? '〔更早〕' + b0 + '；' + l : l
  if (out.length > 1000) {
    const room = Math.max(0, 1000 - l.length - 5)
    const b = b0.slice(-room)
    out = (b ? '〔更早〕' + b + '；' : '') + l
    if (out.length > 1000) out = out.slice(-1000)
  }
  return out
}
function currentSummaryText(): string {
  try { return rollingSummaryText(readRollingSummary()) } catch { return '' }
}

/* ---------- 2) 摘要再压缩：超 18 行时把最旧的若干行并进 blob（云端廉价调用；失败走规则兜底） ---------- */
let summaryCompacting = false
async function compactRollingSummary(): Promise<void> {
  if (summaryCompacting) return
  const st = readRollingSummary()
  if (st.lines.length <= 18) return
  const keep = 8
  const cut = st.lines.length - keep
  const oldest = st.lines.slice(0, cut)
  const tail = st.lines.slice(cut)
  const blob0 = String(st.blob || '').trim()
  let nextBlob = ''
  try {
    const ec = loadEngine()
    if (ec.engine === 'cloud' && ec.apiKey) {
      summaryCompacting = true
      try {
        const sys = '你是聊天摘要压缩器。把「已有摘要」和「新增旧对话摘要」合并成一段不超过 160 字的中文摘要。' +
          '必须保留：主人和猫之间重要的事实、约定、偏好、健康或生活事件、没做完的事；用第三人称平实叙述；' +
          '不要编造；只输出摘要正文，不要标题、引号、列表。'
        const user = '已有摘要：' + (blob0 || '（无）') + '\n新增旧对话摘要：\n' + oldest.join('\n')
        const out = await generate({
          userText: user, petName: '摘要', addressName: '', persona: '', mood: '', intimacy: 0, history: [],
          systemPrompt: sys
        }, 260, 'cloud')
        const t = String(out || '').replace(/\s+/g, ' ').trim().replace(/^["“「]|["”」]$/g, '')
        if (t && /[\u4e00-\u9fa5]/.test(t)) nextBlob = t.slice(0, 220)
      } finally { summaryCompacting = false }
    }
  } catch { /* 网络/超时/解析失败 → 下面规则兜底 */ }
  if (!nextBlob) {
    const raw = (blob0 ? blob0 + '；' : '') + oldest.join('；')
    nextBlob = raw.length > 420 ? raw.slice(-420) : raw
  }
  // 等待期间若又有新行写进来（并发/群聊）：保留它们，只摘掉本次处理掉的 cut 行
  const now = readRollingSummary()
  const dropN = Math.min(now.lines.length, cut)
  const remain = now.lines.slice(dropN)
  // 严格保证：本次 keep 的最新行不会因 dropN 偏差被误删（now.lines 末尾至少保留 tail）
  const safeRemain = remain.length >= Math.min(tail.length, now.lines.length) ? remain : now.lines.slice(now.lines.length - Math.min(tail.length, now.lines.length))
  writeRollingSummary({ lines: safeRemain, uptoId: now.uptoId, blob: nextBlob })
}

/* ---------- 3) 历史相关召回：从窗口外旧轮次里找和当前话头相关的 3 条 ---------- */
const RECALL_STOP = '的了呢吗吧啊呀哦嗯是在有没就都很也还又把这那哪个些么什怎怎样会能可以要我想说你他她它们咱'
const RECALL_GENERIC = ['今天', '明天', '昨天', '现在', '时候', '刚才', '真的', '可以', '知道', '觉得', '喜欢', '一个', '这个', '那个']
function recallTerms(q: string): string[] {
  const out = new Set<string>()
  const s = String(q || '').toLowerCase()
  for (const w of s.match(/[a-z0-9]{2,}/g) || []) out.add(w)
  for (const run of s.match(/[\u4e00-\u9fff]+/g) || []) {
    for (let i = 0; i + 1 < run.length; i++) {
      const a = run[i], b = run[i + 1]
      if (RECALL_STOP.includes(a) || RECALL_STOP.includes(b)) continue
      out.add(a + b)
    }
  }
  return [...out].slice(0, 24)
}
function recallOldTurns(oldTurns: Array<{ user: string; cat: string; catName?: string }>, query: string): string[] {
  const q = String(query || '').trim()
  if (!q || q.length < 2 || !oldTurns.length) return []
  const terms = recallTerms(q)
  if (!terms.length) return []
  const strong = terms.filter(t => !RECALL_GENERIC.includes(t))
  const use = strong.length ? strong : terms
  const need = use.length >= 2 ? 2 : 1
  const pool = oldTurns.slice(-400)
  const scored: Array<{ s: number; i: number }> = []
  for (let i = 0; i < pool.length; i++) {
    const t = pool[i]
    const blob = (String(t.user || '') + ' ' + String(t.cat || '')).toLowerCase()
    if (!blob.trim()) continue
    let sc = 0
    for (const term of use) if (blob.includes(term)) sc++
    if (sc >= need) scored.push({ s: sc, i })
  }
  scored.sort((a, b) => b.s - a.s || b.i - a.i)
  return scored.slice(0, 3).map(x => {
    const t = pool[x.i]
    const u = String(t.user || '').replace(/\s+/g, ' ').trim().slice(0, 60)
    const c = String(t.cat || '').replace(/\s+/g, ' ').trim().slice(0, 90)
    const who = t.catName ? '「' + t.catName + '」说' : '你回'
    return '主人说「' + (u || '…') + '」，' + who + '「' + (c || '…') + '」'
  })
}
/** 一轮旧对话压成一行短摘要（主人 26 字 + 猫 34 字，去掉换行） */
function digestTurnForSummary(t: { user: string; cat: string }): string {
  const u = String(t.user || '').replace(/\s+/g, ' ').trim().slice(0, 26)
  const c = String(t.cat || '').replace(/\s+/g, ' ').trim().slice(0, 34)
  if (!u && !c) return ''
  return '主人：' + (u || '…') + ' → 猫：' + (c || '…')
}

type ChatTurn = { user: string; cat: string; catName?: string; endId: number }
/** 把 messages 归并成「主人一句 + 猫回一句」的轮次（群聊多猫串接成同一轮，保留说话人） */
function collectAllTurns(): ChatTurn[] {
  const turnsAll: ChatTurn[] = []
  let cur: ChatTurn = { user: '', cat: '', catName: '', endId: 0 }
  for (const m of messages.value) {
    if (m.type !== 'me' && m.type !== 'cat') continue
    if (m.type === 'me') {
      if (cur.user || cur.cat) turnsAll.push(cur)
      cur = { user: cleanAIText(m.text || ''), cat: '', catName: '', endId: m.id }
    } else {
      // 多只猫连着说时，保留每句的作者，用分号串起来（同一条 user 轮次内）
      const who = m.speakerName || petName.value
      const line = cleanAIText(m.text || '')
      if (cur.cat) {
        cur.cat = cur.cat + '；' + (who !== (cur.catName || '') ? '[' + who + ']' : '') + line
        cur.catName = ''
      } else {
        cur.cat = line
        cur.catName = who
      }
    }
    cur.endId = m.id
  }
  if (cur.user || cur.cat) turnsAll.push(cur)
  return turnsAll
}

function buildHistory(userText?: string): { turns: { user: string; cat: string; catName?: string }[]; summary: string; recalled: string[] } {
  const lim = getContextLimits()
  const turnsAll = collectAllTurns()

  // 统一口径（services/chat-limits.ts，设置页可切 标准/深聊/极致）：
  // 最近 lim.rounds 轮 + 单轮字数上限 + 总字数 / token 双预算；从最新一轮往前装，超了丢最旧。
  const startIdx = Math.max(0, turnsAll.length - lim.rounds)
  let total = 0, tokens = 0
  const kept: { user: string; cat: string; catName?: string }[] = []
  let firstKeptIdx = turnsAll.length
  for (let i = turnsAll.length - 1; i >= startIdx; i--) {
    const src = turnsAll[i]
    const it = {
      user: String(src.user || '').slice(0, lim.userChars),
      cat: String(src.cat || '').slice(0, lim.catChars),
      catName: src.catName
    }
    const len = it.user.length + it.cat.length
    const tk = estimateTokens(it.user) + estimateTokens(it.cat) + 8
    if (kept.length && (total + len > lim.totalChars || tokens + tk > lim.tokenBudget)) break
    kept.unshift(it)
    total += len
    tokens += tk
    firstKeptIdx = i
  }
  const droppedTurns = turnsAll.slice(0, firstKeptIdx)

  // 滚动摘要：把被窗口丢掉的旧轮次压成短句持久化（已经压过的 uptoId 之前的轮次不再重复）
  let summary = ''
  let blob = ''
  let lines: string[] = []
  try {
    const saved = readRollingSummary()
    lines = saved.lines.slice()
    blob = String(saved.blob || '')
    const fresh = droppedTurns.filter(t => t.endId > saved.uptoId)
    if (fresh.length) {
      const add = fresh.slice(-8).map(t => digestTurnForSummary(t)).filter(Boolean)
      lines = lines.concat(add)
      if (lines.length > 20) lines = lines.slice(-20)
      writeRollingSummary({ lines, uptoId: Math.max(saved.uptoId, ...fresh.map(t => t.endId)), blob })
    }
    summary = rollingSummaryText({ lines, uptoId: saved.uptoId, blob })
  } catch { summary = '' }

  // 历史相关召回：窗口外的旧轮次里，有和当前这句相关的事就捞 1-3 条带上（只作参考，别硬提）
  const recalled = recallOldTurns(droppedTurns, userText || '')
  return { turns: kept, summary, recalled }
}

/**
 * 台词清洗：去思考标签 / 压段内空白 / 去首尾引号 / 最多 3 段 / 限长 REPLY_HARD_CHARS 字（chat-limits.ts）。
 *
 * 动作描写（如「（耳朵抖抖）」）不再粗暴删掉——那是人格的一部分，
 * SillyTavern / Character.ai 都把动作当作角色表达保留。
 * 但语音只念台词，不念动作：speechOnly() 负责分离。
 */
function cleanAIText(raw: any): string {
  if (typeof raw !== 'string') return ''
  let s = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/<\/?think>/gi, '')
  // 小模型偶尔吐 markdown 加粗/代码符（**台词**、`台词`），气泡里会原样显示星号
  s = s.replace(/\*+([^*]{1,60})\*+/g, '$1').replace(/`+([^`]{1,60})`+/g, '$1')
  // 小模型会把 prompt 里的历史复述出来，吐成「（抬眼）；[橘子]都别急」这种拼接。
  // 只保留第一段，把后面带猫名标注的续写全砍掉。
  s = s.replace(/[；;]\s*\[[^\]]{1,8}\][\s\S]*$/, '')
  s = s.replace(/\[[^\]]{1,8}\][^，。！？]{0,30}$/, '')
  s = stripInternalMarks(s)
  // 允许最多 REPLY_MAX_PARAS 段（换行分开的小点/两句话）：段内多余空白压成单空格，空行去掉
  const paras = s.split(/\r?\n/).map(x => x.replace(/\s+/g, ' ').trim()).filter(Boolean)
  s = paras.slice(0, REPLY_MAX_PARAS).join('\n')
  // 首尾引号逐段清（模型有时每个小点都加引号）
  s = s.split('\n').map(x => x.replace(/^[「『"'“”]+/, '').replace(/[」』"'“”]+$/, '').trim()).filter(Boolean).join('\n')
  return s.slice(0, REPLY_HARD_CHARS).trim()
}

/** 给语音用的纯台词：去掉括号动作和星号旁白，免得念出「（耳朵抖抖）」露馅 */
function speechOnly(raw: any): string {
  return String(raw || '')
    .replace(/[（(][^）)]{1,16}[）)]/g, '')
    .replace(/\*[^*]{1,24}\*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * 调本机模型服务生成一句真台词；任何失败（未启动 / 网络 / 超时）都抛出，
 * 由上层 triggerReply 兜底到上下文接话。
 */
/** 本会话里模型是否已经确认连不上。
 *  接话如果每次都去等一个注定失败的请求，等回来时用户早就翻页了 ——
 *  实测同一条消息有时 6 秒内只冒出一只猫，就是这么被拖没的。 */
let aiDown = false
/** 掉线后的重试时间点：别每条消息都白等一次超时，但也不能一掉线就再也不试 */
let aiRetryAt = 0

async function generateLineWithAI(
  userText: string,
  speaker?: CatSpeaker,
  peer?: { name: string; line: string },
  hint?: string,
  forceEngine?: 'local-device' | 'cloud' | 'local',
  onPartial?: (clean: string) => void
): Promise<string> {
  // 群聊接话：把上一只猫的话作为"同伴说的"，让这只猫回的是它，而不是主人。
  // 原来 peer 存在时 userText 被整段丢掉 —— 模型只知道"同伴说了什么"，
  // 不知道主人到底在聊什么，接话自然接不到点上。现在两句都给它。
  const promptText = peer
    ? (userText ? '主人刚才说「' + userText + '」。' : '')
      + peer.name + '接着说「' + peer.line + '」。' + (hint || '你接它一句。')
    : userText
  let histBuilt = buildHistory(promptText)
  // 旧摘要满 18 行以上：先用一次很便宜的云端调用把最旧的几行并进「更早」摘要（无 Key/失败走规则兜底），
  // 再把压缩后的摘要带进本轮 prompt —— 这样聊得再久，旧事也不会被直接挤掉。
  if (readRollingSummary().lines.length > 18) {
    try { await compactRollingSummary() } catch { /* 压缩失败不拦本轮回复 */ }
    histBuilt = { ...histBuilt, summary: currentSummaryText() }
  }
  const history = histBuilt.turns
  const historySummary = histBuilt.summary
  // 云端引擎：历史已经通过标准 messages（user/assistant）带进去了，systemPrompt 里不再重复塞一份，
  // 否则轮数放大后同一段历史要算两遍 token；端侧/本地预览仍放 systemPrompt 里。
  const engNow = forceEngine || loadEngine().engine
  const promptHistory = engNow === 'cloud' ? [] : history
  const catId = speaker?.id || activePetId() || 'legacy'
  // 记忆必须按"这只猫"检索：A 猫的检索里绝不能出现 B 猫的偏好
  const memories = searchMemories(catId, peer ? peer.line : promptText, 4)
  const ownerFacts = searchOwnerMemories(promptText, 3)
  // 家里其他猫只作为"别人家的事"传进去，prompt 里明确不许认领
  const housemates = housematesOf(catId)
    .filter(h => h.facts.length || h.watching.length)
    .map(h => ({ name: h.name, facts: h.facts, watching: h.watching }))
  // 主人最近记的身体情况：让猫知道"被记着"，但只给现象、不给判断
  const healthBrief = healthBriefForCat(catId)
  // 年龄按这只猫算：让它能自然说「本喵都八岁了」
  const ageBrief = ageBriefOf(catId)
  const identityBrief = identityBriefOf(catId)
  const name = speaker ? speaker.name : petName.value
  const persona = speaker ? speaker.persona : personaId
  const text = await generate({
    userText: promptText,
    petName: name,
    addressName: readAddressName(),
    persona,
    mood: mood.value.label,
    intimacy: readIntimacy(catId),
    history,
    historySummary,
    memories,
    ownerFacts,
    housemates,
    partner: peer || undefined,
    systemPrompt: buildCloudSystemPrompt({
      petName: name,
      persona,
      mood: mood.value.label,
      intimacy: readIntimacy(catId),
      addressName: readAddressName(),
      history: promptHistory,
      olderSummary: historySummary,
      recalled: histBuilt.recalled,
      memories,
      ownerFacts,
      housemates,
      partner: peer,
      // 主人倾诉时共情规则压过毒舌人格；本轮所有猫（含接话）共用这一个判定
      ownerMood: turnOwnerMood,
      // 印象只给"倾向"，不说破 —— 真猫不会说"你最近凶过我三次"
      impression: impressionBrief(catId),
      // 健康记录：猫知道被记了什么，但不知道意味着什么（prompt 里写死了禁令）
      healthBrief,
      // 自己的年纪 / 性别·绝育·品种（档案填过才给）
      ageBrief,
      identityBrief
    })
  }, REPLY_MAX_TOKENS, forceEngine, onPartial ? {
    // 流式：云端 SSE 每来一段就清洗后回调（节流 60ms / 累计涨 10 字才发一次）——只在气泡里实时显示
    onDelta: (() => {
      let lastAt = 0, last = ''
      return (acc: string) => {
        const part = cleanAIText(acc).trim()
        if (!part || part === last) return
        const now = Date.now()
        if (now - lastAt < 60 && part.length - last.length < 10) return
        lastAt = now
        last = part
        try { onPartial(part) } catch { /* 忽略 */ }
      }
    })()
  } : undefined)
  const clean = cleanAIText(text)
  if (!clean) throw new Error('AI empty text')
  // 模型偶发吐英文 / 乱码时按脏数据降级到预设台词，不让怪台词进气泡
  if (!/[\u4e00-\u9fa5]/.test(clean)) throw new Error('AI non-Chinese text')
  return fixActionSubject(clean, name, prevSpeakerNames(name))
}

/**
 * 动作描写的主体必须是说话的那只猫。
 * 接话时 prompt 里会带上「黑豆刚才说…」，模型常常顺着写成「（黑豆尾巴一甩）」，
 * 但气泡署名是汤圆，用户看到的就成了"汤圆做出了黑豆的动作"。
 *
 * 只替换「别的猫名 + 身体部位」这一种组合 —— 那是把主体写错了；
 * 「（冲黑豆翻了个白眼）」里出现黑豆是对的（它是我动作的对象），必须保留。
 */
const BODY_PART = '(?:尾巴|耳朵|爪子|爪|眼睛|眼|鼻子|鼻|胡须|胡|额头|脑袋|脑|头|脸|身子|身体|屁股|背|腿|舌)'
function fixActionSubject(line: string, selfName: string, others: string[]): string {
  if (!selfName) return line
  const m = line.match(/^[（(]([^）)]{0,40})[）)]/)
  if (!m) return line
  let inner = m[1]
  for (const other of others) {
    if (!other || other === selfName) continue
    inner = inner.replace(new RegExp(other + '(?=' + BODY_PART + ')', 'g'), selfName)
  }
  if (inner === m[1]) return line
  return line.replace(m[0], '（' + inner + '）')
}

/** 除自己以外的其他猫名，用来纠正动作主体 */
function prevSpeakerNames(selfName: string): string[] {
  return groupCats.value.map(c => c.name).filter(n => n && n !== selfName)
}

/** 情绪连续化：没触发就维持，有明确信号才变（见 nextMood） */
/**
 * 情绪不再每轮随机跳。
 *
 * 参考 Moodweaver 的持久情绪状态：情绪由事件驱动，有惯性。
 * 真人养猫不会因为你多说一句话就从温柔跳到烦躁——那是随机数，不是性格。
 * 这里只在明确信号下才变：夸奖→开心、指责/负面→有点烦、隔了很久→回淡定。
 * 连续多轮没有触发就一直维持当前情绪。
 */
let lastMoodAt = Date.now()
function nextMood(userText: string): Mood {
  const q = String(userText || '')
  const now = Date.now()
  const gapMin = (now - lastMoodAt) / 60000
  const praise = /谢谢|喜欢|爱你|好棒|真乖|厉害|可爱|想你|好不好/.test(q)
  const annoy = /烦|讨厌|滚|闭嘴|吵|蠢|笨|讨厌你|不要你/.test(q)

  let target: Mood | null = null
  if (annoy) target = moods.find(m => m.key === 'grumpy') || null
  else if (praise) target = moods.find(m => m.key === 'happy') || null
  else if (gapMin > 30) target = moods.find(m => m.key === 'calm') || null

  if (target) lastMoodAt = now
  return target || mood.value
}

/**
 * 是否走「AI 深度对话」（全都交给模型，不出应声）。
 *
 * 这里必须同时看两个地方 —— 之前只看 cat_deep_chat_v1，
 * 结果用户在设置页选了「AI 深度对话」(engine=local-device) 也还是走混合模式，
 * 体验和数据都对不上。engine 是用户看得见的那个开关，它优先。
 */
function preferDeepChat(): boolean {
  try {
    if (localStorage.getItem('cat_deep_chat_v1') === '1') return true
    return loadEngine().engine === 'local-device'
  } catch { return false }
}

/**
 * 这句话值不值得让模型想一下。
 *
 * 混合模式的核心分流：
 *   - 纯反应（夸/凶/倾诉/寒暄/一句话是非题）→ 台词库更好也更快。
 *     这些恰恰是 1.5B 最容易翻车的场景（实测「就这？」占 60%）。
 *   - 有具体内容、有信息量的话 → 交给模型，那里它才真的比词库聪明。
 *
 * 这样既不会变成"跟词库聊天"，也不会把每一句都拖成 3 秒。
 */
function worthModel(u: string): boolean {
  const s = String(u || '').trim()
  if (!s || s.length < 6) return false
  const it = detectIntent(s)
  // 这三类手写台词稳定优于 1.5B
  if (it === 'praise' || it === 'negative' || it === 'down') return false
  // 寒暄
  if (/^(?:在吗|在么|在不在|你好|嗨|哈喽|早上好|晚安|早安|我回来了)/.test(s)) return false
  // 一句话是非题，库够用
  if (s.length <= 12 && /[吗呢][？?]?$/.test(s) && it !== 'recall') return false
  return true
}

/** 应声：按人格抽一句短话，模型算完前先让界面有反应 */
function ackLine(persona: string): string {
  const pool = ACKOf()[persona] || ACKOf().p001
  return pickLine(pool, 'ack:' + persona)
}

/**
 * 从主人这句话里挑一个话题词（白名单法，宁可抽不到也不抽错）。
 * 同长度时取靠后的那个 —— 中文里信息通常压在句子后半段。
 */
function topicOf(text: string): string {
  const s = String(text || '')
  const hits = TopicWordsOf()
    .map(w => ({ w, i: s.indexOf(w) }))
    .filter(x => x.i >= 0)
    .sort((a, b) => (b.w.length - a.w.length) || (b.i - a.i))
  return hits.length ? hits[0].w : ''
}

/**
 * 回声台词：模型没回来时的降级，比干巴巴的「嗯。」有接住感。
 * 抽不到话题词就返回空串，上层保留原应声。
 */
function echoLine(text: string, persona: string): string {
  const k = topicOf(text)
  if (!k) return ''
  const tpl = ECHOOf()[persona] || ECHOOf().p001
  return tpl[Math.floor(Math.random() * tpl.length)].replace('{k}', k)
}

/**
 * 混合模式的「补话」：用极简 prompt 让端侧模型接一句。
 *
 * 为什么不用完整的 buildCloudSystemPrompt：
 *   实测 0.6B 在 565 token 的完整 prompt 下会把历史复述出来
 *   （吐成「（抬眼）；[橘子]都别急，慢慢说。」），prefill 还要十几秒。
 *   "补一句"只需要接住当下这句话，砍掉八条铁律和全部历史后：
 *   prefill 降到约 150 token，更快、也不再把别人的话当成自己要说的。
 */
async function generateShortLine(userText: string, speaker: CatSpeaker): Promise<string> {
  const p = personaBrief(speaker.persona)
  // 关键：prompt 里绝不能放「说话范例」。
  // 实测 0.6B 会把范例当成标准答案原句照抄（5 条里 3 条是「就这？你自己听听这话」），
  // 温度提到 1.05 也没用 —— 小模型对"示例"的模仿优先于一切指令。
  // 改成纯性格描述（voice 是形容词，不是台词），它就没东西可抄了。
  //
  // 不带历史。实测：88 token 无历史 → 稳定；加 2 轮历史后 → 0.6B 会模仿历史里
  // 甚至把「我接一句」这种残留照抄出来。0.6B 驾驭不了 few-shot，删掉反而更好。
  const hist = ''
  // 格式刻意做成"续写"而不是"下指令"：
  // 实测写成「你接一句」时，0.6B 会把这句话本身当成要输出的内容，
  // 吐出「我接一句：叶子发黄了？」。改成只留一个「你：」等它续，就没东西可抄了。
  // 端侧 0.6B 的 prompt 必须极短（实测 88 token 无历史最稳），
  // 所以年龄只给一个最简形态「9岁」，不给"正当壮年"这类描述。
  const ageShort = ageShortOf(speaker?.id || activePetId() || 'legacy')
  const sys = '你是' + speaker.name + '，一只猫。你的性格：' + p.voice + '。'
    + (ageShort ? '你今年' + ageShort + '。' : '')
    + '说话用一到两个短句，' + REPLY_TARGET_MIN + '-' + REPLY_TARGET_MAX + ' 字；认真问建议时可以讲到 ' + REPLY_LONG_MAX + ' 字，用你自己的语气，像真猫说话。'
    + (hist ? '\n\n之前的对话：\n' + hist : '')
  const text = await generateOnDevice({
    systemPrompt: sys,
    userText: '\n主人：' + userText + '\n你：',
    maxTokens: 180,
    temperature: 1.0
  })
  const clean = cleanAIText(text)
  if (!clean || !/[\u4e00-\u9fa5]/.test(clean)) throw new Error('short line empty')
  return clean
}

/** 模型回来后把应声那条替换成真话（不新增气泡，避免一条消息冒出两句） */
function updateCatLine(id: number, text: string, engine: 'ai' | 'local', degraded = false) {
  const m = messages.value.find(x => x.id === id)
  if (!m || !text) return
  m.text = '「' + text + '」'
  m.speech = speechOnly(text)
  m.engine = engine
  m.pending = false
  m.degraded = degraded
  // 应声 → 真话的替换给个淡入过渡，别硬切（评审 WARN：会闪一下）
  m.justUpdated = true
  setTimeout(() => {
    const mm = messages.value.find(x => x.id === id)
    if (mm) mm.justUpdated = false
  }, 520)
}

async function triggerReply(userText = '', turn: TodoTurn = {}, msgId = 0) {
  const t0 = Date.now()
  const mySeq = ++genSeq
  settlePending()
  /* 本轮待办信号来自 detectTodo 的返回值（每轮独立对象，连发不串，评审 P1-4） */
  const turnConfirmLine = turn.confirmLine || ''
  const turnTodoId = turn.todoId || ''
  const turnRxAt = turn.rxAt || 0
  const turnRxTimeText = turn.rxTimeText || ''
  const turnAskTime = !!turn.askTime
  // 本轮是不是医嘱指令（detectTodo 刚判的）
  const rxGuide = turn.rxGuide || ''
  // 本轮是不是「猫状态不对」→ 引导去记观察（detectTodo 刚判的）
  const healthGuide = turn.healthGuide || ''
  // 医嘱安全层提前判一次：急症/剂量调整句绝不入库成记忆（原来先记再判，会把急症句记成事实）
  const earlyGuard = classifyRxIntent(userText)
  const skipLearn = earlyGuard.intercepted || !!rxGuide
  // 本轮主人情绪定一次，群聊接话全程沿用（不让第二只猫把倾诉当玩笑）
  turnOwnerMood = detectOwnerMood(userText)
  // 首唤醒判断要在模型加载之前问：一旦 generateOnDevice 跑了 load，原生就 ready 了
  firstWake.value = hasNativeRuntime() && !isDeviceWoken()
  waitSeconds.value = 0
  const wakeTimer = firstWake.value
    ? setInterval(() => { waitSeconds.value = Math.floor((Date.now() - t0) / 1000) }, 1000)
    : null
  wakeTimerRef = wakeTimer
  thinking.value = true
  mood.value = nextMood(userText)
  scrollToBottom()

  let line = ''
  let engine: 'ai' | 'local' = 'local'
  let fromCard = false
  let hardBlocked = false
  let degraded = false
  let wikiCite = ''        // 百科 2.0 直答来源
  let wikiEntryId = ''     // 百科 2.0 直答回链词条
  // 群聊：先挑一只猫回应（被 @ 优先，否则轮值）
  let speaker = pickSpeaker(userText)
  // 印象：按事件记一笔。刻意只记明确信号 —— 每句都记会让印象失去分量
  try {
    const it = detectIntent(userText)
    if (it === 'praise') observe(speaker.id, 'praised')
    if (it === 'negative') observe(speaker.id, 'scolded')
    if (isLateNight()) observe(speaker.id, 'overtime')
    if (/喂|猫粮|罐头|医院|疫苗|体检|剪指甲|洗澡|驱虫/.test(userText)) observe(speaker.id, 'cared')
  } catch { /* 印象失败不影响聊天 */ }

  // 这一轮的关系戏：主人骂猫→劝架；主人在比较猫→争宠；其余普通接话
  const sceneInfo: SceneInfo = detectScene(userText)

  // ===== 记忆入库：只记"这一只"的，问句不记，主人的事记给主人 =====
  // 放在调模型之前：这一句如果是在陈述事实，本轮就能被用上。
  // 同时把抽到的主人事实留下来 —— 记进去了还要在当轮说出口，否则主人感觉不到"它听进去了"。
  let justKept = ''
  /** 主人又提了一件已经记过的事：不是"新记下"，而是"记着呢" */
  let alreadyKnown = ''
  if (userText && !hardBlocked && !skipLearn) {
    try {
      const memPets = groupCats.value.map(c => ({ id: c.id, name: c.name }))
      // 只抽一次（原来 extractFacts + learnFromText 各抽一次，双份浪费且容易误判"早就记过"）
      const facts = extractFacts(userText, { petId: speaker.id, pets: memPets })
      const ownerFacts = facts.filter(f => f.owner)
      const petFacts = facts.filter(f => !f.owner)
      const ownerRes = ownerFacts.length ? learnFacts(ownerFacts, userText) : { n: 0, ids: [] as string[] }
      let petN = 0
      let deferred: DraftFact[] = []
      if (petFacts.length) {
        const subj = subjectOf(userText, true)
        if (subj.mode === 'pet' && subj.petId) {
          const mapped = petFacts.map(f => ({ ...f, petId: subj.by === 'named' ? (f.petId || subj.petId) : subj.petId }))
          petN = learnFacts(mapped, userText).n
          if (subj.by === 'named') setTopic(subj.petId)
        } else if (subj.mode === 'ask' && msgId) {
          // 多猫未点名/轮内无主题：不猜归属，出卡让用户选猫后再记
          deferred = petFacts.map(f => ({ text: f.text, kind: f.kind, explicit: !!f.explicit }))
        }
      }
      const own = ownerFacts.map(f => f.text.replace(/^主人/, '').trim())
      if (ownerRes.n + petN > 0) {
        // 只挑短的：长句塞进台词会读起来别扭
        justKept = own.find(t => t.length >= 2 && t.length <= 14) || ''
      } else if (own.length && !deferred.length) {
        // 入库 0 条但抽到了主人事实 → 说明这句早就记过了
        alreadyKnown = own.find(t => t.length >= 2 && t.length <= 14) || ''
      }
      if (deferred.length) attachFactsDraft(msgId, deferred, userText)
    } catch { /* 记忆写入失败不影响聊天 */ }
  }

  // ===== 医嘱安全层：必须在调模型之前 =====
  // ① 急症 / 剂量调整 / 提前停药 → 固定话术，根本不进模型
  // 93 号：百科 2.0 高置信直答（能不能吃/分诊/正常值/时间表/喂养/误区）—— 先于「记观察」引导
  const tryWikiLite = async (text: string): Promise<boolean> => {
    if (!text) return false
    try {
      const w2 = await import('../../services/wiki2')
      if (!w2.v2Enabled()) return false
      let wl = await w2.answerLite(text)
      let canon = ''
      if (!(wl && wl.confidence === 'high' && wl.lead)) {
        // P0-1：症状口语先归一成百科问法（"它最近不太爱吃饭" → "猫不吃饭"），本地/云端都能拿到权威直答
        canon = symptomCanonical(text, groupCats.value.map(c => c.name))
        if (canon) wl = await w2.answerLite(canon)
      }
      if (wl && wl.confidence === 'high' && wl.lead) {
        line = wl.lead
        // 症状报告：答完把「记到健康记录」递到手上（预填原句）
        if (looksLikeHealthReport(text, groupCats.value.map(c => c.name))) {
          try { uni.setStorageSync('cat_health_prefill_v1', String(text).slice(0, 180)) } catch { /* 忽略 */ }
          line = line + ' ' + healthGuideText()
        }
        wikiCite = wl.citation?.org ? ('来自百科 · ' + wl.citation.org) : '来自百科'
        wikiEntryId = wl.entryId || 'human_food_bad'
        hardBlocked = true
        return true
      }
    } catch { /* 懒加载失败：放行原逻辑 */ }
    return false
  }
  const guard = earlyGuard
  /* ②.3 本地查询（账本/症状记录/护理到期/体重/提醒）：放在百科之前。
     不然「最近体重多少」「驱虫什么时候到期」会被百科的泛科普抢走（实测）；急症 guard 仍排最前。 */
  const tryLocalQuery = (): boolean => {
    if (!userText || turnConfirmLine) return false
    try {
      // 本地查询按「当前选中的猫」答（与档案/账单一致）；多猫群聊不再随轮值发言猫切换账本（QA D4）
      const qCat = groupCats.value.find(c => c.id === activePetId()) || speaker
      const hit = answerLocalQuery(userText, {
        petId: qCat.id || activePetId() || 'legacy',
        petName: qCat.name || petName.value || '',
        pets: groupCats.value.map(c => ({ id: c.id, name: c.name }))
      })
      if (hit && hit.text) { line = hit.text; hardBlocked = true; return true }
    } catch { /* 查询异常走原链路 */ }
    return false
  }
  /** 急症要跳的分诊卡：等安全回复气泡真正上屏后再跳（原来 900ms 定时抢在气泡节奏前触发，
   *  onHide 把在途回复作废 → 返回聊天这条用户消息永远没有猫回复）。 */
  let urgentJump: string | null = null
  if (guard.intercepted && guard.reply) {
    line = guard.reply
    hardBlocked = true
    // 93 号：急症直开对应分诊卡（不再跳 42 条列表让用户自己找）
    if (guard.reason === 'emergency' && guard.urgentHit) {
      const hit = guard.urgentHit
      const id = hit.entryId || 'urinary_obstruction'
      urgentJump = '?id=' + encodeURIComponent(id) + '&from=chat-urgent' + (hit.cardId ? '&card=' + encodeURIComponent(hit.cardId) : '')
    }
  } else if (tryLocalQuery()) {
    // 本地数据查询命中：line / hardBlocked 已设好，不调模型、不进百科
  } else if (await tryWikiLite(userText)) {
    // line / wikiCite / wikiEntryId / hardBlocked 已在 tryWikiLite 里设好
  } else if (rxGuide) {
    // 医嘱类指令：不建普通待办，也不进模型，直接回一句引导去「记医嘱」
    line = rxGuide
    hardBlocked = true
  } else if (healthGuide) {
    // 猫状态不对：不进模型、不建待办，直接引导去「记观察」（急症已被上面的 guard 先拦走）
    line = healthGuide
    hardBlocked = true
  } else {
    // ② 卡片查询 → 只做机械日期差；卡片没写就固定话术
    const ans = answerFromCard(userText)
    if (ans.intercepted && ans.reply) {
      line = ans.reply
      fromCard = !!ans.fromCard
      hardBlocked = true
    }
  }


  // ②.4 问性别 / 绝育 / 品种 / 年龄：
  //   · 云端模型可用 → 让模型答（systemPrompt 已注入【你自己（档案里…）】性别/绝育/品种 + 【你自己的年纪】），
  //     语气和人设统一，还能自然接住「你怎么突然问这个」；
  //   · 端侧/本地预览（0.6B 对 prompt 里的档案基本无感）→ 走模板短路，照档案答、不瞎编。
  const askGender = /公猫|母猫|公貓|母貓|男猫|女猫|性别|性別|绝育|絕育|弟弟|妹妹/.test(userText || '')
  const askBreed = /品种|品種|什么猫|什麼貓|啥猫|啥貓|哪种猫|哪種貓/.test(userText || '')
  const askAge = /多大|几岁|幾歲|年龄|年齡|多老|老了|岁数|歲數/.test(userText || '')
  const ecNow = loadEngine()
  const cloudChatOk = ecNow.engine === 'cloud' && !!ecNow.apiKey
  if (!hardBlocked && !line && userText && !cloudChatOk && (askGender || askBreed || askAge)) {
    const profNow = loadCatProfileOf(speaker.id)
    const gWord = profNow.gender === 'male' ? '公猫' : profNow.gender === 'female' ? '母猫' : ''
    const nWord = gWord && profNow.neutered === 'yes' ? '已绝育' : gWord && profNow.neutered === 'no' ? '未绝育' : ''
    const breedNow = String(profNow.breed || '').trim()
    const breedWord = breedNow && breedNow !== 'unknown' ? breedNow : ''
    const ageNow = ageShortOf(speaker.id) || ageStageWord(profNow.age)
    if (askGender || askBreed) {
      const parts: string[] = []
      if (askGender && gWord) parts.push(gWord + (nWord ? '，' + nWord : ''))
      if (askBreed && breedWord) parts.push(breedWord)
      if (askAge && ageNow) parts.push(ageNow)
      if (parts.length) {
        const tpl = pickLine(IDENTITY_TPL[speaker.persona] || IDENTITY_TPL.p001, 'ident:' + speaker.persona)
        line = tpl.replace(/\{x\}/g, parts.join('，'))
        hardBlocked = true
      }
    } else if (askAge && ageNow) {
      const tpl = pickLine(AGE_TPL[speaker.persona] || AGE_TPL.p001, 'age:' + speaker.persona)
      line = tpl.replace(/\{a\}/g, ageNow)
      hardBlocked = true
    }
  }

  // ②.5 问它的怪癖（「你有什么癖好」「你平时爱干嘛」）→ 说自己的，且每只猫不同。
  //      癖好如果只能猫主动提、用户问不出来，那它就只是个彩蛋，不构成"个体差异"。
  if (!hardBlocked && !line && userText && /怪癖|癖好|习惯|爱好|你平时.*(干嘛|做什么|玩什么|喜欢什么)/.test(userText)) {
    const q = quirksOf(speaker.id)
    if (q.length) {
      const T = quirkTpls()
      const tpls = T[speaker.persona] || T.p001
      line = pickLine(tpls, 'quirk:' + speaker.persona + ':' + q[0].text).replace(/\{q\}/g, q[0].text)
      if (q[1]) line += ' 还有，' + q[1].text + '。'
      hardBlocked = true
    }
  }

  // ③-watching 优先：问「我有什么安排 / 我们家有什么安排」必须答盯着的事。
  //  原来放在 ⑤，会被 ③ 的 answerOwnerFact 抢先（"我有什么安排"里的"我"
  //  命中主人事实路径，回一句"哦。"），用户以为猫把待办忘了。
  let pendingModel = false
  let echoUsed = false
  if (!line && !hardBlocked && userText && !turnConfirmLine) {
    const wa = watchingAnswer(userText, speaker)
    if (wa) { line = wa; echoUsed = true }
  }

  // ③-health：主人提到"记了/健康/便便/不舒服"时，猫得知道自己被记着。
  //   不然用户在健康页记了一堆，回聊天问"我今天记了什么"，猫回"嗯？"——很凉。
  //   注意：猫只知道"被记了什么"，不知道那意味着什么，绝不提病名、绝不劝就医。
  if (!line && !hardBlocked && userText && !turnConfirmLine && isHealthTopic(userText)) {
    const catId = speaker?.id || activePetId() || 'legacy'
    const brief = healthBriefForCat(catId)
    if (brief) {
      line = healthAnswerText(brief, speaker?.persona || (personaId as string))
      echoUsed = true
    }
  }

  // ③ 主人自己的事实（我爱吃什么 / 你还记得我吗）→ 用本地记忆直接答
  if (!hardBlocked && !line && userText) {
    const own = answerOwnerFact(userText, speaker)
    if (own) line = own
  }

  // ③-recall：问「还记得…吗」——有这只猫的记忆就用它口气说事实；没记过就坦白说没听过，
  // 不再掉进通用 recall 台词池（新用户第一句「你还记得它怕打雷吗」回「这种事也值得问？」太伤人）。
  if (!hardBlocked && !line && userText && /还记得|還記得|記不記得|记不记得|记得.{0,14}[吗嗎]|記得.{0,14}[嗎嗎]|说过|說過|上次说|上次說|之前说|之前說/.test(userText)) {
    const catId = speaker?.id || activePetId() || 'legacy'
    const mems = searchMemories(catId, userText, 1)
    const p = (speaker?.persona || personaId) as string
    if (mems.length) {
      line = pickLine(RECALL_TPL[p] || RECALL_TPL.p001, 'recall:' + p).replace(/\{m\}/g, mems[0].slice(0, 24))
    } else {
      line = pickLine(RECALL_UNKNOWN[p] || RECALL_UNKNOWN.p001, 'recall0:' + p)
    }
    hardBlocked = true
  }

  // ④ 主人倾诉难过 → 本地确定性共情台词，不进模型。
  // 诊断实证：1.5B 即使把"禁止毒舌"放 prompt 最前面仍回"就这？"，
  // 小模型指令跟随撑不住人格覆盖，只能像主人事实一样走本地规则兜底。
  // 同时禁止群聊接话——否则第二只猫又会按自己人格怼回来。
  if (!hardBlocked && !line && turnOwnerMood === 'down') {
    line = fallbackLine(speaker.persona, 'down')
    hardBlocked = true
  }

  // ④.5 这一轮刚记下主人的一条事实 → 当轮就要说出口
  //      真机实测：记忆入库了，但当轮回的是回声「你说火锅啊……然后呢。」，
  //      接住了词，却没接住"它记住了"这件事 —— 用户当场就觉得是在跟词库聊。
  if (!hardBlocked && !line && justKept) {
    const pool = KEEP_ACK[speaker.persona] || KEEP_ACK.p001
    line = pickLine(pool, 'keep:' + speaker.persona + ':' + justKept).replace(/\{x\}/g, justKept)
    hardBlocked = true
  }

  // ④.55 同一件事又说了一遍 → 「记着呢」，而不是当第一次听说
  if (!hardBlocked && !line && alreadyKnown) {
    const pool = KNOWN_ACK[speaker.persona] || KNOWN_ACK.p001
    line = pickLine(pool, 'known:' + speaker.persona + ':' + alreadyKnown).replace(/\{x\}/g, alreadyKnown)
    hardBlocked = true
  }

  // ④.56 P0-1 本地秒回补位：花费确认（"今天花了 89 块买猫粮"）→ 一句猫格反应（记账胶囊另有渲染）
  if (!hardBlocked && !line && userText && !cloudChatOk && !preferDeepChat()) {
    try {
      const exp = guessExpense(userText)
      if (exp) {
        const T = currentLocale() === 'zh-Hant' ? EXPENSE_ACK_HANT : EXPENSE_ACK
        line = pickLine(T[speaker.persona] || T.p001, 'exp:' + speaker.persona).replace(/\{x\}/g, formatMoney(exp.cents))
        hardBlocked = true
      }
    } catch { /* 忽略 */ }
  }

  // ④.57 P0-1 本地秒回补位：问猫自己的近况（"你今天心情怎么样 / 在干嘛 / 想我没"）
  if (!hardBlocked && !line && userText && !cloudChatOk && !preferDeepChat()) {
    const st = catStateReply(userText, speaker.persona)
    if (st) { line = st; hardBlocked = true }
  }

  // ④.59 P0-1 本地模式遇到答不上来的「真问题」（"猫坐高铁要办什么手续"）→ 诚实说不会 + 指去百科/搜，
  //       不再用回声或冷句糊弄（实测回过"你说高铁啊……然后呢。"）
  if (!hardBlocked && !line && userText && !cloudChatOk && !preferDeepChat() && !turnConfirmLine) {
    const q0 = String(userText).trim()
    const isQ = /[？?]\s*$|[吗麼]\s*$|什么|什麼|怎么办|怎麼辦|怎么样|怎麼樣|怎么|怎麼|怎样|怎樣|为什么|為什麼|为啥|為啥|能不能|可以吗|可以嗎|要不要|多少|多久|多远|多遠|哪|几点|幾點/.test(q0)
    const greetQ = /^(?:在吗|在麼|在么|在不在|你好吗|你好嗎|吃了吗|吃了嗎|睡了吗|睡了嗎|干嘛呢|幹嘛呢|你呢)[？?~!！。]*$/.test(q0)
    if (isQ && !greetQ) {
      const T = currentLocale() === 'zh-Hant' ? UNKNOWN_Q_HANT : UNKNOWN_Q
      line = pickLine(T[speaker.persona] || T.p001, 'uq:' + speaker.persona)
      hardBlocked = true
    }
  }

  // ④.58 主人说「我今天吐了 / 有点难受」→ 关心一句；不能掉进通用台词（实测回过"有意思，继续。"）
  if (!hardBlocked && !line && userText && !cloudChatOk && !preferDeepChat()) {
    const ownSick = /(?:我|俺|本人)(?:今天|刚才|刚刚|有点|好像|突然|这两天)?(?:吐了|呕吐|不太舒服|不舒服|难受|生病|发烧|发烧了|头疼|头痛|肚子疼|拉肚子|感冒|咳嗽|头晕)/.test(userText)
    const petCue2 = /猫|貓|它|牠|主子|毛孩子/.test(userText)
    if (ownSick && !petCue2) {
      const T = currentLocale() === 'zh-Hant' ? OWNER_SICK_HANT : OWNER_SICK
      line = pickLine(T[speaker.persona] || T.p001, 'sick:' + speaker.persona)
      hardBlocked = true
    }
  }

  // ④.7 用户提到了具体东西，而它正好有相关癖好 → 用它自己的癖好接。
  //      「给你买了个垫子」+ "只睡左边那个纸箱" → 「垫子？本喵只睡左边那个纸箱，用不着。」
  //      这比通用「算你识相」贴得多，而且各猫答案不同 —— 个体差异在这里才真的可感知。
  //      只赋 line 不设 hardBlocked：这种回答值得别的猫接一句。
  if (!hardBlocked && !line && userText) {
    const hit = quirkByTopic(speaker.id, userText)
    if (hit) {
      const R = quirkReplys()
      const tpls = R[speaker.persona] || R.p001
      line = pickLine(tpls, 'qr:' + speaker.persona + ':' + hit.q)
        .replace(/\{k\}/g, hit.key)
        .replace(/\{q\}/g, hit.q)
    }
  }

  // ④.6 争宠 / 吃醋：第一只猫得先自己表态，不能回一句「本喵在听哦～」再让别人吵。
  //      真机实测「你们谁爱我」→ 奶糖「本喵在听哦～」，后面汤圆才说「比可爱？你先照照镜子」——
  //      该抢的人没抢，戏就散了。
  //      这里只给 line 赋值、不置 hardBlocked：接话还要继续，让第二只不服。
  if (!hardBlocked && !line && sceneInfo.reason === 'rivalry') {
    line = groupLine(speaker.persona, 'rivalry')
  }

  // ⑤ 分层混合（默认路径）
  //    先出一句让界面立刻有反应，模型算完再把它换成真话。
  //    - 不值得上模型（纯反应/寒暄）→ 这一句就是最终回复，0 延迟
  //    - 值得（有信息量）→ 这一句是"应声"，稍后替换成模型生成的真话
  //    为什么不是"随机一半走库一半走模型"：那样人格会断裂，
  //    而且用户分不清哪句是猫、哪句是词库。这里按内容分流，节奏才连贯。
  // 「我有什么安排」已在 ③-watching 处理，见上方；这里不再重复调用。

  if (!hardBlocked && !line && userText && !preferDeepChat()) {
    // 这一句已经被待办链路接走（刚建了提醒）→ 不上模型、不走回声，
    // 因为用户需要的是明确的「收到」，而不是随机抽一句通用台词。
    const worth = !turnConfirmLine && worthModel(userText)
    // 云端配好了 Key 就能直接「应声 → 后台生成」：不再要求设备有端侧 NativeLLM 桥
    // （瘦身包 / R8 壳里 NativeLLM 不存在，原来会把云端用户也挡在模型外）
    const cfgMix = loadEngine()
    const cloudMixReady = !!cfgMix.apiKey && (cfgMix.engine === 'cloud' || cfgMix.allowCloudFallback)
    if (worth && (hasNativeRuntime() || cloudMixReady) && (!aiDown || Date.now() > aiRetryAt)) {
      line = ackLine(speaker.persona)
      pendingModel = true
    } else if (turnConfirmLine) {
      // 「明天去医院」这种：用"收到"类短句 + 待办尾巴，比抽 default 池贴题
      line = ackLine(speaker.persona)
    } else if (worth) {
      // 值得上模型但引擎不可用（7MB 纯台词包 / 模型冷却中）
      // → 用回声接一下，比「然后呢？」有接住感
      const echo = echoLine(userText, speaker.persona)
      if (echo) {
        line = echo
        echoUsed = true
      } else {
        line = fallbackLine(speaker.persona, detectIntent(userText))
      }
    } else {
      // 短句不值得上模型，但提到具体话题（医院/加班/火锅）时回声比通用台词接得住
      const echo = echoLine(userText, speaker.persona)
      if (echo) {
        line = echo
        echoUsed = true
      } else {
        line = fallbackLine(speaker.persona, detectIntent(userText))
      }
    }
  }

  // 模型已确认掉线时跳过这一轮，直接走预设台词：
  // 否则每条消息都要等一次 15~20 秒的超时才轮到你说话，接话更晚。
  // 到重试时间点再试一次，模型起来了就自动切回真 AI。
  const canTryAI = !!userText && !hardBlocked && !line && (!aiDown || Date.now() > aiRetryAt)
  /** 深度模式流式：第一段文字回来就先把气泡建出来，后续增量只更新这一条 */
  let deepStreamId = 0
  let deepStreamed = ''
  try {
    if (canTryAI) {
      // 优先真 AI：await 期间「它在想」保持显示；云端流式则边收边显示
      const onDeepPartial = (txt: string) => {
        if (mySeq !== genSeq || !txt) return
        deepStreamed = txt
        const shownTxt = '「' + txt + '」'
        if (!deepStreamId) {
          deepStreamId = ++seq
          messages.value.push({
            id: deepStreamId, type: 'cat', text: shownTxt, speech: speechOnly(txt), time: now(), col: ++column, emo: mood.value.label,
            engine: 'ai', speakerId: speaker.id, speakerName: speaker.name, speakerTone: speaker.tone, pending: true
          })
          scrollToBottom()
        } else {
          const sm = messages.value.find(x => x.id === deepStreamId)
          if (sm) { sm.text = shownTxt; sm.speech = speechOnly(txt) }
        }
      }
      line = await generateLineWithAI(userText, speaker, undefined, undefined, undefined, onDeepPartial)
      if (mySeq !== genSeq) return
      engine = 'ai'
      aiDown = false
    }
  } catch (e) {
    // 用户自己按了停止/切页：不是掉线，别置 aiDown 冷却
    if (mySeq !== genSeq) return
    // 服务未启动 / 网络错 / 超时：静默降级，绝不崩、绝不空屏
    // 安全拦截的话术不能被网络错误清掉
    aiDown = true
    aiRetryAt = Date.now() + 30000
    if (!hardBlocked) {
      line = ''
      // 错误分型：本地没启动 / 超时 / 限流 / 网络，不同原因说不同的话
      degraded = true
      const em = String((e as any)?.message || e || '')
      let failKey = 'toast.t059'
      if (/429|rate limit|too many/i.test(em)) failKey = 'chat.errRate'
      else if (/abort|timeout/i.test(em)) failKey = 'chat.errTimeout'
      else if (/cloud HTTP|Failed to fetch|network|Load failed/i.test(em)) failKey = 'chat.errNet'
      showToast(say(failKey))
      // 流式已经显示了一半：保留已收到的内容并正常收尾，不用兜底台词盖掉
      if (deepStreamed) { line = deepStreamed; degraded = false }
    }
  } finally {
    if (mySeq !== genSeq) {
      if (wakeTimer) clearInterval(wakeTimer)
      if (wakeTimerRef === wakeTimer) wakeTimerRef = null
      thinking.value = false
      firstWake.value = false
      waitSeconds.value = 0
      return
    }
    // 至少保留一点「它在想」节奏，且一定覆盖 AI 等待时间。
    // 混合模式下已经有应声上屏，不需要再压节奏，否则白等。
    //
    // 节奏要像人，不能固定 1.2 秒：真猫/真人回话是「短句接得快、要动脑子或带动作就慢」，
    // 而且熟人之间越聊越快。固定值最容易被察觉成机器。
    const elapsed = Date.now() - t0
    const rhythm = replyRhythm(line)
    if (!pendingModel && !deepStreamId && elapsed < rhythm) await new Promise<void>(r => setTimeout(r, rhythm - elapsed))
    if (mySeq !== genSeq) {
      if (wakeTimer) clearInterval(wakeTimer)
      if (wakeTimerRef === wakeTimer) wakeTimerRef = null
      thinking.value = false
      firstWake.value = false
      waitSeconds.value = 0
      return
    }
    if (wakeTimer) clearInterval(wakeTimer)
    if (wakeTimerRef === wakeTimer) wakeTimerRef = null
    thinking.value = false
    firstWake.value = false

    // 兜底：AI 没吐字就用上下文接话——按"说话这只猫"的人格与记忆，不再八只猫共用一套
    if (!line) line = pickupLine(userText, speaker)

    // 待办识别共存：反问补全 / 到点确认，沿用原有链路
    if (turnAskTime && !pendingModel) {
      // pendingModel 时这一轮已经出了应声、模型马上会补话，
      // 再拿「啥时候啊」覆盖，用户会看到应声闪一下变成反问，很怪。
      line = '啥时候啊？给个准话。'
    } else if (turnConfirmLine) {
      // 「行，我记着了。」只拼在完整的库台词后面。
      // 应声马上会被模型替换、回声/模型本身就是完整一句，再拼这个尾巴会显得多余。
      // 提醒本身照常建好了，只是不再多说这一句。
      // 主台词自己已经说了"记着"，就别再拼一遍确认尾巴。
      // 实测出现「嗯，记着。 行，我记着了。」—— 同一句话说两次，很扎眼。
      if (!pendingModel && !echoUsed && !/记着|记下了|记住|记下/.test(line)) {
        line = line + ' ' + turnConfirmLine
      }
    }

    // 亲密度软化：同一句台词，关系近了说得更软一点。
    // 安全话术（hardBlocked）和模型原话（已经有人格了）都不软化。
    if (!hardBlocked && engine !== 'ai') {
      line = softenLine(line, speaker.persona, readIntimacy(speaker.id))
    }

    let id = 0
    if (deepStreamId) {
      // 流式气泡已经建好：用最终清洗后的文本收尾，不新增第二条
      id = deepStreamId
      const finalLine = String(line || deepStreamed || '').replace(/\{n\}/g, speaker.name || petName.value || '')
      const m = messages.value.find(x => x.id === id)
      if (m) {
        m.text = '「' + finalLine + '」'
        m.speech = speechOnly(finalLine)
        m.engine = engine === 'local' ? 'local' : 'ai'
        m.pending = false
        m.degraded = degraded
        m.justUpdated = true
        setTimeout(() => { const mm = messages.value.find(x => x.id === id); if (mm) mm.justUpdated = false }, 300)
      }
      line = finalLine
    } else {
      id = ++seq
      // {n} 是"我是谁"那类台词的名字占位，填说话这只猫的名字。
      // 只在这一条链路里填是不够的（气泡还有别的上屏口），但 respond 是主路径。
      let shown = String(line || '').replace(/\{n\}/g, speaker.name || petName.value || '')
      // AI 生成的回复和上一条猫气泡一字不差 → 换一句库台词，不让复读机出现
      if (engine === 'ai') {
        const norm = (x?: string) => String(x || '').replace(/^「|」$/g, '').trim()
        const lastCat = [...messages.value].reverse().find(x => x.type === 'cat')
        if (lastCat && norm(lastCat.text) === norm(shown)) {
          line = pickupLine(userText, speaker)
          shown = String(line || '').replace(/\{n\}/g, speaker.name || petName.value || '')
          engine = 'local'
        }
      }
      messages.value.push({
        id,
        type: 'cat',
        text: shown,
        // 动作描写留在气泡上给人看，语音只念纯台词
        speech: speechOnly(shown),
        time: now(),
        col: ++column,
        emo: mood.value.label,
        memoryHint: hardBlocked ? undefined : pickMemoryHint(line, speaker.id),
        wikiCite: wikiCite || undefined,
        entryId: wikiEntryId || undefined,
        engine,
        fromCard,
        speakerId: speaker.id,
        speakerName: speaker.name,
        speakerTone: speaker.tone,
        pending: pendingModel,
        degraded,
        todoId: turnTodoId || undefined,
        rxAt: turnRxAt || undefined,
        rxTimeText: turnRxTimeText || undefined
      })
    }
    // 混合模式：应声已经上屏，模型在后台算真话，回来替换这一条。
    // 失败就保留应声——用户永远看到的是"猫接了话"，不会看到报错或空白。
    if (pendingModel) {
      const patchId = id
      const q = userText
      // P2 云端升华：配了 Key 且允许联网就走云端。
      // 很多人以为端侧更快，其实反了 —— 0.6B 在手机上 3-4 秒，云端首字约 300ms。
      // 没配 Key 就退回端侧精简 prompt，断网也不影响。
      const cfgAI = loadEngine()
      const cloudReady = !!cfgAI.apiKey && (cfgAI.engine === 'cloud' || cfgAI.allowCloudFallback)
      /** 云端流式：应声气泡原地变成实时字幕 */
      let mixStreamed = ''
      const onMixPartial = (txt: string) => {
        if (mySeq !== genSeq || !txt) return
        mixStreamed = txt
        const mm = messages.value.find(x => x.id === patchId)
        if (mm) { mm.text = '「' + txt + '」'; mm.speech = speechOnly(txt); mm.engine = 'ai'; mm.pending = false }
      }
      void (async () => {
        try {
          const ai = cloudReady
            ? await generateLineWithAI(q, speaker, undefined, undefined, 'cloud', onMixPartial)
            : await generateShortLine(q, speaker)
          if (mySeq !== genSeq) return
          if (ai) {
            updateCatLine(patchId, ai, 'ai')
            aiDown = false
          } else if (mixStreamed) {
            // 模型流完了但最终清洗为空（极少见）：保留已显示的流式内容收尾
            updateCatLine(patchId, mixStreamed, 'ai')
          } else {
            // 模型回了空 —— 用回声把它换成有接住感的话（降级要标出来）
            const echo = echoLine(q, speaker.persona)
            if (echo) updateCatLine(patchId, echo, 'local', true)
            else settlePending()
          }
        } catch {
          if (mySeq !== genSeq) return
          aiDown = true
          aiRetryAt = Date.now() + 30000
          // 流到一半断了：已经显示的内容保留，不再用兜底台词盖掉
          if (mixStreamed) { updateCatLine(patchId, mixStreamed, 'ai'); return }
          // 失败也争取一下回声：应声「嗯。」→「绿萝？本喵不懂植物。」
          const echo = echoLine(q, speaker.persona)
          if (echo) updateCatLine(patchId, echo, 'local', true)
          else settlePending()
        }
      })()
    }
    hintListenOnce()
    setLife(id, 'in')
    setTimeout(() => setLife(id, null), 700)
    // 亲密度：说的是谁就给谁涨。群聊里换猫说话，不会把分记到别的猫头上
    bumpIntimacy(speaker.id)
    // 声音改成微信那样：收到回复不自动念，点一下那条气泡才播。
    // 声源仍是 tts-server（神经网络音色），连不上才回落到系统语音。
    scrollToBottom()

    // 急症：安全回复气泡已经 push 并上屏，再稍等片刻翻到分诊详情；返回聊天能看到这条回复
    if (urgentJump) {
      const target = urgentJump
      urgentJump = null
      setTimeout(() => {
        if (mySeq !== genSeq) return
        try { uni.navigateTo({ url: '/pages/wiki/detail' + target, fail: () => {} }) } catch { /* 忽略 */ }
      }, 420)
    }

    // 群聊接力：这一轮该不该有第二只猫开口，由场景决定 ——
    // 主人骂猫时一定有人出来劝架（这是"群"的关键时刻，不能靠运气）；
    // 普通闲聊则按时冷时热抽，避免三只猫同时抢麦。
    // 安全拦截的话术仍然绝不让别的猫接梗：接话模型可能把「不能减量」松口成「那少一点吧」。
    if (!hardBlocked && groupCats.value.length > 1) {
      // 这句里有没有具体话题（火锅/加班/出差…）。有就逼接话先咬住这个词；
      // 没有就少接话 —— 硬接一句通用句，比不接更假。
      const topic = TopicWordsOf().find((w: string) => userText.includes(w)) || ''
      const rounds = planFollowUps(sceneInfo, groupCats.value.length, !!topic)
      if (rounds > 0) {
        const startFollow = () => { if (mySeq !== genSeq) return; void runFollowUp(sceneInfo, [speaker], speaker, line, rounds, topic, userText) }
        // 混合模式：第一只还在等模型出真话，这时候接话会接在"嗯"上，驴唇不对马嘴。
        // 等它的真话落地再接（模型一般 1-3 秒），群聊顺序才自然。
        if (pendingModel) setTimeout(startFollow, 1800)
        else startFollow()
      }
    }
  }
}

/** 换人格说话总要有个"看了一眼才回"的停顿，太快就像机器人在抢答 */
function wait(ms: number): Promise<void> {
  return new Promise<void>(r => setTimeout(r, ms))
}

/** 上次猫说话的时间：用来判断"刚聊过"，节奏要更快一点 */
let lastCatAt = 0

/**
 * 这句该等多久才上屏（替代原来写死的 1200ms）。
 *
 * 固定值最像机器：真人回话是「随口一应接得快，要动脑子或带动作就慢」，
 * 而且熟人之间越聊越快。所以按字数和动作描写分成几档，再按聊天密度微调。
 */
function replyRhythm(line: string): number {
  const t = String(line || '')
  // 字数只算台词本身：动作描写"（甩甩尾巴）"不算在说话里，但它需要额外时间
  const bare = t.replace(/（[^）]*）/g, '').replace(/[「」\s]/g, '')
  let base = bare.length <= 8 ? 620 : bare.length <= 16 ? 900 : bare.length <= 40 ? 1150 : bare.length <= 100 ? 1400 : 1600
  // 带动作的：它得先把爪子抬起来
  if (/（[^）]*）/.test(t)) base += 260
  // 刚聊过（60 秒内）：熟人越聊越快
  if (lastCatAt > 0 && Date.now() - lastCatAt < 60000) base -= 200
  // 下限 480ms：再快就成自动回复了，反而不像活物。
  // （实测 420 时「晚安，我在这儿。」这种有分量的短句会被回得太急）
  return Math.max(480, base)
}

/**
 * 多猫接力（吵架 / 劝架 / 争宠 / 接话）。
 *
 * 关系戏的规则：
 *   · 主人骂 A  → B（黏人/温柔优先）出来劝，A 还可能嘴硬顶回去；
 *   · 主人在比较猫 → 另一只不服，替自己说一句；
 *   · 普通聊天 → 按 talkativeness 抽一只接话，偶尔两只互相抬杠。
 * 每一层都换人格、带上下文，所以不会出现"三句都是同一只猫"。
 */
async function runFollowUp(
  info: SceneInfo,
  spoken: CatSpeaker[],
  prev: CatSpeaker,
  prevLine: string,
  remaining: number,
  topic = '',
  userText = ''
) {
  if (remaining <= 0) return
  const cats = groupCats.value
  let next: CatSpeaker | null = null
  let scene: Scene = 'chime'
  let hint = '你接它一句。'
  /** 这句是对主人说的（被骂后顶嘴），不是对别的猫说的 */
  let toOwner = false

  if (info.reason === 'conflict') {
    if (spoken.length >= 2) {
      // 已经被劝过了：被骂的那只不服气，再顶一句 —— 这才是家里的日常。
      // 注意对象是主人，不能拿猫际互怼的台词（会变成"主人骂它，它转头骂同伴"）。
      next = spoken[0]
      scene = 'quarrel'
      toOwner = true
      hint = '刚才有猫劝你，主人还在气头上，你对主人嘴上不服软，回一句。'
    } else {
      next = pickMediator(cats, prev.id)
      scene = 'mediate'
      hint = '主人刚在凶' + prev.name + '，你插一句劝架，别把火引到自己身上。'
    }
  } else if (info.reason === 'rivalry') {
    next = pickRival(cats, prev.id)
    scene = 'rivalry'
    hint = '主人在拿你们比较，你不服，替自己说一句。'
  } else {
    next = pickChimer(cats, prev.id, spoken.map(s => s.id))
    // 普通闲聊里也让两只猫偶尔抬两句杠：没有冲突的群聊很无聊
    if (Math.random() < 0.28) {
      scene = 'quarrel'
      hint = '你不同意' + prev.name + '的话，怼它一句。'
    }
  }
  if (!next) return

  await wait(700 + Math.random() * 700)

  let line = ''
  let engine: 'ai' | 'local' = 'ai'
  let degraded = false
  // 模型确认掉线就直接用本场景的台词池，不把群聊卡在一次注定失败的等待上
  // 收窄后的别名：闭包里 TS 会丢掉 `if (!next)` 的窄化，用它避免类型告警
  const nextCat: CatSpeaker = next
  const localLine = () => {
    const raw = toOwner ? fallbackLine(nextCat.persona, 'negative') : groupLine(nextCat.persona, scene, topic)
    // 纯动作台词（整句被括号包住，如"（抖了抖毛）"）单独成气泡会显得这只猫
    // 张了张嘴没说话——群聊里像空气。剥掉括号没内容就补一句该人格的短台词。
    const speech = speechOnly(raw)
    if (speech) return raw
    const fill = fallbackLine(nextCat.persona, 'default')
    return fill ? raw + fill : raw
  }
  const peer = { name: prev.name, line: prevLine }

  // ===== L3：接话交给模型 =====
  // 为什么接话适合上模型、主回复不适合：
  //   · 接话天生就在 0.7~1.4 秒之后才出现（等主回复落定），这点延迟用户完全无感；
  //   · 主回复必须 0 延迟，所以继续走台词库；
  //   · 只有群聊才多这一次调用，单猫用户零成本。
  // 只要有云端 Key 就试云端；失败、无 Key、冷却中 → 一律静默退回关系性应答台词，
  // 绝不让"接话没接上"影响主链路。
  const followCfg = loadEngine()
  const cloudFollow = !!followCfg.apiKey && !(aiDown && Date.now() <= aiRetryAt)
  // 群聊的乐趣就在猫之间互怼、互相拆台（「灰子你就只会复读火锅二字」）。
  // 之前这里加过一条"不要评价刚才那只猫说话的方式"，结果把这段乐趣掐掉了 ——
  // 三只猫变成三台各说各的电台，谁都不理谁。
  // 真正要修的不是互怼，而是"被怼的那只无话可回"（灰子只会说两三个字），
  // 那个已经在台词池层面解决了：现在它说「下雨。这事你怎么想。」能顶回去。
  const peerHint = hint || ''
  if (cloudFollow) {
    try {
      line = await generateLineWithAI(userText, nextCat, peer, peerHint, 'cloud')
      engine = 'ai'
    } catch (e) {
      console.warn('[follow] 云端接话失败，退回台词库', e)
      line = localLine()
      engine = 'local'
      degraded = true
    }
  } else if (preferDeepChat()) {
    try {
      line = await generateLineWithAI(userText, nextCat, peer, peerHint)
    } catch {
      // 端侧/本地服务没起：换成本场景台词，不把群聊卡在注定失败的等待上
      aiDown = true
      aiRetryAt = Date.now() + 30000
      line = localLine()
      engine = 'local'
      degraded = true
    }
  } else {
    line = localLine()
    engine = 'local'
  }
  if (!line) return

  const id = ++seq
  messages.value.push({
    id, type: 'cat', text: line, speech: speechOnly(line), time: now(), col: ++column,
    // 接话的猫继承当前情绪，不再随机跳；群聊里情绪也该是连续的
    emo: mood.value.label,
    engine,
    degraded,
    // 接话也记一句记忆锚点：群聊里那只话少的猫偶尔提一句旧事，群才有连续感
    memoryHint: Math.random() < 0.3 ? pickMemoryHint(prevLine, next.id) : undefined,
    speakerId: next.id, speakerName: next.name, speakerTone: next.tone
  })
  setLife(id, 'in')
  setTimeout(() => setLife(id, null), 700)
  // 接话的猫也涨自己那一份：它确实陪主人说了话
  bumpIntimacy(nextCat.id)
  scrollToBottom()

  if (remaining > 1) {
    void runFollowUp(info, [...spoken, next], next, line, remaining - 1, topic, userText)
  } else {
    // 最后一只猫说完了：明确告诉用户这一轮结束，可以接着说话
    markRoundDone()
  }
}

/** 谁说完话，就给谁涨一点亲密度（群聊里是那只开口的猫，不是当前选中的猫） */
function bumpIntimacy(petId = activePetId()) {
  if (!petId) return
  try {
    const store = (globalThis as any).localStorage
    if (!store) return
    // 亲密度要"熬"，不能靠一天刷满。
    // 原来每句 +1：第一天聊 60 句就到 60，可关系阶段还显示「刚认识」—— 数字和阶段打架。
    // 现在每天的封顶随天数走（第 1 天 ≤18、第 3 天 ≤34、第 7 天 ≤66、第 30 天才到 100），
    // 这样「涨到多少」和「认识多久」天然一致，档案页的进度条也就不会骗人。
    const day = Math.max(1, daysSinceFirstDay())
    const cap = Math.min(100, day * 8 + 10)
    const cur = readIntimacy(petId)
    if (cur >= cap) return
    store.setItem(petKey('cat_intimacy_v1', petId), String(Math.min(cap, cur + 1)))
  } catch { /* 隐私模式忽略 */ }
}

/* ===== 换人格：入口已移到「设置」页的一行（原来盖在猫头上的透明热区会误触） =====
 * 设置页写入新的 cat_persona_v1，本页 onShow 重新读取即可生效。
 */

/* ===== 首启同意：未同意之前不写任何数据 ===== */
const dlg = ref<InstanceType<typeof AppDialog> | null>(null)
const CONSENT_KEY = 'cat_consent_v1'
function hasConsent(): boolean {
  try { return localStorage.getItem(CONSENT_KEY) === '1' } catch { return false }
}
const needConsent = ref(!hasConsent())

/* P0-2：首启认猫向导。只在「同意过 + 没有 Wizard 标记 + 还没聊过 + 单猫 + 档案空 + 没有提醒」时出现一次 */
const WIZARD_KEY = 'cat_wizard_v1'
const needWizard = ref(false)
const knownSummary = ref('')
const wizardPetId = ref('')
const wizardPetName = ref('')
function wizardSeen(): boolean {
  try { return localStorage.getItem(WIZARD_KEY) === '1' } catch { return true }
}
function wizardFilled(): boolean {
  const pid = activePetId() || 'legacy'
  const prof = loadCatProfileOf(pid)
  return !!((prof.gender && prof.gender !== 'unknown') || (prof.age && prof.age !== 'unknown') || (prof.neutered && prof.neutered !== 'unknown') || prof.breed)
}
function maybeStartWizard() {
  if (wizardSeen() || needWizard.value) return
  try {
    if (!isEmpty.value) return
    const pets = listPets()
    if (pets.length > 1) return
    if (wizardFilled()) return
    if (loadReminders().some(r => r.status === 'pending')) return
    wizardPetId.value = pets[0]?.id || activePetId() || 'legacy'
    wizardPetName.value = petName.value || pets[0]?.name || '汤圆'
    needWizard.value = true
  } catch { /* 忽略 */ }
}
function onWizardDone(payload: { summary?: string }) {
  try { localStorage.setItem(WIZARD_KEY, '1') } catch { /* 忽略 */ }
  needWizard.value = false
  if (payload && payload.summary) knownSummary.value = payload.summary
  try { petName.value = readPetName(); refreshGroup() } catch { /* 忽略 */ }
}

/** 同意之后才做的初始化：这些都会写本地数据，属于"处理" */
function initApp() {
  migrateIntimacy()
  checkDueReminders(consumePendingReminderId())
  checkNextDayEcho()
  // 浏览器不允许没被"点过"的页面出声：第一次触屏就把播放权限解锁掉，
  // 否则用户开了朗读也听不到，还以为坏了
  // #ifdef H5
  const unlock = () => { unlockAudio(); document.removeEventListener('pointerdown', unlock) }
  document.addEventListener('pointerdown', unlock)
  // #endif
}

function onAgree() {
  try { localStorage.setItem(CONSENT_KEY, '1') } catch { /* 隐私模式：本次会话仍可用 */ }
  needConsent.value = false
  initApp()
  maybeStartWizard()
  refreshTransferHint()
  void applyLateCamResult()
}

onLoad(() => {
  uni.setNavigationBarColor({ frontColor: '#000000', backgroundColor: '#f3eee4' })
  // 未同意就停在闸门：不迁移、不检查提醒、不写"上次打开"的时间戳
  if (needConsent.value) return
  initApp()
})
onHide(() => {
  stopSpeak()
  // 切走页面：在途生成作废（回来不该突然冒出一条旧回复）
  genSeq++
  try { cancelGenerate() } catch { /* 忽略 */ }
  if (wakeTimerRef) { clearInterval(wakeTimerRef); wakeTimerRef = null }
  thinking.value = false
  firstWake.value = false
  // #ifdef H5
  // 离开页面时键盘已经收起：把键盘跟随态复位，别让 tabBar 留在隐藏状态
  kbPx.value = 0
  kbOpen.value = false
  kbTyping.value = false
  showTabbarForKb()
  // #endif
})
onShow(() => {
  // 导航栏标题 / tabBar 文字来自静态配置，按当前语言重设一遍
  applyChrome()
  warnIfStorageBlocked()
  // 未同意时连"上次打开时间"都不记：那也是数据
  if (needConsent.value) return
  // 记录「上次打开」：超过 20 小时没来，猫会主动说一句「还知道回来」。
  // 用时间戳而不是日期，这样"切到别的页面再回来"不会被误判成久别。
  try {
    const prevTs = Number(localStorage.getItem(LAST_OPEN_TS) || 0)
    localStorage.setItem(LAST_OPEN_PREV, String(prevTs))
    localStorage.setItem(LAST_OPEN_TS, String(Date.now()))
  } catch { /* 隐私模式 */ }
  // 通知点击时对话页已在页面栈中：onShow 同样消费 cat_pending_reminder
  checkDueReminders(consumePendingReminderId())
  checkNextDayEcho()

  // 档案页「记忆示例」点了一下：草稿带过来，直接填进输入框。
  // 用户看到输入框里已经有句子，按发送就行——第一次教它记住的成本降到一次点击。
  try {
    const draft = uni.getStorageSync('cat_chat_draft_v1')
    if (draft && typeof draft === 'string') {
      uni.removeStorageSync('cat_chat_draft_v1')
      inputText.value = draft
    }
  } catch { /* 忽略 */ }
  // 设置页里「换一个性格」会改写 cat_persona_v1，回到本页重新读一次才生效
  const next = loadPersonaId()
  if (next !== personaId) personaId = next
  // 设置页里加猫/改名/归档后，回到聊天室要立刻看到新成员
  refreshGroup()
  maybeStartWizard()
  // 档案页换过头像后，聊天里这一整列气泡的头像要跟着换（历史消息也算）
  refreshAvatars()
  // 档案页左右滑切猫后，当前猫的名字/称呼也要跟着换
  petName.value = readPetName()
  // 备份过期了吗（一周只说一次）。放在滚动之前：条子一出现聊天区高度会变
  checkBackupNag()
  // 新手机提示：恢复过数据/聊出记录后自动消失
  refreshTransferHint()
  // 系统相机期间进程被回收后回来：把原生暂存的结果补录进瞬间（有才取，没有是空操作）
  void applyLateCamResult()
  // 跟进闭环：昨天说过症状、今天还没回过 → 输入区上方出卡（切猫/从健康页回来都重算）
  refreshFollowUp()
  // 从别的页面回来时，聊天流要停在最新一条（布局可能已变，滚动位置会被重置）
  scrollToBottom()
})
/* ===== 主动行为：让它自己来找你 =====
   真猫不会等你开口。这一层完全不依赖模型，台词全部走本地库。
   防打扰：一天最多 6 次、深夜只催睡、正在生成时不插嘴、用户打字时不打扰。 */

const PROACTIVE_KEY = 'cat_proactive_v1'
const LAST_MSG_KEY = 'cat_last_msg_at_v1'
const LAST_OPEN_PREV = 'cat_last_open_prev_v1'
/** 上一条主动是哪个 speaker 说的，用来在群聊里轮换 */
const LAST_PRO_SPEAKER = 'cat_last_pro_speaker_v1'
const LAST_OPEN_TS = 'cat_last_open_ts_v1'

type PMeta = {
  lastAt: number; day: string; count: number; said: Record<string, boolean>
  /**
   * 旧版的"按单子记次数"（rxId → {at,count,cap}）。
   *
   * 保留只为读老数据不崩，新逻辑不再写它 —— 实测这份记录让 14 张单在一天里各催一次
   * （`count:20`，上限是 6）。去重改成下面 events 的"按顿"口径。
   */
  med?: Record<string, { at: number; count: number; cap: number }>
  /**
   * 漏服提醒单独计数（一天最多 3 次）。
   * 它不吃陪伴那 6 次额度：喂药是安全事项，不该因为猫今天已经撒过娇就不提醒。
   */
  medCount?: number
  /**
   * 「这一顿已经催过了」。
   * key = `med:<rxId>:<YYYY-MM-DD>:<钟点>`，换日随 meta.day 一起清空。
   * 为什么按顿而不是按单子：一天两次的药，早顿催过之后，晚顿漏了必须还能催。
   */
  events?: Record<string, number>
}

function readPMeta(): PMeta {
  try {
    const m = JSON.parse(localStorage.getItem(PROACTIVE_KEY) || '{}')
    // 兼容第一版的 `{ rxId: true }`：老数据不能让它崩，也不能当成"已催过"永久压住
    const med: NonNullable<PMeta['med']> = {}
    const raw = m.med || {}
    for (const k of Object.keys(raw)) {
      const v = raw[k]
      if (v === true) { med[k] = { at: 0, count: 1, cap: 2 }; continue }
      if (v && typeof v === 'object') {
        med[k] = {
          at: Number((v as any).at) || 0,
          count: Number((v as any).count) || 0,
          cap: Number((v as any).cap) || 2
        }
      }
    }
    return {
      lastAt: Number(m.lastAt) || 0, day: m.day || '', count: Number(m.count) || 0,
      said: m.said || {}, med,
      medCount: Number(m.medCount) || 0,
      events: (m.events && typeof m.events === 'object') ? m.events : {}
    }
  } catch { return { lastAt: 0, day: '', count: 0, said: {}, med: {}, medCount: 0, events: {} } }
}
function writePMeta(m: PMeta) {
  try { localStorage.setItem(PROACTIVE_KEY, JSON.stringify(m)) } catch { /* 隐私模式 */ }
}
function lastMsgAt(): number {
  try { return Number(localStorage.getItem(LAST_MSG_KEY) || 0) } catch { return 0 }
}
/** 每次发消息记一笔，主动层靠它判断「多久没说话了」 */
function markMsgAt() {
  try { localStorage.setItem(LAST_MSG_KEY, String(Date.now())) } catch { /* 忽略 */ }
}

/** 主动说一句：和普通猫消息同一条链路，但不受 thinking 状态影响 */
/** 上次主动提过的那件事，避免同一句反复念 */
let lastRecallFact = ''

/** 从真实记忆里挑一件"能说出口"的旧事；没有就返回空（宁可不提，不许编） */
function pickRecallFact(catId: string): string {
  const owner = readOwnerMemories().map(m => m.text)
  const own = readMemories(catId).map(m => m.text)
  const pool = [...owner, ...own]
    .map(t => String(t || '').replace(/^主人/, '').trim())
    .filter(t => t.length >= 2 && t.length <= 12 && t !== lastRecallFact)
  if (!pool.length) return ''
  const m = pool[Math.floor(Math.random() * pool.length)]
  lastRecallFact = m
  return m
}

function sayProactive(kind: ProactiveKind, medDrug = '', ownerPetId = '') {
  const cats = groupCats.value
  if (!cats.length) return
  /**
   * 优先当前这只（用户有"这是我的猫"的归属感），但**上一句是它说的就换一只**。
   * 原来是永远当前这只：群聊养 5 只，主动开口却永远是同一只，
   * 另外四只像不存在。单猫时这段逻辑不生效。
   */
  const preferred = cats.find(c => c.id === activePetId())
  const prevId = (() => {
    try { return localStorage.getItem(LAST_PRO_SPEAKER) || '' } catch { return '' }
  })()
  let cat = preferred
  if (kind === 'med') {
    /* 谁的事谁说话：药属于哪只猫，就由它自己开口。
       原来 med 也走下面的轮换，于是三只猫轮着念同一味药 ——
       猫不会替另一只讨药，这在行为上就不成立，用户第一反应是"这是机器"。 */
    const owner = ownerPetId ? cats.find(c => c.id === ownerPetId) : null
    if (owner) cat = owner
  } else if (preferred && prevId === preferred.id && cats.length > 1) {
    const others = cats.filter(c => c.id !== preferred.id)
    cat = others[Math.floor(Math.random() * others.length)]
  }
  if (!cat) cat = cats[Math.floor(Math.random() * cats.length)]
  try { localStorage.setItem(LAST_PRO_SPEAKER, cat.id) } catch { /* 隐私模式 */ }

  let line = ''
  if (kind === 'recall') {
    // 主动提旧事必须带真实内容：记忆里没有就干脆不说，绝不编一件"你上次说…"
    const fact = pickRecallFact(cat.id)
    if (!fact) return
    const tpls = PROACTIVE.recall[cat.persona] || PROACTIVE.recall.p001
    line = pickLine(tpls, 'recall:' + cat.persona + ':' + fact).replace(/\{m\}/g, fact)
  } else if (kind === 'life') {
    // 生活流里掺自己的癖好：同一句"我在晒太阳"，每只猫说出来的东西不一样。
    // 这是"个体差异"最自然的露出方式 —— 不做成口头禅，只在它自己过日子时提。
    const quirk = Math.random() < 0.45 ? pickQuirk(cat.id) : ''
    if (quirk) {
      const Q = quirkTpls()
      const tpls = Q[cat.persona] || Q.p001
      line = pickLine(tpls, 'quirk:' + cat.persona + ':' + quirk).replace(/\{q\}/g, quirk)
    } else {
      const pool = PROACTIVE.life[cat.persona] || PROACTIVE.life.p001
      line = pool[Math.floor(Math.random() * pool.length)]
    }
  } else if (kind === 'med') {
    // 漏服提醒不掺花活：一句说清是哪味药、还没喂。
    // 药名拿不到就退回"药"字，绝不编一个名字出来。
    //
    // 去重 key **不带药名**：带药名时每个药各是一个独立池，实测催三张单
    // 连着抽到同一句（「那玩意儿不好吃，我知道」出现两次）—— 像复读机。
    // 按人格一个池，抽完一轮才允许重复。
    const x = medDrug || '药'
    const tpls = PROACTIVE.med[cat.persona] || PROACTIVE.med.p001
    line = pickLine(tpls, 'med:' + cat.persona).replace(/\{x\}/g, x)
  } else {
    // 熬夜成了习惯时，催睡不是「几点了还不睡」，而是「又熬夜」——它记得
    const useHabit = kind === 'sleep' && isOvertimeHabit(cat.id)
    const pool = useHabit
      ? (SLEEP_HABIT[cat.persona] || SLEEP_HABIT.p001)
      : ((currentLocale() === 'zh-Hant' ? PROACTIVE_HANT : PROACTIVE)[kind][cat.persona]
        || (currentLocale() === 'zh-Hant' ? PROACTIVE_HANT : PROACTIVE)[kind].p001)
    // 不能纯随机：池子里只有三四句时，两分钟内抽到同一句的概率很高
    // （实测"我有点饿了，不急。"连着出现两次）。走 pickLine 的"抽完一轮才允许重复"。
    line = pickLine(pool, 'pro:' + kind + ':' + cat.persona)
  }
  const id = ++seq
  messages.value.push({
    id, type: 'cat', text: line,
    speech: speechOnly(line), time: now(), col: ++column,
    emo: mood.value.label, engine: 'local',
    speakerId: cat.id, speakerName: cat.name, speakerTone: cat.tone
  })
  setLife(id, 'in')
  setTimeout(() => setLife(id, null), 700)
  scrollToBottom()
}

let proactiveTimer: ReturnType<typeof setInterval> | null = null

function tickProactive() {
  if (thinking.value) return           // 正在生成，别插嘴
  if (String(inputText.value || '').trim()) return  // 用户正在打字

  const meta = readPMeta()
  // 用本地日期，不能用 toISOString：UTC+8 早上 8 点前会被算成前一天，
  // 配额和"今天已催过哪张单"会在凌晨被误重置一次。
  const today = (() => {
    const d = new Date()
    const p = (n: number) => (n < 10 ? '0' + n : String(n))
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate())
  })()
  if (meta.day !== today) {
    meta.day = today
    meta.count = 0
    meta.said = {}
    meta.med = {}
    meta.medCount = 0
    meta.events = {}
  }

  const prevOpen = Number(localStorage.getItem(LAST_OPEN_PREV) || 0)
  // 从没发过消息时，用"这次打开的时间"当基线，避免第一次进就触发「太久没说话」
  const lastMsg = lastMsgAt() || Number(localStorage.getItem(LAST_OPEN_TS) || Date.now())
  const cfg = readPresenceCfg()

  /**
   * ① 医嘱漏服优先，且不受"陪伴开关"限制。
   *
   * 这条和别的主动是两类东西：别的都是猫想跟你说话，关了开关确实该闭嘴；
   * 但喂药是用户自己录进去的事，忘了他会怪这个 App 没提醒——
   * 关掉撒娇不等于关掉提醒，漏服是安全问题，不是情绪问题。
   *
   * 三道闸（实测 `count:20`、14 张单各催一次之后加的）：
   *   1. **单独配额**：一天最多 3 次，不吃陪伴那 6 次 —— 但也不能无限催；
   *   2. **按顿去重**：`med:<rxId>:<日期>:<钟点>`，同一顿只说一次，
   *      早顿催过之后晚顿漏了还能再催一次（按单子去重就做不到这个）；
   *   3. **归属猫发言**：由开这张单的猫说，见 sayProactive。
   *
   * 注意这里**不看 cfg.quiet**：那个开关的语义是"我允许你在我要求时别吵我"，
   * 由 planProactive 内部判断时段。第一版把它当成了"现在就是深夜"，
   * 结果默认勾选（quiet 默认 true）时整条漏服提醒永远不跑 —— 实测抓到的。
   * 真要判断"现在是否深夜"，只能看小时。
   */
  {
    const h = new Date().getHours()
    if (h >= 8 && h < 22) {
      const now = Date.now()
      const events = meta.events || {}
      // 今天已经催过的那几顿，对应单子直接跳过
      const skip = Object.keys(events)
        .filter(k => k.startsWith('med:') && k.indexOf(':' + today + ':') > 0)
        .map(k => k.split(':')[1])
      /* 两次提醒至少隔 5 分钟。
         三张单一起 overdue 时，30 秒一条会在几分钟内连糊三条 ——
         不同的药确实是不同的事，但一口气说完就够了。 */
      const tooSoon = meta.lastAt > 0 && now - meta.lastAt < 5 * 60000
      if ((meta.medCount || 0) < 3 && !tooSoon) {
        const due = dueDose(now, skip)
        if (due) {
          const ev = 'med:' + due.rxId + ':' + today + ':' + (due.dueSlot || 0)
          sayProactive('med', due.drug, due.petId || '')
          meta.medCount = (meta.medCount || 0) + 1
          meta.lastAt = now
          meta.events = { ...events, [ev]: now }
          // 不吃 count：陪伴额度仍然是一天 6 次，喂药不该挤掉它
          writePMeta(meta)
          return
        }
      }
    }
  }

  const plan = planProactive({
    lastOpenAt: prevOpen,
    lastMsgAt: lastMsg,
    lastProactiveAt: meta.lastAt,
    saidToday: meta.said,
    todayCount: meta.count,
    busy: false,
    enabled: cfg.enabled,
    limit: LEVEL_LIMIT[cfg.level],
    dayN: daysSinceFirstDay(),
    quiet: cfg.quiet,
    lastFedAt: readLastFedAt(activePetId() || 'legacy'),
    hasMemory: (() => {
      const id = activePetId() || 'legacy'
      return readOwnerMemories().length > 0 || readMemories(id).length > 0
    })()
  })
  if (!plan) return

  /* 陪伴类节流：一小时最多一次。
     实测 6 次的日额度在 4 小时里就被烧光，剩下 20 小时它一声不吭。
     额度是按天的，节奏也得摊到一天 —— 密集轰炸和从不出声一样不像活物。 */
  if (meta.lastAt && Date.now() - meta.lastAt < 60 * 60 * 1000) return

  sayProactive(plan.kind)
  meta.lastAt = Date.now()
  meta.count += 1
  meta.said[plan.kind] = true
  writePMeta(meta)
}

/** 当前时段/状态的调试出口（设置页或排查时可读） */
function currentPresence() { return readPresence({ lastFedAt: readLastFedAt(activePetId() || 'legacy') }) }

// 排查钩子：印象到底记没记、状态对不对，直接在控制台看得见。
//
// 加开关：原来无条件挂到 window 上，发版后会一直暴露内部状态
// （印象、主动层计划、人格判定），等于给任何人一个内窥口。
// 要调试时先 `localStorage.setItem('cat_debug_v1','1')` 再刷新，平时不挂。
const DEBUG_ON = (() => {
  try { return localStorage.getItem('cat_debug_v1') === '1' } catch { return false }
})()
if (DEBUG_ON) try {
  ;(globalThis as any).__dbg = {
    impression: (id?: string) => readImpressionRaw(id || activePetId() || 'legacy'),
    probe: (id?: string) => {
      const cid = id || activePetId() || 'legacy'
      observe(cid, 'overtime')
      return readImpressionRaw(cid)
    },
    presence: () => currentPresence(),
    lateNight: () => isLateNight(),
    // 直接验证主动说话链路（模拟器时区是 GMT，靠时段触发测不出来）
    say: (kind: ProactiveKind) => { sayProactive(kind); return kind },
    habit: (id?: string) => isOvertimeHabit(id || activePetId() || 'legacy'),
    brief: (id?: string) => impressionBrief(id || activePetId() || 'legacy')
  }
} catch { /* 忽略 */ }

/* 让位：完全由 CSS 的 --head-h 决定（页眉底衬 + .chat-inner 的顶部内边距）
   早期版本量过「取景框底边 − topbar 底边」，那是为「屏幕中间开一个取景窗」写的；
   取景画面改成整屏之后，量它等于没量，就让位给固定高度的页眉。 */

onReady(() => {
  // 三次而不是一次：消息在 onReady 之后才从本地读完并渲染，
  // 120ms 那次常常作用在空内容上（scroll-top 会被 clamp 到 0），
  // 结果停在中间的滚动位置 —— 表现出来就是"最后一条气泡被输入条切掉一半"。
  setTimeout(() => { scrollToBottom(); requestFacePass() }, 120)
  // 主动层：每 30 秒看一次"该不该说句话"；首次进入延后 3 秒，
  // 让界面先渲染完 —— 久未回来时它会在这时候开口
  proactiveTimer = setInterval(tickProactive, 30000)
  setTimeout(tickProactive, 3000)
  setTimeout(scrollToBottom, 500)
  setTimeout(scrollToBottom, 1100)
  // 模型随安装包内置：趁用户在翻界面，后台把它从 APK 拷到私有目录（1GB，只需一次）。
  // 不占前台、不发请求，拷完提示一句；失败了发消息时还会再试。
  setTimeout(() => { void warmupBundledModel() }, 2000)
})

/** 首次启动预热内置模型：只拷文件，不加载。已落盘时直接跳过 */
async function warmupBundledModel() {
  try {
    if (!hasNativeRuntime()) return
    // 只有「秒回」(preset) 和云端才需要预热 —— 混合模式的补话会用到端侧模型。
    // 别再拿 local-device 判断了：那个"全走模型"的选项已经下线。
    const eng = loadEngine().engine
    if (eng !== 'preset' && eng !== 'local-device') return
    if (findInstalledModel() !== BUNDLED_MODEL_FLAG) return
    await prepareBundledModel()
    showToast(say('toast.t058'))
  } catch { /* 静默：发消息时 loadDeviceModel 会重试并给出明确错误 */ }
}

/** 消息条数一变就贴底：新回一条、插入一条分隔、历史加载完，都归这一条规则管 */
watch(() => messages.value.length, () => { nextTick(scrollToBottom) })
onUnmounted(() => {
  if (proactiveTimer) { clearInterval(proactiveTimer); proactiveTimer = null }
  if (stoppedNoteTimer) { clearTimeout(stoppedNoteTimer); stoppedNoteTimer = null }
  genSeq++
  try { cancelGenerate() } catch { /* 忽略 */ }
  if (wakeTimerRef) { clearInterval(wakeTimerRef); wakeTimerRef = null }
  stopSpeak()
  hideToast()
  clearTimeout(phaseTimer)
  clearTimeout(summonTimer)
  clearTimeout(summonReplyTimer)
  clearTimeout(feedbackTimer)
  clearTimeout(feedbackShowTimer)
})
</script>

<style scoped>
.page {
  position: relative;
  width: 100vw;
  height: 100vh;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--paper);
  color: var(--ink);
  font-family: var(--sans);

  /* ===== 全屏取景：舞台 = 整块屏幕 =====
     画面上不再有那只画的猫，所以聊天区不必再为它让出半屏。
     让位线收到 12vh：只够让过顶部那颗猫名 pill 和 SUBJECT 字幕。
     原来是 17vh，多出来的那 100 多个像素是纯空白，却把聊天区挤矮 ——
     三条消息就装不下，一进来就得滚，最早那条被视口顶边切成半截
     （气泡没了、只剩时间戳和半个头像）。宁可让背景少露一点。 */
  --stage-x: 0rpx;
  --stage-top: 0rpx;
  --stage-h: 100vh;
  --stage-bottom: 100vh;
  /* 页眉高度 = 猫名 pill + 一条下沿（SUBJECT 字幕已删，这里跟着收 32rpx）。
     聊天流的可滚区从屏幕顶边起算，内容藏进这一段的高度就是页眉底衬的高度，
     所以这个值必须和 .topbar 的实际高度对齐（pad 18 + pill 88 + 10rpx ≈ 116rpx，
     留一点余量给下沿的雾化）。 */
  --head-h: calc(var(--safe-top) + 128rpx);
}

/* 小屏断点放在样式表末尾 —— 它必须排在 .head-cap
   的基础规则之后才生效。早先写在 .page 下面，会被后面的基础规则整块盖掉。 */

/* ============ ① 猫画面：固定背景层，全程静止 ============
   舞台尺度在 .page 上定义（--stage-*），这里只消费。 */
.cam {
  position: absolute;
  inset: 0;
  z-index: 0;
  overflow: hidden;
  /* 取景画面的"室内景"：上方窗光、左下暖影、底部地面渐深。
     底部一定要比中部深 —— 气泡浮在这上面，blur 才能咬出玻璃的色差；
     之前底部被 shade 铺成纸色，气泡看着就是一块死白。 */
  /* 取景画面的"室内景"。猫删掉之后上半屏空出来了，
     原来顶部那块 .98 的近白就被看得一清二楚 —— 像没渲染完。
     现在顶部压到 .74，再从窗的方向斜打一道柔光带进来，
     空的地方也有"房间里的一束光"，而不是一块白。 */
  background:
    linear-gradient(118deg, transparent 34%, rgba(255, 244, 218, .52) 52%, rgba(255, 238, 205, .28) 66%, transparent 82%),
    radial-gradient(58% 42% at 74% 20%, rgba(255, 247, 225, .74), transparent 66%),
    radial-gradient(46% 34% at 10% 80%, rgba(186, 160, 118, .40), transparent 72%),
    linear-gradient(180deg, #f2e9d8 0%, #efe5d2 44%, #e2d2b6 76%, #d3bf9f 100%);
}
/* 取景画面：铺满整屏。猫和照片都落在这里，坐标 = 屏幕坐标 */
.cam-stage {
  position: absolute;
  z-index: 1;
  inset: 0;
  pointer-events: none;
}
/* 落地窗（.cam-window / .window-mullion）已整块删掉。
   它本来是"室内景"的一部分：右侧一块淡白玻璃 + 一道竖棂，
   从屏高 250rpx 一路落到屏幕底，好让半透明气泡压上去"咬"出玻璃感。
   但气泡本身就是 66% 透的玻璃，那圈白边、白面、圆角会整块透进气泡里，
   看着就像有张白卡片压在聊天记录上（用户就是这么报的）。
   而它现在只剩顶上十几像素的空场可用 —— 全屏取景之后，
   窗的位置早已被聊天区占满，留着必然闯进气泡。
   要"气泡后面有东西可透"，靠 .cam 的斜向窗光和左下植物就够了。 */
.cam-plant {
  position: absolute;
  left: -48rpx;
  bottom: 220rpx;
  width: 288rpx;
  height: 430rpx;
  /* 叶子是气泡左侧唯一一块有明确色相的东西，加深一档，
     玻璃气泡压上去时左边缘会泛出绿味，层次才立得住 */
  /* 三片叶子压淡 + 拉成细长形：原先三个圆点隔着玻璃像"没加载出来的图片"，
     现在只留一抹若有若无的绿味，不抢气泡。 */
  background:
    radial-gradient(ellipse 46rpx 168rpx at 30% 28%, rgba(96, 118, 84, .24), transparent 74%),
    radial-gradient(ellipse 40rpx 148rpx at 70% 46%, rgba(96, 118, 84, .20), transparent 74%),
    radial-gradient(ellipse 44rpx 160rpx at 42% 74%, rgba(96, 118, 84, .15), transparent 74%);
  filter: blur(6rpx);
}
/* 那根 840rpx 的横向窗台线（.cam-sill）也一起删了：
   它是落地窗的下沿，窗没了它就是半空中一条 3rpx 的白线，
   横穿聊天区、还会透进玻璃气泡。 */
/* 刚拍下的那张：拍完直接浮在最上层看。
   以前它挂在背景层（.cam 里，z0），被聊天气泡整块压住 ——
   前置自拍刚拍完 "人猫同框"，屏幕上却只露出两三个色块，等于没拍到。
   现在盖一层薄雾，照片居中放大到 62vh，点任意处收起。 */
.shot-layer {
  position: absolute;
  z-index: 20;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 18rpx;
  padding: 0 56rpx;
  background: rgba(30, 25, 20, .34);
  backdrop-filter: blur(3px);
  -webkit-backdrop-filter: blur(3px);
  animation: shot-in .24s ease both;
}
.shot-img {
  width: 100%;
  max-height: 62vh;
  border-radius: 22rpx;
  border: 6rpx solid rgba(255, 255, 255, .9);
  box-shadow: 0 40rpx 60rpx rgba(50, 36, 20, .38);
  background: #2a2620;
}
.shot-tip {
  font: 600 var(--fs-micro)/1 var(--mono);
  letter-spacing: 3rpx;
  color: rgba(255, 255, 255, .78);
}
@keyframes shot-in {
  from { opacity: 0; }
  to { opacity: 1; }
}
/* 压暗层只压顶部（让猫名 pill 和 SUBJECT 字幕有底），底部几乎不压 ——
   原来底部铺到 .76 的纸色，等于把取景画面下半截抹平了，玻璃气泡透无可透。 */
.cam-shade {
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, rgba(255, 255, 255, .24) 0, transparent 22%, transparent 100%);
  pointer-events: none;
}
/* ============ 页眉底衬 ============
   滚动区从屏幕顶边起，气泡会一直滚到 y=0 才被裁。
   这层米色玻璃压在页眉那一段上，把滚过去的内容糊掉/盖掉 ——
   于是"被切一半的气泡"永远藏在页眉里，屏幕上不会出现悬在半空的半条消息。
   下沿不画线，改用一道向下的柔影：那半条气泡看起来就是"滑到悬浮页眉下面了"，
   和 iOS 导航栏下面的处理一样。 */
.head-veil {
  position: absolute;
  z-index: 6;
  top: 0;
  left: 0;
  right: 0;
  height: var(--head-h);
  /* 不透明度给到 .985：留 1.5% 只为让背后的窗光有一点点透气，
     再多就会把滚过去的气泡文字透出来（实测 .94 时能看见"点一下听"的灰影）。 */
  background: rgba(246, 241, 231, .985);
  backdrop-filter: blur(18px) saturate(1.06);
  -webkit-backdrop-filter: blur(18px) saturate(1.06);
  pointer-events: none;
}
/* 下沿再续 26px 的雾化：被裁掉的那半行字不会留下半截字形，
   而是"化"进页眉里 —— 硬切线会把气泡和文字一刀切断，看着像贴纸被裁了边。 */
.head-veil::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  top: 100%;
  height: 26px;
  background: linear-gradient(180deg, rgba(246, 241, 231, .97) 0, rgba(246, 241, 231, .55) 45%, rgba(246, 241, 231, 0) 100%);
}

/* ============ 顶部：猫名 + 改名（原刊头已删） ============
   绝对定位：聊天流现在是页面的第一个流内元素（从屏幕顶边起），
   页眉这一层浮在它上面。放在流里会把聊天区往下顶 60px，负 margin 再拉回来的做法
   容易差十几像素（拉过头就伸到屏幕外，差一点又一个像素被页眉吃掉）。 */
.topbar {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  z-index: 7;
  display: flex;
  align-items: center;
  /* 顶部 18rpx：导航栏去掉后这里就是屏幕最顶，紧贴会被状态栏/挖孔压住，
     留一点点呼吸；原来那 8rpx 是给导航栏底边留的缝，现在不够用。 */
  padding: 18rpx 28rpx 10rpx;
}
.persona-pill {
  position: relative;
  display: inline-flex;
  align-items: center;
  /* 实测过被压成 9px 宽、两个字竖着排的畸形：flex 容器里没有 width 约束时会塌。
     显式给 max-content 把它锁成"内容多宽就多宽"，同时不让它参与收缩。 */
  flex: none;
  width: max-content;
  max-width: 420rpx;
  gap: 10rpx;
  min-height: 88rpx;
  padding: 0 18rpx;
  border-radius: var(--r-pill);
  border: 2rpx solid var(--line);
  background: rgba(255, 255, 255, .5);
}
/* 28px 高的小胶囊点不到：热区上下各撑 16rpx，凑到 44px，视觉仍是小 chip */
.persona-pill::after { content: ''; position: absolute; left: 0; right: 0; top: -16rpx; bottom: -16rpx; }
.live-dot { width: 12rpx; height: 12rpx; border-radius: 50%; background: var(--rust); flex: none; }
.pp-name { font: 600 max(26rpx, 11px)/1 var(--serif); letter-spacing: 1rpx; color: var(--ink); white-space: nowrap; }
.pp-more {
  font: 600 max(20rpx, 11px)/1 var(--mono);
  color: var(--rust-deep);
  padding: 2rpx 8rpx;
  border-radius: var(--r-pill);
  background: var(--rust-soft);
}

/* ============ 备份过期条：挂在「SUBJECT · 猫名」下面一行，不参与布局 ============
   放流里会正好盖住那行小字（它在 .cam 里绝对定位，顶栏下方就是它），
   所以这里也走绝对定位，落在它下面，避免多一条又把聊天区挤矮一截。 */
.bk-nag {
  position: absolute;
  z-index: 8;
  left: 32rpx;
  right: auto;
  /* 挂在页眉下沿：页眉那一段现在被聊天流占用，写死 146rpx 会压到字幕和切边上。
     宽度收成内容宽 —— 通栏的白条压在页眉下面，看着像第二条标题栏。 */
  top: calc(var(--head-h) + 10rpx);
  max-width: calc(100% - 64rpx);
  display: inline-flex;
  align-items: center;
  gap: 12rpx;
  padding: 14rpx 20rpx;
  border-radius: var(--r-pill);
  border: 2rpx solid rgba(169, 80, 47, .26);
  background: rgba(255, 248, 236, .84);
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
}
.bk-nag-txt { font: 400 max(23rpx, 11px)/1.3 var(--sans); color: rgba(33, 30, 26, .78); }
.bk-nag-go { font: 600 max(23rpx, 11px)/1.3 var(--serif); color: var(--rust-deep); }
.bk-nag-x {
  margin-left: auto; min-width: 44px; min-height: 44px;
  display: inline-flex; align-items: center; justify-content: center;
  padding: 4rpx 6rpx; font: 400 max(22rpx, 11px)/1 var(--sans); color: var(--faint);
}
.bk-nag:active { opacity: .78; }

/* ============ 首次启动提示：贴在舞台下方 ============
   原来按 bottom 锚定，猫占满上半屏时正好落在它脚下；
   现在舞台有了明确底边，改成跟着舞台走，猫一大一小都不会脱节。 */
/* 整组空态：说明与按钮纵向排布，高度随字号增长（小屏 / 200% 字号都不会互相压住） */
.empty-wrap {
  position: absolute;
  z-index: 8;
  left: 50%;
  top: 40%;
  transform: translate(-50%, -50%);
  width: 84%;
  max-width: 560rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 28rpx;
  text-align: center;
}
.empty-hint {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10rpx;
  text-align: center;
  pointer-events: none;
}
.eh-line, .eh-known, .eh-promise, .eh-group { overflow-wrap: anywhere; word-break: break-word; }
.eh-line { font: 700 32rpx/1.4 var(--serif); letter-spacing: 1rpx; color: var(--ink); }
/* 认猫完成后的一句「它记住了：…」—— 新用户第一眼的「它知道我家猫」 */
.eh-known { display: inline-block; margin-top: 10rpx; padding: 10rpx 22rpx; border-radius: 14rpx; background: rgba(169, 80, 47, .08); font: 500 max(24rpx, 12px)/1.5 var(--sans); color: var(--rust-deep); }
.eh-promise { font: 400 max(22rpx, 11px)/1.5 var(--serif); color: var(--rust); opacity: .9; letter-spacing: 1rpx; }
.eh-group { font: 400 max(21rpx, 11px)/1.4 var(--sans); color: var(--rust); opacity: .82; }
/* 空态示例：可点短句，点一下直接发出去 */
.eh-egs { flex: none; display: flex; flex-direction: column; align-items: center; gap: 12rpx; max-width: 92%; }
.eh-egs-t { font: 600 max(22rpx, 11px)/1.3 var(--sans); color: var(--muted); }
.eh-egs-row { display: flex; flex-wrap: wrap; justify-content: center; gap: 12rpx; }
.eh-eg {
  min-height: 44px; display: inline-flex; align-items: center; padding: 0 24rpx;
  border-radius: 999rpx; background: rgba(255, 255, 255, .72);
  border: 2rpx solid var(--line);
  font: 500 max(24rpx, 11px)/1.3 var(--sans); color: var(--rust-deep);
}
.eh-eg:active { opacity: .7; }
.eh-restore {
  flex: none;
  max-width: 100%;
  box-sizing: border-box;
  padding: 12rpx 26rpx;
  border-radius: var(--r-pill);
  border: 2rpx dashed rgba(169, 80, 47, .40);
}
.eh-restore-txt { font: 600 max(24rpx, 11px)/1.4 var(--serif); color: var(--rust-deep); }
.eh-restore:active { opacity: .7; }
.eh-xfer { background: rgba(169, 80, 47, .10); border-style: solid; border-color: rgba(169, 80, 47, .35); }

/* ============ ② 微信式聊天流：可滚区从屏幕顶边起，页眉压在它上面 ============
   为什么不用"把可视区推到页眉下面"（padding-top）：
     可滚区的顶边一旦落在屏幕中间，最早那条消息就被裁在那条线上，
     而线上面是一大片空背景 —— 半条气泡悬在空白里，看着像界面坏了（报过两次）。
     试过的三种修补都不成立：
       ① padding-top 让位 —— 裁切线还在屏幕中间，问题只是下移；
       ② mask 渐隐 —— 渐隐带横跨整个顶部，把一条本来就完整的气泡首行也弄淡了；
       ③ 加不透明遮罩 —— 遮的只是线上方，线下方那半条照样露着。
   现在的做法是把可滚区的顶边挪到屏幕外（负 margin），让裁切发生在页眉里，
   再由 .head-veil 把页眉那一段盖住。任何滚动位置都不会有半条消息悬空。 */
.chat-area {
  position: relative;
  z-index: 5;
  flex: 1;
  min-height: 0;
  width: 100%;
  display: flex;
  flex-direction: column;
  /* 页眉是绝对定位的，这里是页面里第一个流内元素，天然从屏幕顶边起。
     flex:1 把它撑到输入条上沿，可滚区因此覆盖到屏幕最顶。 */
  box-sizing: border-box;
}
.chat {
  position: relative;
  flex: 1;
  min-height: 0;
  width: 100%;
  box-sizing: border-box;
  padding: 0 32rpx;
  /* 这里曾经挂过一层 0→100px 的 mask 渐隐，想软化"最早一条被视口顶边裁掉"的硬边。
     实机结果是反效果：渐隐带横跨了整个可视区顶部一百来像素，把一条**完全在视口内**的
     气泡上半截（正好是首行文字）一起变淡了 —— 用户看到的是"字发虚、气泡没顶边"，
     比硬切更像渲染 bug。撤掉。
     现在顶边是干净的硬裁：内容滚出去就被裁，和微信一样，不再做任何透明度处理。 */
}
/* 键盘弹起：取景画面淡出、聊天区铺满。
   可滚区本来就起于屏幕顶边，这里不用再收让位线。 */
.cam-stage { transition: opacity .22s ease; }
.page.kb-on .cam-stage { opacity: 0; }
.chat-inner {
  min-height: 100%;
  display: flex;
  flex-direction: column;
  gap: 22rpx;
  /* 顶部 = 页眉 + 26px 雾化带 + 24rpx：滚到最顶（或消息很少）时，
     第一条完整地落在雾化带下方，不会被下沿那道过渡弄淡；
     底部 48rpx：最后一条气泡紧贴输入条时会被圆角吃掉一截下缘 */
  padding: calc(var(--head-h) + 26px + 24rpx) 0 48rpx;
  box-sizing: border-box;
}
/* 消息不再用 margin-top:auto 压到底部。
   原来是为了仿微信"最新消息贴输入条"，但那只画的猫占着上半屏，
   沉底刚好把空白藏到猫身后。猫删掉之后，短会话上半屏就空出整整 450px，
   看着像页面没加载完。现在改为顶部对齐（内边距让过页眉）：
   少消息时内容紧接在页眉下方，多消息时照常从底部滚，最新一条仍在底下。 */
/* 滚动锚点：不占视觉，只给 scroll-into-view 一个落点 */
.chat-end { height: 1px; flex: none; }

.row { display: flex; gap: 16rpx; align-items: flex-end; flex: none; }
.row.me { justify-content: flex-end; }
.row.cat { justify-content: flex-start; }
/* 群聊：每只猫一个色标，一眼分清谁在说话。
   色标同时贴在三处——头像圆环、气泡左边那道立边、署名文字。
   只靠头像不够：猫一旦传了照片，照片会盖满整个圆，只剩一圈 2rpx 的边，
   四只猫在记录里就变成四个一样的圆。现在照片外面套一圈实色环 + 一圈淡光晕，照样认得出。 */
.tone-0 { --tone: #B4471F; --tone-soft: rgba(180, 71, 31, .26); } /* 陶红 */
.tone-1 { --tone: #2F5F91; --tone-soft: rgba(47, 95, 145, .26); } /* 靛蓝 */
.tone-2 { --tone: #3F7A45; --tone-soft: rgba(63, 122, 69, .26); } /* 苔绿 */
.tone-3 { --tone: #7A4A9E; --tone-soft: rgba(122, 74, 158, .26); } /* 紫藤 */
.tone-4 { --tone: #B0791E; --tone-soft: rgba(176, 121, 30, .26); } /* 琥珀 */
.tone-5 { --tone: #B03A62; --tone-soft: rgba(176, 58, 98, .26); } /* 玫红 */
.tone-6 { --tone: #1E7A80; --tone-soft: rgba(30, 122, 128, .26); } /* 松青 */
.tone-7 { --tone: #46586B; --tone-soft: rgba(70, 88, 107, .26); } /* 石板 */
.avatar {
  width: 60rpx; height: 60rpx;
  border-radius: 50%;
  display: flex; align-items: center; justify-content: center;
  font-size: var(--fs-sub);
  flex: none;
  border: 4rpx solid var(--tone, rgba(169, 80, 47, .28));
  background: rgba(255, 255, 255, .72);
  /* 外圈淡光晕：照片贴着边也能看出颜色 */
  box-shadow: 0 0 0 3rpx var(--tone-soft, rgba(169, 80, 47, .12));
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
  overflow: hidden;
}
/* 照片铺满圆的直径；画的猫留一圈边，不然 30px 里五官会顶到边缘 */
.avatar-img { width: 100%; height: 100%; border-radius: 50%; }
.avatar-art { width: 74%; height: 74%; }
.me-avatar {
  background: linear-gradient(155deg, #34302a, var(--ink));
  color: var(--paper);
  font-size: var(--fs-micro);
  font-weight: 700;
  border-color: rgba(255, 255, 255, .2);
}
.stack { display: flex; flex-direction: column; align-items: flex-end; gap: 6rpx; max-width: 348rpx; }

/* ---------- 气泡：方案 B 结构 + 两项改进 ---------- */
.bubble {
  position: relative;
  padding: 20rpx 24rpx;
  border-radius: 8rpx 32rpx 32rpx 32rpx;
  font-size: var(--fs-body);
  line-height: 1.65;
  color: var(--ink);
  /* 超长无空格串（连续 X、URL、emoji 串）必须在气泡内折行，
     否则整串从右缘溢出被视口切掉，用户以为消息丢了一半（真机实测 major）。 */
  overflow-wrap: anywhere;
  word-break: break-word;
  min-width: 0;
  transform-origin: left center;
  backface-visibility: hidden;
  transition: background .28s, backdrop-filter .28s, -webkit-backdrop-filter .28s, color .28s, border-color .28s;
}
.bubble.just-updated { animation: bubbleUpdate .45s ease both; }
@keyframes bubbleUpdate { from { opacity: .35; transform: translateY(2px); } to { opacity: 1; transform: none; } }
.bubble.cat {
  max-width: 396rpx;
  /* 玻璃的三件事：透、糊、有色。
     透明度 .66/.54 —— 前提是背后真的有东西可透（窗棂、叶子），
     否则 .54 也只是把一片均匀米色变淡，看着仍是白卡片；
     blur 收到 14px —— 26px 会把背景糊成一块均匀色，等于白透；
     saturate 提到 165%，窗光的暖、叶子的绿才透得上色。 */
  background: linear-gradient(155deg, rgba(255, 253, 249, .66), rgba(252, 245, 233, .54));
  backdrop-filter: blur(14px) saturate(165%);
  -webkit-backdrop-filter: blur(14px) saturate(165%);
  border: 2rpx solid rgba(255, 255, 255, .84);
  border-left: 8rpx solid var(--tone, var(--rust));
  /* 内侧顶边那道 2rpx 白高光是"玻璃厚度"，压太亮会把透出来的背景盖掉 */
  box-shadow: inset 0 2rpx 0 rgba(255, 255, 255, .74), inset 0 0 0 2rpx rgba(120, 96, 60, .05), 0 24rpx 60rpx rgba(92, 70, 42, .13);
}
/* 我 = 陶土 rust 玻璃：暖棕半透明 + blur，透出后方画面 */
.bubble.me {
  max-width: 344rpx;
  transform-origin: right center;
  border-radius: 32rpx 8rpx 32rpx 32rpx;
  color: var(--paper);
  background: linear-gradient(155deg, rgba(169, 80, 47, .80), rgba(120, 52, 30, .74));
  backdrop-filter: blur(18px) saturate(120%);
  -webkit-backdrop-filter: blur(18px) saturate(120%);
  border: 2rpx solid rgba(255, 255, 255, .32);
  box-shadow: inset 0 2rpx 0 rgba(255, 255, 255, .42), inset 0 0 0 2rpx rgba(169, 80, 47, .22), 0 24rpx 56rpx rgba(92, 52, 30, .20);
  text-shadow: 0 2rpx 4rpx rgba(74, 36, 20, .34);
}

/* =====【改进②-A】历史气泡：只退一档，不退出可读范围 =====
   原来背景 .30、文字 .72，白字压在浅粉上对比度不到 2:1，
   每次重开 App 所有旧消息都像坏掉一样发白。改成 .62 / .95。 */
.bubble.cat.hist {
  max-width: 344rpx;
  background: linear-gradient(155deg, rgba(255, 255, 255, .72), rgba(255, 255, 255, .58));
  backdrop-filter: blur(8px) saturate(105%);
  -webkit-backdrop-filter: blur(8px) saturate(105%);
  border-color: rgba(255, 255, 255, .62);
  border-left-color: var(--tone, rgba(169, 80, 47, .55));
  box-shadow: inset 0 2rpx 0 rgba(255, 255, 255, .72), 0 12rpx 32rpx rgba(92, 70, 42, .06);
  color: rgba(33, 30, 26, .78);
}
.bubble.cat.hist .quote { color: rgba(33, 30, 26, .86); }
/* 历史消息只把色标退到七成，不退回灰字——退成灰的就没法认人了 */
.bubble.cat.hist .byline-l { color: var(--tone, rgba(33, 30, 26, .58)); opacity: .82; }
.bubble.cat.hist .emotion { opacity: .7; }
.bubble.me.hist {
  max-width: 300rpx;
  background: linear-gradient(155deg, rgba(169, 80, 47, .72), rgba(120, 52, 30, .66));
  backdrop-filter: blur(8px) saturate(108%);
  -webkit-backdrop-filter: blur(8px) saturate(108%);
  border-color: rgba(255, 255, 255, .26);
  box-shadow: inset 0 2rpx 0 rgba(255, 255, 255, .28), 0 12rpx 28rpx rgba(92, 70, 42, .08);
  color: rgba(243, 238, 228, .96);
}
.bubble.me.hist .vdur { color: rgba(243, 238, 228, .80); }
.row.hist-row .meta { opacity: .5; }
.divider.hist-div text { opacity: .52; }

/* =====【改进②-B】上翻看历史：整条流再退一档 ===== */
.chat.history-mode .bubble.hist.cat {
  background: linear-gradient(155deg, rgba(255, 255, 255, .62), rgba(255, 255, 255, .50));
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
}
.chat.history-mode .bubble.hist.me {
  background: linear-gradient(155deg, rgba(169, 80, 47, .62), rgba(120, 52, 30, .56));
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
}
.chat.history-mode .bubble:not(.hist) { opacity: .9; }

/* =====【改进②-C】滑过猫脸：退一档就够，别退到看不见 =====
   原来 .18 背景 + .5 文字，正好在用户滑动的瞬间最难读；
   现在靠 blur 做区分，字保持可读。 */
.bubble.cat.over-face {
  background: linear-gradient(155deg, rgba(255, 255, 255, .58), rgba(255, 255, 255, .46)) !important;
  backdrop-filter: blur(10px) saturate(110%) !important;
  -webkit-backdrop-filter: blur(10px) saturate(110%) !important;
  color: rgba(33, 30, 26, .82) !important;
}
.bubble.cat.over-face .quote { color: rgba(33, 30, 26, .88) !important; }
/* 我自己的气泡压到猫身上时，原来被降到 .18 底色 + .7 字，
   白字压浅粉几乎看不见。压过猫只该轻微退后，不能退到读不出。 */
.bubble.me.over-face {
  background: linear-gradient(155deg, rgba(169, 80, 47, .74), rgba(120, 52, 30, .68)) !important;
  color: rgba(243, 238, 228, .96) !important;
}

/* 气泡内部结构 */
.quote { display: block; font: 600 var(--fs-sub)/1.7 var(--serif); letter-spacing: 1rpx; white-space: pre-wrap; }
/* 动作是舞台提示，不是台词：小一号、淡一档、不抢行 */
.q-act { font-size: .9em; font-weight: 400; color: rgba(33, 30, 26, .46); }
.byline {
  margin-top: 14rpx;
  padding-top: 12rpx;
  border-top: 2rpx solid rgba(33, 30, 26, .12);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16rpx;
}
.byline-l {
  /* 11.4px 在真机上偏小，名字和时间是每一条都要扫的信息，提到 24rpx(≈12.4px) */
  font: 700 max(24rpx, 11px)/1 var(--mono);
  letter-spacing: 1.6rpx;
  color: var(--tone, var(--muted));
}
.byline-tag { flex: none; font: 600 max(20rpx, 11px)/1 var(--mono); letter-spacing: 1rpx; color: var(--faint); }
.emotion { display: flex; align-items: center; gap: 10rpx; font: 600 var(--fs-micro)/1 var(--sans); color: var(--rust); }
.emotion-dot { width: 10rpx; height: 10rpx; border-radius: 50%; background: var(--rust); }

/* 到点提醒：猫味气泡下方的玻璃操作胶囊（沿用方案 B rust + serif） */
.card-src { margin-top: 14rpx; }
.card-src text { font: 400 max(22rpx, 11px)/1.3 var(--sans); color: var(--faint); }
.memo-src { margin-top: 16rpx; }
.memo-src text { font: 500 max(23rpx, 11px)/1.3 var(--sans); color: var(--rust-deep); border-bottom: 2rpx dashed rgba(140,44,26,.4); }
.rem-actions { display: flex; flex-wrap: wrap; gap: 12rpx; margin-top: 18rpx; }
.rem-pill {
  min-height: 44px;
  display: inline-flex; align-items: center;
  padding: 0 22rpx;
  border-radius: var(--r-pill);
  font: 600 var(--fs-micro)/1 var(--serif);
  letter-spacing: 1rpx;
  color: var(--rust);
  background: linear-gradient(155deg, rgba(255, 255, 255, .82), rgba(255, 255, 255, .58));
  border: 2rpx solid rgba(255, 255, 255, .92);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  box-shadow: inset 0 2rpx 0 rgba(255, 255, 255, .95), 0 10rpx 24rpx rgba(92, 70, 42, .12);
}
/* 微信式：没点之前是静止的语音条（表示可点播），点了才跳动 */
.wave { display: flex; gap: 6rpx; align-items: center; height: 24rpx; margin-top: 14rpx; }
.wave-play { width: 0; height: 0; border-left: 11rpx solid var(--rust); border-top: 7rpx solid transparent; border-bottom: 7rpx solid transparent; opacity: .85; margin-right: 2rpx; }
.wave-bar { width: 4rpx; border-radius: 2rpx; background: var(--rust); opacity: .5; }
.wave-hint { font: 400 max(18rpx, 11px)/1 var(--sans); color: var(--faint); margin-left: 8rpx; letter-spacing: 1rpx; }
.wave.playing .wave-bar { opacity: 1; animation: wave-v .4s ease-in-out infinite alternate; }
.w1 { height: 10rpx; }
.w2 { height: 20rpx; animation-delay: .1s; }
.w3 { height: 12rpx; animation-delay: .2s; }
.w4 { height: 24rpx; animation-delay: .3s; }
.w5 { height: 14rpx; animation-delay: .4s; }
.w6 { height: 18rpx; animation-delay: .5s; }
.w7 { height: 10rpx; animation-delay: .6s; }
.wave.mine { margin-top: 0; }
.wave.mine .wave-bar { background: var(--paper); }
.voice-note { font: 500 var(--fs-caption)/1.5 var(--sans); color: rgba(243, 238, 228, .82); }
.vdur { display: block; font: 600 var(--fs-micro)/1 var(--mono); letter-spacing: 2rpx; color: rgba(243, 238, 228, .72); margin-top: 12rpx; }
.meta { font: 500 var(--fs-micro)/1 var(--mono); letter-spacing: 1.6rpx; color: var(--muted); padding: 0 4rpx; text-shadow: 0 2rpx 0 rgba(255, 255, 255, .5); }

/* 对话里的「记一笔」建议胶囊。右对齐跟随"我"的气泡，不遮挡台词 */
/* 状态镜一行（B2，在输入区上方）：精力 · 肚子(有记录才出现) · 心情 — 一句为什么 · 日记 ›
   200% 字号允许换行；点整行进它的日记 */
.mirror-row { display: flex; }
.mirror-line {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  column-gap: 8rpx;
  row-gap: 2rpx;
  min-height: 44rpx;
  padding: 0 6rpx;
  box-sizing: border-box;
}
.mirror-line text { white-space: nowrap; flex: none; }
.ml-k { font: 400 max(21rpx, 11px)/1.3 var(--sans); color: var(--muted); }
.ml-v { font: 600 max(22rpx, 11px)/1.3 var(--sans); color: var(--ink); }
.ml-sep { font: 400 max(18rpx, 11px)/1.3 var(--sans); color: var(--faint); }
.mirror-line .ml-why {
  flex: 1 1 auto;
  min-width: 0;
  font: 400 max(21rpx, 11px)/1.3 var(--sans);
  color: var(--muted);
  overflow: hidden;
  text-overflow: ellipsis;
}
.mirror-line .ml-go { color: var(--rust-deep); font: 600 max(21rpx, 11px)/1.3 var(--sans); margin-left: auto; }
.mirror-row:active { opacity: .72; }
.fed-row { display: flex; align-items: center; }
.fed-chip { display: inline-flex; align-items: center; gap: 8rpx; min-height: 60rpx; padding: 0 20rpx; border-radius: var(--r-pill); background: rgba(255, 255, 255, .5); border: 2rpx solid var(--line); }
.fed-chip:active { opacity: .72; }
.fed-ic { font-size: 22rpx; line-height: 1; opacity: .85; }
.fed-t { font: 500 max(22rpx, 11px)/1.2 var(--sans); color: var(--muted); }
/* B1 草稿卡（用户消息下） */
.draft-card { margin-top: 10rpx; padding: 18rpx 20rpx; border-radius: 20rpx; background: rgba(255, 255, 255, .78); border: 2rpx solid var(--line); box-sizing: border-box; max-width: 100%; min-width: 480rpx; }
.draft-t { display: block; font: 600 max(24rpx, 12px)/1.45 var(--sans); color: var(--ink); }
.draft-acts { display: flex; align-items: center; flex-wrap: wrap; gap: 10rpx; margin-top: 14rpx; }
.draft-btn { min-height: 68rpx; box-sizing: border-box; padding: 0 20rpx; border-radius: var(--r-pill); display: inline-flex; align-items: center; justify-content: center; background: rgba(169, 80, 47, .08); border: 2rpx solid rgba(169, 80, 47, .24); }
.draft-btn text { font: 600 max(23rpx, 11px)/1 var(--sans); color: var(--rust-deep); }
.draft-btn.primary { background: linear-gradient(180deg, #b45a37, var(--rust-deep)); border-color: transparent; }
.draft-btn.primary text { color: var(--paper); }
.draft-btn.ghost { background: transparent; border-color: var(--line); }
.draft-btn.ghost text { color: var(--muted); }
.draft-btn:active { opacity: .74; }
.draft-saved { font: 500 max(23rpx, 11px)/1.2 var(--sans); color: var(--muted); }
.draft-pick { margin-top: 10rpx; display: flex; flex-direction: column; gap: 10rpx; }
.draft-pick-t { display: block; font: 500 max(23rpx, 11px)/1.3 var(--sans); color: var(--muted); }
.draft-pick-row { display: flex; flex-wrap: wrap; gap: 10rpx; }
.draft-cat { min-height: 64rpx; box-sizing: border-box; padding: 0 24rpx; border-radius: var(--r-pill); display: inline-flex; align-items: center; background: var(--rust-soft); border: 2rpx solid rgba(169, 80, 47, .32); }
.draft-cat text { font: 600 max(24rpx, 12px)/1 var(--sans); color: var(--rust-deep); }
.draft-cat:active { opacity: .74; }
/* 多猫：草稿卡归属猫（可点重选） */
.draft-target { display: inline-flex; align-items: center; gap: 10rpx; margin-top: 8rpx; min-height: 52rpx; box-sizing: border-box; padding: 6rpx 16rpx; border-radius: var(--r-pill); background: rgba(169, 80, 47, .07); border: 2rpx solid rgba(169, 80, 47, .22); }
.draft-target-t { font: 600 max(23rpx, 11px)/1.2 var(--sans); color: var(--rust-deep); }
.draft-target-x { font: 500 max(22rpx, 10.5px)/1.2 var(--sans); color: var(--muted); text-decoration: underline; }
.draft-target:active { opacity: .74; }
/* B1 跟进卡（输入区上方） */
/* position+z-index 必须给：.cam 是 absolute z-index:0 的装饰层，静态定位的卡片会被它盖住（DOM 在、屏上不见） */
.follow-card { position: relative; z-index: 14; flex: none; margin: 0 28rpx 6rpx; padding: 18rpx 22rpx; border-radius: 22rpx; background: rgba(255, 255, 255, .9); border: 2rpx solid rgba(169, 80, 47, .28); box-shadow: 0 8rpx 22rpx rgba(33, 30, 26, .06); }
.follow-head { display: flex; align-items: flex-start; gap: 12rpx; }
.follow-t { flex: 1; min-width: 0; font: 500 max(24rpx, 12px)/1.5 var(--sans); color: var(--ink); }
.follow-x { flex: none; padding: 2rpx 8rpx; font-size: 26rpx; line-height: 1.2; color: var(--muted); }
.follow-acts { display: flex; gap: 12rpx; margin-top: 14rpx; }
.f-btn { flex: 1 1 0; min-width: 0; min-height: 72rpx; box-sizing: border-box; padding: 0 10rpx; display: flex; align-items: center; justify-content: center; border-radius: 18rpx; background: rgba(243, 238, 228, .92); border: 2rpx solid var(--line); }
.f-btn text { font: 600 max(24rpx, 12px)/1.2 var(--sans); color: var(--ink); white-space: nowrap; }
.f-btn.warn { background: rgba(181, 53, 42, .08); border-color: rgba(181, 53, 42, .3); }
.f-btn.warn text { color: #8e2a20; }
.f-btn:active { opacity: .74; }
.exp-hint {
  align-self: flex-end;
  min-height: 44px; display: inline-flex; align-items: center;
  margin-top: 8rpx;
  padding: 0 24rpx;
  border-radius: var(--r-pill);
  background: rgba(169, 80, 47, .10);
  border: 2rpx solid rgba(169, 80, 47, .30);
}
.exp-hint:active { opacity: .7; }
.exp-hint.undone { opacity: .45; pointer-events: none; }
.exp-hint-t {
  font: 600 max(24rpx,11px)/1 var(--sans);
  letter-spacing: 1rpx;
  color: var(--rust-deep);
}

/* 微信式时间分隔 */
.divider { display: flex; align-items: center; justify-content: center; flex: none; padding: 4rpx 0; }
.divider text {
  font: 600 var(--fs-micro)/1 var(--mono);
  letter-spacing: 2.4rpx;
  color: var(--muted);
  padding: 8rpx 18rpx;
  border-radius: var(--r-pill);
  background: rgba(243, 238, 228, .72);
  text-shadow: 0 2rpx 0 rgba(255, 255, 255, .6);
}

/* 它在想：跳点状态 */
.think {
  align-self: flex-start;
  display: flex;
  align-items: center;
  gap: 20rpx;
  padding: 16rpx 24rpx;
  border-radius: 8rpx 28rpx 28rpx 28rpx;
  font: italic var(--fs-caption)/1.4 var(--serif);
  color: var(--muted);
  flex: none;
}
.dots { display: flex; gap: 8rpx; }
.dot { width: 10rpx; height: 10rpx; border-radius: 50%; background: var(--rust); animation: blink 1.2s infinite; }
.d2 { animation-delay: .15s; }
.d3 { animation-delay: .3s; }
.think-txt { display: flex; flex-direction: column; gap: 6rpx; }
.think-stop {
  flex: none; margin-left: 8rpx;
  min-height: 44px; min-width: 88rpx; padding: 0 24rpx;
  display: inline-flex; align-items: center; justify-content: center;
  border-radius: var(--r-pill);
  border: 2rpx solid rgba(169, 80, 47, .28);
  background: rgba(255, 255, 255, .62);
  font: 600 max(23rpx, 11px)/1 var(--sans); letter-spacing: 1rpx; color: var(--rust-deep);
}
.think-stop:active { opacity: .7; }
.think.wake .think-stop { align-self: flex-end; }
.think-sub { font: 400 max(20rpx, 11px)/1.3 var(--sans, var(--serif)); opacity: .72; }
/* 首次唤醒：比常规等待更醒目，带一条往复扫描的进度条，避免"像卡死" */
.think.wake {
  flex-direction: column; align-items: stretch; gap: 14rpx;
  padding: 22rpx 26rpx; border: 2rpx solid rgba(180,71,31,.28);
  box-shadow: 0 8rpx 30rpx rgba(180,71,31,.10);
}
.think.wake .dots { align-self: flex-start; }
.think.wake .think-txt > text:first-child { color: var(--rust); font-weight: 600; }
.wake-bar { width: 100%; height: 6rpx; border-radius: 6rpx; background: rgba(180,71,31,.14); overflow: hidden; }
.wake-fill {
  width: 35%; height: 100%; border-radius: 6rpx; background: var(--rust);
  animation: wake-scan 1.6s ease-in-out infinite;
}
@keyframes wake-scan { 0% { transform: translateX(-100%); } 100% { transform: translateX(300%); } }
.round-done {
  align-self: center; margin: 8rpx 0 18rpx;
  font: italic max(20rpx, 11px)/1.4 var(--serif); color: var(--muted); opacity: .7;
  animation: done-in .35s ease both;
}
@keyframes done-in { from { opacity: 0; transform: translateY(8rpx); } to { opacity: .7; transform: none; } }

/* ===== 气泡生命周期 ===== */
.bubble.cat.life-in { animation: bubble-in-cat 560ms cubic-bezier(.24, 1, .36, 1) both; }
.bubble.me.life-in { animation: bubble-in-me 560ms cubic-bezier(.24, 1, .36, 1) both; }
.bubble.cat.life-out { animation: bubble-out-cat 380ms cubic-bezier(.5, 0, .75, .4) both; }
.bubble.me.life-out { animation: bubble-out-me 380ms cubic-bezier(.5, 0, .75, .4) both; }
@keyframes bubble-in-cat {
  0% { opacity: 0; transform: translate(-28rpx, 30rpx) scale(.62); }
  58% { opacity: 1; transform: translate(0, -4rpx) scale(1.045); }
  78% { transform: translate(0, 0) scale(.985); }
  100% { opacity: 1; transform: translate(0, 0) scale(1); }
}
@keyframes bubble-in-me {
  0% { opacity: 0; transform: translate(28rpx, 30rpx) scale(.62); }
  58% { opacity: 1; transform: translate(0, -4rpx) scale(1.045); }
  78% { transform: translate(0, 0) scale(.985); }
  100% { opacity: 1; transform: translate(0, 0) scale(1); }
}
@keyframes bubble-out-cat {
  0% { opacity: 1; transform: translate(0, 0) scale(1); }
  30% { opacity: .88; transform: translate(0, 2rpx) scale(.93); }
  100% { opacity: 0; transform: translate(-32rpx, -24rpx) scale(.5); }
}
@keyframes bubble-out-me {
  0% { opacity: 1; transform: translate(0, 0) scale(1); }
  30% { opacity: .88; transform: translate(0, 2rpx) scale(.93); }
  100% { opacity: 0; transform: translate(32rpx, -24rpx) scale(.5); }
}

/* ============ 输入区（三形态） ============ */
.composer {
  position: relative;
  z-index: 14;
  flex: none;
  padding: 16rpx 28rpx 12rpx;
  display: flex;
  flex-direction: column;
  gap: 16rpx;
  background: linear-gradient(180deg, rgba(243, 238, 228, 0), rgba(243, 238, 228, .94) 44%);
  border-top: 2rpx solid rgba(33, 30, 26, .08);
}

/* 横屏 / 分屏：视口高度骤降时压缩上下固定区，把空间还给消息。
   实测 693×272 时 topbar 占 22%、composer 占 24%、消息区只剩 58%
   （157px，一条完整气泡都放不下）。这里把两者各压掉约 20px。 */
@media (orientation: landscape) and (max-height: 520px) {
  .topbar { padding: 4rpx 20rpx 4rpx; }
  .persona-pill { min-height: 56rpx; }
  .composer { padding: 6rpx 20rpx 6rpx; gap: 8rpx; }
}
.inputrow { display: flex; gap: 14rpx; align-items: center; }
.iconbtn {
  /* 走 token 拿物理下限：320dp 上 96rpx 只有 41px，低于 44pt 触控下限；
     390dp 上 96rpx=50px，max() 取大值，视觉不变。 */
  width: var(--tap-primary); height: var(--tap-primary);
  flex: none;
  border-radius: 50%;
  display: flex; align-items: center; justify-content: center;
  border: 2rpx solid rgba(33, 30, 26, .14);
  background: rgba(255, 255, 255, .66);
  color: var(--ink);
  font-size: var(--fs-card);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  box-shadow: inset 0 2rpx 0 rgba(255, 255, 255, .9);
  -webkit-user-select: none; user-select: none; -webkit-touch-callout: none;
}
.iconbtn.hot { color: var(--rust); border-color: rgba(169, 80, 47, .45); background: rgba(255, 255, 255, .92); }
.iconbtn.spin { transform: rotate(45deg); }
.field-wrap { position: relative; flex: 1; min-width: 0; }
.field {
  width: 100%;
  box-sizing: border-box;
  height: 96rpx;
  border-radius: var(--r-input);
  padding: 0 24rpx;
  font-size: var(--fs-body);
  color: var(--ink);
  background: rgba(255, 255, 255, .66);
  border: 2rpx solid rgba(33, 30, 26, .14);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  box-shadow: inset 0 2rpx 0 rgba(255, 255, 255, .9);
}

/* 发送：独立在最右，实底 + 两个字。
   高度与输入框齐平，圆角同 --r-input，视觉上是一条控件而不是输入框的一部分。
   出现时轻微放大淡入，让"可以发了"这件事有个交代。 */
.send-btn {
  flex: none;
  min-width: 128rpx;
  /* 比输入框矮 8rpx：等高时两块实色并排会读成"输入框的尾段"，
     矮一点、垂直居中，才像一个独立动作 */
  height: 88rpx;
  padding: 0 26rpx;
  box-sizing: border-box;
  border-radius: var(--r-input);
  display: flex;
  align-items: center;
  justify-content: center;
  font: 600 max(29rpx, 12px)/1 var(--serif);
  letter-spacing: 3rpx;
  color: var(--paper);
  background: var(--rust);
  border: 2rpx solid rgba(255, 255, 255, .22);
  box-shadow: 0 12rpx 28rpx rgba(169, 80, 47, .26), inset 0 2rpx 0 rgba(255, 255, 255, .18);
  animation: sendPop .2s cubic-bezier(.2, .8, .3, 1);
}
.send-btn:active { transform: scale(.95); opacity: .9; }
@keyframes sendPop {
  from { opacity: 0; transform: scale(.86); }
  to { opacity: 1; transform: scale(1); }
}
.panel { padding: 16rpx 4rpx 4rpx; animation: slide .22s ease both; }
/* 破坏性操作：单独一行、小字、低对比，和上面三个工具拉开层级 */
.panel-danger {
  margin-top: 10rpx;
  padding: 14rpx 0 4rpx;
  text-align: center;
  font: 400 max(22rpx, 11px)/1 var(--sans);
  color: var(--faint);
  letter-spacing: 1rpx;
}
.panel-danger:active { opacity: .6; }
/* 6 个工具：3 列 × 2 行（前 3 个「对猫」、后 3 个「记录」正好各占一行）。
   原来是单行横向滚动，200% 字号下标签变宽，第 5 个「记医嘱」被挤出屏外、
   标签还折出孤字。改成固定三列网格后全部在屏内，列宽足够、长标签自然折行。
   高度比原来的单行多一行，但空态在面板打开时本就让位（v-if !activePanel）。 */
.tools-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 16rpx 8rpx;
  padding: 4rpx 0 8rpx;
}
.tool {
  min-width: 0;
  display: flex; flex-direction: column; align-items: center; gap: 8rpx;
  padding: 4rpx 0;
}
/* 分组分隔：现在按行分组，行间 gap 已经拉开了，不再需要左边距 */
.tool.sep { margin-left: 0; }
.tool-i {
  /* 88rpx 在 320dp 上只有 37.5px，低于触控下限，走 token 拿 44px */
  flex: none;
  width: var(--tap-secondary); height: var(--tap-secondary);
  border-radius: 26rpx;
  display: flex; align-items: center; justify-content: center;
  font-size: 44rpx;
  font-style: normal;
  background: linear-gradient(155deg, rgba(255, 255, 255, .82), rgba(255, 255, 255, .56));
  border: 2rpx solid rgba(255, 255, 255, .9);
  box-shadow: inset 0 2rpx 0 rgba(255, 255, 255, .95), 0 12rpx 32rpx rgba(92, 70, 42, .12);
}
.tool-s {
  width: 100%;
  font: 600 max(22rpx, 11px)/1.3 var(--sans);
  letter-spacing: 0; color: var(--muted); text-align: center;
  overflow-wrap: anywhere; word-break: break-word;
}

/* 上翻提示 / 回到最新 */
.hismode {
  position: absolute;
  z-index: 17;
  left: 50%;
  top: 236rpx;
  transform: translateX(-50%);
  display: flex; align-items: center; gap: 12rpx;
  padding: 14rpx 24rpx;
  border-radius: var(--r-pill);
  font: 600 var(--fs-micro)/1 var(--mono);
  letter-spacing: 1.6rpx;
  color: var(--rust);
  white-space: nowrap;
  opacity: 0;
  pointer-events: none;
  transition: opacity .24s, transform .24s;
}
.hismode.on { opacity: 1; pointer-events: auto; }
.jump {
  position: absolute;
  z-index: 16;
  right: 28rpx;
  top: 220rpx;
  display: flex; align-items: center; gap: 10rpx;
  min-height: 88rpx;
  padding: 0 22rpx;
  border-radius: var(--r-pill);
  font: 600 var(--fs-micro)/1 var(--mono);
  color: var(--rust);
  opacity: 0;
  pointer-events: none;
  transform: translateY(-8rpx);
  transition: opacity .24s, transform .24s;
}
/* 视觉 28px 高，热区往外扩到 44px：它悬在消息上方，四周没有别的可点元素 */
.jump::after { content: ''; position: absolute; left: 0; right: 0; top: -8rpx; bottom: -8rpx; }
.jump.on { opacity: 1; pointer-events: auto; transform: translateY(0); }

/* 召唤反馈：贴在回复气泡下方的一行，不再是屏幕中部大卡 */
.meofb {
  align-self: flex-start;
  margin-left: 76rpx;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 12rpx;
  max-width: 480rpx;
  padding: 14rpx 18rpx;
  border-radius: 12rpx 24rpx 24rpx 24rpx;
  flex: none;
}
.meofb-q { font: 500 var(--fs-micro)/1.5 var(--serif); letter-spacing: 1rpx; color: var(--ink); }
.meofb-acts { display: flex; flex-wrap: wrap; gap: 12rpx; }
/* 两个按钮热区 ≥88×44rpx（取 96×48 留余量） */
.meofb-yes, .meofb-no {
  min-width: 96rpx;
  min-height: 44px;
  padding: 0 20rpx;
  border-radius: var(--r-pill);
  display: flex;
  align-items: center;
  justify-content: center;
  font: 600 var(--fs-micro)/1 var(--mono);
  letter-spacing: 1rpx;
  color: var(--rust);
  background: rgba(255, 255, 255, .82);
  border: 2rpx solid rgba(169, 80, 47, .25);
}
.meofb-yes text, .meofb-no text { font: inherit; }
.meofb-no { color: var(--muted); border-color: rgba(33, 30, 26, .15); }

/* 浮层 */
.phase {
  position: absolute;
  z-index: 55;
  left: 50%;
  top: 236rpx;
  transform: translateX(-50%) translateY(-8rpx);
  opacity: 0;
  pointer-events: none;
  padding: 16rpx 28rpx;
  border-radius: var(--r-pill);
  font: 600 var(--fs-micro)/1 var(--mono);
  letter-spacing: 1rpx;
  color: var(--paper);
  background: rgba(169, 80, 47, .94);
  transition: .24s;
  white-space: nowrap;
  max-width: 90%;
  text-align: center;
  box-shadow: 0 16rpx 40rpx rgba(92, 70, 42, .24);
}
.phase.on { opacity: 1; transform: translateX(-50%) translateY(0); }

/* ============ P1-1：气泡长按玻璃菜单 ============ */
/* 原来是 90，低于 uni tabbar 的 998，菜单会被底部导航栏压住，与 .sheet-mask 统一到 1000 */
.menu-mask { position: fixed; inset: 0; z-index: 1000; }
.bubble-menu {
  position: absolute;
  width: 300rpx;
  padding: 12rpx;
  border-radius: var(--r-card-in);
  animation: slide .18s ease both;
  /* 底部小三角指向被长按的气泡。菜单默认出现在手指【上方】，
     所以三角在最下面；上方空间不足时菜单会落到下方，
     此时三角仍在底部、只是不再指向气泡——这是可接受的降级。 */
}
.bubble-menu::after {
  content: '';
  position: absolute;
  left: 50%;
  bottom: -10rpx;
  margin-left: -12rpx;
  width: 0;
  height: 0;
  border-left: 12rpx solid transparent;
  border-right: 12rpx solid transparent;
  border-top: 12rpx solid rgba(255, 255, 255, .86);
}
/* 长按到点才抬起。500ms 之内不做任何视觉变化——
   从按下就慢慢变淡会让用户更不知道要按多久。 */
.bubble.is-pressing {
  transform: scale(1.02);
  box-shadow: 0 12rpx 32rpx rgba(92, 70, 42, .20);
  transition: transform .16s ease, box-shadow .16s ease;
}
.bm-item {
  min-height: var(--tap-secondary);
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-input);
  font: 600 var(--fs-caption)/1 var(--serif);
  letter-spacing: 2rpx;
  color: var(--ink);
}
.bm-item + .bm-item { margin-top: 8rpx; }
.bm-item:active { color: var(--rust); background: var(--rust-soft); }
.bm-cancel { color: var(--muted); font-weight: 500; }

/* ============ 猫名胶囊 → 底部选择卡 ============
   改名从"点一下就弹输入框"改成先给一层选择：改名 / 档案 / 换猫。
   误触成本从"打断对话"降到"多点一下空白"。 */
.ps-mask {
  position: fixed;
  inset: 0;
  z-index: 2400;
  display: flex;
  align-items: flex-end;
  background: rgba(28, 24, 20, .26);
  backdrop-filter: blur(4px);
  -webkit-backdrop-filter: blur(4px);
}
.ps-card {
  width: 100%;
  box-sizing: border-box;
  padding: 18rpx 24rpx calc(24rpx + var(--safe-bottom));
  border-radius: 28rpx 28rpx 0 0;
  background: rgba(250, 246, 238, .975);
  box-shadow: 0 -12rpx 40rpx rgba(60, 45, 30, .14);
  animation: slide .22s ease both;
  transition: transform .2s cubic-bezier(.22, 1, .36, 1);
}
.ps-card.dragging { transition: none; }
.ps-drag { display: block; padding-top: 6rpx; }
.grab {
  width: 72rpx; height: 8rpx; border-radius: 4rpx;
  margin: 0 auto 4rpx;
  background: rgba(33, 30, 26, .16);
}
.ps-head { display: flex; align-items: baseline; gap: 14rpx; padding: 16rpx 12rpx 18rpx; }
.ps-name { font: 700 34rpx/1.2 var(--serif); color: var(--ink); }
.ps-sub { font: 400 max(22rpx, 11px)/1 var(--sans); color: var(--faint); }
.ps-item {
  padding: 28rpx 16rpx;
  border-top: 2rpx solid rgba(33, 30, 26, .07);
  font: 500 max(28rpx, 12px)/1 var(--sans);
  color: var(--ink);
}
.ps-item:active { background: rgba(169, 80, 47, .06); }
/* 破坏性操作：用锈红压一档，靠颜色和常规项分开，不额外弹确认（有二次确认弹层） */
.ps-item.danger { color: var(--rust-deep); }
.ps-cancel {
  margin-top: 14rpx;
  padding: 24rpx;
  text-align: center;
  border-radius: 20rpx;
  background: rgba(33, 30, 26, .05);
  font: 500 max(26rpx, 11px)/1 var(--sans);
  color: var(--muted);
}

/* ---------- 其它动画 ---------- */
@keyframes blink { 0%, 100% { opacity: .25; transform: translateY(0); } 50% { opacity: 1; transform: translateY(-6rpx); } }
@keyframes wave-v { from { transform: scaleY(.55); } to { transform: scaleY(1.15); } }
@keyframes slide { from { opacity: 0; transform: translateY(28rpx); } to { opacity: 1; transform: translateY(0); } }

/* ============ 小屏兜底（iPhone SE 一代 / 老安卓 320×568）============
   必须放在整个样式表末尾：媒体查询本身不带优先级，
   同权重时按出现顺序取胜。 */
@media screen and (max-height: 700px) {
  /* 页眉高度不再分断点：导航栏去掉后它本来就只剩六十来像素，
     小屏再压就会把 SUBJECT 字幕顶到猫名 pill 上 */
}
</style>
