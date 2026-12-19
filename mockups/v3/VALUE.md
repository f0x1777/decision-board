# Decision Board v3: qué aporta valor

Maqueta clicable en `mockups/v3/index.html`. Los datos son sintéticos. Sirve para decidir qué construir, no para operar.

La maqueta parte de una idea: el operador abre el tablero para dos cosas, decidir y ver si el sprint avanza. Todo lo demás tiene que costarle un toque más.

## Qué probar en la maqueta

1. Abrí «Para vos» y respondé una opción. El pedido desaparece y aparece «Deshacer» durante 10 segundos.
2. Abrí «Paquete» y leé de arriba abajo. Fijate si falta algo antes de confirmar.
3. Activá «Qué cambió y por qué». Cada número marca un cambio y cita el problema que resuelve.
4. Abrí la maqueta en 390 px. Los botones miden 44 px o más.

## Mantener o mejorar

| Qué | Decisión | Por qué | Esfuerzo | Cómo medirlo |
|---|---|---|---|---|
| Tarjeta de decisión con la recomendada primera | Mantener y simplificar | Es lo que funciona hoy. Falla porque la tarjeta carga propiedades que repiten el contenido. | S | Tiempo desde abrir el tablero hasta la primera respuesta. |
| Cuatro campos del paquete: qué pasa, qué cambia, qué no se deshace, reversión | Mantener | Ya cubre lo que AGENTS.md exige para una confirmación exacta. Ahora se ve «lo irreversible» sin abrir nada. | S | Confirmaciones donde el agente tuvo que pedir una aclaración: debe bajar a 0. |
| Progreso por carril | Mejorar | La barra ya dice casi todo. Le agregamos causa del bloqueo y dueño. | M | Preguntas al coordinador del tipo «¿qué frena a X?». |
| Registro de decisiones | Mantener, fuera de la vista principal | Es archivo, se lee a propósito. | S | Visitas por semana. |

## Cortar o esconder

1. **Panel de propiedades de 260 px en cada pedido.** Repite el contenido de la tarjeta. Pasa a un «Detalles» plegado.
2. **Tiras de KPI que repiten el título** («13 te esperan» debajo de «13 cosas te esperan»). La línea de resumen de «Para vos» las reemplaza.
3. **Siete columnas de conteo por carril.** Cuatro son cero casi siempre. Quedan hecho, en review, bloqueado y esperado hoy.
4. **Modelos, calendario, feed de actividad y grupos en la portada.** Quedan a un clic, en una sección aparte. El operador no decide nada desde ahí.
5. **Edad del pedido en dos idiomas y dos relojes.** Una sola, en español, con plazo.
6. **Pendientes ya respondidos.** Ver «garantía de responder una vez».

## Funciones nuevas que valen la pena

| # | Función | Por qué | Esfuerzo | Medición |
|---|---|---|---|---|
| 1 | **Garantía de responder una vez.** Al responder, el pedido sale de la lista y queda en «Respondidas hoy» con el estado del agente (enviada, leída, aplicada). Si el envío falla, queda visible como «Sin enviar» con reintento. | Es el dolor más repetido: pedidos viejos que siguen apareciendo. El estado de lectura reemplaza la duda «¿me vio el agente?». | M | Pedidos respondidos que reaparecen: 0. Respuestas sin lectura de agente tras 5 min. |
| 2 | **Plazo en cada pedido y orden por plazo.** Rojo con texto «Vencida hace 1 d», nunca sólo color. | Hoy no queda claro «qué necesitan de mí y para cuándo». | S | Pedidos que vencen sin respuesta. |
| 3 | **Aviso de plazo.** Un recordatorio por Telegram a las 4 h y a 1 h del plazo, sólo para pedidos que frenan trabajo. | Evita que un pedido frene un carril por olvido. | S | Horas que un bloqueo espera al operador, antes y después. |
| 4 | **Contador «bloqueado en vos».** Cuántos ítems espera cada pedido y cuántos carriles frena. | Ordena por impacto y no sólo por fecha. En la maqueta: 8 ítems. | S | Proporción del tiempo de bloqueo atribuible al operador. |
| 5 | **Señal de confianza por carril.** Cada porcentaje dice si es *medido* o *estimado*, de dónde sale y cuándo se midió, con enlaces. | «El progreso no se confía» es una queja directa. Hoy algunos carriles salen de issues cerrados y otros de consultas a producción, y se ven igual. | M | Carriles con señal «medido» sobre el total. Meta: la mayoría. |
| 6 | **Estado de sincronización con Vercel Board.** Una línea arriba: sincronizado hace N s, o N respuestas sin enviar. | Las respuestas viven en hilos de Board. Si el envío falla en silencio, el agente no se entera. | S | Respuestas sin enviar por más de 1 min. |
| 7 | **Confirmación de un toque en el teléfono.** Botón ancho «Confirmo tal cual <id>» con lo irreversible a la vista, sin pasar por una pantalla extra. | Se usa desde el teléfono. Si hay una sola confirmación por objeto, un toque alcanza. | M | Tiempo de respuesta desde el teléfono contra el de escritorio. |
| 8 | **Huella del paquete atada a la confirmación.** Si el objeto cambia, la confirmación deja de valer y el pedido vuelve a la lista. | Cierra el hueco entre «confirmé este objeto» y «el agente ejecutó otro». | M | Ejecuciones con huella distinta a la confirmada: 0. |
| 9 | **Dónde se traba el flujo.** PRs por etapa, merges por hora contra la banda 5 a 10 y la lista de PRs trabados con motivo y responsable. | Responde «por qué hoy hacemos 4 por hora». | M | Merges por hora a lo largo del sprint. Horas con la cola vacía por culpa de un trabado. |
| 10 | **Gráfico de merges por día con fechas, meta y promedio de 7 días.** | El gráfico actual no deja ver si una caída es de fin de semana. La maqueta marca sábados y domingos y el día parcial. | S | Preguntas «¿esto es tendencia o fin de semana?». |

## Hallazgos que quedaron del lado de los datos

- Para que «Medido» sea verdad, cada carril necesita una consulta propia. Hoy sólo algunos la tienen. Es trabajo de los agentes, no del diseño.
- El «esperado hoy» de cada carril es una cifra que alguien tiene que fijar. La maqueta la inventa. Hace falta una regla (lineal sobre el sprint, o plan por hito).
- El estado «leída por el agente» exige que los agentes confirmen con un mensaje corto en el hilo. El contrato de ack ya existe; falta mostrarlo.

## Hoja de ruta

**Ahora (1 a 2 semanas)**
- Compactar «Para vos» con tarjetas de una oración, plazo y orden por plazo (funciones 2 y 4).
- Sacar de la portada lo que no decide nada (puntos 1 a 4 de «Cortar»).
- Línea de estado de sincronización con Board (6).
- Garantía de responder una vez, primera versión: sacar de la lista lo respondido y mostrar «Enviada» (1).

**Después (2 a 6 semanas)**
- Estado de lectura y aplicación del agente en «Respondidas hoy» (1, segunda parte).
- Aviso de plazo por Telegram (3).
- Barra de carril con causa y dueño del bloqueo, y señal «medido/estimado» con enlaces (5).
- Gráfico de merges con fechas, meta y promedio (10).
- Confirmación de un toque en el teléfono (7).

**Más adelante**
- Huella del paquete atada a la confirmación y a la ejecución (8).
- Vista de flujo con PRs trabados y responsable (9). Depende de tener las etapas de forma confiable en los datos.
- Consultas propias por carril para que la mayoría sea «medido».

## Hallazgos pendientes de las revisiones

Revisé la maqueta contra las reglas de web-design-guidelines y de writing-guidelines, y contra WCAG AA (contraste, teclado, objetivos de 44 px).

Corregidos: el texto del botón de la barra inferior se partía, el porcentaje por carril se partía en dos líneas, el rótulo del promedio tapaba barras, la frase «1 trabados» y varias oraciones en voz pasiva.

Quedan abiertos:

1. **Título en Title Case.** La guía de Vercel pide Title Case para botones y está pensada para inglés. En español se usa mayúscula inicial. No se aplicó.
2. **Estado en la URL.** La sección vive en el hash, pero el pedido abierto, la pestaña de detalles y el panel «Qué cambió» sólo se restauran con `?why=1`. Falta sincronizar el resto.
3. **Las respuestas de la maqueta no se guardan.** Recargar vuelve al estado inicial. Es lo esperado en una maqueta.
4. **Las marcas numeradas del overlay** son botones pequeños (28 px) y existen sólo cuando el overlay está activo. No cumplen 44 px. Son una ayuda de diseño, no parte del producto.
5. **Deshacer dura 10 segundos** y se anuncia con `aria-live`, pero no hay cuenta regresiva visible. Para una confirmación irreversible habría que agregar una ventana más larga o un paso de retención del lado del agente.
6. **Dato de muestra en una opción** («9 de cada 10 proveedores») lleva la etiqueta «Dato de muestra». En el producto real saldría de una medición o no iría.
7. **Fuentes del sistema.** No se cargó una tipografía propia. El resultado cambia entre sistemas.
8. **Gráficos con SVG a mano.** Tienen título, tabla alternativa en «Progreso» y colores con patrón, pero el de flujo no tiene tabla alternativa.
9. **Se verificó en Chromium, no en Safari de iPhone.** Falta probar la barra inferior con el teclado abierto y el área segura.
10. **Gráfico de merges en 390 px.** El SVG se escala y las etiquetas de fecha quedan de unos 6 px. En el teléfono habría que mostrar sólo 7 días o dejar la tabla como vista principal.
