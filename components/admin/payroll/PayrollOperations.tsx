'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { AlertTriangle, Download, Eye, Loader2, ReceiptText, Save, Wallet } from 'lucide-react';
import { confirmWithApp } from '@/components/ui/app-dialogs';
import { financeInputClass, localDateString } from '@/components/admin/finance/types';
import { api } from '@/lib/api';
import { createBrandedPdfBlob, openPdfBlob } from '@/lib/branded-pdf';

type PayrollTab = 'run' | 'payslips';
type PayrollEmployee = {
  id: number;
  employee_number: string | null;
  first_name: string;
  last_name: string;
  department: string;
  monthly_salary: number | string | null;
  salary_effective_from: string | null;
};
type PayrollEntry = {
  id: number;
  person_id: number;
  pay_period: string;
  employee_number: string;
  employee_name: string;
  department: string;
  monthly_salary: number | string;
  gross_pay: number | string;
  paye: number | string;
  napsa_employee: number | string;
  nhima_employee: number | string;
  napsa_employer: number | string;
  nhima_employer: number | string;
  net_pay: number | string;
  schedule_id: number;
  status: 'pending' | 'paid';
  payment_method: string;
  payment_reference: string;
  paid_at: string | null;
};
type PayrollDataResponse = {
  success: true;
  view: 'payroll';
  period: string;
  employees: PayrollEmployee[];
  entries: PayrollEntry[];
  schedule: { id: number; effective_from: string; source_reference: string } | null;
};
type PayslipsResponse = { success: true; view: 'payslips'; data: PayrollEntry[] };
type PaymentMethod = 'bank_transfer' | 'mobile_money' | 'cash' | 'cheque' | 'other';

const inputClass = financeInputClass;
const paymentMethods: Array<{ value: PaymentMethod; label: string }> = [
  { value: 'bank_transfer', label: 'Bank transfer' },
  { value: 'mobile_money', label: 'Mobile Money' },
  { value: 'cash', label: 'Cash' },
  { value: 'cheque', label: 'Cheque' },
  { value: 'other', label: 'Other' },
];

function isPayrollDataResponse(value: unknown): value is PayrollDataResponse {
  return Boolean(value && typeof value === 'object'
    && (value as { success?: unknown }).success === true
    && (value as { view?: unknown }).view === 'payroll'
    && Array.isArray((value as { employees?: unknown }).employees)
    && Array.isArray((value as { entries?: unknown }).entries));
}

function isPayslipsResponse(value: unknown): value is PayslipsResponse {
  return Boolean(value && typeof value === 'object'
    && (value as { success?: unknown }).success === true
    && (value as { view?: unknown }).view === 'payslips'
    && Array.isArray((value as { data?: unknown }).data));
}

function isMutationResponse(value: unknown): value is { success: true; message?: string } {
  return Boolean(value && typeof value === 'object'
    && (value as { success?: unknown }).success === true);
}

function money(value: number | string): string {
  return new Intl.NumberFormat('en-ZM', {
    style: 'currency',
    currency: 'ZMW',
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);
}

function paymentMethodLabel(value: string): string {
  return paymentMethods.find((method) => method.value === value)?.label || value || 'Not recorded';
}

function paymentDate(value: string | null): string {
  if (!value) return 'Not recorded';
  const date = new Date(value.replace(' ', 'T'));
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('en-ZM');
}

export default function PayrollOperations({ tab }: { tab: PayrollTab }) {
  const [period, setPeriod] = useState(localDateString().slice(0, 7));
  const [employees, setEmployees] = useState<PayrollEmployee[]>([]);
  const [entries, setEntries] = useState<PayrollEntry[]>([]);
  const [schedule, setSchedule] = useState<PayrollDataResponse['schedule']>(null);
  const [salaryDrafts, setSalaryDrafts] = useState<Record<number, string>>({});
  const [salaryEffectiveDrafts, setSalaryEffectiveDrafts] = useState<Record<number, string>>({});
  const [payslips, setPayslips] = useState<PayrollEntry[]>([]);
  const [search, setSearch] = useState('');
  const [paymentEntry, setPaymentEntry] = useState<PayrollEntry | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('bank_transfer');
  const [paymentReference, setPaymentReference] = useState('');
  const [loading, setLoading] = useState(true);
  const [reloadCount, setReloadCount] = useState(0);
  const [generating, setGenerating] = useState(false);
  const [savingSalaryId, setSavingSalaryId] = useState<number | null>(null);
  const [recordingPayment, setRecordingPayment] = useState(false);
  const [pdfEntryId, setPdfEntryId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    if (tab === 'run') {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) return () => { active = false; };
      api.payroll.payrollData(period)
        .then((response: unknown) => {
          if (!isPayrollDataResponse(response)) {
            throw new Error('The payroll service returned an invalid payroll response.');
          }
          if (!active) return;
          setEmployees(response.employees);
          setSalaryDrafts(Object.fromEntries(response.employees.map((employee) => [
            employee.id,
            employee.monthly_salary == null ? '' : String(employee.monthly_salary),
          ])));
          setSalaryEffectiveDrafts(Object.fromEntries(response.employees.map((employee) => [
            employee.id,
            employee.salary_effective_from || `${period}-01`,
          ])));
          setEntries(response.entries);
          setSchedule(response.schedule);
        })
        .catch((reason: unknown) => {
          if (active) setError(reason instanceof Error ? reason.message : 'Unable to load payroll data.');
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    } else {
      api.payroll.payslips()
        .then((response: unknown) => {
          if (!isPayslipsResponse(response)) {
            throw new Error('The payroll service returned an invalid payslip response.');
          }
          if (active) setPayslips(response.data);
        })
        .catch((reason: unknown) => {
          if (active) setError(reason instanceof Error ? reason.message : 'Unable to load payslips.');
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }
    return () => { active = false; };
  }, [tab, period, reloadCount]);

  const unsavedSalary = employees.some((employee) => {
    const value = Number(salaryDrafts[employee.id]);
    return !Number.isFinite(value) || value <= 0 || value !== Number(employee.monthly_salary)
      || salaryEffectiveDrafts[employee.id] !== (employee.salary_effective_from || `${period}-01`);
  });
  const hasPaidEntry = entries.some((entry) => entry.status === 'paid');
  const filteredPayslips = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return payslips;
    return payslips.filter((entry) =>
      entry.employee_name.toLowerCase().includes(query)
      || entry.employee_number.toLowerCase().includes(query)
      || entry.pay_period.includes(query),
    );
  }, [payslips, search]);

  async function saveSalary(employee: PayrollEmployee) {
    const monthlySalary = Number(salaryDrafts[employee.id]);
    if (!Number.isFinite(monthlySalary) || monthlySalary <= 0 || monthlySalary > 100000000) {
      setError('Enter a monthly salary greater than zero and within the allowed limit.');
      return;
    }
    setSavingSalaryId(employee.id);
    setError('');
    setNotice('');
    try {
      const response: unknown = await api.payroll.saveSalary(
        employee.id,
        monthlySalary,
        salaryEffectiveDrafts[employee.id],
        period,
      );
      if (!isMutationResponse(response)) throw new Error('The monthly salary could not be saved.');
      setNotice(response.message || 'Monthly salary saved.');
      setLoading(true);
      setReloadCount((count) => count + 1);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to save the monthly salary.');
    } finally {
      setSavingSalaryId(null);
    }
  }

  async function generatePayroll() {
    if (!schedule) {
      setError('A verified statutory schedule effective on the first day of this payroll month is required.');
      return;
    }
    if (unsavedSalary) {
      setError('Save a valid monthly salary for every active staff member before calculating payroll.');
      return;
    }
    if (entries.length && !(await confirmWithApp(
      'Recalculate this month\'s unpaid entries using the current staff salaries and verified schedule?',
      { title: 'Recalculate payroll?', confirmText: 'Recalculate' },
    ))) return;
    setGenerating(true);
    setError('');
    setNotice('');
    try {
      const response: unknown = await api.payroll.generatePayroll(period);
      if (!isMutationResponse(response)) throw new Error('Payroll could not be calculated.');
      setNotice(response.message || 'Payroll calculated.');
      setLoading(true);
      setReloadCount((count) => count + 1);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to calculate payroll.');
    } finally {
      setGenerating(false);
    }
  }

  async function recordPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!paymentEntry) return;
    setRecordingPayment(true);
    setError('');
    setNotice('');
    try {
      const response: unknown = await api.payroll.recordPayment(
        paymentEntry.id,
        paymentMethod,
        paymentReference.trim(),
      );
      if (!isMutationResponse(response)) throw new Error('The external payment could not be recorded.');
      setPaymentEntry(null);
      setPaymentReference('');
      setNotice(response.message || 'External payment recorded.');
      setLoading(true);
      setReloadCount((count) => count + 1);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to record the external payment.');
    } finally {
      setRecordingPayment(false);
    }
  }

  async function openPayslip(entry: PayrollEntry, mode: 'view' | 'download') {
    setPdfEntryId(entry.id);
    setError('');
    let preview: Window | null = null;
    try {
      if (mode === 'view') {
        preview = window.open('about:blank', '_blank');
        if (!preview) throw new Error('Allow pop-ups to view the payslip.');
      }
      const fileName = `payslip-${(entry.employee_number || String(entry.person_id)).replace(/[^A-Za-z0-9_-]/g, '-')}-${entry.pay_period}.pdf`;
      const pdf = await createBrandedPdfBlob({
        title: 'Employee payslip',
        subtitle: `Monthly payroll · ${entry.pay_period}`,
        fileName,
        sections: [
          {
            title: 'Employee details',
            fields: [
              { label: 'Employee', value: entry.employee_name },
              { label: 'Employee number', value: entry.employee_number || 'Not assigned' },
              { label: 'Department', value: entry.department || 'Not provided' },
              { label: 'Pay period', value: entry.pay_period },
            ],
          },
          {
            title: 'Earnings and deductions',
            fields: [
              { label: 'Gross monthly salary', value: money(entry.gross_pay) },
              { label: 'PAYE', value: money(entry.paye) },
              { label: 'NAPSA employee contribution', value: money(entry.napsa_employee) },
              { label: 'NHIMA employee contribution', value: money(entry.nhima_employee) },
              { label: 'Net pay', value: money(entry.net_pay) },
            ],
          },
          {
            title: 'Payment record',
            fields: [
              { label: 'Status', value: 'Paid externally' },
              { label: 'Payment method', value: paymentMethodLabel(entry.payment_method) },
              { label: 'External reference', value: entry.payment_reference || 'Not provided' },
              { label: 'Paid at', value: paymentDate(entry.paid_at) },
            ],
          },
          {
            title: 'Employer contributions',
            fields: [
              { label: 'NAPSA employer contribution', value: money(entry.napsa_employer) },
              { label: 'NHIMA employer contribution', value: money(entry.nhima_employer) },
            ],
          },
        ],
      });
      if (mode === 'view' && preview) {
        const url = URL.createObjectURL(pdf);
        preview.location.replace(url);
        window.setTimeout(() => URL.revokeObjectURL(url), 10 * 60 * 1000);
      } else {
        openPdfBlob(pdf, 'download', fileName);
      }
    } catch (reason) {
      preview?.close();
      setError(reason instanceof Error ? reason.message : 'Unable to create the branded payslip.');
    } finally {
      setPdfEntryId(null);
    }
  }

  return (
    <div className="space-y-5">
      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}
      {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

      {tab === 'run' ? (
        <>
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <label className="block w-full max-w-xs text-xs font-bold text-slate-700">
                Payroll month
                <input type="month" required value={period} onChange={(event) => {
                  const value = event.target.value;
                  setError('');
                  setLoading(/^\d{4}-(0[1-9]|1[0-2])$/.test(value));
                  setPeriod(value);
                }} className={`${inputClass} mt-1.5`} />
              </label>
              <button type="button" onClick={() => void generatePayroll()} disabled={loading || generating || employees.length === 0 || !schedule || unsavedSalary || hasPaidEntry} className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-black uppercase tracking-wide text-white disabled:cursor-not-allowed disabled:opacity-50">
                {generating ? <Loader2 size={15} className="animate-spin" /> : <Wallet size={15} />}
                {entries.length ? 'Recalculate unpaid payroll' : 'Calculate payroll'}
              </button>
            </div>
            <p className="mt-3 text-xs leading-5 text-slate-500">The latest verified statutory schedule effective on the first day of the selected month is used. Calculations use monthly salary as gross pay. This system records externally completed payments; it does not transfer money.</p>
            {!schedule && !loading && <p role="status" className="mt-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><AlertTriangle size={17} className="mt-0.5 shrink-0" />No verified schedule is effective for {period}. Verify a schedule before calculating payroll.</p>}
            {schedule && <p className="mt-3 text-xs font-semibold text-emerald-700">Using verified schedule effective {schedule.effective_from}.</p>}
          </section>

          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-100 p-5">
              <h2 className="text-lg font-black text-slate-900">Monthly salaries</h2>
              <p className="mt-1 text-sm text-slate-500">Set a monthly gross salary and effective date for each active staff member. Payroll uses the latest salary effective on the first day of the selected month.</p>
            </div>
            {loading ? (
              <div className="flex items-center justify-center gap-2 p-10 text-sm font-semibold text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading staff…</div>
            ) : employees.length === 0 ? (
              <p className="p-6 text-sm text-slate-500">No active staff records are available. Add staff in the People section first.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {employees.map((employee) => (
                  <div key={employee.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                    <div className="min-w-[12rem] flex-1">
                      <p className="text-sm font-bold text-slate-900">{employee.first_name} {employee.last_name}</p>
                      <p className="mt-0.5 text-xs text-slate-500">{employee.employee_number || 'No employee number'} · {employee.department || 'No department'}</p>
                    </div>
                    <label className="w-full max-w-xs text-xs font-bold text-slate-700">
                      Monthly salary (ZMW)
                      <input type="number" min="0.01" max="100000000" step="0.01" required value={salaryDrafts[employee.id] ?? ''} onChange={(event) => setSalaryDrafts((current) => ({ ...current, [employee.id]: event.target.value }))} className={`${inputClass} mt-1.5`} />
                    </label>
                    <label className="w-full max-w-xs text-xs font-bold text-slate-700">
                      Salary effective from
                      <input type="date" required max={`${period}-01`} value={salaryEffectiveDrafts[employee.id] ?? `${period}-01`} onChange={(event) => setSalaryEffectiveDrafts((current) => ({ ...current, [employee.id]: event.target.value }))} className={`${inputClass} mt-1.5`} />
                    </label>
                    <button type="button" onClick={() => void saveSalary(employee)} disabled={savingSalaryId === employee.id || (salaryDrafts[employee.id] !== '' && Number(salaryDrafts[employee.id]) === Number(employee.monthly_salary) && salaryEffectiveDrafts[employee.id] === (employee.salary_effective_from || `${period}-01`))} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50">
                      {savingSalaryId === employee.id ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Save salary
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {entries.length > 0 && (
            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="border-b border-slate-100 p-5">
                <h2 className="text-lg font-black text-slate-900">Payroll for {period}</h2>
                <p className="mt-1 text-sm text-slate-500">Record each payment only after it has been made outside this system.</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[850px] text-left text-xs">
                  <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500">
                    <tr><th className="px-4 py-3">Employee</th><th className="px-4 py-3">Gross</th><th className="px-4 py-3">PAYE</th><th className="px-4 py-3">NAPSA</th><th className="px-4 py-3">NHIMA</th><th className="px-4 py-3">Net pay</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Action</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {entries.map((entry) => (
                      <tr key={entry.id}>
                        <td className="px-4 py-3"><p className="font-bold text-slate-900">{entry.employee_name}</p><p className="mt-0.5 text-slate-500">{entry.employee_number || entry.department}</p></td>
                        <td className="px-4 py-3">{money(entry.gross_pay)}</td>
                        <td className="px-4 py-3">{money(entry.paye)}</td>
                        <td className="px-4 py-3">{money(entry.napsa_employee)}</td>
                        <td className="px-4 py-3">{money(entry.nhima_employee)}</td>
                        <td className="px-4 py-3 font-black text-slate-900">{money(entry.net_pay)}</td>
                        <td className="px-4 py-3"><span className={`rounded-full px-2.5 py-1 text-[10px] font-black uppercase ${entry.status === 'paid' ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'}`}>{entry.status === 'paid' ? 'Paid externally' : 'Pending payment'}</span></td>
                        <td className="px-4 py-3 text-right">
                          {entry.status === 'paid' ? (
                            <button type="button" onClick={() => void openPayslip(entry, 'view')} disabled={pdfEntryId === entry.id} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
                              {pdfEntryId === entry.id ? <Loader2 size={14} className="animate-spin" /> : <Eye size={14} />} Payslip
                            </button>
                          ) : (
                            <button type="button" onClick={() => { setPaymentEntry(entry); setPaymentMethod('bank_transfer'); setPaymentReference(''); }} className="rounded-lg bg-emerald-700 px-3 py-2 font-bold text-white hover:bg-emerald-800">Record payment</button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      ) : (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-100 p-5">
            <div>
              <h2 className="text-lg font-black text-slate-900">Branded payslips</h2>
              <p className="mt-1 text-sm text-slate-500">Payslips are available after an external payment has been recorded.</p>
            </div>
            <label className="block w-full max-w-xs text-xs font-bold text-slate-700">
              Search employee or month
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, employee number, YYYY-MM" className={`${inputClass} mt-1.5`} />
            </label>
          </div>
          {loading ? (
            <div className="flex items-center justify-center gap-2 p-10 text-sm font-semibold text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading payslips…</div>
          ) : filteredPayslips.length === 0 ? (
            <p className="p-6 text-sm text-slate-500">{payslips.length ? 'No payslips match this search.' : 'No paid payroll entries or payslips yet.'}</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredPayslips.map((entry) => (
                <article key={entry.id} className="flex flex-wrap items-center justify-between gap-4 p-4">
                  <div className="min-w-[12rem] flex-1">
                    <p className="text-sm font-bold text-slate-900">{entry.employee_name}</p>
                    <p className="mt-1 text-xs text-slate-500">{entry.employee_number || 'No employee number'} · {entry.pay_period} · Paid {paymentDate(entry.paid_at)}</p>
                  </div>
                  <p className="text-sm font-black text-slate-900">{money(entry.net_pay)}</p>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => void openPayslip(entry, 'view')} disabled={pdfEntryId === entry.id} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
                      {pdfEntryId === entry.id ? <Loader2 size={14} className="animate-spin" /> : <Eye size={14} />} View
                    </button>
                    <button type="button" onClick={() => void openPayslip(entry, 'download')} disabled={pdfEntryId === entry.id} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50">
                      <Download size={14} /> PDF
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {paymentEntry && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget && !recordingPayment) setPaymentEntry(null); }}>
          <form onSubmit={(event) => void recordPayment(event)} role="dialog" aria-modal="true" aria-labelledby="payroll-payment-title" className="w-full max-w-lg space-y-4 rounded-2xl bg-white p-6 shadow-2xl">
            <div>
              <h2 id="payroll-payment-title" className="text-lg font-black text-slate-900">Record external payment</h2>
              <p className="mt-1 text-sm text-slate-600">{paymentEntry.employee_name} · {period} · {money(paymentEntry.net_pay)}</p>
              <p className="mt-2 text-xs text-amber-800">Confirm the employee has already been paid. This action does not transfer funds.</p>
            </div>
            <label className="block text-xs font-bold text-slate-700">
              Payment method
              <select value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value as PaymentMethod)} className={`${inputClass} mt-1.5`}>
                {paymentMethods.map((method) => <option key={method.value} value={method.value}>{method.label}</option>)}
              </select>
            </label>
            <label className="block text-xs font-bold text-slate-700">
              External payment reference {paymentMethod !== 'cash' && <span aria-hidden="true">*</span>}
              <input maxLength={120} required={paymentMethod !== 'cash'} value={paymentReference} onChange={(event) => setPaymentReference(event.target.value)} placeholder={paymentMethod === 'cash' ? 'Optional receipt or voucher reference' : 'Bank / Mobile Money / cheque reference'} className={`${inputClass} mt-1.5`} />
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPaymentEntry(null)} disabled={recordingPayment} className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-bold text-slate-700">Cancel</button>
              <button type="submit" disabled={recordingPayment} className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-xs font-black text-white disabled:opacity-60">
                {recordingPayment ? <Loader2 size={15} className="animate-spin" /> : <ReceiptText size={15} />} Confirm paid
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
