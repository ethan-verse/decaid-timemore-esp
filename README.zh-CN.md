# 泰摩 BLACK MIRROR ESP / TES015 的 Decaid 插件

版本：0.3.0，新增跟随咖啡机休眠时发送 ESP 熄屏／休眠指令；保留自动穿透和皮肤双计时周期标识。Mac + ESP 实物两次确认熄屏，Android 自动跟随完整流程仍待验收。

仓库：https://github.com/ethan-verse/decaid-timemore-esp

发布：https://github.com/ethan-verse/decaid-timemore-esp/releases/latest

完整安装、更新和验收步骤见 [安装指南](docs/INSTALL.zh-CN.md)。

模式切换继续手动；自动穿透和休眠跟随已实现，见
[后续功能清单](docs/ROADMAP.zh-CN.md)。

这是独立蓝牙秤驱动，不需要修改 Decaid、Streamline 或已有中文版皮肤。
Decaid 负责扫描、连接、连接角色、休眠断开及恢复策略；插件负责 TES015 协议。
不依赖 Mac 上的 Python 采集程序。安装后平板直接连接秤。

## 安装与选择

1. 使用支持 `transport.ble` / `host.devices.bindDriver` 的 Decaid。当前实现以
   Decaid main `ca9c37826ad2a1b42bd0fb4fb490390b4af02d2d` 的官方接口为依据。
   `apiVersion: 1` 本身不能证明某个旧版 Decaid 已具备 BLE 驱动接口。
2. 在 Decaid 原生设置的插件管理中，选择 **Install plugin → GitHub Release**。
3. 仓库输入 `ethan-verse/decaid-timemore-esp`，安装并加载。优先使用此来源，
   以后可检查发布更新。ZIP 安装仍可用，但不追踪 GitHub 更新。
4. 关闭 Mac 采集程序以及其他正在连接秤的 App。开启秤的蓝牙；首次在新设备连接，
   按说明书进入配对状态：侧面拨钮向模式方向保持约 5 秒。不要保持到 10 秒，
   10 秒是恢复出厂设置。普通模式切换只短拨。
5. 在 Decaid 设备管理或皮肤设备面板扫描 `BM-ESP`，选择为萃取秤 / brewing scale。
   连接选择由 Decaid 管理，不在插件里另造自动扫描循环。
6. 先用常规模式验证空秤为零、放杯重量一致、去皮成功，再做下述兼容验收。

包的固定 ID 为 `timemore-esp.reaplugin`；后续更新保留它。发布使用普通 Release，
以便 Decaid 通过 GitHub latest 获取；普通 Release 标识不代表已经通过 Android 验收。
发布须使版本标签与 manifest.version 完全一致，
每个 Release 只放一个 ZIP 资产（校验文件可以另附），ZIP 只含一个顶层插件目录。

## 跟随咖啡机休眠（0.3.0）

1. 更新插件后重载、重连，开启插件设置 **跟随咖啡机休眠 / Sleep with machine**（`sleepWithMachine=true`，默认开启）。
2. Decaid 的秤电源模式应为 **displayOff（关闭显示）** 或 **disconnect（断开）**，不能为 disabled。已核对用户目前为 displayOff，不需要皮肤发送额外命令。
3. 确认 ESP 已作为萃取秤连接。通过中文版 Liquid Aqua 或 Streamline 让机器休眠；等咖啡机实际报告 sleeping 后，Decaid 会关闭秤连接，插件在宿主提供的清理连接里发送 `03/0B`。
4. 秤面熄灭。此命令会进入休眠／关机并失去蓝牙连接，**不承诺保留蓝牙或远程唤醒**。再次使用时轻触秤面或短按实体键唤醒，再让 Decaid 按原首选秤策略重连；不自动改变秤模式。

插件只在主动断开时读取 `GET http://localhost:8080/api/v1/machine/state`，要求快照有有效时间、距当前最多 5 秒（向未来最多容忍 2 秒）且 `state.state=sleeping`。读取最长等 1.2 秒；失败、过期、清醒或正在萃取均不发送，读取迟到也不能关秤。插件卸载、断线、旧会话、缺少清理连接和关闭设置时不发送。

这不是机器状态轮询：自动触发由宿主标准秤电源流程负责，没有额外扫描／重连循环。机器已 sleeping 时手动断开也符合跟随条件；机器清醒时普通断开不会关秤。机器如果已经休眠再加载插件，不会主动寻找秤关机，需要下一次标准断开流程。

状态页 `powerAction.outcome` 为 `checking`／`skipped`／`failed`／`sent`。`sent` **只表示命令已写出**；实测 TES015 不回 ACK 就断开，`displayOffConfirmed` 始终为 false，不伪造界面上的物理确认。用户两次目视确认熄屏的协议证据见 [休眠验证记录](docs/SLEEP.zh-CN.md)。

只有安装包和配置更新，不修改咖啡机参数、皮肤、校准值或历史数据。旧用户名来源继续使用 GitHub 跳转，不为改名删除重装。

## 常规 / 意式计时

插件不自动切换模式、不发送配对清除、恢复出厂或关机指令。连接时只订阅通知、设置
重量单位为克并请求电量，不去皮、不启动或复位计时。模式由你在秤上短拨选择。

插件设置 `timerControl` 有三个值；修改后重新加载插件、重连秤：

| 设置 | 行为 |
| --- | --- |
| `decaid`（默认） | 接受 Decaid 的启动、停止、复位计时指令。兼容标准机器计时流程；蓝牙启动直接启动左侧计时，不启动穿透计时。 |
| `scale` | 三个主程序计时指令均拒绝执行，在秤上手动启动和结束计时，适合使用意式穿透功能。重量、流速和去皮仍有效。 |
| `penetration`（新增，需手动选用） | 意式模式下，Decaid 开泵启动秤面中间穿透计时；插件检测到稳定增重后，让中间停止并保留时间、左侧开始萃取计时。常规模式保持普通左侧计时，不自动切换秤模式。 |

### 自动穿透计时的设置与使用

1. 更新插件到 0.3.0。在插件设置中把 `timerControl` 改为 **penetration**，重载插件、重连 ESP。
2. 在秤上手动选择意式模式，放好空杯；沿用 Decaid 的正常去皮流程，不再手动按计时键。
3. 开始萃取：机器预热阶段复位并去皮，机器进入出水阶段后，标准 `startTimer` 启动秤面中间计时。它跟随 Decaid 的实际出水事件，不是点击皮肤按钮的时刻；依赖 Decaid 正常的秤控制流程。
4. 插件确认相对启动时稳定增重达到阈值后，命令秤保留中间时间、启动左侧计时。计时数值由秤产生，不在插件里模拟一个显示时钟。
5. Decaid 停止萃取时停止左侧；尚未落液就取消时，中间计时归零，不记为完成的一杯。已完成记录保持保存。

落液阈值 `penetrationThreshold` 默认 **0.5g**，可选 0.3／0.5／1.0g；还需流速至少 0.2g/s、连续至少 3 个样本且持续至少 200ms，避免一次抖动误触发。它表示**首次稳定增重**，不是光学首滴检测，也不保证与秤上手动按键的内部检测算法完全相同。更改后同样重载、重连。

此扩展仅在已实测的 **TES015 / v1.0.2** 启用。插件读取并核对当前模式、固件，要求成功响应和状态回读；未知固件、未知模式、未去皮、超载或设备不确认时报告错误，不静默启动错误的左侧计时。已在穿透／萃取时重复启动不会重置；自动计时期间拒绝迟到的去皮，防止清掉已落入的液体重量。

Mac 使用实际插件 JS 与 BLE 实物转接验证：用户确认中间 **11s**、左侧 **12s**，原始通知与保存记录一致，重量 **46.8g**。这验证了协议和插件逻辑，不等于 Android 中 Decaid 的实际萃取验收。官方 Streamline 和中文版 Liquid Aqua 都通过标准秤接口调用，无须修改皮肤。

Decaid 萃取流程会自动重置、启动秤计时。在 `scale` 设置下，这些操作将报告计时
由秤控制，主程序会记录命令失败；当前 Decaid 源码捕获这些计时错误而不因此中断
萃取。机器自身的萃取时钟仍由机器维护。不要把秤上左侧时间、穿透时间和机器总时间
当成同一个计时值。去皮仍会执行，因此应在机器准备和去皮完成后、实际开泵时手动
启动穿透计时。实际机器预热、去皮时机仍须在 Android 上验收。

## 两套皮肤

- 已维护中文版：`ethan-verse/liquid-aqua-skin` 的 `feat/simplified-chinese`，
  检查时提交为 `7253a45`。
- 官方 Streamline：`decentespresso/streamline-js`。

普通重量、连接状态、流速通过同一标准 `/ws/v1/scale/snapshot` 接口提供。
去皮经标准 `/api/v1/scale/tare`，计时经标准 `/api/v1/scale/timer/...`。
插件发布的是 `weight`、`flow`、`battery`、`timerMs`；Decaid 控制器转换成皮肤消费的
`weightFlow`、`timerValue` 等字段，不是让皮肤直接读取驱动内部字段。
宿主采样时间 token 原样随单次发布传递，不用 JS 当前时间伪装采样时间。

独立穿透时间不是标准 Scale 字段，不会强塞进标准 WebSocket。
插件本身不会修改两套皮肤的主界面；未更新皮肤时不会自动多出穿透计时数字。
配套中文版 Liquid Aqua 1.261.1-zh.7 会读取本插件 0.2.1 的 `cycle` 扩展字段，
只为当前 ESP 萃取秤显示穿透／总时间，并隔离上一杯数据。其他皮肤仍可使用标准接口。
在插件“打开”页面查看扩展数据和最近 100 条秤端记录：

`http://<平板IP>:8080/api/v1/plugins/timemore-esp.reaplugin/ui`

原始 JSON：

`http://<平板IP>:8080/api/v1/plugins/timemore-esp.reaplugin/status`

记录在已验证的意式结束状态保存，自动清零不删除；它们是独立秤端记录，
`shotId` 为 null，**没有声称已经关联到 Decaid 萃取记录**。持久化要求宿主支持
storage protocol 2；如不支持或保存失败，诊断页会显示 `storageError`。
读取历史失败时不会用空历史覆盖已有数据。

刚连接时模式可能显示 unknown；`penetration` 在执行计时前主动读取模式与固件。
其他策略继续仅使用通知更新模式，不为连接动作额外切换或启动计时。

## 已有证据与验证边界

实物为 `BM-ESP / TES015 / v1.0.2`。官方 TIMEMORE 基本协议和本机采集相互核对。
Mac 上已验证连接、实时正负重量、去皮、启动/停止/复位计时和重新连接。
采集脚本保存了 6,626 条真实通知，包含 6 秒穿透、12 秒萃取、63.2g 的完整测试，
随后自动清零，以及常规 / 意式往返切换。

`test/fixtures/tes015-v1.0.2.json` 只含通知字节和时间，不含设备标识或账户。
JS 驱动回放全部数据，覆盖粘包、分包、CRC 错误恢复、负重量、样本 token 单次使用、
模式识别、双计时结束保存、重置后保留历史、重连后的旧回调隔离、四设备独立状态、
连接失败/静默、手动计时策略和只读诊断接口。
另外执行两套皮肤真实消费回调的隔离测试；不是只验证自己重写的消费代码。

**尚未做：** 将本插件放入 Android 的 Decaid 实际运行，真实 BLE 恢复和休眠唤醒，
真实机器按目标重量停止、两套完整皮肤端到端流程。本机没有 Flutter SDK，
没有运行 Decaid Dart/Flutter 测试；Node 测试不替代宿主或 Android 验收。

Android 验收请在两套皮肤分别完成：

1. 扫描并选为萃取秤，0g、负重、放杯重量与秤面一致。
2. 去皮，换皮肤后仍使用同一秤；原始重量没有额外倍率。
3. 默认 `decaid` 设置启动/停止/复位计时；目标重量停止首次需看守实测。
4. `scale` 设置，机器准备完成后手动开始穿透计时；6s/12s 一类试验与诊断历史一致。
   `penetration` 设置不按秤上计时键，检查机器出水启动中间、落液自动切换、停止保留，
   未落液取消归零；两种策略分开验收。
5. 秤先开/后开、断线重连、机器休眠唤醒，错误与恢复均由 Decaid 正常处理。
6. 自动清零、重载插件后，已完成的秤端记录仍能读取。

对通知静默采用暂定 3 秒截止；正常采集约 10Hz。超时只向宿主报告断开，
由 Decaid 决定恢复，不在插件中自行抢占秤。CRC 严格按本机固件验证，
其他型号或固件需单独验证，不匹配 Dot 和匿名 FFF0 设备。

## 开发

```sh
node --test test/*.test.mjs
python3 scripts/package.py
```

无运行时 npm 依赖，插件文件可直接装入支持 BLE 驱动的 Decaid。
协议来源：TIMEMORE-COFFEE/open-scale-protocol；宿主契约：decentespresso/decaid
的 doc/Plugins.md、PluginScale 与 ScaleController；皮肤摘录来源和 SHA256
在 test/fixtures/skin-consumers.json。没有复制未授权的 Dot 插件源码。
代码及测试以 GPL-3.0-or-later 发布；见 LICENSE。
