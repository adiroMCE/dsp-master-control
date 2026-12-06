# Manual Técnico y Guía Acústica — DSP Master Control (Okto DAC8 PRO)

---

## 1. ESCUCHA — Supervisión Estéreo, Vúmetros Luxman y Perfiles FIR
* **Vúmetros Analógicos Estilo Luxman (Modo Retro):** Miden la señal estéreo de entrada con balística de inercia real y selector de sensibilidad (**0 dB, +12 dB, +20 dB y AUTO**). El modo `AUTO` ajusta dinámicamente la escala para mantener la aguja en la zona óptima de lectura (`-7 dB` a `-1 dB`) incluso en escuchas nocturnas a bajo volumen.
* **Goniómetro Estéreo y Correlación de Fase (`-1` a `+1`):**
  * **+1:** Señal perfectamente coherente en fase (centro focalizado).
  * **0:** Estéreo amplio natural.
  * **Valores negativos (< 0):** Cancelaciones de fase entre canales L y R.
* **Perfiles FIR Globales (Convolución de Fase Lineal a 96 kHz):**
  * **Ref. Lineal:** Respuesta plana neutra sin rotación de fase.
  * **Curva Harman:** Ligero realce subgrave (`+3.5 dB` bajo `70 Hz`) y caída suave en agudos (`-1.8 dB` hacia `16 kHz`) para escucha doméstica natural.
  * **Modo Cine:** Mayor extensión subgrave y presencia controlada en diálogos.
  * **Válvulas ON:** Calidez armónica suave en medios-graves con caída sedosa en extremo agudo.

---

## 2. RUTEO / VIAS — Matriz DAC8x, PEQ Visual Roon y FIR por Canal
* **Enrutamiento Flexible:** Permite asignar la entrada L (`INPUT 1`) o R (`INPUT 2`) a cualquiera de las salidas físicas del DAC8x (`OUT 1..8`), ajustar ganancia individual (`-30` a `+6 dB`), invertir polaridad (`180°`) o aislar (`MUTE`) cada transductor.
* **Prueba Acústica de Polaridad en el Cruce:** Reproduciendo ruido rosa con dos vías adyacentes activas (ej. Graves + Medios), al pulsar **INVERT (180°)** en una de ellas debe producirse una cancelación profunda en la frecuencia de cruce; si ocurre eso, la polaridad normal (`0°`) es la correcta.
* **Ecualizador Paramétrico Visual (PEQ):** Permite arrastrar nodos de frecuencia/ganancia y ajustar el factor de calidad **Q** con la rueda del ratón (`Q` estrechos `4–10` para atenuar resonancias puntuales de sala; `Q` anchos `0.7–1.5` para correcciones tonales suaves).

---

## 3. AJUSTE FINO — Alineación Temporal (ms/cm), Auto-Alineación y Persistencia
* **Principio Físico (`34.3 cm = 1.00 ms`):** En un altavoz multivía, las bobinas móviles de tweeters, medios y woofers no están en el mismo plano físico. Retrasando las vías más adelantadas (tweeter y medio) respecto al woofer, los frentes de onda llegan sincronizados al punto de escucha, logrando una escena estéreo holográfica y transitorios precisos.
* **Auto-Alineación Acústica con Micrófono USB:**
  1. Pulsa **RESET DELAYS (0.00 ms)** y pausa la música.
  2. Selecciona como referencia la vía más lenta/atrasada (habitualmente **OUT 1 GR L**).
  3. Coloca el micrófono de medición en el punto de escucha, guarda silencio y pulsa **MEDIR RETARDOS**. El sistema emite barridos cortos vía por vía, detecta el instante exacto de llegada por correlación cruzada FFT y calcula el retardo en `ms` y `cm`.
* **Guardado Permanente:** CamillaDSP opera en memoria RAM para cambios instantáneos sin cortes; pulsa **GUARDAR EN YAML PERMANENTE** para volcar la configuración al archivo de arranque (`crossover_3vias.yml`).

---

## 4. ANALIZADOR + EQ — Espectro 31 Bandas ISO y Consola Gráfica de 30 Bandas
* **Alineación Frecuencial 1:1:** El analizador RTA superior muestra las 30 bandas normalizadas ISO de 1/3 de octava (`25 Hz` a `20 kHz`) con 32 segmentos verticales de alta resolución (`~1.8 dB/segmento`), alineadas exactamente en la vertical con la rejilla de ecualización inferior.
* **Modo Paramétrico vs Gráfico 30 Bandas:** Permite alternar entre nodos paramétricos libres y una consola clásica de **30 faders verticales ISO** (`-12` a `+12 dB`, `Q = 4.32`), con aplicación automática en tiempo real sobre la vía seleccionada.

---

## 5. CROSSOVER — Filtros Activos Independientes y Burbujas HP/LP
* **Topologías Acústicas:**
  * **Linkwitz-Riley (LR 12, 24, 36, 48 dB/oct):** Atenuación de `-6 dB` en la frecuencia de corte; al sumar ambas vías con la misma polaridad se obtiene una respuesta plana (`0 dB`) sin lóbulos de interferencia.
  * **Butterworth (BW 12, 24, 36, 48 dB/oct):** Atenuación de `-3 dB` en la frecuencia de corte con transición más rápida.
* **Independencia y Seguridad:** Cada vía admite solapamiento libre y cuenta con burbujas separadas **HP** (Paso Alto) y **LP** (Paso Bajo) con menú contextual de clic derecho.

---

## 6. ROOM EQ — Calibración Acústica de Sala y Corrección FIR
* **Suavizado Psicoacústico Variable:** Aplica resolución fina de **1/12 de octava** por debajo de `250 Hz` (para cazar resonancias y modos propios de la habitación) y transición gradual a **1/3 de octava** en medios/agudos (evitando sobre-corregir reflexiones tempranas).
* **Tres Modos de Síntesis FIR (96 kHz):**
  * **Ecualización de Fase Lineal:** Corrige amplitud hacia la curva objetivo sin introducir retrasos temporales ni rotación de fase propios de los filtros IIR convencionales.
  * **Linealización de Fase + Amplitud:** Invierte también los desfases acústicos introducidos por filtros y sala, mejorando la focalización estéreo y la respuesta al impulso.
  * **Fase Mínima (0 latencia):** Cero pre-ringing y retardo mínimo, óptimo para subgraves.
* **Protocolo Recomendado de Sala:** Pausar música, fijar volumen en `-20 dB`, medir Canal L y R (vía API REW o micrófono USB directo en la Pi), acotar corrección entre **25 Hz y 500 Hz** con **Max Boost +5 dB** y **Curva Harman**.

---

## 7. MONITOR PRO — Respuesta Global, Espectrograma y Dinámica
* **1. Respuesta Global (dB + Fase):** Calcula la suma acústica resultante de combinar Crossover + PEQ + Ganancias + Retardos, superponiendo la envolvente espectral viva de la música sobre la magnitud total (blanca) y la fase acumulada (naranja).
* **2. Espectrograma / Cascada Tiempo-Frecuencia:** Mapa térmico que muestra el historial temporal de energía por banda para identificar qué frecuencias quedan resonando más tiempo en la sala.
* **3. Dinámica (Pico vs RMS + Crest Factor):** Mide en tiempo real el margen dinámico real (diferencia entre pico instantáneo y nivel medio RMS) tanto de la señal digital como del micrófono USB en sala.

---

## 8. DINÁMICA PRO — Procesadores Dinámicos y Protección de Estudio
1. **Filtro Subsónico (`15–45 Hz`, Butterworth `12–48 dB/oct`):** Elimina retumbes infrasónicos inaudibles (vinilos alabeados, resonancias de brazo o tráfico) protegiendo los woofers frente a excursiones excesivas del cono.
2. **Compresor / Modo Noche (`Input dBFS vs Output dBFS`):** Muestra la diagonal 1:1 punteada, el codo en el **Threshold**, la pendiente según el **Ratio**, la elevación por **Makeup Gain**, el recorte suave **Soft-Clip (`0 dBFS`)** y el **punto amarillo vivo** que indica el nivel instantáneo de trabajo. Ideal para escuchar cine o música por la noche sin saltos bruscos de volumen.
3. **Expansor / Noise Gate (`-90` a `-10 dB`):** Atenúa el ruido de fondo residual en pausas y pasajes silenciosos por debajo del umbral; el punto indicador pasa de rojo (puerta cerrada/atenuando) a verde (puerta abierta).
4. **Loudness Fisiológico ISO (Fletcher-Munson):** Compensa la pérdida natural de sensibilidad del oído humano en graves profundos y agudos extremos cuando se escucha a bajo volumen.

---

## 9. CONFIG — Topología 2/3/4 Vías y Protección de Drivers
* **Topología Dinámica DAC8x:** Adapta todo el motor DSP y la interfaz entre **2 vías (4 ch)**, **3 vías (6 ch)** y **4 vías (8 ch)**.
* **Escudo de Protección de Drivers:** Establece topes infranqueables (`Min Hz` / `Max Hz`) por vía para impedir cortes peligrosos que puedan dañar tweeters o medios sin condensadores pasivos.

### Banco B: Add-ins DAW & Plugins LV2 ARM64
* **Matriz Mid/Side (Escena Estéreo):** Descompone la señal L/R en centro (Mid) y diferencia lateral (Side) permitiendo ajustar la anchura de escena (`0%` mono a `160%` panorámico) sin alterar el equilibrio tonal.
* **Color Analógico FIR (Triodo Válvulas vs Cinta Magnética):** Aplica un impulso de fase lineal a 96 kHz que emula la calidez armónica de válvulas triodo o el punch de cinta magnética sin añadir latencia.
* **Crossfeed Estéreo:** Mezcla cruzada filtrada entre L y R para reducir fatiga auditiva en grabaciones con separación extrema.
* **Catálogo LV2 ARM64:** Escanea en tiempo real los plugins DAW nativos (`lsp-plugins-lv2`, `zam-plugins`, `dragonfly-reverb`, `jalv`) instalados en la Raspberry Pi.
