// Export only wire events; never include physical addresses or local host state.
import {readFileSync,writeFileSync} from 'node:fs';
const source=process.argv[2];if(!source)throw Error('Pass the owner-approved bridge JSONL');
const rows=readFileSync(source,'utf8').trim().split('\n').map(JSON.parse);
const start=rows.findIndex(x=>x.kind==='user_mark'&&x.text==='Actual plugin command: start');
if(start<0)throw Error('Missing complete automatic test');
const finish=rows.findIndex((x,i)=>i>start&&x.kind==='notification'&&x.hex.toUpperCase().includes('A55A010800060305'));
if(finish<0)throw Error('Missing native completed state');
let end=finish,weights=0;
while(end<rows.length-1&&weights<5){end++;if(rows[end].kind==='notification'&&rows[end].hex.toUpperCase().includes('A55A01010009'))weights++;}
const origin=Date.parse(rows[start].time);
const events=rows.slice(start,end+1).filter(x=>['notification','command_sent'].includes(x.kind)).map(x=>({ms:Date.parse(x.time)-origin,kind:x.kind,hex:x.hex}));
const result={model:'TES015',firmware:'v1.0.2',method:'Actual plugin JS in Node with Mac BLE adapter; not Android Decaid',
 ownerConfirmed:{penetrationSeconds:11,brewSeconds:12},expected:{penetrationSeconds:11,brewSeconds:12,weightGrams:46.8},events};
writeFileSync(new URL('../test/fixtures/tes015-remote-penetration.json',import.meta.url),JSON.stringify(result)+'\n');
console.log('Exported',events.length,'wire events with no device address');
