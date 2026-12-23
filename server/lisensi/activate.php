<?php
declare(strict_types=1);
require __DIR__ . '/lib.php';

// POST {code, deviceId, deviceName?, appVersion?, transfer?} -> {ok:true, token} | {ok:false, error}
$in = cct_input();
cct_rate_limit();
$code = cct_clean_code($in['code'] ?? '');
$device = cct_clean_device($in['deviceId'] ?? '');
$name = mb_substr(trim((string)($in['deviceName'] ?? '')), 0, 60);
$version = mb_substr(trim((string)($in['appVersion'] ?? '')), 0, 20);
$transfer = !empty($in['transfer']);

$db = cct_db();
$lic = cct_find_license($code);
$db->beginTransaction();

$st = $db->prepare('SELECT * FROM activations WHERE code = ? AND device_id = ? AND active = 1');
$st->execute([$code, $device]);
$existing = $st->fetch();

if ($existing) {
    $db->prepare('UPDATE activations SET last_seen = ?, app_version = ?, device_name = ? WHERE id = ?')->execute([cct_now(), $version, $name, $existing['id']]);
} else {
    $st = $db->prepare('SELECT * FROM activations WHERE code = ? AND active = 1 ORDER BY last_seen ASC');
    $st->execute([$code]);
    $active = $st->fetchAll();
    if (count($active) >= (int)$lic['max_devices']) {
        if (!$transfer) {
            $db->rollBack();
            cct_json(['ok' => false, 'error' => 'Lisensi sudah dipakai di ' . count($active) . ' PC (batas paket ' . $lic['max_devices'] . '). Lepaskan dari PC lama, atau centang "pindah dari PC lama".'], 409);
        }
        $st = $db->prepare("SELECT COUNT(*) FROM activations WHERE code = ? AND release_reason = 'pindah' AND released_at >= ?");
        $st->execute([$code, gmdate('Y-m-d H:i:s', time() - 30 * 86400)]);
        if ((int)$st->fetchColumn() >= (int)(cct_config()['max_transfers_per_30_days'] ?? 3)) {
            $db->rollBack();
            cct_json(['ok' => false, 'error' => 'Batas pindah PC mandiri bulan ini sudah tercapai. Hubungi support.'], 429);
        }
        $oldest = $active[0];
        $db->prepare("UPDATE activations SET active = 0, released_at = ?, release_reason = 'pindah' WHERE id = ?")->execute([cct_now(), $oldest['id']]);
    }
    $db->prepare('INSERT INTO activations(code, device_id, device_name, app_version, activated_at, last_seen, active) VALUES(?,?,?,?,?,?,1)')
        ->execute([$code, $device, $name, $version, cct_now(), cct_now()]);
}
$db->commit();
cct_json(['ok' => true, 'token' => cct_sign_token($lic, $device)]);
