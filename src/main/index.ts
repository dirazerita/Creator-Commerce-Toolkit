// Titik masuk main process. Penangkap error dipasang dulu, lalu aplikasi dimuat,
// agar kegagalan memuat modul native (mis. sharp) pada mode smoke test tercatat, bukan menggantung di dialog.
import './early'

void import('./app-main')
