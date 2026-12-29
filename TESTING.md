# Qué se probó y qué falta

Revisión del 29 de diciembre de 2026.

**En corto:** todos los criterios pasan con datos de prueba, también después del cambio de diseño. La página ya está publicada en [puertolopezaldia.github.io](https://puertolopezaldia.github.io/) y conectada a Supabase. Con servicios reales, en una computadora, se probaron el clima, el mar, los ríos, el mapa, los reportes con foto, los votos, la entrada al panel y las alertas. **Falta probar con cuentas y celulares de verdad:** las alertas automáticas, Telegram, un Android y un iPhone. [Aquí está cómo hacerlo](#lo-que-falta-probar-con-datos-reales).

| Qué se probó | Pruebas | Resultado |
|---|---|---|
| La página, el panel y la presentación en Chromium, el motor de Chrome: en celular (390×844) y en computadora (1280×900) | 347 | Pasan todas |
| Lo mismo en WebKit, el motor de los navegadores del iPhone (fases A, B, D, F y G, el mar de la portada, los canales y el aguante) | 131 | Pasan todas |
| Lo mismo en Firefox (fases A, B, D, F y G, el mar de la portada, los canales y el aguante) | 132 | Pasan todas |
| La base de datos: `supabase.sql` en un PostgreSQL de verdad | 42 | Pasan todas |
| El programa de alertas | 25 | Pasan todas |

**Cómo funcionan.** Ninguna prueba sale a internet: las respuestas de los servicios están simuladas con datos parecidos a los reales, en `pruebas/datos/`. Una prueba falla si aparece un error en la consola o si la página pide algo a un sitio no previsto. El Supabase simulado ejecuta el `supabase.sql` de este proyecto, con todos sus candados: lo que la base no permite, falla igual que en la vida real. Las claves de `js/config.js` no se usan nunca en las pruebas: así ninguna toca la base de verdad.

**Qué no cubren los otros motores.** La herramienta de pruebas (Playwright) solo sabe simular la página sin conexión y los avisos en Chromium: por eso las fases C y E no corren en WebKit ni en Firefox. Abrir sin conexión se probó ahí a mano. WebKit no es un iPhone de verdad: la prueba con uno sigue pendiente.

**El mar de la portada** se pinta completo solo en sus propias pruebas (`pruebas/escena.spec.mjs`). En las demás queda el sencillo, para no gastar el computador.

---

## Criterio por criterio

### Fase A: página pública

| Criterio | ¿Pasó? | Cómo se probó | Qué falta con datos reales |
|---|---|---|---|
| Los indicadores muestran nivel y dato correctos | Sí | Con olas de 2,3 m dice «Precaución». Con 58 mm de lluvia dice «Peligro» | Comparar los niveles con lo que ven los pescadores |
| Los gráficos de olas y lluvia tienen 72 barras y la línea de peligro | Sí | Se cuentan las barras y se mide dónde quedan la línea, los días y la hora actual | Nada: en vivo también salen 72 |
| Los ríos se dibujan y la nota dice cuántos tramos hay | Sí | Con 5 tramos simulados. Salen de `rios.json`, no de Overpass, y si no llegan la página lo dice y los pide otra vez | En vivo salen 27. Revisar con los vecinos si falta alguna quebrada, y dibujarla en el panel |
| Sin internet dice «sin conexión, datos de las HH:MM» | Sí | Se guardan datos, se corta la red y se recarga la página | Probar en una zona sin señal |
| Sin desplazamiento horizontal a 360 px de ancho | Sí | Se mide en la página, el panel y la presentación | Verlo en un celular chico |

### Fase B: reportes, fotos, votos y directorio

| Criterio | ¿Pasó? | Cómo se probó | Qué falta con datos reales |
|---|---|---|---|
| Un reporte con foto de 2400 px se envía y aparece en la lista y en el mapa | Sí | En modo demostración, con Supabase simulado y con el Supabase real. En los dos últimos, otro celular también lo ve | Enviar uno con la cámara de un Android |
| La foto comprimida pesa menos de 480 KB | Sí | Se abre el archivo guardado: pesa menos, mide 1280 px como máximo y ya no lleva datos ocultos, como el lugar | Fotos de un celular barato |
| Una calle `<img src=x onerror=alert(1)>` se ve como texto | Sí | En la lista, el mapa, la emergencia, el panel y `datos.json` | Nada |
| El voto se cuenta una vez y el segundo botón queda desactivado | Sí | En los dos modos y en el Supabase real. La base también rechaza un segundo voto que se salte la página | Votar desde dos celulares |
| El filtro de categoría y el buscador del directorio funcionan | Sí | Busca sin importar tildes ni mayúsculas | Nada |

### Fase C: sin conexión

| Criterio | ¿Pasó? | Cómo se probó | Qué falta con datos reales |
|---|---|---|---|
| Sin conexión, la página recarga desde la copia guardada | Sí | Con `context.setOffline(true)`: abre completa, con mapa y datos | Modo avión en un celular |
| Un reporte sin red queda en la cola y se envía al volver la señal | Sí | Con foto incluida. También si la señal se corta a mitad del envío o si se cierra la página. La foto llega completa en los tres motores | Modo avión en un celular |
| La copia de mosaicos del mapa no pasa de 500 | Sí | Se piden 560 y se cuenta en todo momento: quedan 500 y se borran los más viejos | Nada |

### Fase D: panel de moderadores

| Criterio | ¿Pasó? | Cómo se probó | Qué falta con datos reales |
|---|---|---|---|
| Sin sesión muestra el formulario; con un token simulado, el panel | Sí | También con enlaces vencidos y con sesiones que se renuevan solas. Con el Supabase real, el enlace llegó al correo y abrió el panel | Dejar el panel abierto más de una hora y seguir trabajando |
| Resuelto, Falso, Aprobar y Activar emergencia envían el PATCH correcto | Sí | Se revisa lo que se envía, lo que queda en la base y lo que después ve la página pública. En el Supabase real se probó Falso | Probar los otros tres en el Supabase real |
| Quien no es moderador ve las instrucciones | Sí | Y entra cuando le dan permiso. También con un correo real | Con el correo de otra persona del equipo |

### Fase E: alertas

| Criterio | ¿Pasó? | Cómo se probó | Qué falta con datos reales |
|---|---|---|---|
| `--simular --datos pruebas/datos` imprime solo los niveles que subieron | Sí | Imprime la emergencia y el mar. La lluvia ya estaba en Peligro y no sale | Nada |
| Con un estado previo igual o más alto no imprime alertas | Sí | Responde «Ningún nivel subió: no hay nada que avisar.» | Nada |
| `sw.js` muestra la notificación con la carga JSON | Sí | Con un aviso simulado, y con avisos reales en Chrome y Edge de computadora | Un Android y un iPhone |

### Fase F: cierre

| Criterio | ¿Pasó? | Cómo se probó | Qué falta con datos reales |
|---|---|---|---|
| `supabase.sql` revisado línea por línea | Sí | Leído completo y además ejecutado: ver [la sección siguiente](#supabasesql-parte-por-parte) | Nada: ya se ejecutó en el Supabase real |
| Capturas de cada sección en celular, escritorio y oscuro | Sí | 66 capturas: [verlas todas](pruebas/capturas/README.md) | Nada |
| README.md y TESTING.md completos | Sí | Se revisaron los enlaces, los archivos que nombran y que los ejemplos estén bien escritos | Que alguien sin experiencia siga la guía y diga dónde se trabó |

### Fase G: el diseño nuevo

Nació de un problema real: quien abrió la página por primera vez creyó que solo podía marcar el lugar donde estaba parado. No supo que podía tocar el mapa.

| Criterio | ¿Pasó? | Cómo se probó | Qué falta con datos reales |
|---|---|---|---|
| Se nota que el mapa se toca, y tocarlo basta para reportar | Sí | Sale el dedo que enseña, se toca una calle y se envía el reporte. La página nunca pide la ubicación | **Darle la página a alguien que no la conoce, sin explicarle nada** |
| Para reportar hay una sola pregunta por pantalla | Sí | Con el dedo, solo con el teclado, con el botón «atrás» del celular y en navegadores viejos | Lo mismo |
| El teclado del celular no tapa el botón «Siguiente» | Sí | Se simula el espacio que deja libre el teclado de un iPhone y de un Android | Escribir una calle en los dos |
| El mapa se acerca solo y propone el nombre de la calle | Sí | Se toca una calle que está en `calles.json` y su nombre sale para elegirlo. Si la persona ya movió el mapa, se respeta | OpenStreetMap solo tiene 22 nombres. Se pueden agregar más ahí |
| La portada muestra el mar de verdad | Sí | Las olas llevan la altura del pronóstico. El sol, la luna y el color del cielo van con la hora. Con Peligro no salen botes | Verla a distintas horas, junto al mar |
| Con sol no se dibuja lluvia | Sí | Con los datos reales del día en que falló, y con otros siete cielos, de día y de noche | Mirar por la ventana y comparar. Es un pronóstico: puede fallar |
| En un celular lento queda un mar sencillo, con los mismos datos | Sí | Se simula una tarjeta gráfica que demora: la página lo nota y no pinta el otro. Si solo estaba ocupada al abrir, insiste | Un Android barato |
| Se respeta a quien pidió «menos movimiento», y no se gasta batería por gusto | Sí | Se cuentan los dibujos: ninguno si se pidió calma, y ninguno cuando la portada no se ve | Medir la batería en un celular |
| Los números se comparan con algo conocido | Sí | La ola, con una persona de 1,65 m. La lluvia, con baldes de 20 litros en cada metro cuadrado | Que un pescador diga si el dibujo se parece |
| En una emergencia, el aviso y el botón del 911 se ven sin bajar | Sí | Se mide en qué parte de la pantalla quedan | Nada |

### Dibujar un canal que falta

OpenStreetMap no tiene todos los canales ni todas las quebradas. Los agregan solo los moderadores, en el panel.

| Criterio | ¿Pasó? | Cómo se probó | Qué falta con datos reales |
|---|---|---|---|
| En la página pública nadie puede dibujar | Sí | No hay ningún botón. Tampoco se puede hablándole directo a la base: rechaza a los vecinos y a quien entró con su correo sin ser moderador | Nada |
| Un moderador dibuja tocando el mapa, y sale de una vez para todos | Sí | Con el dedo, con la ubicación del celular y solo con el teclado | **Dibujar uno de verdad con alguien que lo conozca** |
| Se puede quitar y volver a poner | Sí | La página pública cambia igual. Quitar pide un segundo toque | Lo mismo |
| Un dibujo a medias no se pierde | Sí | Al recargar y si se corta la señal al publicarlo. Al intentar otra vez no se duplica | En una zona con poca señal |
| No entran dibujos mal hechos | Sí | Fuera de la zona, de un solo punto, muy cortos o con más de 100 puntos | Nada |

### Que aguante a mucha gente

| Criterio | ¿Pasó? | Cómo se probó | Qué falta con datos reales |
|---|---|---|---|
| Si Open-Meteo no responde, hay pronóstico | Sí | Sale la copia que dejan las alertas en la base. Si esa copia también es vieja, la página dice de qué hora es | Verlo un día que Open-Meteo falle |
| Los ríos y el mapa no dependen de un servicio que rechaza a la gente | Sí | Los ríos salen de la misma página. Si unpkg no responde, el programa del mapa sale de nuestra copia | Nada |
| La página no pide de más | Sí | Al volver a ella a los 2, 6, 17 y 31 minutos: cada vez pide solo lo que ya está viejo | Mirar el consumo en Supabase la primera semana |
| Una sola persona no puede llenar el mapa ni esconder una calle | Sí | Desde una misma conexión, el reporte número 13 en diez minutos y el tercer «Ya está bien» se rechazan. Otra conexión sí puede | Nada |
| Al activar la emergencia se pide la revisión de alertas en el momento | Sí | Se revisa el pedido que hace la base | Activar una emergencia de prueba con la llave del paso 4.4 puesta |

---

## `supabase.sql`, parte por parte

Se ejecutó dos veces seguidas, sin errores, en un PostgreSQL 19 con los mismos roles de Supabase, y una vez en el proyecto real, que usa PostgreSQL 17. En el de pruebas se comprobó qué puede hacer cada persona: alguien de la calle, una moderadora, alguien que entró con su correo sin ser moderador y el programa de alertas.

| Parte | Qué se comprobó |
|---|---|
| Tablas | Rechazan puntos fuera de la zona, textos muy largos, tipos inventados y fotos con el nombre de otro reporte |
| Permisos por columna | Nadie de afuera puede cambiar el estado, la fecha ni marcar algo como falso, ni aprobar su propio negocio, ni dibujar un canal |
| Políticas por fila | Las 11 tablas tienen candado: las 9 de la página y 2 internas, que ni siquiera se ven desde internet. Los celulares suscritos no los puede leer nadie de afuera |
| Vista `reportes_visibles` | Respeta los candados de quien mira. Oculta un reporte cuando «ya está bien» gana por 3 votos, y los de más de 7 días |
| Freno contra el abuso | Por minuto y entre todos: 30 reportes, 600 votos, 300 celulares y 10 negocios. También por conexión, en diez minutos y en un día. No se guarda la dirección de nadie: solo una huella que no se puede deshacer y que se borra al día siguiente |
| Carpeta `fotos` | Pública, 512 000 bytes, solo JPEG. Solo se sube la foto de un reporte ya enviado, y solo los moderadores borran |

El peso y el tipo de las fotos los aplica el propio Supabase. El proyecto real rechazó un PNG, un archivo de 600 KB y una foto sin reporte.

---

## Otras situaciones que se probaron

- **Cuando no hay datos, dice «Sin datos». Nunca «Normal».** También con datos viejos o incompletos.
- **Si algo se cae, la página lo dice** y lo demás sigue funcionando: el mapa, los ríos, el mar, el clima, `datos.json`, Supabase y las fotos, uno por uno.
- **Con mala señal,** cada sección dice «Cargando…» y el botón del 911 se puede tocar desde el primer momento.
- **Errores de escritura en `datos.json`:** avisa cuál es el dato malo. Un umbral mal escrito no apaga las alertas.
- **Abuso:** campo trampa, espera de 60 segundos, claves secretas pegadas donde no van y código escrito en los formularios.
- **Hora:** siempre la de Ecuador, aunque el celular esté en otro país.
- **Alertas:** borra los celulares que ya no existen, envía en lotes de 50, insiste si el servicio está ocupado y no da por avisado lo que no pudo enviar.
- **Peso:** la primera carga son 195 KB comprimidos, contando los ríos y los nombres de las calles. El límite era 250.
- **Velocidad:** en un celular cuatro veces más lento que esta computadora, y sin contar la señal, los niveles salen en 0,9 segundos y el mapa en 1,3.
- **Accesibilidad:** contraste AA de día y de noche, botones de 44 px, etiquetas en todos los campos y títulos en orden. Sobre la portada, que cambia con la hora, el contraste se midió punto por punto en 14 casos: noche, amanecer, mediodía, atardecer y lluvia.

## Probado con servicios reales

| Servicio | Qué se hizo | Resultado |
|---|---|---|
| Open-Meteo, mar y clima | Se abrió la página y se corrió `--simular`, el 24 de diciembre de 2026 | Datos completos y sin errores |
| Overpass y OpenStreetMap | Se cargaron los ríos y el mapa reales | 27 tramos y el mapa completo |
| Avisos de Google y de Microsoft | Se activaron las alertas en Chrome y en Edge, en una computadora, y se enviaron con claves de prueba | Llegaron. Al desactivarlas, Chrome salió de la lista en el siguiente envío; Edge tardó cerca de un minuto en informar la baja |
| Abrir sin conexión en WebKit y en Firefox | Se abrió la página con el mar, el clima, los ríos y el mapa reales, se apagó el servidor de la página y se abrió otra vez | Abre completa y dice de qué hora son los datos |
| Envío de fotos desde WebKit y Firefox | Se enviaron de verdad a un servidor de esta computadora: directo, después de esperar sin señal y en modo privado | Llegan completas y sin datos ocultos |
| Supabase, la base | Se ejecutó `supabase.sql` en el proyecto real y se revisó cómo quedó | Las tablas con candado, y la carpeta de fotos con sus límites |
| Supabase, los canales | Con la clave pública, sin ser moderador, se intentó dibujar un canal, publicarlo, cambiarlo y borrarlo | No permitió nada de eso. Falta dibujar y publicar uno desde el panel |
| Supabase, el freno por conexión | Se intentó hacerse pasar por otra conexión de cinco maneras | No se puede: la base usa la dirección que pone la puerta de entrada de Supabase |
| Supabase, mucha gente a la vez | 600 lecturas, 40 al mismo tiempo: lo que piden unas 200 personas al abrir la página | Todas respondieron, en 3 segundos. La mitad tardó menos de 0,2 s y la peor 0,7 s |
| Supabase, los reportes | Se envió un reporte con una foto de 2400 px desde el motor de Android y se abrió la página en el del iPhone, donde también se votó | Se ve en la lista y en el mapa. La foto quedó en 173 KB, mide 960×1280 y no lleva datos ocultos. Al repetir el voto, la base lo rechaza |
| Supabase, el panel | Se pidió el enlace con un correo real, se dio el permiso con las líneas que muestra el panel y se tocó Falso en el reporte de prueba | El enlace llegó y abrió el panel. El reporte salió de la página y su foto se borró |
| Supabase, los candados | Con la clave pública se intentó cambiar y borrar el reporte, tocar la emergencia, aprobar un negocio, y borrar y cambiar la foto. También ver quién votó, los moderadores y los celulares con alertas | No permitió nada de eso |
| GitHub Pages | Se abrió la página publicada en el motor de Android y en el del iPhone. En el de Android, también sin señal | Abre completa, con HTTPS y sin errores |
| GitHub Actions | Se ejecutó la revisión de alertas con Supabase conectado, a mano y en su horario | Todos los pasos en verde. Guarda los niveles y la copia del pronóstico que usa la página si Open-Meteo falla |

El 29 de diciembre de 2026 se puso la llave del paso 4.4 del [README](README.md) y la revisión de las 16:30 salió sola, a la hora en punto. Antes, con el horario de GitHub, salían entre 3 y 6 al día.

**Falta ver una alerta en un celular.** Se enviaron dos pruebas al único celular suscrito: Google las aceptó, pero la primera no se vio en la pantalla y la segunda está sin confirmar.

---

## Lo que falta probar con datos reales

Hazlo en este orden, a medida que sigues el [README](README.md):

| | Qué | Cómo | Debe pasar |
|---|---|---|---|
| 1 | Celular barato, con datos móviles | Abre la página recién publicada (paso 1) | Carga en pocos segundos, se desliza sin trabarse y se lee bien bajo el sol |
| 2 | Sin señal | Ábrela una vez, pon el modo avión y ábrela otra vez | Abre con los últimos datos y dice «sin conexión» |
| 3 | Reporte con foto | Envía uno desde un celular, con la cámara | Se ve en otro celular, con la foto |
| 4 | Reporte sin señal | En modo avión, envía un reporte con foto. Después quita el modo avión | Se envía solo y lo avisa |
| 5 | Votos | Vota por el mismo reporte desde dos celulares | Cada celular vota una sola vez |
| 6 | Panel | Paso 6. Prueba Resuelto, Aprobar y la emergencia | El cambio se ve en la página pública |
| 7 | Correos con Gmail | Paso 6, «Correos para los moderadores» | El enlace le llega a alguien que no está en tu Supabase |
| 8 | Revisión automática | Paso 4.3 | Sale en verde en **Actions**, y después hay una cada media hora |
| 9 | Alerta en un Android | Paso 4.3, con la página cerrada y el celular bloqueado | Llega. Al tocarla se abre la página |
| 10 | Alerta en un iPhone con iOS 16.4 o más nuevo | Igual, con la página en la pantalla de inicio | Llega. Al tocarla se abre la página |
| 11 | Telegram | Pasos 5 y 4.3 | El mensaje sale en el canal |
| 12 | Umbrales | Paso 9 | Pescadores, Capitanía y Gestión de Riesgos están de acuerdo |
| 13 | Alguien que no la conoce | Dale la página en tu celular y pídele que reporte una calle. No le expliques nada: solo mira | Lo logra sin ayuda. Si se traba, anota en qué pantalla |

---

## Fallos encontrados y corregidos

Quedan anotados porque cada uno podía hacer daño sin que nadie lo notara:

- Una fecha mal escrita en `datos.json` escondía un corte, y la página decía «Sin cortes publicados». Ahora avisa cuál es.
- Un umbral mal escrito (`25` en lugar de `2.5`) apagaba las alertas del mar. Ahora se usan los valores iniciales y se avisa.
- Con la latitud y la longitud cambiadas, «Cómo llegar» mandaba a la gente a otra parte del mundo. Ahora ese botón no sale y se avisa.
- Si cambiaba la clave de las alertas, los celulares ya anotados dejaban de recibirlas. Ahora se anotan de nuevo al abrir la página.
- Un reporte podía nombrar la foto de otro reporte. Ahora la base lo rechaza.
- En Firefox, la foto de un reporte que esperó sin señal llegaba vacía, y la página decía «Listo». En el motor del iPhone, en modo privado, ese reporte ni siquiera se podía guardar. Ahora la foto se guarda en el celular byte por byte, y no como archivo (Blob), que es lo que fallaba.
- Sin conexión, Firefox respondía con su propia copia y la página decía «Actualizado hoy» con datos viejos. Ahora se le prohíbe usar esa copia.
- Si el almacén del celular fallaba, el formulario se quedaba en «Enviando…». Ahora lo dice y no borra lo escrito.
- Mientras cargaba, la página decía «Falta una parte de los datos» cuando todavía venía en camino.
- Votar desde la ventana del mapa la cerraba y marcaba un lugar en el formulario.
- En celulares lentos, al tocar una alerta la página se pasaba de la sección.
- Nada decía que el mapa se podía tocar: parecía que solo servía la ubicación propia. Ahora lo enseñan un dedo, tres dibujos y el botón que sale al tocar una calle.
- Al tocar una calle junto a una quebrada solo salía el nombre de la quebrada. Ahora ahí mismo se puede reportar.
- Al tocar un reporte de la lista, a veces su ventana quedaba cortada por el borde del mapa.
- En Firefox y en Safari, preparar el mar de la portada trababa la página hasta 2 segundos al abrir. Ahora se prepara aparte.
- Con unas seis personas entrando a la vez desde la misma conexión, el servicio gratis de los ríos (Overpass) respondía con errores. Ahora los ríos vienen con la página.
- GitHub se saltaba casi todas las revisiones de alertas: de 48 al día hacía unas 5, con pausas de hasta 11 horas. Ahora también las puede pedir Supabase.
- En una pantalla mediana, las tarjetas del mar y de la lluvia salían cortadas. En el celular, el botón de reportar tapaba textos y hasta «Llamar al 911».
- Con un sol fuerte, la portada mostraba lluvia. El pronóstico decía «garúa», algo que repite en la mitad de las horas, y la página no miraba nada más. Ahora también mira cuánto sol llega al suelo y cuántas nubes hay. Los niveles no cambian: salen de los milímetros de 24 horas.

## Cómo repetir las pruebas

La preparación está en el [README](README.md#para-quien-sabe-programar). Después, desde la carpeta `pruebas`:

| Comando | Qué prueba |
|---|---|
| `npm test` | Todo, con la página en Chromium |
| `npm run otros` | La página en WebKit y en Firefox |
| `npm run pagina` | Solo la página, el panel y la presentación, en Chromium |
| `npm run base` | Solo la base de datos |
| `npm run alertas` | Solo el programa de alertas |
| `npm run capturas` | No prueba: vuelve a tomar las capturas |

Para una sola fase: `npx playwright test fase-c`. Corre siempre `npm test` antes de publicar un cambio en el código. Después de editar `datos.json` no hace falta: la página misma avisa si algo quedó mal escrito.
