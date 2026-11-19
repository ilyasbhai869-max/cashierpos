<?php
require dirname(__DIR__, 2) . '/includes/bootstrap.php';
csrf_check();
$user = require_staff(['Super Admin', 'Manager', 'Cashier']);
$id = max(0, (int)($_POST['id'] ?? 0));
$method = 'Cash';
$pdo = db();
$pdo->beginTransaction();
try {
    $s = $pdo->prepare("SELECT o.*,k.sent_at FROM ilayas_orders o LEFT JOIN ilayas_kitchen_orders k ON k.order_id=o.id WHERE o.id=? AND o.payment_status<>'Paid' FOR UPDATE");
    $s->execute([$id]);
    $order = $s->fetch();
    if (!$order) throw new RuntimeException('Order already paid or missing.');
    if ($order['status'] !== 'Confirmed') throw new RuntimeException('Confirm the order before taking payment.');
    if (!$order['sent_at']) throw new RuntimeException('Send the KOT to the printer before payment.');
    $pdo->prepare("UPDATE ilayas_orders SET payment_status='Paid',payment_method=?,cashier_id=? WHERE id=?")->execute([$method, (int)$user['id'], $id]);
    $pdo->prepare('INSERT INTO ilayas_payments(order_id,amount,method,received_by) VALUES(?,?,?,?)')->execute([$id, $order['grand_total'], $method, (int)$user['id']]);
    $pdo->prepare('INSERT IGNORE INTO ilayas_receipts(order_id,receipt_number) VALUES(?,?)')->execute([$id, 'RCP-' . date('Ymd') . '-' . $id]);
    $pdo->prepare("INSERT INTO ilayas_order_audit(order_id,actor_id,event_key) VALUES(?,?,'payment_recorded')")->execute([$id, (int)$user['id']]);
    $pdo->commit();
} catch (Throwable $e) {
    if ($pdo->inTransaction()) $pdo->rollBack();
    http_response_code(409);
    exit('Payment could not be recorded. Confirm the order and make sure its KOT was sent.');
}
redirect('/admin/cashier/receipt.php?id=' . $id . '&print=1');
