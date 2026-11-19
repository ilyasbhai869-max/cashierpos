<?php
require dirname(__DIR__, 2) . '/includes/bootstrap.php';
require_staff(['Rider']);
header('Content-Type: application/json; charset=utf-8');

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
    http_response_code(405);
    header('Allow: POST');
    echo json_encode(['ok' => false, 'error' => 'Method not allowed.']);
    exit;
}

$riderQuery = db()->prepare('SELECT id FROM ilayas_riders WHERE admin_id = ? AND active = 1');
$riderQuery->execute([staff_user()['id']]);
$riderId = (int)$riderQuery->fetchColumn();
$payload = json_decode(file_get_contents('php://input') ?: '', true);
if (!is_array($payload) || !$riderId || !hash_equals($_SESSION['_csrf'] ?? '', (string)($payload['csrf'] ?? ''))) {
    http_response_code(403);
    echo json_encode(['ok' => false, 'error' => 'Access denied.']);
    exit;
}

$orderId = filter_var($payload['order_id'] ?? null, FILTER_VALIDATE_INT);
$latitude = filter_var($payload['latitude'] ?? null, FILTER_VALIDATE_FLOAT);
$longitude = filter_var($payload['longitude'] ?? null, FILTER_VALIDATE_FLOAT);
if ($orderId === false || !$orderId || $latitude === false || $longitude === false
    || $latitude === null || $longitude === null || abs((float)$latitude) > 90 || abs((float)$longitude) > 180) {
    http_response_code(422);
    echo json_encode(['ok' => false, 'error' => 'Invalid location.']);
    exit;
}

$orderQuery = db()->prepare(
    "SELECT id FROM ilayas_orders
     WHERE id = ? AND rider_id = ? AND order_type = 'DELIVERY'
       AND status = 'Out for Delivery' AND rider_status = 'Out for Delivery'"
);
$orderQuery->execute([$orderId, $riderId]);
if (!$orderQuery->fetchColumn()) {
    http_response_code(403);
    echo json_encode(['ok' => false, 'error' => 'GPS updates are allowed only for your active delivery.']);
    exit;
}

db()->prepare(
    'INSERT INTO ilayas_rider_locations (rider_id, order_id, latitude, longitude) VALUES (?, ?, ?, ?) '
    . 'ON DUPLICATE KEY UPDATE latitude = VALUES(latitude), longitude = VALUES(longitude), recorded_at = CURRENT_TIMESTAMP'
)->execute([$riderId, $orderId, $latitude, $longitude]);
echo json_encode(['ok' => true]);
