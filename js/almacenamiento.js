// Capa de datos de la bitácora.
//
// Toda la app habla SOLO con un "almacén" que cumple esta interfaz (todos los
// métodos son asíncronos para que más adelante se puedan cambiar por llamadas
// a un servidor, por ejemplo PHP + MySQL en Hostinger, sin tocar el resto):
//
//   obtenerProyectos()              -> [proyecto, ...]
//   guardarProyectos(lista)
//   obtenerProyectoActivo()         -> id del proyecto seleccionado o null
//   guardarProyectoActivo(id)
//   obtenerDias(idProyecto)         -> { 'AAAA-MM-DD': dia, ... }
//   guardarDia(idProyecto, fecha, dia)
//   borrarProyecto(idProyecto)
//   obtenerTemporizador()           -> estado del Pomodoro o null
//   guardarTemporizador(estado)
//   exportar()                      -> { version: 2, proyectos, dias: { id: {...} } }
//   importar(datos)                 (acepta copias de la versión 1 y 2)
//   borrarTodo()
//
// Proyecto: { id, nombre, tema, ejecutor, inicio: 'AAAA-MM-DD', creado, cerrado?: 'AAAA-MM-DD' }
// Día:      { segundos, bloquesCompletos, segmentos: [{inicio, fin, segundos}],
//             entrada: { tema, aprendi, mejorar, acciones, notas } }

export function nuevoId() {
  return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

export class AlmacenLocal {
  constructor(prefijo) {
    this.p = prefijo;
    this._migrarV1();
  }
  _leer(clave, porDefecto = null) {
    try {
      const v = localStorage.getItem(this.p + clave);
      return v === null ? porDefecto : JSON.parse(v);
    } catch {
      return porDefecto;
    }
  }
  _escribir(clave, valor) {
    if (valor === null || valor === undefined) localStorage.removeItem(this.p + clave);
    else localStorage.setItem(this.p + clave, JSON.stringify(valor));
  }

  // La versión 1 guardaba un solo proyecto en 'proyecto' y sus días en 'dias'.
  _migrarV1() {
    const viejo = this._leer('proyecto');
    if (!viejo) return;
    const id = viejo.id || nuevoId();
    const lista = this._leer('proyectos', []);
    lista.push({ ...viejo, id });
    this._escribir('proyectos', lista);
    this._escribir(`dias:${id}`, this._leer('dias', {}));
    this._escribir('activo', id);
    const t = this._leer('temporizador');
    if (t && !t.proyectoId) this._escribir('temporizador', { ...t, proyectoId: id });
    this._escribir('proyecto', null);
    this._escribir('dias', null);
  }

  async obtenerProyectos() { return this._leer('proyectos', []); }
  async guardarProyectos(lista) { this._escribir('proyectos', lista); }
  async obtenerProyectoActivo() { return this._leer('activo'); }
  async guardarProyectoActivo(id) { this._escribir('activo', id); }

  async obtenerDias(id) { return this._leer(`dias:${id}`, {}); }
  async guardarDia(id, fecha, dia) {
    const dias = this._leer(`dias:${id}`, {});
    dias[fecha] = dia;
    this._escribir(`dias:${id}`, dias);
  }
  async borrarProyecto(id) {
    this._escribir('proyectos', this._leer('proyectos', []).filter((p) => p.id !== id));
    this._escribir(`dias:${id}`, null);
    if (this._leer('activo') === id) this._escribir('activo', null);
  }

  async obtenerTemporizador() { return this._leer('temporizador'); }
  async guardarTemporizador(estado) { this._escribir('temporizador', estado); }

  async exportar() {
    const proyectos = this._leer('proyectos', []);
    const dias = {};
    for (const p of proyectos) dias[p.id] = this._leer(`dias:${p.id}`, {});
    return { version: 2, exportado: new Date().toISOString(), proyectos, dias };
  }
  async importar(datos) {
    const { proyectos, dias } = normalizarCopia(datos);
    await this.borrarTodo();
    this._escribir('proyectos', proyectos);
    for (const p of proyectos) this._escribir(`dias:${p.id}`, dias[p.id] || {});
    this._escribir('activo', proyectos[0]?.id || null);
  }
  async borrarTodo() {
    for (const p of this._leer('proyectos', [])) this._escribir(`dias:${p.id}`, null);
    ['proyectos', 'activo', 'temporizador', 'proyecto', 'dias'].forEach((k) => this._escribir(k, null));
  }
}

// Convierte una copia (versión 1 o 2) al formato de la versión 2.
export function normalizarCopia(datos) {
  if (datos && datos.version === 2 && Array.isArray(datos.proyectos)) {
    return { version: 2, proyectos: datos.proyectos, dias: datos.dias || {} };
  }
  if (datos && datos.proyecto && typeof datos.dias === 'object') {
    const id = datos.proyecto.id || nuevoId();
    return { version: 2, proyectos: [{ ...datos.proyecto, id }], dias: { [id]: datos.dias } };
  }
  throw new Error('El archivo no es una copia válida de la bitácora.');
}

// ---------- Servidor (Hostinger: PHP + MySQL) ----------

export class ErrorSesion extends Error {}

export class AlmacenServidor {
  constructor(base = 'api/') {
    this.base = base;
    this.servidor = true;
    this._todos = null;
    this.alError = null; // la app puede mostrar un aviso
  }
  async _pedir(accion, { datos, query = '' } = {}) {
    const opciones = { credentials: 'same-origin', headers: { 'X-Bitacora': '1' } };
    if (datos !== undefined) {
      opciones.method = 'POST';
      opciones.headers['Content-Type'] = 'application/json';
      opciones.body = JSON.stringify(datos);
    }
    let r;
    try {
      r = await fetch(`${this.base}?accion=${accion}${query}`, opciones);
    } catch {
      const e = new Error('Sin conexión con el servidor. Lo último no se guardó; revisa tu internet.');
      this.alError?.(e.message);
      throw e;
    }
    const json = await r.json().catch(() => ({}));
    if (r.status === 401) throw new ErrorSesion(json.error || 'Debes iniciar sesión.');
    if (!r.ok) {
      const e = new Error(json.error || `Error del servidor (${r.status}).`);
      this.alError?.(e.message);
      throw e;
    }
    return json;
  }

  // Acceso
  estado() { return this._pedir('estado'); }
  crearClave(clave) { return this._pedir('crearClave', { datos: { clave } }); }
  entrar(clave) { return this._pedir('entrar', { datos: { clave } }); }
  salir() { return this._pedir('salir', { datos: {} }); }
  cambiarClave(actual, nueva) { return this._pedir('cambiarClave', { datos: { actual, nueva } }); }

  // Datos (misma interfaz que AlmacenLocal)
  async obtenerProyectos() { return this._pedir('proyectos'); }
  async guardarProyectos(lista) { await this._pedir('proyectos', { datos: { proyectos: lista } }); }
  async obtenerProyectoActivo() { return this._pedir('activo'); }
  async guardarProyectoActivo(id) { await this._pedir('activo', { datos: { id } }); }
  async obtenerDias(id) {
    this._todos ||= this._pedir('todosLosDias');
    return (await this._todos)[id] || {};
  }
  async guardarDia(id, fecha, dia) { await this._pedir('dias', { datos: { fecha, dia }, query: `&proyecto=${encodeURIComponent(id)}` }); }
  async borrarProyecto(id) { await this._pedir('borrarProyecto', { datos: { id } }); }
  async obtenerTemporizador() { return this._pedir('temporizador'); }
  async guardarTemporizador(estado) { await this._pedir('temporizador', { datos: { estado } }); }
  async exportar() {
    const [proyectos, dias] = await Promise.all([this._pedir('proyectos'), this._pedir('todosLosDias')]);
    return { version: 2, exportado: new Date().toISOString(), proyectos, dias };
  }
  async importar(datos) { await this._pedir('importar', { datos: normalizarCopia(datos) }); }
  async borrarTodo() { await this._pedir('borrarTodo', { datos: {} }); }

  // Recordatorios (solo en el servidor)
  avisosConfig() { return this._pedir('avisosConfig'); }
  guardarAvisosConfig(datos) { return this._pedir('avisosConfig', { datos }); }
  suscribir(suscripcion, equipo) { return this._pedir('suscribir', { datos: { suscripcion, equipo } }); }
  desuscribir(endpoint) { return this._pedir('desuscribir', { datos: { endpoint } }); }
  posponerInfo(pid, fecha) { return this._pedir('posponer', { query: `&pid=${encodeURIComponent(pid)}&fecha=${fecha}` }); }
  posponer(pid, fecha, hora) { return this._pedir('posponer', { datos: { pid, fecha, hora } }); }
  probarAviso(pid) { return this._pedir('probarAviso', { datos: { pid } }); }
  copiaConfig() { return this._pedir('copiaConfig'); }
  guardarCopiaConfig(datos) { return this._pedir('copiaConfig', { datos }); }
  enviarCopia() { return this._pedir('enviarCopia', { datos: {} }); }
}

// Punto único donde se elige el almacén:
// - modo prueba: siempre en este navegador (no toca los datos reales);
// - si junto a la app existe la API en PHP (Hostinger): en el servidor;
// - si no (GitHub Pages): en este navegador.
export async function crearAlmacen({ prueba = false } = {}) {
  if (!prueba) {
    try {
      const control = new AbortController();
      const t = setTimeout(() => control.abort(), 5000);
      const r = await fetch('api/?accion=estado', { credentials: 'same-origin', signal: control.signal });
      clearTimeout(t);
      const tipo = r.headers.get('content-type') || '';
      if (tipo.includes('application/json')) {
        const estado = await r.json();
        if (estado && estado.servidor) {
          const a = new AlmacenServidor();
          a.estadoInicial = estado;
          return a;
        }
        if (estado && estado.error) {
          const a = new AlmacenServidor();
          a.errorInicial = estado.error;
          return a;
        }
      }
    } catch { /* sin servidor: se usa el navegador */ }
  }
  return new AlmacenLocal(prueba ? 'b90901-prueba:' : 'b90901:');
}
