import { crearAlmacen, nuevoId, ErrorSesion } from './almacenamiento.js';
import { Pomodoro, CONFIG_POMODORO, NOMBRES_FASE } from './pomodoro.js';
import {
  DURACION_PROYECTO, reloj, claveFecha, sumarDias, diferenciaDias, siguienteMedianoche,
  fechaCorta, fechaLarga, fechaNumerica, nombreMes, diaSemanaLunes, formatoDuracion, formatoReloj,
} from './fechas.js';

const $ = (id) => document.getElementById(id);
const MODO_PRUEBA = new URLSearchParams(location.search).has('prueba');
const ESCALA = MODO_PRUEBA ? 60 : 1;
let almacen = null;

let proyectos = [];   // todos los proyectos
let proyecto = null;  // proyecto seleccionado
const diasPor = {};   // { idProyecto: { fecha: dia } }
let vista = 'calendario'; // calendario | dia | proyectos | nuevo
let pomodoro = null;
let fechaAbierta = null; // día que se ve en la bitácora
let firmaCalendario = '';
let hoyAnterior = claveFecha();

// ---------- Datos de días ----------

function diaVacio() {
  return { segundos: 0, bloquesCompletos: 0, segmentos: [], entrada: {} };
}
const diasDe = (pid) => (diasPor[pid] ||= {});
function obtenerDia(fecha, pid = proyecto.id) {
  return diasDe(pid)[fecha] || diaVacio();
}
async function guardarDia(fecha, dia, pid = proyecto.id) {
  diasDe(pid)[fecha] = dia;
  await almacen.guardarDia(pid, fecha, dia);
}
const proyectoPorId = (id) => proyectos.find((p) => p.id === id) || null;
// Proyecto donde el Pomodoro está registrando tiempo (el que estaba elegido al iniciar el bloque).
const pidTemporizador = () => (proyectoPorId(pomodoro?.e.proyectoId) ? pomodoro.e.proyectoId : proyecto?.id);

// Reparte un tramo de trabajo entre los días que toca (si cruza la medianoche).
async function acreditar(inicio, fin) {
  const pid = pidTemporizador();
  if (!pid) return;
  let a = inicio;
  while (a < fin) {
    const b = Math.min(fin, siguienteMedianoche(a));
    const fecha = claveFecha(new Date(a));
    const dia = obtenerDia(fecha, pid);
    const seg = ((b - a) / 1000) * ESCALA;
    dia.segundos += seg;
    dia.segmentos.push({ inicio: new Date(a).toISOString(), fin: new Date(b).toISOString(), segundos: Math.round(seg) });
    await guardarDia(fecha, dia, pid);
    a = b;
  }
}

// Segundos de un día, incluyendo el bloque en curso que aún no se guardó.
function segundosDia(fecha, pid = proyecto.id, ahora = reloj.ahora()) {
  let s = obtenerDia(fecha, pid).segundos;
  const vivo = pid === pidTemporizador() ? pomodoro?.tramoEnVivo(ahora) : null;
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

const fechaFin = (p = proyecto) => sumarDias(p.inicio, DURACION_PROYECTO - 1);
const numeroDia = (fecha, p = proyecto) => diferenciaDias(p.inicio, fecha) + 1;
const enProyecto = (fecha, p = proyecto) => fecha >= p.inicio && fecha <= fechaFin(p);
// Un proyecto termina al pasar su día 90 o cuando se marca como terminado.
const terminado = (p, hoy = claveFecha()) => Boolean(p.cerrado) || hoy > fechaFin(p);

// Meta diaria de cada proyecto: 30, 60 o 90 minutos (los proyectos antiguos quedan en 90).
const metaMin = (p = proyecto) => ([30, 60, 90].includes(Number(p?.metaMin)) ? Number(p.metaMin) : 90);
const metaSeg = (p = proyecto) => metaMin(p) * 60;
const bloquesMeta = (p = proyecto) => Math.round(metaMin(p) / CONFIG_POMODORO.trabajoMin);

// Sin estados intermedios: un día cerrado es cumplido o no cumplido.
function estadoDia(fecha, hoy = claveFecha(), p = proyecto) {
  if (fecha > hoy || (p.cerrado && fecha > p.cerrado)) return 'futuro';
  if (segundosDia(fecha, p.id) >= metaSeg(p)) return 'cumplido';
  if (fecha === hoy) return 'hoy';
  return 'incumplido';
}

function resumen(p = proyecto) {
  const hoy = claveFecha();
  const dias = diasDe(p.id);
  let cumplidos = 0, incumplidos = 0, total = 0, racha = 0;
  const estados = [];
  for (let i = 0; i < DURACION_PROYECTO; i++) {
    const f = sumarDias(p.inicio, i);
    const est = estadoDia(f, hoy, p);
    estados.push(est);
    if (est === 'cumplido') cumplidos++;
    if (est === 'incumplido') incumplidos++;
  }
  for (const f of Object.keys(dias)) if (enProyecto(f, p)) total += dias[f].segundos;
  if (enProyecto(hoy, p)) total += segundosDia(hoy, p.id) - obtenerDia(hoy, p.id).segundos;
  // Racha: días verdes seguidos hasta hoy (hoy cuenta si ya está cumplido).
  let f = estadoDia(hoy, hoy, p) === 'cumplido' ? hoy : sumarDias(hoy, -1);
  while (enProyecto(f, p) && estadoDia(f, hoy, p) === 'cumplido') { racha++; f = sumarDias(f, -1); }
  const transcurridos = Math.min(DURACION_PROYECTO, Math.max(0, diferenciaDias(p.inicio, hoy) + 1));
  return { cumplidos, incumplidos, total, racha, estados, restantes: terminado(p, hoy) ? 0 : DURACION_PROYECTO - transcurridos };
}

// ---------- Pantallas ----------

async function seleccionarProyecto(id) {
  const p = proyectoPorId(id);
  if (!p) return;
  proyecto = p;
  await almacen.guardarProyectoActivo(id);
  firmaCalendario = '';
  $('pom-marcas').dataset.firma = '';
  pintarSelector();
}

function pintarSelector() {
  const sel = $('sel-proyecto');
  sel.replaceChildren();
  const hoy = claveFecha();
  const grupos = [['Activos', proyectos.filter((p) => !terminado(p, hoy))], ['Terminados', proyectos.filter((p) => terminado(p, hoy))]];
  for (const [nombre, lista] of grupos) {
    if (!lista.length) continue;
    const g = document.createElement('optgroup');
    g.label = nombre;
    for (const p of lista) g.appendChild(new Option(p.nombre, p.id, false, p.id === proyecto?.id));
    sel.appendChild(g);
  }
  $('cab-proyecto').textContent = proyecto ? `${proyecto.nombre} · ${proyecto.ejecutor} · meta ${metaMin()} min` : '90 días · 90 minutos · 1 objetivo';
}

function rutear() {
  const h = location.hash;
  // Enlaces de los recordatorios: #/abrir/<proyecto>/<fecha> y #/posponer/<proyecto>/<fecha>
  const enlace = h.match(/^#\/(abrir|posponer)\/([^/]+)\/(\d{4}-\d{2}-\d{2})$/);
  if (enlace && proyectos.length) {
    const [, tipo, pid, fecha] = enlace;
    (async () => {
      if (proyectoPorId(pid)) await seleccionarProyecto(decodeURIComponent(pid));
      if (tipo === 'abrir') location.replace(`#/dia/${fecha}`);
      else { location.replace('#/'); abrirPosponer(decodeURIComponent(pid), fecha); }
    })();
    return;
  }
  const m = h.match(/^#\/dia\/(\d{4}-\d{2}-\d{2})$/);
  if (!proyectos.length || h === '#/nuevo') vista = 'nuevo';
  else if (h === '#/proyectos') vista = 'proyectos';
  else if (h === '#/general') vista = 'general';
  else if (m && enProyecto(m[1])) vista = 'dia';
  else vista = 'calendario';

  document.body.dataset.vista = vista;
  const nuevo = vista === 'nuevo';
  $('pantalla-inicio').hidden = !nuevo;
  $('pantalla-app').hidden = nuevo;
  $('cab-acciones').hidden = !proyectos.length;
  $('btn-ajustes').hidden = !proyecto;
  if (nuevo) {
    const f = $('form-inicio');
    if (!f.dataset.abierto) { f.reset(); f.inicio.value = claveFecha(); f.dataset.abierto = '1'; }
    $('inicio-titulo').textContent = proyectos.length ? 'Aperturar un nuevo proyecto' : 'Aperturar proyecto';
    $('inicio-cancelar').hidden = !proyectos.length;
    return;
  }
  $('form-inicio').dataset.abierto = '';
  $('vista-calendario').hidden = vista !== 'calendario';
  $('vista-dia').hidden = vista !== 'dia';
  $('vista-proyectos').hidden = vista !== 'proyectos';
  $('vista-general').hidden = vista !== 'general';
  fechaAbierta = vista === 'dia' ? m[1] : null;
  if (vista === 'dia') { pintarBitacora(); window.scrollTo({ top: 0 }); }
  if (vista === 'calendario') { firmaCalendario = ''; pintarCalendario(); }
  if (vista === 'proyectos') { firmaProyectos = ''; pintarProyectos(); }
  if (vista === 'general') { firmaGeneral = ''; pintarGeneral(); }
  pintarResumen();
}

// ---------- Calendario general (todos los proyectos, solo visual) ----------

let firmaGeneral = '';
let mesGeneral = null; // 'AAAA-MM'

const siglas = (nombre) => {
  const pal = nombre.trim().split(/\s+/).filter((w) => w.length > 2 || /^\d/.test(w));
  const base = pal.length ? pal : nombre.trim().split(/\s+/);
  return (base.length > 1 ? base[0][0] + base[1][0] : base[0].slice(0, 2)).toUpperCase();
};

function moverMes(n) {
  const [a, m] = mesGeneral.split('-').map(Number);
  const d = new Date(a, m - 1 + n, 1, 12);
  mesGeneral = claveFecha(d).slice(0, 7);
  firmaGeneral = '';
  pintarGeneral();
}

function pintarGeneral() {
  const hoy = claveFecha();
  if (!mesGeneral) mesGeneral = hoy.slice(0, 7);
  const primero = `${mesGeneral}-01`;
  const diasMes = new Date(Number(mesGeneral.slice(0, 4)), Number(mesGeneral.slice(5, 7)), 0).getDate();
  const celdas = [];
  for (let i = 0; i < diasMes; i++) {
    const f = sumarDias(primero, i);
    const puntos = proyectos
      .filter((p) => enProyecto(f, p) && !(p.cerrado && f > p.cerrado))
      .map((p) => [p, estadoDia(f, hoy, p)]);
    celdas.push([f, puntos]);
  }
  const firma = hoy + mesGeneral + JSON.stringify(celdas.map(([f, ps]) => [f, ps.map(([p, e]) => p.id + p.nombre + e)]));
  if (firma === firmaGeneral) return;
  firmaGeneral = firma;

  $('gen-mes').textContent = nombreMes(primero);
  // Proyectos que aparecen este mes, con sus siglas
  const enMes = proyectos.filter((p) => celdas.some(([, ps]) => ps.some(([x]) => x.id === p.id)));
  const lista = $('gen-proyectos');
  lista.replaceChildren(...enMes.map((p) => {
    const c = document.createElement('span');
    c.className = 'gen-chip';
    const sg = document.createElement('b');
    sg.textContent = siglas(p.nombre);
    c.append(sg, ` ${p.nombre}${terminado(p, hoy) ? ' (terminado)' : ''}`);
    return c;
  }));
  if (!enMes.length) lista.textContent = 'Ningún proyecto tiene días en este mes.';

  const cal = $('gen-calendario');
  cal.replaceChildren();
  for (let i = 0; i < diaSemanaLunes(primero); i++) {
    const v = document.createElement('div');
    v.className = 'celda-vacia';
    cal.appendChild(v);
  }
  const nombresEstado = { cumplido: 'Cumplido', incumplido: 'No cumplido', hoy: 'Hoy, en curso', futuro: 'Por venir' };
  for (const [f, puntos] of celdas) {
    const celda = document.createElement('div');
    celda.className = 'gen-dia' + (f === hoy ? ' es-hoy' : '');
    const num = document.createElement('span');
    num.className = 'gen-num';
    num.textContent = Number(f.slice(8));
    const cont = document.createElement('div');
    cont.className = 'gen-puntos';
    for (const [p, est] of puntos) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `gen-punto ${est}`;
      b.textContent = siglas(p.nombre);
      b.title = `${p.nombre} · Día ${numeroDia(f, p)} de ${DURACION_PROYECTO} · ${nombresEstado[est]}`;
      b.onclick = async () => { await seleccionarProyecto(p.id); location.hash = `#/dia/${f}`; };
      cont.appendChild(b);
    }
    celda.append(num, cont);
    cal.appendChild(celda);
  }
}

// ---------- Lista de proyectos ----------

let firmaProyectos = '';

function tarjetaProyecto(p, hoy) {
  const r = resumen(p);
  const fin = terminado(p, hoy);
  const trabajando = pomodoro.e.fase !== 'inactivo' && pidTemporizador() === p.id;
  const el = document.createElement('a');
  el.href = '#/';
  el.className = 'tarjeta proy' + (p.id === proyecto?.id ? ' seleccionado' : '');
  el.dataset.id = p.id;
  let etiqueta, clase = '';
  if (trabajando) { etiqueta = '🍅 En curso'; clase = 'trabajando'; }
  else if (fin) { etiqueta = p.cerrado ? `Terminado el ${fechaCorta(p.cerrado)}` : 'Completó 90 días'; clase = 'terminado'; }
  else if (hoy < p.inicio) etiqueta = `Inicia ${fechaCorta(p.inicio)}`;
  else etiqueta = `Día ${numeroDia(hoy, p)} de ${DURACION_PROYECTO}`;
  const cab = document.createElement('div');
  cab.className = 'proy-cab';
  const h = document.createElement('h4');
  h.textContent = p.nombre;
  const et = document.createElement('span');
  et.className = `etiqueta-estado ${clase}`;
  et.textContent = etiqueta;
  cab.append(h, et);
  const sub = document.createElement('div');
  sub.className = 'proy-sub';
  sub.textContent = `${p.tema ? p.tema + ' · ' : ''}${p.ejecutor} · Meta ${metaMin(p)} min · ${fechaCorta(p.inicio)} al ${fechaCorta(fechaFin(p))}`;
  const datos = document.createElement('div');
  datos.className = 'proy-datos';
  datos.innerHTML = `<span><b class="v">${r.cumplidos}</b> cumplidos</span><span><b class="r">${r.incumplidos}</b> no cumplidos</span><span><b>${formatoDuracion(r.total)}</b></span>`;
  const mini = document.createElement('div');
  mini.className = 'mini-cal';
  for (const est of r.estados) { const i = document.createElement('i'); i.className = est; mini.appendChild(i); }
  const borrar = document.createElement('button');
  borrar.type = 'button';
  borrar.className = 'btn btn-mini-borrar';
  borrar.textContent = '🗑 Eliminar';
  borrar.title = 'Eliminar este proyecto y sus bitácoras';
  borrar.onclick = (ev) => { ev.preventDefault(); ev.stopPropagation(); eliminarProyecto(p); };
  el.append(cab, sub, datos, mini, borrar);
  el.onclick = async (ev) => { ev.preventDefault(); await seleccionarProyecto(p.id); location.hash = '#/'; };
  return el;
}

function pintarProyectos() {
  const hoy = claveFecha();
  const firma = hoy + proyectos.map((p) => p.id + p.nombre + p.cerrado + Math.floor(resumen(p).total / 60)).join() + proyecto?.id + pomodoro.e.fase + pidTemporizador();
  if (firma === firmaProyectos) return;
  firmaProyectos = firma;
  for (const [cont, lista, vacio] of [
    ['lista-activos', proyectos.filter((p) => !terminado(p, hoy)), 'No hay proyectos activos.'],
    ['lista-terminados', proyectos.filter((p) => terminado(p, hoy)), 'Aún no hay proyectos terminados.'],
  ]) {
    const c = $(cont);
    c.replaceChildren(...lista.map((p) => tarjetaProyecto(p, hoy)));
    if (!lista.length) { const v = document.createElement('p'); v.className = 'lista-vacia'; v.textContent = vacio; c.appendChild(v); }
  }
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
  if (!proyecto) return;
  const hoy = claveFecha();
  const r = resumen();
  let textoDia;
  if (hoy < proyecto.inicio) textoDia = `Inicia ${fechaCorta(proyecto.inicio)}`;
  else if (terminado(proyecto, hoy)) textoDia = 'Terminado';
  else textoDia = `${numeroDia(hoy)} de ${DURACION_PROYECTO}`;
  $('res-dia').textContent = textoDia;
  $('res-total').textContent = formatoDuracion(r.total);
  $('res-cumplidos').textContent = r.cumplidos;
  $('res-incumplidos').textContent = r.incumplidos;
  $('res-racha').textContent = `${r.racha} ${r.racha === 1 ? 'día' : 'días'}`;
  $('res-restantes').textContent = r.restantes;

  const seg = segundosDia(hoy);
  const min = Math.floor(seg / 60);
  $('hoy-minutos').textContent = `${min} de ${metaMin()} min`;
  $('hoy-barra').style.width = `${Math.min(100, (seg / metaSeg()) * 100)}%`;
  $('hoy-barra').classList.toggle('lleno', seg >= metaSeg());
  let texto;
  if (proyecto.cerrado) texto = 'Este proyecto está marcado como terminado.';
  else if (!enProyecto(hoy)) texto = hoy < proyecto.inicio ? 'El proyecto aún no comienza.' : '¡Proyecto de 90 días terminado!';
  else if (seg >= metaSeg()) {
    const extra = Math.floor((seg - metaSeg()) / 60);
    texto = `¡Día cumplido! 🎉${extra > 0 ? ` Llevas ${extra} min extra.` : ' Si quieres, sigue con otro bloque.'}`;
  } else texto = `Te faltan ${Math.ceil((metaSeg() - seg) / 60)} min. El día cierra a medianoche.`;
  $('hoy-texto').textContent = texto;
  $('hoy-enlace').hidden = !enProyecto(hoy) || Boolean(proyecto.cerrado);
  $('hoy-enlace').href = `#/dia/${hoy}`;
}

// ---------- Bitácora del día ----------

const CAMPOS = ['tema', 'aprendi', 'mejorar', 'acciones', 'notas'];
let temporizadorGuardado = null;

function temaSugerido(fecha) {
  for (let f = sumarDias(fecha, -1); f >= proyecto.inicio; f = sumarDias(f, -1)) {
    const t = diasDe(proyecto.id)[f]?.entrada?.tema;
    if (t) return t;
  }
  return proyecto.tema || '';
}

function pintarBitacora() {
  const f = fechaAbierta;
  const hoy = claveFecha();
  const dia = obtenerDia(f);
  // En modo prueba se puede llenar cualquier día; en la real, solo hoy y si el proyecto sigue abierto.
  const editable = MODO_PRUEBA || (f === hoy && !proyecto.cerrado);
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
  } else if (f < hoy || proyecto.cerrado) {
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
  $('bit-tiempo').textContent = `${Math.floor(seg / 60)} min (meta: ${metaMin()} min)`;
  const ins = $('bit-estado');
  ins.className = `insignia ${est}`;
  ins.textContent = { cumplido: '✔ Cumplido', incumplido: '✖ No cumplido', hoy: '● En curso', futuro: 'Por venir' }[est];
  const d = obtenerDia(f);
  $('bit-bloques').textContent = est === 'futuro' ? '' :
    `Bloques completos: ${d.bloquesCompletos || 0} · Tramos registrados: ${d.segmentos?.length || 0}`;
}

const puedeEditar = () => fechaAbierta && (MODO_PRUEBA || (fechaAbierta === claveFecha() && !proyecto.cerrado));

function alEscribir() {
  if (!puedeEditar()) return;
  $('bit-guardado').textContent = 'Guardando…';
  clearTimeout(temporizadorGuardado);
  temporizadorGuardado = setTimeout(guardarBitacora, 500);
}

async function guardarBitacora() {
  clearTimeout(temporizadorGuardado);
  temporizadorGuardado = null;
  if (!puedeEditar()) return;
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
  const pidT = pidTemporizador();
  const pT = proyectoPorId(pidT);
  const lp = $('pom-proyecto');
  if (fase !== 'inactivo' && pT && pidT !== proyecto?.id) {
    lp.className = 'pom-proyecto otro';
    lp.innerHTML = '';
    lp.append('Registrando en ', Object.assign(document.createElement('strong'), { textContent: pT.nombre }), ' (otro proyecto)');
  } else {
    lp.className = 'pom-proyecto';
    lp.textContent = '';
    if (proyecto) lp.append(fase === 'inactivo' ? 'Proyecto: ' : 'Registrando en ', Object.assign(document.createElement('strong'), { textContent: proyecto.nombre }));
  }
  const bloqueado = fase === 'inactivo' && proyecto && (proyecto.cerrado || (!enProyecto(claveFecha()) && !MODO_PRUEBA));
  $('pom-iniciar').disabled = Boolean(bloqueado);
  $('pom-iniciar').title = bloqueado ? 'Este proyecto no está en curso hoy.' : '';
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
  const pid = fase === 'inactivo' ? proyecto?.id : pidTemporizador();
  const hechos = pid ? obtenerDia(claveFecha(), pid).bloquesCompletos || 0 : 0;
  const trabajando = fase === 'trabajo';
  const actual = trabajando ? hechos + 1 : null;
  const meta = bloquesMeta(proyectoPorId(pid) || proyecto);
  const total = Math.max(meta, hechos + (trabajando ? 1 : 0));
  const firma = `${pid}|${meta}|${hechos}|${actual}`;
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
    texto = `¡${hechos} ${hechos === 1 ? 'pomodoro' : 'pomodoros'} hoy! Meta cumplida`;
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
    const pid = pidTemporizador();
    const fecha = claveFecha(new Date(datos.fin - 1));
    const dia = obtenerDia(fecha, pid);
    dia.bloquesCompletos = (dia.bloquesCompletos || 0) + 1;
    await guardarDia(fecha, dia, pid);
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
    if (!proyecto) return;
    pomodoro.e.proyectoId = proyecto.id; // el bloque se registra en el proyecto elegido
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
  if (!pomodoro) return;
  pomodoro.actualizar();
  if (!proyecto) return;
  const hoy = claveFecha();
  if (hoy !== hoyAnterior) {
    // Pasó la medianoche: se cierra el día anterior.
    hoyAnterior = hoy;
    if (pomodoro.e.fase === 'inactivo') pomodoro.e.aviso = '';
    firmaCalendario = '';
    pintarSelector();
    if (fechaAbierta) pintarBitacora();
  }
  pintarPomodoro();
  pintarResumen();
  if (vista === 'dia') pintarTiempoBitacora();
  else if (vista === 'calendario') pintarCalendario();
  else if (vista === 'proyectos') pintarProyectos();
  else if (vista === 'general') pintarGeneral();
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
    if (proyectos.length && !confirm('Esto reemplazará todos los proyectos actuales por los de la copia. ¿Continuar?')) return;
    await almacen.importar(datos);
    history.replaceState(null, '', location.pathname + location.search);
    location.reload();
  } catch (err) {
    alert(`No se pudo importar: ${err.message}`);
  }
}

async function guardarProyecto(p) {
  proyectos = proyectos.map((x) => (x.id === p.id ? p : x));
  if (proyecto?.id === p.id) proyecto = p;
  await almacen.guardarProyectos(proyectos);
  firmaCalendario = '';
  firmaProyectos = '';
  pintarSelector();
}

function pintarEstadoAjustes() {
  const hoy = claveFecha();
  const fin = terminado(proyecto, hoy);
  $('ajustes-estado').textContent = proyecto.cerrado
    ? `Marcado como terminado el ${fechaLarga(proyecto.cerrado)}. Sus bitácoras se conservan para consulta.`
    : fin ? 'Completó sus 90 días.' : 'Activo. Si lo terminas antes, quedará en la lista de terminados y podrás seguir consultando sus bitácoras.';
  $('btn-cerrar-proyecto').hidden = fin;
  $('btn-reabrir-proyecto').hidden = !proyecto.cerrado;
}

// Elimina un proyecto y todas sus bitácoras (pide confirmación).
async function eliminarProyecto(p) {
  if (!confirm(`Se eliminará "${p.nombre}" y todas sus bitácoras de este navegador. No se puede deshacer. ¿Eliminar?`)) return false;
  if (pidTemporizador() === p.id && pomodoro.e.fase !== 'inactivo') pomodoro.detener();
  await almacen.borrarProyecto(p.id);
  proyectos = proyectos.filter((x) => x.id !== p.id);
  delete diasPor[p.id];
  if (proyecto?.id === p.id) {
    proyecto = null;
    const siguiente = proyectos.find((x) => !terminado(x)) || proyectos[0];
    if (siguiente) await seleccionarProyecto(siguiente.id);
  }
  pintarSelector();
  firmaProyectos = '';
  const destino = proyectos.length ? '#/proyectos' : '#/nuevo';
  if (location.hash === destino) rutear(); else location.hash = destino;
  return true;
}

function conectarAjustes() {
  const dlg = $('dlg-ajustes');
  const form = $('form-ajustes');
  $('btn-ajustes').onclick = () => {
    form.nombre.value = proyecto.nombre;
    form.tema.value = proyecto.tema || '';
    form.ejecutor.value = proyecto.ejecutor;
    form.inicio.value = proyecto.inicio;
    form.metaMin.value = String(metaMin());
    pintarEstadoAjustes();
    dlg.returnValue = '';
    dlg.showModal();
  };
  dlg.addEventListener('close', async () => {
    if (dlg.returnValue !== 'guardar') return;
    await guardarProyecto({
      ...proyecto,
      nombre: form.nombre.value.trim(),
      tema: form.tema.value.trim(),
      ejecutor: form.ejecutor.value.trim(),
      inicio: form.inicio.value,
      metaMin: Number(form.metaMin.value),
    });
    rutear();
  });
  $('btn-cerrar-proyecto').onclick = async () => {
    if (!confirm(`¿Marcar "${proyecto.nombre}" como terminado? Ya no se podrá registrar tiempo ni llenar bitácoras en él, pero podrás consultarlas.`)) return;
    if (pomodoro.e.fase !== 'inactivo' && pidTemporizador() === proyecto.id) pomodoro.detener();
    await guardarProyecto({ ...proyecto, cerrado: claveFecha() });
    pintarEstadoAjustes();
    rutear();
  };
  $('btn-reabrir-proyecto').onclick = async () => {
    const { cerrado, ...resto } = proyecto;
    await guardarProyecto(resto);
    pintarEstadoAjustes();
    rutear();
  };
  $('btn-exportar').onclick = async () => descargarCopia(await almacen.exportar());
  $('importar-ajustes').onchange = importarArchivo;
  $('importar-inicio').onchange = importarArchivo;
  $('btn-borrar-proyecto').onclick = async () => {
    if (await eliminarProyecto(proyecto)) dlg.close();
  };
  if (almacen.servidor) {
    $('ajustes-servidor').hidden = false;
    $('ayuda-copia').textContent = 'Tus datos están guardados en tu servidor. Igual conviene descargar una copia de vez en cuando.';
    $('btn-salir').onclick = async () => { await almacen.salir(); location.hash = ''; location.reload(); };
    $('btn-cambiar-clave').onclick = async () => {
      const msg = $('clave-mensaje');
      try {
        await almacen.cambiarClave($('clave-actual').value, $('clave-nueva').value);
        msg.textContent = 'Contraseña cambiada.';
        $('clave-actual').value = ''; $('clave-nueva').value = '';
      } catch (e) { msg.textContent = e.message; }
    };
  }
  $('btn-borrar').onclick = async () => {
    if (!confirm('Se borrarán TODOS los proyectos y sus bitácoras de este navegador. Te recomendamos descargar una copia antes. ¿Borrar todo?')) return;
    await almacen.borrarTodo();
    location.hash = '';
    location.reload();
  };
}

// ---------- Recordatorios ----------

const DIAS_SEMANA = [['1', 'Lunes'], ['2', 'Martes'], ['3', 'Miércoles'], ['4', 'Jueves'], ['5', 'Viernes'], ['6', 'Sábado'], ['0', 'Domingo']];
const esIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
const instalada = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

function horaDelDia(p, fecha, pospuesto = '') {
  if (pospuesto) return pospuesto === '-' ? '' : pospuesto;
  const rec = p.recordatorios || {};
  if (rec.especiales && fecha in rec.especiales) return rec.especiales[fecha];
  return rec.semana?.[String(new Date(fecha + 'T12:00').getDay())] || '';
}

function filaEspecial(fecha = '', hora = '') {
  const fila = document.createElement('div');
  fila.className = 'fila';
  const f = Object.assign(document.createElement('input'), { type: 'date', value: fecha, className: 'esp-fecha' });
  const h = Object.assign(document.createElement('input'), { type: 'time', value: hora, className: 'esp-hora' });
  const x = Object.assign(document.createElement('button'), { type: 'button', className: 'btn btn-fantasma btn-mini', textContent: '✕', title: 'Quitar' });
  x.onclick = () => fila.remove();
  fila.append(f, h, x);
  $('rec-especiales').appendChild(fila);
}

async function registrarSW() {
  if (!('serviceWorker' in navigator)) return null;
  return navigator.serviceWorker.register('sw.js');
}

async function estadoPush(cfg) {
  const est = $('rec-push-estado');
  const activar = $('rec-activar-push');
  const desactivar = $('rec-desactivar-push');
  $('rec-ios').hidden = !(esIOS && !instalada);
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    est.textContent = esIOS && !instalada
      ? 'Este iPhone necesita la bitácora instalada en la pantalla de inicio para recibir notificaciones.'
      : 'Este navegador no permite notificaciones push.';
    activar.hidden = true; desactivar.hidden = true;
    return;
  }
  const reg = await navigator.serviceWorker.getRegistration();
  const sus = await reg?.pushManager.getSubscription();
  const n = cfg?.dispositivos ?? 0;
  if (Notification.permission === 'denied') {
    est.textContent = 'Bloqueaste las notificaciones de este sitio. Actívalas en los ajustes del navegador.';
  } else {
    est.textContent = (sus ? '✅ Este dispositivo recibe notificaciones.' : 'Este dispositivo todavía no recibe notificaciones.')
      + ` Dispositivos activos: ${n}.`;
  }
  activar.hidden = Boolean(sus);
  desactivar.hidden = !sus;
}

function b64aBytes(b64) {
  const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

async function activarPush() {
  const msg = $('rec-mensaje');
  try {
    const permiso = await Notification.requestPermission();
    if (permiso !== 'granted') throw new Error('No diste permiso para las notificaciones.');
    const reg = (await navigator.serviceWorker.getRegistration()) || (await registrarSW());
    await navigator.serviceWorker.ready;
    const cfg = await almacen.avisosConfig();
    const sus = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64aBytes(cfg.vapidPublica) });
    const r = await almacen.suscribir(sus.toJSON(), navigator.userAgent);
    msg.textContent = '✅ Notificaciones activadas en este dispositivo.';
    await estadoPush({ dispositivos: r.dispositivos });
  } catch (e) {
    msg.textContent = `No se pudieron activar: ${e.message}`;
  }
}

async function desactivarPush() {
  const reg = await navigator.serviceWorker.getRegistration();
  const sus = await reg?.pushManager.getSubscription();
  if (sus) {
    const r = await almacen.desuscribir(sus.endpoint);
    await sus.unsubscribe();
    await estadoPush({ dispositivos: r.dispositivos });
  }
}

async function pintarHoyRecordatorio() {
  const cont = $('rec-hoy');
  cont.replaceChildren();
  const hoy = claveFecha();
  if (!almacen.servidor || !enProyecto(hoy) || proyecto.cerrado) return;
  const { hora: pos } = await almacen.posponerInfo(proyecto.id, hoy).catch(() => ({ hora: '' }));
  const h = horaDelDia(proyecto, hoy, pos);
  const t = document.createElement('span');
  t.textContent = h ? `Hoy te aviso a las ${h}${pos && pos !== '-' ? ' (pospuesto)' : ''}.` : 'Hoy no hay aviso.';
  const b = Object.assign(document.createElement('button'), { type: 'button', className: 'btn btn-mini', textContent: '⏰ Posponer hoy' });
  b.onclick = () => { $('dlg-recordatorios').close(); abrirPosponer(proyecto.id, hoy); };
  cont.append(t, b);
}

async function abrirRecordatorios() {
  const rec = proyecto.recordatorios || {};
  $('rec-proyecto').textContent = proyecto.nombre;
  $('rec-mensaje').textContent = '';
  const semana = $('rec-semana');
  semana.replaceChildren(...DIAS_SEMANA.map(([n, nombre]) => {
    const l = document.createElement('label');
    l.append(nombre, Object.assign(document.createElement('input'), { type: 'time', value: rec.semana?.[n] || '', name: `dia${n}` }));
    return l;
  }));
  $('rec-especiales').replaceChildren();
  Object.entries(rec.especiales || {}).sort().forEach(([f, h]) => filaEspecial(f, h));
  $('rec-local').hidden = Boolean(almacen.servidor);
  $('rec-canales').hidden = !almacen.servidor;
  $('dlg-recordatorios').returnValue = '';
  $('dlg-recordatorios').showModal();
  if (almacen.servidor) {
    const cfg = await almacen.avisosConfig();
    $('rec-email').value = cfg.email || '';
    $('rec-usar-email').checked = cfg.usarEmail !== false;
    $('rec-usar-push').checked = cfg.usarPush !== false;
    $('rec-cron').textContent = cfg.cronVisto
      ? `Última revisión automática: ${new Date(cfg.cronVisto).toLocaleString('es')}.`
      : '⚠️ Falta activar la revisión automática (cron) en Hostinger; sin ella no salen los avisos programados.';
    const ue = cfg.ultimoEmail;
    $('rec-cron').textContent += cfg.smtp ? ' Correo: buzón configurado.' : ' Correo: falta configurar el buzón (los emails pueden ir a spam o no llegar).';
    if (ue) $('rec-cron').textContent += ` Último email (${new Date(ue.cuando).toLocaleString('es')}): ${ue.ok ? 'enviado ✅' : 'falló ❌'} vía ${ue.via}${ue.error ? ' — ' + ue.error : ''}.`;
    await estadoPush(cfg);
    await pintarHoyRecordatorio();
  }
}

async function guardarRecordatorios() {
  const semana = {};
  for (const [n] of DIAS_SEMANA) semana[n] = $('form-recordatorios').elements[`dia${n}`].value;
  const especiales = {};
  for (const fila of $('rec-especiales').querySelectorAll('.fila')) {
    const f = fila.querySelector('.esp-fecha').value;
    if (f) especiales[f] = fila.querySelector('.esp-hora').value;
  }
  await guardarProyecto({ ...proyecto, recordatorios: { semana, especiales } });
  if (almacen.servidor) {
    await almacen.guardarAvisosConfig({
      email: $('rec-email').value.trim(),
      usarEmail: $('rec-usar-email').checked,
      usarPush: $('rec-usar-push').checked,
    });
  }
}

let posponerDe = null;
async function abrirPosponer(pid, fecha) {
  const p = proyectoPorId(pid);
  if (!p || !almacen.servidor) return;
  posponerDe = { pid, fecha };
  $('pos-proyecto').textContent = p.nombre;
  $('pos-fecha').textContent = fechaLarga(fecha);
  const { hora: pos } = await almacen.posponerInfo(pid, fecha).catch(() => ({ hora: '' }));
  const h = horaDelDia(p, fecha, pos);
  $('pos-actual').textContent = h ? `Aviso actual: ${h}.` : 'Ahora mismo no hay aviso para este día.';
  const d = new Date(reloj.ahora() + 3600000);
  $('pos-hora').value = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  $('dlg-posponer').returnValue = '';
  $('dlg-posponer').showModal();
}

function conectarRecordatorios() {
  $('btn-recordatorios').onclick = abrirRecordatorios;
  $('rec-agregar').onclick = () => filaEspecial();
  $('rec-copiar').onclick = () => {
    const f = $('form-recordatorios').elements;
    for (const [n] of DIAS_SEMANA) f[`dia${n}`].value = f.dia1.value;
  };
  $('rec-activar-push').onclick = activarPush;
  $('rec-desactivar-push').onclick = desactivarPush;
  $('rec-probar').onclick = async () => {
    await guardarRecordatorios();
    $('rec-mensaje').textContent = 'Enviando…';
    try {
      const r = await almacen.probarAviso(proyecto.id);
      $('rec-mensaje').textContent = `Aviso de prueba enviado (${r.resultado}). Revisa tu correo (también la carpeta de spam) y tus notificaciones.`;
    } catch (e) { $('rec-mensaje').textContent = e.message; }
  };
  $('dlg-recordatorios').addEventListener('close', async () => {
    if ($('dlg-recordatorios').returnValue === 'guardar') await guardarRecordatorios();
  });
  for (const b of document.querySelectorAll('#form-posponer [data-minutos]')) {
    b.onclick = () => {
      const d = new Date(reloj.ahora() + Number(b.dataset.minutos) * 60000);
      $('pos-hora').value = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    };
  }
  $('dlg-posponer').addEventListener('close', async () => {
    const v = $('dlg-posponer').returnValue;
    if (!posponerDe || (v !== 'guardar' && v !== 'ninguno')) return;
    const hora = v === 'ninguno' ? '-' : $('pos-hora').value;
    if (!hora) return;
    await almacen.posponer(posponerDe.pid, posponerDe.fecha, hora);
    mostrarAvisoOk(hora === '-' ? 'Listo: hoy no te llegarán más avisos de este proyecto.' : `Listo: te aviso a las ${hora}.`);
  });
}

function mostrarAvisoOk(texto) {
  const a = $('aviso-error');
  a.textContent = texto;
  a.classList.add('ok');
  a.hidden = false;
  setTimeout(() => { a.hidden = true; a.classList.remove('ok'); }, 6000);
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
    pintarSelector();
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

function mostrarError(texto) {
  const a = $('aviso-error');
  a.textContent = texto;
  a.hidden = false;
  clearTimeout(mostrarError.t);
  mostrarError.t = setTimeout(() => { a.hidden = true; }, 8000);
}

// Pide la contraseña (o la crea la primera vez). Resuelve cuando hay sesión.
function pedirAcceso(estado) {
  return new Promise((resolver) => {
    const crear = !estado.tieneClave;
    $('pantalla-acceso').hidden = false;
    $('acceso-titulo').textContent = crear ? 'Crea tu contraseña' : 'Entrar a la bitácora';
    $('acceso-ayuda').textContent = crear
      ? 'Es la primera vez que abres la bitácora en tu servidor. Elige una contraseña de al menos 8 caracteres; la usarás para entrar desde cualquier dispositivo.'
      : 'Escribe tu contraseña para ver tus proyectos.';
    $('acceso-repetir').hidden = !crear;
    const form = $('form-acceso');
    form.clave.autocomplete = crear ? 'new-password' : 'current-password';
    form.clave.focus();
    form.onsubmit = async (ev) => {
      ev.preventDefault();
      const err = $('acceso-error');
      err.hidden = true;
      try {
        if (crear) {
          if (form.clave.value !== form.repetir.value) throw new Error('Las contraseñas no coinciden.');
          await almacen.crearClave(form.clave.value);
        } else {
          await almacen.entrar(form.clave.value);
        }
        form.reset();
        $('pantalla-acceso').hidden = true;
        resolver();
      } catch (e) {
        err.textContent = e.message;
        err.hidden = false;
      }
    };
  });
}

async function arrancar() {
  if (MODO_PRUEBA) {
    $('aviso-prueba').hidden = false;
    conectarSimulador();
  }
  almacen = await crearAlmacen({ prueba: MODO_PRUEBA });
  if (almacen.servidor) {
    if (almacen.errorInicial) {
      $('aviso-error').textContent = almacen.errorInicial; // queda visible: hay que corregir la configuración
      $('aviso-error').hidden = false;
      return;
    }
    almacen.alError = mostrarError;
    window.addEventListener('unhandledrejection', (ev) => {
      if (ev.reason instanceof ErrorSesion) location.reload();
    });
    if (!almacen.estadoInicial.conectado) await pedirAcceso(almacen.estadoInicial);
    // El servidor necesita saber tu zona horaria y la dirección de la app para los avisos.
    almacen.guardarAvisosConfig({
      zona: Intl.DateTimeFormat().resolvedOptions().timeZone,
      urlApp: location.origin + location.pathname,
    }).catch(() => {});
    registrarSW().catch(() => {});
  }
  hoyAnterior = claveFecha();
  proyectos = await almacen.obtenerProyectos();
  for (const p of proyectos) diasPor[p.id] = await almacen.obtenerDias(p.id);
  const idActivo = await almacen.obtenerProyectoActivo();
  proyecto = proyectoPorId(idActivo) || proyectos.find((p) => !terminado(p)) || proyectos[0] || null;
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
  conectarRecordatorios();
  $('gen-anterior').onclick = () => moverMes(-1);
  $('gen-siguiente').onclick = () => moverMes(1);
  $('gen-hoy').onclick = () => { mesGeneral = null; firmaGeneral = ''; pintarGeneral(); };
  $('sel-proyecto').onchange = async (ev) => {
    await guardarBitacora();
    await seleccionarProyecto(ev.target.value);
    location.hash = '#/';
    rutear();
  };

  $('form-inicio').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = ev.target;
    const nuevo = {
      id: nuevoId(),
      nombre: f.nombre.value.trim(),
      tema: f.tema.value.trim(),
      ejecutor: f.ejecutor.value.trim(),
      inicio: f.inicio.value,
      metaMin: Number(f.metaMin.value),
      creado: new Date().toISOString(),
    };
    proyectos.push(nuevo);
    diasPor[nuevo.id] = {};
    await almacen.guardarProyectos(proyectos);
    await seleccionarProyecto(nuevo.id);
    f.dataset.abierto = '';
    if (location.hash === '#/') rutear(); else location.hash = '#/';
    tic();
  });

  pintarSelector();
  rutear();
  tic();
  setInterval(tic, 250);
}

arrancar();
