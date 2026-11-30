"""Closed inventory of existing HTTP operations. No implicit CRUD authorization."""
from dataclasses import dataclass
from starlette.routing import compile_path


@dataclass(frozen=True)
class Rule:
    all_of: tuple[str, ...] = ()
    any_of: tuple[str, ...] = ()
    public: bool = False
    self_service: bool = False
    fms_report: bool = False


RULES: dict[tuple[str, str], Rule] = {}


def route(method, path, *all_of, any_of=(), public=False, self_service=False, fms_report=False):
    key = method, path
    if key in RULES:
        raise RuntimeError('Política duplicada: ' + repr(key))
    RULES[key] = Rule(all_of, tuple(any_of), public, self_service, fms_report)


route('GET', '/health', public=True)
route('HEAD', '/health', public=True)
route('POST', '/api/auth/login', public=True)
for method, action in [('GET', 'me'), ('POST', 'activity'), ('POST', 'logout'), ('POST', 'password')]:
    route(method, '/api/auth/' + action, self_service=True)
route('GET', '/api/system/version', self_service=True)
for path in ('/docs', '/docs/oauth2-redirect', '/redoc', '/openapi.json'):
    route('GET', path, any_of=('roles.manage', 'accounts.manage'))

for resource, module in [('tickets', 'tickets'), ('internal-tickets', 'internal_tickets')]:
    base = '/api/' + resource
    report = 'reports.' + module
    route('GET', base, any_of=(module + '.view', report + '.view'))
    route('POST', base, module + '.create')
    route('GET', base + '/{id}', any_of=(module + '.view', *(['tickets.view', 'changes.view'] if module == 'internal_tickets' else [])))
    route('PATCH', base + '/{id}', any_of=(module + '.edit', module + '.close', *(['tickets.link'] if module == 'tickets' else [])))
    route('POST', base + '/{id}/close', module + '.close')
    route('GET', base + '/export/{format}', any_of=(module + '.export', report + '.export'))
    route('GET', base + '/{id}/updates', module + '.view')
    route('POST', base + '/{id}/updates', module + '.followup')
    route('GET', base + '/{id}/escalations', module + '.view')
    route('POST', base + '/{id}/escalations', module + '.escalate')
    route('PATCH', base + '/{id}/escalations/{escalation_id}', module + '.escalate')
    route('POST', base + '/{id}/escalations/{escalation_id}/finish', module + '.escalate')
    route('GET', base + '/{id}/escalations/{escalation_id}/audit', module + '.view')
    route('GET', base + '/{id}/recommendations', module + '.view')
    route('GET', base + '/{id}/ack', module + '.view')
    route('POST', base + '/{id}/ack', module + '.escalate')
    route('POST', base + '/{id}/ack/revoke', module + '.escalate')
    route('GET', base + '/{id}/acks', module + '.view')
    route('GET', base + '/{id}/reports/internal/pdf', module + '.export')
# Linking uses the existing list operation with a compact contextual response.
RULES[('GET', '/api/internal-tickets')] = Rule(any_of=('internal_tickets.view', 'reports.internal_tickets.view', 'tickets.link', 'changes.link'))
route('GET', '/api/tickets/{id}/reports/customer/pdf', 'tickets.export')
route('GET', '/api/tickets/stats', 'tickets.view')
route('GET', '/api/tickets/open-overview', 'tickets.view')
route('GET', '/api/internal-tickets/{id}/related', 'internal_tickets.view')
route('GET', '/api/escalations/summary', 'reports.escalations.view')
route('GET', '/api/escalations/tickets', 'reports.escalations.view')
route('GET', '/api/my-tickets', any_of=('tickets.view', 'internal_tickets.view'))
route('GET', '/api/my-tickets/summary', any_of=('tickets.view', 'internal_tickets.view'))
route('GET', '/api/my-tickets/assigned', any_of=('tickets.view', 'internal_tickets.view'))
route('GET', '/api/my-tickets/participated', any_of=('tickets.view', 'internal_tickets.view'))
route('GET', '/api/my-tickets/escalations', any_of=('tickets.view', 'internal_tickets.view'))
route('GET', '/api/my-tickets/to-verify', any_of=('tickets.view', 'internal_tickets.view'))

for resource in ('customers', 'circuits'):
    route('GET', '/api/' + resource, any_of=(resource + '.view', resource + '.lookup'))
    route('GET', '/api/' + resource + '/{id}', any_of=(resource + '.view', resource + '.lookup'))
    route('POST', '/api/' + resource, any_of=(resource + '.create', 'context.' + resource + '.create'))
    route('PATCH', '/api/' + resource + '/{id}', resource + '.edit')
    route('DELETE', '/api/' + resource + '/{id}', resource + '.delete')
route('GET', '/api/circuits/{id}/operational-detail', any_of=('circuits.view', 'capacity_changes.execute'))
route('GET', '/api/circuits/{id}/cpe-configuration', 'cpe.view')
route('PATCH', '/api/circuits/{id}/cpe-configuration', 'cpe.edit')

for resource, module in [('distribution-devices', 'distribution_devices'), ('distribution-ports', 'distribution_ports')]:
    base = '/api/' + resource
    route('GET', base, any_of=(module + '.view', module + '.lookup'))
    route('GET', base + '/{id}', any_of=(module + '.view', module + '.lookup'))
    route('POST', base, module + '.create')
    route('PATCH', base + '/{id}', module + '.edit')
    route('POST', base + '/{id}/move', module + '.move')
    route('PATCH', base + '/{id}/status', module + '.set_active')
    route('DELETE', base + '/{id}', module + '.delete')
for action, method in [('view', 'GET'), ('create', 'POST')]:
    route(method, '/api/port-nomenclatures', any_of=('catalogs.port_nomenclatures.view', 'catalogs.port_nomenclatures.lookup') if action == 'view' else ('catalogs.port_nomenclatures.create',))
route('GET', '/api/port-nomenclatures/{id}', any_of=('catalogs.port_nomenclatures.view', 'catalogs.port_nomenclatures.lookup'))
route('PATCH', '/api/port-nomenclatures/{id}', 'catalogs.port_nomenclatures.edit')
route('DELETE', '/api/port-nomenclatures/{id}', 'catalogs.port_nomenclatures.delete')
route('POST', '/api/distribution-ports/preview', 'distribution_ports.create')
route('POST', '/api/distribution-ports/batch', 'distribution_ports.create')
route('GET', '/api/distribution-devices/{id}/circuits', 'distribution_devices.view', 'circuits.view')

CATALOG_PATHS = ('sectors', 'departments', 'incident-types', 'nodes', 'responsibles', 'positions',
                 'escalation-reasons', 'service-types', 'deactivation-reasons', 'cpe-models',
                 'internal-incident-types', 'providers', 'change-completion-types', 'change-types', 'admin-request-types')
for resource in CATALOG_PATHS:
    module = 'catalogs.' + resource.replace('-', '_')
    route('GET', '/api/' + resource, any_of=(module + '.view', module + '.lookup'))
    if resource != 'deactivation-reasons':
        route('GET', '/api/' + resource + '/{id}', any_of=(module + '.view', module + '.lookup'))
    route('POST', '/api/' + resource, any_of=(module + '.create', 'context.nodes.create') if resource == 'nodes' else (module + '.create',))
    route('PATCH', '/api/' + resource + '/{id}', module + '.edit')

for resource, consumer in [('ticket-number', 'tickets'), ('internal-ticket-number', 'internal_tickets'),
                           ('activation-number', 'activations'), ('change-number', 'changes'), ('admin-request-number', 'admin_requests')]:
    module = 'settings.' + resource.replace('-', '_')
    route('GET', '/api/settings/' + resource, module + '.view')
    route('PATCH', '/api/settings/' + resource, module + '.edit')

route('GET', '/api/tickets/{id}/technical-visits', 'technical_visits.view')
route('POST', '/api/tickets/{id}/technical-visits', 'technical_visits.create')
route('GET', '/api/circuits/{id}/technical-visits', 'technical_visits.view', 'circuits.view')
route('GET', '/api/technical-visits', 'technical_visits.view')
route('GET', '/api/technical-visits/export/pdf', 'technical_visits.export')
route('GET', '/api/technical-visits/{id}', 'technical_visits.view')
route('PATCH', '/api/technical-visits/{id}', 'technical_visits.edit')
route('GET', '/api/technical-visits/{id}/pdf', 'technical_visits.export')
route('GET', '/api/settings/technical-visit-number', 'settings.technical_visit_number.view')
route('PATCH', '/api/settings/technical-visit-number', 'settings.technical_visit_number.edit')
route('GET', '/api/settings/branding', 'settings.branding.view')
route('GET', '/api/settings/branding/logo', 'settings.branding.view')
route('PATCH', '/api/settings/branding', 'settings.branding.edit')
route('PUT', '/api/settings/branding/logo', 'settings.branding.edit')
route('DELETE', '/api/settings/branding/logo', 'settings.branding.edit')

for resource, module in [('activations', 'activations'), ('capacity-changes', 'capacity_changes'), ('circuit-lifecycle', 'lifecycle')]:
    route('GET', '/api/' + resource, any_of=(module + '.view', 'reports.' + module + '.view', *(['mail.templates.preview'] if module == 'activations' else [])))
    route('POST', '/api/' + resource, any_of=('lifecycle.deactivate', 'lifecycle.reactivate') if module == 'lifecycle' else (module + ('.create' if module == 'activations' else '.execute'),))
    route('GET', '/api/' + resource + '/export/{format}', any_of=(module + '.export', 'reports.' + module + '.export'))
route('GET', '/api/activations/{id}', 'activations.view')
route('GET', '/api/activations/{id}/reports/pdf', 'activations.export')
route('GET', '/api/activations/{id}/reports/customer/pdf', 'activations.export')
route('GET', '/api/activations/{id}/interventions', 'activations.view')
route('POST', '/api/activations/{id}/interventions', 'activations.followup')
route('GET', '/api/activations/{id}/notification', 'activations.view')
route('POST', '/api/activations/{id}/notification', 'activations.notify')
for suffix in ('summary', 'details', 'export/pdf'):
    route('GET', '/api/fms/reports/{kind}/' + suffix, fms_report=True)

route('GET', '/api/changes', any_of=('changes.view', 'reports.changes.view'))
route('POST', '/api/changes', 'changes.create')
route('GET', '/api/changes/{id}', 'changes.view')
route('PATCH', '/api/changes/{id}', any_of=('changes.edit', 'changes.execute', 'changes.link'))
route('GET', '/api/changes/{id}/updates', 'changes.view')
route('POST', '/api/changes/{id}/updates', 'changes.followup')
route('GET', '/api/changes/{id}/audit', 'changes.view')
route('GET', '/api/changes/export/{format}', any_of=('changes.export', 'reports.changes.export'))
route('GET', '/api/changes/{id}/reports/pdf', 'changes.export')
route('GET', '/api/change-reports/summary', 'reports.changes.view')
route('GET', '/api/change-reports/export/{format}', 'reports.changes.export')
for prefix, module in [('/api/reports', 'tickets'), ('/api/reports/internal-tickets', 'internal_tickets')]:
    route('GET', prefix + '/summary', 'reports.' + module + '.view')
    route('GET', prefix + '/export/{format}', 'reports.' + module + '.export')

base = '/api/mail-notifications'
for resource, module in [('smtp', 'transport'), ('oauth', 'oauth')]:
    route('GET', base + '/' + resource, 'mail.' + module + '.view')
    route('PATCH', base + '/' + resource, 'mail.' + module + '.edit')
route('POST', base + '/smtp/test', 'mail.transport.test')
route('POST', base + '/oauth/authorize', 'mail.oauth.authorize')
route('GET', base + '/oauth/callback', 'mail.oauth.authorize')
route('POST', base + '/oauth/disconnect', 'mail.oauth.authorize')
route('GET', base + '/events', any_of=('mail.events.view', 'mail.templates.view'))
route('GET', base + '/events/{event_key}', any_of=('mail.events.view', 'mail.templates.view'))
route('PATCH', base + '/events/{event_key}', 'mail.events.edit')
route('GET', base + '/events/{event_key}/fields', 'mail.templates.view')
route('GET', base + '/events/{event_key}/template', 'mail.templates.view')
route('PATCH', base + '/events/{event_key}/template', 'mail.templates.edit')
route('POST', base + '/events/{event_key}/preview', 'mail.templates.preview')
for resource in ('processor', 'requests'):
    route('GET', base + '/' + resource, 'mail.processor.view')
for action in ('pause', 'resume'):
    route('POST', base + '/processor/' + action, 'mail.processor.control')

# Phase 2 role contracts, without account/profile/audit administration screens.
route('GET', '/api/security/permissions', 'roles.manage')
route('GET', '/api/security/roles', any_of=('roles.manage', 'accounts.manage'))
route('GET', '/api/security/roles/{id}', any_of=('roles.manage', 'accounts.manage'))
route('POST', '/api/security/roles', 'roles.manage')
route('PATCH', '/api/security/roles/{id}', 'roles.manage')
route('DELETE', '/api/security/roles/{id}', 'roles.manage')
route('POST', '/api/security/roles/{id}/duplicate', 'roles.manage')

# Phase 3 self-service and scoped administration. Definitions stay independent.
for path in ('/api/auth/profile', '/api/auth/sessions'):
    route('GET', path, self_service=True)
route('PATCH', '/api/auth/profile/preferences', self_service=True)
route('POST', '/api/auth/sessions/close-others', self_service=True)
route('POST', '/api/auth/sessions/{session_id}/revoke', self_service=True)
route('GET', '/api/responsibles/access', 'accounts.manage')
for method in ('GET', 'POST', 'PATCH'):
    route(method, '/api/responsibles/{id}/access', 'accounts.manage')
route('POST', '/api/responsibles/{id}/access/password', 'accounts.manage')
route('GET', '/api/security/sessions', 'sessions.manage')
route('POST', '/api/security/sessions/{session_id}/revoke', 'sessions.manage')
route('GET', '/api/security/audit', 'audit.view')
route('GET', '/api/security/audit/retention', 'security.configure')
route('PATCH', '/api/security/audit/retention', 'security.configure')

for suffix in ('', '/{id}', '/{id}/preview'):
    route('GET', '/api/distribution-device-templates' + suffix,
          any_of=('catalogs.distribution_device_templates.view', 'catalogs.distribution_device_templates.lookup'))
route('POST', '/api/distribution-device-templates/preview', any_of=('catalogs.distribution_device_templates.create', 'catalogs.distribution_device_templates.edit'))
route('POST', '/api/distribution-device-templates', 'catalogs.distribution_device_templates.create')
route('PATCH', '/api/distribution-device-templates/{id}', 'catalogs.distribution_device_templates.edit')


# Installation orders are independent of activation and outbound mail policies.
for method, suffix, permission in [('GET', '', 'view'), ('POST', '', 'create'), ('GET', '/{id}', 'view'), ('PATCH', '/{id}', 'edit')]:
    route(method, '/api/installation-orders' + suffix, 'installation_orders.' + permission)
for method in ('POST', 'PUT', 'DELETE'):
    route(method, '/api/installation-orders/{id}/circuit', 'installation_orders.link')
route('POST', '/api/installation-orders/{id}/documents', any_of=('installation_orders.create', 'installation_orders.edit'))
for suffix in ('', '/content'):
    route('GET', '/api/installation-documents/{id}' + suffix, any_of=('installation_orders.view', 'installation_requests.review'))
for suffix in ('', '/summary', '/{id}'):
    route('GET', '/api/installation-requests' + suffix, 'installation_requests.review')
for method, suffix, permission in [('POST', 'review', 'review'), ('PUT', 'draft', 'review'), ('POST', 'process', 'process'), ('POST', 'discard', 'discard')]:
    route(method, '/api/installation-requests/{id}/' + suffix, *dict.fromkeys(('installation_requests.review', 'installation_requests.' + permission)))
route('GET', '/api/incoming-mail/status', 'incoming_mail.manage')
route('POST', '/api/incoming-mail/poll', 'incoming_mail.manage')
for method in ('GET', 'PATCH'):
    route(method, '/api/incoming-mail/filters', 'incoming_mail.manage')

# Administrative requests: candidate search needs the view grant of the module it reads.
for method, suffix, permission in [('GET', '', 'view'), ('POST', '', 'create'), ('GET', '/{id}', 'view'), ('PATCH', '/{id}', 'edit')]:
    route(method, '/api/admin-requests' + suffix, 'admin_requests.' + permission)
route('POST', '/api/admin-requests/{id}/status', 'admin_requests.edit')
route('POST', '/api/admin-requests/{id}/links', 'admin_requests.link')
route('DELETE', '/api/admin-requests/{id}/links/{link_id}', 'admin_requests.link')
for path, module in (('tickets', 'tickets'), ('internal-tickets', 'internal_tickets'), ('changes', 'changes')):
    route('GET', '/api/admin-requests/{id}/candidates/' + path, 'admin_requests.link', module + '.view')


_MATCHERS = sorted(((method, path, compile_path(path)[0], rule) for (method, path), rule in RULES.items()),
                   key=lambda entry: (entry[1].count('{'), -len(entry[1])))


def resolve(method, path):
    for expected_method, template, regex, rule in _MATCHERS:
        match = regex.fullmatch(path)
        if expected_method == method and match:
            return template, rule, match.groupdict()
    return None


def allowed(rule, permissions, params, template):
    if rule.public or rule.self_service:
        return True
    if rule.fms_report:
        module = {'activations': 'activations', 'capacity-changes': 'capacity_changes', 'circuit-lifecycle': 'lifecycle'}.get(params.get('kind'))
        # Invalid kinds are left to normal request validation, only for a role with a report grant.
        if module is None:
            return any(code.startswith('reports.') for code in permissions)
        return f'reports.{module}.{"export" if template.endswith("export/pdf") else "view"}' in permissions
    return all(code in permissions for code in rule.all_of) and (not rule.any_of or any(code in permissions for code in rule.any_of))


def validate_coverage(app):
    from ticketyn.security.permissions import PERMISSIONS
    missing = [(method.upper(), path) for path, methods in app.openapi()['paths'].items() for method in methods
               if method.upper() in {'GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'HEAD', 'OPTIONS'} and (method.upper(), path) not in RULES]
    if missing:
        raise RuntimeError('Endpoints sin política explícita: ' + repr(missing))
    for rule in RULES.values():
        unknown = (set(rule.all_of) | set(rule.any_of)) - PERMISSIONS.keys()
        if unknown:
            raise RuntimeError('Permisos desconocidos: ' + repr(unknown))
