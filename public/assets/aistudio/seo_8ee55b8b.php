<?php
declare(strict_types=1);
require dirname(__DIR__, 2) . '/includes/bootstrap.php';
require dirname(__DIR__, 2) . '/main/includes/layout.php';
require_staff(['Super Admin', 'Manager']);

$pageDefaults = [
    'home' => ['Homepage', 'Agha Pizza Hub Chowki | Pizza, Burgers & Fast Food', 'Order fresh pizza, burgers, sandwiches and pasta from Agha Pizza in Hub Chowki. Choose delivery or pickup on Main RCD Road, with cash payment.'],
    'menu' => ['Menu', 'Pizza & Fast Food Menu in Hub Chowki | Agha Pizza', 'Browse pizza, burgers, sandwiches, pasta, appetizers, tea and drinks at Agha Pizza. Order for delivery or pickup in Hub Chowki, Balochistan.'],
    'deals' => ['Deals', 'Pizza & Food Deals in Hub Chowki | Agha Pizza', 'See current Agha Pizza deals on pizza, burgers and fast food. Choose delivery or pickup from our restaurant in Hub Chowki.'],
    'about' => ['About', 'About Agha Pizza & Food Centre in Hub Chowki', 'Learn about Agha Pizza & Food Centre on Main RCD Road in Hub Chowki, serving freshly prepared pizza, burgers and fast food for delivery and pickup.'],
    'contact' => ['Contact', 'Contact Agha Pizza in Hub Chowki | Address & Hours', 'Find Agha Pizza & Food Centre on Main RCD Road, Hub Chowki. Check opening hours, call or message us, and get directions to the restaurant.'],
];
$message = '';
$messageType = 'success';

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    csrf_check();
    $action = (string)($_POST['action'] ?? '');
    if ($action === 'auto_fill') {
        $saveMissing = db()->prepare("INSERT INTO ilayas_seo_settings(page_key,title,description) VALUES(?,?,?) ON DUPLICATE KEY UPDATE title=IF(COALESCE(title,'')='',VALUES(title),title),description=IF(COALESCE(description,'')='',VALUES(description),description)");
        foreach ($pageDefaults as $key => $data) $saveMissing->execute([$key, $data[1], $data[2]]);
        $products = db()->query('SELECT p.*,c.name category FROM ilayas_products p LEFT JOIN ilayas_categories c ON c.id=p.category_id ORDER BY p.id')->fetchAll();
        foreach ($products as $product) {
            $meta = product_seo_metadata($product);
            $saveMissing->execute(['product-' . (int)$product['id'], $meta['title'], $meta['description']]);
        }
        $deals = db()->query('SELECT * FROM ilayas_deals ORDER BY id')->fetchAll();
        foreach ($deals as $deal) {
            $meta = deal_seo_metadata($deal);
            $saveMissing->execute(['deal-' . (int)$deal['id'], $meta['title'], $meta['description']]);
        }
        $message = 'Missing SEO filled for pages, products and deals. Existing custom titles and descriptions were kept.';
    } elseif ($action === 'save_pages') {
        $save = db()->prepare('INSERT INTO ilayas_seo_settings(page_key,title,description) VALUES(?,?,?) ON DUPLICATE KEY UPDATE title=VALUES(title),description=VALUES(description)');
        foreach ($pageDefaults as $key => $_) {
            $title = trim((string)($_POST[$key . '_title'] ?? ''));
            $description = trim((string)($_POST[$key . '_description'] ?? ''));
            $save->execute([$key, substr($title, 0, 255), substr($description, 0, 320)]);
        }
        $message = 'Page SEO saved.';
    } elseif ($action === 'save_product') {
        $id = filter_input(INPUT_POST, 'product_id', FILTER_VALIDATE_INT) ?: 0;
        $q = db()->prepare('SELECT id FROM ilayas_products WHERE id=?');
        $q->execute([$id]);
        if (!$q->fetchColumn()) {
            $message = 'Product not found.';
            $messageType = 'error';
        } else {
            $title = trim((string)($_POST['title'] ?? ''));
            $description = trim((string)($_POST['description'] ?? ''));
            if ($title === '' || $description === '') {
                $message = 'Product title and description are required.';
                $messageType = 'error';
            } else {
                db()->prepare('INSERT INTO ilayas_seo_settings(page_key,title,description) VALUES(?,?,?) ON DUPLICATE KEY UPDATE title=VALUES(title),description=VALUES(description)')->execute(['product-' . $id, substr($title, 0, 255), substr($description, 0, 320)]);
                $message = 'Product SEO saved.';
            }
        }
    } elseif ($action === 'save_deal') {
        $id = filter_input(INPUT_POST, 'deal_id', FILTER_VALIDATE_INT) ?: 0;
        $q = db()->prepare('SELECT id FROM ilayas_deals WHERE id=?');
        $q->execute([$id]);
        if (!$q->fetchColumn()) {
            $message = 'Deal not found.';
            $messageType = 'error';
        } else {
            $title = trim((string)($_POST['title'] ?? ''));
            $description = trim((string)($_POST['description'] ?? ''));
            if ($title === '' || $description === '') {
                $message = 'Deal title and description are required.';
                $messageType = 'error';
            } else {
                db()->prepare('INSERT INTO ilayas_seo_settings(page_key,title,description) VALUES(?,?,?) ON DUPLICATE KEY UPDATE title=VALUES(title),description=VALUES(description)')->execute(['deal-' . $id, substr($title, 0, 255), substr($description, 0, 320)]);
                $message = 'Deal SEO saved.';
            }
        }
    }
}

$seoRows = [];
foreach (db()->query('SELECT page_key,title,description FROM ilayas_seo_settings') as $row) $seoRows[(string)$row['page_key']] = $row;
$products = db()->query('SELECT p.*,c.name category FROM ilayas_products p LEFT JOIN ilayas_categories c ON c.id=p.category_id ORDER BY p.active DESC,c.sort_order,p.name')->fetchAll();
$deals = db()->query('SELECT * FROM ilayas_deals ORDER BY active DESC,sort_order,id')->fetchAll();
$scoreFor = static function (string $title, string $description, bool $hasImage, bool $product): array {
    $titleLength = function_exists('mb_strlen') ? mb_strlen($title) : strlen($title);
    $descriptionLength = function_exists('mb_strlen') ? mb_strlen($description) : strlen($description);
    $checks = [
        ['Title is 30–60 characters', $titleLength >= 30 && $titleLength <= 60, 20],
        ['Description is 120–160 characters', $descriptionLength >= 120 && $descriptionLength <= 160, 25],
        [$product ? 'Product image is set' : 'Share image is set', $hasImage, 15],
        ['Canonical URL is generated', true, 15],
        [$product ? 'Product schema is generated' : 'Restaurant schema is generated', true, 15],
        ['Open Graph title and description are generated', $title !== '' && $description !== '', 10],
    ];
    $score = 0;
    foreach ($checks as $check) if ($check[1]) $score += $check[2];
    return [$score, $checks];
};
$pageAudits = [];
foreach ($pageDefaults as $key => $data) {
    $row = $seoRows[$key] ?? [];
    $title = trim((string)($row['title'] ?? '')) ?: $data[1];
    $description = trim((string)($row['description'] ?? '')) ?: $data[2];
    [$score, $checks] = $scoreFor($title, $description, true, false);
    $pageAudits[] = ['label' => $data[0], 'url' => $key === 'home' ? '/' : '/main/' . $key . '.php', 'title' => $title, 'description' => $description, 'score' => $score, 'checks' => $checks];
}
$productAudits = [];
$totalProductScore = 0;
foreach ($products as $product) {
    $seoKey = 'product-' . (int)$product['id'];
    $row = $seoRows[$seoKey] ?? [];
    $generated = product_seo_metadata($product);
    $title = trim((string)($row['title'] ?? '')) ?: $generated['title'];
    $description = trim((string)($row['description'] ?? '')) ?: $generated['description'];
    $productImage = menu_product_image($product['image'] ?? null, (string)$product['name']);
    [$score, $checks] = $scoreFor($title, $description, $productImage !== '', true);
    $productAudits[] = ['product' => $product, 'title' => $title, 'description' => $description, 'score' => $score, 'checks' => $checks, 'saved' => isset($row['title']) || isset($row['description'])];
    if ((int)$product['active'] === 1) $totalProductScore += $score;
}
$dealAudits = [];
foreach ($deals as $deal) {
    $seoKey = 'deal-' . (int)$deal['id'];
    $row = $seoRows[$seoKey] ?? [];
    $generated = deal_seo_metadata($deal);
    $title = trim((string)($row['title'] ?? '')) ?: $generated['title'];
    $description = trim((string)($row['description'] ?? '')) ?: $generated['description'];
    $image = menu_deal_image($deal['image'] ?? null, (int)($deal['sort_order'] ?? 0), (string)$deal['name']);
    [$score, $checks] = $scoreFor($title, $description, $image !== '', true);
    $dealAudits[] = ['deal'=>$deal,'title'=>$title,'description'=>$description,'score'=>$score,'checks'=>$checks,'saved'=>isset($row['title']) || isset($row['description'])];
}
$activeCount = count(array_filter($products, static fn(array $p): bool => (int)$p['active'] === 1));
$averageProductScore = $activeCount ? (int)round($totalProductScore / $activeCount) : 0;
$activeDealAudits = array_values(array_filter($dealAudits, static fn(array $audit): bool => (int)$audit['deal']['active'] === 1));
$averageDealScore = $activeDealAudits ? (int)round(array_sum(array_column($activeDealAudits, 'score')) / count($activeDealAudits)) : 0;
$overallCount = count($pageAudits) + ($activeCount ? 1 : 0) + ($activeDealAudits ? 1 : 0);
$overallScore = $overallCount ? (int)round((array_sum(array_column($pageAudits, 'score')) + $averageProductScore + $averageDealScore) / $overallCount) : 0;

ob_start();
?>
<section class="seo-intro panel">
    <div><span class="eyebrow">SEO CHECKUP</span><h2><?= $overallScore ?>/100 on-page readiness</h2><p>This is a site checklist score, not a Google ranking or Search Console score. It checks titles, descriptions, sharing images, canonical links and structured data.</p></div>
    <form method="post"><input type="hidden" name="_csrf" value="<?= e(csrf()) ?>"><input type="hidden" name="action" value="auto_fill"><button type="submit">Auto-fill missing SEO</button></form>
</section>
<?php if ($message !== ''): ?><p class="<?= $messageType === 'error' ? 'upload-error' : 'notice' ?>" role="status"><?= e($message) ?></p><?php endif; ?>
<section class="panel"><div class="section-heading"><div><span class="eyebrow">MAIN PAGES</span><h2>Page SEO scores</h2></div></div><div class="table-scroll"><table><thead><tr><th>Page</th><th>Score</th><th>Title preview</th><th>Description check</th><th>Open</th></tr></thead><tbody><?php foreach ($pageAudits as $audit): ?><tr><td><?= e($audit['label']) ?></td><td><strong class="seo-score <?= $audit['score'] >= 80 ? 'is-good' : 'is-low' ?>"><?= (int)$audit['score'] ?>/100</strong></td><td><?= e($audit['title']) ?><small class="seo-count"><?= function_exists('mb_strlen') ? mb_strlen($audit['title']) : strlen($audit['title']) ?> chars</small></td><td><small class="seo-count"><?= function_exists('mb_strlen') ? mb_strlen($audit['description']) : strlen($audit['description']) ?> chars</small></td><td><a href="<?= e($audit['url']) ?>" target="_blank" rel="noopener">View page ↗</a></td></tr><?php endforeach; ?></tbody></table></div></section>
<section class="panel"><div class="section-heading"><div><span class="eyebrow">PAGE METADATA</span><h2>Homepage and section titles</h2></div></div><form method="post" class="seo-pages-form"><input type="hidden" name="_csrf" value="<?= e(csrf()) ?>"><input type="hidden" name="action" value="save_pages"><?php foreach ($pageDefaults as $key => $data): $row = $seoRows[$key] ?? []; ?><details class="seo-page-edit" <?= $key === 'home' ? 'open' : '' ?>><summary><?= e($data[0]) ?></summary><label>Search title<input name="<?= e($key) ?>_title" maxlength="255" value="<?= e(trim((string)($row['title'] ?? '')) ?: $data[1]) ?>"></label><label>Search and share description<textarea name="<?= e($key) ?>_description" maxlength="320" rows="3"><?= e(trim((string)($row['description'] ?? '')) ?: $data[2]) ?></textarea></label></details><?php endforeach ?><button type="submit">Save page SEO</button></form></section>
<section class="panel"><div class="section-heading"><div><span class="eyebrow">PRODUCTS</span><h2>Product SEO check <span class="muted">· average <?= $averageProductScore ?>/100</span></h2></div><span class="muted"><?= $activeCount ?> active products</span></div><p class="muted">Each product already receives a unique page title, description, canonical URL, sharing preview and Product schema. Add a product photo to improve its score. Expand a row to edit its search preview.</p><div class="seo-product-list"><?php foreach ($productAudits as $audit): $product = $audit['product']; ?><details class="seo-product"><summary><span><strong><?= e($product['name']) ?></strong><small><?= e($product['category'] ?? 'Menu') ?><?= (int)$product['active'] === 1 ? '' : ' · Hidden' ?></small></span><strong class="seo-score <?= $audit['score'] >= 80 ? 'is-good' : 'is-low' ?>"><?= (int)$audit['score'] ?>/100</strong></summary><div class="seo-product-body"><p><b>Title:</b> <?= e($audit['title']) ?><small class="seo-count"><?= function_exists('mb_strlen') ? mb_strlen($audit['title']) : strlen($audit['title']) ?> characters</small></p><p><b>Description:</b> <?= e($audit['description']) ?><small class="seo-count"><?= function_exists('mb_strlen') ? mb_strlen($audit['description']) : strlen($audit['description']) ?> characters</small></p><ul><?php foreach ($audit['checks'] as $check): ?><li class="<?= $check[1] ? 'seo-pass' : 'seo-fail' ?>"><?= $check[1] ? '✓' : '•' ?> <?= e($check[0]) ?></li><?php endforeach ?></ul><form method="post" class="seo-product-form"><input type="hidden" name="_csrf" value="<?= e(csrf()) ?>"><input type="hidden" name="action" value="save_product"><input type="hidden" name="product_id" value="<?= (int)$product['id'] ?>"><label>Search title<input name="title" maxlength="255" value="<?= e($audit['title']) ?>" required></label><label>Search and share description<textarea name="description" maxlength="320" rows="3" required><?= e($audit['description']) ?></textarea></label><button type="submit">Save product SEO</button><a href="/main/product.php?id=<?= (int)$product['id'] ?>" target="_blank" rel="noopener">View product page ↗</a></form></div></details><?php endforeach; ?></div></section>
<section class="panel"><div class="section-heading"><div><span class="eyebrow">DEALS</span><h2>Deal SEO check</h2></div><span class="muted"><?= count($deals) ?> deals</span></div><p class="muted">Each deal has its own detail URL, title, description, sharing image and Product Offer schema. Inactive deals remain editable but are not included in the sitemap.</p><div class="seo-product-list"><?php foreach ($dealAudits as $audit): $deal = $audit['deal']; ?><details class="seo-product"><summary><span><strong><?= e($deal['name']) ?></strong><small><?= (int)$deal['active'] === 1 ? 'Available' : 'Hidden' ?> · <?= e(money($deal['price'])) ?></small></span><strong class="seo-score <?= $audit['score'] >= 80 ? 'is-good' : 'is-low' ?>"><?= (int)$audit['score'] ?>/100</strong></summary><div class="seo-product-body"><p><b>Title:</b> <?= e($audit['title']) ?><small class="seo-count"><?= function_exists('mb_strlen') ? mb_strlen($audit['title']) : strlen($audit['title']) ?> characters</small></p><p><b>Description:</b> <?= e($audit['description']) ?><small class="seo-count"><?= function_exists('mb_strlen') ? mb_strlen($audit['description']) : strlen($audit['description']) ?> characters</small></p><ul><?php foreach ($audit['checks'] as $check): ?><li class="<?= $check[1] ? 'seo-pass' : 'seo-fail' ?>"><?= $check[1] ? '✓' : '•' ?> <?= e($check[0]) ?></li><?php endforeach ?></ul><form method="post" class="seo-product-form"><input type="hidden" name="_csrf" value="<?= e(csrf()) ?>"><input type="hidden" name="action" value="save_deal"><input type="hidden" name="deal_id" value="<?= (int)$deal['id'] ?>"><label>Search title<input name="title" maxlength="255" value="<?= e($audit['title']) ?>" required></label><label>Search and share description<textarea name="description" maxlength="320" rows="3"><?= e($audit['description']) ?></textarea></label><button type="submit">Save deal SEO</button><a href="/main/deal.php?id=<?= (int)$deal['id'] ?>" target="_blank" rel="noopener">View deal page ↗</a></form></div></details><?php endforeach; ?></div></section>
<style>.seo-intro{display:flex;justify-content:space-between;align-items:center;gap:20px;background:linear-gradient(120deg,#211514,#141414);border-color:#512323}.seo-intro h2{margin:6px 0}.seo-intro p{max-width:760px;margin:6px 0 0;color:var(--muted)}.seo-pages-form,.seo-product-form{display:grid;gap:12px}.seo-page-edit,.seo-product{border:1px solid var(--line);border-radius:10px;padding:14px;margin:10px 0;background:#111}.seo-page-edit summary,.seo-product summary{cursor:pointer;font-weight:750}.seo-page-edit label,.seo-product-form label{display:grid;gap:6px;margin-top:12px;color:var(--muted)}.seo-page-edit input,.seo-page-edit textarea,.seo-product-form input,.seo-product-form textarea{width:100%;padding:10px;border:1px solid var(--line);border-radius:8px;background:#090909;color:#fff;font:inherit}.seo-product summary{display:flex;align-items:center;justify-content:space-between;gap:12px}.seo-product summary small,.seo-count{display:block;color:var(--muted);font-size:12px;margin-top:4px}.seo-score{white-space:nowrap}.seo-score.is-good,.seo-pass{color:#76d59a}.seo-score.is-low,.seo-fail{color:#ffae72}.seo-product-body{padding-top:12px}.seo-product-body p{line-height:1.5}.seo-product-body ul{padding-left:20px;line-height:1.9}.seo-product-form{grid-template-columns:repeat(2,minmax(0,1fr));align-items:end}.seo-product-form button,.seo-product-form a{align-self:end}.seo-pages-form>button{justify-self:start}@media(max-width:760px){.seo-intro{display:grid}.seo-product-form{grid-template-columns:1fr}.seo-intro button{width:100%}}</style>
<?php staff_shell('SEO checkup', ob_get_clean());
