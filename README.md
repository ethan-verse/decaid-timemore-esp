# TIMEMORE ESP for Decaid

Independent TES015 BLE scale plugin. See [中文安装与验证说明](README.zh-CN.md).

Install in Decaid: **Plugins → Install plugin → GitHub Release**, repository:

```text
ethan-verse/decaid-timemore-esp
```

[Latest release](https://github.com/ethan-verse/decaid-timemore-esp/releases/latest)
· [详细安装步骤](docs/INSTALL.zh-CN.md)
· [发布流程](docs/RELEASING.zh-CN.md)

Targets Decaid's standard Scale interface, shared by Streamline and the maintained
Simplified Chinese Liquid Aqua fork. Mode selection remains manual. Version 0.2.0
adds opt-in `timerControl: penetration`: start the physical middle timer with
Decaid's start command; sustained weight increase switches to the physical left
timer while preserving the middle value. Verified on TES015 v1.0.2, including
11s penetration / 12s brew / 46.8g and an early stop at 3s brew. Configure in the
native plugin settings, reload and reconnect. Existing `decaid` and `scale`
policies remain unchanged. Extended data/history have a separate read-only UI.
Version 0.3.0 adds opt-out `sleepWithMachine`: during a host-owned scale disconnect,
read a fresh confirmed sleeping machine snapshot, then send the physically
verified TES015 `03/0B` power-off command through the cleanup GATT context.
Awake, stale, unavailable or replaced sessions never send it. Decaid scale power
mode must be displayOff or disconnect. Physical wake is required afterwards;
there is no claim of remote wake or BLE retention. `powerAction: sent` is a write
result, not a display ACK. See [sleep evidence and limits](docs/SLEEP.zh-CN.md).

Version 0.2.1 additionally exposes the current cycle identity on `/status` for
the paired Chinese skin's dual timer. It adds no BLE commands or Scale fields.

Hardware testing used the actual plugin JS in Node against a local Mac BLE
adapter, with the owner observing the physical display. It was not the Android
Decaid runtime. Offline tests replay real TES015 notifications and execute
actual consumer callbacks from both skins. Those tests are not end-to-end Android
or Flutter runtime tests.

```sh
node --test test/*.test.mjs
python3 scripts/package.py
```

License: GPL-3.0-or-later. Protocol reference:
[TIMEMORE](https://github.com/TIMEMORE-COFFEE/open-scale-protocol).
Host contract: [Decaid](https://github.com/decentespresso/decaid/blob/main/doc/Plugins.md).
Consumer excerpts: [Streamline](https://github.com/decentespresso/streamline-js) and
[Chinese Liquid Aqua](https://github.com/ethan-verse/liquid-aqua-skin/tree/feat/simplified-chinese).
