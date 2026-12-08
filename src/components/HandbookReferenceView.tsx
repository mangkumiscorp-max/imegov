import React, { useState } from 'react';
import { Calculator, Radio, ShieldAlert, Shirt } from 'lucide-react';
import { DEPARTMENTS, RANKS, RANK_MAP, SOP_REFERENCE } from '../data/handbookData';
import { RankId } from '../types/hr';

type RefTab = 'ranks' | 'departments' | 'sop' | 'resign';

export const HandbookReferenceView: React.FC = () => {
  const [tab, setTab] = useState<RefTab>('ranks');

  // Resign calculator state (BAB V §5.4)
  const [calcRankId, setCalcRankId] = useState<RankId>('staff_office');
  const [tenureMonths, setTenureMonths] = useState<number>(3);
  const [baseSalary, setBaseSalary] = useState<number>(20000);

  const selectedRank = RANK_MAP[calcRankId];
  const isEarlyResign = tenureMonths < 2;
  const completedThreeMonthBlocks = Math.floor(tenureMonths / 3);
  const severanceEstimate = completedThreeMonthBlocks * Math.round(baseSalary * 1.5);
  const vehicleEligible = tenureMonths >= 6;

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 px-5 py-3 flex flex-wrap items-center gap-1.5">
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
            className={`px-3.5 py-1.5 text-xs font-semibold cursor-pointer ${
              tab === item.id
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'ranks' && (
        <div className="bg-white border border-slate-200 overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                <th className="py-2.5 px-4">No</th>
                <th className="py-2.5 px-3">Jabatan Resmi</th>
                <th className="py-2.5 px-3">Warna Dasi</th>
                <th className="py-2.5 px-3">Akses Brankas</th>
                <th className="py-2.5 px-4">Tugas Pokok (BAB II §2.2)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {RANKS.map((rank) => (
                <tr key={rank.id} className="hover:bg-slate-50/70">
                  <td className="py-3 px-4 font-mono text-slate-500 tabular-nums">
                    {String(rank.level).padStart(2, '0')}
                  </td>
                  <td className="py-3 px-3">
                    <div className="font-semibold text-slate-900">{rank.title}</div>
                    <div className="text-[11px] text-slate-500">{rank.category}</div>
                  </td>
                  <td className="py-3 px-3">
                    <span className="inline-flex items-center gap-2 font-medium text-slate-800">
                      <span
                        className="w-3 h-3 border border-slate-300 shrink-0"
                        style={{ backgroundColor: rank.tieSwatchHex }}
                      />
                      {rank.tieColor}
                    </span>
                  </td>
                  <td className="py-3 px-3 font-mono">
                    {rank.brankasAccess ? 'Ya (Catatan Hitam)' : 'Tidak'}
                  </td>
                  <td className="py-3 px-4 text-slate-600 leading-relaxed max-w-md">
                    {rank.summary}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'departments' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {DEPARTMENTS.map((dept) => (
            <div key={dept.id} className="bg-white border border-slate-200 p-5 space-y-3">
              <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">{dept.name}</h3>
                  <p className="text-xs text-slate-500">
                    {dept.indonesianTitle} · Kode Plat {dept.plateCode}
                  </p>
                </div>
                <span className="font-mono text-xs font-bold text-slate-900 border border-slate-300 px-2 py-1">
                  {dept.preferredCodes.slice(0, 3).join(' / ')}
                </span>
              </div>
              <p className="text-xs text-slate-700 leading-relaxed">{dept.mandate}</p>
              <div className="space-y-1 text-xs">
                <div className="font-semibold text-slate-900">Tugas Inti:</div>
                <ul className="list-disc pl-4 text-slate-600 space-y-0.5">
                  {dept.coreDuties.map((d, i) => (
                    <li key={i}>{d}</li>
                  ))}
                </ul>
              </div>
              <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 p-2.5">
                <strong className="text-slate-900">Kesesuaian DISC:</strong> {dept.discFitRationale}
              </p>
            </div>
          ))}
        </div>
      )}

      {tab === 'sop' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-white border border-slate-200">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center gap-2">
              <Radio className="w-4 h-4 text-slate-700" />
              <h3 className="text-sm font-semibold text-slate-900">
                Frekuensi Radio Resmi (BAB IV §4.2)
              </h3>
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {SOP_REFERENCE.radioChannels.map((r) => (
                <div key={r.channel} className="px-5 py-3 flex items-start gap-4">
                  <span className="font-mono font-bold text-slate-900 w-10 shrink-0 tabular-nums">
                    CH {r.channel}
                  </span>
                  <div>
                    <div className="font-semibold text-slate-900">{r.label}</div>
                    <div className="text-slate-600 mt-0.5">{r.scope}</div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="bg-white border border-slate-200">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-red-600" />
              <h3 className="text-sm font-semibold text-slate-900">
                Protokol Panic Button (BAB IV §4.7)
              </h3>
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {SOP_REFERENCE.panicButtons.map((p) => (
                <div key={p.code} className="px-5 py-3 space-y-1">
                  <div className="font-mono font-bold text-slate-900">
                    {p.code} — <span className="font-sans font-semibold">{p.severity}</span>
                  </div>
                  <p className="text-slate-600 leading-relaxed">{p.action}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="bg-white border border-slate-200">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center gap-2">
              <Shirt className="w-4 h-4 text-slate-700" />
              <h3 className="text-sm font-semibold text-slate-900">
                Jadwal Pakaian Dinas Harian (BAB IV §4.3)
              </h3>
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {SOP_REFERENCE.dressCodes.map((d) => (
                <div key={d.days} className="px-5 py-3 space-y-0.5">
                  <div className="font-semibold text-slate-900">
                    {d.days} · {d.attire}
                  </div>
                  <p className="text-slate-600">{d.rule}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="bg-white border border-slate-200">
            <div className="px-5 py-3.5 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900">
                Klasifikasi Pelanggaran Kode Etik (BAB III)
              </h3>
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {SOP_REFERENCE.ethicsThresholds.map((e) => (
                <div key={e.category} className="px-5 py-3 space-y-0.5">
                  <div className="font-semibold text-slate-900">
                    Pelanggaran {e.category} ·{' '}
                    <span className="font-mono">{e.points}</span>
                  </div>
                  <p className="text-slate-600">{e.consequence}</p>
                </div>
              ))}
              <div className="px-5 py-3 bg-slate-50 text-slate-700">
                <strong>Pasal 4 Pemutihan:</strong> Poin pelanggaran dapat diputihkan apabila pegawai menuntaskan misi atau tugas khusus atasan dan memperoleh Apresiasi.
              </div>
            </div>
          </section>
        </div>
      )}

      {tab === 'resign' && (
        <div className="bg-white border border-slate-200 p-6 max-w-3xl space-y-6">
          <div className="flex items-start gap-3">
            <Calculator className="w-5 h-5 text-slate-700 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Kalkulator Prosedur Pengunduran Diri, Denda &amp; Pesangon (BAB V §5.4)
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Hitung masa pemberitahuan (notice period), bebas denda (&ge;2 bulan), pesangon 1.5x per 3 bulan masa dinas, serta hak hibah kendaraan dinas (&ge;6 bulan).
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1.5">Jabatan Terakhir</label>
              <select
                value={calcRankId}
                onChange={(e) => setCalcRankId(e.target.value as RankId)}
                className="w-full px-3 py-2 border border-slate-300 bg-white text-sm text-slate-900"
              >
                {[...RANKS].reverse().map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1.5">
                Lama Masa Dinas (Bulan)
              </label>
              <input
                type="number"
                min={0}
                max={120}
                step={0.5}
                value={tenureMonths}
                onChange={(e) => setTenureMonths(Number(e.target.value))}
                className="w-full px-3 py-2 border border-slate-300 font-mono text-sm text-slate-900"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1.5">
                Gaji Pokok Acuan ($)
              </label>
              <input
                type="number"
                min={0}
                step={1000}
                value={baseSalary}
                onChange={(e) => setBaseSalary(Number(e.target.value))}
                className="w-full px-3 py-2 border border-slate-300 font-mono text-sm text-slate-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-slate-200 pt-5 text-xs">
            <div className="border border-slate-200 p-4 space-y-1">
              <div className="text-slate-500">Wajib Pemberitahuan (Notice Period)</div>
              <div className="text-base font-bold text-slate-900">{selectedRank.resignNotice}</div>
            </div>

            <div className="border border-slate-200 p-4 space-y-1">
              <div className="text-slate-500">Status Denda Resign Dini</div>
              <div
                className={`text-base font-bold ${
                  isEarlyResign ? 'text-red-700' : 'text-emerald-700'
                }`}
              >
                {isEarlyResign
                  ? `Dikenakan denda: ${selectedRank.earlyResignFine}`
                  : 'Bebas Denda (Masa dinas ≥ 2 bulan)'}
              </div>
            </div>

            <div className="border border-slate-200 p-4 space-y-1">
              <div className="text-slate-500">Estimasi Pesangon (1.5x / 3 Bulan)</div>
              <div className="text-base font-bold font-mono text-slate-900 tabular-nums">
                ${severanceEstimate.toLocaleString('en-US')} ({completedThreeMonthBlocks} siklus)
              </div>
            </div>

            <div className="border border-slate-200 p-4 space-y-1">
              <div className="text-slate-500">Hak Kepemilikan Kendaraan Dinas</div>
              <div className="text-base font-bold text-slate-900">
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
