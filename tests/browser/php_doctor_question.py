"""Synthetic patient question: destructive to disposable fixture only."""
import json
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[2]
a=json.loads((root/'tests/parity/scenarios/actors.json').read_text())
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium-browser',headless=True,args=['--no-sandbox']); c=b.new_context(); page=c.new_page(); events=[]
 page.on('response',lambda r: events.append(f'{r.status} {r.request.method} {r.url.split("?")[0]}') if '/questions' in r.url else None)
 page.goto('http://127.0.0.1:5173/login');page.locator('#login-email').fill(a['actors']['doctor']['email']);page.locator('#login-password').fill(a['password']);page.get_by_role('button',name='Sign in').click();page.wait_for_timeout(700)
 page.goto('http://127.0.0.1:5173/doctor/questions');page.locator('#patient-question').fill('What is a polygon?');page.locator('#external-approval').check();page.get_by_role('button',name='Ask MedAssist').click();page.wait_for_timeout(2500)
 before=page.locator('body').inner_text();page.reload();page.wait_for_timeout(1000);after=page.locator('body').inner_text()
 (Path(__file__).parent/'php-doctor-question-result.json').write_text(json.dumps({'network':events,'before_reload':before,'after_reload':after},indent=2)+'\n');b.close()
