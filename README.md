# Amigo secreto familiar

Página estática para sortear el amigo secreto de la familia. Cada persona entra al link, elige su nombre, escribe su
RUT y una ruleta le muestra a quién le regala. Nadie más puede ver su resultado sin su RUT.

## Cómo funciona

- El sorteo se hace una vez, en el PC del organizador, con `generar.js`.
- El resultado de cada persona se cifra con su RUT (PBKDF2-SHA256 de 600.000 iteraciones + AES-GCM). La página solo
  publica los nombres y los resultados cifrados: los RUT no salen del PC del organizador.
- La ruleta es decorativa: siempre se detiene en el nombre ya sorteado.

**Límites:** quien conozca el RUT de otra persona puede ver el resultado de esa persona. El organizador también podría
verlos todos (el script no los muestra). Es un filtro para una familia, no una caja fuerte.

## Hacer el sorteo real

1. Copia el ejemplo: `cp sorteo.ejemplo.json sorteo.local.json` (git lo ignora).
2. Escribe los nombres, los RUT y las reglas en `sorteo.local.json`.
3. Genera: `node generar.js`. Se reescribe `datos.json` y no se muestra ningún par.
4. Publica: `git add datos.json && git commit -m "Sorteo 2026" && git push`.

### Reglas

```json
"reglas": {
  "prohibidos": [["Ana", "Bruno"]],
  "cicloUnico": false
}
```

- `prohibidos`: pares que no se regalan entre sí, en ningún sentido.
- `cicloUnico`: si es `true`, se forma una sola cadena (A → B → … → A).

## Probar en local

```bash
npm test
python -m http.server 8765   # y abre http://127.0.0.1:8765
```

El `datos.json` del repo trae datos ficticios hasta que se genere el sorteo real. RUT de prueba: Ana `11111111-1`,
Bruno `12345678-5`, Carla `22222222-2`, Diego `7654321-6`.
