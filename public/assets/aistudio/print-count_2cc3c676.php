<?php
require dirname(__DIR__, 2) . '/includes/bootstrap.php';
header('Content-Type: application/json; charset=utf-8');
csrf_check();
$user = require_staff(['Super Admin', 'Manager', 'Cashier', 'Kitchen', 'Waiter']);
$id = filter_input(INPUT_POST, 'id', FILTER_VALIDATE_INT);
$kind = (string)($_POST['kind'] ?? '');
if (!$id || !in_array($kind, ['receipt', 'kot'], true)) {
    http_response_code(422);
    echo json_encode(['error' => 'Invalid print request.']);
    exit;
}
$order = db()->prepare('SELECT id FROM ilayas_orders WHERE id=?');
$order->execute([$id]);
if (!$order->fetchColumn()) {
    http_response_code(404);
    echo json_encode(['error' => 'Order not found.']);
    exit;
}
$event = $kind === 'receipt' ? 'receipt_print' : 'kot_print';
$printerSetting = $kind === 'receipt' ? 'cashier_printer_name' : 'kitchen_printer_name';
$printerName = trim(setting($printerSetting));
$reportedPrinter = trim((string)($_POST['printer_name'] ?? ''));
if ($reportedPrinter !== '') $printerName = $reportedPrinter;
$pdo = db();
$pdo->beginTransaction();
try {
    if ($kind === 'kot' && ($_POST['queue_if_needed'] ?? '') === '1') {
        $stateQuery = $pdo->prepare('SELECT o.status,k.sent_at FROM ilayas_orders o JOIN ilayas_kitchen_orders k ON k.order_id=o.id WHERE o.id=? FOR UPDATE');
        $stateQuery->execute([$id]);
        $state = $stateQuery->fetch();
        if (!$state || $state['status'] === 'Cancelled') throw new RuntimeException('Order was cancelled before the KOT print completed.');
        if ($state['status'] === 'Pending') {
            $pdo->prepare("UPDATE ilayas_orders SET status='Confirmed' WHERE id=? AND status='Pending'")->execute([$id]);
            $pdo->prepare("INSERT INTO ilayas_order_audit(order_id,actor_id,event_key) VALUES(?,?,'status_Confirmed')")
                ->execute([$id, (int)$user['id']]);
        }
        if (!$state['sent_at']) {
            $pdo->prepare("UPDATE ilayas_kitchen_orders SET status='New',sent_at=NOW() WHERE order_id=?")->execute([$id]);
            $pdo->prepare("INSERT INTO ilayas_order_audit(order_id,actor_id,event_key) VALUES(?,?,'kot_sent')")
                ->execute([$id, (int)$user['id']]);
        }
    }
    $pdo->prepare('INSERT INTO ilayas_order_audit(order_id,actor_id,event_key,details) VALUES(?,?,?,?)')
        ->execute([$id, (int)$user['id'], $event, json_encode(['kind' => $kind, 'printer_name' => $printerName], JSON_THROW_ON_ERROR)]);
    $pdo->commit();
} catch (Throwable $error) {
    if ($pdo->inTransaction()) $pdo->rollBack();
    http_response_code(409);
    echo json_encode(['error' => $error->getMessage()]);
    exit;
}
$count = db()->prepare('SELECT COUNT(*) FROM ilayas_order_audit WHERE order_id=? AND event_key=?');
$count->execute([$id, $event]);
echo json_encode(['count' => (int)$count->fetchColumn()]);
