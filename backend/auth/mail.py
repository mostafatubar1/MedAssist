"""Small SMTP and local-file mail delivery for account security messages."""

from __future__ import annotations

import os
import smtplib
import ssl
import tempfile
from email.message import EmailMessage
from html import escape
from pathlib import Path
from urllib.parse import quote
from uuid import uuid4


def _auth_url(token: str, purpose: str) -> str:
    origin = os.getenv("AUTH_PUBLIC_ORIGIN", "http://localhost:5173").rstrip("/")
    if purpose == "verify_email":
        return f"{origin}/verify-email?token={quote(token)}"
    if purpose == "invite":
        return f"{origin}/signup?invite={quote(token)}"
    return f"{origin}/forgot-password?token={quote(token)}"


def _message(to: str, purpose: str, token: str) -> EmailMessage:
    if purpose == "verify_email":
        subject = "Verify your MedAssist email"
        action = "Verify your email address"
        explanation = "Use this link to verify your MedAssist account. It expires in 24 hours."
    elif purpose == "invite":
        subject = "You are invited to MedAssist"
        action = "Accept your MedAssist invitation"
        explanation = "Use this link to create your invited MedAssist account. It expires in 24 hours."
    else:
        subject = "Reset your MedAssist password"
        action = "Reset your password"
        explanation = "Use this link to set a new MedAssist password. It expires in one hour."
    url = _auth_url(token, purpose)
    message = EmailMessage()
    message["To"] = to
    message["From"] = os.getenv("AUTH_SMTP_FROM", "MedAssist <no-reply@localhost>")
    message["Subject"] = subject
    message.set_content(f"{explanation}\n\n{action}: {url}\n")
    message.add_alternative(
        f"<p>{escape(explanation)}</p><p><a href=\"{escape(url, quote=True)}\">{escape(action)}</a></p>",
        subtype="html",
    )
    return message


def _write_local(message: EmailMessage) -> None:
    mailbox = Path(os.getenv("AUTH_MAILBOX_DIR", "var/auth-mailbox")).expanduser()
    mailbox.mkdir(mode=0o700, parents=True, exist_ok=True)
    name = f"{uuid4().hex}.eml"
    # A private temporary file and atomic rename avoid partial messages and
    # ensure that one-time credentials are not world-readable.
    fd, temporary = tempfile.mkstemp(prefix=".pending-", dir=mailbox)
    try:
        os.fchmod(fd, 0o600)
        with os.fdopen(fd, "wb") as stream:
            stream.write(message.as_bytes())
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, mailbox / name)
    except Exception:
        try:
            os.unlink(temporary)
        except OSError:
            pass
        raise


def send_auth_message(to: str, purpose: str, token: str) -> None:
    """Deliver a token-bearing message without logging or returning its token."""
    message = _message(to, purpose, token)
    mode = os.getenv("AUTH_EMAIL_MODE", "local").strip().lower()
    if mode == "local":
        _write_local(message)
        return
    if mode != "smtp":
        raise RuntimeError("AUTH_EMAIL_MODE must be 'local' or 'smtp'.")

    host = os.getenv("AUTH_SMTP_HOST", "").strip()
    if not host:
        raise RuntimeError("AUTH_SMTP_HOST is required when AUTH_EMAIL_MODE=smtp.")
    port = int(os.getenv("AUTH_SMTP_PORT", "587"))
    username = os.getenv("AUTH_SMTP_USERNAME", "")
    password = os.getenv("AUTH_SMTP_PASSWORD", "")
    starttls = os.getenv("AUTH_SMTP_STARTTLS", "true").strip().lower() in {"1", "true", "yes", "on"}
    context = ssl.create_default_context()
    with smtplib.SMTP(host, port, timeout=15) as client:
        client.ehlo()
        if starttls:
            client.starttls(context=context)
            client.ehlo()
        if username:
            client.login(username, password)
        client.send_message(message)
