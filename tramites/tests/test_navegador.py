"""Recorridos completos en un Chrome real (pruebas de INTEGRACIÓN E2E).

Necesitan Playwright (pip install playwright) y Google Chrome o Chromium. Si
falta alguno, se omiten. Para indicar otro navegador: CHROME_PATH=/ruta/al/chrome.
"""
import importlib
import os
import shutil
import unittest
from pathlib import Path
from types import SimpleNamespace

from django.apps import apps
from django.core.management import call_command
from django.db import connection
from django.test import LiveServerTestCase, override_settings

from tramites.models import Perfil

from .ayuda import CLAVE, crear_cuentas

os.environ.setdefault('DJANGO_ALLOW_ASYNC_UNSAFE', 'true')  # Playwright síncrono comparte el hilo con el ORM

try:
    from playwright.sync_api import expect, sync_playwright
except ImportError:  # pragma: no cover
    sync_playwright = None

CHROME = os.environ.get('CHROME_PATH') or next(
    (r for r in ('/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
                 r'C:\Program Files\Google\Chrome\Application\chrome.exe',
                 '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome') if Path(r).exists()),
    shutil.which('google-chrome') or shutil.which('chromium'))
ARCHIVO = Path(__file__).parent / 'documento-prueba.pdf'


@unittest.skipUnless(sync_playwright and CHROME, 'Requiere Playwright y Google Chrome o Chromium.')
class Navegador(LiveServerTestCase):

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.playwright = sync_playwright().start()
        cls.navegador = cls.playwright.chromium.launch(executable_path=CHROME, args=['--no-sandbox', '--no-proxy-server'])

    @classmethod
    def tearDownClass(cls):
        cls.navegador.close()
        cls.playwright.stop()
        super().tearDownClass()

    def setUp(self):
        # Las pruebas con servidor vacían la base al terminar: se vuelven a cargar los datos de referencia.
        referencia = importlib.import_module('tramites.migrations.0002_datos_referencia')
        if not Perfil.objects.exists():
            referencia.cargar(apps, SimpleNamespace(connection=connection))
        call_command('cargar_catalogo', verbosity=0, stdout=open(os.devnull, 'w'))
        crear_cuentas()
        self.pagina = self.navegador.new_page()
        self.errores = []
        self.pagina.on('pageerror', lambda e: self.errores.append(str(e)))
        self.pagina.on('dialog', self.aceptar)
        self.mensajes = []
        self.pagina.goto(self.live_server_url)
        self.pagina.wait_for_selector('#home-categories .categoria-inicio')

    def tearDown(self):
        self.pagina.close()
        self.assertEqual(self.errores, [])

    def aceptar(self, dialogo):
        self.mensajes.append(dialogo.message)
        dialogo.accept()

    # ------------------------------------------------------------ pasos

    def registrar(self, dni, nombre_archivo=None):
        p = self.pagina
        p.click('[data-tab="student-submit"]')
        p.select_option('#submit-tramite-select', 'SE510018CA')
        p.wait_for_selector('#form-requisite-checklist input[type="checkbox"]')
        for casilla in p.query_selector_all('#form-requisite-checklist input[type="checkbox"]'):
            casilla.check()
        p.fill('#student-dni', dni)
        p.fill('#student-names', 'Luz Marina')
        p.fill('#student-apellido-paterno', 'Ccahuana')
        p.fill('#student-apellido-materno', 'Huillca')
        p.fill('#student-email', 'luz.test@example.com')
        p.fill('#student-phone', '987654321')
        p.fill('#payment-voucher', f'E{dni[-6:]}')
        archivo = {'name': nombre_archivo or 'requisitos.pdf', 'mimeType': 'application/pdf', 'buffer': ARCHIVO.read_bytes()}
        p.set_input_files('#form-file-input', files=[archivo])
        p.click('#submit-tramite-form button[type="submit"]')
        p.wait_for_selector('#tracking-result-box[style*="display: block"]')
        aviso = next(m for m in self.mensajes if 'Código de Trámite' in m)
        return aviso.split('Código de Trámite:')[1].split()[0]

    def entrar(self, usuario):
        p = self.pagina
        p.click('#btn-admin-view')
        p.fill('#admin-login-user', usuario)
        p.fill('#admin-login-password', CLAVE)
        p.click('#admin-login-form button[type="submit"]')
        p.wait_for_selector('#admin-dashboard.active')

    def abrir_en_bandeja(self, codigo):
        p = self.pagina
        p.click('[data-tab="admin-requests"]')
        p.fill('#admin-table-search', codigo)
        p.wait_for_function('() => document.querySelectorAll("#admin-table-body .btn-action-icon").length === 1')
        p.click('#admin-table-body .btn-action-icon')

    # ------------------------------------------------------------ casos

    def test_buscar_en_el_catalogo(self):
        p = self.pagina
        p.click('[data-tab="student-catalog"]')
        expect(p.locator('#catalog-count')).to_have_text('115 trámites encontrados.')
        expect(p.locator('.catalog-card')).to_have_count(12)  # 12 por página
        p.click('#catalog-pager button[data-ir="1"]')
        expect(p.locator('#catalog-pager')).to_contain_text('Página 2 de 10')
        p.fill('#catalog-search-box', 'SE510018CA')
        expect(p.locator('.catalog-card')).to_have_count(1)
        p.fill('#catalog-search-box', 'texto-que-no-existe-en-ningun-tramite')
        expect(p.locator('#catalog-cards-container')).to_contain_text('No se encontraron trámites')

    def test_registrar_seguir_observar_y_subsanar(self):
        p = self.pagina
        codigo = self.registrar('78123456')
        expect(p.locator('#tracking-result-box')).to_contain_text('SOLICITADO')

        # La oficina lo revisa y lo observa: el motivo es obligatorio.
        self.entrar('UTD_DEMO')
        self.abrir_en_bandeja(codigo)
        p.select_option('#admin-change-status', 'EN PROCESO')
        p.click('#btn-save-resolution')
        expect(p.locator('#admin-table-body .status-badge')).to_have_text('EN PROCESO')
        p.click('#admin-table-body .btn-action-icon')
        p.select_option('#admin-change-status', 'OBSERVADO')
        p.click('#btn-save-resolution')
        expect(p.locator('#admin-resolution-error')).to_contain_text('motivo')
        p.fill('#admin-observation', 'Falta la firma del solicitante')
        p.click('#btn-save-resolution')
        expect(p.locator('#admin-table-body .status-badge')).to_have_text('OBSERVADO')

        # El solicitante ve la observación y la subsana desde el seguimiento.
        p.goto(self.live_server_url)
        p.click('[data-tab="student-track"]')
        p.fill('#tracking-input-id', codigo)
        p.fill('#tracking-input-dni', '78123456')
        p.click('#student-track button.btn-primary')
        expect(p.locator('#tracking-result-box')).to_contain_text('Falta la firma del solicitante')
        p.set_input_files('#subsanacion-archivos', files=[{'name': 'firmado.pdf', 'mimeType': 'application/pdf',
                                                          'buffer': ARCHIVO.read_bytes()}])
        p.fill('#subsanacion-comentario', 'Adjunto la solicitud firmada')
        p.click('#subsanacion-form button[type="submit"]')
        p.wait_for_function('() => document.getElementById("tracking-result-box").textContent.includes("Observación subsanada")')
        self.assertIn('Recibimos tu subsanación. La oficina la revisará.', self.mensajes)

    def test_el_panel_no_ejecuta_codigo_de_un_nombre_de_archivo(self):
        p = self.pagina
        ataque = '<img src=x onerror=window.xss=1>.pdf'
        codigo = self.registrar('78654321', ataque)
        self.entrar('ADMIN')
        self.abrir_en_bandeja(codigo)
        expect(p.locator('#admin-modal-files')).to_contain_text(ataque)
        self.assertIsNone(p.evaluate('() => window.xss'))

    def test_reportes_y_mantenimiento(self):
        p = self.pagina
        self.registrar('78111222')
        self.entrar('ADMIN')
        p.click('[data-tab="admin-reports"]')
        expect(p.locator('#report-result')).to_contain_text('Expedientes')
        with p.expect_download() as descarga:
            p.click('[data-formato="pdf"]')
        self.assertTrue(descarga.value.suggested_filename.startswith('Reporte_TUPA_'))

        p.click('[data-tab="admin-maintenance"]')
        p.wait_for_selector('#maintenance-body [data-accion="editar"]')
        p.click('#maintenance-new')
        p.fill('#m-codigo', 'E2E-001')
        p.fill('#m-monto', '15,50')
        p.fill('#m-denominacion', 'Trámite creado en la prueba')
        p.click('#m-agregar')
        p.fill('.requisite-row:last-child textarea', 'Solicitud simple')
        p.locator('#m-unidades input').first.check()
        p.click('#maintenance-save')
        p.fill('#maintenance-search', 'E2E-001')
        expect(p.locator('#maintenance-body')).to_contain_text('Trámite creado en la prueba')
        p.wait_for_function("() => typeof catalog !== 'undefined' && catalog.some(t => t.codigo === 'E2E-001' && t.monto === 15.5)")

    def test_inicio_filtros_y_ficha(self):
        p = self.pagina
        expect(p.locator('#home-stat-total')).to_have_text('115')
        p.fill('#home-search', 'carné universitario')
        p.click('#home-search-form button[type=submit]')
        expect(p.locator('#student-catalog')).to_be_visible()
        expect(p.locator('.catalog-card').first).to_contain_text('Carné Universitario')

        p.click('#catalog-category-chips .chip[data-categoria="admision"]')
        p.fill('#catalog-search-box', '')
        p.locator('#catalog-search-box').dispatch_event('input')
        expect(p.locator('#catalog-count')).to_have_text('13 trámites encontrados.')
        p.select_option('#catalog-cost-filter', 'gratis')
        gratuitos = p.locator('.catalog-card .monto-badge')
        self.assertTrue(gratuitos.count() > 0)
        for texto in gratuitos.all_inner_texts():
            self.assertEqual(texto, 'Gratuito')
        p.click('.btn-limpiar')
        expect(p.locator('#catalog-count')).to_have_text('115 trámites encontrados.')

        p.locator('.catalog-card').first.click()
        expect(p.locator('#modal-proc-term')).not_to_have_text('—')
        ficha = p.get_attribute('#modal-proc-ficha', 'href')
        respuesta = p.request.get(self.live_server_url + ficha)
        self.assertEqual(respuesta.status, 200)
        self.assertTrue(respuesta.body().startswith(b'%PDF'))

    def test_asistente_happy(self):
        p = self.pagina
        codigo = self.registrar('70112233')
        p.click('#happy-boton')
        p.fill('#happy-texto', '¿Cuánto cuesta el carné universitario?')
        p.press('#happy-texto', 'Enter')
        expect(p.locator('.happy-msg.bot').last).to_contain_text('S/ 12.60')
        p.click('#happy-sugerencias button:has-text("¿Qué requisitos pide?")')
        expect(p.locator('.happy-msg.bot').last).to_contain_text('Requisitos de')
        p.fill('#happy-texto', f'{codigo} 70112233')
        p.press('#happy-texto', 'Enter')
        expect(p.locator('.happy-msg.bot').last).to_contain_text('SOLICITADO')
        avisos = len(self.mensajes)
        p.fill('#happy-texto', '<img src=x onerror=alert(1)>')
        p.press('#happy-texto', 'Enter')
        expect(p.locator('.happy-msg.yo').last).to_have_text('<img src=x onerror=alert(1)>')
        p.wait_for_timeout(300)
        self.assertEqual(len(self.mensajes), avisos)  # el texto se muestra, no se ejecuta

    @override_settings(SOLICITUD_REQUIERE_CUENTA=True)
    def test_crear_cuenta_iniciar_tramite_y_ver_mis_tramites(self):
        p = self.pagina
        p.reload()
        p.wait_for_selector('#home-categories .categoria-inicio')
        p.click('[data-tab="student-submit"]')
        expect(p.locator('#submit-requiere-cuenta')).to_be_visible()
        expect(p.locator('#submit-tramite-form')).to_be_hidden()
        p.click('#submit-requiere-cuenta >> text=Crear cuenta')
        for campo, valor in {'correo': 'luz.ccahuana@unsaac.edu.pe', 'dni': '74382910', 'nombres': 'Luz Marina',
                             'paterno': 'Ccahuana', 'clave': 'clave2026', 'clave2': 'clave2026'}.items():
            p.fill(f'#cuenta-reg-{campo}', valor)
        p.click('#cuenta-form-registro button[type="submit"]')
        expect(p.locator('#cuenta-saludo-nombre')).to_have_text('Hola, Luz')
        p.click('#cuenta-panel >> text=Iniciar trámite')
        expect(p.locator('#student-dni')).to_have_value('74382910')
        expect(p.locator('#student-dni')).not_to_be_editable()
        expect(p.locator('#student-email')).to_have_value('luz.ccahuana@unsaac.edu.pe')
        p.fill('#student-phone', '987654321')  # la cuenta no tenía celular
        p.select_option('#submit-tramite-select', 'SE510018CA')
        for casilla in p.query_selector_all('#form-requisite-checklist input[type="checkbox"]'):
            casilla.check()
        p.set_input_files('#form-file-input', files=[{'name': 'requisitos.pdf', 'mimeType': 'application/pdf',
                                                     'buffer': ARCHIVO.read_bytes()}])
        p.click('#submit-tramite-form button[type="submit"]')
        p.wait_for_selector('#tracking-result-box[style*="display: block"]')
        codigo = next(m for m in self.mensajes if 'Código de Trámite' in m).split('Código de Trámite:')[1].split()[0]
        p.click('[data-tab="student-account"]')
        expect(p.locator('.cuenta-tramite .procedure-code')).to_have_text(codigo)
        # Cerrar sesión y volver a entrar.
        p.click('#cuenta-panel >> text=Cerrar sesión')
        p.fill('#cuenta-login-correo', 'luz.ccahuana@unsaac.edu.pe')
        p.fill('#cuenta-login-clave', 'clave2026')
        p.click('#cuenta-form-ingresar button[type="submit"]')
        expect(p.locator('.cuenta-tramite')).to_have_count(1)

    def test_se_adapta_a_celulares(self):
        contexto = self.navegador.new_context(viewport={'width': 375, 'height': 760}, is_mobile=True, has_touch=True)
        p = contexto.new_page()
        p.on('pageerror', lambda e: self.errores.append(str(e)))
        p.goto(self.live_server_url)
        p.wait_for_selector('#home-categories .categoria-inicio')
        barra = p.locator('.sidebar').bounding_box()
        self.assertGreater(barra['y'], 650)  # la navegación queda abajo
        sin_desborde = '() => document.documentElement.scrollWidth <= window.innerWidth'
        for pestana in ('student-home', 'student-catalog', 'student-submit', 'student-track'):
            p.click(f'.sidebar [data-tab="{pestana}"]')
            expect(p.locator(f'#{pestana}')).to_be_visible()
            self.assertTrue(p.evaluate(sin_desborde), pestana)
        p.click('#happy-boton')
        expect(p.locator('#happy-panel')).to_be_visible()
        contexto.close()

    def test_panel_general_animado(self):
        p = self.pagina
        self.registrar('70998877')
        self.entrar('ADMIN')
        expect(p.locator('#nova-k1')).to_have_text('1')
        expect(p.locator('#nova-medidor .tic')).to_have_count(56)
        expect(p.locator('#nova-barras rect.barra')).not_to_have_count(0)
        expect(p.locator('#nova-calor .celda').first).to_be_visible()
        expect(p.locator('#nova-top')).to_contain_text('Carné Universitario')
        p.click('#nova-refrescar')
        expect(p.locator('#nova-k1')).to_have_text('1')
