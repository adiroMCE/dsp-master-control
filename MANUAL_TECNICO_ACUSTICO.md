# TRATADO DE INGENIERÍA ACÚSTICA Y PROCESAMIENTO DIGITAL DE SEÑALES
**Guía Docente y Manual de Arquitectura de DSP Master Control**
*(Raspberry Pi + CamillaDSP 64-bit Float @ 96 kHz + Roon / HQPlayer + Okto DAC8 Pro)*

---

## Capítulo 1. El Dominio Digital de Precisión y el Transporte Bit-Perfect
1. **¿Por qué procesar en 64 bits de coma flotante a 96 kHz?**
   * El audio digital de consumo llega en enteros de 16 o 24 bits (`S16LE` / `S24LE`). Si aplicamos múltiples filtros IIR en cascada, atenuación digital de volumen y suma de bandas en 24 bits fijos, los errores de redondeo se acumulan en forma de ruido de cuantificación y pérdida de microdetalle.
   * **CamillaDSP** convierte la entrada en **coma flotante IEEE 754 de 64 bits (`float64`)**, ofreciendo más de 1.500 dB de rango dinámico interno antes de cuantificar al final hacia los 32 bits (`S32LE`) del DAC.
   * Trabajar a **96 kHz** sitúa la frecuencia de Nyquist en **48 kHz**, alejando los filtros de reconstrucción una octava entera por encima del espectro audible y eliminando el *pre-ringing* y el desfase en la banda de 15–20 kHz.
2. **Arquitectura ALSA Loopback de Latencia Cero (`snd-aloop`):**
   * Roon Bridge o HQPlayer entregan el flujo PCM en el dispositivo virtual de reproducción `hw:Loopback,0,0` y CamillaDSP captura exactamente las mismas muestras desde `hw:Loopback,1,0` sin mezcladores del sistema operativo ni resamplers ocultos.

---

## Capítulo 2. Integración Híbrida con Roon, HQPlayer y Okto DAC8 Pro (Límites más allá de 96 kHz)
1. **Topología recomendada: `Roon Core ➔ HQPlayer ➔ ALSA Loopback (96 kHz) ➔ CamillaDSP ➔ Okto DAC8 Pro`**
   * **Roon** gestiona la biblioteca, metadatos y envío bit-perfect hacia **HQPlayer**.
   * **HQPlayer** realiza el sobremuestreo (*upsampling*) de cualquier frecuencia original (44.1 / 48 / 88.2 / 96 / 192 kHz) utilizando filtros de interpolación de fase lineal o mínima (`poly-sinc-gauss`, `sinc-M`) con conformado de ruido (`LNS15`) hacia una **frecuencia maestra fija de 96 kHz / 32-bit PCM**.
   * **Nota clave:** CamillaDSP procesa exclusivamente **PCM**; en HQPlayer debe seleccionarse siempre salida **PCM** (nunca moduladores SDM/DSD hacia CamillaDSP).
2. **¿Qué ocurre si subimos por encima de 96 kHz (ej. 192 kHz)?**
   * **Reloj único (`samplerate` fijo):** CamillaDSP mantiene un reloj fijo por perfil YAML. Fijar la salida de HQPlayer a `96 kHz` (o `192 kHz`) evita cualquier desajuste entre pistas de distinta resolución.
   * **Filtros IIR (Crossover, EQ Paramétrico, Dinámica, Tilt EQ):** Funcionan sin limitación acústica a 192 kHz y con curvatura aún más fiel cerca de 20 kHz. En subgraves (< 30 Hz), la baja relación `f0 / fs` queda totalmente protegida gracias al motor interno de 64-bit float.
   * **Filtros FIR (Convolución de Fase Lineal):** Al duplicar la frecuencia de 96 kHz a 192 kHz se necesita el **doble de taps** para mantener la misma resolución en graves (ej. de 8.192 a 16.384 taps) y el doble de velocidad de cálculo (~4× de consumo de CPU en 6–8 canales). Además, un archivo `.wav` de impulso FIR generado a 96 kHz **no es intercambiable** con 192 kHz.
   * **Punto dulce de ingeniería:** **96 kHz / 32-bit** ofrece el equilibrio óptimo entre pureza temporal, longitud de filtros FIR multicanal y holgura térmica/CPU (~5–8%) en Raspberry Pi con los 8 canales del Okto DAC8 Pro.

---

## Capítulo 3. Divisores de Frecuencia Activos (Solapa 2: CROSSOVER 3 VIAS)
* **Por qué el filtrado activo supera al pasivo:** Elimina bobinas y condensadores en serie con los transductores, proporciona amortiguamiento directo del amplificador sobre cada altavoz y permite ajuste independiente de ganancia y retardo temporal.
* **Topología Linkwitz-Riley (LR24 / LR48 dB/oct):** Dos filtros Butterworth en cascada producen una caída de `-6 dB` en la frecuencia de cruce y **0° de diferencia de fase relativa** entre vías adyacentes, garantizando una respuesta en potencia plana en el eje de escucha.
* **Alineación Temporal (Delay en ms / mm):** Compensa el desplazamiento físico entre el centro acústico del tweeter, el medio y el woofer (`1 ms ≈ 34,3 cm` a 20 °C).

---

## Capítulo 4. Ecualización IIR vs. Convolución FIR y Calibración de Sala (Solapas 3, 4, 5 y 6)
* **Filtros IIR (Biquads — Solapa 3):** Mínima latencia, ideales para corregir modos propios de la sala por debajo de la frecuencia de Schroeder (~200–300 Hz) donde el recinto se comporta como fase mínima.
* **Convolución FIR (Fase Lineal — Solapa 4):** Permite corregir magnitud y fase de forma independiente sin introducir rotación de fase en los cruces.
* **Medición Acústica REW + UMIK-1 (Solapa 5) y Modos de Sala (Solapa 6):** Barrido logarítmico de 20 Hz a 24 kHz, cálculo de modos axiales (`f = c / 2L`), tiempo de reverberación `RT60` y regla del 38% para el punto de escucha.

---

## Capítulo 5. Control Dinámico y Procesamiento DAW Nativo de Latencia Cero (Solapa 8: DINAMICA PRO)
1. **Banco A — Dinámica Pro de Estudio:**
   * **Filtro Subsónico (15–45 Hz):** Protege la excursión mecánica (`Xmax`) de los woofers frente a resonancias infrasónicas.
   * **Compresor Dinámico:** Control transparente de picos mediante Threshold, Ratio, Attack, Release y Make-up Gain.
   * **Expansor / Puerta de Ruido (Noise Gate):** Atenúa el ruido de fondo en pasajes silenciosos sin cortes abruptos.
   * **Loudness Fisiológico (Fletcher-Munson):** Compensa la pérdida de sensibilidad del oído humano en graves y agudos extremos a bajo volumen.
2. **Banco B — Add-ins DAW Nativos en CamillaDSP (0.0 ms de latencia adicional):**
   * **Matriz Mid / Side (Escena Estéreo):** Ajusta la relación entre el centro (`Mid = L + R`) y la amplitud lateral (`Side = L - R`) desde `0%` (Mono) hasta `160%` (escena holográfica).
   * **Color Analógico (Triodo Válvulas vs. Cinta Magnética):** Modelado espectral nativo a 96 kHz sin latencia extra para aportar calidez armónica o pegada en graves.
   * **Crossfeed Binaural / Auriculares:** Mezcla cruzada filtrada y retardada entre canales L/R para naturalizar escuchas con separación extrema.
   * **Tilt EQ & Excitador de Aire (12 kHz Pultec):** Inclinación tonal de un solo mando (`-6.0 dB` Cálido a `+6.0 dB` Brillante alrededor de 1 kHz) + realce sedoso de aire en `12 kHz`.

---

## Capítulo 6. Protocolo de Puesta en Marcha Segura con Okto DAC8 Pro (Solapa 9: CONFIG)
1. Conectar el **Okto DAC8 Pro** por USB a la Raspberry Pi y seleccionar **Pure USB / USB** en el panel frontal del DAC.
2. Verificar en **9. CONFIG** o mediante `aplay -l` el identificador ALSA (`hw:DAC8PRO,0`).
3. Confirmar en **2. CROSSOVER 3 VIAS** que los filtros paso alto de los tweeters (`Ch 1–2`) y paso banda de los medios (`Ch 3–4`) están activos antes de subir el volumen maestro desde `-40 dB`.

---

## Capítulo 7. Auditoría Visual del Pipeline, Skins y Biblioteca PEQ por Driver (Solapas 3 y 9)
* **Pipeline Visual por Canal (Solapa 9. CONFIG):** Representación gráfica en serie (`INPUT ➔ MIXER ➔ Crossover ➔ PEQ ➔ FIR ➔ Add-ins DAW ➔ OUTPUT`) para cada canal físico del Okto DAC8 Pro (`Channel 0` a `Channel 5/7`), junto con el inspector en vivo de búferes ALSA, *rate adjust*, muestras saturadas (*clipped*) y exportación YAML.
* **Biblioteca de Curvas PEQ por Driver y Canal (Multivía):**
  * Permite guardar curvas personalizadas directamente desde el **Ecualizador Paramétrico** (`Guardar Curva`), importar ficheros `ParametricEQ.txt` exportados desde **REW (Room EQ Wizard)** y asignar una curva predeterminada independiente para cada vía física (`OUT 1 GR L` a `OUT 6 AG R`), ideal para calibrar transductores individuales en sistemas activos multiamplificados.


---

## Capítulo 8. Visor Multifunción, Ruta de Señal Roon, Pantalla HDMI y Migración a Raspberry Pi 5
* **Visor Central de 3 Modos (Solapa 1. ESCUCHA):**
  1. **Goniómetro Estéreo + RTA:** Osciloscopio vectorial X/Y de fase y analizador de espectro en tiempo real.
  2. **Altavoces Personalizados + Vúmetros LED:** Muestra las imágenes reales de tus cajas acústicas izquierda y derecha (configurables desde *9. CONFIG*) flanqueadas por columnas de 20 LEDs verticales en tiempo real.
  3. **Portada + Contraportada HD con Lupa:** Descarga automáticamente la portada frontal y la contraportada (o fotografía oficial del artista) desde *MusicBrainz Cover Art Archive / Deezer*, permitiendo ampliar cualquiera de ellas a pantalla completa (`1x / 2.2x / 3.5x`) para leer créditos y notas del libreto, además de enlaces directos a *Wikipedia*, *Discogs*, *AllMusic* y *MusicBrainz*.
* **Ruta de Señal (`Signal Path`) y Protección `Auto-Headroom`:**
  * CamillaDSP procesa internamente en **coma flotante de 64 bits (`float64`)** sin pérdida de resolución matemática.
  * Al pulsar la insignia **`★ 64-BIT FLOAT • SIN PÉRDIDA`**, se despliega el diagrama vertical estilo Roon con cada etapa activa.
  * El interruptor **`Auto-Headroom`** monitoriza el pico máximo de cada pista (`dBFS`) y atenúa suavemente el volumen maestro (`-1.5 dB`) si detecta riesgo de *clipping* (`> -0.5 dBFS`).
* **Calibración UMIK-1 y Topología Sincronizada (`2V / 3V / 4V`):**
  * En *9. CONFIG* (y en *6. ROOM EQ*) puedes cargar el fichero `.txt` / `.cal` oficial de tu micrófono **UMIK-1**.
  * Cambiar entre **2 Vías (4ch)**, **3 Vías (6ch)** y **4 Vías (8ch)** actualiza automáticamente la telemetría superior (`2V/3V/4V`), los canales de *Alineación Temporal*, la *Matriz de Ruteo de Dinámica Pro*, los *Predeterminados PEQ por Canal* y el *Pipeline Visual*.
* **Pantalla Informativa HDMI (`/display`) y Hardware Raspberry Pi 5 + HiFiBerry Studio DAC8x:**
  * La ruta **`http://<IP>:5000/display`** ofrece una interfaz pasiva de 3 columnas (Carátula + Reseña con auto-scroll, Altavoces + LEDs + Ruta de Señal, y Volumen + Reloj + Vúmetros por vía) diseñada para salidas HDMI en modo kiosko.
  * El script **`install_pi5_studio_dac8x.sh`** automatiza la instalación en una **Raspberry Pi 5** con tarjeta **HiFiBerry Studio DAC8x (salida balanceada DB25 estándar Tascam)** y **HQPlayer NAA**.


---

## Capitulo 9. Escena Espacial Estereo (Solapa 8. Dinamica Pro -> D) Escena)
* **Ubicacion en la cadena:** Se inserta en el bus estereo previo al divisor de vias (Pre-Xover) y devuelve siempre 2 canales hacia el crossover activo.
* **Modos conmutables:**
  1. **OFF (Bypass):** Elimina las etapas sp3d_ del pipeline activo.
  2. **RACE / XTC 3D:** Cancelacion de diafonia con ramas cruzadas retardadas (Delay submuestra en ms), filtradas (Highpass y Lowpass), atenuadas e invertibles en fase.
  3. **Mid/Side Panoramico:** Matriz de codificacion/decodificacion Mid (L+R) y Side (L-R) con filtro paso alto Mono-Bass en Side.
  4. **Convolucion 2x2 True Stereo:** Matriz cruzada con archivos .wav (L->L, R->R, R->L y L->R) almacenados en /home/diro/camilladsp/fir/spatial/ y control de headroom.
* **Controles maestros y utilidades:**
  * **Mezcla Dry/Wet (0 % a 100 %):** Propaga los canales Dry en paralelo por los mezcladores sp3d_ para dosificar la mezcla con la senal original.
  * **Solo Side (L - R):** Monitoriza unicamente la diferencia espacial para ajustar el corte Mono-Bass Side HP y la anchura.
  * **Auto-Gain:** Compensa nivel percibido (+1.5 dB en RACE, +1.0 dB en Mid/Side y +2.0 dB en Convolucion 2x2).
  * **Balance Foco (dB y ms):** Micro-ajuste de foco central (+-1.5 dB y +-0.20 ms submuestra).
  * **Presets y calculadora geometrica:** Ajustes rapidos (Vocal / Acustico, Jazz / Directo, Orquesta / Sala y Estereo Antiguo) y calculo de retardo en ms a partir de la separacion entre cajas y la distancia al oyente en cm.
