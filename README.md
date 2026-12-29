# Anotador de truco

Anotador para dos equipos, con fósforos sobre una mesa de bar en 3D. WebGPU con
[vgpu](https://vgpu.sh), pensado para escritorio.

```bash
npm install
npm run dev      # http://127.0.0.1:5350
npm run celular  # la misma mesa para el teléfono, por la red de casa
npm test         # reglas, partida, historial, mesa, escena, tapa, listón, ajustes y sonidos
npm run build    # deja el sitio en dist/
```

Necesita un navegador con WebGPU (Chrome, Edge o Safari 26 en adelante).

**En el teléfono.** Con `npm run celular`, abrir `http://<IP de la computadora>:5352` (o
`http://<nombre>.local:5352`) desde la misma wifi: la página de entrada explica cómo seguir. El
HTTPS lo firma una raíz propia de esta computadora, que se guarda en `.celular/` (fuera de git) y
sólo vale para direcciones de casa y nombres `.local`. Sin instalar la raíz en el teléfono, Safari
avisa y hay que aceptar a mano; instalada y con la confianza activada, no avisa más y el anotador
se puede agregar a la pantalla de inicio, donde abre como app, sin la barra del navegador. Si se
borra `.celular/`, hay que volver a instalarla. La página no se recarga sola cuando cambia el
código: al volver a ella, si está en el menú, se recarga; si no, aparece *Hay cambios · Actualizar*.
Mientras corre, cualquiera en la wifi puede abrirla y cambiar `escena.json`. La terminal muestra a
cuántos cuadros va el teléfono (`pulso`: `medio` es lo que tarda cada cuadro, en milisegundos).

**Instalada.** Tiene manifiesto e ícono (la tapa de la libreta, en `public/iconos/`). La versión
compilada trae además un service worker, que arma `vite/offline.ts` con la lista de lo que hay en
`dist/`: abre sin conexión, pide la página a la red cuando la hay y deja lo demás guardado. Lo que
guarda una app instalada en el iPhone (nombres, historial, estética) es aparte de lo de Safari.
Lleva `apple-mobile-web-app-status-bar-style: black-translucent`, así la mesa llega atrás de la hora.
Con ese modo iOS abre la página más corta que la pantalla y abajo queda una franja muerta (WebKit
313800 y 336512); la estira si la página mide `100vh`, que es lo que pide `style.css` sólo cuando está
instalada. El modo queda fijo al agregar el ícono: para cambiarlo hay que borrarlo y agregarlo de nuevo.

**Sonido.** Los navegadores no dejan sonar nada hasta el primer toque, y con el dedo cuenta recién al
levantarlo. Con la radio prendida la página le avisa al iPhone que lo suyo es música: suena aunque esté
en modo silencio, y corta la de otras aplicaciones. Con la radio apagada respeta el silencio.

## Cómo se usa

**Recepción.** Una libreta cerrada sobre la mesa del bar. Al tocarla se da vuelta la tapa y
en la hoja se cargan los nombres de los dos equipos y si es a 15 o a 30. Si quedó una partida a
medias, se ofrece seguirla. *Volver*, arriba en la hoja, o `Esc` la cierran otra vez, sin perder lo escrito. En una computadora se maneja todo desde la escena: la radio abre la
música, la caja de fósforos la estética y *Partidas anteriores* el historial. En el teléfono la
caja también abre la estética, y arriba quedan los botones de música e historial.

**La primera partida.** Una guía de cinco marcas (`src/ui/guide.ts`) señala, en orden: el lado que se
toca para anotar, el cenicero para deshacer, la caja para la estética, el mazo para salir y la radio.
Se pasa con *Siguiente*, con *Saltear* se cierra, y hacer lo que dice también la hace avanzar. Se ve
una sola vez; si se sale a la mitad, la próxima partida sigue por donde quedó (`truco:guia:v1`).

**Historial.** Agrupado por usuario: cada nombre muestra lo ganado y lo perdido y, al
desplegarlo, su versus contra cada rival con todas las partidas entre los dos. No
importan mayúsculas ni acentos, y en las parejas tampoco el orden (`Emi/Castel` y
`castel y emi` son los mismos). Lo que quedó sin terminar se ve, pero no suma.

**Anotar.** Un clic en la mitad de cada equipo suma un punto. También se arrastra un
fósforo desde la caja. La sombra marca dónde cae el próximo. Con el tablero de a 15, al llegar
a las buenas se queman las malas; en el último punto se queman las del ganador. El mazo termina
la partida, la radio abre la música y tocar una caja abre la estética. En el teléfono es igual: el
mazo va arriba, al medio, y la radio arriba a la derecha.

**Ir y volver.** Entre la recepción y la partida la cámara pasa por encima de la mesa: de ida sube y después
se aleja; de vuelta se acerca desde arriba y recién ahí baja. Lo que está en una sola de las dos escenas entra y sale
por su propio costado (`wing`, en `layout.ts`) y los listones y la tiza esperan a que la cámara esté arriba. Se puede
cambiar de idea a mitad de camino. Con menos movimiento, en vez de viajar se funde a negro.

**Con porotos.** En *Estética*, *Con qué se anota* elige entre fósforos y porotos. Los porotos salen de una cazuela
de barro que va al medio, se acomodan de a cinco como en un dado y no se queman: al llegar a 15 las malas vuelven
solas a la cazuela. Todo lo demás es igual (tocar un lado, arrastrar, deshacer en el cenicero), y se puede cambiar
en medio de la partida sin perder el tanteo.

**Ganar.** La cámara sube a la pared del bar, donde se endereza un cuadro con la hoja de la libreta:
los nombres, y el resultado que se escribe con lapicera. Abajo quedan *Revancha*, *Salir* y deshacer
el último punto, que se pueden tocar sin esperar.

**Corregir.** Tocar el cenicero de vidrio deshace lo último: el fósforo se corre por la mesa y cae
adentro. Anda siempre, incluso después de una quema. También se le puede soltar un fósforo. Arrastrar
el último al otro lado le pasa el punto; llevarlo a la caja lo saca. Con el teclado, `Z` deshace,
`Mayús+Z` rehace (y el fósforo vuelve del cenicero) y `←` y `→` anotan. No hay botones de deshacer ni
de rehacer; para los lectores de pantalla queda uno escondido, *Deshacer el último punto*.

**Acomodar la mesa.** Durante la partida, manteniendo apretada un instante una caja, la radio, el
mazo o el cenicero se levanta y se lleva a otro lado; con `R` apretada gira. El mantel de los costados se
arrastra directamente: con `R` lo gira el mouse y con `D` se saca. Vuelve al elegir otra vez esa
mesa en *Estética*.

**Estética.** Todo cambia en el momento, sobre la mesa que se ve al lado, y queda
guardado: el ambiente, seis mesas (nogal, tablones, nogal con mantel a los costados, mantel a cuadros,
paño verde y cuero), zoom (80 % de fábrica; en el teléfono, 115 %), grano de película (20 %; en el teléfono, 10 %), con qué se anota (fósforos o
porotos), tablero de a 15 (de fábrica en la computadora) o los 30 a la vista (en el teléfono), y sonidos.
Con fósforos se elige primero si va una caja por lado o una grande al medio. Con una por lado, cada equipo tiene su
desplegable, que en el teléfono arranca cerrado, con doce cajas y ocho colores de punta: el fuego arde de ese color. La caja del menú
queda en el aire para verla de cerca y se gira arrastrándola. La caja grande tiene
su propio desplegable, los equipos eligen sólo la punta, y adentro vienen intercalados los fósforos de los dos.
El mazo va suelto o en su caja, la Casino, y después se elige rojo o verde. La portada del anotador (Fileteado,
Almacenero, Gloria o Sol de Mayo) se elige sólo desde la recepción.

**Ambientes.** En *Estética* se elige entre el bar y Saladillo: el living de una casa, con su chimenea,
las dos ventanas, el ropero y la mesa cubierta de cuero, hecho a partir de un video y cuatro fotos. Cada
ambiente se acuerda de la mesa que se le dejó puesta. En Saladillo la escena se gira, sólo desde el plano
inicial y hasta donde hay casa: se arrastra donde no hay nada (o desde la tapa de la libreta) y se acerca
con la rueda o dos dedos.

**Editar la escena.** Mantener apretada la caja del menú, o el botón *Estética*, dos segundos y
medio corre el anotador y deja la escena sola. En la recepción se regulan la luz ambiente y las
bombillas de la pared, se arrastran los banderines y los cuadros, y en pantalla grande también la
radio, la caja y la libreta, a los costados y en profundidad. La libreta se agranda o se achica
de las puntas de arriba. En la partida se arrastran los listones con los nombres. Un clic en
cualquier otro lado deja un comentario pinchado ahí. *Restablecer* vuelve a fábrica las
luces y los lugares, no los comentarios. Se sale con *Listo* o `Esc`.
En Saladillo se regulan la luz del día y la luz cálida de la casa, y se mueven la radio, la caja y la
libreta; lo de la pared queda como en la casa. Cada ambiente guarda lo suyo: el bar, suelto en
`escena.json`; Saladillo, en `saladillo`. En la partida la luz es siempre la de fábrica, para que se lea.

**Editar la recepción del teléfono.** Con `npm run dev`, abrir `http://127.0.0.1:5350/celular.html` en
la computadora, o achicar la ventana y mantener apretada la caja del menú: muestra el anotador en una
pantalla de teléfono, ya en el editor. Mueve lo mismo que
el de la computadora y lo guarda aparte, en `phone` de `escena.json`. Mientras `phone` sea `null`, el
teléfono usa las luces, los banderines y los cuadros de la computadora; desde el primer cambio va por
su cuenta. Edita el ambiente que esté elegido: para pasar al otro, *Probar*, y en *Estética* se cambia.
En el teléfono de verdad no se edita.

## Dónde se guardan los datos

Lo que se edita en la escena va a `escena.json`, en la raíz del proyecto, mientras corre
`npm run dev`. Ahí quedan los comentarios (`notes`): qué dicen, sobre qué cosa están
(`near`), dónde (`point`, en la escena; `at`, en la pantalla) y en qué ventana. Son los
pedidos para la próxima sesión: se hacen y se borran del archivo. `npm run build` publica
las luces y los lugares sin los comentarios, y lo que se edite en el sitio publicado queda
sólo en ese navegador.

Lo demás, en `localStorage`, en este navegador: historial, partida en curso y estética. El
historial entra por la interfaz `HistoryStore` de `src/app/storage.ts` (`list`, `save`,
`remove`, todas asincrónicas). Para pasarlo a Supabase alcanza con otra clase que la
cumpla y crearla en `src/main.ts` en lugar de `LocalHistoryStore`.

## Cómo está hecho

- `src/app/` — reglas, partida con su lista de movimientos (de ahí sale deshacer),
  ajustes y guardado. No conoce la pantalla.
- `src/scene/board.ts` — cada fósforo es un cuerpo: sale de la caja, vuela, rebota, se
  acomoda y se quema. `layout.ts` dice dónde va cada cosa.
- `src/scene/styles.ts` — cajas, puntas y el color de cada fuego. Para sumar
  uno alcanza con una entrada acá y su nombre en `src/app/settings.ts`, que también dice en qué orden se ofrecen. `wear` es cuánto se gastó
  una caja y `lacquer`, la lámina con las partes que llevan laca. El logo y la hoja de Tres
  Patitos están en vectores al lado de su etiqueta.
- `src/scene/bar.ts` — el bar, en geometría de verdad y en una sola malla armada con
  `mesher.ts`. `pennants.ts` dibuja los banderines; `cellar.ts`, la vinoteca: qué hay en cada
  centímetro de los estantes (`SHELVES`), las etiquetas de los vinos y las copas. Su sombra se calcula una vez por
  ancho de pantalla.
- `horno/` — la casa de Saladillo, y cómo se ilumina. Las formas no salen de una foto: `house.ts` y `figures.ts` la
  modelan pieza por pieza en las medidas de las fotos, `garden.ts` hace las plantas de afuera y `tracer.cpp`
  sigue el camino de la luz (seis rebotes, el día y la lámpara por separado) para guardarla en cada vértice, en la
  pared y en lo que se refleja. Es una herramienta: el juego no la usa, sólo lee `assets/saladillo/living.bin`.
  Si se cambia algo de la casa hay que volver a hornear, con un compilador de C++ (tarda unos minutos):
  `HORNO=/tmp/horno node horno/hornear.ts 320`.
- `src/scene/living.ts` — lee ese archivo (`living-file.ts` dice cómo viene) y lo sube a la placa, recién al elegir
  Saladillo. `living-materials.wgsl` pinta los materiales, `living-wall.wgsl` la pared de la chimenea y
  `living-light.wgsl` junta la luz guardada con los reflejos. `saladillo-place.ts` dice dónde queda la casa
  respecto de la mesa (repetido en `saladillo-room.wgsl`; una prueba los compara).
- `src/scene/orbit.ts` — girar la escena: va pegada a la mano, sigue con envión y se estira en los bordes.
- `src/scene/ashtray.ts` — el cenicero y cómo quedan los fósforos adentro. El vidrio, con lo que deforma
  y la luz que junta sobre la mesa, está en `table.wgsl`.
- `src/scene/beans.ts` — los porotos y la cazuela: sus mallas, cómo se amontonan y cómo quedan en el cenicero.
- `src/scene/props.ts` — la radio, la libreta, el mazo y el cenicero. `prop.ts` es lo que tienen en común y
  `parts.ts`, sus materiales. `cover.ts` es el giro de la tapa, en cuentas puras, y `curl.wgsl` la dobla.
  El formulario es HTML de verdad, apoyado sobre la hoja con la misma matriz que la dibuja.
- `src/scene/cover-art.ts` — las portadas (`PADS`). Para sumar una: la lámina de 1400 × 1810 y su miniatura en
  `assets/portadas/`, una entrada acá y su nombre en `settings.ts`.
- `src/scene/deck.ts` — el mazo, suelto o en su caja, y cómo se da vuelta al cambiarlo. `radio.ts`, la Winco.
  `showcase.ts` es lo que flota mientras se lo elige: la caja de fósforos y el mazo.
- `src/scene/trophy.ts` — el cuadro de la partida ganada: cuándo se endereza, se prende y se escribe, y
  cómo se pinta la tinta. El papel lo dibuja `paper.wgsl`, el mismo de la libreta.
- `src/scene/cloth.ts` — el mantel de los costados: dónde cae, cómo se arrastra y se gira.
- `src/scene/device.ts` — `PHONE`. Todo recorte de calidad pasa por ahí, así la computadora
  dibuja siempre la escena completa. `src/app/pulse.ts` manda los cuadros por segundo.
- `src/scene/wall.ts` — dónde cuelga cada banderín y cada cuadro, y cómo se llama cada cosa de la
  recepción. `src/ui/editor.ts` es el editor; `src/app/scene-edits.ts`, lo que guarda.
- `src/scene/shaders/` — `wood.wgsl` hace las dos maderas, `cloth.wgsl` las telas, `table.wgsl` la mesa con la
  tiza y la sombra del próximo fósforo, `present.wgsl` el foco, el color y el grano.
- `src/scene/stage.ts` — pasadas y ritmo. Sólo dibuja cuando algo se mueve; con la
  escena quieta, el grano repite nada más que la última pasada, a doce cuadros.
- `src/audio/` — la música y los golpes se sintetizan en el navegador, no hay archivos.
  `contact.ts` hace las maderas que se tocan y `effects.ts` cada sonido.
- `src/ui/` — recepción, barra, cajones y anuncio, sin framework.
- `vite/phone.ts` — `npm run celular`: la raíz y el certificado, la página de entrada y el aviso de
  cambios (`src/app/fresh.ts` lo muestra). `vite/offline.ts` — el service worker de la versión compilada.

Letras: [Cabin](https://fonts.google.com/specimen/Cabin) y, en la libreta, [Gochi
Hand](https://fonts.google.com/specimen/Gochi+Hand), las dos con licencia OFL. Con movimiento
reducido en el sistema, la tapa no gira, los fósforos vuelan menos y el grano queda quieto.

## Antes de publicarlo

El logo de la tapa, las portadas Almacenero y Gloria, la marca de la radio, la caja Casino, las cajas de fósforos, los escudos y colores de los
clubes, los nombres y etiquetas de los vinos, las copas, las fotos de los cuadros, la de Maradona y la de la camiseta son de sus dueños. Las texturas de Saladillo salen de fotos
de una casa particular; los portarretratos están borroneados. Para uso propio no molesta; para un sitio público hace falta permiso o
cambiarlos. Están en `src/assets/`, en `src/scene/pennants.ts` y en `src/scene/cellar.ts`.
