# Órbita por dentro

Cómo funciona, qué guarda y cómo modificarla. Para usarla no hace falta leer esto: está todo en el [README](../README.md).

## Fiabilidad del escaneo

Un escaneo no se guarda en el historial, y lo avisa en pantalla, si:

- Instagram devuelve una cantidad de seguidores que no cuadra con tu perfil (más de un 2 % de diferencia; un 6 % si el perfil muestra la cifra abreviada, como `12,3 mil`).
- No se pueden leer los contadores del perfil.
- Faltan de golpe más del 10 % de los seguidores del escaneo anterior, lo que casi siempre es una lista truncada.

Instagram reordena la lista de seguidos entre una petición y la siguiente, así que una sola pasada trae cuentas repetidas y deja huecos (en una prueba real, una sola pasada devolvió en torno al 89 % de las cuentas; con tres se llegó al 95 %). Órbita la recorre hasta cuatro veces, con páginas de 200, uniendo los resultados hasta que cuadra con el perfil o hasta que una pasada ya casi no aporta cuentas nuevas. Si aun así queda por debajo, "No sigues de vuelta" y "Mutuos" se muestran con un aviso; solo se ocultan si el escaneo se interrumpió.

El historial se guarda en una sola transacción con número de versión: si otra pestaña lo borra o lo actualiza mientras escaneas, el escaneo no pisa esos datos. Dejar de seguir a alguien no modifica el escaneo guardado.

## Escaneo reanudable y esperas

El escaneo guarda un punto de control cada 8 páginas y al interrumpirse: cuentas leídas y cursor de Instagram. Caduca a las 3 horas para no mezclar datos viejos con nuevos. La lista de seguidos se retoma desde el principio de la pasada, conservando lo ya leído.

Las esperas usan un *web worker* para que el navegador no las alargue en segundo plano. Si la CSP de la página lo impide, se usa el temporizador normal. Las pausas y límites son los mismos en ambos casos.

## La cola de unfollow

Antes de cada envío se comprueba que la cuenta activa es la del escaneo, que la cuenta no está en la lista blanca y, buscándola por ID en tus propias listas, que la sigues y que no te sigue. Si la búsqueda no es concluyente la cuenta se omite; si falla dos veces seguidas la cola se detiene. Nunca se envía un unfollow sin verificar.

La cola se para sola si Instagram bloquea o limita la acción (enfriamiento de 2 h que se duplica hasta 24 h), si la sesión caduca o cambia la cuenta, tras tres fallos seguidos, al alcanzar el límite de 24 h o si ya hay otra cola en otra pestaña. El límite es una ventana móvil de 24 h por cuenta y el cupo se reserva antes de enviar cada petición.

## Dónde se guardan los datos

Todo queda en el navegador, en el origen `www.instagram.com`:

- `localStorage`: lista blanca, ajustes, idioma, tema, orden y filtros, cola pendiente, cuentas que has dejado de seguir, registro de unfollows de las últimas 24 h y enfriamientos.
- `IndexedDB` (base `iu2`): último escaneo, escaneo a medias, evolución de seguidores y registro de quién te dejó de seguir, por cuenta.

Las claves conservan el prefijo `iu` de la versión anterior (*Instagram Unfollowers*) para que actualizar no borre nada. Al estar en el origen de Instagram, el propio código de Instagram podría leer esos datos. La lista blanca es común a todas las cuentas que uses en ese navegador. Las listas exportadas contienen nombres de usuario e IDs: trátalas como datos personales.

## Endpoints de Instagram

Órbita usa los endpoints web privados de Instagram, que pueden cambiar sin aviso. Estado comprobado en la web real el 30 de noviembre de 2026:

| Para qué | Qué se usa | Estado |
| --- | --- | --- |
| Listas de seguidores y seguidos | `/api/v1/friendships/{id}/followers/` y `/following/` | Funciona; `following` devuelve repetidos y huecos |
| Comprobación previa de cada cuenta | Las mismas listas con `?query=usuario`, comparando por ID | Funciona |
| Contadores del perfil | La misma consulta que usa la web para pintar el perfil (`PolarisProfilePageContentQuery`) | Funciona, cifras exactas. La descripción de la página del perfil queda solo como respaldo: Instagram la actualiza con retraso y puede venir inflada |
| Dejar de seguir | `/api/v1/friendships/destroy/{id}/` | Funciona |
| — | `friendships/show`, `show_many`, `users/{id}/info`, `users/web_profile_info` | No disponibles en la web |

## Desarrollo

`demo.html` carga el script con datos ficticios y esperas aceleradas, sin tocar Instagram:

```powershell
py -m http.server 8765
```

y abre <http://localhost:8765/demo.html>. En la demo, una de cada siete cuentas "empieza a seguirte" después del escaneo y una de cada trece falla, para ver las omisiones y los reintentos.

`orbita.js` se genera a partir de los módulos de `src/`. No lo edites a mano: cambia el módulo y vuelve a generarlo.

| Módulo | Qué contiene |
| --- | --- |
| `01-entorno` a `03-ritmo` | Constantes, almacenamiento local, ritmos y límites |
| `04-textos` | Español e inglés |
| `05-estado` y `06-cuentas` | Estado, listas, lista blanca, orden y filtros |
| `07-instagram` | Todo lo que habla con Instagram, y la demo |
| `08-tareas` | Escaneo, cola, reanudación y esperas |
| `09-dom` a `14-arranque` | Interfaz, exportación, ajustes y arranque |
| `estilos.css` | Colores, temas y maquetación |

```powershell
npm install
npx playwright install chromium
npm run build
npm test
```

Las pruebas recorren la aplicación en un navegador, con la demo y con un Instagram simulado. Nunca tocan el real.

## Tipografía

Los títulos usan [Unbounded](https://github.com/googlefonts/unbounded), con licencia SIL Open Font License 1.1 (`src/unbounded-OFL.txt`). Va recortada dentro del script para no pedir nada a otros servidores.
