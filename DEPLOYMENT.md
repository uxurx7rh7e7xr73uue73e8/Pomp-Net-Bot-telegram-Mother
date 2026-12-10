# مستندات معماری، استقرار و راه‌اندازی MOHAMMAD POMPNET (هسته فاکسیما)

## ۱. تحلیل معماری هسته اصلی Faoxima و تطبیق چندکاربره

پروژه مرجع `Mmd-Amir/Faoxima` یک سامانه فروش اشتراک VPN تلگرامی مبتنی بر PHP/MySQL است که شامل بخش‌های زیر است:
- هسته بات و کیبوردهای فارسی (`index.php`, `re/keyboard.php`, `text.json`)
- ربات‌ساز و زیرربات مستقل (`table.php` -> جدول `botsaz` و پوشه `vpnbot/Default/`)
- ارتباط با پنل‌های واقعی VPN (`Marzban.php`, `x-ui_single.php`, `PasarGuard.php`, `remnawave.php`, `panels.php`)
- مدیریت محصولات، مشتریان، نمایندگان، کیف‌پول، رسید کارت‌به‌کارت، کد تخفیف و تیکت (`panel/*.php`)

در پلتفرم **MOHAMMAD POMPNET** این هسته به‌صورت **Multi-Tenant واقعی** روی Node.js + Express + TypeScript + SQLite (WAL) پیاده‌سازی شده است:
- هر ربات ساخته‌شده در جدول `bots` با کلید مستقل و توکن رمزنگاری‌شده (`AES-256-GCM`) ذخیره می‌شود.
- تمام جداول عملیاتی (`bot_panels`, `bot_products`, `bot_customers`, `bot_orders`, `bot_payments`, `bot_tickets`, `bot_discounts`) دارای کلید `bot_id` هستند و در لایه API مالکیت (`owner_user_id === req.user.id`) به صورت سخت‌گیرانه بررسی می‌شود.
- هیچ کد ناشناس کاربری روی سرور اجرا نمی‌شود؛ تمام ربات‌های فرزند از طریق موتور امن و ایزوله `TelegramBotOrchestrator` اجرا می‌شوند.

---

## ۲. نکات مهم استقرار دائمی (Replit / Cloud Run در مقابل Docker VPS)

1. **محدودیت محیط‌های Serverless / Sleep-on-Idle (مثل Replit Free یا Cloud Run Scale-to-Zero)**:
   - موتور `TelegramBotOrchestrator` از **Long-Polling (`getUpdates`)** برای ربات مادر (`@sazinobot`) و تمام ربات‌های فرزند استفاده می‌کند تا بدون نیاز به دامنه Webhook عمومی فوراً کار کند.
   - اگر هاست شما پس از عدم فعالیت (Idle) کانتینر را بخواباند، Polling متوقف می‌شود و تا زمان بیدار شدن کانتینر پیام‌های تلگرام در صف می‌مانند.
2. **راهکار استقرار دائمی ۲۴/۷**:
   - **روش اول (Docker VPS — پیشنهادی برای ۲۴/۷)**: با `docker compose up -d` روی یک سرور لینوکسی اجرا کنید؛ دیتابیس در Volume `faoxima_data` (`/app/data/faoxima.db`) کاملاً ماندگار است و کانتینر `restart: unless-stopped` دارد.
   - **روش دوم (Webhook Production)**: مسیرهای `/api/telegram/master/webhook` و `/api/telegram/bot/:botId/webhook` با هدر امنیتی `X-Telegram-Bot-Api-Secret-Token` آماده شده‌اند تا در محیط‌های Serverless با ثبت `setWebhook` هم بدون نیاز به Polling دائمی اجرا شوند.

---

## ۳. تنظیمات امنیتی پیش از انتشار

- متغیر `FAOXIMA_ENCRYPTION_KEY` را با یک رشته تصادفی حداقل ۳۲ کاراکتری در **Secrets** تنظیم کنید.
- متغیر `MASTER_BOT_TOKEN` را در **Secrets** (یا در پنل امن مدیر اصلی `8591858191`) وارد کنید.
- کلید `GEMINI_API_KEY` (و در صورت نیاز `OPENAI_API_KEY` و `DEEPSEEK_API_KEY`) را فقط در **Secrets / Environment Variables** قرار دهید.
- هرگز توکن افشاشده قبلی را استفاده نکنید؛ از `@BotFather` دستور `/revoke` را بزنید و توکن جدید بگیرید.
