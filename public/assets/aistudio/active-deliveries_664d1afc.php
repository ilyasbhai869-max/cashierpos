<?php
require dirname(__DIR__, 2) . '/includes/bootstrap.php';
require_staff(['Super Admin', 'Manager']);
header('Content-Type: application/json; charset=utf-8');

$deliveries = db()->query(
    "SELECT o.id, o.order_number, o.status, o.customer_latitude, o.customer_longitude,
            c.name AS customer, r.display_name AS rider,
            l.latitude AS rider_latitude, l.longitude AS rider_longitude, l.recorded_at
     FROM ilayas_orders o
     JOIN ilayas_customers c ON c.id = o.customer_id
     LEFT JOIN ilayas_riders r ON r.id = o.rider_id
     LEFT JOIN ilayas_rider_locations l ON l.order_id = o.id AND l.rider_id = o.rider_id
     WHERE o.status = 'Out for Delivery'
       AND o.rider_status = 'Out for Delivery'
       AND o.order_type = 'DELIVERY' AND o.rider_id IS NOT NULL"
)->fetchAll();

echo json_encode([
    'restaurant' => [
        'lat' => (float)setting('restaurant_latitude', '0'),
        'lng' => (float)setting('restaurant_longitude', '0'),
    ],
    'deliveries' => $deliveries,
]);
