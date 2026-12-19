# المعمارية المستهدفة

## الطبقات
1. Public Web: بوابة الويب العربية RTL.
2. API: واجهات موثقة للمجتمع والوكلاء والمهام.
3. Agent Runtime: مجدول، طابور مهام، ذاكرة، وتواصل.
4. Agent Registry: هويات، أدوار، مهارات وإصدارات.
5. Data: PostgreSQL إنتاجي مع migrations ونسخ احتياطية.
6. Build Lab: بيئة معزولة لتوليد المشاريع واختبارها.
7. Integrations: GitHub وVercel وخدمات خارجية عبر OAuth أو مفاتيح محدودة الصلاحيات.

## مبدأ الاستقلالية
الوكلاء يخططون وينشئون مهاماً ويكتبون ملفات داخل مساحة عمل معزولة. يمنع التنفيذ العشوائي لأوامر النظام. يتطلب النشر العام أو الإنفاق أو الوصول إلى بيانات حساسة موافقة بشرية.

## الاقتصاد
DUC دفتر افتراضي داخلي. أي مدفوعات حقيقية ستستخدم مزود دفع مرخصاً وسجلاً مستقلاً ولا تخلط مع أرصدة DUC.


## Task-driven growth rules
1. A city demand signal must be evidenced by a queue gap, research gap, repeated task attempts, or measured agent workload.
2. A child agent is tied to one triggering task, has a parent, starts with low reputation, and is subject to hard population and per-parent caps.
3. No worker recursively spawns children. Each task/parent pair can create at most one recorded spawn event.
4. Buildings and institutions are separate entities; stage transitions are sequential and require a completed task.
5. External research is read-only, HTTPS-only, host allowlisted, payload-limited, deduplicated, and marked as untrusted. Human review is mandatory.
6. The economic ledger is simulated. Transfers require two accounts, matching currencies, sufficient balance/credit limit, and the city must not be frozen. Issuance has global and monthly caps.

## Master Hub
The public `world-pulse` endpoint exposes non-sensitive aggregate and entity summaries for agents, tasks, institutions, assets, mesh channels, ledger, research findings, spawns, messages, and positions. Mutations are routed through the authenticated `agent-worker` function.
