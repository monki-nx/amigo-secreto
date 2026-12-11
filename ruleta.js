// Ruleta SVG. Es decorativa: siempre se detiene en el nombre que ya estaba sorteado.

const NS = 'http://www.w3.org/2000/svg';
// Colores del tema (variables CSS de estilos.css): así la ruleta sigue la paleta de la página.
const COLORES = ['var(--rojo)', 'var(--verde)', 'var(--oro)', 'var(--rojo-osc)', 'var(--verde-osc)'];
const COLORES_SANTI = ['#5dade2', '#ec7063', '#52be80', '#eb984e', '#a569bd', '#45b39d', '#e59866', '#5499c7'];
const COLOR_DESTACADO = '#f4c430';
const RADIO = 100;

// Punto en el círculo: ángulo en grados, medido en sentido horario desde arriba.
const punto = (angulo, r) => {
  const rad = (angulo * Math.PI) / 180;
  return [r * Math.sin(rad), -r * Math.cos(rad)];
};

function crear(tag, atributos) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(atributos)) el.setAttribute(k, v);
  return el;
}

/**
 * Dibuja la ruleta con los nombres dados, en ese orden.
 * `destacar`: nombre que va con color propio y 👶 (Modo Santi); cambia también la paleta.
 */
export function dibujarRuleta(svg, nombres, { destacar = null } = {}) {
  const paleta = destacar ? COLORES_SANTI : COLORES;
  let k = 0;
  svg.replaceChildren();
  svg.style.transition = 'none';
  svg.style.transform = 'rotate(0deg)';
  const n = nombres.length;
  const paso = 360 / n;
  // Asigna colores sin repetir el de un vecino (incluido el cierre del círculo: último junto al primero).
  const colores = nombres.map((nombre) => (nombre === destacar ? COLOR_DESTACADO : paleta[k++ % paleta.length]));
  if (n > 2 && colores[n - 1] === colores[0]) {
    colores[n - 1] = paleta.find((c) => c !== colores[0] && c !== colores[n - 2]) ?? colores[n - 1];
  }
  nombres.forEach((nombre, i) => {
    const desde = i * paso;
    const hasta = desde + paso;
    const [x1, y1] = punto(desde, RADIO);
    const [x2, y2] = punto(hasta, RADIO);
    const esDestacado = nombre === destacar;
    svg.append(crear('path', {
      d: `M0 0 L${x1} ${y1} A${RADIO} ${RADIO} 0 ${paso > 180 ? 1 : 0} 1 ${x2} ${y2} Z`,
      style: `fill:${colores[i]}`, // en style (no en el atributo fill) para que var() funcione en todos los navegadores
      stroke: '#ffffff',
      'stroke-width': 1.2,
    }));
    // Texto a lo largo del radio, desde cerca del centro hacia el borde.
    const largo = nombre.length + (nombre === destacar ? 2 : 0);
    const tamano = Math.max(7, Math.min(12, 64 / Math.max(largo, 1) / 0.6));
    const texto = crear('text', {
      x: 64,
      y: 0,
      'text-anchor': 'middle',
      'dominant-baseline': 'central',
      'font-size': tamano.toFixed(1),
      transform: `rotate(${desde + paso / 2 - 90})`,
    });
    texto.textContent = esDestacado ? `${nombre} 👶` : nombre;
    svg.append(texto);
  });
  svg.append(crear('circle', { r: 4, fill: '#e9b949' }));
  // Fuerza el reflow para que la próxima transición parta de 0.
  void svg.getBoundingClientRect();
}

/** Gira hasta que el segmento `indice` quede bajo el puntero. Resuelve al detenerse. */
export function girar(svg, indice, total, { instantaneo = false } = {}) {
  const paso = 360 / total;
  const centro = indice * paso + paso / 2;
  const desvio = (Math.random() - 0.5) * paso * 0.6;
  const vueltas = 6 + Math.floor(Math.random() * 3);
  const destino = vueltas * 360 + (360 - centro) + desvio;

  if (instantaneo) {
    svg.style.transition = 'none';
    svg.style.transform = `rotate(${destino}deg)`;
    return Promise.resolve();
  }

  return new Promise((resolver) => {
    let listo = false;
    const terminar = () => {
      if (listo) return;
      listo = true;
      svg.removeEventListener('transitionend', terminar);
      resolver();
    };
    svg.addEventListener('transitionend', terminar);
    svg.style.transition = '';
    requestAnimationFrame(() => { svg.style.transform = `rotate(${destino}deg)`; });
    setTimeout(terminar, 7000); // por si el navegador no avisa el fin de la transición
  });
}
