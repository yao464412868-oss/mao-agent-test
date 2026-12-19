<template>
  <AppDialog ref="dlg" />
</template>

<script setup lang="ts">
/**
 * 相机取消保护弹窗（88 号）：
 * 用户拍完/录完没在系统相机里点 ✓ 就返回——占位里其实已有内容时不删，
 * 在对话 / 档案 / 健康记录三页任一调用相机的地方，统一弹这张「保存 / 不要了」。
 * 锁遮罩：只能点按钮，避免连滑/点偏又把弹窗关掉。
 */
import { ref, onMounted, onUnmounted } from 'vue'
import AppDialog from '../app-dialog/app-dialog.vue'
import { t } from '../../locale'
import { registerUnsavedCamHandler, type UnsavedCamKind } from '../../services/moments'

const props = defineProps<{ page: 'index' | 'profile' | 'health' }>()
const dlg = ref<InstanceType<typeof AppDialog> | null>(null)

let off: (() => void) | null = null

onMounted(() => {
  off = registerUnsavedCamHandler(props.page, async (kind: UnsavedCamKind) => {
    const d = dlg.value
    if (!d) return false
    const ok = await d.ask({
      title: t(kind === 'video' ? 'cam.unsavedVideoTitle' : 'cam.unsavedPhotoTitle'),
      content: t('cam.unsavedBody'),
      confirmText: t('cam.unsavedSave'),
      cancelText: t('cam.unsavedDiscard'),
      locked: true
    })
    return !!ok
  })
})
onUnmounted(() => { if (off) { off(); off = null } })
</script>
