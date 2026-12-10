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
    let proyectos, dias;
    if (datos && datos.version === 2 && Array.isArray(datos.proyectos)) {
      proyectos = datos.proyectos;
      dias = datos.dias || {};
    } else if (datos && datos.proyecto && typeof datos.dias === 'object') {
      const id = datos.proyecto.id || nuevoId();
      proyectos = [{ ...datos.proyecto, id }];
      dias = { [id]: datos.dias };
    } else {
      throw new Error('El archivo no es una copia válida de la bitácora.');
    }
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

// Punto único donde se elige el almacén. Para la fase de Hostinger bastará con
// devolver aquí un "AlmacenServidor" que implemente la misma interfaz.
export function crearAlmacen({ prueba = false } = {}) {
  return new AlmacenLocal(prueba ? 'b90901-prueba:' : 'b90901:');
}
