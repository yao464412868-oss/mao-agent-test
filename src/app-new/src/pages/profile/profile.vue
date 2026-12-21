<template>
  <view class="page" :class="{ 'big-font': bigFont }">
    <!-- 原刊头已删；切猫反馈改到猫卡片的名字上 -->

    <!-- 原来这里还有一个「主子档案」大标题，与导航栏重复且吃掉近 100px，已并入上方刊头 -->

    <!-- ============ 猫咪卡片：只有一只时折叠成一行；多只时横滑 + 右侧露出下一张的边 ============ -->
    <view class="cat-strip">
      <!-- 单猫态：不占一整张卡，也不留一个必须滑一次才发现的「加一只」 -->
      <view v-if="cats.length <= 1" class="cat-solo">
        <view class="cat-avatar" :class="{ has: !!avatarOf(cats[0] && cats[0].id) }" @tap="openAvatarMenu(cats[0] && cats[0].id)" role="button" :aria-label="$t('a11y.avatarEdit')">
          <image v-if="avatarOf(cats[0] && cats[0].id)" class="cat-avatar-img" :src="avatarOf(cats[0] && cats[0].id)" mode="aspectFill"></image>
          <image v-else class="cat-avatar-art" src="/static/cat/calm.svg" mode="aspectFit"></image>
        </view>
        <view class="cat-meta">
          <text class="cat-name">{{ cats[0] ? cats[0].name : petName }}</text>
          <text class="cat-flag">{{$t('profile.t01')}}</text>
        </view>
        <view class="cat-add-chip" @tap="openAddCat">
          <text class="cat-add-plus" aria-hidden="true">＋</text><text class="cat-add-txt">{{$t('profile.t02')}}</text>
        </view>
      </view>

      <!-- 多猫态：dots + 「1/3」计数在左，加猫在右（常驻可见）
           之前只有一排 12rpx 的小圆点和 24px 的露出边 —— 用户加了三只猫，
           打开档案页只知道"有一只"，根本不知道右边还有。现在三重提示：
           ① 圆点放大、当前项拉成胶囊；② 明写「2/3」；③ 卡片右缘给一个 › 圆钮。 -->
      <template v-else>
        <view class="cat-strip-head">
          <!-- 圆点本身只做「共几只、现在第几只」的指示，整排是一个 46px 高的热区：
               点一下往后翻一只。之前每个点单独挂 @tap，热区只有 15.6×21.8px，
               手指按不准；拆成三个 44px 的方块又会把点撑到 40px 间距，看着像虚线。 -->
          <view class="cat-dots" @tap="catArrowTap(catCardIndex, cats.length)" role="button" :aria-label="$t('a11y.nextCat')">
            <view
              v-for="(c, i) in cats" :key="c.id"
              class="cat-dot-hit"
            ><view class="cat-dot" :class="{ on: catCardIndex === i }"></view></view>
          </view>
          <view class="cat-head-right">
            <text class="cat-count">{{ catCardIndex + 1 }}<text class="cat-count-total">/{{ cats.length }}</text></text>
            <view class="cat-add-chip" @tap="openAddCat">
              <text class="cat-add-plus" aria-hidden="true">＋</text><text class="cat-add-txt">{{$t('profile.t02')}}</text>
            </view>
          </view>
        </view>
        <swiper
          class="cat-swiper" :current="catCardIndex" :duration="240"
          next-margin="36px"
          @change="onCatSwipe"
        >
          <swiper-item v-for="(c, i) in cats" :key="c.id">
            <view class="cat-card" :class="{ on: c.id === currentPetId }" @tap="pickCatAt(i)">
              <view class="cat-avatar" :class="{ has: !!avatarOf(c.id) }" @tap.stop="openAvatarMenu(c.id)">
                <image v-if="avatarOf(c.id)" class="cat-avatar-img" :src="avatarOf(c.id)" mode="aspectFill"></image>
                <image v-else class="cat-avatar-art" src="/static/cat/calm.svg" mode="aspectFit"></image>
              </view>
              <view class="cat-meta">
                <text class="cat-name" :class="{ flash: nameFlash && c.id === currentPetId }">{{ c.name }}</text>
                <text class="cat-flag">{{ c.id === currentPetId ? $t('profileIn.t01') : (c.isLegacy ? $t('profileIn.t02') : $t('profileIn.t03')) }}</text>
              </view>
              <!-- 箭头始终在：第一只指 ›（下一只），最后一只指 ‹（回上一只）。
                   之前用 v-if 砍掉最后一只的箭头，结果第二只看起来像"坏了" ——
                   有提示和没提示要能看出区别，不能靠用户猜哪只是最后一只。 -->
              <view class="cat-next" @tap.stop="catArrowTap(i, cats.length)" role="button" :aria-label="i === cats.length - 1 ? $t('a11y.prevCat') : $t('a11y.nextCat')">
                <text>{{ i === cats.length - 1 ? '‹' : '›' }}</text>
              </view>
              <!-- 「⋯」就近管理：改名 / 换封面 / 送它走。
                   原来"减"的操作只有设置页深处一行小字，用户以为删不掉 —— 
                   加在第一屏、减在深巷，这是最伤信任的一种不对称。 -->
              <view class="cat-more" @tap.stop="openCatMenu(i)" role="button" :aria-label="$t('a11y.manageCat')"><text aria-hidden="true">⋯</text></view>
            </view>
          </swiper-item>
        </swiper>
      </template>
    </view>

    <!-- 加猫输入条 -->
    <view v-if="addingCat" class="add-cat-bar">
      <input
        v-model="newCatName" class="add-cat-input" maxlength="12"
        :placeholder="$t('profile.t101')" placeholder-style="color:rgba(33,30,26,.35)"
        @confirm="confirmAddCat"
      />
      <view class="add-cat-btn" @tap="confirmAddCat">{{ $t('profile.t02') }}</view>
      <view class="add-cat-cancel" @tap="addingCat = false" role="button" :aria-label="$t('a11y.cancelAdd')">×</view>
    </view>

    <!-- ============ 导出这一周的服药记录：图 / 文字 ============ -->
    <view v-if="medMenuOpen" class="sheet-mask bottom" @tap="medMenuOpen = false">
      <view class="sheet sheet-bottom glass" :class="{ dragging: medMenuDrag.dragging }" :style="medMenuDrag.style" @tap.stop>
        <view class="grab" @touchstart="medMenuDrag.start" @touchmove.stop="medMenuDrag.move" @touchend="medMenuDrag.end" @touchcancel="medMenuDrag.end"></view>
        <text class="sheet-en">{{ $t('eyebrow.sendToVet') }}</text>
        <text class="sheet-title">{{$t('profile.t03')}}</text>
        <!-- 复诊间隔常常不是 7 天。医生想看的是「上次开药到现在」 -->
        <view class="range-row">
          <view class="range-pill" :class="{ on: medRange === 'week' }" @tap="medRange = 'week'">
            <text>{{$t('profile.t04')}}</text>
          </view>
          <view class="range-pill" :class="{ on: medRange === 'course' }" @tap="medRange = 'course'">
            <text>{{$t('profile.t05')}}</text>
          </view>
        </view>
        <text class="range-hint">{{ rangeHint }}</text>
        <view class="menu-list">
          <view class="menu-row" @tap="doExportImage">
            <text>{{$t('profile.t06')}}</text><text class="menu-arrow">›</text>
          </view>
          <view class="menu-row" @tap="doExportText">
            <text>{{$t('profile.t07')}}</text><text class="menu-arrow">›</text>
          </view>
        </view>
        <text class="med-menu-note">{{$t('profile.t08')}}</text>
        <view class="sheet-btns">
          <view class="sheet-btn ghost" @tap="medMenuOpen = false"><text>{{$t('profile.t09')}}</text></view>
        </view>
      </view>
    </view>

    <!-- ============ 生成的图片：当面出示 / 存相册 ============ -->
    <view v-if="reportImg" class="report-viewer" @tap="closeReport">
      <!-- 预览层必须有可见的关闭按钮：原来只有"点背景"一条路，而 .report-wrap
           flex:1 把整块图区都盖住并 @tap.stop，点哪儿都不关；返回键在 H5 直接离开
           档案页（iOS 复验 major）。加 ✕，并让图外的背景区能点关、只有图片本身 stop。 -->
      <view class="report-close" @tap.stop="closeReport" role="button" :aria-label="$t('a11y.close')">
        <text aria-hidden="true">✕</text>
      </view>
      <!-- 用原生 img 而不是 uni-image：uni-image 有固有宽高比、不响应 flex 收缩，
           实测把底部按钮挤出了屏幕。H5/WebView 里 img 对 dataURL 最稳。 -->
      <view class="report-wrap">
        <img class="report-img" :src="reportImg" :alt="$t('profile.t70')" @tap.stop />
      </view>
      <view class="report-bar" @tap.stop>
        <text class="report-hint">{{ reportMsg }}</text>
        <view class="report-btn" @tap="saveReportImg"><text>{{$t('profile.t10')}}</text></view>
      </view>
    </view>

    <!-- ============ 长按一张瞬间：保存 / 删除 ============ -->
    <view v-if="momentMenuIndex >= 0" class="sheet-mask bottom" @tap="closeMomentMenu">
      <view class="sheet sheet-bottom" :class="{ dragging: momentMenuDrag.dragging }" :style="momentMenuDrag.style" @tap.stop>
        <view class="grab" @touchstart="momentMenuDrag.start" @touchmove.stop="momentMenuDrag.move" @touchend="momentMenuDrag.end" @touchcancel="momentMenuDrag.end"></view>
        <text class="sheet-en">{{ $t('eyebrow.thisPhoto') }}</text>
        <text class="sheet-title">{{$t('profile.t11')}}</text>
        <view class="menu-list">
          <view class="menu-row" @tap="menuMomentSave"><text>{{$t('profile.t12')}}</text><text class="menu-arrow">›</text></view>
          <view class="menu-row danger" @tap="menuMomentRemove"><text>{{$t('profile.t13')}}</text><text class="menu-arrow">›</text></view>
        </view>
        <view class="sheet-btns">
          <view class="sheet-btn ghost" @tap="closeMomentMenu"><text>{{$t('profile.t09')}}</text></view>
        </view>
      </view>
    </view>

    <!-- ============ 管理这只猫：改名 / 换封面 / 送它走 ============ -->
    <view v-if="catMenuOpen" class="sheet-mask bottom" @tap="catMenuOpen = false">
      <view class="sheet sheet-bottom" :class="{ dragging: catMenuDrag.dragging }" :style="catMenuDrag.style" @tap.stop>
        <view class="grab" @touchstart="catMenuDrag.start" @touchmove.stop="catMenuDrag.move" @touchend="catMenuDrag.end" @touchcancel="catMenuDrag.end"></view>
        <text class="sheet-en">{{ $t('eyebrow.manage') }}</text>
        <text class="sheet-title">{{ catMenuCat ? catMenuCat.name : '' }}</text>
        <view class="menu-list">
          <view class="menu-row" @tap="menuRename"><text>{{$t('profile.t14')}}</text><text class="menu-arrow">›</text></view>
          <view class="menu-row" @tap="menuAvatar"><text>{{$t('profile.t15')}}</text><text class="menu-arrow">›</text></view>
          <view class="menu-row danger" @tap="menuLeave"><text>{{$t('profile.t16')}}</text><text class="menu-arrow">›</text></view>
        </view>
        <view class="sheet-btns">
          <view class="sheet-btn ghost" @tap="catMenuOpen = false"><text>{{$t('profile.t09')}}</text></view>
        </view>
      </view>
    </view>

    <!-- ============ 记忆条目：点一下改 / 标「记错了」/ 删 ============ -->
    <view v-if="memMenu" class="sheet-mask bottom" @tap="memMenu = null">
      <view class="sheet sheet-bottom" @tap.stop>
        <text class="sheet-en">{{ $t('eyebrow.memory') }}</text>
        <text class="sheet-title mem-menu-title">{{ memMenu.text }}</text>
        <text v-if="memMenu.src" class="sheet-sub">{{ $t('profile.memSrcLabel', [memMenu.src]) }}</text>
        <text v-if="memMenu.at" class="sheet-sub">{{ $t('profile.memDateLabel', [memDateOf(memMenu.at)]) }}</text>
        <view class="menu-list">
          <view class="menu-row" @tap="memEdit" role="button"><text>{{ $t('profile.memEdit') }}</text><text class="menu-arrow">›</text></view>
          <view v-if="!memMenu.wrongAt && memMenu.kind !== 'watching'" class="menu-row" @tap="memWrong" role="button"><text>{{ $t('profile.memWrong') }}</text><text class="menu-arrow">›</text></view>
          <view v-if="memMenu.wrongAt" class="menu-row" @tap="memRestore" role="button"><text>{{ $t('profile.memRestore') }}</text><text class="menu-arrow">›</text></view>
          <view class="menu-row danger" @tap="memDelete" role="button"><text>{{ $t('profile.memDelOk') }}</text><text class="menu-arrow">›</text></view>
        </view>
        <view class="sheet-btns">
          <view class="sheet-btn ghost" @tap="memMenu = null"><text>{{ $t('profile.t09') }}</text></view>
        </view>
      </view>
    </view>

    <!-- ============ 改名：猫卡「⋯」就近操作 ============ -->
    <view v-if="renamingCat" class="sheet-mask bottom" @tap="renamingCat = null">
      <view class="sheet sheet-bottom" :class="{ dragging: renameDrag.dragging }" :style="renameDrag.style" @tap.stop>
        <view class="grab" @touchstart="renameDrag.start" @touchmove.stop="renameDrag.move" @touchend="renameDrag.end" @touchcancel="renameDrag.end"></view>
        <text class="sheet-en">{{ $t('eyebrow.rename') }}</text>
        <text class="sheet-title">{{$t('profile.t17')}}</text>
        <text class="sheet-sub">{{$t('profile.t18')}}</text>
        <input
          v-model="renameDraft" class="input" maxlength="12"
          :placeholder="$t('profile.t102')" placeholder-style="color:rgba(33,30,26,.35)"
          :focus="renameFocus" @confirm="doRename"
        />
        <view class="sheet-btns">
          <view class="sheet-btn ghost" @tap="renamingCat = null"><text>{{$t('profile.t19')}}</text></view>
          <view class="sheet-btn solid" @tap="doRename"><text>{{$t('profile.t20')}}</text></view>
        </view>
      </view>
    </view>

    <!-- ============ 年龄：三路入口 + 分格输入 ============
         一层 sheet 内切步骤，不用多个弹层叠着；横向转场让"进下一步"有方向感。 -->
    <view v-if="ageOpen" class="sheet-mask bottom" @tap="closeAge" role="dialog" aria-modal="true">
      <view class="sheet sheet-bottom age-sheet" :class="{ dragging: ageDrag.dragging }" :style="ageDrag.style" @tap.stop>
        <view class="grab" @touchstart="ageDrag.start" @touchmove.stop="ageDrag.move" @touchend="ageDrag.end" @touchcancel="ageDrag.end"></view>

        <!-- 步骤条：仅输入步骤显示 -->
        <view v-if="ageStep !== 'menu'" class="age-top">
          <text class="age-back" @tap="ageStep = 'menu'" role="button">‹ {{ $t('age.back') }}</text>
          <text class="age-step-t">{{ ageStepTitle }}</text>
        </view>

        <view class="age-stage">
          <!-- ① 分叉入口 -->
          <view v-if="ageStep === 'menu'" key="menu" class="age-page">
            <text class="sheet-en">{{ $t('eyebrow.age') }}</text>
            <text class="sheet-title">{{ $t('age.title') }}</text>
            <text class="sheet-sub">{{ $t('age.sub') }}</text>
            <view class="age-choice" @tap="ageStep = 'birth'" role="button">
              <text class="ac-ico">◷</text>
              <view class="ac-body">
                <text class="ac-t">{{ $t('age.exact') }}</text>
                <text class="ac-s">{{ $t('age.exactSub') }}</text>
              </view>
              <text class="ac-go">›</text>
            </view>
            <view class="age-choice" @tap="ageStep = 'estimate'" role="button">
              <text class="ac-ico">≈</text>
              <view class="ac-body">
                <text class="ac-t">{{ $t('age.estimated') }}</text>
                <text class="ac-s">{{ $t('age.estimatedSub') }}</text>
              </view>
              <text class="ac-go">›</text>
            </view>
            <view class="age-choice" @tap="ageStep = 'stage'" role="button">
              <text class="ac-ico">?</text>
              <view class="ac-body">
                <text class="ac-t">{{ $t('age.guess') }}</text>
                <text class="ac-s">{{ $t('age.guessSub') }}</text>
              </view>
              <text class="ac-go">›</text>
            </view>
            <text v-if="hasAge" class="age-clear" @tap="clearAge" role="button">{{ $t('age.clear') }}</text>
          </view>

          <!-- ② 精确生日：分格数字输入 -->
          <view v-else-if="ageStep === 'birth'" key="birth" class="age-page">
            <text class="sheet-en">{{ $t('eyebrow.birthday') }}</text>
            <text class="sheet-title">{{ $t('age.exact') }}</text>
            <!-- 顺序按中文习惯：年 → 月 → 日。先填年能框定范围，
                 月日留空也可以，精度会如实降级标注。 -->
            <view class="date-boxes">
              <input v-model="birthY" class="date-box wide" type="number" maxlength="4"
                inputmode="numeric" :placeholder="$t('age.phYear')" @input="onDateInput('y')" @keydown.delete="onDateBack('y')" />
              <text class="date-sep">/</text>
              <input v-model="birthM" class="date-box" type="number" maxlength="2"
                inputmode="numeric" :placeholder="$t('age.phMonth')" @input="onDateInput('m')" @keydown.delete="onDateBack('m')" />
              <text class="date-sep">/</text>
              <input v-model="birthD" class="date-box" type="number" maxlength="2"
                inputmode="numeric" :placeholder="$t('age.phDay')" @input="onDateInput('d')" @keydown.delete="onDateBack('d')" />
            </view>
            <text v-if="ageError" class="age-error">{{ ageError }}</text>
            <text v-else class="age-live">{{ birthPreview }}</text>
            <view class="sheet-btns">
              <view class="sheet-btn ghost" @tap="ageStep = 'menu'"><text>{{ $t('age.back') }}</text></view>
              <view class="sheet-btn solid" @tap="saveBirth"><text>{{ $t('age.confirm') }}</text></view>
            </view>
          </view>

          <!-- ③ 估算年龄：岁 + 月 + 来源 -->
          <view v-else-if="ageStep === 'estimate'" key="estimate" class="age-page">
            <text class="sheet-en">{{ $t('eyebrow.estimate') }}</text>
            <text class="sheet-title">{{ $t('age.estimated') }}</text>
            <view class="est-boxes">
              <input v-model.number="estY" class="est-box" type="number" maxlength="2" inputmode="numeric"
                :placeholder="'0'" @input="clampEst" />
              <text class="est-unit">{{ $t('age.yearsOld') }}</text>
              <input v-model.number="estM" class="est-box" type="number" maxlength="2" inputmode="numeric"
                :placeholder="'0'" @input="clampEst" />
              <text class="est-unit">{{ $t('age.monthsOld') }}</text>
            </view>
            <text class="age-src-k">{{ $t('age.source') }}</text>
            <view class="age-srcs">
              <text v-for="s in ageSources" :key="s.v" class="age-src"
                :class="{ on: ageSource === s.v }" @tap="ageSource = s.v"
                role="radio" :aria-checked="ageSource === s.v">{{ $t(s.lk) }}</text>
            </view>
            <text class="age-live">{{ estPreview }}</text>
            <view class="sheet-btns">
              <view class="sheet-btn ghost" @tap="ageStep = 'menu'"><text>{{ $t('age.back') }}</text></view>
              <view class="sheet-btn solid" @tap="saveEstimate"><text>{{ $t('age.confirm') }}</text></view>
            </view>
          </view>

          <!-- ④ 不确定：先看体征估，估不出来再直接选阶段 -->
          <view v-else key="stage" class="age-page">
            <text class="sheet-en">{{ $t('eyebrow.guess') }}</text>
            <text class="sheet-title">{{ $t('age.guess') }}</text>
            <text class="sheet-sub">{{ $t('age.guessLook') }}</text>

            <!-- 牙齿是主线索：7 个月内能估到月，成年后能分粗档 -->
            <text class="guess-k">{{ $t('age.gTeeth') }}</text>
            <view class="guess-opts">
              <text v-for="o in teethOpts" :key="o.v" class="guess-pill"
                :class="{ on: teeth === o.v }" @tap="teeth = teeth === o.v ? '' : o.v"
                role="radio" :aria-checked="teeth === o.v">{{ $t(o.lk) }}</text>
            </view>

            <!-- 眼睛只能定下限：有蓝灰雾说明 9 岁以上 -->
            <text class="guess-k">{{ $t('age.gEyes') }}</text>
            <view class="guess-opts">
              <text v-for="o in eyeOpts" :key="o.v" class="guess-pill"
                :class="{ on: eyes === o.v }" @tap="eyes = eyes === o.v ? '' : o.v"
                role="radio" :aria-checked="eyes === o.v">{{ $t(o.lk) }}</text>
            </view>

            <!-- 体态：摸背看肌肉，不是看胖瘦 -->
            <text class="guess-k">{{ $t('age.gBody') }}</text>
            <view class="guess-opts">
              <text v-for="o in bodyOpts" :key="o.v" class="guess-pill"
                :class="{ on: body === o.v }" @tap="body = body === o.v ? '' : o.v"
                role="radio" :aria-checked="body === o.v">{{ $t(o.lk) }}</text>
            </view>

            <text class="guess-result">{{ guessResult }}</text>

            <text class="guess-or">{{ $t('age.guessOr') }}</text>
            <view class="age-stages">
              <text v-for="o in ageOpts" :key="o.value" class="pref-pill age-stage-pill"
                :class="{ sel: ageStageDraft === o.value }" @tap="pickStage(o.value)"
                role="radio" :aria-checked="ageStageDraft === o.value">{{ $t(o.lk) }}</text>
            </view>
            <view class="sheet-btns">
              <view class="sheet-btn ghost" @tap="ageStep = 'menu'"><text>{{ $t('age.back') }}</text></view>
              <view class="sheet-btn solid" @tap="saveGuess"><text>{{ $t('age.confirm') }}</text></view>
            </view>
          </view>
        </view>
        <text class="age-foot">{{ $t('age.hint') }}</text>
      </view>
    </view>

    <!-- ============ 品种：自由文本，可留空 ============ -->
    <view v-if="breedOpen" class="sheet-mask bottom" @tap="closeBreed" role="dialog" aria-modal="true">
      <view class="sheet sheet-bottom" :class="{ dragging: breedDrag.dragging }" :style="breedDrag.style" @tap.stop>
        <view class="grab" @touchstart="breedDrag.start" @touchmove.stop="breedDrag.move" @touchend="breedDrag.end" @touchcancel="breedDrag.end"></view>
        <text class="sheet-en">{{ $t('profile.breedEn') }}</text>
        <text class="sheet-title">{{ $t('profile.breedTitle') }}</text>
        <text class="sheet-sub">{{ $t('profile.breedHint') }}</text>
        <input
          v-model="breedDraft" class="input" maxlength="16"
          :placeholder="$t('profile.breedPlaceholder')" placeholder-style="color:rgba(33,30,26,.35)"
          :focus="breedFocus" @confirm="saveBreed"
        />
        <view class="sheet-btns">
          <view class="sheet-btn ghost" @tap="closeBreed"><text>{{ $t('profile.t19') }}</text></view>
          <view class="sheet-btn solid" @tap="saveBreed"><text>{{ $t('profile.t20') }}</text></view>
        </view>
      </view>
    </view>

    <!-- ============ 送它走：比"删除"更重的确认 ============
         猫不是一条数据。这一层刻意不做系统 alert：
         先说清楚"记忆和记录都留着、能找回来"，再给一个不填色的次按钮。 -->
    <view v-if="leavingCat" class="sheet-mask bottom" @tap="leavingCat = null">
      <view class="sheet sheet-bottom" @tap.stop>
        <view class="grab"></view>
        <text class="sheet-en">{{ $t('eyebrow.goodbye') }}</text>
        <text class="sheet-title">{{ $t('profileIn.t101', [leavingCat.name]) }}</text>
        <text class="leave-body">{{$t('profile.t21')}}</text>
        <text class="leave-body dim">{{$t('profile.t22')}}</text>

        <!-- 默认只软删。要真删得自己勾，勾了还会再问一遍 -->
        <view class="leave-purge" @tap="purgeOnLeave = !purgeOnLeave">
          <view class="lp-box" :class="{ on: purgeOnLeave }" role="checkbox" :aria-checked="purgeOnLeave"><text v-if="purgeOnLeave" class="lp-tick">✓</text></view>
          <text class="lp-txt">{{ $t('profile.t97') }}</text>
        </view>

        <view class="sheet-btns">
          <view class="sheet-btn ghost" @tap="leavingCat = null"><text>{{$t('profile.t23')}}</text></view>
          <view class="sheet-btn leave" @tap="doLeave"><text>{{$t('profile.t24')}}</text></view>
        </view>
      </view>
    </view>

    <!-- ============ 分段导航：左右滑 或 点按 切换 ============ -->
    <!-- 第 7 轮 200% 字号复验：原来是单行横向滚动 + 右缘渐隐，字号翻倍后每段变宽，
         整排超出屏幕，COST 贴右缘被裁、CHECK-IN 滑不到（100% 小屏也切过 CHECK-IN）。
         改成 flex-wrap：放得下仍是一行 5 段，放不下就整段换到下一行，不再裁字。 -->
    <view class="seg-bar-wrap">
    <view class="seg-bar">
      <view
        v-for="(s, i) in SEGMENTS" :key="s.key" class="seg-item"
        :class="{ on: segIndex === i }" @tap="switchSeg(i)" role="tab" :aria-selected="segIndex === i"
      >
        <!-- 繁体眉标是中文翻译，和标签同词时（關係／關係）只留一个，避免"打错字"观感 -->
        <text v-if="s.en !== $t(s.lk)" class="seg-en">{{ s.en }}</text>
        <text class="seg-label">{{ $t(s.lk) }}</text>
        <view class="seg-ink"></view>
      </view>
    </view>
    </view>

    <!-- ============ 三段横滑：每段独立滚动，页面不再无限变长 ============ -->
    <swiper class="seg-swiper" :current="segIndex" :duration="260" @change="onSegChange">
      <!-- ---------- ① 关系 ---------- -->
      <swiper-item class="seg-pane">
        <scroll-view scroll-y class="content">
      <!-- ① 关系卡：留存核心数字，首屏可见 -->
      <view class="card glass">
        <view class="section-head-inner">
          <view>
            <text class="section-en">{{ $t('eyebrow.relation') }}</text>
            <text class="card-title">{{$t('profile.t25')}}</text>
          </view>
          <text class="card-rule">01</text>
        </view>
        <!-- 阶段优先：用户想知道的是「我们到哪一步了」，不是一个游戏数值。
             数字退到下面当统计项，阶段名和它的一句话做主视觉。 -->
        <view class="relation-stage">
          <text class="stage-label">{{ stage.label }}</text>
          <text class="stage-hint">{{ stage.hint }}</text>
        </view>
        <view class="bar" role="progressbar" :aria-valuenow="intimacy" aria-valuemin="0" aria-valuemax="100"><view class="bar-fill" :style="{ width: intimacy + '%' }"></view></view>
        <view class="relation-stats">
          <view class="stat">
            <text class="stat-num">{{ intimacy }}</text>
            <text class="stat-label">{{$t('profile.t26')}}</text>
            <text class="stat-note">{{$t('profile.t95')}}</text>
          </view>
          <view class="stat">
            <text class="stat-num">{{ knownDays }}</text>
            <text class="stat-label">{{$t('profile.t27')}}</text>
          </view>
          <view class="stat">
            <text class="stat-num">{{ memCount }}</text>
            <text class="stat-label">{{$t('profile.t28')}}</text>
          </view>
        </view>
      </view>

      <!-- ② 状态镜（B2）：此刻的精力 / 肚子（有喂食记录才显示）/ 心情 + 为什么；点进它的日记 -->
      <view class="card glass mirror-card" @tap="goDiary" role="button">
        <view class="mc-head">
          <text class="mc-en">{{ $t('mirror.cardTitle') }}</text>
          <text class="mc-link">{{ $t('mirror.diaryLink') }} ›</text>
        </view>
        <view class="mc-parts">
          <view class="mc-part">
            <text class="mc-k">{{ $t('mirror.energy') }}</text>
            <text class="mc-v">{{ profileMirror.energyText }}</text>
          </view>
          <view v-if="profileMirror.hungerText" class="mc-part">
            <text class="mc-k">{{ $t('mirror.hungry') }}</text>
            <text class="mc-v">{{ profileMirror.hungerText }}</text>
          </view>
          <view v-if="profileMirror.moodText" class="mc-part">
            <text class="mc-k">{{ $t('mirror.mood') }}</text>
            <text class="mc-v">{{ profileMirror.moodText }}</text>
          </view>
        </view>
        <text class="mc-why">{{ profileMirror.why }}</text>
      </view>

      <!-- ② 身份卡 -->
      <view class="card identity glass">
        <view class="avatar-block">
          <view class="avatar-ring" aria-hidden="true"></view>
          <view class="avatar-core" :class="{ 'avatar-pop': avatarFlash }" @tap="openAvatarMenu(currentPetId)" role="button" :aria-label="$t('a11y.avatarEdit')">
            <image v-if="catPhoto" class="avatar-photo" :src="catPhoto" mode="aspectFill" @error="onPhotoError"></image>
            <image v-else class="avatar-art-lg" src="/static/cat/calm.svg" mode="aspectFit"></image>
          </view>
          <text class="avatar-no">{{ petNo }}</text>
          <view class="avatar-edit" @tap.stop="openAvatarMenu(currentPetId)" role="button" :aria-label="$t('a11y.avatarEdit')"><text aria-hidden="true">＋</text></view>
        </view>
        <view class="name-row">
          <text class="label">{{$t('profile.t29')}}</text>
          <input v-model="petName" class="input" :placeholder="$t('profile.t57')" maxlength="24" confirm-type="done" @blur="persistPetName" @confirm="persistPetName" />
        </view>
        <view class="name-row address-row">
          <text class="label">{{$t('profile.t30')}}</text>
          <input v-model="addressName" class="input" :placeholder="$t('profile.t58')" maxlength="8" @blur="persistAddressName" />
        </view>
        <text class="address-tip">{{$t('profile.t31')}}</text>
      </view>

      <!-- ③ 宝贝档案：性别 / 年龄 / 绝育 / 性格 -->
      <view class="card glass">
        <view class="section-head-inner">
          <view>
            <text class="section-en">{{ $t('eyebrow.babyProfile') }}</text>
            <text class="card-title">{{$t('profile.t32')}}</text>
          </view>
          <text class="card-rule">{{$t('profile.t33')}}</text>
        </view>

        <!-- 基本信息折起来：品种/性别/年龄/绝育/性格一年改一次，
             常驻展开会占掉将近两屏，把下面的体检和护理挤得看不见。
             摘要行留着，扫一眼就知道当前档案值，点开才编辑。 -->
        <view class="basic-sum" @tap="profileOpen = !profileOpen" role="button">
          <text class="basic-sum-t">{{ basicSummary }}</text>
          <text class="basic-sum-go">{{ profileOpen ? $t('common.close') : $t('common.edit') }}</text>
        </view>

        <view v-if="profileOpen" class="pref-wrap">

        <!-- 品种是自由文本，不是选项：很多人不知道自己猫的品种，
             给选项会逼着选一个错的。留空也完全没问题。 -->
        <view class="pref-row">
          <text class="pref-key">{{$t('profile.breedLabel')}}</text>
          <view class="pref-opts">
            <text class="pref-pill breed-pill" @tap="openBreed" role="button"
              :aria-label="$t('profile.breedTitle')">{{ breedLabelText }}</text>
          </view>
        </view>
        <view class="pref-row">
          <text class="pref-key">{{$t('profile.t34')}}</text>
          <view class="pref-opts">
            <text
              v-for="o in genderOpts" :key="o.value" class="pref-pill"
              :class="{ sel: catProfile.gender === o.value }"
              @tap="setProfile('gender', o.value)"
              role="radio" :aria-checked="catProfile.gender === o.value"
            >{{ $t(o.lk) }}</text>
          </view>
        </view>
        <!-- 年龄：点胶囊进分叉弹层。知道生日能填精确值，不知道才选阶段 -->
        <view class="pref-row">
          <text class="pref-key">{{$t('profile.t35')}}</text>
          <view class="pref-opts">
            <text class="pref-pill breed-pill" @tap="openAge" role="button"
              :aria-label="$t('age.title')">{{ ageDisplay }}</text>
          </view>
        </view>
        <view v-if="ageNote" class="age-note">{{ ageNote }}</view>
        <!-- 93 号 P1：体重（选填）——喂奶量/热量换算用，只存本机 -->
        <view class="pref-row">
          <text class="pref-key">{{ $t('profile.weightLabel') }}</text>
          <view class="pref-opts">
            <text class="pref-pill breed-pill" @tap="editWeight" role="button">{{ weightLabel }}</text>
          </view>
        </view>

        <view class="pref-row">
          <text class="pref-key">{{$t('profile.t36')}}</text>
          <view class="pref-opts">
            <text
              v-for="o in neuterOpts" :key="o.value" class="pref-pill"
              :class="{ sel: catProfile.neutered === o.value }"
              @tap="setProfile('neutered', o.value)"
              role="radio" :aria-checked="catProfile.neutered === o.value"
            >{{ $t(o.lk) }}</text>
          </view>
        </view>
        <view class="pref-row">
          <text class="pref-key">{{$t('profile.t37')}}</text>
          <view class="pref-opts">
            <text
              v-for="o in temperOpts" :key="o.value" class="pref-pill"
              :class="{ sel: catProfile.temper === o.value }"
              @tap="setProfile('temper', o.value)"
              role="radio" :aria-checked="catProfile.temper === o.value"
            >{{ $t(o.lk) }}</text>
          </view>
        </view>

        <view class="best-box">
          <text class="best-k">{{$t('profile.t38')}}</text>
          <text class="best-v">{{ bestLabel }}</text>
          <text class="best-n">{{ bestCount }}</text>
        </view>
        <view class="hint-line">{{ hintText }}</view>
        </view>
        <!-- 年龄到点就告诉用户该做什么，而不是只留一个数字。
             7 岁建血检基线、10 岁起半年体检 —— 依据 AAHA/AAFP 指南 -->
        <!-- 体检计划：常驻，不是看完就消失的便签。有倒计时、有依据、能一键记录 -->
        <view v-if="checkupPlan" class="ck-card">
          <view class="ck-h">
            <text class="ck-ico" aria-hidden="true">◷</text>
            <view class="ck-ht">
              <text class="ck-b">{{ $t('checkup.due') }}</text>
              <text class="ck-when">{{ checkupWhenText }}</text>
            </view>
            <text v-if="checkupUrgent" class="ck-badge">{{ checkupBadge }}</text>
          </view>
          <text class="ck-d">{{ checkupDesc }}</text>
          <!-- 该查什么 / 上次日期 / 指南出处收进「依据」：体检卡常驻，
               展开时占掉小半屏，把下面的护理挤下去。摘要行要留，别藏成"我们编的"。 -->
          <view class="ck-more" @tap="ckMore = !ckMore" role="button">
            <text class="ck-more-t">{{ $t('checkup.more', [checkupItems.split('、').length]) }}</text>
            <view class="chev ck-more-go" :class="{ on: ckMore }" aria-hidden="true" />
          </view>
          <view v-if="ckMore" class="ck-more-body">
            <text class="ck-items-k">{{ $t('checkup.whatToCheck') }}</text>
            <text class="ck-items">{{ checkupItems }}</text>
            <text class="ck-meta">{{ checkupMeta }}</text>
            <text class="ck-src">{{ $t('age.msSrc') }}</text>
          </view>
          <view class="ck-btn" @tap="markCheckupDone" role="button">
            <text>{{ $t('checkup.markDone') }}</text>
          </view>
        </view>

        <!-- 正在用药：只给状态，不给操作。
             档案页是"查"的地方，打卡一天两次在日程页做。点这行跳过去，
             那里有原文、观察项、复诊，能一次看全。
             数据是现算的（activeEpisodes），疗程一结束这行自己就不出现。 -->
        <view v-if="activeMed" class="rx-med-line" @tap="gotoRxCard" role="button"
          :aria-label="$t('profile.rxNowUsing') + ' ' + activeMed.names.join(' ')">
          <view class="rx-med-l">
            <text class="rx-med-k">{{ $t('profile.rxNowUsing') }}</text>
            <text class="rx-med-v">{{ activeMed.names.join(' · ') }}</text>
            <text class="rx-med-m">{{ activeMed.meta }}</text>
          </view>
          <text class="rx-med-go">›</text>
        </view>

        <!-- P0-6：护理和疫苗都还没记过时，合并成一行提示卡（原来一进来 7 个「还没记过 / 记一次」像作业清单）。
             点一下展开全部，记过任意一项后自动恢复完整列表。 -->
        <view v-if="showCareFold" class="care-card care-fold" @tap="careFolded = false" role="button">
          <view class="care-fold-main">
            <text class="care-t">{{ $t('care.foldTitle') }}</text>
            <text class="care-fold-tip">{{ $t('care.foldTip') }}</text>
          </view>
          <text class="care-fold-go">{{ $t('care.foldGo') }}</text>
        </view>

        <!-- 日常护理：驱虫 / 指甲 / 洗澡 / 梳毛。记一次就自动排下一次 -->
        <view v-if="careRows.length && !showCareFold" class="care-card">
          <view class="care-h">
            <text class="care-t">{{ $t('care.section') }}</text>
            <text class="care-hint">{{ $t('care.hint') }}</text>
          </view>
          <!-- 行 = 看（展开该项目的记录），右侧胶囊 = 做（记一次）。
               按钮必须 @tap.stop：否则点「记一次」会连带展开，屏幕突然撑开。 -->
          <view v-for="r in careRows" :key="r.kind" class="care-item">
            <view
              class="care-row" :class="{ open: careExpand === r.kind }"
              @tap="toggleCareExpand(r.kind)" role="button"
              :aria-expanded="careExpand === r.kind"
              :aria-label="$t(r.lk) + ' ' + r.stateText"
            >
              <view class="care-l">
                <text class="care-name">{{ $t(r.lk) }}</text>
                <text class="care-state" :class="{ due: r.due }">{{ r.stateText }}</text>
                <text class="care-last">{{ r.lastText }}</text>
              </view>
              <view
                class="care-do" @tap.stop="markCareDone(r.kind)" role="button"
                :aria-label="$t('care.done') + ' ' + $t(r.lk)"
              >
                <text>{{ $t('care.markOnce') }}</text>
              </view>
              <!-- 箭头放最右：和日程卡片同一个顺序（内容 → 动作 → 进入）。
                   放胶囊左边时，两个可点元素挨着，且"进入"的位置不符合行尾直觉。 -->
              <view class="chev care-chev" :class="{ on: careExpand === r.kind }" aria-hidden="true" />
            </view>

            <!-- 展开区：历史记录 + 补记。同时只展开一项，避免页面被撑散 -->
            <view v-if="careExpand === r.kind" class="care-hist">
              <view v-if="!careHistOf(r.kind).length" class="care-hist-empty">{{ $t('care.histEmpty') }}</view>
              <view v-for="h in careHistOf(r.kind)" :key="h.id" class="care-hist-row" :class="{ fresh: h.id === careFreshId }">
                <text class="care-hist-at">{{ ymdOf(h.at) }}</text>
                <text class="care-hist-note">{{ h.note || $t('care.histDone') }}</text>
                <view class="care-hist-act" @tap.stop="editCareAt(h)" role="button" :aria-label="$t('care.changeDate')">
                  <text>{{ $t('care.changeDate') }}</text>
                </view>
                <view class="care-hist-act del" @tap.stop="removeCareAt(h)" role="button" :aria-label="$t('common.remove')">
                  <text>{{ $t('common.remove') }}</text>
                </view>
              </view>
              <view class="care-hist-add" @tap.stop="openBackfill(r.kind)" role="button">
                <text>＋ {{ $t('care.backfill') }}</text>
              </view>
            </view>
          </view>
        </view>

        <!-- 疫苗：幼猫系列针 + 年度加强，漏针要重来，所以单独一块 -->
        <view v-if="vacRows.length && !showCareFold" class="vac-card">
          <view class="care-h">
            <text class="care-t">{{ $t('vac.section') }}</text>
            <text class="care-hint">{{ $t('vac.hint') }}</text>
          </view>
          <!-- 和日常护理同一套：点行看历史，右侧胶囊记一次。
               原来整行点了就直接记一针 —— 用户只想看"上次什么时候打的"，
               手指一碰就多出一针，而且没有地方能改回来。 -->
          <view v-for="v in vacRows" :key="v.kind" class="care-item">
            <view
              class="care-row" :class="{ open: vacExpand === v.kind }"
              @tap="toggleVacExpand(v.kind)" role="button"
              :aria-expanded="vacExpand === v.kind"
              :aria-label="$t(v.lk) + ' ' + v.stateText"
            >
              <view class="care-l">
                <text class="care-name">{{ $t(v.lk) }}</text>
                <text class="care-state" :class="{ due: v.due }">{{ v.stateText }}</text>
                <text class="care-last">{{ v.lastText }}</text>
              </view>
              <view
                class="care-do" @tap.stop="markVaccine(v.kind)" role="button"
                :aria-label="$t('vac.markDone') + ' ' + $t(v.lk)"
              >
                <text>{{ $t('care.markOnce') }}</text>
              </view>
              <view class="chev care-chev" :class="{ on: vacExpand === v.kind }" aria-hidden="true" />
            </view>

            <view v-if="vacExpand === v.kind" class="care-hist">
              <view v-if="!vacHistOf(v.kind).length" class="care-hist-empty">{{ $t('care.histEmpty') }}</view>
              <view
                v-for="h in vacHistOf(v.kind)" :key="h.id"
                class="care-hist-row" :class="{ fresh: h.id === vacFreshId }"
              >
                <text class="care-hist-at">{{ ymdOf(h.at) }}</text>
                <text class="care-hist-note">{{ h.note || $t('vac.histDone') }}</text>
                <view class="care-hist-act" @tap.stop="editVacAt(h)" role="button" :aria-label="$t('care.changeDate')">
                  <text>{{ $t('care.changeDate') }}</text>
                </view>
                <view class="care-hist-act del" @tap.stop="removeVac(h)" role="button" :aria-label="$t('common.remove')">
                  <text>{{ $t('common.remove') }}</text>
                </view>
              </view>
              <view class="care-hist-add" @tap.stop="openVacBackfill(v.kind)" role="button">
                <text>＋ {{ $t('care.backfill') }}</text>
              </view>
            </view>
          </view>
          <text class="vac-note">{{ $t('vac.guideNote') }}</text>
        </view>

        <view v-if="milestone && !checkupPlan" class="ms-card" role="button" @tap="dismissMilestone">
          <text class="ms-ico" aria-hidden="true">✚</text>
          <view class="ms-body">
            <text class="ms-t">{{ milestone === 'senior' ? $t('age.msSeniorT') : $t('age.msMatureT') }}</text>
            <text class="ms-d">{{ milestone === 'senior' ? $t('age.msSeniorD') : $t('age.msMatureD') }}</text>
            <text class="ms-src">{{ $t('age.msSrc') }}</text>
          </view>
          <view class="ms-acts">
            <text class="ms-todo" role="button" @tap.stop="addMilestoneTodo">{{ $t('age.msTodoBtn') }}</text>
            <text class="ms-x" role="button" :aria-label="$t('age.msGot')" @tap.stop="dismissMilestone">{{ $t('age.msGot') }}</text>
          </view>
        </view>
        <view class="card-foot">{{ $t('profile.t59') }}</view>
      </view>
        </scroll-view>
      </swiper-item>

      <!-- ---------- ② 记忆 ---------- -->
      <swiper-item class="seg-pane">
        <scroll-view scroll-y class="content">
      <!-- ④ 它记得的事 -->
      <view class="card glass">
        <view class="section-head-inner">
          <view>
            <text class="section-en">{{ $t('eyebrow.memory') }}</text>
            <text class="card-title">{{$t('profile.t28')}}</text>
          </view>
          <text class="card-rule">{{ petNo }}</text>
        </view>
        <view v-if="memories.length" class="mem-filters">
          <view class="mem-chip" :class="{ on: memFilter === 'all' }" @tap="memFilter = 'all'" role="button"><text>{{ $t('profile.memAll') }}</text></view>
          <view v-for="k in memKindChips" :key="k" class="mem-chip" :class="{ on: memFilter === k }" @tap="memFilter = k" role="button"><text>{{ kindLabel(k) }}</text></view>
          <view v-if="memWrongCount" class="mem-chip" :class="{ on: memFilter === 'wrong' }" @tap="memFilter = 'wrong'" role="button"><text>{{ $t('profile.memWrongChip', [memWrongCount]) }}</text></view>
        </view>
        <view v-if="memVisible.length" class="mem-list">
          <view v-for="m in memVisible" :key="m.id" class="mem-row" :class="{ wrong: m.wrongAt }" @tap="openMemMenu(m)">
            <text class="mem-dot">●</text>
            <view class="mem-main">
              <text class="mem-text">{{ m.text }}</text>
              <text v-if="memMetaOf(m)" class="mem-meta">{{ memMetaOf(m) }}</text>
            </view>
            <text class="kind" :class="{ promise: m.kind === 'promise' }">{{ kindLabel(m.kind) }}</text>
            <view class="mem-del" @tap.stop="removeMemory(m.id)" role="button" :aria-label="$t('a11y.forgetMemory')">×</view>
          </view>
        </view>
        <view v-else-if="!memories.length" class="mem-empty">
          <text>{{$t('profile.t39')}}</text>
          <view class="mem-cta" @tap="goChat">{{ $t('profile.t60') }}</view>

          <!-- 教用户怎么说它才记得住。
               原来空态只有一个「去对话里说」的按钮，等于把摸索成本全丢给用户：
               AI 是从对话里提取「关于猫的事实」，用户说「记住它怕 X」是下指令，
               没有事实上下文，提取不出来 —— 所以第一次尝试大概率失败。
               给两个现成例句，点一下直接带去对话页，第一次就成功。 -->
          <view class="mem-howto">
            <text class="mem-howto-t">{{ $t('memory.howtoTitle') }}</text>
            <view class="mem-eg" @tap="useMemoExample($t('memory.eg1'))" role="button" :aria-label="$t('memory.tapToUse')">
              <text class="mem-eg-mark" aria-hidden="true">✓</text>
              <text class="mem-eg-t">{{ $t('memory.eg1') }}</text>
            </view>
            <view class="mem-eg" @tap="useMemoExample($t('memory.eg2'))" role="button" :aria-label="$t('memory.tapToUse')">
              <text class="mem-eg-mark" aria-hidden="true">✓</text>
              <text class="mem-eg-t">{{ $t('memory.eg2') }}</text>
            </view>
            <text class="mem-howto-warn">{{ $t('memory.howtoWarn') }}</text>
          </view>
        </view>
        <view v-else class="mem-empty"><text>{{ $t('profile.memFilterEmpty') }}</text></view>
        <view class="card-foot">{{ $t('profile.t61', [memories.length]) }}</view>
      </view>

        </scroll-view>
      </swiper-item>

      <!-- ---------- ③ 美好瞬间（从「记录」页整块搬来） ---------- -->
      <swiper-item class="seg-pane">
        <scroll-view scroll-y class="content">
      <view class="card glass">
        <view class="section-head-inner">
          <view>
            <text class="section-en">{{ $t('eyebrow.moments') }}</text>
            <text class="card-title">{{$t('profile.t48')}}</text>
          </view>
          <view class="rem-head-right">
            <text v-if="moments.length" class="card-rule">{{ $t('profileIn.t104', [moments.length]) }}</text>
            <view class="mo-add" :class="{ on: addMenu }" @tap="toggleAddMenu" role="button" :aria-label="$t('a11y.addMoment')">
              <text>{{ shooting ? '…' : (addMenu ? '×' : '＋') }}</text>
            </view>
          </view>
        </view>

        <!-- 添加方式：点开才出现，不占常驻空间 -->
        <view v-if="addMenu" class="mo-add-row">
          <view class="mo-chip" @tap="shootPhoto"><text>{{$t('profile.t49')}}</text></view>
          <view class="mo-chip" @tap="shootVideo"><text>{{$t('profile.t50')}}</text></view>
          <text class="mo-hint">{{$t('profile.t51')}}</text>
        </view>

        <scroll-view v-if="moments.length" scroll-x class="mo-scroll" :show-scrollbar="false">
          <view
            v-for="(m, i) in moments" :key="m.id" class="mo-card"
            :class="{ 'is-video': m.kind === 'video', 'is-single': moments.length === 1 }"
            @tap="openViewer(i)"
            @longpress="openMomentMenu(i)"
          >
            <image v-if="thumbs[m.id]" class="mo-img" :src="thumbs[m.id]" mode="aspectFill" role="button" :aria-label="m.date || $t('a11y.addMoment')" />
            <view v-else class="mo-ph"><text class="mo-ph-icon">{{ m.kind === 'video' ? '🎬' : '🐾' }}</text></view>

            <view class="mo-grad"></view>
            <view v-if="m.kind === 'video'" class="mo-play"><text>▶</text></view>
            <view class="mo-cap">
              <view class="mo-cap-top">
                <text class="mo-date">{{ momentDate(m.createdAt) }}</text>
                <text v-if="m.kind === 'video'" class="mo-dur">{{ formatDuration(m.duration) }}</text>
              </view>
              <text v-if="m.line" class="mo-line">{{ cleanLine(m.line) }}</text>
            </view>
          </view>
          <view class="mo-tail"></view>
        </scroll-view>

        <view v-else class="mo-empty" @tap="toggleAddMenu">
          <text class="me-icon">📷</text>
          <text class="me-title">{{$t('profile.t52')}}</text>
          <text class="me-sub">{{$t('profile.t53')}}</text>
          <text class="me-go">›</text>
        </view>

        <view class="card-foot">{{ $t('profile.t63') }}</view>
      </view>
        </scroll-view>
      </swiper-item>

      <!-- ---------- ④ 账单 ---------- -->
      <swiper-item class="seg-pane">
        <scroll-view scroll-y class="content">
      <!-- 分享卡入口：周记 / 月账单 / 7 天对比三张图，全部来自真实记录 -->
      <view class="cards-entry" @tap="goCards" role="button">
        <text class="cards-entry-t">{{ $t('cards.entry') }}</text>
        <text class="cards-entry-arrow">›</text>
      </view>
      <view class="card glass">
        <view class="section-head-inner">
          <view>
            <text class="section-en">{{ $t('eyebrow.cost') }}</text>
            <text class="card-title">{{ $t('expense.segmentName') }}</text>
          </view>
          <view class="cost-acts">
            <!-- 搜索收成图标：低频功能不该常驻占 43dp 首屏黄金位。
                 点开才展开输入框，收起时日历能多露一行。 -->
            <view
              v-if="monthExpenses.length"
              class="cost-ico" :class="{ on: searchOpen }"
              @tap="toggleSearch" role="button"
              :aria-label="$t('expense.searchPh')" :aria-expanded="searchOpen"
            ><text>{{ searchOpen ? '×' : '⌕' }}</text></view>
            <view class="cost-add" @tap="openAddExpense" role="button">
              <text>＋ {{ $t('expense.title') }}</text>
            </view>
          </view>
        </view>

        <!-- 账单范围：多猫才有。默认全家（0 步看到总数），点猫名切到单猫 -->
        <view v-if="cats.length > 1" class="bill-scope" role="tablist" :aria-label="$t('expense.scopeA11y')">
          <view class="bs-chip" :class="{ on: billAll }" @tap="setBillScope('all')" role="tab" :aria-selected="billAll">{{ $t('expense.scopeAll') }}</view>
          <view
            v-for="c in cats" :key="c.id" class="bs-chip"
            :class="{ on: !billAll && billScope === c.id, cur: c.id === currentPetId }"
            @tap="setBillScope(c.id)" role="tab" :aria-selected="!billAll && billScope === c.id"
          >{{ c.name }}</view>
        </view>

        <!-- 本月总额。等宽字体，数字对齐是财务可读性的硬要求 -->
        <view class="cost-total">
          <view class="cost-total-main">
            <text v-if="billAll" class="cost-scope-sub">{{ $t('expense.familyTotal', [cats.length]) }}</text>
            <text v-if="!(billAll && monthCents <= 0)" class="cost-num">{{ monthMoney }}</text>
            <text v-else class="cost-num-empty">{{ $t('expense.petEmptyMonth') }}</text>
          </view>
          <view class="cost-total-side">
            <!-- 月份切换：原来只能看本月，用户想知道"上个月花了多少"完全做不到 -->
            <view class="cost-month">
              <text class="cost-mn-arrow" @tap="shiftMonth(-1)" role="button" :aria-label="$t('a11y.prevMonth')">‹</text>
              <text class="cost-mn-label">{{ monthLabel(viewMonth) }}</text>
              <text
                class="cost-mn-arrow" :class="{ off: isCurMonth }"
                @tap="isCurMonth ? undefined : shiftMonth(1)"
                role="button" :aria-label="$t('a11y.nextMonth')"
              >›</text>
            </view>
            <text v-if="vsPrevText" class="cost-diff" :class="{ up: vsPrevDiff > 0 }">{{ vsPrevText }}</text>
          </view>
        </view>

        <!-- 全家视图：每只猫小计并列（0 笔写「本月还没记过」，不显示 ¥0）；点行进该猫 -->
        <view v-if="billAll && perCatRows.length" class="bill-cats">
          <view
            v-for="r in perCatRows" :key="r.petId" class="bill-cat-row" :class="{ cur: r.petId === currentPetId }"
            @tap="setBillScope(r.petId)" role="button" :aria-label="r.name"
          >
            <text class="bill-cat-name">{{ r.name }}</text>
            <text v-if="r.count > 0" class="bill-cat-amt">{{ fmtMoney(r.cents) }} · {{ r.count }}{{ $t('expense.nItems') }}</text>
            <text v-else class="bill-cat-empty">{{ $t('expense.petEmptyMonth') }}</text>
            <text class="bill-cat-arrow">›</text>
          </view>
        </view>

        <!-- 预算进度：整块可点。原来只有「设个预算」那 4 个字可点，
             实测热区 48×12dp —— 远低于 48dp 下限，基本点不到。 -->
        <view v-if="!billAll" class="cost-budget" @tap="openBudget()" role="button">
          <view v-if="budgetCents > 0" class="cost-bar">
            <view class="cost-bar-fill" :class="budgetLevel" :style="{ width: budgetPct + '%' }"></view>
          </view>
          <view class="cost-budget-row">
            <text class="cost-budget-t">{{ budgetCents > 0 ? budgetText : $t('expense.budgetNone') }}</text>
            <text class="cost-budget-set">
              {{ budgetCents > 0 ? $t('expense.budgetEdit') : $t('expense.setBudget') }}
            </text>
          </view>
        </view>
        <!-- 全家视图：预算逐猫列，不合并成「家庭预算%」（各猫预算是各自的钱，合起来会误报超支） -->
        <view v-else class="cost-budget cost-budget-family">
          <template v-if="budgetCats.length">
            <view v-for="b in budgetCats" :key="b.petId" class="cost-brow" @tap="openBudget(b.petId)" role="button">
              <view class="cost-bar">
                <view class="cost-bar-fill" :class="b.level" :style="{ width: Math.min(100, Math.round(b.ratio * 100)) + '%' }"></view>
              </view>
              <view class="cost-budget-row">
                <text class="cost-budget-t">{{ b.level === 'over' ? $t('expense.budgetPetOver', [b.name, fmtMoney(b.spent - b.budget)]) : $t('expense.budgetPetLeft', [b.name, Math.round(b.ratio * 100) + '%', fmtMoney(Math.max(0, b.budget - b.spent))]) }}</text>
                <text class="cost-budget-set">{{ $t('expense.budgetEdit') }}</text>
              </view>
            </view>
          </template>
          <view v-else class="cost-budget-row" @tap="openBudget()" role="button">
            <text class="cost-budget-t">{{ $t('expense.budgetNoneFamily') }}</text>
            <text class="cost-budget-set">{{ $t('expense.setBudget') }}</text>
          </view>
        </view>

        <!-- 搜索：点右上 ⌕ 才展开。低频功能不常驻 -->
        <view v-if="searchOpen" class="cost-search">
          <text class="cost-search-i" aria-hidden="true">🔍</text>
          <input
            v-model="searchQ"
            class="cost-search-in"
            :placeholder="$t('expense.searchPh')"
            :aria-label="$t('expense.searchPh')"
            confirm-type="search"
          />
          <text v-if="searchQ" class="cost-search-x" @tap="searchQ = ''" role="button" :aria-label="$t('a11y.clearSearch')">×</text>
        </view>

        <!-- 筛选提示条：告诉用户"现在只看这一类"，并给一键清除 -->
        <view v-if="filterCat" class="cost-filter">
          <text class="cost-filter-t">{{ filterSummary }}</text>
          <text class="cost-filter-x" @tap="filterCat = null" role="button" :aria-label="$t('expense.filterAll')">×</text>
        </view>

        <!-- 日历**始终显示**，不管这个月有没有账。
             原来没账就用一句提示把整块日历换掉，用户看不到任何日期，
             也就没法"点某天直接记一笔" —— 而这恰恰是记账最常用的入口。
             提示改到日历下方，不再抢占日历的位置。 -->
        <view class="cost-cal">
          <view class="cost-cal-head">
            <text v-for="w in WEEK_HEAD" :key="w" class="cost-cal-wd">{{ w }}</text>
          </view>
          <view class="cost-cal-grid">
            <view
              v-for="d in costCalendar" :key="d.key"
              class="cost-cal-cell"
              :class="{ pad: d.pad, has: d.cents > 0, today: d.today, flash: flashDay === d.key }"
              @tap="openDayDetail(d)" role="button"
              :aria-label="d.pad ? '' : d.day + ' 日 ' + (d.cents ? fmtMoney(d.cents) : '')"
            >
              <text v-if="!d.pad" class="cost-cal-day">{{ d.day }}</text>
              <text v-if="d.cents > 0" class="cost-cal-amt">{{ compactYuan(d.cents) }}</text>
            </view>
          </view>
        </view>

        <!-- 空态提示：两种 —— 这个月本来就没记 / 筛选或搜索没匹配到 -->
        <view v-if="!shownExpenses.length" class="cost-empty">
          <text>{{ monthExpenses.length
            ? $t('expense.noMatch')
            : (billAll
              ? (isCurMonth ? $t('expense.familyEmpty', [cats.length]) : $t('expense.familyEmptyMonth', [monthLabel(viewMonth), cats.length]))
              : (isCurMonth ? $t('expense.empty') : $t('expense.emptyMonth', [monthLabel(viewMonth)]))) }}</text>
          <view v-if="!monthExpenses.length" class="cost-empty-btn" @tap="openAddExpense" role="button">{{ $t('expense.firstOne') }}</view>
        </view>
        <!-- 分类构成：移到日历下方。
             原来它夹在总额和日历之间，一是把日历挤出屏幕，
             二是一条 10dp 的满宽色条紧挨「设个预算」，被误读成预算进度条。 -->
        <view v-if="catSlices.length" class="cost-cats">
          <text class="cost-cats-t">{{ $t('expense.composition') }}</text>
          <view class="cost-stack">
            <view
              v-for="s in catSlices" :key="s.cat"
              class="cost-seg" :class="'t-' + s.cat"
              :style="{ width: s.percent + '%' }"
            ></view>
          </view>
          <view class="cost-legend">
            <view
              v-for="s in catSlices" :key="s.cat" class="cost-leg"
              :class="{ on: filterCat === s.cat }"
              @tap="toggleFilterCat(s.cat)" role="button" :aria-label="catLabel(s.cat)"
            >
              <view class="cost-dot" :class="'t-' + s.cat"></view>
              <text class="cost-leg-t">{{ catLabel(s.cat) }} {{ fmtMoney(s.cents) }} · {{ s.percent }}%</text>
            </view>
          </view>
        </view>

        <!-- 累计：不分月份。用户想知道"我一共为它花了多少"。
             累计和月总额对不上时（差一笔往月的账），标一句「含往月」——
             否则用户会以为数字算错了，连带怀疑整个功能。 -->
        <view v-if="totalAll > 0" class="cost-foot">
          <view class="cost-foot-l">
            <text class="cost-foot-t">{{ billAll ? $t('expense.lifetimeFamily') : $t('expense.lifetime') }}</text>
            <text v-if="totalAll > monthCents" class="cost-foot-hint">{{ $t('expense.lifetimeHint') }}</text>
          </view>
          <text class="cost-foot-n">{{ fmtMoney(totalAll) }}</text>
        </view>
      </view>
        </scroll-view>
      </swiper-item>

      <!-- ---------- ⑤ 打卡 ---------- -->
      <swiper-item class="seg-pane">
        <scroll-view scroll-y class="content">
      <!-- ⑥ 打卡日历：与连续打卡联动 -->
      <view class="card glass calendar-card">
        <view class="section-head-inner">
          <view>
            <text class="section-en">{{ $t('eyebrow.checkin') }}</text>
            <text class="card-title">{{$t('profile.t40')}}</text>
          </view>
          <text class="card-rule">{{ $t('profileIn.t102', [monthChecked]) }}</text>
        </view>
        <view class="cal-head">
          <text v-for="w in WEEK_HEAD" :key="w" class="cal-wd">{{ w }}</text>
        </view>
        <view class="cal-grid">
          <view
            v-for="d in calendarDays" :key="d.key" class="cal-cell"
            :class="{ on: d.checked, today: d.today, pad: d.pad }"
            @tap="onCalTap(d)"
            :aria-label="d.pad ? '' : d.label + ' 日 ' + (d.checked ? $t('a11y.checked') : $t('a11y.unchecked'))"
          >
            <text class="cal-day">{{ d.label }}</text>
            <view v-if="!d.pad && d.checked" class="cal-dot"></view>
          </view>
        </view>
        <view class="cal-sum">{{ $t('profile.t62', [streak]) }}</view>
      </view>

      <!-- 服药一周：复诊时给医生看的东西 -->
      <view v-if="weekRows.length" class="card glass med-week" @longpress="openMedMenu">
        <view class="section-head-inner">
          <view>
            <text class="section-en">{{ $t('eyebrow.medsThisWeek') }}</text>
            <text class="card-title">{{$t('profile.t41')}}</text>
          </view>
          <text class="card-rule">{{ $t('profileIn.t103', [weekTotal.given, weekTotal.target]) }}</text>
        </view>
        <view class="mw-head">
          <text class="mw-name"></text>
          <text v-for="(w, wi) in weekHead" :key="wi" class="mw-wd">{{ w }}</text>
        </view>
        <view v-for="row in weekRows" :key="row.rxId" class="mw-row">
          <text class="mw-name">{{ row.drug || $t('profileIn.t04') }}</text>
          <view
            v-for="c in row.cells" :key="c.ymd"
            class="mw-cell" :class="[c.state, { today: c.isToday }]"
            :style="c.state === 'part' ? { '--r': Math.round(c.ratio * 100) + '%' } : ''"
            :aria-label="c.ymd + ' ' + (c.state === 'full' ? $t('profile.t42') : c.state === 'part' ? $t('profile.t43') : $t('profile.t44'))"
          ></view>
        </view>
        <view class="mw-legend">
          <view class="mw-key"><view class="mw-swatch full"></view><text>{{$t('profile.t42')}}</text></view>
          <view class="mw-key"><view class="mw-swatch part"></view><text>{{$t('profile.t43')}}</text></view>
          <view class="mw-key"><view class="mw-swatch none"></view><text>{{$t('profile.t44')}}</text></view>
        </view>
        <text class="mw-note">{{$t('profile.t45')}}</text>
        <!-- 入口做成整行：长按是补充，不能是唯一路径。
             藏在角上的小字热区只有 39×20，够不着也看不见。 -->
        <view class="mw-actions" @tap="openMedMenu">
          <text class="mw-act-label">{{$t('profile.t46')}}</text>
          <text class="mw-act-hint">{{$t('profile.t47')}}</text>
          <text class="mw-act-arrow">›</text>
        </view>
      </view>
        </scroll-view>
      </swiper-item>

    </swiper>

    <!-- ============ 全屏查看器：左右翻动 ============ -->
    <view v-if="viewerOpen" class="viewer" @touchmove.stop.prevent role="dialog" aria-modal="true">
      <view class="viewer-top">
        <text class="viewer-count">{{ viewerIndex + 1 }} / {{ moments.length }}</text>
        <view class="viewer-close" @tap="closeViewer" role="button" :aria-label="$t('a11y.close')"><text aria-hidden="true">✕</text></view>
      </view>

      <swiper
        class="viewer-swiper"
        :current="viewerIndex"
        :circular="false"
        @change="onViewerChange"
      >
        <swiper-item v-for="(m, i) in moments" :key="m.id">
          <!-- 视频只在当前页挂载：滑走即卸载，声音立刻停 -->
          <video
            v-if="m.kind === 'video' && viewerIndex === i"
            class="viewer-video"
            :src="fullOf(m)"
            :poster="thumbs[m.id] || ''"
            :controls="true"
            :autoplay="true"
            object-fit="contain"
          />
          <image
            v-else
            class="viewer-img"
            :src="m.kind === 'video' ? (thumbs[m.id] || '') : fullOf(m)"
            mode="aspectFit"
          />
        </swiper-item>
      </swiper>

      <view v-if="cur" class="viewer-foot">
        <block v-if="!confirming">
          <text class="vf-date">{{ momentDate(cur.createdAt) }}</text>
          <text v-if="cur.line" class="vf-line">「{{ cur.line }}」</text>
          <view class="vf-actions">
            <view class="vf-btn" @tap="saveCur"><text>{{$t('profile.t12')}}</text></view>
            <view class="vf-btn danger" @tap="confirming = true"><text>{{$t('profile.t54')}}</text></view>
          </view>
        </block>
        <block v-else>
          <text class="vf-confirm">{{$t('profile.t55')}}</text>
          <view class="vf-actions">
            <view class="vf-btn" @tap="confirming = false"><text>{{$t('profile.t23')}}</text></view>
            <view class="vf-btn danger solid" @tap="doRemove"><text>{{$t('profile.t56')}}</text></view>
          </view>
        </block>
      </view>
    </view>

    <!-- 浮层提示 -->
    <view class="toast" :class="{ on: !!toastText }" role="status" aria-live="polite"><text>{{ toastText }}</text></view>

    <!-- 自绘确认框：替代 uni.showModal 的系统白底弹窗 -->
    <AppDialog ref="dlg" />
    <CamUnsavedDialog page="profile" />

    <!-- 当天明细：点日历格子弹出 -->
    <view v-if="dayDetail" class="day-mask" @tap="dayDetail = null" role="dialog" aria-modal="true">
      <view class="day-sheet" :class="{ dragging: dayDragging }" :style="daySheetStyle" @tap.stop>
        <view
          class="day-drag"
          @touchstart="onDayDragStart" @touchmove.stop="onDayDragMove"
          @touchend="onDayDragEnd" @touchcancel="onDayDragEnd"
        >
          <view class="grab" aria-hidden="true"></view>
        </view>
        <!-- 显式关闭：原来只能点遮罩，用户不敢乱点怕改坏数据 -->
        <view class="day-x" @tap="dayDetail = null" role="button" :aria-label="$t('common.close')">
          <text>×</text>
        </view>
        <text class="day-en">{{ $t('eyebrow.cost') }}</text>
        <text class="day-title">{{ dayTitle(dayDetail.key) }}</text>
        <text class="day-sum">{{ fmtMoney(dayDetail.cents) }} · {{ dayDetail.count }}{{ $t('expense.nItems') }}</text>
        <scroll-view scroll-y class="day-list">
          <view
            v-for="e in dayDetail.items" :key="e.id" class="day-row"
            @tap="editFromDay(e)" role="button"
            :aria-label="catLabel(e.cat) + ' ' + fmtMoney(e.cents)"
          >
            <text v-if="e.petName" class="day-pet">{{ e.petName }}</text>
            <text class="day-cat">{{ catLabel(e.cat) }}</text>
            <text class="day-note">{{ e.note || '' }}</text>
            <text class="day-amt">{{ fmtMoney(e.cents) }}</text>
          </view>
        </scroll-view>
        <!-- 同一天再加一笔。没有这个入口，用户得关掉弹层再走「记一笔 → 选日期」 -->
        <view class="day-add" @tap="addMoreOnDay" role="button">
          <text>＋ {{ $t('expense.addForDay') }}</text>
        </view>
        <text class="day-tip">{{ $t('expense.tapToEdit') }}</text>
      </view>
    </view>
    <!-- 删除撤销横条：4 秒后自动消失，点「撤销」把这一笔放回原位 -->
    <view v-if="undoItem" class="undo-bar">
      <text class="undo-bar-t">{{ $t('expense.deleted') }}</text>
      <text class="undo-bar-btn" @tap="undoDeleteExpense" role="button">{{ $t('expense.undo') }}</text>
    </view>
    <!-- 头像菜单（自绘）：贴在页面根部，不要塞进任何带 backdrop-filter 的卡片里 -->
    <view v-if="avSheet" class="av-mask" @tap="avSheet = false">
      <view class="av-card" @tap.stop>
        <text class="av-title">{{ $t('profile.avTitle') }}</text>
        <view class="av-opt" @tap="chooseAvatar('camera')" role="button"><text>{{ $t('profile.avCamera') }}</text></view>
        <view class="av-opt" @tap="chooseAvatar('album')" role="button"><text>{{ $t('profile.avAlbum') }}</text></view>
        <view v-if="avHasCustom" class="av-opt" @tap="chooseAvatar('reset')" role="button"><text>{{ $t('profile.avReset') }}</text></view>
        <view class="av-opt av-cancel" @tap="avSheet = false" role="button"><text>{{ $t('common.cancel') }}</text></view>
      </view>
    </view>

    <!-- 补记 / 改日期：日历点选，不用滚轮。
         护理是低频事件，补记时人回忆日期是模糊的（"大概上周"），
         滚轮回溯要来回拨，日历一眼看到整月、点那天就行。 -->
    <view v-if="carePick.open" class="care-pick-mask" @tap="carePick.open = false">
      <view class="care-pick-sheet" @tap.stop>
        <view class="care-pick-head">
          <text class="care-pick-t">{{ $t(carePick.editId ? 'care.changeDate' : 'care.backfill') }} · {{ $t(pickKindLabel) }}</text>
          <view class="care-pick-x" @tap="carePick.open = false" role="button" :aria-label="$t('a11y.close')">✕</view>
        </view>
        <view class="care-pick-month">
          <text class="care-pick-nav" @tap="shiftCareMonth(-1)" role="button">‹</text>
          <text class="care-pick-mn">{{ careMonthLabel }}</text>
          <text class="care-pick-nav" :class="{ off: careMonthFuture }" @tap="careMonthFuture ? undefined : shiftCareMonth(1)" role="button">›</text>
        </view>
        <view class="care-pick-wk">
          <text v-for="w in WEEK_HEAD" :key="w" class="care-pick-wd">{{ w }}</text>
        </view>
        <view class="care-pick-grid">
          <view
            v-for="d in careCalendar" :key="d.key" class="care-pick-cell"
            :class="{ pad: d.pad, sel: carePick.value === d.key, today: d.today, future: d.future }"
            @tap="d.pad || d.future ? undefined : (carePick.value = d.key)" role="button"
            :aria-label="d.pad ? '' : d.key"
          ><text>{{ d.day }}</text></view>
        </view>
        <view class="care-pick-foot">
          <view class="care-pick-btn ghost" @tap="carePick.open = false" role="button"><text>{{ $t('common.cancel') }}</text></view>
          <view class="care-pick-btn" role="button" @tap="onCareDatePicked(carePick.value)"><text>{{ $t('care.saveDate') }}</text></view>
        </view>
      </view>
    </view>

    <ExpenseForm
      v-model:open="expOpen" :prefill="expPrefill" :edit-item="editItem"
      :prefill-date="expDate"
      :pet-id="expTargetPet" :pets="cats.map(c => ({ id: c.id, name: c.name }))" :show-pet-pick="billAll"
      @saved="onExpenseSaved" @deleted="onExpenseDeleted"
      @confirm-discard="onExpenseDiscard" @error="onExpenseError"
    />
  </view>
</template>

<script setup lang="ts">
import { useToast } from '../../composables/useToast'
import { useSheetDrag } from '../../composables/useSheetDrag'
import { useUndo } from '../../composables/useUndo'
import { syncCheckupFor, planOf } from '../../services/checkup-plan'
import { CARE_KINDS, logCare, lastCareAt, listCareOf, undoCare, updateCareAt, type CareKind, type CareLog } from '../../services/care-log'
import { activeEpisodes } from '../../services/care-episode'
import { doseStateOf, loadPrescriptions, slotLabelOf } from '../../services/prescription'
import { syncCareOf, planOf as carePlanOf } from '../../services/care-plan'
import { planOf as vacPlanOf, logShot, listShots, removeShot, updateShotAt, syncVaccineOf, type VaccineKind, type VaccineShot } from '../../services/vaccine-plan'
import { addEvent } from '../../services/health-event'
import { applyChrome, say, t } from '../../locale'
import { ref, reactive, computed, nextTick, onUnmounted } from 'vue'
// 自绘确认框：系统 showModal 的白底和这套米纸界面不搭
import AppDialog from '../../components/app-dialog/app-dialog.vue'
import CamUnsavedDialog from '../../components/cam-unsaved-dialog/cam-unsaved-dialog.vue'
import { onLoad, onShow } from '@dcloudio/uni-app'
import {
  getBestSound, loadCatProfile, saveCatProfile, profileHint, resolveAgeView, pendingMilestone, markMilestone, stageOfYears,
  type CatProfile, type Gender, type AgeStage, type AgeSource, type NeuterStatus, type Temper
} from '../../services/meow-selector'
import {
  listMoments, addMoment, removeMoment, capturePhotoWithCamera, captureVideoWithCamera,
  resolveThumb, resolveFull, saveMomentToAlbum, momentDate, formatDuration,
  type Moment
} from '../../services/moments'
// 服药周视图：只读汇总，写入口仍在日程页的医嘱卡片
import { weekReview, courseDays } from '../../services/prescription'
import { weekReportText, drawWeekReport, saveReportImage, copyReportText } from '../../services/med-report'
import {
  readAvatar, clearAvatar, pickImage, readImageInfo, gcAvatar,
  AVATAR_MAX_INPUT, type AvatarMeta
} from '../../services/avatar'

type MemoryKind = 'preference' | 'event' | 'emotion' | 'promise' | 'watching'
type MemoryFact = { id: string; text: string; kind: MemoryKind; at?: number; src?: string; wrongAt?: number; edited?: boolean; subject?: string }
const KIND_LABEL: Record<MemoryKind, string> = {
  preference: 'profile.memKindPref',
  event: 'profile.memKindEvent',
  emotion: 'profile.memKindEmotion',
  promise: 'profile.memKindPromise',
  watching: 'profile.memKindWatching'
}
/* 记忆册筛选：全部 / 按主题（只列出现过的）/ 记错了 */
type MemFilter = 'all' | MemoryKind | 'wrong'
const memFilter = ref<MemFilter>('all')
const memMenu = ref<MemoryFact | null>(null)

/* 记忆与提醒都不再预置假数据：
   以前一装就有「你提过金枪鱼罐头」四条记忆、三条假待办，用户看到的全是别人编的。
   现在从空开始，记忆只能由真实对话产生，待办只能由用户自己记。 */
const DEFAULT_MEMORIES: MemoryFact[] = []

/* ===== 全部本地存储：没有则写演示数据，删空后保持空，不回灌 ===== */
function loadList<T>(key: string, fallback: T[]): T[] {
  const raw = readStore(key)
  if (raw != null) {
    try {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) return parsed as T[]
    } catch { /* 数据损坏则用演示数据 */ }
  }
  writeStore(key, JSON.stringify(fallback))
  return fallback.map(x => ({ ...x }))
}
function saveList(key: string, list: unknown[]) { writeStore(key, JSON.stringify(list)) }

/* ===== 按猫分域：档案页所有 key 都带当前 petId，切猫才不串 =====
   老用户的 cat_name_v1 等无后缀数据，保留给第一只猫（legacy），不丢。 */
import {
  listPets, activePetId, setActivePet, addPet, renamePet, archivePet, purgePetScoped, type Pet
} from '../../services/store'
import { loadReminders, saveReminders, scheduleReminder, cancelReminder, type Reminder } from '../../services/reminder-scheduler'
import { rawGet as readStore, rawSet as writeStore } from '../../services/store'
import ExpenseForm from '../../components/expense-form/expense-form.vue'
import {
  listExpenses, expensesOfMonth, byCategory, compareWithPrev, budgetProgress,
  budgetOf, hasOwnBudget, setBudget, removeExpense, restoreExpense, parseYuan, formatMoney, formatCents, currentMonthKey,
  readFamilyExpenses, perPetMonth,
  type Expense, type ExpenseCat
} from '../../services/expense'

const cats = ref<Pet[]>(listPets())
const currentPetId = ref(activePetId())

/* ===== 状态镜（B2）：只读当前猫的真实喂食/症状记录；mirrorRev 让它在切猫/回到前台后重算 ===== */
const mirrorRev = ref(0)
const profileMirror = computed(() => {
  void mirrorRev.value
  try {
    const m = readStatusMirror(currentPetId.value || 'legacy')
    return {
      energyText: mirrorEnergyText(m),
      hungerText: m.hunger === 'none' ? '' : mirrorHungerText(m),
      moodText: mirrorMoodText(m),
      why: mirrorWhyText(m),
    }
  } catch { return { energyText: '', hungerText: '', moodText: '', why: '' } }
})
function goDiary(): void {
  try { refreshDiary(currentPetId.value || 'legacy') } catch { /* 忽略 */ }
  uni.navigateTo({ url: '/pages/diary/diary' })
}
function goCards(): void {
  try { refreshDiary(currentPetId.value || 'legacy') } catch { /* 忽略 */ }
  // 全家视图进分享卡：月账单卡按全家口径生成；单猫/某只猫视图维持原样
  uni.navigateTo({ url: '/pages/cards/cards' + (billAll.value ? '?scope=all' : '') })
}
const isLegacyPet = (id: string) => {
  const p = cats.value.find(x => x.id === id)
  return !!(p && p.isLegacy)
}
/** 带当前猫后缀的 key；legacy 猫沿用老 key，避免老用户丢数据 */
function pk(base: string): string {
  return isLegacyPet(currentPetId.value) ? base : base + '_' + currentPetId.value
}
import { readPetName, writePetName, readAddressName, writeAddressName, syncLegacyName } from '../../services/pet-identity'
import { relationStage } from '../../services/presence'
import { readOwnerMemories, readMemories, writeMemories, editMemory, markMemoryWrong, restoreMemory, deleteMemory } from '../../services/cat-memory'
import { readStatusMirror, mirrorWhyText, mirrorEnergyText, mirrorMoodText, mirrorHungerText } from '../../services/status-mirror-live'
import { refreshDiary } from '../../services/cat-diary'

/* ===== 猫咪卡片：切猫后整页数据 reload ===== */
const addingCat = ref(false)
const newCatName = ref('')
const catCardIndex = ref(0)
/** 切猫后刊头宠物名闪一次，让「下面的档案换了」有因果感 */
const nameFlash = ref(false)
let nameFlashTimer: any = null

/** 程序化切卡（点箭头/分页点/卡片）后，忽略 swiper 延迟补发的 @change 回声。
 *  从别的 tab 切回来时 swiper 内部 current 可能与 catCardIndex 不同步：
 *  回声若带旧索引回来，会把刚切好的猫又切回去，看起来就是"点了没反应/还弹旧提示"。 */
let swipeEchoUntil = 0
function holdSwipeEcho(ms = 400) { swipeEchoUntil = Date.now() + ms }

/** 震动反馈：H5/部分机型不支持时 uni 会返回被拒绝的 Promise（reason 是对象，
 *  同步 try/catch 接不住，控制台/错误监控里会变成 [object Object]）。这里统一吞掉。 */
function vibrateLight() {
  try {
    const p: any = (uni as any).vibrateShort
      ? (uni as any).vibrateShort({ type: 'light', fail: () => {} } as any)
      : null
    if (p && typeof p.catch === 'function') p.catch(() => {})
  } catch { /* 忽略 */ }
}

/** 刊头名字闪一下：纯装饰动画，失败也不能影响切猫主流程 */
function flashCatName() {
  try {
    nameFlash.value = false
    if (nameFlashTimer) clearTimeout(nameFlashTimer)
    nextTick(() => {
      nameFlash.value = true
      nameFlashTimer = setTimeout(() => { nameFlash.value = false }, 620)
    })
  } catch { /* 忽略 */ }
}

/**
 * 切到第 i 只猫 —— 箭头 / 左上分页点 / 点卡片 / 左右滑动统一走这里。
 *
 * 不再「只改 catCardIndex 等 swiper 的 @change 来执行切换」：
 * 从别的 tab 切回来时 swiper 内部 current 与 catCardIndex 可能不同步（尤其最后一只），
 * 点箭头时 @change 要么不来、要么上报旧索引，结果"点了不动"还带着旧 toast。
 * 现在由本函数直接落 setActivePet + reload；swiper 的 @change 只负责用户滑动。
 */
function switchToCatIndex(i: number): boolean {
  const list = cats.value
  if (!list.length) return false
  const idx = Math.floor(Number(i))
  if (!Number.isFinite(idx) || idx < 0 || idx >= list.length) return false
  const c = list[idx]
  if (!c) return false

  // 先同步索引：计数、圆点、卡片高亮立刻跟着走
  if (catCardIndex.value !== idx) catCardIndex.value = idx

  if (!activePetId()) { showToast(say('toast.t056')); return false }
  // 已经是这只猫：只同步索引，不重复 reload、不重复 toast
  if (c.id === currentPetId.value) return false
  if (!setActivePet(c.id)) { showToast(say('toast.t011')); return false }
  // 正在看「某只猫」的账单时切猫 → 账单跟着换到新猫；全家视图切猫不改口径
  if (billScope.value !== 'all') billScope.value = c.id

  reloadForCurrentPet()
  // 切猫的因果要能被身体感知：轻震一下 + 刊头名字闪一次
  vibrateLight()
  flashCatName()
  showToast(say('toast.t109', [c.name]))
  return true
}

/** 左右滑动卡片（用户手势）→ 切当前猫。程序化切卡后的 @change 回声由 holdSwipeEcho 挡掉 */
function onCatSwipe(e: any) {
  const d: any = (e && e.detail) || {}
  const i = Number(d.current)
  if (!Number.isFinite(i)) return
  // H5 上用户手滑的 source 是 'touch'，程序化改 :current 的 source 为空。
  // 回声窗口只挡程序化回声，用户手势照常切。
  if (d.source !== 'touch' && Date.now() < swipeEchoUntil) return
  switchToCatIndex(i)
}

/* ===== 猫卡「⋯」：改名 / 换封面 / 送它走 =====
   这三件事原来分散在设置页和"点头像"，看过截图的人都找不到。
   就近原则：管理一只猫的入口，应该就在这只猫身上。 */
const renamingCat = ref<Pet | null>(null)
const renameDraft = ref('')
const renameFocus = ref(false)
const leavingCat = ref<Pet | null>(null)
const breedOpen = ref(false)
const breedDraft = ref('')
const breedFocus = ref(false)
/** 送它走时是否连记录一起删（默认不删，勾了要二次确认） */
const purgeOnLeave = ref(false)
const catMenuOpen = ref(false)
const catMenuCat = ref<Pet | null>(null)

function openCatMenu(i: number) {
  const c = cats.value[i]
  if (!c) return
  // 不用 uni.showActionSheet：那是系统原生样式（白底直角 + 英文 Cancel），
  // 和这个 App 的米色圆角衬线语言完全不是一家人。自己画一个。
  catMenuCat.value = c
  catMenuOpen.value = true
}

function menuRename() {
  const c = catMenuCat.value
  catMenuOpen.value = false
  if (c) startRename(c)
}

function menuAvatar() {
  const c = catMenuCat.value
  catMenuOpen.value = false
  if (c) openAvatarMenu(c.id)
}

function menuLeave() {
  const c = catMenuCat.value
  catMenuOpen.value = false
  if (c) askLeave(c)
}

function startRename(c: Pet) {
  renamingCat.value = c
  renameDraft.value = c.name
  setTimeout(() => { renameFocus.value = true }, 150)
}

function doRename() {
  const c = renamingCat.value
  if (!c) return
  const name = String(renameDraft.value || '').trim()
  if (!name) { showToast(say('toast.t090')); return }
  renamePet(c.id, name)
  renamingCat.value = null
  renameFocus.value = false
  reloadForCurrentPet()
  nameFlash.value = true
  if (nameFlashTimer) clearTimeout(nameFlashTimer)
  nameFlashTimer = setTimeout(() => { nameFlash.value = false }, 620)
  showToast(say('toast.t110', [name]))
}

function askLeave(c: Pet) {
  if (cats.value.length <= 1) { showToast(say('toast.t077')); return }
  purgeOnLeave.value = false
  leavingCat.value = c
}

/**
 * 送它走。
 *
 * 默认是软删：记忆和记录都留着，用户反悔还能从数据里找回来。
 * 勾了「一并删掉记录」才走硬删——那是不可恢复的，必须二次确认，
 * 而且要先撤掉它的系统通知：数据删了通知还在响，是最让人心里发毛的事。
 */
function doLeave() {
  const c = leavingCat.value
  if (!c) return
  leavingCat.value = null
  if (purgeOnLeave.value) { void doPurge(c); return }
  archivePet(c.id)
  reloadForCurrentPet()
  showToast(say('toast.t111', [c.name]))
}

async function doPurge(c: Pet) {
  const ok = await dlg.value?.ask({
    en: t('eyebrow.delete'),
    title: t('profile.t98'),
    content: t('profile.t99', [c.name]),
    confirmText: t('profile.t100'),
    cancelText: t('common.cancel')
  })
  if (!ok) return

  // 先撤通知再删数据：删完就拿不到 notifyId 了
  try {
    loadReminders()
      .filter(r => r.petId === c.id && r.notifyId)
      .forEach(r => { void cancelReminder(r.notifyId as string).catch(() => {}) })
  } catch { /* 没有原生桥也不影响删数据 */ }

  purgePetScoped(c.id)
  reloadForCurrentPet()
  showToast(say('toast.t129', [c.name]))
}

function reloadForCurrentPet() {
  currentPetId.value = activePetId()
  cats.value = listPets()
  // 账单范围指向的猫被删了 → 回退全家（单猫时恒为 all）
  if (billScope.value !== 'all' && !cats.value.some(c => c.id === billScope.value)) billScope.value = 'all'
  // 换猫后账单要立刻跟着换。
  // 账目的 computed 依赖 expRev，不 ++ 就会继续显示上一只猫的总额与列表。
  expRev.value++
  nowRev.value++
  // 服药周报原来没挂任何 tick：切猫后 weekRows 走缓存，仍显示上一只猫的药
  // （多猫实测：Mimi 名下出现汤圆的 Amoxicil）。
  medRev.value++
  const idx = cats.value.findIndex(x => x.id === currentPetId.value)
  if (idx >= 0) catCardIndex.value = idx
  petName.value = readPetName()
  addressName.value = readAddressName()
  syncLegacyName()
  catProfile.value = loadCatProfile()
  // 与对话页同一份数据：走 cat-memory 的 readMemories（profile 键优先，v2 兜底）
  memories.value = readMemories(currentPetId.value || 'legacy') as MemoryFact[]
  mirrorRev.value++
  try { ownerMemCount.value = readOwnerMemories().length } catch { ownerMemCount.value = 0 }
  intimacy.value = readIntimacy()
  refreshCheckin()
  loadAvatars()
  catPhoto.value = readStore(PHOTO_KEY()) || ''
  void refreshCatPhoto()
}

/**
 * 点卡片（包括右侧露出的那一角）：直接执行统一切换，
 * 不再只改 catCardIndex 等 swiper 的 @change（切回本页后内部 current 可能不同步）。
 */
function pickCatAt(i: number) {
  if (i < 0 || i >= cats.value.length) return
  holdSwipeEcho()
  switchToCatIndex(i)
}

/** 卡片右缘圆钮 / 左上分页点：非最后一只往后走，最后一只往回走。
 *  只有一只猫时直接忽略（不报错、不弹 toast）。
 *  以当前激活猫的索引（catCardIndex）为准，不依赖回调里那张卡片的 i：
 *  swiper 内部 current 与 catCardIndex 错位时，按 i 走可能原地打转（点了没反应）。 */
function catArrowTap(i: number, total: number) {
  const n = cats.value.length
  if (total <= 1 || n <= 1) return
  const evIdx = Math.floor(Number(i))
  let cur = catCardIndex.value
  if (!Number.isFinite(cur) || cur < 0 || cur >= n) {
    cur = (Number.isFinite(evIdx) && evIdx >= 0 && evIdx < n) ? evIdx : 0
  }
  const target = cur >= n - 1 ? cur - 1 : cur + 1
  holdSwipeEcho()
  switchToCatIndex(target)
}

function openAddCat() {
  addingCat.value = true
  newCatName.value = ''
}

function confirmAddCat() {
  const name = newCatName.value.trim()
  if (!name) { showToast(say('toast.t008')); return }
  const pet = addPet(name)
  addingCat.value = false
  newCatName.value = ''
  setActivePet(pet.id)
  reloadForCurrentPet()
  showToast(say('toast.t112', [name]))
}

const petName = ref(readPetName())
const addressName = ref(readAddressName())
const memories = ref<MemoryFact[]>(readMemories(currentPetId.value || 'legacy') as MemoryFact[])
/* ===== 三段横滑：关系 / 记忆 / 打卡 =====
   日程（PLAN）已整体搬到「记录」页：它和那里的 TO DO 是同一份数据，
   分两处展示只会让人疑惑哪一边才是准的。 */
type SegKey = 'relation' | 'memory' | 'checkin' | 'moment' | 'cost'
const SEGMENTS: { key: SegKey; en: string; lk: string }[] = [
  { key: 'relation', en: t('eyebrow.relation'), lk: 'profile.t71' },
  // 「记忆」→「它记得」：底部 tab 那页叫「日程」（未来要做的事），
  // 这一页是过去发生的事。两个词原来都像"记录本"，用户分不清哪是哪。
  { key: 'memory', en: t('eyebrow.memory'), lk: 'profile.t72' },
  // 顺序调整（2026-12-09）：瞬间提到打卡前面。
  // 打卡是低频被动行为（想起来才点），瞬间是主动回忆，优先级更高。
  { key: 'moment', en: t('eyebrow.moments'), lk: 'profile.t73' },
  // 账单：主动记录的实际花销，排在「打卡」这个"要求每天做但无关紧要"的项前面
  { key: 'cost', en: t('eyebrow.cost'), lk: 'expense.segmentName' },
  { key: 'checkin', en: t('eyebrow.checkin'), lk: 'profile.t90' }
]
const segIndex = ref(0)
/** 刚记完账的那一天：月历高亮一下，让用户的眼睛直接落到结果上 */
const flashDay = ref('')
const costSegIndex = SEGMENTS.findIndex(x => x.key === 'cost')

/* ==================== 账单 ====================
 * localStorage 不是响应式的：记账后页面不会自动重算。
 * 用一个版本号 expRev 手动触发，写完账就 ++ 一次。
 * （项目里 compare.vue 的 rev 是同一个套路） */
const expRev = ref(0)
/* 账单作用域：'all' = 全家（多猫默认，打开就能看到总花费），或某只猫的 id。
   单猫家庭永远走原路径，不渲染切换。 */
const billScope = ref<'all' | string>('all')
const billAll = computed(() => cats.value.length > 1 && billScope.value === 'all')
const familyExp = computed(() => {
  void expRev.value
  return readFamilyExpenses(cats.value.map(c => ({ id: c.id, name: c.name })))
})
/** 单猫口径下取哪只猫的账：当前作用域指定的猫；单猫家庭 = 当前猫 */
const scopePid = computed(() => {
  if (billAll.value) return ''
  if (billScope.value !== 'all') return billScope.value
  return activePetId() || ''
})
const expOpen = ref(false)
/** 从对话页带过来的预填（金额 + 分类），一次性 */
const expPrefill = ref<{ cents: number; cat: ExpenseCat } | null>(null)
/** 非空 = 编辑模式 */
const editItem = ref<Expense | null>(null)
/** 编辑的那一笔属于哪只猫（全家视图里改/删别猫的账必须显式带，不能落到当前猫） */
const editPetId = ref('')
/** 点日历某天进来时带的目标日期（'YYYY-MM-DD'），一次性 */
const expDate = ref<string>('')
/** 记账弹层「记给」的默认目标：编辑时 = 原猫；全家新增 = 当前猫；单猫口径 = 该口径的猫 */
const expTargetPet = computed(() => {
  if (editItem.value) return editPetId.value || scopePid.value || activePetId() || ''
  if (billAll.value) return activePetId() || (cats.value[0] && cats.value[0].id) || ''
  return scopePid.value || activePetId() || ''
})
/* 删除撤销：删完给 4 秒后悔期。
 * 记账场景误删一笔会让人烦躁，而 restoreExpense 本来就有，
 * 只是之前 UI 没接 —— 确认框挡不住手滑，撤销才是真兜底。 */
/* 记账撤销条也走统一的 useUndo（与打卡撤销同一种时长/状态机） */
const { item: undoItem, offer: offerUndo, take: takeUndo } = useUndo<{ e: Expense; petId: string }>()
function doDeleteExpense(e: Expense, petId?: string) {
  const pid = petId || scopePid.value || undefined
  const ok = removeExpense(e.id, pid)
  if (!ok) { showToast(say('expense.storageFail')); return }
  expRev.value++
  offerUndo({ e, petId: pid || '' })
}
function undoDeleteExpense() {
  const w = takeUndo()
  if (!w) return
  if (restoreExpense(w.e, w.petId || undefined)) { expRev.value++; showToast(say('expense.undo')) }
}

const CAT_KEYS: Record<ExpenseCat, string> = {
  food: 'expense.catFood', medical: 'expense.catMedical', supply: 'expense.catSupply',
  vaccine: 'expense.catVaccine', grooming: 'expense.catGrooming', other: 'expense.catOther'
}
function catLabel(c: ExpenseCat): string { return t(CAT_KEYS[c]) }
function fmtMoney(cents: number): string { return formatMoney(cents) }
function dayLabel(ts: number): string {
  const d = new Date(ts)
  return `${d.getMonth() + 1}月${d.getDate()}日`
}

const allExpenses = computed(() => {
  void expRev.value
  if (billAll.value) return familyExp.value.rows
  return listExpenses(scopePid.value || undefined)
})
/* 「现在」的版本号。
 * monthKey 原来是 computed(() => currentMonthKey())，没有任何响应式依赖 ——
 * 结果就是 App 一直开着、跨过零点到新月份时，账单还停在上个月，
 * 用户会以为这个月没记过。定时器 + onShow 双保险。 */
const nowRev = ref(0)
const monthKey = computed(() => { void nowRev.value; return currentMonthKey() })
const monthTick = setInterval(() => { nowRev.value++ }, 60_000)
onUnmounted(() => { clearInterval(monthTick) })

/* 正在查看的月份。默认本月，可往前翻。
 * 原来的实现只能看本月 —— 用户想知道"上个月花了多少""三个月前那次看病多少"
 * 完全做不到，这是账单功能最大的缺口。 */
const viewMonth = ref(currentMonthKey())
const isCurMonth = computed(() => viewMonth.value === monthKey.value)
/** 全家视图：每只猫本月小计（0 笔的猫也在，界面写「本月还没记过」） */
const perCatRows = computed(() => {
  if (!billAll.value) return []
  return perPetMonth(familyExp.value.byPet, cats.value.map(c => ({ id: c.id, name: c.name })), viewMonth.value)
})
function shiftMonth(delta: number) {
  const [y, m] = viewMonth.value.split('-').map(Number)
  const d = new Date(y, m - 1 + delta, 1)
  const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
  if (k > monthKey.value) return   // 不能翻到未来
  viewMonth.value = k
}
function monthLabel(k: string): string {
  const [y, m] = k.split('-')
  return `${y}年${Number(m)}月`
}
/** 'YYYY-MM-DD' → '12月9日'，给明细弹层标题用 */
function dayTitle(key: string): string {
  const m = key.match(/(\d{4})-(\d{2})-(\d{2})/)
  if (!m) return key
  return `${Number(m[2])}月${Number(m[3])}日`
}
const monthExpenses = computed(() => expensesOfMonth(allExpenses.value, viewMonth.value))
const monthCents = computed(() => monthExpenses.value.reduce((s, e) => s + e.cents, 0))
const monthMoney = computed(() => formatMoney(monthCents.value))

const vsPrev = computed(() => { void expRev.value; return compareWithPrev(allExpenses.value, viewMonth.value) })
const vsPrevDiff = computed(() => vsPrev.value?.diff || 0)
const vsPrevText = computed(() => {
  const v = vsPrev.value
  if (!v || v.diff === 0) return ''
  return v.diff > 0
    ? say('expense.vsPrevMore', [formatMoney(v.diff)])
    : say('expense.vsPrevLess', [formatMoney(-v.diff)])
})

/* 预算按月存。`budgetOf` 已内含"沿用上一个月"的语义，
   所以这里只要问"这个月（含沿用）的预算是多少"即可。 */
const budgetCents = computed(() => {
  void expRev.value
  if (billAll.value) return 0   // 全家视图不合并预算；逐猫进度走 budgetCats
  return budgetOf(viewMonth.value, scopePid.value || undefined)
})
/** 这个月是否自己单独设过（而不是沿用的） */
const budgetOwn = computed(() => {
  void expRev.value
  if (billAll.value) return false
  return hasOwnBudget(viewMonth.value, scopePid.value || undefined)
})
/** 全家视图：逐猫预算进度（只列设过预算的猫；绝不合并成「家庭预算%」） */
const budgetCats = computed(() => {
  void expRev.value
  if (!billAll.value) return []
  return cats.value.map(c => {
    const list = familyExp.value.byPet[c.id] || []
    const b = budgetOf(viewMonth.value, c.id)
    const pr = budgetProgress(list, viewMonth.value, b)
    return { petId: c.id, name: c.name, budget: b, spent: pr.spent, ratio: pr.ratio, level: pr.level }
  }).filter(x => x.budget > 0)
})
const prog = computed(() => budgetProgress(allExpenses.value, viewMonth.value, budgetCents.value))
const budgetPct = computed(() => Math.min(100, Math.round(prog.value.ratio * 100)))
const budgetLevel = computed(() => prog.value.level)
const budgetText = computed(() => {
  if (budgetCents.value <= 0) return ''
  const p = Math.round(prog.value.ratio * 100)
  // 只靠颜色深浅表达超支，色弱用户看不出来；必须给文字
  if (prog.value.level === 'over') {
    return say('expense.overBy', [formatMoney(prog.value.spent - budgetCents.value)])
  }
  const left = Math.max(0, budgetCents.value - prog.value.spent)
  return say('expense.leftOf', [p + '%', formatMoney(left)])
})
const catSlices = computed(() => byCategory(allExpenses.value, viewMonth.value))
/** 累计总额：不分月份，从记第一笔到现在的总和 */
const totalAll = computed(() => allExpenses.value.reduce((s, e) => s + e.cents, 0))

/* 分类筛选：点图例只看这一类。再点一次取消。
 * 用户最常见的问法是"医疗一共花了多少"，总额回答不了这个。 */
const filterCat = ref<ExpenseCat | null>(null)
function toggleFilterCat(c: ExpenseCat) {
  filterCat.value = filterCat.value === c ? null : c
}
/** 当前筛选 + 搜索下要显示的条目 */
const searchQ = ref('')
/** 搜索框是否展开。收起时不占首屏高度，日历能多露一行 */
const searchOpen = ref(false)
function toggleSearch() {
  searchOpen.value = !searchOpen.value
  // 收起时清掉关键词，否则日历还停在过滤态而输入框已消失，用户找不到原因
  if (!searchOpen.value) searchQ.value = ''
}
/** 切换账单范围：全家 / 某只猫。切范围时收起当天明细、分类筛选与搜索，避免旧筛选套到新范围上 */
function setBillScope(v: string) {
  if (cats.value.length <= 1) { billScope.value = 'all'; return }
  if (billScope.value === v) return
  billScope.value = v
  dayDetail.value = null
  filterCat.value = null
  searchOpen.value = false
  searchQ.value = ''
  // 选某只猫的账单 = 切到那只猫：上方猫卡与其他段一起跟过去，避免「猫卡是汤圆、账单是黑豆」的错位
  if (v !== 'all' && v !== activePetId()) {
    if (setActivePet(v)) reloadForCurrentPet()
  }
}
const shownExpenses = computed(() => {
  let list = filterCat.value
    ? monthExpenses.value.filter(e => e.cat === filterCat.value)
    : monthExpenses.value
  const q = searchQ.value.trim()
  if (q) list = list.filter(e => (e.note || '').includes(q))
  return list
})
const filterSummary = computed(() => {
  if (!filterCat.value) return ''
  const sum = shownExpenses.value.reduce((s, e) => s + e.cents, 0)
  return `${catLabel(filterCat.value)} ${formatMoney(sum)} · ${shownExpenses.value.length}${t('expense.nItems')}`
})

const monthGroups = computed(() => {
  const map = new Map<string, Expense[]>()
  // 用 shownExpenses：筛选时列表跟着收窄，但顶部月总额不变
  for (const e of shownExpenses.value) {
    const k = dayLabel(e.at)
    if (!map.has(k)) map.set(k, [])
    map.get(k)!.push(e)
  }
  // 每组带上小计：用户看一天的开销，不想自己加
  return [...map.entries()].map(([label, items]) => ({
    key: label,
    label,
    items,
    sum: items.reduce((s, e) => s + e.cents, 0),
    count: items.length,
  }))
})

/* ==================== 账单日历 ====================
 * 列表换成日历：一眼看出哪天花得多，点某天弹当天明细。
 * 参考支付宝/微信账单都是这个形态 —— 账单是"按天分布"的数据，
 * 长列表把最重要的分布信息压平了。 */
type CostDayItem = Expense & { petName?: string }
type CostDay = {
  key: string
  day: number
  pad: boolean
  today: boolean
  cents: number
  count: number
  items: CostDayItem[]
}

const costCalendar = computed<CostDay[]>(() => {
  const [y, m] = viewMonth.value.split('-').map(Number)
  const total = new Date(y, m, 0).getDate()
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7   // 周一为一周起始
  // 按"日"归集。expensesOfMonth 已保证都在 viewMonth 里，取 getDate() 就够
  const byDay = new Map<number, CostDayItem[]>()
  for (const e of shownExpenses.value) {
    const d = new Date(e.at).getDate()
    if (!byDay.has(d)) byDay.set(d, [])
    byDay.get(d)!.push(e)
  }
  const now = new Date()
  const isCur = viewMonth.value === monthKey.value
  const out: CostDay[] = []
  for (let i = 0; i < lead; i++) {
    out.push({ key: 'pad_' + i, day: 0, pad: true, today: false, cents: 0, count: 0, items: [] })
  }
  for (let d = 1; d <= total; d++) {
    const items = byDay.get(d) || []
    out.push({
      key: `${viewMonth.value}-${String(d).padStart(2, '0')}`,
      day: d,
      pad: false,
      today: isCur && now.getDate() === d,
      cents: items.reduce((s, e) => s + e.cents, 0),
      count: items.length,
      items,
    })
  }
  return out
})

/** 格子里的金额：格子很窄，千元以上缩写，否则省略角分 */
function compactYuan(cents: number): string {
  if (cents <= 0) return ''
  const cur = t('expense.cur')
  if (cents >= 100000) return cur + (cents / 100000).toFixed(1).replace(/\.0$/, '') + 'k'
  return cur + Math.floor(cents / 100)
}

/** 点某天 → 当天明细弹层 */
const dayDetail = ref<CostDay | null>(null)
function openDayDetail(d: CostDay) {
  if (d.pad) return
  // 点没有支出的日子：**直接打开记账，日期预填这一天**。
  // 原来只弹一句"这天没有记录"，用户要给 1 号补一笔还得走
  // 记一笔 → 选日期 → 滚轮转半天，四步变一步。
  // 用户点某一天，意图基本就是"我要记这一天"。
  if (!d.count) { openAddExpenseAt(d.key); return }
  dayDetail.value = d
}
/** 给指定日期开记账弹层（'YYYY-MM-DD'） */
function openAddExpenseAt(dateKey: string) {
  editItem.value = null
  editPetId.value = ''
  expDate.value = dateKey
  expOpen.value = true
}
/** 从当天明细里点「这天再记一笔」：先收弹层再开记账，避免两层叠着 */
function addMoreOnDay() {
  const key = dayDetail.value?.key
  dayDetail.value = null
  if (key) setTimeout(() => openAddExpenseAt(key), 200)
}
/** 从当天明细里点某笔 → 先收弹层再开编辑，避免两层叠着 */
function editFromDay(e: Expense) {
  dayDetail.value = null
  const pid = (e as any).petId || ''
  setTimeout(() => openEditExpense(e, pid), 200)
}

/* ---------- 当天明细弹层的下滑关闭 ---------- */
const medMenuDrag = useSheetDrag({ onDismiss: () => { medMenuOpen.value = false } })
const momentMenuDrag = useSheetDrag({ onDismiss: closeMomentMenu })
const catMenuDrag = useSheetDrag({ onDismiss: () => { catMenuOpen.value = false } })
// 改名是表单：有改动时拦下滑，避免丢输入
const renameDrag = useSheetDrag({ onDismiss: () => { if (renameDraft.value !== (renamingCat.value?.name || '')) return false; renamingCat.value = null; renameFocus.value = false } })

const dayDragY = ref(0)
const dayDragging = ref(false)
let dayStartY = 0
let dayStartT = 0
function onDayDragStart(e: any) {
  const t = e.touches?.[0]
  if (!t) return
  dayStartY = t.clientY
  dayStartT = Date.now()
  dayDragging.value = true
  dayDragY.value = 0
}
function onDayDragMove(e: any) {
  if (!dayDragging.value) return
  const t = e.touches?.[0]
  if (!t) return
  dayDragY.value = Math.max(0, t.clientY - dayStartY)
}
function onDayDragEnd() {
  if (!dayDragging.value) return
  dayDragging.value = false
  const dt = Math.max(Date.now() - dayStartT, 1)
  if (dayDragY.value > 96 || dayDragY.value / dt > 0.45) {
    dayDragY.value = 900
    setTimeout(() => { dayDragY.value = 0; dayDetail.value = null }, 170)
    return
  }
  dayDragY.value = 0
}
const daySheetStyle = computed(() => (dayDragY.value ? { transform: `translateY(${dayDragY.value}px)` } : {}))

function onExpenseSaved(item?: Expense) {
  expRev.value++
  /* 原地闭环：记完账停在当前段，并把刚记的那天在月历上闪一下。
     原来保存后弹层不关、段还会被 swiper 事件带回关系页，用户看不到结果。 */
  if (item) {
    const d = new Date(item.at)
    flashDay.value = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
    if (segIndex.value !== costSegIndex) segIndex.value = costSegIndex
    setTimeout(() => { flashDay.value = '' }, 2400)
    showToast(say('expense.savedAmount', [formatMoney(item.cents)]))
  }
  // **记完账自动切到这笔所属的月份**。
  // 场景：用户翻到 11 月看历史，顺手点了「记第一笔」——这笔实际记在 12 月，
  // 不切过去的话，列表还是空的，用户会认为"记了但没保存"。
  // 用组件回传的 item 判断，不能用 listExpenses()[0] 猜：
  // 补记一笔更早的账时，[0] 仍是最新那笔，会切错月。
  if (item && item.monthKey !== viewMonth.value) {
    viewMonth.value = item.monthKey
    // 切月和"猫说话"只留一个提示，两个 toast 会互相盖掉
    showToast(say('expense.switchedMonth', [monthLabel(item.monthKey)]))
    return
  }
  // 记完账让猫说一句：1.5 秒浮层，**不写进聊天记录**。
  // 落进 messages 会污染对话，用户回翻会看到一堆"又买东西了"。
  const lines = ['expense.catThanks1', 'expense.catThanks2']
  const over = billAll.value ? budgetCats.value.some(b => b.level === 'over') : prog.value.level === 'over'
  const pick = over
    ? 'expense.catThanks3'
    : lines[Math.floor(Math.random() * lines.length)]
  showToast(say(pick))
}

function onExpenseError(msg: string) {
  showToast(say(msg))
}

/** 记账弹层里点了 × 但已经填了内容：用自绘确认框，不用系统 showModal */
async function onExpenseDiscard() {
  const ok = await dlg.value?.ask({
    title: say('expense.discardTitle'),
    content: say('expense.discardBody'),
    confirmText: say('expense.discard'),
    cancelText: say('common.cancel'),
  })
  if (ok) expOpen.value = false
}

async function askDeleteExpense(e: Expense, petId?: string) {
  const ok = await dlg.value?.ask({
    title: say('expense.deleteConfirm'),
    content: `${catLabel(e.cat)} ${formatMoney(e.cents)}`,
    confirmText: say('a11y.deleteItem'),
    cancelText: say('common.cancel'),
    danger: true,
  })
  if (!ok) return
  doDeleteExpense(e, petId)
}

/** 点一行 → 打开编辑。记错了要能改，删了重记太粗鲁 */
function openEditExpense(e: Expense, petId?: string) {
  editItem.value = e
  editPetId.value = petId || ''
  expDate.value = ''
  expOpen.value = true
}
/** 新增：确保不带编辑态、不带指定日期 */
function openAddExpense() {
  editItem.value = null
  editPetId.value = ''
  expDate.value = ''
  expOpen.value = true
}
function onExpenseDeleted() {
  const it = editItem.value
  const pid = editPetId.value
  editItem.value = null
  editPetId.value = ''
  if (it) doDeleteExpense(it, pid || undefined)
}

async function openBudget(pid?: string) {
  // 用项目自绘的 prompt，不用 uni.showModal —— 系统弹窗是灰白底 + 系统蓝按钮，
  // 和这套米纸 + 锈红完全不是一套。
  const target = pid || scopePid.value || activePetId() || ''
  const targetName = (billAll.value || pid)
    ? ((cats.value.find(c => c.id === target) || ({} as any)).name || '')
    : ''
  const bCents = target ? budgetOf(viewMonth.value, target) : budgetCents.value
  const bOwn = target ? hasOwnBudget(viewMonth.value, target) : budgetOwn.value
  const cur = bCents > 0 ? formatCents(bCents) : ''
  const v = await dlg.value?.prompt({
    title: targetName
      ? say('expense.budgetTitlePet', [targetName, monthLabel(viewMonth.value)])
      : say('expense.budgetTitleFor', [monthLabel(viewMonth.value)]),
    value: cur,
    placeholder: say('expense.budgetHint'),
    prefix: t('expense.cur'),
    // 按月存之后，改这个月不会动其他月份 —— 这句话必须写出来，
    // 否则用户会担心"改了这个月，上个月的账会不会算错"。
    // 三种情况分开说：自己设过 / 在用沿用值 / 完全没有预算
    // （最后一种别写成"用的是沿用值"——那个月根本没有值可沿用）。
    hint: bOwn
      ? say('expense.budgetOwnHint')
      : (bCents > 0
        ? say('expense.budgetInheritHint')
        : say('expense.budgetFirstHint')),
    confirmText: say('expense.saveBudget'),
    cancelText: say('common.cancel'),
    maxlength: 8,
  })
  if (v == null) return
  const cents = parseYuan(v)
  if (!cents) return
  if (setBudget(cents, viewMonth.value, target || undefined)) { expRev.value++; showToast(say('expense.budgetSaved')) }
  else showToast(say('expense.storageFail'))
}
function resetPageScroll() {
  /* 切分段回顶部：原来下划线切到「关系」，内容还停在「打卡」的列表中部，首行被吸顶条切掉
     （第 14 轮 iOS 复验 minor）。根滚动、uni 滚动容器、页面自身都兜一遍。 */
  try { window.scrollTo(0, 0) } catch { /* 忽略 */ }
  try {
    document.querySelectorAll('.uni-scroll-view, .uni-page-body, .page').forEach((n: any) => {
      if (n && n.scrollTo) n.scrollTo(0, 0); else if (n) n.scrollTop = 0
    })
  } catch { /* 忽略 */ }
}
function switchSeg(i: number) {
  if (i === segIndex.value) return
  segIndex.value = i
  nextTick(resetPageScroll)
}
function onSegChange(e: any) {
  const i = Number(e?.detail?.current)
  if (Number.isFinite(i) && i !== segIndex.value) { segIndex.value = i; nextTick(resetPageScroll) }
}

/* ===== 关系数据：亲密度单一数据源 key，三页共用 ===== */
const INTIMACY_KEY = () => pk('cat_intimacy_v1')
const INTIMACY_DEFAULT = 0        // 从 0 开始，靠真实对话一格格涨
function readIntimacy(): number {
  const raw = readStore(INTIMACY_KEY())
  if (raw != null) {
    const n = Number(raw)
    if (Number.isFinite(n)) return Math.max(0, Math.min(100, n))
  }
  writeStore(INTIMACY_KEY(), String(INTIMACY_DEFAULT))
  return INTIMACY_DEFAULT
}
const intimacy = ref(readIntimacy())

/** 认识多少天：从 App 首次启动那天真算（App.vue onLaunch 写入 cat_first_day_v1） */
/** 档案编号跟着猫走：原来写死 NO.001，四只猫看起来像同一只 */
const petNo = computed(() => {
  const i = cats.value.findIndex(x => x.id === currentPetId.value)
  return 'NO.' + String(Math.max(1, i + 1)).padStart(3, '0')
})

/**
 * 认识多少天：按这只猫自己的领养日算。
 * 原来取的是 App 首次启动日（全局），四只猫会永远显示同一个天数 ——
 * 后领养的猫会被说成"认识了一年"，不对。
 */
const knownDays = computed(() => {
  const pet = cats.value.find(x => x.id === currentPetId.value)
  if (pet?.createdAt) {
    return Math.max(1, Math.floor((Date.now() - pet.createdAt) / 86400000) + 1)
  }
  // 老数据没有 createdAt：才回落到 App 首次启动日
  const raw = readStore('cat_first_day_v1')
  if (!raw) return 1
  const t = Date.parse(raw.replace(/-/g, '/'))
  if (!Number.isFinite(t)) return 1
  return Math.max(1, Math.floor((Date.now() - t) / 86400000) + 1)
})

/* ===== 关系阶段：与对话页、设置页同一套（时间 ∩ 亲密度） ===== */
const stage = computed(() => relationStage(knownDays.value, intimacy.value))
/** 主人自己的记忆条数（reload 时刷新）。猫的记忆直接数 memCount 用的 memories 响应式数组 */
const ownerMemCount = ref(0)
/** 它到底记得多少事：猫的记忆 + 主人的事，这是「陪伴」最硬的证据。
 *  必须依赖 memories 这个响应式数组：原来 computed 里直接读 localStorage（只有 currentPetId 一个依赖），
 *  记住新事后数字不重算 —— 关系段写「它记得的事 0」，同页 MEMORY 段却写「已记住 1 件事」（UX 走查 #6）。 */
const memCount = computed(() => {
  try {
    return (memories.value ? memories.value.length : 0) + ownerMemCount.value
  } catch { return 0 }
})

/* ===== 打卡日历 + 连续天数：单一数据源 cat_checkin_v1 ===== */
const CHECKIN_KEY = () => pk('cat_checkin_v1')
const PHOTO_KEY = () => pk('cat_last_photo_v1')   // 对话页「拍主子」拍下的照片
type CalendarDay = { key: string; label: string; checked: boolean; today: boolean; pad?: boolean }
const calendarDays = ref<CalendarDay[]>([])
/** 打卡数据变化计数：localStorage 不是响应式的，靠它让「本月 N 天」重算 */
const checkinRev = ref(0)
const WEEK_HEAD = ['一', '二', '三', '四', '五', '六', '日']
const streak = ref(0)                        // 关系卡与打卡卡共用同一个 streak
/**
 * 服药周视图的刷新计数。
 * 打卡发生在「日程」页的医嘱卡片里，档案页是 tab 页切走不会重建，
 * 不在这里敲一下，用户打完卡回来看到的还是旧格子。
 */
const medRev = ref(0)
const weekRows = computed(() => {
  void medRev.value
  return weekReview()
})
/* 服药周表是「今天往前 7 天」的顺序，表头必须按每格真实星期对齐
   （原来固定写 一..日，今天周五也会排到「日」列 —— 复验 major）。 */
const weekHead = computed<string[]>(() => {
  const r = weekRows.value[0]
  if (!r || !r.cells || !r.cells.length) return WEEK_HEAD
  return r.cells.map(c => WEEK_HEAD[((c.dow + 6) % 7 + 7) % 7])
})
const weekTotal = computed(() => {
  const rows = weekRows.value
  return {
    given: rows.reduce((s, r) => s + r.givenTotal, 0),
    target: rows.reduce((s, r) => s + r.targetTotal, 0)
  }
})

/* ===== 导出：图 或 文字。两个出口同一份数据，说法必须一致 ===== */
const medMenuOpen = ref(false)
const reportImg = ref('')
const reportMsg = ref('')
/** 导出区间：近 7 天（卡片同款）/ 从开药起 */
const medRange = ref<'week' | 'course'>('week')

/**
 * 导出用的数据。
 * 卡片永远画 7 天（版面稳定），导出可以换区间——但图最多 14 列，
 * 再宽就认不出格子了，超出部分只在文字里体现。
 */
const exportRows = computed(() => {
  void medRev.value
  if (medRange.value === 'week') return weekRows.value
  return weekReview(Date.now(), Math.min(14, courseDays()))
})

const rangeHint = computed(() => {
  const rows = exportRows.value
  const cells = rows[0]?.cells
  if (!cells || !cells.length) return ''
  const a = cells[0].ymd.slice(5).replace('-', '/')
  const b = cells[cells.length - 1].ymd.slice(5).replace('-', '/')
  const total = courseDays()
  const shown = cells.length
  // 说清"看到的是不是全部"，不然医生会以为这一整段就这么几天
  return shown < total
    ? `${a}–${b} · 共 ${total} 天，图上画最近 ${shown} 天`
    : `${a}–${b} · ${shown} 天`
})

function openMedMenu() {
  if (!weekRows.value.length) return
  medMenuOpen.value = true
}

function closeReport() {
  reportImg.value = ''
  reportMsg.value = ''
}

function doExportImage() {
  medMenuOpen.value = false
  const url = drawWeekReport(exportRows.value, petName.value || t('med.m02'))
  if (!url) {
    showToast(say('toast.t095'))
    return
  }
  reportImg.value = url
  // 先给一个"能存"的预期，真存失败了下面会改口
  reportMsg.value = t('profile.t91')
}

async function saveReportImg() {
  if (!reportImg.value) return
  const r = await saveReportImage(reportImg.value, t('profile.t70') + '-' + (petName.value || t('profile.t96')))
  if (r === 'album') reportMsg.value = t('profile.t92', [t('settings.t64')])
  else if (r === 'download') reportMsg.value = t('profile.t93')
  else reportMsg.value = t('profile.t94')
}

function doExportText() {
  medMenuOpen.value = false
  const text = weekReportText(exportRows.value, petName.value || t('med.m02'))
  if (!text) { showToast(say('toast.t089')); return }
  void copyReportText(text).then(ok => {
    showToast(ok ? say('toast.t029') : say('toast.t028'))
  })
}
const catPhoto = ref(readStore(PHOTO_KEY()) || '')

/* ===== 头像：用户自己设的那张，优先级高于一切自动来源 =====
   之前头像有三个来源在互相盖：美好瞬间最新照、对话页「拍主子」那张、emoji 兜底，
   谁也不服谁，用户没法指定「我要用这张」。现在加了显式设置的入口，
   它是唯一能盖掉其它的来源；没设过才回落自动流程。 */
const avatarMap = ref<Record<string, AvatarMeta>>({})
/** 换完头像回来播一次缩放，作为「成功了」的确认 */
const avatarFlash = ref(false)
let avatarFlashTimer: any = null

function loadAvatars(): void {
  const m: Record<string, AvatarMeta> = {}
  for (const c of cats.value) {
    const a = readAvatar(c.id)
    if (a) m[c.id] = a
  }
  avatarMap.value = m
}

/** 给模板用的取值器：拿不到 cat 时返回空串，避免 v-if 里写一串 && */
function avatarOf(id?: string): string {
  if (!id) return ''
  const a = avatarMap.value[id]
  return a ? a.src : ''
}

/* 头像菜单：**自绘**，不用系统 ActionSheet。
   系统那套是白底直角 + 系统英文 Cancel，和米纸界面完全不搭（用户提过），
   而且这套 WebView 里点选项会静默关闭、回调不触发。 */
const avSheet = ref(false)
const avTarget = ref('')
const avHasCustom = computed(() => !!avatarMap.value[avTarget.value])

function openAvatarMenu(id?: string): void {
  if (!id) return
  avTarget.value = id
  avSheet.value = true
}

function chooseAvatar(kind: 'camera' | 'album' | 'reset') {
  const id = avTarget.value
  avSheet.value = false
  if (!id) return
  // 「用回画的猫」= 删掉自定义头像，回落到画的猫；不弹二次确认，
  // 因为这张照片随时能重新选，确认框反而是噪音
  if (kind === 'reset') {
    clearAvatar(id)
    loadAvatars()
    if (id === currentPetId.value) void refreshCatPhoto()
    showToast(say('toast.t041'))
    return
  }
  void pickAndCrop(kind, id)
}

async function pickAndCrop(source: 'camera' | 'album', id: string): Promise<void> {
  const path = await pickImage(source)
  if (!path) return          // 用户在系统选择器里按了取消，安静返回
  const info = await readImageInfo(path)
  if (!info) { showToast(say('toast.t097')); return }
  // 6000×6000 是规范里的像素上限，超过的画布会直接白屏（尤其 iOS）
  if (info.width > 6000 || info.height > 6000) {
    showToast(say('toast.t022'))
    return
  }
  if (info.width * info.height * 4 > AVATAR_MAX_INPUT * 8) {
    showToast(say('toast.t022'))
    return
  }
  uni.navigateTo({
    url: '/pages/profile/avatar-crop?petId=' + encodeURIComponent(id) +
         '&src=' + encodeURIComponent(path)
  })
}

function dateKey(d: Date): string {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
}
function loadCheckins(): string[] {
  const raw = readStore(CHECKIN_KEY())
  if (!raw) return []
  try {
    const arr = JSON.parse(raw)
    return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string') : []
  } catch { return [] }
}
/** 从今天往前数连续的打卡天数（今天还没打就从昨天开始数，跟记录页口径一致） */
function calcStreak(days: string[]): number {
  const set = new Set(days)
  const d = new Date()
  if (!set.has(dateKey(d))) d.setDate(d.getDate() - 1)
  let n = 0
  while (set.has(dateKey(d))) {
    n++
    d.setDate(d.getDate() - 1)
  }
  return n
}
/** 重算当月月历与连续天数。注意：**不再自动打卡** —— 打卡必须由用户自己点 */
function refreshCheckin() {
  const days = loadCheckins()
  const set = new Set(days)
  const now = new Date()
  const y = now.getFullYear()
  const m = now.getMonth()
  // 周一为一周起始，首行前面补空格子
  const lead = (new Date(y, m, 1).getDay() + 6) % 7
  const total = new Date(y, m + 1, 0).getDate()
  const list: CalendarDay[] = []
  for (let i = 0; i < lead; i++) {
    list.push({ key: 'pad_' + i, label: '', checked: false, today: false, pad: true })
  }
  for (let d = 1; d <= total; d++) {
    const dt = new Date(y, m, d)
    const key = dateKey(dt)
    list.push({ key, label: String(d), checked: set.has(key), today: d === now.getDate() })
  }
  calendarDays.value = list
  streak.value = calcStreak(days)
  checkinRev.value++
}
/** 用户点今天的格子才打卡。以前是一进页面就自动打上，等于自欺欺人 */
function checkInToday() {
  const today = dateKey(new Date())
  const days = loadCheckins()
  if (days.includes(today)) { showToast(say('toast.t002')); return }
  days.push(today)
  writeStore(CHECKIN_KEY(), JSON.stringify(days))
  refreshCheckin()
  showToast(say('toast.t113', [streak.value]))
}
/** 点格子：只有今天能打，往日不支持补打（避免把"连续"变成可伪造的数字） */
function onCalTap(d: CalendarDay) {
  if (d.pad) return
  if (d.today) { checkInToday(); return }
  if (d.checked) { showToast(say('toast.t093')); return }
  showToast(say('toast.t019'))
}
/** 本月已打卡天数（只数到今天，未来的不参与） */
const monthChecked = computed(() => {
  void checkinRev.value          // 依赖：打卡数据变了就重算
  const set = new Set(loadCheckins())
  const now = new Date()
  const y = now.getFullYear()
  const m = now.getMonth()
  let n = 0
  for (let d = 1; d <= now.getDate(); d++) if (set.has(dateKey(new Date(y, m, d)))) n++
  return n
})
function onPhotoError() { catPhoto.value = '' }

/** 身份卡头像：用户设过的优先；没设过才用「美好瞬间」里最新那张（H5 上是 IndexedDB 的 objectURL，重启也在） */
async function refreshCatPhoto() {
  // ① 用户显式设置的：这一层必须在最前面，否则会被自动照片盖掉，
  //    用户就会觉得「我设了头像怎么又变回去了」
  const own = readAvatar(currentPetId.value)
  if (own) { catPhoto.value = own.src; return }
  // ② 美好瞬间里最新的一张：复用已有照片，不用为了头像专门再拍一次
  const latest = listMoments()[0]
  if (latest) {
    const url = await resolveThumb(latest)
    if (url) { catPhoto.value = url; return }
  }
  // ③ 对话页「拍主子」留下的那张
  catPhoto.value = readStore(PHOTO_KEY()) || ''
}

// 首次进入即完成今日打卡，避免首帧空日历
refreshCheckin()

/* ===== 宝贝档案：性别 / 年龄 / 绝育 / 性格，决定选哪种叫声 ===== */
const genderOpts: { value: Gender; lk: string }[] = [
  { value: 'unknown', lk: 'profile.t74' }, { value: 'male', lk: 'profile.t75' }, { value: 'female', lk: 'profile.t76' }
]
const ageOpts: { value: AgeStage; lk: string }[] = [
  { value: 'unknown', lk: 'profile.t74' }, { value: 'kitten', lk: 'profile.t77' },
  { value: 'adult', lk: 'profile.t78' }, { value: 'senior', lk: 'profile.t79' }
]
const neuterOpts: { value: NeuterStatus; lk: string }[] = [
  { value: 'unknown', lk: 'profile.t74' }, { value: 'yes', lk: 'profile.t80' }, { value: 'no', lk: 'profile.t81' }
]
const temperOpts: { value: Temper; lk: string }[] = [
  { value: 'unknown', lk: 'profile.t74' }, { value: 'timid', lk: 'profile.t82' },
  { value: 'clingy', lk: 'profile.t83' }, { value: 'aloof', lk: 'profile.t84' },
  { value: 'independent', lk: 'profile.t85' }, { value: 'active', lk: 'profile.t86' }
]
const catProfile = ref<CatProfile>(loadCatProfile())
/** 「宝贝档案」展开态。模板里一直在切这个开关，但脚本从来没声明过它，
    所以点「改一下」/摘要行永远没反应（真机实测 major）。 */
const profileOpen = ref(false)
/** 基本信息默认收起：一年改一次的东西，不该占首屏 */
/**
 * 正在用药（只读）。
 *
 * 为什么不做成打卡入口：档案页是"查"的地方，用药打卡一天两三次、
 * 在日程页做。这里只回答"现在在吃什么药、吃到第几天"。
 * 为什么不会留脏数据：不存副本，每次从 activeEpisodes 现算，
 * 疗程一结束 activeEpisodes 返回空，这行自然消失。
 */
const activeMed = computed(() => {
  void careRev.value
  const pid = currentPetId.value
  if (!pid) return null
  /* 拆频次后同一只猫可能同时有多张有效医嘱（每种频次一张卡）。原来只取
     activeEpisodes(pid)[0] → 「正在用药」只显示一种药、把另一种吞了（复验 major）。
     现在把所有有药且疗程未结束的卡都算进来；只有一张时保持原样。 */
  const entries: { rxId: string; names: string[]; meta: string }[] = []
  for (const ep of activeEpisodes(pid)) {
    const meds = ep.tasks.filter(x => x.kind === 'medicine')
    if (!meds.length) continue
    const p = loadPrescriptions().find(x => x.id === ep.rxId)
    const st = p ? doseStateOf(p) : null
    if (st && !st.slots.length) continue
    const bits: string[] = []
    if (st) bits.push(t('profile.rxPerDay', [String(st.need)]))
    if (ep.days) bits.push(t('profile.rxDayN', [String(ep.day || 1), String(ep.days)]))
    if (st && st.slots.length) {
      const now = st.slots.find(s => s.next) || st.slots[0]
      bits.push(now.at
        ? t('profile.rxSlotDone', [slotLabelOf(now.hour)])
        : t('profile.rxSlotTodo', [slotLabelOf(now.hour)]))
    }
    entries.push({ rxId: ep.rxId, names: meds.map(x => x.label).filter(Boolean), meta: bits.join(' · ') })
  }
  if (!entries.length) return null
  if (entries.length === 1) return entries[0]
  const allNames: string[] = []
  entries.forEach(e => e.names.forEach(n => { if (allNames.indexOf(n) < 0) allNames.push(n) }))
  return {
    rxId: entries[0].rxId,
    names: allNames,
    meta: entries.map(e => ((e.names[0] || '') + ' ' + e.meta).trim()).join('；')
  }
})

/** 点这一行：去日程页那张医嘱卡。带一个 goto 标记，让日程页知道要定位哪张 */
function gotoRxCard() {
  const id = activeMed.value?.rxId
  if (!id) return
  /* 必须用 uni.setStorageSync：gallery 那边是 uni.getStorageSync 读的，
     直接 localStorage.setItem 在 H5 下可能读不到（前缀不同）。 */
  try {
    uni.setStorageSync('cat_rx_focus_v1', id)
    // 档案页点过来是想看"这药怎么吃"，只滚到一行不够，直接开抽屉
    uni.setStorageSync('cat_rx_open_v1', 1)
  } catch { /* 存不进去也不影响跳转 */ }
  uni.switchTab({ url: '/pages/gallery/gallery' })
}

/** 基本信息摘要行：折起来后靠这一行告诉用户"档案还在、当前值是什么" */
/** 体检卡的「依据」明细，同样默认收起 */
const ckMore = ref(false)

/**
 * 摘要行：品种 · 年龄 · 绝育。
 * 折起来之后必须能一眼看出当前值，否则用户会以为"档案没了"。
 */
const basicSummary = computed(() => {
  const bits: string[] = []
  /* 只列真填了的项：原来把占位词也拼进来，空白档案显示成「没填 · 没填年龄」，
     像报错（用户反馈）。一项都没填时统一显示「详细资料」，点开再填。 */
  const breed = (catProfile.value.breed || '').trim()
  if (breed) bits.push(breed)
  const av = resolvedAge.value
  if (av.text || (av.stage && av.stage !== 'unknown')) bits.push(ageDisplay.value)
  const n = neuterOpts.find(o => o.value === catProfile.value.neutered)
  if (n && n.value !== 'unknown') bits.push(t(n.lk))
  return bits.length ? bits.join(' · ') : t('profile.basicMore')
})

/* ===== 年龄弹层：三路入口 + 分格输入 ===== */
type AgeStep = 'menu' | 'birth' | 'estimate' | 'stage'
const ageOpen = ref(false)
const ageStep = ref<AgeStep>('menu')
const ageStageDraft = ref<AgeStage>('unknown')
const birthD = ref(''), birthM = ref(''), birthY = ref('')
const estY = ref<number | ''>(''), estM = ref<number | ''>('')
const ageSource = ref<AgeSource>('owner')
const ageError = ref('')
const ageSources: { v: AgeSource; lk: string }[] = [
  { v: 'owner', lk: 'age.sourceOwner' }, { v: 'vet', lk: 'age.sourceVet' },
  { v: 'shelter', lk: 'age.sourceShelter' }, { v: 'adoption', lk: 'age.sourceAdoption' },
  { v: 'observed', lk: 'age.sourceObserved' },
]
const hasAge = computed(() => !!(catProfile.value.birthDate || catProfile.value.agePrecision === 'estimated' || catProfile.value.age))

const ageStepTitle = computed(() => ({
  menu: t('age.title'), birth: t('age.exact'), estimate: t('age.estimated'), stage: t('age.guess')
})[ageStep.value])

/** 生日分格：填满自动跳下一格；两位/四位满了就 blur 触发焦点转移 */
function onDateInput(which: 'd' | 'm' | 'y') {
  ageError.value = ''
  const refMap = { d: birthD, m: birthM, y: birthY }
  const cur = refMap[which]
  const need = which === 'y' ? 4 : 2
  let v = String(cur.value || '').replace(/\D/g, '').slice(0, need)
  if (which === 'd' && v) { const n = Number(v); if (n > 31) v = '31' }
  if (which === 'm' && v) { const n = Number(v); if (n > 12) v = '12' }
  cur.value = v
  // 年→月→日 的顺序跳格（DOM 里也是这个顺序）
  if (v.length >= need) {
    const nextIdx = which === 'y' ? 1 : which === 'm' ? 2 : -1
    if (nextIdx >= 0) nextTick(() => {
      const boxes = document.querySelectorAll('.date-box input')
      ;(boxes[nextIdx] as HTMLInputElement)?.focus?.()
    })
  }
}
function onDateBack(which: 'd' | 'm' | 'y') {
  const refMap = { d: birthD, m: birthM, y: birthY }
  if (refMap[which].value) return   // 有内容时正常删
  // 反着回跳：日→月→年
  const prevIdx = which === 'd' ? 1 : which === 'm' ? 0 : -1
  if (prevIdx < 0) return
  nextTick(() => {
    const boxes = document.querySelectorAll('.date-box input')
    ;(boxes[prevIdx] as HTMLInputElement)?.focus?.()
  })
}
/** 生日精度：填了日才算精确到天，只填月/年要如实降级 */
const birthAccuracy = computed<'day' | 'month' | 'year'>(() => {
  if (birthD.value) return 'day'
  if (birthM.value) return 'month'
  return 'year'
})
const birthPreview = computed(() => {
  const y = Number(birthY.value), m = Number(birthM.value || 0), d = Number(birthD.value || 0)
  // 年必填，其它可以空 —— 好多人只知道"2022 年生的"
  if (!y || y < 1900) return ''
  // 填了日却没填月，日没有意义
  if (d && !m) return t('age.needMonth')
  if (m && (m < 1 || m > 12)) return t('age.badDate')
  const mm = m || 7          // 只有年份时按年中估，误差最小
  const dd = d || 1
  const dt = new Date(y, mm - 1, dd, 12)
  if (dt.getFullYear() !== y || dt.getMonth() !== mm - 1 || dt.getDate() !== dd) return t('age.badDate')
  if (dt.getTime() > Date.now()) return t('age.futureDate')
  if (!m) return t('age.bornYear', [`${y}年`]) + ' · ' + t('age.aboutHint')
  if (!d) return t('age.bornMonth', [`${y}年${m}月`]) + ' · ' + t('age.aboutHint')
  return t('age.bornOn', [`${y}年${m}月${d}日`])
})

function clampEst() {
  let y = Number(estY.value || 0), m = Number(estM.value || 0)
  if (y < 0) y = 0
  if (m < 0) m = 0
  // 月份超过 11 主动进位：填 18 个月应变成「1岁6个月」，
  // 直接钳到 11 会让用户以为填的是 1 岁半，存进去却是 11 个月。
  if (m > 11) { y += Math.floor(m / 12); m = m % 12 }
  if (y > 30) { y = 30; m = 0 }
  estY.value = y
  estM.value = m
}
const estPreview = computed(() => {
  const y = Number(estY.value || 0), m = Number(estM.value || 0)
  if (!y && !m) return ''
  const p: any = { ageYears: y, ageMonths: m, ageSetAt: Date.now(), agePrecision: 'estimated' }
  return t('age.estimated') + ' · ' + resolveAgeView(p, Date.now(), t).text
})

function openAge() {
  const p = catProfile.value
  birthD.value = p.birthDate ? String(Number(p.birthDate.slice(8, 10))) : ''
  birthM.value = p.birthDate ? String(Number(p.birthDate.slice(5, 7))) : ''
  birthY.value = p.birthDate ? p.birthDate.slice(0, 4) : ''
  estY.value = p.ageYears ?? ''
  estM.value = p.ageMonths ?? ''
  ageSource.value = p.ageSource || 'owner'
  ageStageDraft.value = p.age || 'unknown'
  // 体征选择每次打开都重置：上次勾的牙结石不该带到这次，否则会算出错年龄
  teeth.value = ''; eyes.value = ''; body.value = ''
  ageError.value = ''
  ageStep.value = 'menu'
  ageOpen.value = true
}
function closeAge() {
  ageOpen.value = false
  nextTick(() => { ageStep.value = 'menu' })
}
/** 把新年龄锚点写入档案，清掉旧锚点避免互相打架 */
function writeAge(patch: Partial<CatProfile>) {
  const next: Partial<CatProfile> = {
    birthDate: undefined, birthAccuracy: undefined, ageMilestone: undefined, ageYears: undefined, ageMonths: undefined,
    agePrecision: undefined, ageSource: undefined, ageSetAt: undefined, age: undefined,
    ...patch,
  }
  catProfile.value = saveCatProfile(next)
  ageOpen.value = false
  nextTick(() => { ageStep.value = 'menu' })
  showToast(say('toast.t045'))
  ageNow.value = Date.now()
  // 年龄变了，体检排期跟着变（10 岁前后间隔不同）
  try { syncCheckupFor(currentPetId.value) } catch { /* 忽略 */ }
  reloadForCurrentPet()
}
function saveBirth() {
  const y = Number(birthY.value), m = Number(birthM.value || 0), d = Number(birthD.value || 0)
  // 年必填，月日可选 —— 只知道年份也能存，精度会标成"约"
  if (!y || y < 1900) { ageError.value = t('age.needYear'); return }
  if (d && !m) { ageError.value = t('age.needMonth'); return }
  if (m && (m < 1 || m > 12)) { ageError.value = t('age.badDate'); return }
  const acc = d ? 'day' : m ? 'month' : 'year'
  // 只填年时按年中取一个锚点，用于算年龄；展示上仍说"XX年生"
  const mm = m || 7
  const dd = d || 1
  const dt = new Date(y, mm - 1, dd, 12)
  if (dt.getFullYear() !== y || dt.getMonth() !== mm - 1 || dt.getDate() !== dd) { ageError.value = t('age.badDate'); return }
  // 未来日期和"日期不存在"是两回事，提示要分开
  if (dt.getTime() > Date.now()) { ageError.value = t('age.futureDate'); return }
  const iso = `${y}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`
  writeAge({ birthDate: iso, birthAccuracy: acc, agePrecision: acc === 'day' ? 'exact' : 'estimated', ageSetAt: Date.now() })
}
function saveEstimate() {
  const y = Number(estY.value || 0), m = Number(estM.value || 0)
  if (!y && !m) { ageError.value = t('age.badDate'); return }
  writeAge({ ageYears: y, ageMonths: m, agePrecision: 'estimated', ageSource: ageSource.value, ageSetAt: Date.now() })
}
/* ===== 估龄：看牙齿 / 眼睛 / 体态 =====
   依据兽医常用方法：牙齿是主线索（7 月内能估到月），
   眼睛的蓝灰雾只能定「9 岁以上」这个下限，体态只判断是否进入老年。
   7 月–8 岁是盲区，只能给区间，不能装作精确。 */
type TeethKey = '' | 'baby' | 'newAdult' | 'mildTartar' | 'tartar' | 'worn' | 'flat'
type EyeKey = '' | 'clear' | 'haze'
type BodyKey = '' | 'firm' | 'bony'
const teeth = ref<TeethKey>('')
const eyes = ref<EyeKey>('')
const body = ref<BodyKey>('')
// 每档给一个年龄区间（岁），存中值
const TEETH_RANGE: Record<Exclude<TeethKey, ''>, [number, number]> = {
  baby: [0.15, 0.5],      // 乳牙：约 2–6 个月
  newAdult: [0.5, 1.5],   // 刚换完恒牙、白净
  mildTartar: [1.5, 3],   // 微黄、牙结石少
  tartar: [3, 6],         // 明显牙结石、门齿变圆
  worn: [6, 10],          // 磨损明显、牙龈萎缩
  flat: [10, 15],         // 磨平或缺牙
}
const teethOpts: { v: Exclude<TeethKey, ''>; lk: string }[] = [
  { v: 'baby', lk: 'age.tBaby' }, { v: 'newAdult', lk: 'age.tNew' },
  { v: 'mildTartar', lk: 'age.tMild' }, { v: 'tartar', lk: 'age.tTartar' },
  { v: 'worn', lk: 'age.tWorn' }, { v: 'flat', lk: 'age.tFlat' },
]
const eyeOpts: { v: Exclude<EyeKey, ''>; lk: string }[] = [
  { v: 'clear', lk: 'age.eClear' }, { v: 'haze', lk: 'age.eHaze' },
]
const bodyOpts: { v: Exclude<BodyKey, ''>; lk: string }[] = [
  { v: 'firm', lk: 'age.bFirm' }, { v: 'bony', lk: 'age.bBony' },
]

/** 三路线索取范围；线索冲突时不硬收敛，而是如实给出跨区并提示 */
const guessRange = computed<{ lo: number; hi: number; conflict: boolean } | null>(() => {
  if (!teeth.value) return null
  const [tLo, tHi] = TEETH_RANGE[teeth.value]
  // 眼睛有雾 → 至少 9 岁；体态骨突 → 至少 10 岁
  let floor = 0
  if (eyes.value === 'haze') floor = Math.max(floor, 9)
  if (body.value === 'bony') floor = Math.max(floor, 10)
  // 没冲突：牙齿区间直接给（若下限被抬高就抬）
  if (floor <= tHi) return { lo: Math.max(tLo, floor), hi: tHi, conflict: false }
  // 冲突：牙齿看着年轻，但眼睛/体态指向老年。这种分歧只有体检能定，
  // 编一个"平均岁数"是造假，不如把跨度摊开让用户看到矛盾。
  return { lo: tHi, hi: floor, conflict: true }
})
const guessResult = computed(() => {
  const r = guessRange.value
  if (!r) return t('age.guessNeed')
  const { lo, hi, conflict } = r
  const mid = (lo + hi) / 2
  const stage = stageOfYears(mid)
  const y = Math.round(mid)
  const label = t(`age.stageWord.${stage}`)
  const base = t('age.guessResult', [`${fmtNum(lo)}–${fmtNum(hi)}`, String(y), label])
  return conflict ? base + '\n' + t('age.gJitter') : base
})
function fmtNum(n: number) { return Number.isInteger(n) ? String(n) : n.toFixed(1) }

/** 存估龄：中值 + 「看牙齿估的」来源，精度如实标 estimated */
function saveGuess() {
  const r = guessRange.value
  if (!r) {
    // 没选体征就按手选的阶段存（保留原来的兜底行为）
    return saveStage()
  }
  const mid = (r.lo + r.hi) / 2
  const years = Math.floor(mid)
  const months = Math.round((mid - years) * 12)
  writeAge({
    ageYears: years, ageMonths: months,
    agePrecision: 'estimated', ageSource: 'observed', ageSetAt: Date.now(),
  })
}
function pickStage(v: AgeStage) {
  // 用户明确选了阶段，就放弃体征推算 —— 最后一次点击说了算
  ageStageDraft.value = v
  teeth.value = ''; eyes.value = ''; body.value = ''
}
function saveStage() {
  writeAge({ age: ageStageDraft.value, agePrecision: 'stage', ageSetAt: Date.now() })
}
/** 清除年龄要确认：填过的生日/估算值清掉就找不回来了 */
async function clearAge() {
  const ok = await dlg.value?.ask({
    title: t('age.clearTitle'),
    content: t('age.clearBody'),
  })
  if (ok) writeAge({})
}
const ageDrag = useSheetDrag({ onDismiss: closeAge })

/** 品种显示值：没填就给一句「没填」，不留空白（空白看着像坏了） */
const breedLabelText = computed(() => catProfile.value.breed?.trim() || t('profile.breedUnset'))
/** 年龄按锚点派生。ageNow 由 onShow 刷新，跨月跨年回来会重算 */
const ageNow = ref(Date.now())
const resolvedAge = computed(() => resolveAgeView(catProfile.value, ageNow.value, t))
/** 胶囊主文本：有精确/估算年龄就显示，否则显示阶段名 */
const ageDisplay = computed(() => {
  const v = resolvedAge.value
  if (v.text) return v.text
  return v.stage === 'unknown' ? t('age.unset') : t(ageOpts.find(o => o.value === v.stage)?.lk || 'age.unset')
})
/** 精度说明单独一行：来源 + 设定时间，或推定提示 */
const ageNote = computed(() => resolvedAge.value.note)
/** 到了 7 岁 / 10 岁该提示照护要点。每只猫每个里程碑只提示一次 */
const milestone = computed(() => pendingMilestone(catProfile.value, ageNow.value))
function dismissMilestone() {
  const m = milestone.value
  if (!m) return
  catProfile.value = markMilestone(m)
  showToast(say('toast.t045'))
}

/* 93 号：里程碑 → 待办（记一条体检提醒；复用 reminder-scheduler，同标题未完成不重复建） */
async function addMilestoneTodo() {
  const m = milestone.value
  if (!m) return
  try {
    const title = m === 'senior' ? t('age.msTodoSenior') : t('age.msTodoMature')
    const list = loadReminders()
    if (list.some(r => r.title === title && r.status !== 'done' && r.status !== 'cancelled')) {
      showToast(t('age.msTodoDup'))
      return
    }
    const now = Date.now()
    const d = new Date(now); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0)
    const rec: Reminder = {
      id: 'r_' + now + '_' + Math.floor(Math.random() * 1000),
      title,
      originalText: title,
      timeText: t('age.msTodoTime'),
      remindAt: d.getTime(),
      createdAt: now,
      status: 'pending',
      repeat: 'none',
      category: 'checkup',
      important: false,
      source: 'manual',
      petId: currentPetId.value,
    }
    list.push(rec)
    saveReminders(list)
    await scheduleReminder(rec).catch(() => { /* 通知不可用也保留待办 */ })
    showToast(t('age.msTodoOk'))
  } catch { showToast(say('toast.t045')) }
}
/* ===== 体检计划：年龄 → 频率 → 下次日期 ===== */
const checkupPlan = computed(() => {
  try { return planOf(currentPetId.value, ageNow.value) } catch { return null }
})
const checkupWhenText = computed(() => {
  const p = checkupPlan.value
  if (!p) return ''
  return new Date(p.nextAt).toLocaleDateString()
})
const checkupUrgent = computed(() => {
  const p = checkupPlan.value
  return !!p && p.daysLeft <= 7
})
const checkupBadge = computed(() => {
  const p = checkupPlan.value
  if (!p) return ''
  return p.daysLeft < 0
    ? t('checkup.overdue', [String(Math.abs(p.daysLeft))])
    : t('checkup.left', [String(p.daysLeft)])
})
const checkupDesc = computed(() => {
  const p = checkupPlan.value
  if (!p) return ''
  if (p.intervalMonths === 4) return t('checkup.descQuarter')
  return t(p.intervalMonths === 6 ? 'checkup.descHalf' : 'checkup.descYear')
})
/** 该查什么：按阶段给具体项目，别只说「全面体检」——用户到了医院不知道要求查什么 */
const checkupItems = computed(() => {
  const p = checkupPlan.value
  if (!p) return ''
  const y = p.years || 0
  if (y >= 15) return t('checkup.itemsGeriatric')
  if (y >= 10) return t('checkup.itemsSenior')
  if (y >= 7) return t('checkup.itemsMature')
  return t('checkup.itemsYoung')
})
const checkupMeta = computed(() => {
  const p = checkupPlan.value
  if (!p) return ''
  const last = p.lastAt
    ? t('checkup.fromRecord', [new Date(p.lastAt).toLocaleDateString()])
    : t('checkup.noRecord')
  const freq = p.intervalMonths === 4 ? t('checkup.freqQuarter')
    : p.intervalMonths === 6 ? t('checkup.freqHalf') : t('checkup.freqYear')
  return last + ' · ' + freq
})
/** 一键记录「今天做了体检」：生成一条就诊记录，体检计划自动往后排 */
function markCheckupDone() {
  const p = checkupPlan.value
  if (!p) return
  try {
    addEvent({ kind: 'vet', note: '体检' }, p.petId)
    syncCheckupFor(p.petId, Date.now())
    ageNow.value = Date.now()
    const np = planOf(p.petId, Date.now())
    showToast(np ? t('checkup.due') + ' ' + new Date(np.nextAt).toLocaleDateString() : say('toast.t045'))
  } catch {
    showToast(say('toast.t045'))
  }
}

/* ===== 日常护理：驱虫 / 指甲 / 洗澡 / 梳毛 ===== */
const CARE_LK: Record<CareKind, string> = {
  deworm_in: 'care.dewormIn', deworm_out: 'care.dewormOut',
  nail: 'care.nail', bath: 'care.bath', brush: 'care.brush',
}
const careRev = ref(0)
const careRows = computed(() => {
  careRev.value   // 依赖：记一次后要重算
  const pid = currentPetId.value
  if (!pid) return []
  return CARE_KINDS.map(kind => {
    const p = carePlanOf(kind, pid, ageNow.value)
    const last = lastCareAt(kind, pid)
    let stateText = t('care.never')
    let due = false
    if (p) {
      due = p.due
      stateText = p.daysLeft < 0
        ? t('care.overdue', [String(Math.abs(p.daysLeft))])
        : t('care.leftDays', [String(p.daysLeft)])
    } else if (last) {
      stateText = t('care.lastAt', [new Date(last).toLocaleDateString()])
    }
    const lastText = last ? t('care.lastShort', [new Date(last).toLocaleDateString()]) : t('care.neverShort')
    return { kind, lk: CARE_LK[kind], stateText, due, hasLast: last != null, lastText }
  })
})
/* ===== 疫苗：系列针 + 年度加强 ===== */
const VAC_LK: Record<VaccineKind, string> = { core: 'vac.core', rabies: 'vac.rabies' }
const vacRows = computed(() => {
  careRev.value
  const pid = currentPetId.value
  if (!pid) return []
  return (['core', 'rabies'] as VaccineKind[]).map(kind => {
    const p = vacPlanOf(kind, pid, ageNow.value)
    let stateText = t('vac.never')
    let due = false
    if (p.nextAt) {
      due = p.state !== 'upcoming'
      stateText = (p.daysLeft ?? 0) < 0
        ? t('care.overdue', [String(Math.abs(p.daysLeft ?? 0))])
        : t('care.leftDays', [String(p.daysLeft ?? 0)])
      // 系列针要说清「第几针」——只说"还有 20 天"用户不知道这是第 2 针
      if (p.label === 'series') stateText = t('vac.seriesNth', [String(p.shots + 1)]) + ' · ' + stateText
    } else if (p.lastAt) {
      stateText = t('care.lastAt', [new Date(p.lastAt).toLocaleDateString()])
    }
    const lastText = p.lastAt ? t('care.lastShort', [new Date(p.lastAt).toLocaleDateString()]) : t('care.neverShort')
    return { kind, lk: VAC_LK[kind], stateText, due, lastText }
  })
})

function markVaccine(kind: VaccineKind) {
  const pid = currentPetId.value
  if (!pid) return
  try {
    logShot(kind, pid)
    syncVaccineOf(kind, pid, Date.now())
    careRev.value++
    ageNow.value = Date.now()
    showToast(t('vac.saved'))
  } catch { showToast(say('toast.t045')) }
}

/* ===== 疫苗：和护理同一套交互（行=看，胶囊=做） ===== */
const vacExpand = ref<VaccineKind | ''>('')
const vacFreshId = ref('')
const vacHistRev = ref(0)

function toggleVacExpand(kind: VaccineKind) {
  const same = vacExpand.value === kind
  vacExpand.value = same ? '' : kind
  if (!same) {
    nextTick(() => {
      setTimeout(() => {
        const cards = [...document.querySelectorAll('.care-item')]
        const el = cards.find(c => c.querySelector('.care-hist'))
        el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      }, 40)
    })
  }
}

function vacHistOf(kind: VaccineKind): VaccineShot[] {
  void vacHistRev.value
  const pid = currentPetId.value
  if (!pid) return []
  return listShots(pid).filter(x => x.kind === kind).slice().reverse()
}

function openVacBackfill(kind: VaccineKind) {
  carePick.domain = 'vac'
  carePick.kind = kind
  carePick.editId = ''
  carePick.value = ymdOf(Date.now())
  carePick.open = true
}

function editVacAt(h: VaccineShot) {
  carePick.domain = 'vac'
  carePick.kind = h.kind
  carePick.editId = h.id
  carePick.value = ymdOf(h.at)
  carePick.open = true
}

function removeVac(h: VaccineShot) {
  const pid = currentPetId.value
  if (!pid) return
  if (!removeShot(h.id)) return
  // 删完必须重排：下一针是按"最近一针"算的
  syncVaccineOf(h.kind, pid, Date.now())
  careRev.value++
  vacHistRev.value++
  ageNow.value = Date.now()
  showToast(t('care.removed'))
}

/** 记一次：写护理记录 -> 重排提醒 -> 界面重算 */
/* ===== 护理记录面板：行=看，右侧胶囊=记一次 =====
   展开状态只留一个 key，同时只开一项，否则列表会被撑散、用户也找不到自己在看哪行。 */
const careExpand = ref<CareKind | ''>('')
/** 刚记/刚补的那条 id：展开区里高亮一下，让"记上了没有"一眼可见 */
const careFreshId = ref('')
const careHistRev = ref(0)

function ymdOf(ts: number): string {
  const d = new Date(ts)
  const p = (n: number) => String(n).padStart(2, '0')
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate())
}

const careHistOf = (kind: CareKind) => {
  void careHistRev.value
  return listCareOf(kind, currentPetId.value || 'legacy', 8)
}

/** P0-6：护理 + 疫苗全部「还没记过」时折叠成一行提示（用户主动点开或记过一项后恢复完整列表） */
const careFolded = ref(true)
const careAllEmpty = computed(() => {
  void careRev.value; void careHistRev.value; void vacHistRev.value
  const pid = currentPetId.value
  if (!pid) return false
  const c = careRows.value.every(r => !careHistOf(r.kind).length)
  const v = vacRows.value.every(x => !vacHistOf(x.kind).length)
  return c && v
})
const showCareFold = computed(() => careFolded.value && careAllEmpty.value && careRows.value.length > 0 && vacRows.value.length > 0)

/** 展开/收起。展开后滚到可见，避免展开了却在屏幕外 */
function toggleCareExpand(kind: CareKind) {
  const same = careExpand.value === kind
  careExpand.value = same ? '' : kind
  if (!same) {
    nextTick(() => {
      setTimeout(() => {
        const cards = [...document.querySelectorAll('.care-item')]
        const el = cards.find(c => c.querySelector('.care-hist'))
        el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      }, 120)
    })
  }
}

/** 同一天同一项目再点：不写第二条，明确告诉用户已经记过 */
function markCareDone(kind: CareKind) {
  const pid = currentPetId.value
  if (!pid) return
  const last = lastCareAt(kind, pid)
  if (last != null && ymdOf(last) === ymdOf(Date.now())) {
    showToast(t('care.sameDayDone'))
    return
  }
  try {
    const ev = logCare(kind, pid)
    syncCareOf(kind, pid, Date.now())
    careRev.value++
    careHistRev.value++
    ageNow.value = Date.now()
    careFreshId.value = ev.id
    setTimeout(() => { careFreshId.value = '' }, 1600)
    showToast(t('care.savedOnce', [t(CARE_LK[kind])]))
  } catch { showToast(say('toast.t045')) }
}

/** 改日期 / 补记共用：选完日期后落库或改期，再重排下一次 */
const carePick = reactive({ open: false, domain: 'care' as 'care' | 'vac', kind: 'nail' as string, value: '', editId: '' })

function openBackfill(kind: CareKind) {
  carePick.domain = 'care'
  carePick.kind = kind
  carePick.editId = ''
  carePick.value = ymdOf(Date.now())
  carePick.open = true
}

function editCareAt(h: CareLog) {
  carePick.domain = 'care'
  carePick.kind = h.kind
  carePick.editId = h.id
  carePick.value = ymdOf(h.at)
  carePick.open = true
}

function onCareDatePicked(ymd: string) {
  const pid = currentPetId.value
  if (!pid || !ymd) return
  const ts = new Date(ymd + 'T12:00:00').getTime()
  if (!Number.isFinite(ts)) return
  if (carePick.domain === 'vac') {
    const kind = carePick.kind as VaccineKind
    if (carePick.editId) {
      updateShotAt(carePick.editId, ts)
    } else {
      const shot = logShot(kind, pid, ts)
      vacFreshId.value = shot.id
      setTimeout(() => { vacFreshId.value = '' }, 1600)
    }
    syncVaccineOf(kind, pid, Date.now())
    careRev.value++
    vacHistRev.value++
    ageNow.value = Date.now()
    carePick.open = false
    showToast(t('care.savedOnce', [t(VAC_LK[kind])]))
    return
  }
  if (carePick.editId) {
    updateCareAt(carePick.editId, ts)
  } else {
    const ev = logCare(carePick.kind as CareKind, pid, undefined, ts)
    careFreshId.value = ev.id
    setTimeout(() => { careFreshId.value = '' }, 1600)
  }
  // 改完必须重排：下一次的倒计时是按"最近一次"算的，不重排就还是错的
  syncCareOf(carePick.kind as CareKind, pid, Date.now())
  careRev.value++
  careHistRev.value++
  carePick.open = false
  showToast(t('care.savedOnce', [t(CARE_LK[carePick.kind as CareKind])]))
}

/** 补记面板的月份：默认当月；不允许翻到未来（还没发生的事不能"补记"） */
/** 补记面板标题里的项目名：护理和疫苗共用同一个面板，按 domain 取 */
const pickKindLabel = computed(() =>
  carePick.domain === 'vac'
    ? VAC_LK[carePick.kind as VaccineKind]
    : CARE_LK[carePick.kind as CareKind]
)

const careMonth = ref(new Date().getFullYear() + '-' + String(new Date().getMonth() + 1).padStart(2, '0'))
const careMonthLabel = computed(() => {
  const [y, m] = careMonth.value.split('-').map(Number)
  // 「年/月」繁简同形，直接拼，别复用 profile 段里含义不同的键
  return y + ' 年 ' + m + ' 月'
})
const careMonthFuture = computed(() => {
  const now = new Date()
  const cur = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0')
  return careMonth.value >= cur
})
function shiftCareMonth(delta: number) {
  const [y, m] = careMonth.value.split('-').map(Number)
  const d = new Date(y, m - 1 + delta, 1)
  careMonth.value = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
}
const careCalendar = computed(() => {
  const [y, m] = careMonth.value.split('-').map(Number)
  const total = new Date(y, m, 0).getDate()
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7
  const todayKey = ymdOf(Date.now())
  const out: { key: string; day: number; pad: boolean; today: boolean; future: boolean }[] = []
  for (let i = 0; i < lead; i++) out.push({ key: 'p' + i, day: 0, pad: true, today: false, future: false })
  for (let d = 1; d <= total; d++) {
    const key = y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0')
    out.push({ key, day: d, pad: false, today: key === todayKey, future: key > todayKey })
  }
  return out
})

function removeCareAt(h: CareLog) {
  const pid = currentPetId.value
  if (!pid) return
  undoCare(h.id)
  syncCareOf(h.kind, pid, Date.now())
  careRev.value++
  careHistRev.value++
  showToast(t('care.removed'))
}

const best = computed(() => getBestSound())
const bestLabel = computed(() => best.value ? best.value.label : t('profile.t87'))
const bestCount = computed(() => best.value
  ? t('profile.t88', [best.value.success, best.value.ignore])
  : t('profile.t89'))
const hintText = computed(() => profileHint(catProfile.value))

type ProfileKey = 'gender' | 'age' | 'neutered' | 'temper' | 'breed'
function setProfile(key: ProfileKey, value: string) {
  const patch: Partial<CatProfile> = {}
  ;(patch as any)[key] = value
  catProfile.value = saveCatProfile(patch)
  showToast(say('toast.t045'))
}

/* 93 号 P1：体重（选填）——只用于喂奶量/热量换算，只存本机 */
const weightLabel = computed(() => catProfile.value.weightKg ? String(catProfile.value.weightKg) + ' kg' : t('profile.weightUnset'))
async function editWeight() {
  const cur = catProfile.value.weightKg
  const v = await dlg.value?.prompt({
    title: t('profile.weightTitle'),
    value: cur ? String(cur) : '',
    placeholder: '3.5',
    maxlength: 5,
    hint: t('profile.weightHint')
  })
  if (v == null) return
  const sv = String(v).trim()
  if (!sv) { catProfile.value = saveCatProfile({ weightKg: undefined }); return }
  const n = Number(sv)
  if (!isFinite(n) || n < 0.1 || n > 20) { showToast(t('profile.weightBad')); return }
  catProfile.value = saveCatProfile({ weightKg: Math.round(n * 100) / 100 })
  showToast(say('toast.t045'))
}

/* ===== 品种：自由文本，允许清空 ===== */
function openBreed() {
  breedDraft.value = catProfile.value.breed || ''
  breedFocus.value = true
  breedOpen.value = true
}
function closeBreed() {
  if (breedDraft.value !== (catProfile.value.breed || '')) {
    // 有改动又没保存，先问一句，别静默丢
    dlg.value?.ask({
      // 原来是 common.discardTitle —— 这个键根本不在 common 段里，
      // 弹窗标题会直接显示 "common.discardTitle" 这串原文
      title: say('common.discardEditTitle'),
      content: say('common.discardEditBody'),
    }).then(ok => { if (ok) { breedOpen.value = false; breedFocus.value = false } })
    return
  }
  breedOpen.value = false
  breedFocus.value = false
}
function saveBreed() {
  const v = String(breedDraft.value || '').trim()
  catProfile.value = saveCatProfile({ breed: v })
  breedOpen.value = false
  breedFocus.value = false
  showToast(say('profile.breedSaved'))
  reloadForCurrentPet()
}
const breedDrag = useSheetDrag({ onDismiss: closeBreed })

/* ===== 跨页跳转：全部使用 switchTab ===== */

/* ===== 美好瞬间：从「记录」页整块搬来 =====
   元数据同步读，缩略图异步解析；全图按需加载。 */
const moments = ref<Moment[]>([])
const thumbs = reactive<Record<string, string>>({})
const fulls = reactive<Record<string, string>>({})
const shooting = ref(false)
const addMenu = ref(false)

async function loadMoments() {
  const list = listMoments()
  moments.value = list
  await Promise.all(list.map(async (m) => {
    const u = await resolveThumb(m)
    if (u) thumbs[m.id] = u
  }))
}

function toggleAddMenu() { addMenu.value = !addMenu.value }

/** 新素材进最前面 */
function pushMoment(m: Moment, tip: string) {
  return resolveThumb(m).then((u) => {
    if (u) thumbs[m.id] = u
    moments.value = [m, ...moments.value]
    showToast(tip)
  })
}

function errText(e: any): string {
  const msg = String((e && e.message) || '')
  if (msg.indexOf('too-long') >= 0) return '视频超过 60 秒，先剪短些'
  if (msg.indexOf('too-large') >= 0) return '视频超过 80MB，太大了'
  if (msg.indexOf('broken') >= 0) return '视频没录完整，没有保存'
  if (msg.indexOf('out-of-space') >= 0) return '存储空间不够，删几个旧的再试'
  return '这个环境暂时调不起相机'
}

/** 权限状态：0=可用，1=可弹系统授权框，2=被永久拒绝，要去设置页 */
function camPermState(kind: 'photo' | 'video'): number {
  const nc: any = (globalThis as any).NativeCam
  if (!nc || typeof nc.permState !== 'function') return 0
  try { return Number(nc.permState(kind)) || 0 } catch { return 0 }
}
/** 被永久拒绝时先讲清楚为什么需要权限，再一键跳系统设置；不让用户对着一句「没录成」猜 */
async function ensureCamPerm(kind: 'photo' | 'video'): Promise<boolean> {
  if (camPermState(kind) !== 2) return true
  const go = await dlg.value?.ask({
    en: 'PERMISSION',
    title: t('profile.camPermTitle'),
    content: t('profile.camPermBody'),
    confirmText: t('profile.camPermGo'),
    cancelText: t('common.cancel')
  })
  if (go) {
    try { (globalThis as any).NativeCam.openSettings() } catch { /* 浏览器预览没有这个桥 */ }
  }
  return false
}

async function shootPhoto() {
  if (shooting.value) return
  addMenu.value = false
  if (!(await ensureCamPerm('photo'))) return
  shooting.value = true
  try {
    /* 美好瞬间也走原生相机：WebView 里 uni.chooseMedia 退化成 <input type=file>，
       华为 ROM 上点了直接没反应（用户实测）。 */
    const path = await capturePhotoWithCamera()
    if (!path) {
      if (camPermState('photo') !== 0) await ensureCamPerm('photo')
      else showToast(t('profile.camFailPhoto'))
      return
    }
    await pushMoment(await addMoment(path), '📷 已收进美好瞬间')
  } catch (e) {
    showToast(errText(e))
  } finally {
    shooting.value = false
  }
}

async function shootVideo() {
  if (shooting.value) return
  addMenu.value = false
  if (!(await ensureCamPerm('video'))) return
  shooting.value = true
  try {
    const cap = await captureVideoWithCamera()
    /* App 内录像页自己会提示「太短没保存」；这里再弹一句「检查权限」纯属误导
       （权限其实已授予，只是用户主动取消），点 ✕ 退出就静默返回。 */
    if (!cap) return
    await pushMoment(await addMoment(cap.path, { kind: 'video', duration: cap.duration }), '🎬 已收进美好瞬间')
  } catch (e) {
    showToast(errText(e))
  } finally {
    shooting.value = false
  }
}

/* ===== 全屏查看器 ===== */
const viewerOpen = ref(false)
const viewerIndex = ref(0)
const confirming = ref(false)
const cur = computed<Moment | null>(() => moments.value[viewerIndex.value] || null)

async function ensureFull(m?: Moment | null) {
  if (!m || fulls[m.id]) return
  const u = await resolveFull(m)
  if (u) fulls[m.id] = u
}
function fullOf(m: Moment) { return fulls[m.id] || thumbs[m.id] || '' }

function openViewer(i: number) {
  if (!moments.value.length) return
  viewerIndex.value = i
  viewerOpen.value = true
  confirming.value = false
  void ensureFull(moments.value[i])
  void ensureFull(moments.value[i + 1])
}
function closeViewer() {
  viewerOpen.value = false
  confirming.value = false
}
function onViewerChange(e: any) {
  viewerIndex.value = e.detail.current
  confirming.value = false
  void ensureFull(cur.value)
  void ensureFull(moments.value[viewerIndex.value + 1])
}

/* ===== 缩略图长按：就地保存 / 删除 =====
   原来删除只藏在"点开大图 → 底部按钮"里，缩略图上一个可删线索都没有。
   长按是最符合手机直觉的"这张图我能处理"手势。 */
/** 缩略图长按菜单：同样自己画，不用原生 ActionSheet */
const momentMenuIndex = ref(-1)

function openMomentMenu(i: number) {
  if (!moments.value[i]) return
  momentMenuIndex.value = i
}

function closeMomentMenu() { momentMenuIndex.value = -1 }

function menuMomentSave() {
  const m = moments.value[momentMenuIndex.value]
  closeMomentMenu()
  if (m) void saveMomentQuick(m)
}

function menuMomentRemove() {
  const m = moments.value[momentMenuIndex.value]
  closeMomentMenu()
  if (m) askRemoveMoment(m)
}

async function saveMomentQuick(m: any) {
  await ensureFull(m)
  const url = fulls[m.id] || thumbs[m.id]
  if (!url) { showToast(say('toast.t023')); return }
  try {
    await saveMomentToAlbum(url, m.kind || 'photo')
    showToast(m.kind === 'video' ? say('toast.t078') : say('toast.t033'))
  } catch {
    showToast(say(m.kind === 'video' ? 'toast.videoSaveFail' : 'toast.t004'))
  }
}

async function askRemoveMoment(m: any) {
  const ok = await dlg.value?.ask({
    en: t('eyebrow.thisPhoto'),
    title: '删掉这张？',
    content: '照片只存在这台手机上，删了就找不回来了。',
    confirmText: '删掉',
    cancelText: '留着',
    danger: true
  })
  if (ok) void removeMomentNow(m)
}

async function removeMomentNow(m: any) {
  await removeMoment(m.id)
  moments.value = moments.value.filter((x: any) => x.id !== m.id)
  delete thumbs[m.id]
  delete fulls[m.id]
  showToast(say('toast.t035'))
}

/** 瞬间里存的台词，老数据带「」，新数据不带 —— 统一剥掉，避免「「…」」 */
function cleanLine(t?: string): string {
  const s = String(t || '')
  const m = s.match(/^「([\s\S]*)」$/)
  return m ? m[1] : s
}

async function saveCur() {
  const m = cur.value
  if (!m) return
  await ensureFull(m)
  const url = fulls[m.id] || thumbs[m.id]
  if (!url) { showToast(say('toast.t023')); return }
  try {
    await saveMomentToAlbum(url, m.kind || 'photo')
    showToast(m.kind === 'video' ? say('toast.t078') : say('toast.t033'))
  } catch {
    showToast(say(m.kind === 'video' ? 'toast.videoSaveFail' : 'toast.t005'))
  }
}

async function doRemove() {
  const m = cur.value
  if (!m) return
  confirming.value = false
  await removeMoment(m.id)
  moments.value = moments.value.filter(x => x.id !== m.id)
  delete thumbs[m.id]
  delete fulls[m.id]
  if (!moments.value.length) { viewerOpen.value = false; showToast(say('toast.t035')); return }
  if (viewerIndex.value >= moments.value.length) viewerIndex.value = moments.value.length - 1
  showToast(say('toast.t035'))
}

function goChat() { uni.switchTab({ url: '/pages/index/index' }) }
/**
 * 点示例句 → 写进草稿、跳对话页。
 * 用 storage 传值而不是 URL 参数：switchTab 不支持带 query，
 * 而且草稿本来就该在用户未发送时留在输入框里。
 */
function useMemoExample(text: string) {
  try { uni.setStorageSync('cat_chat_draft_v1', text) } catch { /* 忽略 */ }
  uni.switchTab({ url: '/pages/index/index' })
}
function goSettings() { uni.switchTab({ url: '/pages/settings/settings' }) }

/* ===== toast ===== */
const dlg = ref<InstanceType<typeof AppDialog> | null>(null)
const { text: toastText, show: showToast } = useToast(2000)

function persistPetName() {
  // 按字符截：8 个 emoji 原来被 slice(0,12) 切成 6 个
  const n = Array.from(petName.value.trim()).slice(0, 12).join('')
  if (!n) { petName.value = readPetName(); return }
  petName.value = n
  writePetName(n)
  // 索引里的 name 是 readPetName 的第一优先级；不写索引的话，
  // 离开切回来 onShow → readPetName 又读回旧名，看起来就是「改名不保存」（实测 major）。
  try {
    const id = currentPetId.value || activePetId()
    if (id) renamePet(id, n)
  } catch { /* 索引改名失败不挡本地存储 */ }
  cats.value = listPets()
  syncLegacyName()
}

/** 它怎么称呼你：自定义称谓，存 cat_address_v1，对话页生成台词时会带上 */
function persistAddressName() {
  const n = Array.from(addressName.value.trim()).slice(0, 8).join('') || t('engineFix.defaultAddressName')
  addressName.value = n
  writeAddressName(n)
}

function kindLabel(k: MemoryKind) { return t(KIND_LABEL[k] || 'profile.memKindEvent') }
/* ===== 记忆册：按主题/时间浏览；点条目改 / 标「记错了」/ 删；附原话与日期 ===== */
const memKindChips = computed<MemoryKind[]>(() => {
  const live = memories.value.filter(m => !m.wrongAt)
  return (['preference', 'event', 'emotion', 'promise', 'watching'] as MemoryKind[]).filter(k => live.some(m => m.kind === k))
})
const memWrongCount = computed(() => memories.value.filter(m => m.wrongAt).length)
const memVisible = computed<MemoryFact[]>(() => {
  const f = memFilter.value
  if (f === 'wrong') return memories.value.filter(m => !!m.wrongAt)
  const live = memories.value.filter(m => !m.wrongAt)
  return f === 'all' ? live : live.filter(m => m.kind === f)
})
function memDateOf(at?: number): string {
  if (!at) return ''
  try {
    const d = new Date(at)
    const mm = String(d.getMonth() + 1).padStart(2, '0')
    const dd = String(d.getDate()).padStart(2, '0')
    const nowY = new Date().getFullYear()
    return d.getFullYear() === nowY ? mm + '-' + dd : d.getFullYear() + '-' + mm + '-' + dd
  } catch { return '' }
}
function memMetaOf(m: MemoryFact): string {
  const parts: string[] = []
  if (m.at) parts.push(memDateOf(m.at))
  if (m.src) parts.push(t('profile.memSrcShort', [m.src]))
  return parts.join(' · ')
}
function reloadMemories() {
  memories.value = readMemories(currentPetId.value || 'legacy') as MemoryFact[]
  mirrorRev.value++
  if (memFilter.value !== 'all' && memFilter.value !== 'wrong' && !memKindChips.value.includes(memFilter.value)) memFilter.value = 'all'
  if (memFilter.value === 'wrong' && !memWrongCount.value) memFilter.value = 'all'
}
function openMemMenu(m: MemoryFact) { memMenu.value = m }
async function memEdit() {
  const cur = memMenu.value
  if (!cur) return
  memMenu.value = null
  const v = await dlg.value?.prompt({
    en: t('eyebrow.memory'),
    title: t('profile.memEditTitle'),
    value: cur.text,
    placeholder: t('profile.memEditHint'),
    hint: cur.src ? t('profile.memSrcLabel', [cur.src]) : '',
    confirmText: t('profile.memEditSave'),
    cancelText: t('profile.memEditCancel'),
    maxlength: 40
  })
  if (v == null) return
  const ok = editMemory(currentPetId.value || 'legacy', cur.id, String(v))
  if (!ok) { showToast(t('profile.memEditBad')); return }
  reloadMemories()
  showToast(t('profile.memEdited'))
}
function memWrong() {
  const cur = memMenu.value
  if (!cur) return
  memMenu.value = null
  if (markMemoryWrong(currentPetId.value || 'legacy', cur.id)) {
    reloadMemories()
    showToast(t('profile.memWrongDone'))
  }
}
function memRestore() {
  const cur = memMenu.value
  if (!cur) return
  memMenu.value = null
  if (restoreMemory(currentPetId.value || 'legacy', cur.id)) {
    reloadMemories()
    showToast(t('profile.memRestored'))
  }
}
function memDelete() {
  const cur = memMenu.value
  if (!cur) return
  memMenu.value = null
  removeMemory(cur.id)
}
async function removeMemory(id: string) {
  // 删记忆是不可逆操作，和其它删除一样先二次确认
  const ok = await dlg.value?.ask({
    en: t('eyebrow.delete'),
    title: t('profile.memDelTitle'),
    content: t('profile.memDelBody'),
    confirmText: t('profile.memDelOk'),
    cancelText: t('profile.memDelCancel'),
    danger: true
  })
  if (!ok) return
  // 走 deleteMemory：同步 profile 键 + v2 作用域，并清 watching 映射（只写 profile 键会让对话页继续用旧记忆）
  deleteMemory(currentPetId.value || 'legacy', id)
  reloadMemories()
  showToast(say('toast.t081'))
}


/* 系统字号 200%（Android WebView textZoom）时，顶部固定区（猫卡 + 分段条）会吃掉近四成屏幕：
   5 个分段各带英文眉标折成两行。检测到放大字号就给页面加 big-font：
   隐藏分段里的英文小标、压缩段间距，让 5 段尽量收回一行；副标题允许换行不截断。 */
const bigFont = ref(false)
function detectBigFont() {
  try {
    const fs = parseFloat(getComputedStyle(document.body).fontSize || '16')
    bigFont.value = fs >= 24
  } catch { /* 忽略 */ }
}

onLoad(() => {
  uni.setNavigationBarColor({ frontColor: '#000000', backgroundColor: '#f3eee4' })
})
onShow(() => {
  detectBigFont()
  mirrorRev.value++
  // 回到页面时重算年龄：跨月跨年后「幼年」该自动变「成年」
  ageNow.value = Date.now()
  // 导航栏标题 / tabBar 文字来自静态配置，按当前语言重设一遍
  applyChrome()
  // 从对话页工具栏「记支出」跳过来：切到账单段并直接抬起记账弹层。
  // 标记是一次性的，读完即删，避免下次正常进档案页时又弹出来。
  try {
    if (uni.getStorageSync('cat_goto_expense_v1')) {
      uni.removeStorageSync('cat_goto_expense_v1')
      // 对话里识别出的金额与分类随标记一起带过来，直接预填
      expPrefill.value = null
      try {
        const raw = uni.getStorageSync('cat_expense_prefill_v1')
        if (raw) {
          expPrefill.value = JSON.parse(raw)
          uni.removeStorageSync('cat_expense_prefill_v1')
        }
      } catch { /* 忽略 */ }
      const i = SEGMENTS.findIndex(s => s.key === 'cost')
      if (i >= 0) segIndex.value = i
      // 等 swiper 切完再抬弹层，否则弹层会跟着旧段一起被裁掉
      setTimeout(() => { expOpen.value = true }, 280)
    }
  } catch { /* 忽略 */ }
  // 统一走 reload：回到本页时与本地对齐，也保证切猫后所有分域数据一致。
  // 换头像是在子页面做的，头像又存在本地，所以回来重读比依赖事件通知更可靠。
  gcAvatar()
  const before = JSON.stringify(avatarMap.value)
  reloadForCurrentPet()
  void loadMoments()
  medRev.value++
  // 账单也要跟着刷新：从别的页面回来时可能在那边记了账，或被系统清了缓存
  expRev.value++
  nowRev.value++
  // 头像真的变了才播一下缩放：让「换成功了」这件事被看见，而不是靠用户自己找
  if (JSON.stringify(avatarMap.value) !== before) {
    avatarFlash.value = true
    if (avatarFlashTimer) clearTimeout(avatarFlashTimer)
    avatarFlashTimer = setTimeout(() => { avatarFlash.value = false }, 460)
  }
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
/* 切猫反馈：名字处闪一圈，配合轻震，说明「下面整页数据已换成另一只」 */
.cat-name.flash { animation: nameFlash .62s ease; }
@keyframes nameFlash {
  0%, 100% { box-shadow: 0 0 0 0 rgba(169, 80, 47, 0); }
  35% { box-shadow: 0 0 0 5rpx rgba(169, 80, 47, .35); }
}
@media (prefers-reduced-motion: reduce) {
  .cat-name.flash { animation: none; }
}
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

/* ---------- 内容 ---------- */
/* ===== 猫咪卡片：横向紧凑一行，切猫只占 128px（单猫 56px） ===== */
.cat-strip { flex: none; padding: 8rpx 28rpx 0; }
.cat-strip-head {
  display: flex; align-items: center; justify-content: space-between;
  /* 92rpx：给「加一只」的伪元素热区留出上下 14rpx 的余量，同时不侵入下面的卡片 */
  height: 92rpx; margin-bottom: 2rpx;
}
.cat-solo {
  display: flex; align-items: center; gap: 20rpx;
  height: 112rpx; padding: 0 20rpx; border-radius: 16rpx;
  background: rgba(255,255,255,.58); border: 2rpx solid rgba(169,80,47,.45);
}
/* 整排圆点是一个热区：高 92rpx（≈48px），宽由内容决定，右侧留 20rpx 让手指有落点 */
.cat-dots { display: flex; align-items: center; gap: 2rpx; min-height: 92rpx; padding-right: 20rpx; }
/* 单个点只是视觉，不再单独接事件（热区由 .cat-dots 统一给） */
.cat-dot-hit { padding: 0 8rpx; }
.cat-dot {
  width: 14rpx; height: 14rpx; border-radius: 50%;
  background: rgba(33,30,26,.20);
  transition: width .2s ease, background .2s ease;
}
/* 当前项拉成胶囊：静态看形状就知道"这是一条可以换的序列"，不是随便几个点 */
.cat-dot.on { width: 36rpx; border-radius: 7rpx; background: var(--rust); }
.cat-head-right { display: flex; align-items: center; gap: 16rpx; flex: none; }
/* 「2/3」：最直白的一句"你还有两只猫"，不依赖用户先发现滑动 */
.cat-count { font: 600 max(24rpx, 11px)/1 var(--mono); letter-spacing: 1rpx; color: var(--rust-deep); }
.cat-count-total { font-size: max(20rpx, 11px); color: var(--faint); }
/* 卡片右缘的 › ：视觉 56rpx，热区 86×88rpx（≈45×46px）
   右缘的 10rpx 缩进用 right:-8rpx 补回来，热区不越出卡片，免得抢到下一张的点击 */
.cat-next {
  position: absolute; right: 10rpx; top: 50%;
  width: 56rpx; height: 56rpx; margin-top: -28rpx;
  display: flex; align-items: center; justify-content: center;
  border-radius: 50%;
  background: rgba(169,80,47,.10);
  font: 600 34rpx/1 var(--sans); color: var(--rust-deep);
}
.cat-next::after {
  content: ''; position: absolute;
  left: -22rpx; right: -8rpx; top: -16rpx; bottom: -16rpx;
  border-radius: 50%;
}
.cat-next:active { background: rgba(169,80,47,.20); }
.cat-add-chip {
  position: relative;
  display: flex; align-items: center; gap: 4rpx; flex: none;
  height: 64rpx; padding: 0 22rpx; border-radius: 999rpx;
  border: 2rpx dashed rgba(169,80,47,.5);
}
/* 视觉 33px 高，热区靠伪元素撑到 92rpx（48px）—— 上下各 14rpx 都在 .cat-strip-head 里，
   不会盖到下面的猫卡片上（那里点了是「切到这只猫」，被抢走就变成弹加猫了） */
.cat-add-chip::after {
  content: ''; position: absolute; left: -10rpx; right: -10rpx; top: -14rpx; bottom: -14rpx;
}
.cat-add-chip:active { background: rgba(169,80,47,.1); }
.cat-add-plus { font-size: max(26rpx, 11px); line-height: 1; color: var(--rust); }
.cat-add-txt { font: 500 max(22rpx, 11px)/1 var(--sans); color: var(--rust-deep); }
.cat-swiper { width: 100%; height: 184rpx; }
.cat-card {
  position: relative;
  height: 176rpx; border-radius: 16rpx;
  /* 右内边距给 › 圆钮让位，否则名字会顶到箭头上 */
  padding: 0 76rpx 0 20rpx;
  display: flex; flex-direction: row; align-items: center; gap: 20rpx;
  background: rgba(255,255,255,.58); border: 2rpx solid var(--line);
}
.cat-card.on { background: rgba(169,80,47,.08); border-color: rgba(169,80,47,.55); }
.cat-avatar {
  position: relative;
  width: var(--tap-primary); height: var(--tap-primary); border-radius: 50%; flex: none;
  display: flex; align-items: center; justify-content: center;
  /* 没照片时用虚线，只靠边框说话。
     之前在里面塞了个 30rpx 的「＋」角标，被圆形的 overflow 裁掉一半，
     48px 的圆里既看不清又像脏点，而且和右侧「＋加一只」语义打架。 */
  border: 3rpx dashed rgba(169,80,47,.55);
  background: rgba(255,255,255,.7);
  overflow: hidden;
}
/* 有自定义头像时边框实线加重：一眼分得清「我设的」和「画的兜底」 */
.cat-avatar.has { border: 3rpx solid rgba(169,80,47,.75); }
.cat-avatar-img { width: 100%; height: 100%; border-radius: 50%; }
.cat-avatar-art { width: 72%; height: 72%; }
.cat-card.on .cat-avatar { border-color: var(--rust); }
.cat-avatar text { font-size: 46rpx; line-height: 1; }
.cat-meta { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 8rpx; }
.cat-name{
  font: 600 max(28rpx, 12px)/1.25 var(--serif); color: var(--ink);
    white-space: normal; overflow-wrap: anywhere;
}
.cat-flag{
  font: 400 max(22rpx, 11px)/1.3 var(--sans); color: var(--faint);
    white-space: normal; overflow-wrap: anywhere;
}
.cat-card.on .cat-flag { color: var(--rust-deep); }
.add-cat-bar { flex: none; display: flex; align-items: center; gap: 12rpx; padding: 0 28rpx 10rpx; }
.add-cat-input {
  box-sizing: border-box;
  flex: 1; min-height: 64rpx; padding: 0 18rpx; border-radius: 999rpx;
  border: 2rpx solid var(--line); background: rgba(255,255,255,.8);
  font: 400 max(24rpx, 11px)/1 var(--sans); color: var(--ink);
}
.add-cat-btn {
  flex: none; min-height: 88rpx; display: inline-flex; align-items: center;
  padding: 0 28rpx; border-radius: 999rpx;
  background: var(--rust); color: var(--paper); font: 500 max(24rpx, 11px)/1 var(--sans);
}
.add-cat-cancel {
  flex: none; width: 88rpx; height: 88rpx; line-height: 88rpx; text-align: center;
  font-size: 36rpx; color: var(--faint);
}

/* ===== 分段导航：5 段头部的断行规则 ===== */
/* 大字号（200%）紧凑模式：去掉英文小标与多余留白，让分段条收成一行，把高度还给正文 */
.page.big-font .seg-en { display: none; }
.page.big-font .seg-item { min-width: 0; padding: 6rpx 4rpx 8rpx; gap: 0; }
.page.big-font .seg-bar { padding: 8rpx 10rpx 6rpx; gap: 2rpx; }
.page.big-font .cat-flag { white-space: normal; overflow: visible; text-overflow: clip; }
.page.big-font .cat-name { white-space: normal; overflow: visible; text-overflow: clip; }
/* 单猫卡片原来写死 height:112rpx：200% 字号下猫名/副标题比卡片还高，溢出到顶部盖住导航栏标题
   （第 17 轮 200% 复验 major）。大字号时让卡片按内容长高。 */
.page.big-font .cat-solo { height: auto; min-height: 112rpx; padding: 12rpx 20rpx; }
.page.big-font .cat-solo .cat-avatar { flex: none; }
.seg-bar-wrap { position: relative; flex: none; }
/* 旧的右缘渐隐遮罩（.seg-fade）已删：换成 flex-wrap 后不再横向裁切，
   所有段始终完整可见，不需要"右边还有内容"的提示。 */
.seg-bar {
  flex: none;
  display: flex;
  flex-wrap: wrap;       /* 放不下整段换行，绝不半字裁切 */
  align-items: stretch;
  gap: 4rpx;
  padding: 18rpx 24rpx 10rpx;
  box-sizing: border-box;
  /* 原方案：overflow-x:auto 单行横滑 + padding-right:64rpx 给渐隐让位。
     100% 时 5×132=660rpx 刚好放得下，但 200% 字号下 rpx(rem) 与字号一起翻倍，
     每段 min-width 涨到 3.75rem≈128px，5 段远超屏宽：COST 贴右缘被裁、
     CHECK-IN 整段在屏外（还容易把横滑手势误判成 swiper 翻页）。
     改 flex-wrap 后：一段都跑不掉，也不需要滚动条/渐隐提示。 */
}
.seg-item {
  position: relative;
  /* 1 0 auto：可以长胖（占满所在行）、不缩小到内容以下（文字不裁）、基准按内容宽；
     不用 min-width:max(120rpx,...) 的原因同上——rem 会随字号翻倍。
     54px 是固定下限：COST 这类短词也保证 ≥44px 触控宽度，且 320dp 一行仍放得下 5 段。 */
  flex: 1 0 auto;
  min-width: 54px;
  min-height: 88rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6rpx;
  padding: 8rpx 10rpx 12rpx;
  box-sizing: border-box;
}
/* 英文小标题：字距改用 em（随字号同比放大），200% 字号下字母不再粘成一团；
   nowrap 保证 CHECK-IN 这类带连字符的词不被折成两行。 */
.seg-en {
  font: 500 max(19rpx, 11px)/1.3 var(--mono);
  letter-spacing: .08em;
  white-space: nowrap;
  /* rgba(.42) 在纸底上只有 2.53:1，10.4px 的英文几乎看不清。
     未选中态统一走 --faint（5.15:1），选中态仍是锈红，靠颜色而不是靠深浅区分 */
  color: var(--faint);
  transition: color .2s ease;
}
.seg-label {
  font: 600 max(25rpx, 11px)/1.3 var(--serif);
  letter-spacing: .04em;
  white-space: nowrap;
  color: var(--muted);
  transition: color .2s ease;
}
.seg-item.on .seg-en { color: var(--rust); }
.seg-item.on .seg-label { color: var(--ink); }
.seg-ink {
  position: absolute;
  left: 50%;
  bottom: 0;
  width: 0;
  height: 4rpx;
  border-radius: 4rpx;
  background: var(--rust);
  transform: translateX(-50%);
  transition: width .22s ease;
}
.seg-item.on .seg-ink { width: 44rpx; }

/* ===== 横滑容器：四段各自独立滚动 ===== */
.seg-swiper { flex: 1; min-height: 0; width: 100%; }
.seg-pane { overflow: hidden; }

.content {
  height: 100%;
  width: 100%;
  box-sizing: border-box;
  /* 页容器本身已在 tabBar 上沿结束；原来垫 140rpx 是给整屏 100vh 时的 tabBar 让位，
     现在只会随字号放大成一块死白（200% 时 153px，把各段滚动区压矮一截），改成 24rpx + 安全区。 */
  padding: 8rpx 32rpx calc(24rpx + env(safe-area-inset-bottom));
}
.card {
  position: relative;
  margin-bottom: 24rpx;
  padding: 32rpx;
  border-radius: var(--r-card);
}

/* 卡片分区头 */
.section-head-inner {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  margin-bottom: 24rpx;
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

/* 关系卡 */
.relation-stage { display: flex; flex-direction: column; gap: 6rpx; }
.stage-label { font: 700 var(--fs-hero)/1.1 var(--serif); color: var(--rust); }
.stage-hint { font: 400 var(--fs-body)/1.5 var(--sans); color: var(--muted); }
.relation-score { display: flex; align-items: baseline; gap: 12rpx; }
.relation-num { font: 700 var(--fs-hero)/1 var(--serif); color: var(--rust); }
.relation-unit { font: 500 var(--fs-micro)/1 var(--mono); letter-spacing: 2rpx; color: var(--muted); }
.bar {
  margin: 20rpx 0 24rpx;
  height: 18rpx;
  border-radius: var(--r-pill);
  background: var(--line);
  overflow: hidden;
  box-shadow: inset 0 2rpx 4rpx rgba(60, 45, 30, .08);
}
.bar-fill {
  height: 100%;
  border-radius: var(--r-pill);
  background: linear-gradient(90deg, #c46a45, var(--rust));
  box-shadow: 0 0 16rpx rgba(169, 80, 47, .4);
}
/* 三栏统计：小屏 / 200% 字号下标签不再被压成竖排。
   每栏有最小宽度（64px），实在不够就整栏折到下一行；标签允许自然折两行，
   字距收小、行高给足，note 取消 nowrap 避免顶到隔壁栏。 */
.relation-stats { display: flex; flex-wrap: wrap; row-gap: 20rpx; }
.stat { flex: 1 1 0; min-width: 64px; display: flex; flex-direction: column; gap: 8rpx; }
.stat + .stat { border-left: 2rpx solid var(--line); padding-left: 22rpx; }
.stat-num { font: 700 var(--fs-card)/1.15 var(--serif); color: var(--ink); }
.stat-label { font: 500 max(23rpx, 11px)/1.4 var(--mono); letter-spacing: .5rpx; color: var(--muted); overflow-wrap: anywhere; }
.stat-note { font: 400 max(21rpx, 11px)/1.4 var(--sans); color: var(--faint); opacity: .85; margin-top: 2rpx; white-space: normal; overflow-wrap: anywhere; }

/* 身份卡 */
.identity { display: flex; flex-direction: column; align-items: center; }
.avatar-block { position: relative; width: 220rpx; height: 220rpx; margin: 6rpx 0 32rpx; }
.avatar-ring {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  border: 6rpx solid var(--rust);
  box-shadow: 0 0 0 10rpx rgba(169, 80, 47, .12), inset 0 0 0 2rpx rgba(255, 255, 255, .6);
}
.avatar-core {
  position: absolute;
  inset: 18rpx;
  border-radius: 50%;
  background: radial-gradient(circle at 40% 30%, #fffaf0, #e9dcc4);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 110rpx;
  box-shadow: inset 0 4rpx 20rpx rgba(120, 96, 60, .12);
}
.avatar-photo { width: 100%; height: 100%; border-radius: 50%; }
/* 换完头像的确认动效：轻微「弹一下」，比 toast 更不打扰 */
.avatar-pop { animation: avatar-pop .46s cubic-bezier(.3, 1.35, .5, 1); }
@keyframes avatar-pop {
  0% { transform: scale(.9); }
  55% { transform: scale(1.05); }
  100% { transform: scale(1); }
}
.avatar-art-lg { width: 78%; height: 78%; }
/* 换头像入口：贴在圆环右下，抬高到 bottom:30rpx 避开底部的 NO.001 药丸
   （原来 bottom:2rpx，跟药丸在 y 上重叠 22rpx、x 上重叠 8rpx，看着像叠在一起） */
.avatar-edit {
  position: absolute;
  right: -6rpx; bottom: 30rpx;
  width: 60rpx; height: 60rpx; border-radius: 50%;
  display: flex; align-items: center; justify-content: center;
  background: var(--rust); color: var(--paper);
  font: 600 32rpx/1 var(--sans);
  box-shadow: 0 6rpx 16rpx rgba(120, 60, 34, .32), 0 0 0 4rpx var(--paper);
}
/* 图形 60rpx 不变，热区撑到 96rpx（48dp）满足 Material 下限，往外扩不占布局。
   原来 88rpx=44pt，无障碍实测「换个头像」仍报 30×31dp，抬到 48px 才达标。 */
.avatar-edit::after {
  content: '';
  position: absolute;
  left: 50%; top: 50%;
  width: 96rpx; height: 96rpx;
  transform: translate(-50%, -50%);
}
.avatar-no {
  position: absolute;
  bottom: -16rpx;
  left: 50%;
  transform: translateX(-50%);
  font-family: var(--mono);
  font-size: var(--fs-micro);
  font-weight: 700;
  letter-spacing: 3rpx;
  color: var(--paper);
  background: var(--rust);
  padding: 6rpx 22rpx;
  border-radius: var(--r-pill);
  white-space: nowrap;
  box-shadow: 0 8rpx 20rpx rgba(169, 80, 47, .3);
}
.name-row { width: 100%; display: flex; align-items: center; gap: 20rpx; }
.label { font-size: var(--fs-body); color: var(--muted); white-space: nowrap; }
.input {
  flex: 1;
  height: 88rpx;
  padding: 0 24rpx;
  font-family: var(--serif);
  font-size: var(--fs-sub);
  font-weight: 600;
  color: var(--ink);
  border-radius: var(--r-input);
  background: rgba(255, 255, 255, .66);
  border: 2rpx solid var(--line);
  box-shadow: inset 0 2rpx 0 rgba(255, 255, 255, .9);
}
/* 「它称呼你」：与「它的名字」同一套行内输入框，只多一条上分隔线 */
.address-row {
  margin-top: 24rpx;
  padding-top: 24rpx;
  border-top: 2rpx solid var(--line);
}
.address-tip { display: block; margin-top: 12rpx; font: 400 max(22rpx, 11px)/1.4 var(--serif); color: var(--muted); opacity: .8; }

/* 分享卡入口（账单段顶部） */
.cards-entry { margin: 0 0 18rpx; padding: 20rpx 24rpx; min-height: 46px; box-sizing: border-box; border-radius: 18rpx; display: flex; align-items: center; justify-content: space-between; gap: 12rpx; background: rgba(169, 80, 47, .06); border: 2rpx solid rgba(169, 80, 47, .22); }
.cards-entry-t { font: 600 max(24rpx, 11px)/1.4 var(--sans); color: var(--rust-deep); }
.cards-entry-arrow { font: 500 max(26rpx, 12px)/1 var(--sans); color: var(--rust-deep); }
.cards-entry:active { opacity: .78; }

/* 状态镜卡（B2） */
.mirror-card { padding: 22rpx 24rpx 20rpx; }
.mc-head { display: flex; align-items: center; justify-content: space-between; }
.mc-en { font: 600 max(20rpx, 11px)/1 var(--mono); letter-spacing: 3rpx; color: var(--rust); }
.mc-link { font: 500 max(23rpx, 11px)/1.2 var(--sans); color: var(--rust-deep); }
.mc-parts { display: flex; flex-wrap: wrap; gap: 12rpx; margin-top: 16rpx; }
.mc-part { display: inline-flex; align-items: baseline; gap: 8rpx; padding: 8rpx 18rpx; border-radius: var(--r-pill); background: rgba(255, 255, 255, .66); border: 2rpx solid var(--line); }
.mc-k { font: 400 max(21rpx, 11px)/1.2 var(--sans); color: var(--muted); }
.mc-v { font: 600 max(25rpx, 12px)/1.2 var(--sans); color: var(--ink); }
.mc-why { display: block; margin-top: 14rpx; font: 400 max(23rpx, 11px)/1.5 var(--sans); color: var(--muted); }
.mirror-card:active { opacity: .8; }

/* 它记得的事 */
.mem-filters { display: flex; flex-wrap: wrap; gap: 12rpx; margin: 6rpx 0 12rpx; }
.mem-chip { min-height: 56rpx; box-sizing: border-box; padding: 0 22rpx; border-radius: var(--r-pill); display: inline-flex; align-items: center; background: rgba(33, 30, 26, .04); border: 2rpx solid var(--line); }
.mem-chip text { font: 500 var(--fs-micro)/1 var(--sans); color: var(--muted); }
.mem-chip.on { background: var(--rust-soft); border-color: rgba(169, 80, 47, .38); }
.mem-chip.on text { color: var(--rust-deep); font-weight: 600; }
.mem-list, .rem-list { display: flex; flex-direction: column; }
.mem-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4rpx; }
.mem-meta { font: 400 max(21rpx, 11px)/1.45 var(--sans); color: var(--muted); word-break: break-all; }
.mem-row.wrong .mem-text { color: var(--muted); text-decoration: line-through; }
.mem-row.wrong .mem-dot { color: var(--muted); }
.mem-menu-title { word-break: break-word; }
.mem-row {
  display: flex;
  align-items: center;
  gap: 16rpx;
  min-height: var(--tap-secondary);
  padding: 12rpx 0;
  border-bottom: 2rpx solid var(--line);
}
.mem-row:last-child { border-bottom: none; }
.mem-dot { flex: none; font-size: var(--fs-micro); line-height: 1; color: var(--rust); }
.mem-text {
  min-width: 0;
  font: 500 var(--fs-body)/1.5 var(--serif);
  letter-spacing: 1rpx;
  color: var(--ink);
  word-break: break-word;
}
.kind {
  flex: none;
  padding: 8rpx 14rpx;
  border-radius: var(--r-pill);
  font: 600 var(--fs-micro)/1 var(--mono);
  letter-spacing: 2rpx;
  color: var(--rust-deep);
  background: var(--rust-soft);
  border: 2rpx solid rgba(169, 80, 47, .2);
}
.kind.promise { background: rgba(169, 80, 47, .18); border-color: rgba(169, 80, 47, .42); }
.mem-del {
  position: relative;
  flex: none;
  width: 52rpx;
  height: 52rpx;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  font: 500 var(--fs-caption)/1 var(--sans);
  /* 删除键要「安静」但不能「看不见」：.26 只有 1.71:1，提到 .5 约 3.2:1 */
  color: rgba(33, 30, 26, .50);
}
.mem-del:active { color: var(--rust); background: rgba(169, 80, 47, .1); }
/* 视觉上小，手指热区仍按 88rpx 给足，避免误触旁边的文字 */
.mem-del::after { content: ''; position: absolute; inset: -18rpx; border-radius: 50%; }
.mem-empty, .rem-empty, .done-empty {
  font: italic var(--fs-caption)/1.6 var(--serif);
  color: var(--muted);
  padding: 24rpx 0;
}
.rem-empty { display: flex; flex-direction: column; gap: 20rpx; align-items: flex-start; }
/* 记忆空态同样是「一句话 + 一个按钮」：不加 flex 的话 text 和 inline-flex 的按钮
   会挤在同一行，文字被按钮压住（实测截图就是这样） */
.mem-empty { display: flex; flex-direction: column; gap: 20rpx; align-items: flex-start; }
/* 记忆引导：三个元素一组，顶部一条细线把它和「去对话」按钮分开 */
.mem-howto {
  align-self: stretch;
  margin-top: 8rpx;
  padding-top: 26rpx;
  border-top: 2rpx solid var(--line);
  display: flex;
  flex-direction: column;
  gap: 14rpx;
}
.mem-howto-t {
  font: 600 max(20rpx,11px)/1 var(--mono);
  letter-spacing: 3rpx;
  color: var(--rust);
}
.mem-eg {
  display: flex;
  align-items: flex-start;
  gap: 10rpx;
  padding: 18rpx 20rpx;
  border-radius: var(--r-input);
  background: rgba(255, 255, 255, .62);
  border: 2rpx solid var(--line);
}
.mem-eg:active { opacity: .72; }
.mem-eg-mark { flex: none; color: var(--rust); font: 700 var(--fs-caption)/1.55 var(--sans); }
.mem-eg-t { flex: 1; font: 400 max(26rpx,11px)/1.55 var(--sans); color: var(--ink); }
.mem-howto-warn { font: 400 max(24rpx,11px)/1.6 var(--sans); color: var(--faint); }

/* ---------- 账单 ---------- */
/* 标题行右侧两个动作：搜索图标 + 记一笔 */
.cost-acts { display: flex; align-items: center; gap: 12rpx; }
/* 搜索图标：热区 44px，视觉只是个 34rpx 的符号 */
.cost-ico {
  width: 44px; height: 44px; margin: -8px -4px;
  display: flex; align-items: center; justify-content: center;
  font: 600 34rpx/1 var(--sans); color: var(--rust);
  border-radius: 50%;
}
.cost-ico.on { background: var(--rust-soft); }
.cost-ico:active { opacity: .6; }
.cost-add {
  /* px 不随屏宽缩放：388dp 机器上 28rpx 只有 43dp，刚好掉到下限以下 */
  min-height: 44px;
  display: flex; align-items: center;
  padding: 0 24rpx;
  border-radius: var(--r-pill);
  background: var(--rust-soft);
  border: 2rpx solid rgba(169, 80, 47, .34);
  font: 600 max(24rpx,11px)/1 var(--sans);
  color: var(--rust-deep);
}
.cost-add:active { opacity: .7; }

/* 账单范围切换（多猫）：全家 / 猫A / 猫B；200% 字号可换行不截断 */
.bill-scope { display: flex; flex-wrap: wrap; gap: 10rpx; margin: 14rpx 0 0; }
.bs-chip {
  min-height: 44px; padding: 0 24rpx; display: inline-flex; align-items: center;
  border-radius: var(--r-pill); border: 2rpx solid var(--line); background: rgba(255, 255, 255, .6);
  font: 500 max(24rpx,11px)/1.2 var(--sans); color: var(--muted); box-sizing: border-box;
}
.bs-chip.on { border-color: rgba(169, 80, 47, .55); background: var(--rust-soft); color: var(--rust-deep); font-weight: 600; }
.bs-chip.cur::after { content: ''; width: 10rpx; height: 10rpx; border-radius: 50%; background: var(--rust); margin-left: 10rpx; flex: none; }
/* 全家视图：每只猫本月小计行 */
.bill-cats { margin: 2rpx 0 14rpx; border-top: 2rpx solid var(--line); }
.bill-cat-row { min-height: 48px; display: flex; align-items: center; gap: 12rpx; border-bottom: 2rpx solid var(--line); }
.bill-cat-row:last-child { border-bottom: none; }
.bill-cat-row:active { opacity: .68; }
.bill-cat-name { font: 500 max(26rpx,12px)/1.2 var(--sans); color: var(--ink); }
.bill-cat-row.cur .bill-cat-name { font-weight: 700; }
.bill-cat-amt { margin-left: auto; font: 600 max(26rpx,12px)/1.2 var(--mono); color: var(--rust-deep); }
.bill-cat-empty { margin-left: auto; font: 400 max(22rpx,11px)/1.2 var(--sans); color: var(--faint); }
.bill-cat-arrow { font: 500 max(26rpx,12px)/1 var(--sans); color: var(--faint); flex: none; }

.cost-total { display: flex; align-items: flex-end; gap: 16rpx; margin: 24rpx 0 16rpx; }
.cost-total-main { display: flex; flex-direction: column; gap: 6rpx; min-width: 0; }
.cost-scope-sub { font: 500 max(20rpx,11px)/1 var(--mono); letter-spacing: 1rpx; color: var(--faint); }
.cost-num-empty { font: 600 max(30rpx,13px)/1.2 var(--sans); color: var(--faint); padding-bottom: 8rpx; }
.cost-num { font: 700 72rpx/1 var(--mono); letter-spacing: 1rpx; color: var(--ink); }
.cost-total-side { display: flex; flex-direction: column; gap: 4rpx; padding-bottom: 8rpx; }
.cost-cap { font: 500 max(20rpx,11px)/1 var(--mono); letter-spacing: 2rpx; color: var(--faint); }
/* 月份切换器：箭头热区 44px。原来 44rpx(24dp)，
   411dp 屏上连年轻人都要点两次，主要用户是中老年猫主人。
   用 px 而非 rpx：rpx 随屏宽缩，388dp 机器上 88rpx 只有 46dp，窄屏更危险。
   用负 margin 把热区撑出去，视觉尺寸不变。 */
.cost-month { display: flex; align-items: center; }
.cost-mn-arrow {
  width: 44px; height: 44px;
  margin: -14px -6px;
  display: flex; align-items: center; justify-content: center;
  font: 600 34rpx/1 var(--sans);
  color: var(--rust);
}
.cost-mn-arrow:active { opacity: .6; }
.cost-mn-arrow.off { color: var(--line); }
.cost-mn-label {
  min-width: 150rpx; text-align: center;
  font: 600 max(22rpx,11px)/1 var(--mono);
  letter-spacing: 1rpx;
  color: var(--faint);
}
.cost-diff { font: 500 max(22rpx,11px)/1 var(--sans); color: var(--rust); }
.cost-diff.up { color: #b04a2a; }

/* 预算整块是点击目标，撑到 44px —— 原「设个预算」只有 12dp 高。
   用 px 不用 rpx：rpx 会随屏宽缩放，388dp 的机器上 80rpx 只有 41dp，又掉回下限以下。 */
.cost-budget {
  min-height: 44px;
  display: flex; flex-direction: column; justify-content: center;
  margin: 0 0 6rpx;
  border-radius: var(--r-input);
}
.cost-budget:active { background: rgba(169, 80, 47, .05); }
.cost-bar {
  height: 10rpx; border-radius: var(--r-pill);
  background: rgba(33, 30, 26, .08); overflow: hidden;
  margin-bottom: 10rpx;
}
.cost-bar-fill { height: 100%; border-radius: var(--r-pill); background: var(--rust); transition: width .3s ease; }
.cost-bar-fill.warn { background: #c98a4b; }
.cost-bar-fill.over { background: #b04a2a; }
.cost-budget-row { display: flex; align-items: center; justify-content: space-between; }
.cost-brow { margin-bottom: 12rpx; }
.cost-brow:last-child { margin-bottom: 0; }
.cost-budget-family { justify-content: flex-start; gap: 0; }
.cost-budget-t { font: 500 max(22rpx,11px)/1 var(--mono); color: var(--faint); }
.cost-budget-set { font: 600 max(22rpx,11px)/1 var(--sans); color: var(--rust); }

/* 分类构成：放在日历下方，与预算区拉开距离 —— 否则那条 10dp 满宽色条
   紧挨「设个预算」，会被读成预算进度条（我第一版自己就看错了）。 */
.cost-cats { margin-top: 14rpx; }
.cost-cats-t {
  display: block;
  font: 600 max(20rpx,11px)/1 var(--mono);
  letter-spacing: 2rpx; color: var(--faint);
  margin-bottom: 8rpx;
}
.cost-stack {
  display: flex; height: 10rpx;
  border-radius: var(--r-pill); overflow: hidden;
  background: rgba(33, 30, 26, .06);
}
.cost-seg { height: 100%; }
/* 图例是筛选入口，行高 68rpx(≈37dp) —— 原 16dp 几乎点不到 */
/* 图例是筛选入口。行高 44px 对齐最小触控目标；
   chip 类控件的通行规格是 32dp，这里给到 44 是为了中老年用户点得准。 */
.cost-legend { display: flex; flex-wrap: wrap; gap: 6rpx; margin-top: 10rpx; }
.cost-leg {
  display: flex; align-items: center; gap: 8rpx;
  padding: 0 12rpx; min-height: 44px;
  border-radius: var(--r-input);
  border: 2rpx solid transparent;
}
/* 选中态：只靠淡锈底在淡色卡片上看不出来，必须加描边 */
.cost-leg.on { background: var(--rust-soft); border-color: var(--rust); }
.cost-leg.on .cost-leg-t { color: var(--rust-deep); font-weight: 600; }
.cost-leg:active { opacity: .7; }
.cost-dot { width: 20rpx; height: 20rpx; border-radius: 50%; flex: none; }
.cost-leg-t { font: 400 max(22rpx,11px)/1 var(--sans); color: var(--muted); }



/* 搜索框：一行，玻璃感，和纸条风格一致 */
.cost-search {
  display: flex; align-items: center; gap: 10rpx;
  margin: 16rpx 0 8rpx;
  padding: 0 18rpx;
  height: 76rpx;
  border-radius: var(--r-input);
  background: rgba(255, 255, 255, .62);
  border: 2rpx solid var(--line);
}
.cost-search-i { font-size: 26rpx; opacity: .5; }
.cost-search-in { flex: 1; font: 400 max(26rpx,11px)/1 var(--sans); color: var(--ink); }
.cost-search-x {
  width: 88rpx; height: 88rpx; flex: none;
  display: flex; align-items: center; justify-content: center;
  font: 400 28rpx/1 var(--sans); color: var(--faint);
}

/* 筛选提示条：在列表上方，说明"现在只看这一类" */
.cost-filter {
  display: flex; align-items: center; justify-content: space-between;
  margin: 4rpx 0 8rpx;
  padding: 12rpx 20rpx;
  border-radius: var(--r-input);
  background: var(--rust-soft);
}
.cost-filter-t { font: 600 max(22rpx,11px)/1 var(--sans); color: var(--rust-deep); }
.cost-filter-x {
  width: 88rpx; height: 88rpx; flex: none;
  display: flex; align-items: center; justify-content: center;
  font: 400 30rpx/1 var(--sans); color: var(--rust-deep);
}

/* 6 个分类用锈红系的明度阶，不引入新色相，保持纸感统一 */
.t-food { background: #a9502f; }
.t-medical { background: #c1673f; }
.t-supply { background: #d08a5c; }
.t-vaccine { background: #b0761f; }
.t-grooming { background: #8a4022; }
.t-other { background: #b9a894; }

/* 空态提示现在在日历下方，不该再占 40rpx 上下留白 */
.cost-empty { padding: 22rpx 0 4rpx; display: flex; flex-direction: column; align-items: flex-start; gap: 16rpx; }
.cost-empty text { font: 400 max(26rpx,11px)/1.5 var(--sans); color: var(--faint); }
.cost-empty-btn {
  /* 原来是 16rpx 上下内边距 → 33dp 高，低于 44dp 下限 */
  min-height: 44px;
  display: inline-flex; align-items: center; justify-content: center;
  padding: 0 32rpx;
  box-sizing: border-box;
  border-radius: var(--r-pill);
  background: var(--rust-soft);
  border: 2rpx solid rgba(169, 80, 47, .34);
  font: 600 max(26rpx,11px)/1 var(--sans);
  color: var(--rust-deep);
}
.cost-empty-btn:active { opacity: .7; }

.cost-group { margin-top: 20rpx; }
/* 日期行：左边日期，右边当天小计 —— 用户看一天的开销不想自己加 */
.cost-date-row {
  display: flex; align-items: baseline; justify-content: space-between;
  margin-bottom: 8rpx;
}
.cost-date {
  display: block; font: 600 max(20rpx,11px)/1 var(--mono);
  letter-spacing: 2rpx; color: var(--faint);
}
.cost-day-sum { font: 500 max(20rpx,11px)/1 var(--mono); color: var(--faint); }
.cost-row {
  display: flex; align-items: center; gap: 14rpx;
  min-height: var(--tap-secondary);
  border-bottom: 2rpx solid var(--line);
}
.cost-row:last-child { border-bottom: none; }
.cost-row:active { opacity: .65; }
.cost-row-cat { font: 500 max(26rpx,11px)/1 var(--sans); color: var(--ink); flex: none; }
.cost-row-note{
  flex: 1; font: 400 max(24rpx,11px)/1.4 var(--sans); color: var(--faint);
    white-space: normal; overflow-wrap: anywhere;
}
.cost-row-amt { font: 600 max(28rpx,12px)/1 var(--mono); color: var(--rust-deep); flex: none; }

/* 累计总额：卡片底部一条，弱化处理，不和月总额抢主视觉 */
.cost-foot {
  display: flex; align-items: baseline; justify-content: space-between;
  margin-top: 26rpx; padding-top: 20rpx;
  border-top: 2rpx solid var(--line);
}
.cost-foot-l { display: flex; align-items: baseline; gap: 4rpx; }
.cost-foot-t { font: 400 max(22rpx,11px)/1 var(--sans); color: var(--faint); }
.cost-foot-hint { font: 400 max(20rpx,11px)/1 var(--sans); color: var(--faint); opacity: .8; }
.cost-foot-n { font: 600 max(26rpx,11px)/1 var(--mono); color: var(--muted); }

/* ---------- 账单日历 ----------
 * 7 列网格。格子高度写死 92rpx —— 不用 aspect-ratio：
 * uni 的 view 在小程序端对 aspect-ratio 支持不一致，写死更稳。 */
/* 头像菜单：和导出去向 / 补记时间同一套面板语言（米纸底、单卡、48dp 热区） */
.av-mask {
  position: fixed; inset: 0; z-index: 1400;
  background: rgba(28, 24, 20, .42);
  display: flex; align-items: flex-end; justify-content: center;
}
.av-card {
  width: 100%; background: var(--paper);
  border-radius: 32rpx 32rpx 0 0;
  padding: 28rpx 32rpx calc(24rpx + env(safe-area-inset-bottom));
}
.av-title { display: block; padding: 4rpx 0 14rpx; font: 600 30rpx/1.3 var(--serif); color: var(--ink); }
.av-opt {
  display: flex; align-items: center; min-height: 46.5px;
  border-top: 2rpx solid var(--line);
  font: 400 max(26rpx, 12px)/1 var(--sans); color: var(--ink);
}
.av-opt:active { background: rgba(169, 80, 47, .06); }
.av-cancel { justify-content: center; border-top: 0; margin-top: 6rpx; color: var(--muted); }

.cost-cal { margin-top: 14rpx; }
.cost-cal-head {
  display: grid; grid-template-columns: repeat(7, 1fr);
  gap: 6rpx; margin-bottom: 8rpx;
}
.cost-cal-wd {
  text-align: center;
  /* 10px 的「一二三四五六日」在 411dp 屏上偏小，提到 11px */
  font: 500 max(22rpx,11px)/1 var(--mono);
  color: var(--faint);
}
.cost-cal-grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 6rpx; }
/* 44px 而不是 80rpx：80rpx 在 411dp 屏上只有 43.8dp，差一点点就是不达标，
   而这种"差 0.2"的量测值最容易在评审里被判死。用 px 一步到位。 */
.cost-cal-cell {
  height: 44px;
  display: flex; flex-direction: column;
  align-items: center; justify-content: center;
  gap: 2rpx;
  border-radius: var(--r-input);
  background: rgba(255, 255, 255, .42);
  position: relative;
}
.cost-cal-cell.pad { background: transparent; }
/* 有支出的日子：淡锈底 + 金额 */
.cost-cal-cell.has { background: var(--rust-soft); }
/* 今天：数字加粗 + 底部短横线。
   原来用 2rpx 实线描边，和「有支出」的淡底是两套编码但看起来都像"被选中"，
   10 号（今天无支出）会让人以为选中了它。改用横线，语义不撞。 */
.cost-cal-cell.today::after {
  content: ''; position: absolute; left: 50%; bottom: 5rpx;
  width: 20rpx; height: 4rpx; margin-left: -10rpx;
  border-radius: 2rpx; background: var(--rust);
}
.cost-cal-cell:active { opacity: .65; }
.cost-cal-cell.flash { background: var(--rust-soft); animation: costFlash 1.1s ease-in-out 2; }
@keyframes costFlash { 0%,100% { background: transparent; } 50% { background: var(--rust-soft); } }
.cost-cal-day { font: 500 max(22rpx,11px)/1 var(--mono); color: var(--ink); }
.cost-cal-cell.has .cost-cal-day { color: var(--rust-deep); font-weight: 600; }
.cost-cal-cell.today .cost-cal-day { font-weight: 700; }
.cost-cal-amt{
  font: 600 max(20rpx,11px)/1 var(--mono);
  color: var(--rust-deep);
  max-width: 100%;
    white-space: normal; overflow-wrap: anywhere;
}

/* ---------- 当天明细弹层 ---------- */
.day-mask {
  position: fixed; inset: 0; z-index: 1200;
  display: flex; align-items: flex-end;
  background: rgba(33, 30, 26, .42);
}
.day-sheet {
  position: relative;
  width: 100%; box-sizing: border-box;
  max-height: 76%;
  min-height: 30vh;
  padding: 20rpx 36rpx calc(32rpx + env(safe-area-inset-bottom));
  border-radius: 32rpx 32rpx 0 0;
  background: var(--paper);
  display: flex; flex-direction: column;
  animation: day-up .26s ease backwards;
}
@keyframes day-up { from { transform: translateY(100%); } to { transform: translateY(0); } }
/* 关闭按钮：与记账弹层同位置同尺寸（右上，热区 76rpx≈42dp） */
.day-x {
  position: absolute; top: 12rpx; right: 16rpx;
  width: 76rpx; height: 76rpx;
  display: flex; align-items: center; justify-content: center;
  font: 400 40rpx/1 var(--sans); color: var(--muted);
}
.day-x:active { opacity: .55; }
/* 拖拽把手区 + 跟手动画 */
.day-drag { display: block; }
.day-sheet { transition: transform .22s cubic-bezier(.22, 1, .36, 1); }
.day-sheet.dragging { transition: none; }
/* 「这天再记一笔」：次要按钮，不抢明细本身的注意力 */
.day-add {
  min-height: 44px;
  display: flex; align-items: center; justify-content: center;
  margin-top: 14rpx;
  border-radius: var(--r-pill);
  border: 2rpx solid rgba(169, 80, 47, .34);
  background: rgba(169, 80, 47, .07);
  font: 600 max(24rpx,11px)/1 var(--sans);
  color: var(--rust-deep);
}
.day-add:active { opacity: .72; }
.day-en { display: block; font: 600 max(20rpx,11px)/1 var(--mono); letter-spacing: 4rpx; color: var(--rust); }
.day-title { display: block; font: 700 var(--fs-card)/1.2 var(--mono); color: var(--ink); margin-top: 8rpx; }
.day-sum { display: block; font: 500 max(24rpx,11px)/1 var(--sans); color: var(--faint); margin: 8rpx 0 18rpx; }
.day-list { flex: 1; min-height: 0; }
.day-row {
  display: flex; align-items: center; gap: 14rpx;
  min-height: var(--tap-secondary);
  border-bottom: 2rpx solid var(--line);
}
.day-row:active { opacity: .65; }
.day-cat { font: 500 max(26rpx,11px)/1 var(--sans); color: var(--ink); flex: none; }
.day-pet { flex: none; padding: 2rpx 10rpx; border-radius: 6rpx; background: var(--rust-soft); color: var(--rust-deep); font: 600 max(20rpx,11px)/1.2 var(--sans); }
.day-note{
  flex: 1; font: 400 max(24rpx,11px)/1.4 var(--sans); color: var(--faint);
    white-space: normal; overflow-wrap: anywhere;
}
.day-amt { font: 600 max(28rpx,12px)/1 var(--mono); color: var(--rust-deep); flex: none; }
.day-tip {
  display: block; margin-top: 14rpx;
  /* 原来是 --faint 灰，看起来像 disabled 说明文字，用户不会想到能点 */
  font: 500 max(22rpx,11px)/1.4 var(--sans); color: var(--rust);
  text-align: center;
}

/* 删除撤销横条：贴底、避开 tabBar，4 秒后由 JS 收起 */
.undo-bar {
  position: fixed;
  left: 50%;
  transform: translateX(-50%);
  bottom: calc(120rpx + env(safe-area-inset-bottom));
  z-index: 2500;
  display: flex; align-items: center; gap: 24rpx;
  padding: 20rpx 32rpx;
  border-radius: var(--r-pill);
  background: rgba(33, 30, 26, .92);
  box-shadow: 0 12rpx 32rpx rgba(0, 0, 0, .28);
}
.undo-bar-t { font: 500 max(24rpx,11px)/1 var(--sans); color: rgba(243, 238, 228, .82); }
.undo-bar-btn { font: 600 max(24rpx,11px)/1 var(--sans); color: #f0b47a; }
.undo-bar-btn:active { opacity: .7; }
.rem-empty-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: var(--tap-secondary);
  padding: 0 26rpx;
  border-radius: var(--r-pill);
  font: 600 var(--fs-caption)/1 var(--mono);
  font-style: normal;
  letter-spacing: 2rpx;
  color: var(--rust);
  background: var(--rust-soft);
  border: 2rpx solid rgba(169, 80, 47, .2);
}
.rem-empty-btn:active { transform: scale(.96); }
.mem-cta {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: var(--tap-primary);
  margin-top: 16rpx;
  padding: 0 28rpx;
  border-radius: var(--r-pill);
  font: 600 var(--fs-caption)/1 var(--mono);
  letter-spacing: 2rpx;
  color: var(--paper);
  background: var(--rust);
}
.mem-cta:active { transform: scale(.96); }
.card-foot {
  margin-top: 20rpx;
  padding-top: 18rpx;
  border-top: 2rpx solid var(--line);
  font: 500 var(--fs-micro)/1 var(--mono);
  letter-spacing: 2rpx;
  color: var(--muted);
  text-align: center;
}

/* 它盯着的日子：操作按钮热区 ≥88rpx */
.rem-head-right { display: flex; align-items: center; gap: 16rpx; }
.rem-add {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 56rpx;
  height: 56rpx;
  border-radius: 50%;
  font: 600 max(30rpx, 12px)/1 var(--sans);
  color: var(--paper);
  background: var(--rust);
  box-shadow: 0 4rpx 12rpx rgba(169, 80, 47, .28);
}
.rem-add:active { transform: scale(.92); }
/* 待办列表：高度锁定，手指上下滑看更多；卡片本身不再随数量变长 */
.rem-scroll {
  max-height: 500rpx;            /* 约 4 行半，露出半行暗示下面还有 */
  overflow-y: auto;
  overscroll-behavior: contain;  /* 滑到边界不带动外层页面滚动，避免手势打架 */
  -webkit-overflow-scrolling: touch;
  scrollbar-width: none;
}
.rem-scroll::-webkit-scrollbar { display: none; }
/* 有更多时结尾渐隐，视觉上说明"还能往下滑" */
.rem-scroll.has-more {
  -webkit-mask-image: linear-gradient(180deg, #000 0, #000 calc(100% - 48rpx), rgba(0, 0, 0, .15) 100%);
  mask-image: linear-gradient(180deg, #000 0, #000 calc(100% - 48rpx), rgba(0, 0, 0, .15) 100%);
}

/* 单行：图标 + 标题(带标签) + 时间 + 一个圆勾；点整行进编辑抽屉 */
.rem-row {
  display: flex;
  align-items: center;
  gap: 14rpx;
  min-height: 104rpx;
  padding: 12rpx 0;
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
.rem-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4rpx; }
.rem-title-row { display: flex; align-items: center; gap: 8rpx; }
.rem-star { flex: none; font-size: var(--fs-micro); color: var(--rust); line-height: 1; }
.rem-title{
  flex: 1; min-width: 0;
  font: 600 var(--fs-body)/1.3 var(--serif);
  color: var(--ink);
  white-space: normal; overflow-wrap: anywhere;  
}
.rem-meta { display: flex; flex-wrap: nowrap; gap: 8rpx; overflow: hidden; }
.rem-tag {
  font: 500 max(20rpx, 11px)/1 var(--mono);
  letter-spacing: 1rpx;
  color: var(--rust);
  padding: 4rpx 10rpx;
  border-radius: var(--r-pill);
  background: rgba(255, 255, 255, .55);
  border: 1rpx solid rgba(169, 80, 47, .18);
  white-space: nowrap;
}
.rem-time { flex: none; font: 500 var(--fs-micro)/1 var(--mono); letter-spacing: 1rpx; color: var(--rust); white-space: nowrap; }
/* 单行里唯一的动作：完成。改/删都进抽屉，行内不再堆三个按钮 */
.rem-check {
  flex: none;
  width: 64rpx;
  height: 64rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  font: 600 var(--fs-caption)/1 var(--sans);
  color: rgba(169, 80, 47, .5);
  background: rgba(255, 255, 255, .5);
  border: 2rpx solid rgba(169, 80, 47, .2);
}
.rem-check:active { color: var(--paper); background: var(--rust); transform: scale(.94); }
.rem-acts { display: flex; justify-content: flex-end; gap: 16rpx; }
.act {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: var(--tap-secondary);
  min-height: var(--tap-secondary);
  padding: 0 16rpx;
  border-radius: 14rpx;
  font: 600 var(--fs-caption)/1 var(--mono);
  color: var(--rust);
  background: var(--rust-soft);
  border: 2rpx solid rgba(169, 80, 47, .18);
}
.act.del { color: var(--muted); background: rgba(33, 30, 26, .05); border-color: var(--line); }
.act:active { transform: scale(.94); }

/* 还能继续上滑时的一行细提示：左对齐贴列表下方，读起来像辅助说明而非列表项 */
.rem-hint {
  margin-top: 12rpx;
  padding-left: 4rpx;
  font: 500 max(20rpx, 11px)/1.4 var(--mono);
  letter-spacing: 1rpx;
  color: rgba(33, 30, 26, .38);
}
.done-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: var(--tap-secondary);
  margin-top: 12rpx;
  padding: 16rpx 0 4rpx;
  border-top: 2rpx solid var(--line);
}
.done-label { font: 600 var(--fs-micro)/1 var(--mono); letter-spacing: 2rpx; color: var(--muted); }
.done-list { padding-top: 8rpx; }
.done-row .rem-icon { font-size: var(--fs-caption); }
.done-row .rem-title, .done-row .rem-time { color: var(--muted); text-decoration: line-through; }

/* 宝贝档案：偏好胶囊 + 学习结果 */
/* 基本信息摘要行：折起来后靠这一行告诉用户"档案还在、当前值是什么" */
.basic-sum {
  display: flex; align-items: center; justify-content: space-between; gap: 16rpx;
  margin-top: 18rpx; padding: 18rpx 20rpx; min-height: 46px;
  border-radius: var(--r-card-in); background: rgba(140,74,52,.06);
}
.basic-sum-t{
  flex: 1; min-width: 0; font: 500 max(23rpx, 11px)/1.4 var(--sans); color: var(--ink);
  white-space: normal; overflow-wrap: anywhere;  
}
.basic-sum-go { flex: none; font: 500 max(21rpx, 11px)/1.3 var(--sans); color: var(--rust-deep); }
.pref-wrap { animation: prefIn .18s ease-out; }
@keyframes prefIn { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: none; } }

/* 体检卡的「依据」开关：一行字，不抢"下次体检"的位置 */
.ck-more {
  display: flex; align-items: center; justify-content: space-between;
  min-height: 44px; margin-top: 8rpx;
  font: 500 max(21rpx, 11px)/1.3 var(--sans); color: var(--rust-deep);
}
.ck-more-t { flex: 1; }
.ck-more-go { flex: none; margin-left: 8rpx; }
.ck-more-body { animation: prefIn .18s ease-out; }

.pref-row { display: flex; align-items: flex-start; gap: 16rpx; margin-top: 22rpx; }
.pref-key { flex: none; width: 84rpx; font: 600 var(--fs-caption)/1.6 var(--sans); color: var(--muted); }
.pref-opts { flex: 1; display: flex; flex-wrap: wrap; gap: 10rpx; }
.pref-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: var(--tap-secondary);
  /* 88rpx 下限：两字的「公 / 母」只有 30.8px 宽，手指按不准；统一到 45.8px 后
     同一行的胶囊宽度也齐了，比原来长短不一更好看 */
  min-width: 88rpx;
  padding: 0 16rpx;
  border-radius: var(--r-pill);
  font: 600 var(--fs-micro)/1 var(--mono);
  letter-spacing: 1rpx;
  color: var(--muted);
  background: rgba(255, 255, 255, .6);
  border: 2rpx solid var(--line);
}
.pref-pill:active { transform: scale(.95); }
/* 年龄推算说明：小字、压低对比，是补充信息不是主内容 */
.age-note {
  display: block;
  margin: -4rpx 0 12rpx;
  font: 400 max(22rpx, 11px)/1.4 var(--sans);
  color: var(--faint);
}

/* ===== 年龄弹层 ===== */
/* 键盘弹起时视口会缩（windowSoftInputMode=adjustResize），
   限制高度并允许内部滚动，保证日期格始终能滚进可见区 */
.age-sheet {
  min-height: 0;
  max-height: calc(100vh - 120rpx);
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
}
.age-top { display: flex; align-items: center; gap: 20rpx; padding: 8rpx 0 4rpx; }
.age-back {
  min-height: 46px; min-width: 48px; display: inline-flex; align-items: center;
  padding: 0 16rpx 0 0; font: 500 max(24rpx, 11px)/1 var(--sans); color: var(--rust);
}
.age-step-t { font: 600 max(26rpx, 12px)/1.2 var(--serif); color: var(--ink); }

/* 步骤切换：横向滑入 + 淡入，给"进下一步"方向感 */
.age-stage { position: relative; overflow: hidden; }
.age-page { animation: age-in .24s cubic-bezier(.22, 1, .36, 1) both; }
@keyframes age-in { from { opacity: 0; transform: translateX(24rpx); } to { opacity: 1; transform: translateX(0); } }
@keyframes age-back-in { from { opacity: 0; transform: translateX(-24rpx); } to { opacity: 1; transform: translateX(0); } }

/* 三路入口：整行可点，热区 52px */
.age-choice {
  display: flex; align-items: center; gap: 20rpx;
  min-height: 52px; box-sizing: border-box;
  margin-top: 14rpx; padding: 10rpx 20rpx;
  border-radius: var(--r-card-in);
  border: 2rpx solid var(--line);
  background: rgba(255, 255, 255, .6);
  transition: transform .16s ease, background .16s ease;
}
.age-choice:active { transform: scale(.985); background: var(--rust-soft); }
.ac-ico {
  flex: none; width: 56rpx; height: 56rpx; border-radius: 50%;
  display: flex; align-items: center; justify-content: center;
  font: 600 32rpx/1 var(--serif); color: var(--rust);
  background: rgba(169, 80, 47, .1);
}
.ac-body { flex: 1; display: flex; flex-direction: column; gap: 6rpx; }
.ac-t { font: 600 max(26rpx, 12px)/1.2 var(--sans); color: var(--ink); }
.ac-s { font: 400 max(22rpx, 11px)/1.3 var(--sans); color: var(--faint); }
.ac-go { font: 600 36rpx/1 var(--sans); color: var(--caret); }
.age-clear {
  display: block; min-height: 44px; line-height: 44px;
  margin-top: 18rpx; text-align: center;
  font: 500 max(24rpx, 11px)/1 var(--sans); color: var(--muted);
  text-decoration: underline;
}

/* 分格生日：三格 + 分隔，聚焦时高亮 */
.date-boxes { display: flex; align-items: center; gap: 12rpx; margin: 30rpx 0 16rpx; }
.date-box {
  flex: 1; min-width: 0; min-height: 52px;
  border-radius: var(--r-card-in);
  border: 2rpx solid var(--line);
  background: rgba(255, 255, 255, .7);
  text-align: center;
  /* 用 serif 不用 mono：占位符是中文「日/月/年」，
     mono 字体把「日」渲染得像「申」，用户会以为填错了框 */
  font: 600 max(34rpx, 16px)/1 var(--serif);
  color: var(--ink);
  transition: border-color .18s ease, box-shadow .18s ease, transform .18s ease;
}
.date-box.wide { flex: 1.6; }
.date-box:focus {
  border-color: var(--rust);
  box-shadow: 0 0 0 4rpx rgba(169, 80, 47, .16);
  transform: translateY(-2rpx);
}
.date-sep { font: 500 32rpx/1 var(--mono); color: var(--line); }
.age-live, .age-error {
  display: block; min-height: 44rpx;
  font: 500 max(24rpx, 11px)/1.5 var(--sans); color: var(--rust-deep);
}
.age-error { color: #a33; }

/* 估算：岁 + 月 */
.est-boxes { display: flex; align-items: center; gap: 14rpx; margin: 30rpx 0 24rpx; }
.est-box {
  width: 140rpx; min-height: 52px;
  border-radius: var(--r-card-in);
  border: 2rpx solid var(--line);
  background: rgba(255, 255, 255, .7);
  text-align: center;
  font: 600 max(34rpx, 16px)/1 var(--mono);
  color: var(--ink);
  transition: border-color .18s ease, box-shadow .18s ease;
}
.est-box:focus { border-color: var(--rust); box-shadow: 0 0 0 4rpx rgba(169, 80, 47, .16); }
.est-unit { font: 500 max(26rpx, 12px)/1 var(--sans); color: var(--muted); }
.age-src-k { display: block; margin: 8rpx 0 12rpx; font: 500 max(24rpx, 11px)/1 var(--sans); color: var(--muted); }
.age-srcs { display: flex; flex-wrap: wrap; gap: 10rpx; }
.age-src {
  min-height: 44px; display: inline-flex; align-items: center;
  padding: 0 20rpx; border-radius: var(--r-pill);
  border: 2rpx solid var(--line); background: rgba(255, 255, 255, .6);
  font: 500 max(24rpx, 11px)/1 var(--sans); color: var(--muted);
  transition: background .16s ease, color .16s ease;
}
.age-src.on { background: var(--rust-soft); border-color: var(--rust); color: var(--rust-deep); }
.age-stages { display: flex; flex-wrap: wrap; gap: 12rpx; margin: 24rpx 0 12rpx; }
.age-stage-pill { min-height: 46px; }
/* 里程碑照护卡：到 7/10 岁才出现一次，语气是建议不是警告 */
/* ===== 体检计划卡：常驻信息，比里程碑更实。不给X，因为它是常态而非一次性通知 ===== */
.ck-card {
  margin: 6rpx 0 18rpx; padding: 20rpx 22rpx;
  border-radius: var(--r-card-in);
  border: 2rpx solid var(--line);
  background: rgba(255, 255, 255, .66);
}
.ck-h { display: flex; align-items: center; gap: 14rpx; }
.ck-ico {
  flex: none; width: 44rpx; height: 44rpx; border-radius: 50%;
  display: flex; align-items: center; justify-content: center;
  font: 600 24rpx/1 var(--sans); color: var(--rust);
  background: rgba(169, 80, 47, .1);
}
.ck-ht { flex: 1; display: flex; flex-direction: column; gap: 4rpx; }
.ck-b { font: 600 max(24rpx, 11px)/1.2 var(--sans); color: var(--muted); }
.ck-when {
  font: 600 max(34rpx, 16px)/1.1 var(--serif); color: var(--ink);
  font-variant-numeric: tabular-nums;
}
.ck-badge {
  flex: none; padding: 6rpx 14rpx; border-radius: 999rpx;
  font: 600 max(22rpx, 11px)/1 var(--sans);
  color: var(--rust-deep); background: rgba(169, 80, 47, .12);
}
.ck-d {
  display: block; margin: 14rpx 0 8rpx;
  font: 400 max(24rpx, 11px)/1.55 var(--sans); color: var(--ink); opacity: .82;
}
.ck-items-k {
  display: block; margin-top: 10rpx;
  font: 600 max(22rpx, 11px)/1.3 var(--sans); color: var(--rust-deep);
}
.ck-items {
  display: block; margin-bottom: 4rpx;
  font: 400 max(23rpx, 11px)/1.55 var(--sans); color: var(--ink); opacity: .85;
}
.ck-items-k {
  display: block; margin-top: 10rpx;
  font: 600 max(22rpx, 11px)/1.3 var(--sans); color: var(--rust-deep);
}
.ck-items {
  display: block; margin-bottom: 4rpx;
  font: 400 max(23rpx, 11px)/1.55 var(--sans); color: var(--ink); opacity: .85;
}
.ck-meta {
  display: block;
  font: 400 max(22rpx, 11px)/1.4 var(--sans); color: var(--faint);
}
.ck-src {
  display: block; margin-top: 6rpx;
  font: 400 max(22rpx, 11px)/1.3 var(--sans); color: var(--faint);
}
.ck-src {
  display: block; margin-top: 6rpx;
  font: 400 max(22rpx, 11px)/1.3 var(--sans); color: var(--faint);
}
.ck-btn {
  min-height: 46px; display: flex; align-items: center; justify-content: center;
  margin-top: 16rpx; border-radius: var(--r-pill);
  border: 2rpx solid rgba(169, 80, 47, .22);
  background: rgba(169, 80, 47, .06);
  font: 600 max(24rpx, 11px)/1 var(--sans); color: var(--rust-deep);
}
.ck-btn:active { transform: scale(.98); }

/* ===== 日常护理：清单式，每行一项，右侧一键打勾 ===== */
/* 疫苗卡：和护理卡同构，但多了「第几针」的语义 */
.vac-card {
  margin: 0 0 18rpx; padding: 18rpx 20rpx 14rpx;
  border-radius: var(--r-card-in);
  border: 2rpx solid var(--line);
  background: rgba(255, 255, 255, .5);
}
.vac-note {
  display: block; margin-top: 10rpx; padding-top: 10rpx;
  border-top: 2rpx solid rgba(0,0,0,.04);
  font: 400 max(22rpx, 11px)/1.45 var(--sans); color: var(--faint);
}
/* 正在用药：一行只读。左侧三层（标签 / 药名 / 频次+进度），右侧进入箭头 */
.rx-med-line {
  display: flex; align-items: center; gap: 12rpx;
  margin: 18rpx 0 0; padding: 18rpx 22rpx; min-height: 48px;
  border-radius: var(--r-card);
  background: rgba(126, 200, 184, .10);
  border: 2rpx solid rgba(126, 200, 184, .30);
}
.rx-med-line:active { background: rgba(126, 200, 184, .18); }
.rx-med-l { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4rpx; }
.rx-med-k { font: 500 max(20rpx, 11px)/1.3 var(--sans); color: var(--muted); letter-spacing: 1rpx; }
.rx-med-v{
  font: 600 max(25rpx, 12px)/1.3 var(--sans); color: var(--ink);
    white-space: normal; overflow-wrap: anywhere;
}
.rx-med-m { font: 400 max(20rpx, 11px)/1.3 var(--mono); color: var(--faint); }
.rx-med-go { flex: none; font: 400 var(--caret-size)/1 var(--sans); color: var(--caret); }

.care-card {
  margin: 0 0 18rpx; padding: 18rpx 20rpx 8rpx;
  border-radius: var(--r-card-in);
  border: 2rpx solid var(--line);
  background: rgba(255, 255, 255, .5);
}
.care-fold { display: flex; align-items: center; padding: 20rpx 22rpx; }
.care-fold-main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.care-fold-tip { margin-top: 6rpx; font: 400 12px/1.5 var(--sans); color: var(--muted); }
.care-fold-go { flex: none; margin-left: 14rpx; font: 600 13px/1.2 var(--sans); color: var(--rust-deep); }
.care-h { display: flex; align-items: baseline; gap: 12rpx; margin-bottom: 6rpx; }
.care-t { font: 600 max(26rpx, 12px)/1.2 var(--sans); color: var(--ink); }
.care-hint { font: 400 max(21rpx, 11px)/1.2 var(--sans); color: var(--faint); }
.care-row {
  display: flex; align-items: center; gap: 12rpx;
  /* 48px：Material 触控下限。原来 46px 差 2dp，整行是主要操作位，不达标 */
  min-height: 48px;
  border-top: 2rpx solid rgba(0,0,0,.04);
  transition: background-color .18s ease-out;
}
.care-row:active { background: rgba(140,74,52,.05); }
.care-row.open { background: rgba(140,74,52,.045); }
/* 行尾展开箭头：用全局 .chev（CSS 画，默认向下、展开转 180°）。
   原来这里是 11px 的 › + rotate(90deg)：字符太小看不见，方向还错
   —— 向右是"进入下一级"的语义，而内容是在下面撑开的。 */
/* 和胶囊拉开 20px：日程卡片那边实测只隔 8px 就会"想点箭头却点到记一次" */
.care-chev { margin-left: 20rpx; }

/* 展开区：高度由内容决定，用 opacity+位移做进场，避免手写 max-height 的卡顿 */
.care-hist {
  padding: 4rpx 0 12rpx 0; margin-bottom: 4rpx;
  border-bottom: 2rpx solid rgba(0,0,0,.04);
  animation: histIn .2s ease-out;
}
@keyframes histIn {
  from { opacity: 0; transform: translateY(-6px); }
  to { opacity: 1; transform: none; }
}
@media (prefers-reduced-motion: reduce) {
  .care-hist { animation: none; }
  .care-caret { transition: none; }
  .care-row { transition: none; }
}
.care-hist-empty { padding: 10rpx 0; font: 400 max(21rpx,11px)/1.4 var(--sans); color: var(--faint); }
.care-hist-row {
  display: flex; align-items: center; gap: 12rpx;
  min-height: 48px;
  border-radius: 10rpx;
  transition: background-color .3s ease-out;
}
/* 刚记/刚补的那条闪一下：确认"记上了" */
.care-hist-row.fresh { background: rgba(140,74,52,.10); }
.care-hist-at { flex: none; font: 500 max(21rpx,11px)/1 var(--mono); color: var(--ink); }
.care-hist-note{ flex: 1; min-width: 0; font: 400 max(20rpx,11px)/1.3 var(--sans); color: var(--muted);
  white-space: normal; overflow-wrap: anywhere;   }
/* 次要操作：48px 高、文字按钮，不用图标 —— 图标在这个尺寸下认不出来 */
.care-hist-act {
  flex: none; display: flex; align-items: center; justify-content: center;
  min-width: 84rpx; height: 44px; padding: 0 10rpx;
  font: 500 max(21rpx,11px)/1 var(--sans); color: var(--rust-deep);
}
.care-hist-act:active { opacity: .6; }
.care-hist-act.del { color: var(--muted); }
.care-hist-add {
  display: flex; align-items: center; justify-content: center;
  min-height: 46px; margin-top: 6rpx;
  border: 2rpx dashed rgba(140,74,52,.35); border-radius: 10rpx;
  font: 500 max(22rpx,11px)/1 var(--sans); color: var(--rust-deep);
}
.care-hist-add:active { background: rgba(140,74,52,.06); }

/* ===== 补记/改日期面板：上滑进场，点遮罩关，下滑关闭 ===== */
.care-pick-mask {
  /* z-index 必须压过 uni 的 tabbar（约 998），否则面板底部被 tabbar 盖住、
     两个操作按钮露出半截点不到 —— 实测点一次跳一次百科页。 */
  position: fixed; left: 0; right: 0; top: 0; bottom: 0; z-index: 1200;
  background: rgba(33,30,26,.42);
  display: flex; align-items: flex-end;
  animation: maskIn .18s ease-out;
}
@keyframes maskIn { from { opacity: 0 } to { opacity: 1 } }
.care-pick-sheet {
  width: 100%; max-height: 88vh; overflow-y: auto;
  padding: 24rpx 24rpx calc(32rpx + env(safe-area-inset-bottom));
  border-radius: 24rpx 24rpx 0 0;
  background: var(--paper, #F3EEE4);
  animation: sheetUp .24s cubic-bezier(.2,.9,.2,1);
}
@keyframes sheetUp { from { transform: translateY(24px); opacity: .6 } to { transform: none; opacity: 1 } }
@media (prefers-reduced-motion: reduce) {
  .care-pick-mask, .care-pick-sheet { animation: none; }
}
.care-pick-head { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; }
.care-pick-t { font: 600 max(26rpx,12px)/1.3 var(--sans); color: var(--ink); }
.care-pick-x {
  flex: none; width: 48px; height: 48px; display: flex; align-items: center; justify-content: center;
  font: 400 max(26rpx,12px)/1 var(--sans); color: var(--muted);
}
.care-pick-month { display: flex; align-items: center; justify-content: space-between; margin-top: 12rpx; }
.care-pick-mn { font: 500 max(23rpx,11px)/1.3 var(--sans); color: var(--ink); }
.care-pick-nav {
  width: 48px; height: 48px; display: flex; align-items: center; justify-content: center;
  font: 400 max(28rpx,13px)/1 var(--sans); color: var(--rust-deep);
}
.care-pick-nav.off { color: var(--faint); opacity: .4; }
.care-pick-wk { display: grid; grid-template-columns: repeat(7,1fr); gap: 4rpx; margin-top: 10rpx; }
.care-pick-wd { text-align: center; font: 400 max(19rpx,9px)/1 var(--sans); color: var(--faint); }
.care-pick-grid { display: grid; grid-template-columns: repeat(7,1fr); gap: 4rpx; margin-top: 6rpx; }
.care-pick-cell {
  height: 44px; display: flex; align-items: center; justify-content: center;
  border-radius: 10rpx;
  font: 500 max(22rpx,11px)/1 var(--mono); color: var(--ink);
}
.care-pick-cell.today { box-shadow: inset 0 0 0 2rpx rgba(140,74,52,.30); }
.care-pick-cell.sel { background: var(--rust); color: #fff; font-weight: 600; }
.care-pick-cell.future { color: var(--faint); opacity: .45; }
.care-pick-cell.pad { opacity: 0; }
.care-pick-foot { display: flex; gap: 16rpx; margin-top: 20rpx; }
.care-pick-btn {
  box-sizing: border-box;
  flex: 1; min-height: 48px; display: flex; align-items: center; justify-content: center;
  border-radius: 999rpx; background: var(--rust); color: #fff;
  font: 600 max(24rpx,11px)/1 var(--sans);
}
.care-pick-btn.ghost { background: transparent; box-shadow: inset 0 0 0 2rpx var(--line); color: var(--muted); }
.care-pick-btn:active { transform: scale(.985); }
.care-l { flex: 1; display: flex; flex-direction: column; gap: 2rpx; min-width: 0; }
.care-name { font: 500 max(24rpx, 11px)/1.2 var(--sans); color: var(--ink); flex: none; }
/* 上次时间单独一行：状态是"还有几天"，上次是"什么时候做的"，两件事别挤一起 */
.care-last { font: 400 max(20rpx, 11px)/1.2 var(--sans); color: var(--faint); }
.care-state{
  font: 400 max(22rpx, 11px)/1.2 var(--sans); color: var(--faint);
  white-space: normal; overflow-wrap: anywhere;  
}
.care-state.due { color: var(--rust); font-weight: 600; }
/* 「记一次」：和日程卡片那颗同一规格 —— 视觉 36px、细描边、同字号。
   原来这里 48px + 实色描边，比日程页那颗重一档，两页看着像两个 App。
   48px 是触控下限，但那该给热区，不该让按钮本身长胖：热区用伪元素补到 44px。 */
.care-do {
  position: relative; flex: none; min-width: 112rpx; height: 36px;
  display: flex; align-items: center; justify-content: center;
  padding: 0 20rpx; border-radius: 999rpx;
  border: 2rpx solid rgba(169, 80, 47, .38);
  background: rgba(169, 80, 47, .10);
  color: var(--rust-deep);
  font: 600 max(22rpx, 11px)/1 var(--sans);
}
.care-do::after {
  content: ''; position: absolute; left: -2rpx; right: -2rpx;
  top: 50%; transform: translateY(-50%); height: 46.5px;
}
.care-do:active { background: rgba(169, 80, 47, .18); }
.care-do:active { transform: scale(.96); }
.ms-card {
  display: flex; align-items: flex-start; gap: 14rpx;
  margin: 4rpx 0 18rpx; padding: 18rpx 20rpx;
  border-radius: var(--r-card-in);
  border: 2rpx solid rgba(169, 80, 47, .22);
  background: var(--rust-soft);
  animation: ms-in .28s cubic-bezier(.22, 1, .36, 1) both;
}
@keyframes ms-in { from { opacity: 0; transform: translateY(-8rpx); } to { opacity: 1; transform: translateY(0); } }
.ms-ico {
  flex: none; width: 44rpx; height: 44rpx; border-radius: 50%;
  display: flex; align-items: center; justify-content: center;
  font: 600 24rpx/1 var(--sans); color: var(--rust);
  background: rgba(169, 80, 47, .12);
}
.ms-body { flex: 1; display: flex; flex-direction: column; gap: 6rpx; }
.ms-t { font: 600 max(26rpx, 12px)/1.2 var(--sans); color: var(--rust-deep); }
.ms-d { font: 400 max(24rpx, 11px)/1.55 var(--sans); color: var(--ink-soft, var(--ink)); opacity: .82; }
.ms-src { font: 400 max(22rpx, 11px)/1.3 var(--sans); color: var(--faint); }
.ms-acts { flex: none; display: flex; flex-direction: column; align-items: flex-end; gap: 4rpx; }
.ms-todo { min-height: 44px; display: inline-flex; align-items: center; padding: 0 14rpx; border-radius: 999rpx; border: 2rpx solid rgba(169, 80, 47, .45); font: 600 max(22rpx, 11px)/1.1 var(--sans); color: var(--rust-deep); background: rgba(255, 255, 255, .55); }
.ms-x {
  flex: none; min-height: 44px; display: inline-flex; align-items: center;
  padding: 0 6rpx; font: 600 max(24rpx, 11px)/1 var(--sans); color: var(--rust);
}
/* ===== 估龄：三组体征选择 ===== */
.guess-k {
  display: block; margin: 18rpx 0 10rpx;
  font: 600 max(24rpx, 11px)/1.2 var(--sans); color: var(--muted);
}
.guess-opts { display: flex; flex-wrap: wrap; gap: 10rpx; }
.guess-pill {
  min-height: 46px; display: inline-flex; align-items: center;
  padding: 0 18rpx; border-radius: var(--r-pill);
  border: 2rpx dashed var(--line); background: rgba(255,255,255,.6);
  font: 500 max(24rpx, 11px)/1.15 var(--sans); color: var(--muted);
  transition: background .16s ease, color .16s ease, border-color .16s ease, transform .16s ease;
}
.guess-pill:active { transform: scale(.97); }
.guess-pill.on { background: var(--rust-soft); border-color: var(--rust); border-style: solid; color: var(--rust-deep); }
.guess-result {
  display: block; margin: 22rpx 0 6rpx; padding: 16rpx 20rpx;
  border-radius: var(--r-card-in); background: rgba(169,80,47,.07);
  font: 600 max(26rpx, 12px)/1.45 var(--sans); color: var(--rust-deep);
}
.guess-or {
  display: block; margin: 20rpx 0 10rpx; text-align: center;
  font: 400 max(22rpx, 11px)/1 var(--sans); color: var(--faint);
}
.age-foot {
  display: block; margin-top: 14rpx; text-align: center;
  font: 400 max(22rpx, 11px)/1 var(--sans); color: var(--faint);
}
/* 品种是唯一一个「输入」而不是「选项」的字段：
   用虚线边 + 箭头暗示可点，不用选中态（它没有对错）。 */
.breed-pill {
  min-width: 176rpx;
  border-style: dashed;
  gap: 10rpx;
}
.breed-pill::after {
  content: '›';
  font: 600 var(--fs-sub)/1 var(--sans);
  opacity: .55;
}
.pref-pill.sel {
  color: var(--paper);
  background: var(--rust);
  border-color: rgba(169, 80, 47, .4);
}
.best-box {
  display: flex;
  align-items: baseline;
  gap: 12rpx;
  margin-top: 28rpx;
  padding: 20rpx 22rpx;
  border-radius: 18rpx;
  background: var(--rust-soft);
  border: 2rpx solid rgba(169, 80, 47, .16);
}
.best-k { font: 600 var(--fs-micro)/1 var(--mono); letter-spacing: 2rpx; color: var(--rust-deep); white-space: nowrap; }
.best-v { font: 700 var(--fs-sub)/1 var(--serif); letter-spacing: 2rpx; color: var(--ink); white-space: nowrap; }
.best-n { margin-left: auto; font: 500 var(--fs-micro)/1 var(--mono); color: var(--muted); text-align: right; }
.hint-line { margin-top: 18rpx; font: 500 var(--fs-micro)/1.65 var(--serif); color: var(--muted); }

/* 打卡日历 */
.calendar-card { padding-bottom: 24rpx; }
.cal-head {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 8rpx;
  margin-bottom: 10rpx;
}
.cal-wd {
  text-align: center;
  font: 600 max(22rpx, 11px)/1 var(--mono);
  letter-spacing: 1rpx;
  color: rgba(33, 30, 26, .68);
}
.cal-grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 10rpx; }
.cal-cell {
  position: relative;
  min-height: 76rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8rpx;
  padding: 10rpx 0;
  border-radius: 14rpx;
  background: rgba(255, 255, 255, .38);
  border: 2rpx solid var(--line);
}
/* 7 列 + gap 只能排到 41.5px 宽。左右各借 5rpx（正好是 gap 的一半），
   相邻格子的热区在缝隙中线相接：不重叠，也不留按不到的缝 */
.cal-cell::after {
  content: ''; position: absolute;
  left: -5rpx; right: -5rpx; top: 0; bottom: 0;
  border-radius: 14rpx;
}
.cal-cell.pad { background: transparent; border-color: transparent; }
.cal-cell.on { background: var(--rust-soft); border-color: rgba(169, 80, 47, .32); }
.cal-cell.today { box-shadow: 0 0 0 2rpx rgba(169, 80, 47, .3); }
.cal-cell.today .cal-day { font-weight: 700; }
.cal-day { font: 500 var(--fs-micro)/1 var(--mono); color: var(--muted); }
/* 选中格是 rust 字压在 rust-soft 底上，只有 4.12:1；11px 数字要到 4.5 */
.cal-cell.on .cal-day { color: var(--rust-deep); font-weight: 700; }
.cal-dot { width: 12rpx; height: 12rpx; border-radius: 50%; background: var(--line); }
.cal-cell.on .cal-dot { background: var(--rust); box-shadow: 0 0 12rpx rgba(169, 80, 47, .45); }
.cal-sum {
  margin-top: 22rpx;
  padding-top: 18rpx;
  border-top: 2rpx solid var(--line);
  font: 500 var(--fs-micro)/1.6 var(--serif);
  color: var(--muted);
}

/* ---------- 服药一周：7 列格子 + 一行一条药 ---------- */
.med-week { margin-top: 22rpx; }
/* 导出入口：整行可点，热区 88rpx */
.mw-actions {
  display: flex;
  align-items: center;
  gap: 12rpx;
  min-height: 88rpx;
  margin-top: 14rpx;
  padding-top: 6rpx;
  border-top: 2rpx solid var(--line);
}
.mw-actions:active { opacity: .7; }
.mw-act-label { font: 600 max(26rpx, 11px)/1 var(--serif); color: var(--rust); letter-spacing: 1rpx; }
.mw-act-hint { font: 400 max(21rpx, 11px)/1 var(--sans); color: rgba(33, 30, 26, .42); }
.mw-act-arrow { margin-left: auto; font-size: var(--caret-size); line-height: 1; color: var(--caret); }
/* 第一列给药名，后 7 列给天。表头和格子用同一套 grid，才能上下对齐 */
.mw-head,
.mw-row {
  display: grid;
  grid-template-columns: 128rpx repeat(7, 1fr);
  gap: 10rpx;
  align-items: center;
}
.mw-head { margin-top: 18rpx; }
.mw-row { margin-top: 12rpx; }
.mw-wd {
  font: 500 max(20rpx, 11px)/1 var(--mono);
  color: var(--faint);
  text-align: center;
}
.mw-name{
  font: 500 max(24rpx, 11px)/1.25 var(--sans);
  color: var(--ink);
  
  
  white-space: normal; overflow-wrap: anywhere;
}
.mw-cell {
  height: 44rpx;
  border-radius: 8rpx;
  box-sizing: border-box;
  border: 2rpx solid transparent;
  /* 默认就是"没记"：浅底空心。颜色只往上加，不再另画一层 */
  background: rgba(33, 30, 26, .055);
}
.mw-cell.full { background: var(--rust); }
/* 部分完成：按真实比例从下往上填。一天 3 次只记 1 次时，
   一眼是"三分之一"，而不是和"记了一半"糊成同一种颜色 */
.mw-cell.part {
  background: linear-gradient(
    0deg,
    rgba(169, 80, 47, .88) var(--r, 50%),
    rgba(33, 30, 26, .055) var(--r, 50%)
  );
}
/* 不在疗程内：连底都不给，只留一条虚线，避免被读成"漏了" */
.mw-cell.na {
  background: transparent;
  border: 2rpx dashed rgba(33, 30, 26, .13);
}
.mw-cell.today { border-color: rgba(169, 80, 47, .45); }

.mw-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 10rpx 24rpx;
  margin-top: 20rpx;
  padding-top: 18rpx;
  border-top: 2rpx solid var(--line);
}
.mw-key { display: flex; align-items: center; gap: 8rpx; }
.mw-swatch {
  width: 22rpx;
  height: 22rpx;
  border-radius: 5rpx;
  box-sizing: border-box;
  border: 2rpx solid transparent;
  background: rgba(33, 30, 26, .055);
}
.mw-swatch.full { background: var(--rust); }
.mw-swatch.part {
  background: linear-gradient(0deg, rgba(169, 80, 47, .88) 50%, rgba(33, 30, 26, .055) 50%);
}
.mw-key text { font: 400 max(20rpx, 11px)/1 var(--sans); color: var(--faint); }
.mw-note {
  display: block;
  margin-top: 14rpx;
  font: 400 max(21rpx, 11px)/1.55 var(--sans);
  color: rgba(33, 30, 26, .42);
}
.med-menu-note {
  display: block;
  margin-top: 16rpx;
  font: 400 max(21rpx, 11px)/1.6 var(--sans);
  color: rgba(33, 30, 26, .45);
}

/* 区间选择：两档，胶囊 */
.range-row {
  display: flex;
  gap: 12rpx;
  margin-top: 20rpx;
}
.range-pill {
  flex: none;
  min-height: 64rpx;
  padding: 0 26rpx;
  border-radius: 999rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 2rpx solid var(--line);
  font: 500 max(24rpx, 11px)/1 var(--sans);
  color: var(--muted);
}
.range-pill.on {
  color: var(--paper);
  background: var(--rust);
  border-color: rgba(169, 80, 47, .4);
}
.range-hint {
  display: block;
  margin-top: 12rpx;
  font: 400 max(21rpx, 11px)/1.5 var(--sans);
  color: rgba(33, 30, 26, .45);
}

/* ---------- 导出的图片：深底全屏，图是主角 ---------- */
.report-viewer {
  position: fixed;
  top: 0; left: 0; right: 0; bottom: 0;
  /* 必须压过 uni 的 tabbar（H5 下 z-index 998）；低了会被底部栏盖住按钮 */
  z-index: 9999;
  display: flex;
  flex-direction: column;
  padding: 48rpx 32rpx calc(40rpx + env(safe-area-inset-bottom));
  background: rgba(20, 18, 16, .94);
}
.report-close {
  position: absolute;
  top: calc(24rpx + env(safe-area-inset-top));
  right: 24rpx;
  z-index: 2;
  width: 88rpx; height: 88rpx;
  display: flex; align-items: center; justify-content: center;
  border-radius: 50%;
  background: rgba(255, 255, 255, .16);
  border: 2rpx solid rgba(255, 255, 255, .34);
  color: #fff;
  font: 600 max(30rpx, 15px)/1 var(--sans);
}
.report-img {
  display: block;
  max-width: 100%;
  max-height: 100%;
  border-radius: 8rpx;
  box-shadow: 0 18rpx 56rpx rgba(0, 0, 0, .45);
}
.report-wrap {
  flex: 1;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}
.report-bar {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18rpx;
  margin-top: 24rpx;
}
.report-hint {
  flex: 1;
  min-width: 0;
  font: 400 max(22rpx, 11px)/1.45 var(--sans);
  color: rgba(255, 252, 246, .62);
}
.report-btn {
  flex: none;
  min-height: 80rpx;
  padding: 0 32rpx;
  border-radius: 999rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--paper);
  background: var(--rust);
  font: 600 max(26rpx, 11px)/1 var(--serif);
}
.report-btn:active { background: var(--rust-deep); }

/* ---------- 页面内玻璃弹层 ---------- */
.sheet-mask {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 1000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 32rpx;
  background: rgba(33, 30, 26, .42);
}
.sheet-mask.bottom { align-items: flex-end; padding: 0; }
.sheet {
  width: 100%;
  max-width: 620rpx;
  padding: 40rpx 32rpx 32rpx;
  border-radius: var(--r-card);
  animation: sheet-in .24s ease backwards;
}
/* 下滑关闭：把手只占顶部，不和菜单项点击/内部滚动冲突 */
.grab { touch-action: none; }
.sheet-bottom { transition: transform .22s cubic-bezier(.22, 1, .36, 1); }
.sheet-bottom.dragging { transition: none; }
.sheet-bottom {
  /* 750rpx = 满屏宽；100% 兜底，桌面手机框里也不会比框还宽 */
  max-width: 750rpx;
  width: 100%;
  box-sizing: border-box;
  /* 用 % 而不是 vh：真机上遮罩 = 视口，两者等价；桌面手机框里 100vh 是浏览器高度，
     会把抽屉撑出框外。强制 border-box，避免 padding 叠加后比上限还高。 */
  max-height: 92%;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  padding: 20rpx 36rpx calc(32rpx + env(safe-area-inset-bottom));
  border-radius: 32rpx 32rpx 0 0;
  /* 原来这个类只有布局没有背景 —— 底部抽屉弹出来是透明的，
     菜单文字直接叠在页面内容上。所有 sheet-bottom 都必须自带纸底。 */
  background: #FBF6EC;
  box-shadow: 0 -18rpx 60rpx rgba(60, 44, 26, .22);
  animation: sheet-up .26s ease backwards;
}
/* 桌面预览会露出滚动条，手机上没有 —— 统一隐掉，靠内容自行提示可滚 */
.sheet-bottom::-webkit-scrollbar { width: 0; height: 0; }
.grab {
  width: 72rpx;
  height: 8rpx;
  margin: 0 auto 18rpx;
  border-radius: var(--r-pill);
  background: rgba(33, 30, 26, .18);
}
.sheet-en {
  display: block;
  font: 600 var(--fs-micro)/1 var(--mono);
  letter-spacing: 4rpx;
  color: var(--rust);
}
.sheet-title {
  display: block;
  font: 700 var(--fs-card)/1.2 var(--serif);
  letter-spacing: 4rpx;
  color: var(--ink);
  margin-top: 10rpx;
}
.sheet-sub {
  display: block;
  font: 500 var(--fs-body)/1.5 var(--serif);
  color: var(--muted);
  margin: 16rpx 0 24rpx;
}
.sheet .input { width: 100%; box-sizing: border-box; }

/* ===== 猫卡「⋯」+ 底部确认层的样式 ===== */
/* 视觉 56rpx（不抢画面），热区用伪元素扩到 136rpx（≈70px）。
   刚加上时只有 35px，手指按不准 —— 小图标必须靠热区兜底。 */
.cat-more {
  position: absolute; top: 6rpx; right: 6rpx;
  width: 56rpx; height: 56rpx; border-radius: 50%;
  display: flex; align-items: center; justify-content: center;
  color: rgba(33,30,26,.5); font: 700 34rpx/1 var(--sans);
}
.cat-more::after {
  content: ''; position: absolute;
  left: -20rpx; right: -20rpx; top: -20rpx; bottom: -20rpx;
  border-radius: 50%;
}
.grab {
  width: 72rpx; height: 8rpx; border-radius: 4rpx;
  background: rgba(33,30,26,.16); margin: 0 auto 28rpx;
}
.sheet-btns { display: flex; gap: 20rpx; margin-top: 36rpx; }
.sheet-btn {
  box-sizing: border-box; flex: 1 1 0; min-width: 0; height: 92rpx; border-radius: 46rpx;
  display: flex; align-items: center; justify-content: center;
  font: 600 max(30rpx, 12px)/1 var(--sans); letter-spacing: 1rpx;
}
.sheet-btn.ghost { background: transparent; box-shadow: inset 0 0 0 2rpx rgba(180,71,31,.45); color: var(--rust); }
.sheet-btn.solid { background: var(--rust); color: #FFFCF6; }
/* 「送它走」刻意不填色：它不该比「再想想」更吸引手指 */
.sheet-btn.leave { background: transparent; box-shadow: inset 0 0 0 2rpx rgba(33,30,26,.22); color: rgba(33,30,26,.6); }
.leave-body {
  display: block; margin-top: 14rpx;
  font: 400 max(27rpx, 12px)/1.7 var(--sans); color: rgba(33,30,26,.78);
}
.leave-body.dim { color: rgba(33,30,26,.48); font-size: max(25rpx, 11px); }

/* 勾选项：默认不勾，视觉上要"安静"，不能比主按钮更抢眼 */
.leave-purge {
  display: flex; align-items: center; gap: 16rpx;
  margin-top: 22rpx; padding: 16rpx 18rpx;
  border-radius: 16rpx; border: 2rpx solid rgba(33,30,26,.10);
  background: rgba(255,255,255,.5);
}
.lp-box {
  width: 34rpx; height: 34rpx; flex: none;
  border-radius: 8rpx; border: 2rpx solid rgba(33,30,26,.28);
  display: flex; align-items: center; justify-content: center;
  background: transparent;
}
.lp-box.on { background: var(--rust-deep); border-color: var(--rust-deep); }
.lp-tick { font: 700 max(22rpx, 11px)/1 var(--sans); color: #fff; }
.lp-txt { font: 400 max(25rpx, 11px)/1.5 var(--sans); color: rgba(33,30,26,.72); }
.menu-list { margin-top: 20rpx; border-top: 2rpx solid rgba(33,30,26,.08); }
.menu-row {
  display: flex; align-items: center; justify-content: space-between;
  height: 104rpx;
  border-bottom: 2rpx solid rgba(33,30,26,.08);
  font: 500 max(30rpx, 12px)/1 var(--sans); color: rgba(33,30,26,.9);
}
.menu-row.danger { color: var(--rust); }
.menu-arrow { font-size: var(--caret-size); color: var(--caret); }
.sheet-actions {
  display: flex;
  gap: 16rpx;
  margin-top: 28rpx;
  position: sticky;
  bottom: 0;
  padding: 16rpx 0 4rpx;
  /* 必须接近不透明：抽屉本身是玻璃底，按钮条如果用半透明，
     滚动时可选项会从按钮背后透出来，看着像文字叠字 */
  background: linear-gradient(to top, rgba(247, 243, 235, .99) 62%, rgba(247, 243, 235, .78));
  -webkit-backdrop-filter: blur(8px);
  backdrop-filter: blur(8px);
}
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
/* 事项还没写：按钮淡下去，明确告诉人"这一步还没完成" */
.sheet-btn.primary.off { opacity: .4; }
.sheet-btn:active { transform: scale(.97); }

/* 抽屉里的删除：小字、右对齐、放在按钮上方，不贴底也不抢眼 */
.del-line {
  margin-top: 22rpx;
  padding: 10rpx 6rpx;
  text-align: right;
  font: 500 var(--fs-caption)/1.4 var(--serif);
  letter-spacing: 1rpx;
  color: rgba(33, 30, 26, .42);
  text-decoration: underline;
  text-underline-offset: 6rpx;
}
.del-line:active { color: var(--rust); }

@keyframes sheet-in {
  from { opacity: 0; transform: translateY(32rpx) scale(.97); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}
@keyframes sheet-up {
  from { opacity: 0; transform: translateY(100%); }
  to { opacity: 1; transform: translateY(0); }
}

/* ---------- 记一件事：表单字段 ---------- */
.fld { margin-top: 20rpx; }
.fld-k {
  display: block;
  font: 600 var(--fs-micro)/1 var(--mono);
  letter-spacing: 2rpx;
  color: var(--muted);
  margin-bottom: 12rpx;
}
.fld-input {
  width: 100%;
  box-sizing: border-box;
  min-height: var(--tap-primary);
  padding: 0 22rpx;
  border-radius: 16rpx;
  font: 600 var(--fs-body)/1.2 var(--serif);
  color: var(--ink);
  background: rgba(255, 255, 255, .72);
  border: 2rpx solid var(--line);
}
.fld-row { display: flex; gap: 16rpx; margin-top: 20rpx; }
.fld-half { flex: 1; min-width: 0; }
/* 日期那半要放宽一点：「明天 · 12/1」比「10:00」长，等分会把日期截成「12/」 */
.fld-row .fld-half:first-child { flex: 1.35; }
.fld-row .fld-half:last-child { flex: .85; }
.fld-pick {
  display: flex;
  flex-direction: column;
  gap: 8rpx;
  min-height: var(--tap-primary);
  padding: 16rpx 20rpx;
  border-radius: 16rpx;
  background: rgba(255, 255, 255, .72);
  border: 2rpx solid var(--line);
  box-sizing: border-box;
}
.fld-pick .fld-k { margin-bottom: 0; }
.fld-vrow {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8rpx;
}
.fld-v{
  font: 600 var(--fs-body)/1.2 var(--serif);
  color: var(--rust);
  white-space: normal; overflow-wrap: anywhere;
  
  
}
.fld-caret {
  flex: none;
  font: 500 var(--fs-micro)/1 var(--mono);
  color: var(--muted);
  opacity: .7;
}
.pill-row { display: flex; flex-wrap: wrap; gap: 10rpx; }
.fld-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: var(--tap-secondary);
  padding: 0 18rpx;
  border-radius: var(--r-pill);
  font: 600 var(--fs-micro)/1 var(--mono);
  letter-spacing: 1rpx;
  color: var(--muted);
  background: rgba(255, 255, 255, .6);
  border: 2rpx solid var(--line);
}
.fld-pill:active { transform: scale(.95); }
.fld-pill.sel { color: var(--paper); background: var(--rust); border-color: rgba(169, 80, 47, .4); }
.fld-inline {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: var(--tap-primary);
  margin-top: 22rpx;
}
.fld-inline .fld-k { margin-bottom: 0; }
.switch-mini {
  flex: none;
  width: 88rpx;
  height: 52rpx;
  padding: 4rpx;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  border-radius: var(--r-pill);
  background: rgba(33, 30, 26, .16);
  transition: background .25s ease;
}
.switch-mini.on { justify-content: flex-end; background: var(--rust); }
.switch-mini-dot {
  width: 44rpx;
  height: 44rpx;
  border-radius: 50%;
  background: var(--paper);
  box-shadow: 0 2rpx 8rpx rgba(33, 30, 26, .18);
}

/* ============ 美好瞬间（从「记录」页整块搬来） ============ */
/* 「加一张」和「加一只」在同一个 App 里应该是一套语言。
   原来猫用虚线胶囊、照片用实心圆，两个"新增"长得完全不像一家人。
   统一成本 App 的"待添加"符号：虚线描边 + 锈红。 */
.mo-add {
  position: relative;
  display: inline-flex; align-items: center; justify-content: center;
  width: 56rpx; height: 56rpx; border-radius: 50%;
  font: 600 max(30rpx, 12px)/1 var(--sans);
  color: var(--rust);
  background: transparent;
  border: 2rpx dashed rgba(180, 71, 31, .5);
}
/* 热区 88rpx（≈46px），只往上和往左扩：往下是「拍一张 / 录一段」两个按钮，
   往下扩会把它们的第一行抢走 */
.mo-add::after {
  content: ''; position: absolute;
  left: -34rpx; right: -2rpx; top: -34rpx; bottom: -2rpx;
  border-radius: 50%;
}
.mo-add:active { transform: scale(.92); }
.mo-add.on { background: var(--rust); border-color: transparent; color: var(--paper); }

.mo-add-row {
  display: flex; align-items: center; gap: 12rpx;
  margin: 4rpx 0 20rpx;
}
.mo-chip {
  padding: 12rpx 24rpx;
  border-radius: var(--r-pill);
  border: 2rpx solid rgba(169, 80, 47, .28);
  background: rgba(255, 255, 255, .72);
  font: 600 var(--fs-caption)/1 var(--sans);
  letter-spacing: 1rpx;
  color: var(--ink);
}
.mo-chip:active { transform: scale(.96); background: rgba(169, 80, 47, .12); }
.mo-hint { margin-left: 4rpx; font: 500 var(--fs-micro)/1 var(--mono); letter-spacing: 1rpx; color: var(--muted); }

.mo-scroll { width: 100%; white-space: nowrap; padding: 4rpx 0; }
.mo-card {
  position: relative;
  display: inline-block;
  width: 300rpx; height: 400rpx;
  margin-right: 18rpx;
  border-radius: 18rpx;
  overflow: hidden;
  background: rgba(255, 255, 255, .6);
  box-shadow: 0 12rpx 28rpx rgba(92, 70, 42, .12);
}
.mo-card:active { transform: scale(.975); }
/* 只有一张时把卡片放大占位：原来无论几张都是 300×400，单卡时页面下半屏 400px 全空，
   视觉重心被压在上半屏，像加载失败。 */
.mo-card.is-single { width: 452rpx; height: 452rpx; }
.mo-tail { display: inline-block; width: 12rpx; height: 1rpx; }
.mo-img { width: 100%; height: 100%; }
.mo-ph {
  width: 100%; height: 100%;
  display: flex; align-items: center; justify-content: center;
  background: linear-gradient(160deg, rgba(246, 236, 220, .9), rgba(232, 218, 196, .9));
}
.mo-ph-icon { width: 68rpx; height: 68rpx; display: inline-flex; align-items: center; justify-content: center; font-size: 64rpx; line-height: 1; opacity: .55; }
.mo-play {
  position: absolute; left: 50%; top: 50%;
  width: 72rpx; height: 72rpx; margin: -36rpx 0 0 -36rpx;
  display: flex; align-items: center; justify-content: center;
  border-radius: 50%;
  background: rgba(33, 30, 26, .45);
  color: #fff; font-size: max(26rpx, 11px);
}
.mo-grad {
  position: absolute; left: 0; right: 0; bottom: 0; height: 62%;
  /* 白字压在照片上，不能靠"这张照片刚好是暗的"来保证可读。
     实测浅色画面（键盘/白墙）时对比度掉到 1.3:1。这里把渐变底部加深到 .86，
     再给 caption 单独加一层半透明底 —— 双保险，任何照片都能读。 */
  background: linear-gradient(180deg, transparent 0%, rgba(20,18,15,.38) 34%, rgba(20,18,15,.86) 100%);
}
.mo-cap {
  position: absolute; left: 14rpx; right: 14rpx; bottom: 12rpx;
  padding: 10rpx 12rpx 12rpx;
  border-radius: 12rpx;
  background: rgba(20,18,15,.42);
}
.mo-cap-top { display: flex; align-items: baseline; justify-content: space-between; gap: 8rpx; }
.mo-date { font: 600 var(--fs-micro)/1 var(--mono); letter-spacing: 1rpx; color: rgba(255, 252, 246, .92); }
.mo-dur { font: 500 var(--fs-micro)/1 var(--mono); color: rgba(255, 252, 246, .72); }
.mo-line{
  display: block; margin-top: 8rpx;
  font: 400 var(--fs-caption)/1.4 var(--serif);
  color: rgba(255, 252, 246, .9);
    white-space: normal; overflow-wrap: anywhere;
}

.mo-empty {
  display: flex; align-items: center; gap: 16rpx;
  min-height: 112rpx; padding: 0 20rpx;
  border-radius: 16rpx;
  border: 2rpx dashed rgba(169, 80, 47, .32);
  background: rgba(255, 255, 255, .4);
}
.mo-empty:active { transform: scale(.99); }
.me-icon { font-size: 34rpx; opacity: .65; flex: none; }
.me-title { font: 700 max(26rpx, 11px)/1.2 var(--serif); letter-spacing: 2rpx; color: var(--ink); flex: none; }
.me-sub { font: 400 max(22rpx, 11px)/1.4 var(--sans); color: var(--muted); flex: 1; min-width: 0; }
/* 空态里唯一的「能进去」提示，非文本对比度要 3:1 */
.me-go { flex: none; font-size: var(--caret-size); line-height: 1; color: var(--caret); }

/* ============ 全屏查看器 ============ */
.viewer {
  position: fixed; inset: 0; z-index: 1100;
  display: flex; flex-direction: column;
  /* 不留半透：96% 透明时下层档案页的页头/头像还会隐约透出来（截图里看着像重影） */
  background: #12100e;
}
.viewer-top {
  display: flex; align-items: center; justify-content: space-between;
  padding: calc(env(safe-area-inset-top) + 24rpx) 32rpx 12rpx;
}
.viewer-count { font: 600 var(--fs-caption)/1 var(--mono); letter-spacing: 2rpx; color: rgba(247, 243, 236, .8); }
.viewer-close {
  width: 88rpx; height: 88rpx;
  display: flex; align-items: center; justify-content: center;
  border-radius: 50%;
  color: rgba(247, 243, 236, .9); font-size: 32rpx;
  background: rgba(247, 243, 236, .12);
}
.viewer-close:active { background: rgba(247, 243, 236, .24); }
.viewer-swiper { flex: 1; width: 100%; height: 100%; min-height: 0; }
.viewer-img { width: 100%; height: 100%; }
.viewer-video { width: 100%; height: 100%; }
.viewer-foot {
  padding: 20rpx 32rpx calc(env(safe-area-inset-bottom) + 28rpx);
  display: flex; flex-direction: column; gap: 10rpx;
}
.vf-date { font: 600 var(--fs-micro)/1 var(--mono); letter-spacing: 2rpx; color: rgba(247, 243, 236, .62); }
.vf-line { font: 400 var(--fs-body)/1.5 var(--serif); color: rgba(247, 243, 236, .92); }
.vf-actions { display: flex; gap: 16rpx; margin-top: 10rpx; }
.vf-btn {
  box-sizing: border-box;
  flex: 1; min-height: var(--tap-primary);
  display: inline-flex; align-items: center; justify-content: center;
  border-radius: var(--r-pill);
  border: 2rpx solid rgba(247, 243, 236, .26);
  font: 600 var(--fs-caption)/1 var(--mono);
  letter-spacing: 1rpx;
  color: rgba(247, 243, 236, .9);
}
.vf-btn:active { background: rgba(247, 243, 236, .12); }
.vf-btn.danger { color: #e58f6f; border-color: rgba(229, 143, 111, .38); }
.vf-btn.danger.solid { background: rgba(229, 143, 111, .2); border-color: rgba(229, 143, 111, .6); color: #ffb59a; }
.vf-confirm { font: 500 var(--fs-body)/1.5 var(--sans); letter-spacing: 1rpx; color: #f2e6d8; }
</style>
