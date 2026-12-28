import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const source = readFileSync(new URL('../timemore-esp.reaplugin/plugin.js', import.meta.url), 'utf8');
const manifest = JSON.parse(readFileSync(new URL('../timemore-esp.reaplugin/manifest.json', import.meta.url)));
const sleepFixture = JSON.parse(readFileSync(new URL('./fixtures/tes015-sleep.json', import.meta.url)));
const fixture = JSON.parse(readFileSync(new URL('./fixtures/tes015-v1.0.2.json', import.meta.url)));
const remoteFixture = JSON.parse(readFileSync(new URL('./fixtures/tes015-remote-penetration.json', import.meta.url)));
const SERVICE = '0000fff0-0000-1000-8000-00805f9b34fb';
const NOTIFY = '0000fff1-0000-1000-8000-00805f9b34fb';
const WRITE = '0000fff2-0000-1000-8000-00805f9b34fb';
const ZERO = 'A55A01010009000000000000000000F350';
const tick = () => new Promise(resolve => setImmediate(resolve));

function harness(settings = {}, persisted = [], environment = {}) {
  let plugin, factory, disk = persisted;
  let timerId = 0;
  let clock = Date.now();
  const timers = new Map();
  const storageWrites = [];
  const host = {
    storageVersion: 2,
    storage(command) {
      queueMicrotask(() => {
        if (command.type === 'write') { disk = JSON.parse(JSON.stringify(command.data)); storageWrites.push(disk); }
        plugin.onEvent({name:'storageResult',payload:{requestId:command.requestId,ok:true,value:command.type==='read'?disk:undefined}});
      });
    },
    devices: {async bindDriver(id, bound) { assert.equal(id, 'esp'); factory = bound; }}
  };
  const sandbox = {...environment, host, Date: class extends Date {static now(){return clock;}}, btoa: value => Buffer.from(value,'binary').toString('base64'),
    setTimeout: (callback, delay) => { const id=++timerId; timers.set(id,{callback,delay}); return id; },
    clearTimeout: id => timers.delete(id)};
  vm.createContext(sandbox);
  vm.runInContext(source + '\nthis.plugin = createPlugin(host);', sandbox);
  plugin = sandbox.plugin;
  const loaded = plugin.onLoad(settings);
  function session(options = {}) {
    let receiver, lost;
    const published=[], writes=[], consumed = new Set();
    let disconnected = 0;
    return {
      published, writes, consumed,
      get disconnected() { return disconnected; },
      gatt: {
        async discoverServices() { return options.missingService ? [] : [SERVICE]; },
        onDisconnect(cb) { lost=cb; },
        async subscribe(service, characteristic, cb) {
          assert.equal(service,SERVICE); assert.equal(characteristic,NOTIFY);
          if(options.subscribeError) throw new Error('subscribe refused');
          receiver=cb;
          if (options.earlyPacket) await cb(Buffer.from(ZERO,'hex').toString('base64'),{early:true});
          return {async unsubscribe(){}};
        },
        async writeWithoutResponse(service, characteristic, b64) {
          assert.equal(service,SERVICE); assert.equal(characteristic,WRITE);
          writes.push(Buffer.from(b64,'base64').toString('hex').toUpperCase());
          if (options.respond) await options.respond(writes.at(-1), hex => receiver(Buffer.from(hex,'hex').toString('base64'),{}));
        }
      },
      async publish(snapshot, token) {
        assert.equal(typeof snapshot.weight,'number');
        assert.ok(Number.isFinite(snapshot.weight));
        assert.deepEqual(Object.keys(snapshot).sort(),['battery','flow','timerMs','weight']);
        assert.ok(snapshot.battery === null || Number.isInteger(snapshot.battery) && snapshot.battery>=0 && snapshot.battery<=100);
        assert.ok(Number.isInteger(snapshot.timerMs) && snapshot.timerMs>=0);
        if (token) { assert.ok(!consumed.has(token),'host sample token must be used once'); consumed.add(token); }
        if (options.staleSample || token?.expired) { const e=new Error('expired'); e.code='stale_sample'; throw e; }
        published.push(JSON.parse(JSON.stringify(snapshot)));
      },
      async reportDisconnected() { disconnected++; },
      emit(hex, token = {}) { assert.ok(receiver,'subscribe first'); return receiver(Buffer.from(hex,'hex').toString('base64'),token); },
      emitBase64(b64) { return receiver(b64,{}); },
      lose() { lost(); }
    };
  }
  async function connect(id = 'scale-A', options = {}) {
    await loaded;
    const driver=factory.create({id,name:'BM-ESP'}), s=session(options);
    const promise=driver.connect(s);
    await tick();
    await s.emit(ZERO);
    await promise;
    return {driver,s};
  }
  function status() {
    const r=plugin.__httpRequestHandler({endpoint:'status',method:'GET',query:{}});
    assert.equal(r.status,200); return JSON.parse(r.body);
  }
  return {plugin,loaded,session,connect,status,timers,storageWrites,advance(ms){clock+=ms;},
    get factory() { return factory; }};
}

test('manifest owns an exact ESP match and both skins get the standard Scale surface', () => {
  assert.equal(manifest.id,'timemore-esp.reaplugin');
  assert.deepEqual(manifest.drivers[0].ble.match,{name:{exact:'BM-ESP'},serviceUuids:['fff0']});
  for(const capability of ['battery','flow','tare','timerControl','timerTelemetry','disconnectToSleep']) assert.ok(manifest.drivers[0].capabilities.includes(capability));
  assert.equal(manifest.settings.timerControl.default,'decaid');
});

test('replays every captured notification; preserves completed 6s/12s/63.2g through reset and mode changes', async () => {
  const h=harness(); const {driver,s}=await h.connect();
  for(const row of fixture.notifications) await s.emit(row.hex);
  await tick();
  const status=h.status(), d=status.devices[0];
  assert.equal(d.crcErrors,0);
  assert.equal(d.mode,'espresso');
  // Capture continued after the test as the owner moved objects on the scale.
  const finalWeightFrame = fixture.notifications.map(r=>r.hex).reverse().find(hex=>hex.includes('A55A01010009'));
  const offset = finalWeightFrame.lastIndexOf('A55A01010009');
  assert.equal(d.weightGrams,Buffer.from(finalWeightFrame.slice(offset),'hex').readInt32BE(6)/10);
  assert.equal(d.lastCompleted.penetrationSeconds,6);
  assert.equal(d.lastCompleted.brewSeconds,12);
  assert.equal(d.lastCompleted.weightGrams,63.2);
  assert.ok(d.cycle===null||typeof d.cycle.startedAt==='string');
  assert.equal(status.history.length,1);
  assert.ok(h.storageWrites.some(records=>records.some(r=>r.penetrationSeconds===6 && r.brewSeconds===12 && r.weightGrams===63.2)));
  assert.ok(s.published.some(x=>x.weight===63.2 && x.timerMs===12000));
  assert.ok(s.published.some(x=>x.flow>0));
  assert.ok(s.published.some(x=>x.battery===83 || x.battery===84));
  assert.ok(!s.writes.some(hex=>hex.startsWith('A55A0308')),'never change mode');
  driver.disconnect(); h.plugin.onUnload();
  assert.equal(h.timers.size,0);
});

test('persists the prior history across reload without duplicating completed records', async () => {
  const h=harness({},[{id:'previous',penetrationSeconds:4}]);
  await h.loaded; await tick();
  const {s,driver}=await h.connect();
  for(const row of fixture.notifications) await s.emit(row.hex);
  await tick();
  assert.equal(h.status().history.length,2);
  assert.equal(h.status().history[0].id,'previous');
  driver.disconnect(); h.plugin.onUnload();
});

test('same notification can contain multiple weight frames, bad CRC recovers, partial frames reassemble', async () => {
  const h=harness(); const {s,driver}=await h.connect();
  const before=s.published.length;
  await s.emit(ZERO+ZERO, {singleToken:true});
  assert.equal(s.published.length,before+1);
  await s.emit('FEFF'+ZERO.slice(0,10));
  await s.emit(ZERO.slice(10));
  await s.emit('A55A01010009010000000000000000F350'+ZERO);
  await s.emitBase64('%%%bad');
  await s.emit('A55A01010009FFFFFC6C0000000000606F');
  assert.equal(s.published.at(-1).weight,-91.6);
  assert.equal(h.status().devices[0].crcErrors,1);
  driver.disconnect();h.plugin.onUnload();
});

test('Decaid controls use verified commands, no clock operations or tare occur on connection', async () => {
  const h=harness(); const {driver,s}=await h.connect();
  assert.deepEqual(s.writes,['A55A0306000100E8A7','A55A020500005A51']);
  await driver.tare(); await driver.startTimer(); await driver.stopTimer(); await driver.resetTimer();
  assert.deepEqual(s.writes.slice(2),['A55A030D000064D1','A55A03020001011867','A55A03020001021927','A55A0302000103D9E6']);
  driver.disconnect(); await assert.rejects(driver.tare(),{code:'link_lost'}); h.plugin.onUnload();
});

test('scale timer policy refuses all host timer commands while keeping tare and weight working', async () => {
  const h=harness({timerControl:'scale'}); const {driver,s}=await h.connect();
  for (const command of ['startTimer','stopTimer','resetTimer']) await assert.rejects(driver[command](),{code:'unsupported_operation'});
  assert.equal(s.writes.length,2);
  await driver.tare(); assert.equal(s.writes.at(-1),'A55A030D000064D1');
  await s.emit(ZERO); assert.ok(s.published.length>1);
  driver.disconnect(); h.plugin.onUnload();
});

// Response shapes/commands observed on the owner's TES015 v1.0.2. This simulator
// deliberately does not auto-transition on weight: the actual remote phase02
// leaves that decision to the caller, unlike pressing the physical timer key.
function wire(op, cmd, data=[]){
  const bytes=[165,90,op,cmd,data.length>>8,data.length&255,...data];let crc=65535;
  for(const byte of bytes){crc^=byte;for(let i=0;i<8;i++)crc=crc&1?(crc>>>1)^0xa001:crc>>>1;}
  return Buffer.from([...bytes,crc>>8,crc&255]).toString('hex').toUpperCase();
}
function weightPacket(weight, flow=0, seconds=0){
 const a=Buffer.alloc(9);a.writeInt32BE(Math.round(weight*10));a.writeInt16BE(Math.round(flow*10),4);a.writeUInt16BE(seconds,6);return wire(1,1,[...a]);
}
function remoteFirmware(options={}){
 let mode=options.mode??3,phase=1,pen=1,seconds=0,timer=3;
 return async function(hex,emit){
  const a=Buffer.from(hex,'hex'),op=a[2],cmd=a[3],data=[...a.subarray(6,-2)];
  if(options.silent?.(op,cmd))return;
  if(op===2){
   const payload=cmd===8?[mode,phase,0,0,0,0]:cmd===9?[pen,seconds>>8,seconds&255]:cmd===16?[...Buffer.from(options.firmware??'v1.0.2')]:cmd===2?[timer]:cmd===5?[1,50]:null;
   if(payload)await emit(wire(2,cmd,payload));return;
  }
  if(op!==3)return;
  await emit(wire(3,cmd,[options.reject===cmd?0:1]));if(options.reject===cmd)return;
  if(cmd===8){
   assert.equal(mode,3,'control must not change manually selected mode');
   assert.equal(data[0],3);assert.deepEqual(data.slice(2),[0,0,0,0]);
   if(data[1]===1){phase=1;pen=1;seconds=0;timer=3;}
   else if(data[1]===2){phase=2;pen=2;timer=3;}
   else if(data[1]===3){phase=3;pen=3;seconds=7;timer=1;}
   else assert.fail('Unverified ESP display action');
   if(options.lagged&&data[1]===2){
    phase=1;pen=1;
    setImmediate(async()=>{phase=2;pen=2;await emit(wire(1,8,[mode,phase,0,0,0,0]));await emit(wire(1,9,[pen,0,0]));});
   }else {await emit(wire(1,8,[mode,phase,0,0,0,0]));await emit(wire(1,9,[pen,seconds>>8,seconds&255]));}
  }else if(cmd===2){timer=data[0];await emit(wire(1,2,[timer]));}
 };
}
const phaseWrites=s=>s.writes.filter(hex=>hex.startsWith('A55A03080006'));

test('penetration policy starts native middle timer, filters noise and transitions both physical clocks once',async()=>{
 const h=harness({timerControl:'penetration'}),{driver,s}=await h.connect('remote',{respond:remoteFirmware()});
 await driver.resetTimer();await driver.startTimer();
 assert.equal(h.status().devices[0].automaticPenetration,true);
 assert.equal(phaseWrites(s).at(-1),'A55A030800060302000000002A43');
 const before=phaseWrites(s).length;
 await driver.startTimer();assert.equal(phaseWrites(s).length,before,'duplicate start does not restart');
 for(const [g,f]of [[0.1,0.1],[0.8,1],[0.1,0],[0.6,1],[0.8,1],[1.1,1]]){h.advance(110);await s.emit(weightPacket(g,f));}
 await tick();await tick();
 assert.equal(phaseWrites(s).filter(x=>x==='A55A03080006030300000000EA7E').length,1);
 assert.equal(h.status().devices[0].penetrationSeconds,7);
 assert.equal(h.status().devices[0].penetrationStateRaw,3);
 assert.equal(h.status().devices[0].cycle.penetrationSeconds,7);
 assert.equal(h.status().devices[0].cycle.saved,false);
 assert.equal(h.status().devices[0].automaticPenetration,false);
 await s.emit(weightPacket(10,2,3));await tick();assert.equal(phaseWrites(s).length,before+1);
 await driver.stopTimer();await s.emit(weightPacket(12.5,0,4));await tick();
 assert.equal(h.status().history.length,1);assert.equal(h.status().history[0].weightGrams,12.5);
 assert.equal(h.status().history[0].brewSeconds,4);assert.equal(h.status().history[0].penetrationSeconds,7);
 assert.equal(h.status().history[0].timerControl,'penetration');
 assert.equal(h.status().devices[0].cycle.saved,true);
 driver.disconnect();h.plugin.onUnload();assert.equal(h.timers.size,0);
});

test('penetration policy cancels before first drop and rejects late tare without zeroing coffee',async()=>{
 const h=harness({timerControl:'penetration'}),{driver,s}=await h.connect('cancel',{respond:remoteFirmware()});
 await driver.resetTimer();await driver.tare();await driver.startTimer();
 const tares=s.writes.filter(x=>x.startsWith('A55A030D')).length;
 await assert.rejects(driver.tare(),{code:'invalid_state'});
 assert.equal(s.writes.filter(x=>x.startsWith('A55A030D')).length,tares);
 await driver.stopTimer();assert.equal(h.status().devices[0].automaticPenetration,false);
 for(let i=0;i<5;i++){h.advance(150);await s.emit(weightPacket(i+1,1));}await tick();
 assert.ok(!phaseWrites(s).some(x=>x==='A55A03080006030300000000EA7E'));
 assert.equal(h.status().history.length,0,'cancel before liquid is not a completed espresso');
 driver.disconnect();h.plugin.onUnload();
});

test('normal mode retains standard host timer commands under penetration policy without switching modes',async()=>{
 const h=harness({timerControl:'penetration'}),{driver,s}=await h.connect('normal',{respond:remoteFirmware({mode:1})});
 await driver.resetTimer();await driver.startTimer();await driver.stopTimer();
 assert.equal(phaseWrites(s).length,0);
 assert.deepEqual(s.writes.filter(x=>x.startsWith('A55A0302')),['A55A0302000103D9E6','A55A03020001011867','A55A03020001021927']);
 driver.disconnect();h.plugin.onUnload();
});

test('ACK plus an old immediate read waits for the real native start notification',async()=>{
 const h=harness({timerControl:'penetration'}),{driver,s}=await h.connect('lagged',{respond:remoteFirmware({lagged:true})});
 await driver.startTimer();
 assert.equal(h.status().devices[0].phaseRaw,2);assert.equal(h.status().devices[0].automaticPenetration,true);
 assert.equal(h.status().devices[0].controlError,null);assert.equal(phaseWrites(s).length,1);
 driver.disconnect();h.plugin.onUnload();assert.equal(h.timers.size,0);
});

test('start immediately after reset waits for ready phase instead of sending into phase zero',async()=>{
 let reads=0;const responder=remoteFirmware();
 const h=harness({timerControl:'penetration'}),{driver,s}=await h.connect('ready-race',{respond:async(hex,emit)=>{
  if(hex==='A55A0208000099C0'&&++reads<=2){
   await emit(wire(2,8,[3,0,0,0,0,0]));
   if(reads===2)setImmediate(()=>emit(wire(1,8,[3,1,0,0,0,0])));
  }else await responder(hex,emit);
 }});
 await driver.startTimer();assert.equal(h.status().devices[0].automaticPenetration,true);
 assert.equal(phaseWrites(s).length,1);driver.disconnect();h.plugin.onUnload();assert.equal(h.timers.size,0);
});

test('replays the complete real remotely controlled 11s/12s/46.8g test and checks actual wire actions',async()=>{
 const h=harness(),{driver,s}=await h.connect();
 assert.ok(remoteFixture.events.length>200);
 for(const event of remoteFixture.events)if(event.kind==='notification')await s.emit(event.hex);
 await tick();const last=h.status().history.at(-1);
 for(const [key,value]of Object.entries(remoteFixture.expected))assert.equal(last[key],value);
 const actual=remoteFixture.events.filter(x=>x.kind==='command_sent').map(x=>x.hex.toUpperCase());
 assert.equal(actual.filter(x=>x==='A55A030800060302000000002A43').length,1);
 assert.equal(actual.filter(x=>x==='A55A03080006030300000000EA7E').length,1);
 assert.ok(!actual.includes('A55A03020001011867'),'ordinary left start is not used for penetration');
 driver.disconnect();h.plugin.onUnload();
});

test('native enum thresholds are parsed and invalid values fall back to the documented default',async()=>{
 assert.ok(manifest.settings.timerControl.values.includes('penetration'));
 for(const [input,expected]of [['0.3',.3],['0.5',.5],['1.0',1],['junk',.5],[Infinity,.5]]){
  const h=harness({timerControl:'penetration',penetrationThreshold:input});await h.loaded;await tick();
  assert.equal(h.status().version,manifest.version);assert.equal(h.status().penetrationThreshold,expected);h.plugin.onUnload();
 }
});

test('unverified firmware, nonzero cup and rejected or absent ACK fail without a false automatic start',async()=>{
 for(const kind of ['firmware','weight','rejected','timeout']){
  const h=harness({timerControl:'penetration'}),{driver,s}=await h.connect(kind,{respond:remoteFirmware({
   firmware:kind==='firmware'?'v9.9.9':undefined,reject:kind==='rejected'?8:undefined,silent:(op,cmd)=>kind==='timeout'&&op===2&&cmd===8})});
  if(kind==='weight')await s.emit(weightPacket(50));
  const promise=driver.startTimer();await tick();
  if(kind==='timeout')for(const timer of [...h.timers.values()])if(timer.delay===1500)timer.callback();
  await assert.rejects(promise);
  assert.equal(h.status().devices[0].automaticPenetration,false);
  assert.ok(h.status().devices[0].controlError);
  if(kind==='firmware'||kind==='weight'||kind==='timeout')assert.equal(phaseWrites(s).length,0);
  driver.disconnect();h.plugin.onUnload();assert.equal(h.timers.size,0);
 }
});

test('stop and disconnect cancel queued first-drop actions; old notifications cannot control a new session',async()=>{
 for(const action of ['stop','disconnect']){
  const h=harness({timerControl:'penetration'}),{driver,s}=await h.connect(action,{respond:remoteFirmware()});
  await driver.startTimer();
  h.advance(110);await s.emit(weightPacket(.7,1));h.advance(110);await s.emit(weightPacket(.8,1));h.advance(110);
  const pending=s.emit(weightPacket(1,1));
  if(action==='stop')await driver.stopTimer();else driver.disconnect();
  await pending;await tick();
  assert.ok(!phaseWrites(s).some(x=>x==='A55A03080006030300000000EA7E'));
  h.plugin.onUnload();assert.equal(h.timers.size,0);
 }
});

test('expired host samples cannot trigger first-drop actuation or provide a fresh start baseline',async()=>{
 const h=harness({timerControl:'penetration'}),{driver,s}=await h.connect('expired',{respond:remoteFirmware()});
 await driver.startTimer();
 for(let i=0;i<5;i++){h.advance(150);await s.emit(weightPacket(i+1,1),{expired:true});}
 await tick();assert.ok(!phaseWrites(s).some(x=>x==='A55A03080006030300000000EA7E'));
 await driver.stopTimer();h.advance(2100);
 await assert.rejects(driver.startTimer(),{code:'invalid_state'});
 driver.disconnect();h.plugin.onUnload();
});

test('four devices stay isolated; old callbacks cannot publish into a reconnected session', async () => {
  const h=harness(); const active=[];
  for(let i=0;i<4;i++) active.push(await h.connect('scale-'+i));
  const a=active[0]; a.driver.disconnect();
  const before=a.s.published.length;
  await a.s.emit(ZERO); assert.equal(a.s.published.length,before);
  const replacement=h.session(), pending=a.driver.connect(replacement);
  await tick(); await replacement.emit(ZERO); await pending;
  a.s.lose(); await a.s.emit(ZERO);
  await replacement.emit(ZERO); assert.equal(replacement.published.length,2);
  for(const x of active.slice(1)) await x.s.emit(ZERO);
  assert.equal(h.status().devices.length,4);
  h.plugin.onUnload(); assert.equal(h.timers.size,0);
  await replacement.emit(ZERO); assert.equal(replacement.published.length,2);
});

test('subscribe failure, link loss during startup, and silence fail cleanly without reconnect loops', async () => {
  for(const scenario of ['subscribe','link','silence']) {
    const h=harness(); await h.loaded;
    const driver=h.factory.create({id:scenario}), s=h.session({subscribeError:scenario==='subscribe'});
    const outcome=driver.connect(s).then(()=>null,error=>error);
    await tick();
    if(scenario==='link') s.lose();
    if(scenario==='silence') for(const t of [...h.timers.values()]) if(t.delay===3000)t.callback();
    assert.ok(await outcome);
    assert.equal(h.status().devices[0].connected,false);
    if(scenario==='silence')assert.equal(s.disconnected,1);
    h.plugin.onUnload();assert.equal(h.timers.size,0);
  }
});

test('callbacks arriving before subscribe resolves cannot publish before gram initialization', async () => {
  const h=harness(); const {s,driver}=await h.connect('early',{earlyPacket:true});
  assert.equal(s.published.length,1);driver.disconnect();h.plugin.onUnload();
});

test('expired sample is dropped without retiring session or inventing timestamps', async () => {
  const h=harness(); await h.loaded;
  const driver=h.factory.create({id:'stale'}), s=h.session({staleSample:true});
  const outcome=driver.connect(s).catch(error=>error);
  await tick(); await s.emit(ZERO);
  assert.equal(h.status().devices[0].connected,true);
  s.lose();assert.ok(await outcome);h.plugin.onUnload();
});

test('HTTP diagnostics are read-only and extras are not exposed as Scale snapshot fields', async () => {
  const h=harness();await h.loaded;await tick();
  const status=h.status();assert.equal(status.timerControl,'decaid');
  const response=h.plugin.__httpRequestHandler({method:'POST',endpoint:'status'});
  assert.equal(response.status,405);
  const ui=h.plugin.__httpRequestHandler({method:'GET',endpoint:'ui'});
  assert.equal(ui.status,200);assert.match(ui.body,/fetch\("\.\/status"\)/);
  h.plugin.onUnload();
});


function sleepingResponse(state='sleeping', age=0) {
  return {ok:true,json:async()=>({timestamp:new Date(Date.now()-age).toISOString(),state:{state}})};
}
function cleanupWrites(options={}) {
  const writes=[];
  return {writes,gatt:{async writeWithoutResponse(service,char,b64,capability){
    assert.equal(service,SERVICE);assert.equal(char,WRITE);
    if(options.error)throw Error('cleanup write failed');
    writes.push({hex:Buffer.from(b64,'base64').toString('hex').toUpperCase(),capability});
  }}};
}
const powerWrites=s=>s.writes.filter(x=>x.startsWith('A55A030B'));

test('machine-follow sleep uses the cleanup GATT context only, after fresh confirmed sleeping state',async()=>{
  const calls=[];const h=harness({},[],{fetch:async(url,opts)=>{calls.push({url,opts});return sleepingResponse();}});
  const {driver,s}=await h.connect();const cleanup=cleanupWrites();
  await driver.disconnect(cleanup,'cleanup-authority');
  assert.equal(calls.length,1);assert.equal(calls[0].url,'http://localhost:8080/api/v1/machine/state');assert.equal(calls[0].opts.method,'GET');
  assert.equal(cleanup.writes.length,1);assert.equal(cleanup.writes[0].hex,sleepFixture.powerOffHex);
  assert.equal(cleanup.writes[0].capability,'cleanup-authority');assert.equal(powerWrites(s).length,0);
  const device=h.status().devices[0];assert.equal(device.connected,false);assert.equal(device.powerAction.outcome,'sent');
  assert.equal(device.powerAction.displayOffConfirmed,false,'no fabricated display ACK');
  assert.equal(h.status().sleepWithMachine,true);
  await driver.disconnect(cleanup);assert.equal(cleanup.writes.length,1,'duplicate disconnect is not a second power command');
  h.plugin.onUnload();assert.equal(h.timers.size,0);
});

test('awake machine states never send sleep, regardless of normal disconnection',async()=>{
  for(const state of ['idle','espresso','steam','flush','hotWater','schedIdle','']){
    const h=harness({},[],{fetch:async()=>sleepingResponse(state)});const {driver}=await h.connect();const cleanup=cleanupWrites();
    await driver.disconnect(cleanup);assert.equal(cleanup.writes.length,0,state);assert.equal(h.status().devices[0].connected,false);h.plugin.onUnload();
  }
});

test('unavailable, malformed, stale or future machine snapshots fail closed without powering off',async()=>{
  const responses=[()=>({ok:false,json:async()=>({})}),()=>({ok:true,json:async()=>null}),()=>({ok:true,json:async()=>({state:{state:'sleeping'}})}),
    ()=>sleepingResponse('sleeping',20000),()=>sleepingResponse('sleeping',-10000),()=>{throw Error('network unavailable');}];
  for(const get of responses){
    const h=harness({},[],{fetch:async()=>get()});const {driver}=await h.connect();const cleanup=cleanupWrites();
    await driver.disconnect(cleanup);assert.equal(cleanup.writes.length,0);assert.equal(h.status().devices[0].powerAction.outcome,'failed');h.plugin.onUnload();
  }
});

test('sleep setting disabled, missing cleanup context, link loss and plugin unload never send power commands',async()=>{
  for(const kind of ['disabled','no-cleanup','link-loss','unload']){
    let reads=0;const h=harness({sleepWithMachine:kind!=='disabled'},[],{fetch:async()=>{reads++;return sleepingResponse();}});
    const {driver,s}=await h.connect();const cleanup=cleanupWrites();
    if(kind==='link-loss')s.lose();if(kind==='unload')h.plugin.onUnload();
    await driver.disconnect(kind==='no-cleanup'?undefined:cleanup);
    assert.equal(reads,0,kind);assert.equal(cleanup.writes.length,0);h.plugin.onUnload();
  }
});

test('machine-state read timeout cannot cause a late power command',async()=>{
  let release;const h=harness({},[],{fetch:()=>new Promise(resolve=>release=resolve)});
  const {driver}=await h.connect();const cleanup=cleanupWrites();const done=driver.disconnect(cleanup);await tick();
  const timeout=[...h.timers.values()].find(x=>x.delay===1200);assert.ok(timeout);timeout.callback();await done;
  assert.equal(h.status().devices[0].powerAction.code,'machine_state_timeout');assert.equal(cleanup.writes.length,0);
  release(sleepingResponse());await tick();assert.equal(cleanup.writes.length,0);h.plugin.onUnload();assert.equal(h.timers.size,0);
});

test('reconnect or unload during state lookup prevents old cleanup from issuing a power command',async()=>{
  for(const kind of ['reconnect','unload']){
    let release;const h=harness({},[],{fetch:()=>new Promise(resolve=>release=resolve)});
    const {driver}=await h.connect();const cleanup=cleanupWrites();const done=driver.disconnect(cleanup);await tick();
    if(kind==='unload')h.plugin.onUnload();else await h.connect();
    release(sleepingResponse());await done;assert.equal(cleanup.writes.length,0,kind);h.plugin.onUnload();
  }
});

test('sleep write failure stays visible and does not break standard disconnection or erase history',async()=>{
  const h=harness({},[{id:'preserved',penetrationSeconds:6}],{fetch:async()=>sleepingResponse()});
  const {driver}=await h.connect();await driver.disconnect(cleanupWrites({error:true}));
  const d=h.status().devices[0];assert.equal(d.connected,false);assert.equal(d.powerAction.outcome,'failed');
  assert.equal(d.powerAction.displayOffConfirmed,false);assert.equal(h.status().history[0].id,'preserved');h.plugin.onUnload();
});
