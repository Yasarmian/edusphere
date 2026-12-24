import { PortalScope } from '@/components/portal';

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return <PortalScope>{children}</PortalScope>;
}
