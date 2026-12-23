<?php
declare(strict_types=1);

if (PHP_SAPI !== 'cli' && realpath($_SERVER['SCRIPT_FILENAME'] ?? '') === __FILE__) {
    http_response_code(404);
    exit;
}

// Pustaka server lisensi Creator Commerce Toolkit (PHP 8, PDO SQLite, libsodium bawaan PHP).

function cct_config(): array
{
    static $cfg = null;
    if ($cfg === null) {
        $file = getenv('CCT_LICENSE_CONFIG') ?: __DIR__ . '/config.local.php';
        if (!is_file($file)) {
            cct_json(['ok' => false, 'error' => 'Server lisensi belum dikonfigurasi.'], 500);
        }
        $cfg = require $file;
    }
    return $cfg;
}

function cct_db(): PDO
{
    static $pdo = null;
    if ($pdo === null) {
        $path = cct_config()['db_path'];
        if (!is_dir(dirname($path))) {
            mkdir(dirname($path), 0700, true);
        }
        $pdo = new PDO('sqlite:' . $path, null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
        $pdo->exec('PRAGMA journal_mode=WAL');
        $pdo->exec("CREATE TABLE IF NOT EXISTS licenses (
            code TEXT PRIMARY KEY, plan TEXT NOT NULL CHECK(plan IN ('pro','studio')), max_devices INTEGER NOT NULL,
            updates_until TEXT NOT NULL, buyer_name TEXT, buyer_email TEXT, status TEXT NOT NULL DEFAULT 'aktif',
            note TEXT, created_at TEXT NOT NULL)");
        $pdo->exec("CREATE TABLE IF NOT EXISTS activations (
            id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL, device_id TEXT NOT NULL, device_name TEXT,
            app_version TEXT, activated_at TEXT NOT NULL, last_seen TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1,
            released_at TEXT, release_reason TEXT)");
        $pdo->exec('CREATE INDEX IF NOT EXISTS act_code ON activations(code, active)');
        $pdo->exec("CREATE TABLE IF NOT EXISTS hits (ip TEXT NOT NULL, at INTEGER NOT NULL)");
    }
    return $pdo;
}

function cct_json(array $data, int $status = 200): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function cct_input(): array
{
    if (($_SERVER['REQUEST_METHOD'] ?? 'POST') !== 'POST') {
        cct_json(['ok' => false, 'error' => 'Gunakan metode POST.'], 405);
    }
    $raw = file_get_contents(getenv('CCT_TEST_INPUT') ?: 'php://input');
    $data = json_decode((string)$raw, true);
    if (!is_array($data)) {
        cct_json(['ok' => false, 'error' => 'Permintaan tidak valid.'], 400);
    }
    return $data;
}

function cct_rate_limit(): void
{
    $ip = $_SERVER['REMOTE_ADDR'] ?? 'cli';
    $db = cct_db();
    $now = time();
    $db->prepare('DELETE FROM hits WHERE at < ?')->execute([$now - 3600]);
    $st = $db->prepare('SELECT COUNT(*) FROM hits WHERE ip = ?');
    $st->execute([$ip]);
    if ((int)$st->fetchColumn() >= (int)(cct_config()['rate_limit_per_hour'] ?? 30)) {
        cct_json(['ok' => false, 'error' => 'Terlalu banyak percobaan. Coba lagi dalam satu jam.'], 429);
    }
    $db->prepare('INSERT INTO hits(ip, at) VALUES(?, ?)')->execute([$ip, $now]);
}

function cct_b64url(string $bin): string
{
    return rtrim(strtr(base64_encode($bin), '+/', '-_'), '=');
}

function cct_clean_code(mixed $code): string
{
    $c = strtoupper(trim((string)$code));
    if (!preg_match('/^[A-Z0-9-]{8,40}$/', $c)) {
        cct_json(['ok' => false, 'error' => 'Kode lisensi tidak valid.'], 400);
    }
    return $c;
}

function cct_clean_device(mixed $id): string
{
    $d = strtoupper(trim((string)$id));
    if (!preg_match('/^[A-F0-9]{4}(-[A-F0-9]{4}){3}$/', $d)) {
        cct_json(['ok' => false, 'error' => 'ID perangkat tidak valid.'], 400);
    }
    return $d;
}

/** Tanda tangani token dengan format yang sama dengan aplikasi (Ed25519). */
function cct_sign_token(array $license, string $deviceId): string
{
    $secret = base64_decode((string)cct_config()['secret_key_b64'], true);
    if ($secret === false || strlen($secret) !== SODIUM_CRYPTO_SIGN_SECRETKEYBYTES) {
        cct_json(['ok' => false, 'error' => 'Kunci server lisensi belum diatur dengan benar.'], 500);
    }
    $payload = [
        'v' => 1,
        'code' => $license['code'],
        'plan' => $license['plan'],
        'deviceId' => $deviceId,
        'maxDevices' => (int)$license['max_devices'],
        'issuedAt' => gmdate('Y-m-d\TH:i:s.000\Z'),
        'updatesUntil' => $license['updates_until'],
    ];
    if (!empty($license['buyer_name'])) {
        $payload['name'] = $license['buyer_name'];
    }
    $body = cct_b64url(json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
    return $body . '.' . cct_b64url(sodium_crypto_sign_detached($body, $secret));
}

function cct_find_license(string $code): array
{
    $st = cct_db()->prepare('SELECT * FROM licenses WHERE code = ?');
    $st->execute([$code]);
    $lic = $st->fetch();
    if (!$lic) {
        cct_json(['ok' => false, 'error' => 'Kode lisensi tidak ditemukan. Periksa kembali kode Anda.'], 404);
    }
    if ($lic['status'] !== 'aktif') {
        cct_json(['ok' => false, 'error' => 'Lisensi ini tidak aktif. Hubungi support.'], 403);
    }
    return $lic;
}

function cct_now(): string
{
    return gmdate('Y-m-d H:i:s');
}
