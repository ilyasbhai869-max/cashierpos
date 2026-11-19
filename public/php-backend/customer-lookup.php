<?php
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
$token = trim((string)($_SERVER['HTTP_X_PRINTER_TOKEN'] ?? ''));
$bridgeToken = trim((string)setting('cashier_printer_bridge_token'));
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
