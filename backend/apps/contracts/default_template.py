"""
Plantilla inicial del contrato de obra.

BORRADOR PENDIENTE DE REVISIÓN LEGAL: texto genérico redactado como punto de
partida. Debe revisarlo y adaptarlo un abogado colegiado en Guatemala antes de
usarlo con clientes. Se edita en ERP → Configuración de empresa → Plantilla de contrato.

Sintaxis:
  - "## Título" → encabezado de cláusula.
  - Líneas en blanco separan párrafos.
  - {{grupo.campo}} → dato del contrato (ver CAMPOS_DISPONIBLES).
  - {{tabla_pagos}} en una línea sola → tabla de hitos de pago.
"""

CAMPOS_DISPONIBLES = """
empresa.razon_social, empresa.nombre, empresa.nit, empresa.domicilio, empresa.representante,
empresa.cargo_representante, empresa.telefono, empresa.email
cliente.nombre, cliente.empresa, cliente.nit, cliente.direccion, cliente.email, cliente.telefono
proyecto.nombre, proyecto.direccion, proyecto.ciudad, proyecto.departamento, proyecto.tipo, proyecto.descripcion
contrato.numero, contrato.version, contrato.fecha, contrato.monto, contrato.monto_letras, contrato.moneda,
contrato.cotizacion, contrato.inicio, contrato.fin, contrato.plazo_dias, contrato.garantia_meses,
contrato.condiciones_adicionales
tabla_pagos (bloque)
""".strip()

DEFAULT_TEMPLATE_NAME = 'Contrato de obra — borrador base'

DEFAULT_TEMPLATE_BODY = """## PRIMERA: COMPARECIENTES
Por una parte, {{empresa.razon_social}}, con Número de Identificación Tributaria (NIT) {{empresa.nit}} y domicilio en {{empresa.domicilio}}, representada en este acto por {{empresa.representante}}, en su calidad de {{empresa.cargo_representante}}, a quien en adelante se denominará "EL CONTRATISTA".

Por la otra parte, {{cliente.nombre}}, con NIT {{cliente.nit}} y domicilio en {{cliente.direccion}}, a quien en adelante se denominará "EL CLIENTE".

Ambas partes declaran ser de los datos de identificación consignados, hallarse en el libre ejercicio de sus derechos civiles y, en la calidad con que actúan, celebran el presente CONTRATO DE OBRA, sujeto a las cláusulas siguientes.

## SEGUNDA: OBJETO
EL CONTRATISTA se obliga a ejecutar para EL CLIENTE la obra denominada "{{proyecto.nombre}}", ubicada en {{proyecto.direccion}}, {{proyecto.ciudad}}, {{proyecto.departamento}}, conforme al alcance, especificaciones y cantidades descritos en la cotización {{contrato.cotizacion}} aceptada por EL CLIENTE, la cual forma parte integral de este contrato.

## TERCERA: PRECIO
El precio total de la obra es de {{contrato.monto}} ({{contrato.monto_letras}}), en {{contrato.moneda}}. El precio solo podrá modificarse mediante órdenes de cambio aprobadas por escrito o electrónicamente por ambas partes, conforme a la cláusula quinta.

## CUARTA: FORMA DE PAGO
EL CLIENTE pagará el precio conforme a los siguientes hitos. Cada hito será exigible una vez que EL CONTRATISTA haya documentado el avance correspondiente y EL CLIENTE lo haya aprobado en el portal de cliente o por escrito:

{{tabla_pagos}}

Los pagos se realizarán mediante transferencia o depósito a la cuenta que EL CONTRATISTA indique en el estado de cuenta del portal. Las facturas se emitirán conforme a la legislación tributaria vigente.

## QUINTA: ÓRDENES DE CAMBIO
Cualquier modificación al alcance, materiales, acabados o plazo se documentará mediante una orden de cambio que indique su impacto en costo y plazo. Ninguna orden de cambio será ejecutada sin la aprobación de ambas partes. Las órdenes de cambio aprobadas forman parte de este contrato.

## SEXTA: PLAZO
La obra se iniciará el {{contrato.inicio}} y se estima concluirla el {{contrato.fin}}, en un plazo aproximado de {{contrato.plazo_dias}} días calendario. El plazo se ampliará por los días que establezcan las órdenes de cambio aprobadas, por causas imputables a EL CLIENTE, por caso fortuito o fuerza mayor.

## SÉPTIMA: OBLIGACIONES DE EL CONTRATISTA
a) Ejecutar la obra con personal calificado, conforme a las buenas prácticas de construcción y a la normativa aplicable.
b) Proporcionar los materiales, herramientas y equipo incluidos en la cotización, salvo los que expresamente correspondan a EL CLIENTE.
c) Mantener informado a EL CLIENTE del avance mediante el portal de cliente.
d) Cumplir las obligaciones laborales y de seguridad social respecto de su personal.
e) Mantener el área de trabajo ordenada y entregar la obra limpia.

## OCTAVA: OBLIGACIONES DE EL CLIENTE
a) Pagar el precio en la forma y plazos convenidos.
b) Permitir el acceso al lugar de la obra en los horarios acordados.
c) Elegir los acabados en las fechas indicadas en el portal, para no retrasar la obra.
d) Contar con los permisos, licencias y documentos de propiedad que le correspondan, salvo que su gestión se haya incluido en la cotización.

## NOVENA: RECEPCIÓN DE LA OBRA
Concluida la obra, las partes realizarán un recorrido final y suscribirán un acta de entrega, en la que se anotarán los detalles pendientes que EL CONTRATISTA se obliga a corregir en un plazo razonable.

## DÉCIMA: GARANTÍA
EL CONTRATISTA garantiza la obra contra defectos de construcción e instalación por un plazo de {{contrato.garantia_meses}} meses contados a partir de la firma del acta de entrega. La garantía no cubre daños por uso indebido, falta de mantenimiento, desgaste normal ni modificaciones efectuadas por terceros. Las solicitudes de garantía se presentarán por el portal de cliente.

## DÉCIMA PRIMERA: SUSPENSIÓN Y TERMINACIÓN
Cualquiera de las partes podrá dar por terminado el contrato por incumplimiento grave de la otra, previa notificación escrita y un plazo de quince días para subsanarlo. En caso de terminación, EL CLIENTE pagará la obra ejecutada y los materiales adquiridos para ella hasta esa fecha.

## DÉCIMA SEGUNDA: COMUNICACIONES Y FIRMA ELECTRÓNICA
Las partes aceptan el portal de cliente y el correo electrónico como medios válidos de comunicación, y que las aprobaciones y firmas realizadas en el portal, con registro de fecha, hora y dirección IP, constituyen manifestación de su voluntad. Sin perjuicio de lo anterior, cualquiera de las partes podrá solicitar que este contrato se firme de forma manuscrita y se legalicen las firmas ante notario.

## DÉCIMA TERCERA: CONDICIONES ADICIONALES
{{contrato.condiciones_adicionales}}

## DÉCIMA CUARTA: JURISDICCIÓN
Para la interpretación y cumplimiento de este contrato, las partes se someten a las leyes de la República de Guatemala y a los tribunales del departamento de {{proyecto.departamento}}, y señalan como lugares para recibir notificaciones las direcciones indicadas en la cláusula primera.

## DÉCIMA QUINTA: ACEPTACIÓN
Las partes, enteradas del contenido, objeto, validez y efectos legales del presente contrato, lo aceptan, ratifican y firman en la fecha {{contrato.fecha}}.
"""
