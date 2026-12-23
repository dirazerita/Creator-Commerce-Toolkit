<?php
declare(strict_types=1);
require __DIR__ . '/lib.php';

// Admin sederhana. Lewat CLI:
//   php admin.php buat pro 12 "Nama Pembeli" email@contoh.id
//   php admin.php daftar
//   php admin.php nonaktifkan KODE
//   php admin.php reset KODE          (lepas semua perangkat)
// Lewat web: POST JSON {token, action:'buat'|'daftar'|'nonaktifkan'|'reset', ...} dengan header Content-Type: application/json.

function cct_new_code(string $plan): string
{
    $alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    $s = '';
    for ($i = 0; $i < 16; $i++) {
        $s .= $alphabet[random_int(0, strlen($alphabet) - 1)];
    }
    return ($plan === 'studio' ? 'CCTS' : 'CCTP') . '-' . implode('-', str_split($s, 4));
}

function cct_admin(string $action, array $a): array
{
    $db = cct_db();
    switch ($action) {
        case 'buat':
            $plan = ($a['plan'] ?? 'pro') === 'studio' ? 'studio' : 'pro';
            $months = max(1, (int)($a['months'] ?? 12));
            $code = cct_new_code($plan);
            $until = (new DateTimeImmutable('now', new DateTimeZone('UTC')))->modify("+{$months} months")->format('Y-m-d\TH:i:s.000\Z');
            $db->prepare('INSERT INTO licenses(code, plan, max_devices, updates_until, buyer_name, buyer_email, created_at) VALUES(?,?,?,?,?,?,?)')
                ->execute([$code, $plan, $plan === 'studio' ? 3 : 1, $until, $a['name'] ?? null, $a['email'] ?? null, cct_now()]);
            return ['ok' => true, 'code' => $code, 'plan' => $plan, 'updatesUntil' => $until];
        case 'daftar':
            $rows = $db->query('SELECT l.*, (SELECT COUNT(*) FROM activations a WHERE a.code = l.code AND a.active = 1) AS perangkat_aktif FROM licenses l ORDER BY created_at DESC LIMIT 500')->fetchAll();
            return ['ok' => true, 'licenses' => $rows];
        case 'nonaktifkan':
            $db->prepare("UPDATE licenses SET status = 'nonaktif' WHERE code = ?")->execute([strtoupper((string)($a['code'] ?? ''))]);
            return ['ok' => true];
        case 'perpanjang':
            $months = max(1, (int)($a['months'] ?? 12));
            $st = $db->prepare('SELECT updates_until FROM licenses WHERE code = ?');
            $st->execute([strtoupper((string)($a['code'] ?? ''))]);
            $cur = $st->fetchColumn();
            if (!$cur) return ['ok' => false, 'error' => 'Kode tidak ditemukan'];
            $base = max(time(), strtotime((string)$cur));
            $until = gmdate('Y-m-d\TH:i:s.000\Z', strtotime("+{$months} months", $base));
            $db->prepare('UPDATE licenses SET updates_until = ? WHERE code = ?')->execute([$until, strtoupper((string)$a['code'])]);
            return ['ok' => true, 'updatesUntil' => $until];
        case 'reset':
            $db->prepare("UPDATE activations SET active = 0, released_at = ?, release_reason = 'reset admin' WHERE code = ? AND active = 1")->execute([cct_now(), strtoupper((string)($a['code'] ?? ''))]);
            return ['ok' => true];
    }
    return ['ok' => false, 'error' => 'Aksi tidak dikenal'];
}

if (PHP_SAPI === 'cli') {
    $argv = $_SERVER['argv'];
    $action = $argv[1] ?? '';
    $args = match ($action) {
        'buat' => ['plan' => $argv[2] ?? 'pro', 'months' => $argv[3] ?? 12, 'name' => $argv[4] ?? null, 'email' => $argv[5] ?? null],
        'perpanjang' => ['code' => $argv[2] ?? '', 'months' => $argv[3] ?? 12],
        default => ['code' => $argv[2] ?? ''],
    };
    echo json_encode(cct_admin($action, $args), JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), PHP_EOL;
    exit;
}

$in = cct_input();
$token = (string)(cct_config()['admin_token'] ?? '');
if (strlen($token) < 24 || !hash_equals($token, (string)($in['token'] ?? ''))) {
    cct_json(['ok' => false, 'error' => 'Tidak diizinkan.'], 403);
}
cct_json(cct_admin((string)($in['action'] ?? ''), $in));
