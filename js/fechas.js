// Utilidades de fechas en hora local. Un día cierra a medianoche local.

export const DURACION_PROYECTO = 90; // días
export const META_SEGUNDOS = 90 * 60; // 90 minutos diarios

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MESES_LARGOS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
  'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAS_LARGOS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

// Reloj de la app. En modo prueba se puede adelantar para simular otros días.
export const reloj = {
  desfase: 0,
  ahora() { return Date.now() + this.desfase; },
};

const dos = (n) => String(n).padStart(2, '0');

export function claveFecha(d = new Date(reloj.ahora())) {
  return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
}

export function desdeClave(clave) {
  const [a, m, d] = clave.split('-').map(Number);
  return new Date(a, m - 1, d, 12); // mediodía: evita problemas con horario de verano
}

export function sumarDias(clave, n) {
  const d = desdeClave(clave);
  d.setDate(d.getDate() + n);
  return claveFecha(d);
}

export function diferenciaDias(desde, hasta) {
  return Math.round((desdeClave(hasta) - desdeClave(desde)) / 86400000);
}

// Inicio (en ms) del día siguiente a la fecha del instante dado.
export function siguienteMedianoche(ms) {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 0, 0, 0).getTime();
}

export function fechaCorta(clave) {
  const d = desdeClave(clave);
  return `${d.getDate()} ${MESES[d.getMonth()]}`;
}

export function fechaLarga(clave) {
  const d = desdeClave(clave);
  return `${DIAS_LARGOS[d.getDay()]} ${d.getDate()} de ${MESES_LARGOS[d.getMonth()]} de ${d.getFullYear()}`;
}

export function fechaNumerica(clave) {
  const d = desdeClave(clave);
  return `${dos(d.getDate())}/${dos(d.getMonth() + 1)}/${d.getFullYear()}`;
}

export function nombreMes(clave) {
  const d = desdeClave(clave);
  return `${MESES_LARGOS[d.getMonth()]} ${d.getFullYear()}`;
}

// 0 = lunes ... 6 = domingo
export function diaSemanaLunes(clave) {
  return (desdeClave(clave).getDay() + 6) % 7;
}

export function formatoDuracion(segundos) {
  const min = Math.floor(segundos / 60);
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h === 0) return `${m} min`;
  return `${h} h ${dos(m)} min`;
}

export function formatoReloj(segundos) {
  const s = Math.max(0, Math.ceil(segundos));
  return `${dos(Math.floor(s / 60))}:${dos(s % 60)}`;
}
