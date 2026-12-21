from django.urls import include, path, re_path

from tramites.views import no_encontrado, pagina

urlpatterns = [
    path('api/', include('tramites.urls')),
    # Los adjuntos no son públicos: se descargan por la API con sesión.
    re_path(r'^uploads/', no_encontrado),
    # Cualquier otra ruta devuelve la página principal (aplicación de una página).
    re_path(r'^(?!api/|uploads/).*$', pagina),
]
