# Instalar la Bitácora 90-90-1 en Hostinger

Dirección final: **https://proyect.space/bitacora/**

La app se instala desde GitHub con la integración Git de Hostinger. Así, cada vez que se publique un cambio en GitHub, Hostinger lo actualiza solo.

## 1. Crear la base de datos (hPanel)

1. hPanel → **Sitios web** → proyect.space → **Administrar**.
2. Menú **Bases de datos** → **Administración** (Bases de datos MySQL).
3. Crea una base de datos nueva:
   - Nombre: `bitacora` (Hostinger le agrega un prefijo, por ejemplo `u123456789_bitacora`).
   - Usuario: `luis` (quedará como `u123456789_luis`).
   - Contraseña: elige una segura y **anótala** (solo la necesitas en el paso 2).
4. Anota el nombre completo de la base de datos y del usuario, con el prefijo.

Las tablas se crean solas la primera vez que se abre la app.

## 2. Crear el archivo de configuración

1. hPanel → **Archivos** → **Administrador de archivos** → entra a `public_html`.
2. Crea un archivo nuevo llamado `bitacora-config.php` y pega esto, cambiando los 3 datos:

```php
<?php
return [
    'db_host'     => 'localhost',
    'db_nombre'   => 'u123456789_bitacora',   // nombre de la base de datos
    'db_usuario'  => 'u123456789_luis',       // usuario de la base de datos
    'db_clave'    => 'ESCRIBE_AQUI_LA_CLAVE', // contraseña de ese usuario
    'sesion_minutos' => 43200,                // 30 días sin volver a pedir la contraseña
];
```

3. Guarda. Este archivo queda fuera de la carpeta de la app, así que las actualizaciones nunca lo tocan.

## 3. Conectar GitHub (hPanel)

1. hPanel → proyect.space → **Avanzado** → **Git**.
2. **Conectar con GitHub** y autoriza la extensión de Hostinger para el repositorio `bitacora-90-90-1`.
3. Elige el repositorio, rama `main`, y en **Directorio raíz** escribe `public_html/bitacora`.
4. **Deploy** (Implementar).

## 4. Primer ingreso

1. Abre https://proyect.space/bitacora/
2. La primera vez te pedirá **crear tu contraseña** (mínimo 8 caracteres). Es la que usarás para entrar desde cualquier dispositivo.
3. Para traer lo que hiciste en GitHub Pages: en https://antuan33.github.io/bitacora-90-90-1/ ve a **Ajustes → Descargar copia**. Luego, en proyect.space/bitacora, **Ajustes → Importar copia** (o "Importarla" en la pantalla inicial).

## 5. Recordatorios (email y notificaciones)

### 5.1 Revisión automática (cron) — obligatorio para los avisos

1. hPanel → proyect.space → **Avanzado → Cron Jobs**.
2. Tipo: **PHP**.
3. En "Comando a ejecutar" ya aparece `/usr/bin/php /home/u235466850/`. Completa con:
   `domains/proyect.space/public_html/bitacora/api/cron.php`
4. Frecuencia: **cada 5 minutos** (minuto `*/5`, el resto `*`).
5. **Guardar**. Con **Ejecutar ahora** / **Ver salida** puedes comprobar que corre sin errores.

### 5.2 Correo que envía los avisos — recomendado

1. hPanel → **Correos** → crea el buzón `bitacora@proyect.space` con una contraseña.
2. En `public_html/bitacora-config.php` agrega (antes de `];`):

```php
    'smtp_host'    => 'smtp.hostinger.com',
    'smtp_puerto'  => 465,
    'smtp_usuario' => 'bitacora@proyect.space',
    'smtp_clave'   => 'CONTRASEÑA_DEL_BUZÓN',
```

Sin esto se intenta enviar con la función `mail()` de PHP, que suele terminar en spam.

### 5.3 En la app

- **🔔 Recordatorios**: hora para cada día de la semana, fechas especiales, tu email y el botón **Activar notificaciones en este dispositivo** (hazlo en cada teléfono o computador).
- En iPhone, primero **Compartir → Agregar a pantalla de inicio** y abre la bitácora desde ese ícono.
- **Enviar un aviso de prueba ahora** para comprobar que llegan.

## Cambiar de dominio u hosting más adelante

Tus datos no dependen del dominio:

- **Opción simple:** en la app vieja, **Ajustes → Descargar copia**. Instala la app en el nuevo sitio (pasos 1 a 4) e **Importar copia**.
- **Opción completa:** exporta la base de datos con phpMyAdmin e impórtala en el nuevo hosting; copia también `bitacora-config.php` con los datos nuevos.

## Si algo falla

- Mensaje "Falta el archivo bitacora-config.php": revisa el nombre y que esté en `public_html`.
- Mensaje "No se pudo conectar a la base de datos": revisa nombre, usuario y contraseña (con el prefijo `u123…_`).
- ¿Olvidaste la contraseña de la bitácora? En phpMyAdmin, tabla `ajustes`, borra la fila `clave_hash` y vuelve a abrir la app: te pedirá crear una nueva. Tus proyectos no se pierden.
