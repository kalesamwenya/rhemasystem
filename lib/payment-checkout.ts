import { api } from '@/lib/api';
import { encryptFlutterwaveCard } from '@/lib/flutterwave-v4-encryption';

export type PaymentCheckout = {
  provider: 'flutterwave' | 'dpo' | 'pesapal';
  environment?: 'sandbox' | 'production';
  sandbox_mode?: 'provider' | 'simulate' | null;
  reference: string;
  amount: number;
  currency: string;
  customer: {
    email: string;
    name: string;
    phone_number?: string;
  };
  billing_address?: {
    line1?: string;
    city?: string;
    state?: string;
    postal_code?: string;
    country?: string;
  };
  description: string;
  status_token?: string;
};

export type PaymentCallback = {
  status?: string;
  transaction_id?: number | string;
  tx_ref?: string;
};

type CheckoutDetails = {
  method: 'hosted' | 'card' | 'mobile_money';
  phone?: string;
  network?: string;
  card?: {
    number: string;
    expiryMonth: string;
    expiryYear: string;
    cvv: string;
  };
  billingAddress?: {
    line1: string;
    city: string;
    state: string;
    postal_code: string;
    country: string;
  };
};

function formatCheckoutAmount(checkout: PaymentCheckout): string {
  if (/^[A-Z]{3}$/.test(checkout.currency)) {
    return new Intl.NumberFormat('en', {
      style: 'currency',
      currency: checkout.currency,
      maximumFractionDigits: 2,
    }).format(checkout.amount);
  }
  return `${checkout.amount.toFixed(2)} ${checkout.currency}`;
}

function addInput(
  parent: HTMLElement,
  labelText: string,
  options: {
    name: string;
    type?: string;
    placeholder?: string;
    maxLength?: number;
    pattern?: string;
    value?: string;
    required?: boolean;
    inputMode?: string;
  },
): HTMLInputElement {
  const label = document.createElement('label');
  label.className = 'block text-xs font-bold text-slate-700';
  label.textContent = labelText;
  const input = document.createElement('input');
  input.name = options.name;
  input.type = options.type ?? 'text';
  input.placeholder = options.placeholder ?? '';
  input.maxLength = options.maxLength ?? 255;
  input.required = options.required ?? true;
  input.autocomplete = 'off';
  if (options.pattern) input.pattern = options.pattern;
  if (options.inputMode) input.inputMode = options.inputMode;
  if (options.value) input.value = options.value;
  input.className = 'mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-medium outline-none focus:border-red-700 focus:ring-2 focus:ring-red-100';
  label.append(input);
  parent.append(label);
  return input;
}

function requestPaymentDetails(
  checkout: PaymentCheckout,
  successCallback: (response: PaymentCallback) => void,
): Promise<{
  details: CheckoutDetails;
  popup: Window | null;
} | null> {
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog');
    dialog.className = 'm-auto w-[min(92vw,32rem)] max-w-none rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/60';
    const panel = document.createElement('div');
    panel.className = 'max-h-[90vh] overflow-y-auto rounded-2xl';
    const header = document.createElement('div');
    header.className = 'bg-slate-950 px-6 py-5 text-white';
    const brand = document.createElement('p');
    brand.className = 'text-xs font-black uppercase tracking-[0.18em] text-amber-300';
    brand.textContent = 'Rhema secure payment';
    const heading = document.createElement('h2');
    heading.className = 'mt-2 text-xl font-black';
    heading.id = 'rhema-payment-dialog-title';
    heading.textContent = checkout.provider === 'flutterwave' ? 'Payment details' : 'Continue to secure checkout';
    const description = document.createElement('p');
    description.className = 'mt-1 text-sm leading-5 text-slate-300';
    description.textContent = checkout.description;
    header.append(brand, heading, description);

    const form = document.createElement('form');
    form.className = 'space-y-4 p-6';
    const amountPanel = document.createElement('div');
    amountPanel.className = 'rounded-xl border border-slate-200 bg-slate-50 p-4';
    const amountLabel = document.createElement('p');
    amountLabel.className = 'text-xs font-bold uppercase tracking-wider text-slate-500';
    amountLabel.textContent = 'Amount to pay';
    const amountValue = document.createElement('p');
    amountValue.className = 'mt-1 text-2xl font-black text-slate-950';
    amountValue.textContent = formatCheckoutAmount(checkout);
    amountPanel.append(amountLabel, amountValue);

    const paymentSteps = document.createElement('ol');
    paymentSteps.className = 'grid grid-cols-2 gap-2 text-xs';
    const reviewStep = document.createElement('li');
    reviewStep.className = 'flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 font-bold text-emerald-800';
    const reviewNumber = document.createElement('span');
    reviewNumber.className = 'flex h-5 w-5 items-center justify-center rounded-full bg-emerald-600 text-[10px] text-white';
    reviewNumber.textContent = '1';
    reviewStep.append(reviewNumber, document.createTextNode('Review payment'));
    const detailsStep = document.createElement('li');
    detailsStep.setAttribute('aria-current', 'step');
    detailsStep.className = 'flex items-center gap-2 rounded-lg bg-blue-50 px-3 py-2 font-bold text-blue-900';
    const detailsNumber = document.createElement('span');
    detailsNumber.className = 'flex h-5 w-5 items-center justify-center rounded-full bg-blue-700 text-[10px] text-white';
    detailsNumber.textContent = '2';
    detailsStep.append(detailsNumber, document.createTextNode('Payment details'));
    paymentSteps.append(reviewStep, detailsStep);

    const error = document.createElement('p');
    error.className = 'hidden rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-semibold text-red-800';
    error.setAttribute('role', 'alert');

    const sandboxSimulation = checkout.provider === 'flutterwave'
      && checkout.environment === 'sandbox'
      && checkout.sandbox_mode !== 'provider';
    let selectedMethod: CheckoutDetails['method'] | null = checkout.provider === 'flutterwave' && !sandboxSimulation ? null : 'hosted';
    let mobileNetworksRequested = false;
    let methodFieldset: HTMLFieldSetElement | null = null;
    let sandboxOutcome: 'success' | 'failure' | null = null;
    const sandboxPanel = document.createElement('fieldset');
    sandboxPanel.className = 'space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-4';
    sandboxPanel.hidden = true;
    const sandboxLegend = document.createElement('legend');
    sandboxLegend.className = 'text-sm font-bold text-amber-950';
    sandboxLegend.textContent = 'Sandbox test outcome';
    const sandboxDescription = document.createElement('p');
    sandboxDescription.className = 'text-xs leading-5 text-amber-900';
    sandboxDescription.textContent = 'Local simulation only. No request is sent to Flutterwave and no money is taken.';
    sandboxPanel.append(sandboxLegend, sandboxDescription);
    const sandboxOutcomes = [
      { value: 'success', label: 'Simulate successful payment' },
      { value: 'failure', label: 'Simulate failed payment' },
    ] as const;
    sandboxOutcomes.forEach((option) => {
      const label = document.createElement('label');
      label.className = 'flex cursor-pointer items-center gap-3 rounded-lg border border-amber-200 bg-white p-3 text-sm font-semibold text-slate-800 has-[:checked]:border-amber-600 has-[:checked]:bg-amber-100';
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'rhema-sandbox-outcome';
      input.value = option.value;
      input.className = 'h-4 w-4 accent-amber-700';
      input.addEventListener('change', () => {
        sandboxOutcome = option.value;
        clearError();
      });
      label.append(input, document.createTextNode(option.label));
      sandboxPanel.append(label);
    });
    const cardPanel = document.createElement('div');
    cardPanel.className = 'space-y-3';
    cardPanel.hidden = true;
    const cardNumber = addInput(cardPanel, 'Card number', {
      name: 'card_number', inputMode: 'numeric', maxLength: 23, pattern: '[0-9 ]{12,23}', placeholder: 'Card number',
    });
    const cardExpiryRow = document.createElement('div');
    cardExpiryRow.className = 'grid grid-cols-2 gap-3';
    const expiryMonth = addInput(cardExpiryRow, 'Expiry month', {
      name: 'expiry_month', maxLength: 2, inputMode: 'numeric', pattern: '0[1-9]|1[0-2]', placeholder: 'MM',
    });
    const expiryYear = addInput(cardExpiryRow, 'Expiry year', {
      name: 'expiry_year', maxLength: 4, inputMode: 'numeric', pattern: '[0-9]{2}|[0-9]{4}', placeholder: 'YY or YYYY',
    });
    cardPanel.append(cardExpiryRow);
    const cvv = addInput(cardPanel, 'Security code', {
      name: 'cvv', type: 'password', inputMode: 'numeric', maxLength: 4, pattern: '[0-9]{3,4}', placeholder: 'CVV',
    });

    const mobilePanel = document.createElement('div');
    mobilePanel.className = 'space-y-3';
    const mobileFieldsRow = document.createElement('div');
    mobileFieldsRow.className = 'grid grid-cols-2 gap-3';
    const phonePanel = document.createElement('div');
    const phoneInput = addInput(phonePanel, 'Mobile Money phone number', {
      name: 'phone', type: 'tel', inputMode: 'tel', maxLength: 20,
      pattern: '[+0-9() .-]{7,20}', placeholder: '+260…', value: checkout.customer.phone_number ?? '',
    });
    const networkLabel = document.createElement('label');
    networkLabel.className = 'block text-xs font-bold text-slate-700';
    networkLabel.textContent = 'Mobile network';
    const networkSelect = document.createElement('select');
    networkSelect.name = 'network';
    networkSelect.required = false;
    networkSelect.className = 'mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-medium outline-none focus:border-red-700';
    const networkPlaceholder = document.createElement('option');
    networkPlaceholder.value = '';
    networkPlaceholder.textContent = 'Choose Mobile Money to load available networks';
    networkPlaceholder.disabled = true;
    networkPlaceholder.selected = true;
    networkSelect.append(networkPlaceholder);
    networkLabel.append(networkSelect);
    mobileFieldsRow.append(networkLabel, phonePanel);
    mobilePanel.append(mobileFieldsRow);

    const addressPanel = document.createElement('div');
    addressPanel.className = 'space-y-3 border-t border-slate-100 pt-4';
    addressPanel.hidden = true;
    const addressHeading = document.createElement('p');
    addressHeading.className = 'text-xs font-black uppercase tracking-wider text-slate-500';
    addressHeading.textContent = 'Billing address';
    const addressLine = addInput(addressPanel, 'Street address', {
      name: 'line1', maxLength: 120, value: checkout.billing_address?.line1 ?? '',
    });
    const addressRow = document.createElement('div');
    addressRow.className = 'grid grid-cols-2 gap-3';
    const cityInput = addInput(addressRow, 'City', {
      name: 'city', maxLength: 60, value: checkout.billing_address?.city ?? '',
    });
    const stateInput = addInput(addressRow, 'Province / state', {
      name: 'state', maxLength: 60, value: checkout.billing_address?.state ?? '',
    });
    const postalInput = addInput(addressPanel, 'Postal code', {
      name: 'postal_code', maxLength: 20, value: checkout.billing_address?.postal_code ?? '',
    });
    addressPanel.prepend(addressHeading);
    addressPanel.append(phonePanel, addressLine, addressRow, postalInput);
    const hasCompleteBillingAddress = [
      checkout.billing_address?.line1,
      checkout.billing_address?.city,
      checkout.billing_address?.state,
      checkout.billing_address?.postal_code,
    ].every((value) => Boolean(value?.trim()));

    const helper = document.createElement('p');
    helper.className = 'text-xs leading-5 text-slate-600';
    helper.textContent = sandboxSimulation
      ? 'Sandbox simulator: choose an outcome to test the billing flow. This does not contact Flutterwave or move money.'
      : checkout.provider === 'flutterwave'
        ? 'Card details are encrypted in this browser for Flutterwave v4. Never enter a card PIN or one-time code here. Mobile Money approval happens on your phone.'
        : `${checkout.provider === 'dpo' ? 'DPO Pay by Network' : 'Pesapal'} collects payment details on its hosted checkout page. Rhema does not receive your card details.`;

    const actions = document.createElement('div');
    actions.className = 'flex flex-col-reverse gap-2 sm:flex-row sm:justify-end';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'rounded-xl border border-slate-300 px-4 py-3 text-sm font-bold text-slate-700 hover:bg-slate-50';
    cancel.textContent = 'Cancel';
    const continueButton = document.createElement('button');
    continueButton.type = 'submit';
    continueButton.className = 'rounded-xl bg-red-700 px-4 py-3 text-sm font-black text-white hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50';
    continueButton.textContent = checkout.provider === 'flutterwave' ? 'Continue' : 'Open hosted checkout';
    const setError = (message: string) => {
      error.textContent = message;
      error.classList.remove('hidden');
    };
    const clearError = () => error.classList.add('hidden');
    const loadMobileNetworks = () => {
      if (mobileNetworksRequested) return;
      mobileNetworksRequested = true;
      networkSelect.disabled = true;
      networkPlaceholder.textContent = 'Loading available networks...';
      void api.paymentGateways.mobileNetworks('ZM')
        .then((response: { data?: Array<{ network: string; name: string }> }) => {
          const networks = response.data ?? [];
          networkSelect.replaceChildren();
          const placeholder = document.createElement('option');
          placeholder.value = '';
          placeholder.textContent = networks.length ? 'Choose your network' : 'No Mobile Money networks are enabled';
          placeholder.disabled = true;
          placeholder.selected = true;
          networkSelect.append(placeholder);
          networks.forEach((network) => {
            const option = document.createElement('option');
            option.value = network.network;
            option.textContent = network.name;
            networkSelect.append(option);
          });
          networkSelect.disabled = networks.length === 0;
          if (selectedMethod === 'mobile_money' && networks.length === 0) {
            setError('No Mobile Money networks are enabled for this gateway.');
          }
        })
        .catch((reason: unknown) => {
          networkSelect.replaceChildren();
          const option = document.createElement('option');
          option.value = '';
          option.textContent = 'Networks could not be loaded';
          option.disabled = true;
          option.selected = true;
          networkSelect.append(option);
          networkSelect.disabled = true;
          if (selectedMethod === 'mobile_money') {
            setError(reason instanceof Error ? reason.message : 'Unable to load Mobile Money networks.');
          }
        });
    };
    const updateMethodFields = () => {
      const isCard = !sandboxSimulation && selectedMethod === 'card';
      const isMobile = !sandboxSimulation && selectedMethod === 'mobile_money';
      if (methodFieldset) methodFieldset.hidden = false;
      sandboxPanel.hidden = !sandboxSimulation;
      cardPanel.hidden = !isCard;
      mobilePanel.hidden = !isMobile;
      const needsAddressInput = isCard || (isMobile && !hasCompleteBillingAddress);
      addressPanel.hidden = !needsAddressInput;
      if (isMobile) mobileFieldsRow.append(phonePanel);
      else if (isCard) addressPanel.insertBefore(phonePanel, addressLine);
      else addressPanel.append(phonePanel);
      helper.hidden = false;
      heading.textContent = sandboxSimulation
        ? 'Run a sandbox test'
        : selectedMethod === 'card'
          ? 'Enter your card details'
          : selectedMethod === 'mobile_money'
            ? 'Enter your Mobile Money details'
            : checkout.provider === 'flutterwave'
              ? 'Choose a payment method'
              : 'Continue to secure checkout';
      description.textContent = `${checkout.description} · ${sandboxSimulation ? 'Sandbox test outcome' : checkout.provider === 'flutterwave' ? 'Step 2 of 2: payment details' : 'Your payment details are collected by the provider'}`;
      continueButton.textContent = sandboxSimulation ? 'Run sandbox test' : checkout.provider === 'flutterwave' ? 'Pay securely' : 'Open hosted checkout';
      continueButton.disabled = checkout.provider === 'flutterwave' && !sandboxSimulation && !selectedMethod;
      [cardNumber, expiryMonth, expiryYear, cvv].forEach((field) => { field.required = isCard; });
      phoneInput.required = isCard || isMobile;
      networkSelect.required = isMobile;
      [addressLine, cityInput, stateInput, postalInput].forEach((field) => {
        field.required = isCard || (isMobile && !hasCompleteBillingAddress);
      });
      if (isMobile) loadMobileNetworks();
      clearError();
    };

    if (checkout.provider === 'flutterwave' && !sandboxSimulation) {
      methodFieldset = document.createElement('fieldset');
      methodFieldset.className = 'space-y-2';
      const legend = document.createElement('legend');
      legend.className = 'mb-2 text-sm font-bold text-slate-800';
      legend.textContent = 'Payment method';
      methodFieldset.append(legend);
      const options: Array<{ value: 'mobile_money' | 'card'; label: string; detail: string }> = [
        { value: 'mobile_money', label: 'Mobile Money', detail: 'Approve the payment on your mobile wallet' },
        { value: 'card', label: 'Bank card', detail: 'Pay with Visa, Mastercard, or another supported card' },
      ];
      options.forEach((option) => {
        const label = document.createElement('label');
        label.className = 'flex cursor-pointer items-start gap-3 rounded-xl border border-slate-300 p-3 hover:border-red-500 has-[:checked]:border-red-700 has-[:checked]:bg-red-50';
        const input = document.createElement('input');
        input.type = 'radio';
        input.name = 'rhema-payment-method';
        input.value = option.value;
        input.required = true;
        input.checked = option.value === selectedMethod;
        input.className = 'mt-1 h-4 w-4 accent-red-700';
        input.addEventListener('change', () => {
          selectedMethod = option.value;
          updateMethodFields();
        });
        const copy = document.createElement('span');
        const title = document.createElement('span');
        title.className = 'block text-sm font-bold text-slate-900';
        title.textContent = option.label;
        const detail = document.createElement('span');
        detail.className = 'mt-0.5 block text-xs text-slate-600';
        detail.textContent = option.detail;
        copy.append(title, detail);
        label.append(input, copy);
        methodFieldset?.append(label);
      });
    } else {
      mobilePanel.hidden = true;
      phoneInput.required = false;
      networkSelect.required = false;
    }

    form.append(
      ...(checkout.provider === 'flutterwave' && !sandboxSimulation ? [paymentSteps] : []),
      amountPanel,
      ...(methodFieldset ? [methodFieldset] : []),
      sandboxPanel,
      mobilePanel,
      cardPanel,
      addressPanel,
      helper,
      error,
      actions,
    );
    actions.append(cancel, continueButton);
    panel.append(header, form);
    dialog.append(panel);
    dialog.setAttribute('aria-labelledby', heading.id);
    document.body.append(dialog);

    let settled = false;
    let popup: Window | null = null;
    let popupMonitor: number | undefined;
    let providerRedirectTransactionId: string | null = null;
    const finish = (result: { details: CheckoutDetails; popup: Window | null } | null) => {
      if (settled) return;
      settled = true;
      if (!result && popup && !popup.closed) popup.close();
      if (popupMonitor !== undefined) window.clearInterval(popupMonitor);
      window.removeEventListener('message', handleMessage);
      dialog.removeEventListener('cancel', handleCancel);
      form.removeEventListener('submit', handleSubmit);
      cancel.removeEventListener('click', handleCancel);
      dialog.remove();
      resolve(result);
    };
    const handleCancel = () => finish(null);
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin
        || !event.data
        || event.data.type !== 'rhema-payment-return'
        || event.data.reference !== checkout.reference) {
        return;
      }
      const transactionId = typeof event.data.transaction_id === 'string'
        || typeof event.data.transaction_id === 'number'
        ? event.data.transaction_id
        : undefined;
      if (checkout.provider === 'flutterwave' && providerRedirectTransactionId) return;
      if (!popup || !selectedMethod) return;
      finish({
        details: { method: selectedMethod },
        popup,
      });
      onPaymentReturn({
        status: 'successful',
        transaction_id: transactionId,
        tx_ref: checkout.reference,
      });
    };
    const showError = (reason: unknown) => {
      setError(reason instanceof Error ? reason.message : 'Unable to start this payment. Please try again.');
      continueButton.disabled = checkout.provider === 'flutterwave' && !sandboxSimulation && !selectedMethod;
      continueButton.textContent = sandboxSimulation
        ? 'Run sandbox test'
        : checkout.provider === 'flutterwave'
          ? 'Pay securely'
          : 'Open hosted checkout';
      if (popup && !popup.closed) popup.close();
      popup = null;
    };
    const onPaymentReturn = (callback: PaymentCallback) => {
      if (popup && !popup.closed) popup.close();
      successCallback(callback);
    };
    let terminalProviderFailure = false;
    const handleSubmit = async (event: SubmitEvent) => {
      event.preventDefault();
      clearError();
      const method = selectedMethod;
      if (!method) {
        setError('Choose a payment method to continue.');
        return;
      }
      if (sandboxSimulation && !sandboxOutcome) {
        setError('Choose a sandbox outcome to continue.');
        return;
      }
      if (!sandboxSimulation && checkout.provider === 'flutterwave' && method === 'mobile_money' && !networkSelect.value) {
        setError('Choose a Mobile Money network to continue.');
        return;
      }
      if (!sandboxSimulation && checkout.provider === 'flutterwave' && !phoneInput.value.trim()) {
        setError('Enter a mobile phone number to continue.');
        phoneInput.focus();
        return;
      }
      if (!sandboxSimulation) {
        popup = window.open('about:blank', 'rhema-payment-checkout', 'popup,width=480,height=760');
        if (!popup) {
          setError('Allow pop-ups for this site to continue to the payment provider.');
          return;
        }
      }
      continueButton.disabled = true;
      continueButton.textContent = sandboxSimulation ? 'Running sandbox test...' : 'Starting secure checkout...';
      try {
        const details: CheckoutDetails = {
          method,
          ...(!sandboxSimulation && checkout.provider === 'flutterwave' ? {
            phone: phoneInput.value.replace(/[()\s.-]/g, ''),
            billingAddress: {
              line1: addressLine.value.trim(),
              city: cityInput.value.trim(),
              state: stateInput.value.trim(),
              postal_code: postalInput.value.trim(),
              country: checkout.billing_address?.country ?? 'ZM',
            },
            ...(method === 'mobile_money'
              ? { network: networkSelect.value }
              : {
                card: {
                  number: cardNumber.value,
                  expiryMonth: expiryMonth.value.trim(),
                  expiryYear: expiryYear.value.trim(),
                  cvv: cvv.value,
                },
              }),
          } : {}),
        };
        let paymentMethod: Record<string, unknown> | undefined;
        if (!sandboxSimulation && checkout.provider === 'flutterwave' && details.method === 'card' && details.card) {
          const config = await api.paymentGateways.flutterwaveCheckoutConfig() as {
            data?: { encryption_key?: string };
          };
          if (!config.data?.encryption_key) throw new Error('Flutterwave card encryption is not configured.');
          const encryptedCard = await encryptFlutterwaveCard(details.card, config.data.encryption_key);
          paymentMethod = { type: 'card', card: encryptedCard };
        } else if (!sandboxSimulation && checkout.provider === 'flutterwave' && details.method === 'mobile_money') {
          paymentMethod = { type: 'mobile_money', network: details.network };
        }

        if (!sandboxSimulation) window.addEventListener('message', handleMessage);
        const request = sandboxSimulation
          ? {
            reference: checkout.reference,
            status_token: checkout.status_token,
            sandbox_outcome: sandboxOutcome,
          }
          : {
            reference: checkout.reference,
            status_token: checkout.status_token,
            customer: {
              ...checkout.customer,
              ...(details.phone ? { phone_number: details.phone } : {}),
            },
            payment_method: paymentMethod,
            billing_address: details.billingAddress,
          };
        const response = await api.paymentGateways.startCheckout(request) as {
          data?: { provider?: string; provider_transaction_id?: string; redirect_url?: string };
        };
        const redirectUrl = response.data?.redirect_url ?? '';
        if (redirectUrl) {
          if (!popup) throw new Error('The provider checkout window could not be opened.');
          const transactionId = response.data?.provider_transaction_id;
          if (!transactionId) throw new Error('The provider did not return a transaction reference.');
          providerRedirectTransactionId = transactionId;
          popup.location.replace(redirectUrl);
          if (checkout.provider !== 'flutterwave') {
            dialog.close();
            dialog.remove();
            popupMonitor = window.setInterval(() => {
              if (popup?.closed && !settled) {
                window.setTimeout(() => {
                  if (!settled) finish(null);
                }, 500);
              }
            }, 500);
            return;
          }
          continueButton.textContent = 'Waiting for payment confirmation...';
          for (let attempt = 0; attempt < 36 && !settled; attempt += 1) {
            let verification: { data?: { verified?: boolean; provider_status?: string } };
            try {
              verification = await api.paymentGateways.verifyStatus({
                reference: checkout.reference,
                transaction_id: transactionId,
                status_token: checkout.status_token,
              }) as { data?: { verified?: boolean; provider_status?: string } };
              clearError();
            } catch (reason) {
              if (settled) return;
              const message = reason instanceof Error ? reason.message : 'Status check temporarily failed.';
              setError(`${message} The checkout is still open; we will retry automatically.`);
              await new Promise((resolve) => window.setTimeout(resolve, 5000));
              continue;
            }
            if (settled) return;
            if (verification.data?.verified) {
              finish({ details, popup });
              onPaymentReturn({
                status: 'successful',
                transaction_id: transactionId,
                tx_ref: checkout.reference,
              });
              return;
            }
            if (['failed', 'declined', 'cancelled', 'canceled', 'reversed'].includes(
              (verification.data?.provider_status ?? '').toLowerCase(),
            )) {
              terminalProviderFailure = true;
              throw new Error('The provider declined or cancelled this payment. No payment was credited.');
            }
            await new Promise((resolve) => window.setTimeout(resolve, 5000));
          }
          if (!settled) {
            setError('The provider has not confirmed this payment yet. Do not retry until you check your account or contact the school office.');
            continueButton.disabled = true;
            continueButton.textContent = 'Awaiting confirmation';
          }
          return;
        }
        const transactionId = response.data?.provider_transaction_id;
        if (!transactionId) throw new Error('The provider did not return a transaction reference.');
        continueButton.textContent = 'Waiting for payment confirmation...';
        for (let attempt = 0; attempt < 36 && !settled; attempt += 1) {
          const verification = await api.paymentGateways.verifyStatus({
            reference: checkout.reference,
            transaction_id: transactionId,
            status_token: checkout.status_token,
          }) as { data?: { verified?: boolean; provider_status?: string } };
          if (verification.data?.verified) {
            finish({ details, popup });
            onPaymentReturn({
              status: 'successful',
              transaction_id: transactionId,
              tx_ref: checkout.reference,
            });
            return;
          }
          if (['failed', 'declined', 'cancelled', 'canceled', 'reversed'].includes(
            (verification.data?.provider_status ?? '').toLowerCase(),
          )) {
            terminalProviderFailure = true;
            throw new Error(sandboxSimulation
              ? 'Sandbox payment simulated as failed. No amount was credited. Close checkout and start a new payment to test again.'
              : 'The provider declined or cancelled this payment.');
          }
          await new Promise((resolve) => window.setTimeout(resolve, 5000));
        }
        if (!settled) {
          throw new Error('Payment is not confirmed yet. Check your phone and try again in a moment.');
        }
      } catch (reason) {
        showError(reason);
        if (terminalProviderFailure) {
          continueButton.disabled = true;
          continueButton.textContent = 'Payment unsuccessful';
        }
      }
    };

    dialog.addEventListener('cancel', handleCancel);
    form.addEventListener('submit', handleSubmit);
    cancel.addEventListener('click', handleCancel);
    updateMethodFields();
    dialog.showModal();
  });
}

export async function openPaymentCheckout(
  checkout: PaymentCheckout,
  successCallback: (response: PaymentCallback) => void,
  onClose: () => void,
): Promise<void> {
  if (!checkout.provider || !checkout.reference || !checkout.customer.email) {
    throw new Error('Payment checkout is missing required details.');
  }
  if (!Number.isFinite(checkout.amount) || checkout.amount <= 0) {
    throw new Error('The payment amount must be greater than zero.');
  }
  const popupResult = await requestPaymentDetails(checkout, successCallback);
  if (!popupResult) onClose();
}
