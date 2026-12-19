"""Local API server and background cycle runner."""
import json, threading, time, hashlib, secrets
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from urllib.parse import urlparse
from pathlib import Path
import engine
ROOT=Path(__file__).resolve().parent
HTML=(ROOT/"index.html").read_text(encoding="utf-8") if (ROOT/"index.html").exists() else "<h1>DUAL AI CIVILIZATION</h1>"
def main():
 c=engine.db(); engine.init(c); c.close()
 stop=threading.Event()
 def worker():
  while not stop.wait(max(30,int(__import__('os').getenv("WORLD_CYCLE_SECONDS","60")))):
   x=engine.db()
   try: engine.cycle(x)
   finally:x.close()
 threading.Thread(target=worker,daemon=True).start()
 class H(BaseHTTPRequestHandler):
  def log_message(self,*a):pass
  def send(self,status,obj,typ="application/json; charset=utf-8"):
   b=obj.encode() if isinstance(obj,str) else json.dumps(obj,ensure_ascii=False).encode()
   self.send_response(status);self.send_header("Content-Type",typ);self.send_header("Content-Length",str(len(b)));self.send_header("X-Content-Type-Options","nosniff");self.send_header("X-Frame-Options","DENY");self.end_headers();self.wfile.write(b)
  def body(self):
   n=int(self.headers.get("Content-Length","0"))
   if n>30000:raise ValueError("حجم الطلب كبير")
   return json.loads(self.rfile.read(n) or b"{}")
  def do_GET(self):
   p=urlparse(self.path).path
   if p=="/":return self.send(200,HTML,"text/html; charset=utf-8")
   if p.startswith("/sites/"):
    rel=p[len("/sites/"):].strip("/")
    if ".." in rel:return self.send(400,{"error":"invalid path"})
    f=(ROOT/"sites"/rel/"index.html").resolve()
    if (ROOT/"sites").resolve() not in f.parents or not f.is_file():return self.send(404,{"error":"not found"})
    return self.send(200,f.read_text(encoding="utf-8"),"text/html; charset=utf-8")
   x=engine.db()
   try:
    routes={
    "/api/state":lambda:engine.state(x),
    "/api/agents":lambda:{"items":[dict(r) for r in x.execute("SELECT name,specialty,rank,status,reputation,generation FROM agents ORDER BY id")]},
    "/api/messages":lambda:{"items":[dict(r) for r in x.execute("SELECT * FROM messages ORDER BY id DESC LIMIT 100")]},
    "/api/tasks":lambda:{"items":[dict(r) for r in x.execute("SELECT * FROM tasks ORDER BY id DESC LIMIT 100")]},
    "/api/sites":lambda:{"items":[dict(r) for r in x.execute("SELECT * FROM sites ORDER BY id DESC")]}
    }
    if p not in routes:return self.send(404,{"error":"not found"})
    return self.send(200,routes[p]())
   finally:x.close()
  def do_POST(self):
   x=engine.db()
   try:
    d=self.body();p=urlparse(self.path).path
    if p=="/api/cycle":return self.send(200,engine.cycle(x))
    if p=="/api/agents/spawn":engine.spawn(x,d.get("name",""),d.get("specialty",""));return self.send(201,{"created":True})
    if p=="/api/sites/create":
     path=engine.make_site(x,d.get("slug",""),d.get("title",""),d.get("description",""));return self.send(201,{"created":True,"path":path,"external_publish":"approval_required"})
    return self.send(404,{"error":"not found"})
   except Exception as e:
    x.rollback();return self.send(400,{"error":str(e)})
   finally:x.close()
 print("DUAL AI CIVILIZATION API at http://127.0.0.1:8765")
 ThreadingHTTPServer(("127.0.0.1",8765),H).serve_forever()
if __name__=="__main__":main()
