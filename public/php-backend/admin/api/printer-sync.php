<?php
declare(strict_types=1);

/**
 * Unified PC-to-Server Printer Sync API
 * Place at: /admin/api/printer-sync.php
 * Saves the PC's connected Windows printer into ilayas_settings so Website,
 * Mobile App, Waiter tablets, and Desktop POS all print to the SAME connected printer.
 */

header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, X-Printer-Token, Authorization');
header('Content-Type: application/json; charset=utf-8');
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') { http_response_code(204); exit; }

$bootstrapPath = dirname(__DIR__, 2) . '/includes/bootstrap.php';
if (is_file($bootstrapPath)) {
    require $bootstrapPath;
} else {
    require dirname(__DIR__, 2) . '/includes/db.php';
}

header('Access-Control-Allow-Origin: *');
header('Content-Type: application/json; charset=utf-8');

$providedToken = trim((string)($_SERVER['HTTP_X_PRINTER_TOKEN'] ?? ''));
$bridgeToken = trim((string)setting('cashier_printer_bridge_token'));
if ($providedToken === '' || $bridgeToken === '' || !hash_equals($bridgeToken, $providedToken)) {
    http_response_code(403);
    echo json_encode(['ok' => false, 'error' => 'Invalid X-Printer-Token.']);
    exit;
}

$raw = file_get_contents('php://input');
$json = is_string($raw) && $raw !== '' ? json_decode($raw, true) : null;
$input = is_array($json) ? $json : $_POST;

$kitchen = trim((string)($input['kitchen_printer_name'] ?? ''));
$cashier = trim((string)($input['cashier_printer_name'] ?? ''));
$autoPrint = (string)($input['auto_print_enabled'] ?? '1');
$paperWidthMm = ((int)($input['paper_width_mm'] ?? 80) === 58) ? '58' : '80';

$pdo = db();
$upsert = $pdo->prepare(
    'INSERT INTO ilayas_settings(setting_key, setting_value) VALUES(?, ?)
     ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)'
);

if ($kitchen !== '') {
    $upsert->execute(['kitchen_printer_name', $kitchen]);
}
if ($cashier !== '') {
    $upsert->execute(['cashier_printer_name', $cashier]);
}
$upsert->execute(['auto_print_enabled', $autoPrint === '0' ? '0' : '1']);
$upsert->execute(['paper_width_mm', $paperWidthMm]);

echo json_encode([
    'ok' => true,
    'kitchen_printer_name' => $kitchen ?: trim((string)setting('kitchen_printer_name')),
    'cashier_printer_name' => $cashier ?: trim((string)setting('cashier_printer_name')),
    'paper_width_mm' => (int)$paperWidthMm,
    'message' => 'Unified printer saved on agha.pizza for Website, Mobile App, and Desktop POS.',
], JSON_UNESCAPED_UNICODE);
