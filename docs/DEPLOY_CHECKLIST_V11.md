# Deploy Kontrol Listesi — v11 (10 özellik paketi, 25 Ara 2026)

Kod GitHub `main`'de hazır ve testleri yeşil (functions 87/87, app 92/92, panel build OK).
**Deploy bu listenin sırasıyla, Matt'in Mac'indeki Cloud Shell'den (ma.bugucam) yapılır.**
Her zamanki kural: önce env yedeği, sonra yeni kopya; eski kopyaya ASLA dokunma.

## 0. Hazırlık

1. Cloud Shell'de v10 env'sini yedekle: `cp ~/ravlink-crm-v10/functions/.env ~/preserved-v11.env`
   (ELEVENLABS_WEBHOOK_SECRET, ELEVENLABS_WEBHOOK_SECRET_MCAZE ve ELEVENLABS_API_KEY
   bu dosyada yaşıyor — kaybolursa voice intake kırılır.)
2. Yeni kopya: GitHub `mabgcm/RavLinkCRM` main'i `~/ravlink-crm-v11` olarak çek.
3. `~/preserved-v11.env` içeriğini `~/ravlink-crm-v11/functions/.env` olarak yerleştir,
   sonra aşağıdaki YENİ değişkenleri ekle.

## 1. functions/.env — yeni değişkenler

| Değişken | Değer / nereden | Zorunlu mu |
|---|---|---|
| `PANEL_URL` | `https://crm.ravlink.ca` (bildirim e-postasındaki derin link için; boş bırakılırsa da bu varsayılan kullanılır) | Hayır |
| `TWILIO_ACCOUNT_SID` | Twilio Console (giriş: info@ravlink.ca) → Account Info | SMS bildirimi için |
| `TWILIO_AUTH_TOKEN` | Twilio Console → Account Info | SMS bildirimi için |
| `TWILIO_FROM_NUMBER` | `+13653605011` (Rav Link hattı) | SMS bildirimi için |
| `NOTIFY_SMS_TO` | Sahibin cep numarası (E.164). Kiracı bazlı override: tenant dokümanında `notifySmsTo` | SMS bildirimi için |
| `RESEND_API_KEY` | Resend paneli (hesap: ma.bugucam) → API Keys | E-posta bildirimi + takip + panelden mail için |
| `NOTIFY_EMAIL_TO` | Sahibin e-posta adresi. Override: tenant `notifyEmailTo` | E-posta işleri için |
| `NOTIFY_EMAIL_FROM` | Örn. `Rav Link CRM <crm@ravlink.ca>` — ravlink.ca Resend'de verified domain | E-posta işleri için |
| `LEAD_EMAIL_FROM` | Panelden lead'e giden maillerin göndereni; boşsa `NOTIFY_EMAIL_FROM` kullanılır | Hayır |
| `OPENAI_API_KEY` | OpenAI platform hesabı (e-posta kanalının AI elemesi için) | Hayır — yoksa kanal sezgisel moda düşer, kırılmaz |
| `OPENAI_MODEL` | Boş bırakılırsa `gpt-4o-mini` | Hayır |
| `FOLLOWUP_ENABLED` | `true` (takip süpürmesini kapatmak için `false`) | Hayır |
| `NOTIFY_ENABLED` | `true` (mevcut değişken) | — |

Not: Anahtarlar koda gömülü değil; hepsi yalnız functions/.env'den okunur.
Bildirim kanalları yapılandırılmamışsa fonksiyonlar sessizce atlar — intake asla bildirim yüzünden düşmez.

## 2. Deploy sırası

1. `cd ~/ravlink-crm-v11/functions && npm install` (Node 22)
2. `firebase deploy --only functions`
   - Yeni fonksiyonlar: `emailIntake`, `sendLeadEmail`, `exportLeads` (HTTPS),
     `followupSweep` (zamanlanmış, saatlik), `monthlyBackup` (zamanlanmış, ayda bir).
   - Zamanlanmış fonksiyonlar ilk deploy'da Cloud Scheduler işlerini otomatik kurar (proje Blaze — aktif).
3. Firestore kuralları DEĞİŞMEDİ — rules deploy'u gerekmez.
4. Panel: Vercel projesi `ravlinkcrm` (root: app) GitHub main'den build alır; otomatik
   deploy yoksa Matt'in Chrome'undan manuel redeploy. `widget.js` build ile birlikte
   `https://crm.ravlink.ca/widget.js` adresinde yayınlanır.

## 3. Doğrulama (bu sırayla)

1. `GET /health` → 200.
2. İmzasız `elevenLabsWebhook` POST → 401 (HMAC bozulmadı).
3. `siteIntake` OPTIONS preflight → `access-control-allow-origin` başlığı var (24 Ara dersi: CORS!).
4. ravlink.ca/contact'tan gerçek form gönder → lead panele düştü.
5. Test A-lead oluştur (site formu) → SMS + e-posta bildirimi geldi; içerikte ad/işletme, hizmet,
   puan+gerekçe, özet, geri arama no ve `?lead=` panel linki var; link detayı açıyor.
6. Panel: açılışta Bugün ekranı geliyor; görev/randevu/bayat bölümleri hatasız.
7. Pano: kartlar budanmış (aşama menüsü yok), gecikmiş lead kırmızı; detay sağdan yan panel açılıyor.
8. Test lead'inin detayından e-posta gönder → aktivite zaman akışına "Email sent: …" düştü.
9. "CSV indir" → `ravlink-leads-*.csv` indi; yetkisiz `exportLeads` çağrısı → 401.
10. `emailIntake`'e test e-postası POST et (x-intake-secret ile) → lead/log kaydı oluştu.
11. Cloud Scheduler'da `followupSweep` + `monthlyBackup` işleri görünüyor;
    `firebase functions:log` içinde ilk sweep çalışmasında hata yok.
12. `monthlyBackup`'ı Scheduler'dan "Force run" ile tetikle → `tenants/ravlink/backups/{YYYY-MM}`
    dokümanı + parts oluştu.
13. Widget: boş bir test sayfasına `docs/WIDGET.md`'deki kodu göm → gönderim lead olarak düştü.
14. Yeni kiracı panelinde kurulum şeridi görünüyor; adım işaretleyip kapatınca geri gelmiyor.

## 4. Geri alma

Sorun çıkarsa: `~/ravlink-crm-v10` kopyasından (env: `~/preserved-v10.env`) tekrar
`firebase deploy --only functions`; panel için Vercel'de önceki deployment'a dön.
Yeni koleksiyonlar (tasks/backups/settings) geriye dönük zararsızdır — v10 kodu onları okumaz, silmek gerekmez.
