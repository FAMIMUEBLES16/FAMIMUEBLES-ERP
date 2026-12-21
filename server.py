from __future__ import annotations

import json
import os
import hmac
import csv
import gzip
import hashlib
import io
import math
import msvcrt
import re
import secrets
import shutil
import sys
import subprocess
import threading
import unicodedata
import urllib.error
import urllib.request
import zipfile
from datetime import datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse, unquote, parse_qs
from report_pdf import make_pdf

ROOT = Path(__file__).resolve().parent
INSTANCE_LOCK_FILE = ROOT / "logs" / "server-instance.lock"
INSTANCE_LOCK_HANDLE = None


def acquire_instance_lock() -> bool:
    global INSTANCE_LOCK_HANDLE
    INSTANCE_LOCK_FILE.parent.mkdir(exist_ok=True)
    INSTANCE_LOCK_HANDLE = INSTANCE_LOCK_FILE.open("a+b")
    INSTANCE_LOCK_HANDLE.seek(0)
    try:
        msvcrt.locking(INSTANCE_LOCK_HANDLE.fileno(), msvcrt.LK_NBLCK, 1)
    except OSError:
        INSTANCE_LOCK_HANDLE.close()
        INSTANCE_LOCK_HANDLE = None
        return False
    INSTANCE_LOCK_HANDLE.seek(0)
    INSTANCE_LOCK_HANDLE.truncate()
    INSTANCE_LOCK_HANDLE.write(str(os.getpid()).encode("ascii"))
    INSTANCE_LOCK_HANDLE.flush()
    return True

if sys.stdout is None or sys.stderr is None:
    (ROOT / "logs").mkdir(exist_ok=True)
    headless_log = open(ROOT / "logs" / "server-headless.log", "a", encoding="utf-8", buffering=1)
    sys.stdout = headless_log
    sys.stderr = headless_log


def _load_environment_file(path: Path) -> None:
    if not path.is_file():
        return
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key:
            os.environ.setdefault(key, value)


for environment_file in (ROOT / ".env", ROOT.parent / "FAMIMUEBLES APP" / ".env"):
    _load_environment_file(environment_file)

TELEGRAM_BOT_TOKEN = os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()
TELEGRAM_BOT_USERNAME = os.environ.get("TELEGRAM_BOT_USERNAME", "").strip().lstrip("@")

try:
    import psycopg2
    import psycopg2.extras
except ImportError as error:
    raise RuntimeError("Falta psycopg2-binary. PostgreSQL es obligatorio para FAMIMUEBLES ERP.") from error

HOST = os.environ.get("FAMIMUEBLES_HOST", "127.0.0.1")
PORT = int(os.environ.get("FAMIMUEBLES_PORT", "8024"))
DB_BACKEND = "postgres"
configured_backend = os.environ.get("FAMIMUEBLES_DB_BACKEND", "postgres").strip().lower()
if configured_backend not in {"postgres", "postgresql", "pg"}:
    raise RuntimeError("SQLite ya no esta soportado. Configure FAMIMUEBLES_DB_BACKEND=postgres.")
POSTGRES_CONFIG = {
    "host": os.environ.get("POSTGRES_HOST", "localhost"),
    "port": int(os.environ.get("POSTGRES_PORT", "5432")),
    "dbname": os.environ.get("POSTGRES_DBNAME", "Famimuebles"),
    "user": os.environ.get("POSTGRES_USER", "postgres"),
    "password": os.environ.get("POSTGRES_PASSWORD", ""),
}
ALLOWED_ORIGINS = {
    origin.strip().rstrip("/")
    for origin in os.environ.get(
        "FAMIMUEBLES_ALLOWED_ORIGINS",
        "https://famimuebles16.github.io,http://127.0.0.1:8024,http://localhost:8024",
    ).split(",")
    if origin.strip()
}
DOMAIN_COLLECTIONS = {
    "customers", "suppliers", "purchases", "credits", "apartados", "expenses", "notifications", "users",
    "accountsPayable", "supplierPayments", "customerAccounts", "suppliers", "accounts-payable", "supplier-payments", "customer-accounts",
    "returns", "supplier-returns", "supplierReturns", "stock-counts", "stockCounts", "reservations", "warranties",
    "damaged-stock", "damagedStock", "cash-sessions", "cashSessions", "cash-movements", "cashMovements", "bank-accounts", "bankAccounts",
    "quotes", "orders", "deliveries", "transfers", "credit-notes", "creditNotes", "company-settings", "companySettings", "talonarios", "talonarioJustifications",
    "workSchedules", "staffAbsences", "entries", "exits", "sistecredito", "auditLog", "inventoryMovements", "installments",
    "payments", "movementEdits", "paymentMethods", "sistecreditoAdjustments", "sistecreditoSaleAmounts",
}
BOOTSTRAP_REMOTE_COLLECTIONS = frozenset({
    "customers", "suppliers", "purchases", "credits", "expenses", "accountsPayable",
    "supplierPayments", "customerAccounts", "returns", "supplierReturns", "stockCounts",
    "reservations", "warranties", "damagedStock", "cashSessions", "cashMovements",
    "bankAccounts", "quotes", "orders", "deliveries", "creditNotes", "transfers",
    "talonarios", "talonarioJustifications", "workSchedules", "staffAbsences",
})
DEFAULT_TENANT = "tenant-default"
PUBLISHABLE_FILES = ("index.html", "css/", "js/", "service-worker.js", "server.py", "report_pdf.py", "tunnel-url.json")


def publish_public_version() -> dict:
    git_executable = shutil.which("git") or r"C:\Program Files\Git\cmd\git.exe"
    if not Path(git_executable).exists() and not shutil.which(git_executable):
        raise RuntimeError("No se encontro Git en el entorno del servidor local.")

    def run_git(*arguments: str) -> str:
        result = subprocess.run([git_executable, *arguments], cwd=ROOT, capture_output=True, text=True, encoding="utf-8", timeout=90, check=False)
        if result.returncode:
            raise RuntimeError((result.stderr or result.stdout or "Fallo de Git").strip()[-500:])
        return result.stdout.strip()

    status = run_git("status", "--porcelain", "--", *PUBLISHABLE_FILES)
    if not status:
        return {"ok": True, "published": False, "message": "No hay cambios funcionales pendientes."}
    run_git("add", "--", *PUBLISHABLE_FILES)
    changed = run_git("diff", "--cached", "--name-only")
    if not changed:
        return {"ok": True, "published": False, "message": "No hay archivos funcionales para publicar."}
    run_git("commit", "-m", f"Publicar actualizacion local {datetime.now().strftime('%Y-%m-%d %H:%M')}")
    run_git("push", "origin", "main")
    return {"ok": True, "published": True, "commit": run_git("rev-parse", "--short", "HEAD"), "files": changed.splitlines(), "message": "Actualizacion publicada correctamente."}
SCHEMA_LOCK = threading.Lock()
SCHEMA_READY = False


def _json_default(value):
    if isinstance(value, Decimal):
        return float(value)
    if hasattr(value, "isoformat"):
        return value.isoformat()
    raise TypeError(f"Tipo no serializable: {type(value).__name__}")


def _json_response_body(payload: dict, accept_encoding: str) -> tuple[bytes, bool]:
    body = json.dumps(payload, ensure_ascii=False, default=_json_default).encode("utf-8")
    accepts_gzip = False
    for item in accept_encoding.split(","):
        coding, *parameters = item.split(";")
        if coding.strip().lower() != "gzip":
            continue
        quality = next(
            (
                parameter.strip()[2:]
                for parameter in parameters
                if parameter.strip().lower().startswith("q=")
            ),
            "1",
        )
        try:
            accepts_gzip = float(quality) > 0
        except ValueError:
            accepts_gzip = False
        if accepts_gzip:
            break
    if accepts_gzip and len(body) >= 1024:
        return gzip.compress(body, compresslevel=1, mtime=0), True
    return body, False


def product_category(name: str) -> str:
    value = str(name or "").upper()
    categories = (
        ("COLCHONES", ("COLCHON", "COLCHONES")),
        ("CAMAS", ("CAMA", "BASE CAMA", "CAMAROTE")),
        ("SOFAS", ("SOFA", "SALA", "POLTRONA", "BUTACA")),
        ("COMEDORES", ("COMEDOR", "MESA COMEDOR", "SILLAS COMEDOR")),
        ("MUEBLES", ("MUEBLE", "ALACENA", "ARMARIO", "ROPERO", "BIBLIOTECA", "VITRINA", "MESA", "BAUL", "ZAPATERO", "CABECERO", "CUNA")),
        ("ELECTRODOMESTICOS", ("TV ", "TELEVISOR", "NEVERA", "LAVADORA", "LICUADORA", "VENTILADOR")),
        ("OFICINA", ("ESCRITORIO", "SILLA OFICINA", "COMPUTO", "ARCHIVADOR")),
        ("HOGAR", ("COCINA", "VAJILLA", "CORTINA", "ESPEJO", "RELOJ")),
    )
    for category, terms in categories:
        if any(term in value for term in terms):
            return category
    return "OTROS"


def _postgres_enabled() -> bool:
    return True


def _postgres_connection():
    if not POSTGRES_CONFIG["password"]:
        raise RuntimeError("POSTGRES_PASSWORD no esta configurada para el ERP.")
    return psycopg2.connect(**POSTGRES_CONFIG)


def _postgres_sql(sql: str) -> str:
    """Adapta placeholders heredados al controlador PostgreSQL."""
    insert_ignore = "INSERT OR IGNORE" in sql
    sql = sql.replace("INSERT OR IGNORE", "INSERT")
    sql = sql.replace("datetime(auth_tokens.expires_at)", "auth_tokens.expires_at")
    sql = sql.replace("datetime('now', '+12 hours')", "CURRENT_TIMESTAMP + INTERVAL '12 hours'")
    sql = sql.replace("datetime('now', '+30 days')", "CURRENT_TIMESTAMP + INTERVAL '30 days'")
    sql = sql.replace("datetime('now')", "CURRENT_TIMESTAMP")
    output = []
    index = 0
    while index < len(sql):
        if sql[index] == "?":
            output.append("%s")
        else:
            output.append(sql[index])
        index += 1
    converted = "".join(output)
    if insert_ignore and "ON CONFLICT" not in converted:
        converted = converted.rstrip().rstrip(";") + " ON CONFLICT DO NOTHING"
    return converted


class _PostgresCursor:
    def __init__(self, cursor):
        self._cursor = cursor

    def execute(self, sql: str, params=()):
        self._cursor.execute(_postgres_sql(sql), params)
        return self

    def executemany(self, sql: str, params_list):
        self._cursor.executemany(_postgres_sql(sql), params_list)
        return self

    def fetchone(self):
        return self._cursor.fetchone()

    def fetchall(self):
        return self._cursor.fetchall()

    def __iter__(self):
        return iter(self._cursor)

    @property
    def rowcount(self):
        return self._cursor.rowcount

    @property
    def description(self):
        return self._cursor.description

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        self._cursor.close()
        return False

    def close(self):
        self._cursor.close()


class _PostgresConnection:
    def __init__(self):
        self._connection = _postgres_connection()

    def execute(self, sql: str, params=()):
        cursor = self.cursor()
        cursor.execute(sql, params)
        return cursor

    def cursor(self):
        return _PostgresCursor(self._connection.cursor(cursor_factory=psycopg2.extras.DictCursor))

    def commit(self):
        self._connection.commit()

    def rollback(self):
        self._connection.rollback()

    def close(self):
        self._connection.close()

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        if exc_type:
            self.rollback()
        else:
            self.commit()
        self.close()
        return False


def _open_database():
    return _PostgresConnection()


def connection():
    global SCHEMA_READY
    if SCHEMA_READY:
        return _open_database()
    with SCHEMA_LOCK:
        if SCHEMA_READY:
            return _open_database()
        database = _initialize_schema()
        SCHEMA_READY = True
        return database


def _initialize_schema() -> sqlite3.Connection:
    return _initialize_postgres_schema()
    database = _open_database()
    database.execute(
        "CREATE TABLE IF NOT EXISTS app_state (id INTEGER PRIMARY KEY CHECK (id = 1), state_json TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)"
    )
    database.execute(
        "CREATE TABLE IF NOT EXISTS domain_records (collection TEXT NOT NULL, id TEXT NOT NULL, data_json TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (collection, id))"
    )
    database.execute(
        "CREATE TABLE IF NOT EXISTS domain_sequences (tenant_id TEXT NOT NULL, sequence_name TEXT NOT NULL, last_value INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (tenant_id, sequence_name))"
    )
    database.execute(
        "CREATE TABLE IF NOT EXISTS auth_users (id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, role TEXT NOT NULL, store_id TEXT, active INTEGER NOT NULL DEFAULT 1, tenant_id TEXT NOT NULL DEFAULT 'tenant-default', email TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', telegram_id TEXT, display_name TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)"
    )
    user_columns = {row[1] for row in database.execute("PRAGMA table_info(auth_users)")}
    if "tenant_id" not in user_columns:
        database.execute("ALTER TABLE auth_users ADD COLUMN tenant_id TEXT NOT NULL DEFAULT 'tenant-default'")
    if "email" not in user_columns:
        database.execute("ALTER TABLE auth_users ADD COLUMN email TEXT NOT NULL DEFAULT ''")
    if "phone" not in user_columns:
        database.execute("ALTER TABLE auth_users ADD COLUMN phone TEXT NOT NULL DEFAULT ''")
    if "telegram_id" not in user_columns:
        database.execute("ALTER TABLE auth_users ADD COLUMN telegram_id TEXT")
    if "display_name" not in user_columns:
        database.execute("ALTER TABLE auth_users ADD COLUMN display_name TEXT NOT NULL DEFAULT ''")
    database.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_auth_users_telegram_id ON auth_users(telegram_id) WHERE telegram_id IS NOT NULL AND telegram_id <> ''")
    database.execute(
        "CREATE TABLE IF NOT EXISTS auth_tokens (token TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at TEXT NOT NULL)"
    )
    database.execute(
        "CREATE TABLE IF NOT EXISTS user_permissions (tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, resource TEXT NOT NULL, action TEXT NOT NULL, allowed INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (tenant_id, user_id, resource, action))"
    )
    database.execute(
        "CREATE TABLE IF NOT EXISTS audit_events (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT, action TEXT NOT NULL, collection TEXT, record_id TEXT, data_json TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)"
    )
    database.execute(
        "CREATE TABLE IF NOT EXISTS tenants (id TEXT PRIMARY KEY, name TEXT NOT NULL, slug TEXT UNIQUE NOT NULL, plan TEXT NOT NULL DEFAULT 'starter', active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)"
    )
    database.execute(
        "CREATE TABLE IF NOT EXISTS tenant_states (tenant_id TEXT PRIMARY KEY, state_json TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)"
    )
    database.executescript("""
        CREATE TABLE IF NOT EXISTS stores (
            id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, code TEXT NOT NULL,
            name TEXT NOT NULL, address TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '',
            active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
            UNIQUE (tenant_id, code)
        );
        CREATE TABLE IF NOT EXISTS products (
            id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, code TEXT NOT NULL,
            name TEXT NOT NULL, reference TEXT NOT NULL DEFAULT '', barcode TEXT NOT NULL DEFAULT '',
            category TEXT NOT NULL DEFAULT '', cost REAL NOT NULL DEFAULT 0,
            sale_price REAL NOT NULL DEFAULT 0, minimum_price REAL NOT NULL DEFAULT 0, tax_rate REAL NOT NULL DEFAULT 0,
            active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
            UNIQUE (tenant_id, code)
        );
        CREATE TABLE IF NOT EXISTS inventory (
            tenant_id TEXT NOT NULL, product_id TEXT NOT NULL, store_id TEXT NOT NULL,
            quantity REAL NOT NULL DEFAULT 0, reserved_quantity REAL NOT NULL DEFAULT 0,
            minimum_quantity REAL NOT NULL DEFAULT 0, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (tenant_id, product_id, store_id),
            FOREIGN KEY (product_id) REFERENCES products(id), FOREIGN KEY (store_id) REFERENCES stores(id)
        );
        CREATE TABLE IF NOT EXISTS inventory_movements (
            id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, product_id TEXT NOT NULL,
            store_id TEXT NOT NULL, movement_type TEXT NOT NULL, quantity REAL NOT NULL,
            reference_id TEXT, note TEXT NOT NULL DEFAULT '', user_id TEXT,
            created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS sales (
            id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, store_id TEXT NOT NULL,
            customer_id TEXT, total REAL NOT NULL DEFAULT 0, payment_method TEXT NOT NULL DEFAULT '',
            status TEXT NOT NULL DEFAULT 'COMPLETED', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS sale_items (
            sale_id TEXT NOT NULL, product_id TEXT NOT NULL, quantity REAL NOT NULL,
            unit_price REAL NOT NULL, tax_rate REAL NOT NULL DEFAULT 0,
            PRIMARY KEY (sale_id, product_id)
        );
        CREATE INDEX IF NOT EXISTS idx_inventory_tenant_store ON inventory(tenant_id, store_id);
        CREATE INDEX IF NOT EXISTS idx_movements_tenant_date ON inventory_movements(tenant_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_sales_tenant_date ON sales(tenant_id, created_at);
    """)
    product_columns = {row[1] for row in database.execute("PRAGMA table_info(products)")}
    if "minimum_price" not in product_columns:
        database.execute("ALTER TABLE products ADD COLUMN minimum_price REAL NOT NULL DEFAULT 0")
    sales_columns = {row[1] for row in database.execute("PRAGMA table_info(sales)")}
    if "invoice_number" not in sales_columns:
        database.execute("ALTER TABLE sales ADD COLUMN invoice_number TEXT NOT NULL DEFAULT ''")
    sales_columns = {row[1] for row in database.execute("PRAGMA table_info(sales)")}
    if "invoice_number" not in sales_columns:
        database.execute("ALTER TABLE sales ADD COLUMN invoice_number TEXT NOT NULL DEFAULT ''")
    columns = {row[1] for row in database.execute("PRAGMA table_info(domain_records)")}
    if "tenant_id" not in columns:
        database.execute("ALTER TABLE domain_records ADD COLUMN tenant_id TEXT NOT NULL DEFAULT 'tenant-default'")
    primary_key = [row[1] for row in database.execute("PRAGMA table_info(domain_records)") if row[5]]
    if primary_key != ["tenant_id", "collection", "id"]:
        database.execute("ALTER TABLE domain_records RENAME TO domain_records_legacy")
        database.execute("CREATE TABLE domain_records (tenant_id TEXT NOT NULL, collection TEXT NOT NULL, id TEXT NOT NULL, data_json TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (tenant_id, collection, id))")
        database.execute("INSERT INTO domain_records (tenant_id, collection, id, data_json, created_at, updated_at) SELECT tenant_id, collection, id, data_json, created_at, updated_at FROM domain_records_legacy")
        database.execute("DROP TABLE domain_records_legacy")
    database.execute("INSERT OR IGNORE INTO tenants (id, name, slug) VALUES (?, ?, ?)", (DEFAULT_TENANT, "FAMIMUEBLES", "famimuebles"))
    return database


def _initialize_postgres_schema() -> _PostgresConnection:
    database = _PostgresConnection()
    statements = [
        "CREATE TABLE IF NOT EXISTS app_state (id INTEGER PRIMARY KEY, state_json TEXT NOT NULL, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)",
        "CREATE TABLE IF NOT EXISTS domain_records (tenant_id TEXT NOT NULL, collection TEXT NOT NULL, id TEXT NOT NULL, data_json TEXT NOT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (tenant_id, collection, id))",
        "CREATE TABLE IF NOT EXISTS domain_sequences (tenant_id TEXT NOT NULL, sequence_name TEXT NOT NULL, last_value INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (tenant_id, sequence_name))",
        "CREATE TABLE IF NOT EXISTS auth_users (id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, role TEXT NOT NULL, store_id TEXT, active INTEGER NOT NULL DEFAULT 1, tenant_id TEXT NOT NULL DEFAULT 'tenant-default', email TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', telegram_id TEXT, display_name TEXT NOT NULL DEFAULT '', created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)",
        "ALTER TABLE auth_users ADD COLUMN IF NOT EXISTS telegram_id TEXT",
        "ALTER TABLE auth_users ADD COLUMN IF NOT EXISTS display_name TEXT NOT NULL DEFAULT ''",
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_auth_users_telegram_id ON auth_users(telegram_id) WHERE telegram_id IS NOT NULL AND telegram_id <> ''",
        "CREATE TABLE IF NOT EXISTS auth_tokens (token TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at TIMESTAMP NOT NULL)",
        "CREATE TABLE IF NOT EXISTS user_permissions (tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, resource TEXT NOT NULL, action TEXT NOT NULL, allowed INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (tenant_id, user_id, resource, action))",
        "CREATE TABLE IF NOT EXISTS audit_events (id BIGSERIAL PRIMARY KEY, user_id TEXT, action TEXT NOT NULL, collection TEXT, record_id TEXT, data_json TEXT NOT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)",
        "ALTER TABLE audit_events ADD COLUMN IF NOT EXISTS previous_hash TEXT",
        "ALTER TABLE audit_events ADD COLUMN IF NOT EXISTS event_hash TEXT",
        "CREATE TABLE IF NOT EXISTS idempotency_keys (tenant_id TEXT NOT NULL, request_key TEXT NOT NULL, request_hash TEXT NOT NULL, response_status INTEGER, response_json TEXT, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (tenant_id, request_key))",
        "ALTER TABLE domain_records ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1",
        "CREATE TABLE IF NOT EXISTS tenants (id TEXT PRIMARY KEY, name TEXT NOT NULL, slug TEXT UNIQUE NOT NULL, plan TEXT NOT NULL DEFAULT 'starter', active INTEGER NOT NULL DEFAULT 1, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)",
        "CREATE TABLE IF NOT EXISTS tenant_states (tenant_id TEXT PRIMARY KEY, state_json TEXT NOT NULL, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)",
        "CREATE TABLE IF NOT EXISTS stores (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL, address TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE (tenant_id, code))",
        "CREATE TABLE IF NOT EXISTS products (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL, reference TEXT NOT NULL DEFAULT '', barcode TEXT NOT NULL DEFAULT '', category TEXT NOT NULL DEFAULT '', cost DOUBLE PRECISION NOT NULL DEFAULT 0, sale_price DOUBLE PRECISION NOT NULL DEFAULT 0, minimum_price DOUBLE PRECISION NOT NULL DEFAULT 0, tax_rate DOUBLE PRECISION NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE (tenant_id, code))",
        "ALTER TABLE products ADD COLUMN IF NOT EXISTS minimum_price DOUBLE PRECISION NOT NULL DEFAULT 0",
        "CREATE TABLE IF NOT EXISTS inventory (tenant_id TEXT NOT NULL, product_id TEXT NOT NULL, store_id TEXT NOT NULL, quantity DOUBLE PRECISION NOT NULL DEFAULT 0, reserved_quantity DOUBLE PRECISION NOT NULL DEFAULT 0, minimum_quantity DOUBLE PRECISION NOT NULL DEFAULT 0, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (tenant_id, product_id, store_id))",
        "CREATE TABLE IF NOT EXISTS inventory_movements (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, product_id TEXT NOT NULL, store_id TEXT NOT NULL, movement_type TEXT NOT NULL, quantity DOUBLE PRECISION NOT NULL, reference_id TEXT, note TEXT NOT NULL DEFAULT '', user_id TEXT, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)",
        "CREATE TABLE IF NOT EXISTS garantia_historial (id BIGSERIAL PRIMARY KEY, garantia_id INTEGER NOT NULL, fecha TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, tipo TEXT NOT NULL, estado TEXT, local TEXT, local_destino TEXT, codigo TEXT, descripcion TEXT, cantidad INTEGER NOT NULL DEFAULT 0, usuario TEXT, observacion TEXT, movimiento_id INTEGER)",
        "CREATE TABLE IF NOT EXISTS inventario_garantias (id BIGSERIAL PRIMARY KEY, local TEXT NOT NULL, codigo TEXT NOT NULL, descripcion TEXT, cantidad INTEGER NOT NULL DEFAULT 0, actualizado TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE (local, codigo))",
        "INSERT INTO garantia_historial (garantia_id, fecha, tipo, estado, local, codigo, descripcion, cantidad, usuario, observacion) SELECT g.id, COALESCE(g.fecha, CURRENT_TIMESTAMP), 'SALIDA_GARANTIA', g.estado, g.local_origen, g.codigo, g.descripcion, g.cantidad, g.vendedor, 'Historial inicial reconstruido' FROM garantias g WHERE NOT EXISTS (SELECT 1 FROM garantia_historial h WHERE h.garantia_id = g.id AND h.tipo = 'SALIDA_GARANTIA')",
        "INSERT INTO garantia_historial (garantia_id, fecha, tipo, estado, local, codigo, descripcion, cantidad, usuario, observacion) SELECT g.id, COALESCE(g.fecha_recibido, CURRENT_TIMESTAMP), 'RECIBIDO', g.estado, g.local_recibido, COALESCE(g.codigo_recibido, g.codigo), COALESCE(g.descripcion_recibido, g.descripcion), COALESCE(g.cantidad_recibida, g.cantidad, 0), g.vendedor_recibido, 'Recepcion historica reconstruida' FROM garantias g WHERE UPPER(COALESCE(g.estado, '')) = 'RECIBIDO' AND NOT EXISTS (SELECT 1 FROM garantia_historial h WHERE h.garantia_id = g.id AND h.tipo = 'RECIBIDO')",
        "CREATE TABLE IF NOT EXISTS sales (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, store_id TEXT NOT NULL, customer_id TEXT, invoice_number TEXT NOT NULL DEFAULT '', total DOUBLE PRECISION NOT NULL DEFAULT 0, payment_method TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'COMPLETED', created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)",
        "CREATE TABLE IF NOT EXISTS sale_items (sale_id TEXT NOT NULL, product_id TEXT NOT NULL, quantity DOUBLE PRECISION NOT NULL, unit_price DOUBLE PRECISION NOT NULL, tax_rate DOUBLE PRECISION NOT NULL DEFAULT 0, PRIMARY KEY (sale_id, product_id))",
    ]
    for statement in statements:
        database.execute(statement)
    talonario_rows = database.execute(
        "SELECT tenant_id, id, data_json FROM domain_records WHERE collection = 'talonarios'",
    ).fetchall()
    active_assignments = set()
    sent_source_ids = []
    for row in talonario_rows:
        tenant = str(row["tenant_id"] if isinstance(row, dict) else row[0])
        identifier = str(row["id"] if isinstance(row, dict) else row[1])
        data_json = row["data_json"] if isinstance(row, dict) else row[2]
        try:
            item = json.loads(data_json or "{}")
            talonario_key = (
                tenant,
                str(item.get("type") or "REMISION").upper(),
                int(item.get("startNumber")),
                int(item.get("endNumber")),
            )
        except (AttributeError, TypeError, ValueError, json.JSONDecodeError):
            continue
        status = str(item.get("status") or "").upper()
        if status == "EN_USO":
            active_assignments.add(talonario_key)
        elif status == "ENVIADO":
            sent_source_ids.append((tenant, identifier, talonario_key))
    for tenant, identifier, talonario_key in sent_source_ids:
        if talonario_key in active_assignments:
            database.execute(
                "DELETE FROM domain_records WHERE tenant_id = ? AND collection = 'talonarios' AND id = ?",
                (tenant, identifier),
            )
    if database.execute("SELECT to_regclass('public.gasolina')").fetchone()[0]:
        database.execute("ALTER TABLE gasolina ADD COLUMN IF NOT EXISTS local TEXT NOT NULL DEFAULT ''")
        database.execute("ALTER TABLE gasolina ADD COLUMN IF NOT EXISTS factura TEXT NOT NULL DEFAULT ''")
        database.execute("ALTER TABLE gasolina ADD COLUMN IF NOT EXISTS kilometraje INTEGER NOT NULL DEFAULT 0")
        database.execute("ALTER TABLE gasolina ADD COLUMN IF NOT EXISTS estacion TEXT NOT NULL DEFAULT ''")
    if database.execute("SELECT to_regclass('public.empleados')").fetchone()[0]:
        database.execute("""
        INSERT INTO auth_users (id, username, password_hash, role, store_id, active, tenant_id, display_name, telegram_id)
        SELECT 'telegram-' || BTRIM(e.id_telegram), 'telegram_' || BTRIM(e.id_telegram), '!telegram-only:' || BTRIM(e.id_telegram),
               UPPER(COALESCE(NULLIF(BTRIM(e.rol), ''), 'VENDEDOR')), NULLIF(BTRIM(COALESCE(e.local_asignado, '')), ''),
               CASE WHEN UPPER(COALESCE(e.activo, 'SI')) <> 'NO' THEN 1 ELSE 0 END, 'tenant-default', BTRIM(e.nombre), BTRIM(e.id_telegram)
        FROM empleados e
        WHERE NULLIF(BTRIM(e.id_telegram), '') IS NOT NULL
        ON CONFLICT (telegram_id) WHERE telegram_id IS NOT NULL AND telegram_id <> '' DO UPDATE SET
            display_name = EXCLUDED.display_name,
            role = EXCLUDED.role,
            store_id = EXCLUDED.store_id,
            active = EXCLUDED.active
        """)
    if database.execute("SELECT to_regclass('public.administradores')").fetchone()[0]:
        database.execute("""
        INSERT INTO auth_users (id, username, password_hash, role, active, tenant_id, display_name, telegram_id)
         SELECT 'telegram-admin-' || a.telegram_id::text, 'telegram_' || a.telegram_id::text, '!telegram-only:' || a.telegram_id::text,
             'ADMINISTRADOR', CASE WHEN a.activo THEN 1 ELSE 0 END, 'tenant-default', BTRIM(a.nombre), a.telegram_id::text
        FROM administradores a
         WHERE a.telegram_id IS NOT NULL
        ON CONFLICT (telegram_id) WHERE telegram_id IS NOT NULL AND telegram_id <> '' DO UPDATE SET
            display_name = EXCLUDED.display_name,
            role = 'ADMINISTRADOR',
            active = EXCLUDED.active
        """)
    database.execute("ALTER TABLE locales ADD COLUMN IF NOT EXISTS direccion TEXT NOT NULL DEFAULT ''")
    database.execute("ALTER TABLE locales ADD COLUMN IF NOT EXISTS telefono TEXT NOT NULL DEFAULT ''")
    database.execute("ALTER TABLE productos ADD COLUMN IF NOT EXISTS precio_venta BIGINT NOT NULL DEFAULT 0")
    database.execute("ALTER TABLE productos ADD COLUMN IF NOT EXISTS precio_minimo BIGINT NOT NULL DEFAULT 0")
    database.execute("CREATE TABLE IF NOT EXISTS clientes (id BIGSERIAL PRIMARY KEY, tenant_id TEXT NOT NULL DEFAULT 'tenant-default', external_id TEXT, nombre TEXT NOT NULL, documento TEXT DEFAULT '', telefono TEXT NOT NULL DEFAULT '', direccion TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', estado TEXT NOT NULL DEFAULT 'Activo', created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)")
    database.execute("ALTER TABLE clientes ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'tenant-default'")
    database.execute("ALTER TABLE clientes ADD COLUMN IF NOT EXISTS external_id TEXT")
    database.execute("ALTER TABLE clientes ADD COLUMN IF NOT EXISTS email TEXT NOT NULL DEFAULT ''")
    database.execute("ALTER TABLE clientes ADD COLUMN IF NOT EXISTS estado TEXT NOT NULL DEFAULT 'Activo'")
    database.execute("ALTER TABLE clientes ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP")
    database.execute("ALTER TABLE clientes ALTER COLUMN documento DROP NOT NULL")
    database.execute("UPDATE clientes SET documento = NULL WHERE BTRIM(COALESCE(documento, '')) = ''")
    database.execute("CREATE INDEX IF NOT EXISTS idx_clientes_tenant_documento ON clientes(tenant_id, documento)")
    database.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_clientes_tenant_external ON clientes(tenant_id, external_id)")
    database.execute("""
        CREATE OR REPLACE FUNCTION protect_audit_events() RETURNS trigger AS $$
        BEGIN
            IF TG_OP IN ('UPDATE', 'DELETE') THEN
                RAISE EXCEPTION 'audit_events es inmutable';
            END IF;
            IF NEW.event_hash IS NULL THEN
                SELECT event_hash INTO NEW.previous_hash FROM audit_events ORDER BY id DESC LIMIT 1;
                NEW.event_hash := md5(concat_ws('|', COALESCE(NEW.previous_hash, ''), NEW.user_id, NEW.action, NEW.collection, NEW.record_id, NEW.data_json, NEW.created_at::text));
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;
    """)
    database.execute("DROP TRIGGER IF EXISTS audit_events_immutable ON audit_events")
    database.execute("""
        CREATE TRIGGER audit_events_immutable
        BEFORE INSERT OR UPDATE OR DELETE ON audit_events
        FOR EACH ROW EXECUTE FUNCTION protect_audit_events()
    """)
    database.execute("INSERT INTO tenants (id, name, slug) VALUES (%s, %s, %s) ON CONFLICT (id) DO NOTHING", (DEFAULT_TENANT, "FAMIMUEBLES", "famimuebles"))
    database.commit()
    return database


def password_hash(password: str, salt: str | None = None) -> str:
    salt = salt or secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), 120_000).hex()
    return f"{salt}${digest}"


def password_matches(password: str, stored: str) -> bool:
    try:
        salt, digest = stored.split("$", 1)
    except ValueError:
        return False
    candidate = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), 120_000).hex()
    return secrets.compare_digest(candidate, digest)


def _ensure_auth_user_columns(database) -> None:
    try:
        column_rows = database.execute("SELECT column_name FROM information_schema.columns WHERE table_name = 'auth_users' ORDER BY ordinal_position").fetchall()
        columns = {row[0] for row in column_rows}
    except Exception:
        try:
            column_rows = database.execute("PRAGMA table_info(auth_users)").fetchall()
            columns = {row[1] for row in column_rows}
        except Exception:
            return
    for column_name, definition in (
        ("email", "TEXT NOT NULL DEFAULT ''"),
        ("phone", "TEXT NOT NULL DEFAULT ''"),
        ("telegram_id", "TEXT"),
        ("display_name", "TEXT NOT NULL DEFAULT ''"),
    ):
        if column_name not in columns:
            database.execute(f"ALTER TABLE auth_users ADD COLUMN IF NOT EXISTS {column_name} {definition}")
    database.execute("UPDATE auth_users SET display_name = COALESCE(NULLIF(TRIM(username), ''), 'Usuario') WHERE display_name IS NULL OR display_name = ''")


def _auth_user_value(user, key: str, default: str = "") -> str:
    if user is None:
        return default
    if isinstance(user, dict):
        value = user.get(key)
        return default if value is None else str(value)
    try:
        value = user[key]
        return default if value is None else str(value)
    except (KeyError, TypeError):
        return default


def verify_telegram_login(payload: dict) -> bool:
    """Verifica la firma oficial del Telegram Login Widget y su vigencia."""
    received_hash = str(payload.get("hash", "")).strip().lower()
    auth_date = str(payload.get("auth_date", "")).strip()
    if not TELEGRAM_BOT_TOKEN or not received_hash or not auth_date:
        return False
    try:
        if int(datetime.now().timestamp()) - int(auth_date) > 300:
            return False
    except (TypeError, ValueError):
        return False
    data_check_string = "\n".join(
        f"{key}={payload[key]}"
        for key in sorted(payload)
        if key != "hash" and payload[key] is not None
    ).encode("utf-8")
    secret_key = hashlib.sha256(TELEGRAM_BOT_TOKEN.encode("utf-8")).digest()
    expected_hash = hmac.new(secret_key, data_check_string, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected_hash, received_hash)


def request_json(handler: "AppHandler") -> dict:
    length = int(handler.headers.get("Content-Length", "0"))
    payload = json.loads(handler.rfile.read(length).decode("utf-8"))
    if not isinstance(payload, dict):
        raise ValueError("El cuerpo debe ser un objeto JSON")
    return payload


def idempotency_request_key(handler: "AppHandler", payload: dict) -> str:
    return str(
        handler.headers.get("Idempotency-Key")
        or payload.get("idempotencyKey")
        or payload.get("requestId")
        or payload.get("id")
        or ""
    ).strip()


def canonical_request_hash(payload: dict) -> str:
    normalized = {key: value for key, value in payload.items() if key not in {"idempotencyKey", "requestId"}}
    return hashlib.sha256(json.dumps(normalized, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()


def claim_idempotency(database: _PostgresConnection, handler: "AppHandler", payload: dict, path: str) -> tuple[str, dict | None]:
    """Claims a request key inside the same transaction as the business write."""
    request_key = idempotency_request_key(handler, payload)
    if not request_key:
        return "", None
    tenant = tenant_id(handler, payload)
    request_hash = canonical_request_hash(payload)
    database.execute(
        "INSERT INTO idempotency_keys (tenant_id, request_key, request_hash) VALUES (?, ?, ?) ON CONFLICT(tenant_id, request_key) DO NOTHING",
        (tenant, f"{path}:{request_key}", request_hash),
    )
    row = database.execute(
        "SELECT request_hash, response_status, response_json FROM idempotency_keys WHERE tenant_id = ? AND request_key = ? FOR UPDATE",
        (tenant, f"{path}:{request_key}"),
    ).fetchone()
    if row and row[0] != request_hash:
        raise ValueError("La clave de idempotencia ya fue usada con otro contenido")
    if row and row[2]:
        return request_key, json.loads(row[2])
    return request_key, None


def complete_idempotency(database: _PostgresConnection, handler: "AppHandler", payload: dict, path: str, status: int, response: dict) -> None:
    request_key = idempotency_request_key(handler, payload)
    if not request_key:
        return
    database.execute(
        "UPDATE idempotency_keys SET response_status = ?, response_json = ? WHERE tenant_id = ? AND request_key = ?",
        (status, json.dumps(response, ensure_ascii=False, separators=(",", ":")), tenant_id(handler, payload), f"{path}:{request_key}"),
    )


def record_id(payload: dict) -> str:
    value = str(payload.get("id", "")).strip()
    if not value:
        raise ValueError("El registro requiere un id")
    return value


def _catalog_product_prices(payload: dict, existing_minimum_price=0) -> tuple[int, int]:
    try:
        sale_price = float(payload.get("salePrice", payload.get("price", 0)) or 0)
        minimum_value = payload.get("minimumPrice", payload.get("minimum_price"))
        minimum_price = float(existing_minimum_price if minimum_value is None else minimum_value or 0)
    except (TypeError, ValueError) as exc:
        raise ValueError("El precio de venta y el precio minimo deben ser validos") from exc
    if not math.isfinite(sale_price) or not math.isfinite(minimum_price) or sale_price < 0 or minimum_price < 0:
        raise ValueError("El precio de venta y el precio minimo deben ser validos")
    if sale_price < minimum_price:
        raise ValueError("El precio de venta no puede ser menor al precio minimo configurado")
    return int(sale_price), int(minimum_price)


def _rentabilidad_product_prices(payload: dict) -> tuple[int, int]:
    sale_value = payload.get("salePrice", payload.get("price"))
    minimum_value = payload.get("minimumPrice", payload.get("minimum_price"))
    if sale_value is None or minimum_value is None:
        raise ValueError("Se requieren el precio de venta y el precio minimo")
    try:
        sale_price = Decimal(str(sale_value))
        minimum_price = Decimal(str(minimum_value))
    except (InvalidOperation, TypeError, ValueError) as exc:
        raise ValueError("El precio de venta y el precio minimo deben ser validos") from exc
    if (
        not sale_price.is_finite()
        or not minimum_price.is_finite()
        or sale_price < 0
        or minimum_price < 0
        or sale_price != sale_price.to_integral_value()
        or minimum_price != minimum_price.to_integral_value()
    ):
        raise ValueError("El precio de venta y el precio minimo deben ser pesos enteros no negativos")
    if sale_price < minimum_price:
        raise ValueError("El precio de venta no puede ser menor al precio minimo configurado")
    return int(sale_price), int(minimum_price)


def _rentabilidad_bulk_price_items(payload: dict) -> list[dict]:
    items = payload.get("items")
    if not isinstance(items, list) or not items:
        raise ValueError("Selecciona al menos un producto para actualizar")
    if len(items) > 1000:
        raise ValueError("El lote no puede superar 1.000 productos")
    normalized = []
    seen = set()
    for item in items:
        if not isinstance(item, dict):
            raise ValueError("Cada producto del lote debe ser un objeto valido")
        identifier = str(item.get("id", "")).strip()
        if not identifier:
            raise ValueError("Cada producto del lote requiere un id")
        if identifier in seen:
            raise ValueError(f"El producto {identifier} aparece mas de una vez")
        seen.add(identifier)
        sale_price, _ = _rentabilidad_product_prices({
            "salePrice": item.get("salePrice"),
            "minimumPrice": 0,
        })
        if sale_price > 9_007_199_254_740_991:
            raise ValueError(f"El precio del producto {identifier} excede el limite permitido")
        normalized.append({"id": identifier, "salePrice": sale_price})
    return normalized


def optional_customer_document(value):
    document = str(value or "").strip()
    return document or None


def match_purchase_payables(accounts, references, invoice, supplier_name):
    reference_keys = {str(value) for value in references if value}
    linked = [
        (row, account) for row, account in accounts
        if str(account.get("purchaseId") or "") in reference_keys
    ]
    if linked or not invoice:
        return linked

    normalize = lambda value: re.sub(r"[^a-z0-9]", "", str(value or "").casefold())
    invoice_key = normalize(invoice)
    supplier_key = normalize(supplier_name)
    invoice_matches = [
        (row, account) for row, account in accounts
        if normalize(account.get("invoiceNumber")) == invoice_key
        and (not supplier_key or normalize(account.get("supplierName")) == supplier_key)
    ]
    if len(invoice_matches) == 1:
        return invoice_matches

    invoice_matches = [
        (row, account) for row, account in accounts
        if normalize(account.get("invoiceNumber")) == invoice_key
    ]
    return invoice_matches if len(invoice_matches) == 1 else []


def update_purchase_payable(account, total, supplier_id, supplier_name, store_id, invoice):
    paid = float(account.get("paidAmount") or 0)
    existing_status = str(account.get("status") or "").upper()
    account.update({
        "supplierId": supplier_id or account.get("supplierId", ""),
        "supplierName": supplier_name or account.get("supplierName", ""),
        "storeId": store_id or account.get("storeId", ""),
        "invoiceNumber": invoice or account.get("invoiceNumber", ""),
        "totalAmount": total,
        "balance": max(0, total - paid),
        "status": "ANULADA" if existing_status == "ANULADA" else "PAGADA" if paid >= total else "PARCIAL" if paid > 0 else "PENDIENTE",
        "updatedAt": datetime.now(timezone.utc).isoformat(),
    })
    return account


def _apply_shared_entry_inventory_deltas(database, source_store, destination_store, previous_quantities, next_quantities):
    deltas = {}
    if source_store == destination_store:
        for code in set(previous_quantities) | set(next_quantities):
            difference = next_quantities.get(code, 0) - previous_quantities.get(code, 0)
            if difference:
                deltas[(source_store, code)] = difference
    else:
        for code, quantity in previous_quantities.items():
            if quantity:
                deltas[(source_store, code)] = deltas.get((source_store, code), 0) - quantity
        for code, quantity in next_quantities.items():
            if quantity:
                deltas[(destination_store, code)] = deltas.get((destination_store, code), 0) + quantity

    for (store_id, code), difference in deltas.items():
        if difference >= 0:
            continue
        stock = database.execute(
            "SELECT cantidad FROM inventarios WHERE local = %s AND codigo = %s FOR UPDATE",
            (store_id, code),
        ).fetchone()
        if not stock or float(stock["cantidad"] or 0) < -difference:
            raise ValueError(f"No hay existencias suficientes en {store_id} para trasladar el producto {code}")

    for (store_id, code), difference in deltas.items():
        result = database.execute(
            "INSERT INTO inventarios (local, codigo, descripcion, cantidad) "
            "SELECT %s, %s, nombre_producto, %s FROM productos WHERE codigo = %s "
            "ON CONFLICT (local, codigo) DO UPDATE SET cantidad = inventarios.cantidad + EXCLUDED.cantidad, "
            "actualizado = CURRENT_TIMESTAMP",
            (store_id, code, difference, code),
        )
        if result.rowcount != 1:
            raise ValueError(f"No se pudo actualizar el inventario del producto {code} en {store_id}")


def sync_shared_entry_payable(database, tenant, identifier, previous_reference, payload, total, store_id, existing_payment_method, created_at):
    payment_method = str(payload.get("paymentMethod") or payload.get("metodo_pago") or existing_payment_method or "")
    payment_method_key = "".join(
        character for character in unicodedata.normalize("NFD", payment_method.casefold())
        if not unicodedata.combining(character)
    )
    is_credit = "credito" in payment_method_key
    due_date = str(payload.get("dueDate") or payload.get("due_date") or "").strip()[:10]
    if is_credit:
        if total <= 0:
            raise ValueError("El total debe ser mayor que cero para crear una cuenta por pagar")
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", due_date):
            raise ValueError("La fecha de vencimiento es obligatoria para compras a credito")
        try:
            datetime.strptime(due_date, "%Y-%m-%d")
        except ValueError as exc:
            raise ValueError("La fecha de vencimiento no es valida") from exc

    references = {str(identifier), str(previous_reference or ""), str(payload.get("referencia") or "")}
    references.discard("")
    supplier_id = str(payload.get("supplierId") or payload.get("supplier_id") or payload.get("proveedor_id") or "")
    supplier_name = str(payload.get("supplierName") or payload.get("supplier_name") or payload.get("empleado") or "")
    invoice = str(payload.get("supplierInvoice") or payload.get("factura") or "")
    lock_clause = " FOR UPDATE" if _postgres_enabled() else ""
    account_rows = database.execute(
        "SELECT collection, id, data_json FROM domain_records WHERE tenant_id = ? "
        "AND collection IN ('accountsPayable', 'accounts-payable')" + lock_clause,
        (tenant,),
    ).fetchall()
    accounts = [(row, json.loads(row["data_json"] or "{}")) for row in account_rows]
    linked_accounts = match_purchase_payables(accounts, references, invoice, supplier_name)
    account_updates = []

    if is_credit:
        normalize = lambda value: re.sub(r"[^a-z0-9]", "", str(value or "").casefold())
        invoice_matches = [
            (row, account) for row, account in accounts
            if normalize(account.get("invoiceNumber")) == normalize(invoice)
        ] if invoice else []
        if not linked_accounts and invoice_matches:
            raise ValueError("Ya existe una cuenta por pagar con esa factura y no se puede asociar de forma segura.")
        if linked_accounts:
            for account_row, account in linked_accounts:
                update_purchase_payable(account, total, supplier_id, supplier_name, store_id, invoice)
                paid = float(account.get("paidAmount") or 0)
                account["status"] = "PAGADA" if paid >= total else "PARCIAL" if paid > 0 else "PENDIENTE"
                account["dueDate"] = due_date
                account["paymentTerms"] = payment_method
                database.execute(
                    "UPDATE domain_records SET data_json = ?, version = version + 1, updated_at = CURRENT_TIMESTAMP "
                    "WHERE tenant_id = ? AND collection = ? AND id = ?",
                    (json.dumps(account, ensure_ascii=False, separators=(",", ":")), tenant, account_row["collection"], account_row["id"]),
                )
                account_updates.append(account)
        else:
            account_id = f"CXP-{_reserve_domain_sequence(database, tenant, 'CXP', [row['id'] for row in account_rows]):05d}"
            purchase = {
                "id": str(identifier),
                "supplierId": supplier_id,
                "supplierName": supplier_name,
                "storeId": store_id,
                "supplierInvoice": invoice,
                "paymentMethod": payment_method,
                "createdAt": created_at or datetime.now(timezone.utc).isoformat(),
            }
            account = _build_purchase_payable(account_id, purchase, total, due_date)
            database.execute(
                "INSERT INTO domain_records (tenant_id, collection, id, data_json, version) "
                "VALUES (?, 'accountsPayable', ?, ?, 1)",
                (tenant, account_id, json.dumps(account, ensure_ascii=False, separators=(",", ":"))),
            )
            account_updates.append(account)
    else:
        active_accounts = [
            (row, account) for row, account in linked_accounts
            if str(account.get("status") or "").upper() != "ANULADA"
        ]
        if active_accounts:
            payment_rows = database.execute(
                "SELECT data_json FROM domain_records WHERE tenant_id = ? "
                "AND collection IN ('supplierPayments', 'supplier-payments')",
                (tenant,),
            ).fetchall()
            payment_account_ids = {
                str(json.loads(row["data_json"] or "{}").get("accountId") or "")
                for row in payment_rows
            }
            for account_row, account in active_accounts:
                if float(account.get("paidAmount") or 0) > 0 or str(account.get("id") or account_row["id"]) in payment_account_ids:
                    raise ValueError("No se puede desactivar la cuenta por pagar porque tiene abonos registrados.")
                account.update({"status": "ANULADA", "balance": max(0, float(account.get("totalAmount") or 0)), "updatedAt": datetime.now(timezone.utc).isoformat()})
                database.execute(
                    "UPDATE domain_records SET data_json = ?, version = version + 1, updated_at = CURRENT_TIMESTAMP "
                    "WHERE tenant_id = ? AND collection = ? AND id = ?",
                    (json.dumps(account, ensure_ascii=False, separators=(",", ":")), tenant, account_row["collection"], account_row["id"]),
                )
                account_updates.append(account)

    return account_updates, linked_accounts


def _sequence_number(identifier, prefix):
    match = re.fullmatch(rf"{re.escape(prefix)}-(\d+)", str(identifier or "").strip(), re.IGNORECASE)
    return int(match.group(1)) if match else 0


def _reserve_domain_sequence(database, tenant, sequence_name, existing_ids):
    prefix = str(sequence_name).upper()
    highest_existing = max((_sequence_number(identifier, prefix) for identifier in existing_ids), default=0)
    database.execute(
        "INSERT INTO domain_sequences (tenant_id, sequence_name, last_value) VALUES (?, ?, ?) "
        "ON CONFLICT (tenant_id, sequence_name) DO NOTHING",
        (tenant, prefix, highest_existing),
    )
    row = database.execute(
        "UPDATE domain_sequences SET last_value = CASE WHEN last_value < ? THEN ? ELSE last_value END + 1 "
        "WHERE tenant_id = ? AND sequence_name = ? RETURNING last_value",
        (highest_existing, highest_existing, tenant, prefix),
    ).fetchone()
    if not row:
        raise RuntimeError(f"No se pudo reservar el consecutivo {prefix}")
    return int(row["last_value"])


def _reserve_purchase_id(database, tenant):
    purchase_rows = database.execute(
        "SELECT id FROM domain_records WHERE tenant_id = ? AND collection = 'purchases'",
        (tenant,),
    ).fetchall()
    movement_rows = database.execute(
        "SELECT referencia FROM movimientos WHERE referencia LIKE 'COM-%'",
    ).fetchall()
    existing_ids = [row["id"] for row in purchase_rows]
    existing_ids.extend(row["referencia"] for row in movement_rows)
    number = _reserve_domain_sequence(database, tenant, "COM", existing_ids)
    return f"COM-{number:05d}"


def _build_purchase_payable(account_id, purchase, total, due_date, paid_amount=0):
    issue_date = str(purchase.get("createdAt") or datetime.now(timezone.utc).isoformat())[:10]
    payment_method = str(purchase.get("paymentMethod") or "Credito")
    supplier_name = str(purchase.get("supplierName") or "")
    balance = max(0, total - paid_amount)
    return {
        "id": account_id,
        "purchaseId": str(purchase.get("id") or ""),
        "supplierId": str(purchase.get("supplierId") or ""),
        "supplierName": supplier_name,
        "storeId": str(purchase.get("storeId") or ""),
        "invoiceNumber": str(purchase.get("supplierInvoice") or purchase.get("id") or ""),
        "issueDate": issue_date,
        "dueDate": due_date,
        "totalAmount": total,
        "paidAmount": paid_amount,
        "balance": balance,
        "status": "PAGADA" if balance == 0 else "PARCIAL" if paid_amount > 0 else "PENDIENTE",
        "paymentTerms": payment_method,
        "createdAt": datetime.now(timezone.utc).isoformat(),
        "updatedAt": datetime.now(timezone.utc).isoformat(),
    }


def _purchase_can_be_received(status):
    return str(status or "").strip().upper() in {"BORRADOR", "ORDENADA"}


TALONARIO_CONFIGURED_OWNERS = {
    ("REMISION", 15451, 15500): ("INV CARTAGENITA", {"INVCARTAGENITA", "CARTAGENITA", "CARTAGENITAVITAL"}),
    ("REMISION", 15851, 15900): ("INV CARTAGENITA II", {"INVCARTAGENITAII", "CARTAGENITAII"}),
    ("REMISION", 14051, 14100): ("INV CRR 5 3 17", {"INVCRR5317", "LOCALESQUINA"}),
    ("REMISION", 15801, 15850): ("INV CRR 5 3 26", {"INVCRR5326", "CR5326"}),
    ("REMISION", 15701, 15750): ("INV CRR 5 5 56", {"INVCRR5556", "INVCRR556", "CR556", "CR55SUR"}),
    ("REMISION", 15651, 15700): ("INV CRR 7 6A 15", {"INVCRR76A15", "CR76A15"}),
    ("REMISION", 15751, 15800): ("INV MANABLANCA", {"INVMANABLANCA", "MANABLANCA", "LOCALMANABLANCA"}),
    ("RECIBO", 5551, 5600): ("INV CARTAGENITA", {"INVCARTAGENITA", "CARTAGENITA"}),
    ("RECIBO", 5751, 5800): ("INV CARTAGENITA II", {"INVCARTAGENITAII", "CARTAGENITAII"}),
    ("RECIBO", 5101, 5150): ("INV CRR 5 3 17", {"INVCRR5317"}),
    ("RECIBO", 5651, 5700): ("INV CRR 5 3 26", {"INVCRR5326", "CR5326"}),
    ("RECIBO", 5501, 5550): ("INV CRR 5 5 56", {"INVCRR5556", "INVCRR556", "CR556", "CR55SUR"}),
    ("RECIBO", 5701, 5750): ("INV MANABLANCA", {"INVMANABLANCA", "MANABLANCA", "LOCALMANABLANCA"}),
}


def talonario_local_key(value: object) -> str:
    return re.sub(r"[^A-Z0-9]", "", str(value or "").upper())


def talonario_assignment_local_key(item: dict | None) -> str:
    if not isinstance(item, dict):
        return ""
    local_key = ""
    for key in ("destinationStoreId", "destinationName", "storeId", "localId", "local", "sentFrom"):
        value = item.get(key)
        if value is not None and str(value).strip():
            local_key = talonario_local_key(value)
            break
    if not local_key:
        return ""
    try:
        range_key = (
            str(item.get("type") or "REMISION").upper(),
            int(str(item.get("startNumber") or "")),
            int(str(item.get("endNumber") or "")),
        )
    except (TypeError, ValueError):
        return local_key
    configured_owner = TALONARIO_CONFIGURED_OWNERS.get(range_key)
    if configured_owner and local_key in configured_owner[1]:
        return talonario_local_key(configured_owner[0])
    return local_key


def validate_talonario_assignment(database, tenant: str, identifier: str, item: dict) -> None:
    status = str(item.get("status") or "").upper()
    if status not in {"EN_USO", "ENVIADO"}:
        return
    try:
        start_number = int(str(item.get("startNumber") or ""))
        end_number = int(str(item.get("endNumber") or ""))
    except (TypeError, ValueError):
        raise ValueError("El talonario requiere un rango numerico valido") from None
    talonario_type = str(item.get("type") or "REMISION").upper()
    if talonario_type not in {"REMISION", "RECIBO"} or end_number < start_number:
        raise ValueError("El tipo o rango del talonario no es valido")

    configured_owner = TALONARIO_CONFIGURED_OWNERS.get((talonario_type, start_number, end_number))
    local_key = talonario_assignment_local_key(item)
    if configured_owner and local_key not in configured_owner[1]:
        owner_label = configured_owner[0]
        raise ValueError(f"El rango {start_number}-{end_number} pertenece a {owner_label}; no puede asignarse a {item.get('destinationName') or item.get('destinationStoreId') or item.get('storeId') or 'ese local'}")

    lock_name = f"talonario:{tenant}:{talonario_type}:{start_number}:{end_number}"
    lock_key = int.from_bytes(hashlib.sha256(lock_name.encode("utf-8")).digest()[:8], "big", signed=True)
    database.execute("SELECT pg_advisory_xact_lock(?)", (lock_key,))
    rows = database.execute(
        "SELECT id, data_json FROM domain_records WHERE tenant_id = ? AND collection = 'talonarios'",
        (tenant,),
    ).fetchall()
    existing_item = next(
        (json.loads(row[1]) for row in rows if str(row[0]) == str(identifier)),
        None,
    )
    existing_assignment_unchanged = False
    if existing_item:
        try:
            existing_assignment_unchanged = (
                str(existing_item.get("status") or "").upper() == status
                and str(existing_item.get("type") or "REMISION").upper() == talonario_type
                and int(str(existing_item.get("startNumber") or "")) == start_number
                and int(str(existing_item.get("endNumber") or "")) == end_number
                and talonario_assignment_local_key(existing_item) == local_key
            )
        except (TypeError, ValueError):
            existing_assignment_unchanged = False
    for row in rows:
        if str(row[0]) == str(identifier):
            continue
        previous = json.loads(row[1])
        try:
            previous_start = int(previous.get("startNumber") or 0)
            previous_end = int(previous.get("endNumber") or 0)
        except (TypeError, ValueError):
            continue
        previous_status = str(previous.get("status") or "").upper()
        previous_type = str(previous.get("type") or "REMISION").upper()
        previous_local_key = talonario_assignment_local_key(previous)
        if previous_type != talonario_type or previous_start != start_number or previous_end != end_number:
            continue
        if previous_status not in {"EN_USO", "ENVIADO"}:
            continue
        if previous_local_key != local_key:
            raise ValueError(f"El rango {start_number}-{end_number} ya esta asignado a {previous.get('destinationName') or previous.get('destinationStoreId') or previous.get('storeId') or 'otro local'}")
        if previous_status == "ENVIADO":
            continue
        if existing_assignment_unchanged:
            continue
        raise ValueError(f"El rango {start_number}-{end_number} ya esta asignado a {previous.get('destinationName') or previous.get('destinationStoreId') or previous.get('storeId') or 'ese local'}")


def send_talonario(database, tenant: str, source_id: str, destination_store_id: str, destination_name: str, sent_at: str, user_id: str = "") -> tuple[dict, dict]:
    source_id = str(source_id or "").strip()
    destination_store_id = str(destination_store_id or "").strip()
    destination_name = str(destination_name or "").strip()
    if not source_id or not destination_store_id or not destination_name:
        raise ValueError("Falta el talonario o el local de destino")

    source_row = database.execute(
        "SELECT data_json FROM domain_records WHERE tenant_id = ? AND collection = 'talonarios' AND id = ? FOR UPDATE",
        (tenant, source_id),
    ).fetchone()
    if not source_row:
        raise ValueError("El talonario ya no existe en el almacen central")
    source = json.loads(source_row[0])
    if str(source.get("id") or "") != source_id:
        raise ValueError("El talonario de origen no es valido")

    destination_id = f"TAL-{source_id}-{talonario_local_key(destination_store_id)}"
    status = str(source.get("status") or "").upper()
    if status == "ENVIADO":
        if talonario_local_key(source.get("destinationStoreId")) != talonario_local_key(destination_store_id):
            raise ValueError("El talonario ya fue enviado a otro local")
        existing_row = database.execute(
            "SELECT data_json FROM domain_records WHERE tenant_id = ? AND collection = 'talonarios' AND id = ?",
            (tenant, destination_id),
        ).fetchone()
        if existing_row:
            return source, json.loads(existing_row[0])
    elif status != "ALMACENADO":
        raise ValueError("El talonario ya no esta disponible en el almacen central")

    source_store = source.get("storeId") or source.get("destinationName") or "INV CRR 5 3 26"
    if talonario_local_key(source_store) != talonario_local_key("INV CRR 5 3 26"):
        raise ValueError("El talonario no pertenece al almacen central")
    try:
        start_number = int(source.get("startNumber"))
        end_number = int(source.get("endNumber"))
    except (TypeError, ValueError):
        raise ValueError("El talonario requiere un rango numerico valido") from None
    if end_number < start_number:
        raise ValueError("El rango del talonario no es valido")

    timestamp = str(sent_at or "").strip() or datetime.now(timezone.utc).isoformat()
    source_update = {
        **source,
        "status": "ENVIADO",
        "sentAt": timestamp,
        "destinationStoreId": destination_store_id,
    }
    destination = {
        **source_update,
        "id": destination_id,
        "storeId": destination_store_id,
        "destinationName": destination_name,
        "status": "EN_USO",
        "currentNumber": start_number,
        "sentFrom": source_store,
    }
    validate_talonario_assignment(database, tenant, destination_id, destination)

    database.execute(
        "INSERT INTO domain_records (tenant_id, collection, id, data_json, version) VALUES (?, 'talonarios', ?, ?, 1) "
        "ON CONFLICT(tenant_id, collection, id) DO UPDATE SET data_json = excluded.data_json, version = domain_records.version + 1, updated_at = CURRENT_TIMESTAMP",
        (tenant, destination["id"], json.dumps(destination, ensure_ascii=False, separators=(",", ":"))),
    )
    database.execute(
        "DELETE FROM domain_records WHERE tenant_id = ? AND collection = 'talonarios' AND id = ?",
        (tenant, source_id),
    )
    database.execute(
        "INSERT INTO audit_events (user_id, action, collection, record_id, data_json) VALUES (?, ?, ?, ?, ?)",
        (user_id or None, "SEND", "talonarios", destination_id, json.dumps({"sourceId": source_id, "destination": destination_store_id}, ensure_ascii=False)),
    )
    return source_update, destination


def has_meaningful_domain_payload(payload: dict) -> bool:
    ignored_keys = {
        "id",
        "tenantId",
        "tenant_id",
        "requestId",
        "idempotencyKey",
        "_version",
        "version",
        "userId",
        "createdAt",
        "updatedAt",
        "status",
        "action",
    }
    return any(key not in ignored_keys for key in payload)


def updated_user_telegram_id(payload: dict, existing) -> str | None:
    if "telegramId" not in payload and "telegram_id" not in payload:
        return existing["telegram_id"]
    value = payload.get("telegramId", payload.get("telegram_id"))
    return (str(value).strip() or None) if value is not None else None


def fuel_record_values(payload: dict, current: dict | None = None) -> dict:
    current = current or {}
    date_value = str(payload.get("date") or current.get("date") or current.get("fecha") or "").strip()[:10]
    try:
        datetime.strptime(date_value, "%Y-%m-%d")
        mileage = int(float(payload.get("mileage", current.get("mileage", current.get("kilometraje", 0))) or 0))
        quantity = float(payload.get("quantity", current.get("quantity", current.get("galones", 0))) or 0)
        amount = int(float(payload.get("amount", current.get("amount", current.get("valor", 0))) or 0))
    except (TypeError, ValueError, OverflowError) as error:
        raise ValueError("Fecha, kilometraje, galones o valor de gasolina no validos") from error
    driver = str(payload.get("driver") or current.get("driver") or current.get("conductor") or "").strip()
    vehicle = str(payload.get("vehicle") or current.get("vehicle") or current.get("carro") or "").strip()
    if "storeId" in payload:
        store_id = str(payload.get("storeId") or "").strip()
    else:
        store_id = str(current.get("storeId") or current.get("local") or "").strip()
    invoice_number = str(payload.get("invoiceNumber", current.get("invoiceNumber", current.get("factura", ""))) or "").strip()
    station = str(payload.get("station", current.get("station", current.get("estacion", ""))) or "").strip()
    if not date_value or not driver or not vehicle:
        raise ValueError("La gasolina requiere fecha, conductor y vehiculo")
    if mileage < 0 or quantity < 0 or amount <= 0:
        raise ValueError("Kilometraje y galones no pueden ser negativos; el valor debe ser mayor que cero")
    return {"date": date_value, "driver": driver, "vehicle": vehicle, "mileage": mileage, "quantity": quantity, "amount": amount, "storeId": store_id, "invoiceNumber": invoice_number, "station": station}


def fuel_record_item(row: object) -> dict:
    date_value = row["fecha"]
    if hasattr(date_value, "strftime"):
        date_value = date_value.strftime("%Y-%m-%d")
    return {
        "id": str(row["id"]),
        "sourceId": str(row["id"]),
        "date": str(date_value or "")[:10],
        "driver": str(row["conductor"] or ""),
        "vehicle": str(row["carro"] or ""),
        "mileage": int(row["kilometraje"] or 0),
        "quantity": float(row["galones"] or 0),
        "unit": "galones",
        "amount": int(row["valor"] or 0),
        "storeId": str(row.get("local") or ""),
        "invoiceNumber": str(row["factura"] or ""),
        "station": str(row.get("estacion") or ""),
        "paymentStatus": "paid" if row.get("paidAtRegistration") is True or str(row.get("paymentStatus") or "").lower() == "paid" else "pending",
        "paidAtRegistration": bool(row.get("paidAtRegistration") is True or str(row.get("paymentStatus") or "").lower() == "paid"),
    }


def should_create_fuel_account_payable(payload: dict) -> bool:
    value = payload.get("createAccountPayable", True)
    return value is not False and str(value).strip().lower() not in {"false", "0", "no", ""}


def pending_fuel_account_records(item: dict) -> tuple[dict, None]:
    fuel_id = str(item["id"])
    amount = int(item["amount"])
    supplier_name = str(item["driver"] or "Conductor")
    invoice_number = str(item.get("invoiceNumber") or f"GAS-{fuel_id}")
    account_id = f"CXP-GAS-{fuel_id}"
    account = {
        "id": account_id,
        "type": "GASOLINA",
        "fuelRecordId": fuel_id,
        "sourceType": "fuelRecords",
        "sourceId": fuel_id,
        "supplierId": supplier_name,
        "supplierName": supplier_name,
        "storeId": str(item.get("storeId") or ""),
        "invoiceNumber": invoice_number,
        "description": f"Gasolina {item.get('vehicle') or ''} · {supplier_name}".strip(),
        "issueDate": str(item["date"])[:10],
        "dueDate": str(item["date"])[:10],
        "totalAmount": amount,
        "paidAmount": 0,
        "balance": amount,
        "status": "PENDIENTE",
        "paymentTerms": "Credito",
        "createdAt": datetime.now().isoformat(),
        "updatedAt": datetime.now().isoformat(),
    }
    return account, None


def paid_fuel_account_records(item: dict, method: str, user: dict) -> tuple[dict, dict]:
    fuel_id = str(item["id"])
    amount = int(item["amount"])
    supplier_name = str(item["driver"] or "Conductor")
    invoice_number = str(item.get("invoiceNumber") or f"GAS-{fuel_id}")
    account_id = f"CXP-GAS-{fuel_id}"
    payment_id = f"PXP-GAS-{fuel_id}"
    account = {
        "id": account_id,
        "type": "GASOLINA",
        "fuelRecordId": fuel_id,
        "sourceType": "fuelRecords",
        "sourceId": fuel_id,
        "supplierId": supplier_name,
        "supplierName": supplier_name,
        "storeId": str(item.get("storeId") or ""),
        "invoiceNumber": invoice_number,
        "description": f"Gasolina {item.get('vehicle') or ''} · {supplier_name}".strip(),
        "issueDate": str(item["date"])[:10],
        "dueDate": str(item["date"])[:10],
        "totalAmount": amount,
        "paidAmount": amount,
        "balance": 0,
        "status": "PAGADA",
        "paymentTerms": "Contado",
        "createdAt": datetime.now().isoformat(),
        "updatedAt": datetime.now().isoformat(),
    }
    payment = {
        "id": payment_id,
        "accountId": account_id,
        "fuelRecordId": fuel_id,
        "supplierId": supplier_name,
        "amount": amount,
        "method": str(method or "EFECTIVO").upper(),
        "reference": invoice_number,
        "note": "Gasolina pagada al registrar el consumo",
        "date": str(item["date"])[:10],
        "createdBy": str(user.get("username") or user.get("id") or "ERP"),
    }
    return account, payment


def normalize_role(value: object) -> str:
    return str(value or "").strip().upper()


def _normalize_tenant_slug(value: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", str(value or "").strip().lower())
    slug = slug.strip("-")
    return slug or "empresa"


def _ensure_tenant_record(database, tenant_key: str, name: str | None = None, slug: str | None = None) -> dict:
    tenant_id_value = str(tenant_key or DEFAULT_TENANT).strip() or DEFAULT_TENANT
    tenant_name = str(name or "").strip() or ("FAMIMUEBLES" if tenant_id_value == DEFAULT_TENANT else "Nueva empresa")
    tenant_slug = _normalize_tenant_slug(slug or tenant_name or tenant_id_value)
    existing = database.execute(
        "SELECT id, name, slug, plan, active FROM tenants WHERE id = ? OR slug = ? LIMIT 1",
        (tenant_id_value, tenant_slug),
    ).fetchone()
    if existing is None:
        database.execute(
            "INSERT INTO tenants (id, name, slug, plan, active) VALUES (?, ?, ?, ?, 1)",
            (tenant_id_value, tenant_name, tenant_slug, "starter"),
        )
        return {"id": tenant_id_value, "name": tenant_name, "slug": tenant_slug, "plan": "starter", "active": 1}
    row = dict(existing)
    if not row.get("slug"):
        database.execute("UPDATE tenants SET slug = ? WHERE id = ?", (tenant_slug, row.get("id") or tenant_id_value))
        row["slug"] = tenant_slug
    if not row.get("name"):
        database.execute("UPDATE tenants SET name = ? WHERE id = ?", (tenant_name, row.get("id") or tenant_id_value))
        row["name"] = tenant_name
    return row


def tenant_id(handler: "AppHandler", payload: dict | None = None) -> str:
    user = authenticated_user(handler)
    requested = handler.headers.get("X-Tenant-ID") or (payload or {}).get("tenantId")
    value = requested if user and normalize_role(user.get("role")) == "ADMINISTRADOR" and requested else (user["tenant_id"] if user else requested or DEFAULT_TENANT)
    return str(value).strip() or DEFAULT_TENANT


def uses_shared_operational_schema(handler: "AppHandler", payload: dict | None = None) -> bool:
    return _postgres_enabled() and tenant_id(handler, payload) == DEFAULT_TENANT


def requested_tenant_allowed(handler: "AppHandler", payload: dict | None = None) -> bool:
    user = authenticated_user(handler)
    if not user:
        return False
    requested = str((handler.headers.get("X-Tenant-ID") or (payload or {}).get("tenantId") or user["tenant_id"])).strip()
    return requested == str(user["tenant_id"])


def authenticated_user(handler: "AppHandler") -> sqlite3.Row | None:
    token = handler.headers.get("Authorization", "").removeprefix("Bearer ").strip()
    cached = getattr(handler, "_authenticated_user_cache", None)
    if cached is not None and cached[0] is handler.headers and cached[1] == token:
        return cached[2]
    if not token:
        setattr(handler, "_authenticated_user_cache", (handler.headers, token, None))
        return None
    with connection() as database:
        user = database.execute("SELECT auth_users.* FROM auth_tokens JOIN auth_users ON auth_users.id = auth_tokens.user_id WHERE auth_tokens.token = ? AND auth_users.active = 1 AND datetime(auth_tokens.expires_at) > datetime('now')", (token,)).fetchone()
    # Headers are replaced for each keep-alive request, so this cache is request-scoped.
    setattr(handler, "_authenticated_user_cache", (handler.headers, token, user))
    return user


def has_user_permission(handler: "AppHandler", resource: str, action: str = "view") -> bool:
    user = authenticated_user(handler)
    if not user:
        return False
    if normalize_role(user.get("role")) == "ADMINISTRADOR":
        return True
    with connection() as database:
        configured = database.execute("SELECT COUNT(*) FROM user_permissions WHERE tenant_id = ? AND user_id = ?", (user["tenant_id"], user["id"])).fetchone()[0] > 0
        if not configured:
            return False
        row = database.execute("SELECT allowed FROM user_permissions WHERE tenant_id = ? AND user_id = ? AND resource = ? AND action = ?", (user["tenant_id"], user["id"], resource, action)).fetchone()
    return bool(row and row[0])


def normalize_collection_alias(name: str) -> str:
    return str(name or "").strip().lower().replace("_", "-")


def permission_target(path: str, method: str) -> tuple[str, str] | None:
    action = {"GET": "view", "POST": "create", "PUT": "edit", "DELETE": "delete"}.get(method, "view")
    if path.startswith("/api/shared-transfer"):
        return "Inventario", action
    if path.startswith("/api/parity/gasolina"):
        return "Gasolina", action
    if path.startswith("/api/parity/nomina"):
        return "Nomina", action
    if path.startswith("/api/parity/conteo"):
        return "Inventario", action
    if "/catalog/sale" in path or path == "/api/catalog/historical-sale":
        return "Ventas", action
    if "/catalog/product" in path:
        return "Productos", action
    if "/catalog/store" in path:
        return "Locales", action
    if "/catalog/inventory" in path:
        return "Inventario", action
    if "/report" in path:
        return "Reportes", "view"
    if path == "/api/domain/talonarios/send":
        return "Talonarios", "edit"
    if "/domain/" in path:
        collection = normalize_collection_alias(path.split("/domain/", 1)[1].split("/", 1)[0])
        resources = {
            "customers": "Clientes",
            "suppliers": "Proveedores",
            "purchases": "Compras",
            "credits": "Creditos",
            "apartados": "Apartados",
            "expenses": "Gastos",
            "returns": "Devoluciones",
            "supplier-returns": "Devoluciones",
            "supplierreturns": "Devoluciones",
            "stock-counts": "Inventario",
            "stockcounts": "Inventario",
            "reservations": "Inventario",
            "warranties": "Inventario",
            "damaged-stock": "Inventario",
            "damagedstock": "Inventario",
            "accounts-payable": "Cuentas por pagar",
            "accountspayable": "Cuentas por pagar",
            "supplier-payments": "Pagos a proveedores",
            "supplierpayments": "Pagos a proveedores",
            "customer-accounts": "Cuentas por cobrar",
            "customeraccounts": "Cuentas por cobrar",
            "cash-sessions": "Caja",
            "cashsessions": "Caja",
            "cash-movements": "Caja",
            "cashmovements": "Caja",
            "bank-accounts": "Bancos",
            "bankaccounts": "Bancos",
            "workschedules": "Descansos",
            "staffabsences": "Descansos",
            "talonarios": "Talonarios",
            "talonariojustifications": "Talonarios",
        }
        resource = resources.get(collection)
        return (resource, action) if resource else None
    return None


def can_access(handler: "AppHandler", path: str, method: str = "GET") -> bool:
    user = authenticated_user(handler)
    if not user:
        return False
    role = normalize_role(user.get("role"))
    requested_tenant = str((handler.headers.get("X-Tenant-ID") or user.get("tenant_id") or "")).strip()
    if requested_tenant and requested_tenant != str(user.get("tenant_id") or ""):
        return False
    if _postgres_enabled() and tenant_id(handler) != DEFAULT_TENANT and (
        path.startswith("/api/shared-")
        or path.startswith("/api/parity/")
        or path.startswith("/api/report")
    ):
        return False
    if path.startswith("/api/domain/"):
        collection = normalize_collection_alias(path.split("/domain/", 1)[1].split("/", 1)[0])
        if (
            _postgres_enabled()
            and tenant_id(handler) != DEFAULT_TENANT
            and collection == "warranties"
            and (path.endswith("/trace") or path.endswith("/action"))
        ):
            return False
        if collection in {"workschedules", "staffabsences"} and role != "ADMINISTRADOR":
            return False
    if path.startswith("/api/users/") and path.endswith("/permissions"):
        requested_user_id = unquote(path.removeprefix("/api/users/").removesuffix("/permissions")).strip("/")
        if requested_user_id == user["id"]:
            return True
    if path.startswith("/api/users") and role != "ADMINISTRADOR":
        return False
    target = permission_target(path, method)
    if target and not has_user_permission(handler, *target):
        return False
    if path in {"/api/backup", "/api/restore"}:
        return role == "ADMINISTRADOR"
    if role == "ADMINISTRADOR":
        return True
    if path == "/api/tenants":
        return True
    if "/report/" in path or path == "/api/state":
        return role in {"GERENTE", "CONTADOR", "SUPERVISOR"}
    if "/domain/" in path:
        collection = normalize_collection_alias(path.split("/domain/", 1)[1].split("/", 1)[0])
        finance = {
            "accounts-payable",
            "accountspayable",
            "supplier-payments",
            "supplierpayments",
            "customer-accounts",
            "customeraccounts",
            "cash-sessions",
            "cashsessions",
            "cash-movements",
            "cashmovements",
            "bank-accounts",
            "bankaccounts",
            "sistecreditoAdjustments".lower(),
            "sistecreditoSaleAmounts".lower(),
        }
        inventory = {
            "returns",
            "supplier-returns",
            "supplierreturns",
            "stock-counts",
            "stockcounts",
            "reservations",
            "warranties",
            "damaged-stock",
            "damagedstock",
        }
        if collection in finance:
            return role in {"GERENTE", "CONTADOR", "CAJERO"}
        if collection in inventory:
            return role in {"GERENTE", "SUPERVISOR", "BODEGA"}
    return role in {"GERENTE", "SUPERVISOR", "VENDEDOR", "CAJERO", "BODEGA"}


def filter_report_items(items: list[dict], date_from: str = "", date_to: str = "", store_filter: str = "") -> list[dict]:
    result = []
    for item in items:
        item_store = str(item.get("storeId") or item.get("store_id") or item.get("local_id") or item.get("localId") or "")
        item_date = str(item.get("createdAt") or item.get("date") or item.get("fecha") or item.get("created_at") or "")[:10]
        if store_filter and item_store != store_filter:
            continue
        if date_from and item_date and item_date < date_from:
            continue
        if date_to and item_date and item_date > date_to:
            continue
        result.append(item)
    return result


REPORT_LABELS = {
    "inventory": "Inventario general",
    "inventoryByStore": "Inventario general",
    "sales": "Reporte de ventas",
    "expenses": "Reporte de gastos",
    "fuelRecords": "Reporte de gasolina",
    "credits": "Reporte de cartera",
    "accountsPayable": "Reporte de cuentas por pagar",
}


def report_display_payload(collection: str, items: list[dict]) -> tuple[list[str], list[list]]:
    """Convierte registros internos en columnas estables y legibles para PDF."""
    if collection in {"inventory", "inventoryByStore"}:
        columns = ["Codigo", "Descripcion", "Cantidad"]
        rows = [[item.get("productId", ""), item.get("product", item.get("productName", "")), item.get("quantity", 0)] for item in items]
        return columns, rows
    if collection == "sales":
        columns = ["Fecha", "Factura", "Cliente", "Local", "Total"]
        rows = [[item.get("date", item.get("createdAt", "")), item.get("invoiceNumber", item.get("invoiceId", item.get("id", ""))), item.get("customer", item.get("customerName", "Cliente contado")), item.get("local", item.get("storeId", "")), item.get("total", 0)] for item in items]
        return columns, rows
    if collection == "expenses":
        columns = ["Fecha", "Categoria", "Detalle", "Local", "Valor"]
        rows = [[item.get("date", item.get("fecha", item.get("createdAt", ""))), item.get("category", item.get("categoria", "General")), item.get("detail", item.get("detalle", item.get("description", ""))), item.get("local", item.get("storeId", "")), item.get("amount", item.get("valor", item.get("total", 0)))] for item in items]
        return columns, rows
    if collection == "fuelRecords":
        columns = ["Fecha", "Vehiculo", "Conductor", "Local", "Valor"]
        rows = [[item.get("date", item.get("fecha", "")), item.get("vehicle", item.get("carro", "")), item.get("driver", item.get("conductor", "")), item.get("local", item.get("storeId", "")), item.get("amount", item.get("valor", 0))] for item in items]
        return columns, rows
    if collection in {"credits", "accountsPayable", "accounts-payable"}:
        columns = ["Fecha", "Cliente/Proveedor", "Factura", "Local", "Total", "Saldo"]
        rows = [[item.get("date", item.get("fecha", item.get("createdAt", ""))), item.get("customer", item.get("cliente", item.get("supplier", item.get("proveedor", "")))), item.get("invoiceNumber", item.get("invoiceId", item.get("factura", ""))), item.get("local", item.get("storeId", "")), item.get("total", item.get("amount", item.get("valor_total", 0))), item.get("balance", item.get("saldo", item.get("saldo_pendiente", 0)))] for item in items]
        return columns, rows
    columns = sorted({key for item in items if isinstance(item, dict) for key in item}) or ["id"]
    return columns, [[item.get(column, "") if isinstance(item, dict) else "" for column in columns] for item in items]


def specialized_report_rows(database: _PostgresConnection, report_name: str, query_params: dict[str, list[str]]) -> tuple[list[str], list[list]]:
    date_from = (query_params.get("from") or [""])[0]
    date_to = (query_params.get("to") or [""])[0]
    local = (query_params.get("local") or [""])[0]
    vendedor = (query_params.get("vendedor") or [""])[0]
    method = (query_params.get("metodo_pago") or [""])[0]
    min_amount = (query_params.get("min_amount") or [""])[0]
    max_amount = (query_params.get("max_amount") or [""])[0]
    filters = []
    params = []
    if date_from:
        filters.append("fecha::date >= %s")
        params.append(date_from)
    if date_to:
        filters.append("fecha::date <= %s")
        params.append(date_to)
    if local:
        filters.append("COALESCE(local, '') = %s")
        params.append(local)
    if vendedor:
        filters.append("COALESCE(vendedor, '') ILIKE %s")
        params.append(f"%{vendedor}%")
    if method:
        filters.append("COALESCE(metodo_pago, '') = %s")
        params.append(method)
    if min_amount:
        filters.append("valor >= %s")
        params.append(int(float(min_amount)))
    if max_amount:
        filters.append("valor <= %s")
        params.append(int(float(max_amount)))
    suffix = f" WHERE {' AND '.join(filters)}" if filters else ""
    if report_name == "sistecredito":
        rows = database.execute(f"SELECT fecha, vendedor, local, valor, metodo_pago FROM sistecredito{suffix} ORDER BY fecha DESC, id DESC", tuple(params)).fetchall()
        return ["fecha", "vendedor", "local", "valor", "metodo_pago"], [[row[key] for key in ("fecha", "vendedor", "local", "valor", "metodo_pago")] for row in rows]
    report_specs = {
        "disponibilidad": ("SELECT local, codigo, nombre_producto AS producto, cantidad FROM inventarios JOIN productos USING (codigo)", ["local", "codigo", "producto", "cantidad"], "local", None, None),
        "inventario-bajo": ("SELECT local, codigo, cantidad FROM inventarios", ["local", "codigo", "cantidad"], "local", None, "cantidad"),
        "gastos": ("SELECT fecha, categoria, detalle, valor, usuario, local FROM gastos", ["fecha", "categoria", "detalle", "valor", "usuario", "local"], "local", None, "valor"),
        "gasolina": ("SELECT fecha, carro, conductor, valor FROM gasolina", ["fecha", "carro", "conductor", "valor"], None, None, "valor"),
        "historial-empleado": ("SELECT vendedor, tipo, local_origen AS local, factura, fecha, estado FROM movimientos", ["vendedor", "tipo", "local", "factura", "fecha", "estado"], "local_origen", "vendedor", None),
    }
    spec = report_specs.get(report_name)
    if not spec:
        raise ValueError("Reporte especializado no disponible")
    query, columns, local_column, seller_column, amount_column = spec
    report_filters = []
    report_params = []
    if date_from and report_name not in {"disponibilidad", "inventario-bajo"}:
        report_filters.append("fecha::date >= %s")
        report_params.append(date_from)
    if date_to and report_name not in {"disponibilidad", "inventario-bajo"}:
        report_filters.append("fecha::date <= %s")
        report_params.append(date_to)
    if local and local_column:
        report_filters.append(f"COALESCE({local_column}, '') = %s")
        report_params.append(local)
    if vendedor and seller_column:
        report_filters.append(f"COALESCE({seller_column}, '') ILIKE %s")
        report_params.append(f"%{vendedor}%")
    if min_amount and amount_column:
        report_filters.append(f"{amount_column} >= %s")
        report_params.append(int(float(min_amount)))
    if max_amount and amount_column:
        report_filters.append(f"{amount_column} <= %s")
        report_params.append(int(float(max_amount)))
    if report_name == "disponibilidad":
        report_filters.append("cantidad > 0")
    if report_name == "inventario-bajo":
        report_filters.append("cantidad <= 3")
    suffix = f" WHERE {' AND '.join(report_filters)}" if report_filters else ""
    rows = database.execute(f"{query}{suffix} ORDER BY fecha DESC, id DESC" if report_name not in {"disponibilidad", "inventario-bajo"} else f"{query}{suffix} ORDER BY cantidad, local", tuple(report_params)).fetchall()
    return columns, [[row[column] for column in columns] for row in rows]


def specialized_xlsx(columns: list[str], rows: list[list]) -> bytes:
    def escape(value) -> str:
        return (str(value if value is not None else "").replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;"))
    cells = []
    for row_number, row in enumerate([columns, *rows], 1):
        values = "".join(f'<c r="{chr(65 + index)}{row_number}" t="inlineStr"><is><t>{escape(value)}</t></is></c>' for index, value in enumerate(row))
        cells.append(f"<row r=\"{row_number}\">{values}</row>")
    worksheet = f'<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>{"".join(cells)}</sheetData></worksheet>'
    content_types = '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'
    workbook = '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Reporte" sheetId="1" r:id="rId1"/></sheets></workbook>'
    relationships = '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'
    package_relationships = '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'
    output = io.BytesIO()
    with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("[Content_Types].xml", content_types)
        archive.writestr("_rels/.rels", package_relationships)
        archive.writestr("xl/workbook.xml", workbook)
        archive.writestr("xl/_rels/workbook.xml.rels", relationships)
        archive.writestr("xl/worksheets/sheet1.xml", worksheet)
    return output.getvalue()


def enforce_user_store(handler: "AppHandler", store_id: str) -> None:
    user = authenticated_user(handler)
    assigned_store = str(user["store_id"] or "") if user else ""
    if assigned_store and normalize_role(user.get("role")) != "ADMINISTRADOR" and assigned_store != str(store_id):
        raise ValueError("El usuario no puede operar en este local")


def sync_catalog_state(database: sqlite3.Connection, tenant: str, state: dict) -> None:
    for store in state.get("stores", []):
        if not isinstance(store, dict) or not store.get("id") or not store.get("name"):
            continue
        database.execute("INSERT INTO stores (id, tenant_id, code, name, address, phone, active) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET code=excluded.code, name=excluded.name, address=excluded.address, phone=excluded.phone, active=excluded.active", (str(store["id"]), tenant, str(store.get("code") or store["id"]), str(store["name"]), str(store.get("address") or ""), str(store.get("phone") or ""), 0 if store.get("status") == "Inactivo" else 1))
    for product in state.get("products", []):
        if not isinstance(product, dict) or not product.get("id") or not product.get("name"):
            continue
        database.execute("INSERT INTO products (id, tenant_id, code, name, reference, barcode, category, cost, sale_price, minimum_price, tax_rate, active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET code=excluded.code, name=excluded.name, reference=excluded.reference, barcode=excluded.barcode, category=excluded.category, cost=excluded.cost, sale_price=excluded.sale_price, minimum_price=excluded.minimum_price, tax_rate=excluded.tax_rate, active=excluded.active", (str(product["id"]), tenant, str(product.get("code") or product["id"]), str(product["name"]), str(product.get("reference") or ""), str(product.get("barcode") or ""), str(product.get("category") or product.get("categoryName") or ""), float(product.get("cost") or 0), float(product.get("salePrice") or product.get("price") or 0), float(product.get("minimumPrice") or 0), float(product.get("iva") or 0), 0 if product.get("active") is False else 1))
    for row in state.get("inventoryByStore", []):
        if not isinstance(row, dict) or not row.get("productId") or not row.get("storeId"):
            continue
        database.execute("INSERT INTO inventory (tenant_id, product_id, store_id, quantity, reserved_quantity, minimum_quantity) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(tenant_id, product_id, store_id) DO UPDATE SET quantity=excluded.quantity, reserved_quantity=excluded.reserved_quantity, minimum_quantity=excluded.minimum_quantity, updated_at=CURRENT_TIMESTAMP", (tenant, str(row["productId"]), str(row["storeId"]), float(row.get("quantity") or 0), float(row.get("reservedQuantity") or row.get("reservedStock") or 0), float(row.get("minimum") or row.get("minimumStock") or 0)))
    for collection in DOMAIN_COLLECTIONS:
        items = state.get(collection)
        if not isinstance(items, list):
            continue
        for item in items:
            if isinstance(item, dict) and item.get("id"):
                database.execute("INSERT INTO domain_records (tenant_id, collection, id, data_json) VALUES (?, ?, ?, ?) ON CONFLICT(tenant_id, collection, id) DO UPDATE SET data_json=excluded.data_json, updated_at=CURRENT_TIMESTAMP", (tenant, collection, str(item["id"]), json.dumps(item, ensure_ascii=False, separators=(",", ":"))))


def _shared_catalog(database: _PostgresConnection) -> dict:
    """Lee catalogo, existencias y ventas desde el esquema operativo del bot."""
    stores = [
        {"id": row["nombre"], "code": str(row["id"]), "name": row["nombre"], "address": row["direccion"] or "", "phone": row["telefono"] or "", "active": str(row["activo"] or "SI").upper() != "NO"}
        for row in database.execute("SELECT id, nombre, activo, direccion, telefono FROM locales ORDER BY nombre").fetchall()
    ]
    products = [
        {"id": str(row["codigo"]).strip(), "code": str(row["codigo"]).strip(), "name": row["nombre_producto"], "reference": "", "barcode": "", "category": product_category(row["nombre_producto"]), "categoryName": product_category(row["nombre_producto"]), "cost": row["precio_compra"] or 0, "salePrice": row["precio_venta"] or 0, "minimumPrice": row["precio_minimo"] or 0, "taxRate": 0, "minimum": 3, "minStock": 3, "minimumStock": 3, "active": str(row["activo"] or "SI").upper() != "NO"}
                for row in database.execute("""SELECT BTRIM(p.codigo) AS codigo, p.nombre_producto, p.precio_compra,
                                     COALESCE(NULLIF(p.precio_venta, 0), latest.precio_unitario, 0) AS precio_venta,
                                     p.precio_minimo, p.activo
                                     FROM productos p
                                     LEFT JOIN (
                                         SELECT DISTINCT ON (BTRIM(mp.codigo))
                                                BTRIM(mp.codigo) AS codigo, mp.precio_unitario
                                         FROM movimiento_productos mp
                                         JOIN movimientos m ON m.id = mp.movimiento_id
                                         WHERE UPPER(COALESCE(m.tipo, '')) = 'VENTA'
                                           AND COALESCE(mp.precio_unitario, 0) > 0
                                         ORDER BY BTRIM(mp.codigo), m.fecha DESC, m.id DESC
                                     ) latest ON latest.codigo = BTRIM(p.codigo)
                                     ORDER BY p.nombre_producto""").fetchall()
    ]
    inventory_rows = database.execute(
        "SELECT BTRIM(local) AS local, BTRIM(codigo) AS codigo, SUM(cantidad) AS cantidad FROM inventarios GROUP BY BTRIM(local), BTRIM(codigo) ORDER BY local, codigo"
    ).fetchall()
    inventory_by_key = {
        (str(row["local"]), str(row["codigo"])): float(row["cantidad"] or 0)
        for row in inventory_rows
    }
    inventory = [
        {"productId": product_id, "storeId": store_id, "quantity": quantity, "reservedQuantity": 0, "minimumQuantity": 3}
        for (store_id, product_id), quantity in sorted(inventory_by_key.items())
    ]
    sales_by_id = {}
    rows = database.execute(
        """
        SELECT m.id, m.fecha, COALESCE(m.local_origen, l.nombre) AS local, m.vendedor, m.cliente, m.telefono,
               m.factura, m.metodo_pago, m.estado, mp.codigo, mp.descripcion, mp.cantidad,
               mp.precio_unitario, mp.precio_total
        FROM movimientos m
        LEFT JOIN locales l ON l.id = m.local_id
        JOIN movimiento_productos mp ON mp.movimiento_id = m.id
        WHERE UPPER(COALESCE(m.tipo, '')) = 'VENTA'
        ORDER BY m.fecha
        """
    ).fetchall()
    for row in rows:
        historical_no_stock = str(row["estado"] or "").upper() == "VENTA_NO_REGISTRADA"
        sale = sales_by_id.setdefault(row["id"], {"id": row["id"], "storeId": row["local"], "customerId": row["cliente"], "customer": row["cliente"], "phone": row["telefono"] or "", "invoiceNumber": row["factura"], "paymentMethod": row["metodo_pago"], "date": row["fecha"], "vendedor": row["vendedor"] or "", "status": "VENTA_NO_REGISTRADA" if historical_no_stock else "Completada", "historicalNoStock": historical_no_stock, "inventoryEffect": not historical_no_stock, "total": 0, "items": []})
        sale["total"] += float(row["precio_total"] or 0)
        sale["items"].append({"productId": row["codigo"], "quantity": row["cantidad"], "unitPrice": row["precio_unitario"], "price": row["precio_unitario"], "name": row["descripcion"]})
    return {"stores": stores, "products": products, "inventory": inventory, "sales": list(sales_by_id.values())}


def _with_frontend_aliases(row: dict) -> dict:
    """Conserva nombres SQL y agrega aliases camelCase usados por la SPA."""
    result = dict(row)
    for key, value in row.items():
        if "_" in key:
            parts = key.split("_")
            result[parts[0] + "".join(part[:1].upper() + part[1:] for part in parts[1:])] = value

    aliases = {
        "storeId": row.get("storeId") or row.get("local") or row.get("local_id") or row.get("store_id"),
        "status": row.get("status") or row.get("estado") or row.get("state"),
        "customer": row.get("customer") or row.get("cliente") or row.get("customer_name") or row.get("nombre_cliente"),
        "customerName": row.get("customerName") or row.get("customer") or row.get("cliente") or row.get("customer_name") or row.get("nombre_cliente"),
        "productId": row.get("productId") or row.get("codigo") or row.get("product") or row.get("producto") or row.get("product_id"),
        "productName": row.get("productName") or row.get("product_name") or row.get("nombre_producto") or row.get("name") or row.get("codigo") or row.get("producto") or row.get("product") or row.get("descripcion"),
        "invoiceNumber": row.get("invoiceNumber") or row.get("factura") or row.get("invoice") or row.get("numero_factura"),
        "amount": row.get("amount") if row.get("amount") is not None else row.get("precio_total") if row.get("precio_total") is not None else row.get("valor_total") if row.get("valor_total") is not None else row.get("monto") if row.get("monto") is not None else row.get("total"),
        "total": row.get("total") if row.get("total") is not None else row.get("precio_total") if row.get("precio_total") is not None else row.get("valor_total") if row.get("valor_total") is not None else row.get("monto") if row.get("monto") is not None else row.get("amount"),
    }
    for key, value in aliases.items():
        if value is not None and key not in result:
            result[key] = value
    return result


def _app_user_is_active(value: object) -> bool:
    if value is None or value == "":
        return True
    if isinstance(value, str):
        return value.strip().upper() not in {"0", "FALSE", "NO", "INACTIVO", "INACTIVE"}
    return bool(value)


def _shared_app_user_items(database: _PostgresConnection) -> list[dict]:
    columns = database.execute(
        "SELECT table_name, column_name, data_type FROM information_schema.columns "
        "WHERE table_schema = 'public' AND table_name IN ('empleados', 'administradores')"
    ).fetchall()
    schema: dict[str, dict[str, str]] = {}
    for row in columns:
        schema.setdefault(row["table_name"], {})[row["column_name"]] = row["data_type"]

    users = []
    for table_name in ("empleados", "administradores"):
        table_columns = schema.get(table_name, {})
        if not table_columns:
            continue
        rows = database.execute(f"SELECT * FROM {table_name} ORDER BY 1").fetchall()
        id_column = next((name for name in ("id_telegram", "telegram_id") if name in table_columns), None)
        if not id_column:
            continue
        for row in rows:
            item = dict(row)
            telegram_id = str(item.get(id_column) or "").strip()
            if not telegram_id:
                continue
            raw_active = item.get("active")
            if raw_active is None:
                raw_active = item.get("activo")
            active = _app_user_is_active(raw_active)
            name = str(item.get("display_name") or item.get("nombre") or item.get("name") or telegram_id).strip()
            role = str(item.get("role") or item.get("rol") or ("ADMINISTRADOR" if table_name == "administradores" else "VENDEDOR")).strip().upper()
            users.append({
                **_with_frontend_aliases(item),
                "id": telegram_id,
                "id_telegram": telegram_id,
                "telegramId": telegram_id,
                "name": name,
                "displayName": name,
                "role": role,
                "storeId": item.get("store_id") or item.get("local_asignado") or "",
                "active": active,
                "status": "Activo" if active else "Inactivo",
                "appSource": table_name,
            })
    return users


def _sync_shared_app_user(database: _PostgresConnection, telegram_id: str | None, active: bool, display_name: str, role: str, store_id: str | None) -> bool:
    if not telegram_id:
        return False
    columns = database.execute(
        "SELECT table_name, column_name, data_type FROM information_schema.columns "
        "WHERE table_schema = 'public' AND table_name IN ('empleados', 'administradores')"
    ).fetchall()
    schema: dict[str, dict[str, str]] = {}
    for row in columns:
        schema.setdefault(row["table_name"], {})[row["column_name"]] = row["data_type"]

    updated = False
    for table_name in ("empleados", "administradores"):
        table_columns = schema.get(table_name, {})
        id_column = next((name for name in ("id_telegram", "telegram_id") if name in table_columns), None)
        if not id_column:
            continue
        values = {}
        active_column = "active" if "active" in table_columns else "activo" if "activo" in table_columns else None
        if active_column:
            active_type = table_columns[active_column]
            if active_type == "boolean":
                values[active_column] = active
            elif active_type in {"smallint", "integer", "bigint"}:
                values[active_column] = 1 if active else 0
            else:
                values[active_column] = "SI" if active else "NO"
        name_column = next((name for name in ("display_name", "nombre", "name") if name in table_columns), None)
        role_column = next((name for name in ("role", "rol") if name in table_columns), None)
        store_column = next((name for name in ("store_id", "local_asignado") if name in table_columns), None)
        if name_column:
            values[name_column] = display_name
        if role_column:
            values[role_column] = role
        if store_column:
            values[store_column] = store_id or ""
        if values:
            assignments = ", ".join(f"{column} = %s" for column in values)
            result = database.execute(
                f"UPDATE {table_name} SET {assignments} WHERE {id_column} = %s",
                (*values.values(), telegram_id),
            )
            updated = updated or getattr(result, "rowcount", 0) > 0
    return updated


def normalize_apartado_detail_edits(items: list[dict]) -> tuple[list[dict], Decimal]:
    if not isinstance(items, list) or not items:
        raise ValueError("El apartado debe conservar al menos un producto.")
    normalized = []
    seen_ids = set()
    total = Decimal("0")
    for item in items:
        try:
            detail_id = int(item.get("id"))
        except (TypeError, ValueError):
            raise ValueError("Uno de los productos del apartado no tiene un identificador valido.") from None
        if detail_id <= 0 or detail_id in seen_ids:
            raise ValueError("Los productos del apartado contienen identificadores invalidos o repetidos.")
        seen_ids.add(detail_id)
        if item.get("remove") is True:
            normalized.append({"id": detail_id, "remove": True})
            continue
        code = str(item.get("code") or "").strip()
        product = str(item.get("product") or "").strip()
        try:
            raw_quantity = Decimal(str(item.get("quantity")))
            unit_price = Decimal(str(item.get("unitPrice")))
        except (TypeError, ValueError, ArithmeticError):
            raise ValueError("Cantidad y valor unitario deben ser numeros validos.") from None
        if not raw_quantity.is_finite() or raw_quantity != raw_quantity.to_integral_value():
            raise ValueError("La cantidad debe ser un numero entero positivo.")
        quantity = int(raw_quantity)
        if not code or not product or quantity <= 0 or not unit_price.is_finite() or unit_price < 0:
            raise ValueError("Cada producto requiere codigo, nombre, cantidad positiva y valor unitario valido.")
        subtotal = unit_price * quantity
        total += subtotal
        normalized.append({
            "id": detail_id,
            "remove": False,
            "code": code,
            "product": product,
            "quantity": quantity,
            "unitPrice": unit_price,
            "subtotal": subtotal,
        })
    if not any(not item["remove"] for item in normalized):
        raise ValueError("El apartado debe conservar al menos un producto.")
    return normalized, total


def update_shared_apartado(database, payload: dict) -> dict:
    record_id = str(payload.get("id", "")).strip()
    if not record_id:
        raise ValueError("El apartado requiere un identificador")
    apartado = database.execute(
        "SELECT id, valor_pagado, estado FROM apartados WHERE id = %s FOR UPDATE",
        (record_id,),
    ).fetchone()
    if not apartado:
        raise ValueError("No se encontro el apartado en PostgreSQL")
    details = database.execute(
        "SELECT id FROM apartado_detalles WHERE apartado_id = %s ORDER BY id FOR UPDATE",
        (apartado["id"],),
    ).fetchall()
    edits, new_total = normalize_apartado_detail_edits(payload.get("items"))
    existing_ids = {int(row["id"]) for row in details}
    edited_ids = {item["id"] for item in edits}
    if edited_ids != existing_ids:
        raise ValueError("Los productos del apartado cambiaron. Recarga la pagina e intenta de nuevo.")
    paid = Decimal(str(apartado["valor_pagado"] or 0))
    if new_total < paid:
        raise ValueError("El nuevo total no puede ser menor que el valor ya pagado.")
    for item in edits:
        if item["remove"]:
            database.execute(
                "DELETE FROM apartado_detalles WHERE id = %s AND apartado_id = %s",
                (item["id"], apartado["id"]),
            )
        else:
            database.execute(
                """UPDATE apartado_detalles
                   SET codigo = %s, producto = %s, cantidad = %s,
                       valor_unitario = %s, subtotal = %s
                   WHERE id = %s AND apartado_id = %s""",
                (item["code"], item["product"], item["quantity"], item["unitPrice"], item["subtotal"], item["id"], apartado["id"]),
            )
    balance = new_total - paid
    requested_status = str(payload.get("status") or apartado["estado"] or "PENDIENTE").strip().upper()
    if requested_status == "PAGADO" and balance > 0:
        requested_status = "PENDIENTE"
    elif balance == 0 and requested_status not in {"ENTREGADO", "CANCELADO", "ANULADO"}:
        requested_status = "PAGADO"
    database.execute(
        """UPDATE apartados
           SET cliente_nombre = %s, cliente = %s, cliente_telefono = %s,
               telefono = %s, direccion = %s, valor_total = %s,
               saldo_pendiente = %s, estado = %s, actualizado_en = CURRENT_TIMESTAMP
           WHERE id = %s""",
        (
            str(payload.get("customer") or "").strip(),
            str(payload.get("customer") or "").strip(),
            str(payload.get("phone") or "").strip(),
            str(payload.get("phone") or "").strip(),
            str(payload.get("address") or "").strip(),
            new_total,
            balance,
            requested_status,
            apartado["id"],
        ),
    )
    return {"ok": True, "id": record_id, "total": new_total, "paid": paid, "balance": balance, "status": requested_status}


def _shared_domain_items(database: _PostgresConnection, collection: str) -> list[dict] | None:
    """Convierte tablas operativas del bot al contrato de colecciones del ERP."""
    canonical_customers = []
    if collection == "users":
        return _shared_app_user_items(database)
    table_map = {
        "users": "empleados",
        "roles": "roles",
        "expenses": "gastos",
        "fuelRecords": "gasolina",
        "entries": "entradas",
        "exits": "salidas",
        "sistecredito": "sistecredito",
        "returns": "devoluciones",
        "stockCounts": "conteo_fisico",
        "credits": "creditos",
        "apartados": "apartados",
        "auditLog": "bitacora",
        "companySettings": "configuracion",
        "inventoryMovements": "movimientos",
        "transfers": "traslados",
        "installments": "abonos_creditos",
        "payments": "abonos_creditos",
    }
    if collection == "customers":
        canonical = database.execute(
            "SELECT COALESCE(NULLIF(external_id, ''), 'CLI-' || id::text) AS id, nombre AS name, COALESCE(documento, '') AS document, telefono AS phone, email, estado AS status FROM clientes WHERE tenant_id = %s ORDER BY nombre",
            (DEFAULT_TENANT,),
        ).fetchall()
        canonical_customers = [_with_frontend_aliases(dict(row)) for row in canonical]

        def table_columns(table_name: str) -> set[str]:
            return {
                row["column_name"]
                for row in database.execute(
                    "SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = %s",
                    (table_name,),
                ).fetchall()
            }

        def field_expression(alias: str, columns: set[str], candidates: tuple[str, ...]) -> str:
            available = [f"NULLIF(BTRIM(COALESCE({alias}.{column}::text, '')), '')" for column in candidates if column in columns]
            return "COALESCE(" + ", ".join(available + ["''"]) + ")"

        source_specs = (("movimientos", "m"), ("apartados", "a"), ("creditos", "c"))
        source_queries = []
        for table_name, alias in source_specs:
            columns = table_columns(table_name)
            name = field_expression(alias, columns, ("cliente", "cliente_nombre", "nombre_cliente", "customer", "customer_name"))
            phone = field_expression(alias, columns, ("telefono", "cliente_telefono", "phone", "customer_phone"))
            document = field_expression(alias, columns, ("documento", "cliente_documento", "document", "customer_document"))
            source_queries.append(
                f"SELECT {name} AS id, {name} AS name, {name} AS customer, {phone} AS phone, {document} AS document FROM {table_name} {alias} WHERE {name} <> ''"
            )
        query = "SELECT DISTINCT name, document, phone, customer, id FROM (" + " UNION ALL ".join(source_queries) + ") AS customer_sources ORDER BY name"
    elif collection == "inventoryMovements":
        query = """
            SELECT m.id, m.fecha, m.tipo, m.estado, m.local_origen, m.local_destino,
                   m.empleado, m.referencia, m.observacion, mp.codigo,
                   mp.descripcion, mp.cantidad, mp.precio_unitario, mp.precio_total,
                   mp.entrada, mp.salida
            FROM movimientos m
            LEFT JOIN movimiento_productos mp ON mp.movimiento_id = m.id
            ORDER BY m.fecha DESC, m.id DESC
        """
    elif collection == "entries":
        query = """
            SELECT m.id, m.fecha AS created_at, m.estado, m.local_origen AS local,
                   m.empleado AS supplier_name, m.vendedor, m.factura,
                   m.referencia, m.observacion, COALESCE(SUM(mp.precio_total), 0) AS total
            FROM movimientos m
            LEFT JOIN movimiento_productos mp ON mp.movimiento_id = m.id
            WHERE UPPER(COALESCE(m.tipo, '')) = 'ENTRADA'
            GROUP BY m.id, m.fecha, m.estado, m.local_origen, m.empleado,
                     m.vendedor, m.factura, m.referencia, m.observacion
            ORDER BY m.fecha DESC, m.id DESC
        """
    elif collection == "payments":
        query = """
            SELECT id_abono AS id, credito_id, NULL::integer AS apartado_id,
                   'CREDITO'::text AS tipo_abono, fecha, usuario, vendedor, local,
                   valor_abono, saldo_anterior, saldo_nuevo, metodo_pago,
                   observacion, numero_recibo
            FROM abonos_creditos
            UNION ALL
            SELECT id_abono AS id, NULL::integer AS credito_id, apartado_id,
                   'APARTADO'::text AS tipo_abono, fecha, usuario,
                   vendedor, local, valor_abono, saldo_anterior, saldo_nuevo,
                   metodo_pago, observacion, numero_recibo
            FROM abonos_apartados
            ORDER BY fecha DESC
        """
    elif collection == "movementEdits":
        query = """
            SELECT id, movimiento_id, detalle_id, campo, valor_anterior,
                   valor_nuevo, tipo_movimiento, estado_movimiento,
                   local_origen, local_destino, codigo_antiguo, codigo_nuevo,
                   producto_anterior, producto_nuevo, cantidad_anterior,
                   cantidad_nueva, precio_anterior, precio_nuevo, diferencia,
                   inventario_antes, inventario_despues, motivo, administrador,
                   fecha
            FROM movimiento_ediciones
            ORDER BY fecha DESC, id DESC
        """
    elif collection == "installments":
        query = "SELECT id_abono AS id, credito_id, fecha, usuario, vendedor, local, valor_abono, saldo_anterior, saldo_nuevo, metodo_pago, observacion, numero_recibo FROM abonos_creditos ORDER BY fecha DESC"
    elif collection == "warranties":
        query = """
            SELECT id, fecha,
                   COALESCE(local_origen, local_recibido) AS local,
                   COALESCE(codigo, codigo_recibido) AS codigo,
                   cliente, cantidad, estado, descripcion,
                   factura, vendedor AS usuario,
                   tipo_recibido AS tipo, observacion AS referencia,
                   observacion, NULL::numeric AS precio_unitario,
                   NULL::numeric AS precio_total,
                   NULL::text AS tipo_garantia,
                   NULL::numeric AS costo,
                   NULL::text AS numero_serie,
                   fecha_recibido AS fecharecepcion
            FROM garantias
            ORDER BY fecha DESC, id DESC
        """
    elif collection == "damagedStock":
        query = """
            SELECT id, fecha,
                   COALESCE(local_origen, local_recibido) AS local,
                   COALESCE(codigo, codigo_recibido) AS codigo,
                   cliente, cantidad, estado, descripcion,
                   factura, vendedor AS usuario,
                   tipo_recibido AS tipo, observacion AS referencia,
                   observacion, NULL::numeric AS precio_unitario,
                   NULL::numeric AS precio_total,
                   NULL::text AS tipo_garantia,
                   NULL::numeric AS costo,
                   NULL::text AS numero_serie,
                   fecha_recibido AS fecharecepcion
            FROM garantias
            WHERE UPPER(COALESCE(estado, '')) IN ('PENDIENTE', 'EN_ESPERA', 'RECIBIDO', 'RECIBIDA', 'REPARADA')
            ORDER BY fecha DESC, id DESC
        """
    elif collection == "paymentMethods":
        query = "SELECT DISTINCT metodo_pago AS name FROM movimientos WHERE NULLIF(BTRIM(COALESCE(metodo_pago, '')), '') IS NOT NULL ORDER BY name"
    elif collection == "credits":
        credit_columns = {
            row["column_name"]
            for row in database.execute(
                "SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'creditos'"
            ).fetchall()
        }
        customer_candidates = [
            f"NULLIF(BTRIM(COALESCE(c.{column}::text, '')), '')"
            for column in ("cliente", "cliente_nombre", "nombre_cliente", "customer", "customer_name")
            if column in credit_columns
        ]
        customer_expression = "COALESCE(" + ", ".join(customer_candidates + ["''"]) + ")"
        initial_columns = [f"c.{column}" for column in ("abono_inicial", "cuota_inicial") if column in credit_columns]
        initial_expression = "COALESCE(" + ", ".join(initial_columns + ["0"]) + ")"
        balance_expression = "COALESCE(c.saldo_pendiente, 0)" if "saldo_pendiente" in credit_columns else "0"
        total_columns = [f"c.{column}" for column in ("total", "valor_total") if column in credit_columns]
        total_expression = (
            "COALESCE(" + ", ".join(total_columns + [f"({initial_expression} + {balance_expression})"]) + ")"
        )
        sale_id_column = next((column for column in ("movimiento_id", "venta_id", "sale_id") if column in credit_columns), None)
        sale_id_expression = f"c.{sale_id_column}" if sale_id_column else "NULL::text"
        invoice_column = next((column for column in ("factura", "numero_factura", "invoice_number") if column in credit_columns), None)
        invoice_expression = f"c.{invoice_column}" if invoice_column else "NULL::text"
        date_column = next((column for column in ("creado_en", "fecha", "created_at") if column in credit_columns), "id")
        query = f"""
            SELECT c.*, {total_expression} AS total, {initial_expression} AS initial,
                   {customer_expression} AS customer, {sale_id_expression} AS sale_id,
                   {invoice_expression} AS invoice_number
            FROM creditos c
            ORDER BY c.{date_column} DESC NULLS LAST, c.id DESC
        """
    elif collection == "transfers":
        query = """
            SELECT m.id, m.fecha, m.local_origen, m.local_destino, m.vendedor,
                   m.estado, m.observacion, mp.codigo, mp.descripcion, mp.cantidad
            FROM movimientos m
            LEFT JOIN movimiento_productos mp ON mp.movimiento_id = m.id
            WHERE UPPER(COALESCE(m.tipo, '')) = 'TRASLADO'
            ORDER BY m.fecha DESC, m.id DESC, mp.id
        """
    elif collection in table_map:
        query = f"SELECT * FROM {table_map[collection]} ORDER BY 1 DESC"
    else:
        return None
    try:
        rows = database.execute(query).fetchall()
        if collection == "transfers":
            grouped = {}
            for row in rows:
                key = str(row["id"])
                transfer = grouped.setdefault(key, {
                    "id": f"PG-TRA-{key}", "sourceId": row["id"],
                    "originStoreId": row["local_origen"] or "",
                    "destinationStoreId": row["local_destino"] or "",
                    "createdAt": row["fecha"], "createdBy": row["vendedor"] or "",
                    "status": "RECIBIDO" if str(row["estado"] or "").upper() == "COMPLETADO" else str(row["estado"] or "PENDIENTE").upper(),
                    "notes": row["observacion"] or "", "items": [],
                })
                if row["codigo"]:
                    transfer["items"].append({"productId": row["codigo"], "name": row["descripcion"] or row["codigo"], "quantity": row["cantidad"] or 0})
            items = list(grouped.values())
        else:
            items = [_with_frontend_aliases(dict(row)) for row in rows]
        if collection == "customers":
            merged = {}
            for item in canonical_customers + items:
                name = str(item.get("name") or item.get("customer") or "").strip()
                key = name.casefold()
                if key:
                    merged.setdefault(key, item)
            items = sorted(merged.values(), key=lambda item: str(item.get("name") or item.get("customer") or "").casefold())
        if collection == "credits":
            stored = database.execute(
                "SELECT data_json FROM domain_records WHERE tenant_id = %s AND collection = %s ORDER BY created_at",
                (DEFAULT_TENANT, collection),
            ).fetchall()
            existing_ids = {str(item.get("id") or "") for item in items if item.get("id") is not None}
            for row in stored:
                payload = row[0] if isinstance(row, (tuple, list)) else row.get("data_json")
                if not payload:
                    continue
                item = json.loads(payload)
                item_id = str(item.get("id") or "")
                if not item_id or item_id in existing_ids:
                    continue
                items.append(_with_frontend_aliases(item))
        if collection == "customers":
            credit_columns = {
                row["column_name"]
                for row in database.execute(
                    "SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'creditos'"
                ).fetchall()
            }
            name_columns = [column for column in ("cliente", "cliente_nombre", "nombre_cliente", "customer", "customer_name") if column in credit_columns]
            if name_columns:
                name_expression = "COALESCE(" + ", ".join(f"c.{column}::text" for column in name_columns) + ", '')"
                balance_columns = [column for column in ("saldo_pendiente", "saldo", "saldo_restante", "saldo_actual") if column in credit_columns]
                balance_expression = "COALESCE(" + ", ".join(f"c.{column}" for column in balance_columns) + ", 0)" if balance_columns else "0"
                credit_rows = database.execute(f"SELECT {name_expression} AS customer, {balance_expression} AS balance FROM creditos c").fetchall()
                balances = {}
                for row in credit_rows:
                    key = str(row["customer"] or "").strip().lower()
                    if key:
                        balances[key] = balances.get(key, 0) + max(0, float(row["balance"] or 0))
                for item in items:
                    item["balance"] = balances.get(str(item.get("name") or item.get("customer") or "").strip().lower(), 0)
        if collection == "transfers":
            stored = database.execute(
                "SELECT data_json FROM domain_records WHERE tenant_id = %s AND collection = %s ORDER BY created_at",
                (DEFAULT_TENANT, collection),
            ).fetchall()
            existing_ids = {str(item.get("id")) for item in items}
            items.extend(
                json.loads(row[0])
                for row in stored
                if str(json.loads(row[0]).get("id")) not in existing_ids
            )
        if collection == "credits":
            for item in items:
                sale_id = item.get("sale_id") or item.get("saleId") or item.get("venta_id") or item.get("ventaId")
                if not sale_id:
                    continue
                item["saleId"] = str(sale_id)
                item["invoiceNumber"] = item.get("invoice_number") or item.get("factura") or ""
                item["saleDate"] = item.get("fecha") or item.get("creado_en") or ""
                if sale_id_column == "movimiento_id":
                    lines = database.execute(
                        """
                        SELECT codigo, descripcion, cantidad, precio_unitario, precio_total
                        FROM movimiento_productos WHERE movimiento_id = %s ORDER BY codigo
                        """,
                        (sale_id,),
                    ).fetchall()
                elif sale_id_column == "venta_id":
                    lines = database.execute(
                        """
                        SELECT producto_nombre AS descripcion, cantidad, valor_unitario AS precio_unitario,
                               subtotal AS precio_total, '' AS codigo
                        FROM ventas_detalles WHERE venta_id = %s ORDER BY id
                        """,
                        (sale_id,),
                    ).fetchall()
                else:
                    lines = []
                item["items"] = [
                    {
                        "productId": str(line["codigo"] or ""),
                        "name": line["descripcion"] or line["codigo"] or "Producto",
                        "quantity": line["cantidad"] or 0,
                        "unitPrice": line["precio_unitario"] or 0,
                        "subtotal": line["precio_total"] or 0,
                    }
                    for line in lines
                ]
        if collection == "apartados":
            details = database.execute(
                """SELECT id, apartado_id, codigo, producto, cantidad, valor_unitario, subtotal
                   FROM apartado_detalles ORDER BY apartado_id, id"""
            ).fetchall()
            details_by_apartado = {}
            for line in details:
                details_by_apartado.setdefault(str(line["apartado_id"]), []).append({
                    "id": line["id"],
                    "productId": str(line["codigo"] or ""),
                    "code": str(line["codigo"] or ""),
                    "name": str(line["producto"] or line["codigo"] or "Producto"),
                    "product": str(line["producto"] or line["codigo"] or "Producto"),
                    "quantity": line["cantidad"] or 0,
                    "unitPrice": line["valor_unitario"] or 0,
                    "subtotal": line["subtotal"] or 0,
                })
            for item in items:
                item["items"] = details_by_apartado.get(str(item["id"]), [])
        if collection == "entries":
            for item in items:
                lines = database.execute(
                    "SELECT codigo, descripcion, cantidad, precio_unitario, precio_total, entrada, salida FROM movimiento_productos WHERE movimiento_id = %s ORDER BY codigo",
                    (item["id"],),
                ).fetchall()
                item["items"] = [
                    {
                        "productId": str(line["codigo"] or ""),
                        "name": str(line["descripcion"] or line["codigo"] or "Producto"),
                        "quantity": line["cantidad"] or 0,
                        "unitCost": line["precio_unitario"] or 0,
                        "price": line["precio_unitario"] or 0,
                        "subtotal": line["precio_total"] or 0,
                        "entrada": line["entrada"] or 0,
                        "salida": line["salida"] or 0,
                    }
                    for line in lines
                ]
        return items
    except Exception as error:
        database.rollback()
        print(f"[ERP] Coleccion compartida no disponible ({collection}): {error}")
        return canonical_customers if collection == "customers" else []


def _shared_state(database: _PostgresConnection, bootstrap: bool = False) -> dict:
    catalog = _shared_catalog(database)
    state = {
        **catalog,
        "inventoryByStore": catalog["inventory"],
        "demoMode": False,
    }
    if bootstrap:
        stored_state = database.execute(
            "SELECT state_json FROM tenant_states WHERE tenant_id = %s",
            (DEFAULT_TENANT,),
        ).fetchone()
        if stored_state:
            saved = json.loads(stored_state["state_json"])
            if isinstance(saved, dict):
                for collection, items in saved.items():
                    if collection not in BOOTSTRAP_REMOTE_COLLECTIONS and collection not in state and collection != "demoMode":
                        state[collection] = items
        return state
    for collection in DOMAIN_COLLECTIONS | {"users", "roles", "expenses", "fuelRecords", "entries", "exits", "sistecredito", "auditLog", "inventoryMovements", "transfers", "installments", "payments", "movementEdits", "customers", "paymentMethods"}:
        items = _shared_domain_items(database, collection)
        if items is not None:
            state[collection] = items
    stored_state = database.execute("SELECT state_json FROM tenant_states WHERE tenant_id = %s", (DEFAULT_TENANT,)).fetchone()
    if stored_state:
        saved = json.loads(stored_state["state_json"])
        if isinstance(saved.get("notifications"), list):
            state["notifications"] = saved["notifications"]
    return state

def report_domain_items(database: _PostgresConnection, collection: str, current_tenant: str) -> list[dict]:
    if _postgres_enabled() and current_tenant == DEFAULT_TENANT:
        shared_items = _shared_domain_items(database, collection)
        if shared_items is not None:
            return shared_items
    rows = database.execute("SELECT data_json FROM domain_records WHERE tenant_id = ? AND collection = ? ORDER BY created_at", (current_tenant, collection)).fetchall()
    return [json.loads(row[0]) for row in rows]


def _ensure_app_modules_available() -> None:
    app_root = ROOT.parent / "FAMIMUEBLES APP"
    if app_root.exists():
        for module_root in (app_root, app_root / "servicios"):
            module_root_str = str(module_root)
            if module_root_str not in sys.path:
                sys.path.insert(0, module_root_str)


def _create_shared_credit_record(database: _PostgresConnection, payload: dict, movement_id: int, user: dict, store_id: str, invoice_number: str, total_amount: int) -> dict | None:
    payment_method = str(payload.get("paymentMethod", "") or "").strip().lower()
    if "siste" in payment_method:
        return None
    if "credito" not in payment_method and "crédito" not in payment_method and "credit" not in payment_method:
        return None

    initial_amount = int(float(payload.get("creditInitial", 0) or 0))
    if initial_amount < 0 or total_amount < 0:
        raise ValueError("La cuota inicial y el total deben ser valores validos")
    if initial_amount > total_amount:
        raise ValueError("La cuota inicial no puede superar el total")

    customer = str(payload.get("customer") or payload.get("customerId") or "Cliente contado").strip() or "Cliente contado"
    seller = str(user.get("username") or user.get("id") or "ERP").strip() or "ERP"
    creator = str(user.get("id") or user.get("username") or "ERP").strip() or "ERP"
    balance = total_amount - initial_amount
    credit_row = database.execute(
        """INSERT INTO creditos
           (movimiento_id, cliente, documento, telefono, vendedor, total, abono_inicial,
            saldo_pendiente, estado, local, factura, creado_por)
           VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
           RETURNING id""",
        (int(movement_id), customer, str(payload.get("document") or "").strip(), str(payload.get("phone") or "").strip(), seller, total_amount, initial_amount, balance, "PAGADO" if balance == 0 else "PENDIENTE", store_id, invoice_number, creator),
    ).fetchone()
    credit_id = int(credit_row[0])
    if initial_amount > 0:
        database.execute(
            """INSERT INTO abonos_creditos
               (credito_id, usuario, vendedor, local, valor_abono, saldo_anterior,
                saldo_nuevo, metodo_pago, observacion, numero_recibo)
               VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)""",
            (credit_id, creator, seller, store_id, initial_amount, total_amount, balance, str(payload.get("initialPaymentMethod") or "Inicial"), "Abono inicial ERP", invoice_number),
        )
    database.execute(
        """INSERT INTO cuotas_credito
           (credito_id, numero_cuota, fecha_vencimiento, valor_programado, valor_pagado, estado)
           VALUES (%s, 1, CURRENT_DATE + INTERVAL '30 days', %s, %s, %s)
           ON CONFLICT (credito_id, numero_cuota) DO NOTHING""",
        (credit_id, balance, 0, "PAGADA" if balance == 0 else "PENDIENTE"),
    )
    return {"id": credit_id, "total": total_amount, "initial": initial_amount}


def _create_shared_apartado_record(database: _PostgresConnection, payload: dict, user: dict, store_id: str, invoice_number: str, normalized: list[tuple[str, str, int, int]], total_amount: int) -> dict | None:
    payment_method = str(payload.get("paymentMethod", "") or "").strip().lower()
    if "apartado" not in payment_method:
        return None
    if not normalized:
        raise ValueError("El apartado requiere al menos un producto")

    _ensure_app_modules_available()
    from credit_service import crear_apartado

    code, product_name, quantity, unit_price = normalized[0]
    initial_amount = int(float(payload.get("apartadoInitial", 0) or 0))
    user_identifier = str(user.get("id") or user.get("username") or "ERP").strip() or "ERP"
    result = crear_apartado(
        numero_recibo=int(invoice_number),
        local=store_id,
        codigo=code,
        producto=product_name,
        cantidad=quantity,
        cliente=str(payload.get("customer") or payload.get("customerId") or "Cliente contado").strip() or "Cliente contado",
        vendedor=str(user.get("username") or user.get("id") or "ERP").strip() or "ERP",
        total=total_amount,
        abono_inicial=initial_amount,
        usuario_creador=user_identifier,
        documento=str(payload.get("document") or "").strip(),
        telefono=str(payload.get("phone") or "").strip(),
        productos=[{"codigo": item_code, "nombre": name, "cantidad": amount, "precio_unitario": price, "precio_total": amount * price} for item_code, name, amount, price in normalized],
        conn=database._connection,
    )
    return {"id": int(result["id"]), "total": total_amount, "initial": initial_amount}


def resolve_shared_sale_customer(database, payload: dict, current_name: str, current_tenant: str) -> str:
    customer_id = str(
        payload.get("customerId")
        or payload.get("cliente")
        or payload.get("customer")
        or ""
    ).strip()
    if not customer_id:
        return current_name
    customer = database.execute(
        "SELECT nombre FROM clientes WHERE tenant_id = %s AND (external_id = %s OR id::text = %s)",
        (current_tenant, customer_id, customer_id),
    ).fetchone()
    return str(customer["nombre"]) if customer else customer_id


def _sistecredito_sale_amount_record(payload: dict, sale_id: str, sale_date: str, total: int) -> dict | None:
    payment_method = str(payload.get("paymentMethod") or "").strip().lower()
    mixed_payment = "mixt" in payment_method
    if "siste" not in payment_method and not mixed_payment:
        return None
    if mixed_payment and "siste" not in payment_method:
        raise ValueError("El pago mixto debe incluir Sistecrédito")
    raw_amount = payload.get("sistecreditoAmount")
    if not mixed_payment and raw_amount in (None, ""):
        return None
    try:
        amount = float(raw_amount)
    except (TypeError, ValueError):
        raise ValueError("Indica el valor pagado con Sistecrédito") from None
    if not __import__("math").isfinite(amount) or amount <= 0 or amount > total:
        raise ValueError("El valor de Sistecrédito debe ser mayor que cero y no superar el total de la venta")
    if mixed_payment and amount >= total:
        raise ValueError("En un pago mixto debe quedar un valor positivo para el otro medio de pago")
    other_method = str(payload.get("otherPaymentMethod") or "").strip()
    if mixed_payment and other_method not in {"Efectivo", "Transferencia", "Tarjeta"}:
        raise ValueError("Selecciona un medio de pago válido para el valor restante")
    return {
        "id": sale_id,
        "type": "sale_payment",
        "saleId": sale_id,
        "date": sale_date,
        "amount": int(round(amount)),
        "otherPaymentMethod": other_method if mixed_payment else "",
    }


def _update_talonario_for_sale(database, tenant: str, payload: dict) -> dict | None:
    invoice_number = str(payload.get("invoiceNumber") or "").strip()
    try:
        document_number = int(invoice_number)
    except (TypeError, ValueError):
        return None
    if document_number <= 0:
        return None

    talonario_type = "RECIBO" if str(payload.get("documentType") or "").upper() == "RECIBO" else "REMISION"
    rows = database.execute(
        "SELECT id, data_json FROM domain_records WHERE tenant_id = ? AND collection = 'talonarios'",
        (tenant,),
    ).fetchall()
    candidates = []
    for row in rows:
        identifier = row["id"] if isinstance(row, dict) else row[0]
        data_json = row["data_json"] if isinstance(row, dict) else row[1]
        try:
            item = json.loads(data_json) if isinstance(data_json, str) else data_json
            start_number = int(item.get("startNumber"))
            end_number = int(item.get("endNumber"))
        except (AttributeError, TypeError, ValueError, json.JSONDecodeError):
            continue
        if (
            str(item.get("type") or "REMISION").upper() == talonario_type
            and str(item.get("status") or "").upper() == "EN_USO"
            and start_number <= document_number <= end_number
        ):
            candidates.append((start_number, str(identifier), item))
    if not candidates:
        return None

    _, identifier, item = max(candidates, key=lambda candidate: candidate[0])
    if _postgres_enabled():
        row = database.execute(
            "SELECT data_json FROM domain_records WHERE tenant_id = ? AND collection = 'talonarios' AND id = ? FOR UPDATE",
            (tenant, identifier),
        ).fetchone()
        if not row:
            return None
        data_json = row["data_json"] if isinstance(row, dict) else row[0]
        item = json.loads(data_json) if isinstance(data_json, str) else data_json
        try:
            start_number = int(item.get("startNumber"))
            end_number = int(item.get("endNumber"))
        except (AttributeError, TypeError, ValueError):
            return None
        if (
            str(item.get("type") or "REMISION").upper() != talonario_type
            or str(item.get("status") or "").upper() != "EN_USO"
            or not start_number <= document_number <= end_number
        ):
            return None

    try:
        previous_number = int(item.get("currentNumber") or item.get("startNumber"))
    except (TypeError, ValueError):
        previous_number = int(item["startNumber"])
    if document_number > previous_number and "consecutiveBaseline" not in item:
        item["consecutiveBaseline"] = previous_number
    item["currentNumber"] = max(previous_number, document_number)
    serialized = json.dumps(item, ensure_ascii=False, separators=(",", ":"))
    if _postgres_enabled():
        database.execute(
            "UPDATE domain_records SET data_json = ?, version = version + 1, updated_at = CURRENT_TIMESTAMP "
            "WHERE tenant_id = ? AND collection = 'talonarios' AND id = ?",
            (serialized, tenant, identifier),
        )
    else:
        database.execute(
            "UPDATE domain_records SET data_json = ?, updated_at = CURRENT_TIMESTAMP "
            "WHERE tenant_id = ? AND collection = 'talonarios' AND id = ?",
            (serialized, tenant, identifier),
        )
    return item


def _create_shared_sale(database: _PostgresConnection, payload: dict, user: dict, handler: "AppHandler") -> dict:
    """Registra una venta del ERP como movimiento del esquema del bot."""
    _, cached = claim_idempotency(database, handler, payload, "/api/catalog/sale")
    if cached is not None:
        return cached
    sale_id = record_id(payload)
    store_id = str(payload.get("storeId", "")).strip()
    invoice_number = str(payload.get("invoiceNumber", "")).strip()
    sale_date = str(payload.get("date") or payload.get("fecha") or payload.get("createdAt") or datetime.now().date().isoformat()).strip()[:10]
    items = payload.get("items")
    if not store_id or not invoice_number or not isinstance(items, list) or not items:
        raise ValueError("La venta requiere local, numero de factura fisica y productos")
    enforce_user_store_proxy(user, store_id)
    store = database.execute("SELECT nombre FROM locales WHERE nombre = %s AND activo = TRUE", (store_id,)).fetchone()
    if not store:
        raise ValueError("El local no existe en PostgreSQL")
    total = 0
    normalized = []
    requested_by_code = {}
    for item in items:
        code = str(item.get("productId") or item.get("code") or "").strip()
        quantity = int(float(item.get("quantity", 0)))
        price = int(float(item.get("unitPrice", item.get("price", 0))))
        product = database.execute("SELECT nombre_producto FROM productos WHERE codigo = %s AND UPPER(COALESCE(activo, 'SI')) <> 'NO'", (code,)).fetchone()
        if not product or quantity <= 0 or price <= 0:
            raise ValueError("Producto inexistente, precio invalido o stock insuficiente")
        total += quantity * price
        normalized.append((code, product["nombre_producto"], quantity, price))
        requested_by_code[code] = requested_by_code.get(code, 0) + quantity
    transport = float(payload.get("transport", 0) or 0)
    if transport < 0 or not __import__("math").isfinite(transport):
        raise ValueError("El transporte no es valido")
    total += int(round(transport))
    sistecredito_amount_record = _sistecredito_sale_amount_record(payload, sale_id, sale_date, total)
    for code, requested_quantity in requested_by_code.items():
        stock = database.execute(
            "SELECT cantidad FROM inventarios WHERE local = %s AND codigo = %s FOR UPDATE",
            (store_id, code),
        ).fetchone()
        if not stock or int(stock["cantidad"] or 0) < requested_quantity:
            raise ValueError("Producto inexistente o stock insuficiente")
    customer_name = str(payload.get("customer") or payload.get("customerId") or "").strip()
    movement_cursor = database.execute(
        "INSERT INTO movimientos (tipo, estado, local_origen, empleado, vendedor, factura, cliente, metodo_pago, fecha) VALUES ('VENTA', 'COMPLETADO', %s, %s, %s, %s, %s, %s, %s) RETURNING id",
        (store_id, str(user["username"] or user["id"] or "ERP"), str(user["username"] or "ERP"), invoice_number, customer_name, str(payload.get("paymentMethod", "")), sale_date or None),
    )
    movement_id = movement_cursor.fetchone()
    if movement_id is None:
        raise RuntimeError("No se pudo crear el movimiento de venta")
    movement_id = movement_id[0]
    if sistecredito_amount_record:
        sistecredito_amount_record["id"] = str(movement_id)
        sistecredito_amount_record["saleId"] = str(movement_id)
        database.execute(
            "INSERT INTO domain_records (tenant_id, collection, id, data_json, version) VALUES (?, ?, ?, ?, 1) ON CONFLICT(tenant_id, collection, id) DO UPDATE SET data_json = excluded.data_json, version = domain_records.version + 1, updated_at = CURRENT_TIMESTAMP",
            (
                tenant_id(handler, payload),
                "sistecreditoSaleAmounts",
                str(movement_id),
                json.dumps(sistecredito_amount_record, ensure_ascii=False, separators=(",", ":")),
            ),
        )
    for code, description, quantity, price in normalized:
        database.execute("UPDATE inventarios SET cantidad = cantidad - %s, actualizado = CURRENT_TIMESTAMP WHERE local = %s AND codigo = %s", (quantity, store_id, code))
        database.execute("INSERT INTO movimiento_productos (movimiento_id, codigo, descripcion, cantidad, precio_unitario, precio_total, entrada, salida) VALUES (%s, %s, %s, %s, %s, %s, 0, %s)", (movement_id, code, description, quantity, price, quantity * price, quantity))
    credit_record = _create_shared_credit_record(database, payload, movement_id, user, store_id, invoice_number, total)
    apartado_record = _create_shared_apartado_record(database, payload, user, store_id, invoice_number, normalized, total)
    try:
        has_numeric_invoice = int(invoice_number) > 0
    except ValueError:
        has_numeric_invoice = False
    talonario = _update_talonario_for_sale(database, tenant_id(handler, payload), payload) if has_numeric_invoice else None
    result = {"id": movement_id, "total": total}
    if talonario:
        result["talonario"] = talonario
    if credit_record:
        result["creditId"] = credit_record["id"]
    if apartado_record:
        result["apartadoId"] = apartado_record["id"]
    complete_idempotency(database, handler, payload, "/api/catalog/sale", 201, {"ok": True, **result})
    return result


def _normalize_historical_sale_payload(payload: dict) -> dict:
    store_id = str(payload.get("storeId") or "").strip()
    invoice_number = str(payload.get("invoiceNumber") or payload.get("number") or "").strip()
    sale_date = str(payload.get("date") or payload.get("saleDate") or "").strip()
    justification = payload.get("justification")
    if not store_id or not invoice_number or not isinstance(justification, dict):
        raise ValueError("La venta histórica requiere local, factura y justificación")
    try:
        number = int(invoice_number)
        if number <= 0 or str(number) != invoice_number:
            raise ValueError
    except (TypeError, ValueError) as exc:
        raise ValueError("La factura debe ser un consecutivo numérico válido") from exc
    try:
        datetime.strptime(sale_date, "%Y-%m-%d")
    except ValueError as exc:
        raise ValueError("Selecciona la fecha original de la venta") from exc
    talonario_id = str(justification.get("talonarioId") or payload.get("talonarioId") or "").strip()
    justification_id = str(justification.get("id") or "").strip()
    notes = str(justification.get("notes") or "").strip()
    try:
        justification_number = int(justification.get("number") or 0)
    except (TypeError, ValueError) as exc:
        raise ValueError("La justificación no coincide con la factura seleccionada") from exc
    if not talonario_id or not justification_id or justification_number != number:
        raise ValueError("La justificación no coincide con la factura seleccionada")
    if str(justification.get("reason") or "").upper() != "VENTA_NO_REGISTRADA" or not notes:
        raise ValueError("La observación y el motivo Venta no registrada son obligatorios")
    items = payload.get("items")
    if not isinstance(items, list) or not items or len(items) > 100:
        raise ValueError("Agrega al menos un producto a la venta histórica")
    normalized_items = []
    items_by_product = {}
    for item in items:
        if not isinstance(item, dict):
            raise ValueError("Hay un producto inválido en la venta histórica")
        product_id = str(item.get("productId") or item.get("code") or "").strip()
        try:
            raw_quantity = float(item.get("quantity", 0))
            raw_price = float(item.get("unitPrice", item.get("price", 0)))
        except (TypeError, ValueError) as exc:
            raise ValueError("La cantidad y el valor de cada producto deben ser numéricos") from exc
        if (
            not product_id
            or not __import__("math").isfinite(raw_quantity + raw_price)
            or raw_quantity <= 0
            or raw_quantity != int(raw_quantity)
            or raw_price <= 0
            or raw_price != int(raw_price)
        ):
            raise ValueError("Cada producto requiere cantidad entera y valor unitario positivo")
        quantity = int(raw_quantity)
        unit_price = int(raw_price)
        existing = items_by_product.get(product_id)
        if existing:
            if existing["unitPrice"] != unit_price:
                raise ValueError("No repitas un producto con valores unitarios diferentes")
            existing["quantity"] += quantity
        else:
            normalized = {"productId": product_id, "quantity": quantity, "unitPrice": unit_price}
            items_by_product[product_id] = normalized
            normalized_items.append(normalized)
    total = sum(item["quantity"] * item["unitPrice"] for item in normalized_items)
    return {
        "storeId": store_id,
        "invoiceNumber": invoice_number,
        "number": number,
        "date": sale_date,
        "customer": str(payload.get("customer") or "Cliente contado").strip() or "Cliente contado",
        "paymentMethod": str(payload.get("paymentMethod") or "Sin dato").strip() or "Sin dato",
        "saleId": str(payload.get("saleId") or payload.get("id") or "").strip(),
        "items": normalized_items,
        "total": total,
        "justification": {
            **justification,
            "id": justification_id,
            "talonarioId": talonario_id,
            "number": number,
            "reason": "VENTA_NO_REGISTRADA",
            "notes": notes,
        },
    }


def _create_historical_sale(database: _PostgresConnection, payload: dict, user: dict, handler: "AppHandler") -> dict:
    """Records an old sale in history without changing any inventory."""
    path = "/api/catalog/historical-sale"
    _, cached = claim_idempotency(database, handler, payload, path)
    if cached is not None:
        return cached
    sale = _normalize_historical_sale_payload(payload)
    current_tenant = tenant_id(handler, payload)
    justification = sale["justification"]
    talonario_row = database.execute(
        "SELECT data_json FROM domain_records WHERE tenant_id = ? AND collection = 'talonarios' AND id = ? FOR UPDATE",
        (current_tenant, justification["talonarioId"]),
    ).fetchone()
    if not talonario_row:
        raise ValueError("No se encontró el talonario de la factura seleccionada")
    talonario = json.loads(talonario_row["data_json"])
    try:
        if sale["number"] < int(talonario["startNumber"]) or sale["number"] > int(talonario["endNumber"]):
            raise ValueError
    except (KeyError, TypeError, ValueError) as exc:
        raise ValueError("La factura no pertenece al rango del talonario seleccionado") from exc
    normalize_store = lambda value: "".join(character for character in str(value or "").casefold() if character.isalnum())
    allowed_stores = {
        normalize_store(talonario.get("storeId")),
        normalize_store(talonario.get("destinationName")),
    } - {""}
    if allowed_stores and normalize_store(sale["storeId"]) not in allowed_stores:
        raise ValueError("El local no coincide con el talonario de la factura")

    justification_rows = database.execute(
        "SELECT id, data_json FROM domain_records WHERE tenant_id = ? AND collection = 'talonarioJustifications' FOR UPDATE",
        (current_tenant,),
    ).fetchall()
    existing_justification = None
    for row in justification_rows:
        record = json.loads(row["data_json"])
        if str(row["id"]) == justification["id"]:
            existing_justification = record
            continue
        if (
            str(record.get("talonarioId") or "") == justification["talonarioId"]
            and int(record.get("number") or 0) == sale["number"]
            and str(record.get("status") or "JUSTIFICADA").upper() == "JUSTIFICADA"
        ):
            raise ValueError("Este consecutivo ya tiene otra justificación")
    if existing_justification:
        if str(existing_justification.get("status") or "JUSTIFICADA").upper() != "JUSTIFICADA":
            raise ValueError("La justificación ya no está activa")
        if str(existing_justification.get("reason") or "").upper() not in {"ANULADA", "VENTA_NO_REGISTRADA"}:
            raise ValueError("Solo se puede convertir una justificación anulada en venta histórica")
        if existing_justification.get("historicalSaleId"):
            raise ValueError("Esta justificación ya tiene una venta histórica asociada")
    shared_schema = uses_shared_operational_schema(handler, payload)
    if shared_schema:
        enforce_user_store_proxy(user, sale["storeId"])
        duplicate = database.execute(
            "SELECT id FROM movimientos WHERE UPPER(COALESCE(tipo, '')) = 'VENTA' AND BTRIM(COALESCE(local_origen, '')) = BTRIM(%s) AND BTRIM(COALESCE(factura, '')) = BTRIM(%s) LIMIT 1 FOR UPDATE",
            (sale["storeId"], sale["invoiceNumber"]),
        ).fetchone()
        if duplicate:
            raise ValueError("Ya existe una venta registrada con esta factura en el local")
        normalized_items = []
        for item in sale["items"]:
            product = database.execute(
                "SELECT nombre_producto FROM productos WHERE codigo = %s AND UPPER(COALESCE(activo, 'SI')) <> 'NO'",
                (item["productId"],),
            ).fetchone()
            if not product:
                raise ValueError(f"No se encontró el producto {item['productId']} o está inactivo")
            normalized_items.append({**item, "name": product["nombre_producto"]})
        cursor = database.execute(
            "INSERT INTO movimientos (tipo, estado, local_origen, empleado, vendedor, factura, cliente, metodo_pago, fecha, referencia, observacion) VALUES ('VENTA', 'VENTA_NO_REGISTRADA', %s, %s, 'Sin vendedor', %s, %s, %s, %s, %s, %s) RETURNING id",
            (sale["storeId"], str(user.get("username") or user.get("id") or "ERP"), sale["invoiceNumber"], sale["customer"], sale["paymentMethod"], sale["date"], f"TALONARIO:{justification['talonarioId']}", justification["notes"]),
        )
        movement_row = cursor.fetchone()
        if not movement_row:
            raise RuntimeError("No se pudo guardar la venta histórica")
        sale_id = movement_row[0]
        for item in normalized_items:
            database.execute(
                "INSERT INTO movimiento_productos (movimiento_id, codigo, descripcion, cantidad, precio_unitario, precio_total, entrada, salida) VALUES (%s, %s, %s, %s, %s, %s, 0, 0)",
                (sale_id, item["productId"], item["name"], item["quantity"], item["unitPrice"], item["quantity"] * item["unitPrice"]),
            )
    else:
        sale_id = sale["saleId"]
        if not sale_id:
            raise ValueError("La venta histórica requiere un identificador")
        enforce_user_store(handler, sale["storeId"])
        if not database.execute(
            "SELECT id FROM stores WHERE id = ? AND tenant_id = ? AND active = 1",
            (sale["storeId"], current_tenant),
        ).fetchone():
            raise ValueError("El local no existe o está inactivo")
        duplicate = database.execute(
            "SELECT id FROM sales WHERE tenant_id = ? AND store_id = ? AND invoice_number = ? LIMIT 1 FOR UPDATE",
            (current_tenant, sale["storeId"], sale["invoiceNumber"]),
        ).fetchone()
        if duplicate:
            raise ValueError("Ya existe una venta registrada con esta factura en el local")
        normalized_items = []
        for item in sale["items"]:
            product = database.execute(
                "SELECT name FROM products WHERE tenant_id = ? AND id = ? AND active = 1",
                (current_tenant, item["productId"]),
            ).fetchone()
            if not product:
                raise ValueError(f"No se encontró el producto {item['productId']} o está inactivo")
            normalized_items.append({**item, "name": product["name"]})
        database.execute(
            "INSERT INTO sales (id, tenant_id, store_id, customer_id, invoice_number, total, payment_method, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'VENTA_NO_REGISTRADA', ?)",
            (sale_id, current_tenant, sale["storeId"], payload.get("customerId") or None, sale["invoiceNumber"], sale["total"], sale["paymentMethod"], sale["date"]),
        )
        for item in normalized_items:
            database.execute(
                "INSERT INTO sale_items (sale_id, product_id, quantity, unit_price, tax_rate) VALUES (?, ?, ?, ?, 0)",
                (sale_id, item["productId"], item["quantity"], item["unitPrice"]),
            )

    now = datetime.now(timezone.utc).isoformat()
    justification_record = {
        **(existing_justification or {}),
        **justification,
        "status": "JUSTIFICADA",
        "createdAt": (existing_justification or {}).get("createdAt") or justification.get("createdAt") or now,
        "createdBy": (existing_justification or {}).get("createdBy") or justification.get("createdBy") or user.get("username") or user.get("id") or "",
        "updatedAt": now,
        "historicalSaleId": str(sale_id),
        "saleDate": sale["date"],
        "saleTotal": sale["total"],
        "items": normalized_items,
        "inventoryEffect": False,
    }
    serialized_justification = json.dumps(justification_record, ensure_ascii=False, separators=(",", ":"))
    database.execute(
        "INSERT INTO domain_records (tenant_id, collection, id, data_json, version) VALUES (?, 'talonarioJustifications', ?, ?, 1) ON CONFLICT(tenant_id, collection, id) DO UPDATE SET data_json = excluded.data_json, version = domain_records.version + 1, updated_at = CURRENT_TIMESTAMP",
        (current_tenant, justification["id"], serialized_justification),
    )
    audit_payload = {
        "invoiceNumber": sale["invoiceNumber"],
        "storeId": sale["storeId"],
        "saleDate": sale["date"],
        "total": sale["total"],
        "inventoryEffect": False,
        "justificationId": justification["id"],
    }
    database.execute(
        "INSERT INTO audit_events (user_id, action, collection, record_id, data_json) VALUES (?, 'CREATE_HISTORICAL_NO_STOCK', 'sales', ?, ?)",
        (user.get("id"), str(sale_id), json.dumps(audit_payload, ensure_ascii=False, separators=(",", ":"))),
    )
    result = {
        "ok": True,
        "id": str(sale_id),
        "saleId": str(sale_id),
        "total": sale["total"],
        "date": sale["date"],
        "historicalNoStock": True,
        "inventoryEffect": False,
        "items": normalized_items,
        "justification": justification_record,
    }
    complete_idempotency(database, handler, payload, path, 201, result)
    return result


def _create_shared_purchase_entry(database: _PostgresConnection, payload: dict, user: dict, handler: "AppHandler") -> dict:
    """Recibe una compra web como entrada real visible para Telegram."""
    _, cached = claim_idempotency(database, handler, payload, "/api/shared-purchase")
    if cached is not None:
        return cached
    purchase_payload = payload.get("purchase") if isinstance(payload.get("purchase"), dict) else payload
    purchase_id = str(purchase_payload.get("id") or "").strip()
    if not purchase_id:
        raise ValueError("La compra requiere identificador")
    current_tenant = tenant_id(handler, payload)
    purchase_row = database.execute(
        "SELECT data_json FROM domain_records WHERE tenant_id = ? AND collection = 'purchases' AND id = ? FOR UPDATE",
        (current_tenant, purchase_id),
    ).fetchone()
    purchase = {**purchase_payload, **(json.loads(purchase_row["data_json"]) if purchase_row else {})}
    if not purchase.get("supplierName"):
        purchase["supplierName"] = purchase_payload.get("supplierName") or purchase_payload.get("supplierId") or ""
    existing_movement = database.execute(
        "SELECT id FROM movimientos WHERE tipo = 'ENTRADA' AND referencia = %s ORDER BY id DESC LIMIT 1",
        (purchase_id,),
    ).fetchone()
    if not existing_movement and not _purchase_can_be_received(purchase.get("status")):
        raise ValueError("Solo una compra nueva puede recibirse")
    store_id = str(purchase.get("storeId") or purchase.get("local") or "").strip()
    items = purchase.get("items")
    if not store_id or not isinstance(items, list) or not items:
        raise ValueError("La entrada requiere local y productos")
    enforce_user_store_proxy(user, store_id)
    if not database.execute("SELECT 1 FROM locales WHERE nombre = %s AND activo = TRUE", (store_id,)).fetchone():
        raise ValueError("El local destino no existe o esta inactivo")
    payment_method = str(purchase.get("paymentMethod") or "Credito")
    payment_method_key = "".join(
        character for character in unicodedata.normalize("NFD", payment_method.casefold())
        if not unicodedata.combining(character)
    )
    is_credit = "credito" in payment_method_key
    due_date = str(purchase.get("dueDate") or "").strip()[:10]
    if is_credit:
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", due_date):
            raise ValueError("La fecha de vencimiento es obligatoria para compras a credito")
        try:
            datetime.strptime(due_date, "%Y-%m-%d")
        except ValueError as exc:
            raise ValueError("La fecha de vencimiento no es valida") from exc
    normalized = []
    for item in items:
        code = str(item.get("productId") or item.get("code") or "").strip()
        raw_quantity = float(item.get("quantity", 0) or 0)
        unit_cost = float(item.get("unitCost", item.get("cost", 0)) or 0)
        iva = float(item.get("iva", 0) or 0)
        discount = float(item.get("discount", 0) or 0)
        if not math.isfinite(raw_quantity) or raw_quantity != int(raw_quantity):
            raise ValueError("La cantidad de cada producto debe ser un entero valido")
        quantity = int(raw_quantity)
        product = database.execute("SELECT nombre_producto FROM productos WHERE codigo = %s AND UPPER(COALESCE(activo, 'SI')) <> 'NO'", (code,)).fetchone()
        if not product or quantity <= 0 or not math.isfinite(unit_cost) or unit_cost < 0 or not math.isfinite(iva) or iva < 0 or not math.isfinite(discount) or discount < 0 or discount > quantity * unit_cost:
            raise ValueError("Producto, cantidad y costo de entrada invalidos")
        normalized.append((code, product["nombre_producto"], quantity, unit_cost, iva, discount))
    invoice = str(purchase.get("supplierInvoice") or purchase.get("invoiceNumber") or purchase.get("id") or "").strip()
    total = int(round(sum(max(0, quantity * unit_cost - discount) * (1 + iva / 100) for _, _, quantity, unit_cost, iva, discount in normalized)))
    if existing_movement:
        movement_id = existing_movement["id"]
    else:
        movement = database.execute(
            "INSERT INTO movimientos (tipo, estado, local_origen, empleado, vendedor, factura, referencia, observacion, metodo_pago) VALUES ('ENTRADA', 'COMPLETADO', %s, %s, %s, %s, %s, %s, %s) RETURNING id",
            (store_id, str(purchase.get("supplierName") or purchase.get("supplierId") or user.get("username") or "ERP"), str(user.get("username") or "ERP"), invoice, purchase_id, str(purchase.get("notes") or "Recepcion de compra ERP"), payment_method),
        ).fetchone()
        movement_id = movement["id"]
        for code, description, quantity, unit_cost, _, _ in normalized:
            database.execute("INSERT INTO inventarios (local, codigo, descripcion, cantidad) VALUES (%s, %s, %s, %s) ON CONFLICT (local, codigo) DO UPDATE SET cantidad = inventarios.cantidad + EXCLUDED.cantidad, actualizado = CURRENT_TIMESTAMP", (store_id, code, description, quantity))
            database.execute("INSERT INTO movimiento_productos (movimiento_id, codigo, descripcion, cantidad, precio_unitario, precio_total, entrada, salida) VALUES (%s, %s, %s, %s, %s, %s, %s, 0)", (movement_id, code, description, quantity, unit_cost, quantity * unit_cost, quantity))

    issue_date = str(purchase.get("createdAt") or datetime.now(timezone.utc).isoformat())[:10]
    if not due_date:
        try:
            due_date = (datetime.fromisoformat(issue_date) + timedelta(days=30)).date().isoformat()
        except ValueError:
            due_date = (datetime.now(timezone.utc) + timedelta(days=30)).date().isoformat()
    payable_rows = database.execute(
        "SELECT collection, id, data_json FROM domain_records WHERE tenant_id = ? AND collection IN ('accountsPayable', 'accounts-payable')",
        (current_tenant,),
    ).fetchall()
    payable = next(
        (json.loads(row["data_json"]) for row in payable_rows if str(json.loads(row["data_json"]).get("purchaseId") or "") == purchase_id),
        None,
    )
    if payable is None:
        account_id = f"CXP-{_reserve_domain_sequence(database, current_tenant, 'CXP', [row['id'] for row in payable_rows]):05d}"
        paid_amount = float(total) if "contado" in payment_method_key else 0
        payable = _build_purchase_payable(account_id, purchase, total, due_date, paid_amount)
        payable_collection = "accountsPayable"
    else:
        paid_amount = float(payable.get("paidAmount") or 0)
        payable.update({
            "supplierId": str(purchase.get("supplierId") or payable.get("supplierId") or ""),
            "supplierName": str(purchase.get("supplierName") or payable.get("supplierName") or ""),
            "storeId": store_id,
            "invoiceNumber": invoice,
            "totalAmount": total,
            "paidAmount": paid_amount,
            "balance": max(0, total - paid_amount),
            "status": "PAGADA" if paid_amount >= total else "PARCIAL" if paid_amount > 0 else "PENDIENTE",
            "dueDate": due_date,
            "updatedAt": datetime.now(timezone.utc).isoformat(),
        })
        payable_collection = next(row["collection"] for row in payable_rows if row["id"] == payable["id"])
    payable_json = json.dumps(payable, ensure_ascii=False, separators=(",", ":"))
    database.execute(
        "INSERT INTO domain_records (tenant_id, collection, id, data_json, version) VALUES (?, ?, ?, ?, 1) "
        "ON CONFLICT(tenant_id, collection, id) DO UPDATE SET data_json = excluded.data_json, "
        "version = domain_records.version + 1, updated_at = CURRENT_TIMESTAMP",
        (current_tenant, payable_collection, payable["id"], payable_json),
    )
    purchase.update({"status": "RECIBIDA", "receivedAt": purchase.get("receivedAt") or datetime.now(timezone.utc).isoformat()})
    database.execute(
        "INSERT INTO domain_records (tenant_id, collection, id, data_json, version) VALUES (?, 'purchases', ?, ?, 1) "
        "ON CONFLICT(tenant_id, collection, id) DO UPDATE SET data_json = excluded.data_json, "
        "version = domain_records.version + 1, updated_at = CURRENT_TIMESTAMP",
        (current_tenant, purchase_id, json.dumps(purchase, ensure_ascii=False, separators=(",", ":"))),
    )
    result = {"ok": True, "id": movement_id, "purchaseId": purchase_id, "total": total, "purchase": purchase, "accountPayable": payable}
    complete_idempotency(database, handler, payload, "/api/shared-purchase", 201, result)
    return result


def _create_shared_transfer(database: _PostgresConnection, payload: dict, user: dict, handler: "AppHandler") -> dict:
    """Moves stock between stores and records one completed movement atomically."""
    path = "/api/shared-transfer"
    _, cached = claim_idempotency(database, handler, payload, path)
    if cached is not None:
        return cached

    origin = str(payload.get("originStoreId") or "").strip()
    destination = str(payload.get("destinationStoreId") or "").strip()
    items = payload.get("items")
    if not origin or not destination or origin == destination:
        raise ValueError("El origen y destino deben ser diferentes")
    if not isinstance(items, list) or not items:
        raise ValueError("El traslado requiere al menos un producto")
    enforce_user_store_proxy(user, origin)
    for store_id in {origin, destination}:
        if not database.execute(
            "SELECT 1 FROM locales WHERE nombre = %s AND activo = TRUE",
            (store_id,),
        ).fetchone():
            raise ValueError("El local de origen o destino no existe o esta inactivo")

    requested = {}
    for item in items:
        if not isinstance(item, dict):
            raise ValueError("El traslado contiene un producto invalido")
        product_id = str(item.get("productId") or item.get("code") or "").strip()
        try:
            raw_quantity = float(item.get("quantity", 0))
        except (TypeError, ValueError, OverflowError) as error:
            raise ValueError("La cantidad debe ser un numero entero positivo") from error
        if not product_id or not __import__("math").isfinite(raw_quantity) or raw_quantity <= 0 or raw_quantity != int(raw_quantity):
            raise ValueError("La cantidad debe ser un numero entero positivo")
        requested[product_id] = requested.get(product_id, 0) + int(raw_quantity)

    normalized = []
    inventory_updates = []
    store_order = sorted((origin, destination))
    for product_id, quantity in requested.items():
        product = database.execute(
            "SELECT nombre_producto FROM productos WHERE codigo = %s AND UPPER(COALESCE(activo, 'SI')) <> 'NO'",
            (product_id,),
        ).fetchone()
        if not product:
            raise ValueError("El traslado contiene un producto inexistente o inactivo")
        stocks = {}
        for store_id in store_order:
            row = database.execute(
                "SELECT cantidad FROM inventarios WHERE local = %s AND codigo = %s FOR UPDATE",
                (store_id, product_id),
            ).fetchone()
            stocks[store_id] = int(row["cantidad"] or 0) if row else 0
        if stocks[origin] < quantity:
            raise ValueError(f"Stock insuficiente para el producto {product_id} en el local de origen")
        normalized.append((product_id, product["nombre_producto"], quantity))

    username = str(user.get("username") or user.get("id") or "ERP")
    note = str(payload.get("notes") or payload.get("note") or "").strip()
    movement = database.execute(
        """INSERT INTO movimientos
           (tipo, estado, local_origen, local_destino, empleado, vendedor, observacion)
           VALUES ('TRASLADO', 'COMPLETADO', %s, %s, %s, %s, %s)
           RETURNING id, fecha""",
        (origin, destination, username, username, note),
    ).fetchone()
    if not movement:
        raise RuntimeError("No se pudo registrar el traslado")

    for product_id, description, quantity in normalized:
        for store_id, delta in ((origin, -quantity), (destination, quantity)):
            stock = database.execute(
                "SELECT cantidad FROM inventarios WHERE local = %s AND codigo = %s FOR UPDATE",
                (store_id, product_id),
            ).fetchone()
            if stock:
                database.execute(
                    "UPDATE inventarios SET cantidad = cantidad + %s, actualizado = CURRENT_TIMESTAMP WHERE local = %s AND codigo = %s",
                    (delta, store_id, product_id),
                )
                next_quantity = int(stock["cantidad"] or 0) + delta
            else:
                database.execute(
                    "INSERT INTO inventarios (local, codigo, descripcion, cantidad) VALUES (%s, %s, %s, %s)",
                    (store_id, product_id, description, delta),
                )
                next_quantity = delta
            inventory_updates.append({"productId": product_id, "storeId": store_id, "quantity": next_quantity})
        database.execute(
            """INSERT INTO movimiento_productos
               (movimiento_id, codigo, descripcion, cantidad, entrada, salida)
               VALUES (%s, %s, %s, %s, %s, %s)""",
            (movement["id"], product_id, description, quantity, quantity, quantity),
        )

    created_at = movement["fecha"]
    transfer = {
        "id": f"PG-TRA-{movement['id']}",
        "sourceId": movement["id"],
        "originStoreId": origin,
        "destinationStoreId": destination,
        "createdAt": created_at,
        "createdBy": username,
        "status": "RECIBIDO",
        "sentAt": created_at,
        "receivedAt": created_at,
        "notes": note,
        "items": [
            {"productId": product_id, "name": description, "quantity": quantity}
            for product_id, description, quantity in normalized
        ],
    }
    result = {"ok": True, "id": movement["id"], "transfer": transfer, "inventory": inventory_updates}
    complete_idempotency(database, handler, payload, path, 201, result)
    return result


def enforce_user_store_proxy(user: dict, store_id: str) -> None:
    assigned_store = str(user["store_id"] or "")
    if assigned_store and normalize_role(user.get("role")) != "ADMINISTRADOR" and assigned_store != store_id:
        raise ValueError("El usuario no puede operar en este local")


def _apply_credit_payment(database: _PostgresConnection, credit_id: int, amount: int, user: dict, method: str, receipt_number: str) -> dict:
    credit = database.execute("SELECT * FROM creditos WHERE id = %s FOR UPDATE", (int(credit_id),)).fetchone()
    if not credit:
        raise ValueError("No se encontro el credito en PostgreSQL")
    current_balance = max(0, int(credit.get("saldo_pendiente") or 0))
    if amount <= 0 or amount > current_balance:
        raise ValueError("El abono no es valido para el saldo pendiente")
    next_balance = current_balance - amount
    next_status = "PAGADO" if next_balance == 0 else "PENDIENTE"
    database.execute(
        "UPDATE creditos SET saldo_pendiente = %s, estado = %s WHERE id = %s",
        (next_balance, next_status, int(credit_id)),
    )
    database.execute(
        "INSERT INTO abonos_creditos (credito_id, usuario, vendedor, local, valor_abono, saldo_anterior, saldo_nuevo, metodo_pago, observacion, numero_recibo) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
        (int(credit_id), str(user.get("username") or user.get("id") or "ERP"), str(credit.get("vendedor") or ""), str(credit.get("local") or ""), amount, current_balance, next_balance, method or "Efectivo", "Abono registrado desde ERP", receipt_number),
    )
    remaining = amount
    quotas = database.execute(
        "SELECT id, valor_programado, valor_pagado FROM cuotas_credito WHERE credito_id = %s AND valor_pagado < valor_programado ORDER BY numero_cuota FOR UPDATE",
        (int(credit_id),),
    ).fetchall()
    for quota in quotas:
        applied = min(remaining, int(quota["valor_programado"] or 0) - int(quota["valor_pagado"] or 0))
        if applied <= 0:
            continue
        paid = int(quota["valor_pagado"] or 0) + applied
        status = "PAGADA" if paid >= int(quota["valor_programado"] or 0) else "PARCIAL"
        database.execute("UPDATE cuotas_credito SET valor_pagado = %s, estado = %s, actualizado_en = CURRENT_TIMESTAMP WHERE id = %s", (paid, status, quota["id"]))
        remaining -= applied
        if remaining == 0:
            break
    return {"ok": True, "id": int(credit_id), "balance": next_balance}


def _liquidate_shared_apartado(database: _PostgresConnection, apartado_id: int, user: dict) -> dict:
    apartado = database.execute("SELECT * FROM apartados WHERE id = %s FOR UPDATE", (int(apartado_id),)).fetchone()
    if not apartado:
        raise ValueError("No se encontro el apartado en PostgreSQL")
    if str(apartado.get("estado") or "").upper() == "ENTREGADO":
        return {"ok": True, "id": int(apartado_id), "alreadyDelivered": True}
    if int(apartado.get("saldo_pendiente") or 0) != 0:
        raise ValueError("El apartado aun tiene saldo pendiente")
    details = database.execute("SELECT codigo, producto, cantidad, valor_unitario, subtotal FROM apartado_detalles WHERE apartado_id = %s", (int(apartado_id),)).fetchall()
    if not details:
        details = [{"codigo": apartado.get("codigo"), "producto": apartado.get("producto"), "cantidad": apartado.get("cantidad"), "valor_unitario": apartado.get("total"), "subtotal": apartado.get("total")}]
    for detail in details:
        stock = database.execute("SELECT cantidad FROM inventarios WHERE local = %s AND codigo = %s FOR UPDATE", (apartado.get("local"), detail["codigo"])).fetchone()
        if not stock or int(stock["cantidad"] or 0) < int(detail["cantidad"] or 0):
            raise ValueError(f"Stock insuficiente para entregar {detail['codigo']}")
    movement = database.execute(
        "INSERT INTO movimientos (tipo, estado, local_origen, empleado, vendedor, factura, cliente, metodo_pago, observacion) VALUES ('VENTA', 'COMPLETADO', %s, %s, %s, %s, %s, 'Apartado', %s) RETURNING id",
        (apartado.get("local"), str(user.get("username") or "ERP"), apartado.get("vendedor") or user.get("username") or "ERP", str(apartado.get("numero_recibo") or apartado_id), apartado.get("cliente") or "", f"Entrega apartado {apartado_id}"),
    ).fetchone()
    for detail in details:
        quantity = int(detail["cantidad"] or 0)
        database.execute("UPDATE inventarios SET cantidad = cantidad - %s, actualizado = CURRENT_TIMESTAMP WHERE local = %s AND codigo = %s", (quantity, apartado.get("local"), detail["codigo"]))
        database.execute("INSERT INTO movimiento_productos (movimiento_id, codigo, descripcion, cantidad, precio_unitario, precio_total, entrada, salida) VALUES (%s, %s, %s, %s, %s, %s, 0, %s)", (movement[0], detail["codigo"], detail["producto"], quantity, detail["valor_unitario"], detail["subtotal"], quantity))
    database.execute("UPDATE apartados SET estado = 'ENTREGADO', fecha_entrega = CURRENT_TIMESTAMP, movimiento_id = %s WHERE id = %s", (movement[0], int(apartado_id)))
    return {"ok": True, "id": int(apartado_id), "movementId": movement[0]}


def _apply_shared_domain_inventory_effect(database: _PostgresConnection, collection: str, payload: dict, identifier: str, user: dict) -> None:
    """Aplica devoluciones y bajas sobre las tablas operativas compartidas."""
    product_id = str(payload.get("productId") or payload.get("code") or "").strip()
    store_id = str(payload.get("storeId") or payload.get("local") or "").strip()
    quantity = float(payload.get("quantity", 0) or 0)
    if not product_id or not store_id or quantity <= 0 or not __import__("math").isfinite(quantity) or quantity != int(quantity):
        raise ValueError("La operacion requiere producto, local y cantidad entera valida")
    product = database.execute(
        "SELECT nombre_producto FROM productos WHERE BTRIM(codigo) = %s AND UPPER(COALESCE(activo, 'SI')) <> 'NO'",
        (product_id,),
    ).fetchone()
    if not product:
        raise ValueError("El producto no existe o esta inactivo")
    if not database.execute("SELECT 1 FROM locales WHERE nombre = %s AND activo = TRUE", (store_id,)).fetchone():
        raise ValueError("El local no existe o esta inactivo")
    stock = database.execute("SELECT cantidad FROM inventarios WHERE local = %s AND codigo = %s FOR UPDATE", (store_id, product_id)).fetchone()
    current = int(stock["cantidad"] or 0) if stock else 0
    signed_quantity = int(quantity) if collection == "returns" else -int(quantity)
    next_quantity = current + signed_quantity
    if next_quantity < 0:
        raise ValueError("El stock no puede quedar negativo")
    if stock:
        database.execute("UPDATE inventarios SET cantidad = %s, actualizado = CURRENT_TIMESTAMP WHERE local = %s AND codigo = %s", (next_quantity, store_id, product_id))
    else:
        database.execute("INSERT INTO inventarios (local, codigo, descripcion, cantidad) VALUES (%s, %s, %s, %s)", (store_id, product_id, product["nombre_producto"], next_quantity))
    movement_type = "DEVOLUCION_CLIENTE" if collection == "returns" else "DEVOLUCION_PROVEEDOR" if collection == "supplierReturns" else "MERCANCIA_DANADA"
    movement = database.execute(
        "INSERT INTO movimientos (tipo, estado, local_origen, empleado, referencia, observacion) VALUES (%s, 'COMPLETADO', %s, %s, %s, %s) RETURNING id",
        (movement_type, store_id, str(user.get("username") or user.get("id") or "ERP"), identifier, str(payload.get("description") or payload.get("notes") or "")),
    ).fetchone()
    database.execute(
        "INSERT INTO movimiento_productos (movimiento_id, codigo, descripcion, cantidad, entrada, salida) VALUES (%s, %s, %s, %s, %s, %s)",
        (movement[0], product_id, product["nombre_producto"], int(quantity), int(quantity) if signed_quantity > 0 else 0, int(quantity) if signed_quantity < 0 else 0),
    )


class AppHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def send_json(self, status: int, payload: dict) -> None:
        body, compressed = _json_response_body(
            payload, self.headers.get("Accept-Encoding", "")
        )
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self._send_cors_headers()
        if compressed:
            self.send_header("Content-Encoding", "gzip")
        self.send_header("Cache-Control", "no-store")
        try:
            self.end_headers()
            self.wfile.write(body)
            self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
            pass

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self._send_cors_headers()
        self.send_header("Access-Control-Max-Age", "86400")
        self.end_headers()

    def _send_cors_headers(self) -> None:
        origin = self.headers.get("Origin", "").rstrip("/")
        parsed_origin = urlparse(origin) if origin and origin != "null" else None
        public_origin = bool(
            parsed_origin
            and parsed_origin.scheme == "https"
            and (
                (parsed_origin.hostname or "").endswith(".github.io")
                or (parsed_origin.hostname or "").endswith(".ngrok-free.dev")
            )
        )
        local_origin = origin == "null" or (
            parsed_origin is not None
            and parsed_origin.scheme in {"http", "https"}
            and parsed_origin.hostname in {"127.0.0.1", "localhost", "::1"}
        )
        if origin in ALLOWED_ORIGINS or local_origin or public_origin:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Accept, Authorization, X-Tenant-ID, X-User-ID, Idempotency-Key, ngrok-skip-browser-warning")

    def do_GET(self) -> None:
        parsed_url = urlparse(self.path)
        path = parsed_url.path
        if path == "/api/health":
            self.send_json(200, {
                "ok": True,
                "database": "postgresql",
                "backend": DB_BACKEND,
                "features": {"sistecreditoLedger": True},
            })
            return
        if path == "/api/auth/status":
            with connection() as database:
                configured = database.execute("SELECT 1 FROM auth_users WHERE active = 1 LIMIT 1").fetchone() is not None
            self.send_json(200, {"configured": configured, "telegramLoginConfigured": bool(TELEGRAM_BOT_TOKEN and TELEGRAM_BOT_USERNAME), "telegramBotUsername": TELEGRAM_BOT_USERNAME})
            return
        if path.startswith("/api/") and not authenticated_user(self):
            self.send_json(401, {"error": "Autenticacion requerida"})
            return
        if path.startswith("/api/") and not requested_tenant_allowed(self):
            self.send_json(403, {"error": "Empresa no autorizada"})
            return
        if path.startswith("/api/") and not can_access(self, path, "GET"):
            self.send_json(403, {"error": "Permiso insuficiente"})
            return
        if path == "/api/parity/sistecredito":
            with connection() as database:
                rows = database.execute("SELECT * FROM sistecredito ORDER BY fecha DESC, id DESC").fetchall()
            self.send_json(200, {"items": [dict(row) for row in rows]})
            return
        if path == "/api/parity/sistecredito/photo":
            file_id = (parse_qs(parsed_url.query).get("file_id") or [""])[0].strip()
            bot_token = os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()
            if not file_id or not bot_token:
                self.send_json(404, {"error": "Comprobante no disponible"})
                return
            try:
                with connection() as database:
                    stored_file = database.execute(
                        "SELECT 1 FROM sistecredito WHERE comprobante_file_id = %s LIMIT 1",
                        (file_id,),
                    ).fetchone()
                if not stored_file:
                    self.send_json(404, {"error": "Comprobante no disponible"})
                    return
                file_info_request = urllib.request.Request(
                    f"https://api.telegram.org/bot{bot_token}/getFile?file_id={file_id}",
                    headers={"Accept": "application/json"},
                )
                with urllib.request.urlopen(file_info_request, timeout=15) as response:
                    file_info = json.loads(response.read().decode("utf-8"))
                file_path = file_info.get("result", {}).get("file_path")
                if not file_path:
                    raise ValueError("Telegram no devolvio la ruta del comprobante")
                with urllib.request.urlopen(
                    f"https://api.telegram.org/file/bot{bot_token}/{file_path}", timeout=30
                ) as response:
                    body = response.read()
                    content_type = response.headers.get_content_type() or "image/jpeg"
                self.send_response(200)
                self.send_header("Content-Type", content_type)
                self.send_header("Content-Length", str(len(body)))
                self._send_cors_headers()
                self.send_header("Cache-Control", "private, max-age=300")
                self.end_headers()
                self.wfile.write(body)
            except (urllib.error.URLError, ValueError, json.JSONDecodeError, TimeoutError):
                self.send_json(502, {"error": "No se pudo obtener el comprobante de Telegram"})
            return
        if path == "/api/parity/conteos":
            with connection() as database:
                rows = database.execute("SELECT * FROM conteo_sesiones ORDER BY fecha_inicio DESC, id DESC").fetchall()
            self.send_json(200, {"items": [dict(row) for row in rows]})
            return
        if path == "/api/parity/nomina":
            with connection() as database:
                rows = database.execute("SELECT * FROM nomina_periodos ORDER BY fecha_generacion DESC, id DESC").fetchall()
            self.send_json(200, {"items": [dict(row) for row in rows]})
            return
        if path == "/api/parity/nomina/config":
            with connection() as database:
                config = database.execute("SELECT nombre_parametro, valor FROM config_nomina ORDER BY nombre_parametro").fetchall()
                employees = database.execute("SELECT id_telegram, nombre, nombre_venta, salario_base, local, estado FROM empleados_nomina ORDER BY nombre").fetchall()
                products = database.execute("SELECT codigo, producto, comision, comisionable, estado FROM comisiones_productos ORDER BY producto").fetchall()
            self.send_json(200, {"config": [dict(row) for row in config], "employees": [dict(row) for row in employees], "products": [dict(row) for row in products]})
            return
        if path == "/api/parity/mora":
            with connection() as database:
                rows = database.execute("SELECT cc.id, cc.credito_id, cc.numero_cuota, cc.fecha_vencimiento, cc.valor_programado, cc.valor_pagado, c.cliente, c.local FROM cuotas_credito cc JOIN creditos c ON c.id = cc.credito_id WHERE cc.estado = 'VENCIDA' AND cc.valor_pagado < cc.valor_programado ORDER BY cc.fecha_vencimiento").fetchall()
            self.send_json(200, {"items": [dict(row) for row in rows]})
            return
        if path.startswith("/api/parity/report/"):
            report_name = unquote(path.removeprefix("/api/parity/report/")).strip("/")
            report_format = "json"
            if report_name.endswith(".csv"):
                report_name, report_format = report_name[:-4], "csv"
            elif report_name.endswith(".xlsx"):
                report_name, report_format = report_name[:-5], "xlsx"
            elif report_name.endswith(".pdf"):
                report_name, report_format = report_name[:-4], "pdf"
            with connection() as database:
                try:
                    columns, rows = specialized_report_rows(database, report_name, parse_qs(parsed_url.query))
                except ValueError as error:
                    self.send_json(404, {"error": str(error)})
                    return
            if report_format == "csv":
                output = io.StringIO()
                writer = csv.writer(output, delimiter=";", lineterminator="\r\n")
                writer.writerow(columns)
                writer.writerows(rows)
                body = output.getvalue().encode("utf-8-sig")
                self.send_response(200)
                self.send_header("Content-Type", "text/csv; charset=utf-8")
                self.send_header("Content-Disposition", f'attachment; filename="famimuebles-{report_name}.csv"')
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            if report_format == "xlsx":
                body = specialized_xlsx(columns, rows)
                self.send_response(200)
                self.send_header("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
                self.send_header("Content-Disposition", f'attachment; filename="famimuebles-{report_name}.xlsx"')
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            if report_format == "pdf":
                body = make_pdf(f"Reporte especializado de {report_name}", columns, rows, usuario=authenticated_user(self)["username"])
                self.send_response(200)
                self.send_header("Content-Type", "application/pdf")
                self.send_header("Content-Disposition", f'attachment; filename="famimuebles-{report_name}.pdf"')
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            self.send_json(200, {"items": [dict(zip(columns, row)) for row in rows], "report": report_name, "columns": columns})
            return
        if path == "/api/catalog/product/pricing/history":
            query = parse_qs(parsed_url.query)
            raw_before_id = (query.get("beforeId") or ["0"])[0]
            raw_limit = (query.get("limit") or ["50"])[0]
            if not raw_before_id.isdigit() or not raw_limit.isdigit():
                self.send_json(400, {"error": "El cursor y el límite deben ser enteros no negativos."})
                return
            before_id = int(raw_before_id)
            limit = int(raw_limit)
            if limit < 1 or limit > 100:
                self.send_json(400, {"error": "El límite del historial debe estar entre 1 y 100."})
                return
            current_tenant = tenant_id(self)
            if _postgres_enabled():
                sql = """
                    SELECT ae.id, ae.user_id AS "userId",
                           COALESCE(NULLIF(u.display_name, ''), u.username, 'Usuario eliminado') AS "userName",
                           ae.created_at AS "createdAt", ae.data_json AS "dataJson"
                    FROM audit_events ae
                    LEFT JOIN auth_users u ON u.id = ae.user_id AND u.tenant_id = %s
                    WHERE ae.collection = 'products'
                      AND COALESCE(ae.data_json::jsonb ->> 'tenantId', '') = %s
                      AND ae.data_json::jsonb ? 'operationType'
                      AND (%s = 0 OR ae.id < %s)
                    ORDER BY ae.id DESC
                    LIMIT %s
                """
            else:
                sql = """
                    SELECT ae.id, ae.user_id AS userId,
                           COALESCE(NULLIF(u.display_name, ''), u.username, 'Usuario eliminado') AS userName,
                           ae.created_at AS createdAt, ae.data_json AS dataJson
                    FROM audit_events ae
                    LEFT JOIN auth_users u ON u.id = ae.user_id AND u.tenant_id = ?
                    WHERE ae.collection = 'products'
                      AND json_extract(ae.data_json, '$.tenantId') = ?
                      AND json_extract(ae.data_json, '$.operationType') IS NOT NULL
                      AND (? = 0 OR ae.id < ?)
                    ORDER BY ae.id DESC
                    LIMIT ?
                """
            with connection() as database:
                rows = database.execute(
                    sql,
                    (current_tenant, current_tenant, before_id, before_id, limit + 1),
                ).fetchall()
            has_more = len(rows) > limit
            rows = rows[:limit]
            items = []
            for row in rows:
                event = dict(row)
                data = event.pop("dataJson")
                if isinstance(data, str):
                    data = json.loads(data)
                items.append({
                    "eventId": event["id"],
                    "userId": event.get("userId"),
                    "userName": event.get("userName"),
                    "createdAt": event.get("createdAt"),
                    "operationType": data.get("operationType"),
                    "productId": data.get("productId"),
                    "productCode": data.get("productCode"),
                    "productName": data.get("productName"),
                    "salePriceBefore": data.get("salePriceBefore"),
                    "salePriceAfter": data.get("salePriceAfter"),
                    "minimumPriceBefore": data.get("minimumPriceBefore"),
                    "minimumPriceAfter": data.get("minimumPriceAfter"),
                })
            self.send_json(200, {
                "items": items,
                "hasMore": has_more,
                "nextBeforeId": items[-1]["eventId"] if has_more and items else None,
            })
            return
        if path == "/api/state":
            if uses_shared_operational_schema(self):
                bootstrap = (parse_qs(parsed_url.query).get("bootstrap") or [""])[0] == "1"
                with connection() as database:
                    state = _shared_state(database, bootstrap=bootstrap)
                self.send_json(200, {"state": state, "updatedAt": None})
                return
            with connection() as database:
                row = database.execute("SELECT state_json, updated_at FROM tenant_states WHERE tenant_id = ?", (tenant_id(self),)).fetchone()
                if row is None and tenant_id(self) == DEFAULT_TENANT:
                    row = database.execute("SELECT state_json, updated_at FROM app_state WHERE id = 1").fetchone()
            if row is None:
                self.send_json(200, {"state": None})
                return
            self.send_json(200, {"state": json.loads(row[0]), "updatedAt": row[1]})
            return
        if path == "/api/catalog":
            if uses_shared_operational_schema(self):
                with connection() as database:
                    catalog = _shared_catalog(database)
                self.send_json(200, {"tenantId": DEFAULT_TENANT, **catalog})
                return
            current_tenant = tenant_id(self)
            with connection() as database:
                stores = [dict(row) for row in database.execute("SELECT id, code, name, address, phone, active FROM stores WHERE tenant_id = ? ORDER BY name", (current_tenant,))]
                products = [dict(row) for row in database.execute("SELECT id, code, name, reference, barcode, category, cost, sale_price AS salePrice, minimum_price AS minimumPrice, tax_rate AS taxRate, active FROM products WHERE tenant_id = ? ORDER BY name", (current_tenant,))]
                inventory = [dict(row) for row in database.execute("SELECT product_id AS productId, store_id AS storeId, quantity, reserved_quantity AS reservedQuantity, minimum_quantity AS minimumQuantity FROM inventory WHERE tenant_id = ?", (current_tenant,))]
                sales = []
                for row in database.execute("SELECT id, store_id AS storeId, customer_id AS customerId, invoice_number AS invoiceNumber, total, payment_method AS paymentMethod, status, created_at AS date FROM sales WHERE tenant_id = ? ORDER BY created_at", (current_tenant,)):
                    sale = dict(row)
                    sale["historicalNoStock"] = str(sale.get("status") or "").upper() == "VENTA_NO_REGISTRADA"
                    sale["inventoryEffect"] = not sale["historicalNoStock"]
                    sale["items"] = [dict(item) for item in database.execute("SELECT sale_items.product_id AS productId, sale_items.quantity, sale_items.unit_price AS unitPrice, sale_items.unit_price AS price, sale_items.tax_rate AS taxRate, products.name FROM sale_items LEFT JOIN products ON products.id = sale_items.product_id AND products.tenant_id = ? WHERE sale_items.sale_id = ? ORDER BY sale_items.rowid", (current_tenant, sale["id"]))]
                    sales.append(sale)
            self.send_json(200, {"tenantId": current_tenant, "stores": stores, "products": products, "inventory": inventory, "sales": sales})
            return
        if path == "/api/tenants":
            with connection() as database:
                rows = database.execute("SELECT id, name, slug, plan, active FROM tenants WHERE active = 1 ORDER BY name").fetchall()
            self.send_json(200, {"items": [dict(row) for row in rows]})
            return
        if path == "/api/users":
            with connection() as database:
                rows = database.execute("SELECT id, username, email, phone, role, store_id AS storeId, tenant_id AS tenantId, active, telegram_id AS telegramId, display_name AS displayName, created_at AS createdAt FROM auth_users WHERE tenant_id = ? ORDER BY username", (tenant_id(self),)).fetchall()
            self.send_json(200, {"items": [dict(row) for row in rows]})
            return
        if path.startswith("/api/users/") and path.endswith("/permissions"):
            user_id = unquote(path.removeprefix("/api/users/").removesuffix("/permissions")).strip("/")
            with connection() as database:
                rows = database.execute("SELECT resource, action, allowed FROM user_permissions WHERE tenant_id = ? AND user_id = ? ORDER BY resource, action", (tenant_id(self), user_id)).fetchall()
            self.send_json(200, {"items": [dict(row) for row in rows]})
            return
        if path.startswith("/api/domain/"):
            warranty_trace_match = re.fullmatch(r"/api/domain/warranties/([^/]+)/trace", path)
            if warranty_trace_match:
                warranty_id = unquote(warranty_trace_match.group(1)).strip()
                if not _postgres_enabled():
                    self.send_json(503, {"error": "La trazabilidad de garantias requiere PostgreSQL"})
                    return
                with connection() as database:
                    warranty = database.execute(
                        """
                        SELECT id, fecha, local_origen, local_recibido, codigo, descripcion,
                               cantidad, codigo_recibido, descripcion_recibido, cantidad_recibida,
                               estado, fecha_recibido, vendedor_recibido
                        FROM garantias
                        WHERE id = %s
                        """,
                        (warranty_id,),
                    ).fetchone()
                    if not warranty:
                        self.send_json(404, {"error": "Garantia no encontrada"})
                        return
                    code = warranty["codigo_recibido"] or warranty["codigo"]
                    received_at = warranty["fecha_recibido"] or warranty["fecha"]
                    guarantee_inventory = database.execute(
                        """
                        SELECT local, codigo, descripcion, cantidad, actualizado
                        FROM inventario_garantias
                        WHERE codigo = %s
                        ORDER BY local
                        """,
                        (code,),
                    ).fetchall()
                    movements = database.execute(
                        """
                        SELECT m.id, m.fecha, m.tipo, m.estado, m.local_origen, m.local_destino,
                               m.empleado, m.vendedor, mp.codigo, mp.descripcion, mp.cantidad,
                               mp.entrada, mp.salida
                        FROM movimientos m
                        JOIN movimiento_productos mp ON mp.movimiento_id = m.id
                        WHERE mp.codigo = %s AND m.fecha >= %s
                        ORDER BY m.fecha ASC, m.id ASC, mp.id ASC
                        """
                        ,
                        (code, received_at),
                    ).fetchall()
                    history = database.execute(
                        """
                        SELECT id, fecha, tipo, estado, local, local_destino, codigo,
                               descripcion, cantidad, usuario, observacion, movimiento_id
                        FROM garantia_historial
                        WHERE garantia_id = %s
                        ORDER BY fecha ASC, id ASC
                        """,
                        (warranty_id,),
                    ).fetchall()
                self.send_json(200, {
                    "warranty": dict(warranty),
                    "guaranteeInventory": [dict(row) for row in guarantee_inventory],
                    "movements": [dict(row) for row in movements],
                    "history": [dict(row) for row in history],
                })
                return
            collection = unquote(path.removeprefix("/api/domain/")).strip("/")
            if collection not in DOMAIN_COLLECTIONS:
                self.send_json(404, {"error": "Coleccion no disponible"})
                return
            with connection() as database:
                if uses_shared_operational_schema(self):
                    shared_items = _shared_domain_items(database, collection)
                    if shared_items is not None:
                        self.send_json(200, {"collection": collection, "items": shared_items})
                        return
                rows = database.execute("SELECT data_json, version FROM domain_records WHERE tenant_id = ? AND collection = ? ORDER BY created_at", (tenant_id(self), collection)).fetchall()
            items = []
            for row in rows:
                item = json.loads(row[0])
                item["_version"] = row[1]
                items.append(item)
            self.send_json(200, {"collection": collection, "items": items})
            return
        if path.startswith("/api/report/") and path.endswith(".csv"):
            collection = unquote(path.removeprefix("/api/report/").removesuffix(".csv"))
            if collection not in DOMAIN_COLLECTIONS:
                self.send_json(404, {"error": "Reporte no disponible"})
                return
            with connection() as database:
                items = report_domain_items(database, collection, tenant_id(self))
            items = filter_report_items(items, (parse_qs(parsed_url.query).get("from") or [""])[0], (parse_qs(parsed_url.query).get("to") or [""])[0], (parse_qs(parsed_url.query).get("storeId") or [""])[0])
            columns = sorted({key for item in items for key in item})
            output = io.StringIO()
            writer = csv.DictWriter(output, fieldnames=columns or ["id"])
            writer.writeheader()
            writer.writerows({key: json.dumps(item.get(key), ensure_ascii=False) if isinstance(item.get(key), (dict, list)) else item.get(key, "") for key in columns} for item in items)
            body = output.getvalue().encode("utf-8-sig")
            self.send_response(200)
            self.send_header("Content-Type", "text/csv; charset=utf-8")
            self.send_header("Content-Disposition", f'attachment; filename="{collection}.csv"')
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)
            return
        if path.startswith("/api/report-pdf/") and path.endswith(".pdf"):
            collection = unquote(path.removeprefix("/api/report-pdf/").removesuffix(".pdf"))
            standard = {"sales", "customers", "stores", "inventory", "inventoryByStore", "products", "credits", "fuelRecords", "sistecredito", "payments", "installments", "movementEdits", "auditLog", "inventoryMovements", "entries", "exits", "paymentMethods"}
            if collection not in DOMAIN_COLLECTIONS and collection not in standard:
                self.send_json(404, {"error": "Reporte no disponible"})
                return
            current_tenant = tenant_id(self)
            filters = parse_qs(parsed_url.query)
            date_from = (filters.get("from") or [""])[0]
            date_to = (filters.get("to") or [""])[0]
            store_filter = (filters.get("storeId") or [""])[0]
            if collection in DOMAIN_COLLECTIONS:
                with connection() as database:
                    items = filter_report_items(report_domain_items(database, collection, current_tenant), date_from, date_to, store_filter)
            elif collection == "sales":
                with connection() as database:
                    if _postgres_enabled() and current_tenant == DEFAULT_TENANT:
                        items = filter_report_items(_shared_catalog(database)["sales"], date_from, date_to, store_filter)
                    else:
                        query = "SELECT id, store_id AS storeId, customer_id AS customerId, invoice_number AS invoiceNumber, total, payment_method AS paymentMethod, status, created_at AS date FROM sales WHERE tenant_id = ?"
                        params = [current_tenant]
                        if date_from:
                            query += " AND date(created_at) >= date(?)"
                            params.append(date_from)
                        if date_to:
                            query += " AND date(created_at) <= date(?)"
                            params.append(date_to)
                        if store_filter:
                            query += " AND store_id = ?"
                            params.append(store_filter)
                        query += " ORDER BY created_at"
                        items = [dict(row) for row in database.execute(query, params).fetchall()]
            elif collection in {"inventory", "inventoryByStore"}:
                with connection() as database:
                    if _postgres_enabled() and current_tenant == DEFAULT_TENANT:
                        catalog = _shared_catalog(database)
                        products = {str(item["id"]): item for item in catalog["products"]}
                        items = []
                        for item in catalog["inventory"]:
                            if float(item.get("quantity") or 0) == 0:
                                continue
                            if store_filter and str(item.get("storeId") or "") != store_filter:
                                continue
                            product = products.get(str(item.get("productId") or ""), {})
                            items.append({
                                "productId": item.get("productId"),
                                "product": product.get("name") or item.get("productId"),
                                "storeId": item.get("storeId"),
                                "local": item.get("storeId"),
                                "quantity": item.get("quantity", 0),
                                "reservedQuantity": item.get("reservedQuantity", 0),
                                "minimumQuantity": item.get("minimumQuantity", 0),
                            })
                    else:
                        query = "SELECT product_id AS productId, store_id AS storeId, quantity, reserved_quantity AS reservedQuantity, minimum_quantity AS minimumQuantity FROM inventory WHERE tenant_id = ? AND quantity <> 0"
                        params = [current_tenant]
                        if store_filter:
                            query += " AND store_id = ?"
                            params.append(store_filter)
                        query += " ORDER BY store_id, product_id"
                        items = [dict(row) for row in database.execute(query, params).fetchall()]
                if not store_filter and (filters.get("consolidated") or [""])[0] == "1":
                    consolidated = {}
                    for item in items:
                        key = str(item.get("productId") or "")
                        row = consolidated.setdefault(key, {"productId": item.get("productId"), "product": item.get("product") or item.get("productId"), "quantity": 0, "reservedQuantity": 0, "minimumQuantity": 0})
                        row["quantity"] += float(item.get("quantity") or 0)
                        row["reservedQuantity"] += float(item.get("reservedQuantity") or 0)
                        row["minimumQuantity"] = max(row["minimumQuantity"], float(item.get("minimumQuantity") or 0))
                        row["local"] = "Todos los locales"
                    items = [item for item in consolidated.values() if float(item.get("quantity") or 0) != 0]
            elif collection == "fuelRecords":
                with connection() as database:
                    items = [dict(row) for row in database.execute("SELECT fecha AS date, carro AS vehicle, conductor AS driver, valor AS amount FROM gasolina ORDER BY fecha DESC, id DESC").fetchall()]
                items = filter_report_items(items, date_from, date_to, store_filter)
            else:
                with connection() as database:
                    state_row = database.execute("SELECT state_json FROM tenant_states WHERE tenant_id = ?", (current_tenant,)).fetchone()
                state = json.loads(state_row[0]) if state_row else {}
                items = state.get(collection, []) if isinstance(state.get(collection, []), list) else []
            columns, rows = report_display_payload(collection, items)
            report_title = REPORT_LABELS.get(collection, f"Reporte de {collection}")
            local_label = store_filter or "Todos los locales"
            pdf = make_pdf(report_title, columns, rows, local=local_label, usuario=authenticated_user(self)["username"])
            self.send_response(200)
            self.send_header("Content-Type", "application/pdf")
            self.send_header("Content-Disposition", f'attachment; filename="famimuebles-{collection}.pdf"')
            self.send_header("Content-Length", str(len(pdf)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(pdf)
            return
        if path.startswith("/api/report/") and path.endswith(".html"):
            collection = unquote(path.removeprefix("/api/report/").removesuffix(".html"))
            if collection not in DOMAIN_COLLECTIONS:
                self.send_json(404, {"error": "Reporte no disponible"})
                return
            with connection() as database:
                items = report_domain_items(database, collection, tenant_id(self))
            columns = sorted({key for item in items for key in item}) or ["id"]
            body = """<!doctype html><meta charset='utf-8'><title>Reporte FAMIMUEBLES</title><style>body{font:14px Arial;color:#172b3a}h1{font-size:22px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #ccd6dc;padding:7px;text-align:left}th{background:#e9f1f4}@media print{button{display:none}}</style><button onclick='print()'>Imprimir / Guardar PDF</button>"""
            body += f"<h1>FAMIMUEBLES - Reporte de {collection}</h1><table><thead><tr>{''.join(f'<th>{key}</th>' for key in columns)}</tr></thead><tbody>"
            escape_html = lambda value: (str(value).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;").replace("'", "&#39;"))
            body += "".join(f"<tr>{''.join(f'<td>{escape_html(item.get(key, ''))}</td>' for key in columns)}</tr>" for item in items) + "</tbody></table>"
            encoded = body.encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(encoded)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(encoded)
            return
        if path == "/api/backup":
            with connection() as database:
                current_tenant = tenant_id(self)
                state = database.execute("SELECT state_json FROM tenant_states WHERE tenant_id = ?", (current_tenant,)).fetchone()
                if state is None and current_tenant == DEFAULT_TENANT:
                    state = database.execute("SELECT state_json FROM app_state WHERE id = 1").fetchone()
                records = database.execute("SELECT collection, id, data_json FROM domain_records WHERE tenant_id = ?", (current_tenant,)).fetchall()
            payload = {"tenantId": current_tenant, "state": json.loads(state[0]) if state else None, "domainRecords": [{"collection": row[0], "id": row[1], "data": json.loads(row[2])} for row in records]}
            self.send_json(200, payload)
            return
        super().do_GET()

    def do_POST(self) -> None:
        path = urlparse(self.path).path
        try:
            payload = request_json(self)
            if path == "/api/local/publish":
                host = self.headers.get("Host", "").split(":", 1)[0].lower()
                if host not in {"127.0.0.1", "localhost", "::1"}:
                    self.send_json(403, {"error": "La publicacion solo esta disponible desde el servidor local."})
                    return
                user = authenticated_user(self)
                if not user:
                    self.send_json(401, {"error": "Autenticacion requerida"})
                    return
                if normalize_role(user.get("role")) != "ADMINISTRADOR":
                    self.send_json(403, {"error": "Solo el administrador puede publicar cambios."})
                    return
                self.send_json(200, publish_public_version())
                return
            if path == "/api/auth/logout":
                token = self.headers.get("Authorization", "").removeprefix("Bearer ").strip()
                with connection() as database:
                    database.execute("DELETE FROM auth_tokens WHERE token = ?", (token,))
                self.send_json(200, {"ok": True})
                return
            if path not in {"/api/auth/setup", "/api/auth/login", "/api/auth/telegram"} and not authenticated_user(self):
                self.send_json(401, {"error": "Autenticacion requerida"})
                return
            if path not in {"/api/auth/setup", "/api/auth/login", "/api/auth/telegram"} and not requested_tenant_allowed(self, payload):
                self.send_json(403, {"error": "Empresa no autorizada"})
                return
            if path not in {"/api/auth/setup", "/api/auth/login", "/api/auth/telegram"} and not can_access(self, path, "POST"):
                self.send_json(403, {"error": "Permiso insuficiente"})
                return
            if path == "/api/purchases/next-id":
                with connection() as database:
                    purchase_id = _reserve_purchase_id(database, tenant_id(self, payload))
                self.send_json(200, {"id": purchase_id})
                return
            if path == "/api/tenants":
                name = str(payload.get("name", "")).strip()
                slug = str(payload.get("slug", "")).strip().lower()
                if len(name) < 2 or len(slug) < 2:
                    raise ValueError("La empresa requiere nombre y slug validos")
                new_id = secrets.token_hex(10)
                with connection() as database:
                    tenant = _ensure_tenant_record(database, new_id, name, slug)
                    database.execute("UPDATE tenants SET plan = ?, active = ? WHERE id = ?", (str(payload.get("plan") or tenant.get("plan") or "starter"), 1, tenant["id"]))
                self.send_json(201, {"id": new_id, "name": name, "slug": slug})
                return
            if path == "/api/users":
                if normalize_role(authenticated_user(self).get("role")) != "ADMINISTRADOR":
                    self.send_json(403, {"error": "Solo el administrador puede crear usuarios"})
                    return
                username = str(payload.get("username", "")).strip()
                telegram_id = str(payload.get("telegramId", payload.get("telegram_id", ""))).strip()
                display_name = str(payload.get("displayName", payload.get("name", username))).strip() or username
                password = str(payload.get("password", ""))
                role = str(payload.get("role", "VENDEDOR")).strip().upper()
                active = 0 if payload.get("active") is False else 1
                if len(username) < 3 or len(password) < 8:
                    raise ValueError("El usuario requiere 3 caracteres y la clave 8")
                if role not in {"ADMINISTRADOR", "GERENTE", "CONTADOR", "SUPERVISOR", "BODEGA", "CAJERO", "VENDEDOR"}:
                    raise ValueError("Rol no valido")
                user_id = secrets.token_hex(8)
                with connection() as database:
                    database.execute("INSERT INTO auth_users (id, username, email, phone, password_hash, role, store_id, tenant_id, telegram_id, display_name, active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", (user_id, username, str(payload.get("email", "")).strip(), str(payload.get("phone", "")).strip(), password_hash(password), role, payload.get("storeId"), tenant_id(self, payload), telegram_id or None, display_name, active))
                    if tenant_id(self, payload) == DEFAULT_TENANT:
                        _sync_shared_app_user(database, telegram_id, bool(active), display_name, role, payload.get("storeId"))
                self.send_json(201, {"ok": True, "id": user_id, "username": username, "role": role, "telegramId": telegram_id, "displayName": display_name})
                return
            if path.startswith("/api/users/") and path.endswith("/permissions"):
                current_user = authenticated_user(self)
                if normalize_role(current_user.get("role")) != "ADMINISTRADOR":
                    self.send_json(403, {"error": "Solo el administrador puede cambiar permisos"})
                    return
                user_id = unquote(path.removeprefix("/api/users/").removesuffix("/permissions")).strip("/")
                permissions = payload.get("permissions")
                if not isinstance(permissions, list):
                    raise ValueError("Los permisos deben ser una lista")
                with connection() as database:
                    database.execute("DELETE FROM user_permissions WHERE tenant_id = ? AND user_id = ?", (tenant_id(self), user_id))
                    for permission in permissions:
                        resource = str(permission.get("resource", "")).strip()
                        action = str(permission.get("action", "")).strip().lower()
                        if resource and action in {"view", "create", "edit", "delete"}:
                            database.execute("INSERT INTO user_permissions (tenant_id, user_id, resource, action, allowed) VALUES (?, ?, ?, ?, ?)", (tenant_id(self), user_id, resource, action, 1 if permission.get("allowed") else 0))
                    database.execute("INSERT INTO audit_events (user_id, action, collection, record_id, data_json) VALUES (?, ?, ?, ?, ?)", (current_user["id"], "UPDATE", "user_permissions", user_id, json.dumps(permissions, ensure_ascii=False)))
                self.send_json(200, {"ok": True})
                return
            if path == "/api/auth/setup":
                username = str(payload.get("username", "")).strip()
                password = str(payload.get("password", ""))
                if len(username) < 3 or len(password) < 8:
                    raise ValueError("El usuario requiere 3 caracteres y la clave 8")
                tenant_id_value = str(payload.get("tenantId") or DEFAULT_TENANT).strip() or DEFAULT_TENANT
                tenant_name = str(payload.get("tenantName") or "").strip() or ("FAMIMUEBLES" if tenant_id_value == DEFAULT_TENANT else "Nueva empresa")
                tenant_slug = str(payload.get("tenantSlug") or "").strip().lower() or _normalize_tenant_slug(tenant_name)
                with connection() as database:
                    _ensure_auth_user_columns(database)
                    if database.execute("SELECT 1 FROM auth_users LIMIT 1").fetchone():
                        raise ValueError("El usuario inicial ya fue configurado")
                    _ensure_tenant_record(database, tenant_id_value, tenant_name, tenant_slug)
                    user_id = secrets.token_hex(8)
                    database.execute("INSERT INTO auth_users (id, username, password_hash, role, store_id, tenant_id, telegram_id, display_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", (user_id, username, password_hash(password), "ADMINISTRADOR", payload.get("storeId"), tenant_id_value, str(payload.get("telegramId", "")).strip() or None, str(payload.get("displayName", username)).strip() or username))
                    token = secrets.token_urlsafe(32)
                    database.execute("INSERT INTO auth_tokens (token, user_id, expires_at) VALUES (?, ?, datetime('now', '+30 days'))", (token, user_id))
                self.send_json(201, {"ok": True, "token": token, "user": {"id": user_id, "username": username, "email": str(payload.get("email", "")).strip(), "phone": str(payload.get("phone", "")).strip(), "role": "ADMINISTRADOR", "storeId": payload.get("storeId"), "telegramId": str(payload.get("telegramId", "")).strip()}})
                return
            if path == "/api/auth/login":
                username = str(payload.get("username", "")).strip()
                password = str(payload.get("password", ""))
                with connection() as database:
                    _ensure_auth_user_columns(database)
                    user = database.execute("SELECT * FROM auth_users WHERE LOWER(username) = LOWER(?) AND active = 1", (username,)).fetchone()
                    if not user or not password_matches(password, user["password_hash"]):
                        self.send_json(401, {"error": "Credenciales invalidas"})
                        return
                    token = secrets.token_urlsafe(32)
                    database.execute("INSERT INTO auth_tokens (token, user_id, expires_at) VALUES (?, ?, datetime('now', '+30 days'))", (token, user["id"]))
                login_display_name = _auth_user_value(user, "display_name", _auth_user_value(user, "username", username))
                login_email = _auth_user_value(user, "email", "")
                login_phone = _auth_user_value(user, "phone", "")
                login_telegram_id = _auth_user_value(user, "telegram_id", "")
                self.send_json(200, {"token": token, "user": {"id": user["id"], "username": user["username"], "email": login_email, "phone": login_phone, "role": user["role"], "storeId": user["store_id"], "telegramId": login_telegram_id, "displayName": login_display_name}})
                return
            if path == "/api/auth/telegram":
                if not verify_telegram_login(payload):
                    self.send_json(401, {"error": "La validacion de Telegram no es valida o ya expiro"})
                    return
                telegram_id = str(payload.get("id", "")).strip()
                with connection() as database:
                    _ensure_auth_user_columns(database)
                    user = database.execute("SELECT * FROM auth_users WHERE telegram_id = ? AND active = 1", (telegram_id,)).fetchone()
                    if not user:
                        self.send_json(403, {"error": "Este Telegram no esta vinculado a un usuario ERP activo"})
                        return
                    token = secrets.token_urlsafe(32)
                    database.execute("INSERT INTO auth_tokens (token, user_id, expires_at) VALUES (?, ?, datetime('now', '+30 days'))", (token, user["id"]))
                telegram_display_name = _auth_user_value(user, "display_name", _auth_user_value(user, "username", "Usuario"))
                telegram_email = _auth_user_value(user, "email", "")
                telegram_phone = _auth_user_value(user, "phone", "")
                telegram_user_id = _auth_user_value(user, "telegram_id", telegram_id)
                self.send_json(200, {"token": token, "user": {"id": user["id"], "username": user["username"], "email": telegram_email, "phone": telegram_phone, "role": user["role"], "storeId": user["store_id"], "telegramId": telegram_user_id, "displayName": telegram_display_name}})
                return
            if path == "/api/state":
                state = payload.get("state")
                if not isinstance(state, dict):
                    raise ValueError("El estado debe ser un objeto JSON")
                serialized = json.dumps(state, ensure_ascii=False, separators=(",", ":"))
                with connection() as database:
                    tenant = _ensure_tenant_record(database, tenant_id(self, payload), "Nueva empresa", tenant_id(self, payload))
                    database.execute("INSERT INTO tenant_states (tenant_id, state_json) VALUES (?, ?) ON CONFLICT(tenant_id) DO UPDATE SET state_json = excluded.state_json, updated_at = CURRENT_TIMESTAMP", (tenant["id"], serialized))
                self.send_json(200, {"ok": True, "backend": "postgres"})
                return
            if path in {"/api/catalog/store", "/api/catalog/product"}:
                if uses_shared_operational_schema(self, payload):
                    identifier = record_id(payload)
                    with connection() as database:
                        if path.endswith("/product"):
                            _, cached = claim_idempotency(database, self, payload, path)
                            if cached is not None:
                                self.send_json(200, cached)
                                return
                        if path.endswith("/store"):
                            code = str(payload.get("code") or identifier).strip()
                            name = str(payload.get("name", "")).strip()
                            if not code or not name:
                                raise ValueError("El local requiere codigo y nombre")
                            database.execute("INSERT INTO locales (nombre, direccion, telefono, activo) VALUES (%s, %s, %s, %s) ON CONFLICT (nombre) DO UPDATE SET direccion = EXCLUDED.direccion, telefono = EXCLUDED.telefono, activo = EXCLUDED.activo", (name, str(payload.get("address", "")), str(payload.get("phone", "")), payload.get("active") is not False))
                        else:
                            code = str(payload.get("code") or identifier).strip()
                            name = str(payload.get("name", "")).strip()
                            if not code or not name:
                                raise ValueError("El producto requiere codigo y nombre")
                            existing = database.execute("SELECT precio_minimo FROM productos WHERE codigo = %s", (code,)).fetchone()
                            existing_minimum_price = existing["precio_minimo"] if existing else 0
                            sale_price, minimum_price = _catalog_product_prices(payload, existing_minimum_price)
                            database.execute("INSERT INTO productos (codigo, nombre_producto, precio_compra, precio_venta, precio_minimo, activo) VALUES (%s, %s, %s, %s, %s, %s) ON CONFLICT (codigo) DO UPDATE SET nombre_producto = EXCLUDED.nombre_producto, precio_compra = EXCLUDED.precio_compra, precio_venta = EXCLUDED.precio_venta, precio_minimo = EXCLUDED.precio_minimo, activo = EXCLUDED.activo", (code, name, int(float(payload.get("cost", 0) or 0)), sale_price, minimum_price, "NO" if payload.get("active") is False else "SI"))
                            complete_idempotency(database, self, payload, path, 201, {"ok": True, "id": identifier})
                    self.send_json(201, {"ok": True, "id": identifier})
                    return
                current_tenant = tenant_id(self, payload)
                identifier = record_id(payload)
                with connection() as database:
                    if path.endswith("/store"):
                        code = str(payload.get("code", "")).strip()
                        name = str(payload.get("name", "")).strip()
                        if not code or not name:
                            raise ValueError("El local requiere codigo y nombre")
                        database.execute("INSERT INTO stores (id, tenant_id, code, name, address, phone) VALUES (?, ?, ?, ?, ?, ?)", (identifier, current_tenant, code, name, str(payload.get("address", "")), str(payload.get("phone", ""))))
                    else:
                        code = str(payload.get("code", "")).strip()
                        name = str(payload.get("name", "")).strip()
                        if not code or not name:
                            raise ValueError("El producto requiere codigo y nombre")
                        _, cached = claim_idempotency(database, self, payload, path)
                        if cached is not None:
                            self.send_json(200, cached)
                            return
                        sale_price, minimum_price = _catalog_product_prices(payload)
                        saved = database.execute("INSERT INTO products (id, tenant_id, code, name, reference, barcode, category, cost, sale_price, minimum_price, tax_rate) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET code = excluded.code, name = excluded.name, reference = excluded.reference, barcode = excluded.barcode, category = excluded.category, cost = excluded.cost, sale_price = excluded.sale_price, minimum_price = excluded.minimum_price, tax_rate = excluded.tax_rate WHERE products.tenant_id = excluded.tenant_id RETURNING id", (identifier, current_tenant, code, name, str(payload.get("reference", "")), str(payload.get("barcode", "")), str(payload.get("category", "")), float(payload.get("cost", 0)), sale_price, minimum_price, float(payload.get("taxRate", 0)))).fetchone()
                        if not saved:
                            raise ValueError("El identificador del producto ya pertenece a otra empresa")
                        response = {"ok": True, "id": identifier}
                        complete_idempotency(database, self, payload, path, 201, response)
                self.send_json(201, {"ok": True, "id": identifier})
                return
            if path == "/api/parity/conteo":
                action = str(payload.get("action") or "create").lower()
                user = authenticated_user(self)
                with connection() as database:
                    if action == "create":
                        local = str(payload.get("local") or "").strip()
                        products = payload.get("products") if isinstance(payload.get("products"), list) else []
                        if not local or not products:
                            raise ValueError("El conteo requiere local y productos")
                        row = database.execute("INSERT INTO conteo_sesiones (local, empleado, empleado_id, total_productos, productos_json, resultados_json, estado) VALUES (%s, %s, %s, %s, %s, %s, 'EN_PROCESO') RETURNING id", (local, user.get("username") or "ERP", str(user.get("id") or ""), len(products), json.dumps(products, ensure_ascii=False), "[]")).fetchone()
                        response = {"ok": True, "id": row[0], "status": "EN_PROCESO"}
                    elif action == "save":
                        session_id = int(payload.get("sessionId"))
                        results = payload.get("results") if isinstance(payload.get("results"), list) else []
                        database.execute("UPDATE conteo_sesiones SET resultados_json = %s, indice_actual = %s, fecha_actualizacion = CURRENT_TIMESTAMP WHERE id = %s AND estado = 'EN_PROCESO'", (json.dumps(results, ensure_ascii=False), len(results), session_id))
                        response = {"ok": True, "id": session_id, "saved": len(results)}
                    elif action == "apply":
                        session_id = int(payload.get("sessionId"))
                        session = database.execute("SELECT * FROM conteo_sesiones WHERE id = %s FOR UPDATE", (session_id,)).fetchone()
                        if not session:
                            raise ValueError("La sesion de conteo no existe")
                        results = payload.get("results") if isinstance(payload.get("results"), list) else json.loads(session.get("resultados_json") or "[]")
                        for item in results:
                            code = str(item.get("codigo") or item.get("code") or "").strip()
                            physical = int(item.get("cantidad_fisica", item.get("physical", 0)) or 0)
                            if not code or physical < 0:
                                raise ValueError("Cada resultado requiere codigo y cantidad fisica valida")
                            stock = database.execute("SELECT cantidad FROM inventarios WHERE local = %s AND codigo = %s FOR UPDATE", (session["local"], code)).fetchone()
                            if not stock:
                                product_name = str(item.get("descripcion") or item.get("name") or "").strip()
                                if not product_name:
                                    raise ValueError(f"El producto nuevo {code} requiere descripcion")
                                database.execute("INSERT INTO productos (codigo, nombre_producto, precio_compra, activo) VALUES (%s, %s, 0, 'SI') ON CONFLICT (codigo) DO NOTHING", (code, product_name))
                                database.execute("INSERT INTO inventarios (local, codigo, descripcion, cantidad) VALUES (%s, %s, %s, %s) ON CONFLICT (local, codigo) DO UPDATE SET cantidad = EXCLUDED.cantidad, actualizado = CURRENT_TIMESTAMP", (session["local"], code, product_name, physical))
                                system = 0
                            else:
                                system = int(stock["cantidad"] or 0)
                                database.execute("UPDATE inventarios SET cantidad = %s, actualizado = CURRENT_TIMESTAMP WHERE local = %s AND codigo = %s", (physical, session["local"], code))
                            database.execute("INSERT INTO conteo_fisico (sesion_id, local, cod, descripcion, cantidad_sistema, cantidad_fisica, diferencia, empleado, estado, motivo_diferencia, observacion) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, 'APLICADO', %s, %s)", (session_id, session["local"], code, item.get("descripcion") or "", system, physical, physical - system, user.get("username") or "ERP", item.get("motivo") or "", item.get("observacion") or ""))
                        database.execute("UPDATE conteo_sesiones SET resultados_json = %s, estado = 'CERRADO', fecha_cierre = CURRENT_TIMESTAMP, fecha_actualizacion = CURRENT_TIMESTAMP WHERE id = %s", (json.dumps(results, ensure_ascii=False), session_id))
                        response = {"ok": True, "id": session_id, "applied": len(results), "status": "CERRADO"}
                    else:
                        raise ValueError("Accion de conteo no valida")
                self.send_json(201, response)
                return
            if path == "/api/parity/sistecredito":
                action = str(payload.get("action") or "create").lower()
                if action in {"update", "edit"}:
                    sistecredito_id = payload.get("id")
                    if sistecredito_id in (None, ""):
                        raise ValueError("Falta el id del registro a editar")
                    fecha = str(payload.get("fecha") or payload.get("date") or "").strip()
                    if not fecha:
                        raise ValueError("La fecha es requerida para editar el registro")
                    with connection() as database:
                        database.execute("UPDATE sistecredito SET fecha = %s WHERE id = %s", (fecha, int(sistecredito_id)))
                    self.send_json(200, {"ok": True, "id": int(sistecredito_id), "fecha": fecha})
                    return
                amount = int(float(payload.get("valor") or payload.get("amount") or 0))
                if amount <= 0:
                    raise ValueError("El valor de Sistecrédito debe ser mayor que cero")
                with connection() as database:
                    row = database.execute("INSERT INTO sistecredito (vendedor, local, valor, metodo_pago) VALUES (%s, %s, %s, %s) RETURNING id", (str(payload.get("vendedor") or authenticated_user(self).get("username") or "ERP"), str(payload.get("local") or ""), amount, str(payload.get("metodo_pago") or "Sistecrédito"))).fetchone()
                self.send_json(201, {"ok": True, "id": row[0]})
                return
            if path == "/api/parity/gasolina":
                if not _postgres_enabled():
                    self.send_json(503, {"error": "La gasolina compartida requiere PostgreSQL"})
                    return
                values = fuel_record_values(payload)
                with connection() as database:
                    _, cached = claim_idempotency(database, self, payload, path)
                    if cached is not None:
                        self.send_json(200, cached)
                        return
                    row = database.execute(
                        "INSERT INTO gasolina (fecha, conductor, carro, kilometraje, galones, valor, local, factura, estacion) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s) RETURNING id, fecha, conductor, carro, kilometraje, galones, valor, local, factura, estacion",
                        (values["date"], values["driver"], values["vehicle"], values["mileage"], values["quantity"], values["amount"], values["storeId"], values["invoiceNumber"], values["station"]),
                    ).fetchone()
                    item = fuel_record_item(row)
                    response = {"ok": True, "id": item["id"], "item": item}
                    current_user = authenticated_user(self)
                    tenant = tenant_id(self, payload)
                    if should_create_fuel_account_payable(payload):
                        if payload.get("paidAtRegistration") is True:
                            account, payment = paid_fuel_account_records(item, payload.get("paymentMethod"), current_user)
                            records = (("accountsPayable", account), ("supplierPayments", payment))
                        else:
                            account, _ = pending_fuel_account_records(item)
                            records = (("accountsPayable", account),)
                        for collection, record in records:
                            database.execute(
                                "INSERT INTO domain_records (tenant_id, collection, id, data_json, version) VALUES (?, ?, ?, ?, 1) ON CONFLICT(tenant_id, collection, id) DO UPDATE SET data_json = excluded.data_json, version = domain_records.version + 1, updated_at = CURRENT_TIMESTAMP",
                                (tenant, collection, record["id"], json.dumps(record, ensure_ascii=False, separators=(",", ":"))),
                            )
                        response["account"] = account
                        if payload.get("paidAtRegistration") is True:
                            response["payment"] = payment
                    complete_idempotency(database, self, payload, path, 201, response)
                    database.execute(
                        "INSERT INTO audit_events (user_id, action, collection, record_id, data_json) VALUES (?, ?, ?, ?, ?)",
                        (current_user["id"], "CREATE", "fuelRecords", item["id"], json.dumps(item, ensure_ascii=False)),
                    )
                self.send_json(201, response)
                return
            if path == "/api/parity/nomina":
                start = str(payload.get("fecha_inicio") or payload.get("start") or "").strip()
                end = str(payload.get("fecha_fin") or payload.get("end") or "").strip()
                local = str(payload.get("local") or "").strip()
                rate = float(payload.get("porciento_comision") or payload.get("commissionRate") or 0)
                action = str(payload.get("action") or "preview").lower()
                if not start or not end or not local or rate < 0:
                    raise ValueError("La nómina requiere fechas, local y comisión válida")
                with connection() as database:
                    if not rate:
                        configured_rate = database.execute("SELECT valor FROM config_nomina WHERE UPPER(nombre_parametro) IN ('PORCENTAJE_COMISION', 'COMISION_GENERAL') ORDER BY id DESC LIMIT 1").fetchone()
                        rate = float(configured_rate["valor"] or 0) if configured_rate else 0
                    if rate > 1:
                        rate /= 100
                    sales = database.execute("""
                        SELECT m.vendedor,
                               COALESCE(SUM(mp.precio_total), 0) AS sales,
                               COALESCE(SUM(CASE WHEN UPPER(COALESCE(cp.comisionable, 'NO')) = 'SI' AND UPPER(COALESCE(cp.estado, 'ACTIVO')) <> 'INACTIVO' THEN mp.precio_total ELSE 0 END), 0) AS commissionable_sales
                        FROM movimientos m
                        JOIN movimiento_productos mp ON mp.movimiento_id = m.id
                        LEFT JOIN comisiones_productos cp ON cp.codigo = mp.codigo
                        WHERE UPPER(m.tipo) = 'VENTA'
                          AND UPPER(COALESCE(m.estado, '')) <> 'VENTA_NO_REGISTRADA'
                          AND m.local_origen = %s AND m.fecha::date BETWEEN %s AND %s
                        GROUP BY m.vendedor ORDER BY m.vendedor
                    """, (local, start, end)).fetchall()
                    configured_employees = database.execute("SELECT nombre, nombre_venta, salario_base, local FROM empleados_nomina WHERE UPPER(COALESCE(estado, 'ACTIVO')) = 'ACTIVO' AND (COALESCE(local, '') = '' OR local = %s)", (local,)).fetchall()
                    config = {}
                    for item in configured_employees:
                        for name in (item["nombre"], item["nombre_venta"]):
                            if name:
                                config[str(name).strip().casefold()] = {"salario_base": item["salario_base"]}
                    config.update({str(item.get("empleado") or item.get("name") or ""): item for item in (payload.get("employees") if isinstance(payload.get("employees"), list) else [])})
                    configured_by_key = {str(key).casefold(): value for key, value in config.items()}
                    employees = []
                    for sale in sales:
                        seller = str(sale["vendedor"] or "").strip()
                        item = configured_by_key.get(seller.casefold(), {})
                        salary = int(item.get("salario_base") or item.get("salary") or 0)
                        commissionable_sales = int(sale["commissionable_sales"] or 0)
                        commission = int(commissionable_sales * rate)
                        discount = int(item.get("descuentos") or item.get("discount") or 0)
                        employees.append({"empleado": seller, "ventas_totales": int(sale["sales"] or 0), "ventas_comisionables": commissionable_sales, "salario_base": salary, "comision": commission, "descuentos": discount, "neto": max(0, salary + commission - discount), "estado": "OK" if item else "SIN_CONFIGURAR"})
                    for name, item in configured_by_key.items():
                        if not any(str(employee["empleado"]).strip().casefold() == name for employee in employees):
                            salary = int(item.get("salario_base") or item.get("salary") or 0)
                            employees.append({"empleado": name, "ventas_totales": 0, "ventas_comisionables": 0, "salario_base": salary, "comision": 0, "descuentos": int(item.get("descuentos") or item.get("discount") or 0), "neto": salary, "estado": "SIN_VENTAS"})
                    total = sum(item["neto"] for item in employees)
                    if action == "close":
                        pending = [item["empleado"] for item in employees if item["estado"] == "SIN_CONFIGURAR"]
                        if pending:
                            raise ValueError("Configura el salario de: " + ", ".join(pending))
                        period = database.execute("INSERT INTO nomina_periodos (fecha_inicio, fecha_fin, local, porciento_comision, estado, total_nomina, generado_por) VALUES (%s, %s, %s, %s, 'CERRADA', %s, %s) ON CONFLICT (fecha_inicio, fecha_fin, local) DO NOTHING RETURNING id", (start, end, local, rate, total, authenticated_user(self).get("username") or "ERP")).fetchone()
                        if not period:
                            raise ValueError("Ya existe una nómina cerrada para ese período y local")
                        for item in employees:
                            database.execute("INSERT INTO nomina_empleados (nomina_periodo_id, empleado, nombre, salario_base, ventas_comisionables, comision, descuentos, neto) VALUES (%s, %s, %s, %s, %s, %s, %s, %s)", (period[0], item["empleado"], item["empleado"], item["salario_base"], item["ventas_comisionables"], item["comision"], item["descuentos"], item["neto"]))
                        response = {"ok": True, "id": period[0], "status": "CERRADA", "total": total, "employees": employees}
                    else:
                        response = {"ok": True, "status": "PREVISUALIZACION", "total": total, "employees": employees}
                self.send_json(201, response)
                return
            if path == "/api/parity/nomina/config":
                kind = str(payload.get("kind") or "").lower()
                with connection() as database:
                    if kind == "parameter":
                        name = str(payload.get("name") or "").strip()
                        value = str(payload.get("value") or "").strip()
                        if not name:
                            raise ValueError("El parámetro requiere nombre")
                        database.execute("INSERT INTO config_nomina (nombre_parametro, valor) VALUES (%s, %s) ON CONFLICT (nombre_parametro) DO UPDATE SET valor = EXCLUDED.valor", (name, value))
                    elif kind == "employee":
                        employee_id = str(payload.get("id_telegram") or payload.get("id") or "").strip()
                        name = str(payload.get("nombre") or payload.get("name") or "").strip()
                        if not employee_id or not name:
                            raise ValueError("El empleado requiere identificador y nombre")
                        database.execute("INSERT INTO empleados_nomina (id_telegram, nombre, nombre_venta, salario_base, local, estado) VALUES (%s, %s, %s, %s, %s, %s) ON CONFLICT (id_telegram) DO UPDATE SET nombre = EXCLUDED.nombre, nombre_venta = EXCLUDED.nombre_venta, salario_base = EXCLUDED.salario_base, local = EXCLUDED.local, estado = EXCLUDED.estado", (employee_id, name, str(payload.get("nombre_venta") or name), int(float(payload.get("salario_base") or 0)), str(payload.get("local") or ""), str(payload.get("estado") or "ACTIVO")))
                    elif kind == "product":
                        code = str(payload.get("codigo") or "").strip()
                        if not code:
                            raise ValueError("El producto comisionable requiere código")
                        database.execute("INSERT INTO comisiones_productos (codigo, producto, comision, comisionable, estado) VALUES (%s, %s, %s, %s, %s) ON CONFLICT (codigo) DO UPDATE SET producto = EXCLUDED.producto, comision = EXCLUDED.comision, comisionable = EXCLUDED.comisionable, estado = EXCLUDED.estado", (code, str(payload.get("producto") or ""), float(payload.get("comision") or 0), str(payload.get("comisionable") or "SI"), str(payload.get("estado") or "ACTIVO")))
                    else:
                        raise ValueError("Tipo de configuración de nómina no válido")
                self.send_json(201, {"ok": True, "kind": kind})
                return
            if path == "/api/shared-purchase":
                if not _postgres_enabled():
                    raise ValueError("La recepcion compartida requiere PostgreSQL")
                with connection() as database:
                    result = _create_shared_purchase_entry(database, payload, authenticated_user(self), self)
                self.send_json(201, result)
                return
            if path == "/api/shared-transfer":
                if not _postgres_enabled():
                    self.send_json(503, {"error": "Los traslados compartidos requieren PostgreSQL"})
                    return
                with connection() as database:
                    result = _create_shared_transfer(database, payload, authenticated_user(self), self)
                self.send_json(201, result)
                return
            if path == "/api/catalog/inventory-movement":
                if uses_shared_operational_schema(self, payload):
                    product_id = str(payload.get("productId", "")).strip()
                    store_id = str(payload.get("storeId", "")).strip()
                    raw_quantity = float(payload.get("quantity", 0) or 0)
                    if not __import__("math").isfinite(raw_quantity) or raw_quantity != int(raw_quantity):
                        raise ValueError("La cantidad debe ser un numero entero finito")
                    quantity = int(raw_quantity)
                    movement_type = str(payload.get("movementType", "ENTRADA")).upper()
                    if not product_id or not store_id or (movement_type != "AJUSTE" and quantity <= 0):
                        raise ValueError("Producto, local y cantidad valida son obligatorios")
                    enforce_user_store_proxy(authenticated_user(self), store_id)
                    with connection() as database:
                        _, cached = claim_idempotency(database, self, payload, path)
                        if cached is not None:
                            self.send_json(200, cached)
                            return
                        if not database.execute("SELECT 1 FROM locales WHERE nombre = %s AND activo = TRUE", (store_id,)).fetchone():
                            raise ValueError("El local no existe o esta inactivo")
                        if not database.execute("SELECT 1 FROM productos WHERE codigo = %s AND UPPER(COALESCE(activo, 'SI')) <> 'NO'", (product_id,)).fetchone():
                            raise ValueError("El producto no existe o esta inactivo")
                        row = database.execute("SELECT cantidad FROM inventarios WHERE local = %s AND codigo = %s FOR UPDATE", (store_id, product_id)).fetchone()
                        current = int(row["cantidad"] or 0) if row else 0
                        if movement_type == "AJUSTE":
                            target = int(float(payload.get("targetQuantity", -1)))
                            if target < 0:
                                raise ValueError("La nueva cantidad debe ser un entero mayor o igual a cero")
                            signed = target - current
                        else:
                            signed = quantity if movement_type in {"ENTRADA", "COMPRA", "TRASLADO_ENTRADA", "DEVOLUCION_CLIENTE"} else -quantity
                        if current + signed < 0:
                            raise ValueError("El stock no puede quedar negativo")
                        if row:
                            database.execute("UPDATE inventarios SET cantidad = cantidad + %s, actualizado = CURRENT_TIMESTAMP WHERE local = %s AND codigo = %s", (signed, store_id, product_id))
                        else:
                            database.execute("INSERT INTO inventarios (local, codigo, descripcion, cantidad) SELECT %s, codigo, nombre_producto, %s FROM productos WHERE codigo = %s", (store_id, signed, product_id))
                        cursor = database.execute("INSERT INTO movimientos (tipo, estado, local_origen, empleado, observacion) VALUES (%s, 'COMPLETADO', %s, %s, %s) RETURNING id", (movement_type, store_id, authenticated_user(self)["username"], str(payload.get("note", ""))))
                        movement_id = cursor.fetchone()[0]
                        movement_quantity = abs(signed) if movement_type == "AJUSTE" else quantity
                        database.execute("INSERT INTO movimiento_productos (movimiento_id, codigo, cantidad, entrada, salida) VALUES (%s, %s, %s, %s, %s)", (movement_id, product_id, movement_quantity, signed if signed > 0 else 0, abs(signed) if signed < 0 else 0))
                        response = {"ok": True, "id": movement_id, "quantity": current + signed}
                        complete_idempotency(database, self, payload, path, 201, response)
                    self.send_json(201, response)
                    return
                current_tenant = tenant_id(self, payload)
                product_id = str(payload.get("productId", "")).strip()
                store_id = str(payload.get("storeId", "")).strip()
                enforce_user_store(self, store_id)
                movement_type = str(payload.get("movementType", "ENTRADA")).upper()
                movement_id = record_id(payload)
                if not product_id or not store_id:
                    raise ValueError("Producto y local son obligatorios")
                if movement_type == "AJUSTE":
                    target_value = float(payload.get("targetQuantity", -1))
                    if not __import__("math").isfinite(target_value) or target_value != int(target_value) or target_value < 0:
                        raise ValueError("La nueva cantidad debe ser un entero mayor o igual a cero")
                    target_quantity = int(target_value)
                else:
                    quantity = float(payload.get("quantity", 0))
                    if not quantity or not __import__("math").isfinite(quantity):
                        raise ValueError("La cantidad debe ser un numero finito mayor que cero")
                    target_quantity = None
                signed_quantity = 0 if movement_type == "AJUSTE" else (
                    abs(quantity) if movement_type in {"ENTRADA", "COMPRA", "TRASLADO_ENTRADA", "DEVOLUCION_CLIENTE"} else -abs(quantity)
                )
                with connection() as database:
                    _, cached = claim_idempotency(database, self, payload, path)
                    if cached is not None:
                        self.send_json(200, cached)
                        return
                    if not database.execute("SELECT 1 FROM products WHERE id = ? AND tenant_id = ?", (product_id, current_tenant)).fetchone() or not database.execute("SELECT 1 FROM stores WHERE id = ? AND tenant_id = ?", (store_id, current_tenant)).fetchone():
                        raise ValueError("El producto o local no pertenece a la empresa")
                    database.execute("INSERT OR IGNORE INTO inventory (tenant_id, product_id, store_id) VALUES (?, ?, ?)", (current_tenant, product_id, store_id))
                    row = database.execute("SELECT quantity FROM inventory WHERE tenant_id = ? AND product_id = ? AND store_id = ? FOR UPDATE", (current_tenant, product_id, store_id)).fetchone()
                    current_quantity = float(row[0])
                    if movement_type == "AJUSTE":
                        signed_quantity = target_quantity - current_quantity
                    next_quantity = current_quantity + signed_quantity
                    if next_quantity < 0:
                        raise ValueError("El stock no puede quedar negativo")
                    database.execute("UPDATE inventory SET quantity = ?, updated_at = CURRENT_TIMESTAMP WHERE tenant_id = ? AND product_id = ? AND store_id = ?", (next_quantity, current_tenant, product_id, store_id))
                    database.execute("INSERT INTO inventory_movements (id, tenant_id, product_id, store_id, movement_type, quantity, reference_id, note, user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", (movement_id, current_tenant, product_id, store_id, movement_type, signed_quantity, payload.get("referenceId"), str(payload.get("note", "")), authenticated_user(self)["id"]))
                    response = {"ok": True, "id": movement_id, "quantity": next_quantity}
                    complete_idempotency(database, self, payload, path, 201, response)
                self.send_json(201, response)
                return
            if path == "/api/catalog/sale-item":
                sale_id = str(payload.get("saleId", "")).strip()
                product_id = str(payload.get("productId", "")).strip()
                quantity = float(payload.get("quantity", 0) or 0)
                price = float(payload.get("unitPrice", payload.get("price", 0)) or 0)
                if not sale_id or not product_id or quantity <= 0 or quantity != int(quantity) or price < 0 or not __import__("math").isfinite(quantity + price):
                    raise ValueError("Venta, producto, cantidad y valor son obligatorios y validos")
                quantity = int(quantity)
                if uses_shared_operational_schema(self, payload):
                    with connection() as database:
                        _, cached = claim_idempotency(database, self, payload, path)
                        if cached is not None:
                            self.send_json(200, cached)
                            return
                        sale = database.execute("SELECT id, local_origen AS store_id, factura, cliente, metodo_pago FROM movimientos WHERE (id = %s OR factura = %s) AND UPPER(COALESCE(tipo, '')) = 'VENTA' ORDER BY id DESC LIMIT 1 FOR UPDATE", (sale_id, sale_id)).fetchone()
                        if not sale:
                            raise ValueError("No se encontro la factura")
                        store_id = str(sale["store_id"] or "").strip()
                        enforce_user_store_proxy(authenticated_user(self), store_id)
                        product = database.execute("SELECT nombre_producto FROM productos WHERE codigo = %s AND UPPER(COALESCE(activo, 'SI')) <> 'NO'", (product_id,)).fetchone()
                        stock = database.execute("SELECT cantidad FROM inventarios WHERE local = %s AND codigo = %s FOR UPDATE", (store_id, product_id)).fetchone()
                        if not product or not stock or int(stock["cantidad"] or 0) < quantity:
                            raise ValueError("Producto inexistente o stock insuficiente")
                        database.execute("UPDATE inventarios SET cantidad = cantidad - %s, actualizado = CURRENT_TIMESTAMP WHERE local = %s AND codigo = %s", (quantity, store_id, product_id))
                        database.execute("INSERT INTO movimiento_productos (movimiento_id, codigo, descripcion, cantidad, precio_unitario, precio_total, entrada, salida) VALUES (%s, %s, %s, %s, %s, %s, 0, %s)", (sale["id"], product_id, product["nombre_producto"], quantity, price, quantity * price, quantity))
                        response = {"ok": True, "saleId": sale_id, "quantity": quantity}
                        complete_idempotency(database, self, payload, path, 201, response)
                    self.send_json(201, response)
                    return
                current_tenant = tenant_id(self, payload)
                with connection() as database:
                    _, cached = claim_idempotency(database, self, payload, path)
                    if cached is not None:
                        self.send_json(200, cached)
                        return
                    sale = database.execute("SELECT store_id FROM sales WHERE tenant_id = ? AND id = ?", (current_tenant, sale_id)).fetchone()
                    if not sale:
                        raise ValueError("No se encontro la factura")
                    store_id = str(sale[0])
                    enforce_user_store(self, store_id)
                    product = database.execute("SELECT 1 FROM products WHERE tenant_id = ? AND id = ? AND active = 1", (current_tenant, product_id)).fetchone()
                    stock = database.execute("SELECT quantity FROM inventory WHERE tenant_id = ? AND product_id = ? AND store_id = ?", (current_tenant, product_id, store_id)).fetchone()
                    if not product or not stock or float(stock[0]) < quantity:
                        raise ValueError("Producto inexistente o stock insuficiente")
                    database.execute("INSERT INTO sale_items (sale_id, product_id, quantity, unit_price, tax_rate) VALUES (?, ?, ?, ?, 0) ON CONFLICT(sale_id, product_id) DO UPDATE SET quantity = sale_items.quantity + excluded.quantity, unit_price = excluded.unit_price", (sale_id, product_id, quantity, price))
                    database.execute("UPDATE sales SET total = total + ? WHERE tenant_id = ? AND id = ?", (quantity * price, current_tenant, sale_id))
                    database.execute("UPDATE inventory SET quantity = quantity - ?, updated_at = CURRENT_TIMESTAMP WHERE tenant_id = ? AND product_id = ? AND store_id = ?", (quantity, current_tenant, product_id, store_id))
                    movement_id = f"{sale_id}-ADIC-{product_id}-{int(__import__('time').time() * 1000)}"
                    database.execute("INSERT INTO inventory_movements (id, tenant_id, product_id, store_id, movement_type, quantity, reference_id, note, user_id) VALUES (?, ?, ?, ?, 'VENTA', ?, ?, ?, ?)", (movement_id, current_tenant, product_id, store_id, -quantity, sale_id, f"Producto agregado a venta {sale_id}", authenticated_user(self)["id"]))
                    response = {"ok": True, "saleId": sale_id, "quantity": quantity}
                    complete_idempotency(database, self, payload, path, 201, response)
                self.send_json(201, response)
                return
            if path == "/api/catalog/sale":
                if uses_shared_operational_schema(self, payload):
                    with connection() as database:
                        result = _create_shared_sale(database, payload, authenticated_user(self), self)
                    self.send_json(201, {"ok": True, **result})
                    return
                current_tenant = tenant_id(self, payload)
                sale_id = record_id(payload)
                store_id = str(payload.get("storeId", "")).strip()
                enforce_user_store(self, store_id)
                items = payload.get("items")
                transport = float(payload.get("transport", 0) or 0)
                invoice_number = str(payload.get("invoiceNumber", "")).strip()
                if not store_id or not isinstance(items, list) or not items or not invoice_number:
                    raise ValueError("La venta requiere local, numero de factura fisica y productos")
                if transport < 0 or not __import__("math").isfinite(transport):
                    raise ValueError("El transporte no es valido")
                with connection() as database:
                    if not database.execute("SELECT 1 FROM stores WHERE id = ? AND tenant_id = ?", (store_id, current_tenant)).fetchone():
                        raise ValueError("El local no pertenece a la empresa")
                    total = 0.0
                    for item in items:
                        product_id = str(item.get("productId", "")).strip()
                        quantity = float(item.get("quantity", 0))
                        price = float(item.get("unitPrice", item.get("price", 0)))
                        if not product_id or quantity <= 0 or price < 0 or not __import__("math").isfinite(quantity + price):
                            raise ValueError("Producto, cantidad y precio invalidos")
                        product = database.execute("SELECT 1 FROM products WHERE id = ? AND tenant_id = ?", (product_id, current_tenant)).fetchone()
                        row = database.execute("SELECT quantity FROM inventory WHERE tenant_id = ? AND product_id = ? AND store_id = ?", (current_tenant, product_id, store_id)).fetchone()
                        if not product or not row or float(row[0]) < quantity:
                            raise ValueError("Stock insuficiente o producto inexistente")
                        total += quantity * price
                    total += transport
                    sale_date = str(payload.get("date") or payload.get("fecha") or payload.get("createdAt") or "").strip()[:10]
                    database.execute("INSERT INTO sales (id, tenant_id, store_id, customer_id, invoice_number, total, payment_method, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", (sale_id, current_tenant, store_id, payload.get("customerId"), invoice_number, total, str(payload.get("paymentMethod", "")), sale_date or __import__('datetime').datetime.utcnow().strftime('%Y-%m-%dT%H:%M:%S')))
                    for item in items:
                        product_id = str(item["productId"])
                        quantity = float(item["quantity"])
                        price = float(item.get("unitPrice", item.get("price", 0)))
                        database.execute("INSERT INTO sale_items (sale_id, product_id, quantity, unit_price, tax_rate) VALUES (?, ?, ?, ?, ?)", (sale_id, product_id, quantity, price, float(item.get("taxRate", 0))))
                        database.execute("UPDATE inventory SET quantity = quantity - ?, updated_at = CURRENT_TIMESTAMP WHERE tenant_id = ? AND product_id = ? AND store_id = ?", (quantity, current_tenant, product_id, store_id))
                        database.execute("INSERT INTO inventory_movements (id, tenant_id, product_id, store_id, movement_type, quantity, reference_id, user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", (f"{sale_id}-{product_id}", current_tenant, product_id, store_id, "VENTA", -quantity, sale_id, authenticated_user(self)["id"]))
                    payment_method = str(payload.get("paymentMethod", "")).lower()
                    if "siste" not in payment_method and ("credito" in payment_method or "crédito" in payment_method):
                        credit_id = f"CR-{sale_id}"
                        credit_initial = float(payload.get("creditInitial", 0) or 0)
                        credit_installments = int(payload.get("creditInstallments", 6) or 6)
                        if credit_initial < 0 or credit_initial > total or not __import__("math").isfinite(credit_initial):
                            raise ValueError("La cuota inicial no es valida")
                        if credit_installments < 1:
                            raise ValueError("El numero de cuotas debe ser mayor que cero")
                        financed_amount = total - credit_initial
                        credit = {"id": credit_id, "saleId": sale_id, "customerId": payload.get("customerId"), "total": total, "originalAmount": total, "initial": credit_initial, "downPayment": credit_initial, "paid": 0, "financedAmount": financed_amount, "installmentsCount": credit_installments, "installmentAmount": financed_amount / credit_installments, "status": "Al dia", "createdAt": payload.get("date")}
                        database.execute("INSERT INTO domain_records (tenant_id, collection, id, data_json) VALUES (?, ?, ?, ?)", (current_tenant, "credits", credit_id, json.dumps(credit, ensure_ascii=False)))
                    elif "apartado" in payment_method:
                        apart_id = f"APT-{sale_id}"
                        apart = {"id": apart_id, "saleId": sale_id, "customerId": payload.get("customerId"), "storeId": store_id, "total": total, "paid": 0, "status": "Activo", "items": items, "createdAt": payload.get("date")}
                        database.execute("INSERT INTO domain_records (tenant_id, collection, id, data_json) VALUES (?, ?, ?, ?)", (current_tenant, "apartados", apart_id, json.dumps(apart, ensure_ascii=False)))
                    talonario = _update_talonario_for_sale(database, current_tenant, payload)
                response = {"ok": True, "id": sale_id, "total": total}
                if talonario:
                    response["talonario"] = talonario
                self.send_json(201, response)
                return
            if path == "/api/catalog/historical-sale":
                with connection() as database:
                    result = _create_historical_sale(database, payload, authenticated_user(self), self)
                self.send_json(201, result)
                return
            if path == "/api/shared-payment":
                kind = str(payload.get("kind", "")).lower()
                record_id_value = str(payload.get("id", "")).strip()
                amount = float(payload.get("amount", 0) or 0)
                if not __import__("math").isfinite(amount):
                    raise ValueError("El monto del abono debe ser finito")
                if kind == "credit":
                    if not record_id_value or amount <= 0 or int(amount) != amount:
                        raise ValueError("El abono requiere un credito y un monto entero valido")
                    with connection() as database:
                        _, cached = claim_idempotency(database, self, payload, path)
                        if cached is not None:
                            self.send_json(200, cached)
                            return
                        response = _apply_credit_payment(database, int(record_id_value), int(amount), authenticated_user(self), str(payload.get("method") or "Efectivo"), str(payload.get("receiptNumber") or ""))
                        complete_idempotency(database, self, payload, path, 201, response)
                    self.send_json(201, response)
                    return
                if kind == "apartado" and not record_id_value:
                    raise ValueError("El abono requiere un apartado y un monto valido")
                if kind == "mora":
                    with connection() as database:
                        rows = database.execute(
                            "SELECT cc.id, cc.credito_id, cc.numero_cuota, cc.fecha_vencimiento, cc.valor_programado, cc.valor_pagado, c.cliente, c.factura, c.local FROM cuotas_credito cc JOIN creditos c ON c.id = cc.credito_id WHERE cc.fecha_vencimiento < CURRENT_DATE AND cc.valor_pagado < cc.valor_programado AND UPPER(c.estado) = 'PENDIENTE' ORDER BY cc.fecha_vencimiento"
                        ).fetchall()
                        fresh = []
                        for row in rows:
                            database.execute("UPDATE cuotas_credito SET estado = 'VENCIDA', actualizado_en = CURRENT_TIMESTAMP WHERE id = %s", (row["id"],))
                            inserted = database.execute("INSERT INTO notificaciones_mora (cuota_id) VALUES (%s) ON CONFLICT (cuota_id, fecha) DO NOTHING RETURNING id", (row["id"],)).fetchone()
                            if inserted:
                                fresh.append(dict(row))
                    self.send_json(200, {"ok": True, "items": fresh})
                    return
                if kind != "apartado":
                    raise ValueError("Tipo de operacion financiera no valido")
                if kind != "apartado" or not record_id_value or amount <= 0:
                    raise ValueError("El abono requiere un apartado y un monto valido")
                with connection() as database:
                    _, cached = claim_idempotency(database, self, payload, path)
                    if cached is not None:
                        self.send_json(200, cached)
                        return
                    apartado = database.execute("SELECT valor_total, valor_pagado, saldo_pendiente, estado, local, numero_recibo FROM apartados WHERE id = %s FOR UPDATE", (record_id_value,)).fetchone()
                    if not apartado:
                        raise ValueError("No se encontro el apartado en PostgreSQL")
                    balance = float(apartado["saldo_pendiente"] or 0)
                    if amount > balance:
                        raise ValueError("El abono no puede superar el saldo pendiente")
                    previous_paid = float(apartado["valor_pagado"] or 0)
                    next_paid = previous_paid + amount
                    next_balance = max(0, balance - amount)
                    database.execute("UPDATE apartados SET valor_pagado = %s, saldo_pendiente = %s, estado = %s, actualizado_en = CURRENT_TIMESTAMP WHERE id = %s", (next_paid, next_balance, "PAGADO" if next_balance == 0 else apartado["estado"], record_id_value))
                    next_receipt = payload.get("receiptNumber") or apartado["numero_recibo"]
                    database.execute("INSERT INTO abonos_apartados (apartado_id, fecha, usuario, vendedor, local, valor_abono, saldo_anterior, saldo_nuevo, metodo_pago, observacion, numero_recibo) VALUES (%s, CURRENT_TIMESTAMP, %s, %s, %s, %s, %s, %s, %s, %s, %s)", (record_id_value, str(authenticated_user(self)["username"]), str(authenticated_user(self)["username"]), apartado["local"], amount, balance, next_balance, str(payload.get("method") or "Efectivo"), "Abono registrado desde ERP", next_receipt))
                    delivery = _liquidate_shared_apartado(database, int(record_id_value), authenticated_user(self)) if next_balance == 0 else None
                    response = {"ok": True, "id": record_id_value, "balance": next_balance, "delivery": delivery}
                    complete_idempotency(database, self, payload, path, 201, response)
                self.send_json(201, response)
                return
            if path == "/api/shared-apartado":
                with connection() as database:
                    response = update_shared_apartado(database, payload)
                self.send_json(200, response)
                return
            if path.startswith("/api/domain/"):
                if path == "/api/domain/talonarios/send":
                    with connection() as database:
                        source, destination = send_talonario(
                            database,
                            tenant_id(self, payload),
                            str(payload.get("sourceId") or ""),
                            str(payload.get("destinationStoreId") or ""),
                            str(payload.get("destinationName") or ""),
                            str(payload.get("sentAt") or ""),
                            str(authenticated_user(self).get("id") or ""),
                        )
                    self.send_json(201, {"ok": True, "source": source, "destination": destination})
                    return
                warranty_action_match = re.fullmatch(r"/api/domain/warranties/([^/]+)/action", path)
                if warranty_action_match:
                    warranty_id = unquote(warranty_action_match.group(1)).strip()
                    action = str(payload.get("action", "")).strip().lower()
                    status_by_action = {
                        "receive": "RECIBIDO",
                        "cancel": "CANCELADO",
                        "supplier-send": "EN_PROVEEDOR",
                        "supplier-return": "RECIBIDO",
                    }
                    if action not in status_by_action:
                        self.send_json(400, {"error": "Accion de garantia no valida"})
                        return
                    with connection() as database:
                        if not _postgres_enabled():
                            self.send_json(503, {"error": "Las garantias compartidas requieren PostgreSQL"})
                            return
                        existing = database.execute("SELECT id, estado, local_recibido, codigo_recibido, descripcion_recibido, cantidad_recibida, vendedor_recibido, codigo, descripcion, cantidad FROM garantias WHERE id = %s FOR UPDATE", (warranty_id,)).fetchone()
                        if not existing:
                            self.send_json(404, {"error": "Garantia no encontrada"})
                            return
                        status = status_by_action[action]
                        received_local = str(payload.get("localRecibido") or existing["local_recibido"] or "").strip()
                        if action == "receive" and not received_local:
                            raise ValueError("Debes indicar el local donde se recibe la garantia")
                        if action == "receive":
                            database.execute("UPDATE garantias SET estado = %s, local_recibido = %s, fecha_recibido = COALESCE(fecha_recibido, CURRENT_TIMESTAMP) WHERE id = %s", (status, received_local, warranty_id))
                        else:
                            database.execute("UPDATE garantias SET estado = %s WHERE id = %s", (status, warranty_id))
                        previous_status = str(existing["estado"] or "").upper()
                        code = existing["codigo_recibido"] or existing["codigo"]
                        description = existing["descripcion_recibido"] or existing["descripcion"] or ""
                        quantity = int(existing["cantidad_recibida"] or existing["cantidad"] or 0)
                        local = received_local if action == "receive" else existing["local_recibido"] or ""
                        if action == "receive" and previous_status != "RECIBIDO" and local and code and quantity > 0:
                            database.execute(
                                """
                                INSERT INTO inventario_garantias (local, codigo, descripcion, cantidad)
                                VALUES (%s, %s, %s, %s)
                                ON CONFLICT (local, codigo) DO UPDATE SET cantidad = inventario_garantias.cantidad + EXCLUDED.cantidad, descripcion = EXCLUDED.descripcion, actualizado = CURRENT_TIMESTAMP
                                """,
                                (local, code, description, quantity),
                            )
                        if action == "supplier-send" and previous_status != "EN_PROVEEDOR" and local and code and quantity > 0:
                            changed = database.execute(
                                "UPDATE inventario_garantias SET cantidad = cantidad - %s, actualizado = CURRENT_TIMESTAMP WHERE local = %s AND codigo = %s AND cantidad >= %s",
                                (quantity, local, code, quantity),
                            ).rowcount
                            if not changed:
                                raise ValueError("La garantía no tiene suficiente cantidad en el inventario independiente")
                        if action == "supplier-return" and previous_status == "EN_PROVEEDOR" and local and code and quantity > 0:
                            database.execute(
                                """
                                INSERT INTO inventario_garantias (local, codigo, descripcion, cantidad)
                                VALUES (%s, %s, %s, %s)
                                ON CONFLICT (local, codigo) DO UPDATE SET cantidad = inventario_garantias.cantidad + EXCLUDED.cantidad, descripcion = EXCLUDED.descripcion, actualizado = CURRENT_TIMESTAMP
                                """,
                                (local, code, description, quantity),
                            )
                        if previous_status != status:
                            database.execute(
                                """
                                INSERT INTO garantia_historial
                                    (garantia_id, fecha, tipo, estado, local, codigo, descripcion, cantidad, usuario, observacion)
                                VALUES (%s, CURRENT_TIMESTAMP, %s, %s, %s, %s, %s, %s, %s, %s)
                                """,
                                (
                                    warranty_id,
                                    "RECIBIDO" if action == "receive" else "CANCELADO",
                                    status,
                                    local,
                                    code,
                                    description,
                                    quantity,
                                    authenticated_user(self)["username"],
                                    {
                                        "receive": "Garantia recibida en inventario independiente",
                                        "cancel": "Garantia cancelada desde ERP",
                                        "supplier-send": "Garantia enviada al proveedor",
                                        "supplier-return": "Garantia devuelta por el proveedor",
                                    }[action],
                                ),
                            )
                    self.send_json(200, {"ok": True, "id": int(warranty_id), "status": status})
                    return
                collection = unquote(path.removeprefix("/api/domain/")).strip("/")
                if collection not in DOMAIN_COLLECTIONS:
                    self.send_json(404, {"error": "Coleccion no disponible"})
                    return
                if not has_meaningful_domain_payload(payload):
                    self.send_json(200, {"ok": True, "ignored": True, "collection": collection, "id": str(payload.get("id", "")).strip()})
                    return
                identifier = record_id(payload)
                serialized = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
                with connection() as database:
                    database.execute("INSERT OR IGNORE INTO tenants (id, name, slug) VALUES (?, ?, ?)", (tenant_id(self, payload), "Nueva empresa", tenant_id(self, payload)))
                    current_tenant = tenant_id(self, payload)
                    _, cached = claim_idempotency(database, self, payload, path)
                    if cached is not None:
                        self.send_json(200, cached)
                        return
                    status = str(payload.get("status", "")).upper()
                    previous = database.execute("SELECT data_json, version FROM domain_records WHERE tenant_id = ? AND collection = ? AND id = ? FOR UPDATE", (current_tenant, collection, identifier)).fetchone()
                    previous_status = str(json.loads(previous[0]).get("status", "")).upper() if previous else ""
                    expected_version = payload.get("_version", payload.get("version"))
                    if previous and expected_version is not None and int(expected_version) != int(previous[1]):
                        raise ValueError("El registro cambio mientras lo editabas. Recarga la informacion e intenta nuevamente.")
                    if collection == "talonarios":
                        validate_talonario_assignment(database, current_tenant, identifier, payload)
                    product_id = str(payload.get("productId", "")).strip()
                    store_id = str(payload.get("storeId", "")).strip()
                    quantity = float(payload.get("quantity", 0) or 0)
                    processed_statuses = {"PROCESADA", "RECIBIDA", "APROBADA"}
                    if collection in {"returns", "supplierReturns", "damaged-stock"} and status in processed_statuses and previous_status not in processed_statuses and uses_shared_operational_schema(self, payload):
                        _apply_shared_domain_inventory_effect(database, collection, payload, identifier, authenticated_user(self))
                    if collection in {"returns", "supplierReturns", "damaged-stock"} and status in processed_statuses and previous_status not in processed_statuses and not uses_shared_operational_schema(self, payload):
                        if not product_id or not store_id or quantity <= 0 or not __import__("math").isfinite(quantity):
                            raise ValueError("La operacion requiere producto, local y cantidad valida")
                        if not database.execute("SELECT 1 FROM products WHERE id = ? AND tenant_id = ?", (product_id, current_tenant)).fetchone() or not database.execute("SELECT 1 FROM stores WHERE id = ? AND tenant_id = ?", (store_id, current_tenant)).fetchone():
                            raise ValueError("El producto o local no pertenece a la empresa")
                        database.execute("INSERT OR IGNORE INTO inventory (tenant_id, product_id, store_id) VALUES (?, ?, ?)", (current_tenant, product_id, store_id))
                        signed_quantity = quantity if collection == "returns" else -quantity
                        row = database.execute("SELECT quantity FROM inventory WHERE tenant_id = ? AND product_id = ? AND store_id = ? FOR UPDATE", (current_tenant, product_id, store_id)).fetchone()
                        next_quantity = float(row[0]) + signed_quantity
                        if next_quantity < 0:
                            raise ValueError("El stock no puede quedar negativo")
                        database.execute("UPDATE inventory SET quantity = ?, updated_at = CURRENT_TIMESTAMP WHERE tenant_id = ? AND product_id = ? AND store_id = ?", (next_quantity, current_tenant, product_id, store_id))
                        movement_type = "DEVOLUCION_CLIENTE" if collection == "returns" else "DEVOLUCION_PROVEEDOR" if collection == "supplierReturns" else "MERCANCIA_DANADA"
                        database.execute("INSERT INTO inventory_movements (id, tenant_id, product_id, store_id, movement_type, quantity, reference_id, note, user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", (f"{identifier}-{product_id}", current_tenant, product_id, store_id, movement_type, signed_quantity, identifier, str(payload.get("description", "")), authenticated_user(self)["id"]))
                        if collection == "supplierReturns":
                            return_amount = float(payload.get("amount") or payload.get("total") or payload.get("value") or 0)
                            purchase_id = str(payload.get("purchaseId") or "").strip()
                            account_id = str(payload.get("accountPayableId") or "").strip()
                            accounts = database.execute("SELECT collection, id, data_json FROM domain_records WHERE tenant_id = ? AND collection IN ('accountsPayable', 'accounts-payable') FOR UPDATE", (current_tenant,)).fetchall()
                            account = next((item for item in accounts if (account_id and str(item[1]) == account_id) or (purchase_id and str(json.loads(item[2]).get("purchaseId")) == purchase_id)), None)
                            if account and return_amount > 0:
                                account_data = json.loads(account[2])
                                total_amount = max(0, float(account_data.get("totalAmount", account_data.get("total", 0)) or 0) - return_amount)
                                paid_amount = float(account_data.get("paidAmount", account_data.get("paid", 0)) or 0)
                                account_data["totalAmount"] = total_amount
                                account_data["balance"] = max(0, total_amount - paid_amount)
                                account_data["status"] = "PAGADA" if account_data["balance"] == 0 else "PARCIAL" if paid_amount > 0 else "PENDIENTE"
                                database.execute("UPDATE domain_records SET data_json = ?, version = version + 1, updated_at = CURRENT_TIMESTAMP WHERE tenant_id = ? AND collection = ? AND id = ?", (json.dumps(account_data, ensure_ascii=False, separators=(",", ":")), current_tenant, account[0], account[1]))
                    if collection == "reservations" and product_id and store_id and quantity > 0:
                        if status in {"ACTIVA", "ABIERTA", "REGISTRADA"} and previous_status not in {"ACTIVA", "ABIERTA", "REGISTRADA"}:
                            database.execute("INSERT OR IGNORE INTO inventory (tenant_id, product_id, store_id) VALUES (?, ?, ?)", (current_tenant, product_id, store_id))
                            row = database.execute("SELECT quantity, reserved_quantity FROM inventory WHERE tenant_id = ? AND product_id = ? AND store_id = ?", (current_tenant, product_id, store_id)).fetchone()
                            if not row or float(row[0]) - float(row[1]) < quantity:
                                raise ValueError("Stock disponible insuficiente para reservar")
                            database.execute("UPDATE inventory SET reserved_quantity = reserved_quantity + ?, updated_at = CURRENT_TIMESTAMP WHERE tenant_id = ? AND product_id = ? AND store_id = ?", (quantity, current_tenant, product_id, store_id))
                    if collection == "cash-movements":
                        session_id = str(payload.get("cashSessionId", "")).strip()
                        amount = float(payload.get("amount", 0) or 0)
                        if not session_id or amount <= 0 or not __import__("math").isfinite(amount):
                            raise ValueError("El movimiento de caja requiere sesion y valor valido")
                        session = database.execute("SELECT data_json FROM domain_records WHERE tenant_id = ? AND collection = 'cash-sessions' AND id = ?", (current_tenant, session_id)).fetchone()
                        if not session or str(json.loads(session[0]).get("status", "")).upper() not in {"ABIERTA", "ABIERTO"}:
                            raise ValueError("La caja no esta abierta")
                    if collection == "cash-sessions" and status in {"CERRADA", "CERRADO"} and previous_status not in {"CERRADA", "CERRADO"}:
                        if not payload.get("closingAmount") and payload.get("closingAmount") != 0:
                            raise ValueError("El cierre de caja requiere valor de cierre")
                    if collection == "customers" and _postgres_enabled():
                        customer_values = (str(payload.get("name") or payload.get("nombre") or "").strip(), optional_customer_document(payload.get("document") or payload.get("documento")), str(payload.get("phone") or payload.get("telefono") or "").strip(), str(payload.get("email") or "").strip(), str(payload.get("status") or payload.get("estado") or "Activo").strip())
                        updated_customer = database.execute("UPDATE clientes SET nombre = %s, documento = %s, telefono = %s, email = %s, estado = %s, updated_at = CURRENT_TIMESTAMP WHERE tenant_id = %s AND external_id = %s", (*customer_values, current_tenant, identifier)).rowcount
                        if not updated_customer:
                            database.execute("INSERT INTO clientes (external_id, tenant_id, nombre, documento, telefono, email, estado) VALUES (%s, %s, %s, %s, %s, %s, %s)", (identifier, current_tenant, *customer_values))
                    database.execute("INSERT INTO domain_records (tenant_id, collection, id, data_json, version) VALUES (?, ?, ?, ?, 1) ON CONFLICT(tenant_id, collection, id) DO UPDATE SET data_json = excluded.data_json, version = domain_records.version + 1, updated_at = CURRENT_TIMESTAMP", (tenant_id(self, payload), collection, identifier, serialized))
                    database.execute("INSERT INTO audit_events (user_id, action, collection, record_id, data_json) VALUES (?, ?, ?, ?, ?)", (payload.get("userId"), "UPSERT", collection, identifier, serialized))
                    response = {"ok": True, "item": payload}
                    complete_idempotency(database, self, payload, path, 201, response)
                self.send_json(201, response)
                return
            if path == "/api/restore":
                backup = payload.get("backup")
                if not isinstance(backup, dict) or not isinstance(backup.get("domainRecords", []), list):
                    raise ValueError("Respaldo invalido")
                with connection() as database:
                    database.execute("DELETE FROM domain_records WHERE tenant_id = ?", (tenant_id(self, payload),))
                    if isinstance(backup.get("state"), dict):
                        database.execute("INSERT INTO tenant_states (tenant_id, state_json) VALUES (?, ?) ON CONFLICT(tenant_id) DO UPDATE SET state_json = excluded.state_json, updated_at = CURRENT_TIMESTAMP", (tenant_id(self, payload), json.dumps(backup["state"], ensure_ascii=False)))
                    for item in backup["domainRecords"]:
                        database.execute("INSERT INTO domain_records (tenant_id, collection, id, data_json) VALUES (?, ?, ?, ?)", (tenant_id(self, payload), item["collection"], item["id"], json.dumps(item["data"], ensure_ascii=False)))
                self.send_json(200, {"ok": True})
                return
            self.send_json(404, {"error": "Ruta no encontrada"})
            return
        except (ValueError, json.JSONDecodeError) as error:
            self.send_json(400, {"error": str(error)})
        except Exception as error:
            self.send_json(500, {"error": f"No se pudo guardar el estado: {error}"})

    def do_DELETE(self) -> None:
        path = urlparse(self.path).path
        if not authenticated_user(self):
            self.send_json(401, {"error": "Autenticacion requerida"})
            return
        if not requested_tenant_allowed(self):
            self.send_json(403, {"error": "Empresa no autorizada"})
            return
        if not can_access(self, path, "DELETE"):
            self.send_json(403, {"error": "Permiso insuficiente"})
            return
        fuel_match = re.fullmatch(r"/api/parity/gasolina/(\d+)", path)
        if fuel_match:
            if not _postgres_enabled():
                self.send_json(503, {"error": "La gasolina compartida requiere PostgreSQL"})
                return
            fuel_id = int(fuel_match.group(1))
            current_user = authenticated_user(self)
            with connection() as database:
                row = database.execute("SELECT * FROM gasolina WHERE id = %s FOR UPDATE", (fuel_id,)).fetchone()
                if not row:
                    self.send_json(404, {"error": "Registro de gasolina no encontrado"})
                    return
                accounts = database.execute(
                    "SELECT collection, id, data_json FROM domain_records WHERE tenant_id = ? AND collection IN ('accountsPayable', 'accounts-payable') FOR UPDATE",
                    (tenant_id(self),),
                ).fetchall()
                linked_accounts = []
                for account_row in accounts:
                    account = json.loads(account_row["data_json"] or "{}")
                    if str(account.get("fuelRecordId") or "") != str(fuel_id):
                        continue
                    paid_amount = float(account.get("paidAmount", account.get("paid", 0)) or 0)
                    payments = database.execute(
                        "SELECT data_json FROM domain_records WHERE tenant_id = ? AND collection IN ('supplierPayments', 'supplier-payments')",
                        (tenant_id(self),),
                    ).fetchall()
                    has_payments = any(
                        str(json.loads(payment_row["data_json"] or "{}").get("accountId") or "") == str(account_row["id"])
                        for payment_row in payments
                    )
                    if paid_amount > 0 or has_payments:
                        self.send_json(409, {"error": "No se puede eliminar la gasolina: la cuenta por pagar vinculada tiene pagos registrados."})
                        return
                    linked_accounts.append(account_row)
                item = fuel_record_item(row)
                for account_row in linked_accounts:
                    database.execute(
                        "DELETE FROM domain_records WHERE tenant_id = ? AND collection = ? AND id = ?",
                        (tenant_id(self), account_row["collection"], account_row["id"]),
                    )
                    database.execute(
                        "INSERT INTO audit_events (user_id, action, collection, record_id, data_json) VALUES (?, ?, ?, ?, ?)",
                        (current_user["id"], "DELETE", account_row["collection"], account_row["id"], account_row["data_json"] or "{}"),
                    )
                database.execute("DELETE FROM gasolina WHERE id = %s", (fuel_id,))
                database.execute(
                    "INSERT INTO audit_events (user_id, action, collection, record_id, data_json) VALUES (?, ?, ?, ?, ?)",
                    (current_user["id"], "DELETE", "fuelRecords", str(fuel_id), json.dumps(item, ensure_ascii=False)),
                )
            self.send_json(200, {"ok": True, "id": str(fuel_id), "deleted": True})
            return
        purchase_mirror_match = re.fullmatch(r"/api/purchases/duplicate/([^/]+)/([^/]+)", path)
        if purchase_mirror_match:
            user = authenticated_user(self)
            if normalize_role(user.get("role")) != "ADMINISTRADOR":
                self.send_json(403, {"error": "Solo el administrador puede eliminar compras duplicadas"})
                return
            if not _postgres_enabled():
                self.send_json(503, {"error": "La eliminacion segura de duplicados requiere PostgreSQL"})
                return
            identifier = unquote(purchase_mirror_match.group(1)).strip()
            entry_id = unquote(purchase_mirror_match.group(2)).strip()
            with connection() as database:
                purchase_row = database.execute(
                    "SELECT data_json FROM domain_records WHERE tenant_id = ? AND collection = 'purchases' AND id = ? FOR UPDATE",
                    (tenant_id(self), identifier),
                ).fetchone()
                if not purchase_row:
                    self.send_json(404, {"error": "Compra duplicada no encontrada"})
                    return
                movement = database.execute(
                    "SELECT id FROM movimientos WHERE id = %s AND tipo = 'ENTRADA' AND referencia = %s LIMIT 1",
                    (entry_id, identifier),
                ).fetchone()
                if not movement:
                    self.send_json(409, {"error": "No se encontro una entrada vinculada; no se elimino ningun registro"})
                    return
                database.execute(
                    "DELETE FROM domain_records WHERE tenant_id = ? AND collection = 'purchases' AND id = ?",
                    (tenant_id(self), identifier),
                )
                database.execute(
                    "INSERT INTO audit_events (user_id, action, collection, record_id, data_json) VALUES (?, 'DELETE_DUPLICATE', 'purchases', ?, ?)",
                    (user["id"], identifier, purchase_row["data_json"] or "{}"),
                )
            self.send_json(200, {"ok": True, "deleted": True, "preservedEntry": True, "preservedInventory": True, "preservedPayables": True})
            return
        if path.startswith("/api/catalog/store/"):
            user = authenticated_user(self)
            if normalize_role(user.get("role")) != "ADMINISTRADOR":
                self.send_json(403, {"error": "Solo el administrador puede eliminar locales"})
                return
            identifier = unquote(path.removeprefix("/api/catalog/store/")).strip()
            if uses_shared_operational_schema(self):
                with connection() as database:
                    existing = database.execute("SELECT id, nombre FROM locales WHERE nombre = %s", (identifier,)).fetchone()
                    if not existing:
                        self.send_json(404, {"error": "Local no encontrado"})
                        return
                    linked = database.execute("SELECT 1 FROM inventarios WHERE local = %s LIMIT 1", (existing["nombre"],)).fetchone() or database.execute("SELECT 1 FROM movimientos WHERE local_origen = %s OR local_destino = %s LIMIT 1", (existing["nombre"], existing["nombre"])).fetchone()
                    if linked:
                        database.execute("UPDATE locales SET activo = FALSE WHERE id = %s", (existing["id"],))
                        self.send_json(200, {"ok": True, "deleted": False, "deactivated": True})
                        return
                    database.execute("DELETE FROM locales WHERE id = %s", (existing["id"],))
                self.send_json(200, {"ok": True, "deleted": True})
                return
            current_tenant = tenant_id(self)
            with connection() as database:
                exists = database.execute("SELECT 1 FROM stores WHERE tenant_id = ? AND id = ?", (current_tenant, identifier)).fetchone()
                if not exists:
                    self.send_json(404, {"error": "Local no encontrado"})
                    return
                linked = any(database.execute(query, (current_tenant, identifier)).fetchone() for query in (
                    "SELECT 1 FROM inventory WHERE tenant_id = ? AND store_id = ? LIMIT 1",
                    "SELECT 1 FROM sales WHERE tenant_id = ? AND store_id = ? LIMIT 1",
                ))
                if linked:
                    self.send_json(409, {"error": "No se puede eliminar un local con inventario o ventas relacionadas. Desactivalo en su lugar."})
                    return
                database.execute("DELETE FROM stores WHERE tenant_id = ? AND id = ?", (current_tenant, identifier))
                database.execute("INSERT INTO audit_events (user_id, action, collection, record_id, data_json) VALUES (?, ?, ?, ?, ?)", (user["id"], "DELETE", "stores", identifier, "{}"))
            self.send_json(200, {"ok": True, "deleted": True})
            return
        if path.startswith("/api/catalog/sale/"):
            user = authenticated_user(self)
            if normalize_role(user.get("role")) != "ADMINISTRADOR":
                self.send_json(403, {"error": "Solo el administrador puede anular ventas"})
                return
            identifier = unquote(path.removeprefix("/api/catalog/sale/")).strip()
            if uses_shared_operational_schema(self):
                with connection() as database:
                    sale = database.execute("SELECT id, local_origen, factura, estado FROM movimientos WHERE id = %s AND UPPER(COALESCE(tipo, '')) = 'VENTA' FOR UPDATE", (identifier,)).fetchone()
                    if not sale:
                        self.send_json(404, {"error": "Venta no encontrada"})
                        return
                    if str(sale["estado"] or "").upper() == "ANULADO":
                        self.send_json(200, {"ok": True, "anulado": True, "alreadyCancelled": True})
                        return
                    credit = database.execute("SELECT id FROM creditos WHERE movimiento_id = %s FOR UPDATE", (identifier,)).fetchone()
                    apartado = database.execute("SELECT id FROM apartados WHERE movimiento_id = %s FOR UPDATE", (identifier,)).fetchone()
                    if credit and database.execute("SELECT 1 FROM abonos_creditos WHERE credito_id = %s LIMIT 1", (credit["id"],)).fetchone():
                        self.send_json(409, {"error": "No se puede anular una venta con abonos de credito. Gestione primero la anulacion financiera."})
                        return
                    if apartado and database.execute("SELECT 1 FROM abonos_apartados WHERE apartado_id = %s LIMIT 1", (apartado["id"],)).fetchone():
                        self.send_json(409, {"error": "No se puede anular una venta con abonos de apartado. Gestione primero la anulacion financiera."})
                        return
                    items = database.execute("SELECT codigo, cantidad, descripcion, precio_unitario, precio_total FROM movimiento_productos WHERE movimiento_id = %s", (identifier,)).fetchall()
                    for item in items:
                        database.execute("UPDATE inventarios SET cantidad = cantidad + %s, actualizado = CURRENT_TIMESTAMP WHERE local = %s AND codigo = %s", (float(item["cantidad"] or 0), sale["local_origen"], item["codigo"]))
                    reversal = database.execute("INSERT INTO movimientos (tipo, estado, local_origen, empleado, vendedor, factura, referencia, observacion) VALUES ('ANULACION_VENTA', 'COMPLETADO', %s, %s, %s, %s, %s, %s) RETURNING id", (sale["local_origen"], user["username"], user["username"], sale["factura"], identifier, "Reversion por anulacion de venta")).fetchone()
                    for item in items:
                        database.execute("INSERT INTO movimiento_productos (movimiento_id, codigo, descripcion, cantidad, precio_unitario, precio_total, entrada, salida) VALUES (%s, %s, %s, %s, %s, %s, %s, 0)", (reversal[0], item["codigo"], item["descripcion"], item["cantidad"], item["precio_unitario"], item["precio_total"], item["cantidad"]))
                    database.execute("UPDATE movimientos SET estado = 'ANULADO', observacion = %s WHERE id = %s", ("Anulada por administrador; reversión " + str(reversal[0]), identifier))
                    if credit:
                        database.execute("UPDATE creditos SET estado = 'ANULADO' WHERE id = %s", (credit["id"],))
                    if apartado:
                        database.execute("UPDATE apartados SET estado = 'ANULADO' WHERE id = %s", (apartado["id"],))
                self.send_json(200, {"ok": True, "anulado": True, "reversalId": reversal[0]})
                return
            with connection() as database:
                sale = database.execute("SELECT store_id, status FROM sales WHERE tenant_id = ? AND id = ?", (tenant_id(self), identifier)).fetchone()
                if not sale:
                    self.send_json(404, {"error": "Venta no encontrada"})
                    return
                if str(sale[1] or "").upper() in {"ANULADA", "CANCELLED", "CANCELED"}:
                    self.send_json(200, {"ok": True, "anulado": True, "alreadyCancelled": True})
                    return
                items = database.execute("SELECT product_id, quantity FROM sale_items WHERE sale_id = ?", (identifier,)).fetchall()
                for item in items:
                    database.execute("UPDATE inventory SET quantity = quantity + ?, updated_at = CURRENT_TIMESTAMP WHERE tenant_id = ? AND product_id = ? AND store_id = ?", (float(item[1]), tenant_id(self), item[0], sale[0]))
                    database.execute("INSERT INTO inventory_movements (id, tenant_id, product_id, store_id, movement_type, quantity, reference_id, user_id, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", (f"REV-{identifier}-{item[0]}", tenant_id(self), item[0], sale[0], "ANULACION_VENTA", float(item[1]), identifier, user["id"], "Reversion por anulacion de venta"))
                database.execute("UPDATE sales SET status = 'ANULADA' WHERE tenant_id = ? AND id = ?", (tenant_id(self), identifier))
                database.execute("INSERT INTO audit_events (user_id, action, collection, record_id, data_json) VALUES (?, ?, ?, ?, ?)", (user["id"], "ANULATE", "sales", identifier, json.dumps({"reason": "Anulacion administrativa", "inventoryReversed": True})))
            self.send_json(200, {"ok": True, "anulado": True})
            return
        if path.startswith("/api/shared-entry/"):
            user = authenticated_user(self)
            if normalize_role(user.get("role")) != "ADMINISTRADOR":
                self.send_json(403, {"error": "Solo el administrador puede eliminar entradas"})
                return
            identifier = unquote(path.removeprefix("/api/shared-entry/")).strip()
            if not identifier:
                self.send_json(400, {"error": "Entrada invalida"})
                return
            if not _postgres_enabled():
                with connection() as database:
                    row = database.execute("SELECT state_json FROM tenant_states WHERE tenant_id = ?", (tenant_id(self),)).fetchone()
                    if not row:
                        self.send_json(404, {"error": "Entrada no encontrada"})
                        return
                    state = json.loads(row[0])
                    entries = state.get("entries") or []
                    entry = next((item for item in entries if str(item.get("id")) == identifier), None)
                    if not entry:
                        self.send_json(404, {"error": "Entrada no encontrada"})
                        return
                    store_id = str(entry.get("storeId") or entry.get("local_id") or entry.get("local") or "")
                    inventory = state.get("inventoryByStore") or state.get("inventory") or []
                    for line in entry.get("items") or []:
                        product_id = str(line.get("productId") or line.get("codigo") or "")
                        quantity = float(line.get("quantity") or line.get("cantidad") or 0)
                        stock = next((item for item in inventory if str(item.get("productId") or item.get("product_id") or item.get("codigo")) == product_id and str(item.get("storeId") or item.get("store_id") or item.get("local")) == store_id), None)
                        if stock and float(stock.get("quantity") or stock.get("cantidad") or 0) < quantity:
                            raise ValueError("No se puede eliminar la entrada porque el stock actual es menor que la cantidad registrada")
                    for line in entry.get("items") or []:
                        product_id = str(line.get("productId") or line.get("codigo") or "")
                        quantity = float(line.get("quantity") or line.get("cantidad") or 0)
                        stock = next((item for item in inventory if str(item.get("productId") or item.get("product_id") or item.get("codigo")) == product_id and str(item.get("storeId") or item.get("store_id") or item.get("local")) == store_id), None)
                        if stock:
                            if "quantity" in stock:
                                stock["quantity"] = float(stock.get("quantity") or 0) - quantity
                            elif "cantidad" in stock:
                                stock["cantidad"] = float(stock.get("cantidad") or 0) - quantity
                    state["entries"] = [item for item in entries if str(item.get("id")) != identifier]
                    tenant = tenant_id(self)
                    supplier_name = str(entry.get("supplierName") or entry.get("supplier_name") or entry.get("empleado") or "")
                    invoice = str(entry.get("supplierInvoice") or entry.get("factura") or entry.get("invoiceNumber") or "")
                    references = {identifier, str(entry.get("referencia") or "")}
                    references.discard("")
                    payable_rows = database.execute(
                            "SELECT collection, id, data_json FROM domain_records WHERE tenant_id = ? AND collection IN ('accountsPayable', 'accounts-payable')",
                            (tenant,),
                    ).fetchall()
                    payables = [(account_row, json.loads(account_row["data_json"] or "{}")) for account_row in payable_rows]
                    linked_payables = match_purchase_payables(payables, references, invoice, supplier_name)
                    payable_ids = {str(account_row["id"]) for account_row, _ in linked_payables}
                    payment_rows = database.execute(
                            "SELECT collection, id, data_json FROM domain_records WHERE tenant_id = ? AND collection IN ('supplierPayments', 'supplier-payments')",
                            (tenant,),
                    ).fetchall()
                    has_payments = any(
                            str(json.loads(payment_row["data_json"] or "{}").get("accountId") or "") in payable_ids
                            for payment_row in payment_rows
                    )
                    if has_payments or any(float(account.get("paidAmount") or 0) > 0 for _, account in linked_payables):
                            self.send_json(409, {"error": "No se puede eliminar la compra porque la cuenta por pagar vinculada tiene abonos registrados."})
                            return
                    linked_purchase_ids = references | {
                            str(account.get("purchaseId") or "")
                            for _, account in linked_payables
                            if account.get("purchaseId")
                    }
                    purchase_rows = database.execute(
                            "SELECT id, data_json FROM domain_records WHERE tenant_id = ? AND collection = 'purchases'",
                            (tenant,),
                    ).fetchall()
                    purchase_candidates = [(purchase_row, json.loads(purchase_row["data_json"] or "{}")) for purchase_row in purchase_rows]
                    linked_purchases = [
                            (purchase_row, purchase) for purchase_row, purchase in purchase_candidates
                            if str(purchase.get("id") or purchase_row["id"]) in linked_purchase_ids
                    ]
                    if not linked_purchases and invoice:
                            normalize = lambda value: re.sub(r"[^a-z0-9]", "", str(value or "").casefold())
                            invoice_key = normalize(invoice)
                            supplier_key = normalize(supplier_name)
                            invoice_matches = [
                                (purchase_row, purchase) for purchase_row, purchase in purchase_candidates
                                if normalize(
                                    purchase.get("supplierInvoice")
                                    or purchase.get("invoiceNumber")
                                    or purchase.get("factura")
                                ) == invoice_key
                                and (
                                    not supplier_key
                                    or normalize(purchase.get("supplierName") or purchase.get("supplier_name")) == supplier_key
                                )
                            ]
                            if len(invoice_matches) == 1:
                                linked_purchases = invoice_matches
                    for account_row, account in linked_payables:
                            database.execute(
                                "DELETE FROM domain_records WHERE tenant_id = ? AND collection = ? AND id = ?",
                                (tenant, account_row["collection"], account_row["id"]),
                            )
                            database.execute(
                                "INSERT INTO audit_events (user_id, action, collection, record_id, data_json) VALUES (?, ?, ?, ?, ?)",
                                (user["id"], "DELETE", account_row["collection"], account_row["id"], account_row["data_json"]),
                            )
                    for purchase_row, purchase in linked_purchases:
                            database.execute(
                                "DELETE FROM domain_records WHERE tenant_id = ? AND collection = 'purchases' AND id = ?",
                                (tenant, purchase_row["id"]),
                            )
                            database.execute(
                                "INSERT INTO audit_events (user_id, action, collection, record_id, data_json) VALUES (?, ?, ?, ?, ?)",
                                (user["id"], "DELETE", "purchases", purchase_row["id"], purchase_row["data_json"]),
                            )
                    serialized = json.dumps(state, ensure_ascii=False)
                    database.execute("UPDATE tenant_states SET state_json = ?, updated_at = CURRENT_TIMESTAMP WHERE tenant_id = ?", (serialized, tenant_id(self)))
                self.send_json(200, {"ok": True, "deleted": True, "deletedAccountsPayable": len(linked_payables), "deletedPurchases": len(linked_purchases)})
                return
            if (
                len(identifier) > 10
                or not identifier.isascii()
                or not identifier.isdigit()
                or int(identifier) < 1
                or int(identifier) > 2_147_483_647
            ):
                self.send_json(404, {"error": "Entrada no encontrada"})
                return
            movement_id = int(identifier)
            with connection() as database:
                movement = database.execute("SELECT id, local_origen, tipo, empleado, factura, referencia FROM movimientos WHERE id = %s FOR UPDATE", (movement_id,)).fetchone()
                if not movement or str(movement["tipo"] or "").upper() != "ENTRADA":
                    self.send_json(404, {"error": "Entrada no encontrada"})
                    return
                lines = database.execute("SELECT codigo, cantidad FROM movimiento_productos WHERE movimiento_id = %s", (movement_id,)).fetchall()
                for line in lines:
                    stock = database.execute("SELECT cantidad FROM inventarios WHERE local = %s AND codigo = %s FOR UPDATE", (movement["local_origen"], line["codigo"])).fetchone()
                    if not stock or float(stock["cantidad"] or 0) < float(line["cantidad"] or 0):
                            raise ValueError("No se puede eliminar la entrada porque el stock actual es menor que la cantidad registrada")
                tenant = tenant_id(self)
                supplier_name = str(movement["empleado"] or "")
                invoice = str(movement["factura"] or "")
                references = {identifier, str(movement["referencia"] or "")}
                references.discard("")
                payable_rows = database.execute(
                    "SELECT collection, id, data_json FROM domain_records WHERE tenant_id = ? AND collection IN ('accountsPayable', 'accounts-payable') FOR UPDATE",
                    (tenant,),
                ).fetchall()
                payables = [(account_row, json.loads(account_row["data_json"] or "{}")) for account_row in payable_rows]
                linked_payables = match_purchase_payables(payables, references, invoice, supplier_name)
                payable_ids = {str(account_row["id"]) for account_row, _ in linked_payables}
                payment_rows = database.execute(
                    "SELECT data_json FROM domain_records WHERE tenant_id = ? AND collection IN ('supplierPayments', 'supplier-payments')",
                    (tenant,),
                ).fetchall()
                has_payments = any(
                    str(json.loads(payment_row["data_json"] or "{}").get("accountId") or "") in payable_ids
                    for payment_row in payment_rows
                )
                if has_payments or any(float(account.get("paidAmount") or 0) > 0 for _, account in linked_payables):
                    self.send_json(409, {"error": "No se puede eliminar la compra porque la cuenta por pagar vinculada tiene abonos registrados."})
                    return
                linked_purchase_ids = references | {
                    str(account.get("purchaseId") or "")
                    for _, account in linked_payables
                    if account.get("purchaseId")
                }
                purchase_rows = database.execute(
                    "SELECT id, data_json FROM domain_records WHERE tenant_id = ? AND collection = 'purchases' FOR UPDATE",
                    (tenant,),
                ).fetchall()
                purchase_candidates = [(purchase_row, json.loads(purchase_row["data_json"] or "{}")) for purchase_row in purchase_rows]
                linked_purchases = [
                    (purchase_row, purchase) for purchase_row, purchase in purchase_candidates
                    if str(purchase.get("id") or purchase_row["id"]) in linked_purchase_ids
                ]
                if not linked_purchases and invoice:
                    normalize = lambda value: re.sub(r"[^a-z0-9]", "", str(value or "").casefold())
                    invoice_key = normalize(invoice)
                    supplier_key = normalize(supplier_name)
                    invoice_matches = [
                            (purchase_row, purchase) for purchase_row, purchase in purchase_candidates
                            if normalize(
                                purchase.get("supplierInvoice")
                                or purchase.get("invoiceNumber")
                                or purchase.get("factura")
                            ) == invoice_key
                            and (
                                not supplier_key
                                or normalize(purchase.get("supplierName") or purchase.get("supplier_name")) == supplier_key
                            )
                    ]
                    if len(invoice_matches) == 1:
                            linked_purchases = invoice_matches
                for account_row, account in linked_payables:
                    database.execute(
                            "DELETE FROM domain_records WHERE tenant_id = ? AND collection = ? AND id = ?",
                            (tenant, account_row["collection"], account_row["id"]),
                    )
                    database.execute(
                            "INSERT INTO audit_events (user_id, action, collection, record_id, data_json) VALUES (?, ?, ?, ?, ?)",
                            (user["id"], "DELETE", account_row["collection"], account_row["id"], account_row["data_json"]),
                    )
                for purchase_row, purchase in linked_purchases:
                    database.execute(
                            "DELETE FROM domain_records WHERE tenant_id = ? AND collection = 'purchases' AND id = ?",
                            (tenant, purchase_row["id"]),
                    )
                    database.execute(
                            "INSERT INTO audit_events (user_id, action, collection, record_id, data_json) VALUES (?, ?, ?, ?, ?)",
                            (user["id"], "DELETE", "purchases", purchase_row["id"], purchase_row["data_json"]),
                    )
                for line in lines:
                    database.execute("UPDATE inventarios SET cantidad = cantidad - %s, actualizado = CURRENT_TIMESTAMP WHERE local = %s AND codigo = %s", (line["cantidad"], movement["local_origen"], line["codigo"]))
                database.execute("DELETE FROM movimiento_productos WHERE movimiento_id = %s", (movement_id,))
                database.execute("DELETE FROM movimientos WHERE id = %s", (movement_id,))
            self.send_json(200, {"ok": True, "deleted": True, "deletedAccountsPayable": len(linked_payables), "deletedPurchases": len(linked_purchases)})
            return
        if path.startswith("/api/catalog/store/"):
            user = authenticated_user(self)
            if normalize_role(user.get("role")) != "ADMINISTRADOR":
                self.send_json(403, {"error": "Solo el administrador puede eliminar locales"})
                return
            identifier = unquote(path.removeprefix("/api/catalog/store/")).strip()
            current_tenant = tenant_id(self)
            with connection() as database:
                exists = database.execute("SELECT 1 FROM stores WHERE tenant_id = ? AND id = ?", (current_tenant, identifier)).fetchone()
                if not exists:
                    self.send_json(404, {"error": "Local no encontrado"})
                    return
                linked = any(database.execute(query, (current_tenant, identifier)).fetchone() for query in (
                    "SELECT 1 FROM inventory WHERE tenant_id = ? AND store_id = ? LIMIT 1",
                    "SELECT 1 FROM sales WHERE tenant_id = ? AND store_id = ? LIMIT 1",
                ))
                if linked:
                    self.send_json(409, {"error": "No se puede eliminar un local con inventario o ventas relacionadas. Desactivalo en su lugar."})
                    return
                database.execute("DELETE FROM stores WHERE tenant_id = ? AND id = ?", (current_tenant, identifier))
                database.execute("INSERT INTO audit_events (user_id, action, collection, record_id, data_json) VALUES (?, ?, ?, ?, ?)", (user["id"], "DELETE", "stores", identifier, "{}"))
            self.send_json(200, {"ok": True, "deleted": True})
            return
        if path.startswith("/api/catalog/product/"):
            identifier = unquote(path.removeprefix("/api/catalog/product/")).strip()
            if not identifier:
                self.send_json(400, {"error": "Producto invalido"})
                return
            if uses_shared_operational_schema(self):
                with connection() as database:
                    existing = database.execute("SELECT codigo FROM productos WHERE codigo = %s", (identifier,)).fetchone()
                    if not existing:
                        self.send_json(404, {"error": "Producto no encontrado"})
                        return
                    linked = database.execute("SELECT 1 FROM movimientos m JOIN movimiento_productos mp ON mp.movimiento_id = m.id WHERE mp.codigo = %s LIMIT 1", (identifier,)).fetchone()
                    if linked:
                        database.execute("UPDATE productos SET activo = 'NO' WHERE codigo = %s", (identifier,))
                        self.send_json(200, {"ok": True, "deleted": False, "deactivated": True})
                        return
                    database.execute("DELETE FROM inventarios WHERE codigo = %s", (identifier,))
                    database.execute("DELETE FROM productos WHERE codigo = %s", (identifier,))
                self.send_json(200, {"ok": True, "deleted": True})
                return
            with connection() as database:
                existing = database.execute("SELECT id FROM products WHERE tenant_id = ? AND id = ?", (tenant_id(self), identifier)).fetchone()
                if not existing:
                    self.send_json(404, {"error": "Producto no encontrado"})
                    return
                database.execute("DELETE FROM inventory WHERE tenant_id = ? AND product_id = ?", (tenant_id(self), identifier))
                database.execute("DELETE FROM products WHERE tenant_id = ? AND id = ?", (tenant_id(self), identifier))
                database.execute("INSERT INTO audit_events (action, collection, record_id, data_json) VALUES (?, ?, ?, ?)", ("DELETE", "products", identifier, "{}"))
            self.send_json(200, {"ok": True, "deleted": True})
            return
        if not path.startswith("/api/domain/"):
            self.send_json(404, {"error": "Ruta no encontrada"})
            return
        if normalize_role(authenticated_user(self).get("role")) != "ADMINISTRADOR":
            self.send_json(403, {"error": "Solo el administrador puede eliminar movimientos"})
            return
        parts = path.removeprefix("/api/domain/").strip("/").split("/", 1)
        collection = unquote(parts[0])
        identifier = unquote(parts[1]) if len(parts) == 2 else ""
        if collection not in DOMAIN_COLLECTIONS or not identifier:
            self.send_json(400, {"error": "Coleccion o id invalido"})
            return
        if uses_shared_operational_schema(self) and collection in {"credits", "apartados"}:
            table = "creditos" if collection == "credits" else "apartados"
            payments_table = "abonos_creditos" if collection == "credits" else "abonos_apartados"
            foreign_key = "credito_id" if collection == "credits" else "apartado_id"
            with connection() as database:
                existing = database.execute(f"SELECT id FROM {table} WHERE id = %s FOR UPDATE", (int(identifier),)).fetchone()
                if not existing:
                    self.send_json(200, {"ok": True, "deleted": False})
                    return
                database.execute(f"DELETE FROM {payments_table} WHERE {foreign_key} = %s", (int(identifier),))
                database.execute(f"DELETE FROM {table} WHERE id = %s", (int(identifier),))
            self.send_json(200, {"ok": True, "deleted": True})
            return
        with connection() as database:
            deleted = database.execute("DELETE FROM domain_records WHERE tenant_id = ? AND collection = ? AND id = ?", (tenant_id(self), collection, identifier)).rowcount
            database.execute("INSERT INTO audit_events (action, collection, record_id, data_json) VALUES (?, ?, ?, ?)", ("DELETE", collection, identifier, "{}"))
        self.send_json(200, {"ok": True, "deleted": bool(deleted)})

    def do_PUT(self) -> None:
        path = urlparse(self.path).path
        try:
            payload = request_json(self)
            if not authenticated_user(self):
                self.send_json(401, {"error": "Autenticacion requerida"})
                return
            if not requested_tenant_allowed(self, payload):
                self.send_json(403, {"error": "Empresa no autorizada"})
                return
            if not can_access(self, path, "PUT"):
                self.send_json(403, {"error": "Permiso insuficiente"})
                return
            if path == "/api/catalog/product/pricing/bulk":
                try:
                    items = _rentabilidad_bulk_price_items(payload)
                except ValueError as error:
                    raw_items = payload.get("items") if isinstance(payload.get("items"), list) else []
                    self.send_json(400, {
                        "error": str(error),
                        "updated": [],
                        "notUpdated": [
                            {"id": str(item.get("id", "")), "reason": str(error)}
                            for item in raw_items
                            if isinstance(item, dict)
                        ],
                    })
                    return

                operation_type = str(payload.get("operationType") or "masiva").strip().lower()
                if operation_type not in {"masiva", "importacion"}:
                    self.send_json(400, {
                        "error": "El tipo de operación masiva no es válido.",
                        "updated": [],
                        "notUpdated": [{"id": item["id"], "reason": "Tipo de operación no válido."} for item in items],
                    })
                    return
                current_user = authenticated_user(self)
                current_tenant = tenant_id(self, payload)
                updated_items = []
                not_updated_items = []
                failed_identifier = ""
                try:
                    with connection() as database:
                        for item in items:
                            failed_identifier = item["id"]
                            if uses_shared_operational_schema(self, payload):
                                existing = database.execute(
                                    "SELECT BTRIM(codigo) AS id, nombre_producto AS name, COALESCE(precio_venta, 0) AS sale_price, COALESCE(precio_minimo, 0) AS minimum_price FROM productos WHERE BTRIM(codigo) = BTRIM(%s) FOR UPDATE",
                                    (item["id"],),
                                ).fetchone()
                            else:
                                existing = database.execute(
                                    "SELECT id, name, sale_price, minimum_price FROM products WHERE id = ? AND tenant_id = ?",
                                    (item["id"], current_tenant),
                                ).fetchone()
                            if not existing:
                                not_updated_items.append({"id": item["id"], "reason": "Producto no encontrado."})
                                continue
                            previous_sale_price = int(existing["sale_price"] or 0)
                            minimum_price = int(existing["minimum_price"] or 0)
                            if item["salePrice"] < minimum_price:
                                not_updated_items.append({
                                    "id": item["id"],
                                    "reason": "El precio resultante es inferior al precio mínimo configurado.",
                                })
                                continue
                            if uses_shared_operational_schema(self, payload):
                                changed = database.execute(
                                    "UPDATE productos SET precio_venta = %s WHERE BTRIM(codigo) = BTRIM(%s)",
                                    (item["salePrice"], item["id"]),
                                ).rowcount
                            else:
                                changed = database.execute(
                                    "UPDATE products SET sale_price = ? WHERE id = ? AND tenant_id = ?",
                                    (item["salePrice"], item["id"], current_tenant),
                                ).rowcount
                            if changed != 1:
                                raise RuntimeError("El producto dejó de estar disponible durante la actualización")
                            audit_data = {
                                "tenantId": current_tenant,
                                "operationType": operation_type,
                                "productId": item["id"],
                                "productCode": item["id"],
                                "productName": str(existing["name"] or ""),
                                "salePriceBefore": previous_sale_price,
                                "salePriceAfter": item["salePrice"],
                                "minimumPriceBefore": minimum_price,
                                "minimumPriceAfter": minimum_price,
                            }
                            database.execute(
                                "INSERT INTO audit_events (user_id, action, collection, record_id, data_json) VALUES (?, ?, ?, ?, ?)",
                                (current_user["id"], "UPDATE", "products", item["id"], json.dumps(audit_data, ensure_ascii=False)),
                            )
                            updated_items.append({"id": item["id"], "salePrice": item["salePrice"]})
                except Exception:
                    self.send_json(500, {
                        "error": "El lote se revirtió y ningún producto fue actualizado.",
                        "updated": [],
                        "notUpdated": [
                            {
                                "id": item["id"],
                                "reason": "La transacción se revirtió; no se guardó ningún cambio."
                                if item["id"] != failed_identifier else
                                "La transacción se revirtió al actualizar este producto.",
                            }
                            for item in items
                        ],
                    })
                    return
                self.send_json(200, {
                    "ok": True,
                    "total": len(items),
                    "updated": updated_items,
                    "notUpdated": not_updated_items,
                })
                return
            if path == "/api/catalog/product/pricing":
                identifier = record_id(payload)
                sale_price, minimum_price = _rentabilidad_product_prices(payload)
                current_user = authenticated_user(self)
                current_tenant = tenant_id(self, payload)
                if uses_shared_operational_schema(self, payload):
                    with connection() as database:
                        existing = database.execute(
                            "SELECT BTRIM(codigo) AS id, nombre_producto AS name, COALESCE(precio_venta, 0) AS sale_price, COALESCE(precio_minimo, 0) AS minimum_price FROM productos WHERE BTRIM(codigo) = BTRIM(%s) FOR UPDATE",
                            (identifier,),
                        ).fetchone()
                        updated = 0
                        if existing:
                            updated = database.execute(
                                "UPDATE productos SET precio_venta = %s, precio_minimo = %s WHERE BTRIM(codigo) = BTRIM(%s)",
                                (sale_price, minimum_price, identifier),
                            ).rowcount
                        if updated == 1:
                            audit_data = {
                                "tenantId": current_tenant,
                                "operationType": "individual",
                                "productId": identifier,
                                "productCode": identifier,
                                "productName": str(existing["name"] or ""),
                                "salePriceBefore": int(existing["sale_price"] or 0),
                                "salePriceAfter": sale_price,
                                "minimumPriceBefore": int(existing["minimum_price"] or 0),
                                "minimumPriceAfter": minimum_price,
                            }
                            database.execute(
                                "INSERT INTO audit_events (user_id, action, collection, record_id, data_json) VALUES (?, ?, ?, ?, ?)",
                                (current_user["id"], "UPDATE", "products", identifier, json.dumps(audit_data, ensure_ascii=False)),
                            )
                else:
                    with connection() as database:
                        existing = database.execute(
                            "SELECT id, name, sale_price, minimum_price FROM products WHERE id = ? AND tenant_id = ?",
                            (identifier, current_tenant),
                        ).fetchone()
                        updated = 0
                        if existing:
                            updated = database.execute(
                                "UPDATE products SET sale_price = ?, minimum_price = ? WHERE id = ? AND tenant_id = ?",
                                (sale_price, minimum_price, identifier, current_tenant),
                            ).rowcount
                        if updated == 1:
                            audit_data = {
                                "tenantId": current_tenant,
                                "operationType": "individual",
                                "productId": identifier,
                                "productCode": identifier,
                                "productName": str(existing["name"] or ""),
                                "salePriceBefore": int(existing["sale_price"] or 0),
                                "salePriceAfter": sale_price,
                                "minimumPriceBefore": int(existing["minimum_price"] or 0),
                                "minimumPriceAfter": minimum_price,
                            }
                            database.execute(
                                "INSERT INTO audit_events (user_id, action, collection, record_id, data_json) VALUES (?, ?, ?, ?, ?)",
                                (current_user["id"], "UPDATE", "products", identifier, json.dumps(audit_data, ensure_ascii=False)),
                            )
                if not updated:
                    self.send_json(404, {"error": "Producto no encontrado"})
                    return
                self.send_json(200, {"ok": True, "id": identifier})
                return
            fuel_match = re.fullmatch(r"/api/parity/gasolina/(\d+)", path)
            if fuel_match:
                if not _postgres_enabled():
                    self.send_json(503, {"error": "La gasolina compartida requiere PostgreSQL"})
                    return
                fuel_id = int(fuel_match.group(1))
                current_user = authenticated_user(self)
                with connection() as database:
                    current_row = database.execute("SELECT * FROM gasolina WHERE id = %s FOR UPDATE", (fuel_id,)).fetchone()
                    if not current_row:
                        self.send_json(404, {"error": "Registro de gasolina no encontrado"})
                        return
                    current = dict(current_row)
                    values = fuel_record_values(payload, current)
                    previous_driver = str(current.get("conductor") or "").strip()
                    payment_status = str(payload.get("paymentStatus") or payload.get("status") or "").strip().lower()
                    paid_flag = bool(payload.get("paidAtRegistration") is True or payment_status == "paid")
                    row = database.execute(
                        "UPDATE gasolina SET fecha = %s, conductor = %s, local = %s, factura = %s, estacion = %s WHERE id = %s RETURNING id, fecha, conductor, carro, kilometraje, galones, valor, local, factura, estacion",
                        (values["date"], values["driver"], values["storeId"], values["invoiceNumber"], values["station"], fuel_id),
                    ).fetchone()
                    item = fuel_record_item(row)
                    if paid_flag:
                        account, payment = paid_fuel_account_records(item, payload.get("paymentMethod") or "EFECTIVO", current_user)
                        database.execute(
                            "INSERT INTO domain_records (tenant_id, collection, id, data_json, version) VALUES (?, ?, ?, ?, 1) ON CONFLICT(tenant_id, collection, id) DO UPDATE SET data_json = excluded.data_json, version = domain_records.version + 1, updated_at = CURRENT_TIMESTAMP",
                            (tenant_id(self), "accountsPayable", account["id"], json.dumps(account, ensure_ascii=False, separators=(",", ":"))),
                        )
                        database.execute(
                            "INSERT INTO domain_records (tenant_id, collection, id, data_json, version) VALUES (?, ?, ?, ?, 1) ON CONFLICT(tenant_id, collection, id) DO UPDATE SET data_json = excluded.data_json, version = domain_records.version + 1, updated_at = CURRENT_TIMESTAMP",
                            (tenant_id(self), "supplierPayments", payment["id"], json.dumps(payment, ensure_ascii=False, separators=(",", ":"))),
                        )
                    else:
                        accounts = database.execute(
                            "SELECT id, data_json FROM domain_records WHERE tenant_id = ? AND collection = 'accountsPayable'",
                            (tenant_id(self),),
                        ).fetchall()
                        for account_row in accounts:
                            account = json.loads(account_row["data_json"] or "{}")
                            if str(account.get("fuelRecordId") or "") != str(fuel_id):
                                continue
                            account["issueDate"] = values["date"]
                            account["storeId"] = values["storeId"]
                            account["totalAmount"] = int(account.get("totalAmount") or item["amount"])
                            account["paidAmount"] = 0
                            account["balance"] = int(account.get("totalAmount") or item["amount"])
                            account["status"] = "PENDIENTE"
                            if values["driver"] != previous_driver and str(account.get("supplierName") or "") == previous_driver:
                                account["supplierName"] = values["driver"]
                                if str(account.get("supplierId") or "") == previous_driver:
                                    account["supplierId"] = values["driver"]
                            account["updatedAt"] = datetime.now().isoformat()
                            database.execute(
                                "UPDATE domain_records SET data_json = ?, version = version + 1, updated_at = CURRENT_TIMESTAMP WHERE tenant_id = ? AND collection = 'accountsPayable' AND id = ?",
                                (json.dumps(account, ensure_ascii=False, separators=(",", ":")), tenant_id(self), account_row["id"]),
                            )
                    database.execute(
                        "INSERT INTO audit_events (user_id, action, collection, record_id, data_json) VALUES (?, ?, ?, ?, ?)",
                        (current_user["id"], "UPDATE", "fuelRecords", str(fuel_id), json.dumps(item, ensure_ascii=False)),
                    )
                self.send_json(200, {"ok": True, "id": str(fuel_id), "item": item})
                return
            if path == "/api/users":
                current_user = authenticated_user(self)
                if normalize_role(current_user.get("role")) != "ADMINISTRADOR":
                    self.send_json(403, {"error": "Solo el administrador puede editar usuarios"})
                    return
                identifier = record_id(payload)
                username = str(payload.get("username", "")).strip()
                display_name = str(payload.get("displayName", payload.get("name", username))).strip() or username
                role = str(payload.get("role", "VENDEDOR")).strip().upper()
                password = str(payload.get("password", ""))
                active = 0 if payload.get("active") is False else 1
                valid_roles = {"ADMINISTRADOR", "GERENTE", "CONTADOR", "SUPERVISOR", "BODEGA", "CAJERO", "VENDEDOR"}
                if len(username) < 3 or role not in valid_roles:
                    raise ValueError("Usuario o rol no valido")
                if password and len(password) < 8:
                    raise ValueError("La clave debe tener al menos 8 caracteres")
                with connection() as database:
                    existing = database.execute("SELECT id, telegram_id FROM auth_users WHERE id = ? AND tenant_id = ?", (identifier, tenant_id(self, payload))).fetchone()
                    if not existing:
                        linked_employee = tenant_id(self, payload) == DEFAULT_TENANT and _sync_shared_app_user(
                            database,
                            identifier,
                            bool(active),
                            display_name,
                            role,
                            payload.get("storeId"),
                        )
                        if not linked_employee:
                            self.send_json(404, {"error": "Usuario no encontrado"})
                            return
                        self.send_json(200, {"ok": True, "id": identifier, "employeeUpdated": True})
                        return
                    telegram_id = updated_user_telegram_id(payload, existing)
                    if password:
                        database.execute("UPDATE auth_users SET username = ?, email = ?, phone = ?, role = ?, store_id = ?, active = ?, password_hash = ?, telegram_id = ?, display_name = ? WHERE id = ? AND tenant_id = ?", (username, str(payload.get("email", "")).strip(), str(payload.get("phone", "")).strip(), role, payload.get("storeId"), active, password_hash(password), telegram_id or None, display_name, identifier, tenant_id(self, payload)))
                    else:
                        database.execute("UPDATE auth_users SET username = ?, email = ?, phone = ?, role = ?, store_id = ?, active = ?, telegram_id = ?, display_name = ? WHERE id = ? AND tenant_id = ?", (username, str(payload.get("email", "")).strip(), str(payload.get("phone", "")).strip(), role, payload.get("storeId"), active, telegram_id or None, display_name, identifier, tenant_id(self, payload)))
                    if tenant_id(self, payload) == DEFAULT_TENANT:
                        _sync_shared_app_user(database, telegram_id, bool(active), display_name, role, payload.get("storeId"))
                    if not active:
                        database.execute("DELETE FROM auth_tokens WHERE user_id = ?", (identifier,))
                self.send_json(200, {"ok": True, "id": identifier})
                return
            if path == "/api/shared-entry":
                user = authenticated_user(self)
                if normalize_role(user.get("role")) != "ADMINISTRADOR":
                    self.send_json(403, {"error": "Solo el administrador puede editar entradas"})
                    return
                identifier = record_id(payload)
                if not _postgres_enabled():
                    with connection() as database:
                        row = database.execute("SELECT state_json FROM tenant_states WHERE tenant_id = ?", (tenant_id(self),)).fetchone()
                        state = json.loads(row[0]) if row else {}
                        entries = state.get("entries") or []
                        entry = next((item for item in entries if str(item.get("id")) == identifier), None)
                        if not entry:
                            self.send_json(404, {"error": "Entrada no encontrada"})
                            return
                        requested_store = str(payload.get("local") or payload.get("local_origen") or entry.get("local") or "").strip()
                        if requested_store != str(entry.get("local") or "").strip():
                            raise ValueError("El cambio de local requiere el inventario compartido de PostgreSQL")
                        account_updates = []
                        purchase_updates = []
                        entry.update({key: payload[key] for key in ("estado", "local", "supplier_name", "vendedor", "factura", "referencia", "observacion", "paymentMethod", "metodo_pago", "dueDate", "date", "fecha", "createdAt", "created_at") if key in payload})
                        if "items" in payload:
                            new_items = payload.get("items")
                            if not isinstance(new_items, list) or not new_items:
                                raise ValueError("La compra debe tener al menos un producto")
                            normalized_items = []
                            for item in new_items:
                                product_id = str(item.get("productId") or item.get("code") or "").strip()
                                quantity = int(float(item.get("quantity") or 0))
                                unit_cost = float(item.get("unitCost", item.get("cost", 0)) or 0)
                                if not product_id or quantity <= 0 or not math.isfinite(unit_cost) or unit_cost < 0:
                                    raise ValueError("Producto, cantidad y costo de entrada invalidos")
                                normalized_items.append({**item, "productId": product_id, "quantity": quantity, "unitCost": unit_cost, "subtotal": quantity * unit_cost})
                            entry["items"] = normalized_items
                            entry["total"] = sum(item["subtotal"] for item in normalized_items)
                            total = entry["total"]
                            supplier_id = str(payload.get("supplierId") or payload.get("supplier_id") or payload.get("proveedor_id") or "")
                            supplier_name = str(payload.get("supplierName") or payload.get("supplier_name") or payload.get("empleado") or entry.get("supplier_name") or "")
                            invoice = str(payload.get("supplierInvoice") or payload.get("factura") or entry.get("factura") or "")
                            references = {identifier, str(entry.get("referencia") or ""), str(payload.get("referencia") or "")}
                            references.discard("")
                            account_updates, linked_accounts = sync_shared_entry_payable(
                                database,
                                tenant_id(self, payload),
                                identifier,
                                entry.get("referencia"),
                                payload,
                                total,
                                str(payload.get("local") or entry.get("local") or ""),
                                entry.get("paymentMethod") or entry.get("metodo_pago") or "",
                                entry.get("fecha") or entry.get("createdAt") or entry.get("created_at"),
                            )

                            purchase_ids = references | {
                                str(account.get("purchaseId") or "")
                                for _, account in linked_accounts
                                if account.get("purchaseId")
                            }
                            purchase_rows = database.execute(
                                "SELECT id, data_json FROM domain_records WHERE tenant_id = ? AND collection = 'purchases'",
                                (tenant_id(self, payload),),
                            ).fetchall()
                            purchase_candidates = [(purchase_row, json.loads(purchase_row["data_json"] or "{}")) for purchase_row in purchase_rows]
                            linked_purchases = [
                                (purchase_row, purchase) for purchase_row, purchase in purchase_candidates
                                if str(purchase.get("id") or purchase_row["id"]) in purchase_ids
                            ]
                            if not linked_purchases and invoice:
                                normalize = lambda value: re.sub(r"[^a-z0-9]", "", str(value or "").casefold())
                                invoice_key = normalize(invoice)
                                supplier_key = normalize(supplier_name)
                                invoice_matches = [
                                    (purchase_row, purchase) for purchase_row, purchase in purchase_candidates
                                    if normalize(
                                        purchase.get("supplierInvoice")
                                        or purchase.get("invoiceNumber")
                                        or purchase.get("factura")
                                    ) == invoice_key
                                    and (
                                        not supplier_key
                                        or normalize(purchase.get("supplierName") or purchase.get("supplier_name")) == supplier_key
                                    )
                                ]
                                if len(invoice_matches) == 1:
                                    linked_purchases = invoice_matches
                            for purchase_row, purchase in linked_purchases:
                                purchase.update({
                                    "supplierId": supplier_id or purchase.get("supplierId", ""),
                                    "supplierName": supplier_name or purchase.get("supplierName", ""),
                                    "supplier_name": supplier_name or purchase.get("supplier_name", ""),
                                    "storeId": str(payload.get("local") or entry.get("local") or ""),
                                    "supplierInvoice": invoice or purchase.get("supplierInvoice", ""),
                                    "factura": invoice or purchase.get("factura", ""),
                                    "items": normalized_items,
                                    "total": total,
                                    "amount": total,
                                    "paymentMethod": str(payload.get("paymentMethod") or payload.get("metodo_pago") or purchase.get("paymentMethod") or ""),
                                    "dueDate": str(payload.get("dueDate") or purchase.get("dueDate") or ""),
                                    "date": str(payload.get("date") or payload.get("fecha") or payload.get("createdAt") or purchase.get("date") or ""),
                                    "createdAt": str(payload.get("date") or payload.get("fecha") or payload.get("createdAt") or purchase.get("createdAt") or ""),
                                    "fecha": str(payload.get("date") or payload.get("fecha") or purchase.get("fecha") or ""),
                                    "updatedAt": datetime.now(timezone.utc).isoformat(),
                                })
                                database.execute(
                                    "UPDATE domain_records SET data_json = ?, version = version + 1, updated_at = CURRENT_TIMESTAMP WHERE tenant_id = ? AND collection = 'purchases' AND id = ?",
                                    (json.dumps(purchase, ensure_ascii=False, separators=(",", ":")), tenant_id(self, payload), purchase_row["id"]),
                                )
                                purchase_updates.append(purchase)
                        database.execute("UPDATE tenant_states SET state_json = ?, updated_at = CURRENT_TIMESTAMP WHERE tenant_id = ?", (json.dumps(state, ensure_ascii=False), tenant_id(self)))
                    self.send_json(200, {"ok": True, "id": identifier, "updated": True, "total": entry.get("total", 0), "accountsPayable": account_updates, "purchases": purchase_updates})
                    return
                with connection() as database:
                    movement = database.execute("SELECT id, tipo, estado, local_origen, empleado, vendedor, factura, referencia, observacion, metodo_pago, fecha FROM movimientos WHERE id = %s FOR UPDATE", (identifier,)).fetchone()
                    if not movement or str(movement["tipo"] or "").upper() != "ENTRADA":
                        self.send_json(404, {"error": "Entrada no encontrada"})
                        return
                    source_store_id = str(movement["local_origen"] or "").strip()
                    store_id = str(payload.get("local") or payload.get("local_origen") or source_store_id).strip()
                    if not source_store_id or not store_id:
                        raise ValueError("La entrada debe tener un local de origen y un local destino válidos")
                    enforce_user_store_proxy(user, source_store_id)
                    enforce_user_store_proxy(user, store_id)
                    if store_id != source_store_id and not database.execute(
                        "SELECT nombre FROM locales WHERE nombre = %s AND activo = TRUE",
                        (store_id,),
                    ).fetchone():
                        raise ValueError("El local destino no existe o está inactivo")

                    account_updates = []
                    purchase_updates = []
                    old_lines = database.execute(
                        "SELECT codigo, cantidad, precio_unitario, precio_total FROM movimiento_productos WHERE movimiento_id = %s FOR UPDATE",
                        (identifier,),
                    ).fetchall()
                    old_quantities = {}
                    old_total = 0
                    for line in old_lines:
                        code = str(line["codigo"] or "")
                        quantity = int(line["cantidad"] or 0)
                        old_quantities[code] = old_quantities.get(code, 0) + quantity
                        old_total += int(line["precio_total"] or (quantity * int(line["precio_unitario"] or 0)))

                    total = old_total
                    new_quantities = dict(old_quantities)
                    if "items" in payload:
                        items = payload.get("items")
                        if not isinstance(items, list) or not items:
                            raise ValueError("La compra debe tener al menos un producto")
                        normalized = []
                        new_quantities = {}
                        total = 0
                        for item in items:
                            code = str(item.get("productId") or item.get("code") or "").strip()
                            try:
                                quantity_value = float(item.get("quantity", 0))
                                unit_cost_value = float(item.get("unitCost", item.get("cost", 0)) or 0)
                            except (TypeError, ValueError) as error:
                                raise ValueError("Cantidad o costo de entrada invalido") from error
                            if not code or not math.isfinite(quantity_value) or not quantity_value.is_integer() or quantity_value <= 0 or not math.isfinite(unit_cost_value) or unit_cost_value < 0:
                                raise ValueError("Producto, cantidad y costo de entrada invalidos")
                            quantity = int(quantity_value)
                            unit_cost = int(round(unit_cost_value))
                            product = database.execute("SELECT nombre_producto FROM productos WHERE codigo = %s", (code,)).fetchone()
                            if not product:
                                raise ValueError(f"El producto {code} no existe")
                            normalized.append((code, str(product["nombre_producto"] or code), quantity, unit_cost))
                            new_quantities[code] = new_quantities.get(code, 0) + quantity
                            total += quantity * unit_cost
                    _apply_shared_entry_inventory_deltas(
                        database,
                        source_store_id,
                        store_id,
                        old_quantities,
                        new_quantities,
                    )
                    if "items" in payload:
                        database.execute("DELETE FROM movimiento_productos WHERE movimiento_id = %s", (identifier,))
                        for code, description, quantity, unit_cost in normalized:
                            subtotal = quantity * unit_cost
                            database.execute(
                                "INSERT INTO movimiento_productos (movimiento_id, codigo, descripcion, cantidad, precio_unitario, precio_total, entrada, salida) VALUES (%s, %s, %s, %s, %s, %s, %s, 0)",
                                (identifier, code, description, quantity, unit_cost, subtotal, quantity),
                            )
                    updated = database.execute(
                        "UPDATE movimientos SET estado = %s, local_origen = %s, empleado = %s, vendedor = %s, factura = %s, referencia = %s, observacion = %s, metodo_pago = %s, fecha = %s WHERE id = %s",
                        (str(payload.get("estado") or payload.get("status") or "COMPLETADO"), store_id, str(payload.get("supplier_name") or payload.get("supplierName") or payload.get("empleado") or ""), str(payload.get("vendedor") or ""), str(payload.get("factura") or payload.get("supplierInvoice") or ""), str(payload.get("referencia") or ""), str(payload.get("observacion") or payload.get("notes") or ""), str(payload.get("paymentMethod") or payload.get("metodo_pago") or movement["metodo_pago"] or ""), str(payload.get("date") or payload.get("fecha") or payload.get("createdAt") or movement["fecha"] or "").strip()[:10] or None, identifier),
                    ).rowcount
                    if "items" in payload or store_id != source_store_id:
                        purchase_references = {identifier}
                        if movement["referencia"]:
                            purchase_references.add(str(movement["referencia"]))
                        if payload.get("referencia"):
                            purchase_references.add(str(payload["referencia"]))
                        supplier_id = str(payload.get("supplierId") or payload.get("supplier_id") or payload.get("proveedor_id") or "")
                        supplier_name = str(payload.get("supplierName") or payload.get("supplier_name") or payload.get("empleado") or movement["empleado"] or "")
                        invoice = str(payload.get("supplierInvoice") or payload.get("factura") or movement["factura"] or "")
                        account_updates, linked_accounts = sync_shared_entry_payable(
                            database,
                            tenant_id(self, payload),
                            identifier,
                            movement["referencia"],
                            payload,
                            total,
                            store_id,
                            movement["metodo_pago"],
                            movement.get("fecha") or "",
                        )
                        linked_purchase_ids = purchase_references | {
                            str(account.get("purchaseId") or "")
                            for _, account in linked_accounts
                            if account.get("purchaseId")
                        }
                        purchase_rows = database.execute(
                            "SELECT id, data_json FROM domain_records WHERE tenant_id = ? AND collection = 'purchases' FOR UPDATE",
                            (tenant_id(self, payload),),
                        ).fetchall()
                        purchase_candidates = [
                            (row, json.loads(row["data_json"] or "{}"))
                            for row in purchase_rows
                        ]
                        linked_purchases = [
                            (row, purchase) for row, purchase in purchase_candidates
                            if str(purchase.get("id") or row["id"]) in linked_purchase_ids
                        ]
                        if not linked_purchases and invoice:
                            invoice_key = re.sub(r"[^a-z0-9]", "", invoice.casefold())
                            supplier_key = re.sub(r"[^a-z0-9]", "", supplier_name.casefold())
                            invoice_matches = [
                                (row, purchase) for row, purchase in purchase_candidates
                                if re.sub(r"[^a-z0-9]", "", str(
                                    purchase.get("supplierInvoice")
                                    or purchase.get("invoiceNumber")
                                    or purchase.get("factura")
                                    or ""
                                ).casefold()) == invoice_key
                                and (
                                    not supplier_key
                                    or re.sub(r"[^a-z0-9]", "", str(
                                        purchase.get("supplierName")
                                        or purchase.get("supplier_name")
                                        or ""
                                    ).casefold()) == supplier_key
                                )
                            ]
                            if len(invoice_matches) == 1:
                                linked_purchases = invoice_matches
                        if "items" in payload or store_id != source_store_id:
                            for purchase_row, purchase in linked_purchases:
                                purchase_values = {
                                    "supplierId": supplier_id or purchase.get("supplierId", ""),
                                    "supplierName": supplier_name or purchase.get("supplierName", ""),
                                    "supplier_name": supplier_name or purchase.get("supplier_name", ""),
                                    "storeId": store_id,
                                    "local": store_id,
                                    "supplierInvoice": invoice or purchase.get("supplierInvoice", ""),
                                    "factura": invoice or purchase.get("factura", ""),
                                    "paymentMethod": str(payload.get("paymentMethod") or payload.get("metodo_pago") or purchase.get("paymentMethod") or ""),
                                    "dueDate": str(payload.get("dueDate") or purchase.get("dueDate") or ""),
                                    "updatedAt": datetime.now(timezone.utc).isoformat(),
                                }
                                if "items" in payload:
                                    purchase_values.update({"items": items, "total": total, "amount": total})
                                purchase.update(purchase_values)
                                database.execute(
                                    "UPDATE domain_records SET data_json = ?, version = version + 1, "
                                    "updated_at = CURRENT_TIMESTAMP WHERE tenant_id = ? AND collection = 'purchases' AND id = ?",
                                    (
                                        json.dumps(purchase, ensure_ascii=False, separators=(",", ":")),
                                        tenant_id(self, payload),
                                        purchase_row["id"],
                                    ),
                                )
                                purchase_updates.append(purchase)
                self.send_json(200, {"ok": True, "id": identifier, "updated": bool(updated), "total": total, "accountsPayable": account_updates, "purchases": purchase_updates})
                return
            if path == "/api/catalog/sale":
                current_user = authenticated_user(self)
                if normalize_role(current_user.get("role")) != "ADMINISTRADOR":
                    self.send_json(403, {"error": "Solo el administrador puede editar ventas"})
                    return
                identifier = record_id(payload)
                items = payload.get("items", [])
                if isinstance(items, str):
                    items = json.loads(items)
                if uses_shared_operational_schema(self, payload):
                    with connection() as database:
                        sale = database.execute("SELECT id, local_origen, cliente FROM movimientos WHERE id = %s AND UPPER(COALESCE(tipo, '')) = 'VENTA' FOR UPDATE", (identifier,)).fetchone()
                        if not sale:
                            self.send_json(404, {"error": "Venta no encontrada"})
                            return
                        store_id = str(sale["local_origen"] or "")
                        enforce_user_store_proxy(current_user, store_id)
                        customer_name = resolve_shared_sale_customer(
                            database,
                            payload,
                            str(sale["cliente"] or ""),
                            tenant_id(self, payload),
                        )
                        old_items = database.execute("SELECT codigo, cantidad FROM movimiento_productos WHERE movimiento_id = %s FOR UPDATE", (identifier,)).fetchall()
                        for old_item in old_items:
                            database.execute("UPDATE inventarios SET cantidad = cantidad + %s, actualizado = CURRENT_TIMESTAMP WHERE local = %s AND codigo = %s", (int(old_item["cantidad"] or 0), store_id, old_item["codigo"]))
                        if items:
                            normalized = []
                            for item in items:
                                code = str(item.get("productId") or item.get("code") or "").strip()
                                quantity = int(float(item.get("quantity", 0) or 0))
                                price = int(float(item.get("unitPrice", item.get("price", 0)) or 0))
                                product = database.execute("SELECT nombre_producto FROM productos WHERE codigo = %s AND UPPER(COALESCE(activo, 'SI')) <> 'NO'", (code,)).fetchone()
                                stock = database.execute("SELECT cantidad FROM inventarios WHERE local = %s AND codigo = %s FOR UPDATE", (store_id, code)).fetchone()
                                if not product or not stock or quantity <= 0 or price <= 0 or int(stock["cantidad"] or 0) < quantity:
                                    raise ValueError("Producto inexistente, precio invalido o stock insuficiente para la venta editada")
                                normalized.append((code, product["nombre_producto"], quantity, price))
                            database.execute("DELETE FROM movimiento_productos WHERE movimiento_id = %s", (identifier,))
                            total = 0
                            for code, description, quantity, price in normalized:
                                database.execute("UPDATE inventarios SET cantidad = cantidad - %s, actualizado = CURRENT_TIMESTAMP WHERE local = %s AND codigo = %s", (quantity, store_id, code))
                                database.execute("INSERT INTO movimiento_productos (movimiento_id, codigo, descripcion, cantidad, precio_unitario, precio_total, entrada, salida) VALUES (%s, %s, %s, %s, %s, %s, 0, %s)", (identifier, code, description, quantity, price, quantity * price, quantity))
                                total += quantity * price
                            sale_date = str(payload.get("date") or payload.get("fecha") or payload.get("createdAt") or "").strip()[:10]
                            database.execute("UPDATE movimientos SET cliente = %s, metodo_pago = %s, factura = %s, fecha = %s WHERE id = %s", (customer_name, str(payload.get("paymentMethod") or payload.get("metodo_pago") or ""), str(payload.get("invoiceNumber") or payload.get("factura") or ""), sale_date or None, identifier))
                        else:
                            sale_date = str(payload.get("date") or payload.get("fecha") or payload.get("createdAt") or "").strip()[:10]
                            database.execute("UPDATE movimientos SET cliente = %s, metodo_pago = %s, fecha = %s WHERE id = %s", (customer_name, str(payload.get("paymentMethod") or payload.get("metodo_pago") or ""), sale_date or None, identifier))
                    self.send_json(200, {"ok": True, "id": identifier})
                    return
                with connection() as database:
                    sale = database.execute("SELECT store_id, total FROM sales WHERE id = ? AND tenant_id = ?", (identifier, tenant_id(self, payload))).fetchone()
                    if not sale:
                        self.send_json(404, {"error": "Venta no encontrada"})
                        return
                    sale_date = str(payload.get("date") or payload.get("fecha") or payload.get("createdAt") or "").strip()[:10]
                    if items:
                        old_items = database.execute("SELECT product_id, quantity FROM sale_items WHERE sale_id = ?", (identifier,)).fetchall()
                        for item in old_items:
                            database.execute("UPDATE inventory SET quantity = quantity + ? WHERE tenant_id = ? AND product_id = ? AND store_id = ?", (float(item[1]), tenant_id(self, payload), item[0], sale[0]))
                        total = float(payload.get("transport", 0) or 0)
                        database.execute("DELETE FROM sale_items WHERE sale_id = ?", (identifier,))
                        for item in items:
                            product_id, quantity, price = str(item.get("productId", "")).strip(), float(item.get("quantity", 0)), float(item.get("unitPrice", item.get("price", 0)))
                            if not product_id or quantity <= 0 or price < 0:
                                raise ValueError("Producto, cantidad y precio invalidos")
                            stock = database.execute("SELECT quantity FROM inventory WHERE tenant_id = ? AND product_id = ? AND store_id = ?", (tenant_id(self, payload), product_id, sale[0])).fetchone()
                            if not stock or float(stock[0]) < quantity:
                                raise ValueError("Stock insuficiente para la venta editada")
                            database.execute("INSERT INTO sale_items (sale_id, product_id, quantity, unit_price, tax_rate) VALUES (?, ?, ?, ?, ?)", (identifier, product_id, quantity, price, float(item.get("taxRate", 0))))
                            database.execute("UPDATE inventory SET quantity = quantity - ? WHERE tenant_id = ? AND product_id = ? AND store_id = ?", (quantity, tenant_id(self, payload), product_id, sale[0]))
                            total += quantity * price
                        updated = database.execute("UPDATE sales SET customer_id = ?, invoice_number = ?, payment_method = ?, total = ?, created_at = ? WHERE id = ? AND tenant_id = ?", (payload.get("customerId"), str(payload.get("invoiceNumber", "")), str(payload.get("paymentMethod", "")), total, sale_date or None, identifier, tenant_id(self, payload))).rowcount
                    else:
                        updated = database.execute("UPDATE sales SET customer_id = ?, invoice_number = ?, payment_method = ?, created_at = ? WHERE id = ? AND tenant_id = ?", (payload.get("customerId"), str(payload.get("invoiceNumber", "")), str(payload.get("paymentMethod", "")), sale_date or None, identifier, tenant_id(self, payload))).rowcount
                    if not updated:
                        self.send_json(404, {"error": "Venta no encontrada"})
                        return
                    database.execute("INSERT INTO audit_events (user_id, action, collection, record_id, data_json) VALUES (?, ?, ?, ?, ?)", (current_user["id"], "UPDATE", "sales", identifier, json.dumps(payload, ensure_ascii=False)))
                self.send_json(200, {"ok": True, "id": identifier})
                return
            if uses_shared_operational_schema(self, payload) and path in {"/api/catalog/product", "/api/catalog/store"}:
                identifier = record_id(payload)
                with connection() as database:
                    if path.endswith("/product"):
                        name = str(payload.get("name") or payload.get("nombre_producto") or "").strip()
                        code = str(payload.get("code") or payload.get("codigo") or identifier).strip()
                        if not name or not code:
                            raise ValueError("El producto requiere codigo y nombre")
                        if code != identifier and database.execute("SELECT 1 FROM productos WHERE codigo = %s", (code,)).fetchone():
                            raise ValueError("El nuevo codigo ya existe")
                        existing = database.execute(
                            "SELECT BTRIM(codigo) AS id, nombre_producto AS name, COALESCE(precio_venta, 0) AS sale_price, COALESCE(precio_minimo, 0) AS minimum_price FROM productos WHERE codigo = %s FOR UPDATE",
                            (identifier,),
                        ).fetchone()
                        existing_minimum_price = existing["minimum_price"] if existing else 0
                        sale_price, minimum_price = _catalog_product_prices(payload, existing_minimum_price)
                        updated = database.execute("UPDATE productos SET codigo = %s, nombre_producto = %s, precio_compra = %s, precio_venta = %s, precio_minimo = %s, activo = %s WHERE codigo = %s", (code, name, int(float(payload.get("cost", payload.get("precio_compra", 0)) or 0)), sale_price, minimum_price, "NO" if payload.get("active") is False else "SI", identifier)).rowcount
                        if updated and code != identifier:
                            database.execute("UPDATE inventarios SET codigo = %s WHERE codigo = %s", (code, identifier))
                            database.execute("UPDATE movimiento_productos SET codigo = %s WHERE codigo = %s", (code, identifier))
                            database.execute("UPDATE comisiones_productos SET codigo = %s WHERE codigo = %s", (code, identifier))
                        if updated and existing and (
                            float(existing["sale_price"] or 0) != float(sale_price)
                            or float(existing["minimum_price"] or 0) != float(minimum_price)
                        ):
                            current_user = authenticated_user(self)
                            audit_data = {
                                "tenantId": tenant_id(self, payload),
                                "operationType": "individual",
                                "productId": identifier,
                                "productCode": code,
                                "productName": name,
                                "salePriceBefore": float(existing["sale_price"] or 0),
                                "salePriceAfter": sale_price,
                                "minimumPriceBefore": float(existing["minimum_price"] or 0),
                                "minimumPriceAfter": minimum_price,
                            }
                            database.execute(
                                "INSERT INTO audit_events (user_id, action, collection, record_id, data_json) VALUES (?, ?, ?, ?, ?)",
                                (current_user["id"], "UPDATE", "products", identifier, json.dumps(audit_data, ensure_ascii=False)),
                            )
                    else:
                        code = str(payload.get("code") or payload.get("codigo") or "").strip()
                        name = str(payload.get("name") or payload.get("nombre") or "").strip()
                        if not code or not name:
                            raise ValueError("El local requiere codigo y nombre")
                        updated = database.execute("UPDATE locales SET nombre = %s, direccion = %s, telefono = %s, activo = %s WHERE nombre = %s", (name, str(payload.get("address", "")), str(payload.get("phone", "")), payload.get("active") is not False, identifier)).rowcount
                if not updated:
                    self.send_json(404, {"error": "Registro compartido no encontrado"})
                    return
                self.send_json(200, {"ok": True, "id": identifier})
                return
            if path not in {"/api/catalog/product", "/api/catalog/store"}:
                self.send_json(404, {"error": "Ruta no encontrada"})
                return

            current_tenant = tenant_id(self, payload)
            identifier = record_id(payload)
            with connection() as database:
                if path.endswith("/product"):
                    name = str(payload.get("name", "")).strip()
                    code = str(payload.get("code", "")).strip()
                    if not name or not code:
                        raise ValueError("El producto requiere codigo y nombre")
                    existing = database.execute(
                        "SELECT id, name, sale_price, minimum_price FROM products WHERE id = ? AND tenant_id = ?",
                        (identifier, current_tenant),
                    ).fetchone()
                    existing_minimum_price = existing["minimum_price"] if existing else 0
                    sale_price, minimum_price = _catalog_product_prices(payload, existing_minimum_price)
                    updated = database.execute(
                        "UPDATE products SET code = ?, name = ?, reference = ?, barcode = ?, category = ?, cost = ?, sale_price = ?, minimum_price = ?, tax_rate = ?, active = ? WHERE id = ? AND tenant_id = ?",
                        (code, name, str(payload.get("reference", "")), str(payload.get("barcode", "")), str(payload.get("category", "")), float(payload.get("cost", 0)), sale_price, minimum_price, float(payload.get("taxRate", 0)), 0 if payload.get("active") is False else 1, identifier, current_tenant),
                    ).rowcount
                    if updated and existing and (
                        float(existing["sale_price"] or 0) != float(sale_price)
                        or float(existing["minimum_price"] or 0) != float(minimum_price)
                    ):
                        current_user = authenticated_user(self)
                        audit_data = {
                            "tenantId": current_tenant,
                            "operationType": "individual",
                            "productId": identifier,
                            "productCode": code,
                            "productName": name,
                            "salePriceBefore": float(existing["sale_price"] or 0),
                            "salePriceAfter": sale_price,
                            "minimumPriceBefore": float(existing["minimum_price"] or 0),
                            "minimumPriceAfter": minimum_price,
                        }
                        database.execute(
                            "INSERT INTO audit_events (user_id, action, collection, record_id, data_json) VALUES (?, ?, ?, ?, ?)",
                            (current_user["id"], "UPDATE", "products", identifier, json.dumps(audit_data, ensure_ascii=False)),
                        )
                else:
                    name = str(payload.get("name", "")).strip()
                    code = str(payload.get("code", "")).strip()
                    if not name or not code:
                        raise ValueError("El local requiere codigo y nombre")
                    updated = database.execute(
                        "UPDATE stores SET code = ?, name = ?, address = ?, phone = ?, active = ? WHERE id = ? AND tenant_id = ?",
                        (code, name, str(payload.get("address", "")), str(payload.get("phone", "")), 0 if payload.get("active") is False or payload.get("status") == "Inactivo" else 1, identifier, current_tenant),
                    ).rowcount
            if not updated:
                self.send_json(404, {"error": "Registro no encontrado"})
                return
            self.send_json(200, {"ok": True, "id": identifier})
        except (ValueError, json.JSONDecodeError) as error:
            self.send_json(400, {"error": str(error)})
        except Exception as error:
            self.send_json(500, {"error": f"No se pudo actualizar el registro: {error}"})

    def log_message(self, format: str, *args) -> None:
        if self.path.startswith("/api/"):
            super().log_message(format, *args)


if __name__ == "__main__":
    if not acquire_instance_lock():
        print("FAMIMUEBLES ERP ya esta ejecutandose; se cierra esta instancia.")
        raise SystemExit(0)
    with connection():
        print(f"PostgreSQL verificado: {POSTGRES_CONFIG['host']}:{POSTGRES_CONFIG['port']}/{POSTGRES_CONFIG['dbname']}")
    server = ThreadingHTTPServer((HOST, PORT), AppHandler)
    print(f"FAMIMUEBLES ERP: http://{HOST}:{PORT}")
    print(f"Base de datos: PostgreSQL {POSTGRES_CONFIG['host']}:{POSTGRES_CONFIG['port']}/{POSTGRES_CONFIG['dbname']}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServidor detenido")
    finally:
        server.server_close()
        if INSTANCE_LOCK_HANDLE is not None:
            INSTANCE_LOCK_HANDLE.close()
