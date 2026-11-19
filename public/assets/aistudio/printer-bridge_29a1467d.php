<?php
require dirname(__DIR__, 2) . '/includes/bootstrap.php';
require_staff(['Super Admin', 'Manager']);
$message = '';
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST') {
    csrf_check();
    if (($_POST['action'] ?? '') === 'rotate_token') {
        $token = bin2hex(random_bytes(32));
        db()->prepare('INSERT INTO ilayas_settings(setting_key,setting_value) VALUES(?,?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)')
            ->execute(['cashier_printer_bridge_token', $token]);
        $message = 'New cashier PC connection key created. Download the helper config again on the cashier PC.';
    }
}
$token = setting('cashier_printer_bridge_token');
$domain = trim(setting('domain'));
if ($domain === '') $domain = preg_replace('/[^a-z0-9.:-]/i', '', (string)($_SERVER['HTTP_HOST'] ?? 'agha.pizza'));
if (!preg_match('#^https://#i', $domain)) $domain = preg_replace('#^http://#i', 'https://', $domain);
if (!str_starts_with(strtolower($domain), 'https://')) $domain = 'https://' . ltrim($domain, '/');
$config = json_encode(['server_url' => rtrim($domain, '/'), 'queue_token' => $token], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
ob_start();
?>
<section class="panel"><span class="eyebrow">CASHIER PC · REMOTE PRINT</span><h2>Waiter phone printing</h2><p class="muted">Waiters can send KOTs and customer bills from their phone. The cashier PC helper collects each job and prints it on the saved kitchen or cashier printer.</p>
<?php if ($message !== ''): ?><p class="notice" role="status"><?=e($message)?></p><?php endif ?>
<?php if ($token === ''): ?><p class="notice">Create a connection key, then install the updated helper on the cashier PC.</p><?php else: ?><label class="pos-field">Cashier PC connection key<input id="bridge-token" readonly value="<?=e($token)?>" autocomplete="off"></label><button class="button secondary" type="button" id="copy-bridge-token">Copy key</button><button class="button" type="button" id="download-bridge-config">Download cashier PC config</button><?php endif ?>
<form method="post" class="inline" onsubmit="return confirm('The current cashier PC config will stop working. Create a replacement key?')"><input type="hidden" name="_csrf" value="<?=e(csrf())?>"><input type="hidden" name="action" value="rotate_token"><button class="button danger" type="submit"><?=$token === '' ? 'Create connection key' : 'Replace connection key'?></button></form>
<ol><li>On the cashier PC, install the updated printer helper and keep it running.</li><li>Download its config file here and put it beside <code>start-printer-bridge.bat</code>.</li><li>Keep the PC online and confirm the kitchen and cashier printer names in Restaurant settings.</li><li>Waiter phones can now send KOT or bill jobs to that PC over the internet.</li></ol>
<p class="muted">The connection key gives this helper access to print jobs. Keep it private. Replacing it immediately disconnects the old helper.</p></section>
<?php if ($token !== ''): ?><script>
(()=>{const config=<?=json_encode($config, JSON_UNESCAPED_SLASHES | JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT)?>;document.getElementById('copy-bridge-token')?.addEventListener('click',async e=>{await navigator.clipboard.writeText(document.getElementById('bridge-token').value);e.currentTarget.textContent='Copied'});document.getElementById('download-bridge-config')?.addEventListener('click',()=>{const url=URL.createObjectURL(new Blob([config+'\n'],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='printer-bridge-config.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)})})();
</script><?php endif ?>
<?php staff_shell('Waiter mobile printing', ob_get_clean());
