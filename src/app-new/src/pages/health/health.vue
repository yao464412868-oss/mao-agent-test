<template>
  <view class="page">
    <scroll-view scroll-y class="content" :scroll-into-view="scrollTo" @scroll="onPageScroll">
      <!-- ① 头部：猫名 + 观察天数 -->
      <view class="hd">
        <view class="hd-l">
          <!-- 多猫时猫名变成一个切换入口：在看猫 A 的病历时想切到猫 B，
               原来必须先退回档案页。这里就地切，切完立刻重读本页数据 -->
          <view class="hd-name-row" :class="{ multi: hasOtherPets }" @tap="openPetSheet"
            role="button" :aria-label="hasOtherPets ? $t('health.switchPet') : petName">
            <text class="hd-name">{{ petName }}</text>
            <view v-if="hasOtherPets" class="chev hd-caret" aria-hidden="true" />
          </view>
          <text class="hd-sub">{{ days > 0 ? $t('health.days', [days]) : $t('health.noRecord') }}</text>
        </view>
        <!-- 页面级工具位。跨猫的「对比」放这里而不是日志流末尾：
             它是跨猫能力（对比页自己选左右两只），不属于"这只猫的记录"。
             原来挂在时间线末尾，记录一多就沉到第 3–4 屏，等于没有。 -->
        <view class="hd-tools">
          <view v-if="hasOtherPets" class="hd-btn" @tap="goCompare" role="button" :aria-label="$t('health.cmpTitle')">
            <text class="hd-btn-t">{{ $t('health.cmpEntry') }}</text>
          </view>
          <!-- 没记录时置灰：按钮上直接写清原因（「先记一笔」），
               否则用户点一下没反应，还以为按钮坏了（实测空态抓到的） -->
          <view class="hd-btn" :class="{ disabled: !events.length }" @tap="openReport" role="button" :aria-disabled="!events.length">
            <text class="hd-btn-t primary">{{ events.length ? $t('health.report') : $t('health.reportEmpty') }}</text>
          </view>
        </view>
      </view>

      <!-- 复查倒计时：医生说了"两周后来复查"，出了诊室就忘。
           这里一直挂着天数，临近 3 天转红——不靠用户自己去翻记录。 -->
      <view v-if="recheck" class="recheck" :class="{ soon: recheckDays <= 3 }" @tap="jumpToRecheck">
        <view class="rc-l">
          <text class="rc-num">{{ recheckDays <= 0 ? $t('health.recheckToday') : $t('health.recheckIn', [recheckDays]) }}</text>
          <text class="rc-sub">{{ recheck.clinic || $t('health.epRecheckFromRx') }}<text v-if="recheck.doctor"> · {{ recheck.doctor }}</text></text>
        </view>
        <view class="rc-r">
          <text class="rc-date">{{ ymd(new Date(recheck.recheckAt as number)) }}</text>
          <text v-if="recheck.phone" class="rc-call" @tap.stop="callClinic(recheck.phone)">{{ $t('health.call') }}</text>
        </view>
      </view>

      <!-- 空状态引导：新用户进来四块内容同时铺开，会不知道从哪开始。
           这里给一句明确的"先做这个"，指到最近的那一步。
           只在「今天」段显示：引导说的是下面的日常检查/症状芯片，
           切到「补记」「档案」时不在了，再挂着就是指向错位。 -->
      <view v-if="!events.length && seg === 'today'" class="start-hint">
        <text class="start-t">{{ $t('health.startTitle') }}</text>
        <text class="start-s">{{ $t('health.startSub') }}</text>
      </view>

      <!-- 急诊红线：无条件常驻，不依赖任何记录。
           漏记不等于没有 —— 这几句话不能等规则触发才出现，那就成了"没记就没事"的误导。
           这里只给行动指引，不做分诊判断，也不替代兽医。 -->
      <view class="er-card">
        <view class="er-head" @tap="erExpanded = !erExpanded" role="button">
          <text class="er-icon" aria-hidden="true">!</text>
          <view class="er-head-txt">
            <text class="er-title">{{ $t('health.erTitle') }}</text>
            <text class="er-hint">{{ $t('health.erHint') }}</text>
          </view>
          <view class="er-right">
            <text class="er-toggle">{{ erExpanded ? $t('health.erClose') : $t('health.erOpen') }}</text>
            <view class="chev er-chev" :class="{ on: erExpanded }" aria-hidden="true" />
          </view>
        </view>
        <view v-if="erExpanded" class="er-list">
          <text v-for="n in 6" :key="n" class="er-line">{{ $t('health.er' + n) }}</text>
          <text class="er-footer">{{ $t('health.erFooter') }}</text>
        </view>
      </view>

      <!-- ② 危险信号：只在触发时出现，措辞是"建议就医"，绝不诊断。
           分级显示：urgent（当天就医）深红、soon（24h 内）浅橙；
           默认只展开 2 条，其余折叠——4 条同时铺开会让人不敢再记录。 -->
      <view v-if="visibleDangers.length" class="danger">
        <view
          v-for="d in visibleDangers" :key="d.code"
          class="danger-row" :class="d.level"
          @tap="openDanger(d)"
        >
          <text class="danger-dot" :class="d.level" aria-hidden="true">!</text>
          <text class="danger-t">{{ $t('health.danger.' + d.code) }}</text>
          <!-- 什么时候发生的：今天就不写日期，免得每条都挂一串 -->
          <text v-if="dangerDate(d.at)" class="danger-on">{{ dangerDate(d.at) }}</text>
          <text class="danger-go">{{ $t('health.dangerGo') }}</text>
        </view>
        <view v-if="dangers.length > visibleDangers.length" class="danger-more" @tap="expandDanger = true">
          <text>{{ $t('health.dangerMore', [dangers.length - visibleDangers.length]) }}</text>
        </view>
        <view class="danger-ack" @tap="ackDanger">
          <text>{{ $t('health.dangerAck') }}</text>
        </view>
      </view>

      <!-- 分段：按"使用场景"切三块，替代一页 3.6 屏。
           注意不是按数据类型分——那套分法是给开发看的，用户只关心"现在要做什么"。
           注意：真机 WebView 的 scroll-view 里 position:sticky 不生效（网页版可以），
           所以真正的吸顶靠下面那个 .seg-fixed 影子条（滚过本条的顶端才出现）。 -->
      <view id="segAnchor" class="seg-bar" role="tablist">
        <view v-for="sg in SEGS" :key="sg.k" class="seg-item" :class="{ on: seg === sg.k }"
          @tap="switchSeg(sg.k)" role="tab" :aria-selected="seg === sg.k"
        ><text>{{ $t(sg.lk) }}</text></view>
      </view>

      <view v-show="seg === 'today'">

      <!-- 从对话页「记观察」引导带过来的原句：告诉用户已经带到哪了，一点直接滚到那 -->
      <view v-if="prefillTip" class="prefill-bar">
        <text class="prefill-t">{{ $t('health.prefillTip') }}</text>
        <text class="prefill-x" @tap="jumpToNote" role="button">{{ $t('health.prefillGo') }}</text>
      </view>

      <!-- 今日速览：一进页面就知道"今天记了什么"，
           不用滚到最下面的时间线去确认。点一下直接跳到今天那一段。 -->
      <view v-if="todayBrief" class="day-brief" @tap="jumpToToday">
        <text class="day-brief-k">{{ $t('health.today') }}</text>
        <text class="day-brief-v">{{ todayBrief }}</text>
        <text class="day-brief-go">›</text>
      </view>

      <!-- 护理事件的今日任务：医生说看伤口，今天就该有"记伤口"这个按钮。
           不是固定四格 —— 观察项从医嘱里来，医生写什么都在这儿出现。 -->
      <view v-if="careEpisode" class="ep-card glass">
        <view class="ep-head">
          <!-- 上方进度条已经写了「第 N/M 天」，这里不再重复一遍，只说今天要做什么 -->
          <text class="ep-title">{{ $t('health.epToday', [careEpisode.day, careEpisode.days]) }}</text>
        </view>
        <view class="ep-tasks">
          <view
            v-for="task in careEpisode.tasks.filter(x => x.kind === 'watch')"
            :key="task.itemId + (task.watchKey || task.label)"
            class="ep-task"
            @tap="recordEpisodeWatch(task)"
          >
            <text class="ep-task-t">{{ task.label }}</text>
            <text class="ep-task-go">＋</text>
          </view>
          <view v-if="!careEpisode.tasks.some(x => x.kind === 'watch')" class="ep-none">{{ $t('health.noRecord') }}</view>
        </view>
        <view class="ep-foot">{{ careEpisode.rawText || careEpisode.title }}</view>
      </view>

      <!-- ③ 日常检查：十秒，四个按钮组 -->
      <view class="block-head">
        <text class="block-en">{{ $t('eyebrow.daily') }}</text>
        <text class="block-title">{{ $t('health.daily') }}</text>
        <text class="block-hint">{{ $t('health.dailyHint') }}</text>
      </view>
      <view id="daily-anchor" class="daily-card glass">
        <!-- 从档案段点了一条日常检查过来：必须说清"在改哪一天"，
             否则用户以为自己在改今天，第二天发现记录跑到今天名下 -->
        <view v-if="dailyEditing" class="daily-edit-bar">
          <text class="daily-edit-t">{{ $t('health.dailyEditing', [dayLabelOf(dailyEditing.at)]) }}</text>
          <view class="daily-edit-btns">
            <text class="daily-edit-ok" @tap="finishDailyEdit">{{ $t('health.dailyFinish') }}</text>
            <text class="daily-edit-cancel" @tap="cancelDailyEdit">{{ $t('common.cancel') }}</text>
          </view>
        </view>
        <view v-for="row in dailyRows" :key="row.key" class="daily-row">
          <text class="daily-label">{{ $t(row.labelKey) }}</text>
          <view class="daily-opts">
            <view
              v-for="opt in row.opts" :key="opt.v"
              class="daily-opt" :class="{ on: todayDaily[row.key] === opt.v }"
              @tap="pickDaily(row.key, opt.v)"
            ><text>{{ $t(opt.labelKey) }}</text></view>
          </view>
        </view>
        <view v-if="todayDailyTouched" class="daily-done" role="status" aria-live="polite">
          <text>{{ dailyBackfill ? $t('health.dailySavedBack', [dailyTargetLabel]) : $t('health.dailySaved') }}</text>
        </view>
        <!-- 补记昨天：日常检查是"一天一条状态"，补的不是时刻而是哪一天。
             切过去之后卡片上必须明说在补哪一天，否则用户以为在改今天。
             正在改某条既有记录时把入口藏掉，两套状态同时开着一定出事。 -->
        <view v-if="!dailyEditing" class="daily-day">
          <view v-if="!dailyBackfill" class="daily-day-link" @tap="toggleDailyBackfill" role="button">
            <text>{{ $t('health.dailyBackfill') }}</text>
          </view>
          <view v-else class="daily-day-on" role="status">
            <text class="daily-day-t">{{ $t('health.dailyBackfilling', [dailyTargetLabel]) }}</text>
            <text class="daily-day-back" @tap="toggleDailyBackfill" role="button">{{ $t('health.dailyBackToday') }}</text>
          </view>
        </view>
      </view>

      <!-- ④ 症状快记：8 个芯片，点完即记 -->
      <view class="block-head">
        <text class="block-en">{{ $t('eyebrow.symptoms') }}</text>
        <text class="block-title">{{ $t('health.symptom') }}</text>
        <text class="block-hint">{{ $t('health.symptomHint') }}</text>
      </view>
      <view class="sym-grid">
        <view
          v-for="s in symptoms" :key="s.kind"
          class="sym-chip" :class="{ on: picked === s.kind }"
          @tap="pickSymptom(s.kind)"
        >
          <text class="sym-icon" aria-hidden="true">{{ s.icon }}</text>
          <text class="sym-name">{{ $t(s.labelKey) }}</text>
        </view>
      </view>

      <!-- 补记时间：猫吐完常常隔几小时才腾出手记，"昨晚 11 点吐的"根本表达不出来；
           而危险信号（24h 吐 ≥3 次、两天不吃）全靠时间算，记不准等于判断失真。 -->
      <view class="at-row" @tap="pickSymAt" role="button" :aria-label="$t('health.atLabel')">
        <text class="at-k">{{ $t('health.atLabel') }}</text>
        <view class="at-v">
          <text class="at-t">{{ symAtText }}</text>
          <text class="at-go" aria-hidden="true">›</text>
        </view>
      </view>

      <!-- ④.5 拍照留存：从症状芯片里独立出来。
           混在症状里时，用户会以为"拍照"也是一种症状，而且排在第 9 格很不起眼；
           它其实是另一种记录方式（看图比看文字准），该有自己的位置。 -->
      <view class="shot-card glass" @tap="quickPhoto" role="button">
        <text class="shot-icon" aria-hidden="true">📷</text>
        <view class="shot-l">
          <text class="shot-t">{{ $t('health.quickPhoto') }}</text>
          <text class="shot-s">{{ $t('health.shotHint') }}</text>
        </view>
        <text class="shot-go">›</text>
      </view>

      <!-- ⑤ 粪便评分：点"腹泻/软便"后展开，1-7 分 -->
      <view v-if="picked === 'diarrhea'" class="stool-card glass">
        <view class="stool-head">
          <text class="stool-title">{{ $t('health.stoolTitle') }}</text>
          <text class="stool-sub">{{ $t('health.stoolSub') }}</text>
        </view>
        <!-- 7 档不再挤一行：4 + 3 两行排，每个档位宽了近一倍，
             形状描述才放得下（实测一行 7 个时"一摊、略成形"要折成两行、字小到看不清） -->
        <view class="stool-scale">
          <view
            v-for="s in stoolScale" :key="s.score"
            class="stool-opt" :class="[s.tone, { on: stoolScore === s.score }]"
            @tap="stoolScore = s.score"
            role="radio" :aria-checked="stoolScore === s.score"
          >
            <view class="stool-top">
              <text class="stool-n">{{ s.score }}</text>
              <view class="stool-bar" :class="s.tone"></view>
            </view>
            <text class="stool-shape">{{ $t(s.shapeKey) }}</text>
          </view>
        </view>
        <view class="stool-colors">
          <view
            v-for="c in stoolColors" :key="c.color"
            class="color-dot" :class="[c.color, { on: stoolColor === c.color }]"
            @tap="stoolColor = c.color"
            role="radio" :aria-checked="stoolColor === c.color"
          ><text>{{ $t(c.labelKey) }}</text></view>
        </view>
      </view>

      <!-- ⑤.5 快速重复：同类症状每天记，字段几乎一样，一键填回上次 -->
      <view v-if="lastSymptom && !picked" class="repeat-row" @tap="repeatLast">
        <text class="repeat-t">{{ $t('health.repeatLast', [lastSymptomText]) }}</text>
        <text class="repeat-go">{{ $t('health.repeatGo') }}</text>
      </view>

      <!-- ⑥ 严重度 + 次数 + 备注 + 照片 + 保存 -->
      <view v-if="picked" id="edit-anchor" class="detail-card glass">
        <view class="detail-row">
          <text class="detail-label">{{ $t('health.severity') }}</text>
          <view class="sev-opts">
            <view v-for="s in sevOpts" :key="s" class="sev-opt" :class="{ on: severity === s }" @tap="severity = s" role="radio" :aria-checked="severity === s">
              <text>{{ $t('health.sev' + s) }}</text>
            </view>
          </view>
        </view>
        <view class="detail-row">
          <text class="detail-label">{{ $t('health.count') }}</text>
          <view class="count-opts">
            <view v-for="n in [1,2,3,4]" :key="n" class="count-opt" :class="{ on: count === n }" @tap="count = n" role="radio" :aria-checked="count === n">
              <text>{{ n }}{{ $t('health.times') }}</text>
            </view>
          </view>
        </view>
        <input v-model="note" class="note-input" :placeholder="$t('health.notePh')" maxlength="60" />
        <view class="detail-actions">
          <view class="photo-btn" @tap="addPhoto">
            <text>{{ photoId ? $t('health.photoAdded') : $t('health.addPhoto') }}</text>
          </view>
          <view class="save-btn" @tap="saveSymptom">
            <text>{{ editingId ? $t('health.saveEdit') : $t('health.save') }}</text>
          </view>
        </view>
        <view v-if="editingId" class="edit-cancel" @tap="cancelEdit">
          <text>{{ $t('health.cancelEdit') }}</text>
        </view>
      </view>

      </view>

      <view v-show="seg === 'record'">

      <!-- 记录段 = 原来的「记别的」这一组
           分段之后外层折叠头已经没意义：用户点「记录」本身就是在说"我要看这些"，
           再套一层"记别的 · 4 项"等于让他点两次。所以这层折叠头去掉了，
           内容常显；里面三项表单各自有自己的小折叠（见 .sub-fold）。 -->
      <view class="fold">

      <!-- 注意：这里原来是 <view v-show="folds.more"> 包着整段内容。
           折叠头早就删了，这个开关却留着——而 initFolds 在"最近没记过药/没看过医生"
           时会把 folds.more 设成 false，于是新用户点「记录」看到的是**整段白屏，
           而且没有任何入口能把它展开**。批次 B 又把「记观察」直接指到这一段，
           等于把人送进空白页。所以这层 wrapper 必须删掉，内容常显。 -->

      <!-- ⑥.5 用药打卡：按医嘱养护期间，记"喂了"和反应 -->
      <view class="sub-fold" :class="{ open: subFold.med }" @tap="toggleSub('med')"
        role="button" :aria-expanded="subFold.med">
        <view class="sub-l">
          <text class="sub-t">{{ $t('health.medTitle') }}</text>
          <text class="sub-s">{{ subSummary.med }}</text>
        </view>
        <view class="chev sub-go" aria-hidden="true" />
      </view>
      <view class="sub-wrap" :class="{ open: subFold.med }" :aria-hidden="!subFold.med">
        <!-- 医嘱里的药直接列出来：用户刚在医嘱卡编完，不该在这里再手打一遍药名。
             打卡走 markGiven（和日程卡片同一个函数），两处数字不会再打架。 -->
        <view v-if="medRxRows.length" class="med-rx-list">
          <view v-for="m in medRxRows" :key="m.rxId" class="med-rx-row">
            <view class="med-rx-l">
              <text class="med-rx-name">{{ m.names.join(' · ') }}</text>
              <view class="med-rx-slots">
                <view v-for="(sl, si) in m.slots" :key="si" class="med-rx-slot"
                  :class="{ done: sl.at, due: sl.due, next: sl.next }">
                  <text class="med-rx-sl">{{ slotLabelOf(sl.hour) }}</text>
                  <text class="med-rx-st">{{ sl.at ? clockOf(sl.at) : (sl.due ? $t('health.medNotYet') : '—') }}</text>
                </view>
              </view>
            </view>
            <view class="med-btn" @tap="feedFromRx(m.rxId)"><text>{{ $t('health.medFed') }}</text></view>
          </view>
        </view>

        <!-- 医嘱外的临时记录：降级成手填，不再占主位 -->
        <view class="med-manual">
          <text class="med-manual-k">{{ $t('health.medManual') }}</text>
          <view class="med-card glass">
            <input v-model="medName" class="med-input" :placeholder="$t('health.medPh')" maxlength="20" />
            <view class="med-btn ghost" @tap="saveMed"><text>{{ $t('health.medSave') }}</text></view>
          </view>
        </view>
      </view>

      <!-- ⑥.5 就诊：哪天去了哪家医院，记一笔。复诊时医生会问"上次什么时候来的" -->
      <view class="sub-fold" :class="{ open: subFold.visit }" @tap="toggleSub('visit')"
        role="button" :aria-expanded="subFold.visit">
        <view class="sub-l">
          <text class="sub-t">{{ $t('health.visitTitle') }}</text>
          <text class="sub-s">{{ subSummary.visit }}</text>
        </view>
        <view class="chev sub-go" aria-hidden="true" />
      </view>
      <view class="sub-wrap" :class="{ open: subFold.visit }" :aria-hidden="!subFold.visit">
        <view class="visit-card glass">
          <view class="visit-row">
            <input v-model="visitClinic" class="med-input" :placeholder="$t('health.visitClinicPh')" maxlength="24" />
          </view>
          <view class="visit-row">
            <input v-model="visitDoctor" class="med-input" :placeholder="$t('health.visitDoctorPh')" maxlength="12" />
            <input v-model="visitPhone" class="med-input" type="tel" :placeholder="$t('health.visitPhonePh')" maxlength="20" />
          </view>
          <view class="visit-row">
            <view class="f-pick" @tap="pickRecheck">
              <text>{{ visitRecheck ? $t('health.recheckAt', [visitRecheck]) : $t('health.recheckPick') }}</text>
              <text class="pick-arrow">›</text>
            </view>
          </view>
          <view class="visit-row">
            <input v-model="visitNote" class="med-input" :placeholder="$t('health.visitNotePh')" maxlength="40" />
            <view class="med-btn" @tap="saveVisit"><text>{{ $t('health.visitSave') }}</text></view>
          </view>
          <text class="visit-tip">{{ $t('health.recheckTip') }}</text>
        </view>
      </view>

      <!-- ⑥.5.5 体检结果：把化验单上的数字记下来，才有趋势可比 -->
      <view class="block-head">
        <text class="block-en">{{ $t('eyebrow.lab') }}</text>
        <text class="block-title">{{ $t('lab.title') }}</text>
        <text class="block-hint">{{ $t('lab.hint') }}</text>
      </view>

      <!-- 需要注意的指标：只摆数值变化，不下判断。
           只显示最重的 3 条——数值变化常常一次出四五项，全铺开会把整段撑到 1.7 屏。
           其余在「回顾」段能看全，这里不做第二个入口。 -->
      <view v-if="labAttention.length || weightTip" class="lab-warn glass">
        <view v-for="tr in labAttention.slice(0, 2)" :key="tr.key" class="lab-wrow" :class="'lv-' + tr.level">
          <text class="lab-wname">{{ $t('lab.' + tr.key) }}</text>
          <text class="lab-wtext">{{ trendText(tr) }}</text>
        </view>
        <view v-if="weightTip" class="lab-wrow" :class="'lv-' + (weightTip ? 'trend' : '')">
          <text class="lab-wname">{{ $t('lab.weightTitle') }}</text>
          <text class="lab-wtext">{{ weightTip }}</text>
        </view>
        <text v-if="labAttention.length > 2" class="lab-wmore">{{ $t('lab.moreItems', [String(labAttention.length - 2)]) }}</text>
        <text class="lab-wfoot">{{ $t('lab.needVet') }}</text>
      </view>

      <view class="lab-card glass">
        <!-- 收起态：一行入口，带上次记录 -->
        <view v-if="!labOpen" class="lab-entry" role="button" @tap="openLab">
          <view class="lab-entry-l">
            <text class="lab-entry-t">{{ $t('lab.entry') }}</text>
            <text class="lab-entry-s">{{ labLastText }}</text>
          </view>
          <text class="lab-entry-a">›</text>
        </view>

        <!-- 展开态：按组录入，只填查了的 -->
        <view v-else class="lab-form">
          <view v-for="grp in LAB_GROUPS" :key="grp.g" class="lab-grp">
            <text class="lab-gt">{{ $t(grp.lk) }}</text>
            <view v-for="it in itemsOfGroup(grp.g)" :key="it.key" class="lab-row">
              <text class="lab-n">{{ $t('lab.' + it.key) }}</text>
              <input
                class="lab-in" type="digit" :value="labDraft[it.key] || ''"
                :placeholder="$t('lab.blank')"
                @input="setLab(it.key, $event)" />
              <text class="lab-u">{{ it.unit }}</text>
              <text class="lab-ref">{{ refText(it) }}</text>
            </view>
          </view>

          <view class="lab-date-row" @tap="pickLabDate">
            <text class="lab-date-t">{{ $t('lab.date') }}</text>
            <text class="lab-date-v">{{ ymd(new Date(labDate)) }}</text>
            <text class="pick-arrow">›</text>
          </view>

          <view class="lab-acts">
            <view class="lab-btn ghost" @tap="closeLab"><text>{{ $t('lab.cancel') }}</text></view>
            <view class="lab-btn solid" @tap="saveLab"><text>{{ $t('health.visitSave') }}</text></view>
          </view>
          <text class="lab-note">{{ $t('lab.refNote') }}</text>
        </view>
      </view>

      <!-- 历次体检：默认只列最近一次，展开才看全部。
           五条历史常显会占掉 250dp，而它属于"回头看"的内容。 -->
      <view v-if="labPanels.length" class="lab-hist">
        <text class="lab-hist-t">{{ $t('lab.historyTitle') }} · {{ $t('lab.times', [String(labPanels.length)]) }}</text>
        <view v-for="pn in (labHistAll ? labPanels : labPanels.slice(0, 1))" :key="pn.id"
          class="lab-hrow" @tap="tapOpenLab(pn)"
          @touchstart="lpDown($event, () => askDeleteLab(pn.id))" @touchmove="lpMove($event)"
          @touchend="lpEnd" @touchcancel="lpEnd"
          role="button" :aria-label="$t('lab.detailOpen', [ymd(new Date(pn.at))])">
          <text class="lab-hdate">{{ ymd(new Date(pn.at)) }}</text>
          <text class="lab-hvals">{{ panelSummary(pn) }}</text>
          <text class="lab-hgo" aria-hidden="true">›</text>
        </view>
        <view v-if="labPanels.length > 1" class="lab-more" @tap="labHistAll = !labHistAll" role="button">
          <text>{{ labHistAll ? $t('lab.collapse') : $t('lab.seeAll', [String(labPanels.length)]) }}</text>
          <view class="chev lab-more-go" :class="{ on: labHistAll }" aria-hidden="true" />
        </view>
      </view>

      <!-- ⑥.6 体征：体温 / 呼吸 / 心率，兽医问诊最先量的三样 -->
      <view class="sub-fold" :class="{ open: subFold.vital }" @tap="toggleSub('vital')"
        role="button" :aria-expanded="subFold.vital">
        <view class="sub-l">
          <text class="sub-t">{{ $t('health.vitalTitle') }}</text>
          <text class="sub-s">{{ subSummary.vital }}</text>
        </view>
        <view class="chev sub-go" aria-hidden="true" />
      </view>
      <view class="sub-wrap" :class="{ open: subFold.vital }" :aria-hidden="!subFold.vital">
        <view class="vital-card glass">
          <!-- 体温/体重也是"量完才记"，多半不是量完立刻记；和症状区同一套组件 -->
          <view class="at-row" @tap="pickVitalAt" role="button" :aria-label="$t('health.atLabel')">
            <text class="at-k">{{ $t('health.atLabel') }}</text>
            <view class="at-v">
              <text class="at-t">{{ vitalAtText }}</text>
              <text class="at-go" aria-hidden="true">›</text>
            </view>
          </view>
          <view class="vital-row">
            <text class="vital-label">{{ $t('health.vTemp') }}</text>
            <input v-model="vitalTemp" class="vital-input" type="digit" :placeholder="$t('health.vTempPh')" maxlength="5" />
            <text class="vital-unit">℃</text>
            <text class="vital-range">{{ $t('health.vTempRange') }}</text>
          </view>
          <view class="vital-row">
            <text class="vital-label">{{ $t('health.vResp') }}</text>
            <input v-model="vitalResp" class="vital-input" type="number" :placeholder="$t('health.vRespPh')" maxlength="3" />
            <text class="vital-unit">{{ $t('health.vRespUnit') }}</text>
            <text class="vital-range">{{ $t('health.vRespRange') }}</text>
          </view>
          <!-- 体重归到这里：它和体温、呼吸一样是"量出来的数"，
               放在「喂药打卡」里会让人以为体重是用药记录的一部分 -->
          <view class="vital-row">
            <text class="vital-label">{{ $t('health.trendWeight') }}</text>
            <input v-model="weightInput" class="vital-input" type="digit" :placeholder="$t('health.weightPhShort')" maxlength="5" />
            <text class="vital-unit">kg</text>
            <text class="vital-range">{{ $t('health.weightRange') }}</text>
          </view>
          <view class="vital-actions">
            <view class="med-btn" @tap="saveVitals"><text>{{ $t('health.vSave') }}</text></view>
          </view>
        </view>
      </view>

      </view>

      </view>

      <view v-show="seg === 'review'">

      <!-- 档案段顶部两张摘要卡：把"体检数值"和"正在吃的药"各收成一张入口。
           数据源都是现成的（体检弹层 / 日程页医嘱），这里不新建页面，
           只做"汇总 + 一跳"。没有数据时整卡不渲染——空卡只会让人以为坏了。 -->
      <view v-if="archLab" class="arch-card glass" @tap="openArchLab" role="button"
        :aria-label="$t('health.archLabTitle')">
        <view class="arch-hd">
          <text class="arch-t">{{ $t('health.archLabTitle') }} · {{ archLab.date }}</text>
          <text class="arch-n">{{ $t('health.archLabTimes', [String(archLab.times)]) }}</text>
          <text class="arch-go" aria-hidden="true">›</text>
        </view>
        <view class="arch-rows">
          <view v-for="r in archLab.rows" :key="r.key" class="arch-row">
            <text class="arch-name">{{ r.name }}</text>
            <text class="arch-v">{{ r.value }}</text>
            <text v-if="r.unit" class="arch-u">{{ r.unit }}</text>
          </view>
        </view>
      </view>

      <view v-if="archRx" class="arch-card glass" @tap="openArchRx" role="button"
        :aria-label="$t('health.archRxTitle')">
        <view class="arch-hd">
          <text class="arch-t">{{ $t('health.archRxTitle') }} · {{ archRx.title }}</text>
          <text class="arch-go" aria-hidden="true">›</text>
        </view>
        <text v-if="archRx.course || archRx.dose" class="arch-meta">{{ [archRx.course, archRx.dose].filter(Boolean).join(' · ') }}</text>
      </view>

      <!-- ══ 折叠组 2：趋势与日历 ══
           "看"的东西和"记"的东西分开：记录要随手可得，趋势是回头才看。
           记录满 3 天自动展开——数据够了才有曲线，光看一个点没意义。 -->
      <view class="fold">
        <view class="fold-head" @tap="toggleFold('trend')" :aria-expanded="folds.trend">
          <view class="fold-l">
            <text class="fold-t">{{ $t('health.foldTrend') }}</text>
            <text class="fold-s">{{ $t('health.foldTrendSub') }}</text>
          </view>
          <text class="fold-n">{{ $t('health.foldCount', [2]) }}</text>
          <view class="chev fold-go" :class="{ on: folds.trend }" aria-hidden="true" />
        </view>

        <view v-show="folds.trend">

      <!-- ⑥.7 趋势：记录多了要看"在变好还是变差"，光看时间线看不出来 -->
      <view v-if="hasTrend" class="block-head">
        <text class="block-en">{{ $t('eyebrow.trend') }}</text>
        <text class="block-title">{{ $t('health.trendTitle') }}</text>
      </view>
      <view v-if="hasTrend" class="trend-card glass">
        <spark-line
          v-if="summary.temps.length"
          :title="$t('health.trendTemp')"
          :data="summary.temps"
          :band="[38.0, 39.2]"
          neutral-in-band
          :min="36" :max="41"
          :last-text="summary.temps[summary.temps.length-1].v + '℃'"
        />
        <spark-line
          v-if="summary.weights.length >= 1"
          :title="$t('health.trendWeight')"
          :data="summary.weights.map(w => ({ day: w.day, v: w.kg }))"
          :last-text="summary.weights[summary.weights.length-1].kg + 'kg'"
        />
        <spark-line
          v-if="summary.stoolTrend.length"
          :title="$t('health.trendStool')"
          :data="summary.stoolTrend.map(x => ({ day: x.day, v: x.score }))"
          invert
          no-flip-y
          :hint="$t('health.trendStoolHint')"
          :band="[1, 3]"
          :min="1" :max="7"
          :last-text="summary.stoolTrend[summary.stoolTrend.length-1].score + '/7'"
        />
        <spark-line
          v-if="summary.appetiteTrend.length"
          :title="$t('health.trendAppetite')"
          :data="summary.appetiteTrend"
          :band="[2, 2]"
          :min="0" :max="2"
          :last-text="appetiteLabel"
        />
        <spark-line
          v-if="summary.energyTrend.length"
          :title="$t('health.trendEnergy')"
          :data="summary.energyTrend"
          :band="[2, 2]"
          :min="0" :max="2"
          :last-text="energyLabel"
        />
      </view>

      <!-- ⑥.9 日历：**整月**，和「账单」那张同一个形状（‹ 2026年12月 › + 周一起排）。
           原来是固定「最近 4 周」的滚动窗口：既不标年月、也不能往前翻，
           想查上个月记了什么只能去时间线里翻。日历就该是一张能翻的月历。 -->
      <view class="cal-card glass">
        <view class="cal-head">
          <view class="cal-month">
            <view class="cal-nav" @tap="shiftMonth(-1)" role="button" :aria-label="$t('health.calPrev')"><text>‹</text></view>
            <text class="cal-title">{{ $t('health.calMonthFmt', [calYear, calMonthNo]) }}</text>
            <view class="cal-nav" @tap="shiftMonth(1)" role="button" :aria-label="$t('health.calNext')"><text>›</text></view>
          </view>
          <text class="cal-sub">{{ $t('health.calSub', [recordDays]) }}</text>
        </view>
        <view class="cal-week">
          <text v-for="w in WEEK_LABELS" :key="w" class="cal-w">{{ w }}</text>
        </view>
        <view class="cal-grid">
          <view
            v-for="d in calendarDays" :key="d.key"
            class="cal-day" :aria-label="d.pad ? '' : $t('a11y.healthDay', [d.label, d.count])"
            :class="[
              { pad: d.pad, has: d.count > 0, today: d.today, future: d.future },
              d.count > 0 ? 'lv' + Math.min(3, d.count) : ''
            ]"
            @tap="jumpToDay(d)"
          >
            <text v-if="!d.pad" class="cal-n">{{ d.label }}</text>
          </view>
        </view>
      </view>

        </view>
      </view>

      <!-- ⑥.8 自由备注：症状芯片覆盖不到的事（"今天一直躲床底""换了新粮"），
           写一句、插张图、或者直接拍一张。医生问"还有别的吗"时，这些最有用。 -->
      <view class="block-head">
        <text class="block-en">{{ $t('eyebrow.note') }}</text>
        <text class="block-title">{{ $t('health.noteTitle') }}</text>
        <text class="block-hint">{{ $t('health.noteHint') }}</text>
      </view>
      <view class="note-card glass">
        <textarea
          v-model="noteText"
          class="note-area"
          :placeholder="$t('health.noteFreePh')"
          maxlength="200"
          auto-height
        />
        <view v-if="notePhotoId" class="note-thumb-wrap">
          <image class="note-thumb" :src="notePhotoSrc" mode="aspectFill" @tap="previewNotePhoto" role="button" :aria-label="$t('a11y.photoView')" />
          <text class="note-thumb-x" @tap="notePhotoId = ''" role="button" :aria-label="$t('a11y.photoRemove')">×</text>
        </view>
        <view class="note-actions">
          <!-- 拍照和插图是两条不同的路：拍照进原生相机，插图开相册 -->
          <view class="note-btn" @tap="noteAttach('camera')"><text>📷 {{ $t('health.noteShoot') }}</text></view>
          <view class="note-btn" @tap="noteAttach('album')"><text>🖼 {{ $t('health.noteAlbum') }}</text></view>
          <view class="med-btn note-save" :class="{ off: !noteText.trim() && !notePhotoId }" @tap="saveNote">
            <text>{{ $t('health.noteSave') }}</text>
          </view>
        </view>
      </view>

      <!-- ⑦ 时间线：按天聚合 -->
      <view class="block-head">
        <text class="block-en">{{ $t('eyebrow.timeline') }}</text>
        <text class="block-title">{{ $t('health.timeline') }}</text>
      </view>
      <!-- 筛选：记录一多，找"上次吐是什么时候"就靠它 -->
      <view v-if="events.length" class="filter-bar">
        <view
          v-for="f in filters" :key="f.key"
          class="filter-chip" :class="{ on: activeFilter === f.key }"
          @tap="activeFilter = f.key"
        ><text>{{ $t(f.labelKey) }}</text></view>
      </view>
      <!-- 长按提示原来挂在时间线末尾：19 条记录时它在 1.6 屏之外，等于没写。
           这里紧贴筛选条，永远在第一屏。 -->
      <view v-if="groups.length" class="tl-hint-row">
        <text class="tl-hint">{{ $t('health.longPressTip') }}</text>
      </view>
      <view v-if="!groups.length" class="tl-empty">
        <text>{{ $t('health.empty') }}</text>
      </view>
      <!-- 按天折叠：默认只展开"今天"（没有今天则展开最近一天），其余天收成一行。
           时间线是全量渲染且无上限，19 条就是 1.6 屏——不折叠的话，
           这一页是"越记越难用"。日期头保留，用户知道数据在、只是收着。 -->
      <view v-for="g in groups" :key="g.day" :id="'day-' + g.day" class="tl-group">
        <view class="tl-day" @tap="toggleDay(g.day)" role="button" :aria-expanded="isDayOpen(g.day)">
          <view class="chev tl-day-go" :class="{ on: isDayOpen(g.day) }" aria-hidden="true" />
          <text class="tl-day-t">{{ g.dayLabel }}</text>
          <text class="tl-day-n">{{ $t('health.items', [g.items.length]) }}</text>
        </view>
        <view v-show="isDayOpen(g.day)" class="tl-list">
          <template v-for="r in (tlRowsByDay.get(g.day) || [])" :key="r.key">
            <!-- 同日同药聚合：一天 6 条「喂了药·钙片」会把真正的信号挤出首屏。
                 聚合后仍保留次数与时间跨度，临床信息没丢，只是不再占位。 -->
            <view v-if="r.kind === 'agg'" class="tl-row tl-agg" @tap="toggleAgg(r.sig)" role="button"
              :aria-expanded="!!expandedAgg[r.sig]">
              <view class="tl-dot" :class="r.e.kind"></view>
              <view class="tl-main">
                <text class="tl-t">{{ aggTitle(r.e) }}</text>
                <text class="tl-detail">{{ aggRange(r.items) }}</text>
              </view>
              <text class="tl-agg-n">×{{ r.items.length }}</text>
            </view>
            <!-- 单条 / 聚合展开后的明细 -->
            <view v-else class="tl-row" :class="{ sub: r.kind === 'sub' }" @tap="tapEditEvent(r.e)"
              @touchstart="lpDown($event, () => askDelete(r.e))" @touchmove="lpMove($event)"
              @touchend="lpEnd" @touchcancel="lpEnd">
              <view class="tl-dot" :class="r.e.kind"></view>
              <view class="tl-main">
                <text class="tl-t">{{ eventTitle(r.e) }}</text>
                <!-- 就诊行的复查/电话由下面的 tl-vet-extra 专门渲染（那里有可点的拨号按钮），
                     这里跳过，否则会重复显示两遍 -->
                <text v-if="eventDetail(r.e) && r.e.kind !== 'vet'" class="tl-detail">{{ eventDetail(r.e) }}</text>
                <text v-if="r.e.note" class="tl-note">{{ r.e.note }}</text>
                <!-- 照片缩略图：便便/精神面貌是给医生看的最直观证据 -->
                <image
                  v-if="r.e.photoId"
                  class="tl-photo"
                  :src="thumbOf(r.e.photoId)"
                  mode="aspectFill"
                  @tap.stop="openPhoto(r.e.photoId)"
                  role="button" :aria-label="$t('a11y.photoView')"
                ></image>
                <!-- 就诊行的附加信息：复查日期 + 电话 + 记医嘱。这两个是"看完医生之后"最常要用的 -->
                <view v-if="r.e.kind === 'vet'" class="tl-vet-extra">
                  <text v-if="r.e.recheckAt" class="tl-recheck">
                    {{ $t('health.recheckShort', [ymd(new Date(r.e.recheckAt as number))]) }}
                  </text>
                  <text v-if="r.e.phone" class="tl-phone" @tap.stop="callClinic(r.e.phone)">
                    📞 {{ prettyPhone(r.e.phone) }}
                  </text>
                  <!-- 从这条就诊直接去记医嘱：医院/医生/日期会预填，不用重打一遍。
                       .stop 是必需的，否则会顺带打开这条就诊的编辑表单 -->
                  <text class="tl-rx-link" role="button" :aria-label="$t('health.rxFromVisit')"
                    @tap.stop="newRxFromVet(r.e)">{{ $t('health.rxFromVisit') }}</text>
                </view>
              </view>
              <text class="tl-time">{{ hhmm(r.e.at) }}</text>
            </view>
          </template>
        </view>
      </view>

      <!-- 数据管理：导出 / 清空。健康数据必须让用户能拿走、能删掉 -->
      <view class="block-head">
        <text class="block-en">{{ $t('eyebrow.data') }}</text>
        <text class="block-title">{{ $t('health.dataTitle') }}</text>
      </view>
      <view class="data-card glass">
        <view class="data-row" :class="{ disabled: !events.length }" @tap="exportCsv">
          <view class="data-l">
            <text class="data-t">{{ $t('health.exportCsv') }}</text>
            <!-- 网页版没有原生写文件桥，实际是复制到剪贴板：文案按平台说真话；空数据说清为什么置灰 -->
            <text class="data-s">{{ !events.length ? $t('health.exportEmptySub') : (pdfUnsupported ? $t('health.csvSubWeb') : $t('health.exportCsvSub')) }}</text>
          </view>
          <text class="data-go">›</text>
        </view>
        <view class="data-row" :class="{ disabled: !events.length || pdfBusy }" @tap="exportShare">
          <view class="data-l">
            <text class="data-t">{{ pdfBusy ? $t('health.pdfBusy') : $t('health.exportShare') }}</text>
            <text class="data-s">{{ !events.length ? $t('health.exportEmptySub') : (pdfUnsupported ? $t('health.pdfWebSub') : $t('health.exportPdfSub')) }}</text>
          </view>
          <text class="data-go">›</text>
        </view>
        <!-- 高级：JSON 只给"换机/迁移"的人用。混在 CSV/PDF 中间只是多一个不敢点的选项，
             收进默认收起的折叠组，普通用户不会先看到它 -->
        <view class="sub-fold" :class="{ open: advOpen }" @tap="toggleAdv()"
          role="button" :aria-expanded="advOpen">
          <view class="sub-l">
            <text class="sub-t">{{ $t('health.advGroup') }}</text>
          </view>
          <view class="chev sub-go" aria-hidden="true" />
        </view>
        <view class="sub-wrap" :class="{ open: advOpen }" :aria-hidden="!advOpen">
          <view class="data-row" @tap="exportJson">
            <view class="data-l">
              <text class="data-t">{{ $t('health.exportJson') }}</text>
              <text class="data-s">{{ $t('health.exportJsonSub') }}</text>
            </view>
            <text class="data-go">›</text>
          </view>
        </view>
        <view class="data-row danger-row-data" @tap="clearAll">
          <view class="data-l">
            <text class="data-t">{{ $t('health.clearAll') }}</text>
            <text class="data-s">{{ $t('health.clearAllSub') }}</text>
          </view>
          <text class="data-go">›</text>
        </view>
        <text class="data-count">{{ $t('health.dataCount', [events.length]) }}</text>
        <!-- 数据安全：这套记录只在这台手机上，卸载即清空。
             不说清楚的话，用户会在换手机那天才发现半年记录没了 -->
        <view class="data-backup">
          <text class="data-backup-t">{{ $t('health.backupHint') }}</text>
        </view>
      </view>

      </view>

      <view class="foot-space"></view>

      <!-- 回到顶部：时间线展开后可能有几百条，从底部原路滚回去要滑很久 -->
      <view v-if="seg === 'review' && showBackTop" class="back-top" @tap="backToTop" role="button"
        :aria-label="$t('health.backTop')">
        <text>↑</text>
      </view>

      <!-- 撤销条：低摩擦记录必须配撤销。5 秒后自己消失，不长期占底部 -->
      <view v-if="undoEvent" class="undo-bar" role="status" aria-live="polite">
        <text class="undo-t">{{ $t('health.recorded', [undoEvent.label]) }}</text>
        <view class="undo-btn" @tap="doUndo" role="button">
          <text>{{ $t('health.undo') }}</text>
        </view>
      </view>

      <!-- 93 号：记完观察 → 百科软引导（不弹窗、不强推；点才去） -->
      <view v-if="wikiHint" class="wiki-hint" role="button" @tap="openWikiHint">
        <text class="wiki-hint-t">{{ $t('health.wikiHint', [wikiHint.label]) }}</text>
        <text class="wiki-hint-go" aria-hidden="true">›</text>
      </view>
    </scroll-view>

    <!-- 分段条的吸顶影子：滚过分段条原来的位置才出现。
         为什么不用 sticky：真机 WebView 的 scroll-view 里 position:sticky 完全不生效。
         为什么不做"fixed + 等高占位"：占位会把顶部布局顶坏（上轮实测，已回滚）。
         这里不占位 —— 原文本来就被滚出去了，影子条只是贴在滚动区顶端覆盖内容，
         和系统里所有 sticky 头的行为一致。top 用实测的滚动区顶端（避开 H5 导航栏）。 -->
    <view v-if="segStuck" class="seg-bar seg-fixed" :style="{ top: segFixedTop + 'px' }" role="tablist">
      <view v-for="sg in SEGS" :key="sg.k" class="seg-item" :class="{ on: seg === sg.k }"
        @tap="switchSeg(sg.k)" role="tab" :aria-selected="seg === sg.k"
      ><text>{{ $t(sg.lk) }}</text></view>
    </view>

    <!-- 单次体检详情：从底部弹，不跳页——看完要能原地回去接着看别的次 -->
    <view v-if="labDetail" class="ls-mask" @tap="closeLabPanel">
      <view class="ls-wrap" @tap.stop>
        <view class="ls-grab" aria-hidden="true"></view>
        <view class="ls-hd">
          <view class="ls-hd-l">
            <text class="ls-title">{{ ymd(new Date(labDetail.at)) }}</text>
            <text class="ls-sub">{{ $t('lab.detailSub', [String(labDetailCount)]) }}</text>
          </view>
          <view class="ls-x" @tap="closeLabPanel" role="button" :aria-label="$t('common.close')">
            <text>✕</text>
          </view>
        </view>
        <scroll-view scroll-y class="ls-body">
          <view v-for="grp in labDetailGroups" :key="grp.g" class="ls-grp">
            <text class="ls-gt">{{ $t(grp.lk) }}</text>
            <view v-for="r in grp.rows" :key="r.key" class="ls-row">
              <text class="ls-n">{{ $t('lab.' + r.key) }}</text>
              <text class="ls-v" :class="'f-' + r.flag">{{ r.value }}</text>
              <text class="ls-ref">{{ r.ref }}</text>
              <text v-if="r.delta" class="ls-delta">{{ r.delta }}</text>
            </view>          </view>
          <text class="ls-dhint">{{ $t('lab.deltaHint') }}</text>
          <text v-if="labDetail.note" class="ls-note">{{ labDetail.note }}</text>
          <text class="ls-foot">{{ $t('lab.refNote') }}</text>
          <view class="ls-del" @tap="deleteLabFromDetail" role="button">
            <text>{{ $t('lab.detailDel') }}</text>
          </view>
        </scroll-view>
      </view>
    </view>

    <!-- 自绘确认框：系统 showModal 的白底 + 系统蓝按钮和米纸界面不搭 -->
    <AppDialog ref="dlg" />
    <CamUnsavedDialog page="health" />

    <!-- 摘要预览 -->
    <!-- 换一只：自绘面板，不用系统下拉菜单（那个在壳里点了会静默关闭）。
         每只猫下面写着记了多少天，两只猫名字像的时候也能一眼分清。 -->
    <view v-if="petSheet" class="pet-mask" @tap="petSheet = false">
      <view class="pet-card" @tap.stop>
        <text class="pet-hd">{{ $t('health.switchPet') }}</text>
        <view v-for="p in petChoices" :key="p.id" class="pet-row" :class="{ on: p.current }"
          @tap="choosePet(p)" role="button" :aria-label="p.name">
          <view class="pet-row-l">
            <text class="pet-n">{{ p.name }}</text>
            <text class="pet-s">{{ p.sub }}</text>
          </view>
          <text v-if="p.current" class="pet-ck" aria-hidden="true">✓</text>
        </view>
        <view class="pet-cancel" @tap="petSheet = false" role="button">
          <text>{{ $t('common.cancel') }}</text>
        </view>
      </view>
    </view>

    <!-- 导出方式：自绘，跟 App 同一套米纸视觉 -->
    <view v-if="shareSheet" class="act-mask" @tap="shareSheet = false">
      <view class="act-card" @tap.stop>
        <view class="act-row" @tap="pickShare(true)" role="button" :aria-label="$t('health.actSendVet')">
          <text class="act-t">{{ $t('health.actSendVet') }}</text>
          <text class="act-s">{{ $t('health.actSendSub') }}</text>
        </view>
        <view class="act-row" @tap="pickShare(false)" role="button" :aria-label="$t('health.actSavePhone')">
          <text class="act-t">{{ $t('health.actSavePhone') }}</text>
          <text class="act-s">{{ $t('health.actSaveSub') }}</text>
        </view>
        <view class="act-cancel" @tap="shareSheet = false" role="button">
          <text>{{ $t('common.cancel') }}</text>
        </view>
      </view>
    </view>

    <!-- 什么时候发生的：和导出去向同一套面板（系统 ActionSheet 白底直角，和米纸界面不搭） -->
    <view v-if="atSheet" class="act-mask" @tap="atSheet = false">
      <view class="act-card" @tap.stop>
        <view class="act-row" @tap="chooseAt(0)" role="button"><text class="act-t">{{ $t('health.atNow') }}</text></view>
        <view class="act-row" @tap="chooseAt(1)" role="button"><text class="act-t">{{ $t('health.at30m') }}</text></view>
        <view class="act-row" @tap="chooseAt(2)" role="button"><text class="act-t">{{ $t('health.at1h') }}</text></view>
        <view class="act-row" @tap="chooseAt(3)" role="button"><text class="act-t">{{ $t('health.atCustom') }}</text></view>
        <view class="act-cancel" @tap="atSheet = false" role="button">
          <text>{{ $t('common.cancel') }}</text>
        </view>
      </view>
    </view>

    <view v-if="reportUrl" class="rep-mask" @tap="closeReport">
      <view class="rep-wrap" @tap.stop>
        <image class="rep-img" :src="reportUrl" mode="widthFix" :aria-label="$t('health.report')"></image>
        <!-- 用户正要发出去的那一刻提醒：这张图不含化验数值。
             放在弹层里而不是画进图里——改 canvas 布局风险大，这里一句话就够 -->
        <text class="rep-hint">{{ $t('health.repImgHint') }}</text>
        <view class="rep-actions">
          <view class="rep-btn" @tap="shareReport"><text>{{ $t('health.shareTo') }}</text></view>
          <view class="rep-btn ghost" @tap="saveReport"><text>{{ $t('health.saveAlbum') }}</text></view>
          <view class="rep-btn ghost" @tap="closeReport"><text>{{ $t('health.close') }}</text></view>
        </view>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { ref, computed, reactive, nextTick, onMounted, onUnmounted, watch } from 'vue'
import { onShow, onLoad } from '@dcloudio/uni-app'
import { applyChrome, t, say } from '../../locale'
import { activePetId, listPets, setActivePet } from '../../services/store'
import { listShots, clearShotsOf } from '../../services/vaccine-plan'
import { listCare, CARE_KINDS, clearCareOf } from '../../services/care-log'
import { loadCatProfileOf, resolveAgeView } from '../../services/meow-selector'
import { syncCheckupFor } from '../../services/checkup-plan'
import {
  LAB_ITEMS, LAB_GROUPS, LAB_BY_KEY, listLabPanels, addLabPanel, removeLabPanel, clearLabPanels,
  attentionItems, judge, refText, weightTrend, trendOf, type LabGroup, type LabPanel, type LabTrend
} from '../../services/lab-values'
import { listForCurrentPet, findRecheckSameDay, deletePrescription, rxLineStatus, rxTitle, doseStateOf, givenHistory, loadPrescriptions, markGiven, slotLabelOf } from '../../services/prescription'
import { activeEpisodes, upcomingRecheckOf, type CareEpisode } from '../../services/care-episode'
import { readPetName } from '../../services/pet-identity'
import {
  listEvents, addEvent, removeEvent, updateEvent, clearEvents, buildSummary, detectDanger,
  nextRecheck, SYMPTOMS, STOOL_SCALE, STOOL_COLORS,
  type HealthEvent, type SymptomKind, type StoolColor, type DangerSignal, type PhotoTag
} from '../../services/health-event'
import { renderHealthReport, saveHealthReport, shareHealthReport } from '../../services/health-report'
import { exportHealthPdf, shareHealthPdf } from '../../services/health-pdf'
import { dialPhone, prettyPhone, looksLikePhone } from '../../services/phone'
// isH5 不再用于导出判断（Android App 也是 H5 构建）
import AppDialog from '../../components/app-dialog/app-dialog.vue'
import CamUnsavedDialog from '../../components/cam-unsaved-dialog/cam-unsaved-dialog.vue'
import SparkLine from '../../components/spark-line/spark-line.vue'
import { pickPhoto, addMoment, resolveFull, resolveThumb, listMoments, capturePhotoWithCamera } from '../../services/moments'

const petName = ref(readPetName())
const events = ref<HealthEvent[]>([])
const scrollTo = ref('')

/* ===== 折叠组 =====
   页面有 11 个区块，平铺时滚到底要很久。但"全折起来"更糟——
   用户会不断开关，认知成本没降反而升。

   所以按任务频率分层：
     · 天天用的（日常检查、症状）不折
     · 有事才用的（用药、就诊、体征）折成一组
     · 回头才看的（趋势、日历）折成一组
     · 风险信息（危险信号、复查倒计时）永不折

   默认值跟行为走：最近记过药/看过医生/量过体征，那组就默认展开；
   记录满 3 天才展开趋势（一个点连不成线）。用户手动开关过就记住他的选择。 */
type FoldKey = 'more' | 'trend'
const FOLD_KEY = 'cat_health_folds_v1'

/* ===== 分段：按"现在要做什么"切三块 =====
   分成段之前这页 3057dp ≈ 3.6 屏，10 个区块用的是同一套标题模板，
   扫视时找不到落点。按场景切开后，「今天」段一屏装得下全部高频操作。

   为什么不是按数据类型分（日常/症状/用药/就诊/体检…）：
   那是数据表结构。用户的心智只有"它现在怎么样 / 出了什么事 / 我做了什么 / 好点了吗"。 */
type HealthSeg = 'today' | 'record' | 'review'
const SEGS: Array<{ k: HealthSeg; lk: string }> = [
  { k: 'today', lk: 'health.segToday' },
  { k: 'record', lk: 'health.segRecord' },
  { k: 'review', lk: 'health.segReview' },
]
const seg = ref<HealthSeg>('today')
/** 急诊红线卡默认收起：常驻标题已经能救命，展开留给想知道细节的人 */
const erExpanded = ref(false)

/* ===== 滚动容器定位 =====
   分段条吸顶走第三条路：sticky 真机不生效；"fixed + 等高占位"把顶部布局顶坏；
   现在是"影子条"——不占位，只滚过分段条原来的位置后贴在滚动区顶端。 */

function scrollBox(): HTMLElement | null {
  // 段落内容区真正的滚动容器：从内容里的稳定锚点往上找，别用 .uni-scroll-view
  // （同名三层，第一层不一定是真正滚的那个）
  const anchor = document.querySelector('.hd') as HTMLElement | null
  return (anchor && findScrollParent(anchor)) || (document.querySelector('.uni-scroll-view') as HTMLElement | null)
}

/* 影子条的状态与实际几何 */
const segStuck = ref(false)
const segFixedTop = ref(0)

function segEls(): { bar: HTMLElement; box: HTMLElement } | null {
  const bar = document.getElementById('segAnchor')
  const box = document.querySelector('.content') as HTMLElement | null
  return bar && box ? { bar, box } : null
}

/**
 * 准备工作只做两件事：确认锚点还在、并立刻判一次该不该显示。
 * 具体贴在哪个 y 不在这里定 —— 交给 calibrate() 用实测值校准（见下）。
 */
function measureSeg() {
  if (!segEls()) return
  syncStuck()
}

/**
 * 是否该出影子条：直接比"分段条顶端 vs 滚动区顶端"。
 * 不去读 scrollTop —— 这套 WebView 里 scroll-view 的 @scroll 实测不触发
 * （"回到顶部"按钮同样从不出现就是证据），读谁在滚也读不准。
 * 比两个 rect 不依赖事件来源：内层滚、整个页面滚，结果都一样。
 */
function syncStuck() {
  try {
    const els = segEls()
    if (!els) return
    const gap = els.bar.getBoundingClientRect().top - els.box.getBoundingClientRect().top
    const on = gap <= 1
    if (on !== segStuck.value) segStuck.value = on
  } catch { /* 同上 */ }
}

/* 自校准：影子条一出现就量它实际落在哪，把和"滚动区顶端"的差值补回 top。
   为什么不直接给个常量：`position: fixed` 的包含块可能是带 transform 的祖先，
   不是视口（实测导航栏底边是 44，写 top:44 却落到 88）。量一次、补一次，两步内收敛。 */
let calibTries = 0
function calibrate() {
  if (calibTries >= 4) return
  try {
    const el = document.querySelector('.seg-fixed') as HTMLElement | null
    const box = document.querySelector('.content') as HTMLElement | null
    if (!el || !box) return
    /* 目标位置 = 滚动区顶端，且绝不能高于原生标题栏下沿：
       之前只跟 .content 的 top 对齐，折叠屏 / 不同高度标题栏下 .content
       实际起点落在标题栏下面时，影子条会被标题栏盖住。 */
    const nav = document.querySelector('uni-page-head') as HTMLElement | null
    const navBottom = nav ? nav.getBoundingClientRect().bottom : 0
    const want = Math.max(box.getBoundingClientRect().top, navBottom)
    const diff = Math.round(el.getBoundingClientRect().top - want)
    if (Math.abs(diff) <= 1) return
    const next = segFixedTop.value - diff
    calibTries++
    /* 不能再把 next<0 夹到 0：包含块是带 transform 的祖先时，
       视口顶部 ≠ 包含块顶部，算出的 top 本来就可能要往上挪（负值）。
       夹到 0 会让影子条停在导航栏底下、文字被盖住且点不动（折叠外屏实测）。
       自校准会再量一次并收敛，让它按真实差值走。 */
    segFixedTop.value = next
    nextTick(calibrate)
  } catch { /* 校准失败就按原值显示，不影响使用 */ }
}

watch(segStuck, (on) => {
  if (!on) { calibTries = 0; return }
  calibTries = 0
  nextTick(calibrate)
})

function switchSeg(k: HealthSeg) {
  if (seg.value === k) return
  seg.value = k
  // 换段必须回到顶部：否则停在上一段的滚动位置，新段开头是空白，像点坏了
  nextTick(() => {
    const sv = scrollBox()
    if (sv) sv.scrollTop = 0
    segStuck.value = false
    measureSeg()
  })
}

const folds = ref<Record<FoldKey, boolean>>({ more: true, trend: false })

/* 从别处带着分段进来：日程页的「记观察」/ 空态「去记一笔」= ?seg=record。
   「记观察」要记的是今天的日常检查和症状——它们都在「今天」段；
   原来把 record 直接当落地段，人一到就停在「补记」（只有喂药/就诊/体检/体征），
   上面的引导又说"点上面的食欲、饮水…点下面的症状"，对不上（复验 major）。
   所以 record 一律落到「今天」；in-page 点「补记」页签仍可照常切过去。
   只认合法值，其余一律留在「今天」——参数错误不该抛错，也不该白屏。
   这里只设一次，不做跳转，所以不会和 onShow 里的 reload() 打架。 */
onLoad((q: any) => {
  const want = String((q && q.seg) || '')
  if (want === 'review') seg.value = 'review'
  else if (want === 'record') seg.value = 'today'
  else if (want === 'today') seg.value = 'today'
  /* 从日程「记录」列表点某条进来：带上 eventId，等 reload() 把 events 读出来后
     直接铺这条的编辑态。原来只跳 ?seg=record、落地在补记分段，看不到刚点的详情。 */
  const eventId = String((q && q.eventId) || '')
  if (eventId) {
    pendingOpenEventId.value = eventId
  }
  /* 对话页「记观察」引导带来的原句：写进下面「记一句」并给一条提示；用后即清，不带第二次。
     没有这一步，用户从聊天跳过来看到的是一整页要自己重打，等于那句话白说了。 */
  try {
    const pre = String(uni.getStorageSync('cat_health_prefill_v1') || '').trim()
    if (pre) {
      uni.removeStorageSync('cat_health_prefill_v1')
      seg.value = 'today'
      if (!noteText.value.trim()) noteText.value = pre.slice(0, 200)
      prefillTip.value = true
    }
  } catch { /* 忽略 */ }
})
/** 跨页点记录进来的待打开事件 id；onShow 的 reload() 之后消费一次 */
const pendingOpenEventId = ref('')
/* ===== 回到顶部 =====
   只有越过 600px（时间线中后段）才出现：一进页面就挂个箭头，会让人以为页面坏了。
   每次滚动只在越过阈值时改一次状态，避免每帧触发重渲染。 */
const showBackTop = ref(false)
function onPageScroll(e: any) {
  const y = e?.detail?.scrollTop || 0
  const on = y > 600
  if (on !== showBackTop.value) showBackTop.value = on
  syncStuck()
}

/* scroll 事件不冒泡，但用捕获阶段挂在 window 上能收到底层任何容器的滚动。
   这是吸顶的唯一可靠触发点（scroll-view 的 @scroll 在这套 WebView 里不生效）。 */
function onAnyScroll() { syncStuck() }
onMounted(() => {
  nextTick(() => measureSeg())
  window.addEventListener('scroll', onAnyScroll, true)
})
onUnmounted(() => {
  window.removeEventListener('scroll', onAnyScroll, true)
})

function backToTop() {
  try {
    const sv = scrollBox()
    if (sv) sv.scrollTop = 0
  } catch { /* 滚不动也不能抛异常，否则按钮变哑巴 */ }
  showBackTop.value = false
}

/* ===== 记录段内的小折叠 =====
   喂药 / 就诊 / 体征三个表单原来常显，加起来 871dp（占记录段六成）。
   收起来只留一行折叠头，展开才出表单——它们是"有事才填"的低频项，
   把表单一直摆在屏幕上，换来的是整段 1.75 屏。 */
type SubKey = 'med' | 'visit' | 'vital'
const subFold = reactive<Record<SubKey, boolean>>({ med: false, visit: false, vital: false })
/** 喂药区是否已经自动展开过一次；用户手动收/开过之后不再自动改 */
let medAutoOpened = false

function toggleSub(k: SubKey) {
  subFold[k] = !subFold[k]
  // 用户手动收起的，就别再自动弹开了（喂药区见下）
  if (k === 'med') medAutoOpened = true
}

/* 数据管理里的「高级」折叠：JSON 是迁移/换机用的，默认收起。
   不复用 subFold —— 那锅是记录段的表单开关，混进来会让 SubKey 多一个没有摘要的键。 */
const advOpen = ref(false)
function toggleAdv() { advOpen.value = !advOpen.value }

/** 折叠头上的一句话摘要：让人不展开也知道上次记了什么 */
const subSummary = computed<Record<SubKey, string>>(() => {
  void rxRev.value
  const list = events.value
  const never = t('health.subNever')
  const med = list.find(e => e.kind === 'med')
  const vet = list.find(e => e.kind === 'vet')
  const vital = list.find(e => e.kind === 'vital')
  /* 按医嘱点「喂了」记在 prescription.givenLog，不是 health event；
     原来这里只找 kind==='med'，已经通过医嘱打卡 2 次，折叠头还写「还没记」（实测）。
     处方数据在 localStorage，靠 rxRev 触发重算；离开再进 reload() 会 +1。 */
  let rxGiven = 0
  let rxNeed = 0
  let rxPrev = false
  const _t0 = new Date(); _t0.setHours(0, 0, 0, 0)
  const rxDrugs: string[] = []
  for (const p of listForCurrentPet()) {
    const st = doseStateOf(p)
    if (!st) continue
    rxGiven += st.given
    rxNeed += st.need
    if (st.doseDay < _t0.getTime()) rxPrev = true
    if (st.drug && rxDrugs.indexOf(st.drug) < 0) rxDrugs.push(st.drug)
  }
  const rxMed = rxNeed > 0
    ? [
        rxDrugs.join('、'),
        rxGiven > 0
          ? t(rxPrev ? 'rxIn.doseGivenPrev' : 'rxIn.doseGiven', [String(rxGiven), String(rxNeed)])
          : t(rxPrev ? 'rxIn.doseNotYetPrev' : 'rxIn.doseNotYet', [String(rxNeed)])
      ].filter(Boolean).join(' · ')
    : ''
  return {
    // 没填药名时不能显示区块标题（跟折叠行重复、零信息），要说明"记了但没写名字"
    med: rxMed || (med ? (med.note || t('health.medNoName')) + ' · ' + ymd(new Date(med.at)) : never),
    visit: vet ? [vet.clinic, ymd(new Date(vet.at))].filter(Boolean).join(' · ') : never,
    vital: vital
      ? [vital.temperature != null ? vital.temperature + '℃' : '', ymd(new Date(vital.at))].filter(Boolean).join(' · ')
      : never,
  }
})
let foldsInited = false

function initFolds() {
  if (foldsInited) return
  foldsInited = true
  let saved: any = {}
  try { saved = JSON.parse(localStorage.getItem(FOLD_KEY) || '{}') } catch { /* 损坏按没存过 */ }
  const now = Date.now()
  const recent = (kind: string, days = 7) =>
    events.value.some(e => e.kind === kind && now - e.at < days * 86400000)

  folds.value.more = typeof saved.more === 'boolean'
    ? saved.more
    : (recent('med') || recent('vet', 30) || recent('vital'))
  // 趋势要"有记录的天数 >= 3"，不是按跨度：10 天前记 1 条、今天记 1 条，
  // 跨度是 10 天但只有 2 个点，展开后还是一句"记两次以上才有曲线"，白占地方。
  const recordedDays = new Set(events.value.map(e => dayKey(e.at))).size
  folds.value.trend = typeof saved.trend === 'boolean'
    ? saved.trend
    : recordedDays >= 3
}

function toggleFold(k: FoldKey) {
  folds.value[k] = !folds.value[k]
  try {
    const saved = JSON.parse(localStorage.getItem(FOLD_KEY) || '{}')
    saved[k] = folds.value[k]
    localStorage.setItem(FOLD_KEY, JSON.stringify(saved))
  } catch { /* 存不上不影响本次展开 */ }
}

/**
 * 今天记了什么的速览。
 * 只挑最有信息量的几项说，不罗列全部——速览的意义是"一眼知道有没有漏"，
 * 想看全的在下面时间线。
 */
const todayBrief = computed(() => {
  const today = dayKey(Date.now())
  const list = events.value.filter(e => dayKey(e.at) === today)
  if (!list.length) return ''
  const cnt = (k: SymptomKind) => list.filter(e => e.kind === 'symptom' && e.symptom === k).length
  const parts: string[] = []
  const stool = cnt('diarrhea')
  const vomit = cnt('vomit')
  const noEat = cnt('not_eating')
  if (stool) parts.push(t('health.briefStool', [stool]))
  if (vomit) parts.push(t('health.briefVomit', [vomit]))
  if (noEat) parts.push(t('health.briefNoEat', [noEat]))
  if (!parts.length) {
    if (list.some(e => e.kind === 'daily')) parts.push(t('health.briefDaily'))
    else if (list.some(e => e.kind === 'note')) parts.push(t('health.briefNote'))
    else parts.push(t('health.briefOther', [list.length]))
  }
  return parts.join(' · ')
})

function jumpToToday() {
  scrollToDay(dayKey(Date.now()))
}

/** 按医嘱观察项记一句：不造新字段，写进 note 事件，时间线/PDF 都能看到 */
async function recordEpisodeWatch(task: { label: string; watchKey?: string }) {
  const label = task.watchKey || task.label
  const v = await dlg.value?.prompt({
    en: t('eyebrow.observe'),
    title: label,
    value: '',
    placeholder: t('health.epWatchPh'),
    maxlength: 60
  })
  if (v === null || v === undefined || !String(v).trim()) return
  addEventOnce({ kind: 'note', note: label + '：' + String(v).trim() })
  reload()
  uni.showToast({ title: say('health.epWatchSaved'), icon: 'none' })
}

/** 医嘱数据在 localStorage，不响应式；reload 时 +1 让下面的 computed 重算 */
const rxRev = ref(0)
const careEpisode = computed<CareEpisode | null>(() => {
  void rxRev.value
  const pid = activePetId()
  return pid ? (activeEpisodes(pid)[0] || null) : null
})
/** 时刻 → 09:12。卡片上一律显示实际喂的时刻，不是笼统的对勾 */
function clockOf(ts: number): string {
  const d = new Date(ts)
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0')
}

/** 医嘱里的在吃药：药名 + 每顿状态。原来这里是个空输入框，用户刚编完医嘱还得手打药名 */
const medRxRows = computed(() => {
  void rxRev.value
  const ep = careEpisode.value
  if (!ep) return []
  const meds = ep.tasks.filter(x => x.kind === 'medicine')
  if (!meds.length) return []
  const p = loadPrescriptions().find(x => x.id === ep.rxId)
  const st = p ? doseStateOf(p) : null
  return [{
    rxId: ep.rxId,
    names: meds.map(x => x.label).filter(Boolean),
    slots: st ? st.slots : [],
    need: st ? st.need : 0,
    given: st ? st.given : 0,
    overdue: st ? st.overdue : false
  }]
})

/** 喂了：走和日程卡片同一个 markGiven，两处数字从此永远一致 */
function feedFromRx(rxId: string) {
  const next = markGiven(rxId)
  if (!next) return
  rxRev.value++
  reload()
  // 17 台真机测试抓到：这里原来写 showToast(...)，但本页没有这个局部函数
  // （其余 40 多处都用 uni.showToast），点「喂了」直接 ReferenceError。
  uni.showToast({ title: say('health.medSaved'), icon: 'none' })
}

/* 旧的「医嘱观察 · 第 N/M 天」条已删除：和下面的 .ep-card 说的是同一件事，
   而且它只能"去看今天"，不像 ep-card 那样每一项都能点着直接记录。
   同一屏两条一模一样的进度，用户会以为其中一条是上一条的残留。 */

/* 当前正在记的症状 */
const picked = ref<SymptomKind | null>(null)
const stoolScore = ref<number | null>(null)
const stoolColor = ref<StoolColor | null>(null)
const severity = ref<1 | 2 | 3>(2)
const count = ref(1)
const note = ref('')
const photoId = ref('')

/* 今日日常检查（存在事件里，读今天那条） */
type DailyKey = 'appetite' | 'water' | 'litter' | 'energy'
const todayDaily = ref<Partial<Record<DailyKey, number>>>({})
const todayDailyTouched = ref(false)
/**
 * 正在改哪一条 daily 记录。
 * 原来点时间线里的日常检查只弹「改备注」，四项数值改不了；
 * 现在铺回今天段的四组按钮，改完点「收好」。空 = 正常新增/改今天。
 */
const dailyEditing = ref<HealthEvent | null>(null)

const dailyRows: { key: DailyKey; labelKey: string; opts: { v: number; labelKey: string }[] }[] = [
  { key: 'appetite', labelKey: 'health.d.appetite', opts: [
    { v: 0, labelKey: 'health.d.no' }, { v: 1, labelKey: 'health.d.half' }, { v: 2, labelKey: 'health.d.ok' }] },
  { key: 'water', labelKey: 'health.d.water', opts: [
    { v: 0, labelKey: 'health.d.less' }, { v: 1, labelKey: 'health.d.ok' }, { v: 2, labelKey: 'health.d.more' }] },
  { key: 'litter', labelKey: 'health.d.litter', opts: [
    { v: 0, labelKey: 'health.d.none' }, { v: 1, labelKey: 'health.d.ok' }, { v: 2, labelKey: 'health.d.less' }, { v: 3, labelKey: 'health.d.loose' }] },
  { key: 'energy', labelKey: 'health.d.energy', opts: [
    { v: 0, labelKey: 'health.d.low' }, { v: 1, labelKey: 'health.d.mid' }, { v: 2, labelKey: 'health.d.good' }] }
]

const symptoms = SYMPTOMS
const stoolScale = STOOL_SCALE
const stoolColors = STOOL_COLORS
const sevOpts: (1 | 2 | 3)[] = [1, 2, 3]

const days = computed(() => {
  if (!events.value.length) return 0
  const oldest = events.value[events.value.length - 1].at
  return Math.max(1, Math.ceil((Date.now() - oldest) / 86400000))
})

const dangers = computed<DangerSignal[]>(() => detectDanger(events.value))

/* ===== 复查倒计时 =====
   医生说了"两周后来"，出了诊室就忘。这里把最近一次未到期的复查挂在顶部，
   剩 3 天内转红。过期就不再提——留个永远消不掉的红条只会让人无视它。
   注意：必须读一次 events.value 建立依赖，否则存完就诊记录不会刷新
   （nextRecheck 直接读存储，computed 感知不到变化）。 */
type RecheckView = { at: number; recheckAt: number; clinic: string; doctor?: string; phone?: string; fromRx: boolean; rxId?: string }
const recheck = computed<RecheckView | null>(() => {
  void events.value.length
  void rxRev.value
  const pid = activePetId() || 'legacy'
  const fromHealth = nextRecheck(pid)
  const fromRx = upcomingRecheckOf(pid)
  const a: RecheckView | null = fromHealth && fromHealth.recheckAt
    ? { at: fromHealth.at, recheckAt: fromHealth.recheckAt as number, clinic: fromHealth.clinic || '', doctor: fromHealth.doctor, phone: fromHealth.phone, fromRx: false }
    : null
  const b: RecheckView | null = fromRx && fromRx.recheckAt
    ? { at: fromRx.from, recheckAt: fromRx.recheckAt as number, clinic: '', fromRx: true, rxId: fromRx.rxId }
    : null
  if (a && b) return a.recheckAt <= b.recheckAt ? a : b
  return a || b
})

const recheckDays = computed(() => {
  const r = recheck.value
  if (!r || !r.recheckAt) return 0
  // 按"日历天"算，不是按毫秒 ceil：12/8 看 12/13 的复查，人说"还有 5 天"。
  // 用 ceil(毫秒) 会因为几秒误差跳成 6 天，看着像算错了。
  const a = new Date()
  a.setHours(0, 0, 0, 0)
  const b = new Date(r.recheckAt as number)
  b.setHours(0, 0, 0, 0)
  return Math.round((b.getTime() - a.getTime()) / 86400000)
})

function jumpToRecheck() {
  const r = recheck.value
  if (!r) return
  if (r.fromRx) {
    // 医嘱卡在日程页，倒计时只是入口；把人送到卡片面前，而不是滚到一条不存在的健康记录
    uni.switchTab({ url: '/pages/gallery/gallery' })
    return
  }
  scrollToDay(dayKey(r.at))
}

/** 拨医院电话。ACTION_DIAL 只填号不直拨，零权限 */
function callClinic(phone?: string) {
  if (!phone) return
  const ok = dialPhone(phone)
  if (!ok) uni.showToast({ title: say('health.callFail'), icon: 'none' })
}

/** 从这条就诊去记医嘱：医院/医生/日期由录入页按 vetEventId 预填 */
/**
 * 就地切猫：只看在猫 A 的病历时想切到猫 B，不该被迫先退回档案页。
 *
 * 原来用 uni.showActionSheet，真机上点选项后弹层关了、页面却没切——像是点击落到了
 * 遮罩上被当成"取消"。系统下拉菜单在这个壳里不可靠，而且它只有名字，
 * 两只猫名字像的时候用户还得猜。改成自绘面板：带每只猫记了多少天，点哪只切哪只。
 */
const petSheet = ref(false)

const petChoices = computed(() => {
  // 只在面板打开时才算：每次都读一遍所有猫的记录，没必要常算
  if (!petSheet.value) return [] as Array<{ id: string; name: string; sub: string }>
  const pid = activePetId() || 'legacy'
  return listPets().map(p => {
    const list = listEvents(p.id)
    // 跟页面头部同一口径：从第一条记录到今天的跨度，不是"有记录的天数"。
    // 两处用同一句「已记录 N 天」却给不同数字，用户会以为切错了猫
    const span = list.length
      ? Math.max(1, Math.ceil((Date.now() - list[list.length - 1].at) / 86400000))
      : 0
    return {
      id: p.id,
      name: p.name,
      sub: span ? t('health.days', [span]) : t('health.noRecord'),
      current: p.id === pid
    }
  })
})

function openPetSheet() {
  if (listPets().length < 2) return
  petSheet.value = true
}

function choosePet(p: { id: string }) {
  petSheet.value = false
  if (p.id === (activePetId() || 'legacy')) return
  if (!setActivePet(p.id)) {
    uni.showToast({ title: t('health.petSwitchFail'), icon: 'none' })
    return
  }
  // 本页没有离开过，onShow 不会触发，得自己重读一遍
  reload()
  labRev.value++
}

function newRxFromVet(e: { id: string }) {  uni.navigateTo({ url: '/pages/prescription/new?vetEventId=' + encodeURIComponent(e.id) })
}

/** 家里有第二只猫才显示对比入口 */
const hasOtherPets = computed(() => listPets().length > 1)

function goCompare() {
  uni.navigateTo({ url: '/pages/health/compare' })
}

/* 危险信号展示策略：
   默认只展开 2 条（urgent 优先），其余折叠；用户可点"知道了"当天收起。
   为什么不全部铺开：实测 4 条红字同时出现压迫感极强，用户会焦虑甚至不敢再记录，
   而记录本身才是这个功能的价值。 */
const expandDanger = ref(false)
const dangerAckAt = ref(0)   // 点"知道了"的时间戳，当天内不再展示

const ACK_KEY = 'cat_health_ack_v1'
function loadAck() {
  try { dangerAckAt.value = Number(localStorage.getItem(ACK_KEY) || 0) } catch { dangerAckAt.value = 0 }
}
loadAck()

/** 当天是否已确认过（同一天就不再打扰） */
const dangerAckedToday = computed(() => {
  if (!dangerAckAt.value) return false
  return dayKey(dangerAckAt.value) === dayKey(Date.now())
})

const visibleDangers = computed<DangerSignal[]>(() => {
  if (dangerAckedToday.value) return []
  const list = [...dangers.value].sort((a, b) => (a.level === 'urgent' ? -1 : 1) - (b.level === 'urgent' ? -1 : 1))
  return expandDanger.value ? list : list.slice(0, 2)
})

function ackDanger() {
  dangerAckAt.value = Date.now()
  try { localStorage.setItem(ACK_KEY, String(dangerAckAt.value)) } catch { /* 隐私模式 */ }
  expandDanger.value = false
}

/**
 * 危险信号对应的日期小字：「· 12/08」。
 * 今天发生的不写——"今天"三个字没有信息量，而且会让每条都变长。
 * 没有 at 的信号（呕吐 24h、不吃 2 天这类窗口本来就短）也不写。
 */
function dangerDate(at?: number): string {
  if (!at) return ''
  if (dayKey(at) === dayKey(Date.now())) return ''
  const d = new Date(at)
  const p2 = (n: number) => (n < 10 ? '0' + n : String(n))
  return t('health.dangerOn', [p2(d.getMonth() + 1) + '/' + p2(d.getDate())])
}

/* ===== 体检结果（化验数值） ===== */
/**
 * 只记查了的。没查的留空——「没查」和「查了是 0」完全是两回事，
 * 用空字符串区分，存的时候会过滤掉。
 */
const labOpen = ref(false)
const labDate = ref(Date.now())
const labDraft = reactive<Record<string, string>>({})
/** 依赖计数：写完一笔记号 +1，computed 才会重算（localStorage 不是响应式的） */
const labRev = ref(0)

/** 历次体检是否展开全部：默认只显示最近一次，常显五条要多占 200+dp */
const labHistAll = ref(false)
const labPanels = computed(() => { labRev.value; return listLabPanels() })
const labAttention = computed(() => { labRev.value; return attentionItems() })
const labLastText = computed(() => {
  const p = labPanels.value[0]
  if (!p) return t('lab.noRecordHint')
  return t('lab.lastSummary', [ymd(new Date(p.at)), String(Object.keys(p.values).length)])
})

/** 体重变化单独一条：没有参考区间，只能和自己比 */
const weightTip = computed(() => {
  labRev.value
  try {
    const w = weightTrend()
    if (w.level === 'none') return ''
    if (w.level === 'stable') return ''
    if (w.level === 'loss') return t('lab.weightDown', [String(w.pct || 0)])
    return t('lab.weightUp', [String(w.pct || 0)])
  } catch { return '' }
})

function itemsOfGroup(g: LabGroup) { return LAB_ITEMS.filter(i => i.group === g) }

function openLab() {
  for (const k of Object.keys(labDraft)) delete labDraft[k]
  labDate.value = Date.now()
  labOpen.value = true
}
function closeLab() {
  labOpen.value = false
  for (const k of Object.keys(labDraft)) delete labDraft[k]
}
function setLab(key: string, e: any) {
  labDraft[key] = (e?.detail?.value ?? '').toString()
}
function pickLabDate() {
  // 采血日期通常就在最近几天，给原生日期选择比滚轮快
  const picker = (document as any)?.createElement?.('input')
  if (!picker) return
  picker.type = 'date'
  picker.value = ymd(new Date(labDate.value))
  picker.onchange = () => {
    if (picker.value) labDate.value = new Date(picker.value + 'T12:00:00').getTime()
  }
  picker.click()
}

function saveLab() {
  const values: Record<string, string> = {}
  for (const it of LAB_ITEMS) {
    const v = (labDraft[it.key] || '').trim()
    if (v) values[it.key] = v
  }
  if (!Object.keys(values).length) {
    uni.showToast({ title: t('lab.emptyValue'), icon: 'none' })
    return
  }
  // 顺手挂到 7 天内的就诊记录上，复诊时能对上「哪次查的」
  const nearVet = listEvents().find(e => e.kind === 'vet' && Math.abs(e.at - labDate.value) < 7 * 86400000)
  addLabPanel({ at: labDate.value, values, vetEventId: nearVet?.id })
  labRev.value++
  labOpen.value = false
  for (const k of Object.keys(labDraft)) delete labDraft[k]
  // 体检数值也算一次体检，下次排期往后推
  try { syncCheckupFor(activePetId() || 'legacy') } catch { /* 忽略 */ }
  const needsLook = attentionItems().length > 0
  uni.showToast({ title: needsLook ? t('lab.savedTrend') : t('lab.saved'), icon: 'none' })
}

/** 一条趋势变成一句话。只描述数值，不给结论 */
function trendText(tr: LabTrend): string {
  const it = LAB_BY_KEY[tr.key]
  if (!it) return ''
  const fmt = (n: number) => n.toFixed(it.dp)
  const last = tr.latest || (tr.pair ? tr.pair[tr.pair.length - 1] : null)
  if (tr.level === 'trend' && tr.pair && tr.pair.length === 2) {
    const [a, b] = tr.pair
    const head = t(tr.dir === 'up' ? 'lab.trendUp' : 'lab.trendDown', [String(tr.streak + 1)])
    const gap = tr.gapMonths != null ? t('lab.gapMonths', [String(tr.gapMonths)]) : ''
    return head + ' · ' + fmt(a.v) + ' → ' + fmt(b.v) + (gap ? '（' + gap + '）' : '')
  }
  if (!last) return ''
  if (tr.level === 'single') {
    const f = judge(it, last.v)
    return fmt(last.v) + ' ' + t(f === 'high' ? 'lab.flagHigh' : 'lab.flagLow')
  }
  if (tr.level === 'edge') {
    const f = judge(it, last.v)
    // 既不是超范围也不是近边界 → 是「较上次变化超过 10%」
    if (f === 'nearHigh' || f === 'nearLow') {
      return fmt(last.v) + ' ' + t(f === 'nearHigh' ? 'lab.flagNearHigh' : 'lab.flagNearLow')
    }
    if (tr.pair && tr.pair.length === 2) {
      const [a, b] = tr.pair
      // 只有两个点：说「较上次」比「连续 N 次」诚实——一次变化不能叫连续
      const pct = Math.abs(a.v) > 1e-9 ? Math.round(Math.abs(b.v - a.v) / Math.abs(a.v) * 100) : 0
      const head = t(tr.dir === 'up' ? 'lab.vsLastUp' : 'lab.vsLastDown', [String(pct)])
      return head + ' · ' + fmt(a.v) + ' → ' + fmt(b.v)
    }
    return fmt(last.v)
  }
  return fmt(last.v)
}

/** 历次体检那行摘要：按指标库顺序取前 4 项，不按用户填的顺序 */
function panelSummary(pn: LabPanel): string {
  const keys = LAB_ITEMS.filter(it => pn.values[it.key] != null).slice(0, 4)
  return keys.map(it => t('lab.' + it.key) + ' ' + pn.values[it.key].toFixed(it.dp)).join(' · ')
}

/* ===== 档案段顶部摘要卡 =====
   两张卡都读一次 events.value 来建立依赖：listLabPanels / listForCurrentPet
   读的是 localStorage，不随 activePetId 变化自动重算，而切猫时只走 reload()。
   加上这条依赖，切猫后两张卡才会跟着换（不缓存、不另存快照）。 */
const archLab = computed(() => {
  void events.value.length
  const panels = listLabPanels()
  const p = panels[0]
  if (!p) return null
  // 只取指标库里排在前面的三项实填项：和详情页同一套顺序，数字才对得上
  const rows = LAB_ITEMS
    .filter(it => Number.isFinite(p.values[it.key]))
    .slice(0, 3)
    .map(it => ({
      key: it.key,
      name: t('lab.' + it.key),
      value: p.values[it.key].toFixed(it.dp),
      unit: it.unit,
    }))
  if (!rows.length) return null
  return { panel: p, date: dayKey(p.at).slice(5).replace('-', '/'), times: panels.length, rows }
})

/** 点化验卡 → 复用现有体检详情弹层，不新开页面 */
function openArchLab() {
  const a = archLab.value
  if (a) openLabPanel(a.panel)
}

const archRx = computed(() => {
  void events.value.length
  /* 「有用药条目且疗程未结束」才算出正在吃的药；复查单 / 饮食单 / 已结束的都不算。
     拆频次后会有多张有效卡：全部列出来，不能只显示第一张（复验 major：把速诺吞了）。 */
  const cards: { id: string; drug: string; course: string; dose: string }[] = []
  for (const p of listForCurrentPet()) {
    const st = rxLineStatus(p)
    if (!st.canMark) continue
    const drug = p.items
      .filter(i => i.kind === 'medicine' && i.confirmed && (i.drug || '').trim())
      .map(i => (i.drug || '').trim())[0]
    cards.push({ id: p.id, drug: drug || rxTitle(p), course: st.courseText, dose: st.doseText })
  }
  if (!cards.length) return null
  if (cards.length === 1) {
    const c = cards[0]
    return { id: c.id, title: c.drug, course: c.course, dose: c.dose }
  }
  return {
    id: cards[0].id,
    title: cards.map(c => c.drug).join(' / '),
    course: cards.map(c => c.course).filter(Boolean)[0] || '',
    dose: cards.map(c => c.dose).filter(Boolean).join(' / ')
  }
})

/** 医嘱在日程页：这里只跳转，不在档案页再开一套打卡入口 */
function openArchRx() {
  // 这里不能用 switchTab：健康页是 navigateTo 进来的二级页，
  // switchTab 在部分环境（H5/壳）会静默失败——点了没反应比没有入口更糟。
  // reLaunch 关掉页面栈直接进日程页，跳转一定生效。
  uni.reLaunch({ url: '/pages/gallery/gallery' })
}

async function askDeleteLab(id: string) {
  labTapLock = Date.now()
  const ok = await dlg.value?.ask({ title: t('lab.deleteTitle'), content: t('lab.deleteBody') })
  if (!ok) return
  removeLabPanel(id)
  labRev.value++
  if (labDetail.value && labDetail.value.id === id) labDetail.value = null
  uni.showToast({ title: t('lab.saved'), icon: 'none' })
}

/* ===== 单次体检详情 =====
   列表行原来只有长按删除，点不开——行是「日期 + 数值」的标准列表范式，
   用户一定会去点，点了没反应就被判定成"坏了"。
   数据早就齐了（values 存了全部实填指标），这里纯展示，不动存储。 */
const labDetail = ref<LabPanel | null>(null)
/** 长按删除后手指抬起还会补一个 tap，这里挡掉，避免"弹确认框的同时又开详情" */
let labTapLock = 0

function openLabPanel(pn: LabPanel) {
  if (Date.now() - labTapLock < 800) return
  labDetail.value = pn
}
function closeLabPanel() { labDetail.value = null }

/** 详情按组排，只列这次真填了的项——没查的不出现在"这次体检"里。
 *  「上一次」= 更早的、且填过这一项的那次：填过的项才有箭头可算，
 *  否则显示 0 会让人以为"跟上次数值一样"。 */
const labDetailGroups = computed(() => {
  const pn = labDetail.value
  if (!pn) return []
  const all = listLabPanels()
  const older = all.filter(x => x.at < pn.at).sort((a, b) => b.at - a.at)
  const prevOf = (key: string): number | undefined => {
    for (const x of older) {
      if (Number.isFinite(x.values[key])) return x.values[key]
    }
    return undefined
  }
  return LAB_GROUPS.map(grp => {
    const rows = LAB_ITEMS
      .filter(it => it.group === grp.g && Number.isFinite(pn.values[it.key]))
      .map(it => {
        const v = pn.values[it.key]
        const prev = prevOf(it.key)
        const diff = prev == null ? 0 : v - prev
        // 差值按该指标的显示位数修约：0.04 在 dp=1 的指标上就是 0.0，不该显示箭头
        const step = Math.pow(10, -it.dp)
        const shown = Math.abs(diff) >= step / 2 ? diff : 0
        return {
          key: it.key,
          // 单位跟着数值走：数值是主角，旁边没单位会悬空；
          // 参考区间只留范围，窄屏才排得下（320dp 也够）
          value: v.toFixed(it.dp) + (it.unit ? ' ' + it.unit : ''),
          ref: refText(it),
          flag: judge(it, v),
          delta: shown === 0 ? '' : (shown > 0 ? '↑' : '↓') + Math.abs(shown).toFixed(it.dp),
        }
      })
    return { g: grp.g, lk: grp.lk, rows }
  }).filter(g => g.rows.length > 0)
})

const labDetailCount = computed(() =>
  labDetailGroups.value.reduce((n, g) => n + g.rows.length, 0)
)

async function deleteLabFromDetail() {
  const pn = labDetail.value
  if (!pn) return
  const ok = await dlg.value?.ask({ title: t('lab.deleteTitle'), content: t('lab.deleteBody') })
  if (!ok) return
  removeLabPanel(pn.id)
  labRev.value++
  labDetail.value = null
  uni.showToast({ title: t('lab.saved'), icon: 'none' })
}

/* ===== 就诊记录 ===== */
const visitClinic = ref('')
const visitDoctor = ref('')
const visitPhone = ref('')
const visitNote = ref('')
/** 复查日期（YYYY-MM-DD），空表示医生没说复查 */
const visitRecheck = ref('')

function pickRecheck() {
  // 用 uni 自带的日期选择器，不引第三方
  const cur = visitRecheck.value || ymd(new Date(Date.now() + 14 * 86400000))
  uni.showActionSheet({
    itemList: [t('health.recheckTwoWeeks'), t('health.recheckOneMonth'), t('health.recheckCustom'), t('health.recheckClear')],
    success: (r) => {
      if (r.tapIndex === 0) visitRecheck.value = ymd(new Date(Date.now() + 14 * 86400000))
      else if (r.tapIndex === 1) visitRecheck.value = ymd(new Date(Date.now() + 30 * 86400000))
      else if (r.tapIndex === 2) {
        // uni 没有内置日期弹窗（H5 是 <input type=date>），用 prompt 兜底不如给选择器
        const picker = (document as any)?.createElement?.('input')
        if (picker) {
          picker.type = 'date'
          picker.value = cur
          picker.onchange = () => { if (picker.value) visitRecheck.value = picker.value }
          picker.click()
        }
      } else {
        visitRecheck.value = ''
      }
    }
  })
}

function ymd(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate())
}
/** 编辑条上只说「12/11」就够了：年份在这一屏没有意义 */
function dayLabelOf(ts: number): string {
  const d = new Date(ts)
  return (d.getMonth() + 1) + '/' + d.getDate()
}

/**
 * 防重复录入：同一个 payload 在 800ms 内只落一条。
 *
 * 实测出现过同一分钟两条完全一样的「喂了药·钙片」——低摩擦记录页的按钮
 * 都是大块热区，手指抖一下就会连写两条。这类脏数据不会报错，但会污染
 * 时间线、日历计数、趋势和导出的 CSV，事后也没法分辨哪条是真的。
 *
 * 只挡"完全相同的 payload + 极短间隔"，同一分钟内记两次不同的事不受影响。
 */
const DUP_GUARD_MS = 800
/** 按 payload 签名分别记时：一次点击要写「体征 + 体重」两条时，
    两条各自判重，不会互相把对方当成"上一条"而漏掉防连点 */
const lastWrites = new Map<string, number>()

function addEventOnce(payload: Parameters<typeof addEvent>[0]) {
  const sig = JSON.stringify(payload)
  const now = Date.now()
  const at = lastWrites.get(sig) || 0
  if (now - at < DUP_GUARD_MS) return null
  lastWrites.set(sig, now)
  return addEvent(payload)
}

async function saveVisit() {
  const clinic = visitClinic.value.trim()
  if (!clinic) {
    uni.showToast({ title: say('health.visitNeedClinic'), icon: 'none' })
    return
  }
  const phone = visitPhone.value.trim()
  if (phone && !looksLikePhone(phone)) {
    uni.showToast({ title: say('health.visitPhoneBad'), icon: 'none' })
    return
  }

  // 复查日期解析成"当天 09:00"：早上提醒最合适，晚上提醒人已经在床上
  let recheckAt: number | undefined
  if (visitRecheck.value) {
    const ts = new Date(visitRecheck.value + 'T09:00:00').getTime()
    if (!isNaN(ts) && ts > Date.now()) recheckAt = ts
  }

  const ev = addEventOnce({
    kind: 'vet',
    clinic,
    doctor: visitDoctor.value.trim() || undefined,
    phone: phone || undefined,
    note: visitNote.value.trim() || undefined,
    recheckAt
  })
  // 连点被挡下：第一条已经写进去了，这里直接收手，否则 ev.id 会空指针
  if (!ev) return

  // 闭环保卫：记了就诊就是「体检过了」，下一次体检要往后排一个周期
  try { syncCheckupFor(activePetId() || 'legacy') } catch { /* 忽略 */ }

  // 建提醒：医生说了复查，出了诊室就忘——必须落到系统提醒里，不能只存个字段。
  // 医嘱里可能已经有同一天的「复查」条目并建过提醒了：那种情况直接挂到那条上，
  // 不然同一天两条提醒，到点响两次，删一条另一条还在响。
  if (recheckAt) {
    try {
      const dup = findRecheckSameDay(recheckAt)
      if (dup) {
        updateEvent(ev.id, { recheckReminderId: dup.id })
      } else {
        const rid = await createRecheckReminder(clinic, recheckAt)
        if (rid) updateEvent(ev.id, { recheckReminderId: rid })
      }
    } catch { /* 提醒建失败不影响就诊记录本身 */ }
  }

  visitClinic.value = ''
  visitDoctor.value = ''
  visitPhone.value = ''
  visitNote.value = ''
  visitRecheck.value = ''
  reload()
  uni.showToast({
    title: recheckAt ? say('health.visitSavedRecheck') : say('health.visitSaved'),
    icon: 'none'
  })
}

/** 建一条复查提醒并挂到系统闹钟上 */
async function createRecheckReminder(clinic: string, at: number): Promise<string> {
  const { loadReminders, saveReminders, scheduleReminder } = await import('../../services/reminder-scheduler')
  const dateStr = ymd(new Date(at))
  const r = {
    id: 'r_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
    title: petName.value + ' 复查',
    originalText: t('health.recheckReminderBody', [clinic, dateStr]),
    timeText: dateStr,
    remindAt: at,
    createdAt: Date.now(),
    status: 'pending' as const,
    repeat: 'none' as const,
    category: 'visit' as const,
    important: true,
    source: 'manual' as const,
    petId: activePetId() || 'legacy'
  }
  const notifyId = await scheduleReminder(r as any)
  saveReminders([...loadReminders(), { ...r, notifyId } as any])
  return r.id
}

/* ===== 体征录入 ===== */
const vitalTemp = ref('')
const vitalResp = ref('')

function saveVital() {
  const temp = vitalTemp.value ? parseFloat(vitalTemp.value) : undefined
  const resp = vitalResp.value ? parseInt(vitalResp.value, 10) : undefined
  if (temp === undefined && resp === undefined) {
    uni.showToast({ title: say('health.vitalEmpty'), icon: 'none' })
    return
  }
  // 范围宽松校验：明显填错的拦下来（35 以下或 43 以上不是猫的体温）
  if (temp !== undefined && (temp < 34 || temp > 43)) {
    uni.showToast({ title: say('health.vitalBad'), icon: 'none' })
    return
  }
  if (resp !== undefined && (resp < 5 || resp > 120)) {
    uni.showToast({ title: say('health.vitalBad'), icon: 'none' })
    return
  }
  addEventOnce({ kind: 'vital', temperature: temp, respRate: resp })
  vitalTemp.value = ''
  vitalResp.value = ''
  reload()
  uni.showToast({ title: say('health.vitalSaved'), icon: 'none' })
}

/* ===== 快速重复上次 ===== */
const lastSymptom = computed(() => events.value.find(e => e.kind === 'symptom') || null)
const lastSymptomText = computed(() => {
  const e = lastSymptom.value
  if (!e) return ''
  const s = SYMPTOMS.find(x => x.kind === e.symptom)
  let txt = s ? t(s.labelKey) : ''
  if (typeof e.stoolScore === 'number') txt += ' ' + e.stoolScore + '/7'
  if (e.severity) txt += ' · ' + t('health.sev' + e.severity)
  return txt
})

/** 把上一条症状的字段填回表单，用户只改变化的部分 */
function repeatLast() {
  const e = lastSymptom.value
  if (!e) return
  editingId.value = ''          // 是新增，不是改旧的那条
  picked.value = e.symptom || null
  stoolScore.value = e.stoolScore || null
  stoolColor.value = e.stoolColor || null
  severity.value = (e.severity || 2) as 1 | 2 | 3
  count.value = e.count || 1
  note.value = ''
  photoId.value = ''
}

/* ===== 打卡日历（最近 28 天） ===== */
/** 周一为一周之始（中文日历习惯，也是绝大多数健康 App 的做法） */
const WEEK_LABELS = ['一', '二', '三', '四', '五', '六', '日']

/* ===== 整月日历 =====
   默认显示当月，可以用 ‹ › 往前翻。不去"最近 N 周"那种滚动窗口：
   日历的形状应该是固定的月历——能标年月、能翻、每月 1 号落在自己那一天的格子里。 */
const calMonth = ref((() => {
  const n = new Date()
  return new Date(n.getFullYear(), n.getMonth(), 1).getTime()
})())
const calYear = computed(() => new Date(calMonth.value).getFullYear())
const calMonthNo = computed(() => new Date(calMonth.value).getMonth() + 1)

function shiftMonth(step: number) {
  const d = new Date(calMonth.value)
  calMonth.value = new Date(d.getFullYear(), d.getMonth() + step, 1).getTime()
}

/** 一格里要用的字段：空格（月初对齐）没有 label */
type CalCell = {
  key: string; label: string; count: number
  today: boolean; future: boolean; pad: boolean
}

const calendarDays = computed<CalCell[]>(() => {
  const counts = new Map<string, number>()
  for (const e of events.value) {
    const k = dayKey(e.at)
    counts.set(k, (counts.get(k) || 0) + 1)
  }
  const now = new Date()
  now.setHours(0, 0, 0, 0)
  const todayKey = dayKey(now.getTime())

  const base = new Date(calMonth.value)
  const y = base.getFullYear()
  const m = base.getMonth()
  const first = new Date(y, m, 1)
  // 周一起排：getDay() 里周日是 0，减一天再取模就变成 0=周一
  const lead = (first.getDay() + 6) % 7
  // 第 0 天 = 上个月最后一天 → 直接得到本月天数（大小月、闰年都交给 Date）
  const total = new Date(y, m + 1, 0).getDate()

  const out: CalCell[] = []
  for (let i = 0; i < lead; i++) {
    out.push({ key: 'pad-' + i, label: '', count: 0, today: false, future: false, pad: true })
  }
  for (let day = 1; day <= total; day++) {
    const d = new Date(y, m, day)
    const k = dayKey(d.getTime())
    out.push({
      key: k,
      label: String(day),
      count: counts.get(k) || 0,
      today: k === todayKey,
      future: d.getTime() > now.getTime(),
      pad: false
    })
  }
  return out
})

/**
 * 滚到某一天的记录。
 *
 * 为什么不用 scroll-into-view：实测设了值也不动（id 明明存在）。
 * 也不写死 `.uni-scroll-view`：uni 的 scroll-view 有三层同名 div，
 * 第一层不一定是真正滚动的那个（实测设 scrollTop 没反应）。
 * 从目标元素往上找第一个"能滚且真的滚得动"的祖先，最稳。
 */
function findScrollParent(el: HTMLElement): HTMLElement | null {
  let p = el.parentElement
  while (p) {
    const s = getComputedStyle(p)
    if ((s.overflowY === 'auto' || s.overflowY === 'scroll') && p.scrollHeight > p.clientHeight + 4) return p
    p = p.parentElement
  }
  return null
}

function scrollToDay(key: string) {
  // 那天可能是收起的：先展开再滚，否则滚过去只看到一个折叠头
  openDay(key)
  try {
    const el = document.getElementById('day-' + key)
    if (el) {
      const sv = findScrollParent(el as HTMLElement)
      if (sv) {
        const top = el.getBoundingClientRect().top - sv.getBoundingClientRect().top + sv.scrollTop - 24
        // 直接赋值而不是 scrollTo({behavior:'smooth'})：后者在这套 WebView 上实测不动
        sv.scrollTop = Math.max(0, top)
        return
      }
    }
  } catch { /* 落到下面的兜底 */ }
  scrollTo.value = 'day-' + key
  setTimeout(() => { scrollTo.value = '' }, 600)
}

/** 点日历某天 → 滚到那天的记录；没记录就不动（别让点击看着像坏了） */
function jumpToDay(d: { key: string; count: number; pad?: boolean }) {
  if (d.pad || !d.count) return
  scrollToDay(d.key)
}

/**
 * 当前显示这个月里点亮的天数。
 * 只数本月——统计全历史会出现"记录了 20 天"但日历只亮 5 格，数字和格子对不上。
 */
const recordDays = computed(() => calendarDays.value.filter(d => d.count > 0).length)

/* ===== 筛选 ===== */
type FilterKey = 'all' | '7d' | '30d' | 'symptom'
const activeFilter = ref<FilterKey>('all')
const filters: { key: FilterKey; labelKey: string }[] = [
  { key: 'all', labelKey: 'health.fAll' },
  { key: '7d', labelKey: 'health.f7d' },
  { key: '30d', labelKey: 'health.f30d' },
  { key: 'symptom', labelKey: 'health.fSymptom' }
]

/** 筛选后的事件 */
const filteredEvents = computed(() => {
  const now = Date.now()
  const all = events.value
  if (activeFilter.value === '7d') return all.filter(e => now - e.at <= 7 * 86400000)
  if (activeFilter.value === '30d') return all.filter(e => now - e.at <= 30 * 86400000)
  if (activeFilter.value === 'symptom') return all.filter(e => e.kind === 'symptom')
  return all
})

/** 摘要数据（趋势图和危险信号都用它） */
const summary = computed(() => buildSummary(events.value))

const hasTrend = computed(() =>
  summary.value.temps.length >= 2 ||
  summary.value.weights.length >= 2 ||
  summary.value.stoolTrend.length >= 2 ||
  summary.value.appetiteTrend.length >= 2 ||
  summary.value.energyTrend.length >= 2
)

const appetiteLabel = computed(() => {
  const t2 = summary.value.appetiteTrend
  if (!t2.length) return ''
  const v = t2[t2.length - 1].v
  return t(v === 0 ? 'health.d.no' : v === 1 ? 'health.d.half' : 'health.d.ok')
})
const energyLabel = computed(() => {
  const t2 = summary.value.energyTrend
  if (!t2.length) return ''
  const v = t2[t2.length - 1].v
  return t(v === 0 ? 'health.d.low' : v === 1 ? 'health.d.mid' : 'health.d.good')
})

/** 按天聚合（新→旧），跟随筛选 */
const groups = computed(() => {
  const map = new Map<string, HealthEvent[]>()
  for (const e of filteredEvents.value) {
    const k = dayKey(e.at)
    if (!map.has(k)) map.set(k, [])
    map.get(k)!.push(e)
  }
  return [...map.entries()].map(([day, items]) => ({
    day,
    dayLabel: dayLabel(day),
    items: items.sort((a, b) => b.at - a.at)
  }))
})

/* ===== 时间线：按天折叠 + 同日同药聚合 =====
   两个问题叠在一起：
     ① 时间线全量渲染无上限，19 条 = 1.6 屏，且「越记越难用」；
     ② 一天 6 条「喂了药·钙片」把软便、毛球这些真信号挤出首屏。

   折叠用「按天」，不用「最近 N 条」：日期头还在，用户知道数据在、只是收着。
   如果用"最近 N 条"，用户会以为更早的记录丢了——那比长列表更糟。 */
const dayOpen = ref<Record<string, boolean>>({})

/** 默认展开哪一天：有今天就是今天，没有就是最近一天（首屏必须有内容） */
const defaultDay = computed(() => {
  const g = groups.value
  if (!g.length) return ''
  const today = dayKey(Date.now())
  return g.some(x => x.day === today) ? today : g[0].day
})

/** 没手动点过的天走默认，点过的听用户的 */
function isDayOpen(day: string): boolean {
  const v = dayOpen.value[day]
  return v == null ? day === defaultDay.value : v
}

function toggleDay(day: string) {
  dayOpen.value = { ...dayOpen.value, [day]: !isDayOpen(day) }
}

/** 从日历跳过来时把那天展开，否则滚过去只看到一个收起的头 */
function openDay(day: string) {
  if (!isDayOpen(day)) dayOpen.value = { ...dayOpen.value, [day]: true }
}

type TlRow =
  | { kind: 'one'; key: string; e: HealthEvent }
  | { kind: 'sub'; key: string; e: HealthEvent }
  | { kind: 'agg'; key: string; e: HealthEvent; sig: string; items: HealthEvent[] }

/** 只聚合用药打卡，且要同名（钙片和益生菌不能并成一条）。
 *  症状不聚合：呕吐 4 次本身就是临床信息，压成 ×4 会让人看不出频率分布。 */
const AGG_MIN = 3
const expandedAgg = ref<Record<string, boolean>>({})

function aggSig(e: HealthEvent): string {
  if (e.kind !== 'med') return ''
  return 'med|' + (e.note || '').trim()
}

function aggTitle(e: HealthEvent): string {
  const n = (e.note || '').trim()
  return t('health.ev.med') + (n ? ' · ' + n : '')
}

/** 聚合行的时间：给跨度（16:44–16:55），单点同分钟就只给一个 */
function aggRange(items: HealthEvent[]): string {
  const newest = items[0]
  const oldest = items[items.length - 1]
  const a = hhmm(oldest.at)
  const b = hhmm(newest.at)
  return a === b ? a : a + '–' + b
}

function toggleAgg(sig: string) {
  expandedAgg.value = { ...expandedAgg.value, [sig]: !expandedAgg.value[sig] }
}

/**
 * 一天的渲染行：单条原样，重复的用药先出聚合行。
 * 聚合行位置取该组最新一条的位置，时间序不乱。
 */
function rowsOfDay(items: HealthEvent[]): TlRow[] {
  const counts = new Map<string, number>()
  for (const e of items) {
    const s = aggSig(e)
    if (s) counts.set(s, (counts.get(s) || 0) + 1)
  }
  const out: TlRow[] = []
  const emitted = new Set<string>()
  for (const e of items) {
    const s = aggSig(e)
    if (!s || (counts.get(s) || 0) < AGG_MIN) {
      out.push({ kind: 'one', key: e.id, e })
      continue
    }
    if (emitted.has(s)) continue
    emitted.add(s)
    const group = items.filter(x => aggSig(x) === s)
    out.push({ kind: 'agg', key: 'agg-' + s, e: group[0], sig: s, items: group })
    // 展开后把明细插在聚合行下面：用户点开是想看"具体几次、各几点"
    if (expandedAgg.value[s]) {
      for (const x of group) out.push({ kind: 'sub', key: x.id, e: x })
    }
  }
  return out
}

/** 按天预计算：模板里每个 v-for 都调函数的话，任何一次重渲染都要把所有天重算一遍 */
const tlRowsByDay = computed(() => {
  const m = new Map<string, TlRow[]>()
  for (const g of groups.value) m.set(g.day, rowsOfDay(g.items))
  return m
})

function dayKey(ts: number): string {
  const d = new Date(ts)
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
}
function dayLabel(k: string): string {
  const today = dayKey(Date.now())
  const yest = dayKey(Date.now() - 86400000)
  if (k === today) return t('health.today')
  if (k === yest) return t('health.yesterday')
  return k.slice(5).replace('-', '/')
}
function hhmm(ts: number): string {
  const d = new Date(ts)
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0')
}

/**
 * 时间线的第二行细节：日常检查原来只显示"日常检查"四个字，
 * 用户看不出当时记的是"食欲正常/饮水偏多"。这里把具体项拼出来。
 */
function eventDetail(e: HealthEvent): string {
  // 就诊：把复查日和电话带上，时间线一眼能看见"下次什么时候去、怎么联系"
  if (e.kind === 'vet') {
    const parts: string[] = []
    if (e.recheckAt) parts.push(t('health.recheckShort', [ymd(new Date(e.recheckAt))]))
    if (e.phone) parts.push(prettyPhone(e.phone))
    return parts.join(' · ')
  }
  if (e.kind !== 'daily') return ''
  const parts: string[] = []
  const pick = (v: number | undefined, keys: string[]) => v === undefined ? '' : t(keys[v] || keys[0])
  const ap = pick(e.appetite, ['health.d.no', 'health.d.half', 'health.d.ok'])
  const wt = pick(e.water, ['health.d.less', 'health.d.ok', 'health.d.more'])
  const lt = pick(e.litter, ['health.d.none', 'health.d.ok', 'health.d.less', 'health.d.loose'])
  const en = pick(e.energy, ['health.d.low', 'health.d.mid', 'health.d.good'])
  if (ap) parts.push(t('health.d.appetite') + ' ' + ap)
  if (wt) parts.push(t('health.d.water') + ' ' + wt)
  if (lt) parts.push(t('health.d.litter') + ' ' + lt)
  if (en) parts.push(t('health.d.energy') + ' ' + en)
  return parts.join(' · ')
}

/** 缩略图缓存：同一张图不重复解析 */
const thumbCache = ref<Record<string, string>>({})
function thumbOf(photoId: string): string {
  if (thumbCache.value[photoId] !== undefined) return thumbCache.value[photoId]
  // 先占位，异步解析后回填
  thumbCache.value = { ...thumbCache.value, [photoId]: '' }
  void resolveThumbById(photoId).then(url => {
    if (url) thumbCache.value = { ...thumbCache.value, [photoId]: url }
  })
  return ''
}

async function resolveThumbById(id: string): Promise<string> {
  try {
    const m = listMoments(true).find(x => x.id === id)
    if (!m) return ''
    return await resolveThumb(m)
  } catch { return '' }
}

async function openPhoto(photoId: string) {
  try {
    const m = listMoments(true).find(x => x.id === photoId)
    if (!m) return
    const url = await resolveFull(m)
    if (url) uni.previewImage({ urls: [url], current: 0 })
  } catch { /* 忽略 */ }
}

function eventTitle(e: HealthEvent): string {
  if (e.kind === 'daily') return t('health.ev.daily')
  if (e.kind === 'med') return t('health.ev.med')
  if (e.kind === 'weight') return t('health.ev.weight') + ' ' + (e.weightKg || '') + 'kg'
  if (e.kind === 'vital') {
    const parts: string[] = []
    if (typeof e.temperature === 'number') parts.push(e.temperature + '℃')
    if (typeof e.respRate === 'number') parts.push(e.respRate + t('health.vRespUnit'))
    return t('health.ev.vital') + ' ' + parts.join(' · ')
  }
  if (e.kind === 'vet') {
    let s = t('health.ev.vet') + (e.clinic ? ' · ' + e.clinic : '')
    if (e.doctor) s += ' · ' + e.doctor
    return s
  }
  if (e.kind === 'note') {
    // 纯照片：标题用标签（"便便"），比"照片"两个字有用得多
    if (!e.note && e.photoTag) {
      const tag = PHOTO_TAGS.find(x => x.tag === e.photoTag)
      return t('health.ev.photo') + ' · ' + (tag ? t(tag.labelKey) : '')
    }
    return t('health.ev.note')
  }
  const s = SYMPTOMS.find(x => x.kind === e.symptom)
  let base = s ? t(s.labelKey) : t('health.ev.symptom')
  if (typeof e.stoolScore === 'number') base += ' · ' + e.stoolScore + '/7'
  if (e.severity) base += ' · ' + t('health.sev' + e.severity)
  if ((e.count || 1) > 1) base += ' ×' + e.count
  return base
}

function reload() {
  petName.value = readPetName()
  // 医嘱是 localStorage 数据，不响应式：重新读一遍观察进度
  rxRev.value++
  // 上方的危险信号横幅、今日速览随时会变高变矮，分段条的吸顶位置要跟着重量一次
  events.value = listEvents(activePetId() || 'legacy')
  /* 医嘱里有在吃的药时，喂药区默认打开。
     不打开的话，药名确实列好了、也同步过来了，但用户只看到一行折叠头，
     会以为"还是没同步"。只自动开一次，用户自己收起后就不再弹。 */
  if (!medAutoOpened && medRxRows.value.length) {
    subFold.med = true
    medAutoOpened = true
  }
  // 体检数值的 computed 只挂在 labRev 上：切猫回到本页时 activePetId 变了，
  // 不在这里 +1 的话，历次体检和「需要注意的指标」还是上一只猫的
  labRev.value++
  // 折叠默认值是按"这只猫最近记过什么"算出来的。解锁一次让它在切猫/重进时重算，
  // 否则猫 B 会沿用猫 A 的展开状态（用户手动开关过的偏好存在 FOLD_KEY 里，不会丢）
  foldsInited = false
  // 折叠组的默认值要等 events 就位才能判断（最近记过药/看过医生吗）
  initFolds()
  // 日常检查：找"当前在写的那一天"最后一条 daily（补记时就是昨天）
  const today = dayKey(dailyTargetTs())
  const d = events.value.find(e => e.kind === 'daily' && dayKey(e.at) === today)
  if (d) {
    todayDaily.value = {
      appetite: d.appetite, water: d.water, litter: d.litter, energy: d.energy
    }
    todayDailyTouched.value = true
  } else {
    todayDaily.value = {}
    todayDailyTouched.value = false
  }
  // 危险信号横幅 / 今日速览会随时变高变矮，把分段条往下推 → 阈值必须重量
  nextTick(() => measureSeg())
  // 从日程「记录」列表点某条进来：events 现在已就位，直接铺那条详情并切到对应段。
  // 消费一次就清掉，避免下次 reload（切猫/重进）又把它弹出来。
  if (pendingOpenEventId.value) {
    const id = pendingOpenEventId.value
    pendingOpenEventId.value = ''
    const target = events.value.find(e => e.id === id)
    if (target) editEvent(target)
  }
}

onShow(() => {
  // 导航栏标题来自 pages.json 静态配置，切语言后要按当前语言重设一遍
  applyChrome()
  // 重进页面（尤其是切过猫）就退出"改某条旧记录"的状态，别把 A 猫的值写到 B 猫
  dailyEditing.value = null
  reload()
})

/* ===== 日常检查补记昨天 =====
   日常检查是"当天覆盖"的语义：一天一条状态。所以补记不是补时刻，是补**哪一天**。
   做了最常用的那一档：补昨天（一键切过去，卡片上明说"正在补记 11/10"）。
   没做成"任意日期"：日常检查是十秒快照，隔三天的回忆本来也不可信。 */
const dailyBackfill = ref(false)

/** 当前在写的这一天（0 点时间戳）：补记时是昨天，否则是今天 */
function dailyTargetTs(): number {
  const d = new Date()
  if (dailyBackfill.value) d.setDate(d.getDate() - 1)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/** 落到事件上的时刻：用当前的时分，让它在时间线里位置自然 */
function dailyStamp(): number {
  const t = new Date(dailyTargetTs())
  const n = new Date()
  t.setHours(n.getHours(), n.getMinutes(), 0, 0)
  return t.getTime()
}

const dailyTargetLabel = computed(() => {
  const d = new Date(dailyTargetTs())
  return `${d.getMonth() + 1}/${d.getDate()}`
})

/** 切进/切出补记：把目标那一天已有的取值读出来铺在卡片上 */
function toggleDailyBackfill() {
  dailyBackfill.value = !dailyBackfill.value
  const key = dayKey(dailyTargetTs())
  const ev = events.value.find(e => e.kind === 'daily' && dayKey(e.at) === key)
  todayDaily.value = ev
    ? { appetite: ev.appetite, water: ev.water, litter: ev.litter, energy: ev.energy }
    : {}
  todayDailyTouched.value = !!ev
}

function pickDaily(key: DailyKey, v: number) {
  todayDaily.value = { ...todayDaily.value, [key]: v }
  todayDailyTouched.value = true
  /* 改的是时间线上那条旧记录：原地 updateEvent 保留 at / note，
     不能走下面"删旧建新"那一路 —— 那会把日期挪到今天、把备注冲掉。 */
  if (dailyEditing.value) {
    const vals = { ...todayDaily.value }
    updateEvent(dailyEditing.value.id, vals)
    reload()
    todayDaily.value = vals
    todayDailyTouched.value = true
    return
  }
  // 每次点都写一条新的 daily 事件（覆盖式更新当天最后一条，避免刷屏）
  const today = dayKey(dailyTargetTs())
  const last = events.value.find(e => e.kind === 'daily' && dayKey(e.at) === today)
  const payload = {
    kind: 'daily' as const,
    appetite: todayDaily.value.appetite as any,
    water: todayDaily.value.water as any,
    litter: todayDaily.value.litter as any,
    energy: todayDaily.value.energy as any,
    at: dailyStamp()
  }
  if (last) {
    // 原地更新：删旧加新，保证时间是最新的
    removeEvent(last.id)
  }
  addEvent(payload)
  reload()
}

/**
 * 症状芯片：文案承诺「点一下，立刻记下」，原来只选中不落库，
 * 用户必须滚到卡片下面再按一次「记下」（真机实测 major）。
 *
 * 现在点芯片立刻按默认值（中度 / 1 次）写一条并挂 5 秒撤销条；
 * 卡片仍会展开，想补严重度/次数/备注/照片就改完点「保存修改」，
 * 改的是刚写的同一条，不会重复记。
 * 从时间线点进来编辑旧记录时保持原语义：只切类型，点保存才更新。
 */
function pickSymptom(k: SymptomKind) {
  if (k !== 'diarrhea') { stoolScore.value = null; stoolColor.value = null }

  // 编辑既有记录（非芯片刚写的）：只切类型，点保存才更新
  if (editingId.value && !quickSavedId.value) {
    picked.value = picked.value === k ? null : k
    return
  }

  // 再点同一颗：收起详情卡（记录已经存好，不撤销，撤销走底部条）
  if (picked.value === k && quickSavedId.value) {
    picked.value = null
    quickSavedId.value = ''
    editingId.value = ''
    return
  }

  picked.value = k
  severity.value = 2
  count.value = 1
  note.value = ''
  photoId.value = ''
  const ev = addEventOnce({
    kind: 'symptom',
    symptom: k,
    severity: severity.value,
    count: count.value,
    at: symAtResolved()
  })
  if (ev) {
    quickSavedId.value = ev.id
    editingId.value = ev.id
    const meta = SYMPTOMS.find(x => x.kind === k)
    armUndo(ev.id, meta ? t(meta.labelKey) : '')
    resetSymAt()
    showWikiHint(k)
  }
  reload()
}

/** 照片标签：兽医看图第一句一定问"这是什么"，光有图没法用 */
const PHOTO_TAGS: { tag: PhotoTag; labelKey: string }[] = [
  { tag: 'look', labelKey: 'health.tag.look' },
  { tag: 'stool', labelKey: 'health.tag.stool' },
  { tag: 'vomit', labelKey: 'health.tag.vomit' },
  { tag: 'wound', labelKey: 'health.tag.wound' },
  { tag: 'other', labelKey: 'health.tag.other' }
]

/**
 * 快速拍照：拍/选一张，先问"这是什么"，再存。
 *
 * 为什么不拍完直接存：原来那样存下来只有一张图，时间线上是"照片"两个字，
 * 一周后连自己都想不起拍的是便便还是吐的。标签是一秒钟的事，
 * 却决定了这张图对医生有没有用。
 *
 * 也不再存成 kind='daily'：daily 是"当天覆盖"的语义，塞一条只有照片的
 * daily 会把用户刚点的食欲/精神覆盖掉（真 bug）。
 */
async function quickPhoto() {
  try {
    // 走原生相机，不是系统选图器：用户点的是"拍照"，弹选图界面会以为按钮坏了
    const path = await capturePhotoWithCamera(t('health.shotHintCam'))
    if (!path) return
    uni.showActionSheet({
      itemList: PHOTO_TAGS.map(x => t(x.labelKey)),
      success: async (r) => {
        const tag = PHOTO_TAGS[r.tapIndex]?.tag || 'other'
        try {
          const m = await addMoment(path, { source: 'health' })
          addEvent({ kind: 'note', photoId: m.id, photoTag: tag })
          reload()
          uni.showToast({ title: say('health.photoOk'), icon: 'none' })
        } catch {
          uni.showToast({ title: say('health.photoFail'), icon: 'none' })
        }
      }
    })
  } catch {
    uni.showToast({ title: say('health.photoFail'), icon: 'none' })
  }
}

/* ===== 自由备注：写一句 / 插张图 / 拍一张 ===== */
const noteText = ref('')
/** 对话页带过来的原句已填进「记一句」：顶部给一条提示，点「去看看」滚过去 */
const prefillTip = ref(false)
function jumpToNote() {
  prefillTip.value = false
  try {
    const el = document.querySelector('.note-card') as HTMLElement | null
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' })
  } catch { /* 忽略 */ }
}
const notePhotoId = ref('')
/** 缩略图地址（异步解析后回填）。不做成 computed 是因为解析要走 IndexedDB，是异步的 */
const notePhotoSrc = ref('')

async function noteAttach(from: 'camera' | 'album') {
  try {
    const path = from === 'camera'
      ? await capturePhotoWithCamera(t('health.shotHintCam'))
      : await pickPhoto('chooseImage', ['album'])
    if (!path) return
    const m = await addMoment(path, { source: 'health' })
    notePhotoId.value = m.id
    notePhotoSrc.value = await resolveThumb(m)
  } catch {
    uni.showToast({ title: say('health.photoFail'), icon: 'none' })
  }
}

async function previewNotePhoto() {
  try {
    const m = listMoments(true).find(x => x.id === notePhotoId.value)
    if (!m) return
    const url = await resolveFull(m)
    if (url) uni.previewImage({ urls: [url], current: 0 })
  } catch { /* 忽略 */ }
}

function saveNote() {
  const text = noteText.value.trim()
  if (!text && !notePhotoId.value) return
  addEventOnce({
    kind: 'note',
    note: text || undefined,
    photoId: notePhotoId.value || undefined,
    photoTag: notePhotoId.value ? 'other' : undefined
  })
  noteText.value = ''
  notePhotoId.value = ''
  notePhotoSrc.value = ''
  reload()
  uni.showToast({ title: say('health.noteSaved'), icon: 'none' })
}

/**
 * 症状记录里加照片。
 * 先问"拍一张还是从相册选"：这两个动作在用户心里是分开的，
 * 直接弹文件选择器会让人以为相机坏了（实测用户就是这么反馈的）。
 */
async function addPhoto() {
  uni.showActionSheet({
    itemList: [t('health.shotCamera'), t('health.shotAlbum')],
    success: async (r) => {
      try {
        const path = r.tapIndex === 0
          ? await capturePhotoWithCamera(t('health.shotHintCam'))
          : await pickPhoto('chooseImage', ['album'])
        if (!path) return
        const m = await addMoment(path, { source: 'health' })
        photoId.value = m.id
        uni.showToast({ title: say('health.photoOk'), icon: 'none' })
      } catch {
        uni.showToast({ title: say('health.photoFail'), icon: 'none' })
      }
    }
  })
}

/** 正在编辑的记录 id；有值就是"改"，没值就是"新增" */
const editingId = ref('')
/** 芯片「点一下立刻记下」刚写进去的那条 id；和从时间线进来的编辑区分开 */
const quickSavedId = ref('')

/**
 * 点时间线一条 → 把它的值填回表单，按钮变成"保存修改"。
 * 复用同一套表单而不是另做一个编辑页：字段完全一样，做两套只会不一致。
 */
/** 分段里的 scroll-view：先清空再设，同一个 id 连设两次不会滚第二次 */
function scrollToAnchor(id: string) {
  nextTick(() => {
    scrollTo.value = ''
    setTimeout(() => { scrollTo.value = id }, 80)
  })
}

function applyDailyFrom(e: HealthEvent) {
  todayDaily.value = {
    appetite: e.appetite, water: e.water, litter: e.litter, energy: e.energy
  }
  todayDailyTouched.value = true
}

/** 点时间线里的日常检查：把四项铺回「今天」段的按钮组，改的是那条记录本身 */
function editDaily(e: HealthEvent) {
  dailyBackfill.value = false
  dailyEditing.value = e
  applyDailyFrom(e)
  scrollToAnchor('daily-anchor')
}

function finishDailyEdit() {
  if (!dailyEditing.value) return
  dailyEditing.value = null
  reload()
  uni.showToast({ title: say('health.edited'), icon: 'none' })
}

function cancelDailyEdit() {
  dailyEditing.value = null
  reload()
}

/* 自定义长按（替代 @longpress）：这套 H5 里 uni 的 longpress 只看按住时长、不判滑动距离——
   时间线上从下往上滑一下（400ms）就会弹「删掉这条记录？」还会被误点删掉（复验 major）。
   这里必须手指基本不动（≤8px）按住 600ms；一滑动立刻取消；长按后补发的 tap 也挡掉。 */
let lpTimer: any = null
let lpX = 0
let lpY = 0
let lpSuppressTap = 0
function lpDown(ev: any, fn: () => void) {
  const t = (ev.touches && ev.touches[0]) || (ev.changedTouches && ev.changedTouches[0]) || {}
  lpX = t.clientX || 0
  lpY = t.clientY || 0
  if (lpTimer) { clearTimeout(lpTimer); lpTimer = null }
  lpTimer = setTimeout(() => {
    lpTimer = null
    lpSuppressTap = Date.now() + 800
    try { fn() } catch { /* 忽略 */ }
  }, 600)
}
function lpMove(ev: any) {
  if (!lpTimer) return
  const t = (ev.touches && ev.touches[0]) || {}
  if (Math.abs((t.clientX || 0) - lpX) > 8 || Math.abs((t.clientY || 0) - lpY) > 8) {
    clearTimeout(lpTimer)
    lpTimer = null
  }
}
function lpEnd() {
  if (lpTimer) { clearTimeout(lpTimer); lpTimer = null }
}
function tapEditEvent(e: HealthEvent) {
  if (Date.now() < lpSuppressTap) return
  editEvent(e)
}
function tapOpenLab(pn: any) {
  if (Date.now() < lpSuppressTap) return
  openLabPanel(pn)
}

function editEvent(e: HealthEvent) {
  /* 编辑表单都渲染在「今天」段。从「档案」段时间线点进来时原来不切段，
     页面上什么都没变 —— 用户以为"记录改不了"。先切过去再铺值。 */
  switchSeg('today')
  if (e.kind === 'daily') { editDaily(e); return }
  if (e.kind !== 'symptom') {
    // 体重/体征/用药/就诊字段简单，只允许改备注；弹窗挂在页面根，切段后也看得见
    void editNoteOnly(e)
    return
  }
  editingId.value = e.id
  quickSavedId.value = ''
  picked.value = e.symptom || null
  stoolScore.value = e.stoolScore || null
  stoolColor.value = e.stoolColor || null
  severity.value = (e.severity || 2) as 1 | 2 | 3
  count.value = e.count || 1
  note.value = e.note || ''
  photoId.value = e.photoId || ''
  scrollToAnchor('edit-anchor')
}

async function editNoteOnly(e: HealthEvent) {
  const v = await dlg.value?.prompt({
    en: t('eyebrow.note'),
    title: t('health.editNoteTitle'),
    value: e.note || '',
    placeholder: t('health.notePh'),
    maxlength: 60
  })
  if (v === null || v === undefined) return
  updateEvent(e.id, { note: String(v).trim() || undefined })
  reload()
  uni.showToast({ title: say('health.edited'), icon: 'none' })
}

function cancelEdit() {
  editingId.value = ''
  quickSavedId.value = ''
  picked.value = null
  stoolScore.value = null
  stoolColor.value = null
  severity.value = 2
  count.value = 1
  note.value = ''
  photoId.value = ''
}

/**
 * 撤销窗口。
 *
 * 为什么必须有：症状是「点一下→填→保存」的低摩擦流程，但保存后写进来的
 * 是一条会进趋势、会印进 PDF 的健康事件。点错了如果只能去时间线里慢慢删，
 * 大多数人会放任错数据留着——那比"多一步确认"糟得多。
 *
 * 5 秒：足够发现点错，又不会长期占着底部。
 */
const undoEvent = ref<{ id: string; label: string } | null>(null)
/* 93 号：记完观察后的软引导 —— 「百科：<现象> 分诊/词条 →」（不自动弹窗、不强推） */
type WikiHint = { id: string; cardId?: string; label: string }
const wikiHint = ref<WikiHint | null>(null)
const WIKI_HINT_MAP: Record<string, { id: string; cardId?: string }> = {
  vomit: { id: 'vomiting', cardId: 't_vomit' },
  diarrhea: { id: 'diarrhea', cardId: 't_bleed' },
  not_eating: { id: 'not_eating_danger', cardId: 't_noeat' },
  lethargy: { id: 'hiding', cardId: 't_lethargy' },
  urine: { id: 'urinary_obstruction', cardId: 't_urine' },
  scratch: { id: 'itchy_not_fleas' },
  hairball: { id: 'hairball' },
  sneeze: { id: 'uri_sneezing' }
}
function showWikiHint(k: string) {
  const m = WIKI_HINT_MAP[k]
  if (!m) { wikiHint.value = null; return }
  const meta = SYMPTOMS.find(x => x.kind === k)
  wikiHint.value = { id: m.id, cardId: m.cardId, label: meta ? t(meta.labelKey) : '' }
}
function openWikiHint() {
  const h = wikiHint.value
  if (!h) return
  const q = 'id=' + encodeURIComponent(h.id) + (h.cardId ? '&card=' + encodeURIComponent(h.cardId) : '') + '&from=health-log'
  uni.navigateTo({ url: '/pages/wiki/detail?' + q })
}

let undoTimer: ReturnType<typeof setTimeout> | null = null

function armUndo(id: string, label: string) {
  undoEvent.value = { id, label }
  if (undoTimer) clearTimeout(undoTimer)
  undoTimer = setTimeout(() => { undoEvent.value = null }, 5000)
}

function doUndo() {
  wikiHint.value = null
  const u = undoEvent.value
  if (!u) return
  if (undoTimer) { clearTimeout(undoTimer); undoTimer = null }
  try { removeEvent(u.id) } catch { /* 删失败也把条收掉，不留一个点了没反应的按钮 */ }
  undoEvent.value = null
  // 撤掉的正是展开着的这条（芯片即点即存）→ 把详情卡也一起收掉，别留个改不存在的表单
  if (editingId.value === u.id) { picked.value = null; editingId.value = ''; quickSavedId.value = '' }
  reload()
  uni.showToast({ title: t('health.undone'), icon: 'none' })
}

/* ===== 补记时间（症状 / 体征） =====
   原来所有 addEvent 都不传 at，等于 Date.now()——只能记"现在"。
   但主人常常是猫吐完几个小时才腾出手记，"昨晚 11 点吐了一次"表达不出来。

   两块表单各用一个 ref：症状区和「量一下」互不相干，
   共用一个时间会出现"给体温补记了昨天，回头记症状还停在昨天"。

   另外配一个"是否仍是现在"的布尔：光看时间戳不行——页面开着不动十分钟，
   Date.now() 那笔初始化值就"过期"了，标签会莫名从「现在」变成「今天 14:20」。 */
const symAt = ref(Date.now())
const vitalAt = ref(Date.now())
const symAtNow = ref(true)
const vitalAtNow = ref(true)

const AT_AHEAD_MS = 60 * 1000
const AT_BACK_MS = 30 * 86400000

/** 写入前的夹取：晚于 now+60s 自动夹回现在（系统时间被改过很常见），
    早于 30 天前夹到 30 天前——再早的记录会让 24h/2 天的危险信号口径混乱 */
function clampAt(ts: number): number {
  const now = Date.now()
  if (!isFinite(ts)) return now
  if (ts > now + AT_AHEAD_MS) return now
  const floor = now - AT_BACK_MS
  return ts < floor ? floor : ts
}

const pad2 = (n: number) => (n < 10 ? '0' : '') + n
const sameYmd = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()

/** 人类可读的短标签。绝不显示时间戳：14:30 谁都看得懂，1723456789000 谁都不看 */
function atText(ts: number): string {
  const now = new Date()
  const d = new Date(ts)
  if (sameYmd(d, now)) return t('health.atToday', [hhmm(ts)])
  if (sameYmd(d, new Date(now.getTime() - 86400000))) return t('health.atYesterday', [hhmm(ts)])
  // 更早的直接拼日期：M/D HH:mm，比"3 天前"具体
  return pad2(d.getMonth() + 1) + '/' + pad2(d.getDate()) + ' ' + hhmm(ts)
}

const symAtText = computed(() => (symAtNow.value ? t('health.atNow') : atText(symAt.value)))
const vitalAtText = computed(() => (vitalAtNow.value ? t('health.atNow') : atText(vitalAt.value)))

/** 落库用：还是"现在"就取按下保存这一刻，不用页面打开时那笔初始化值 */
function symAtResolved(): number { return symAtNow.value ? Date.now() : clampAt(symAt.value) }
function vitalAtResolved(): number { return vitalAtNow.value ? Date.now() : clampAt(vitalAt.value) }
function resetSymAt() { symAt.value = Date.now(); symAtNow.value = true }
function resetVitalAt() { vitalAt.value = Date.now(); vitalAtNow.value = true }

/** datetime-local 要的本地时区值（用 toISOString 会被改成 UTC，差 8 小时） */
function atLocalValue(ts: number): string {
  const d = new Date(ts)
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + 'T' + hhmm(ts)
}

/**
 * 选时间。列表里不放"取消"：ActionSheet 自带一条，放两条取消反而让人以为点错了。
 * 自定义用原生 input 兜底（同 pickRecheck）：uni 没有 datetime 选择器。
 */
/* 时间选择面板：**不再用系统 ActionSheet**。
   系统那套是白底直角的 Material 弹层，和米纸界面完全不搭（用户明确提过），
   而且在这套 WebView 里点选项会静默关闭、回调不触发。改成和导出去向同一套 .act-* 面板。 */
const atSheet = ref(false)
let atApply: ((v: number, isNow: boolean) => void) | null = null
let atCur = Date.now()

function pickAt(cur: number, apply: (v: number, isNow: boolean) => void) {
  atCur = cur
  atApply = apply
  atSheet.value = true
}

function chooseAt(kind: number) {
  atSheet.value = false
  const now = Date.now()
  const apply = atApply
  if (!apply) return
  if (kind === 0) apply(now, true)
  else if (kind === 1) apply(clampAt(now - 30 * 60000), false)
  else if (kind === 2) apply(clampAt(now - 3600000), false)
  else {
    // 自定义用原生 input 兜底：uni 没有 datetime 选择器
    const picker = (document as any)?.createElement?.('input')
    if (!picker) return
    picker.type = 'datetime-local'
    picker.value = atLocalValue(atCur)
    picker.onchange = () => {
      const ts = new Date(picker.value).getTime()
      if (!isNaN(ts)) apply(clampAt(ts), false)
    }
    picker.click()
  }
}

function pickSymAt() {
  pickAt(symAt.value, (v, isNow) => { symAt.value = v; symAtNow.value = isNow })
}
function pickVitalAt() {
  pickAt(vitalAt.value, (v, isNow) => { vitalAt.value = v; vitalAtNow.value = isNow })
}

function saveSymptom() {
  if (!picked.value) return
  const payload = {
    kind: 'symptom' as const,
    symptom: picked.value,
    stoolScore: picked.value === 'diarrhea' && stoolScore.value ? stoolScore.value : undefined,
    stoolColor: picked.value === 'diarrhea' && stoolColor.value ? stoolColor.value : undefined,
    severity: severity.value,
    count: count.value,
    note: note.value.trim() || undefined,
    photoId: photoId.value || undefined
  }
  if (editingId.value) {
    updateEvent(editingId.value, payload)
    uni.showToast({ title: say('health.edited'), icon: 'none' })
  } else {
    const ev = addEventOnce({ ...payload, at: symAtResolved() })
    // 被连点挡下就不挂撤销条：那条记录本来就没写进去
    if (ev) {
      // 不再弹 toast：撤销条本身就写着「已记下 X」，两个提示同时出现是噪音
      const meta = SYMPTOMS.find(x => x.kind === picked.value)
      armUndo(ev.id, meta ? t(meta.labelKey) : '')
      // 存完回到「现在」：否则下一笔会悄悄沿用上一次的补记时间
      resetSymAt()
      showWikiHint(picked.value)
    }
  }
  cancelEdit()
  reload()
}

const medName = ref('')

function saveMed() {
  // 自动关联最近一张医嘱卡片（如果有）：零交互成本，但摘要能对上"遵哪张单子"
  let rxId: string | undefined
  try {
    const rxs = listForCurrentPet()
    if (rxs.length) rxId = rxs[0].id
  } catch { /* 医嘱模块异常不影响喂药记录 */ }
  addEventOnce({
    kind: 'med',
    note: medName.value.trim() || undefined,
    rxId
  })
  medName.value = ''
  reload()
  uni.showToast({ title: say('health.medSaved'), icon: 'none' })
}

/** 页面内唯一的确认框实例（AppDialog），与全站风格统一 */
const dlg = ref<InstanceType<typeof AppDialog> | null>(null)

const weightInput = ref('')

function saveWeight() {
  const kg = parseFloat(weightInput.value)
  if (!kg || kg <= 0 || kg > 30) {
    uni.showToast({ title: say('health.weightBad'), icon: 'none' })
    return
  }
  addEventOnce({ kind: 'weight', weightKg: Math.round(kg * 10) / 10 })
  weightInput.value = ''
  reload()
  uni.showToast({ title: say('health.weightSaved'), icon: 'none' })
}

/**
 * 「量一下」的唯一保存入口：填了哪些就记哪些。
 *
 * 界面上合并成一个按钮，数据模型不合并——vital 和 weight 分开存是
 * 趋势（体温曲线 / 体重曲线）和报告（体征行 / 体重行）各自依赖的，
 * 所以"两类都填"就写两条事件，而不是塞进一条。
 *
 * saveVital / saveWeight 保留原样（可能还有别的入口在用），只是不再挂按钮。
 */
function saveVitals() {
  const temp = vitalTemp.value.trim() ? parseFloat(vitalTemp.value) : undefined
  const resp = vitalResp.value.trim() ? parseInt(vitalResp.value, 10) : undefined
  const kg = weightInput.value.trim() ? parseFloat(weightInput.value) : undefined

  const hasVital = temp !== undefined || resp !== undefined
  const hasWeight = kg !== undefined
  if (!hasVital && !hasWeight) {
    uni.showToast({ title: say('health.vitalEmpty'), icon: 'none' })
    return
  }
  // 范围校验沿用原口径：34–43 ℃ / 5–120 次/分；NaN 一并拦下（否则会写进一条 NaN 事件）
  if (temp !== undefined && (isNaN(temp) || temp < 34 || temp > 43)) {
    uni.showToast({ title: say('health.vitalBad'), icon: 'none' })
    return
  }
  if (resp !== undefined && (isNaN(resp) || resp < 5 || resp > 120)) {
    uni.showToast({ title: say('health.vitalBad'), icon: 'none' })
    return
  }
  if (kg !== undefined && (isNaN(kg) || kg <= 0 || kg > 30)) {
    uni.showToast({ title: say('health.weightBad'), icon: 'none' })
    return
  }

  // 两次写入各自过一遍防连点 guard：签名不同，互不影响。
  // 同一个补记时间带两条：量完体温顺手称重，本来就发生在同一时刻。
  const at = vitalAtResolved()
  if (hasVital) addEventOnce({ kind: 'vital', temperature: temp, respRate: resp, at })
  if (hasWeight) addEventOnce({ kind: 'weight', weightKg: Math.round(kg * 10) / 10, at })
  resetVitalAt()

  vitalTemp.value = ''
  vitalResp.value = ''
  weightInput.value = ''
  reload()
  uni.showToast({
    title: say(hasVital && hasWeight ? 'health.vSaveBoth' : hasVital ? 'health.vitalSaved' : 'health.weightSaved'),
    icon: 'none'
  })
}

async function askDelete(e: HealthEvent) {
  const ok = await dlg.value?.ask({
    en: t('eyebrow.delete'),
    title: t('health.delTitle'),
    content: t('health.delBody'),
    confirmText: t('health.delOk'),
    cancelText: t('common.cancel'),
    danger: true
  })
  if (ok) { removeEvent(e.id); reload() }
}

/* ===== 摘要 ===== */
const reportUrl = ref('')
/** 摘要对应的观察天数：分享文案要用（"最近 N 天"比"我的记录"具体得多） */
const reportDays = ref(1)

/** 把照片加载成 HTMLImageElement（canvas drawImage 必须等加载完） */
function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise(resolve => {
    try {
      const img = new Image()
      img.onload = () => resolve(img)
      img.onerror = () => resolve(null)
      img.src = url
    } catch { resolve(null) }
  })
}

/**
 * 组装摘要数据。抽出来是为了让「预览图」和「导出 PDF」用同一份内容——
 * 两处各拼一遍，早晚会不一致（改了一边忘了另一边）。
 */
async function buildReportInput() {
  const sum = buildSummary(events.value)
  reportDays.value = sum.days
  const dateStr = new Date().toLocaleDateString()

  // 取最近最多 2 张照片（便便/精神面貌），加载后嵌进摘要
  const photoIds = events.value
    .filter(e => e.photoId)
    .slice(0, 2)
    .map(e => e.photoId as string)
  const photos: HTMLImageElement[] = []
  for (const id of photoIds) {
    const url = await resolveThumbById(id) || ''
    if (!url) continue
    const img = await loadImage(url)
    if (img) photos.push(img)
  }

  /* ===== 一页纸新增：覆盖 / 体征 / 用药依从 / 疫苗驱虫 / 留白 =====
     原则：汇总必须带分母；用药只报事实（记录到几次），不出百分比。 */
  const mdShort = (ts: number) => {
    const d = new Date(ts)
    return (d.getMonth() + 1) + '/' + d.getDate()
  }
  let coverageLine = ''
  if (events.value.length) {
    const asc = [...events.value].sort((a, b) => a.at - b.at)
    const first = asc[0].at, last = asc[asc.length - 1].at
    const d0 = new Date(first); d0.setHours(0, 0, 0, 0)
    const d1 = new Date(last); d1.setHours(0, 0, 0, 0)
    const spanDays = Math.round((d1.getTime() - d0.getTime()) / 86400000) + 1
    const markedDays = new Set(asc.map(e => dayKey(e.at))).size
    coverageLine = t('healthReport.coverage', [mdShort(first), mdShort(last), spanDays, markedDays])
  }

  let vitalLine = ''
  {
    const v = events.value.filter(e => e.kind === 'vital').sort((a, b) => b.at - a.at)[0]
    if (v) {
      const bits: string[] = []
      if (typeof (v as any).temperature === 'number') bits.push(t('healthReport.vTemp', [(v as any).temperature]))
      if (typeof (v as any).respRate === 'number') bits.push(t('healthReport.vResp', [(v as any).respRate]))
      if (typeof (v as any).heartRate === 'number') bits.push(t('healthReport.vHeart', [(v as any).heartRate]))
      if (bits.length) vitalLine = bits.join(' · ') + t('healthReport.vAt', [mdShort(v.at)])
    }
  }

  const medSummaryLines: string[] = []
  {
    const m = medsForPdf()
    if (m) {
      for (const r of m.rows.slice(0, 3)) {
        medSummaryLines.push(
          r.drug + ' · ' + (r.freq || t('healthReport.freqEmpty')) + (r.days ? ' · ' + t('healthReport.daysN', [r.days]) : '') +
          (r.given > 0 ? ' · ' + t('healthReport.medGiven', [r.given]) : ' · ' + t('healthReport.medNotLogged'))
        )
      }
      medSummaryLines.push(t('healthReport.medNoRecordNotDose'))
    }
  }

  let vaccLine = ''
  {
    const v: any = vaccForPdf()
    if (v) {
      const bits: string[] = []
      for (const sh of (v.shots || [])) bits.push(t('healthReport.vaccShotLine', [sh.name, sh.lastText, sh.count]))
      for (const c of (v.care || [])) bits.push(t('healthReport.vaccCareLine', [c.name, c.lastText]))
      vaccLine = bits.slice(0, 3).join(' · ')
    }
  }

  /* 医嘱要求：医生说"观察10天"这类指示原来只躺在医嘱卡里，
     导给医生的病历反而看不到 —— 这里按当前猫把 watch 条目印出来。 */
  const orderLines: string[] = []
  {
    const pid = activePetId()
    for (const p of loadPrescriptions()) {
      if (p.petId !== pid) continue
      /* 按治疗分组：两张单各有一条"观察 N 天 + 复查"，逐条铺开时医生看到的是
         「观察A / 复查A / 观察B / 复查B」混排，对不上哪个复查配哪个观察。
         这里一张单拼成一行，前面点出是哪味药。 */
      const parts: string[] = []
      for (const it of p.items) {
        if (it.kind !== 'watch' || !it.confirmed || !it.days || it.days < 1) continue
        const from = new Date(it.watchFrom || p.createdAt)
        const to = new Date(from.getTime() + it.days * 86400000)
        const items = (it.watchItems && it.watchItems.length)
          ? it.watchItems.join('、')
          : ((it.text || '').trim() || t('remCat.watch'))
        parts.push(t('health.repOrdersLine', [items, it.days, mdShort(from.getTime()), mdShort(to.getTime())]))
      }
      /* 复查日单独扫：拆条后复查已是独立条目，观察条原文里不再有「复查」二字，
         早先按关键词判断的写法永远不成立。直接取这张单已确认的 recheck。 */
      for (const rc of p.items) {
        if (rc.kind === 'recheck' && rc.confirmed && rc.dueAt) {
          parts.push(t('health.repRecheckLine', [mdShort(rc.dueAt)]))
        }
      }
      if (parts.length) {
        const drug = p.items.find(i => i.kind === 'medicine' && i.confirmed)?.drug || rxTitle(p)
        orderLines.push(drug + ' · ' + parts.join('；'))
      }
    }
  }

  return {
    petName: petName.value,
    profileBrief: profileBriefOf(),
    complaint: sum.complaint,
    days: sum.days,
    coverageLine,
    vitalLine,
    medSummaryLines,
    vaccLine,
    orderLines,
    blankForDoctor: true,
    symptomLines: sum.symptomCounts.map(s => {
      const m = SYMPTOMS.find(x => x.kind === s.kind)
      return (m ? t(m.labelKey) : s.kind) + '  ' + s.count + ' ' + t('health.timesUnit')
    }),
    stoolLines: sum.stoolTrend.map(x => x.day.slice(5).replace('-', '/') + '   ' + x.score + '/7'),
    // 进食：优先用症状记录里的"不吃"，没有就用日常检查的食欲汇总
    appetiteLine: sum.noEatDays > 0
      ? t('health.repNoEat', [sum.noEatDays])
      : (sum.dailyStats.appetiteLowDays > 0
        ? t('health.repAppetiteLow', [sum.dailyStats.appetiteLowDays, sum.dailyStats.days])
        : t('health.repEatOk')),
    dailyLines: (() => {
      const s = sum.dailyStats
      const out: string[] = []
      if (s.waterMoreDays > 0) out.push(t('health.repWaterMore', [s.waterMoreDays, s.days]))
      if (s.waterLessDays > 0) out.push(t('health.repWaterLess', [s.waterLessDays, s.days]))
      if (s.litterBadDays > 0) out.push(t('health.repLitterBad', [s.litterBadDays, s.days]))
      if (s.energyLowDays > 0) out.push(t('health.repEnergyLow', [s.energyLowDays, s.days]))
      if (!out.length && s.days > 0) out.push(t('health.repDailyOk', [s.days]))
      return out
    })(),
    weightLines: sum.weights.map(w => w.day.slice(5).replace('-', '/') + '   ' + w.kg + ' kg'),
    medLine: sum.medCount > 0 ? t('health.repMed', [sum.medCount]) : '',
    // 就诊行要带复查日和电话：医生翻到这一块，最想确认的就是"下次什么时候来"
    visitLines: events.value
      .filter(e => e.kind === 'vet')
      .sort((a, b) => b.at - a.at)
      .map(e => {
        let s = ymd(new Date(e.at)).slice(5).replace('-', '/') + '   ' + (e.clinic || '')
        if (e.recheckAt) s += ' · ' + t('health.recheckShort', [ymd(new Date(e.recheckAt))])
        if (e.phone) s += ' · ' + prettyPhone(e.phone)
        return s
      }),
    dangerLines: sum.dangers.map(d => t('health.danger.' + d.code)),
    date: dateStr,
    disclaimer: t('health.repDisclaimer'),
    brand: t('health.repBrand'),
    photos
  }
}

async function openReport() {
  if (!events.value.length) {
    uni.showToast({ title: say('health.noData'), icon: 'none' })
    return
  }
  const dataURL = renderHealthReport(await buildReportInput())
  if (!dataURL) {
    uni.showToast({ title: say('health.repFail'), icon: 'none' })
    return
  }
  reportUrl.value = dataURL
}

function closeReport() { reportUrl.value = '' }

async function saveReport() {
  const ok = await saveHealthReport(reportUrl.value)
  if (ok) {
    uni.showToast({ title: say('health.repSaved'), icon: 'none' })
    closeReport()
  } else {
    uni.showToast({ title: say('health.repSaveFail'), icon: 'none' })
  }
}

/** 分享给医生：调系统分享面板，图里已带品牌落款 */
async function shareReport() {
  const ok = await shareHealthReport(
    reportUrl.value,
    t('health.shareTitle'),
    t('health.shareText', [petName.value, reportDays.value])
  )
  if (ok) {
    closeReport()
  } else {
    // 没有分享桥（H5 预览）→ 退到存相册，别让用户白点
    uni.showToast({ title: say('health.repSaveFail'), icon: 'none' })
  }
}

/* ===== 数据导出 / 清空 ===== */

/**
 * 网页版（或无原生 PDF 桥）没有 NativePdf.savePdf：buildPdf 会直接返回失败。
 * 点击时先明说「网页版无法生成 PDF」，不要让面板消失后只剩一句模糊的「导出失败」。
 */
/* 不能写 isH5()：Android App 壳跑的就是 H5 构建，isH5() 恒为 true，
   会把 App 内导出也拦成「网页版暂不支持」（第 5 轮 Android 复验 blocker）。
   只认原生 PDF 桥是否真的注入；浏览器里没有 NativePdf → 自然为 true。 */
const pdfUnsupported = !(() => {
  const b = (globalThis as any).NativePdf
  return !!(b && typeof b.savePdf === 'function')
})()
const pdfUnsupportedTip = 'health.pdfWebUnsupported'

/** CSV：给用户丢进 Excel 或发给医生存档，字段用英文表头避免编码问题 */
function exportCsv() {
  if (!events.value.length) { uni.showToast({ title: say('health.noData'), icon: 'none' }); return }
  const head = 'date,time,type,symptom,stool_score,stool_color,severity,count,temp,resp,weight,note'
  const rows = [...events.value].sort((a, b) => a.at - b.at).map(e => {
    const d = new Date(e.at)
    const date = dayKey(e.at)
    const time = hhmm(e.at)
    const esc = (s: any) => {
      const v = s === undefined || s === null ? '' : String(s)
      return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v
    }
    return [
      date, time, e.kind, e.symptom || '', e.stoolScore ?? '', e.stoolColor ?? '',
      e.severity ?? '', e.count ?? '', e.temperature ?? '', e.respRate ?? '',
      e.weightKg ?? '', esc(e.note || '')
    ].join(',')
  })
  const csv = head + '\n' + rows.join('\n')
  // 同一天只留一份：带日期不带时分，重复导出直接覆盖，别在文档目录里堆一串
  copyOrSave(csv, t('healthReport.filePrefix') + dayKey(Date.now()).replace(/-/g, '') + '.csv', 'health.csvCopied')
}

/** JSON：完整原始数据，换机或迁移用 */
/**
 * 导出 PDF：概览页 + 明细页（按天自动分页）+ 照片页。
 *
 * 为什么明细页不直接用 groups（时间线那个）：groups 受筛选影响，
 * 用户可能正筛着"只看症状"——导给医生的必须是全量，不能是当前视图。
 */
const pdfBusy = ref(false)

/**
 * 生成 PDF，不弹任何界面。
 * 「导出 PDF」和「分享给医生」共用这一份逻辑——两处各写一遍必然走样。
 */
async function buildPdf(): Promise<{ ok: boolean; uri: string }> {
  const overview = renderHealthReport(await buildReportInput())

  // 明细：全量事件按天分组（新→旧）
  const sorted = [...events.value].sort((a, b) => b.at - a.at)
  const map = new Map<string, HealthEvent[]>()
  for (const e of sorted) {
    const k = dayKey(e.at)
    if (!map.has(k)) map.set(k, [])
    map.get(k)!.push(e)
  }
  const groups = [...map.entries()].map(([day, items]) => ({
    dayLabel: dayLabel(day),
    items: items.map(e => ({
      time: hhmm(e.at),
      text: eventTitle(e) + (eventDetail(e) ? ' · ' + eventDetail(e) : ''),
      note: e.note
    }))
  }))

  // 照片页：最多 18 张（3 页），带标签和日期
  const photoEvents = sorted.filter(e => e.photoId).slice(0, 18)
  const photos: { img: HTMLImageElement; tag: string; day: string }[] = []
  for (const e of photoEvents) {
    const url = await resolveThumbById(e.photoId as string) || ''
    if (!url) continue
    const img = await loadImage(url)
    if (!img) continue
    const tagDef = PHOTO_TAGS.find(x => x.tag === e.photoTag)
    photos.push({
      img,
      tag: tagDef ? t(tagDef.labelKey) : t('health.ev.photo'),
      day: ymd(new Date(e.at))
    })
  }

  return await exportHealthPdf({
    petName: petName.value,
    overview,
    groups,
    photos,
    disclaimer: t('health.repDisclaimer'),
    brand: t('health.repBrand'),
    dateText: new Date().toLocaleDateString(),
    // 兽医接手第一件事就问「猫多大了」，品种和年龄要印在报告上
    profileBrief: profileBriefOf(),
    // 化验数值单独一页：翻到第二页就是兽医最想看的东西
    lab: labForPdf(),
    // 用药记录单独一页：医生会问"按时喂了吗"
    meds: medsForPdf(),
    // 疫苗与驱虫单独一页：医生问诊的前两句就是这两件事
    vacc: vaccForPdf()
  })
}

/**
 * 组装 PDF 用的疫苗 / 驱虫页。
 *
 * 只给「最近一次」和「累计针数」：医生要的是"现在什么状态"，
 * 一长串历史他也不会逐条看。哪一类一条记录都没有，就整块不印。
 */
function vaccForPdf() {
  const petId = activePetId() || 'legacy'
  const shots = listShots(petId)
  const care = listCare(petId)

  const shotsOut: Array<{ name: string; count: number; lastText: string }> = []
  const named: Array<{ kind: 'core' | 'rabies'; name: string }> = [
    { kind: 'core', name: t('vac.core') },
    { kind: 'rabies', name: t('vac.rabies') }
  ]
  for (const n of named) {
    const list = shots.filter(s => s.kind === n.kind)
    if (!list.length) continue
    const last = list[list.length - 1]
    shotsOut.push({ name: n.name, count: list.length, lastText: ymd(new Date(last.at)) })
  }

  const careNames: Record<string, string> = {
    deworm_in: t('care.dewormIn'), deworm_out: t('care.dewormOut'), nail: t('care.nail'),
    bath: t('care.bath'), brush: t('care.brush')
  }
  const careOut: Array<{ name: string; lastText: string }> = []
  for (const k of CARE_KINDS) {
    const list = care.filter(c => c.kind === k)
    if (!list.length) continue
    const last = list[list.length - 1]
    careOut.push({ name: careNames[k] || k, lastText: ymd(new Date(last.at)) })
  }

  if (!shotsOut.length && !careOut.length) return undefined
  return { shots: shotsOut, care: careOut }
}

/**
 * 组装 PDF 用的用药页。
 *
 * 只印"还在吃"的单子：疗程结束的药再印上去，医生会以为还在吃。
 * 记录次数只说"记了几次"，**不换算成依从率、不写漏服**——
 * 打卡是用户顺手点的，漏记比漏喂常见得多。
 */
function medsForPdf() {
  const now = Date.now()
  const active = listForCurrentPet().filter(p => rxLineStatus(p, now).canMark)
  if (!active.length) return undefined

  const rows: Array<{
    drug: string; freq: string; days: number; startText?: string; need: number; given: number
  }> = []
  let days: Array<{ label: string; times: string; need: number; given: number }> = []

  for (const p of active) {
    const st = doseStateOf(p, now)
    for (const it of p.items) {
      if (it.kind !== 'medicine') continue
      const name = (it.drug || it.text || '').trim()
      rows.push({
        drug: (name || t('healthReport.drugUnnamed')).slice(0, 12),
        freq: it.freq || '',
        days: it.days || 0,
        startText: it.dueAt ? ymd(new Date(it.dueAt)) : undefined,
        need: st ? st.need : 0,
        given: st ? st.given : 0
      })
    }
    // 逐日记录取第一张有打卡的单子就够了（多张单子会把同一段日子印两遍）
    if (!days.length) {
      const hist = givenHistory(p, 7)
      if (hist.some(d => d.times.length)) {
        days = hist.map(d => ({
          // givenHistory 的 label 里「今天/昨天/前天」是写死的简体，按当前语言换掉
          label: d.label === '今天' ? t('health.todayWord')
            : d.label === '昨天' ? t('health.yesterdayWord')
              : d.label === '前天' ? t('healthReport.dayBefore')
                : d.label,
          times: d.times.join('  '),
          need: d.need,
          given: d.times.length
        }))
      }
    }
  }

  return { rows, days }
}

/**
 * 组装 PDF 用的化验页。
 *
 * 只印「这次查了的」——12 项全列会让兽医在一堆破折号里找数字。
 * 「上次」列让趋势一眼可见，这是递报告给他最有价值的部分。
 */
function labForPdf() {
  const panels = listLabPanels()
  if (!panels.length) return undefined
  const cur = panels[0]
  const prev = panels[1]
  const rows = LAB_ITEMS
    .filter(it => cur.values[it.key] != null)
    .map(it => {
      const v = cur.values[it.key]
      const pv = prev?.values?.[it.key]
      const f = judge(it, v)
      const tr = trendOf(it.key)
      let flag = ''
      let flagLevel: 'high' | 'warn' | 'none' = 'none'
      if (f === 'high') { flag = t('lab.flagHigh'); flagLevel = 'high' }
      else if (f === 'low') { flag = t('lab.flagLow'); flagLevel = 'high' }
      else if (tr.level === 'trend') {
        flag = t(tr.dir === 'up' ? 'lab.trendUp' : 'lab.trendDown', [String(tr.streak + 1)])
        flagLevel = 'warn'
      } else if (tr.level === 'edge' && pv != null && Math.abs(pv) > 1e-9) {
        const pct = Math.round(Math.abs(v - pv) / Math.abs(pv) * 100)
        if (pct >= 10) {
          flag = t(tr.dir === 'up' ? 'lab.vsLastUp' : 'lab.vsLastDown', [String(pct)])
          flagLevel = 'warn'
        }
      }
      return {
        name: t('lab.' + it.key),
        value: v.toFixed(it.dp),
        unit: it.unit,
        ref: refText(it),
        prev: pv != null ? pv.toFixed(it.dp) : undefined,
        flag,
        flagLevel,
      }
    })
  if (!rows.length) return undefined
  const notes: string[] = []
  const w = weightTrend()
  if (w.level === 'loss' && w.pct != null) notes.push(t('lab.weightDown', [String(w.pct)]))
  return { dateText: ymd(new Date(cur.at)), rows, notes }
}

function profileBriefOf(): string {
  const id = activePetId() || 'legacy'
  const p = loadCatProfileOf(id)
  const v = resolveAgeView(p, Date.now(), t)
  return [p.breed, v.text].filter(Boolean).join( ' · ')
}

/** 网页版降级：没有原生 PDF 桥时，生成摘要图并在新窗口唤起浏览器打印（可选「另存为 PDF」） */
async function webExportPdfFallback() {
  try {
    uni.showToast({ title: say('health.pdfWebPrinting'), icon: 'none' })
    const dataURL = renderHealthReport(await buildReportInput())
    if (!dataURL) { uni.showToast({ title: say(pdfUnsupportedTip), icon: 'none', duration: 2600 }); return }
    const w: any = (typeof window !== 'undefined') ? window.open('', '_blank') : null
    if (!w || !w.document) { uni.showToast({ title: say(pdfUnsupportedTip), icon: 'none', duration: 2600 }); return }
    w.document.write('<!doctype html><html><head><meta charset="utf-8"><title>' + t('health.report') + '</title><style>@page{size:A4;margin:12mm}body{margin:0;text-align:center;background:#f3eee4}img{width:100%;max-width:760px}</style></head><body><img src="' + dataURL + '"></body></html>')
    w.document.close()
    setTimeout(() => { try { w.focus(); w.print() } catch { /* 用户可手动打印 */ } }, 400)
  } catch {
    uni.showToast({ title: say(pdfUnsupportedTip), icon: 'none', duration: 2600 })
  }
}

async function exportPdf() {
  if (!events.value.length || pdfBusy.value) {
    if (!events.value.length) uni.showToast({ title: say('health.noData'), icon: 'none' })
    return
  }
  if (pdfUnsupported) {
    void webExportPdfFallback()
    return
  }
  pdfBusy.value = true
  uni.showToast({ title: say('health.pdfBuilding'), icon: 'none' })

  try {
    const res = await buildPdf()
    if (!res.ok) {
      uni.showToast({ title: say('health.pdfFail'), icon: 'none' })
      return
    }
    // 导完就问"要不要发出去"——PDF 的下一步动作几乎一定是发/存
    uni.showActionSheet({
      itemList: [t('health.pdfShare'), t('health.pdfDone')],
      success: (r) => {
        if (r.tapIndex === 0) {
          const ok = shareHealthPdf(res.uri, t('health.pdfShareTitle'),
            t('health.shareText', [petName.value, days.value]))
          if (!ok) uni.showToast({ title: say('health.pdfShareFail'), icon: 'none' })
        }
      }
    })
  } catch {
    uni.showToast({ title: say('health.pdfFail'), icon: 'none' })
  } finally {
    pdfBusy.value = false
  }
}

/**
 * 分享给医生：生成完直接拉系统分享面板。
 *
 * 和「导出 PDF」的区别——那条是先落到手机、再问你要不要发；
 * 这条是一步到位，适合"我现在就要发给医生看一眼"的场景。
 */
async function sharePdfDirect() {
  if (!events.value.length || pdfBusy.value) {
    if (!events.value.length) uni.showToast({ title: say('health.noData'), icon: 'none' })
    return
  }
  pdfBusy.value = true
  uni.showToast({ title: say('health.pdfBuilding'), icon: 'none' })

  try {
    const res = await buildPdf()
    if (!res.ok) {
      uni.showToast({ title: say('health.pdfFail'), icon: 'none' })
      return
    }
    const ok = shareHealthPdf(res.uri, t('health.pdfShareTitle'),
      t('health.shareText', [petName.value, days.value]))
    if (!ok) uni.showToast({ title: say('health.pdfShareFail'), icon: 'none' })
  } catch {
    uni.showToast({ title: say('health.pdfFail'), icon: 'none' })
  } finally {
    pdfBusy.value = false
  }
}

/**
 * 导出 / 分享报告：原来「导出 PDF」「分享给医生」是两条并排的入口，
 * 做的事完全重叠（都先生成 PDF，再问发不发）。合成一条，点开再选去向。
 * sharePdfDirect 保留不动 —— 别处若还引用，行为保持原样。
 */
/**
 * 导出入口。
 *
 * 原来用 uni.showActionSheet —— 它是系统白底黑字的样式，跟这套米纸界面完全不搭；
 * 而且在这套 WebView 里点选项会静默关闭（切猫那次的坑）。改成自绘面板。
 */
const shareSheet = ref(false)

function exportShare() {
  if (pdfBusy.value) return
  if (!events.value.length) {
    uni.showToast({ title: say('health.noData'), icon: 'none' })
    return
  }
  // 网页版没有本地 PDF 桥：降级为「摘要图 + 浏览器打印/另存为 PDF」
  if (pdfUnsupported) {
    void webExportPdfFallback()
    return
  }
  shareSheet.value = true
}

function pickShare(share: boolean) {
  shareSheet.value = false
  runExport(share)
}

/** 只生成一次 PDF；share 决定是直接拉系统分享，还是留在手机上 */
async function runExport(share: boolean) {
  if (pdfBusy.value) return
  if (pdfUnsupported) {
    void webExportPdfFallback()
    return
  }
  pdfBusy.value = true
  uni.showToast({ title: say('health.pdfBuilding'), icon: 'none' })

  try {
    const res = await buildPdf()
    if (!res.ok) {
      uni.showToast({ title: say('health.pdfFail'), icon: 'none' })
      return
    }
    if (!share) {
      uni.showToast({ title: say('health.savedPhone'), icon: 'none' })
      return
    }
    const ok = shareHealthPdf(res.uri, t('health.pdfShareTitle'),
      t('health.shareText', [petName.value, days.value]))
    if (!ok) uni.showToast({ title: say('health.pdfShareFail'), icon: 'none' })
  } catch {
    uni.showToast({ title: say('health.pdfFail'), icon: 'none' })
  } finally {
    pdfBusy.value = false
  }
}

function exportJson() {
  if (!events.value.length) { uni.showToast({ title: say('health.noData'), icon: 'none' }); return }
  const json = JSON.stringify({
    v: 1,
    exportedAt: new Date().toISOString(),
    petId: activePetId() || 'legacy',
    petName: petName.value,
    events: [...events.value].sort((a, b) => a.at - b.at)
  }, null, 2)
  copyOrSave(json, t('healthReport.filePrefix') + dayKey(Date.now()).replace(/-/g, '') + '.json', 'health.jsonCopied')
}

/**
 * 复制到剪贴板。
 * 为什么不做"保存文件"：这套 WebView 壳里没有文件选择器，写进相册又不对；
 * 复制是最通用的一条路——粘贴到微信、邮件、备忘录、Excel 都行。
 */
/**
 * 导出：优先存成文件，存不了才退回复制。
 *
 * 医生要的是能在 Excel / WPS 里打开的 .csv，不是一段粘在微信里的文字。
 * 所以有原生桥就走 saveText 写进「文档/AI猫记」；没有桥（H5 预览）再退剪贴板。
 */
function copyOrSave(text: string, name: string, toastKey: string) {
  const bridge = (globalThis as any).NativeSave
  if (bridge && typeof bridge.saveText === 'function') {
    let uri = ''
    try { uri = String(bridge.saveText(text, name) || '') } catch { uri = '' }
    if (uri) {
      uni.showToast({ title: say('health.savedToDoc'), icon: 'none' })
      return
    }
  }
  if (bridge && typeof bridge.copyText === 'function') {
    const r = bridge.copyText(text)
    uni.showToast({ title: say(r ? toastKey : 'health.copyFail'), icon: 'none' })
    return
  }
  uni.setClipboardData({
    data: text,
    success: () => uni.showToast({ title: say(toastKey), icon: 'none' }),
    fail: () => uni.showToast({ title: say('health.copyFail'), icon: 'none' })
  })
}

/**
 * 清空这只猫的健康数据。
 *
 * 范围 = 这一页自己产生的四类：观察记录 / 体检数值 / 医嘱（含服药打卡）/ 该猫的提醒。
 * 以前这里只调了 clearEvents()，另外三类留在盘上，
 * 清完再进「补记」段，历次体检还挂在时间线上——用户看到的是"没清干净"。
 *
 * 故意不清（改之前先看清楚，别"顺手补全"）：
 *   · 照片（moments）：误删找不回来，由相册单独管理
 *   · 聊天记录：不归这一页管
 *   · 档案资料（profile）
 *   · 语言设置 cat_locale_v1、同意记录 cat_consent_v1
 *   · 另一只猫的任何数据：下面每类都按 petId 过滤
 */
async function clearAll() {
  const petId = activePetId() || 'legacy'
  // 条数必须在弹框之前算好：用户得先看见"按下去会失去什么"，才谈得上确认
  const nEvents = events.value.length
  const nLabs = listLabPanels(petId).length
  // 疫苗针剂 + 护理记录也算"会一起清掉"的东西，得在确认框里说清楚
  const nShots = listShots(petId).length + listCare(petId).length
  const rxs = listForCurrentPet()
  // loadReminders() 返回的是全部猫的提醒，得自己按 petId 过滤。
  // 只算「复查」类：体检 / 驱虫 / 疫苗这些是养护计划，不属于"我记的健康数据"，
  // 清空后几秒内就会被 care-plan 重新生成——提示里算进去等于骗人。
  const { loadReminders, saveReminders, cancelReminder } = await import('../../services/reminder-scheduler')
  const mineOf = (list: any[]) => list.filter(r => (r.petId || 'legacy') === petId && r.category === 'visit')
  const nRem = mineOf(loadReminders()).length

  // 逐项列出。某类为 0 就不出那一行——"观察记录 0 条"看起来像页面坏了
  const lines = [t('health.clearListHead')]
  if (nEvents) lines.push(t('health.clearItemEvents', [String(nEvents)]))
  if (nLabs) lines.push(t('health.clearItemLabs', [String(nLabs)]))
  // 单独一行：用户看到"疫苗驱虫也会清"才不会以为还留着
  if (nShots) lines.push(t('health.clearItemShots', [String(nShots)]))
  if (rxs.length) lines.push(t('health.clearItemRx', [String(rxs.length)]))
  if (nRem) lines.push(t('health.clearItemRem', [String(nRem)]))
  lines.push(t('health.clearKeepNote'))

  const ok = await dlg.value?.ask({
    en: t('eyebrow.clear'),
    // 标题带猫名：多猫时"所有记录"会让用户以为连别的猫一起清
    title: t('health.clearTitle', [petName.value]),
    content: lines.join('\n'),
    confirmText: t('health.clearOk'),
    cancelText: t('common.cancel'),
    danger: true
  })
  if (!ok) return

  // 1) 观察记录：一次读写，别逐条 remove（记录多了会卡）
  clearEvents(petId)
  // 2) 体检数值
  clearLabPanels(petId)
  // 2.5) 疫苗与护理记录：它们也算"我记的健康数据"，
  //      不清的话用户清完还能在 PDF 的「疫苗与驱虫」页看到旧针剂记录
  try { clearShotsOf(petId) } catch { /* 单块失败不拦住其它 */ }
  try { clearCareOf(petId) } catch { /* 同上 */ }
  // 3) 医嘱：逐张删。deletePrescription 内部级联取消该张的提醒；
  //    直接清 cat_rx_v1 会留下一堆孤儿提醒
  rxs.forEach(rx => {
    try { deletePrescription(rx.id) } catch { /* 单张坏掉不该拦住后面的 */ }
  })
  // 4) 该猫的复查提醒（不属于任何医嘱那一类）。
  //    重新读一次：医嘱关联的那批已在第 3 步被级联清掉，这里只收拾残留。
  //    体检 / 驱虫 / 疫苗这些计划类提醒**故意留着**：它们由 care-plan 按周期生成，
  //    清完会立刻重建，删了只是白删一次，还会让用户以为"清了又回来了"。
  const remLeft = loadReminders()
  const mineLeft = mineOf(remLeft)
  mineLeft.forEach(r => {
    if (r.notifyId) void cancelReminder(r.notifyId).catch(() => { /* 原生取消失败也要删本地 */ })
  })
  if (mineLeft.length) {
    const keep = remLeft.filter(r => !((r.petId || 'legacy') === petId && r.category === 'visit'))
    saveReminders(keep)
  }

  // 页面上残留的状态一并清掉：弹层 / 编辑态 / 报告图还指着已删的记录会变成空壳
  labDetail.value = null
  labOpen.value = false
  labHistAll.value = false
  reportUrl.value = ''
  undoEvent.value = null
  cancelEdit()

  labRev.value++    // 体检相关的 computed 都挂在 labRev 上
  reload()
  uni.showToast({ title: say('health.cleared'), icon: 'none' })
}

function openDanger(d: DangerSignal) {
  const params = 'id=' + encodeURIComponent(d.wikiId || '') + (d.cardId ? '&card=' + encodeURIComponent(d.cardId) : '') + '&from=health-danger'
  if (!d.wikiId && !d.cardId) return
  uni.navigateTo({ url: '/pages/wiki/detail?' + params })
}
</script>

<style scoped>
.page { min-height: 0; height: 100%; background: var(--paper); overflow: hidden; }
/* 高度用 100% 跟随页面容器（已扣掉导航栏 + tabBar），不再用 100vh、也不能留 min-height:100vh：
   100% 被压到容器高之后 min-height:100vh 又把它撑回整屏高，页面从标题栏下沿一直伸到视口底
   （44..775），滚动区底部 94px 落到 tabBar 后面/屏幕外 —— 滚到最底仍有一截内容看不见。
   底部 24rpx 只是收尾留白：容器本身已经在 tabBar 上沿结束，不需要再按 tabBar 高度垫 140rpx。 */
.content { height: 100%; padding: 0 32rpx 24rpx; box-sizing: border-box; }

.hd { display: flex; align-items: flex-end; justify-content: space-between; gap: 16rpx; padding: 24rpx 0 8rpx; }
/* 猫名长 + 右侧两个按钮时不能把按钮挤出屏幕，名字自己省略 */
.hd-l { flex: 1; min-width: 0; }
/* 猫名那一行整行可点（多猫时切猫）：46.5px 撑到 48dp，
   不然 48rpx 的字点起来只有 25dp 高，中老年用户会点空。
   用 flex 而不是 inline-flex：inline-flex 只有文字那么宽，
   用户点猫名右边的空白（视觉上仍属头部）会没反应。 */
.hd-name-row { display: flex; align-items: center; gap: 10rpx; min-height: 46.5px; }
.hd-name-row.multi:active { opacity: .65; }
.hd-name{ font: 500 48rpx/1.2 var(--serif); color: var(--ink); white-space: normal; overflow-wrap: anywhere;   }
.hd-caret { flex: none; margin-left: 4rpx; }
.hd-sub { display: block; margin-top: 6rpx; font: 400 max(22rpx, 11px)/1.4 var(--sans); color: var(--faint); }
/* 看医生摘要：原来热区只有 33rpx(≈18dp)，伪元素扩完也才 33dp。
   决策类入口不能低于 44dp，否则中老年用户会点空。 */
/* 页面级工具位：多猫时并排「对比」+「报告」。
   46.5px 与分段控件同一基准（实测 48.0dp）；--tap-secondary 不变，
   这里两个都是决策类入口，不能低于 48dp。 */
.hd-tools { display: flex; align-items: center; gap: 8rpx; flex: none; }
.hd-btn {
  min-height: 46.5px;
  display: inline-flex; align-items: center; justify-content: center;
}
.hd-btn:active { transform: scale(.97); }
.hd-btn.disabled { opacity: .38; pointer-events: none; }
.hd-btn-t {
  font: 500 max(24rpx, 11px)/1 var(--sans); color: var(--muted);
  padding: 0 22rpx; border: 2rpx solid var(--line); border-radius: var(--r-pill);
  white-space: nowrap;
}
/* 报告是这一页的主决策（给医生看），实线描边留住视觉重量 */
.hd-btn-t.primary { color: var(--rust); border-color: var(--rust-soft); }

.start-hint {
  margin: 8rpx 0 4rpx; padding: 20rpx 24rpx;
  border-radius: var(--r-card-in); background: rgba(169, 80, 47, .06);
  border-left: 6rpx solid var(--rust);
}
.start-t { font: 500 max(26rpx, 11px)/1.4 var(--serif); color: var(--rust-deep); display: block; }
.start-s { font: 400 max(22rpx, 11px)/1.5 var(--sans); color: var(--faint); display: block; margin-top: 4rpx; }
/* 带过来的原句提示条（与 rx 页草稿恢复条同一套样式） */
.prefill-bar {
  display: flex; align-items: center; justify-content: space-between; gap: 12rpx;
  margin: 12rpx 0 0; padding: 10rpx 18rpx; min-height: 46.5px; box-sizing: border-box;
  border-radius: 14rpx; background: rgba(169, 80, 47, .08);
  border: 2rpx solid rgba(169, 80, 47, .22);
}
.prefill-t { font: 500 max(22rpx, 11px)/1.4 var(--sans); color: var(--rust-deep); }
.prefill-x {
  display: flex; align-items: center; min-height: 46.5px; flex: none;
  font: 500 max(22rpx, 11px)/1 var(--sans); color: var(--rust-deep);
  text-decoration: underline; text-underline-offset: 3px;
}

/* 急诊红线常驻卡：默认只露标题，点开才列细节 —— 不能因为常驻就把首屏淹没 */
.er-card { margin: 12rpx 0; padding: 14rpx 20rpx; border-radius: var(--r-card-in); border: 2rpx solid var(--rust); }
/* 200% 字号下右侧「展开红线」把标题挤成 4 行窄列（「记录」被拆两行，第 16 轮 major）。
   允许折行 + 给标题一个较大的换行阈值：放不下时按钮整块掉到下一行，标题占满整行。 */
.er-head { display: flex; align-items: center; flex-wrap: wrap; gap: 8rpx 14rpx; }
.er-head .er-right { margin-left: auto; }
.er-icon {
  flex: none; width: 34rpx; height: 34rpx; line-height: 34rpx; text-align: center;
  border-radius: 50%; background: var(--rust); color: #fff;
  font: 600 max(24rpx, 11px)/34rpx var(--sans);
}
.er-head-txt { flex: 1 1 220px; min-width: 0; display: flex; flex-direction: column; gap: 2rpx; }
.er-title { font: 600 max(23rpx, 11px)/1.4 var(--sans); color: var(--rust-deep); }
.er-hint { font: 400 max(20rpx, 11px)/1.3 var(--sans); color: var(--muted); }
/* 10px 的小字 + 文案内嵌 ›：真机上箭头几乎看不见，且"展开/收起"两个方向
   都用了同一个符号 —— 折叠状态完全靠读字判断。箭头独立成 chevron。 */
.er-right { flex: none; display: flex; align-items: center; gap: 6rpx; }
.er-toggle { font: 500 max(23rpx, 12px)/1.3 var(--sans); color: var(--rust-deep); }
.er-chev { flex: none; }
.er-list { display: flex; flex-direction: column; gap: 8rpx; margin-top: 14rpx; padding-top: 12rpx; border-top: 2rpx solid var(--border); }
.er-line { font: 400 max(21rpx, 11px)/1.5 var(--sans); color: var(--ink); }
.er-footer { margin-top: 6rpx; font: 500 max(20rpx, 11px)/1.5 var(--sans); color: var(--rust-deep); }

.danger { margin: 16rpx 0 8rpx; padding: 16rpx 20rpx; border-radius: var(--r-card-in); background: var(--rust-soft); }
.danger-row { display: flex; align-items: center; gap: 12rpx; padding: 10rpx 0; }
/* urgent：深红实心；soon：浅橙描边——紧迫度一眼可辨，不用读文字 */
.danger-row.urgent .danger-t { color: var(--rust-deep); font-weight: 500; }
.danger-row.soon .danger-t { color: var(--faint); }
.danger-dot {
  width: 32rpx; height: 32rpx; border-radius: 50%; color: #fff;
  font: 700 max(22rpx, 11px)/32rpx var(--sans); text-align: center; flex: none;
}
.danger-dot.urgent { background: var(--rust); }
.danger-dot.soon { background: #c98a5e; }
.danger-t { flex: 1; font: 400 max(24rpx, 11px)/1.4 var(--sans); }
/* 信号发生的日期：跟在文案后面，比正文淡一档——它是说明，不是新的警告 */
.danger-on { flex: none; font: 500 max(20rpx, 11px)/1 var(--mono); color: var(--faint); }
.danger-go { font: 500 max(24rpx, 12px)/1 var(--sans); color: var(--rust); }
.danger-more { padding: 10rpx 0 4rpx 44rpx; }
.danger-more text { font: 400 max(22rpx, 11px)/1.4 var(--sans); color: var(--rust); }
.danger-ack {
  margin-top: 8rpx; padding-top: 12rpx; border-top: 2rpx solid rgba(169,80,47,.14);
  text-align: center;
}
.danger-ack text { font: 400 max(22rpx, 11px)/1.4 var(--sans); color: var(--faint); }

/* 区块标题行：英文小标 + 中文标题 + 一句说明。
   窄屏 / 繁体 / 200% 字号下，说明文字的原宽放不下时整体换到第二行，
   英文与中文标题各自 nowrap 不被压成竖排单字（原 360 宽繁体实测「檢驗」被挤成直排两行）。
   flex-basis:auto 让说明「放得下就同行、放不下整段换行」，411 简体常规字号仍是一行。 */
.block-head {
  display: flex; align-items: baseline; flex-wrap: wrap;
  gap: 4rpx 12rpx; padding: 32rpx 0 16rpx;
}
.block-en { flex: none; white-space: nowrap; font: 600 max(20rpx, 11px)/1.3 var(--mono); letter-spacing: 3rpx; color: var(--rust); }
.block-title { flex: none; white-space: nowrap; font: 500 32rpx/1.2 var(--serif); color: var(--ink); }
.block-hint { flex: 1 1 auto; min-width: 0; font: 400 max(20rpx, 11px)/1.35 var(--sans); color: var(--faint); }
/* ===== 分段控件 ===== */
.seg-bar {
  position: sticky; top: 0; z-index: 20;
  display: flex; gap: 8rpx;
  margin: 6rpx 0 18rpx; padding: 8rpx;
  border-radius: var(--r-pill);
  /* 94% 半透明在真机滚动时仍会透出正文；吸顶条一律实底纸色 */
  background: var(--paper);
}
.seg-item {
  box-sizing: border-box;
  flex: 1; min-height: 46.5px;
  display: flex; align-items: center; justify-content: center;
  border-radius: var(--r-pill);
  font: 500 max(24rpx, 12px)/1 var(--sans); color: var(--muted);
  transition: background .18s ease, color .18s ease, transform .12s ease;
}
.seg-item.on { background: var(--rust); color: #fff; }
.seg-item:active { transform: scale(.97); }

/* 吸顶影子条：盖住的是正在滑过的正文，必须整条实底。
   原来左右各留 32rpx 且是药丸圆角：圆角外侧 + 两侧留白能看见内容从旁边透出来。
   改成通栏方角纸底 + 底边分隔线，正文只从它下沿露出来（top 仍由脚本实测校准）。 */
.seg-fixed {
  position: fixed; left: 0; right: 0;
  margin: 0; padding: 10rpx 32rpx 12rpx; z-index: 60;
  border-radius: 0;
  border-bottom: 2rpx solid var(--line);
  background: var(--paper);
  backdrop-filter: none;
  box-shadow: 0 8rpx 24rpx rgba(60, 45, 30, .10);
}

.ep-card { margin: 10rpx 0 18rpx; padding: 22rpx 24rpx; border-radius: var(--r-card); border-left: 6rpx solid var(--rust-deep); }
.ep-head { display: flex; flex-direction: column; gap: 4rpx; }
.ep-title { font: 600 max(26rpx, 12px)/1.3 var(--sans); color: var(--rust-deep); }
.ep-sub { font: 400 max(21rpx, 11px)/1.4 var(--sans); color: var(--muted); }
.ep-tasks { display: flex; flex-wrap: wrap; gap: 14rpx; margin-top: 18rpx; }
.ep-task { display: flex; align-items: center; gap: 10rpx; padding: 14rpx 20rpx; border-radius: 999rpx; background: rgba(140,74,52,.09); }
.ep-task-t { font: 500 max(23rpx, 11px)/1.3 var(--sans); color: var(--ink); }
.ep-task-go { font: 400 max(26rpx, 12px)/1 var(--sans); color: var(--rust-deep); }
.ep-none { font: 400 max(21rpx, 11px)/1.4 var(--sans); color: var(--muted); }
.ep-foot { margin-top: 16rpx; padding-top: 12rpx; border-top: 2rpx solid var(--border); font: 400 max(20rpx, 11px)/1.4 var(--sans); color: var(--faint); }
.ep-head { display: flex; flex-direction: column; gap: 4rpx; }
.ep-title { font: 600 max(26rpx, 12px)/1.3 var(--sans); color: var(--rust-deep); }
.ep-sub { font: 400 max(21rpx, 11px)/1.4 var(--sans); color: var(--muted); }
.ep-tasks { display: flex; flex-wrap: wrap; gap: 14rpx; margin-top: 18rpx; }
.ep-task { display: flex; align-items: center; gap: 10rpx; padding: 14rpx 20rpx; border-radius: 999rpx; background: rgba(140,74,52,.09); }
.ep-task-t { font: 500 max(23rpx, 11px)/1.3 var(--sans); color: var(--ink); }
.ep-task-go { font: 400 max(26rpx, 12px)/1 var(--sans); color: var(--rust-deep); }
.ep-none { font: 400 max(21rpx, 11px)/1.4 var(--sans); color: var(--muted); }
.ep-foot { margin-top: 16rpx; padding-top: 12rpx; border-top: 2rpx solid var(--border); font: 400 max(20rpx, 11px)/1.4 var(--sans); color: var(--faint); }

.daily-card { padding: 20rpx 24rpx; border-radius: var(--r-card); }
/* 正在改旧记录的状态条：明确到"改哪一天"，别让人误改今天 */
.daily-edit-bar {
  display: flex; align-items: center; justify-content: space-between; gap: 12rpx;
  margin-bottom: 16rpx; padding: 14rpx 18rpx; border-radius: 10rpx;
  background: rgba(140,74,52,.09);
}
.daily-edit-t { flex: 1; font: 500 max(22rpx, 11px)/1.4 var(--sans); color: var(--rust-deep); }
.daily-edit-btns { display: flex; gap: 20rpx; flex: none; }
.daily-edit-ok { font: 600 max(23rpx, 11px)/1.4 var(--sans); color: var(--rust-deep); }
.daily-edit-cancel { font: 400 max(22rpx, 11px)/1.4 var(--sans); color: var(--muted); }

/* 补记昨天：入口和"正在补记"两条状态共用一行，热区照旧 46.5px */
.daily-day { display: flex; align-items: center; margin-top: 4rpx; }
/* 10px + 文末 ›：箭头等于没画。文案里的引导符跟随字号，所以字号就是箭头尺寸 */
.daily-day-link {
  display: flex; align-items: center; min-height: 46.5px;
  font: 400 max(24rpx, 12px)/1.3 var(--sans); color: var(--muted);
  text-decoration: underline; text-underline-offset: 3px;
}
.daily-day-on { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; width: 100%; min-height: 46.5px; }
.daily-day-t { font: 500 max(22rpx, 11px)/1.3 var(--sans); color: var(--rust-deep); }
.daily-day-back {
  display: flex; align-items: center; min-height: 46.5px;
  font: 500 max(22rpx, 11px)/1.3 var(--sans); color: var(--rust);
  text-decoration: underline; text-underline-offset: 3px;
}
.daily-row { display: flex; align-items: center; gap: 16rpx; padding: 4rpx 0; }
.daily-label { width: 96rpx; font: 400 max(24rpx, 12px)/1.3 var(--sans); color: var(--muted); flex: none; }
/* 每行选项等宽均分整行：原来按文字长短各自撑宽，同排出现圆/长蛋/竖蛋三种形状（用户截图）；
   现在每行每格等宽、等高、文字居中，三选一行与四选一行各自成整齐栅格。 */
.daily-opts { flex: 1; min-width: 0; display: flex; gap: 12rpx; flex-wrap: nowrap; align-items: stretch; }
.daily-opt {
  /* 46.5px：实测渲染 48dp，对齐 Material 触控下限（原来只有 26.7dp）。
     这四行每天点 4 次，点错会把错误数值写进健康记录、还会印进给兽医的 PDF。 */
  flex: 1 1 0; min-width: 0; min-height: 46.5px; box-sizing: border-box;
  display: inline-flex; align-items: center; justify-content: center;
  padding: 6rpx 6rpx; border-radius: var(--r-pill);
  border: 2rpx solid var(--line); background: rgba(255,255,255,.5);
  font: 400 max(24rpx, 12px)/1.15 var(--sans); color: var(--muted);
  text-align: center; white-space: normal; word-break: keep-all;
}
.daily-opt.on { background: var(--rust); border-color: var(--rust); color: #fff; }
.daily-done { padding-top: 12rpx; font: 400 max(20rpx, 11px)/1.4 var(--sans); color: var(--faint); }

.sym-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16rpx; }
.sym-chip {
  min-width: 0; box-sizing: border-box;
  display: flex; flex-direction: column; align-items: center; justify-content: flex-start; gap: 8rpx;
  padding: 20rpx 8rpx; border-radius: var(--r-card-in);
  border: 2rpx solid var(--line); background: rgba(255,255,255,.5);
}
.sym-chip.on { border-color: var(--rust); background: var(--rust-soft); }
.sym-icon { width: 44rpx; height: 44rpx; display: inline-flex; align-items: center; justify-content: center; font-size: 40rpx; line-height: 1; }
.sym-name { font: 400 max(22rpx, 12px)/1.2 var(--sans); color: var(--muted); text-align: center; }

/* 补记时间：一行「什么时候   现在 ›」。
   46.5px 是实测 48dp 触控下限——这行会连点很多次（每次记录前都要确认时间）。 */
.at-row {
  display: flex; align-items: center; justify-content: space-between;
  min-height: 46.5px; margin-top: 10rpx; padding: 0 4rpx;
}
.at-k { flex: none; font: 400 max(24rpx, 12px)/1.3 var(--sans); color: var(--muted); }
.at-v { display: flex; align-items: center; gap: 8rpx; padding-left: 24rpx; }
.at-t { font: 500 max(24rpx, 12px)/1.3 var(--sans); color: var(--ink); }
.at-go { font: 400 var(--caret-size)/1 var(--sans); color: var(--caret); }
/* 在「量一下」卡片里时不需要再空一行出来，卡片自己的 padding 已经隔开了 */
.vital-card .at-row { margin-top: 0; padding: 0; }

/* 拍照留存：独立一条，虚线边表示"另一种记录方式"，不是症状之一 */
.shot-card {
  display: flex; align-items: center; gap: 18rpx;
  margin-top: 14rpx; padding: 20rpx 24rpx;
  border-radius: var(--r-card); border: 2rpx dashed var(--line);
}
.shot-card:active { transform: scale(.99); }
.shot-icon { flex: none; width: 44rpx; height: 44rpx; display: inline-flex; align-items: center; justify-content: center; font-size: 36rpx; line-height: 1; }
.shot-l { flex: 1; min-width: 0; }
.shot-t { display: block; font: 500 max(26rpx, 11px)/1.3 var(--sans); color: var(--ink); }
.shot-s { display: block; margin-top: 2rpx; font: 400 max(20rpx, 11px)/1.4 var(--sans); color: var(--faint); }
.shot-go { font: 400 var(--caret-size)/1 var(--sans); color: var(--caret); }

.stool-card { margin-top: 16rpx; padding: 24rpx; border-radius: var(--r-card); }
.stool-head { margin-bottom: 16rpx; }
.stool-title { font: 500 max(28rpx, 12px)/1.2 var(--serif); color: var(--ink); }
.stool-sub { display: block; margin-top: 4rpx; font: 400 max(20rpx, 11px)/1.3 var(--sans); color: var(--faint); }
/* 4 列网格：每格约 150rpx 宽，形状描述能一行放下 */
.stool-scale { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10rpx; }
.stool-opt {
  display: flex; flex-direction: column; gap: 8rpx;
  /* 4 列网格里每颗约 46×27dp，低于 48dp 触控下限；给足最小高度不挤坏网格。 */
  min-height: 48px; box-sizing: border-box;
  padding: 16rpx 12rpx; border-radius: var(--r-input); border: 2rpx solid var(--line);
}
.stool-opt.hard { background: rgba(107,99,90,.06); }
.stool-opt.ideal { background: rgba(126,231,216,.12); }
.stool-opt.loose { background: rgba(169,80,47,.06); }
.stool-opt.on { border-color: var(--rust); box-shadow: 0 0 0 2rpx var(--rust-soft); }
.stool-top { display: flex; align-items: center; gap: 8rpx; }
.stool-n { font: 700 max(30rpx, 12px)/1 var(--serif); color: var(--ink); }
/* 形状条：用长度直观表达"硬→稀"，比纯文字快 */
.stool-bar { flex: 1; height: 8rpx; border-radius: 4rpx; }
.stool-bar.hard { background: var(--faint); width: 30%; }
.stool-bar.ideal { background: #7ec8b8; }
.stool-bar.loose { background: var(--rust); opacity: .55; }
.stool-shape { font: 400 max(20rpx, 11px)/1.3 var(--sans); color: var(--faint); }
.stool-colors { display: flex; gap: 8rpx; margin-top: 16rpx; flex-wrap: wrap; }
.color-dot {
  /* 6 颗颜色按钮原约 46×27dp，热区不足 48dp；抬到 48px 高，视觉靠 padding 居中不变。 */
  display: inline-flex; align-items: center; justify-content: center;
  min-height: 48px; box-sizing: border-box;
  padding: 10rpx 16rpx; border-radius: var(--r-pill); border: 2rpx solid var(--line);
  font: 400 max(20rpx, 11px)/1 var(--sans); color: var(--muted);
}
.color-dot.on { border-color: var(--rust); background: var(--rust-soft); color: var(--rust-deep); }

.detail-card { margin-top: 16rpx; padding: 24rpx; border-radius: var(--r-card); }
.detail-row { display: flex; align-items: center; gap: 16rpx; padding: 10rpx 0; }
.detail-label { width: 96rpx; font: 400 max(24rpx, 11px)/1.3 var(--sans); color: var(--muted); flex: none; }
.sev-opts, .count-opts { display: flex; gap: 10rpx; flex-wrap: wrap; }
.sev-opt, .count-opt {
  /* 程度/次数按钮约 44×27dp，同样抬到 48dp 触控下限。 */
  display: inline-flex; align-items: center; justify-content: center;
  min-height: 48px; box-sizing: border-box;
  padding: 12rpx 20rpx; border-radius: var(--r-pill); border: 2rpx solid var(--line);
  font: 400 max(22rpx, 11px)/1 var(--sans); color: var(--muted);
}
.sev-opt.on, .count-opt.on { background: var(--rust); border-color: var(--rust); color: #fff; }
.note-input {
  margin-top: 12rpx; padding: 16rpx 20rpx; border-radius: var(--r-input);
  border: 2rpx solid var(--line); background: rgba(255,255,255,.6);
  font: 400 max(24rpx, 11px)/1.4 var(--sans); color: var(--ink);
}
.detail-actions { display: flex; gap: 12rpx; margin-top: 20rpx; }
.edit-cancel { margin-top: 12rpx; text-align: center; }
.edit-cancel text { font: 400 max(22rpx, 11px)/1.4 var(--sans); color: var(--faint); }
.photo-btn, .save-btn {
  box-sizing: border-box;
  flex: 1; height: var(--tap-secondary); display: flex; align-items: center; justify-content: center;
  border-radius: var(--r-pill); font: 500 max(26rpx, 11px)/1 var(--serif);
}
.photo-btn { box-shadow: inset 0 0 0 2rpx var(--line); color: var(--muted); }
.save-btn { background: var(--rust); color: #fff; }

/* ===== 体检结果：录入 + 趋势提示 ===== */
/* 提示卡：只说数值变化，用最淡的底，不制造恐慌 */
.lab-warn {
  padding: 16rpx 20rpx; margin-bottom: 14rpx;
  border-radius: var(--r-card-in);
  border: 2rpx solid rgba(169, 80, 47, .2);
  background: rgba(169, 80, 47, .05);
}
.lab-wrow { display: flex; align-items: baseline; gap: 12rpx; padding: 8rpx 0; }
.lab-wname { flex: none; font: 600 max(24rpx, 11px)/1.3 var(--sans); color: var(--ink); }
.lab-wtext { flex: 1; font: 400 max(24rpx, 11px)/1.4 var(--sans); color: var(--muted); }
.lab-wrow.lv-trend .lab-wname { color: var(--rust-deep); }
.lab-wrow.lv-trend .lab-wtext { color: var(--rust-deep); }
.lab-wrow.lv-single .lab-wname { color: var(--rust); }
.lab-wfoot {
  display: block; margin-top: 10rpx; padding-top: 10rpx;
  border-top: 2rpx solid rgba(0,0,0,.05);
  font: 400 max(22rpx, 11px)/1.45 var(--sans); color: var(--faint);
}

.lab-card { padding: 16rpx 16rpx 20rpx; border-radius: var(--r-card); }
.lab-entry {
  display: flex; align-items: center; gap: 12rpx;
  min-height: 56px; padding: 4rpx 8rpx;
}
.lab-entry-l { flex: 1; display: flex; flex-direction: column; gap: 6rpx; min-width: 0; }
.lab-entry-t { font: 500 max(26rpx, 12px)/1.2 var(--serif); color: var(--ink); }
.lab-entry-s { font: 400 max(22rpx, 11px)/1.3 var(--sans); color: var(--faint); }
.lab-entry-a { flex: none; color: var(--caret); font-size: var(--caret-size); }
.lab-entry:active .lab-entry-t { opacity: .7; }

.lab-form { display: flex; flex-direction: column; }
.lab-grp { margin-bottom: 6rpx; }
.lab-gt {
  display: block; margin: 14rpx 0 6rpx;
  font: 600 max(22rpx, 11px)/1.2 var(--sans); letter-spacing: 1rpx; color: var(--rust);
}
.lab-row {
  display: flex; align-items: center; gap: 10rpx;
  min-height: 46px; border-bottom: 2rpx solid rgba(0,0,0,.04);
}
.lab-n { flex: none; width: 150rpx; font: 500 max(23rpx, 11px)/1.3 var(--sans); color: var(--ink); }
.lab-in {
  flex: 1; min-width: 0; text-align: right;
  padding: 8rpx 12rpx; border-radius: var(--r-input);
  border: 2rpx solid var(--line); background: rgba(255,255,255,.7);
  font: 500 max(26rpx, 12px)/1.3 var(--sans); color: var(--ink);
  font-variant-numeric: tabular-nums;
}
.lab-u { flex: none; min-width: 60rpx; font: 400 max(22rpx, 11px)/1 var(--sans); color: var(--faint); }
.lab-ref { flex: none; min-width: 118rpx; text-align: right; font: 400 max(22rpx, 11px)/1 var(--sans); color: var(--faint); }

.lab-date-row {
  display: flex; align-items: center; gap: 12rpx;
  min-height: 46px; margin-top: 14rpx; padding: 0 8rpx;
}
.lab-date-t { flex: 1; font: 400 max(23rpx, 11px)/1.3 var(--sans); color: var(--muted); }
.lab-date-v { font: 500 max(24rpx, 11px)/1.3 var(--sans); color: var(--ink); font-variant-numeric: tabular-nums; }

.lab-acts { display: flex; gap: 12rpx; margin-top: 12rpx; }
.lab-btn {
  box-sizing: border-box;
  flex: 1; min-height: 46px; display: flex; align-items: center; justify-content: center;
  border-radius: var(--r-pill);
  font: 500 max(24rpx, 11px)/1 var(--serif);
}
.lab-btn.ghost { box-shadow: inset 0 0 0 2rpx var(--line); color: var(--muted); background: transparent; }
.lab-btn.solid { background: var(--rust); color: #fff; }
.lab-btn:active { transform: scale(.98); }
.lab-note {
  display: block; margin-top: 12rpx; text-align: center;
  font: 400 max(22rpx, 11px)/1.45 var(--sans); color: var(--faint);
}

/* 提示卡"另有 N 项"与历史"查看全部"：一行小字，不做成大按钮，避免抢主内容的视线 */
.lab-wmore {
  display: block; margin: 4rpx 0 6rpx;
  font: 400 max(22rpx, 11px)/1.4 var(--sans); color: var(--rust);
}
.lab-more {
  display: flex; align-items: center; justify-content: center; gap: 8rpx;
  min-height: 46px;
  font: 500 max(23rpx, 11px)/1 var(--sans); color: var(--rust);
}
.lab-more:active { opacity: .6; }
.lab-more-go { margin-left: 6rpx; }
.lab-hist { margin-top: 6rpx; padding: 0 6rpx; }
.lab-hist-t {
  display: block; margin-bottom: 8rpx;
  font: 600 max(22rpx, 11px)/1.2 var(--sans); color: var(--faint);
}
/* 行是入口不是标签：可点就必须有 48dp 和按下反馈，
   右侧 › 是对「可点」的视觉承诺——没有它，用户只能靠乱点才知道 */
.lab-hrow {
  display: flex; align-items: center; gap: 14rpx;
  min-height: 46.5px; padding: 8rpx 0;
  border-bottom: 2rpx solid rgba(0,0,0,.04);
  transition: background .16s ease;
}
.lab-hrow:active { background: rgba(169, 80, 47, .05); }
.lab-hdate {
  flex: none; font: 500 max(23rpx, 11px)/1.3 var(--sans); color: var(--ink);
  font-variant-numeric: tabular-nums;
}
.lab-hvals{
  flex: 1; min-width: 0; font: 400 max(22rpx, 11px)/1.4 var(--sans); color: var(--muted);
  white-space: normal; overflow-wrap: anywhere;  
}
.lab-hgo { flex: none; font: 400 var(--caret-size)/1 var(--sans); color: var(--caret); }

/* ===== 单次体检详情（底部弹层） ===== */
.ls-mask {
  position: fixed; inset: 0; z-index: 900;
  display: flex; align-items: flex-end;
  background: rgba(28, 24, 20, .48);
  animation: ls-fade .2s ease both;
}
@keyframes ls-fade { from { opacity: 0; } to { opacity: 1; } }
.ls-wrap {
  width: 100%; max-height: 84vh;
  display: flex; flex-direction: column;
  border-radius: 28rpx 28rpx 0 0;
  background: var(--paper);
  /* 底部留出安全区，否则最后一行"删掉这次体检"会被手势条压住 */
  padding-bottom: calc(18rpx + env(safe-area-inset-bottom));
  animation: ls-up .26s cubic-bezier(.22, 1, .36, 1) both;
}
@keyframes ls-up { from { transform: translateY(40rpx); } to { transform: translateY(0); } }
.ls-grab {
  width: 72rpx; height: 8rpx; margin: 12rpx auto 0;
  border-radius: 4rpx; background: var(--line);
}
.ls-hd { display: flex; align-items: flex-start; gap: 16rpx; padding: 18rpx 28rpx 12rpx; }
.ls-hd-l { flex: 1; min-width: 0; }
.ls-title { display: block; font: 500 36rpx/1.3 var(--serif); color: var(--ink); }
.ls-sub { display: block; margin-top: 4rpx; font: 400 max(22rpx, 11px)/1.4 var(--sans); color: var(--faint); }
/* 关闭键 46.5px 见方，手指够得着 */
.ls-x {
  flex: none; width: 46.5px; height: 46.5px;
  display: flex; align-items: center; justify-content: center;
  border-radius: 50%; color: var(--muted);
}
.ls-x:active { background: rgba(0,0,0,.05); }
.ls-x text { font: 400 max(26rpx, 12px)/1 var(--sans); }
.ls-body { flex: 1; min-height: 0; overflow-x: hidden; padding: 0 28rpx; }
.ls-grp { padding-top: 16rpx; }
.ls-gt {
  display: block; padding-bottom: 6rpx;
  font: 600 max(21rpx, 11px)/1.2 var(--sans); letter-spacing: 1rpx; color: var(--rust);
}
/* 一行流式：指标名 → 数值 → 参考区间 → 差值，读起来是一句话。
   为什么不做「左右两列对齐」：实测在这种 scroll-view 里右对齐会被推出去
   （真机上数值被屏幕右边缘裁掉），flex / grid 都救不回来。
   流式排布允许换行，宽度再窄也不会裁字，代价是数值不对齐——手机上可以接受。 */
.ls-row {
  display: flex; flex-wrap: wrap; align-items: baseline;
  gap: 6rpx 14rpx;
  padding: 10rpx 0; border-bottom: 2rpx solid rgba(0,0,0,.04);
}
.ls-n { font: 400 max(23rpx, 11px)/1.35 var(--sans); color: var(--muted); }
.ls-v {
  font: 600 max(25rpx, 12px)/1.35 var(--sans); color: var(--ink);
  font-variant-numeric: tabular-nums;
}
/* 越界才上色：区间内的一律用正文色，免得满屏都是警告色 */
.ls-v.f-high, .ls-v.f-low { color: var(--rust-deep); }
.ls-v.f-nearHigh, .ls-v.f-nearLow { color: #a8703f; }
.ls-ref { font: 400 max(20rpx, 11px)/1.35 var(--sans); color: var(--faint); font-variant-numeric: tabular-nums; }
.ls-delta { font: 500 max(21rpx, 11px)/1.35 var(--mono); color: var(--muted); font-variant-numeric: tabular-nums; }
.ls-dhint { display: block; padding: 12rpx 0 4rpx; font: 400 max(20rpx, 11px)/1.4 var(--sans); color: var(--faint); }
.ls-note {
  display: block; margin-top: 12rpx; padding: 12rpx 16rpx;
  border-radius: var(--r-card-in); background: rgba(0,0,0,.03);
  font: 400 max(22rpx, 11px)/1.5 var(--sans); color: var(--ink);
}
.ls-foot { display: block; padding: 14rpx 0 6rpx; font: 400 max(20rpx, 11px)/1.4 var(--sans); color: var(--faint); }
.ls-del {
  display: flex; align-items: center; justify-content: center;
  min-height: 48px; margin: 12rpx 0 8rpx;
  border-radius: var(--r-pill); border: 2rpx solid rgba(169, 80, 47, .28);
}
.ls-del text { font: 500 max(24rpx, 11px)/1 var(--sans); color: var(--rust); }
.ls-del:active { background: var(--rust-soft); }

/* ===== 体检结果：录入 + 趋势提示 ===== */
/* 提示卡：只说数值变化，用最淡的底，不制造恐慌 */
.lab-warn {
  padding: 16rpx 20rpx; margin-bottom: 14rpx;
  border-radius: var(--r-card-in);
  border: 2rpx solid rgba(169, 80, 47, .2);
  background: rgba(169, 80, 47, .05);
}
.lab-wrow { display: flex; align-items: baseline; gap: 12rpx; padding: 8rpx 0; }
.lab-wname { flex: none; font: 600 max(24rpx, 11px)/1.3 var(--sans); color: var(--ink); }
.lab-wtext { flex: 1; font: 400 max(24rpx, 11px)/1.4 var(--sans); color: var(--muted); }
.lab-wrow.lv-trend .lab-wname { color: var(--rust-deep); }
.lab-wrow.lv-trend .lab-wtext { color: var(--rust-deep); }
.lab-wrow.lv-single .lab-wname { color: var(--rust); }
.lab-wfoot {
  display: block; margin-top: 10rpx; padding-top: 10rpx;
  border-top: 2rpx solid rgba(0,0,0,.05);
  font: 400 max(22rpx, 11px)/1.45 var(--sans); color: var(--faint);
}

.lab-card { padding: 16rpx 16rpx 20rpx; border-radius: var(--r-card); }
.lab-entry {
  display: flex; align-items: center; gap: 12rpx;
  min-height: 56px; padding: 4rpx 8rpx;
}
.lab-entry-l { flex: 1; display: flex; flex-direction: column; gap: 6rpx; min-width: 0; }
.lab-entry-t { font: 500 max(26rpx, 12px)/1.2 var(--serif); color: var(--ink); }
.lab-entry-s { font: 400 max(22rpx, 11px)/1.3 var(--sans); color: var(--faint); }
.lab-entry-a { flex: none; color: var(--faint); font-size: max(30rpx, 13px); }
.lab-entry:active .lab-entry-t { opacity: .7; }

.lab-form { display: flex; flex-direction: column; }
.lab-grp { margin-bottom: 6rpx; }
.lab-gt {
  display: block; margin: 14rpx 0 6rpx;
  font: 600 max(22rpx, 11px)/1.2 var(--sans); letter-spacing: 1rpx; color: var(--rust);
}
.lab-row {
  display: flex; align-items: center; gap: 10rpx;
  min-height: 46px; border-bottom: 2rpx solid rgba(0,0,0,.04);
}
.lab-n { flex: none; width: 150rpx; font: 500 max(23rpx, 11px)/1.3 var(--sans); color: var(--ink); }
.lab-in {
  flex: 1; min-width: 0; text-align: right;
  padding: 8rpx 12rpx; border-radius: var(--r-input);
  border: 2rpx solid var(--line); background: rgba(255,255,255,.7);
  font: 500 max(26rpx, 12px)/1.3 var(--sans); color: var(--ink);
  font-variant-numeric: tabular-nums;
}
.lab-u { flex: none; min-width: 60rpx; font: 400 max(22rpx, 11px)/1 var(--sans); color: var(--faint); }
.lab-ref { flex: none; min-width: 118rpx; text-align: right; font: 400 max(22rpx, 11px)/1 var(--sans); color: var(--faint); }

.lab-date-row {
  display: flex; align-items: center; gap: 12rpx;
  min-height: 46px; margin-top: 14rpx; padding: 0 8rpx;
}
.lab-date-t { flex: 1; font: 400 max(23rpx, 11px)/1.3 var(--sans); color: var(--muted); }
.lab-date-v { font: 500 max(24rpx, 11px)/1.3 var(--sans); color: var(--ink); font-variant-numeric: tabular-nums; }

.lab-acts { display: flex; gap: 12rpx; margin-top: 12rpx; }
.lab-btn {
  box-sizing: border-box;
  flex: 1; min-height: 46px; display: flex; align-items: center; justify-content: center;
  border-radius: var(--r-pill);
  font: 500 max(24rpx, 11px)/1 var(--serif);
}
.lab-btn.ghost { box-shadow: inset 0 0 0 2rpx var(--line); color: var(--muted); background: transparent; }
.lab-btn.solid { background: var(--rust); color: #fff; }
.lab-btn:active { transform: scale(.98); }
.lab-note {
  display: block; margin-top: 12rpx; text-align: center;
  font: 400 max(22rpx, 11px)/1.45 var(--sans); color: var(--faint);
}

.visit-card { padding: 16rpx; border-radius: var(--r-card); }
.visit-row { display: flex; gap: 12rpx; margin-bottom: 12rpx; }
.visit-row:last-child { margin-bottom: 0; }
.visit-tip { display: block; padding: 8rpx 4rpx 0; font: 400 max(20rpx, 11px)/1.4 var(--sans); color: var(--faint); }

/* 复查倒计时：一直挂在顶部，剩 3 天转红 */
.recheck {
  display: flex; align-items: center; justify-content: space-between; gap: 16rpx;
  margin: 12rpx 0 8rpx; padding: 20rpx 24rpx;
  border-radius: var(--r-card); border: 2rpx solid var(--line);
  background: rgba(126, 200, 184, .10);
}
.recheck.soon { border-color: var(--rust); background: var(--rust-soft); }
.rc-l { display: flex; flex-direction: column; gap: 4rpx; min-width: 0; }
.rc-num { font: 600 max(28rpx, 12px)/1.2 var(--serif); color: var(--ink); }
.recheck.soon .rc-num { color: var(--rust-deep); }
.rc-sub{ font: 400 max(22rpx, 11px)/1.3 var(--sans); color: var(--muted);   white-space: normal; overflow-wrap: anywhere; }
.rc-r { display: flex; flex-direction: column; align-items: flex-end; gap: 6rpx; flex: none; }
.rc-date { font: 500 max(22rpx, 11px)/1 var(--mono); color: var(--faint); }
.rc-call {
  font: 500 max(22rpx, 11px)/1 var(--sans); color: var(--rust);
  padding: 8rpx 18rpx; border: 2rpx solid var(--rust-soft); border-radius: var(--r-pill);
}

/* 自由备注 */
.note-card { padding: 20rpx 24rpx; border-radius: var(--r-card); }
.note-area {
  width: 100%; min-height: 88rpx;
  font: 400 max(26rpx, 11px)/1.6 var(--sans); color: var(--ink);
  background: transparent;
}
.note-thumb-wrap { position: relative; margin-top: 12rpx; width: 180rpx; height: 180rpx; }
.note-thumb { width: 180rpx; height: 180rpx; border-radius: var(--r-input); }
.note-thumb-x {
  position: absolute; top: -10rpx; right: -10rpx;
  width: 40rpx; height: 40rpx; border-radius: 50%;
  background: var(--rust); color: #fff; font: 500 max(26rpx, 11px)/40rpx var(--sans); text-align: center;
}
.note-actions { display: flex; gap: 12rpx; align-items: center; margin-top: 16rpx; }
.note-btn {
  font: 500 max(22rpx, 11px)/1 var(--sans); color: var(--muted);
  padding: 14rpx 20rpx; border: 2rpx solid var(--line); border-radius: var(--r-pill);
}
.note-save { margin-left: auto; }
.note-save.off { opacity: .38; }

/* 就诊行：复查 + 电话 */
.tl-vet-extra { display: flex; gap: 16rpx; align-items: center; margin-top: 6rpx; flex-wrap: wrap; }
.tl-recheck { font: 400 max(22rpx, 11px)/1.4 var(--sans); color: var(--rust); }
.tl-phone {
  font: 500 max(22rpx, 11px)/1.4 var(--mono); color: var(--rust);
  padding: 6rpx 16rpx; border: 2rpx solid var(--rust-soft); border-radius: var(--r-pill);
}
/* 「记医嘱 ›」：视觉高度压到和电话行一致，热区靠透明 padding 撑到 48dp
   （负 margin 只吃掉上下空白，不缩热区：46.5px - 2×13px ≈ 20px 的占位） */
.tl-rx-link {
  display: inline-flex; align-items: center; justify-content: center;
  min-height: 46.5px; min-width: 88rpx;
  margin: -13px 0; padding: 0 8rpx;
  font: 500 max(22rpx, 11px)/1.4 var(--sans); color: var(--rust);
}
.tl-rx-link:active { opacity: .6; }
.data-row.disabled { opacity: .38; }
.vital-card { padding: 20rpx 24rpx; border-radius: var(--r-card); }
.vital-row { display: flex; align-items: center; gap: 12rpx; padding: 8rpx 0; }
.vital-label { width: 96rpx; font: 400 max(24rpx, 11px)/1.3 var(--sans); color: var(--muted); flex: none; }
.vital-input {
  width: 160rpx; padding: 14rpx 16rpx; border-radius: var(--r-input);
  border: 2rpx solid var(--line); background: rgba(255,255,255,.6);
  font: 500 max(26rpx, 11px)/1 var(--mono); color: var(--ink);
}
.vital-unit { font: 400 max(22rpx, 11px)/1 var(--sans); color: var(--faint); }
.vital-range { margin-left: auto; font: 400 max(18rpx, 11px)/1 var(--sans); color: var(--faint); opacity: .8; }
.vital-actions { margin-top: 12rpx; display: flex; justify-content: flex-end; gap: 12rpx; }
/* 「记下来」是"量一下"这段唯一的出口，按 48dp 走。
   注意 .med-btn 全局还是 72rpx(≈36dp)，全线替换会动到十几处布局，
   那是另一件事——这里只保证本按钮够得着 */
.vital-actions .med-btn { height: 46.5px; min-height: 46.5px; }
/* 次要按钮：体重是"顺带记的"，不该和体征主按钮抢视线 */
.med-btn.ghost {
  background: transparent; color: var(--muted);
  border: 2rpx solid var(--line);
}

.trend-card { padding: 20rpx 24rpx; border-radius: var(--r-card); display: flex; flex-direction: column; gap: 8rpx; }

.repeat-row {
  margin-top: 16rpx; padding: 16rpx 20rpx; border-radius: var(--r-card-in);
  background: rgba(169, 80, 47, .06); display: flex; align-items: center; gap: 12rpx;
}
.repeat-t { flex: 1; font: 400 max(22rpx, 11px)/1.4 var(--sans); color: var(--rust-deep); }
.repeat-go { font: 500 max(24rpx, 12px)/1 var(--sans); color: var(--rust-deep); }

.cal-card {
  padding: 20rpx 24rpx; border-radius: var(--r-card);
  /* 底色必须是米纸。原来跟着 .glass 走（近白底），#fdfbf9 的瓦片压在白卡上
     几乎看不出格子，整块糊成"数字浮着"——账单页那张日历之所以清爽，
     就是"淡白瓦片 + 米纸底"这个对比出来的，所以这里也换成米纸。 */
  background: var(--paper);
}
.cal-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10rpx; }
.cal-title { font: 500 max(24rpx, 11px)/1.2 var(--sans); color: var(--muted); }
.cal-sub { font: 400 max(20rpx, 11px)/1 var(--sans); color: var(--faint); }

/* 月份切换：‹ 2026年12月 ›。热区 46.5px（48dp），视觉上用负外边距压回去，
   不然卡片头会被两个大按钮顶得很高。 */
.cal-month { display: flex; align-items: center; gap: 2rpx; }
.cal-month .cal-title { font: 600 max(28rpx, 13px)/1.2 var(--serif); color: var(--ink); }
.cal-nav {
  display: flex; align-items: center; justify-content: center;
  min-width: 46.5px; min-height: 46.5px; margin: -10rpx 0;
  font: 500 max(32rpx, 15px)/1 var(--serif); color: var(--muted);
}
.cal-nav:active { opacity: .5; }

/* 星期表头：和格子同宽同列，视觉上是一张表 */
.cal-week { display: grid; grid-template-columns: repeat(7, 1fr); gap: 8rpx; margin-bottom: 6rpx; }
.cal-w { text-align: center; font: 400 max(18rpx, 11px)/1 var(--sans); color: var(--faint); }

/* 和「打卡日历」「预算日历」同一套画法：淡白瓦片 + 圆角。
   两套编码互不冒充：**整块染淡锈 = 这天有记录**，**底部短横 = 今天**。
   （上一版是"数字 + 短横/圆环"，纯数字浮在米纸上，和 App 其他日历不像一张表。） */
.cal-grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 6rpx; }
.cal-day {
  position: relative;
  height: 44px;
  display: flex; align-items: center; justify-content: center;
  border-radius: var(--r-input);
  /* 和账单日历同一块色：#fdfbf9（实测像素值 253,251,249），不是半透明白 */
  background: #fdfbf9;
  -webkit-tap-highlight-color: transparent;
}
.cal-n { font: 500 max(22rpx, 11px)/1 var(--mono); color: var(--ink); }
/* 月初用来对齐星期的空位：不能有瓦片底色，否则整张表左边多出一排空格子 */
.cal-day.pad { background: transparent; }

/* 有记录：整块淡锈底 + 数字变深；记得越多底越深 */
.cal-day.has { background: var(--rust-soft); }
.cal-day.has .cal-n { color: var(--rust-deep); font-weight: 600; }
.cal-day.lv2 { background: rgba(169, 80, 47, .13); }
.cal-day.lv3 { background: rgba(169, 80, 47, .19); }

/* 今天：数字加粗 + 底部一道锈色短横 */
.cal-day.today .cal-n { font-weight: 700; }
.cal-day.today::after {
  content: ''; position: absolute; left: 50%; bottom: 5rpx;
  width: 20rpx; height: 4rpx; margin-left: -10rpx;
  border-radius: 2rpx; background: var(--rust);
}

/* 还没到的天：只调轻一点，不要淡到看不见。
   原来 16% 是给"4 周滚动窗口"用的（未来只有几天）；改成整月后大半月都是未来，
   整张表会发白，和账单那张月历就不像了。 */
.cal-day.future .cal-n { color: var(--muted); }


.filter-bar { display: flex; gap: 10rpx; padding: 4rpx 0 12rpx; flex-wrap: wrap; }
.filter-chip {
  padding: 10rpx 22rpx; border-radius: var(--r-pill);
  border: 2rpx solid var(--line); background: rgba(255,255,255,.5);
  font: 400 max(22rpx, 11px)/1 var(--sans); color: var(--muted);
}
.filter-chip.on { background: var(--rust); border-color: var(--rust); color: #fff; }

/* 医嘱用药：一行药名 + 按顿格子 + 打卡按钮 */
.med-rx-list { display: flex; flex-direction: column; gap: 12rpx; }
.med-rx-row {
  display: flex; align-items: center; gap: 16rpx;
  padding: 16rpx 18rpx; border-radius: var(--r-card-in);
  background: rgba(126,200,184,.10); border: 2rpx solid rgba(126,200,184,.30);
}
.med-rx-l { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 8rpx; }
.med-rx-name{
  font: 600 max(24rpx, 11px)/1.3 var(--sans); color: var(--ink);
    white-space: normal; overflow-wrap: anywhere;
}
.med-rx-slots { display: flex; align-items: center; gap: 14rpx; }
.med-rx-slot { display: flex; align-items: baseline; gap: 5rpx; }
.med-rx-sl { font: 500 max(20rpx, 11px)/1 var(--sans); color: var(--faint); }
.med-rx-st { font: 500 max(20rpx, 11px)/1 var(--mono); color: var(--faint); }
.med-rx-slot.done .med-rx-st { color: var(--ink); }
.med-rx-slot.due .med-rx-st, .med-rx-slot.due .med-rx-sl { color: var(--rust); }
.med-rx-slot.next .med-rx-sl { text-decoration: underline; text-underline-offset: 3px; }
.med-manual { margin-top: 18rpx; }
.med-manual-k {
  display: block; margin-bottom: 8rpx;
  font: 500 max(20rpx, 11px)/1.3 var(--sans); color: var(--faint);
}

.med-card { display: flex; gap: 12rpx; padding: 16rpx; border-radius: var(--r-card); }
.weight-card { margin-top: 12rpx; }
.med-input {
  flex: 1; padding: 16rpx 20rpx; border-radius: var(--r-input);
  border: 2rpx solid var(--line); background: rgba(255,255,255,.6);
  font: 400 max(24rpx, 11px)/1.4 var(--sans); color: var(--ink);
}
/* 占位文字：默认 #808080 在白底上只有 3.73:1，13sp 小字要 4.5:1 才达标。
   两种写法都覆盖——uni-app 有的版本把 placeholder 渲染成独立 div。 */
.med-input::placeholder { color: #6b635a; opacity: 1; }
.med-input .uni-input-placeholder { color: #6b635a; }
.med-input.uni-input .uni-input-placeholder { color: #6b635a; }
/* 复查日期选择：和输入框同高同边框，看起来是一组 */
.f-pick {
  flex: 1; display: flex; align-items: center; justify-content: space-between;
  padding: 16rpx 20rpx; border-radius: var(--r-input);
  border: 2rpx solid var(--line); background: rgba(255,255,255,.6);
  font: 400 max(24rpx, 11px)/1.4 var(--sans); color: var(--ink);
}
.pick-arrow { color: var(--caret); font-size: var(--caret-size); }
.med-btn {
  /* 72rpx 在 411dp 屏上只有 36dp，不到 48dp 的最小热区。
     这个类是"记一笔"的主按钮（喂药/就诊/体征/笔记四处共用），点不中最气人。 */
  flex: none; padding: 0 36rpx; height: 46.5px; min-height: 46.5px; display: flex; align-items: center;
  border-radius: var(--r-pill); background: var(--rust); color: #fff;
  font: 500 max(24rpx, 11px)/1 var(--serif);
}

.tl-empty { padding: 40rpx 0; text-align: center; font: 400 max(24rpx, 11px)/1.4 var(--sans); color: var(--faint); }
.tl-group { margin-top: 8rpx; }
.tl-day {
  display: flex; align-items: center; gap: 10rpx;
  min-height: 46.5px; padding: 8rpx 0;
}
/* 日期头是开关：› 旋转给出方向感，整行 48dp 高才好按。
   字号给到 14px：12px 的 › 在真机上缩成一个点，用户看不出这里能点。 */
.tl-day-go { flex: none; margin-right: 4rpx; }
.tl-day-t { font: 500 max(26rpx, 11px)/1.2 var(--serif); color: var(--ink); }
.tl-day-n { font: 400 max(20rpx, 11px)/1 var(--sans); color: var(--faint); }
.tl-list { overflow: hidden; }
.tl-row { display: flex; align-items: flex-start; gap: 12rpx; padding: 12rpx 0; }
/* 聚合展开的明细缩进一档 + 左侧细线，表明显细属于上面那条聚合 */
.tl-row.sub { position: relative; padding-left: 22rpx; }
.tl-row.sub::before {
  content: ''; position: absolute; left: 6rpx; top: 0; bottom: 0;
  width: 2rpx; background: var(--line);
}
/* 聚合行：和普通行同一套结构，只把右侧时间换成次数，读起来是"一天的量" */
.tl-agg:active { background: rgba(169, 80, 47, .05); }
.tl-agg-n {
  flex: none; font: 600 max(22rpx, 11px)/1 var(--mono); color: var(--rust);
  font-variant-numeric: tabular-nums;
}
.tl-dot { width: 14rpx; height: 14rpx; border-radius: 50%; background: var(--rust); margin-top: 10rpx; flex: none; }
.tl-dot.daily { background: var(--faint); }
.tl-main { flex: 1; }
.tl-t { display: block; font: 400 max(24rpx, 11px)/1.4 var(--sans); color: var(--ink); }
.tl-detail { display: block; margin-top: 2rpx; font: 400 max(20rpx, 11px)/1.4 var(--sans); color: var(--muted); }
.tl-note { display: block; margin-top: 2rpx; font: 400 max(20rpx, 11px)/1.4 var(--sans); color: var(--faint); }
.tl-photo {
  width: 128rpx; height: 128rpx; margin-top: 10rpx;
  border-radius: var(--r-input); background: var(--line);
}
/* 今日速览：一行说清"今天记了什么"，点一下跳到时间线今天那段
   类名别叫 .today —— 日历格子上也有个 .today（.cal-day.today 标"今天"），
   同名会让日历那格套上这块的青色底和描边（曾经被误判成 WebView 焦点高亮）。 */
/* 医嘱观察进度：锈红调，和"提醒你今天要盯什么"的语气一致；不闪不响 */

.day-brief {
  display: flex; align-items: center; gap: 12rpx;
  margin: 10rpx 0 6rpx; padding: 18rpx 22rpx;
  border-radius: var(--r-card-in);
  background: rgba(126,200,184,.10); border: 2rpx solid rgba(126,200,184,.28);
}
.day-brief-k { font: 500 max(20rpx, 11px)/1 var(--mono); color: #35706a; flex: none; letter-spacing: 1rpx; }
.day-brief-v{ flex: 1; min-width: 0; font: 400 max(24rpx, 11px)/1.3 var(--sans); color: var(--ink);
    white-space: normal; overflow-wrap: anywhere; }
.day-brief-go { font: 400 var(--caret-size)/1 var(--sans); color: var(--caret); flex: none; }

/* 折叠组：一行标题 + 展开内容。
   收起时只占一行，但标题必须写清"里面有什么、几项"——
   只写"更多"的折叠等于把功能藏起来（mystery meat）。 */
.fold { margin: 24rpx 0 4rpx; }
/* ===== 记录段内的小折叠（喂药 / 就诊 / 体征）===== */
/* 一行标题 + 摘要 + 箭头，48dp 触控；摘要让人不展开也知道上次记了什么 */
.sub-fold {
  min-height: 52px; display: flex; align-items: center; gap: 16rpx;
  padding: 0 10rpx; margin: 6rpx 0 2rpx;
  border-bottom: 2rpx solid rgba(0, 0, 0, .05);
  transition: background .16s ease;
}
.sub-fold:active { background: rgba(169, 80, 47, .05); }
.sub-l { flex: 1; display: flex; flex-direction: column; gap: 4rpx; min-width: 0; }
.sub-t { font: 500 max(26rpx, 13px)/1.2 var(--serif); color: var(--ink); }
.sub-s{
  font: 400 max(22rpx, 11px)/1.3 var(--sans); color: var(--faint);
  white-space: normal; overflow-wrap: anywhere;  
}
.sub-go { flex: none; margin-left: 4rpx; }
.sub-fold.open .sub-go::before { border-color: var(--rust-deep); }

/* 展开/收起
   为什么用包装层而不是 <transition>：uni-app H5 下 <transition> 的类不会被注入，
   实测 max-height 一直是 none，等于没动画。这里让包装层常驻、只过渡高度，
   DOM 不销毁 —— 输入框里填了一半的内容不会因为收起而丢。
   max-height 取 560px（比最高的体征卡略大），过渡前段就走完真实高度。 */
.sub-wrap {
  max-height: 0; overflow: hidden; opacity: 0;
  transition: max-height .3s cubic-bezier(.22, 1, .36, 1), opacity .22s ease;
}
.sub-wrap.open { max-height: 560px; opacity: 1; }

.fold-head {
  display: flex; align-items: center; gap: 14rpx;
  padding: 22rpx 24rpx; border-radius: var(--r-card);
  background: rgba(255,255,255,.55); border: 2rpx solid var(--line);
}
.fold-head:active { transform: scale(.995); }
.fold-l { flex: 1; min-width: 0; }
.fold-t { display: block; font: 600 max(28rpx, 12px)/1.2 var(--serif); color: var(--ink); }
.fold-s { display: block; margin-top: 3rpx; font: 400 max(20rpx, 11px)/1.4 var(--sans); color: var(--faint); }
.fold-n { font: 400 max(20rpx, 11px)/1 var(--mono); color: var(--faint); flex: none; }
.fold-go { flex: none; margin-left: 4rpx; }

.data-card { padding: 8rpx 24rpx 16rpx; border-radius: var(--r-card); }
.data-row { display: flex; align-items: center; gap: 12rpx; padding: 20rpx 0; border-bottom: 2rpx solid var(--line); }
.data-row:last-of-type { border-bottom: none; }
.data-l { flex: 1; }
.data-t { display: block; font: 500 max(26rpx, 11px)/1.3 var(--sans); color: var(--ink); }
.data-s { display: block; margin-top: 2rpx; font: 400 max(20rpx, 11px)/1.4 var(--sans); color: var(--faint); }
.data-go { font: 400 var(--caret-size)/1 var(--sans); color: var(--caret); }
.danger-row-data .data-t { color: var(--rust); }
.data-count { display: block; padding-top: 12rpx; font: 400 max(20rpx, 11px)/1.4 var(--sans); color: var(--faint); }
/* 备份提醒：不吓人，但要在"管理数据"这个语境里说清楚 */
.data-backup {
  margin-top: 10rpx; padding: 16rpx 18rpx;
  border-radius: var(--r-card-in);
  background: rgba(169, 80, 47, .055);
  border-left: 4rpx solid rgba(169, 80, 47, .35);
}
.data-backup-t {
  font: 400 max(21rpx, 11px)/1.5 var(--sans); color: var(--muted);
}

/* 档案段顶部的摘要卡：底色/边线用全局 .glass，间距和行排布与 .data-card 同族，
   不另起一套视觉。整卡可点，min-height 46.5px 实测 = 48dp */
.arch-card {
  display: block; margin-bottom: 20rpx; padding: 20rpx 24rpx 18rpx;
  min-height: 46.5px; border-radius: var(--r-card);
}
.arch-card:active { transform: scale(.995); }
.arch-hd { display: flex; align-items: baseline; gap: 10rpx; }
.arch-t { flex: 1; min-width: 0; font: 600 max(26rpx, 11px)/1.3 var(--serif); color: var(--ink); }
.arch-n { flex: none; font: 400 max(20rpx, 11px)/1 var(--mono); color: var(--faint); }
.arch-go { flex: none; font: 400 var(--caret-size)/1 var(--sans); color: var(--caret); }
.arch-rows { display: flex; flex-direction: column; gap: 6rpx; margin-top: 12rpx; }
.arch-row { display: flex; align-items: baseline; gap: 8rpx; }
.arch-name { font: 400 max(22rpx, 11px)/1.4 var(--sans); color: var(--faint); }
.arch-v { font: 500 max(24rpx, 12px)/1.2 var(--mono); color: var(--ink); }
.arch-u { font: 400 max(20rpx, 11px)/1 var(--mono); color: var(--faint); }
.arch-meta { display: block; margin-top: 8rpx; font: 400 max(20rpx, 11px)/1.4 var(--sans); color: var(--faint); }

/* 长按提示紧贴筛选条：原来在时间线末尾，19 条时要滑 1.6 屏才看得到 */
.tl-hint-row { display: flex; justify-content: flex-end; padding: 0 2rpx 8rpx; }
.tl-hint { font: 400 max(20rpx, 11px)/1.4 var(--sans); color: var(--faint); opacity: .85; }
.tl-time { font: 400 max(20rpx, 11px)/1 var(--mono); color: var(--faint); }
/* 撤销条：深色浮在底部，跟米纸界面拉开对比，一眼看到「撤销」在哪 */
/* 回到顶部：48dp 圆形，避开底部 tabBar 与撤销条（撤销条 bottom 48rpx 高 52px） */
.back-top {
  position: fixed; right: 32rpx; bottom: 180rpx; z-index: 28;
  width: 46.5px; height: 46.5px; border-radius: 50%;
  display: flex; align-items: center; justify-content: center;
  background: rgba(255, 255, 255, .94);
  border: 2rpx solid var(--line);
  box-shadow: 0 6rpx 20rpx rgba(0, 0, 0, .12);
  animation: undo-in .2s cubic-bezier(.22, 1, .36, 1) both;
}
.back-top:active { transform: scale(.94); }
.back-top text { font: 600 max(26rpx, 12px)/1 var(--sans); color: var(--rust); }

.wiki-hint { display: flex; align-items: center; justify-content: space-between; margin: 0 0 18rpx; padding: 18rpx 24rpx; border-radius: 16rpx; background: rgba(169, 80, 47, .07); border: 2rpx solid rgba(169, 80, 47, .28); }
.wiki-hint-t { font: 600 max(24rpx, 11px)/1.4 var(--sans); color: var(--rust-deep); }
.wiki-hint-go { font: 700 30rpx/1 var(--sans); color: var(--rust-deep); }
.undo-bar {
  position: fixed; left: 32rpx; right: 32rpx; bottom: 48rpx; z-index: 30;
  display: flex; align-items: center; gap: 16rpx;
  min-height: 52px; padding: 0 12rpx 0 24rpx;
  border-radius: var(--r-pill);
  background: rgba(33, 30, 26, .93);
  box-shadow: 0 10rpx 30rpx rgba(0, 0, 0, .2);
  animation: undo-in .22s cubic-bezier(.22, 1, .36, 1) both;
}
@keyframes undo-in {
  from { opacity: 0; transform: translateY(14rpx); }
  to { opacity: 1; transform: translateY(0); }
}
.undo-t { flex: 1; font: 400 max(24rpx, 12px)/1.3 var(--sans); color: #fff; }
.undo-btn {
  /* 48px 无边框撑高，实测即 48dp */
  flex: none; min-height: 48px; display: flex; align-items: center;
  padding: 0 20rpx; border-radius: var(--r-pill);
  font: 600 max(24rpx, 12px)/1 var(--sans); color: #ffd9c2;
}
.undo-btn:active { opacity: .65; }

.foot-space { height: 120rpx; }

/* 原来是 900，低于 uni tabbar 的 998，全屏报告会被底部导航栏压住。
   与 profile 的 .viewer 统一到 1100。 */
/* ===== 换一只（自绘面板） =====
   不用系统 showActionSheet：实测在那套 WebView 里点选项会静默关闭、回调不触发。
   面板比下拉菜单还多一个好处——能写出每只猫记了多少天。 */
/* ===== 导出方式（自绘，跟换猫面板同一套视觉） ===== */
.act-mask {
  position: fixed; inset: 0; z-index: 960;
  background: rgba(28, 24, 20, .42);
  display: flex; align-items: flex-end; justify-content: center;
  padding: 48rpx 32rpx calc(48rpx + env(safe-area-inset-bottom));
  animation: pet-fade .18s ease both;
}
.act-card {
  width: 100%; max-width: 640rpx;
  background: var(--paper); border-radius: var(--r-card);
  padding: 12rpx 16rpx 8rpx;
  box-shadow: 0 16rpx 48rpx rgba(0, 0, 0, .18);
  animation: act-up .22s cubic-bezier(.22, 1, .36, 1) both;
}
@keyframes act-up { from { transform: translateY(20rpx); } to { transform: translateY(0); } }
.act-row {
  display: flex; flex-direction: column; gap: 3rpx;
  padding: 18rpx 12rpx; min-height: 46.5px; border-radius: var(--r-card-in);
}
.act-row:active { background: rgba(169, 80, 47, .06); }
.act-t { font: 500 max(28rpx, 13px)/1.25 var(--serif); color: var(--ink); }
.act-s { font: 400 max(21rpx, 11px)/1.35 var(--sans); color: var(--faint); }
.act-cancel {
  display: flex; align-items: center; justify-content: center;
  min-height: 46.5px; margin-top: 6rpx;
  border-top: 2rpx solid var(--line);
}
.act-cancel text { font: 500 max(24rpx, 11px)/1 var(--sans); color: var(--muted); }

.pet-mask {
  position: fixed; inset: 0; z-index: 950;
  background: rgba(28, 24, 20, .42);
  display: flex; align-items: center; justify-content: center;
  padding: 48rpx;
  animation: pet-fade .18s ease both;
}
@keyframes pet-fade { from { opacity: 0; } to { opacity: 1; } }
.pet-card {
  width: 100%; max-width: 560rpx;
  background: var(--paper); border-radius: var(--r-card);
  padding: 28rpx 24rpx 18rpx;
  box-shadow: 0 16rpx 48rpx rgba(0, 0, 0, .18);
  animation: pet-up .22s cubic-bezier(.22, 1, .36, 1) both;
}
@keyframes pet-up { from { transform: translateY(16rpx); } to { transform: translateY(0); } }
.pet-hd {
  display: block; padding: 0 8rpx 12rpx;
  font: 600 max(24rpx, 11px)/1.2 var(--sans); color: var(--faint);
}
/* 每行 48dp：切错猫的代价是看到别人的病历，不能点空 */
.pet-row {
  display: flex; align-items: center; gap: 12rpx;
  min-height: 46.5px; padding: 10rpx 8rpx;
  border-radius: var(--r-card-in);
}
.pet-row:active { background: rgba(169, 80, 47, .06); }
.pet-row.on { background: rgba(169, 80, 47, .08); }
.pet-row-l { flex: 1; min-width: 0; }
.pet-n{
  display: block; font: 500 max(30rpx, 13px)/1.3 var(--serif); color: var(--ink);
  white-space: normal; overflow-wrap: anywhere;  
}
.pet-s { display: block; margin-top: 2rpx; font: 400 max(21rpx, 11px)/1.3 var(--sans); color: var(--faint); }
.pet-ck { flex: none; font: 600 max(26rpx, 12px)/1 var(--sans); color: var(--rust); }
.pet-cancel {
  display: flex; align-items: center; justify-content: center;
  min-height: 46.5px; margin-top: 10rpx;
  border-top: 2rpx solid var(--line);
}
.pet-cancel text { font: 500 max(24rpx, 11px)/1 var(--sans); color: var(--muted); }

.rep-mask {
  position: fixed; inset: 0; z-index: 1100; background: rgba(28,24,20,.55);
  display: flex; align-items: center; justify-content: center; padding: 40rpx;
}
.rep-wrap { width: 100%; max-height: 90vh; display: flex; flex-direction: column; gap: 16rpx; }
.rep-img { width: 100%; border-radius: var(--r-card); background: var(--paper); }
/* 提示压在图下面、按钮上面：不抢眼，但发之前一定看得到 */
.rep-hint {
  display: block; text-align: center;
  font: 400 max(21rpx, 11px)/1.45 var(--sans); color: rgba(255, 255, 255, .82);
}
.rep-actions { display: flex; gap: 16rpx; }
.rep-btn {
  box-sizing: border-box;
  flex: 1; height: var(--tap-secondary); display: flex; align-items: center; justify-content: center;
  border-radius: var(--r-pill); background: var(--rust); color: #fff; font: 500 max(26rpx, 11px)/1 var(--serif);
}
.rep-btn.ghost { background: rgba(255,255,255,.92); color: var(--ink); }
</style>
