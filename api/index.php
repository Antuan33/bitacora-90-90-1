<?php
// API de la Bitácora 90-90-1.
// Todas las peticiones llegan a api/?accion=NOMBRE (GET para leer, POST con JSON para escribir).

declare(strict_types=1);

function responder($datos, int $codigo = 200): void {
    http_response_code($codigo);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($datos, JSON_UNESCAPED_UNICODE);
    exit;
}

require __DIR__ . '/bd.php';
require __DIR__ . '/avisos.php';

// ---------- Sesión ----------
$minutos = (int)(config()['sesion_minutos'] ?? 43200);
session_name('bitacora9091');
session_set_cookie_params([
    'lifetime' => $minutos * 60,
    'path' => dirname($_SERVER['SCRIPT_NAME']),
    'secure' => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off',
    'httponly' => true,
    'samesite' => 'Strict',
]);
ini_set('session.gc_maxlifetime', (string)($minutos * 60));
session_start();

$accion = $_GET['accion'] ?? '';
$metodo = $_SERVER['REQUEST_METHOD'];
$cuerpo = [];
if ($metodo === 'POST') {
    // Protección básica contra peticiones desde otros sitios
    if (($_SERVER['HTTP_X_BITACORA'] ?? '') !== '1') responder(['error' => 'Petición no permitida.'], 403);
    $cuerpo = json_decode(file_get_contents('php://input') ?: '{}', true);
    if (!is_array($cuerpo)) responder(['error' => 'JSON no válido.'], 400);
}

function hayClave(): bool { return leerAjuste('clave_hash') !== null; }
function conectado(): bool { return !empty($_SESSION['ok']); }
function exigirSesion(): void { if (!conectado()) responder(['error' => 'Debes iniciar sesión.'], 401); }
function exigirPost(): void { if ($_SERVER['REQUEST_METHOD'] !== 'POST') responder(['error' => 'Usa POST.'], 405); }

function validarClaveNueva(string $c): void {
    if (mb_strlen($c) < 8) responder(['error' => 'La contraseña debe tener al menos 8 caracteres.'], 400);
}

function guardarListaProyectos(array $lista): void {
    $pdo = bd();
    $pdo->beginTransaction();
    $ids = [];
    $st = $pdo->prepare('REPLACE INTO proyectos (id, orden, datos) VALUES (?, ?, ?)');
    foreach (array_values($lista) as $i => $p) {
        if (!is_array($p) || empty($p['id']) || !is_string($p['id'])) continue;
        $ids[] = $p['id'];
        $st->execute([$p['id'], $i, json_encode($p, JSON_UNESCAPED_UNICODE)]);
    }
    if ($ids) {
        $marcas = implode(',', array_fill(0, count($ids), '?'));
        $pdo->prepare("DELETE FROM proyectos WHERE id NOT IN ($marcas)")->execute($ids);
    } else {
        $pdo->exec('DELETE FROM proyectos');
    }
    $pdo->commit();
}

function diasDe(string $id): array {
    $st = bd()->prepare('SELECT fecha, datos FROM dias WHERE proyecto_id = ?');
    $st->execute([$id]);
    $r = [];
    foreach ($st->fetchAll() as $f) $r[$f['fecha']] = json_decode($f['datos'], true);
    return $r;
}

function guardarDia(string $id, string $fecha, array $dia): void {
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $fecha)) responder(['error' => 'Fecha no válida.'], 400);
    $st = bd()->prepare('SELECT COUNT(*) FROM proyectos WHERE id = ?');
    $st->execute([$id]);
    if (!(int)$st->fetchColumn()) responder(['error' => 'Ese proyecto ya no existe. Recarga la página.'], 409);
    bd()->prepare('REPLACE INTO dias (proyecto_id, fecha, segundos, datos) VALUES (?, ?, ?, ?)')
        ->execute([$id, $fecha, (int)round((float)($dia['segundos'] ?? 0)), json_encode($dia, JSON_UNESCAPED_UNICODE)]);
}

function borrarTodo(): void {
    $pdo = bd();
    $pdo->exec('DELETE FROM dias');
    $pdo->exec('DELETE FROM proyectos');
    $pdo->prepare("DELETE FROM ajustes WHERE clave <> 'clave_hash'")->execute();
}

switch ($accion) {
    // ----- Acceso -----
    case 'estado':
        responder(['servidor' => true, 'tieneClave' => hayClave(), 'conectado' => conectado()]);

    case 'crearClave': // solo la primera vez
        exigirPost();
        if (hayClave()) responder(['error' => 'La contraseña ya fue creada.'], 409);
        $c = (string)($cuerpo['clave'] ?? '');
        validarClaveNueva($c);
        guardarAjuste('clave_hash', password_hash($c, PASSWORD_DEFAULT));
        session_regenerate_id(true);
        $_SESSION['ok'] = true;
        responder(['ok' => true]);

    case 'entrar':
        exigirPost();
        $hash = leerAjuste('clave_hash');
        $c = (string)($cuerpo['clave'] ?? '');
        if (!$hash || !password_verify($c, $hash)) {
            sleep(2); // frena intentos repetidos
            responder(['error' => 'Contraseña incorrecta.'], 401);
        }
        session_regenerate_id(true);
        $_SESSION['ok'] = true;
        responder(['ok' => true]);

    case 'salir':
        exigirPost();
        $_SESSION = [];
        session_destroy();
        responder(['ok' => true]);

    case 'cambiarClave':
        exigirPost(); exigirSesion();
        if (!password_verify((string)($cuerpo['actual'] ?? ''), leerAjuste('clave_hash'))) {
            sleep(2);
            responder(['error' => 'La contraseña actual no es correcta.'], 400);
        }
        $n = (string)($cuerpo['nueva'] ?? '');
        validarClaveNueva($n);
        guardarAjuste('clave_hash', password_hash($n, PASSWORD_DEFAULT));
        responder(['ok' => true]);

    // ----- Datos -----
    case 'proyectos':
        exigirSesion();
        if ($metodo === 'POST') { guardarListaProyectos($cuerpo['proyectos'] ?? []); responder(['ok' => true]); }
        responder(listaProyectos());

    case 'activo':
        exigirSesion();
        if ($metodo === 'POST') { guardarAjuste('activo', $cuerpo['id'] ?? null); responder(['ok' => true]); }
        responder(leerAjuste('activo'));

    case 'temporizador':
        exigirSesion();
        if ($metodo === 'POST') { guardarAjuste('temporizador', $cuerpo['estado'] ?? null); responder(['ok' => true]); }
        responder(leerAjuste('temporizador'));

    case 'dias':
        exigirSesion();
        $id = (string)($_GET['proyecto'] ?? '');
        if ($metodo === 'POST') {
            guardarDia($id, (string)($cuerpo['fecha'] ?? ''), (array)($cuerpo['dia'] ?? []));
            responder(['ok' => true]);
        }
        responder((object)diasDe($id));

    case 'todosLosDias':
        exigirSesion();
        $r = [];
        foreach (bd()->query('SELECT proyecto_id, fecha, datos FROM dias')->fetchAll() as $f) {
            $r[$f['proyecto_id']][$f['fecha']] = json_decode($f['datos'], true);
        }
        responder((object)$r);

    case 'borrarProyecto':
        exigirPost(); exigirSesion();
        $id = (string)($cuerpo['id'] ?? '');
        $pdo = bd();
        $pdo->prepare('DELETE FROM dias WHERE proyecto_id = ?')->execute([$id]);
        $pdo->prepare('DELETE FROM proyectos WHERE id = ?')->execute([$id]);
        if (leerAjuste('activo') === $id) guardarAjuste('activo', null);
        responder(['ok' => true]);

    case 'importar':
        exigirPost(); exigirSesion();
        $proyectos = $cuerpo['proyectos'] ?? null;
        $dias = $cuerpo['dias'] ?? [];
        if (!is_array($proyectos)) responder(['error' => 'Copia no válida.'], 400);
        borrarTodo();
        guardarListaProyectos($proyectos);
        foreach ($proyectos as $p) {
            foreach ((array)($dias[$p['id']] ?? []) as $fecha => $dia) guardarDia($p['id'], (string)$fecha, (array)$dia);
        }
        guardarAjuste('activo', $proyectos[0]['id'] ?? null);
        responder(['ok' => true]);

    // ----- Recordatorios -----
    case 'avisosConfig':
        exigirSesion();
        if ($metodo === 'POST') {
            $actual = leerAjuste('avisos') ?: [];
            foreach (['email', 'usarEmail', 'usarPush'] as $k) {
                if (array_key_exists($k, $cuerpo)) $actual[$k] = $cuerpo[$k];
            }
            if (isset($actual['email']) && $actual['email'] !== '' && !filter_var($actual['email'], FILTER_VALIDATE_EMAIL)) {
                responder(['error' => 'El email no es válido.'], 400);
            }
            guardarAjuste('avisos', $actual);
            if (!empty($cuerpo['zona'])) { try { new DateTimeZone($cuerpo['zona']); guardarAjuste('zona', $cuerpo['zona']); } catch (Exception $e) {} }
            if (!empty($cuerpo['urlApp']) && preg_match('#^https?://#', $cuerpo['urlApp'])) guardarAjuste('url_app', $cuerpo['urlApp']);
            responder(['ok' => true]);
        }
        $a = leerAjuste('avisos') ?: [];
        responder([
            'email' => $a['email'] ?? '',
            'usarEmail' => $a['usarEmail'] ?? true,
            'usarPush' => $a['usarPush'] ?? true,
            'zona' => zonaHoraria()->getName(),
            'vapidPublica' => clavesVapid()['publica'],
            'dispositivos' => count(leerAjuste('suscripciones') ?: []),
            'cronVisto' => leerAjuste('cron_visto'),
            'ultimoEmail' => leerAjuste('ultimoEmail'),
            'ultimoAviso' => leerAjuste('ultimoAviso')['creado'] ?? null,
            'smtp' => !empty(config()['smtp_host']) && !empty(config()['smtp_clave']),
        ]);

    case 'suscribir':
        exigirPost(); exigirSesion();
        $sus = $cuerpo['suscripcion'] ?? null;
        if (!is_array($sus) || empty($sus['endpoint']) || !preg_match('#^https://#', $sus['endpoint'])) responder(['error' => 'Suscripción no válida.'], 400);
        $subs = array_values(array_filter(leerAjuste('suscripciones') ?: [], fn($x) => $x['endpoint'] !== $sus['endpoint']));
        $subs[] = ['endpoint' => $sus['endpoint'], 'creado' => date('c'), 'equipo' => substr((string)($cuerpo['equipo'] ?? ''), 0, 120)];
        guardarAjuste('suscripciones', $subs);
        responder(['ok' => true, 'dispositivos' => count($subs)]);

    case 'desuscribir':
        exigirPost(); exigirSesion();
        $ep = (string)($cuerpo['endpoint'] ?? '');
        $subs = array_values(array_filter(leerAjuste('suscripciones') ?: [], fn($x) => $x['endpoint'] !== $ep));
        guardarAjuste('suscripciones', $subs);
        responder(['ok' => true, 'dispositivos' => count($subs)]);

    case 'avisoPendiente': // lo pide el teléfono al recibir una notificación
        exigirSesion();
        responder(leerAjuste('ultimoAviso') ?: ['titulo' => 'Bitácora 90-90-1', 'cuerpo' => 'Tienes un recordatorio.']);

    case 'posponer':
        exigirSesion();
        $pid = (string)($cuerpo['pid'] ?? $_GET['pid'] ?? '');
        $fecha = (string)($cuerpo['fecha'] ?? $_GET['fecha'] ?? '');
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $fecha)) responder(['error' => 'Fecha no válida.'], 400);
        $pos = leerAjuste('pospuestos') ?: [];
        $clave = "$pid|$fecha";
        if ($metodo === 'POST') {
            $hora = (string)($cuerpo['hora'] ?? '');
            if (isset($cuerpo['minutos'])) { // desde la notificación: "en X minutos"
                $hora = (new DateTime('now', zonaHoraria()))->modify('+' . (int)$cuerpo['minutos'] . ' minutes')->format('H:i');
            }
            if ($hora === '') unset($pos[$clave]);
            elseif ($hora === '-' || preg_match('/^\d{2}:\d{2}$/', $hora)) $pos[$clave] = $hora;
            else responder(['error' => 'Hora no válida.'], 400);
            guardarAjuste('pospuestos', $pos);
            responder(['ok' => true, 'hora' => $pos[$clave] ?? '']);
        }
        responder(['hora' => $pos[$clave] ?? '']);

    case 'probarAviso':
        exigirPost(); exigirSesion();
        $res = enviarAviso([
            'titulo' => 'Prueba de recordatorio',
            'cuerpo' => 'Si ves esto, los recordatorios de tu bitácora funcionan. 🎉',
            'pid' => (string)($cuerpo['pid'] ?? ''),
            'fecha' => (new DateTime('now', zonaHoraria()))->format('Y-m-d'),
            'hora' => (new DateTime('now', zonaHoraria()))->format('H:i'),
        ]);
        responder(['ok' => true, 'resultado' => $res]);

    // ----- Copia semanal por email -----
    case 'copiaConfig':
        exigirSesion();
        if ($metodo === 'POST') {
            $hora = (string)($cuerpo['hora'] ?? '08:00');
            if (!preg_match('/^\d{2}:\d{2}$/', $hora)) responder(['error' => 'Hora no válida.'], 400);
            $dia = (int)($cuerpo['dia'] ?? 1);
            if ($dia < 0 || $dia > 6) responder(['error' => 'Día no válido.'], 400);
            $antes = configCopia();
            guardarAjuste('copia', ['activa' => (bool)($cuerpo['activa'] ?? true), 'dia' => $dia, 'hora' => $hora]);
            // Si cambió el horario, vale enviar esta semana en el nuevo horario
            if ($antes['dia'] !== $dia || $antes['hora'] !== $hora) guardarAjuste('copiaSemana', null);
            responder(['ok' => true]);
        }
        responder(configCopia() + [
            'email' => (leerAjuste('avisos')['email'] ?? '') !== '',
            'ultima' => leerAjuste('copiaUltima'),
            'cronVisto' => leerAjuste('cron_visto'),
        ]);

    case 'enviarCopia':
        exigirPost(); exigirSesion();
        $r = enviarCopiaSemanal((new DateTime('now', zonaHoraria()))->format('Y-m-d'));
        responder($r, $r['ok'] ? 200 : 502);

    case 'borrarTodo':
        exigirPost(); exigirSesion();
        borrarTodo();
        responder(['ok' => true]);

    default:
        responder(['error' => 'Acción desconocida.'], 404);
}
