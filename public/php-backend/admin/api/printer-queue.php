<?php
declare(strict_types=1);
date_default_timezone_set('Asia/Karachi');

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

$reply = static function (array $data, int $status = 200): void {
    http_response_code($status);
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
};

$rawInput = file_get_contents('php://input');
$jsonBody = is_string($rawInput) && $rawInput !== '' ? json_decode($rawInput, true) : null;
if (!is_array($jsonBody)) $jsonBody = [];

$action = (string)($_POST['action'] ?? $_GET['action'] ?? $jsonBody['action'] ?? '');
$providedToken = trim((string)($_SERVER['HTTP_X_PRINTER_TOKEN'] ?? $_POST['token'] ?? $jsonBody['token'] ?? ''));
$bridgeToken = trim((string)setting('cashier_printer_bridge_token'));

// Persistent monotonic order watermark cursor in ilayas_settings (ZERO time-based expiry: old orders are never swept up, new orders never expire)
function agha_read_print_cursor(PDO $pdo): ?int {
    try {
        $st = $pdo->prepare("SELECT setting_value FROM ilayas_settings WHERE setting_key='auto_print_last_order_id' LIMIT 1");
        $st->execute();
        $val = $st->fetchColumn();
        if ($val === false || $val === null || trim((string)$val) === '') {
            return null;
        }
        return max(0, (int)$val);
    } catch (Throwable $e) {
        return null;
    }
}

function agha_write_print_cursor(PDO $pdo, int $orderId): void {
    $safeId = max(0, $orderId);
    try {
        $st = $pdo->prepare(
            "INSERT INTO ilayas_settings(setting_key, setting_value) VALUES('auto_print_last_order_id', ?)
             ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)"
        );
        $st->execute([(string)$safeId]);
    } catch (Throwable $e) {
        try {
            $pdo->prepare("UPDATE ilayas_settings SET setting_value=? WHERE setting_key='auto_print_last_order_id'")
                ->execute([(string)$safeId]);
        } catch (Throwable $ignore) {
        }
    }
}

function agha_get_or_init_print_cursor(PDO $pdo): int {
    $cursor = agha_read_print_cursor($pdo);
    if ($cursor !== null) {
        return $cursor;
    }
    // First-time baseline: start from current latest order ID so ZERO historical/old orders ever auto-print
    $latestId = (int)$pdo->query("SELECT COALESCE(MAX(id), 0) FROM ilayas_orders")->fetchColumn();
    agha_write_print_cursor($pdo, $latestId);
    return $latestId;
}

// 1) PC Bridge, Website & Mobile App Auto-Print Endpoints (authenticated by X-Printer-Token)
if ($providedToken !== '' && $bridgeToken !== '' && hash_equals($bridgeToken, $providedToken)) {
    $pdo = db();

    if ($action === 'claim') {
        try {
            $autoPrintOn = trim((string)(function_exists('setting') ? setting('auto_print_enabled', '1') : '1'));
            if ($autoPrintOn !== '0') {
                // Monotonic cursor scan: ONLY inspect orders created strictly AFTER auto_print_last_order_id (no time expiry!)
                $cursorId = agha_get_or_init_print_cursor($pdo);
                $stmtNew = $pdo->prepare(
                    "SELECT o.id, o.status, o.waiter_id, o.cashier_id
                     FROM ilayas_orders o
                     WHERE o.id > ?
                     ORDER BY o.id ASC
                     LIMIT 25"
                );
                $stmtNew->execute([$cursorId]);
                $newOrders = $stmtNew->fetchAll();
                $maxSeenId = $cursorId;
                foreach ($newOrders as $ord) {
                    $oid = (int)$ord['id'];
                    if ($oid > $maxSeenId) {
                        $maxSeenId = $oid;
                    }
                    // Only auto-enqueue new online website/app Pending orders (POS cashier & waiter orders handle their own printing)
                    $isOnlinePending = ((string)$ord['status'] === 'Pending')
                        && empty($ord['waiter_id'])
                        && empty($ord['cashier_id']);
                    if ($isOnlinePending) {
                        agha_enqueue_order_print_jobs($pdo, $oid, 'both', 0, '', '', false);
                    }
                }
                if ($maxSeenId > $cursorId) {
                    agha_write_print_cursor($pdo, $maxSeenId);
                }
            }
        } catch (Throwable $ignore) {
        }

        $pdo->beginTransaction();
        try {
            // Skip queued jobs whose parent order was deleted or cancelled
            $pdo->exec(
                "UPDATE ilayas_printer_queue q
                 LEFT JOIN ilayas_orders o ON o.id = q.order_id
                 SET q.status='failed', q.error_message='Skipped: order deleted or cancelled', q.completed_at=NOW()
                 WHERE q.status='queued' AND (o.id IS NULL OR o.status='Cancelled')"
            );

            // Strict at-most-once claim: NEVER auto-requeue 'printing' jobs back to 'queued' (prevents phantom/duplicate old-order prints)
            $query = $pdo->query("SELECT * FROM ilayas_printer_queue WHERE status='queued' ORDER BY id ASC LIMIT 1 FOR UPDATE");
            $job = $query->fetch();
            if (!$job) {
                $pdo->commit();
                $reply(['ok' => true, 'job' => null]);
            }
            $pdo->prepare("UPDATE ilayas_printer_queue SET status='printing',claimed_at=NOW(),attempt_count=attempt_count+1 WHERE id=? AND status='queued'")
                ->execute([(int)$job['id']]);
            $pdo->commit();

            $defaultPrinter = $job['job_kind'] === 'kot'
                ? trim((string)setting('kitchen_printer_name'))
                : trim((string)setting('cashier_printer_name'));

            $reply([
                'ok' => true,
                'job' => [
                    'id' => (int)$job['id'],
                    'kind' => $job['job_kind'],
                    'order_id' => (int)$job['order_id'],
                    'requested_at' => (string)($job['requested_at'] ?? ''),
                    'printer_name' => trim((string)$job['printer_name']) ?: $defaultPrinter,
                    'paper_width_mm' => (int)$job['paper_width_mm'],
                    'logo_base64' => (string)($job['logo_base64'] ?? ''),
                    'job' => json_decode((string)$job['job_payload'], true),
                ],
            ]);
        } catch (Throwable $error) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            $reply(['ok' => false, 'error' => 'Could not claim the next print job.'], 500);
        }
    }

    if ($action === 'complete') {
        $jobId = (int)($_POST['job_id'] ?? $_GET['job_id'] ?? $jsonBody['job_id'] ?? 0);
        $result = (string)($_POST['result'] ?? $jsonBody['result'] ?? 'failed');
        $printerName = trim((string)($_POST['printer_name'] ?? $jsonBody['printer_name'] ?? ''));
        $errorText = substr(trim((string)($_POST['error'] ?? $jsonBody['error'] ?? '')), 0, 1000);
        if (!$jobId || !in_array($result, ['printed', 'failed'], true)) {
            $reply(['ok' => false, 'error' => 'Invalid print completion.'], 422);
        }

        $pdo->beginTransaction();
        try {
            $query = $pdo->prepare("SELECT q.*,k.sent_at,o.status order_status FROM ilayas_printer_queue q LEFT JOIN ilayas_orders o ON o.id=q.order_id LEFT JOIN ilayas_kitchen_orders k ON k.order_id=q.order_id WHERE q.id=? FOR UPDATE");
            $query->execute([$jobId]);
            $job = $query->fetch();
            if (!$job) throw new RuntimeException('Print job not found.');

            // Idempotent ACK: if already finalized as printed, succeed cleanly
            if ($job['status'] === 'printed') {
                $pdo->commit();
                $reply(['ok' => true, 'already_printed' => true]);
            }

            if ($result === 'printed') {
                $pdo->prepare("UPDATE ilayas_printer_queue SET status='printed',printer_name=?,error_message='',completed_at=NOW() WHERE id=?")
                    ->execute([$printerName ?: $job['printer_name'], $jobId]);
                if ($job['job_kind'] === 'kot' && !empty($job['order_id'])) {
                    if ($job['order_status'] === 'Pending') {
                        $pdo->prepare("UPDATE ilayas_orders SET status='Confirmed' WHERE id=? AND status='Pending'")
                            ->execute([(int)$job['order_id']]);
                        try {
                            $pdo->prepare("INSERT INTO ilayas_order_audit(order_id,actor_id,event_key) VALUES(?,?,'status_Confirmed')")
                                ->execute([(int)$job['order_id'], (int)$job['requested_by']]);
                        } catch (Throwable $ignore) {}
                    }
                    if (!$job['sent_at']) {
                        $pdo->prepare("UPDATE ilayas_kitchen_orders SET status='New',sent_at=NOW() WHERE order_id=?")
                            ->execute([(int)$job['order_id']]);
                        try {
                            $pdo->prepare("INSERT INTO ilayas_order_audit(order_id,actor_id,event_key,details) VALUES(?,?,'kot_sent',?)")
                                ->execute([(int)$job['order_id'], (int)$job['requested_by'], json_encode(['printer_name' => $printerName ?: $job['printer_name'], 'remote' => true], JSON_THROW_ON_ERROR)]);
                        } catch (Throwable $ignore) {}
                    }
                    $event = 'kot_print';
                } else {
                    $event = 'receipt_print';
                }
                try {
                    $pdo->prepare('INSERT INTO ilayas_order_audit(order_id,actor_id,event_key,details) VALUES(?,?,?,?)')
                        ->execute([(int)$job['order_id'], (int)$job['requested_by'], $event, json_encode(['printer_name' => $printerName ?: $job['printer_name'], 'remote' => true], JSON_THROW_ON_ERROR)]);
                } catch (Throwable $ignore) {}
            } else {
                $pdo->prepare("UPDATE ilayas_printer_queue SET status='failed',error_message=?,completed_at=NOW() WHERE id=?")
                    ->execute([$errorText ?: 'Printer rejected the job.', $jobId]);
            }
            $pdo->commit();
            $reply(['ok' => true]);
        } catch (Throwable $error) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            $reply(['ok' => false, 'error' => 'Could not save print result.'], 409);
        }
    }

    if ($action === 'clear_pending') {
        $stmt = $pdo->prepare("UPDATE ilayas_printer_queue SET status='failed',error_message='Cleared by cashier',completed_at=NOW() WHERE status IN ('queued','printing')");
        $stmt->execute();
        $cleared = $stmt->rowCount();
        $latestId = (int)$pdo->query("SELECT COALESCE(MAX(id), 0) FROM ilayas_orders")->fetchColumn();
        agha_write_print_cursor($pdo, $latestId);
        $reply(['ok' => true, 'cleared' => $cleared, 'cursor_order_id' => $latestId]);
    }

    if ($action === 'sync_cursor') {
        $latestId = (int)$pdo->query("SELECT COALESCE(MAX(id), 0) FROM ilayas_orders")->fetchColumn();
        agha_write_print_cursor($pdo, $latestId);
        $reply(['ok' => true, 'cursor_order_id' => $latestId]);
    }

    if ($action === 'mobile_enqueue' || $action === 'waiter_enqueue' || $action === 'reprint') {
        $orderId = (int)($_POST['order_id'] ?? $_GET['order_id'] ?? $jsonBody['order_id'] ?? 0);
        $kind = (string)($_POST['kind'] ?? $_GET['kind'] ?? $jsonBody['kind'] ?? 'both');
        $waiterName = trim((string)($_POST['waiter_name'] ?? $jsonBody['waiter_name'] ?? ''));
        $customPayloadRaw = trim((string)($_POST['custom_payload'] ?? $jsonBody['custom_payload'] ?? ''));
        $actorId = (int)($_POST['waiter_id'] ?? $jsonBody['waiter_id'] ?? 0);
        $forceDuplicate = ($action === 'reprint') || !empty($_POST['force']) || !empty($jsonBody['force']);
        if ($orderId < 1 || !in_array($kind, ['kot', 'receipt', 'both'], true)) {
            $reply(['ok' => false, 'error' => 'Invalid order_id or print kind.'], 422);
        }
        $queuedIds = agha_enqueue_order_print_jobs($pdo, $orderId, $kind, $actorId, $waiterName, $customPayloadRaw, $forceDuplicate);
        $reply(['ok' => true, 'queued_ids' => $queuedIds, 'queue_id' => $queuedIds[0] ?? null]);
    }

    if ($action === 'job_status') {
        $queueId = (int)($_GET['queue_id'] ?? $_POST['queue_id'] ?? $jsonBody['queue_id'] ?? 0);
        if ($queueId < 1) $reply(['ok' => false, 'error' => 'Invalid queue_id.'], 422);
        $st = $pdo->prepare('SELECT id,order_id,job_kind,printer_name,status,error_message,completed_at FROM ilayas_printer_queue WHERE id=?');
        $st->execute([$queueId]);
        $row = $st->fetch();
        if (!$row) $reply(['ok' => false, 'error' => 'Print job not found.'], 404);
        $reply(['ok' => true, 'job' => $row]);
    }

    if ($action === 'list') {
        $rows = $pdo->query("SELECT q.id,q.order_id,o.order_number,q.job_kind,q.printer_name,q.status,q.error_message,q.requested_at,q.completed_at FROM ilayas_printer_queue q LEFT JOIN ilayas_orders o ON o.id=q.order_id ORDER BY q.id DESC LIMIT 40")->fetchAll();
        $reply(['ok' => true, 'jobs' => $rows, 'cursor_order_id' => agha_read_print_cursor($pdo)]);
    }

    $reply(['ok' => false, 'error' => 'Unknown printer action.'], 422);
}

// 2) Waiter Phone browser session flow
if (!in_array($action, ['enqueue', 'status'], true)) {
    $reply(['ok' => false, 'error' => 'Printer helper connection was rejected.'], 403);
}
csrf_check();
$user = require_staff(['Waiter', 'Cashier', 'Manager', 'Super Admin']);
if ($action === 'status') {
    $queueId = filter_input(INPUT_POST, 'queue_id', FILTER_VALIDATE_INT) ?: 0;
    $statusQuery = db()->prepare('SELECT status,printer_name,error_message FROM ilayas_printer_queue WHERE id=? AND requested_by=?');
    $statusQuery->execute([$queueId, (int)$user['id']]);
    $queueState = $statusQuery->fetch();
    if (!$queueState) $reply(['ok' => false, 'error' => 'Print request not found.'], 404);
    $reply(['ok' => true, 'status' => $queueState['status'], 'printer_name' => $queueState['printer_name'], 'error' => $queueState['error_message']]);
}

$orderId = filter_input(INPUT_POST, 'order_id', FILTER_VALIDATE_INT) ?: 0;
$kind = (string)($_POST['kind'] ?? '');
if (!$orderId || !in_array($kind, ['kot', 'receipt'], true)) {
    $reply(['ok' => false, 'error' => 'Invalid order or print type.'], 422);
}
$payload = json_decode((string)($_POST['payload'] ?? ''), true);
if (!is_array($payload) || !is_array($payload['job'] ?? null) || !is_array($payload['job']['lines'] ?? null)) {
    $reply(['ok' => false, 'error' => 'The print ticket is invalid.'], 422);
}
$serialized = json_encode($payload['job'], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
$logo = (string)($payload['logo_base64'] ?? '');
$printerSetting = $kind === 'kot' ? 'kitchen_printer_name' : 'cashier_printer_name';
$insert = db()->prepare("INSERT INTO ilayas_printer_queue(order_id,requested_by,job_kind,printer_name,job_payload,logo_base64,paper_width_mm,status) VALUES(?,?,?,?,?,?,80,'queued')");
$insert->execute([$orderId, (int)$user['id'], $kind, trim(setting($printerSetting)), $serialized, $logo ?: null]);
$reply(['ok' => true, 'queue_id' => (int)db()->lastInsertId(), 'message' => 'Sent to the cashier printer queue.']);

function agha_enqueue_order_print_jobs(
    PDO $pdo,
    int $orderId,
    string $kind,
    int $actorId,
    string $waiterOverride = '',
    string $customPayloadRaw = '',
    bool $allowDuplicate = false
): array {
    $oStmt = $pdo->prepare(
        "SELECT o.*, t.table_number, c.name customer_name, c.phone, w.username waiter_name, rd.display_name rider_name
         FROM ilayas_orders o
         LEFT JOIN ilayas_tables t ON t.id=o.table_id
         LEFT JOIN ilayas_customers c ON c.id=o.customer_id
         LEFT JOIN ilayas_admins w ON w.id=o.waiter_id
         LEFT JOIN ilayas_riders rd ON rd.id=o.rider_id
         WHERE o.id=?"
    );
    $oStmt->execute([$orderId]);
    $order = $oStmt->fetch();
    if (!$order) return [];

    $iStmt = $pdo->prepare(
        "SELECT i.item_name, i.size_name, i.quantity, i.unit_price, i.line_total, i.notes,
                COALESCE(cat.name, 'ITEMS') AS category_name
         FROM ilayas_order_items i
         LEFT JOIN ilayas_products p ON p.id=i.product_id
         LEFT JOIN ilayas_categories cat ON cat.id=p.category_id
         WHERE i.order_id=?
         ORDER BY cat.sort_order, cat.name, i.id"
    );
    $iStmt->execute([$orderId]);
    $items = $iStmt->fetchAll();
    if (!$items) return [];

    $paperWidthMm = ((int)(function_exists('setting') ? setting('paper_width_mm', '80') : '80') === 58) ? 58 : 80;
    $W = $paperWidthMm <= 60 ? 30 : 42;
    $center = static fn(string $s) => strlen($s) >= $W ? $s : str_repeat(' ', intdiv($W - strlen($s), 2)) . $s;
    $lr = static function (string $l, string $r) use ($W): string {
        $maxL = max(8, $W - strlen($r) - 1);
        $l = substr($l, 0, $maxL);
        return $l . str_repeat(' ', max(1, $W - strlen($l) - strlen($r))) . $r;
    };
    $kv = static fn(string $k, string $v) => str_pad($k, $paperWidthMm <= 60 ? 11 : 13, ' ') . $v;
    $nameColW = $paperWidthMm <= 60 ? 12 : 19;
    $row4 = static fn(string $a, string $b, string $c, string $d) use ($nameColW, $paperWidthMm) =>
        str_pad(substr($a, 0, $nameColW), $nameColW, ' ')
        . str_pad($b, $paperWidthMm <= 60 ? 4 : 4, ' ', STR_PAD_LEFT)
        . str_pad($c, $paperWidthMm <= 60 ? 6 : 8, ' ', STR_PAD_LEFT)
        . str_pad($d, $paperWidthMm <= 60 ? 8 : 11, ' ', STR_PAD_LEFT);

    $isOnlineSource = (empty($order['waiter_id']) && empty($order['cashier_id']))
        || stripos((string)($order['source'] ?? ''), 'WEB') !== false
        || stripos((string)($order['source'] ?? ''), 'MOBILE') !== false
        || stripos((string)($order['notes'] ?? ''), '[WHATSAPP]') === 0;
    $waiter = !$isOnlineSource
        ? ($waiterOverride !== '' ? $waiterOverride : trim((string)($order['waiter_name'] ?? '')))
        : '';

    $rawOrdType = strtoupper(trim((string)($order['order_type'] ?? $order['service_type'] ?? '')));
    $hasDelivAddr = trim((string)($order['delivery_address'] ?? '')) !== '';
    $hasTable = !empty($order['table_id']) || !empty($order['table_number']);
    if (strpos($rawOrdType, 'DELIV') !== false) {
        $normType = 'DELIVERY';
    } elseif (strpos($rawOrdType, 'PICK') !== false || strpos($rawOrdType, 'TAKE') !== false) {
        $normType = 'PICKUP';
    } elseif (strpos($rawOrdType, 'DINE') !== false || $hasTable) {
        $normType = 'DINE_IN';
    } elseif ($hasDelivAddr || $isOnlineSource) {
        $normType = 'DELIVERY';
    } else {
        $normType = 'DINE_IN';
    }

    $tableLabel = $order['table_number'] ? 'Table ' . $order['table_number'] : 'Table 1';
    $svcKot = $normType === 'DINE_IN' ? 'DINE-IN' : ($normType === 'PICKUP' ? 'TAKEAWAY' : 'DELIVERY');
    $svcRec = $normType === 'DINE_IN' ? 'Dine-In ' . $tableLabel : ($normType === 'PICKUP' ? 'Takeaway' : 'Delivery');
    $nowPkt = (new DateTimeImmutable('now', new DateTimeZone('Asia/Karachi')))->format('d/m/Y g:i:sA');

    $ticketItems = array_map(static fn($it) => [
        'name' => (string)($it['item_name'] ?? ''),
        'size_name' => $it['size_name'] ? (string)$it['size_name'] : null,
        'category' => (string)($it['category_name'] ?? 'ITEMS'),
        'qty' => (float)($it['quantity'] ?? 1),
        'unit_price' => (float)($it['unit_price'] ?? 0),
        'line_total' => (float)($it['line_total'] ?? 0),
        'note' => trim((string)($it['notes'] ?? '')),
    ], $items);

    $ids = [];
    $targets = $kind === 'both' ? ['kot', 'receipt'] : [$kind];
    $dupCheck = $pdo->prepare(
        "SELECT id FROM ilayas_printer_queue WHERE order_id=? AND job_kind=? AND status IN ('queued','printing','printed') LIMIT 1"
    );
    $ins = $pdo->prepare(
        "INSERT INTO ilayas_printer_queue(order_id,requested_by,job_kind,printer_name,job_payload,paper_width_mm,status)
         VALUES(?,?,?,?,?,?,'queued')"
    );

    foreach ($targets as $t) {
        // Idempotency guard: prevent double-enqueuing the same order + ticket kind unless explicitly forced (reprint)
        if (!$allowDuplicate) {
            $dupCheck->execute([$orderId, $t]);
            $existingId = $dupCheck->fetchColumn();
            if ($existingId !== false) {
                $ids[] = (int)$existingId;
                continue;
            }
        }

        $cntStmt = $pdo->prepare("SELECT COUNT(*) FROM ilayas_printer_queue WHERE order_id=? AND job_kind=?");
        $cntStmt->execute([$orderId, $t]);
        $printCount = (int)$cntStmt->fetchColumn() + 1;

        $payloadJson = '';
        if ($kind !== 'both' && $customPayloadRaw !== '') {
            $decoded = json_decode($customPayloadRaw, true);
            if (is_array($decoded) && is_array($decoded['lines'] ?? null)) {
                $payloadJson = json_encode($decoded, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
            }
        }

        if ($payloadJson === '') {
            $lines = [];
            if ($t === 'kot') {
                $lines[] = ['text' => '+' . str_repeat('-', $W - 2) . '+', 'size' => 10];
                $lines[] = ['text' => '|' . str_pad('KOT', $W - 2, ' ', STR_PAD_BOTH) . '|', 'bold' => true, 'size' => 14];
                $lines[] = ['text' => '+' . str_repeat('-', $W - 2) . '+', 'size' => 10];
                $lines[] = ['text' => $center($svcKot), 'bold' => true, 'size' => 12];
                $lines[] = ['text' => str_repeat('-', $W)];
                $lines[] = ['text' => $lr('Order #', (string)$order['order_number']), 'bold' => true];
                $lines[] = ['text' => $lr('Cashier', 'CASHIER'), 'bold' => true];
                if ($normType === 'DINE_IN') {
                    $lines[] = ['text' => $lr('Table #', $tableLabel), 'bold' => true];
                }
                if ($waiter !== '') {
                    $lines[] = ['text' => $lr('Waiter', $waiter), 'bold' => true];
                }
                $lines[] = ['text' => $lr('Persons', (string)((int)($order['party_size'] ?? 0))), 'bold' => true];
                $lines[] = ['text' => $lr('Service Type', $svcKot), 'bold' => true];
                $lines[] = ['text' => str_repeat('.', $W)];

                $lastCat = null;
                foreach ($items as $it) {
                    $cat = strtoupper((string)$it['category_name']);
                    if ($cat !== $lastCat) {
                        $lines[] = ['text' => $center($cat), 'bold' => true, 'size' => 11];
                        $lines[] = ['text' => str_repeat('-', $W)];
                        $lines[] = ['text' => $lr('Item Name', 'Qty'), 'bold' => true];
                        $lines[] = ['text' => str_repeat('-', $W)];
                        $lastCat = $cat;
                    }
                    $label = strtoupper((string)$it['item_name'] . ($it['size_name'] ? ' (' . $it['size_name'] . ')' : ''));
                    $lines[] = ['text' => $lr($label, number_format((float)$it['quantity'], 2)), 'bold' => true, 'size' => 11];
                    if (!empty($it['notes'])) {
                        $lines[] = ['text' => '  NOTE: ' . $it['notes'], 'bold' => true, 'size' => 9];
                    }
                }
                $lines[] = ['text' => str_repeat('-', $W)];
                $lines[] = ['text' => $lr($nowPkt, 'Print Count:' . $printCount), 'size' => 9];
            } else {
                $totalQty = 0;
                foreach ($items as $it) { $totalQty += (int)$it['quantity']; }

                $lines[] = ['text' => $center('AGHA PIZZA'), 'bold' => true, 'size' => 14];
                $lines[] = ['text' => $center('Main RCD Road, Near Lucky Medical, Hub'), 'size' => 9];
                $lines[] = ['text' => $center('085-3371312 / 085-3371313'), 'size' => 9];
                $lines[] = ['text' => $center('Receipt'), 'bold' => true, 'size' => 13];
                $lines[] = ['text' => str_repeat('-', $W)];
                $lines[] = ['text' => $kv('Receipt #', (string)$order['order_number'])];
                $lines[] = ['text' => $kv('Date:', $nowPkt)];
                $lines[] = ['text' => $kv('Cashier:', 'CASHIER')];
                if ($waiter !== '') {
                    $lines[] = ['text' => $kv('Waiter:', $waiter)];
                }
                $lines[] = ['text' => $kv('Service Type:', $svcRec)];
                if ($normType === 'DELIVERY' && !empty($order['rider_name'])) {
                    $lines[] = ['text' => $kv('Rider:', (string)$order['rider_name'])];
                }
                $lines[] = ['text' => $kv('Customer:', (string)($order['customer_name'] ?: 'WALK-IN'))];
                if (!empty($order['phone'])) $lines[] = ['text' => $kv('Phone:', (string)$order['phone'])];
                if ($normType === 'DELIVERY' && !empty($order['delivery_address'])) {
                    $lines[] = ['text' => 'Address: ' . $order['delivery_address'], 'size' => 9];
                }
                $lines[] = ['text' => str_repeat('-', $W)];
                $lines[] = ['text' => $row4('Item Name', 'Qty', 'Price', 'Amount'), 'bold' => true];
                $lines[] = ['text' => str_repeat('-', $W)];
                foreach ($items as $it) {
                    $label = strtoupper((string)$it['item_name'] . ($it['size_name'] ? ' (' . $it['size_name'] . ')' : ''));
                    $lines[] = ['text' => $row4($label, (string)(int)$it['quantity'], number_format((float)$it['unit_price'], 0), number_format((float)$it['line_total'], 0))];
                    if (strlen($label) > $nameColW) {
                        $lines[] = ['text' => trim(substr($label, $nameColW))];
                    }
                    if (!empty($it['notes'])) {
                        $lines[] = ['text' => '  NOTE: ' . $it['notes'], 'size' => 9];
                    }
                }
                $lines[] = ['text' => str_repeat('-', $W)];
                $lines[] = ['text' => $lr('Total Items ' . number_format($totalQty, 2), number_format((float)($order['subtotal'] ?? $order['grand_total']), 2)), 'bold' => true, 'size' => 11];
                if ((float)($order['discount'] ?? 0) > 0) {
                    $lines[] = ['text' => $lr('Discount', '-' . number_format((float)$order['discount'], 2)), 'size' => 10];
                }
                if ((float)($order['delivery_charge'] ?? 0) > 0) {
                    $lines[] = ['text' => $lr('Delivery', number_format((float)$order['delivery_charge'], 2)), 'size' => 10];
                }
                $lines[] = ['text' => str_repeat('-', $W)];
                $lines[] = ['text' => $lr('Net Total', number_format((float)$order['grand_total'], 2)), 'bold' => true, 'size' => 12];
                $lines[] = ['text' => str_repeat('-', $W)];
                $lines[] = ['text' => $center('THANK YOU AND COME AGAIN'), 'bold' => true];
                $lines[] = ['text' => $center('https://agha.pizza'), 'bold' => true];
                $lines[] = ['text' => $center('WhatsApp: 0313-1030365'), 'bold' => true, 'size' => 9];
                $lines[] = ['text' => str_repeat('-', $W)];
                $lines[] = ['text' => $lr($nowPkt, 'SiyanTech'), 'size' => 9];
                $lines[] = ['text' => $lr('Print Count: ' . $printCount, '+923098386362'), 'size' => 9];
            }

            $ticketStruct = [
                'kind' => $t,
                'order_number' => (string)$order['order_number'],
                'created_at' => $nowPkt,
                'service_type' => $normType,
                'svc_kot' => $svcKot,
                'svc_rec' => $svcRec,
                'table_label' => $tableLabel,
                'cashier_name' => 'CASHIER',
                'waiter_name' => $waiter,
                'rider_name' => (string)($order['rider_name'] ?? ''),
                'customer_name' => (string)($order['customer_name'] ?: 'WALK-IN'),
                'customer_phone' => (string)($order['phone'] ?? ''),
                'delivery_address' => (string)($order['delivery_address'] ?? ''),
                'subtotal' => (float)($order['subtotal'] ?? $order['grand_total']),
                'discount' => (float)($order['discount'] ?? 0),
                'delivery_charge' => (float)($order['delivery_charge'] ?? 0),
                'grand_total' => (float)$order['grand_total'],
                'notes' => trim((string)($order['notes'] ?? '')),
                'print_count' => $printCount,
                'items' => $ticketItems,
            ];

            $payloadJson = json_encode([
                'title' => strtoupper($t) . ' ' . $order['order_number'],
                'lines' => $lines,
                'ticket' => $ticketStruct,
            ], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
        }

        $printerName = trim((string)setting($t === 'kot' ? 'kitchen_printer_name' : 'cashier_printer_name'));
        $ins->execute([$orderId, $actorId, $t, $printerName, $payloadJson, $paperWidthMm]);
        $ids[] = (int)$pdo->lastInsertId();
    }
    return $ids;
}
