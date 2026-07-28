# Cartesian Battle 🧮⚔️

Juego de batalla matemática por turnos. Dos jugadores comparten un plano
cartesiano: cada uno tiene un punto, y en su turno escribe una fórmula para
**atacar** (una función `y = f(x)`) o **defenderse** (una circunferencia
`(x-a)² + (y-b)² = r²`).

## Cómo jugar

1. Configura nombres, vidas (1–5) y tiempo por turno en el menú.
2. Por turnos, cada jugador escribe una fórmula:
   - **Ataque**: `y = 2x + 1`, `y = sin(x)`, `y = x^2 - 4`, etc. Si la curva
     pasa por el punto rival, le quita una vida y el rival reaparece en una
     posición aleatoria.
   - **Escudo**: `(x-2)^2 + (y+1)^2 = 9`. Crea una circunferencia protectora
     alrededor del punto propio. Absorbe hasta **3 impactos** — se agrieta
     visualmente con cada golpe y se rompe por completo al tercero. Cada
     jugador puede tener hasta **2 escudos** activos a la vez; si crea un
     tercero, el más antiguo desaparece automáticamente. El tamaño máximo
     de un escudo escala con el tamaño del plano elegido en el menú.
3. Gana quien deje al rival sin corazones.

## Estructura del proyecto

```
cartesian-battle/
├── index.html      # Markup: menú + tablero de juego + overlays
├── css/
│   └── style.css   # Estilo "cuaderno" (tipografía, layout, componentes)
├── js/
│   └── game.js      # Estado del juego, parsing de fórmulas, colisiones y render SVG
└── README.md
```

El juego es HTML/CSS/JS puro (sin dependencias ni build step), salvo por
las fuentes de Google Fonts (`Kalam`, `Patrick Hand`) cargadas por CDN.

## Detalles de la lógica

- Las fórmulas de ataque deben tener la forma `y = ...` y se evalúan como
  funciones de `x` (soporta `sin`, `cos`, `sqrt`, `^`, multiplicación
  implícita como `2x`, etc.).
- Un impacto se detecta si la curva pasa a menos de `0.35` unidades del
  punto rival.
- Los escudos usan la forma `(x-a)^2+(y-b)^2=r^2` (o `x^2+y^2=r^2` para un
  escudo centrado en el origen). Su diámetro máximo escala con el tamaño
  del plano elegido (más grande el plano, más grande el escudo permitido),
  y cada jugador puede tener hasta 2 escudos a la vez — el más viejo se
  descarta al crear un tercero.
- Todas las constantes de balance (tolerancia de impacto, golpes que
  aguanta un escudo, tamaño máximo de escudo, distancia mínima de
  reaparición) están centralizadas al inicio de `js/game.js`.
- El juego detecta si se está jugando desde un teléfono y muestra un
  aviso sugiriendo usar una computadora, con un botón para continuar
  igualmente.

## Ideas para extender

- Modo un jugador contra una IA simple.
- Guardar historial/estadísticas entre partidas (`localStorage`).
- Más formas de ataque (rectas verticales `x = k`, curvas paramétricas).

## Licencia

Libre para usar, modificar y compartir.
