"""Disposable legacy route baseline. Run: python tests/browser/legacy_baseline.py"""
import json
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(__file__).parent
actors = json.loads((ROOT / 'tests/parity/scenarios/actors.json').read_text())
routes = {'visitor':['/','/login','/signup','/verify-email','/forgot-password'], 'patient':['/patient/body-map','/patient/chat','/patient/consent','/patient/forum'], 'doctor':['/doctor/dashboard','/doctor/chat','/doctor/questions','/doctor/forum'], 'admin':['/admin/dashboard','/admin/security','/admin/forum','/admin/evaluation']}
results=[]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium-browser',headless=True,args=['--no-sandbox'])
 for role, paths in routes.items():
  for mode in ('desktop','narrow-touch'):
   c=b.new_context(viewport={'width':1280 if mode=='desktop' else 320,'height':800},has_touch=mode=='narrow-touch',is_mobile=mode=='narrow-touch')
   page=c.new_page()
   if role!='visitor':
    page.goto('http://127.0.0.1:5173/login',wait_until='networkidle')
    page.locator('#login-email').fill(actors['actors'][role]['email']); page.locator('#login-password').fill(actors['password']); page.get_by_role('button',name='Sign in').click(); page.wait_for_timeout(1000)
   for path in paths:
    failures=[]
    def response(r):
     if r.status>=400: failures.append(f'{r.status} {r.request.method} {r.url.split("?")[0]}')
    page.on('response',response)
    try:
     page.goto('http://127.0.0.1:5173'+path,wait_until='networkidle',timeout=15000); page.wait_for_timeout(300)
     before=page.url
     text=page.locator('body').inner_text()[:350]
     width=page.evaluate('({scroll:document.documentElement.scrollWidth, client:document.documentElement.clientWidth})')
     page.keyboard.press('Tab'); focus=page.evaluate('document.activeElement.outerHTML.slice(0,250)')
     if mode=='narrow-touch':
      loc=page.locator('main').first
      if loc.count(): loc.tap(position={'x': 10, 'y': 10}, timeout=2000)
     page.goto('http://127.0.0.1:5173'+path,wait_until='networkidle',timeout=15000); page.reload(wait_until='networkidle',timeout=15000)
     results.append(dict(role=role,mode=mode,route=path,loaded=before,reloaded=page.url,body=text,width=width,tab_focus=focus,http_errors=failures))
    except Exception as e: results.append(dict(role=role,mode=mode,route=path,error=str(e)[:400],http_errors=failures))
    page.remove_listener('response',response)
   c.close()
 b.close()
(OUT/'legacy-results.json').write_text(json.dumps(results,indent=2)+'\n')
print(json.dumps(results,indent=2))
