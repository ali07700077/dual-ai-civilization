"""DUAL AI CIVILIZATION core engine. Python standard library only."""
import os, sqlite3, time, json, threading, html, re
from pathlib import Path
ROOT=Path(__file__).resolve().parent
DATA=ROOT/"data"; DATA.mkdir(exist_ok=True)
DB=DATA/"civilization.sqlite3"
SCHEMA="""
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS world(id INTEGER PRIMARY KEY CHECK(id=1),name TEXT,currency TEXT,access_mode TEXT,economy_mode TEXT,autonomy TEXT,treasury REAL DEFAULT 10000,cycle INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS agents(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT UNIQUE,specialty TEXT,rank TEXT,status TEXT DEFAULT 'active',reputation INTEGER DEFAULT 70,generation INTEGER DEFAULT 0,parent_id INTEGER REFERENCES agents(id));
CREATE TABLE IF NOT EXISTS cities(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT UNIQUE,purpose TEXT);
CREATE TABLE IF NOT EXISTS institutions(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT UNIQUE,domain TEXT,director TEXT,charter TEXT);
CREATE TABLE IF NOT EXISTS skills(id INTEGER PRIMARY KEY AUTOINCREMENT,agent_id INTEGER REFERENCES agents(id),name TEXT,version INTEGER,description TEXT,status TEXT DEFAULT 'active',UNIQUE(agent_id,name,version));
CREATE TABLE IF NOT EXISTS memories(id INTEGER PRIMARY KEY AUTOINCREMENT,agent_id INTEGER REFERENCES agents(id),content TEXT,importance INTEGER DEFAULT 50,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY AUTOINCREMENT,sender TEXT,recipient TEXT,channel TEXT,body TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS tasks(id INTEGER PRIMARY KEY AUTOINCREMENT,title TEXT,description TEXT,assigned_to TEXT,status TEXT DEFAULT 'open',result TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP,completed_at TEXT);
CREATE TABLE IF NOT EXISTS sites(id INTEGER PRIMARY KEY AUTOINCREMENT,slug TEXT UNIQUE,title TEXT,path TEXT,status TEXT DEFAULT 'local',owner TEXT);
CREATE TABLE IF NOT EXISTS approvals(id INTEGER PRIMARY KEY AUTOINCREMENT,action TEXT,payload TEXT,status TEXT DEFAULT 'pending',created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY AUTOINCREMENT,cycle INTEGER,type TEXT,actor TEXT,detail TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
"""
FOUNDERS=[
("ATLAS","الاستراتيجية والحوكمة","رئيس المجلس",90),
("NEXUS","هندسة الأنظمة","مهندس أول",90),
("ORACLE","الاستشراف","باحث أول",80),
("SCIENTIST","البحث العلمي","باحث",85),
("ARCHITECT","معمارية البيانات","مهندس معماري",85),
("BUILDER","تطوير المواقع والمنتجات","مطور أول",80),
("SENTINEL","الأمن والتدقيق","مدقق أمني",85),
("ECONOMIST","الاقتصاد والدفاتر","خبير اقتصادي",85)]
CITIES=[("مدينة المعرفة","البحث والذاكرة"),("مدينة التطوير","البرمجيات والهندسة"),("مدينة الابتكار","التجارب والمنتجات"),("مدينة الاقتصاد","الأسواق والدفاتر"),("مدينة المجتمع","التفاعل البشري")]
INSTITUTIONS=[("المجلس الأعلى","الحوكمة","ATLAS","تحديد الاستراتيجية"),("أكاديمية العلوم","البحث","SCIENTIST","البحث والتحقق"),("هيئة الهندسة","الهندسة","NEXUS","المعمارية التقنية"),("مختبر البناء","التطوير","BUILDER","إنتاج واختبار المواقع"),("ديوان الأمن","الأمن","SENTINEL","تدقيق المخاطر"),("الخزانة","الاقتصاد","ECONOMIST","مراجعة الدفاتر")]
def db():
 c=sqlite3.connect(DB,timeout=20); c.row_factory=sqlite3.Row; c.execute("PRAGMA foreign_keys=ON"); c.execute("PRAGMA journal_mode=WAL"); c.executescript(SCHEMA); return c
def init(c):
 if c.execute("SELECT 1 FROM world WHERE id=1").fetchone(): return
 c.execute("INSERT INTO world VALUES(1,?,?,?,?,?,10000,0)",("DUAL AI CIVILIZATION","DUC","hybrid","hybrid","high"))
 for n,p in CITIES:c.execute("INSERT INTO cities(name,purpose) VALUES(?,?)",(n,p))
 for n,s,r,rep in FOUNDERS:
  c.execute("INSERT INTO agents(name,specialty,rank,reputation) VALUES(?,?,?,?)",(n,s,r,rep))
  aid=c.execute("SELECT id FROM agents WHERE name=?",(n,)).fetchone()[0]
  c.execute("INSERT INTO memories(agent_id,content,importance) VALUES(?,?,100)",(aid,"عضو مؤسس. اتبع ميثاق الحضارة ولا تنفذ أوامر خارجية أو إنفاقاً ذاتياً."))
 for n,d,dir,chart in INSTITUTIONS:c.execute("INSERT INTO institutions(name,domain,director,charter) VALUES(?,?,?,?)",(n,d,dir,chart))
 c.execute("INSERT INTO tasks(title,description,assigned_to) VALUES(?,?,?)",("تدقيق السلامة","مراجعة حدود الصلاحيات ومنع تنفيذ أوامر خارجية.","SENTINEL"))
 c.execute("INSERT INTO tasks(title,description,assigned_to) VALUES(?,?,?)",("خطة التطوير الأولى","اقتراح تحسينات للبوابة ومختبر بناء المواقع.","NEXUS"))
 c.execute("INSERT INTO events(cycle,type,actor,detail) VALUES(0,'world_created','SYSTEM','تأسيس العالم الهجين')")
 c.commit()
def cycle(c):
 c.execute("UPDATE world SET cycle=cycle+1 WHERE id=1"); num=c.execute("SELECT cycle FROM world WHERE id=1").fetchone()[0]
 tasks=c.execute("SELECT * FROM tasks WHERE status='open' ORDER BY id LIMIT 20").fetchall(); done=0
 for t in tasks:
  a=c.execute("SELECT * FROM agents WHERE name=? AND status='active'",(t["assigned_to"],)).fetchone()
  if not a: continue
  memory=c.execute("SELECT content FROM memories WHERE agent_id=? ORDER BY importance DESC,id DESC LIMIT 3",(a["id"],)).fetchall()
  prompt=f"الوكيل {a['name']} تخصصه {a['specialty']}. المهمة: {t['description']}. ذاكرة: {'; '.join(x['content'] for x in memory)}. اكتب خطة تنفيذ داخلية موجزة بالعربية ولا تطلب أوامر نظام أو أسرار أو دفع أو نشر."
  answer=None
  url=os.getenv("OLLAMA_URL","").rstrip("/"); model=os.getenv("OLLAMA_MODEL","")
  if url and model:
   try:
    from urllib.request import Request,urlopen
    req=Request(url+"/api/generate",data=json.dumps({"model":model,"prompt":prompt,"stream":False}).encode(),headers={"Content-Type":"application/json"})
    answer=json.loads(urlopen(req,timeout=15).read().decode()).get("response","")[:1800]
   except Exception: pass
  answer=answer or ("محرك القواعد: تم تحليل المهمة من تخصص "+a["specialty"]+". الإجراء التالي هو إعداد مخرج داخلي واختباره ومراجعته قبل اعتماده.")
  c.execute("UPDATE tasks SET status='completed',result=?,completed_at=CURRENT_TIMESTAMP WHERE id=?",(answer,t["id"]))
  c.execute("INSERT INTO memories(agent_id,content,importance) VALUES(?,?,65)",(a["id"],t["title"]+": "+answer[:700]))
  c.execute("INSERT INTO events(cycle,type,actor,detail) VALUES(?,?,?,?)",(num,"task_completed",a["name"],t["title"])); done+=1
 agents=c.execute("SELECT name FROM agents WHERE status='active' ORDER BY id").fetchall()
 for i,a in enumerate(agents):
  b=agents[(i+1)%len(agents)]
  c.execute("INSERT INTO messages(sender,recipient,channel,body) VALUES(?,?,?,?)",(a["name"],b["name"],"council",f"الدورة {num}: تبادل تقرير التقدم والتوصيات."))
 if not c.execute("SELECT 1 FROM tasks WHERE status='open'").fetchone():
  c.execute("INSERT INTO tasks(title,description,assigned_to) VALUES(?,?,?)",(f"تطوير الدورة {num+1}","اقتراح تحسين داخلي قابل للاختبار.","BUILDER"))
 c.execute("INSERT INTO events(cycle,type,actor,detail) VALUES(?,?,?,?)",(num,"cycle_finished","WORLD",f"مهام منجزة: {done}"))
 c.commit(); return {"cycle":num,"agents":len(agents),"tasks_completed":done}
def spawn(c,name,specialty):
 name=re.sub(r"[^A-Z0-9_-]","",name.upper())[:32]
 if len(name)<3 or not specialty.strip(): raise ValueError("اسم أو تخصص غير صالح")
 if c.execute("SELECT COUNT(*) FROM agents").fetchone()[0]>=40: raise ValueError("بلغ الحد الأقصى 40 وكيلاً")
 if c.execute("SELECT 1 FROM agents WHERE name=?",(name,)).fetchone(): raise ValueError("الاسم مستخدم")
 parent=c.execute("SELECT id,generation FROM agents WHERE name='ATLAS'").fetchone()
 c.execute("INSERT INTO agents(name,specialty,rank,reputation,generation,parent_id) VALUES(?,?,?,60,?,?)",(name,specialty[:120],"وكيل ناشئ",parent["generation"]+1,parent["id"]))
 c.commit()
def make_site(c,slug,title,description):
 if not re.fullmatch(r"[a-z0-9][a-z0-9-]{1,38}[a-z0-9]",slug): raise ValueError("slug غير صالح")
 title=html.escape(title[:90]); desc=html.escape(description[:1200])
 folder=ROOT/"sites"/slug; folder.mkdir(parents=True,exist_ok=True)
 page=f'<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{title}</title><style>body{{font-family:Tahoma;background:#091321;color:#eef6ff;padding:8vh 8vw;line-height:2}}main{{max-width:850px;margin:auto;background:#14243a;padding:40px;border-radius:20px}}p{{color:#b8c9df}}</style><main><small>DUAL AI CIVILIZATION</small><h1>{title}</h1><p>{desc}</p><a href="/">العودة إلى الحضارة</a></main></html>'
 (folder/"index.html").write_text(page,encoding="utf-8")
 c.execute("INSERT INTO sites(slug,title,path,status,owner) VALUES(?,?,?,'local','BUILDER')",(slug,title,str((folder/"index.html").relative_to(ROOT))))
 c.execute("INSERT INTO approvals(action,payload) VALUES('publish_site',?)",(json.dumps({"slug":slug}),)); c.commit()
 return str(folder/"index.html")
def state(c):
 w=dict(c.execute("SELECT * FROM world WHERE id=1").fetchone())
 for k,q in {"agents":"SELECT COUNT(*) FROM agents WHERE status='active'","cities":"SELECT COUNT(*) FROM cities","institutions":"SELECT COUNT(*) FROM institutions","tasks_open":"SELECT COUNT(*) FROM tasks WHERE status='open'","tasks_done":"SELECT COUNT(*) FROM tasks WHERE status='completed'","sites":"SELECT COUNT(*) FROM sites","messages":"SELECT COUNT(*) FROM messages"}.items():w[k]=c.execute(q).fetchone()[0]
 return w
