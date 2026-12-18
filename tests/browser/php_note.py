import json
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[2]; x=json.loads((root/'tests/parity/scenarios/actors.json').read_text()); out={}; events=[]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium-browser',headless=True,args=['--no-sandbox']); a=b.new_page();a.on('response',lambda r: events.append(f'{r.status} {r.request.method} {r.url.split("?")[0]}') if '/notes' in r.url else None)
 a.goto('http://127.0.0.1:5173/login');a.locator('#login-email').fill(x['actors']['doctor']['email']);a.locator('#login-password').fill(x['password']);a.get_by_role('button',name='Sign in').click();a.wait_for_timeout(500);a.goto('http://127.0.0.1:5173/doctor/chat');a.get_by_text('Patient record',exact=True).click();a.locator('textarea[name=text]').fill('Synthetic baseline note');a.get_by_role('button',name='Save note').click();a.wait_for_timeout(500);out['created']=a.locator('body').inner_text();a.reload();a.get_by_text('Patient record',exact=True).click();a.wait_for_timeout(500);out['reloaded']=a.locator('body').inner_text();out['buttons']=a.locator('button').all_text_contents();out['network']=events; (Path(__file__).parent/'php-note-result.json').write_text(json.dumps(out,indent=2)+'\n');b.close()
