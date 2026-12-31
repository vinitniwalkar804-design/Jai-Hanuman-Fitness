import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Badge } from '../components/ui/Badge';
import { Card } from '../components/ui/Card';
import { ErrorState } from '../components/ui/ErrorState';
import { LoadingState } from '../components/ui/LoadingState';
import { PageHeader } from '../components/ui/PageHeader';
import { useAuth } from '../lib/AuthContext';
import { branchesApi, type PublicBranch } from '../lib/branches';
import { getErrorMessage } from '../lib/errors';
import { formatDuration, formatInr } from '../lib/format';
import {
  createOrder,
  getMyPayments,
  getPaymentConfig,
  verifyPayment,
  type Payment,
} from '../lib/payments';
import { plansApi, type PublicPlan } from '../lib/plans';
import { openRazorpayCheckout, type RazorpaySuccess } from '../lib/razorpay';
import {
  cancelSubscription,
  createSubscription,
  getMyCurrentSubscription,
  getMySubscriptions,
  renewSubscription,
  type Subscription,
} from '../lib/subscriptions';
import { useDocumentTitle } from '../lib/useDocumentTitle';

function statusTone(status: Subscription['status']) {
  if (status === 'active') return 'success' as const;
  if (status === 'pending_payment' || status === 'paused') return 'warning' as const;
  if (status === 'cancelled' || status === 'expired' || status === 'refunded') {
    return 'neutral' as const;
  }
  return 'neutral' as const;
}

function statusLabel(status: Subscription['status']) {
  return status.replace(/_/g, ' ');
}

function branchesForPlan(plan: PublicPlan | undefined, branches: PublicBranch[]) {
  if (!plan) return [];
  if (plan.allBranches) return branches;
  const allowed = new Set(plan.branches.map((branch) => branch.id));
  return branches.filter((branch) => allowed.has(branch.id));
}

function newIdempotencyKey() {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `pay_${Date.now()}_${Math.random().toString(36).slice(2)}`;
}

export default function BillingPage() {
  useDocumentTitle('Billing & membership');
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const requestedPlanId = searchParams.get('planId') ?? '';

  const [current, setCurrent] = useState<Subscription | null>(null);
  const [history, setHistory] = useState<Subscription[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [plans, setPlans] = useState<PublicPlan[]>([]);
  const [branches, setBranches] = useState<PublicBranch[]>([]);
  const [paymentsEnabled, setPaymentsEnabled] = useState(false);
  const [selectedPlanId, setSelectedPlanId] = useState('');
  const [selectedBranchId, setSelectedBranchId] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      setError(null);

      try {
        const [nextCurrent, nextHistory, nextPayments, planList, branchList, config] =
          await Promise.all([
            getMyCurrentSubscription(),
            getMySubscriptions(),
            getMyPayments(),
            plansApi.list(),
            branchesApi.list(),
            getPaymentConfig(),
          ]);
        if (!active) return;

        setCurrent(nextCurrent);
        setHistory(nextHistory);
        setPayments(nextPayments);
        setPlans(planList.items);
        setBranches(branchList.items);
        setPaymentsEnabled(config.enabled);

        const preferredPlan =
          planList.items.find((plan) => plan.id === requestedPlanId) ?? planList.items[0];
        setSelectedPlanId((value) => value || preferredPlan?.id || '');
        const allowed = branchesForPlan(preferredPlan, branchList.items);
        setSelectedBranchId((value) => value || allowed[0]?.id || '');
      } catch (loadError) {
        if (active) {
          setError(
            getErrorMessage(
              loadError,
              'Your billing details could not be loaded. Please try again.',
            ),
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void load();

    return () => {
      active = false;
    };
  }, [reloadKey, requestedPlanId]);

  const pending = useMemo(
    () => history.find((subscription) => subscription.status === 'pending_payment') ?? null,
    [history],
  );
  const selectedPlan = plans.find((plan) => plan.id === selectedPlanId);
  const allowedBranches = useMemo(
    () => branchesForPlan(selectedPlan, branches),
    [selectedPlan, branches],
  );

  function choosePlan(planId: string) {
    setSelectedPlanId(planId);
    const plan = plans.find((item) => item.id === planId);
    setSelectedBranchId(branchesForPlan(plan, branches)[0]?.id ?? '');
  }

  async function startCheckout(subscription: Subscription) {
    setBusy(true);
    setError(null);
    setNotice(null);

    try {
      const config = await getPaymentConfig();
      if (!config.enabled || !config.keyId) {
        throw new Error('Online payments are not configured yet. Please contact the gym.');
      }

      const existingPayment = payments.find(
        (item) =>
          item.subscriptionId === subscription.id &&
          item.status === 'created' &&
          Boolean(item.orderId),
      );
      const payment = existingPayment ?? (await createOrder(subscription.id, newIdempotencyKey()));
      if (!existingPayment) {
        setPayments((items) => [payment, ...items.filter((item) => item.id !== payment.id)]);
      }
      if (!payment.orderId) {
        throw new Error('The payment order could not be created. Please try again.');
      }

      const orderId = payment.orderId;
      const amountPaise = payment.amountPaise;
      const currency = payment.currency;

      await openRazorpayCheckout({
        key: config.keyId,
        amount: amountPaise,
        currency,
        name: 'Jai Hanuman Fitness',
        description: `${subscription.planName} - ${formatDuration(subscription.durationDays)}`,
        order_id: orderId,
        prefill: {
          name: user?.fullName,
          email: user?.email,
          contact: user?.phone ?? undefined,
        },
        theme: { color: '#d4af37' },
        modal: {
          ondismiss: () => {
            setBusy(false);
            setNotice('Payment was not completed. Your membership is still pending.');
          },
        },
        handler: async (response: RazorpaySuccess) => {
          try {
            await verifyPayment(response);
            setNotice('Payment received. Your membership is being activated.');
            setReloadKey((value) => value + 1);
          } catch (verifyError) {
            setError(
              getErrorMessage(
                verifyError,
                'Payment succeeded but verification failed. Please contact the gym.',
              ),
            );
          } finally {
            setBusy(false);
          }
        },
      });
    } catch (checkoutError) {
      setBusy(false);
      setError(getErrorMessage(checkoutError, 'Checkout could not be started. Please try again.'));
    }
  }

  async function handleStart() {
    if (!selectedPlan) {
      setError('Choose a membership plan to continue.');
      return;
    }
    if (!selectedBranchId) {
      setError('Choose a branch to continue.');
      return;
    }

    setBusy(true);
    setError(null);
    setNotice(null);

    try {
      const subscription =
        pending ??
        (await createSubscription({
          planId: selectedPlan.id,
          branchId: selectedBranchId,
          idempotencyKey: newIdempotencyKey(),
        }));
      if (!pending) setPendingSubscription(subscription);
      await startCheckout(subscription);
    } catch (startError) {
      setBusy(false);
      setError(
        getErrorMessage(startError, 'Your membership could not be started. Please try again.'),
      );
    }
  }

  function setPendingSubscription(subscription: Subscription) {
    setHistory((items) => {
      if (items.some((item) => item.id === subscription.id)) return items;
      return [subscription, ...items];
    });
  }

  async function handleRenew(subscription: Subscription) {
    setBusy(true);
    setError(null);
    setNotice(null);

    try {
      const renewed = await renewSubscription(subscription.id, newIdempotencyKey());
      setPendingSubscription(renewed);
      await startCheckout(renewed);
    } catch (renewError) {
      setBusy(false);
      setError(getErrorMessage(renewError, 'Your membership could not be renewed.'));
    }
  }

  async function handleCancel() {
    if (!current) return;
    if (!window.confirm('Cancel your active membership?')) return;

    setBusy(true);
    setError(null);
    setNotice(null);

    try {
      await cancelSubscription(current.id, 'Cancelled by member');
      setNotice('Your membership has been cancelled.');
      setReloadKey((value) => value + 1);
    } catch (cancelError) {
      setError(getErrorMessage(cancelError, 'Your membership could not be cancelled.'));
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <LoadingState label="Loading billing details" />;

  return (
    <>
      <PageHeader
        eyebrow="Member portal"
        title="Billing & membership"
        lede="Review your current plan, complete a pending payment, renew an expired membership and see your payment history."
        actions={
          <Badge tone={paymentsEnabled ? 'success' : 'warning'}>
            {paymentsEnabled ? 'Online payments enabled' : 'Online payments not configured'}
          </Badge>
        }
      />

      <div className="page-body">
        <div className="container">
          {error ? (
            <ErrorState
              title="Something needs your attention"
              message={error}
              onAction={() => setError(null)}
              actionLabel="Dismiss"
            />
          ) : null}
          {notice ? <p className="form-notice">{notice}</p> : null}

          <Card>
            <h2>Current membership</h2>
            {current ? (
              <div>
                <p>
                  <strong>{current.planName}</strong>{' '}
                  <Badge tone={statusTone(current.status)}>{statusLabel(current.status)}</Badge>
                </p>
                <p>
                  {new Date(current.startDate).toLocaleDateString()} to{' '}
                  {new Date(current.endDate).toLocaleDateString()}
                </p>
                <p>{formatInr(current.finalAmountPaise)}</p>
                <button
                  type="button"
                  className="button button--ghost button--small"
                  onClick={() => void handleCancel()}
                  disabled={busy}
                >
                  Cancel membership
                </button>
              </div>
            ) : (
              <p>No active membership.</p>
            )}
          </Card>

          {pending ? (
            <Card>
              <h2>Payment pending</h2>
              <p>
                {pending.planName} is awaiting payment of{' '}
                <strong>{formatInr(pending.finalAmountPaise)}</strong>. Complete the payment to
                activate it.
              </p>
              <button
                type="button"
                className="button button--primary"
                onClick={() => void startCheckout(pending)}
                disabled={busy || !paymentsEnabled}
              >
                {busy ? 'Starting checkout...' : 'Complete payment'}
              </button>
            </Card>
          ) : null}

          {!current && !pending ? (
            <Card>
              <h2>Choose a membership</h2>
              {!paymentsEnabled ? (
                <p className="form-notice">
                  Online payments are not configured in this environment. Contact the gym to
                  complete enrolment.
                </p>
              ) : null}
              {plans.length === 0 ? (
                <p>No membership plans are available right now.</p>
              ) : (
                <div className="auth-form">
                  <div className="form-field">
                    <label htmlFor="billing-plan">Plan</label>
                    <select
                      id="billing-plan"
                      value={selectedPlanId}
                      onChange={(event) => choosePlan(event.target.value)}
                    >
                      {plans.map((plan) => (
                        <option key={plan.id} value={plan.id}>
                          {plan.name} - {formatInr(plan.pricePaise)} -{' '}
                          {formatDuration(plan.durationDays)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="form-field">
                    <label htmlFor="billing-branch">Branch</label>
                    <select
                      id="billing-branch"
                      value={selectedBranchId}
                      onChange={(event) => setSelectedBranchId(event.target.value)}
                      disabled={allowedBranches.length === 0}
                    >
                      {allowedBranches.length === 0 ? (
                        <option value="">No active branch for this plan</option>
                      ) : null}
                      {allowedBranches.map((branch) => (
                        <option key={branch.id} value={branch.id}>
                          {branch.name} - {branch.city}
                        </option>
                      ))}
                    </select>
                  </div>
                  {selectedPlan ? (
                    <p>
                      <strong>{formatInr(selectedPlan.pricePaise)}</strong> for{' '}
                      {formatDuration(selectedPlan.durationDays)}
                      {selectedPlan.features.length > 0
                        ? `, including ${selectedPlan.features.join(', ')}`
                        : ''}
                      .
                    </p>
                  ) : null}
                  <button
                    type="button"
                    className="button button--primary"
                    onClick={() => void handleStart()}
                    disabled={
                      busy || !paymentsEnabled || !selectedPlan || allowedBranches.length === 0
                    }
                  >
                    {busy ? 'Starting checkout...' : 'Continue to secure payment'}
                  </button>
                </div>
              )}
            </Card>
          ) : null}

          <Card>
            <h2>Subscription history</h2>
            {history.length === 0 ? (
              <p>No subscriptions yet.</p>
            ) : (
              <ul>
                {history.map((subscription) => (
                  <li key={subscription.id}>
                    {subscription.planName} -{' '}
                    <Badge tone={statusTone(subscription.status)}>
                      {statusLabel(subscription.status)}
                    </Badge>{' '}
                    ({new Date(subscription.startDate).toLocaleDateString()} -{' '}
                    {new Date(subscription.endDate).toLocaleDateString()})
                    {subscription.status === 'expired' ? (
                      <button
                        type="button"
                        className="button button--ghost button--small"
                        onClick={() => void handleRenew(subscription)}
                        disabled={busy || !paymentsEnabled}
                      >
                        Renew
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <h2>Payments</h2>
            {payments.length === 0 ? (
              <p>No payments yet.</p>
            ) : (
              <ul>
                {payments.map((payment) => (
                  <li key={payment.id}>
                    {payment.orderId || payment.id} - {payment.status} -{' '}
                    {formatInr(payment.amountPaise)}
                    {payment.createdAt
                      ? ` (${new Date(payment.createdAt).toLocaleDateString()})`
                      : ''}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
