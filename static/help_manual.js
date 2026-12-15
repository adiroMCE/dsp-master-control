const DSP_MANUAL_CHAPTERS = [
  {
    id: "escucha", num: "Cap. 1", title: "ESCUCHA — Vúmetros Luxman, Roon y Perfiles FIR",
    summary: "Supervisión estéreo, metadatos Roon, perfiles FIR globales y correlación de fase.",
    svg: `<svg viewBox="0 0 600 110" style="width:100%;border-radius:8px;background:#0b101b;border:1px solid #2b3852;"><rect x="12" y="14" width="175" height="82" rx="6" fill="#131b2b" stroke="#38bdf8"/><text x="99" y="42" fill="#38bdf8" font-size="10" font-weight="bold" text-anchor="middle">ROON + 4 PERFILES FIR</text><text x="99" y="64" fill="#cbd5e1" font-size="9" text-anchor="middle">Carátula • Toggle FIR ON/OFF</text><circle cx="295" cy="55" r="38" fill="#041209" stroke="#22c55e"/><ellipse cx="295" cy="55" rx="12" ry="28" transform="rotate(-20 295 55)" fill="none" stroke="#4ade80" stroke-width="2"/><text x="295" y="102" fill="#86efac" font-size="8.5" text-anchor="middle">Goniómetro + Correlación</text><rect x="395" y="14" width="192" height="82" rx="6" fill="#131b2b" stroke="#f59e0b"/><rect x="410" y="24" width="76" height="44" rx="4" fill="#f6dd95"/><line x1="448" y1="64" x2="470" y2="34" stroke="#dc2626" stroke-width="2"/><rect x="496" y="24" width="76" height="44" rx="4" fill="#f6dd95"/><line x1="534" y1="64" x2="556" y2="34" stroke="#dc2626" stroke-width="2"/><text x="491" y="84" fill="#fbbf24" font-size="9" font-weight="bold" text-anchor="middle">Vúmetros Luxman (Modo Retro)</text></svg>`,
    steps: [
      "<strong>Modo Retro / Lab:</strong> Alterna arriba a la derecha entre barras LED y los vúmetros analógicos Luxman.",
      "<strong>Perfiles FIR (Toggle):</strong> Pulsa <em>Ref. Lineal, Harman, Cine o Válvulas</em> para activarlos; vuelve a pulsar el activo para liberarlo.",
      "<strong>Fase y Goniómetro:</strong> Verifica que la correlación esté hacia <strong>+1</strong> y el trazo sea equilibrado."
    ,
      "<strong>💡 Consejo Práctico — Pausa Roon antes de medir:</strong> Como Roon y las mediciones comparten <code>hw:Loopback</code>, pon Roon en Pausa antes de lanzar barridos o pulsos de alineación.",
      "<strong>💡 Consejo Práctico — Volumen de seguridad:</strong> Antes de activar un perfil FIR nuevo o hacer pruebas, sitúa el Volumen Maestro alrededor de <strong>-25 dB / -20 dB</strong>.",
      "<strong>Visor Central de 3 Modos:</strong> Alterna entre Goniometro + RTA, Altavoces L/R personalizados con 20 LEDs verticales por canal y Portada + Contraportada HD (MusicBrainz/Cover Art Archive con respaldo de foto del artista en Deezer). Al cambiar a Altavoces o Portada se oculta #rtaCanvas para aprovechar toda la altura.",
      "<strong>Lupa HD y Resena Elastica:</strong> Pulsa cualquier caratula para abrir el visor de 96vw x 92vh con zoom 1x / 2.2x / 3.5x. La caja de resena crece segun el alto libre, exige coincidencia del apellido del artista en Wikipedia y enlaza a Wikipedia, Discogs, AllMusic y MusicBrainz.",
      "<strong>Ruta de Senal (Signal Path) y Auto-Headroom:</strong> CamillaDSP procesa en coma flotante de 64 bits (float64), por lo que sumar filtros no pierde resolucion; solo degradan el clipping sobre 0.0 dBFS o la saturacion de CPU. Auto-Headroom mide el pico por pista y atenua -1.5 dB si supera -0.5 dBFS.",
      "<strong>Insignia de escena activa y aviso Solo Side en pantalla HDMI (/display):</strong> Cuando conectes el monitor o televisor por Micro-HDMI en HDMI0, la vista kiosko /display consulta /api/spatial3d cada 2 segundos y muestra arriba en el centro una pildora fija de estado: ESCENA: OFF (Estereo directo), ESCENA: RACE 3D con porcentaje Dry/Wet y retardo en ms, ESCENA: M/S con ganancia Side y porcentaje Dry/Wet, o ESCENA: CONV 2x2 con Dry/Wet. Si dejaste activado por olvido el conmutador Solo Side (L - R) en D) Escena, la pildora cambia a borde y texto ambar (AVISO: SOLO SIDE (L - R) ACTIVO) para detectarlo desde el sofa sin entrar a la web de control."
    ]
  },
  {
    id: "ruteo", num: "Cap. 2", title: "RUTEO / VIAS — Matriz DAC8x, PEQ Roon y FIR por Canal",
    summary: "Control individual de cada salida física (4, 6 u 8 canales), PEQ visual y FIR.",
    svg: `<svg viewBox="0 0 600 100" style="width:100%;border-radius:8px;background:#0b101b;border:1px solid #2b3852;"><rect x="14" y="18" width="110" height="64" rx="6" fill="#162033" stroke="#38bdf8"/><text x="69" y="54" fill="#38bdf8" font-size="10" font-weight="bold" text-anchor="middle">INPUT 1 / 2</text><rect x="148" y="14" width="438" height="72" rx="6" fill="#131b2b" stroke="#f59e0b"/><text x="367" y="38" fill="#fbbf24" font-size="10" font-weight="bold" text-anchor="middle">SALIDAS DAC8x (OUT 1..8)</text><text x="367" y="62" fill="#e2e8f0" font-size="9.5" text-anchor="middle">Selector L/R • PEQ Visual Roon (rueda = Q) • Crossover • FIR .WAV • Delay • Gain • Invert • Mute</text></svg>`,
    steps: [
      "<strong>PEQ Visual Roon:</strong> Arrastra los nodos de color en la curva y usa la <strong>rueda del ratón</strong> para cambiar el factor Q.",
      "<strong>FIR Individual:</strong> Sube o selecciona un impulso <code>.wav</code> dedicado por salida.",
      "<strong>Aislamiento:</strong> Usa <em>MUTE</em> e <em>INVERT (180°)</em> para comprobar sumas de fase entre vías."
    ,
      "<strong>💡 Consejo Práctico — Prueba de Fase en el Cruce:</strong> Pon ruido rosa, deja activas solo dos vías adyacentes (ej. Graves + Medios) y pulsa <strong>INVERT</strong> en una de ellas. Si el sonido cae en la zona de cruce, vuelve a 0°: significa que ambas vías están sumando correctamente.",
      "<strong>💡 Consejo Práctico — Control de Calidad (Q):</strong> Usa Q estrechos (<code>Q = 4 a 10</code>) solo para atenuar resonancias puntuales de sala, y Q anchos (<code>Q = 0.7 a 1.5</code>) para ajustes tonales suaves.",
      "<strong>Escalado 2V / 3V / 4V:</strong> Al cambiar vias en 9. CONFIG, /api/status y la matriz adaptan indices a 4, 6 u 8 canales sin errores de indice cuando no hay medios o subgraves.",
      "<strong>Orden automatico PEQ por Fc:</strong> Las tarjetas parametricas se muestran de menor a mayor frecuencia (a.freq - b.freq) conservando su indice real de edicion."]
  },
  {
    id: "ajuste", num: "Cap. 3", title: "AJUSTE FINO — Alineación (ms/cm), Memorias y YAML",
    summary: "Sincronización acústica de drivers, 4 memorias completas y guardado permanente.",
    svg: `<svg viewBox="0 0 600 100" style="width:100%;border-radius:8px;background:#0b101b;border:1px solid #2b3852;"><rect x="14" y="14" width="310" height="72" rx="6" fill="#131b2b" stroke="#38bdf8"/><text x="169" y="38" fill="#38bdf8" font-size="10" font-weight="bold" text-anchor="middle">ALINEACIÓN TEMPORAL (34.3 cm = 1.00 ms)</text><text x="169" y="62" fill="#cbd5e1" font-size="9" text-anchor="middle">Retrasa tweeters/medios • Botón RESET DELAYS (0.00 ms)</text><rect x="340" y="14" width="246" height="72" rx="6" fill="#131b2b" stroke="#f59e0b"/><text x="463" y="38" fill="#fbbf24" font-size="10" font-weight="bold" text-anchor="middle">MEMORIAS A-D + YAML</text><text x="463" y="62" fill="#cbd5e1" font-size="9" text-anchor="middle">Vuelca cambios a crossover_3vias.yml</text></svg>`,
    steps: [
      "<strong>Distancia Física:</strong> Introduce los centímetros de adelanto del tweeter respecto al woofer para alinear impulsos.",
      "<strong>Guardado Permanente:</strong> Pulsa <strong>GUARDAR EN YAML PERMANENTE</strong> para conservar tus ajustes tras reiniciar la Pi."
    ,
      "<strong>💡 Consejo Práctico — Orden de Calibración:</strong> 1º) Pulsa <em>RESET DELAYS (0.00 ms)</em>. 2º) Elige como referencia la vía más lenta (normalmente <strong>OUT 1 GR L</strong>). 3º) Coloca el micro a 1 metro o en el punto de escucha, guarda silencio y pulsa <strong>MEDIR RETARDOS</strong>.",
      "<strong>💡 Consejo Práctico — No olvides el YAML:</strong> Todo ajuste en tiempo real vive en RAM; pulsa siempre <strong>GUARDAR EN YAML PERMANENTE</strong> cuando termines tu sesión de ajuste.",
      "<strong>Alineacion temporal y polaridad:</strong> Cada via ajusta retardo en pasos de 0.05 ms (1.715 cm a 343 m/s) e inversion de polaridad (0 / 180 grados) para sumar en fase en el cruce.",
      "<strong>Respaldo con Memorias A-D:</strong> Al pasar de 3V a 2V se carga una plantilla limpia de 4 canales; guarda antes tu ajuste en una memoria para recuperarlo en un clic."]
  },
  {
    id: "rtaeq", num: "Cap. 4", title: "ANALIZADOR + EQ — Espectro 31 Bandas en Vivo",
    summary: "Analizador RTA ISO 1/3 octava alineado verticalmente con el editor paramétrico.",
    svg: `<svg viewBox="0 0 600 100" style="width:100%;border-radius:8px;background:#0b101b;border:1px solid #2b3852;"><rect x="14" y="12" width="572" height="34" rx="5" fill="#0f172a" stroke="#2dd4bf"/><text x="300" y="33" fill="#2dd4bf" font-size="9.5" font-weight="bold" text-anchor="middle">ANALIZADOR RTA 31 BANDAS ISO (25 Hz — 20 kHz)</text><rect x="14" y="52" width="572" height="36" rx="5" fill="#0f172a" stroke="#818cf8"/><text x="300" y="74" fill="#a5b4fc" font-size="9.5" font-weight="bold" text-anchor="middle">CURVA PEQ ARRASTRABLE ALINEADA EN Hz (Auto-Aplicar en vivo)</text></svg>`,
    steps: [
      "<strong>EQ Gráfico 30 Bandas (1/3 Octava):</strong> Pulsa el botón <em>Gráfico 30 Bandas</em> en la barra central para sustituir la gráfica por 30 faders verticales clásicos (25 Hz a 20 kHz) alineados columna a columna bajo el analizador.<br>• <strong>Correspondencia Vertical 1:1:</strong> Cada barra LED coincide en frecuencia exacta con el nodo inferior.",
      "<strong>Auto-Aplicar:</strong> Al soltar un punto en la gráfica se envía al instante a CamillaDSP."
    ,
      "<strong>💡 Consejo Práctico — Cortar antes que realzar:</strong> Es mucho más limpio atenuar picos de sala (-3 a -10 dB) que intentar rellenar valles profundos con ganancia positiva (que exige mucha potencia al amplificador y al driver).",
      "<strong>Correlacion de fase en columna derecha:</strong> La barra (-1 a +1) situada bajo los vumetros por via y encima de los Perfiles FIR detecta inversiones de polaridad o exceso lateral (L - R) antes de ecualizar."]
  },
  {
    id: "crossover", num: "Cap. 5", title: "CROSSOVER — Filtros Activos y Burbujas HP/LP",
    summary: "Diseño gráfico de pendientes acústicas Linkwitz-Riley y Butterworth con vías independientes.",
    svg: `<svg viewBox="0 0 600 100" style="width:100%;border-radius:8px;background:#0b101b;border:1px solid #2b3852;"><path d="M 24 30 L 170 30 Q 210 30 245 86" fill="none" stroke="#f87171" stroke-width="2.5"/><path d="M 160 86 Q 195 30 235 30 L 375 30 Q 415 30 450 86" fill="none" stroke="#4ade80" stroke-width="2.5"/><path d="M 365 86 Q 400 30 440 30 L 575 30" fill="none" stroke="#38bdf8" stroke-width="2.5"/><circle cx="195" cy="48" r="9" fill="#f87171"/><text x="195" y="51" fill="#0b101b" font-size="7" font-weight="bold" text-anchor="middle">LP</text><circle cx="218" cy="34" r="9" fill="#4ade80"/><text x="218" y="37" fill="#0b101b" font-size="7" font-weight="bold" text-anchor="middle">HP</text><text x="465" y="76" fill="#fbbf24" font-size="9" text-anchor="middle">Clic derecho en burbuja: 12-48dB / LR-BW</text></svg>`,
    steps: [
      "<strong>Burbujas Separadas HP / LP:</strong> Desplazadas entre sí para que nunca se tapen aunque coincidan en frecuencia.",
      "<strong>Clic Derecho Contextual:</strong> Cambia pendiente (12, 24, 36, 48 dB/oct) y familia (LR / BW) sobre cada nodo.",
      "<strong>Solapamiento Libre:</strong> Cada vía es independiente y respeta los límites de seguridad de <em>6. Config</em>."
    ,
      "<strong>💡 Consejo Práctico — Pendiente Acústica vs Eléctrica:</strong> Linkwitz-Riley 24 dB/oct (orden 4) ofrece suma plana de +0 dB en el cruce con ambos drivers en la misma polaridad.",
      "<strong>💡 Consejo Práctico — Seguridad en Tweeters:</strong> Nunca desactives el filtro HP en una vía de agudos o medios sin condensador físico de protección.",
      "<strong>Cajas de 2 vias con trompeta:</strong> La mayor directividad superior controla la dispersion fuera de eje y facilita la cancelacion de diafonia (RACE/XTC) al reducir reflexiones laterales.",
      "<strong>Perfiles FIR (96 kHz):</strong> Las 8 ranuras rapidas de 1. ESCUCHA cargan impulsos .wav de fase lineal manteniendo margen frente a picos intermuestra."]
  },
  {
    id: "roomeq", num: "Cap. 6", title: "ROOM EQ — Calibración Acústica (API REW + Micro USB)",
    summary: "Integración directa con REW en PC o medición autónoma por micrófono USB en la Raspberry Pi y cálculo FIR.",
    svg: `<svg viewBox="0 0 600 135" style="width:100%;border-radius:8px;background:#0b101b;border:1px solid #2b3852;"><rect x="12" y="10" width="280" height="62" rx="6" fill="#131b2b" stroke="#38bdf8"/><text x="152" y="27" fill="#38bdf8" font-size="9.5" font-weight="bold" text-anchor="middle">A) PUENTE API DIRECTO REW (PC)</text><text x="22" y="43" fill="#e2e8f0" font-size="8.2">1. REW: Preferences → API → Start API Server</text><text x="22" y="57" fill="#86efac" font-size="8.2">2. Pon IP PC → Conectar → Importar a L / R</text><rect x="308" y="10" width="280" height="62" rx="6" fill="#131b2b" stroke="#4ade80"/><text x="448" y="27" fill="#4ade80" font-size="9.5" font-weight="bold" text-anchor="middle">B) MEDICIÓN AUTÓNOMA MICRO USB</text><text x="318" y="43" fill="#e2e8f0" font-size="8.2">1. Conecta UMIK-1 a la Pi y pulsa ↻</text><text x="318" y="57" fill="#86efac" font-size="8.2">2. Pulsa Medir Sala L y R (barrido 4s)</text><rect x="35" y="80" width="530" height="45" rx="6" fill="#162033" stroke="#f59e0b"/><text x="300" y="99" fill="#fbbf24" font-size="9.5" font-weight="bold" text-anchor="middle">CÁLCULO FIR (96 kHz): Target Harman/Plana • Rango 25-500 Hz • Max Boost +5 dB</text><text x="300" y="115" fill="#38bdf8" font-size="9" text-anchor="middle">Pulsa "CALCULAR FILTROS FIR" → Revisa 4 curvas → Pulsa "ACTIVAR ROOM EQ"</text></svg>`,
    steps: [
      "<strong>Opción A — API Directa REW (PC):</strong> En REW V5.30+ abre <em>Preferences → API → Start API Server</em>. Escribe la IP de tu PC en el cuadro A, pulsa <strong>Conectar</strong> e importa tus mediciones a L y R.",
      "<strong>Opción B — Micro USB en Raspberry Pi:</strong> Conecta el UMIK-1 a la Pi, pulsa <strong>↻</strong> para detectarlo y haz clic en <strong>Medir Sala L</strong> y <strong>Medir Sala R</strong> (emite barrido logarítmico 20Hz-20kHz y deconvoluciona por FFT).",
      "<strong>Cálculo y Activación FIR:</strong> Elige <em>Curva Harman</em> y rango <em>25 a 500 Hz</em> (para corregir modos de sala sin alterar el timbre arriba), pulsa <strong>CALCULAR FILTROS FIR</strong> y activa con <strong>ACTIVAR ROOM EQ</strong>."
    ,
      "<strong>💡 Consejo Práctico — Protocolo Room EQ (25–500 Hz):</strong> 1º) Pausa Roon y pon volumen a -20 dB. 2º) Mide Canal L y Canal R con el micro en el punto de escucha. 3º) Limita la corrección a <strong>25–500 Hz</strong> con <em>Max Boost +5 dB</em> y <em>Curva Harman</em> para domar modos de sala sin alterar el timbre natural de los drivers arriba.",
      "<strong>💡 Consejo Práctico — Si usas REW en PC:</strong> Abre <em>Preferences → API → Start API Server</em> (puerto 4735) y asegúrate de que el firewall de Windows permita conexiones en red local.",
      "<strong>🎯 Ecualización de Fase Lineal:</strong> Permite subir o bajar frecuencias (graves o agudos) hacia la curva objetivo sin introducir los retrasos temporales ni rotaciones de fase típicos de los ecualizadores convencionales (IIR).",
      "<strong>🎯 Linealización de Fase + Amplitud:</strong> Corrige los desfases acústicos introducidos por los filtros de los altavoces y la propia sala, mejorando la precisión de los transitorios y la focalización de la imagen estéreo.",
      "<strong>Calibracion UMIK-1 (.txt / .cal):</strong> Admite fichero oficial del microfono (0 o 90 grados) tanto aqui como en 9. CONFIG, junto con biblioteca PEQ por driver e importador REW."]
  },
  {
    id: "monpro", num: "Cap. 7", title: "MONITOR PRO — Respuesta Global, Espectrograma y Dinámica",
    summary: "Tres analizadores avanzados acoplados al RTA de 31 bandas: Suma Acústica Total, Cascada Temporal y Crest Factor.",
    svg: `<svg viewBox="0 0 600 95" style="width:100%;border-radius:8px;background:#0b101b;border:1px solid #2b3852;"><rect x="14" y="12" width="572" height="32" rx="5" fill="#0f172a" stroke="#2dd4bf"/><text x="300" y="32" fill="#2dd4bf" font-size="9.5" font-weight="bold" text-anchor="middle">RTA 31 BANDAS + 3 VISTAS SELECCIONABLES ABAJO</text><text x="300" y="66" fill="#e2e8f0" font-size="9" text-anchor="middle">1. Respuesta Global (dB + Fase)  •  2. Espectrograma Cascada  •  3. Dinámica Pico vs RMS</text></svg>`,
    steps: [
      "<strong>Conmutador DSP Interno / Micrófono USB:</strong> Elige <em>DSP Interno</em> para supervisar la señal digital de Roon o <em>Micrófono USB</em> para medir en tiempo real con el UMIK-1 lo que ocurre acústicamente en tu sala.<br>• <strong>1. Respuesta Global (dB + Fase):</strong> Muestra la suma acústica real resultante de combinar tus filtros Crossover, PEQ, Ganancias y Retardos.",
      "<strong>2. Espectrograma / Cascada:</strong> Mapa de calor tiempo-frecuencia para identificar qué notas graves quedan resonando más tiempo en sala.",
      "<strong>3. Dinámica (Pico vs RMS):</strong> Mide en vivo el Crest Factor (rango dinámico real en dB) de la grabación.",
      "<strong>Comparacion A/B/C/D:</strong> Permite contrastar ajustes completos de crossover, retardos, ganancias e impulsos FIR entre distintas sesiones."]
  },
  {
    id: "dynpro", num: "Cap. 8", title: "DINÁMICA PRO — Subsónico, Compresor, Gate y Loudness",
    summary: "Procesadores dinámicos de estudio previos al crossover: filtro subsónico, compresor maestro, expansor/gate y loudness ISO.",
    svg: `<svg viewBox="0 0 600 95" style="width:100%;border-radius:8px;background:#0b101b;border:1px solid #2b3852;"><text x="300" y="34" fill="#38bdf8" font-size="10" font-weight="bold" text-anchor="middle">CADENA DINÁMICA ESTÉREO PREVIA AL CROSSOVER</text><text x="300" y="62" fill="#e2e8f0" font-size="9" text-anchor="middle">1. Subsónico HPF  →  2. Expansor / NoiseGate  →  3. Compresor + Soft-Clip  →  4. Loudness ISO</text></svg>`,
    steps: [
      "<strong>1. Filtro Subsónico:</strong> Corta frecuencias infrasónicas (15–45 Hz) para proteger los woofers frente a retumbes o discos de vinilo alabeados.",
      "<strong>2. Compresor / Modo Noche:</strong> Reduce el rango dinámico en películas o escucha nocturna para oír diálogos y detalles sin despertar a nadie.",
      "<strong>3. Expansor / Gate:</strong> Atenúa el ruido de fondo en pasajes muy silenciosos.",
      "<strong>4. Loudness ISO:</strong> Compensa automáticamente la pérdida de sensibilidad del oído en graves y agudos a bajo volumen."
    ,
      "<strong>🎛️ Banco B — Add-ins DAW & LV2:</strong> Alterna arriba entre <em>A) Dinámica Pro</em> y <em>B) Add-ins DAW & LV2</em> para usar la <strong>Matriz Mid/Side</strong> (anchura estéreo 0–160%), <strong>Color Analógico</strong> (Triodo Válvulas 2º armónico o Cinta Magnética), <strong>Crossfeed Binaural</strong> y explorar los plugins <strong>LV2 ARM64</strong> (LSP / ZamAudio / Dragonfly) instalados en la Raspberry Pi.",
      "<strong>D) Escena — Modos Pre-Xover (2 canales):</strong> OFF (Bypass), RACE / XTC 3D (retardo submuestra 0.04 a 0.60 ms, paso alto, paso bajo, atenuacion e inversion de fase), Mid/Side Panoramico (con filtro Mono-Bass Side HP) y Convolucion 2x2 (.wav en fir/spatial/).",
      "<strong>Crossfade / Mezcla Dry / Wet (0 % a 100 %):</strong> Permite dosificar cuanto efecto espacial mezclas con la senal estereo original para grabaciones muy paneadas (jazz de los 50-60) donde el 100 % resulta exagerado. Mezcla la senal estereo original (Dry) con la salida procesada (Wet) en el mezclador final sp3d_post.",
      "<strong>Conmutador Solo Side (escucha de la diferencia L - R):</strong> Deja oir unicamente la informacion espacial y de reverberacion de la grabacion para ajustar al milimetro el corte Mono-Bass Side HP y la anchura sin enganarte con el volumen. Sustituye la salida final por (L - R) / 2 en ambos altavoces.",
      "<strong>Compensacion automatica de sonoridad (Auto-Gain):</strong> Iguala el nivel percibido al alternar entre OFF (Bypass), RACE / XTC 3D, Mid/Side Panoramico y Convolucion 2x2 para comparar escena real y no diferencias de volumen (+1.5 dB en race, +1.0 dB en ms y +2.0 dB en conv2x2).",
      "<strong>Micro-balance de foco central (+-1.5 dB / +-0.20 ms):</strong> Corrige pequenas asimetrias de sala o de posicion de escucha para clavar la voz solista justo en el centro entre las dos trompetas. Valores positivos inclinan/retardan ligeramente L para desplazar la voz hacia R; negativos hacen lo inverso sobre R.",
      "<strong>Presets rapidos y calculadora geometrica:</strong> Botones de un clic (Vocal / Acustico, Jazz / Directo, Orquesta / Sala Grande y Estereo Antiguo / Pan Duro) y calculo de retardo XTC en ms a partir de la separacion entre cajas y la distancia al oyente en cm."]
  },
  {
    id: "pipeline", num: "Cap. 9", title: "PIPELINE — Flujo Activo y Edicion por Bloque",
    summary: "Inspeccion en vivo y ajuste directo de filtros, retardos, ganancias y mezcladores por canal.",
    svg: "",
    steps: [
      "<strong>Vista dedicada del flujo activo:</strong> Muestra en paralelo cada canal de salida (4, 6 u 8 vias segun topologia 2V, 3V o 4V) junto con los pasos Pre-Xover de escena (sp3d_).",
      "<strong>Ventana flotante junto a la casilla:</strong> Al pulsar cualquier filtro, crossover o mezclador se abre un popover compacto pegado al bloque (ajustando bordes de pantalla) que valida en CamillaDSP antes de aplicar.",
      "<strong>Edicion de mezcladores y filtros:</strong> En filtros ajusta freq, gain, q, delay o subsample; en mezcladores ajusta ganancia en dB, Mute (M) e inversion de polaridad (Inv) por cada ruta Out <- In.",
      "<strong>Casilla Input (Ruta de la senal 64-bit):</strong> Muestra la auditoria paso a paso desde Roon / HQPlayer NAA y ALSA Loopback hasta la conversion a 64-bit Float, divisor activo, ecualizacion/FIR, volumen maestro y salida DAC.",
      "<strong>Casilla Output (Resumen de ajustes activos):</strong> Despliega topologia, dispositivo de salida, volumen, mute, muestras recortadas (clipped), estado completo de D) Escena (modo, Dry/Wet, Auto-Gain, balance dB/ms y Solo Side) y lista de filtros activos.",
      "<strong>Verificador fisico seguro de canales (OUT 1 a OUT 8):</strong> Al estrenar una manguera DB25 a 8 XLR (norma Tascam en el HiFiBerry Studio DAC8x), el mayor riesgo es enviar graves a un tweeter o cruzar L y R. Pulsa cualquier boton OUT 1..OUT 8 en la barra superior de PIPELINE: guarda el pipeline real en memoria, aisla exclusivamente esa salida a -24 dB con filtro de seguridad por banda (paso bajo en vias de graves y paso alto en medios/agudos) y silencia el resto. Cuando compruebes que suena el transductor correcto, pulsa PARAR PRUEBA para restaurar el pipeline original intacto.",
      "<strong>Comparador instantaneo A/B con volumen igualado (botones A/B: A, ->B y Barra espaciadora):</strong> Paso 1: con el sonido de referencia que te gusta (por ejemplo en OFF o con tu ajuste base), pulsa ->B; veras B OK durante un segundo porque la configuracion completa de CamillaDSP queda copiada en la ranura B. Paso 2: realiza cualquier cambio en filtros, mezcladores, crossover o D) Escena (ese cambio vive en la ranura activa A). Paso 3: pulsa A/B: A o pulsa la Barra espaciadora fuera de cualquier caja de texto (input, textarea o select). El servidor guarda automaticamente el estado actual en su ranura, carga la otra (cambiando el texto a A/B: B), valida la configuracion con CamillaDSP y vuelve a fijar exactamente el mismo volumen maestro en dB para comparar timbre y escena sin engano de sonoridad.",
      "<strong>Pila Deshacer de los ultimos 10 cambios en PIPELINE (boton Deshacer (N)):</strong> Cada vez que pulsas Aplicar dentro del popover flotante de un filtro o mezclador, el backend guarda una copia profunda del estado previo (hasta 10 instantaneas consecutivas en memoria) antes de activar el cambio validado. Si tecleas por error una frecuencia equivocada (por ejemplo 50 Hz en lugar de 5000 Hz en un paso alto de agudos), pulsa Deshacer (N) para revertir paso a paso al instante y refrescar el diagrama."
    ]
  },
  {
    id: "config", num: "Cap. 10", title: "CONFIG — Topología 2/3/4 Vías, Protección y Manual",
    summary: "Selector de arquitectura DAC8x (4, 6 u 8 canales), límites seguros por driver y guía completa.",
    svg: `<svg viewBox="0 0 600 95" style="width:100%;border-radius:8px;background:#0b101b;border:1px solid #2b3852;"><rect x="16" y="12" width="568" height="32" rx="6" fill="#1e293b" stroke="#38bdf8"/><text x="300" y="32" fill="#38bdf8" font-size="10" font-weight="bold" text-anchor="middle">SELECTOR DE TOPOLOGÍA: 2 VÍAS (4ch) • 3 VÍAS (6ch) • 4 VÍAS (8ch)</text><rect x="16" y="50" width="568" height="34" rx="6" fill="#1e293b" stroke="#f87171"/><text x="300" y="71" fill="#f87171" font-size="10" font-weight="bold" text-anchor="middle">PROTECCIÓN DE DRIVERS: Topes Min Hz / Max Hz infranqueables por vía</text></svg>`,
    steps: [
      "<strong>Topología Dinámica:</strong> Cambia entre 2, 3 o 4 vías y toda la consola (vúmetros, ruteo, delays, EQ y crossover) se reconfigura al instante.",
      "<strong>Escudo de Drivers:</strong> Fija la frecuencia mínima segura (ej. 1500 Hz en agudos) para impedir cortes peligrosos."
    ,
      "<strong>💡 Consejo Práctico — Primer Paso con el Okto DAC8 PRO:</strong> Antes de encender las etapas de potencia, selecciona tu topología (2, 3 o 4 vías) y guarda aquí los límites mínimos seguros de cada transductor.",
      "<strong>Imagenes de altavoces L / R:</strong> Permite subir fotos independientes para la caja izquierda y derecha en /api/ui/speaker_images, compartidas entre 1. ESCUCHA y la pantalla HDMI /display.",
      "<strong>Hardware Pi 5 y Studio DAC8x:</strong> Video por cable Micro-HDMI (Macho) a HDMI (Macho) en HDMI0 (junto al USB-C de corriente) y salida balanceada DB25 a 8 XLR norma Tascam (p. ej. Cordial CCFD 1,5 DMT de 1,5 m)."]
  }
];

function openSectionHelp(chapterId) {
  const ch = DSP_MANUAL_CHAPTERS.find(c => c.id === chapterId) || DSP_MANUAL_CHAPTERS[0];
  const modal = document.getElementById("helpModal");
  if (!modal) return;
  document.getElementById("helpModalTitle").innerText = `${ch.num} — ${ch.title}`;
  document.getElementById("helpModalBody").innerHTML = `
    <p style="color:#cbd5e1;font-size:0.86rem;margin-bottom:10px;">${ch.summary}</p>
    <div style="margin-bottom:12px;">${ch.svg}</div>
    <ul style="display:flex;flex-direction:column;gap:8px;padding-left:18px;color:#e2e8f0;font-size:0.84rem;line-height:1.45;">
      ${ch.steps.map(s => `<li>${s}</li>`).join("")}
    </ul>
  `;
  modal.classList.add("open");
}

function closeHelpModal() {
  const modal = document.getElementById("helpModal");
  if (modal) modal.classList.remove("open");
}

function renderFullManualInConfig(selectedId = "roomeq") {
  const toc = document.getElementById("manual-toc");
  const view = document.getElementById("manual-chapter-view");
  if (!toc || !view) return;
  toc.innerHTML = DSP_MANUAL_CHAPTERS.map(c => `
    <button type="button" class="s-btn ${c.id === selectedId ? 'on' : ''}" style="text-align:left;padding:6px 9px;" onclick="renderFullManualInConfig('${c.id}')">
      ${c.num}: ${c.title.split("—")[0].trim()}
    </button>
  `).join("");
  const ch = DSP_MANUAL_CHAPTERS.find(c => c.id === selectedId) || DSP_MANUAL_CHAPTERS[0];
  view.innerHTML = `
    <h3 style="color:var(--accent);font-size:0.95rem;margin-bottom:4px;">${ch.num} — ${ch.title}</h3>
    <p style="color:var(--muted);font-size:0.8rem;margin-bottom:8px;">${ch.summary}</p>
    <div style="margin-bottom:10px;">${ch.svg}</div>
    <ul style="display:flex;flex-direction:column;gap:6px;padding-left:18px;color:#e2e8f0;font-size:0.8rem;line-height:1.4;">
      ${ch.steps.map(s => `<li>${s}</li>`).join("")}
    </ul>
  `;
}


function openActiveTabHelp() {
  const activeSec = document.querySelector(".tab-content.active");
  const map = {
    "tab-escucha": "escucha",
    "tab-sistema": "ruteo",
    "tab-ajuste": "ajuste",
    "tab-rtaeq": "rtaeq",
    "tab-xover3": "crossover",
    "tab-monpro": "monpro",
    "tab-dynpro": "dynpro",
    "tab-pipeline": "pipeline",
    "tab-config": "config",
    "tab-roomeq": "roomeq"
  };
  const chapId = (activeSec && map[activeSec.id]) ? map[activeSec.id] : "escucha";
  openSectionHelp(chapId);
}


const DSP_TOOLTIPS = {
  "themeBtn": "Alterna entre barras LED modernas y los vúmetros analógicos iluminados estilo Luxman.",
  "globalHelpBtn": "Abre la guía visual ilustrada y consejos prácticos de la pestaña activa.",
  "vusens-0": "Escala real 0 dBFS: ideal para grabaciones con nivel alto.",
  "vusens-12": "Añade +12 dB de sensibilidad visual a las agujas Luxman.",
  "vusens-20": "Añade +20 dB de sensibilidad para escucha suave nocturna.",
  "vusens-auto": "Ajusta dinámicamente la ganancia visual para mantener las agujas en la zona óptima (-7 a -1 dB).",
  "studio-auto-apply": "Envía cada cambio de ecualización a CamillaDSP en vivo al soltar el control.",
  "btn-eqmode-peq": "Editor paramétrico libre: arrastra nodos y usa la rueda del ratón para cambiar Q.",
  "btn-eqmode-geq": "Consola clásica de 30 faders ISO (1/3 octava, 25 Hz a 20 kHz) alineados bajo el RTA.",
  "xover3-link-lr": "Aplica el cambio de frecuencia al canal Izquierdo y Derecho de esa vía simultáneamente.",
  "req-target": "Curva acústica objetivo: Harman (+3.5 dB sub / -1.8 dB agudos) es la más natural en sala.",
  "req-phase": "Fase Lineal evita retrasos temporales; Fase+Amplitud corrige también desfases de filtros/sala.",
  "mp-src-dsp": "Analiza la señal digital interna procedente de Roon / CamillaDSP.",
  "mp-src-mic": "Activa el micrófono USB (UMIK-1) para analizar la acústica real de la sala en tiempo real.",
  "dyn-sub-freq": "Frecuencia de corte pasa-alto (15–45 Hz) para proteger los woofers de excursiones infrasónicas.",
  "dyn-comp-thr": "Umbral en dBFS a partir del cual el compresor empieza a reducir los picos dinámicos.",
  "dyn-comp-rat": "Relación de compresión (ej. 2.5:1 reduce cada 2.5 dB que pasen del umbral a solo 1 dB).",
  "dyn-comp-clip": "Limitador suave final a 0 dBFS para evitar saturación digital en picos extremos.",
  "dyn-gate-thr": "Nivel por debajo del cual el expansor atenúa el ruido de fondo en pasajes silenciosos.",
  "dyn-loud-ref": "Compensación Fletcher-Munson: realza graves y agudos al escuchar a bajo volumen.",
  "topo-btn-2": "Configura CamillaDSP y toda la interfaz para cajas activas de 2 vías (4 canales DAC8x).",
  "topo-btn-3": "Configura CamillaDSP y toda la interfaz para sistema activo de 3 vías (6 canales DAC8x).",
  "topo-btn-4": "Configura CamillaDSP y toda la interfaz para sistema activo de 4 vías con Subgrave (8 canales DAC8x)."
};

document.addEventListener("mouseover", e => {
  const tipBox = document.getElementById("dspTooltip");
  if (!tipBox) return;
  const el = e.target.closest("[id],[data-tip]");
  if (!el) { tipBox.style.display = "none"; return; }
  const txt = el.getAttribute("data-tip") || DSP_TOOLTIPS[el.id];
  if (!txt) { tipBox.style.display = "none"; return; }
  tipBox.innerText = txt;
  tipBox.style.display = "block";
});
document.addEventListener("mousemove", e => {
  const tipBox = document.getElementById("dspTooltip");
  if (tipBox && tipBox.style.display === "block") {
    tipBox.style.left = Math.min(window.innerWidth - 310, e.clientX + 14) + "px";
    tipBox.style.top = Math.min(window.innerHeight - 80, e.clientY + 14) + "px";
  }
});
document.addEventListener("mouseout", e => {
  if (!e.relatedTarget) {
    const tipBox = document.getElementById("dspTooltip");
    if (tipBox) tipBox.style.display = "none";
  }
});
