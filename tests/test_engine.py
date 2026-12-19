import tempfile,unittest
from pathlib import Path
import engine
class TestWorld(unittest.TestCase):
 def setUp(self):
  self.old=engine.DB
  self.tmp=tempfile.TemporaryDirectory()
  engine.DB=Path(self.tmp.name)/"test.sqlite3"
  self.c=engine.db();engine.init(self.c)
 def tearDown(self):
  self.c.close();engine.DB=self.old;self.tmp.cleanup()
 def test_constitution(self):
  s=engine.state(self.c)
  self.assertEqual(s["access_mode"],"hybrid");self.assertEqual(s["economy_mode"],"hybrid");self.assertEqual(s["autonomy"],"high")
  self.assertEqual(s["agents"],8);self.assertEqual(s["cities"],5);self.assertEqual(s["institutions"],6)
 def test_cycle(self):
  r=engine.cycle(self.c);self.assertEqual(r["cycle"],1);self.assertEqual(r["agents"],8)
  self.assertGreaterEqual(self.c.execute("SELECT COUNT(*) FROM messages").fetchone()[0],8)
 def test_spawn(self):
  engine.spawn(self.c,"MEDIATOR","حل النزاعات");self.assertEqual(engine.state(self.c)["agents"],9)
 def test_duplicate(self):
  with self.assertRaises(ValueError):engine.spawn(self.c,"ATLAS","نسخة")
if __name__=="__main__":unittest.main()
