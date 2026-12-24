'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, XCircle } from 'lucide-react';

export default function PaymentReturnPage() {
  const [message, setMessage] = useState('Returning the payment result to Rhema...');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const reference = params.get('reference')
      || params.get('CompanyRef')
      || params.get('MerchantReference')
      || params.get('merchant_reference')
      || params.get('OrderMerchantReference')
      || params.get('order_merchant_reference')
      || '';
    const transactionId = params.get('transaction_id')
      || params.get('TransactionToken')
      || params.get('OrderTrackingId')
      || params.get('orderTrackingId')
      || params.get('TransID')
      || '';

    if (!reference) {
      window.setTimeout(() => {
        setFailed(true);
        setMessage('The payment provider returned without a payment reference. Close this window and contact the school office.');
      }, 0);
      return;
    }

    if (!window.opener) {
      window.setTimeout(() => {
        setMessage('Payment provider returned. Check the original checkout page for the verified result.');
      }, 0);
      return;
    }

    window.opener.postMessage({
      type: 'rhema-payment-return',
      reference,
      transaction_id: transactionId,
    }, window.location.origin);
    window.setTimeout(() => {
      setMessage('Payment result sent. This window will close shortly.');
    }, 0);
    window.setTimeout(() => window.close(), 300);
  }, []);

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <section className="w-full max-w-lg rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-xl">
        {failed ? (
          <XCircle className="mx-auto h-10 w-10 text-rose-600" />
        ) : (
          <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" />
        )}
        <h1 className="mt-4 text-xl font-black text-slate-900">Payment return</h1>
        <p className="mt-2 text-sm text-slate-600">{message}</p>
        {!failed && <Loader2 className="mx-auto mt-5 h-5 w-5 animate-spin text-slate-400" />}
      </section>
    </main>
  );
}
