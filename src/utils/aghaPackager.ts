import JSZip from 'jszip';
import { PrinterBridgeSettings } from '../types/pos';
import { buildPngAndIcoFromLogo } from './imageCache';

export interface PhpSnippetFile {
  id: string;
  filename: string;
  serverPath: string;
  summary: string;
  code: string;
}

export function buildDbPhp(): string {
  return `<?php
declare(strict_types=1);

/**
 * Agha Pizza & Food Centre (agha.pizza)
 * Production Database Connection & Helper Layer (PDO MySQL)
 * Place at: /includes/db.php
 */

date_default_timezone_set('Asia/Karachi');

if (!defined('AGHA_DB_HOST')) define('AGHA_DB_HOST', getenv('DB_HOST') ?: '127.0.0.1');
if (!defined('AGHA_DB_NAME')) define('AGHA_DB_NAME', getenv('DB_NAME') ?: 'agha_pizza_pos');
if (!defined('AGHA_DB_USER')) define('AGHA_DB_USER', getenv('DB_USER') ?: 'agha_user');
if (!defined('AGHA_DB_PASS')) define('AGHA_DB_PASS', getenv('DB_PASS') ?: 'CHANGE_THIS_PASSWORD');
if (!defined('AGHA_DB_CHARSET')) define('AGHA_DB_CHARSET', 'utf8mb4');

if (!function_exists('agha_cors_headers')) {
    function agha_cors_headers(): void
    {
        if (!headers_sent()) {
            header('Access-Control-Allow-Origin: *');
            header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
            header('Access-Control-Allow-Headers: Content-Type, X-Printer-Token, Authorization');
            header('Content-Type: application/json; charset=utf-8');
        }

        if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
            http_response_code(204);
            exit;
        }
    }
}

if (!function_exists('db')) {
    function db(): PDO
    {
        static $pdo = null;
        if ($pdo instanceof PDO) {
            return $pdo;
        }

        $dsn = sprintf(
            'mysql:host=%s;dbname=%s;charset=%s',
            AGHA_DB_HOST,
            AGHA_DB_NAME,
            AGHA_DB_CHARSET
        );

        try {
            $pdo = new PDO($dsn, AGHA_DB_USER, AGHA_DB_PASS, [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                PDO::ATTR_EMULATE_PREPARES => false,
                PDO::MYSQL_ATTR_INIT_COMMAND => "SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci, time_zone = '+05:00'",
            ]);
        } catch (PDOException $e) {
            agha_cors_headers();
            http_response_code(500);
            echo json_encode([
                'ok' => false,
                'error' => 'Database connection failed: ' . $e->getMessage(),
                'hint' => 'Check AGHA_DB_HOST, AGHA_DB_NAME, AGHA_DB_USER, AGHA_DB_PASS in /includes/db.php',
            ], JSON_UNESCAPED_UNICODE);
            exit;
        }

        return $pdo;
    }
}

if (!function_exists('agha_setting')) {
    function agha_setting(string $key, string $default = ''): string
    {
        static $cache = null;
        if ($cache === null) {
            $cache = [];
            try {
                $rows = db()->query('SELECT setting_key, setting_value FROM ilayas_settings')->fetchAll();
                foreach ($rows as $row) {
                    $cache[(string)$row['setting_key']] = (string)$row['setting_value'];
                }
            } catch (Throwable $e) {
                $cache = [];
            }
        }
        return $cache[$key] ?? $default;
    }
}

if (!function_exists('setting')) {
    function setting(string $key, string $default = ''): string
    {
        return agha_setting($key, $default);
    }
}

if (!function_exists('agha_set_setting')) {
    function agha_set_setting(string $key, string $value): void
    {
        $stmt = db()->prepare(
            'INSERT INTO ilayas_settings(setting_key, setting_value) VALUES(?, ?)
             ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)'
        );
        $stmt->execute([$key, $value]);
    }
}

if (!function_exists('next_daily_order_number')) {
    function next_daily_order_number(PDO $pdo): string
    {
        $prefix = 'AGH-' . date('ymd') . '-';
        $count = (int)$pdo->query("SELECT COUNT(*) FROM ilayas_orders WHERE DATE(created_at) = CURRENT_DATE")->fetchColumn();
        $seq = max(1, $count + 1);
        $chk = $pdo->prepare('SELECT 1 FROM ilayas_orders WHERE order_number = ? LIMIT 1');
        for ($i = 0; $i < 50; $i++) {
            $candidate = $prefix . str_pad((string)($seq + $i), 3, '0', STR_PAD_LEFT);
            $chk->execute([$candidate]);
            if ($chk->fetchColumn() === false) {
                return $candidate;
            }
        }
        return $prefix . date('His') . '-' . random_int(10, 99);
    }
}
`;
}

export function buildPosAuthPhp(): string {
  return `<?php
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

$readBranchLocation = static function () use ($readSetting): array {
    $latStr = $readSetting('restaurant_lat');
    $lngStr = $readSetting('restaurant_lng');
    $addr = $readSetting('restaurant_address');
    $mode = $readSetting('restaurant_location_mode');
    $updatedAt = $readSetting('restaurant_location_updated_at');
    $lat = is_numeric($latStr) ? (float)$latStr : 25.0219;
    $lng = is_numeric($lngStr) ? (float)$lngStr : 66.8981;
    if (abs($lat) > 90 || abs($lng) > 180 || ($lat == 0.0 && $lng == 0.0)) {
        $lat = 25.0219;
        $lng = 66.8981;
    }
    return [
        'latitude' => $lat,
        'longitude' => $lng,
        'address' => $addr !== '' ? $addr : 'Main RCD Road, Near Lucky Medical, Hub Chowki',
        'mode' => $mode !== '' ? $mode : 'default',
        'updated_at' => $updatedAt !== '' ? $updatedAt : null,
    ];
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
            'branch_location' => $readBranchLocation(),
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
    $stmt = $pdo->prepare('SELECT id, username, password_hash, role, active FROM ilayas_admins WHERE LOWER(TRIM(username)) = LOWER(?) LIMIT 1');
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
        'branch_location' => $readBranchLocation(),
    ]);
} catch (Throwable $e) {
    $aghaSend([
        'ok' => false,
        'error' => 'Login API database error: ' . $e->getMessage(),
    ], 500);
}
`;
}

export function buildPrinterSyncPhp(): string {
  return `<?php
declare(strict_types=1);

/**
 * Unified PC-to-Server Printer Sync API
 * Place at: /admin/api/printer-sync.php
 * Saves the PC's connected Windows printer into ilayas_settings so Website,
 * Mobile App, Waiter tablets, and Desktop POS all print to the SAME connected printer.
 */

@ini_set('display_errors', '0');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, X-Printer-Token, Authorization');
header('Content-Type: application/json; charset=utf-8');
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') { http_response_code(204); exit; }

ob_start();
$bootstrapPath = dirname(__DIR__, 2) . '/includes/bootstrap.php';
if (is_file($bootstrapPath)) {
    require $bootstrapPath;
} else {
    require dirname(__DIR__, 2) . '/includes/db.php';
}
if (ob_get_level() > 0) {
    @ob_end_clean();
}

header('Access-Control-Allow-Origin: *');
header('Content-Type: application/json; charset=utf-8');

$raw = file_get_contents('php://input');
$json = is_string($raw) && $raw !== '' ? json_decode($raw, true) : null;
$input = is_array($json) ? $json : $_POST;

$authHeader = (string)($_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '');
$bearerToken = stripos($authHeader, 'Bearer ') === 0 ? trim(substr($authHeader, 7)) : '';
$providedToken = trim((string)($_SERVER['HTTP_X_PRINTER_TOKEN'] ?? $_SERVER['REDIRECT_HTTP_X_PRINTER_TOKEN'] ?? $bearerToken ?: ($input['token'] ?? '')));
$readSyncSetting = static function (string $key): string {
    if (function_exists('setting')) return trim((string)setting($key));
    if (function_exists('agha_setting')) return trim((string)agha_setting($key));
    return '';
};
$bridgeToken = $readSyncSetting('cashier_printer_bridge_token');
if ($providedToken === '' || $bridgeToken === '' || !hash_equals($bridgeToken, $providedToken)) {
    http_response_code(403);
    echo json_encode(['ok' => false, 'error' => 'Invalid or missing X-Printer-Token.']);
    exit;
}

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
    'kitchen_printer_name' => $kitchen !== '' ? $kitchen : $readSyncSetting('kitchen_printer_name'),
    'cashier_printer_name' => $cashier !== '' ? $cashier : $readSyncSetting('cashier_printer_name'),
    'paper_width_mm' => (int)$paperWidthMm,
    'message' => 'Unified printer saved on agha.pizza for Website, Mobile App, and Desktop POS.',
], JSON_UNESCAPED_UNICODE);
`;
}

export function buildUpdatedPrinterQueuePhp(): string {
  return `<?php
declare(strict_types=1);
date_default_timezone_set('Asia/Karachi');

@ini_set('display_errors', '0');
$GLOBALS['__agha_pq_sent'] = false;

header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, X-Printer-Token, Authorization');
header('Content-Type: application/json; charset=utf-8');
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
    $GLOBALS['__agha_pq_sent'] = true;
    http_response_code(204);
    exit;
}

$reply = static function (array $data, int $status = 200): void {
    $GLOBALS['__agha_pq_sent'] = true;
    while (ob_get_level() > 0) {
        @ob_end_clean();
    }
    if (!headers_sent()) {
        header('Access-Control-Allow-Origin: *');
        header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
        header('Access-Control-Allow-Headers: Content-Type, X-Printer-Token, Authorization');
        header('Content-Type: application/json; charset=utf-8');
    }
    http_response_code($status);
    $encoded = json_encode($data, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    if ($encoded === false) {
        $encoded = json_encode(['ok' => false, 'error' => 'JSON encode error: ' . json_last_error_msg()]);
    }
    echo $encoded;
    exit;
};

register_shutdown_function(static function (): void {
    if (!empty($GLOBALS['__agha_pq_sent'])) return;
    $err = error_get_last();
    while (ob_get_level() > 0) {
        @ob_end_clean();
    }
    if (!headers_sent()) {
        header('Access-Control-Allow-Origin: *');
        header('Content-Type: application/json; charset=utf-8');
    }
    http_response_code(500);
    echo json_encode([
        'ok' => false,
        'error' => $err ? ($err['message'] . ' in ' . basename((string)$err['file']) . ':' . $err['line']) : 'printer-queue.php exited unexpectedly.',
    ], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
});

ob_start();
$bootstrapPath = dirname(__DIR__, 2) . '/includes/bootstrap.php';
if (is_file($bootstrapPath)) {
    require $bootstrapPath;
} else {
    require dirname(__DIR__, 2) . '/includes/db.php';
}
if (ob_get_level() > 0) {
    @ob_end_clean();
}

$rawInput = file_get_contents('php://input');
$jsonBody = is_string($rawInput) && $rawInput !== '' ? json_decode($rawInput, true) : null;
if (!is_array($jsonBody)) $jsonBody = [];

$action = (string)($_POST['action'] ?? $_GET['action'] ?? $jsonBody['action'] ?? '');
$authHeader = (string)($_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '');
$bearerToken = stripos($authHeader, 'Bearer ') === 0 ? trim(substr($authHeader, 7)) : '';
$providedToken = trim((string)(
    $_SERVER['HTTP_X_PRINTER_TOKEN']
    ?? $_SERVER['REDIRECT_HTTP_X_PRINTER_TOKEN']
    ?? $bearerToken
    ?: ($_POST['token'] ?? $_GET['token'] ?? $jsonBody['token'] ?? '')
));
$aghaPqSetting = static function (string $key, string $default = ''): string {
    if (function_exists('setting')) {
        $v = trim((string)setting($key, $default));
        return $v !== '' ? $v : $default;
    }
    if (function_exists('agha_setting')) {
        $v = trim((string)agha_setting($key, $default));
        return $v !== '' ? $v : $default;
    }
    return $default;
};

$bridgeToken = $aghaPqSetting('cashier_printer_bridge_token');

// Persistent monotonic order watermark cursor in ilayas_settings (ZERO time-based expiry: old orders are never swept up, new orders never expire)
function agha_read_print_cursor(PDO $pdo): ?int {
    try {
        $st = $pdo->prepare("SELECT setting_value FROM ilayas_settings WHERE setting_key='auto_print_last_order_id' LIMIT 1");
        $st->execute();
        $val = $st->fetchColumn();
        if ($val === false || $val === null || trim((string)$val) === '') {
            return null;
        }
        return max(0, (int)$val);
    } catch (Throwable $e) {
        return null;
    }
}

function agha_write_print_cursor(PDO $pdo, int $orderId): void {
    $safeId = max(0, $orderId);
    try {
        $st = $pdo->prepare(
            "INSERT INTO ilayas_settings(setting_key, setting_value) VALUES('auto_print_last_order_id', ?)
             ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)"
        );
        $st->execute([(string)$safeId]);
    } catch (Throwable $e) {
        try {
            $pdo->prepare("UPDATE ilayas_settings SET setting_value=? WHERE setting_key='auto_print_last_order_id'")
                ->execute([(string)$safeId]);
        } catch (Throwable $ignore) {
        }
    }
}

function agha_get_or_init_print_cursor(PDO $pdo): int {
    $cursor = agha_read_print_cursor($pdo);
    if ($cursor !== null) {
        return $cursor;
    }
    $latestId = (int)$pdo->query("SELECT COALESCE(MAX(id), 0) FROM ilayas_orders")->fetchColumn();
    agha_write_print_cursor($pdo, $latestId);
    return $latestId;
}

// Declare print-queue helper BEFORE action handlers so conditional definition runs before exit()
if (!function_exists('agha_enqueue_order_print_jobs')) {
    function agha_enqueue_order_print_jobs(
        PDO $pdo,
        int $orderId,
        string $kind,
        int $actorId,
        string $waiterOverride = '',
        string $customPayloadRaw = '',
        bool $allowDuplicate = false,
        int $paperWidthOverride = 0
    ): array {
        $oStmt = $pdo->prepare(
            "SELECT o.*, t.table_number, c.name customer_name, c.phone,
                    w.username waiter_name, ca.username cashier_name, rd.display_name rider_name
             FROM ilayas_orders o
             LEFT JOIN ilayas_tables t ON t.id=o.table_id
             LEFT JOIN ilayas_customers c ON c.id=o.customer_id
             LEFT JOIN ilayas_admins w ON w.id=o.waiter_id
             LEFT JOIN ilayas_admins ca ON ca.id=o.cashier_id
             LEFT JOIN ilayas_riders rd ON rd.id=o.rider_id
             WHERE o.id=?"
        );
        $oStmt->execute([$orderId]);
        $order = $oStmt->fetch();
        if (!$order) return [];

        $collectedBy = trim((string)($order['collected_by'] ?? ''));
        if ($collectedBy === '' && !empty($order['collected_by_id'])) {
            try {
                $cbQ = $pdo->prepare('SELECT username FROM ilayas_admins WHERE id=? LIMIT 1');
                $cbQ->execute([(int)$order['collected_by_id']]);
                $cbName = $cbQ->fetchColumn();
                if ($cbName !== false) $collectedBy = trim((string)$cbName);
            } catch (Throwable $ignore) {}
        }
        if ($collectedBy === '' && (string)($order['payment_status'] ?? '') === 'Paid') {
            try {
                $pQ = $pdo->prepare('SELECT a.username FROM ilayas_payments p LEFT JOIN ilayas_admins a ON a.id=p.received_by WHERE p.order_id=? ORDER BY p.id DESC LIMIT 1');
                $pQ->execute([$orderId]);
                $pName = $pQ->fetchColumn();
                if ($pName !== false) $collectedBy = trim((string)$pName);
            } catch (Throwable $ignore) {}
            if ($collectedBy === '') {
                $collectedBy = trim((string)($order['cashier_name'] ?? ''));
            }
        }

        $iStmt = $pdo->prepare(
            "SELECT i.item_name, i.size_name, i.quantity, i.unit_price, i.line_total, i.notes,
                    COALESCE(cat.name, CASE WHEN i.product_id IS NULL THEN 'DEALS' ELSE 'ITEMS' END) AS category_name
             FROM ilayas_order_items i
             LEFT JOIN ilayas_products p ON p.id=i.product_id
             LEFT JOIN ilayas_categories cat ON cat.id=p.category_id
             WHERE i.order_id=?
             ORDER BY cat.sort_order, cat.name, i.id"
        );
        $iStmt->execute([$orderId]);
        $items = $iStmt->fetchAll();
        if (!$items) return [];

        $readSettingFn = static function (string $key, string $default = '') use ($pdo): string {
            try {
                $st = $pdo->prepare('SELECT setting_value FROM ilayas_settings WHERE setting_key=? LIMIT 1');
                $st->execute([$key]);
                $v = $st->fetchColumn();
                if ($v !== false && trim((string)$v) !== '') return trim((string)$v);
            } catch (Throwable $ignore) {}
            if (function_exists('setting')) return trim((string)setting($key, $default)) ?: $default;
            if (function_exists('agha_setting')) return trim((string)agha_setting($key, $default)) ?: $default;
            return $default;
        };

        $rawPaperW = $paperWidthOverride > 0 ? (string)$paperWidthOverride : $readSettingFn('paper_width_mm', '80');
        $paperWidthMm = ((int)$rawPaperW === 58) ? 58 : 80;
        $W = $paperWidthMm <= 60 ? 30 : 42;
        $center = static fn(string $s) => strlen($s) >= $W ? $s : str_repeat(' ', intdiv($W - strlen($s), 2)) . $s;
        $lr = static function (string $l, string $r) use ($W): string {
            $maxL = max(8, $W - strlen($r) - 1);
            $l = substr($l, 0, $maxL);
            return $l . str_repeat(' ', max(1, $W - strlen($l) - strlen($r))) . $r;
        };
        $kv = static fn(string $k, string $v) => str_pad($k, $paperWidthMm <= 60 ? 11 : 13, ' ') . $v;
        $nameColW = $paperWidthMm <= 60 ? 12 : 19;
        $row4 = static function (string $a, string $b, string $c, string $d) use ($nameColW, $paperWidthMm): string {
            return str_pad(substr($a, 0, $nameColW), $nameColW, ' ')
                . str_pad($b, 4, ' ', STR_PAD_LEFT)
                . str_pad($c, $paperWidthMm <= 60 ? 6 : 8, ' ', STR_PAD_LEFT)
                . str_pad($d, $paperWidthMm <= 60 ? 8 : 11, ' ', STR_PAD_LEFT);
        };

        $isOnlineSource = (empty($order['waiter_id']) && empty($order['cashier_id']))
            || stripos((string)($order['source'] ?? ''), 'WEB') !== false
            || stripos((string)($order['source'] ?? ''), 'MOBILE') !== false
            || stripos((string)($order['notes'] ?? ''), '[WHATSAPP]') === 0;
        $waiter = !$isOnlineSource
            ? ($waiterOverride !== '' ? $waiterOverride : trim((string)($order['waiter_name'] ?? '')))
            : '';
        $cashierLabel = strtoupper(trim((string)($order['cashier_name'] ?? '')) ?: 'CASHIER');
        $resolvedActorId = $actorId > 0
            ? $actorId
            : ((int)($order['waiter_id'] ?? 0) ?: (int)($order['cashier_id'] ?? 0));

        $rawOrdType = strtoupper(trim((string)($order['order_type'] ?? $order['service_type'] ?? '')));
        $hasDelivAddr = trim((string)($order['delivery_address'] ?? '')) !== '';
        $hasTable = !empty($order['table_id']) || !empty($order['table_number']);
        if (strpos($rawOrdType, 'DELIV') !== false) {
            $normType = 'DELIVERY';
        } elseif (strpos($rawOrdType, 'PICK') !== false || strpos($rawOrdType, 'TAKE') !== false) {
            $normType = 'PICKUP';
        } elseif (strpos($rawOrdType, 'DINE') !== false || $hasTable) {
            $normType = 'DINE_IN';
        } elseif ($hasDelivAddr || $isOnlineSource) {
            $normType = 'DELIVERY';
        } else {
            $normType = 'DINE_IN';
        }

        $tableLabel = $order['table_number'] ? 'Table ' . $order['table_number'] : 'Table 1';
        $svcKot = $normType === 'DINE_IN' ? 'DINE-IN' : ($normType === 'PICKUP' ? 'TAKEAWAY' : 'DELIVERY');
        $svcRec = $normType === 'DINE_IN' ? 'Dine-In ' . $tableLabel : ($normType === 'PICKUP' ? 'Takeaway' : 'Delivery');
        $nowPkt = (new DateTimeImmutable('now', new DateTimeZone('Asia/Karachi')))->format('d/m/Y g:i:sA');

        $ticketItems = array_map(static fn($it) => [
            'name' => (string)($it['item_name'] ?? ''),
            'size_name' => $it['size_name'] ? (string)$it['size_name'] : null,
            'category' => (string)($it['category_name'] ?? 'ITEMS'),
            'qty' => (float)($it['quantity'] ?? 1),
            'unit_price' => (float)($it['unit_price'] ?? 0),
            'line_total' => (float)($it['line_total'] ?? 0),
            'note' => trim((string)($it['notes'] ?? '')),
        ], $items);

        $ids = [];
        $targets = $kind === 'both' ? ['kot', 'receipt'] : [$kind];
        $dupCheck = $pdo->prepare(
            "SELECT id FROM ilayas_printer_queue WHERE order_id=? AND job_kind=? AND status IN ('queued','printing','printed') LIMIT 1"
        );
        $ins = $pdo->prepare(
            "INSERT INTO ilayas_printer_queue(order_id,requested_by,job_kind,printer_name,job_payload,paper_width_mm,status)
             VALUES(?,?,?,?,?,?,'queued')"
        );

        foreach ($targets as $t) {
            if (!$allowDuplicate) {
                $dupCheck->execute([$orderId, $t]);
                $existingId = $dupCheck->fetchColumn();
                if ($existingId !== false) {
                    $ids[] = (int)$existingId;
                    continue;
                }
            }
            $cntStmt = $pdo->prepare("SELECT COUNT(*) FROM ilayas_printer_queue WHERE order_id=? AND job_kind=?");
            $cntStmt->execute([$orderId, $t]);
            $printCount = (int)$cntStmt->fetchColumn() + 1;

            $payloadJson = '';
            if ($kind !== 'both' && $customPayloadRaw !== '') {
                $decoded = json_decode($customPayloadRaw, true);
                if (is_array($decoded) && is_array($decoded['lines'] ?? null)) {
                    $payloadJson = json_encode($decoded, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
                }
            }

            if ($payloadJson === '') {
                $lines = [];
                if ($t === 'kot') {
                    $lines[] = ['text' => '+' . str_repeat('-', $W - 2) . '+', 'size' => 10];
                    $lines[] = ['text' => '|' . str_pad('KOT', $W - 2, ' ', STR_PAD_BOTH) . '|', 'bold' => true, 'size' => 14];
                    $lines[] = ['text' => '+' . str_repeat('-', $W - 2) . '+', 'size' => 10];
                    $lines[] = ['text' => $center($svcKot), 'bold' => true, 'size' => 12];
                    $lines[] = ['text' => str_repeat('-', $W)];
                    $lines[] = ['text' => $lr('Order #', (string)$order['order_number']), 'bold' => true];
                    $lines[] = ['text' => $lr('Cashier', $cashierLabel), 'bold' => true];
                    if ($normType === 'DINE_IN') {
                        $lines[] = ['text' => $lr('Table #', $tableLabel), 'bold' => true];
                    }
                    if ($waiter !== '') {
                        $lines[] = ['text' => $lr('Waiter', strtoupper($waiter)), 'bold' => true];
                    }
                    if ($normType === 'DELIVERY' && !empty($order['rider_name'])) {
                        $lines[] = ['text' => $lr('Rider', (string)$order['rider_name']), 'bold' => true];
                    }
                    $lines[] = ['text' => $lr('Persons', (string)((int)($order['party_size'] ?? 0))), 'bold' => true];
                    $lines[] = ['text' => $lr('Service Type', $svcKot), 'bold' => true];
                    $lines[] = ['text' => str_repeat('.', $W)];

                    $lastCat = null;
                    foreach ($items as $it) {
                        $cat = strtoupper((string)$it['category_name']);
                        if ($cat !== $lastCat) {
                            $lines[] = ['text' => $center($cat), 'bold' => true, 'size' => 11];
                            $lines[] = ['text' => str_repeat('-', $W)];
                            $lines[] = ['text' => $lr('Item Name', 'Qty'), 'bold' => true];
                            $lines[] = ['text' => str_repeat('-', $W)];
                            $lastCat = $cat;
                        }
                        $label = strtoupper((string)$it['item_name'] . ($it['size_name'] ? ' (' . $it['size_name'] . ')' : ''));
                        $lines[] = ['text' => $lr($label, number_format((float)$it['quantity'], 2)), 'bold' => true, 'size' => 11];
                        if (!empty($it['notes'])) {
                            $lines[] = ['text' => '  NOTE: ' . $it['notes'], 'bold' => true, 'size' => 9];
                        }
                    }
                    $lines[] = ['text' => str_repeat('-', $W)];
                    $lines[] = ['text' => $lr($nowPkt, 'Print Count:' . $printCount), 'size' => 9];
                } else {
                    $totalQty = 0;
                    foreach ($items as $it) { $totalQty += (int)$it['quantity']; }

                    $lines[] = ['text' => $center('AGHA PIZZA'), 'bold' => true, 'size' => 14];
                    $lines[] = ['text' => $center('Main RCD Road, Near Lucky Medical, Hub'), 'size' => 9];
                    $lines[] = ['text' => $center('085-3371312 / 085-3371313'), 'size' => 9];
                    $lines[] = ['text' => $center('Receipt'), 'bold' => true, 'size' => 13];
                    $lines[] = ['text' => str_repeat('-', $W)];
                    $lines[] = ['text' => $kv('Receipt #', (string)$order['order_number'])];
                    $lines[] = ['text' => $kv('Date:', $nowPkt)];
                    $lines[] = ['text' => $kv('Cashier:', $cashierLabel)];
                    if ($waiter !== '') {
                        $lines[] = ['text' => $kv('Waiter:', strtoupper($waiter))];
                    }
                    $lines[] = ['text' => $kv('Service Type:', $svcRec)];
                    if (!empty($order['rider_name'])) {
                        $lines[] = ['text' => $kv('Rider:', (string)$order['rider_name'])];
                    }
                    if ($collectedBy !== '') {
                        $lines[] = ['text' => $kv('Paid By:', strtoupper($collectedBy))];
                    }
                    $lines[] = ['text' => $kv('Customer:', (string)($order['customer_name'] ?: 'WALK-IN'))];
                    if (!empty($order['phone'])) $lines[] = ['text' => $kv('Phone:', (string)$order['phone'])];
                    if ($normType === 'DELIVERY' && !empty($order['delivery_address'])) {
                        $lines[] = ['text' => 'Address: ' . $order['delivery_address'], 'size' => 9];
                    }
                    $lines[] = ['text' => str_repeat('-', $W)];
                    $lines[] = ['text' => $row4('Item Name', 'Qty', 'Price', 'Amount'), 'bold' => true];
                    $lines[] = ['text' => str_repeat('-', $W)];
                    foreach ($items as $it) {
                        $label = strtoupper((string)$it['item_name'] . ($it['size_name'] ? ' (' . $it['size_name'] . ')' : ''));
                        $lines[] = ['text' => $row4($label, (string)(int)$it['quantity'], number_format((float)$it['unit_price'], 0), number_format((float)$it['line_total'], 0))];
                        if (strlen($label) > $nameColW) {
                            $lines[] = ['text' => trim(substr($label, $nameColW))];
                        }
                        if (!empty($it['notes'])) {
                            $lines[] = ['text' => '  NOTE: ' . $it['notes'], 'size' => 9];
                        }
                    }
                    $lines[] = ['text' => str_repeat('-', $W)];
                    $lines[] = ['text' => $lr('Total Items ' . number_format($totalQty, 2), number_format((float)($order['subtotal'] ?? $order['grand_total']), 2)), 'bold' => true, 'size' => 11];
                    if ((float)($order['discount'] ?? 0) > 0) {
                        $lines[] = ['text' => $lr('Discount', '-' . number_format((float)$order['discount'], 2)), 'size' => 10];
                    }
                    if ((float)($order['delivery_charge'] ?? 0) > 0) {
                        $lines[] = ['text' => $lr('Delivery', number_format((float)$order['delivery_charge'], 2)), 'size' => 10];
                    }
                    $lines[] = ['text' => str_repeat('-', $W)];
                    $lines[] = ['text' => $lr('Net Total', number_format((float)$order['grand_total'], 2)), 'bold' => true, 'size' => 12];
                    $lines[] = ['text' => str_repeat('-', $W)];
                    $lines[] = ['text' => $center('THANK YOU AND COME AGAIN'), 'bold' => true];
                    $lines[] = ['text' => $center('https://agha.pizza'), 'bold' => true];
                    $lines[] = ['text' => $center('WhatsApp: 0313-1030365'), 'bold' => true, 'size' => 9];
                    $lines[] = ['text' => str_repeat('-', $W)];
                    $lines[] = ['text' => $lr($nowPkt, 'SiyanTech'), 'size' => 9];
                    $lines[] = ['text' => $lr('Print Count: ' . $printCount, '+923098386362'), 'size' => 9];
                }

                $ticketStruct = [
                    'kind' => $t,
                    'order_number' => (string)$order['order_number'],
                    'created_at' => $nowPkt,
                    'service_type' => $normType,
                    'svc_kot' => $svcKot,
                    'svc_rec' => $svcRec,
                    'table_label' => $tableLabel,
                    'cashier_name' => $cashierLabel,
                    'waiter_name' => $waiter,
                    'rider_name' => (string)($order['rider_name'] ?? ''),
                    'collected_by' => $collectedBy,
                    'customer_name' => (string)($order['customer_name'] ?: 'WALK-IN'),
                    'customer_phone' => (string)($order['phone'] ?? ''),
                    'delivery_address' => (string)($order['delivery_address'] ?? ''),
                    'subtotal' => (float)($order['subtotal'] ?? $order['grand_total']),
                    'discount' => (float)($order['discount'] ?? 0),
                    'delivery_charge' => (float)($order['delivery_charge'] ?? 0),
                    'grand_total' => (float)$order['grand_total'],
                    'notes' => trim((string)($order['notes'] ?? '')),
                    'print_count' => $printCount,
                    'items' => $ticketItems,
                ];

                $payloadJson = json_encode([
                    'title' => strtoupper($t) . ' ' . $order['order_number'],
                    'lines' => $lines,
                    'ticket' => $ticketStruct,
                ], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
            }

            $printerName = $readSettingFn($t === 'kot' ? 'kitchen_printer_name' : 'cashier_printer_name');
            $ins->execute([$orderId, $resolvedActorId, $t, $printerName, $payloadJson, $paperWidthMm]);
            $ids[] = (int)$pdo->lastInsertId();
        }
        return $ids;
    }
}

// 1) PC Bridge, Website, Waiter & Manager App Print Endpoints (authenticated by X-Printer-Token)
if ($providedToken !== '' && $bridgeToken !== '' && hash_equals($bridgeToken, $providedToken)) {
    $pdo = db();

    if ($action === 'claim') {
        try {
            $autoPrintOn = $aghaPqSetting('auto_print_enabled', '1');
            if ($autoPrintOn !== '0') {
                // Monotonic cursor scan: ONLY inspect orders created strictly AFTER auto_print_last_order_id (no time expiry!)
                $cursorId = agha_get_or_init_print_cursor($pdo);
                $stmtNew = $pdo->prepare(
                    "SELECT o.id, o.status, o.waiter_id, o.cashier_id
                     FROM ilayas_orders o
                     WHERE o.id > ?
                     ORDER BY o.id ASC
                     LIMIT 25"
                );
                $stmtNew->execute([$cursorId]);
                $newOrders = $stmtNew->fetchAll();
                $maxSeenId = $cursorId;
                foreach ($newOrders as $ord) {
                    $oid = (int)$ord['id'];
                    if ($oid > $maxSeenId) {
                        $maxSeenId = $oid;
                    }
                    $isOnlinePending = ((string)$ord['status'] === 'Pending')
                        && empty($ord['waiter_id'])
                        && empty($ord['cashier_id']);
                    if ($isOnlinePending) {
                        agha_enqueue_order_print_jobs($pdo, $oid, 'both', 0, '', '', false);
                    }
                }
                if ($maxSeenId > $cursorId) {
                    agha_write_print_cursor($pdo, $maxSeenId);
                }
            }
        } catch (Throwable $ignore) {
        }

        $pdo->beginTransaction();
        try {
            // Skip queued order jobs whose parent order was deleted or cancelled (never skip order_id <= 0 standalone reports)
            $pdo->exec(
                "UPDATE ilayas_printer_queue q
                 LEFT JOIN ilayas_orders o ON o.id = q.order_id
                 SET q.status='failed', q.error_message='Skipped: order deleted or cancelled', q.completed_at=NOW()
                 WHERE q.status='queued' AND ((q.order_id > 0 AND o.id IS NULL) OR o.status='Cancelled')"
            );

            // Recover any orphaned 'printing' job that crashed/stalled > 90s (PC ledger agha-printed-jobs.json prevents duplicate paper)
            try {
                $pdo->exec(
                    "UPDATE ilayas_printer_queue
                     SET status='queued', error_message=''
                     WHERE status='printing'
                       AND claimed_at IS NOT NULL
                       AND claimed_at < DATE_SUB(NOW(), INTERVAL 90 SECOND)
                       AND attempt_count < 3"
                );
            } catch (Throwable $ignore) {}

            $query = $pdo->query("SELECT * FROM ilayas_printer_queue WHERE status='queued' ORDER BY id ASC LIMIT 1 FOR UPDATE");
            $job = $query->fetch();
            if (!$job) {
                $pdo->commit();
                $reply(['ok' => true, 'job' => null]);
            }
            $pdo->prepare("UPDATE ilayas_printer_queue SET status='printing',claimed_at=NOW(),attempt_count=attempt_count+1 WHERE id=? AND status='queued'")
                ->execute([(int)$job['id']]);
            $pdo->commit();

            $defaultPrinter = $job['job_kind'] === 'kot'
                ? $aghaPqSetting('kitchen_printer_name')
                : $aghaPqSetting('cashier_printer_name');

            $reply([
                'ok' => true,
                'job' => [
                    'id' => (int)$job['id'],
                    'kind' => $job['job_kind'],
                    'order_id' => (int)$job['order_id'],
                    'requested_at' => (string)($job['requested_at'] ?? ''),
                    'printer_name' => trim((string)$job['printer_name']) ?: $defaultPrinter,
                    'paper_width_mm' => (int)$job['paper_width_mm'],
                    'logo_base64' => (string)($job['logo_base64'] ?? ''),
                    'job' => json_decode((string)$job['job_payload'], true),
                ],
            ]);
        } catch (Throwable $error) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            $reply(['ok' => false, 'error' => 'Could not claim the next print job.'], 500);
        }
    }

    if ($action === 'complete') {
        $jobId = (int)($_POST['job_id'] ?? $_GET['job_id'] ?? $jsonBody['job_id'] ?? 0);
        $result = (string)($_POST['result'] ?? $_GET['result'] ?? $jsonBody['result'] ?? 'failed');
        $printerName = trim((string)($_POST['printer_name'] ?? $jsonBody['printer_name'] ?? ''));
        $errorText = substr(trim((string)($_POST['error'] ?? $jsonBody['error'] ?? '')), 0, 1000);
        if (!$jobId || !in_array($result, ['printed', 'failed'], true)) {
            $reply(['ok' => false, 'error' => 'Invalid print completion.'], 422);
        }

        $pdo->beginTransaction();
        try {
            $query = $pdo->prepare("SELECT q.*,k.sent_at,o.status order_status FROM ilayas_printer_queue q LEFT JOIN ilayas_orders o ON o.id=q.order_id LEFT JOIN ilayas_kitchen_orders k ON k.order_id=q.order_id WHERE q.id=? FOR UPDATE");
            $query->execute([$jobId]);
            $job = $query->fetch();
            if (!$job) throw new RuntimeException('Print job not found.');

            if ($job['status'] === 'printed') {
                $pdo->commit();
                $reply(['ok' => true, 'already_printed' => true]);
            }

            if ($result === 'printed') {
                $pdo->prepare("UPDATE ilayas_printer_queue SET status='printed',printer_name=?,error_message='',completed_at=NOW() WHERE id=?")
                    ->execute([$printerName ?: $job['printer_name'], $jobId]);
                if (!empty($job['order_id']) && (int)$job['order_id'] > 0) {
                    if ($job['job_kind'] === 'kot') {
                        if ($job['order_status'] === 'Pending') {
                            $pdo->prepare("UPDATE ilayas_orders SET status='Confirmed' WHERE id=? AND status='Pending'")
                                ->execute([(int)$job['order_id']]);
                            try {
                                $pdo->prepare("INSERT INTO ilayas_order_audit(order_id,actor_id,event_key) VALUES(?,?,'status_Confirmed')")
                                    ->execute([(int)$job['order_id'], (int)$job['requested_by']]);
                            } catch (Throwable $ignore) {}
                        }
                        if (!$job['sent_at']) {
                            $pdo->prepare("UPDATE ilayas_kitchen_orders SET status='New',sent_at=NOW() WHERE order_id=?")
                                ->execute([(int)$job['order_id']]);
                            try {
                                $pdo->prepare("INSERT INTO ilayas_order_audit(order_id,actor_id,event_key,details) VALUES(?,?,'kot_sent',?)")
                                    ->execute([(int)$job['order_id'], (int)$job['requested_by'], json_encode(['printer_name' => $printerName ?: $job['printer_name'], 'remote' => true], JSON_THROW_ON_ERROR)]);
                            } catch (Throwable $ignore) {}
                        }
                        $event = 'kot_print';
                    } else {
                        $event = 'receipt_print';
                    }
                    try {
                        $pdo->prepare('INSERT INTO ilayas_order_audit(order_id,actor_id,event_key,details) VALUES(?,?,?,?)')
                            ->execute([(int)$job['order_id'], (int)$job['requested_by'], $event, json_encode(['printer_name' => $printerName ?: $job['printer_name'], 'remote' => true], JSON_THROW_ON_ERROR)]);
                    } catch (Throwable $ignore) {}
                }
            } else {
                $pdo->prepare("UPDATE ilayas_printer_queue SET status='failed',error_message=?,completed_at=NOW() WHERE id=?")
                    ->execute([$errorText ?: 'Printer rejected the job.', $jobId]);
            }
            $pdo->commit();
            $reply(['ok' => true]);
        } catch (Throwable $error) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            $reply(['ok' => false, 'error' => 'Could not save print result.'], 409);
        }
    }

    if ($action === 'clear_pending') {
        $stmt = $pdo->prepare("UPDATE ilayas_printer_queue SET status='failed',error_message='Cleared by cashier',completed_at=NOW() WHERE status IN ('queued','printing')");
        $stmt->execute();
        $cleared = $stmt->rowCount();
        $latestId = (int)$pdo->query("SELECT COALESCE(MAX(id), 0) FROM ilayas_orders")->fetchColumn();
        agha_write_print_cursor($pdo, $latestId);
        $reply(['ok' => true, 'cleared' => $cleared, 'cursor_order_id' => $latestId]);
    }

    if ($action === 'sync_cursor') {
        $latestId = (int)$pdo->query("SELECT COALESCE(MAX(id), 0) FROM ilayas_orders")->fetchColumn();
        agha_write_print_cursor($pdo, $latestId);
        $reply(['ok' => true, 'cursor_order_id' => $latestId]);
    }

    if ($action === 'mobile_enqueue' || $action === 'waiter_enqueue' || $action === 'manager_enqueue' || $action === 'reprint') {
        $orderId = (int)($_POST['order_id'] ?? $_GET['order_id'] ?? $jsonBody['order_id'] ?? 0);
        $kind = (string)($_POST['kind'] ?? $_GET['kind'] ?? $jsonBody['kind'] ?? 'both');
        $waiterName = trim((string)($_POST['waiter_name'] ?? $jsonBody['waiter_name'] ?? $_POST['sent_by'] ?? $jsonBody['sent_by'] ?? ''));
        $paperW = (int)($_POST['paper_width_mm'] ?? $_GET['paper_width_mm'] ?? $jsonBody['paper_width_mm'] ?? 0);
        $customPayloadVal = $_POST['custom_payload'] ?? $jsonBody['custom_payload'] ?? '';
        $customPayloadRaw = is_array($customPayloadVal)
            ? (string)json_encode($customPayloadVal, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE)
            : trim((string)$customPayloadVal);
        $actorId = (int)($_POST['staff_id'] ?? $jsonBody['staff_id'] ?? $_POST['waiter_id'] ?? $jsonBody['waiter_id'] ?? $_POST['cashier_id'] ?? $jsonBody['cashier_id'] ?? $_POST['requested_by'] ?? $jsonBody['requested_by'] ?? 0);
        $forceDuplicate = ($action === 'reprint') || !empty($_POST['force']) || !empty($jsonBody['force']);
        if ($orderId < 1 || !in_array($kind, ['kot', 'receipt', 'both'], true)) {
            $reply(['ok' => false, 'error' => 'Invalid order_id or print kind.'], 422);
        }
        $queuedIds = agha_enqueue_order_print_jobs($pdo, $orderId, $kind, $actorId, $waiterName, $customPayloadRaw, $forceDuplicate, $paperW);
        $reply(['ok' => true, 'queued_ids' => $queuedIds, 'queue_id' => $queuedIds[0] ?? null]);
    }

    if ($action === 'print_report' || $action === 'custom_enqueue') {
        $title = trim((string)($_POST['title'] ?? $jsonBody['title'] ?? 'Z-REPORT'));
        $rawLines = $_POST['lines'] ?? $jsonBody['lines'] ?? [];
        if (is_string($rawLines)) {
            $dec = json_decode($rawLines, true);
            $rawLines = is_array($dec) ? $dec : [];
        }
        if (!is_array($rawLines) || !$rawLines) {
            $reply(['ok' => false, 'error' => 'Report lines are required.'], 422);
        }
        $normLines = [];
        foreach ($rawLines as $ln) {
            if (is_string($ln)) {
                $normLines[] = ['text' => $ln];
            } elseif (is_array($ln) && isset($ln['text'])) {
                $normLines[] = $ln;
            }
        }
        if (!$normLines) {
            $reply(['ok' => false, 'error' => 'No printable lines found.'], 422);
        }
        $actorId = (int)($_POST['staff_id'] ?? $jsonBody['staff_id'] ?? $_POST['requested_by'] ?? $jsonBody['requested_by'] ?? 0);
        $paperW = (int)($_POST['paper_width_mm'] ?? $jsonBody['paper_width_mm'] ?? 0);
        if ($paperW !== 58 && $paperW !== 80) {
            $paperW = ((int)$aghaPqSetting('paper_width_mm', '58') === 58) ? 58 : 80;
        }
        $printerName = $aghaPqSetting('cashier_printer_name');
        $payloadJson = json_encode(['title' => $title, 'lines' => $normLines], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
        $insRep = $pdo->prepare("INSERT INTO ilayas_printer_queue(order_id,requested_by,job_kind,printer_name,job_payload,paper_width_mm,status) VALUES(NULL,?,'receipt',?,?,?,'queued')");
        try {
            $insRep->execute([$actorId, $printerName, $payloadJson, $paperW]);
        } catch (Throwable $nullErr) {
            $insRep0 = $pdo->prepare("INSERT INTO ilayas_printer_queue(order_id,requested_by,job_kind,printer_name,job_payload,paper_width_mm,status) VALUES(0,?,'receipt',?,?,?,'queued')");
            $insRep0->execute([$actorId, $printerName, $payloadJson, $paperW]);
        }
        $reply(['ok' => true, 'queue_id' => (int)$pdo->lastInsertId()]);
    }

    if ($action === 'delete_job') {
        $jobId = (int)($_POST['job_id'] ?? $_GET['job_id'] ?? $jsonBody['job_id'] ?? 0);
        if ($jobId < 1) {
            $reply(['ok' => false, 'error' => 'Invalid job_id.'], 422);
        }
        $stmt = $pdo->prepare("DELETE FROM ilayas_printer_queue WHERE id=?");
        $stmt->execute([$jobId]);
        $reply(['ok' => true, 'deleted_id' => $jobId, 'deleted' => $stmt->rowCount()]);
    }

    if ($action === 'clear_all') {
        $deleted = (int)$pdo->exec("DELETE FROM ilayas_printer_queue");
        $latestId = (int)$pdo->query("SELECT COALESCE(MAX(id), 0) FROM ilayas_orders")->fetchColumn();
        agha_write_print_cursor($pdo, $latestId);
        $reply(['ok' => true, 'deleted' => $deleted, 'cursor_order_id' => $latestId]);
    }

    if ($action === 'retry_job') {
        $jobId = (int)($_POST['job_id'] ?? $_GET['job_id'] ?? $jsonBody['job_id'] ?? 0);
        if ($jobId < 1) {
            $reply(['ok' => false, 'error' => 'Invalid job_id.'], 422);
        }
        $stmt = $pdo->prepare("UPDATE ilayas_printer_queue SET status='queued',error_message='',claimed_at=NULL,completed_at=NULL WHERE id=?");
        $stmt->execute([$jobId]);
        $reply(['ok' => true, 'job_id' => $jobId, 'requeued' => $stmt->rowCount()]);
    }

    if ($action === 'retry_pending') {
        $stmt = $pdo->prepare(
            "UPDATE ilayas_printer_queue
             SET status='queued',error_message='',claimed_at=NULL,completed_at=NULL
             WHERE status='printing'
                OR (status='failed' AND requested_at >= DATE_SUB(NOW(), INTERVAL 12 HOUR) AND (error_message IS NULL OR error_message NOT LIKE 'Cleared by%' AND error_message NOT LIKE 'Skipped:%'))"
        );
        $stmt->execute();
        $reply(['ok' => true, 'requeued' => $stmt->rowCount()]);
    }

    if ($action === 'job_status') {
        $queueId = (int)($_GET['queue_id'] ?? $_POST['queue_id'] ?? $jsonBody['queue_id'] ?? 0);
        if ($queueId < 1) $reply(['ok' => false, 'error' => 'Invalid queue_id.'], 422);
        $st = $pdo->prepare('SELECT id,order_id,job_kind,printer_name,status,error_message,completed_at FROM ilayas_printer_queue WHERE id=?');
        $st->execute([$queueId]);
        $row = $st->fetch();
        if (!$row) $reply(['ok' => false, 'error' => 'Print job not found.'], 404);
        $reply(['ok' => true, 'job' => $row]);
    }

    if ($action === 'list') {
        $qSql = "SELECT q.id,q.order_id,COALESCE(o.order_number, 'Z-REPORT') AS order_number,q.job_kind,q.printer_name,q.paper_width_mm,q.job_payload,q.status,q.error_message,q.requested_at,q.completed_at,
                 CASE
                   WHEN q.order_id IS NULL OR q.order_id = 0 THEN 'POS'
                   WHEN o.waiter_id IS NOT NULL AND o.waiter_id > 0 THEN 'WAITER'
                   WHEN o.cashier_id IS NOT NULL AND o.cashier_id > 0 THEN 'POS'
                   WHEN o.notes LIKE '[WHATSAPP]%' THEN 'WHATSAPP'
                   ELSE COALESCE(NULLIF(o.source,''), 'WEB')
                 END AS source,
                 COALESCE(
                   NULLIF(req.username,''),
                   NULLIF(w.username,''),
                   NULLIF(ca.username,''),
                   CASE
                     WHEN (o.waiter_id IS NULL OR o.waiter_id=0) AND (o.cashier_id IS NULL OR o.cashier_id=0) AND o.id IS NOT NULL THEN
                       CASE WHEN o.notes LIKE '[WHATSAPP]%' THEN 'WhatsApp' ELSE 'Online / Web' END
                     ELSE 'POS Counter'
                   END
                 ) AS sent_by
                 FROM ilayas_printer_queue q
                 LEFT JOIN ilayas_orders o ON o.id=q.order_id
                 LEFT JOIN ilayas_admins req ON req.id=q.requested_by
                 LEFT JOIN ilayas_admins w ON w.id=o.waiter_id
                 LEFT JOIN ilayas_admins ca ON ca.id=o.cashier_id
                 ORDER BY q.id DESC LIMIT 60";
        try {
            $rows = $pdo->query($qSql)->fetchAll();
        } catch (Throwable $e) {
            $rows = $pdo->query("SELECT q.id,q.order_id,COALESCE(o.order_number, 'Z-REPORT') AS order_number,q.job_kind,q.printer_name,q.paper_width_mm,q.job_payload,q.status,q.error_message,q.requested_at,q.completed_at,COALESCE(NULLIF(req.username,''), 'POS Counter') AS sent_by FROM ilayas_printer_queue q LEFT JOIN ilayas_orders o ON o.id=q.order_id LEFT JOIN ilayas_admins req ON req.id=q.requested_by ORDER BY q.id DESC LIMIT 60")->fetchAll();
        }
        $reply(['ok' => true, 'jobs' => $rows, 'cursor_order_id' => agha_read_print_cursor($pdo)]);
    }

    $reply(['ok' => false, 'error' => 'Unknown printer action.'], 422);
}

// 2) Waiter Phone browser session flow
if (!in_array($action, ['enqueue', 'status'], true)) {
    if (in_array($action, ['claim', 'complete', 'clear_pending', 'sync_cursor', 'retry_job', 'retry_pending', 'mobile_enqueue', 'waiter_enqueue', 'manager_enqueue', 'reprint', 'print_report', 'custom_enqueue', 'delete_job', 'clear_all', 'job_status', 'list'], true)) {
        $reply(['ok' => false, 'error' => 'Invalid or missing X-Printer-Token.'], 403);
    }
    $reply(['ok' => false, 'error' => 'Printer helper connection was rejected.'], 403);
}
csrf_check();
$user = require_staff(['Waiter', 'Cashier', 'Manager', 'Super Admin']);
if ($action === 'status') {
    $queueId = filter_input(INPUT_POST, 'queue_id', FILTER_VALIDATE_INT) ?: 0;
    $statusQuery = db()->prepare('SELECT status,printer_name,error_message FROM ilayas_printer_queue WHERE id=? AND requested_by=?');
    $statusQuery->execute([$queueId, (int)$user['id']]);
    $queueState = $statusQuery->fetch();
    if (!$queueState) $reply(['ok' => false, 'error' => 'Print request not found.'], 404);
    $reply(['ok' => true, 'status' => $queueState['status'], 'printer_name' => $queueState['printer_name'], 'error' => $queueState['error_message']]);
}

$orderId = filter_input(INPUT_POST, 'order_id', FILTER_VALIDATE_INT) ?: 0;
$kind = (string)($_POST['kind'] ?? '');
if (!$orderId || !in_array($kind, ['kot', 'receipt'], true)) {
    $reply(['ok' => false, 'error' => 'Invalid order or print type.'], 422);
}
$payload = json_decode((string)($_POST['payload'] ?? ''), true);
if (!is_array($payload) || !is_array($payload['job'] ?? null) || !is_array($payload['job']['lines'] ?? null)) {
    $reply(['ok' => false, 'error' => 'The print ticket is invalid.'], 422);
}
$serialized = json_encode($payload['job'], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
$logo = (string)($payload['logo_base64'] ?? '');
$printerSetting = $kind === 'kot' ? 'kitchen_printer_name' : 'cashier_printer_name';
$insert = db()->prepare("INSERT INTO ilayas_printer_queue(order_id,requested_by,job_kind,printer_name,job_payload,logo_base64,paper_width_mm,status) VALUES(?,?,?,?,?,?,80,'queued')");
$insert->execute([$orderId, (int)$user['id'], $kind, $aghaPqSetting($printerSetting), $serialized, $logo ?: null]);
$reply(['ok' => true, 'queue_id' => (int)db()->lastInsertId(), 'message' => 'Sent to the cashier printer queue.']);
`;
}

export function buildPosDesktopPhp(): string {
  return `<?php
declare(strict_types=1);
date_default_timezone_set('Asia/Karachi');

@ini_set('display_errors', '0');
$GLOBALS['__agha_pos_sent'] = false;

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
    $GLOBALS['__agha_pos_sent'] = true;
    http_response_code(204);
    exit;
}

$reply = static function (array $data, int $status = 200) use ($aghaCors): void {
    $GLOBALS['__agha_pos_sent'] = true;
    while (ob_get_level() > 0) {
        @ob_end_clean();
    }
    $aghaCors();
    http_response_code($status);
    $encoded = json_encode($data, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    if ($encoded === false) {
        $encoded = json_encode(['ok' => false, 'error' => 'JSON encode error: ' . json_last_error_msg()]);
    }
    echo $encoded;
    exit;
};

register_shutdown_function(static function () use ($aghaCors): void {
    if (!empty($GLOBALS['__agha_pos_sent'])) return;
    $err = error_get_last();
    while (ob_get_level() > 0) {
        @ob_end_clean();
    }
    $aghaCors();
    http_response_code(500);
    echo json_encode([
        'ok' => false,
        'error' => $err ? ($err['message'] . ' in ' . basename((string)$err['file']) . ':' . $err['line']) : 'pos-desktop.php exited unexpectedly.',
    ], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
});

ob_start();
$bootstrapPath = dirname(__DIR__, 2) . '/includes/bootstrap.php';
if (is_file($bootstrapPath)) {
    require $bootstrapPath;
} else {
    require dirname(__DIR__, 2) . '/includes/db.php';
}
if (ob_get_level() > 0) {
    @ob_end_clean();
}

$pdo = db();
$raw = file_get_contents('php://input');
$jsonBody = is_string($raw) && $raw !== '' ? json_decode($raw, true) : null;
$input = is_array($jsonBody) ? $jsonBody : $_POST;
$action = (string)($_GET['action'] ?? $input['action'] ?? 'bootstrap');

$readSetting = static function (string $key, string $default = '') use ($pdo): string {
    try {
        $st = $pdo->prepare('SELECT setting_value FROM ilayas_settings WHERE setting_key=? LIMIT 1');
        $st->execute([$key]);
        $v = $st->fetchColumn();
        if ($v !== false && trim((string)$v) !== '') return trim((string)$v);
    } catch (Throwable $ignore) {}
    if (function_exists('setting')) {
        $v = trim((string)setting($key, $default));
        if ($v !== '') return $v;
    }
    if (function_exists('agha_setting')) {
        $v = trim((string)agha_setting($key, $default));
        if ($v !== '') return $v;
    }
    return $default;
};

// Authenticate Agha POS Desktop, Waiter & Manager App using X-Printer-Token, Bearer, query/body token, or active staff session
$authHeader = (string)($_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '');
$bearerToken = stripos($authHeader, 'Bearer ') === 0 ? trim(substr($authHeader, 7)) : '';
$providedToken = trim((string)(
    $_SERVER['HTTP_X_PRINTER_TOKEN']
    ?? $_SERVER['REDIRECT_HTTP_X_PRINTER_TOKEN']
    ?? $bearerToken
    ?: ($_GET['token'] ?? $input['token'] ?? '')
));
$bridgeToken = $readSetting('cashier_printer_bridge_token');
$sessionStaff = function_exists('staff_user') ? staff_user() : null;
if (!$sessionStaff && ($providedToken === '' || $bridgeToken === '' || !hash_equals($bridgeToken, $providedToken))) {
    $reply(['ok' => false, 'error' => 'Invalid or missing X-Printer-Token.'], 403);
}

$aghaDetectOrigin = static function (): string {
    $host = (string)($_SERVER['HTTP_HOST'] ?? 'agha.pizza');
    $isHttps = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || strtolower((string)($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https'
        || stripos((string)($_SERVER['HTTP_CF_VISITOR'] ?? ''), 'https') !== false
        || (int)($_SERVER['SERVER_PORT'] ?? 0) === 443
        || stripos($host, 'agha.pizza') !== false;
    return ($isHttps ? 'https' : 'http') . '://' . $host;
};

$aghaResolveMenuAsset = static function (string $rawImg, array $candidateDirs) use ($aghaDetectOrigin): string {
    $rawImg = trim($rawImg);
    if ($rawImg === '' || strtolower(substr($rawImg, -4)) === '.svg') {
        return '';
    }
    if (preg_match('#^(https?:)?//#i', $rawImg) || strpos($rawImg, 'data:') === 0) {
        return $rawImg;
    }
    $clean = ltrim($rawImg, '/');
    if (strpos($clean, '/') === false) {
        $root = dirname(__DIR__, 2);
        foreach ($candidateDirs as $dir) {
            $rel = trim($dir, '/') . '/' . $clean;
            if (is_file($root . '/' . $rel)) {
                $clean = $rel;
                break;
            }
        }
    }
    return $aghaDetectOrigin() . '/' . $clean;
};

$aghaReadBranchLocation = static function () use ($readSetting): array {
    $latStr = $readSetting('restaurant_lat');
    $lngStr = $readSetting('restaurant_lng');
    $addr = $readSetting('restaurant_address');
    $mode = $readSetting('restaurant_location_mode');
    $updatedAt = $readSetting('restaurant_location_updated_at');
    $lat = is_numeric($latStr) ? (float)$latStr : 25.0219;
    $lng = is_numeric($lngStr) ? (float)$lngStr : 66.8981;
    if (abs($lat) > 90 || abs($lng) > 180 || ($lat == 0.0 && $lng == 0.0)) {
        $lat = 25.0219;
        $lng = 66.8981;
    }
    return [
        'latitude' => $lat,
        'longitude' => $lng,
        'address' => $addr !== '' ? $addr : 'Main RCD Road, Near Lucky Medical, Hub Chowki',
        'mode' => $mode !== '' ? $mode : 'default',
        'updated_at' => $updatedAt !== '' ? $updatedAt : null,
    ];
};

$aghaUniqueOrderNumber = static function (PDO $pdo): string {
    $prefix = 'AGH-' . date('ymd') . '-';
    $count = (int)$pdo->query("SELECT COUNT(*) FROM ilayas_orders WHERE DATE(created_at) = CURRENT_DATE")->fetchColumn();
    $seq = max(1, $count + 1);
    $chk = $pdo->prepare('SELECT 1 FROM ilayas_orders WHERE order_number = ? LIMIT 1');
    for ($i = 0; $i < 50; $i++) {
        $candidate = $prefix . str_pad((string)($seq + $i), 3, '0', STR_PAD_LEFT);
        $chk->execute([$candidate]);
        if ($chk->fetchColumn() === false) {
            return $candidate;
        }
    }
    return $prefix . date('His') . '-' . random_int(10, 99);
};

if (!function_exists('agha_enqueue_order_print_jobs')) {
    function agha_enqueue_order_print_jobs(
        PDO $pdo,
        int $orderId,
        string $kind,
        int $actorId,
        string $waiterOverride = '',
        string $customPayloadRaw = '',
        bool $allowDuplicate = false,
        int $paperWidthOverride = 0
    ): array {
        $oStmt = $pdo->prepare(
            "SELECT o.*, t.table_number, c.name customer_name, c.phone,
                    w.username waiter_name, ca.username cashier_name, rd.display_name rider_name
             FROM ilayas_orders o
             LEFT JOIN ilayas_tables t ON t.id=o.table_id
             LEFT JOIN ilayas_customers c ON c.id=o.customer_id
             LEFT JOIN ilayas_admins w ON w.id=o.waiter_id
             LEFT JOIN ilayas_admins ca ON ca.id=o.cashier_id
             LEFT JOIN ilayas_riders rd ON rd.id=o.rider_id
             WHERE o.id=?"
        );
        $oStmt->execute([$orderId]);
        $order = $oStmt->fetch();
        if (!$order) return [];

        $collectedBy = trim((string)($order['collected_by'] ?? ''));
        if ($collectedBy === '' && !empty($order['collected_by_id'])) {
            try {
                $cbQ = $pdo->prepare('SELECT username FROM ilayas_admins WHERE id=? LIMIT 1');
                $cbQ->execute([(int)$order['collected_by_id']]);
                $cbName = $cbQ->fetchColumn();
                if ($cbName !== false) $collectedBy = trim((string)$cbName);
            } catch (Throwable $ignore) {}
        }
        if ($collectedBy === '' && (string)($order['payment_status'] ?? '') === 'Paid') {
            try {
                $pQ = $pdo->prepare('SELECT a.username FROM ilayas_payments p LEFT JOIN ilayas_admins a ON a.id=p.received_by WHERE p.order_id=? ORDER BY p.id DESC LIMIT 1');
                $pQ->execute([$orderId]);
                $pName = $pQ->fetchColumn();
                if ($pName !== false) $collectedBy = trim((string)$pName);
            } catch (Throwable $ignore) {}
            if ($collectedBy === '') {
                $collectedBy = trim((string)($order['cashier_name'] ?? ''));
            }
        }

        $iStmt = $pdo->prepare(
            "SELECT i.item_name, i.size_name, i.quantity, i.unit_price, i.line_total, i.notes,
                    COALESCE(cat.name, CASE WHEN i.product_id IS NULL THEN 'DEALS' ELSE 'ITEMS' END) AS category_name
             FROM ilayas_order_items i
             LEFT JOIN ilayas_products p ON p.id=i.product_id
             LEFT JOIN ilayas_categories cat ON cat.id=p.category_id
             WHERE i.order_id=?
             ORDER BY cat.sort_order, cat.name, i.id"
        );
        $iStmt->execute([$orderId]);
        $items = $iStmt->fetchAll();
        if (!$items) return [];

        $readSettingFn = static function (string $key, string $default = '') use ($pdo): string {
            try {
                $st = $pdo->prepare('SELECT setting_value FROM ilayas_settings WHERE setting_key=? LIMIT 1');
                $st->execute([$key]);
                $v = $st->fetchColumn();
                if ($v !== false && trim((string)$v) !== '') return trim((string)$v);
            } catch (Throwable $ignore) {}
            if (function_exists('setting')) return trim((string)setting($key, $default)) ?: $default;
            if (function_exists('agha_setting')) return trim((string)agha_setting($key, $default)) ?: $default;
            return $default;
        };

        $rawPaperW = $paperWidthOverride > 0 ? (string)$paperWidthOverride : $readSettingFn('paper_width_mm', '80');
        $paperWidthMm = ((int)$rawPaperW === 58) ? 58 : 80;
        $W = $paperWidthMm <= 60 ? 30 : 42;
        $center = static fn(string $s) => strlen($s) >= $W ? $s : str_repeat(' ', intdiv($W - strlen($s), 2)) . $s;
        $lr = static function (string $l, string $r) use ($W): string {
            $maxL = max(8, $W - strlen($r) - 1);
            $l = substr($l, 0, $maxL);
            return $l . str_repeat(' ', max(1, $W - strlen($l) - strlen($r))) . $r;
        };
        $kv = static fn(string $k, string $v) => str_pad($k, $paperWidthMm <= 60 ? 11 : 13, ' ') . $v;
        $nameColW = $paperWidthMm <= 60 ? 12 : 19;
        $row4 = static function (string $a, string $b, string $c, string $d) use ($nameColW, $paperWidthMm): string {
            return str_pad(substr($a, 0, $nameColW), $nameColW, ' ')
                . str_pad($b, 4, ' ', STR_PAD_LEFT)
                . str_pad($c, $paperWidthMm <= 60 ? 6 : 8, ' ', STR_PAD_LEFT)
                . str_pad($d, $paperWidthMm <= 60 ? 8 : 11, ' ', STR_PAD_LEFT);
        };

        $isOnlineSource = (empty($order['waiter_id']) && empty($order['cashier_id']))
            || stripos((string)($order['source'] ?? ''), 'WEB') !== false
            || stripos((string)($order['source'] ?? ''), 'MOBILE') !== false
            || stripos((string)($order['notes'] ?? ''), '[WHATSAPP]') === 0;
        $waiter = !$isOnlineSource
            ? ($waiterOverride !== '' ? $waiterOverride : trim((string)($order['waiter_name'] ?? '')))
            : '';
        $cashierLabel = strtoupper(trim((string)($order['cashier_name'] ?? '')) ?: 'CASHIER');
        $resolvedActorId = $actorId > 0
            ? $actorId
            : ((int)($order['waiter_id'] ?? 0) ?: (int)($order['cashier_id'] ?? 0));

        $rawOrdType = strtoupper(trim((string)($order['order_type'] ?? $order['service_type'] ?? '')));
        $hasDelivAddr = trim((string)($order['delivery_address'] ?? '')) !== '';
        $hasTable = !empty($order['table_id']) || !empty($order['table_number']);
        if (strpos($rawOrdType, 'DELIV') !== false) {
            $normType = 'DELIVERY';
        } elseif (strpos($rawOrdType, 'PICK') !== false || strpos($rawOrdType, 'TAKE') !== false) {
            $normType = 'PICKUP';
        } elseif (strpos($rawOrdType, 'DINE') !== false || $hasTable) {
            $normType = 'DINE_IN';
        } elseif ($hasDelivAddr || $isOnlineSource) {
            $normType = 'DELIVERY';
        } else {
            $normType = 'DINE_IN';
        }

        $tableLabel = $order['table_number'] ? 'Table ' . $order['table_number'] : 'Table 1';
        $svcKot = $normType === 'DINE_IN' ? 'DINE-IN' : ($normType === 'PICKUP' ? 'TAKEAWAY' : 'DELIVERY');
        $svcRec = $normType === 'DINE_IN' ? 'Dine-In ' . $tableLabel : ($normType === 'PICKUP' ? 'Takeaway' : 'Delivery');
        $nowPkt = (new DateTimeImmutable('now', new DateTimeZone('Asia/Karachi')))->format('d/m/Y g:i:sA');

        $ticketItems = array_map(static fn($it) => [
            'name' => (string)($it['item_name'] ?? ''),
            'size_name' => $it['size_name'] ? (string)$it['size_name'] : null,
            'category' => (string)($it['category_name'] ?? 'ITEMS'),
            'qty' => (float)($it['quantity'] ?? 1),
            'unit_price' => (float)($it['unit_price'] ?? 0),
            'line_total' => (float)($it['line_total'] ?? 0),
            'note' => trim((string)($it['notes'] ?? '')),
        ], $items);

        $ids = [];
        $targets = $kind === 'both' ? ['kot', 'receipt'] : [$kind];
        $dupCheck = $pdo->prepare(
            "SELECT id FROM ilayas_printer_queue WHERE order_id=? AND job_kind=? AND status IN ('queued','printing','printed') LIMIT 1"
        );
        $ins = $pdo->prepare(
            "INSERT INTO ilayas_printer_queue(order_id,requested_by,job_kind,printer_name,job_payload,paper_width_mm,status)
             VALUES(?,?,?,?,?,?,'queued')"
        );

        foreach ($targets as $t) {
            if (!$allowDuplicate) {
                $dupCheck->execute([$orderId, $t]);
                $existingId = $dupCheck->fetchColumn();
                if ($existingId !== false) {
                    $ids[] = (int)$existingId;
                    continue;
                }
            }
            $cntStmt = $pdo->prepare("SELECT COUNT(*) FROM ilayas_printer_queue WHERE order_id=? AND job_kind=?");
            $cntStmt->execute([$orderId, $t]);
            $printCount = (int)$cntStmt->fetchColumn() + 1;

            $payloadJson = '';
            if ($kind !== 'both' && $customPayloadRaw !== '') {
                $decoded = json_decode($customPayloadRaw, true);
                if (is_array($decoded) && is_array($decoded['lines'] ?? null)) {
                    $payloadJson = json_encode($decoded, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
                }
            }

            if ($payloadJson === '') {
                $lines = [];
                if ($t === 'kot') {
                    $lines[] = ['text' => '+' . str_repeat('-', $W - 2) . '+', 'size' => 10];
                    $lines[] = ['text' => '|' . str_pad('KOT', $W - 2, ' ', STR_PAD_BOTH) . '|', 'bold' => true, 'size' => 14];
                    $lines[] = ['text' => '+' . str_repeat('-', $W - 2) . '+', 'size' => 10];
                    $lines[] = ['text' => $center($svcKot), 'bold' => true, 'size' => 12];
                    $lines[] = ['text' => str_repeat('-', $W)];
                    $lines[] = ['text' => $lr('Order #', (string)$order['order_number']), 'bold' => true];
                    $lines[] = ['text' => $lr('Cashier', $cashierLabel), 'bold' => true];
                    if ($normType === 'DINE_IN') {
                        $lines[] = ['text' => $lr('Table #', $tableLabel), 'bold' => true];
                    }
                    if ($waiter !== '') {
                        $lines[] = ['text' => $lr('Waiter', strtoupper($waiter)), 'bold' => true];
                    }
                    if ($normType === 'DELIVERY' && !empty($order['rider_name'])) {
                        $lines[] = ['text' => $lr('Rider', (string)$order['rider_name']), 'bold' => true];
                    }
                    $lines[] = ['text' => $lr('Persons', (string)((int)($order['party_size'] ?? 0))), 'bold' => true];
                    $lines[] = ['text' => $lr('Service Type', $svcKot), 'bold' => true];
                    $lines[] = ['text' => str_repeat('.', $W)];

                    $lastCat = null;
                    foreach ($items as $it) {
                        $cat = strtoupper((string)$it['category_name']);
                        if ($cat !== $lastCat) {
                            $lines[] = ['text' => $center($cat), 'bold' => true, 'size' => 11];
                            $lines[] = ['text' => str_repeat('-', $W)];
                            $lines[] = ['text' => $lr('Item Name', 'Qty'), 'bold' => true];
                            $lines[] = ['text' => str_repeat('-', $W)];
                            $lastCat = $cat;
                        }
                        $label = strtoupper((string)$it['item_name'] . ($it['size_name'] ? ' (' . $it['size_name'] . ')' : ''));
                        $lines[] = ['text' => $lr($label, number_format((float)$it['quantity'], 2)), 'bold' => true, 'size' => 11];
                        if (!empty($it['notes'])) {
                            $lines[] = ['text' => '  NOTE: ' . $it['notes'], 'bold' => true, 'size' => 9];
                        }
                    }
                    $lines[] = ['text' => str_repeat('-', $W)];
                    $lines[] = ['text' => $lr($nowPkt, 'Print Count:' . $printCount), 'size' => 9];
                } else {
                    $totalQty = 0;
                    foreach ($items as $it) { $totalQty += (int)$it['quantity']; }

                    $lines[] = ['text' => $center('AGHA PIZZA'), 'bold' => true, 'size' => 14];
                    $lines[] = ['text' => $center('Main RCD Road, Near Lucky Medical, Hub'), 'size' => 9];
                    $lines[] = ['text' => $center('085-3371312 / 085-3371313'), 'size' => 9];
                    $lines[] = ['text' => $center('Receipt'), 'bold' => true, 'size' => 13];
                    $lines[] = ['text' => str_repeat('-', $W)];
                    $lines[] = ['text' => $kv('Receipt #', (string)$order['order_number'])];
                    $lines[] = ['text' => $kv('Date:', $nowPkt)];
                    $lines[] = ['text' => $kv('Cashier:', $cashierLabel)];
                    if ($waiter !== '') {
                        $lines[] = ['text' => $kv('Waiter:', strtoupper($waiter))];
                    }
                    $lines[] = ['text' => $kv('Service Type:', $svcRec)];
                    if (!empty($order['rider_name'])) {
                        $lines[] = ['text' => $kv('Rider:', (string)$order['rider_name'])];
                    }
                    if ($collectedBy !== '') {
                        $lines[] = ['text' => $kv('Paid By:', strtoupper($collectedBy))];
                    }
                    $lines[] = ['text' => $kv('Customer:', (string)($order['customer_name'] ?: 'WALK-IN'))];
                    if (!empty($order['phone'])) $lines[] = ['text' => $kv('Phone:', (string)$order['phone'])];
                    if ($normType === 'DELIVERY' && !empty($order['delivery_address'])) {
                        $lines[] = ['text' => 'Address: ' . $order['delivery_address'], 'size' => 9];
                    }
                    $lines[] = ['text' => str_repeat('-', $W)];
                    $lines[] = ['text' => $row4('Item Name', 'Qty', 'Price', 'Amount'), 'bold' => true];
                    $lines[] = ['text' => str_repeat('-', $W)];
                    foreach ($items as $it) {
                        $label = strtoupper((string)$it['item_name'] . ($it['size_name'] ? ' (' . $it['size_name'] . ')' : ''));
                        $lines[] = ['text' => $row4($label, (string)(int)$it['quantity'], number_format((float)$it['unit_price'], 0), number_format((float)$it['line_total'], 0))];
                        if (strlen($label) > $nameColW) {
                            $lines[] = ['text' => trim(substr($label, $nameColW))];
                        }
                        if (!empty($it['notes'])) {
                            $lines[] = ['text' => '  NOTE: ' . $it['notes'], 'size' => 9];
                        }
                    }
                    $lines[] = ['text' => str_repeat('-', $W)];
                    $lines[] = ['text' => $lr('Total Items ' . number_format($totalQty, 2), number_format((float)($order['subtotal'] ?? $order['grand_total']), 2)), 'bold' => true, 'size' => 11];
                    if ((float)($order['discount'] ?? 0) > 0) {
                        $lines[] = ['text' => $lr('Discount', '-' . number_format((float)$order['discount'], 2)), 'size' => 10];
                    }
                    if ((float)($order['delivery_charge'] ?? 0) > 0) {
                        $lines[] = ['text' => $lr('Delivery', number_format((float)$order['delivery_charge'], 2)), 'size' => 10];
                    }
                    $lines[] = ['text' => str_repeat('-', $W)];
                    $lines[] = ['text' => $lr('Net Total', number_format((float)$order['grand_total'], 2)), 'bold' => true, 'size' => 12];
                    $lines[] = ['text' => str_repeat('-', $W)];
                    $lines[] = ['text' => $center('THANK YOU AND COME AGAIN'), 'bold' => true];
                    $lines[] = ['text' => $center('https://agha.pizza'), 'bold' => true];
                    $lines[] = ['text' => $center('WhatsApp: 0313-1030365'), 'bold' => true, 'size' => 9];
                    $lines[] = ['text' => str_repeat('-', $W)];
                    $lines[] = ['text' => $lr($nowPkt, 'SiyanTech'), 'size' => 9];
                    $lines[] = ['text' => $lr('Print Count: ' . $printCount, '+923098386362'), 'size' => 9];
                }

                $ticketStruct = [
                    'kind' => $t,
                    'order_number' => (string)$order['order_number'],
                    'created_at' => $nowPkt,
                    'service_type' => $normType,
                    'svc_kot' => $svcKot,
                    'svc_rec' => $svcRec,
                    'table_label' => $tableLabel,
                    'cashier_name' => $cashierLabel,
                    'waiter_name' => $waiter,
                    'rider_name' => (string)($order['rider_name'] ?? ''),
                    'collected_by' => $collectedBy,
                    'customer_name' => (string)($order['customer_name'] ?: 'WALK-IN'),
                    'customer_phone' => (string)($order['phone'] ?? ''),
                    'delivery_address' => (string)($order['delivery_address'] ?? ''),
                    'subtotal' => (float)($order['subtotal'] ?? $order['grand_total']),
                    'discount' => (float)($order['discount'] ?? 0),
                    'delivery_charge' => (float)($order['delivery_charge'] ?? 0),
                    'grand_total' => (float)$order['grand_total'],
                    'notes' => trim((string)($order['notes'] ?? '')),
                    'print_count' => $printCount,
                    'items' => $ticketItems,
                ];

                $payloadJson = json_encode([
                    'title' => strtoupper($t) . ' ' . $order['order_number'],
                    'lines' => $lines,
                    'ticket' => $ticketStruct,
                ], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
            }

            $printerName = $readSettingFn($t === 'kot' ? 'kitchen_printer_name' : 'cashier_printer_name');
            $ins->execute([$orderId, $resolvedActorId, $t, $printerName, $payloadJson, $paperWidthMm]);
            $ids[] = (int)$pdo->lastInsertId();
        }
        return $ids;
    }
}

$aghaIsShopOpen = static function (PDO $pdo) use ($readSetting): bool {
    $val = $readSetting('shop_is_open', '1');
    return $val !== '0';
};

$aghaLoadToppings = static function (PDO $pdo): array {
    $toppingBySize = [];
    try {
        foreach ($pdo->query("SELECT size_name, price FROM ilayas_product_toppings WHERE active=1 ORDER BY id") as $tp) {
            $toppingBySize[(string)$tp['size_name']] = (float)$tp['price'];
        }
    } catch (Throwable $e) {
    }
    return $toppingBySize;
};

$aghaLoadDeals = static function (PDO $pdo) use ($aghaResolveMenuAsset): array {
    $deals = [];
    try {
        try {
            $rawDeals = $pdo->query("SELECT * FROM ilayas_deals WHERE active=1 ORDER BY COALESCE(sort_order, 999), id")->fetchAll();
        } catch (Throwable $e1) {
            $rawDeals = $pdo->query("SELECT * FROM ilayas_deals WHERE active=1 ORDER BY id")->fetchAll();
        }
        $dealDirs = ['main/assets/images/deals', 'main/assets/images/products', 'uploads/menu', 'uploads'];
        foreach ($rawDeals as $rd) {
            $did = (int)($rd['id'] ?? 0);
            if ($did <= 0) continue;
            $name = trim((string)($rd['name'] ?? $rd['title'] ?? ''));
            if ($name === '') continue;
            $desc = trim((string)($rd['description'] ?? $rd['items'] ?? ''));
            $price = (float)($rd['price'] ?? $rd['base_price'] ?? 0);

            $rawImg = '';
            if (function_exists('menu_deal_image')) {
                $rawImg = trim((string)menu_deal_image($rd['image'] ?? null, (int)($rd['sort_order'] ?? 0), $name));
            }
            if ($rawImg === '') {
                $rawImg = trim((string)($rd['image_url'] ?? $rd['image'] ?? ''));
            }
            $rawImg = $aghaResolveMenuAsset($rawImg, $dealDirs);

            $pizzaCount = (int)($rd['pizza_count'] ?? 0);
            if ($pizzaCount <= 0 && function_exists('deal_pizza_count')) {
                $pizzaCount = (int)deal_pizza_count($desc);
            }
            if ($pizzaCount <= 0 && preg_match('/(\\d+)\\s*(?:x\\s*)?(?:small|medium|large|jumbo|regular|family|pan|thin)?\\s*pizzas?\\b/i', $name . ' ' . $desc, $pm)) {
                $pizzaCount = (int)$pm[1];
            } elseif ($pizzaCount <= 0 && stripos($name . ' ' . $desc, 'pizza') !== false) {
                $pizzaCount = 1;
            }

            $deals[] = [
                'id' => $did,
                'deal_id' => $did,
                'is_deal' => 1,
                'name' => $name,
                'title' => $name,
                'category' => 'Deals',
                'description' => $desc,
                'price' => $price,
                'base_price' => $price,
                'pizza_count' => $pizzaCount,
                'pizza_size' => trim((string)($rd['pizza_size'] ?? '')),
                'sort_order' => (int)($rd['sort_order'] ?? 0),
                'active' => (int)($rd['active'] ?? 1),
                'image' => $rawImg !== '' ? $rawImg : null,
                'image_url' => $rawImg !== '' ? $rawImg : null,
            ];
        }
    } catch (Throwable $e) {
        return [];
    }
    return $deals;
};

$aghaLoadMenuProducts = static function (PDO $pdo) use ($aghaDetectOrigin, $aghaResolveMenuAsset, $aghaLoadToppings): array {
    $sizesByProduct = [];
    try {
        foreach ($pdo->query("SELECT product_id, size_name, price FROM ilayas_product_sizes ORDER BY price") as $sz) {
            $sizesByProduct[(int)$sz['product_id']][] = [
                'sizeName' => (string)$sz['size_name'],
                'price' => (float)$sz['price'],
            ];
        }
    } catch (Throwable $e) {
    }

    $toppingBySize = $aghaLoadToppings($pdo);

    $catsById = [];
    try {
        foreach ($pdo->query("SELECT id, name, slug, sort_order FROM ilayas_categories WHERE active=1 ORDER BY sort_order, name") as $cat) {
            $catsById[(int)$cat['id']] = $cat;
        }
    } catch (Throwable $e) {
    }

    $products = [];
    try {
        // Match main/menu.php: use products() helper when available, otherwise query ilayas_products + ilayas_categories
        if (function_exists('products')) {
            $rawProducts = products();
        } else {
            $rawProducts = $pdo->query("SELECT p.*, COALESCE(c.name, 'Pizza') AS category_name, COALESCE(c.slug, 'food') AS category_slug FROM ilayas_products p LEFT JOIN ilayas_categories c ON c.id=p.category_id WHERE p.active=1 ORDER BY COALESCE(c.sort_order, 999), COALESCE(p.sort_order, 999), p.name")->fetchAll();
        }

        $origin = $aghaDetectOrigin();
        $allowedCatIcons = ['pizza', 'sandwich-burger', 'appetizers', 'pasta', 'tea', 'beverages'];
        $prodDirs = ['main/assets/images/products', 'uploads/menu', 'uploads'];

        foreach ($rawProducts as $rp) {
            $pid = (int)($rp['id'] ?? 0);
            if ($pid <= 0) continue;
            $cid = (int)($rp['category_id'] ?? 0);
            $catRow = $catsById[$cid] ?? null;
            $catName = (string)($catRow['name'] ?? $rp['category_name'] ?? $rp['category'] ?? 'Pizza');
            $catSlug = (string)($catRow['slug'] ?? $rp['category_slug'] ?? 'food');
            $iconSlug = in_array($catSlug, $allowedCatIcons, true) ? $catSlug : 'food';
            $fallbackUrl = $origin . '/main/assets/images/categories/' . $iconSlug . '.svg';

            $rawImg = '';
            if (function_exists('menu_product_image')) {
                $rawImg = trim((string)menu_product_image($rp['image'] ?? null, (string)($rp['name'] ?? '')));
            }
            if ($rawImg === '') {
                $rawImg = trim((string)($rp['image_url'] ?? $rp['image'] ?? ''));
            }
            $rawImg = $aghaResolveMenuAsset($rawImg, $prodDirs);

            $desc = '';
            if (function_exists('product_description')) {
                $desc = trim((string)product_description($rp));
            } elseif (!empty($rp['description'])) {
                $desc = trim((string)$rp['description']);
            }

            $isPizza = (int)($rp['is_pizza'] ?? 0) === 1;
            $products[] = [
                'id' => $pid,
                'name' => (string)($rp['name'] ?? ''),
                'category' => $catName,
                'category_slug' => $catSlug,
                'description' => $desc,
                'is_pizza' => $isPizza ? 1 : 0,
                'base_price' => (float)($rp['base_price'] ?? $rp['price'] ?? 0),
                'image' => $rawImg !== '' ? $rawImg : null,
                'image_url' => $rawImg !== '' ? $rawImg : null,
                'fallback_image' => $fallbackUrl,
                'sizes' => $sizesByProduct[$pid] ?? [],
                'topping_extra_by_size' => $isPizza ? $toppingBySize : (object)[],
            ];
        }
    } catch (Throwable $e) {
        return [];
    }
    return $products;
};

$aghaEnsure40Tables = static function (PDO $pdo): array {
    try {
        $existingCount = (int)$pdo->query("SELECT COUNT(*) FROM ilayas_tables")->fetchColumn();
        if ($existingCount < 40) {
            $existing = $pdo->query("SELECT table_number FROM ilayas_tables")->fetchAll(PDO::FETCH_COLUMN);
            $have = [];
            foreach ($existing as $tn) {
                $have[trim((string)$tn)] = true;
            }
            $insTbl = $pdo->prepare("INSERT INTO ilayas_tables (table_number, capacity) VALUES (?, 4)");
            for ($n = 1; $n <= 40; $n++) {
                $key = (string)$n;
                if (!isset($have[$key])) {
                    try {
                        $insTbl->execute([$key]);
                    } catch (Throwable $ignore) {
                    }
                }
            }
        }
        return $pdo->query("SELECT t.id,t.table_number,t.capacity,COUNT(CASE WHEN o.order_type='DINE_IN' AND o.status IN ('Pending','Confirmed') AND o.payment_status<>'Paid' THEN 1 END) AS active_tickets,COALESCE(SUM(CASE WHEN o.order_type='DINE_IN' AND o.status IN ('Pending','Confirmed') THEN o.party_size ELSE 0 END),0) AS active_guests,MAX(CASE WHEN o.order_type='DINE_IN' AND o.status IN ('Pending','Confirmed') THEN o.created_at END) AS latest_ticket_at FROM ilayas_tables t LEFT JOIN ilayas_orders o ON o.table_id=t.id AND DATE(o.created_at)=CURRENT_DATE GROUP BY t.id,t.table_number,t.capacity ORDER BY CAST(t.table_number AS UNSIGNED), t.table_number")->fetchAll();
    } catch (Throwable $e) {
        try {
            return $pdo->query("SELECT t.id,t.table_number,t.capacity,COUNT(CASE WHEN o.order_type='DINE_IN' AND o.status IN ('Pending','Confirmed') AND o.payment_status<>'Paid' THEN 1 END) AS active_tickets FROM ilayas_tables t LEFT JOIN ilayas_orders o ON o.table_id=t.id AND DATE(o.created_at)=CURRENT_DATE GROUP BY t.id,t.table_number,t.capacity ORDER BY CAST(t.table_number AS UNSIGNED), t.table_number")->fetchAll();
        } catch (Throwable $e2) {
            $fallback = [];
            for ($n = 1; $n <= 40; $n++) {
                $fallback[] = ['id' => $n, 'table_number' => (string)$n, 'capacity' => 4, 'active_tickets' => 0];
            }
            return $fallback;
        }
    }
};

$aghaFetchRecentOrders = static function (PDO $pdo, int $limit = 120, int $singleOrderId = 0): array {
    $safeLimit = max(1, min(250, $limit));
    $whereClause = $singleOrderId > 0 ? 'o.id=' . $singleOrderId : "o.status<>'Cancelled'";
    $orders = [];
    try {
        $orders = $pdo->query(
            "SELECT o.*,t.table_number,c.name AS customer_name,c.phone AS customer_phone,w.username AS waiter_name,ca.username AS cashier_name,r.display_name AS rider_name,k.sent_at,
                    lp.received_by AS payment_received_by_id,cb.username AS payment_received_by_name,
                    CASE
                      WHEN o.waiter_id IS NOT NULL AND o.waiter_id > 0 THEN 'WAITER'
                      WHEN o.cashier_id IS NOT NULL AND o.cashier_id > 0 THEN 'POS'
                      WHEN o.notes LIKE '[WHATSAPP]%' THEN 'WHATSAPP'
                      ELSE 'WEB'
                    END AS derived_source
             FROM ilayas_orders o
             LEFT JOIN ilayas_tables t ON t.id=o.table_id
             LEFT JOIN ilayas_customers c ON c.id=o.customer_id
             LEFT JOIN ilayas_admins w ON w.id=o.waiter_id
             LEFT JOIN ilayas_admins ca ON ca.id=o.cashier_id
             LEFT JOIN ilayas_riders r ON r.id=o.rider_id
             LEFT JOIN (SELECT order_id, MAX(sent_at) AS sent_at FROM ilayas_kitchen_orders GROUP BY order_id) k ON k.order_id=o.id
             LEFT JOIN (SELECT order_id, MAX(received_by) AS received_by FROM ilayas_payments GROUP BY order_id) lp ON lp.order_id=o.id
             LEFT JOIN ilayas_admins cb ON cb.id=lp.received_by
             WHERE {$whereClause}
             ORDER BY o.id DESC
             LIMIT {$safeLimit}"
        )->fetchAll();
    } catch (Throwable $e) {
        try {
            $orders = $pdo->query(
                "SELECT o.*,t.table_number,c.name AS customer_name,c.phone AS customer_phone,w.username AS waiter_name,r.display_name AS rider_name
                 FROM ilayas_orders o
                 LEFT JOIN ilayas_tables t ON t.id=o.table_id
                 LEFT JOIN ilayas_customers c ON c.id=o.customer_id
                 LEFT JOIN ilayas_admins w ON w.id=o.waiter_id
                 LEFT JOIN ilayas_riders r ON r.id=o.rider_id
                 WHERE {$whereClause}
                 ORDER BY o.id DESC
                 LIMIT {$safeLimit}"
            )->fetchAll();
        } catch (Throwable $e2) {
            try {
                $orders = $pdo->query("SELECT * FROM ilayas_orders WHERE {$whereClause} ORDER BY id DESC LIMIT {$safeLimit}")->fetchAll();
            } catch (Throwable $e3) {
                $orders = [];
            }
        }
    }

    if ($orders) {
        $ids = array_values(array_unique(array_map(static fn($o) => (int)$o['id'], $orders)));
        $byOrder = [];
        if ($ids) {
            $marks = implode(',', array_fill(0, count($ids), '?'));
            try {
                $itemStmt = $pdo->prepare("SELECT i.order_id,i.product_id,i.item_name,i.size_name,i.quantity,i.unit_price,i.line_total,i.notes,COALESCE(cat.name, CASE WHEN i.product_id IS NULL THEN 'Deals' ELSE 'ITEMS' END) AS category_name FROM ilayas_order_items i LEFT JOIN ilayas_products p ON p.id=i.product_id LEFT JOIN ilayas_categories cat ON cat.id=p.category_id WHERE i.order_id IN ($marks) ORDER BY i.id");
                $itemStmt->execute($ids);
                foreach ($itemStmt->fetchAll() as $it) {
                    $byOrder[(int)$it['order_id']][] = $it;
                }
            } catch (Throwable $e) {
                try {
                    $itemStmt = $pdo->prepare("SELECT order_id,item_name,size_name,quantity,unit_price,line_total,notes FROM ilayas_order_items WHERE order_id IN ($marks) ORDER BY id");
                    $itemStmt->execute($ids);
                    foreach ($itemStmt->fetchAll() as $it) {
                        $byOrder[(int)$it['order_id']][] = $it;
                    }
                } catch (Throwable $ignore) {
                }
            }
        }
        $deduped = [];
        $seen = [];
        foreach ($orders as $ord) {
            $oid = (int)($ord['id'] ?? 0);
            if ($oid <= 0 || isset($seen[$oid])) continue;
            $seen[$oid] = true;
            $ord['items'] = $byOrder[$oid] ?? [];
            if (!empty($ord['waiter_id']) && (int)$ord['waiter_id'] > 0) {
                $ord['source'] = 'WAITER';
            } elseif (!empty($ord['cashier_id']) && (int)$ord['cashier_id'] > 0) {
                $ord['source'] = 'POS';
            } elseif (stripos((string)($ord['notes'] ?? ''), '[WHATSAPP]') === 0) {
                $ord['source'] = 'WHATSAPP';
            } else {
                $rawSrc = strtoupper(trim((string)($ord['source'] ?? '')));
                if ($rawSrc === '' || $rawSrc === 'UNKNOWN') {
                    $ord['source'] = $ord['derived_source'] ?? 'WEB';
                } elseif (strpos($rawSrc, 'WAITER') !== false) {
                    $ord['source'] = 'WAITER';
                } elseif (strpos($rawSrc, 'POS') !== false || strpos($rawSrc, 'CASHIER') !== false || strpos($rawSrc, 'COUNTER') !== false) {
                    $ord['source'] = 'POS';
                } elseif (strpos($rawSrc, 'WHATSAPP') !== false) {
                    $ord['source'] = 'WHATSAPP';
                } elseif (strpos($rawSrc, 'MOBILE') !== false || strpos($rawSrc, 'APP') !== false) {
                    $ord['source'] = 'MOBILE_APP';
                } else {
                    $ord['source'] = 'WEB';
                }
            }

            $isOnlineOrder = in_array($ord['source'], ['WEB', 'MOBILE_APP', 'WHATSAPP'], true);
            if ($isOnlineOrder) {
                $ord['waiter_name'] = null;
                $ord['waiter_id'] = null;
            }

            $rawOrdType = strtoupper(trim((string)($ord['order_type'] ?? $ord['service_type'] ?? '')));
            $hasDelivAddr = trim((string)($ord['delivery_address'] ?? '')) !== '';
            $hasTable = !empty($ord['table_id']) || trim((string)($ord['table_number'] ?? '')) !== '';
            if (strpos($rawOrdType, 'DELIV') !== false) {
                $ord['order_type'] = 'DELIVERY';
            } elseif (strpos($rawOrdType, 'PICK') !== false || strpos($rawOrdType, 'TAKE') !== false) {
                $ord['order_type'] = 'PICKUP';
            } elseif (strpos($rawOrdType, 'DINE') !== false || $hasTable) {
                $ord['order_type'] = 'DINE_IN';
            } elseif ($hasDelivAddr || $isOnlineOrder) {
                $ord['order_type'] = 'DELIVERY';
            } else {
                $ord['order_type'] = 'DINE_IN';
            }

            $existingCb = trim((string)($ord['collected_by'] ?? ''));
            if ($existingCb === '') {
                $existingCb = trim((string)($ord['payment_received_by_name'] ?? ''));
                if ($existingCb === '' && (string)($ord['payment_status'] ?? '') === 'Paid') {
                    $existingCb = trim((string)($ord['cashier_name'] ?? ''));
                }
            }
            $ord['collected_by'] = $existingCb !== '' ? $existingCb : null;
            if (empty($ord['collected_by_id']) && !empty($ord['payment_received_by_id'])) {
                $ord['collected_by_id'] = (int)$ord['payment_received_by_id'];
            }
            if ((empty($ord['delivery_lat']) || empty($ord['delivery_lng'])) && !empty($ord['notes'])) {
                if (preg_match('/\\[GPS:\\s*(-?\\d+(?:\\.\\d+)?)\\s*,\\s*(-?\\d+(?:\\.\\d+)?)\\]/i', (string)$ord['notes'], $gm)) {
                    $ord['delivery_lat'] = (float)$gm[1];
                    $ord['delivery_lng'] = (float)$gm[2];
                }
            }

            $deduped[] = $ord;
        }
        return $deduped;
    }
    return [];
};

if ($action === 'tables') {
    $reply([
        'ok' => true,
        'total_tables' => 40,
        'tables' => $aghaEnsure40Tables($pdo),
    ]);
}

if ($action === 'get_location') {
    $reply([
        'ok' => true,
        'location' => $aghaReadBranchLocation(),
    ]);
}

if ($action === 'save_location' || $action === 'set_location' || $action === 'update_location') {
    $lat = (float)($input['latitude'] ?? $input['lat'] ?? 0);
    $lng = (float)($input['longitude'] ?? $input['lng'] ?? 0);
    $addr = trim((string)($input['address'] ?? $input['delivery_address'] ?? ''));
    $locMode = strtolower(trim((string)($input['mode'] ?? $input['location_mode'] ?? 'pick')));
    if (!in_array($locMode, ['live', 'current', 'pick', 'default'], true)) {
        $locMode = 'pick';
    }
    if (abs($lat) > 90 || abs($lng) > 180 || ($lat == 0.0 && $lng == 0.0)) {
        $reply(['ok' => false, 'error' => 'Invalid latitude or longitude coordinates.'], 422);
    }
    $nowLoc = date('Y-m-d H:i:s');
    $upsertLoc = $pdo->prepare('INSERT INTO ilayas_settings(setting_key, setting_value) VALUES(?, ?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)');
    $upsertLoc->execute(['restaurant_lat', (string)round($lat, 7)]);
    $upsertLoc->execute(['restaurant_lng', (string)round($lng, 7)]);
    if ($addr !== '') {
        $upsertLoc->execute(['restaurant_address', substr($addr, 0, 300)]);
    }
    $upsertLoc->execute(['restaurant_location_mode', $locMode]);
    $upsertLoc->execute(['restaurant_location_updated_at', $nowLoc]);
    $reply([
        'ok' => true,
        'location' => $aghaReadBranchLocation(),
        'message' => 'Shop / branch location updated successfully.',
    ]);
}

if ($action === 'shop_status') {
    $isOpen = $aghaIsShopOpen($pdo);
    $reply([
        'ok' => true,
        'shop_is_open' => $isOpen ? 1 : 0,
        'shop_closed' => !$isOpen,
    ]);
}

if ($action === 'set_shop_status') {
    $rawOpen = $input['shop_is_open'] ?? $input['is_open'] ?? null;
    if ($rawOpen === null) {
        $reply(['ok' => false, 'error' => 'Specify shop_is_open (1 or 0).'], 422);
    }
    $boolParsed = filter_var($rawOpen, FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE);
    $isOpen = $boolParsed !== null ? $boolParsed : ((int)$rawOpen === 1);
    $nextVal = $isOpen ? '1' : '0';
    $pdo->prepare("INSERT INTO ilayas_settings(setting_key, setting_value) VALUES('shop_is_open', ?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)")
        ->execute([$nextVal]);
    $reply([
        'ok' => true,
        'shop_is_open' => (int)$nextVal,
        'shop_closed' => $nextVal === '0',
    ]);
}

if ($action === 'menu') {
    $shopOpen = $aghaIsShopOpen($pdo);
    $reply([
        'ok' => true,
        'products' => $aghaLoadMenuProducts($pdo),
        'deals' => $aghaLoadDeals($pdo),
        'topping_extra_by_size' => $aghaLoadToppings($pdo),
        'tables' => $aghaEnsure40Tables($pdo),
        'shop_is_open' => $shopOpen ? 1 : 0,
        'branch_location' => $aghaReadBranchLocation(),
        'synced_at' => date('Y-m-d H:i:s'),
    ]);
}

$aghaLoadPrintQueue = static function (PDO $pdo, int $limit = 40): array {
    $safeLim = max(1, min(100, $limit));
    try {
        return $pdo->query(
            "SELECT q.id,q.order_id,o.order_number,q.job_kind,q.printer_name,q.paper_width_mm,q.job_payload,q.status,q.error_message,q.requested_at,q.completed_at,
                    CASE
                      WHEN o.waiter_id IS NOT NULL AND o.waiter_id > 0 THEN 'WAITER'
                      WHEN o.cashier_id IS NOT NULL AND o.cashier_id > 0 THEN 'POS'
                      WHEN o.notes LIKE '[WHATSAPP]%' THEN 'WHATSAPP'
                      ELSE COALESCE(NULLIF(o.source,''), 'WEB')
                    END AS source,
                    COALESCE(
                      NULLIF(req.username,''),
                      NULLIF(w.username,''),
                      NULLIF(ca.username,''),
                      CASE
                        WHEN (o.waiter_id IS NULL OR o.waiter_id=0) AND (o.cashier_id IS NULL OR o.cashier_id=0) THEN
                          CASE WHEN o.notes LIKE '[WHATSAPP]%' THEN 'WhatsApp' ELSE 'Online / Web' END
                        ELSE 'POS Counter'
                      END
                    ) AS sent_by
             FROM ilayas_printer_queue q
             LEFT JOIN ilayas_orders o ON o.id=q.order_id
             LEFT JOIN ilayas_admins req ON req.id=q.requested_by
             LEFT JOIN ilayas_admins w ON w.id=o.waiter_id
             LEFT JOIN ilayas_admins ca ON ca.id=o.cashier_id
             ORDER BY q.id DESC LIMIT {$safeLim}"
        )->fetchAll();
    } catch (Throwable $e) {
        try {
            return $pdo->query("SELECT q.id,q.order_id,o.order_number,q.job_kind,q.printer_name,q.paper_width_mm,q.job_payload,q.status,q.error_message,q.requested_at,q.completed_at,COALESCE(NULLIF(req.username,''), 'POS Counter') AS sent_by FROM ilayas_printer_queue q LEFT JOIN ilayas_orders o ON o.id=q.order_id LEFT JOIN ilayas_admins req ON req.id=q.requested_by ORDER BY q.id DESC LIMIT {$safeLim}")->fetchAll();
        } catch (Throwable $e2) {
            return [];
        }
    }
};

if ($action === 'live_orders') {
    $orders = $aghaFetchRecentOrders($pdo, 120);
    $queue = $aghaLoadPrintQueue($pdo, 35);
    $reply([
        'ok' => true,
        'orders' => $orders,
        'printer_queue' => $queue,
    ]);
}

if ($action === 'bootstrap') {
    $skipMenu = !empty($_GET['skip_menu']) || !empty($input['skip_menu']);
    $orders = $aghaFetchRecentOrders($pdo, 120);

    $customers = [];
    try {
        $customers = $pdo->query("SELECT c.id,c.name,c.phone,COUNT(o.id) AS total_orders,MAX(o.created_at) AS last_order_at,MAX(CASE WHEN o.order_type='DELIVERY' AND o.delivery_address IS NOT NULL AND o.delivery_address<>'' THEN o.delivery_address ELSE NULL END) AS last_address FROM ilayas_customers c LEFT JOIN ilayas_orders o ON o.customer_id=c.id GROUP BY c.id,c.name,c.phone ORDER BY last_order_at DESC LIMIT 150")->fetchAll();
    } catch (Throwable $e) {
    }
    $riders = [];
    try {
        $hasRiderPhone = false;
        try {
            $hasRiderPhone = (bool)$pdo->query("SHOW COLUMNS FROM ilayas_riders LIKE 'phone'")->fetch();
        } catch (Throwable $ignore) {}
        if ($hasRiderPhone) {
            $riders = $pdo->query("SELECT r.id,r.admin_id,r.display_name AS name,COALESCE(r.phone,'') AS phone,r.active FROM ilayas_riders r LEFT JOIN ilayas_admins a ON a.id=r.admin_id WHERE r.active=1 AND (a.id IS NULL OR a.active=1) ORDER BY r.display_name")->fetchAll();
        } else {
            $riders = $pdo->query("SELECT r.id,r.admin_id,r.display_name AS name,'' AS phone,r.active FROM ilayas_riders r LEFT JOIN ilayas_admins a ON a.id=r.admin_id WHERE r.active=1 AND (a.id IS NULL OR a.active=1) ORDER BY r.display_name")->fetchAll();
        }
    } catch (Throwable $e) {
    }
    $staffRows = [];
    try {
        $staffRows = $pdo->query("SELECT a.id,a.username,a.role,a.active,r.id AS rider_id,r.display_name FROM ilayas_admins a LEFT JOIN ilayas_riders r ON r.admin_id=a.id ORDER BY a.id DESC LIMIT 100")->fetchAll();
    } catch (Throwable $e) {
    }
    $categories = [];
    $products = [];
    $deals = [];
    $toppingBySize = $aghaLoadToppings($pdo);
    if (!$skipMenu) {
        try {
            $categories = $pdo->query("SELECT id,name,slug FROM ilayas_categories WHERE active=1 ORDER BY sort_order,name")->fetchAll();
        } catch (Throwable $e) {
        }
        $products = $aghaLoadMenuProducts($pdo);
        $deals = $aghaLoadDeals($pdo);
    }
    $tables = $aghaEnsure40Tables($pdo);
    $queue = $aghaLoadPrintQueue($pdo, 40);
    $riderLocations = [];
    try {
        $riderLocations = $pdo->query("SELECT l.rider_id,l.order_id,l.latitude,l.longitude,l.speed_kmh,l.heading,l.accuracy_m,l.battery_pct,l.recorded_at,r.display_name AS rider_name,COALESCE(r.phone,'') AS rider_phone,o.order_number,o.status AS order_status,o.delivery_address,c.name AS customer_name FROM ilayas_rider_locations l INNER JOIN (SELECT rider_id, MAX(recorded_at) AS max_ts FROM ilayas_rider_locations GROUP BY rider_id) latest ON latest.rider_id=l.rider_id AND latest.max_ts=l.recorded_at INNER JOIN ilayas_riders r ON r.id=l.rider_id AND r.active=1 LEFT JOIN ilayas_orders o ON o.id=l.order_id LEFT JOIN ilayas_customers c ON c.id=o.customer_id ORDER BY l.recorded_at DESC LIMIT 50")->fetchAll();
    } catch (Throwable $e) {
        try {
            $riderLocations = $pdo->query("SELECT l.rider_id,l.order_id,l.latitude,l.longitude,l.recorded_at,r.display_name AS rider_name,o.order_number FROM ilayas_rider_locations l INNER JOIN (SELECT rider_id, MAX(recorded_at) AS max_ts FROM ilayas_rider_locations GROUP BY rider_id) latest ON latest.rider_id=l.rider_id AND latest.max_ts=l.recorded_at INNER JOIN ilayas_riders r ON r.id=l.rider_id AND r.active=1 LEFT JOIN ilayas_orders o ON o.id=l.order_id ORDER BY l.recorded_at DESC LIMIT 50")->fetchAll();
        } catch (Throwable $e2) {
        }
    }
    $shopOpen = $aghaIsShopOpen($pdo);

    $reply([
        'ok' => true,
        'orders' => $orders,
        'customers' => $customers,
        'riders' => $riders,
        'rider_locations' => $riderLocations,
        'staff' => $staffRows,
        'categories' => $categories,
        'tables' => $tables,
        'products' => $products,
        'deals' => $deals,
        'topping_extra_by_size' => $toppingBySize,
        'printer_queue' => $queue,
        'shop_is_open' => $shopOpen ? 1 : 0,
        'shop_closed' => !$shopOpen,
        'branch_location' => $aghaReadBranchLocation(),
        'settings' => [
            'kitchen_printer_name' => $readSetting('kitchen_printer_name'),
            'cashier_printer_name' => $readSetting('cashier_printer_name'),
            'paper_width_mm' => (int)($readSetting('paper_width_mm', '80') === '58' ? 58 : 80),
            'shop_is_open' => $shopOpen ? 1 : 0,
        ],
    ]);
}

if ($action === 'customer_lookup') {
    $phone = preg_replace('/[^0-9+]/', '', (string)($_GET['phone'] ?? $input['phone'] ?? '')) ?? '';
    if ($phone === '') $reply(['ok' => true, 'customer' => null]);
    $stmt = $pdo->prepare("SELECT c.id,c.name,c.phone,(SELECT o.delivery_address FROM ilayas_orders o WHERE o.customer_id=c.id AND o.order_type='DELIVERY' AND o.delivery_address IS NOT NULL AND o.delivery_address<>'' ORDER BY o.created_at DESC LIMIT 1) AS last_address FROM ilayas_customers c WHERE c.phone=? LIMIT 1");
    $stmt->execute([$phone]);
    $reply(['ok' => true, 'customer' => $stmt->fetch() ?: null]);
}

if ($action === 'create_order') {
    $rawType = strtoupper(trim((string)($input['service_type'] ?? $input['order_type'] ?? 'DINE_IN')));
    if ($rawType === 'TAKEAWAY' || $rawType === 'TAKE_AWAY') $rawType = 'PICKUP';
    if ($rawType === 'DINE-IN' || $rawType === 'DINEIN') $rawType = 'DINE_IN';
    $type = in_array($rawType, ['DINE_IN', 'PICKUP', 'DELIVERY'], true) ? $rawType : 'DINE_IN';

    $customerName = trim((string)($input['customer_name'] ?? $input['name'] ?? 'Walk-in')) ?: 'Walk-in';
    $rawPhone = preg_replace('/[^0-9+]/', '', (string)($input['customer_phone'] ?? $input['phone'] ?? '')) ?? '';
    $phoneDigits = preg_replace('/[^0-9]/', '', $rawPhone) ?? '';
    // Require at least 5 real digits so blank/placeholder phones NEVER insert '' into ilayas_customers.phone
    $phone = strlen($phoneDigits) >= 5 ? $rawPhone : '';

    $address = trim((string)($input['delivery_address'] ?? $input['address'] ?? ''));
    $delivLat = isset($input['delivery_lat']) && is_numeric($input['delivery_lat'])
        ? (float)$input['delivery_lat']
        : (isset($input['latitude']) && is_numeric($input['latitude']) ? (float)$input['latitude'] : null);
    $delivLng = isset($input['delivery_lng']) && is_numeric($input['delivery_lng'])
        ? (float)$input['delivery_lng']
        : (isset($input['longitude']) && is_numeric($input['longitude']) ? (float)$input['longitude'] : null);
    if ($delivLat !== null && $delivLng !== null && (abs($delivLat) > 90 || abs($delivLng) > 180 || ($delivLat == 0.0 && $delivLng == 0.0))) {
        $delivLat = null;
        $delivLng = null;
    }

    $sourceTag = strtoupper(trim((string)($input['source'] ?? '')));
    $isWhatsApp = ($sourceTag === 'WHATSAPP');
    $isWebSource = ($sourceTag === 'WEB' || $sourceTag === 'ONLINE' || $sourceTag === 'MOBILE_APP');
    $riderId = (int)($input['rider_id'] ?? 0);
    $waiterId = (int)($input['waiter_id'] ?? 0);
    $cashierId = (int)($input['cashier_id'] ?? $input['staff_id'] ?? 0);
    if (!$isWhatsApp && !$isWebSource && $waiterId <= 0 && $cashierId <= 0) {
        $cashierId = (int)$pdo->query("SELECT id FROM ilayas_admins WHERE active=1 ORDER BY CASE WHEN role='Cashier' THEN 1 WHEN role='Manager' THEN 2 WHEN role='Super Admin' THEN 3 ELSE 4 END, id LIMIT 1")->fetchColumn();
    }
    $validWaiterId = null;
    if ($waiterId > 0) {
        try {
            $wChk = $pdo->prepare('SELECT id FROM ilayas_admins WHERE id=? LIMIT 1');
            $wChk->execute([$waiterId]);
            $wCol = $wChk->fetchColumn();
            if ($wCol !== false) {
                $validWaiterId = (int)$wCol;
            }
        } catch (Throwable $ignore) {
        }
    }
    $validCashierId = null;
    if (!$isWhatsApp && $validWaiterId === null && $cashierId > 0) {
        try {
            $cChk = $pdo->prepare('SELECT id FROM ilayas_admins WHERE id=? LIMIT 1');
            $cChk->execute([$cashierId]);
            $cCol = $cChk->fetchColumn();
            if ($cCol !== false) {
                $validCashierId = (int)$cCol;
            }
        } catch (Throwable $ignore) {
        }
    }

    $tableId = (int)($input['table_id'] ?? 0);
    $tableNumber = preg_replace('/[^A-Za-z0-9\-]/', '', str_ireplace('Table', '', trim((string)($input['table_number'] ?? $input['table_no'] ?? '')))) ?? '';
    if ($tableId <= 0 && $tableNumber !== '' && $type === 'DINE_IN') {
        $tStmt = $pdo->prepare('SELECT id FROM ilayas_tables WHERE table_number=? LIMIT 1');
        $tStmt->execute([$tableNumber]);
        $tCol = $tStmt->fetchColumn();
        if ($tCol !== false) {
            $tableId = (int)$tCol;
        } else {
            try {
                $pdo->prepare('INSERT INTO ilayas_tables (table_number, capacity) VALUES (?, 4)')->execute([$tableNumber]);
                $tableId = (int)$pdo->lastInsertId();
            } catch (Throwable $ignore) {
            }
        }
    }
    $discount = max(0.0, (float)($input['discount'] ?? 0));
    $deliveryCharge = $type === 'DELIVERY' ? max(0.0, (float)($input['delivery_charge'] ?? 0)) : 0.0;
    $paidNow = !empty($input['paid_now']);
    $collectedByName = trim((string)($input['collected_by'] ?? $input['cashier_name'] ?? $input['sent_by'] ?? ''));
    $collectedById = (int)($input['collected_by_id'] ?? ($paidNow ? ($validCashierId ?? $validWaiterId ?? 0) : 0));
    $items = is_array($input['items'] ?? null) ? $input['items'] : [];
    // Waiter & Manager Android clients pass auto_print:true; Desktop PC passes auto_print:false because PC prints locally
    $autoPrint = !empty($input['auto_print']) || !empty($input['remote_print']);
    $reqPrintKind = strtolower(trim((string)($input['print_kind'] ?? $input['kind'] ?? '')));
    $paperWidthOverride = (int)($input['paper_width_mm'] ?? 0);
    if (!$items) $reply(['ok' => false, 'error' => 'Order must include at least one item.'], 422);

    $rawNotes = trim((string)($input['notes'] ?? ''));
    if ($isWhatsApp && stripos($rawNotes, '[WHATSAPP]') !== 0) {
        $rawNotes = trim('[WHATSAPP] ' . $rawNotes);
    }
    if ($type === 'DELIVERY' && $delivLat !== null && $delivLng !== null && stripos($rawNotes, '[GPS:') === false) {
        $gpsTag = '[GPS: ' . round($delivLat, 6) . ',' . round($delivLng, 6) . ']';
        $rawNotes = $rawNotes !== '' ? ($rawNotes . ' ' . $gpsTag) : $gpsTag;
    }

    // Inspect schema columns before transaction so older/newer schemas both succeed cleanly
    $orderCols = [];
    $customerIdNullable = true;
    try {
        foreach ($pdo->query("SHOW COLUMNS FROM ilayas_orders") as $colRow) {
            $colName = (string)($colRow['Field'] ?? '');
            $orderCols[$colName] = true;
            if ($colName === 'customer_id' && strtoupper((string)($colRow['Null'] ?? 'YES')) === 'NO') {
                $customerIdNullable = false;
            }
        }
    } catch (Throwable $ignore) {
    }

    $pdo->beginTransaction();
    try {
        $customerId = null;
        if ($phone !== '') {
            $findC = $pdo->prepare('SELECT id FROM ilayas_customers WHERE phone=? LIMIT 1');
            $findC->execute([$phone]);
            $existingCid = $findC->fetchColumn();
            if ($existingCid !== false) {
                $customerId = (int)$existingCid;
                if ($customerName !== '' && strcasecmp($customerName, 'Walk-in') !== 0) {
                    try {
                        $pdo->prepare('UPDATE ilayas_customers SET name=? WHERE id=?')->execute([$customerName, $customerId]);
                    } catch (Throwable $ignore) {
                    }
                }
            } else {
                $cStmt = $pdo->prepare("INSERT INTO ilayas_customers(name,phone) VALUES(?,?) ON DUPLICATE KEY UPDATE name=VALUES(name),id=LAST_INSERT_ID(id)");
                $cStmt->execute([$customerName, $phone]);
                $customerId = (int)$pdo->lastInsertId();
            }
        } elseif (!$customerIdNullable) {
            $walkInId = $pdo->query("SELECT id FROM ilayas_customers WHERE phone IN ('WALKIN','0000000000','') ORDER BY id ASC LIMIT 1")->fetchColumn();
            if ($walkInId !== false) {
                $customerId = (int)$walkInId;
            } else {
                $cStmt = $pdo->prepare("INSERT INTO ilayas_customers(name,phone) VALUES(?,?) ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)");
                $cStmt->execute(['Walk-in Customer', 'WALKIN']);
                $customerId = (int)$pdo->lastInsertId();
            }
        }

        $subtotal = 0.0;
        foreach ($items as $it) {
            $qtyVal = max(1, (int)($it['qty'] ?? $it['quantity'] ?? 1));
            $unitVal = (float)($it['unit_price'] ?? $it['price'] ?? 0);
            $subtotal += $qtyVal * $unitVal;
        }
        $grandTotal = max(0.0, $subtotal - $discount) + $deliveryCharge;
        $orderNumber = $aghaUniqueOrderNumber($pdo);
        $trackingToken = bin2hex(random_bytes(32));
        $reqToken = bin2hex(random_bytes(32));

        $hasRider = ($type === 'DELIVERY' && $riderId > 0);
        if ($hasRider) {
            $ins = $pdo->prepare("INSERT INTO ilayas_orders(order_number,customer_id,order_type,status,subtotal,discount,delivery_charge,grand_total,payment_method,payment_status,delivery_address,table_id,waiter_id,cashier_id,rider_id,rider_status,tracking_token,pos_request_token,notes) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
            $ins->execute([
                $orderNumber,
                $customerId,
                $type,
                $isWhatsApp ? 'Pending' : 'Confirmed',
                $subtotal,
                $discount,
                $deliveryCharge,
                $grandTotal,
                $paidNow ? 'Cash' : 'COD',
                $paidNow ? 'Paid' : 'Unpaid',
                $address !== '' ? substr($address, 0, 300) : '',
                ($type === 'DINE_IN' && $tableId > 0) ? $tableId : null,
                $validWaiterId,
                $validCashierId,
                $riderId,
                'Assigned',
                $trackingToken,
                $reqToken,
                substr($rawNotes, 0, 500),
            ]);
        } else {
            // Omit rider_status so MySQL automatically uses the non-null column DEFAULT (prevents 1048 cannot be null)
            $ins = $pdo->prepare("INSERT INTO ilayas_orders(order_number,customer_id,order_type,status,subtotal,discount,delivery_charge,grand_total,payment_method,payment_status,delivery_address,table_id,waiter_id,cashier_id,rider_id,tracking_token,pos_request_token,notes) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,NULL,?,?,?)");
            $ins->execute([
                $orderNumber,
                $customerId,
                $type,
                $isWhatsApp ? 'Pending' : 'Confirmed',
                $subtotal,
                $discount,
                $deliveryCharge,
                $grandTotal,
                $paidNow ? 'Cash' : ($type === 'DELIVERY' ? 'COD' : 'At counter'),
                $paidNow ? 'Paid' : 'Unpaid',
                $address !== '' ? substr($address, 0, 300) : '',
                ($type === 'DINE_IN' && $tableId > 0) ? $tableId : null,
                $validWaiterId,
                $validCashierId,
                $trackingToken,
                $reqToken,
                substr($rawNotes, 0, 500),
            ]);
        }
        $orderId = (int)$pdo->lastInsertId();

        try {
            if (!empty($orderCols['source'])) {
                $resolvedSourceCol = $validWaiterId !== null
                    ? 'WAITER'
                    : ($isWhatsApp ? 'WHATSAPP' : ($isWebSource ? ($sourceTag === 'MOBILE_APP' ? 'MOBILE_APP' : 'WEB') : 'POS'));
                $pdo->prepare('UPDATE ilayas_orders SET source=? WHERE id=?')->execute([$resolvedSourceCol, $orderId]);
            }
            if ($paidNow && !empty($orderCols['collected_by']) && $collectedByName !== '') {
                $pdo->prepare('UPDATE ilayas_orders SET collected_by=? WHERE id=?')->execute([substr($collectedByName, 0, 80), $orderId]);
            }
            if ($paidNow && !empty($orderCols['collected_by_id']) && $collectedById > 0) {
                $pdo->prepare('UPDATE ilayas_orders SET collected_by_id=? WHERE id=?')->execute([$collectedById, $orderId]);
            }
            if ($delivLat !== null && $delivLng !== null && !empty($orderCols['delivery_lat']) && !empty($orderCols['delivery_lng'])) {
                $pdo->prepare('UPDATE ilayas_orders SET delivery_lat=?, delivery_lng=? WHERE id=?')->execute([round($delivLat, 7), round($delivLng, 7), $orderId]);
            }
        } catch (Throwable $ignore) {
        }

        $hasItemIsDeal = false;
        $hasItemDealId = false;
        try {
            $itemCols = $pdo->query("SHOW COLUMNS FROM ilayas_order_items")->fetchAll(PDO::FETCH_COLUMN);
            $hasItemIsDeal = in_array('is_deal', $itemCols, true);
            $hasItemDealId = in_array('deal_id', $itemCols, true);
        } catch (Throwable $ignore) {
        }

        $extraItemColsSql = ($hasItemIsDeal ? ',is_deal' : '') . ($hasItemDealId ? ',deal_id' : '');
        $extraItemValsSql = ($hasItemIsDeal ? ',?' : '') . ($hasItemDealId ? ',?' : '');
        $itemIns = $pdo->prepare("INSERT INTO ilayas_order_items(order_id,product_id,item_name,size_name,quantity,unit_price,line_total,notes{$extraItemColsSql}) VALUES(?,?,?,?,?,?,?,?{$extraItemValsSql})");
        foreach ($items as $it) {
            $qty = max(1, (int)($it['qty'] ?? $it['quantity'] ?? 1));
            $unit = (float)($it['unit_price'] ?? $it['price'] ?? 0);
            $itemName = substr((string)($it['item_name'] ?? $it['name'] ?? 'Item'), 0, 180);
            $sizeName = $it['size_name'] ?? $it['size'] ?? null;
            $sizeStr = ($sizeName !== null && $sizeName !== '') ? substr((string)$sizeName, 0, 60) : null;
            $itemNote = substr((string)($it['note'] ?? $it['notes'] ?? ''), 0, 500);
            $isDealItem = !empty($it['is_deal']) ? 1 : 0;
            $dealIdVal = (int)($it['deal_id'] ?? 0) ?: null;
            // Never write deal IDs into product_id to prevent ilayas_products FK / ID collisions
            $productIdVal = $isDealItem ? null : ((int)($it['product_id'] ?? 0) ?: null);

            $rowParams = [
                $orderId,
                $productIdVal,
                $itemName,
                $sizeStr,
                $qty,
                $unit,
                $qty * $unit,
                $itemNote,
            ];
            if ($hasItemIsDeal) $rowParams[] = $isDealItem;
            if ($hasItemDealId) $rowParams[] = $dealIdVal;
            $itemIns->execute($rowParams);
        }

        try {
            $pdo->prepare("INSERT INTO ilayas_kitchen_orders(order_id,status,sent_at) VALUES(?,'New',NOW())")->execute([$orderId]);
        } catch (Throwable $ignore) {
        }
        if ($paidNow) {
            $payerId = $collectedById > 0 ? $collectedById : ($validCashierId ?? $validWaiterId ?? null);
            try {
                $pdo->prepare("INSERT INTO ilayas_payments(order_id,amount,method,received_by) VALUES(?,?, 'Cash', ?)")->execute([$orderId, $grandTotal, $payerId]);
            } catch (Throwable $ignore) {
                try {
                    $pdo->prepare("INSERT INTO ilayas_payments(order_id,amount,method) VALUES(?,?, 'Cash')")->execute([$orderId, $grandTotal]);
                } catch (Throwable $ignore2) {
                }
            }
            try {
                $pdo->prepare("INSERT INTO ilayas_receipts(order_id,receipt_number) VALUES(?,?)")->execute([$orderId, 'RCP-' . date('Ymd') . '-' . $orderId]);
            } catch (Throwable $ignore) {
            }
        }
        $pdo->commit();

        $queueId = null;
        if ($autoPrint && function_exists('agha_enqueue_order_print_jobs')) {
            $printKind = in_array($reqPrintKind, ['kot', 'receipt', 'both'], true)
                ? $reqPrintKind
                : ($validWaiterId !== null ? 'kot' : 'both');
            $actorName = trim((string)($input['waiter_name'] ?? $input['sent_by'] ?? ''));
            $qIds = agha_enqueue_order_print_jobs(
                $pdo,
                $orderId,
                $printKind,
                (int)($validWaiterId ?? $validCashierId ?? 0),
                $actorName,
                '',
                false,
                $paperWidthOverride
            );
            $queueId = is_array($qIds) ? ($qIds[0] ?? null) : null;
        }
        $reply([
            'ok' => true,
            'order_id' => $orderId,
            'order_number' => $orderNumber,
            'queue_id' => $queueId,
            'delivery_lat' => $delivLat,
            'delivery_lng' => $delivLng,
        ]);
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        $reply(['ok' => false, 'error' => 'Create order failed: ' . $e->getMessage()], 500);
    }
}

// Append extra items to an existing order (e.g. open Dine-In table / active order add-on)
if ($action === 'add_order_items') {
    $orderId = (int)($input['order_id'] ?? 0);
    $items = is_array($input['items'] ?? null) ? $input['items'] : [];
    $extraNotes = trim((string)($input['notes'] ?? ''));
    $paidNow = !empty($input['paid_now']);
    $autoPrint = !empty($input['auto_print']) || !empty($input['remote_print']);
    $reqPrintKind = strtolower(trim((string)($input['print_kind'] ?? $input['kind'] ?? 'kot')));
    $printKind = in_array($reqPrintKind, ['kot', 'receipt', 'both'], true) ? $reqPrintKind : 'kot';
    $actorId = (int)($input['staff_id'] ?? $input['waiter_id'] ?? $input['cashier_id'] ?? 0);
    $actorName = trim((string)($input['waiter_name'] ?? $input['sent_by'] ?? $input['cashier_name'] ?? ''));
    $paperWidthOverride = (int)($input['paper_width_mm'] ?? 0);

    if ($orderId < 1 || !$items) {
        $reply(['ok' => false, 'error' => 'Select a valid order and at least one item to add.'], 422);
    }

    $pdo->beginTransaction();
    try {
        $ordStmt = $pdo->prepare('SELECT id, order_number, status, discount, delivery_charge, payment_status, notes FROM ilayas_orders WHERE id=? LIMIT 1 FOR UPDATE');
        $ordStmt->execute([$orderId]);
        $ordRow = $ordStmt->fetch();
        if (!$ordRow) {
            $pdo->rollBack();
            $reply(['ok' => false, 'error' => 'Order not found in database.'], 404);
        }
        if ((string)($ordRow['status'] ?? '') === 'Cancelled') {
            $pdo->rollBack();
            $reply(['ok' => false, 'error' => 'Cannot add items to a cancelled order.'], 422);
        }

        $hasAddIsDeal = false;
        $hasAddDealId = false;
        try {
            $itemCols = $pdo->query("SHOW COLUMNS FROM ilayas_order_items")->fetchAll(PDO::FETCH_COLUMN);
            $hasAddIsDeal = in_array('is_deal', $itemCols, true);
            $hasAddDealId = in_array('deal_id', $itemCols, true);
        } catch (Throwable $ignore) {
        }

        $extraAddColsSql = ($hasAddIsDeal ? ',is_deal' : '') . ($hasAddDealId ? ',deal_id' : '');
        $extraAddValsSql = ($hasAddIsDeal ? ',?' : '') . ($hasAddDealId ? ',?' : '');
        $itemIns = $pdo->prepare("INSERT INTO ilayas_order_items(order_id,product_id,item_name,size_name,quantity,unit_price,line_total,notes{$extraAddColsSql}) VALUES(?,?,?,?,?,?,?,?{$extraAddValsSql})");
        foreach ($items as $it) {
            $qty = max(1, (int)($it['qty'] ?? $it['quantity'] ?? 1));
            $unit = (float)($it['unit_price'] ?? $it['price'] ?? 0);
            $itemName = substr((string)($it['item_name'] ?? $it['name'] ?? 'Item'), 0, 180);
            $sizeName = $it['size_name'] ?? $it['size'] ?? null;
            $sizeStr = ($sizeName !== null && $sizeName !== '') ? substr((string)$sizeName, 0, 60) : null;
            $itemNote = substr((string)($it['note'] ?? $it['notes'] ?? ''), 0, 500);
            $isDealItem = !empty($it['is_deal']) ? 1 : 0;
            $dealIdVal = (int)($it['deal_id'] ?? 0) ?: null;
            $productIdVal = $isDealItem ? null : ((int)($it['product_id'] ?? 0) ?: null);

            $rowParams = [
                $orderId,
                $productIdVal,
                $itemName,
                $sizeStr,
                $qty,
                $unit,
                $qty * $unit,
                $itemNote,
            ];
            if ($hasAddIsDeal) $rowParams[] = $isDealItem;
            if ($hasAddDealId) $rowParams[] = $dealIdVal;
            $itemIns->execute($rowParams);
        }

        $sumStmt = $pdo->prepare('SELECT COALESCE(SUM(line_total), 0) FROM ilayas_order_items WHERE order_id=?');
        $sumStmt->execute([$orderId]);
        $newSubtotal = (float)$sumStmt->fetchColumn();
        $discountVal = max(0.0, (float)($ordRow['discount'] ?? 0));
        $deliveryVal = max(0.0, (float)($ordRow['delivery_charge'] ?? 0));
        $newGrandTotal = max(0.0, $newSubtotal - $discountVal) + $deliveryVal;

        $existingNotes = trim((string)($ordRow['notes'] ?? ''));
        $mergedNotes = $existingNotes;
        if ($extraNotes !== '') {
            $mergedNotes = $existingNotes !== '' ? ($existingNotes . ' | + ' . $extraNotes) : $extraNotes;
        }
        $mergedNotes = substr($mergedNotes, 0, 500);

        if ($paidNow) {
            $pdo->prepare("UPDATE ilayas_orders SET subtotal=?, grand_total=?, notes=?, payment_status='Paid', payment_method='Cash' WHERE id=?")
                ->execute([$newSubtotal, $newGrandTotal, $mergedNotes, $orderId]);
            if ($actorId > 0) {
                try {
                    $pdo->prepare("INSERT INTO ilayas_payments(order_id,amount,method,received_by) VALUES(?,?, 'Cash', ?)")->execute([$orderId, $newGrandTotal, $actorId]);
                } catch (Throwable $ignore) {}
            }
        } else {
            $pdo->prepare('UPDATE ilayas_orders SET subtotal=?, grand_total=?, notes=? WHERE id=?')
                ->execute([$newSubtotal, $newGrandTotal, $mergedNotes, $orderId]);
        }

        $pdo->commit();

        $queueId = null;
        if ($autoPrint && function_exists('agha_enqueue_order_print_jobs')) {
            $qIds = agha_enqueue_order_print_jobs($pdo, $orderId, $printKind, $actorId, $actorName, '', true, $paperWidthOverride);
            $queueId = is_array($qIds) ? ($qIds[0] ?? null) : null;
        }

        $updatedList = $aghaFetchRecentOrders($pdo, 1, $orderId);
        $reply([
            'ok' => true,
            'order_id' => $orderId,
            'order_number' => (string)$ordRow['order_number'],
            'subtotal' => $newSubtotal,
            'grand_total' => $newGrandTotal,
            'queue_id' => $queueId,
            'order' => $updatedList[0] ?? null,
        ]);
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        $reply(['ok' => false, 'error' => 'Add items failed: ' . $e->getMessage()], 500);
    }
}

if ($action === 'reprint' || $action === 'waiter_enqueue' || $action === 'manager_enqueue') {
    $orderId = (int)($input['order_id'] ?? $_GET['order_id'] ?? 0);
    $kind = strtolower(trim((string)($input['kind'] ?? $_GET['kind'] ?? 'both')));
    $actorId = (int)($input['staff_id'] ?? $input['waiter_id'] ?? $input['cashier_id'] ?? $input['requested_by'] ?? 0);
    $actorName = trim((string)($input['waiter_name'] ?? $input['sent_by'] ?? ''));
    $paperW = (int)($input['paper_width_mm'] ?? 0);
    if ($orderId < 1 || !in_array($kind, ['kot', 'receipt', 'both'], true)) {
        $reply(['ok' => false, 'error' => 'Invalid order_id or print kind.'], 422);
    }
    $qIds = agha_enqueue_order_print_jobs($pdo, $orderId, $kind, $actorId, $actorName, '', true, $paperW);
    $reply(['ok' => true, 'queued_ids' => $qIds, 'queue_id' => $qIds[0] ?? null]);
}

if ($action === 'print_report') {
    $title = trim((string)($input['title'] ?? 'Z-REPORT'));
    $rawLines = $input['lines'] ?? [];
    if (!is_array($rawLines) || !$rawLines) {
        $reply(['ok' => false, 'error' => 'Report lines are required.'], 422);
    }
    $normLines = [];
    foreach ($rawLines as $ln) {
        if (is_string($ln)) $normLines[] = ['text' => $ln];
        elseif (is_array($ln) && isset($ln['text'])) $normLines[] = $ln;
    }
    if (!$normLines) $reply(['ok' => false, 'error' => 'No printable lines found.'], 422);
    $actorId = (int)($input['staff_id'] ?? $input['cashier_id'] ?? $input['requested_by'] ?? 0);
    $paperW = (int)($input['paper_width_mm'] ?? 0);
    if ($paperW !== 58 && $paperW !== 80) {
        $paperW = ((int)$readSetting('paper_width_mm', '58') === 58) ? 58 : 80;
    }
    $printerName = $readSetting('cashier_printer_name');
    $payloadJson = json_encode(['title' => $title, 'lines' => $normLines], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    try {
        $pdo->prepare("INSERT INTO ilayas_printer_queue(order_id,requested_by,job_kind,printer_name,job_payload,paper_width_mm,status) VALUES(NULL,?,'receipt',?,?,?,'queued')")
            ->execute([$actorId, $printerName, $payloadJson, $paperW]);
    } catch (Throwable $nullErr) {
        $pdo->prepare("INSERT INTO ilayas_printer_queue(order_id,requested_by,job_kind,printer_name,job_payload,paper_width_mm,status) VALUES(0,?,'receipt',?,?,?,'queued')")
            ->execute([$actorId, $printerName, $payloadJson, $paperW]);
    }
    $reply(['ok' => true, 'queue_id' => (int)$pdo->lastInsertId()]);
}

// Manager: Create Staff Account (Cashier, Rider, Waiter, Manager)
if ($action === 'create_staff') {
    $username = trim((string)($input['username'] ?? ''));
    $password = (string)($input['password'] ?? '');
    $role = trim((string)($input['role'] ?? 'Cashier'));
    $displayName = trim((string)($input['display_name'] ?? $username));
    $phone = preg_replace('/[^0-9+\\- ]/', '', (string)($input['phone'] ?? '')) ?? '';

    if ($username === '' || strlen($password) < 4) {
        $reply(['ok' => false, 'error' => 'Enter a valid username and password (min 4 characters).'], 422);
    }
    if (!in_array($role, ['Cashier', 'Rider', 'Waiter', 'Manager'], true)) {
        $reply(['ok' => false, 'error' => 'Invalid staff role.'], 422);
    }

    $chk = $pdo->prepare('SELECT id FROM ilayas_admins WHERE LOWER(TRIM(username))=LOWER(?) LIMIT 1');
    $chk->execute([$username]);
    if ($chk->fetchColumn()) {
        $reply(['ok' => false, 'error' => 'Username already exists. Choose another username.'], 409);
    }

    $hash = password_hash($password, PASSWORD_BCRYPT);
    $pdo->beginTransaction();
    try {
        $hasForceCol = false;
        try {
            $hasForceCol = (bool)$pdo->query("SHOW COLUMNS FROM ilayas_admins LIKE 'force_password_change'")->fetch();
        } catch (Throwable $ignored) {}

        if ($hasForceCol) {
            $pdo->prepare('INSERT INTO ilayas_admins(username,password_hash,role,active,force_password_change) VALUES(?,?,?,1,0)')
                ->execute([$username, $hash, $role]);
        } else {
            $pdo->prepare('INSERT INTO ilayas_admins(username,password_hash,role,active) VALUES(?,?,?,1)')
                ->execute([$username, $hash, $role]);
        }
        $adminId = (int)$pdo->lastInsertId();

        $riderId = null;
        if ($role === 'Rider') {
            $riderLabel = $displayName !== '' ? $displayName : $username;
            $hasPhoneCol = false;
            try {
                $hasPhoneCol = (bool)$pdo->query("SHOW COLUMNS FROM ilayas_riders LIKE 'phone'")->fetch();
            } catch (Throwable $ignored) {}
            if ($hasPhoneCol) {
                $pdo->prepare('INSERT INTO ilayas_riders(admin_id,display_name,phone,active) VALUES(?,?,?,1)')
                    ->execute([$adminId, $riderLabel, $phone]);
            } else {
                $pdo->prepare('INSERT INTO ilayas_riders(admin_id,display_name,active) VALUES(?,?,1)')
                    ->execute([$adminId, $phone !== '' ? ($riderLabel . ' (' . $phone . ')') : $riderLabel]);
            }
            $riderId = (int)$pdo->lastInsertId();
        }

        $pdo->commit();
        $reply([
            'ok' => true,
            'staff' => [
                'id' => $adminId,
                'username' => $username,
                'display_name' => $displayName ?: $username,
                'role' => $role,
                'phone' => $phone,
                'active' => 1,
                'rider_id' => $riderId,
            ],
        ]);
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        $reply(['ok' => false, 'error' => 'Could not create staff: ' . $e->getMessage()], 500);
    }
}

if ($action === 'toggle_staff') {
    $staffId = (int)($input['staff_id'] ?? 0);
    if ($staffId < 1) $reply(['ok' => false, 'error' => 'Invalid staff_id.'], 422);
    $cur = $pdo->prepare('SELECT active FROM ilayas_admins WHERE id=?');
    $cur->execute([$staffId]);
    $val = $cur->fetchColumn();
    if ($val === false) $reply(['ok' => false, 'error' => 'Staff member not found.'], 404);
    $next = ((int)$val === 1) ? 0 : 1;
    $pdo->prepare('UPDATE ilayas_admins SET active=? WHERE id=?')->execute([$next, $staffId]);
    $pdo->prepare('UPDATE ilayas_riders SET active=? WHERE admin_id=?')->execute([$next, $staffId]);
    $reply(['ok' => true, 'active' => $next]);
}

// Manager: Upload Product / Deal Image
if ($action === 'upload_product_image') {
    $root = dirname(__DIR__, 2);
    $relDir = 'main/assets/images/products';
    $absDir = $root . '/' . $relDir;
    if (!is_dir($absDir)) {
        @mkdir($absDir, 0755, true);
    }
    if (!is_dir($absDir) || !is_writable($absDir)) {
        $relDir = 'uploads/menu';
        $absDir = $root . '/' . $relDir;
        if (!is_dir($absDir)) @mkdir($absDir, 0755, true);
    }

    $ext = 'webp';
    $rawBytes = '';
    if (!empty($_FILES['image']['tmp_name']) && is_uploaded_file($_FILES['image']['tmp_name'])) {
        $origName = (string)($_FILES['image']['name'] ?? 'item.jpg');
        $parsedExt = strtolower(pathinfo($origName, PATHINFO_EXTENSION));
        if (in_array($parsedExt, ['jpg', 'jpeg', 'png', 'webp', 'gif'], true)) {
            $ext = $parsedExt;
        }
        $rawBytes = (string)file_get_contents($_FILES['image']['tmp_name']);
    } else {
        $b64 = (string)($input['image_base64'] ?? '');
        if (preg_match('#^data:image/(png|jpeg|jpg|webp|gif);base64,(.+)$#is', $b64, $m)) {
            $ext = strtolower($m[1]) === 'jpeg' ? 'jpg' : strtolower($m[1]);
            $decoded = base64_decode($m[2], true);
            if (is_string($decoded)) $rawBytes = $decoded;
        }
    }

    if ($rawBytes === '') {
        $reply(['ok' => false, 'error' => 'No valid image payload received.'], 422);
    }

    $safeSlug = preg_replace('/[^a-z0-9\-]+/', '-', strtolower(trim((string)($input['name'] ?? 'product')))) ?: 'product';
    $fileName = trim($safeSlug, '-') . '-' . date('YmdHis') . '-' . substr(bin2hex(random_bytes(3)), 0, 6) . '.' . $ext;
    $targetFile = $absDir . '/' . $fileName;
    if (@file_put_contents($targetFile, $rawBytes) === false) {
        $reply(['ok' => false, 'error' => 'Could not save uploaded image file on server.'], 500);
    }
    $relPath = $relDir . '/' . $fileName;
    $fullUrl = $aghaDetectOrigin() . '/' . ltrim($relPath, '/');
    $reply(['ok' => true, 'image_path' => $relPath, 'image_url' => $fullUrl]);
}

// Manager: Edit Price / Picture / Description OR Create New Deal (syncs ilayas_deals when Deal, ilayas_products otherwise)
if ($action === 'save_deal' || $action === 'save_product') {
    $isDealSave = $action === 'save_deal'
        || !empty($input['is_deal'])
        || (int)($input['deal_id'] ?? 0) > 0
        || strcasecmp(trim((string)($input['category'] ?? '')), 'Deals') === 0;
    $dealId = max(0, (int)($input['deal_id'] ?? ($isDealSave ? ($input['product_id'] ?? 0) : 0)));
    $productId = (int)($input['product_id'] ?? 0);
    $name = trim((string)($input['name'] ?? ''));
    $categoryName = trim((string)($input['category'] ?? 'Deals')) ?: 'Deals';
    $description = trim((string)($input['description'] ?? ''));
    $basePrice = max(0.0, (float)($input['base_price'] ?? $input['price'] ?? 0));
    $isPizza = !empty($input['is_pizza']) ? 1 : 0;
    $imagePath = trim((string)($input['image'] ?? ''));
    $active = isset($input['active']) ? ((int)$input['active'] === 1 ? 1 : 0) : 1;
    $sizes = is_array($input['sizes'] ?? null) ? $input['sizes'] : [];

    if ($name === '') {
        $reply(['ok' => false, 'error' => 'Product or deal name is required.'], 422);
    }

    if ($isDealSave) {
        try {
            if ($dealId > 0) {
                if ($imagePath !== '') {
                    $pdo->prepare('UPDATE ilayas_deals SET name=?,description=?,price=?,active=?,image=? WHERE id=?')
                        ->execute([$name, $description !== '' ? $description : $name, $basePrice, $active, $imagePath, $dealId]);
                } else {
                    $pdo->prepare('UPDATE ilayas_deals SET name=?,description=?,price=?,active=? WHERE id=?')
                        ->execute([$name, $description !== '' ? $description : $name, $basePrice, $active, $dealId]);
                }
            } else {
                $pdo->prepare('INSERT INTO ilayas_deals(name,description,price,active,image) VALUES(?,?,?,?,?)')
                    ->execute([$name, $description !== '' ? $description : $name, $basePrice, $active, $imagePath !== '' ? $imagePath : null]);
                $dealId = (int)$pdo->lastInsertId();
            }
            $reply([
                'ok' => true,
                'deal_id' => $dealId,
                'products' => $aghaLoadMenuProducts($pdo),
                'deals' => $aghaLoadDeals($pdo),
            ]);
        } catch (Throwable $e) {
            $reply(['ok' => false, 'error' => 'Could not save deal: ' . $e->getMessage()], 500);
        }
    }

    $pdo->beginTransaction();
    try {
        $catSlug = preg_replace('/[^a-z0-9\\-]+/', '-', strtolower($categoryName)) ?: 'deals';
        $cStmt = $pdo->prepare('SELECT id FROM ilayas_categories WHERE LOWER(TRIM(name))=LOWER(?) OR slug=? LIMIT 1');
        $cStmt->execute([$categoryName, $catSlug]);
        $catId = $cStmt->fetchColumn();
        if ($catId === false) {
            $pdo->prepare('INSERT INTO ilayas_categories(name,slug,sort_order,active) VALUES(?,?,99,1)')
                ->execute([$categoryName, trim($catSlug, '-')]);
            $catId = (int)$pdo->lastInsertId();
        } else {
            $catId = (int)$catId;
        }

        if ($productId > 0) {
            if ($imagePath !== '') {
                $pdo->prepare('UPDATE ilayas_products SET name=?,category_id=?,description=?,base_price=?,is_pizza=?,image=?,active=1 WHERE id=?')
                    ->execute([$name, $catId, $description, $basePrice, $isPizza, $imagePath, $productId]);
            } else {
                $pdo->prepare('UPDATE ilayas_products SET name=?,category_id=?,description=?,base_price=?,is_pizza=?,active=1 WHERE id=?')
                    ->execute([$name, $catId, $description, $basePrice, $isPizza, $productId]);
            }
        } else {
            $pdo->prepare('INSERT INTO ilayas_products(category_id,name,description,base_price,is_pizza,image,active,sort_order) VALUES(?,?,?,?,?,?,1,10)')
                ->execute([$catId, $name, $description, $basePrice, $isPizza, $imagePath ?: null]);
            $productId = (int)$pdo->lastInsertId();
        }

        if ($sizes) {
            $pdo->prepare('DELETE FROM ilayas_product_sizes WHERE product_id=?')->execute([$productId]);
            $sIns = $pdo->prepare('INSERT INTO ilayas_product_sizes(product_id,size_name,price) VALUES(?,?,?)');
            foreach ($sizes as $sz) {
                $sName = trim((string)($sz['sizeName'] ?? $sz['size_name'] ?? ''));
                $sPrice = max(0.0, (float)($sz['price'] ?? 0));
                if ($sName !== '' && $sPrice > 0) {
                    $sIns->execute([$productId, $sName, $sPrice]);
                }
            }
        }

        $pdo->commit();
        $reply([
            'ok' => true,
            'product_id' => $productId,
            'products' => $aghaLoadMenuProducts($pdo),
            'deals' => $aghaLoadDeals($pdo),
        ]);
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        $reply(['ok' => false, 'error' => 'Could not save product/deal: ' . $e->getMessage()], 500);
    }
}

$aghaEnsureRiderLocationSchema = static function (PDO $pdo): void {
    try {
        $pdo->exec("CREATE TABLE IF NOT EXISTS ilayas_rider_locations (
            rider_id INT NOT NULL,
            order_id INT NOT NULL DEFAULT 0,
            latitude DECIMAL(10,7) NOT NULL,
            longitude DECIMAL(10,7) NOT NULL,
            speed_kmh DECIMAL(6,2) NULL,
            heading DECIMAL(6,2) NULL,
            accuracy_m DECIMAL(7,2) NULL,
            battery_pct TINYINT UNSIGNED NULL,
            recorded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (rider_id, order_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        $cols = $pdo->query("SHOW COLUMNS FROM ilayas_rider_locations")->fetchAll(PDO::FETCH_COLUMN);
        if (!in_array('speed_kmh', $cols, true)) {
            $pdo->exec("ALTER TABLE ilayas_rider_locations ADD COLUMN speed_kmh DECIMAL(6,2) NULL");
        }
        if (!in_array('heading', $cols, true)) {
            $pdo->exec("ALTER TABLE ilayas_rider_locations ADD COLUMN heading DECIMAL(6,2) NULL");
        }
        if (!in_array('accuracy_m', $cols, true)) {
            $pdo->exec("ALTER TABLE ilayas_rider_locations ADD COLUMN accuracy_m DECIMAL(7,2) NULL");
        }
        if (!in_array('battery_pct', $cols, true)) {
            $pdo->exec("ALTER TABLE ilayas_rider_locations ADD COLUMN battery_pct TINYINT UNSIGNED NULL");
        }
    } catch (Throwable $ignore) {
    }
};

// Rider App Endpoints
if ($action === 'rider_orders') {
    $riderId = (int)($_GET['rider_id'] ?? $input['rider_id'] ?? 0);
    $adminId = (int)($_GET['admin_id'] ?? $input['admin_id'] ?? 0);
    if ($riderId <= 0 && $adminId > 0) {
        $rQ = $pdo->prepare('SELECT id FROM ilayas_riders WHERE admin_id=? LIMIT 1');
        $rQ->execute([$adminId]);
        $riderId = (int)$rQ->fetchColumn();
    }
    if ($riderId > 0) {
        $st = $pdo->prepare("SELECT o.*,c.name customer_name,c.phone customer_phone FROM ilayas_orders o LEFT JOIN ilayas_customers c ON c.id=o.customer_id WHERE o.order_type='DELIVERY' AND o.rider_id=? AND o.status<>'Cancelled' ORDER BY o.id DESC LIMIT 40");
        $st->execute([$riderId]);
        $rows = $st->fetchAll();
    } else {
        $rows = $pdo->query("SELECT o.*,c.name customer_name,c.phone customer_phone FROM ilayas_orders o LEFT JOIN ilayas_customers c ON c.id=o.customer_id WHERE o.order_type='DELIVERY' AND o.status<>'Cancelled' ORDER BY o.id DESC LIMIT 40")->fetchAll();
    }
    $reply(['ok' => true, 'rider_id' => $riderId, 'orders' => $rows]);
}

if ($action === 'rider_update_status') {
    $orderId = (int)($input['order_id'] ?? 0);
    $status = (string)($input['status'] ?? '');
    $riderStatus = (string)($input['rider_status'] ?? $status);
    $collectedCash = !empty($input['collected_cash']);
    if ($orderId < 1 || !in_array($status, ['Confirmed', 'Out for Delivery', 'Delivered'], true)) {
        $reply(['ok' => false, 'error' => 'Invalid rider status update.'], 422);
    }
    if ($collectedCash) {
        $pdo->prepare("UPDATE ilayas_orders SET status=?,rider_status=?,payment_status='Paid',payment_method='Cash' WHERE id=?")
            ->execute([$status, $riderStatus, $orderId]);
    } else {
        $pdo->prepare('UPDATE ilayas_orders SET status=?,rider_status=? WHERE id=?')
            ->execute([$status, $riderStatus, $orderId]);
    }
    $reply(['ok' => true]);
}

if ($action === 'rider_locations') {
    $rows = [];
    try {
        $rows = $pdo->query("SELECT l.rider_id,l.order_id,l.latitude,l.longitude,l.speed_kmh,l.heading,l.accuracy_m,l.battery_pct,l.recorded_at,r.display_name AS rider_name,COALESCE(r.phone,'') AS rider_phone,o.order_number,o.status AS order_status,o.delivery_address,c.name AS customer_name FROM ilayas_rider_locations l INNER JOIN (SELECT rider_id, MAX(recorded_at) AS max_ts FROM ilayas_rider_locations GROUP BY rider_id) latest ON latest.rider_id=l.rider_id AND latest.max_ts=l.recorded_at INNER JOIN ilayas_riders r ON r.id=l.rider_id AND r.active=1 LEFT JOIN ilayas_orders o ON o.id=l.order_id LEFT JOIN ilayas_customers c ON c.id=o.customer_id ORDER BY l.recorded_at DESC LIMIT 50")->fetchAll();
    } catch (Throwable $e) {
        try {
            $rows = $pdo->query("SELECT l.rider_id,l.order_id,l.latitude,l.longitude,l.recorded_at,r.display_name AS rider_name,o.order_number FROM ilayas_rider_locations l INNER JOIN (SELECT rider_id, MAX(recorded_at) AS max_ts FROM ilayas_rider_locations GROUP BY rider_id) latest ON latest.rider_id=l.rider_id AND latest.max_ts=l.recorded_at INNER JOIN ilayas_riders r ON r.id=l.rider_id AND r.active=1 LEFT JOIN ilayas_orders o ON o.id=l.order_id ORDER BY l.recorded_at DESC LIMIT 50")->fetchAll();
        } catch (Throwable $e2) {
        }
    }
    $reply(['ok' => true, 'locations' => $rows, 'server_time' => date('Y-m-d H:i:s')]);
}

if ($action === 'rider_location') {
    $riderId = (int)($input['rider_id'] ?? 0);
    $adminId = (int)($input['admin_id'] ?? 0);
    if ($riderId <= 0 && $adminId > 0) {
        $rQ = $pdo->prepare('SELECT id FROM ilayas_riders WHERE admin_id=? LIMIT 1');
        $rQ->execute([$adminId]);
        $riderId = (int)$rQ->fetchColumn();
    }
    $orderId = max(0, (int)($input['order_id'] ?? 0));
    $lat = (float)($input['latitude'] ?? 0);
    $lng = (float)($input['longitude'] ?? 0);
    if ($riderId < 1 || abs($lat) > 90 || abs($lng) > 180 || ($lat == 0.0 && $lng == 0.0)) {
        $reply(['ok' => false, 'error' => 'Invalid rider GPS coordinates.'], 422);
    }

    $aghaEnsureRiderLocationSchema($pdo);

    $speedKmh = null;
    if (isset($input['speed_kmh']) && is_numeric($input['speed_kmh'])) {
        $speedKmh = max(0.0, min(160.0, round((float)$input['speed_kmh'], 2)));
    } elseif (isset($input['speed_mps']) && is_numeric($input['speed_mps'])) {
        $speedKmh = max(0.0, min(160.0, round((float)$input['speed_mps'] * 3.6, 2)));
    } elseif (isset($input['speed']) && is_numeric($input['speed'])) {
        $rawSpd = (float)$input['speed'];
        $unit = strtolower(trim((string)($input['speed_unit'] ?? 'mps')));
        $speedKmh = $unit === 'kmh' || $unit === 'km/h'
            ? max(0.0, min(160.0, round($rawSpd, 2)))
            : max(0.0, min(160.0, round($rawSpd * 3.6, 2)));
    }

    $heading = null;
    if (isset($input['heading']) && is_numeric($input['heading'])) {
        $heading = round(fmod(((float)$input['heading']) + 360.0, 360.0), 1);
    } elseif (isset($input['bearing']) && is_numeric($input['bearing'])) {
        $heading = round(fmod(((float)$input['bearing']) + 360.0, 360.0), 1);
    }

    $accuracyM = null;
    if (isset($input['accuracy_m']) && is_numeric($input['accuracy_m'])) {
        $accuracyM = max(0.0, min(5000.0, round((float)$input['accuracy_m'], 1)));
    } elseif (isset($input['accuracy']) && is_numeric($input['accuracy'])) {
        $accuracyM = max(0.0, min(5000.0, round((float)$input['accuracy'], 1)));
    }

    $batteryPct = null;
    if (isset($input['battery_pct']) && is_numeric($input['battery_pct'])) {
        $batteryPct = max(0, min(100, (int)round((float)$input['battery_pct'])));
    } elseif (isset($input['battery']) && is_numeric($input['battery'])) {
        $batteryPct = max(0, min(100, (int)round((float)$input['battery'])));
    }

    // Fallback speed computation from previous GPS point if device didn't supply speed
    if ($speedKmh === null) {
        try {
            $prevQ = $pdo->prepare('SELECT latitude, longitude, UNIX_TIMESTAMP(recorded_at) AS prev_ts FROM ilayas_rider_locations WHERE rider_id=? ORDER BY recorded_at DESC LIMIT 1');
            $prevQ->execute([$riderId]);
            $prev = $prevQ->fetch();
            if ($prev) {
                $dt = time() - (int)$prev['prev_ts'];
                if ($dt >= 2 && $dt <= 120) {
                    $pLat = deg2rad((float)$prev['latitude']);
                    $pLng = deg2rad((float)$prev['longitude']);
                    $cLat = deg2rad($lat);
                    $cLng = deg2rad($lng);
                    $a = sin(($cLat - $pLat) / 2) ** 2 + cos($pLat) * cos($cLat) * (sin(($cLng - $pLng) / 2) ** 2);
                    $distKm = 6371.0 * 2.0 * atan2(sqrt($a), sqrt(max(0.0, 1.0 - $a)));
                    $computed = round($distKm / ($dt / 3600.0), 1);
                    if ($computed <= 140.0) {
                        $speedKmh = $computed < 1.5 ? 0.0 : $computed;
                    }
                }
            }
        } catch (Throwable $ignore) {
        }
    }

    try {
        $pdo->prepare('INSERT INTO ilayas_rider_locations(rider_id,order_id,latitude,longitude,speed_kmh,heading,accuracy_m,battery_pct) VALUES(?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE latitude=VALUES(latitude),longitude=VALUES(longitude),speed_kmh=VALUES(speed_kmh),heading=VALUES(heading),accuracy_m=VALUES(accuracy_m),battery_pct=COALESCE(VALUES(battery_pct),battery_pct),recorded_at=CURRENT_TIMESTAMP')
            ->execute([$riderId, $orderId, $lat, $lng, $speedKmh, $heading, $accuracyM, $batteryPct]);
    } catch (Throwable $e) {
        $pdo->prepare('INSERT INTO ilayas_rider_locations(rider_id,order_id,latitude,longitude) VALUES(?,?,?,?) ON DUPLICATE KEY UPDATE latitude=VALUES(latitude),longitude=VALUES(longitude),recorded_at=CURRENT_TIMESTAMP')
            ->execute([$riderId, $orderId, $lat, $lng]);
    }
    $reply([
        'ok' => true,
        'rider_id' => $riderId,
        'order_id' => $orderId,
        'speed_kmh' => $speedKmh,
        'heading' => $heading,
        'accuracy_m' => $accuracyM,
        'battery_pct' => $batteryPct,
        'recorded_at' => date('Y-m-d H:i:s'),
    ]);
}

if ($action === 'assign_rider') {
    $orderId = (int)($input['order_id'] ?? 0);
    $riderId = (int)($input['rider_id'] ?? 0);
    if ($orderId < 1 || $riderId < 1) {
        $reply(['ok' => false, 'error' => 'Select order and rider.'], 422);
    }

    $ordChk = $pdo->prepare('SELECT id, order_type, status FROM ilayas_orders WHERE id=? LIMIT 1');
    $ordChk->execute([$orderId]);
    $ordRow = $ordChk->fetch();
    if (!$ordRow) {
        $reply(['ok' => false, 'error' => 'Order not found on server (sync orders and retry).'], 404);
    }

    $rChk = $pdo->prepare('SELECT id, display_name FROM ilayas_riders WHERE id=? OR admin_id=? LIMIT 1');
    $rChk->execute([$riderId, $riderId]);
    $rRow = $rChk->fetch();
    if (!$rRow) {
        $reply(['ok' => false, 'error' => 'Selected rider was not found in database. Create rider in Manager Console or Riders Roster.'], 422);
    }
    $resolvedRiderId = (int)$rRow['id'];
    $riderName = (string)($rRow['display_name'] ?? 'Rider');

    $stmt = $pdo->prepare(
        "UPDATE ilayas_orders
         SET rider_id=?,
             rider_status='Assigned',
             order_type=CASE WHEN order_type='' OR order_type IS NULL OR UPPER(order_type) IN ('ONLINE','WEB') THEN 'DELIVERY' ELSE order_type END,
             status=CASE WHEN status='Pending' THEN 'Confirmed' ELSE status END
         WHERE id=?"
    );
    $stmt->execute([$resolvedRiderId, $orderId]);
    $reply([
        'ok' => true,
        'order_id' => $orderId,
        'rider_id' => $resolvedRiderId,
        'rider_name' => $riderName,
        'rider_status' => 'Assigned',
    ]);
}

if ($action === 'add_rider') {
    $name = trim((string)($input['name'] ?? $input['display_name'] ?? ''));
    $phone = preg_replace('/[^0-9+\\- ]/', '', (string)($input['phone'] ?? '')) ?? '';
    if ($name === '') {
        $reply(['ok' => false, 'error' => 'Rider name is required.'], 422);
    }
    $pdo->beginTransaction();
    try {
        $baseUser = preg_replace('/[^a-z0-9]/', '', strtolower($name)) ?: 'rider';
        $username = $baseUser . random_int(10, 99);
        $hash = password_hash('rider1234', PASSWORD_BCRYPT);
        $pdo->prepare('INSERT INTO ilayas_admins(username,password_hash,role,active) VALUES(?,?,?,1)')
            ->execute([$username, $hash, 'Rider']);
        $adminId = (int)$pdo->lastInsertId();

        $hasPhoneCol = false;
        try {
            $hasPhoneCol = (bool)$pdo->query("SHOW COLUMNS FROM ilayas_riders LIKE 'phone'")->fetch();
        } catch (Throwable $ignore) {}
        if ($hasPhoneCol) {
            $pdo->prepare('INSERT INTO ilayas_riders(admin_id,display_name,phone,active) VALUES(?,?,?,1)')
                ->execute([$adminId, $name, $phone]);
        } else {
            $pdo->prepare('INSERT INTO ilayas_riders(admin_id,display_name,active) VALUES(?,?,1)')
                ->execute([$adminId, $name]);
        }
        $riderId = (int)$pdo->lastInsertId();
        $pdo->commit();
        $reply([
            'ok' => true,
            'rider' => [
                'id' => $riderId,
                'admin_id' => $adminId,
                'name' => $name,
                'phone' => $phone,
                'active' => 1,
            ],
        ]);
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        $reply(['ok' => false, 'error' => 'Could not add rider: ' . $e->getMessage()], 500);
    }
}

if ($action === 'toggle_rider') {
    $riderId = (int)($input['rider_id'] ?? 0);
    if ($riderId < 1) $reply(['ok' => false, 'error' => 'Invalid rider_id.'], 422);
    $cur = $pdo->prepare('SELECT active, admin_id FROM ilayas_riders WHERE id=? LIMIT 1');
    $cur->execute([$riderId]);
    $row = $cur->fetch();
    if (!$row) $reply(['ok' => false, 'error' => 'Rider not found.'], 404);
    $next = ((int)$row['active'] === 1) ? 0 : 1;
    $pdo->prepare('UPDATE ilayas_riders SET active=? WHERE id=?')->execute([$next, $riderId]);
    if (!empty($row['admin_id'])) {
        try { $pdo->prepare('UPDATE ilayas_admins SET active=? WHERE id=?')->execute([$next, (int)$row['admin_id']]); } catch (Throwable $ignore) {}
    }
    $reply(['ok' => true, 'active' => $next]);
}

if ($action === 'manager_summary' || $action === 'manager_orders') {
    $orders = $aghaFetchRecentOrders($pdo, 180);
    $posBills = array_values(array_filter($orders, static fn($o) => ($o['source'] ?? '') === 'POS'));
    $onlineOrders = array_values(array_filter($orders, static fn($o) => in_array($o['source'] ?? '', ['WEB', 'MOBILE_APP', 'WHATSAPP'], true)));
    $waiterOrders = array_values(array_filter($orders, static fn($o) => ($o['source'] ?? '') === 'WAITER'));
    $sumFn = static function (array $list): array {
        $gross = 0.0; $paid = 0.0; $unpaid = 0.0;
        foreach ($list as $o) {
            $gt = (float)($o['grand_total'] ?? 0);
            $gross += $gt;
            if (($o['payment_status'] ?? '') === 'Paid') $paid += $gt; else $unpaid += $gt;
        }
        return ['count' => count($list), 'gross' => $gross, 'collected' => $paid, 'pending' => $unpaid];
    };
    $reply([
        'ok' => true,
        'orders' => $orders,
        'pos_bills' => $posBills,
        'channel_totals' => [
            'all' => $sumFn($orders),
            'pos' => $sumFn($posBills),
            'online' => $sumFn($onlineOrders),
            'waiter' => $sumFn($waiterOrders),
        ],
    ]);
}

if ($action === 'take_payment') {
    $orderId = (int)($input['order_id'] ?? 0);
    if ($orderId < 1) $reply(['ok' => false, 'error' => 'Invalid order_id.'], 422);
    $collectedById = (int)($input['collected_by_id'] ?? $input['cashier_id'] ?? $input['staff_id'] ?? 0);
    $collectedByName = trim((string)($input['collected_by'] ?? $input['cashier_name'] ?? $input['sent_by'] ?? ''));
    if ($collectedByName === '' && $collectedById > 0) {
        try {
            $uQ = $pdo->prepare('SELECT username FROM ilayas_admins WHERE id=? LIMIT 1');
            $uQ->execute([$collectedById]);
            $uName = $uQ->fetchColumn();
            if ($uName !== false) $collectedByName = trim((string)$uName);
        } catch (Throwable $ignore) {}
    }

    $pdo->prepare("UPDATE ilayas_orders SET payment_status='Paid',payment_method='Cash' WHERE id=?")->execute([$orderId]);
    try {
        if ($collectedByName !== '' && $pdo->query("SHOW COLUMNS FROM ilayas_orders LIKE 'collected_by'")->fetch()) {
            $pdo->prepare('UPDATE ilayas_orders SET collected_by=? WHERE id=?')->execute([substr($collectedByName, 0, 80), $orderId]);
        }
        if ($collectedById > 0 && $pdo->query("SHOW COLUMNS FROM ilayas_orders LIKE 'collected_by_id'")->fetch()) {
            $pdo->prepare('UPDATE ilayas_orders SET collected_by_id=? WHERE id=?')->execute([$collectedById, $orderId]);
        }
        $gtQ = $pdo->prepare('SELECT grand_total FROM ilayas_orders WHERE id=? LIMIT 1');
        $gtQ->execute([$orderId]);
        $gtVal = (float)$gtQ->fetchColumn();
        $hasPay = $pdo->prepare('SELECT id FROM ilayas_payments WHERE order_id=? LIMIT 1');
        $hasPay->execute([$orderId]);
        if ($hasPay->fetchColumn() === false) {
            $pdo->prepare("INSERT INTO ilayas_payments(order_id,amount,method,received_by) VALUES(?,?, 'Cash', ?)")
                ->execute([$orderId, $gtVal, $collectedById > 0 ? $collectedById : null]);
        } elseif ($collectedById > 0) {
            $pdo->prepare('UPDATE ilayas_payments SET received_by=? WHERE order_id=?')->execute([$collectedById, $orderId]);
        }
    } catch (Throwable $ignore) {}

    $queueId = null;
    if (!empty($input['auto_print']) && function_exists('agha_enqueue_order_print_jobs')) {
        $paperW = (int)($input['paper_width_mm'] ?? 0);
        $qIds = agha_enqueue_order_print_jobs($pdo, $orderId, 'receipt', $collectedById, $collectedByName, '', true, $paperW);
        $queueId = is_array($qIds) ? ($qIds[0] ?? null) : null;
    }
    $reply(['ok' => true, 'collected_by' => $collectedByName, 'queue_id' => $queueId]);
}

if ($action === 'update_status') {
    $orderId = (int)($input['order_id'] ?? 0);
    $status = (string)($input['status'] ?? '');
    if ($orderId < 1 || !in_array($status, ['Pending', 'Confirmed', 'Out for Delivery', 'Delivered', 'Cancelled'], true)) {
        $reply(['ok' => false, 'error' => 'Invalid order or status.'], 422);
    }
    $pdo->prepare('UPDATE ilayas_orders SET status=? WHERE id=?')->execute([$status, $orderId]);
    $reply(['ok' => true]);
}

if ($action === 'delete_order') {
    $reply([
        'ok' => false,
        'error' => 'Single-order deletion is disabled to protect shift integrity. Use Night Close to clear all shift orders.',
    ], 403);
}

if ($action === 'night_close' || $action === 'delete_all_orders' || $action === 'clear_orders') {
    // Instant permanent wipe of order history & print queue while keeping Customers, Menu, Riders, Tables & Staff 100% intact
    $mode = (string)($input['mode'] ?? 'delete_all');
    @set_time_limit(120);
    try {
        try { $pdo->exec('SET FOREIGN_KEY_CHECKS=0'); } catch (Throwable $ignore) {}

        // Discover any tables in current schema with foreign keys referencing ilayas_orders or ilayas_order_items
        $fkChildRefs = [];
        try {
            $fkSql = "SELECT TABLE_NAME, COLUMN_NAME, REFERENCED_TABLE_NAME FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = DATABASE() AND REFERENCED_TABLE_NAME IN ('ilayas_orders','ilayas_order_items')";
            foreach ($pdo->query($fkSql) as $fk) {
                $tName = preg_replace('/[^a-zA-Z0-9_]/', '', (string)($fk['TABLE_NAME'] ?? ''));
                $cName = preg_replace('/[^a-zA-Z0-9_]/', '', (string)($fk['COLUMN_NAME'] ?? ''));
                $refName = (string)($fk['REFERENCED_TABLE_NAME'] ?? '');
                if ($tName !== '' && $cName !== '' && $tName !== 'ilayas_orders') {
                    $fkChildRefs[] = ['table' => $tName, 'col' => $cName, 'ref' => $refName];
                }
            }
        } catch (Throwable $ignore) {}

        $deleteError = '';

        if ($mode === 'delete_today') {
            $ids = $pdo->query("SELECT id FROM ilayas_orders WHERE DATE(created_at)=CURRENT_DATE")->fetchAll(PDO::FETCH_COLUMN);
            $deletedCount = count($ids);
            if ($ids) {
                $marks = implode(',', array_fill(0, count($ids), '?'));
                // Clear dynamic FK child rows first
                foreach ($fkChildRefs as $fk) {
                    if ($fk['ref'] === 'ilayas_order_items') {
                        try {
                            $pdo->prepare("DELETE child FROM \`{$fk['table']}\` child INNER JOIN ilayas_order_items oi ON oi.id = child.\`{$fk['col']}\` WHERE oi.order_id IN ($marks)")->execute($ids);
                        } catch (Throwable $ignore) {}
                    }
                }
                foreach ($fkChildRefs as $fk) {
                    if ($fk['ref'] === 'ilayas_orders') {
                        try {
                            $pdo->prepare("DELETE FROM \`{$fk['table']}\` WHERE \`{$fk['col']}\` IN ($marks)")->execute($ids);
                        } catch (Throwable $ignore) {}
                    }
                }
                $safeBatchSqls = [
                    "DELETE oio FROM ilayas_order_item_options oio INNER JOIN ilayas_order_items oi ON oi.id = oio.order_item_id WHERE oi.order_id IN ($marks)",
                    "DELETE FROM ilayas_order_items WHERE order_id IN ($marks)",
                    "DELETE FROM ilayas_kitchen_orders WHERE order_id IN ($marks)",
                    "DELETE FROM ilayas_printer_queue WHERE order_id IN ($marks)",
                    "DELETE FROM ilayas_payments WHERE order_id IN ($marks)",
                    "DELETE FROM ilayas_receipts WHERE order_id IN ($marks)",
                    "DELETE FROM ilayas_order_audit WHERE order_id IN ($marks)",
                    "DELETE FROM ilayas_rider_locations WHERE order_id IN ($marks)",
                ];
                foreach ($safeBatchSqls as $sql) {
                    try { $pdo->prepare($sql)->execute($ids); } catch (Throwable $ignore) {}
                }
                $pdo->prepare("DELETE FROM ilayas_orders WHERE id IN ($marks)")->execute($ids);
            }
            $remaining = (int)$pdo->query("SELECT COUNT(*) FROM ilayas_orders WHERE DATE(created_at)=CURRENT_DATE")->fetchColumn();
        } else {
            // Full delete: clear all child tables first (dynamic FK + known child tables), then ilayas_orders
            $deletedCount = (int)$pdo->query("SELECT COUNT(*) FROM ilayas_orders")->fetchColumn();
            foreach ($fkChildRefs as $fk) {
                if ($fk['ref'] === 'ilayas_order_items') {
                    try { $pdo->exec("DELETE FROM \`{$fk['table']}\`"); } catch (Throwable $ignore) {}
                }
            }
            foreach ($fkChildRefs as $fk) {
                if ($fk['ref'] === 'ilayas_orders') {
                    try { $pdo->exec("DELETE FROM \`{$fk['table']}\`"); } catch (Throwable $ignore) {}
                }
            }
            $childTables = [
                'ilayas_order_item_options',
                'ilayas_order_items',
                'ilayas_kitchen_orders',
                'ilayas_printer_queue',
                'ilayas_payments',
                'ilayas_receipts',
                'ilayas_order_audit',
                'ilayas_rider_locations',
            ];
            foreach ($childTables as $tbl) {
                try {
                    $pdo->exec("DELETE FROM \`$tbl\`");
                } catch (Throwable $ignore) {
                }
            }
            // Also free any occupied dine-in tables if columns exist
            try { $pdo->exec("UPDATE ilayas_tables SET status='Available', active_guests=0, latest_ticket_at=NULL"); } catch (Throwable $ignore) {}

            try {
                $pdo->exec("DELETE FROM ilayas_orders");
            } catch (Throwable $delErr) {
                $deleteError = $delErr->getMessage();
                // Fallback to TRUNCATE if DELETE threw on some hosting setups
                try {
                    $pdo->exec("TRUNCATE TABLE ilayas_orders");
                    $deleteError = '';
                } catch (Throwable $truncErr) {
                    if ($deleteError === '') $deleteError = $truncErr->getMessage();
                }
            }
            $remaining = (int)$pdo->query("SELECT COUNT(*) FROM ilayas_orders")->fetchColumn();
        }

        try {
            $latestOrdId = (int)$pdo->query("SELECT COALESCE(MAX(id), 0) FROM ilayas_orders")->fetchColumn();
            $pdo->prepare("INSERT INTO ilayas_settings(setting_key, setting_value) VALUES('auto_print_last_order_id', ?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)")
                ->execute([(string)$latestOrdId]);
        } catch (Throwable $ignore) {}

        try { $pdo->exec('SET FOREIGN_KEY_CHECKS=1'); } catch (Throwable $ignore) {}

        if ($remaining > 0) {
            $reply([
                'ok' => false,
                'error' => 'Could not delete orders from MySQL (remaining: ' . $remaining . ')' . ($deleteError !== '' ? ': ' . $deleteError : '. Check DB DELETE permissions or FK constraints on ilayas_orders.'),
                'remaining_orders' => $remaining,
            ], 500);
        }

        $reply(['ok' => true, 'affected' => $deletedCount, 'remaining_orders' => 0, 'mode' => $mode]);
    } catch (Throwable $e) {
        try { $pdo->exec('SET FOREIGN_KEY_CHECKS=1'); } catch (Throwable $ignore) {}
        if ($pdo->inTransaction()) $pdo->rollBack();
        $reply(['ok' => false, 'error' => 'Night close failed: ' . $e->getMessage()], 500);
    }
}

$reply(['ok' => false, 'error' => 'Unknown action.'], 422);
`;
}

export function buildCustomerLookupPhp(): string {
  return `<?php
declare(strict_types=1);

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

$user = function_exists('staff_user') ? staff_user() : null;
$authHeader = (string)($_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '');
$bearerToken = stripos($authHeader, 'Bearer ') === 0 ? trim(substr($authHeader, 7)) : '';
$token = trim((string)($_SERVER['HTTP_X_PRINTER_TOKEN'] ?? $_SERVER['REDIRECT_HTTP_X_PRINTER_TOKEN'] ?? $bearerToken ?: ($_GET['token'] ?? '')));
$bridgeToken = function_exists('setting')
    ? trim((string)setting('cashier_printer_bridge_token'))
    : (function_exists('agha_setting') ? trim((string)agha_setting('cashier_printer_bridge_token')) : '');
if (!$user && ($token === '' || $bridgeToken === '' || !hash_equals($bridgeToken, $token))) {
    http_response_code(403);
    echo json_encode(['ok' => false, 'error' => 'Unauthorized']);
    exit;
}

$phone = preg_replace('/[^0-9+]/', '', (string)($_GET['phone'] ?? '')) ?? '';
if (strlen($phone) < 4) {
    echo json_encode(['ok' => true, 'matches' => []]);
    exit;
}

$stmt = db()->prepare(
    "SELECT c.id, c.name, c.phone,
            (SELECT o.delivery_address FROM ilayas_orders o
             WHERE o.customer_id = c.id AND o.order_type = 'DELIVERY'
               AND o.delivery_address IS NOT NULL AND o.delivery_address <> ''
             ORDER BY o.created_at DESC LIMIT 1) AS last_address,
            (SELECT COUNT(*) FROM ilayas_orders o2 WHERE o2.customer_id = c.id) AS total_orders
     FROM ilayas_customers c
     WHERE c.phone LIKE ?
     ORDER BY c.id DESC LIMIT 10"
);
$stmt->execute(['%' . $phone . '%']);
echo json_encode(['ok' => true, 'matches' => $stmt->fetchAll()], JSON_UNESCAPED_UNICODE);
`;
}

export function buildApiTestPhp(): string {
  return `<?php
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
`;
}

export function getPhpApiFiles(): PhpSnippetFile[] {
  return [
    {
      id: 'db',
      filename: 'db.php',
      serverPath: '/includes/db.php',
      summary: 'Production MySQL PDO connection for agha.pizza with utf8mb4, PKT (+05:00) timezone, and CORS helpers.',
      code: buildDbPhp(),
    },
    {
      id: 'pos-auth',
      filename: 'pos-auth.php',
      serverPath: '/admin/api/pos-auth.php',
      summary: 'Staff login API & ?action=ping health check with fatal-error JSON catcher (never returns empty response).',
      code: buildPosAuthPhp(),
    },
    {
      id: 'api-test',
      filename: 'api-test.php',
      serverPath: '/admin/api/api-test.php',
      summary: 'Standalone zero-dependency API diagnostic script to pinpoint PHP/DB/bootstrap issues.',
      code: buildApiTestPhp(),
    },
    {
      id: 'printer-sync',
      filename: 'printer-sync.php',
      serverPath: '/admin/api/printer-sync.php',
      summary: 'Saves the PC connected printer into ilayas_settings so Website, Mobile App, and POS share one printer.',
      code: buildPrinterSyncPhp(),
    },
    {
      id: 'printer-queue',
      filename: 'printer-queue.php',
      serverPath: '/admin/api/printer-queue.php',
      summary: 'Updated printer queue API with Mobile App auto-enqueue, PC claim/complete, and queue listing.',
      code: buildUpdatedPrinterQueuePhp(),
    },
    {
      id: 'pos-desktop',
      filename: 'pos-desktop.php',
      serverPath: '/admin/api/pos-desktop.php',
      summary: 'Full Agha POS Desktop, Waiter & Manager sync API: orders, deals, menu, riders, GPS/location, print queue, payment, and night-close cleanup.',
      code: buildPosDesktopPhp(),
    },
    {
      id: 'customer-lookup',
      filename: 'customer-lookup.php',
      serverPath: '/admin/api/customer-lookup.php',
      summary: 'Fast phone lookup API returning saved customer name and latest delivery address.',
      code: buildCustomerLookupPhp(),
    },
  ];
}

export function buildElectronMainJs(settings: PrinterBridgeSettings): string {
  return `const { app, BrowserWindow, ipcMain } = require('electron');
const http = require('http');
const os = require('os');
const path = require('path');
const fs = require('fs');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let mainWindow = null;
let bridgeConfig = {
  serverUrl: ${JSON.stringify(settings.serverUrl)},
  bridgeToken: ${JSON.stringify(settings.bridgeToken)},
  kitchenPrinterName: ${JSON.stringify(settings.kitchenPrinterName)},
  cashierPrinterName: ${JSON.stringify(settings.cashierPrinterName)},
  kitchenPrinters: ${JSON.stringify(settings.kitchenPrinters || [])},
  receiptPrinters: ${JSON.stringify(settings.receiptPrinters || [])},
  paperWidthMm: ${settings.paperWidthMm},
  pollIntervalSec: ${settings.pollIntervalSec},
  autoPrintEnabled: ${settings.autoPrintEnabled}
};

let pollerStatus = {
  isDesktop: true,
  running: false,
  isPolling: false,
  lastPollAt: null,
  lastPollOk: null,
  lastError: '',
  lastPrintedOrder: '',
  lastPrintedKind: '',
  lastPrintedAt: null,
  lastPrinterUsed: '',
  printedCount: 0,
  activePrintersCount: 0
};

function emitPollerStatus(extraEvent) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    try {
      mainWindow.webContents.send('agha:poller-status', { status: pollerStatus, event: extraEvent || null });
    } catch (_) {}
  }
}

const VIRTUAL_PRINTER_RE = /(microsoft print to pdf|microsoft xps|onenote|fax|send to onenote|adobe pdf|foxit|cutepdf|pdfcreator)/i;
const PLACEHOLDER_PRINTER_NAMES = new Set(['', 'default printer', 'windows default', 'xp-80c kitchen', 'xp-80c counter']);

function filterActivePrinters(printers) {
  const all = Array.isArray(printers) ? printers : [];
  const nonVirtual = all.filter((p) => {
    const name = String(p?.name || '').trim();
    return Boolean(name) && !VIRTUAL_PRINTER_RE.test(name);
  });
  const readyPhysical = nonVirtual.filter((p) => !(typeof p.status === 'number' && (p.status === 5 || (p.status & 0x80) !== 0)));
  const chosen = readyPhysical.length > 0 ? readyPhysical : nonVirtual.length > 0 ? nonVirtual : all;
  return chosen.slice().sort((a, b) => Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault)));
}

async function getInstalledPrintersSafe() {
  if (!mainWindow || mainWindow.isDestroyed()) return { raw: [], active: [] };
  try {
    const raw = await mainWindow.webContents.getPrintersAsync();
    const active = filterActivePrinters(raw);
    pollerStatus.activePrintersCount = active.length;
    return { raw: Array.isArray(raw) ? raw : [], active };
  } catch (_) {
    return { raw: [], active: [] };
  }
}

async function resolvePrinterDeviceName(requestedName) {
  const { raw, active } = await getInstalledPrintersSafe();
  const cleaned = String(requestedName || '').trim();
  const lowered = cleaned.toLowerCase();
  if (cleaned && !PLACEHOLDER_PRINTER_NAMES.has(lowered)) {
    const exactPhysical = active.find((p) => p.name === cleaned);
    if (exactPhysical) return exactPhysical.name;
    const exactRaw = raw.find((p) => p.name === cleaned);
    if (exactRaw) return exactRaw.name;
    const ciPhysical = active.find((p) => String(p.name || '').trim().toLowerCase() === lowered);
    if (ciPhysical) return ciPhysical.name;
    const partialPhysical = active.find((p) => {
      const pn = String(p.name || '').trim().toLowerCase();
      return pn.includes(lowered) || lowered.includes(pn);
    });
    if (partialPhysical) return partialPhysical.name;
  }
  const defaultPhysical = active.find((p) => p.isDefault) || active[0];
  if (defaultPhysical?.name) return defaultPhysical.name;
  const anyDefault = raw.find((p) => p.isDefault) || raw[0];
  return anyDefault?.name ? String(anyDefault.name) : '';
}

const configPath = path.join(app.getPath('userData'), 'agha-pos-bridge.json');
try {
  if (fs.existsSync(configPath)) {
    bridgeConfig = { ...bridgeConfig, ...JSON.parse(fs.readFileSync(configPath, 'utf8')) };
  }
} catch (_) {}

function saveConfig(next) {
  bridgeConfig = { ...bridgeConfig, ...(next || {}) };
  try { fs.writeFileSync(configPath, JSON.stringify(bridgeConfig, null, 2)); } catch (_) {}
}

// Local HTTP Printer Discovery Server (127.0.0.1:38471/printers)
function startLocalPrinterServer() {
  const server = http.createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

    if (req.url === '/printers' && req.method === 'GET') {
      const { active } = await getInstalledPrintersSafe();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, printers: active.map(p => ({ name: p.name, displayName: p.displayName || p.name, isDefault: Boolean(p.isDefault), status: p.status })) }));
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  });
  server.on('error', () => {});
  server.listen(38471, '127.0.0.1');
}

function escHtml(v) {
  return String(v || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildHtmlFromServerTicket(ticket, wMm, logoDataUrl) {
  const is58 = wMm <= 60;
  const sideMargin = is58 ? 3.5 : 4;
  const printMm = is58 ? 50 : 72;
  const kind = ticket.kind === 'kot' ? 'kot' : 'receipt';
  const items = Array.isArray(ticket.items) ? ticket.items : [];

  if (kind === 'kot') {
    const groups = new Map();
    for (const it of items) {
      const cat = String(it.category || 'ITEMS').toUpperCase();
      if (!groups.has(cat)) groups.set(cat, []);
      groups.get(cat).push(it);
    }
    let catHtml = '';
    for (const [cat, list] of groups.entries()) {
      const rows = list
        .map((it) => {
          const lbl = (String(it.name || '') + (it.size_name ? ' (' + it.size_name + ')' : '')).toUpperCase();
          const note = it.note ? '<div class="note">NOTE: ' + escHtml(it.note) + '</div>' : '';
          return '<div class="kot-item"><div class="kot-item-row"><span class="kot-item-name">' + escHtml(lbl) + '</span><span class="kot-item-qty">x' + Math.round(Number(it.qty || 1)) + '</span></div>' + note + '</div>';
        })
        .join('');
      catHtml += '<div class="cat-title">' + escHtml(cat) + '</div><div class="kot-head-box"><span>Item Name</span><span>Qty</span></div>' + rows;
    }
    const isDineIn = ticket.service_type === 'DINE_IN';
    return '<!doctype html><html><head><meta charset="utf-8" /><style>' +
      '@page{size:' + wMm + 'mm auto;margin:2mm ' + sideMargin + 'mm 4mm ' + sideMargin + 'mm;}' +
      '*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact;}' +
      'html,body{margin:0 auto;padding:0;width:100%;max-width:' + printMm + 'mm;overflow-x:hidden;font-family:"Segoe UI",Arial,Helvetica,sans-serif;color:#000;background:#fff;font-size:' + (is58 ? '10px' : '11.5px') + ';line-height:1.3;}' +
      '.kot-box{border:1.5px solid #000;text-align:center;font-size:' + (is58 ? '15px' : '18px') + ';font-weight:800;padding:3px 0;letter-spacing:.04em;}' +
      '.svc-title{text-align:center;font-size:' + (is58 ? '12px' : '13.5px') + ';font-weight:800;margin:4px 0 2px;}' +
      '.rule{border-top:1.5px solid #000;margin:4px 0;}.dot-rule{border-top:1px dashed #000;margin:5px 0 4px;}' +
      '.dbl-rule{border-top:1.5px solid #000;border-bottom:1px solid #000;height:3px;margin:7px 0 4px;}' +
      '.kv{display:flex;justify-content:space-between;padding:1px 0;font-size:' + (is58 ? '10px' : '11.5px') + ';}' +
      '.kv-k{font-weight:600;}.kv-v{font-weight:800;font-variant-numeric:tabular-nums;}' +
      '.cat-title{text-align:center;font-size:' + (is58 ? '11px' : '12.5px') + ';font-weight:800;margin:5px 0 2px;}' +
      '.kot-head-box{border:1px solid #000;display:flex;justify-content:space-between;padding:2px 4px;font-size:' + (is58 ? '10px' : '11px') + ';font-weight:700;margin-bottom:4px;}' +
      '.kot-item{padding:2.5px 0;border-bottom:1px dotted #888;}.kot-item:last-child{border-bottom:none;}' +
      '.kot-item-row{display:flex;justify-content:space-between;gap:8px;font-size:' + (is58 ? '11px' : '12.5px') + ';font-weight:800;}' +
      '.kot-item-name{flex:1;word-break:break-word;}.kot-item-qty{white-space:nowrap;font-variant-numeric:tabular-nums;}' +
      '.note{font-size:' + (is58 ? '9px' : '10px') + ';font-weight:700;padding-left:4px;margin-top:1px;}' +
      '.order-note{border:1px dashed #000;padding:3px 4px;font-size:' + (is58 ? '9.5px' : '10.5px') + ';font-weight:700;margin-top:5px;}' +
      '.foot{display:flex;justify-content:space-between;font-size:' + (is58 ? '8.5px' : '9.5px') + ';font-weight:600;}' +
      '</style></head><body>' +
      '<div class="kot-box">KOT</div>' +
      '<div class="svc-title">' + escHtml(ticket.svc_kot || 'ORDER') + '</div><div class="rule"></div>' +
      '<div class="kv"><span class="kv-k">Order #</span><span class="kv-v">' + escHtml(ticket.order_number) + '</span></div>' +
      '<div class="kv"><span class="kv-k">Cashier</span><span class="kv-v">' + escHtml(ticket.cashier_name || 'CASHIER') + '</span></div>' +
      (isDineIn ? '<div class="kv"><span class="kv-k">Table #</span><span class="kv-v">' + escHtml(ticket.table_label || 'Table 1') + '</span></div>' : '') +
      (ticket.waiter_name ? '<div class="kv"><span class="kv-k">Waiter</span><span class="kv-v">' + escHtml(ticket.waiter_name) + '</span></div>' : '') +
      '<div class="kv"><span class="kv-k">Service</span><span class="kv-v">' + escHtml(ticket.svc_kot || '') + '</span></div>' +
      '<div class="dot-rule"></div>' + catHtml +
      (ticket.notes ? '<div class="order-note">NOTE: ' + escHtml(ticket.notes) + '</div>' : '') +
      '<div class="dbl-rule"></div><div class="foot"><span>' + escHtml(ticket.created_at) + '</span><span>Print #' + (ticket.print_count || 1) + '</span></div></body></html>';
  }

  let totalQty = 0;
  const rowsHtml = items
    .map((it) => {
      const q = Math.round(Number(it.qty || 1));
      totalQty += q;
      const lbl = (String(it.name || '') + (it.size_name ? ' (' + it.size_name + ')' : '')).toUpperCase();
      return '<tr><td class="col-item">' + escHtml(lbl) + (it.note ? '<div class="item-note">NOTE: ' + escHtml(it.note) + '</div>' : '') + '</td>' +
        '<td class="col-qty">' + q + '</td>' +
        '<td class="col-price">' + Math.round(Number(it.unit_price || 0)).toLocaleString('en-US') + '</td>' +
        '<td class="col-amt">' + Math.round(Number(it.line_total || 0)).toLocaleString('en-US') + '</td></tr>';
    })
    .join('');
  const fmt2 = (n) => Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const logoImg = logoDataUrl ? '<img src="' + logoDataUrl + '" class="logo" alt="Agha Pizza" />' : '';
  return '<!doctype html><html><head><meta charset="utf-8" /><style>' +
    '@page{size:' + wMm + 'mm auto;margin:2mm ' + sideMargin + 'mm 4mm ' + sideMargin + 'mm;}' +
    '*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact;}' +
    'html,body{margin:0 auto;padding:0;width:100%;max-width:' + printMm + 'mm;overflow-x:hidden;font-family:"Segoe UI",Arial,Helvetica,sans-serif;color:#000;background:#fff;font-size:' + (is58 ? '9.5px' : '11px') + ';line-height:1.32;}' +
    '.logo{display:block;margin:0 auto 3px;width:' + (is58 ? '46px' : '60px') + ';height:' + (is58 ? '46px' : '60px') + ';object-fit:contain;}' +
    '.brand-name{font-size:' + (is58 ? '12.5px' : '15px') + ';font-weight:800;text-align:center;letter-spacing:.04em;}' +
    '.addr,.phone{font-size:' + (is58 ? '8.5px' : '10px') + ';text-align:center;line-height:1.3;}' +
    '.phone{font-weight:600;margin-bottom:4px;}' +
    '.rec-title{font-size:' + (is58 ? '13px' : '15px') + ';font-weight:800;text-align:center;margin:4px 0 3px;border-top:1px solid #000;border-bottom:1.5px solid #000;padding:2px 0;}' +
    '.meta{width:100%;border-collapse:collapse;margin:3px 0 5px;font-size:' + (is58 ? '9.5px' : '10.8px') + ';table-layout:fixed;}' +
    '.meta td{padding:1px 0;vertical-align:top;}.meta td.k{font-weight:700;width:' + (is58 ? '64px' : '78px') + ';}.meta td.v{word-break:break-word;}' +
    'table.items{width:100%;border-collapse:collapse;border:1.5px solid #000;font-size:' + (is58 ? '9px' : '10.5px') + ';table-layout:fixed;}' +
    'table.items thead th{border-bottom:1.5px solid #000;padding:' + (is58 ? '2.5px 2px' : '3px 3px') + ';font-weight:800;text-align:left;}' +
    'table.items thead th.col-qty{width:' + (is58 ? '22px' : '28px') + ';text-align:right;}' +
    'table.items thead th.col-price{width:' + (is58 ? '32px' : '42px') + ';text-align:right;}' +
    'table.items thead th.col-amt{width:' + (is58 ? '40px' : '52px') + ';text-align:right;border-left:1px solid #000;}' +
    'table.items tbody td{padding:' + (is58 ? '2.5px 2px' : '3px 3px') + ';vertical-align:top;font-weight:600;border-bottom:1px dotted #999;}' +
    'table.items tbody tr:last-child td{border-bottom:none;}' +
    'table.items tbody td.col-item{word-break:break-word;overflow-wrap:anywhere;}' +
    'table.items tbody td.col-qty,table.items tbody td.col-price{text-align:right;white-space:nowrap;font-weight:500;font-variant-numeric:tabular-nums;}' +
    'table.items tbody td.col-amt{text-align:right;white-space:nowrap;font-weight:700;border-left:1px solid #000;font-variant-numeric:tabular-nums;}' +
    'table.items tfoot td{border-top:1.5px solid #000;padding:' + (is58 ? '3px 2px' : '3.5px 3px') + ';font-weight:800;font-size:' + (is58 ? '9.5px' : '11px') + ';}' +
    'table.items tfoot td.col-amt{text-align:right;border-left:1px solid #000;font-variant-numeric:tabular-nums;}' +
    '.item-note{font-size:8.5px;font-weight:600;margin-top:1px;}' +
    '.totals{width:100%;border-collapse:collapse;margin:4px 0;}' +
    '.totals td{padding:2px 2px;font-variant-numeric:tabular-nums;}.totals tr.sub td{font-size:' + (is58 ? '9.5px' : '10.5px') + ';font-weight:600;}' +
    '.totals tr.net td{font-size:' + (is58 ? '11.5px' : '13px') + ';font-weight:800;border-top:1px solid #000;border-bottom:1.5px solid #000;padding:3px 2px;}' +
    '.totals td.lbl{text-align:right;padding-right:8px;}.totals td.val{text-align:right;width:' + (is58 ? '42%' : '36%') + ';white-space:nowrap;}' +
    '.rule{border-top:1px solid #000;margin:4px 0;}.thanks{text-align:center;font-size:' + (is58 ? '9.5px' : '11px') + ';font-weight:800;}' +
    '.contact,.contact-url{text-align:center;font-size:' + (is58 ? '8.5px' : '9.5px') + ';font-weight:600;line-height:1.35;}' +
    '.foot-row{display:flex;justify-content:space-between;font-size:' + (is58 ? '8px' : '9px') + ';font-weight:600;font-variant-numeric:tabular-nums;}' +
    '</style></head><body>' + logoImg +
    '<div class="brand-name">AGHA PIZZA</div>' +
    '<div class="addr">Main RCD Road, Near Lucky Medical, Hub</div>' +
    '<div class="phone">085-3371312 / 085-3371313</div>' +
    '<div class="rec-title">Receipt</div><table class="meta">' +
    '<tr><td class="k">Receipt #</td><td class="v"><strong>' + escHtml(ticket.order_number) + '</strong></td></tr>' +
    '<tr><td class="k">Date:</td><td class="v">' + escHtml(ticket.created_at) + '</td></tr>' +
    '<tr><td class="k">Cashier:</td><td class="v">' + escHtml(ticket.cashier_name || 'CASHIER') + '</td></tr>' +
    (ticket.waiter_name ? '<tr><td class="k">Waiter:</td><td class="v">' + escHtml(ticket.waiter_name) + '</td></tr>' : '') +
    '<tr><td class="k">Service Type:</td><td class="v">' + escHtml(ticket.svc_rec || '') + '</td></tr>' +
    (ticket.service_type === 'DELIVERY' && ticket.rider_name ? '<tr><td class="k">Rider:</td><td class="v">' + escHtml(ticket.rider_name) + '</td></tr>' : '') +
    '<tr><td class="k">Customer:</td><td class="v">' + escHtml(String(ticket.customer_name || 'WALK-IN').toUpperCase()) + '</td></tr>' +
    (ticket.customer_phone ? '<tr><td class="k">Phone:</td><td class="v">' + escHtml(ticket.customer_phone) + '</td></tr>' : '') +
    (ticket.service_type === 'DELIVERY' && ticket.delivery_address ? '<tr><td class="k">Address:</td><td class="v">' + escHtml(ticket.delivery_address) + '</td></tr>' : '') +
    '</table><table class="items"><thead><tr><th class="col-item">Item Name</th><th class="col-qty">Qty</th><th class="col-price">Price</th><th class="col-amt">Amount</th></tr></thead>' +
    '<tbody>' + rowsHtml + '</tbody><tfoot><tr><td colspan="3">Total Items ' + totalQty + '</td><td class="col-amt">' + fmt2(ticket.subtotal || ticket.grand_total) + '</td></tr></tfoot></table>' +
    '<table class="totals">' +
    (Number(ticket.discount || 0) > 0 ? '<tr class="sub"><td class="lbl">Discount</td><td class="val">-' + fmt2(ticket.discount) + '</td></tr>' : '') +
    (Number(ticket.delivery_charge || 0) > 0 ? '<tr class="sub"><td class="lbl">Delivery</td><td class="val">' + fmt2(ticket.delivery_charge) + '</td></tr>' : '') +
    '<tr class="net"><td class="lbl">Net Total</td><td class="val">Rs. ' + fmt2(ticket.grand_total) + '</td></tr></table>' +
    '<div class="rule"></div><div class="thanks">THANK YOU AND COME AGAIN</div><div class="contact-url">https://agha.pizza</div><div class="contact">WhatsApp: 0313-1030365</div><div class="rule"></div>' +
    '<div class="foot-row"><span>' + escHtml(ticket.created_at) + '</span><span>SiyanTech</span></div>' +
    '<div class="foot-row"><span>Print Count: ' + (ticket.print_count || 1) + '</span><span>+923098386362</span></div></body></html>';
}

let cachedLogoDataUrl = null;
function getLogoDataUrl() {
  if (cachedLogoDataUrl !== null) return cachedLogoDataUrl;
  const candidates = [path.join(__dirname, 'assets', 'agha-logo.webp'), path.join(__dirname, 'assets', 'icon.png')];
  for (const c of candidates) {
    try {
      if (fs.existsSync(c)) {
        const ext = c.endsWith('.png') ? 'png' : 'webp';
        cachedLogoDataUrl = 'data:image/' + ext + ';base64,' + fs.readFileSync(c).toString('base64');
        return cachedLogoDataUrl;
      }
    } catch (_) {}
  }
  cachedLogoDataUrl = '';
  return '';
}

async function printThermalLinesSilent(job) {
  const rawW = Number(bridgeConfig.paperWidthMm || job.paper_width_mm || 80);
  const wMm = rawW <= 60 ? 58 : 80;
  const is58 = wMm === 58;
  const logoDataUrl = getLogoDataUrl();

  let html = '';
  if (job.html && typeof job.html === 'string') {
    html = logoDataUrl
      ? job.html.replace(/__AGHA_LOGO__/g, logoDataUrl)
      : job.html.replace(/<img[^>]*__AGHA_LOGO__[^>]*>/g, '');
  } else if (job.ticket && typeof job.ticket === 'object') {
    html = buildHtmlFromServerTicket(job.ticket, wMm, logoDataUrl);
  } else {
    const logoTag = job.kind !== 'kot' && logoDataUrl
      ? '<img src="' + logoDataUrl + '" style="width:' + (is58 ? '48px;height:48px' : '64px;height:64px') + ';object-fit:contain;display:block;margin:0 auto 4px;" />'
      : '';
    const sideMargin = is58 ? 3.5 : 4;
    const printMm = is58 ? 50 : 72;
    const linesHtml = (job.lines || []).map(l => {
      const text = String(l.text || '');
      const rawSz = Number(l.size || (is58 ? 9.5 : 10.5));
      const sz = is58 ? Math.min(rawSz, 11.5) : text.length > 26 ? Math.min(rawSz, 10.5) : Math.min(rawSz, 13.5);
      const fw = l.bold ? '800' : '600';
      return '<div style="font-size:' + sz + 'px;font-weight:' + fw + ';line-height:1.28;margin:1px 0;white-space:pre-wrap;word-break:break-word;overflow-wrap:anywhere;">' +
        escHtml(text) + '</div>';
    }).join('');
    html = '<!doctype html><html><head><meta charset="utf-8" /><style>@page{size:' + wMm + 'mm auto;margin:2mm ' + sideMargin + 'mm 4mm ' + sideMargin + 'mm;}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact;}html,body{margin:0 auto;padding:0;width:100%;max-width:' +
      printMm + 'mm;overflow-x:hidden;font-family:Consolas,"Lucida Console","Courier New",monospace;color:#000;background:#fff;}</style></head><body>' +
      logoTag + linesHtml + '</body></html>';
  }

  const localRolePrinter = job.kind === 'kot' ? bridgeConfig.kitchenPrinterName : bridgeConfig.cashierPrinterName;
  const targetPrinter = await resolvePrinterDeviceName(job.printer_name || localRolePrinter || '');
  const tmpHtmlPath = path.join(os.tmpdir(), 'agha-ticket-' + Date.now() + '-' + Math.random().toString(36).slice(2) + '.html');
  let win = null;

  try {
    fs.writeFileSync(tmpHtmlPath, html, 'utf8');
    win = new BrowserWindow({
      show: false,
      width: is58 ? 220 : 320,
      height: 820,
      backgroundColor: '#ffffff',
      webPreferences: { sandbox: false, backgroundThrottling: false }
    });
    await win.loadFile(tmpHtmlPath);
    try {
      await win.webContents.executeJavaScript(
        'Promise.all([(document.fonts&&document.fonts.ready)?document.fonts.ready.catch(function(){}):Promise.resolve(),Promise.all(Array.prototype.slice.call(document.images||[]).map(function(img){if(img.complete)return Promise.resolve();return new Promise(function(r){img.onload=r;img.onerror=r;setTimeout(r,1200);});}))]).then(function(){return new Promise(function(r){setTimeout(r,120);});});'
      );
    } catch (_) {
      await new Promise((r) => setTimeout(r, 120));
    }
    return await new Promise((resolve) => {
      let settled = false;
      const finish = (ok, err) => {
        if (settled) return;
        settled = true;
        clearTimeout(guard);
        resolve({ ok, error: err || '', printerUsed: targetPrinter });
      };
      const guard = setTimeout(() => finish(false, 'Windows print spooler timed out (18s)'), 18000);
      try {
        win.webContents.print(
          { silent: true, printBackground: true, deviceName: targetPrinter || undefined, margins: { marginType: 'none' } },
          (success, failureReason) => finish(Boolean(success), failureReason || '')
        );
      } catch (e) {
        finish(false, e && e.message ? e.message : 'Print failed');
      }
    });
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : 'Failed to render thermal ticket', printerUsed: targetPrinter };
  } finally {
    if (win && !win.isDestroyed()) { try { win.destroy(); } catch (_) {} }
    try { if (fs.existsSync(tmpHtmlPath)) fs.unlinkSync(tmpHtmlPath); } catch (_) {}
  }
}

// Persistent disk ledger + sequential polling + 3x ACK retry (zero expiry, zero duplicates)
const ledgerPath = path.join(app.getPath('userData'), 'agha-printed-jobs.json');
let printedJobIds = new Set();
try {
  if (fs.existsSync(ledgerPath)) {
    const parsed = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
    if (Array.isArray(parsed)) printedJobIds = new Set(parsed.map(Number).filter(Boolean));
  }
} catch (_) {}

function recordPrintedJobId(jobId) {
  if (!jobId) return;
  printedJobIds.add(jobId);
  if (printedJobIds.size > 1500) printedJobIds = new Set(Array.from(printedJobIds).slice(-1200));
  try { fs.writeFileSync(ledgerPath, JSON.stringify(Array.from(printedJobIds))); } catch (_) {}
}

function buildAuthHeaders() {
  const token = String(bridgeConfig.bridgeToken || '').trim();
  return { 'X-Printer-Token': token, Authorization: 'Bearer ' + token };
}

async function sendCompleteAckWithRetry(endpoint, payload) {
  for (const delay of [0, 700, 1800]) {
    if (delay > 0) await new Promise((r) => setTimeout(r, delay));
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: buildAuthHeaders(),
        body: new URLSearchParams(payload),
        signal: AbortSignal.timeout(10000)
      });
      if (res.ok) return true;
    } catch (_) {}
  }
  return false;
}

let isPollingQueue = false;
let pollTimer = null;
function scheduleNextPoll(delayOverrideMs) {
  if (pollTimer) clearTimeout(pollTimer);
  const defaultMs = Math.max(2000, (bridgeConfig.pollIntervalSec || 4) * 1000);
  const delayMs = typeof delayOverrideMs === 'number' ? Math.max(150, delayOverrideMs) : defaultMs;
  pollTimer = setTimeout(() => { void pollPhpPrinterQueue(); }, delayMs);
}

// Mobile + Website + Waiter -> agha.pizza PHP Server -> PC Connected Printer Auto-Print Poller
async function pollPhpPrinterQueue() {
  if (isPollingQueue) return;
  if (!bridgeConfig.autoPrintEnabled || !bridgeConfig.serverUrl || !bridgeConfig.bridgeToken) {
    pollerStatus.running = false;
    pollerStatus.isPolling = false;
    emitPollerStatus();
    scheduleNextPoll();
    return;
  }
  isPollingQueue = true;
  pollerStatus.running = true;
  pollerStatus.isPolling = true;
  let claimedJob = false;
  const endpoint = bridgeConfig.serverUrl.replace(/\\/+$/, '') + '/admin/api/printer-queue.php';
  try {
    const claimBody = new URLSearchParams({ action: 'claim' });
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: buildAuthHeaders(),
      body: claimBody,
      signal: AbortSignal.timeout(10000)
    });
    const raw = await res.text();
    let data = null;
    try { data = raw ? JSON.parse(raw) : null; } catch (_) { data = null; }
    pollerStatus.lastPollAt = new Date().toISOString();
    if (!res.ok || !data || !data.ok) {
      pollerStatus.lastPollOk = false;
      pollerStatus.lastError = (data && data.error) || ('HTTP ' + res.status + ' from printer-queue.php');
      emitPollerStatus();
      return;
    }
    pollerStatus.lastPollOk = true;
    if (!data.job) {
      pollerStatus.lastError = '';
      emitPollerStatus();
      return;
    }

    claimedJob = true;
    const jobId = Number(data.job.id || 0);
    let parsedJobPayload = data.job.job;
    if (typeof parsedJobPayload === 'string') {
      try { parsedJobPayload = JSON.parse(parsedJobPayload); } catch (_) { parsedJobPayload = {}; }
    }
    if (!parsedJobPayload || typeof parsedJobPayload !== 'object') parsedJobPayload = {};

    if (printedJobIds.has(jobId)) {
      await sendCompleteAckWithRetry(endpoint, {
        action: 'complete',
        job_id: String(jobId),
        result: 'printed',
        printer_name: data.job.printer_name || '',
        error: ''
      });
      emitPollerStatus({ type: 'job_acked', jobId, ok: true });
      return;
    }

    const roleList = data.job.kind === 'kot'
      ? (Array.isArray(bridgeConfig.kitchenPrinters) && bridgeConfig.kitchenPrinters.length > 0 ? bridgeConfig.kitchenPrinters : (bridgeConfig.kitchenPrinterName ? [bridgeConfig.kitchenPrinterName] : []))
      : (Array.isArray(bridgeConfig.receiptPrinters) && bridgeConfig.receiptPrinters.length > 0 ? bridgeConfig.receiptPrinters : (bridgeConfig.cashierPrinterName ? [bridgeConfig.cashierPrinterName] : []));
    const rawTargets = roleList.length > 0 ? roleList : [data.job.printer_name || ''];
    const resolvedTargets = [];
    for (const c of rawTargets) {
      const r = await resolvePrinterDeviceName(c);
      if (!resolvedTargets.includes(r)) resolvedTargets.push(r);
    }
    if (resolvedTargets.length === 0) resolvedTargets.push('');

    let anyPrinted = false;
    const usedPrinters = [];
    const errors = [];
    for (const printerName of resolvedTargets) {
      const resPrint = await printThermalLinesSilent({
        kind: data.job.kind,
        printer_name: printerName,
        paper_width_mm: bridgeConfig.paperWidthMm || data.job.paper_width_mm,
        lines: parsedJobPayload.lines || data.job.lines || [],
        ticket: parsedJobPayload.ticket || data.job.ticket || null
      });
      if (resPrint.ok) {
        anyPrinted = true;
        if (resPrint.printerUsed) usedPrinters.push(resPrint.printerUsed);
      } else if (resPrint.error) {
        errors.push((printerName || 'Default') + ': ' + resPrint.error);
      }
    }

    if (anyPrinted) {
      recordPrintedJobId(jobId);
      const orderNum = (parsedJobPayload.ticket && parsedJobPayload.ticket.order_number) || parsedJobPayload.title || ('JOB-' + jobId);
      pollerStatus.lastPrintedOrder = String(orderNum);
      pollerStatus.lastPrintedKind = String(data.job.kind || '').toUpperCase();
      pollerStatus.lastPrintedAt = new Date().toISOString();
      pollerStatus.lastPrinterUsed = usedPrinters.join(', ') || 'Windows Default';
      pollerStatus.printedCount += 1;
      pollerStatus.lastError = '';
    } else {
      pollerStatus.lastError = errors.join(' | ') || 'Windows printer rejected the job.';
    }

    await sendCompleteAckWithRetry(endpoint, {
      action: 'complete',
      job_id: String(jobId),
      result: anyPrinted ? 'printed' : 'failed',
      printer_name: usedPrinters.join(', ') || resolvedTargets.filter(Boolean).join(', ') || '',
      error: anyPrinted ? '' : (errors.join(' | ') || 'Printer rejected the job.')
    });
    emitPollerStatus({ type: 'job_completed', jobId, ok: anyPrinted, printerUsed: usedPrinters.join(', '), error: anyPrinted ? '' : pollerStatus.lastError });
  } catch (err) {
    pollerStatus.lastPollAt = new Date().toISOString();
    pollerStatus.lastPollOk = false;
    pollerStatus.lastError = err && err.message ? err.message : 'Auto-print poll failed';
    emitPollerStatus();
  } finally {
    isPollingQueue = false;
    pollerStatus.isPolling = false;
    scheduleNextPoll(claimedJob ? 300 : undefined);
  }
}

function createWindow() {
  const pngIcon = path.join(__dirname, 'assets', 'icon.png');
  const webpIcon = path.join(__dirname, 'assets', 'agha-logo.webp');
  mainWindow = new BrowserWindow({
    width: 1340,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    title: 'Agha POS — agha.pizza',
    icon: fs.existsSync(pngIcon) ? pngIcon : webpIcon,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  });
  mainWindow.loadFile(path.join(__dirname, 'app', 'index.html'));
}

ipcMain.handle('agha:getPrinters', async () => {
  const { active } = await getInstalledPrintersSafe();
  return active.map(p => ({ name: p.name, displayName: p.displayName || p.name, isDefault: Boolean(p.isDefault), status: p.status }));
});
ipcMain.handle('agha:printTicket', async (_ev, job) => printThermalLinesSilent(job));
ipcMain.handle('agha:getConfig', () => bridgeConfig);
ipcMain.handle('agha:saveConfig', (_ev, next) => {
  saveConfig(next);
  if (bridgeConfig.autoPrintEnabled && bridgeConfig.bridgeToken) {
    scheduleNextPoll(150);
  } else {
    pollerStatus.running = false;
    emitPollerStatus();
  }
  return bridgeConfig;
});
ipcMain.handle('agha:getPollerStatus', () => pollerStatus);
ipcMain.handle('agha:triggerPollNow', async () => {
  if (!isPollingQueue) await pollPhpPrinterQueue();
  return { ok: true, status: pollerStatus };
});

if (gotLock) {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
  app.whenReady().then(() => {
    createWindow();
    startLocalPrinterServer();
    scheduleNextPoll(500);
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
`;
}

export function getGithubExeWorkflowYml(): string {
  return `name: Build Windows .EXE (Agha POS)

on:
  workflow_dispatch:
    inputs:
      upload_artifact:
        description: 'Also upload to Actions Artifacts (requires free Artifact quota)'
        required: false
        default: false
        type: boolean
  push:

permissions:
  contents: write
  actions: write

jobs:
  build-exe:
    name: Build Agha-POS Windows .EXE
    runs-on: windows-latest
    env:
      CSC_IDENTITY_AUTO_DISCOVERY: 'false'
      ELECTRON_BUILDER_ALLOW_UNRESOLVED_DEPENDENCIES: 'true'
    steps:
      - name: Checkout repository
        uses: actions/checkout@v6

      - name: Setup Node.js
        uses: actions/setup-node@v5
        with:
          node-version: '22'

      - name: Install project dependencies
        run: npm install --legacy-peer-deps --no-audit --no-fund

      - name: Build Agha POS Web & Desktop Bundle
        run: |
          npm run build
          if (!(Test-Path "dist/index.html")) {
            Write-Error "dist/index.html was not generated by vite build"
            exit 1
          }

      - name: Install Electron & Windows Packager
        run: |
          npm install --no-save --no-package-lock --legacy-peer-deps --no-audit --no-fund electron@33.2.0 electron-builder@25.1.8 rcedit@4.0.0

      - name: Build Windows Installer & Portable .EXE
        run: |
          npx electron-builder --win nsis portable --config electron-builder.json --publish never
          Compress-Archive -Path "release/Agha-POS-Setup.exe" -DestinationPath "release/Agha-POS-Setup.zip" -Force
          Compress-Archive -Path "release/Agha-POS-Portable.exe" -DestinationPath "release/Agha-POS-Portable.zip" -Force
          Compress-Archive -Path "release/Agha-POS-Setup.exe", "release/Agha-POS-Portable.exe" -DestinationPath "release/Agha-POS-Both-Software.zip" -Force
          Get-ChildItem -Path release -Filter *.zip

      - name: Clean Old Actions Artifacts to Free Storage Quota
        continue-on-error: true
        shell: pwsh
        env:
          GH_TOKEN: \${{ secrets.GITHUB_TOKEN }}
        run: |
          \$ErrorActionPreference = 'Continue'
          \$headers = @{
            Authorization = "Bearer \$env:GH_TOKEN"
            Accept = "application/vnd.github+json"
          }
          \$resp = Invoke-RestMethod -Uri "\$env:GITHUB_API_URL/repos/\$env:GITHUB_REPOSITORY/actions/artifacts?per_page=100" -Headers \$headers
          foreach (\$art in \$resp.artifacts) {
            Invoke-RestMethod -Method Delete -Uri "\$env:GITHUB_API_URL/repos/\$env:GITHUB_REPOSITORY/actions/artifacts/\$(\$art.id)" -Headers \$headers | Out-Null
          }

      - name: Publish Direct .ZIP Download Release
        shell: pwsh
        env:
          GH_TOKEN: \${{ secrets.GITHUB_TOKEN }}
        run: |
          \$ErrorActionPreference = 'Continue'
          \$tag = 'latest'
          \$notes = [string]::Join([char]10, @(
            'Direct Windows release ZIPs for **Agha POS (agha.pizza)**:',
            '- **Agha-POS-Both-Software.zip** - Contains both Setup Installer + Portable Edition',
            '- **Agha-POS-Portable.zip** - Portable version (extract and run immediately)',
            '- **Agha-POS-Setup.zip** - Full Windows Installer ZIP'
          ))
          \$assets = @(
            'release/Agha-POS-Both-Software.zip',
            'release/Agha-POS-Setup.zip',
            'release/Agha-POS-Portable.zip'
          )
          \$null = gh release view \$tag --repo \$env:GITHUB_REPOSITORY 2>&1
          if (\$LASTEXITCODE -ne 0) {
            gh release create \$tag @assets --repo \$env:GITHUB_REPOSITORY --title "Agha POS Windows Release (.ZIP)" --notes \$notes --latest
          } else {
            gh release upload \$tag @assets --repo \$env:GITHUB_REPOSITORY --clobber
            gh release edit \$tag --repo \$env:GITHUB_REPOSITORY --title "Agha POS Windows Release (.ZIP)" --notes \$notes --latest
          }
          if (\$LASTEXITCODE -ne 0) {
            Write-Error "Failed to publish GitHub Release. Enable Repo Settings -> Actions -> General -> Workflow permissions -> Read and write permissions."
            exit 1
          }

      - name: Upload .ZIP Build Artifacts (Optional)
        if: \${{ github.event_name == 'workflow_dispatch' && inputs.upload_artifact == true }}
        continue-on-error: true
        uses: actions/upload-artifact@v6
        with:
          name: Agha-POS-Windows-ZIP
          retention-days: 1
          if-no-files-found: error
          path: |
            release/Agha-POS-Both-Software.zip
            release/Agha-POS-Setup.zip
            release/Agha-POS-Portable.zip
`;
}

export function buildElectronDesktopHtml(settings: PrinterBridgeSettings): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Agha POS — agha.pizza</title>
  <style>
    :root { --bg:#f1f5f9; --card:#ffffff; --subtle:#f8fafc; --ink:#0f172a; --muted:#64748b; --line:#e2e8f0; --red:#c8172c; }
    html.dark { --bg:#09090b; --card:#18181b; --subtle:#111114; --ink:#f4f4f5; --muted:#a1a1aa; --line:#27272a; --red:#dc2626; }
    * { box-sizing:border-box; }
    body { margin:0; font-family:"Segoe UI",system-ui,sans-serif; background:var(--bg); color:var(--ink); }
    .hidden { display:none !important; }
    .login-shell { min-height:100vh; display:flex; align-items:center; justify-content:center; padding:24px; }
    .login-card { width:100%; max-width:390px; background:var(--card); border:1px solid var(--line); border-radius:16px; padding:28px; box-shadow:0 20px 48px -16px rgba(15,23,42,.15); text-align:center; }
    .login-card img { width:76px; height:76px; border-radius:14px; object-fit:contain; background:#fff; padding:6px; border:1px solid var(--line); }
    .shell { display:flex; min-height:100vh; }
    .sidebar { width:242px; flex-shrink:0; background:var(--card); border-right:1px solid var(--line); display:flex; flex-direction:column; justify-content:space-between; position:sticky; top:0; height:100vh; }
    .sb-head { display:flex; align-items:center; gap:10px; padding:16px; border-bottom:1px solid var(--line); font-weight:700; font-size:15px; }
    .sb-head img { width:34px; height:34px; border-radius:8px; object-fit:contain; background:#fff; border:1px solid var(--line); }
    .sb-nav { padding:14px 10px; display:flex; flex-direction:column; gap:4px; }
    .nav-btn { width:100%; text-align:left; padding:9px 12px; border-radius:9px; border:none; background:transparent; color:var(--muted); font-size:13px; font-weight:600; cursor:pointer; display:flex; justify-content:space-between; align-items:center; }
    .nav-btn:hover { background:var(--subtle); color:var(--ink); }
    .nav-btn.active { background:rgba(200,23,44,.12); color:var(--red); }
    .sb-foot { padding:12px; border-top:1px solid var(--line); display:flex; flex-direction:column; gap:8px; }
    .main { flex:1; padding:24px; max-width:1360px; }
    .card { background:var(--card); border:1px solid var(--line); border-radius:14px; padding:20px; margin-bottom:16px; }
    .btn { padding:9px 14px; border-radius:9px; border:1px solid var(--line); background:var(--card); color:var(--ink); cursor:pointer; font-weight:600; font-size:12.5px; }
    .btn-primary { background:var(--red); color:#fff; border-color:var(--red); }
    label { display:block; text-align:left; font-size:12px; font-weight:600; color:var(--muted); margin:10px 0 4px; }
    input, select { width:100%; padding:9px 11px; border:1px solid var(--line); border-radius:8px; background:var(--subtle); color:var(--ink); font-size:13px; }
    .menu-grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(210px,1fr)); gap:14px; margin-top:14px; }
    .prod { border:1px solid var(--line); border-radius:12px; overflow:hidden; background:var(--subtle); display:flex; flex-direction:column; justify-content:space-between; }
    .prod img { width:100%; aspect-ratio:4/3; object-fit:cover; background:#fff; display:block; }
    .prod-body { padding:10px 12px; }
    table { width:100%; border-collapse:collapse; font-size:13px; margin-top:10px; }
    th, td { text-align:left; padding:9px 8px; border-bottom:1px solid var(--line); }
  </style>
</head>
<body>
  <div id="loginView" class="login-shell">
    <div class="login-card">
      <img src="../assets/agha-logo.webp" alt="Agha Pizza Logo" />
      <h2 style="margin:12px 0 2px;font-size:20px;">Agha POS</h2>
      <div style="font-size:12px;color:var(--muted);margin-bottom:14px;">agha.pizza</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:14px;">
        <button class="btn" onclick="setTheme('light')">Light</button>
        <button class="btn" onclick="setTheme('dark')">Dark</button>
      </div>
      <input id="loginUrl" type="hidden" value="${settings.serverUrl || 'https://agha.pizza'}" />
      <label>Staff Username</label>
      <input id="loginUser" placeholder="cashier" />
      <label>Password</label>
      <input id="loginPass" type="password" placeholder="Password" />
      <button class="btn btn-primary" style="width:100%;margin-top:14px;" onclick="loginStaff()">Sign In</button>
      <p id="loginErr" style="color:var(--red);font-size:12px;margin-top:8px;"></p>
    </div>
  </div>

  <div id="appView" class="shell hidden">
    <aside class="sidebar">
      <div>
        <div class="sb-head">
          <img src="../assets/agha-logo.webp" alt="Agha Pizza" />
          <div><div>Agha POS</div><small style="color:var(--muted);font-weight:500;">agha.pizza</small></div>
        </div>
        <nav class="sb-nav">
          <button class="nav-btn active" onclick="showTab('menu',this)"><span>POS Menu &amp; Images</span><span id="menuCount">0</span></button>
          <button class="nav-btn" onclick="showTab('orders',this)"><span>Live Orders</span><span id="ordCount">0</span></button>
          <button class="nav-btn" onclick="showTab('printer',this)"><span>PC Printer Hub</span></button>
          <button class="nav-btn" onclick="showTab('night',this)"><span>Night Close</span></button>
        </nav>
      </div>
      <div class="sb-foot">
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
          <button class="btn" onclick="setTheme('light')">Light</button>
          <button class="btn" onclick="setTheme('dark')">Dark</button>
        </div>
        <button class="btn btn-primary" onclick="syncFromPhp()">Sync agha.pizza</button>
        <div style="font-size:12px;color:var(--muted);">Staff: <strong id="staffName">Cashier</strong></div>
      </div>
    </aside>

    <main class="main">
      <div id="tab-menu" class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
          <h2 style="margin:0;font-size:18px;">Agha POS Menu (Live Images)</h2>
          <button class="btn" onclick="syncFromPhp()">Refresh Products</button>
        </div>
        <div id="menuGrid" class="menu-grid"></div>
      </div>

      <div id="tab-orders" class="card hidden">
        <h2 style="margin:0 0 8px;font-size:18px;">Live Orders</h2>
        <table>
          <thead><tr><th>Order</th><th>Customer &amp; Phone</th><th>Service / Address</th><th>Total</th><th>Rider</th></tr></thead>
          <tbody id="orderRows"><tr><td colspan="5">Syncing orders...</td></tr></tbody>
        </table>
      </div>

      <div id="tab-printer" class="card hidden">
        <h2 style="margin:0 0 8px;font-size:18px;">Master PC Printer (Web + Mobile App + POS)</h2>
        <label>PHP Server URL</label>
        <input id="serverUrl" value="${settings.serverUrl}" />
        <label>Bridge Token (X-Printer-Token)</label>
        <input id="bridgeToken" value="${settings.bridgeToken}" />
        <label>Kitchen KOT Printer (Windows)</label>
        <input id="kitchenPrinter" value="${settings.kitchenPrinterName}" />
        <label>Cashier Receipt Printer (Windows)</label>
        <input id="cashierPrinter" value="${settings.cashierPrinterName}" />
        <button class="btn btn-primary" style="margin-top:14px;" onclick="saveAndSyncPrinter()">Save &amp; Sync Printer to agha.pizza</button>
        <p id="statusMsg" style="font-size:12px;color:var(--muted);margin-top:10px;"></p>
      </div>

      <div id="tab-night" class="card hidden">
        <h2 style="margin:0 0 8px;font-size:18px;">Night Close · Clear Today's Orders</h2>
        <p style="font-size:13px;color:var(--muted);">Deletes today's shift orders &amp; print queue while keeping Customers, Menu, and Riders.</p>
        <button class="btn btn-primary" onclick="nightClose()">Delete Tonight's Orders</button>
      </div>
    </main>
  </div>

  <script>
    function setTheme(mode) { document.documentElement.classList.toggle('dark', mode === 'dark'); }
    function showTab(name, btn) {
      ['menu', 'orders', 'printer', 'night'].forEach(t => document.getElementById('tab-' + t).classList.toggle('hidden', t !== name));
      document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
      if (btn) btn.classList.add('active');
    }
    async function loginStaff() {
      const base = document.getElementById('loginUrl').value.trim().replace(/\\/+$/, '');
      const username = document.getElementById('loginUser').value.trim();
      const password = document.getElementById('loginPass').value;
      try {
        const res = await fetch(base + '/admin/api/pos-auth.php', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password })
        });
        const data = await res.json();
        if (!data.ok) throw new Error(data.error || 'Login failed');
        document.getElementById('serverUrl').value = base;
        if (data.bridge_token) document.getElementById('bridgeToken').value = data.bridge_token;
        if (data.kitchen_printer_name) document.getElementById('kitchenPrinter').value = data.kitchen_printer_name;
        if (data.cashier_printer_name) document.getElementById('cashierPrinter').value = data.cashier_printer_name;
        document.getElementById('staffName').innerText = data.user.username;
        document.getElementById('loginView').classList.add('hidden');
        document.getElementById('appView').classList.remove('hidden');
        if (window.aghaDesktop) await window.aghaDesktop.saveConfig({ serverUrl: base, bridgeToken: data.bridge_token, autoPrintEnabled: true });
        syncFromPhp();
        setInterval(syncFromPhp, 30000);
      } catch (e) {
        document.getElementById('loginErr').innerText = e.message;
      }
    }
    async function saveAndSyncPrinter() {
      const cfg = {
        serverUrl: document.getElementById('serverUrl').value.trim(),
        bridgeToken: document.getElementById('bridgeToken').value.trim(),
        kitchenPrinterName: document.getElementById('kitchenPrinter').value.trim(),
        cashierPrinterName: document.getElementById('cashierPrinter').value.trim(),
        autoPrintEnabled: true
      };
      if (window.aghaDesktop) await window.aghaDesktop.saveConfig(cfg);
      const res = await fetch(cfg.serverUrl.replace(/\\/+$/, '') + '/admin/api/printer-sync.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Printer-Token': cfg.bridgeToken },
        body: JSON.stringify({ kitchen_printer_name: cfg.kitchenPrinterName, cashier_printer_name: cfg.cashierPrinterName, auto_print_enabled: '1' })
      });
      const data = await res.json();
      document.getElementById('statusMsg').innerText = data.message || data.error || 'Updated';
    }
    async function syncFromPhp() {
      const url = document.getElementById('serverUrl').value.trim().replace(/\\/+$/, '') + '/admin/api/pos-desktop.php?action=bootstrap&_t=' + Date.now();
      const token = document.getElementById('bridgeToken').value.trim();
      const res = await fetch(url, { headers: { 'X-Printer-Token': token } });
      const data = await res.json();
      if (!data.ok) return;
      const prods = data.products || [];
      document.getElementById('menuCount').innerText = String(prods.length);
      document.getElementById('menuGrid').innerHTML = prods.map(p =>
        '<div class="prod"><img src="' + (p.image_url || '../assets/agha-logo.webp') + '" alt="' + (p.name || '') + '" onerror="this.src=\\'../assets/agha-logo.webp\\'" /><div class="prod-body"><div style="font-size:11px;color:var(--muted);">' + (p.category || '') + '</div><div style="font-weight:700;font-size:13.5px;margin:2px 0;">' + (p.name || '') + '</div><div style="font-weight:700;color:var(--red);font-size:13px;">Rs. ' + Math.round(p.base_price || 0) + '</div></div></div>'
      ).join('');
      const ords = data.orders || [];
      document.getElementById('ordCount').innerText = String(ords.length);
      document.getElementById('orderRows').innerHTML = ords.map(o =>
        '<tr><td><strong>' + o.order_number + '</strong></td><td>' + (o.customer_name || 'Walk-in') + '<br><small>' + (o.customer_phone || '') + '</small></td><td>' + (o.order_type === 'DELIVERY' ? (o.delivery_address || 'Delivery') : o.order_type) + '</td><td>Rs. ' + Math.round(o.grand_total) + '</td><td>' + (o.rider_name || 'Unassigned') + '</td></tr>'
      ).join('') || '<tr><td colspan="5">No open orders today.</td></tr>';
    }
    async function nightClose() {
      if (!confirm('Clear all of today\\'s orders from the active POS shift?')) return;
      const url = document.getElementById('serverUrl').value.trim().replace(/\\/+$/, '') + '/admin/api/pos-desktop.php';
      const token = document.getElementById('bridgeToken').value.trim();
      await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Printer-Token': token },
        body: JSON.stringify({ action: 'night_close', mode: 'delete_today' })
      });
      syncFromPhp();
    }
  </script>
</body>
</html>`;
}

export async function downloadAghaExeZip(settings: PrinterBridgeSettings): Promise<void> {
  const zip = new JSZip();

  const { pngBytes, icoBytes } = await buildPngAndIcoFromLogo();
  const hasIco = Boolean(icoBytes && icoBytes.length > 0);

  const packageJson = JSON.stringify(
    {
      name: 'agha-pos-desktop',
      version: '1.0.0',
      description: 'Agha Pizza & Food Centre Windows Desktop POS & Auto-Print Bridge',
      main: 'main.js',
      author: 'Agha Pizza & Food Centre',
      scripts: {
        start: 'electron .',
        'build:exe': 'electron-builder --win nsis portable',
      },
      build: {
        appId: 'com.aghapizza.pos',
        productName: 'Agha POS',
        npmRebuild: false,
        buildDependenciesFromSource: false,
        directories: { output: 'release' },
        files: ['main.js', 'preload.js', 'app/**/*', 'assets/**/*', '!node_modules/**/*'],
        win: {
          ...(hasIco ? { icon: 'assets/icon.ico' } : {}),
          signAndEditExecutable: false,
          target: [
            { target: 'nsis', arch: ['x64'] },
            { target: 'portable', arch: ['x64'] },
          ],
        },
        nsis: {
          artifactName: 'Agha-POS-Setup.exe',
          ...(hasIco ? { installerIcon: 'assets/icon.ico', uninstallerIcon: 'assets/icon.ico' } : {}),
          oneClick: false,
          allowToChangeInstallationDirectory: true,
          createDesktopShortcut: true,
          createStartMenuShortcut: true,
        },
        portable: {
          artifactName: 'Agha-POS-Portable.exe',
        },
      },
      devDependencies: {
        electron: '^33.2.0',
        'electron-builder': '^25.1.8',
      },
    },
    null,
    2
  );

  const preloadJs = `const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('aghaDesktop', {
  getPrinters: () => ipcRenderer.invoke('agha:getPrinters'),
  printTicket: (job) => ipcRenderer.invoke('agha:printTicket', job),
  getConfig: () => ipcRenderer.invoke('agha:getConfig'),
  saveConfig: (cfg) => ipcRenderer.invoke('agha:saveConfig', cfg),
  getPollerStatus: () => ipcRenderer.invoke('agha:getPollerStatus'),
  triggerPollNow: () => ipcRenderer.invoke('agha:triggerPollNow'),
  onPollerEvent: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_ev, payload) => callback(payload);
    ipcRenderer.on('agha:poller-status', handler);
    return () => ipcRenderer.removeListener('agha:poller-status', handler);
  }
});
`;

  const ghWorkflowYml = `name: Build Windows .EXE (Agha POS)
on:
  workflow_dispatch:
  push:

permissions:
  contents: write
  actions: write

jobs:
  build-windows-exe:
    runs-on: windows-latest
    env:
      CSC_IDENTITY_AUTO_DISCOVERY: 'false'
      ELECTRON_BUILDER_ALLOW_UNRESOLVED_DEPENDENCIES: 'true'
    steps:
      - uses: actions/checkout@v6
      - uses: actions/setup-node@v5
        with:
          node-version: '22'
      - run: npm install --legacy-peer-deps --no-audit --no-fund
      - shell: pwsh
        run: |
          npx electron-builder --win nsis portable --publish never
          Compress-Archive -Path "release/Agha-POS-Setup.exe" -DestinationPath "release/Agha-POS-Setup.zip" -Force
          Compress-Archive -Path "release/Agha-POS-Portable.exe" -DestinationPath "release/Agha-POS-Portable.zip" -Force
          Compress-Archive -Path "release/Agha-POS-Setup.exe", "release/Agha-POS-Portable.exe" -DestinationPath "release/Agha-POS-Both-Software.zip" -Force
      - continue-on-error: true
        shell: pwsh
        env:
          GH_TOKEN: \${{ secrets.GITHUB_TOKEN }}
        run: |
          \$ErrorActionPreference = 'Continue'
          \$headers = @{ Authorization = "Bearer \$env:GH_TOKEN"; Accept = "application/vnd.github+json" }
          \$resp = Invoke-RestMethod -Uri "\$env:GITHUB_API_URL/repos/\$env:GITHUB_REPOSITORY/actions/artifacts?per_page=100" -Headers \$headers
          foreach (\$art in \$resp.artifacts) {
            Invoke-RestMethod -Method Delete -Uri "\$env:GITHUB_API_URL/repos/\$env:GITHUB_REPOSITORY/actions/artifacts/\$(\$art.id)" -Headers \$headers | Out-Null
          }
      - shell: pwsh
        env:
          GH_TOKEN: \${{ secrets.GITHUB_TOKEN }}
        run: |
          \$ErrorActionPreference = 'Continue'
          \$tag = 'latest'
          \$notes = [string]::Join([char]10, @(
            'Direct Windows release ZIPs for **Agha POS (agha.pizza)**:',
            '- **Agha-POS-Both-Software.zip** - Contains both Setup Installer + Portable Edition',
            '- **Agha-POS-Portable.zip** - Portable version (extract and run immediately)',
            '- **Agha-POS-Setup.zip** - Full Windows Installer ZIP'
          ))
          \$assets = @(
            'release/Agha-POS-Both-Software.zip',
            'release/Agha-POS-Setup.zip',
            'release/Agha-POS-Portable.zip'
          )
          \$null = gh release view \$tag --repo \$env:GITHUB_REPOSITORY 2>&1
          if (\$LASTEXITCODE -ne 0) {
            gh release create \$tag @assets --repo \$env:GITHUB_REPOSITORY --title "Agha POS Windows Release (.ZIP)" --notes \$notes --latest
          } else {
            gh release upload \$tag @assets --repo \$env:GITHUB_REPOSITORY --clobber
            gh release edit \$tag --repo \$env:GITHUB_REPOSITORY --title "Agha POS Windows Release (.ZIP)" --notes \$notes --latest
          }
          if (\$LASTEXITCODE -ne 0) {
            Write-Error "Failed to publish GitHub Release. Enable Repo Settings -> Actions -> General -> Workflow permissions -> Read and write permissions."
            exit 1
          }
`;

  const readmeTxt = `AGHA POS — GITHUB DIRECT .EXE BUILD GUIDE
==================================================

1. DIRECT .EXE BUILD VIA GITHUB (RECOMMENDED — NO .BAT NEEDED):
   - Create a GitHub repository and upload this project (or push directly from your workspace).
   - GitHub Actions (.github/workflows/build-windows-exe.yml) automatically builds:
     * Agha-POS-Setup.exe     (Windows Installer)
     * Agha-POS-Portable.exe  (Run directly without installing)
   - Download both .exe files straight from your GitHub Releases page OR inside
     Agha POS -> Download .EXE tab!

2. UPLOAD PHP BACKEND TO agha.pizza (php-backend/ folder):
   - php-backend/db.php              -> /includes/db.php
   - php-backend/pos-auth.php        -> /admin/api/pos-auth.php
   - php-backend/api-test.php        -> /admin/api/api-test.php
   - php-backend/printer-sync.php    -> /admin/api/printer-sync.php
   - php-backend/printer-queue.php   -> /admin/api/printer-queue.php
   - php-backend/pos-desktop.php     -> /admin/api/pos-desktop.php
   - php-backend/customer-lookup.php -> /admin/api/customer-lookup.php
`;

  zip.file('package.json', packageJson);
  zip.file('main.js', buildElectronMainJs(settings));
  zip.file('preload.js', preloadJs);
  zip.file('app/index.html', buildElectronDesktopHtml(settings));
  zip.file('README-AGHA-POS.txt', readmeTxt);
  zip.file('.github/workflows/build-windows-exe.yml', ghWorkflowYml);

  for (const phpFile of getPhpApiFiles()) {
    zip.file(`php-backend/${phpFile.filename}`, phpFile.code);
  }

  if (pngBytes) {
    zip.file('assets/icon.png', pngBytes);
  }
  if (icoBytes) {
    zip.file('assets/icon.ico', icoBytes);
  }

  try {
    const logoResp = await fetch('./assets/aistudio/agha-logo_58c90fc3.webp');
    if (logoResp.ok) {
      const logoBuf = await logoResp.arrayBuffer();
      zip.file('assets/agha-logo.webp', logoBuf);
    }
  } catch {
    // Continue packaging even if asset fetch fails
  }

  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'agha-pos-github-exe.zip';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadPhpBackendZip(): Promise<void> {
  const zip = new JSZip();
  for (const phpFile of getPhpApiFiles()) {
    const relativePath = phpFile.serverPath.replace(/^\/+/, '');
    zip.file(relativePath, phpFile.code);
  }
  zip.file(
    'UPLOAD-README.txt',
    `AGHA.PIZZA PHP UPLOAD GUIDE
==========================
Extract this ZIP and upload folders directly into your public_html root:
- includes/db.php              (Set your DB_NAME, DB_USER, DB_PASS)
- admin/api/pos-auth.php
- admin/api/printer-sync.php
- admin/api/printer-queue.php
- admin/api/pos-desktop.php
- admin/api/customer-lookup.php
`
  );
  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'agha-pizza-php-backend.zip';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadSinglePhpFile(file: PhpSnippetFile): void {
  const blob = new Blob([file.code], { type: 'application/x-httpd-php;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

