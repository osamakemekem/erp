'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { usePreferences } from './index';
import { readTraceInputs, StockTraceFields } from './stock-trace-fields';
import { dropCheckout, pendingCheckouts, rememberProducts, rememberedProducts, saveCheckout,
  type CheckoutIntent, type PendingCheckout, type RegisterItem } from './pos-offline';

export type PosChannel = { id: string; name: string; kind: string; active: boolean };
export type PosReceipt = { id: string; number: string; date: string; currency: string; amount: string; terminalName: string;
  originalId: string | null; refunded: boolean; invoiceNumber: string; net: string; tax: string;
  invoiceId: string; gatewayConnectionId: string | null; gatewayState: string | null;
  lines: { sku: string; name: string; quantity: string; unitPrice: string; discountPercent: string; total: string }[];
  payments: { amount: string; method: string; reference: string | null }[];
};

type CartLine = { item: RegisterItem; quantity: string; discountPercent: string };
type Request = <T>(path: string, options?: { signal?: AbortSignal; method?: string; data?: object }) => Promise<T>;

const scale = 1_000_000n;
const decimal = (value: string, digits: number) => {
  if (!/^\d+(?:\.\d+)?$/.test(value)) return 0n;
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole!) * 10n ** BigInt(digits) + BigInt(fraction.padEnd(digits, '0').slice(0, digits) || '0');
};
const format = (value: bigint) => (value / 10_000n).toString() + '.' + (value % 10_000n).toString().padStart(4, '0');
const rounded = (amount: bigint, divide: bigint) => (amount + divide / 2n) / divide;
const amountPattern = '[0-9]{1,16}([.][0-9]{1,4})?';
const read = (form: FormData, field: string) => String(form.get(field) ?? '').trim();

function total({ item, quantity, discountPercent }: CartLine) {
  const subtotal = rounded(decimal(quantity, 6) * decimal(item.price, 4) * (scale - decimal(discountPercent, 4)), scale * scale);
  const percent = decimal(item.taxPercent, 4);
  return item.taxInclusive ? subtotal : subtotal + rounded(subtotal * percent, scale);
}

function statusOf(error: unknown) {
  return error && typeof error === 'object' && 'status' in error && typeof error.status === 'number' ? error.status : undefined;
}

export function PosRegister({ request, terminalId, shiftId, browserScope, channels, gateways, currency, onReceipt }: {
  request: Request; terminalId: string; shiftId: string; browserScope: string; channels: PosChannel[]; currency: string;
  gateways: { id: string; name: string }[];
  onReceipt: (receipt: PosReceipt) => void;
}) {
  const { t } = usePreferences();
  const [items, setItems] = useState<RegisterItem[]>([]);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [gatewayId,setGatewayId] = useState('');
  const [pending, setPending] = useState<PendingCheckout[]>([]);
  const [issue, setIssue] = useState<'query' | 'queue' | 'total' | 'gateway'>();
  const [working, setWorking] = useState(false);
  const [searching, setSearching] = useState(false);
  const sending = useRef(false);
  const keyRef = useRef('');
  const path = '/terminals/' + terminalId + '/products';
  const queueScope = browserScope + ':' + shiftId;
  const tenderChannels = channels.filter((item) => item.active);
  const due = cart.reduce((sum, line) => sum + total(line), 0n);

  const flush = useCallback(async () => {
    if (sending.current || !navigator.onLine) return;
    sending.current = true;
    setWorking(true);
    try {
      const list = await pendingCheckouts(queueScope);
      for (const entry of list) {
        if (entry.status !== undefined) continue;
        try {
          const receipt = await request<PosReceipt>('/shifts/' + shiftId + '/checkout', { method: 'POST', data: entry.intent });
          await dropCheckout(queueScope, entry.intent.idempotencyKey);
          onReceipt(receipt);
        } catch (error) {
          const status = statusOf(error);
          if (status === undefined || status >= 500) break;
          await saveCheckout({ ...entry, status });
        }
      }
      setPending(await pendingCheckouts(queueScope));
    } catch { setIssue('queue'); }
    finally { sending.current = false; setWorking(false); }
  }, [onReceipt, queueScope, request, shiftId]);

  useEffect(() => {
    void pendingCheckouts(queueScope).then(setPending).catch(() => setIssue('queue'));
    void flush();
    window.addEventListener('online', flush);
    return () => window.removeEventListener('online', flush);
  }, [flush, queueScope]);

  useEffect(() => {
    const controller = new AbortController();
    void request<RegisterItem[]>(path, { signal: controller.signal }).then((rows) => {
      setItems(rows);
      void rememberProducts(browserScope, rows).catch(() => undefined);
    }).catch(() => {
      if (!controller.signal.aborted) void rememberedProducts(browserScope).then(setItems).catch(() => setIssue('query'));
    });
    return () => controller.abort();
  }, [browserScope, path, request]);

  function add(item: RegisterItem) {
    setCart((current) => current.some((line) => line.item.id === item.id)
      ? current.map((line) => line.item.id === item.id ? { ...line, quantity: String(Number(line.quantity) + 1) } : line)
      : [...current, { item, quantity: '1', discountPercent: '0' }]);
    setIssue(undefined);
  }

  async function lookup(event: FormEvent<HTMLFormElement>, barcode: boolean) {
    event.preventDefault();
    const form = event.currentTarget;
    const value = read(new FormData(form), 'search');
    if (barcode && !value) return;
    setSearching(true); setIssue(undefined);
    try {
      const params = new URLSearchParams({ [barcode ? 'barcode' : 'search']: value });
      let matching: RegisterItem[];
      try {
        matching = await request<RegisterItem[]>(path + '?' + params);
        void rememberProducts(browserScope, matching).catch(() => undefined);
      } catch (error) {
        if (statusOf(error) !== undefined) throw error;
        const cached = await rememberedProducts(browserScope);
        matching = cached.filter((item) => barcode ? item.barcode === value : (item.sku + ' ' + item.name).toLowerCase().includes(value.toLowerCase()));
      }
      if (barcode && matching[0]) { add(matching[0]); form.reset(); }
      else if (barcode) setIssue('query');
      else setItems(matching);
    } catch { setIssue('query'); }
    finally { setSearching(false); }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const payments = tenderChannels.flatMap((channel) => {
      const amount = read(values, 'amount-' + channel.id);
      if (decimal(amount, 4) === 0n) return [];
      return [{ channelId: channel.id, amount, reference: read(values, 'reference-' + channel.id) || null }];
    });
    if (!gatewayId && (payments.reduce((sum, payment) => sum + decimal(payment.amount, 4), 0n) !== due ||
      payments.some((payment) => tenderChannels.some((channel) => channel.id === payment.channelId && channel.kind !== 'cash') && !payment.reference))) {
      setIssue('total');
      return;
    }
    keyRef.current ||= crypto.randomUUID();
    const intent: CheckoutIntent = {
      idempotencyKey: keyRef.current, payments, lines: cart.map(({ item, quantity, discountPercent }) => ({
        productId: item.id, unitId: item.unitId, expectedPrice: item.price, quantity, discountPercent: discountPercent || '0',
        traceInputs: readTraceInputs(values, item.id),
      })),
    };
    setWorking(true); setIssue(undefined);
    try {
      if (gatewayId) {
        const receipt = await request<PosReceipt>('/shifts/' + shiftId + '/checkout',{ method: 'POST',
          data: { ...intent,payments: [],gatewayConnectionId: gatewayId } });
        onReceipt(receipt);
        keyRef.current = '';
        setGatewayId('');setCart([]);form.reset();
        return;
      }
      await saveCheckout({ scope: queueScope, intent, savedAt: Date.now() });
      keyRef.current = '';
      setCart([]); form.reset();
      setPending(await pendingCheckouts(queueScope));
      await flush();
    } catch { setIssue(gatewayId ? 'gateway' : 'queue'); }
    finally { setWorking(false); }
  }

  async function changeQueue(entry: PendingCheckout, discard: boolean) {
    try {
      if (discard) await dropCheckout(queueScope, entry.intent.idempotencyKey);
      else await saveCheckout({ ...entry, status: undefined });
      setPending(await pendingCheckouts(queueScope));
      if (!discard) await flush();
    } catch { setIssue('queue'); }
  }

  return <section className="enterprise-stack" aria-label={t(['الكاشير', 'Register'])}>
    <h3>{t(['الكاشير', 'Register'])}</h3>
    <div className="enterprise-fields">
      <form className="platform-inline" onSubmit={(event) => void lookup(event, true)}>
        <label>{t(['مسح الباركود', 'Scan barcode'])}<input name="search" maxLength={64} dir="ltr" required /></label>
        <button className="button button-subtle" disabled={searching || working}>{t(['إضافة بالباركود', 'Add barcode'])}</button>
      </form>
      <form className="platform-inline" onSubmit={(event) => void lookup(event, false)}>
        <label>{t(['البحث عن صنف', 'Find product'])}<input name="search" maxLength={120} type="search" /></label>
        <button className="button button-subtle" disabled={searching || working}>{t(['بحث', 'Search'])}</button>
      </form>
    </div>
    <ul>{items.map((item) => <li key={item.id}>
      <button className="enterprise-row-link" type="button" disabled={working} onClick={() => add(item)}>{item.sku} · {item.name}</button>
      <bdi>{item.price} {currency}</bdi>
    </li>)}</ul>
    {issue && <p role="alert" className="enterprise-alert">{t(issue === 'total'
      ? ['راجع إجمالي الدفعات ومراجع الدفع.', 'Match the tender total and enter the noncash references.']
      : issue === 'query' ? ['الصنف غير متاح للبحث.', 'The item is unavailable for lookup.']
        : issue === 'gateway' ? ['تعذر إصدار فاتورة الدفع الإلكتروني. تحقق من الاتصال وأعد المحاولة.', 'The online payment invoice could not be issued. Check the connection and retry.']
        : ['تعذر الوصول إلى قائمة المعاملات المحلية.', 'The local checkout queue could not be accessed.'])}</p>}
    {cart.length > 0 && <form className="enterprise-form" aria-label={t(['سلة البيع', 'Checkout'])} onSubmit={(event) => void submit(event)}>
      {cart.map((line) => <fieldset className="enterprise-form" key={line.item.id}>
        <legend>{line.item.name}</legend>
        <div className="enterprise-fields">
          <label>{t(['الكمية', 'Quantity'])}<input required value={line.quantity} pattern="[0-9]+([.][0-9]{1,6})?" inputMode="decimal"
            onChange={(event) => setCart((current) => current.map((item) => item.item.id === line.item.id ? { ...item, quantity: event.target.value } : item))} /></label>
          <label>{t(['نسبة الخصم', 'Discount percent'])}<input type="number" min="0" max="100" step="0.0001" value={line.discountPercent}
            onChange={(event) => setCart((current) => current.map((item) => item.item.id === line.item.id ? { ...item, discountPercent: event.target.value } : item))} /></label>
          <output><bdi>{format(total(line))} {currency}</bdi></output>
          <button className="button button-subtle" type="button" onClick={() => setCart((current) => current.filter((item) => item.item.id !== line.item.id))}>
            {t(['إزالة الصنف', 'Remove item'])}</button>
        </div>
        <StockTraceFields prefix={line.item.id} />
      </fieldset>)}
      <p>{t(['المبلغ المستحق', 'Amount due'])} · <bdi>{format(due)} {currency}</bdi></p>
      {!!gateways.length && <label>{t(['طريقة السداد','Checkout payment'])}
        <select value={gatewayId} onChange={(event) => setGatewayId(event.target.value)}>
          <option value="">{t(['طرق الدفع في المحطة','Register tenders'])}</option>
          {gateways.map((gateway) => <option key={gateway.id} value={gateway.id}>{gateway.name}</option>)}
        </select>
      </label>}
      {!gatewayId && tenderChannels.map((channel) => <fieldset className="enterprise-fields" key={channel.id}>
        <legend>{channel.name}</legend>
        <label>{t(['مبلغ الدفعة', 'Tender amount'])}<input name={'amount-' + channel.id} inputMode="decimal" pattern={amountPattern}
          defaultValue={tenderChannels.length === 1 ? format(due) : undefined} key={tenderChannels.length === 1 ? format(due) : channel.id} /></label>
        {channel.kind !== 'cash' && <label>{t(['مرجع الدفع', 'Payment reference'])}<input name={'reference-' + channel.id} maxLength={80} /></label>}
      </fieldset>)}
      {!gatewayId && tenderChannels.length === 0 && due > 0n && <p>{t(['أضف طريقة دفع للمحطة.', 'Configure a tender channel for this terminal.'])}</p>}
      <button className="button button-solid" disabled={working || (!gatewayId && tenderChannels.length === 0 && due > 0n)}>
        {t(gatewayId ? ['إصدار فاتورة للدفع الإلكتروني','Issue invoice for online payment'] : ['إتمام البيع', 'Complete sale'])}</button>
    </form>}
    {pending.length > 0 && <section className="enterprise-stack" aria-label={t(['معاملات في الانتظار', 'Pending checkouts'])}>
      <h4>{t(['معاملات في الانتظار', 'Pending checkouts'])}</h4>
      <ul>{pending.map((entry) => <li key={entry.intent.idempotencyKey}>
        {entry.status === undefined ? t(['بانتظار الاتصال', 'Waiting to sync']) : t(['تحتاج مراجعة', 'Needs review'])}
        {' · '}<time dateTime={new Date(entry.savedAt).toISOString()}>{new Date(entry.savedAt).toLocaleTimeString()}</time>
        <button type="button" className="enterprise-row-link" disabled={working} onClick={() => void changeQueue(entry, false)}>
          {t(['إعادة المحاولة', 'Retry'])}</button>
        {entry.status !== undefined && <button type="button" className="enterprise-row-link" disabled={working} onClick={() => {
          if (window.confirm(t(['حذف المعاملة المحلية المرفوضة؟', 'Discard the rejected local checkout?']))) void changeQueue(entry, true);
        }}>{t(['حذف المعاملة', 'Discard checkout'])}</button>}
      </li>)}</ul>
    </section>}
  </section>;
}
