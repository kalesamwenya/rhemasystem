"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";
import "react-quill-new/dist/quill.snow.css";
import {
  ArrowLeft,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Delete,
  Mail,
  MessageCircle,
  MoreVertical,
  PhoneCall,
  Search,
  Send,
  Smartphone,
  Users,
  History,
  X,
} from "lucide-react";
import { api } from "@/lib/api";

const QuillEditor = dynamic(() => import("react-quill-new"), { ssr: false });

type AudienceId = "students" | "applicants" | "website-contacts" | "followups";

type Channel = "sms" | "whatsapp" | "email" | "call";
type CommunicationsTab = "compose" | "activity" | "followups";
type FollowupDialogMode = "schedule" | "status" | "close";
type FollowupSortColumn = "student_name" | "session_date" | "status" | "followup_at";

type Contact = {
  id: string;
  student_id?: string;
  name: string;
  organization: string;
  audience: AudienceId;
  email: string;
  phone: string;
  notes: string;
  reason_items?: FollowupReason[];
};

type FollowupReason = { type: string; text: string };

type HistoryEntry = {
  id: number;
  contact_name: string;
  channel: Channel;
  status: string;
  body: string;
};

type IncomingCall = {
  id: number;
  caller_number: string;
  status: string;
  duration_seconds?: number;
  created_at: string;
};

type AttendanceFollowup = {
  id: number;
  student_id: string;
  student_name: string;
  course_name: string;
  cohort_name: string;
  session_date: string;
  status: "open" | "scheduled" | "completed";
  followup_at: string | null;
  followup_note: string | null;
  reason_type: "sick" | "emergency" | "other" | null;
  student_reason: string | null;
  sick_note_path: string | null;
  response_submitted_at: string | null;
};

const audienceOptions = [
  { id: "students", label: "Students" },
  { id: "applicants", label: "Applicants" },
  { id: "website-contacts", label: "Website contact messages" },
  { id: "followups", label: "Student follow-up" },
] as const;

const channels = [
  { id: "sms", label: "SMS", icon: Smartphone },
  { id: "whatsapp", label: "WhatsApp", icon: MessageCircle },
  { id: "email", label: "Email", icon: Mail },
  { id: "call", label: "Call", icon: PhoneCall },
] as const;

const dialKeys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"];
const editorModules = {
  toolbar: [
    ["bold", "italic", "underline"],
    [{ header: [2, 3, false] }],
    [{ list: "ordered" }, { list: "bullet" }],
    ["link"],
    ["clean"],
  ],
};

const formatInitials = (name = "") =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase() || "N";

function phoneNumberToE164(value: string): string {
  const trimmed = value.trim();
  if (trimmed.startsWith("+")) return trimmed.replace(/[^\d+]/g, "");
  const digits = trimmed.replace(/\D/g, "");
  if (digits.startsWith("260") && digits.length === 12) return `+${digits}`;
  if (digits.startsWith("0") && digits.length === 10) return `+260${digits.slice(1)}`;
  return digits;
}

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character] || character);

function createFollowupDraft(contact: Contact) {
  const reasonItems = contact.reason_items?.length
    ? contact.reason_items
    : contact.notes.split(" · ").filter(Boolean).map((text) => ({ type: "other", text }));
  const groupForType = (type: string) => {
    if (type.startsWith("missed_") || type.startsWith("failed_")) return "Academic progress";
    if (type === "tuition_balance" || type === "liability") return "Fees and balances";
    if (type === "code_violation" || type === "service_hours") return "Student affairs";
    if (type === "missed_class" || type === "late_slip") return "Attendance";
    return "Student record";
  };
  const groups = new Map<string, string[]>();
  for (const reason of reasonItems) {
    const heading = groupForType(reason.type);
    groups.set(heading, [...(groups.get(heading) ?? []), reason.text]);
  }
  const sections = [...groups].map(([heading, items]) => `
    <h3>${escapeHtml(heading)}</h3>
    <ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
  `).join("");
  return {
    subject: `Student support follow-up — ${contact.name} (${contact.student_id || "student"})`,
    html: `<p>Dear ${escapeHtml(contact.name)},</p>
      <p>We are reaching out from Emit Academy / Rhema Bible School to support you with the following items in your student record:</p>
      ${sections}
      <p>Please review these items and reply if anything is incorrect, already resolved, or if you need help planning the next steps. Our team is available to support you.</p>
      <p>Kind regards,<br>Student Support Team<br>Emit Academy / Rhema Bible School</p>`,
  };
}

function messageTextFromHtml(html: string, whatsapp = false): string {
  const parsed = new DOMParser().parseFromString(html, "text/html");
  const render = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent || "";
    if (!(node instanceof HTMLElement)) return Array.from(node.childNodes, render).join("");

    const content = Array.from(node.childNodes, render).join("");
    switch (node.tagName) {
      case "BR": return "\n";
      case "LI": return `• ${content.trim()}\n`;
      case "P":
      case "DIV": return `${content.trim()}\n\n`;
      case "H1":
      case "H2":
      case "H3": return `${whatsapp ? "*" : ""}${content.trim()}${whatsapp ? "*" : ""}\n`;
      case "STRONG":
      case "B": return whatsapp ? `*${content}*` : content;
      case "EM":
      case "I": return whatsapp ? `_${content}_` : content;
      case "A": {
        const href = (node as HTMLAnchorElement).href;
        return href ? `${content} (${href})` : content;
      }
      default: return content;
    }
  };
  return render(parsed.body).replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

export default function CommunicationsPage() {
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [incomingCalls] = useState<IncomingCall[]>([]);
  const [activeTab, setActiveTab] = useState<CommunicationsTab>("compose");
  const [audiencePage, setAudiencePage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadErrors, setLoadErrors] = useState<Partial<Record<AudienceId, string>>>({});
  const [loadWarnings, setLoadWarnings] = useState<string[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [activeAudience, setActiveAudience] = useState<AudienceId>("students");
  const [channel, setChannel] = useState<Channel>("sms");
  const [message, setMessage] = useState("");
  const [emailSubject, setEmailSubject] = useState("Message from Emit Academy");
  const [dialNumber, setDialNumber] = useState("");
  const [search, setSearch] = useState("");
  const [notice, setNotice] = useState("");
  const [attendanceFollowups, setAttendanceFollowups] = useState<AttendanceFollowup[]>([]);
  const [followupPage, setFollowupPage] = useState(1);
  const [followupSearch, setFollowupSearch] = useState("");
  const [followupStatusFilter, setFollowupStatusFilter] = useState<"all" | AttendanceFollowup["status"]>("all");
  const [followupSortColumn, setFollowupSortColumn] = useState<FollowupSortColumn>("status");
  const [followupSortDirection, setFollowupSortDirection] = useState<"asc" | "desc">("asc");
  const [followupsLoading, setFollowupsLoading] = useState(false);
  const [followupError, setFollowupError] = useState("");
  const [followupSavingId, setFollowupSavingId] = useState<number | null>(null);
  const [followupDates, setFollowupDates] = useState<Record<number, string>>({});
  const [activeFollowup, setActiveFollowup] = useState<AttendanceFollowup | null>(null);
  const [followupDialogMode, setFollowupDialogMode] = useState<FollowupDialogMode>("schedule");
  const [followupDialogStatus, setFollowupDialogStatus] = useState<AttendanceFollowup["status"]>("open");
  const [followupDialogNote, setFollowupDialogNote] = useState("");
  const followupPageSize = 5;
  const visibleFollowups = useMemo(() => {
    const query = followupSearch.trim().toLowerCase();
    return attendanceFollowups
      .filter((item) => followupStatusFilter === "all" || item.status === followupStatusFilter)
      .filter((item) => !query || [
        item.student_name,
        item.student_id,
        item.course_name,
        item.cohort_name,
        item.session_date,
        item.reason_type || "",
        item.student_reason || "",
        item.followup_note || "",
        item.status,
      ].join(" ").toLowerCase().includes(query))
      .sort((left, right) => {
        let comparison = 0;
        if (followupSortColumn === "student_name") {
          comparison = left.student_name.localeCompare(right.student_name, undefined, { sensitivity: "base" });
        } else if (followupSortColumn === "session_date") {
          comparison = left.session_date.localeCompare(right.session_date);
        } else if (followupSortColumn === "status") {
          const statusOrder = { open: 0, scheduled: 1, completed: 2 };
          comparison = statusOrder[left.status] - statusOrder[right.status];
        } else {
          if (!left.followup_at && right.followup_at) comparison = 1;
          else if (left.followup_at && !right.followup_at) comparison = -1;
          else if (left.followup_at && right.followup_at) {
            comparison = Date.parse(left.followup_at.replace(" ", "T")) - Date.parse(right.followup_at.replace(" ", "T"));
          }
        }
        if (comparison === 0) comparison = left.student_name.localeCompare(right.student_name, undefined, { sensitivity: "base" });
        return followupSortDirection === "asc" ? comparison : -comparison;
      });
  }, [attendanceFollowups, followupSearch, followupSortColumn, followupSortDirection, followupStatusFilter]);
  const followupPageCount = Math.max(1, Math.ceil(visibleFollowups.length / followupPageSize));
  const visibleFollowupPage = Math.min(followupPage, followupPageCount);
  const paginatedFollowups = visibleFollowups.slice(
    (visibleFollowupPage - 1) * followupPageSize,
    visibleFollowupPage * followupPageSize,
  );

  const toggleFollowupSort = (column: FollowupSortColumn) => {
    if (followupSortColumn === column) {
      setFollowupSortDirection((direction) => direction === "asc" ? "desc" : "asc");
    } else {
      setFollowupSortColumn(column);
      setFollowupSortDirection("asc");
    }
    setFollowupPage(1);
  };

  useEffect(() => {
    const load = async () => {
      const [studentResult, applicantResult, contactResult, followupResult] = await Promise.allSettled([
        api.students.adminRoster() as Promise<{ data?: Array<{ student_id: string; name: string; class: string; email?: string; phone?: string }>; warnings?: string[] }>,
        api.admissions.list() as Promise<{ data?: Array<{ id: string; applicant_name: string; applicant_email: string; applicant_phone?: string; program?: string; student_id?: string | null }> }>,
        api.contactMessages.list() as Promise<{ data?: Array<{ id: number; name: string; email: string; phone?: string; enquiry?: string; page_path?: string }> }>,
        api.students.communicationFollowups() as Promise<{ data?: Array<{ student_id: string; name: string; class: string; reasons: string[]; reason_items?: FollowupReason[] }> }>,
      ]);
      const errors: Partial<Record<AudienceId, string>> = {};
      const errorMessage = (result: PromiseSettledResult<unknown>, fallback: string) => (
        result.status === "rejected"
          ? result.reason instanceof Error ? result.reason.message : fallback
          : ""
      );
      errors.students = errorMessage(studentResult, "Unable to load the student roster.");
      errors.applicants = errorMessage(applicantResult, "Unable to load applicants.");
      errors["website-contacts"] = errorMessage(contactResult, "Unable to load website contact messages.");
      errors.followups = errorMessage(followupResult, "Unable to load student follow-up records.");

      const students = studentResult.status === "fulfilled" ? studentResult.value.data ?? [] : [];
      const studentById = new Map(students.map((student) => [student.student_id, student]));
      const studentContacts: Contact[] = students.map((student) => ({
        id: `student:${student.student_id}`,
        student_id: student.student_id,
        name: student.name,
        organization: student.class ? `Cohort ${student.class}` : "Student",
        audience: "students",
        email: student.email || "",
        phone: student.phone || "",
        notes: "",
      }));
      const applicantContacts: Contact[] = applicantResult.status === "fulfilled"
        ? (applicantResult.value.data ?? [])
          .filter((applicant) => !applicant.student_id)
          .map((applicant) => ({
            id: `applicant:${applicant.id}`,
            name: applicant.applicant_name,
            organization: applicant.program || "Applicant",
            audience: "applicants",
            email: applicant.applicant_email || "",
            phone: applicant.applicant_phone || "",
            notes: "",
          }))
        : [];
      const contactMessages = contactResult.status === "fulfilled" ? contactResult.value.data ?? [] : [];
      const seenWebsiteContacts = new Set<string>();
      const websiteLeads = contactMessages.filter((lead) => {
        const identity = lead.email?.trim().toLowerCase() || lead.phone?.replace(/\D/g, "") || String(lead.id);
        if (seenWebsiteContacts.has(identity)) return false;
        seenWebsiteContacts.add(identity);
        return true;
      });
      const websiteContacts: Contact[] = websiteLeads.map((lead) => ({
        id: `website-contact:${lead.id}`,
        name: lead.name,
        organization: lead.page_path ? `Website · ${lead.page_path}` : "Website contact form",
        audience: "website-contacts",
        email: lead.email || "",
        phone: lead.phone || "",
        notes: lead.enquiry || "",
      }));
      const followupContacts: Contact[] = followupResult.status === "fulfilled"
        ? (followupResult.value.data ?? []).map((student) => {
          const rosterRecord = studentById.get(student.student_id);
          return {
            id: `followup:${student.student_id}`,
            student_id: student.student_id,
            name: rosterRecord?.name || student.name,
            organization: `Cohort ${rosterRecord?.class || student.class || "—"} · ${student.reasons.length} follow-up reason(s)`,
            audience: "followups",
            email: rosterRecord?.email || "",
            phone: rosterRecord?.phone || "",
            notes: student.reasons.join(" · "),
            reason_items: student.reason_items,
          };
        })
        : [];

      setContacts([...studentContacts, ...applicantContacts, ...websiteContacts, ...followupContacts]);
      setLoadErrors(errors);
      setLoadWarnings(studentResult.status === "fulfilled" ? studentResult.value.warnings ?? [] : []);
      setLoading(false);
    };
    void load();
  }, []);

  useEffect(() => {
    if (activeTab !== "followups") return;
    (api.attendance.followups() as Promise<{ data: AttendanceFollowup[] }>)
      .then((response) => {
        setAttendanceFollowups(response.data);
        setFollowupPage(1);
        setFollowupDates(Object.fromEntries(response.data.map((item) => [
          item.id,
          item.followup_at ? item.followup_at.slice(0, 16).replace(" ", "T") : "",
        ])));
      })
      .catch((reason: unknown) => setFollowupError(reason instanceof Error ? reason.message : "Unable to load attendance follow-ups."))
      .finally(() => setFollowupsLoading(false));
  }, [activeTab]);

  const openFollowupEditor = (item: AttendanceFollowup, mode: FollowupDialogMode) => {
    setFollowupError("");
    setActiveFollowup(item);
    setFollowupDialogMode(mode);
    setFollowupDialogStatus(mode === "schedule" ? "scheduled" : mode === "close" ? "completed" : item.status);
    setFollowupDialogNote(item.followup_note || "");
  };

  const saveAttendanceFollowup = async (
    item: AttendanceFollowup,
    status: AttendanceFollowup["status"],
    note: string,
  ) => {
    setFollowupSavingId(item.id);
    setFollowupError("");
    const scheduledDate = followupDates[item.id] || "";
    try {
      await api.attendance.saveFollowup({
        id: item.id,
        status,
        followup_at: status === "scheduled" ? scheduledDate : "",
        followup_note: note,
      });
      setAttendanceFollowups((current) => current.map((entry) => entry.id === item.id
        ? {
          ...entry,
          status,
          followup_at: status === "scheduled" ? scheduledDate.replace("T", " ") + ":00" : null,
          followup_note: note || null,
        }
        : entry));
      setActiveFollowup(null);
      setNotice(status === "scheduled"
        ? `Follow-up scheduled for ${item.student_name}.`
        : status === "completed" ? "Follow-up case closed." : "Follow-up status updated.");
    } catch (reason) {
      setFollowupError(reason instanceof Error ? reason.message : "Unable to update this follow-up.");
    } finally {
      setFollowupSavingId(null);
    }
  };

  const downloadSickNote = async (item: AttendanceFollowup) => {
    try {
      const blob = await api.attendance.followupSickNote(item.id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `attendance-sick-note-${item.id}`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (reason) {
      setFollowupError(reason instanceof Error ? reason.message : "Unable to download the sick note.");
    }
  };

  const filtered = useMemo(() => contacts.filter((item) => {
    const searchText = `${item.name} ${item.organization} ${item.email} ${item.phone} ${item.notes}`.toLowerCase();
    return item.audience === activeAudience && searchText.includes(search.trim().toLowerCase());
  }), [activeAudience, contacts, search]);

  const selectedContacts = contacts.filter((contactItem) => selectedIds.includes(contactItem.id));
  const validEmailContacts = selectedContacts.filter((item) => item.email);
  const audiencePageSize = 6;
  const audiencePageCount = Math.max(1, Math.ceil(filtered.length / audiencePageSize));
  const visibleAudiencePage = Math.min(audiencePage, audiencePageCount);
  const paginatedContacts = filtered.slice((visibleAudiencePage - 1) * audiencePageSize, visibleAudiencePage * audiencePageSize);

  const toggleContactSelection = (id: string) => {
    const selectedContact = contacts.find((item) => item.id === id);
    if (!selectedContact || selectedContact.audience !== activeAudience) return;
    const wasSelected = selectedIds.includes(id);
    const nextSelectedIds = wasSelected
      ? selectedIds.filter((selectedId) => selectedId !== id)
      : selectedContact.audience === "followups"
        ? [id]
        : [...selectedIds, id];
    setSelectedIds(nextSelectedIds);
    const nextDialContact = contacts.find((item) => item.id === nextSelectedIds[nextSelectedIds.length - 1]);
    setDialNumber(nextDialContact?.phone || "");
    if (selectedContact.audience === "followups") {
      if (wasSelected) {
        setMessage("");
        setEmailSubject("Message from Emit Academy");
      } else {
        const draft = createFollowupDraft(selectedContact);
        setMessage(draft.html);
        setEmailSubject(draft.subject);
      }
    }
    setNotice("");
  };

  const placeCall = async () => {
    const cleanNumber = dialNumber.trim();
    if (!cleanNumber) {
      setNotice("Enter a phone number before placing the call.");
      return;
    }

    const normalizedNumber = phoneNumberToE164(cleanNumber);
    const callMessage = messageTextFromHtml(message);
    if (!/^\+[1-9]\d{7,14}$/.test(normalizedNumber)) {
      setNotice("Enter the recipient number in international E.164 format, for example +260XXXXXXXXX.");
      return;
    }
    if (!callMessage) {
      setNotice("Write the voice reminder before placing the call.");
      return;
    }
    if (!window.confirm(`Place an automated Twilio call to ${normalizedNumber}?`)) return;

    try {
      const response = await api.twilio.send({
        channel: "call",
        to: normalizedNumber,
        message: callMessage,
      }) as { message?: string };
      setHistory((current) => [{
        id: Date.now(),
        contact_name: cleanNumber,
        channel: "call",
        status: "call started",
        body: callMessage,
      }, ...current]);
      setNotice(response.message || `Twilio call started for ${normalizedNumber}.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to start the Twilio call.");
    }
  };

  const execute = async () => {
    if (channel === "call") {
      await placeCall();
      return;
    }

    if (!selectedContacts.length) {
      setNotice("Select at least one contact from the active group first.");
      return;
    }

    const messageText = messageTextFromHtml(message, channel === "whatsapp");
    if (!messageText) {
      setNotice(`Write a ${channel} message first.`);
      return;
    }

    if (channel === "sms") {
      if (selectedContacts.length > 50) {
        setNotice("Send SMS to no more than 50 recipients at a time.");
        return;
      }
      const recipients = selectedContacts.map((item) => phoneNumberToE164(item.phone));
      if (recipients.some((phone) => !/^\+[1-9]\d{7,14}$/.test(phone))) {
        setNotice("Every selected SMS recipient needs a phone number in international E.164 format.");
        return;
      }
      if (!window.confirm(`Send this SMS through Twilio to ${recipients.length} recipient(s)?`)) return;
      try {
        const response = await api.twilio.send({
          channel: "sms",
          recipients,
          message: messageText,
        }) as { message?: string; data?: Array<{ success: boolean }> };
        const accepted = response.data?.filter((item) => item.success).length ?? 0;
        const failed = (response.data?.length ?? 0) - accepted;
        setHistory((current) => [{
          id: Date.now(),
          contact_name: `${accepted} SMS recipient(s)`,
          channel: "sms",
          status: failed ? `${accepted} accepted, ${failed} failed` : "sent",
          body: messageText,
        }, ...current]);
        setNotice(response.message || `Twilio accepted ${accepted} SMS message(s).`);
      } catch (error) {
        setNotice(error instanceof Error ? error.message : "Unable to send SMS through Twilio.");
      }
      return;
    }

    const hasMultipleRecipients = selectedContacts.length > 1;
    if (channel === "whatsapp" && hasMultipleRecipients) {
      setNotice(`Select one contact at a time to open a ${channel === "whatsapp" ? "WhatsApp" : "SMS"} draft.`);
      return;
    }
    const recipient = selectedContacts[0];
    const encodedMessage = encodeURIComponent(messageText);
    let destination = "";
    if (channel === "email") {
      if (!emailSubject.trim()) {
        setNotice("Enter a subject before opening the email draft.");
        return;
      }
      const emailAddresses = validEmailContacts.map((item) => item.email).filter(Boolean);
      if (emailAddresses.length !== selectedContacts.length) {
        setNotice("Every selected contact needs an email address before opening an email draft.");
        return;
      }
      destination = `mailto:?bcc=${encodeURIComponent(emailAddresses.join(","))}&subject=${encodeURIComponent(emailSubject.trim())}&body=${encodedMessage}`;
    } else {
      const number = recipient.phone.replace(/[^\d+]/g, "");
      if (!number) {
        setNotice("The selected contact has no phone number on record.");
        return;
      }
      destination = `https://wa.me/${number.replace(/^\+/, "")}?text=${encodedMessage}`;
    }

    setHistory((current) => [{
      id: Date.now(),
      contact_name: channel === "email" ? `${validEmailContacts.length} selected contact(s)` : recipient.name,
      channel,
      status: "draft opened",
      body: messageText,
    }, ...current]);
    setNotice(`Opening a ${channel.toUpperCase()} draft for ${channel === "email" ? `${validEmailContacts.length} selected contact(s)` : recipient.name}.`);
    window.open(destination, "_blank", "noopener,noreferrer");
  };

  const pressDialKey = (key: string) => setDialNumber((current) => `${current}${key}`);
  const removeDialDigit = () => setDialNumber((current) => current.slice(0, -1));

  return (
    <main className="mx-auto w-full min-w-0 max-w-screen-2xl space-y-6 pb-8">
      <header className="flex flex-col justify-between gap-5 rounded-3xl bg-slate-950 p-8 text-white shadow-xl sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-black uppercase tracking-[0.22em] text-amber-300">Communications hub</p>
          <h1 className="mt-2 text-3xl font-black">Audience contact centre</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-300">
            Contact students, applicants, website contacts, or students needing follow-up. Select one group at a time to keep recipients separate.
          </p>
        </div>
      </header>

      {notice && (
        <div role="status" className="rounded-2xl border border-blue-200 bg-blue-50 p-4 text-sm font-bold text-blue-800">
          {notice}
        </div>
      )}

      <nav className="flex flex-wrap gap-2 rounded-2xl border border-slate-200 bg-white p-2 shadow-sm" aria-label="Communication workspace tabs">
        {[
          { id: "compose" as const, label: "Compose", icon: Send },
          { id: "activity" as const, label: "Activity history", icon: History },
          { id: "followups" as const, label: "Attendance follow-ups", icon: Clock3 },
        ].map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" aria-pressed={activeTab === id} onClick={() => { setActiveTab(id); if (id === "followups") { setFollowupsLoading(true); setFollowupError(""); setFollowupPage(1); } }} className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-black transition ${activeTab === id ? "bg-slate-950 text-white" : "text-slate-700 hover:bg-slate-100"}`}>
            <Icon className="h-4 w-4" /> {label}
          </button>
        ))}
      </nav>

      <div className={`grid min-w-0 grid-cols-1 gap-4 xl:gap-6 lg:grid-cols-[minmax(17rem,0.85fr)_minmax(0,1.15fr)] ${activeTab === "compose" ? "" : "hidden"}`}>
        <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <h2 className="inline-flex items-center gap-2 text-lg font-black text-slate-900"><Users className="h-5 w-5 text-red-600" /> Audience groups</h2>
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold uppercase tracking-wide text-slate-600">One group at a time</span>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2">
            {audienceOptions.map((item) => {
              const active = activeAudience === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    if (activeAudience === item.id) return;
                    setActiveAudience(item.id);
                    setSelectedIds([]);
                    setDialNumber("");
                    setMessage("");
                    setAudiencePage(1);
                    setNotice("");
                  }}
                  className={`flex items-center justify-between rounded-2xl border px-3 py-2.5 text-sm font-bold transition ${
                    active ? "border-slate-900 bg-slate-950 text-white" : "border-slate-200 bg-slate-50 text-slate-700 hover:border-red-200 hover:bg-red-50"
                  }`}
                >
                  <span>{item.label}</span>
                  {active && <Check className="h-4 w-4" />}
                </button>
              );
            })}
          </div>

          <div className="relative mt-5">
            <Search className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search recipients"
              className="w-full rounded-xl bg-slate-50 py-3 pl-9 pr-3 text-sm outline-none ring-1 ring-slate-200 focus:ring-2 focus:ring-red-500"
            />
          </div>

          {loadErrors[activeAudience] && <div role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{loadErrors[activeAudience]}</div>}
          {activeAudience === "students" && loadWarnings.map((warning) => <div key={warning} role="status" className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">{warning}</div>)}
          <div className="mt-5 space-y-2">
            {loading ? <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm text-slate-500">Loading {audienceOptions.find((item) => item.id === activeAudience)?.label.toLowerCase()}...</div> : filtered.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm text-slate-500">
                {loadErrors[activeAudience] ? "The contact list could not be loaded." : "No contacts match this group and search."}
              </div>
            ) : (
              paginatedContacts.map((item) => {
                const selected = selectedIds.includes(item.id);
                return (
                  <button
                    type="button"
                    key={item.id}
                    onClick={() => toggleContactSelection(item.id)}
                    className={`flex w-full items-center gap-3 rounded-2xl p-3 text-left transition ${
                      selected ? "bg-slate-950 text-white" : "bg-slate-50 text-slate-800 hover:bg-red-50"
                    }`}
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-100 text-xs font-black text-red-700">
                      {formatInitials(item.name)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <strong className="block truncate">{item.name}</strong>
                      <small className="block truncate text-xs opacity-75">{item.organization || "No organisation"}</small>
                      {activeAudience === "followups" && <small className="block truncate text-xs opacity-75">{item.notes}</small>}
                    </span>
                    <span className="rounded-full bg-white/10 px-2 py-1 text-[10px] font-black uppercase tracking-wide">{audienceOptions.find((group) => group.id === item.audience)?.label}</span>
                    <span
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${
                        selected ? "border-emerald-300 bg-emerald-500 text-white" : "border-slate-300 text-transparent"
                      }`}
                      aria-label={selected ? "Selected" : "Not selected"}
                    >
                      <Check className="h-4 w-4" />
                    </span>
                  </button>
                );
              })
            )}
          </div>
          {!loading && filtered.length > 0 && <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3"><span className="text-[11px] font-semibold text-slate-400">{(visibleAudiencePage - 1) * audiencePageSize + 1}-{Math.min(visibleAudiencePage * audiencePageSize, filtered.length)} of {filtered.length}</span><div className="flex items-center gap-2"><button type="button" disabled={visibleAudiencePage === 1} onClick={() => setAudiencePage((page) => Math.max(1, page - 1))} className="rounded-lg border border-slate-200 p-1.5 text-slate-600 disabled:opacity-40" aria-label="Previous audience page"><ChevronLeft className="h-3.5 w-3.5" /></button><span className="text-[11px] font-bold text-slate-500">{visibleAudiencePage}/{audiencePageCount}</span><button type="button" disabled={visibleAudiencePage === audiencePageCount} onClick={() => setAudiencePage((page) => Math.min(audiencePageCount, page + 1))} className="rounded-lg border border-slate-200 p-1.5 text-slate-600 disabled:opacity-40" aria-label="Next audience page"><ChevronRight className="h-3.5 w-3.5" /></button></div></div>}
        </section>

        <section className="min-w-0 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-black uppercase tracking-[0.22em] text-slate-500">Message composer</p>
              <h2 className="mt-1 text-2xl font-black text-slate-900">Send formal communication</h2>
            </div>
            <div className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-black uppercase tracking-[0.16em] text-emerald-700">
              {selectedIds.length} selected
            </div>
          </div>

          <div className="mt-5 flex flex-wrap gap-3">
            {channels.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setChannel(id)}
                className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-bold transition ${
                  channel === id ? "border-slate-900 bg-slate-950 text-white" : "border-slate-200 bg-slate-50 text-slate-700 hover:border-red-200 hover:bg-red-50"
                }`}
              >
                <Icon className="h-4 w-4" /> {label}
              </button>
            ))}
          </div>

          <div className="mt-5 rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <p className="text-xs font-black uppercase tracking-[0.22em] text-slate-500">Recipients</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {selectedContacts.length ? (
                selectedContacts.map((item) => (
                  <span key={item.id} className="flex flex-col rounded-xl border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-700">
                    {item.name}
                    <span className="font-normal text-slate-500">
                      {channel === "email" ? item.email || "No email on record" : item.phone || "No phone number on record"}
                    </span>
                    {activeAudience === "followups" && <span className="mt-1 max-w-64 text-left font-normal text-slate-500">{item.notes}</span>}
                  </span>
                ))
              ) : (
                <span className="text-sm text-slate-500">No recipients selected yet.</span>
              )}
            </div>
          </div>

          {channel === "call" ? (
            <div className="mt-5 rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <label className="block text-sm font-bold text-slate-700">
                Number to call
                <input
                  value={dialNumber}
                  onChange={(event) => setDialNumber(event.target.value.replace(/[^0-9+*#() .-]/g, ""))}
                  inputMode="tel"
                  placeholder="+233 20 000 0000"
                  className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-center text-xl font-black tracking-[0.08em] text-slate-900 outline-none focus:border-red-500"
                />
              </label>

              <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4">
                {dialKeys.map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => pressDialKey(key)}
                    aria-label={`Dial ${key}`}
                    className="h-10 rounded-xl border border-slate-200 bg-white text-lg font-black text-slate-800 shadow-sm hover:border-red-400 hover:bg-red-50"
                  >
                    {key}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setDialNumber("")}
                  aria-label="Clear phone number"
                  className="flex h-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:border-red-300 hover:bg-red-50"
                >
                  <Delete className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={() => pressDialKey("+")}
                  aria-label="Add plus sign"
                  className="h-10 rounded-xl border border-slate-200 bg-white text-lg font-black text-slate-800 hover:border-red-400 hover:bg-red-50"
                >
                  +
                </button>
                <button
                  type="button"
                  onClick={removeDialDigit}
                  aria-label="Delete last digit"
                  className="flex h-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:border-red-400 hover:bg-red-50"
                >
                  <ArrowLeft className="h-5 w-5" />
                </button>
              </div>

              <p className="mt-3 text-xs text-slate-500">Enter an international E.164 number. Add the voice reminder in the message field below.</p>
            </div>
          ) : channel === "email" ? (
            <label className="mt-5 block text-sm font-bold text-slate-700">
              Email content
              <textarea
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                rows={8}
                placeholder="Subject: Update from Godfrey Academy\n\nDear [Name],\n\nWe are sharing an important update..."
                className="mt-2 w-full rounded-2xl border border-slate-200 bg-slate-50 px-3 py-3 text-sm text-slate-700 outline-none transition focus:border-red-500 focus:bg-white"
              />
            </label>
          ) : (
            <label className="mt-5 block text-sm font-bold text-slate-700">
              Message
              <textarea
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                rows={8}
                placeholder="Dear [Name],\n\nWe are sharing an important update..."
                className="mt-2 w-full rounded-2xl border border-slate-200 bg-slate-50 px-3 py-3 text-sm text-slate-700 outline-none transition focus:border-red-500 focus:bg-white"
              />
            </label>
          )}

          <div className="mt-6 flex items-center justify-between gap-4 border-t border-slate-200 pt-5">
            <div className="text-sm text-slate-500">
              <Clock3 className="mr-1 inline h-4 w-4" />
              {channel === "call" ? "A Twilio voice call will read your reminder to the recipient." : channel === "sms" ? "SMS is sent through the school’s configured Twilio account (up to 50 recipients)." : channel === "whatsapp" ? "Choose one contact to open a pre-addressed WhatsApp draft." : "Email drafts are addressed only to selected contacts in this group."}
            </div>
            <button
              type="button"
              onClick={execute}
              className="inline-flex items-center gap-2 rounded-2xl bg-red-600 px-5 py-3 text-sm font-black text-white transition hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {channel === "call" ? <PhoneCall className="h-4 w-4" /> : <Send className="h-4 w-4" />} {channel === "call" ? "Place Twilio call" : channel === "email" ? "Open email draft" : channel === "whatsapp" ? "Open WhatsApp draft" : "Send SMS with Twilio"}
            </button>
          </div>
        </section>
      </div>

      <section className={`${activeTab === "activity" ? "" : "hidden"} rounded-3xl border border-slate-200 bg-white p-5 shadow-sm`}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-black text-slate-900">Recent communication history</h2>
          <span className="text-xs font-black uppercase tracking-[0.22em] text-slate-500">{history.length} items</span>
        </div>

        <div className="mt-4 space-y-3">
          {history.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-5 text-sm text-slate-500">No communication has been logged yet.</div>
          ) : (
            history.slice(0, 8).map((item) => (
              <div key={item.id} className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="text-sm font-black text-slate-900">{item.contact_name || "Unknown recipient"}</div>
                  <div className="text-xs uppercase tracking-[0.18em] text-slate-500">{item.channel} • {item.status}</div>
                </div>
                <div className="text-sm text-slate-600">{item.body ? item.body.slice(0, 80) : "No message"}</div>
              </div>
            ))
          )}
        </div>
      </section>

      <section className={`${activeTab === "activity" ? "" : "hidden"} rounded-3xl border border-slate-200 bg-white p-5 shadow-sm`}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-black text-slate-900">Incoming calls</h2>
          <span className="text-xs font-black uppercase tracking-[0.22em] text-slate-500">{incomingCalls.length} calls</span>
        </div>
        <div className="mt-4 space-y-3">
          {incomingCalls.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-5 text-sm text-slate-500">No incoming calls have been received yet.</div>
          ) : (
            incomingCalls.slice(0, 8).map((call) => (
              <div key={call.id} className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="text-sm font-black text-slate-900">{call.caller_number}</div>
                  <div className="text-xs uppercase tracking-[0.18em] text-slate-500">{call.status} • {call.created_at}</div>
                </div>
                <div className="text-sm text-slate-600">{call.duration_seconds ? `${call.duration_seconds}s` : "Duration unavailable"}</div>
              </div>
            ))
          )}
        </div>
      </section>

      <section className={`${activeTab === "followups" ? "" : "hidden"} space-y-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm`}>
        <div>
          <h2 className="text-lg font-black text-slate-900">Missed-session follow-ups</h2>
          <p className="mt-1 text-sm text-slate-600">Review absence explanations and sick notes, update case status, and schedule follow-ups with an internal note.</p>
        </div>
        {followupError && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{followupError}</div>}
        {!followupsLoading && attendanceFollowups.length > 0 && (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <label className="block flex-1 text-xs font-bold text-slate-600">
              Search follow-ups
              <span className="relative mt-1 block">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={followupSearch}
                  onChange={(event) => {
                    setFollowupSearch(event.target.value);
                    setFollowupPage(1);
                  }}
                  placeholder="Student, ID, course, explanation, or note"
                  className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-9 pr-3 text-sm font-normal text-slate-800 outline-none focus:border-blue-700"
                />
              </span>
            </label>
            <label className="block text-xs font-bold text-slate-600 sm:w-48">
              Filter by status
              <select
                value={followupStatusFilter}
                onChange={(event) => {
                  setFollowupStatusFilter(event.target.value as typeof followupStatusFilter);
                  setFollowupPage(1);
                }}
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-normal text-slate-800"
              >
                <option value="all">All statuses</option>
                <option value="open">Open</option>
                <option value="scheduled">Scheduled</option>
                <option value="completed">Closed</option>
              </select>
            </label>
            <p className="pb-2 text-xs font-semibold text-slate-500">
              {visibleFollowups.length} of {attendanceFollowups.length} cases
            </p>
          </div>
        )}
        {followupsLoading ? (
          <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">Loading attendance follow-ups…</div>
        ) : attendanceFollowups.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">There are no missed-session follow-ups to review.</div>
        ) : visibleFollowups.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">No follow-ups match the current search and status filter.</div>
        ) : (
          <div className="space-y-4">
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[1050px] border-collapse text-left">
                <thead className="bg-slate-50 text-[10px] font-black uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3" aria-sort={followupSortColumn === "student_name" ? followupSortDirection === "asc" ? "ascending" : "descending" : "none"}>
                      <button type="button" onClick={() => toggleFollowupSort("student_name")} className="inline-flex items-center gap-1.5 hover:text-slate-900">
                        Student {followupSortColumn === "student_name" ? followupSortDirection === "asc" ? <ArrowUp className="h-3.5 w-3.5" /> : <ArrowDown className="h-3.5 w-3.5" /> : <ArrowUpDown className="h-3.5 w-3.5" />}
                      </button>
                    </th>
                    <th className="px-4 py-3" aria-sort={followupSortColumn === "session_date" ? followupSortDirection === "asc" ? "ascending" : "descending" : "none"}>
                      <button type="button" onClick={() => toggleFollowupSort("session_date")} className="inline-flex items-center gap-1.5 hover:text-slate-900">
                        Missed session {followupSortColumn === "session_date" ? followupSortDirection === "asc" ? <ArrowUp className="h-3.5 w-3.5" /> : <ArrowDown className="h-3.5 w-3.5" /> : <ArrowUpDown className="h-3.5 w-3.5" />}
                      </button>
                    </th>
                    <th className="px-4 py-3">Explanation / sick note</th>
                    <th className="px-4 py-3" aria-sort={followupSortColumn === "status" ? followupSortDirection === "asc" ? "ascending" : "descending" : "none"}>
                      <button type="button" onClick={() => toggleFollowupSort("status")} className="inline-flex items-center gap-1.5 hover:text-slate-900">
                        Status {followupSortColumn === "status" ? followupSortDirection === "asc" ? <ArrowUp className="h-3.5 w-3.5" /> : <ArrowDown className="h-3.5 w-3.5" /> : <ArrowUpDown className="h-3.5 w-3.5" />}
                      </button>
                    </th>
                    <th className="px-4 py-3" aria-sort={followupSortColumn === "followup_at" ? followupSortDirection === "asc" ? "ascending" : "descending" : "none"}>
                      <button type="button" onClick={() => toggleFollowupSort("followup_at")} className="inline-flex items-center gap-1.5 hover:text-slate-900">
                        Follow-up {followupSortColumn === "followup_at" ? followupSortDirection === "asc" ? <ArrowUp className="h-3.5 w-3.5" /> : <ArrowDown className="h-3.5 w-3.5" /> : <ArrowUpDown className="h-3.5 w-3.5" />}
                      </button>
                    </th>
                    <th className="px-4 py-3">Note</th>
                    <th className="px-4 py-3"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
            {paginatedFollowups.map((item) => (
              <tr key={item.id} className="align-top text-sm text-slate-700">
                <td className="px-4 py-4">
                  <p className="font-bold text-slate-900">{item.student_name}</p>
                  <p className="mt-1 text-xs text-slate-500">{item.student_id}</p>
                </td>
                <td className="px-4 py-4">
                  <p className="font-semibold text-slate-900">{item.course_name}</p>
                  <p className="mt-1 text-xs text-slate-500">Cohort {item.cohort_name} · {new Date(`${item.session_date}T12:00:00`).toLocaleDateString()}</p>
                </td>
                <td className="max-w-xs px-4 py-4">
                  <p className="line-clamp-3 whitespace-pre-wrap text-xs text-slate-600">
                    {item.student_reason || "The student has not submitted an explanation."}
                  </p>
                  {item.sick_note_path && (
                    <button type="button" onClick={() => void downloadSickNote(item)} className="mt-2 text-xs font-bold text-blue-800 underline hover:text-blue-950">
                      Download sick note
                    </button>
                  )}
                </td>
                <td className="px-4 py-4">
                  <span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-black uppercase tracking-wide ${
                    item.status === "completed" ? "bg-slate-100 text-slate-700"
                      : item.status === "scheduled" ? "bg-blue-100 text-blue-800"
                        : "bg-amber-100 text-amber-800"
                  }`}>
                    {item.status === "completed" ? "Closed" : item.status}
                  </span>
                </td>
                <td className="px-4 py-4 text-xs text-slate-600">
                  {item.followup_at ? new Date(item.followup_at.replace(" ", "T")).toLocaleString() : "Not scheduled"}
                </td>
                <td className="max-w-48 px-4 py-4">
                  <p className="line-clamp-3 whitespace-pre-wrap text-xs text-slate-600">{item.followup_note || "—"}</p>
                </td>
                <td className="px-4 py-3">
                  <details className="relative">
                    <summary className="flex h-9 w-9 cursor-pointer list-none items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50" aria-label={`Actions for ${item.student_name}`}>
                      <MoreVertical className="h-4 w-4" />
                    </summary>
                    <div className="absolute right-0 z-20 mt-1 w-48 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg">
                      <button
                        type="button"
                        disabled={item.status === "completed"}
                        onClick={(event) => {
                          event.currentTarget.closest("details")?.removeAttribute("open");
                          openFollowupEditor(item, "schedule");
                        }}
                        className="w-full rounded-lg px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        Set follow-up
                      </button>
                      <button
                        type="button"
                        onClick={(event) => {
                          event.currentTarget.closest("details")?.removeAttribute("open");
                          openFollowupEditor(item, "status");
                        }}
                        className="w-full rounded-lg px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Update status
                      </button>
                      {item.status !== "completed" && (
                        <button
                          type="button"
                          onClick={(event) => {
                            event.currentTarget.closest("details")?.removeAttribute("open");
                            openFollowupEditor(item, "close");
                          }}
                          className="w-full rounded-lg px-3 py-2 text-left text-xs font-semibold text-red-700 hover:bg-red-50"
                        >
                          Close case
                        </button>
                      )}
                    </div>
                  </details>
                </td>
              </tr>
            ))}
                </tbody>
              </table>
            </div>
            {visibleFollowups.length > followupPageSize && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
                <span className="text-xs font-semibold text-slate-500">
                  Showing {(visibleFollowupPage - 1) * followupPageSize + 1}–{Math.min(visibleFollowupPage * followupPageSize, visibleFollowups.length)} of {visibleFollowups.length} matching follow-ups
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={visibleFollowupPage === 1}
                    onClick={() => setFollowupPage((page) => Math.max(1, page - 1))}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
                    aria-label="Previous missed-session follow-ups page"
                  >
                    <ChevronLeft className="h-4 w-4" /> Previous
                  </button>
                  <span className="min-w-12 text-center text-xs font-bold text-slate-600">
                    {visibleFollowupPage} / {followupPageCount}
                  </span>
                  <button
                    type="button"
                    disabled={visibleFollowupPage === followupPageCount}
                    onClick={() => setFollowupPage((page) => Math.min(followupPageCount, page + 1))}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
                    aria-label="Next missed-session follow-ups page"
                  >
                    Next <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {activeFollowup && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/50 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setActiveFollowup(null);
          }}
        >
          <section role="dialog" aria-modal="true" aria-labelledby="followup-dialog-title" className="w-full max-w-xl rounded-2xl bg-white p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-black uppercase tracking-wide text-slate-500">
                  {activeFollowup.student_name} · {activeFollowup.student_id}
                </p>
                <h2 id="followup-dialog-title" className="mt-1 text-xl font-black text-slate-900">
                  {followupDialogMode === "schedule" ? "Set follow-up" : followupDialogMode === "close" ? "Close case" : "Update case status"}
                </h2>
                <p className="mt-1 text-sm text-slate-600">{activeFollowup.course_name} · Missed {new Date(`${activeFollowup.session_date}T12:00:00`).toLocaleDateString()}</p>
              </div>
              <button type="button" onClick={() => setActiveFollowup(null)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Close dialog">
                <X className="h-4 w-4" />
              </button>
            </div>

            {followupDialogMode === "status" && (
              <label className="mt-5 block text-xs font-bold text-slate-600">
                Case status
                <select
                  value={followupDialogStatus}
                  onChange={(event) => setFollowupDialogStatus(event.target.value as AttendanceFollowup["status"])}
                  className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-normal text-slate-800"
                >
                  <option value="open">Open</option>
                  <option value="scheduled">Scheduled</option>
                  <option value="completed">Closed</option>
                </select>
              </label>
            )}

            {(followupDialogMode === "schedule" || (followupDialogMode === "status" && followupDialogStatus === "scheduled")) && (
              <label className="mt-4 block text-xs font-bold text-slate-600">
                Follow-up date and time
                <input
                  type="datetime-local"
                  value={followupDates[activeFollowup.id] || ""}
                  onChange={(event) => setFollowupDates((current) => ({ ...current, [activeFollowup.id]: event.target.value }))}
                  className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-normal text-slate-800"
                />
              </label>
            )}

            <label className="mt-4 block text-xs font-bold text-slate-600">
              Internal note
              <textarea
                value={followupDialogNote}
                maxLength={4000}
                onChange={(event) => setFollowupDialogNote(event.target.value)}
                rows={4}
                placeholder="Add a staff-only note about this case or planned follow-up."
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-normal text-slate-800"
              />
              <span className="mt-1 block font-normal text-slate-500">This note is visible to staff only, not the student.</span>
            </label>

            {followupError && <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-800">{followupError}</p>}

            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setActiveFollowup(null)} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                Cancel
              </button>
              <button
                type="button"
                disabled={followupSavingId === activeFollowup.id}
                onClick={() => {
                  const status = followupDialogMode === "schedule"
                    ? "scheduled"
                    : followupDialogMode === "close" ? "completed" : followupDialogStatus;
                  void saveAttendanceFollowup(activeFollowup, status, followupDialogNote);
                }}
                className={`rounded-lg px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50 ${followupDialogMode === "close" ? "bg-red-700 hover:bg-red-800" : "bg-blue-900 hover:bg-blue-800"}`}
              >
                {followupSavingId === activeFollowup.id
                  ? "Saving…"
                  : followupDialogMode === "schedule" ? "Save follow-up"
                    : followupDialogMode === "close" || followupDialogStatus === "completed" ? "Close case" : "Update status"}
              </button>
            </div>
          </section>
        </div>
      )}

    </main>
  );
}
