#!/usr/bin/env python3
import base64
import datetime as dt
import hashlib
import hmac
import json
import mimetypes
import os
import secrets
import smtplib
import sqlite3
import ssl
import time
import urllib.parse
import urllib.request
from email.message import EmailMessage
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


ROOT = Path(__file__).resolve().parent
DB_PATH = ROOT / "restaurant_cost_command.db"
SESSION_COOKIE = "rcc_session"
PBKDF2_ROUNDS = 260_000


def now_ts():
  return int(time.time())


def utc_now_date():
  return dt.datetime.now(dt.timezone.utc).date().isoformat()


def connect_db():
  conn = sqlite3.connect(DB_PATH)
  conn.row_factory = sqlite3.Row
  conn.execute("PRAGMA foreign_keys = ON")
  return conn


def hash_password(password, salt=None):
  salt_bytes = salt or secrets.token_bytes(16)
  digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt_bytes, PBKDF2_ROUNDS)
  return f"pbkdf2_sha256${PBKDF2_ROUNDS}${base64.b64encode(salt_bytes).decode()}${base64.b64encode(digest).decode()}"


def verify_password(password, stored):
  try:
    algorithm, rounds, salt_b64, digest_b64 = stored.split("$", 3)
    if algorithm != "pbkdf2_sha256":
      return False
    candidate = hashlib.pbkdf2_hmac(
      "sha256",
      password.encode("utf-8"),
      base64.b64decode(salt_b64),
      int(rounds),
    )
    return hmac.compare_digest(candidate, base64.b64decode(digest_b64))
  except Exception:
    return False


def init_db():
  with connect_db() as conn:
    conn.executescript(
      """
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT NOT NULL UNIQUE,
        phone TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'Owner',
        mfa_method TEXT NOT NULL DEFAULT 'email',
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS mfa_challenges (
        id TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        code_hash TEXT NOT NULL,
        method TEXT NOT NULL,
        destination TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        consumed_at INTEGER,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS restaurants (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS purchases (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        restaurant_id INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
        date TEXT NOT NULL,
        vendor TEXT NOT NULL,
        category TEXT NOT NULL,
        source TEXT NOT NULL,
        amount REAL NOT NULL,
        tax REAL NOT NULL DEFAULT 0,
        payment_method TEXT,
        notes TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sales (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        restaurant_id INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
        period TEXT NOT NULL,
        amount REAL NOT NULL,
        labor REAL NOT NULL,
        delivery_sales REAL NOT NULL,
        delivery_fees REAL NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS cost_targets (
        restaurant_id INTEGER PRIMARY KEY REFERENCES restaurants(id) ON DELETE CASCADE,
        food REAL NOT NULL,
        beverage REAL NOT NULL,
        labor REAL NOT NULL
      );

      CREATE TABLE IF NOT EXISTS integration_connections (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        restaurant_id INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
        provider TEXT NOT NULL,
        kind TEXT NOT NULL,
        status TEXT NOT NULL,
        method TEXT NOT NULL,
        account_reference TEXT,
        contact_email TEXT,
        notes TEXT,
        last_sync_at INTEGER,
        created_at INTEGER NOT NULL,
        UNIQUE(restaurant_id, provider)
      );
      """
    )

    restaurant = conn.execute("SELECT id FROM restaurants LIMIT 1").fetchone()
    if not restaurant:
      conn.execute("INSERT INTO restaurants (name) VALUES (?)", ("Demo Bistro",))
      restaurant_id = conn.execute("SELECT id FROM restaurants LIMIT 1").fetchone()["id"]
      seed_database(conn, restaurant_id)

    user = conn.execute("SELECT id FROM users WHERE email = ?", ("owner@demobistro.com",)).fetchone()
    if not user:
      conn.execute(
        "INSERT INTO users (email, phone, password_hash, role, mfa_method, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        ("owner@demobistro.com", "(555) 214-8900", hash_password("cost1234"), "Owner", "email", now_ts()),
      )


def seed_database(conn, restaurant_id):
  purchases = [
    ("2026-05-18", "Sysco", "Food", "CSV invoice", 2410, 0, "ACH", ""),
    ("2026-05-19", "Southern Produce", "Food", "Email invoice", 870, 0, "ACH", ""),
    ("2026-05-20", "Craft Beverage Co.", "Beverage", "Manual", 1285, 0, "Card", ""),
    ("2026-05-21", "Restaurant Depot", "Food", "Receipt photo", 520, 0, "Card", ""),
    ("2026-05-22", "Local Bakery", "Food", "PDF invoice", 355, 0, "Check", ""),
  ]
  conn.executemany(
    """
    INSERT INTO purchases
      (restaurant_id, date, vendor, category, source, amount, tax, payment_method, notes, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """,
    [(restaurant_id, *row, now_ts()) for row in purchases],
  )
  conn.executemany(
    """
    INSERT INTO sales (restaurant_id, period, amount, labor, delivery_sales, delivery_fees, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    """,
    [
      (restaurant_id, "week", 18420, 6950, 4260, 1215, now_ts()),
      (restaurant_id, "month", 72900, 25800, 16940, 4730, now_ts()),
    ],
  )
  conn.execute(
    "INSERT INTO cost_targets (restaurant_id, food, beverage, labor) VALUES (?, ?, ?, ?)",
    (restaurant_id, 28, 23, 34),
  )
  for provider, kind, status, method in [
    ("Toast", "pos", "ready_for_credentials", "API"),
    ("Square", "pos", "ready_for_credentials", "OAuth/API"),
    ("Sysco", "supplier", "setup_ready", "API, EDI, CSV, email, PDF"),
    ("US Foods", "supplier", "setup_ready", "EDI, CSV, email, PDF"),
    ("Performance Food Group", "supplier", "setup_ready", "EDI, CSV, email, PDF"),
    ("KitchenHub", "delivery", "ready_for_credentials", "API"),
  ]:
    conn.execute(
      """
      INSERT INTO integration_connections
        (restaurant_id, provider, kind, status, method, notes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      """,
      (restaurant_id, provider, kind, status, method, "Credentials are stored server-side via environment variables or encrypted vault in production.", now_ts()),
    )


class MfaSender:
  def send(self, method, destination, code):
    if method == "sms":
      return self.send_sms(destination, code)
    return self.send_email(destination, code)

  def send_email(self, destination, code):
    host = os.getenv("SMTP_HOST")
    username = os.getenv("SMTP_USERNAME")
    password = os.getenv("SMTP_PASSWORD")
    sender = os.getenv("MFA_EMAIL_FROM", username or "security@costcommand.local")
    if not host or not username or not password:
      return {"sent": False, "dev_code": code, "message": "SMTP not configured; using development code."}

    msg = EmailMessage()
    msg["Subject"] = "Your Cost Command verification code"
    msg["From"] = sender
    msg["To"] = destination
    msg.set_content(f"Your verification code is {code}. It expires in 5 minutes.")
    port = int(os.getenv("SMTP_PORT", "587"))
    with smtplib.SMTP(host, port, timeout=10) as smtp:
      smtp.starttls(context=ssl.create_default_context())
      smtp.login(username, password)
      smtp.send_message(msg)
    return {"sent": True, "message": "Email code sent."}

  def send_sms(self, destination, code):
    sid = os.getenv("TWILIO_ACCOUNT_SID")
    token = os.getenv("TWILIO_AUTH_TOKEN")
    sender = os.getenv("TWILIO_FROM_NUMBER")
    if not sid or not token or not sender:
      return {"sent": False, "dev_code": code, "message": "Twilio not configured; using development code."}

    body = urllib.parse.urlencode({
      "To": destination,
      "From": sender,
      "Body": f"Your Cost Command verification code is {code}. It expires in 5 minutes.",
    }).encode("utf-8")
    request = urllib.request.Request(
      f"https://api.twilio.com/2010-04-01/Accounts/{sid}/Messages.json",
      data=body,
      method="POST",
    )
    basic = base64.b64encode(f"{sid}:{token}".encode()).decode()
    request.add_header("Authorization", f"Basic {basic}")
    request.add_header("Content-Type", "application/x-www-form-urlencoded")
    with urllib.request.urlopen(request, timeout=10) as response:
      response.read()
    return {"sent": True, "message": "SMS code sent."}


def hash_token(token):
  return hashlib.sha256(token.encode("utf-8")).hexdigest()


def read_json(handler):
  length = int(handler.headers.get("Content-Length", "0"))
  if length == 0:
    return {}
  return json.loads(handler.rfile.read(length).decode("utf-8"))


def row_to_dict(row):
  return dict(row) if row else None


class AppHandler(BaseHTTPRequestHandler):
  server_version = "CostCommand/0.1"

  def do_GET(self):
    parsed = urllib.parse.urlparse(self.path)
    if parsed.path.startswith("/api/"):
      self.route_api("GET", parsed.path, parsed.query)
    else:
      self.serve_static(parsed.path)

  def do_POST(self):
    parsed = urllib.parse.urlparse(self.path)
    if parsed.path.startswith("/api/"):
      self.route_api("POST", parsed.path, parsed.query)
    else:
      self.send_error(HTTPStatus.NOT_FOUND)

  def do_OPTIONS(self):
    self.send_response(HTTPStatus.NO_CONTENT)
    self.add_default_headers()
    self.end_headers()

  def add_default_headers(self):
    self.send_header("X-Frame-Options", "DENY")
    self.send_header("X-Content-Type-Options", "nosniff")
    self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
    self.send_header("Permissions-Policy", "camera=(), microphone=(), geolocation=()")

  def send_json(self, payload, status=HTTPStatus.OK, cookies=None):
    body = json.dumps(payload).encode("utf-8")
    self.send_response(status)
    self.add_default_headers()
    self.send_header("Content-Type", "application/json")
    self.send_header("Content-Length", str(len(body)))
    for cookie in cookies or []:
      self.send_header("Set-Cookie", cookie)
    self.end_headers()
    self.wfile.write(body)

  def serve_static(self, path):
    if path in ("", "/"):
      path = "/index.html"
    candidate = (ROOT / path.lstrip("/")).resolve()
    if not str(candidate).startswith(str(ROOT)) or not candidate.exists() or candidate.is_dir():
      self.send_error(HTTPStatus.NOT_FOUND)
      return
    content = candidate.read_bytes()
    self.send_response(HTTPStatus.OK)
    self.add_default_headers()
    self.send_header("Content-Type", mimetypes.guess_type(str(candidate))[0] or "application/octet-stream")
    self.send_header("Content-Length", str(len(content)))
    self.end_headers()
    self.wfile.write(content)

  def route_api(self, method, path, query):
    try:
      if method == "POST" and path == "/api/auth/register":
        return self.auth_register()
      if method == "POST" and path == "/api/auth/login":
        return self.auth_login()
      if method == "POST" and path == "/api/auth/verify":
        return self.auth_verify()
      if method == "POST" and path == "/api/auth/logout":
        return self.auth_logout()
      if method == "GET" and path == "/api/session":
        return self.session()
      if method == "GET" and path == "/api/dashboard":
        return self.dashboard(query)
      if method == "GET" and path == "/api/purchases":
        return self.list_purchases()
      if method == "POST" and path == "/api/purchases":
        return self.create_purchase()
      if method == "GET" and path == "/api/integrations":
        return self.list_integrations()
      if method == "POST" and path == "/api/integrations/setup":
        return self.setup_integration()
      if method == "POST" and path == "/api/integrations/sync":
        return self.sync_integration()
      self.send_json({"error": "not_found"}, HTTPStatus.NOT_FOUND)
    except sqlite3.IntegrityError:
      self.send_json({"error": "duplicate_or_invalid_record"}, HTTPStatus.CONFLICT)
    except Exception as exc:
      self.send_json({"error": "server_error", "detail": str(exc)}, HTTPStatus.INTERNAL_SERVER_ERROR)

  def current_user(self):
    cookie_header = self.headers.get("Cookie", "")
    cookies = {}
    for part in cookie_header.split(";"):
      if "=" in part:
        key, value = part.strip().split("=", 1)
        cookies[key] = value
    token = cookies.get(SESSION_COOKIE)
    if not token:
      return None
    token_hash = hash_token(token)
    with connect_db() as conn:
      row = conn.execute(
        """
        SELECT users.* FROM sessions
        JOIN users ON users.id = sessions.user_id
        WHERE sessions.token_hash = ? AND sessions.expires_at > ?
        """,
        (token_hash, now_ts()),
      ).fetchone()
      return row_to_dict(row)

  def require_user(self):
    user = self.current_user()
    if not user:
      self.send_json({"error": "unauthorized"}, HTTPStatus.UNAUTHORIZED)
      return None
    return user

  def auth_register(self):
    payload = read_json(self)
    email = payload.get("email", "").strip().lower()
    password = payload.get("password", "")
    phone = payload.get("phone", "").strip()
    role = payload.get("role", "Owner")
    method = payload.get("mfaMethod", "email")
    if not email or len(password) < 8 or not phone:
      return self.send_json({"error": "email_phone_and_8_character_password_required"}, HTTPStatus.BAD_REQUEST)
    with connect_db() as conn:
      conn.execute(
        "INSERT INTO users (email, phone, password_hash, role, mfa_method, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        (email, phone, hash_password(password), role, method, now_ts()),
      )
    self.send_json({"ok": True})

  def auth_login(self):
    payload = read_json(self)
    email = payload.get("email", "").strip().lower()
    password = payload.get("password", "")
    with connect_db() as conn:
      user = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
      if not user or not verify_password(password, user["password_hash"]):
        return self.send_json({"error": "invalid_credentials"}, HTTPStatus.UNAUTHORIZED)

      method = payload.get("mfaMethod") or user["mfa_method"]
      destination = user["phone"] if method == "sms" else user["email"]
      code = f"{secrets.randbelow(1_000_000):06d}"
      challenge_id = secrets.token_urlsafe(24)
      conn.execute(
        """
        INSERT INTO mfa_challenges
          (id, user_id, code_hash, method, destination, expires_at, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (challenge_id, user["id"], hash_token(code), method, destination, now_ts() + 300, now_ts()),
      )

    send_result = MfaSender().send(method, destination, code)
    response = {
      "challengeId": challenge_id,
      "method": method,
      "destination": destination,
      "message": send_result["message"],
    }
    if os.getenv("DEV_MFA_CODES", "1") == "1" and "dev_code" in send_result:
      response["devCode"] = send_result["dev_code"]
    self.send_json(response)

  def auth_verify(self):
    payload = read_json(self)
    challenge_id = payload.get("challengeId")
    code = payload.get("code", "")
    with connect_db() as conn:
      challenge = conn.execute(
        "SELECT * FROM mfa_challenges WHERE id = ? AND consumed_at IS NULL",
        (challenge_id,),
      ).fetchone()
      if not challenge or challenge["expires_at"] < now_ts():
        return self.send_json({"error": "expired_or_invalid_challenge"}, HTTPStatus.UNAUTHORIZED)
      if not hmac.compare_digest(hash_token(code), challenge["code_hash"]):
        return self.send_json({"error": "invalid_code"}, HTTPStatus.UNAUTHORIZED)

      conn.execute("UPDATE mfa_challenges SET consumed_at = ? WHERE id = ?", (now_ts(), challenge_id))
      token = secrets.token_urlsafe(32)
      conn.execute(
        "INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
        (hash_token(token), challenge["user_id"], now_ts() + 60 * 60 * 24 * 7, now_ts()),
      )
      user = conn.execute("SELECT id, email, phone, role, mfa_method FROM users WHERE id = ?", (challenge["user_id"],)).fetchone()

    secure = "; Secure" if os.getenv("COOKIE_SECURE", "0") == "1" or self.headers.get("X-Forwarded-Proto") == "https" else ""
    cookie = f"{SESSION_COOKIE}={token}; HttpOnly; SameSite=Lax; Path=/; Max-Age={60 * 60 * 24 * 7}{secure}"
    self.send_json({"ok": True, "user": row_to_dict(user)}, cookies=[cookie])

  def auth_logout(self):
    cookie_header = self.headers.get("Cookie", "")
    token = ""
    for part in cookie_header.split(";"):
      if part.strip().startswith(f"{SESSION_COOKIE}="):
        token = part.strip().split("=", 1)[1]
    if token:
      with connect_db() as conn:
        conn.execute("DELETE FROM sessions WHERE token_hash = ?", (hash_token(token),))
    secure = "; Secure" if os.getenv("COOKIE_SECURE", "0") == "1" or self.headers.get("X-Forwarded-Proto") == "https" else ""
    self.send_json({"ok": True}, cookies=[f"{SESSION_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0{secure}"])

  def session(self):
    user = self.current_user()
    if not user:
      return self.send_json({"user": None}, HTTPStatus.UNAUTHORIZED)
    self.send_json({"user": {k: user[k] for k in ("id", "email", "phone", "role", "mfa_method")}})

  def restaurant_id(self):
    with connect_db() as conn:
      return conn.execute("SELECT id FROM restaurants LIMIT 1").fetchone()["id"]

  def dashboard(self, query):
    if not self.require_user():
      return
    params = urllib.parse.parse_qs(query)
    period = params.get("period", ["week"])[0]
    restaurant_id = self.restaurant_id()
    with connect_db() as conn:
      sales = conn.execute(
        "SELECT * FROM sales WHERE restaurant_id = ? AND period = ? ORDER BY created_at DESC LIMIT 1",
        (restaurant_id, period),
      ).fetchone()
      rows = conn.execute("SELECT category, SUM(amount + tax) total FROM purchases WHERE restaurant_id = ? GROUP BY category", (restaurant_id,)).fetchall()
      targets = conn.execute("SELECT * FROM cost_targets WHERE restaurant_id = ?", (restaurant_id,)).fetchone()
    category_totals = {row["category"].lower(): row["total"] for row in rows}
    food = float(category_totals.get("food", 0))
    beverage = float(category_totals.get("beverage", 0))
    sales_amount = float(sales["amount"]) if sales else 0
    labor = float(sales["labor"]) if sales else 0
    self.send_json({
      "period": period,
      "sales": sales_amount,
      "labor": labor,
      "deliverySales": float(sales["delivery_sales"]) if sales else 0,
      "deliveryFees": float(sales["delivery_fees"]) if sales else 0,
      "foodPurchases": food,
      "beveragePurchases": beverage,
      "foodPct": (food / sales_amount * 100) if sales_amount else 0,
      "beveragePct": (beverage / sales_amount * 100) if sales_amount else 0,
      "laborPct": (labor / sales_amount * 100) if sales_amount else 0,
      "primePct": ((food + beverage + labor) / sales_amount * 100) if sales_amount else 0,
      "targets": row_to_dict(targets),
    })

  def list_purchases(self):
    if not self.require_user():
      return
    with connect_db() as conn:
      rows = conn.execute("SELECT * FROM purchases ORDER BY date DESC, id DESC LIMIT 100").fetchall()
    self.send_json({"purchases": [row_to_dict(row) for row in rows]})

  def create_purchase(self):
    if not self.require_user():
      return
    payload = read_json(self)
    restaurant_id = self.restaurant_id()
    amount = float(payload.get("amount") or 0) + float(payload.get("tax") or 0)
    with connect_db() as conn:
      conn.execute(
        """
        INSERT INTO purchases
          (restaurant_id, date, vendor, category, source, amount, tax, payment_method, notes, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
          restaurant_id,
          payload.get("date") or utc_now_date(),
          payload.get("vendor") or "Unknown vendor",
          payload.get("category") or "Other",
          payload.get("source") or "Manual",
          amount,
          0,
          payload.get("payment") or payload.get("payment_method"),
          payload.get("notes"),
          now_ts(),
        ),
      )
    self.send_json({"ok": True})

  def list_integrations(self):
    if not self.require_user():
      return
    with connect_db() as conn:
      rows = conn.execute("SELECT * FROM integration_connections ORDER BY kind, provider").fetchall()
    self.send_json({"integrations": [row_to_dict(row) for row in rows]})

  def setup_integration(self):
    if not self.require_user():
      return
    payload = read_json(self)
    provider = payload.get("provider") or payload.get("supplier")
    method = payload.get("method") or "Email invoice forwarding"
    status = "pending_approval" if "API" in method or "EDI" in method else "connected"
    restaurant_id = self.restaurant_id()
    with connect_db() as conn:
      conn.execute(
        """
        INSERT INTO integration_connections
          (restaurant_id, provider, kind, status, method, account_reference, contact_email, notes, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(restaurant_id, provider) DO UPDATE SET
          status = excluded.status,
          method = excluded.method,
          account_reference = excluded.account_reference,
          contact_email = excluded.contact_email,
          notes = excluded.notes
        """,
        (
          restaurant_id,
          provider,
          payload.get("kind") or "supplier",
          status,
          method,
          payload.get("account"),
          payload.get("contact"),
          payload.get("notes"),
          now_ts(),
        ),
      )
    self.send_json({"ok": True, "provider": provider, "status": status})

  def sync_integration(self):
    if not self.require_user():
      return
    payload = read_json(self)
    provider = (payload.get("provider") or "").lower()
    configured = {
      "square": bool(os.getenv("SQUARE_ACCESS_TOKEN")),
      "toast": bool(os.getenv("TOAST_ACCESS_TOKEN")),
      "kitchenhub": bool(os.getenv("KITCHENHUB_API_KEY")),
      "sysco": bool(os.getenv("SYSCO_API_KEY") or os.getenv("SYSCO_EDI_INBOX")),
      "us foods": bool(os.getenv("USFOODS_API_KEY") or os.getenv("USFOODS_EDI_INBOX")),
      "performance food group": bool(os.getenv("PFG_API_KEY") or os.getenv("PFG_EDI_INBOX")),
    }
    if not configured.get(provider, False):
      return self.send_json({
        "ok": False,
        "status": "credentials_required",
        "message": "This integration is scaffolded, but production credentials, partner approval, or EDI/email feed setup is required.",
      }, HTTPStatus.ACCEPTED)
    self.send_json({"ok": True, "status": "sync_queued"})


def main():
  init_db()
  host = os.getenv("HOST", "127.0.0.1")
  port = int(os.getenv("PORT", "4173"))
  server = ThreadingHTTPServer((host, port), AppHandler)
  print(f"Restaurant Cost Command backend running on http://{host}:{port}")
  server.serve_forever()


if __name__ == "__main__":
  main()
