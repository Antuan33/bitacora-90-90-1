<?php
// Tarea programada (cron) de Hostinger: revisa y envía los recordatorios.
// Comando para hPanel > Avanzado > Cron Jobs, cada 5 minutos:
//   /usr/bin/php /home/USUARIO/domains/proyect.space/public_html/bitacora/api/cron.php
if (PHP_SAPI !== 'cli') { http_response_code(403); exit('Solo desde el cron.'); }
require __DIR__ . '/bd.php';
require __DIR__ . '/avisos.php';
guardarAjuste('cron_visto', date('c'));
foreach (revisarAvisos() as $linea) echo date('Y-m-d H:i') . ' ' . $linea . PHP_EOL;
$copia = revisarCopiaSemanal();
if ($copia) echo date('Y-m-d H:i') . ' ' . $copia . PHP_EOL;
