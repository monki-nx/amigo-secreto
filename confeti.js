// Confeti liviano en un canvas, sin dependencias.

const COLORES = ['#c0392b', '#e9b949', '#1e8449', '#ffffff', '#2471a3'];

export function lanzarConfeti(canvas, duracion = 3500) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const ctx = canvas.getContext('2d');
  const escala = window.devicePixelRatio || 1;
  const ancho = (canvas.width = innerWidth * escala);
  const alto = (canvas.height = innerHeight * escala);

  const piezas = Array.from({ length: 160 }, () => ({
    x: Math.random() * ancho,
    y: -Math.random() * alto * 0.5,
    vx: (Math.random() - 0.5) * 2 * escala,
    vy: (2 + Math.random() * 3) * escala,
    giro: Math.random() * Math.PI,
    vgiro: (Math.random() - 0.5) * 0.25,
    tam: (6 + Math.random() * 6) * escala,
    color: COLORES[Math.floor(Math.random() * COLORES.length)],
  }));

  const inicio = performance.now();
  function cuadro(ahora) {
    const t = ahora - inicio;
    ctx.clearRect(0, 0, ancho, alto);
    ctx.globalAlpha = t > duracion - 800 ? Math.max(0, (duracion - t) / 800) : 1;
    for (const p of piezas) {
      p.x += p.vx;
      p.y += p.vy;
      p.giro += p.vgiro;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.giro);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.tam / 2, -p.tam / 4, p.tam, p.tam / 2);
      ctx.restore();
    }
    if (t < duracion) requestAnimationFrame(cuadro);
    else ctx.clearRect(0, 0, ancho, alto);
  }
  requestAnimationFrame(cuadro);
}
