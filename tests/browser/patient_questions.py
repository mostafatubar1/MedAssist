"""Exercise account verification and patient questions on a disposable instance."""

import os
from email import policy
from email.parser import BytesParser
from pathlib import Path
from uuid import uuid4

from playwright.sync_api import expect, sync_playwright

BASE = "http://localhost:5173"
MAILBOX = Path(os.getenv("AUTH_MAILBOX_DIR", "var/auth-mailbox"))


def register_and_verify(page):
    address = f"patient-{uuid4().hex}@example.com"
    password = uuid4().hex
    page.goto(BASE + "/signup")
    page.locator("#signup-email").fill(address)
    page.locator("#signup-password").fill(password)
    page.locator("#signup-confirm").fill(password)
    with page.expect_response(lambda response: response.url.endswith("/api/auth/signup")) as signup:
        page.get_by_role("button", name="Create account", exact=True).click()
    assert signup.value.status == 202, signup.value.status

    parser = BytesParser(policy=policy.default)
    for path in MAILBOX.glob("*.eml"):
        message = parser.parsebytes(path.read_bytes())
        if str(message["To"]) == address:
            link = next(line for line in message.get_content().splitlines() if line.startswith(BASE + "/verify-email?"))
            break
    else:
        raise AssertionError("The local outbox did not receive the verification email.")

    page.goto(link)
    expect(page.get_by_text("Email verified", exact=True)).to_be_visible()
    page.get_by_role("link", name="Return to sign in").click()
    page.locator("#login-email").fill(address)
    page.locator("#login-password").fill(password)
    with page.expect_response(lambda response: response.url.endswith("/api/auth/login")) as login:
        page.get_by_role("button", name="Sign in", exact=True).click()
    assert login.value.status == 200


def record_question(request):
    if request.method == "POST" and "/rag/questions" in request.url:
        sent.append(request.post_data_json)


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=os.getenv("CHROMIUM_EXECUTABLE"))
    context = browser.new_context(viewport={"width": 1440, "height": 900}, reduced_motion="reduce")
    page = context.new_page()
    errors = []
    sent = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("request", record_question)
    register_and_verify(page)
    page.wait_for_url("**/patient/chat")
    expect(page.locator("#patient-question")).to_be_visible()
    page.locator("#patient-question").fill("What is a polygon?")
    page.get_by_role("button", name="Send question").click()
    expect(page.get_by_role("dialog")).to_be_visible()
    page.get_by_role("button", name="Cancel", exact=True).click()
    expect(page.get_by_role("dialog")).to_be_hidden()
    assert not sent
    page.get_by_role("button", name="Attach body map").click()
    page.get_by_role("button", name="2D map").click()
    page.locator('g[data-drill="head"][tabindex="0"]').first.focus()
    page.keyboard.press("Enter")
    page.get_by_role("button", name="Forehead", exact=True).click()
    page.locator("#pain-type").select_option("Aching")
    page.locator("#pain-duration").fill("2 days")
    page.get_by_role("button", name="Increase severity").click()
    page.get_by_role("button", name="Done", exact=True).click()
    page.get_by_role("button", name="Attach to question composer").click()
    expect(page.locator("#patient-question")).to_have_value("What is a polygon?")
    page.locator(".qa-attachment summary").click()
    expect(page.get_by_text("Aching · 6/10 · 2 days", exact=True)).to_be_visible()
    page.locator(".qa-attachment summary").click()
    page.get_by_role("button", name="Send question").click()
    assert not sent
    with page.expect_response(lambda r: r.request.method == "POST" and r.url.endswith("/api/rag/questions")) as answer:
        page.get_by_role("button", name="Allow and send").click()
    assert answer.value.status == 201, answer.value.text()
    expect(page.get_by_text("A polygon is a closed shape. [1]", exact=True)).to_be_visible()
    polygon_id = answer.value.json()["question"]["id"]
    assert sent[-1]["category"] == "Symptoms"
    assert sent[-1]["external_ok"] is True
    assert sent[-1]["body_map"]["areas"][0]["severity"] == 6
    page.locator(".qa-sources summary").click()
    expect(page.get_by_role("link", name="Synthetic geometry")).to_be_visible()
    with page.expect_response(
        lambda r: r.request.method in {"POST", "PUT"} and r.url.endswith("/feedback")
    ) as feedback:
        page.get_by_role("button", name="Helpful", exact=True).click()
    assert feedback.value.status in (200, 201)
    expect(page.get_by_role("button", name="Helpful", exact=True)).to_have_attribute("aria-pressed", "true")
    page.locator("#patient-question").fill("What is the purpose of routine screening?")
    page.locator(".qa-attachment summary").click()
    page.get_by_label("Exclude from this question").check()
    page.locator(".qa-attachment summary").click()
    page.get_by_role("button", name="Send question").click()
    with page.expect_response(lambda r: r.request.method == "POST" and r.url.endswith("/api/rag/questions")) as answer:
        page.get_by_role("button", name="Allow and send").click()
    assert answer.value.status == 201
    screening_id = answer.value.json()["question"]["id"]
    assert sent[-1]["category"] == "Preventive care"
    assert "body_map" not in sent[-1]
    page.reload()
    page.get_by_role("button", name="History", exact=True).click()
    page.locator("#history-category").select_option("Preventive care")
    screening = page.locator(f'[data-history-row="{screening_id}"]')
    expect(screening.get_by_text("What is the purpose of routine screening?", exact=True)).to_be_visible()
    expect(page.locator(f'[data-history-row="{polygon_id}"]')).to_have_count(0)
    page.locator("#history-status").select_option("answered")
    expect(screening).to_have_count(0)
    page.locator("#history-status").select_option("abstained")
    screening.locator("summary").click()
    expect(
        screening.get_by_text("The local knowledge base did not contain enough relevant evidence.", exact=True)
    ).to_be_visible()
    assert not errors, errors
    print(
        "PASS signup, email verification, sign-in, patient composer, cancel/no dispatch, map/draft/attachment, category inference, consent, sources, feedback, reload and category/status history filters."
    )
    browser.close()
