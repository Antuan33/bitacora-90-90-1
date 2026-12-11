# Bitácora 90-90-1

Bitácora calendarizada para cumplir **un objetivo** en **90 días**, dedicando **90 minutos diarios**, con un temporizador Pomodoro integrado.

## Cómo funciona

- **Aperturar proyecto:** la primera vez se pide el nombre del proyecto, el tema, el ejecutor y la fecha de inicio. El proyecto dura 90 días corridos (lunes a domingo, feriados incluidos).
- **Calendario:** 90 tarjetas. Verde = el día llegó a 90 minutos de Pomodoro. Rojo = el día cerró a medianoche sin llegar. El día de hoy se ve en azul mientras está en curso y pasa a verde en cuanto llega a 90 minutos.
- **Bitácora del día:** al entrar a un día se abre la bitácora con los campos de la plantilla (Proyecto, Tema, Ejecutor, Fecha, Día N de 90, Lo que aprendí, Necesito mejorar, Acciones para mejorar, Notas). Se llena durante el día y se guarda sola; los días pasados quedan de solo lectura.
- **Pomodoro:** bloques de 30 min de trabajo, 5 min de descanso y 15 min de descanso largo cada 3 bloques. 3 bloques = 90 minutos. Puedes seguir con más bloques: los minutos extra suman al total de horas del proyecto. Si un bloque cruza la medianoche, cada minuto se cuenta en el día que corresponde.
- **Modo prueba:** agrega `?prueba=1` a la dirección para que 1 minuto dure 1 segundo. Usa datos separados de la bitácora real , trae botones para simular el paso de los días y permite llenar la bitácora de cualquier día.
- **Marcadores de pomodoros:** bajo el reloj se ve en qué pomodoro vas (1, 2 o 3) y los extra después del signo +.
- **Meta diaria por proyecto:** al crear (o en Ajustes) se elige 30, 60 o 90 minutos diarios (1, 2 o 3 pomodoros). Los proyectos antiguos quedan en 90.
- **Varios proyectos:** se pueden llevar varios proyectos a la vez, cada uno con su calendario de 90 días, su bitácora y su meta de 90 minutos. Se eligen por nombre en la cabecera; la pantalla *Proyectos* separa los activos de los terminados. El Pomodoro registra el tiempo en el proyecto elegido al iniciar el bloque. Un proyecto se puede marcar como terminado antes de tiempo (sus bitácoras quedan para consulta) o eliminarse con todas sus bitácoras.
- **Calendario general:** vista mensual que junta todos los proyectos; cada día muestra un punto por proyecto (verde cumplido, rojo no cumplido) con sus siglas. Tocar un punto abre la bitácora de ese proyecto y día.
- **Recordatorios** (versión con servidor): hora por día de la semana y fechas especiales por proyecto, por email y notificación push. Si la meta del día ya está cumplida no se envía nada; si va a medias, avisa cuántos minutos faltan. Cada aviso trae **Posponer** (solo ese día). Los envía `api/cron.php` cada 5 minutos.
- **Resumen semanal:** la pantalla *📊 Semana* muestra, de lunes a domingo, el tiempo total, los días cumplidos, la comparación con la semana anterior y, por proyecto, un gráfico de barras con los minutos de cada día contra la meta, la racha actual, la mejor racha y el avance de los 90 días. Se puede navegar a semanas anteriores.
- **Copia de seguridad:** en Ajustes se puede descargar e importar una copia en JSON. En la versión con servidor, además, el cron envía cada semana (por defecto el lunes a las 08:00; se cambia en Ajustes) un email con el resumen de los últimos 7 días y la copia adjunta, al mismo email de los recordatorios.

## Estructura

```
index.html
css/estilos.css
js/app.js             interfaz y lógica de la bitácora
js/pomodoro.js        temporizador (basado en marcas de reloj)
js/fechas.js          utilidades de fechas en hora local
js/almacenamiento.js  capa de datos (hoy: localStorage)
```

Es HTML, CSS y JavaScript puro, sin compilación: sirve igual en GitHub Pages que en cualquier hosting.

## Servidor (Hostinger: PHP + MySQL)

La misma app funciona de dos formas, sin configurar nada:

- **Sin servidor** (GitHub Pages): los datos se guardan en el navegador.
- **Con servidor** (Hostinger): si junto a la app existe la carpeta `api/` con PHP, los datos se guardan en MySQL y se entra con contraseña.

El modo prueba (`?prueba=1`) siempre usa el navegador, para no tocar los datos reales.

```
api/index.php            API (sesión con contraseña, proyectos, días, importar/exportar)
api/bd.php               conexión y creación automática de tablas
api/config.ejemplo.php   modelo del archivo de configuración
```

La configuración (`bitacora-config.php`) vive fuera de la carpeta de la app y nunca se sube a GitHub. Pasos de instalación: [INSTALAR-HOSTINGER.md](INSTALAR-HOSTINGER.md).
