"""General technical visits report (not the individual act): same branded layout as the Tickets list PDF."""
from datetime import datetime, timezone
from tempfile import SpooledTemporaryFile

from fastapi import HTTPException
from fastapi.responses import StreamingResponse
from reportlab.lib.pagesizes import A4, landscape
from sqlalchemy import func
from starlette.background import BackgroundTask

from ticketyn.api.documents import (
    BLUE,
    build_branded_pdf,
    fonts,
    modern_table,
    modular_metric_strip,
    report_identification,
)
from ticketyn.api.technical_visit_pdf import ZONE
from ticketyn.api.technical_visits import ordered, visit_statement
from ticketyn.api.ticket_pdf_limits import MAX_TICKETS
from ticketyn.models import Circuit, Customer, Department, Responsible, TechnicalVisit

TITLE = 'Reporte de visitas técnicas'
day = lambda value: value.strftime('%d/%m/%Y')


def period_text(filters):
    if filters.from_date and filters.to_date:
        return f'{day(filters.from_date)} — {day(filters.to_date)}'
    if filters.from_date:
        return f'Desde {day(filters.from_date)}'
    return f'Hasta {day(filters.to_date)}' if filters.to_date else 'Sin restricción de fechas'


def filter_tokens(session, filters):
    values = []
    for label, model, id, text in (('Cliente', Customer, filters.customer_id, lambda i: f'{i.customer_code} — {i.name}'),
                                   ('Circuito', Circuit, filters.circuit_id, lambda i: f'{i.circuit_code} — {i.description}'),
                                   ('Departamento', Department, filters.department_id, lambda i: i.name),
                                   ('Responsable técnico', Responsible, filters.responsible_id, lambda i: i.name)):
        if id is not None:
            item = session.get(model, id)
            values.append(f'{label}: {text(item) if item else "No disponible"}')
    if filters.ticket:
        values.append(f'Ticket: {filters.ticket}')
    if filters.reference:
        values.append(f'Número de visita: {filters.reference}')
    return values or ['Todas las visitas']


def render(session, filters, output):
    fonts()
    total, customers = session.execute(visit_statement(filters, func.count(), func.count(func.distinct(Circuit.customer_id)))).one()
    if total > MAX_TICKETS:
        raise HTTPException(413, f'El PDF supera {MAX_TICKETS} visitas. Reduce el período o aplica filtros.')
    width = landscape(A4)[0] - 60
    rows = [[v.reference, day(v.visit_date), v.snapshot['customer_name'], v.snapshot['circuit_code'], v.snapshot['ticket_reference'], v.snapshot['responsible_name']]
            for v in session.scalars(ordered(visit_statement(filters)))]
    story = [report_identification(TITLE, period=period_text(filters), filters=' · '.join(filter_tokens(session, filters)), total=total, accent=BLUE,
                                   category='Operación · Visitas técnicas', width=width),
             modular_metric_strip([('TOTAL DE VISITAS', total, BLUE), ('CLIENTES DISTINTOS', customers, BLUE)], width, accent=BLUE),
             modern_table(['Número', 'Fecha', 'Cliente', 'Circuito', 'Ticket', 'Responsable técnico'], rows,
                          [width * f for f in (.14, .09, .27, .15, .15, .20)], reference=True, light=True, accent=BLUE)]
    build_branded_pdf(session, output, TITLE, str(ZONE), story, issued_at=datetime.now(timezone.utc).astimezone(ZONE).strftime('%d/%m/%Y %H:%M'),
                      subtitle='VISITAS TÉCNICAS', modular=True, landscape_mode=True, reference='Listado general', accent=BLUE)


def report_response(session, filters):
    from ticketyn.api.reports import read_snapshot
    read_snapshot(session)  # one consistent snapshot for the count and the rows
    output = SpooledTemporaryFile(max_size=2 * 1024 * 1024)
    try:
        render(session, filters, output)
        output.seek(0)
    except Exception:
        output.close()
        raise

    def chunks():
        try:
            while chunk := output.read(65536):
                yield chunk
        finally:
            output.close()
    return StreamingResponse(chunks(), media_type='application/pdf', background=BackgroundTask(output.close),
                             headers={'Content-Disposition': 'attachment; filename="ticketyn-visitas-tecnicas.pdf"', 'Cache-Control': 'no-store'})
