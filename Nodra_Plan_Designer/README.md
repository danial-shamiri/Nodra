# Nodra Plan Designer

[Documentation](01-docs/) | [Server tools](02-tools/) | [Maps](04-maps/) | [Docker management](05-container-management/Manual.md) | [Web app](dist/) | [Server](server/)

## مدیریت چهار سرویس با یک فرمان

[English manual](./05-container-management/Manual.md)

PowerShell 7: cd 05-container-management, then run `pwsh ./Nodra.ps1`.
پیش‌نیاز: Docker با کانتینر لینوکسی و Compose دارای گزینهٔ `up --wait`.

برای نصب تازه، پوشهٔ کامل پروژه را بگیرید و در آن اجرا کنید:

```powershell
git clone --filter=blob:none --sparse https://github.com/danial-shamiri/Nodra.git
cd Nodra
git sparse-checkout set Nodra_Plan_Designer
cd Nodra_Plan_Designer/05-container-management
pwsh ./Nodra.ps1 install
```

نصب اول به اینترنت نیاز دارد. در [صفحهٔ ورود](http://127.0.0.1:8788/) با حساب اولیه وارد شوید و رمز را به حداقل ۸ نویسه تغییر دهید.
نصب تازه بانک اطلاعاتی مستقل می‌سازد و داده‌های قبلی را انتقال نمی‌دهد. روی نصب موجود از `start` استفاده کنید.

| گزینه | دستور | کارکرد |
|---|---|---|
| ۱ | `start` | شروع سرویس‌ها با کنترل سلامت |
| ۲ | `stop` | توقف هر چهار سرویس بدون حذف داده |
| ۳ | `restart` | توقف و راه‌اندازی مجدد |
| ۴ | `status` | وضعیت، پورت‌ها و نشانی وب |
| ۵ | `backup` | بکاپ فوری در volume بکاپ و بررسی فهرست فایل |
| ۶ | `logs` | نمایش گزارش‌ها |
| ۷ | خروج | بستن منو بدون توقف برنامه |
| ۸ | `install` | ساخت ایمیج، کلیدها، ولوم‌ها و بانک جدید |

| پارامتر | توضیح |
|---|---|
| `-Project` | نام نصب؛ پیش‌فرض `nodra-server`. برای هر نصب، همان نام را در همه فرمان‌ها تکرار کنید. |
| `-SourcePath` | مسیر سورس کامل هنگام نصب؛ پیش‌فرض پوشهٔ والد اسکریپت |
| `-WebPort` و `-SshPort` | پورت‌های محلی هنگام نصب؛ پیش‌فرض ۸۷۸۸ و ۲۲۲۲ |
| `-SshPublicKey` | مسیر کلید عمومی OpenSSH هنگام نصب؛ بدون آن SSH در نصب جدید غیرفعال است. |
| `-Service` | فیلتر لاگ: `all`، `plan-designer`، `db`، `snapshot-worker` یا `backup` |
| `-Tail` و `-Follow` | تعداد خطوط آخر هر سرویس (پیش‌فرض ۸۰) و مشاهدهٔ زنده تا Ctrl+C |
| `-Timeout` | مهلت انتظار آمادگی، به ثانیه؛ پیش‌فرض ۱۸۰ |

```powershell
pwsh ./Nodra.ps1 install -Project branch2 -WebPort 8890 -SshPort 2225 -SshPublicKey "$HOME/.ssh/id_ed25519.pub"
pwsh ./Nodra.ps1 status -Project branch2
pwsh ./Nodra.ps1 logs -Project branch2 -Service db -Tail 30 -Follow
pwsh ./Nodra.ps1 backup -Project branch2
ssh -p 2225 d.shamiri@127.0.0.1
```

در نصب جدید، برنامه از کپی فایل‌های زمان نصب در volume اجرا می‌شود. تغییر سورس روی میزبان یا `restart` نسخهٔ برنامه را به‌روز نمی‌کند.
از دستورات `help` و `menu` برای راهنما و منوی تعاملی استفاده کنید.

## About

Nodra Plan Designer is a browser-based floor plan and equipment layout editor. Draw and measure walls, arrange furniture and network equipment, and visualize camera coverage and access point range. A sample floor is included so you can try the editor before starting your own plan.

This checkout runs as a Docker service backed by PostgreSQL 16. The server owns plans, preferences, camera configuration and JPEG snapshots. Access is managed using users, groups, roles and resource scopes. See [DOCKER.md](05-container-management/DOCKER.md) for operation, migration and recovery.

The source checkout is mounted at /workspace/Nodra/Nodra_Plan_Designer. The API is in server/api.cjs, initialization and plan revisions in server/plans.cjs, schema in server/schema.sql, access control in server/auth.cjs and server/db.cjs, and periodic capture in server/worker.cjs. The browser loads the account and management UI from dist/02-scripts/08-account.js.

Open http://127.0.0.1:8788/ after starting the Docker stack.
