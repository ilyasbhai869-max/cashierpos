<?php
declare(strict_types=1);
require dirname(__DIR__, 2) . '/includes/bootstrap.php';
header('Content-Type: application/json; charset=utf-8');
$reply = static function (array $data, int $status = 200): void { http_response_code($status); echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE); exit; };
$action = (string)($_POST['action'] ?? '');
$providedToken = trim((string)($_SERVER['HTTP_X_PRINTER_TOKEN'] ?? ''));
$bridgeToken = setting('cashier_printer_bridge_token');

if ($providedToken !== '' && $bridgeToken !== '' && hash_equals($bridgeToken, $providedToken)) {
    $pdo = db();
    if ($action === 'claim') {
        $pdo->beginTransaction();
        try {
            $pdo->exec("UPDATE ilayas_printer_queue SET status='queued',claimed_at=NULL WHERE status='printing' AND claimed_at < DATE_SUB(NOW(),INTERVAL 3 MINUTE)");
            $query = $pdo->query("SELECT * FROM ilayas_printer_queue WHERE status='queued' ORDER BY requested_at,id LIMIT 1 FOR UPDATE");
            $job = $query->fetch();
            if (!$job) { $pdo->commit(); $reply(['ok' => true, 'job' => null]); }
            $pdo->prepare("UPDATE ilayas_printer_queue SET status='printing',claimed_at=NOW(),attempt_count=attempt_count+1 WHERE id=? AND status='queued'")->execute([(int)$job['id']]);
            $pdo->commit();
            $reply(['ok' => true, 'job' => ['id'=>(int)$job['id'],'kind'=>$job['job_kind'],'order_id'=>(int)$job['order_id'],'printer_name'=>$job['printer_name'],'paper_width_mm'=>(int)$job['paper_width_mm'],'logo_base64'=>(string)$job['logo_base64'],'job'=>json_decode($job['job_payload'],true)]]);
        } catch (Throwable $error) { if ($pdo->inTransaction()) $pdo->rollBack(); $reply(['ok'=>false,'error'=>'Could not claim the next print job.'],500); }
    }
    if ($action === 'complete') {
        $jobId = filter_input(INPUT_POST, 'job_id', FILTER_VALIDATE_INT) ?: 0;
        $result = (string)($_POST['result'] ?? 'failed');
        $printerName = trim((string)($_POST['printer_name'] ?? ''));
        $errorText = substr(trim((string)($_POST['error'] ?? '')), 0, 1000);
        if (!$jobId || !in_array($result, ['printed','failed'], true)) $reply(['ok'=>false,'error'=>'Invalid print completion.'],422);
        $pdo->beginTransaction();
        try {
            $query = $pdo->prepare("SELECT q.*,k.sent_at,o.status order_status FROM ilayas_printer_queue q JOIN ilayas_orders o ON o.id=q.order_id LEFT JOIN ilayas_kitchen_orders k ON k.order_id=q.order_id WHERE q.id=? AND q.status='printing' FOR UPDATE");
            $query->execute([$jobId]); $job=$query->fetch();
            if (!$job) throw new RuntimeException('Print job is no longer active.');
            if ($result === 'printed') {
                $pdo->prepare("UPDATE ilayas_printer_queue SET status='printed',printer_name=?,error_message='',completed_at=NOW() WHERE id=?")
                    ->execute([$printerName ?: $job['printer_name'], $jobId]);
                if ($job['job_kind'] === 'kot') {
                    if ($job['order_status'] === 'Pending') {
                        $pdo->prepare("UPDATE ilayas_orders SET status='Confirmed' WHERE id=? AND status='Pending'")->execute([(int)$job['order_id']]);
                        $pdo->prepare("INSERT INTO ilayas_order_audit(order_id,actor_id,event_key) VALUES(?,?,'status_Confirmed')")
                            ->execute([(int)$job['order_id'],(int)$job['requested_by']]);
                    }
                    if (!$job['sent_at']) {
                        $pdo->prepare("UPDATE ilayas_kitchen_orders SET status='New',sent_at=NOW() WHERE order_id=?")->execute([(int)$job['order_id']]);
                        $pdo->prepare("INSERT INTO ilayas_order_audit(order_id,actor_id,event_key,details) VALUES(?,?,'kot_sent',?)")
                            ->execute([(int)$job['order_id'],(int)$job['requested_by'],json_encode(['printer_name'=>$printerName ?: $job['printer_name'],'remote'=>true],JSON_THROW_ON_ERROR)]);
                    }
                    $event='kot_print';
                } else $event='receipt_print';
                $pdo->prepare('INSERT INTO ilayas_order_audit(order_id,actor_id,event_key,details) VALUES(?,?,?,?)')
                    ->execute([(int)$job['order_id'],(int)$job['requested_by'],$event,json_encode(['printer_name'=>$printerName ?: $job['printer_name'],'remote'=>true],JSON_THROW_ON_ERROR)]);
            } else {
                $pdo->prepare("UPDATE ilayas_printer_queue SET status='failed',error_message=?,completed_at=NOW() WHERE id=?")
                    ->execute([$errorText ?: 'Printer rejected the job.',$jobId]);
            }
            $pdo->commit(); $reply(['ok'=>true]);
        } catch (Throwable $error) { if ($pdo->inTransaction()) $pdo->rollBack(); $reply(['ok'=>false,'error'=>'Could not save print result.'],409); }
    }
    $reply(['ok'=>false,'error'=>'Unknown printer action.'],422);
}

if (!in_array($action, ['enqueue','status'], true)) $reply(['ok'=>false,'error'=>'Printer helper connection was rejected.'],403);
csrf_check();
$user = require_staff(['Waiter']);
if ($action === 'status') {
    $queueId = filter_input(INPUT_POST, 'queue_id', FILTER_VALIDATE_INT) ?: 0;
    $statusQuery = db()->prepare('SELECT status,printer_name,error_message FROM ilayas_printer_queue WHERE id=? AND requested_by=?');
    $statusQuery->execute([$queueId,(int)$user['id']]);
    $queueState = $statusQuery->fetch();
    if (!$queueState) $reply(['ok'=>false,'error'=>'Print request not found.'],404);
    $reply(['ok'=>true,'status'=>$queueState['status'],'printer_name'=>$queueState['printer_name'],'error'=>$queueState['error_message']]);
}
$orderId = filter_input(INPUT_POST, 'order_id', FILTER_VALIDATE_INT) ?: 0;
$kind = (string)($_POST['kind'] ?? '');
if (!$orderId || !in_array($kind, ['kot','receipt'], true)) $reply(['ok'=>false,'error'=>'Invalid order or print type.'],422);
$owned = db()->prepare("SELECT o.id,o.status,o.payment_status,k.sent_at FROM ilayas_orders o JOIN ilayas_kitchen_orders k ON k.order_id=o.id WHERE o.id=? AND o.waiter_id=? AND o.status<>'Cancelled'");
$owned->execute([$orderId,(int)$user['id']]);
if (!$owned->fetch()) $reply(['ok'=>false,'error'=>'This order is not assigned to your waiter account.'],403);
$payload = json_decode((string)($_POST['payload'] ?? ''),true);
if (!is_array($payload) || !is_array($payload['job'] ?? null) || !is_array($payload['job']['lines'] ?? null) || count($payload['job']['lines'])>500) $reply(['ok'=>false,'error'=>'The print ticket is invalid.'],422);
$serialized = json_encode($payload['job'],JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
$logo = (string)($payload['logo_base64'] ?? '');
if (strlen($serialized)>60000 || strlen($logo)>220000) $reply(['ok'=>false,'error'=>'The print ticket is too large.'],413);
$printerSetting=$kind==='kot'?'kitchen_printer_name':'cashier_printer_name';
$insert=db()->prepare("INSERT INTO ilayas_printer_queue(order_id,requested_by,job_kind,printer_name,job_payload,logo_base64,paper_width_mm,status) VALUES(?,?,?,?,?,?,80,'queued')");
$insert->execute([$orderId,(int)$user['id'],$kind,trim(setting($printerSetting)),$serialized,$logo?:null]);
$reply(['ok'=>true,'queue_id'=>(int)db()->lastInsertId(),'message'=>'Sent to the cashier printer queue.']);
