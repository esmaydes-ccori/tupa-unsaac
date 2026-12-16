-- Estructura de la base de datos de la plataforma TUPA UNSAAC.
-- Solo contiene tablas y datos de referencia: ningún dato personal.
-- La ejecuta "npm run db:crear" sobre una base vacía.

SET FOREIGN_KEY_CHECKS = 0;

CREATE TABLE `tconfiguracion` (
  `nidtconfiguracion` int NOT NULL AUTO_INCREMENT,
  `cdescripcion` varchar(100) DEFAULT NULL,
  PRIMARY KEY (`nidtconfiguracion`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `tdetalleconfiguracion` (
  `nidtdetalleconfiguracion` int NOT NULL AUTO_INCREMENT,
  `nidtconfiguracion` int DEFAULT NULL,
  `cdescripciondetalleconfiguracion` varchar(200) DEFAULT NULL,
  PRIMARY KEY (`nidtdetalleconfiguracion`),
  KEY `nidtconfiguracion` (`nidtconfiguracion`),
  CONSTRAINT `tdetalleconfiguracion_ibfk_1` FOREIGN KEY (`nidtconfiguracion`) REFERENCES `tconfiguracion` (`nidtconfiguracion`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `tperfil` (
  `nidtperfil` int NOT NULL AUTO_INCREMENT,
  `cdescripcionperfil` varchar(100) DEFAULT NULL,
  PRIMARY KEY (`nidtperfil`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `tusuario` (
  `cidtusuario` varchar(10) NOT NULL,
  `nidttipousuario` int DEFAULT NULL,
  `cdni` varchar(10) DEFAULT NULL,
  `ccodigo` varchar(20) DEFAULT NULL,
  `cnombres` varchar(45) DEFAULT NULL,
  `cpaterno` varchar(45) DEFAULT NULL,
  `cmaterno` varchar(45) DEFAULT NULL,
  `ccorreo` varchar(45) DEFAULT NULL,
  `dfechanacimiento` datetime DEFAULT NULL,
  `ctelefono` varchar(20) DEFAULT NULL,
  PRIMARY KEY (`cidtusuario`),
  KEY `nidttipousuario` (`nidttipousuario`),
  CONSTRAINT `tusuario_ibfk_1` FOREIGN KEY (`nidttipousuario`) REFERENCES `tdetalleconfiguracion` (`nidtdetalleconfiguracion`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `tlogin` (
  `clogin` varchar(20) NOT NULL,
  `cidtusuario` varchar(10) NOT NULL,
  `nidtperfil` int NOT NULL,
  `dfechainicio` datetime DEFAULT NULL,
  `dfechafin` datetime DEFAULT NULL,
  `ccontrasenia` varchar(200) DEFAULT NULL,
  PRIMARY KEY (`clogin`),
  KEY `fk_tlogin_tperfil1_idx` (`nidtperfil`),
  KEY `cidtusuario` (`cidtusuario`),
  CONSTRAINT `fk_tlogin_tperfil1` FOREIGN KEY (`nidtperfil`) REFERENCES `tperfil` (`nidtperfil`),
  CONSTRAINT `tlogin_ibfk_1` FOREIGN KEY (`cidtusuario`) REFERENCES `tusuario` (`cidtusuario`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `tferiado` (
  `nidtferidado` int NOT NULL AUTO_INCREMENT,
  `dfecha` date NOT NULL,
  `cdescripcion` varchar(100) DEFAULT NULL,
  `brecurrente` tinyint(1) DEFAULT '0',
  PRIMARY KEY (`nidtferidado`),
  UNIQUE KEY `dfecha` (`dfecha`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `tunidadorganizativa` (
  `nidtunidadorganizativa` int NOT NULL AUTO_INCREMENT,
  `cnombreunidadorganizativa` varchar(250) DEFAULT NULL,
  PRIMARY KEY (`nidtunidadorganizativa`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `tcatalogotramite` (
  `ccodigo` varchar(20) NOT NULL,
  `cdenominaciontramite` varchar(200) DEFAULT NULL,
  `cdescripcion` varchar(2000) DEFAULT NULL,
  `ccodigobanco` varchar(10) DEFAULT NULL,
  `btienemontofijo` tinyint(1) DEFAULT NULL,
  `bactivo` tinyint(1) NOT NULL DEFAULT '1',
  PRIMARY KEY (`ccodigo`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `tmontotramite` (
  `nidtmontotramite` int NOT NULL AUTO_INCREMENT,
  `ccodigo` varchar(20) NOT NULL,
  `nmonto` decimal(10,2) DEFAULT NULL,
  `cdescripcionpago` varchar(300) DEFAULT NULL,
  `dfechainicio` datetime DEFAULT NULL,
  `dfechafin` datetime DEFAULT NULL,
  PRIMARY KEY (`nidtmontotramite`),
  KEY `fk_tmontotramite_tcatalogotramite_idx` (`ccodigo`),
  CONSTRAINT `fk_tmontotramite_tcatalogotramite` FOREIGN KEY (`ccodigo`) REFERENCES `tcatalogotramite` (`ccodigo`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `trequisitotramite` (
  `nidtrequisitotramite` int NOT NULL AUTO_INCREMENT,
  `ccodigo` varchar(20) NOT NULL,
  `cdescripcionrequisito` varchar(1000) DEFAULT NULL,
  PRIMARY KEY (`nidtrequisitotramite`),
  KEY `fk_trequisitotramite_tcatalogotramite1_idx` (`ccodigo`),
  CONSTRAINT `fk_trequisitotramite_tcatalogotramite1` FOREIGN KEY (`ccodigo`) REFERENCES `tcatalogotramite` (`ccodigo`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `tunidadtramite` (
  `ccodigo` varchar(20) NOT NULL,
  `nidtunidadorganizativa` int NOT NULL,
  PRIMARY KEY (`ccodigo`,`nidtunidadorganizativa`),
  KEY `nidtunidadorganizativa` (`nidtunidadorganizativa`),
  CONSTRAINT `tunidadtramite_ibfk_1` FOREIGN KEY (`ccodigo`) REFERENCES `tcatalogotramite` (`ccodigo`),
  CONSTRAINT `tunidadtramite_ibfk_2` FOREIGN KEY (`nidtunidadorganizativa`) REFERENCES `tunidadorganizativa` (`nidtunidadorganizativa`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `tcomisionbanco` (
  `nidtcomisionbanco` int NOT NULL AUTO_INCREMENT,
  `dfechainicio` datetime DEFAULT NULL,
  `dfechafin` datetime DEFAULT NULL,
  `nmonto` decimal(10,2) DEFAULT NULL,
  `ccodigoespecifica` varchar(20) DEFAULT NULL,
  PRIMARY KEY (`nidtcomisionbanco`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `tsolicitante` (
  `ccodigosolicitante` varchar(11) NOT NULL,
  `cnumerodocumento` varchar(11) DEFAULT NULL,
  `ccodigoalumno` varchar(15) DEFAULT NULL,
  `cnombres` varchar(30) DEFAULT NULL,
  `capellidopaterno` varchar(30) DEFAULT NULL,
  `capellidomaterno` varchar(30) DEFAULT NULL,
  `ccorreo` varchar(100) DEFAULT NULL,
  `ctelefono` varchar(20) DEFAULT NULL,
  PRIMARY KEY (`ccodigosolicitante`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `tsolicitudtramite` (
  `nidtsolicitudtramite` bigint NOT NULL AUTO_INCREMENT,
  `ccodigosolicitante` varchar(11) NOT NULL,
  `nidttiposolicitante` int NOT NULL,
  `dfechapeticion` datetime NOT NULL,
  `dfecharegistro` datetime NOT NULL,
  `ccomprobantepath` varchar(255) DEFAULT NULL,
  `cnumerotransaccion` varchar(10) DEFAULT NULL,
  `dfechatransaccion` datetime DEFAULT NULL,
  `dhoratransaccion` datetime DEFAULT NULL,
  `cestado` enum('SOLICITADO','EN PROCESO','PAGADO','ANULADO','CERRADO','PAGADO SIN ADJUNTO','OBSERVADO') NOT NULL DEFAULT 'SOLICITADO',
  `cidtsolicitudtramite` varchar(10) DEFAULT NULL,
  `nnumerotramite` int DEFAULT NULL,
  `dfechainiciovigencia` datetime DEFAULT NULL,
  `dfechafinvigencia` datetime DEFAULT NULL,
  `dfechasubidoarchivo` datetime DEFAULT NULL,
  `dfechapago` datetime DEFAULT NULL,
  `cnumerorecibocaja` varchar(20) DEFAULT NULL,
  `ccodigoalumnocontacto` varchar(15) DEFAULT NULL,
  `ccorreocontacto` varchar(100) DEFAULT NULL,
  `ctelefonocontacto` varchar(20) DEFAULT NULL,
  PRIMARY KEY (`nidtsolicitudtramite`),
  KEY `tsolicitudtramite_ibfk_3` (`nidttiposolicitante`),
  KEY `ccodigosolicitante` (`ccodigosolicitante`),
  KEY `idx_tsolicitudtramite_codigo` (`cidtsolicitudtramite`),
  KEY `idx_tsolicitudtramite_voucher` (`cnumerotransaccion`),
  CONSTRAINT `tsolicitudtramite_ibfk_3` FOREIGN KEY (`nidttiposolicitante`) REFERENCES `tdetalleconfiguracion` (`nidtdetalleconfiguracion`),
  CONSTRAINT `tsolicitudtramite_ibfk_4` FOREIGN KEY (`ccodigosolicitante`) REFERENCES `tsolicitante` (`ccodigosolicitante`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `tsolicitudtramitedetalle` (
  `nidtsolicitudtramitedetalle` int NOT NULL AUTO_INCREMENT,
  `nidtsolicitudtramite` bigint NOT NULL,
  `ccodigo` varchar(20) DEFAULT NULL,
  `nidtmontotramite` int DEFAULT NULL,
  `ncantidad` int DEFAULT NULL,
  `cdescripcion` text,
  `nmontotramite` decimal(10,2) DEFAULT NULL,
  PRIMARY KEY (`nidtsolicitudtramitedetalle`),
  KEY `ccodigo` (`ccodigo`),
  KEY `nidtmontotramite` (`nidtmontotramite`),
  KEY `nidtsolicitudtramite` (`nidtsolicitudtramite`),
  CONSTRAINT `tsolicitudtramitedetalle_ibfk_1` FOREIGN KEY (`ccodigo`) REFERENCES `tcatalogotramite` (`ccodigo`),
  CONSTRAINT `tsolicitudtramitedetalle_ibfk_2` FOREIGN KEY (`nidtmontotramite`) REFERENCES `tmontotramite` (`nidtmontotramite`),
  CONSTRAINT `tsolicitudtramitedetalle_ibfk_3` FOREIGN KEY (`nidtsolicitudtramite`) REFERENCES `tsolicitudtramite` (`nidtsolicitudtramite`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `tcomisionbancoaplicacion` (
  `nidtcomisionbancoaplicacion` int NOT NULL AUTO_INCREMENT,
  `nidtsolicitudtramite` bigint DEFAULT NULL,
  `nidtcomisionbanco` int DEFAULT NULL,
  `cdescripcion` text,
  `nmontocomision` decimal(10,2) DEFAULT NULL,
  `ccodigoespecifica` varchar(20) DEFAULT NULL,
  PRIMARY KEY (`nidtcomisionbancoaplicacion`),
  KEY `nidtsolicitudtramite` (`nidtsolicitudtramite`),
  KEY `nidtcomisionbanco` (`nidtcomisionbanco`),
  CONSTRAINT `tcomisionbancoaplicacion_ibfk_1` FOREIGN KEY (`nidtsolicitudtramite`) REFERENCES `tsolicitudtramite` (`nidtsolicitudtramite`),
  CONSTRAINT `tcomisionbancoaplicacion_ibfk_2` FOREIGN KEY (`nidtcomisionbanco`) REFERENCES `tcomisionbanco` (`nidtcomisionbanco`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `tsolicitudtramitehistorial` (
  `nidthistorial` int NOT NULL AUTO_INCREMENT,
  `nidtsolicitudtramite` bigint NOT NULL,
  `cestado` varchar(30) NOT NULL,
  `cdescripcion` varchar(500) DEFAULT NULL,
  `cidtusuario` varchar(10) DEFAULT NULL,
  `dfecha` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`nidthistorial`),
  KEY `nidtsolicitudtramite` (`nidtsolicitudtramite`),
  CONSTRAINT `tsolicitudtramitehistorial_ibfk_1` FOREIGN KEY (`nidtsolicitudtramite`) REFERENCES `tsolicitudtramite` (`nidtsolicitudtramite`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `tsolicitudarchivo` (
  `nidtsolicitudarchivo` int NOT NULL AUTO_INCREMENT,
  `nidtsolicitudtramite` bigint NOT NULL,
  `cnombreoriginal` varchar(255) NOT NULL,
  `carchivo` varchar(100) NOT NULL,
  `cmime` varchar(50) NOT NULL,
  `ntamanio` int NOT NULL,
  `dfecha` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`nidtsolicitudarchivo`),
  UNIQUE KEY `uk_tsolicitudarchivo_carchivo` (`carchivo`),
  KEY `idx_tsolicitudarchivo_solicitud` (`nidtsolicitudtramite`),
  CONSTRAINT `tsolicitudarchivo_ibfk_1` FOREIGN KEY (`nidtsolicitudtramite`) REFERENCES `tsolicitudtramite` (`nidtsolicitudtramite`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `tnotificacion` (
  `nidtnotificacion` int NOT NULL AUTO_INCREMENT,
  `nidtsolicitudtramite` bigint NOT NULL,
  `cdestinatario` varchar(100) NOT NULL,
  `cestadotramite` varchar(30) NOT NULL,
  `casunto` varchar(200) NOT NULL,
  `cmensaje` text NOT NULL,
  `cestado` enum('PENDIENTE','ENVIANDO','ENVIADA','FALLIDA','OMITIDA') NOT NULL DEFAULT 'PENDIENTE',
  `nintentos` int NOT NULL DEFAULT '0',
  `cerror` varchar(300) DEFAULT NULL,
  `dfecha` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `dproximointento` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `dfechaenvio` datetime DEFAULT NULL,
  PRIMARY KEY (`nidtnotificacion`),
  KEY `idx_tnotificacion_cola` (`cestado`,`dproximointento`),
  KEY `idx_tnotificacion_destinatario` (`cdestinatario`,`dfecha`),
  KEY `tnotificacion_ibfk_1` (`nidtsolicitudtramite`),
  CONSTRAINT `tnotificacion_ibfk_1` FOREIGN KEY (`nidtsolicitudtramite`) REFERENCES `tsolicitudtramite` (`nidtsolicitudtramite`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `tauditoria` (
  `nidtauditoria` int NOT NULL AUTO_INCREMENT,
  `clogin` varchar(20) NOT NULL,
  `caccion` varchar(20) NOT NULL,
  `centidad` varchar(20) NOT NULL,
  `cidentificador` varchar(50) NOT NULL,
  `cdetalle` text,
  `dfecha` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`nidtauditoria`),
  KEY `idx_tauditoria_fecha` (`dfecha`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET FOREIGN_KEY_CHECKS = 1;

-- ---------------------------------------------------------------- referencia

INSERT INTO `tconfiguracion` (`nidtconfiguracion`, `cdescripcion`) VALUES (1, 'TIPO DE USUARIO');

-- Los id 1 a 3 son los tipos de solicitante que admite la API.
INSERT INTO `tdetalleconfiguracion` (`nidtdetalleconfiguracion`, `nidtconfiguracion`, `cdescripciondetalleconfiguracion`) VALUES
  (1, 1, 'ESTUDIANTE'), (2, 1, 'GENERAL'), (3, 1, 'ADMINISTRATIVO');

-- Los permisos de cada perfil están en backend/src/dominio/permisos.js.
INSERT INTO `tperfil` (`cdescripcionperfil`) VALUES
  ('ADMINISTRADOR'), ('OPERADOR UTD'), ('COORDINADOR DE TESORERIA'), ('USUARIO DE RECAUDACION'), ('OPERADOR DE OTI');

INSERT INTO `tcomisionbanco` (`dfechainicio`, `nmonto`, `ccodigoespecifica`) VALUES ('2026-01-01', 1.50, NULL);

-- Feriados nacionales. Los sábados y domingos los calcula el sistema.
INSERT INTO `tferiado` (`dfecha`, `cdescripcion`) VALUES
  ('2026-01-01', 'Año Nuevo'),
  ('2026-04-02', 'Jueves Santo'),
  ('2026-04-03', 'Viernes Santo'),
  ('2026-05-01', 'Día del Trabajo'),
  ('2026-06-07', 'Batalla de Arica y Día de la Bandera'),
  ('2026-06-29', 'San Pedro y San Pablo'),
  ('2026-07-23', 'Día de la Fuerza Aérea del Perú'),
  ('2026-07-28', 'Fiestas Patrias'),
  ('2026-07-29', 'Fiestas Patrias'),
  ('2026-08-06', 'Batalla de Junín'),
  ('2026-08-30', 'Santa Rosa de Lima'),
  ('2026-10-08', 'Combate de Angamos'),
  ('2026-11-01', 'Día de Todos los Santos'),
  ('2026-12-08', 'Inmaculada Concepción'),
  ('2026-12-09', 'Batalla de Ayacucho'),
  ('2026-12-25', 'Navidad'),
  ('2027-01-01', 'Año Nuevo'),
  ('2027-03-25', 'Jueves Santo'),
  ('2027-03-26', 'Viernes Santo'),
  ('2027-05-01', 'Día del Trabajo'),
  ('2027-06-07', 'Batalla de Arica y Día de la Bandera'),
  ('2027-06-29', 'San Pedro y San Pablo'),
  ('2027-07-23', 'Día de la Fuerza Aérea del Perú'),
  ('2027-07-28', 'Fiestas Patrias'),
  ('2027-07-29', 'Fiestas Patrias'),
  ('2027-08-06', 'Batalla de Junín'),
  ('2027-08-30', 'Santa Rosa de Lima'),
  ('2027-10-08', 'Combate de Angamos'),
  ('2027-11-01', 'Día de Todos los Santos'),
  ('2027-12-08', 'Inmaculada Concepción'),
  ('2027-12-09', 'Batalla de Ayacucho'),
  ('2027-12-25', 'Navidad');
