# 猫言猫语 · 测试 APK 壳

把 uni-app 的 H5 产物装进一个原生 WebView 外壳，打成一个能直接
`adb install` 的 APK。**不需要 HBuilderX，不需要 DCloud 账号，不需要 gradle。**

用途：在没有真机、也不想走云打包的情况下，把项目装进模拟器验证界面与交互。

---

## 怎么用

```bash
bash build-apk.sh                      # 产出 out/mao-app-test.apk
adb install -r out/mao-app-test.apk    # 装进手机/模拟器
```

或者直接双击 **`打包并安装.bat`**（构建 → 查设备 → 安装 → 映射端口 → 启动）。

装上之后想让它真的会聊、会说话，另开两个窗口跑电脑上的服务：

```bash
node ../local-llm-server.js   # 端口 8788，本地小模型
node ../tts-server.js         # 端口 8789，猫化音色
```

模拟器里 `localhost` 指向它自己，所以要先做端口映射：

```
adb reverse tcp:8788 tcp:8788
adb reverse tcp:8789 tcp:8789
```

---

## 三个绕不开的坑（都是实测撞出来的）

### 1. 不能用 `file://` 直接开 index.html

Vite 打出来的资源路径是绝对的（`/assets/index-xxx.js`），`file://` 下会解析到
文件系统根目录 → 白屏。而且 `file://` 的 origin 是 `null`，localStorage 受限，
引擎配置和猫记忆会丢。

做法：注册虚拟域名 `http://app.local/`，在 `shouldInterceptRequest` 里从 assets 读盘。
绝对路径能正常解析，origin 也正常。

### 2. `aapt2` 在 Windows 上把 assets 路径写成反斜杠

`aapt2 link -A assets` 产出的 APK 里条目名是 `assets/www\assets\x.js`，
而 Android 的 `AssetManager` 只认 `/`，装上去就是"文件找不到"直接白屏。

做法：`aapt2 link` 不带 `-A`，改用 `repack.py` 自己把 assets 写进 zip（正斜杠）。

### 3. Android 16 上键盘直接盖住输入框

`adjustResize` 在 Android 15 起被 edge-to-edge 削弱，**Android 16 (API 36) 连
opt-out 都取消了**。实测：键盘弹出后连页面都不动一下，输入框完全被埋。

做法：`setDecorFitsSystemWindows(false)` + 监听 `WindowInsets.Type.ime()`，
把键盘高度换算成 WebView 的 `bottomMargin`。WebView 真的变矮，页面才会重排。

### 4. 签名证书别放 `build/` 里

`build-apk.sh` 每次会 `rm -rf build`，证书跟着没了 → 下次签名变了 →
`INSTALL_FAILED_UPDATE_INCOMPATIBLE`。所以 `debug.keystore` 放在工程根目录。

---

## 这个壳能测什么

| 能 | 说明 |
|---|---|
| 全部界面布局 | 真实 WebView 内核，字号/换行/滚动/安全区都是真的 |
| 聊天交互 | 发消息、气泡、署名、情绪、语音条 |
| 键盘让位 | 已修，输入框会顶到键盘上方 |
| 本地模型 | 经 `adb reverse` 连电脑 8788，回复是真模型生成 |
| 语音点播 | 经 8789 合成 mp3 再播，点一下听、再点停 |
| 数据持久化 | localStorage / IndexedDB 在 `http://app.local` 下正常 |
| 路由与返回键 | hash 路由，返回键先退页面再退 App |

## 这个壳测不了什么

| 不能 | 原因 |
|---|---|
| `plus.*` 原生 API | 没有 App-Plus 运行时（项目里只用了 1 处注释，影响很小） |
| 端侧 1.5B 模型 | 需要 `nativeplugins/DeviceLLM` 的 UTS 插件，仓库里没有 |
| `speechSynthesis` | Android WebView 不暴露这个 API（已用 8789 服务绕开） |
| 真实摄像头画面 | 模拟器是 `virtualscene` 虚拟场景，不是真猫 |
| 上架合规 | 这不是正式包，正式包仍要走 HBuilderX + App-Plus |

---

## 调试

壳里开了 WebView 远程调试，可以直接用 Chrome DevTools 或 CDP 精确操作：

```bash
PID=$(adb shell pidof com.maoyan.maoyu)
adb forward tcp:9333 localabstract:webview_devtools_remote_$PID
# 浏览器打开 http://localhost:9333
```

`tests/_cdp-box.mjs` 可以按选择器拿元素的屏幕坐标（省得按截图猜像素）：

```bash
node ../tests/_cdp-box.mjs ".send-inline"
```

---

## 文件说明

```
AndroidManifest.xml            清单：minSdk 24 / targetSdk 34（避开强制 edge-to-edge）
res/values/strings.xml         应用名
res/drawable-*dpi/             自适应图标前景（透明底、猫缩到 108dp 的 46%）
res/mipmap-*dpi/               旧式方图 / 圆图（API 25 及以下兜底）
res/mipmap-anydpi-v26/         自适应图标声明（background=米色，foreground=上面那张）
make_icon.py                   从原图一键重生成上面所有尺寸 + icon-preview.png
java/com/maoyan/maoyu/MainActivity.java   壳本体：拦截请求、键盘让位、调试开关
java/com/maoyan/maoyu/BackupStore.java    备份桥：写文档目录 + 系统选择器读回
java/com/maoyan/maoyu/SelfieCamera.java   前置相机：人猫同框，Camera1 + TextureView
assets/www/                    H5 产物（构建时自动从 app-new/dist/build/h5 同步）
repack.py                      绕开 aapt2 反斜杠，把 assets + dex 写进 APK
build-apk.sh                   一条命令打完
打包并安装.bat                 构建 + 安装 + 端口映射 + 启动
```

## 换图标

```bash
python make_icon.py     # 重生成各密度图标 + icon-preview.png（圆/方圆/方 三版预览）
bash build-apk.sh       # 重新打包
```

`make_icon.py` 顶部的 `SRC` 指向原图，`SUBJECT_H = 0.46` 是猫占画布的高度比例。

两个尺寸陷阱（都踩过）：

- **不能直接贴原图**。自适应图标只有中间 72dp 可见，原图里猫占满整张，耳尖与胡须会被裁。
- **不能按底色泛洪去背**。猫身 (247,238,218) 和米色底 (228,216,195) 只差二十几个色阶，
  容差大一点身体就没了，小一点右上角会留一块渐变亮斑，且这块亮斑连着猫身、连通块删不掉。
  脚本里改成「以黑色描边为墙」从四边泛洪，描边把身体封住，出来是干净的。

另外桌面图标外面出现一圈彩色描边（模拟器上是黄圈）**不是图标的问题**，
那是 Pixel Launcher「最近使用」推荐位的装饰；重启后同一个位置换成别的 App，也带圈。

## 桌面没有图标怎么办

Pixel Launcher 装完第三方应用**只放进应用抽屉**，不会自动往桌面放快捷方式。
清过桌面数据、或卸载重装之后，桌面就只剩系统自带的几个。

```bash
bash tools/放到桌面.sh
```

脚本做的事：打开抽屉 → 长按图标 → **拖**到桌面缩略图上松手。

关键在时序：长按约 0.4 秒后会弹出上下文菜单，一旦菜单出现就拖不动了。
所以按下后 0.25 秒就要开始移动，进入拖拽而不是弹菜单。
屏幕分辨率变了要改脚本顶部的 `ICON_X/Y`、`DROP_X/Y`。

⚠️ **不要用长按菜单里的「Add to home screen」**。那创建的是 pinned shortcut：
桌面显示成白色卡片底、菜单里多一项 `Remove`，和正常 APP 图标不一样，容易被当成"固定项"。
从抽屉拖出来的才是 launcher 引用的真实图标，能随意拖动、随意删除。

另：dock 里那个猫图标如果带一圈黄色描边，那是 Pixel Launcher 的「最近使用」建议位，
会随使用自动换，不是我们固定上去的，也删不掉。

> 教训：调试图标时不要 `adb uninstall`，那会连应用数据一起清掉（聊天记录、宠物档案全没）。
> 只想换图标就 `adb install -r` 覆盖装。

---

## 数据备份：卸载之后怎么把猫找回来

卸载 App 会连 `/data/data/<包名>`、`Android/data/<包名>`、`Android/media/<包名>`
一起删掉（这三个都是实测确认过的），所以备份只能放在**公共文档目录**：

```
/sdcard/Documents/猫言猫语/猫言猫语备份-MMDD-HHmm.json
```

写入方式按系统版本分两路（`java/com/maoyan/maoyu/BackupStore.java`）：

| 系统 | 方式 | 需要权限 |
|---|---|---|
| Android 10+（API 29） | MediaStore.Files + `RELATIVE_PATH` | 不需要 |
| Android 9 及以下 | 真实文件路径 | `WRITE_EXTERNAL_STORAGE` |

### 为什么重装后还要用户点一下

Android 11 起，App 通过 MediaStore 只能看见**自己写进去的**文件。
卸载之后那份 json 的主人变成"无主"（`owner_package_name=NULL`），
新装的进程查不到、也打不开——不是路径问题，是系统层面的隔离。
所以能做的是：

- 同一次安装内 / 只清数据没卸载 → `NativeBackup.load()` 直接读回，全自动；
- 卸载重装 → 首启空状态给一个「之前用过？从手机备份找回 ›」，
  点一下走系统文件选择器（`ACTION_OPEN_DOCUMENT`，`EXTRA_INITIAL_URI`
  直接把用户带到 `Documents/猫言猫语`），选完文件立刻恢复。

想要真正的零点击还原，只有整包恢复这一条路：`android:allowBackup` 交给
Google / 厂商云备份（本机没登账号，测不出来）。

### 两个踩过的坑

1. **先读本地再开选择器 = 按钮像坏的**。
   `NativeBackup.load()` 在重装后必然返回空，先调它会让整条流程卡在那里，
   表现就是"点了没反应"。必须先开选择器，失败再回落到静默读取。
2. **同一个名字写第二次会变成 `xxx (1).json`**。
   旧文件无主后删不掉，`insert` 时系统自动改名。所以读文件不能按精确名字查，
   要按前缀（`猫言猫语备份%`）+ `DATE_MODIFIED DESC` 取最新那份，
   写入则先找自己那份覆盖，找不到再插新的。

另外首页空状态里那个按钮必须放在 `.empty-hint` **外面**：那个容器是
`pointer-events:none` 的纯文字层，里面的可点元素在 WebView 里收不到真实触摸
（`element.click()` 能触发，手指点不行，很容易被骗过去）。

### 多版本：只有一份备份是不够的

主备份是一份**滚动覆盖**的文件。它保证"手上总有一份最新的"，但有个致命缺口：
写进去的如果已经是坏数据（清空记录、导入错文件、把猫名改成乱码），
下一次自动落盘就会把唯一那份好备份一起盖掉，用户没有退路。

所以另开一个目录留历史版本，和主备份分开、互不覆盖：

```
/sdcard/Documents/猫言猫语/版本/周备份-YYYYMMDD.json        保留 4 份
/sdcard/Documents/猫言猫语/版本/恢复前-YYYYMMDD-HHmm.json   保留 3 份
```

| 类型 | 什么时候写 | 保留 | 用处 |
|---|---|---|---|
| `周备份-` | 每次落盘顺手检查，距上次归档 ≥7 天才写一次 | 4 份（约一个月） | 这周发现数据不对，退回上几周 |
| `恢复前-` | 点「恢复这段」/选文件之前的最后一刻 | 3 份 | 选错文件、导入空备份，能把刚才那份找回来 |

- 同一周重复触发只覆盖当周那个文件（名字就是日期），不会堆一堆副本。
- 清理由 `BackupStore.pruneVersions()` 做：按 `DATE_MODIFIED DESC` 排序，
  超出的直接 `delete`。卸载前留下的旧文件不归本进程管，删不掉——留着也无害。
- 前端判断放在 `maybeArchive()`，`backup.ts` 里。钩在最便宜的时机（每次落盘后读一个
  时间戳），真正写文件一周最多一次；老用户升级上来首启会补一份，不用等下周。

### 换机 / 云备份：allowBackup 光打开是没用的

数据全在 WebView 的 localStorage，实际路径是
`/data/data/<包名>/app_webview/Default/Local Storage/`。
它不在 `files/`、`databases/`、`shared_prefs/` 这几个系统默认备份的域里 ——
只写 `android:allowBackup="true"`，换机工具搬过去的是一个**空壳**。

所以显式给了两份规则（`res/xml/`）：

| 文件 | 生效版本 | 内容 |
|---|---|---|
| `backup_rules.xml` | Android 6–11 | 含整个 `root`（app 根目录），排掉 `cache/`、`code_cache/` |
| `data_extraction_rules.xml` | Android 12+ | 同上，分 `cloud-backup` 与 `device-transfer` 两段 |

云端能不能真的恢复，取决于用户有没有登录 Google/厂商账号、有没有开备份，
这一层 App 控制不了，也不该向用户承诺。真正可靠的那条路仍是本机 Documents 里那份。

### 七天没备份的提醒：为什么比的是"手动备份"

聊天每改一次数据就自动落盘一次，`cat_backup_at_v1` 因此永远是"刚刚"，
拿它算"多久没备份"永远算不出来。所以前端另记了一个 `cat_backup_manual_v1`：

| 键 | 谁写 | 用途 |
|---|---|---|
| `cat_backup_at_v1` | 每次自动/手动落盘 | 卡片上"自动备份最近一次" |
| `cat_backup_manual_v1` | 点「立即备份到手机」、或复制出备份文本 | 七天提醒的计时起点 |
| `cat_backup_nag_v1` | 首页显示过提醒后 | 七天内的静默期 |

- 提醒只在对话页顶部出现一条，`top: calc(var(--head-h) + 10rpx)`，
  挂在页眉下沿（页眉那一段被聊天流占用，写死像素会压到字幕和切边上）。
- 点条子 → `localStorage.cat_bk_focus_v1` 留标记 → `switchTab` 到设置页，
  设置页 `onShow` 读标记并 `scroll-into-view="card-backup"`，不用用户自己找。
- `cat_backup_nag_v1` / `cat_backup_at_v1` / `cat_backup_manual_v1` 三个键
  都从自动备份触发链里排除了，否则"记一笔提醒"会顺手刷新备份时间，
  提醒就永远出不来。
- 条子显示过就把天数记在**模块变量**里（不是组件 ref）：`markNagShown()` 一写盘，
  下次再算就是 `need=false`，而 H5 冷启动可能先 `onShow` 再重建组件 ——
  存 ref 里会被清零，条子闪一下就消失（实测过）。

### 对话页顶部：为什么聊天流要滚到屏幕顶边

最早是"给聊天区留出页眉高度（`--chat-top`），气泡不进页眉"。问题在于可滚区的顶边
落在屏幕中间，最早那条消息会被裁在那条线上，而线上面是一大片空背景 ——
半条气泡悬在空白里，看着像界面坏了。试过的修补：

| 做法 | 结果 |
|---|---|
| 加 `padding-top` 让位 | 裁切线还在屏幕中间，只是下移 |
| 给滚动区加 `mask-image` 渐隐 | 渐隐带横跨可视区顶部 100px，把**本来就完整**的气泡首行也弄淡了 |
| 加不透明遮罩 | 只能遮线上方，线下方那半条照样露着 |
| **可滚区顶边挪到屏幕外 + 页眉底衬盖住** | 采用 |

现在的结构：`.topbar` 改成绝对定位，`.chat-area` 是页面里第一个流内元素，
天然从屏幕顶边起；`.head-veil`（米色玻璃 + 24rpx 模糊）压在 `0 ~ --head-h` 那一段上，
它下面再续 26px 的渐变雾化（`::after`），被裁掉的那半行字是"化"进页眉的，
而不是一刀切断。任何滚动位置，被裁掉的那半条都藏在页眉里，
屏幕上不会出现悬空的残段。

`.head-cap`（SUBJECT 字幕）因此从 `.cam` 里挪到了 `.page` 直下：
`.cam` 的层级在底衬下面，字幕留在里面会被底衬盖掉。

### 对话页去掉系统标题栏：那块"白框"是怎么来的

用户报"这儿的白框太大了，现在都是全屏手机，这样效果不好"。截图里屏幕最顶上有一块
比页面主体亮一档的矩形带 —— 它不是页面画的：

- 壳里 WebView 通过 `topMargin = 状态栏高度` 让位，状态栏自己刷的是 `PAPER (#f3eee4)`；
- 状态栏下面紧接着是 uni 的 H5 导航栏，背景同样是 `#f3eee4`，标题「对话」；
- 两块同色连成一条 ≈95px 的硬边矩形，而页面主体是 `#f6f1e6`（纸色 + 一层窗光），
  差三级，肉眼刚好能看出边界 —— 就是那块"白框"。

做法：

1. `pages.json` 里对话页加 `"navigationStyle": "custom"`，导航栏整块消失。
   标题本来就和底部 tab「对话」重复，删掉没有信息损失。
2. `--head-h` 从 `safe-top + 172rpx` 收到 `160rpx`，`.topbar` 顶部内边距 8→18rpx
   （导航栏没了，这 8rpx 原本是给导航栏底边留的缝，现在要紧贴状态栏下方呼吸）。
   `.head-cap` 跟着落到 116rpx，`.bk-nag` / `.chat-inner` 的顶部内边距都消费 `--head-h`，自动跟随。
3. `MainActivity` 里状态栏单列一个 `STATUS = #f6f1e6`：页面最顶就是取景画面，
   状态栏还刷 `#f3eee4` 会在最上面留一条深一点的横带 —— 换色后整块无缝。
4. 顶部总高从 ≈190px（状态栏 42 + 导航栏 44 + 页眉 90）降到 ≈104px，
   第一屏能多放一条消息。

其余四个 tab 页（记录 / 档案 / 百科 / 设置）暂时仍用系统标题栏 —— 它们的页内结构
各自成体系（REMINDERS 区块头、猫卡片、hero、ENGINE 卡），去标题栏要单独重排顶部，
不在这次改动范围内。

### 前置相机：为什么绕开 getUserMedia

需求是「客户和猫同框」——点对话页的 📷 直接进前置取景，拍完落进「美好瞬间」。
最先想到的是网页侧 `getUserMedia({ video: { facingMode: 'user' } })`，但它在这个壳里根本不存在：

```js
location.origin              // "http://app.local"
isSecureContext              // false
navigator.mediaDevices       // undefined
```

`app.local` 不是安全上下文（http、非 localhost），Chrome 直接不注入 `mediaDevices`。
换 https 自签证书、或改用 `WebViewAssetLoader` 都能解，但代价远大于写一个拍照页。
`uni.chooseImage` 也不行：它唤起系统相机，默认后置，且没有指定镜头的参数。

于是有了 `SelfieCamera`：

| 环节 | 做法 |
|---|---|
| 取景 | Camera1（`android.hardware.Camera`）+ TextureView，默认前置，右上角 ⇄ 切后置 |
| 变形 | `setDisplayOrientation` 转正后，再按「转正后的宽高比」做一次 center-crop（`Math.max(vw/bw, vh/bh)`），够大的一维顶满、另一维溢出被裁 |
| 镜像 | 前置预览在 matrix 末尾补 `postScale(-1, 1)`，自拍看到的和镜子里一样；JPEG 也按同样规则镜像 |
| 落地 | JPEG 先 `inSampleSize` 缩到长边 1600、质量 88，写进 `cache/shots/shot-<毫秒>.jpg` |
| 回传 | 页面通过 `http://app.local/__shot/<名字>` 读图 —— `shouldInterceptRequest` 直接吐文件流，同源，`<image>` 和 `fetch` 都能用 |
| 收尾 | 每次快门顺手清七天前的临时件（档案页头像存的就是这里的 URL，清太早会变破图） |

桥接只有两个方法：`NativeCam.open()`（返回 false = 这台设备没摄像头，页面回退系统相机）、
拍完由壳调 `window.__onSelfie(url)`，取消调 `window.__onSelfieCancel()`。
JS 侧 `captureSelfie()` 用 Promise 等回调，取消就返回 null，**不会**再弹一次系统相机。

拍完不是把照片塞回背景（那样会被气泡整块压住，等于没拍到），
而是浮一层全屏预览（`.shot-layer`，62vh 居中、点任意处收起），先让人看清这张同框照。

为什么用被标了 deprecated 的 Camera1：这个壳是手写 javac + d8 打包，没有 gradle，
Camera2 的 session / request 样板太多；Camera1 代码量只有四分之一，至今仍在所有主流 ROM 上。
真遇到彻底移除它的设备，`open` 会失败 → `fail()` 提示后 cancel → 页面回退系统相机，不会白屏。
