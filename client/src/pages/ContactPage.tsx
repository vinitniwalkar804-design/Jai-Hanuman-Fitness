import { useEffect, useState } from 'react';
import { Card } from '../components/ui/Card';
import { ErrorState } from '../components/ui/ErrorState';
import { LoadingState } from '../components/ui/LoadingState';
import { PageHeader } from '../components/ui/PageHeader';
import { branchesApi, type PublicBranch } from '../lib/branches';
import { getErrorMessage } from '../lib/errors';
import { useDocumentTitle } from '../lib/useDocumentTitle';

export default function ContactPage() {
  useDocumentTitle('Contact');
  const [branches, setBranches] = useState<PublicBranch[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        const result = await branchesApi.list();
        if (active) setBranches(result.items);
      } catch (loadError) {
        if (active) setError(getErrorMessage(loadError, 'Branch details could not be loaded.'));
      } finally {
        if (active) setLoading(false);
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, []);

  return (
    <>
      <PageHeader
        eyebrow="Contact"
        title="Talk to the gym"
        lede="Branch contact details published by the gym are listed below."
      />

      <div className="page-body">
        <div className="container">
          <Card as="article">
            <h2>Gym details</h2>
            {loading ? <LoadingState label="Loading branches" /> : null}
            {error ? <ErrorState title="Branch details unavailable" message={error} /> : null}
            {!loading && !error && branches.length === 0 ? (
              <p className="mt-4">No branch contact details have been published yet.</p>
            ) : null}
            {!loading && !error && branches.length > 0 ? (
              <dl className="info-list mt-4">
                {branches.map((branch) => (
                  <div key={branch.id}>
                    <dt>{[branch.name, branch.city, branch.state].filter(Boolean).join(', ')}</dt>
                    <dd>
                      {branch.phone ? (
                        <a href={`tel:${branch.phone.replace(/\s/g, '')}`}>{branch.phone}</a>
                      ) : (
                        'Phone not published'
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : null}
          </Card>
        </div>
      </div>
    </>
  );
}
