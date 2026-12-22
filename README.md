<picture>
<source media="(max-width: 600px)" srcset="./assets/portada-movil.svg"/>
<img src="./assets/portada.svg" width="100%" alt="Órbita. Quién no te sigue en Instagram y quién se ha ido."/>
</picture>

Órbita se abre encima de Instagram, en tu ordenador, y convierte tus seguidores en un mapa. Tú estás en el centro. Cerca giran las cuentas con las que os seguís los dos; lejos, las que no te siguen.

**Gratis. Sin instalar nada. Sin darle tu contraseña. Tus datos no salen de tu navegador.**

[Empezar](#empezar) &nbsp; [Qué te enseña](#qué-te-enseña) &nbsp; [Dejar de seguir](#dejar-de-seguir-sin-prisas) &nbsp; [Dudas](#dudas) &nbsp; [Riesgos](#antes-de-usarla)

![Resumen de Órbita: el mapa con tus cuentas y el recuento de cada lista](assets/orbita-resumen.jpg)

## Empezar

Necesitas un ordenador con Chrome, Edge, Brave o Firefox. En el móvil no funciona, pero lo que hagas desde el ordenador se verá igual en tu móvil.

1. **Abre [instagram.com](https://www.instagram.com)** e inicia sesión como siempre.
2. **Copia el código.** Abre [`orbita.js`](orbita.js) y pulsa el icono de copiar, arriba a la derecha del código.
3. **Abre la consola** en la pestaña de Instagram:

   | Ordenador | Teclas |
   | --- | --- |
   | Windows o Linux | `F12`, o `Ctrl` + `Mayús` + `J` |
   | Mac | `Cmd` + `Opción` + `J` |

   Si ves varias pestañas, elige **Consola** (o **Console**).
4. **Pega el código y pulsa `Enter`.** Si Chrome no te deja pegar, escribe a mano `allow pasting`, pulsa `Enter` y pega otra vez.
5. **Pulsa "Iniciar escaneo".** Tarda unos minutos. Ya puedes cerrar la consola.

![Pantalla de inicio de Órbita con el botón Iniciar escaneo](assets/orbita-inicio.jpg)

> [!WARNING]
> Pegar código en la consola da acceso a tu cuenta. Hazlo solo con código en el que confíes y cópialo siempre de este repositorio.

![Escaneo en marcha: tus cuentas van entrando en órbita](assets/orbita-escaneo.jpg)

## Qué te enseña

| Lista | Quién está |
| --- | --- |
| **No te siguen** | Las sigues y no te siguen. Es el anillo exterior |
| **No sigues de vuelta** | Te siguen y tú no. Es el anillo del medio |
| **Mutuos** | Os seguís los dos. Es el anillo interior |
| **Te dejaron de seguir** | Se han ido desde que usas Órbita |
| **Nuevos seguidores** | Han llegado desde el escaneo anterior |
| **Lista blanca** | Las que has protegido con la estrella |
| **Dejaste de seguir** | Las que has quitado con Órbita, con su fecha |

Cada lista tiene su color en toda la herramienta. En el mapa, pasa el ratón para pararlo y pulsa una cuenta para encontrarla.

Si escaneas de vez en cuando, verás también cómo cambian tus seguidores:

![Evolución de seguidores y quién ha llegado o se ha ido](assets/orbita-evolucion.jpg)

Puedes buscar, ordenar, filtrar y descargar cada lista en CSV o JSON.

**Para ir rápido, marca letras enteras.** Cada letra, los números y los símbolos tienen su casilla: púlsala para marcar todo el grupo y luego desmarca a quien quieras conservar.

![Lista de cuentas que no te siguen](assets/orbita-listas.jpg)

<details>
<summary><b>Atajos de teclado</b></summary>
<br>

| Tecla | Qué hace |
| --- | --- |
| `/` | Buscar |
| `1` a `8` | Cambiar de lista |
| `Ctrl` + `A` | Marcar o desmarcar todo |
| `Mayús` + clic | Marcar un tramo entero |
| `Esc` | Quitar la selección |
| `?` | Ver los atajos |

</details>

## Dejar de seguir, sin prisas

Marca las cuentas, pulsa **Dejar de seguir**, revisa la lista y confirma. Órbita las va quitando de una en una mientras haces otra cosa.

![Cola en marcha: cada cuenta que dejas de seguir sale de la órbita](assets/orbita-cola.jpg)

**Va despacio a propósito.** Si quitaras muchas de golpe, Instagram podría bloquearte la acción durante horas. Por eso hace una pausa larga cada 5 cuentas. Verás la cuenta atrás y seguirá sola.

| Ritmo | Entre cuentas | Pausa cada 5 | Máximo en 24 horas |
| --- | --- | --- | --- |
| Seguro | 7 segundos | 7 minutos | 150 |
| Equilibrado, el normal | 4 segundos | 3 minutos y medio | 250 |
| Rápido | 2,5 segundos | 1 minuto y medio | 400 |

**Comprueba antes de actuar.** Justo antes de quitar a alguien vuelve a mirar en Instagram. Si ahora te sigue o está en tu lista blanca, se la salta.

**No pierdes lo que falta.** Si recargas, se corta internet o llegas al máximo del día, las cuentas pendientes se guardan 7 días. Un escaneo a medias se puede continuar durante 3 horas.

## Dudas

<details>
<summary><b>"Te dejaron de seguir" sale vacío</b></summary>
<br>

Es normal la primera vez. Instagram no guarda ese dato, así que Órbita compara cada escaneo con el anterior. Lo verás a partir del segundo.
</details>

<details>
<summary><b>He recargado Instagram y Órbita ha desaparecido</b></summary>
<br>

Pega el código otra vez. Tus listas, tu historial y lo que dejaras a medias siguen guardados.
</details>

<details>
<summary><b>He cerrado Órbita con la X</b></summary>
<br>

Queda un botón con su nombre abajo a la derecha de Instagram. Púlsalo y vuelve.
</details>

<details>
<summary><b>Me avisa de que el escaneo no es fiable</b></summary>
<br>

A veces Instagram devuelve las listas incompletas. Órbita lo detecta y no guarda ese escaneo, para no enseñarte datos falsos. Repítelo más tarde.
</details>

<details>
<summary><b>Instagram me ha bloqueado la acción</b></summary>
<br>

Órbita se detiene sola y no deja reintentar hasta pasadas unas horas. La próxima vez usa el ritmo Seguro con menos cuentas.
</details>

<details>
<summary><b>¿Puedo usar otras pestañas o dejar que el ordenador se duerma?</b></summary>
<br>

Otras pestañas, sí. Si notas que va lenta, deja Instagram en su propia ventana, a la vista.

Dormido no trabaja nada, tampoco Órbita. Con la pestaña a la vista intenta evitarlo; si aun así se duerme, sigue por donde iba al despertar.
</details>

<details>
<summary><b>¿Está en inglés?</b></summary>
<br>

Sí. Pulsa **ES**, arriba a la derecha. También hay tema claro y oscuro.
</details>

## Antes de usarla

Instagram no permite herramientas automáticas, y esta lo es. Puede bloquearte acciones durante un tiempo o tomar otras medidas con tu cuenta. Empieza con pocas cuentas, usa el ritmo Seguro y no la uses a diario.

**Úsala bajo tu responsabilidad y solo en tu propia cuenta.** Órbita no está afiliada a Instagram ni a Meta.

## Por dentro

Un solo archivo de JavaScript, sin dependencias. Solo se comunica con Instagram y lo guarda todo en tu navegador. En [cómo funciona](docs/TECNICO.md) tienes qué datos guarda, qué consulta y cómo modificarla.

Para probarla con datos ficticios, descarga el repositorio y abre `demo.html`.

---

Creado por **Luisber**, Luisb3r Studio.
