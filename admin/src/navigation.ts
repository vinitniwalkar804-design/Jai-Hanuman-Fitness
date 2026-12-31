export type AdminNavStatus = 'ready' | 'planned';

export interface AdminNavItem {
  label: string;
  to: string;
  description: string;
  status: AdminNavStatus;
  end?: boolean;
  badge?: 'notifications';
}

export interface AdminNavGroup {
  label: string;
  items: readonly AdminNavItem[];
}

/**
 * Single source of truth for sidebar navigation and module routes.
 * Items marked "planned" render the shared placeholder screen.
 */
export const adminNavGroups: readonly AdminNavGroup[] = [
  {
    label: 'Overview',
    items: [
      {
        label: 'Dashboard',
        to: '/dashboard',
        description: 'Workspace overview and quick links.',
        status: 'ready',
      },
      {
        label: 'Notifications',
        to: '/notifications',
        description: 'System and training updates for your account.',
        status: 'ready',
        badge: 'notifications',
      },
    ],
  },
  {
    label: 'Operations',
    items: [
      {
        label: 'Members',
        to: '/members',
        description: 'Member records, contact details, fitness profiles and account status.',
        status: 'ready',
      },
      {
        label: 'Attendance',
        to: '/attendance',
        description: 'Daily check-ins, walk-ins and attendance history.',
        status: 'ready',
      },
      {
        label: 'Enquiries',
        to: '/enquiries',
        description: 'Website enquiries, follow-up status and conversion notes.',
        status: 'planned',
      },
    ],
  },
  {
    label: 'Revenue',
    items: [
      {
        label: 'Plans',
        to: '/plans',
        description: 'Membership plans, branch availability and pricing.',
        status: 'ready',
      },
      {
        label: 'Subscriptions',
        to: '/subscriptions',
        description: 'Member subscriptions, lifecycle, renewals and activation.',
        status: 'ready',
      },
      {
        label: 'Payments',
        to: '/payments',
        description: 'Invoices, payment status and reconciliation.',
        status: 'ready',
      },
    ],
  },
  {
    label: 'Programme',
    items: [
      {
        label: 'Trainers',
        to: '/trainers',
        description: 'Trainer profiles, qualifications and operating branches.',
        status: 'ready',
      },
      {
        label: 'Trainer availability',
        to: '/training/availability',
        description: 'Recurring hours, exceptions and bookable slot previews.',
        status: 'ready',
      },
      {
        label: 'Trainer assignments',
        to: '/training/assignments',
        description: 'Active member-to-trainer assignments and history.',
        status: 'ready',
      },
      {
        label: 'Trainer schedule',
        to: '/training/schedule',
        description: 'Session requests, bookings, reschedules and daily timetable.',
        status: 'ready',
      },
      {
        label: 'Classes',
        to: '/classes',
        description: 'Class timetable, capacity and bookings.',
        status: 'planned',
      },
      {
        label: 'Workouts',
        to: '/workouts',
        description: 'Workout templates and member assignments.',
        status: 'planned',
      },
    ],
  },
  {
    label: 'System',
    items: [
      {
        label: 'Branches',
        to: '/branches',
        description: 'Branch records, opening hours and facilities.',
        status: 'ready',
      },
      {
        label: 'Reports',
        to: '/reports',
        description: 'Revenue, retention, attendance and training reporting with CSV exports.',
        status: 'ready',
      },
      {
        label: 'Settings',
        to: '/settings',
        description: 'Gym profile, notifications and system preferences.',
        status: 'planned',
      },
    ],
  },
];

export const adminNavItems: readonly AdminNavItem[] = adminNavGroups.flatMap((group) => [
  ...group.items,
]);

export function findNavItem(pathname: string): AdminNavItem | undefined {
  return adminNavItems.find((item) => pathname === item.to || pathname.startsWith(`${item.to}/`));
}

export function findNavGroup(pathname: string): AdminNavGroup | undefined {
  return adminNavGroups.find((group) =>
    group.items.some((item) => pathname === item.to || pathname.startsWith(`${item.to}/`)),
  );
}
