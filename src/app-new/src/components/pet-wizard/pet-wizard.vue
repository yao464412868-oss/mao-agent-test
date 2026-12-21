<template>
  <!-- 首启「认猫」向导（P0-2）：同意之后、第一次进聊天之前，30 秒把名字/性别/年龄/品种/绝育填进去。
       填完立刻看到「它记住了：汤圆 · 母猫 · 1–6 岁 · 布偶猫」—— 这是新用户第一次感到"它知道我家猫"。
       结构照 ConsentGate：上滚区 + 吸底按钮区，200% 字号也不会把按钮顶出屏幕。 -->
  <view class="wiz">
    <view class="wiz-scroll">
      <view class="wiz-inner">
        <view class="wiz-bars" aria-hidden="true">
          <view class="wiz-bar" :class="{ on: step >= 1 }"></view>
          <view class="wiz-bar" :class="{ on: step >= 2 }"></view>
          <view class="wiz-bar" :class="{ on: step >= 3 }"></view>
        </view>

        <!-- 第 1 步：名字 + 性别 -->
        <block v-if="step === 1">
          <text class="wiz-en">NICE TO MEET YOU</text>
          <text class="wiz-title">{{ $t('wizard.s1Title') }}</text>
          <text class="wiz-sub">{{ $t('wizard.s1Sub') }}</text>

          <text class="wiz-label">{{ $t('wizard.nameLabel') }}</text>
          <input
            class="wiz-input" :value="name" maxlength="12"
            :placeholder="$t('wizard.namePh')" placeholder-class="wiz-ph"
            @input="onName"
          />

          <text class="wiz-label">{{ $t('wizard.genderLabel') }}</text>
          <view class="wiz-opts">
            <view class="wiz-opt" :class="{ on: gender === 'male' }" @tap="gender = 'male'" role="button" aria-role="button"><text>{{ $t('wizard.male') }}</text></view>
            <view class="wiz-opt" :class="{ on: gender === 'female' }" @tap="gender = 'female'" role="button" aria-role="button"><text>{{ $t('wizard.female') }}</text></view>
            <view class="wiz-opt" :class="{ on: gender === 'unknown' }" @tap="gender = 'unknown'" role="button" aria-role="button"><text>{{ $t('wizard.skip') }}</text></view>
          </view>
        </block>

        <!-- 第 2 步：年龄 / 品种 / 绝育 -->
        <block v-else-if="step === 2">
          <text class="wiz-en">A LITTLE MORE</text>
          <text class="wiz-label wiz-label-first">{{ $t('wizard.ageLabel') }}</text>
          <view class="wiz-opts">
            <view class="wiz-opt" :class="{ on: age === 'kitten' }" @tap="age = 'kitten'" role="button" aria-role="button"><text>{{ $t('wizard.ageKitten') }}</text></view>
            <view class="wiz-opt" :class="{ on: age === 'adult' }" @tap="age = 'adult'" role="button" aria-role="button"><text>{{ $t('wizard.ageAdult') }}</text></view>
            <view class="wiz-opt" :class="{ on: age === 'senior' }" @tap="age = 'senior'" role="button" aria-role="button"><text>{{ $t('wizard.ageSenior') }}</text></view>
            <view class="wiz-opt" :class="{ on: age === 'unknown' }" @tap="age = 'unknown'" role="button" aria-role="button"><text>{{ $t('wizard.skip') }}</text></view>
          </view>

          <text class="wiz-label">{{ $t('wizard.breedLabel') }}</text>
          <input
            class="wiz-input" :value="breed" maxlength="12"
            :placeholder="$t('wizard.breedPh')" placeholder-class="wiz-ph"
            @input="onBreed"
          />

          <text class="wiz-label">{{ $t('wizard.neuterLabel') }}</text>
          <view class="wiz-opts">
            <view class="wiz-opt" :class="{ on: neutered === 'yes' }" @tap="neutered = 'yes'" role="button" aria-role="button"><text>{{ $t('wizard.neuterYes') }}</text></view>
            <view class="wiz-opt" :class="{ on: neutered === 'no' }" @tap="neutered = 'no'" role="button" aria-role="button"><text>{{ $t('wizard.neuterNo') }}</text></view>
            <view class="wiz-opt" :class="{ on: neutered === 'unknown' }" @tap="neutered = 'unknown'" role="button" aria-role="button"><text>{{ $t('wizard.skip') }}</text></view>
          </view>
        </block>

        <!-- 第 3 步：确认「它记住了」 -->
        <block v-else>
          <text class="wiz-en">GOT IT</text>
          <text class="wiz-title">{{ $t('wizard.doneTitle') }}</text>
          <text class="wiz-sub">{{ $t('wizard.doneSub') }}</text>
          <view class="wiz-card">
            <text class="wiz-card-t">{{ displayName }}</text>
            <view v-if="facts.length" class="wiz-tags">
              <text v-for="(x, i) in facts" :key="i" class="wiz-tag">{{ x }}</text>
            </view>
          </view>

          <!-- 备份换机前置（B0）：数据只在这台手机里、没有云端 —— 第一次就告诉用户，
               并给一键存一份（不强制：不存也能直接开始） -->
          <view class="wiz-bk">
            <text class="wiz-bk-t">{{ $t('wizard.bkTitle') }}</text>
            <text class="wiz-bk-sub">{{ $t('wizard.bkSub') }}</text>
            <view class="wiz-bk-btn" :class="{ done: bkState === 'done', busy: bkState === 'busy' }" @tap="backupNow" role="button">
              <text>{{ bkState === 'busy' ? $t('wizard.bkBusy') : bkState === 'done' ? $t('wizard.bkDone') : $t('wizard.bkBtn') }}</text>
            </view>
            <text v-if="bkState === 'fail' && bkMsg" class="wiz-bk-err">{{ bkMsg }}</text>
          </view>
        </block>
      </view>
    </view>

    <view class="wiz-acts">
      <view class="wiz-row">
        <view v-if="step === 1" class="wbtn ghost" @tap="skipAll" role="button" aria-role="button"><text>{{ $t('wizard.skipAll') }}</text></view>
        <view v-else class="wbtn ghost" @tap="back" role="button" aria-role="button"><text>{{ $t('wizard.back') }}</text></view>

        <view v-if="step === 1" class="wbtn primary" @tap="next" role="button" aria-role="button"><text>{{ $t('wizard.next') }}</text></view>
        <view v-else-if="step === 2" class="wbtn primary" @tap="next" role="button" aria-role="button"><text>{{ $t('wizard.next') }}</text></view>
        <view v-else class="wbtn primary" @tap="finish" role="button" aria-role="button"><text>{{ $t('wizard.doneGo') }}</text></view>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * 首启认猫向导（P0-2）。
 *
 * 只写本地：改名 / 性别 / 年龄阶段 / 品种 / 绝育 —— 和档案页写的是同一份 store，不走 server。
 * 「先不填」永远可选：不想填的人可以 0 输入跳过，不拦路。
 */
import { ref, computed } from 'vue'
import { t } from '../../locale'
import { renamePet } from '../../services/store'
import { saveCatProfile, type Gender, type AgeStage, type NeuterStatus } from '../../services/meow-selector'
import { saveFullZip } from '../../services/backup'

const props = defineProps<{ petId: string; initialName: string }>()
const emit = defineEmits<{ (e: 'done', payload: { summary: string }): void }>()

const step = ref<1 | 2 | 3>(1)
const name = ref(props.initialName || '')
const breed = ref('')
const gender = ref<Gender>('unknown')
const age = ref<AgeStage>('unknown')
const neutered = ref<NeuterStatus>('unknown')
/** 向导最后一步「先存一份备份」的状态（本机导出，不联网） */
const bkState = ref<'idle' | 'busy' | 'done' | 'fail'>('idle')
const bkMsg = ref('')

const displayName = computed(() => (name.value || '').trim().slice(0, 12) || props.initialName || t('wizard.nameFallback'))

const facts = computed(() => {
  const arr: string[] = []
  if (gender.value === 'male') arr.push(t('wizard.male'))
  else if (gender.value === 'female') arr.push(t('wizard.female'))
  if (age.value === 'kitten') arr.push(t('wizard.ageKitten'))
  else if (age.value === 'adult') arr.push(t('wizard.ageAdult'))
  else if (age.value === 'senior') arr.push(t('wizard.ageSenior'))
  if (neutered.value === 'yes') arr.push(t('wizard.neuterYes'))
  else if (neutered.value === 'no') arr.push(t('wizard.neuterNo'))
  const b = breed.value.trim()
  if (b) arr.push(b.slice(0, 12))
  return arr
})

function onName(e: any) { name.value = String(e?.detail?.value ?? e?.target?.value ?? '').slice(0, 12) }
function onBreed(e: any) { breed.value = String(e?.detail?.value ?? e?.target?.value ?? '').slice(0, 12) }
function back() { if (step.value > 1) step.value = (step.value - 1) as 1 | 2 | 3 }
function next() { if (step.value < 3) step.value = (step.value + 1) as 1 | 2 | 3 }

/** 落库（幂等）：finish 与「先存一份备份」都要先写进去，备份里才有刚填的档案 */
function persistProfile(): string {
  const nm = displayName.value
  try {
    if (nm && nm !== props.initialName) renamePet(props.petId, nm)
    saveCatProfile({
      name: nm,
      gender: gender.value,
      age: age.value,
      ageSetAt: age.value !== 'unknown' ? Date.now() : undefined,
      neutered: neutered.value,
      breed: breed.value.trim() || undefined,
    })
  } catch { /* 隐私模式下写入失败也不拦用户进聊天 */ }
  return nm
}
function finish() {
  const nm = persistProfile()
  emit('done', { summary: [nm].concat(facts.value).join(' · ') })
}
async function backupNow() {
  if (bkState.value === 'busy' || bkState.value === 'done') return
  bkState.value = 'busy'
  bkMsg.value = ''
  try {
    persistProfile()
    const r = await saveFullZip()
    if (r.ok) { bkState.value = 'done'; return }
    bkState.value = 'fail'
    bkMsg.value = (r.msg === 'NEED_TREE' || r.msg === 'NO_ZIP') ? t('wizard.bkNoNative') : t('wizard.bkFail')
  } catch {
    bkState.value = 'fail'
    bkMsg.value = t('wizard.bkFail')
  }
}
function skipAll() { emit('done', { summary: '' }) }
</script>

<style scoped>
.wiz {
  position: fixed;
  top: 0; left: 0; right: 0; bottom: 0;
  z-index: 10001;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  background: var(--paper);
  color: var(--ink);
}
.wiz-scroll {
  flex: 1 1 auto;
  min-height: 0;
  width: 100%;
  box-sizing: border-box;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  padding: 44rpx 44rpx 40rpx;
}
.wiz-inner { width: 100%; max-width: 620rpx; margin: 0 auto; }

.wiz-bars { display: flex; margin-bottom: 40rpx; }
.wiz-bar {
  flex: 1; height: 6rpx; margin-right: 10rpx; border-radius: 6rpx;
  background: var(--line);
}
.wiz-bar:last-child { margin-right: 0; }
.wiz-bar.on { background: var(--rust); }

.wiz-en {
  display: block;
  font: 600 11px/1 var(--mono);
  letter-spacing: 3rpx;
  color: var(--rust);
}
.wiz-title {
  display: block;
  margin-top: 14rpx;
  font: 700 26px/1.35 var(--serif);
  color: var(--ink);
}
.wiz-sub {
  display: block;
  margin-top: 14rpx;
  font: 400 14px/1.75 var(--sans);
  color: var(--muted);
}
.wiz-label {
  display: block;
  margin: 38rpx 0 16rpx;
  font: 600 15px/1.4 var(--serif);
  color: var(--ink);
}
.wiz-label-first { margin-top: 34rpx; }

.wiz-input {
  width: 100%;
  box-sizing: border-box;
  height: 96rpx;
  padding: 0 26rpx;
  font: 500 17px/1.2 var(--sans);
  color: var(--ink);
  border-radius: 18rpx;
  background: #fff;
  border: 2rpx solid var(--line);
}
.wiz-ph { color: var(--faint); }

.wiz-opts { display: flex; flex-wrap: wrap; }
.wiz-opt {
  box-sizing: border-box;
  flex: 1 1 auto;
  min-width: 150rpx;
  min-height: 84rpx;
  margin: 0 14rpx 14rpx 0;
  padding: 14rpx 20rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  border-radius: 999rpx;
  background: rgba(255, 255, 255, .62);
  border: 2rpx solid var(--line);
  font: 500 15px/1.35 var(--sans);
  color: var(--ink);
}
.wiz-opt.on {
  color: var(--rust-deep);
  background: rgba(169, 80, 47, .10);
  border-color: var(--rust);
  box-shadow: inset 0 0 0 2rpx var(--rust);
  font-weight: 600;
}

.wiz-card {
  margin-top: 36rpx;
  padding: 34rpx 30rpx;
  border-radius: 22rpx;
  background: #fff;
  border: 2rpx solid var(--line);
  box-shadow: 0 12rpx 34rpx rgba(120, 84, 48, .08);
}
.wiz-card-t {
  display: block;
  font: 700 26px/1.3 var(--serif);
  color: var(--ink);
}
.wiz-tags { display: flex; flex-wrap: wrap; margin-top: 16rpx; }
.wiz-tag {
  margin: 0 12rpx 12rpx 0;
  padding: 8rpx 20rpx;
  border-radius: 999rpx;
  background: rgba(243, 238, 228, .9);
  border: 2rpx solid var(--line);
  font: 500 14px/1.4 var(--sans);
  color: var(--ink);
}

.wiz-bk {
  margin-top: 22px;
  padding: 18px 18px 16px;
  border-radius: 18px;
  background: rgba(255, 255, 255, .62);
  border: 2rpx solid var(--line);
}
.wiz-bk-t { display: block; font: 600 15px/1.4 var(--serif); color: var(--ink); }
.wiz-bk-sub { display: block; margin-top: 6px; font: 400 13px/1.65 var(--sans); color: var(--muted); }
.wiz-bk-btn {
  margin-top: 14px;
  min-height: 84rpx;
  box-sizing: border-box;
  padding: 12rpx 20rpx;
  border-radius: 999rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  font: 600 15px/1.3 var(--serif);
  color: var(--rust-deep);
  background: rgba(169, 80, 47, .08);
  border: 2rpx solid rgba(169, 80, 47, .32);
}
.wiz-bk-btn.done {
  color: var(--muted);
  background: rgba(33, 30, 26, .04);
  border-color: var(--line);
}
.wiz-bk-btn.busy { opacity: .7; }
.wiz-bk-btn:active { opacity: .8; }
.wiz-bk-err { display: block; margin-top: 10px; font: 400 12px/1.5 var(--sans); color: var(--rust-deep); }

.wiz-acts {
  flex: 0 0 auto;
  width: 100%;
  box-sizing: border-box;
  padding: 20rpx 44rpx calc(24rpx + env(safe-area-inset-bottom));
  background: var(--paper);
  border-top: 2rpx solid var(--line);
}
.wiz-row {
  display: flex;
  width: 100%;
  max-width: 620rpx;
  margin: 0 auto;
}
.wbtn {
  flex: 1;
  box-sizing: border-box;
  min-height: 92rpx;
  padding: 12rpx 8rpx;
  border-radius: 999rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  font: 600 15px/1.3 var(--serif);
}
.wbtn + .wbtn { margin-left: 16rpx; }
.wbtn.ghost {
  flex: 1 1 0;
  color: var(--muted);
  border: 2rpx solid var(--line);
  background: transparent;
}
.wbtn.primary {
  flex: 2 1 0;
  color: var(--paper);
  background: var(--rust);
}
.wbtn:active { opacity: .84; }

@media (min-width: 600px) {
  html:not(.pc-h5-frame) .wiz-inner,
  html:not(.pc-h5-frame) .wiz-row { max-width: 720px; }
}
</style>
