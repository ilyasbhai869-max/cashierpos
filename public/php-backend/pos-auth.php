<?php
declare(strict_types=1);

/**
 * Agha POS Desktop, Waiter & Rider Login + Session Lock Endpoint
 * Place at: /admin/api/pos-auth.php
 * - GET  ?action=ping          : Tests PHP + MySQL db() + tables + settings + shop_is_open
 * - GET  ?action=session_check : Checks active status + shop_is_open (returns 403 if closed for Waiter/Cashier/Rider)
 * - POST                       : Verifies staff login against ilayas_admins and returns bridge_token
 */

@ini_set('display_errors', '0');
$GLOBALS['__agha_sent'] = false;

$aghaCors = static function (): void {
    if (!headers_sent()) {
        header('Access-Control-Allow-Origin: *');
        header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
        header('Access-Control-Allow-Headers: Content-Type, X-Printer-Token, Authorization');
        header('Content-Type: application/json; charset=utf-8');
    }
};

$aghaCors();
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
    $GLOBALS['__agha_sent'] = true;
    http_response_code(204);
    exit;
}

$aghaSend = static function (array $payload, int $status = 200) use ($aghaCors): void {
    $GLOBALS['__agha_sent'] = true;
    while (ob_get_level() > 0) {
        @ob_end_clean();
    }
    $aghaCors();
    http_response_code($status);
    $encoded = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    if ($encoded === false) {
        $encoded = json_encode([
            'ok' => false,
            'error' => 'JSON encode error: ' . json_last_error_msg(),
        ]);
    }
    echo $encoded;
    exit;
};

register_shutdown_function(static function () use ($aghaCors): void {
    if (!empty($GLOBALS['__agha_sent'])) {
        return;
    }
    $err = error_get_last();
    $buffered = '';
    while (ob_get_level() > 0) {
        $chunk = @ob_get_clean();
        if (is_string($chunk)) {
            $buffered .= $chunk;
        }
    }
    $aghaCors();
    http_response_code(500);
    $msg = $err
        ? ($err['message'] . ' in ' . basename((string)$err['file']) . ':' . $err['line'])
        : ($buffered !== '' ? trim(strip_tags($buffered)) : 'Script exited unexpectedly without JSON output (check includes/bootstrap.php or includes/db.php).');
    echo json_encode([
        'ok' => false,
        'error' => 'PHP Shutdown Error: ' . $msg,
    ], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
});

ob_start();
$bootstrapPath = dirname(__DIR__, 2) . '/includes/bootstrap.php';
$dbPath = dirname(__DIR__, 2) . '/includes/db.php';
if (is_file($bootstrapPath)) {
    require $bootstrapPath;
} elseif (is_file($dbPath)) {
    require $dbPath;
} else {
    $aghaSend([
        'ok' => false,
        'error' => 'Missing /includes/bootstrap.php and /includes/db.php on server.',
    ], 500);
}
if (ob_get_level() > 0) {
    @ob_end_clean();
}

$readSetting = static function (string $key): string {
    if (function_exists('setting')) return trim((string)setting($key));
    if (function_exists('agha_setting')) return trim((string)agha_setting($key));
    return '';
};

$isShopOpenFn = static function (PDO $pdo) use ($readSetting): bool {
    try {
        $st = $pdo->prepare("SELECT setting_value FROM ilayas_settings WHERE setting_key='shop_is_open' LIMIT 1");
        $st->execute();
        $val = $st->fetchColumn();
        if ($val !== false) {
            return trim((string)$val) !== '0';
        }
    } catch (Throwable $ignore) {
    }
    $fallback = $readSetting('shop_is_open');
    return $fallback === '' || $fallback !== '0';
};

$isManagerOrSuperAdmin = static function (string $role): bool {
    return in_array(strtolower(trim($role)), ['manager', 'super admin', 'superadmin', 'admin'], true);
};

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'GET') {
    $action = trim((string)($_GET['action'] ?? 'ping'));
    try {
        if (!function_exists('db')) {
            $aghaSend(['ok' => false, 'error' => 'db() helper not defined in bootstrap.php or db.php.'], 500);
        }
        $pdo = db();
        $pdo->query('SELECT 1');
        $shopOpen = $isShopOpenFn($pdo);

        if ($action === 'session_check') {
            $userId = (int)($_GET['user_id'] ?? 0);
            $roleParam = trim((string)($_GET['role'] ?? ''));
            $effectiveRole = $roleParam;
            $accountActive = true;

            if ($userId > 0) {
                try {
                    $uStmt = $pdo->prepare('SELECT id, role, active FROM ilayas_admins WHERE id=? LIMIT 1');
                    $uStmt->execute([$userId]);
                    $uRow = $uStmt->fetch();
                    if (!$uRow || !(int)$uRow['active']) {
                        $accountActive = false;
                    } elseif (!empty($uRow['role'])) {
                        $effectiveRole = (string)$uRow['role'];
                    }
                } catch (Throwable $ignore) {
                }
            }

            if (!$accountActive) {
                $aghaSend([
                    'ok' => false,
                    'account_disabled' => true,
                    'shop_closed' => false,
                    'shop_is_open' => $shopOpen ? 1 : 0,
                    'error' => 'Account has been disabled by Manager.',
                ], 403);
            }

            if (!$shopOpen && !$isManagerOrSuperAdmin($effectiveRole)) {
                $aghaSend([
                    'ok' => false,
                    'shop_closed' => true,
                    'shop_is_open' => 0,
                    'error' => 'Shop is closed by Manager.',
                ], 403);
            }

            $aghaSend([
                'ok' => true,
                'shop_closed' => false,
                'shop_is_open' => $shopOpen ? 1 : 0,
                'actual_shop_is_open' => $shopOpen ? 1 : 0,
                'user_id' => $userId,
                'role' => $effectiveRole,
                'active' => 1,
                'server_time' => date('Y-m-d H:i:s'),
            ]);
        }

        $tablesToCheck = [
            'ilayas_admins',
            'ilayas_settings',
            'ilayas_orders',
            'ilayas_customers',
            'ilayas_riders',
            'ilayas_printer_queue',
        ];
        $tablesStatus = [];
        foreach ($tablesToCheck as $tbl) {
            $exists = $pdo->query("SHOW TABLES LIKE " . $pdo->quote($tbl))->fetchColumn();
            $tablesStatus[$tbl] = (bool)$exists;
        }
        $adminCount = !empty($tablesStatus['ilayas_admins'])
            ? (int)$pdo->query("SELECT COUNT(*) FROM ilayas_admins WHERE active=1")->fetchColumn()
            : 0;

        $aghaSend([
            'ok' => true,
            'service' => 'Agha POS API Ready',
            'php_version' => PHP_VERSION,
            'db_connected' => true,
            'tables' => $tablesStatus,
            'active_staff_count' => $adminCount,
            'shop_is_open' => $shopOpen ? 1 : 0,
            'shop_closed' => !$shopOpen,
            'has_bridge_token' => $readSetting('cashier_printer_bridge_token') !== '',
            'kitchen_printer_name' => $readSetting('kitchen_printer_name'),
            'cashier_printer_name' => $readSetting('cashier_printer_name'),
            'server_time' => date('Y-m-d H:i:s'),
        ]);
    } catch (Throwable $e) {
        $aghaSend([
            'ok' => false,
            'error' => 'API health check failed: ' . $e->getMessage(),
        ], 500);
    }
}

$raw = file_get_contents('php://input');
$json = is_string($raw) && $raw !== '' ? json_decode($raw, true) : null;
$input = is_array($json) ? $json : $_POST;

$username = trim((string)($input['username'] ?? ''));
$password = (string)($input['password'] ?? '');

if ($username === '' || $password === '') {
    $aghaSend(['ok' => false, 'error' => 'Username and password are required.'], 422);
}

try {
    $pdo = db();
    $stmt = $pdo->prepare('SELECT id, username, password_hash, role, active FROM ilayas_admins WHERE username = ? LIMIT 1');
    $stmt->execute([$username]);
    $admin = $stmt->fetch();

    if (!$admin || !(int)$admin['active'] || !password_verify($password, (string)$admin['password_hash'])) {
        $aghaSend(['ok' => false, 'error' => 'Invalid username or password.'], 401);
    }

    $roleStr = (string)$admin['role'];
    if (!in_array($roleStr, ['Cashier', 'Manager', 'Super Admin', 'Waiter', 'Rider'], true)) {
        $aghaSend(['ok' => false, 'error' => 'This account does not have POS or App access.'], 403);
    }

    $shopOpen = $isShopOpenFn($pdo);
    if (!$shopOpen && !$isManagerOrSuperAdmin($roleStr)) {
        $aghaSend([
            'ok' => false,
            'shop_closed' => true,
            'shop_is_open' => 0,
            'error' => 'Shop is closed by Manager.',
        ], 403);
    }

    $bridgeToken = $readSetting('cashier_printer_bridge_token');
    if ($bridgeToken === '') {
        $bridgeToken = bin2hex(random_bytes(24));
        $pdo->prepare("INSERT INTO ilayas_settings(setting_key, setting_value) VALUES('cashier_printer_bridge_token', ?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)")
            ->execute([$bridgeToken]);
    }

    $riderId = null;
    if ($roleStr === 'Rider') {
        $rStmt = $pdo->prepare('SELECT id FROM ilayas_riders WHERE admin_id=? LIMIT 1');
        $rStmt->execute([(int)$admin['id']]);
        $rCol = $rStmt->fetchColumn();
        if ($rCol !== false) $riderId = (int)$rCol;
    }

    $aghaSend([
        'ok' => true,
        'user' => [
            'id' => (int)$admin['id'],
            'username' => (string)$admin['username'],
            'role' => $roleStr,
            'rider_id' => $riderId,
        ],
        'bridge_token' => $bridgeToken,
        'shop_is_open' => $shopOpen ? 1 : 0,
        'shop_closed' => !$shopOpen,
        'kitchen_printer_name' => $readSetting('kitchen_printer_name'),
        'cashier_printer_name' => $readSetting('cashier_printer_name'),
    ]);
} catch (Throwable $e) {
    $aghaSend([
        'ok' => false,
        'error' => 'Login API database error: ' . $e->getMessage(),
    ], 500);
}
