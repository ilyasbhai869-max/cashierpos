<?php
require dirname(__DIR__, 2) . '/includes/bootstrap.php';
$cashier = require_staff(['Super Admin', 'Manager', 'Cashier']);
$riderMessage = (string)($_SESSION['cashier_rider_flash'] ?? '');
unset($_SESSION['cashier_rider_flash']);
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST' && ($_POST['action'] ?? '') === 'assign_rider') {
    csrf_check();
    $orderId = filter_input(INPUT_POST, 'order_id', FILTER_VALIDATE_INT) ?: 0;
    $riderId = filter_input(INPUT_POST, 'rider_id', FILTER_VALIDATE_INT) ?: 0;
    $riderQuery = db()->prepare('SELECT r.display_name FROM ilayas_riders r JOIN ilayas_admins a ON a.id=r.admin_id WHERE r.id=? AND r.active=1 AND a.active=1 AND a.role=\'Rider\'');
    $riderQuery->execute([$riderId]);
    $riderName = $riderQuery->fetchColumn();
    if ($orderId < 1 || !$riderName) {
        $riderMessage = 'Choose an active rider and try again.';
    } else {
        $assign = db()->prepare("UPDATE ilayas_orders SET rider_id=?,rider_status='Assigned',status=CASE WHEN status='Pending' THEN 'Confirmed' ELSE status END WHERE id=? AND order_type='DELIVERY' AND status NOT IN ('Delivered','Cancelled','Out for Delivery')");
        $assign->execute([$riderId, $orderId]);
        $assignmentChanged = $assign->rowCount() > 0;
        $assigned = $assignmentChanged;
        if (!$assigned) {
            $current = db()->prepare("SELECT rider_id FROM ilayas_orders WHERE id=? AND order_type='DELIVERY' AND status NOT IN ('Delivered','Cancelled','Out for Delivery')");
            $current->execute([$orderId]);
            $assigned = (int)$current->fetchColumn() === $riderId;
        }
        if ($assigned) {
            if ($assignmentChanged) db()->prepare('DELETE FROM ilayas_rider_locations WHERE order_id=?')->execute([$orderId]);
            if ($assignmentChanged) {
                db()->prepare("INSERT INTO ilayas_order_audit(order_id,actor_id,event_key,details) VALUES(?,?,'rider_assigned',?)")
                    ->execute([$orderId, (int)$cashier['id'], json_encode(['rider_id' => $riderId, 'rider_name' => $riderName], JSON_THROW_ON_ERROR)]);
            }
            $_SESSION['cashier_rider_flash'] = 'Delivery assigned to ' . $riderName . '. The rider must accept before starting the trip.';
            redirect('/admin/cashier/index.php');
        } else {
            $riderMessage = 'This delivery is no longer available for assignment.';
        }
    }
}
$riders = db()->query("SELECT r.id,r.display_name FROM ilayas_riders r JOIN ilayas_admins a ON a.id=r.admin_id WHERE r.active=1 AND a.active=1 AND a.role='Rider' ORDER BY r.display_name")->fetchAll();
$openOrders = db()->query("SELECT o.id,o.order_number,o.order_type,o.status,o.payment_status,o.payment_method,o.grand_total,o.created_at,o.delivery_address,o.rider_id,o.rider_status,o.waiter_id,o.cashier_id,t.table_number,c.name customer_name,c.phone,k.sent_at,k.status kitchen_status,r.display_name rider_name,w.username waiter_name FROM ilayas_orders o LEFT JOIN ilayas_tables t ON t.id=o.table_id LEFT JOIN ilayas_customers c ON c.id=o.customer_id LEFT JOIN ilayas_kitchen_orders k ON k.order_id=o.id LEFT JOIN ilayas_riders r ON r.id=o.rider_id LEFT JOIN ilayas_admins w ON w.id=o.waiter_id WHERE (o.payment_status<>'Paid' OR k.sent_at IS NULL OR (o.order_type='DELIVERY' AND o.rider_id IS NULL)) AND o.status<>'Cancelled' ORDER BY o.created_at DESC LIMIT 100")->fetchAll();
$recent = db()->query("SELECT o.id,o.order_number,o.order_type,o.payment_method,o.grand_total,o.created_at,r.receipt_number FROM ilayas_orders o LEFT JOIN ilayas_receipts r ON r.order_id=o.id WHERE o.payment_status='Paid' ORDER BY o.created_at DESC LIMIT 12")->fetchAll();
$todaySales = db()->query("SELECT COUNT(DISTINCT p.order_id) orders,COALESCE(SUM(p.amount),0) sales FROM ilayas_payments p WHERE DATE(p.created_at)=CURRENT_DATE")->fetch();
$printAttempts = ['kot_print' => 0, 'receipt_print' => 0];
try {
    foreach (db()->query("SELECT event_key,COUNT(*) attempts FROM ilayas_order_audit WHERE event_key IN ('kot_print','receipt_print') AND DATE(created_at)=CURRENT_DATE GROUP BY event_key") as $printRow) {
        if (isset($printAttempts[$printRow['event_key']])) $printAttempts[$printRow['event_key']] = (int)$printRow['attempts'];
    }
} catch (Throwable $missingPrintLogTime) {}
$sentId = (int)($_GET['sent'] ?? 0);
$sentOrder = null;
if ($sentId > 0) {
    $sentQuery = db()->prepare('SELECT order_number FROM ilayas_orders WHERE id=?');
    $sentQuery->execute([$sentId]);
    $sentOrder = $sentQuery->fetchColumn() ?: null;
}
$receiptPrintedId = filter_input(INPUT_GET, 'receipt_printed', FILTER_VALIDATE_INT) ?: 0;
$receiptPrinted = null;
if ($receiptPrintedId > 0) {
    $receiptPrintedQuery = db()->prepare('SELECT order_number FROM ilayas_orders WHERE id=?');
    $receiptPrintedQuery->execute([$receiptPrintedId]);
    $receiptPrinted = $receiptPrintedQuery->fetchColumn() ?: null;
}
$createdId = (int)($_GET['created'] ?? 0);
$created = null;
if ($createdId > 0) {
    $createdQuery = db()->prepare('SELECT o.id,o.order_number,o.payment_status,k.sent_at FROM ilayas_orders o LEFT JOIN ilayas_kitchen_orders k ON k.order_id=o.id WHERE o.id=?');
    $createdQuery->execute([$createdId]);
    $created = $createdQuery->fetch() ?: null;
}
ob_start();
?>
<section class="cashier-welcome">
    <div class="cashier-welcome-copy"><span class="eyebrow">CASHIER STATION · HUB CHOWKI</span><h2>Bill, collect, print.</h2><p>Create the itemized bill in POS. Print KOT sends it straight to the selected kitchen printer; record payment here, then print the customer copy.</p><div class="cashier-steps"><span><b>1</b> Bill + KOT queue</span><i></i><span><b>2</b> Take payment</span><i></i><span><b>3</b> Print receipt</span></div></div>
    <div class="cashier-welcome-art"><img src="/admin/assets/images/cashier/cashier-3d.webp" width="320" height="390" alt="Agha Pizza cashier at the counter"><a class="button pos-new-order" href="/admin/cashier/pos.php"><span aria-hidden="true">＋</span> Start new order</a></div>
</section>
<?php if ($riderMessage !== ''): ?><p class="panel cashier-rider-flash" role="status"><?=e($riderMessage)?></p><?php endif ?>
<?php if ($receiptPrinted): ?><p class="panel cashier-rider-flash" role="status">Customer bill for <?=e($receiptPrinted)?> sent to the cashier printer.</p><?php endif ?>
<?php if ($created): ?><section class="panel pos-created" role="status"><div><strong>Order <?=e($created['order_number'])?> created.</strong><span class="muted"><?=$created['sent_at']?'KOT is ready to print.':'Print KOT to send it to the kitchen.'?> <?= $created['payment_status']==='Paid'?'Payment received.':'Payment is handled here after KOT.' ?></span></div><div class="actions"><button class="button cashier-primary-action" type="button" data-direct-kot-print data-queue-if-needed="<?=$created['sent_at']?'0':'1'?>" data-order-id="<?=(int)$created['id']?>" data-csrf="<?=e(csrf())?>">▤ Print KOT</button><small class="cashier-kot-print-status" data-kot-print-status role="status" aria-live="polite"></small><a class="button secondary" target="_blank" rel="noopener" href="/admin/cashier/receipt.php?id=<?=(int)$created['id']?>&amp;print=1">Print 80 mm bill</a><a class="button secondary" href="#cashier-queue">Open queue</a></div></section><?php endif ?>
<?php if ($sentOrder): ?><div class="panel pos-created" role="status"><div><strong>Order <?=e($sentOrder)?> sent to the kitchen printer.</strong><span class="muted">The KOT print window is ready.</span></div><a class="button" href="#cashier-queue">Continue cashier flow</a></div><?php endif ?>
<section class="stats cashier-today-stats"><article class="stat"><span>Collected today · PKT</span><strong><?=money($todaySales['sales'])?></strong></article><article class="stat"><span>Paid tickets today</span><strong><?=(int)$todaySales['orders']?></strong></article><article class="stat"><span>KOT print attempts</span><strong><?= (int)$printAttempts['kot_print'] ?></strong><small><?=e(trim(setting('kitchen_printer_name')) ?: 'Printer not selected')?></small></article><article class="stat"><span>Receipt print attempts</span><strong><?= (int)$printAttempts['receipt_print'] ?></strong><small><?=e(trim(setting('cashier_printer_name')) ?: 'Printer not selected')?></small></article><a class="stat cashier-report-link" href="/admin/reports/index.php"><span>Daily reports</span><strong>View →</strong></a></section>
<p class="muted">Print counts show that Windows accepted the job for the selected printer. The printer itself cannot confirm that paper fed correctly.</p>
<section class="cashier-queue panel" id="cashier-queue">
    <div class="cashier-queue-head"><div><span class="eyebrow">CASHIER QUEUE · WEB + WAITER</span><h2>Orders to finish</h2><p class="muted">One-tap KOT print, delivery assignment, payment and customer bill.</p></div><div class="cashier-queue-tools"><label class="cashier-search"><span class="sr-only">Search open orders</span><input type="search" id="cashier-search" placeholder="Find order or customer…" autocomplete="off"></label><span class="pos-count"><?=count($openOrders)?> open</span></div></div>
    <nav class="cashier-filters" aria-label="Filter orders by service"><button type="button" class="active" data-order-filter="ALL">All <span><?=count($openOrders)?></span></button><?php foreach(['DINE_IN'=>'Dine-in','PICKUP'=>'Takeaway','DELIVERY'=>'Delivery'] as $key=>$label): $typeCount=count(array_filter($openOrders,static fn($o)=>$o['order_type']===$key)); ?><button type="button" data-order-filter="<?=$key?>"><?=$label?> <span><?=$typeCount?></span></button><?php endforeach ?><button class="cashier-refresh" type="button" onclick="location.reload()" aria-label="Refresh cashier orders">↻ Refresh</button></nav>
    <?php if (!$openOrders): ?><div class="cashier-empty"><span aria-hidden="true">✓</span><h3>All caught up</h3><p>No open payments right now. Start an order or wait for the next ticket.</p><a class="button" href="/admin/cashier/pos.php">Start a new order</a></div><?php else: ?><div class="cashier-order-list" id="cashier-order-list">
        <?php foreach ($openOrders as $order): $serviceLabel=match($order['order_type']){'DINE_IN'=>'Dine-in','PICKUP'=>'Takeaway',default=>'Delivery'}; $isSent=!empty($order['sent_at']); $sourceKey=!empty($order['waiter_id'])?'WAITER':(empty($order['cashier_id'])?'ONLINE':'POS'); ?>
        <article class="cashier-order-card" data-service="<?=e($order['order_type'])?>" data-search="<?=e(strtolower($order['order_number'].' '.($order['customer_name']?:'walk-in').' '.($order['phone']?:'')))?>">
            <header class="cashier-order-head"><div class="cashier-order-ident"><span class="cashier-order-number"><?=e($order['order_number'])?></span><span class="cashier-service service-<?=strtolower($order['order_type'])?>"><?=$serviceLabel?></span><span class="cashier-source-tag source-<?=strtolower($sourceKey)?>" title="<?=e($sourceKey==='WAITER'?'Taken by waiter '.($order['waiter_name']?:'staff'):($sourceKey==='ONLINE'?'Placed from the customer website':'Created at cashier POS'))?>"><?=$sourceKey==='WAITER'?'WAITER · '.e($order['waiter_name']?:'STAFF'):($sourceKey==='ONLINE'?'ONLINE ORDER':'CASHIER POS')?></span></div><time><?=e(date('g:i A',strtotime($order['created_at'])))?></time></header>
            <div class="cashier-customer"><strong><?=e($order['customer_name']?:'Walk-in customer')?><?=$order['table_number']?' · Table '.e($order['table_number']):''?></strong><?php if(!empty($order['phone'])): ?><a href="tel:<?=e($order['phone'])?>"><?=e($order['phone'])?></a><?php endif ?></div>
            <?php if($order['order_type']==='DELIVERY'): ?><div class="cashier-delivery-details"><strong>DELIVERY ADDRESS</strong><span><?=e(trim((string)$order['delivery_address'])?:'No delivery address saved')?></span></div><?php endif ?>
            <div class="cashier-order-status"><span class="status-dot <?=$isSent?'is-sent':'is-review'?>"></span><?=$order['status']==='Pending'?'Needs cashier confirmation':($isSent?'KOT sent to printer':($order['payment_status']==='Paid'?'Paid · KOT still needed':'Needs KOT print'))?> <strong><?=money($order['grand_total'])?></strong></div>
            <?php if ($order['order_type']==='DELIVERY'): ?><form method="post" class="cashier-rider-assign"><input type="hidden" name="_csrf" value="<?=e(csrf())?>"><input type="hidden" name="action" value="assign_rider"><input type="hidden" name="order_id" value="<?=(int)$order['id']?>"><label><span>Delivery rider</span><select name="rider_id" required aria-label="Assign rider for order <?=e($order['order_number'])?>"><option value="">Choose a rider</option><?php foreach($riders as $rider): ?><option value="<?=(int)$rider['id']?>" <?=((int)$order['rider_id']===(int)$rider['id'])?'selected':''?>><?=e($rider['display_name'])?></option><?php endforeach ?></select></label><button class="button secondary" type="submit" <?=!$riders||in_array($order['status'],['Delivered','Cancelled','Out for Delivery'],true)?'disabled':''?>><?=$order['rider_id']?'Reassign':'Assign rider'?></button><?php if($order['rider_name']): ?><small><?=e($order['rider_name'])?> · <?=e($order['rider_status']?:'Assigned')?></small><?php elseif(!$riders): ?><small>Add an active rider in Rider management first.</small><?php endif ?></form><?php endif ?>
            <footer class="cashier-order-actions">
                <div class="cashier-print-actions"><?php if(!$isSent): ?><a class="button secondary" href="/admin/cashier/edit.php?id=<?=(int)$order['id']?>" aria-label="Edit order <?=e($order['order_number'])?>">Edit order</a><?php endif ?><button class="button cashier-primary-action" type="button" data-direct-kot-print data-queue-if-needed="<?=$isSent?'0':'1'?>" data-order-id="<?=(int)$order['id']?>" data-csrf="<?=e(csrf())?>">▤ Print KOT</button><a class="button secondary cashier-bill-button" target="_blank" rel="noopener" href="/admin/cashier/receipt.php?id=<?=(int)$order['id']?>&amp;print=1">Print 80 mm bill</a><small class="cashier-kot-print-status" data-kot-print-status role="status" aria-live="polite"></small></div>
                <?php if($order['status']==='Pending' && $isSent): ?><form method="post" action="/admin/api/order-status.php" class="cashier-payment-action"><input type="hidden" name="_csrf" value="<?=e(csrf())?>"><input type="hidden" name="id" value="<?=(int)$order['id']?>"><input type="hidden" name="status" value="Confirmed"><button class="button cashier-primary-action" type="submit">✓ Confirm order</button></form><?php elseif($order['payment_status']!=='Paid' && $order['status']==='Confirmed' && $isSent): ?><form method="post" action="/admin/api/payment.php" class="cashier-pay-form cashier-payment-action"><span class="cashier-cash-only">Payment · Cash</span><input type="hidden" name="method" value="Cash"><button class="button cashier-primary-action" type="submit">Take cash payment</button><small>Bill prints automatically after payment.</small></form><?php elseif($order['payment_status']!=='Paid'): ?><p class="cashier-payment-hint">Print the KOT before taking payment.</p><?php else: ?><p class="cashier-payment-hint is-paid">Paid · <?=e($order['payment_method']?:'Online')?></p><?php endif ?>
            </footer>
        </article><?php endforeach ?>
        <p class="cashier-no-results" id="cashier-no-results" hidden>No orders match this filter.</p>
    </div><?php endif ?>
</section>
<section class="cashier-recent panel"><div class="cashier-queue-head"><div><span class="eyebrow">COMPLETED</span><h2>Recently paid</h2></div><span class="pos-count">Latest <?=count($recent)?></span></div><?php if(!$recent): ?><p class="muted">Paid orders and reprints will appear here.</p><?php else: ?><div class="cashier-recent-list"><?php foreach($recent as $order): ?><article><div><strong><?=e($order['receipt_number']?:$order['order_number'])?></strong><span><?=e(match($order['order_type']){'DINE_IN'=>'Dine-in','PICKUP'=>'Takeaway',default=>'Delivery'})?> · <?=e(date('d M, g:i A',strtotime($order['created_at'])))?> · <?=e($order['payment_method'])?></span></div><strong><?=money($order['grand_total'])?></strong><div class="cashier-reprint-actions"><button class="button secondary" type="button" data-direct-kot-print data-order-id="<?=(int)$order['id']?>" data-csrf="<?=e(csrf())?>">Print KOT</button><small class="cashier-kot-print-status" data-kot-print-status role="status" aria-live="polite"></small><a class="button secondary" target="_blank" rel="noopener" href="/admin/cashier/receipt.php?id=<?=(int)$order['id']?>&amp;print=1">Print 80 mm receipt</a></div></article><?php endforeach ?></div><?php endif ?></section>
<script>
(()=>{const cards=[...document.querySelectorAll('.cashier-order-card')],search=document.getElementById('cashier-search'),filters=[...document.querySelectorAll('[data-order-filter]')],empty=document.getElementById('cashier-no-results');let active='ALL',idleAt=Date.now()+20000;function apply(){let shown=0;const q=(search?.value||'').trim().toLowerCase();cards.forEach(card=>{const visible=(active==='ALL'||card.dataset.service===active)&&(!q||card.dataset.search.includes(q));card.hidden=!visible;if(visible)shown++});if(empty)empty.hidden=shown>0}filters.forEach(btn=>btn.addEventListener('click',()=>{active=btn.dataset.orderFilter;filters.forEach(item=>item.classList.toggle('active',item===btn));apply()}));search?.addEventListener('input',apply);['pointerdown','keydown','input','change','submit'].forEach(type=>document.addEventListener(type,()=>{idleAt=Date.now()+45000},{passive:true}));setInterval(()=>{if(document.visibilityState==='visible'&&Date.now()>=idleAt&&!document.querySelector('input:focus,select:focus,textarea:focus'))location.reload()},10000)})();
</script>
<?php staff_shell('Cashier station', ob_get_clean());
