"""Verify PostgreSQL connectivity and create the application database if missing."""
import psycopg
from psycopg import sql

from app.core.config import settings


def main() -> None:
    kw = dict(host=settings.postgres_host, port=settings.postgres_port,
              user=settings.postgres_user, password=settings.postgres_password)
    with psycopg.connect(dbname="postgres", autocommit=True, **kw) as conn:
        print("Server:", conn.execute("select version()").fetchone()[0][:40])
        exists = conn.execute("select 1 from pg_database where datname=%s", (settings.postgres_db,)).fetchone()
        if not exists:
            conn.execute(sql.SQL("create database {}").format(sql.Identifier(settings.postgres_db)))
            print("Created database", settings.postgres_db)
        else:
            print("Database exists:", settings.postgres_db)
    with psycopg.connect(dbname=settings.postgres_db, **kw) as conn:
        print("App DB connection OK:", conn.execute("select 1").fetchone()[0] == 1)


if __name__ == "__main__":
    main()

