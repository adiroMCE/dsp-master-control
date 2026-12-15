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

### Notas tecnicas extendidas (Solapa 1. ESCUCHA y Telemetria)
* **Telemetria superior con topologia activa:** La barra superior informa en tiempo real del estado del motor, las vias activas (2V, 3V o 4V), la frecuencia de muestreo (96 kHz), la carga de CPU y la temperatura del SoC.
* **Visor central de 3 modos con ocultacion dinamica del RTA:** Alterna entre Goniometro + RTA, Altavoces personalizados L/R con 20 LEDs verticales por canal y Portada + Contraportada HD. Al elegir Altavoces o Portada se oculta #rtaCanvas para aprovechar toda la altura vertical de la tarjeta.
* **Resena elastica y enlaces de consulta directa:** La caja editorial crece hasta llenar el alto libre de la columna izquierda y solo muestra barra de desplazamiento cuando el texto supera ese espacio. Exige coincidencia del apellido del artista en Wikipedia (evitando recopilatorios homonimos) y enlaza directamente a Wikipedia, Discogs, AllMusic y MusicBrainz.
* **Ruta de Senal (Signal Path) y Auto-Headroom:** CamillaDSP trabaja internamente en coma flotante de 64 bits (float64), por lo que encadenar filtros y add-ins no pierde resolucion matematica; solo degradan la salida el recorte digital por encima de 0.0 dBFS o la falta de CPU. Auto-Headroom mide el pico por pista (reiniciando al cambiar de tema) y atenua -1.5 dB si supera -0.5 dBFS.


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

### Notas tecnicas extendidas (Solapa 2. RUTEO / VIAS y Alineacion)
* **Escalado dinamico por topologia (2V / 3V / 4V):** Al cambiar el numero de vias en 9. CONFIG, tanto /api/status como buildAlignBoard() adaptan sus indices y filas a stripNames.length (4 canales en 2V, 6 en 3V y 8 en 4V), evitando errores de indice fuera de rango (list index out of range) cuando no existen canales de medios o subgraves.
* **Alineacion temporal e inversion de polaridad:** Cada via ajusta su retardo en pasos de 0.05 ms (equivalentes a 1.715 cm en aire a 343 m/s) y conmuta la polaridad (0 / 180 grados) para sumar en fase en el punto de cruce acustico.


---

## Capítulo 3. Divisores de Frecuencia Activos (Solapa 2: CROSSOVER 3 VIAS)
* **Por qué el filtrado activo supera al pasivo:** Elimina bobinas y condensadores en serie con los transductores, proporciona amortiguamiento directo del amplificador sobre cada altavoz y permite ajuste independiente de ganancia y retardo temporal.
* **Topología Linkwitz-Riley (LR24 / LR48 dB/oct):** Dos filtros Butterworth en cascada producen una caída de `-6 dB` en la frecuencia de cruce y **0° de diferencia de fase relativa** entre vías adyacentes, garantizando una respuesta en potencia plana en el eje de escucha.
* **Alineación Temporal (Delay en ms / mm):** Compensa el desplazamiento físico entre el centro acústico del tweeter, el medio y el woofer (`1 ms ≈ 34,3 cm` a 20 °C).

### Notas tecnicas extendidas (Solapa 3. AJUSTE FINO y PEQ por Via)
* **Orden visual automatico por frecuencia ascendente (Fc):** En renderStudioBands() las tarjetas de filtro se ordenan de izquierda a derecha de menor a mayor frecuencia (a.freq - b.freq) conservando su indice real de edicion y color para no alterar el filtro seleccionado al modificar ganancia o Q.
* **Conservacion de filtros al cambiar plantilla de vias:** Al pasar de 3 vias a 2 vias se carga una configuracion limpia de 4 canales sin filtros PEQ previos; para recuperar un ajuste anterior basta volver a 3 vias o cargar la memoria guardada (A, B, C o D) en 7. MONITOR PRO.


---

## Capítulo 4. Ecualización IIR vs. Convolución FIR y Calibración de Sala (Solapas 3, 4, 5 y 6)
* **Filtros IIR (Biquads — Solapa 3):** Mínima latencia, ideales para corregir modos propios de la sala por debajo de la frecuencia de Schroeder (~200–300 Hz) donde el recinto se comporta como fase mínima.
* **Convolución FIR (Fase Lineal — Solapa 4):** Permite corregir magnitud y fase de forma independiente sin introducir rotación de fase en los cruces.
* **Medición Acústica REW + UMIK-1 (Solapa 5) y Modos de Sala (Solapa 6):** Barrido logarítmico de 20 Hz a 24 kHz, cálculo de modos axiales (`f = c / 2L`), tiempo de reverberación `RT60` y regla del 38% para el punto de escucha.

### Notas tecnicas extendidas (Solapa 4. ANALIZADOR + EQ)
* **Doble modo Parametrico / Grafico de 30 bandas:** Permite alternar entre filtros biquad parametricos (Peaking, Lowshelf, Highshelf, Lowpass y Highpass con Fc, ganancia y Q libres) y ecualizacion grafica de tercio de octava con puesta a plano (0 dB) en un clic.
* **Correlacion de fase y lectura en vivo:** La barra de correlacion (-1 a +1) situada bajo los vumetros por via y encima de los 8 perfiles FIR detecta inversiones de polaridad o excesos de contenido lateral (L - R) antes de aplicar correcciones agresivas.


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

### Notas tecnicas extendidas (Solapa 5. CROSSOVER y Perfiles FIR)
* **Topologias Linkwitz-Riley de 2, 3 y 4 vias (4, 6 u 8 canales):** En cajas de 2 vias con trompeta superior (mayor directividad), el cruce acustico controla la dispersion fuera de eje y facilita despues la cancelacion de diafonia (RACE/XTC) al reducir reflexiones laterales tempranas.
* **Convolucion FIR de fase lineal (.wav):** Las 8 ranuras rapidas de Perfiles FIR en 1. ESCUCHA cargan impulsos .wav a la frecuencia maestra (96 kHz) manteniendo margen de seguridad (headroom) frente a picos intermuestra antes de atacar el DAC multicanal.


---

## Capítulo 6. Protocolo de Puesta en Marcha Segura con Okto DAC8 Pro (Solapa 9: CONFIG)
1. Conectar el **Okto DAC8 Pro** por USB a la Raspberry Pi y seleccionar **Pure USB / USB** en el panel frontal del DAC.
2. Verificar en **9. CONFIG** o mediante `aplay -l` el identificador ALSA (`hw:DAC8PRO,0`).
3. Confirmar en **2. CROSSOVER 3 VIAS** que los filtros paso alto de los tweeters (`Ch 1–2`) y paso banda de los medios (`Ch 3–4`) están activos antes de subir el volumen maestro desde `-40 dB`.

### Notas tecnicas extendidas (Solapa 6. ROOM EQ y Calibracion UMIK-1)
* **Fichero de calibracion del microfono UMIK-1 (.txt / .cal):** Compensa la respuesta en frecuencia del microfono USB (curva de 0 grados para eje directo y 90 grados para medicion vertical en sala) antes de calcular filtros de correccion modal.
* **Biblioteca PEQ por driver/canal e importador REW:** Permite importar filtros parametricos exportados desde REW y guardar curvas independientes por transductor o via, conservando margen negativo en los realces para no saturar por encima de 0.0 dBFS.


---

## Capítulo 7. Auditoría Visual del Pipeline, Skins y Biblioteca PEQ por Driver (Solapas 3 y 9)
* **Pipeline Visual por Canal (Solapa 9. CONFIG):** Representación gráfica en serie (`INPUT ➔ MIXER ➔ Crossover ➔ PEQ ➔ FIR ➔ Add-ins DAW ➔ OUTPUT`) para cada canal físico del Okto DAC8 Pro (`Channel 0` a `Channel 5/7`), junto con el inspector en vivo de búferes ALSA, *rate adjust*, muestras saturadas (*clipped*) y exportación YAML.
* **Biblioteca de Curvas PEQ por Driver y Canal (Multivía):**
  * Permite guardar curvas personalizadas directamente desde el **Ecualizador Paramétrico** (`Guardar Curva`), importar ficheros `ParametricEQ.txt` exportados desde **REW (Room EQ Wizard)** y asignar una curva predeterminada independiente para cada vía física (`OUT 1 GR L` a `OUT 6 AG R`), ideal para calibrar transductores individuales en sistemas activos multiamplificados.

### Notas tecnicas extendidas (Solapa 7. MONITOR PRO y Memorias A-D)
* **Comparacion A/B/C/D y recuperacion de topologia:** Las memorias guardan el estado completo de CamillaDSP (mezclador de vias, filtros IIR/FIR, retardos y ganancias), permitiendo alternar entre ajustes distintos o recuperar una configuracion completa de 3 vias tras probar una plantilla limpia de 2 vias.
* **Matriz de ruteo dinamica en 8. DINAMICA PRO:** En la sub-pestana C) Matriz Ruteo por Via, getWaysColumnsForMatrix() adapta automaticamente las columnas entre Global Estereo + Woofers/Agudos (2V), Woofers/Medios/Tweeters (3V) y Subwoofers/Woofers/Medios/Tweeters (4V).


---

## Capitulo 8. Visor Multifuncion, Ruta de Senal Roon, Pantalla HDMI y Hardware Pi 5

### 8.1. Visor Central de 3 Modos (Solapa 1. ESCUCHA)
* **Goniometro Estereo + RTA:** Osciloscopio vectorial X/Y de fase junto al analizador de espectro en tiempo real; al cambiar a los otros dos modos, el lienzo RTA se oculta para ceder toda la altura vertical de la tarjeta.
* **Altavoces Personalizados (L / R) + Vumetros LED:** Muestra imagenes independientes para la caja izquierda (L) y derecha (R) subidas desde 9. CONFIG (util en cajas asimetricas con trompeta o puerto bass-reflex en espejo), flanqueadas por columnas verticales de 20 LEDs por canal en tiempo real.
* **Portada + Contraportada HD con Lupa:** Consulta el release-group completo en MusicBrainz y Cover Art Archive para localizar la contraportada en cualquier edicion (CD, LP o remaster); si no existe trasera, muestra una fotografia oficial del artista desde Deezer. Al pulsar cualquier caratula se abre un visor panoramico (96vw x 92vh) con zoom por pasos (1x, 2.2x y 3.5x) para leer creditos pequenos.
* **Contexto Editorial y Enlaces Directos:** Caja de resena con altura elastica (solo activa barra de desplazamiento si el texto excede el alto libre), filtro por apellido del artista en Wikipedia y cuatro accesos directos al disco en curso: Wikipedia, Discogs, AllMusic y MusicBrainz.

### 8.2. Ruta de Senal (Signal Path) y Gestion Activa de Clipping
* **Precision interna en 64 bits (float64):** Encadenar filtros IIR, FIR, dinamica y procesadores espaciales no degrada la resolucion porque CamillaDSP opera en coma flotante IEEE-754 de 64 bits (mas de 1.500 dB de rango dinamico teorico). Solo degradan la salida el recorte digital por encima de 0.0 dBFS o la saturacion de CPU.
* **Arbol vertical estilo Roon:** Al pulsar la insignia superior de Ruta de Senal se despliega cada etapa activa diferenciando pasos sin perdida (morado) y procesados DSP (azul cielo).
* **Auto-Headroom y lectura de pico por tema:** Registra el pico maximo (dBFS) y el margen disponible de la pista en curso (reiniciandolo al cambiar de cancion); si Auto-Headroom esta activo y la salida supera -0.5 dBFS, atenuara el volumen maestro en pasos de -1.5 dB.
* **Correlacion de Fase:** Barra de correlacion (-1 a +1) situada debajo de los vumetros por via y encima de los 8 botones de Perfiles FIR.

### 8.3. Topologia Sincronizada (2V / 3V / 4V), Calibracion UMIK-1 y Orden PEQ
* **Sincronizacion por vias:** Al alternar entre 2 vias (4 ch), 3 vias (6 ch) y 4 vias (8 ch) en 9. CONFIG se actualizan el indicador superior (2V / 3V / 4V), las filas de Alineacion Temporal, las columnas de la Matriz de Ruteo en Dinamica Pro, los selectores PEQ y el Pipeline Visual.
* **Orden automatico por frecuencia (Fc):** Las tarjetas del ecualizador parametrico se ordenan visualmente de izquierda a derecha de menor a mayor frecuencia de corte manteniendo su indice de edicion.
* **Calibracion del microfono UMIK-1 (.txt / .cal):** Permite cargar o quitar el fichero oficial de calibracion (0 o 90 grados) tanto en 9. CONFIG como en ROOM EQ.

### 8.4. Pantalla Informativa HDMI (/display) y Hardware Raspberry Pi 5 + Studio DAC8x
* **Salida HDMI en 3 columnas (/display):** Izquierda con portada, creditos y resena con auto-scroll; centro con altavoces L/R, 24 LEDs verticales y Ruta de Senal; derecha con reloj, volumen maestro, telemetria y vumetros de salida por via.
* **Cableado de video y audio en Pi 5:** La salida de video usa cable Micro-HDMI (Macho) a HDMI estandar (Macho) conectado en HDMI0 (el puerto mas cercano a la toma USB-C de corriente). Para el HiFiBerry Studio DAC8x se emplea manguera DB25 a 8 XLR bajo norma Tascam (AES59), como el Cordial CCFD 1,5 DMT de 1,5 m.

---

## Capitulo 9. Escena Espacial Estereo para 2 Altavoces (8. Dinamica Pro -> D) Escena)

### 9.1. Ubicacion en la Cadena y Motores Conmutables (Pre-Xover)
* **Arquitectura Pre-Xover:** Se inserta sobre el bus estereo (2 canales) antes del divisor de vias para actuar de forma coherente sobre todas las vias de cada caja y devolver siempre 2 canales al crossover activo. En cajas con trompeta superior (mayor directividad), la cancelacion de diafonia resulta mas nitida al excitar menos reflexiones laterales.
* **OFF (Bypass):** Elimina las etapas sp3d_ del pipeline activo y deja el recorrido estereo directo sin procesar.
* **RACE / XTC 3D (Cancelacion de diafonia):** Expande internamente 2ch -> 4ch para enviar a cada canal una copia cruzada del canal opuesto con retardo submuestra (0.04 a 0.60 ms), filtro paso alto (40 a 400 Hz), filtro paso bajo en agudos (1500 a 14000 Hz, tipicamente 4000 a 6000 Hz para evitar aspereza), atenuacion (-14.0 a -1.0 dB), ganancia directa (-6.0 a 0.0 dB) e inversion de polaridad.
* **Mid/Side Panoramico (M/S Widener):** Separa la senal en Mid (L + R, voces y bajo centrados) y Side (L - R, ambiente y reverberacion). Subir Side (+1.5 a +3.5 dB) con paso alto Mono-Bass en Side (120 a 150 Hz) mantiene los graves centrados mientras abre la escena sin exigir posicion fija de cabeza.
* **Convolucion Estereo 2x2 (True Stereo):** Carga hasta cuatro impulsos .wav (L->L, R->R, R->L y L->R) desde /home/diro/camilladsp/fir/spatial/ con control de headroom (-12.0 a 0.0 dB) para filtros XTC o binaurales calculados para la sala.

### 9.2. Controles Maestros de Mezcla, Comparacion y Foco Central
* **Crossfade / Mezcla Dry / Wet (0 % a 100 %):** Permite dosificar cuanto efecto espacial mezclas con la senal estereo original para grabaciones muy paneadas (jazz de los 50-60) donde el 100 % resulta exagerado. A nivel interno propaga los canales Dry en paralelo por los mezcladores sp3d_ y los combina con la salida procesada (Wet) en el mezclador final sp3d_post_sum.
* **Conmutador Solo Side (escucha de la diferencia L - R):** Deja oir unicamente la informacion espacial y de reverberacion de la grabacion para ajustar al milimetro el corte Mono-Bass Side HP y la anchura sin enganarte con el volumen. Sustituye la salida final por (L - R) / 2 en ambos altavoces.
* **Compensacion automatica de sonoridad (Auto-Gain):** Iguala el nivel percibido al alternar entre OFF (Bypass), RACE / XTC 3D, Mid/Side Panoramico y Convolucion 2x2 para comparar escena real y no diferencias de volumen. Compensa automaticamente la caida de nivel tipica de cada modo (+1.5 dB en race, +1.0 dB en ms y +2.0 dB en conv2x2).
* **Micro-balance de foco central (+-1.5 dB / +-0.20 ms):** Corrige pequenas asimetrias de sala o de posicion de escucha para clavar la voz solista justo en el centro entre las dos trompetas. Valores positivos inclinan y retardan ligeramente L para desplazar la voz hacia R; valores negativos hacen lo inverso sobre R mediante Delay submuestra.

### 9.3. Presets Rapidos y Calculadora Geometrica (cm -> ms)
* **Presets rapidos por tipo de grabacion:** Botones de un clic para Vocal / Acustico (0.16 ms, -6.0 dB), Jazz / Directo (0.22 ms, -4.5 dB), Orquesta / Sala Grande (0.26 ms, -3.5 dB) y Estereo Antiguo / Pan Duro (modo Mid/Side con Mid +1.0 dB, Side -2.5 dB y Side HP 150 Hz).
* **Calculadora geometrica XTC (cm -> ms):** A partir de la separacion entre cajas (cm), la distancia al oyente (cm) y una distancia interaural de 17.5 cm (0.0875 m por lado a 343 m/s), calcula y aplica directamente el retardo de cancelacion en ms.


---

## Capitulo 10. Pestana PIPELINE (Inspeccion y Edicion Flotante por Casilla)
* **Acceso directo:** Pestana PIPELINE en la barra superior (extraida de CONFIG para despejar los ajustes del sistema).
* **Popover flotante junto al bloque:** Al pulsar cualquier filtro, crossover o mezclador se abre una ventana compacta posicionada al lado de la casilla pulsada (con reajuste automatico para no salirse de la pantalla) que valida con CamillaDSP antes de activar cambios.
* **Edicion de filtros y mezcladores:** Permite regular freq, gain, q, delay y subsample en filtros, asi como ganancia (dB), Mute (M) e inversion de polaridad (Inv) por ruta Out <- In en mezcladores.
* **Casilla Input (Ruta de la senal 64-bit):** Abre la auditoria vertical desde Roon / HQPlayer NAA y ALSA Loopback hasta la conversion a 64-bit Float, divisor activo, ecualizacion/FIR, volumen maestro y salida DAC.
* **Casilla Output (Resumen de ajustes activos):** Resume topologia, dispositivo de salida, volumen, mute, clipped samples, estado de D) Escena (modo, Dry/Wet, Auto-Gain, balance dB/ms y Solo Side) y lista de filtros cargados.

### 10.1. Verificador Fisico Seguro de Canales (OUT 1 a OUT 8)
* **Proposito:** Comprobar una manguera DB25 a 8 XLR (norma Tascam en el HiFiBerry Studio DAC8x) antes de dar nivel real a las etapas, evitando enviar graves a un tweeter o cruzar L y R.
* **Funcionamiento interno:** Al pulsar OUT 1..OUT 8, el servidor guarda el pipeline activo en memoria, silencia las demas salidas y deja activa unicamente la salida elegida a -24 dB con filtro de proteccion segun la topologia activa (2V, 3V o 4V). Al pulsar PARAR PRUEBA restaura el pipeline original intacto.

### 10.2. Comparador Instantaneo A/B con Volumen Igualado (A/B: A, ->B y Barra espaciadora)
1. **Fijar referencia en B:** Con el sonido base que te gusta, pulsa ->B. El boton muestra B OK durante un segundo tras copiar la configuracion completa de CamillaDSP en la ranura B.
2. **Probar cambios en A:** Modifica un filtro o mezclador desde el popover flotante de PIPELINE, el crossover o D) Escena; esa variante queda en la ranura activa A.
3. **Conmutar sin salto de volumen:** Pulsa A/B: A o pulsa la Barra espaciadora (desactivada automaticamente cuando el foco esta en un input, textarea o select). El motor guarda el estado actual en su ranura, carga el contrario, lo valida contra CamillaDSP y vuelve a fijar exactamente el mismo volumen maestro en dB para comparar timbre y escena sin engano de sonoridad.

### 10.3. Pila Deshacer de los Ultimos 10 Cambios (Deshacer (N))
* **Proposito:** Revertir al instante un tecleo accidental en el popover flotante de PIPELINE (por ejemplo 50 Hz en lugar de 5000 Hz en un paso alto de agudos).
* **Funcionamiento interno:** Cada POST /api/pipeline/node guarda una copia profunda de la configuracion previa antes de activar la nueva (conservando los ultimos 10 pasos). Pulsar Deshacer (N) extrae la ultima instantanea, la valida con CamillaDSP, la reactiva y actualiza el tablero.

### 8.5. Insignia de Escena Activa y Aviso de Solo Side en Pantalla HDMI (/display)
* **Proposito:** Saber desde el sofa si el sistema suena en estereo directo o con procesado espacial Pre-Xover, y evitar escuchar un disco entero con Solo Side activo por descuido.
* **Funcionamiento interno:** La vista /display consulta /api/spatial3d cada 2 segundos y actualiza una insignia superior fija con el modo activo (OFF, RACE 3D con Dry/Wet y retardo en ms, M/S con ganancia Side y Dry/Wet, o CONV 2x2). Si solo_side esta activo, cambia a borde y texto ambar mostrando AVISO: SOLO SIDE (L - R) ACTIVO.
