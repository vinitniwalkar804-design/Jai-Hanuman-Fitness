import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '../components/ui/Badge';
import { Card } from '../components/ui/Card';
import { ErrorState } from '../components/ui/ErrorState';
import { LoadingState } from '../components/ui/LoadingState';
import { PageHeader } from '../components/ui/PageHeader';
import { getErrorMessage } from '../lib/errors';
import { formatDuration, formatInr } from '../lib/format';
import { plansApi, type PublicPlan } from '../lib/plans';
import { useDocumentTitle } from '../lib/useDocumentTitle';

const included = [
  'Gym floor access with branch-aware opening hours.',
  'Structured onboarding and a coached induction session.',
  'Progress tracking for attendance, workouts and body metrics.',
  'A member portal for plans, payments and renewal reminders.',
] as const;

export default function MembershipPage() {
  useDocumentTitle('Membership');

  const [plans, setPlans] = useState<PublicPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      setError(null);

      try {
        const result = await plansApi.list();
        if (active) setPlans(result.items);
      } catch (loadError) {
        if (active) setError(getErrorMessage(loadError));
      } finally {
        if (active) setLoading(false);
      }
    }

    void load();

    return () => {
      active = false;
    };
  }, [reloadKey]);

  const badge = loading
    ? { label: 'Loading plans', tone: 'neutral' as const }
    : error
      ? { label: 'Pricing unavailable', tone: 'warning' as const }
      : plans.length > 0
        ? { label: 'Live pricing', tone: 'success' as const }
        : { label: 'No plans published', tone: 'neutral' as const };

  return (
    <>
      <PageHeader
        eyebrow="Membership"
        title="Membership plans"
        lede="Current plans and branch availability, published directly by the gym team. Sign in to choose a branch and pay securely online, or contact the branch for help."
        actions={<Badge tone={badge.tone}>{badge.label}</Badge>}
      />

      <div className="page-body">
        <div className="container">
          <section aria-labelledby="current-plans-heading">
            <div className="section__header">
              <p className="eyebrow">Current options</p>
              <h2 id="current-plans-heading">Choose the plan that fits your training.</h2>
            </div>

            {loading ? <LoadingState label="Loading membership plans" /> : null}
            {!loading && error ? (
              <ErrorState
                title="Plans could not be loaded"
                message={error}
                onAction={() => setReloadKey((value) => value + 1)}
              />
            ) : null}
            {!loading && !error && plans.length === 0 ? (
              <div className="state">
                <h2>Plans are being finalised</h2>
                <p>
                  No membership pricing has been published yet. Contact the gym for current options.
                </p>
                <Link to="/contact" className="button button--ghost">
                  Contact the gym
                </Link>
              </div>
            ) : null}
            {!loading && !error && plans.length > 0 ? (
              <div className="plan-grid">
                {plans.map((plan) => (
                  <Card key={plan.id} className="plan-card" as="article">
                    <div className="plan-card__top">
                      <div>
                        <p className="eyebrow">{formatDuration(plan.durationDays)}</p>
                        <h3>{plan.name}</h3>
                      </div>
                      <div className="plan-card__price">
                        <strong>{formatInr(plan.pricePaise)}</strong>
                        <span>{plan.durationDays === 1 ? 'per day' : 'per period'}</span>
                      </div>
                    </div>
                    <p>{plan.description}</p>
                    {plan.features.length > 0 ? (
                      <ul className="feature-list">
                        {plan.features.map((feature) => (
                          <li key={feature}>{feature}</li>
                        ))}
                      </ul>
                    ) : null}
                    <div className="plan-card__footer">
                      <p>
                        {plan.allBranches
                          ? 'Available at all branches'
                          : plan.branches.length > 0
                            ? `Available at ${plan.branches.map((branch) => branch.name).join(', ')}`
                            : 'Branch availability being updated'}
                      </p>
                      <Link
                        to={`/billing?planId=${encodeURIComponent(plan.id)}`}
                        className="button button--primary button--small"
                      >
                        Choose this plan
                      </Link>
                    </div>
                  </Card>
                ))}
              </div>
            ) : null}
          </section>

          <div className="info-grid mt-10">
            <Card as="article">
              <h2>What membership includes</h2>
              <ul className="planned-list mt-4">
                {included.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </Card>

            <Card as="article">
              <h2>How enrolment works</h2>
              <div className="prose">
                <p>
                  Plans are created by the gym team and can be limited to selected branches. Sign
                  in, choose your branch and pay through the secure Razorpay checkout.
                </p>
                <p>
                  Access is granted only after the server verifies your payment. A client-side
                  confirmation alone never activates a membership.
                </p>
              </div>
              <div className="button-row mt-6">
                <Link to="/billing" className="button button--primary">
                  Start membership
                </Link>
                <Link to="/contact" className="button button--ghost">
                  Ask a question
                </Link>
              </div>
            </Card>
          </div>
        </div>
      </div>
    </>
  );
}
