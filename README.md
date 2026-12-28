# TIMEMORE BLACK MIRROR ESP for Decaid

**English** · [简体中文](README.zh-CN.md) · [한국어](README.ko.md)

A BLE scale driver for **TIMEMORE BLACK MIRROR ESP / TES015**, advertised as `BM-ESP`.
Current release: **0.3.0**. Integrates with Decaid's standard brewing-scale interface,
including official Streamline and the maintained Simplified Chinese Liquid Aqua skin.

- Repository: [ethan-verse/decaid-timemore-esp](https://github.com/ethan-verse/decaid-timemore-esp)
- Download: [Latest release](https://github.com/ethan-verse/decaid-timemore-esp/releases/latest)
- GitHub Release installation source: `ethan-verse/decaid-timemore-esp`
- Permanent plugin ID: `timemore-esp.reaplugin`

## Features

| Feature | What it does |
| --- | --- |
| Weight and flow | Publishes signed weight in grams, scale-reported flow and available battery level through Decaid's standard Scale interface. |
| Tare | Uses the standard Decaid tare action. |
| Timer policies | Choose machine-controlled normal timing, manual scale timing, or native penetration timing. |
| Native penetration timing | In espresso mode, starts the physical middle timer; sustained liquid detection freezes that timer and starts the physical left timer. |
| Dual-timer data | Exposes penetration time and current cycle identity to compatible skins; the paired Chinese Liquid Aqua skin can show penetration and total time. |
| History | Keeps up to 100 completed scale-side records, including penetration time, brew time and weight, when host storage protocol 2 is available. |
| Machine-follow sleep | With 0.3.0, sends the verified ESP sleep/power-off command during host disconnection, only after reading a fresh confirmed sleeping machine state. |
| Diagnostics | Read-only status and a local diagnostics page show connection, timers, storage and sleep-command results. |

Mode selection remains **manual on the scale**. The plugin has no grinder controls,
no independent scan/reconnect loop, and no remote wake command.

## Compatibility and prerequisites

- Hardware testing used **TES015 / BM-ESP, firmware v1.0.2**. Other TIMEMORE models are not claimed as verified.
- The implementation uses Decaid's host-owned BLE driver API. Sleep integration was checked against Decaid **0.9.5** source. `apiVersion: 1` alone does not establish compatibility with older hosts.
- Streamline and the Chinese Liquid Aqua skin use the same standard Scale interface. Extra penetration readouts require a skin that explicitly consumes the plugin's cycle data; installing the plugin alone does not add a second clock to every skin.
- Only one central device should hold the BLE connection. Disconnect LightBlue, phone apps and Mac test tools before connecting from the tablet.

## Install and connect

1. Open Decaid's native **Plugins** management page.
2. Choose **Install plugin → GitHub Release**.
3. Enter `ethan-verse/decaid-timemore-esp`, install the release, then load/enable it.
4. Check the plugin name and version **0.3.0**. Keep the ID `timemore-esp.reaplugin`.
5. Turn on the ESP scale and Bluetooth. For first pairing with a new central, follow the scale manual: hold the side switch toward Mode for approximately **5 seconds**, then release. Do not continue to the factory-reset hold at approximately 10 seconds.
6. In Decaid's device page or the skin's device panel, scan for **BM-ESP** and select it as the **primary / brewing scale**.
7. Confirm that the tablet reading matches the scale, then put an empty cup on it and test tare. Use water for the first extraction test.

Download the release asset `timemore-esp.reaplugin-0.3.0.zip` for a manual ZIP installation,
not GitHub's automatically generated **Source code** archive. ZIP installs do not track
GitHub releases. See the [detailed steps and troubleshooting checklist](docs/INSTALL.zh-CN.md).

## Settings

Change these in the plugin settings, then **reload the plugin and reconnect the scale**.

| Setting | Values | Default | Meaning |
| --- | --- | --- | --- |
| `timerControl` | `decaid`, `scale`, `penetration` | `decaid` | Selects who controls the physical timers. |
| `penetrationThreshold` | `0.3`, `0.5`, `1.0` g | `0.5` g | Sustained weight increase required before switching the two native timers. Only used in penetration mode. |
| `sleepWithMachine` | on / off | on | Allows the final sleep command when the host disconnects the scale and a fresh machine snapshot confirms sleeping. |

### Machine-controlled normal timing: decaid

Use `timerControl=decaid` for the existing normal timer behavior. Decaid resets,
starts and stops the scale's ordinary left timer. This setting does not automatically
start the middle penetration timer or change the selected scale mode.

### Automatic native penetration timing: penetration

1. Manually select **espresso mode** on the ESP scale.
2. Set `timerControl=penetration`; start with `penetrationThreshold=0.5`.
3. Reload the plugin and reconnect. Place the cup before starting the shot and let the normal Decaid preparation/tare sequence finish.
4. Start extraction in Decaid. The machine's timer-start action starts the scale's **middle penetration timer**. Do not press the scale timer button at the same time.
5. Once liquid produces the required sustained increase, the plugin sends the second verified command: the middle value is retained and the **left brew timer starts**.
6. When Decaid stops extraction, it stops the left timer and retains the penetration value. Cancelling before liquid is detected resets the unfinished timer rather than saving a completed record.

Liquid detection requires the selected weight increase, at least **0.2 g/s** flow,
and at least **3 valid samples spanning 200 ms**. It detects sustained weight increase,
not an optical first drop. Vibration and an un-tared cup can affect this boundary.
The driver checks the mode, firmware and device responses; it refuses late tare during
automatic timing and prevents repeated start commands from restarting both clocks.

In **standard scale mode**, penetration policy falls back to ordinary left-timer
commands. It never remotely switches the scale into espresso mode.

### Manual scale timing: scale

Use `timerControl=scale` to operate the timers on the scale yourself. Wait until
machine preparation and tare finish before starting timing at the pump-start moment.
Host timer commands are intentionally refused; Decaid may log a timer-control failure.
Weight and tare still use the standard interface. Choose `decaid` or `penetration`
if you want the machine to control timing.

## Machine-follow sleep and wake

1. Keep **Sleep with machine** enabled (`sleepWithMachine=true`).
2. Set Decaid's scale power mode to **displayOff** or **disconnect**, not disabled.
3. Keep ESP connected as the brewing scale while the machine is awake.
4. Press sleep in Streamline or the Chinese Liquid Aqua skin. After the **machine confirms sleeping**, Decaid runs its scale disconnection flow; the plugin reads the latest machine state and sends the ESP sleep command through the host's cleanup GATT context.
5. The scale display goes off and BLE connectivity is lost. To use it again, **touch/wake the scale or use its physical button**, wake the machine as needed, and let Decaid reconnect through its normal preferred-scale policy.

**This command cannot remotely wake an already sleeping/disconnected scale.** It is
sleep/power-off, not a guarantee of display-only blanking with Bluetooth retained.
No skin update is required for this feature. Turning the setting off restores the
previous disconnect-only behavior without the extra power command.

The plugin requires a valid recent machine snapshot (up to 5 seconds old, with up to
2 seconds of forward clock tolerance), and limits the lookup to 1.2 seconds. Awake,
extracting, unavailable, stale, replaced or unloaded sessions do not send a sleep
command. A manual disconnect while the machine is already sleeping also meets this
condition. Loading the plugin while everything is already asleep does not itself
search for or turn off the scale. [Protocol evidence and limitations](docs/SLEEP.zh-CN.md).

## Diagnostics and stored data

On the tablet, open the plugin diagnostics page; from another device use:

```text
http://<tablet-IP>:8080/api/v1/plugins/timemore-esp.reaplugin/ui
http://<tablet-IP>:8080/api/v1/plugins/timemore-esp.reaplugin/status
```

- `timerControl`, `mode`, `automaticPenetration`, `cycle`: timing policy and current native cycle.
- `penetrationSeconds`, `brewSeconds`, `lastCompleted`, `history`: scale-side timing data.
- `controlError`: timing commands that the scale did not confirm.
- `storageError`: history loading or saving problems. Failed initial reads never overwrite stored history with an empty list.
- `powerAction.outcome`: `checking`, `skipped`, `failed` or `sent`; inspect `reason` / `code` / `error` when present.

`sent` means that the sleep command was written, **not** that a physical display ACK
was received. TES015 v1.0.2 disconnected without an ACK in testing, so
`displayOffConfirmed` is not fabricated as true. Completed records are independent
scale records; `shotId` is null and the plugin does not claim to bind them to Decaid shot history.

## Updates

In Decaid Plugins, choose **Check for updates**, install the new release, then reload
and reconnect ESP. Keep the same plugin ID; do not remove the plugin just to update.
Existing timer settings and host-managed preferences should be retained by the host's
normal update mechanism. The account was renamed to `ethan-verse`; old GitHub sources
can follow GitHub redirects, so a rename alone does not require reinstallation.

## Common questions

| Symptom | Check |
| --- | --- |
| Scale not found / connection refused | Wake it, enable Bluetooth, disconnect other central apps, check pairing and tablet BLE permissions. |
| Middle timer does not start | Use espresso mode, select penetration policy, reload/reconnect, finish cup tare and inspect controlError. |
| Only one timer appears in the skin | A compatible skin must explicitly implement the extra readout; ordinary Scale compatibility does not add UI. |
| Scale does not sleep with the machine | Confirm the plugin version/setting, Decaid scale power mode, primary-scale connection, actual sleeping state and powerAction errors. |
| Scale does not wake with the machine | Physical scale wake is required after this sleep command. Then check Decaid's preferred-scale reconnect. |
| mode is unknown immediately after connection | Some mode notifications have not arrived. The driver actively reads mode/firmware before penetration control. |
| Timer errors with scale policy | Expected: that policy leaves timing to the physical scale. Change policy for machine timing. |

## Verification and project boundaries

33 Node tests pass, including real-notification replay, penetration control, cleanup
sleep guards, old-session isolation and actual consumer callback excerpts from both
skins. Physical TES015 v1.0.2 testing verified the native timers and two sleep actions,
including actual plugin JS with a Mac BLE adapter and a real read-only tablet machine
snapshot. These are **not Android/Flutter end-to-end results**; the complete tablet
sleep/reconnect/extraction flow still needs device acceptance after installation.

- [Penetration protocol record](docs/PENETRATION.zh-CN.md)
- [Sleep protocol record](docs/SLEEP.zh-CN.md)
- [Installation guide](docs/INSTALL.zh-CN.md) · [Roadmap](docs/ROADMAP.zh-CN.md)
- [Release process](docs/RELEASING.zh-CN.md) · [Release notes](docs/releases)
- Protocol: [TIMEMORE](https://github.com/TIMEMORE-COFFEE/open-scale-protocol)
- Host: [Decaid](https://github.com/decentespresso/decaid)
- Skins: [Streamline](https://github.com/decentespresso/streamline-js) · [Chinese Liquid Aqua](https://github.com/ethan-verse/liquid-aqua-skin/tree/feat/simplified-chinese)

For development, run `node --test test/*.test.mjs` and `python3 scripts/package.py`.
[GPL-3.0-or-later](LICENSE).
