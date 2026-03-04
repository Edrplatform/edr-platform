# 🛡️ Enterprise EDR Platform

<div align="center">

![Go](https://img.shields.io/badge/Go-1.24-00ADD8?style=for-the-badge&logo=go)
![React](https://img.shields.io/badge/React-TypeScript-61DAFB?style=for-the-badge&logo=react)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?style=for-the-badge&logo=docker)
![Kafka](https://img.shields.io/badge/Apache-Kafka-231F20?style=for-the-badge&logo=apachekafka)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?style=for-the-badge&logo=postgresql)

**منصة اكتشاف التهديدات والاستجابة على مستوى المؤسسات**  
*Enterprise Endpoint Detection & Response — Senior Graduation Project*

</div>

---

## 📖 نظرة عامة

منصة **EDR** متكاملة مبنية بمعمارية Microservices تُوفّر رصداً لحظياً للتهديدات الأمنية على أجهزة Windows وتنفيذ استجابة فورية. المنصة تعتمد على معايير الصناعة مثل **Sigma Rules** للكشف، و**mTLS** لأمن الاتصالات، و**Apache Kafka** لمعالجة الأحداث.

---

## 🏗️ المعمارية

```
┌─────────────────────────────────────────────────────────────────┐
│                        SOC Dashboard                           │
│                    React + TypeScript (Nginx)                   │
│                       localhost:8088                            │
└──────────────────────────┬──────────────────────────────────────┘
                           │ HTTP REST
           ┌───────────────┴───────────────┐
           │                               │
  ┌────────▼─────────┐           ┌─────────▼────────┐
  │ Connection Manager│           │  Sigma Engine    │
  │   Go — gRPC/REST │           │  Go — REST API   │
  │  :50051 / :8082  │           │     :8080        │
  └────────┬─────────┘           └─────────┬────────┘
           │ mTLS gRPC                     │
    ┌──────┘                               │
    │                         ┌────────────┘
  ┌─▼──────────┐         ┌────▼──────┐
  │ Windows    │         │   Kafka   │
  │   Agent   │────────►│  Broker   │
  │  (Go.exe) │  events  │  :9092    │
  └────────────┘         └─────┬─────┘
                               │
                    ┌──────────┴──────────┐
               ┌────▼─────┐         ┌────▼─────┐
               │PostgreSQL│         │  Redis   │
               │  :5433   │         │  :6379   │
               └──────────┘         └──────────┘
```

---

## 🧩 المكوّنات

| المكوّن | التقنية | الوظيفة |
|---------|---------|---------|
| **Windows Agent** | Go 1.24 | جمع التيليمتري من ETW/WMI/Registry وإرساله عبر gRPC |
| **Connection Manager** | Go + gRPC | بوابة الأمان: يدير آلاف اتصالات الـ mTLS ويُوجّه الأحداث |
| **Sigma Engine** | Go + Kafka | محرك الكشف الفوري يُقيّم الأحداث مقابل Sigma Rules |
| **SOC Dashboard** | React + TypeScript | واجهة المحلل الأمني: إدارة الـ Agents، الـ Alerts، والاستجابة |
| **PostgreSQL** | v16 | تخزين دائم للـ Agents، الشهادات، الـ Alerts، والسياسات |
| **Redis** | v7 | كاش سريع وإدارة الجلسات |
| **Apache Kafka** | v7.5 | نظام messaging عالي الأداء لتوزيع الأحداث |

---

## ✨ المميزات الرئيسية

- 🔐 **Zero Trust Security** — mTLS لجميع اتصالات الـ Agent، JWT للـ Dashboard
- 🤖 **Auto-Enrollment** — الـ Agent يسجّل نفسه تلقائياً ويحصل على شهادته من السيرفر
- ⚡ **Real-time Detection** — معالجة فورية للأحداث عبر Kafka streaming
- 🔄 **Self-Healing** — الـ Agent يُعيد الاتصال تلقائياً مع exponential backoff
- 💾 **Zero Data Loss** — WAL وقائمة انتظار محلية تضمن عدم فقدان أي حدث
- 📊 **Sigma Rules** — معيار صناعي مفتوح للكشف عن التهديدات
- 🎯 **C2 Response** — تنفيذ أوامر فورية: عزل الجهاز، إيقاف تشغيل، إعادة تشغيل، إنهاء عملية

---

## 🚀 التثبيت السريع

### المتطلبات

| الأداة | الإصدار |
|--------|---------|
| Docker Desktop | 4.x+ (WSL2 backend) |
| Go | 1.24+ |
| Git | أي إصدار حديث |
| WSL 2 | (لـ Windows فقط) |

### 1. جلب المشروع

```bash
git clone https://github.com/Edrplatform/edr-platform.git
cd edr-platform
```

### 2. توليد الشهادات (ضروري)

```bash
# على Linux مباشرة أو WSL على Windows
chmod +x connection-manager/scripts/generate_certs.sh
./connection-manager/scripts/generate_certs.sh
```

> [!WARNING]
> على **Windows**: تأكد أن `connection-manager/certs/jwt_public.pem` هو **ملف** وليس مجلداً.  
> إذا كان مجلداً، شغّل: `rm -rf certs/jwt_public.pem && openssl rsa -in certs/jwt_private.pem -pubout -out certs/jwt_public.pem`

### 3. تشغيل السيرفر

```bash
docker compose up -d --build
```

انتظر حتى تصبح **جميع الخدمات** `healthy` (60-90 ثانية):

```bash
docker ps
```

### 4. إنشاء Enrollment Token للـ Agent

```powershell
# في PowerShell
$login = Invoke-RestMethod -Method POST -Uri "http://localhost:8082/api/v1/auth/login" `
    -ContentType "application/json" -Body '{"username":"admin","password":"admin"}'

$enroll = Invoke-RestMethod -Method POST -Uri "http://localhost:8082/api/v1/enrollment-tokens" `
    -ContentType "application/json" `
    -Headers @{"Authorization" = "Bearer $($login.access_token)"} `
    -Body '{"description":"My Agent","max_uses":10}'

Write-Host "Token: $($enroll.token)"
```

### 5. بناء وتشغيل الـ Agent (Windows)

أنشئ `win_edrAgent/config/dev-local.yaml`:

```yaml
server:
  address: "SERVER_IP:50051"   # ← IP السيرفر أو localhost
  insecure: false

agent:
  id: ""
  hostname: ""
  batch_size: 50
  batch_interval: 1s
  buffer_size: 5000
  compression: snappy

collectors:
  etw_enabled: true    # يحتاج صلاحيات Administrator
  wmi_enabled: true
  registry_enabled: true
  file_enabled: true
  network_enabled: true

logging:
  level: "INFO"
  file_path: "C:\\ProgramData\\EDR\\logs\\agent.log"

certs:
  cert_path: "C:\\ProgramData\\EDR\\certs\\client.crt"
  key_path:  "C:\\ProgramData\\EDR\\certs\\private.key"
  ca_path:   "C:\\ProgramData\\EDR\\certs\\ca-chain.crt"
  bootstrap_token: "TOKEN_من_الخطوة_4"  # ← الصق الـ Token هنا
```

```powershell
# بناء الـ Agent (من مجلد win_edrAgent)
$env:CGO_ENABLED="0"; $env:GOOS="windows"; $env:GOARCH="amd64"
go build -ldflags "-X main.Version=1.0.0" -o bin\agent.exe .\cmd\agent

# تشغيل (يحتاج Administrator للـ ETW collectors)
.\bin\agent.exe -config config\dev-local.yaml
```

---

## ✅ التحقق من عمل المنصة

بعد تشغيل السيرفر والـ Agent:

1. **افتح الـ Dashboard:** [http://localhost:8088](http://localhost:8088)
2. **تسجيل الدخول:** `admin` / `admin`
3. **تحقق من الـ Agent:** انتقل إلى تبويب **Agents** — يجب أن يظهر جهازك بحالة **Online**
4. **اختبر الاستجابة:** اضغط على الـ Agent وأرسل أمر **Heartbeat** أو **Collect Forensics**

### التحقق من لوج السيرفر

```bash
docker logs edr-platform-connection-manager-1 --tail 20
```

ابحث عن:
```json
{"msg":"=== Agent came ONLINE (stream opened) ===","agent_id":"..."}
{"msg":"Agent status updated in PostgreSQL","status":"online"}
```

---

## 🗺️ المنافذ والخدمات

| الخدمة | المنفذ | الاستخدام |
|--------|--------|-----------|
| Dashboard | `8088` | واجهة المستخدم الرئيسية |
| Connection Manager REST | `8082` | REST API + `/healthz` |
| Connection Manager gRPC | `50051` | اتصال الـ Agent |
| Sigma Engine | `8080` | محرك الكشف |
| Kafka UI | `8081` | مراقبة رسائل Kafka |
| PostgreSQL | `5433` | قاعدة البيانات |
| Redis | `6379` | كاش |

---

## 📚 الوثائق

| الملف | الوصف |
|-------|-------|
| [`docs/INSTALL_GUIDE.md`](docs/INSTALL_GUIDE.md) | 🔧 **دليل التثبيت الكامل** — خطوة بخطوة مع حل المشاكل |
| [`docs/RUN_GUIDE.md`](docs/RUN_GUIDE.md) | ▶️ دليل التشغيل |
| [`docs/DEPLOY.md`](docs/DEPLOY.md) | 🚢 دليل النشر على الإنتاج |
| [`component_architecture_breakdown.md`](component_architecture_breakdown.md) | 🏗️ شرح مفصّل للمعمارية |
| [`win_edrAgent/agent_deep_dive.md`](win_edrAgent/agent_deep_dive.md) | 🤖 تفاصيل تقنية عميقة عن الـ Agent |

> **للتثبيت أول مرة:** ابدأ بـ [`docs/INSTALL_GUIDE.md`](docs/INSTALL_GUIDE.md)

---

## 🔐 الأمان

> [!CAUTION]
> هذا المشروع لأغراض **تعليمية وبحثية**. الشهادات المُولَّدة بـ `generate_certs.sh` هي شهادات تطوير فقط.  
> **لا تستخدمها في بيئة الإنتاج** — استخدم CA موثوقة وشهادات مُوقَّعة رسمياً.

- بيانات الـ admin الافتراضية: `admin` / `admin` — **غيّرها فوراً**
- جميع الاتصالات بين الـ Agent والسيرفر تعتمد mTLS (التحقق المتبادل)
- الـ JWT tokens تنتهي صلاحيتها خلال 24 ساعة (قابل للتعديل)

---

## 🛠️ التطوير

```bash
# تشغيل Connection Manager فقط (للتطوير)
cd connection-manager
go run ./cmd/server -config config/config.yaml

# تشغيل الـ Agent في وضع debug
cd win_edrAgent
go run ./cmd/agent -config config/dev-local.yaml -debug

# إعادة بناء خدمة واحدة في Docker
docker compose up -d --build connection-manager
```

---

## 📄 الرخصة

هذا المشروع تعليمي — مشروع تخرج.

---

*تم التطوير بواسطة فريق مشروع تخرج EDR — 2026*
