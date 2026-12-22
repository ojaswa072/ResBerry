from __future__ import annotations

import json
import re
import sqlite3
import threading
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Protocol

from backend.app.config import Settings
from backend.app.schemas import MasterProfile, ResumeVariant, Snapshot, ThemeConfig

WORKSPACE_TOKEN_RE = re.compile(r"^[A-Za-z0-9_-]{16,128}$")
SHA256_RE = re.compile(r"^[0-9a-f]{64}$")


def _utcnow_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def validate_workspace_token(token: str) -> str:
    cleaned = token.strip()
    if not WORKSPACE_TOKEN_RE.fullmatch(cleaned):
        raise ValueError(
            "Workspace token must be 16-128 URL-safe characters ([A-Za-z0-9_-])"
        )
    return cleaned


@dataclass(frozen=True)
class WorkspaceRecord:
    token: str
    profile: MasterProfile
    variants: list[ResumeVariant]
    active_variant_id: str | None
    theme: ThemeConfig
    created_at: str
    updated_at: str


@dataclass(frozen=True)
class PdfCacheEntry:
    sha256: str
    file_path: str
    page_count: int
    spill_snippet: str | None
    byte_size: int
    created_at: str
    last_accessed_at: str


@dataclass(frozen=True)
class DeleteWorkspaceResult:
    deleted_workspaces: int
    deleted_snapshots: int
    deleted_pdf_cache_rows: int
    deleted_pdf_files: int


class WorkspaceRepository(Protocol):
    def init_schema(self) -> None: ...

    def get_workspace(self, token: str) -> WorkspaceRecord | None: ...

    def upsert_workspace(
        self,
        *,
        token: str,
        profile: MasterProfile,
        variants: list[ResumeVariant],
        active_variant_id: str | None,
        theme: ThemeConfig,
    ) -> WorkspaceRecord: ...

    def list_snapshots(self, token: str) -> list[Snapshot]: ...

    def create_snapshot(self, token: str, snapshot: Snapshot) -> Snapshot: ...

    def delete_snapshot(self, token: str, snapshot_id: str) -> bool: ...

    def get_pdf_cache(self, sha256: str) -> PdfCacheEntry | None: ...

    def put_pdf_cache(
        self,
        entry: PdfCacheEntry,
        *,
        workspace_token: str | None = None,
    ) -> None: ...

    def touch_pdf_cache(
        self,
        sha256: str,
        *,
        workspace_token: str | None = None,
    ) -> None: ...

    def delete_workspace_data(self, token: str) -> DeleteWorkspaceResult: ...

    def prune_pdf_cache(self, max_bytes: int) -> int: ...


def _parse_sqlite_path(database_url: str) -> str:
    if database_url == "sqlite:///:memory:":
        return ":memory:"
    if database_url.startswith("sqlite:////"):
        return "/" + database_url[len("sqlite:////") :]
    if database_url.startswith("sqlite:///"):
        return database_url[len("sqlite:///") :]
    raise ValueError(f"Unsupported SQLite DATABASE_URL: {database_url!r}")


class SqliteWorkspaceRepository:
    """SQLite persistence repository keyed by anonymous opaque workspace token.

    Schema and methods are isolated behind WorkspaceRepository so PostgreSQL
    with JSONB columns can be swapped in cleanly via DATABASE_URL.
    """

    def __init__(self, database_url: str, *, pdf_cache_dir: str | None = None) -> None:
        self._db_path = _parse_sqlite_path(database_url)
        self._pdf_cache_dir = Path(pdf_cache_dir).resolve() if pdf_cache_dir else None
        if self._db_path != ":memory:":
            Path(self._db_path).parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(
            self._db_path,
            check_same_thread=False,
            isolation_level=None,
        )
        self._conn.row_factory = sqlite3.Row
        with self._lock:
            self._conn.execute("PRAGMA foreign_keys = ON;")
            if self._db_path != ":memory:":
                self._conn.execute("PRAGMA journal_mode = WAL;")
            self._conn.execute("PRAGMA busy_timeout = 5000;")

    def init_schema(self) -> None:
        with self._lock:
            self._conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS workspaces (
                    token TEXT PRIMARY KEY,
                    profile_json TEXT NOT NULL,
                    variants_json TEXT NOT NULL,
                    active_variant_id TEXT,
                    theme_json TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS snapshots (
                    id TEXT PRIMARY KEY,
                    workspace_token TEXT NOT NULL,
                    label TEXT NOT NULL,
                    profile_id TEXT NOT NULL,
                    variant_id TEXT,
                    snapshot_json TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (workspace_token) REFERENCES workspaces(token) ON DELETE CASCADE
                );

                CREATE INDEX IF NOT EXISTS idx_snapshots_workspace_created
                    ON snapshots(workspace_token, created_at DESC);

                CREATE TABLE IF NOT EXISTS pdf_cache (
                    sha256 TEXT PRIMARY KEY,
                    file_path TEXT NOT NULL,
                    page_count INTEGER NOT NULL,
                    spill_snippet TEXT,
                    byte_size INTEGER NOT NULL,
                    created_at TEXT NOT NULL,
                    last_accessed_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS workspace_pdf_refs (
                    workspace_token TEXT NOT NULL,
                    sha256 TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    PRIMARY KEY (workspace_token, sha256)
                );

                CREATE INDEX IF NOT EXISTS idx_workspace_pdf_refs_sha
                    ON workspace_pdf_refs(sha256);
                """
            )

    def close(self) -> None:
        with self._lock:
            self._conn.close()

    def get_workspace(self, token: str) -> WorkspaceRecord | None:
        safe_token = validate_workspace_token(token)
        with self._lock:
            row = self._conn.execute(
                """
                SELECT token, profile_json, variants_json, active_variant_id,
                       theme_json, created_at, updated_at
                FROM workspaces
                WHERE token = ?
                """,
                (safe_token,),
            ).fetchone()
        if row is None:
            return None

        profile = MasterProfile.model_validate_json(row["profile_json"])
        raw_variants = json.loads(row["variants_json"])
        variants = [ResumeVariant.model_validate(item) for item in raw_variants]
        theme = ThemeConfig.model_validate_json(row["theme_json"])
        return WorkspaceRecord(
            token=row["token"],
            profile=profile,
            variants=variants,
            active_variant_id=row["active_variant_id"],
            theme=theme,
            created_at=row["created_at"],
            updated_at=row["updated_at"],
        )

    def upsert_workspace(
        self,
        *,
        token: str,
        profile: MasterProfile,
        variants: list[ResumeVariant],
        active_variant_id: str | None,
        theme: ThemeConfig,
    ) -> WorkspaceRecord:
        safe_token = validate_workspace_token(token)
        now = _utcnow_iso()
        profile_json = profile.model_dump_json()
        variants_json = json.dumps([v.model_dump(mode="json") for v in variants])
        theme_json = theme.model_dump_json()

        with self._lock:
            self._conn.execute("BEGIN IMMEDIATE;")
            try:
                existing = self._conn.execute(
                    "SELECT created_at FROM workspaces WHERE token = ?",
                    (safe_token,),
                ).fetchone()
                created_at = existing["created_at"] if existing else now
                self._conn.execute(
                    """
                    INSERT INTO workspaces (
                        token, profile_json, variants_json, active_variant_id,
                        theme_json, created_at, updated_at
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(token) DO UPDATE SET
                        profile_json = excluded.profile_json,
                        variants_json = excluded.variants_json,
                        active_variant_id = excluded.active_variant_id,
                        theme_json = excluded.theme_json,
                        updated_at = excluded.updated_at
                    """,
                    (
                        safe_token,
                        profile_json,
                        variants_json,
                        active_variant_id,
                        theme_json,
                        created_at,
                        now,
                    ),
                )
                self._conn.execute("COMMIT;")
            except Exception:
                self._conn.execute("ROLLBACK;")
                raise

        return WorkspaceRecord(
            token=safe_token,
            profile=profile,
            variants=variants,
            active_variant_id=active_variant_id,
            theme=theme,
            created_at=created_at,
            updated_at=now,
        )

    def list_snapshots(self, token: str) -> list[Snapshot]:
        safe_token = validate_workspace_token(token)
        with self._lock:
            rows = self._conn.execute(
                """
                SELECT snapshot_json
                FROM snapshots
                WHERE workspace_token = ?
                ORDER BY created_at DESC
                """,
                (safe_token,),
            ).fetchall()
        return [Snapshot.model_validate_json(row["snapshot_json"]) for row in rows]

    def create_snapshot(self, token: str, snapshot: Snapshot) -> Snapshot:
        safe_token = validate_workspace_token(token)
        now = _utcnow_iso()
        snapshot_json = snapshot.model_dump_json()
        with self._lock:
            self._conn.execute("BEGIN IMMEDIATE;")
            try:
                ws = self._conn.execute(
                    "SELECT 1 FROM workspaces WHERE token = ?",
                    (safe_token,),
                ).fetchone()
                if ws is None:
                    # Auto-initialize workspace row from snapshot state if absent.
                    self._conn.execute(
                        """
                        INSERT INTO workspaces (
                            token, profile_json, variants_json, active_variant_id,
                            theme_json, created_at, updated_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            safe_token,
                            snapshot.profile.model_dump_json(),
                            json.dumps(
                                [snapshot.variant.model_dump(mode="json")]
                                if snapshot.variant
                                else []
                            ),
                            snapshot.variant.id if snapshot.variant else None,
                            snapshot.theme.model_dump_json(),
                            now,
                            now,
                        ),
                    )

                self._conn.execute(
                    """
                    INSERT INTO snapshots (
                        id, workspace_token, label, profile_id, variant_id,
                        snapshot_json, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        snapshot.id,
                        safe_token,
                        snapshot.label,
                        snapshot.profileId,
                        snapshot.variantId,
                        snapshot_json,
                        snapshot.createdAt.isoformat(),
                    ),
                )
                self._conn.execute("COMMIT;")
            except Exception:
                self._conn.execute("ROLLBACK;")
                raise
        return snapshot

    def delete_snapshot(self, token: str, snapshot_id: str) -> bool:
        safe_token = validate_workspace_token(token)
        with self._lock:
            cur = self._conn.execute(
                "DELETE FROM snapshots WHERE workspace_token = ? AND id = ?",
                (safe_token, snapshot_id),
            )
            return cur.rowcount > 0

    def get_pdf_cache(self, sha256: str) -> PdfCacheEntry | None:
        if not SHA256_RE.fullmatch(sha256):
            return None
        with self._lock:
            row = self._conn.execute(
                """
                SELECT sha256, file_path, page_count, spill_snippet,
                       byte_size, created_at, last_accessed_at
                FROM pdf_cache
                WHERE sha256 = ?
                """,
                (sha256,),
            ).fetchone()
        if row is None:
            return None
        return PdfCacheEntry(
            sha256=row["sha256"],
            file_path=row["file_path"],
            page_count=int(row["page_count"]),
            spill_snippet=row["spill_snippet"],
            byte_size=int(row["byte_size"]),
            created_at=row["created_at"],
            last_accessed_at=row["last_accessed_at"],
        )

    def put_pdf_cache(
        self,
        entry: PdfCacheEntry,
        *,
        workspace_token: str | None = None,
    ) -> None:
        if not SHA256_RE.fullmatch(entry.sha256):
            raise ValueError("Invalid SHA-256 hex digest")
        safe_token = validate_workspace_token(workspace_token) if workspace_token else None

        with self._lock:
            self._conn.execute("BEGIN IMMEDIATE;")
            try:
                self._conn.execute(
                    """
                    INSERT INTO pdf_cache (
                        sha256, file_path, page_count, spill_snippet,
                        byte_size, created_at, last_accessed_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(sha256) DO UPDATE SET
                        file_path = excluded.file_path,
                        page_count = excluded.page_count,
                        spill_snippet = excluded.spill_snippet,
                        byte_size = excluded.byte_size,
                        last_accessed_at = excluded.last_accessed_at
                    """,
                    (
                        entry.sha256,
                        entry.file_path,
                        entry.page_count,
                        entry.spill_snippet,
                        entry.byte_size,
                        entry.created_at,
                        entry.last_accessed_at,
                    ),
                )
                if safe_token:
                    self._conn.execute(
                        """
                        INSERT OR IGNORE INTO workspace_pdf_refs (
                            workspace_token, sha256, created_at
                        ) VALUES (?, ?, ?)
                        """,
                        (safe_token, entry.sha256, _utcnow_iso()),
                    )
                self._conn.execute("COMMIT;")
            except Exception:
                self._conn.execute("ROLLBACK;")
                raise

    def touch_pdf_cache(
        self,
        sha256: str,
        *,
        workspace_token: str | None = None,
    ) -> None:
        if not SHA256_RE.fullmatch(sha256):
            return
        safe_token = validate_workspace_token(workspace_token) if workspace_token else None
        now = _utcnow_iso()
        with self._lock:
            self._conn.execute("BEGIN IMMEDIATE;")
            try:
                self._conn.execute(
                    "UPDATE pdf_cache SET last_accessed_at = ? WHERE sha256 = ?",
                    (now, sha256),
                )
                if safe_token:
                    self._conn.execute(
                        """
                        INSERT OR IGNORE INTO workspace_pdf_refs (
                            workspace_token, sha256, created_at
                        ) VALUES (?, ?, ?)
                        """,
                        (safe_token, sha256, now),
                    )
                self._conn.execute("COMMIT;")
            except Exception:
                self._conn.execute("ROLLBACK;")
                raise

    def delete_workspace_data(self, token: str) -> DeleteWorkspaceResult:
        safe_token = validate_workspace_token(token)
        files_to_delete: list[str] = []

        with self._lock:
            self._conn.execute("BEGIN IMMEDIATE;")
            try:
                sha_rows = self._conn.execute(
                    "SELECT sha256 FROM workspace_pdf_refs WHERE workspace_token = ?",
                    (safe_token,),
                ).fetchall()
                candidate_shas = [row["sha256"] for row in sha_rows]

                self._conn.execute(
                    "DELETE FROM workspace_pdf_refs WHERE workspace_token = ?",
                    (safe_token,),
                )
                snap_cur = self._conn.execute(
                    "DELETE FROM snapshots WHERE workspace_token = ?",
                    (safe_token,),
                )
                ws_cur = self._conn.execute(
                    "DELETE FROM workspaces WHERE token = ?",
                    (safe_token,),
                )

                deleted_pdf_rows = 0
                for sha in candidate_shas:
                    other_ref = self._conn.execute(
                        "SELECT 1 FROM workspace_pdf_refs WHERE sha256 = ? LIMIT 1",
                        (sha,),
                    ).fetchone()
                    if other_ref is None:
                        cache_row = self._conn.execute(
                            "SELECT file_path FROM pdf_cache WHERE sha256 = ?",
                            (sha,),
                        ).fetchone()
                        if cache_row is not None:
                            files_to_delete.append(cache_row["file_path"])
                            self._conn.execute(
                                "DELETE FROM pdf_cache WHERE sha256 = ?",
                                (sha,),
                            )
                            deleted_pdf_rows += 1

                self._conn.execute("COMMIT;")
            except Exception:
                self._conn.execute("ROLLBACK;")
                raise

        deleted_files = 0
        for file_path in files_to_delete:
            path = Path(file_path).resolve()
            if self._pdf_cache_dir is not None and not path.is_relative_to(
                self._pdf_cache_dir
            ):
                continue
            if path.is_file():
                path.unlink(missing_ok=True)
                deleted_files += 1

        return DeleteWorkspaceResult(
            deleted_workspaces=ws_cur.rowcount,
            deleted_snapshots=snap_cur.rowcount,
            deleted_pdf_cache_rows=deleted_pdf_rows,
            deleted_pdf_files=deleted_files,
        )

    def prune_pdf_cache(self, max_bytes: int) -> int:
        if max_bytes <= 0:
            return 0

        files_to_delete: list[str] = []
        with self._lock:
            self._conn.execute("BEGIN IMMEDIATE;")
            try:
                total_row = self._conn.execute(
                    "SELECT COALESCE(SUM(byte_size), 0) AS total FROM pdf_cache"
                ).fetchone()
                total_bytes = int(total_row["total"]) if total_row else 0
                if total_bytes <= max_bytes:
                    self._conn.execute("COMMIT;")
                    return 0

                rows = self._conn.execute(
                    """
                    SELECT sha256, file_path, byte_size
                    FROM pdf_cache
                    ORDER BY last_accessed_at ASC, created_at ASC
                    """
                ).fetchall()
                for row in rows:
                    if total_bytes <= max_bytes:
                        break
                    sha = row["sha256"]
                    files_to_delete.append(row["file_path"])
                    self._conn.execute(
                        "DELETE FROM workspace_pdf_refs WHERE sha256 = ?",
                        (sha,),
                    )
                    self._conn.execute(
                        "DELETE FROM pdf_cache WHERE sha256 = ?",
                        (sha,),
                    )
                    total_bytes -= int(row["byte_size"])

                self._conn.execute("COMMIT;")
            except Exception:
                self._conn.execute("ROLLBACK;")
                raise

        deleted_files = 0
        for file_path in files_to_delete:
            path = Path(file_path).resolve()
            if self._pdf_cache_dir is not None and not path.is_relative_to(
                self._pdf_cache_dir
            ):
                continue
            if path.is_file():
                path.unlink(missing_ok=True)
                deleted_files += 1
        return deleted_files


def create_repository(settings: Settings) -> WorkspaceRepository:
    url = settings.database_url.strip()
    if url.startswith("sqlite:"):
        repo = SqliteWorkspaceRepository(url, pdf_cache_dir=settings.pdf_cache_dir)
        repo.init_schema()
        return repo
    if url.startswith("postgresql"):
        raise NotImplementedError(
            "PostgreSQL JSONB repository adapter is not yet configured in this build; "
            "use sqlite:////data/resume_builder.db or plug in a WorkspaceRepository implementation."
        )
    raise ValueError(f"Unsupported DATABASE_URL scheme: {url!r}")
