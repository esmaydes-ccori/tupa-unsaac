"""Mantenimiento del administrador: trámites, oficinas, usuarios y auditoría (INTEGRACIÓN)."""
from tramites.models import Auditoria, CatalogoTramite, UnidadOrganizativa

from .ayuda import CLAVE, CON_COSTO, Base

URL = '/api/mantenimiento'


class Tramites(Base):
    def nuevo(self, **extra):
        oficina = UnidadOrganizativa.objects.first().id
        datos = {'codigo': 'pr-001', 'denominacion': 'Trámite de prueba', 'descripcion': '', 'codigoBanco': '', 'activo': True,
                 'requisitos': ['Primero', 'Segundo'], 'unidades': [oficina], 'monto': '15.50', **extra}
        return self.json('post', f'{URL}/tramites', datos)

    def test_crear_editar_cambiar_monto_y_eliminar(self):
        creado = self.nuevo().json()
        self.assertEqual((creado['codigo'], creado['monto'], creado['requisitos']), ('PR-001', 15.5, ['Primero', 'Segundo']))
        catalogo = {t['codigo']: t for t in self.client.get('/api/catalogo').json()['catalog']}
        self.assertEqual(catalogo['PR-001']['monto'], 15.5)

        cambio = self.json('put', f'{URL}/tramites/PR-001', {**creado, 'requisitos': ['Solo uno'], 'activo': False,
                                                             'unidades': [u['id'] for u in creado['unidades']]}).json()
        self.assertEqual((cambio['requisitos'], cambio['activo']), (['Solo uno'], False))
        self.assertNotIn('PR-001', {t['codigo'] for t in self.client.get('/api/catalogo').json()['catalog']})

        self.assertEqual(self.json('post', f'{URL}/tramites/PR-001/montos', {'monto': '15.50'}).status_code, 409)
        monto = self.json('post', f'{URL}/tramites/PR-001/montos', {'monto': '18'}).json()
        self.assertEqual((monto['monto'], len(monto['montos'])), (18.0, 2))
        self.assertIsNotNone(monto['montos'][1]['hasta'])

        self.assertEqual(self.json('delete', f'{URL}/tramites/PR-001').status_code, 204)
        self.assertFalse(CatalogoTramite.objects.filter(codigo='PR-001').exists())
        acciones = list(Auditoria.objects.filter(identificador='PR-001').values_list('accion', flat=True).order_by('id'))
        self.assertEqual(acciones, ['CREAR', 'EDITAR', 'CAMBIAR MONTO', 'ELIMINAR'])

    def test_validaciones(self):
        self.assertEqual(self.nuevo(codigo='x').status_code, 400)
        self.assertEqual(self.nuevo(unidades=[999999]).status_code, 400)
        self.assertEqual(self.nuevo(activo='si').status_code, 400)
        self.assertEqual(self.nuevo(monto='-3').status_code, 400)
        self.assertEqual(self.nuevo(codigo=CON_COSTO).status_code, 409)

    def test_no_elimina_un_tramite_con_expedientes(self):
        self.registrado()
        res = self.json('delete', f'{URL}/tramites/{CON_COSTO}')
        self.assertEqual(res.status_code, 409)
        self.assertIn('ocultarlo', res.json()['error'])


class Oficinas(Base):
    def test_crear_renombrar_y_eliminar(self):
        creada = self.json('post', f'{URL}/oficinas', {'nombre': 'Oficina de prueba'}).json()
        self.assertEqual(creada['nombre'], 'OFICINA DE PRUEBA')
        self.assertEqual(self.json('post', f'{URL}/oficinas', {'nombre': 'oficina de prueba'}).status_code, 409)
        self.assertEqual(self.json('put', f"{URL}/oficinas/{creada['id']}", {'nombre': 'Otra'}).json()['nombre'], 'OTRA')
        self.assertEqual(self.json('delete', f"{URL}/oficinas/{creada['id']}").status_code, 204)
        self.assertEqual(self.json('delete', f"{URL}/oficinas/{creada['id']}").status_code, 404)

    def test_no_elimina_una_oficina_con_tramites(self):
        oficina = next(o for o in self.client.get(f'{URL}/oficinas', **self.auth()).json()['oficinas'] if o['tramites'])
        self.assertEqual(self.json('delete', f"{URL}/oficinas/{oficina['id']}").status_code, 409)


class Usuarios(Base):
    def datos(self, **extra):
        perfil = next(p['id'] for p in self.client.get(f'{URL}/usuarios', **self.auth()).json()['perfiles'] if p['nombre'] == 'OPERADOR UTD')
        return {'usuario': 'nuevo_1', 'nombres': 'Rosa', 'apellidoPaterno': 'Quispe', 'apellidoMaterno': '', 'dni': '', 'correo': '',
                'perfilId': perfil, 'vigenteHasta': '', 'clave': 'Segura123', **extra}

    def test_crear_editar_cambiar_clave_y_desactivar(self):
        creado = self.json('post', f'{URL}/usuarios', self.datos()).json()
        self.assertEqual((creado['usuario'], creado['perfil'], creado['activo']), ('NUEVO_1', 'OPERADOR UTD', True))
        self.assertNotIn('clave', creado)
        self.assertEqual(self.json('post', f'{URL}/usuarios', self.datos()).status_code, 409)
        self.assertEqual(self.token('NUEVO_1', 'Segura123')[:2], 'ey')

        editado = self.json('put', f'{URL}/usuarios/NUEVO_1', {**self.datos(), 'nombres': 'Rosa María'}).json()
        self.assertEqual(editado['nombres'], 'Rosa María')
        self.assertEqual(self.json('put', f'{URL}/usuarios/NUEVO_1/clave', {'clave': 'corta'}).status_code, 400)
        self.assertEqual(self.json('put', f'{URL}/usuarios/NUEVO_1/clave', {'clave': 'NuevaClave9'}).status_code, 204)
        self.token('NUEVO_1', 'NuevaClave9')

        self.assertFalse(self.json('post', f'{URL}/usuarios/NUEVO_1/desactivar').json()['activo'])
        self.assertEqual(self.json('post', f'{URL}/usuarios/NUEVO_1/desactivar').status_code, 409)
        res = self.client.post('/api/auth/login', {'clogin': 'NUEVO_1', 'password': 'NuevaClave9'}, content_type='application/json')
        self.assertEqual(res.status_code, 401)
        detalle = Auditoria.objects.filter(identificador='NUEVO_1', accion='EDITAR').get().detalle
        self.assertEqual(detalle, 'Campos: nombres')

    def test_validaciones(self):
        for extra in ({'usuario': 'x'}, {'clave': 'sinnumeros'}, {'dni': '12'}, {'correo': 'malo'}, {'perfilId': 999},
                      {'vigenteHasta': '2026-13-01'}):
            with self.subTest(extra=extra):
                self.assertEqual(self.json('post', f'{URL}/usuarios', self.datos(**extra)).status_code, 400)

    def test_el_administrador_no_se_quita_su_propio_acceso(self):
        admin = next(u for u in self.client.get(f'{URL}/usuarios', **self.auth()).json()['usuarios'] if u['usuario'] == 'ADMIN')
        utd = self.datos()['perfilId']
        datos = {**admin, 'clave': CLAVE}
        self.assertEqual(self.json('put', f'{URL}/usuarios/ADMIN', {**datos, 'perfilId': utd}).status_code, 409)
        self.assertEqual(self.json('put', f'{URL}/usuarios/ADMIN', {**datos, 'vigenteHasta': '2020-01-01'}).status_code, 409)
        self.assertEqual(self.json('post', f'{URL}/usuarios/ADMIN/desactivar').status_code, 409)


class AuditoriaPaginada(Base):
    def test_lista_lo_mas_reciente_primero(self):
        self.json('post', f'{URL}/oficinas', {'nombre': 'Primera'})
        self.json('post', f'{URL}/oficinas', {'nombre': 'Segunda'})
        res = self.client.get(f'{URL}/auditoria', **self.auth()).json()
        self.assertEqual(res['registros'][0]['detalle'], 'SEGUNDA')
        self.assertEqual(res['pagina'], 1)
