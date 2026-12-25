import { api, uploadPdfDocument } from '@/lib/api';

export type PaymentReceiptData = {
  student_name: string;
  student_id: string;
  cohort: string;
  paid_for: string;
  term: string;
  amount: number;
  currency: string;
  reference: string;
  gateway: string;
  gateway_transaction_id: string | null;
  created_at: string;
  receipt_token: string;
};

export type OrderPaymentReceiptData = {
  category?: string;
  payer_name: string;
  payer_email: string;
  payer_phone?: string;
  paid_for: string;
  amount: number;
  currency: string;
  reference: string;
  gateway: string;
  gateway_transaction_id?: string | null;
  created_at: string;
  items?: Array<{ description: string; quantity?: number; amount?: number }>;
};

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character] || character);

const money = (amount: number, currency: string) =>
  new Intl.NumberFormat('en-ZM', { style: 'currency', currency, maximumFractionDigits: 2 }).format(amount);

export async function createPaymentReceiptPdf(payment: PaymentReceiptData): Promise<Blob> {
  if (!/^[a-f0-9]{64}$/i.test(payment.receipt_token)) {
    throw new Error('This confirmed payment does not have a valid receipt verification token.');
  }

  const [{ default: html2pdf }, { BrowserQRCodeSvgWriter }] = await Promise.all([
    import('html2pdf.js'),
    import('@zxing/browser'),
  ]);
  const verificationUrl = new URL('/verify-payment', window.location.origin);
  verificationUrl.searchParams.set('token', payment.receipt_token);
  const verificationUrlText = escapeHtml(verificationUrl.toString());
  const qrSvg = new BrowserQRCodeSvgWriter().write(verificationUrl.toString(), 192, 192);
  const svgUrl = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(qrSvg)], { type: 'image/svg+xml;charset=utf-8' }));
  const qrImage = new Image();
  try {
    qrImage.src = svgUrl;
    await qrImage.decode();
  } finally {
    URL.revokeObjectURL(svgUrl);
  }

  const qrCanvas = document.createElement('canvas');
  qrCanvas.width = 384;
  qrCanvas.height = 384;
  const context = qrCanvas.getContext('2d');
  if (!context) throw new Error('Unable to prepare the receipt verification QR code.');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, qrCanvas.width, qrCanvas.height);
  context.drawImage(qrImage, 0, 0, qrCanvas.width, qrCanvas.height);

  const receipt = document.createElement('div');
  const receiptSourceId = `rhema-payment-receipt-${crypto.randomUUID()}`;
  receipt.id = receiptSourceId;
  const studentName = escapeHtml(payment.student_name);
  const studentId = escapeHtml(payment.student_id);
  const cohort = escapeHtml(payment.cohort);
  const description = escapeHtml(payment.paid_for);
  const term = escapeHtml(payment.term);
  const reference = escapeHtml(payment.reference);
  const gateway = escapeHtml(payment.gateway || 'Emit Academy');
  const gatewayTransaction = escapeHtml(payment.gateway_transaction_id || 'Not supplied');
  const transactionDate = escapeHtml(new Date(payment.created_at).toLocaleString());
  const amountPaid = escapeHtml(money(payment.amount, payment.currency));
  const qrImageData = qrCanvas.toDataURL('image/png');
  receipt.style.cssText = 'position:fixed;left:-10000px;top:0;width:760px;background:#fff;color:#0f172a;font-family:Arial,sans-serif;';
  receipt.innerHTML = `
    <div style="position:relative;overflow:hidden;padding:52px 54px 44px;border:1px solid #dbe3ef;">
      <div style="position:absolute;top:38%;left:8%;z-index:0;color:rgba(30,58,138,.055);font-size:116px;font-weight:900;letter-spacing:12px;transform:rotate(-28deg);">PAID</div>
      <div style="position:relative;z-index:1;">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:4px solid #1e3a8a;padding-bottom:22px;">
          <div><div style="font-size:13px;font-weight:800;letter-spacing:3px;color:#003da5;text-transform:uppercase;">Emit Academy</div><div style="margin-top:6px;font-size:10px;font-weight:800;letter-spacing:2px;color:#c8102e;">LEARN. GROW. LEAD.</div><div style="margin-top:8px;font-size:27px;font-weight:800;color:#0f172a;">Official payment receipt</div><div style="margin-top:6px;color:#64748b;font-size:12px;">Student finance · verified payment</div></div>
          <div style="padding:9px 14px;border-radius:20px;background:#dcfce7;color:#166534;font-size:11px;font-weight:800;letter-spacing:1px;">PAID &amp; VERIFIED</div>
        </div>
        <div style="display:flex;justify-content:space-between;gap:26px;padding:25px 0 20px;">
          <div style="flex:1;"><div style="margin-bottom:15px;font-size:10px;font-weight:800;letter-spacing:1.5px;color:#64748b;text-transform:uppercase;">Received from</div><div style="font-size:17px;font-weight:800;">${studentName}</div><div style="margin-top:6px;color:#475569;font-size:12px;">Student ID: ${studentId}</div><div style="margin-top:4px;color:#475569;font-size:12px;">Cohort: ${cohort}</div></div>
          <div style="width:230px;"><div style="margin-bottom:15px;font-size:10px;font-weight:800;letter-spacing:1.5px;color:#64748b;text-transform:uppercase;">Receipt details</div><div style="font-size:12px;color:#475569;">Receipt reference</div><div style="margin:4px 0 10px;font-family:monospace;font-size:11px;font-weight:700;">${reference}</div><div style="font-size:12px;color:#475569;">Date received</div><div style="margin-top:4px;font-size:12px;font-weight:700;">${transactionDate}</div></div>
        </div>
        <table style="width:100%;border-collapse:collapse;margin-top:10px;">
          <thead><tr style="background:#f1f5f9;color:#475569;text-align:left;font-size:10px;text-transform:uppercase;letter-spacing:1px;"><th style="padding:13px;">Paid for</th><th style="padding:13px;">Fee period</th><th style="padding:13px;text-align:right;">Amount</th></tr></thead>
          <tbody><tr><td style="padding:18px 13px;border-bottom:1px solid #e2e8f0;font-size:13px;font-weight:700;">${description}</td><td style="padding:18px 13px;border-bottom:1px solid #e2e8f0;font-size:12px;">${term}</td><td style="padding:18px 13px;border-bottom:1px solid #e2e8f0;text-align:right;font-size:14px;font-weight:800;">${amountPaid}</td></tr></tbody>
        </table>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:22px;padding:18px 20px;background:#f8fafc;border-radius:10px;"><div style="font-size:11px;font-weight:700;color:#475569;">TOTAL RECEIVED</div><div style="font-size:23px;font-weight:900;color:#1e3a8a;">${amountPaid}</div></div>
        <div style="display:flex;justify-content:space-between;align-items:center;gap:20px;margin-top:28px;padding-top:22px;border-top:1px solid #e2e8f0;">
          <div style="flex:1;"><div style="font-size:11px;font-weight:800;">Payment method: ${gateway}</div><div style="margin-top:7px;font-size:10px;color:#64748b;">Provider transaction: ${gatewayTransaction}</div><div style="margin-top:18px;font-size:10px;line-height:1.6;color:#64748b;">Scan the QR code or open the link below to independently verify this receipt online. This receipt confirms funds received for the item listed above.</div><a href="${verificationUrlText}" style="display:block;margin-top:8px;color:#1e3a8a;font-size:9px;line-height:1.5;word-break:break-all;text-decoration:underline;">${verificationUrlText}</a></div>
          <div style="width:142px;text-align:center;"><img src="${qrImageData}" alt="Payment verification QR code" style="width:126px;height:126px;"><div style="margin-top:5px;font-size:9px;font-weight:700;color:#475569;">SCAN TO VERIFY</div></div>
        </div>
        <div style="margin-top:28px;padding-top:13px;border-top:1px solid #e2e8f0;text-align:center;color:#94a3b8;font-size:9px;">Emit Academy · This is a computer-generated receipt.</div>
      </div>
    </div>`;

  document.body.appendChild(receipt);
  try {
    const safeReference = payment.reference.replace(/[^a-z0-9_-]/gi, '-');
    const pdf = await html2pdf().set({
      filename: `Emit-Academy-Receipt-${safeReference}.pdf`,
      margin: 8,
      image: { type: 'jpeg', quality: 0.98 },
      html2canvas: {
        scale: 2,
        useCORS: true,
        backgroundColor: '#ffffff',
        onclone: (clonedDocument: Document) => {
          const clonedReceipt = clonedDocument.querySelector<HTMLDivElement>(
            `.html2pdf__container #${receiptSourceId}`,
          );
          if (!clonedReceipt) throw new Error('The receipt could not be prepared for PDF rendering.');
          clonedReceipt.style.position = 'static';
          clonedReceipt.style.left = 'auto';
          clonedReceipt.style.top = 'auto';
        },
      },
      jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
    }).from(receipt).outputPdf('blob');
    if (!(pdf instanceof Blob)) throw new Error('The receipt PDF generator returned an invalid document.');
    return pdf;
  } finally {
    receipt.remove();
  }
}

export async function uploadVerifiedStudentPaymentReceipt(reference: string, transactionId: string): Promise<Blob> {
  const response = await api.students.myBilling() as {
    data: {
      student: { student_id: string; name: string; cohort: string };
      transactions: Array<{
        entry_type: string;
        status: string;
        description: string;
        term: string;
        amount: number;
        currency: string;
        reference: string;
        gateway: string;
        gateway_transaction_id?: string | null;
        receipt_token?: string | null;
        receipt_path?: string | null;
        created_at: string;
      }>;
    };
  };
  const transaction = response.data.transactions.find((item) =>
    item.reference === reference && item.entry_type === 'payment' && item.status === 'paid'
  );
  if (!transaction?.receipt_token) {
    throw new Error('The confirmed payment does not have verified receipt details yet.');
  }

  const payment: PaymentReceiptData = {
    student_name: response.data.student.name,
    student_id: response.data.student.student_id,
    cohort: response.data.student.cohort,
    paid_for: transaction.description,
    term: transaction.term,
    amount: transaction.amount,
    currency: transaction.currency,
    reference: transaction.reference,
    gateway: transaction.gateway,
    gateway_transaction_id: transaction.gateway_transaction_id || null,
    created_at: transaction.created_at,
    receipt_token: transaction.receipt_token,
  };
  const pdf = await createPaymentReceiptPdf(payment);
  await uploadPdfDocument(
    pdf,
    'receipts',
    `Emit-Academy-Receipt-${reference.replace(/[^a-z0-9_-]/gi, '-')}.pdf`,
    reference,
    'receipt',
    transaction.gateway_transaction_id || transactionId,
    'student',
  );
  return pdf;
}

export async function viewPaymentReceipt(payment: PaymentReceiptData): Promise<void> {
  const preview = window.open('about:blank', '_blank');
  if (!preview) throw new Error('Allow pop-ups to open the receipt preview.');
  try {
    const pdf = await createPaymentReceiptPdf(payment);
    const url = URL.createObjectURL(pdf);
    preview.location.replace(url);
    window.setTimeout(() => URL.revokeObjectURL(url), 10 * 60 * 1000);
  } catch (error) {
    preview.close();
    throw error;
  }
}

export async function downloadPaymentReceipt(payment: PaymentReceiptData): Promise<void> {
  const pdf = await createPaymentReceiptPdf(payment);
  const url = URL.createObjectURL(pdf);
  const link = document.createElement('a');
  const safeReference = payment.reference.replace(/[^a-z0-9_-]/gi, '-');
  link.href = url;
  link.download = `Emit-Academy-Receipt-${safeReference}.pdf`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function createOrderPaymentReceiptPdf(payment: OrderPaymentReceiptData): Promise<Blob> {
  const { default: html2pdf } = await import('html2pdf.js');
  const rows = (payment.items || []).map((item) => `
    <tr>
      <td>${escapeHtml(item.description)}</td>
      <td style="text-align:right">${item.quantity ? String(item.quantity) : ''}</td>
      <td style="text-align:right">${item.amount === undefined ? '' : escapeHtml(money(item.amount, payment.currency))}</td>
    </tr>`).join('');
  const receipt = document.createElement('div');
  const receiptSourceId = `rhema-order-payment-receipt-${crypto.randomUUID()}`;
  receipt.id = receiptSourceId;
  receipt.style.cssText = 'position:fixed;left:-10000px;top:0;width:760px;background:#fff;color:#0f172a;font-family:Arial,sans-serif;';
  receipt.innerHTML = `
    <article style="position:relative;min-height:1000px;overflow:hidden;padding:48px 52px;border:1px solid #dbe3ef">
      <div style="position:absolute;top:40%;left:10%;z-index:0;color:rgba(30,58,138,.05);font-size:112px;font-weight:900;letter-spacing:12px;transform:rotate(-28deg)">PAID</div>
      <div style="position:relative;z-index:1">
        <header style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:4px solid #1e3a8a;padding-bottom:20px">
          <div><p style="margin:0;color:#003da5;font-size:13px;font-weight:900;letter-spacing:2px">EMIT ACADEMY</p><p style="margin:5px 0 0;color:#c8102e;font-size:8px;font-weight:900;letter-spacing:1.5px">LEARN. GROW. LEAD.</p><h1 style="margin:10px 0 0;font-size:27px">Official payment receipt</h1><p style="margin:6px 0 0;color:#64748b;font-size:12px">${escapeHtml(payment.paid_for)}</p></div>
          <span style="padding:9px 13px;border-radius:20px;background:#dcfce7;color:#166534;font-size:10px;font-weight:900;letter-spacing:1px">PAID &amp; VERIFIED</span>
        </header>
        <section style="display:grid;grid-template-columns:1fr 1fr;gap:28px;padding:24px 0">
          <div><p style="margin:0 0 8px;color:#64748b;font-size:10px;font-weight:800;letter-spacing:1px;text-transform:uppercase">Received from</p><strong style="font-size:16px">${escapeHtml(payment.payer_name)}</strong><p style="margin:5px 0;color:#475569;font-size:11px">${escapeHtml(payment.payer_email)}</p>${payment.payer_phone ? `<p style="margin:5px 0;color:#475569;font-size:11px">${escapeHtml(payment.payer_phone)}</p>` : ''}</div>
          <div><p style="margin:0 0 8px;color:#64748b;font-size:10px;font-weight:800;letter-spacing:1px;text-transform:uppercase">Receipt details</p><p style="margin:0;color:#64748b;font-size:11px">Category</p><strong style="font-size:11px">${escapeHtml(payment.category || payment.paid_for)}</strong><p style="margin:7px 0 0;color:#64748b;font-size:11px">Reference</p><strong style="font-family:monospace;font-size:11px;overflow-wrap:anywhere">${escapeHtml(payment.reference)}</strong><p style="margin:8px 0 0;color:#64748b;font-size:11px">Date received</p><strong style="font-size:11px">${escapeHtml(new Date(payment.created_at).toLocaleString())}</strong></div>
        </section>
        <p style="margin:0;color:#475569;font-size:11px"><strong>Paid for:</strong> ${escapeHtml(payment.paid_for)}</p>
        ${rows ? `<table style="width:100%;border-collapse:collapse;margin-top:10px"><thead><tr style="background:#1e3a8a;color:white;text-align:left;font-size:10px"><th style="padding:12px">Description</th><th style="padding:12px;text-align:right">Qty</th><th style="padding:12px;text-align:right">Amount</th></tr></thead><tbody>${rows}</tbody></table>` : ''}
        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:22px;padding:18px 20px;background:#f8fafc;border-radius:10px"><strong style="font-size:11px;color:#475569">TOTAL RECEIVED</strong><strong style="font-size:23px;color:#1e3a8a">${escapeHtml(money(payment.amount, payment.currency))}</strong></div>
        <section style="margin-top:28px;padding-top:20px;border-top:1px solid #e2e8f0"><p style="margin:0;font-size:11px;font-weight:800">Payment method: ${escapeHtml(payment.gateway || 'Emit Academy')}</p><p style="margin:6px 0 0;color:#64748b;font-size:10px">Provider transaction: ${escapeHtml(payment.gateway_transaction_id || 'Not supplied')}</p><p style="margin:22px 0 0;color:#64748b;font-size:10px;line-height:1.6">This receipt confirms payment received by Emit Academy for the item described above. Keep the reference for any payment enquiries.</p></section>
      </div>
      <footer style="position:absolute;bottom:20px;left:52px;right:52px;padding-top:12px;border-top:1px solid #e2e8f0;text-align:center;color:#94a3b8;font-size:9px">Emit Academy · This is a computer-generated receipt.</footer>
    </article>`;

  document.body.appendChild(receipt);
  try {
    const pdf = await html2pdf().set({
      margin: 8,
      image: { type: 'jpeg', quality: 0.98 },
      html2canvas: {
        scale: 2,
        useCORS: true,
        backgroundColor: '#ffffff',
        onclone: (clonedDocument: Document) => {
          const clonedReceipt = clonedDocument.querySelector<HTMLDivElement>(
            `.html2pdf__container #${receiptSourceId}`,
          );
          if (!clonedReceipt) throw new Error('The receipt could not be prepared for PDF rendering.');
          clonedReceipt.style.position = 'static';
          clonedReceipt.style.left = 'auto';
          clonedReceipt.style.top = 'auto';
        },
      },
      jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
    }).from(receipt).outputPdf('blob');
    if (!(pdf instanceof Blob)) throw new Error('The receipt PDF generator returned an invalid document.');
    return pdf;
  } finally {
    receipt.remove();
  }
}

export function openPaymentReceiptBlob(pdf: Blob, mode: 'view' | 'download', reference: string): void {
  const url = URL.createObjectURL(pdf);
  if (mode === 'view') {
    const preview = window.open(url, '_blank');
    if (!preview) {
      URL.revokeObjectURL(url);
      throw new Error('Allow pop-ups to open the receipt PDF.');
    }
    window.setTimeout(() => URL.revokeObjectURL(url), 10 * 60 * 1000);
    return;
  }

  const link = document.createElement('a');
  link.href = url;
  link.download = `Emit-Academy-Receipt-${reference.replace(/[^a-z0-9_-]/gi, '-')}.pdf`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
