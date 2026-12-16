#!/bin/bash
# 把「猫言猫语」作为普通 APP 图标放到模拟器桌面
#
# 背景：Pixel Launcher 装完第三方应用只放进「应用抽屉」，桌面不自动出现图标。
# 做法：打开抽屉 → 长按图标（还没弹菜单时）→ 直接拖到桌面缩略图上松手。
#
# 注意：不要用「Add to home screen」。那是 pinned shortcut，
#      桌面会显示成白色卡片底、菜单里多一项 Remove，和正常 APP 图标长得不一样。
#      从抽屉拖出来的才是 launcher 引用的真实图标，可随意拖动/删除。
#
# 坐标按 1080x2400 / 420dpi 写死。换分辨率要改下面几处。

set -e
export PATH="$PATH:/c/Users/Administrator/AppData/Local/Android/Sdk/platform-tools"
ADB=adb

ICON_X=932; ICON_Y=2046        # 抽屉里最后一格的图标
DROP_X=620; DROP_Y=740         # 松手位置（决定落在桌面第一行第几列）

$ADB shell input keyevent KEYCODE_HOME
sleep 1

# 打开应用抽屉
$ADB shell input swipe 540 1900 540 400 250
sleep 2.5

# 长按但要抢在上下文菜单弹出之前（约 0.4s）开始移动，
# 这样才进入「拖拽」而不是「弹菜单」
$ADB shell input motionevent DOWN $ICON_X $ICON_Y
sleep 0.25
for y in 1960 1870 1780 1690 1600 1500 1400 1300 1200 1100 1000 900 820; do
  $ADB shell input motionevent MOVE $ICON_X $y
  sleep 0.05
done
$ADB shell input motionevent MOVE 800 780
sleep 0.1
$ADB shell input motionevent MOVE $DROP_X $DROP_Y
sleep 0.4

# 松手落地
$ADB shell input motionevent UP $DROP_X $DROP_Y
sleep 2

echo "done"
