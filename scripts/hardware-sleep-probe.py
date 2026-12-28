#!/usr/bin/env python3
"""Owner-operated ESP power-off verification. Raw notifications are saved first."""
import argparse
import asyncio
import datetime as dt
import json
import os
from pathlib import Path

NOTIFY = '0000fff1-0000-1000-8000-00805f9b34fb'
WRITE = '0000fff2-0000-1000-8000-00805f9b34fb'

def crc(data):
    value = 65535
    for byte in data:
        value ^= byte
        for _ in range(8):
            value = (value >> 1) ^ 0xa001 if value & 1 else value >> 1
    return value

def packet(op, cmd):
    raw = bytes([165, 90, op, cmd, 0, 0])
    return raw + crc(raw).to_bytes(2, 'big')

async def main():
    from bleak import BleakClient, BleakScanner
    root = Path(__file__).resolve().parents[1] / 'dist/hardware-logs'
    root.mkdir(parents=True, exist_ok=True)
    path = root / (dt.datetime.now().strftime('%Y%m%d-%H%M%S') + '-sleep.jsonl')
    with path.open('x', buffering=1) as log:
        def record(kind, **data):
            log.write(json.dumps({'time': dt.datetime.now(dt.timezone.utc).isoformat(), 'kind': kind, **data}) + '\n')
            log.flush()
            os.fsync(log.fileno())
        print('LOG', path, flush=True)
        device = await BleakScanner.find_device_by_filter(lambda d,a:(a.local_name or d.name or '') == 'BM-ESP', timeout=15)
        if device is None:
            record('scan_timeout')
            print('NOT_ADVERTISING', flush=True)
            return
        count, buffer, sent = 0, bytearray(), False
        def lost(_):
            record('disconnected', after_sleep_command=sent, notifications=count)
            print('DISCONNECTED', flush=True)
        async with BleakClient(device, disconnected_callback=lost, timeout=20) as client:
            record('connected', name='BM-ESP')
            def receive(_, raw):
                nonlocal count
                count += 1
                record('notification', seq=count, hex=bytes(raw).hex().upper())
                buffer.extend(raw)
                while len(buffer) >= 8:
                    if buffer[:2] != b'\xa5\x5a':
                        del buffer[0]
                        continue
                    size = int.from_bytes(buffer[4:6], 'big') + 8
                    if size > 512:
                        del buffer[0]
                        continue
                    if len(buffer) < size:
                        break
                    frame = bytes(buffer[:size]); del buffer[:size]
                    if crc(frame[:-2]) == int.from_bytes(frame[-2:], 'big') and frame[3] != 1:
                        record('frame', opcode=frame[2], command=frame[3], payload=list(frame[6:-2]))
                        print('FRAME', frame.hex().upper(), flush=True)
            await client.start_notify(NOTIFY, receive)
            for cmd in [16, 8, 5]:
                raw = packet(2, cmd); record('read', hex=raw.hex().upper())
                await client.write_gatt_char(WRITE, raw, response=False)
                await asyncio.sleep(.3)
            print('READY; commands: sleep, status, quit', flush=True)
            while True:
                command = (await asyncio.to_thread(input)).strip()
                if command == 'quit':
                    break
                if command == 'status':
                    print('STATUS', client.is_connected, 'notifications', count, flush=True)
                elif command == 'sleep':
                    if sent or not client.is_connected:
                        print('NOT_SENT: disconnected or already sent', flush=True)
                        continue
                    raw = packet(3, 11)
                    record('sleep_intent', hex=raw.hex().upper()); sent = True
                    await client.write_gatt_char(WRITE, raw, response=False)
                    record('sleep_sent')
                    print('SLEEP_WRITE_COMPLETE; visual confirmation required', flush=True)
                elif command:
                    record('user_mark', text=command)
                    print('MARKED', flush=True)

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--physical-scale', action='store_true', required=True)
    parser.parse_args()
    try:
        asyncio.run(main())
    except (KeyboardInterrupt, EOFError):
        pass
