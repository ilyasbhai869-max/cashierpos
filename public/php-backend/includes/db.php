<?php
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
        $count = (int)$pdo->query("SELECT COUNT(*) FROM ilayas_orders WHERE DATE(created_at) = CURRENT_DATE")->fetchColumn();
        return 'AGH-' . date('ymd') . '-' . str_pad((string)($count + 1), 3, '0', STR_PAD_LEFT);
    }
}
