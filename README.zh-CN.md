# 泰摩 BLACK MIRROR ESP 的 Decaid 插件

[English](README.md) · **简体中文** · [한국어](README.ko.md)

为 **TIMEMORE BLACK MIRROR ESP / TES015** 提供蓝牙萃取秤驱动，广播名称为 `BM-ESP`。
当前版本 **0.3.0**，使用 Decaid 标准秤接口，适配官方 Streamline 和已维护的简体中文 Liquid Aqua。

- 项目仓库：[ethan-verse/decaid-timemore-esp](https://github.com/ethan-verse/decaid-timemore-esp)
- 发布下载：[最新 Release](https://github.com/ethan-verse/decaid-timemore-esp/releases/latest)
- GitHub Release 安装来源：`ethan-verse/decaid-timemore-esp`
- 固定插件 ID：`timemore-esp.reaplugin`

## 功能一览

| 功能 | 说明 |
| --- | --- |
| 重量、流速、电量 | 通过标准 Scale 接口报告正负克重、秤端流速及可用电量。 |
| 去皮 | 使用 Decaid 的标准去皮操作。 |
| 三种计时策略 | 机器控制普通计时、秤上手动计时、自动穿透计时，可按使用习惯选择。 |
| 秤面自动穿透计时 | 意式模式下启动中间穿透计时；确认稳定落液后保留中间时间并启动左侧萃取计时。 |
| 双计时数据 | 向兼容皮肤提供穿透时间和本杯周期标识；配套中文版皮肤可显示穿透／总时间。 |
| 历史记录 | 宿主支持 storage protocol 2 时，保存最近最多 100 条已完成的秤端记录，包含穿透、萃取时长和重量。 |
| 跟随机器休眠 | 0.3.0 新增：宿主断开秤时，读取最新机器状态，只有确认 sleeping 才发送已验证的 ESP 休眠／熄屏命令。 |
| 诊断页面 | 只读页面和状态 API 显示连接、计时、历史保存及休眠指令结果。 |

秤的常规／意式模式仍由用户在秤上**手动切换**。插件不控制磨豆机，不自行循环扫描或重连，也没有远程唤醒功能。

## 使用条件与兼容范围

- 已实测硬件为 **BM-ESP / TES015，固件 v1.0.2**，不把其他泰摩型号视为已验证。
- 使用 Decaid 的宿主管理 BLE 驱动接口；休眠集成按 **Decaid 0.9.5** 源码核对。仅有 `apiVersion: 1` 不能证明旧宿主已具备所需接口。
- 两套皮肤都使用标准秤数据。额外穿透读数需要皮肤专门读取插件周期数据；只安装插件不会让所有皮肤自动多一只时钟。
- 蓝牙连接由一个中心设备占用。平板连接前，请断开 LightBlue、手机 App 和 Mac 采集程序。

## 安装与首次连接

1. 打开 Decaid 原生的 **Plugins／插件管理**。
2. 选择 **Install plugin → GitHub Release**。
3. 输入 `ethan-verse/decaid-timemore-esp`，安装发布版，然后加载／启用。
4. 核对名称和版本 **0.3.0**，插件 ID 应为 `timemore-esp.reaplugin`。
5. 开秤并启用蓝牙。首次连接新设备时，按说明书将侧面拨钮向模式方向保持约 **5 秒**后松开，进入配对；不要继续保持到约 10 秒的恢复出厂操作。
6. 在 Decaid 设备页或皮肤设备面板扫描 **BM-ESP**，选择为 **primary／萃取秤**。
7. 先核对平板与秤面重量，再放空杯测试去皮；第一次萃取流程建议用常温水验收。

手动 ZIP 安装应下载附件 `timemore-esp.reaplugin-0.3.0.zip`，不要选择 GitHub 自动生成的 **Source code** 压缩包。
ZIP 快照不追踪 GitHub Release 更新。[更多安装和验收步骤](docs/INSTALL.zh-CN.md)。

## 设置说明

在插件设置中调整，修改后**重载插件并重新连接秤**。

| 设置 | 可选值 | 默认值 | 用途 |
| --- | --- | --- | --- |
| `timerControl` | `decaid`、`scale`、`penetration` | `decaid` | 选择谁控制秤面计时。 |
| `penetrationThreshold` | `0.3`、`0.5`、`1.0` g | `0.5` g | 自动穿透转入萃取时所需的稳定增重，仅 penetration 使用。 |
| `sleepWithMachine` | 开／关 | 开 | 宿主断开秤时，确认机器休眠后允许发送熄屏指令。 |

### 机器控制普通计时：decaid

使用 `timerControl=decaid`，保持原有普通计时方式：Decaid 复位、启动、停止秤的左侧普通计时。
此设置不会自动启动中间穿透计时，也不会改变秤的当前模式。

### 自动穿透计时：penetration

1. 在 ESP 秤上手动选择**意式模式**。
2. 设置 `timerControl=penetration`，首次保留 `penetrationThreshold=0.5`。
3. 重载、重连。提前放好空杯，让 Decaid 的正常准备和去皮流程完成。
4. 在 Decaid 开始萃取。机器发出计时启动操作后，秤面**中间的穿透计时**开始；不要同时手按秤的计时键。
5. 液体产生稳定增重后，插件发送第二条指令：**中间时间停止并保留，左侧萃取计时开始**。
6. 机器停止萃取时，停止左侧并保留穿透值；未落液就取消会复位，不当作完成的一杯保存。

落液判定同时要求：达到设定增重、流速至少 **0.2g/s**，以及至少 **3 个有效样本持续 200ms**。
这是稳定增重判断，不是光学首滴检测；振动和未去皮的杯子会影响边界。
插件核对模式、固件和设备响应；自动计时中拒绝迟到去皮，重复启动不会重置正在走的两只时钟。

若秤仍处于**常规模式**，penetration 策略使用普通左侧计时，不会远程把秤切到意式模式。

### 秤上手动计时：scale

使用 `timerControl=scale`，由你按秤面按键计时。应等机器准备和去皮完成后，在实际开泵时手动启动。
插件会有意拒绝宿主计时操作，因此 Decaid 可能记录计时控制失败；这不等于重量读取失败。
重量和去皮仍走标准接口。希望机器控制时，改用 decaid 或 penetration。

## 跟随咖啡机休眠与再次唤醒

1. 保持插件设置**跟随咖啡机休眠**开启，即 `sleepWithMachine=true`。
2. Decaid 的秤电源模式设为 **displayOff（关闭显示）**或 **disconnect（断开）**，不要选 disabled。
3. 咖啡机清醒时，让 ESP 作为萃取秤保持连接。
4. 在 Streamline 或中文版 Liquid Aqua 点击休眠。等**咖啡机实际确认 sleeping**，Decaid 执行秤断开流程；插件读取最新机器状态后，用宿主提供的清理连接发休眠命令。
5. 秤面熄灭并失去蓝牙连接。再次使用时，**触碰秤面或使用实体按键唤醒秤**，按需唤醒机器，再让 Decaid 按原首选秤策略重连。

**已休眠、断开蓝牙的秤不能靠本插件远程唤醒。** 此命令是休眠／关机，不保证只关闭显示而保留蓝牙。
这项功能无需修改皮肤。关闭 sleepWithMachine 会恢复原来只断开蓝牙、不发送额外休眠命令的行为。

插件要求机器快照有效且最多 5 秒前，向未来最多容忍 2 秒；读取最长等待 1.2 秒。
清醒、正在萃取、读取失败、过期、旧会话或卸载时不发送。机器已经 sleeping 时手动断开也符合跟随条件。
全部已经休眠后再加载插件，不会主动寻找秤关机。[休眠协议、实测记录与边界](docs/SLEEP.zh-CN.md)。

## 诊断与历史数据

在平板打开插件诊断页，或从同一网络设备访问：

```text
http://<平板IP>:8080/api/v1/plugins/timemore-esp.reaplugin/ui
http://<平板IP>:8080/api/v1/plugins/timemore-esp.reaplugin/status
```

- `timerControl`、`mode`、`automaticPenetration`、`cycle`：计时策略、模式和本杯周期。
- `penetrationSeconds`、`brewSeconds`、`lastCompleted`、`history`：秤端的计时与历史。
- `controlError`：设备未确认的计时操作。
- `storageError`：历史加载或保存失败；初次读取失败时不会用空历史覆盖旧数据。
- `powerAction.outcome`：checking／skipped／failed／sent，出现问题时查看对应的 reason、code、error。

`sent` 只表示休眠命令已经写出，**不表示收到了物理熄屏确认**。实测 TES015 v1.0.2 不回 ACK 就断开，因此不会把 `displayOffConfirmed` 伪造为 true。
已完成的记录是独立秤端记录，`shotId` 为 null，尚未声称关联到 Decaid 的萃取历史。

## 更新方法

在 Decaid 插件页选择 **Check for updates／检查更新**，安装新版本后重载并重连。
保持相同插件 ID，不为更新删除插件；宿主正常更新机制应保留原计时设置与管理偏好。
GitHub 账号已改为 `ethan-verse`，旧用户名来源仍可通过 GitHub 跳转，不因改名重装。

## 常见问题

| 情况 | 检查方法 |
| --- | --- |
| 扫不到／连接不上 | 唤醒秤、开启蓝牙、断开其他 App，检查配对与平板蓝牙权限。 |
| 中间计时不启动 | 确认意式模式、penetration 设置、重载重连、杯子去皮，以及 controlError。 |
| 皮肤只显示一只时钟 | 皮肤需专门实现额外读数；标准秤接口兼容不等于自动增加界面。 |
| 机器休眠后秤不熄屏 | 检查插件版本和开关、Decaid 秤电源模式、主秤连接、机器实际状态和 powerAction。 |
| 机器醒来但秤没醒 | 需要先在秤上进行物理唤醒，再检查 Decaid 首选秤重连。 |
| 刚连上 mode 为 unknown | 可能还没收到模式通知；执行穿透控制前驱动会主动读取模式和固件。 |
| scale 策略记录计时错误 | 该策略把计时留给实体秤；要机器计时应换策略。 |

## 验证范围与更多文档

33 项 Node 测试通过，涵盖原始通知回放、穿透控制、休眠保护、旧会话隔离及两套皮肤的真实消费回调摘录。
TES015 v1.0.2 已实测原生双计时和两次休眠；其中一次使用实际插件 JS、Mac BLE 适配器和平板真实只读状态。
这些**不是 Android／Flutter 端到端验收结果**，平板上的完整休眠、重连和萃取流程仍需更新后验证。

- [穿透计时协议与实测](docs/PENETRATION.zh-CN.md) · [休眠协议与实测](docs/SLEEP.zh-CN.md)
- [详细安装指南](docs/INSTALL.zh-CN.md) · [后续功能清单](docs/ROADMAP.zh-CN.md)
- [正式发布流程](docs/RELEASING.zh-CN.md) · [版本说明](docs/releases)
- 公开协议：[TIMEMORE](https://github.com/TIMEMORE-COFFEE/open-scale-protocol)
- 宿主：[Decaid](https://github.com/decentespresso/decaid)
- 皮肤：[Streamline](https://github.com/decentespresso/streamline-js) · [中文版 Liquid Aqua](https://github.com/ethan-verse/liquid-aqua-skin/tree/feat/simplified-chinese)

开发验证：`node --test test/*.test.mjs`，打包：`python3 scripts/package.py`。
许可证：[GPL-3.0-or-later](LICENSE)。
