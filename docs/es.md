# Vodafone Station

Siga su **Vodafone Station** en Gladys Assistant: quién está en casa, el estado de Internet, los
dispositivos conectados, un aviso cuando un dispositivo nunca visto se une a su red, y el reinicio
del router desde una escena. Todo se queda en su red local: la integración lee la interfaz web del
router, como su navegador, sin ninguna nube.

Desarrollada sin el hardware: sus comentarios son bienvenidos, en
[las issues del proyecto](https://github.com/guim31/gladys-vodafone-station/issues). Esta
integración no está afiliada a Vodafone.

## Presentación

- **Presencia**: cada dispositivo que elija (un teléfono, un portátil, un NAS por cable) se
  convierte en un sensor de presencia, presente mientras la Vodafone Station lo ve conectado, por
  Wi-Fi o por cable.
- **El router**: Internet conectado, cuánto tiempo lleva encendido el router, los dispositivos
  conectados, el firmware.
- **Nuevos dispositivos**: un disparador de escena cuando el router muestra un dispositivo que no
  conocía.
- **Escenas**: ha llegado o se ha ido un dispositivo seguido, un nuevo dispositivo, Internet cortado
  y restablecido; una acción que lee el router de inmediato, y otra que lo reinicia.
- **Widgets**: la Vodafone Station, y los dispositivos en casa.

## Requisitos

- Una **Vodafone Station** con interfaz web **Sercomm** (Vodafone Station Revolution, Power Station,
  Wi-Fi 6 Station, en DSL o fibra, sobre todo en Italia, España y Portugal) o **Technicolor** (las
  estaciones de cable, como la CGA4233 en Alemania). La UltraHub y las estaciones Homeware aún no
  son compatibles.
- El **nombre de usuario** y la **contraseña** de la interfaz web, a menudo en la etiqueta del
  router.
- Gladys Assistant 5.1 o posterior, en la misma red local que el router.

## Configuración

- **Dirección de la Vodafone Station**: `192.168.1.1` (por defecto), `192.168.0.1` en las
  estaciones de cable, o la dirección de su router, con `:port` si hace falta. Se prueba primero
  HTTPS (con el certificado autofirmado del router, aceptado como se le pide a su navegador), luego
  HTTP. Escriba `https://` o `http://` para imponer uno.
- **Nombre de usuario**: `admin` en la mayoría de las estaciones (por defecto), `vodafone` en
  algunas.
- **Contraseña**: la contraseña de la interfaz web. Cada lectura la necesita.
- **Interfaz web**: Automática (por defecto), Sercomm o Technicolor. Automática pregunta al router
  cuál es.
- **Intervalo de actualización**: de 30 segundos a 5 minutos (1 minuto por defecto).
- **Retardo de salida (minutos)**: un dispositivo que ya no se ve solo cuenta como ausente tras este
  retardo (5 minutos por defecto, de 0 a 60).
- **Idioma de los nombres**: idioma de los nombres de dispositivos y funciones (francés por
  defecto), fijados cuando se añade un dispositivo a Gladys.

## Dispositivos

Abra la pestaña **Descubrir** de la integración: primero aparece la Vodafone Station, luego los
dispositivos que conoce, los seguidos primero, luego los que tienen nombre, luego los vistos más
recientemente (250 como máximo).

### La Vodafone Station

Nombrada según su modelo («Vodafone Station (RHG3006)»), con las funciones que expone el router:

| Función                     | Significado                                      |
| --------------------------- | ------------------------------------------------ |
| Internet conectado          | 1 mientras el router está en línea               |
| Router encendido desde hace | horas desde el arranque del router               |
| Dispositivos conectados     | dispositivos conectados al router (Wi-Fi, cable) |
| Versión del firmware        | la versión de software del router                |

En una estación Sercomm, Internet está conectado mientras el router tiene una dirección de Internet
(en la línea o en la llave Internet Vodafone de respaldo). En una Technicolor, sigue el estado WAN
que da el router. Ninguna función es controlable.

### Dispositivos de la red (presencia)

Cada dispositivo añadido recibe una función, **Presencia**: 1 mientras la Vodafone Station lo ve
conectado, 0 cuando no se ha visto durante el retardo de salida. Un teléfono en reposo deja el
Wi-Fi unos minutos: mantenga un retardo de unos minutos. Cuando el router no se puede leer, las
presencias no cambian.

## Widgets

- **Vodafone Station**: dispositivos conectados, el estado de Internet, el tiempo desde el arranque
  del router y el firmware. Ajustes: Mostrar los dispositivos conectados, Mostrar tiempo y firmware.
  No hay botón de reinicio: un toque en un panel no debe cortar Internet en casa.
- **Dispositivos en casa**: los dispositivos seguidos con el nombre que les dio en Gladys, los
  presentes primero, y desde cuándo se fue un dispositivo ausente. Ajuste: todos los dispositivos
  seguidos, o solo los presentes.

## Disparadores de escena

- **Ha llegado un dispositivo seguido**: uno de los dispositivos añadidos a Gladys vuelve a estar
  conectado. Variables: dispositivo, nombre del dispositivo, dirección MAC, dirección IP.
- **Se ha ido un dispositivo seguido**: uno de los dispositivos añadidos a Gladys no se ha visto
  durante el retardo de salida. Mismas variables.
- **Un nuevo dispositivo se ha unido a la red**: el router muestra un dispositivo que no mostraba
  desde el inicio de la integración (una visita, un dispositivo desconocido). Variables: nombre del
  dispositivo, dirección MAC, dirección IP.
- **Internet cortado**: la Vodafone Station pierde su conexión a Internet.
- **Internet restablecido**: la Vodafone Station vuelve a estar en línea. Variable: duración del
  corte (minutos).

No se dispara ningún evento en la primera lectura tras un arranque, solo ante un cambio.

## Acciones de escena

- **Leer la Vodafone Station ahora**: lee el router de inmediato y pasa a los siguientes pasos de la
  escena tres valores: Internet conectado (sí o no), Dispositivos conectados, Dispositivos seguidos
  presentes. Un router que no responde se muestra en rojo.
- **Reiniciar la Vodafone Station**: reinicia el router. Internet, Wi-Fi y teléfono se cortan unos
  minutos. Un rechazo se muestra en rojo.

## Acciones de configuración

- **Probar la conexión**: vuelve a iniciar sesión en la Vodafone Station y la lee, luego muestra el
  modelo, la interfaz web, el firmware, Internet y el número de dispositivos. Un fallo se muestra en
  rojo con su motivo.

## Ejemplos de escenas

- «Cuando **Se ha ido un dispositivo seguido** y no hay nadie presente, apagar las luces.»
- «Cuando **Un nuevo dispositivo se ha unido a la red**, enviarme su nombre y su dirección MAC.»
- «Cuando **Internet cortado**, esperar 15 minutos, luego **Leer la Vodafone Station ahora**: si
  Internet sigue sin estar conectado, **Reiniciar la Vodafone Station**.»

## Uso de la red

La integración habla con la interfaz web del router, como su navegador. Inicia sesión una vez (con
la contraseña cifrada como lo hace la interfaz web, nunca enviada en claro), mantiene la sesión
entre lecturas y vuelve a iniciarla cuando el router la cierra. Cada lectura pide dos o tres
páginas pequeñas: los dispositivos y el estado del router. Tras una contraseña rechazada espera una
hora antes de volver a intentarlo: el router puede bloquear los accesos tras unas contraseñas
erróneas. Nada sale a Internet.

La Vodafone Station solo admite **una sesión a la vez** en su interfaz web. Cuando usted inicia
sesión con su navegador, la integración ve el router ocupado, espera unos minutos y vuelve a
intentarlo; nunca cierra su sesión. Si su navegador dice que alguien ya ha iniciado sesión, vuelva a
intentarlo unos minutos más tarde, o elija un intervalo de actualización más largo.

## Solución de problemas

- **La Vodafone Station no responde en esta dirección**: compruebe la dirección (`192.168.1.1`, o
  `192.168.0.1` en una estación de cable).
- **No hay interfaz web de Vodafone Station (Sercomm o Technicolor) en esta dirección**: otro
  dispositivo responde ahí, o su estación tiene otra interfaz web (UltraHub, Homeware), aún no
  compatible. Si eligió Sercomm o Technicolor, pruebe Automática.
- **Usuario o contraseña rechazados por la Vodafone Station**: compruébelos en la interfaz web.
  Tras un rechazo, la integración espera una hora antes de volver a intentarlo; guardar la
  configuración o «Probar la conexión» lo intenta de inmediato.
- **Alguien ha iniciado sesión en la interfaz web**: cierre la sesión de la interfaz web en su
  navegador; la integración lo vuelve a intentar unos minutos más tarde.

`LOG_LEVEL=debug` muestra cada lectura en los registros de la integración; nunca la contraseña.

## Límites

- Desarrollada y probada sin el hardware, contra una simulación de ambas interfaces web construida
  a partir de la biblioteca aiovodafone (citada en el README): a confirmar en un router real.
- El estado de Internet de una estación Technicolor depende del estado WAN que da su firmware: un
  valor que la integración no entiende deja la función fuera.
- La presencia sigue la lista de dispositivos del router: un teléfono con una dirección MAC
  aleatoria por red aparece con esa dirección.
- Sin interruptor Wi-Fi, sin teléfono, sin datos DOCSIS; UltraHub y estaciones Homeware no
  compatibles.
