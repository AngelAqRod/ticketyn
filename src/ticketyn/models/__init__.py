from ticketyn.models.cpe_model import CpeModel
"""Registro de modelos para SQLAlchemy y Alembic."""

from ticketyn.models.circuit import Circuit
from ticketyn.models.distribution import (
    DistributionDevice,
    DistributionPort,
    DistributionAudit,
)
from ticketyn.models.customer import Customer
from ticketyn.models.sector import Sector
from ticketyn.models.department import Department
from ticketyn.models.incident_type import IncidentType
from ticketyn.models.ticket_number_config import TicketNumberConfig
from ticketyn.models.ticket import Ticket
from ticketyn.models.ticket_update import TicketUpdate

from ticketyn.models.node import Node
from ticketyn.models.responsible import Responsible
from ticketyn.models.position import Position, PositionEscalationDestination
from ticketyn.models.ack import TicketEscalationAck, InternalTicketEscalationAck

from ticketyn.models.escalation import (
    EscalationReason,
    TicketEscalation,
    EscalationAudit,
)

__all__ = ["EscalationAudit", "Position", "PositionEscalationDestination", "EscalationReason", "TicketEscalation", "TicketEscalationAck", "InternalTicketEscalationAck", "Customer", "Circuit", "Sector", "Department", "IncidentType", "TicketNumberConfig", "Ticket", "Node", "Responsible", "TicketUpdate"]

from ticketyn.models.fms import (
    Activation,
    ActivationNumberConfig,
    ActivationIntervention,
    CapacityChange,
    CircuitLifecycleOperation,
    DeactivationReason,
)

__all__ += ["Activation", "ActivationNumberConfig", "ActivationIntervention", "CapacityChange", "CircuitLifecycleOperation", "DeactivationReason"]

from ticketyn.models.service_type import ServiceType
__all__ += ["ServiceType", "CpeModel"]
__all__ += ['DistributionDevice', 'DistributionPort', 'DistributionAudit']

from ticketyn.models.internal_ticket import (
    InternalTicket,
    InternalTicketUpdate,
    InternalEscalation,
    InternalEscalationAudit,
    InternalTicketNumberConfig,
    InternalIncidentType,
    Provider,
)

__all__ += ['InternalTicket', 'InternalTicketUpdate', 'InternalEscalation', 'InternalEscalationAudit', 'InternalTicketNumberConfig', 'InternalIncidentType', 'Provider']
from ticketyn.models.change import (
    ChangeType,
    ChangeCompletionType,
    ChangeNumberConfig,
    MaintenanceChange,
    ChangeSupport,
    ChangeTicket,
    ChangeUpdate,
    ChangeAudit,
)

from ticketyn.models.mail_notifications import MailTransportConfig, MailEventConfig
from ticketyn.models.mail_jobs import MailProcessorControl, MailNotificationRequest

from ticketyn.models.security import (
    SecurityRole,
    SecurityPermission,
    SecurityRolePermission,
    SecurityConfig,
    SecurityAudit,
)

from ticketyn.models.distribution import PortNomenclature

from .distribution import DistributionDeviceTemplate, DistributionDeviceTemplateGroup

from ticketyn.models.installation_orders import (
    InstallationOrder,
    InstallationRequest,
    InstallationRequestDraft,
    InstallationDocument,
    InstallationEvent,
)

from ticketyn.models.admin_request import (
    AdminRequestType,
    AdminRequestNumberConfig,
    AdminRequest,
    AdminRequestLink,
    AdminRequestEvent,
)
from ticketyn.models.branding import BrandingConfig
from ticketyn.models.technical_visit import (
    TechnicalVisitNumberConfig,
    TechnicalVisit,
    TechnicalVisitEvent,
)
