// Actual plugin JS against an owner-operated, local Python BLE adapter.
// This validates hardware protocol, not the Decaid/Flutter runtime. No machine writes; optional read-only state adapter.
import net from 'node:net';
import http from 'node:http';
import readline from 'node:readline';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
if (!process.argv.includes('--physical-scale')) throw Error('Requires --physical-scale and the local BLE bridge');
const socket = net.connect(18765, '127.0.0.1');
const requests = new Map(); let sequence=0, receiver, services, factory, plugin, disk=[];
let resolveReady, rejectReady;
const ready = new Promise((resolve,reject)=>{resolveReady=resolve;rejectReady=reject;});
socket.on('error', rejectReady);
const lines = readline.createInterface({input:socket});
lines.on('line', raw=>{
 const data=JSON.parse(raw);
 if(data.event==='ready'){services=data.services;resolveReady();}
 else if(data.event==='notification'&&receiver)receiver(Buffer.from(data.hex,'hex').toString('base64'),{sequence:data.sequence}).catch(console.error);
 else if(requests.has(data.id)){const pending=requests.get(data.id);requests.delete(data.id);clearTimeout(pending.timer);data.error?pending.reject(Error(data.error)):pending.resolve();}
});
function request(item){return new Promise((resolve,reject)=>{const id=++sequence;const timer=setTimeout(()=>{requests.delete(id);reject(Error('BLE bridge timeout'));},5000);requests.set(id,{resolve,reject,timer});socket.write(JSON.stringify({...item,id})+'\n');});}
socket.on('close',()=>{for(const pending of requests.values()){clearTimeout(pending.timer);pending.reject(Error('BLE bridge disconnected'));}requests.clear();});
const host={storageVersion:2,storage(command){queueMicrotask(()=>{
 if(command.type==='write')disk=JSON.parse(JSON.stringify(command.data));
 plugin.onEvent({name:'storageResult',payload:{requestId:command.requestId,ok:true,value:disk}});
});},devices:{async bindDriver(_,value){factory=value;}}};
const machineApi=process.env.ESP_MACHINE_API;
const readMachine=async(url,options)=>{
 if(!machineApi||url!=='http://localhost:8080/api/v1/machine/state'||options.method!=='GET')throw Error('Read-only machine-state adapter not configured');
 const response=await new Promise((resolve,reject)=>{
  const req=http.get(machineApi+'/api/v1/machine/state',{headers:{Accept:'application/json'}},res=>{
   let data='';res.on('data',chunk=>{data+=chunk;if(data.length>16000)req.destroy(Error('Response too large'));});
   res.on('end',()=>{try{resolve({ok:res.statusCode===200,body:JSON.parse(data)});}catch(error){reject(error);}});
  });req.setTimeout(1000,()=>req.destroy(Error('Machine read timeout')));req.on('error',reject);
 });
 const body=response.body;
 await request({type:'mark',text:'machine-state-read '+JSON.stringify({timestamp:body.timestamp,state:body.state})});
 return {ok:response.ok,json:async()=>body};
};
const context=vm.createContext({Date,host,setTimeout,clearTimeout,fetch:readMachine,btoa:s=>Buffer.from(s,'binary').toString('base64')});
vm.runInContext(readFileSync(new URL('../timemore-esp.reaplugin/plugin.js',import.meta.url),'utf8')+'\nthis.plugin=createPlugin(host);',context);
plugin=context.plugin;
await ready;await plugin.onLoad({timerControl:'penetration',penetrationThreshold:0.5});
let latest, stopAt=null;
const session={gatt:{async discoverServices(){return services;},onDisconnect(){},async subscribe(_,__,callback){receiver=callback;return {async unsubscribe(){}};},
 async writeWithoutResponse(_,__,b64){await request({type:'write',hex:Buffer.from(b64,'base64').toString('hex')});}},
 async publish(snapshot){latest=snapshot;
  if(stopAt!==null&&snapshot.timerMs>=stopAt){stopAt=null;
   request({type:'mark',text:'Actual plugin auto-stop test at 3s brew'}).then(()=>driver.stopTimer()).then(()=>console.log('AUTO_STOP_RESULT',JSON.stringify(status()))).catch(console.error);
  }
 },async reportDisconnected(){console.error('PLUGIN_REPORTED_DISCONNECTED');}};
const driver=factory.create({id:'hardware-test-esp',name:'BM-ESP'});
await driver.connect(session);console.log('ACTUAL_PLUGIN_CONNECTED; commands: prepare, start, start-stop-test, stop, reset, status, machine-sleep, quit');
function status(){return JSON.parse(plugin.__httpRequestHandler({endpoint:'status',method:'GET'}).body);}
const heartbeat=setInterval(()=>console.log('LIVE',JSON.stringify({latest,device:status().devices[0]})),5000);
const input=readline.createInterface({input:process.stdin});
try{for await(const line of input){const command=line.trim();try{
 if(command==='quit')break;
 await request({type:'mark',text:'Actual plugin command: '+command});
 if(command==='machine-sleep')await driver.disconnect({gatt:session.gatt});
 else if(command==='prepare'){await driver.resetTimer();await driver.tare();}
 else if(command==='start')await driver.startTimer();
 else if(command==='start-stop-test'){stopAt=3000;await driver.startTimer();}
 else if(command==='stop')await driver.stopTimer();
 else if(command==='reset')await driver.resetTimer();
 else if(command!=='status')throw Error('Unknown command');
 console.log('RESULT',command,JSON.stringify(status()));
}catch(error){console.error('CONTROL_ERROR',error.code,error.message);}}}
finally{clearInterval(heartbeat);await driver.disconnect();plugin.onUnload();socket.destroy();input.close();}
