"""Execution responsible for administrative requests and the ASSIGNED status."""
from alembic import op
import sqlalchemy as sa

revision = '0050_admin_request_executor'
down_revision = '0049_technical_visits'
branch_labels = None
depends_on = None


def status_check(*values):
    op.drop_constraint('ck_admin_requests_status_valid', 'admin_requests')
    op.create_check_constraint('status_valid', 'admin_requests', 'status IN (%s)' % ','.join(f"'{v}'" for v in values))


def upgrade():
    # Existing requests keep their status and stay without an executor.
    op.add_column('admin_requests', sa.Column('executor_id', sa.Integer()))
    op.create_foreign_key('fk_admin_requests_executor_id_responsibles', 'admin_requests', 'responsibles', ['executor_id'], ['id'])
    op.create_index('ix_admin_requests_executor_id', 'admin_requests', ['executor_id'])
    status_check('REGISTERED', 'ASSIGNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')


def downgrade():
    op.execute("UPDATE admin_requests SET status = 'REGISTERED' WHERE status = 'ASSIGNED'")
    status_check('REGISTERED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')
    op.drop_index('ix_admin_requests_executor_id', 'admin_requests')
    op.drop_constraint('fk_admin_requests_executor_id_responsibles', 'admin_requests', type_='foreignkey')
    op.drop_column('admin_requests', 'executor_id')
