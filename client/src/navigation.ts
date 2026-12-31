export interface NavItem {
  label: string;
  to: string;
  end?: boolean;
}

export const primaryNav: readonly NavItem[] = [
  { label: 'Home', to: '/', end: true },
  { label: 'About', to: '/about' },
  { label: 'Membership', to: '/membership' },
  { label: 'Contact', to: '/contact' },
];
