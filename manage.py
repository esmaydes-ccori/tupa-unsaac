#!/usr/bin/env python3
"""Utilidad de Django para tareas administrativas."""
import os
import sys


def main():
    os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'tupa.settings')
    if len(sys.argv) > 1 and sys.argv[1] == 'test':
        os.environ['DJANGO_PRUEBAS'] = '1'
    from django.core.management import execute_from_command_line
    execute_from_command_line(sys.argv)


if __name__ == '__main__':
    main()
