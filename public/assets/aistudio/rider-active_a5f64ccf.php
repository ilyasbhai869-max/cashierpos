<?php
require dirname(__DIR__, 2) . '/includes/bootstrap.php';
require_staff(['Rider']);
header('Content-Type: application/json; charset=utf-8');

$riderQuery = db()->prepare('SELECT id FROM ilayas_riders WHERE admin_id = ? AND active = 1');
$riderQuery->execute([staff_user()['id']]);
$riderId = (int)$riderQuery->fetchColumn();
$ordersQuery = db()->prepare(
    "SELECT id, status, rider_status FROM ilayas_orders
     WHERE rider_id = ? AND order_type = 'DELIVERY'
       AND status NOT IN ('Delivered', 'Cancelled')
     ORDER BY id"
);
$ordersQuery->execute([$riderId]);
$deliveries = $ordersQuery->fetchAll();
$active = false;
foreach ($deliveries as $delivery) {
    if ($delivery['status'] === 'Out for Delivery' && $delivery['rider_status'] === 'Out for Delivery') {
        $active = true;
        break;
    }
}
echo json_encode(['active' => $active, 'deliveries' => $deliveries]);
