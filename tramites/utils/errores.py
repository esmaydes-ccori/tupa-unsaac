class ErrorApp(Exception):
    """Error previsto: se responde al cliente con su código HTTP y su mensaje."""

    def __init__(self, status, mensaje):
        super().__init__(mensaje)
        self.status = status
        self.mensaje = mensaje
