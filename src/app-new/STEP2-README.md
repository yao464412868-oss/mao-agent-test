# 第 2 步完成说明：uni-app 骨架跑起来了

> 完成日期：2026-11-30
> 状态：✅ H5 版可在浏览器验证；⚠️ 真机 APP 需要 HBuilderX（用户侧安装）

---

## 已完成

1. ✅ 用官方 CLI 创建标准 uni-app Vue3 + TS 工程（在 `app-new/`）
2. ✅ 4 个页面完整 UI（对齐原型设计）：
   - `pages/index/index.vue` — 对话页（摄像头占位 + 动漫气泡 + 转圈 + 按住说话 + 打字输入 + 底部导航）
   - `pages/gallery/gallery.vue` — 记录页（亲密度 + 对话历史）
   - `pages/profile/profile.vue` — 档案页（宠物名字 + 人设 + 情绪）
   - `pages/settings/settings.vue` — 设置页（三引擎切换 + API Key + 定价 + 合规声明）
3. ✅ `pages.json` 路由配置 + `manifest.json`（应用名"猫言猫语"、摄像头/录音权限）
4. ✅ H5 编译成功，产物在 `dist/build/h5/`

**当前数据是假的**（演示模式），第 3 步才接真 AI 和摄像头。

---

## 现在能看什么

H5 预览服务已启动：`http://localhost:8790`

4 个页面可以互相切换（底部导航），对话页有气泡动画演示。

---

## 编译命令

```bash
cd "D:\AI maomijiang\app-new"
node node_modules/@dcloudio/vite-plugin-uni/bin/uni.js build          # H5
npm run build:h5                                                      # 同上（需 npm bin 正常）
```

**踩坑记录**：本机 npm 安装中断导致 `node_modules/.bin/` 没生成、esbuild 的 Windows 二进制缺失。已手动补 `@esbuild/win32-x64@0.20.2` 到 `node_modules/@esbuild/win32-x64/bin/esbuild.exe`，并用 `node .../uni.js build` 绕过 bin 缺失。如果换机器重装，建议完整跑一次 `npm install` 并确保它跑完。

---

## 真机 APP 运行（需要你做）

官方限制：**APP 真机运行和打包必须用 HBuilderX**，CLI 只能编译出资源，不能装到手机。

步骤：
1. 下载安装 HBuilderX（https://www.dcloud.io/hbuilderx.html ，选"App开发版"）
2. 打开 HBuilderX → 文件 → 导入 → 选择 `D:\AI maomijiang\app-new` 目录
3. 手机开开发者模式 + USB 调试，数据线连电脑
4. HBuilderX 菜单：运行 → 运行到手机或模拟器 → 选你的设备
5. 首次运行会自动装"基座 App"到手机，之后代码改动会实时同步

**验收标准**：手机打开 APP，4 个页面能切换，界面正常。

---

## 下一步（第 3 步）

把核心对话搬进 APP：原生插件桥接 llama.cpp + sherpa-onnx。这是最难的一步，见：
- `E:\workbuddyy\宠物对话APP_剩余执行计划.md`
- `D:\AI maomijiang\docs\开源技术选型清单.md`

---

*本文件由第 2 步自动生成。*
