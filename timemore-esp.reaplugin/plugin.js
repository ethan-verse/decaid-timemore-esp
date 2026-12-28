/* SPDX-License-Identifier: GPL-3.0-or-later
 * TES015 implementation from public TIMEMORE protocol and owner-approved captures.
 * No Dot consumer-plugin source is used. Extra ESP fields never enter Scale.publish.
 */
function createPlugin(host) {
  const ID = "timemore-esp.reaplugin";
  const SERVICE = "0000fff0-0000-1000-8000-00805f9b34fb";
  const NOTIFY = "0000fff1-0000-1000-8000-00805f9b34fb";
  const WRITE = "0000fff2-0000-1000-8000-00805f9b34fb";
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const devices = new Map();
  const pending = new Map();
  let requestId = 0, recordId = 0, history = [], loaded = false, dirty = false;
  let policy = "decaid", storageError = null, unloaded = false;
  let dropThreshold = 0.5;
  let sleepWithMachine = true;

  function crc(bytes) {
    let value = 65535;
    for (const byte of bytes) {
      value ^= byte;
      for (let bit = 0; bit < 8; bit++) value = value & 1 ? (value >>> 1) ^ 0xa001 : value >>> 1;
    }
    return value;
  }
  function encode(bytes) { return btoa(bytes.map(x => String.fromCharCode(x)).join("")); }
  function decode(value) {
    if (typeof value !== "string" || value.length % 4 || value.length > 24000 ||
        !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) return [];
    const bytes = [];
    for (let i = 0; i < value.length; i += 4) {
      const a = alphabet.indexOf(value[i]), b = alphabet.indexOf(value[i + 1]);
      const c = alphabet.indexOf(value[i + 2]), d = alphabet.indexOf(value[i + 3]);
      bytes.push((a << 2) | (b >> 4));
      if (c >= 0) bytes.push(((b & 15) << 4) | (c >> 2));
      if (d >= 0) bytes.push(((c & 3) << 6) | d);
    }
    return bytes;
  }
  function packet(opcode, command, payload) {
    payload = payload || [];
    const bytes = [165, 90, opcode, command, payload.length >>> 8, payload.length & 255].concat(payload);
    const tail = crc(bytes);
    return encode(bytes.concat([tail >>> 8, tail & 255]));
  }
  function u16(a, i) { return a[i] * 256 + a[i + 1]; }
  function i32(a, i) { return (a[i] << 24) | (a[i + 1] << 16) | (a[i + 2] << 8) | a[i + 3]; }
  function now() { return new Date().toISOString(); }
  function fault(code, message) { const error = new Error(message); error.code = code; return error; }
  function serializable(value) { return JSON.parse(JSON.stringify(value)); }

  function store(type, data) {
    if (host.storageVersion !== 2) {
      return Promise.reject(new Error("Confirmed history persistence needs Decaid storage protocol 2"));
    }
    const id = requestId++;
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => { pending.delete(id); reject(new Error("Storage response timeout")); }, 5500);
      pending.set(id, {resolve, reject, timeout});
      try { host.storage({type, key: "history", version: 2, requestId: id, ...(type === "write" ? {data} : {})}); }
      catch (error) { clearTimeout(timeout); pending.delete(id); reject(error); }
    });
  }
  let saving = false;
  async function persist() {
    if (!loaded || saving || unloaded || !dirty) return;
    saving = true;
    try {
      while (dirty && !unloaded) {
        dirty = false;
        await store("write", serializable(history));
        storageError = null;
      }
    } catch (error) { storageError = String(error.message || error); }
    finally { saving = false; }
  }
  function finish(state) {
    if (!state.cycle || state.cycle.saved || state.cycle.penetrationSeconds === null) return;
    const item = {id: state.id + ":" + state.cycle.startedAt + ":" + recordId++,
      deviceId: state.id, startedAt: state.cycle.startedAt, endedAt: now(),
      penetrationSeconds: state.cycle.penetrationSeconds,
      brewSeconds: state.brewSeconds, weightGrams: state.weight,
      timerControl: policy, source: "scale", shotId: null};
    state.cycle.saved = true;
    state.lastCompleted = item;
    history.push(item);
    history = history.slice(-100);
    dirty = true;
    persist();
  }
  function makeState(id, session) {
    return {id, session, connected: true, retired: false, buffer: [], timer: null,
      mode: null, phase: null, penetrationState: null, penetrationSeconds: null,
      weight: null, flow: null, brewSeconds: 0, battery: null, unit: null, unitReady: false,
      notifications: 0, crcErrors: 0, overload: false, lastDataAt: null,
      cycle: null, lastCompleted: null, finalPending: false, rejectReady: null,
      firmware: null, controlError: null, waiters: new Set(), queue: Promise.resolve(),
      acceptedWeight: null, acceptedAt: null, acceptedSequence: -1,
      automatic: null, generation: 0, powerAction: null};
  }
  function retire(state) {
    if (!state || state.retired) return;
    state.retired = true; state.connected = false; clearTimeout(state.timer);
    state.automatic = null; state.generation++;
    for (const waiter of Array.from(state.waiters)) waiter.reject(fault("link_lost", "ESP disconnected during command"));
    state.buffer = [];
    if (state.rejectReady) state.rejectReady(fault("link_lost", "ESP disconnected before valid weight"));
  }
  function frames(state, incoming) {
    state.buffer = state.buffer.concat(incoming);
    const result = [];
    while (state.buffer.length >= 2) {
      let start = -1;
      for (let i = 0; i < state.buffer.length - 1; i++) {
        if (state.buffer[i] === 165 && state.buffer[i + 1] === 90) { start = i; break; }
      }
      if (start < 0) { state.buffer = state.buffer.slice(-1)[0] === 165 ? [165] : []; break; }
      if (start) state.buffer.splice(0, start);
      if (state.buffer.length < 6) break;
      const size = u16(state.buffer, 4);
      if (size > 256) { state.buffer.shift(); continue; }
      if (state.buffer.length < size + 8) break;
      const bytes = state.buffer.slice(0, size + 8);
      if (crc(bytes.slice(0, -2)) !== u16(bytes, bytes.length - 2)) {
        state.crcErrors++; state.buffer.shift(); continue;
      }
      state.buffer.splice(0, size + 8);
      result.push({opcode: bytes[2], command: bytes[3], payload: bytes.slice(6, -2)});
    }
    return result;
  }
  function modeName(value) { return value === 1 ? "standard" : value === 3 ? "espresso" : "unknown"; }
  function snapshot(state) {
    return {deviceId: state.id, connected: state.connected, mode: modeName(state.mode),
      modeRaw: state.mode, phaseRaw: state.phase, weightGrams: state.weight,
      flowGramsPerSecond: state.flow, brewSeconds: state.brewSeconds, battery: state.battery,
      penetrationStateRaw: state.penetrationState, penetrationSeconds: state.penetrationSeconds,
      firmware: state.firmware, automaticPenetration: !!state.automatic,
      cycle: state.cycle ? {id: state.cycle.startedAt, startedAt: state.cycle.startedAt,
        saved: !!state.cycle.saved, penetrationSeconds: state.cycle.penetrationSeconds} : null,
      controlError: state.controlError, powerAction: state.powerAction,
      lastCompleted: state.lastCompleted, lastDataAt: state.lastDataAt,
      notificationCount: state.notifications, crcErrors: state.crcErrors, overload: state.overload};
  }
  function apply(state, frame) {
    const a = frame.payload, command = frame.command;
    if (frame.opcode !== 1 && frame.opcode !== 2) return false;
    if (command === 5 && a.length === 2 && a[1] <= 100) state.battery = a[1];
    if (command === 6 && a.length === 1) state.unit = a[0];
    if (command === 16 && a.length < 64) state.firmware = a.map(x => String.fromCharCode(x)).join("").replace(/\0+$/, "");
    if (command === 8 && a.length === 6) {
      state.mode = a[0]; state.phase = a[1];
      if (a[0] !== 3 || a[1] >= 3 || a[1] === 0) state.automatic = null;
      if (a[0] === 3 && a[1] === 5) state.finalPending = true;
      if (a[0] === 3 && a[1] === 0) {
        finish(state);
        state.penetrationSeconds = null; state.penetrationState = null;
      }
    }
    if (command === 9 && a.length === 3) {
      state.penetrationState = a[0]; state.penetrationSeconds = u16(a, 1);
      if (a[0] === 1) {
        state.cycle = null;
      } else if (a[0] === 2) {
        if (!state.cycle || state.cycle.saved) state.cycle = {startedAt: now(), penetrationSeconds: null, saved: false};
      } else if (a[0] === 3) {
        if (!state.cycle || state.cycle.saved) state.cycle = {startedAt: now(), saved: false};
        state.cycle.penetrationSeconds = u16(a, 1);
      }
    }
    if (command !== 1 || a.length !== 9) return false;
    state.weight = i32(a, 0) / 10;
    const rawFlow = u16(a, 4);
    state.flow = (rawFlow >= 32768 ? rawFlow - 65536 : rawFlow) / 10;
    state.brewSeconds = u16(a, 6);
    state.overload = a[8] !== 0;
    state.lastDataAt = now();
    if (state.finalPending) { finish(state); state.finalPending = false; }
    return true;
  }

  function observe(state, frame) {
    for (const waiter of Array.from(state.waiters)) {
      if (waiter.match(frame)) waiter.resolve(frame);
    }
  }
  function response(state, opcode, command, predicate, timeoutMs) {
    let entry;
    const promise = new Promise((resolve, reject) => {
      function settle(fn, value) { clearTimeout(entry.timer); state.waiters.delete(entry); fn(value); }
      entry = {match: f => (opcode === null || f.opcode === opcode) && f.command === command && (!predicate || predicate(f)),
        resolve: f => settle(resolve, f), reject: e => settle(reject, e)};
      entry.timer = setTimeout(() => entry.reject(fault("command_timeout", "ESP did not confirm command " + command)), timeoutMs || 1500);
      state.waiters.add(entry);
    });
    promise.catch(() => {});
    return {promise, cancel: error => entry.reject(error)};
  }
  async function exchange(state, opcode, command, payload) {
    if (state.retired) throw fault("link_lost", "ESP is not connected");
    const reply = response(state, opcode, command);
    try {
      await state.session.gatt.writeWithoutResponse(SERVICE, WRITE, packet(opcode, command, payload));
      const frame = await reply.promise;
      if (opcode === 3 && (frame.payload.length !== 1 || frame.payload[0] !== 1)) {
        throw fault("command_rejected", "ESP rejected command " + command);
      }
      return frame;
    } catch (error) { reply.cancel(error); throw error; }
  }
  function serial(state, operation) {
    const next = state.queue.then(() => {
      if (state.retired) throw fault("link_lost", "ESP is not connected");
      return operation();
    });
    state.queue = next.catch(() => {});
    return next;
  }
  async function machineSleepSnapshot() {
    if (typeof fetch !== "function") throw fault("machine_state_unavailable", "Host fetch is unavailable");
    let timeout;
    try {
      return await Promise.race([
        Promise.resolve().then(() => fetch("http://localhost:8080/api/v1/machine/state", {
          method: "GET", headers: {"Accept": "application/json"}
        })).then(async response => {
          if (!response.ok) throw fault("machine_state_unavailable", "Cannot read machine state");
          const value = await response.json();
          const time = typeof value.timestamp === "string" ? Date.parse(value.timestamp) : NaN;
          const age = Date.now() - time;
          if (!Number.isFinite(age) || age < -2000 || age > 5000 || !value.state || typeof value.state.state !== "string") {
            throw fault("machine_state_stale", "Fresh confirmed machine state required");
          }
          return value;
        }),
        new Promise((_, reject) => { timeout = setTimeout(() => reject(fault("machine_state_timeout", "Machine state check timed out")), 1200); })
      ]);
    } finally { clearTimeout(timeout); }
  }
  async function disconnectForMachineSleep(state, cleanup, capability) {
    if (!state || state.retired) return;
    // Normal GATT authority is retired by the host before this hook. Only the
    // invocation's cleanup context may send the final protocol command.
    retire(state);
    if (unloaded || !sleepWithMachine || !cleanup || !cleanup.gatt) return;
    const action = {requestedAt: now(), outcome: "checking", machineTimestamp: null,
      error: null, displayOffConfirmed: false};
    state.powerAction = action;
    try {
      const machine = await machineSleepSnapshot();
      if (unloaded || devices.get(state.id) !== state) {
        action.outcome = "skipped"; action.reason = "session_replaced"; return;
      }
      action.machineTimestamp = machine.timestamp;
      if (machine.state.state !== "sleeping") {
        action.outcome = "skipped"; action.reason = "machine_not_sleeping"; return;
      }
      await cleanup.gatt.writeWithoutResponse(SERVICE, WRITE, packet(3, 11, []), capability);
      // TES015 v1.0.2 disconnects without an ACK. Sending is not proof of the
      // physical display state. Host deliberate-sleep policy owns reconnection.
      action.outcome = "sent";
    } catch (error) {
      action.outcome = "failed"; action.error = String(error.message || error);
      action.code = error.code || "sleep_write_failed";
    }
  }
  async function espresso(state) {
    await exchange(state, 2, 8, []);
    if (state.mode === 1) return false; // Normal mode keeps its ordinary left timer.
    if (state.mode !== 3) throw fault("unsupported_operation", "Select standard or espresso mode on the scale");
    if (!state.firmware) await exchange(state, 2, 16, []);
    if (state.firmware !== "v1.0.2") throw fault("unsupported_operation", "Remote penetration control is verified only for TES015 v1.0.2");
    return true;
  }
  async function phase(state, action, accepted) {
    // ESP extension verified on TES015 v1.0.2. Keep the current espresso mode;
    // this is not a remote mode selector. Both native display timers live on the scale.
    const changed = response(state, null, 8, f => f.payload.length === 6 && f.payload[0] === 3 && accepted.includes(f.payload[1]), 2500);
    try {
      await exchange(state, 3, 8, [3, action, 0, 0, 0, 0]);
      await exchange(state, 2, 8, []);
      // ACK may precede the display transition. An immediate read can still be
      // the previous phase; wait for a matching native notification/read reply.
      await changed.promise;
      await exchange(state, 2, 9, []);
      if (state.mode !== 3 || !accepted.includes(state.phase)) throw fault("command_rejected", "ESP display phase was not confirmed");
    } catch (error) { changed.cancel(error); throw error; }
  }
  async function readyForPenetration(state) {
    if (state.phase !== 0) return;
    const ready = response(state, null, 8, f => f.payload.length === 6 && f.payload[0] === 3 && f.payload[1] === 1, 2500);
    try { await exchange(state, 2, 8, []); await ready.promise; }
    catch (error) { ready.cancel(error); throw error; }
  }
  function detectDrop(state, reading) {
    const auto = state.automatic;
    if (!auto || auto.pending || state.retired || state.mode !== 3 || state.phase !== 2) return;
    if (reading.weight - auto.baseline < -1) {
      state.automatic = null;
      state.controlError = "Weight fell during penetration; automatic transition cancelled";
      return;
    }
    // Require a sustained rise, not one noisy sample or placing/removing a cup.
    if (reading.weight - auto.baseline < dropThreshold || reading.flow < 0.2) { auto.since = null; auto.hits = 0; return; }
    auto.hits++;
    if (auto.since === null) auto.since = Date.now();
    if (auto.hits < 3 || Date.now() - auto.since < 200) return;
    auto.pending = true;
    serial(state, async () => {
      if (state.automatic !== auto || state.generation !== auto.generation) return;
      try {
        await phase(state, 3, [3, 4, 5]);
        if (state.penetrationState !== 3) throw fault("command_rejected", "ESP did not retain penetration time");
        state.controlError = null;
      } catch (error) { state.automatic = null; state.controlError = String(error.message || error); }
    }).catch(error => { if (!state.retired) state.controlError = String(error.message || error); });
  }

  const plugin = {
    id: ID,
    onLoad(settings) {
      sleepWithMachine = !settings || settings.sleepWithMachine !== false;
      policy = settings && ["scale", "penetration"].includes(settings.timerControl) ? settings.timerControl : "decaid";
      const rawThreshold = settings && settings.penetrationThreshold;
      const threshold = typeof rawThreshold === "string" && ["0.3", "0.5", "1.0"].includes(rawThreshold) ? Number(rawThreshold) : rawThreshold;
      dropThreshold = typeof threshold === "number" && Number.isFinite(threshold) && threshold >= 0.1 && threshold <= 3 ? threshold : 0.5;
      store("read").then(value => {
        const previous = Array.isArray(value) ? value.filter(x => x && typeof x.id === "string") : [];
        const seen = new Set();
        history = previous.concat(history).filter(x => !seen.has(x.id) && seen.add(x.id)).slice(-100);
        loaded = true; persist();
      }).catch(error => {
        // Never overwrite existing history if its initial read failed.
        storageError = String(error.message || error);
      });
      return host.devices.bindDriver("esp", {
        create(device) {
          let active = null;
          async function control(command, payload, isTimer) {
            const state = active;
            if (!state || state.retired) throw fault("link_lost", "ESP is not connected");
            if (isTimer && policy === "scale") throw fault("unsupported_operation", "Timer is controlled on the scale to preserve penetration timing");
            return state.session.gatt.writeWithoutResponse(SERVICE, WRITE, packet(3, command, payload));
          }
          function timer(action) {
            if (policy !== "penetration") return control(2, [action], true);
            const state = active;
            if (!state || state.retired) return Promise.reject(fault("link_lost", "ESP is not connected"));
            // Cancel a queued first-drop transition immediately on stop/reset.
            if (action !== 1) { state.automatic = null; state.generation++; }
            return serial(state, async () => {
              try {
                if (!await espresso(state)) return await exchange(state, 3, 2, [action]);
                if (action === 1) {
                  await readyForPenetration(state);
                  if ([2, 3, 4].includes(state.phase)) return; // Repeated starts must not restart either clock.
                  if (state.phase !== 1) throw fault("invalid_state", "ESP is not ready for penetration; reset first");
                  if (state.acceptedWeight === null || Date.now() - state.acceptedAt > 2000 || Math.abs(state.acceptedWeight) > 1 || state.overload) throw fault("invalid_state", "Place and tare the cup before starting penetration; fresh weight required");
                  const baseline = state.acceptedWeight;
                  await phase(state, 2, [2]);
                  if (state.penetrationState !== 2) throw fault("command_rejected", "ESP middle timer did not start");
                  state.automatic = {baseline, since: null, hits: 0, pending: false, generation: ++state.generation};
                } else if (action === 3 || state.phase === 2) {
                  await phase(state, 1, [0, 1]);
                } else {
                  await exchange(state, 3, 2, [2]);
                  // Preserve scale-reported values after an explicit Decaid stop.
                  if (state.phase === 3 || state.phase === 4) state.finalPending = true;
                }
                state.controlError = null;
              } catch (error) { state.controlError = String(error.message || error); throw error; }
            });
          }
          return {
            async connect(session) {
              if (active) retire(active);
              const state = makeState(device.id, session);
              active = state; devices.set(device.id, state);
              let settled = false, resolveReady, rejectReady;
              const ready = new Promise((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });
              ready.catch(() => {});
              state.rejectReady = error => { if (!settled) { settled = true; rejectReady(error); } };
              function watch() {
                clearTimeout(state.timer);
                state.timer = setTimeout(() => {
                  retire(state);
                  session.reportDisconnected().catch(() => {});
                }, 3000);
              }
              try {
                const services = await session.gatt.discoverServices();
                if (!services.includes(SERVICE)) throw fault("attribute_unavailable", "TES015 FFF0 service missing");
                session.gatt.onDisconnect(() => retire(state));
                await session.gatt.subscribe(SERVICE, NOTIFY, async (base64, sample) => {
                  if (state.retired) return;
                  state.notifications++;
                  let weight = false;
                  for (const frame of frames(state, decode(base64))) {
                    weight = apply(state, frame) || weight;
                    observe(state, frame);
                  }
                  if (!weight || state.retired || !state.unitReady) return;
                  if (state.overload) {
                    retire(state); await session.reportDisconnected(); return;
                  }
                  if (state.unit !== null && state.unit !== 0) {
                    retire(state); await session.reportDisconnected(); return;
                  }
                  watch();
                  const reading = {weight: state.weight, flow: state.flow,
                    timerMs: state.brewSeconds * 1000, battery: state.battery};
                  const sequence = state.notifications;
                  // At most one publication per notification: sample tokens are single-use.
                  try {
                    await session.publish(reading, sample);
                  } catch (error) {
                    if (error && error.code === "stale_sample") return;
                    throw error;
                  }
                  // Rejected/late host samples must not actuate a timer. Capture
                  // this notification's reading across the await, not mutable state.
                  if (!state.retired && sequence > state.acceptedSequence) {
                    state.acceptedSequence = sequence;
                    state.acceptedWeight = reading.weight; state.acceptedAt = Date.now();
                    if (policy === "penetration") detectDrop(state, reading);
                  }
                  if (!state.retired && !settled) { settled = true; resolveReady(); }
                });
                if (state.retired) throw fault("link_lost", "ESP disconnected during subscription");
                // Set grams only. Never set mode, tare, reset timers, or power off on connect.
                await session.gatt.writeWithoutResponse(SERVICE, WRITE, packet(3, 6, [0]));
                state.unitReady = true;
                await session.gatt.writeWithoutResponse(SERVICE, WRITE, packet(2, 5, []));
                if (!state.retired && state.timer === null) watch();
                await ready;
              } catch (error) {
                retire(state); throw error;
              }
            },
            disconnect(cleanup, capability) { return disconnectForMachineSleep(active, cleanup, capability); },
            tare() {
              if (policy !== "penetration") return control(13, [], false);
              const state = active;
              if (!state || state.retired) return Promise.reject(fault("link_lost", "ESP is not connected"));
              return serial(state, () => {
                if (state.automatic || state.mode === 3 && [2, 3, 4].includes(state.phase)) throw fault("invalid_state", "Cannot tare while penetration/brewing is active");
                return control(13, [], false);
              });
            },
            startTimer() { return timer(1); },
            stopTimer() { return timer(2); },
            resetTimer() { return timer(3); }
          };
        }
      });
    },
    onEvent(event) {
      if (event.name !== "storageResult" || !event.payload) return;
      const item = pending.get(event.payload.requestId);
      if (!item) return;
      pending.delete(event.payload.requestId); clearTimeout(item.timeout);
      if (event.payload.ok) item.resolve(event.payload.value);
      else item.reject(new Error(event.payload.error && event.payload.error.message || "Storage failed"));
    },
    onUnload() {
      unloaded = true;
      devices.forEach(retire);
      pending.forEach(item => { clearTimeout(item.timeout); item.reject(new Error("Plugin unloaded")); });
      pending.clear();
    },
    __httpRequestHandler(request) {
      const headers = {"Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store"};
      if (request.method !== "GET") return {status: 405, headers, body: JSON.stringify({error: "GET only"})};
      if (request.endpoint === "status") return {status: 200, headers, body: JSON.stringify({
        version: "0.3.0", timerControl: policy, penetrationThreshold: dropThreshold, sleepWithMachine, storageError,
        storageReady: loaded, storageSaving: saving,
        devices: Array.from(devices.values()).map(snapshot), history})};
      if (request.endpoint === "ui") return {status: 200, headers: {...headers, "Content-Type": "text/html; charset=utf-8"},
        body: '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ESP 秤诊断</title><style>body{font:18px system-ui;margin:24px;background:#f7f7fa;color:#20202c}pre{white-space:pre-wrap;overflow-wrap:anywhere;font-size:15px}button{font:inherit;padding:10px}</style><h1>泰摩 ESP 双计时</h1><p>跟随咖啡机休眠：启用后，Decaid 关闭秤连接时先读取最新机器状态，仅确认 sleeping 才发送休眠命令。需要宿主秤电源模式 displayOff 或 disconnect。秤休眠后需触碰秤面或实体键唤醒，再由 Decaid 重连。powerAction 的 sent 只表示命令写出，不表示已读取确认；TES015 会直接断开蓝牙，界面不会伪造熄屏成功。</p><p>重量和去皮使用 Decaid 标准秤接口，两套皮肤均可使用。这里显示 ESP 扩展数据。</p><p>计时方式在插件设置中选择，修改后重载并重连。decaid：机器控制左侧。scale：秤上按键手动计时。penetration：意式模式下机器启动中间计时，插件确认稳定落液后切换到左侧，保留中间时间；常规模式保持普通计时。不会自动切换模式。</p><p>自动穿透已验证 TES015 v1.0.2。阈值默认 0.5g，需流速至少 0.2g/s、3 个样本持续至少 200ms；杯应提前放好并去皮。运行时拒绝迟到的去皮，取消未落液的计时会归零。controlError 显示设备未确认等问题，不把发送成功当作动作完成。</p><p>历史是秤端独立记录，尚未绑定 Decaid 萃取记录。自动清零不删除已保存的历史。</p><button onclick="load()">刷新</button><pre id="output">读取中…</pre><script>async function load(){try{let r=await fetch("./status");if(!r.ok)throw Error(r.status);document.getElementById("output").textContent=JSON.stringify(await r.json(),null,2)}catch(e){document.getElementById("output").textContent="读取失败："+e.message}}load();setInterval(load,1000)</script></html>'};
      return {status: 404, headers, body: "{}"};
    }
  };
  return plugin;
}
