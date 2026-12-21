"""Bloqueos con nombre de PostgreSQL. Ponen en fila las operaciones que
calculan un correlativo (número de expediente, recibo) y evitan números
repetidos. Se liberan solos al terminar la transacción."""
from django.db import connection


def bloquear(nombre):
    with connection.cursor() as cursor:
        cursor.execute('SELECT pg_advisory_xact_lock(hashtext(%s))', [nombre])
