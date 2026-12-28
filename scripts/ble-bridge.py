#!/usr/bin/env python3
"""Explicit opt-in, loopback-only BLE adapter for hardware-penetration.mjs.
Requires Python bleak; no coffee-machine access and no remote mode selection.
"""
import argparse
import asyncio
import datetime as dt
import json
import os
from pathlib import Path

SERVICE = '0000fff0-0000-1000-8000-00805f9b34fb'
NOTIFY = '0000fff1-0000-1000-8000-00805f9b34fb'
WRITE = '0000fff2-0000-1000-8000-00805f9b34fb'

def allowed(raw, allow_sleep=False):
    if len(raw) < 8 or raw[:2] != b'\xa5\x5a' or int.from_bytes(raw[4:6], 'big') != len(raw)-8:
        return False
    crc = 65535
    for byte in raw[:-2]:
        crc ^= byte
        for _ in range(8):
            crc = (crc >> 1) ^ 0xa001 if crc & 1 else crc >> 1
    if crc != int.from_bytes(raw[-2:], 'big'): return False
    op, cmd, data = raw[2], raw[3], list(raw[6:-2])
    if op == 2: return cmd in {2,5,6,8,9,16} and not data
    if op != 3: return False
    if cmd == 11: return allow_sleep and not data
    if cmd == 8: return data in [[3,x,0,0,0,0] for x in (1,2,3)]
    return (cmd == 2 and data in [[1],[2],[3]]) or (cmd == 6 and data == [0]) or (cmd == 13 and not data)

async def main(args):
    from bleak import BleakClient, BleakScanner
    output = Path(args.output); output.mkdir(parents=True, exist_ok=True)
    path = output / (dt.datetime.now().strftime('%Y%m%d-%H%M%S')+'-'+str(os.getpid())+'.jsonl')
    file = path.open('x', buffering=1)
    def record(kind, **fields):
        file.write(json.dumps({'time':dt.datetime.now(dt.timezone.utc).isoformat(),'kind':kind,**fields})+'\n')
    def sync(): file.flush(); os.fsync(file.fileno())
    print('LOG', path, flush=True)
    writers, count = set(), 0
    try:
        device = await BleakScanner.find_device_by_filter(lambda d,a:(a.local_name or d.name or '')=='BM-ESP', timeout=30)
        if device is None: raise RuntimeError('BM-ESP not advertising; disconnect other apps and retry')
        async with BleakClient(device, timeout=20) as client:
            record('connected', name='BM-ESP'); sync()
            def receive(_, data):
                nonlocal count
                count += 1
                record('notification',seq=count,hex=bytes(data).hex().upper())
                event=(json.dumps({'event':'notification','hex':bytes(data).hex(),'sequence':count})+'\n').encode()
                for writer in list(writers):
                    if not writer.is_closing(): writer.write(event)
            await client.start_notify(NOTIFY, receive)
            async def handle(reader, writer):
                writers.add(writer)
                writer.write((json.dumps({'event':'ready','services':[s.uuid for s in client.services]})+'\n').encode())
                try:
                    while line := await reader.readline():
                        request=json.loads(line)
                        try:
                            if request.get('type')=='mark': record('user_mark',text=request['text'])
                            elif request.get('type')=='write':
                                raw=bytes.fromhex(request['hex'])
                                if not allowed(raw, args.allow_sleep): raise ValueError('Outside permitted same-mode timer commands')
                                record('command_intent',hex=raw.hex().upper()); sync()
                                await client.write_gatt_char(WRITE,raw,response=False)
                                record('command_sent',hex=raw.hex().upper())
                            else: raise ValueError('Unknown request')
                            reply={'id':request['id'],'ok':True}
                        except Exception as error: reply={'id':request['id'],'error':str(error)}
                        sync(); writer.write((json.dumps(reply)+'\n').encode()); await writer.drain()
                finally: writers.discard(writer); writer.close()
            server=await asyncio.start_server(handle,'127.0.0.1',18765)
            print('BRIDGE_READY 127.0.0.1:18765',flush=True)
            try:
                async with server:
                    for _ in range(1800):
                        if not client.is_connected: break
                        await asyncio.sleep(1); sync()
            finally:
                for writer in writers: writer.close()
                record('session_end',notifications=count)
    finally: sync(); file.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--physical-scale',action='store_true',required=True)
    parser.add_argument('--allow-sleep',action='store_true',help='Permit only the verified 03/0B empty power-off command')
    parser.add_argument('--output',default=str(Path(__file__).resolve().parent.parent/'dist'/'hardware-logs'))
    try: asyncio.run(main(parser.parse_args()))
    except KeyboardInterrupt: pass
