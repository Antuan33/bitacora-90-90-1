<?php
// Conexión a la base de datos y creación automática de las tablas.
// Las tablas guardan los datos en JSON para que la app pueda crecer sin
// tener que cambiar la estructura cada vez.

if (!function_exists('responder')) {
    // Usado cuando bd.php se carga desde el cron (sin la API)
    function responder($datos, int $codigo = 200): void {
        fwrite(STDERR, json_encode($datos, JSON_UNESCAPED_UNICODE) . PHP_EOL);
        exit(1);
    }
}

function config(): array {
    static $c = null;
    if ($c !== null) return $c;
    // Se busca la configuración fuera de la carpeta de la app, para que las
    // actualizaciones automáticas desde GitHub nunca la borren ni la reemplacen.
    $raiz = rtrim($_SERVER['DOCUMENT_ROOT'] ?? '', '/');
    $candidatos = [];
    if ($raiz !== '') {
        $candidatos[] = dirname($raiz) . '/bitacora-config.php'; // junto a public_html (lo más seguro)
        $candidatos[] = $raiz . '/bitacora-config.php';          // dentro de public_html
    }
    // Desde el cron (sin servidor web): la app está en public_html/bitacora/api
    $candidatos[] = dirname(__DIR__, 2) . '/bitacora-config.php';
    $candidatos[] = dirname(__DIR__, 3) . '/bitacora-config.php';
    $candidatos[] = __DIR__ . '/config.php';                     // pruebas
    $archivo = null;
    foreach ($candidatos as $ruta) {
        if (is_file($ruta)) { $archivo = $ruta; break; }
    }
    if ($archivo === null) {
        responder(['error' => 'Falta el archivo bitacora-config.php con los datos de la base de datos (ver INSTALAR-HOSTINGER.md).'], 500);
    }
    $c = require $archivo;
    return $c;
}

function bd(): PDO {
    static $pdo = null;
    if ($pdo !== null) return $pdo;
    $c = config();
    try {
        if (!empty($c['dsn'])) { // usado solo en pruebas (SQLite)
            $pdo = new PDO($c['dsn']);
        } else {
            $dsn = 'mysql:host=' . $c['db_host'] . ';dbname=' . $c['db_nombre'] . ';charset=utf8mb4';
            $pdo = new PDO($dsn, $c['db_usuario'], $c['db_clave']);
        }
    } catch (PDOException $e) {
        responder(['error' => 'No se pudo conectar a la base de datos. Revisa los datos de api/config.php.'], 500);
    }
    $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    $pdo->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
    crearTablas($pdo);
    return $pdo;
}

function crearTablas(PDO $pdo): void {
    $mysql = $pdo->getAttribute(PDO::ATTR_DRIVER_NAME) === 'mysql';
    $motor = $mysql ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci' : '';
    $texto = $mysql ? 'MEDIUMTEXT' : 'TEXT';
    $pdo->exec("CREATE TABLE IF NOT EXISTS ajustes (
        clave VARCHAR(64) NOT NULL PRIMARY KEY,
        valor $texto NOT NULL
    )$motor");
    $pdo->exec("CREATE TABLE IF NOT EXISTS proyectos (
        id VARCHAR(40) NOT NULL PRIMARY KEY,
        orden INT NOT NULL DEFAULT 0,
        datos $texto NOT NULL
    )$motor");
    $pdo->exec("CREATE TABLE IF NOT EXISTS dias (
        proyecto_id VARCHAR(40) NOT NULL,
        fecha CHAR(10) NOT NULL,
        segundos INT NOT NULL DEFAULT 0,
        datos $texto NOT NULL,
        PRIMARY KEY (proyecto_id, fecha)
    )$motor");
}

function leerAjuste(string $clave) {
    $st = bd()->prepare('SELECT valor FROM ajustes WHERE clave = ?');
    $st->execute([$clave]);
    $v = $st->fetchColumn();
    return $v === false ? null : json_decode($v, true);
}

function guardarAjuste(string $clave, $valor): void {
    if ($valor === null) {
        bd()->prepare('DELETE FROM ajustes WHERE clave = ?')->execute([$clave]);
        return;
    }
    bd()->prepare('REPLACE INTO ajustes (clave, valor) VALUES (?, ?)')
        ->execute([$clave, json_encode($valor, JSON_UNESCAPED_UNICODE)]);
}

function listaProyectos(): array {
    $filas = bd()->query('SELECT datos FROM proyectos ORDER BY orden, id')->fetchAll();
    return array_map(fn($f) => json_decode($f['datos'], true), $filas);
}
