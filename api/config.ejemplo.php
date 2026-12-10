<?php
// ============================================================
//  CONFIGURACIÓN DE LA BITÁCORA 90-90-1 (Hostinger)
//
//  1. Crea en la carpeta public_html un archivo llamado  bitacora-config.php
//     y pega todo este contenido.
//  2. Escribe abajo los datos de la base de datos MySQL que creaste en hPanel
//     (hPanel > Bases de datos > Administración).
//  3. Guarda. No compartas este archivo con nadie.
// ============================================================

return [
    'db_host'     => 'localhost',
    'db_nombre'   => 'u000000000_bitacora',   // Nombre de la base de datos
    'db_usuario'  => 'u000000000_luis',       // Usuario de la base de datos
    'db_clave'    => 'ESCRIBE_AQUI_LA_CLAVE', // Contraseña de ese usuario

    // Minutos de inactividad antes de pedir la contraseña otra vez (43200 = 30 días).
    'sesion_minutos' => 43200,
];
