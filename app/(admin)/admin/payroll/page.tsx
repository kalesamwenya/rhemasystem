'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, CirclePlus, Loader2, Pencil, ShieldCheck, Trash2 } from 'lucide-react';
import { confirmWithApp } from '@/components/ui/app-dialogs';
import { api } from '@/lib/api';
import { financeInputClass, localDateString } from '@/components/admin/finance/types';
import PayrollOperations from '@/components/admin/payroll/PayrollOperations';

type PayeBand = {
  threshold: number;
  rate_percent: number;
};

type PayrollSchedule = {
  id: number;
  effective_from: string;
  paye_bands: PayeBand[];
  napsa_employee_percent: string | number;
  napsa_employer_percent: string | number;
  napsa_monthly_ceiling: string | number;
  napsa_basis: 'basic_salary' | 'gross_earnings';
  nhima_employee_percent: string | number;
  nhima_employer_percent: string | number;
  nhima_basis: 'basic_salary' | 'gross_earnings';
  source_reference: string;
  notes: string | null;
  status: 'draft' | 'verified' | 'superseded';
  created_by_admin_id: string;
  verified_by_admin_id: string | null;
  verified_at: string | null;
  created_at: string;
  created_by_name: string | null;
  verified_by_name: string | null;
};

type ScheduleDraft = {
  effective_from: string;
  paye_bands: Array<{ threshold: string; rate_percent: string }>;
  napsa_employee_percent: string;
  napsa_employer_percent: string;
  napsa_monthly_ceiling: string;
  napsa_basis: '' | 'basic_salary' | 'gross_earnings';
  nhima_employee_percent: string;
  nhima_employer_percent: string;
  nhima_basis: '' | 'basic_salary' | 'gross_earnings';
  source_reference: string;
  notes: string;
};

const inputClass = financeInputClass;
const statusStyles: Record<PayrollSchedule['status'], string> = {
  draft: 'bg-amber-50 text-amber-800',
  verified: 'bg-emerald-50 text-emerald-800',
  superseded: 'bg-slate-100 text-slate-600',
};

function blankDraft(): ScheduleDraft {
  return {
    effective_from: localDateString(),
    paye_bands: [{ threshold: '0', rate_percent: '' }],
    napsa_employee_percent: '',
    napsa_employer_percent: '',
    napsa_monthly_ceiling: '',
    napsa_basis: '',
    nhima_employee_percent: '',
    nhima_employer_percent: '',
    nhima_basis: '',
    source_reference: '',
    notes: '',
  };
}

function isScheduleResponse(value: unknown): value is { success: true; data: PayrollSchedule[]; can_verify: boolean } {
  return Boolean(value && typeof value === 'object'
    && (value as { success?: unknown }).success === true
    && Array.isArray((value as { data?: unknown }).data)
    && typeof (value as { can_verify?: unknown }).can_verify === 'boolean');
}

function isMutationResponse(value: unknown): value is { success: true; message?: string } {
  return Boolean(value && typeof value === 'object'
    && (value as { success?: unknown }).success === true);
}

function percentage(value: string | number): string {
  return `${Number(value).toLocaleString('en-ZM', { maximumFractionDigits: 3 })}%`;
}

export default function PayrollPage() {
  const [activeTab, setActiveTab] = useState<'run' | 'schedules' | 'payslips'>('run');
  const [schedules, setSchedules] = useState<PayrollSchedule[]>([]);
  const [canVerify, setCanVerify] = useState(false);
  const [draft, setDraft] = useState<ScheduleDraft>(blankDraft);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [verifyingId, setVerifyingId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function loadSchedules() {
    const response: unknown = await api.payroll.schedules();
    if (!isScheduleResponse(response)) {
      throw new Error('The payroll service returned an invalid response.');
    }
    setSchedules(response.data);
    setCanVerify(response.can_verify);
  }

  useEffect(() => {
    let active = true;
    api.payroll.schedules()
      .then((response: unknown) => {
        if (!isScheduleResponse(response)) {
          throw new Error('The payroll service returned an invalid response.');
        }
        if (active) {
          setSchedules(response.data);
          setCanVerify(response.can_verify);
        }
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : 'Unable to load statutory schedules.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  function resetDraft() {
    setDraft(blankDraft());
    setEditingId(null);
  }

  function editDraft(schedule: PayrollSchedule) {
    setEditingId(schedule.id);
    setNotice('');
    setError('');
    setDraft({
      effective_from: schedule.effective_from,
      paye_bands: schedule.paye_bands.map((band) => ({
        threshold: String(band.threshold),
        rate_percent: String(band.rate_percent),
      })),
      napsa_employee_percent: String(schedule.napsa_employee_percent),
      napsa_employer_percent: String(schedule.napsa_employer_percent),
      napsa_monthly_ceiling: String(schedule.napsa_monthly_ceiling),
      napsa_basis: schedule.napsa_basis,
      nhima_employee_percent: String(schedule.nhima_employee_percent),
      nhima_employer_percent: String(schedule.nhima_employer_percent),
      nhima_basis: schedule.nhima_basis,
      source_reference: schedule.source_reference,
      notes: schedule.notes || '',
    });
  }

  async function saveSchedule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const payeBands = draft.paye_bands.map((band) => ({
      threshold: Number(band.threshold),
      rate_percent: Number(band.rate_percent),
    }));
    let previousThreshold = -1;
    for (let index = 0; index < draft.paye_bands.length; index += 1) {
      const sourceBand = draft.paye_bands[index];
      const band = payeBands[index];
      if (!sourceBand.threshold.trim() || !Number.isFinite(band.threshold) || band.threshold < 0) {
        setError(`PAYE band ${index + 1} needs a non-negative threshold.`);
        setNotice('');
        return;
      }
      if (index === 0 && band.threshold !== 0) {
        setError('The first PAYE band threshold must be exactly 0 ZMW.');
        setNotice('');
        return;
      }
      if (index > 0 && band.threshold <= previousThreshold) {
        setError(`PAYE band ${index + 1} threshold must be greater than the previous band threshold.`);
        setNotice('');
        return;
      }
      if (!sourceBand.rate_percent.trim() || !Number.isFinite(band.rate_percent)
        || band.rate_percent < 0 || band.rate_percent > 100) {
        setError(`PAYE band ${index + 1} rate must be between 0 and 100 percent.`);
        setNotice('');
        return;
      }
      previousThreshold = band.threshold;
    }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const response: unknown = await api.payroll.saveSchedule({
        ...(editingId ? { id: editingId } : {}),
        effective_from: draft.effective_from,
        paye_bands: payeBands,
        napsa_employee_percent: Number(draft.napsa_employee_percent),
        napsa_employer_percent: Number(draft.napsa_employer_percent),
        napsa_monthly_ceiling: Number(draft.napsa_monthly_ceiling),
        napsa_basis: draft.napsa_basis,
        nhima_employee_percent: Number(draft.nhima_employee_percent),
        nhima_employer_percent: Number(draft.nhima_employer_percent),
        nhima_basis: draft.nhima_basis,
        source_reference: draft.source_reference,
        notes: draft.notes,
      });
      if (!isMutationResponse(response)) {
        throw new Error('The payroll service could not save this schedule.');
      }
      setNotice(response.message || 'Schedule draft saved. A separate administrator must verify it.');
      resetDraft();
      await loadSchedules();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to save the statutory schedule.');
    } finally {
      setSaving(false);
    }
  }

  async function verifySchedule(schedule: PayrollSchedule) {
    if (!(await confirmWithApp(`Verify the statutory rates effective ${schedule.effective_from}?`, {
      title: 'Verify payroll schedule?',
      confirmText: 'Verify rates',
    }))) return;
    setVerifyingId(schedule.id);
    setError('');
    setNotice('');
    try {
      const response: unknown = await api.payroll.verifySchedule(schedule.id);
      if (!isMutationResponse(response)) {
        throw new Error('The payroll service could not verify this schedule.');
      }
      setNotice(response.message || 'Schedule verified.');
      await loadSchedules();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to verify the statutory schedule.');
    } finally {
      setVerifyingId(null);
    }
  }

  function updateBand(index: number, field: 'threshold' | 'rate_percent', value: string) {
    setDraft((current) => ({
      ...current,
      paye_bands: current.paye_bands.map((band, bandIndex) => bandIndex === index ? { ...band, [field]: value } : band),
    }));
  }

  return (
    <div className="space-y-6 pb-10">
      <header>
        <p className="text-[11px] font-black uppercase tracking-[0.22em] text-red-600">Finance</p>
        <h1 className="mt-2 text-3xl font-black tracking-tight text-slate-900">Payroll</h1>
        <p className="mt-1 text-sm text-slate-500">Manage monthly pay, payslips, and verified statutory schedules.</p>
      </header>

      <div role="tablist" aria-label="Payroll sections" className="flex flex-wrap gap-2 border-b border-slate-200">
        {([
          ['run', 'Make a pay'],
          ['payslips', 'Payslips'],
          ['schedules', 'Statutory schedules'],
        ] as const).map(([tab, label]) => (
          <button key={tab} type="button" role="tab" aria-selected={activeTab === tab} onClick={() => setActiveTab(tab)} className={`border-b-2 px-4 py-3 text-sm font-bold transition ${activeTab === tab ? 'border-red-700 text-red-800' : 'border-transparent text-slate-500 hover:text-slate-900'}`}>
            {label}
          </button>
        ))}
      </div>

      {activeTab !== 'schedules' ? (
        <PayrollOperations key={activeTab} tab={activeTab} />
      ) : (
        <>
          {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}
          {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-5">
          <h2 className="text-lg font-black text-slate-900">{editingId ? 'Edit schedule draft' : 'Add statutory schedule'}</h2>
          <p className="mt-1 text-sm text-slate-500">Saving creates a draft. A different owner, administrator, or IT administrator must verify the official source before the schedule is approved.</p>
        </div>
        <form onSubmit={(event) => void saveSchedule(event)} className="space-y-6">
          <label className="block max-w-xs text-xs font-bold text-slate-700">
            Effective from
            <input type="date" required value={draft.effective_from} onChange={(event) => setDraft((current) => ({ ...current, effective_from: event.target.value }))} className={`${inputClass} mt-1.5`} />
          </label>

          <fieldset className="space-y-3">
            <legend className="text-sm font-black text-slate-900">Monthly PAYE bands</legend>
            <p className="text-xs text-slate-500">Enter each band&apos;s lower threshold in ZMW and marginal rate. Start at 0, then enter strictly increasing thresholds. Rates must be 0–100%.</p>
            {draft.paye_bands.map((band, index) => (
              <div key={index} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
                <label className="text-xs font-bold text-slate-700">
                  Threshold (ZMW/month)
                  <input type="number" min="0" step="0.01" required value={band.threshold} onChange={(event) => updateBand(index, 'threshold', event.target.value)} className={`${inputClass} mt-1.5`} />
                </label>
                <label className="text-xs font-bold text-slate-700">
                  Rate (%)
                  <input type="number" min="0" max="100" step="0.001" required value={band.rate_percent} onChange={(event) => updateBand(index, 'rate_percent', event.target.value)} className={`${inputClass} mt-1.5`} />
                </label>
                <button type="button" onClick={() => setDraft((current) => ({ ...current, paye_bands: current.paye_bands.filter((_, bandIndex) => bandIndex !== index) }))} disabled={draft.paye_bands.length <= 1} aria-label={`Remove PAYE band ${index + 1}`} className="mt-5 rounded-xl border border-slate-200 px-3 py-2 text-slate-500 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40">
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
            <button type="button" onClick={() => setDraft((current) => ({ ...current, paye_bands: [...current.paye_bands, { threshold: '', rate_percent: '' }] }))} className="inline-flex items-center gap-2 rounded-lg px-2 py-1 text-xs font-bold text-red-700 hover:bg-red-50">
              <CirclePlus size={15} /> Add PAYE band
            </button>
          </fieldset>

          <fieldset className="space-y-3">
            <legend className="text-sm font-black text-slate-900">NAPSA</legend>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <RateInput label="Employee contribution (%)" value={draft.napsa_employee_percent} onChange={(value) => setDraft((current) => ({ ...current, napsa_employee_percent: value }))} />
              <RateInput label="Employer contribution (%)" value={draft.napsa_employer_percent} onChange={(value) => setDraft((current) => ({ ...current, napsa_employer_percent: value }))} />
              <label className="text-xs font-bold text-slate-700">
                Monthly earnings ceiling (ZMW)
                <input type="number" min="0.01" step="0.01" required value={draft.napsa_monthly_ceiling} onChange={(event) => setDraft((current) => ({ ...current, napsa_monthly_ceiling: event.target.value }))} className={`${inputClass} mt-1.5`} />
              </label>
              <label className="text-xs font-bold text-slate-700">
                Contribution basis
                <select required value={draft.napsa_basis} onChange={(event) => setDraft((current) => ({ ...current, napsa_basis: event.target.value as ScheduleDraft['napsa_basis'] }))} className={`${inputClass} mt-1.5`}>
                  <option value="">Choose basis</option>
                  <option value="basic_salary">Basic salary</option>
                  <option value="gross_earnings">Gross earnings</option>
                </select>
              </label>
            </div>
          </fieldset>

          <fieldset className="space-y-3">
            <legend className="text-sm font-black text-slate-900">NHIMA</legend>
            <div className="grid gap-3 sm:grid-cols-3">
              <RateInput label="Employee contribution (%)" value={draft.nhima_employee_percent} onChange={(value) => setDraft((current) => ({ ...current, nhima_employee_percent: value }))} />
              <RateInput label="Employer contribution (%)" value={draft.nhima_employer_percent} onChange={(value) => setDraft((current) => ({ ...current, nhima_employer_percent: value }))} />
              <label className="text-xs font-bold text-slate-700">
                Contribution basis
                <select required value={draft.nhima_basis} onChange={(event) => setDraft((current) => ({ ...current, nhima_basis: event.target.value as ScheduleDraft['nhima_basis'] }))} className={`${inputClass} mt-1.5`}>
                  <option value="">Choose basis</option>
                  <option value="basic_salary">Basic salary</option>
                  <option value="gross_earnings">Gross earnings</option>
                </select>
              </label>
            </div>
          </fieldset>

          <div className="grid gap-3 md:grid-cols-2">
            <label className="text-xs font-bold text-slate-700">
              Official source or reference
              <input maxLength={500} value={draft.source_reference} onChange={(event) => setDraft((current) => ({ ...current, source_reference: event.target.value }))} placeholder="Official publication title, reference, or URL" className={`${inputClass} mt-1.5`} />
              <span className="mt-1 block font-normal text-slate-500">Required before an authorized reviewer can verify the schedule.</span>
            </label>
            <label className="text-xs font-bold text-slate-700">
              Notes
              <textarea maxLength={5000} rows={3} value={draft.notes} onChange={(event) => setDraft((current) => ({ ...current, notes: event.target.value }))} className={`${inputClass} mt-1.5 resize-y`} />
            </label>
          </div>

          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={saving} className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-black uppercase tracking-wide text-white disabled:opacity-60">
              {saving && <Loader2 size={15} className="animate-spin" />}{editingId ? 'Update draft' : 'Save draft'}
            </button>
            {editingId && <button type="button" onClick={resetDraft} className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-bold text-slate-700">Cancel edit</button>}
          </div>
        </form>
          </section>

          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 p-5">
          <h2 className="text-lg font-black text-slate-900">Schedule history</h2>
          <p className="mt-1 text-sm text-slate-500">Verified schedules are retained when a later version takes effect.</p>
        </div>
        {loading ? (
          <div className="flex items-center justify-center gap-2 p-10 text-sm font-semibold text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading schedules…</div>
        ) : schedules.length === 0 ? (
          <p className="p-6 text-sm text-slate-500">No statutory schedules have been entered.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {schedules.map((schedule) => (
              <article key={schedule.id} className="space-y-3 p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-black text-slate-900">Effective {schedule.effective_from}</h3>
                    <span className={`rounded-full px-2.5 py-1 text-[10px] font-black uppercase ${statusStyles[schedule.status]}`}>{schedule.status}</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {schedule.status === 'draft' && <button type="button" onClick={() => editDraft(schedule)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"><Pencil size={14} /> Edit draft</button>}
                    {canVerify && schedule.status === 'draft' && <button type="button" onClick={() => void verifySchedule(schedule)} disabled={verifyingId === schedule.id} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-60">
                      {verifyingId === schedule.id ? <Loader2 size={14} className="animate-spin" /> : <ShieldCheck size={14} />} Verify schedule
                    </button>}
                  </div>
                </div>
                <div className="grid gap-2 text-xs text-slate-600 sm:grid-cols-2 lg:grid-cols-4">
                  <p><strong className="text-slate-800">PAYE bands:</strong> {schedule.paye_bands.map((band) => `${Number(band.threshold).toLocaleString('en-ZM')} @ ${percentage(band.rate_percent)}`).join(' · ')}</p>
                  <p><strong className="text-slate-800">NAPSA:</strong> employee {percentage(schedule.napsa_employee_percent)}, employer {percentage(schedule.napsa_employer_percent)}, ceiling ZMW {Number(schedule.napsa_monthly_ceiling).toLocaleString('en-ZM')}, basis {schedule.napsa_basis.replace('_', ' ')}</p>
                  <p><strong className="text-slate-800">NHIMA:</strong> employee {percentage(schedule.nhima_employee_percent)}, employer {percentage(schedule.nhima_employer_percent)}, basis {schedule.nhima_basis.replace('_', ' ')}</p>
                  <p><strong className="text-slate-800">Entered by:</strong> {schedule.created_by_name || 'Admin'}{schedule.verified_by_name ? ` · Verified by ${schedule.verified_by_name}` : ''}</p>
                </div>
                {schedule.source_reference && <p className="break-words text-xs text-slate-500"><strong className="text-slate-700">Source:</strong> {schedule.source_reference}</p>}
                {schedule.notes && <p className="whitespace-pre-wrap text-xs text-slate-500">{schedule.notes}</p>}
              </article>
            ))}
          </div>
        )}
          </section>

          <section className="flex items-start gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-5">
        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-slate-500" />
        <p className="text-sm leading-6 text-slate-600">
          Only a separately verified schedule can be used to calculate payroll. Schedules are retained with their effective dates and verification history.
        </p>
          </section>
        </>
      )}
    </div>
  );
}

function RateInput({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="text-xs font-bold text-slate-700">
      {label}
      <input type="number" min="0" max="100" step="0.001" required value={value} onChange={(event) => onChange(event.target.value)} className={`${inputClass} mt-1.5`} />
    </label>
  );
}
