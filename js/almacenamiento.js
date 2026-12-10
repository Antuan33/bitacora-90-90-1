// Capa de datos de la bitácora.
//
// Toda la app habla SOLO con un "almacén" que cumple esta interfaz (todos los
// métodos son asíncronos para que más adelante se puedan cambiar por llamadas
// a un servidor, por ejemplo PHP + MySQL en Hostinger, sin tocar el resto):
//
//   obtenerProyecto()            -> objeto proyecto o null
//   guardarProyecto(proyecto)
//   obtenerDias()                -> { 'AAAA-MM-DD': dia, ... }
//   guardarDia(fecha, dia)
//   obtenerTemporizador()        -> estado del Pomodoro o null
//   guardarTemporizador(estado)
//   exportar()                   -> { version, proyecto, dias }
//   importar(datos)
//   borrarTodo()
//
// Estructura de un día:
//   { segundos, bloquesCompletos, segmentos: [{inicio, fin, segundos}],
//     entrada: { tema, aprendi, mejorar, acciones, notas } }

export class AlmacenLocal {
  constructor(prefijo) {
    this.p = prefijo;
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

  async obtenerProyecto() { return this._leer('proyecto'); }
  async guardarProyecto(proyecto) { this._escribir('proyecto', proyecto); }

  async obtenerDias() { return this._leer('dias', {}); }
  async guardarDia(fecha, dia) {
    const dias = this._leer('dias', {});
    dias[fecha] = dia;
    this._escribir('dias', dias);
  }

  async obtenerTemporizador() { return this._leer('temporizador'); }
  async guardarTemporizador(estado) { this._escribir('temporizador', estado); }

  async exportar() {
    return {
      version: 1,
      exportado: new Date().toISOString(),
      proyecto: this._leer('proyecto'),
      dias: this._leer('dias', {}),
    };
  }
  async importar(datos) {
    if (!datos || !datos.proyecto || typeof datos.dias !== 'object') {
      throw new Error('El archivo no es una copia válida de la bitácora.');
    }
    this._escribir('proyecto', datos.proyecto);
    this._escribir('dias', datos.dias);
    this._escribir('temporizador', null);
  }
  async borrarTodo() {
    ['proyecto', 'dias', 'temporizador'].forEach((k) => this._escribir(k, null));
  }
}

// Punto único donde se elige el almacén. Para la fase de Hostinger bastará con
// devolver aquí un "AlmacenServidor" que implemente la misma interfaz.
export function crearAlmacen({ prueba = false } = {}) {
  return new AlmacenLocal(prueba ? 'b90901-prueba:' : 'b90901:');
}
