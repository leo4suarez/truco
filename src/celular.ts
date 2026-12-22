// La mesa de trabajo de `celular.html`: el anotador adentro de un teléfono y el panel del editor al costado.
// Es la página de siempre en un marco de ese tamaño; al ver `?celular` abre el editor sola (`bench` en main.ts).

import "@fontsource-variable/cabin/wdth.css";
import "./style.css";
import "./celular.css";

const holder = document.querySelector<HTMLElement>(".telefono")!;
const phone = document.querySelector<HTMLElement>(".aparato")!;

/** Si no entra entero, se achica. */
const fit = () => (phone.style.transform = `scale(${Math.min(1, holder.clientWidth / phone.offsetWidth, holder.clientHeight / phone.offsetHeight)})`);
new ResizeObserver(fit).observe(holder);
