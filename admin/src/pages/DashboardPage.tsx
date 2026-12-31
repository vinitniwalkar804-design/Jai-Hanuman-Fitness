import { PageHeader } from '../components/ui/PageHeader';
import { Panel } from '../components/ui/Panel';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import { adminNavGroups } from '../navigation';

const quickTasks = [
  'Review member profiles and contact details',
  'Create or update membership plans',
  'Record daily attendance and check-ins',
  'Track payments and subscriptions',
] as const;

export default function DashboardPage() {
  useDocumentTitle('Dashboard');

  return (
    <>
      <PageHeader
        eyebrow="Overview"
        title="Dashboard"
        lede="A quick look at your workspace and the modules available to you."
      />

      <div className="dashboard-grid">
        <Panel>
          <h2>A good place to start</h2>
          <ul className="check-list">
            {quickTasks.map((task) => (
              <li key={task}>
                <span>{task}</span>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel className="dashboard-grid__wide">
          <h2>Module map</h2>
          <div className="module-map">
            {adminNavGroups.map((group) => {
              const ready = group.items.filter((item) => item.status === 'ready').length;
              const planned = group.items.length - ready;

              return (
                <div key={group.label} className="module-map__group">
                  <p className="module-map__label">{group.label}</p>
                  <p className="module-map__count">
                    {ready > 0 ? `${ready} available` : null}
                    {ready > 0 && planned > 0 ? ' · ' : null}
                    {planned > 0 ? `${planned} coming soon` : null}
                  </p>
                </div>
              );
            })}
          </div>
        </Panel>
      </div>
    </>
  );
}
