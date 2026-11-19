<?php
declare(strict_types=1);
require dirname(__DIR__, 2) . '/includes/bootstrap.php';
header('Content-Type: application/json; charset=utf-8');
$user = require_staff(['Super Admin', 'Manager', 'Cashier', 'Kitchen', 'Waiter']);
csrf_check();
$orderId = filter_input(INPUT_POST, 'id', FILTER_VALIDATE_INT) ?: 0;
$reply = static function (array $data, int $status = 200): void {
    http_response_code($status);
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
};
if ($orderId < 1) $reply(['ok' => false, 'error' => 'Invalid order number.'], 422);

$queueIfNeeded = ($_POST['queue_if_needed'] ?? '') === '1';

$query = db()->prepare(
    'SELECT o.id,o.order_number,o.order_type,o.status,o.created_at,o.party_size,o.notes,o.waiter_id,
            t.table_number,c.name customer_name,c.phone,o.delivery_address,w.username waiter_name,rd.display_name rider_name,k.sent_at
     FROM ilayas_orders o
     LEFT JOIN ilayas_tables t ON t.id=o.table_id
     LEFT JOIN ilayas_customers c ON c.id=o.customer_id
     LEFT JOIN ilayas_admins w ON w.id=o.waiter_id
     LEFT JOIN ilayas_riders rd ON rd.id=o.rider_id
     LEFT JOIN ilayas_kitchen_orders k ON k.order_id=o.id
     WHERE o.id=?'
);
$query->execute([$orderId]);
$order = $query->fetch();
if (!$order) $reply(['ok' => false, 'error' => 'Order not found.'], 404);
if (($user['role'] ?? '') === 'Waiter' && (int)$order['waiter_id'] !== (int)$user['id']) $reply(['ok' => false, 'error' => 'This order is not assigned to your waiter account.'], 403);
if ((!$order['sent_at'] && !$queueIfNeeded) || $order['status'] === 'Cancelled') {
    $reply(['ok' => false, 'error' => 'This KOT is not in the active kitchen queue.'], 409);
}

$itemsQuery = db()->prepare(
    "SELECT i.item_name,i.size_name,i.quantity,i.notes,c.name category_name,
            (SELECT GROUP_CONCAT(CONCAT(option_name,IF(price>0,CONCAT(' + ',ROUND(price)),'')) SEPARATOR ', ')
             FROM ilayas_order_item_options WHERE order_item_id=i.id) options
     FROM ilayas_order_items i
     LEFT JOIN ilayas_products p ON p.id=i.product_id
     LEFT JOIN ilayas_categories c ON c.id=p.category_id
     WHERE i.order_id=? ORDER BY c.sort_order,c.name,i.id"
);
$itemsQuery->execute([$orderId]);
$items = $itemsQuery->fetchAll();
if (!$items) $reply(['ok' => false, 'error' => 'This order has no printable items.'], 422);

$service = match ($order['order_type']) {
    'DINE_IN' => 'DINE-IN' . ($order['table_number'] ? ' · TABLE ' . $order['table_number'] : ''),
    'PICKUP' => 'TAKEAWAY',
    default => 'DELIVERY',
};
$countQuery = db()->prepare("SELECT COUNT(*) FROM ilayas_order_audit WHERE order_id=? AND event_key='kot_print'");
$countQuery->execute([$orderId]);
$kotCopyNumber = (int)$countQuery->fetchColumn() + 1;
$lines = [
    ['text' => trim(setting('restaurant_name', 'AGHA PIZZA & FOOD CENTRE')), 'bold' => true, 'size' => 13],
    ['text' => 'KITCHEN ORDER TICKET', 'bold' => true, 'size' => 11],
    ['text' => str_repeat('-', 32), 'bold' => false],
    ['text' => 'ORDER: ' . $order['order_number'], 'bold' => true, 'size' => 12],
    ['text' => 'KOT COPY: ' . str_pad((string)$kotCopyNumber, 2, '0', STR_PAD_LEFT)],
    ['text' => $service, 'bold' => true, 'size' => 12],
    ['text' => 'TIME: ' . date('d/m/Y g:i A', strtotime((string)$order['created_at']))],
    ['text' => 'WAITER: ' . ($order['waiter_name'] ?: '—')],
];
if ($order['order_type'] === 'DELIVERY') {
    if (!empty($order['customer_name'])) $lines[] = ['text' => 'CUSTOMER: ' . (string)$order['customer_name'], 'bold' => true];
    if (!empty($order['phone'])) $lines[] = ['text' => 'PHONE: ' . (string)$order['phone']];
    if (!empty($order['delivery_address'])) $lines[] = ['text' => 'DELIVER TO: ' . (string)$order['delivery_address'], 'bold' => true];
    if (!empty($order['rider_name'])) $lines[] = ['text' => 'RIDER: ' . (string)$order['rider_name']];
}
if ((int)$order['party_size'] > 0) $lines[] = ['text' => 'GUESTS: ' . (int)$order['party_size']];
if (!in_array($order['order_type'], ['DINE_IN', 'DELIVERY'], true) && $order['customer_name']) $lines[] = ['text' => 'CUSTOMER: ' . $order['customer_name']];
$lines[] = ['text' => str_repeat('-', 32)];
$lastCategory = null;
foreach ($items as $item) {
    $category = trim((string)($item['category_name'] ?: 'OTHER'));
    if ($category !== $lastCategory) {
        $lines[] = ['text' => strtoupper($category), 'bold' => true, 'size' => 10];
        $lastCategory = $category;
    }
    $name = (int)$item['quantity'] . ' x ' . (string)$item['item_name'];
    if (!empty($item['size_name'])) $name .= ' (' . (string)$item['size_name'] . ')';
    $lines[] = ['text' => $name, 'bold' => true, 'size' => 11];
    if (!empty($item['options'])) $lines[] = ['text' => '  ' . (string)$item['options']];
    if (!empty($item['notes'])) $lines[] = ['text' => '  NOTE: ' . (string)$item['notes'], 'bold' => true];
}
if (!empty($order['notes'])) {
    $lines[] = ['text' => str_repeat('-', 32)];
    $lines[] = ['text' => 'ORDER NOTE: ' . (string)$order['notes'], 'bold' => true];
}
$lines[] = ['text' => str_repeat('-', 32)];
$lines[] = ['text' => 'AGHA PIZZA · HUB CHOWKI'];

$reply([
    'ok' => true,
    'printer_name' => trim(setting('kitchen_printer_name')),
    'paper_width_mm' => 80,
    'job' => ['title' => 'KOT ' . $order['order_number'], 'lines' => $lines],
]);
