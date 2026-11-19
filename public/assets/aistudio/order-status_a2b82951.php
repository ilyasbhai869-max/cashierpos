<?php
require dirname(__DIR__, 2) . '/includes/bootstrap.php';
csrf_check();
$user = require_staff(['Super Admin', 'Manager', 'Cashier', 'Waiter']);

$orderId = filter_input(INPUT_POST, 'id', FILTER_VALIDATE_INT) ?: 0;
$status = (string)($_POST['status'] ?? '');
$reason = substr(trim((string)($_POST['reason'] ?? '')), 0, 500);
$allowedStatuses = ['Pending', 'Confirmed', 'Out for Delivery', 'Delivered', 'Cancelled'];
if ($orderId < 1 || !in_array($status, $allowedStatuses, true)) {
    http_response_code(422);
    exit('Invalid order update.');
}

$query = db()->prepare('SELECT o.id,o.order_type,o.status,o.rider_id,o.rider_status,o.waiter_id,k.sent_at FROM ilayas_orders o LEFT JOIN ilayas_kitchen_orders k ON k.order_id=o.id WHERE o.id=?');
$query->execute([$orderId]);
$order = $query->fetch();
if (!$order) { http_response_code(404); exit('Order not found.'); }

// Keep cashier and delivery updates moving forward; only managers may cancel.
$validNextStatuses = [
    'Pending' => ['Pending', 'Confirmed', 'Cancelled'],
    'Confirmed' => ['Confirmed', 'Out for Delivery', 'Delivered', 'Cancelled'],
    'Out for Delivery' => ['Out for Delivery', 'Delivered', 'Cancelled'],
    'Delivered' => ['Delivered'],
    'Cancelled' => ['Cancelled'],
];
if (!in_array($status, $validNextStatuses[$order['status']] ?? [], true)) {
    http_response_code(409);
    exit('This order status cannot move backwards. Refresh and check the current ticket.');
}

if ($user['role'] === 'Waiter') {
    if ((int)$order['waiter_id'] !== (int)$user['id'] || $order['order_type'] !== 'DINE_IN') {
        http_response_code(403); exit('You can only close your own dine-in ticket.');
    }
    if ($status !== 'Delivered' || $order['status'] !== 'Confirmed' || !$order['sent_at']) {
        http_response_code(409); exit('The dine-in ticket must be confirmed and sent to the KOT printer before serving.');
    }
}

if ($status === 'Cancelled' && !in_array($user['role'], ['Super Admin', 'Manager'], true)) {
    http_response_code(403); exit('Only a manager can cancel an order.');
}
if ($status === 'Cancelled' && $reason === '') { http_response_code(422); exit('Enter a cancellation reason.'); }

if ($status === 'Confirmed' && $order['status'] !== 'Pending') {
    http_response_code(409); exit('Only a pending order can be confirmed.');
}
if ($status === 'Out for Delivery') {
    if ($order['order_type'] !== 'DELIVERY' || !$order['rider_id'] || !in_array($order['rider_status'], ['Accepted', 'Out for Delivery'], true) || !in_array($order['status'], ['Confirmed', 'Out for Delivery'], true)) {
        http_response_code(409); exit('Confirm the order and assign a rider who has accepted it.');
    }
}
if ($status === 'Delivered') {
    $validDelivery = $order['order_type'] === 'DELIVERY' && $order['status'] === 'Out for Delivery';
    $validCollection = $order['order_type'] !== 'DELIVERY' && $order['status'] === 'Confirmed' && $order['sent_at'];
    if (!$validDelivery && !$validCollection) { http_response_code(409); exit('Confirm the order and send its KOT before closing it.'); }
}

$update = db()->prepare(
    "UPDATE ilayas_orders SET status=?,rider_status=CASE
       WHEN ?='Out for Delivery' AND rider_id IS NOT NULL THEN 'Out for Delivery'
       WHEN ?='Delivered' THEN 'Delivered'
       WHEN ?='Cancelled' THEN 'Cancelled'
       ELSE rider_status END WHERE id=?"
);
$update->execute([$status, $status, $status, $status, $orderId]);
$audit = db()->prepare('INSERT INTO ilayas_order_audit(order_id,actor_id,event_key,reason) VALUES(?,?,?,?)');
$audit->execute([$orderId,(int)$user['id'],$status==='Cancelled'?'cancelled':'status_'.$status,$reason!==''?$reason:null]);
if (in_array($status, ['Delivered', 'Cancelled'], true)) {
    db()->prepare('DELETE FROM ilayas_rider_locations WHERE order_id=?')->execute([$orderId]);
}
redirect($_SERVER['HTTP_REFERER'] ?? '/admin/orders/index.php');
