<?php
require dirname(__DIR__) . '/includes/bootstrap.php';
require __DIR__ . '/includes/layout.php';

$all = products();
$initialSearch = substr(trim((string)($_GET['q'] ?? '')), 0, 120);
$cats = db()->query('SELECT * FROM ilayas_categories WHERE active=1 ORDER BY sort_order')->fetchAll();
$menuSchema = [
    '@context' => 'https://schema.org',
    '@type' => 'Menu',
    'name' => 'Agha Pizza & Food Centre Menu',
    'hasMenuSection' => array_map(static function (array $category) use ($all): array {
        $items = array_values(array_filter($all, static fn(array $product): bool => (int)$product['category_id'] === (int)$category['id']));
        return [
            '@type' => 'MenuSection',
            'name' => $category['name'],
            'hasMenuItem' => array_map(static fn(array $product): array => [
                '@type' => 'MenuItem', 'name' => $product['name'], 'description' => product_description($product),
            ], $items),
        ];
    }, $cats),
];
customer_header('Menu | Pizza, Burgers & Fast Food in Hub Chowki | Agha Pizza', 'Full Agha Pizza menu in Hub Chowki: pizza, burgers, sandwiches, pasta, appetizers, Koyla tea and drinks. Order online for delivery or pickup in Hub, Balochistan.', ['breadcrumbs' => [['Home', '/'], ['Menu', '/main/menu.php']], 'schema' => [$menuSchema]]);
?>
<main id="main" class="wrap menu-page">
    <section class="menu-intro">
        <div class="eyebrow">Made to order · Hub Chowki</div>
        <h1>Our menu in Hub Chowki</h1>
        <p>Pizza, burgers, pasta and more. Choose your size, add to your order and we'll prepare it fresh.</p>
        <div class="menu-search-row"><label class="menu-search-wrap" for="menu-search"><span aria-hidden="true">⌕</span><input class="menu-search" id="menu-search" data-search type="search" autocomplete="off" value="<?= e($initialSearch) ?>" placeholder="Search pizza, burgers, pasta…" aria-label="Search menu items"><kbd>⌕</kbd></label><button type="button" class="menu-search-clear" data-search-clear <?= $initialSearch===''?'hidden':'' ?>>Clear</button></div>
        <p id="menu-search-status" class="menu-search-status" aria-live="polite"></p>
    </section>
    <nav class="category-nav" aria-label="Menu categories">
        <?php foreach ($cats as $category): $categoryIcon = in_array($category['slug'], ['pizza','sandwich-burger','appetizers','pasta','tea','beverages'], true) ? $category['slug'] : 'food'; ?><a href="#<?= e($category['slug']) ?>"><img src="/main/assets/images/categories/<?= e($categoryIcon) ?>.svg" width="24" height="24" alt="" loading="lazy" decoding="async"><span><?= e($category['name']) ?></span></a><?php endforeach; ?>
    </nav>
    <div class="menu-sections">
        <?php foreach ($cats as $category): ?>
            <?php $categoryProducts = array_values(array_filter($all, static fn(array $product): bool => (int)$product['category_id'] === (int)$category['id'])); ?>
            <?php if (!$categoryProducts) continue; ?>
            <section class="section menu-section" id="<?= e($category['slug']) ?>">
                <?php $categoryIcon = in_array($category['slug'], ['pizza','sandwich-burger','appetizers','pasta','tea','beverages'], true) ? $category['slug'] : 'food'; ?>
                <div class="section-head"><div class="category-title"><img src="/main/assets/images/categories/<?= e($categoryIcon) ?>.svg" width="48" height="48" alt="" loading="lazy" decoding="async"><span><span class="eyebrow">Agha menu</span><h2><?= e($category['name']) ?></h2></span></div><span class="menu-count"><?= count($categoryProducts) ?> items</span></div>
                <div class="grid menu-grid">
                    <?php foreach ($categoryProducts as $product): ?>
                        <div class="menu-result" data-filter="<?= e($product['name'] . ' ' . $category['name'] . ' ' . product_description($product)) ?>"><?php product_card($product); ?></div>
                    <?php endforeach; ?>
                </div>
            </section>
        <?php endforeach; ?>
    </div>
    <div class="menu-empty card" id="menu-empty" hidden><strong>No menu items found</strong><p>Try a different name or browse a category above.</p></div>
</main>
<?php customer_footer(); ?>
