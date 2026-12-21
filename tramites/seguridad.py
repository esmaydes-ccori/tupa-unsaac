"""Cabeceras de seguridad para todas las respuestas (equivalente a Helmet)."""

# index.html usa scripts y manejadores en línea; por eso la defensa principal
# contra código inyectado es escapar los datos (escapeHtml en la página).
CSP = '; '.join([
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "script-src-attr 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com",
    "font-src 'self' https://fonts.gstatic.com https://cdnjs.cloudflare.com",
    "img-src 'self' data: blob:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
])


class CabecerasSeguridad:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        respuesta = self.get_response(request)
        respuesta.setdefault('Content-Security-Policy', CSP)
        respuesta.setdefault('Cross-Origin-Opener-Policy', 'same-origin')
        respuesta.setdefault('Cross-Origin-Resource-Policy', 'same-origin')
        respuesta.setdefault('X-Content-Type-Options', 'nosniff')
        respuesta.setdefault('Referrer-Policy', 'no-referrer')
        respuesta.setdefault('X-Frame-Options', 'DENY')
        return respuesta
