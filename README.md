# Amigo secreto familiar

Página estática para sortear el amigo secreto de la familia: https://monki-nx.github.io/amigo-secreto/

Cada persona entra al link, elige su nombre, escribe su RUT y una ruleta le muestra a quién le regala. Después puede
dejar pistas de regalo para quien le regala a ella y ver las pistas de su amigo secreto.

## Cómo funciona

- El sorteo se hace una vez, en el PC del organizador, con `generar.js`.
- El resultado de cada persona se cifra con su RUT (PBKDF2-SHA256 de 600.000 iteraciones + AES-GCM). La página solo
  publica apodos y resultados cifrados: los RUT no salen del PC del organizador.
- La ruleta es decorativa: siempre se detiene en el nombre ya sorteado.
- **Preferencias de regalo:** se guardan en línea en una Google Sheet a través de un Apps Script gratuito
  (`apps-script/Codigo.gs`). El servicio no sabe quién le regala a quién. Cualquiera puede leer las pistas, pero solo
  quien tiene el RUT puede escribir las suyas: el navegador deriva un token del RUT y el servicio compara su SHA-256
  con el `prefHash` publicado en `datos.json`.
- **Modo Santi** (easter egg): el botón 👶 cambia los nombres a como los llama el Santi, lo mete en la ruleta y a
  todos les toca él. No es parte del sorteo oficial; el botón "Ver mi amigo secreto de verdad" vuelve a la ruleta real.

- **Sorteo de perritos:** cada hogar (pareja) inscribe sus mascotas en `mascotas.hogares` de la configuración. Las
  mascotas se sortean entre ellas, sin regalos dentro del mismo hogar, y el resultado del hogar va cifrado en el sobre
  de **cada** dueño: los dos lo ven con su propio RUT. Las pistas de cada mascota las puede editar cualquiera de sus
  dueños (el servicio comprueba que el autor sea dueño y que su token calce).
- **Flujo:** ruleta del amigo secreto → "Espera, ¿no olvidas algo? 🐶" → una ruleta por perrito → pistas por columna →
  resumen final. Quien ya completó el sorteo en ese dispositivo va directo al resumen al escribir su RUT (hay un botón
  para repetirlo). La sesión vive en la pestaña (`sessionStorage`, sin el RUT).

**Límites:** quien conozca el RUT de otra persona puede ver su resultado y editar sus pistas. El organizador también
podría ver todos los resultados (el script no los muestra). Es un filtro para una familia, no una caja fuerte.

## Hacer o rehacer el sorteo

1. `cp sorteo.ejemplo.json sorteo.local.json` (git lo ignora) y llena apodos, apodos Santi, RUT y reglas.
2. `node generar.js`: reescribe `datos.json` sin mostrar ningún par.
3. `git add datos.json && git commit -m "Sorteo" && git push`.

Rehacer el sorteo cambia los pares. Para agregar o rehacer **solo** el sorteo de mascotas sin tocar el de personas
(ni las claves de las pistas), usa `node generar.js --conservar datos.json`: recupera el amigo secreto abriendo cada
sobre con los RUT de `sorteo.local.json`, sin mostrarlo.

### Reglas

```json
"reglas": { "prohibidos": [["Mamá", "Papá"]], "cicloUnico": false }
```

- `prohibidos`: pares que no se regalan entre sí, en ningún sentido.
- `cicloUnico`: si es `true`, se forma una sola cadena (A → B → … → A).

## Preferencias: servicio publicado

Activo desde el 2026-12-11: Google Sheet "Amigo secreto - preferencias" en la cuenta Google **personal** de Ignacio,
con su Apps Script publicado como aplicación web (versión 1). La URL está en `config.json`.

Para actualizar el script sin cambiar la URL (desde `apps-script/`, con la sesión personal de clasp):

```bash
clasp --user personal push --force
clasp --user personal create-deployment --deploymentId AKfycbwJ-tt56RdxSjuAqtTRws5KpUTIkvIkLq2BUQJxBeSFqzbmNxM5t1bzUcqLWBwRxhpH --description "vN"
```

`apps-script/.clasp.json` (id del script) está fuera de git. Si falta, recréalo con
`{"scriptId": "1B_Enh6hXUPZK0wTzwJgV2SHm5EofCKxnF4Wf6i5UHZklsZMnBSvVj7ud", "rootDir": ""}`.

## Activar las preferencias desde cero (unos 5 minutos)

1. Con tu cuenta **personal** de Google, crea una Google Sheet nueva (por ejemplo, "Amigo secreto - preferencias").
2. En la hoja: **Extensiones → Apps Script**. Borra lo que haya y pega el contenido de `apps-script/Codigo.gs`. Guarda.
3. Elige la función `prepararHoja` y presiona **Ejecutar**. Autoriza los permisos: crea la pestaña "Preferencias".
4. **Implementar → Nueva implementación → Aplicación web**. Ejecutar como: **Yo**. Quién tiene acceso:
   **Cualquier usuario**. Implementa y copia la URL que termina en `/exec`.
5. Pega esa URL en `config.json` (`"preferenciasUrl": "https://script.google.com/macros/s/…/exec"`), haz commit y
   push.

Si cambias `Codigo.gs`, publica una **nueva versión** de la misma implementación para que la URL no cambie.

## Probar en local

```bash
npm test                      # 12 tests
node dev/servidor-prueba.js   # http://127.0.0.1:8765/?demo  (incluye un servicio de preferencias de prueba)
```

`?demo` carga `datos.ejemplo.json`, con datos ficticios. RUT de prueba (se escriben sin puntos ni guión; con ellos también funciona): Ana `111111111`,
Bruno `123456785`, Carla `222222222`, Diego `76543216`. En GitHub Pages, `?demo` guarda las pistas de prueba solo en el navegador (localStorage), sin tocar la planilla real.
