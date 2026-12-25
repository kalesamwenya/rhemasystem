'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ArrowLeft, FileCheck2, Loader2, Plus, Save, Trash2, Users } from 'lucide-react';
import { api } from '@/lib/api';

type Assignment = {
  id: number;
  name: string;
  intro: string;
  due_at: number;
  maximum_grade: number;
  submission_count: number;
  pending_count: number;
  group_submission: boolean;
};

type AssignmentResponse = {
  data?: { course: { id: string; course: string; cohort_name: string }; assignments: Assignment[] };
};

type Student = { student_id: string; name: string; session_period: string };
type Group = {
  id: number | null;
  session_period: string;
  name: string;
  leader_student_id: string;
  has_submissions: boolean;
  members: { student_id: string; name: string }[];
};
type GroupResponse = {
  data?: {
    session_periods: string[];
    students: Student[];
    groups: Group[];
  };
};

export default function LecturerAssignmentsPage() {
  const params = useParams();
  const courseId = String(params.courseCode ?? '');
  const [data, setData] = useState<AssignmentResponse['data']>();
  const [groupData, setGroupData] = useState<GroupResponse['data']>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'assignments' | 'groups'>('assignments');
  const [savingGroups, setSavingGroups] = useState(false);
  const [savingModeId, setSavingModeId] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      api.courses.lecturerAssignments({ course_id: courseId }) as Promise<AssignmentResponse>,
      api.courses.manageAssignmentGroups({ course_id: courseId }) as Promise<GroupResponse>,
    ])
      .then(([assignments, groups]) => {
        if (!assignments.data || !groups.data) throw new Error('Unable to load course groups and assignments.');
        if (active) {
          setData(assignments.data);
          setGroupData(groups.data);
        }
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : 'Unable to load course assignments.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [courseId]);

  const updateGroup = (groupIndex: number, patch: Partial<Group>) => {
    setGroupData((current) => current ? {
      ...current,
      groups: current.groups.map((group, index) => index === groupIndex ? { ...group, ...patch } : group),
    } : current);
  };

  const toggleMember = (groupIndex: number, student: Student, selected: boolean) => {
    const group = groupData?.groups[groupIndex];
    if (!group) return;
    const members = selected
      ? [...group.members, { student_id: student.student_id, name: student.name }]
      : group.members.filter((member) => member.student_id !== student.student_id);
    updateGroup(groupIndex, {
      members,
      leader_student_id: selected && !group.leader_student_id ? student.student_id
        : !selected && group.leader_student_id === student.student_id ? (members[0]?.student_id ?? '')
          : group.leader_student_id,
    });
  };

  const saveGroups = async () => {
    if (!groupData || savingGroups) return;
    setSavingGroups(true);
    setError('');
    try {
      const response = await api.courses.saveAssignmentGroups({
        action: 'save_groups',
        course_id: courseId,
        groups: groupData.groups.filter((group) => !group.has_submissions).map((group) => ({
          ...(group.id ? { id: group.id } : {}),
          session_period: group.session_period,
          name: group.name,
          leader_student_id: group.leader_student_id,
          member_ids: group.members.map((member) => member.student_id),
        })),
      }) as { success?: boolean; message?: string; data?: { groups: Group[] } };
      if (!response.success || !response.data) throw new Error(response.message || 'Unable to save groups.');
      const savedGroups = response.data.groups;
      setGroupData((current) => current ? { ...current, groups: savedGroups } : current);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to save groups.');
    } finally {
      setSavingGroups(false);
    }
  };

  const setGroupMode = async (assignment: Assignment, groupSubmission: boolean) => {
    setSavingModeId(assignment.id);
    setError('');
    try {
      const response = await api.courses.saveAssignmentGroups({
        action: 'set_assignment_mode',
        course_id: courseId,
        assignment_id: assignment.id,
        group_submission: groupSubmission,
      }) as { success?: boolean; message?: string };
      if (!response.success) throw new Error(response.message || 'Unable to update assignment mode.');
      setData((current) => current ? {
        ...current,
        assignments: current.assignments.map((item) => item.id === assignment.id
          ? { ...item, group_submission: groupSubmission }
          : item),
      } : current);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to update assignment mode.');
    } finally {
      setSavingModeId(null);
    }
  };

  return (
    <div className="space-y-5">
      <header className="border-b border-slate-100 pb-5">
        <Link href="/lecturer/courses" className="inline-flex items-center gap-2 text-xs font-bold text-slate-500"><ArrowLeft size={14} /> My courses</Link>
        <h1 className="mt-3 text-xl font-black uppercase tracking-tight text-slate-900">{data?.course.course ?? 'Course assignments'}</h1>
        {data?.course && <p className="mt-1 text-xs text-slate-500">{data.course.id} · {data.course.cohort_name}</p>}
      </header>
      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700">{error}</p>}
      <nav className="flex gap-2 border-b border-slate-200">
        <button type="button" onClick={() => setTab('assignments')} className={`border-b-2 px-4 py-3 text-xs font-black uppercase tracking-wide ${tab === 'assignments' ? 'border-blue-900 text-blue-900' : 'border-transparent text-slate-500'}`}>Assignments</button>
        <button type="button" onClick={() => setTab('groups')} className={`inline-flex items-center gap-2 border-b-2 px-4 py-3 text-xs font-black uppercase tracking-wide ${tab === 'groups' ? 'border-blue-900 text-blue-900' : 'border-transparent text-slate-500'}`}><Users size={14} /> Student groups</button>
      </nav>
      {loading ? <p className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm font-semibold text-slate-500">Loading assignments…</p>
        : tab === 'assignments' && data?.assignments.length ? (
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead className="bg-slate-50 text-[10px] font-black uppercase tracking-wider text-slate-500"><tr><th className="px-5 py-3">Assignment</th><th className="px-5 py-3">Due</th><th className="px-5 py-3">Max mark</th><th className="px-5 py-3">Submission type</th><th className="px-5 py-3">Submissions</th><th className="px-5 py-3">Awaiting mark</th><th className="px-5 py-3" /></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {data.assignments.map((assignment) => (
                    <tr key={assignment.id} className="hover:bg-slate-50">
                      <td className="px-5 py-4"><p className="font-bold text-slate-900">{assignment.name}</p><p className="mt-1 line-clamp-2 text-xs text-slate-500">{assignment.intro.replace(/<[^>]*>/g, ' ').trim()}</p></td>
                      <td className="px-5 py-4 text-xs text-slate-600">{assignment.due_at ? new Date(assignment.due_at * 1000).toLocaleDateString() : 'No deadline'}</td>
                      <td className="px-5 py-4 font-semibold text-slate-700">{assignment.maximum_grade}</td>
                      <td className="px-5 py-4"><label className="flex items-center gap-2 text-xs font-semibold text-slate-700"><input type="checkbox" checked={assignment.group_submission} disabled={savingModeId === assignment.id} onChange={(event) => void setGroupMode(assignment, event.target.checked)} /> Group submission</label>{savingModeId === assignment.id && <Loader2 className="mt-1 h-3.5 w-3.5 animate-spin text-blue-900" />}</td>
                      <td className="px-5 py-4 text-slate-700">{assignment.submission_count}</td>
                      <td className="px-5 py-4"><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${assignment.pending_count ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-800'}`}>{assignment.pending_count}</span></td>
                      <td className="px-5 py-4 text-right"><Link href={`/lecturer/courses/${encodeURIComponent(courseId)}/assignments/${assignment.id}`} className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white"><FileCheck2 size={14} /> Open marking</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : tab === 'assignments' && !error ? <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm font-semibold text-slate-500">No assignments are attached to this course.</p>
        : tab === 'groups' && groupData ? <section className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><h2 className="text-sm font-black text-slate-900">Course student groups</h2><p className="mt-1 text-xs text-slate-500">Groups are kept within the course session. Each student can be in one group per session.</p></div>
            <button type="button" onClick={() => setGroupData((current) => current ? {
              ...current,
              groups: [...current.groups, {
                id: null,
                session_period: current.session_periods[0] ?? 'morning',
                name: '',
                leader_student_id: '',
                has_submissions: false,
                members: [],
              }],
            } : current)} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700"><Plus size={14} /> Add group</button>
          </div>
          {!groupData.groups.length && <p className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">No groups have been created for this course.</p>}
          {groupData.groups.map((group, groupIndex) => {
            const groupStudents = groupData.students.filter((student) => student.session_period === group.session_period);
            return <article key={group.id ?? `new-${groupIndex}`} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="text-xs font-bold text-slate-600">Group name<input value={group.name} disabled={group.has_submissions} onChange={(event) => updateGroup(groupIndex, { name: event.target.value })} maxLength={120} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-900 disabled:bg-slate-100" /></label>
                <label className="text-xs font-bold text-slate-600">Course session<select value={group.session_period} disabled={group.has_submissions} onChange={(event) => updateGroup(groupIndex, { session_period: event.target.value, members: [], leader_student_id: '' })} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-900 disabled:bg-slate-100">{groupData.session_periods.map((period) => <option key={period} value={period}>{period}</option>)}</select></label>
                <label className="text-xs font-bold text-slate-600">Group leader<select value={group.leader_student_id} disabled={group.has_submissions} onChange={(event) => updateGroup(groupIndex, { leader_student_id: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-900 disabled:bg-slate-100"><option value="">Select a member</option>{group.members.map((member) => <option key={member.student_id} value={member.student_id}>{member.name}</option>)}</select></label>
              </div>
              {!group.has_submissions && <button type="button" onClick={() => setGroupData((current) => current ? {
                ...current,
                groups: current.groups.filter((_, index) => index !== groupIndex),
              } : current)} className="inline-flex items-center gap-1.5 text-xs font-bold text-red-700"><Trash2 size={13} /> Remove group</button>}
              {group.has_submissions && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">Locked because this group has submitted work; its membership and leader are preserved for grading.</p>}
              <fieldset disabled={group.has_submissions} className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                <legend className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Active students in this session</legend>
                {groupStudents.map((student) => {
                  const checked = group.members.some((member) => member.student_id === student.student_id);
                  const usedByOtherGroup = groupData.groups.some((other, index) => index !== groupIndex
                    && other.session_period === group.session_period
                    && other.members.some((member) => member.student_id === student.student_id));
                  return <label key={student.student_id} className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs ${usedByOtherGroup && !checked ? 'cursor-not-allowed border-slate-100 text-slate-400' : 'border-slate-200 text-slate-700'}`}>
                    <input type="checkbox" checked={checked} disabled={usedByOtherGroup && !checked} onChange={(event) => toggleMember(groupIndex, student, event.target.checked)} />
                    <span>{student.name}</span><span className="ml-auto font-mono text-[10px] text-slate-400">{student.student_id}</span>
                  </label>;
                })}
              </fieldset>
            </article>;
          })}
          <div className="flex justify-end"><button type="button" onClick={() => void saveGroups()} disabled={savingGroups} className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-xs font-black uppercase tracking-wide text-white disabled:opacity-50">{savingGroups ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save size={14} />} Save groups</button></div>
        </section> : null}
    </div>
  );
}
