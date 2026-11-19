<?php
require dirname(__DIR__, 2) . '/includes/bootstrap.php';
require_staff(['Super Admin', 'Manager', 'Kitchen']);
http_response_code(410);
header('Content-Type: text/plain; charset=utf-8');
exit('Kitchen tickets are print-only. Use the KOT printer queue; order status is handled by the cashier.');
