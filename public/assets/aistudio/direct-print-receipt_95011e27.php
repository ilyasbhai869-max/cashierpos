<?php
declare(strict_types=1);
require dirname(__DIR__, 2) . '/includes/bootstrap.php';
header('Content-Type: application/json; charset=utf-8');
$user = require_staff(['Super Admin', 'Manager', 'Cashier', 'Waiter']);
csrf_check();
$reply = static function (array $data, int $status = 200): void {
    http_response_code($status);
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
};
$orderId = filter_input(INPUT_POST, 'id', FILTER_VALIDATE_INT) ?: 0;
if ($orderId < 1) $reply(['ok' => false, 'error' => 'Invalid order number.'], 422);

$query = db()->prepare(
    'SELECT o.*,t.table_number,c.name customer_name,c.phone,r.receipt_number,rd.display_name rider_name
     FROM ilayas_orders o
     LEFT JOIN ilayas_tables t ON t.id=o.table_id
     LEFT JOIN ilayas_customers c ON c.id=o.customer_id
     LEFT JOIN ilayas_receipts r ON r.order_id=o.id
     LEFT JOIN ilayas_riders rd ON rd.id=o.rider_id
     WHERE o.id=?'
);
$query->execute([$orderId]);
$order = $query->fetch();
if (!$order) $reply(['ok' => false, 'error' => 'Order not found.'], 404);
if (($user['role'] ?? '') === 'Waiter' && (int)$order['waiter_id'] !== (int)$user['id']) $reply(['ok' => false, 'error' => 'This order is not assigned to your waiter account.'], 403);

$itemsQuery = db()->prepare(
    "SELECT i.item_name,i.size_name,i.quantity,i.unit_price,i.line_total,i.notes,
            (SELECT GROUP_CONCAT(CONCAT(option_name,IF(price>0,CONCAT(' + ',ROUND(price)),'')) SEPARATOR ', ')
             FROM ilayas_order_item_options WHERE order_item_id=i.id) options
     FROM ilayas_order_items i WHERE i.order_id=? ORDER BY i.id"
);
$itemsQuery->execute([$orderId]);
$items = $itemsQuery->fetchAll();
if (!$items) $reply(['ok' => false, 'error' => 'This bill has no printable items.'], 422);
$countQuery = db()->prepare("SELECT COUNT(*) FROM ilayas_order_audit WHERE order_id=? AND event_key='receipt_print'");
$countQuery->execute([$orderId]);
$receiptCopyNumber = (int)$countQuery->fetchColumn() + 1;

$service = match ($order['order_type']) {
    'DINE_IN' => 'DINE-IN' . ($order['table_number'] ? ' · TABLE ' . $order['table_number'] : ''),
    'PICKUP' => 'TAKEAWAY',
    default => 'DELIVERY',
};
$lines = [
    ['text' => trim((string)setting('restaurant_name', 'AGHA PIZZA & FOOD CENTRE')), 'bold' => true, 'size' => 14],
    ['text' => trim((string)setting('restaurant_address', 'Main RCD Road, Hub Chowki')), 'size' => 9],
    ['text' => trim((string)setting('restaurant_phone', '0318-0233348')), 'size' => 9],
    ['text' => str_repeat('-', 32)],
    ['text' => $order['payment_status'] === 'Paid' ? 'CUSTOMER RECEIPT' : 'CUSTOMER BILL', 'bold' => true, 'size' => 12],
    ['text' => 'ORDER: ' . (string)$order['order_number'], 'bold' => true, 'size' => 11],
    ['text' => 'CUSTOMER COPY: ' . str_pad((string)$receiptCopyNumber, 2, '0', STR_PAD_LEFT)],
    ['text' => 'RECEIPT: ' . (string)($order['receipt_number'] ?: $order['order_number'])],
    ['text' => 'DATE: ' . date('d/m/Y g:i A', strtotime((string)$order['created_at']))],
    ['text' => 'SERVICE: ' . $service, 'bold' => true],
];
if ((int)$order['party_size'] > 0) $lines[] = ['text' => 'GUESTS: ' . (int)$order['party_size']];
if (!empty($order['customer_name'])) $lines[] = ['text' => 'CUSTOMER: ' . (string)$order['customer_name']];
if (!empty($order['phone'])) $lines[] = ['text' => 'PHONE: ' . (string)$order['phone']];
if ($order['order_type'] === 'DELIVERY') {
    $lines[] = ['text' => 'DELIVER TO: ' . (trim((string)$order['delivery_address']) ?: 'Address not saved'), 'bold' => true];
    if (!empty($order['rider_name'])) $lines[] = ['text' => 'RIDER: ' . (string)$order['rider_name']];
}
$lines[] = ['text' => str_repeat('-', 32)];
foreach ($items as $item) {
    $name = (int)$item['quantity'] . ' x ' . (string)$item['item_name'];
    if (!empty($item['size_name'])) $name .= ' (' . (string)$item['size_name'] . ')';
    $lines[] = ['text' => $name, 'bold' => true];
    if (!empty($item['options'])) $lines[] = ['text' => '  ' . (string)$item['options']];
    if (!empty($item['notes'])) $lines[] = ['text' => '  NOTE: ' . (string)$item['notes']];
    $lines[] = ['text' => '  Rs. ' . number_format((float)$item['line_total'], 2)];
}
$lines[] = ['text' => str_repeat('-', 32)];
$lines[] = ['text' => 'SUBTOTAL: Rs. ' . number_format((float)$order['subtotal'], 2)];
if ((float)$order['discount'] > 0) $lines[] = ['text' => 'DISCOUNT: -Rs. ' . number_format((float)$order['discount'], 2)];
if ((float)$order['delivery_charge'] > 0) $lines[] = ['text' => 'DELIVERY: Rs. ' . number_format((float)$order['delivery_charge'], 2)];
$lines[] = ['text' => 'TOTAL: Rs. ' . number_format((float)$order['grand_total'], 2), 'bold' => true, 'size' => 12];
$dueLabel = $order['payment_status'] === 'Paid' ? 'PAID · ' . (string)$order['payment_method'] : ($order['payment_method'] === 'Cash' ? 'CASH DUE' : 'DUE ON ARRIVAL');
$lines[] = ['text' => $dueLabel, 'bold' => true];
$lines[] = ['text' => str_repeat('-', 32)];
$lines[] = ['text' => 'THANK YOU · AGHA PIZZA', 'bold' => true];

$reply([
    'ok' => true,
    'printer_name' => trim((string)setting('cashier_printer_name')),
    'paper_width_mm' => 80,
    'job' => ['title' => ($order['payment_status'] === 'Paid' ? 'RECEIPT ' : 'BILL ') . (string)$order['order_number'], 'lines' => $lines],
]);
