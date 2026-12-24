import React, { useState } from 'react';
import { Calculator, Loader2, Presentation, Radio, ShieldAlert, Shirt } from 'lucide-react';
import { DEPARTMENTS, RANKS, RANK_MAP, SOP_REFERENCE } from '../data/handbookData';
import { RankId } from '../types/hr';
import { generateAndDownloadPortalPpt } from '../utils/generatePresentationPpt';

type RefTab = 'ranks' | 'departments' | 'sop' | 'resign';

export const HandbookReferenceView: React.FC = () => {
  const [tab, setTab] = useState<RefTab>('ranks');

  // Resign calculator state (BAB V §5.4)
  const [calcRankId, setCalcRankId] = useState<RankId>('staff_office');
  const [tenureMonths, setTenureMonths] = useState<number>(3);
  const [baseSalary, setBaseSalary] = useState<number>(20000);
  const [downloadingPpt, setDownloadingPpt] = useState(false);
  const [pptError, setPptError] = useState<string | null>(null);

  const selectedRank = RANK_MAP[calcRankId];
  const isEarlyResign = tenureMonths < 2;
  const completedThreeMonthBlocks = Math.floor(tenureMonths / 3);
  const severanceEstimate = completedThreeMonthBlocks * Math.round(baseSalary * 1.5);
  const vehicleEligible = tenureMonths >= 6;

  const handleDownloadPpt = async () => {
    setPptError(null);
    setDownloadingPpt(true);
    try {
      await generateAndDownloadPortalPpt();
    } catch (err) {
      setPptError(err instanceof Error ? err.message : 'Gagal membuat file PPT.');
    } finally {
      setDownloadingPpt(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000] px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {[
            { id: 'ranks', label: '15 Jabatan & Dasi' },
            { id: 'departments', label: '7 Divisi & DISC Ideal' },
            { id: 'sop', label: 'SOP Radio, Panic Button & Etika' },
            { id: 'resign', label: 'Kalkulator Resign & Pesangon (§5.4)' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as RefTab)}
              className={`min-h-[44px] px-3.5 py-2 font-mono text-[11px] font-bold uppercase tracking-wider border transition-colors cursor-pointer ${
                tab === item.id
                  ? 'bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white border-[#111113] dark:border-[#ea6c1f]'
                  : 'bg-white dark:bg-[#1E2530] text-[#111113] dark:text-[#F3F1EC] border-[#111113] dark:border-[#3B4659] hover:bg-[#F8F7F4] dark:hover:bg-[#0D1117]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={handleDownloadPpt}
          disabled={downloadingPpt}
          className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 bg-[#d35400] text-white border-2 border-[#111113] dark:border-[#3B4659] font-display uppercase tracking-wider text-xs font-bold hover:bg-[#111113] transition-colors cursor-pointer disabled:opacity-60 shrink-0"
        >
          {downloadingPpt ? <Loader2 className="w-4 h-4 animate-spin" /> : <Presentation className="w-4 h-4" />}
          {downloadingPpt ? 'Menyusun PPT...' : 'Unduh PPT Presentasi (.pptx)'}
        </button>
      </div>

      {pptError && (
        <div className="p-3 bg-red-50 dark:bg-red-950/50 border-2 border-[#b91c1c] dark:border-red-700 font-mono text-xs text-[#991b1b] dark:text-red-300">
          {pptError}
        </div>
      )}

      {tab === 'ranks' && (
        <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000]">
          {/* Mobile Rank Cards */}
          <div className="md:hidden divide-y divide-[#111113]/20 dark:divide-[#3B4659]">
            {RANKS.map((rank) => (
              <div key={rank.id} className="p-4 space-y-2 text-xs">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#d35400] dark:text-[#fb923c]">
                      #{String(rank.level).padStart(2, '0')} · {rank.category}
                    </div>
                    <div className="font-bold text-sm text-[#111113] dark:text-[#F3F1EC] mt-0.5">
                      {rank.title}
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#111113] dark:text-[#F3F1EC] border border-[#111113]/30 dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] px-2 py-1 shrink-0">
                    <span
                      className="w-2.5 h-2.5 border border-[#111113] dark:border-white/40 shrink-0"
                      style={{ backgroundColor: rank.tieSwatchHex }}
                    />
                    {rank.tieColor}
                  </span>
                </div>
                <p className="text-[#111113]/75 dark:text-[#F3F1EC]/75 leading-relaxed">
                  {rank.summary}
                </p>
                <div className="font-mono text-[11px] text-[#111113]/70 dark:text-[#F3F1EC]/70">
                  Akses Brankas:{' '}
                  <strong className="text-[#111113] dark:text-[#F3F1EC]">
                    {rank.brankasAccess ? 'Ya (Catatan Hitam)' : 'Tidak'}
                  </strong>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Rank Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b-2 border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] font-mono text-[10px] font-bold text-[#111113]/75 dark:text-[#F3F1EC]/75 uppercase tracking-[0.12em]">
                  <th className="py-2.5 px-4">No</th>
                  <th className="py-2.5 px-3">Jabatan Resmi</th>
                  <th className="py-2.5 px-3">Warna Dasi</th>
                  <th className="py-2.5 px-3">Akses Brankas</th>
                  <th className="py-2.5 px-4">Tugas Pokok (BAB II §2.2)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#111113]/20 dark:divide-[#3B4659] text-xs">
                {RANKS.map((rank) => (
                  <tr key={rank.id} className="hover:bg-[#F8F7F4]/70 dark:hover:bg-[#1E2530]/60">
                    <td className="py-3 px-4 font-mono font-bold text-[#d35400] dark:text-[#fb923c] tabular-nums">
                      {String(rank.level).padStart(2, '0')}
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-semibold text-[#111113] dark:text-[#F3F1EC]">{rank.title}</div>
                      <div className="font-mono text-[10px] uppercase tracking-wider text-[#111113]/55 dark:text-[#F3F1EC]/55">
                        {rank.category}
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <span className="inline-flex items-center gap-2 font-medium text-[#111113] dark:text-[#F3F1EC]">
                        <span
                          className="w-3 h-3 border border-[#111113] dark:border-white/40 shrink-0"
                          style={{ backgroundColor: rank.tieSwatchHex }}
                        />
                        {rank.tieColor}
                      </span>
                    </td>
                    <td className="py-3 px-3 font-mono font-semibold text-[#111113] dark:text-[#F3F1EC]">
                      {rank.brankasAccess ? 'Ya (Catatan Hitam)' : 'Tidak'}
                    </td>
                    <td className="py-3 px-4 text-[#111113]/75 dark:text-[#F3F1EC]/75 leading-relaxed max-w-md">
                      {rank.summary}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'departments' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {DEPARTMENTS.map((dept) => (
            <div
              key={dept.id}
              className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000] p-4 sm:p-5 space-y-3"
            >
              <div className="flex items-start justify-between gap-3 border-b-2 border-[#111113] dark:border-[#3B4659] pb-3">
                <div>
                  <h3 className="text-base font-bold text-[#111113] dark:text-[#F3F1EC]">{dept.name}</h3>
                  <p className="text-xs text-[#111113]/65 dark:text-[#F3F1EC]/65">
                    {dept.indonesianTitle} · Kode Plat{' '}
                    <span className="font-mono font-bold text-[#111113] dark:text-[#F3F1EC]">{dept.plateCode}</span>
                  </p>
                </div>
                <span className="font-mono text-xs font-bold text-[#d35400] dark:text-[#fb923c] border border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] px-2.5 py-1 shrink-0">
                  {dept.preferredCodes.slice(0, 3).join(' / ')}
                </span>
              </div>
              <p className="text-xs text-[#111113]/80 dark:text-[#F3F1EC]/80 leading-relaxed">{dept.mandate}</p>
              <div className="space-y-1 text-xs">
                <div className="v1-label">Tugas Inti:</div>
                <ul className="list-disc pl-4 text-[#111113]/75 dark:text-[#F3F1EC]/75 space-y-0.5">
                  {dept.coreDuties.map((d, i) => (
                    <li key={i}>{d}</li>
                  ))}
                </ul>
              </div>
              <p className="text-xs text-[#111113]/80 dark:text-[#F3F1EC]/80 bg-[#F8F7F4] dark:bg-[#1E2530] border border-[#111113] dark:border-[#3B4659] p-3">
                <strong className="text-[#111113] dark:text-[#F3F1EC] font-mono uppercase text-[10px]">
                  Kesesuaian DISC:
                </strong>{' '}
                {dept.discFitRationale}
              </p>
            </div>
          ))}
        </div>
      )}

      {tab === 'sop' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000]">
            <div className="px-4 sm:px-5 py-3.5 border-b-2 border-[#111113] dark:border-[#3B4659] flex items-center gap-2">
              <Radio className="w-4 h-4 text-[#d35400] dark:text-[#fb923c]" />
              <h3 className="text-base font-bold text-[#111113] dark:text-[#F3F1EC]">
                Frekuensi Radio Resmi (BAB IV §4.2)
              </h3>
            </div>
            <div className="divide-y divide-[#111113]/20 dark:divide-[#3B4659] text-xs">
              {SOP_REFERENCE.radioChannels.map((r) => (
                <div key={r.channel} className="px-4 sm:px-5 py-3 flex items-start gap-4">
                  <span className="font-mono font-bold text-[#d35400] dark:text-[#fb923c] w-12 shrink-0 tabular-nums">
                    CH {r.channel}
                  </span>
                  <div>
                    <div className="font-bold text-[#111113] dark:text-[#F3F1EC]">{r.label}</div>
                    <div className="text-[#111113]/70 dark:text-[#F3F1EC]/70 mt-0.5">{r.scope}</div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000]">
            <div className="px-4 sm:px-5 py-3.5 border-b-2 border-[#111113] dark:border-[#3B4659] flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-[#b91c1c] dark:text-red-400" />
              <h3 className="text-base font-bold text-[#111113] dark:text-[#F3F1EC]">
                Protokol Panic Button (BAB IV §4.7)
              </h3>
            </div>
            <div className="divide-y divide-[#111113]/20 dark:divide-[#3B4659] text-xs">
              {SOP_REFERENCE.panicButtons.map((p) => (
                <div key={p.code} className="px-4 sm:px-5 py-3 space-y-1">
                  <div className="font-mono font-bold text-[#111113] dark:text-[#F3F1EC]">
                    {p.code} — <span className="font-sans font-bold text-[#b91c1c] dark:text-red-400">{p.severity}</span>
                  </div>
                  <p className="text-[#111113]/75 dark:text-[#F3F1EC]/75 leading-relaxed">{p.action}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000]">
            <div className="px-4 sm:px-5 py-3.5 border-b-2 border-[#111113] dark:border-[#3B4659] flex items-center gap-2">
              <Shirt className="w-4 h-4 text-[#d35400] dark:text-[#fb923c]" />
              <h3 className="text-base font-bold text-[#111113] dark:text-[#F3F1EC]">
                Jadwal Pakaian Dinas Harian (BAB IV §4.3)
              </h3>
            </div>
            <div className="divide-y divide-[#111113]/20 dark:divide-[#3B4659] text-xs">
              {SOP_REFERENCE.dressCodes.map((d) => (
                <div key={d.days} className="px-4 sm:px-5 py-3 space-y-0.5">
                  <div className="font-bold text-[#111113] dark:text-[#F3F1EC]">
                    {d.days} · {d.attire}
                  </div>
                  <p className="text-[#111113]/70 dark:text-[#F3F1EC]/70">{d.rule}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000]">
            <div className="px-4 sm:px-5 py-3.5 border-b-2 border-[#111113] dark:border-[#3B4659]">
              <h3 className="text-base font-bold text-[#111113] dark:text-[#F3F1EC]">
                Klasifikasi Pelanggaran Kode Etik (BAB III)
              </h3>
            </div>
            <div className="divide-y divide-[#111113]/20 dark:divide-[#3B4659] text-xs">
              {SOP_REFERENCE.ethicsThresholds.map((e) => (
                <div key={e.category} className="px-4 sm:px-5 py-3 space-y-0.5">
                  <div className="font-bold text-[#111113] dark:text-[#F3F1EC]">
                    Pelanggaran {e.category} ·{' '}
                    <span className="font-mono text-[#d35400] dark:text-[#fb923c]">{e.points}</span>
                  </div>
                  <p className="text-[#111113]/70 dark:text-[#F3F1EC]/70">{e.consequence}</p>
                </div>
              ))}
              <div className="px-4 sm:px-5 py-3 bg-[#F8F7F4] dark:bg-[#1E2530] text-[#111113]/85 dark:text-[#F3F1EC]/85">
                <strong className="text-[#111113] dark:text-[#F3F1EC] font-mono uppercase text-[11px]">
                  Pasal 4 Pemutihan:
                </strong>{' '}
                Poin pelanggaran dapat diputihkan apabila pegawai menuntaskan misi atau tugas khusus atasan dan memperoleh Apresiasi.
              </div>
            </div>
          </section>
        </div>
      )}

      {tab === 'resign' && (
        <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000] p-4 sm:p-6 max-w-3xl space-y-6">
          <div className="flex items-start gap-3">
            <Calculator className="w-5 h-5 text-[#d35400] dark:text-[#fb923c] shrink-0 mt-0.5" />
            <div>
              <h2 className="text-lg font-bold text-[#111113] dark:text-[#F3F1EC]">
                Kalkulator Prosedur Pengunduran Diri, Denda &amp; Pesangon (BAB V §5.4)
              </h2>
              <p className="text-xs text-[#111113]/70 dark:text-[#F3F1EC]/70 mt-0.5">
                Hitung masa pemberitahuan (notice period), bebas denda (&ge;2 bulan), pesangon 1.5x per 3 bulan masa dinas, serta hak hibah kendaraan dinas (&ge;6 bulan).
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div>
              <label className="block v1-label mb-1.5">Jabatan Terakhir</label>
              <select
                value={calcRankId}
                onChange={(e) => setCalcRankId(e.target.value as RankId)}
                className="w-full min-h-[44px] px-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-xs text-[#111113] dark:text-[#F3F1EC]"
              >
                {RANKS.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block v1-label mb-1.5">Lama Masa Dinas (Bulan)</label>
              <input
                type="number"
                min={0}
                max={120}
                step={0.5}
                value={tenureMonths}
                onChange={(e) => setTenureMonths(Number(e.target.value))}
                className="w-full min-h-[44px] px-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-sm text-[#111113] dark:text-[#F3F1EC]"
              />
            </div>

            <div>
              <label className="block v1-label mb-1.5">Gaji Pokok Acuan ($)</label>
              <input
                type="number"
                min={0}
                step={1000}
                value={baseSalary}
                onChange={(e) => setBaseSalary(Number(e.target.value))}
                className="w-full min-h-[44px] px-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-sm text-[#111113] dark:text-[#F3F1EC]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t-2 border-[#111113] dark:border-[#3B4659] pt-5 text-xs">
            <div className="border border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] p-4 space-y-1">
              <div className="v1-label">Wajib Pemberitahuan (Notice Period)</div>
              <div className="font-display text-lg font-bold text-[#111113] dark:text-[#F3F1EC]">
                {selectedRank.resignNotice}
              </div>
            </div>

            <div className="border border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] p-4 space-y-1">
              <div className="v1-label">Status Denda Resign Dini</div>
              <div
                className={`font-display text-lg font-bold ${
                  isEarlyResign ? 'text-[#b91c1c] dark:text-red-400' : 'text-[#15803d] dark:text-emerald-400'
                }`}
              >
                {isEarlyResign
                  ? `Dikenakan denda: ${selectedRank.earlyResignFine}`
                  : 'Bebas Denda (Masa dinas ≥ 2 bulan)'}
              </div>
            </div>

            <div className="border border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] p-4 space-y-1">
              <div className="v1-label">Estimasi Pesangon (1.5x / 3 Bulan)</div>
              <div className="font-display text-lg font-bold text-[#111113] dark:text-[#F3F1EC] tabular-nums">
                ${severanceEstimate.toLocaleString('en-US')} ({completedThreeMonthBlocks} siklus)
              </div>
            </div>

            <div className="border border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] p-4 space-y-1">
              <div className="v1-label">Hak Kepemilikan Kendaraan Dinas</div>
              <div className="font-display text-lg font-bold text-[#111113] dark:text-[#F3F1EC]">
                {vehicleEligible
                  ? 'Memenuhi Syarat (≥ 6 bulan masa dinas)'
                  : 'Belum Memenuhi Syarat (< 6 bulan)'}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
