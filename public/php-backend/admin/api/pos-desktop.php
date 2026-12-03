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

$aghaIsShopOpen = static function (PDO $pdo): bool {
    try {
        $st = $pdo->prepare("SELECT setting_value FROM ilayas_settings WHERE setting_key='shop_is_open' LIMIT 1");
        $st->execute();
        $val = $st->fetchColumn();
        if ($val !== false) {
            return trim((string)$val) !== '0';
        }
    } catch (Throwable $ignore) {
    }
    if (function_exists('setting')) {
        $v = trim((string)setting('shop_is_open'));
        if ($v !== '') return $v !== '0';
    }
    return true;
};

$aghaLoadToppings = static function (PDO $pdo): array {
    $toppingBySize = [];
    try {
        foreach ($pdo->query("SELECT size_name, price FROM ilayas_product_toppings WHERE active=1 ORDER BY id") as $tp) {
            $toppingBySize[(string)$tp['size_name']] = (float)$tp['price'];
        }
    } catch (Throwable $e) {
    }
    return $toppingBySize;
};

$aghaLoadDeals = static function (PDO $pdo) use ($aghaDetectOrigin): array {
    $deals = [];
    try {
        try {
            $rawDeals = $pdo->query("SELECT * FROM ilayas_deals WHERE active=1 ORDER BY COALESCE(sort_order, 999), id")->fetchAll();
        } catch (Throwable $e1) {
            $rawDeals = $pdo->query("SELECT * FROM ilayas_deals WHERE active=1 ORDER BY id")->fetchAll();
        }
        $origin = $aghaDetectOrigin();
        foreach ($rawDeals as $rd) {
            $did = (int)($rd['id'] ?? 0);
            if ($did <= 0) continue;
            $name = trim((string)($rd['name'] ?? $rd['title'] ?? ''));
            if ($name === '') continue;
            $desc = trim((string)($rd['description'] ?? $rd['items'] ?? ''));
            $price = (float)($rd['price'] ?? $rd['base_price'] ?? 0);

            $rawImg = '';
            if (function_exists('menu_deal_image')) {
                $rawImg = trim((string)menu_deal_image($rd['image'] ?? null, (int)($rd['sort_order'] ?? 0), $name));
            }
            if ($rawImg === '') {
                $rawImg = trim((string)($rd['image_url'] ?? $rd['image'] ?? ''));
            }
            if (strtolower(substr($rawImg, -4)) === '.svg') {
                $rawImg = '';
            }
            if ($rawImg !== '' && !preg_match('#^(https?:)?//#i', $rawImg) && strpos($rawImg, 'data:') !== 0) {
                $rawImg = $origin . '/' . ltrim($rawImg, '/');
            }

            $pizzaCount = (int)($rd['pizza_count'] ?? 0);
            if ($pizzaCount <= 0 && function_exists('deal_pizza_count')) {
                $pizzaCount = (int)deal_pizza_count($desc);
            }
            if ($pizzaCount <= 0 && preg_match('/(\d+)\s*(?:x\s*)?(?:small|medium|large|jumbo|regular|family|pan|thin)?\s*pizzas?\b/i', $name . ' ' . $desc, $pm)) {
                $pizzaCount = (int)$pm[1];
            } elseif ($pizzaCount <= 0 && stripos($name . ' ' . $desc, 'pizza') !== false) {
                $pizzaCount = 1;
            }

            $deals[] = [
                'id' => $did,
                'deal_id' => $did,
                'is_deal' => 1,
                'name' => $name,
                'title' => $name,
                'category' => 'Deals',
                'description' => $desc,
                'price' => $price,
                'base_price' => $price,
                'pizza_count' => $pizzaCount,
                'pizza_size' => trim((string)($rd['pizza_size'] ?? '')),
                'sort_order' => (int)($rd['sort_order'] ?? 0),
                'active' => (int)($rd['active'] ?? 1),
                'image' => $rawImg !== '' ? $rawImg : null,
                'image_url' => $rawImg !== '' ? $rawImg : null,
            ];
        }
    } catch (Throwable $e) {
        return [];
    }
    return $deals;
};

$aghaLoadMenuProducts = static function (PDO $pdo) use ($aghaDetectOrigin, $aghaLoadToppings): array {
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

    $toppingBySize = $aghaLoadToppings($pdo);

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
                $rawImg = trim((string)($rp['image_url'] ?? $rp['image'] ?? ''));
            }
            if (strtolower(substr($rawImg, -4)) === '.svg') {
                $rawImg = '';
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
                'image' => $rawImg !== '' ? $rawImg : null,
                'image_url' => $rawImg !== '' ? $rawImg : null,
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

$aghaEnsure40Tables = static function (PDO $pdo): array {
    try {
        $existingCount = (int)$pdo->query("SELECT COUNT(*) FROM ilayas_tables")->fetchColumn();
        if ($existingCount < 40) {
            $existing = $pdo->query("SELECT table_number FROM ilayas_tables")->fetchAll(PDO::FETCH_COLUMN);
            $have = [];
            foreach ($existing as $tn) {
                $have[trim((string)$tn)] = true;
            }
            $insTbl = $pdo->prepare("INSERT INTO ilayas_tables (table_number, capacity) VALUES (?, 4)");
            for ($n = 1; $n <= 40; $n++) {
                $key = (string)$n;
                if (!isset($have[$key])) {
                    try {
                        $insTbl->execute([$key]);
                    } catch (Throwable $ignore) {
                    }
                }
            }
        }
        return $pdo->query("SELECT t.id,t.table_number,t.capacity,COUNT(CASE WHEN o.order_type='DINE_IN' AND o.status IN ('Pending','Confirmed') AND o.payment_status<>'Paid' THEN 1 END) AS active_tickets,COALESCE(SUM(CASE WHEN o.order_type='DINE_IN' AND o.status IN ('Pending','Confirmed') THEN o.party_size ELSE 0 END),0) AS active_guests,MAX(CASE WHEN o.order_type='DINE_IN' AND o.status IN ('Pending','Confirmed') THEN o.created_at END) AS latest_ticket_at FROM ilayas_tables t LEFT JOIN ilayas_orders o ON o.table_id=t.id AND DATE(o.created_at)=CURRENT_DATE GROUP BY t.id,t.table_number,t.capacity ORDER BY CAST(t.table_number AS UNSIGNED), t.table_number")->fetchAll();
    } catch (Throwable $e) {
        try {
            return $pdo->query("SELECT t.id,t.table_number,t.capacity,COUNT(CASE WHEN o.order_type='DINE_IN' AND o.status IN ('Pending','Confirmed') AND o.payment_status<>'Paid' THEN 1 END) AS active_tickets FROM ilayas_tables t LEFT JOIN ilayas_orders o ON o.table_id=t.id AND DATE(o.created_at)=CURRENT_DATE GROUP BY t.id,t.table_number,t.capacity ORDER BY CAST(t.table_number AS UNSIGNED), t.table_number")->fetchAll();
        } catch (Throwable $e2) {
            $fallback = [];
            for ($n = 1; $n <= 40; $n++) {
                $fallback[] = ['id' => $n, 'table_number' => (string)$n, 'capacity' => 4, 'active_tickets' => 0];
            }
            return $fallback;
        }
    }
};

$aghaFetchRecentOrders = static function (PDO $pdo, int $limit = 120, int $singleOrderId = 0): array {
    $safeLimit = max(1, min(250, $limit));
    $whereClause = $singleOrderId > 0 ? 'o.id=' . $singleOrderId : "o.status<>'Cancelled'";
    $orders = [];
    try {
        $orders = $pdo->query(
            "SELECT o.*,t.table_number,c.name AS customer_name,c.phone AS customer_phone,w.username AS waiter_name,ca.username AS cashier_name,r.display_name AS rider_name,k.sent_at,
                    CASE
                      WHEN o.waiter_id IS NOT NULL AND o.waiter_id > 0 THEN 'WAITER'
                      WHEN o.cashier_id IS NOT NULL AND o.cashier_id > 0 THEN 'POS'
                      WHEN o.notes LIKE '[WHATSAPP]%' THEN 'WHATSAPP'
                      ELSE 'WEB'
                    END AS derived_source
             FROM ilayas_orders o
             LEFT JOIN ilayas_tables t ON t.id=o.table_id
             LEFT JOIN ilayas_customers c ON c.id=o.customer_id
             LEFT JOIN ilayas_admins w ON w.id=o.waiter_id
             LEFT JOIN ilayas_admins ca ON ca.id=o.cashier_id
             LEFT JOIN ilayas_riders r ON r.id=o.rider_id
             LEFT JOIN (SELECT order_id, MAX(sent_at) AS sent_at FROM ilayas_kitchen_orders GROUP BY order_id) k ON k.order_id=o.id
             WHERE {$whereClause}
             ORDER BY o.id DESC
             LIMIT {$safeLimit}"
        )->fetchAll();
    } catch (Throwable $e) {
        // Fallback when optional tables/columns differ on live database
        try {
            $orders = $pdo->query(
                "SELECT o.*,t.table_number,c.name AS customer_name,c.phone AS customer_phone,w.username AS waiter_name,r.display_name AS rider_name
                 FROM ilayas_orders o
                 LEFT JOIN ilayas_tables t ON t.id=o.table_id
                 LEFT JOIN ilayas_customers c ON c.id=o.customer_id
                 LEFT JOIN ilayas_admins w ON w.id=o.waiter_id
                 LEFT JOIN ilayas_riders r ON r.id=o.rider_id
                 WHERE {$whereClause}
                 ORDER BY o.id DESC
                 LIMIT {$safeLimit}"
            )->fetchAll();
        } catch (Throwable $e2) {
            try {
                $orders = $pdo->query("SELECT * FROM ilayas_orders WHERE {$whereClause} ORDER BY id DESC LIMIT {$safeLimit}")->fetchAll();
            } catch (Throwable $e3) {
                $orders = [];
            }
        }
    }

    if ($orders) {
        $ids = array_values(array_unique(array_map(static fn($o) => (int)$o['id'], $orders)));
        $byOrder = [];
        if ($ids) {
            $marks = implode(',', array_fill(0, count($ids), '?'));
            try {
                $itemStmt = $pdo->prepare("SELECT i.order_id,i.product_id,i.item_name,i.size_name,i.quantity,i.unit_price,i.line_total,i.notes,COALESCE(cat.name, CASE WHEN i.product_id IS NULL THEN 'Deals' ELSE 'ITEMS' END) AS category_name FROM ilayas_order_items i LEFT JOIN ilayas_products p ON p.id=i.product_id LEFT JOIN ilayas_categories cat ON cat.id=p.category_id WHERE i.order_id IN ($marks) ORDER BY i.id");
                $itemStmt->execute($ids);
                foreach ($itemStmt->fetchAll() as $it) {
                    $byOrder[(int)$it['order_id']][] = $it;
                }
            } catch (Throwable $e) {
                try {
                    $itemStmt = $pdo->prepare("SELECT order_id,item_name,size_name,quantity,unit_price,line_total,notes FROM ilayas_order_items WHERE order_id IN ($marks) ORDER BY id");
                    $itemStmt->execute($ids);
                    foreach ($itemStmt->fetchAll() as $it) {
                        $byOrder[(int)$it['order_id']][] = $it;
                    }
                } catch (Throwable $ignore) {
                }
            }
        }
        $deduped = [];
        $seen = [];
        foreach ($orders as $ord) {
            $oid = (int)($ord['id'] ?? 0);
            if ($oid <= 0 || isset($seen[$oid])) continue;
            $seen[$oid] = true;
            $ord['items'] = $byOrder[$oid] ?? [];
            // Always prioritize authoritative waiter_id / cashier_id so Cashier & Waiter orders NEVER show up under Mobile App
            if (!empty($ord['waiter_id']) && (int)$ord['waiter_id'] > 0) {
                $ord['source'] = 'WAITER';
            } elseif (!empty($ord['cashier_id']) && (int)$ord['cashier_id'] > 0) {
                $ord['source'] = 'POS';
            } elseif (stripos((string)($ord['notes'] ?? ''), '[WHATSAPP]') === 0) {
                $ord['source'] = 'WHATSAPP';
            } else {
                $rawSrc = strtoupper(trim((string)($ord['source'] ?? '')));
                if ($rawSrc === '' || $rawSrc === 'UNKNOWN') {
                    $ord['source'] = $ord['derived_source'] ?? 'WEB';
                } elseif (strpos($rawSrc, 'WAITER') !== false) {
                    $ord['source'] = 'WAITER';
                } elseif (strpos($rawSrc, 'POS') !== false || strpos($rawSrc, 'CASHIER') !== false || strpos($rawSrc, 'COUNTER') !== false) {
                    $ord['source'] = 'POS';
                } elseif (strpos($rawSrc, 'WHATSAPP') !== false) {
                    $ord['source'] = 'WHATSAPP';
                } elseif (strpos($rawSrc, 'MOBILE') !== false || strpos($rawSrc, 'APP') !== false) {
                    $ord['source'] = 'MOBILE_APP';
                } else {
                    $ord['source'] = 'WEB';
                }
            }

            $isOnlineOrder = in_array($ord['source'], ['WEB', 'MOBILE_APP', 'WHATSAPP'], true);
            // Website / online orders must NEVER display a waiter name on receipts or KOT
            if ($isOnlineOrder) {
                $ord['waiter_name'] = null;
                $ord['waiter_id'] = null;
            }

            // Normalize order_type so Website / Online orders with delivery address or no table always resolve as DELIVERY
            $rawOrdType = strtoupper(trim((string)($ord['order_type'] ?? $ord['service_type'] ?? '')));
            $hasDelivAddr = trim((string)($ord['delivery_address'] ?? '')) !== '';
            $hasTable = !empty($ord['table_id']) || trim((string)($ord['table_number'] ?? '')) !== '';
            if (strpos($rawOrdType, 'DELIV') !== false) {
                $ord['order_type'] = 'DELIVERY';
            } elseif (strpos($rawOrdType, 'PICK') !== false || strpos($rawOrdType, 'TAKE') !== false) {
                $ord['order_type'] = 'PICKUP';
            } elseif (strpos($rawOrdType, 'DINE') !== false || $hasTable) {
                $ord['order_type'] = 'DINE_IN';
            } elseif ($hasDelivAddr || $isOnlineOrder) {
                $ord['order_type'] = 'DELIVERY';
            } else {
                $ord['order_type'] = 'DINE_IN';
            }

            $deduped[] = $ord;
        }
        return $deduped;
    }
    return [];
};

if ($action === 'tables') {
    $reply([
        'ok' => true,
        'total_tables' => 40,
        'tables' => $aghaEnsure40Tables($pdo),
    ]);
}

if ($action === 'shop_status') {
    $isOpen = $aghaIsShopOpen($pdo);
    $reply([
        'ok' => true,
        'shop_is_open' => $isOpen ? 1 : 0,
        'shop_closed' => !$isOpen,
    ]);
}

if ($action === 'set_shop_status') {
    $rawOpen = $input['shop_is_open'] ?? $input['is_open'] ?? null;
    if ($rawOpen === null) {
        $reply(['ok' => false, 'error' => 'Specify shop_is_open (1 or 0).'], 422);
    }
    $boolParsed = filter_var($rawOpen, FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE);
    $isOpen = $boolParsed !== null ? $boolParsed : ((int)$rawOpen === 1);
    $nextVal = $isOpen ? '1' : '0';
    $pdo->prepare("INSERT INTO ilayas_settings(setting_key, setting_value) VALUES('shop_is_open', ?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)")
        ->execute([$nextVal]);
    $reply([
        'ok' => true,
        'shop_is_open' => (int)$nextVal,
        'shop_closed' => $nextVal === '0',
    ]);
}

if ($action === 'menu') {
    $shopOpen = $aghaIsShopOpen($pdo);
    $reply([
        'ok' => true,
        'products' => $aghaLoadMenuProducts($pdo),
        'deals' => $aghaLoadDeals($pdo),
        'topping_extra_by_size' => $aghaLoadToppings($pdo),
        'tables' => $aghaEnsure40Tables($pdo),
        'shop_is_open' => $shopOpen ? 1 : 0,
        'synced_at' => date('Y-m-d H:i:s'),
    ]);
}

// Ultra-fast lightweight polling endpoint (does NOT query menu, customers, tables, or staff so agha.pizza stays blazing fast)
if ($action === 'live_orders') {
    $orders = $aghaFetchRecentOrders($pdo, 120);
    $queue = [];
    try {
        $queue = $pdo->query("SELECT q.id,q.order_id,o.order_number,q.job_kind,q.printer_name,q.status,q.error_message,q.requested_at,q.completed_at FROM ilayas_printer_queue q LEFT JOIN ilayas_orders o ON o.id=q.order_id ORDER BY q.id DESC LIMIT 20")->fetchAll();
    } catch (Throwable $e) {
    }
    $reply([
        'ok' => true,
        'orders' => $orders,
        'printer_queue' => $queue,
    ]);
}

if ($action === 'bootstrap') {
    $skipMenu = !empty($_GET['skip_menu']) || !empty($input['skip_menu']);
    $orders = $aghaFetchRecentOrders($pdo, 120);

    // Fast customers query safe under MySQL ONLY_FULL_GROUP_BY
    $customers = [];
    try {
        $customers = $pdo->query("SELECT c.id,c.name,c.phone,COUNT(o.id) AS total_orders,MAX(o.created_at) AS last_order_at,MAX(CASE WHEN o.order_type='DELIVERY' AND o.delivery_address IS NOT NULL AND o.delivery_address<>'' THEN o.delivery_address ELSE NULL END) AS last_address FROM ilayas_customers c LEFT JOIN ilayas_orders o ON o.customer_id=c.id GROUP BY c.id,c.name,c.phone ORDER BY last_order_at DESC LIMIT 150")->fetchAll();
    } catch (Throwable $e) {
    }
    $riders = [];
    try {
        $hasRiderPhone = false;
        try {
            $hasRiderPhone = (bool)$pdo->query("SHOW COLUMNS FROM ilayas_riders LIKE 'phone'")->fetch();
        } catch (Throwable $ignore) {}
        if ($hasRiderPhone) {
            $riders = $pdo->query("SELECT r.id,r.admin_id,r.display_name AS name,COALESCE(r.phone,'') AS phone,r.active FROM ilayas_riders r LEFT JOIN ilayas_admins a ON a.id=r.admin_id WHERE r.active=1 AND (a.id IS NULL OR a.active=1) ORDER BY r.display_name")->fetchAll();
        } else {
            $riders = $pdo->query("SELECT r.id,r.admin_id,r.display_name AS name,'' AS phone,r.active FROM ilayas_riders r LEFT JOIN ilayas_admins a ON a.id=r.admin_id WHERE r.active=1 AND (a.id IS NULL OR a.active=1) ORDER BY r.display_name")->fetchAll();
        }
    } catch (Throwable $e) {
    }
    $staffRows = [];
    try {
        $staffRows = $pdo->query("SELECT a.id,a.username,a.role,a.active,r.id AS rider_id,r.display_name FROM ilayas_admins a LEFT JOIN ilayas_riders r ON r.admin_id=a.id ORDER BY a.id DESC LIMIT 100")->fetchAll();
    } catch (Throwable $e) {
    }
    $categories = [];
    $products = [];
    $deals = [];
    $toppingBySize = $aghaLoadToppings($pdo);
    if (!$skipMenu) {
        try {
            $categories = $pdo->query("SELECT id,name,slug FROM ilayas_categories WHERE active=1 ORDER BY sort_order,name")->fetchAll();
        } catch (Throwable $e) {
        }
        $products = $aghaLoadMenuProducts($pdo);
        $deals = $aghaLoadDeals($pdo);
    }
    $tables = $aghaEnsure40Tables($pdo);
    $queue = [];
    try {
        $queue = $pdo->query("SELECT q.id,q.order_id,o.order_number,q.job_kind,q.printer_name,q.status,q.error_message,q.requested_at,q.completed_at FROM ilayas_printer_queue q LEFT JOIN ilayas_orders o ON o.id=q.order_id ORDER BY q.id DESC LIMIT 25")->fetchAll();
    } catch (Throwable $e) {
    }
    $riderLocations = [];
    try {
        $riderLocations = $pdo->query("SELECT l.rider_id,l.order_id,l.latitude,l.longitude,l.speed_kmh,l.heading,l.accuracy_m,l.battery_pct,l.recorded_at,r.display_name AS rider_name,COALESCE(r.phone,'') AS rider_phone,o.order_number,o.status AS order_status,o.delivery_address,c.name AS customer_name FROM ilayas_rider_locations l INNER JOIN (SELECT rider_id, MAX(recorded_at) AS max_ts FROM ilayas_rider_locations GROUP BY rider_id) latest ON latest.rider_id=l.rider_id AND latest.max_ts=l.recorded_at INNER JOIN ilayas_riders r ON r.id=l.rider_id AND r.active=1 LEFT JOIN ilayas_orders o ON o.id=l.order_id LEFT JOIN ilayas_customers c ON c.id=o.customer_id ORDER BY l.recorded_at DESC LIMIT 50")->fetchAll();
    } catch (Throwable $e) {
        try {
            $riderLocations = $pdo->query("SELECT l.rider_id,l.order_id,l.latitude,l.longitude,l.recorded_at,r.display_name AS rider_name,o.order_number FROM ilayas_rider_locations l INNER JOIN (SELECT rider_id, MAX(recorded_at) AS max_ts FROM ilayas_rider_locations GROUP BY rider_id) latest ON latest.rider_id=l.rider_id AND latest.max_ts=l.recorded_at INNER JOIN ilayas_riders r ON r.id=l.rider_id AND r.active=1 LEFT JOIN ilayas_orders o ON o.id=l.order_id ORDER BY l.recorded_at DESC LIMIT 50")->fetchAll();
        } catch (Throwable $e2) {
        }
    }
    $shopOpen = $aghaIsShopOpen($pdo);

    $reply([
        'ok' => true,
        'orders' => $orders,
        'customers' => $customers,
        'riders' => $riders,
        'rider_locations' => $riderLocations,
        'staff' => $staffRows,
        'categories' => $categories,
        'tables' => $tables,
        'products' => $products,
        'deals' => $deals,
        'topping_extra_by_size' => $toppingBySize,
        'printer_queue' => $queue,
        'shop_is_open' => $shopOpen ? 1 : 0,
        'shop_closed' => !$shopOpen,
        'settings' => [
            'kitchen_printer_name' => function_exists('setting') ? trim((string)setting('kitchen_printer_name')) : '',
            'cashier_printer_name' => function_exists('setting') ? trim((string)setting('cashier_printer_name')) : '',
            'shop_is_open' => $shopOpen ? 1 : 0,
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
    $rawType = strtoupper(trim((string)($input['service_type'] ?? $input['order_type'] ?? 'DINE_IN')));
    if ($rawType === 'TAKEAWAY' || $rawType === 'TAKE_AWAY') $rawType = 'PICKUP';
    if ($rawType === 'DINE-IN' || $rawType === 'DINEIN') $rawType = 'DINE_IN';
    $type = in_array($rawType, ['DINE_IN', 'PICKUP', 'DELIVERY'], true) ? $rawType : 'DINE_IN';

    $customerName = trim((string)($input['customer_name'] ?? $input['name'] ?? 'Walk-in')) ?: 'Walk-in';
    $rawPhone = preg_replace('/[^0-9+]/', '', (string)($input['customer_phone'] ?? $input['phone'] ?? '')) ?? '';
    $phoneDigits = preg_replace('/[^0-9]/', '', $rawPhone) ?? '';
    // Require at least 5 real digits so blank/placeholder phones NEVER insert '' into ilayas_customers.phone
    $phone = strlen($phoneDigits) >= 5 ? $rawPhone : '';

    $address = trim((string)($input['delivery_address'] ?? $input['address'] ?? ''));
    $sourceTag = strtoupper(trim((string)($input['source'] ?? '')));
    $isWhatsApp = ($sourceTag === 'WHATSAPP');
    $isWebSource = ($sourceTag === 'WEB' || $sourceTag === 'ONLINE' || $sourceTag === 'MOBILE_APP');
    $riderId = (int)($input['rider_id'] ?? 0);
    $waiterId = (int)($input['waiter_id'] ?? 0);
    $cashierId = (int)($input['cashier_id'] ?? 0);
    if (!$isWhatsApp && !$isWebSource && $waiterId <= 0 && $cashierId <= 0) {
        $cashierId = (int)$pdo->query("SELECT id FROM ilayas_admins WHERE active=1 ORDER BY CASE WHEN role='Cashier' THEN 1 WHEN role='Manager' THEN 2 WHEN role='Super Admin' THEN 3 ELSE 4 END, id LIMIT 1")->fetchColumn();
    }
    $validWaiterId = null;
    if ($waiterId > 0) {
        try {
            $wChk = $pdo->prepare('SELECT id FROM ilayas_admins WHERE id=? LIMIT 1');
            $wChk->execute([$waiterId]);
            $wCol = $wChk->fetchColumn();
            if ($wCol !== false) {
                $validWaiterId = (int)$wCol;
            }
        } catch (Throwable $ignore) {
        }
    }

    $tableId = (int)($input['table_id'] ?? 0);
    $tableNumber = preg_replace('/[^A-Za-z0-9\-]/', '', str_ireplace('Table', '', trim((string)($input['table_number'] ?? $input['table_no'] ?? '')))) ?? '';
    if ($tableId <= 0 && $tableNumber !== '' && $type === 'DINE_IN') {
        $tStmt = $pdo->prepare('SELECT id FROM ilayas_tables WHERE table_number=? LIMIT 1');
        $tStmt->execute([$tableNumber]);
        $tCol = $tStmt->fetchColumn();
        if ($tCol !== false) {
            $tableId = (int)$tCol;
        } else {
            try {
                $pdo->prepare('INSERT INTO ilayas_tables (table_number, capacity) VALUES (?, 4)')->execute([$tableNumber]);
                $tableId = (int)$pdo->lastInsertId();
            } catch (Throwable $ignore) {
            }
        }
    }
    $discount = max(0.0, (float)($input['discount'] ?? 0));
    $deliveryCharge = $type === 'DELIVERY' ? max(0.0, (float)($input['delivery_charge'] ?? 0)) : 0.0;
    $paidNow = !empty($input['paid_now']);
    $items = is_array($input['items'] ?? null) ? $input['items'] : [];
    // Waiter orders and remote clients print on PC when auto_print is enabled; Counter PC orders print locally on PC
    $autoPrint = !empty($input['auto_print']) && ($validWaiterId !== null || $waiterId > 0 || !empty($input['remote_print']));
    if (!$items) $reply(['ok' => false, 'error' => 'Order must include at least one item.'], 422);

    $rawNotes = trim((string)($input['notes'] ?? ''));
    if ($isWhatsApp && stripos($rawNotes, '[WHATSAPP]') !== 0) {
        $rawNotes = trim('[WHATSAPP] ' . $rawNotes);
    }

    // Inspect nullable constraints once before transaction so NOT NULL columns (customer_id, rider_status) NEVER fail with 1048/1062
    $customerIdNullable = true;
    try {
        $cidCol = $pdo->query("SHOW COLUMNS FROM ilayas_orders LIKE 'customer_id'")->fetch();
        if ($cidCol && strtoupper((string)($cidCol['Null'] ?? 'YES')) === 'NO') {
            $customerIdNullable = false;
        }
    } catch (Throwable $ignore) {
    }

    $pdo->beginTransaction();
    try {
        $customerId = null;
        if ($phone !== '') {
            // Look up existing customer by phone first to avoid duplicate-key race/errors
            $findC = $pdo->prepare('SELECT id FROM ilayas_customers WHERE phone=? LIMIT 1');
            $findC->execute([$phone]);
            $existingCid = $findC->fetchColumn();
            if ($existingCid !== false) {
                $customerId = (int)$existingCid;
                if ($customerName !== '' && strcasecmp($customerName, 'Walk-in') !== 0) {
                    try {
                        $pdo->prepare('UPDATE ilayas_customers SET name=? WHERE id=?')->execute([$customerName, $customerId]);
                    } catch (Throwable $ignore) {
                    }
                }
            } else {
                $cStmt = $pdo->prepare("INSERT INTO ilayas_customers(name,phone) VALUES(?,?) ON DUPLICATE KEY UPDATE name=VALUES(name),id=LAST_INSERT_ID(id)");
                $cStmt->execute([$customerName, $phone]);
                $customerId = (int)$pdo->lastInsertId();
            }
        } elseif (!$customerIdNullable) {
            // Waiter/Walk-in order without phone when ilayas_orders.customer_id is NOT NULL: reuse a single walk-in record (never insert duplicate '')
            $walkInId = $pdo->query("SELECT id FROM ilayas_customers WHERE phone IN ('WALKIN','0000000000','') ORDER BY id ASC LIMIT 1")->fetchColumn();
            if ($walkInId !== false) {
                $customerId = (int)$walkInId;
            } else {
                $cStmt = $pdo->prepare("INSERT INTO ilayas_customers(name,phone) VALUES(?,?) ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)");
                $cStmt->execute(['Walk-in Customer', 'WALKIN']);
                $customerId = (int)$pdo->lastInsertId();
            }
        }

        $subtotal = 0.0;
        foreach ($items as $it) {
            $qtyVal = max(1, (int)($it['qty'] ?? $it['quantity'] ?? 1));
            $unitVal = (float)($it['unit_price'] ?? $it['price'] ?? 0);
            $subtotal += $qtyVal * $unitVal;
        }
        $grandTotal = max(0.0, $subtotal - $discount) + $deliveryCharge;
        $orderNumber = function_exists('next_daily_order_number')
            ? next_daily_order_number($pdo)
            : ('AGH-' . date('Ymd') . '-' . random_int(100, 999));
        $trackingToken = bin2hex(random_bytes(32));
        $reqToken = bin2hex(random_bytes(32));

        $hasRider = ($type === 'DELIVERY' && $riderId > 0);
        if ($hasRider) {
            $ins = $pdo->prepare("INSERT INTO ilayas_orders(order_number,customer_id,order_type,status,subtotal,discount,delivery_charge,grand_total,payment_method,payment_status,delivery_address,table_id,waiter_id,cashier_id,rider_id,rider_status,tracking_token,pos_request_token,notes) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
            $ins->execute([
                $orderNumber,
                $customerId,
                $type,
                $isWhatsApp ? 'Pending' : 'Confirmed',
                $subtotal,
                $discount,
                $deliveryCharge,
                $grandTotal,
                $paidNow ? 'Cash' : 'COD',
                $paidNow ? 'Paid' : 'Unpaid',
                $address !== '' ? $address : '',
                ($type === 'DINE_IN' && $tableId > 0) ? $tableId : null,
                $validWaiterId,
                ($isWhatsApp || $validWaiterId !== null) ? null : ($cashierId > 0 ? $cashierId : null),
                $riderId,
                'Assigned',
                $trackingToken,
                $reqToken,
                substr($rawNotes, 0, 500),
            ]);
        } else {
            // Omit rider_status so MySQL automatically uses the non-null column DEFAULT (prevents 1048 cannot be null)
            $ins = $pdo->prepare("INSERT INTO ilayas_orders(order_number,customer_id,order_type,status,subtotal,discount,delivery_charge,grand_total,payment_method,payment_status,delivery_address,table_id,waiter_id,cashier_id,rider_id,tracking_token,pos_request_token,notes) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,NULL,?,?,?)");
            $ins->execute([
                $orderNumber,
                $customerId,
                $type,
                $isWhatsApp ? 'Pending' : 'Confirmed',
                $subtotal,
                $discount,
                $deliveryCharge,
                $grandTotal,
                $paidNow ? 'Cash' : ($type === 'DELIVERY' ? 'COD' : 'At counter'),
                $paidNow ? 'Paid' : 'Unpaid',
                $address !== '' ? $address : '',
                ($type === 'DINE_IN' && $tableId > 0) ? $tableId : null,
                $validWaiterId,
                ($isWhatsApp || $validWaiterId !== null) ? null : ($cashierId > 0 ? $cashierId : null),
                $trackingToken,
                $reqToken,
                substr($rawNotes, 0, 500),
            ]);
        }
        $orderId = (int)$pdo->lastInsertId();

        // Persist explicit source if column exists so POS Counter bills, Waiter, and Website orders stay strictly separated
        try {
            if ($pdo->query("SHOW COLUMNS FROM ilayas_orders LIKE 'source'")->fetch()) {
                $resolvedSourceCol = $validWaiterId !== null
                    ? 'WAITER'
                    : ($isWhatsApp ? 'WHATSAPP' : ($isWebSource ? ($sourceTag === 'MOBILE_APP' ? 'MOBILE_APP' : 'WEB') : 'POS'));
                $pdo->prepare('UPDATE ilayas_orders SET source=? WHERE id=?')->execute([$resolvedSourceCol, $orderId]);
            }
        } catch (Throwable $ignore) {
        }

        $hasItemIsDeal = false;
        $hasItemDealId = false;
        try {
            $itemCols = $pdo->query("SHOW COLUMNS FROM ilayas_order_items")->fetchAll(PDO::FETCH_COLUMN);
            $hasItemIsDeal = in_array('is_deal', $itemCols, true);
            $hasItemDealId = in_array('deal_id', $itemCols, true);
        } catch (Throwable $ignore) {
        }

        $extraItemColsSql = ($hasItemIsDeal ? ',is_deal' : '') . ($hasItemDealId ? ',deal_id' : '');
        $extraItemValsSql = ($hasItemIsDeal ? ',?' : '') . ($hasItemDealId ? ',?' : '');
        $itemIns = $pdo->prepare("INSERT INTO ilayas_order_items(order_id,product_id,item_name,size_name,quantity,unit_price,line_total,notes{$extraItemColsSql}) VALUES(?,?,?,?,?,?,?,?{$extraItemValsSql})");
        foreach ($items as $it) {
            $qty = max(1, (int)($it['qty'] ?? $it['quantity'] ?? 1));
            $unit = (float)($it['unit_price'] ?? $it['price'] ?? 0);
            $itemName = (string)($it['item_name'] ?? $it['name'] ?? 'Item');
            $sizeName = $it['size_name'] ?? $it['size'] ?? null;
            $itemNote = (string)($it['note'] ?? $it['notes'] ?? '');
            $isDealItem = !empty($it['is_deal']) ? 1 : 0;
            $dealIdVal = (int)($it['deal_id'] ?? 0) ?: null;
            // Never write deal IDs into product_id to prevent ilayas_products FK / ID collisions
            $productIdVal = $isDealItem ? null : ((int)($it['product_id'] ?? 0) ?: null);

            $rowParams = [
                $orderId,
                $productIdVal,
                $itemName,
                ($sizeName !== null && $sizeName !== '') ? $sizeName : null,
                $qty,
                $unit,
                $qty * $unit,
                $itemNote,
            ];
            if ($hasItemIsDeal) $rowParams[] = $isDealItem;
            if ($hasItemDealId) $rowParams[] = $dealIdVal;
            $itemIns->execute($rowParams);
        }

        try {
            $pdo->prepare("INSERT INTO ilayas_kitchen_orders(order_id,status,sent_at) VALUES(?,'New',NOW())")->execute([$orderId]);
        } catch (Throwable $ignore) {
        }
        if ($paidNow) {
            $payerId = $cashierId > 0 ? $cashierId : ($validWaiterId ?? null);
            try {
                $pdo->prepare("INSERT INTO ilayas_payments(order_id,amount,method,received_by) VALUES(?,?, 'Cash', ?)")->execute([$orderId, $grandTotal, $payerId]);
            } catch (Throwable $ignore) {
                try {
                    $pdo->prepare("INSERT INTO ilayas_payments(order_id,amount,method) VALUES(?,?, 'Cash')")->execute([$orderId, $grandTotal]);
                } catch (Throwable $ignore2) {
                }
            }
            try {
                $pdo->prepare("INSERT INTO ilayas_receipts(order_id,receipt_number) VALUES(?,?)")->execute([$orderId, 'RCP-' . date('Ymd') . '-' . $orderId]);
            } catch (Throwable $ignore) {
            }
        }
        $pdo->commit();

        $queueId = null;
        if ($autoPrint && function_exists('agha_enqueue_order_print_jobs')) {
            $printKind = $validWaiterId !== null ? 'kot' : 'both';
            $qIds = agha_enqueue_order_print_jobs($pdo, $orderId, $printKind, $validWaiterId ?? $cashierId);
            $queueId = is_array($qIds) ? ($qIds[0] ?? null) : null;
        }
        $reply(['ok' => true, 'order_id' => $orderId, 'order_number' => $orderNumber, 'queue_id' => $queueId]);
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        $reply(['ok' => false, 'error' => 'Create order failed: ' . $e->getMessage()], 500);
    }
}

// Append extra items to an existing order (e.g. open Dine-In table / active order add-on)
if ($action === 'add_order_items') {
    $orderId = (int)($input['order_id'] ?? 0);
    $items = is_array($input['items'] ?? null) ? $input['items'] : [];
    $extraNotes = trim((string)($input['notes'] ?? ''));
    $paidNow = !empty($input['paid_now']);
    $autoPrint = !empty($input['auto_print']) && !empty($input['remote_print']);

    if ($orderId < 1 || !$items) {
        $reply(['ok' => false, 'error' => 'Select a valid order and at least one item to add.'], 422);
    }

    $pdo->beginTransaction();
    try {
        $ordStmt = $pdo->prepare('SELECT id, order_number, status, discount, delivery_charge, payment_status, notes FROM ilayas_orders WHERE id=? LIMIT 1 FOR UPDATE');
        $ordStmt->execute([$orderId]);
        $ordRow = $ordStmt->fetch();
        if (!$ordRow) {
            $pdo->rollBack();
            $reply(['ok' => false, 'error' => 'Order not found in database.'], 404);
        }
        if ((string)($ordRow['status'] ?? '') === 'Cancelled') {
            $pdo->rollBack();
            $reply(['ok' => false, 'error' => 'Cannot add items to a cancelled order.'], 422);
        }

        $hasAddIsDeal = false;
        $hasAddDealId = false;
        try {
            $itemCols = $pdo->query("SHOW COLUMNS FROM ilayas_order_items")->fetchAll(PDO::FETCH_COLUMN);
            $hasAddIsDeal = in_array('is_deal', $itemCols, true);
            $hasAddDealId = in_array('deal_id', $itemCols, true);
        } catch (Throwable $ignore) {
        }

        $extraAddColsSql = ($hasAddIsDeal ? ',is_deal' : '') . ($hasAddDealId ? ',deal_id' : '');
        $extraAddValsSql = ($hasAddIsDeal ? ',?' : '') . ($hasAddDealId ? ',?' : '');
        $itemIns = $pdo->prepare("INSERT INTO ilayas_order_items(order_id,product_id,item_name,size_name,quantity,unit_price,line_total,notes{$extraAddColsSql}) VALUES(?,?,?,?,?,?,?,?{$extraAddValsSql})");
        foreach ($items as $it) {
            $qty = max(1, (int)($it['qty'] ?? $it['quantity'] ?? 1));
            $unit = (float)($it['unit_price'] ?? $it['price'] ?? 0);
            $itemName = (string)($it['item_name'] ?? $it['name'] ?? 'Item');
            $sizeName = $it['size_name'] ?? $it['size'] ?? null;
            $itemNote = (string)($it['note'] ?? $it['notes'] ?? '');
            $isDealItem = !empty($it['is_deal']) ? 1 : 0;
            $dealIdVal = (int)($it['deal_id'] ?? 0) ?: null;
            $productIdVal = $isDealItem ? null : ((int)($it['product_id'] ?? 0) ?: null);

            $rowParams = [
                $orderId,
                $productIdVal,
                $itemName,
                ($sizeName !== null && $sizeName !== '') ? $sizeName : null,
                $qty,
                $unit,
                $qty * $unit,
                $itemNote,
            ];
            if ($hasAddIsDeal) $rowParams[] = $isDealItem;
            if ($hasAddDealId) $rowParams[] = $dealIdVal;
            $itemIns->execute($rowParams);
        }

        $sumStmt = $pdo->prepare('SELECT COALESCE(SUM(line_total), 0) FROM ilayas_order_items WHERE order_id=?');
        $sumStmt->execute([$orderId]);
        $newSubtotal = (float)$sumStmt->fetchColumn();
        $discountVal = max(0.0, (float)($ordRow['discount'] ?? 0));
        $deliveryVal = max(0.0, (float)($ordRow['delivery_charge'] ?? 0));
        $newGrandTotal = max(0.0, $newSubtotal - $discountVal) + $deliveryVal;

        $existingNotes = trim((string)($ordRow['notes'] ?? ''));
        $mergedNotes = $existingNotes;
        if ($extraNotes !== '') {
            $mergedNotes = $existingNotes !== '' ? ($existingNotes . ' | + ' . $extraNotes) : $extraNotes;
        }
        $mergedNotes = substr($mergedNotes, 0, 500);

        if ($paidNow) {
            $pdo->prepare("UPDATE ilayas_orders SET subtotal=?, grand_total=?, notes=?, payment_status='Paid', payment_method='Cash' WHERE id=?")
                ->execute([$newSubtotal, $newGrandTotal, $mergedNotes, $orderId]);
        } else {
            $pdo->prepare('UPDATE ilayas_orders SET subtotal=?, grand_total=?, notes=? WHERE id=?')
                ->execute([$newSubtotal, $newGrandTotal, $mergedNotes, $orderId]);
        }

        $pdo->commit();

        if ($autoPrint && function_exists('agha_enqueue_order_print_jobs')) {
            agha_enqueue_order_print_jobs($pdo, $orderId, 'kot', 0, '', '', true);
        }

        $updatedList = $aghaFetchRecentOrders($pdo, 1, $orderId);
        $reply([
            'ok' => true,
            'order_id' => $orderId,
            'order_number' => (string)$ordRow['order_number'],
            'subtotal' => $newSubtotal,
            'grand_total' => $newGrandTotal,
            'order' => $updatedList[0] ?? null,
        ]);
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        $reply(['ok' => false, 'error' => 'Add items failed: ' . $e->getMessage()], 500);
    }
}

// Manager: Create Staff Account (Cashier, Rider, Waiter, Manager)
if ($action === 'create_staff') {
    $username = trim((string)($input['username'] ?? ''));
    $password = (string)($input['password'] ?? '');
    $role = trim((string)($input['role'] ?? 'Cashier'));
    $displayName = trim((string)($input['display_name'] ?? $username));
    $phone = preg_replace('/[^0-9+- ]/', '', (string)($input['phone'] ?? '')) ?? '';

    if ($username === '' || strlen($password) < 4) {
        $reply(['ok' => false, 'error' => 'Enter a valid username and password (min 4 characters).'], 422);
    }
    if (!in_array($role, ['Cashier', 'Rider', 'Waiter', 'Manager'], true)) {
        $reply(['ok' => false, 'error' => 'Invalid staff role.'], 422);
    }

    $chk = $pdo->prepare('SELECT id FROM ilayas_admins WHERE LOWER(TRIM(username))=LOWER(?) LIMIT 1');
    $chk->execute([$username]);
    if ($chk->fetchColumn()) {
        $reply(['ok' => false, 'error' => 'Username already exists. Choose another username.'], 409);
    }

    $hash = password_hash($password, PASSWORD_BCRYPT);
    $pdo->beginTransaction();
    try {
        $hasForceCol = false;
        try {
            $hasForceCol = (bool)$pdo->query("SHOW COLUMNS FROM ilayas_admins LIKE 'force_password_change'")->fetch();
        } catch (Throwable $ignored) {}

        if ($hasForceCol) {
            $pdo->prepare('INSERT INTO ilayas_admins(username,password_hash,role,active,force_password_change) VALUES(?,?,?,1,0)')
                ->execute([$username, $hash, $role]);
        } else {
            $pdo->prepare('INSERT INTO ilayas_admins(username,password_hash,role,active) VALUES(?,?,?,1)')
                ->execute([$username, $hash, $role]);
        }
        $adminId = (int)$pdo->lastInsertId();

        $riderId = null;
        if ($role === 'Rider') {
            $riderLabel = $displayName !== '' ? $displayName : $username;
            $hasPhoneCol = false;
            try {
                $hasPhoneCol = (bool)$pdo->query("SHOW COLUMNS FROM ilayas_riders LIKE 'phone'")->fetch();
            } catch (Throwable $ignored) {}
            if ($hasPhoneCol) {
                $pdo->prepare('INSERT INTO ilayas_riders(admin_id,display_name,phone,active) VALUES(?,?,?,1)')
                    ->execute([$adminId, $riderLabel, $phone]);
            } else {
                $pdo->prepare('INSERT INTO ilayas_riders(admin_id,display_name,active) VALUES(?,?,1)')
                    ->execute([$adminId, $phone !== '' ? ($riderLabel . ' (' . $phone . ')') : $riderLabel]);
            }
            $riderId = (int)$pdo->lastInsertId();
        }

        $pdo->commit();
        $reply([
            'ok' => true,
            'staff' => [
                'id' => $adminId,
                'username' => $username,
                'display_name' => $displayName ?: $username,
                'role' => $role,
                'phone' => $phone,
                'active' => 1,
                'rider_id' => $riderId,
            ],
        ]);
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        $reply(['ok' => false, 'error' => 'Could not create staff: ' . $e->getMessage()], 500);
    }
}

if ($action === 'toggle_staff') {
    $staffId = (int)($input['staff_id'] ?? 0);
    if ($staffId < 1) $reply(['ok' => false, 'error' => 'Invalid staff_id.'], 422);
    $cur = $pdo->prepare('SELECT active FROM ilayas_admins WHERE id=?');
    $cur->execute([$staffId]);
    $val = $cur->fetchColumn();
    if ($val === false) $reply(['ok' => false, 'error' => 'Staff member not found.'], 404);
    $next = ((int)$val === 1) ? 0 : 1;
    $pdo->prepare('UPDATE ilayas_admins SET active=? WHERE id=?')->execute([$next, $staffId]);
    $pdo->prepare('UPDATE ilayas_riders SET active=? WHERE admin_id=?')->execute([$next, $staffId]);
    $reply(['ok' => true, 'active' => $next]);
}

// Manager: Upload Product / Deal Image
if ($action === 'upload_product_image') {
    $root = dirname(__DIR__, 2);
    $relDir = 'main/assets/images/products';
    $absDir = $root . '/' . $relDir;
    if (!is_dir($absDir)) {
        @mkdir($absDir, 0755, true);
    }
    if (!is_dir($absDir) || !is_writable($absDir)) {
        $relDir = 'uploads/menu';
        $absDir = $root . '/' . $relDir;
        if (!is_dir($absDir)) @mkdir($absDir, 0755, true);
    }

    $ext = 'webp';
    $rawBytes = '';
    if (!empty($_FILES['image']['tmp_name']) && is_uploaded_file($_FILES['image']['tmp_name'])) {
        $origName = (string)($_FILES['image']['name'] ?? 'item.jpg');
        $parsedExt = strtolower(pathinfo($origName, PATHINFO_EXTENSION));
        if (in_array($parsedExt, ['jpg', 'jpeg', 'png', 'webp', 'gif'], true)) {
            $ext = $parsedExt;
        }
        $rawBytes = (string)file_get_contents($_FILES['image']['tmp_name']);
    } else {
        $b64 = (string)($input['image_base64'] ?? '');
        if (preg_match('#^data:image/(png|jpeg|jpg|webp|gif);base64,(.+)$#is', $b64, $m)) {
            $ext = strtolower($m[1]) === 'jpeg' ? 'jpg' : strtolower($m[1]);
            $decoded = base64_decode($m[2], true);
            if (is_string($decoded)) $rawBytes = $decoded;
        }
    }

    if ($rawBytes === '') {
        $reply(['ok' => false, 'error' => 'No valid image payload received.'], 422);
    }

    $safeSlug = preg_replace('/[^a-z0-9-]+/', '-', strtolower(trim((string)($input['name'] ?? 'product')))) ?: 'product';
    $fileName = trim($safeSlug, '-') . '-' . date('YmdHis') . '-' . substr(bin2hex(random_bytes(3)), 0, 6) . '.' . $ext;
    $targetFile = $absDir . '/' . $fileName;
    if (@file_put_contents($targetFile, $rawBytes) === false) {
        $reply(['ok' => false, 'error' => 'Could not save uploaded image file on server.'], 500);
    }
    $relPath = $relDir . '/' . $fileName;
    $fullUrl = $aghaDetectOrigin() . '/' . ltrim($relPath, '/');
    $reply(['ok' => true, 'image_path' => $relPath, 'image_url' => $fullUrl]);
}

// Manager: Edit Price / Picture / Description OR Create New Deal (syncs ilayas_deals when Deal, ilayas_products otherwise)
if ($action === 'save_deal' || $action === 'save_product') {
    $isDealSave = $action === 'save_deal'
        || !empty($input['is_deal'])
        || (int)($input['deal_id'] ?? 0) > 0
        || strcasecmp(trim((string)($input['category'] ?? '')), 'Deals') === 0;
    $dealId = max(0, (int)($input['deal_id'] ?? ($isDealSave ? ($input['product_id'] ?? 0) : 0)));
    $productId = (int)($input['product_id'] ?? 0);
    $name = trim((string)($input['name'] ?? ''));
    $categoryName = trim((string)($input['category'] ?? 'Deals')) ?: 'Deals';
    $description = trim((string)($input['description'] ?? ''));
    $basePrice = max(0.0, (float)($input['base_price'] ?? $input['price'] ?? 0));
    $isPizza = !empty($input['is_pizza']) ? 1 : 0;
    $imagePath = trim((string)($input['image'] ?? ''));
    $active = isset($input['active']) ? ((int)$input['active'] === 1 ? 1 : 0) : 1;
    $sizes = is_array($input['sizes'] ?? null) ? $input['sizes'] : [];

    if ($name === '') {
        $reply(['ok' => false, 'error' => 'Product or deal name is required.'], 422);
    }

    if ($isDealSave) {
        try {
            if ($dealId > 0) {
                if ($imagePath !== '') {
                    $pdo->prepare('UPDATE ilayas_deals SET name=?,description=?,price=?,active=?,image=? WHERE id=?')
                        ->execute([$name, $description !== '' ? $description : $name, $basePrice, $active, $imagePath, $dealId]);
                } else {
                    $pdo->prepare('UPDATE ilayas_deals SET name=?,description=?,price=?,active=? WHERE id=?')
                        ->execute([$name, $description !== '' ? $description : $name, $basePrice, $active, $dealId]);
                }
            } else {
                $pdo->prepare('INSERT INTO ilayas_deals(name,description,price,active,image) VALUES(?,?,?,?,?)')
                    ->execute([$name, $description !== '' ? $description : $name, $basePrice, $active, $imagePath !== '' ? $imagePath : null]);
                $dealId = (int)$pdo->lastInsertId();
            }
            $reply([
                'ok' => true,
                'deal_id' => $dealId,
                'products' => $aghaLoadMenuProducts($pdo),
                'deals' => $aghaLoadDeals($pdo),
            ]);
        } catch (Throwable $e) {
            $reply(['ok' => false, 'error' => 'Could not save deal: ' . $e->getMessage()], 500);
        }
    }

    $pdo->beginTransaction();
    try {
        $catSlug = preg_replace('/[^a-z0-9-]+/', '-', strtolower($categoryName)) ?: 'deals';
        $cStmt = $pdo->prepare('SELECT id FROM ilayas_categories WHERE LOWER(TRIM(name))=LOWER(?) OR slug=? LIMIT 1');
        $cStmt->execute([$categoryName, $catSlug]);
        $catId = $cStmt->fetchColumn();
        if ($catId === false) {
            $pdo->prepare('INSERT INTO ilayas_categories(name,slug,sort_order,active) VALUES(?,?,99,1)')
                ->execute([$categoryName, trim($catSlug, '-')]);
            $catId = (int)$pdo->lastInsertId();
        } else {
            $catId = (int)$catId;
        }

        if ($productId > 0) {
            if ($imagePath !== '') {
                $pdo->prepare('UPDATE ilayas_products SET name=?,category_id=?,description=?,base_price=?,is_pizza=?,image=?,active=1 WHERE id=?')
                    ->execute([$name, $catId, $description, $basePrice, $isPizza, $imagePath, $productId]);
            } else {
                $pdo->prepare('UPDATE ilayas_products SET name=?,category_id=?,description=?,base_price=?,is_pizza=?,active=1 WHERE id=?')
                    ->execute([$name, $catId, $description, $basePrice, $isPizza, $productId]);
            }
        } else {
            $pdo->prepare('INSERT INTO ilayas_products(category_id,name,description,base_price,is_pizza,image,active,sort_order) VALUES(?,?,?,?,?,?,1,10)')
                ->execute([$catId, $name, $description, $basePrice, $isPizza, $imagePath ?: null]);
            $productId = (int)$pdo->lastInsertId();
        }

        if ($sizes) {
            $pdo->prepare('DELETE FROM ilayas_product_sizes WHERE product_id=?')->execute([$productId]);
            $sIns = $pdo->prepare('INSERT INTO ilayas_product_sizes(product_id,size_name,price) VALUES(?,?,?)');
            foreach ($sizes as $sz) {
                $sName = trim((string)($sz['sizeName'] ?? $sz['size_name'] ?? ''));
                $sPrice = max(0.0, (float)($sz['price'] ?? 0));
                if ($sName !== '' && $sPrice > 0) {
                    $sIns->execute([$productId, $sName, $sPrice]);
                }
            }
        }

        $pdo->commit();
        $reply([
            'ok' => true,
            'product_id' => $productId,
            'products' => $aghaLoadMenuProducts($pdo),
            'deals' => $aghaLoadDeals($pdo),
        ]);
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        $reply(['ok' => false, 'error' => 'Could not save product/deal: ' . $e->getMessage()], 500);
    }
}

$aghaEnsureRiderLocationSchema = static function (PDO $pdo): void {
    try {
        $pdo->exec("CREATE TABLE IF NOT EXISTS ilayas_rider_locations (
            rider_id INT NOT NULL,
            order_id INT NOT NULL DEFAULT 0,
            latitude DECIMAL(10,7) NOT NULL,
            longitude DECIMAL(10,7) NOT NULL,
            speed_kmh DECIMAL(6,2) NULL,
            heading DECIMAL(6,2) NULL,
            accuracy_m DECIMAL(7,2) NULL,
            battery_pct TINYINT UNSIGNED NULL,
            recorded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (rider_id, order_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        $cols = $pdo->query("SHOW COLUMNS FROM ilayas_rider_locations")->fetchAll(PDO::FETCH_COLUMN);
        if (!in_array('speed_kmh', $cols, true)) {
            $pdo->exec("ALTER TABLE ilayas_rider_locations ADD COLUMN speed_kmh DECIMAL(6,2) NULL");
        }
        if (!in_array('heading', $cols, true)) {
            $pdo->exec("ALTER TABLE ilayas_rider_locations ADD COLUMN heading DECIMAL(6,2) NULL");
        }
        if (!in_array('accuracy_m', $cols, true)) {
            $pdo->exec("ALTER TABLE ilayas_rider_locations ADD COLUMN accuracy_m DECIMAL(7,2) NULL");
        }
        if (!in_array('battery_pct', $cols, true)) {
            $pdo->exec("ALTER TABLE ilayas_rider_locations ADD COLUMN battery_pct TINYINT UNSIGNED NULL");
        }
    } catch (Throwable $ignore) {
    }
};

// Rider App Endpoints
if ($action === 'rider_orders') {
    $riderId = (int)($_GET['rider_id'] ?? $input['rider_id'] ?? 0);
    $adminId = (int)($_GET['admin_id'] ?? $input['admin_id'] ?? 0);
    if ($riderId <= 0 && $adminId > 0) {
        $rQ = $pdo->prepare('SELECT id FROM ilayas_riders WHERE admin_id=? LIMIT 1');
        $rQ->execute([$adminId]);
        $riderId = (int)$rQ->fetchColumn();
    }
    if ($riderId > 0) {
        $st = $pdo->prepare("SELECT o.*,c.name customer_name,c.phone customer_phone FROM ilayas_orders o LEFT JOIN ilayas_customers c ON c.id=o.customer_id WHERE o.order_type='DELIVERY' AND o.rider_id=? AND o.status<>'Cancelled' ORDER BY o.id DESC LIMIT 40");
        $st->execute([$riderId]);
        $rows = $st->fetchAll();
    } else {
        $rows = $pdo->query("SELECT o.*,c.name customer_name,c.phone customer_phone FROM ilayas_orders o LEFT JOIN ilayas_customers c ON c.id=o.customer_id WHERE o.order_type='DELIVERY' AND o.status<>'Cancelled' ORDER BY o.id DESC LIMIT 40")->fetchAll();
    }
    $reply(['ok' => true, 'rider_id' => $riderId, 'orders' => $rows]);
}

if ($action === 'rider_update_status') {
    $orderId = (int)($input['order_id'] ?? 0);
    $status = (string)($input['status'] ?? '');
    $riderStatus = (string)($input['rider_status'] ?? $status);
    $collectedCash = !empty($input['collected_cash']);
    if ($orderId < 1 || !in_array($status, ['Confirmed', 'Out for Delivery', 'Delivered'], true)) {
        $reply(['ok' => false, 'error' => 'Invalid rider status update.'], 422);
    }
    if ($collectedCash) {
        $pdo->prepare("UPDATE ilayas_orders SET status=?,rider_status=?,payment_status='Paid',payment_method='Cash' WHERE id=?")
            ->execute([$status, $riderStatus, $orderId]);
    } else {
        $pdo->prepare('UPDATE ilayas_orders SET status=?,rider_status=? WHERE id=?')
            ->execute([$status, $riderStatus, $orderId]);
    }
    $reply(['ok' => true]);
}

if ($action === 'rider_locations') {
    $rows = [];
    try {
        $rows = $pdo->query("SELECT l.rider_id,l.order_id,l.latitude,l.longitude,l.speed_kmh,l.heading,l.accuracy_m,l.battery_pct,l.recorded_at,r.display_name AS rider_name,COALESCE(r.phone,'') AS rider_phone,o.order_number,o.status AS order_status,o.delivery_address,c.name AS customer_name FROM ilayas_rider_locations l INNER JOIN (SELECT rider_id, MAX(recorded_at) AS max_ts FROM ilayas_rider_locations GROUP BY rider_id) latest ON latest.rider_id=l.rider_id AND latest.max_ts=l.recorded_at INNER JOIN ilayas_riders r ON r.id=l.rider_id AND r.active=1 LEFT JOIN ilayas_orders o ON o.id=l.order_id LEFT JOIN ilayas_customers c ON c.id=o.customer_id ORDER BY l.recorded_at DESC LIMIT 50")->fetchAll();
    } catch (Throwable $e) {
        try {
            $rows = $pdo->query("SELECT l.rider_id,l.order_id,l.latitude,l.longitude,l.recorded_at,r.display_name AS rider_name,o.order_number FROM ilayas_rider_locations l INNER JOIN (SELECT rider_id, MAX(recorded_at) AS max_ts FROM ilayas_rider_locations GROUP BY rider_id) latest ON latest.rider_id=l.rider_id AND latest.max_ts=l.recorded_at INNER JOIN ilayas_riders r ON r.id=l.rider_id AND r.active=1 LEFT JOIN ilayas_orders o ON o.id=l.order_id ORDER BY l.recorded_at DESC LIMIT 50")->fetchAll();
        } catch (Throwable $e2) {
        }
    }
    $reply(['ok' => true, 'locations' => $rows, 'server_time' => date('Y-m-d H:i:s')]);
}

if ($action === 'rider_location') {
    $riderId = (int)($input['rider_id'] ?? 0);
    $adminId = (int)($input['admin_id'] ?? 0);
    if ($riderId <= 0 && $adminId > 0) {
        $rQ = $pdo->prepare('SELECT id FROM ilayas_riders WHERE admin_id=? LIMIT 1');
        $rQ->execute([$adminId]);
        $riderId = (int)$rQ->fetchColumn();
    }
    $orderId = max(0, (int)($input['order_id'] ?? 0));
    $lat = (float)($input['latitude'] ?? 0);
    $lng = (float)($input['longitude'] ?? 0);
    if ($riderId < 1 || abs($lat) > 90 || abs($lng) > 180 || ($lat == 0.0 && $lng == 0.0)) {
        $reply(['ok' => false, 'error' => 'Invalid rider GPS coordinates.'], 422);
    }

    $aghaEnsureRiderLocationSchema($pdo);

    $speedKmh = null;
    if (isset($input['speed_kmh']) && is_numeric($input['speed_kmh'])) {
        $speedKmh = max(0.0, min(160.0, round((float)$input['speed_kmh'], 2)));
    } elseif (isset($input['speed_mps']) && is_numeric($input['speed_mps'])) {
        $speedKmh = max(0.0, min(160.0, round((float)$input['speed_mps'] * 3.6, 2)));
    } elseif (isset($input['speed']) && is_numeric($input['speed'])) {
        $rawSpd = (float)$input['speed'];
        $unit = strtolower(trim((string)($input['speed_unit'] ?? 'mps')));
        $speedKmh = $unit === 'kmh' || $unit === 'km/h'
            ? max(0.0, min(160.0, round($rawSpd, 2)))
            : max(0.0, min(160.0, round($rawSpd * 3.6, 2)));
    }

    $heading = null;
    if (isset($input['heading']) && is_numeric($input['heading'])) {
        $heading = round(fmod(((float)$input['heading']) + 360.0, 360.0), 1);
    } elseif (isset($input['bearing']) && is_numeric($input['bearing'])) {
        $heading = round(fmod(((float)$input['bearing']) + 360.0, 360.0), 1);
    }

    $accuracyM = null;
    if (isset($input['accuracy_m']) && is_numeric($input['accuracy_m'])) {
        $accuracyM = max(0.0, min(5000.0, round((float)$input['accuracy_m'], 1)));
    } elseif (isset($input['accuracy']) && is_numeric($input['accuracy'])) {
        $accuracyM = max(0.0, min(5000.0, round((float)$input['accuracy'], 1)));
    }

    $batteryPct = null;
    if (isset($input['battery_pct']) && is_numeric($input['battery_pct'])) {
        $batteryPct = max(0, min(100, (int)round((float)$input['battery_pct'])));
    } elseif (isset($input['battery']) && is_numeric($input['battery'])) {
        $batteryPct = max(0, min(100, (int)round((float)$input['battery'])));
    }

    // Fallback speed computation from previous GPS point if device didn't supply speed
    if ($speedKmh === null) {
        try {
            $prevQ = $pdo->prepare('SELECT latitude, longitude, UNIX_TIMESTAMP(recorded_at) AS prev_ts FROM ilayas_rider_locations WHERE rider_id=? ORDER BY recorded_at DESC LIMIT 1');
            $prevQ->execute([$riderId]);
            $prev = $prevQ->fetch();
            if ($prev) {
                $dt = time() - (int)$prev['prev_ts'];
                if ($dt >= 2 && $dt <= 120) {
                    $pLat = deg2rad((float)$prev['latitude']);
                    $pLng = deg2rad((float)$prev['longitude']);
                    $cLat = deg2rad($lat);
                    $cLng = deg2rad($lng);
                    $a = sin(($cLat - $pLat) / 2) ** 2 + cos($pLat) * cos($cLat) * (sin(($cLng - $pLng) / 2) ** 2);
                    $distKm = 6371.0 * 2.0 * atan2(sqrt($a), sqrt(max(0.0, 1.0 - $a)));
                    $computed = round($distKm / ($dt / 3600.0), 1);
                    if ($computed <= 140.0) {
                        $speedKmh = $computed < 1.5 ? 0.0 : $computed;
                    }
                }
            }
        } catch (Throwable $ignore) {
        }
    }

    try {
        $pdo->prepare('INSERT INTO ilayas_rider_locations(rider_id,order_id,latitude,longitude,speed_kmh,heading,accuracy_m,battery_pct) VALUES(?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE latitude=VALUES(latitude),longitude=VALUES(longitude),speed_kmh=VALUES(speed_kmh),heading=VALUES(heading),accuracy_m=VALUES(accuracy_m),battery_pct=COALESCE(VALUES(battery_pct),battery_pct),recorded_at=CURRENT_TIMESTAMP')
            ->execute([$riderId, $orderId, $lat, $lng, $speedKmh, $heading, $accuracyM, $batteryPct]);
    } catch (Throwable $e) {
        $pdo->prepare('INSERT INTO ilayas_rider_locations(rider_id,order_id,latitude,longitude) VALUES(?,?,?,?) ON DUPLICATE KEY UPDATE latitude=VALUES(latitude),longitude=VALUES(longitude),recorded_at=CURRENT_TIMESTAMP')
            ->execute([$riderId, $orderId, $lat, $lng]);
    }
    $reply([
        'ok' => true,
        'rider_id' => $riderId,
        'order_id' => $orderId,
        'speed_kmh' => $speedKmh,
        'heading' => $heading,
        'accuracy_m' => $accuracyM,
        'battery_pct' => $batteryPct,
        'recorded_at' => date('Y-m-d H:i:s'),
    ]);
}

if ($action === 'assign_rider') {
    $orderId = (int)($input['order_id'] ?? 0);
    $riderId = (int)($input['rider_id'] ?? 0);
    if ($orderId < 1 || $riderId < 1) {
        $reply(['ok' => false, 'error' => 'Select order and rider.'], 422);
    }

    $ordChk = $pdo->prepare('SELECT id, order_type, status FROM ilayas_orders WHERE id=? LIMIT 1');
    $ordChk->execute([$orderId]);
    $ordRow = $ordChk->fetch();
    if (!$ordRow) {
        $reply(['ok' => false, 'error' => 'Order not found on server (sync orders and retry).'], 404);
    }

    $rChk = $pdo->prepare('SELECT id, display_name FROM ilayas_riders WHERE id=? OR admin_id=? LIMIT 1');
    $rChk->execute([$riderId, $riderId]);
    $rRow = $rChk->fetch();
    if (!$rRow) {
        $reply(['ok' => false, 'error' => 'Selected rider was not found in database. Create rider in Manager Console or Riders Roster.'], 422);
    }
    $resolvedRiderId = (int)$rRow['id'];
    $riderName = (string)($rRow['display_name'] ?? 'Rider');

    $stmt = $pdo->prepare(
        "UPDATE ilayas_orders
         SET rider_id=?,
             rider_status='Assigned',
             order_type=CASE WHEN order_type='' OR order_type IS NULL OR UPPER(order_type) IN ('ONLINE','WEB') THEN 'DELIVERY' ELSE order_type END,
             status=CASE WHEN status='Pending' THEN 'Confirmed' ELSE status END
         WHERE id=?"
    );
    $stmt->execute([$resolvedRiderId, $orderId]);
    $reply([
        'ok' => true,
        'order_id' => $orderId,
        'rider_id' => $resolvedRiderId,
        'rider_name' => $riderName,
        'rider_status' => 'Assigned',
    ]);
}

if ($action === 'add_rider') {
    $name = trim((string)($input['name'] ?? $input['display_name'] ?? ''));
    $phone = preg_replace('/[^0-9+\- ]/', '', (string)($input['phone'] ?? '')) ?? '';
    if ($name === '') {
        $reply(['ok' => false, 'error' => 'Rider name is required.'], 422);
    }
    $pdo->beginTransaction();
    try {
        $baseUser = preg_replace('/[^a-z0-9]/', '', strtolower($name)) ?: 'rider';
        $username = $baseUser . random_int(10, 99);
        $hash = password_hash('rider1234', PASSWORD_BCRYPT);
        $pdo->prepare('INSERT INTO ilayas_admins(username,password_hash,role,active) VALUES(?,?,?,1)')
            ->execute([$username, $hash, 'Rider']);
        $adminId = (int)$pdo->lastInsertId();

        $hasPhoneCol = false;
        try {
            $hasPhoneCol = (bool)$pdo->query("SHOW COLUMNS FROM ilayas_riders LIKE 'phone'")->fetch();
        } catch (Throwable $ignore) {}
        if ($hasPhoneCol) {
            $pdo->prepare('INSERT INTO ilayas_riders(admin_id,display_name,phone,active) VALUES(?,?,?,1)')
                ->execute([$adminId, $name, $phone]);
        } else {
            $pdo->prepare('INSERT INTO ilayas_riders(admin_id,display_name,active) VALUES(?,?,1)')
                ->execute([$adminId, $name]);
        }
        $riderId = (int)$pdo->lastInsertId();
        $pdo->commit();
        $reply([
            'ok' => true,
            'rider' => [
                'id' => $riderId,
                'admin_id' => $adminId,
                'name' => $name,
                'phone' => $phone,
                'active' => 1,
            ],
        ]);
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        $reply(['ok' => false, 'error' => 'Could not add rider: ' . $e->getMessage()], 500);
    }
}

if ($action === 'toggle_rider') {
    $riderId = (int)($input['rider_id'] ?? 0);
    if ($riderId < 1) $reply(['ok' => false, 'error' => 'Invalid rider_id.'], 422);
    $cur = $pdo->prepare('SELECT active, admin_id FROM ilayas_riders WHERE id=? LIMIT 1');
    $cur->execute([$riderId]);
    $row = $cur->fetch();
    if (!$row) $reply(['ok' => false, 'error' => 'Rider not found.'], 404);
    $next = ((int)$row['active'] === 1) ? 0 : 1;
    $pdo->prepare('UPDATE ilayas_riders SET active=? WHERE id=?')->execute([$next, $riderId]);
    if (!empty($row['admin_id'])) {
        try { $pdo->prepare('UPDATE ilayas_admins SET active=? WHERE id=?')->execute([$next, (int)$row['admin_id']]); } catch (Throwable $ignore) {}
    }
    $reply(['ok' => true, 'active' => $next]);
}

if ($action === 'manager_summary' || $action === 'manager_orders') {
    $orders = $aghaFetchRecentOrders($pdo, 180);
    $posBills = array_values(array_filter($orders, static fn($o) => ($o['source'] ?? '') === 'POS'));
    $onlineOrders = array_values(array_filter($orders, static fn($o) => in_array($o['source'] ?? '', ['WEB', 'MOBILE_APP', 'WHATSAPP'], true)));
    $waiterOrders = array_values(array_filter($orders, static fn($o) => ($o['source'] ?? '') === 'WAITER'));
    $sumFn = static function (array $list): array {
        $gross = 0.0; $paid = 0.0; $unpaid = 0.0;
        foreach ($list as $o) {
            $gt = (float)($o['grand_total'] ?? 0);
            $gross += $gt;
            if (($o['payment_status'] ?? '') === 'Paid') $paid += $gt; else $unpaid += $gt;
        }
        return ['count' => count($list), 'gross' => $gross, 'collected' => $paid, 'pending' => $unpaid];
    };
    $reply([
        'ok' => true,
        'orders' => $orders,
        'pos_bills' => $posBills,
        'channel_totals' => [
            'all' => $sumFn($orders),
            'pos' => $sumFn($posBills),
            'online' => $sumFn($onlineOrders),
            'waiter' => $sumFn($waiterOrders),
        ],
    ]);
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

if ($action === 'delete_order') {
    $reply([
        'ok' => false,
        'error' => 'Single-order deletion is disabled to protect shift integrity. Use Night Close to clear all shift orders.',
    ], 403);
}

if ($action === 'night_close' || $action === 'delete_all_orders' || $action === 'clear_orders') {
    // Instant permanent wipe of order history & print queue while keeping Customers, Menu, Riders, Tables & Staff 100% intact
    $mode = (string)($input['mode'] ?? 'delete_all');
    @set_time_limit(120);
    try {
        try { $pdo->exec('SET FOREIGN_KEY_CHECKS=0'); } catch (Throwable $ignore) {}

        // Discover any tables in current schema with foreign keys referencing ilayas_orders or ilayas_order_items
        $fkChildRefs = [];
        try {
            $fkSql = "SELECT TABLE_NAME, COLUMN_NAME, REFERENCED_TABLE_NAME FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = DATABASE() AND REFERENCED_TABLE_NAME IN ('ilayas_orders','ilayas_order_items')";
            foreach ($pdo->query($fkSql) as $fk) {
                $tName = preg_replace('/[^a-zA-Z0-9_]/', '', (string)($fk['TABLE_NAME'] ?? ''));
                $cName = preg_replace('/[^a-zA-Z0-9_]/', '', (string)($fk['COLUMN_NAME'] ?? ''));
                $refName = (string)($fk['REFERENCED_TABLE_NAME'] ?? '');
                if ($tName !== '' && $cName !== '' && $tName !== 'ilayas_orders') {
                    $fkChildRefs[] = ['table' => $tName, 'col' => $cName, 'ref' => $refName];
                }
            }
        } catch (Throwable $ignore) {}

        $deleteError = '';

        if ($mode === 'delete_today') {
            $ids = $pdo->query("SELECT id FROM ilayas_orders WHERE DATE(created_at)=CURRENT_DATE")->fetchAll(PDO::FETCH_COLUMN);
            $deletedCount = count($ids);
            if ($ids) {
                $marks = implode(',', array_fill(0, count($ids), '?'));
                // Clear dynamic FK child rows first
                foreach ($fkChildRefs as $fk) {
                    if ($fk['ref'] === 'ilayas_order_items') {
                        try {
                            $pdo->prepare("DELETE child FROM `{$fk['table']}` child INNER JOIN ilayas_order_items oi ON oi.id = child.`{$fk['col']}` WHERE oi.order_id IN ($marks)")->execute($ids);
                        } catch (Throwable $ignore) {}
                    }
                }
                foreach ($fkChildRefs as $fk) {
                    if ($fk['ref'] === 'ilayas_orders') {
                        try {
                            $pdo->prepare("DELETE FROM `{$fk['table']}` WHERE `{$fk['col']}` IN ($marks)")->execute($ids);
                        } catch (Throwable $ignore) {}
                    }
                }
                $safeBatchSqls = [
                    "DELETE oio FROM ilayas_order_item_options oio INNER JOIN ilayas_order_items oi ON oi.id = oio.order_item_id WHERE oi.order_id IN ($marks)",
                    "DELETE FROM ilayas_order_items WHERE order_id IN ($marks)",
                    "DELETE FROM ilayas_kitchen_orders WHERE order_id IN ($marks)",
                    "DELETE FROM ilayas_printer_queue WHERE order_id IN ($marks)",
                    "DELETE FROM ilayas_payments WHERE order_id IN ($marks)",
                    "DELETE FROM ilayas_receipts WHERE order_id IN ($marks)",
                    "DELETE FROM ilayas_order_audit WHERE order_id IN ($marks)",
                    "DELETE FROM ilayas_rider_locations WHERE order_id IN ($marks)",
                ];
                foreach ($safeBatchSqls as $sql) {
                    try { $pdo->prepare($sql)->execute($ids); } catch (Throwable $ignore) {}
                }
                $pdo->prepare("DELETE FROM ilayas_orders WHERE id IN ($marks)")->execute($ids);
            }
            $remaining = (int)$pdo->query("SELECT COUNT(*) FROM ilayas_orders WHERE DATE(created_at)=CURRENT_DATE")->fetchColumn();
        } else {
            // Full delete: clear all child tables first (dynamic FK + known child tables), then ilayas_orders
            $deletedCount = (int)$pdo->query("SELECT COUNT(*) FROM ilayas_orders")->fetchColumn();
            foreach ($fkChildRefs as $fk) {
                if ($fk['ref'] === 'ilayas_order_items') {
                    try { $pdo->exec("DELETE FROM `{$fk['table']}`"); } catch (Throwable $ignore) {}
                }
            }
            foreach ($fkChildRefs as $fk) {
                if ($fk['ref'] === 'ilayas_orders') {
                    try { $pdo->exec("DELETE FROM `{$fk['table']}`"); } catch (Throwable $ignore) {}
                }
            }
            $childTables = [
                'ilayas_order_item_options',
                'ilayas_order_items',
                'ilayas_kitchen_orders',
                'ilayas_printer_queue',
                'ilayas_payments',
                'ilayas_receipts',
                'ilayas_order_audit',
                'ilayas_rider_locations',
            ];
            foreach ($childTables as $tbl) {
                try {
                    $pdo->exec("DELETE FROM `$tbl`");
                } catch (Throwable $ignore) {
                }
            }
            // Also free any occupied dine-in tables if columns exist
            try { $pdo->exec("UPDATE ilayas_tables SET status='Available', active_guests=0, latest_ticket_at=NULL"); } catch (Throwable $ignore) {}

            try {
                $pdo->exec("DELETE FROM ilayas_orders");
            } catch (Throwable $delErr) {
                $deleteError = $delErr->getMessage();
                // Fallback to TRUNCATE if DELETE threw on some hosting setups
                try {
                    $pdo->exec("TRUNCATE TABLE ilayas_orders");
                    $deleteError = '';
                } catch (Throwable $truncErr) {
                    if ($deleteError === '') $deleteError = $truncErr->getMessage();
                }
            }
            $remaining = (int)$pdo->query("SELECT COUNT(*) FROM ilayas_orders")->fetchColumn();
        }

        try {
            $latestOrdId = (int)$pdo->query("SELECT COALESCE(MAX(id), 0) FROM ilayas_orders")->fetchColumn();
            $pdo->prepare("INSERT INTO ilayas_settings(setting_key, setting_value) VALUES('auto_print_last_order_id', ?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)")
                ->execute([(string)$latestOrdId]);
        } catch (Throwable $ignore) {}

        try { $pdo->exec('SET FOREIGN_KEY_CHECKS=1'); } catch (Throwable $ignore) {}

        if ($remaining > 0) {
            $reply([
                'ok' => false,
                'error' => 'Could not delete orders from MySQL (remaining: ' . $remaining . ')' . ($deleteError !== '' ? ': ' . $deleteError : '. Check DB DELETE permissions or FK constraints on ilayas_orders.'),
                'remaining_orders' => $remaining,
            ], 500);
        }

        $reply(['ok' => true, 'affected' => $deletedCount, 'remaining_orders' => 0, 'mode' => $mode]);
    } catch (Throwable $e) {
        try { $pdo->exec('SET FOREIGN_KEY_CHECKS=1'); } catch (Throwable $ignore) {}
        if ($pdo->inTransaction()) $pdo->rollBack();
        $reply(['ok' => false, 'error' => 'Night close failed: ' . $e->getMessage()], 500);
    }
}

$reply(['ok' => false, 'error' => 'Unknown action.'], 422);
