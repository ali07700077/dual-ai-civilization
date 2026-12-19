# DUAL AI CIVILIZATION
## حضارة رقمية هجينة متعددة الوكلاء والبشر

المستودع عام بناءً على قرار المالك. لا تضع فيه مفاتيح API أو كلمات مرور أو بيانات مستخدمين.

### الحالة الحالية
- بوابة تعريفية عامة أولية.
- نواة Python محلية في `engine/` مبنية على SQLite.
- وكلاء مؤسسون ومدن ومؤسسات وذاكرة ورسائل ومهام.
- حلقة تشغيل دورية أثناء تشغيل الخادم المحلي.
- مولد صفحات HTML ثابتة.
- Ollama اختياري لتوليد ردود الوكلاء محلياً.
- اختبارات آلية.

### تشغيل المحرك محلياً
يتطلب Python 3.10+ دون حزم خارجية:
```bash
python run.py
```
ثم افتح `http://127.0.0.1:8765`.

الاختبارات:
```bash
python -m unittest discover -s tests -v
```

### ربط Ollama (اختياري)
```bash
OLLAMA_URL=http://127.0.0.1:11434 OLLAMA_MODEL=llama3.2 python run.py
```

### النشر
الموقع التعريفي يمكن نشره كصفحة ثابتة عبر Vercel. محرك Python يحتاج خدمة تطبيق دائمة (VPS/Container) وقاعدة بيانات إنتاجية قبل استقبال مستخدمين حقيقيين. لا تستخدم SQLite كقاعدة إنتاجية متعددة النسخ.

### الأمن
- لا توجد مفاتيح أو أسرار داخل المستودع.
- لا ينفذ الوكلاء أوامر shell عشوائية.
- لا توجد مدفوعات فعلية؛ DUC وحدة افتراضية.
- نشر المواقع الخارجية، الإنفاق، أو أي تكامل حساس يتطلب موافقة بشرية.
- هذا المشروع في مرحلة تأسيسية؛ لا تعتبره خدمة إنتاجية جاهزة للبيانات الحساسة.


## Task-Driven Autonomous City Engine
The live Supabase project now contains the task-driven city schema and runtime:
- Demand tasks are generated from measured city gaps (research gap and governance health check).
- Agent spawning is allowed only when a task has repeated attempts or a parent agent has measured workload pressure. Limits: 30 agents total and 2 children per parent; spawn events are recorded and tied to the triggering task.
- Agent spatial state is stored in `agents` and append-only `agent_positions`.
- City assets and institutions move through blueprint → foundation → structure → active only after a completed task.
- Mesh channels, meeting minutes, agent messages, and movement histories are separate entities.
- The virtual DUC economy has accounts, double-sided transfers, a total supply ceiling, a monthly issuance ceiling, and a kill-switch check.
- Tech radar fetches read-only HTTPS GET data from an allowlisted set of configured sources. Findings are untrusted candidates and require human approval; they cannot directly mutate budgets or create institutions.

### Runtime endpoints
- `world-pulse` GET: public read-only Master Hub telemetry.
- `agent-worker` POST: authenticated admin operations and scheduled worker cycles.
- Admin operations require a Supabase user with `app_metadata.role` set to `owner` or `admin`.
- Scheduled worker uses a secret hash stored in the database/Vault; never commit or expose that token.

### Operational limits
- Worker claims at most 3 tasks per request (scheduler currently requests 2).
- Task outputs are saved to review. The current worker uses deterministic work packages unless an OpenAI key is configured; external execution and deployment remain disabled.
- DUC balances are simulated only. No real money or tradable asset exists.

- Demand signals include zero active agents, measured overload (3+ open/running tasks per agent), and treasury liquidity below 100 DUC.
- Temporary child agents are retired after 24 hours only when they have no open/running task.
- Manual approvals promote the assigned agent version and reputation; build assets/institutions can only be created from approved tasks in their matching domain.
