from logging.config import fileConfig

from alembic import context
from alembic.ddl.postgresql import PostgresqlImpl
from sqlalchemy import String, create_engine, pool

from app.core.config import get_settings
from app.db.base import Base
from app.db import models  # noqa: F401 - register all tables
from app.db import patient_models  # noqa: F401
from app.db import spotlight_models  # noqa: F401 - additive, operator-only schema
from app.db import episode_models  # noqa: F401 - additive, staged only
from app.db import followup_models  # noqa: F401 - doctor follow-ups
from app.db import spotlight_consent_models  # noqa: F401 - prepared additive evidence
from app.db import allergy_result_models, spotlight_revision_models  # noqa: F401 - prepared only

config = context.config
if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata
url = get_settings().database_url
if url.startswith("postgresql://"):
    url = url.replace("postgresql://", "postgresql+psycopg://", 1)
if not url.startswith("postgresql+psycopg://"):
    raise ValueError("Alembic requires PostgreSQL")


class RevisionCapacityPostgresqlImpl(PostgresqlImpl):
    # Alembic's dialect implementation hook (available since 1.14). Register
    # before context.configure constructs its version-table metadata, including
    # offline CREATE TABLE output. Keep the inherited PK/name/schema behavior.
    __dialect__ = "postgresql"

    def version_table_impl(self, **kw):
        table = super().version_table_impl(**kw)
        table.c.version_num.type = String(128)
        return table


def widen_existing_version_table() -> None:
    # Runs/emits inside Alembic's transaction BEFORE run_migrations can write
    # revision rows. An absent table is left for Alembic's normal creation hook.
    # Resolve the same search-path table as the default Alembic configuration.
    context.execute("""
        DO $revision_capacity$
        DECLARE
            version_table regclass := to_regclass('alembic_version');
        BEGIN
            IF EXISTS (
                SELECT 1 FROM pg_catalog.pg_attribute
                WHERE attrelid = version_table AND attname = 'version_num'
                  AND NOT attisdropped
                  AND atttypid = 'pg_catalog.varchar'::regtype
                  AND atttypmod > 4 AND atttypmod < 132
            ) THEN
                EXECUTE format('LOCK TABLE %s IN ACCESS EXCLUSIVE MODE', version_table);
                -- Recheck after the lock: another operator may have widened it
                -- while we waited. Never narrow wider or unbounded columns.
                IF EXISTS (
                    SELECT 1 FROM pg_catalog.pg_attribute
                    WHERE attrelid = version_table AND attname = 'version_num'
                      AND NOT attisdropped
                      AND atttypid = 'pg_catalog.varchar'::regtype
                      AND atttypmod > 4 AND atttypmod < 132
                ) THEN
                    EXECUTE format(
                        'ALTER TABLE %s ALTER COLUMN version_num TYPE varchar(128)',
                        version_table
                    );
                END IF;
            END IF;
        END;
        $revision_capacity$;
    """)


def run_migrations_offline() -> None:
    context.configure(url=url, target_metadata=target_metadata, literal_binds=True, dialect_opts={"paramstyle": "named"})
    with context.begin_transaction():
        widen_existing_version_table()
        context.run_migrations()


def migrate_connection(connection) -> None:
    context.configure(connection=connection, target_metadata=target_metadata, compare_type=True)
    with context.begin_transaction():
        widen_existing_version_table()
        context.run_migrations()


def run_migrations_online() -> None:
    # The fresh-install operator checks the pristine catalog and replays the
    # historical migrations in ONE caller-owned PostgreSQL transaction.
    # Normal Alembic/CI invocations retain their existing connection behavior.
    supplied = config.attributes.get("connection")
    if supplied is not None:
        if supplied.dialect.name != "postgresql" or not supplied.in_transaction():
            raise ValueError("Operator connection requires an active PostgreSQL transaction")
        migrate_connection(supplied)
        return
    with create_engine(url, poolclass=pool.NullPool, hide_parameters=True).connect() as connection:
        migrate_connection(connection)


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()