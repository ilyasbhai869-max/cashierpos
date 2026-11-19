<?php
require dirname(__DIR__, 2) . '/includes/bootstrap.php';
csrf_check();
$user = require_staff(['Super Admin', 'Manager', 'Cashier']);
$id = (int)($_POST['id'] ?? 0);
$pdo = db();
$pdo->beginTransaction();
try {
    $query = $pdo->prepare("SELECT o.id,o.status,k.sent_at FROM ilayas_orders o JOIN ilayas_kitchen_orders k ON k.order_id=o.id WHERE o.id=? FOR UPDATE");
    $query->execute([$id]);
    $order = $query->fetch();
    if (!$order || $order['status'] === 'Cancelled') throw new RuntimeException('Order is not sendable.');
    if (!$order['sent_at']) {
        $pdo->prepare("UPDATE ilayas_kitchen_orders SET status='New',sent_at=NOW() WHERE order_id=?")->execute([$id]);
        $pdo->prepare("INSERT INTO ilayas_order_audit(order_id,actor_id,event_key) VALUES(?,?,'kot_sent')")->execute([$id,(int)$user['id']]);
    }
    $pdo->commit();
} catch (Throwable $error) {
    if ($pdo->inTransaction()) $pdo->rollBack();
    http_response_code(409);
    exit('This order could not be sent to the kitchen.');
}
redirect('/admin/kitchen/index.php?sent=1');
