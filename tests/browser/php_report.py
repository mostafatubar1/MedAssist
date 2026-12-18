import json
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[2];x=json.loads((root/'tests/parity/scenarios/actors.json').read_text());events=[];out={}
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium-browser',headless=True,args=['--no-sandbox'])
 for role in ['patient','admin']:
  c=b.new_context();a=c.new_page();a.on('response',lambda r: events.append(f'{r.status} {r.request.method} {r.url.split("?")[0]}') if '/forum' in r.url and ':18000' in r.url else None);a.goto('http://127.0.0.1:5173/login');a.locator('#login-email').fill(x['actors'][role]['email']);a.locator('#login-password').fill(x['password']);a.get_by_role('button',name='Sign in').click();a.wait_for_timeout(500);a.goto('http://127.0.0.1:5173/'+role+'/forum')
  if role=='patient':
   a.get_by_text('Synthetic geometry discussion',exact=True).first.click();a.get_by_role('button',name='Report this topic').click();a.locator('#report-reason').select_option(label='Other');a.locator('#report-details').fill('Synthetic moderation test');a.get_by_role('button',name='Send report').click();a.wait_for_timeout(500)
  else: a.wait_for_timeout(500)
  out[role]=a.locator('body').inner_text();c.close()
 out['network']=events;(Path(__file__).parent/'php-report-result.json').write_text(json.dumps(out,indent=2)+'\n');b.close()
