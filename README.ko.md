# Decaid용 TIMEMORE BLACK MIRROR ESP 플러그인

[English](README.md) · [简体中文](README.zh-CN.md) · **한국어**

**TIMEMORE BLACK MIRROR ESP / TES015**를 Decaid의 추출용 저울로 연결하는 BLE 드라이버입니다.
블루투스 광고 이름은 `BM-ESP`이며, 현재 버전은 **0.3.0**입니다.
공식 Streamline과 유지 관리 중인 중국어 간체 Liquid Aqua 스킨의 표준 저울 인터페이스를 사용합니다.

- 저장소: [ethan-verse/decaid-timemore-esp](https://github.com/ethan-verse/decaid-timemore-esp)
- 다운로드: [최신 릴리스](https://github.com/ethan-verse/decaid-timemore-esp/releases/latest)
- GitHub Release 설치 시 입력할 저장소: `ethan-verse/decaid-timemore-esp`
- 고정 플러그인 ID: `timemore-esp.reaplugin`

## 주요 기능

| 기능 | 동작 |
| --- | --- |
| 무게·유량·배터리 | 양수와 음수의 무게를 g 단위로 전송하며, 저울이 보고하는 유량과 사용 가능한 배터리 잔량을 전달합니다. |
| 영점 조정 | Decaid의 표준 영점 조정 동작을 사용합니다. |
| 세 가지 타이머 정책 | 머신 제어, 저울 수동 제어, 자동 첫 액체 도달 시간 측정 중 선택합니다. |
| 저울 자체의 자동 침투 시간 측정 | 에스프레소 모드에서 중앙 타이머를 시작하고, 안정적인 액체 유입을 감지하면 중앙 값을 유지한 채 왼쪽 추출 타이머를 시작합니다. |
| 이중 타이머 데이터 | 호환 스킨에 침투 시간과 현재 추출 주기 ID를 제공합니다. 연동된 중국어 스킨은 침투 시간과 총시간을 표시할 수 있습니다. |
| 기록 저장 | 호스트의 storage protocol 2를 사용할 수 있으면 완료된 저울 기록을 최대 100개 저장합니다. 침투 시간, 추출 시간, 무게를 포함합니다. |
| 머신 연동 절전 | 0.3.0부터 호스트가 저울 연결을 종료할 때 최신 머신 상태가 sleeping으로 확인된 경우에만 ESP 절전 명령을 전송합니다. |
| 진단 | 읽기 전용 진단 페이지와 상태 API에서 연결, 타이머, 저장 및 절전 명령 결과를 확인합니다. |

이 문서의 침투 시간은 머신 시작부터 안정적인 액체 유입이 감지될 때까지의 시간입니다.
광학 센서로 첫 방울 자체를 측정하는 기능은 아닙니다.
일반／에스프레소 모드는 **저울에서 직접 선택**합니다. 그라인더 제어, 독립적인 반복 검색·재연결, 원격 깨우기 기능은 제공하지 않습니다.

## 호환 범위와 준비 사항

- 실물 검증 장치는 **BM-ESP / TES015, 펌웨어 v1.0.2**입니다. 다른 TIMEMORE 모델까지 검증되었다고 주장하지 않습니다.
- Decaid의 호스트 관리 BLE 드라이버 API를 사용합니다. 절전 연동은 **Decaid 0.9.5** 소스와 대조했습니다. `apiVersion: 1`만으로 이전 호스트와의 호환성을 판단할 수는 없습니다.
- Streamline과 중국어 Liquid Aqua는 표준 저울 데이터를 사용합니다. 추가 침투 시간 표시에는 이를 구현한 스킨이 필요하며, 플러그인 설치만으로 모든 스킨에 두 번째 시계가 생기지는 않습니다.
- 태블릿을 연결하기 전에 LightBlue, 휴대폰 앱, Mac 테스트 프로그램 등 다른 블루투스 연결을 해제하세요.

## 설치와 첫 연결

1. Decaid의 기본 **Plugins** 관리 화면을 엽니다.
2. **Install plugin → GitHub Release**를 선택합니다.
3. `ethan-verse/decaid-timemore-esp`를 입력하고 릴리스를 설치한 뒤 플러그인을 로드／활성화합니다.
4. 이름과 버전 **0.3.0**, ID `timemore-esp.reaplugin`을 확인합니다.
5. 저울과 블루투스를 켭니다. 새 기기와 처음 연결할 때는 저울 설명서에 따라 측면 스위치를 Mode 방향으로 약 **5초** 유지한 다음 놓아 페어링 상태로 전환합니다. 약 10초의 공장 초기화 동작까지 계속 유지하지 마세요.
6. Decaid 장치 화면 또는 스킨의 장치 패널에서 **BM-ESP**를 검색하고 **primary／추출용 저울**로 선택합니다.
7. 태블릿과 저울의 무게가 일치하는지 확인하고, 빈 컵을 올려 영점을 조정합니다. 첫 추출 흐름은 상온의 물로 시험하는 것을 권장합니다.

수동 ZIP 설치에는 릴리스 첨부 파일 `timemore-esp.reaplugin-0.3.0.zip`을 사용하세요.
GitHub가 자동 생성하는 **Source code** 압축 파일은 설치용 패키지가 아닙니다.
ZIP 스냅샷은 GitHub 릴리스 업데이트를 추적하지 않습니다. [자세한 설치 안내](docs/INSTALL.zh-CN.md).

## 설정

플러그인 설정을 변경한 후 **플러그인을 다시 로드하고 저울을 재연결**하세요.
설정 키는 아래 영문 이름으로 구분할 수 있습니다.

| 설정 | 값 | 기본값 | 설명 |
| --- | --- | --- | --- |
| `timerControl` | `decaid`, `scale`, `penetration` | `decaid` | 저울 타이머의 제어 방식을 선택합니다. |
| `penetrationThreshold` | `0.3`, `0.5`, `1.0` g | `0.5` g | 두 타이머를 전환하기 위한 안정적인 무게 증가량입니다. penetration에서만 사용합니다. |
| `sleepWithMachine` | 켜기／끄기 | 켜기 | 연결 종료 시 최신 머신 상태를 확인한 후 절전 명령을 허용합니다. |

### 일반 머신 제어 타이머: decaid

`timerControl=decaid`는 기존 일반 타이머 동작을 유지합니다. Decaid가 저울의 왼쪽 일반 타이머를 초기화하고 시작·정지합니다.
중앙 침투 타이머를 자동으로 시작하거나 저울 모드를 변경하지 않습니다.

### 자동 침투 시간 측정: penetration

1. ESP 저울에서 **에스프레소 모드**를 직접 선택합니다.
2. `timerControl=penetration`으로 설정하고, 처음에는 `penetrationThreshold=0.5`를 사용합니다.
3. 다시 로드하고 재연결합니다. 컵을 미리 올리고 Decaid의 정상 준비 및 영점 조정 절차가 끝나도록 기다립니다.
4. Decaid에서 추출을 시작하면 머신의 타이머 시작 동작이 **중앙 침투 타이머**를 시작합니다. 저울의 타이머 버튼을 동시에 누르지 마세요.
5. 액체 유입으로 안정적인 무게 증가가 감지되면 **중앙 값은 정지·유지되고 왼쪽 추출 타이머가 시작**됩니다.
6. 머신이 추출을 종료하면 왼쪽 타이머가 정지하고 침투 값은 유지됩니다. 액체 감지 전에 취소하면 미완료 타이머를 초기화하며 완료 기록으로 저장하지 않습니다.

감지에는 설정한 무게 증가량, 최소 **0.2g/s** 유량, **200ms 이상에 걸친 유효 샘플 3개 이상**이 모두 필요합니다.
진동이나 영점을 맞추지 않은 컵은 감지 경계에 영향을 줄 수 있습니다.
드라이버는 모드·펌웨어·장치 응답을 확인하며, 자동 타이밍 중 뒤늦은 영점 조정을 거부하고 중복 시작으로 실행 중인 시계가 초기화되지 않도록 보호합니다.

저울이 **일반 모드**이면 일반 왼쪽 타이머 명령으로 동작합니다. 저울을 원격으로 에스프레소 모드로 바꾸지 않습니다.

### 저울 수동 타이머: scale

`timerControl=scale`은 저울 버튼으로 직접 타이머를 조작하는 방식입니다.
머신 준비와 영점 조정이 끝난 뒤 실제 펌프 시작 시점에 수동으로 시작하세요.
호스트의 타이머 명령은 의도적으로 거부하므로 Decaid에 타이머 제어 오류가 기록될 수 있습니다.
이는 무게 읽기 실패를 의미하지 않으며 무게와 영점 조정은 표준 인터페이스를 계속 사용합니다.
머신 제어가 필요하면 decaid 또는 penetration을 선택하세요.

## 머신 연동 절전과 다시 깨우기

1. **Sleep with machine**을 켭니다. 기본값은 `sleepWithMachine=true`입니다.
2. Decaid 저울 전원 모드를 **displayOff** 또는 **disconnect**로 설정합니다. disabled에서는 자동 절전 흐름이 실행되지 않습니다.
3. 머신이 깨어 있을 때 ESP를 추출용 저울로 연결합니다.
4. Streamline 또는 중국어 Liquid Aqua에서 절전을 누릅니다. **머신이 실제로 sleeping 상태를 보고한 후**, Decaid의 저울 연결 종료 흐름에서 최신 상태를 읽고 호스트가 제공하는 정리용 GATT 연결로 절전 명령을 보냅니다.
5. 저울 화면이 꺼지고 블루투스 연결이 끊어집니다. 다시 사용할 때는 **저울을 터치하거나 물리 버튼으로 깨운 뒤**, 필요하면 머신도 깨우고 Decaid의 기존 우선 저울 재연결 정책을 사용합니다.

**이미 잠들어 블루투스가 끊긴 저울을 원격으로 깨울 수는 없습니다.** 이 명령은 절전／전원 종료이며 블루투스를 유지한 채 화면만 끄는 동작을 보장하지 않습니다.
스킨 변경은 필요하지 않습니다. sleepWithMachine을 끄면 추가 절전 명령 없이 기존 연결 종료 동작으로 돌아갑니다.

머신 상태는 유효한 타임스탬프가 있어야 하며 최대 5초 전까지 허용하고 미래 시각은 2초까지 허용합니다. 조회 대기는 최대 1.2초입니다.
깨어 있음, 추출 중, 조회 실패·오래된 상태, 교체된 세션, 플러그인 언로드 시에는 명령을 보내지 않습니다.
머신이 이미 sleeping일 때 수동으로 저울 연결을 끊어도 조건을 충족합니다.
모두 잠든 상태에서 플러그인을 로드하는 것만으로 저울을 검색해 끄지는 않습니다. [절전 검증과 제한 사항](docs/SLEEP.zh-CN.md).

## 진단과 기록

태블릿의 플러그인 진단 페이지 또는 같은 네트워크의 다음 주소를 사용합니다.

```text
http://<태블릿-IP>:8080/api/v1/plugins/timemore-esp.reaplugin/ui
http://<태블릿-IP>:8080/api/v1/plugins/timemore-esp.reaplugin/status
```

- `timerControl`, `mode`, `automaticPenetration`, `cycle`: 정책, 저울 모드, 현재 추출 주기.
- `penetrationSeconds`, `brewSeconds`, `lastCompleted`, `history`: 저울 측 타이밍과 기록.
- `controlError`: 저울이 확인하지 않은 타이머 제어 동작.
- `storageError`: 기록 읽기／저장 문제. 최초 읽기에 실패해도 기존 기록을 빈 목록으로 덮어쓰지 않습니다.
- `powerAction.outcome`: checking／skipped／failed／sent. 필요하면 reason／code／error를 확인합니다.

`sent`는 명령이 전송되었다는 뜻이며 **실제 화면 종료 ACK를 받았다는 뜻이 아닙니다**.
TES015 v1.0.2는 시험 중 ACK 없이 연결을 끊었으므로 `displayOffConfirmed`를 임의로 true로 표시하지 않습니다.
완료된 기록은 저울 자체 기록이며 `shotId`는 null입니다. Decaid 추출 기록에 연결되었다고 주장하지 않습니다.

## 업데이트

Decaid 플러그인 페이지에서 **Check for updates**를 선택하고, 새 릴리스를 설치한 뒤 다시 로드하고 재연결합니다.
플러그인 ID를 유지하고 업데이트를 위해 먼저 삭제하지 마세요. 기존 타이머 설정과 호스트 관리 기본 설정은 정상 업데이트 절차에서 유지되어야 합니다.
GitHub 계정 이름은 `ethan-verse`로 변경되었습니다. 이전 이름의 설치 출처는 GitHub 리디렉션을 통해 계속 사용할 수 있으므로 이름 변경만으로 재설치할 필요는 없습니다.

## 자주 묻는 질문

| 증상 | 확인 사항 |
| --- | --- |
| 저울 검색／연결 실패 | 저울 깨우기, 블루투스, 다른 앱 연결 해제, 페어링, 태블릿 BLE 권한. |
| 중앙 타이머가 시작되지 않음 | 에스프레소 모드, penetration 설정, 다시 로드／재연결, 컵 영점 조정, controlError. |
| 스킨에 타이머가 하나만 표시됨 | 추가 표시를 구현한 호환 스킨이 필요합니다. 표준 저울 지원만으로 UI가 추가되지는 않습니다. |
| 머신 절전 후 저울이 켜져 있음 | 버전·설정, Decaid 저울 전원 모드, 주 저울 연결, 실제 머신 상태, powerAction. |
| 머신은 깼지만 저울은 꺼져 있음 | 저울에서 물리적으로 깨운 후 Decaid 우선 저울 재연결을 확인하세요. |
| 연결 직후 mode가 unknown | 모드 알림이 아직 도착하지 않았을 수 있습니다. 침투 제어 전에는 모드와 펌웨어를 능동 조회합니다. |
| scale 정책에서 타이머 오류 | 수동 타이밍을 위한 의도된 거부입니다. 머신 제어를 원하면 정책을 바꾸세요. |

## 검증 범위와 추가 문서

33개 Node 테스트가 통과했습니다. 실제 알림 재생, 침투 제어, 절전 보호, 이전 세션 격리 및 두 스킨의 실제 소비 콜백 발췌를 포함합니다.
TES015 v1.0.2에서 두 타이머와 두 번의 절전을 실물 검증했으며, 한 절전 시험에는 실제 플러그인 JS, Mac BLE 어댑터, 태블릿의 실제 읽기 전용 상태를 사용했습니다.
이는 **Android／Flutter 전체 흐름 검증 결과가 아닙니다**. 태블릿 설치 후 전체 절전·재연결·추출 흐름을 확인해야 합니다.

- [침투 프로토콜과 실물 기록](docs/PENETRATION.zh-CN.md) · [절전 프로토콜과 실물 기록](docs/SLEEP.zh-CN.md)
- [설치 가이드](docs/INSTALL.zh-CN.md) · [로드맵](docs/ROADMAP.zh-CN.md)
- [릴리스 절차](docs/RELEASING.zh-CN.md) · [버전별 설명](docs/releases)
- 공개 프로토콜: [TIMEMORE](https://github.com/TIMEMORE-COFFEE/open-scale-protocol)
- 호스트: [Decaid](https://github.com/decentespresso/decaid)
- 스킨: [Streamline](https://github.com/decentespresso/streamline-js) · [중국어 Liquid Aqua](https://github.com/ethan-verse/liquid-aqua-skin/tree/feat/simplified-chinese)

개발 확인: `node --test test/*.test.mjs`. 패키지 생성: `python3 scripts/package.py`.
라이선스: [GPL-3.0-or-later](LICENSE).
