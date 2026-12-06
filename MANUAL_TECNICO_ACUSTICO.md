# MANUAL TÉCNICO DE INGENIERÍA ACÚSTICA Y DSP
**Sistema DSP Master Control — Raspberry Pi + CamillaDSP (96 kHz / 64-bit Float) + Roon Bridge + Okto DAC8 Pro**

## 1. Arquitectura General de Audio y Flujo de Señal (0.0 ms Latencia Extra)
* **Motor DSP de Precisión (64-bit Float):** CamillaDSP ejecuta toda la cadena de procesamiento en coma flotante de doble precisión a 96 kHz nativos, evitando errores de cuantificación incluso con filtros de alto orden o atenuaciones elevadas.
* **Ruteo ALSA Loopback (`snd-aloop`):** Roon Bridge entrega el flujo PCM bit-perfect en `hw:Loopback,0,0` y CamillaDSP captura directamente desde `hw:Loopback,1,0` sin servidores de audio intermedios (sin PulseAudio, PipeWire ni JACK), garantizando 0.0 ms de latencia extra.
* **Salida Multicanal hacia Okto DAC8 Pro:** Envío discreto de 6 u 8 canales por USB Audio Class 2.0 asíncrono (`S32LE` a 96 kHz) para sistema activo de 3 vías por canal.

## 2. Solapas del Sistema DSP Master Control (1 a 9)
* **1. ESCUCHA:** Estado en vivo de Roon Bridge, carga de CPU, temperatura del SoC, frecuencia de muestreo (96 kHz), volumen maestro con headroom seguro y vúmetros.
* **2. CROSSOVER 3 VIAS:** Filtros Linkwitz-Riley (LR24 / LR48 dB/oct) de fase coherente para Woofer, Midrange y Tweeter, con retardo temporal (Delay en ms/mm) y ganancia por vía.
* **3. EQ PARAMETRICO (IIR):** Filtros Biquad de precisión (Peaking, LowShelf, HighShelf, Notch, AllPass) por canal o vía.
* **4. CONVOLUCION FIR:** Convolución rápida FFT para filtros de fase lineal (Linear Phase) generados con REW / rePhase.
* **5. MEDICION REW:** Generador de barridos logarítmicos y ruido rosa con captura UMIK-1 para respuesta en frecuencia, fase e impulso.
* **6. SALA & ACUSTICA:** Calculadora modal de sala, estimación RT60 y ubicación óptima de altavoces.
* **7. PRESETS & PERFILES:** Memorias instantáneas A/B/C/D en caliente.
* **8. DINAMICA PRO (Banco A + Banco B):** Rack con Bypass individual por módulo para comparativas A/B transparentes.
* **9. CONFIG & MANUAL:** Diagnóstico ALSA, configuración DAC Okto DAC8 Pro, GitHub y acceso directo a este Manual Técnico.

## 3. Solapa 8 — Banco A: Dinámica Pro de Estudio
* **1. Filtro Subsónico (High-Pass 15–45 Hz):** Protege la excursión mecánica (Xmax) de los woofers frente a resonancias infrasónicas.
* **2. Compresor Dinámico Transparente:** Threshold, Ratio, Attack, Release y Make-up Gain para control de picos sin aplastar transitorios.
* **3. Expansor / Puerta de Ruido (Noise Gate):** Atenúa ruido de fondo en pasajes silenciosos sin cortes abruptos.
* **4. Loudness Fisiológico (Fletcher-Munson):** Compensa graves y agudos extremos en escucha nocturna a bajo volumen.

## 4. Solapa 8 — Banco B: Add-ins DAW Nativos (0.0 ms Latencia)
* **1. Matriz Mid / Side (Escena Estéreo):** Anchura de escena de `0%` (Mono) a `100%` (Original) hasta `160%` (Escena holográfica) con ganancias independientes de Mid y Side.
* **2. Color Analógico (Triodo Válvulas vs Cinta Magnética):** Modelado espectral nativo a 96 kHz sin latencia (calidez en 110 Hz + suavizado en 8.5 kHz para Triodo; punch en 65 Hz + presencia en 3.2 kHz para Cinta).
* **3. Crossfeed Binaural / Auriculares:** Mezcla cruzada filtrada y retardada entre canales L/R para reducir fatiga auditiva.
* **4. Tilt EQ & Excitador de Aire (12 kHz Pultec):** Inclinación tonal de un solo mando (`-6.0 dB` Cálido a `+6.0 dB` Brillante alrededor de 1 kHz) + brillo sedoso en `12 kHz` (`0.0` a `+6.0 dB`) con **0.0 ms** de latencia adicional.

## 5. Guía Rápida de Conexión — Okto DAC8 Pro
1. Conectar el **Okto DAC8 Pro** por USB a la Raspberry Pi y seleccionar **Pure USB / USB** en el panel del DAC.
2. Comprobar con `aplay -l` el identificador ALSA (`hw:DAC8PRO,0`).
3. Verificar en **2. CROSSOVER 3 VIAS** que los canales físicos (Ch 1-2 Tweeters, Ch 3-4 Medios, Ch 5-6 Woofers) tienen sus filtros paso alto/banda/bajo activos antes de quitar el Mute maestro.
