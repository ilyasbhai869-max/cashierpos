<?php
require dirname(__DIR__) . '/includes/bootstrap.php';
if (staff_user()) redirect('/admin/dashboard.php');
$error = '';
try {
    $staffCount = (int)db()->query('SELECT COUNT(*) FROM ilayas_admins')->fetchColumn();
    if ($staffCount === 0) {
        $createAdmin = db()->prepare('INSERT INTO ilayas_admins(username,password_hash,role,force_password_change) VALUES(?,?,?,1)');
        $createAdmin->execute(['admin', password_hash('admin', PASSWORD_DEFAULT), 'Super Admin']);
    }
} catch (Throwable $exception) {
    $error = 'The staff sign-in service is not ready. Contact your administrator.';
}

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST' && $error === '') {
    csrf_check();
    $_SESSION['_login_attempts'] ??= [];
    $_SESSION['_login_attempts'] = array_values(array_filter($_SESSION['_login_attempts'], static fn($attempt) => $attempt > time() - 600));
    if (count($_SESSION['_login_attempts']) >= 8) {
        $error = 'Too many attempts. Wait ten minutes and try again.';
    } else {
        $login = db()->prepare('SELECT * FROM ilayas_admins WHERE LOWER(TRIM(username))=LOWER(?) AND active=1');
        $login->execute([trim((string)($_POST['username'] ?? ''))]);
        $staff = $login->fetch();
        if ($staff && password_verify((string)($_POST['password'] ?? ''), $staff['password_hash'])) {
            session_regenerate_id(true);
            $_SESSION['staff'] = [
                'id' => (int)$staff['id'],
                'username' => $staff['username'],
                'role' => $staff['role'],
                'force_password_change' => (int)$staff['force_password_change'],
            ];
            $_SESSION['_login_attempts'] = [];
            redirect('/admin/dashboard.php');
        }
        $_SESSION['_login_attempts'][] = time();
        $error = 'Sign-in details were not recognized.';
    }
}
?>
<!doctype html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
    <meta name="theme-color" content="#f4f5f7">
    <title>Staff sign in · Agha Pizza</title>
    <link rel="icon" href="/main/assets/images/agha-logo.webp" type="image/webp">
    <link rel="stylesheet" href="/admin/assets/css/dark.css?v=20261116-cashier-premium-v5">
    <style>
        :root{color-scheme:light;--login-bg:#f2f3f5;--login-sheet:#fff;--login-ink:#22242a;--login-muted:#6e737c;--login-line:#e1e3e7;--login-red:#c8172c}
        html[data-theme="dark"]{color-scheme:dark;--login-bg:#111113;--login-sheet:#1b1b1e;--login-ink:#f5f5f6;--login-muted:#aaaab0;--login-line:#333338;--login-red:#d62b40}
        *{box-sizing:border-box}body{display:grid;min-height:100dvh;margin:0;padding:24px;background:var(--login-bg);color:var(--login-ink);font:15px/1.5 system-ui,"Segoe UI",sans-serif}
        .login-screen{display:grid;grid-template-columns:minmax(0,1fr) minmax(340px,440px);align-items:stretch;gap:clamp(24px,6vw,72px);width:min(1060px,100%);margin:auto}
        .login-brand-panel{position:relative;display:flex;min-height:510px;flex-direction:column;justify-content:space-between;overflow:hidden;padding:34px;border-radius:22px;background:linear-gradient(145deg,#891125,#bf1e34 62%,#6c0d20);color:#fff}
        .login-brand{display:flex;align-items:center;gap:12px;font-size:13px;font-weight:850;letter-spacing:.08em}.login-brand img{width:52px;height:52px;object-fit:contain;border-radius:12px;background:#fff;padding:3px}
        .login-brand-copy{position:relative;z-index:1;max-width:480px;margin:auto 0}.login-brand-copy h2{margin:0 0 8px;color:#fff;font-size:clamp(30px,4vw,46px);line-height:1.04;letter-spacing:-.045em}.login-brand-copy p{max-width:360px;margin:0;color:#ffe8ec;font-size:15px}
        .login-brand-food{position:absolute;right:-5%;bottom:5%;width:min(56%,400px);aspect-ratio:1;object-fit:contain;opacity:.94;filter:drop-shadow(0 20px 24px #4e071c55);pointer-events:none}
        .login-location{position:relative;z-index:1;color:#ffe1a2;font-size:11px;font-weight:750;letter-spacing:.12em;text-transform:uppercase}
        .login-card{align-self:center;width:100%;padding:32px;border:1px solid var(--login-line);border-radius:18px;background:var(--login-sheet);color:var(--login-ink);box-shadow:0 18px 55px #171a2210}
        .login-card h1{margin:0 0 5px;color:var(--login-ink);font-size:28px;letter-spacing:-.035em}.login-card>p{margin:0 0 24px;color:var(--login-muted);font-size:13px}
        .login-card form{display:grid;gap:16px}.login-card label{display:grid;gap:6px;color:var(--login-ink);font-size:12px;font-weight:700}.login-card input{width:100%;min-height:47px;padding:11px 13px;border:1px solid var(--login-line);border-radius:9px;background:var(--login-sheet);color:var(--login-ink);font:inherit}.login-card input:focus{border-color:var(--login-red);outline:3px solid color-mix(in srgb,var(--login-red) 18%,transparent)}
        .login-card button{min-height:48px;margin-top:4px;border:0;border-radius:9px;background:var(--login-red);color:#fff;font-size:14px;font-weight:800;transition:filter .16s,transform .16s}.login-card button:hover{filter:brightness(.94);transform:translateY(-1px)}
        .login-error{margin:0 0 16px;padding:11px 12px;border:1px solid #c8172c44;border-radius:9px;background:#c8172c0d;color:#a61428;font-size:13px}.login-help{margin:18px 0 0!important;font-size:12px!important}
        @media(max-width:760px){body{padding:14px}.login-screen{grid-template-columns:1fr;max-width:470px;gap:14px}.login-brand-panel{min-height:215px;padding:18px;border-radius:16px}.login-brand img{width:42px;height:42px}.login-brand-copy{margin:auto 0 10px}.login-brand-copy h2{font-size:27px}.login-brand-copy p{max-width:250px;font-size:12px}.login-brand-food{right:-4%;bottom:0;width:43%;opacity:.82}.login-location{font-size:9px}.login-card{padding:22px;border-radius:15px}.login-card h1{font-size:25px}}
        @media(prefers-reduced-motion:reduce){.login-card button{transition:none}}
    </style>
    <script>try{const saved=localStorage.getItem('agha-admin-theme');document.documentElement.dataset.theme=saved==='dark'?'dark':'light'}catch(e){document.documentElement.dataset.theme='light'}</script>
</head>
<body>
    <main class="login-screen">
        <section class="login-brand-panel" aria-label="Agha Pizza staff portal">
            <div class="login-brand"><img src="/main/assets/images/agha-logo.webp" width="52" height="52" alt="Agha Pizza logo"><span>AGHA PIZZA<br>FOOD CENTRE</span></div>
            <img class="login-brand-food" src="/main/assets/images/hero-pizza.webp" width="420" height="420" alt="Fresh pizza from Agha Pizza" fetchpriority="high">
            <div class="login-brand-copy"><h2>Your restaurant desk.</h2><p>Orders, tables and cashier work for Agha Pizza &amp; Food Centre.</p></div>
            <span class="login-location">Hub Chowki · Main RCD Road</span>
        </section>
        <section class="login-card">
            <h1>Staff sign in</h1>
            <p>Sign in with your Agha Pizza staff account.</p>
            <?php if ($error !== ''): ?><p class="login-error" role="alert"><?=e($error)?></p><?php endif ?>
            <form method="post">
                <input type="hidden" name="_csrf" value="<?=e(csrf())?>">
                <label>Username<input name="username" required autocomplete="username" autofocus></label>
                <label>Password<input type="password" name="password" required autocomplete="current-password"></label>
                <button type="submit">Sign in to Agha POS</button>
            </form>
            <p class="login-help">If you cannot sign in, contact the restaurant administrator.</p>
        </section>
    </main>
</body>
</html>
