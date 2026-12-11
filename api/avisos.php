<?php
// Recordatorios de la bitácora: cálculo de avisos pendientes, envío por
// email (SMTP o mail()) y notificaciones push (Web Push con VAPID, sin datos
// cifrados: el teléfono pregunta el texto del aviso a la API al recibirlo).
//
// Horario de cada proyecto (se guarda dentro del proyecto):
//   recordatorios: {
//     semana: { "0": "07:00", "1": "18:00", ... }   // 0 = domingo ... 6 = sábado; "" = sin aviso
//     especiales: { "2026-12-13": "07:00", "2026-12-25": "" }  // "" = sin aviso ese día
//   }
// Posponer solo un día: ajuste 'pospuestos' { "idProyecto|AAAA-MM-DD": "17:00" | "-" }

const AVISO_VENTANA_MIN = 180; // si el cron se atrasa, no se avisa más de 3 h tarde

function zonaHoraria(): DateTimeZone {
    $z = leerAjuste('zona') ?: (config()['zona_horaria'] ?? 'America/Los_Angeles');
    try { return new DateTimeZone($z); } catch (Exception $e) { return new DateTimeZone('America/Los_Angeles'); }
}

function metaSegundos(array $p): int {
    $m = (int)($p['metaMin'] ?? 90);
    return (in_array($m, [30, 60, 90], true) ? $m : 90) * 60;
}

function enRango(array $p, string $fecha): bool {
    if (empty($p['inicio'])) return false;
    $fin = (new DateTime($p['inicio']))->modify('+89 days')->format('Y-m-d');
    if (!empty($p['cerrado']) && $fecha > $p['cerrado']) return false;
    return $fecha >= $p['inicio'] && $fecha <= $fin;
}

// Hora del recordatorio de un proyecto para una fecha ('' si no hay).
function horaAviso(array $p, string $fecha, array $pospuestos): string {
    $clave = $p['id'] . '|' . $fecha;
    if (isset($pospuestos[$clave])) return $pospuestos[$clave] === '-' ? '' : (string)$pospuestos[$clave];
    $rec = $p['recordatorios'] ?? [];
    if (isset($rec['especiales'][$fecha])) return (string)$rec['especiales'][$fecha];
    $dow = (int)(new DateTime($fecha))->format('w');
    return (string)($rec['semana'][(string)$dow] ?? '');
}

function segundosDelDia(string $pid, string $fecha): float {
    $st = bd()->prepare('SELECT datos FROM dias WHERE proyecto_id = ? AND fecha = ?');
    $st->execute([$pid, $fecha]);
    $d = $st->fetchColumn();
    return $d ? (float)(json_decode($d, true)['segundos'] ?? 0) : 0.0;
}

// Revisa todos los proyectos y envía los avisos que tocan ahora.
// Devuelve una lista de lo que hizo (para el registro del cron).
function revisarAvisos(?DateTime $ahora = null, bool $soloSimular = false): array {
    $tz = zonaHoraria();
    $ahora = $ahora ?: new DateTime('now', $tz);
    $hoy = $ahora->format('Y-m-d');
    $minutoAhora = (int)$ahora->format('H') * 60 + (int)$ahora->format('i');
    $pospuestos = leerAjuste('pospuestos') ?: [];
    $enviados = leerAjuste('enviados') ?: [];
    $temporizador = leerAjuste('temporizador') ?: [];
    $registro = [];

    foreach (listaProyectos() as $p) {
        if (!enRango($p, $hoy)) continue;
        $hora = horaAviso($p, $hoy, $pospuestos);
        if (!preg_match('/^(\d{2}):(\d{2})$/', $hora, $m)) continue;
        $minutoAviso = (int)$m[1] * 60 + (int)$m[2];
        if ($minutoAhora < $minutoAviso || $minutoAhora - $minutoAviso > AVISO_VENTANA_MIN) continue;
        $clave = $p['id'] . '|' . $hoy . '|' . $hora;
        if (!empty($enviados[$clave])) continue;

        $seg = segundosDelDia($p['id'], $hoy);
        $meta = metaSegundos($p);
        if ($seg >= $meta) { // meta cumplida: no se avisa
            $enviados[$clave] = 'cumplido';
            $registro[] = "{$p['nombre']}: meta cumplida, sin aviso";
            continue;
        }
        if (($temporizador['fase'] ?? '') === 'trabajo' && ($temporizador['proyectoId'] ?? '') === $p['id']
            && !empty($temporizador['inicioSegmento'])) {
            $registro[] = "{$p['nombre']}: pomodoro en curso, se espera";
            continue; // está trabajando ahora mismo
        }
        $faltan = (int)ceil(($meta - $seg) / 60);
        $hecho = (int)floor($seg / 60);
        $aviso = [
            'titulo' => $hecho > 0 ? "Te faltan {$faltan} min de {$p['nombre']}" : "Hora de tu bitácora: {$p['nombre']}",
            'cuerpo' => $hecho > 0
                ? "Llevas {$hecho} de " . ($meta / 60) . " min hoy. ¡Termina tu meta antes de medianoche!"
                : 'Hoy aún no empiezas. Tu meta es de ' . ($meta / 60) . ' min (' . ($meta / 1800) . ' ' . ($meta === 1800 ? 'pomodoro' : 'pomodoros') . ').',
            'pid' => $p['id'],
            'fecha' => $hoy,
            'hora' => $hora,
        ];
        if (!$soloSimular) {
            $res = enviarAviso($aviso);
            $registro[] = "{$p['nombre']}: aviso enviado ({$res})";
        } else {
            $registro[] = "{$p['nombre']}: tocaría avisar";
        }
        $enviados[$clave] = $ahora->format('c');
    }

    if (!$soloSimular) {
        // Se guardan solo los últimos 7 días de envíos
        $limite = (clone $ahora)->modify('-7 days')->format('Y-m-d');
        $enviados = array_filter($enviados, fn($v, $k) => explode('|', $k)[1] >= $limite, ARRAY_FILTER_USE_BOTH);
        guardarAjuste('enviados', $enviados);
        $pospuestos = array_filter($pospuestos, fn($v, $k) => explode('|', $k)[1] >= $limite, ARRAY_FILTER_USE_BOTH);
        guardarAjuste('pospuestos', $pospuestos);
    }
    return $registro;
}

function urlApp(): string {
    return rtrim((string)(leerAjuste('url_app') ?: ''), '/') . '/';
}

function enviarAviso(array $aviso): string {
    $base = urlApp();
    $aviso['url'] = $base . '#/abrir/' . rawurlencode($aviso['pid']) . '/' . $aviso['fecha'];
    $aviso['urlPosponer'] = $base . '#/posponer/' . rawurlencode($aviso['pid']) . '/' . $aviso['fecha'];
    guardarAjuste('ultimoAviso', $aviso + ['creado' => date('c')]);
    $partes = [];
    $prefs = leerAjuste('avisos') ?: [];
    if (!empty($prefs['email']) && ($prefs['usarEmail'] ?? true)) {
        $partes[] = enviarEmail($prefs['email'], $aviso) ? 'email ok' : 'email falló';
    }
    if ($prefs['usarPush'] ?? true) {
        $partes[] = 'push ' . enviarPushATodos();
    }
    return implode(', ', $partes) ?: 'sin canales activos';
}

// ---------------- Email ----------------

function enviarEmail(string $para, array $aviso): bool {
    $c = config();
    $remitente = ($c['smtp_usuario'] ?? '') ?: ($c['email_remitente'] ?? ('bitacora@' . (parse_url(urlApp(), PHP_URL_HOST) ?: 'localhost')));
    $asunto = '🍅 ' . $aviso['titulo'];
    $h = fn($t) => htmlspecialchars((string)$t, ENT_QUOTES, 'UTF-8');
    $html = '<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px;border:1px solid #eee;border-radius:12px">'
        . '<h2 style="margin:0 0 8px;color:#d9480f">🍅 ' . $h($aviso['titulo']) . '</h2>'
        . '<p style="font-size:16px;color:#333">' . $h($aviso['cuerpo']) . '</p>'
        . '<p><a href="' . $h($aviso['url']) . '" style="display:inline-block;background:#d9480f;color:#fff;padding:12px 18px;border-radius:8px;text-decoration:none;font-weight:bold">Abrir mi bitácora</a> '
        . '<a href="' . $h($aviso['urlPosponer']) . '" style="display:inline-block;margin-left:8px;padding:12px 18px;border-radius:8px;border:1px solid #ccc;color:#333;text-decoration:none">Posponer</a></p>'
        . '<p style="font-size:12px;color:#888">Bitácora 90-90-1 · Recordatorio de las ' . $h($aviso['hora'] ?? '') . '</p></div>';
    $texto = $aviso['titulo'] . "\n\n" . $aviso['cuerpo'] . "\n\nAbrir: " . $aviso['url'] . "\nPosponer: " . $aviso['urlPosponer'];

    $limite = 'b' . bin2hex(random_bytes(8));
    $cuerpo = "--$limite\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n"
        . chunk_split(base64_encode($texto))
        . "--$limite\r\nContent-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n"
        . chunk_split(base64_encode($html)) . "--$limite--\r\n";
    $asuntoCod = '=?UTF-8?B?' . base64_encode($asunto) . '?=';
    $cabeceras = "From: =?UTF-8?B?" . base64_encode('Bitácora 90-90-1') . "?= <$remitente>\r\n"
        . "MIME-Version: 1.0\r\nContent-Type: multipart/alternative; boundary=\"$limite\"\r\n";

    $GLOBALS['errorSmtp'] = '';
    if (!empty($c['smtp_host']) && !empty($c['smtp_clave'])) {
        $via = 'SMTP';
        $ok = smtpEnviar($c, $remitente, $para, $asuntoCod, $cabeceras, $cuerpo);
    } else {
        $via = 'mail() de PHP (sin buzón configurado)';
        $ok = @mail($para, $asuntoCod, $cuerpo, $cabeceras, '-f' . $remitente);
    }
    guardarAjuste('ultimoEmail', ['ok' => $ok, 'via' => $via, 'error' => $GLOBALS['errorSmtp'] ?? '', 'cuando' => date('c')]);
    return $ok;
}

function smtpEnviar(array $c, string $de, string $para, string $asunto, string $cabeceras, string $cuerpo): bool {
    $puerto = (int)($c['smtp_puerto'] ?? 465);
    $host = ($puerto === 465 ? 'ssl://' : 'tcp://') . $c['smtp_host'];
    $s = @stream_socket_client("$host:$puerto", $errno, $errstr, 20);
    if (!$s) { $GLOBALS['errorSmtp'] = "No se pudo conectar: $errstr"; error_log("SMTP: $errstr"); return false; }
    stream_set_timeout($s, 20);
    $leer = function () use ($s) { $r = ''; while (($l = fgets($s, 515)) !== false) { $r .= $l; if (isset($l[3]) && $l[3] === ' ') break; } return $r; };
    $cmd = function (string $linea, array $ok) use ($s, $leer) {
        if ($linea !== '') fwrite($s, $linea . "\r\n");
        $r = $leer();
        if (!in_array((int)substr($r, 0, 3), $ok, true)) throw new RuntimeException(trim($r));
        return $r;
    };
    try {
        $cmd('', [220]);
        $cmd('EHLO bitacora', [250]);
        if ($puerto === 587) {
            $cmd('STARTTLS', [220]);
            stream_socket_enable_crypto($s, true, STREAM_CRYPTO_METHOD_TLS_CLIENT);
            $cmd('EHLO bitacora', [250]);
        }
        $cmd('AUTH LOGIN', [334]);
        $cmd(base64_encode($c['smtp_usuario']), [334]);
        $cmd(base64_encode($c['smtp_clave']), [235]);
        $cmd("MAIL FROM:<$de>", [250]);
        $cmd("RCPT TO:<$para>", [250, 251]);
        $cmd('DATA', [354]);
        $mensaje = "To: <$para>\r\nSubject: $asunto\r\nDate: " . date('r') . "\r\n" . $cabeceras . "\r\n" . $cuerpo;
        $mensaje = preg_replace('/^\./m', '..', $mensaje);
        $cmd($mensaje . "\r\n.", [250]);
        $cmd('QUIT', [221]);
        return true;
    } catch (Throwable $e) {
        $GLOBALS['errorSmtp'] = $e->getMessage();
        error_log('SMTP: ' . $e->getMessage());
        return false;
    } finally {
        fclose($s);
    }
}

// ---------------- Web Push (VAPID) ----------------

function b64url(string $d): string { return rtrim(strtr(base64_encode($d), '+/', '-_'), '='); }

// Claves VAPID: se crean solas la primera vez y se guardan en la base de datos.
function clavesVapid(): array {
    $k = leerAjuste('vapid');
    if ($k) return $k;
    $clave = openssl_pkey_new(['curve_name' => 'prime256v1', 'private_key_type' => OPENSSL_KEYTYPE_EC]);
    openssl_pkey_export($clave, $pem);
    $det = openssl_pkey_get_details($clave);
    $publica = "\x04" . str_pad($det['ec']['x'], 32, "\0", STR_PAD_LEFT) . str_pad($det['ec']['y'], 32, "\0", STR_PAD_LEFT);
    $k = ['privadaPem' => $pem, 'publica' => b64url($publica)];
    guardarAjuste('vapid', $k);
    return $k;
}

// Firma DER (ECDSA) -> 64 bytes r||s, como pide JWT ES256.
function derARaw(string $der): string {
    $pos = 2;
    if (ord($der[1]) & 0x80) $pos += ord($der[1]) & 0x7f;
    $leerInt = function () use ($der, &$pos) {
        $pos++; // 0x02
        $len = ord($der[$pos++]);
        $v = substr($der, $pos, $len);
        $pos += $len;
        return str_pad(ltrim($v, "\0"), 32, "\0", STR_PAD_LEFT);
    };
    return $leerInt() . $leerInt();
}

function jwtVapid(string $endpoint, array $k): string {
    $partes = parse_url($endpoint);
    $aud = $partes['scheme'] . '://' . $partes['host'];
    $contacto = (leerAjuste('avisos')['email'] ?? '') ?: 'admin@' . (parse_url(urlApp(), PHP_URL_HOST) ?: 'localhost');
    $cab = b64url(json_encode(['typ' => 'JWT', 'alg' => 'ES256']));
    $carga = b64url(json_encode(['aud' => $aud, 'exp' => time() + 12 * 3600, 'sub' => 'mailto:' . $contacto]));
    openssl_sign("$cab.$carga", $firma, $k['privadaPem'], OPENSSL_ALGO_SHA256);
    return "$cab.$carga." . b64url(derARaw($firma));
}

function enviarPush(array $sus, array $k): int {
    $ch = curl_init($sus['endpoint']);
    curl_setopt_array($ch, [
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => '',
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 15,
        CURLOPT_HTTPHEADER => [
            'TTL: 14400',
            'Urgency: high',
            'Content-Length: 0',
            'Authorization: vapid t=' . jwtVapid($sus['endpoint'], $k) . ', k=' . $k['publica'],
        ],
    ]);
    curl_exec($ch);
    $codigo = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    return $codigo;
}

function enviarPushATodos(): string {
    $subs = leerAjuste('suscripciones') ?: [];
    if (!$subs) return 'sin dispositivos';
    $k = clavesVapid();
    $ok = 0;
    foreach ($subs as $i => $sus) {
        $c = enviarPush($sus, $k);
        if ($c >= 200 && $c < 300) $ok++;
        elseif ($c === 404 || $c === 410) unset($subs[$i]); // el dispositivo ya no existe
    }
    guardarAjuste('suscripciones', array_values($subs));
    return "$ok/" . count($subs);
}
