import { reloj } from './fechas.js';

// Temporizador Pomodoro: bloques de 30 min de trabajo, 5 min de descanso y
// un descanso largo de 15 min cada 3 bloques. El tiempo se calcula con marcas
// de reloj (no con contadores), así sigue siendo exacto aunque la pestaña
// quede en segundo plano o se recargue la página.

export const CONFIG_POMODORO = {
  trabajoMin: 30,
  descansoMin: 5,
  descansoLargoMin: 15,
  bloquesPorCiclo: 3,
};

export const NOMBRES_FASE = {
  inactivo: 'Listo para trabajar',
  trabajo: 'Bloque de trabajo',
  descanso: 'Descanso corto',
  descanso_largo: 'Descanso largo',
};

export class Pomodoro {
  // escala: 1 en uso normal; 60 en modo prueba (1 minuto dura 1 segundo).
  // alAcreditar(inicioMs, finMs): se llama con cada tramo de trabajo real.
  // alEvento(tipo, datos): 'trabajoCompleto' | 'descansoCompleto' | 'cambio'.
  constructor({ estado, escala = 1, alAcreditar, alEvento }) {
    this.escala = escala;
    this.alAcreditar = alAcreditar;
    this.alEvento = alEvento;
    this.e = Object.assign(
      { fase: 'inactivo', duracion: 0, acumulado: 0, inicioSegmento: null, bloquesCiclo: 0, aviso: '' },
      estado || {}
    );
  }

  get estado() { return { ...this.e }; }
  get corriendo() { return this.e.inicioSegmento !== null; }
  get enTrabajo() { return this.e.fase === 'trabajo'; }
  get enDescanso() { return this.e.fase === 'descanso' || this.e.fase === 'descanso_largo'; }

  _seg(minutos) { return (minutos * 60) / this.escala; }

  transcurrido(ahora = reloj.ahora()) {
    return this.e.acumulado + (this.corriendo ? (ahora - this.e.inicioSegmento) / 1000 : 0);
  }
  restante(ahora = reloj.ahora()) {
    if (this.e.fase === 'inactivo') return this._seg(CONFIG_POMODORO.trabajoMin);
    return Math.max(0, this.e.duracion - this.transcurrido(ahora));
  }
  progreso(ahora = reloj.ahora()) {
    if (this.e.fase === 'inactivo' || !this.e.duracion) return 0;
    return Math.min(1, this.transcurrido(ahora) / this.e.duracion);
  }

  // Tramo de trabajo en curso que aún no se ha guardado (para mostrarlo en vivo).
  tramoEnVivo(ahora = reloj.ahora()) {
    if (!this.enTrabajo || !this.corriendo) return null;
    return { inicio: this.e.inicioSegmento, fin: Math.min(ahora, this._finFase()) };
  }

  _finFase() {
    return this.e.inicioSegmento + (this.e.duracion - this.e.acumulado) * 1000;
  }

  _cambio() { this.alEvento?.('cambio', this.estado); }

  _acreditarTramo(hasta) {
    if (this.enTrabajo && this.corriendo && hasta > this.e.inicioSegmento) {
      this.alAcreditar?.(this.e.inicioSegmento, hasta);
    }
  }

  _empezarFase(fase, minutos, desde) {
    this.e.fase = fase;
    this.e.duracion = this._seg(minutos);
    this.e.acumulado = 0;
    this.e.inicioSegmento = desde;
  }

  // fechaHoy: clave del día; el conteo para el descanso largo se reinicia cada día.
  iniciarTrabajo(ahora = reloj.ahora(), fechaHoy = null) {
    if (this.enTrabajo) return;
    if (fechaHoy && this.e.fechaCiclo !== fechaHoy) {
      this.e.bloquesCiclo = 0;
      this.e.fechaCiclo = fechaHoy;
    }
    this.e.aviso = '';
    this._empezarFase('trabajo', CONFIG_POMODORO.trabajoMin, ahora);
    this._cambio();
  }

  pausar(ahora = reloj.ahora()) {
    if (!this.corriendo) return;
    this._acreditarTramo(ahora);
    this.e.acumulado += (ahora - this.e.inicioSegmento) / 1000;
    this.e.inicioSegmento = null;
    this._cambio();
  }

  reanudar(ahora = reloj.ahora()) {
    if (this.corriendo || this.e.fase === 'inactivo') return;
    this.e.inicioSegmento = ahora;
    this._cambio();
  }

  // Termina el bloque antes de tiempo: los minutos trabajados sí cuentan.
  detener(ahora = reloj.ahora()) {
    if (this.e.fase === 'inactivo') return;
    if (this.enTrabajo) this._acreditarTramo(ahora);
    this.e.fase = 'inactivo';
    this.e.duracion = 0;
    this.e.acumulado = 0;
    this.e.inicioSegmento = null;
    this.e.aviso = '';
    this._cambio();
  }

  saltarDescanso(ahora = reloj.ahora()) {
    if (!this.enDescanso) return;
    if (this.e.fase === 'descanso_largo') this.e.bloquesCiclo = 0;
    this.detener(ahora);
  }

  // Revisa si la fase actual terminó (también si terminó con la página cerrada).
  actualizar(ahora = reloj.ahora()) {
    let huboCambio = false;
    while (this.corriendo && this._finFase() <= ahora) {
      const fin = this._finFase();
      huboCambio = true;
      if (this.enTrabajo) {
        this._acreditarTramo(fin);
        this.e.bloquesCiclo += 1;
        const largo = this.e.bloquesCiclo % CONFIG_POMODORO.bloquesPorCiclo === 0;
        this.alEvento?.('trabajoCompleto', { fin, largo });
        if (largo) this._empezarFase('descanso_largo', CONFIG_POMODORO.descansoLargoMin, fin);
        else this._empezarFase('descanso', CONFIG_POMODORO.descansoMin, fin);
      } else {
        if (this.e.fase === 'descanso_largo') this.e.bloquesCiclo = 0;
        this.e.fase = 'inactivo';
        this.e.duracion = 0;
        this.e.acumulado = 0;
        this.e.inicioSegmento = null;
        this.e.aviso = 'Descanso terminado. ¿Listo para el siguiente bloque?';
        this.alEvento?.('descansoCompleto', { fin });
      }
    }
    if (huboCambio) this._cambio();
    return huboCambio;
  }
}
