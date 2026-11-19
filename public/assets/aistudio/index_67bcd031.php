<?php
declare(strict_types=1);
require dirname(__DIR__, 2) . '/includes/bootstrap.php';
require_staff(['Super Admin', 'Manager']);

$rows = db()->query("SELECT c.*,COUNT(DISTINCT o.id) AS orders,MAX(o.created_at) AS last_order,
    (SELECT recent.delivery_address FROM ilayas_orders recent
     WHERE recent.customer_id=c.id AND recent.order_type='DELIVERY'
       AND recent.delivery_address IS NOT NULL AND recent.delivery_address<>''
     ORDER BY recent.created_at DESC LIMIT 1) AS last_delivery_address
    FROM ilayas_customers c LEFT JOIN ilayas_orders o ON o.customer_id=c.id
    GROUP BY c.id ORDER BY c.created_at DESC LIMIT 200")->fetchAll();

ob_start();
?>
<section class="panel customer-directory">
    <div class="section-heading">
        <div><span class="eyebrow">CUSTOMER DIRECTORY</span><h2>Saved delivery customers</h2><p class="muted">Customer name and phone are saved with each online order; the latest delivery address is shown here.</p></div>
        <span class="date-chip"><?= count($rows) ?> recent customers</span>
    </div>
    <div class="table-scroll"><table>
        <thead><tr><th>Customer</th><th>Phone</th><th>Latest delivery address</th><th>Orders</th><th>Last order</th><th>Joined</th></tr></thead>
        <tbody><?php foreach ($rows as $row): ?>
            <tr><td><strong><?= e($row['name']) ?></strong></td><td><a href="tel:<?= e($row['phone']) ?>"><?= e($row['phone']) ?></a></td><td><?= e($row['last_delivery_address'] ?: '—') ?></td><td><?= (int)$row['orders'] ?></td><td><?= e($row['last_order'] ?: '—') ?></td><td><?= e($row['created_at']) ?></td></tr>
        <?php endforeach ?></tbody>
    </table></div>
    <?php if (!$rows): ?><p class="muted">Online and staff-entered customers will appear here.</p><?php endif ?>
</section>
<?php staff_shell('Customers', ob_get_clean());
