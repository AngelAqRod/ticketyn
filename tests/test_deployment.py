"""Exercise the real Alembic CLI against a new database in the test cluster."""
import os
from pathlib import Path
import subprocess
import sys
from uuid import uuid4

from sqlalchemy import create_engine, inspect, text

from ticketyn.db.base import Base
from ticketyn.security.permissions import PERMISSIONS
from alembic.config import Config
from alembic.script import ScriptDirectory


def test_alembic_cli_from_empty_database(postgres_engine, tmp_path):
    # This engine belongs exclusively to the disposable cluster in conftest.
    # Never read .env or a caller's DATABASE_URL to select the target.
    assert not postgres_engine.url.host
    assert Path(postgres_engine.url.query['host']).is_absolute()
    assert Path(postgres_engine.url.query['host']).name == 'socket'
    database = f'ticketyn_cli_{uuid4().hex}'
    database_url = postgres_engine.url.set(database=database)
    root = Path(__file__).resolve().parents[1]
    head = ScriptDirectory.from_config(Config(str(root/'alembic.ini'))).get_current_head()
    environment = {
        **os.environ,
        'DATABASE_URL': database_url.render_as_string(hide_password=False),
        'PYTHONDONTWRITEBYTECODE': '1',
    }
    environment.pop('PYTHONPATH', None)
    engine = None
    with postgres_engine.connect().execution_options(isolation_level='AUTOCOMMIT') as admin:
        admin.execute(text(f'CREATE DATABASE "{database}"'))
        try:
            engine = create_engine(database_url)
            assert inspect(engine).get_table_names() == []
            def alembic(*args):
                # Outside the checkout: no implicit .env or source import shortcut.
                result = subprocess.run(
                    [sys.executable, '-m', 'alembic', '-c', str(root / 'alembic.ini'), *args],
                    cwd=tmp_path, env=environment, capture_output=True, text=True,
                    timeout=60,
                )
                assert result.returncode == 0, result.stderr
                return result.stdout
            alembic('upgrade', 'head')
            assert f'{head} (head)' in alembic('current')
            alembic('downgrade', '0030_security_foundation')
            with engine.connect() as connection:
                assert connection.scalar(text('SELECT count(*) FROM security_permissions')) == len(PERMISSIONS)
            alembic('upgrade', 'head')
            inspector = inspect(engine)
            assert set(inspector.get_table_names()) == set(Base.metadata.tables) | {'alembic_version'}
            probe = next(item for item in inspector.get_columns('tickets') if item['name'] == '_ticketyn_e2e_update_probe')
            assert probe['nullable'] and probe['default'] is None
            assert '_ticketyn_e2e_update_probe' not in Base.metadata.tables['tickets'].c
            probe6 = next(item for item in inspector.get_columns('tickets') if item['name'] == '_ticketyn_e2e_postmigration_probe')
            assert probe6['nullable'] and probe6['default'] is None
            assert '_ticketyn_e2e_postmigration_probe' not in Base.metadata.tables['tickets'].c
            probe7 = next(item for item in inspector.get_columns('tickets') if item['name'] == '_ticketyn_e2e_recovery_probe')
            assert probe7['nullable'] and probe7['default'] is None
            assert '_ticketyn_e2e_recovery_probe' not in Base.metadata.tables['tickets'].c
            for table, column, target in [('circuits', 'node_id', 'nodes'), ('tickets', 'responsible_id', 'responsibles')]:
                assert next(item for item in inspector.get_columns(table) if item['name'] == column)['nullable']
                assert any(item['constrained_columns'] == [column] and item['referred_table'] == target for item in inspector.get_foreign_keys(table))
            with engine.connect() as connection:
                assert connection.scalar(text('SELECT version_num FROM alembic_version')) == head
                for table in Base.metadata.tables:
                    assert connection.scalar(text(f'SELECT count(*) FROM "{table}"')) == {'change_types': 8, 'deactivation_reasons': 5, 'change_completion_types': 5, 'activation_number_config': 1, 'mail_transport_config': 1, 'mail_event_config': 1, 'mail_processor_control': 1, 'branding_config': 1, 'security_roles': 4, 'security_config': 1, 'security_permissions': len(PERMISSIONS)}.get(table, 0)
        finally:
            if engine is not None:
                engine.dispose()
            admin.execute(text(f'DROP DATABASE "{database}"'))
