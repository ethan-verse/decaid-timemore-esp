# ESP 跟随机器休眠／熄屏

用户于 2026-12-28 授权测试，要求机器确认休眠后 ESP 自动跟随。

## 指令与实物证据

- 实物：BM-ESP / TES015，读取固件为 `v1.0.2`。
- [TIMEMORE 官方协议](https://github.com/TIMEMORE-COFFEE/open-scale-protocol/blob/main/Timemore%20Black%20Mirror%20SCALE%20BLE%20Protocol.md) 的 Power off 为 opcode `03`、command `0B`、空载荷。公开协议表以 DOT 为例，因此另用 ESP 实物确认。
- 完整字节：`A55A030B00006531`，无恢复出厂、清配对或模式切换。
- 第一次协议探测：每条通知先持久化，再发送一次休眠指令；约 0.183 秒后蓝牙断开，用户确认屏幕已熄灭。
- 第二次：运行插件实际 JS，由 Mac BLE 适配器提供清理连接；机器状态通过平板的真实只读 `/api/v1/machine/state` 返回，确认 sleeping 后新代码发出同一指令；用户再次确认熄灭。原始日志中无 `03/0B` ACK。
- 中间一次测试适配器的 Node fetch 因默认浏览器头被平板跨站保护拒绝，插件正确记录失败且没有发出关机。Mac 适配器改用普通只读 HTTP 客户端以匹配宿主请求语义；不是关闭或修改平板保护。
- 仓库脱敏证据：`test/fixtures/tes015-sleep.json`。完整逐条通知在本地忽略目录 `dist/hardware-logs`，不包含在发布包。

## Decaid 0.9.5 的集成

核对用户实际运行提交 `6b7d11b99594198d3a6f699f687684930e38dc3d`：

- [de1_state_manager.dart](https://github.com/decentespresso/decaid/blob/6b7d11b99594198d3a6f699f687684930e38dc3d/lib/src/controllers/de1_state_manager.dart#L568)：机器状态实际变为 sleeping 后，displayOff 调用 scale.sleepDisplay，disconnect 调用 scale.disconnect。
- [plugin_scale.dart](https://github.com/decentespresso/decaid/blob/6b7d11b99594198d3a6f699f687684930e38dc3d/lib/src/plugins/plugin_scale.dart#L223)：现有 disconnectToSleep 走标准断开，而非虚构一个可远程唤醒的显示接口。
- [plugin_ble_bridge.dart](https://github.com/decentespresso/decaid/blob/6b7d11b99594198d3a6f699f687684930e38dc3d/lib/src/plugins/plugin_ble_bridge.dart#L112)：disconnect 回调获得独立清理 GATT 上下文和调用能力。
- [plugin_ble_session.dart](https://github.com/decentespresso/decaid/blob/6b7d11b99594198d3a6f699f687684930e38dc3d/lib/src/plugins/plugin_ble_session.dart#L445)：正常通知和命令权限退役后，宿主在最终断开前仍允许受限清理写入，随后回收。必须用该上下文，不从旧 active.session 发指令。

不声明无法实现的 wakeDisplay，不移除现有 disconnectToSleep，不需要机器控制写入权限，不增加机器轮询或自己的扫描／重连循环。manifest 只增加默认开启的 sleepWithMachine 设置，权限保持不变。

## 保护与显示边界

主动断开时先取消自动计时的迟到控制，只读宿主机器状态，要求 <=5 秒的新鲜时间与精确 sleeping。最多等 1.2 秒，过期、未来异常、错误、清醒、正在萃取、关闭设置或插件卸载时不发。旧会话重连期间或读取迟到不能关掉新会话。

powerAction 记录 checking / skipped / failed / sent，含错误原因和机器快照时间。写入后没有 ACK，不能证明秤面状态；displayOffConfirmed 不伪造为 true。物理熄屏只能由本次用户观察确认。已休眠的 ESP 不能再接收蓝牙唤醒，需触碰／实体键唤醒后由 Decaid 原有重连策略恢复。

这是 Mac 实物协议和实际插件 JS 验证，不是 Android Decaid 的端到端测试。两套皮肤的标准 Scale 数据、去皮、计时接口保持，现有真实消费回调测试通过；完整机器睡眠转换仍需在平板更新后验收。
