import { Badge } from '../components/ui/Badge';
import { PageHeader } from '../components/ui/PageHeader';
import { Panel } from '../components/ui/Panel';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import type { AdminNavItem } from '../navigation';

interface ModulePageProps {
  item: AdminNavItem;
  group: string;
}

export default function ModulePage({ item, group }: ModulePageProps) {
  useDocumentTitle(item.label);

  return (
    <>
      <PageHeader
        eyebrow={group}
        title={item.label}
        lede={item.description}
        actions={<Badge>Coming soon</Badge>}
      />

      <Panel className="module-placeholder">
        <h2>This module is coming soon</h2>
        <p>This section will be available in a future update.</p>
      </Panel>
    </>
  );
}
