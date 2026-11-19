<?php
/**
 * Agha POS Zero-Dependency API Diagnostic Tester
 * Place at: /admin/api/api-test.php
 * Always returns JSON (never an empty response) even if bootstrap.php or MySQL fails.
 */

@ini_set('display_errors', '0');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, X-Printer-Token, Authorization');
header('Content-Type: application/json; charset=utf-8');
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
    http_response_code(204);
    exit;
}

$GLOBALS['__agha_test_sent'] = false;
register_shutdown_function(static function (): void {
    if (!empty($GLOBALS['__agha_test_sent'])) return;
    $err = error_get_last();
    if (!headers_sent()) {
        header('Access-Control-Allow-Origin: *');
        header('Content-Type: application/json; charset=utf-8');
    }
    http_response_code(500);
    echo json_encode([
        'ok' => false,
        'error' => $err ? ($err['message'] . ' (' . basename((string)$err['file']) . ':' . $err['line'] . ')') : 'Unknown shutdown before output',
    ], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
});

$root = dirname(__DIR__, 2);
$bootstrapExists = is_file($root . '/includes/bootstrap.php');
$dbExists = is_file($root . '/includes/db.php');

$report = [
    'ok' => true,
    'php_version' => PHP_VERSION,
    'pdo_mysql' => extension_loaded('pdo_mysql'),
    'bootstrap_php_exists' => $bootstrapExists,
    'db_php_exists' => $dbExists,
    'db_connected' => false,
    'error' => null,
];

try {
    ob_start();
    if ($bootstrapExists) {
        require_once $root . '/includes/bootstrap.php';
    } elseif ($dbExists) {
        require_once $root . '/includes/db.php';
    }
    ob_end_clean();

    if (function_exists('db')) {
        $pdo = db();
        $pdo->query('SELECT 1');
        $report['db_connected'] = true;
        $report['admin_count'] = (int)$pdo->query('SELECT COUNT(*) FROM ilayas_admins')->fetchColumn();
    } else {
        $report['ok'] = false;
        $report['error'] = 'Neither bootstrap.php nor db.php defined db().';
    }
} catch (Throwable $e) {
    if (ob_get_level() > 0) @ob_end_clean();
    $report['ok'] = false;
    $report['error'] = $e->getMessage();
}

$GLOBALS['__agha_test_sent'] = true;
echo json_encode($report, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
