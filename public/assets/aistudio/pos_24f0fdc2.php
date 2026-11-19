<?php
require dirname(__DIR__, 2) . '/includes/bootstrap.php';
$user = require_staff(['Super Admin', 'Manager', 'Cashier', 'Waiter']);
$isWaiter = $user['role'] === 'Waiter';
$message = '';
$createdId = 0;
$errors = [];
$requestToken = (string)($_POST['pos_request_token'] ?? bin2hex(random_bytes(32)));
$selectedTableId = max(0, (int)($_GET['table'] ?? $_POST['table_id'] ?? 0));
$requestedType = $_POST['order_type'] ?? $_GET['type'] ?? '';
$initialType = $isWaiter ? (in_array($requestedType, ['DINE_IN','PICKUP'], true) ? (string)$requestedType : 'DINE_IN') : (in_array($requestedType, ['DINE_IN','PICKUP','DELIVERY'], true) ? (string)$requestedType : 'DINE_IN');
$tables = db()->query("SELECT t.id,t.table_number,t.capacity,COUNT(CASE WHEN o.order_type='DINE_IN' AND o.status IN ('Pending','Confirmed') THEN 1 END) active_tickets FROM ilayas_tables t LEFT JOIN ilayas_orders o ON o.table_id=t.id AND DATE(o.created_at)=CURRENT_DATE GROUP BY t.id ORDER BY t.table_number")->fetchAll();
if (!preg_match('/^[a-f0-9]{64}$/', $requestToken)) $requestToken = bin2hex(random_bytes(32));

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    csrf_check();
    $type = (string)($_POST['order_type'] ?? 'DINE_IN');
    if (!in_array($type, $isWaiter ? ['DINE_IN','PICKUP'] : ['DINE_IN','PICKUP','DELIVERY'], true)) $type = 'DINE_IN';
    $waiterId = $isWaiter ? (int)$user['id'] : (int)($_POST['waiter_id'] ?? 0);
    $customerName = trim((string)($_POST['customer_name'] ?? ''));
    $phone = preg_replace('/[^0-9+]/', '', (string)($_POST['phone'] ?? '')) ?? '';
    $address = trim((string)($_POST['delivery_address'] ?? ''));
    $orderNote = trim((string)($_POST['order_note'] ?? ''));
    $partySize = min(50, max(0, (int)($_POST['party_size'] ?? 0)));
    $tableId = $type === 'DINE_IN' ? max(0, (int)($_POST['table_id'] ?? 0)) : 0;
    $discount = $isWaiter ? 0.0 : round(max(0, (float)($_POST['discount'] ?? 0)), 2);
    $deliveryCharge = !$isWaiter && $type === 'DELIVERY' ? round(max(0, (float)($_POST['delivery_charge'] ?? 0)), 2) : 0.0;
    $paymentMethod = $isWaiter ? 'Cash' : (string)($_POST['payment_method'] ?? 'Pay Later');
    if (!in_array($paymentMethod, ['Cash', 'Pay Later'], true)) $paymentMethod = 'Pay Later';
    if ($type === 'DELIVERY' && $address === '') $errors[] = 'Enter the delivery address.';
    if ($type === 'DINE_IN') { $tableCheck=db()->prepare('SELECT id FROM ilayas_tables WHERE id=?');$tableCheck->execute([$tableId]);if(!$tableId||!$tableCheck->fetchColumn())$errors[]='Select a valid table for this dine-in order.'; }
    if ($phone !== '' && strlen(preg_replace('/\D/', '', $phone) ?? '') < 7) $errors[] = 'Check the customer phone number.';
    if ($waiterId > 0) {
        $waiterCheck = db()->prepare("SELECT id FROM ilayas_admins WHERE id=? AND role='Waiter' AND active=1");
        $waiterCheck->execute([$waiterId]);
        if (!$waiterCheck->fetchColumn()) $errors[] = 'Select an active waiter.';
    }

    $submitted = $_POST['items'] ?? [];
    $lineItems = [];
    $subtotal = 0.0;
    if (is_array($submitted)) {
        $productIds = array_slice(array_map('intval', array_keys($submitted)), 0, 120);
        if ($productIds) {
            $marks = implode(',', array_fill(0, count($productIds), '?'));
            $q = db()->prepare("SELECT p.*, c.name AS category_name FROM ilayas_products p LEFT JOIN ilayas_categories c ON c.id=p.category_id WHERE p.active=1 AND p.id IN ($marks)");
            $q->execute($productIds);
            $productsById = [];
            foreach ($q->fetchAll() as $product) $productsById[(int)$product['id']] = $product;
            foreach ($productIds as $productId) {
                $input = $submitted[$productId] ?? $submitted[(string)$productId] ?? [];
                if (!is_array($input)) continue;
                $qty = min(99, max(0, (int)($input['qty'] ?? 0)));
                if ($qty === 0) continue;
                if (!isset($productsById[$productId])) { $errors[] = 'A selected menu item is unavailable.'; continue; }
                $product = $productsById[$productId];
                $size = null;
                $unitPrice = (float)$product['base_price'];
                $optionName = '';
                $optionPrice = 0.0;
                if ((int)$product['is_pizza'] === 1) {
                    $size = trim((string)($input['size'] ?? ''));
                    $sizeQuery = db()->prepare('SELECT price FROM ilayas_product_sizes WHERE product_id=? AND size_name=?');
                    $sizeQuery->execute([$productId, $size]);
                    $sizePrice = $sizeQuery->fetchColumn();
                    if ($sizePrice === false) { $errors[] = 'Choose a valid size for ' . $product['name'] . '.'; continue; }
                    $unitPrice = (float)$sizePrice;
                    if (!empty($input['topping'])) {
                        $toppingQuery = db()->prepare('SELECT name,price FROM ilayas_product_toppings WHERE active=1 AND size_name=? ORDER BY id LIMIT 1');
                        $toppingQuery->execute([$size]);
                        $topping = $toppingQuery->fetch();
                        if ($topping) { $optionName = (string)$topping['name']; $optionPrice = (float)$topping['price']; $unitPrice += $optionPrice; }
                    }
                }
                $note = substr(trim((string)($input['note'] ?? '')), 0, 300);
                $subtotal += $unitPrice * $qty;
                $lineItems[] = ['product'=>$product,'qty'=>$qty,'size'=>$size,'unit'=>$unitPrice,'total'=>$unitPrice*$qty,'note'=>$note,'option'=>$optionName,'option_price'=>$optionPrice];
            }
        }
    }
    if (!$lineItems) $errors[] = 'Add at least one menu item to the order.';
    if ($discount > $subtotal) $errors[] = 'Discount cannot be more than the items subtotal.';

    if (!$errors) {
        $pdo = db();
        $pdo->beginTransaction();
        try {
            if ($phone !== '') {
                $name = $customerName !== '' ? $customerName : 'Walk-in';
                $customer = $pdo->prepare('INSERT INTO ilayas_customers(name,phone) VALUES(?,?) ON DUPLICATE KEY UPDATE name=VALUES(name),id=LAST_INSERT_ID(id)');
                $customer->execute([$name, $phone]);
                $customerId = (int)$pdo->lastInsertId();
            } else $customerId = null;
            $customerName = $customerName !== '' ? $customerName : 'WALK-IN';
            $grandTotal = max(0, $subtotal - $discount) + $deliveryCharge;
            $paid = !$isWaiter && $paymentMethod !== 'Pay Later';
            $storedMethod = $isWaiter ? 'Cash' : ($paid ? $paymentMethod : ($type === 'DELIVERY' ? 'COD' : 'At counter'));
            $orderNumber = 'TMP-' . bin2hex(random_bytes(12));
            $trackingToken = bin2hex(random_bytes(32));
            $insert = $pdo->prepare("INSERT INTO ilayas_orders(order_number,customer_id,order_type,status,subtotal,discount,delivery_charge,grand_total,payment_method,payment_status,delivery_address,table_id,waiter_id,cashier_id,tracking_token,pos_request_token,notes,party_size) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                ");
            $insert->execute([$orderNumber,$customerId,$type,'Confirmed',$subtotal,$discount,$deliveryCharge,$grandTotal,$storedMethod,$paid?'Paid':'Unpaid',$address ?: null,$type==='DINE_IN'?$tableId:null,$waiterId ?: null,$isWaiter?null:(int)$user['id'],$trackingToken,$requestToken,substr($orderNote,0,500),$type==='DINE_IN'?$partySize:0]);
            $orderId = (int)$pdo->lastInsertId();
            $orderNumber = next_daily_order_number($pdo);
            $pdo->prepare('UPDATE ilayas_orders SET order_number=? WHERE id=?')->execute([$orderNumber, $orderId]);
            $addItem = $pdo->prepare('INSERT INTO ilayas_order_items(order_id,product_id,item_name,size_name,quantity,unit_price,line_total,notes) VALUES(?,?,?,?,?,?,?,?)');
            $addOption = $pdo->prepare('INSERT INTO ilayas_order_item_options(order_item_id,option_name,price) VALUES(?,?,?)');
            foreach ($lineItems as $line) {
                $itemName = (string)$line['product']['name'];
                $addItem->execute([$orderId,(int)$line['product']['id'],$itemName,$line['size'],$line['qty'],$line['unit'],$line['total'],$line['note']]);
                $itemId = (int)$pdo->lastInsertId();
                if ($line['option'] !== '') $addOption->execute([$itemId,$line['option'],$line['option_price']]);
            }
            $pdo->prepare("INSERT INTO ilayas_kitchen_orders(order_id,status,sent_at) VALUES(?,'New',NULL)")->execute([$orderId]);
            $pdo->prepare("INSERT INTO ilayas_order_audit(order_id,actor_id,event_key) VALUES(?,?, 'created_pos')")->execute([$orderId,(int)$user['id']]);
            if ($paid) {
                $pdo->prepare('INSERT INTO ilayas_payments(order_id,amount,method,received_by) VALUES(?,?,?,?)')->execute([$orderId,$grandTotal,$paymentMethod,(int)$user['id']]);
                $pdo->prepare('INSERT INTO ilayas_receipts(order_id,receipt_number) VALUES(?,?)')->execute([$orderId,'RCP-'.date('Ymd').'-'.$orderId]);
            }
            $pdo->commit();
            redirect($isWaiter ? '/admin/waiter/index.php?submitted='.$orderId : '/admin/cashier/index.php?created='.$orderId);
        } catch (Throwable $error) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            app_log_error('POS order creation failed',$error->getMessage(),$error->getFile(),$error->getLine());
            error_log('POS order creation failed: ' . $error->getMessage());
            $duplicate = $pdo->prepare('SELECT id FROM ilayas_orders WHERE pos_request_token=?');
            $duplicate->execute([$requestToken]);
            $duplicateId = (int)$duplicate->fetchColumn();
            if ($duplicateId) redirect(($isWaiter?'/admin/waiter/index.php?submitted=':'/admin/cashier/index.php?created=') . $duplicateId);
            $errors[] = 'Order could not be saved. Check the POS database migration and try again.';
        }
    }
}

$categories = db()->query('SELECT id,name,slug FROM ilayas_categories WHERE active=1 ORDER BY sort_order,name')->fetchAll();
$products = db()->query('SELECT p.*,c.name AS category_name FROM ilayas_products p LEFT JOIN ilayas_categories c ON c.id=p.category_id WHERE p.active=1 ORDER BY c.sort_order,p.sort_order,p.name')->fetchAll();
$sizes = [];
foreach (db()->query('SELECT product_id,size_name,price FROM ilayas_product_sizes ORDER BY price') as $row) $sizes[(int)$row['product_id']][] = $row;
$toppings = [];
foreach (db()->query('SELECT size_name,name,price FROM ilayas_product_toppings WHERE active=1 ORDER BY id') as $row) $toppings[$row['size_name']] = $row;
$waiters = db()->query("SELECT id,username FROM ilayas_admins WHERE active=1 AND role='Waiter' ORDER BY username")->fetchAll();
$createdId = (int)($_GET['created'] ?? 0);
$createdOrder = null;
if ($createdId > 0) { $createdQuery=db()->prepare('SELECT id,order_number FROM ilayas_orders WHERE id=? AND waiter_id=?');$createdQuery->execute([$createdId,(int)$user['id']]);$createdOrder=$createdQuery->fetch()?:null; }
ob_start();
?>
<section class="pos-intro panel"><div class="role-title"><img class="role-illustration" src="/admin/assets/images/cashier/<?=$isWaiter?'waiter':'cashier'?>-3d.webp" width="96" height="116" alt="<?=$isWaiter?'Restaurant waiter':'Restaurant cashier'?>"><span><span class="eyebrow"><?=$isWaiter?'WAITER SERVICE':'CASHIER STATION · HUB CHOWKI'?></span><h2><?=$isWaiter?'New restaurant order':'New POS order'?></h2><p class="muted"><?=$isWaiter?'Submit the order to the cashier queue. The cashier prints its KOT and customer bill.':'Build the ticket, then print its KOT and customer bill from the cashier queue.'?></p></span></div><?php if(!$isWaiter): ?><a class="button secondary" href="/admin/cashier/index.php">Open bills</a><?php endif ?></section>
<?php if ($createdOrder): ?><div class="panel pos-created" role="status"><div><strong>Order <?=e($createdOrder['order_number'])?> is with the cashier.</strong><span class="muted">The cashier queue has this order for KOT and bill printing. Payment stays with the cashier.</span></div><a class="button secondary" href="/admin/waiter/index.php#today-orders">View my orders</a></div><?php endif ?>
<?php if ($errors): ?><div class="panel pos-errors" role="alert"><strong>Please check the order:</strong><ul><?php foreach (array_unique($errors) as $error): ?><li><?=e($error)?></li><?php endforeach ?></ul></div><?php endif ?>
<form method="post" class="pos-form <?=$isWaiter?'waiter-pos':''?>" id="pos-form">
<input type="hidden" name="_csrf" value="<?=e(csrf())?>"><input type="hidden" name="pos_request_token" value="<?=e($requestToken)?>">
<div class="pos-layout">
  <section class="panel pos-menu-panel">
    <div class="pos-menu-head"><div><span class="eyebrow">MENU</span><h2>Tap items to build the ticket</h2></div><label class="pos-search-label"><span class="sr-only">Search menu</span><input id="pos-search" type="search" placeholder="Search menu…" autocomplete="off"></label></div>
    <div class="pos-menu-workspace"><nav class="pos-categories" aria-label="POS categories"><button type="button" class="pos-category active" data-category="all"><img src="/main/assets/images/categories/food.svg" width="20" height="20" alt=""> All items</button><?php foreach ($categories as $category): $categoryIcon = in_array($category['slug'], ['pizza','sandwich-burger','appetizers','pasta','tea','beverages'], true) ? $category['slug'] : 'food'; ?><button type="button" class="pos-category" data-category="<?= (int)$category['id'] ?>"><img src="/main/assets/images/categories/<?=e($categoryIcon)?>.svg" width="20" height="20" alt=""> <span><?=e($category['name'])?></span></button><?php endforeach ?></nav><div class="pos-menu-content">
    <div class="pos-product-grid" id="pos-products">
    <?php $posImageIndex=0; foreach ($products as $product): $pid=(int)$product['id']; $isPizza=(int)$product['is_pizza']===1; $posImageIndex++; ?>
      <article class="pos-product" data-category="<?= (int)$product['category_id'] ?>" data-name="<?=e(strtolower($product['name'].' '.$product['category_name']))?>" data-base="<?=e($product['base_price'])?>">
        <?php $fallbackImage = match ($product['category_name'] ?? '') { 'Pizza'=>'pizza','Sandwich & Burger'=>'sandwich-burger','Appetizers'=>'appetizers','Pasta'=>'pasta','Koyla Special Tea'=>'tea','Beverages'=>'beverages',default=>'food' }; ?>
        <div class="pos-product-media"><?php $productImage=menu_product_image($product['image']??null,(string)$product['name']); if ($productImage!==''): ?><img src="<?=e($productImage)?>" alt="<?=e($product['name'])?> · Hub Chowki menu" width="320" height="320" sizes="(max-width: 720px) 46vw, 220px" loading="<?=$posImageIndex<=6?'eager':'lazy'?>" decoding="async" <?=$posImageIndex<=6?'fetchpriority="high"':''?> onerror="this.onerror=null;this.src='/main/assets/images/categories/<?=e($fallbackImage)?>.svg';this.classList.add('pos-product-placeholder')"><?php else: ?><img class="pos-product-placeholder" src="/main/assets/images/categories/<?=e($fallbackImage)?>.svg" alt="<?=e($product['category_name']??'Menu')?> category icon" width="320" height="320" loading="lazy" decoding="async"><?php endif ?></div>
        <div class="pos-product-title"><strong><?=e($product['name'])?></strong><span><?=e($product['category_name']??'Menu')?></span></div>
        <div class="pos-product-controls">
        <?php if ($isPizza): $toppingPrices=[]; foreach ($toppings as $sizeName=>$toppingRow) $toppingPrices[$sizeName]=(float)$toppingRow['price']; ?><label>Size<select name="items[<?=$pid?>][size]" class="pos-size"><?php foreach ($sizes[$pid]??[] as $size): ?><option value="<?=e($size['size_name'])?>" data-price="<?=e($size['price'])?>"><?=e($size['size_name'])?> · <?=money($size['price'])?></option><?php endforeach ?></select></label><label class="pos-top-label"><input type="checkbox" name="items[<?=$pid?>][topping]" value="1" class="pos-top" data-prices="<?=e(json_encode($toppingPrices))?>"> Add topping</label>
        <?php else: ?><span class="pos-base-price"><?=money($product['base_price'])?></span><?php endif ?>
          <div class="pos-qty-control"><button type="button" class="qty-step" data-step="-1" aria-label="Decrease quantity">−</button><input type="number" name="items[<?=$pid?>][qty]" min="0" max="99" value="0" inputmode="numeric" aria-label="<?=e($product['name'])?> quantity"><button type="button" class="qty-step" data-step="1" aria-label="Increase quantity">+</button></div>
        </div>
      </article>
    <?php endforeach ?>
    </div></div>
  </section>
  <aside class="panel pos-checkout-panel">
    <div class="pos-ticket-heading"><div><div class="eyebrow">BILL PREVIEW</div><h2>Current order</h2></div><span class="pos-ticket-count" id="pos-item-count">0 items</span></div>
    <div class="pos-field"><span>Service type</span><div class="pos-service-switch" role="group" aria-label="Choose service type"><button type="button" data-service-choice="DINE_IN" aria-pressed="<?=$initialType==='DINE_IN'?'true':'false'?>">Dine-in</button><button type="button" data-service-choice="PICKUP" aria-pressed="<?=$initialType==='PICKUP'?'true':'false'?>">Takeaway</button><?php if(!$isWaiter):?><button type="button" data-service-choice="DELIVERY" aria-pressed="<?=$initialType==='DELIVERY'?'true':'false'?>">Delivery</button><?php endif ?></div><select class="pos-service-value" name="order_type" id="pos-type" aria-label="Service type"><option value="DINE_IN" <?=$initialType==='DINE_IN'?'selected':''?>>Dine-in</option><option value="PICKUP" <?=$initialType==='PICKUP'?'selected':''?>>Takeaway</option><?php if(!$isWaiter):?><option value="DELIVERY" <?=$initialType==='DELIVERY'?'selected':''?>>Delivery</option><?php endif ?></select></div>
    <label class="pos-field dine-field" id="table-picker">Table<select name="table_id" id="pos-table"><option value="0">Select table…</option><?php foreach($tables as $table):?><option value="<?=(int)$table['id']?>" <?=((int)$table['id']===$selectedTableId?'selected':'')?>>Table <?=e($table['table_number'])?> · <?=(int)$table['capacity']?> seats<?=(int)$table['active_tickets']>0?' · '.(int)$table['active_tickets'].' active ticket'.((int)$table['active_tickets']===1?'':'s'):''?></option><?php endforeach?></select><small class="muted">A busy table can have a separate follow-up ticket.</small></label>
    <?php if(!$isWaiter): ?><label class="pos-field dine-field">Waiter<select name="waiter_id"><option value="0">Select waiter (optional)</option><?php foreach ($waiters as $waiter): ?><option value="<?=(int)$waiter['id']?>"><?=e($waiter['username'])?></option><?php endforeach ?></select></label><?php endif ?>
    <label class="pos-field dine-field">Guests <span class="muted">optional</span><input type="number" name="party_size" min="0" max="50" value="0"></label>
    <?php if(!$isWaiter): ?><div class="pos-fields-two"><label class="pos-field">Customer name<input name="customer_name" maxlength="120" placeholder="Walk-in"></label><label class="pos-field">Phone<input name="phone" type="tel" maxlength="32" placeholder="Optional"></label></div><label class="pos-field delivery-field" hidden>Delivery address<textarea name="delivery_address" rows="2" maxlength="600"></textarea></label><div class="pos-fields-two"><label class="pos-field">Discount (Rs.)<input type="number" name="discount" min="0" step="1" value="0"></label><label class="pos-field delivery-field" hidden>Delivery charge<input type="number" name="delivery_charge" min="0" step="1" value="0"></label></div><label class="pos-field">Payment<select name="payment_method"><option value="Pay Later">Collect cash at cashier after KOT</option><option value="Cash">Cash · received now</option></select></label><?php endif ?>
    <label class="pos-field">Kitchen / order note<textarea name="order_note" rows="2" maxlength="500" placeholder="Optional note for the ticket"></textarea></label>
    <div class="pos-ticket-lines" id="pos-ticket-lines"><p class="muted pos-ticket-empty">Choose menu items to build the bill.</p></div>
    <div class="pos-total"><span>Items subtotal</span><strong id="pos-subtotal">Rs. 0</strong></div><div class="pos-total pos-adjustment" id="pos-discount-row" hidden><span>Discount</span><strong id="pos-discount">− Rs. 0</strong></div><div class="pos-total pos-adjustment" id="pos-delivery-row" hidden><span>Delivery</span><strong id="pos-delivery">Rs. 0</strong></div><div class="pos-total pos-grand"><span>Amount due</span><strong id="pos-total">Rs. 0</strong></div>
    <button class="pos-submit" type="submit"><span aria-hidden="true">▤</span> <?=$isWaiter?'Send order & queue KOT':'Create bill & queue KOT'?></button>
    <p class="pos-printer-note"><?=$isWaiter?'Kitchen ticket goes to the KOT queue. Cashier takes payment and prints the customer bill.':'Order creates an itemized bill and kitchen ticket. Take payment, then open Bill / Receipt to print.'?></p>
  </aside>
</div>
</form>
<script>
(() => {
 const root=document.getElementById('pos-form'), type=document.getElementById('pos-type')||{value:'DINE_IN'}, search=document.getElementById('pos-search'), table=document.getElementById('pos-table');
 const money=n=>'Rs. '+Math.round(n).toLocaleString('en-PK');
 function updateTotal(element,value){const next=money(value);if(element.textContent!==next){element.textContent=next;element.classList.remove('pos-value-updated');void element.offsetWidth;element.classList.add('pos-value-updated')}}
 function prices(){let subtotal=0,itemCount=0;const ticket=document.getElementById('pos-ticket-lines'),fragment=document.createDocumentFragment();root.querySelectorAll('.pos-product').forEach(card=>{let unit=Number(card.dataset.base||0);const size=card.querySelector('.pos-size'),topping=card.querySelector('.pos-top');if(size){unit=Number(size.selectedOptions[0]?.dataset.price||0);let extra=0;try{extra=Number(JSON.parse(topping?.dataset.prices||'{}')[size.value]||0)}catch{};const label=card.querySelector('.pos-top-price');if(label)label.textContent=extra?' + '+money(extra):'';if(topping){topping.disabled=extra<=0;if(!extra)topping.checked=false}if(topping?.checked)unit+=extra}const qtyInput=card.querySelector('input[type=number]'),qty=Number(qtyInput?.value||0);subtotal+=unit*qty;if(qty>0){itemCount+=qty;const row=document.createElement('div');row.className='pos-ticket-line';const details=document.createElement('span');details.className='pos-ticket-line-name';const title=document.createElement('strong');title.textContent=card.querySelector('.pos-product-title strong')?.textContent?.trim()||'Menu item';const meta=document.createElement('small');meta.textContent=[size?.value||'',topping?.checked?'Extra topping':'',`Qty ${qty}`].filter(Boolean).join(' · ');details.append(title,meta);const price=document.createElement('b');price.textContent=money(unit*qty);const remove=document.createElement('button');remove.type='button';remove.className='pos-line-remove';remove.textContent='×';remove.setAttribute('aria-label','Remove '+title.textContent);remove.addEventListener('click',()=>{if(qtyInput){qtyInput.value='0';prices()}});row.append(details,price,remove);fragment.append(row)}});if(ticket){ticket.replaceChildren();if(itemCount)ticket.append(fragment);else{const empty=document.createElement('p');empty.className='muted pos-ticket-empty';empty.textContent='Choose menu items to build the bill.';ticket.append(empty)}}const count=document.getElementById('pos-item-count');if(count)count.textContent=itemCount+' '+(itemCount===1?'item':'items');const discount=Math.min(subtotal,Math.max(0,Number(root.querySelector('[name=discount]')?.value||0))),delivery=type.value==='DELIVERY'?Math.max(0,Number(root.querySelector('[name=delivery_charge]')?.value||0)):0;const discountRow=document.getElementById('pos-discount-row'),deliveryRow=document.getElementById('pos-delivery-row');if(discountRow){discountRow.hidden=discount<=0;document.getElementById('pos-discount').textContent='− '+money(discount)}if(deliveryRow){deliveryRow.hidden=delivery<=0;document.getElementById('pos-delivery').textContent=money(delivery)}updateTotal(document.getElementById('pos-subtotal'),subtotal);updateTotal(document.getElementById('pos-total'),Math.max(0,subtotal-discount)+delivery)}
 function service(){const dine=type.value==='DINE_IN',delivery=type.value==='DELIVERY';root.querySelectorAll('.dine-field').forEach(el=>el.hidden=!dine);root.querySelectorAll('.delivery-field').forEach(el=>el.hidden=!delivery);if(table)table.required=dine;prices()}
 root.addEventListener('click',e=>{const button=e.target.closest('.qty-step');if(!button)return;const input=button.parentElement.querySelector('input');input.value=Math.max(0,Math.min(99,Number(input.value||0)+Number(button.dataset.step)));prices()});
 root.addEventListener('input',prices);root.addEventListener('change',prices);document.getElementById('pos-type')?.addEventListener('change',()=>{document.querySelectorAll('[data-service-choice]').forEach(btn=>btn.setAttribute('aria-pressed',String(btn.dataset.serviceChoice===type.value)));service()});document.querySelectorAll('[data-service-choice]').forEach(btn=>btn.addEventListener('click',()=>{type.value=btn.dataset.serviceChoice;type.dispatchEvent(new Event('change',{bubbles:true}))}));
 search.addEventListener('input',()=>{const q=search.value.trim().toLowerCase();root.querySelectorAll('.pos-product').forEach(card=>card.hidden=!card.dataset.name.includes(q))});
 document.querySelectorAll('.pos-category').forEach(btn=>btn.addEventListener('click',()=>{document.querySelectorAll('.pos-category').forEach(b=>b.classList.toggle('active',b===btn));const category=btn.dataset.category;root.querySelectorAll('.pos-product').forEach(card=>card.hidden=(category!=='all'&&card.dataset.category!==category)||(search.value.trim()&&!card.dataset.name.includes(search.value.trim().toLowerCase())))}));
 root.querySelectorAll('.pos-size').forEach(select=>select.addEventListener('change',prices));service();
})();
</script>
<?php
$content = ob_get_clean();
staff_shell('POS order', $content);
