<template>
  <view class="page">
    <!-- 原刊头（品牌 · 主笔 · 期号）已删：与导航栏标题重复，期号是假数据 -->

    <!-- 原来这里还有一个「RECORD / 记录」大标题，与导航栏重复且吃掉近百 px，已去掉 -->

    <!-- ============ 内容 ============ -->
    <scroll-view scroll-y class="content" :scroll-into-view="scrollTo">
      <!-- ① 认识天数：一行安静的字，不再是"亲密度/连续天数"的成绩单 -->
      <!-- 多猫时把猫名写在这一行：切猫之后如果这页不标名字，
           用户看到 0 条提醒会以为数据被清了（实测踩过一次，以为是 bug） -->
      <view class="relation-bar">
        <text v-if="multiPet && catName" class="relation-pet">{{ catName }} ·</text>
        <text class="relation-line">{{ $t('galleryIn.t101', [knownDays]) }}</text>
      </view>

      <!-- 两个分段：待办（今天要做什么）/ 记录（这几天记了什么）。
           原来这两件事混在一屏：提醒在上、医嘱在中、时间线在另一个页面的第三段，
           用户记完一条回来找不到。 -->
      <view class="seg-bar" role="tablist">
        <view class="seg-item" :class="{ on: seg === 'todo' }" role="tab" :aria-selected="seg === 'todo'"
          @tap="segSwitch('todo')"><text>{{ $t('galleryIn.tabTodo') }}</text></view>
        <view class="seg-item" :class="{ on: seg === 'records' }" role="tab" :aria-selected="seg === 'records'"
          @tap="segSwitch('records')"><text>{{ $t('galleryIn.tabRecords') }}</text></view>
      </view>

      <!-- P0-5：健康记录入口提到一级可见。原来它叫「记观察」、只在医嘱标题行和 ＋ 菜单里，
           新用户根本不知道「十秒记今天」才是这个 App 最该每天用的东西。 -->
      <view class="health-card hc-entry" @tap="goHealthRecord" role="button" :aria-label="$t('gallery.healthEntryT')">
        <view class="hc-entry-main">
          <text class="hc-entry-t">{{ $t('gallery.healthEntryT') }}</text>
          <text class="hc-entry-s">{{ $t('gallery.healthEntryS') }}</text>
        </view>
        <view class="hc-entry-r">
          <text class="hc-entry-c">{{ $t('gallery.healthEntryCta') }}</text>
          <text class="hc-entry-go">{{ $t('gallery.healthEntryGo') }} ›</text>
        </view>
      </view>

      <view v-if="seg === 'todo'">

      <!-- 空状态由日程卡自己承担（「眼下没有待办 · 记下第一件事」），
           这里不再重复一遍「还没有记录」—— 同一件事说两次反而显得页面空 -->
        <!-- ① 它盯着的日子：从「档案」页的日程分段整块搬过来。
             原来 TO DO 和它是同一份数据（都过 isPendingReminder），
             所以这里只留一套，用日程版的展示 —— 带分类图标、重复标签、可编辑、可加。 -->
        <view class="block-head">
          <text class="block-en">{{ $t('eyebrow.reminders') }}</text>
          <text class="block-title">{{$t('gallery.t01')}}</text>
          <text v-if="todoList.length" class="block-count">{{ $t('galleryIn.t102', [todoList.length]) }}</text>
          <view class="head-gap"></view>
          <view class="add-pill" :aria-label="$t('a11y.addReminder')" @tap="openAdd"><text>{{$t('gallery.t02')}}</text></view>
        </view>

        <!-- 通知被系统关掉时，到点提醒不会响。这里明说，并给一条能点的出口——
             1.0.0 的教训：用户设了提醒、锁屏什么都没发生，还以为 App 骗人。 -->
        <!-- P0-6：还没建任何提醒时别先挂「未允许精确闹钟 · 提醒可能晚几分钟」——等真的有提醒了再提醒权限 -->
        <view v-if="warnTextKey && todoList.length" class="rem-warn" @tap="goNotifySettings">
          <text class="rem-warn-t">{{ $t(warnTextKey) }}</text>
          <text class="rem-warn-go">{{ $t('remNotify.t02') }}</text>
        </view>
        <!-- 老版本百科一打开 L1 词条就自动记了急症待办：给用户一次清理/保留的选择，不默默删 -->
        <view v-if="wikiAutoClean.length" class="rem-warn rem-clean">
          <text class="rem-warn-t">{{ $t('galleryIn.wikiAutoClean', [String(wikiAutoClean.length)]) }}</text>
          <text class="rem-clean-act" @tap.stop="cleanWikiAutoTodos">{{ $t('galleryIn.wikiAutoCleanGo') }}</text>
          <text class="rem-clean-keep" @tap.stop="keepWikiAutoTodos">{{ $t('galleryIn.wikiAutoCleanKeep') }}</text>
        </view>

        <view class="rem-block">
          <view
            v-for="r in soonList" :key="r.id"
            class="rem-row" :class="{ important: r.important }"
            @tap="openEdit(r)"
          >
            <text class="rem-icon" aria-hidden="true">{{ reminderIcon(r) }}</text>
            <view class="rem-body">
              <view class="rem-title-row">
                <text v-if="r.important" class="rem-star" :aria-label="$t('a11y.important')">★</text>
                <text class="rem-title">{{ r.title }}</text>
              </view>
              <text v-if="r.source === 'wiki' && r.entryId" class="rem-wiki" @tap.stop="openWiki(r)">{{ $t('galleryIn.fromWiki') }}</text>
              <view v-if="hasRemMeta(r)" class="rem-meta">
                <!-- 医嘱派生的待办标题里已经写了「吃药 / 复诊」，再挂一个同名标签
                     就是同一件事说两遍（截图里「复诊」下面还有个「复诊」） -->
                <text v-if="r.category && r.category !== 'other' && r.source !== 'rx'" class="rem-tag">{{ $t('remCat.' + r.category) }}</text>
                <text v-if="repeatTagKey(r)" class="rem-tag">{{ $t(repeatTagKey(r)) }}</text>
                <text v-if="r.until" class="rem-tag">{{ $t('galleryIn.t103', [untilLabel(r)]) }}</text>
                <text v-if="r.advance" class="rem-tag">{{ $t('galleryIn.t104', [r.advance]) }}</text>
              </view>
            </view>
            <text class="rem-time">{{ shortTime(r.timeText) }}</text>
            <view class="rem-check" @tap.stop="doneReminder(r)" role="button" :aria-label="$t('a11y.markDone')">✓</view>
          </view>

          <view v-if="!todoList.length" class="rem-empty">
            <text>{{$t('gallery.t03')}}</text>
            <view class="rem-empty-btn" @tap="openAdd">{{ $t('gallery.t24') }}</view>
          </view>

          <!-- 最近 7 天没有要做的事，但远期还有：说出来，别让人以为列表空了 -->
          <view v-else-if="!soonList.length" class="rem-soon-empty">
            <text>{{ $t('gallery.remSoonEmpty') }}</text>
          </view>

          <!-- 远期提醒折叠：条数 + 最早那天。折叠头本身就把"这些还早"说清楚了 -->
          <block v-if="laterList.length">
            <view class="rem-later-head" @tap="laterOpen = !laterOpen" role="button" :aria-expanded="laterOpen">
              <text class="rem-later-t">{{ $t('gallery.remLater', [String(laterList.length)]) }}</text>
              <text class="rem-later-d">{{ laterFirstLabel }}</text>
              <view class="chev rem-later-chev" :class="{ on: laterOpen }" aria-hidden="true" />
            </view>
            <view v-if="laterOpen" class="rem-later-body">
              <view
                v-for="r in laterList" :key="r.id"
                class="rem-row" :class="{ important: r.important, 'is-later': true }"
                @tap="openEdit(r)"
              >
                <text class="rem-icon" aria-hidden="true">{{ reminderIcon(r) }}</text>
                <view class="rem-body">
                  <view class="rem-title-row">
                    <text v-if="r.important" class="rem-star" :aria-label="$t('a11y.important')">★</text>
                    <text class="rem-title">{{ r.title }}</text>
                  </view>
                  <text v-if="r.source === 'wiki' && r.entryId" class="rem-wiki" @tap.stop="openWiki(r)">{{ $t('galleryIn.fromWiki') }}</text>
                  <view v-if="hasRemMeta(r)" class="rem-meta">
                    <text v-if="r.category && r.category !== 'other' && r.source !== 'rx'" class="rem-tag">{{ $t('remCat.' + r.category) }}</text>
                    <text v-if="repeatTagKey(r)" class="rem-tag">{{ $t(repeatTagKey(r)) }}</text>
                  </view>
                </view>
                <text class="rem-time">{{ shortTime(r.timeText) }}</text>
                <view class="rem-check" @tap.stop="doneReminder(r)" role="button" :aria-label="$t('a11y.markDone')">✓</view>
              </view>
            </view>
          </block>

          <view class="done-head" @tap="showDone = !showDone" :aria-expanded="showDone">
            <text class="done-label">{{ $t('galleryIn.t105', [doneCount]) }}</text>
            <view class="chev done-arrow" :class="{ on: showDone }" aria-hidden="true" />
          </view>
          <view v-if="showDone" class="done-list">
            <view v-if="!doneCount" class="done-empty">{{ $t('gallery.t25') }}</view>
            <view v-for="r in doneList" :key="r.id" class="rem-row done-row">
              <view class="rem-main">
                <text class="rem-icon">✓</text>
                <text class="rem-title">{{ r.title }}</text>
                <text class="rem-time">{{ shortTime(r.timeText) }}</text>
              </view>
              <view class="rem-acts">
                <view class="act del" @tap="removeReminder(r)">{{ $t('gallery.t26') }}</view>
              </view>
            </view>
          </view>

          <view class="card-foot">{{ $t('gallery.t27') }}</view>
        </view>

        <!-- ③ 医嘱卡片：排在日程后面 —— 日程是每天要看的，医嘱是查资料时才翻的。
             标题原来固定是「未写日期 · 用户自行录入 · 未经核验」，
             两张卡片长得一模一样；现在改成说内容（医院 / 药名 / 录入时间）。 -->
        <!-- 医嘱标题行只留「＋ 记医嘱」：「记观察」已经搬到下面观察摘要卡自己身上
             （两个动作挤在一行时，用户容易在错误的入口点错东西） -->
        <view class="rx-head">
          <text class="block-en">{{ $t('eyebrow.prescription') }}</text>
          <text class="block-title">{{$t('gallery.t04')}}</text>
          <!-- 两个记录入口并排：记医嘱（医生开了单子）和记观察（出现异常）。
               它们是这一页最常做的两件事，放同一行比分散到两张卡上更好找。
               **空态也显示**：之前空态只在下面那张卡放一个「＋记医嘱」，
               导致没有医嘱的用户在这一屏根本看不到「记观察」入口。
               空态卡里那个重复按钮已经删掉了。 -->
          <view class="rx-acts">
            <view class="add-pill" :aria-label="$t('a11y.addPrescription')" @tap="goNewRx"><text>{{$t('gallery.t05')}}</text></view>
            <view class="add-pill" :aria-label="$t('a11y.addHealthLog')" @tap="goHealthRecord"><text>{{ $t('gallery.t32') }}</text></view>
          </view>
        </view>
        <!-- 观察记录摘要：光有一个「观察记录」按钮，用户记完回到这一页什么都看不到，
             等于把记录藏进了另一个页面。这里给一张卡，说清"记了多少、最近什么情况"，
             有危险信号也在这里露一句（风险信息不能只活在二级页）。 -->
        <!-- 卡整体不再是一个大按钮：里面还有一个「记观察」按钮，
             按钮套按钮在无障碍上是错的，而且点空白处会跳「今天」、
             点药丸跳「记录」——两个区域重叠，用户会以为点错了。
             现在拆成三个可点区域：标题行 + 简报区（都去健康页）、药丸（去记录段）。 -->
        <view v-if="healthCard" class="health-card glass">
          <view class="hc-top">
            <view class="hc-hit" @tap="goHealth" role="button" :aria-label="$t('gallery.healthSummary')">
              <text class="hc-title">{{ $t('gallery.healthSummary3d') }}</text>
              <text class="hc-count">{{ $t('gallery.healthCount3d', [healthCard.count]) }}</text>
              <text class="hc-go" aria-hidden="true">›</text>
            </view>
            <!-- 「记观察」入口已挪到上方标题行，与「记医嘱」并排：
                 同一页两个同样的按钮会让用户犹豫点哪个 -->
          </view>
          <view class="hc-body" @tap="goHealth" role="button" :aria-label="$t('gallery.healthSummary')">
            <text class="hc-brief">{{ healthCard.brief }}</text>
            <view v-if="healthCard.danger" class="hc-danger" :class="healthCard.dangerLevel">
              <text class="hc-dot" aria-hidden="true">!</text>
              <text class="hc-dtext">{{ healthCard.danger }}</text>
              <text v-if="healthCard.dangerOn" class="hc-don">{{ healthCard.dangerOn }}</text>
            </view>
          </view>
        </view>

        <!-- 疗程复盘：用药之后的症状比用药前多了还是少了。
             这是"继续观察"还是"回医院"唯一的本地依据，所以放在医嘱列表正上方、
             观察摘要之后——先看记了什么，再看这几天的走势。
             只出结论不做动作：不弹窗、不进通知、不给按钮。 -->
        <view v-if="rxReviewCard" class="rx-review glass">
          <text class="rr-title">{{ rxReviewCard.title }}</text>
          <text class="rr-text">{{ rxReviewCard.text }}</text>
        </view>

        <view v-if="rxList.length" class="rx-list">
          <!-- id 给 scroll-into-view 用：刚存完的那张要能滚出来；
               长按直接进编辑，省掉"点卡 → 弹层 → 改一下"两步 -->
          <view
            v-for="p in rxList" :key="p.id" :id="'rxrow-' + p.id"
            class="rx-row" :class="{ flash: rxFlashId === p.id }"
            :aria-label="rxTitle(p)"
            @tap="openRx(p)" @longpress="editRxDirect(p)"
          >
            <view class="rx-main">
              <view class="rx-trow">
                <text class="rx-t">{{ rxTitle(p) }}</text>
                <text class="rx-badge" :class="{ photo: p.source === 'photo' }">{{ rxSourceBadge(p) }}</text>
              </view>
              <!-- 第二行说清两件事：今天喂了几次、疗程走到第几天。
                   疗程结束后只说「疗程已结束」，不再挂着「今天还没喂」 -->
              <!-- 按顿显示，不再是「今天已喂 1 次」：1 次是哪顿看不出来，
                   而用户站在猫面前问的就是"今晚喂了没"。已喂显示实际时刻。 -->
              <!-- 条件里必须带上 doseText：非每日频次（每月一次）没有按顿标签，
                   只写 slots.length 会让这种卡的状态行整行不渲染，
                   结果「大宠爱 每月 1 次」在卡面上一个字都不显示。 -->
              <view v-if="rxLineOf(p).done || rxLineOf(p).slots.length || rxLineOf(p).doseText || rxLineOf(p).courseText" class="rx-srow">
                <text v-if="rxLineOf(p).done" class="rx-s rx-ended">{{ $t('gallery.rxDone') }}</text>
                <view v-else-if="rxLineOf(p).slots.length" class="rx-slots">
                  <view
                    v-for="(sl, si) in rxLineOf(p).slots" :key="si"
                    class="rx-slot" :class="{ done: sl.at, due: sl.due, next: sl.next }"
                  >
                    <text class="rx-slot-l">{{ slotLabel(sl.hour) }}</text>
                    <text v-if="sl.at" class="rx-slot-t">{{ clockOf(sl.at) }}</text>
                    <text v-else-if="sl.due" class="rx-slot-t">{{ $t('gallery.rxSlotNotYet') }}</text>
                    <text v-else class="rx-slot-t">—</text>
                  </view>
                </view>
                <!-- 非每日频次（每月一次）没有按顿标签，但频次必须露出来。
                     按顿化时这里被替换成了 slots 分支，doseText 一度只有数据没有出口。 -->
                <text v-else-if="rxLineOf(p).doseText" class="rx-s">{{ rxLineOf(p).doseText }}</text>
                <text v-if="rxLineOf(p).courseText" class="rx-course">{{ rxLineOf(p).courseText }}</text>
              </view>
              <!-- 第三行保留原来的卡面元信息（吃药时间 · 条数 · 核对状态）。
                   它不能因为加了状态行就被顶掉：「待你核对」是这张卡靠不靠得住的信号 -->
              <text class="rx-meta">{{ rxMeta(p) }}</text>
            </view>
            <!-- 行内直接打卡：一天三次的路径从"点开 → 滑到底 → 点喂了"缩成一步。
                 .stop 是必需的，否则会顺带把详情抽屉也打开 -->
            <view v-if="rxLineOf(p).canMark" class="rx-given-row" role="button"
              :aria-label="$t('gallery.t14') + ' · ' + rxTitle(p)"
              @tap.stop="markGivenRow(p)"><text>{{ $t('gallery.t14') }}</text></view>
            <text class="rx-go">›</text>
          </view>
        </view>
        <!-- 空态只留说明，不再放按钮：右上角「记医嘱 / 记观察」一直在，
             同一张卡里放两遍同一个入口，只会让人以为它们不一样 -->
        <view v-else class="rx-empty">
          <text>{{$t('gallery.rxEmptyBody')}}</text>
        </view>

        <!-- ③ 对话录像：有录像才出现。新用户不需要先知道「这里什么都没有」 -->
        <block v-if="videos.length">
          <view class="block-head">
            <text class="block-en">{{ $t('eyebrow.recordings') }}</text>
            <text class="block-title">{{$t('gallery.t08')}}</text>
          </view>
          <view class="video-list">
            <view v-for="(v, i) in videos" :key="i" class="video-row" @tap="playVideo(v)">
              <view class="thumb"><text class="thumb-play" aria-hidden="true">▶</text></view>
              <view class="video-info">
                <text class="video-date">{{ v.date }}</text>
                <text class="video-quote">{{ v.quote }}</text>
              </view>
              <text class="video-dur">{{ v.duration }}</text>
            </view>
          </view>
        </block>

        <!-- 这句原本在页面最末尾。医嘱卡片挪到最后之后，它紧贴在医嘱下面 16px，
             读起来像「以上医嘱是虚拟生成的」—— 医疗内容不能有这种歧义。
             它本来就是给对话录像那句猫话兜底的，搬回录像块内部。 -->
        <view v-if="videos.length" class="list-end">{{ $t('gallery.t28') }}</view>
      </view>

      <!-- ===== 记录：按天折叠的时间线 ===== -->
      <view v-else>
        <view class="rec-bar">
          <view v-for="f in recFilters" :key="f.key" class="rec-chip" :class="{ on: recFilter === f.key }"
            @tap="recFilter = f.key"><text>{{ $t(f.labelKey) }}</text></view>
        </view>

        <view v-if="!recGroups.length" class="rec-empty">
          <text class="rec-empty-t">{{ $t('galleryIn.recEmpty') }}</text>
          <view class="rec-empty-btn" role="button" @tap="goHealthRecord"><text>{{ $t('galleryIn.recEmptyBtn') }}</text></view>
        </view>

        <view v-for="g in recGroups" :key="g.day" class="rec-day">
          <view class="rec-day-hd" role="button" :aria-expanded="recOpen[g.day] !== false" @tap="toggleRecDay(g.day)">
            <text class="rec-day-t">{{ g.label }}</text>
            <text class="rec-day-n">{{ $t('health.items', [g.items.length]) }}</text>
          </view>
          <view v-show="recOpen[g.day] !== false" class="rec-list">
            <view v-for="e in g.items" :key="e.id" class="rec-row" role="button" @tap="openEventInHealth(e)">
              <text class="rec-time">{{ clockOf(e.at) }}</text>
              <text class="rec-t">{{ evTitle(e) }}</text>
              <text v-if="evDetail(e)" class="rec-s">{{ evDetail(e) }}</text>
            </view>
          </view>
        </view>
      </view>
    </scroll-view>

    <!-- 打卡撤销：5 秒后自己消失，不长期占底部。
         位置避开了 tabBar（58px）和安全区，不然会被压在导航栏下面点不着。 -->
    <view v-if="givenUndo && !curRx" class="given-undo" role="status" aria-live="polite">
      <text class="gu-t">{{ $t('gallery.givenUndoTitle') }}</text>
      <view class="gu-btn" role="button" @tap="undoGiven"><text>{{ $t('gallery.undoLabel') }}</text></view>
    </view>

    <!-- 医嘱卡片详情：原文 + 条目，常驻免责 -->
    <view v-if="curRx" class="rx-mask" @tap="closeRx">
      <view class="rx-sheet glass" :style="sheetStyle" @tap.stop>
        <!-- 把手只接它自己身上的下拉手势，不抢面板内的纵向滚动。
             画了把手却不能拉，比不放把手更让人困惑，所以这里配了真实手势。 -->
        <view class="rx-grab" @touchstart.stop="dragStart" @touchmove.stop="dragMove" @touchend.stop="dragEnd">
          <view class="rx-grab-bar"></view>
        </view>
        <!-- 内容可滚 + 底部操作固定：小屏 iPhone 上原文/条目很长，原来整块高过屏幕，
             「收好」「删除确认」被挤出。拆成两段后按钮始终贴底可见可点。 -->
        <scroll-view scroll-y class="rx-scroll">
        <text class="rx-sheet-en">{{ $t('eyebrow.prescription') }}</text>
        <text class="rx-sheet-title">{{ rxTitle(curRx) }}</text>
        <text class="rx-sheet-src">{{ rxSourceFull(curRx) }}</text>
        <!-- 这张单是从哪次就诊来的：能跳回去看一眼当时的记录。
             事件被删掉就不显示 —— 不能给一条点不动的死链 -->
        <view v-if="rxFromVisit" class="rx-from-visit" role="button" @tap="goHealthReview">
          <text>{{ rxFromVisit }}</text><text class="rx-from-go" aria-hidden="true">›</text>
        </view>
        <!-- 「已核对」是一个需要留痕的状态：什么时候核的，得说得出 -->
        <text v-if="curRx.confirmedAt" class="rx-sheet-src">{{ $t('galleryIn.t106', [ckTime(curRx)]) }}</text>
        <!-- 措辞跟来源绑定：自录的那张不是"处方原文"，不能这么叫 -->
        <view class="rx-dis">{{ curRx.source === 'photo' ? $t('galleryIn.t03') : $t('galleryIn.t04') }}{{ $t('galleryIn.t109') }}</view>
        <!-- 93 号：处方 ↔ 误区卡（用药前看百科：别喂人药 / 喂药方法；只给入口，不产用药结论） -->
        <view v-if="rxHasMed" class="rx-wiki" role="button" @tap="openWikiMisuse">
          <text class="rx-wiki-t">{{ $t('galleryIn.rxWikiHint') }}</text>
          <text class="rx-wiki-go" aria-hidden="true">›</text>
        </view>
        <text v-if="curRx.rawText" class="rx-raw">{{ curRx.rawText }}</text>
        <view v-for="(it, i) in curRx.items" :key="it.id" class="rx-item">
          <text class="rx-kind">{{ kindLabel(it.kind) }}</text>
          <view class="rx-item-body">
            <text class="rx-detail">{{ rxItemLine(it) || it.text }}</text>
            <!-- 原文和上面的字段重复时不再重复一遍 -->
            <text v-if="rxItemLine(it) && rxItemRaw(it)" class="rx-raw-line">{{ $t('galleryIn.t107', [rxItemRaw(it)]) }}</text>
            <!-- 自动排的提醒要能说清出处：来源是原文里命中的那段，点一下进编辑改 -->
            <text v-if="it.autoFrom && it.confirmed" class="rx-auto" @tap.stop="editRx">{{ $t('galleryIn.t110', [it.autoFrom]) }}<text class="rx-auto-go">{{ $t('galleryIn.t111') }}</text></text>
          </view>
          <!-- 拆条保存后不自动确认（医疗内容不替用户点头），但原来这里只是只读标签，
               用户点它没反应、又找不到编辑页的勾选框 → 永远「待你核对」，提醒/按顿打卡/待办
               全都不生成（17 台 iOS 复验两个 major 同根因）。改成点一下就确认这一条。 -->
          <text
            class="rx-ck" :class="{ todo: !it.confirmed }"
            @tap.stop="confirmOne(it)"
            :role="it.confirmed ? undefined : 'button'"
            :aria-label="it.confirmed ? undefined : $t('rxIn.t11')"
          >{{ it.confirmed ? $t('galleryIn.t05') : $t('galleryIn.t06') }}</text>
        </view>
        <view v-if="curRx.imageMomentId" class="rx-origin" @tap="openRxOrigin">{{ $t('gallery.t29') }}</view>
        <!-- 喂药打卡：从"记了一张单子"走到"今天喂过了"。
             纯观察/复查卡片没有用药条目，不能出现「喂药打卡」（复验 major）。 -->
        <view v-if="rxHasMed" class="rx-given">
          <view class="rx-given-info" @tap="rxHistOpen = !rxHistOpen" :aria-expanded="rxHistOpen">
            <!-- 有按顿明细时不再压一行「今天已喂 1 次 · 一天 2 次」：
                 下面「早 还没记 / 晚 19:48」把同一件事说得更清楚，
                 两行并排只会让人以为在说两件事。 -->
            <text v-if="!rxSlots" class="rx-given-title" :class="{ due: rxDue }">{{ rxTodayText }}</text>
            <view class="rx-given-sub">
              <!-- 上面那行在没有频次时本身就写成「上次 今天 11:03」，
                   这里再写一遍就是同一句话出现两次（用户当场就问过"为什么重复"）。
                   现在拆成两段：时间只在标题没表达时才写，次数单独一段。 -->
              <!-- 有按顿标签时不再写"上次 今天 20:08"：标签里的 09:00 / 21:00 就是它 -->
              <text v-if="rxLastGiven && !rxHeadHasLast && !rxSlots" class="rx-given-time">{{ $t('gallery.givenLast', [rxLastGiven]) }}</text>
              <text v-if="rxGivenCount" class="rx-given-count">{{ $t('gallery.givenTotal', [rxGivenCount]) }}</text>
              <text v-if="rxHist.length" class="rx-hist-link" @tap.stop="toggleHist" role="button">{{ rxHistOpen ? $t('galleryIn.t07') : $t('galleryIn.t08') }}</text>
            </view>
          </view>
          <!-- 疗程已结束就不再给打卡入口：列表行早就隐藏了，
               抽屉里还留着按钮，等于允许用户给一个吃完的药继续记「今天喂了」 -->
          <!-- 按顿明细：早/晚各自独立，点空的顿就补记到那一顿，
               点已记的顿可以撤销那一条。光有「今天已喂1次」回答不了"今晚喂了没" -->
          <view v-if="rxSlots && rxSlots.length" class="rx-slotline">
            <view
              v-for="(sl, si) in rxSlots" :key="si" class="rx-sl"
              :class="{ done: sl.at, due: sl.due, next: sl.next }"
              @tap.stop="tapSlot(sl)"
              role="button"
              :aria-label="slotLabel(sl.hour) + (sl.at ? ' ' + clockOf(sl.at) : '')"
            >
              <text class="rx-sl-l">{{ slotLabel(sl.hour) }}</text>
              <text v-if="sl.at" class="rx-sl-t" :class="{ picked: pendingUndoAt === sl.at }">{{ clockOf(sl.at) }}</text>
              <text v-else-if="sl.due" class="rx-sl-t">{{ $t('gallery.rxSlotNotYet') }}</text>
              <text v-else class="rx-sl-t">—</text>
            </view>
          </view>
          <!-- 撤销确认条：位置固定，不挤格子；说清撤的是哪一顿的几点 -->
          <!-- 抽屉里打卡的撤销：放在卡内（原来底部全局黑条会盖住「改一下/删掉/收好」） -->
          <view v-if="givenUndo && curRx && givenUndo.rxId === curRx.id" class="rx-undo-inline">
            <text class="rx-ui-t">{{ $t('gallery.givenUndoTitle') }}</text>
            <view class="rx-undo-btn" @tap.stop="undoGiven" role="button"><text>{{ $t('gallery.undoDo') }}</text></view>
          </view>
          <view v-if="pendingUndoAt" class="rx-undo-bar">
            <text class="rx-undo-t">{{ $t('gallery.undoSlotBody', [clockOf(pendingUndoAt)]) }}</text>
            <view class="rx-undo-btns">
              <view class="rx-undo-btn" @tap.stop="pendingUndoAt = 0" role="button"><text>{{ $t('common.cancel') }}</text></view>
              <view class="rx-undo-btn danger" @tap.stop="undoSlot(pendingUndoAt)" role="button"><text>{{ $t('gallery.undoDo') }}</text></view>
            </view>
          </view>
          <view v-if="!rxLineStatus(curRx).done" class="rx-given-btn" @tap="doMarkGiven"><text>{{$t('care.markOnce')}}</text></view>
          <view v-if="!rxLineStatus(curRx).done" class="rx-given-back" @tap="openGivenAt" role="button">
            <text>{{ $t('gallery.givenAtTip') }}</text>
          </view>
        </view>
        <!-- 只存原文的卡要给一条明路：提醒只从"已核对的用药/复诊条目"生成，
             而"改一下"这个词没人会理解成"拆条目"。这里直接把下一步写在抽屉里。 -->
        <view v-if="!rxItemCount" class="rx-split" @tap="editRx" role="button">
          <text class="rx-split-t">{{ $t('gallery.rxSplitEntry') }}</text>
          <text class="rx-split-s">{{ $t('gallery.rxSplitSub') }}</text>
        </view>

        <!-- 按天回看：只呈现记过的时刻，缺口写成"没记全"，不写成"漏服" -->
        <view v-if="rxHistOpen && rxHist.length" class="rx-hist">
          <view v-for="d in rxHist" :key="d.ymd" class="rx-hist-day">
            <text class="rx-hist-date">{{ d.label }}</text>
            <text class="rx-hist-times">{{ d.times.join('　') }}</text>
            <!-- 只报"记了几次"。少于该吃的次数时用锈红提醒，但不写"漏了"——
                 App 没有资格认定用户没喂，只能说自己记了几笔 -->
            <text class="rx-hist-flag" :class="{ short: d.short }">{{ d.need ? d.times.length + $t('galleryIn.t09') : '' }}</text>
          </view>
          <text class="rx-hist-note">{{$t('gallery.t15')}}</text>
        </view>
        </scroll-view><!-- /.rx-scroll -->
        <!-- 底部固定操作：编辑/删掉/删除确认/收好，永远可见 -->
        <view class="rx-foot">
          <view v-if="!rxConfirmDel" class="rx-acts">
            <view class="rx-act" @tap="editRx"><text>{{$t('gallery.t09')}}</text></view>
            <view class="rx-act del" @tap="rxConfirmDel = true"><text>{{$t('gallery.t10')}}</text></view>
          </view>
          <view v-else class="rx-del-confirm">
            <text>{{$t('gallery.t11')}}</text>
            <view class="rx-del-acts">
              <view class="rx-del-btn" @tap="rxConfirmDel = false"><text>{{$t('gallery.t12')}}</text></view>
              <view class="rx-del-btn danger" @tap="doDeleteRx"><text>{{$t('gallery.t13')}}</text></view>
            </view>
          </view>
          <view class="rx-sheet-btn" @tap="closeRx"><text>{{$t('gallery.t16')}}</text></view>
        </view>
      </view>
    </view>

    <!-- ============ 底部升起：记一件事 / 改一件事（随日程一起从档案页搬来） ============ -->
    <view v-if="showRemForm" class="sheet-mask bottom" :class="{ kb: remKb > 0 }" :style="remKb > 0 ? 'padding-bottom:' + remKb + 'px' : ''" @tap="closeRemForm" role="dialog" aria-modal="true">
      <view class="sheet sheet-bottom" :class="{ dragging: remDrag.dragging }" :style="remDrag.style" @tap.stop>
        <!-- 弹层改成「可滚区 + 吸底操作区」两段：
             这套 WebView 里 scroll 容器内的 sticky 不可靠，原来「取消/保存」用
             position:sticky 会压在分类行上（平板实测）。改成 flex 列 + 独立
             flex:none 页脚，按钮永远贴弹层底部、不盖表单。 -->
        <view class="sheet-scroll">
        <view class="grab" aria-hidden="true" @touchstart="remDrag.start" @touchmove.stop="remDrag.move" @touchend="remDrag.end" @touchcancel="remDrag.end"></view>
        <text class="sheet-en">{{ $t('eyebrow.reminder') }}</text>
        <text class="sheet-title">{{ editingId ? $t('galleryIn.t10') : $t('galleryIn.t11') }}</text>

        <view class="fld">
          <text class="fld-k">{{$t('gallery.t17')}}</text>
          <input v-model="formTitle" class="fld-input" :placeholder="$t('gallery.t30')" maxlength="20" :focus="titleFocus" />
        </view>

        <view class="fld-row">
          <picker mode="date" fields="day" :value="formDate" @change="onDateChange" class="fld-half">
            <view class="fld-pick">
              <text class="fld-k">{{$t('gallery.t18')}}</text>
              <view class="fld-vrow">
                <text class="fld-v">{{ formDateLabel }}</text>
                <view class="chev fld-caret" aria-hidden="true" />
              </view>
            </view>
          </picker>
          <picker mode="time" :value="formTime" @change="onTimeChange" class="fld-half">
            <view class="fld-pick">
              <text class="fld-k">{{$t('gallery.t19')}}</text>
              <view class="fld-vrow">
                <text class="fld-v">{{ formTime }}</text>
                <view class="chev fld-caret" aria-hidden="true" />
              </view>
            </view>
          </picker>
        </view>

        <view class="fld">
          <text class="fld-k">{{$t('gallery.t20')}}</text>
          <view class="pill-row">
            <text
              v-for="o in REPEAT_OPTS" :key="o.value" class="fld-pill"
              :class="{ sel: formRepeat === o.value }" @tap="formRepeat = o.value"
              role="radio" :aria-checked="formRepeat === o.value"
            >{{ $t(o.label) }}</text>
          </view>
        </view>

        <view class="fld">
          <text class="fld-k">{{$t('gallery.t21')}}</text>
          <view class="pill-row">
            <text
              v-for="o in CAT_OPTS" :key="o.value" class="fld-pill"
              :class="{ sel: formCategory === o.value }" @tap="formCategory = o.value"
              role="radio" :aria-checked="formCategory === o.value"
            >{{ o.icon }} {{ $t('remCat.' + o.value) }}</text>
          </view>
        </view>

        <view class="fld">
          <text class="fld-k">{{$t('gallery.t22')}}</text>
          <view class="pill-row">
            <text
              v-for="o in ADVANCE_OPTS" :key="o.v" class="fld-pill"
              :class="{ sel: formAdvance === o.v }" @tap="formAdvance = o.v"
              role="radio" :aria-checked="formAdvance === o.v"
            >{{ $t(o.label) }}</text>
          </view>
        </view>

        <view class="fld-inline" @tap="formImportant = !formImportant">
          <text class="fld-k">{{$t('gallery.t23')}}</text>
          <view class="switch-mini" :class="{ on: formImportant }" role="switch" :aria-checked="formImportant"><view class="switch-mini-dot" aria-hidden="true"></view></view>
        </view>

        <view v-if="editingId" class="del-line" @tap="deleteEditing">{{ $t('gallery.t31') }}</view>
        </view><!-- /.sheet-scroll -->
        <!-- 禁用时说出为什么不可点，不只靠变淡 -->
        <text v-if="!canSave" class="sheet-off-hint" role="status">{{ $t('gallery.needTitle') }}</text>
        <view class="sheet-actions">
          <view class="sheet-btn ghost" @tap="closeRemForm">{{ $t('common.cancel') }}</view>
          <view class="sheet-btn primary" :class="{ off: !canSave }" :aria-disabled="!canSave" @tap="saveReminder">{{ editingId ? $t('galleryIn.t12') : $t('galleryIn.t13') }}</view>
        </view>
      </view>
    </view>

    <!-- 补记喂药时间：挂在页面根部而不是抽屉里 —— 抽屉那块是 .glass（带 backdrop-filter），
         会成为 fixed 的包含块，放在里面会跟着抽屉一起被裁。 -->
    <view v-if="givenAtOpen" class="at-mask" @tap="givenAtOpen = false">
      <view class="at-card glass" @tap.stop>
        <text class="at-title">{{ $t('gallery.givenAtTitle') }}</text>
        <view class="at-opt" @tap="backfillGiven(0)"><text>{{ $t('health.atNow') }}</text></view>
        <view class="at-opt" @tap="backfillGiven(1)"><text>{{ $t('health.at30m') }}</text></view>
        <view class="at-opt" @tap="backfillGiven(2)"><text>{{ $t('health.at1h') }}</text></view>
        <view class="at-opt" @tap="backfillGiven(3)"><text>{{ $t('health.atCustom') }}</text></view>
        <view class="at-opt at-cancel" @tap="givenAtOpen = false"><text>{{ $t('gallery.givenAtCancel') }}</text></view>
      </view>
    </view>

    <!-- 自定义补记：日期（今天/昨天）+ 钟点（自绘滚轮）。
         原来用原生 <input type="datetime-local"> 屏外 click() 兜底，iOS Safari 对
         程序化 click 不弹选择器（点「自定义…」直接没反应）→ 改成 App 内自绘，
         不依赖浏览器原生控件，Android/iOS 一致。 -->
    <view v-if="givenCustomOpen" class="at-mask" @tap="givenCustomOpen = false">
      <view class="at-card glass" @tap.stop>
        <text class="at-title">{{ $t('gallery.givenAtCustomTitle') }}</text>
        <view class="at-days">
          <view
            class="at-day" :class="{ on: givenCustomDay === 'today' }"
            @tap="givenCustomDay = 'today'" role="radio" :aria-checked="givenCustomDay === 'today'"
          ><text>{{ $t('gallery.givenAtDayToday') }}</text></view>
          <view
            class="at-day" :class="{ on: givenCustomDay === 'yesterday' }"
            @tap="givenCustomDay = 'yesterday'" role="radio" :aria-checked="givenCustomDay === 'yesterday'"
          ><text>{{ $t('gallery.givenAtDayYesterday') }}</text></view>
        </view>
        <view class="at-opt at-time" @tap="givenWheelOpen = true" role="button">
          <text>{{ $t('gallery.givenAtTime') }}</text>
          <text class="at-time-v">{{ givenCustomTime }} ›</text>
        </view>
        <view class="at-opt at-ok" @tap="confirmGivenCustom" role="button"><text>{{ $t('gallery.givenAtSave') }}</text></view>
        <view class="at-opt at-cancel" @tap="givenCustomOpen = false"><text>{{ $t('gallery.givenAtCancel') }}</text></view>
      </view>
    </view>
    <WheelPicker
      :visible="givenWheelOpen"
      type="time"
      :title="$t('gallery.givenAtTime')"
      :value="givenCustomTime"
      @cancel="givenWheelOpen = false"
      @confirm="onGivenTimePicked"
    />

    <!-- 浮层提示（全局 .toast 样式，调用逻辑本页独立） -->
    <view class="toast" :class="{ on: !!toastText }" role="status" aria-live="polite"><text>{{ toastText }}</text></view>

    <!-- 自绘确认框：删待办的二次确认 -->
    <AppDialog ref="dlg" />
  </view>
</template>

<script setup lang="ts">
import { useToast } from '../../composables/useToast'
import { useSheetDrag } from '../../composables/useSheetDrag'
import { useUndo } from '../../composables/useUndo'
import { syncNative, formatAt, nextRepeatAt } from '../../services/reminder-scheduler'
import WheelPicker from '../../components/wheel-picker/wheel-picker.vue'
import AppDialog from '../../components/app-dialog/app-dialog.vue'
import {
  hasNativeReminder, reminderPermission, exactAlarmState,
  openNotificationSettings, openExactAlarmSettings,
  isBatteryWhitelisted, openBatterySettings,
} from '../../services/native-reminder'
import { applyChrome, t, say } from '../../locale'
import { ref, reactive, computed, nextTick, watch, onUnmounted } from 'vue'
import { onLoad, onShow } from '@dcloudio/uni-app'
import { listMoments, resolveFull, type Moment } from '../../services/moments'
import {
  loadReminders, saveReminders, isPendingReminder, isLiveReminder, cancelReminder, scheduleReminder,
  type Reminder, type ReminderCategory
} from '../../services/reminder-scheduler'
import { activePetId, listPets } from '../../services/store'
import { rememberWatching, resolveWatching, detectPetInText } from '../../services/cat-memory'
import { watchingText } from '../../services/watching-language'
import { listEvents, detectDanger, healthBriefForCat, SYMPTOMS } from '../../services/health-event'
import { loadPersonaId } from '../../domain/persona'
import { rawGet as readStore, rawSet as writeStore } from '../../services/store'
import {
  listForCurrentPet, rxTitle, rxSourceBadge, rxSourceFull, rxMeta,
  rxItemLine, rxItemRaw, deletePrescription, storageWriteFailed, markGiven, unmarkGiven,
  confirmItem, buildReminders, getPrescription, clearRemindersOf, loadPrescriptions,
  doseStateOf, dueDose, givenHistory, rxLineStatus, slotHourAt, givenSlotTaken, givenDoseDay,
  RX_KIND_META, RX_FOCUS_KEY, type Prescription
} from '../../services/prescription'
import { reviewCandidates } from '../../services/rx-review'
function kindLabel(k: keyof typeof RX_KIND_META) { return t(RX_KIND_META[k].label) }

/* ===== 要办的事：百科记一笔 / 对话承诺 / 医嘱卡片，都落在这里 ===== */
const allTodos = ref<Reminder[]>([])
/* 老版本百科一打开 L1 词条就自动建急症待办（source=wiki + category=visit + important）。
   现在已改成用户点「记个提醒」才建；存量条目给一次「清理 / 保留」的选择，不默默删。 */
const WIKI_AUTO_CLEAN_KEY = 'cat_wiki_urgent_cleanup_v1'
const wikiAutoClean = ref<Reminder[]>([])
function isOldWikiAutoTodo(r: Reminder): boolean {
  return r.source === 'wiki' && r.category === 'visit' && !!r.important && r.status !== 'done' && r.status !== 'cancelled'
}
function refreshWikiAutoClean() {
  try { if (localStorage.getItem(WIKI_AUTO_CLEAN_KEY)) { wikiAutoClean.value = []; return } } catch { /* 忽略 */ }
  wikiAutoClean.value = allTodos.value.filter(isOldWikiAutoTodo)
}
function cleanWikiAutoTodos() {
  const ids = new Set(wikiAutoClean.value.map(r => r.id))
  if (!ids.size) return
  for (const r of wikiAutoClean.value) { if (r.notifyId) void cancelReminder(r.notifyId).catch(() => {}) }
  allTodos.value = allTodos.value.filter(r => !ids.has(r.id))
  persistTodos()
  const n = ids.size
  wikiAutoClean.value = []
  try { localStorage.setItem(WIKI_AUTO_CLEAN_KEY, "cleaned") } catch { /* 忽略 */ }
  showToast(say('galleryIn.wikiAutoCleanDone', [String(n)]))
}
function keepWikiAutoTodos() {
  const ids = new Set(wikiAutoClean.value.map(r => r.id))
  if (!ids.size) return
  // 保留：把旧的「复诊」标签改成「急症」，其余不动
  for (const r of allTodos.value) { if (ids.has(r.id)) r.category = 'urgent' }
  persistTodos()
  wikiAutoClean.value = []
  try { localStorage.setItem(WIKI_AUTO_CLEAN_KEY, "kept") } catch { /* 忽略 */ }
  showToast(say('toast.t036'))
}
const showDone = ref(false)
/* 注意别写成 .filter(isLiveReminder)：数组会把下标当第二个参数
   (now) 传进去，第 0 项的 now 变成 0，过期判断永远不成立 */
/* 待办必须按"什么时候到期"排，不能按创建顺序。
   实测：6 条 2027 年的提醒把今天要吃的药挤到第 7 位、屏幕外，
   于是用户打开日程页的第一印象是"这页没有今天要做的事"。 */
const todoList = computed(() =>
  allTodos.value
    .filter(r => isLiveReminder(r))
    .slice()
    .sort((a, b) => (a.remindAt || 0) - (b.remindAt || 0))
)

/** 最近 7 天内要做的：这才是"待办"，得一个不藏地露出来 */
const SOON_MS = 7 * 86400000
const soonList = computed(() => {
  const edge = Date.now() + SOON_MS
  return todoList.value.filter(r => (r.remindAt || 0) <= edge)
})

/** 7 天之后的：收进折叠，只报条数和最早那天，不占首屏 */
const laterList = computed(() => {
  const edge = Date.now() + SOON_MS
  return todoList.value.filter(r => (r.remindAt || 0) > edge)
})
const laterOpen = ref(false)

/** 折叠头右侧那句"最早 X"：让人不展开也知道最近的那条有多远 */
const laterFirstLabel = computed(() => {
  const list = laterList.value
  if (!list.length) return ''
  /* 折叠头标的是「最早 X」：原来直接拿第一条的时间，展开后里面 01/01 的复诊看起来也像 12/25
     （第 14 轮 iOS 复验 minor）。多条跨天时改写成「首天–末天」的范围，不再冒充单条时间。 */
  const head = shortTime(list[0].timeText).split(' ')[0]
  const tail = shortTime(list[list.length - 1].timeText).split(' ')[0]
  return head === tail ? shortTime(list[0].timeText) : head + '–' + tail
})
const doneList = computed(() => allTodos.value.filter(r => r.status === 'done'))
const doneCount = computed(() => doneList.value.length)

function refreshTodos() {
  const list = loadReminders()
  // 多猫：只显示**当前猫**。以前带 `!r.petId ||` 兜底，结果任何缺 petId 的提醒
  // 会在所有猫的日程页同时出现（实测过：串猫）。老数据由 loadReminders 补归属。
  const pid = activePetId()
  allTodos.value = pid ? list.filter(r => r.petId === pid) : list
  refreshWikiAutoClean()
}

/* ===== 医嘱卡片 ===== */
const rxList = ref<Prescription[]>([])
const curRx = ref<Prescription | null>(null)
/** 刚存好的那张：滚到它 + 闪一下，让用户看见"存哪了" */
const rxFlashId = ref('')
const scrollTo = ref('')
function refreshRx() { rxList.value = listForCurrentPet() }
/**
 * 行程页几个「去记一张 / 去记一笔」入口统一走这里。
 *
 * 第 7 轮 iOS Safari 繁體复验：存过第一张医嘱后再点「记医嘱」「记观察」没反应。
 * 除了入口被压住（见 .rx-head 的层级）之外，uni.navigateTo 在 switchTab 回来后
 * 若被路由判定为取消/重复（失败回调不接就是静默失败）也会表现成点不动。
 * 因此这里接住失败：先 redirectTo（同样能进目标页），再不行直接改 hash 兜底。
 */
function goPage(url: string) {
  const fallback = () => {
    try {
      uni.redirectTo({
        url,
        fail: () => { try { location.hash = '#' + url } catch { /* 忽略 */ } }
      })
    } catch { try { location.hash = '#' + url } catch { /* 忽略 */ } }
  }
  try {
    uni.navigateTo({ url, fail: fallback })
  } catch { fallback() }
}
function goNewRx() { goPage('/pages/prescription/new') }
function goHealth() { goPage('/pages/health/health') }
/** 「记观察」的意图是补记，不是看今天——直接落到健康页的「记录」段 */
function goHealthRecord() { goPage('/pages/health/health?seg=record') }

/* ===== 观察记录摘要卡 =====
   日程页原来只有一个跳转按钮，用户记完回来什么也看不到，等于把记录藏进了二级页。
   这里给一张卡：记了多少条、最近是什么情况、有没有需要注意的。
   数据用 healthRev 触发重算——localStorage 不是响应式的，onShow 里 ++ 一次。 */
const healthRev = ref(0)

/** 危险信号发生的那天：只到 MM/DD，今天发生的不写（"今天"三个字没有信息量） */
function dangerWhen(at?: number): string {
  if (!at) return ''
  const d = new Date(at)
  const today = new Date()
  if (d.getFullYear() === today.getFullYear() && d.getMonth() === today.getMonth() && d.getDate() === today.getDate()) return ''
  const p2 = (n: number) => (n < 10 ? '0' + n : String(n))
  return t('health.dangerOn', [p2(d.getMonth() + 1) + '/' + p2(d.getDate())])
}

const healthCard = computed(() => {
  void healthRev.value
  const petId = activePetId() || 'legacy'
  const all = listEvents(petId)
  if (!all.length) return null
  // 条数和简报必须同一口径（近 3 天）：全历史条数配"近 3 天软便 2 次"，
  // 用户一定会读成"这 21 条里吐了 4 次"
  const recent = all.filter(e => e.at >= Date.now() - 3 * 86400000)
  const brief = healthBriefForCat(petId)
  const dangers = detectDanger(all)
  return {
    count: recent.length,
    /** 全部历史条数：暂不展示，留给"总共记了多少"这类文案 */
    total: all.length,
    /* 近 3 天一条都没记时，不能说「日常检查已记」——那是假话。
       两种情况要分开：真的没记 → 说没记；记了但都正常 → 才说日常已记无异常。 */
    brief: recent.length === 0
      ? t('gallery.healthNoRecent3d')
      : (brief || t('gallery.healthOnlyDaily')),
    danger: dangers.length ? t('health.danger.' + dangers[0].code) : '',
    dangerOn: dangers.length ? dangerWhen(dangers[0].at) : '',
    dangerLevel: dangers.length ? dangers[0].level : ''
  }
})

/* ===== 疗程复盘 =====
   医嘱 × 观察的交叉查询在 services/rx-review.ts（不塞进 800 行的 prescription.ts）。
   页面这一层只做两件事：把结论翻成一句话、最多显示一张卡。
   localStorage 不是响应式的：healthRev 由 onShow 递增，rxList 变化也一并重算。 */
const rxReviewCard = computed(() => {
  void healthRev.value
  void rxList.value.length
  const c = reviewCandidates()[0]
  if (!c) return null
  const key = c.trend === 'worse' ? 'rxReview.worse'
    : c.trend === 'better' ? 'rxReview.better' : 'rxReview.same'
  return {
    title: t('rxReview.title'),
    text: t(key, [String(c.windowDays), String(c.during), String(c.before)])
  }
})

/** 抽屉里的「来自 X 的就诊」：MD 只到日，就诊本来也不按分钟记 */
function mdOf(ts: number): string {
  const d = new Date(ts)
  const p2 = (n: number) => (n < 10 ? '0' + n : String(n))
  return p2(d.getMonth() + 1) + '/' + p2(d.getDate())
}
const rxFromVisit = computed(() => {
  const p = curRx.value
  if (!p || !p.vetEventId) return ''
  const e = listEvents(activePetId() || 'legacy').find(x => x.id === p.vetEventId && x.kind === 'vet')
  if (!e) return ''
  return t('rx.fromVisit', [mdOf(e.at)])
})
/** 回健康页「回顾」段：不需要精确定位到那条就诊 */
function goHealthReview() {
  closeRx()
  goPage('/pages/health/health?seg=review')
}

/** 长按行 = 直接进编辑；弹层里的「改一下」仍是主路径 */
function editRxDirect(p: Prescription) {
  goPage('/pages/prescription/new?id=' + p.id)
}

/**
 * 录入页存完会写 RX_FOCUS_KEY。这里把它兑现成"看到那张卡"。
 * 拿不到就什么都不做——不能为了高亮去造一条不存在的卡。
 */
function consumeFocus() {
  let id = ''
  try { id = String(uni.getStorageSync(RX_FOCUS_KEY) || '') } catch { return }
  if (!id) return
  try { uni.removeStorageSync(RX_FOCUS_KEY) } catch { /* 忽略 */ }
  nextTick(() => {
    if (!rxList.value.some(p => p.id === id)) return
    scrollTo.value = 'rxrow-' + id
    rxFlashId.value = id
    // 闪一下就撤：这是"在这儿"，不是"已选中"。
    // scrollTo 也要一起清 —— 值不变时 scroll-into-view 不会再滚，
    // 同一张卡第二次编辑回来就定位不到了
    setTimeout(() => {
      rxFlashId.value = ''
      scrollTo.value = ''
    }, 2200)

    /* 从档案页「正在用药」点过来：用户要看的是"这药怎么吃"（原文/频次/复诊），
       只把他滚到卡片那一行还得再点一次。录入页存完不带这个标记，行为不变。 */
    let wantOpen = false
    try {
      wantOpen = !!uni.getStorageSync('cat_rx_open_v1')
      if (wantOpen) uni.removeStorageSync('cat_rx_open_v1')
    } catch { /* 忽略 */ }
    if (wantOpen) {
      const hit = rxList.value.find(p => p.id === id)
      if (hit) openRx(hit)
    }
  })
}
const rxConfirmDel = ref(false)
function openRx(p: Prescription) {
  curRx.value = p
  rxConfirmDel.value = false
  dragY.value = 0
  // 换一张单子时收起上一张的记录，否则会看到别人家的打卡
  rxHistOpen.value = false
  // 撤销确认条也不能带过去：换卡后还挂着"撤销 08:00"，会撤到别的单子
  pendingUndoAt.value = 0
  // 撤销确认条也不能带过去：换卡后还挂着"撤销 08:00"，会撤到别的单子
  pendingUndoAt.value = 0
}
function closeRx() { curRx.value = null; rxConfirmDel.value = false; dragY.value = 0 }
/* 93 号：处方 → 百科误区卡（switchTab 不能带参，用一次性 storage 交给 wiki onShow 消费） */
function openWikiMisuse() {
  closeRx()
  try { uni.setStorageSync('cat_wiki_prefill_q_v1', '猫可以吃人药吗') } catch { /* 忽略 */ }
  uni.switchTab({ url: '/pages/wiki/wiki', fail: () => {} })
}


/**
 * 在医嘱卡片上直接核对一条（原来自动确认被去掉后，没地方能确认）。
 * 确认后要重建提醒：提醒生成、按顿打卡（doseStateOf 只算 confirmed 的药）
 * 都依赖 confirmed，不重建就会出现「确认了但还不提醒」。
 */
async function confirmOne(it: any) {
  const p = curRx.value
  if (!p || it.confirmed) return
  confirmItem(p.id, it.id)
  // 必须先清旧提醒再重建：buildReminders 只 append 不按 rxId 去重，
  // 不清理的话确认第二条时第一条会被再建一遍 → 3 条一样的「吃药」待办（iOS 复验实测）。
  clearRemindersOf(p.id)
  /* 这一条本来该生成提醒吗？只有会产生提醒的条目才拿 n 判成败；
     note / 无日期的观察项本来就不生成提醒，n=0 不算失败。 */
  const expectReminder = it.kind === 'medicine'
    || (it.kind === 'recheck' && !!it.dueAt)
    || (it.kind === 'watch' && Number(it.days) > 0)
  let remindOk = true
  try {
    const n = await buildReminders(p.id)
    if (expectReminder && !n) remindOk = false
  } catch {
    remindOk = false
    try {
      const n2 = await buildReminders(p.id)
      if (!expectReminder || n2) remindOk = true
    } catch { /* 仍失败 */ }
  }
  const next = getPrescription(p.id)
  if (next) curRx.value = next
  refreshRx()
  // 待办列表也得立刻刷新，否则卡片显示已核对、日程里却一条待办都没有
  refreshTodos()
  showToast(say(remindOk ? 'galleryIn.t05' : 'gallery.rxConfirmPartial'))
}

/* 底部抽屉下拉关闭。只认把手，不监听整个面板 —— 面板里还要纵向滚内容，会互相抢手势。 */
const dragY = ref(0)
let dragFrom = 0
const sheetStyle = computed(() => dragY.value
  ? { transform: 'translateY(' + dragY.value + 'px)', transition: 'none' }
  : { transform: 'translateY(0)', transition: 'transform .22s cubic-bezier(.22,1,.36,1)' })
function dragStart(e: any) { dragFrom = (e.touches && e.touches[0] ? e.touches[0].clientY : 0); dragY.value = 0 }
function dragMove(e: any) {
  if (!e.touches || !e.touches[0]) return
  const dy = e.touches[0].clientY - dragFrom
  if (dy > 0) dragY.value = dy
}
function dragEnd() { if (dragY.value > 96) closeRx(); else dragY.value = 0 }
/** 核对时间：只到分钟，别在抽屉里印一串时间戳 */
function ckTime(p: Prescription): string {
  if (!p.confirmedAt) return ''
  const d = new Date(p.confirmedAt)
  const p2 = (n: number) => (n < 10 ? '0' + n : String(n))
  return (d.getMonth() + 1) + '-' + p2(d.getDate()) + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes())
}

/* ===== 喂药打卡：用户真正想记的是"我喂了"，不是"我设了提醒" ===== */
function givenLabel(ts: number): string {
  const d = new Date(ts)
  const p2 = (n: number) => (n < 10 ? '0' + n : String(n))
  const today = new Date()
  const sameDay = d.getFullYear() === today.getFullYear()
    && d.getMonth() === today.getMonth() && d.getDate() === today.getDate()
  const day = sameDay ? t('gallery.today') : (d.getMonth() + 1) + '-' + p2(d.getDate())
  return day + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes())
}

const rxLastGiven = computed(() => {
  const p = curRx.value
  if (!p || !Array.isArray(p.givenLog) || !p.givenLog.length) return ''
  return givenLabel(p.givenLog[p.givenLog.length - 1])
})

/** 标题里已经写了「上次 …」时，下面这行不必再说一遍 */
const rxHeadHasLast = computed(() => rxTodayText.value.startsWith(t('gallery.givenLast', [''])))

/** 这张卡有没有会生成提醒的条目（用药 / 复诊且已核对） */
const rxItemCount = computed(() => {
  const p = curRx.value
  return p && Array.isArray(p.items) ? p.items.length : 0
})

const rxGivenCount = computed(() => {
  const p = curRx.value
  return p && Array.isArray(p.givenLog) ? p.givenLog.length : 0
})

/** 今天这张单子的服药状态。note：不写剂量，只算次数 */
const rxState = computed(() => {
  const p = curRx.value
  return p ? doseStateOf(p) : null
})

/**
 * 今天喂了没。
 * 「该喂几次」是从频次算出来的（每天 2 次 → 早 9 晚 9，和 timesForPerDay 同一套钟点），不是医学建议，
 * 所以文案只说"还没喂/已经喂过 N 次"，不说"你少喂了一次"。
 */
const rxTodayText = computed(() => {
  const st = rxState.value
  const p = curRx.value
  if (!p) return ''
  // 疗程已经走完：再说「今天还没喂」就是误导——那段时间本来就不该喂了。
  // 列表行早就显示「疗程已结束」，抽屉必须同一句话。
  if (rxLineStatus(p).done) return t('gallery.rxDone')
  const hasLog = !!(p.givenLog && p.givenLog.length)
  // 频次算不出来的（每月一次/需要时）不做"今天该喂几次"的判断，只说上次
  if (!st || !st.need) return hasLog ? t('gallery.givenLast', [rxLastGiven.value]) : t('gallery.rxNoLog')
  // 只说"记了几次 / 一天几次"，不写"够了/还差一次"——
  // 那是替兽医下判断，我们来路只是用户自己填的频次
  /* 凌晨窗口里用药日是前一天：说「昨天」而不是「今天」 */
  const t0 = new Date(); t0.setHours(0, 0, 0, 0)
  const prev = st.doseDay < t0.getTime()
  if (st.given === 0) return t(prev ? 'rxIn.doseNotYetPrev' : 'rxIn.doseNotYet', [String(st.need)])
  return t(prev ? 'rxIn.doseGivenPrev' : 'rxIn.doseGiven', [String(st.given), String(st.need)])
})

/** 到点了还没喂——卡片上要给一个明确的状态，不能等用户自己算 */
const rxDue = computed(() => !!(rxState.value && rxState.value.overdue))

/** 刚打完卡的那 5 秒：底部一条撤销，避免手抖变成一份假的服药记录 */
/* 打卡撤销条：统一走 useUndo（8 秒、同一种状态机） */
const { item: givenUndo, offer: offerGivenUndo, take: takeGivenUndo } = useUndo<{ rxId: string; at?: number }>()

/** 列表行上的同款判断：不点进去也能看到今天喂了几次、疗程第几天 */
function rxLineOf(p: Prescription) {
  return rxLineStatus(p)
}

/**
 * 打卡的唯一入口：行内按钮和抽屉里的「今天喂了」都走这里。
 *
 * 为什么要统一 + 为什么必须配撤销：打卡是误触成本最低、污染性最高的一步。
 * 手指抖一下就往 givenLog 塞一条，而这份记录正是复诊时给医生看
 * 「有没有按时喂」的依据。只写不给撤 = 让一个手抖变成一份假病历。
 */
function commitGiven(p: Prescription, at?: number) {
  /* 「记一次 / ✓」重复点：这一顿已经记过了就明说，不悄悄覆盖 —— 否则连点两次只留一条，
     再点撤销把唯一那条也删了，看起来像「撤销把上一顿也清了」（第 17 轮 iOS 复验 major）。
     补记路径带 at（用户明确在改这一顿的时间），仍允许覆盖。 */
  if (at === undefined && givenSlotTaken(p)) { showToast(say('gallery.slotAlready')); return }
  const next = markGiven(p.id, at)
  // 同一顿重复记 / 当天该喂的都记过了：明确告诉用户「这顿记过了」，不说「没记上」
  if (!next) { showToast(say('gallery.slotAlready')); return }
  // 抽屉正好开着同一张单时，把它的状态也换掉，否则关了列表还是旧的
  if (curRx.value && curRx.value.id === next.id) {
    curRx.value = { ...next, givenLog: (next.givenLog || []).slice() }
  }
  refreshRx()
  // 带上时刻：补记的那条在数组里不是末尾，撤销要按值撤
  offerGivenUndo({ rxId: next.id, at })
  // 没有"会提醒的条目"就别承诺提醒：只存原文的卡根本不会响，
  // 这时说"下次到点还会提醒"是假话（用户要是等到点没响，信任就没了）
  const willRemind = (p.items || []).some(i => i.confirmed && (i.kind === 'medicine' || i.kind === 'recheck'))
  /* 撤销条（已记下这次喂药 · 撤销）本身就报了"记下了"；再弹灰色 toast「记下了 · 下次到点还会提醒」
     会和它叠在一起遮住弹层/卡片按钮（复验 major）。只有不会提醒的单才需要额外说一句。 */
  if (!willRemind) showToast(say('gallery.givenNoRemind'))
}

/** 撤销刚才那一次打卡：只撤最近一条，用户点的就是"刚刚那次" */
function undoGiven() {
  const u = takeGivenUndo()
  if (!u) return
  const next = unmarkGiven(u.rxId, u.at)
  if (!next) return
  if (curRx.value && curRx.value.id === next.id) {
    curRx.value = { ...next, givenLog: (next.givenLog || []).slice() }
  }
  refreshRx()
}

function markGivenRow(p: Prescription) {
  commitGiven(p)
}

/** tab 页一般不会卸载，但留一条兜底：卸载后还留着的 timer 会去 set 一个死组件 */
onUnmounted(() => {
  const vv: any = (typeof window !== 'undefined') ? (window as any).visualViewport : null
  if (vv) { vv.removeEventListener('resize', syncRemKb); vv.removeEventListener('scroll', syncRemKb) }
})

const rxHist = computed(() => {
  const p = curRx.value
  return p ? givenHistory(p) : []
})

const rxHistOpen = ref(false)
function toggleHist() { rxHistOpen.value = !rxHistOpen.value }

/** 今天的按顿状态：抽屉里点着一顿补记、或撤销那一顿 */
const rxHasMed = computed(() => !!(curRx.value && (curRx.value.items || []).some(i => i.kind === 'medicine')))
const rxSlots = computed(() => {
  const p = curRx.value
  if (!p) return null
  const st = doseStateOf(p)
  return st && st.slots.length ? st.slots : null
})

/**
 * 点某一顿打卡：记的是**真实点按时刻**（markGiven 用 Date.now()）。
 * 原来把时间改写成该顿的计划钟点（08:00 / 20:00），21:25 点「晚」历史记录也写 20:00 ——
 * 复诊时给医生看的打卡时间就成了编的。
 * 还没到点的那顿（比如早上 10 点点「晚」）不能提前记：记下的 10:00 会被归到早顿。
 */
function addSlot(hour: number) {
  const p = curRx.value
  if (!p) return
  /* 按「顿」打卡写的是这一顿的计划时刻（DOSE_SLOTS 已与 timesForPerDay 统一成
     09:00/21:00，和待办提醒同一套）。上一版写成点击时刻(Date.now())，
     21:25 点「早」会按时间归进「晚」顿——iOS 复验立刻报「点早记到晚」。
     打卡界面就是要表示「哪一顿」，时间统一为计划钟点。 */
  const d = new Date()
  d.setHours(hour, 0, 0, 0)
  /* 凌晨属于前一用药日（与 slotOf 同一阈值：早于首顿 4 小时以上）。
     不改的话 01:0x 点「早」「晚」都按今天的钟点算 → 全是未来时刻 → 被拦下，看起来像点了没反应。 */
  const st = doseStateOf(p)
  const hours = st && st.slots ? st.slots.map(s => s.hour) : []
  const hh = new Date().getHours() + new Date().getMinutes() / 60
  if (hours.length && hh < hours[0] - 4) d.setDate(d.getDate() - 1)
  if (d.getTime() > Date.now()) { showToast(say('gallery.rxSlotNotYetTip')); return }
  commitGiven(p, d.getTime())
}

/* 撤销这一顿要"点两次"：第一下把格子变成「撤销？」，第二下才真删。
   这页没有全局确认弹窗（删除卡也是内联两段），而且撤销是破坏性的，
   单击就删一定会误伤 —— 点一下看时间的人比想撤的人多。 */
const pendingUndoAt = ref(0)

function tapSlot(sl: { hour: number; at: number }) {
  if (!sl.at) { addSlot(sl.hour); return }
  /* 已喂的那顿：点它只是"选中要撤的那条"，底下弹出确认条。
     原来做成"格子原地变「撤销？」，再点一下真删"——实测格子会变宽、
     3.5 秒又自己复位，第二下经常点空，而且误触就直接删了。 */
  pendingUndoAt.value = sl.at
}

/** 撤销某一顿：必须按时刻撤。unmarkGiven 默认撤最后一条，会撤错顿 */
function undoSlot(at: number) {
  const p = curRx.value
  if (!p) return
  const next = unmarkGiven(p.id, at)
  pendingUndoAt.value = 0
  if (!next) return
  curRx.value = { ...next, givenLog: (next.givenLog || []).slice() }
  refreshRx()
  showToast(say('gallery.undone'))
}

function doMarkGiven() {
  const p = curRx.value
  if (!p) return
  commitGiven(p)
}
/* ===== 补记喂药时间 =====
   场景：上午 9 点喂的，下午 3 点才想起来点。不补时间的话 givenLog 记的是 15:00，
   复诊时给出的"按时喂"依据就是错的。
   为什么不做 ActionSheet：这套 WebView 里系统 ActionSheet 点选项会静默关闭（回调不触发），
   换猫面板就是这么踩过的，所以这里自绘。 */
const givenAtOpen = ref(false)

function openGivenAt() {
  if (!curRx.value) return
  givenAtOpen.value = true
}

/** 补记时刻的边界：不能是未来，也不给补一周以前的（那已经不是"补记"是"伪造"） */
function clampBackfill(ts: number) {
  const now = Date.now()
  return Math.min(now + 60000, Math.max(now - 7 * 86400000, ts))
}

function backfillGiven(kind: number) {
  const p = curRx.value
  if (!p) return
  const now = Date.now()
  if (kind === 3) { givenAtOpen.value = false; pickGivenCustom(); return }
  const at = kind === 0 ? now : kind === 1 ? now - 30 * 60000 : now - 3600000
  givenAtOpen.value = false
  commitGiven(p, clampBackfill(at))
}

/** 自定义补记时间：App 内自绘面板（日期 chips + WheelPicker 时间）。
    不再用原生 datetime-local：iOS Safari 对程序化 click() 不弹选择器（iPad 复验 major）。 */
const givenCustomOpen = ref(false)
const givenCustomDay = ref<'today' | 'yesterday'>('today')
const givenCustomTime = ref('09:00')
const givenWheelOpen = ref(false)

function pickGivenCustom() {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  givenCustomTime.value = pad(d.getHours()) + ':' + pad(d.getMinutes())
  givenCustomDay.value = 'today'
  givenCustomOpen.value = true
}

function onGivenTimePicked(v: string) {
  givenWheelOpen.value = false
  if (v) givenCustomTime.value = v
}

function confirmGivenCustom() {
  const p = curRx.value
  if (!p) return
  const parts = String(givenCustomTime.value || '').split(':')
  const hh = Number(parts[0]), mm = Number(parts[1])
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) { showToast(say('gallery.givenAtNoTime')); return }
  const d = new Date()
  if (givenCustomDay.value === 'yesterday') d.setDate(d.getDate() - 1)
  d.setHours(hh, mm, 0, 0)
  const ts = d.getTime()
  if (ts > Date.now() + 60000) { showToast(say('gallery.givenAtFuture')); return }
  givenCustomOpen.value = false
  commitGiven(p, clampBackfill(ts))
}

/** 进编辑页：带 id 过去，录入页会自动切成"改这张医嘱" */
function editRx() {
  const p = curRx.value
  if (!p) return
  curRx.value = null
  goPage('/pages/prescription/new?id=' + p.id)
}

/* ===== 待办 / 记录 两个分段 ===== */
const seg = ref<'todo' | 'records'>('todo')
/** 切猫/回本页时 +1：computed 里读一眼，才能重算（listEvents 本身不是响应式的） */
const petRev = ref(0)

function segSwitch(k: 'todo' | 'records') {
  if (seg.value === k) return
  seg.value = k
  // 换段回到顶部：否则停在上一段的滚动位置，新段开头像"空白"
  nextTick(() => {
    try { scrollTo.value = '' ; window.scrollTo(0, 0) } catch { /* 忽略 */ }
  })
}

/* 记录：按天折叠的时间线。数据源与病情观察页同一份（listEvents），
   只是把"查看入口"放回第一屏 —— 用户记完一条不用再翻到第三段。 */
const recFilter = ref<'all' | '7d' | '30d' | 'symptom'>('all')
const recFilters = [
  { key: 'all' as const, labelKey: 'health.fAll' },
  { key: '7d' as const, labelKey: 'health.f7d' },
  { key: '30d' as const, labelKey: 'health.f30d' },
  { key: 'symptom' as const, labelKey: 'health.fSymptom' }
]
const recEvents = computed(() => {
  void petRev.value          // 建立依赖：否则切猫后这段不会重算（实测过，串猫）
  void rxList.value.length   // 打卡记录来自医嘱的 givenLog，医嘱变了也要重算
  const pid = activePetId() || 'legacy'
  const all = listEvents(pid)
  const now = Date.now()
  const f = recFilter.value
  // 按顿打卡也进记录：记医嘱页写明「用药和复诊会进记录页」，但以前打卡只写进医嘱卡 givenLog，
  // 记录页看不到（第 13 轮小屏复验 major）。这里把每张医嘱的 givenLog 摊成只读条目并入时间线。
  const given: any[] = []
  if (f !== 'symptom') {
    for (const p of rxList.value) {
      const med = (p.items || []).find((i: any) => i.kind === 'medicine') as any
      const name = (med && med.drug) ? String(med.drug) : rxTitle(p)
      for (const ts of (p.givenLog || [])) {
        given.push({ id: 'gv-' + p.id + '-' + ts, kind: 'given', at: ts, rxId: p.id, drug: name, slotHour: slotHourAt(p, ts), dayKey: givenDoseDay(p, ts) })
      }
    }
  }
  const merged = all.concat(given)
  const list = f === '7d' ? merged.filter(e => now - e.at <= 7 * 86400000)
    : f === '30d' ? merged.filter(e => now - e.at <= 30 * 86400000)
    : f === 'symptom' ? merged.filter(e => e.kind === 'symptom')
    : merged
  return list.slice().sort((a, b) => b.at - a.at)
})
const recGroups = computed(() => {
  const map = new Map<string, { dayMs: number; items: any[] }>()
  for (const e of recEvents.value) {
    /* 用药打卡按「用药日」分组（凌晨归前一晚），和医嘱卡片的「早/晚」与次数同一口径；
       健康事件仍按自然日。否则 03:15 的打卡在卡片算昨天、在记录页却落到今天。 */
    const base = (e.kind === 'given' && e.dayKey) ? e.dayKey : e.at
    const d = new Date(base); d.setHours(0, 0, 0, 0)
    const k = '' + d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
    if (!map.has(k)) map.set(k, { dayMs: d.getTime(), items: [] })
    map.get(k)!.items.push(e)
  }
  const today = new Date(); today.setHours(0, 0, 0, 0)
  return Array.from(map.entries()).map(([day, g]) => {
    const d = new Date(g.dayMs)
    const diff = Math.round((today.getTime() - g.dayMs) / 86400000)
    const label = diff === 0 ? t('health.todayWord') : diff === 1 ? t('health.yesterdayWord')
      : (d.getMonth() + 1) + '/' + d.getDate()
    return { day, label, items: g.items }
  })
})
/** 默认只展开"今天"，其余收成一行 */
const recOpen = reactive<Record<string, boolean>>({})
function toggleRecDay(day: string) { recOpen[day] = !(recOpen[day] !== false) }

/** 钟点 → 「早 / 中 / 下午 / 晚」。按小时区间判断，不依赖频次，
    这样一天 1/2/3/4 顿都能用同一套称呼 */
function slotLabel(hour: number): string {
  if (hour < 11) return t('gallery.rxSlotMorning')
  if (hour < 15) return t('gallery.rxSlotNoon')
  if (hour < 18) return t('gallery.rxSlotAfternoon')
  return t('gallery.rxSlotEvening')
}

function clockOf(ts: number): string {
  const d = new Date(ts)
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0')
}

/* 事件标题/详情：与病情观察页同一套口径（那边是页面内函数，这里按同样的键拼）。
   两边若改文案键，记得一起改（P1 抽成共享 service）。 */
function evTitle(e: any): string {
  if (e.kind === 'given') return t('galleryIn.recGiven') + (e.drug ? ' · ' + e.drug : '')
  if (e.kind === 'daily') return t('health.ev.daily')
  if (e.kind === 'med') return t('health.ev.med')
  if (e.kind === 'weight') return t('health.ev.weight') + ' ' + (e.weightKg || '') + 'kg'
  if (e.kind === 'vital') {
    const p: string[] = []
    if (typeof e.temperature === 'number') p.push(e.temperature + '℃')
    if (typeof e.respRate === 'number') p.push(e.respRate + t('health.vRespUnit'))
    return t('health.ev.vital') + (p.length ? ' ' + p.join(' · ') : '')
  }
  if (e.kind === 'vet') return t('health.ev.vet') + (e.clinic ? ' · ' + e.clinic : '')
  if (e.kind === 'note') return t('health.ev.note')
  if (e.kind === 'symptom') {
    const sp = SYMPTOMS.find((x: any) => x.kind === e.symptom)
    let base = sp ? t(sp.labelKey) : t('health.ev.symptom')
    if (typeof e.stoolScore === 'number') base += ' · ' + e.stoolScore + '/7'
    if (e.severity) base += ' · ' + t('health.sev' + e.severity)
    return base
  }
  return t('health.ev.note')
}

function evDetail(e: any): string {
  if (e.kind === 'given') {
    // 必须用 slotHourAt 的槽位钟点（凌晨归前一晚最后一顿），不能用自然钟点：01:57 会显示成「早」
    return slotLabel(e.slotHour ? e.slotHour : new Date(e.at).getHours())
  }
  const bits: string[] = []
  if (e.kind === 'daily') {
    // 键名要跟病情观察页对齐（health.d.no/half/ok）：原来这里写的是 health.appetitePoor 一族，
    // 语言包里根本没有，记录 tab 会直接把这串原始 key 显示给用户
    // 索引必须对齐 Gambit 的取值 0=不吃 / 1=吃一半 / 2=正常（见 health-event.ts 与 health.vue 的 dailyRows）。
    // 原来前面多挂一个 ''，把 2（正常）顶成了「吃一半」——日程记录列表显示错就是这个。
    // 和病情观察页时间线同一口径：四项都带标签列出来，摘要和详情才不会再打架。
    const pick = (v: any, keys: string[]) => (typeof v === 'number' && keys[v] !== undefined) ? t(keys[v]) : ''
    const ap = pick(e.appetite, ['health.d.no', 'health.d.half', 'health.d.ok'])
    const wt = pick(e.water, ['health.d.less', 'health.d.ok', 'health.d.more'])
    const lt = pick(e.litter, ['health.d.none', 'health.d.ok', 'health.d.less', 'health.d.loose'])
    const en = pick(e.energy, ['health.d.low', 'health.d.mid', 'health.d.good'])
    if (ap) bits.push(t('health.d.appetite') + ' ' + ap)
    if (wt) bits.push(t('health.d.water') + ' ' + wt)
    if (lt) bits.push(t('health.d.litter') + ' ' + lt)
    if (en) bits.push(t('health.d.energy') + ' ' + en)
  }
  if (e.kind === 'symptom' && (e.count || 1) > 1) bits.push('×' + e.count)
  if (e.note) bits.push(String(e.note).slice(0, 24))
  return bits.join(' · ')
}

function openEventInHealth(e?: any) {
  // 按顿打卡不是健康事件：点它回到对应的医嘱卡（打开抽屉看那次记录），别跳去病情观察页
  if (e && e.kind === 'given') {
    const rx = getPrescription(String(e.rxId || '')) || rxList.value.find(p => p.id === e.rxId)
    if (rx) openRx(rx)
    return
  }
  // 记录的详情/编辑仍在病情观察页（那里有完整表单）。
  // 必须把点中的那条 id 带过去：原来固定跳 ?seg=record，落地在"补记"分段，
  // 看不到刚点的那条详情（实测 major）。带上 eventId 让健康页打开后直接铺这条。
  const id = e && e.id ? String(e.id) : ''
  goPage('/pages/health/health?seg=record' + (id ? '&eventId=' + encodeURIComponent(id) : ''))
}

/** 删除卡片：级联取消它派生的提醒（deletePrescription 内部处理） */
function doDeleteRx() {
  const p = curRx.value
  if (!p) return
  deletePrescription(p.id)
  // 以盘上为准重读：写盘失败时卡片会回到列表里，不能靠本地数组假装删掉了
  refreshRx()
  // 提醒也一起重读：deletePrescription 已经撤了它派生的提醒，
  // 但列表不重读就会停在旧状态（用户看到"删了卡、提醒还在"，以为没删掉）
  refreshTodos()
  // 提醒也一起重读：deletePrescription 已经撤了它派生的提醒，
  // 但列表不重读就会停在旧状态（用户看到"删了卡、提醒还在"，以为没删掉）
  refreshTodos()
  curRx.value = null
  rxConfirmDel.value = false
  showToast(storageWriteFailed() ? say('toast.t064') : say('toast.t013'))
}
async function openRxOrigin() {
  const id = curRx.value?.imageMomentId
  if (!id) return
  const list = listMoments()
  const m = list.find(x => x.id === id)
  if (!m) { uni.showToast({ title: say('toast.t017'), icon: 'none' }); return }
  await ensureFull(m)
  const url = fullOf(m)
  if (url) uni.previewImage({ urls: [url], current: 0 })
}

/** 待办归属猫：老数据没 petId 时按当前猫，和列表过滤口径一致 */
function todoPetId(r: Reminder): string {
  return r.petId || activePetId() || 'legacy'
}

function toggleTodo(r: Reminder) {
  if (r.status === 'done') {
    r.status = 'pending'
    // 手动撤销完成：重新标记为「我盯着」，让它还能提起
    try {
      const pid = todoPetId(r)
      rememberWatching(pid, watchingText(r.title, loadPersonaId()), r.id, r.title)
    } catch { /* 不影响待办状态 */ }
  } else {
    r.status = 'done'
    if (r.notifyId) void cancelReminder(r.notifyId).catch(() => {})
    try {
      const pid = todoPetId(r)
      resolveWatching(pid, r.id, watchingText(r.title, loadPersonaId(), true))
    } catch { /* 不影响待办状态 */ }
  }
  persistTodos()
  uni.showToast({ title: r.status === 'done' ? say('toast.t036') : say('toast.t102'), icon: 'none' })
}

/* ===== 日程卡片：整块从「档案」页的 PLAN 分段搬过来 =====
   注意 allTodos 是「已按当前猫过滤」的视图，直接 saveReminders(allTodos)
   会把别的猫的提醒一起抹掉。落盘统一走 persistTodos：其它猫的条目原样带回去，
   当前猫的条目以 allTodos 为准（增删改都覆盖）。 */
function persistTodos() {
  const pid = activePetId()
  const all = loadReminders()
  const others = pid ? all.filter(r => r.petId && r.petId !== pid) : []
  saveReminders([...others, ...allTodos.value])
}

const CAT_META: Record<ReminderCategory, { icon: string; label: string }> = {
  medicine: { icon: '💊', label: '用药' },
  deworm: { icon: '🐛', label: '驱虫' },
  bath: { icon: '🛁', label: '洗澡' },
  visit: { icon: '🏥', label: '复诊' },
  urgent: { icon: '🚨', label: '急症' },
  // 医嘱观察：单独的图标，别混进"吃药"或"其它"（用户要看得出这是医生要求盯的项目）
  watch: { icon: '👀', label: '观察' },
  other: { icon: '⏰', label: '其它' }
}

/** 有分类用分类图标，没有就按标题关键词猜 */
function reminderIcon(r: Reminder) {
  if (r.category && CAT_META[r.category]) return CAT_META[r.category].icon
  const t = r.title || ''
  if (/医院|看病|医|复诊/.test(t)) return '🏥'
  if (/药|喂药|驱虫/.test(t)) return '💊'
  if (/洗澡|洗/.test(t)) return '🛁'
  if (/买|粮|罐|采购/.test(t)) return '🛒'
  return '⏰'
}
/** 是否要显示标签行（分类/重复/提前） */
function hasRemMeta(r: Reminder): boolean {
  return !!(r.advance || r.until || (r.repeat && r.repeat !== 'none') || (r.category && r.category !== 'other'))
}

/** 疗程截止日：吃 7 天的药，用户要知道"到哪天为止" */
function untilLabel(r: Reminder): string {
  if (!r.until) return ''
  const d = new Date(r.until)
  const p2 = (n: number) => (n < 10 ? '0' + n : String(n))
  return p2(d.getMonth() + 1) + '/' + p2(d.getDate())
}

/**
 * 重复节奏的显示键。
 * 老数据只有 daily/weekly、没有 intervalDays，走最后两行兜底；
 * 医嘱里的驱虫药「每月一次」现在带 intervalDays=30，标签才不会写成"每天"。
 */
function repeatTagKey(r: Reminder): string {
  if (!r.repeat || r.repeat === 'none') return ''
  const d = r.intervalDays || 0
  if (d >= 26) return 'galleryIn.repMonthly'
  if (d >= 13) return 'galleryIn.repBiweekly'
  if (d >= 6) return 'galleryIn.t02'
  if (d >= 2) return 'galleryIn.repEvery2'
  return 'galleryIn.t01'
}

/** 表单里的重复档位 ↔ 存储字段（repeat + intervalDays）的唯一映射点 */
const REPEAT_OPTS: { value: string; label: string; days: number }[] = [
  { value: 'none', label: 'l10nFix.repOnce', days: 0 },
  { value: 'daily', label: 'galleryIn.t01', days: 1 },
  { value: 'every2', label: 'galleryIn.repEvery2', days: 2 },
  { value: 'weekly', label: 'galleryIn.t02', days: 7 },
  { value: 'biweekly', label: 'galleryIn.repBiweekly', days: 14 },
  { value: 'monthly', label: 'galleryIn.repMonthly', days: 30 }
]

/** 老数据没有 intervalDays：weekly 认成每周，其余 daily 认成每天 */
function repeatOptValueOf(r: Reminder): string {
  if (!r.repeat || r.repeat === 'none') return 'none'
  const d = r.intervalDays || 0
  if (d >= 26) return 'monthly'
  if (d >= 13) return 'biweekly'
  if (d >= 6) return 'weekly'
  if (d >= 2) return 'every2'
  return r.repeat === 'weekly' ? 'weekly' : 'daily'
}
const ADVANCE_OPTS: { v: number; label: string }[] = [
  { v: 0, label: 'l10nFix.advNone' },
  { v: 10, label: 'l10nFix.adv10' },
  { v: 30, label: 'l10nFix.adv30' },
  { v: 60, label: 'l10nFix.adv60' }
]
const CAT_OPTS: { value: ReminderCategory; icon: string; label: string }[] = [
  { value: 'medicine', icon: '💊', label: '用药' },
  { value: 'deworm', icon: '🐛', label: '驱虫' },
  { value: 'bath', icon: '🛁', label: '洗澡' },
  { value: 'visit', icon: '🏥', label: '复诊' },
  { value: 'urgent', icon: '🚨', label: '急症' },
  { value: 'other', icon: '⏰', label: '其它' }
]

const showRemForm = ref(false)
/* 200% 字号 + 键盘：视口只剩一半时 92% 封顶的抽屉放不下表单，第二排「重复」「分类」被压到按钮条后面。
   键盘弹起时把抽屉撑到可用高度（视口高度 - 键盘），并用紧凑间距把顶部留白让给表单。
   H5 / iOS Safari 里 fixed 不随键盘缩，所以用 visualViewport 算出键盘高度垫在遮罩底部。 */
const remKb = ref(0)
function syncRemKb() {
  const vv: any = (window as any).visualViewport
  if (!vv) return
  const kb = Math.round(window.innerHeight - vv.height - (vv.offsetTop || 0))
  remKb.value = kb > 120 ? kb : 0
}
watch(showRemForm, (open) => {
  const vv: any = (window as any).visualViewport
  if (!vv) return
  if (open) { vv.addEventListener('resize', syncRemKb); vv.addEventListener('scroll', syncRemKb); syncRemKb() }
  else { vv.removeEventListener('resize', syncRemKb); vv.removeEventListener('scroll', syncRemKb); remKb.value = 0 }
})
// 下滑关闭提醒表单：有输入时拦下，不静默丢数据
const remDrag = useSheetDrag({ onDismiss: () => {
  // 有输入就不让手势关掉 —— 表单没有专用放弃确认框，
  // 让用户明确点「取消」，避免一滑丢掉填了一半的提醒。
  if (formTitle.value) return false
  closeRemForm()
} })
const editingId = ref<string | null>(null)
const formTitle = ref('')
const titleFocus = ref(false)
/** 事项没写就不让按钮看起来"能点" */
const canSave = computed(() => formTitle.value.trim().length > 0)
const formDate = ref('')
const formTime = ref('')
const formRepeat = ref<string>('none')   // 取值见 REPEAT_OPTS（none/daily/every2/weekly/biweekly/monthly）
const formCategory = ref<ReminderCategory>('other')
const formImportant = ref(false)
const formAdvance = ref(0)

function pad2(n: number): string { return String(n).padStart(2, '0') }
function dateStr(d: Date): string {
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate())
}
function composeRemindAt(d: string, t: string): number {
  const [y, m, dd] = d.split('-').map(Number)
  const [hh, mm] = t.split(':').map(Number)
  return new Date(y, (m || 1) - 1, dd || 1, hh || 0, mm || 0, 0, 0).getTime()
}
function fmtTimeText(d: string, t: string): string {
  const target = new Date(composeRemindAt(d, t))
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const that = new Date(target.getFullYear(), target.getMonth(), target.getDate())
  const diff = Math.round((that.getTime() - today.getTime()) / 86400000)
  if (diff === 0) return say('gallery.today') + ' ' + t
  if (diff === 1) return say('gallery.tomorrow') + ' ' + t
  if (diff === 2) return say('gallery.dayAfter') + ' ' + t
  return (target.getMonth() + 1) + '/' + target.getDate() + ' ' + t
}
/** 列表里时间只占一列：2026-12-06T20:00 → 12/6 20:00 */
function shortTime(t: string): string {
  const s = String(t || '')
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})[T ]?(\d{2}:\d{2})?/)
  if (!m) return s
  const [, y, mo, d, hm] = m
  const md = Number(mo) + '/' + Number(d)
  const head = y === String(new Date().getFullYear()) ? md : y.slice(2) + '/' + md
  return hm ? head + ' ' + hm : head
}
const formDateLabel = computed(() => {
  if (!formDate.value) return t('gallery.pickDate')
  const target = new Date(composeRemindAt(formDate.value, formTime.value || '00:00'))
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const that = new Date(target.getFullYear(), target.getMonth(), target.getDate())
  const diff = Math.round((that.getTime() - today.getTime()) / 86400000)
  const md = (target.getMonth() + 1) + '/' + target.getDate()
  if (diff === 0) return t('gallery.todayDot', [md])
  if (diff === 1) return t('gallery.tomorrow') + ' · ' + md
  if (diff === 2) return t('gallery.dayAfter') + ' · ' + md
  if (target.getFullYear() !== today.getFullYear()) {
    return target.getFullYear() + '/' + (target.getMonth() + 1) + '/' + target.getDate()
  }
  return md
})

function resetForm() {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  formTitle.value = ''
  formDate.value = dateStr(d)
  formTime.value = '10:00'
  formRepeat.value = 'none'
  formCategory.value = 'other'
  formImportant.value = false
  formAdvance.value = 0
}

function openAdd() {
  editingId.value = null
  resetForm()
  showRemForm.value = true
  /* 不再自动聚焦输入框：一打开就弹键盘，面板只剩半屏，「提前提醒」「标记为重要」
     直接被按钮条盖住、滚不到（第 16 轮 繁体/200% 复验 major）。用户点了输入框再弹键盘，
     这时 .sheet-mask.kb 会把面板撑满并压缩留白。 */
  titleFocus.value = false
}

function openWiki(r: Reminder) {
  if (!r || r.source !== 'wiki' || !r.entryId) return
  uni.navigateTo({ url: '/pages/wiki/detail?id=' + encodeURIComponent(r.entryId) + '&from=gallery' })
}

function openEdit(r: Reminder) {
  editingId.value = r.id
  formTitle.value = r.title || ''
  if (typeof r.remindAt === 'number' && r.remindAt > 0) {
    const d = new Date(r.remindAt)
    formDate.value = dateStr(d)
    formTime.value = pad2(d.getHours()) + ':' + pad2(d.getMinutes())
  } else {
    const d = new Date(); d.setDate(d.getDate() + 1)
    formDate.value = dateStr(d)
    formTime.value = '10:00'
  }
  formRepeat.value = repeatOptValueOf(r)
  formCategory.value = r.category || 'other'
  formImportant.value = !!r.important
  formAdvance.value = r.advance || 0
  showRemForm.value = true
}

function closeRemForm() { showRemForm.value = false; titleFocus.value = false }
function onDateChange(e: any) { if (e && e.detail && e.detail.value) formDate.value = e.detail.value }
function onTimeChange(e: any) { if (e && e.detail && e.detail.value) formTime.value = e.detail.value }

function saveReminder() {
  const title = formTitle.value.trim().slice(0, 20)
  if (!title) {
    showToast(say('toast.t007'))
    titleFocus.value = false
    nextTick(() => { titleFocus.value = true })
    return
  }
  const remindAt = composeRemindAt(formDate.value, formTime.value)
  /**
   * 过去的时间不能存。
   *
   * Android 的 AlarmManager 对过去时刻要么立刻触发一次、要么被 ROM 直接丢弃，
   * 而界面上会显示"存好了"——用户等到点了发现没响，只会认为提醒坏了。
   * 留 60 秒容差：选"现在"（同一分钟）仍然算有效。
   */
  if (remindAt < Date.now() - 60000) {
    showToast(say('toast.t130'))
    return
  }
  const timeText = fmtTimeText(formDate.value, formTime.value)

  // 表单档位 → 存储字段：档位归 repeat，间隔归 intervalDays（两者必须同时写，否则会残留上一次的值）
  const repOpt = REPEAT_OPTS.find(o => o.value === formRepeat.value) || REPEAT_OPTS[0]
  const repRepeat: Reminder['repeat'] = repOpt.days > 0 ? 'daily' : 'none'
  const repInterval = repOpt.days > 1 ? repOpt.days : undefined

  if (editingId.value) {
    const r = allTodos.value.find(x => x.id === editingId.value)
    if (r) {
      r.title = title
      r.timeText = timeText
      r.remindAt = remindAt
      r.repeat = repRepeat
      r.intervalDays = repInterval
      // 改了节奏就要清掉老的"每日钟点表"，否则每周/每月的那条还会被按天展开
      if (repOpt.days !== 1 && r.times) { r.times = undefined; r.perDay = repOpt.days > 1 ? 0 : 1 }
      r.category = formCategory.value
      r.important = formImportant.value
      r.advance = formAdvance.value
    }
  } else {
    allTodos.value.unshift({
      // 加随机后缀：纯 Date.now() 在同一毫秒内连建两条会撞 id，
      // 之后按 id 删除/完成会误伤另一条
      id: 'r_' + Date.now() + '_' + Math.floor(Math.random() * 10000),
      title,
      originalText: title,
      timeText,
      createdAt: Date.now(),
      status: 'pending',
      remindAt,
      repeat: repRepeat,
      intervalDays: repInterval,
      category: formCategory.value,
      important: formImportant.value,
      advance: formAdvance.value,
      source: 'manual',
      petId: activePetId() || undefined
    } as Reminder)
  }
  persistTodos()
  // 只写 localStorage 不会响：必须交给系统调度
  const saved = editingId.value
    ? allTodos.value.find(x => x.id === editingId.value)
    : allTodos.value[0]
  /* 成功提示必须等系统闹钟真的排上再弹：先弹「记下了，到点我提醒你」而排程失败，
     用户会以为提醒设好了（UX 评审阻断 B4）。失败要可见、可重试。 */
  const isEditRem = !!editingId.value
  if (saved) {
    void armReminder(saved).then((ok) => {
      if (!ok) { showToast(say('gallery.remSaveFail')); return }
      // 排上了但系统通知被关着：如实说会不响（顶部也有横幅兜底）
      if (notifyBlocked.value) { showToast(say('remNotify.t01')); return }
      showToast(say(isEditRem ? 'toast.t055' : 'toast.t084'))
    })
  } else {
    showToast(say(isEditRem ? 'toast.t055' : 'toast.t084'))
  }
  closeRemForm()
}

/** 把一条待办真正交给系统调度；插件缺失时排程器内部降级，不抛错。
 *  返回是否排程成功：调用方据此决定提示成功还是失败（不再假成功）。 */
function armReminder(r: Reminder): Promise<boolean> {
  if (!r.remindAt) return Promise.resolve(true)
  return scheduleReminder(r).then((notifyId) => {
    r.notifyId = notifyId
    persistTodos()
    return true
  }).catch(() => false)
}
function doneReminder(r: Reminder) {
  // 重复项不标 done：把时间推到下一个周期，继续留在列表里。
  // 原来一律标 done，结果"每天喂药"响一次就再也不响了（repeat 只是个标签）。
  if (r.repeat && r.repeat !== 'none') {
    /* 医嘱「吃药」待办：✓ 就是给这一次吃药打卡 —— 原来只把提醒时间往后推，
       不写 givenLog → 医嘱卡片的早/晚格子、本周喂药周表全不变，两套打卡互不相通，
       而且 +1 天会把当天 21:00 的晚顿一起跳过（iOS 复验 major）。
       现在：先按顿记一条（和卡片「记一次」同一份 givenLog），再滚到下一个顿/次日。 */
    let marked = false
    if (r.source === 'rx' && r.rxId && r.category === 'medicine') {
      const rx = loadPrescriptions().find(p => p.id === r.rxId)
      if (rx) {
        const at = Date.now()
        /* 这一顿已经记过（例如刚点过卡片「记一次」）：提示「这顿已经记过了」，只把提醒推进到下一顿，
           不再覆盖那条记录 —— 原来 ✓ 走的是 markGiven 直写，绕过了 commitGiven 的重复拦截，
           随后点「撤销」会把当天唯一那条记录也删掉（第 20 轮 iOS major）。 */
        if (givenSlotTaken(rx, at)) {
          showToast(say('gallery.slotAlready'))
        } else {
          const nextRx = markGiven(rx.id, at)
          if (nextRx) {
            marked = true
            if (curRx.value && curRx.value.id === nextRx.id) {
              curRx.value = { ...nextRx, givenLog: (nextRx.givenLog || []).slice() }
            }
            refreshRx()
            offerGivenUndo({ rxId: nextRx.id, at })
          }
        }
      }
    }
    const now = Date.now()
    /* 多钟点的医嘱：下一个时刻要跳过「今天已经打过卡的顿」——
       例如早顿已记，21:25 点 ✓ 应滚到明天 09:00，而不是把 09:00 再提醒一次。 */
    let next = 0
    if (r.source === 'rx' && r.rxId && r.category === 'medicine'
      && Array.isArray(r.times) && r.times.length && !(r.intervalDays && r.intervalDays > 1)) {
      const rxNow = loadPrescriptions().find(x => x.id === r.rxId)
      next = nextUnfedDoseAt(r.times, rxNow, now)
    }
    if (!next) next = nextRepeatAt(r, now)
    r.remindAt = next
    r.timeText = formatAt(next)
    if (r.notifyId) void cancelReminder(r.notifyId).catch(() => {})
    r.notifyId = undefined
    persistTodos()
    armReminder(r)
    try {
      const pid = todoPetId(r)
      resolveWatching(pid, r.id, watchingText(r.title, loadPersonaId(), true))
    } catch { /* 不影响待办状态 */ }
    // 一天满额时 markGiven 返回 null（当天已记满该喂顿数）：仍推进提醒，但如实提示
    if (r.source === 'rx' && r.rxId && r.category === 'medicine' && !marked) {
      showToast(say('toast.t068'))
      return
    }
    showToast(say('toast.t133', [formatAt(next)]))
    return
  }
  r.status = 'done'
  if (r.notifyId) void cancelReminder(r.notifyId).catch(() => {})
  try {
    const pid = todoPetId(r)
    resolveWatching(pid, r.id, watchingText(r.title, loadPersonaId(), true))
  } catch { /* 不影响待办状态 */ }
  persistTodos()
  showToast(say('toast.t085'))
}
/** 多钟点医嘱的下一个未喂顿：今天剩下的钟点里跳过已打卡的顿，没有再排明天起 */
function nextUnfedDoseAt(times: string[], p: Prescription | undefined, now: number): number {
  try {
    const st = p ? doseStateOf(p, now) : null
    const fed = new Set<number>((st && st.slots ? st.slots : []).filter(s => s.at).map(s => s.hour))
    const pts = times.map(t => {
      const [h, m] = String(t).split(':').map(Number)
      return { h: h || 0, m: m || 0 }
    }).sort((a, b) => a.h - b.h || a.m - b.m)
    const base = new Date(now)
    for (let d = 0; d < 8; d++) {
      for (const t of pts) {
        const at = new Date(base)
        at.setDate(at.getDate() + d)
        at.setHours(t.h, t.m, 0, 0)
        const ts = at.getTime()
        if (ts <= now) continue
        if (d === 0 && fed.has(t.h)) continue
        return ts
      }
    }
  } catch { /* 忽略 */ }
  return 0
}

async function removeReminder(r: Reminder): Promise<boolean> {
  const ok = await dlg.value?.ask({
    /* en 是小号眉标：原来填的同一句中文，弹窗里「删掉这条提醒？」重复两遍 */
    en: t('eyebrow.delete'),
    title: t('gallery.delRemTitle'),
    content: t('gallery.delRemBody'),
    confirmText: t('gallery.delRemOk'),
    cancelText: t('gallery.delRemCancel'),
    danger: true
  })
  if (!ok) return false
  allTodos.value = allTodos.value.filter(x => x.id !== r.id)
  if (r.notifyId) void cancelReminder(r.notifyId).catch(() => {})
  persistTodos()
  showToast(say('toast.t050'))
  return true
}
async function deleteEditing() {
  const id = editingId.value
  if (!id) return
  const r = allTodos.value.find(x => x.id === id)
  if (!r) { closeRemForm(); return }
  // 先问、再关：点「再想想」只关确认框，留在编辑弹层（原来先 closeRemForm 再弹确认，
  // 反悔就落回列表、正在改的内容也跟着没了 —— UX 走查 #4）。
  const removed = await removeReminder(r)
  if (removed) closeRemForm()
}

/** 超过这个条数说明列表很长，档案页那版用来控制内嵌滚动；这里整页滚，仅留作参考 */
const REM_PREVIEW = 4

type VideoItem = { date: string; quote: string; duration: string }


/* ===== 认识天数：只留"共处的时间"，不再放亲密度分数与连续打卡 =====
 * 分数是对关系的打分，连续天数是打卡 KPI，两者都不是桥；
 * 但"和它认识第 N 天"是你们共同经历的时间，留下。
 */
const knownDays = ref(1)

/** 从这只猫自己的领养日算；老数据没有 createdAt 才回落到 App 首次启动日 */
function refreshStats() {
  const pet = listPets().find(p => p.id === activePetId())
  if (pet?.createdAt) {
    knownDays.value = Math.max(1, Math.floor((Date.now() - pet.createdAt) / 86400000) + 1)
    return
  }
  const first = readStore('cat_first_day_v1')
  const t = first ? Date.parse(first.replace(/-/g, '/')) : NaN
  knownDays.value = Number.isFinite(t) ? Math.max(1, Math.floor((Date.now() - t) / 86400000) + 1) : 1
}
refreshStats()

import { readPetName } from '../../services/pet-identity'
const catName = ref(readPetName())
const multiPet = ref(false)

/* ===== 医嘱原图：美好瞬间整块搬去「档案」页后，这里只留读全图的两个工具函数 ===== */
const thumbs = reactive<Record<string, string>>({})
const fulls = reactive<Record<string, string>>({})

async function ensureFull(m?: Moment | null) {
  if (!m || fulls[m.id]) return
  const u = await resolveFull(m)
  if (u) fulls[m.id] = u
}
function fullOf(m: Moment) { return fulls[m.id] || thumbs[m.id] || '' }

/* 对话录像：功能还没做，列表先空着。
   以前这里写死了两条 11/28、11/27 的假录像，让页面永远"有内容"。
   现在从空开始，做出来再出现。 */
const videos = ref<VideoItem[]>([])

function playVideo(_v: VideoItem) { showToast(say('toast.t021')) }

/* ===== toast ===== */
const { text: toastText, show: showToast } = useToast(2000)
/** 页面内确认弹窗（删待办二次确认） */
const dlg = ref<InstanceType<typeof AppDialog> | null>(null)

/** 通知权限被拒（或精确闹钟受限）时提醒用户去开，否则提醒永远不响 */
const notifyBlocked = ref(false)
const notifyExactDenied = ref(false)
function refreshNotifyState() {
  const wasBlocked = notifyBlocked.value
  notifyBlocked.value = hasNativeReminder() && reminderPermission() === 'denied'
  notifyExactDenied.value = hasNativeReminder() && exactAlarmState() === 'denied'
  // 刚在系统里开了权限：之前"只存不排"的提醒要立刻补排，否则这一条就哑了
  if (wasBlocked && !notifyBlocked.value) {
    try { syncNative() } catch { /* 忽略 */ }
  }
}
/**
 * 三种"提醒会不响/会晚"的原因，一次只提示最要命的那个：
 *   ① 通知权限被拒 → 根本不响
 *   ② 精确闹钟未允许 → 可能晚几分钟
 *   ③ 电池优化未放行 → 华为/小米在息屏冻结应用，实测闹钟被推迟（最隐蔽，排第三）
 */
const warnTextKey = computed(() => {
  if (notifyBlocked.value) return 'remNotify.t01'
  if (notifyExactDenied.value) return 'remNotify.t03'
  if (batteryLimited.value) return 'remNotify.t05'
  return ''
})
const batteryLimited = ref(false)
function refreshBatteryState() {
  batteryLimited.value = hasNativeReminder() && !isBatteryWhitelisted()
}
function goNotifySettings() {
  if (notifyBlocked.value) openNotificationSettings()
  else if (notifyExactDenied.value) openExactAlarmSettings()
  else if (batteryLimited.value) openBatterySettings()
}
onShow(() => { refreshNotifyState(); refreshBatteryState(); healthRev.value++ })

onLoad(() => {
  uni.setNavigationBarColor({ frontColor: '#000000', backgroundColor: '#f3eee4' })
  uni.setNavigationBarTitle({ title: t('nav.gallery') })
})
onShow(() => {
  // 导航栏标题 / tabBar 文字来自静态配置，按当前语言重设一遍
  applyChrome()
  refreshStats()
  refreshTodos()
  refreshRx()
  catName.value = readPetName()
  petRev.value++             // 记录 tab 重读当前猫的数据
  // 单猫不标名字（"汤圆 · 和它认识 2 天"里名字是废话），多猫必须标
  multiPet.value = listPets().length > 1
  // 必须在 refreshRx 之后：先有列表，才能滚到那一行
  consumeFocus()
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
/* ---------- 栏目头 ---------- */
.section-head { flex: none; padding: 12rpx 32rpx 18rpx; }
.section-kicker {
  display: block;
  font-family: var(--mono);
  font-size: var(--fs-micro);
  font-weight: 600;
  line-height: 1;
  letter-spacing: 4rpx;
  color: var(--rust);
}
.section-title {
  display: block;
  font-family: var(--serif);
  font-size: var(--fs-title);
  font-weight: 700;
  line-height: 1.2;
  letter-spacing: 8rpx;
  color: var(--ink);
  margin-top: 10rpx;
}

/* ---------- 内容区 ---------- */
.content { flex: 1; min-height: 0; width: 100%; box-sizing: border-box; padding: 0 32rpx 24rpx; }

/* ① 一行关系条：只是信息，不加底框——加框会被当成可点的输入框 */
.relation-pet {
  font: 500 max(22rpx, 11px)/1 var(--sans); color: var(--rust-deep);
  margin-right: 10rpx; flex: none;
}
.seg-bar {
  display: flex; gap: 8rpx; margin: 4rpx 4rpx 16rpx;
  padding: 6rpx; border-radius: 999rpx;
  background: rgba(33, 30, 26, .05);
}
.seg-item {
  box-sizing: border-box;
  flex: 1; display: flex; align-items: center; justify-content: center;
  min-height: 46.5px; border-radius: 999rpx;
  font: 500 max(25rpx, 12px)/1 var(--sans); color: var(--muted);
}
.seg-item.on { background: var(--paper); color: var(--ink); }

.rec-bar { display: flex; gap: 8rpx; padding: 2rpx 4rpx 12rpx; flex-wrap: wrap; }
.rec-chip {
  display: flex; align-items: center; min-height: 44px; padding: 0 22rpx;
  border-radius: 999rpx; border: 2rpx solid var(--line);
  font: 400 max(21rpx, 11px)/1 var(--sans); color: var(--muted);
}
.rec-chip.on { background: var(--rust-soft); border-color: rgba(169,80,47,.28); color: var(--rust-deep); }

.rec-empty { padding: 60rpx 20rpx; display: flex; flex-direction: column; align-items: center; gap: 18rpx; }
.rec-empty-t { font: 400 max(24rpx, 11px)/1.5 var(--sans); color: var(--faint); }
.rec-empty-btn {
  display: flex; align-items: center; min-height: 46.5px; padding: 0 32rpx;
  border-radius: 999rpx; background: var(--rust); color: #fff;
  font: 500 max(24rpx, 11px)/1 var(--sans);
}

.rec-day { margin-top: 6rpx; }
.rec-day-hd {
  display: flex; align-items: center; gap: 12rpx;
  min-height: 46.5px; padding: 0 4rpx;
  border-bottom: 2rpx solid var(--line);
}
.rec-day-t { font: 600 max(24rpx, 11px)/1 var(--sans); color: var(--ink); }
.rec-day-n { font: 400 max(20rpx, 11px)/1 var(--mono); color: var(--faint); }

.rec-row { display: flex; align-items: baseline; gap: 12rpx; padding: 16rpx 4rpx; border-bottom: 2rpx solid rgba(33,30,26,.05); }
.rec-time { flex: none; min-width: 72rpx; white-space: nowrap; font: 400 max(21rpx, 11px)/1.3 var(--mono); color: var(--faint); }
.rec-t { flex: 1; min-width: 0; font: 500 max(24rpx, 11px)/1.3 var(--sans); color: var(--ink); }
.rec-s { flex: none; font: 400 max(21rpx, 11px)/1.3 var(--sans); color: var(--muted); max-width: 260rpx; }


.relation-bar {
  padding: 10rpx 4rpx 12rpx;
  margin-bottom: 12rpx;
  border-bottom: 2rpx solid var(--line);
  /* 猫名和"认识 N 天"要在同一行：.relation-line 是 display:block，
     容器不是 flex 时猫名会独占一行，看着像多了一行标题 */
  display: flex; align-items: baseline; gap: 8rpx;
}
.relation-line {
  display: block; flex: 1; min-width: 0;
  font: 600 var(--fs-caption)/1.4 var(--mono);
  letter-spacing: 1rpx;
  color: var(--muted);
}
.bar {
  height: 8rpx;
  border-radius: var(--r-pill);
  margin-top: 12rpx;
  background: var(--line);
  overflow: hidden;
}
.bar-fill {
  height: 100%;
  border-radius: var(--r-pill);
  background: linear-gradient(90deg, var(--rust), #c97a56);
  transition: width .8s cubic-bezier(.22, 1, .36, 1);
}

/* 栏目标题 */
/* ===== 医嘱卡片 ===== */
/* 标题行抬到同页浮层/卡片之上并显式接点击：复验里「存过第一张医嘱后两个入口点不动」，
   先排除被后续卡片或残留层盖住的可能（点击热区已由 .add-pill::after 补到 48px）。 */
.rx-head { position: relative; z-index: 3; display: flex; align-items: center; gap: 16rpx; flex-wrap: wrap; row-gap: 14rpx; margin: 8rpx 0 24rpx; }
/* 标题必须完整：四个字被挤成「医嘱卡 / 片」比换行还难看。
   给 flex:none + nowrap，空间不够时让按钮整行换下去，标题不受委屈。 */
.rx-head .block-title { flex: none; white-space: nowrap; }
.rx-head .block-en { flex: none; }
/* 按钮成组：整排同行或整排换行靠右，不会被拆成一边一个 */
.rx-acts { display: flex; gap: 16rpx; margin-left: auto; flex: none; }
/* ===== 两种「新增」共用同一个控件 =====
   原来是两个东西：日程区一枚 28px 实心圆（连 44px 触控线都不到），
   医嘱区一枚 34px 淡底药丸。同一个屏、同一个动作，长得完全不像。
   现在抽成一个 .add-pill：形状、字号、热区只有一处定义，不会再各自漂移。 */
.add-pill {
  position: relative; flex: none;
  margin-left: auto; padding: 0 22rpx; min-height: 64rpx;
  display: flex; align-items: center;
  border-radius: 999rpx;
  background: var(--rust-soft); border: 2rpx solid rgba(169,80,47,.26);
  /* iOS Safari 对非原生控件的点击委托需要 cursor:pointer 更稳；并去掉 300ms 延迟 */
  cursor: pointer;
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
}
.add-pill text { font: 500 max(26rpx, 11px)/1 var(--sans); color: var(--rust-deep); }
/* 药丸视觉只有 35px 高，伪元素把热区补到 96rpx=48px（平板实测「＋记件事」80×35dp）。 */
.add-pill::after {
  content: ''; position: absolute; left: -6rpx; right: -6rpx;
  top: 50%; transform: translateY(-50%); height: 112rpx;   /* 56px 热区：小屏手指略偏上也能点到 */
}
.add-pill:active { transform: scale(.96); }
/* 并排两个药丸时，只有第一个保留 auto 外边距，否则两颗会被推到看不见 */
.rx-acts .add-pill { margin-left: 0; }

/* 观察记录摘要卡：和医嘱卡片同区，但底色略偏青，一眼能分出"这是我记的观察" */
.health-card {
  margin: 0 0 22rpx; padding: 20rpx 24rpx; border-radius: var(--r-card-in);
  border: 2rpx solid rgba(126,200,184,.34); background: rgba(126,200,184,.09);
}
.health-card:active { transform: scale(.995); }
/* P0-5：一级健康记录入口卡（与已有观察摘要同色系，更亮一点） */
.hc-entry { display: flex; align-items: center; margin: 0 0 18rpx; padding: 22rpx 24rpx; border-color: rgba(53, 112, 106, .34); background: rgba(126, 200, 184, .14); }
.hc-entry-main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.hc-entry-t { font: 600 16px/1.3 var(--serif); color: #2b5f59; }
.hc-entry-s { margin-top: 6rpx; font: 400 12px/1.5 var(--sans); color: var(--muted); }
.hc-entry-r { flex: none; display: flex; flex-direction: column; align-items: flex-end; margin-left: 16rpx; }
.hc-entry-c { font: 500 11px/1.3 var(--sans); color: var(--muted); text-align: right; }
.hc-entry-go { margin-top: 6rpx; font: 600 14px/1.2 var(--sans); color: #2b5f59; }
.hc-top { display: flex; align-items: baseline; gap: 12rpx; }
/* 标题 + 条数 + › 是一组，整组可点（去健康页）；药丸在这组之外，各点各的 */
.hc-hit { flex: 1; min-width: 0; display: flex; align-items: baseline; gap: 12rpx; }
.hc-title { flex: none; font: 600 max(26rpx, 11px)/1.2 var(--serif); color: #35706a; }
/* 条数承担「时间窗」：标题已经叫「观察摘要」，别在这里再写一遍"近 3 天"。
   flex:1 + min-width:0 让它先被压缩而不是把右边药丸挤出去 */
.hc-count{
  flex: 1; min-width: 0;
  font: 400 max(20rpx, 11px)/1 var(--mono); color: var(--faint);
    white-space: normal; overflow-wrap: anywhere;
}
.hc-body { display: block; }
.hc-go { flex: none; font: 400 var(--caret-size)/1 var(--sans); color: var(--caret); }
/* 「记观察」：视觉是小药丸，不抢标题的注意力；
   热区靠伪元素补到 46.5px（本项目实测 = 48dp），否则 20px 的药丸点不着。
   margin-left 是给左边的 › 留出距离：真机上两者贴着，看着像一个按钮里塞了字。 */
.hc-log {
  position: relative; flex: none; align-self: center;
  margin-left: 10rpx;
  padding: 0 14rpx; min-height: 36rpx;
  display: flex; align-items: center;
  border-radius: 999rpx;
  background: rgba(255, 255, 255, .62);
  border: 1rpx solid rgba(53, 112, 106, .3);
}
.hc-log text { font: 500 max(20rpx, 11px)/1 var(--sans); color: #35706a; }
.hc-log::after {
  content: ''; position: absolute; left: -4rpx; right: -4rpx;
  top: 50%; transform: translateY(-50%); height: 46.5px;
}
.hc-log:active { transform: scale(.95); }
.hc-brief {
  display: block; margin-top: 8rpx;
  font: 400 max(24rpx, 11px)/1.5 var(--sans); color: var(--ink);
}
.hc-danger { display: flex; align-items: center; gap: 10rpx; margin-top: 10rpx; }
.hc-dot {
  width: 26rpx; height: 26rpx; border-radius: 50%; flex: none;
  font: 700 max(18rpx, 11px)/26rpx var(--sans); text-align: center; color: #fff;
}
.hc-dtext { font: 400 max(21rpx, 11px)/1.4 var(--sans); }
/* 危险信号发生在哪天：窗口外的信号已经不报了，但"3 天前那次"和"今天"分量不同 */
.hc-don { flex: none; font: 500 max(20rpx, 11px)/1 var(--mono); color: var(--faint); }
.hc-danger.urgent .hc-dot { background: var(--rust-deep); }
.hc-danger.urgent .hc-dtext { color: var(--rust-deep); }
.hc-danger.soon .hc-dot { background: #c98a4b; }
.hc-danger.soon .hc-dtext { color: #a26a2f; }

/* 疗程复盘卡：视觉上比观察摘要更"轻"（一条陈述，不是提醒），
   所以沿用 glass 卡基类，只加一道锈红左边线把它和医嘱列表区分开 */
.rx-review {
  margin: 0 0 22rpx; padding: 20rpx 24rpx; border-radius: var(--r-card-in);
  border-left: 4rpx solid var(--rust);
}
.rr-title { display: block; font: 600 max(26rpx, 11px)/1.2 var(--serif); color: var(--ink); }
.rr-text {
  display: block; margin-top: 8rpx;
  font: 400 max(24rpx, 11px)/1.5 var(--sans); color: var(--ink);
}

.rx-list {
  border-radius: var(--r-card-in); background: rgba(255,255,255,.6);
  border: 2rpx solid var(--line); padding: 8rpx 22rpx; margin-bottom: 30rpx;
}
/* 行高从 44px 抬到 52px：这一行现在有第二行文案 + 一个打卡按钮，44px 挤不下。
   小屏 / 200% 字号下文案会折行，所以上下给内边距、高度交给内容撑开，不再写死一行。 */
.rx-row {
  display: flex; align-items: center; gap: 14rpx;
  min-height: 104rpx; padding: 16rpx 0; box-sizing: border-box;
  border-bottom: 2rpx solid var(--line-soft); transition: background .35s ease;
}
.rx-row:last-child { border-bottom: none; }
/* 刚存好的那张：底色 + 左侧一条锈红。闪一下就撤，不做成"已选中" */
.rx-row.flash {
  background: var(--rust-soft);
  box-shadow: inset 4rpx 0 0 var(--rust);
}
.rx-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 8rpx; }
/* 标题与来源徽章放不下时徽章另起一行，不把标题挤成省略号 */
.rx-trow { display: flex; align-items: center; flex-wrap: wrap; gap: 6rpx 10rpx; min-width: 0; }
.rx-t {
  flex: 0 1 auto; min-width: 0;
  font: 500 max(26rpx, 11px)/1.35 var(--sans); color: var(--ink);
  white-space: normal; overflow-wrap: anywhere; word-break: break-word;
}
/* 来源用一个词说完：「原图」/「自录」。完整合规措辞只放在抽屉里，
   否则列表上会出现「未经核验」和「已核对」并排打架。
   原来 19rpx=9.88px，比副标题（11.44px）还小 —— 合规上最关键的一条信息
   却是全页最小的字。抬到 22rpx=11px，至少和副标题同档。 */
.rx-badge {
  flex: none;
  font: 600 max(22rpx, 11px)/1 var(--mono);
  letter-spacing: 0.5rpx;
  padding: 4rpx 10rpx;
  border-radius: var(--r-pill);
  color: var(--faint);
  background: rgba(33, 30, 26, .05);
  border: 1rpx solid rgba(33, 30, 26, .08);
}
.rx-badge.photo {
  color: var(--rust-deep);
  background: rgba(169, 80, 47, .10);
  border-color: rgba(169, 80, 47, .18);
}
/* 今天还没喂：实底而不是描边——这是要动手的事，不是标签 */
.rx-due {
  flex: none;
  font: 700 max(21rpx, 11px)/1 var(--sans);
  padding: 6rpx 12rpx;
  border-radius: var(--r-pill);
  color: var(--paper);
  background: var(--rust);
}
/* 第二行：状态 + 疗程天数。两段都可能是空串，空的时候不留占位。
   小屏 / 200% 字号下按顿标签一行放不下，改为可折行、行距给足。 */
.rx-srow { display: flex; align-items: center; flex-wrap: wrap; gap: 8rpx 10rpx; min-width: 0; }
/* 第三行：卡面元信息（吃药时间 · 条数 · 核对状态），小字压在状态行下面 */
.rx-meta {
  font: 400 max(20rpx, 11px)/1.45 var(--sans); color: var(--faint);
  white-space: normal; overflow-wrap: anywhere; word-break: break-word;
}
.rx-s {
  font: 400 max(22rpx, 11px)/1.45 var(--sans); color: var(--faint);
  white-space: normal; overflow-wrap: anywhere; word-break: break-word;
}
/* 到点没喂：锈红。原来靠一枚实底徽章，现在状态本身变色——同一行里不必说两遍 */
.rx-s.due { color: var(--rust); font-weight: 600; }
.rx-s.rx-ended { color: rgba(33, 30, 26, .34); }
.rx-course { flex: none; font: 500 max(21rpx, 11px)/1.35 var(--mono); color: var(--faint); white-space: nowrap; }

/* 按顿的状态：每顿一个小组「早 09:12」。已喂=墨色，到点未记=琥珀，未到点=淡。
   小屏上三顿一行放不下时折到第二行，不互相挤压、不截字。 */
.rx-slots { display: flex; align-items: center; flex-wrap: wrap; gap: 8rpx 14rpx; min-width: 0; }
.rx-slot { display: flex; align-items: baseline; gap: 5rpx; flex: none; }
.rx-slot-l { font: 500 max(21rpx, 11px)/1.35 var(--sans); color: var(--faint); white-space: nowrap; }
.rx-slot-t { font: 500 max(21rpx, 11px)/1.35 var(--mono); color: var(--faint); white-space: nowrap; }
.rx-slot.done .rx-slot-t { color: var(--ink); }
.rx-slot.done .rx-slot-l { color: var(--muted); }
.rx-slot.due .rx-slot-t { color: var(--rust); font-weight: 600; }
.rx-slot.due .rx-slot-l { color: var(--rust); }
/* 下一顿加一条下划线：一屏里五六张卡，得让眼睛先落在"现在该喂的那顿" */
.rx-slot.next .rx-slot-l { font-weight: 700; color: var(--muted); }
/* 行尾箭头按字符渲染，行高默认 normal 会让它在基线上偏，视觉重心对不齐标题 */
/* 和左边「记一次」拉开 20px。实测原来只隔 8px，想点箭头进详情、
   结果落在胶囊上就是多记一次 —— 这是破坏性误触，不是"手感差"。 */
.rx-go { flex: none; margin-left: 24rpx; font-size: var(--caret-size); line-height: 1; color: var(--caret); }
/* 行内打卡：视觉 36px，热区用伪元素撑到 46.5px（= 48dp）。
   不许靠视觉撑：行高 52px 里塞一颗 48px 的实心块，这一行会变成两个大按钮抢位置 */
.rx-given-row {
  position: relative; flex: none;
  min-height: 72rpx; padding: 10rpx 20rpx; box-sizing: border-box;
  display: flex; align-items: center; justify-content: center;
  border-radius: 999rpx;
  background: rgba(169, 80, 47, .1);
  border: 2rpx solid rgba(169, 80, 47, .38);
}
.rx-given-row text { font: 600 max(21rpx, 11px)/1.3 var(--sans); color: var(--rust-deep); white-space: nowrap; }
.rx-given-row::after {
  content: ''; position: absolute; left: -2rpx; right: -2rpx;
  top: 50%; transform: translateY(-50%); height: 46.5px;
}
.rx-given-row:active { background: rgba(169, 80, 47, .18); }
/* 打卡撤销条：深色浮在底部，和米纸底拉开对比，一眼看到「撤销」在哪。
   bottom 加 58px 是给 tabBar 让位——gallery 是 tab 页，不是一个普通二级页。 */
.given-undo {
  /* 放顶部（导航栏下方）而不是底部：底部会把列表最后一张卡的时间行/「记一次」按钮盖住
     （复验 major）。抽屉内不再用这条全局条（见 template v-if 与 .rx-undo-inline）。
     900 会被详情抽屉（1200）盖住，抬到 1250、时间面板 1300 之下。 */
  position: fixed; left: 32rpx; right: 32rpx; z-index: 1250;
  top: calc(52px + env(safe-area-inset-top)); bottom: auto;
  display: flex; align-items: center; gap: 16rpx;
  min-height: 52px; padding: 0 12rpx 0 24rpx;
  border-radius: var(--r-pill);
  background: rgba(33, 30, 26, .93);
  box-shadow: 0 10rpx 30rpx rgba(0, 0, 0, .2);
  animation: gu-in .22s cubic-bezier(.22, 1, .36, 1) both;
}
@keyframes gu-in {
  from { opacity: 0; transform: translateY(14rpx); }
  to { opacity: 1; transform: translateY(0); }
}
.gu-t { flex: 1; font: 400 max(24rpx, 12px)/1.3 var(--sans); color: #fff; }
.gu-btn {
  flex: none; min-height: 48px; display: flex; align-items: center;
  padding: 0 20rpx; border-radius: var(--r-pill);
  font: 600 max(24rpx, 12px)/1 var(--sans); color: #ffd9c2;
}
.gu-btn:active { opacity: .65; }

/* 没有医嘱时只留一句说明，不再套虚线框：
   右上已经有「＋ 记一张」，再加一个虚线框就是同一件事说两遍 */
.rx-empty {
  padding: 0 4rpx 8rpx; margin-bottom: 26rpx;
  display: flex; flex-direction: column; align-items: flex-start; gap: 16rpx;
}
.rx-empty text { font: 400 max(22rpx, 11px)/1.5 var(--sans); color: var(--faint); }
/* 空态不能只有一句话：这里本来就是个死胡同，给一个能点的出口 */
.rx-empty-btn {
  display: inline-flex; align-items: center; justify-content: center;
  min-height: 46.5px; padding: 0 30rpx;
  border-radius: var(--r-pill);
  background: var(--rust-soft);
  border: 2rpx solid rgba(169, 80, 47, .26);
}
.rx-empty-btn text { font: 600 max(24rpx, 11px)/1 var(--sans); color: var(--rust-deep); }
.rx-empty-btn:active { transform: scale(.96); }
.rx-mask {
  position: fixed; inset: 0; background: rgba(33,30,26,.4);
  /* 原来是 100，比 H5 的 tabBar 还低 —— 抽屉底部那颗「收好」被导航栏压住半截 */
  z-index: 1200;
  display: flex; align-items: flex-end; justify-content: center;
}
.rx-sheet {
  width: 100%; max-height: 86vh;
  /* flex 列：内容区滚动 + 底部操作固定。原来整块 overflow-y:auto，
     小屏 iPhone 上「收好/删除确认」被挤出屏幕底部、够不到。 */
  display: flex; flex-direction: column;
  overflow: hidden;
  padding: 32rpx 36rpx 0; border-radius: 32rpx 32rpx 0 0;
  background: var(--paper);
}
.rx-scroll {
  flex: 1 1 auto; min-height: 0;
  overflow-y: auto; overscroll-behavior: contain; -webkit-overflow-scrolling: touch;
}
.rx-scroll::-webkit-scrollbar { width: 0; height: 0; }
.rx-foot {
  flex: 0 0 auto;
  padding: 12rpx 0 calc(28rpx + env(safe-area-inset-bottom));
  background: var(--paper);
}
.rx-sheet-en { font: 600 max(22rpx, 11px)/1 var(--mono); letter-spacing: 3rpx; color: var(--rust); }
/* Material 3 的底部弹层顶部有一根把手；这里配了真实下拉手势，不是只画一根条。
   把手视觉 72rpx，热区同样用伪元素补到 88rpx —— 自己定的 44px 规矩自己也得守。 */
.rx-grab {
  position: relative;
  display: flex; align-items: center; justify-content: center;
  min-height: 72rpx; margin: -24rpx 0 4rpx;
}
.rx-grab::after {
  content: ''; position: absolute; left: 0; right: 0;
  top: 50%; transform: translateY(-50%); height: 88rpx;
}
.rx-grab-bar { width: 72rpx; height: 8rpx; border-radius: 999rpx; background: rgba(33, 30, 26, .18); }
.rx-sheet-title { display: block; margin-top: 10rpx; font: 600 32rpx/1.3 var(--serif); color: var(--ink); }
.rx-sheet-src { display: block; margin-top: 8rpx; font: 500 max(20rpx, 11px)/1.3 var(--mono); letter-spacing: 1rpx; color: var(--faint); }
/* 「来自 X 的就诊」：文字小，但热区必须 ≥48dp —— 抽屉里的可点项点不着最气人 */
.rx-from-visit {
  display: flex; align-items: center; gap: 8rpx;
  min-height: 48px;
  font: 500 max(22rpx, 11px)/1.3 var(--sans); color: var(--rust);
  text-underline-offset: 3px;
}
.rx-from-visit:active { opacity: .6; }
.rx-from-go { flex: none; margin-left: 4rpx; font: 400 var(--caret-size)/1 var(--sans); color: var(--caret); }
.rx-wiki { display: flex; align-items: center; justify-content: space-between; margin: 14rpx 0 4rpx; padding: 16rpx 20rpx; border-radius: 14rpx; background: rgba(169, 80, 47, .07); border: 2rpx solid rgba(169, 80, 47, .28); }
.rx-wiki-t { font: 600 max(24rpx, 11px)/1.4 var(--sans); color: var(--rust-deep); }
.rx-wiki-go { font: 700 30rpx/1 var(--sans); color: var(--rust-deep); }
.rx-dis {
  /* 原来是一整块淡红底 + 红字，和录入页顶部那条合规声明重复，
     抽屉里读起来像又弹了一次警告。改成一行小字：内容不删，音量降低。 */
  margin: 14rpx 0 6rpx; padding: 0 2rpx;
  font: 400 max(21rpx, 11px)/1.55 var(--sans); color: var(--faint);
}
.rx-raw {
  display: block; padding: 18rpx; border-radius: 12rpx; background: rgba(255,255,255,.7);
  font: 400 max(25rpx, 11px)/1.65 var(--sans); color: var(--ink); white-space: pre-wrap;
  /* 连续 ASCII/emoji 长串不折行会从右缘溢出被切掉（真机实测 major） */
  overflow-wrap: anywhere; word-break: break-word;
}
.rx-item { display: flex; align-items: flex-start; flex-wrap: wrap; gap: 8rpx 12rpx; padding: 18rpx 0; border-bottom: 2rpx solid var(--line-soft); }
.rx-kind { flex: none; font: 600 max(22rpx, 11px)/1.45 var(--sans); color: var(--rust-deep); white-space: nowrap; }
.rx-item-body { flex: 1 1 0; min-width: 120rpx; display: flex; flex-direction: column; gap: 6rpx; }
.rx-detail { font: 400 max(24rpx, 11px)/1.5 var(--sans); color: var(--ink); overflow-wrap: anywhere; word-break: break-word; }
.rx-raw-line { font: 400 max(21rpx, 11px)/1.4 var(--sans); color: var(--faint); overflow-wrap: anywhere; word-break: break-word; }
/* 自动 · 来源「BID」 · 改：不写"系统自动"，写成可追溯的原文出处 */
.rx-auto { font: 400 max(21rpx, 11px)/1.4 var(--sans); color: var(--muted); }
.rx-auto-go { margin-left: 10rpx; color: var(--rust-deep); border-bottom: 1rpx solid rgba(140,74,52,.4); }
.rx-acts { display: flex; align-items: stretch; gap: 16rpx; margin-top: 26rpx; }
.rx-act {
  box-sizing: border-box;
  flex: 1; min-height: 88rpx;
  display: flex; align-items: center; justify-content: center;
  border-radius: var(--r-pill);
  border: 2rpx solid var(--line);
  font: 600 max(23rpx, 11px)/1 var(--mono);
  letter-spacing: 1rpx;
  color: var(--rust-deep);
  background: rgba(255, 255, 255, .55);
}
.rx-act:active { transform: scale(.97); }
/* 「删掉」不可逆，不该和「改一下」同权重：去掉描边和底色，只留一行文字。
   热区仍按 88rpx 保留，不然降权降成了点不到。 */
.rx-act.del {
  flex: 0 0 auto; min-width: 128rpx;
  border-color: transparent; background: none;
  color: var(--faint); font-weight: 500;
}
.rx-del-confirm { margin-top: 26rpx; display: flex; flex-direction: column; gap: 14rpx; }
.rx-del-confirm > text { font: 500 max(22rpx, 11px)/1.5 var(--sans); color: var(--rust-deep); text-align: center; }
.rx-del-acts { display: flex; gap: 16rpx; }
.rx-del-btn {
  box-sizing: border-box;
  flex: 1; min-height: 88rpx;
  display: flex; align-items: center; justify-content: center;
  border-radius: var(--r-pill);
  border: 2rpx solid var(--line);
  font: 600 max(23rpx, 11px)/1 var(--mono);
  color: var(--muted);
}
.rx-del-btn.danger { color: #b04a2a; border-color: rgba(176, 74, 42, .4); background: rgba(176, 74, 42, .07); }
.rx-ck { flex: none; margin-left: auto; font: 400 max(21rpx, 11px)/1.45 var(--sans); color: var(--faint); white-space: nowrap; }
/* 待核对：可点，明显区别于已核对；热区撑到 48rpx 高 */
.rx-ck.todo { color: var(--rust-deep); text-decoration: underline; text-underline-offset: 4rpx; padding: 0 0 0 16rpx; min-height: 44px; display: inline-flex; align-items: center; }
.rx-origin { margin-top: 24rpx; text-align: center; font: 500 max(23rpx, 11px)/1.4 var(--sans); color: var(--rust-deep); }
.rx-sheet-btn {
  margin-top: 20rpx; min-height: 88rpx; border-radius: 999rpx;
  display: flex; align-items: center; justify-content: center; background: var(--rust);
}
.rx-sheet-btn {
  margin-top: 20rpx;
}
.rx-sheet-btn text { font: 600 max(27rpx, 12px)/1 var(--serif); color: var(--paper); }

/* 打卡区第二行：时间和次数分开显示，热区不缩 */
.rx-given-count { font: 500 max(22rpx, 11px)/1.3 var(--mono); color: var(--faint); }

/* 「拆成条目」出口：只存原文的卡上唯一能到提醒的路 */
.rx-split {
  display: flex; flex-direction: column; gap: 4rpx;
  margin-top: 18rpx; padding: 18rpx 22rpx; min-height: 88rpx;
  border-radius: var(--r-card-in);
  background: var(--rust-soft);
  border: 2rpx solid rgba(169, 80, 47, .24);
}
.rx-split:active { background: rgba(169, 80, 47, .16); }
.rx-split-t { font: 600 max(25rpx, 12px)/1.2 var(--sans); color: var(--rust-deep); }
.rx-split-s { font: 400 max(21rpx, 11px)/1.3 var(--sans); color: var(--muted); }

/* 补记入口：文字小，但热区给满 48dp（抽屉里的可点项点不着最气人） */
.rx-given-back {
  /* 紧跟在「记一次」右边：两个都是"补记录"的动作，隔开半个屏反而看不出是一组 */
  flex: 1 1 auto;
  display: flex; align-items: center; justify-content: flex-start;
  margin-left: 12rpx;
  min-height: 48px; margin-top: -4rpx;
  font: 500 max(24rpx, 12px)/1.3 var(--sans); color: var(--muted);
  text-decoration: underline; text-underline-offset: 3px;
}

/* 补记时间面板（自绘，不用系统 ActionSheet） */
.at-mask {
  position: fixed; inset: 0; background: rgba(33, 30, 26, .42);
  z-index: 1300; display: flex; align-items: flex-end; justify-content: center;
}
.at-card {
  width: 100%; padding: 28rpx 32rpx calc(28rpx + env(safe-area-inset-bottom));
  border-radius: 32rpx 32rpx 0 0; background: var(--paper);
}
.at-title { display: block; padding: 6rpx 0 16rpx; font: 600 30rpx/1.3 var(--serif); color: var(--ink); }
.at-opt {
  display: flex; align-items: center; min-height: 48px;
  border-top: 2rpx solid var(--line);
  font: 400 max(26rpx, 12px)/1 var(--sans); color: var(--ink);
}
.at-cancel { justify-content: center; border-top: 0; margin-top: 8rpx; color: var(--muted); }
.at-days { display: flex; gap: 16rpx; padding: 0 0 14rpx; }
.at-day {
  flex: 1; display: flex; align-items: center; justify-content: center;
  min-height: 48px; border-radius: 999rpx; box-sizing: border-box;
  border: 2rpx solid var(--line); background: rgba(255, 255, 255, .6);
  font: 500 max(26rpx, 12px)/1 var(--sans); color: var(--muted);
}
.at-day.on { background: var(--rust); border-color: var(--rust); color: var(--paper); }
.at-time-v { margin-left: auto; color: var(--rust-deep); font-weight: 600; }
.at-ok { justify-content: center; color: var(--rust-deep); font-weight: 600; }

.rx-undo-inline {
  flex: 0 0 100%; width: 100%;
  display: flex; align-items: center; justify-content: space-between; gap: 12rpx;
  margin-top: 12rpx; padding: 8rpx 8rpx 8rpx 20rpx; border-radius: 16rpx;
  background: rgba(33, 30, 26, .9); color: #fff; box-sizing: border-box;
}
.rx-undo-inline .rx-undo-btn {
  flex: none; min-height: 36px; padding: 0 22rpx;
  background: rgba(255, 255, 255, .16); border-color: rgba(255, 255, 255, .3);
  color: #ffd9c2; font-weight: 600;
}
.rx-ui-t { flex: 1; font: 400 max(23rpx, 11px)/1.3 var(--sans); color: #fff; }
.rx-undo-inline .rx-undo-btn { color: #ffd9c2; }
/* 喂药打卡 */
.rx-given {
  /* 允许换行：补记入口原来和"今天喂了"挤在同一行，右端被压到贴边、还折成两行 */
  display: flex; align-items: center; justify-content: space-between; gap: 16rpx; flex-wrap: wrap;
  margin-top: 20rpx; padding: 16rpx 18rpx;
  border-radius: 12rpx; background: rgba(33,30,26,.04);
}
/* 自己占一整行：原来是 wrap + space-between，按顿标签被挤到"共 6 次"右边，
   一行里塞了「上次/共N次/看记录/早/晚」五组信息，看着像一行乱码。 */
.rx-given-info { display: flex; flex-direction: column; gap: 6rpx; min-width: 0; flex: 0 0 100%; }
.rx-given-info:active { opacity: .72; }
.rx-given-title { font: 500 max(24rpx, 11px)/1.3 var(--sans); color: rgba(33,30,26,.72); }
/* 到点了还没喂——这是这张单子唯一的"现在要做"的事，值得一个颜色 */
.rx-given-title.due { color: var(--rust); font-weight: 700; }
/* 抽屉里的按顿明细：每顿一个可点格子。空的可点=补记，有时间的点两下=撤销 */
.rx-slotline {
  display: flex; align-items: center; gap: 10rpx; flex-wrap: wrap;
  flex: 0 0 100%; margin-top: 14rpx;
  /* 标签视觉 28px，热区靠伪元素撑到 44px，上下各多出 8px。
     不给下面留这 8px，点「记一次」的顶部会落到标签的隐形热区上。 */
  margin-bottom: 10rpx;
}
/* 每顿一个"标签"，不是药丸按钮：
   原来 40px 高的圆角药丸里塞 10px 字，四周空、字还压在基线下，
   两个并排看着像两块补丁。改成 32px 高、8px 圆角的实心淡底，
   热区用伪元素补到 44px（视觉轻、手指够得着）。 */
.rx-sl {
  position: relative;
  display: inline-flex; align-items: center; gap: 6rpx;
  min-height: 28px; padding: 4rpx 12rpx; box-sizing: border-box;
  border-radius: 7px;
  background: rgba(33, 30, 26, .045);
}
.rx-sl::after {
  content: ''; position: absolute; left: -2rpx; right: -2rpx;
  top: 50%; transform: translateY(-50%); height: 44px;
}
.rx-sl:active { background: rgba(169, 80, 47, .10); }
.rx-sl.done { background: rgba(126, 200, 184, .20); }
.rx-sl.due { background: rgba(169, 80, 47, .10); }
.rx-sl-l { font: 500 max(20rpx, 11px)/1.35 var(--sans); color: var(--faint); white-space: nowrap; }
.rx-sl-t { font: 600 max(22rpx, 11px)/1.35 var(--mono); color: var(--ink); letter-spacing: -.2rpx; white-space: nowrap; }
.rx-sl.done .rx-sl-l { color: rgba(53, 112, 106, .9); }
.rx-sl.due .rx-sl-t, .rx-sl.due .rx-sl-l { color: var(--rust); }
/* 当前这顿用加粗，不用下划线：10px 的中文下面画一条线，看着像打错字的标记 */
.rx-sl.next .rx-sl-l, .rx-sl.next .rx-sl-t { font-weight: 700; }
.rx-sl.next .rx-sl-l { color: var(--ink); }
.rx-sl-t.asking { color: var(--rust-deep); }

/* 撤销确认条：整条宽度、两个按钮各一半，点击热区够 */
.rx-undo-bar {
  margin-top: 12rpx; padding: 14rpx 16rpx;
  border-radius: var(--r-card-in);
  background: rgba(169, 80, 47, .07);
  border: 2rpx solid rgba(169, 80, 47, .22);
}
.rx-undo-t { display: block; font: 400 max(21rpx, 11px)/1.4 var(--sans); color: var(--rust-deep); }
.rx-undo-btns { display: flex; gap: 12rpx; margin-top: 10rpx; }
.rx-undo-btn {
  box-sizing: border-box;
  flex: 1; min-height: 42px; display: flex; align-items: center; justify-content: center;
  border-radius: var(--r-pill); background: rgba(255,255,255,.75);
  border: 2rpx solid var(--line);
  font: 500 max(22rpx, 11px)/1 var(--sans); color: var(--muted);
}
.rx-undo-btn.danger { color: #fff; background: var(--rust); border-color: var(--rust); }
.rx-undo-btn:active { transform: scale(.985); }
.rx-sl-t.picked { color: var(--rust-deep); font-weight: 700; }

.rx-given-sub { display: flex; align-items: center; gap: 16rpx; flex-wrap: wrap; }
.rx-given-time { font: 400 max(22rpx, 11px)/1.3 var(--sans); color: rgba(33,30,26,.45); }
.rx-hist-link { font: 500 max(22rpx, 11px)/1.3 var(--sans); color: var(--rust); }

/* 按天回顾 */
.rx-hist {
  margin-top: 12rpx; padding: 10rpx 18rpx 14rpx;
  border-radius: 12rpx; background: rgba(33,30,26,.03);
}
.rx-hist-day {
  display: flex; align-items: baseline; gap: 14rpx;
  padding: 10rpx 0; border-bottom: 2rpx solid rgba(33,30,26,.055);
}
.rx-hist-day:last-child { border-bottom: none; }
.rx-hist-date { flex: none; width: 84rpx; font: 600 max(23rpx, 11px)/1.3 var(--serif); color: var(--ink); }
.rx-hist-times { flex: 1; min-width: 0; font: 500 max(23rpx, 11px)/1.4 var(--mono); color: rgba(33,30,26,.66); }
.rx-hist-flag { flex: none; font: 500 max(21rpx, 11px)/1 var(--sans); color: rgba(33,30,26,.28); }
.rx-hist-flag.short { color: var(--rust); }
.rx-hist-note {
  display: block; margin-top: 12rpx;
  font: 400 max(21rpx, 11px)/1.55 var(--sans); color: rgba(33,30,26,.42);
}
.rx-given-btn {
  /* 76rpx≈41.6px，差 2.4px 不到 44。这是每日动作，不给"差一点点"。 */
  flex: none; min-height: 88rpx; padding: 0 26rpx; border-radius: 999rpx;
  display: flex; align-items: center; justify-content: center;
  background: rgba(169,80,47,.1); border: 2rpx solid rgba(169,80,47,.4);
}
.rx-given-btn text { font: 600 max(24rpx, 11px)/1 var(--sans); color: var(--rust-deep); }

/* ===== 要办的事 ===== */
.todo-block {
  border-radius: var(--r-card-in);
  background: rgba(255,255,255,.6);
  border: 2rpx solid var(--line);
  padding: 8rpx 22rpx;
  margin-bottom: 30rpx;
}
.todo-row { display: flex; align-items: center; gap: 16rpx; min-height: 88rpx; border-bottom: 2rpx solid var(--line-soft); }
.todo-row:last-child { border-bottom: none; }
.todo-dot {
  width: 32rpx; height: 32rpx; border-radius: 50%; flex: none;
  border: 3rpx solid rgba(33,30,26,.3); background: transparent;
}
.todo-row.urgent .todo-dot { border-color: var(--rust); border-radius: 8rpx; }
.todo-row.done .todo-dot { background: var(--rust); border-color: var(--rust); }
.todo-main { flex: 1; display: flex; flex-direction: column; gap: 4rpx; }
.todo-t { font: 500 max(27rpx, 12px)/1.35 var(--sans); color: var(--ink); }
.todo-row.done .todo-t { color: var(--faint); text-decoration: line-through; }
.todo-s { font: 400 max(22rpx, 11px)/1.3 var(--sans); color: var(--faint); }
.todo-flag { flex: none; font: 600 max(22rpx, 11px)/1 var(--sans); color: var(--rust-deep); }
.todo-done-line { padding: 14rpx 0; text-align: center; font: 400 max(22rpx, 11px)/1 var(--sans); color: var(--faint); }

.block-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;          /* 大字号下 REMINDERS + 标题 + 计数 + 按钮一行放不下，允许折行 */
  gap: 8rpx 16rpx;          /* 行间距 8、列间距 16 */
  margin: 8rpx 0 20rpx;
}
.block-en {
  flex: 0 0 100%;           /* 英文小标独占一行，不与中文标题抢宽度 */
  font: 600 var(--fs-micro)/1 var(--mono);
  letter-spacing: 3rpx;
  color: var(--rust);
}
.block-title {
  flex: none;              /* 标题不参与压缩：200%/窄屏下整段 nowrap，挤不下就把后面的计数/按钮折到下一行，绝不拆成单字竖排 */
  white-space: nowrap;
  font: 700 var(--fs-sub)/1.2 var(--serif);
  letter-spacing: 4rpx;
  color: var(--ink);
}
.block-count {
  flex: none;               /* 计数不许缩 */
  font: 500 var(--fs-micro)/1 var(--mono);
  letter-spacing: 1rpx;
  color: var(--muted);
}
.head-gap { flex: 1 1 auto; min-width: 0; }
/* 按钮永远不缩、不换行：它是这一区唯一的操作出口，放大字号也要保持可点 */
.block-head .add-pill { flex: none; white-space: nowrap; }
/* 空状态：一口气缩到 64rpx 上下留白，下面真正的入口（医嘱）才进得了首屏 */
.empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 16rpx;
  padding: 56rpx 0 48rpx;
}
.empty-icon { font-size: 80rpx; opacity: .5; }
.empty-text { font-size: var(--fs-body); line-height: 1.6; color: var(--muted); }
.empty-cta {
  min-height: var(--tap-primary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0 36rpx;
  border-radius: var(--r-pill);
  font: 600 var(--fs-body)/1 var(--serif);
  letter-spacing: 2rpx;
  color: var(--paper);
  background: var(--rust);
}
.empty-cta:active { transform: scale(.96); }
.sub-empty {
  font: italic var(--fs-caption)/1.6 var(--serif);
  color: var(--muted);
  padding: 24rpx 0 8rpx;
}

/* ③ 对话录像列表 */
.video-list { display: flex; flex-direction: column; gap: 16rpx; margin-bottom: 32rpx; }
.video-row {
  display: flex;
  align-items: center;
  gap: 20rpx;
  min-height: var(--tap-primary);
  padding: 16rpx 20rpx;
  border-radius: var(--r-card-in);
  background: rgba(255, 255, 255, .5);
  border: 2rpx solid var(--line);
}
.video-row:active { transform: scale(.99); }
.thumb {
  flex: none;
  width: 120rpx;
  height: 88rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 14rpx;
  background: radial-gradient(circle at 40% 30%, rgba(169, 80, 47, .3), rgba(33, 30, 26, .16));
  border: 2rpx solid rgba(169, 80, 47, .2);
}
.thumb-play { font-size: var(--fs-sub); color: var(--paper); }
.video-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 8rpx; }
.video-date { font: 600 var(--fs-micro)/1 var(--mono); letter-spacing: 2rpx; color: var(--rust); }
.video-quote{
  font: 500 var(--fs-caption)/1.4 var(--serif);
  color: var(--ink);
  
  white-space: normal; overflow-wrap: anywhere;
  
}
.video-dur {
  flex: none;
  font: 500 var(--fs-micro)/1 var(--mono);
  letter-spacing: 1rpx;
  color: var(--paper);
  background: rgba(33, 30, 26, .72);
  padding: 8rpx 12rpx;
  border-radius: var(--r-pill);
}
.list-end {
  text-align: center;
  font-family: var(--serif);
  font-size: var(--fs-caption);
  font-style: italic;
  color: var(--muted);
  padding: 16rpx 0 8rpx;
}

/* ============ 它盯着的日子（整块从档案页 PLAN 分段搬来） ============ */
.rem-warn {
  display: flex; align-items: center; flex-wrap: wrap; gap: 6rpx 12rpx;
  margin: 0 0 16rpx; padding: 18rpx 22rpx;
  border-radius: 26rpx;
  background: rgba(169, 80, 47, .08);
  border: 2rpx solid rgba(169, 80, 47, .28);
}
.rem-warn-t {
  flex: 1 1 auto; min-width: 0;
  /* keep-all：中文只在空格/标点处换行，200% 下不再把「分钟」「晚到」拆开、不产生单字孤行 */
  word-break: keep-all; overflow-wrap: anywhere;
  font: 400 max(22rpx, 11px)/1.5 var(--sans); color: var(--rust-deep);
}
.rem-warn-go {
  flex: none; white-space: nowrap; margin-left: auto;
  font: 600 max(22rpx, 11px)/1 var(--sans); color: var(--rust);
}
.rem-clean { border-color: rgba(169, 80, 47, .38); }
.rem-clean-act, .rem-clean-keep {
  flex: none; padding: 8rpx 18rpx; border-radius: 999rpx;
  font: 600 max(22rpx, 11px)/1 var(--sans);
}
.rem-clean-act { color: var(--rust-deep); background: rgba(255, 255, 255, .7); border: 2rpx solid rgba(169, 80, 47, .32); }
.rem-clean-keep { color: var(--muted); padding-left: 6rpx; padding-right: 6rpx; }
.rem-block {
  /* 头行和第一张卡之间留一口气；整块结束再和下面的 MOMENTS 拉开，
     否则「全部只在你的手机里」会紧贴下一个标题 */
  padding: 8rpx 0 4rpx;
  margin-bottom: 30rpx;
}

/* 单行：图标 + 标题(带标签) + 时间 + 一个圆勾；点整行进编辑抽屉 */
/* 远期提醒折叠头：一行说清"几条 + 最早哪天"，不展开也知道离现在多远 */
.rem-later-head {
  display: flex; align-items: center; gap: 10rpx;
  min-height: 48px; margin-top: 6rpx; padding: 0 4rpx;
  border-top: 2rpx solid var(--line-soft);
}
.rem-later-t { font: 500 max(23rpx, 11px)/1.3 var(--sans); color: var(--muted); }
.rem-later-d { flex: 1; min-width: 0; font: 400 max(21rpx, 11px)/1.3 var(--mono); color: var(--faint); }
.rem-later-chev { flex: none; }
.rem-later-body { animation: histIn .2s ease-out; }
@media (prefers-reduced-motion: reduce) { .rem-later-body { animation: none; } }
/* 远期那几条压暗一档：视觉上就和"最近 7 天"分层了，不用读日期 */
.rem-row.is-later .rem-title { color: var(--muted); font-weight: 400; }
.rem-row.is-later .rem-icon { opacity: .75; }
.rem-soon-empty {
  padding: 18rpx 4rpx;
  font: 400 max(22rpx, 11px)/1.4 var(--sans); color: var(--faint);
}

.rem-row {
  display: flex; align-items: center; flex-wrap: wrap; gap: 6rpx 14rpx;
  min-height: 104rpx; padding: 12rpx 0;
  border-bottom: 2rpx solid var(--line);
}
.rem-row:last-child { border-bottom: none; }
.rem-row:active { background: rgba(169, 80, 47, .05); }
.rem-row.important {
  padding: 12rpx 16rpx;
  border-radius: 16rpx;
  border-bottom: none;
  background: var(--rust-soft);
  box-shadow: inset 0 0 0 2rpx rgba(169, 80, 47, .18);
}
.rem-main { display: flex; align-items: center; gap: 12rpx; min-height: var(--tap-secondary); }
.rem-icon { flex: none; width: 48rpx; height: 48rpx; display: inline-flex; align-items: center; justify-content: center; font-size: var(--fs-sub); line-height: 1; }
/* flex-basis 140px + row 可换行：200% 字号下时间/勾选框放不下时自动换到下一行，
   文字列拿到整行宽，药名不再被压成竖排/把英文单词断成三行（复验 major）。 */
.rem-body { flex: 1 1 140px; min-width: 0; display: flex; flex-direction: column; gap: 4rpx; }
.rem-title-row { display: flex; align-items: center; gap: 8rpx; }
/* rust 压在 rust-soft 底上只有 4.12:1，11px 元信息要到 4.5，换 rust-deep */
.rem-star { flex: none; width: 24rpx; display: inline-flex; align-items: center; justify-content: center; font-size: var(--fs-micro); color: var(--rust-deep); line-height: 1; }
.rem-title {
  flex: 1; min-width: 0;
  font: 600 var(--fs-body)/1.3 var(--serif);
  color: var(--ink);
  /* 允许折行：320px 屏上标题列只剩一百来 px，单行省略会把「观察期结束 · 阿奇霉素（7 …」
     截得看不出是哪张单；时间/日期在右侧 .rem-time 里独立可见，不靠标题完整 */
  white-space: normal; overflow: visible; text-overflow: clip;
  word-break: keep-all; overflow-wrap: anywhere;
}
.rem-meta { display: flex; flex-wrap: nowrap; gap: 8rpx; overflow: hidden; }
.rem-wiki { display: inline-block; margin-top: 6rpx; font: 600 max(20rpx, 11px)/1.2 var(--sans); color: var(--rust-deep); }
.rem-tag {
  display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box;
  min-height: 38rpx; padding: 4rpx 14rpx;
  font: 500 max(20rpx, 11px)/1.15 var(--mono);
  letter-spacing: 1rpx;
  color: var(--rust);
  border-radius: var(--r-pill);
  background: rgba(255, 255, 255, .55);
  border: 1rpx solid rgba(169, 80, 47, .18);
  white-space: nowrap;
}
.rem-time { flex: none; margin-left: auto; font: 500 var(--fs-micro)/1 var(--mono); letter-spacing: 1rpx; color: var(--rust-deep); white-space: nowrap; }
.rem-check {
  position: relative;
  flex: none; width: 72rpx; height: 72rpx;
  display: flex; align-items: center; justify-content: center;
  border-radius: 50%;
  font: 600 var(--fs-caption)/1 var(--sans);
  /* ✓ 是「这条能勾」的唯一提示，非文本对比度要 3:1，.5 只有 2.09 */
  color: rgba(169, 80, 47, .85);
  background: rgba(255, 255, 255, .5);
  border: 2rpx solid rgba(169, 80, 47, .32);
}
/* 视觉 33px 圆点，热区补到 47.8px：左边是待办文字（不可点），扩出去不会误触 */
.rem-check::after { content: ''; position: absolute; inset: -16rpx; border-radius: 50%; }
.rem-check:active { color: var(--paper); background: var(--rust); transform: scale(.94); }
.rem-acts { display: flex; justify-content: flex-end; gap: 16rpx; }
.act {
  display: inline-flex; align-items: center; justify-content: center;
  min-width: var(--tap-secondary); min-height: var(--tap-secondary);
  padding: 0 16rpx; border-radius: 14rpx;
  font: 600 var(--fs-caption)/1 var(--mono);
  color: var(--rust);
  background: var(--rust-soft);
  border: 2rpx solid rgba(169, 80, 47, .18);
}
.act.del { color: var(--muted); background: rgba(33, 30, 26, .05); border-color: var(--line); }
.act:active { transform: scale(.94); }

.rem-empty { display: flex; flex-direction: column; gap: 20rpx; align-items: flex-start; padding: 16rpx 0 8rpx; }
.rem-empty text { font: 500 var(--fs-caption)/1.5 var(--serif); color: var(--muted); }
.rem-empty-btn {
  display: inline-flex; align-items: center; justify-content: center;
  min-height: var(--tap-secondary); padding: 0 26rpx;
  border-radius: var(--r-pill);
  font: 600 var(--fs-caption)/1 var(--mono);
  letter-spacing: 2rpx;
  color: var(--rust);
  background: var(--rust-soft);
  border: 2rpx solid rgba(169, 80, 47, .2);
}
.rem-empty-btn:active { transform: scale(.96); }

.done-head {
  display: flex; align-items: center; justify-content: space-between;
  min-height: var(--tap-secondary);
  margin-top: 12rpx; padding: 16rpx 0 4rpx;
  border-top: 2rpx solid var(--line);
}
.done-label { font: 600 var(--fs-micro)/1 var(--mono); letter-spacing: 2rpx; color: var(--muted); }
.done-arrow { flex: none; margin-left: 6rpx; }
.done-list { padding-top: 8rpx; }
.done-empty { font: 500 var(--fs-caption)/1.5 var(--serif); color: var(--muted); padding: 12rpx 0; }
.done-row .rem-icon { font-size: var(--fs-caption); }
.done-row .rem-title, .done-row .rem-time { color: var(--muted); text-decoration: line-through; }
.card-foot {
  margin-top: 20rpx; padding-top: 18rpx;
  border-top: 2rpx solid var(--line);
  font: 500 var(--fs-micro)/1 var(--mono);
  letter-spacing: 2rpx;
  color: var(--muted);
  text-align: center;
}

/* ============ 记一件事抽屉 ============ */
.sheet-mask {
  position: fixed; inset: 0; z-index: 1000;
  /* 必须 justify-content:center：平板上 .sheet 被 App.vue 限到 max-width，
     不居中就会贴屏幕左边缘（实测弹层只占左上角 1/4）。手机上 max-width 不生效，居中无副作用。 */
  display: flex; align-items: flex-end; justify-content: center;
  background: rgba(33, 30, 26, .42);
}
/* 下滑关闭：把手只接顶部，不和表单输入冲突 */
.grab { touch-action: none; }
.sheet-bottom { transition: transform .22s cubic-bezier(.22, 1, .36, 1); }
.sheet-bottom.dragging { transition: none; }
.sheet-bottom {
  width: 100%; max-width: 750rpx; box-sizing: border-box;
  /* flex 列：可滚区 + 吸底操作区。max-height 封顶，避免平板上内容撑出屏幕。 */
  max-height: 92%;
  display: flex;
  flex-direction: column;
  padding: 20rpx 36rpx 0;
  border-radius: 32rpx 32rpx 0 0;
  /* 这一页没有 .glass 底色，抽屉必须自带不透明背景，否则会透出底下的列表 */
  background: var(--paper);
  /* fill-mode 必须是 backwards 而不是 both：
     both 会在动画结束后把 transform 锁在终值，而手势层是用 inline
     style.transform 写拖动位移的 —— CSS 层叠中 animation 优先级高于
     inline style，结果就是手指拖、弹层纹丝不动。
     backwards 只在动画开始前应用 from（防首帧闪烁），结束后回落到
     元素自身样式，inline transform 才能生效。 */
  animation: sheet-up .26s ease backwards;
}
/* 可滚表单区：单独拿走剩余高度并滚动，触点不与底部按钮重叠 */
.sheet-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  padding-bottom: 8rpx;
}
/* 键盘弹起（remKb>0）时：抽屉撑满可用高度、压掉顶部装饰留白，把空间还给表单 */
.sheet-mask.kb .sheet-bottom { max-height: 100%; padding-top: 8rpx; }
.sheet-mask.kb .grab { margin-bottom: 8rpx; }
.sheet-mask.kb .sheet-en { display: none; }
.sheet-mask.kb .sheet-title { margin-top: 0; }
.sheet-mask.kb .fld { margin-top: 12rpx; }
.sheet-scroll::-webkit-scrollbar { width: 0; height: 0; }
.sheet-bottom::-webkit-scrollbar { width: 0; height: 0; }
.grab { width: 72rpx; height: 8rpx; margin: 0 auto 18rpx; border-radius: var(--r-pill); background: rgba(33, 30, 26, .18); }
.sheet-en { display: block; font: 600 var(--fs-micro)/1 var(--mono); letter-spacing: 4rpx; color: var(--rust); }
.sheet-title { display: block; font: 700 var(--fs-card)/1.2 var(--serif); letter-spacing: 4rpx; color: var(--ink); margin-top: 10rpx; }
/* 吸底操作区：flex:none 独立在滚动区之外，始终贴弹层底部、不压分类行。
   用不透明纸底而非 backdrop-filter，避开「玻璃成为 fixed 包含块」的坑。 */
.sheet-actions {
  flex: 0 0 auto;
  display: flex; gap: 16rpx; margin-top: 12rpx;
  padding: 16rpx 0 calc(24rpx + env(safe-area-inset-bottom));
  background: var(--paper);
  border-top: 2rpx solid var(--line);
}
.sheet-btn {
  box-sizing: border-box;
  flex: 1; min-height: var(--tap-primary);
  display: inline-flex; align-items: center; justify-content: center;
  border-radius: var(--r-pill);
  font: 600 var(--fs-body)/1 var(--serif);
  letter-spacing: 2rpx;
}
.sheet-btn.ghost { color: var(--muted); background: rgba(255, 255, 255, .6); box-shadow: inset 0 0 0 2rpx var(--line); }
.sheet-btn.primary { color: var(--paper); background: var(--rust); }
.sheet-btn.primary.off { opacity: .4; }
.sheet-off-hint { display: block; flex: 0 0 auto; text-align: center; padding: 6rpx 24rpx 0; font: 500 max(22rpx, 11px)/1.4 var(--sans); color: var(--muted); }
.sheet-btn:active { transform: scale(.97); }
.del-line {
  margin-top: 22rpx; padding: 0 6rpx; min-height: 44px; display: flex; align-items: center; justify-content: flex-end;
  /* 对比度：原 rgba(33,30,26,.42) 在纸底上只有 2.5:1（11px 小字最低 4.5），
     看着像"禁用态"，用户找不到删除入口。改 rust-deep（≈6:1）+12px，次要感交给下划线和右对齐。 */
  font: 500 12px/1.4 var(--serif);
  letter-spacing: 1rpx;
  color: var(--rust-deep);
  text-decoration: underline; text-underline-offset: 6rpx;
}
.del-line:active { color: var(--rust); }
@keyframes sheet-up {
  from { opacity: 0; transform: translateY(100%); }
  to { opacity: 1; transform: translateY(0); }
}

.fld { margin-top: 20rpx; }
.fld-k { display: block; font: 600 var(--fs-micro)/1 var(--mono); letter-spacing: 2rpx; color: var(--muted); margin-bottom: 12rpx; }
.fld-input {
  width: 100%; box-sizing: border-box;
  min-height: var(--tap-primary); padding: 0 22rpx;
  border-radius: 16rpx;
  font: 600 var(--fs-body)/1.2 var(--serif);
  color: var(--ink);
  background: rgba(255, 255, 255, .72);
  border: 2rpx solid var(--line);
}
.fld-row { display: flex; gap: 16rpx; margin-top: 20rpx; }
.fld-half { flex: 1; min-width: 0; }
.fld-row .fld-half:first-child { flex: 1.35; }
.fld-row .fld-half:last-child { flex: .85; }
.fld-pick {
  display: flex; flex-direction: column; gap: 8rpx;
  min-height: var(--tap-primary); padding: 16rpx 20rpx;
  border-radius: 16rpx;
  background: rgba(255, 255, 255, .72);
  border: 2rpx solid var(--line);
  box-sizing: border-box;
}
.fld-pick .fld-k { margin-bottom: 0; }
.fld-vrow { display: flex; align-items: baseline; justify-content: space-between; gap: 8rpx; }
.fld-v{ font: 600 var(--fs-body)/1.2 var(--serif); color: var(--rust); white-space: normal; overflow-wrap: anywhere;   }
.fld-caret { flex: none; margin-left: 4rpx; }
.pill-row { display: flex; flex-wrap: wrap; gap: 10rpx; }
.fld-pill {
  display: inline-flex; align-items: center; justify-content: center;
  min-height: var(--tap-secondary); padding: 0 18rpx;
  border-radius: var(--r-pill);
  font: 600 var(--fs-micro)/1 var(--mono);
  letter-spacing: 1rpx;
  color: var(--muted);
  background: rgba(255, 255, 255, .6);
  border: 2rpx solid var(--line);
}
.fld-pill:active { transform: scale(.95); }
.fld-pill.sel { color: var(--paper); background: var(--rust); border-color: rgba(169, 80, 47, .4); }
.fld-inline { display: flex; align-items: center; justify-content: space-between; min-height: var(--tap-primary); margin-top: 22rpx; }
.fld-inline .fld-k { margin-bottom: 0; }
.switch-mini {
  flex: none; width: 88rpx; height: 52rpx; padding: 4rpx;
  box-sizing: border-box;
  display: flex; align-items: center;
  border-radius: var(--r-pill);
  background: rgba(33, 30, 26, .16);
  transition: background .25s ease;
}
.switch-mini.on { justify-content: flex-end; background: var(--rust); }
.switch-mini-dot { width: 44rpx; height: 44rpx; border-radius: 50%; background: var(--paper); box-shadow: 0 2rpx 8rpx rgba(33, 30, 26, .18); }
</style>
