<div dir="rtl">

# 🛡️ دليل تثبيت منصة EDR — من الصفر إلى التشغيل الكامل

> **الجمهور المستهدف:** المطورون والمهندسون الذين يريدون تشغيل المنصة محلياً أو على سيرفر جديد.  
> **المتطلبات:** نظام Windows 10/11 مع WSL 2 مُفعّل، أو Linux مباشرة.

---

## 📋 جدول المحتويات

1. [المتطلبات المسبقة](#-1-المتطلبات-المسبقة)
2. [جلب المشروع](#-2-جلب-المشروع)
3. [توليد الشهادات](#-3-توليد-الشهادات)
4. [تشغيل السيرفر بـ Docker](#-4-تشغيل-السيرفر-بـ-docker)
5. [التحقق من صحة السيرفر](#-5-التحقق-من-صحة-السيرفر)
6. [إنشاء Enrollment Token للـ Agent](#-6-إنشاء-enrollment-token-للـ-agent)
7. [بناء وتشغيل الـ Agent على Windows](#-7-بناء-وتشغيل-الـ-agent-على-windows)
8. [التحقق من الاتصال الكامل](#-8-التحقق-من-الاتصال-الكامل)
9. [إيقاف وإعادة التشغيل](#-9-إيقاف-وإعادة-التشغيل)
10. [حل المشاكل الشائعة](#-10-حل-المشاكل-الشائعة)
11. [الخدمات والمنافذ](#-11-الخدمات-والمنافذ)

---

## 🔧 1. المتطلبات المسبقة

تأكد من تثبيت التالي **قبل البدء**:

| الأداة | الإصدار الأدنى | الرابط |
|--------|---------------|--------|
| **Docker Desktop** | 4.x+ (مع WSL2 backend) | [docker.com](https://www.docker.com/products/docker-desktop/) |
| **Go** | 1.24+ | [go.dev](https://go.dev/dl/) |
| **Git** | أي إصدار حديث | [git-scm.com](https://git-scm.com/) |
| **WSL 2** | (Windows فقط) | مدمج في Windows 10/11 |

### التحقق من التثبيت

افتح **PowerShell** (أو Terminal) وتحقق:

```powershell
docker --version        # Docker version 26.x.x
docker compose version  # Docker Compose version v2.x.x
go version              # go1.24.x windows/amd64
git --version           # git version 2.x.x
```

---

## 📥 2. جلب المشروع

```powershell
git clone https://github.com/Edrplatform/edr-platform.git
cd edr-platform
```

> **ملاحظة:** إذا كنت على Windows، تأكد أن المسار لا يحتوي على مسافات أو أحرف عربية.

---

## 🔑 3. توليد الشهادات

هذه الخطوة **ضرورية جداً** — بدونها لن يعمل السيرفر.

### على Windows (PowerShell)

افتح **WSL** وشغّل الأمر من مسار المشروع:

```bash
# افتح WSL (بدّل E: بحرف القسم الصحيح وعدّل المسار)
wsl -e bash -c "
  cd /mnt/e/edr-platform && \
  chmod +x connection-manager/scripts/generate_certs.sh && \
  bash connection-manager/scripts/generate_certs.sh
"
```

### التحقق من نجاح التوليد

```powershell
# في PowerShell — يجب أن تكون جميع العناصر "File" وليس "DIR"
Get-ChildItem "connection-manager\certs" | Select-Object Name, @{N="Type";E={if($_.PSIsContainer){"⚠️ DIR (خطأ!)"}else{"✓ File"}}}, Length
```

الناتج الصحيح:
```
Name            Type     Length
ca.crt          ✓ File   2082
ca.key          ✓ File   3243
server.crt      ✓ File   1765
server.key      ✓ File   1679
agent.crt       ✓ File   1769
agent.key       ✓ File   1675
jwt_private.pem ✓ File   1675
jwt_public.pem  ✓ File    451   ← مهم جداً!
```

> [!WARNING]
> **مشكلة شائعة جداً على Windows:** إذا ظهر `jwt_public.pem` كـ `⚠️ DIR`، اتبع هذا الحل:
>
> ```powershell
> # في PowerShell
> Remove-Item -Path "connection-manager\certs\jwt_public.pem" -Recurse -Force
>
> # أعد التوليد عبر WSL
> wsl -e bash -c "openssl rsa -in /mnt/e/edr-platform/connection-manager/certs/jwt_private.pem -pubout -out /mnt/e/edr-platform/connection-manager/certs/jwt_public.pem"
>
> # تحقق: يجب أن يكون False (ملف وليس مجلد)
> (Get-Item "connection-manager\certs\jwt_public.pem").PSIsContainer
> ```

> [!NOTE]
> الـ Dockerfile يحتوي على `entrypoint.sh` يُصلح هذه المشكلة تلقائياً عند بدء الـ container حتى لو نسيت هذه الخطوة.

---

## 🐳 4. تشغيل السيرفر بـ Docker

### البناء والتشغيل الأول (يحتاج وقتاً أطول)

```powershell
# من PowerShell في مجلد edr-platform
docker compose up -d --build
```

هذا يبني الـ images ويشغّل جميع الخدمات. قد يستغرق **3-10 دقائق** في المرة الأولى.

> [!NOTE]
> الـ Dockerfile للـ connection-manager يقوم تلقائياً بـ:
> - تثبيت `protoc` وإضافاته
> - توليد ملفات Go من `proto/v1/edr.proto`
> - بناء البرنامج
>
> **لا تحتاج لتثبيت `protoc` على جهازك.**

### عند إعادة التشغيل (بدون إعادة بناء)

```powershell
docker compose up -d
```

### مراقبة حالة الخدمات

```powershell
docker ps
```

انتظر حتى تكون **جميع الخدمات** بحالة `(healthy)` — الـ Kafka والـ sigma-engine يحتاجان **60-90 ثانية**:

```
CONTAINER                          STATUS
edr-platform-dashboard-1           Up (healthy)
edr-platform-connection-manager-1  Up (healthy)
edr-platform-sigma-engine-1        Up (healthy)
edr-platform-kafka-1               Up (healthy)
edr-platform-postgres-1            Up (healthy)
edr-platform-redis-1               Up (healthy)
edr-platform-zookeeper-1           Up (healthy)
```

---

## ✅ 5. التحقق من صحة السيرفر

```powershell
Invoke-WebRequest -Uri "http://localhost:8082/healthz" -UseBasicParsing | Select-Object -ExpandProperty Content
```

ناتج صحيح:
```json
{"status":"healthy","timestamp":"...","version":"..."}
```

**أو** افتح المتصفح: **http://localhost:8088** (الـ Dashboard).

---

## 🎟️ 6. إنشاء Enrollment Token للـ Agent

الـ Agent يحتاج **token** للتسجيل مع السيرفر. نُنشئه عبر REST API.

```powershell
# 1. تسجيل الدخول
$login = Invoke-RestMethod -Method POST `
    -Uri "http://localhost:8082/api/v1/auth/login" `
    -ContentType "application/json" `
    -Body '{"username":"admin","password":"admin"}'

$token = $login.access_token

# 2. إنشاء Enrollment Token
$enroll = Invoke-RestMethod -Method POST `
    -Uri "http://localhost:8082/api/v1/enrollment-tokens" `
    -ContentType "application/json" `
    -Headers @{"Authorization" = "Bearer $token"} `
    -Body '{"description":"My Agent Token","max_uses":10}'

# 3. عرض الـ Token
Write-Host "TOKEN: $($enroll.token)" -ForegroundColor Yellow
```

> [!IMPORTANT]
> **احفظ الـ Token** — ستحتاجه في الخطوة التالية!  
> بيانات الـ admin الافتراضية: `admin` / `admin` — غيّرها في الإنتاج!

---

## 🤖 7. بناء وتشغيل الـ Agent على Windows

### الخطوة 7.1 — إعداد ملف الـ config

```powershell
cd edr-platform\win_edrAgent
New-Item -ItemType Directory -Path "certs" -Force | Out-Null
```

أنشئ ملف `config\dev-local.yaml` بالمحتوى التالي:

```yaml
# config\dev-local.yaml
server:
  address: "localhost:50051"
  insecure: false
  timeout: 30s
  reconnect_delay: 2s
  max_reconnect_delay: 30s
  heartbeat_interval: 30s

agent:
  id: ""
  hostname: ""
  batch_size: 10
  batch_interval: 2s
  buffer_size: 1000
  compression: "snappy"

collectors:
  etw_enabled: false
  wmi_enabled: false
  registry_enabled: false
  file_enabled: false
  network_enabled: false

logging:
  level: "DEBUG"
  file_path: ""
  max_size_mb: 10
  max_age_days: 1

certs:
  cert_path: "certs\\client.crt"
  key_path:  "certs\\client.key"
  ca_path:   "certs\\ca.crt"
  # ⬇️ الصق الـ Token من الخطوة 6
  bootstrap_token: "ضع_TOKEN_هنا"
```

### الخطوة 7.2 — بناء الـ Agent

```powershell
$env:CGO_ENABLED = "0"
$env:GOOS = "windows"
$env:GOARCH = "amd64"

go build -ldflags "-X main.Version=1.0.0" -o bin\agent.exe .\cmd\agent

if ($LASTEXITCODE -eq 0) { Write-Host "✓ Build successful!" -ForegroundColor Green }
```

### الخطوة 7.3 — تشغيل الـ Agent

```powershell
.\bin\agent.exe -config config\dev-local.yaml -debug
```

**ما الذي يحدث تلقائياً في أول تشغيل:**
1. جلب CA certificate من `http://localhost:8082/api/v1/agent/ca` → يُحفظ في `certs\ca.crt`
2. إرسال CSR + bootstrap_token للسيرفر (Enrollment)
3. استلام client certificate من السيرفر → يُحفظ في `certs\client.crt` و `certs\client.key`
4. بناء gRPC stream دائم مع السيرفر

**Output المتوقع:**
```
[INFO]  EDR Windows Agent v1.0.0
[INFO]  Server: localhost:50051
[INFO]  Fetching CA certificate from http://localhost:8082/api/v1/agent/ca
[INFO]  CA certificate saved to certs\ca.crt
[INFO]  Connected to server at localhost:50051
[INFO]  Agent ID: 352b9264-9b47-4ee3-af03-xxxxxxxxxxxx
[DEBUG] Bidirectional stream established
[INFO]  Health: events=0 sent=0 goroutines=22 mem=2MB
```

**في التشغيلات اللاحقة** (بعد التسجيل الأول)، الـ Agent يستخدم الشهادات الموجودة تلقائياً بدون الحاجة للـ bootstrap_token.

---

## 🔍 8. التحقق من الاتصال الكامل

### لوج السيرفر

```powershell
docker logs edr-platform-connection-manager-1 --tail 20
```

الناتج الصحيح:
```json
{"msg":"RegisterAgent gRPC request completed","status":"OK"}
{"msg":"=== Agent came ONLINE (stream opened) ===","agent_id":"352b9264-..."}
{"msg":"Agent status updated in PostgreSQL","status":"online"}
```

### قاعدة البيانات

```powershell
docker exec edr-platform-postgres-1 psql -U edr -d edr `
    -c "SELECT agent_id, hostname, status, last_seen FROM agents ORDER BY last_seen DESC LIMIT 5;"
```

---

## 🔄 9. إيقاف وإعادة التشغيل

```powershell
# إيقاف الـ Agent: اضغط Ctrl+C

# إيقاف Docker
docker compose down

# حذف كل البيانات (Fresh Start) ⚠️
docker compose down -v

# إعادة تشغيل خدمة واحدة
docker compose restart connection-manager

# إعادة بناء وتشغيل بعد تعديل الكود
docker compose up -d --build connection-manager
```

---

## 🛠️ 10. حل المشاكل الشائعة

### ❌ `jwt_public.pem: is a directory`

```powershell
Remove-Item -Path "connection-manager\certs\jwt_public.pem" -Recurse -Force
wsl -e bash -c "openssl rsa -in /mnt/e/edr-platform/connection-manager/certs/jwt_private.pem -pubout -out /mnt/e/edr-platform/connection-manager/certs/jwt_public.pem"
docker compose restart connection-manager
```

---

### ❌ `no required module provides package .../proto/v1`

```powershell
# تأكد من إضافة --build دائماً في أول تشغيل
docker compose up -d --build
```

---

### ❌ `Internal Server Error` على `/api/v1/auth/login`

```powershell
# السبب: JWT keys لم تُحمَّل. أصلح jwt_public.pem ثم:
docker compose restart connection-manager
Start-Sleep 10
docker logs edr-platform-connection-manager-1 --tail 5
```

---

### ❌ الـ Agent لا يتصل

```powershell
# تحقق أن السيرفر يعمل
docker ps | Select-String "connection-manager"
# تحقق أن المنفذ مفتوح
Test-NetConnection -ComputerName localhost -Port 50051
# شاهد اللوج
docker logs edr-platform-connection-manager-1 --tail 30
```

---

### ❌ `enrollment rejected` أو `bootstrap token is required`

```powershell
# أنشئ token جديداً
$login = Invoke-RestMethod -Method POST -Uri "http://localhost:8082/api/v1/auth/login" -ContentType "application/json" -Body '{"username":"admin","password":"admin"}'
$enroll = Invoke-RestMethod -Method POST -Uri "http://localhost:8082/api/v1/enrollment-tokens" -ContentType "application/json" -Headers @{"Authorization"="Bearer $($login.access_token)"} -Body '{"description":"New Token","max_uses":10}'
Write-Host "New Token: $($enroll.token)"
# حدّث bootstrap_token في config\dev-local.yaml
```

---

### ❌ `go build` يفشل

```powershell
cd win_edrAgent
go mod tidy
go mod download
go build -o bin\agent.exe .\cmd\agent
```

---

## 🗺️ 11. الخدمات والمنافذ

| الخدمة | المنفذ | الاستخدام |
|--------|--------|-----------|
| **Dashboard** | `http://localhost:8088` | الواجهة الرئيسية |
| **Connection Manager REST** | `http://localhost:8082` | API + `/healthz` |
| **Connection Manager gRPC** | `localhost:50051` | اتصال الـ Agent |
| **Sigma Engine** | `http://localhost:8080` | محرك الكشف |
| **Kafka UI** | `http://localhost:8081` | مراقبة الرسائل |
| **PostgreSQL** | `localhost:5433` | قاعدة البيانات |
| **Redis** | `localhost:6379` | كاش |

---

## ⚡ خلاصة سريعة — Quick Start

```powershell
# 1. جلب المشروع
git clone https://github.com/Edrplatform/edr-platform.git
cd edr-platform

# 2. توليد الشهادات (عدّل المسار حسب قرص التثبيت)
wsl -e bash -c "cd /mnt/e/edr-platform && chmod +x connection-manager/scripts/generate_certs.sh && bash connection-manager/scripts/generate_certs.sh"

# 3. تشغيل السيرفر
docker compose up -d --build
# انتظر 60-90 ثانية

# 4. إنشاء Enrollment Token
$login = Invoke-RestMethod -Method POST -Uri "http://localhost:8082/api/v1/auth/login" -ContentType "application/json" -Body '{"username":"admin","password":"admin"}'
$enroll = Invoke-RestMethod -Method POST -Uri "http://localhost:8082/api/v1/enrollment-tokens" -ContentType "application/json" -Headers @{"Authorization"="Bearer $($login.access_token)"} -Body '{"description":"Dev Token","max_uses":10}'
Write-Host "TOKEN: $($enroll.token)" -ForegroundColor Yellow
# احفظ الـ TOKEN

# 5. بناء الـ Agent (في مجلد win_edrAgent)
cd win_edrAgent
New-Item -ItemType Directory -Path "certs" -Force | Out-Null
# عدّل config\dev-local.yaml وضع الـ TOKEN في bootstrap_token
$env:CGO_ENABLED="0"; $env:GOOS="windows"; $env:GOARCH="amd64"
go build -o bin\agent.exe .\cmd\agent

# 6. تشغيل الـ Agent
.\bin\agent.exe -config config\dev-local.yaml -debug
# ← تحقق: "Connected to server at localhost:50051"
```

---

> **آخر تحديث:** مارس 2026  
> **تم الاختبار على:** Windows 11 + WSL2 + Docker Desktop 4.x + Go 1.24
