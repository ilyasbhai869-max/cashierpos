<?php
declare(strict_types=1);
date_default_timezone_set('Asia/Karachi');

@ini_set('display_errors', '0');
$GLOBALS['__agha_pos_sent'] = false;

$aghaCors = static function (): void {
    if (!headers_sent()) {
        header('Access-Control-Allow-Origin: *');
        header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
        header('Access-Control-Allow-Headers: Content-Type, X-Printer-Token, Authorization');
        header('Content-Type: application/json; charset=utf-8');
    }
};

$aghaCors();
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
    $GLOBALS['__agha_pos_sent'] = true;
    http_response_code(204);
    exit;
}

$reply = static function (array $data, int $status = 200) use ($aghaCors): void {
    $GLOBALS['__agha_pos_sent'] = true;
    while (ob_get_level() > 0) {
        @ob_end_clean();
    }
    $aghaCors();
    http_response_code($status);
    $encoded = json_encode($data, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    if ($encoded === false) {
        $encoded = json_encode(['ok' => false, 'error' => 'JSON encode error: ' . json_last_error_msg()]);
    }
    echo $encoded;
    exit;
};

register_shutdown_function(static function () use ($aghaCors): void {
    if (!empty($GLOBALS['__agha_pos_sent'])) return;
    $err = error_get_last();
    while (ob_get_level() > 0) {
        @ob_end_clean();
    }
    $aghaCors();
    http_response_code(500);
    echo json_encode([
        'ok' => false,
        'error' => $err ? ($err['message'] . ' in ' . basename((string)$err['file']) . ':' . $err['line']) : 'pos-desktop.php exited unexpectedly.',
    ], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
});

ob_start();
$bootstrapPath = dirname(__DIR__, 2) . '/includes/bootstrap.php';
if (is_file($bootstrapPath)) {
    require $bootstrapPath;
} else {
    require dirname(__DIR__, 2) . '/includes/db.php';
}
if (ob_get_level() > 0) {
    @ob_end_clean();
}

// Authenticate Agha POS .exe Desktop Client using X-Printer-Token
$providedToken = trim((string)($_SERVER['HTTP_X_PRINTER_TOKEN'] ?? ''));
$bridgeToken = function_exists('setting')
    ? trim((string)setting('cashier_printer_bridge_token'))
    : trim((string)agha_setting('cashier_printer_bridge_token'));
if ($providedToken === '' || $bridgeToken === '' || !hash_equals($bridgeToken, $providedToken)) {
    $reply(['ok' => false, 'error' => 'Invalid or missing X-Printer-Token.'], 403);
}

$pdo = db();
$raw = file_get_contents('php://input');
$jsonBody = is_string($raw) && $raw !== '' ? json_decode($raw, true) : null;
$input = is_array($jsonBody) ? $jsonBody : $_POST;
$action = (string)($_GET['action'] ?? $input['action'] ?? 'bootstrap');

$aghaDetectOrigin = static function (): string {
    $host = (string)($_SERVER['HTTP_HOST'] ?? 'agha.pizza');
    $isHttps = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || strtolower((string)($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https'
        || stripos((string)($_SERVER['HTTP_CF_VISITOR'] ?? ''), 'https') !== false
        || (int)($_SERVER['SERVER_PORT'] ?? 0) === 443
        || stripos($host, 'agha.pizza') !== false;
    return ($isHttps ? 'https' : 'http') . '://' . $host;
};

$aghaLoadMenuProducts = static function (PDO $pdo) use ($aghaDetectOrigin): array {
    $sizesByProduct = [];
    try {
        foreach ($pdo->query("SELECT product_id, size_name, price FROM ilayas_product_sizes ORDER BY price") as $sz) {
            $sizesByProduct[(int)$sz['product_id']][] = [
                'sizeName' => (string)$sz['size_name'],
                'price' => (float)$sz['price'],
            ];
        }
    } catch (Throwable $e) {
    }

    $toppingBySize = [];
    try {
        foreach ($pdo->query("SELECT size_name, price FROM ilayas_product_toppings WHERE active=1 ORDER BY id") as $tp) {
            $toppingBySize[(string)$tp['size_name']] = (float)$tp['price'];
        }
    } catch (Throwable $e) {
    }

    $catsById = [];
    try {
        foreach ($pdo->query("SELECT id, name, slug, sort_order FROM ilayas_categories WHERE active=1 ORDER BY sort_order, name") as $cat) {
            $catsById[(int)$cat['id']] = $cat;
        }
    } catch (Throwable $e) {
    }

    $products = [];
    try {
        // Match main/menu.php: use products() helper when available, otherwise query ilayas_products + ilayas_categories
        if (function_exists('products')) {
            $rawProducts = products();
        } else {
            $rawProducts = $pdo->query("SELECT p.*, COALESCE(c.name, 'Pizza') AS category_name, COALESCE(c.slug, 'food') AS category_slug FROM ilayas_products p LEFT JOIN ilayas_categories c ON c.id=p.category_id WHERE p.active=1 ORDER BY COALESCE(c.sort_order, 999), COALESCE(p.sort_order, 999), p.name")->fetchAll();
        }

        $origin = $aghaDetectOrigin();
        $allowedCatIcons = ['pizza', 'sandwich-burger', 'appetizers', 'pasta', 'tea', 'beverages'];

        foreach ($rawProducts as $rp) {
            $pid = (int)($rp['id'] ?? 0);
            if ($pid <= 0) continue;
            $cid = (int)($rp['category_id'] ?? 0);
            $catRow = $catsById[$cid] ?? null;
            $catName = (string)($catRow['name'] ?? $rp['category_name'] ?? $rp['category'] ?? 'Pizza');
            $catSlug = (string)($catRow['slug'] ?? $rp['category_slug'] ?? 'food');
            $iconSlug = in_array($catSlug, $allowedCatIcons, true) ? $catSlug : 'food';
            $fallbackUrl = $origin . '/main/assets/images/categories/' . $iconSlug . '.svg';

            $rawImg = '';
            if (function_exists('menu_product_image')) {
                $rawImg = trim((string)menu_product_image($rp['image'] ?? null, (string)($rp['name'] ?? '')));
            }
            if ($rawImg === '') {
                $rawImg = trim((string)($rp['image'] ?? $rp['image_url'] ?? ''));
            }
            if ($rawImg !== '' && !preg_match('#^(https?:)?//#i', $rawImg) && strpos($rawImg, 'data:') !== 0) {
                $rawImg = $origin . '/' . ltrim($rawImg, '/');
            }

            $desc = '';
            if (function_exists('product_description')) {
                $desc = trim((string)product_description($rp));
            } elseif (!empty($rp['description'])) {
                $desc = trim((string)$rp['description']);
            }

            $isPizza = (int)($rp['is_pizza'] ?? 0) === 1;
            $products[] = [
                'id' => $pid,
                'name' => (string)($rp['name'] ?? ''),
                'category' => $catName,
                'category_slug' => $catSlug,
                'description' => $desc,
                'is_pizza' => $isPizza ? 1 : 0,
                'base_price' => (float)($rp['base_price'] ?? $rp['price'] ?? 0),
                'image_url' => $rawImg !== '' ? $rawImg : $fallbackUrl,
                'fallback_image' => $fallbackUrl,
                'sizes' => $sizesByProduct[$pid] ?? [],
                'topping_extra_by_size' => $isPizza ? $toppingBySize : (object)[],
            ];
        }
    } catch (Throwable $e) {
        return [];
    }
    return $products;
};

if ($action === 'menu') {
    $reply([
        'ok' => true,
        'products' => $aghaLoadMenuProducts($pdo),
        'synced_at' => date('Y-m-d H:i:s'),
    ]);
}

if ($action === 'bootstrap') {
    $orders = $pdo->query("SELECT o.*,t.table_number,c.name customer_name,c.phone customer_phone,r.display_name rider_name,k.sent_at FROM ilayas_orders o LEFT JOIN ilayas_tables t ON t.id=o.table_id LEFT JOIN ilayas_customers c ON c.id=o.customer_id LEFT JOIN ilayas_riders r ON r.id=o.rider_id LEFT JOIN ilayas_kitchen_orders k ON k.order_id=o.id WHERE o.status<>'Cancelled' ORDER BY o.id DESC LIMIT 80")->fetchAll();
    if ($orders) {
        $ids = array_map(static fn($o) => (int)$o['id'], $orders);
        $marks = implode(',', array_fill(0, count($ids), '?'));
        $itemStmt = $pdo->prepare("SELECT order_id,item_name,size_name,quantity,unit_price,line_total,notes FROM ilayas_order_items WHERE order_id IN ($marks) ORDER BY id");
        $itemStmt->execute($ids);
        $byOrder = [];
        foreach ($itemStmt->fetchAll() as $it) {
            $byOrder[(int)$it['order_id']][] = $it;
        }
        foreach ($orders as &$ord) {
            $ord['items'] = $byOrder[(int)$ord['id']] ?? [];
        }
        unset($ord);
    }

    $customers = $pdo->query("SELECT c.id,c.name,c.phone,COUNT(DISTINCT o.id) total_orders,MAX(o.created_at) last_order_at,(SELECT recent.delivery_address FROM ilayas_orders recent WHERE recent.customer_id=c.id AND recent.order_type='DELIVERY' AND recent.delivery_address IS NOT NULL AND recent.delivery_address<>'' ORDER BY recent.created_at DESC LIMIT 1) last_address FROM ilayas_customers c LEFT JOIN ilayas_orders o ON o.customer_id=c.id GROUP BY c.id ORDER BY last_order_at DESC LIMIT 200")->fetchAll();
    $riders = $pdo->query("SELECT r.id,r.display_name AS name,r.active FROM ilayas_riders r JOIN ilayas_admins a ON a.id=r.admin_id WHERE r.active=1 AND a.active=1 ORDER BY r.display_name")->fetchAll();
    $products = $aghaLoadMenuProducts($pdo);
    $queue = $pdo->query("SELECT q.id,q.order_id,o.order_number,q.job_kind,q.printer_name,q.job_payload,q.status,q.error_message,q.requested_at,q.completed_at FROM ilayas_printer_queue q LEFT JOIN ilayas_orders o ON o.id=q.order_id ORDER BY q.id DESC LIMIT 30")->fetchAll();

    $reply([
        'ok' => true,
        'orders' => $orders,
        'customers' => $customers,
        'riders' => $riders,
        'products' => $products,
        'printer_queue' => $queue,
        'settings' => [
            'kitchen_printer_name' => trim((string)setting('kitchen_printer_name')),
            'cashier_printer_name' => trim((string)setting('cashier_printer_name')),
        ],
    ]);
}

if ($action === 'customer_lookup') {
    $phone = preg_replace('/[^0-9+]/', '', (string)($_GET['phone'] ?? $input['phone'] ?? '')) ?? '';
    if ($phone === '') $reply(['ok' => true, 'customer' => null]);
    $stmt = $pdo->prepare("SELECT c.id,c.name,c.phone,(SELECT o.delivery_address FROM ilayas_orders o WHERE o.customer_id=c.id AND o.order_type='DELIVERY' AND o.delivery_address IS NOT NULL AND o.delivery_address<>'' ORDER BY o.created_at DESC LIMIT 1) AS last_address FROM ilayas_customers c WHERE c.phone=? LIMIT 1");
    $stmt->execute([$phone]);
    $reply(['ok' => true, 'customer' => $stmt->fetch() ?: null]);
}

if ($action === 'create_order') {
    $type = (string)($input['service_type'] ?? 'DINE_IN');
    if (!in_array($type, ['DINE_IN', 'PICKUP', 'DELIVERY'], true)) $type = 'DINE_IN';
    $customerName = trim((string)($input['customer_name'] ?? 'Walk-in')) ?: 'Walk-in';
    $phone = preg_replace('/[^0-9+]/', '', (string)($input['customer_phone'] ?? '')) ?? '';
    $address = trim((string)($input['delivery_address'] ?? ''));
    $riderId = (int)($input['rider_id'] ?? 0);
    $discount = max(0.0, (float)($input['discount'] ?? 0));
    $deliveryCharge = $type === 'DELIVERY' ? max(0.0, (float)($input['delivery_charge'] ?? 0)) : 0.0;
    $paidNow = !empty($input['paid_now']);
    $items = is_array($input['items'] ?? null) ? $input['items'] : [];
    $autoPrint = !isset($input['auto_print']) || !empty($input['auto_print']);
    if (!$items) $reply(['ok' => false, 'error' => 'Order must include at least one item.'], 422);

    $pdo->beginTransaction();
    try {
        $customerId = null;
        if ($phone !== '') {
            $cStmt = $pdo->prepare("INSERT INTO ilayas_customers(name,phone) VALUES(?,?) ON DUPLICATE KEY UPDATE name=VALUES(name),id=LAST_INSERT_ID(id)");
            $cStmt->execute([$customerName, $phone]);
            $customerId = (int)$pdo->lastInsertId();
        }
        $subtotal = 0.0;
        foreach ($items as $it) {
            $subtotal += ((int)($it['qty'] ?? 1)) * ((float)($it['unit_price'] ?? 0));
        }
        $grandTotal = max(0.0, $subtotal - $discount) + $deliveryCharge;
        $orderNumber = next_daily_order_number($pdo);
        $trackingToken = bin2hex(random_bytes(32));
        $reqToken = bin2hex(random_bytes(32));

        $ins = $pdo->prepare("INSERT INTO ilayas_orders(order_number,customer_id,order_type,status,subtotal,discount,delivery_charge,grand_total,payment_method,payment_status,delivery_address,rider_id,rider_status,tracking_token,pos_request_token,notes) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
        $ins->execute([
            $orderNumber,
            $customerId,
            $type,
            'Confirmed',
            $subtotal,
            $discount,
            $deliveryCharge,
            $grandTotal,
            $paidNow ? 'Cash' : ($type === 'DELIVERY' ? 'COD' : 'At counter'),
            $paidNow ? 'Paid' : 'Unpaid',
            $address ?: null,
            ($type === 'DELIVERY' && $riderId > 0) ? $riderId : null,
            ($type === 'DELIVERY' && $riderId > 0) ? 'Assigned' : null,
            $trackingToken,
            $reqToken,
            substr(trim((string)($input['notes'] ?? '')), 0, 500),
        ]);
        $orderId = (int)$pdo->lastInsertId();

        $itemIns = $pdo->prepare("INSERT INTO ilayas_order_items(order_id,product_id,item_name,size_name,quantity,unit_price,line_total,notes) VALUES(?,?,?,?,?,?,?,?)");
        foreach ($items as $it) {
            $qty = max(1, (int)($it['qty'] ?? 1));
            $unit = (float)($it['unit_price'] ?? 0);
            $itemIns->execute([
                $orderId,
                (int)($it['product_id'] ?? 0) ?: null,
                (string)($it['name'] ?? 'Item'),
                $it['size_name'] ?? null,
                $qty,
                $unit,
                $qty * $unit,
                $it['note'] ?? '',
            ]);
        }

        $pdo->prepare("INSERT INTO ilayas_kitchen_orders(order_id,status,sent_at) VALUES(?,'New',NOW())")->execute([$orderId]);
        if ($paidNow) {
            $pdo->prepare("INSERT INTO ilayas_payments(order_id,amount,method,received_by) VALUES(?,?, 'Cash', 0)")->execute([$orderId, $grandTotal]);
            $pdo->prepare("INSERT INTO ilayas_receipts(order_id,receipt_number) VALUES(?,?)")->execute([$orderId, 'RCP-' . date('Ymd') . '-' . $orderId]);
        }
        $pdo->commit();

        if ($autoPrint && function_exists('agha_enqueue_order_print_jobs')) {
            agha_enqueue_order_print_jobs($pdo, $orderId, 'both', 0);
        }
        $reply(['ok' => true, 'order_id' => $orderId, 'order_number' => $orderNumber]);
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        $reply(['ok' => false, 'error' => $e->getMessage()], 500);
    }
}

if ($action === 'assign_rider') {
    $orderId = (int)($input['order_id'] ?? 0);
    $riderId = (int)($input['rider_id'] ?? 0);
    if ($orderId < 1 || $riderId < 1) $reply(['ok' => false, 'error' => 'Select order and rider.'], 422);
    $stmt = $pdo->prepare("UPDATE ilayas_orders SET rider_id=?,rider_status='Assigned',status=CASE WHEN status='Pending' THEN 'Confirmed' ELSE status END WHERE id=? AND order_type='DELIVERY'");
    $stmt->execute([$riderId, $orderId]);
    $reply(['ok' => true]);
}

if ($action === 'take_payment') {
    $orderId = (int)($input['order_id'] ?? 0);
    if ($orderId < 1) $reply(['ok' => false, 'error' => 'Invalid order_id.'], 422);
    $pdo->prepare("UPDATE ilayas_orders SET payment_status='Paid',payment_method='Cash' WHERE id=?")->execute([$orderId]);
    $reply(['ok' => true]);
}

if ($action === 'update_status') {
    $orderId = (int)($input['order_id'] ?? 0);
    $status = (string)($input['status'] ?? '');
    if ($orderId < 1 || !in_array($status, ['Pending', 'Confirmed', 'Out for Delivery', 'Delivered', 'Cancelled'], true)) {
        $reply(['ok' => false, 'error' => 'Invalid order or status.'], 422);
    }
    $pdo->prepare('UPDATE ilayas_orders SET status=? WHERE id=?')->execute([$status, $orderId]);
    $reply(['ok' => true]);
}

if ($action === 'night_close') {
    // Cleanly clears today's orders & print queue at night close while keeping customers, menu, and riders intact
    $mode = (string)($input['mode'] ?? 'delete_today');
    $pdo->beginTransaction();
    try {
        if ($mode === 'delete_today') {
            $ids = $pdo->query("SELECT id FROM ilayas_orders WHERE DATE(created_at)=CURRENT_DATE")->fetchAll(PDO::FETCH_COLUMN);
            if ($ids) {
                $marks = implode(',', array_fill(0, count($ids), '?'));
                $pdo->prepare("DELETE FROM ilayas_order_item_options WHERE order_item_id IN (SELECT id FROM ilayas_order_items WHERE order_id IN ($marks))")->execute($ids);
                $pdo->prepare("DELETE FROM ilayas_order_items WHERE order_id IN ($marks)")->execute($ids);
                $pdo->prepare("DELETE FROM ilayas_kitchen_orders WHERE order_id IN ($marks)")->execute($ids);
                $pdo->prepare("DELETE FROM ilayas_printer_queue WHERE order_id IN ($marks)")->execute($ids);
                $pdo->prepare("DELETE FROM ilayas_payments WHERE order_id IN ($marks)")->execute($ids);
                $pdo->prepare("DELETE FROM ilayas_receipts WHERE order_id IN ($marks)")->execute($ids);
                $pdo->prepare("DELETE FROM ilayas_order_audit WHERE order_id IN ($marks)")->execute($ids);
                $pdo->prepare("DELETE FROM ilayas_rider_locations WHERE order_id IN ($marks)")->execute($ids);
                $pdo->prepare("DELETE FROM ilayas_orders WHERE id IN ($marks)")->execute($ids);
            }
            $deletedCount = count($ids);
        } else {
            $stmt = $pdo->exec("UPDATE ilayas_payments SET report_hidden_at=NOW() WHERE report_hidden_at IS NULL AND DATE(created_at)=CURRENT_DATE");
            $deletedCount = (int)$stmt;
        }
        $pdo->commit();
        $reply(['ok' => true, 'affected' => $deletedCount]);
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        $reply(['ok' => false, 'error' => 'Night close failed: ' . $e->getMessage()], 500);
    }
}

$reply(['ok' => false, 'error' => 'Unknown action.'], 422);
