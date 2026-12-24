export const GOOGLE_APPS_SCRIPT_CODE = `/**
 * ============================================================================
 * DATABASE GOOGLE SHEET — PORTAL SDM & ABSENSI GOVERMENT SAN ANDREAS
 * ============================================================================
 * Cara Pakai:
 * 1. Buka Google Sheet milik Anda (buat baru atau pakai yang sudah ada).
 * 2. Klik menu: Ekstensi (Extensions) -> Apps Script.
 * 3. Hapus semua kode bawaan, lalu TEMPEL (Paste) seluruh script ini.
 * 4. Klik ikon Simpan (Save), lalu klik Terapkan (Deploy) -> Deployment Baru.
 * 5. Pilih Jenis: Aplikasi Web (Web App).
 *    - Jalankan sebagai (Execute as): Saya (Me)
 *    - Yang memiliki akses (Who has access): Siapa saja (Anyone)
 * 6. Klik Terapkan (Deploy), izinkan akses Google sekali saja, lalu SALIN URL Web App (/exec).
 * 7. Tempel URL tersebut ke dalam web Portal Absensi Goverment!
 *    (Tidak perlu login Google di website, cukup tempel link ini saja.)
 * ============================================================================
 */

var TAB_PEGAWAI = 'Pegawai';
var TAB_ABSENSI = 'Absensi_Harian';
var TAB_ASESMEN = 'Asesmen_DISC';
var TAB_AKUN_HR = 'Akun_HR';
var TAB_PENGATURAN = 'Pengaturan';
var TAB_SURAT_IZIN = 'Surat_Izin';
var TAB_DINAS_LUAR = 'Dinas_Luar';
var TAB_LEGACY_IZIN_DINAS = 'Izin_Dinas_Luar';

var HEADERS = {
  Pegawai: [
    'ID Pegawai',
    'NIP',
    'Nama Lengkap',
    'ID Jabatan',
    'ID Divisi',
    'Tanggal Bergabung',
    'Masa Aktif (Hari)',
    'Jam Duty Mingguan',
    'Poin Etik',
    'Status SP',
    'Fit & Proper',
    'Proker (YA/TIDAK)',
    'Rekomendasi HOM',
    'Profil DISC',
    'Skor Kompetensi',
    'Divisi Rekomendasi',
    'Catatan HR',
    'Terakhir Diubah',
    'JSON Tambahan'
  ],
  Absensi_Harian: [
    'ID Log',
    'ID Pegawai',
    'NIP',
    'Nama Lengkap',
    'ID Divisi',
    'ID Jabatan',
    'Tanggal',
    'Jam Masuk (ISO)',
    'Jam Pulang (ISO)',
    'Durasi (Jam)',
    'Status',
    'Metode Tap ID',
    'Ringkasan ID'
  ],
  Asesmen_DISC: [
    'ID Asesmen',
    'ID Pegawai',
    'NIP',
    'Nama Lengkap',
    'Profil DISC',
    'Archetype',
    'D',
    'I',
    'S',
    'C',
    'Pemahaman Dasar',
    'SOP Pelayanan',
    'Etika Disiplin',
    'Pengetahuan Divisi',
    'Skor Akhir',
    'Divisi Rekomendasi',
    'Ringkasan',
    'JSON Lengkap'
  ],
  Akun_HR: [
    'ID Akun',
    'Username',
    'Nama Lengkap',
    'Peran (admin/hr)',
    'Hash Password (scrypt)',
    'Status Aktif (YA/TIDAK)',
    'Terakhir Diubah'
  ],
  Pengaturan: [
    'Kunci',
    'Nilai',
    'Diperbarui'
  ],
  Surat_Izin: [
    'ID Pengajuan',
    'Sumber',
    'Nama Pegawai',
    'Jabatan',
    'Tanggal / Periode',
    'Alasan IC',
    'Alasan OOC',
    'Catatan',
    'Akun Discord',
    'Status',
    'Diputuskan Oleh',
    'Waktu Keputusan',
    'Catatan Keputusan',
    'ID Pesan Discord',
    'Waktu Kirim (ISO)'
  ],
  Dinas_Luar: [
    'ID Pengajuan',
    'Sumber',
    'Nama Pegawai',
    'Jabatan',
    'Tanggal / Periode',
    'Tujuan Lokasi',
    'Tujuan Kunjungan',
    'Catatan',
    'Akun Discord',
    'Status',
    'Diputuskan Oleh',
    'Waktu Keputusan',
    'Catatan Keputusan',
    'ID Pesan Discord',
    'Waktu Kirim (ISO)'
  ]
};

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function ensureTab_(ss, tabName, headerList) {
  var sheet = ss.getSheetByName(tabName);
  if (!sheet) {
    sheet = ss.insertSheet(tabName);
  }
  if (sheet.getLastRow() === 0) {
    var headerRange = sheet.getRange(1, 1, 1, headerList.length);
    headerRange.setValues([headerList]);
    headerRange.setFontWeight('bold');
    headerRange.setBackground('#111113');
    headerRange.setFontColor('#F8F7F4');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function ensureWorkbookTabs_(ss) {
  ensureTab_(ss, TAB_PEGAWAI, HEADERS.Pegawai);
  ensureTab_(ss, TAB_ABSENSI, HEADERS.Absensi_Harian);
  ensureTab_(ss, TAB_ASESMEN, HEADERS.Asesmen_DISC);
  ensureTab_(ss, TAB_AKUN_HR, HEADERS.Akun_HR);
  ensureTab_(ss, TAB_SURAT_IZIN, HEADERS.Surat_Izin);
  ensureTab_(ss, TAB_DINAS_LUAR, HEADERS.Dinas_Luar);
  var settingsSheet = ensureTab_(ss, TAB_PENGATURAN, HEADERS.Pengaturan);
  var settingsMap = readSettingsMap_(settingsSheet);
  if (!settingsMap.session_epoch) {
    upsertSettingRow_(settingsSheet, 'session_epoch', '1');
  }
  if (!settingsMap.auto_pull_enabled) {
    upsertSettingRow_(settingsSheet, 'auto_pull_enabled', 'true');
  }
}

function readSheetRows_(sheet) {
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow === 0 || lastCol === 0) return [];
  return sheet.getRange(1, 1, lastRow, lastCol).getDisplayValues();
}

function readSettingsMap_(sheet) {
  var rows = readSheetRows_(sheet);
  var map = {};
  for (var i = 1; i < rows.length; i++) {
    var key = String(rows[i][0] || '').trim();
    if (key) {
      map[key] = String(rows[i][1] || '');
    }
  }
  return map;
}

function upsertSettingRow_(sheet, key, value) {
  var rows = readSheetRows_(sheet);
  var nowIso = new Date().toISOString();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0] || '').trim() === key) {
      var target = sheet.getRange(i + 1, 1, 1, 3);
      target.setNumberFormat('@');
      target.setValues([[String(key), String(value), nowIso]]);
      return;
    }
  }
  var nextRow = sheet.getLastRow() + 1;
  var newRange = sheet.getRange(nextRow, 1, 1, 3);
  newRange.setNumberFormat('@');
  newRange.setValues([[String(key), String(value), nowIso]]);
}

function writeTextRow_(sheet, rowIndex, values) {
  var range = sheet.getRange(rowIndex, 1, 1, values.length);
  range.setNumberFormat('@');
  var strVals = values.map(function (v) {
    return v === null || v === undefined ? '' : String(v);
  });
  range.setValues([strVals]);
}

function findRowIndexByCol_(sheet, colIndexZeroBased, matchValue) {
  var rows = readSheetRows_(sheet);
  var target = String(matchValue || '').trim();
  if (!target) return -1;
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][colIndexZeroBased] || '').trim() === target) {
      return i + 1; // 1-indexed sheet row
    }
  }
  return -1;
}

function buildSnapshot_(ss) {
  ensureWorkbookTabs_(ss);
  var pegawaiSheet = ss.getSheetByName(TAB_PEGAWAI);
  var absensiSheet = ss.getSheetByName(TAB_ABSENSI);
  var asesmenSheet = ss.getSheetByName(TAB_ASESMEN);
  var akunSheet = ss.getSheetByName(TAB_AKUN_HR);
  var settingSheet = ss.getSheetByName(TAB_PENGATURAN);
  var suratIzinSheet = ss.getSheetByName(TAB_SURAT_IZIN);
  var dinasLuarSheet = ss.getSheetByName(TAB_DINAS_LUAR);
  var legacyIzinSheet = ss.getSheetByName(TAB_LEGACY_IZIN_DINAS);

  return {
    ok: true,
    spreadsheetId: ss.getId(),
    spreadsheetTitle: ss.getName(),
    spreadsheetUrl: ss.getUrl(),
    pegawaiRows: readSheetRows_(pegawaiSheet),
    absensiRows: readSheetRows_(absensiSheet),
    asesmenRows: readSheetRows_(asesmenSheet),
    akunRows: readSheetRows_(akunSheet),
    suratIzinRows: suratIzinSheet ? readSheetRows_(suratIzinSheet) : [],
    dinasLuarRows: dinasLuarSheet ? readSheetRows_(dinasLuarSheet) : [],
    izinRows: legacyIzinSheet ? readSheetRows_(legacyIzinSheet) : [],
    settings: readSettingsMap_(settingSheet),
    fetchedAt: new Date().toISOString()
  };
}

function doGet(e) {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    return jsonOut_(buildSnapshot_(ss));
  } catch (err) {
    return jsonOut_({
      ok: false,
      statusCode: 500,
      error: err && err.message ? err.message : String(err)
    });
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
    var raw = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    var payload = JSON.parse(raw);
    var action = String(payload.action || 'init');
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    ensureWorkbookTabs_(ss);

    if (action === 'init' || action === 'snapshot') {
      return jsonOut_(buildSnapshot_(ss));
    }

    if (action === 'upsertEmployee') {
      var empRow = payload.row;
      if (!Array.isArray(empRow) || empRow.length < 18) {
        return jsonOut_({ ok: false, statusCode: 400, error: 'Baris pegawai tidak valid.' });
      }
      var empSheet = ss.getSheetByName(TAB_PEGAWAI);
      var empId = String(empRow[0] || '').trim();
      var empNip = String(empRow[1] || '').trim().toUpperCase();
      var rows = readSheetRows_(empSheet);
      var existingRowIdx = -1;
      for (var i = 1; i < rows.length; i++) {
        var rId = String(rows[i][0] || '').trim();
        var rNip = String(rows[i][1] || '').trim().toUpperCase();
        if (rNip === empNip && rId !== empId) {
          return jsonOut_({
            ok: false,
            statusCode: 409,
            error: 'NIP ' + empNip + ' sudah terdaftar pada pegawai lain.'
          });
        }
        if (rId === empId) {
          existingRowIdx = i + 1;
        }
      }
      if (payload.mode === 'create' && existingRowIdx !== -1) {
        return jsonOut_({
          ok: false,
          statusCode: 409,
          error: 'ID pegawai sudah terdaftar.'
        });
      }
      if (payload.mode === 'update' && existingRowIdx === -1) {
        return jsonOut_({
          ok: false,
          statusCode: 404,
          error: 'Data pegawai tidak ditemukan di Google Sheet.'
        });
      }
      var writeIdx = existingRowIdx !== -1 ? existingRowIdx : empSheet.getLastRow() + 1;
      writeTextRow_(empSheet, writeIdx, empRow);
      return jsonOut_({ ok: true, snapshot: buildSnapshot_(ss) });
    }

    if (action === 'deleteEmployee') {
      var targetId = String(payload.employeeId || '').trim();
      if (!targetId) {
        return jsonOut_({ ok: false, statusCode: 400, error: 'ID pegawai wajib diisi.' });
      }
      var empSheetDel = ss.getSheetByName(TAB_PEGAWAI);
      var rowIdx = findRowIndexByCol_(empSheetDel, 0, targetId);
      if (rowIdx !== -1) {
        empSheetDel.deleteRow(rowIdx);
      }
      // Bersihkan absensi & asesmen terkait pegawai tersebut
      var absSheetDel = ss.getSheetByName(TAB_ABSENSI);
      var absRows = readSheetRows_(absSheetDel);
      for (var a = absRows.length - 1; a >= 1; a--) {
        if (String(absRows[a][1] || '').trim() === targetId) {
          absSheetDel.deleteRow(a + 1);
        }
      }
      var asSheetDel = ss.getSheetByName(TAB_ASESMEN);
      var asRows = readSheetRows_(asSheetDel);
      for (var s = asRows.length - 1; s >= 1; s--) {
        if (String(asRows[s][1] || '').trim() === targetId) {
          asSheetDel.deleteRow(s + 1);
        }
      }
      return jsonOut_({ ok: true, snapshot: buildSnapshot_(ss) });
    }

    if (action === 'batchUpsertEmployees') {
      var empRows = Array.isArray(payload.rows) ? payload.rows : [];
      var batchSheet = ss.getSheetByName(TAB_PEGAWAI);
      var existing = readSheetRows_(batchSheet);
      var colWidth = HEADERS.Pegawai.length;
      var dataRows = [];
      var idToIdx = {};
      var nipToIdx = {};
      for (var b = 1; b < existing.length; b++) {
        var normExisting = [];
        for (var ec = 0; ec < colWidth; ec++) {
          normExisting.push(existing[b][ec] === undefined || existing[b][ec] === null ? '' : String(existing[b][ec]));
        }
        var dataIdx = dataRows.length;
        dataRows.push(normExisting);
        var bId = String(normExisting[0] || '').trim();
        var bNip = String(normExisting[1] || '').trim().toUpperCase();
        if (bId) idToIdx[bId] = dataIdx;
        if (bNip) nipToIdx[bNip] = dataIdx;
      }
      var writtenCount = 0;
      for (var k = 0; k < empRows.length; k++) {
        var row = empRows[k];
        if (!Array.isArray(row) || row.length < 18) continue;
        var normRow = [];
        for (var rc = 0; rc < colWidth; rc++) {
          normRow.push(row[rc] === undefined || row[rc] === null ? '' : String(row[rc]));
        }
        var rowId = String(normRow[0] || '').trim();
        var rowNip = String(normRow[1] || '').trim().toUpperCase();
        var targetIdx = idToIdx[rowId];
        if (targetIdx === undefined && rowNip && nipToIdx[rowNip] !== undefined) {
          targetIdx = nipToIdx[rowNip];
        }
        if (targetIdx !== undefined) {
          dataRows[targetIdx] = normRow;
          if (rowId) idToIdx[rowId] = targetIdx;
          if (rowNip) nipToIdx[rowNip] = targetIdx;
        } else {
          var newIdx = dataRows.length;
          dataRows.push(normRow);
          if (rowId) idToIdx[rowId] = newIdx;
          if (rowNip) nipToIdx[rowNip] = newIdx;
        }
        writtenCount++;
      }
      if (dataRows.length > 0) {
        var bulkRange = batchSheet.getRange(2, 1, dataRows.length, colWidth);
        bulkRange.setNumberFormat('@');
        bulkRange.setValues(dataRows);
      }
      return jsonOut_({ ok: true, count: writtenCount, snapshot: buildSnapshot_(ss) });
    }

    if (action === 'clockIn') {
      var logRow = payload.row;
      if (!Array.isArray(logRow) || logRow.length < 13) {
        return jsonOut_({ ok: false, statusCode: 400, error: 'Data absensi tidak valid.' });
      }
      var ciEmpId = String(logRow[1] || '').trim();
      var ciEmpSheet = ss.getSheetByName(TAB_PEGAWAI);
      var ciEmpIdx = findRowIndexByCol_(ciEmpSheet, 0, ciEmpId);
      if (ciEmpIdx === -1) {
        return jsonOut_({ ok: false, statusCode: 404, error: 'Data pegawai tidak ditemukan.' });
      }
      var empData = ciEmpSheet.getRange(ciEmpIdx, 1, 1, 6).getDisplayValues()[0];
      var absSheet = ss.getSheetByName(TAB_ABSENSI);
      var absRowsCi = readSheetRows_(absSheet);
      for (var ci = 1; ci < absRowsCi.length; ci++) {
        if (
          String(absRowsCi[ci][1] || '').trim() === ciEmpId &&
          String(absRowsCi[ci][10] || '').trim().toUpperCase() === 'SEDANG BERTUGAS'
        ) {
          return jsonOut_({
            ok: false,
            statusCode: 409,
            error: empData[2] + ' saat ini masih berstatus Sedang Bertugas.'
          });
        }
      }
      // Sinkronkan NIP, Nama, Divisi, Jabatan terbaru dari tab Pegawai
      logRow[2] = empData[1];
      logRow[3] = empData[2];
      logRow[4] = empData[4];
      logRow[5] = empData[3];

      absSheet.insertRowAfter(1);
      writeTextRow_(absSheet, 2, logRow);
      return jsonOut_({ ok: true, row: logRow, snapshot: buildSnapshot_(ss) });
    }

    if (action === 'clockOut') {
      var coEmpId = String(payload.employeeId || '').trim();
      var coLogId = String(payload.logId || '').trim();
      var clockOutIso = String(payload.clockOutIso || new Date().toISOString());
      var coAbsSheet = ss.getSheetByName(TAB_ABSENSI);
      var coRows = readSheetRows_(coAbsSheet);
      var targetRow = -1;
      for (var co = 1; co < coRows.length; co++) {
        var rLogId = String(coRows[co][0] || '').trim();
        var rEmpId = String(coRows[co][1] || '').trim();
        var rStatus = String(coRows[co][10] || '').trim().toUpperCase();
        if (coLogId && rLogId === coLogId && rEmpId === coEmpId && rStatus === 'SEDANG BERTUGAS') {
          targetRow = co + 1;
          break;
        }
        if (!coLogId && rEmpId === coEmpId && rStatus === 'SEDANG BERTUGAS') {
          targetRow = co + 1;
          break;
        }
      }
      if (targetRow === -1) {
        return jsonOut_({
          ok: false,
          statusCode: 404,
          error: 'Sesi tugas aktif tidak ditemukan atau sudah selesai.'
        });
      }
      var activeVals = coAbsSheet.getRange(targetRow, 1, 1, 13).getDisplayValues()[0];
      var inMs = new Date(activeVals[7]).getTime();
      var outMs = new Date(clockOutIso).getTime();
      var dur = Math.max(0.01, Number(((outMs - inMs) / 3600000).toFixed(2)));
      if (isNaN(dur)) dur = 0.01;

      activeVals[8] = clockOutIso;
      activeVals[9] = dur.toFixed(2);
      activeVals[10] = 'SELESAI';
      writeTextRow_(coAbsSheet, targetRow, activeVals);

      // Tambah Jam Duty Mingguan di tab Pegawai
      var coEmpSheet = ss.getSheetByName(TAB_PEGAWAI);
      var coEmpIdx = findRowIndexByCol_(coEmpSheet, 0, coEmpId);
      var nextWeeklyHours = dur;
      if (coEmpIdx !== -1) {
        var empFullRow = coEmpSheet.getRange(coEmpIdx, 1, 1, 19).getDisplayValues()[0];
        var prevHours = parseFloat(String(empFullRow[7] || '0').replace(',', '.')) || 0;
        nextWeeklyHours = Number((prevHours + dur).toFixed(2));
        empFullRow[7] = nextWeeklyHours.toFixed(2);
        empFullRow[17] = new Date().toISOString();
        writeTextRow_(coEmpSheet, coEmpIdx, empFullRow);
      }

      return jsonOut_({
        ok: true,
        row: activeVals,
        weeklyDutyHours: nextWeeklyHours,
        snapshot: buildSnapshot_(ss)
      });
    }

    if (action === 'saveAssessment') {
      var empRowAs = payload.employeeRow;
      var asRow = payload.assessmentRow;
      if (!Array.isArray(asRow) || asRow.length < 17) {
        return jsonOut_({ ok: false, statusCode: 400, error: 'Data asesmen tidak lengkap.' });
      }
      if (Array.isArray(empRowAs) && empRowAs.length >= 18) {
        var asEmpSheet = ss.getSheetByName(TAB_PEGAWAI);
        var asEmpId = String(empRowAs[0] || '').trim();
        var asEmpNip = String(empRowAs[1] || '').trim().toUpperCase();
        var asEmpRows = readSheetRows_(asEmpSheet);
        var foundEmpIdx = -1;
        for (var ae = 1; ae < asEmpRows.length; ae++) {
          var eId = String(asEmpRows[ae][0] || '').trim();
          var eNip = String(asEmpRows[ae][1] || '').trim().toUpperCase();
          if (eNip === asEmpNip && eId !== asEmpId) {
            return jsonOut_({
              ok: false,
              statusCode: 409,
              error: 'NIP ' + asEmpNip + ' sudah terdaftar di pegawai lain.'
            });
          }
          if (eId === asEmpId) {
            foundEmpIdx = ae + 1;
          }
        }
        var targetEmpIdx = foundEmpIdx !== -1 ? foundEmpIdx : asEmpSheet.getLastRow() + 1;
        writeTextRow_(asEmpSheet, targetEmpIdx, empRowAs);
      }
      var asSheet = ss.getSheetByName(TAB_ASESMEN);
      var asId = String(asRow[0] || '').trim();
      var foundAsIdx = findRowIndexByCol_(asSheet, 0, asId);
      if (foundAsIdx !== -1) {
        writeTextRow_(asSheet, foundAsIdx, asRow);
      } else {
        asSheet.insertRowAfter(1);
        writeTextRow_(asSheet, 2, asRow);
      }
      return jsonOut_({ ok: true, snapshot: buildSnapshot_(ss) });
    }

    if (action === 'upsertHrAccount') {
      var accRow = payload.row;
      if (!Array.isArray(accRow) || accRow.length < 7) {
        return jsonOut_({ ok: false, statusCode: 400, error: 'Data akun HR tidak valid.' });
      }
      var accSheet = ss.getSheetByName(TAB_AKUN_HR);
      var accId = String(accRow[0] || '').trim();
      var accUser = String(accRow[1] || '').trim().toLowerCase();
      var accRows = readSheetRows_(accSheet);
      var matchIdx = -1;
      for (var ar = 1; ar < accRows.length; ar++) {
        var rowAccId = String(accRows[ar][0] || '').trim();
        var rowAccUser = String(accRows[ar][1] || '').trim().toLowerCase();
        if (rowAccId === accId || rowAccUser === accUser) {
          matchIdx = ar + 1;
          accRow[0] = rowAccId || accId;
          break;
        }
      }
      var writeAccIdx = matchIdx !== -1 ? matchIdx : accSheet.getLastRow() + 1;
      writeTextRow_(accSheet, writeAccIdx, accRow);
      return jsonOut_({ ok: true, snapshot: buildSnapshot_(ss) });
    }

    if (action === 'toggleHrAccount') {
      var tgId = String(payload.accountId || '').trim();
      var tgActive = Boolean(payload.active);
      var tgSheet = ss.getSheetByName(TAB_AKUN_HR);
      var tgIdx = findRowIndexByCol_(tgSheet, 0, tgId);
      if (tgIdx === -1) {
        return jsonOut_({ ok: false, statusCode: 404, error: 'Akun HR tidak ditemukan.' });
      }
      var tgRow = tgSheet.getRange(tgIdx, 1, 1, 7).getDisplayValues()[0];
      tgRow[5] = tgActive ? 'YA' : 'TIDAK';
      tgRow[6] = new Date().toISOString();
      writeTextRow_(tgSheet, tgIdx, tgRow);
      return jsonOut_({ ok: true, row: tgRow, snapshot: buildSnapshot_(ss) });
    }

    if (action === 'deleteHrAccount') {
      var delAccId = String(payload.accountId || '').trim();
      var delAccSheet = ss.getSheetByName(TAB_AKUN_HR);
      var delAccIdx = findRowIndexByCol_(delAccSheet, 0, delAccId);
      if (delAccIdx !== -1) {
        delAccSheet.deleteRow(delAccIdx);
      }
      return jsonOut_({ ok: true, snapshot: buildSnapshot_(ss) });
    }

    if (action === 'setSetting') {
      var setKey = String(payload.key || '').trim();
      var setVal = String(payload.value || '');
      if (!setKey) {
        return jsonOut_({ ok: false, statusCode: 400, error: 'Kunci pengaturan wajib diisi.' });
      }
      upsertSettingRow_(ss.getSheetByName(TAB_PENGATURAN), setKey, setVal);
      return jsonOut_({ ok: true, snapshot: buildSnapshot_(ss) });
    }

    if (action === 'upsertLeaveRequest') {
      var lrRow = payload.row;
      if (!Array.isArray(lrRow) || lrRow.length < 15) {
        return jsonOut_({ ok: false, statusCode: 400, error: 'Data izin/dinas luar tidak valid.' });
      }
      var targetTab = payload.targetTab === TAB_DINAS_LUAR ? TAB_DINAS_LUAR : TAB_SURAT_IZIN;
      var targetHdr = targetTab === TAB_DINAS_LUAR ? HEADERS.Dinas_Luar : HEADERS.Surat_Izin;
      var lrSheet = ensureTab_(ss, targetTab, targetHdr);
      var lrId = String(lrRow[0] || '').trim();
      var lrMsgId = String(lrRow[13] || '').trim();
      var lrRows = readSheetRows_(lrSheet);
      var lrMatchIdx = -1;
      for (var li = 1; li < lrRows.length; li++) {
        var rId = String(lrRows[li][0] || '').trim();
        var rMsg = String(lrRows[li][13] || '').trim();
        if (rId === lrId || (lrMsgId && rMsg === lrMsgId)) {
          lrMatchIdx = li + 1;
          break;
        }
      }
      if (lrMatchIdx !== -1) {
        writeTextRow_(lrSheet, lrMatchIdx, lrRow.slice(0, targetHdr.length));
      } else {
        lrSheet.insertRowAfter(1);
        writeTextRow_(lrSheet, 2, lrRow.slice(0, targetHdr.length));
      }
      return jsonOut_({ ok: true, targetTab: targetTab, snapshot: buildSnapshot_(ss) });
    }

    if (action === 'replaceLeaveRequests') {
      var writeOneTable_ = function(tabName, header, rowList) {
        var sh = ensureTab_(ss, tabName, header);
        sh.clearContents();
        var values = [header];
        for (var j = 0; j < rowList.length; j++) {
          var item = rowList[j];
          if (!Array.isArray(item)) continue;
          var pad = [];
          for (var c = 0; c < header.length; c++) {
            var cell = item[c];
            pad.push(cell === null || cell === undefined ? '' : String(cell));
          }
          values.push(pad);
        }
        var rg = sh.getRange(1, 1, values.length, header.length);
        rg.setNumberFormat('@');
        rg.setValues(values);
        var hd = sh.getRange(1, 1, 1, header.length);
        hd.setFontWeight('bold');
        hd.setBackground('#111113');
        hd.setFontColor('#F8F7F4');
        sh.setFrozenRows(1);
      };

      var izinArr = Array.isArray(payload.suratIzinRows) ? payload.suratIzinRows : null;
      var dinasArr = Array.isArray(payload.dinasLuarRows) ? payload.dinasLuarRows : null;
      var totalCount = 0;

      if (izinArr !== null) {
        writeOneTable_(TAB_SURAT_IZIN, HEADERS.Surat_Izin, izinArr);
        totalCount += izinArr.length;
      }
      if (dinasArr !== null) {
        writeOneTable_(TAB_DINAS_LUAR, HEADERS.Dinas_Luar, dinasArr);
        totalCount += dinasArr.length;
      }

      return jsonOut_({ ok: true, count: totalCount, snapshot: buildSnapshot_(ss) });
    }

    if (action === 'rotateSessionEpoch') {
      var setSheet = ss.getSheetByName(TAB_PENGATURAN);
      var sMap = readSettingsMap_(setSheet);
      var currentEpoch = parseInt(String(sMap.session_epoch || '1'), 10);
      if (isNaN(currentEpoch)) currentEpoch = 1;
      var nextEpoch = String(currentEpoch + 1);
      upsertSettingRow_(setSheet, 'session_epoch', nextEpoch);
      return jsonOut_({ ok: true, sessionEpoch: nextEpoch, snapshot: buildSnapshot_(ss) });
    }

    if (action === 'replaceAll') {
      var tables = [
        { name: TAB_PEGAWAI, header: HEADERS.Pegawai, rows: payload.pegawaiRows },
        { name: TAB_ABSENSI, header: HEADERS.Absensi_Harian, rows: payload.absensiRows },
        { name: TAB_ASESMEN, header: HEADERS.Asesmen_DISC, rows: payload.asesmenRows },
        { name: TAB_SURAT_IZIN, header: HEADERS.Surat_Izin, rows: payload.suratIzinRows },
        { name: TAB_DINAS_LUAR, header: HEADERS.Dinas_Luar, rows: payload.dinasLuarRows },
        { name: TAB_AKUN_HR, header: HEADERS.Akun_HR, rows: payload.akunRows }
      ];
      for (var t = 0; t < tables.length; t++) {
        var tbl = tables[t];
        if (!Array.isArray(tbl.rows)) continue;
        var sh = ensureTab_(ss, tbl.name, tbl.header);
        sh.clearContents();
        var allValues = [tbl.header];
        for (var r = 0; r < tbl.rows.length; r++) {
          var rowVals = tbl.rows[r];
          if (!Array.isArray(rowVals)) continue;
          var padded = [];
          for (var c = 0; c < tbl.header.length; c++) {
            var cell = rowVals[c];
            padded.push(cell === null || cell === undefined ? '' : String(cell));
          }
          allValues.push(padded);
        }
        var targetRange = sh.getRange(1, 1, allValues.length, tbl.header.length);
        targetRange.setNumberFormat('@');
        targetRange.setValues(allValues);
        var hdrRange = sh.getRange(1, 1, 1, tbl.header.length);
        hdrRange.setFontWeight('bold');
        hdrRange.setBackground('#111113');
        hdrRange.setFontColor('#F8F7F4');
        sh.setFrozenRows(1);
      }
      return jsonOut_({ ok: true, snapshot: buildSnapshot_(ss) });
    }

    return jsonOut_({ ok: false, statusCode: 400, error: 'Aksi tidak dikenal: ' + action });
  } catch (err) {
    return jsonOut_({
      ok: false,
      statusCode: 500,
      error: err && err.message ? err.message : String(err)
    });
  } finally {
    try {
      lock.releaseLock();
    } catch (_e) {}
  }
}
`;
