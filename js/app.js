import { crearAlmacen } from './almacenamiento.js';
import { Pomodoro, CONFIG_POMODORO, NOMBRES_FASE } from './pomodoro.js';
import {
  DURACION_PROYECTO, META_SEGUNDOS, reloj, claveFecha, sumarDias, diferenciaDias, siguienteMedianoche,
  fechaCorta, fechaLarga, fechaNumerica, nombreMes, diaSemanaLunes, formatoDuracion, formatoReloj,
} from './fechas.js';

const $ = (id) => document.getElementById(id);
const MODO_PRUEBA = new URLSearchParams(location.search).has('prueba');
const ESCALA = MODO_PRUEBA ? 60 : 1;
const almacen = crearAlmacen({ prueba: MODO_PRUEBA });

let proyecto = null;
let dias = {};
let pomodoro = null;
let fechaAbierta = null; // día que se ve en la bitácora
let firmaCalendario = '';
let hoyAnterior = claveFecha();

// ---------- Datos de días ----------

function diaVacio() {
  return { segundos: 0, bloquesCompletos: 0, segmentos: [], entrada: {} };
}
function obtenerDia(fecha) {
  return dias[fecha] || diaVacio();
}
async function guardarDia(fecha, dia) {
  dias[fecha] = dia;
  await almacen.guardarDia(fecha, dia);
}

// Reparte un tramo de trabajo entre los días que toca (si cruza la medianoche).
async function acreditar(inicio, fin) {
  let a = inicio;
  while (a < fin) {
    const b = Math.min(fin, siguienteMedianoche(a));
    const fecha = claveFecha(new Date(a));
    const dia = obtenerDia(fecha);
    const seg = ((b - a) / 1000) * ESCALA;
    dia.segundos += seg;
    dia.segmentos.push({ inicio: new Date(a).toISOString(), fin: new Date(b).toISOString(), segundos: Math.round(seg) });
    await guardarDia(fecha, dia);
    a = b;
  }
}

// Segundos de un día, incluyendo el bloque en curso que aún no se guardó.
function segundosDia(fecha, ahora = reloj.ahora()) {
  let s = obtenerDia(fecha).segundos;
  const vivo = pomodoro?.tramoEnVivo(ahora);
  if (vivo) {
    let a = vivo.inicio;
    while (a < vivo.fin) {
      const b = Math.min(vivo.fin, siguienteMedianoche(a));
      if (claveFecha(new Date(a)) === fecha) s += ((b - a) / 1000) * ESCALA;
      a = b;
    }
  }
  return s;
}

// ---------- Estado del proyecto ----------

const fechaFin = () => sumarDias(proyecto.inicio, DURACION_PROYECTO - 1);
const numeroDia = (fecha) => diferenciaDias(proyecto.inicio, fecha) + 1;
const enProyecto = (fecha) => fecha >= proyecto.inicio && fecha <= fechaFin();

// Sin estados intermedios: un día cerrado es cumplido o no cumplido.
function estadoDia(fecha, hoy = claveFecha()) {
  if (fecha > hoy) return 'futuro';
  if (segundosDia(fecha) >= META_SEGUNDOS) return 'cumplido';
  if (fecha === hoy) return 'hoy';
  return 'incumplido';
}

function resumen() {
  const hoy = claveFecha();
  let cumplidos = 0, incumplidos = 0, total = 0, racha = 0;
  for (let i = 0; i < DURACION_PROYECTO; i++) {
    const f = sumarDias(proyecto.inicio, i);
    const est = estadoDia(f, hoy);
    if (est === 'cumplido') cumplidos++;
    if (est === 'incumplido') incumplidos++;
  }
  for (const f of Object.keys(dias)) if (enProyecto(f)) total += dias[f].segundos;
  if (enProyecto(hoy)) total += segundosDia(hoy) - obtenerDia(hoy).segundos;
  // Racha: días verdes seguidos hasta hoy (hoy cuenta si ya está cumplido).
  let f = estadoDia(hoy, hoy) === 'cumplido' ? hoy : sumarDias(hoy, -1);
  while (enProyecto(f) && estadoDia(f, hoy) === 'cumplido') { racha++; f = sumarDias(f, -1); }
  const transcurridos = Math.min(DURACION_PROYECTO, Math.max(0, diferenciaDias(proyecto.inicio, hoy) + 1));
  return { cumplidos, incumplidos, total, racha, restantes: DURACION_PROYECTO - transcurridos };
}

// ---------- Pantallas ----------

function mostrarInicio() {
  $('pantalla-inicio').hidden = false;
  $('pantalla-app').hidden = true;
  $('btn-ajustes').hidden = true;
  $('form-inicio').inicio.value = claveFecha();
}

function mostrarApp() {
  $('pantalla-inicio').hidden = true;
  $('pantalla-app').hidden = false;
  $('btn-ajustes').hidden = false;
  $('cab-proyecto').textContent = `${proyecto.nombre} · ${proyecto.ejecutor}`;
  rutear();
}

function rutear() {
  if (!proyecto) return;
  const m = location.hash.match(/^#\/dia\/(\d{4}-\d{2}-\d{2})$/);
  if (m && enProyecto(m[1])) {
    fechaAbierta = m[1];
    $('vista-calendario').hidden = true;
    $('vista-dia').hidden = false;
    pintarBitacora();
    window.scrollTo({ top: 0 });
  } else {
    fechaAbierta = null;
    $('vista-dia').hidden = true;
    $('vista-calendario').hidden = false;
    firmaCalendario = '';
    pintarCalendario();
  }
  pintarResumen();
}

// ---------- Calendario ----------

function pintarCalendario() {
  const hoy = claveFecha();
  const estados = [];
  for (let i = 0; i < DURACION_PROYECTO; i++) {
    const f = sumarDias(proyecto.inicio, i);
    estados.push([f, estadoDia(f, hoy), Math.floor(segundosDia(f) / 60)]);
  }
  const firma = hoy + JSON.stringify(estados);
  if (firma === firmaCalendario) return;
  firmaCalendario = firma;

  const cal = $('calendario');
  cal.replaceChildren();
  const relleno = diaSemanaLunes(proyecto.inicio);
  for (let i = 0; i < relleno; i++) {
    const v = document.createElement('div');
    v.className = 'celda-vacia';
    cal.appendChild(v);
  }
  let mesPrevio = '';
  estados.forEach(([f, est, min], i) => {
    const a = document.createElement('a');
    a.href = `#/dia/${f}`;
    a.className = `dia ${est}`;
    a.dataset.fecha = f;
    const mes = nombreMes(f);
    const etiquetaMes = mes !== mesPrevio ? `<span class="dia-mes">${mes}</span>` : '';
    mesPrevio = mes;
    const icono = { cumplido: '✔', incumplido: '✖', hoy: '●', futuro: '' }[est];
    const tiempo = est === 'futuro' ? '' : `${min} min`;
    const tieneNotas = Object.values(obtenerDia(f).entrada || {}).some((v) => v && String(v).trim());
    a.innerHTML = `${etiquetaMes}<span class="dia-num"><span class="pal">Día </span>${i + 1}</span>
      <span class="dia-fecha">${fechaCorta(f)}</span>
      <span class="dia-pie"><span>${tiempo}</span><span>${tieneNotas ? '📝 ' : ''}${icono}</span></span>`;
    a.title = `${fechaLarga(f)} · ${{ cumplido: 'Cumplido', incumplido: 'No cumplido', hoy: 'Hoy, en curso', futuro: 'Por venir' }[est]}`;
    cal.appendChild(a);
  });
}

function pintarResumen() {
  const hoy = claveFecha();
  const r = resumen();
  let textoDia;
  if (hoy < proyecto.inicio) textoDia = `Inicia ${fechaCorta(proyecto.inicio)}`;
  else if (hoy > fechaFin()) textoDia = 'Finalizado';
  else textoDia = `${numeroDia(hoy)} de ${DURACION_PROYECTO}`;
  $('res-dia').textContent = textoDia;
  $('res-total').textContent = formatoDuracion(r.total);
  $('res-cumplidos').textContent = r.cumplidos;
  $('res-incumplidos').textContent = r.incumplidos;
  $('res-racha').textContent = `${r.racha} ${r.racha === 1 ? 'día' : 'días'}`;
  $('res-restantes').textContent = r.restantes;

  const seg = segundosDia(hoy);
  const min = Math.floor(seg / 60);
  $('hoy-minutos').textContent = `${min} de 90 min`;
  $('hoy-barra').style.width = `${Math.min(100, (seg / META_SEGUNDOS) * 100)}%`;
  $('hoy-barra').classList.toggle('lleno', seg >= META_SEGUNDOS);
  let texto;
  if (!enProyecto(hoy)) texto = hoy < proyecto.inicio ? 'El proyecto aún no comienza.' : '¡Proyecto de 90 días terminado!';
  else if (seg >= META_SEGUNDOS) {
    const extra = Math.floor((seg - META_SEGUNDOS) / 60);
    texto = `¡Día cumplido! 🎉${extra > 0 ? ` Llevas ${extra} min extra.` : ' Si quieres, sigue con otro bloque.'}`;
  } else texto = `Te faltan ${Math.ceil((META_SEGUNDOS - seg) / 60)} min. El día cierra a medianoche.`;
  $('hoy-texto').textContent = texto;
  $('hoy-enlace').hidden = !enProyecto(hoy);
  $('hoy-enlace').href = `#/dia/${hoy}`;
}

// ---------- Bitácora del día ----------

const CAMPOS = ['tema', 'aprendi', 'mejorar', 'acciones', 'notas'];
let temporizadorGuardado = null;

function temaSugerido(fecha) {
  for (let f = sumarDias(fecha, -1); f >= proyecto.inicio; f = sumarDias(f, -1)) {
    const t = dias[f]?.entrada?.tema;
    if (t) return t;
  }
  return proyecto.tema || '';
}

function pintarBitacora() {
  const f = fechaAbierta;
  const hoy = claveFecha();
  const dia = obtenerDia(f);
  const editable = f === hoy || MODO_PRUEBA; // en modo prueba se puede llenar cualquier día
  const n = numeroDia(f);

  $('bit-proyecto').textContent = proyecto.nombre;
  $('bit-ejecutor').textContent = proyecto.ejecutor;
  $('bit-fecha').textContent = `${fechaNumerica(f)} (${fechaLarga(f)})`;
  $('bit-dia').textContent = `${n} de ${DURACION_PROYECTO}`;

  for (const c of CAMPOS) {
    const el = $(`bit-${c}`);
    el.value = dia.entrada?.[c] || '';
    el.readOnly = !editable;
  }
  if (editable && !$('bit-tema').value) $('bit-tema').value = temaSugerido(f);
  $('bitacora').classList.toggle('solo-lectura', !editable);

  const msg = $('bit-mensaje');
  if (MODO_PRUEBA && f !== hoy) {
    msg.hidden = false;
    msg.textContent = 'Modo prueba: puedes llenar este día aunque no sea hoy. En la bitácora real solo se llena el día en curso.';
  } else if (f > hoy) {
    msg.hidden = false;
    msg.textContent = 'Este día aún no llega. Podrás llenar su bitácora cuando sea ese día.';
  } else if (f < hoy) {
    msg.hidden = false;
    msg.textContent = 'Día cerrado. Esta bitácora es de solo lectura.';
  } else {
    msg.hidden = true;
  }

  $('dia-anterior').hidden = f <= proyecto.inicio;
  $('dia-anterior').href = `#/dia/${sumarDias(f, -1)}`;
  $('dia-siguiente').hidden = f >= fechaFin();
  $('dia-siguiente').href = `#/dia/${sumarDias(f, 1)}`;
  $('bit-guardado').textContent = editable ? 'Se guarda automáticamente mientras escribes.' : '';
  pintarTiempoBitacora();
}

function pintarTiempoBitacora() {
  if (!fechaAbierta) return;
  const f = fechaAbierta;
  const est = estadoDia(f);
  const seg = segundosDia(f);
  $('bit-tiempo').textContent = `${Math.floor(seg / 60)} min (meta: 90 min)`;
  const ins = $('bit-estado');
  ins.className = `insignia ${est}`;
  ins.textContent = { cumplido: '✔ Cumplido', incumplido: '✖ No cumplido', hoy: '● En curso', futuro: 'Por venir' }[est];
  const d = obtenerDia(f);
  $('bit-bloques').textContent = est === 'futuro' ? '' :
    `Bloques completos: ${d.bloquesCompletos || 0} · Tramos registrados: ${d.segmentos?.length || 0}`;
}

function alEscribir() {
  if (!fechaAbierta || (fechaAbierta !== claveFecha() && !MODO_PRUEBA)) return;
  $('bit-guardado').textContent = 'Guardando…';
  clearTimeout(temporizadorGuardado);
  temporizadorGuardado = setTimeout(guardarBitacora, 500);
}

async function guardarBitacora() {
  clearTimeout(temporizadorGuardado);
  if (!fechaAbierta || (fechaAbierta !== claveFecha() && !MODO_PRUEBA)) return;
  const dia = obtenerDia(fechaAbierta);
  dia.entrada = Object.fromEntries(CAMPOS.map((c) => [c, $(`bit-${c}`).value]));
  await guardarDia(fechaAbierta, dia);
  const h = new Date(reloj.ahora());
  $('bit-guardado').textContent = `Guardado a las ${String(h.getHours()).padStart(2, '0')}:${String(h.getMinutes()).padStart(2, '0')}`;
  firmaCalendario = '';
}

// ---------- Pomodoro ----------

const CIRCUNFERENCIA = 2 * Math.PI * 52;

function pintarPomodoro() {
  const ahora = reloj.ahora();
  const e = pomodoro.estado;
  const fase = e.fase;
  $('pom-fase').textContent = NOMBRES_FASE[fase] + (fase !== 'inactivo' && !pomodoro.corriendo ? ' (en pausa)' : '');
  const restante = pomodoro.restante(ahora) * ESCALA;
  $('pom-reloj').textContent = formatoReloj(restante);
  pintarCiclos(fase);
  const arco = $('pom-arco');
  arco.style.strokeDasharray = CIRCUNFERENCIA;
  const prog = pomodoro.progreso(ahora);
  arco.style.strokeDashoffset = CIRCUNFERENCIA * (1 - prog);
  arco.style.opacity = prog > 0 ? 1 : 0;
  document.body.dataset.fase = fase;

  const aviso = $('pom-aviso');
  aviso.hidden = !e.aviso;
  aviso.textContent = e.aviso || '';

  const inactivo = fase === 'inactivo';
  $('pom-iniciar').hidden = !inactivo;
  $('pom-iniciar').textContent = `▶ Iniciar bloque de ${CONFIG_POMODORO.trabajoMin} min`;
  $('pom-pausar').hidden = inactivo || !pomodoro.corriendo;
  $('pom-reanudar').hidden = inactivo || pomodoro.corriendo;
  $('pom-detener').hidden = !pomodoro.enTrabajo;
  $('pom-saltar').hidden = !pomodoro.enDescanso;

  document.title = inactivo ? 'Bitácora 90-90-1' : `${formatoReloj(restante)} · ${NOMBRES_FASE[fase]}`;
}

// Marcadores de pomodoros del día: 3 para la meta y los extra después.
function pintarCiclos(fase) {
  const hechos = obtenerDia(claveFecha()).bloquesCompletos || 0;
  const trabajando = fase === 'trabajo';
  const actual = trabajando ? hechos + 1 : null;
  const meta = CONFIG_POMODORO.bloquesPorCiclo;
  const total = Math.max(meta, hechos + (trabajando ? 1 : 0));
  const firma = `${hechos}|${actual}`;
  const cont = $('pom-marcas');
  if (cont.dataset.firma !== firma) {
    cont.dataset.firma = firma;
    cont.replaceChildren();
    for (let n = 1; n <= total; n++) {
      if (n === meta + 1) {
        const sep = document.createElement('span');
        sep.className = 'separador-meta';
        sep.textContent = '+';
        cont.appendChild(sep);
      }
      const m = document.createElement('span');
      m.className = 'marca-pom' + (n > meta ? ' extra' : '') + (n <= hechos ? ' hecho' : '') + (n === actual ? ' actual' : '');
      m.textContent = n <= hechos ? '✓' : n;
      m.title = n <= hechos ? `Pomodoro ${n}: completado` : n === actual ? `Pomodoro ${n}: en curso` : `Pomodoro ${n}: pendiente`;
      cont.appendChild(m);
    }
  }
  let texto, chico;
  if (trabajando) {
    texto = actual <= meta ? `Vas en el pomodoro ${actual} de ${meta}` : `Vas en el pomodoro ${actual} (extra)`;
    chico = actual <= meta ? `Pomodoro ${actual} de ${meta}` : `Pomodoro ${actual} · extra`;
  } else if (hechos >= meta) {
    texto = `¡${hechos} pomodoros hoy! Meta cumplida`;
    chico = `${hechos} completados`;
  } else {
    texto = fase === 'inactivo' ? `Siguiente: pomodoro ${hechos + 1} de ${meta}` : `${hechos} de ${meta} pomodoros completados`;
    chico = `${hechos} de ${meta} completados`;
  }
  $('pom-ciclo-texto').textContent = texto;
  $('pom-ciclo').textContent = chico;
}

function sonar(veces = 2) {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    for (let i = 0; i < veces; i++) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = 880;
      o.connect(g); g.connect(ctx.destination);
      const t = ctx.currentTime + i * 0.35;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.3, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
      o.start(t); o.stop(t + 0.32);
    }
  } catch { /* sin audio */ }
}

function notificar(titulo, cuerpo) {
  if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
    try { new Notification(titulo, { body: cuerpo }); } catch { /* ignorar */ }
  }
}

async function alEventoPomodoro(tipo, datos) {
  if (tipo === 'cambio') {
    await almacen.guardarTemporizador(datos);
  } else if (tipo === 'trabajoCompleto') {
    const fecha = claveFecha(new Date(datos.fin - 1));
    const dia = obtenerDia(fecha);
    dia.bloquesCompletos = (dia.bloquesCompletos || 0) + 1;
    await guardarDia(fecha, dia);
    const min = datos.largo ? CONFIG_POMODORO.descansoLargoMin : CONFIG_POMODORO.descansoMin;
    sonar(3);
    notificar('¡Bloque terminado!', `Toma un descanso de ${min} minutos.`);
  } else if (tipo === 'descansoCompleto') {
    sonar(2);
    notificar('Descanso terminado', '¿Listo para el siguiente bloque?');
  }
}

function conectarPomodoro() {
  $('pom-iniciar').onclick = () => {
    if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
    pomodoro.iniciarTrabajo(reloj.ahora(), claveFecha());
    tic();
  };
  $('pom-pausar').onclick = () => { pomodoro.pausar(); tic(); };
  $('pom-reanudar').onclick = () => { pomodoro.reanudar(); tic(); };
  $('pom-detener').onclick = () => { pomodoro.detener(); tic(); };
  $('pom-saltar').onclick = () => { pomodoro.saltarDescanso(); tic(); };
}

// ---------- Ciclo principal ----------

function tic() {
  pintarSimulador();
  if (!proyecto || !pomodoro) return;
  pomodoro.actualizar();
  const hoy = claveFecha();
  if (hoy !== hoyAnterior) {
    // Pasó la medianoche: se cierra el día anterior.
    hoyAnterior = hoy;
    if (pomodoro.e.fase === 'inactivo') pomodoro.e.aviso = '';
    firmaCalendario = '';
    if (fechaAbierta) pintarBitacora();
  }
  pintarPomodoro();
  pintarResumen();
  if (fechaAbierta) pintarTiempoBitacora();
  else pintarCalendario();
}

// ---------- Ajustes y copias ----------

function descargarCopia(datos) {
  const blob = new Blob([JSON.stringify(datos, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `bitacora-90-90-1-${claveFecha()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function importarArchivo(ev) {
  const archivo = ev.target.files[0];
  ev.target.value = '';
  if (!archivo) return;
  try {
    const datos = JSON.parse(await archivo.text());
    if (proyecto && !confirm('Esto reemplazará los datos actuales por los de la copia. ¿Continuar?')) return;
    await almacen.importar(datos);
    location.reload();
  } catch (err) {
    alert(`No se pudo importar: ${err.message}`);
  }
}

function conectarAjustes() {
  const dlg = $('dlg-ajustes');
  const form = $('form-ajustes');
  $('btn-ajustes').onclick = () => {
    form.nombre.value = proyecto.nombre;
    form.tema.value = proyecto.tema || '';
    form.ejecutor.value = proyecto.ejecutor;
    form.inicio.value = proyecto.inicio;
    dlg.returnValue = '';
    dlg.showModal();
  };
  dlg.addEventListener('close', async () => {
    if (dlg.returnValue !== 'guardar') return;
    proyecto = {
      ...proyecto,
      nombre: form.nombre.value.trim(),
      tema: form.tema.value.trim(),
      ejecutor: form.ejecutor.value.trim(),
      inicio: form.inicio.value,
    };
    await almacen.guardarProyecto(proyecto);
    mostrarApp();
  });
  $('btn-exportar').onclick = async () => descargarCopia(await almacen.exportar());
  $('importar-ajustes').onchange = importarArchivo;
  $('importar-inicio').onchange = importarArchivo;
  $('btn-borrar').onclick = async () => {
    if (!confirm('Se borrará todo el proyecto y sus bitácoras de este navegador. Te recomendamos descargar una copia antes. ¿Borrar todo?')) return;
    await almacen.borrarTodo();
    location.hash = '';
    location.reload();
  };
}

// ---------- Arranque ----------

function conectarSimulador() {
  const CLAVE = 'b90901-prueba:desfase';
  reloj.desfase = Number(localStorage.getItem(CLAVE)) || 0;
  const mover = (dias) => {
    pomodoro?.detener(); // no se arrastra un bloque a otro día
    reloj.desfase = dias === 0 ? 0 : reloj.desfase + dias * 86400000;
    localStorage.setItem(CLAVE, String(reloj.desfase));
    firmaCalendario = '';
    if (fechaAbierta) location.hash = `#/dia/${claveFecha()}`;
    rutear();
    tic();
  };
  $('prueba-anterior').onclick = () => mover(-1);
  $('prueba-siguiente').onclick = () => mover(1);
  $('prueba-hoy').onclick = () => mover(0);
}

function pintarSimulador() {
  if (!MODO_PRUEBA) return;
  $('prueba-fecha').textContent = fechaLarga(claveFecha());
  $('prueba-hoy').hidden = reloj.desfase === 0;
}

async function arrancar() {
  if (MODO_PRUEBA) {
    $('aviso-prueba').hidden = false;
    conectarSimulador();
  }
  hoyAnterior = claveFecha();
  proyecto = await almacen.obtenerProyecto();
  dias = await almacen.obtenerDias();
  pomodoro = new Pomodoro({
    estado: await almacen.obtenerTemporizador(),
    escala: ESCALA,
    alAcreditar: acreditar,
    alEvento: alEventoPomodoro,
  });

  for (const c of CAMPOS) $(`bit-${c}`).addEventListener('input', alEscribir);
  window.addEventListener('beforeunload', () => { if (temporizadorGuardado) guardarBitacora(); });
  window.addEventListener('hashchange', async () => { await guardarBitacora(); rutear(); });
  conectarPomodoro();
  conectarAjustes();

  $('form-inicio').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = ev.target;
    proyecto = {
      nombre: f.nombre.value.trim(),
      tema: f.tema.value.trim(),
      ejecutor: f.ejecutor.value.trim(),
      inicio: f.inicio.value,
      creado: new Date().toISOString(),
    };
    await almacen.guardarProyecto(proyecto);
    mostrarApp();
    tic();
  });

  if (!proyecto) mostrarInicio();
  else mostrarApp();
  tic();
  setInterval(tic, 250);
}

arrancar();
