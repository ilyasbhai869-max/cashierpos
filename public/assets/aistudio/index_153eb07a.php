<?php
declare(strict_types=1);
require dirname(__DIR__, 2) . '/includes/bootstrap.php';
$staff = require_staff(['Super Admin', 'Manager', 'Cashier']);
$pdo = db();
$today = date('Y-m-d');
$from = (string)($_REQUEST['from'] ?? $today);
$to = (string)($_REQUEST['to'] ?? $today);
if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $from)) $from = $today;
if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $to)) $to = $today;
if ($from > $to) [$from, $to] = [$to, $from];
$archivedView = (string)($_GET['archived'] ?? '') === '1';
$canManageReports = in_array((string)($staff['role'] ?? ''), ['Super Admin', 'Manager', 'Cashier'], true);
$archiveReady = false;
$message = trim((string)($_GET['notice'] ?? ''));
try { $archiveReady = (bool)$pdo->query("SHOW COLUMNS FROM ilayas_payments LIKE 'report_hidden_at'")->fetch(); } catch (Throwable $ignored) {}

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    csrf_check();
    if (!$canManageReports) { http_response_code(403); exit('You cannot change report visibility.'); }
    if (!$archiveReady) {
        $message = 'Run docs/migrations/003_report_archive.sql once to enable report archive and restore.';
    } else {
        $action = (string)($_POST['action'] ?? '');
        $rangeStart = $from . ' 00:00:00';
        $rangeEnd = $to . ' 00:00:00';
        if ($action === 'archive_range') {
            $query = $pdo->prepare('UPDATE ilayas_payments SET report_hidden_at=NOW() WHERE report_hidden_at IS NULL AND created_at>=? AND created_at<DATE_ADD(?,INTERVAL 1 DAY)');
            $query->execute([$rangeStart, $rangeEnd]);
            $message = $query->rowCount() . ' payment record(s) hidden from reports. Original orders and payments remain saved.';
        } elseif ($action === 'archive_payment') {
            $query = $pdo->prepare('UPDATE ilayas_payments SET report_hidden_at=NOW() WHERE id=? AND report_hidden_at IS NULL AND created_at>=? AND created_at<DATE_ADD(?,INTERVAL 1 DAY)');
            $query->execute([(int)($_POST['payment_id'] ?? 0), $rangeStart, $rangeEnd]);
            $message = 'Payment hidden from the daily report. You can restore it from Archived records.';
        } elseif ($action === 'restore_payment') {
            $query = $pdo->prepare('UPDATE ilayas_payments SET report_hidden_at=NULL WHERE id=? AND created_at>=? AND created_at<DATE_ADD(?,INTERVAL 1 DAY)');
            $query->execute([(int)($_POST['payment_id'] ?? 0), $rangeStart, $rangeEnd]);
            $message = 'Payment restored to daily reports.';
        }
    }
}

$dateArgs = [$from . ' 00:00:00', $to . ' 00:00:00'];
$visibleFilter = $archiveReady ? ($archivedView ? ' AND p.report_hidden_at IS NOT NULL' : ' AND p.report_hidden_at IS NULL') : '';
$base = 'FROM ilayas_payments p JOIN ilayas_orders o ON o.id=p.order_id WHERE p.created_at>=? AND p.created_at<DATE_ADD(?,INTERVAL 1 DAY)' . $visibleFilter;
if (($_GET['export'] ?? '') === 'csv') {
    $query = $pdo->prepare("SELECT o.order_number,o.order_type,p.method,p.amount,p.created_at,o.payment_status $base ORDER BY p.created_at");
    $query->execute($dateArgs);
    header('Content-Type: text/csv; charset=utf-8');
    header('Content-Disposition: attachment; filename=agha-sales-' . $from . '-' . $to . '.csv');
    $stream = fopen('php://output', 'w');
    fputcsv($stream, ['Order', 'Service', 'Payment method', 'Paid amount', 'Paid at (PKT)', 'Order status']);
    while ($row = $query->fetch()) fputcsv($stream, $row);
    fclose($stream);
    exit;
}
$query = $pdo->prepare("SELECT COUNT(DISTINCT p.order_id) orders,COALESCE(SUM(p.amount),0) sales $base");
$query->execute($dateArgs); $summary = $query->fetch();
$query = $pdo->prepare("SELECT o.order_type,COUNT(DISTINCT p.order_id) orders,SUM(p.amount) sales $base GROUP BY o.order_type ORDER BY sales DESC");
$query->execute($dateArgs); $services = $query->fetchAll();
$query = $pdo->prepare("SELECT p.method,COUNT(*) payments,SUM(p.amount) sales $base GROUP BY p.method ORDER BY sales DESC");
$query->execute($dateArgs); $methods = $query->fetchAll();
$query = $pdo->prepare("SELECT i.item_name,SUM(i.quantity) qty,SUM(i.line_total) sales FROM ilayas_order_items i JOIN ilayas_orders o ON o.id=i.order_id JOIN ilayas_payments p ON p.order_id=o.id WHERE p.created_at>=? AND p.created_at<DATE_ADD(?,INTERVAL 1 DAY)" . ($archiveReady ? ($archivedView ? ' AND p.report_hidden_at IS NOT NULL' : ' AND p.report_hidden_at IS NULL') : '') . ' GROUP BY i.item_name ORDER BY qty DESC LIMIT 10');
$query->execute($dateArgs); $products = $query->fetchAll();
$payments = [];
if ($archiveReady) {
    $query = $pdo->prepare("SELECT p.id,o.order_number,o.order_type,p.method,p.amount,p.created_at,p.report_hidden_at FROM ilayas_payments p JOIN ilayas_orders o ON o.id=p.order_id WHERE p.created_at>=? AND p.created_at<DATE_ADD(?,INTERVAL 1 DAY)" . ($archivedView ? ' AND p.report_hidden_at IS NOT NULL' : ' AND p.report_hidden_at IS NULL') . ' ORDER BY p.created_at DESC LIMIT 100');
    $query->execute($dateArgs); $payments = $query->fetchAll();
}

ob_start();
?>
<section class="panel daily-report">
    <div class="section-heading"><div><span class="eyebrow">HUB CHOWKI · PAKISTAN TIME</span><h2>Daily sales report</h2><p class="muted">Collected payments within the selected dates.</p></div><a class="button secondary" href="?from=<?=e($from)?>&amp;to=<?=e($to)?>&amp;export=csv<?= $archivedView ? '&amp;archived=1' : '' ?>">Export CSV</a></div>
    <?php if ($message !== ''): ?><p class="notice" role="status"><?=e($message)?></p><?php endif ?>
    <?php if (!$archiveReady): ?><p class="notice">To enable daily report clearing with restore, run <code>docs/migrations/003_report_archive.sql</code> once.</p><?php endif ?>
    <form method="get" class="report-filter"><label>From<input type="date" name="from" value="<?=e($from)?>"></label><label>To<input type="date" name="to" value="<?=e($to)?>"></label><?php if($archivedView): ?><input type="hidden" name="archived" value="1"><?php endif ?><button class="button">View sales</button></form>
    <div class="stats report-stats"><article class="stat"><span><?= $archivedView ? 'Archived amount' : 'Collected' ?></span><strong><?=money($summary['sales'])?></strong></article><article class="stat"><span><?= $archivedView ? 'Archived orders' : 'Orders paid' ?></span><strong><?=(int)$summary['orders']?></strong></article><article class="stat"><span>Average ticket</span><strong><?=money((int)$summary['orders']?(float)$summary['sales']/(int)$summary['orders']:0)?></strong></article></div>
    <?php if ($canManageReports && $archiveReady && !$archivedView): ?><form method="post" class="report-clear-form" onsubmit="return confirm('Remove collected payments for these dates from the active report? Orders and payments remain saved and can be restored from Archived records.');"><input type="hidden" name="_csrf" value="<?=e(csrf())?>"><input type="hidden" name="from" value="<?=e($from)?>"><input type="hidden" name="to" value="<?=e($to)?>"><input type="hidden" name="action" value="archive_range"><button class="button danger"><?=$from===$today && $to===$today?'Night close · clear today’s report':'Clear selected dates from report'?></button><small>Archived earnings can be restored from Archived records.</small></form><?php endif ?>
</section>
<div class="report-columns"><section class="panel"><h2>By service</h2><?php foreach($services as $row):?><div class="report-line"><span><?=e(match($row['order_type']){'DINE_IN'=>'Dine-in','PICKUP'=>'Takeaway',default=>'Delivery'})?> · <?=(int)$row['orders']?> orders</span><b><?=money($row['sales'])?></b></div><?php endforeach ?><?php if(!$services):?><p class="muted">No paid orders for these dates.</p><?php endif ?></section><section class="panel"><h2>Payment methods</h2><?php foreach($methods as $row):?><div class="report-line"><span><?=e($row['method']?:'Other')?> · <?=(int)$row['payments']?> payments</span><b><?=money($row['sales'])?></b></div><?php endforeach ?><?php if(!$methods):?><p class="muted">No payment records for these dates.</p><?php endif ?></section><section class="panel"><h2>Top items sold</h2><?php foreach($products as $row):?><div class="report-line"><span><?=e($row['item_name'])?> × <?=(int)$row['qty']?></span><b><?=money($row['sales'])?></b></div><?php endforeach ?><?php if(!$products):?><p class="muted">No items for these dates.</p><?php endif ?></section></div>
<?php if($archiveReady): ?><section class="panel report-payments"><div class="section-heading"><div><span class="eyebrow">PAYMENT ENTRIES</span><h2><?= $archivedView ? 'Archived records' : 'Earnings in this report' ?></h2></div><a class="button secondary" href="?from=<?=e($from)?>&amp;to=<?=e($to)?><?= $archivedView ? '' : '&amp;archived=1' ?>"><?= $archivedView ? 'Back to active earnings' : 'View archived / restore' ?></a></div><?php if(!$payments): ?><p class="muted">No payment entries in this view for the selected dates.</p><?php else: ?><div class="table-scroll"><table><thead><tr><th>Order</th><th>Payment</th><th>Amount</th><th>Time</th><th>Action</th></tr></thead><tbody><?php foreach($payments as $payment): ?><tr><td><?=e($payment['order_number'])?> · <?=e($payment['order_type'])?></td><td><?=e($payment['method']?:'Other')?></td><td><?=money($payment['amount'])?></td><td><?=e($payment['created_at'])?></td><td><?php if($canManageReports): ?><form method="post" onsubmit="return confirm('<?= $archivedView ? 'Restore' : 'Hide' ?> this earning <?= $archivedView ? 'to' : 'from' ?> daily reports?');"><input type="hidden" name="_csrf" value="<?=e(csrf())?>"><input type="hidden" name="from" value="<?=e($from)?>"><input type="hidden" name="to" value="<?=e($to)?>"><input type="hidden" name="payment_id" value="<?=(int)$payment['id']?>"><input type="hidden" name="action" value="<?=$archivedView?'restore_payment':'archive_payment'?>"><button class="button <?=$archivedView?'':'danger'?>"><?=$archivedView?'Restore':'Delete from report'?></button></form><?php else: ?><span class="muted">You do not have permission.</span><?php endif ?></td></tr><?php endforeach ?></tbody></table></div><?php endif ?></section><?php endif ?>
<?php staff_shell('Daily sales report',ob_get_clean());
