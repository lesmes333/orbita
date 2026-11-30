<p align="center"><img src="assets/logo.svg" width="88" alt="Logo de Órbita"></p>

<h1 align="center">Órbita</h1>

<p align="center"><b>Descubre quién no te sigue en Instagram y quién te ha dejado de seguir.</b><br>Creado por <b>Luisber</b></p>

![Pantalla de inicio de Órbita](assets/captura-inicio.jpg)

## Qué es

Órbita es una herramienta gratuita que se abre encima de Instagram, en tu ordenador, y te enseña:

| Lo que quieres saber | Dónde lo ves |
| --- | --- |
| A quién sigues que no te sigue de vuelta | **No te siguen** |
| Quién te ha dejado de seguir | **Te dejaron de seguir** |
| Quién te ha empezado a seguir | **Nuevos seguidores** |
| Quién te sigue y tú no | **No sigues de vuelta** |
| Con quién os seguís mutuamente | **Mutuos** |

Además puedes **dejar de seguir a varias cuentas de una vez**, sin ir una por una.

**No se instala nada, no te pide la contraseña y no envía tus datos a nadie.** Funciona con la sesión de Instagram que ya tienes abierta y todo se queda guardado en tu navegador.

## Qué necesitas

| | |
| --- | --- |
| Un ordenador | Windows, Mac o Linux |
| Un navegador | Chrome, Edge, Brave o Firefox |
| Tu cuenta de Instagram | Con la sesión iniciada en ese navegador |

### ¿Y desde el móvil?

**No se puede.** Órbita se pega en una parte del navegador llamada "consola", y los navegadores del móvil (Chrome, Safari) no la tienen. La app de Instagram tampoco sirve.

Lo que sí puedes hacer: usar Órbita en el ordenador con tu misma cuenta. Lo que dejes de seguir desde el ordenador se aplica a tu cuenta, así que lo verás igual en el móvil.

## Cómo usarlo, paso a paso

**1. Abre Instagram en el ordenador**

Entra en [instagram.com](https://www.instagram.com) e inicia sesión como siempre.

**2. Copia el código de Órbita**

Abre el archivo [`orbita.js`](orbita.js), pulsa el botón de copiar (el icono de dos cuadrados, arriba a la derecha del código) y ya lo tienes copiado.

**3. Abre la consola del navegador**

Vuelve a la pestaña de Instagram y pulsa esta combinación de teclas:

| Tu ordenador | Teclas |
| --- | --- |
| Windows o Linux | `F12`, o bien `Ctrl` + `Mayús` + `J` |
| Mac | `Cmd` + `Opción` + `J` |

Se abrirá un panel. Arriba tiene varias pestañas: elige la que pone **Console** (o **Consola**).

**4. Pega el código y pulsa Enter**

Haz clic en la zona de escribir de la consola, pega con `Ctrl` + `V` (en Mac, `Cmd` + `V`) y pulsa `Enter`.

> **Si no te deja pegar:** Chrome protege la consola la primera vez. Escribe a mano `allow pasting`, pulsa `Enter` y vuelve a pegar el código.

**5. Pulsa "Iniciar escaneo"**

Órbita aparece ocupando toda la pantalla. Pulsa **Iniciar escaneo** y espera. Puede tardar unos minutos si sigues a mucha gente o tienes muchos seguidores; verás el porcentaje avanzar.

![Escaneo en marcha](assets/captura-escaneo.jpg)

Ya puedes cerrar el panel de la consola, no hace falta tenerlo abierto.

## Cómo se ve

Al terminar el escaneo verás el **Resumen**: qué porcentaje de la gente que sigues te sigue de vuelta y un número por cada lista. Pulsa cualquier tarjeta para abrir esa lista.

![Resumen de Órbita](assets/captura-resumen.jpg)

Dentro de cada lista:

![Listas de Órbita](assets/captura-listas.jpg)

- **A la izquierda**, las listas. El número indica cuántas cuentas hay en cada una.
- **En el centro**, las cuentas. Haz clic en una para marcarla.
- **Arriba**, el buscador, el orden y los botones para copiar o descargar la lista.
- **La barra de letras** sirve para saltar a una inicial. Primero van los símbolos, luego los números y después de la A a la Z.

### Ordenar y buscar

| Quiero... | Cómo |
| --- | --- |
| Ordenar por usuario o por nombre | Desplegable de arriba a la derecha |
| Ver solo las cuentas que empiezan por una letra | Pulsa esa letra en la barra |
| Buscar a alguien | Escribe en el buscador; no importan mayúsculas ni acentos |
| Ocultar verificadas, privadas o sin foto | Casillas de "Mostrar", a la izquierda |
| Marcar muchas seguidas | Marca la primera y, con `Mayús` pulsada, la última |

## Dejar de seguir a varias cuentas

1. Marca las cuentas que quieras en la lista **No te siguen**.
2. Pulsa el botón rojo **Dejar de seguir**, abajo a la derecha.
3. Revisa la lista que te enseña y confirma.

![Cola de unfollow](assets/captura-cola.jpg)

A partir de ahí Órbita lo hace solo. Deja la pestaña abierta y no cierres el navegador.

El título de la pestaña muestra por dónde va (por ejemplo "12/63 · Órbita"), así puedes seguirlo mientras haces otra cosa.

Si la detienes a medias, verás arriba del registro las cuentas que **quedaron pendientes**, con un botón para **continuar con ellas** y otro para copiarlas. Pulsa cualquiera de los contadores (Correctos, Fallidos, Omitidas, Pendientes) para ver solo esas.

### "Se ha quedado parado": las pausas son normales

Órbita **va despacio a propósito**. Si dejara de seguir a mucha gente de golpe, Instagram lo detectaría y podría bloquearte la cuenta unas horas.

Por eso espera unos segundos entre cada cuenta y hace **una pausa larga cada 5** (3 minutos y medio con el ritmo normal). Durante esa pausa verás una cuenta atrás: no está bloqueado, continúa solo cuando llega a cero.

| Ritmo | Entre cada cuenta | Pausa larga cada 5 | Máximo en 24 horas |
| --- | --- | --- | --- |
| Seguro | 7 segundos | 7 minutos | 150 |
| Equilibrado (por defecto) | 4 segundos | 3 minutos y medio | 250 |
| Rápido | 2,5 segundos | 1 minuto y medio | 400 |

El máximo en 24 horas existe porque Instagram vigila cuántas cuentas dejas de seguir al día: si te pasas, bloquea la acción durante horas o días. Al llegar al máximo, Órbita se detiene y puedes continuar al día siguiente.

Puedes cambiar el ritmo y el máximo en **Ajustes** (el botón de los tres deslizadores, arriba a la derecha). Cuanto más rápido, más riesgo de bloqueo.

### Proteger cuentas: la lista blanca

Pulsa la **estrella** de una cuenta para protegerla. Las cuentas protegidas nunca se dejan de seguir, aunque las marques por error. Las ves todas en la lista **Lista blanca**.

### Comprobaciones de seguridad

Justo antes de dejar de seguir a cada cuenta, Órbita vuelve a mirar en Instagram. Si esa persona **te ha empezado a seguir** mientras tanto, o la has protegido, **la salta** y lo indica como "Omitida".

## Preguntas frecuentes

**¿Tengo que dar mi contraseña?**
No. Órbita usa la sesión que ya tienes abierta en el navegador. Nunca te la pide ni la ve.

**¿Mis datos van a algún sitio?**
No. Todo se guarda en tu propio navegador. Órbita solo se comunica con Instagram.

**"Te dejaron de seguir" me sale vacío.**
Es normal la primera vez. Instagram no guarda ese dato, así que Órbita lo averigua comparando un escaneo con el anterior. A partir del segundo escaneo empezará a mostrarte quién se ha ido.

**He recargado la página y Órbita ha desaparecido.**
Hay que volver a pegar el código cada vez que recargas Instagram. Tus listas, tu lista blanca y tu historial siguen guardados.

**He cerrado Órbita con la X, ¿cómo vuelvo?**
Queda un botón verde flotante, **Órbita**, abajo a la derecha de Instagram. Púlsalo.

**El número de seguidos no coincide con el de mi perfil.**
Órbita muestra las mismas cifras que ves en tu perfil. Si alguna vez la lista que devuelve Instagram se queda corta, Órbita lo avisa en pantalla.

**Me sale un aviso de que el escaneo no es fiable.**
Instagram a veces devuelve las listas incompletas. Órbita lo detecta, no guarda ese escaneo y te pide repetirlo más tarde, para no enseñarte datos falsos.

**Instagram me ha bloqueado la acción.**
Órbita se detiene sola y no deja reintentar hasta pasadas unas horas. Espera, y la próxima vez usa el ritmo **Seguro** con menos cuentas.

**¿Sigue funcionando si el ordenador entra en reposo?**
No. En reposo el ordenador lo detiene todo, también el navegador. Al despertarlo, Órbita continúa sola por donde iba. Para colas largas, desactiva la suspensión mientras trabaja: en Windows, Configuración → Sistema → Energía → "Poner el dispositivo en suspensión" → Nunca; en Mac, Ajustes del Sistema → Batería (o Pantalla de bloqueo) y evita que entre en reposo. Que se apague solo la pantalla no afecta.

**¿Puedo usar otras pestañas mientras tanto?**
Sí, pero el navegador ralentiza las pestañas que no se ven y la cola irá más lenta. Lo más rápido es dejar Instagram en su propia ventana, a la vista.

**¿Está en inglés?**
Sí. Pulsa el botón **ES** de arriba a la derecha para cambiar a inglés.

## Aviso importante

Instagram no permite usar herramientas automáticas, y esto lo es. Usarla tiene riesgo: Instagram puede bloquear temporalmente algunas acciones de tu cuenta o tomar otras medidas.

Para reducirlo: empieza con pocas cuentas, usa el ritmo **Seguro** y no la uses a diario. **Úsala bajo tu responsabilidad y solo en tu propia cuenta.**

Órbita no está afiliada a Instagram ni a Meta.

---

<details>
<summary><b>Detalles técnicos</b> (para quien quiera saber cómo funciona por dentro)</summary>

### Fiabilidad del escaneo

Un escaneo no se guarda en el historial, y lo avisa en pantalla, si:

- Instagram devuelve una cantidad de seguidores que no cuadra con tu perfil (más de un 2 % de diferencia; un 6 % si el perfil muestra la cifra abreviada, como `12,3 mil`).
- No se pueden leer los contadores del perfil.
- Faltan de golpe más del 10 % de los seguidores del escaneo anterior, lo que casi siempre es una lista truncada.

Instagram reordena la lista de seguidos entre una petición y la siguiente, así que una sola pasada trae cuentas repetidas y deja huecos (en una prueba real, una sola pasada devolvió en torno al 89 % de las cuentas; con tres se llegó al 95 %). Órbita la recorre hasta cuatro veces, con páginas de 200, uniendo los resultados hasta que cuadra con el perfil o hasta que una pasada ya casi no aporta cuentas nuevas. Si aun así queda por debajo, "No sigues de vuelta" y "Mutuos" se muestran con un aviso; solo se ocultan si el escaneo se interrumpió.

El historial se guarda en una sola transacción con número de versión: si otra pestaña lo borra o lo actualiza mientras escaneas, el escaneo no pisa esos datos. Dejar de seguir a alguien no modifica el escaneo guardado.

### La cola de unfollow

Antes de cada envío se comprueba que la cuenta activa es la del escaneo, que la cuenta no está en la lista blanca y, buscándola por ID en tus propias listas, que la sigues y que no te sigue. Si la búsqueda no es concluyente la cuenta se omite; si falla dos veces seguidas la cola se detiene. Nunca se envía un unfollow sin verificar.

La cola se para sola si Instagram bloquea o limita la acción (enfriamiento de 2 h que se duplica hasta 24 h), si la sesión caduca o cambia la cuenta, tras tres fallos seguidos, al alcanzar el límite de 24 h o si ya hay otra cola en otra pestaña. El límite es una ventana móvil de 24 h por cuenta y el cupo se reserva antes de enviar cada petición.

### Dónde se guardan los datos

Todo queda en el navegador, en el origen `www.instagram.com`:

- `localStorage`: lista blanca, ajustes, idioma, orden y filtros, registro de unfollows de las últimas 24 h y enfriamientos.
- `IndexedDB` (base `iu2`): último escaneo y registro de quién te dejó de seguir, por cuenta.

Las claves conservan el prefijo `iu` de la versión anterior (*Instagram Unfollowers*) para que actualizar no borre nada. Al estar en el origen de Instagram, el propio código de Instagram podría leer esos datos. La lista blanca es común a todas las cuentas que uses en ese navegador. Las listas exportadas contienen nombres de usuario e IDs: trátalas como datos personales.

### Endpoints de Instagram

Órbita usa los endpoints web privados de Instagram, que pueden cambiar sin aviso. Estado comprobado en la web real el 30 de noviembre de 2026:

| Para qué | Qué se usa | Estado |
| --- | --- | --- |
| Listas de seguidores y seguidos | `/api/v1/friendships/{id}/followers/` y `/following/` | Funciona; `following` devuelve repetidos y huecos |
| Comprobación previa de cada cuenta | Las mismas listas con `?query=usuario`, comparando por ID | Funciona |
| Contadores del perfil | La misma consulta que usa la web para pintar el perfil (`PolarisProfilePageContentQuery`) | Funciona, cifras exactas. La descripción de la página del perfil queda solo como respaldo: Instagram la actualiza con retraso y puede venir inflada |
| Dejar de seguir | `/api/v1/friendships/destroy/{id}/` | Funciona |
| — | `friendships/show`, `show_many`, `users/{id}/info`, `users/web_profile_info` | No disponibles en la web |

### Desarrollo

`demo.html` carga el script con datos ficticios y esperas aceleradas, sin tocar Instagram:

```powershell
py -m http.server 8765
```

y abre <http://localhost:8765/demo.html>. En la demo, una de cada siete cuentas "empieza a seguirte" después del escaneo y una de cada trece falla, para ver las omisiones y los reintentos.

El script es un único archivo sin dependencias ni compilación. No hay tests automáticos en esta rama.

Pendiente: escaneo reanudable para cuentas muy grandes y lista virtualizada.

</details>

## Créditos

Creado por **Luisber** · Luisb3r Studio.
