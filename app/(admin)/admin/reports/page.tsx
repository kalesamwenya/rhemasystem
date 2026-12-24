'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { BarChart3, FileText, RefreshCw, Send } from 'lucide-react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { createBrandedPdfBlob, type BrandedPdfSection } from '@/lib/branded-pdf';
import SharedReportAnalytics, {
  formatReportValue,
  type ReportSnapshot,
} from '@/components/admin/SharedReportAnalytics';

interface SharedReport {
  id: number;
  title: string;
  content: string;
  report_type: string | null;
  report_type_label: string | null;
  period_start: string | null;
  period_end: string | null;
  author_name: string;
  author_department: string;
  created_at: string;
  recipients: string[];
  is_author: boolean;
}

interface ReportDepartment {
  id: string;
  label: string;
  recipient_count: number;
}

interface ReportType {
  id: string;
  label: string;
}

interface AdminRecipient {
  id: string;
  name: string;
  department: string;
  role: string;
}

function formatDate(value: string) {
  const date = new Date(value.replace(' ', 'T'));
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function dateValue(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function buildPdfSections(snapshot: ReportSnapshot) {
  const sections: BrandedPdfSection[] = [{
    title: 'Summary metrics',
    fields: snapshot.metrics.map((metric) => ({
      label: metric.label,
      value: formatReportValue(metric.value, metric.format),
    })),
  }];

  for (const chart of snapshot.charts) {
    if (chart.labels && chart.series) {
      sections.push({
        title: chart.title,
        columns: ['Period', ...chart.series.map((series) => series.name)],
        rows: chart.labels.map((label, index) => [
          label,
          ...chart.series!.map((series) => String(series.values[index] ?? 0)),
        ]),
      });
    } else if (chart.data) {
      sections.push({
        title: chart.title,
        columns: ['Category', 'Count'],
        rows: chart.data.map((item) => [item.name, String(item.value)]),
      });
    }
  }

  sections.push({
    title: 'What the data shows',
    fields: snapshot.insights.map((insight, index) => ({ label: `Observation ${index + 1}`, value: insight })),
  });
  sections.push({
    title: 'Scope',
    fields: [{ label: 'Included data', value: snapshot.scope_note }],
  });
  return sections;
}

export default function SharedReportsPage() {
  const [reports, setReports] = useState<SharedReport[]>([]);
  const [departments, setDepartments] = useState<ReportDepartment[]>([]);
  const [admins, setAdmins] = useState<AdminRecipient[]>([]);
  const [reportTypes, setReportTypes] = useState<ReportType[]>([]);
  const [currentAdminId, setCurrentAdminId] = useState('');
  const [selectedDepartments, setSelectedDepartments] = useState<string[]>([]);
  const [selectedAdmins, setSelectedAdmins] = useState<string[]>([]);
  const [reportType, setReportType] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [title, setTitle] = useState('');
  const [automaticTitle, setAutomaticTitle] = useState(true);
  const [snapshot, setSnapshot] = useState<ReportSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [previewing, setPreviewing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [createdReportId, setCreatedReportId] = useState<number | null>(null);

  const router = useRouter();

  const loadReports = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await api.adminReports.list() as {
        reports?: SharedReport[];
        departments?: ReportDepartment[];
        admins?: AdminRecipient[];
        report_types?: ReportType[];
        current_admin_id?: string;
      };
      if (!Array.isArray(response.reports) || !Array.isArray(response.departments)
        || !Array.isArray(response.admins) || !Array.isArray(response.report_types)) {
        throw new Error('The shared reports response was invalid.');
      }
      setReports(response.reports);
      setDepartments(response.departments);
      setAdmins(response.admins);
      setReportTypes(response.report_types);
      setCurrentAdminId(String(response.current_admin_id ?? ''));
      setReportType((current) => current || response.report_types?.[0]?.id || '');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to load shared reports.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const legacyReportId = Number(new URLSearchParams(window.location.search).get('id'));
    if (Number.isInteger(legacyReportId) && legacyReportId > 0) {
      router.replace(`/admin/reports/${legacyReportId}`);
    }
    const initialLoad = window.setTimeout(() => {
      const end = new Date();
      const start = new Date(end);
      start.setFullYear(start.getFullYear() - 1);
      setStartDate(dateValue(start));
      setEndDate(dateValue(end));
      void loadReports();
    }, 0);
    return () => window.clearTimeout(initialLoad);
  }, [loadReports, router]);

  const previewReport = async () => {
    if (previewing || !reportType || !startDate || !endDate) return;
    setPreviewing(true);
    setError('');
    setNotice('');
    setCreatedReportId(null);
    try {
      const response = await api.adminReports.preview({
        report_type: reportType,
        start_date: startDate,
        end_date: endDate,
      }) as { report_data?: ReportSnapshot };
      if (!response.report_data || !Array.isArray(response.report_data.metrics)
        || !Array.isArray(response.report_data.charts) || !Array.isArray(response.report_data.insights)) {
        throw new Error('The report preview response was invalid.');
      }
      setSnapshot(response.report_data);
      if (!title.trim() || automaticTitle) {
        setTitle(`${response.report_data.type_label} report: ${startDate} to ${endDate}`);
        setAutomaticTitle(true);
      }
    } catch (cause) {
      setSnapshot(null);
      setError(cause instanceof Error ? cause.message : 'Unable to generate the report preview.');
    } finally {
      setPreviewing(false);
    }
  };

  const createReport = async () => {
    if (saving || !snapshot || (!selectedDepartments.length && !selectedAdmins.length)) return;
    setSaving(true);
    setError('');
    setNotice('');
    setCreatedReportId(null);
    let savedReportId: number | null = null;
    try {
      const response = await api.adminReports.create({
        title,
        report_type: reportType,
        start_date: startDate,
        end_date: endDate,
        departments: selectedDepartments,
        admin_ids: selectedAdmins,
      }) as {
        report_id?: number;
        notifications_created?: number;
        report_data?: ReportSnapshot;
      };
      if (!response.report_id || !response.report_data) {
        throw new Error('The report was saved without its data snapshot.');
      }
      savedReportId = response.report_id;
      setCreatedReportId(response.report_id);
      const pdf = await createBrandedPdfBlob({
        title,
        subtitle: `${response.report_data.type_label} · ${startDate} to ${endDate}`,
        fileName: `Emit-Academy-Report-${response.report_id}`,
        sections: buildPdfSections(response.report_data),
      });
      await api.adminReports.uploadPdf(response.report_id, pdf, `Emit-Academy-Report-${response.report_id}.pdf`);
      setNotice(`Report shared with ${response.notifications_created ?? 0} admin account(s).`);
      router.push(`/admin/reports/${response.report_id}`);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Unable to share this report.';
      if (savedReportId) {
        await loadReports();
        setCreatedReportId(savedReportId);
        setNotice(`Report ${savedReportId} was saved, but its PDF could not be attached: ${message}`);
      } else {
        setError(message);
      }
    } finally {
      setSaving(false);
    }
  };

  const updateReportType = (value: string) => {
    setReportType(value);
    setSnapshot(null);
  };

  return (
    <main className="space-y-6 pb-10">
      <header className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#58736b]">Department collaboration</p>
          <h1 className="mt-2 text-2xl font-black tracking-tight text-slate-950 sm:text-3xl">Shared reports</h1>
          <p className="mt-2 max-w-3xl text-sm text-slate-600">
            Generate an aggregated, charted report from system data, review its insights, then share a fixed snapshot with departments or selected active admin accounts.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadReports()}
          disabled={loading}
          className="inline-flex w-fit items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </header>

      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}
      {notice && (
        <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <p>{notice}</p>
          {createdReportId && <Link href={`/admin/reports/${createdReportId}`} className="mt-1 inline-block font-bold underline">Open saved report</Link>}
        </div>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-5 w-5 text-[#31584c]" />
          <h2 className="text-lg font-bold text-slate-900">Generate a report</h2>
        </div>
        <div className="mt-4 grid gap-4 md:grid-cols-3">
          <label className="block text-sm font-semibold text-slate-700">
            Department report
            <select value={reportType} onChange={(event) => updateReportType(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
              {reportTypes.map((type) => <option key={type.id} value={type.id}>{type.label}</option>)}
            </select>
          </label>
          <label className="block text-sm font-semibold text-slate-700">
            From
            <input type="date" value={startDate} max={endDate || undefined} onChange={(event) => { setStartDate(event.target.value); setSnapshot(null); }} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <label className="block text-sm font-semibold text-slate-700">
            To
            <input type="date" value={endDate} min={startDate || undefined} max={dateValue(new Date())} onChange={(event) => { setEndDate(event.target.value); setSnapshot(null); }} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </label>
        </div>

        <label className="mt-4 block max-w-2xl text-sm font-semibold text-slate-700">
          Report title
          <input value={title} onChange={(event) => { setTitle(event.target.value); setAutomaticTitle(false); }} maxLength={180} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#58736b]" />
        </label>

        <div className="mt-6 grid gap-6 xl:grid-cols-2">
          <fieldset>
            <legend className="text-sm font-semibold text-slate-700">Share with departments</legend>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {departments.map((department) => (
                <label key={department.id} className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={selectedDepartments.includes(department.id)}
                    onChange={(event) => setSelectedDepartments((current) => event.target.checked
                      ? [...current, department.id]
                      : current.filter((id) => id !== department.id))}
                    className="accent-[#31584c]"
                  />
                  <span>{department.label}</span>
                  <span className="ml-auto text-xs text-slate-400">{department.recipient_count}</span>
                </label>
              ))}
              {departments.length === 0 && <p className="text-sm text-slate-500">No active administrator departments can receive reports yet.</p>}
            </div>
          </fieldset>

          <fieldset>
            <legend className="text-sm font-semibold text-slate-700">Share with individual admin accounts</legend>
            <p className="mt-1 text-xs text-slate-500">Only active accounts can be selected. Directory-only staff need an admin account to sign in and view reports.</p>
            <div className="mt-2 max-h-52 space-y-2 overflow-y-auto rounded-lg border border-slate-200 p-2">
              {admins.map((recipient) => (
                <label key={recipient.id} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm text-slate-700 hover:bg-slate-50">
                  <input
                    type="checkbox"
                    checked={selectedAdmins.includes(recipient.id)}
                    disabled={recipient.id === currentAdminId}
                    onChange={(event) => setSelectedAdmins((current) => event.target.checked
                      ? [...current, recipient.id]
                      : current.filter((id) => id !== recipient.id))}
                    className="accent-[#31584c]"
                  />
                  <span className="min-w-0 flex-1 truncate">{recipient.name}</span>
                  <span className="text-xs text-slate-500">{recipient.department} · {recipient.role}</span>
                </label>
              ))}
              {admins.length === 0 && <p className="p-2 text-sm text-slate-500">No active admin accounts are available.</p>}
            </div>
          </fieldset>
        </div>

        <div className="mt-5 flex flex-wrap gap-3">
          <button type="button" onClick={() => void previewReport()} disabled={previewing || loading || !reportType || !startDate || !endDate} className="inline-flex items-center gap-2 rounded-lg border border-[#31584c] px-4 py-2.5 text-sm font-bold text-[#31584c] hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-50">
            <BarChart3 className="h-4 w-4" />
            {previewing ? 'Generating preview…' : 'Generate preview'}
          </button>
          <button type="button" onClick={() => void createReport()} disabled={saving || !snapshot || (!selectedDepartments.length && !selectedAdmins.length) || !title.trim()} className="inline-flex items-center gap-2 rounded-lg bg-[#173b3a] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#245553] disabled:cursor-not-allowed disabled:opacity-50">
            <Send className="h-4 w-4" />
            {saving ? 'Sharing…' : 'Save and share snapshot'}
          </button>
        </div>
      </section>

      {snapshot && (
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#58736b]">Preview · {snapshot.start_date} to {snapshot.end_date}</p>
            <h2 className="mt-1 text-xl font-black text-slate-950">{snapshot.type_label} report</h2>
          </div>
          <SharedReportAnalytics snapshot={snapshot} />
        </section>
      )}

      <section className="space-y-3" aria-label="Reports available to your account">
        <h2 className="text-lg font-bold text-slate-900">Reports available to you</h2>
        {loading && reports.length === 0 && <p role="status" className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-500">Loading reports…</p>}
        {!loading && !error && reports.length === 0 && <p className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-500">No reports have been shared with you yet.</p>}
        <div className="grid gap-3 lg:grid-cols-2">
          {reports.map((report) => (
            <Link
              key={report.id}
              href={`/admin/reports/${report.id}`}
              className="block rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-[#91aaa0]"
            >
              <span className="flex items-start justify-between gap-3">
                <span>
                  <span className="block font-bold text-slate-900">{report.title}</span>
                  <span className="mt-1 block text-xs text-slate-500">
                    By {report.author_name} · {report.author_department} · {formatDate(report.created_at)}
                  </span>
                  {report.period_start && report.period_end && (
                    <span className="mt-1 block text-xs text-slate-500">{report.report_type_label || 'Report'} · {report.period_start} to {report.period_end}</span>
                  )}
                </span>
                <FileText className="h-5 w-5 shrink-0 text-[#58736b]" />
              </span>
              <span className="mt-3 flex flex-wrap gap-1.5">
                {report.recipients.map((recipient) => <span key={recipient} className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-600">{recipient}</span>)}
                {report.is_author && <span className="rounded-full bg-blue-50 px-2.5 py-1 text-[10px] font-semibold text-blue-700">Created by you</span>}
              </span>
            </Link>
          ))}
        </div>
      </section>

      {!loading && reports.length > 0 && <p className="sr-only">Shared reports are view-only for recipients.</p>}
    </main>
  );
}
